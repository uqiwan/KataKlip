/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export function formatScriptCode(scriptNumber: number): string {
  const safeNum = Math.max(1, Math.floor(Number.isFinite(scriptNumber) ? scriptNumber : 1));
  return `Skrip_${String(safeNum).padStart(2, '0')}`;
}

/**
 * Membersihkan judul konsep agar hanya menampilkan teks penjelasan konsep video saja,
 * misalnya "Kisah penampilan profesional dengan riliza".
 */
export function cleanConceptVideoTitle(
  scriptTitle?: string,
  fallbackAngle?: string
): string {
  const stripPrefix = (val: string) =>
    val.replace(/^(?:Konsep|Skrip)[_\s#]*\d+\s*(?:[:\-]\s*|$)/i, '').trim();

  const primary = stripPrefix(scriptTitle || '');
  if (primary) {
    return primary;
  }

  const fallback = stripPrefix(fallbackAngle || '');
  if (fallback) {
    return fallback;
  }

  return 'Konsep Video';
}

/**
 * Mengambil nomor urut skrip (1, 2, ..., 30) dari parameter eksplisit atau judul skrip.
 */
export function extractConceptNumber(
  scriptTitle?: string,
  explicitNumber?: number
): number | undefined {
  if (typeof explicitNumber === 'number' && Number.isFinite(explicitNumber) && explicitNumber > 0) {
    return Math.floor(explicitNumber);
  }
  const match = (scriptTitle || '').match(/^(?:Konsep|Skrip)[_\s#]*(\d+)/i);
  if (match && match[1]) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.floor(parsed);
    }
  }
  return undefined;
}

/**
 * Menyusun teks visual frame thumbnail 9:16 video MP4:
 * - headline: "Skrip_01" (huruf sangat besar agar langsung terbaca di thumbnail galeri)
 * - explanation: penjelasan singkat konsep video di bawahnya (mis. "Kisah penampilan profesional dengan riliza")
 * - productLabel: opsional nama produk sebagai konteks tambahan di bagian bawah
 */
export function buildConceptFrameCopy(params: {
  conceptTitle?: string;
  scriptNumber?: number;
  productName?: string;
  isCreatorMode?: boolean;
}): {
  conceptNumber?: number;
  headline: string;
  explanation: string;
  productLabel: string;
  isCreatorMode?: boolean;
} {
  if (params.isCreatorMode) {
    const rawTitle = (params.conceptTitle || '').replace(/\s+/g, ' ').trim();
    const cleanedTitle = cleanConceptVideoTitle(rawTitle) || rawTitle || 'Skrip Final Konten Kreator';
    return {
      conceptNumber: undefined,
      headline: 'Skrip Final',
      explanation: rawTitle || cleanedTitle,
      productLabel: '',
      isCreatorMode: true,
    };
  }

  const conceptNumber = extractConceptNumber(params.conceptTitle, params.scriptNumber);
  const headline = conceptNumber ? formatScriptCode(conceptNumber) : 'Skrip Video';
  const explanation = cleanConceptVideoTitle(params.conceptTitle);
  const productLabel = (params.productName || '').replace(/\s+/g, ' ').trim();

  return {
    conceptNumber,
    headline,
    explanation,
    productLabel,
  };
}

function sanitizeFileSegment(val: string): string {
  return (val || '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s._-]+|[\s._-]+$/g, '')
    .trim();
}

function truncateAtWordBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const sliced = text.slice(0, maxChars);
  const lastSpace = sliced.lastIndexOf(' ');
  const candidate = lastSpace >= Math.floor(maxChars * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return candidate.replace(/[\s._-]+$/g, '').trim() || sliced.trim();
}

/**
 * Menghasilkan nama dasar file video yang mudah dibaca:
 * "<Skrip_01> - <Konsep Video>" (mis. "Skrip_01 - Solusi Meja Kost Sempit"),
 * atau "Skrip Final - <Judul Skrip>" khusus mode Konten Kreator.
 */
export function buildReadableVideoFileBaseName(options: {
  scriptNumber?: number;
  conceptTitle?: string;
  productName?: string;
  fallbackTitle?: string;
  maxConceptChars?: number;
  isCreatorMode?: boolean;
}): string {
  const maxConceptChars = options.maxConceptChars ?? 56;
  const rawConceptSource = (options.conceptTitle || options.fallbackTitle || '').trim();

  if (options.isCreatorMode) {
    const cleanTitle = truncateAtWordBoundary(
      sanitizeFileSegment(rawConceptSource) || 'Skrip Final Konten Kreator',
      maxConceptChars
    );
    return `Skrip Final - ${cleanTitle}`;
  }

  const conceptText = rawConceptSource
    ? cleanConceptVideoTitle(rawConceptSource, options.fallbackTitle)
    : sanitizeFileSegment(options.productName || '') || 'Konsep Video';

  const cleanConcept = truncateAtWordBoundary(
    sanitizeFileSegment(conceptText) || 'Konsep Video',
    maxConceptChars
  );

  const resolvedNumber = extractConceptNumber(rawConceptSource, options.scriptNumber);
  if (resolvedNumber && resolvedNumber > 0) {
    return `${formatScriptCode(resolvedNumber)} - ${cleanConcept}`;
  }

  return cleanConcept || 'Voice Over KataKlip';
}

export interface DownloadStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

const DEFAULT_DOWNLOAD_COUNTS_KEY = 'gagaswara_vo_download_counts_v1';
const globalDownloadCounts = new Map<string, number>();

function getDefaultStorage(): DownloadStorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // ignore unavailable localStorage
  }
  return null;
}

/**
 * Menjamin nama file unduhan tidak menimpa file bernama sama.
 * Unduhan pertama -> "Skrip_01 - Konsep.mp4"
 * Unduhan kedua   -> "Skrip_01 - Konsep (2).mp4"
 * Unduhan ketiga  -> "Skrip_01 - Konsep (3).mp4"
 */
export function resolveUniqueDownloadFilename(
  baseName: string,
  ext: string,
  options?: {
    storage?: DownloadStorageLike | null;
    memoryCounts?: Map<string, number>;
    storageKey?: string;
  }
): string {
  const safeBase = sanitizeFileSegment(baseName) || 'Voice Over KataKlip';
  const cleanExt = ext.replace(/^\.+/, '').replace(/[^a-zA-Z0-9]+/g, '').toLowerCase() || 'mp4';
  const key = `${safeBase.toLowerCase()}.${cleanExt}`;

  const memMap = options?.memoryCounts ?? globalDownloadCounts;
  const storageKey = options?.storageKey ?? DEFAULT_DOWNLOAD_COUNTS_KEY;
  const storage = options?.storage === undefined ? getDefaultStorage() : options.storage;

  let persistedMap: Record<string, number> = {};
  if (storage) {
    try {
      const raw = storage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          persistedMap = parsed;
        }
      }
    } catch {
      persistedMap = {};
    }
  }

  const prevMem = memMap.get(key) || 0;
  const prevStored = Number.isFinite(Number(persistedMap[key])) ? Number(persistedMap[key]) : 0;
  const nextCount = Math.max(prevMem, prevStored) + 1;

  memMap.set(key, nextCount);
  if (storage) {
    try {
      persistedMap[key] = nextCount;
      // Keep storage bounded to recent 200 keys
      const entries = Object.entries(persistedMap);
      if (entries.length > 200) {
        persistedMap = Object.fromEntries(entries.slice(entries.length - 200));
      }
      storage.setItem(storageKey, JSON.stringify(persistedMap));
    } catch {
      // ignore storage quota failures
    }
  }

  return nextCount === 1 ? `${safeBase}.${cleanExt}` : `${safeBase} (${nextCount}).${cleanExt}`;
}

