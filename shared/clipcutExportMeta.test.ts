/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buatKomentarPancinganIndonesia,
  buatMarkdownRingkasanBatch,
  buatMarkdownUploadItem,
  buatPaketCaptionUpload,
  type MinimalRencanaForExport,
} from './clipcutExportMeta.ts';

const SAMPLE_RENCANA: MinimalRencanaForExport = {
  proyek: 'Serum_Glow_01',
  judul_skrip: 'Serum Glow 7 Hari',
  durasi_audio: 22,
  produk: {
    nama_produk: 'Serum Glow Vit C 10%',
    kategori_produk: 'skincare',
    hook_text: 'Kusam langsung cerah dalam 7 hari?!',
    cta_text: 'Cek keranjang kuning sebelum promo habis!',
    social_caption: 'Cobain Serum Glow Vit C 10% yang lagi viral ini!',
    hashtags: ['#serumvitc', '#glowingcepat'],
    angle: 'Review Jujur Pemakaian',
  },
  pengaturan: {
    platform_target: 'tiktok',
  },
  overlay: {
    hook_text: 'Kusam langsung cerah dalam 7 hari?!',
    cta_text: 'Cek keranjang kuning sebelum promo habis!',
    cta_jenis: 'keranjang',
    promo_badge_text: 'DISKON 40%',
    durasi_video_total: 22,
  },
  slot: [
    {
      fase_pacing: 'body',
      peran_alur: 'Bukti',
      teks_asli: 'Teksturnya ringan cepat meresap tanpa lengket di kulit.',
    },
  ],
};

test('buatKomentarPancinganIndonesia menghasilkan 4 komentar pancingan bahasa Indonesia', () => {
  const comments = buatKomentarPancinganIndonesia(SAMPLE_RENCANA, 'tiktok');
  assert.equal(comments.length, 4);
  for (const c of comments) {
    assert.ok(c.length > 15);
  }
  assert.ok(comments.some((c) => /komen|pilih|tim|tulis|menurutmu/i.test(c)));
  assert.ok(comments.some((c) => /keranjang/i.test(c)));
});

test('buatMarkdownUploadItem membungkus setiap bagian dengan blok kode 1-klik copy terpisah', () => {
  const md = buatMarkdownUploadItem({
    rencana: SAMPLE_RENCANA,
    videoFilename: 'S01_Serum_Glow.mp4',
    videoTitle: 'Serum Glow 7 Hari',
    orderNumber: 1,
    platformOverride: 'tiktok',
  });

  assert.ok(md.includes('## 1. Judul Utama Video'));
  assert.ok(md.includes('## 2. Alternatif Judul Singkat'));
  assert.ok(md.includes('## 3. Hook Cover / Teks Sampul'));
  assert.ok(md.includes('## 4. Caption Siap Tempel (Dengan Hashtag)'));
  assert.ok(md.includes('## 5. Isi Caption Saja (Tanpa Hashtag)'));
  assert.ok(md.includes('## 6. Metatag & Hashtag'));
  assert.ok(md.includes('## 7. Teks CTA / Ajakan Aksi'));
  assert.ok(md.includes('## 8. Komentar Pancingan Interaksi (Bahasa Indonesia)'));

  const fenceCount = (md.match(/```text/g) || []).length;
  // 7 item utama + 4 komentar pancingan = 11 blok kode terpisah
  assert.equal(fenceCount, 11);
});

test('buatMarkdownRingkasanBatch membuat tabel dan blok kode terpisah per video', () => {
  const md = buatMarkdownRingkasanBatch({
    campaignTitle: 'Batch Skincare Mei',
    productName: 'Serum Glow Vit C 10%',
    platformTarget: 'shopee',
    items: [
      {
        orderNumber: 1,
        videoFilename: 'S01_Serum.mp4',
        mdFilename: 'S01_Serum_UPLOAD.md',
        rencana: SAMPLE_RENCANA,
        videoTitle: 'Serum Glow 7 Hari',
      },
    ],
  });

  const paket = buatPaketCaptionUpload(SAMPLE_RENCANA, 'shopee');
  assert.equal(paket.comment_starters.length, 4);
  assert.ok(md.includes('| 1 | `S01_Serum.mp4` | `S01_Serum_UPLOAD.md` |'));
  assert.ok(md.includes('### Komentar Pancingan 1'));
  assert.ok(md.includes('### Komentar Pancingan 2'));
  assert.equal((md.match(/```text/g) || []).length, 8);
});
