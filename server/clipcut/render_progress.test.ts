import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jalankanPerintah, jalankanPerintahDenganProgress } from './ffmpeg.ts';
import { jalankanPipeline } from './pipeline.ts';

test('jalankanPerintahDenganProgress streams monotonic FFmpeg progress up to ~1 and succeeds', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gagaklip-ffprog-'));
  try {
    const outPath = path.join(dir, 'sample.mp4');
    const seen: number[] = [];
    await jalankanPerintahDenganProgress(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x480:rate=24:duration=2.5',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        outPath,
      ],
      {
        expectedDurationSec: 2.5,
        stallTimeoutMs: 30_000,
        onProgress: (frac) => {
          seen.push(frac);
        },
      }
    );

    assert.ok(fs.existsSync(outPath) && fs.statSync(outPath).size > 2048);
    assert.ok(seen.length >= 1, 'Expected at least one FFmpeg progress update');
    assert.ok(seen[seen.length - 1] >= 0.9, `Expected final progress >= 0.9, got ${seen[seen.length - 1]}`);
    for (let i = 1; i < seen.length; i++) {
      assert.ok(seen[i] >= seen[i - 1], 'Progress fractions must be monotonic');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('jalankanPipeline streams granular progress past 72% during FFmpeg final render', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gagaklip-pipe-prog-'));
  try {
    const projDir = path.join(root, 'proj');
    fs.mkdirSync(projDir, { recursive: true });
    const clipPath = path.join(projDir, 'clip_01.mp4');
    const voPath = path.join(projDir, 'vo_narasi.wav');
    const outPath = path.join(root, 'out.mp4');

    await jalankanPerintah('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=360x640:rate=24:duration=2.8',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      clipPath,
    ]);
    await jalankanPerintah('ffmpeg', [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2.6',
      '-ar',
      '16000',
      '-ac',
      '1',
      voPath,
    ]);
    fs.writeFileSync(path.join(projDir, 'skrip.txt'), 'Produk ini praktis dipakai setiap hari.\n', 'utf8');

    const pcts: number[] = [];
    const res = await jalankanPipeline({
      folderProyek: projDir,
      output: outPath,
      hanyaRencana: false,
      onProgress: (_step, pct) => {
        pcts.push(pct);
      },
    });

    assert.ok(res.output_path && fs.existsSync(res.output_path));
    const renderRangePcts = pcts.filter((p) => p > 72 && p <= 99);
    assert.ok(
      renderRangePcts.length >= 2,
      `Expected granular progress updates above 72%, saw: ${JSON.stringify(pcts)}`
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
