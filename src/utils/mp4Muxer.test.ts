import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  buildAudioSpecificConfig,
  buildAvcDecoderConfigRecord,
  convertAnnexBToAvccSample,
  extractWavChannelData,
  muxMp4,
  parseWavPcmInfo,
} from './mp4Muxer.ts';

const execFileAsync = promisify(execFile);

function createSyntheticWav(durationSeconds: number, sampleRate = 24000): Uint8Array {
  const totalSamples = Math.round(durationSeconds * sampleRate);
  const dataSize = totalSamples * 2;
  const buf = new Uint8Array(44 + dataSize);
  const view = new DataView(buf.buffer);
  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[offset + i] = s.charCodeAt(i);
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < totalSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 12000);
    view.setInt16(44 + i * 2, val, true);
  }
  return buf;
}

describe('mp4Muxer & WAV parser', () => {
  it('parses WAV duration accurately for a 43.2s voice over', () => {
    const wav = createSyntheticWav(43.2, 24000);
    const info = parseWavPcmInfo(wav);
    assert.ok(info);
    assert.equal(info.sampleRate, 24000);
    assert.equal(info.channels, 1);
    assert.equal(info.bitsPerSample, 16);
    assert.equal(info.totalFrames, 1036800);
    assert.ok(Math.abs(info.durationSeconds - 43.2) < 0.001);

    const channels = extractWavChannelData(info);
    assert.equal(channels.length, 1);
    assert.equal(channels[0].length, 1036800);
  });

  it('parses WAV files that contain extra metadata chunks before data', () => {
    const baseWav = createSyntheticWav(12.5, 24000);
    const junkPayload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const junkChunk = new Uint8Array(8 + junkPayload.length);
    junkChunk[0] = 'J'.charCodeAt(0);
    junkChunk[1] = 'U'.charCodeAt(0);
    junkChunk[2] = 'N'.charCodeAt(0);
    junkChunk[3] = 'K'.charCodeAt(0);
    new DataView(junkChunk.buffer).setUint32(4, junkPayload.length, true);
    junkChunk.set(junkPayload, 8);

    const withJunk = new Uint8Array(baseWav.length + junkChunk.length);
    withJunk.set(baseWav.subarray(0, 36), 0);
    withJunk.set(junkChunk, 36);
    withJunk.set(baseWav.subarray(36), 36 + junkChunk.length);
    new DataView(withJunk.buffer).setUint32(4, withJunk.length - 8, true);

    const info = parseWavPcmInfo(withJunk);
    assert.ok(info);
    assert.ok(Math.abs(info.durationSeconds - 12.5) < 0.001);
  });

  it('builds valid AAC AudioSpecificConfig and Annex-B to AVCC conversion', () => {
    const asc = buildAudioSpecificConfig(44100, 2);
    assert.deepEqual(Array.from(asc), [0x12, 0x10]);

    const annexB = new Uint8Array([
      0, 0, 0, 1, 0x67, 0x42, 0xe0, 0x28,
      0, 0, 0, 1, 0x68, 0xce, 0x3c, 0x80,
      0, 0, 0, 1, 0x65, 0x88, 0x84, 0x21,
    ]);
    const conv = convertAnnexBToAvccSample(annexB);
    assert.ok(conv.sps);
    assert.ok(conv.pps);
    assert.equal(conv.avccSample.length, 8);
    const avcC = buildAvcDecoderConfigRecord(conv.sps!, conv.pps!);
    assert.equal(avcC[0], 1);
    assert.equal(avcC[1], 0x42);
  });

  it('muxes faststart MP4 whose container and track durations match 43.2s exactly', async () => {
    // 43.2s at 10fps -> 432 frames * 9000 ticks (at 90000Hz timescale) = 3,888,000 ticks = 43.200s
    const fps = 10;
    const videoTimescale = 90000;
    const ticksPerFrame = videoTimescale / fps; // 9000
    const frameCount = 432;
    const sps = new Uint8Array([0x67, 0x42, 0xc0, 0x28, 0xd9, 0x00, 0x78, 0x02, 0x27, 0xe5, 0x84]);
    const pps = new Uint8Array([0x68, 0xce, 0x3c, 0x80]);
    const avcC = buildAvcDecoderConfigRecord(sps, pps);
    const fakeIdr = new Uint8Array([0, 0, 0, 5, 0x65, 0x88, 0x84, 0x21, 0x00]);
    const fakeP = new Uint8Array([0, 0, 0, 4, 0x41, 0x9a, 0x24, 0x00]);

    const videoSamples = Array.from({ length: frameCount }, (_, i) => ({
      data: i % 10 === 0 ? fakeIdr : fakeP,
      duration: ticksPerFrame,
      isKeyFrame: i % 10 === 0,
    }));

    // 43.2s at 44100 Hz = 1,905,120 samples; 1860 AAC frames * 1024 + last frame 480 = 1,905,120
    const sampleRate = 44100;
    const aacCount = 1861;
    const fakeAac = new Uint8Array([0x21, 0x10, 0x04, 0x60, 0x8c, 0x1c]);
    const audioSamples = Array.from({ length: aacCount }, (_, i) => ({
      data: fakeAac,
      duration: i === aacCount - 1 ? 480 : 1024,
    }));

    const mp4 = muxMp4({
      width: 1080,
      height: 1920,
      videoTimescale,
      videoDecoderConfig: avcC,
      videoSamples,
      audioSampleRate: sampleRate,
      audioChannels: 2,
      audioSamples,
    });

    // Verify top-level box order: ftyp -> moov -> mdat (faststart!)
    const readType = (offset: number) =>
      String.fromCharCode(mp4[offset], mp4[offset + 1], mp4[offset + 2], mp4[offset + 3]);
    const view = new DataView(mp4.buffer);

    assert.equal(readType(4), 'ftyp');
    const ftypSize = view.getUint32(0, false);
    assert.equal(readType(ftypSize + 4), 'moov');
    const moovSize = view.getUint32(ftypSize, false);
    assert.equal(readType(ftypSize + moovSize + 4), 'mdat');

    // Verify ffprobe reads exact 43.200s container & stream durations
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mp4-muxer-test-'));
    const outPath = path.join(tmpDir, 'test.mp4');
    try {
      await fs.writeFile(outPath, mp4);
      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration:stream=codec_type,duration,width,height',
        '-of',
        'json',
        outPath,
      ]);
      const probed = JSON.parse(stdout);
      const fmtDur = Number(probed.format.duration);
      assert.ok(Math.abs(fmtDur - 43.2) < 0.05, `Expected ~43.2s, got ${fmtDur}`);
      assert.equal(probed.streams.length, 2);
      const vid = probed.streams.find((s: any) => s.codec_type === 'video');
      const aud = probed.streams.find((s: any) => s.codec_type === 'audio');
      assert.ok(vid && aud);
      assert.equal(vid.width, 1080);
      assert.equal(vid.height, 1920);
      assert.ok(Math.abs(Number(vid.duration) - 43.2) < 0.05);
      assert.ok(Math.abs(Number(aud.duration) - 43.2) < 0.05);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
