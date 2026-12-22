/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlotAlignmentRows,
  buildStoryboardView,
  candidateAlignmentLabel,
  normalizeAlignmentScore,
  qcStatusMeta,
  summarizeQcCoverage,
  summarizeQcVerifier,
} from './qcCoverageView.ts';
import type { SlotRencana } from '../../types/clipcut.ts';

test('normalizeAlignmentScore: skala 0..1 menjadi persen', () => {
  assert.deepEqual(normalizeAlignmentScore(0.82, true), {
    percent: 82,
    gagalSyarat: false,
    label: '82%',
  });
  assert.equal(normalizeAlignmentScore(1).label, '100%');
  assert.equal(normalizeAlignmentScore(0).label, '0%');
});

test('normalizeAlignmentScore: skor negatif kandidat gagal gate tampil 0, bukan persen negatif', () => {
  const view = normalizeAlignmentScore(-0.35, false);
  assert.equal(view.percent, 0);
  assert.equal(view.gagalSyarat, true);
  assert.equal(view.label, '0% · gagal syarat');
  assert.ok(!view.label.includes('-'));
  // Negatif tanpa info gate tetap dianggap gagal syarat.
  assert.equal(normalizeAlignmentScore(-12).label, '0% · gagal syarat');
});

test('normalizeAlignmentScore: data lama persen & nilai hilang ditangani aman', () => {
  assert.equal(normalizeAlignmentScore(74).label, '74%');
  assert.equal(normalizeAlignmentScore(140).label, '100%');
  assert.deepEqual(normalizeAlignmentScore(null), {
    percent: null,
    gagalSyarat: false,
    label: '—',
  });
  assert.equal(normalizeAlignmentScore(undefined, false).label, 'Gagal syarat');
  assert.equal(normalizeAlignmentScore(Number.NaN).percent, null);
  assert.equal(normalizeAlignmentScore(0.5, false).label, '50% · gagal syarat');
});

test('candidateAlignmentLabel memakai skor_keselarasan_total + syarat_keras_lolos', () => {
  assert.equal(
    candidateAlignmentLabel({ skor_keselarasan_total: 0.9, syarat_keras_lolos: true }).label,
    '90%'
  );
  assert.equal(
    candidateAlignmentLabel({ skor_keselarasan_total: -0.2, syarat_keras_lolos: false }).label,
    '0% · gagal syarat'
  );
  assert.equal(candidateAlignmentLabel(null).label, '—');
  assert.equal(candidateAlignmentLabel({}).label, '—');
});

test('qcStatusMeta: label Indonesia untuk empat status QC', () => {
  assert.equal(qcStatusMeta('lolos').label, 'Lolos');
  assert.equal(qcStatusMeta('peringatan').label, 'Peringatan');
  assert.equal(qcStatusMeta('perlu_swap').label, 'Perlu tukar klip');
  assert.equal(qcStatusMeta('perlu_footage').label, 'Perlu footage');
  assert.equal(qcStatusMeta('tidak_dikenal').label, 'Peringatan');
});

test('summarizeQcCoverage: proyek lama tanpa metadata menghasilkan null', () => {
  assert.equal(summarizeQcCoverage(null), null);
  assert.equal(summarizeQcCoverage(undefined), null);
  assert.equal(summarizeQcCoverage({}), null);
  assert.equal(summarizeQcCoverage('rusak'), null);
});

test('summarizeQcCoverage: hitungan status, segmen bermasalah, dan tidak memblokir render', () => {
  const summary = summarizeQcCoverage({
    status: 'perlu_footage',
    skor: 42,
    memblokir_render: false,
    dapat_dilanjutkan: true,
    ringkasan: 'QC coverage: perlu footage pada 2 segmen.',
    segmen: [
      {
        segment_key: 'segmen:0',
        label: 'Hook',
        anchor: 'HOOK',
        subtype: null,
        slot_indices: [0],
        status: 'lolos',
        kebutuhan_durasi_detik: 3,
        kandidat_layak_berbeda: 4,
        durasi_layak_detik: 9,
        slot_terpilih_gagal_syarat: [],
        pesan: 'Hook: coverage cukup.',
        shot_disarankan: null,
      },
      {
        segment_key: 'segmen:1',
        label: 'Detail jahitan',
        anchor: 'DETAIL_PRODUK',
        subtype: 'detail_bagian',
        slot_indices: [2, 3],
        status: 'perlu_swap',
        kebutuhan_durasi_detik: 5,
        kandidat_layak_berbeda: 2,
        durasi_layak_detik: 6,
        slot_terpilih_gagal_syarat: [2],
        pesan: 'Detail jahitan: slot 3 belum lolos syarat keras.',
        shot_disarankan: 'Rekam close-up jahitan dari jarak dekat.',
      },
      {
        segment_key: 'segmen:2',
        label: 'CTA',
        anchor: 'CTA',
        subtype: null,
        slot_indices: [5],
        status: 'perlu_footage',
        kebutuhan_durasi_detik: 4,
        kandidat_layak_berbeda: 0,
        durasi_layak_detik: 0,
        slot_terpilih_gagal_syarat: [],
        pesan: 'CTA: tidak ada kandidat yang lolos syarat keras.',
        shot_disarankan: 'Rekam produk dipakai dalam keadaan terbaik.',
      },
    ],
    slot_bermasalah: [2, 5],
    pesan: ['Detail jahitan: slot 3 belum lolos syarat keras.'],
  });

  assert.ok(summary);
  assert.equal(summary.status, 'perlu_footage');
  assert.equal(summary.statusLabel, 'Perlu footage');
  assert.equal(summary.skor, 42);
  assert.equal(summary.memblokirRender, false);
  assert.deepEqual(summary.counts, {
    lolos: 1,
    peringatan: 0,
    perlu_swap: 1,
    perlu_footage: 1,
  });
  // Terburuk dulu: perlu_footage sebelum perlu_swap.
  assert.deepEqual(
    summary.segmenBermasalah.map((s) => s.status),
    ['perlu_footage', 'perlu_swap']
  );
  assert.equal(summary.segmenBermasalah[1].slotLabel, 'Slot 3, 4');
  assert.equal(
    summary.segmenBermasalah[0].shotDisarankan,
    'Rekam produk dipakai dalam keadaan terbaik.'
  );
  assert.deepEqual(summary.slotBermasalah, [2, 5]);
});

test('summarizeQcCoverage: bentuk data rusak sebagian tidak melempar error', () => {
  const summary = summarizeQcCoverage({
    status: 'aneh',
    skor: -50,
    segmen: [{ status: 'perlu_swap' }, null, { label: 'Hook', status: 'lolos' }],
  });
  assert.ok(summary);
  assert.equal(summary.status, 'perlu_swap');
  assert.equal(summary.skor, 0);
  assert.equal(summary.totalSegmen, 3);
});

function slotFixture(partial: Partial<SlotRencana>): SlotRencana {
  return partial as SlotRencana;
}

test('buildSlotAlignmentRows: struktur, skor, alasan singkat, dan komponen', () => {
  const rows = buildSlotAlignmentRows([
    slotFixture({
      segmen_nama: 'Hook masalah',
      skor_keselarasan: {
        total: 0.87,
        komponen: {
          panduan_visual: 0.9,
          narasi: 0.8,
          struktur: 1,
          coverage_bagian_aksi: null,
          kontrak_khusus: 0.75,
          timing: null,
          kualitas: 0.6,
          kontinuitas: null,
        },
        penalti: 0,
        syarat_keras: {
          anchor: 'HOOK',
          ketat: true,
          lolos: true,
          kegagalan: [],
          terpenuhi: ['gerakan dinamis'],
        },
        bagian_cocok: [],
        aksi_cocok: [],
        alasan_pilihan: [
          'Syarat keras terpenuhi: gerakan dinamis',
          'Bagian cocok: kerah',
        ],
        struktur_asli: {
          nama_segmen: 'Hook masalah',
          subtype: 'hook_masalah',
          nama_struktur: 'Hook → Solusi',
        },
        pilar_kanonis: 'hook',
      },
    }),
    slotFixture({
      segmen_nama: 'Detail jahitan',
      syarat_keras: {
        anchor: 'DETAIL_PRODUK',
        ketat: true,
        lolos: false,
        kegagalan: ['detail_tidak_dekat'],
        terpenuhi: [],
      },
      skor_keselarasan: {
        total: -0.25,
        komponen: {
          panduan_visual: null,
          narasi: null,
          struktur: 0.25,
          coverage_bagian_aksi: null,
          kontrak_khusus: null,
          timing: null,
          kualitas: null,
          kontinuitas: null,
        },
        penalti: -0.3,
        syarat_keras: {
          anchor: 'DETAIL_PRODUK',
          ketat: true,
          lolos: false,
          kegagalan: ['detail_tidak_dekat'],
          terpenuhi: [],
        },
        bagian_cocok: [],
        aksi_cocok: [],
        alasan_pilihan: ['Syarat keras gagal: bidikan belum jarak dekat.'],
        struktur_asli: {
          nama_segmen: null,
          subtype: 'detail_bagian',
          nama_struktur: null,
        },
        pilar_kanonis: 'penjelasan_produk',
      },
    }),
    slotFixture({ peran_alur: 'transisi' }),
  ]);

  assert.equal(rows.length, 3);
  assert.equal(rows[0].struktur, 'Hook masalah');
  assert.equal(rows[0].score.label, '87%');
  assert.equal(rows[0].alasan, 'Bagian cocok: kerah');
  assert.deepEqual(rows[0].komponen[0], { label: 'Panduan visual', percent: 90 });

  assert.equal(rows[1].score.percent, 0);
  assert.equal(rows[1].score.label, '0% · gagal syarat');
  assert.match(rows[1].alasan, /gagal/);

  // Slot lama tanpa audit tetap tampil urut dengan skor kosong.
  assert.equal(rows[2].score.label, '—');
  assert.equal(rows[2].struktur, 'transisi');
});

test('buildSlotAlignmentRows: tanpa audit sama sekali menghasilkan array kosong', () => {
  assert.deepEqual(buildSlotAlignmentRows([]), []);
  assert.deepEqual(buildSlotAlignmentRows(null), []);
  assert.deepEqual(buildSlotAlignmentRows([slotFixture({ peran_alur: 'hook' })]), []);
});

test('summarizeQcVerifier: status tak yakin ditampilkan, slot yakin dilewati tidak bermasalah', () => {
  assert.equal(summarizeQcVerifier(null), null);
  assert.equal(summarizeQcVerifier({}), null);
  const summary = summarizeQcVerifier({
    status: 'ragu',
    aktif: true,
    mode: 'selective',
    memblokir_render: false,
    ringkasan: 'Verifier selektif: 1 slot ragu.',
    slot: [
      { slot_index: 0, status: 'dilewati', skor: null, alasan: 'Slot cukup yakin.', masalah: null, sumber: 'dilewati' },
      { slot_index: 1, status: 'ragu', skor: 60, alasan: 'Jahitan agak jauh', masalah: 'Kurang dekat', sumber: 'vision' },
      { slot_index: 2, status: 'tidak_dinilai', skor: null, alasan: 'API key tidak tersedia', masalah: null, sumber: 'dilewati' },
      { slot_index: 3, status: 'cocok', skor: 91, alasan: 'Selaras', masalah: null, sumber: 'cache' },
    ],
    slot_bermasalah: [1],
    statistik: { panggilan_vision: 1, dari_cache: 1 },
  });
  assert.ok(summary);
  assert.equal(summary.statusLabel, 'Ragu');
  assert.equal(summary.mode, 'selective');
  assert.deepEqual(
    summary.slotTakYakin.map((s) => s.slotIndex),
    [1, 2]
  );
  assert.equal(summary.slotTakYakin[0].statusLabel, 'Ragu');
  assert.equal(summary.slotTakYakin[1].statusLabel, 'Tidak dinilai');
  assert.equal(summary.panggilanVision, 1);
  assert.equal(summary.memblokirRender, false);
});

test('summarizeQcCoverage: segmen tak yakin membawa label slot', () => {
  const summary = summarizeQcCoverage({
    status: 'peringatan',
    skor: 75,
    segmen: [
      {
        segment_key: 'segmen:1', label: 'Detail', anchor: 'DETAIL_PRODUK',
        subtype: null, slot_indices: [2], status: 'peringatan',
        kebutuhan_durasi_detik: 2, kandidat_layak_berbeda: 2,
        durasi_layak_detik: 6, slot_terpilih_gagal_syarat: [],
        slot_alignment_rendah: [2], slot_verifier_ragu: [2],
        alignment_terendah: 0.54,
        pesan: 'Detail: pilihan klip tak yakin — slot 3 alignment rendah.',
        shot_disarankan: null,
      },
    ],
    slot_bermasalah: [2],
    pesan: [],
  });
  assert.ok(summary);
  assert.deepEqual(summary.segmen[0].slotTakYakin, [2]);
  assert.equal(summary.segmen[0].takYakinLabel, 'Tak yakin: Slot 3');
});

test('buildSlotAlignmentRows: verifier ragu dan alignment rendah ditandai tak yakin', () => {
  const rows = buildSlotAlignmentRows([
    slotFixture({
      segmen_nama: 'Detail',
      qc_verifier_status: 'ragu',
      qc_verifier_skor: 60,
      skor_keselarasan: {
        total: 0.54,
        komponen: {
          panduan_visual: null, narasi: null, struktur: 0.5,
          coverage_bagian_aksi: null, kontrak_khusus: null, timing: null,
          kualitas: null, kontinuitas: null,
        },
        penalti: 0,
        syarat_keras: {
          anchor: 'DETAIL_PRODUK', ketat: true, lolos: true,
          kegagalan: [], terpenuhi: [],
        },
        bagian_cocok: [], aksi_cocok: [], alasan_pilihan: ['Close-up detail'],
        struktur_asli: { nama_segmen: 'Detail', subtype: null, nama_struktur: null },
        pilar_kanonis: 'penjelasan_produk',
      },
    }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].verifierStatus, 'ragu');
  assert.equal(rows[0].verifierLabel, 'Verifier: Ragu · 60');
  assert.equal(rows[0].takYakin, true);
});

test('Gelombang 8 QC view: storyboard + baris slot menampilkan status pengenalan', () => {
  const slots = [
    {
      indeks: 0,
      teks_asli: 'Kulit kusam bikin nggak pede',
      affiliate_pillar: 'hook',
      anchor_type: 'HOOK',
      status_bukti: 'kuat',
    },
    {
      indeks: 1,
      teks_asli: 'Solusinya pakai Serum Glowvita',
      affiliate_pillar: 'solusi_produk',
      anchor_type: 'SOLUSI_PRODUK',
      arahan_visual: 'Tunjukkan kemasan terbungkus merek Glowvita',
      footage_kurang: true,
      suggested_shot_to_record:
        'Rekam kemasan utuh Glowvita masih terbungkus lalu dekatkan mereknya.',
      keadaan_produk: 'dipakai_model',
      status_merek: 'belum_ada_shot',
      merek_disebut: 'Glowvita',
      slot_pengenalan: true,
      belum_ada_shot_pengenalan: true,
      pengenalan_produk: {
        slot_pengenalan: true,
        lolos: false,
        keadaan: 'dipakai_model',
        status_merek: 'belum_ada_shot',
        merek_disebut: 'Glowvita',
        saran_shot:
          'Rekam kemasan utuh Glowvita masih terbungkus lalu dekatkan mereknya.',
      },
    },
  ] as unknown as SlotRencana[];
  const sb = buildStoryboardView(null, slots);
  assert.equal(sb.baris.length, 2);
  assert.equal(
    sb.baris[1].pengenalanProduk?.label,
    'Pengenalan: Belum ada shot unboxing/merek'
  );
  assert.equal(sb.baris[1].statusBukti, 'belum_ada');
  assert.match(sb.baris[1].saranShot || '', /kemasan utuh/i);
  const rows = buildSlotAlignmentRows(slots);
  // Gelombang 11: baris slot utama = diagnostik reveal satu baris
  // (keadaan terpilih, status merek, alasan fallback).
  assert.match(rows[1].pengenalanLabel || '', /^Reveal: Sudah dipakai model/);
  assert.match(rows[1].pengenalanLabel || '', /Belum ada shot unboxing\/merek/);
  assert.match(rows[1].pengenalanLabel || '', /belum unboxing kemasan utuh/);
  assert.equal(rows[0].pengenalanLabel, null);
});
