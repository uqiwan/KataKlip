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
import { buildIntermediateEncoderArgs, buildLibx264EncoderConfig, computeBoundedFfmpegThreads } from './ffmpeg.ts';
import { buildFastBatchAudioFilter } from './edl.ts';
import {
  enqueueQueueJobs,
  initQueueWorker,
  resolveSafeQueueMaxWorkers,
} from './queue_worker.ts';

test('default render quality preset adalah cepat_720p untuk batch cepat 20-30 video', () => {
  const cfg = buatKonfigurasiDefault();
  assert.equal(cfg.render_quality_preset, 'cepat_720p');
  assert.equal(cfg.lebar, 720);
  assert.equal(cfg.tinggi, 1280);

  const studioDefault = defaultStudioSettings();
  assert.equal(studioDefault.render_quality_preset, 'cepat_720p');
  assert.equal(normalizeStudioSettings({}).render_quality_preset, 'cepat_720p');

  terapkanPresetKualitas(cfg, 'standar_1080p');
  assert.equal(cfg.render_quality_preset, 'standar_1080p');
  assert.equal(cfg.lebar, 1080);
  assert.equal(cfg.tinggi, 1920);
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
