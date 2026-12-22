/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gelombang 3: kunci cache render final + keputusan hwaccel terjaga.
 * Mesin uji Linux tanpa GPU: yang dibuktikan di sini adalah pembangunan
 * argumen dan keputusan dukungan filter, BUKAN eksekusi Mac/NVIDIA/VAAPI.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  bacaMetaCacheFinal,
  cacheFinalDinonaktifkanDariEnv,
  canonicalJsonUntukCache,
  hapusHasilCacheFinal,
  hitungKunciCacheFinal,
  pathFileCacheFinal,
  simpanHasilCacheFinal,
  type KunciCacheFinalParams,
} from './utils/content_cache.ts';
import {
  bangunArgumenDecodeHwaccel,
  bangunArgumenDecodeSajaHwaccel,
  hwaccelDinonaktifkanDariEnv,
  namaFilterScaleGpu,
  putuskanDecodeSajaHwaccel,
  putuskanHwaccelPotongan,
  resolveSourceProxyCacheDir,
} from './ffmpeg.ts';

function paramsDasar(patch: Partial<KunciCacheFinalParams> = {}): KunciCacheFinalParams {
  return {
    versiRender: 'g3-1',
    rencana: {
      proyek: 'uji',
      dibuat_pada: '2026-01-01T00:00:00Z',
      ringkasan: { render_jalur: 'satu_encode' },
      audio: '/proj/vo.wav',
      durasi_audio: 18,
      slot: [
        { video_path: '/proj/clip_a.mp4', sumber_mulai: 1, durasi: 3 },
        { video_path: '/proj/clip_b.mp4', sumber_mulai: 2, durasi: 4 },
      ],
      overlay: {
        hook_text: 'BERHENTI SCROLL',
        subtitle_aktif: true,
        watermark_text: '@toko',
        progress_bar_aktif: true,
        cta_text: 'CEK SEKARANG',
      },
      pengaturan: { render_quality_preset: 'cepat_720p' },
    },
    cfg: {
      lebar: 720,
      tinggi: 1280,
      fps: 30,
      render_quality_preset: 'cepat_720p',
      bgm_volume: 0.18,
      folder_output: '/out',
      workspace_proyek: '/ws',
    },
    hashAset: {
      audio_vo: 'a'.repeat(64),
      bgm: 'b'.repeat(64),
      footage: ['c'.repeat(64), 'd'.repeat(64)],
      sfx: ['sfx_awal=' + 'e'.repeat(64)],
      sfx_transisi: ['f'.repeat(64)],
    },
    gantiPathAset: new Map([
      ['/proj/vo.wav', 'sha256:' + 'a'.repeat(64)],
      ['/proj/clip_a.mp4', 'sha256:' + 'c'.repeat(64)],
      ['/proj/clip_b.mp4', 'sha256:' + 'd'.repeat(64)],
    ]),
    encoderArgs: ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23'],
    hwCodec: null,
    opsiRender: { lebar: 720, tinggi: 1280, fps: 30, preset_kualitas: 'cepat_720p' },
    ...patch,
  };
}

test('kunci cache final stabil untuk input sama dan abaikan field volatil', () => {
  const kunci = hitungKunciCacheFinal(paramsDasar());
  assert.equal(hitungKunciCacheFinal(paramsDasar()), kunci);
  // ringkasan/dibuat_pada/nama proyek/folder output berubah: kunci sama.
  const volatil = paramsDasar();
  (volatil.rencana as any).ringkasan = { render_jalur: 'cache_final' };
  (volatil.rencana as any).dibuat_pada = '2027-06-01T00:00:00Z';
  (volatil.rencana as any).proyek = 'nama-lain';
  (volatil.cfg as any).folder_output = '/out-lain';
  assert.equal(hitungKunciCacheFinal(volatil), kunci);
});

test('kunci cache final berubah bila overlay/preset/aset/encoder berubah', () => {
  const kunci = hitungKunciCacheFinal(paramsDasar());

  const overlayBerubah = paramsDasar();
  (overlayBerubah.rencana as any).overlay.watermark_text = '@lain';
  assert.notEqual(hitungKunciCacheFinal(overlayBerubah), kunci, 'watermark');

  const subtitleBerubah = paramsDasar();
  (subtitleBerubah.rencana as any).overlay.subtitle_aktif = false;
  assert.notEqual(hitungKunciCacheFinal(subtitleBerubah), kunci, 'subtitle');

  const progressBerubah = paramsDasar();
  (progressBerubah.rencana as any).overlay.progress_bar_aktif = false;
  assert.notEqual(hitungKunciCacheFinal(progressBerubah), kunci, 'progress');

  const presetBerubah = paramsDasar();
  (presetBerubah.cfg as any).render_quality_preset = 'standar_1080p';
  (presetBerubah.cfg as any).lebar = 1080;
  (presetBerubah.cfg as any).tinggi = 1920;
  assert.notEqual(hitungKunciCacheFinal(presetBerubah), kunci, 'preset/dimensi');

  const fpsBerubah = paramsDasar();
  (fpsBerubah.cfg as any).fps = 24;
  assert.notEqual(hitungKunciCacheFinal(fpsBerubah), kunci, 'fps');

  const asetBerubah = paramsDasar();
  asetBerubah.hashAset = { ...asetBerubah.hashAset, audio_vo: '9'.repeat(64) };
  assert.notEqual(hitungKunciCacheFinal(asetBerubah), kunci, 'isi VO berubah');

  const bgmBerubah = paramsDasar();
  bgmBerubah.hashAset = { ...bgmBerubah.hashAset, bgm: null };
  assert.notEqual(hitungKunciCacheFinal(bgmBerubah), kunci, 'BGM hilang');

  const footageBerubah = paramsDasar();
  footageBerubah.hashAset = {
    ...footageBerubah.hashAset,
    footage: ['c'.repeat(64), '8'.repeat(64)],
  };
  assert.notEqual(hitungKunciCacheFinal(footageBerubah), kunci, 'isi footage berubah');

  const encoderBerubah = paramsDasar({
    encoderArgs: ['-c:v', 'h264_videotoolbox', '-b:v', '4500k'],
    hwCodec: 'videotoolbox',
  });
  assert.notEqual(hitungKunciCacheFinal(encoderBerubah), kunci, 'encoder berubah');

  const slotBerubah = paramsDasar();
  (slotBerubah.rencana as any).slot[0].sumber_mulai = 5;
  assert.notEqual(hitungKunciCacheFinal(slotBerubah), kunci, 'rencana slot berubah');
});

test('canonicalJsonUntukCache mengurutkan kunci dan mengganti path aset', () => {
  const a = canonicalJsonUntukCache(
    { b: 1, a: { d: '/proj/clip_a.mp4', c: 2 } },
    { gantiString: new Map([['/proj/clip_a.mp4', 'sha256:abc']]) }
  );
  const b = canonicalJsonUntukCache(
    { a: { c: 2, d: '/pindah/clip_a.mp4' }, b: 1 },
    { gantiString: new Map([['/pindah/clip_a.mp4', 'sha256:abc']]) }
  );
  assert.equal(a, b, 'path beda isi sama -> kanonis sama');
});

test('simpan/baca/hapus hasil cache final atomik dengan meta', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipcut-cache-final-'));
  try {
    const sumber = path.join(dir, 'hasil.mp4');
    fs.writeFileSync(sumber, Buffer.alloc(2048, 7));
    const kunci = 'abc123';
    assert.equal(
      simpanHasilCacheFinal(dir, kunci, sumber, {
        lebar: 720,
        tinggi: 1280,
        fps: 30,
        durasi_detik: 18,
        preset: 'cepat_720p',
        encoder: 'libx264',
      }),
      true
    );
    assert.equal(fs.statSync(pathFileCacheFinal(dir, kunci)).size, 2048);
    const meta = bacaMetaCacheFinal(dir, kunci);
    assert.equal(meta?.kunci, kunci);
    assert.equal(meta?.ukuran_bytes, 2048);
    assert.equal(meta?.preset, 'cepat_720p');
    hapusHasilCacheFinal(dir, kunci);
    assert.equal(fs.existsSync(pathFileCacheFinal(dir, kunci)), false);
    assert.equal(bacaMetaCacheFinal(dir, kunci), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kill-switch cache final dari env', () => {
  assert.equal(cacheFinalDinonaktifkanDariEnv({}), false);
  assert.equal(cacheFinalDinonaktifkanDariEnv({ KATAKLIP_CACHE_FINAL: '0' }), true);
  assert.equal(cacheFinalDinonaktifkanDariEnv({ KATAKLIP_CACHE_FINAL: 'off' }), true);
  assert.equal(cacheFinalDinonaktifkanDariEnv({ KATAKLIP_CACHE_FINAL: '1' }), false);
});

test('argumen decode hwaccel per codec + kill-switch KATAKLIP_HWACCEL=0', () => {
  assert.deepEqual(bangunArgumenDecodeHwaccel('videotoolbox', {}), [
    '-hwaccel',
    'videotoolbox',
    '-hwaccel_output_format',
    'videotoolbox_vld',
  ]);
  assert.deepEqual(bangunArgumenDecodeHwaccel('nvenc', {}), [
    '-hwaccel',
    'cuda',
    '-hwaccel_output_format',
    'cuda',
  ]);
  const vaapi = bangunArgumenDecodeHwaccel('vaapi', {});
  assert.ok(vaapi.includes('-hwaccel') && vaapi.includes('vaapi'));
  assert.ok(vaapi.includes('/dev/dri/renderD128'));
  assert.deepEqual(bangunArgumenDecodeHwaccel('nvenc', { KATAKLIP_HWACCEL: '0' }), []);
  assert.deepEqual(bangunArgumenDecodeHwaccel(null, {}), []);
  assert.equal(hwaccelDinonaktifkanDariEnv({ KATAKLIP_HWACCEL: 'false' }), true);
  assert.equal(hwaccelDinonaktifkanDariEnv({}), false);
  assert.equal(namaFilterScaleGpu('videotoolbox'), 'scale_vt');
  assert.equal(namaFilterScaleGpu('nvenc'), 'scale_cuda');
  assert.equal(namaFilterScaleGpu('vaapi'), 'scale_vaapi');
});

function keputusanDasar(patch: Record<string, unknown> = {}) {
  return putuskanHwaccelPotongan({
    hwCodec: 'nvenc',
    isHardware: true,
    env: {},
    adaOverlay: false,
    hdr: false,
    blur: false,
    pipAtauSplit: false,
    boomerang: false,
    grafKompleks: false,
    codecSumber: 'h264',
    bitDepth: 8,
    pixFmt: 'yuv420p',
    filterScaleTersedia: true,
    decodePernahGagal: false,
    ...patch,
  } as Parameters<typeof putuskanHwaccelPotongan>[0]);
}

test('hwaccel hanya untuk graf sederhana dengan encoder hardware', () => {
  const pakai = keputusanDasar();
  assert.equal(pakai.pakai, true);
  assert.equal(pakai.filterScale, 'scale_cuda');
  assert.ok(pakai.inputArgs.includes('cuda'));

  assert.equal(keputusanDasar({ hwCodec: 'videotoolbox' }).filterScale, 'scale_vt');
  assert.equal(keputusanDasar({ hwCodec: 'vaapi' }).filterScale, 'scale_vaapi');

  // Encoder CPU tidak pernah memakai hwaccel.
  assert.equal(keputusanDasar({ isHardware: false, hwCodec: null }).pakai, false);
  // Graf kompleks/overlay/HDR/blur/PiP/boomerang tetap CPU.
  for (const patch of [
    { adaOverlay: true },
    { hdr: true },
    { blur: true },
    { pipAtauSplit: true },
    { boomerang: true },
    { grafKompleks: true },
  ]) {
    const k = keputusanDasar(patch);
    assert.equal(k.pakai, false, JSON.stringify(patch));
    assert.deepEqual(k.inputArgs, []);
  }
  // Sumber tidak aman untuk decode GPU.
  assert.equal(keputusanDasar({ codecSumber: 'av1' }).pakai, false);
  assert.equal(keputusanDasar({ bitDepth: 10, pixFmt: 'yuv420p10le' }).pakai, false);
  assert.equal(keputusanDasar({ pixFmt: 'yuv422p' }).pakai, false);
  // Filter scale GPU tidak ada di build ffmpeg.
  assert.equal(keputusanDasar({ filterScaleTersedia: false }).pakai, false);
  // Kill-switch dan kegagalan decode sebelumnya.
  assert.equal(keputusanDasar({ env: { KATAKLIP_HWACCEL: '0' } }).pakai, false);
  assert.equal(keputusanDasar({ decodePernahGagal: true }).pakai, false);
});

// --- Gelombang 17: decode hardware saja untuk graf kompleks/overlay ---

function keputusanDecodeSajaDasar(patch: Record<string, unknown> = {}) {
  return putuskanDecodeSajaHwaccel({
    hwCodec: 'videotoolbox',
    isHardware: true,
    env: {},
    hdr: false,
    codecSumber: 'hevc',
    bitDepth: 8,
    pixFmt: 'yuv420p',
    lebarSumber: 1080,
    tinggiSumber: 1920,
    decodePernahGagal: false,
    ...patch,
  } as Parameters<typeof putuskanDecodeSajaHwaccel>[0]);
}

test('Gelombang 17 decode-saja: VideoToolbox tanpa output_format agar filter CPU tetap jalan', () => {
  // Tanpa -hwaccel_output_format frame hasil decode hardware diunduh
  // ke memori sistem: overlay/crop animasi/eq CPU tidak berubah.
  assert.deepEqual(bangunArgumenDecodeSajaHwaccel('videotoolbox', {}), [
    '-hwaccel',
    'videotoolbox',
  ]);
  assert.deepEqual(bangunArgumenDecodeSajaHwaccel('nvenc', {}), ['-hwaccel', 'cuda']);
  // VAAPI butuh hwdownload eksplisit di graf: tetap CPU untuk graf kompleks.
  assert.deepEqual(bangunArgumenDecodeSajaHwaccel('vaapi', {}), []);
  assert.deepEqual(bangunArgumenDecodeSajaHwaccel('videotoolbox', { KATAKLIP_HWACCEL: '0' }), []);
  assert.deepEqual(bangunArgumenDecodeSajaHwaccel(null, {}), []);

  const pakai = keputusanDecodeSajaDasar();
  assert.equal(pakai.pakai, true);
  assert.deepEqual(pakai.inputArgs, ['-hwaccel', 'videotoolbox']);
  assert.equal(keputusanDecodeSajaDasar({ hwCodec: 'nvenc', codecSumber: 'h264' }).pakai, true);
});

test('Gelombang 17 decode-saja menolak sumber yang tidak aman/sepadan', () => {
  for (const patch of [
    { isHardware: false, hwCodec: null },
    { hwCodec: 'vaapi' },
    { env: { KATAKLIP_HWACCEL: '0' } },
    { decodePernahGagal: true },
    { hdr: true },
    { codecSumber: 'av1' },
    { bitDepth: 10, pixFmt: 'yuv420p10le' },
    { pixFmt: 'yuv422p' },
    // Sumber kecil: biaya transfer frame tidak sepadan.
    { lebarSumber: 540, tinggiSumber: 960 },
    { lebarSumber: 640, tinggiSumber: 480 },
  ]) {
    const k = keputusanDecodeSajaDasar(patch);
    assert.equal(k.pakai, false, JSON.stringify(patch));
    assert.deepEqual(k.inputArgs, []);
  }
  // Batas 1280 sisi panjang (720p landscape) sudah sepadan.
  assert.equal(keputusanDecodeSajaDasar({ lebarSumber: 1280, tinggiSumber: 720 }).pakai, true);
});

test('Gelombang 17 cache proxy bersama antar folder video batch', () => {
  // Struktur campaign: semua video berbagi satu folder proxy.
  assert.equal(
    resolveSourceProxyCacheDir('/ws/campaign/videos/video-01'),
    path.join('/ws/campaign', '_cache', 'web_proxies')
  );
  assert.equal(
    resolveSourceProxyCacheDir('/ws/campaign/videos/video-30'),
    resolveSourceProxyCacheDir('/ws/campaign/videos/video-01')
  );
  // Proyek tunggal di luar struktur videos tetap lokal.
  assert.equal(
    resolveSourceProxyCacheDir('/ws/proyek-tunggal'),
    path.join('/ws/proyek-tunggal', '_cache', 'web_proxies')
  );
});
