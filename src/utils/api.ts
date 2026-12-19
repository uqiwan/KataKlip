import { cleanSingleKey, safeHeaderValue, parseApiKeys, isGeminiProxyDisabledError } from './apiKeys';

// URL backend cloud utama untuk koneksi dari APK Android / perangkat mobile
const ENV_CLOUD_BACKEND =
  typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL
    ? String((import.meta as any).env.VITE_API_BASE_URL).trim().replace(/\/+$/, '')
    : '';

export const BACKEND_URL_STORAGE_KEY = 'affiliate_script_lab_backend_url';

export const DEFAULT_CLOUD_BACKEND =
  ENV_CLOUD_BACKEND || 'https://ais-pre-ncxo4c6ndr37uvqukweylo-192124858952.asia-southeast1.run.app';

export const FALLBACK_CLOUD_BACKENDS = Array.from(
  new Set(
    [
      ENV_CLOUD_BACKEND,
      'https://ais-pre-ncxo4c6ndr37uvqukweylo-192124858952.asia-southeast1.run.app',
      'https://ais-dev-ncxo4c6ndr37uvqukweylo-192124858952.asia-southeast1.run.app',
    ].filter(Boolean)
  )
);

export type AiActionErrorCategory = 'quota' | 'missing_key' | 'other';

export function classifyAiActionError(err: any): AiActionErrorCategory {
  if (err?.isAuthRequired || err?.isLicenseError) {
    return 'other';
  }

  const msg = String(err?.message || '');
  const isQuota =
    Boolean(err?.isQuotaExhausted) ||
    err?.status === 429 ||
    msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('quota') ||
    msg.includes('Quota exceeded');

  if (isQuota) {
    return 'quota';
  }

  const isMissingKey =
    Boolean(err?.isMissingKey) ||
    err?.status === 401 ||
    msg.includes('MISSING_MOBILE_API_KEY') ||
    msg.includes('API Key Google AI Studio belum diatur');

  if (isMissingKey) {
    return 'missing_key';
  }

  return 'other';
}

export function formatAppError(err: any, fallbackMessage: string): string {
  const msg = String(err?.message || '');
  if (isGeminiProxyDisabledError(err)) {
    return 'API Key atau jalur akses Gemini menolak metode generateContent (PROXY_GENERATION_DISABLED). Pastikan Anda menggunakan API Key Google AI Studio yang aktif (format AIzaSy...) atau perbarui API Key di menu Profil.';
  }
  if (err?.name === 'AbortError' || msg.includes('timeout') || msg.includes('504')) {
    return 'Permintaan ke layanan AI melebihi batas waktu (timeout). Silakan periksa koneksi internet Anda atau coba kembali.';
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Koneksi ke internet terputus. Pastikan perangkat Anda terhubung ke internet.';
  }
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
    return 'Koneksi ke server terputus. Pastikan perangkat Anda terhubung ke internet dan coba kembali.';
  }
  return msg || fallbackMessage;
}



/**
 * Verifikasi API Key Google AI Studio langsung ke endpoint resmi Google.
 * Bekerja langsung di APK Android native maupun Web tanpa perantara.
 * Kebal dari error "Headers: String contains non ISO-8859-1 code point" karena menggunakan
 * parameter URL murni dan sanitasi ketat.
 */
export async function verifyGeminiKeyDirectly(
  key: string,
  _model?: string
): Promise<{ valid: boolean; error?: string }> {
  try {
    const keys = parseApiKeys(key);
    if (keys.length === 0) {
      return { valid: false, error: 'Harap masukkan minimal satu API Key yang valid.' };
    }

    const firstKey = cleanSingleKey(keys[0]);
    if (!firstKey || firstKey.length < 6) {
      return { valid: false, error: 'Format API Key terlalu pendek atau tidak valid.' };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6500);

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(firstKey)}`;
    const headers: Record<string, string> = {
      'Accept': 'application/json',
    };
    if (firstKey.startsWith('ya29.')) {
      headers['Authorization'] = `Bearer ${safeHeaderValue(firstKey)}`;
    }

    const res = await fetch(endpoint, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      return { valid: true };
    }

    if (res.status === 400 || res.status === 403) {
      const errJson = await res.json().catch(() => null);
      const errMsg = errJson?.error?.message || '';
      if (
        errMsg.includes('API_KEY_INVALID') ||
        errMsg.includes('API key not valid') ||
        errMsg.includes('PERMISSION_DENIED') ||
        errMsg.includes('not found')
      ) {
        return {
          valid: false,
          error: 'API Key tidak valid atau ditolak oleh Google AI Studio. Pastikan Anda menyalin seluruh karakter kunci.',
        };
      }
    }

    // Jika status 429 (kuota penuh), kunci tetap valid terdaftar di Google
    if (res.status === 429) {
      return { valid: true };
    }

    return { valid: true };
  } catch (netErr: any) {
    // Toleransi penuh saat jaringan lambat / offline
    console.warn('[verifyGeminiKeyDirectly] Offline or timeout (tolerated):', netErr);
    return { valid: true };
  }
}


/**
 * Mendeteksi apakah aplikasi sedang berjalan di dalam Android APK / Capacitor Native WebView.
 * HANYA bernilai true jika benar-benar berjalan di runtime native Android / bridge.
 */
export function isMobileApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as any).Capacitor;
  const isCapacitorNative = Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  const isAndroidBridge = Boolean((window as any).AndroidFloatingBridge);
  const isCapacitorScheme = window.location.protocol === 'capacitor:' || window.location.protocol === 'file:';
  return isCapacitorNative || isAndroidBridge || isCapacitorScheme;
}

export function getCustomBackendUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (localStorage.getItem(BACKEND_URL_STORAGE_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setCustomBackendUrl(url: string): string {
  const cleaned = (url || '').trim().replace(/\/+$/, '');
  if (typeof window === 'undefined') return cleaned;
  try {
    if (!cleaned) {
      localStorage.removeItem(BACKEND_URL_STORAGE_KEY);
    } else {
      localStorage.setItem(BACKEND_URL_STORAGE_KEY, cleaned);
    }
  } catch {
    // ignore storage errors
  }
  return cleaned;
}

export function hasCustomBackendUrl(): boolean {
  return Boolean(getCustomBackendUrl());
}

export async function testBackendConnection(targetUrl?: string): Promise<{
  ok: boolean;
  latencyMs: number;
  url: string;
  hasFfmpeg?: boolean;
  hasFfprobe?: boolean;
  supportsClipcut?: boolean;
  supportsVoiceOver?: boolean;
  error?: string;
}> {
  const base = (targetUrl ?? getApiBaseUrl()).trim().replace(/\/+$/, '');
  const endpoint = base ? `${base}/api/health` : '/api/health';
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(endpoint, { method: 'GET', signal: controller.signal, cache: 'no-store' });
    const latencyMs = Date.now() - startedAt;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('application/json')) {
      return {
        ok: false,
        latencyMs,
        url: base || (typeof window !== 'undefined' ? window.location.origin : ''),
        error: `HTTP ${res.status}`,
      };
    }
    const json = await res.json().catch(() => null);
    const hasFfmpeg = typeof json?.hasFfmpeg === 'boolean' ? json.hasFfmpeg : undefined;
    const hasFfprobe = typeof json?.hasFfprobe === 'boolean' ? json.hasFfprobe : undefined;
    const supportsClipcut =
      typeof json?.supportsClipcut === 'boolean'
        ? json.supportsClipcut
        : typeof hasFfmpeg === 'boolean'
          ? hasFfmpeg && (hasFfprobe ?? true)
          : Boolean(json?.status === 'ok');
    return {
      ok: Boolean(json?.status === 'ok' || res.ok),
      latencyMs,
      url: base || (typeof window !== 'undefined' ? window.location.origin : ''),
      hasFfmpeg,
      hasFfprobe,
      supportsClipcut,
      supportsVoiceOver: Boolean(json?.supportsVoiceOver),
    };
  } catch (err: any) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      url: base || (typeof window !== 'undefined' ? window.location.origin : ''),
      error: err?.name === 'AbortError' ? 'Timeout (7 dtk)' : String(err?.message || 'Gagal terhubung'),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function isBackendUnavailableError(err: any): boolean {
  if (err?.name === 'AbortError' || err?.code === 'ABORT_ERR') {
    return false;
  }
  if (err?.isAuthRequired || err?.isLicenseError) {
    return false;
  }
  const msg = String(err?.message || '');
  const status = err?.status;
  return (
    Boolean(err?.isHtmlOr404) ||
    Boolean(err?.isEndpointNotFound) ||
    msg.includes('halaman HTML') ||
    msg.includes('respons HTML') ||
    msg.includes('<!doctype html') ||
    msg.includes('<html') ||
    msg.includes('Unexpected token') ||
    msg.includes('tidak tersedia di server') ||
    msg.includes('404') ||
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError') ||
    msg.includes('Load failed') ||
    status === 404 ||
    status === 403 ||
    status === 502 ||
    status === 503 ||
    status === 504
  );
}

/**
 * Mengambil Base URL untuk panggilan API /api/*.
 * Di Web browser biasa (desktop/mobile web/localhost), menggunakan relative path ''.
 * Di APK Android native, mengarah ke server backend cloud AI Studio.
 */
export function getApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';

  // 1. Cek jika pengguna mengonfigurasi custom backend URL di setelan
  try {
    const customUrl = localStorage.getItem('affiliate_script_lab_backend_url');
    if (customUrl && customUrl.trim()) {
      return customUrl.trim().replace(/\/+$/, '');
    }
  } catch {
    // ignore
  }

  // 2. Jika di APK Android native, gunakan server cloud backend
  if (isMobileApp()) {
    return DEFAULT_CLOUD_BACKEND.replace(/\/+$/, '');
  }

  // 3. Di Web browser desktop & mobile browser, gunakan relative path agar selalu terhubung ke host server saat ini
  return '';
}

/**
 * Menghasilkan URL lengkap untuk pemanggilan API.
 */
export function apiUrl(endpoint: string): string {
  const base = getApiBaseUrl();
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return base ? `${base}${cleanEndpoint}` : cleanEndpoint;
}

/**
 * Melakukan fetch ke endpoint API dengan dukungan fallback otomatis ke URL backend cadangan
 * apabila berjalan di Android APK dan backend utama mengembalikan 404/HTML atau gagal terhubung.
 */
export async function fetchApiWithFallback(
  endpoint: string,
  init: RequestInit
): Promise<Response> {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const primaryUrl = apiUrl(cleanEndpoint);

  if (!isMobileApp() || hasCustomBackendUrl()) {
    return await fetch(primaryUrl, init);
  }

  const candidateBases = Array.from(
    new Set([DEFAULT_CLOUD_BACKEND, ...FALLBACK_CLOUD_BACKENDS].map((u) => u.replace(/\/+$/, '')))
  );

  let lastResponse: Response | null = null;
  let lastError: any = null;

  for (const base of candidateBases) {
    try {
      const res = await fetch(`${base}${cleanEndpoint}`, init);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      // If backend returned HTML, 404, auth gate (401/403 without JSON API error), or 5xx, try next candidate
      if (
        res.status === 404 ||
        res.status === 403 ||
        res.status >= 500 ||
        ct.includes('text/html')
      ) {
        lastResponse = res;
        continue;
      }
      return res;
    } catch (err: any) {
      if (init.signal?.aborted || err?.name === 'AbortError' || err?.code === 'ABORT_ERR') {
        throw err;
      }
      lastError = err;
      continue;
    }
  }

  if (lastResponse) {
    return lastResponse;
  }
  throw lastError || new Error('Gagal terhubung ke server backend.');
}

/**
 * Mem-parse respons JSON dengan aman. Mencegah error "Unexpected token < in JSON at position 0"
 * apabila server mengembalikan halaman HTML (misalnya saat 404/500/offline).
 */
export async function safeParseJsonResponse<T = any>(
  response: Response,
  actionLabel = 'memproses permintaan'
): Promise<T> {
  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    if (isJson) {
      try {
        const errorData = await response.json();
        const err: any = new Error(errorData.error || `Gagal ${actionLabel} (Kode status: ${response.status})`);
        err.status = response.status;
        err.isAuthRequired = Boolean(errorData.isAuthRequired);
        err.isLicenseError = Boolean(errorData.isLicenseError);
        err.licenseStatus = errorData.licenseStatus;
        err.isMissingKey =
          (!err.isAuthRequired && !err.isLicenseError && response.status === 401) ||
          Boolean(errorData.isMissingKey);
        err.isQuotaExhausted =
          response.status === 429 ||
          Boolean(errorData.isQuotaExhausted) ||
          Boolean(errorData.error && (errorData.error.includes('TOKEN_QUOTA_EXHAUSTED') || errorData.error.includes('429')));
        throw err;
      } catch (e: any) {
        if (e.message && !e.message.includes('JSON')) throw e;
      }
    }
    const text = await response.text();
    if (text.includes('<!doctype html') || text.includes('<html') || text.includes('<HTML')) {
      const htmlErr: any = new Error(
        `Server backend mengembalikan halaman HTML (${response.status}) alih-alih data JSON. Pastikan endpoint server backend aktif.`
      );
      htmlErr.status = response.status;
      htmlErr.isHtmlOr404 = true;
      throw htmlErr;
    }
    const err: any = new Error(text || `Gagal ${actionLabel} (${response.status})`);
    err.status = response.status;
    err.isMissingKey = response.status === 401;
    err.isQuotaExhausted = response.status === 429;
    throw err;
  }

  // Jika response.ok bernilai true tetapi tipe konten adalah HTML (terjadi pada fallback SPA routing)
  if (!isJson) {
    const text = await response.text();
    if (text.includes('<!doctype html') || text.includes('<html') || text.includes('<HTML')) {
      const htmlErr: any = new Error(
        'Server backend mengembalikan respons HTML. Pastikan server backend sedang aktif dan dapat menerima permintaan API.'
      );
      htmlErr.status = response.status;
      htmlErr.isHtmlOr404 = true;
      throw htmlErr;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`Format data dari server tidak valid saat ${actionLabel}.`);
    }
  }

  return (await response.json()) as T;
}
