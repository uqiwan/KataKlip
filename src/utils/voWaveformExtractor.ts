/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { getCachedBlobByUrl } from '../services/clipcutLocalDb';

const waveformCache = new Map<string, number[]>();
const MAX_WAVEFORM_CACHE = 40;

function rememberWaveform(key: string, peaks: number[]): void {
  if (waveformCache.size >= MAX_WAVEFORM_CACHE && !waveformCache.has(key)) {
    const oldest = waveformCache.keys().next().value;
    if (oldest) waveformCache.delete(oldest);
  }
  waveformCache.delete(key);
  waveformCache.set(key, peaks);
}

function downsampleChannelData(channel: Float32Array, barCount: number): number[] {
  const count = Math.max(16, Math.min(240, barCount));
  const step = Math.max(1, Math.floor(channel.length / count));
  const raw = new Array<number>(count).fill(0);
  let maxAmp = 0;

  for (let i = 0; i < count; i++) {
    const start = i * step;
    const end = Math.min(channel.length, start + step);
    let sumSq = 0;
    let peak = 0;
    let n = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs(channel[j]);
      if (v > peak) peak = v;
      sumSq += v * v;
      n++;
    }
    const rms = n > 0 ? Math.sqrt(sumSq / n) : 0;
    const combined = rms * 0.65 + peak * 0.35;
    raw[i] = combined;
    if (combined > maxAmp) maxAmp = combined;
  }

  const norm = maxAmp > 0.002 ? maxAmp : 1;
  return raw.map((val) => {
    const ratio = val / norm;
    // Clamp into 0.14..1.0 so silent pauses still read cleanly on dark track
    return Number(Math.max(0.14, Math.min(1, 0.14 + ratio * 0.86)).toFixed(3));
  });
}

async function decodeAudioPeaksFromUrl(url: string, barCount: number, signal?: AbortSignal): Promise<number[]> {
  if (signal?.aborted) return [];

  const cachedBlob = url.startsWith('blob:') ? getCachedBlobByUrl(url) : null;
  let buffer: ArrayBuffer;
  if (cachedBlob) {
    buffer = await cachedBlob.arrayBuffer();
  } else {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    buffer = await res.arrayBuffer();
  }
  if (signal?.aborted || buffer.byteLength === 0) return [];

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtx) return [];

  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(buffer.slice(0));
    const channel = decoded.getChannelData(0);
    return downsampleChannelData(channel, barCount);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function useVoWaveform(audioUrl: string | null, barCount = 120): number[] {
  const normalizedUrl = audioUrl || '';
  const cacheKey = `${normalizedUrl}::${barCount}`;

  const [peaks, setPeaks] = useState<number[]>(() => {
    if (!normalizedUrl) return [];
    return waveformCache.get(cacheKey) || [];
  });

  useEffect(() => {
    if (!normalizedUrl) {
      setPeaks([]);
      return;
    }

    const cached = waveformCache.get(cacheKey);
    if (cached && cached.length > 0) {
      setPeaks(cached);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    void decodeAudioPeaksFromUrl(normalizedUrl, barCount, controller.signal)
      .then((computed) => {
        if (cancelled || !computed.length) return;
        rememberWaveform(cacheKey, computed);
        setPeaks(computed);
      })
      .catch(() => {
        if (!cancelled) {
          setPeaks([]);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [barCount, cacheKey, normalizedUrl]);

  return peaks;
}
