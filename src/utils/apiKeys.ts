/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface GoogleModelOption {
  id: string;
  name: string;
  tag: string;
  desc: string;
}

/**
 * Daftar Model Keluarga Google yang didukung (Gemini, Google AI Studio)
 * dengan rekomendasi utama Gemini 3.1 Flash Lite.
 */
export const SUPPORTED_GOOGLE_MODELS: GoogleModelOption[] = [
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash Lite',
    tag: 'Bawaan Utama (Ultra Cepat ~600ms)',
    desc: 'Model Google generasi terbaru tercepat, responsif, dan optimal untuk ekstraksi brief serta skrip video affiliate.',
  },
  {
    id: 'gemini-flash-lite-latest',
    name: 'Gemini Flash Lite Latest',
    tag: 'Alternatif Ke-2 (Stabil & Ringan)',
    desc: 'Model berkecepatan tinggi dengan ketersediaan tinggi dan performa stabil tanpa antrean.',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Flash (Hydrogen)',
    tag: 'Alternatif Ke-3 (Kapasitas & Penalaran)',
    desc: 'Model Gemini 4 Flash generasi terbaru dengan penalaran mendalam dan konsistensi tinggi.',
  },
];

export const GEMINI_MODEL = 'gemini-3.1-flash-lite';

export const CANDIDATE_MODELS: string[] = [
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-4-hydrogen',
  'gemini-flash-latest',
];

export const TTS_DEFAULT_MODELS: string[] = [
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
  'gemini-2.5-flash-preview-tts',
];

export const TTS_PERSONAL_MODELS: string[] = [
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-2.5-flash-preview-tts',
];

export const AUDIO_ANALYSIS_MODELS: string[] = [
  'gemini-3.5-transcribe',
  'gemini-4-hydrogen',
  'gemini-2.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
];

export const VISION_DIRECTOR_MODELS: string[] = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
];

export const CLIPCUT_DIRECTOR_MODEL = 'gemini-4-hydrogen';
export const CLIPCUT_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
export const CLIPCUT_EMBEDDING_MODEL = 'gemini-embedding-2';

/**
 * Memetakan ID model lama/tidak valid (mis. gemini-3.8-flash) ke model aktif yang valid.
 */
export function normalizePreferredModel(model?: string | null): string {
  const trimmed = (model || '').trim();
  if (!trimmed) return GEMINI_MODEL;
  if (trimmed === 'gemini-3.8-flash' || trimmed === 'gemini-3.7-flash' || trimmed === 'gemini-3.6-flash') {
    return 'gemini-4-hydrogen';
  }
  return trimmed;
}

/**
 * Mengurutkan daftar model failover dengan mendahulukan preferredModel yang diminta.
 */
export function resolveOrderedModelList(
  preferredModel?: string | null,
  baseModels: readonly string[] = CANDIDATE_MODELS
): string[] {
  const models = [...baseModels];
  const requestedModel = normalizePreferredModel(preferredModel);
  if (requestedModel) {
    const rIdx = models.indexOf(requestedModel);
    if (rIdx > 0) {
      models.splice(rIdx, 1);
      models.unshift(requestedModel);
    } else if (rIdx === -1) {
      models.unshift(requestedModel);
    }
  }
  return models;
}

export function isGeminiQuotaError(err: any): boolean {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  return (
    err?.status === 429 ||
    Boolean(err?.isQuotaExhausted) ||
    msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

export function isGeminiInvalidKeyError(err: any): boolean {
  const msg = String(err?.message || '');
  return (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('API key not valid') ||
    msg.includes('PERMISSION_DENIED')
  );
}

export function isGeminiProxyDisabledError(err: any): boolean {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  return (
    msg.includes('PROXY_GENERATION_DISABLED') ||
    lower.includes('generatecontent is not supported') ||
    lower.includes('streamgeneratecontent is not supported')
  );
}

export function isSpeechMetadataUnsupportedError(err: any): boolean {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('speech metadata') ||
    lower.includes('speechmetadata') ||
    lower.includes('speech_metadata') ||
    (lower.includes('speech') && lower.includes('metadata') && lower.includes('not supported'))
  );
}

/**
 * Membersihkan string dari karakter tersembunyi Unicode, smart quotes,
 * zero-width space, atau karakter non-ISO-8859-1 yang sering ikut ter-copy
 * saat menyalin teks dari smartphone Android / keyboard clipboard.
 */
export function sanitizeApiKeyString(raw?: string): string {
  if (!raw) return '';
  return raw
    // Hapus zero-width spaces, BOM, directional marks, dsb
    .replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u00A0\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
    // Ganti smart quotes Android/iOS dengan quote standar atau hapus
    .replace(/[\u201C\u201D\u2018\u2019`"']/g, '')
    // Hapus simbol kurung atau label teks non-ASCII
    .replace(/[^\x20-\x7E\r\n\t]/g, '')
    .trim();
}

/**
 * Menjamin nilai header HTTP hanya berisi karakter ASCII printable murni (code point <= 127).
 * Mencegah error fatal browser: "Failed to construct 'Headers': String contains non ISO-8859-1 code point."
 */
export function safeHeaderValue(val?: string): string {
  if (!val) return '';
  return val
    .replace(/[\r\n\t]/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

/**
 * Membersihkan satu kunci Google secara presisi.
 * Kunci Google hanya tersusun dari karakter alfanumerik, titik, strip, atau underscore.
 */
export function cleanSingleKey(rawPart: string): string {
  const sanitized = sanitizeApiKeyString(rawPart);
  // Jika pengguna menyalin format dengan label (misal: "API Key: AIzaSy..."),
  // ekstrak token kuncinya yang cocok dengan pola format Google
  const match = sanitized.match(/\b(AQ[a-zA-Z0-9._-]+|AIzaSy[a-zA-Z0-9_-]+|ya29\.[a-zA-Z0-9_-]+|[a-zA-Z0-9._-]{16,})\b/);
  if (match) {
    return match[1].trim();
  }
  // Fallback: hapus semua spasi dan karakter selain [a-zA-Z0-9._-]
  return sanitized.replace(/[^a-zA-Z0-9._-]/g, '').trim();
}

/**
 * Parsing multi API Key dari string teks (pemisah baris baru, koma, titik koma, atau spasi).
 * Mendukung seluruh varian format keluarga Google saat ini maupun pembaruan masa depan:
 * - Kunci Google AI Studio terbaru: AQ... / AQ.Ab8RN6... (titik, strip, alfanumerik)
 * - Kunci standar Google Cloud: AIzaSy...
 * - Token OAuth / Bearer: ya29...
 * - Kunci kustom / format pembaruan Google masa depan
 */
export function parseApiKeys(input?: string): string[] {
  if (!input) return [];
  const cleanInput = sanitizeApiKeyString(input);
  const rawParts = cleanInput.split(/[\r\n,;|]+/);
  const keys: string[] = [];
  const seen = new Set<string>();

  for (const part of rawParts) {
    const cleaned = cleanSingleKey(part);
    if (cleaned.length >= 6 && !seen.has(cleaned)) {
      seen.add(cleaned);
      keys.push(cleaned);
    }
  }
  return keys;
}

/**
 * Membangun header HTTP x-gemini-api-key yang bersih dari multi-key string.
 */
export function buildSafeApiKeyHeader(apiKey?: string): Record<string, string> {
  if (!apiKey) return {};
  const keys = parseApiKeys(apiKey);
  if (keys.length === 0) return {};
  const cleaned = keys.map(cleanSingleKey).filter(Boolean).join(',');
  const safeVal = safeHeaderValue(cleaned);
  return safeVal ? { 'x-gemini-api-key': safeVal } : {};
}

/**
 * Mengekstrak teks output final dari array `candidates[0].content.parts` Gemini.
 * Model dengan thinking (Gemini 3/4/2.5) dapat mengirim bagian `{ thought: true, text: "..." }`
 * pada index ke-0 sebelum bagian teks JSON/jawaban sesungguhnya pada index ke-1.
 */
export function extractTextFromGeminiParts(parts: unknown): string {
  if (!Array.isArray(parts) || parts.length === 0) return '';
  const outputTexts: string[] = [];
  const fallbackTexts: string[] = [];

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    const p = part as { thought?: unknown; text?: unknown };
    if (typeof p.text !== 'string' || !p.text) continue;
    fallbackTexts.push(p.text);
    if (p.thought !== true) {
      outputTexts.push(p.text);
    }
  }

  return (outputTexts.length > 0 ? outputTexts : fallbackTexts).join('');
}

/**
 * Ekstrak teks output non-thought dari chunk SSE streaming.
 * Chunk thinking murni (thought: true) mengembalikan string kosong agar tidak mencemari JSON.
 */
export function extractNonThoughtTextFromGeminiParts(parts: unknown): string {
  if (!Array.isArray(parts) || parts.length === 0) return '';
  const outputTexts: string[] = [];

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    const p = part as { thought?: unknown; text?: unknown };
    if (typeof p.text !== 'string' || !p.text) continue;
    if (p.thought !== true) {
      outputTexts.push(p.text);
    }
  }

  return outputTexts.join('');
}
