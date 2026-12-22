/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditAntiUlangLokal,
  generateLocalKandidatRanked,
  kandidatBebasAntiUlangLokal,
  repairLocalRencanaQC,
  tegakkanAntiUlangRencanaLokal,
  terapkanPengenalanProdukLokal,
  validateLocalRencana,
} from './clipcutLocalPlanner';
import { auditAndAutoFixLocalRencana } from './clipcutQualityAudit';
import { assignVisualHoldGroups } from './clipcutProEditorRules';
import { repairLocalImpactedSlotsForPostQc } from './clipcutLocalRenderer';
import type { Rencana } from '../types/clipcut';

function slot(overrides: any = {}): any {
  return {
    indeks: 0,
    mulai: 0,
    akhir: 2,
    durasi: 2,
    teks_asli: 'Teks slot',
    teks_terjemahan: 'Teks slot',
    padat: false,
    video_id: 1,
    video_file: 'a.mp4',
    video_path: 'm_a',
    sumber_mulai: 0,
    sumber_durasi: 2,
    faktor_slowmo: 1,
    arah_zoom: 'in',
    kekuatan_zoom: 0.02,
    jenis_bidikan: 'medium',
    isi_utama: null,
    peran_alur: 'bukti',
    alasan: 'uji',
    label_bukti: [],
    terkunci: false,
    kategori_media: 'demo',
    ...overrides,
  };
}

function rencana(slots: any[], videoSumber?: any[]): Rencana {
  return {
    proyek: 'uji-g10',
    audio: 'vo.wav',
    durasi_audio: slots.reduce((acc, s) => acc + Number(s.durasi || 0), 0),
    produk: {
      nama_produk: 'Celana Riliza',
      daftar_bukti: [],
      hook_text: 'Stop',
      cta_text: 'Checkout',
      preset: 'ugc_natural',
    },
    pengaturan: {},
    video_sumber:
      videoSumber ||
      [
        { id: 1, file: 'a.mp4', path: 'm_a', durasi: 12, role: 'demo' },
        { id: 2, file: 'b.mp4', path: 'm_b', durasi: 12, role: 'detail' },
        { id: 3, file: 'c.mp4', path: 'm_c', durasi: 12, role: 'demo' },
      ],
    slot: slots,
    overlay: {
      hook_aktif: true,
      hook_text: 'Stop',
      hook_mulai: 0,
      hook_akhir: 2,
      cta_aktif: true,
      cta_text: 'Checkout',
      cta_mulai: 4,
      cta_akhir: 6,
      durasi_video_total: 6,
    },
    ringkasan: {},
  } as any;
}

test('G10 lokal gerbang: swap/rescue/re-pick alternatif menimpa non-tetangga ditolak, bebas menang', () => {
  const r = rencana([
    slot({ indeks: 0, mulai: 0, akhir: 2, video_id: 1, sumber_mulai: 0 }),
    slot({ indeks: 1, mulai: 2, akhir: 4, video_id: 2, video_file: 'b.mp4', video_path: 'm_b', sumber_mulai: 0, kategori_media: 'detail' }),
    slot({
      indeks: 2,
      mulai: 4,
      akhir: 6,
      video_id: 1,
      sumber_mulai: 1,
      kandidat_alternatif: [
        // Menimpa slot 0 (non-tetangga dari slot 2): skor tertinggi tetapi bentrok.
        { video_id: 1, video_file: 'a.mp4', video_path: 'm_a', sumber_mulai: 0.5, sumber_durasi: 2, alasan: 'bentrok non-tetangga', skor_kecocokan: 99 },
        { video_id: 3, video_file: 'c.mp4', video_path: 'm_c', sumber_mulai: 0, sumber_durasi: 2, alasan: 'bebas', skor_kecocokan: 70 },
      ],
    }),
  ]);
  assert.equal(kandidatBebasAntiUlangLokal(r.slot[2].kandidat_alternatif![0], 2, r.slot as any[]), false);
  const kekurangan = tegakkanAntiUlangRencanaLokal(r);
  assert.equal(kekurangan.ada, false);
  assert.equal(r.slot[2].video_id, 3);
  assert.equal(auditAntiUlangLokal(r).ada, false);
  assert.equal((r.slot[2] as any).pakai_ulang_slot, false);
});

test('G10 lokal gerbang: tanpa alternatif bebas flag kekurangan + validate OVERLAP_KLIP pasangan/sebab', () => {
  const r = rencana([
    slot({ indeks: 0, mulai: 0, akhir: 2, sumber_mulai: 0 }),
    slot({ indeks: 1, mulai: 2, akhir: 4, sumber_mulai: 1 }),
  ]);
  const kekurangan = tegakkanAntiUlangRencanaLokal(r);
  assert.equal(kekurangan.ada, true);
  assert.equal(kekurangan.pasangan[0].sebab, 'stok_habis');
  assert.match(String((r.ringkasan as any).kekurangan_adegan_unik_pesan), /Bagian 1 dan 2.*tambah footage/i);
  const validasi = validateLocalRencana(r);
  const isu = validasi.qc_audit?.isu_terdeteksi.find((x) => x.kode === 'OVERLAP_KLIP');
  assert.ok(isu);
  assert.match(isu!.pesan, /Bagian 1 dan 2.*stok adegan berbeda habis/);
});

test('G10 lokal anti-freeze/dual repair: offset bebas, bukan sumber_mulai=0 buta', () => {
  const r = rencana([
    slot({ indeks: 0, mulai: 0, akhir: 2, video_id: 1, sumber_mulai: 0, sumber_durasi: 2, kategori_media: 'demo', event_mulai: 0, event_akhir: 12 }),
    slot({
      indeks: 1,
      mulai: 2,
      akhir: 5,
      durasi: 3,
      video_id: 1,
      sumber_mulai: 9,
      sumber_durasi: 1,
      kategori_media: 'demo',
      event_mulai: 5,
      event_akhir: 12,
      kandidat_alternatif: [
        { video_id: 2, video_file: 'b.mp4', video_path: 'm_b', sumber_mulai: 4, sumber_durasi: 3, kategori_media: 'detail', alasan: 'detail bebas', skor_kecocokan: 90 },
      ],
    }),
  ]);
  repairLocalRencanaQC(r);
  assert.equal(auditAntiUlangLokal(r).ada, false);
  assert.ok(r.slot.some((s) => s.kategori_media === 'detail'));
  assert.ok(r.slot.every((s) => !(s.video_id === 1 && s.sumber_mulai === 0 && s.indeks === 1)));
});

test('G10 lokal audit: tidak menciptakan overlap dan gerbang akhir membersihkan bentrok', () => {
  const r = rencana([
    slot({ indeks: 0, mulai: 0, akhir: 2, video_id: 1, sumber_mulai: 0, teks_asli: 'Cara pakai tinggal oles.', peran_alur: 'demo', kategori_media: 'demo' }),
    slot({
      indeks: 1,
      mulai: 2,
      akhir: 4,
      video_id: 1,
      sumber_mulai: 1,
      teks_asli: 'Lihat detail tekstur bahan.',
      peran_alur: 'bukti',
      kategori_media: 'demo',
      kandidat_alternatif: [
        { video_id: 2, video_file: 'b.mp4', video_path: 'm_b', sumber_mulai: 0, sumber_durasi: 2, kategori_media: 'detail', alasan: 'detail bebas', skor_kecocokan: 90 },
      ],
    }),
  ]);
  const hasil = auditAndAutoFixLocalRencana({ rencana: r, sourceEntries: [], voDuration: 4, applyFix: true });
  assert.equal(auditAntiUlangLokal(hasil.rencana).ada, false);
  assert.equal((hasil.rencana.ringkasan as any).kekurangan_adegan_unik.ada, false);
});

test('G10 lokal pass pengenalan: full di slot lain dikembalikan ke utama tanpa overlap', () => {
  const slots = [
    slot({
      indeks: 0,
      mulai: 0,
      akhir: 2,
      segmen_indeks: 0,
      segmen_nama: 'HOOK',
      segmen_subtype: 'hook',
      sub_indeks: 0,
      teks_asli: 'Stop dulu',
      video_id: 3,
      video_file: 'c.mp4',
      video_path: 'm_c',
      sumber_mulai: 0,
    }),
    slot({
      indeks: 1,
      mulai: 2,
      akhir: 4,
      segmen_indeks: 1,
      segmen_nama: 'PRODUCT REVEAL + CURIOSITY',
      segmen_subtype: 'reveal_curiosity',
      sub_indeks: 0,
      teks_asli: 'Kenalin Riliza',
      arahan_visual: 'Reveal produk, sorot detail bahan',
      affiliate_pillar: 'solusi_produk',
      anchor_type: 'SOLUSI_PRODUK',
      video_id: 2,
      video_file: 'b.mp4',
      video_path: 'm_b',
      sumber_mulai: 0,
      kategori_media: 'detail',
    }),
    slot({
      indeks: 2,
      mulai: 4,
      akhir: 6,
      segmen_indeks: 2,
      segmen_nama: 'DETAIL',
      segmen_subtype: 'detail',
      sub_indeks: 0,
      teks_asli: 'Jahitannya rapi',
      video_id: 1,
      sumber_mulai: 0,
    }),
  ];
  const sourceEntries: any[] = [
    {
      id: 'e_demo',
      campaign_id: 'c1',
      sha256: 'sha-demo',
      filename: 'a.mp4',
      media_key: 'm_a',
      bucket: 'demo',
      media_role: 'demo',
      status: 'available',
      durasi: 12,
      size_bytes: 1,
      added_at: '2026-01-01T00:00:00Z',
      visual_events: [
        {
          start_frac: 0,
          end_frac: 0.25,
          apex_start_frac: 0.12,
          apex_end_frac: 0.2,
          event_label: 'Unboxing kemasan utuh merek Riliza terbaca',
          shot_type: 'medium',
          polarity: 'process',
          motion_score: 0.6,
          sharpness_score: 0.9,
          unboxing_stage: 'full_unboxing_sequence',
          is_unboxing_reveal: true,
          is_packaging_hero: true,
          brand_visibility_score: 0.95,
          visible_text_ocr: ['RILIZA'],
          has_product_visible: true,
          has_meaningful_activity: true,
          usable: true,
        },
      ],
    },
    {
      id: 'e_detail',
      campaign_id: 'c1',
      sha256: 'sha-detail',
      filename: 'b.mp4',
      media_key: 'm_b',
      bucket: 'detail',
      media_role: 'detail',
      status: 'available',
      durasi: 12,
      size_bytes: 1,
      added_at: '2026-01-01T00:00:00Z',
      visual_events: [
        {
          start_frac: 0,
          end_frac: 0.25,
          event_label: 'Detail jahitan',
          shot_type: 'close-up',
          polarity: 'neutral',
          motion_score: 0.3,
          sharpness_score: 0.9,
          content_category: 'detail_produk',
          has_product_visible: true,
          has_meaningful_activity: true,
          usable: true,
        },
      ],
    },
    {
      id: 'e_hook',
      campaign_id: 'c1',
      sha256: 'sha-hook',
      filename: 'c.mp4',
      media_key: 'm_c',
      bucket: 'demo',
      media_role: 'demo',
      status: 'available',
      durasi: 12,
      size_bytes: 1,
      added_at: '2026-01-01T00:00:00Z',
      visual_events: [],
    },
  ];
  const hints = terapkanPengenalanProdukLokal({
    slots,
    sourceEntries,
    videoSumber: [
      { id: 1, file: 'a.mp4', path: 'm_a', durasi: 12, role: 'demo' },
      { id: 2, file: 'b.mp4', path: 'm_b', durasi: 12, role: 'detail' },
      { id: 3, file: 'c.mp4', path: 'm_c', durasi: 12, role: 'demo' },
    ],
    namaProduk: 'Celana Riliza',
  });
  assert.equal(slots[1].pengenalan_peran, 'pengenalan_utama');
  assert.equal(slots[1].video_id, 1);
  assert.equal(slots[1].rangkaian_lengkap, true);
  assert.equal(slots[1].pengenalan_tingkat, 'penuh');
  assert.equal(auditAntiUlangLokal(rencana(slots)).ada, false);
  assert.ok(Array.isArray(hints));
});

test('G10 lokal kandidat/manual: unboxing terpakai tidak di puncak alternatif bukan-utama', () => {
  const r = rencana([
    slot({
      indeks: 0,
      mulai: 0,
      akhir: 2,
      segmen_indeks: 1,
      segmen_nama: 'PRODUCT REVEAL + CURIOSITY',
      segmen_subtype: 'reveal_curiosity',
      sub_indeks: 0,
      pengenalan_peran: 'pengenalan_utama',
      rangkaian_lengkap: true,
      sceneKey: 'unboxing:1:e_demo:ev0.00',
      unit: 'e_demo:ev0.00',
      video_id: 1,
      sumber_mulai: 0,
      teks_asli: 'Kenalin Riliza',
    }),
    slot({
      indeks: 1,
      mulai: 2,
      akhir: 4,
      segmen_indeks: 2,
      segmen_nama: 'DETAIL',
      segmen_subtype: 'detail',
      sub_indeks: 0,
      pengenalan_peran: 'bukan_pengenalan',
      video_id: 2,
      video_file: 'b.mp4',
      video_path: 'm_b',
      sumber_mulai: 0,
      kategori_media: 'detail',
      teks_asli: 'Detail jahitan',
    }),
  ]);
  const sourceEntries: any[] = [
    {
      id: 'e_demo',
      campaign_id: 'c1',
      sha256: 'sha-demo',
      filename: 'a.mp4',
      media_key: 'm_a',
      bucket: 'demo',
      durasi: 12,
      visual_events: [
        {
          start_frac: 0,
          end_frac: 0.25,
          event_label: 'Unboxing Riliza',
          shot_type: 'medium',
          polarity: 'process',
          motion_score: 0.6,
          unboxing_stage: 'full_unboxing_sequence',
          is_packaging_hero: true,
          brand_visibility_score: 0.95,
          visible_text_ocr: ['RILIZA'],
          has_product_visible: true,
          has_meaningful_activity: true,
          usable: true,
        },
      ],
    },
  ];
  const ranked = generateLocalKandidatRanked(r, 1, sourceEntries);
  assert.ok(ranked.alternatif.length > 0);
  assert.equal((ranked.alternatif[0] as any).bentrok_adegan, false);
  assert.notEqual((ranked.alternatif[0] as any).sceneKey, 'unboxing:1:e_demo:ev0.00');
});

test('G10 lokal hold: hold yang menimpa slot ketiga dibatalkan', () => {
  const slots: any[] = [
    slot({ indeks: 0, video_id: 1, sumber_mulai: 0, sumber_durasi: 2, affiliate_pillar: 'penjelasan_produk', kategori_media: 'demo' }),
    slot({ indeks: 1, video_id: 2, video_file: 'b.mp4', sumber_mulai: 0, sumber_durasi: 2, affiliate_pillar: 'penjelasan_produk', kategori_media: 'demo' }),
    slot({ indeks: 2, video_id: 1, sumber_mulai: 2.2, sumber_durasi: 2, affiliate_pillar: 'penjelasan_produk', kategori_media: 'demo' }),
  ];
  const hasil = assignVisualHoldGroups(slots, {
    sourceDurationsByVideoId: new Map([[1, 12], [2, 12]]),
  });
  assert.equal(hasil.slots[1].hold_with_prev, false);
  assert.equal(hasil.slots[1].video_id, 2);
});

test('G10 lokal post-QC: alternatif menimpa non-tetangga ditolak, bebas dipilih; tanpa bebas terflag', () => {
  const r = rencana([
    slot({ indeks: 0, mulai: 0, akhir: 2, video_id: 1, sumber_mulai: 0 }),
    slot({ indeks: 1, mulai: 2, akhir: 4, video_id: 2, video_file: 'b.mp4', video_path: 'm_b', sumber_mulai: 0, kategori_media: 'detail' }),
    slot({
      indeks: 2,
      mulai: 4,
      akhir: 6,
      video_id: 2,
      video_file: 'b.mp4',
      video_path: 'm_b',
      sumber_mulai: 5,
      kategori_media: 'detail',
      kandidat_alternatif: [
        { video_id: 1, video_file: 'a.mp4', video_path: 'm_a', sumber_mulai: 0.5, sumber_durasi: 2, alasan: 'bentrok slot 0', skor_kecocokan: 99 },
        { video_id: 3, video_file: 'c.mp4', video_path: 'm_c', sumber_mulai: 0, sumber_durasi: 2, alasan: 'bebas', skor_kecocokan: 70 },
      ],
    }),
  ]);
  const repaired = repairLocalImpactedSlotsForPostQc(r, {
    freeze_segments: [{ start: 4.2, end: 5 }],
    black_segments: [],
  } as any);
  assert.deepEqual(repaired, [2]);
  assert.equal(r.slot[2].video_id, 3);
  assert.equal(auditAntiUlangLokal(r).ada, false);

  const r2 = rencana([
    slot({ indeks: 0, mulai: 0, akhir: 2, video_id: 1, sumber_mulai: 0 }),
    slot({
      indeks: 1,
      mulai: 2,
      akhir: 4,
      video_id: 2,
      video_file: 'b.mp4',
      video_path: 'm_b',
      sumber_mulai: 0,
      kategori_media: 'detail',
      kandidat_alternatif: [
        { video_id: 1, video_file: 'a.mp4', video_path: 'm_a', sumber_mulai: 0.5, sumber_durasi: 2, alasan: 'bentrok', skor_kecocokan: 99 },
      ],
    }),
  ]);
  const repaired2 = repairLocalImpactedSlotsForPostQc(r2, {
    freeze_segments: [{ start: 2.2, end: 3 }],
    black_segments: [],
  } as any);
  assert.deepEqual(repaired2, []);
  assert.equal(r2.slot[1].video_id, 2);
  assert.equal((r2.slot[1] as any).footage_kurang, true);
});
