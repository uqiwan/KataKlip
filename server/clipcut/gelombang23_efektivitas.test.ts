/**
 * Gelombang 23 — efektivitas render tanpa mengubah sistem/keadaan.
 *
 * Yang dibuktikan di sini (mesin Linux, bukan M1):
 * - analisis video gabungan satu decode menghasilkan adegan + metrik
 *   frame yang sama persis dengan jalur terpisah lama, termasuk footage
 *   tanpa hard cut sama sekali (cabang scene nol frame);
 * - scan QC gabungan satu decode menghasilkan laporan yang sama persis
 *   dengan jalur terpisah lama;
 * - cache analisis VO, tiga titik, dan QC final mengembalikan hasil
 *   yang sama persis pada panggilan berikutnya;
 * - kill-switch tiap jalur baru terbaca.
 * Kualitas output (resolusi/bitrate/preset/filter) tidak disentuh
 * gelombang ini; pilihan adegan/tempo/reveal dijaga test pakem lama.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buatKonfigurasiDefault } from './config.ts';
import { qcCacheDinonaktifkanDariEnv } from './edl.ts';
import {
  analisisGabunganDinonaktifkanDariEnv,
  deteksiAdeganDanFrameMetrics,
  deteksiAdeganVideo,
  deteksiJedaMikroDanEnergi,
  deteksiPuncakEnergiVo,
  ekstrakFrameMetricsVideo,
  resolveMediaBinary,
  verifikasiTigaTitikBatchTerCache,
  verifikasiTigaTitikKlip,
} from './ffmpeg.ts';
import { jalankanPipeline } from './pipeline.ts';
import {
  inspectRenderedVideoQuality,
  qcGabunganDinonaktifkanDariEnv,
} from './post_render_qc.ts';

function buatVideoUji(dir: string, nama: string, filterComplex: string, inputs: string[]): string {
  const file = path.join(dir, nama);
  execFileSync(resolveMediaBinary('ffmpeg'), [
    '-y', '-v', 'error',
    ...inputs.flatMap((src) => ['-f', 'lavfi', '-i', src]),
    '-filter_complex', filterComplex,
    '-map', '[v]',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    file,
  ]);
  return file;
}

test('G23 kill-switch jalur efektivitas terbaca dari env', () => {
  for (const fn of [
    analisisGabunganDinonaktifkanDariEnv,
    qcGabunganDinonaktifkanDariEnv,
    qcCacheDinonaktifkanDariEnv,
  ]) {
    assert.equal(fn({}), false);
    assert.equal(fn({ KATAKLIP_ANALISIS_GABUNGAN: '0', KATAKLIP_QC_GABUNGAN: '0', KATAKLIP_QC_CACHE: '0' }), true);
  }
  assert.equal(analisisGabunganDinonaktifkanDariEnv({ KATAKLIP_ANALISIS_GABUNGAN: 'off' }), true);
  assert.equal(qcGabunganDinonaktifkanDariEnv({ KATAKLIP_QC_GABUNGAN: 'false' }), true);
  assert.equal(qcCacheDinonaktifkanDariEnv({ KATAKLIP_QC_CACHE: 'no' }), true);
});

test('G23 analisis gabungan satu decode sama persis dengan jalur terpisah (ada cut)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kataklip-g23-analisis-'));
  try {
    const file = buatVideoUji(dir, 'cut.mp4', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', [
      'testsrc2=size=360x640:rate=30:duration=3',
      'color=c=black:size=360x640:rate=30:duration=3',
      'gradients=size=360x640:rate=30:duration=3:c0=0x8b5cf6:c1=0x06b6d4',
    ]);
    const cfg = buatKonfigurasiDefault();
    const cacheLama = path.join(dir, 'cache-lama');
    const cacheGabungan = path.join(dir, 'cache-gabungan');
    const [adeganLama, metricsLama] = await Promise.all([
      deteksiAdeganVideo(file, 9, cfg, cacheLama),
      ekstrakFrameMetricsVideo(file, cfg, cacheLama),
    ]);
    const gabungan = await deteksiAdeganDanFrameMetrics(file, 9, cfg, cacheGabungan);
    assert.deepEqual(gabungan.adegan, adeganLama);
    assert.deepEqual(gabungan.frameMetrics, metricsLama);
    assert.ok(gabungan.frameMetrics.length > 40);
    // File cache yang ditulis sama nama/formatnya dengan jalur lama.
    const namaCache = (d: string) => fs.readdirSync(d).sort();
    assert.deepEqual(namaCache(cacheGabungan), namaCache(cacheLama));
    // Panggilan kedua dari cache: hasil sama persis.
    const lagi = await deteksiAdeganDanFrameMetrics(file, 9, cfg, cacheGabungan);
    assert.deepEqual(lagi, gabungan);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('G23 analisis gabungan footage tanpa hard cut tidak gagal (cabang scene nol frame)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kataklip-g23-tanpacut-'));
  try {
    const file = buatVideoUji(dir, 'halus.mp4', '[0:v]null[v]', [
      'gradients=size=360x640:rate=30:duration=6:c0=0x334155:c1=0x64748b',
    ]);
    const cfg = buatKonfigurasiDefault();
    const gabungan = await deteksiAdeganDanFrameMetrics(
      file, 6, cfg, path.join(dir, 'cache-gabungan')
    );
    const [adeganLama, metricsLama] = await Promise.all([
      deteksiAdeganVideo(file, 6, cfg, path.join(dir, 'cache-lama')),
      ekstrakFrameMetricsVideo(file, cfg, path.join(dir, 'cache-lama')),
    ]);
    assert.deepEqual(gabungan.adegan, adeganLama);
    assert.deepEqual(gabungan.frameMetrics, metricsLama);
    assert.ok(gabungan.adegan.length >= 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('G23 tiga titik batch ter-cache sama dengan per klip dan ter-cache', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kataklip-g23-titik-'));
  try {
    const file = buatVideoUji(dir, 'titik.mp4', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', [
      'testsrc2=size=320x568:rate=30:duration=2',
      'color=c=black:size=320x568:rate=30:duration=2',
      'testsrc2=size=320x568:rate=30:duration=2',
    ]);
    const windows = [
      { startSec: 0, endSec: 2 },
      { startSec: 2, endSec: 4 },
      { startSec: 4, endSec: 6 },
    ];
    const cache = path.join(dir, 'cache');
    const batch = await verifikasiTigaTitikBatchTerCache(file, windows, 30, cache);
    const tunggal = [];
    for (const w of windows) {
      tunggal.push(await verifikasiTigaTitikKlip(file, w.startSec, w.endSec));
    }
    assert.deepEqual(batch, tunggal);
    assert.ok(fs.readdirSync(cache).some((n) => n.startsWith('tiga_titik_')));
    const lagi = await verifikasiTigaTitikBatchTerCache(file, windows, 30, cache);
    assert.deepEqual(lagi, batch);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('G23 cache analisis VO mengembalikan jeda dan puncak yang sama persis', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kataklip-g23-vo-'));
  try {
    const vo = path.join(dir, 'vo.wav');
    execFileSync(resolveMediaBinary('ffmpeg'), [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=220:duration=1.5',
      '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono:d=1',
      '-f', 'lavfi', '-i', 'sine=frequency=330:duration=1.5',
      '-filter_complex', '[0:a][1:a][2:a]concat=n=3:v=0:a=1[a]',
      '-map', '[a]', '-ar', '16000', '-ac', '1', vo,
    ]);
    const cache = path.join(dir, 'cache');
    const jeda1 = await deteksiJedaMikroDanEnergi(vo, 4, cache);
    const puncak1 = await deteksiPuncakEnergiVo(vo, cache);
    assert.ok(jeda1.length > 0, 'jeda hening di tengah harus terdeteksi');
    const jeda2 = await deteksiJedaMikroDanEnergi(vo, 4, cache);
    const puncak2 = await deteksiPuncakEnergiVo(vo, cache);
    assert.deepEqual(jeda2, jeda1);
    assert.deepEqual(puncak2, puncak1);
    const nama = fs.readdirSync(cache);
    assert.ok(nama.some((n) => n.startsWith('jeda_vo_')), nama.join(','));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('G23 scan QC gabungan sama persis dengan jalur terpisah', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kataklip-g23-qc-'));
  const envLama = process.env.KATAKLIP_QC_GABUNGAN;
  try {
    const file = buatVideoUji(dir, 'out.mp4', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', [
      'testsrc2=size=360x640:rate=30:duration=2',
      'color=c=black:size=360x640:rate=30:duration=2',
      'color=c=white:size=360x640:rate=30:duration=2',
    ]);
    const rencana: any = {
      durasi_audio: 6,
      video_sumber: [],
      pengaturan: { fps: 30 },
      slot: [0, 1, 2].map((i) => ({
        indeks: i,
        mulai: i * 2,
        akhir: i * 2 + 2,
        durasi: 2,
        terkunci: false,
        peran_alur: 'Bukti',
        sentence_complete: true,
      })),
    };
    delete process.env.KATAKLIP_QC_GABUNGAN;
    const gabungan = await inspectRenderedVideoQuality({ outputPath: file, rencana });
    process.env.KATAKLIP_QC_GABUNGAN = '0';
    const terpisah = await inspectRenderedVideoQuality({ outputPath: file, rencana });
    assert.equal(gabungan.scan_ok, true);
    assert.deepEqual(gabungan.report, terpisah.report);
    assert.deepEqual(gabungan.criticalSlotIndices, terpisah.criticalSlotIndices);
    // Segmen hitam dan putih kosong memang tertangkap kedua jalur.
    assert.ok((gabungan.report.black_segments?.length || 0) > 0);
    assert.ok((gabungan.report.blank_segments?.length || 0) > 0);
  } finally {
    if (envLama === undefined) delete process.env.KATAKLIP_QC_GABUNGAN;
    else process.env.KATAKLIP_QC_GABUNGAN = envLama;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('G23 render identik kedua memakai cache QC, laporan dan slot sama', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kataklip-g23-pipeline-'));
  const proj = path.join(dir, 'proj');
  fs.mkdirSync(proj, { recursive: true });
  try {
    buatVideoUji(proj, 'clip_detail.mp4', '[0:v]null[v]', [
      'testsrc2=size=360x640:rate=30:duration=8',
    ]);
    buatVideoUji(proj, 'clip_demo.mp4', '[0:v]null[v]', [
      'gradients=size=360x640:rate=30:duration=8:c0=0x8b5cf6:c1=0x06b6d4',
    ]);
    execFileSync(resolveMediaBinary('ffmpeg'), [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6',
      '-ar', '16000', '-ac', '1', path.join(proj, 'vo_narasi.wav'),
    ]);
    fs.writeFileSync(
      path.join(proj, 'skrip.txt'),
      'Berhenti scroll, produk ini yang kamu cari.\nLihat detailnya, buruan checkout sekarang.\n',
      'utf8'
    );
    const jalan = (nama: string) =>
      jalankanPipeline({
        folderProyek: proj,
        output: path.join(dir, nama),
        cliOverrides: { render_quality_preset: 'standar_1080p' },
      });
    const pertama = await jalan('out1.mp4');
    const cacheQcDir = path.join(proj, '_cache', 'qc_final');
    assert.ok(
      fs.existsSync(cacheQcDir) &&
        fs.readdirSync(cacheQcDir).some((n) => n.startsWith('qc_')),
      'cache QC final harus tertulis sesudah render pertama'
    );
    const kedua = await jalan('out2.mp4');
    const slotRingkas = (r: any) =>
      r.slot.map((s: any) => [s.mulai, s.akhir, path.basename(s.video_path), s.sumber_mulai]);
    assert.deepEqual(slotRingkas(kedua.rencana), slotRingkas(pertama.rencana));
    assert.deepEqual(
      (kedua.rencana as any).ringkasan.post_render_qc,
      (pertama.rencana as any).ringkasan.post_render_qc
    );
    assert.deepEqual(kedua.loudness, pertama.loudness);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
