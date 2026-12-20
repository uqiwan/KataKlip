/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getClipcutAuthToken } from '../services/clipcutApi';
import {
  getCachedBlobByUrl,
  getVirtualZipDownloadResolver,
} from '../services/clipcutLocalDb';
import { saveBlobWithNativeOrBrowser } from '../services/voiceOverService';
import { apiUrl, fetchApiWithFallback, isMobileApp } from './api';

export type ExpectedMediaKind = 'mp4' | 'zip';

/**
 * Maximum single HTTP response payload size requested per Range chunk (4 MiB).
 * Keeps every download and video fallback request safely below Cloud Run / reverse-proxy
 * 32 MiB single-response caps while working seamlessly with partial-content streaming.
 */
export const MEDIA_RANGE_CHUNK_BYTES = 4 * 1024 * 1024;

export interface MediaSignatureResult {
  ok: boolean;
  reason?:
    | 'empty'
    | 'html_cookie_check'
    | 'json_payload'
    | 'invalid_mp4_header'
    | 'invalid_zip_header';
  message?: string;
}

function decodeAsciiPrefix(bytes: Uint8Array, length: number): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, length));
  let out = '';
  for (let i = 0; i < slice.length; i++) {
    out += String.fromCharCode(slice[i]);
  }
  return out;
}

/**
 * Inspects the magic bytes of a downloaded binary buffer so HTML cookie-check pages
 * or JSON error payloads are NEVER saved to disk disguised as .mp4 or .zip files.
 */
export function inspectMediaSignature(
  bytes: Uint8Array,
  expectedKind: ExpectedMediaKind
): MediaSignatureResult {
  const minBytes = expectedKind === 'zip' ? 22 : 256;
  if (!bytes || bytes.byteLength < minBytes) {
    return {
      ok: false,
      reason: 'empty',
      message: 'File unduhan kosong atau terpotong sebelum selesai.',
    };
  }

  const headTrimmed = decodeAsciiPrefix(bytes, 128).trimStart().toLowerCase();
  if (
    headTrimmed.startsWith('<!doctype') ||
    headTrimmed.startsWith('<html') ||
    headTrimmed.startsWith('<head') ||
    headTrimmed.startsWith('<script') ||
    headTrimmed.startsWith('<!--') ||
    headTrimmed.includes('<title>cookie')
  ) {
    return {
      ok: false,
      reason: 'html_cookie_check',
      message:
        'Unduhan dicegat halaman verifikasi sesi/cookie (HTML), bukan file video/arsip asli. Muat ulang halaman atau buka tautan unduhan ulang saat sesi aktif.',
    };
  }

  if (headTrimmed.startsWith('{') && headTrimmed.includes('"error"')) {
    return {
      ok: false,
      reason: 'json_payload',
      message: 'Server mengembalikan pesan error JSON alih-alih file media.',
    };
  }

  if (expectedKind === 'mp4') {
    // ISO BMFF / MP4: bytes 4..7 should contain 'ftyp' (0x66 0x74 0x79 0x70), or 'free'/'wide'/'mdat'/'moov'
    const boxType = decodeAsciiPrefix(bytes.subarray(4, 8), 4);
    const validBoxes = ['ftyp', 'free', 'wide', 'mdat', 'moov', 'skip'];
    const hasFtypNearby =
      validBoxes.includes(boxType) || decodeAsciiPrefix(bytes, 64).includes('ftyp');
    if (!hasFtypNearby) {
      return {
        ok: false,
        reason: 'invalid_mp4_header',
        message: 'Isi file bukan format video MP4 yang valid (header ftyp tidak ditemukan).',
      };
    }
    return { ok: true };
  }

  // ZIP local file header or EOCD: 'PK' (0x50, 0x4B) + (0x03 0x04 | 0x05 0x06 | 0x01 0x02)
  const isZipMagic =
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
      (bytes[2] === 0x05 && bytes[3] === 0x06) ||
      (bytes[2] === 0x01 && bytes[3] === 0x02));
  if (!isZipMagic) {
    return {
      ok: false,
      reason: 'invalid_zip_header',
      message: 'Isi file bukan arsip ZIP yang valid (signature PK tidak ditemukan).',
    };
  }

  return { ok: true };
}

export function ensureFilenameExtension(filename: string, ext: 'mp4' | 'zip'): string {
  const cleaned = (filename || (ext === 'mp4' ? 'video' : 'paket'))
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim();
  const suffix = `.${ext}`;
  if (cleaned.toLowerCase().endsWith(suffix)) {
    return cleaned;
  }
  return `${cleaned.replace(/\.[^.]{1,5}$/i, '')}${suffix}`;
}

export function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = header.match(/filename="?([^";]+)"?/i);
  return plainMatch?.[1]?.trim() || null;
}

function resolveRequestCredentials(url: string): RequestCredentials {
  if (!/^https?:\/\//i.test(url)) {
    return 'same-origin';
  }
  if (typeof window !== 'undefined' && window.location && url.startsWith(window.location.origin)) {
    return 'same-origin';
  }
  return 'omit';
}

const TRANSIENT_PROXY_STATUSES = new Set([502, 503, 504]);

function delayWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (!signal) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  if (signal.aborted) {
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function performMediaFetch(url: string, init: RequestInit): Promise<Response> {
  const maxAttempts = 3;
  let lastResponse: Response | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const resp = /^https?:\/\//i.test(url)
      ? await fetch(url, init)
      : await fetchApiWithFallback(url, init);
    if (!TRANSIENT_PROXY_STATUSES.has(resp.status) || attempt === maxAttempts) {
      return resp;
    }
    lastResponse = resp;
    const backoffMs = attempt === 1 ? 350 : 900;
    await delayWithAbort(backoffMs, init.signal);
  }
  return lastResponse!;
}

async function readResponseBytes(
  response: Response,
  onChunkProgress?: (receivedInChunk: number) => void
): Promise<Uint8Array> {
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        received += value.byteLength;
        onChunkProgress?.(received);
      }
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  }
  const buf = await response.arrayBuffer();
  const bytes = new Uint8Array(buf);
  onChunkProgress?.(bytes.byteLength);
  return bytes;
}

function parseContentRangeHeader(
  header: string | null
): { start: number; end: number; total: number } | null {
  if (!header) return null;
  const match = header.trim().match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === '*' ? 0 : Number(match[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return null;
  }
  return { start, end, total: Number.isFinite(total) ? total : 0 };
}

async function buildMediaResponseError(response: Response): Promise<Error> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  let serverMsg = `Gagal mengunduh file (HTTP ${response.status}).`;

  if (contentType.includes('application/json')) {
    const parsed = await response.json().catch(() => null);
    if (parsed?.error) serverMsg = String(parsed.error);
    return new Error(serverMsg);
  }

  if (contentType.includes('text/html')) {
    const htmlSample = (await response.text().catch(() => '')).toLowerCase();
    if (
      response.status === 413 ||
      htmlSample.includes('payload too large') ||
      htmlSample.includes('entity too large') ||
      htmlSample.includes('response size')
    ) {
      return new Error(
        `Ukuran respons melebihi batas proxy server (HTTP ${response.status}). Coba ulangi unduhan atau render dengan bitrate lebih ringkas.`
      );
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      return new Error(
        `Server atau proxy sedang sibuk/timeout sementara (HTTP ${response.status}). Silakan coba lagi beberapa saat.`
      );
    }
    if (
      response.status === 401 ||
      response.status === 403 ||
      htmlSample.includes('cookie') ||
      htmlSample.includes('sign in')
    ) {
      return new Error(
        'Server/proxy mengembalikan halaman HTML pemeriksaan cookie atau error sesi. Muat ulang halaman lalu coba unduh kembali.'
      );
    }
    return new Error(
      `Server/proxy mengembalikan halaman HTML (HTTP ${response.status}) alih-alih file media. Muat ulang halaman lalu coba kembali.`
    );
  }

  return new Error(serverMsg);
}

function concatBytesPrefix(chunks: Uint8Array[], maxBytes: number): Uint8Array {
  const head = new Uint8Array(maxBytes);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= maxBytes) break;
    const take = Math.min(chunk.byteLength, maxBytes - offset);
    head.set(chunk.subarray(0, take), offset);
    offset += take;
  }
  return offset === maxBytes ? head : head.subarray(0, offset);
}

export async function fetchValidatedMediaBlob(options: {
  url: string;
  filename: string;
  expectedKind: ExpectedMediaKind;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  chunkBytes?: number;
}): Promise<{ blob: Blob; filename: string; bytes: number; mime: string }> {
  const {
    url,
    filename,
    expectedKind,
    onProgress,
    signal,
    chunkBytes = MEDIA_RANGE_CHUNK_BYTES,
  } = options;

  if (url.startsWith('localclipcut://')) {
    const resolver = getVirtualZipDownloadResolver(url);
    if (!resolver) {
      throw new Error('Arsip unduhan lokal belum siap. Muat ulang halaman lalu coba kembali.');
    }
    onProgress?.(20);
    const resolved = await resolver();
    onProgress?.(100);
    return {
      blob: resolved.blob,
      filename: resolved.filename || ensureFilenameExtension(filename, expectedKind),
      bytes: resolved.blob.size,
      mime: resolved.blob.type || (expectedKind === 'zip' ? 'application/zip' : 'video/mp4'),
    };
  }

  if (url.startsWith('blob:')) {
    onProgress?.(20);
    let blob = getCachedBlobByUrl(url);
    if (!blob) {
      const resp = await fetch(url, { signal });
      if (!resp.ok) {
        throw new Error(`Gagal membaca media lokal (${resp.status}).`);
      }
      blob = await resp.blob();
    }
    if (!blob || blob.size === 0) {
      throw new Error('File media lokal kosong.');
    }
    onProgress?.(100);
    const isWebm = (blob.type || '').toLowerCase().includes('webm');
    const resolvedFilename =
      expectedKind === 'mp4' && isWebm
        ? `${filename.replace(/\.[^.]{1,5}$/i, '')}.webm`
        : ensureFilenameExtension(filename, expectedKind);
    return {
      blob,
      filename: resolvedFilename,
      bytes: blob.size,
      mime: blob.type || (expectedKind === 'mp4' ? 'video/mp4' : 'application/zip'),
    };
  }

  const safeChunkSize = Math.max(64 * 1024, chunkBytes);
  const credentials = resolveRequestCredentials(url);

  const firstHeaders: Record<string, string> = {
    Range: `bytes=0-${safeChunkSize - 1}`,
  };
  const firstResponse = await performMediaFetch(url, {
    method: 'GET',
    credentials,
    cache: 'no-store',
    headers: firstHeaders,
    signal,
  });

  const firstContentType = (firstResponse.headers.get('content-type') || '').toLowerCase();

  if (!firstResponse.ok) {
    throw await buildMediaResponseError(firstResponse);
  }
  if (firstContentType.includes('text/html')) {
    throw await buildMediaResponseError(firstResponse);
  }
  if (firstContentType.includes('application/json')) {
    const errJson = await firstResponse.json().catch(() => null);
    throw new Error(errJson?.error || 'Server mengembalikan data JSON alih-alih file video/ZIP.');
  }

  const serverFilename = parseContentDispositionFilename(
    firstResponse.headers.get('content-disposition')
  );
  const finalFilename = ensureFilenameExtension(serverFilename || filename, expectedKind);
  const mime = expectedKind === 'mp4' ? 'video/mp4' : 'application/zip';

  const collectedChunks: Uint8Array[] = [];
  let totalReceived = 0;
  let expectedTotal = 0;

  if (firstResponse.status === 206) {
    const firstRange = parseContentRangeHeader(firstResponse.headers.get('content-range'));
    expectedTotal = firstRange?.total || 0;
    const firstChunk = await readResponseBytes(firstResponse, (partial) => {
      if (onProgress && expectedTotal > 0) {
        onProgress(Math.min(99, Math.max(1, Math.round((partial / expectedTotal) * 100))));
      }
    });

    if (firstChunk.byteLength === 0) {
      throw new Error('File unduhan kosong atau terpotong sebelum selesai.');
    }

    collectedChunks.push(firstChunk);
    totalReceived += firstChunk.byteLength;

    // Early validation on first chunk so invalid payloads fail immediately
    if (firstChunk.byteLength >= (expectedKind === 'zip' ? 22 : 256) || totalReceived === expectedTotal) {
      const earlySig = inspectMediaSignature(firstChunk, expectedKind);
      if (!earlySig.ok) {
        throw new Error(earlySig.message || 'File unduhan gagal melewati verifikasi format.');
      }
    }

    if (onProgress && expectedTotal > 0) {
      onProgress(Math.min(99, Math.max(1, Math.round((totalReceived / expectedTotal) * 100))));
    }

    let lastChunkLength = firstChunk.byteLength;
    while (
      expectedTotal > 0
        ? totalReceived < expectedTotal
        : lastChunkLength >= safeChunkSize
    ) {
      const nextStart = totalReceived;
      const nextEnd =
        expectedTotal > 0
          ? Math.min(expectedTotal - 1, nextStart + safeChunkSize - 1)
          : nextStart + safeChunkSize - 1;

      const chunkRes = await performMediaFetch(url, {
        method: 'GET',
        credentials,
        cache: 'no-store',
        headers: { Range: `bytes=${nextStart}-${nextEnd}` },
        signal,
      });

      const chunkCt = (chunkRes.headers.get('content-type') || '').toLowerCase();
      if (!chunkRes.ok || chunkCt.includes('text/html')) {
        throw await buildMediaResponseError(chunkRes);
      }
      if (chunkCt.includes('application/json')) {
        const errJson = await chunkRes.json().catch(() => null);
        throw new Error(errJson?.error || 'Server mengembalikan error JSON saat mengunduh bagian file.');
      }

      const nextChunk = await readResponseBytes(chunkRes, (partial) => {
        if (onProgress && expectedTotal > 0) {
          onProgress(
            Math.min(99, Math.max(1, Math.round(((totalReceived + partial) / expectedTotal) * 100)))
          );
        }
      });

      if (nextChunk.byteLength === 0) {
        if (expectedTotal > 0 && totalReceived < expectedTotal) {
          throw new Error('Koneksi unduhan terputus sebelum seluruh bagian file selesai dikirim.');
        }
        break;
      }

      collectedChunks.push(nextChunk);
      totalReceived += nextChunk.byteLength;
      lastChunkLength = nextChunk.byteLength;

      if (onProgress && expectedTotal > 0) {
        onProgress(Math.min(99, Math.round((totalReceived / expectedTotal) * 100)));
      }
    }

    if (expectedTotal > 0 && totalReceived < expectedTotal) {
      throw new Error(
        `File unduhan terpotong (${totalReceived} dari ${expectedTotal} byte). Silakan coba unduh ulang.`
      );
    }
  } else {
    // 200 OK full payload response (for smaller files or proxies/tests that ignore Range)
    expectedTotal = Number(firstResponse.headers.get('content-length') || 0);
    const fullBytes = await readResponseBytes(firstResponse, (received) => {
      if (onProgress && expectedTotal > 0) {
        onProgress(Math.min(99, Math.round((received / expectedTotal) * 100)));
      }
    });
    collectedChunks.push(fullBytes);
    totalReceived = fullBytes.byteLength;
  }

  const headBytes = concatBytesPrefix(collectedChunks, 512);
  const sig = inspectMediaSignature(headBytes, expectedKind);
  if (!sig.ok) {
    throw new Error(sig.message || 'File unduhan gagal melewati verifikasi format.');
  }

  onProgress?.(100);

  const blobParts: ArrayBuffer[] = collectedChunks.map((chunk) => {
    const ab = new ArrayBuffer(chunk.byteLength);
    new Uint8Array(ab).set(chunk);
    return ab;
  });
  const blob = new Blob(blobParts, { type: mime });

  return {
    blob,
    filename: finalFilename,
    bytes: totalReceived,
    mime,
  };
}

export async function fetchValidatedMediaBlobUrl(options: {
  url: string;
  filename: string;
  expectedKind: ExpectedMediaKind;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<{ objectUrl: string; filename: string; bytes: number }> {
  const { blob, filename, bytes } = await fetchValidatedMediaBlob(options);
  return {
    objectUrl: URL.createObjectURL(blob),
    filename,
    bytes,
  };
}

async function tryNativeAndroidStreamingDownload(options: {
  url: string;
  filename: string;
  expectedKind: ExpectedMediaKind;
  onProgress?: (percent: number) => void;
}): Promise<{ handled: boolean; filename: string; bytes: number }> {
  if (!isMobileApp() || typeof window === 'undefined') {
    return { handled: false, filename: options.filename, bytes: 0 };
  }
  const bridge = (window as any).AndroidFloatingBridge;
  if (
    !bridge ||
    typeof bridge.startNativeMediaDownload !== 'function' ||
    typeof bridge.pollNativeMediaDownload !== 'function'
  ) {
    return { handled: false, filename: options.filename, bytes: 0 };
  }

  if (options.url.startsWith('blob:') || options.url.startsWith('localclipcut:')) {
    return { handled: false, filename: options.filename, bytes: 0 };
  }

  const targetUrl = /^https?:\/\//i.test(options.url) ? options.url : apiUrl(options.url);
  if (!/^https?:\/\//i.test(targetUrl)) {
    return { handled: false, filename: options.filename, bytes: 0 };
  }

  const finalFilename = ensureFilenameExtension(options.filename, options.expectedKind);
  const mime = options.expectedKind === 'mp4' ? 'video/mp4' : 'application/zip';
  const authToken = await getClipcutAuthToken().catch(() => null);
  const headersJson = authToken
    ? JSON.stringify({ Authorization: `Bearer ${authToken}` })
    : '{}';
  const jobId = String(bridge.startNativeMediaDownload(targetUrl, finalFilename, mime, headersJson) || '').trim();
  if (!jobId) {
    return { handled: false, filename: finalFilename, bytes: 0 };
  }

  while (true) {
    await new Promise((resolve) => setTimeout(resolve, 140));
    const rawStatus = String(bridge.pollNativeMediaDownload(jobId) || '{}');
    let parsed: {
      status?: string;
      progress?: number;
      bytes?: number;
      filename?: string;
      error?: string;
    } = {};
    try {
      parsed = JSON.parse(rawStatus);
    } catch {
      parsed = {};
    }

    if (typeof parsed.progress === 'number' && parsed.progress >= 0) {
      options.onProgress?.(Math.min(99, Math.round(parsed.progress)));
    }

    if (parsed.status === 'completed') {
      options.onProgress?.(100);
      return {
        handled: true,
        filename: parsed.filename || finalFilename,
        bytes: Number(parsed.bytes || 0),
      };
    }

    if (parsed.status === 'failed') {
      throw new Error(parsed.error || 'Gagal mengunduh file media ke penyimpanan Android.');
    }
  }
}

export async function downloadValidatedMedia(options: {
  url: string;
  filename: string;
  expectedKind: ExpectedMediaKind;
  onProgress?: (percent: number) => void;
}): Promise<{ filename: string; bytes: number }> {
  const nativeRes = await tryNativeAndroidStreamingDownload(options);
  if (nativeRes.handled) {
    return { filename: nativeRes.filename, bytes: nativeRes.bytes };
  }

  const { blob, filename, bytes } = await fetchValidatedMediaBlob(options);

  const saved = await saveBlobWithNativeOrBrowser(blob, filename);
  if (!saved) {
    throw new Error('Perangkat menolak penyimpanan file unduhan. Periksa izin penyimpanan.');
  }

  return { filename, bytes };
}
