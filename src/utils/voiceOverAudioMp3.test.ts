import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  convertAudioBlobToMp3,
  encodeWavBytesToMp3Client,
  isMp3AudioBlob,
  resolveInlineVoDownloadPlan,
} from './voiceOverAudioMp3.ts';
import {
  buildReadableVideoFileBaseName,
  resolveUniqueDownloadFilename,
} from './voiceOverVideoFrame.ts';
import {
  convertAudioBufferToMp3,
  convertAudioFileToMp3,
} from '../../server/voiceOver.ts';

const execFileAsync = promisify(execFile);

function createSineWavBuffer(durationSec: number, sampleRate = 24000): Buffer {
  const totalSamples = Math.round(sampleRate * durationSec);
  const wav = Buffer.alloc(44 + totalSamples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + totalSamples * 2, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(totalSamples * 2, 40);
  for (let i = 0; i < totalSamples; i++) {
    wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 10000), 44 + i * 2);
  }
  return wav;
}

test('resolveInlineVoDownloadPlan uses MP3 for Konten Kreator and preserves MP4 for Affiliator', () => {
  const creatorPlan = resolveInlineVoDownloadPlan(true);
  assert.equal(creatorPlan.format, 'mp3');
  assert.equal(creatorPlan.ext, 'mp3');
  assert.ok(creatorPlan.idleTitle.includes('.mp3'));
  assert.ok(creatorPlan.idleAriaLabel.includes('.mp3'));

  const affiliatorPlan = resolveInlineVoDownloadPlan(false);
  assert.equal(affiliatorPlan.format, 'mp4');
  assert.equal(affiliatorPlan.ext, 'mp4');
  assert.ok(affiliatorPlan.idleTitle.includes('.mp4'));
  assert.ok(affiliatorPlan.idleAriaLabel.includes('.mp4'));
});

test('Konten Kreator filename resolves as Skrip Final .mp3 while Affiliator resolves as Skrip_01 .mp4', () => {
  const mem = new Map<string, number>();

  const creatorBase = buildReadableVideoFileBaseName({
    scriptNumber: 1,
    conceptTitle: 'Strategi Konten Edukasi 5 Menit',
    isCreatorMode: true,
  });
  const creatorFilename = resolveUniqueDownloadFilename(creatorBase, 'mp3', {
    storage: null,
    memoryCounts: mem,
  });
  assert.equal(creatorFilename, 'Skrip Final - Strategi Konten Edukasi 5 Menit.mp3');

  const affBase = buildReadableVideoFileBaseName({
    scriptNumber: 1,
    conceptTitle: 'Konsep #1: Solusi Meja Kost',
    isCreatorMode: false,
  });
  const affFilename = resolveUniqueDownloadFilename(affBase, 'mp4', {
    storage: null,
    memoryCounts: mem,
  });
  assert.equal(affFilename, 'Skrip_01 - Solusi Meja Kost.mp4');
});

test('isMp3AudioBlob checks mime type and non-empty audio size', () => {
  assert.equal(isMp3AudioBlob(new Blob([new Uint8Array(512)], { type: 'audio/mpeg' })), true);
  assert.equal(isMp3AudioBlob(new Blob([new Uint8Array(512)], { type: 'audio/mp3' })), true);
  assert.equal(isMp3AudioBlob(new Blob([new Uint8Array(512)], { type: 'audio/wav' })), false);
  assert.equal(isMp3AudioBlob(new Blob([new Uint8Array(64)], { type: 'audio/mpeg' })), false);
  assert.equal(isMp3AudioBlob(null), false);
});

test('convertAudioBufferToMp3 converts WAV into high-quality 192kbps 44.1kHz MP3 with exact duration', async () => {
  const durSec = 15.0;
  const wav = createSineWavBuffer(durSec, 24000);

  const startedAt = Date.now();
  const mp3Buffer = await convertAudioBufferToMp3(wav);
  const elapsedMs = Date.now() - startedAt;

  assert.ok(mp3Buffer.length > 50_000, 'Expected valid non-empty MP3 output');
  assert.ok(mp3Buffer.length < wav.length * 0.65, 'Expected MP3 to be substantially smaller than raw WAV');
  assert.ok(elapsedMs < 10_000, `Expected fast MP3 conversion, took ${elapsedMs}ms`);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vo-mp3-test-'));
  const mp3Path = path.join(tmpDir, 'out.mp3');
  try {
    await fs.writeFile(mp3Path, mp3Buffer);
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration,format_name,bit_rate:stream=codec_name,codec_type,sample_rate,bit_rate,duration',
      '-of',
      'json',
      mp3Path,
    ]);
    const probed = JSON.parse(stdout);
    const fmtDur = Number(probed.format.duration);
    assert.ok(Math.abs(fmtDur - durSec) < 0.15, `Expected ~${durSec}s duration, got ${fmtDur}`);

    const aud = probed.streams.find((s: any) => s.codec_type === 'audio');
    assert.ok(aud, 'Expected audio stream in MP3');
    assert.equal(aud.codec_name, 'mp3');
    assert.equal(String(aud.sample_rate), '44100');
    assert.equal(Number(aud.bit_rate), 192000);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('convertAudioFileToMp3 converts chunk-assembled WAV file on disk to valid MP3', async () => {
  const wav = createSineWavBuffer(4.0, 24000);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vo-mp3-disk-test-'));
  const wavPath = path.join(tmpDir, 'audio.wav');
  const outPath = path.join(tmpDir, 'output.mp3');

  try {
    await fs.writeFile(wavPath, wav);
    const mp3Buffer = await convertAudioFileToMp3({
      audioPath: wavPath,
      outputPath: outPath,
    });
    assert.ok(mp3Buffer.length > 20_000);
    const hasId3OrSync =
      mp3Buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
      (mp3Buffer[0] === 0xff && (mp3Buffer[1] & 0xe0) === 0xe0);
    assert.equal(hasId3OrSync, true);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('encodeWavBytesToMp3Client produces valid MP3 via lamejs directly on-device', async () => {
  const durSec = 4.5;
  const wav = createSineWavBuffer(durSec, 24000);
  const mp3Bytes = await encodeWavBytesToMp3Client(new Uint8Array(wav), 192);

  assert.ok(mp3Bytes.length > 25_000, 'Expected valid non-empty client MP3');
  assert.ok(mp3Bytes.length < wav.length * 0.65, 'Expected compressed MP3 size');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vo-mp3-client-test-'));
  const mp3Path = path.join(tmpDir, 'client.mp3');
  try {
    await fs.writeFile(mp3Path, mp3Bytes);
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration:stream=codec_name,codec_type,sample_rate',
      '-of',
      'json',
      mp3Path,
    ]);
    const probed = JSON.parse(stdout);
    const fmtDur = Number(probed.format.duration);
    assert.ok(Math.abs(fmtDur - durSec) < 0.15, `Expected ~${durSec}s, got ${fmtDur}`);
    const aud = probed.streams.find((s: any) => s.codec_type === 'audio');
    assert.equal(aud?.codec_name, 'mp3');
    assert.equal(String(aud?.sample_rate), '24000');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('convertAudioBlobToMp3 works 100% on-device on Android APK without backend network call', async () => {
  const originalWindow = (globalThis as any).window;
  const originalStorage = (globalThis as any).localStorage;
  const originalFetch = globalThis.fetch;

  try {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
    (globalThis as any).window = {
      location: { protocol: 'capacitor:' },
      Capacitor: { isNativePlatform: () => true },
      AndroidFloatingBridge: { beginFileSave: () => 'tok' },
    };
    globalThis.fetch = (async () => {
      throw new Error('Network should NOT be called for default Android local MP3 conversion');
    }) as typeof fetch;

    const wav = createSineWavBuffer(2.0, 24000);
    const wavBlob = new Blob([new Uint8Array(wav)], { type: 'audio/wav' });
    const result = await convertAudioBlobToMp3(wavBlob);

    assert.equal(result.ext, 'mp3');
    assert.equal(result.blob.type, 'audio/mpeg');
    assert.ok(result.blob.size > 10_000);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
    if (originalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = originalStorage;
    }
  }
});

