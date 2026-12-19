/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { fetchApiWithFallback, hasCustomBackendUrl, isMobileApp } from './api';
import { blobToBase64, saveBlobWithNativeOrBrowser } from '../services/voiceOverService';
import { inspectMediaSignature } from './mediaDownload';
import {
  buildConceptFrameCopy,
  buildReadableVideoFileBaseName,
  cleanConceptVideoTitle,
  extractConceptNumber,
  resolveUniqueDownloadFilename,
} from './voiceOverVideoFrame';
import {
  buildAvcDecoderConfigRecord,
  convertAnnexBToAvccSample,
  extractWavChannelData,
  muxMp4,
  parseWavPcmInfo,
  type Mp4AudioSample,
  type Mp4VideoSample,
} from './mp4Muxer';

export {
  buildConceptFrameCopy,
  buildReadableVideoFileBaseName,
  cleanConceptVideoTitle,
  extractConceptNumber,
  resolveUniqueDownloadFilename,
};

const LEADING_PROMO_WORDS = new Set([
  'promo',
  'diskon',
  'termurah',
  'terlaris',
  'original',
  'ori',
  'cod',
  'ready',
  'stok',
  'terbaru',
  'viral',
  'gratis',
  'ongkir',
  'sale',
  'flash',
  'best',
  'seller',
  'bestseller',
  'murah',
]);

const TRAILING_NOISE_WORDS = new Set([
  'portable',
  'minimalis',
  'serbaguna',
  'multifungsi',
  'estetik',
  'aesthetic',
  'termurah',
  'terlaris',
  'original',
  'promo',
  'murah',
  'kekinian',
  'terbaru',
  'import',
  'premium',
]);

/**
 * Mengambil nama produk yang ringkas (2-3 kata inti) untuk penamaan file download,
 * misalnya "Meja Lipat Portable Kayu Minimalis" -> "Meja Lipat".
 */
export function getShortProductName(productName?: string): string {
  const raw = (productName || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!raw) return 'Produk';

  let words = raw.split(' ').filter(Boolean);

  while (words.length > 1 && LEADING_PROMO_WORDS.has(words[0].toLowerCase())) {
    words.shift();
  }

  // Filter kata ukuran/spesifikasi angka panjang seperti 60x40cm, 2000mAh, 500ml di posisi tengah/akhir
  const meaningful: string[] = [];
  for (const w of words) {
    const lower = w.toLowerCase();
    if (meaningful.length >= 2 && TRAILING_NOISE_WORDS.has(lower)) {
      break;
    }
    if (meaningful.length >= 2 && /^\d+(x\d+)?(cm|mm|m|ml|l|gr|g|kg|mah|watt|w|v)$/i.test(lower)) {
      break;
    }
    meaningful.push(w);
    if (meaningful.length === 2 && meaningful.join(' ').length >= 8) {
      break;
    }
    if (meaningful.length >= 3) {
      break;
    }
  }

  const result = (meaningful.length > 0 ? meaningful : words.slice(0, 2)).join(' ').trim();
  return result.slice(0, 32).trim() || 'Produk';
}

/**
 * Menghasilkan nama file yang mudah dibaca dengan urutan skrip + konsep video,
 * misalnya "Skrip_01 - Solusi Meja Kost Sempit".
 */
export function buildVoiceOverFileBaseName(options: {
  scriptNumber?: number;
  conceptTitle?: string;
  productName?: string;
  fallbackTitle?: string;
  isCreatorMode?: boolean;
}): string {
  return buildReadableVideoFileBaseName(options);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split(/\n+/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    let currentLine = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${currentLine} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = words[i];
      }
    }
    lines.push(currentLine);
  }

  return lines.length > 0 ? lines : [text];
}

function drawConceptFrameOnCanvas(
  canvas: HTMLCanvasElement,
  conceptTitle: string,
  productName?: string,
  scriptNumber?: number,
  targetWidth = 1080,
  targetHeight = 1920,
  isCreatorMode = false
): void {
  const width = 1080;
  const height = 1920;
  const drawCanvas =
    targetWidth === width && targetHeight === height
      ? canvas
      : document.createElement('canvas');
  drawCanvas.width = width;
  drawCanvas.height = height;

  const ctx = drawCanvas.getContext('2d');
  if (!ctx) return;

  // Background studio gelap kontras tinggi agar teks thumbnail terbaca sangat jelas
  ctx.fillStyle = '#09090B';
  ctx.fillRect(0, 0, width, height);

  const grad = ctx.createRadialGradient(
    width / 2,
    height / 2,
    80,
    width / 2,
    height / 2,
    height * 0.65
  );
  grad.addColorStop(0, '#1B1E32');
  grad.addColorStop(1, '#070709');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const fontFamily =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const copy = buildConceptFrameCopy({
    conceptTitle,
    scriptNumber,
    productName,
    isCreatorMode,
  });

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const topKicker = copy.isCreatorMode
    ? 'SKRIP FINAL'
    : copy.productLabel
      ? `${copy.headline.toUpperCase()} · ${copy.productLabel.toUpperCase()}`
      : copy.headline.toUpperCase();

  const heroTitle =
    (copy.explanation || '').trim() ||
    (copy.productLabel || '').trim() ||
    copy.headline ||
    'Skrip Video';

  const maxKickerWidth = 920;
  const maxTitleWidth = 920;

  let kickerFontSize = 36;
  ctx.font = `800 ${kickerFontSize}px ${fontFamily}`;
  let kickerLines = wrapTextLines(ctx, topKicker, maxKickerWidth).slice(0, 2);
  while (
    kickerLines.some((l) => ctx.measureText(l).width > maxKickerWidth) &&
    kickerFontSize > 26
  ) {
    kickerFontSize -= 2;
    ctx.font = `800 ${kickerFontSize}px ${fontFamily}`;
    kickerLines = wrapTextLines(ctx, topKicker, maxKickerWidth).slice(0, 2);
  }
  const kickerLineHeight = Math.round(kickerFontSize * 1.28);

  // Ukuran judul utama SANGAT BESAR agar tetap terbaca jelas saat menjadi thumbnail video kecil
  let titleFontSize = 128;
  if (heroTitle.length > 26) titleFontSize = 114;
  if (heroTitle.length > 44) titleFontSize = 98;
  if (heroTitle.length > 72) titleFontSize = 86;
  if (heroTitle.length > 105) titleFontSize = 76;

  ctx.font = `900 ${titleFontSize}px ${fontFamily}`;
  let titleLines = wrapTextLines(ctx, heroTitle, maxTitleWidth);
  while (
    (titleLines.length > 6 ||
      titleLines.some((l) => ctx.measureText(l).width > maxTitleWidth)) &&
    titleFontSize > 60
  ) {
    titleFontSize -= 6;
    ctx.font = `900 ${titleFontSize}px ${fontFamily}`;
    titleLines = wrapTextLines(ctx, heroTitle, maxTitleWidth);
  }
  const titleLineHeight = Math.round(titleFontSize * 1.22);

  const dividerHeight = 76;
  const kickerBlockHeight = kickerLines.length * kickerLineHeight;
  const totalBlockHeight =
    kickerBlockHeight + dividerHeight + titleLines.length * titleLineHeight;

  let cursorY = height / 2 - totalBlockHeight / 2;

  // Kicker ringkas di bagian atas (Skrip / Nama Produk)
  ctx.shadowColor = 'rgba(56, 189, 248, 0.25)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 2;
  ctx.font = `800 ${kickerFontSize}px ${fontFamily}`;
  ctx.fillStyle = '#38BDF8';
  kickerLines.forEach((kLine, idx) => {
    ctx.fillText(kLine, width / 2, cursorY + idx * kickerLineHeight + kickerLineHeight / 2);
  });
  cursorY += kickerBlockHeight;

  // Garis aksen pemisah
  cursorY += 32;
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  const barGrad = ctx.createLinearGradient(width / 2 - 140, cursorY, width / 2 + 140, cursorY);
  barGrad.addColorStop(0, '#38BDF8');
  barGrad.addColorStop(1, '#A78BFA');
  ctx.fillStyle = barGrad;
  ctx.fillRect(width / 2 - 140, cursorY - 3, 280, 6);
  cursorY += 44;

  // Judul Skrip / Proyek berukuran besar kontras tinggi sebagai fokus utama thumbnail
  ctx.shadowColor = 'rgba(56, 189, 248, 0.30)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 6;
  ctx.font = `900 ${titleFontSize}px ${fontFamily}`;
  ctx.fillStyle = '#FFFFFF';
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, cursorY + idx * titleLineHeight + titleLineHeight / 2);
  });

  if (drawCanvas !== canvas) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const outCtx = canvas.getContext('2d');
    if (outCtx) {
      outCtx.drawImage(drawCanvas, 0, 0, targetWidth, targetHeight);
    }
  }
}

export function renderConceptFramePngBase64(
  conceptTitle: string,
  productName?: string,
  scriptNumber?: number,
  isCreatorMode?: boolean
): string {
  const canvas = document.createElement('canvas');
  drawConceptFrameOnCanvas(canvas, conceptTitle, productName, scriptNumber, 1080, 1920, Boolean(isCreatorMode));
  const dataUrl = canvas.toDataURL('image/png');
  return dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
}

interface NativeVideoRenderBridge {
  supportsNativeVideoRender?: () => boolean;
  beginNativeVideoRender?: () => string;
  appendNativeVideoImageChunk?: (token: string, chunk: string) => boolean;
  appendNativeVideoAudioChunk?: (token: string, chunk: string) => boolean;
  cancelNativeVideoRender?: (token: string) => void;
  finishNativeVideoRender?: (
    token: string,
    requestId: string,
    cacheKey: string,
    filename: string
  ) => void;
  pollNativeVideoRenderStatus?: (requestId: string) => string;
  saveCachedNativeVideo?: (cacheKey: string, filename: string) => boolean;
}

function getNativeVideoBridge(): NativeVideoRenderBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as any).AndroidFloatingBridge as NativeVideoRenderBridge | undefined;
}

function linearResampleChannelsToStereo44100(
  channels: Float32Array[],
  inSampleRate: number,
  outSampleRate = 44100
): { left: Float32Array; right: Float32Array; totalOutFrames: number; durationSeconds: number } {
  const inFrames = channels[0]?.length || 0;
  const durationSeconds = inFrames / Math.max(8000, inSampleRate);
  const totalOutFrames = Math.max(1, Math.round(durationSeconds * outSampleRate));
  const left = new Float32Array(totalOutFrames);
  const right = new Float32Array(totalOutFrames);

  const srcLeft = channels[0];
  const srcRight = channels.length > 1 ? channels[1] : channels[0];

  for (let i = 0; i < totalOutFrames; i++) {
    const srcPos = (i * inSampleRate) / outSampleRate;
    const i0 = Math.min(inFrames - 1, Math.max(0, Math.floor(srcPos)));
    const i1 = Math.min(inFrames - 1, i0 + 1);
    const frac = srcPos - i0;
    left[i] = srcLeft[i0] + (srcLeft[i1] - srcLeft[i0]) * frac;
    right[i] = srcRight[i0] + (srcRight[i1] - srcRight[i0]) * frac;
  }

  return { left, right, totalOutFrames, durationSeconds };
}

async function decodeBlobToStereo44100(audioBlob: Blob): Promise<{
  left: Float32Array;
  right: Float32Array;
  totalOutFrames: number;
  durationSeconds: number;
}> {
  const rawBytes = new Uint8Array(await audioBlob.arrayBuffer());
  const wavInfo = parseWavPcmInfo(rawBytes);
  if (wavInfo && wavInfo.totalFrames > 0) {
    const channels = extractWavChannelData(wavInfo);
    return linearResampleChannelsToStereo44100(channels, wavInfo.sampleRate, 44100);
  }

  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Perangkat tidak mendukung dekode audio.');
  }
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(rawBytes.buffer.slice(0));
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < Math.max(1, decoded.numberOfChannels); ch++) {
      channels.push(decoded.getChannelData(ch));
    }
    return linearResampleChannelsToStereo44100(channels, decoded.sampleRate, 44100);
  } finally {
    ctx.close().catch(() => {});
  }
}

/**
 * Merender video MP4 H.264 + AAC menggunakan WebCodecs API (lebih cepat dari real-time)
 * dan pure-TS faststart MP4 muxer sehingga durasi container & stream 100% sesuai audio.
 */
async function renderVideoWithWebCodecsMp4(
  audioBlob: Blob,
  conceptTitle: string,
  productName?: string,
  scriptNumber?: number,
  isCreatorMode = false
): Promise<{ blob: Blob; ext: 'mp4' }> {
  const VideoEncoderCtor = (globalThis as any).VideoEncoder;
  const AudioEncoderCtor = (globalThis as any).AudioEncoder;
  const VideoFrameCtor = (globalThis as any).VideoFrame;
  const AudioDataCtor = (globalThis as any).AudioData;

  if (!VideoEncoderCtor || !AudioEncoderCtor || !VideoFrameCtor || !AudioDataCtor) {
    throw new Error('WebCodecs tidak tersedia.');
  }

  const fps = 30;
  const videoTimescale = 90000;
  const ticksPerFrame = videoTimescale / fps; // 3000 (exact integer)

  const resolutionAttempts: Array<{ width: number; height: number; bitrate: number; codecs: string[] }> = [
    {
      width: 1080,
      height: 1920,
      bitrate: 2_400_000,
      codecs: [
        'avc1.42E028',
        'avc1.420028',
        'avc1.4d0028',
        'avc1.640028',
        'avc1.42E02A',
        'avc1.4d002a',
        'avc1.64002a',
      ],
    },
    {
      width: 720,
      height: 1280,
      bitrate: 1_600_000,
      codecs: ['avc1.42E01F', 'avc1.42001F', 'avc1.4d001f', 'avc1.64001f'],
    },
  ];

  let selectedVideoConfig: any = null;
  let width = 1080;
  let height = 1920;

  for (const res of resolutionAttempts) {
    for (const codec of res.codecs) {
      try {
        const cfg = {
          codec,
          width: res.width,
          height: res.height,
          bitrate: res.bitrate,
          framerate: fps,
          latencyMode: 'realtime',
          avc: { format: 'avc' },
        };
        const support = await VideoEncoderCtor.isConfigSupported(cfg);
        if (support?.supported) {
          selectedVideoConfig = cfg;
          width = res.width;
          height = res.height;
          break;
        }
      } catch {
        // try next profile
      }
    }
    if (selectedVideoConfig) break;
  }

  if (!selectedVideoConfig) {
    throw new Error('Encoder H.264 WebCodecs tidak didukung.');
  }

  const outSampleRate = 44100;
  const outChannels = 2;
  const audioConfig = {
    codec: 'mp4a.40.2',
    sampleRate: outSampleRate,
    numberOfChannels: outChannels,
    bitrate: 192_000,
  };
  const audioSupport = await AudioEncoderCtor.isConfigSupported(audioConfig);
  if (!audioSupport?.supported) {
    throw new Error('Encoder AAC WebCodecs tidak didukung.');
  }

  const { left, right, totalOutFrames, durationSeconds } = await decodeBlobToStereo44100(audioBlob);

  const frameCanvas = document.createElement('canvas');
  drawConceptFrameOnCanvas(frameCanvas, conceptTitle, productName, scriptNumber, width, height, isCreatorMode);

  const videoSamples: Mp4VideoSample[] = [];
  const audioSamples: Mp4AudioSample[] = [];
  let videoDecoderConfig: Uint8Array | undefined;
  let audioDecoderConfig: Uint8Array | undefined;
  let extractedSps: Uint8Array | undefined;
  let extractedPps: Uint8Array | undefined;
  let encodeError: any = null;

  const videoEncoder = new VideoEncoderCtor({
    output: (chunk: any, meta: any) => {
      if (meta?.decoderConfig?.description && !videoDecoderConfig) {
        const desc = meta.decoderConfig.description;
        videoDecoderConfig = new Uint8Array(
          desc instanceof ArrayBuffer ? desc : desc.buffer.slice(desc.byteOffset, desc.byteOffset + desc.byteLength)
        );
      }
      const raw = new Uint8Array(chunk.byteLength);
      chunk.copyTo(raw);

      let sampleData = raw;
      if (
        raw.length >= 4 &&
        raw[0] === 0 &&
        raw[1] === 0 &&
        (raw[2] === 1 || (raw[2] === 0 && raw[3] === 1))
      ) {
        const conv = convertAnnexBToAvccSample(raw);
        sampleData = conv.avccSample;
        if (conv.sps && !extractedSps) extractedSps = conv.sps;
        if (conv.pps && !extractedPps) extractedPps = conv.pps;
      }

      videoSamples.push({
        data: sampleData,
        duration: ticksPerFrame,
        isKeyFrame: chunk.type === 'key',
      });
    },
    error: (err: any) => {
      encodeError = err;
    },
  });

  const audioEncoder = new AudioEncoderCtor({
    output: (chunk: any, meta: any) => {
      if (meta?.decoderConfig?.description && !audioDecoderConfig) {
        const desc = meta.decoderConfig.description;
        audioDecoderConfig = new Uint8Array(
          desc instanceof ArrayBuffer ? desc : desc.buffer.slice(desc.byteOffset, desc.byteOffset + desc.byteLength)
        );
      }
      const raw = new Uint8Array(chunk.byteLength);
      chunk.copyTo(raw);
      audioSamples.push({
        data: raw,
        duration: 1024,
      });
    },
    error: (err: any) => {
      encodeError = err;
    },
  });

  try {
    videoEncoder.configure(selectedVideoConfig);
    audioEncoder.configure(audioConfig);

    // Encode all video frames across exact audio duration (faster-than-real-time)
    const totalVideoFrames = Math.max(2, Math.ceil(durationSeconds * fps));
    const frameUs = Math.round(1_000_000 / fps);
    for (let i = 0; i < totalVideoFrames; i++) {
      if (encodeError) throw encodeError;
      const timestampUs = Math.round((i * 1_000_000) / fps);
      const frame = new VideoFrameCtor(frameCanvas, {
        timestamp: timestampUs,
        duration: frameUs,
      });
      videoEncoder.encode(frame, { keyFrame: i % fps === 0 });
      frame.close();
      if (i % 60 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    // Encode all AAC frames across exact audio duration
    const aacChunkSize = 1024;
    for (let cursor = 0; cursor < totalOutFrames; cursor += aacChunkSize) {
      if (encodeError) throw encodeError;
      const count = Math.min(aacChunkSize, totalOutFrames - cursor);
      const planar = new Float32Array(count * 2);
      planar.set(left.subarray(cursor, cursor + count), 0);
      planar.set(right.subarray(cursor, cursor + count), count);

      const audioData = new AudioDataCtor({
        format: 'f32-planar',
        sampleRate: outSampleRate,
        numberOfFrames: count,
        numberOfChannels: outChannels,
        timestamp: Math.round((cursor * 1_000_000) / outSampleRate),
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();
    }

    await Promise.all([videoEncoder.flush(), audioEncoder.flush()]);
    if (encodeError) throw encodeError;

    if (!videoDecoderConfig && extractedSps && extractedPps) {
      videoDecoderConfig = buildAvcDecoderConfigRecord(extractedSps, extractedPps);
    }
    if (!videoDecoderConfig || videoSamples.length === 0 || audioSamples.length === 0) {
      throw new Error('Hasil encoding WebCodecs tidak lengkap.');
    }

    // Align last sample durations accurately to audio length
    const precedingAudioTicks = (audioSamples.length - 1) * 1024;
    const lastAudioTicks = totalOutFrames - precedingAudioTicks;
    if (lastAudioTicks >= 256 && lastAudioTicks <= 1024) {
      audioSamples[audioSamples.length - 1].duration = lastAudioTicks;
    }

    const totalAudioSampleTicks = audioSamples.reduce((sum, s) => sum + s.duration, 0);
    const alignedSeconds = Math.max(durationSeconds, totalAudioSampleTicks / outSampleRate);
    const targetVideoTicks = Math.max(ticksPerFrame, Math.round(alignedSeconds * videoTimescale));
    const precedingVideoTicks = (videoSamples.length - 1) * ticksPerFrame;
    const lastVideoTicks = targetVideoTicks - precedingVideoTicks;
    if (lastVideoTicks >= 300 && lastVideoTicks <= ticksPerFrame * 2) {
      videoSamples[videoSamples.length - 1].duration = lastVideoTicks;
    }

    const mp4Bytes = muxMp4({
      width,
      height,
      videoTimescale,
      videoDecoderConfig,
      videoSamples,
      audioSampleRate: outSampleRate,
      audioChannels: outChannels,
      audioDecoderConfig,
      audioSamples,
    });

    const outBuffer = new ArrayBuffer(mp4Bytes.byteLength);
    new Uint8Array(outBuffer).set(mp4Bytes);
    const blob = new Blob([outBuffer], { type: 'video/mp4' });
    if (blob.size < 1000) {
      throw new Error('File video MP4 hasil WebCodecs kosong.');
    }
    return { blob, ext: 'mp4' };
  } finally {
    try { videoEncoder.close(); } catch {}
    try { audioEncoder.close(); } catch {}
  }
}

/**
 * Fallback terakhir jika Native Bridge, Server ffmpeg, dan WebCodecs tidak tersedia.
 * Menggunakan requestFrame() eksplisit & pixel toggle agar encoder tidak menghentikan frame statis sebelum audio selesai.
 */
async function renderVideoClientFallback(
  audioBlob: Blob,
  conceptTitle: string,
  productName?: string,
  scriptNumber?: number,
  isCreatorMode = false
): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
  const frameCanvas = document.createElement('canvas');
  drawConceptFrameOnCanvas(frameCanvas, conceptTitle, productName, scriptNumber, 1080, 1920, isCreatorMode);

  const canvas = document.createElement('canvas');
  canvas.width = frameCanvas.width;
  canvas.height = frameCanvas.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(frameCanvas, 0, 0);
  }

  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx || typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
    throw new Error('Perangkat ini belum mendukung pembuatan file video.');
  }

  const audioCtx = new AudioCtx();
  try {
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
    }
    const arrayBuf = await audioBlob.arrayBuffer();
    const rawBuffer = await audioCtx.decodeAudioData(arrayBuf.slice(0));

    const tailPadSamples = Math.ceil(0.1 * rawBuffer.sampleRate);
    const paddedBuffer = audioCtx.createBuffer(
      rawBuffer.numberOfChannels,
      rawBuffer.length + tailPadSamples,
      rawBuffer.sampleRate
    );
    for (let ch = 0; ch < rawBuffer.numberOfChannels; ch++) {
      paddedBuffer.getChannelData(ch).set(rawBuffer.getChannelData(ch));
    }

    const dest = audioCtx.createMediaStreamDestination();
    const source = audioCtx.createBufferSource();
    source.buffer = paddedBuffer;
    source.connect(dest);

    const canvasStream = canvas.captureStream(24);
    const videoTrack = canvasStream.getVideoTracks()[0] as MediaStreamTrack & {
      requestFrame?: () => void;
    };
    const combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);

    const candidates = [
      'video/mp4;codecs=avc1.42E028,mp4a.40.2',
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType = candidates.find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const recorder = mimeType
      ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 2_200_000 })
      : new MediaRecorder(combinedStream);

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const finalType = (recorder.mimeType || mimeType || 'video/webm').split(';')[0].trim();
        const resultBlob = new Blob(chunks, { type: finalType });
        if (resultBlob.size < 500) {
          reject(new Error('Gagal menghasilkan data video di perangkat.'));
          return;
        }
        resolve(resultBlob);
      };
      recorder.onerror = () => reject(new Error('Gagal merekam video fallback.'));
    });

    let intervalId: number | undefined;
    let stopDelayTimer: number | undefined;
    let safetyTimer: number | undefined;
    let endDelayTimer: number | undefined;

    let tick = 0;
    intervalId = window.setInterval(() => {
      tick++;
      if (ctx) {
        ctx.fillStyle = tick % 2 === 0 ? '#070709' : '#08080A';
        ctx.fillRect(0, 0, 2, 2);
      }
      try {
        videoTrack?.requestFrame?.();
      } catch {}
    }, 42);

    let stopped = false;
    const cleanupTracks = () => {
      combinedStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      canvasStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      dest.stream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
    };

    const stopRecordingSafely = () => {
      if (stopped) return;
      stopped = true;
      if (intervalId !== undefined) window.clearInterval(intervalId);
      if (safetyTimer !== undefined) window.clearTimeout(safetyTimer);
      try {
        if (recorder.state === 'recording' && typeof recorder.requestData === 'function') {
          recorder.requestData();
        }
      } catch {}
      stopDelayTimer = window.setTimeout(() => {
        if (recorder.state !== 'inactive') {
          try { recorder.stop(); } catch {}
        }
        cleanupTracks();
      }, 250);
    };

    const startedAtMs = performance.now();
    const minWallDurationMs = Math.ceil(rawBuffer.duration * 1000) + 150;
    safetyTimer = window.setTimeout(
      stopRecordingSafely,
      Math.ceil(paddedBuffer.duration * 1000) + 4000
    );

    recorder.start(250);
    source.start(0);

    source.onended = () => {
      if (safetyTimer !== undefined) window.clearTimeout(safetyTimer);
      const elapsed = performance.now() - startedAtMs;
      const remaining = Math.max(0, minWallDurationMs - elapsed);
      endDelayTimer = window.setTimeout(stopRecordingSafely, remaining);
    };

    try {
      const blob = await donePromise;
      const isMp4 = (blob.type || '').includes('mp4');
      return { blob, ext: isMp4 ? 'mp4' : 'webm' };
    } finally {
      if (intervalId !== undefined) window.clearInterval(intervalId);
      if (safetyTimer !== undefined) window.clearTimeout(safetyTimer);
      if (endDelayTimer !== undefined) window.clearTimeout(endDelayTimer);
      if (stopDelayTimer !== undefined) window.clearTimeout(stopDelayTimer);
      cleanupTracks();
    }
  } finally {
    audioCtx.close().catch(() => {});
  }
}

async function renderAndSaveViaNativeAndroidBridge(params: {
  imageBase64: string;
  audioBase64: string;
  cacheKey: string;
  filename: string;
}): Promise<{ saved: boolean; durationMs: number; savedFilename?: string }> {
  const bridge = getNativeVideoBridge();
  if (
    !bridge ||
    typeof bridge.supportsNativeVideoRender !== 'function' ||
    !bridge.supportsNativeVideoRender() ||
    typeof bridge.beginNativeVideoRender !== 'function' ||
    typeof bridge.appendNativeVideoImageChunk !== 'function' ||
    typeof bridge.appendNativeVideoAudioChunk !== 'function' ||
    typeof bridge.finishNativeVideoRender !== 'function'
  ) {
    throw new Error('Bridge render video native tidak tersedia.');
  }

  const token = bridge.beginNativeVideoRender();
  if (!token) {
    throw new Error('Gagal memulai sesi render video native.');
  }

  const CHUNK_SIZE = 262144;
  try {
    for (let i = 0; i < params.imageBase64.length; i += CHUNK_SIZE) {
      const ok = bridge.appendNativeVideoImageChunk(
        token,
        params.imageBase64.slice(i, i + CHUNK_SIZE)
      );
      if (!ok) {
        bridge.cancelNativeVideoRender?.(token);
        throw new Error('Gagal mengirim data gambar ke renderer native.');
      }
    }

    for (let i = 0; i < params.audioBase64.length; i += CHUNK_SIZE) {
      const ok = bridge.appendNativeVideoAudioChunk(
        token,
        params.audioBase64.slice(i, i + CHUNK_SIZE)
      );
      if (!ok) {
        bridge.cancelNativeVideoRender?.(token);
        throw new Error('Gagal mengirim data audio ke renderer native.');
      }
    }
  } catch (chunkErr) {
    bridge.cancelNativeVideoRender?.(token);
    throw chunkErr;
  }

  const requestId = `vo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  return await new Promise<{ saved: boolean; durationMs: number; savedFilename?: string }>(
    (resolve, reject) => {
      let settled = false;
      let pollTimer: number | null = null;
      let timeoutTimer: number | null = null;

      const cleanup = () => {
        if (pollTimer !== null) {
          window.clearInterval(pollTimer);
          pollTimer = null;
        }
        if (timeoutTimer !== null) {
          window.clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
      };

      const handlePayload = (rawJson: string) => {
        if (settled || !rawJson) return;
        try {
          const parsed = JSON.parse(rawJson);
          settled = true;
          cleanup();
          if (parsed.success) {
            resolve({
              saved: Boolean(parsed.savedToGallery ?? true),
              durationMs: Number(parsed.durationMs || 0),
              savedFilename:
                typeof parsed.savedFilename === 'string' && parsed.savedFilename.trim()
                  ? parsed.savedFilename.trim()
                  : undefined,
            });
          } else {
            reject(new Error(parsed.error || 'Gagal merender video MP4 di perangkat Android.'));
          }
        } catch {
          // ignore malformed partial poll
        }
      };

      const prevHandler = (window as any).__onAndroidNativeVideoRenderResult;
      (window as any).__onAndroidNativeVideoRenderResult = (cbReqId: string, payload: string) => {
        if (typeof prevHandler === 'function') {
          try {
            prevHandler(cbReqId, payload);
          } catch {}
        }
        if (cbReqId === requestId) {
          handlePayload(payload);
        }
      };

      pollTimer = window.setInterval(() => {
        try {
          const polled = bridge.pollNativeVideoRenderStatus?.(requestId);
          if (polled) {
            handlePayload(polled);
          }
        } catch {}
      }, 150);

      timeoutTimer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Waktu render video di perangkat habis.'));
      }, 120_000);

      bridge.finishNativeVideoRender!(token, requestId, params.cacheKey, params.filename);
    }
  );
}

function stripBase64DataUrlPrefix(b64: string): string {
  const idx = b64.indexOf(',');
  return idx >= 0 && b64.startsWith('data:') ? b64.slice(idx + 1).trim() : b64.trim();
}

async function throwServerHttpError(response: Response): Promise<never> {
  const errJson = await response.json().catch(() => null);
  const err: any = new Error(errJson?.error || `HTTP ${response.status}`);
  err.status = response.status;
  err.isAuthRequired = Boolean(errJson?.isAuthRequired);
  err.isLicenseError = Boolean(errJson?.isLicenseError);
  err.licenseStatus = errJson?.licenseStatus;
  throw err;
}

async function parseVideoResponseBlob(response: Response): Promise<{ blob: Blob; ext: 'mp4' }> {
  if (!response.ok) {
    await throwServerHttpError(response);
  }
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('video/')) {
    throw new Error('Respons server bukan file video.');
  }
  const rawBlob = await response.blob();
  const mp4Blob = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: 'video/mp4' });
  if (!mp4Blob || mp4Blob.size < 1000) {
    throw new Error('File video yang dihasilkan kosong.');
  }
  const headBytes = new Uint8Array(await mp4Blob.slice(0, 128).arrayBuffer());
  const sig = inspectMediaSignature(headBytes, 'mp4');
  if (!sig.ok) {
    throw new Error(sig.message || 'Respons video tidak valid.');
  }
  return { blob: mp4Blob, ext: 'mp4' };
}

async function renderViaServerFfmpegChunked(
  cleanImageBase64: string,
  cleanAudioBase64: string
): Promise<{ blob: Blob; ext: 'mp4' }> {
  const initRes = await fetchApiWithFallback('/api/voice-over/render-video/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: cleanImageBase64 }),
  });
  if (!initRes.ok) {
    await throwServerHttpError(initRes);
  }
  const initJson = (await initRes.json().catch(() => null)) as { uploadId?: string } | null;
  const uploadId = initJson?.uploadId;
  if (!uploadId) {
    throw new Error('Server gagal memulai sesi upload render video.');
  }

  // 440.000 char base64 (~330 KB biner) per chunk: selalu aman di bawah limit proxy 1 MB maupun Express
  const CHUNK_CHARS = 440_000;
  try {
    for (let offset = 0; offset < cleanAudioBase64.length; offset += CHUNK_CHARS) {
      const chunkBase64 = cleanAudioBase64.slice(offset, offset + CHUNK_CHARS);
      const chunkRes = await fetchApiWithFallback('/api/voice-over/render-video/chunk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId, chunkBase64 }),
      });
      if (!chunkRes.ok) {
        await throwServerHttpError(chunkRes);
      }
    }

    const finishRes = await fetchApiWithFallback('/api/voice-over/render-video/finish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId }),
    });
    return await parseVideoResponseBlob(finishRes);
  } catch (err) {
    fetchApiWithFallback('/api/voice-over/render-video/abort', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId }),
    }).catch(() => {});
    throw err;
  }
}

async function renderViaServerFfmpeg(imageBase64: string, audioBase64: string): Promise<{ blob: Blob; ext: 'mp4' }> {
  const cleanImage = stripBase64DataUrlPrefix(imageBase64);
  const cleanAudio = stripBase64DataUrlPrefix(audioBase64);

  // Gunakan upload bertahap otomatis jika payload > ~650 KB agar tidak pernah terkena HTTP 413 dari reverse proxy
  if (cleanImage.length + cleanAudio.length > 650_000) {
    return await renderViaServerFfmpegChunked(cleanImage, cleanAudio);
  }

  const response = await fetchApiWithFallback('/api/voice-over/render-video', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      imageBase64: cleanImage,
      audioBase64: cleanAudio,
    }),
  });

  if (response.status === 413) {
    return await renderViaServerFfmpegChunked(cleanImage, cleanAudio);
  }

  return await parseVideoResponseBlob(response);
}

/**
 * Mengonversi audio Voice Over (.wav) + visual frame 9:16 menjadi video MP4 utuh
 * berdurasi identik dengan durasi Voice Over tanpa pemotongan/pemadatan.
 */
export async function generateConceptVideoBlob(params: {
  audioBlob: Blob;
  conceptTitle: string;
  productName?: string;
  scriptNumber?: number;
  isCreatorMode?: boolean;
}): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
  const isCreatorMode = Boolean(params.isCreatorMode);
  const imageBase64 = renderConceptFramePngBase64(
    params.conceptTitle,
    params.productName,
    params.scriptNumber,
    isCreatorMode
  );
  const audioBase64 = await blobToBase64(params.audioBlob);

  // 1. Jika di Web atau menggunakan backend custom, coba server ffmpeg terlebih dahulu (cepat & presisi)
  if (!isMobileApp() || hasCustomBackendUrl()) {
    try {
      return await renderViaServerFfmpeg(imageBase64, audioBase64);
    } catch (serverErr: any) {
      if (serverErr?.isAuthRequired || serverErr?.isLicenseError) {
        throw serverErr;
      }
      // Semua error teknis server (termasuk HTTP 413, 404, 5xx, network, atau proxy timeout)
      // langsung fallback ke WebCodecs lokal / MediaRecorder agar download tetap berhasil tanpa HTTP 413!
      console.warn('[voiceOverVideo] Server render gagal, beralih ke renderer perangkat lokal:', serverErr?.message || serverErr);
    }
  } else {
    // Di APK mobile tanpa custom backend: prioritaskan WebCodecs lokal dulu karena instan offline dan tidak bergantung jaringan.
  }

  // 2. Render langsung di client dengan WebCodecs + faststart MP4 muxer (lebih cepat dari real-time, durasi exact)
  try {
    return await renderVideoWithWebCodecsMp4(
      params.audioBlob,
      params.conceptTitle,
      params.productName,
      params.scriptNumber,
      isCreatorMode
    );
  } catch {
    // 3. Coba server backend jika di APK mobile dan WebCodecs tidak tersedia
    if (isMobileApp() && !hasCustomBackendUrl()) {
      try {
        return await renderViaServerFfmpeg(imageBase64, audioBase64);
      } catch {
        // fall through to hardened MediaRecorder
      }
    }
  }

  // 4. Fallback terakhir MediaRecorder dengan requestFrame() eksplisit
  return await renderVideoClientFallback(
    params.audioBlob,
    params.conceptTitle,
    params.productName,
    params.scriptNumber,
    isCreatorMode
  );
}

/**
 * Orkestrasi render + simpan video MP4 yang mendukung render native hardware MediaCodec di Android APK
 * (cepat, offline, langsung tersimpan ke Galeri Movies/Gagaswara dengan durasi penuh sesuai WAV)
 * serta fallback WebCodecs / Server ffmpeg / browser download.
 */
export async function renderAndSaveConceptVideo(params: {
  audioBlob: Blob;
  conceptTitle: string;
  productName?: string;
  scriptNumber?: number;
  filenameBase: string;
  nativeCacheKey?: string;
  isCreatorMode?: boolean;
}): Promise<{
  saved: boolean;
  ext: 'mp4' | 'webm';
  filename: string;
  nativeRendered?: boolean;
  video?: { blob: Blob; ext: 'mp4' | 'webm' };
}> {
  const isCreatorMode = Boolean(params.isCreatorMode);
  const bridge = getNativeVideoBridge();
  const canUseNativeRender =
    isMobileApp() &&
    Boolean(bridge?.supportsNativeVideoRender?.());

  if (canUseNativeRender && bridge) {
    const cacheKey = params.nativeCacheKey || `${params.filenameBase}-${params.audioBlob.size}`;
    const targetName = resolveUniqueDownloadFilename(params.filenameBase, 'mp4');

    if (bridge.saveCachedNativeVideo?.(cacheKey, targetName)) {
      return { saved: true, ext: 'mp4', filename: targetName, nativeRendered: true };
    }

    try {
      const imageBase64 = renderConceptFramePngBase64(
        params.conceptTitle,
        params.productName,
        params.scriptNumber,
        isCreatorMode
      );
      const audioBase64 = await blobToBase64(params.audioBlob);

      const res = await renderAndSaveViaNativeAndroidBridge({
        imageBase64,
        audioBase64,
        cacheKey,
        filename: targetName,
      });
      if (res.saved) {
        return {
          saved: true,
          ext: 'mp4',
          filename: res.savedFilename || targetName,
          nativeRendered: true,
        };
      }
    } catch (nativeErr) {
      console.warn('[voiceOverVideo] Native Android MediaCodec render failed, falling back:', nativeErr);
    }
  }

  const video = await generateConceptVideoBlob({
    audioBlob: params.audioBlob,
    conceptTitle: params.conceptTitle,
    productName: params.productName,
    scriptNumber: params.scriptNumber,
    isCreatorMode,
  });
  const uniqueFilename = resolveUniqueDownloadFilename(params.filenameBase, video.ext);
  const saved = await triggerFileDownload(video.blob, uniqueFilename);
  return {
    saved,
    ext: video.ext,
    filename: uniqueFilename,
    nativeRendered: false,
    video,
  };
}

export async function triggerFileDownload(blob: Blob, filename: string): Promise<boolean> {
  return await saveBlobWithNativeOrBrowser(blob, filename);
}
