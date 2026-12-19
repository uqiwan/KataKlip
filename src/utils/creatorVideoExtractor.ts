/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ExtractedVideoPayload {
  durationSeconds?: number;
  dimensions?: string;
  frames: Array<{ timestampSec: number; base64Data: string; mimeType: string }>;
  videoBase64?: string;
  videoMimeType?: string;
}

const MAX_INLINE_VIDEO_BYTES = 12 * 1024 * 1024; // 12 MB safe limit for JSON inline transport

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Gagal membaca file "${file.name}".`));
    reader.onload = () => {
      const result = reader.result as string;
      if (!result) {
        reject(new Error(`Data file "${file.name}" kosong.`));
        return;
      }
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

function seekVideoFrame(
  video: HTMLVideoElement,
  targetTime: number,
  timeoutMs = 3500
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finish);
      video.removeEventListener('error', finish);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    video.addEventListener('seeked', finish, { once: true });
    video.addEventListener('error', finish, { once: true });
    try {
      video.currentTime = Math.max(0, targetTime);
    } catch {
      finish();
    }
  });
}

/**
 * Extracts video duration, dimensions, up to 6 keyframe JPEGs, and optionally
 * full inline video base64 when <= 12 MB so Gemini can analyze both visuals and audio.
 */
export async function extractVideoMetadataAndFrames(
  file: File,
  maxFrames = 6
): Promise<ExtractedVideoPayload> {
  const inlineVideoPromise =
    file.size <= MAX_INLINE_VIDEO_BYTES
      ? readFileAsBase64(file).catch(() => undefined)
      : Promise.resolve(undefined);

  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timeout membaca metadata video.')), 8000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Format video tidak dapat didekode oleh browser ini.'));
      };
      video.src = objectUrl;
    });

    const durationSeconds =
      Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined;
    const dimensions =
      video.videoWidth > 0 && video.videoHeight > 0
        ? `${video.videoWidth}x${video.videoHeight}`
        : undefined;

    const frames: Array<{ timestampSec: number; base64Data: string; mimeType: string }> = [];

    if (video.videoWidth > 0 && video.videoHeight > 0) {
      const maxEdge = 720;
      let width = video.videoWidth;
      let height = video.videoHeight;
      if (width > maxEdge || height > maxEdge) {
        if (width > height) {
          height = Math.round((height * maxEdge) / width);
          width = maxEdge;
        } else {
          width = Math.round((width * maxEdge) / height);
          height = maxEdge;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        const totalDur = durationSeconds && durationSeconds > 1 ? durationSeconds : 5;
        const count = Math.min(maxFrames, Math.max(1, totalDur < 3 ? 2 : maxFrames));
        const timestamps: number[] = [];
        for (let i = 0; i < count; i++) {
          const ratio = count === 1 ? 0.2 : 0.05 + (i / (count - 1)) * 0.85;
          timestamps.push(Number((totalDur * ratio).toFixed(2)));
        }

        for (const ts of timestamps) {
          await seekVideoFrame(video, ts);
          try {
            ctx.drawImage(video, 0, 0, width, height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
            const base64Data = dataUrl.split(',')[1] || '';
            if (base64Data) {
              frames.push({
                timestampSec: ts,
                base64Data,
                mimeType: 'image/jpeg',
              });
            }
          } catch {
            // Skip frame if canvas capture fails
          }
        }
      }
      canvas.width = 0;
      canvas.height = 0;
    }

    const videoBase64 = await inlineVideoPromise;

    return {
      durationSeconds,
      dimensions,
      frames,
      videoBase64,
      videoMimeType: videoBase64 ? file.type || 'video/mp4' : undefined,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
