/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gelombang 15 (tempo jeda napas): bangunKlausaBaru menggabungkan
 * fragmen slot dalam satu kalimat/tarikan napas menjadi satu klausa;
 * batas klausa di akhir kalimat, jeda napas menonjol dari celah
 * antar-slot/kata sumbernya, atau perubahan segmen — bukan angka
 * detik. Hook tetap cepat.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bangunKlausaBaru,
  type SlotMentahKlausa,
} from './clipcutPerencanaBaruAdapter.ts';

function slot(
  teks: string,
  mulai: number,
  akhir: number,
  ekstra: Partial<SlotMentahKlausa> = {}
): SlotMentahKlausa {
  return { teks, mulai, akhir, segmen: 'DETAIL', peran: 'Detail', ...ekstra };
}

test('rangkaian slot isi ±1 detik fragmen satu kalimat jadi satu klausa', () => {
  const hasil = bangunKlausaBaru(
    [
      slot('Bahannya adem', 0, 1, {
        panduanVisual: 'detail bahan',
        kata: [
          { kata: 'Bahannya', mulai: 0, akhir: 0.5 },
          { kata: 'adem', mulai: 0.55, akhir: 0.95 },
        ],
      }),
      slot('dan pengait pinggangnya', 1, 2, {
        panduanVisual: 'abaikan: bukan pertama',
        kata: [
          { kata: 'dan', mulai: 1.05, akhir: 1.3 },
          { kata: 'pengait', mulai: 1.4, akhir: 1.8 },
        ],
      }),
      slot('nggak bikin sesak sama sekali.', 2, 3.2),
    ],
    3.2
  );
  assert.equal(hasil.length, 1);
  assert.deepEqual(hasil[0].indeksSlotInduk, [0, 1, 2]);
  assert.equal(
    hasil[0].klausa.teks,
    'Bahannya adem dan pengait pinggangnya nggak bikin sesak sama sekali.'
  );
  assert.equal(hasil[0].klausa.mulai, 0);
  assert.equal(hasil[0].klausa.selesai, 3.2);
  assert.equal(hasil[0].klausa.panduanVisual, 'detail bahan');
  assert.deepEqual(
    hasil[0].klausa.kataTiming?.map((k) => k.kata),
    ['Bahannya', 'adem', 'dan', 'pengait']
  );
  assert.ok(
    hasil[0].klausa.tuntutanEksplisit?.some((t) => t.id === 'pengait_pinggang'),
    'tuntutan eksplisit dihitung dari teks gabungan'
  );
});

test('dua kalimat dalam satu segmen jadi dua klausa', () => {
  const hasil = bangunKlausaBaru([
    slot('Jahitannya rapi', 0, 1),
    slot('dan nggak gampang lepas.', 1, 2.4),
    slot('Warnanya juga', 2.4, 3.4),
    slot('banyak pilihannya.', 3.4, 4.8),
  ]);
  assert.equal(hasil.length, 2);
  assert.deepEqual(hasil[0].indeksSlotInduk, [0, 1]);
  assert.deepEqual(hasil[1].indeksSlotInduk, [2, 3]);
  // Selesai klausa diperpanjang ke awal klausa berikutnya.
  assert.equal(hasil[0].klausa.selesai, 2.4);
});

test('kalimat merek tetap klausa sendiri dan tidak menelan kalimat berikutnya', () => {
  const hasil = bangunKlausaBaru([
    slot('Aku baru nemu', 0, 1, { segmen: 'REVEAL', peran: 'Solusi' }),
    slot('solusi dari Riliza.', 1, 2.4, { segmen: 'REVEAL', peran: 'Solusi' }),
    slot('Bahannya adem banget.', 2.4, 4, { segmen: 'REVEAL', peran: 'Solusi' }),
  ]);
  assert.equal(hasil.length, 2);
  assert.equal(hasil[0].klausa.teks, 'Aku baru nemu solusi dari Riliza.');
  assert.deepEqual(hasil[0].indeksSlotInduk, [0, 1]);
  assert.equal(hasil[1].klausa.teks, 'Bahannya adem banget.');
});

test('batas segmen tidak dilanggar walau kalimat belum berakhir', () => {
  const hasil = bangunKlausaBaru([
    slot('Aku baru nemu solusi dari Riliza', 0, 2, {
      segmen: 'REVEAL',
      peran: 'Solusi',
    }),
    slot('bahannya adem dan jahitannya rapi.', 2, 4.5, {
      segmen: 'FEATURE',
      peran: 'Detail',
    }),
    slot('cek keranjang sekarang juga', 4.5, 6, { segmen: 'CTA', peran: 'CTA' }),
  ]);
  assert.equal(hasil.length, 3);
  assert.deepEqual(
    hasil.map((h) => h.indeksSlotInduk),
    [[0], [1], [2]]
  );
});

test('hook tetap tergabung seperti sebelumnya dan tidak menelan isi', () => {
  const hasil = bangunKlausaBaru([
    slot('Celana sesak', 0, 1, { segmen: 'HOOK', peran: 'Hook' }),
    slot('itu nyebelin banget!', 1, 2, { segmen: 'HOOK', peran: 'Hook' }),
    slot('Aku baru nemu', 2, 3, { segmen: 'REVEAL', peran: 'Solusi' }),
    slot('solusi dari Riliza.', 3, 4.4, { segmen: 'REVEAL', peran: 'Solusi' }),
  ]);
  assert.equal(hasil.length, 2);
  assert.deepEqual(hasil[0].indeksSlotInduk, [0, 1]);
  assert.equal(hasil[0].klausa.segmen, 'HOOK');
  assert.deepEqual(hasil[1].indeksSlotInduk, [2, 3]);
});

test('jeda napas menonjol antar-slot adalah batas klausa walau tanpa titik', () => {
  const hasil = bangunKlausaBaru([
    slot('Bahannya adem dan nggak bikin gerah', 0, 2.5),
    // Celah 0,6 dtk dari sumber = tarikan napas baru.
    slot('jahitannya juga rapi banget', 3.1, 5),
  ]);
  assert.equal(hasil.length, 2);
  assert.deepEqual(
    hasil.map((h) => h.indeksSlotInduk),
    [[0], [1]]
  );
});

test('jeda mikro dalam satu tarikan napas tidak memecah kalimat', () => {
  const hasil = bangunKlausaBaru([
    slot('Bahannya adem', 0, 1),
    slot('dan nggak bikin gerah sama sekali.', 1.15, 3),
  ]);
  assert.equal(hasil.length, 1);
  assert.deepEqual(hasil[0].indeksSlotInduk, [0, 1]);
});

test('celah antar-kata yang menonjol adalah batas klausa walau slot rapat', () => {
  const hasil = bangunKlausaBaru([
    slot('Bahannya adem banget', 0, 2, {
      kata: [{ kata: 'banget', mulai: 1.2, akhir: 1.5 }],
    }),
    slot('jahitannya rapi', 2, 3.5, {
      kata: [{ kata: 'jahitannya', mulai: 2.1, akhir: 2.6 }],
    }),
  ]);
  assert.equal(hasil.length, 2);
});

test('jeda sesudah kata gantung adalah jeda tengah frasa, bukan batas', () => {
  const hasil = bangunKlausaBaru([
    slot('Aku baru nemu solusi dari', 0, 1.8, {
      segmen: 'REVEAL',
      peran: 'Solusi',
    }),
    slot('Riliza.', 2.4, 3.2, { segmen: 'REVEAL', peran: 'Solusi' }),
  ]);
  assert.equal(hasil.length, 1);
  assert.equal(hasil[0].klausa.teks, 'Aku baru nemu solusi dari Riliza.');
});

test('kalimat panjang satu tarikan napas tidak dipotong hanya karena angka detik', () => {
  // 7 fragmen ±1 dtk, satu kalimat, tanpa jeda menonjol: satu klausa
  // ±7 dtk — tidak ada batas ±6 dtk yang kaku.
  const slots = Array.from({ length: 7 }, (_, i) =>
    slot(i === 6 ? 'sama sekali.' : `fragmen ${i + 1}`, i, i + 1)
  );
  const hasil = bangunKlausaBaru(slots, 7);
  assert.equal(hasil.length, 1);
  assert.deepEqual(hasil[0].indeksSlotInduk, [0, 1, 2, 3, 4, 5, 6]);
});

test('pengaman kalimat sangat panjang tanpa jeda memotong di batas frasa terdekat', () => {
  // Tanpa titik dan tanpa jeda sama sekali: pengaman terakhir
  // memotong di batas slot/frasa pertama sesudahnya, bukan angka pas.
  const slots = Array.from({ length: 10 }, (_, i) =>
    slot(`fragmen ${i + 1}`, i * 1.3, (i + 1) * 1.3)
  );
  const hasil = bangunKlausaBaru(slots, 13);
  assert.equal(hasil.length, 2);
  assert.deepEqual(hasil[0].indeksSlotInduk, [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(Math.abs(hasil[0].klausa.selesai - 9.1) < 0.01);
  assert.deepEqual(hasil[1].indeksSlotInduk, [7, 8, 9]);
});

test('fragmen pendek sesudah kalimat utuh tetap klausa sendiri, tanpa durasi minimum', () => {
  const hasil = bangunKlausaBaru([
    slot('Bahannya adem dan jahitannya rapi.', 0, 3),
    slot('warnanya banyak', 3, 4.2),
    slot('Cek keranjang sekarang.', 4.2, 6, { segmen: 'CTA', peran: 'CTA' }),
  ]);
  assert.equal(hasil.length, 3);
  assert.deepEqual(hasil[1].indeksSlotInduk, [1]);
});

test('fragmen jangkar merek sesudah kalimat utuh tetap klausa sendiri', () => {
  const hasil = bangunKlausaBaru([
    slot('Celana lama bikin sesak banget.', 0, 3, {
      segmen: 'REVEAL',
      peran: 'Solusi',
    }),
    slot('solusi dari Riliza', 3, 4.5, { segmen: 'REVEAL', peran: 'Solusi' }),
    slot('Bahannya adem banget.', 4.5, 6.5),
  ]);
  assert.equal(hasil.length, 3);
  assert.equal(hasil[1].klausa.teks, 'solusi dari Riliza');
  assert.deepEqual(hasil[1].indeksSlotInduk, [1]);
});

test('kalimat pendek satu napas utuh tetap klausa sendiri walau ±1 detik', () => {
  const hasil = bangunKlausaBaru([
    slot('Adem banget.', 0, 1),
    slot('Jahitannya juga rapi.', 1, 2.6),
  ]);
  assert.equal(hasil.length, 2);
  assert.deepEqual(
    hasil.map((h) => h.indeksSlotInduk),
    [[0], [1]]
  );
});
