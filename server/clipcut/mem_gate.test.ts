/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Gelombang 4 (jalur performa): gerbang memori macOS (S1), dedup in-flight
// analisis (S2), cache probe (S5), VideoToolbox tanpa software diam-diam
// (S9), dan info encoder untuk benchmark meta (S8). Spawn ffmpeg/ffprobe
// diganti skrip palsu penghitung panggilan agar test ringan dan pasti.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buatKonfigurasiDefault, memoriTersediaGb as memoriDariConfig } from './config.ts';
import {
  argumenAllowSwVideoToolbox,
  buildLibx264EncoderConfig,
  clearMediaBinaryCache,
  clearProbeCache,
  deteksiAdeganVideo,
  deteksiInfoVideo,
  durasiFile,
  durasiFileSync,
  ekstrakFrameMetricsVideo,
  infoDariPilihanEncoder,
  memoriTersediaGb,
  parseVmStatMemoriGb,
  probeCacheDinonaktifkan,
  probeVideoFastSummary,
  vtAllowSwDariEnv,
} from './ffmpeg.ts';
import { validasiVideo } from './project.ts';

const VM_STAT_FIXTURE = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               100000.
Pages active:                             300000.
Pages inactive:                           200000.
Pages speculative:                         50000.
Pages throttled:                               0.
Pages wired down:                         150000.
Pages purgeable:                           40000.
"Translation faults":                  123456789.
Pages copy-on-write:                     1234567.
`;

test('parseVmStatMemoriGb menjumlah free+inactive+speculative x page size header', () => {
  const gb = parseVmStatMemoriGb(VM_STAT_FIXTURE);
  const diharapkan = ((100000 + 200000 + 50000) * 16384) / 1024 ** 3;
  assert.ok(Math.abs(gb - diharapkan) < 1e-9, `${gb} != ${diharapkan}`);
  // Page size eksplisit menang atas header.
  const gb4096 = parseVmStatMemoriGb(VM_STAT_FIXTURE, 4096);
  assert.ok(Math.abs(gb4096 - diharapkan / 4) < 1e-9);
  // Tanpa baris speculative (macOS lama) tetap terbaca.
  const tanpaSpec = VM_STAT_FIXTURE.replace(/Pages speculative:.*\n/, '');
  assert.ok(
    Math.abs(parseVmStatMemoriGb(tanpaSpec) - (300000 * 16384) / 1024 ** 3) < 1e-9
  );
  // Teks rusak/kosong -> 0 agar pemanggil jatuh ke freemem.
  assert.equal(parseVmStatMemoriGb(''), 0);
  assert.equal(parseVmStatMemoriGb('bukan vm_stat'), 0);
});

test('memoriTersediaGb kill-switch memakai freemem mentah; ekspor ffmpeg = config', () => {
  assert.equal(memoriTersediaGb, memoriDariConfig);
  const mentah = memoriTersediaGb({ KATAKLIP_MEM_GATE_LAMA: '1' });
  const freememGb = os.freemem() / 1024 ** 3;
  assert.ok(Math.abs(mentah - freememGb) < 1, `${mentah} vs freemem ${freememGb}`);
  const normal = memoriTersediaGb({});
  assert.ok(normal > 0);
  assert.ok(normal <= os.totalmem() / 1024 ** 3 + 0.01);
});

test('VideoToolbox -allow_sw 0 secara default, 1 hanya dengan KATAKLIP_VT_ALLOW_SW=1', () => {
  assert.deepEqual(argumenAllowSwVideoToolbox({}), ['-allow_sw', '0']);
  assert.deepEqual(argumenAllowSwVideoToolbox({ KATAKLIP_VT_ALLOW_SW: '0' }), [
    '-allow_sw',
    '0',
  ]);
  assert.deepEqual(argumenAllowSwVideoToolbox({ KATAKLIP_VT_ALLOW_SW: '1' }), [
    '-allow_sw',
    '1',
  ]);
  assert.equal(vtAllowSwDariEnv({ KATAKLIP_VT_ALLOW_SW: '1' }), true);
  assert.equal(vtAllowSwDariEnv({}), false);
});

test('infoDariPilihanEncoder mencatat encoder, allow_sw, konkurensi, dan memori', () => {
  const infoVt = infoDariPilihanEncoder(
    {
      useVideoToolbox: true,
      isHardware: true,
      hwCodec: 'videotoolbox',
      hwaccelInputArgs: [],
      videoCodecArgs: ['-c:v', 'h264_videotoolbox', '-b:v', '4500k', '-allow_sw', '0'],
      label: 'h264_videotoolbox (4500k)',
    },
    2
  );
  assert.equal(infoVt.label, 'h264_videotoolbox (4500k)');
  assert.equal(infoVt.hwCodec, 'videotoolbox');
  assert.equal(infoVt.allowSwVideoToolbox, false);
  assert.ok(infoVt.memoriTersediaGb > 0);
  assert.ok(infoVt.konkurensiFfmpegOptimal >= 1);
  assert.equal(infoVt.jumlahWorkerDiminta, 2);

  const infoCpu = infoDariPilihanEncoder(
    buildLibx264EncoderConfig(buatKonfigurasiDefault(), 1),
    1
  );
  assert.equal(infoCpu.hwCodec, null);
  assert.equal(infoCpu.allowSwVideoToolbox, null);
  assert.match(infoCpu.label, /^libx264 /);
});

test('probeCacheDinonaktifkan hanya oleh KATAKLIP_PROBE_CACHE=0', () => {
  assert.equal(probeCacheDinonaktifkan({}), false);
  assert.equal(probeCacheDinonaktifkan({ KATAKLIP_PROBE_CACHE: '1' }), false);
  assert.equal(probeCacheDinonaktifkan({ KATAKLIP_PROBE_CACHE: '0' }), true);
});

// --- Fake ffmpeg/ffprobe penghitung spawn --------------------------------

interface LingkunganPalsu {
  dir: string;
  counterPath: string;
  hitung: () => number;
  pulihkan: () => void;
}

function pasangBinariPalsu(): LingkunganPalsu {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kataklip-memgate-'));
  const counterPath = path.join(dir, 'counter.txt');
  fs.writeFileSync(counterPath, '');

  const ffprobePalsu = path.join(dir, 'ffprobe-palsu.sh');
  fs.writeFileSync(
    ffprobePalsu,
    `#!/bin/sh
echo x >> "$FAKE_COUNTER"
sleep 0.15
case "$*" in
  *codec_type*)
    echo '{"format":{"duration":"12.5"},"streams":[{"codec_type":"video","codec_name":"h264","width":720,"height":1280,"avg_frame_rate":"30/1","pix_fmt":"yuv420p"},{"codec_type":"audio","codec_name":"aac"}]}'
    ;;
  *format=duration*)
    echo "12.5"
    ;;
  *)
    echo '{"streams":[{"codec_name":"h264","width":720,"height":1280,"avg_frame_rate":"30/1","pix_fmt":"yuv420p"}]}'
    ;;
esac
`
  );
  const ffmpegPalsu = path.join(dir, 'ffmpeg-palsu.sh');
  fs.writeFileSync(
    ffmpegPalsu,
    `#!/bin/sh
echo x >> "$FAKE_COUNTER"
sleep 0.3
exit 0
`
  );
  fs.chmodSync(ffprobePalsu, 0o755);
  fs.chmodSync(ffmpegPalsu, 0o755);

  const envLama = {
    FFMPEG_PATH: process.env.FFMPEG_PATH,
    FFPROBE_PATH: process.env.FFPROBE_PATH,
    FAKE_COUNTER: process.env.FAKE_COUNTER,
    KATAKLIP_PROBE_CACHE: process.env.KATAKLIP_PROBE_CACHE,
  };
  process.env.FFMPEG_PATH = ffmpegPalsu;
  process.env.FFPROBE_PATH = ffprobePalsu;
  process.env.FAKE_COUNTER = counterPath;
  delete process.env.KATAKLIP_PROBE_CACHE;
  clearMediaBinaryCache();
  clearProbeCache();

  return {
    dir,
    counterPath,
    hitung: () =>
      fs.readFileSync(counterPath, 'utf8').split('\n').filter(Boolean).length,
    pulihkan: () => {
      for (const [k, v] of Object.entries(envLama)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      clearMediaBinaryCache();
      clearProbeCache();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

const lewatiWindows = process.platform === 'win32';

test(
  'cache probe: hit tidak spawn ulang, file berubah miss, kill-switch mematikan',
  { skip: lewatiWindows },
  async () => {
    const env = pasangBinariPalsu();
    try {
      const video = path.join(env.dir, 'klip.mp4');
      fs.writeFileSync(video, Buffer.alloc(4096, 7));

      const info1 = await deteksiInfoVideo(video);
      assert.equal(info1.lebar, 720);
      assert.equal(env.hitung(), 1);
      info1.lebar = 1; // mutasi pemanggil tidak boleh meracuni cache
      const info2 = await deteksiInfoVideo(video);
      assert.equal(info2.lebar, 720);
      assert.equal(env.hitung(), 1, 'panggilan kedua harus hit cache');

      assert.equal(await durasiFile(video), 12.5);
      assert.equal(env.hitung(), 2);
      assert.equal(await durasiFile(video), 12.5);
      assert.equal(durasiFileSync(video), 12.5);
      assert.equal(env.hitung(), 2, 'durasi async+sync berbagi cache');

      const fast1 = await probeVideoFastSummary(video);
      assert.equal(fast1.durasi, 12.5);
      assert.equal(fast1.validStream, true);
      assert.equal(fast1.audioCount, 1);
      assert.equal(fast1.info?.lebar, 720);
      assert.equal((fast1.info as any)?.codec_name, 'h264');
      assert.equal(env.hitung(), 3);
      await probeVideoFastSummary(video);
      assert.equal(env.hitung(), 3, 'probe ringkas kedua harus hit cache');

      // File berubah (size+mtime) -> miss.
      fs.appendFileSync(video, Buffer.alloc(128, 9));
      await deteksiInfoVideo(video);
      assert.equal(env.hitung(), 4);

      // Kill-switch: setiap panggilan spawn lagi.
      process.env.KATAKLIP_PROBE_CACHE = '0';
      await deteksiInfoVideo(video);
      await deteksiInfoVideo(video);
      assert.equal(env.hitung(), 6);
      delete process.env.KATAKLIP_PROBE_CACHE;
    } finally {
      env.pulihkan();
    }
  }
);

test(
  'validasiVideo cukup satu probe ringkas per file sehat dan urutan terjaga',
  { skip: lewatiWindows },
  async () => {
    const env = pasangBinariPalsu();
    try {
      const a = path.join(env.dir, 'a.mp4');
      const b = path.join(env.dir, 'b.mp4');
      fs.writeFileSync(a, Buffer.alloc(4096, 1));
      fs.writeFileSync(b, Buffer.alloc(8192, 2));
      const hasil = await validasiVideo([b, a]);
      assert.deepEqual(hasil.videoSah, [b, a]);
      assert.deepEqual(hasil.durasiVideo, [12.5, 12.5]);
      assert.deepEqual(hasil.peringatan, []);
      assert.equal(env.hitung(), 2, 'satu ffprobe per file, bukan tiga');
    } finally {
      env.pulihkan();
    }
  }
);

test(
  'dedup in-flight: ekstrakFrameMetricsVideo paralel hanya bekerja sekali',
  { skip: lewatiWindows },
  async () => {
    const env = pasangBinariPalsu();
    try {
      const video = path.join(env.dir, 'analisis.mp4');
      fs.writeFileSync(video, Buffer.alloc(4096, 3));
      const cfg = buatKonfigurasiDefault();
      cfg.gunakan_cache = false;

      const [r1, r2, r3] = await Promise.all([
        ekstrakFrameMetricsVideo(video, cfg),
        ekstrakFrameMetricsVideo(video, cfg),
        ekstrakFrameMetricsVideo(video, cfg),
      ]);
      assert.deepEqual(r1, []);
      assert.deepEqual(r2, r1);
      assert.deepEqual(r3, r1);
      // Satu pekerjaan = 2 spawn ffmpeg (gray + warmth), bukan 3x2.
      assert.equal(env.hitung(), 2);

      // Setelah selesai dedup lepas: panggilan berikutnya bekerja lagi
      // (tidak ada cache disk karena gunakan_cache=false).
      await ekstrakFrameMetricsVideo(video, cfg);
      assert.equal(env.hitung(), 4);
    } finally {
      env.pulihkan();
    }
  }
);

test(
  'dedup in-flight: deteksiAdeganVideo paralel sama berbagi, parameter beda tidak',
  { skip: lewatiWindows },
  async () => {
    const env = pasangBinariPalsu();
    try {
      const video = path.join(env.dir, 'adegan.mp4');
      fs.writeFileSync(video, Buffer.alloc(4096, 4));
      const cfg = buatKonfigurasiDefault();
      cfg.gunakan_cache = false;

      const [s1, s2] = await Promise.all([
        deteksiAdeganVideo(video, 4, cfg),
        deteksiAdeganVideo(video, 4, cfg),
      ]);
      assert.deepEqual(s1, [[0.25, 3.75]]);
      assert.deepEqual(s2, s1);
      // 1x scene + 2x frame metrics.
      assert.equal(env.hitung(), 3);

      // Durasi berbeda = pekerjaan berbeda (scene 2x), tetapi frame
      // metrics file yang sama tetap ter-dedup di antara keduanya (2x).
      const sebelum = env.hitung();
      await Promise.all([
        deteksiAdeganVideo(video, 4, cfg),
        deteksiAdeganVideo(video, 6, cfg),
      ]);
      assert.equal(env.hitung() - sebelum, 4);
    } finally {
      env.pulihkan();
    }
  }
);
