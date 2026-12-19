/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Mp3Encoder } from '@breezystack/lamejs';

interface EncodeMp3Request {
  id: number;
  channels: number;
  sampleRate: number;
  bitrateKbps: number;
  leftBuffer: ArrayBuffer;
  rightBuffer: ArrayBuffer | null;
}

self.onmessage = (event: MessageEvent<EncodeMp3Request>) => {
  const { id, channels, sampleRate, bitrateKbps, leftBuffer, rightBuffer } = event.data;
  try {
    const left = new Int16Array(leftBuffer);
    const right = rightBuffer ? new Int16Array(rightBuffer) : null;
    const encoder = new Mp3Encoder(channels, sampleRate, bitrateKbps);
    const mp3Chunks: Uint8Array[] = [];
    const MP3_FRAME_SAMPLES = 1152;

    for (let offset = 0; offset < left.length; offset += MP3_FRAME_SAMPLES) {
      const end = Math.min(left.length, offset + MP3_FRAME_SAMPLES);
      const leftChunk = left.subarray(offset, end);
      const encoded = right
        ? encoder.encodeBuffer(leftChunk, right.subarray(offset, end))
        : encoder.encodeBuffer(leftChunk);
      if (encoded && encoded.length > 0) {
        mp3Chunks.push(Uint8Array.from(encoded));
      }
    }

    const tail = encoder.flush();
    if (tail && tail.length > 0) {
      mp3Chunks.push(Uint8Array.from(tail));
    }

    const totalOutBytes = mp3Chunks.reduce((sum, c) => sum + c.length, 0);
    if (totalOutBytes < 128) {
      self.postMessage({ id, error: 'Hasil konversi MP3 di perangkat kosong.' });
      return;
    }

    const out = new Uint8Array(totalOutBytes);
    let writeOffset = 0;
    for (const chunk of mp3Chunks) {
      out.set(chunk, writeOffset);
      writeOffset += chunk.length;
    }

    (self as unknown as { postMessage: (msg: any, transfer?: Transferable[]) => void }).postMessage(
      { id, mp3Buffer: out.buffer },
      [out.buffer]
    );
  } catch (err: any) {
    self.postMessage({
      id,
      error: err?.message || 'Gagal mengonversi MP3 di background worker.',
    });
  }
};
