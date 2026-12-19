/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SavedProductPhoto } from '../types';

export interface OptimizedImageResult {
  name: string;
  mimeType: string;
  base64Data: string;
  size: number;
  previewUrl: string;
}

export type ProductPhotoCompressionInput =
  | File
  | {
      name: string;
      mimeType: string;
      base64Data: string;
      size?: number;
    };

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = (e) => {
      const res = String(e.target?.result || '');
      if (!res) reject(new Error('Data gambar kosong.'));
      else resolve(res);
    };
    reader.readAsDataURL(file);
  });
}

function estimateBase64Bytes(base64: string): number {
  const clean = base64.trim();
  if (!clean) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/**
 * Compresses a product image to lightweight WebP (max 1024px on longest edge, targeting ~80-150 KB)
 * for permanent Master Product Library storage across IndexedDB and Cloud Sync.
 */
export async function optimizeProductLibraryPhotoWebP(
  input: ProductPhotoCompressionInput,
  maxDimension = 1024,
  initialQuality = 0.78
): Promise<SavedProductPhoto> {
  const isRawBase64Input = (
    val: ProductPhotoCompressionInput
  ): val is { name: string; mimeType: string; base64Data: string; size?: number } =>
    typeof val === 'object' && val !== null && 'base64Data' in val;

  const isBufferObj = isRawBase64Input(input);
  const rawName = input.name || 'produk.webp';
  const rawMime = (isBufferObj ? input.mimeType : input.type) || 'image/jpeg';
  const photoId = `pimg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const dataUrl = isBufferObj
    ? `data:${rawMime};base64,${input.base64Data}`
    : await readFileAsDataUrl(input);

  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    const b64 = dataUrl.split(',')[1] || '';
    return {
      id: photoId,
      name: rawName.replace(/\.[^/.]+$/, '') + '.webp',
      mimeType: rawMime.includes('webp') ? 'image/webp' : 'image/jpeg',
      base64Data: b64,
      size: estimateBase64Bytes(b64),
      width: maxDimension,
      height: maxDimension,
    };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => {
      const b64 = dataUrl.split(',')[1] || '';
      resolve({
        id: photoId,
        name: rawName,
        mimeType: rawMime.includes('webp') ? 'image/webp' : 'image/jpeg',
        base64Data: b64,
        size: estimateBase64Bytes(b64),
        width: 0,
        height: 0,
      });
    };

    img.onload = () => {
      try {
        const encodeAt = (edgeLimit: number, q: number) => {
          let { width, height } = img;
          if (width > edgeLimit || height > edgeLimit) {
            if (width > height) {
              height = Math.max(1, Math.round((height * edgeLimit) / width));
              width = edgeLimit;
            } else {
              width = Math.max(1, Math.round((width * edgeLimit) / height));
              height = edgeLimit;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            canvas.width = 0;
            canvas.height = 0;
            return null;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          let targetMime: 'image/webp' | 'image/jpeg' = 'image/webp';
          let encoded = canvas.toDataURL('image/webp', q);
          if (!encoded.startsWith('data:image/webp')) {
            targetMime = 'image/jpeg';
            encoded = canvas.toDataURL('image/jpeg', q);
          }
          const b64 = encoded.split(',')[1] || '';
          const bytes = estimateBase64Bytes(b64);
          const outW = canvas.width;
          const outH = canvas.height;
          canvas.width = 0;
          canvas.height = 0;
          return { b64, bytes, mime: targetMime, width: outW, height: outH };
        };

        let result = encodeAt(maxDimension, initialQuality);
        const TARGET_MAX_BYTES = 155 * 1024;
        if (result && result.bytes > TARGET_MAX_BYTES) {
          const pass2 = encodeAt(maxDimension, 0.66);
          if (pass2 && pass2.bytes < result.bytes) result = pass2;
        }
        if (result && result.bytes > TARGET_MAX_BYTES) {
          const pass3 = encodeAt(Math.min(840, maxDimension), 0.56);
          if (pass3 && pass3.bytes < result.bytes) result = pass3;
        }

        img.src = '';
        if (!result) {
          const b64 = dataUrl.split(',')[1] || '';
          resolve({
            id: photoId,
            name: rawName,
            mimeType: 'image/jpeg',
            base64Data: b64,
            size: estimateBase64Bytes(b64),
            width: 0,
            height: 0,
          });
          return;
        }

        const ext = result.mime === 'image/webp' ? '.webp' : '.jpg';
        resolve({
          id: photoId,
          name: rawName.replace(/\.[^/.]+$/, '') + ext,
          mimeType: result.mime,
          base64Data: result.b64,
          size: result.bytes,
          width: result.width,
          height: result.height,
        });
      } catch {
        img.src = '';
        const b64 = dataUrl.split(',')[1] || '';
        resolve({
          id: photoId,
          name: rawName,
          mimeType: 'image/jpeg',
          base64Data: b64,
          size: estimateBase64Bytes(b64),
          width: 0,
          height: 0,
        });
      }
    };

    img.src = dataUrl;
  });
}

/**
 * Optimizes an uploaded image file on the client-side:
 * - Resizes high-resolution camera photos (e.g., 4000x3000px) to max 1280px on the longest edge.
 * - Compresses to JPEG with 0.82 quality.
 * - Reduces payload size from 4-8 MB down to ~120-250 KB (95% bandwidth and memory reduction).
 * - Preserves fine details, text on packaging, labels, and product specifications for Gemini vision.
 */
export async function optimizeImageForAi(
  file: File,
  maxDimension = 1280,
  quality = 0.82
): Promise<OptimizedImageResult> {
  return new Promise((resolve, reject) => {
    // If not an image, reject
    if (!file.type.startsWith('image/')) {
      reject(new Error(`Tipe file ${file.type} bukan gambar yang didukung.`));
      return;
    }

    const reader = new FileReader();

    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));

    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (!dataUrl) {
        reject(new Error('Data gambar kosong.'));
        return;
      }

      // If file is already small (< 200 KB) and likely a web image, we can still use it directly
      if (file.size <= 200 * 1024 && !file.type.includes('heic')) {
        const base64Data = dataUrl.split(',')[1] || '';
        resolve({
          name: file.name,
          mimeType: file.type,
          base64Data,
          size: file.size,
          previewUrl: dataUrl,
        });
        return;
      }

      const img = new Image();
      img.onerror = () => {
        // Fallback to original data if Image decoding fails
        const base64Data = dataUrl.split(',')[1] || '';
        resolve({
          name: file.name,
          mimeType: file.type,
          base64Data,
          size: file.size,
          previewUrl: dataUrl,
        });
      };

      img.onload = () => {
        try {
          let { width, height } = img;

          // Calculate downscaled dimensions
          if (width > maxDimension || height > maxDimension) {
            if (width > height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext('2d', { alpha: false });
          if (!ctx) {
            const base64Data = dataUrl.split(',')[1] || '';
            resolve({
              name: file.name,
              mimeType: file.type,
              base64Data,
              size: file.size,
              previewUrl: dataUrl,
            });
            return;
          }

          // Fill white background in case of transparent PNG being converted to JPEG
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          const targetMime = 'image/jpeg';
          const compressedDataUrl = canvas.toDataURL(targetMime, quality);
          const base64Data = compressedDataUrl.split(',')[1] || '';
          const approxBytes = Math.ceil((base64Data.length * 3) / 4);

          // Release memory immediately for mobile WebView performance
          canvas.width = 0;
          canvas.height = 0;
          img.src = '';

          resolve({
            name: file.name.replace(/\.[^/.]+$/, '') + '.jpg',
            mimeType: targetMime,
            base64Data,
            size: approxBytes,
            previewUrl: compressedDataUrl,
          });
        } catch {
          // In case canvas fails, fallback gracefully
          img.src = '';
          const base64Data = dataUrl.split(',')[1] || '';
          resolve({
            name: file.name,
            mimeType: file.type,
            base64Data,
            size: file.size,
            previewUrl: dataUrl,
          });
        }
      };

      img.src = dataUrl;
    };

    reader.readAsDataURL(file);
  });
}
