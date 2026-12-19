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
import { computeBoundedFfmpegThreads } from './ffmpeg.ts';
import { buildFastBatchAudioFilter } from './edl.ts';
import { enqueueQueueJobs, initQueueWorker } from './queue_worker.ts';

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
