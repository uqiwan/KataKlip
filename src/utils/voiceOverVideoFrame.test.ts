import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  buildConceptFrameCopy,
  buildReadableVideoFileBaseName,
  cleanConceptVideoTitle,
  extractConceptNumber,
  formatScriptCode,
  resolveUniqueDownloadFilename,
  type DownloadStorageLike,
} from './voiceOverVideoFrame.ts';
import {
  renderConceptVideoMp4,
  renderConceptVideoMp4FromFiles,
} from '../../server/voiceOver.ts';

const execFileAsync = promisify(execFile);

test('formatScriptCode formats TitleCase Skrip_01 through Skrip_30', () => {
  assert.equal(formatScriptCode(1), 'Skrip_01');
  assert.equal(formatScriptCode(9), 'Skrip_09');
  assert.equal(formatScriptCode(10), 'Skrip_10');
  assert.equal(formatScriptCode(30), 'Skrip_30');
});

test('extractConceptNumber resolves explicit number or prefix fallback', () => {
  assert.equal(extractConceptNumber('Kisah penampilan profesional', 1), 1);
  assert.equal(extractConceptNumber('Konsep #12: Review Produk', undefined), 12);
  assert.equal(extractConceptNumber('Skrip_07: Demo Cepat', undefined), 7);
  assert.equal(extractConceptNumber('Konsep 5 - Demo Cepat', undefined), 5);
  assert.equal(extractConceptNumber('Tanpa nomor', undefined), undefined);
});

test('buildConceptFrameCopy formats large "Skrip_01" headline with explanation below', () => {
  const copy = buildConceptFrameCopy({
    scriptNumber: 1,
    conceptTitle: 'Konsep #1: kisah penampilan profesional dengan riliza',
    productName: 'Riliza Parfume',
  });

  assert.equal(copy.conceptNumber, 1);
  assert.equal(copy.headline, 'Skrip_01');
  assert.equal(copy.explanation, 'kisah penampilan profesional dengan riliza');
  assert.equal(copy.productLabel, 'Riliza Parfume');

  const copy30 = buildConceptFrameCopy({
    scriptNumber: 30,
    conceptTitle: 'Skrip_30: Penutup varian warna',
  });
  assert.equal(copy30.headline, 'Skrip_30');
  assert.equal(copy30.explanation, 'Penutup varian warna');

  const copyNoNumber = buildConceptFrameCopy({
    conceptTitle: 'Review jujur pemakaian harian',
  });
  assert.equal(copyNoNumber.headline, 'Skrip Video');
  assert.equal(copyNoNumber.explanation, 'Review jujur pemakaian harian');
  assert.equal(cleanConceptVideoTitle('Konsep #3: Demo Cepat'), 'Demo Cepat');
  assert.equal(cleanConceptVideoTitle('Skrip_04: Demo Cepat'), 'Demo Cepat');
  assert.equal(cleanConceptVideoTitle('Konsep #1', 'Solusi Meja Kost'), 'Solusi Meja Kost');
});

test('buildReadableVideoFileBaseName builds readable "Skrip_01 - <Konsep>" names', () => {
  assert.equal(
    buildReadableVideoFileBaseName({
      scriptNumber: 1,
      conceptTitle: 'Konsep #1: Solusi Meja Kost Sempit & Rapi',
      productName: 'Lampu Belajar LED',
    }),
    'Skrip_01 - Solusi Meja Kost Sempit & Rapi'
  );

  assert.equal(
    buildReadableVideoFileBaseName({
      scriptNumber: 12,
      conceptTitle: 'Demo/Test: "Cahaya" *Super* Terang?',
    }),
    'Skrip_12 - Demo Test Cahaya Super Terang'
  );

  const longResult = buildReadableVideoFileBaseName({
    scriptNumber: 2,
    conceptTitle:
      'Review Jujur Pemakaian Harian Lampu Belajar Lipat Yang Super Terang Untuk Anak Kost Mahasiswa',
  });
  assert.ok(longResult.startsWith('Skrip_02 - '));
  assert.ok(longResult.length <= 'Skrip_02 - '.length + 56);
});

test('resolveUniqueDownloadFilename appends sequence numbers without overwriting across reloads', () => {
  const storeData: Record<string, string> = {};
  const mockStorage: DownloadStorageLike = {
    getItem: (k) => storeData[k] ?? null,
    setItem: (k, v) => {
      storeData[k] = v;
    },
  };

  const mem1 = new Map<string, number>();
  assert.equal(
    resolveUniqueDownloadFilename('Skrip_01 - Solusi Meja Kost', 'mp4', {
      storage: mockStorage,
      memoryCounts: mem1,
    }),
    'Skrip_01 - Solusi Meja Kost.mp4'
  );
  assert.equal(
    resolveUniqueDownloadFilename('Skrip_01 - Solusi Meja Kost', 'mp4', {
      storage: mockStorage,
      memoryCounts: mem1,
    }),
    'Skrip_01 - Solusi Meja Kost (2).mp4'
  );

  // Simulate browser reload with empty in-memory map but persisted localStorage
  const memAfterReload = new Map<string, number>();
  assert.equal(
    resolveUniqueDownloadFilename('Skrip_01 - Solusi Meja Kost', 'mp4', {
      storage: mockStorage,
      memoryCounts: memAfterReload,
    }),
    'Skrip_01 - Solusi Meja Kost (3).mp4'
  );

  // Different concept remains unnumbered on first download
  assert.equal(
    resolveUniqueDownloadFilename('Skrip_02 - Hook Masalah Mata Lelah', 'mp4', {
      storage: mockStorage,
      memoryCounts: memAfterReload,
    }),
    'Skrip_02 - Hook Masalah Mata Lelah.mp4'
  );
});

test('renderConceptVideoMp4 produces a 30.0s editor-safe faststart MP4 for 30.0s WAV audio', async () => {
  const sr = 24000;
  const durSec = 30.0;
  const totalSamples = sr * durSec;
  const wav = Buffer.alloc(44 + totalSamples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + totalSamples * 2, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sr, 24);
  wav.writeUInt32LE(sr * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(totalSamples * 2, 40);
  for (let i = 0; i < totalSamples; i++) {
    wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * 10000), 44 + i * 2);
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vo-server-mp4-test-'));
  const pngPath = path.join(tmpDir, 'frame.png');
  const mp4Path = path.join(tmpDir, 'out.mp4');

  try {
    await execFileAsync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=#09090B:s=1080x1920:d=0.1',
      '-frames:v',
      '1',
      pngPath,
    ]);
    const pngBuffer = await fs.readFile(pngPath);
    const mp4Buffer = await renderConceptVideoMp4({
      imageBase64: pngBuffer.toString('base64'),
      audioBase64: wav.toString('base64'),
    });

    assert.ok(mp4Buffer.length > 50_000, 'Expected non-trivial MP4 output');
    await fs.writeFile(mp4Path, mp4Buffer);

    // Check faststart box order: ftyp -> moov -> mdat
    const ftypIdx = mp4Buffer.indexOf(Buffer.from('ftyp'));
    const moovIdx = mp4Buffer.indexOf(Buffer.from('moov'));
    const mdatIdx = mp4Buffer.indexOf(Buffer.from('mdat'));
    assert.ok(ftypIdx >= 0 && moovIdx > ftypIdx && mdatIdx > moovIdx, 'MP4 should be faststart (moov before mdat)');

    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration,format_name:stream=codec_name,codec_type,pix_fmt,r_frame_rate,duration,nb_frames,width,height,has_b_frames',
      '-of',
      'json',
      mp4Path,
    ]);
    const probed = JSON.parse(stdout);
    const fmtDuration = Number(probed.format.duration);
    assert.ok(Math.abs(fmtDuration - 30.0) < 0.05, `Expected ~30.0s container duration, got ${fmtDuration}`);

    const vid = probed.streams.find((s: any) => s.codec_type === 'video');
    const aud = probed.streams.find((s: any) => s.codec_type === 'audio');
    assert.ok(vid && aud);
    assert.equal(vid.codec_name, 'h264');
    assert.equal(vid.pix_fmt, 'yuv420p');
    assert.equal(vid.width, 1080);
    assert.equal(vid.height, 1920);
    assert.equal(vid.r_frame_rate, '30/1');
    assert.equal(vid.has_b_frames, 0);
    assert.ok(Math.abs(Number(vid.duration) - 30.0) < 0.05, `Expected ~30.0s video duration, got ${vid.duration}`);
    assert.equal(aud.codec_name, 'aac');
    assert.ok(Math.abs(Number(aud.duration) - 30.0) < 0.05, `Expected ~30.0s audio duration, got ${aud.duration}`);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('buildConceptFrameCopy and buildReadableVideoFileBaseName format Konten Kreator script titles', () => {
  const copy = buildConceptFrameCopy({
    conceptTitle: 'Rahasia Konten Viral dalam 30 Detik',
    scriptNumber: 1,
    productName: 'Riliza Parfume',
    isCreatorMode: true,
  });

  assert.equal(copy.conceptNumber, undefined);
  assert.equal(copy.headline, 'Skrip Final');
  assert.equal(copy.explanation, 'Rahasia Konten Viral dalam 30 Detik');
  assert.equal(copy.productLabel, '');
  assert.equal(copy.isCreatorMode, true);

  assert.equal(
    buildReadableVideoFileBaseName({
      scriptNumber: 1,
      conceptTitle: 'Rahasia Konten Viral dalam 30 Detik',
      productName: 'Riliza Parfume',
      isCreatorMode: true,
    }),
    'Skrip Final - Rahasia Konten Viral dalam 30 Detik'
  );
});

test('renderConceptVideoMp4FromFiles renders valid faststart MP4 from chunk-assembled temp files', async () => {
  const sr = 24000;
  const durSec = 4.0;
  const totalSamples = sr * durSec;
  const wav = Buffer.alloc(44 + totalSamples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + totalSamples * 2, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sr, 24);
  wav.writeUInt32LE(sr * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(totalSamples * 2, 40);
  for (let i = 0; i < totalSamples; i++) {
    wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 520 * i) / sr) * 9000), 44 + i * 2);
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vo-chunk-mp4-test-'));
  const pngPath = path.join(tmpDir, 'frame.png');
  const wavPath = path.join(tmpDir, 'audio.wav');
  const outPath = path.join(tmpDir, 'output.mp4');

  try {
    await execFileAsync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=#09090B:s=1080x1920:d=0.1',
      '-frames:v',
      '1',
      pngPath,
    ]);
    await fs.writeFile(wavPath, wav);

    const mp4Buffer = await renderConceptVideoMp4FromFiles({
      imagePath: pngPath,
      audioPath: wavPath,
      outputPath: outPath,
    });

    assert.ok(mp4Buffer.length > 10_000, 'Expected valid MP4 output from disk files');
    const ftypIdx = mp4Buffer.indexOf(Buffer.from('ftyp'));
    const moovIdx = mp4Buffer.indexOf(Buffer.from('moov'));
    const mdatIdx = mp4Buffer.indexOf(Buffer.from('mdat'));
    assert.ok(ftypIdx >= 0 && moovIdx > ftypIdx && mdatIdx > moovIdx);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

