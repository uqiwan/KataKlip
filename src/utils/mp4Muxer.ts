/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface WavPcmInfo {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  audioFormat: number;
  dataOffset: number;
  dataLength: number;
  totalFrames: number;
  durationSeconds: number;
  pcmBytes: Uint8Array;
}

export interface Mp4VideoSample {
  data: Uint8Array;
  duration: number;
  isKeyFrame: boolean;
}

export interface Mp4AudioSample {
  data: Uint8Array;
  duration: number;
}

export interface MuxMp4Options {
  width: number;
  height: number;
  videoTimescale?: number;
  videoDecoderConfig: Uint8Array;
  videoSamples: Mp4VideoSample[];
  audioSampleRate: number;
  audioChannels: number;
  audioDecoderConfig?: Uint8Array;
  audioSamples: Mp4AudioSample[];
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

/**
 * Parses a RIFF/WAVE buffer by walking its chunks to extract exact PCM layout & duration.
 */
export function parseWavPcmInfo(wavBytes: Uint8Array): WavPcmInfo | null {
  if (
    wavBytes.length < 44 ||
    readAscii(wavBytes, 0, 4) !== 'RIFF' ||
    readAscii(wavBytes, 8, 4) !== 'WAVE'
  ) {
    return null;
  }

  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  let offset = 12;
  let audioFormat = 1;
  let channels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let dataOffset = 0;
  let dataLength = 0;

  while (offset + 8 <= wavBytes.length) {
    const chunkId = readAscii(wavBytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === 'fmt ' && offset + 24 <= wavBytes.length) {
      audioFormat = view.getUint16(offset + 8, true);
      channels = Math.max(1, view.getUint16(offset + 10, true));
      sampleRate = Math.max(8000, view.getUint32(offset + 12, true));
      bitsPerSample = Math.max(8, view.getUint16(offset + 22, true));
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      const available = Math.max(0, wavBytes.length - dataOffset);
      dataLength = chunkSize > 0 && chunkSize <= available ? chunkSize : available;
      break;
    }

    const paddedSize = chunkSize + (chunkSize % 2);
    const nextOffset = offset + 8 + paddedSize;
    if (nextOffset <= offset) break;
    offset = nextOffset;
  }

  if (dataOffset <= 0 || dataLength <= 0) {
    return null;
  }

  const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
  const blockAlign = Math.max(1, channels * bytesPerSample);
  const totalFrames = Math.floor(dataLength / blockAlign);
  const durationSeconds = sampleRate > 0 ? totalFrames / sampleRate : 0;

  return {
    sampleRate,
    channels,
    bitsPerSample,
    audioFormat,
    dataOffset,
    dataLength,
    totalFrames,
    durationSeconds,
    pcmBytes: wavBytes.subarray(dataOffset, dataOffset + dataLength),
  };
}

/**
 * Decodes 16-bit or 32-bit float WAV bytes into interleaved/planar Float32 channels.
 */
export function extractWavChannelData(wavInfo: WavPcmInfo): Float32Array[] {
  const channels = Math.max(1, wavInfo.channels);
  const totalFrames = wavInfo.totalFrames;
  const out: Float32Array[] = Array.from({ length: channels }, () => new Float32Array(totalFrames));
  const view = new DataView(
    wavInfo.pcmBytes.buffer,
    wavInfo.pcmBytes.byteOffset,
    wavInfo.pcmBytes.byteLength
  );

  if (wavInfo.audioFormat === 3 && wavInfo.bitsPerSample === 32) {
    let pos = 0;
    for (let f = 0; f < totalFrames; f++) {
      for (let ch = 0; ch < channels; ch++) {
        out[ch][f] = Math.max(-1, Math.min(1, view.getFloat32(pos, true)));
        pos += 4;
      }
    }
    return out;
  }

  if (wavInfo.bitsPerSample === 8) {
    let pos = 0;
    for (let f = 0; f < totalFrames; f++) {
      for (let ch = 0; ch < channels; ch++) {
        out[ch][f] = (wavInfo.pcmBytes[pos] - 128) / 128;
        pos += 1;
      }
    }
    return out;
  }

  // Default: 16-bit signed LE PCM
  let pos = 0;
  for (let f = 0; f < totalFrames; f++) {
    for (let ch = 0; ch < channels; ch++) {
      const sample = view.getInt16(pos, true);
      out[ch][f] = sample / (sample < 0 ? 32768 : 32767);
      pos += 2;
    }
  }
  return out;
}

const AAC_SAMPLE_RATE_INDEX: Record<number, number> = {
  96000: 0,
  88200: 1,
  64000: 2,
  48000: 3,
  44100: 4,
  32000: 5,
  24000: 6,
  22050: 7,
  16000: 8,
  12000: 9,
  11025: 10,
  8000: 11,
  7350: 12,
};

/**
 * Generates a 2-byte ISO 14496-3 AudioSpecificConfig for AAC-LC.
 */
export function buildAudioSpecificConfig(sampleRate: number, channels: number): Uint8Array {
  const objectType = 2; // AAC-LC
  const freqIdx = AAC_SAMPLE_RATE_INDEX[sampleRate] ?? 4; // fallback 44100 Hz
  const chConfig = Math.max(1, Math.min(7, channels));
  const byte0 = ((objectType & 0x1f) << 3) | ((freqIdx >> 1) & 0x07);
  const byte1 = ((freqIdx & 0x01) << 7) | ((chConfig & 0x0f) << 3);
  return new Uint8Array([byte0, byte1]);
}

/**
 * Splits an H.264 Annex-B byte stream into individual NAL units (without start codes).
 */
export function splitAnnexBNalus(bytes: Uint8Array): Uint8Array[] {
  const nalus: Uint8Array[] = [];
  let i = 0;
  let start = -1;

  while (i < bytes.length) {
    const is4Byte =
      i + 3 < bytes.length &&
      bytes[i] === 0 &&
      bytes[i + 1] === 0 &&
      bytes[i + 2] === 0 &&
      bytes[i + 3] === 1;
    const is3Byte =
      !is4Byte &&
      i + 2 < bytes.length &&
      bytes[i] === 0 &&
      bytes[i + 1] === 0 &&
      bytes[i + 2] === 1;

    if (is4Byte || is3Byte) {
      if (start >= 0 && i > start) {
        nalus.push(bytes.subarray(start, i));
      }
      i += is4Byte ? 4 : 3;
      start = i;
    } else {
      i++;
    }
  }

  if (start >= 0 && start < bytes.length) {
    nalus.push(bytes.subarray(start));
  }

  return nalus;
}

/**
 * Converts Annex-B NALUs into 4-byte length-prefixed AVCC sample bytes,
 * optionally extracting SPS (type 7) and PPS (type 8) for avcC construction.
 */
export function convertAnnexBToAvccSample(bytes: Uint8Array): {
  avccSample: Uint8Array;
  sps?: Uint8Array;
  pps?: Uint8Array;
} {
  const nalus = splitAnnexBNalus(bytes);
  if (nalus.length === 0) {
    return { avccSample: bytes };
  }

  let sps: Uint8Array | undefined;
  let pps: Uint8Array | undefined;
  const videoNalus: Uint8Array[] = [];

  for (const nalu of nalus) {
    if (nalu.length === 0) continue;
    const naluType = nalu[0] & 0x1f;
    if (naluType === 7 && !sps) {
      sps = nalu;
    } else if (naluType === 8 && !pps) {
      pps = nalu;
    } else {
      videoNalus.push(nalu);
    }
  }

  const targetNalus = videoNalus.length > 0 ? videoNalus : nalus;
  let totalSize = 0;
  for (const n of targetNalus) {
    totalSize += 4 + n.length;
  }

  const avccSample = new Uint8Array(totalSize);
  const view = new DataView(avccSample.buffer);
  let pos = 0;
  for (const n of targetNalus) {
    view.setUint32(pos, n.length, false);
    pos += 4;
    avccSample.set(n, pos);
    pos += n.length;
  }

  return { avccSample, sps, pps };
}

export function buildAvcDecoderConfigRecord(sps: Uint8Array, pps: Uint8Array): Uint8Array {
  const profileIdc = sps.length > 1 ? sps[1] : 0x42;
  const profileCompat = sps.length > 2 ? sps[2] : 0xe0;
  const levelIdc = sps.length > 3 ? sps[3] : 0x28;

  const out = new Uint8Array(11 + sps.length + pps.length);
  const view = new DataView(out.buffer);
  out[0] = 1; // configurationVersion
  out[1] = profileIdc;
  out[2] = profileCompat;
  out[3] = levelIdc;
  out[4] = 0xff; // 4-byte NAL lengthMinusOne = 3
  out[5] = 0xe1; // 1 SPS
  view.setUint16(6, sps.length, false);
  out.set(sps, 8);
  const ppsPos = 8 + sps.length;
  out[ppsPos] = 1; // 1 PPS
  view.setUint16(ppsPos + 1, pps.length, false);
  out.set(pps, ppsPos + 3);
  return out;
}

// --- Low-level ISO-BMFF Box Builders ---

function concatArrays(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function asciiBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function u32be(val: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, val >>> 0, false);
  return out;
}

function u16be(val: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, val & 0xffff, false);
  return out;
}

function makeBox(type: string, ...payloads: Uint8Array[]): Uint8Array {
  let payloadLen = 0;
  for (const p of payloads) payloadLen += p.length;
  const out = new Uint8Array(8 + payloadLen);
  new DataView(out.buffer).setUint32(0, out.length >>> 0, false);
  out.set(asciiBytes(type), 4);
  let pos = 8;
  for (const p of payloads) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function makeFullBox(type: string, version: number, flags: number, ...payloads: Uint8Array[]): Uint8Array {
  const header = new Uint8Array(4);
  header[0] = version & 0xff;
  header[1] = (flags >> 16) & 0xff;
  header[2] = (flags >> 8) & 0xff;
  header[3] = flags & 0xff;
  return makeBox(type, header, ...payloads);
}

function identityMatrixBytes(): Uint8Array {
  return concatArrays([
    u32be(0x00010000), u32be(0), u32be(0),
    u32be(0), u32be(0x00010000), u32be(0),
    u32be(0), u32be(0), u32be(0x40000000),
  ]);
}

function buildFtyp(): Uint8Array {
  return makeBox(
    'ftyp',
    asciiBytes('isom'),
    u32be(0x00000200),
    asciiBytes('isom'),
    asciiBytes('iso2'),
    asciiBytes('avc1'),
    asciiBytes('mp41')
  );
}

function buildMvhd(movieTimescale: number, durationMs: number, nextTrackId: number): Uint8Array {
  const payload = concatArrays([
    u32be(0), // creation_time
    u32be(0), // modification_time
    u32be(movieTimescale),
    u32be(durationMs),
    u32be(0x00010000), // rate 1.0
    u16be(0x0100), // volume 1.0
    new Uint8Array(10), // reserved
    identityMatrixBytes(),
    new Uint8Array(24), // pre_defined
    u32be(nextTrackId),
  ]);
  return makeFullBox('mvhd', 0, 0, payload);
}

function buildTkhd(
  trackId: number,
  durationMs: number,
  width: number,
  height: number,
  isAudio: boolean
): Uint8Array {
  const payload = concatArrays([
    u32be(0), // creation_time
    u32be(0), // modification_time
    u32be(trackId),
    u32be(0), // reserved
    u32be(durationMs),
    new Uint8Array(8), // reserved
    u16be(0), // layer
    u16be(isAudio ? 1 : 0), // alternate_group
    u16be(isAudio ? 0x0100 : 0), // volume
    u16be(0), // reserved
    identityMatrixBytes(),
    u32be(isAudio ? 0 : (width & 0xffff) << 16),
    u32be(isAudio ? 0 : (height & 0xffff) << 16),
  ]);
  // flags = 3 (track_enabled | track_in_movie)
  return makeFullBox('tkhd', 0, 3, payload);
}

function buildMdhd(timescale: number, durationTicks: number): Uint8Array {
  const payload = concatArrays([
    u32be(0), // creation_time
    u32be(0), // modification_time
    u32be(timescale),
    u32be(durationTicks),
    u16be(0x55c4), // 'und' language
    u16be(0), // pre_defined
  ]);
  return makeFullBox('mdhd', 0, 0, payload);
}

function buildHdlr(handlerType: 'vide' | 'soun', name: string): Uint8Array {
  const payload = concatArrays([
    u32be(0), // pre_defined
    asciiBytes(handlerType),
    new Uint8Array(12), // reserved
    asciiBytes(name),
    new Uint8Array([0]), // null terminator
  ]);
  return makeFullBox('hdlr', 0, 0, payload);
}

function buildDinf(): Uint8Array {
  const urlBox = makeFullBox('url ', 0, 1); // self-contained
  const drefBox = makeFullBox('dref', 0, 0, u32be(1), urlBox);
  return makeBox('dinf', drefBox);
}

function encodeDescriptorLength(len: number): Uint8Array {
  // 4-byte expandable length encoding (ISO 14496-1)
  return new Uint8Array([
    ((len >> 21) & 0x7f) | 0x80,
    ((len >> 14) & 0x7f) | 0x80,
    ((len >> 7) & 0x7f) | 0x80,
    len & 0x7f,
  ]);
}

function makeDescriptor(tag: number, payload: Uint8Array): Uint8Array {
  return concatArrays([
    new Uint8Array([tag & 0xff]),
    encodeDescriptorLength(payload.length),
    payload,
  ]);
}

function buildEsds(audioSpecificConfig: Uint8Array): Uint8Array {
  const decSpecificInfo = makeDescriptor(0x05, audioSpecificConfig);
  const decConfigBody = concatArrays([
    new Uint8Array([
      0x40, // objectTypeIndication: MPEG-4 Audio
      0x15, // streamType: AudioStream (0x05 << 2 | 1)
      0x00, 0x00, 0x00, // bufferSizeDB
    ]),
    u32be(192000), // maxBitrate
    u32be(192000), // avgBitrate
    decSpecificInfo,
  ]);
  const decConfigDescr = makeDescriptor(0x04, decConfigBody);
  const slConfigDescr = makeDescriptor(0x06, new Uint8Array([0x02]));
  const esDescrBody = concatArrays([
    u16be(2), // ES_ID
    new Uint8Array([0x00]), // streamPriority
    decConfigDescr,
    slConfigDescr,
  ]);
  const esDescr = makeDescriptor(0x03, esDescrBody);
  return makeFullBox('esds', 0, 0, esDescr);
}

function buildVideoStsd(width: number, height: number, avcC: Uint8Array): Uint8Array {
  const avcCBox = makeBox('avcC', avcC);
  const compressorName = new Uint8Array(32); // empty pascal string
  const avc1Payload = concatArrays([
    new Uint8Array(6), // reserved
    u16be(1), // data_reference_index
    u16be(0), u16be(0), new Uint8Array(12), // pre_defined + reserved
    u16be(width),
    u16be(height),
    u32be(0x00480000), // horizresolution 72 dpi
    u32be(0x00480000), // vertresolution 72 dpi
    u32be(0), // reserved
    u16be(1), // frame_count
    compressorName,
    u16be(0x0018), // depth 24-bit
    u16be(0xffff), // pre_defined (-1)
    avcCBox,
  ]);
  const avc1Box = makeBox('avc1', avc1Payload);
  return makeFullBox('stsd', 0, 0, u32be(1), avc1Box);
}

function buildAudioStsd(
  channels: number,
  sampleRate: number,
  audioSpecificConfig: Uint8Array
): Uint8Array {
  const esdsBox = buildEsds(audioSpecificConfig);
  const mp4aPayload = concatArrays([
    new Uint8Array(6), // reserved
    u16be(1), // data_reference_index
    new Uint8Array(8), // reserved
    u16be(channels),
    u16be(16), // sampleSize
    u16be(0), // pre_defined
    u16be(0), // reserved
    u32be((sampleRate & 0xffff) << 16), // 16.16 fixed point
    esdsBox,
  ]);
  const mp4aBox = makeBox('mp4a', mp4aPayload);
  return makeFullBox('stsd', 0, 0, u32be(1), mp4aBox);
}

function buildStts(durations: number[]): Uint8Array {
  const entries: Array<{ count: number; delta: number }> = [];
  for (const rawDelta of durations) {
    const delta = Math.max(1, Math.round(rawDelta));
    const last = entries[entries.length - 1];
    if (last && last.delta === delta) {
      last.count++;
    } else {
      entries.push({ count: 1, delta });
    }
  }
  const parts: Uint8Array[] = [u32be(entries.length)];
  for (const e of entries) {
    parts.push(u32be(e.count), u32be(e.delta));
  }
  return makeFullBox('stts', 0, 0, ...parts);
}

function buildStss(keyFrameOneBasedIndices: number[]): Uint8Array {
  const parts: Uint8Array[] = [u32be(keyFrameOneBasedIndices.length)];
  for (const idx of keyFrameOneBasedIndices) {
    parts.push(u32be(idx));
  }
  return makeFullBox('stss', 0, 0, ...parts);
}

function buildStsc(sampleCount: number): Uint8Array {
  if (sampleCount <= 0) {
    return makeFullBox('stsc', 0, 0, u32be(0));
  }
  // Single chunk entry: 1 sample per chunk for clean seeking & universal compatibility
  return makeFullBox('stsc', 0, 0, u32be(1), u32be(1), u32be(1), u32be(1));
}

function buildStsz(sizes: number[]): Uint8Array {
  const parts: Uint8Array[] = [u32be(0), u32be(sizes.length)];
  for (const s of sizes) {
    parts.push(u32be(s));
  }
  return makeFullBox('stsz', 0, 0, ...parts);
}

function buildStco(offsets: number[]): Uint8Array {
  const parts: Uint8Array[] = [u32be(offsets.length)];
  for (const o of offsets) {
    parts.push(u32be(o));
  }
  return makeFullBox('stco', 0, 0, ...parts);
}

/**
 * Muxes H.264 (AVCC) video samples and AAC-LC audio samples into a faststart ISO-BMFF MP4 container
 * with exact mvhd/tkhd/mdhd durations matching the voice-over audio length.
 */
export function muxMp4(options: MuxMp4Options): Uint8Array {
  const videoTimescale = options.videoTimescale ?? 90000;
  const movieTimescale = 1000;

  if (options.videoSamples.length === 0) {
    throw new Error('Tidak ada frame video untuk digabungkan ke MP4.');
  }
  if (options.audioSamples.length === 0) {
    throw new Error('Tidak ada frame audio untuk digabungkan ke MP4.');
  }

  const totalVideoTicks = options.videoSamples.reduce(
    (sum, s) => sum + Math.max(1, Math.round(s.duration)),
    0
  );
  const totalAudioTicks = options.audioSamples.reduce(
    (sum, s) => sum + Math.max(1, Math.round(s.duration)),
    0
  );

  const videoDurationMs = Math.max(1, Math.round((totalVideoTicks / videoTimescale) * movieTimescale));
  const audioDurationMs = Math.max(
    1,
    Math.round((totalAudioTicks / options.audioSampleRate) * movieTimescale)
  );
  const movieDurationMs = Math.max(videoDurationMs, audioDurationMs);

  const audioSpecificConfig =
    options.audioDecoderConfig && options.audioDecoderConfig.length > 0
      ? options.audioDecoderConfig
      : buildAudioSpecificConfig(options.audioSampleRate, options.audioChannels);

  const videoKeyIndices: number[] = [];
  options.videoSamples.forEach((s, idx) => {
    if (s.isKeyFrame) videoKeyIndices.push(idx + 1);
  });
  if (videoKeyIndices.length === 0) {
    videoKeyIndices.push(1);
  }

  const videoSizes = options.videoSamples.map((s) => s.data.length);
  const audioSizes = options.audioSamples.map((s) => s.data.length);

  // Compute relative sample offsets inside mdat payload (video samples followed by audio samples)
  const videoRelOffsets: number[] = [];
  const audioRelOffsets: number[] = [];
  let mdatPayloadSize = 0;

  for (const s of options.videoSamples) {
    videoRelOffsets.push(mdatPayloadSize);
    mdatPayloadSize += s.data.length;
  }
  for (const s of options.audioSamples) {
    audioRelOffsets.push(mdatPayloadSize);
    mdatPayloadSize += s.data.length;
  }

  const buildMoovWithBaseOffset = (mdatDataStartOffset: number): Uint8Array => {
    const videoOffsets = videoRelOffsets.map((rel) => mdatDataStartOffset + rel);
    const audioOffsets = audioRelOffsets.map((rel) => mdatDataStartOffset + rel);

    const videoStbl = makeBox(
      'stbl',
      buildVideoStsd(options.width, options.height, options.videoDecoderConfig),
      buildStts(options.videoSamples.map((s) => s.duration)),
      buildStss(videoKeyIndices),
      buildStsc(options.videoSamples.length),
      buildStsz(videoSizes),
      buildStco(videoOffsets)
    );
    const videoMinf = makeBox(
      'minf',
      makeFullBox('vmhd', 0, 1, new Uint8Array(8)),
      buildDinf(),
      videoStbl
    );
    const videoMdia = makeBox(
      'mdia',
      buildMdhd(videoTimescale, totalVideoTicks),
      buildHdlr('vide', 'VideoHandler'),
      videoMinf
    );
    const videoTrak = makeBox(
      'trak',
      buildTkhd(1, videoDurationMs, options.width, options.height, false),
      videoMdia
    );

    const audioStbl = makeBox(
      'stbl',
      buildAudioStsd(options.audioChannels, options.audioSampleRate, audioSpecificConfig),
      buildStts(options.audioSamples.map((s) => s.duration)),
      buildStsc(options.audioSamples.length),
      buildStsz(audioSizes),
      buildStco(audioOffsets)
    );
    const audioMinf = makeBox(
      'minf',
      makeFullBox('smhd', 0, 0, new Uint8Array(4)),
      buildDinf(),
      audioStbl
    );
    const audioMdia = makeBox(
      'mdia',
      buildMdhd(options.audioSampleRate, totalAudioTicks),
      buildHdlr('soun', 'SoundHandler'),
      audioMinf
    );
    const audioTrak = makeBox(
      'trak',
      buildTkhd(2, audioDurationMs, 0, 0, true),
      audioMdia
    );

    return makeBox(
      'moov',
      buildMvhd(movieTimescale, movieDurationMs, 3),
      videoTrak,
      audioTrak
    );
  };

  const ftyp = buildFtyp();
  // Pass 1: determine exact moov size (all stco entries are fixed 4 bytes)
  const moovSize = buildMoovWithBaseOffset(0).length;
  const mdatHeaderSize = 8;
  const mdatDataStartOffset = ftyp.length + moovSize + mdatHeaderSize;
  const moov = buildMoovWithBaseOffset(mdatDataStartOffset);

  const mdatHeader = concatArrays([u32be(mdatHeaderSize + mdatPayloadSize), asciiBytes('mdat')]);

  const totalBytes = ftyp.length + moov.length + mdatHeader.length + mdatPayloadSize;
  const out = new Uint8Array(totalBytes);
  let cursor = 0;

  out.set(ftyp, cursor);
  cursor += ftyp.length;

  out.set(moov, cursor);
  cursor += moov.length;

  out.set(mdatHeader, cursor);
  cursor += mdatHeader.length;

  for (const s of options.videoSamples) {
    out.set(s.data, cursor);
    cursor += s.data.length;
  }
  for (const s of options.audioSamples) {
    out.set(s.data, cursor);
    cursor += s.data.length;
  }

  return out;
}
