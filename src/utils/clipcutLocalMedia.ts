/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AffiliateStoryPillar, BestMomentSegment } from '../types/clipcut';
import { parseWavPcmInfo } from './mp4Muxer';
import {
  analyzeNativeAudioProsody,
  analyzeNativeVideoSubEvents,
} from './androidBackground';

export async function computeBlobSha256(blob: Blob): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      let bytesToHash: Uint8Array<ArrayBuffer>;
      if (blob.size <= 2 * 1024 * 1024) {
        bytesToHash = new Uint8Array(await blob.arrayBuffer());
      } else {
        const sliceLen = 256 * 1024;
        const head = new Uint8Array(await blob.slice(0, sliceLen).arrayBuffer());
        const midStart = Math.max(0, Math.floor(blob.size / 2) - 64 * 1024);
        const mid = new Uint8Array(await blob.slice(midStart, midStart + 128 * 1024).arrayBuffer());
        const tailStart = Math.max(0, blob.size - sliceLen);
        const tail = new Uint8Array(await blob.slice(tailStart, blob.size).arrayBuffer());
        const metaBytes = new TextEncoder().encode(
          `${blob.size}:${(blob as File).lastModified ?? 0}:${(blob as File).name ?? ''}`
        );
        const combined = new Uint8Array(metaBytes.length + head.length + mid.length + tail.length);
        combined.set(metaBytes, 0);
        combined.set(head, metaBytes.length);
        combined.set(mid, metaBytes.length + head.length);
        combined.set(tail, metaBytes.length + head.length + mid.length);
        bytesToHash = combined;
      }
      const digest = await crypto.subtle.digest('SHA-256', bytesToHash);
      const bytes = new Uint8Array(digest);
      return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fallback below
  }
  // Lightweight deterministic fallback fingerprint
  const head = new Uint8Array(await blob.slice(0, 2048).arrayBuffer());
  let h = 2166136261 ^ blob.size;
  for (let i = 0; i < head.length; i++) {
    h ^= head[i];
    h = Math.imul(h, 16777619);
  }
  return `local_${blob.size}_${(h >>> 0).toString(16)}`;
}

export async function probeAudioDuration(blob: Blob): Promise<number> {
  // Fast path for WAV PCM
  try {
    const headBytes = new Uint8Array(await blob.slice(0, 64 * 1024).arrayBuffer());
    const wav = parseWavPcmInfo(headBytes);
    if (wav && Number.isFinite(wav.durationSeconds) && wav.durationSeconds > 0) {
      // If data chunk spans beyond 64KB, calculate from full size - dataOffset
      const bytesPerSample = Math.max(1, Math.floor(wav.bitsPerSample / 8));
      const blockAlign = Math.max(1, wav.channels * bytesPerSample);
      const fullDataLen = Math.max(wav.dataLength, blob.size - wav.dataOffset);
      const dur = fullDataLen / blockAlign / wav.sampleRate;
      if (Number.isFinite(dur) && dur > 0) {
        return Number(dur.toFixed(3));
      }
    }
  } catch {
    // continue to HTMLAudioElement fallback
  }

  // HTMLAudioElement metadata probe
  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const url = URL.createObjectURL(blob);
    try {
      const duration = await new Promise<number>((resolve) => {
        const audio = document.createElement('audio');
        audio.preload = 'metadata';
        let settled = false;
        const finish = (dur: number) => {
          if (settled) return;
          settled = true;
          audio.removeAttribute('src');
          audio.load();
          resolve(dur);
        };
        const timer = window.setTimeout(() => finish(0), 6000);
        audio.onloadedmetadata = () => {
          window.clearTimeout(timer);
          const d = Number(audio.duration);
          finish(Number.isFinite(d) && d > 0 && d < 36000 ? d : 0);
        };
        audio.onerror = () => {
          window.clearTimeout(timer);
          finish(0);
        };
        audio.src = url;
      });
      if (duration > 0) {
        return Number(duration.toFixed(3));
      }
    } finally {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
  }

  // Web Audio API decode fallback
  if (typeof window !== 'undefined') {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const arr = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        if (decoded?.duration > 0) {
          return Number(decoded.duration.toFixed(3));
        }
      } catch {
        // ignore
      } finally {
        ctx.close().catch(() => {});
      }
    }
  }

  return 0;
}

export function computeCanvasDHashHex(sourceCanvas: HTMLCanvasElement): string {
  try {
    const w = 9;
    const h = 8;
    const tiny = document.createElement('canvas');
    tiny.width = w;
    tiny.height = h;
    const tctx = tiny.getContext('2d');
    if (!tctx) return '';
    tctx.drawImage(sourceCanvas, 0, 0, w, h);
    const data = tctx.getImageData(0, 0, w, h).data;
    const gray: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      gray.push(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
    }
    let hex = '';
    for (let y = 0; y < h; y++) {
      let rowByte = 0;
      for (let x = 0; x < 8; x++) {
        const left = gray[y * w + x] ?? 0;
        const right = gray[y * w + x + 1] ?? 0;
        if (left > right) rowByte |= 1 << (7 - x);
      }
      hex += rowByte.toString(16).padStart(2, '0');
    }
    tiny.width = 0;
    tiny.height = 0;
    return hex;
  } catch {
    return '';
  }
}

export async function probeVideoFile(
  blob: Blob,
  captureThumb = true
): Promise<{
  duration: number;
  width: number;
  height: number;
  thumbBlob: Blob | null;
  visualDhash?: string;
}> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return { duration: 4, width: 1080, height: 1920, thumbBlob: null };
  }

  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      let settled = false;

      const finish = (res: {
        duration: number;
        width: number;
        height: number;
        thumbBlob: Blob | null;
        visualDhash?: string;
      }) => {
        if (settled) return;
        settled = true;
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {
          // ignore
        }
        resolve(res);
      };

      const timeoutId = window.setTimeout(() => {
        const d = Number(video.duration);
        finish({
          duration: Number.isFinite(d) && d > 0 ? Number(d.toFixed(3)) : 4,
          width: video.videoWidth || 1080,
          height: video.videoHeight || 1920,
          thumbBlob: null,
        });
      }, 9000);

      video.onerror = () => {
        window.clearTimeout(timeoutId);
        finish({ duration: 4, width: 1080, height: 1920, thumbBlob: null });
      };

      video.onloadedmetadata = () => {
        const rawDur = Number(video.duration);
        const dur = Number.isFinite(rawDur) && rawDur > 0 && rawDur < 36000 ? rawDur : 4;
        const vw = video.videoWidth || 1080;
        const vh = video.videoHeight || 1920;

        if (!captureThumb) {
          window.clearTimeout(timeoutId);
          finish({ duration: Number(dur.toFixed(3)), width: vw, height: vh, thumbBlob: null });
          return;
        }

        const seekTarget = Math.min(Math.max(0.08, dur * 0.15), Math.max(0.1, dur - 0.1));
        video.onseeked = () => {
          window.clearTimeout(timeoutId);
          try {
            const targetW = 360;
            const targetH = 640;
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              finish({ duration: Number(dur.toFixed(3)), width: vw, height: vh, thumbBlob: null });
              return;
            }
            ctx.fillStyle = '#090D16';
            ctx.fillRect(0, 0, targetW, targetH);
            const scale = Math.max(targetW / vw, targetH / vh);
            const dw = vw * scale;
            const dh = vh * scale;
            const dx = (targetW - dw) / 2;
            const dy = (targetH - dh) / 2;
            ctx.drawImage(video, dx, dy, dw, dh);
            const visualDhash = computeCanvasDHashHex(canvas);
            canvas.toBlob(
              (tb) => {
                finish({
                  duration: Number(dur.toFixed(3)),
                  width: vw,
                  height: vh,
                  thumbBlob: tb,
                  visualDhash: visualDhash || undefined,
                });
              },
              'image/jpeg',
              0.78
            );
          } catch {
            finish({ duration: Number(dur.toFixed(3)), width: vw, height: vh, thumbBlob: null });
          }
        };

        try {
          video.currentTime = seekTarget;
        } catch {
          window.clearTimeout(timeoutId);
          finish({ duration: Number(dur.toFixed(3)), width: vw, height: vh, thumbBlob: null });
        }
      };

      video.src = url;
    });
  } finally {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
}

export async function extractVideoFrameAtTime(blob: Blob, timeSec: number): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return null;
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<Blob | null>((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      let settled = false;
      const done = (b: Blob | null) => {
        if (settled) return;
        settled = true;
        try {
          video.removeAttribute('src');
          video.load();
        } catch {}
        resolve(b);
      };
      const timer = window.setTimeout(() => done(null), 5000);
      video.onerror = () => {
        window.clearTimeout(timer);
        done(null);
      };
      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 4;
        const clamped = Math.max(0.02, Math.min(dur - 0.05, timeSec));
        video.onseeked = () => {
          window.clearTimeout(timer);
          try {
            const vw = video.videoWidth || 720;
            const vh = video.videoHeight || 1280;
            const canvas = document.createElement('canvas');
            canvas.width = 360;
            canvas.height = 640;
            const ctx = canvas.getContext('2d');
            if (!ctx) return done(null);
            const scale = Math.max(360 / vw, 640 / vh);
            const dw = vw * scale;
            const dh = vh * scale;
            ctx.drawImage(video, (360 - dw) / 2, (640 - dh) / 2, dw, dh);
            canvas.toBlob((tb) => done(tb), 'image/jpeg', 0.78);
          } catch {
            done(null);
          }
        };
        try {
          video.currentTime = clamped;
        } catch {
          window.clearTimeout(timer);
          done(null);
        }
      };
      video.src = url;
    });
  } finally {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }
}

export async function extractVideoFrameBase64List(
  blob: Blob,
  durationHint?: number | null,
  fractions: number[] = [0.2, 0.65]
): Promise<string[]> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return [];
  const dur = Math.max(0.6, Number(durationHint) || 4);
  const results: string[] = [];
  for (const frac of fractions) {
    const t = Math.max(0.08, Math.min(dur - 0.08, dur * frac));
    const frameBlob = await extractVideoFrameAtTime(blob, t);
    if (!frameBlob) continue;
    try {
      const b64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const s = String(reader.result || '');
          resolve(s.includes(',') ? s.split(',')[1] : s);
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(frameBlob);
      });
      if (b64) results.push(b64);
    } catch {
      // ignore failed frame conversion
    }
  }
  return results;
}

export interface AdaptiveContactSheetResult {
  imageBase64: string;
  tileMappingText: string;
  samples: Array<{ index: number; row: number; col: number; tSec: number; frac: number }>;
}

/**
 * Extracts a single compact, chronologically timestamped JPEG contact sheet (up to 12 tiles)
 * so Local Gemini Vision sees full temporal evolution (setup walks, empty moments, actions, payoff)
 * just like Server Mode's generateTimestampedStoryboardSheet.
 */
export async function extractAdaptiveTimestampedContactSheet(
  blob: Blob,
  durationHint?: number | null,
  maxTiles = 9
): Promise<AdaptiveContactSheetResult | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return null;
  const durHint = Math.max(0.6, Number(durationHint) || 4);
  const url = URL.createObjectURL(blob);

  try {
    return await new Promise<AdaptiveContactSheetResult | null>((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      let settled = false;
      const done = (res: AdaptiveContactSheetResult | null) => {
        if (settled) return;
        settled = true;
        try {
          video.removeAttribute('src');
          video.load();
        } catch {}
        resolve(res);
      };
      const timer = window.setTimeout(() => done(null), 9000);
      video.onerror = () => {
        window.clearTimeout(timer);
        done(null);
      };

      video.onloadedmetadata = async () => {
        const realDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durHint;
        const targetCount = Math.max(
          4,
          Math.min(maxTiles, realDur >= 14 ? maxTiles : realDur >= 7 ? 9 : realDur >= 3 ? 6 : 4)
        );
        const cols = targetCount <= 4 ? 2 : 3;
        const rows = Math.ceil(targetCount / cols);
        const tileW = 280;
        const tileH = 380;
        const sheet = document.createElement('canvas');
        sheet.width = cols * tileW;
        sheet.height = rows * tileH;
        const ctx = sheet.getContext('2d');
        if (!ctx) {
          window.clearTimeout(timer);
          done(null);
          return;
        }
        ctx.fillStyle = '#090D16';
        ctx.fillRect(0, 0, sheet.width, sheet.height);

        const seekAt = (t: number) =>
          new Promise<boolean>((resSeek) => {
            let sDone = false;
            const tmo = window.setTimeout(() => {
              if (!sDone) {
                sDone = true;
                resSeek(false);
              }
            }, 1300);
            video.onseeked = () => {
              if (!sDone) {
                sDone = true;
                window.clearTimeout(tmo);
                resSeek(true);
              }
            };
            try {
              video.currentTime = Math.max(0.02, Math.min(Math.max(0.04, realDur - 0.04), t));
            } catch {
              window.clearTimeout(tmo);
              resSeek(false);
            }
          });

        const samples: AdaptiveContactSheetResult['samples'] = [];
        for (let idx = 0; idx < targetCount; idx++) {
          const frac = targetCount === 1 ? 0.5 : 0.05 + (idx / (targetCount - 1)) * 0.9;
          const tSec = Number(Math.max(0.03, Math.min(Math.max(0.05, realDur - 0.05), realDur * frac)).toFixed(2));
          if (!(await seekAt(tSec))) continue;
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const dx = col * tileW;
          const dy = row * tileH;

          const vw = video.videoWidth || 720;
          const vh = video.videoHeight || 1280;
          const scale = Math.max(tileW / vw, tileH / vh);
          const dw = vw * scale;
          const dh = vh * scale;
          ctx.save();
          ctx.beginPath();
          ctx.rect(dx, dy, tileW, tileH);
          ctx.clip();
          ctx.drawImage(video, dx + (tileW - dw) / 2, dy + (tileH - dh) / 2, dw, dh);
          ctx.restore();

          // Crisp timestamp pill at top-left of tile
          ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
          ctx.fillRect(dx + 6, dy + 6, 108, 28);
          ctx.fillStyle = '#FACC15';
          ctx.font = 'bold 16px sans-serif';
          ctx.fillText(`#${idx + 1} [${tSec.toFixed(1)}s]`, dx + 12, dy + 25);

          samples.push({
            index: idx + 1,
            row: row + 1,
            col: col + 1,
            tSec,
            frac: Number(frac.toFixed(3)),
          });
        }

        if (samples.length === 0) {
          sheet.width = 0;
          sheet.height = 0;
          window.clearTimeout(timer);
          done(null);
          return;
        }

        try {
          const dataUrl = sheet.toDataURL('image/jpeg', 0.8);
          const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          const tileMappingText = samples
            .map((s) => `Tile #${s.index} (baris ${s.row}, kol ${s.col}) = ${s.tSec.toFixed(2)}s (${Math.round(s.frac * 100)}%)`)
            .join(' | ');
          sheet.width = 0;
          sheet.height = 0;
          window.clearTimeout(timer);
          done(b64 ? { imageBase64: b64, tileMappingText, samples } : null);
        } catch {
          sheet.width = 0;
          sheet.height = 0;
          window.clearTimeout(timer);
          done(null);
        }
      };

      video.src = url;
    });
  } finally {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }
}

export interface AudioSpeechAnalysis {
  duration: number;
  speechStart: number;
  speechEnd: number;
  intervals: Array<{ start: number; end: number }>;
  silences?: Array<{ start: number; end: number; strength?: number }>;
  energyProfile?: Array<{ t: number; rms: number; zcr?: number }>;
  prosody200ms?: Array<{ t: number; rms: number; zcr: number }>;
}

export function computeLocalWindowProsody(
  analysis: AudioSpeechAnalysis | null | undefined,
  startSec: number,
  endSec: number,
  opts?: { wordCount?: number }
): { energyScore: number; dramaticPauseAfter: boolean } | null {
  if (!analysis || !analysis.energyProfile || analysis.energyProfile.length === 0) {
    return null;
  }
  const allRms = analysis.energyProfile.map((p) => p.rms);
  const avgGlobal = allRms.reduce((a, b) => a + b, 0) / Math.max(1, allRms.length);
  const inWin = analysis.energyProfile.filter((p) => p.t >= startSec && p.t <= endSec);
  const avgWin = inWin.length
    ? inWin.reduce((a, b) => a + b.rms, 0) / inWin.length
    : avgGlobal;
  const zcrVals = inWin.map((p) => p.zcr).filter((z): z is number => typeof z === 'number');
  const avgZcr = zcrVals.length ? zcrVals.reduce((a, b) => a + b, 0) / zcrVals.length : 0.16;

  const curve200 = analysis.prosody200ms?.filter((c) => c.t >= startSec && c.t <= endSec) || [];
  const dynamicBurst =
    curve200.length >= 2 && avgGlobal > 0
      ? Math.min(1.2, ((Math.max(...curve200.map((c) => c.rms)) - Math.min(...curve200.map((c) => c.rms))) / avgGlobal) * 0.45)
      : 0;
  const dur = Math.max(0.2, endSec - startSec);
  const localWps = opts?.wordCount && opts.wordCount > 0 ? opts.wordCount / dur : 2.6;
  const wpsShift = (localWps - 2.6) * 0.85;

  const ratio = avgGlobal > 0 ? avgWin / avgGlobal : 1;
  const energyScore = Math.max(
    3,
    Math.min(10, Math.round(5.4 + (ratio - 1) * 4.2 + (avgZcr - 0.16) * 4.0 + wpsShift + dynamicBurst))
  );
  const dramaticPauseAfter = Boolean(
    analysis.silences?.some(
      (s) => s.end - s.start >= 0.24 && s.start >= endSec - 0.14 && s.start <= endSec + 0.16
    )
  );
  return { energyScore, dramaticPauseAfter };
}

export async function extractMultiSegmentVideoInsights(
  blob: Blob,
  durationHint?: number | null,
  fractions?: number[]
): Promise<
  Array<{
    start_frac: number;
    end_frac: number;
    apex_start_frac?: number;
    apex_end_frac?: number;
    event_label: string;
    shot_type: string;
    polarity: 'problem' | 'process' | 'payoff' | 'neutral';
    motion_score: number;
    sharpness_score: number;
    avg_luma?: number;
    warmth_score?: number;
    luma_histogram?: number[];
    motion_curve?: Array<{ t: number; motion: number }>;
    is_black?: boolean;
    is_blurry?: boolean;
    is_frozen?: boolean;
    freeze_ratio?: number;
    macro_detail_quality?: number;
    affiliate_pillar?: AffiliateStoryPillar;
    scene_peak?: boolean;
    usable?: boolean;
    dhash?: string;
    visible_text_ocr?: string[];
    is_packaging_hero?: boolean;
    is_scroll_stopper?: boolean;
    scroll_stop_reason?: string;
    brand_visibility_score?: number;
    brand_focus_box?: { x: number; y: number; w: number; h: number } | null;
    visual_tags?: string[];
  }>
> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return [];
  const nativeVideo = await analyzeNativeVideoSubEvents(blob).catch(() => null);
  if (nativeVideo && Array.isArray(nativeVideo.subEvents) && nativeVideo.subEvents.length > 0) {
    return nativeVideo.subEvents.map((ev) => {
      const sharp = Number(ev.sharpness_score ?? 0.5);
      const motion = Number(ev.motion_score || 0);
      const realLuma =
        typeof ev.avg_luma === 'number' && Number.isFinite(ev.avg_luma)
          ? Math.max(0, Math.min(1, ev.avg_luma))
          : typeof nativeVideo.avg_luma === 'number' && Number.isFinite(nativeVideo.avg_luma)
            ? Math.max(0, Math.min(1, nativeVideo.avg_luma))
            : 0.48;
      const realWarmth =
        typeof ev.warmth_score === 'number' && Number.isFinite(ev.warmth_score)
          ? ev.warmth_score
          : typeof nativeVideo.warmth_score === 'number' && Number.isFinite(nativeVideo.warmth_score)
            ? nativeVideo.warmth_score
            : undefined;
      const macroQ = Number(Math.min(1, sharp * 1.15).toFixed(2));
      const isBlack = realLuma < 0.08 || realLuma > 0.95;
      const isBlurry = sharp < 0.16;
      const isFrozen = motion <= 0.015 && sharp < 0.24 && macroQ < 0.35;
      return {
        ...ev,
        sharpness_score: sharp,
        avg_luma: Number(realLuma.toFixed(3)),
        ...(realWarmth !== undefined ? { warmth_score: Number(realWarmth.toFixed(3)) } : {}),
        ...(Array.isArray(ev.luma_histogram) ? { luma_histogram: ev.luma_histogram } : {}),
        ...(Array.isArray(nativeVideo.motion_curve) ? { motion_curve: nativeVideo.motion_curve } : {}),
        is_black: isBlack,
        is_blurry: isBlurry,
        is_frozen: isFrozen,
        freeze_ratio: motion <= 0.015 ? 0.9 : 0,
        macro_detail_quality: macroQ,
        scene_peak: motion >= 0.5,
        usable: !isBlack && !isBlurry && !isFrozen,
      };
    });
  }
  const dur = Math.max(0.4, Number(durationHint) || 3);
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      let settled = false;
      const done = (
        res: Array<{
          start_frac: number;
          end_frac: number;
          apex_start_frac?: number;
          apex_end_frac?: number;
          event_label: string;
          shot_type: string;
          polarity: 'problem' | 'process' | 'payoff' | 'neutral';
          motion_score: number;
          sharpness_score: number;
          avg_luma?: number;
          warmth_score?: number;
          luma_histogram?: number[];
          center_sharpness?: number;
          edge_density?: number;
          motion_curve?: Array<{ t: number; motion: number }>;
          is_black?: boolean;
          is_blurry?: boolean;
          is_frozen?: boolean;
          freeze_ratio?: number;
          macro_detail_quality?: number;
          affiliate_pillar?: AffiliateStoryPillar;
          scene_peak?: boolean;
          usable?: boolean;
          dhash?: string;
          is_scroll_stopper?: boolean;
          scroll_stop_reason?: string;
        }>
      ) => {
        if (settled) return;
        settled = true;
        try {
          video.removeAttribute('src');
          video.load();
        } catch {}
        resolve(res);
      };
      const timer = window.setTimeout(() => done([]), 9000);
      video.onerror = () => {
        window.clearTimeout(timer);
        done([]);
      };

      const captureFrameMetrics = (
        w = 160,
        h = 284
      ): {
        gray: Float32Array;
        sharpness: number;
        centerSharpness: number;
        outerSharpness: number;
        laplacianSharpness: number;
        edgeDensity: number;
        clippedFrac: number;
        avgLuma: number;
        warmthScore: number;
        lumaHistogram: number[];
        dhash: string;
      } | null => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.drawImage(video, 0, 0, w, h);
          const data = ctx.getImageData(0, 0, w, h).data;
          const gray = new Float32Array(w * h);
          const histBins = new Array<number>(16).fill(0);
          let lumaSum = 0;
          let rSum = 0;
          let bSum = 0;
          let clippedPx = 0;
          for (let i = 0, p = 0; i < data.length; i += 4, p++) {
            const r = data[i];
            const b = data[i + 2];
            const g = (r * 0.299 + data[i + 1] * 0.587 + b * 0.114) / 255;
            gray[p] = g;
            lumaSum += g;
            rSum += r;
            bSum += b;
            histBins[Math.min(15, Math.max(0, Math.floor(g * 16)))]++;
            if (g < 12 / 255 || g > 245 / 255) clippedPx++;
          }
          const pxCount = Math.max(1, gray.length);
          const warmthScore = Math.max(-0.45, Math.min(0.45, ((rSum - bSum) / pxCount) / 255));
          const lumaHistogram = histBins.map((c) => Number((c / pxCount).toFixed(4)));
          let edgeSum = 0;
          let edgeCnt = 0;
          let edgePx = 0;
          let centerSum = 0;
          let centerCnt = 0;
          let outerSum = 0;
          let outerCnt = 0;
          let sumLap = 0;
          let sumLapSq = 0;
          let sumCenterLap = 0;
          let lapCnt = 0;
          const cx0 = Math.floor(w * 0.2);
          const cx1 = Math.ceil(w * 0.8);
          const cy0 = Math.floor(h * 0.2);
          const cy1 = Math.ceil(h * 0.8);
          for (let y = 1; y < h - 1; y++) {
            const inCy = y >= cy0 && y <= cy1;
            const rowOff = y * w;
            for (let x = 1; x < w - 1; x++) {
              const idx = rowOff + x;
              const c = gray[idx];
              const g = Math.abs(c - gray[idx + 1]) + Math.abs(c - gray[idx + w]);
              edgeSum += g;
              edgeCnt += 2;
              if (g >= 10 / 255) edgePx++;
              const lap = Math.abs(
                4 * c - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w]
              );
              sumLap += lap;
              sumLapSq += lap * lap;
              lapCnt++;
              if (inCy && x >= cx0 && x <= cx1) {
                centerSum += g;
                centerCnt += 2;
                sumCenterLap += lap;
              } else {
                outerSum += g;
                outerCnt += 2;
              }
            }
          }
          const gradSharp = Math.min(1, (edgeSum / Math.max(1, edgeCnt)) * 5.6);
          const lapMean = lapCnt > 0 ? sumLap / lapCnt : 0;
          const lapVar = lapCnt > 0 ? Math.max(0, sumLapSq / lapCnt - lapMean * lapMean) : 0;
          const laplacianSharpness = Math.min(1, Math.sqrt(lapVar) * 10.2);
          const sharpness = Math.min(1, gradSharp * 0.55 + laplacianSharpness * 0.45);
          const centerGrad = centerCnt > 0 ? Math.min(1, (centerSum / centerCnt) * 5.6) : gradSharp;
          const centerLap = centerCnt > 0 ? Math.min(1, (sumCenterLap / (centerCnt * 0.5)) * 11.5) : laplacianSharpness;
          const centerSharpness = Math.min(1, centerGrad * 0.55 + centerLap * 0.45);
          const outerSharpness = Math.min(1, (outerSum / Math.max(1, outerCnt)) * 5.6);
          const edgeDensity = Math.min(1, (edgePx / Math.max(1, gray.length)) * 2.8);
          const dhash = computeCanvasDHashHex(canvas);
          canvas.width = 0;
          canvas.height = 0;
          return {
            gray,
            sharpness,
            centerSharpness,
            outerSharpness,
            laplacianSharpness,
            edgeDensity,
            clippedFrac: clippedPx / pxCount,
            avgLuma: lumaSum / pxCount,
            warmthScore,
            lumaHistogram,
            dhash,
          };
        } catch {
          return null;
        }
      };

      video.onloadedmetadata = async () => {
        const realDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : dur;
        const seekAt = (t: number) =>
          new Promise<boolean>((resSeek) => {
            let sDone = false;
            const tmo = window.setTimeout(() => {
              if (!sDone) {
                sDone = true;
                resSeek(false);
              }
            }, 1800);
            video.onseeked = () => {
              if (!sDone) {
                sDone = true;
                window.clearTimeout(tmo);
                resSeek(true);
              }
            };
            try {
              video.currentTime = Math.max(0.01, Math.min(Math.max(0.02, realDur - 0.03), t));
            } catch {
              window.clearTimeout(tmo);
              resSeek(false);
            }
          });

        const results: Array<{
          start_frac: number;
          end_frac: number;
          apex_start_frac?: number;
          apex_end_frac?: number;
          event_label: string;
          shot_type: string;
          polarity: 'problem' | 'process' | 'payoff' | 'neutral';
          motion_score: number;
          sharpness_score: number;
          avg_luma?: number;
          warmth_score?: number;
          luma_histogram?: number[];
          center_sharpness?: number;
          edge_density?: number;
          motion_curve?: Array<{ t: number; motion: number }>;
          is_black?: boolean;
          is_blurry?: boolean;
          is_frozen?: boolean;
          freeze_ratio?: number;
          macro_detail_quality?: number;
          affiliate_pillar?: AffiliateStoryPillar;
          scene_peak?: boolean;
          usable?: boolean;
          dhash?: string;
          is_scroll_stopper?: boolean;
          scroll_stop_reason?: string;
        }> = [];
        // Keep short clips (< 3.2s) lightly sampled without artificial micro-chopping.
        // G19: footage panjang disampel tiap ~4 dtk (maks 48) agar
        // segmen plastik kosong 156-160/178-182/191-199,83 pada
        // detail 199,83 dtk punya event piksel sendiri; 7 sampel
        // lama membuat satu event ~28 dtk menelan ekor kosong.
        const jumlahSampelPanjang = Math.min(
          48,
          Math.max(7, Math.ceil(realDur / 4))
        );
        const resolvedFracs =
          Array.isArray(fractions) && fractions.length > 0
            ? fractions
            : realDur >= 16
              ? Array.from(
                  { length: jumlahSampelPanjang },
                  (_, i) => (i + 0.5) / jumlahSampelPanjang
                )
              : realDur >= 8
                ? [0.1, 0.28, 0.46, 0.64, 0.84]
                : realDur <= 3.2
                  ? [0.22, 0.72]
                  : [0.15, 0.5, 0.82];
        const normFracs = resolvedFracs.slice().sort((a, b) => a - b);
        const rawSamples: Array<{
          idx: number;
          frac: number;
          mA: NonNullable<ReturnType<typeof captureFrameMetrics>>;
          motionScore: number;
          freezeRatio: number;
        }> = [];

        for (let idx = 0; idx < normFracs.length; idx++) {
          const frac = normFracs[idx];
          const tA = Math.max(0.02, Math.min(Math.max(0.04, realDur - 0.1), realDur * frac));
          const tB = Math.min(Math.max(0.05, realDur - 0.02), tA + Math.min(0.28, realDur * 0.2));
          if (!(await seekAt(tA))) continue;
          const mA = captureFrameMetrics(160, 284);
          if (!mA) continue;
          let motionScore = 0.25;
          let freezeRatio = 0;
          if (tB > tA + 0.03 && (await seekAt(tB))) {
            const mB = captureFrameMetrics(160, 284);
            if (mB && mA.gray.length === mB.gray.length) {
              let diff = 0;
              let staticPx = 0;
              for (let p = 0; p < mA.gray.length; p++) {
                const pd = Math.abs(mA.gray[p] - mB.gray[p]);
                diff += pd;
                if (pd < 0.015) staticPx++;
              }
              motionScore = Math.min(1, (diff / mA.gray.length) * 6.5);
              freezeRatio = Number((staticPx / Math.max(1, mA.gray.length)).toFixed(3));
            }
          }
          rawSamples.push({ idx, frac, mA, motionScore, freezeRatio });
        }

        // Per-video P90 relative sharpness calibration
        const sortedSharpAll = rawSamples.map((s) => s.mA.sharpness).sort((a, b) => a - b);
        const p90Sharp =
          sortedSharpAll.length >= 2
            ? sortedSharpAll[Math.min(sortedSharpAll.length - 1, Math.floor(sortedSharpAll.length * 0.9))]
            : 0.4;

        let prevMotion = -1;
        let prevLuma = -1;

        for (let sIdx = 0; sIdx < rawSamples.length; sIdx++) {
          const { frac, mA, motionScore, freezeRatio } = rawSamples[sIdx];
          const relSharp = p90Sharp > 0.14 ? Math.min(1, mA.sharpness / Math.max(0.22, p90Sharp)) : mA.sharpness;
          const calSharpness = Math.min(1, mA.sharpness * 0.65 + relSharp * 0.35);

          const startFrac = sIdx === 0 ? 0 : Number(((rawSamples[sIdx - 1].frac + frac) * 0.5).toFixed(2));
          const endFrac =
            sIdx === rawSamples.length - 1 ? 1 : Number(((frac + rawSamples[sIdx + 1].frac) * 0.5).toFixed(2));
          const apexStartFrac = Number(Math.max(startFrac, Math.min(endFrac - 0.05, frac - 0.06)).toFixed(2));
          const apexEndFrac = Number(Math.min(endFrac, Math.max(apexStartFrac + 0.08, frac + 0.14)).toFixed(2));

          const motionJump = prevMotion >= 0 ? Math.abs(motionScore - prevMotion) : 0;
          const lumaJump = prevLuma >= 0 ? Math.abs(mA.avgLuma - prevLuma) : 0;
          const isScrollStopper =
            (motionScore >= 0.54 && calSharpness >= 0.34) ||
            (motionJump >= 0.25 && calSharpness >= 0.38) ||
            (lumaJump >= 0.18 && motionScore >= 0.38);
          prevMotion = motionScore;
          prevLuma = mA.avgLuma;

          const looksProblem =
            (mA.avgLuma < 0.43 && motionScore >= 0.44) ||
            (isScrollStopper && sIdx === 0 && mA.avgLuma < 0.48);

          const centerFocusRatio = mA.centerSharpness / Math.max(0.06, mA.outerSharpness);
          const macroDetailQuality = Number(
            Math.max(
              0,
              Math.min(1, mA.centerSharpness * 0.5 + mA.edgeDensity * 0.28 + (centerFocusRatio > 1.15 ? 0.22 : 0.08))
            ).toFixed(2)
          );

          const shotType =
            motionScore >= 0.45 ? 'action' : calSharpness >= 0.46 || centerFocusRatio >= 1.2 ? 'close_up' : 'medium';
          const eventLabel =
            isScrollStopper && mA.avgLuma < 0.43
              ? 'Aksi / kondisi masalah cepat di kamera'
              : motionScore >= 0.48
                ? 'Gerak aksi aktif'
                : calSharpness >= 0.48
                  ? 'Detail produk / label tajam'
                  : 'Tampilan adegan stabil';
          const isBlack = mA.avgLuma < 0.08 || mA.avgLuma > 0.95 || mA.clippedFrac >= 0.52;
          const isBlurry = calSharpness < 0.16 && mA.centerSharpness < 0.18;
          const hasMacroTexture =
            mA.centerSharpness >= 0.24 || macroDetailQuality >= 0.42 || mA.edgeDensity >= 0.085;
          const isFrozen =
            !hasMacroTexture &&
            ((motionScore <= 0.015 && freezeRatio >= 0.97 && calSharpness < 0.25) ||
              (motionScore <= 0.025 && freezeRatio >= 0.95 && mA.edgeDensity < 0.09));
          // G19 penanda piksel lokal setara server: meja/plastik
          // kosong terang, fraksi gelap produk nyaris nol, tengah
          // datar. Teks merek di pojok tidak menyelamatkannya.
          const hist = mA.lumaHistogram;
          const fraksiGelap = hist.slice(0, 5).reduce((a, b) => a + b, 0);
          const fraksiTerang = hist.slice(13).reduce((a, b) => a + b, 0);
          const isEmptyBright =
            mA.avgLuma >= 0.72 &&
            fraksiGelap <= 0.08 &&
            fraksiTerang >= 0.55 &&
            mA.centerSharpness <= 0.12 &&
            mA.edgeDensity <= 0.16;
          const scenePeak =
            !isBlack &&
            !isBlurry &&
            !isFrozen &&
            (isScrollStopper || motionJump >= 0.2 || lumaJump >= 0.15 || (motionScore >= 0.42 && calSharpness >= 0.46));

          const affiliatePillar: AffiliateStoryPillar = isScrollStopper
            ? 'hook'
            : shotType === 'close_up' || macroDetailQuality >= 0.66
              ? 'penjelasan_produk'
              : sIdx === rawSamples.length - 1 && mA.avgLuma >= 0.45 && calSharpness >= 0.4 && mA.clippedFrac < 0.18
                ? 'penutup'
                : 'solusi_produk';

          results.push({
            start_frac: startFrac,
            end_frac: endFrac,
            apex_start_frac: apexStartFrac,
            apex_end_frac: apexEndFrac,
            event_label: eventLabel,
            shot_type: shotType,
            polarity: looksProblem ? 'problem' : motionScore >= 0.42 ? 'process' : 'neutral',
            motion_score: Number(motionScore.toFixed(2)),
            sharpness_score: Number(calSharpness.toFixed(2)),
            avg_luma: Number(mA.avgLuma.toFixed(3)),
            warmth_score: Number(mA.warmthScore.toFixed(3)),
            luma_histogram: mA.lumaHistogram,
            is_black: isBlack,
            is_blurry: isBlurry,
            is_frozen: isFrozen,
            freeze_ratio: freezeRatio,
            macro_detail_quality: macroDetailQuality,
            affiliate_pillar: affiliatePillar,
            scene_peak: scenePeak,
            center_sharpness: Number(mA.centerSharpness.toFixed(3)),
            edge_density: Number(mA.edgeDensity.toFixed(3)),
            usable: !(isBlack || isBlurry || isFrozen || isEmptyBright),
            ...(isScrollStopper
              ? {
                  is_scroll_stopper: true,
                  scroll_stop_reason: looksProblem
                    ? 'Gerakan cepat & kontras pembuka'
                    : 'Lonjakan gerak aksi tajam',
                }
              : {}),
            ...(mA.dhash ? { dhash: mA.dhash } : {}),
          });
        }
        if (rawSamples.length > 0 && results.length > 0) {
          const mc = rawSamples.map((s) => ({
            t: Number(Math.max(0.02, realDur * s.frac).toFixed(2)),
            motion: Number(s.motionScore.toFixed(3)),
          }));
          (results[0] as any).motion_curve = mc;
        }
        window.clearTimeout(timer);
        done(results);
      };

      video.src = url;
    });
  } finally {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }
}

export function computeBestMomentsFromEvents(
  events: Array<{
    start_frac: number;
    end_frac: number;
    apex_start_frac?: number;
    apex_end_frac?: number;
    event_label: string;
    shot_type: string;
    motion_score: number;
    sharpness_score?: number;
    avg_luma?: number;
    is_black?: boolean;
    is_blurry?: boolean;
    is_frozen?: boolean;
    freeze_ratio?: number;
    macro_detail_quality?: number;
    affiliate_pillar?: AffiliateStoryPillar;
    scene_peak?: boolean;
    usable?: boolean;
  }>,
  durationSec?: number | null
): BestMomentSegment[] {
  const dur = Math.max(0.5, Number(durationSec) || 3);
  if (!Array.isArray(events) || events.length === 0) return [];
  return events
    .map((ev) => {
      const sharp = Math.max(0, Math.min(1, Number(ev.sharpness_score ?? 0.5)));
      const motion = Math.max(0, Math.min(1, Number(ev.motion_score ?? 0.3)));
      const luma = Math.max(0, Math.min(1, Number(ev.avg_luma ?? 0.45)));
      const hasCrispMacro = (ev.macro_detail_quality ?? 0) >= 0.4 || sharp >= 0.28;
      const isBlack = Boolean(ev.is_black) || luma < 0.08 || luma > 0.95;
      const isBlurry = Boolean(ev.is_blurry) || (sharp < 0.16 && !hasCrispMacro);
      const isFrozen =
        !hasCrispMacro &&
        (Boolean(ev.is_frozen) || ((ev.freeze_ratio ?? 0) >= 0.97 && motion <= 0.015));
      const startFrac = Math.max(0, Math.min(0.95, Number(ev.apex_start_frac ?? ev.start_frac) || 0));
      const endFrac = Math.max(startFrac + 0.05, Math.min(1, Number(ev.apex_end_frac ?? ev.end_frac) || 1));
      let rawScore = Math.round(
        sharp * 50 +
          motion * 26 +
          (ev.macro_detail_quality ?? sharp) * 12 +
          (1 - Math.abs(luma - 0.52)) * 12
      );
      if (ev.scene_peak) rawScore += 10;
      if (isBlack || isBlurry || isFrozen || ev.usable === false) rawScore = Math.min(15, rawScore);
      const recommended_mode: 'demo' | 'detail' | 'hybrid' =
        motion >= 0.42 ? 'demo' : sharp >= 0.45 || ev.shot_type === 'close_up' ? 'detail' : 'hybrid';
      return {
        start_sec: Number((startFrac * dur).toFixed(2)),
        end_sec: Number((endFrac * dur).toFixed(2)),
        start_frac: Number(startFrac.toFixed(2)),
        end_frac: Number(endFrac.toFixed(2)),
        score: Math.max(0, Math.min(100, rawScore)),
        sharpness: Number(sharp.toFixed(2)),
        motion: Number(motion.toFixed(2)),
        avg_luma: Number(luma.toFixed(3)),
        ...(isBlack ? { is_black: true } : {}),
        ...(isBlurry ? { is_blurry: true } : {}),
        ...(isFrozen ? { is_frozen: true } : {}),
        ...(ev.scene_peak ? { is_scene_peak: true } : {}),
        ...(ev.affiliate_pillar ? { affiliate_pillar: ev.affiliate_pillar } : {}),
        recommended_mode,
        label: ev.event_label || (recommended_mode === 'demo' ? 'Aksi demo tajam' : 'Detail produk jelas'),
      };
    })
    .sort((a, b) => b.score - a.score);
}

export async function analyzeAudioSpeechIntervals(blob: Blob): Promise<AudioSpeechAnalysis | null> {
  if (typeof window === 'undefined') return null;
  const nativeAudio = await analyzeNativeAudioProsody(blob).catch(() => null);
  if (nativeAudio && nativeAudio.duration > 0.1 && Array.isArray(nativeAudio.intervals) && nativeAudio.intervals.length > 0) {
    return nativeAudio;
  }
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return null;

  const ctx = new AudioCtx();
  try {
    const buf = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(buf.slice(0));
    const dur = Number(audioBuf.duration || 0);
    if (!Number.isFinite(dur) || dur <= 0.1) return null;

    const ch = audioBuf.getChannelData(0);
    const sr = audioBuf.sampleRate;
    const winSamples = Math.max(1, Math.floor(sr * 0.020)); // 20ms frames for micro-breath detection & ZCR
    const rmsFrames: number[] = [];
    const zcrFrames: number[] = [];
    let peak = 0;

    for (let i = 0; i < ch.length; i += winSamples) {
      const end = Math.min(ch.length, i + winSamples);
      let sumSq = 0;
      let crossings = 0;
      let prev = ch[i] || 0;
      for (let j = i; j < end; j++) {
        const v = ch[j];
        sumSq += v * v;
        if (j > i && ((prev >= 0 && v < 0) || (prev < 0 && v >= 0))) crossings++;
        prev = v;
      }
      const nCount = Math.max(1, end - i);
      const rms = Math.sqrt(sumSq / nCount);
      if (rms > peak) peak = rms;
      rmsFrames.push(rms);
      zcrFrames.push(crossings / nCount);
    }

    const frameSec = winSamples / sr;
    if (peak <= 0.0005 || rmsFrames.length === 0) {
      return {
        duration: Number(dur.toFixed(3)),
        speechStart: 0,
        speechEnd: Number(dur.toFixed(3)),
        intervals: [{ start: 0, end: Number(dur.toFixed(3)) }],
        silences: [],
        energyProfile: [],
        prosody200ms: [],
      };
    }

    const nonZeroRms = rmsFrames.filter((r) => r > 0.0005).sort((a, b) => a - b);
    const medianRms = nonZeroRms.length ? nonZeroRms[Math.floor(nonZeroRms.length * 0.5)] : peak * 0.25;
    const energyProfile = rmsFrames.map((r, idx) => ({
      t: Number((idx * frameSec).toFixed(3)),
      rms: Number(r.toFixed(5)),
      zcr: Number((zcrFrames[idx] || 0).toFixed(4)),
    }));
    const prosody200ms: Array<{ t: number; rms: number; zcr: number }> = [];
    for (let i = 0; i < rmsFrames.length; i += 10) {
      const sliceEnd = Math.min(rmsFrames.length, i + 10);
      let rSum = 0;
      let zSum = 0;
      for (let k = i; k < sliceEnd; k++) {
        rSum += rmsFrames[k];
        zSum += zcrFrames[k] || 0;
      }
      const len = Math.max(1, sliceEnd - i);
      prosody200ms.push({
        t: Number((((i + sliceEnd - 1) * 0.5) * frameSec).toFixed(3)),
        rms: Number((rSum / len).toFixed(5)),
        zcr: Number((zSum / len).toFixed(4)),
      });
    }

    // Detect micro-breath & silence valleys (>= 75ms below 17% median)
    const valleyThreshold = Math.max(0.003, medianRms * 0.17);
    const rawValleys: Array<{ start: number; end: number; strength: number }> = [];
    let valStart: number | null = null;
    for (let idx = 0; idx < rmsFrames.length; idx++) {
      const isQuiet = rmsFrames[idx] <= valleyThreshold;
      const t = idx * frameSec;
      if (isQuiet && valStart === null) {
        valStart = t;
      } else if (!isQuiet && valStart !== null) {
        const len = Math.min(dur, t) - valStart;
        if (len >= 0.075) {
          rawValleys.push({
            start: Number(valStart.toFixed(3)),
            end: Number(Math.min(dur, t).toFixed(3)),
            strength: Number(Math.min(1, len / 0.32).toFixed(2)),
          });
        }
        valStart = null;
      }
    }
    if (valStart !== null && dur - valStart >= 0.075) {
      rawValleys.push({
        start: Number(valStart.toFixed(3)),
        end: Number(dur.toFixed(3)),
        strength: Number(Math.min(1, (dur - valStart) / 0.32).toFixed(2)),
      });
    }

    const threshold = Math.max(0.004, peak * 0.065);
    const rawIntervals: Array<{ start: number; end: number }> = [];
    let activeStart: number | null = null;

    for (let idx = 0; idx < rmsFrames.length; idx++) {
      const active = rmsFrames[idx] >= threshold;
      const t = idx * frameSec;
      if (active && activeStart === null) {
        activeStart = t;
      } else if (!active && activeStart !== null) {
        rawIntervals.push({ start: activeStart, end: Math.min(dur, t) });
        activeStart = null;
      }
    }
    if (activeStart !== null) {
      rawIntervals.push({ start: activeStart, end: dur });
    }

    // Merge intervals separated by short pauses (< 200ms)
    const merged: Array<{ start: number; end: number }> = [];
    for (const iv of rawIntervals) {
      const prev = merged[merged.length - 1];
      if (prev && iv.start - prev.end < 0.2) {
        prev.end = iv.end;
      } else if (iv.end - iv.start >= 0.08) {
        merged.push({ ...iv });
      }
    }

    if (merged.length === 0) {
      return {
        duration: Number(dur.toFixed(3)),
        speechStart: 0,
        speechEnd: Number(dur.toFixed(3)),
        intervals: [{ start: 0, end: Number(dur.toFixed(3)) }],
        silences: rawValleys,
        energyProfile,
        prosody200ms,
      };
    }

    return {
      duration: Number(dur.toFixed(3)),
      speechStart: Number(Math.max(0, merged[0].start - 0.04).toFixed(3)),
      speechEnd: Number(Math.min(dur, merged[merged.length - 1].end + 0.05).toFixed(3)),
      intervals: merged.map((m) => ({
        start: Number(Math.max(0, m.start - 0.03).toFixed(3)),
        end: Number(Math.min(dur, m.end + 0.04).toFixed(3)),
      })),
      silences: rawValleys,
      energyProfile,
      prosody200ms,
    };
  } catch {
    return null;
  } finally {
    ctx.close().catch(() => {});
  }
}

const localBgmBeatCache = new Map<string, { beats: number[]; bpm: number | null }>();

export async function detectLocalBgmBeatsFromBlob(
  blob: Blob | null | undefined,
  cacheHint?: string
): Promise<{ beats: number[]; bpm: number | null }> {
  if (!blob || typeof window === 'undefined') {
    return { beats: [], bpm: null };
  }
  const cacheKey = `${cacheHint || blob.type || 'bgm'}:${blob.size}`;
  const cached = localBgmBeatCache.get(cacheKey);
  if (cached) return cached;

  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return { beats: [], bpm: null };

  const ctx = new AudioCtx();
  try {
    const buf = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(buf.slice(0));
    const dur = Math.min(90, Number(audioBuf.duration || 0));
    if (!Number.isFinite(dur) || dur < 0.8) {
      return { beats: [], bpm: null };
    }

    const ch = audioBuf.getChannelData(0);
    const sr = audioBuf.sampleRate;
    const maxSamples = Math.min(ch.length, Math.floor(dur * sr));
    const winSamples = Math.max(1, Math.floor(sr * 0.02)); // 20ms hop
    const energies: number[] = [];
    for (let i = 0; i < maxSamples; i += winSamples) {
      const end = Math.min(maxSamples, i + winSamples);
      let sumSq = 0;
      for (let j = i; j < end; j++) {
        const v = ch[j];
        sumSq += v * v;
      }
      energies.push(Math.sqrt(sumSq / Math.max(1, end - i)));
    }

    if (energies.length < 16) return { beats: [], bpm: null };

    const flux: number[] = [0];
    for (let i = 1; i < energies.length; i++) {
      flux.push(Math.max(0, energies[i] - energies[i - 1]));
    }

    const frameSec = winSamples / sr;
    const beats: number[] = [];
    const halfWin = 8;
    let lastBeatSec = -1;

    for (let i = 2; i < flux.length - 1; i++) {
      const lo = Math.max(0, i - halfWin);
      const hi = Math.min(flux.length - 1, i + halfWin);
      let sum = 0;
      for (let k = lo; k <= hi; k++) sum += flux[k];
      const localMean = sum / Math.max(1, hi - lo + 1);
      if (localMean <= 0.0008) continue;

      const isLocalPeak =
        flux[i] >= flux[i - 1] &&
        flux[i] >= flux[i + 1] &&
        flux[i] > localMean * 1.48;
      if (!isLocalPeak) continue;

      const t = Number((i * frameSec).toFixed(3));
      if (lastBeatSec < 0 || t - lastBeatSec >= 0.24) {
        beats.push(t);
        lastBeatSec = t;
      }
    }

    let bpm: number | null = null;
    if (beats.length >= 4) {
      const intervals: number[] = [];
      for (let i = 1; i < beats.length; i++) {
        const dt = beats[i] - beats[i - 1];
        if (dt >= 0.26 && dt <= 1.25) intervals.push(dt);
      }
      if (intervals.length >= 3) {
        intervals.sort((a, b) => a - b);
        const medianDt = intervals[Math.floor(intervals.length * 0.5)];
        let est = 60 / medianDt;
        while (est < 72) est *= 2;
        while (est > 168) est *= 0.5;
        bpm = Math.round(est);
      }
    }

    const out = { beats, bpm };
    if (localBgmBeatCache.size >= 30) {
      const firstKey = localBgmBeatCache.keys().next().value;
      if (firstKey !== undefined) localBgmBeatCache.delete(firstKey);
    }
    localBgmBeatCache.set(cacheKey, out);
    return out;
  } catch {
    return { beats: [], bpm: null };
  } finally {
    ctx.close().catch(() => {});
  }
}

export async function renderLocalPackageCoverImage(params: {
  titleHook: string;
  productName: string;
  backgroundBlob?: Blob | null;
}): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new Blob([], { type: 'image/jpeg' });
  }

  const grad = ctx.createLinearGradient(0, 0, 1080, 1920);
  grad.addColorStop(0, '#0F1E45');
  grad.addColorStop(0.55, '#172554');
  grad.addColorStop(1, '#090D16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1920);

  if (params.backgroundBlob && typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(params.backgroundBlob);
      const scale = Math.max(1080 / bmp.width, 1920 / bmp.height);
      const dw = bmp.width * scale;
      const dh = bmp.height * scale;
      ctx.globalAlpha = 0.55;
      ctx.drawImage(bmp, (1080 - dw) / 2, (1920 - dh) / 2, dw, dh);
      ctx.globalAlpha = 1;
      bmp.close();
      ctx.fillStyle = 'rgba(9, 13, 22, 0.48)';
      ctx.fillRect(0, 0, 1080, 1920);
    } catch {
      // keep gradient background
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const hook = (params.titleHook || params.productName || 'Review Produk').trim().slice(0, 90);
  ctx.font = '800 68px "Plus Jakarta Sans", system-ui, sans-serif';
  const words = hook.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > 860 && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  const boxH = lines.length * 90 + 70;
  const boxY = 880 - boxH / 2;
  ctx.fillStyle = 'rgba(250, 204, 21, 0.96)';
  ctx.beginPath();
  ctx.roundRect(80, boxY, 920, boxH, 32);
  ctx.fill();

  ctx.fillStyle = '#0F172A';
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, 540, boxY + 60 + idx * 90);
  });

  if (params.productName) {
    ctx.font = '700 38px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(params.productName.slice(0, 50), 540, boxY + boxH + 85);
  }

  return new Promise<Blob>((resolve) => {
    canvas.toBlob((b) => resolve(b || new Blob([], { type: 'image/jpeg' })), 'image/jpeg', 0.88);
  });
}
