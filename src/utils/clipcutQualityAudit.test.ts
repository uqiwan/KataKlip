/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditAndAutoFixLocalRencana,
  classifyNarrativeRoleDetailed,
  realignCuesToSpeechIntervals,
  splitIntoNarrationSentences,
} from './clipcutQualityAudit';
import type { Rencana } from '../types/clipcut';
import type { LocalLedgerRecord } from '../services/clipcutLocalDb';

test('splitIntoNarrationSentences splits sentences accurately without breaking Rp. or decimal numbers', () => {
  const text =
    'Capek baju kusut padahal cuma Rp. 50.000? Ini dia solusinya, cukup 1.5 menit langsung rapi! Buruan cek keranjang kuning.';
  const out = splitIntoNarrationSentences(text);
  assert.equal(out.length, 3);
  assert.ok(out[0].includes('Rp. 50.000'));
  assert.ok(out[1].includes('1.5 menit'));
});

test('realignCuesToSpeechIntervals snaps cuts to acoustic silences while keeping full untouched VO duration', () => {
  const cues = [
    { index: 1, start: 0, end: 3.0, text: 'Kalimat pembuka pertama.' },
    { index: 2, start: 3.0, end: 6.0, text: 'Demo cara pemakaian produk.' },
    { index: 3, start: 6.0, end: 9.0, text: 'Cek keranjang sekarang.' },
  ];
  const aligned = realignCuesToSpeechIntervals(
    cues,
    {
      duration: 9.2,
      speechStart: 0.1,
      speechEnd: 9.0,
      intervals: [
        { start: 0.1, end: 2.5 },
        { start: 2.7, end: 5.8 },
        { start: 6.0, end: 9.0 },
      ],
      silences: [
        { start: 2.5, end: 2.7 },
        { start: 5.8, end: 6.0 },
      ],
    },
    9.2
  );
  assert.equal(aligned[0].start, 0);
  assert.equal(aligned[aligned.length - 1].end, 9.2);
  assert.ok(Math.abs(aligned[0].end - 2.67) < 0.05);
  assert.ok(Math.abs(aligned[1].end - 5.97) < 0.05);
});

test('classifyNarrativeRoleDetailed distinguishes demo action vs detail texture cues', () => {
  const demoRole = classifyNarrativeRoleDetailed('Tinggal semprot lalu usap merata ke seluruh kain.');
  assert.equal(demoRole.preferredMode, 'demo');

  const detailRole = classifyNarrativeRoleDetailed('Lihat detail jahitan dan tekstur bahan katun premiumnya.');
  assert.equal(detailRole.preferredMode, 'detail');
});

test('auditAndAutoFixLocalRencana fixes VO drift, black/blur segments, and Demo/Detail mismatches', () => {
  const rencana: Rencana = {
    proyek: 'p_test',
    audio: 'vo.wav',
    durasi_audio: 8.0,
    produk: {
      nama_produk: 'Serum Glow',
      kategori_produk: 'skincare',
      daftar_bukti: [],
      hook_text: 'Kulit kusam?',
      cta_text: 'Cek keranjang!',
      preset: 'ugc_natural',
    },
    pengaturan: { trim_hening_vo: false },
    video_sumber: [
      { id: 1, file: 'demo_pakai.mp4', path: 'm_demo', durasi: 6, role: 'demo' },
      { id: 2, file: 'detail_tekstur.mp4', path: 'm_detail', durasi: 6, role: 'detail' },
    ],
    slot: [
      {
        indeks: 0,
        mulai: 0,
        akhir: 3.5,
        durasi: 3.5,
        teks_asli: 'Cara pakai serum ini tinggal oles tipis ke wajah.',
        teks_terjemahan: 'Cara pakai serum ini tinggal oles tipis ke wajah.',
        padat: false,
        video_id: 2,
        video_file: 'detail_tekstur.mp4',
        video_path: 'm_detail',
        sumber_mulai: 0,
        sumber_durasi: 3.5,
        faktor_slowmo: 1,
        arah_zoom: 'in',
        kekuatan_zoom: 0.03,
        jenis_bidikan: 'close_up',
        isi_utama: null,
        peran_alur: 'demo',
        alasan: '',
        label_bukti: [],
        terkunci: false,
        kategori_media: 'detail',
      },
      {
        indeks: 1,
        mulai: 3.5,
        akhir: 7.0,
        durasi: 3.5,
        teks_asli: 'Lihat tekstur kemasan dan label botolnya yang elegan.',
        teks_terjemahan: 'Lihat tekstur kemasan dan label botolnya yang elegan.',
        padat: false,
        video_id: 1,
        video_file: 'demo_pakai.mp4',
        video_path: 'm_demo',
        sumber_mulai: 0.1,
        sumber_durasi: 3.5,
        faktor_slowmo: 1,
        arah_zoom: 'out',
        kekuatan_zoom: 0.03,
        jenis_bidikan: 'medium',
        isi_utama: null,
        peran_alur: 'bukti',
        alasan: '',
        label_bukti: [],
        terkunci: false,
        kategori_media: 'demo',
      },
    ],
  };

  const sources: LocalLedgerRecord[] = [
    {
      id: 'l_demo',
      campaign_id: 'c1',
      sha256: 'a',
      filename: 'demo_pakai.mp4',
      bucket: 'demo',
      media_role: 'demo',
      status: 'available',
      durasi: 6,
      size_bytes: 1000,
      media_key: 'm_demo',
      added_at: '2026-01-01T00:00:00Z',
      best_moments: [
        {
          start_sec: 2.0,
          end_sec: 4.5,
          start_frac: 0.33,
          end_frac: 0.75,
          score: 92,
          sharpness: 0.78,
          motion: 0.65,
          avg_luma: 0.5,
          is_scene_peak: true,
          recommended_mode: 'demo',
          label: 'Oles serum ke wajah',
        },
      ],
      visual_events: [
        {
          start_frac: 0,
          end_frac: 0.2,
          event_label: 'Gelap',
          shot_type: 'medium',
          polarity: 'neutral',
          motion_score: 0.1,
          sharpness_score: 0.1,
          avg_luma: 0.04,
          is_black: true,
          is_blurry: true,
          usable: false,
        },
      ],
    },
    {
      id: 'l_detail',
      campaign_id: 'c1',
      sha256: 'b',
      filename: 'detail_tekstur.mp4',
      bucket: 'detail',
      media_role: 'detail',
      status: 'available',
      durasi: 6,
      size_bytes: 1000,
      media_key: 'm_detail',
      added_at: '2026-01-01T00:00:00Z',
      best_moments: [
        {
          start_sec: 1.0,
          end_sec: 3.5,
          start_frac: 0.16,
          end_frac: 0.58,
          score: 90,
          sharpness: 0.85,
          motion: 0.25,
          avg_luma: 0.55,
          recommended_mode: 'detail',
          label: 'Close-up tekstur botol',
        },
      ],
    },
  ];

  const res = auditAndAutoFixLocalRencana({
    rencana,
    sourceEntries: sources,
    voDuration: 8.0,
    applyFix: true,
  });

  const totalDur = res.rencana.slot.reduce((acc, s) => acc + s.durasi, 0);
  assert.ok(Math.abs(totalDur - 8.0) < 0.05);
  assert.ok(res.fixedCount >= 2);
  assert.equal(res.rencana.slot[0].kategori_media, 'demo');
  assert.equal(res.validasiPatch.bebas_blur_hitam, 100);
});
