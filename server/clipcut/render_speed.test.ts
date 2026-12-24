/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buatKonfigurasiDefault, terapkanPresetKualitas } from './config.ts';
import { defaultStudioSettings, normalizeStudioSettings } from './studio_manager.ts';
import {
  buildIntermediateEncoderArgs,
  buildLibx264EncoderConfig,
  computeBoundedFfmpegThreads,
  putuskanNormalisasiSumber,
} from './ffmpeg.ts';
import {
  buildFastBatchAudioFilter,
  bangunFilterProgressBarPotongan,
  geserOverlayUntukPotongan,
  hitungKunciOverlayPotongan,
  pecahAssUntukPotongan,
  pilihJalurRender,
} from './edl.ts';
import type { InfoVideo, OverlayInfo } from './types.ts';
import {
  enqueueQueueJobs,
  hitungWorkerAntreanDibutuhkan,
  initQueueWorker,
  resolveSafeQueueMaxWorkers,
} from './queue_worker.ts';

test('default render quality preset adalah standar_1080p untuk hasil tajam siap rilis', () => {
  const cfg = buatKonfigurasiDefault();
  assert.equal(cfg.render_quality_preset, 'standar_1080p');
  assert.equal(cfg.lebar, 1080);
  assert.equal(cfg.tinggi, 1920);

  const studioDefault = defaultStudioSettings();
  assert.equal(studioDefault.render_quality_preset, 'standar_1080p');
  assert.equal(normalizeStudioSettings({}).render_quality_preset, 'standar_1080p');

  terapkanPresetKualitas(cfg, 'cepat_720p');
  assert.equal(cfg.render_quality_preset, 'cepat_720p');
  assert.equal(cfg.lebar, 720);
  assert.equal(cfg.tinggi, 1280);
});

test('computeBoundedFfmpegThreads membagi thread secara proporsional saat worker paralel aktif', () => {
  assert.equal(computeBoundedFfmpegThreads(1, 8), 0);
  assert.equal(computeBoundedFfmpegThreads(2, 8), 4);
  assert.equal(computeBoundedFfmpegThreads(3, 8), 2);
  assert.equal(computeBoundedFfmpegThreads(12, 4), 1);
});

test('encoder libx264 meneruskan pembagian thread worker paralel ke argumen -threads', () => {
  const cfg = buatKonfigurasiDefault();
  const threadsOf = (args: string[]) => args[args.indexOf('-threads') + 1];
  // Satu proses final: 0 = semua core. Worker paralel: thread dibatasi.
  assert.equal(threadsOf(buildLibx264EncoderConfig(cfg, 1).videoCodecArgs), '0');
  const parallel = Number(threadsOf(buildLibx264EncoderConfig(cfg, 4).videoCodecArgs));
  assert.ok(parallel >= 1);
  assert.equal(
    threadsOf(buildIntermediateEncoderArgs(buildLibx264EncoderConfig(cfg, 4), cfg, 4)),
    String(parallel)
  );
  // Konfigurasi eksplisit pengguna tetap menang.
  cfg.ffmpeg_threads = 3;
  assert.equal(threadsOf(buildLibx264EncoderConfig(cfg, 4).videoCodecArgs), '3');
});

test('buildFastBatchAudioFilter menggunakan 1-pass dynaudnorm dan alimiter tanpa 2-pass loudnorm', () => {
  const filterDefault = buildFastBatchAudioFilter();
  assert.ok(filterDefault.includes('dynaudnorm=f=150:g=15'));
  assert.ok(filterDefault.includes('alimiter=limit=0.95'));
  assert.ok(!filterDefault.includes('loudnorm'));

  const filterLoop = buildFastBatchAudioFilter({ isSeamlessLoop: true, durTotalVideo: 15 });
  assert.ok(filterLoop.includes('afade=t=in'));
  assert.ok(filterLoop.includes('afade=t=out'));
});

test('enqueueQueueJobs menyimpan quality_override standar_1080p untuk Render HD ulang', () => {
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'clipcut-qtest-'));
  const tmpOut = path.join(tmpWs, 'out');
  fs.mkdirSync(tmpOut, { recursive: true });
  try {
    initQueueWorker(tmpWs, tmpOut);
    const res = enqueueQueueJobs(
      [
        {
          proyek_key: 'camp1::vid1',
          campaign_id: 'camp1',
          video_id: 'vid1',
          video_title: 'Test HD Video',
          mode: 'render_only',
          quality_override: 'standar_1080p',
        },
      ],
      false,
      true
    );
    assert.equal(res.added.length, 1);
    assert.equal(res.added[0].quality_override, 'standar_1080p');
  } finally {
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('resolveSafeQueueMaxWorkers membatasi worker saat RAM atau CPU terbatas untuk mencegah 502/OOM', () => {
  assert.equal(resolveSafeQueueMaxWorkers(3, 4, 1.1), 1);
  assert.equal(resolveSafeQueueMaxWorkers(3, 2, 8.0), 1);
  assert.equal(resolveSafeQueueMaxWorkers(3, 4, 3.2), 2);
  assert.equal(resolveSafeQueueMaxWorkers(3, 8, 8.0), 3);
  assert.equal(resolveSafeQueueMaxWorkers(1, 8, 8.0), 1);
});

test('initQueueWorker mendukung pause aman default dan autoResume saat restart jika sebelumnya running', () => {
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'clipcut-resume-'));
  const tmpOut = path.join(tmpWs, 'out');
  fs.mkdirSync(tmpOut, { recursive: true });
  try {
    const qFile = path.join(tmpWs, '_queue.json');
    const sampleState = {
      status: 'running',
      pause_after_current: false,
      anti_sleep: false,
      active_job_id: 'j1',
      jobs: [
        {
          id: 'j1',
          order: 1,
          proyek_key: 'camp1::vid1',
          campaign_id: 'camp1',
          campaign_title: 'Camp 1',
          video_id: 'vid1',
          video_title: 'Video 1',
          mode: 'full_auto',
          status: 'running',
          step: 'Merender...',
          progress_pct: 40,
          created_at: new Date().toISOString(),
          started_at: new Date().toISOString(),
          finished_at: null,
          duration_sec: null,
          output_file: null,
          error: null,
        },
      ],
      updated_at: new Date().toISOString(),
    };
    fs.writeFileSync(qFile, JSON.stringify(sampleState), 'utf8');

    // Without autoResume -> paused safely
    const paused = initQueueWorker(tmpWs, tmpOut);
    assert.equal(paused.status, 'paused');
    assert.equal(paused.jobs[0].status, 'queued');

    // Explicit user-paused state stays paused even with autoResume
    const stayedPaused = initQueueWorker(tmpWs, tmpOut, { autoResume: true });
    assert.equal(stayedPaused.status, 'paused');
  } finally {
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});


function overlayContoh(patch: Partial<OverlayInfo> = {}): OverlayInfo {
  return {
    hook_aktif: true,
    hook_text: 'BERHENTI SCROLL PRODUK INI',
    hook_sumber: 'test',
    hook_kata_penekanan: [],
    hook_warna_tekanan: 'kuning',
    hook_mulai: 0,
    hook_akhir: 3,
    hook_ketik_timings: [],
    cta_aktif: true,
    cta_text: 'CEK SEKARANG',
    cta_sumber: 'test',
    cta_jenis: 'keranjang',
    cta_posisi_kiri: false,
    cta_mulai: 12,
    cta_akhir: 18,
    outro_detik: 0,
    durasi_video_total: 18,
    subtitle_aktif: true,
    progress_bar_aktif: true,
    proof_callout_aktif: true,
    proof_callouts: [{ mulai: 8, akhir: 10, teks: 'BUKTI NYATA', peran: 'Bukti' }],
    watermark_text: '@toko',
    ...patch,
  } as OverlayInfo;
}

test('pilihJalurRender: default satu-encode, kill-switch/paksa lama jatuh ke jalur lama', () => {
  assert.equal(
    pilihJalurRender({ adaOverlayFinal: true, jumlahSlot: 4 }).jalur,
    'satu_encode'
  );
  assert.equal(
    pilihJalurRender({ adaOverlayFinal: false, jumlahSlot: 4 }).jalur,
    'copy_tanpa_overlay'
  );
  assert.equal(
    pilihJalurRender({ adaOverlayFinal: true, jumlahSlot: 4, nonaktifkanSatuEncode: true }).jalur,
    'lama_overlay_final'
  );
  assert.equal(
    pilihJalurRender({ adaOverlayFinal: true, jumlahSlot: 4, paksaLama: true }).jalur,
    'lama_overlay_final'
  );
  assert.equal(
    pilihJalurRender({ adaOverlayFinal: true, jumlahSlot: 0 }).jalur,
    'lama_overlay_final'
  );
});

test('pecahAssUntukPotongan menggeser & memotong event di batas potongan', () => {
  const ass = [
    '[Script Info]',
    'PlayResX: 720',
    '',
    '[V4+ Styles]',
    'Format: Name',
    'Style: Sub,Arial,40',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    String.raw`Dialogue: 2,0:00:00.00,0:00:03.00,HookBoxTop,,0,0,0,,{\fscx115\fscy115\t(0,85,\fscx100\fscy100)}BERHENTI SCROLL`,
    'Dialogue: 0,0:00:02.50,0:00:04.00,Sub,,0,0,0,,halo, dunia',
    'Dialogue: 0,0:00:05.00,0:00:06.00,Sub,,0,0,0,,di luar jendela',
    '',
  ].join('\n');

  const seg1 = pecahAssUntukPotongan(ass, 0, 2.8);
  assert.ok(seg1);
  assert.ok(seg1.includes('Dialogue: 2,0:00:00.00,0:00:02.80,HookBoxTop'));
  assert.ok(seg1.includes(String.raw`\t(0,85,`), 'animasi pop utuh di potongan pertama');
  assert.ok(seg1.includes('Dialogue: 0,0:00:02.50,0:00:02.80,Sub'));
  assert.ok(!seg1.includes('di luar jendela'));

  const seg2 = pecahAssUntukPotongan(ass, 2.8, 5);
  assert.ok(seg2);
  // Hook terpotong: mulai 0, animasi pop sudah selesai -> skala akhir 100.
  assert.ok(seg2.includes('Dialogue: 2,0:00:00.00,0:00:00.20,HookBoxTop'));
  assert.ok(seg2.includes(String.raw`{\fscx100\fscy100}BERHENTI SCROLL`));
  assert.ok(!seg2.includes(String.raw`\t(`));
  // Subtitle digeser relatif, koma di teks utuh.
  assert.ok(seg2.includes('Dialogue: 0,0:00:00.00,0:00:01.20,Sub,,0,0,0,,halo, dunia'));
  assert.ok(!seg2.includes('di luar jendela'));

  assert.equal(pecahAssUntukPotongan(ass, 6.5, 8), null);
});

test('pecahAssUntukPotongan menggeser animasi yang sedang berjalan', () => {
  const ass = [
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    String.raw`Dialogue: 2,0:00:01.00,0:00:03.00,CtaReason,,0,0,0,,{\fscx86\fscy86\t(0,130,\fscx105\fscy105)\t(130,220,\fscx100\fscy100)}ALASAN`,
  ].join('\n');
  // Potongan mulai 70ms setelah event: transform pertama sisa 60ms,
  // skala awal terinterpolasi 86 -> 105 menjadi 96.
  const seg = pecahAssUntukPotongan(ass, 1.07, 3);
  assert.ok(seg);
  assert.ok(seg.includes(String.raw`\fscx96`), seg);
  assert.ok(seg.includes(String.raw`\t(0,60,\fscx105\fscy105)`), seg);
  assert.ok(seg.includes(String.raw`\t(60,150,\fscx100\fscy100)`), seg);
});

test('geserOverlayUntukPotongan: hook di awal, CTA ekor, progress dimatikan', () => {
  const ov = overlayContoh();
  const awal = geserOverlayUntukPotongan(ov, 0, 3);
  assert.equal(awal.hookTampil, true);
  assert.equal(awal.ctaTampil, false);
  assert.equal(awal.overlay.cta_aktif, false);
  assert.equal(awal.overlay.progress_bar_aktif, false);
  assert.equal(awal.overlay.proof_callouts?.length, 0);

  const tengah = geserOverlayUntukPotongan(ov, 7.833, 4.0);
  assert.equal(tengah.hookTampil, false);
  assert.equal(tengah.ctaTampil, false);
  assert.equal(tengah.overlay.proof_callouts?.length, 1);
  assert.ok(Math.abs((tengah.overlay.proof_callouts?.[0].mulai ?? -9) - 0.167) < 0.001);

  // Potongan ekor mulai setelah CTA tampil: waktu geser negatif agar fase
  // animasi CTA kontinu, bukan mengulang dari awal.
  const ekor = geserOverlayUntukPotongan(ov, 13, 5);
  assert.equal(ekor.ctaTampil, true);
  assert.equal(ekor.overlay.cta_mulai, -1);
  assert.equal(ekor.overlay.cta_akhir, 5);
});

test('kunci overlay potongan berubah bila subtitle/watermark/progress berubah', () => {
  const cfg = buatKonfigurasiDefault();
  const { overlay } = geserOverlayUntukPotongan(overlayContoh(), 0, 3);
  const dasar = {
    overlayGeser: overlay,
    assPotonganText: 'Dialogue: halo',
    ctaHash: '',
    progress: { mulaiAbs: 0, durTotal: 18 },
    cfg,
  };
  const kunci = hitungKunciOverlayPotongan(dasar);
  assert.equal(hitungKunciOverlayPotongan(dasar), kunci, 'stabil untuk input sama');
  assert.notEqual(
    hitungKunciOverlayPotongan({ ...dasar, assPotonganText: 'Dialogue: berubah' }),
    kunci
  );
  assert.notEqual(
    hitungKunciOverlayPotongan({ ...dasar, progress: { mulaiAbs: 3, durTotal: 18 } }),
    kunci
  );
  assert.notEqual(
    hitungKunciOverlayPotongan({
      ...dasar,
      overlayGeser: { ...overlay, watermark_text: '@lain' },
    }),
    kunci
  );
  assert.notEqual(hitungKunciOverlayPotongan({ ...dasar, ctaHash: 'abc' }), kunci);
});

test('progress bar potongan memakai posisi absolut timeline', () => {
  const f = bangunFilterProgressBarPotongan({
    mulaiAbs: 7.833,
    durTotal: 18,
    lebar: 720,
    fps: 30,
    durasiPotongan: 4.4,
  });
  assert.ok(f.includes('(t+7.833)/18.000'), f);
  assert.ok(f.includes('[__CUR__][v_pbar_src]overlay'), f);
});

function infoContoh(patch: Partial<InfoVideo> & Record<string, unknown> = {}): InfoVideo {
  return {
    lebar: 720,
    tinggi: 1280,
    fps: 30,
    color_transfer: 'bt709',
    color_primaries: 'bt709',
    color_space: 'bt709',
    color_range: 'tv',
    pix_fmt: 'yuv420p',
    bit_depth: 8,
    is_hdr: false,
    codec_name: 'h264',
    ...patch,
  } as InfoVideo;
}

test('putuskanNormalisasiSumber: besar/fps tinggi tidak dinormalisasi penuh', () => {
  const cfg = buatKonfigurasiDefault(); // 720x1280
  const besar = putuskanNormalisasiSumber(
    infoContoh({ lebar: 2160, tinggi: 3840, fps: 60 }),
    cfg,
    { jumlahSlot: 2, totalDurasiSlotDetik: 8, durasiSumberDetik: 60 }
  );
  assert.equal(besar.normalisasi, false);
  assert.equal(besar.alasan, 'besar_fps_ditangani_filter_potongan');
  assert.equal(besar.needsDownscale, true);
  assert.equal(besar.needsFpsCap, true);

  // Banyak slot memakai ulang sumber yang sama berulang kali: menguntungkan.
  const untung = putuskanNormalisasiSumber(
    infoContoh({ lebar: 2160, tinggi: 3840, fps: 60 }),
    cfg,
    { jumlahSlot: 6, totalDurasiSlotDetik: 90, durasiSumberDetik: 60 }
  );
  assert.equal(untung.normalisasi, true);
  assert.equal(untung.alasan, 'menguntungkan_banyak_slot');

  // Banyak slot tapi hanya memakai sebagian kecil sumber: tidak untung.
  const takUntung = putuskanNormalisasiSumber(
    infoContoh({ lebar: 2160, tinggi: 3840, fps: 60 }),
    cfg,
    { jumlahSlot: 6, totalDurasiSlotDetik: 24, durasiSumberDetik: 120 }
  );
  assert.equal(takUntung.normalisasi, false);
});

test('putuskanNormalisasiSumber: HDR/10-bit/codec bermasalah tetap dinormalisasi', () => {
  const cfg = buatKonfigurasiDefault();
  assert.equal(
    putuskanNormalisasiSumber(infoContoh({ is_hdr: true, bit_depth: 10, pix_fmt: 'yuv420p10le' }), cfg)
      .normalisasi,
    true
  );
  assert.equal(
    putuskanNormalisasiSumber(infoContoh({ bit_depth: 10, pix_fmt: 'yuv420p10le' }), cfg).alasan,
    'hdr_10bit'
  );
  const av1 = putuskanNormalisasiSumber(infoContoh({ codec_name: 'av1' }), cfg);
  assert.equal(av1.normalisasi, true);
  assert.ok(av1.alasan.startsWith('codec_bermasalah'));
  assert.equal(
    putuskanNormalisasiSumber(infoContoh({ pix_fmt: 'yuv422p' }), cfg).normalisasi,
    true
  );
  assert.equal(putuskanNormalisasiSumber(infoContoh(), cfg).normalisasi, false);
});

test('Gelombang 17 worker antrean bertambah saat batch masuk di tengah jalan', () => {
  // Skenario arufi: 1 video berjalan, lalu batch 20-30 ditambahkan.
  // Worker yang dibutuhkan naik sampai batas aman, bukan terkunci 1.
  assert.equal(hitungWorkerAntreanDibutuhkan(29, 1, 3), 3);
  assert.equal(hitungWorkerAntreanDibutuhkan(1, 1, 3), 2);
  assert.equal(hitungWorkerAntreanDibutuhkan(0, 1, 3), 1);
  assert.equal(hitungWorkerAntreanDibutuhkan(0, 0, 3), 0);
  // Batas aman memori/CPU tetap dihormati.
  assert.equal(hitungWorkerAntreanDibutuhkan(30, 0, 1), 1);
  assert.equal(hitungWorkerAntreanDibutuhkan(30, 0, 2), 2);
});
