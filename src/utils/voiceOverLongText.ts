/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure utilities for splitting long Konten Kreator Voice Over narration into
 * sentence-safe TTS chunks and seamlessly concatenating WAV buffers into one audio file.
 * Works identically in Node.js (server) and Browser/Capacitor WebView (Android APK).
 */

export const VO_MAX_TEXT_LENGTH = 60000;
export const VO_DEFAULT_CHUNK_MAX_CHARS = 2200;

/**
 * Splits spoken narration text into coherent chunks <= maxCharsPerChunk,
 * preserving paragraph and sentence boundaries without losing words.
 */
export function splitVoiceOverTextIntoChunks(
  rawText: string,
  maxCharsPerChunk = VO_DEFAULT_CHUNK_MAX_CHARS
): string[] {
  const normalized = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const limit = Math.max(300, Math.round(maxCharsPerChunk));
  if (normalized.length <= limit) {
    return [normalized];
  }

  const paragraphs = normalized
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const atomicUnits: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= limit) {
      atomicUnits.push(para);
      continue;
    }

    // Split long paragraph by sentence punctuation
    const sentences = para
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      if (sentence.length <= limit) {
        atomicUnits.push(sentence);
        continue;
      }

      // Split ultra-long sentence by commas/semicolons, then by words
      const clauses = sentence
        .split(/(?<=[,;:])\s+/)
        .map((c) => c.trim())
        .filter(Boolean);

      for (const clause of clauses) {
        if (clause.length <= limit) {
          atomicUnits.push(clause);
          continue;
        }
        const words = clause.split(/\s+/).filter(Boolean);
        let current = '';
        for (const word of words) {
          if (!current) {
            current = word;
          } else if (current.length + 1 + word.length <= limit) {
            current += ` ${word}`;
          } else {
            atomicUnits.push(current);
            current = word;
          }
        }
        if (current) atomicUnits.push(current);
      }
    }
  }

  const chunks: string[] = [];
  let buffer = '';

  for (const unit of atomicUnits) {
    if (!buffer) {
      buffer = unit;
    } else if (buffer.length + 2 + unit.length <= limit) {
      buffer = `${buffer}\n\n${unit}`;
    } else {
      chunks.push(buffer);
      buffer = unit;
    }
  }
  if (buffer) {
    chunks.push(buffer);
  }

  return chunks;
}

export interface ParsedWavAudio {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  audioFormat: number;
  pcmData: Uint8Array;
}

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  for (let i = 0; i < len && start + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function ensureWavUint8Array(
  rawBytes: Uint8Array,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16
): Uint8Array {
  if (
    rawBytes.length >= 12 &&
    readAscii(rawBytes, 0, 4) === 'RIFF' &&
    readAscii(rawBytes, 8, 4) === 'WAVE'
  ) {
    return rawBytes;
  }

  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = rawBytes.length;
  const wavBytes = new Uint8Array(44 + dataSize);
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  wavBytes.set(rawBytes, 44);
  return wavBytes;
}

export function parseWavUint8Array(wavBytes: Uint8Array): ParsedWavAudio {
  if (
    wavBytes.length < 44 ||
    readAscii(wavBytes, 0, 4) !== 'RIFF' ||
    readAscii(wavBytes, 8, 4) !== 'WAVE'
  ) {
    return {
      sampleRate: 24000,
      channels: 1,
      bitsPerSample: 16,
      audioFormat: 1,
      pcmData: wavBytes,
    };
  }

  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let audioFormat = 1;
  let pcmStart = 44;
  let pcmEnd = wavBytes.length;

  let offset = 12;
  while (offset + 8 <= wavBytes.length) {
    const chunkId = readAscii(wavBytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === 'fmt ' && offset + 24 <= wavBytes.length) {
      audioFormat = view.getUint16(offset + 8, true);
      channels = view.getUint16(offset + 10, true) || 1;
      sampleRate = view.getUint32(offset + 12, true) || 24000;
      bitsPerSample = view.getUint16(offset + 22, true) || 16;
    } else if (chunkId === 'data') {
      pcmStart = offset + 8;
      const available = Math.max(0, wavBytes.length - pcmStart);
      const validSize = chunkSize > 0 && chunkSize <= available ? chunkSize : available;
      pcmEnd = pcmStart + validSize;
      break;
    }

    const paddedSize = chunkSize + (chunkSize % 2);
    const nextOffset = offset + 8 + paddedSize;
    if (nextOffset <= offset) break;
    offset = nextOffset;
  }

  return {
    sampleRate,
    channels,
    bitsPerSample,
    audioFormat,
    pcmData: wavBytes.subarray(pcmStart, pcmEnd),
  };
}

/**
 * Concatenates multiple WAV audio byte arrays into one seamless WAV file.
 */
export function concatenateWavUint8Arrays(
  wavChunks: Uint8Array[],
  interChunkSilenceMs = 120
): Uint8Array {
  if (wavChunks.length === 0) {
    return ensureWavUint8Array(new Uint8Array(0));
  }
  if (wavChunks.length === 1) {
    return ensureWavUint8Array(wavChunks[0]);
  }

  const parsedChunks = wavChunks.map((c) => parseWavUint8Array(ensureWavUint8Array(c)));
  const first = parsedChunks[0];
  const blockAlign = Math.max(1, (first.channels * first.bitsPerSample) / 8);
  const gapFrames = Math.max(0, Math.round((first.sampleRate * interChunkSilenceMs) / 1000));
  const gapByteLength = gapFrames * blockAlign;

  let totalPcmSize = 0;
  for (let i = 0; i < parsedChunks.length; i++) {
    totalPcmSize += parsedChunks[i].pcmData.length;
    if (i < parsedChunks.length - 1 && gapByteLength > 0) {
      totalPcmSize += gapByteLength;
    }
  }

  const byteRate = first.sampleRate * blockAlign;
  const output = new Uint8Array(44 + totalPcmSize);
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + totalPcmSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, first.audioFormat || 1, true);
  view.setUint16(22, first.channels, true);
  view.setUint32(24, first.sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, first.bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, totalPcmSize, true);

  let writePos = 44;
  for (let i = 0; i < parsedChunks.length; i++) {
    const pcm = parsedChunks[i].pcmData;
    output.set(pcm, writePos);
    writePos += pcm.length;
    if (i < parsedChunks.length - 1 && gapByteLength > 0) {
      // Zero-initialized bytes provide clean silence between chunks
      writePos += gapByteLength;
    }
  }

  return output;
}

export function base64ToUint8ArrayUniversal(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64Universal(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode.apply(null, slice as unknown as number[]));
  }
  return btoa(parts.join(''));
}

export function concatenateWavBase64Strings(
  base64Chunks: string[],
  interChunkSilenceMs = 120
): string {
  if (base64Chunks.length === 0) return '';
  if (base64Chunks.length === 1) return base64Chunks[0];
  const byteChunks = base64Chunks.map(base64ToUint8ArrayUniversal);
  const merged = concatenateWavUint8Arrays(byteChunks, interChunkSilenceMs);
  return uint8ArrayToBase64Universal(merged);
}
