/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { blobToBase64, saveBlobWithNativeOrBrowser } from '../services/voiceOverService';
import {
  fetchApiWithFallback,
  hasCustomBackendUrl,
  isBackendUnavailableError,
  isMobileApp,
} from './api';
import { parseWavPcmInfo } from './mp4Muxer';
import { resolveUniqueDownloadFilename } from './voiceOverVideoFrame';

export interface InlineVoDownloadPlan {
  format: 'mp3' | 'mp4';
  ext: 'mp3' | 'mp4';
  idleTitle: string;
  loadingTitle: string;
  idleAriaLabel: string;
  loadingAriaLabel: string;
}

const VALID_MP3_SAMPLE_RATES = new Set([
  8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000,
]);

/**
 * Menentukan rencana format & label unduhan Voice Over inline:
 * - Jalur Konten Kreator (`isCreatorMode = true`): file audio MP3 (.mp3) agar proses cepat & ringan.
 * - Jalur Affiliator (`isCreatorMode = false`): file video MP4 (.mp4) agar siap diedit langsung di TikTok.
 */
export function resolveInlineVoDownloadPlan(isCreatorMode: boolean): InlineVoDownloadPlan {
  if (isCreatorMode) {
    return {
      format: 'mp3',
      ext: 'mp3',
      idleTitle: 'Unduh Audio Voice Over (.mp3)',
      loadingTitle: 'Menyiapkan audio MP3...',
      idleAriaLabel: 'Unduh Audio Voice Over (.mp3)',
      loadingAriaLabel: 'Menyiapkan audio MP3',
    };
  }
  return {
    format: 'mp4',
    ext: 'mp4',
    idleTitle: 'Unduh Video Voice Over (.mp4)',
    loadingTitle: 'Menyiapkan video MP4...',
    idleAriaLabel: 'Unduh Video Voice Over (.mp4)',
    loadingAriaLabel: 'Menyiapkan video MP4',
  };
}

export function isMp3AudioBlob(blob: Blob | null | undefined): boolean {
  if (!blob || blob.size < 256) return false;
  const mime = (blob.type || '').toLowerCase();
  return mime.includes('audio/mpeg') || mime.includes('audio/mp3');
}

function clampInt16(sampleFloat: number): number {
  const clamped = Math.max(-1, Math.min(1, sampleFloat));
  return clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
}

function resampleInt16Linear(
  input: Int16Array,
  fromRate: number,
  toRate: number
): Int16Array<ArrayBuffer> {
  if (fromRate === toRate || input.length <= 1) {
    const copy = new Int16Array(input.length);
    copy.set(input);
    return copy;
  }
  const outLength = Math.max(1, Math.round((input.length * toRate) / fromRate));
  const out = new Int16Array(outLength);
  const ratio = fromRate / toRate;
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(input.length - 1, idx + 1)] ?? s0;
    out[i] = Math.round(s0 + (s1 - s0) * frac);
  }
  return out;
}

async function runMp3EncodeWorker(params: {
  channels: number;
  sampleRate: number;
  bitrateKbps: number;
  left: Int16Array;
  right: Int16Array | null;
}): Promise<Uint8Array | null> {
  if (typeof Worker === 'undefined') return null;
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('../workers/mp3EncodeWorker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return null;
  }

  return await new Promise<Uint8Array | null>((resolve) => {
    if (!worker) {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (res: Uint8Array | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        worker?.terminate();
      } catch {
        // ignore
      }
      resolve(res);
    };

    const timer = setTimeout(() => finish(null), 45000);
    worker.onmessage = (ev: MessageEvent<{ mp3Buffer?: ArrayBuffer; error?: string }>) => {
      if (ev.data?.mp3Buffer && ev.data.mp3Buffer.byteLength >= 128) {
        finish(new Uint8Array(ev.data.mp3Buffer));
      } else {
        finish(null);
      }
    };
    worker.onerror = () => finish(null);

    const leftCopy = params.left.buffer.slice(
      params.left.byteOffset,
      params.left.byteOffset + params.left.byteLength
    );
    const rightCopy = params.right
      ? params.right.buffer.slice(
          params.right.byteOffset,
          params.right.byteOffset + params.right.byteLength
        )
      : null;
    const transfers: Transferable[] = rightCopy ? [leftCopy, rightCopy] : [leftCopy];

    worker.postMessage(
      {
        id: 1,
        channels: params.channels,
        sampleRate: params.sampleRate,
        bitrateKbps: params.bitrateKbps,
        leftBuffer: leftCopy,
        rightBuffer: rightCopy,
      },
      transfers
    );
  });
}

/**
 * Mengonversi byte WAV PCM/IEEE-Float menjadi file MP3 valid langsung di perangkat (browser & Android WebView)
 * menggunakan Web Worker + @breezystack/lamejs agar UI tetap responsif.
 */
export async function encodeWavBytesToMp3Client(
  wavBytes: Uint8Array,
  requestedBitrateKbps = 192
): Promise<Uint8Array> {
  const wavInfo = parseWavPcmInfo(wavBytes);
  if (!wavInfo || wavInfo.totalFrames <= 0) {
    throw new Error('Format audio WAV tidak valid untuk konversi MP3.');
  }

  const channels = wavInfo.channels >= 2 ? 2 : 1;
  const bytesPerSample = Math.max(1, Math.floor(wavInfo.bitsPerSample / 8));
  const blockAlign = wavInfo.channels * bytesPerSample;
  const totalFrames = Math.min(
    wavInfo.totalFrames,
    Math.floor(wavInfo.pcmBytes.byteLength / Math.max(1, blockAlign))
  );
  if (totalFrames <= 0) {
    throw new Error('Data PCM audio kosong.');
  }

  const view = new DataView(
    wavInfo.pcmBytes.buffer,
    wavInfo.pcmBytes.byteOffset,
    wavInfo.pcmBytes.byteLength
  );

  let left: Int16Array = new Int16Array(totalFrames);
  let right: Int16Array | null = channels === 2 ? new Int16Array(totalFrames) : null;

  const readSampleInt16 = (bytePos: number): number => {
    if (wavInfo.audioFormat === 3 && wavInfo.bitsPerSample === 32) {
      return clampInt16(view.getFloat32(bytePos, true));
    }
    if (wavInfo.bitsPerSample === 16) {
      return view.getInt16(bytePos, true);
    }
    if (wavInfo.bitsPerSample === 8) {
      return (view.getUint8(bytePos) - 128) << 8;
    }
    throw new Error(`Kedalaman bit WAV (${wavInfo.bitsPerSample}-bit) belum didukung untuk MP3 lokal.`);
  };

  for (let frame = 0; frame < totalFrames; frame++) {
    const baseOffset = frame * blockAlign;
    left[frame] = readSampleInt16(baseOffset);
    if (right) {
      right[frame] = readSampleInt16(baseOffset + bytesPerSample);
    }
  }

  let targetSampleRate = wavInfo.sampleRate;
  if (!VALID_MP3_SAMPLE_RATES.has(targetSampleRate)) {
    targetSampleRate = 44100;
    left = resampleInt16Linear(left, wavInfo.sampleRate, targetSampleRate);
    if (right) {
      right = resampleInt16Linear(right, wavInfo.sampleRate, targetSampleRate);
    }
  }

  // MPEG-2 (<= 24 kHz) mendukung maks 160 kbps; MPEG-1 (>= 32 kHz) mendukung hingga 192+ kbps
  const effectiveBitrate =
    targetSampleRate >= 32000 ? Math.min(320, Math.max(128, requestedBitrateKbps)) : Math.min(160, requestedBitrateKbps);

  const workerResult = await runMp3EncodeWorker({
    channels,
    sampleRate: targetSampleRate,
    bitrateKbps: effectiveBitrate,
    left,
    right,
  });
  if (workerResult) {
    return workerResult;
  }

  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const encoder = new Mp3Encoder(channels, targetSampleRate, effectiveBitrate);
  const mp3Chunks: Uint8Array[] = [];
  const MP3_FRAME_SAMPLES = 1152;
  const YIELD_EVERY_BLOCKS = 40;

  let blockCounter = 0;
  for (let offset = 0; offset < left.length; offset += MP3_FRAME_SAMPLES) {
    const end = Math.min(left.length, offset + MP3_FRAME_SAMPLES);
    const leftChunk = left.subarray(offset, end);
    const encoded = right
      ? encoder.encodeBuffer(leftChunk, right.subarray(offset, end))
      : encoder.encodeBuffer(leftChunk);
    if (encoded && encoded.length > 0) {
      mp3Chunks.push(Uint8Array.from(encoded));
    }
    blockCounter++;
    if (blockCounter % YIELD_EVERY_BLOCKS === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const tail = encoder.flush();
  if (tail && tail.length > 0) {
    mp3Chunks.push(Uint8Array.from(tail));
  }

  const totalOutBytes = mp3Chunks.reduce((sum, c) => sum + c.length, 0);
  if (totalOutBytes < 128) {
    throw new Error('Hasil konversi MP3 di perangkat kosong.');
  }

  const out = new Uint8Array(totalOutBytes);
  let writeOffset = 0;
  for (const chunk of mp3Chunks) {
    out.set(chunk, writeOffset);
    writeOffset += chunk.length;
  }
  return out;
}

async function convertBlobToMp3Client(audioBlob: Blob): Promise<{ blob: Blob; ext: 'mp3' }> {
  const bytes = new Uint8Array(await audioBlob.arrayBuffer());
  const mp3Bytes = await encodeWavBytesToMp3Client(bytes, 192);
  const cleanBuffer = new ArrayBuffer(mp3Bytes.byteLength);
  new Uint8Array(cleanBuffer).set(mp3Bytes);
  return {
    blob: new Blob([cleanBuffer], { type: 'audio/mpeg' }),
    ext: 'mp3',
  };
}

async function throwMp3HttpError(response: Response): Promise<never> {
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    const errJson = await response.json().catch(() => null);
    const err: any = new Error(errJson?.error || `HTTP ${response.status}`);
    err.status = response.status;
    err.isAuthRequired = Boolean(errJson?.isAuthRequired);
    err.isLicenseError = Boolean(errJson?.isLicenseError);
    err.licenseStatus = errJson?.licenseStatus;
    throw err;
  }
  const text = await response.text().catch(() => '');
  const err: any = new Error(`HTTP ${response.status}`);
  err.status = response.status;
  if (text.includes('<!doctype html') || text.includes('<html') || response.status === 404) {
    err.isHtmlOr404 = true;
  }
  throw err;
}

async function parseMp3ResponseBlob(response: Response): Promise<{ blob: Blob; ext: 'mp3' }> {
  if (!response.ok) {
    await throwMp3HttpError(response);
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    const htmlErr: any = new Error('Server konversi MP3 tidak tersedia.');
    htmlErr.status = response.status;
    htmlErr.isHtmlOr404 = true;
    throw htmlErr;
  }
  if (!contentType.includes('audio/')) {
    throw new Error('Respons server bukan file audio MP3.');
  }
  const rawBlob = await response.blob();
  const mp3Blob =
    rawBlob.type && rawBlob.type.toLowerCase().includes('audio/')
      ? rawBlob
      : new Blob([rawBlob], { type: 'audio/mpeg' });
  if (!mp3Blob || mp3Blob.size < 256) {
    throw new Error('File audio MP3 yang dihasilkan kosong.');
  }
  return { blob: mp3Blob, ext: 'mp3' };
}

async function convertViaServerMp3Chunked(audioBlob: Blob): Promise<{ blob: Blob; ext: 'mp3' }> {
  const initRes = await fetchApiWithFallback('/api/voice-over/convert-mp3/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!initRes.ok) {
    await throwMp3HttpError(initRes);
  }
  const initJson = (await initRes.json().catch(() => null)) as { uploadId?: string } | null;
  const uploadId = initJson?.uploadId;
  if (!uploadId) {
    throw new Error('Server gagal memulai sesi konversi MP3.');
  }

  const useBase64Chunks = isMobileApp();
  const CHUNK_BYTES = useBase64Chunks ? 280_000 : 450_000;
  try {
    for (let offset = 0; offset < audioBlob.size; offset += CHUNK_BYTES) {
      const slice = audioBlob.slice(offset, offset + CHUNK_BYTES, 'application/octet-stream');
      const chunkRes = useBase64Chunks
        ? await fetchApiWithFallback('/api/voice-over/convert-mp3/chunk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              uploadId,
              chunkBase64: await blobToBase64(slice),
            }),
          })
        : await fetchApiWithFallback(
            `/api/voice-over/convert-mp3/chunk?uploadId=${encodeURIComponent(uploadId)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: slice,
            }
          );
      if (!chunkRes.ok) {
        await throwMp3HttpError(chunkRes);
      }
    }

    const finishRes = await fetchApiWithFallback('/api/voice-over/convert-mp3/finish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId }),
    });
    return await parseMp3ResponseBlob(finishRes);
  } catch (err) {
    fetchApiWithFallback('/api/voice-over/convert-mp3/abort', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId }),
    }).catch(() => {});
    throw err;
  }
}

/**
 * Mengonversi audio Voice Over (WAV/PCM) menjadi MP3 berkualitas tinggi.
 * - Di APK Android native (tanpa custom server): konversi langsung di perangkat memakai @breezystack/lamejs agar instan, stabil, dan bekerja offline.
 * - Di Web (atau custom server): gunakan endpoint server ffmpeg, lalu otomatis fallback ke encoder MP3 lokal bila server tidak tersedia.
 */
export async function convertAudioBlobToMp3(audioBlob: Blob): Promise<{ blob: Blob; ext: 'mp3' }> {
  if (isMp3AudioBlob(audioBlob)) {
    return {
      blob: audioBlob.type ? audioBlob : new Blob([audioBlob], { type: 'audio/mpeg' }),
      ext: 'mp3',
    };
  }

  if (isMobileApp() && !hasCustomBackendUrl()) {
    return await convertBlobToMp3Client(audioBlob);
  }

  try {
    if (audioBlob.size > 500_000) {
      return await convertViaServerMp3Chunked(audioBlob);
    }

    const response = isMobileApp()
      ? await fetchApiWithFallback('/api/voice-over/convert-mp3', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64: await blobToBase64(audioBlob) }),
        })
      : await fetchApiWithFallback('/api/voice-over/convert-mp3', {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: audioBlob,
        });

    if (response.status === 413) {
      return await convertViaServerMp3Chunked(audioBlob);
    }

    return await parseMp3ResponseBlob(response);
  } catch (serverErr: any) {
    if (serverErr?.isAuthRequired || serverErr?.isLicenseError) {
      throw serverErr;
    }
    if (isBackendUnavailableError(serverErr) || isMobileApp()) {
      return await convertBlobToMp3Client(audioBlob);
    }
    throw serverErr;
  }
}

/**
 * Khusus jalur Konten Kreator: mengonversi Voice Over ke MP3 berkualitas tinggi lalu menyimpannya
 * (Web download atau Android MediaStore Download/Gagaswara).
 */
export async function convertAndSaveCreatorVoiceOverMp3(params: {
  audioBlob: Blob;
  filenameBase: string;
}): Promise<{
  saved: boolean;
  ext: 'mp3' | 'wav';
  filename: string;
  audio?: { blob: Blob; ext: 'mp3' };
}> {
  try {
    const mp3 = await convertAudioBlobToMp3(params.audioBlob);
    const filename = resolveUniqueDownloadFilename(params.filenameBase, 'mp3');
    const saved = await saveBlobWithNativeOrBrowser(mp3.blob, filename);
    return {
      saved,
      ext: 'mp3',
      filename,
      audio: mp3,
    };
  } catch (err: any) {
    if (err?.isAuthRequired || err?.isLicenseError) {
      throw err;
    }
    // Upaya terakhir encoding lokal jika jalur utama melempar error jaringan tak terduga
    try {
      const localMp3 = await convertBlobToMp3Client(params.audioBlob);
      const filename = resolveUniqueDownloadFilename(params.filenameBase, 'mp3');
      const saved = await saveBlobWithNativeOrBrowser(localMp3.blob, filename);
      return {
        saved,
        ext: 'mp3',
        filename,
        audio: localMp3,
      };
    } catch {
      if (isBackendUnavailableError(err)) {
        console.warn(
          '[voiceOverAudioMp3] Konversi MP3 gagal & server tidak tersedia, menyimpan audio asli (.wav):',
          err?.message || err
        );
        const fallbackFilename = resolveUniqueDownloadFilename(params.filenameBase, 'wav');
        const saved = await saveBlobWithNativeOrBrowser(params.audioBlob, fallbackFilename);
        return {
          saved,
          ext: 'wav',
          filename: fallbackFilename,
        };
      }
      throw err;
    }
  }
}
