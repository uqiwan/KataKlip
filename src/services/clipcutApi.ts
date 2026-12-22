/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { apiUrl, fetchApiWithFallback, isMobileApp } from '../utils/api';
import { bacaMesinPerencana, type MesinPerencana } from '../utils/clipcutMesinPerencana';
import { androidBackground } from '../utils/androidBackground';
import { buildSafeApiKeyHeader } from '../utils/apiKeys';
import {
  getCachedObjectUrlByMediaKey,
  getLocalClipcutStreamUrlSync,
  getLocalClipcutThumbUrlSync,
  getVideoCoverThumbUrl,
} from './clipcutLocalDb';
import {
  isFfmpegMissingError,
  isLocalClipcutMode,
  isNetworkOrFetchFailure,
  setRuntimeLocalFallback,
  subscribeRuntimeLocalFallback,
} from './clipcutLocalMode';
import type {
  AlignSrtResponse,
  AssetBucket,
  AutoPairPreview,
  BgmMood,
  BrandKitSettings,
  CampaignConfig,
  CampaignDetailResponse,
  CampaignSummary,
  CustomEditPreset,
  DirectoryListResponse,
  EditStylePreset,
  ExportPackageMetadata,
  FootageMode,
  ForcedFootageBucket,
  GagaswaraBatchImportPayload,
  GagaswaraBatchImportResponse,
  GagaswaraToClipCutPayload,
  GagaswaraToClipCutResponse,
  KandidatItem,
  LedgerEntry,
  MediaRole,
  MultiPlatformExportResult,
  OutputNamingFormat,
  PlatformTarget,
  PresetRecommendation,
  ProjectTemplate,
  ProjectsWithVideosResponse,
  QueueMode,
  QueueState,
  RecentClipCutVideoItem,
  RelatedOldClipsResponse,
  Rencana,
  RencanaResponse,
  RenderQualityPreset,
  SessionState,
  SmartClassifiedItem,
  SmartCommitDecision,
  SmartCommitResult,
  SmartImportJobSummary,
  StudioSettingsInfo,
  ValidasiResult,
  VideoUnitSummary,
} from '../types/clipcut';

type LocalEngineModule = typeof import('./clipcutLocalEngine');
let loadedLocalEngineModule: LocalEngineModule | null = null;
let localEngineModulePromise: Promise<LocalEngineModule> | null = null;

function getLocalEngineModule(): Promise<LocalEngineModule> {
  if (loadedLocalEngineModule) return Promise.resolve(loadedLocalEngineModule);
  if (!localEngineModulePromise) {
    localEngineModulePromise = import('./clipcutLocalEngine')
      .then((mod) => {
        loadedLocalEngineModule = mod;
        return mod;
      })
      .catch((err) => {
        localEngineModulePromise = null;
        throw err;
      });
  }
  return localEngineModulePromise;
}

async function getLocalEngine() {
  const mod = await getLocalEngineModule();
  return mod.clipcutLocalEngine;
}

export function subscribeLocalQueue(listener: (state: QueueState) => void): () => void {
  let disposed = false;
  let unsubInner: (() => void) | null = null;
  let attaching = false;

  const attach = () => {
    if (disposed || unsubInner || attaching) return;
    attaching = true;
    void getLocalEngineModule()
      .then((mod) => {
        attaching = false;
        if (disposed) return;
        unsubInner = mod.subscribeLocalQueue(listener);
      })
      .catch(() => {
        attaching = false;
      });
  };

  if (isLocalClipcutMode()) {
    attach();
  }

  const unsubFallback = subscribeRuntimeLocalFallback(() => {
    if (!disposed && isLocalClipcutMode()) {
      attach();
    }
  });

  return () => {
    disposed = true;
    unsubFallback();
    unsubInner?.();
    unsubInner = null;
  };
}

type AuthTokenProvider = (() => Promise<string | null> | string | null) | null;
let clipcutAuthTokenProvider: AuthTokenProvider = null;

export function setClipcutAuthTokenProvider(provider: AuthTokenProvider): void {
  clipcutAuthTokenProvider = provider;
}

export async function getClipcutAuthToken(): Promise<string | null> {
  if (!clipcutAuthTokenProvider) return null;
  try {
    const token = await clipcutAuthTokenProvider();
    return token ? String(token).trim() : null;
  } catch {
    return null;
  }
}

function getStoredGeminiKeyHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem('affiliate_script_lab_api_key') || '';
    return buildSafeApiKeyHeader(raw);
  } catch {
    return {};
  }
}

const CLIPCUT_GET_CACHE_TTL_MS = 1500;
const clipcutInFlightGets = new Map<string, Promise<any>>();
const clipcutGetCache = new Map<string, { at: number; data: any }>();
let clipcutRateLimitUntilMs = 0;
let clipcutRateLimitStreak = 0;

export function getClipcutRateLimitRemainingMs(): number {
  return Math.max(0, clipcutRateLimitUntilMs - Date.now());
}

export function isClipcutRateLimited(): boolean {
  return Date.now() < clipcutRateLimitUntilMs;
}

export function isRateLimitError(err: any): boolean {
  if (!err) return false;
  if (err.status === 429 || err.isRateLimited === true) return true;
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('rate exceeded') || msg.includes('too many requests') || msg.includes('status 429');
}

function noteRateLimitResponse(retryAfterHeader: string | null): number {
  clipcutRateLimitStreak = Math.min(clipcutRateLimitStreak + 1, 5);
  let delayMs = Math.min(30_000, 3_500 * Math.pow(2, clipcutRateLimitStreak - 1));
  if (retryAfterHeader) {
    const asSeconds = Number(retryAfterHeader.trim());
    if (Number.isFinite(asSeconds) && asSeconds > 0) {
      delayMs = Math.min(45_000, Math.max(2_000, Math.round(asSeconds * 1000)));
    }
  }
  clipcutRateLimitUntilMs = Math.max(clipcutRateLimitUntilMs, Date.now() + delayMs);
  return delayMs;
}

function clearRateLimitStreak(): void {
  if (clipcutRateLimitStreak > 0 && Date.now() >= clipcutRateLimitUntilMs) {
    clipcutRateLimitStreak = 0;
  }
}

export function invalidateClipcutReadCache(prefix?: string): void {
  if (!prefix) {
    clipcutGetCache.clear();
    return;
  }
  for (const key of clipcutGetCache.keys()) {
    if (key.startsWith(prefix)) {
      clipcutGetCache.delete(key);
    }
  }
}

export function resetClipcutRateLimitStateForTests(): void {
  clipcutRateLimitUntilMs = 0;
  clipcutRateLimitStreak = 0;
  clipcutInFlightGets.clear();
  clipcutGetCache.clear();
}

function buildRateLimitError(retryDelayMs: number): Error & { status: number; isRateLimited: boolean; retryAfterMs: number } {
  const secs = Math.max(2, Math.ceil(retryDelayMs / 1000));
  const err = new Error(
    `Server sedang membatasi permintaan sesaat (Rate limit). Mencoba lagi otomatis dalam ${secs} detik...`
  ) as Error & { status: number; isRateLimited: boolean; retryAfterMs: number };
  err.status = 429;
  err.isRateLimited = true;
  err.retryAfterMs = retryDelayMs;
  return err;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatBackendNetworkError(err: any): Error {
  if (isNetworkOrFetchFailure(err)) {
    return new Error(
      isMobileApp()
        ? 'Tidak dapat terhubung ke server backend. Aktifkan "Mode Lokal Perangkat" di Setelan Mesin Render Studio untuk mengedit & merender langsung di HP tanpa server.'
        : 'Gagal terhubung ke server backend KataKlip. Pastikan server aktif atau aktifkan Mode Lokal Perangkat.'
    );
  }
  return err instanceof Error ? err : new Error(String(err || 'Permintaan gagal.'));
}

async function requestJson<T>(
  endpoint: string,
  init?: RequestInit,
  options?: { retryOn429?: number; skipRateLimitGate?: boolean }
): Promise<T> {
  const method = String(init?.method || 'GET').toUpperCase();
  const maxRetries =
    options?.retryOn429 ?? (method === 'POST' && /import-batch-from-gagaswara|auto-pair|enqueue/.test(endpoint) ? 2 : 0);

  if (!options?.skipRateLimitGate && method === 'GET' && isClipcutRateLimited()) {
    throw buildRateLimitError(getClipcutRateLimitRemainingMs());
  }

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const token = await getClipcutAuthToken();
    const headers: Record<string, string> = {
      ...getStoredGeminiKeyHeaders(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((init?.headers as Record<string, string>) || {}),
    };

    let res: Response;
    try {
      res = await fetchApiWithFallback(endpoint, {
        ...init,
        headers,
      });
    } catch (err: any) {
      throw formatBackendNetworkError(err);
    }

    const text = await res.text();
    const lowerText = text.toLowerCase();
    const isPlainRateLimit =
      res.status === 429 ||
      lowerText.includes('rate exceeded') ||
      (res.status >= 500 && lowerText.includes('too many requests'));

    if (isPlainRateLimit) {
      const retryDelayMs = noteRateLimitResponse(res.headers.get('retry-after'));
      if (attempt < maxRetries) {
        await waitMs(Math.min(retryDelayMs, 8_000));
        continue;
      }
      throw buildRateLimitError(retryDelayMs);
    }

    clearRateLimitStreak();

    let data: any;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      if (text.includes('<!doctype html') || text.includes('<html')) {
        const htmlErr: any = new Error(
          `Server backend mengembalikan HTML (${res.status}). Pastikan server aktif.`
        );
        htmlErr.status = res.status;
        throw htmlErr;
      }
      const parseErr: any = new Error(text || `HTTP ${res.status}`);
      parseErr.status = res.status;
      throw parseErr;
    }

    if (!res.ok) {
      const err: any = new Error(data?.error || `Permintaan gagal (${res.status})`);
      err.status = res.status;
      if (data?.code) err.code = data.code;
      if (isFfmpegMissingError(err)) {
        err.code = 'FFMPEG_NOT_AVAILABLE';
        setRuntimeLocalFallback(
          'Server tidak memiliki FFmpeg aktif — beralih otomatis ke Mode Lokal Perangkat.'
        );
      }
      throw err;
    }

    if (method !== 'GET') {
      invalidateClipcutReadCache('/api/clipcut/');
    }
    return data as T;
  }

  throw buildRateLimitError(getClipcutRateLimitRemainingMs() || 3_500);
}

function requestJsonGetCached<T>(
  endpoint: string,
  ttlMs = CLIPCUT_GET_CACHE_TTL_MS
): Promise<T> {
  const cached = clipcutGetCache.get(endpoint);
  if (cached && Date.now() - cached.at < ttlMs) {
    return Promise.resolve(cached.data as T);
  }
  const existing = clipcutInFlightGets.get(endpoint);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = requestJson<T>(endpoint)
    .then((data) => {
      clipcutGetCache.set(endpoint, { at: Date.now(), data });
      return data;
    })
    .finally(() => {
      clipcutInFlightGets.delete(endpoint);
    });
  clipcutInFlightGets.set(endpoint, promise);
  return promise;
}

function postJson<T>(endpoint: string, body?: unknown, init?: RequestInit): Promise<T> {
  return requestJson<T>(endpoint, {
    ...init,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...((init?.headers as Record<string, string>) || {}),
    },
    body: JSON.stringify(body ?? {}),
  });
}

function patchJson<T>(endpoint: string, body?: unknown): Promise<T> {
  return requestJson<T>(endpoint, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

function isMobileUploadEnvironment(): boolean {
  if (isMobileApp()) return true;
  if (typeof navigator !== 'undefined' && /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '')) {
    return true;
  }
  return false;
}

function getUploadChunkConfig() {
  if (isMobileUploadEnvironment()) {
    return {
      thresholdBytes: 2 * 1024 * 1024,
      chunkBytes: 3 * 1024 * 1024,
      concurrency: 2,
    };
  }
  return {
    thresholdBytes: 8 * 1024 * 1024,
    chunkBytes: 8 * 1024 * 1024,
    concurrency: 3,
  };
}

const UPLOAD_CHECKPOINT_PREFIX = 'clipcut_upload_ckpt_';
const UPLOAD_CHECKPOINT_TTL_MS = 55 * 60 * 1000;

interface UploadCheckpointRecord {
  uploadId: string;
  chunkSize: number;
  totalChunks: number;
  updatedAt: number;
}

function buildUploadFingerprint(
  file: File,
  initEndpoint: string,
  initBody: Record<string, unknown>
): string {
  const scopePart = [
    String(initBody.mode || ''),
    String(initBody.bucket || ''),
    String(initBody.jenis || ''),
    String(initBody.batch_id || ''),
    String(initBody.proyek || ''),
  ]
    .filter(Boolean)
    .join('_')
    .slice(0, 48);
  const safeName = String(file.name || 'file')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 64);
  const raw = `cp_${file.size}_${file.lastModified || 0}_${safeName}_${initEndpoint.slice(-48)}_${scopePart}`;
  return raw.slice(0, 220);
}

function saveUploadCheckpoint(fingerprint: string, data: UploadCheckpointRecord): void {
  if (typeof window === 'undefined' || !fingerprint) return;
  try {
    localStorage.setItem(`${UPLOAD_CHECKPOINT_PREFIX}${fingerprint}`, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

function clearUploadCheckpoint(fingerprint: string): void {
  if (typeof window === 'undefined' || !fingerprint) return;
  try {
    localStorage.removeItem(`${UPLOAD_CHECKPOINT_PREFIX}${fingerprint}`);
  } catch {
    // ignore
  }
}

function purgeExpiredUploadCheckpoints(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(UPLOAD_CHECKPOINT_PREFIX)) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as UploadCheckpointRecord;
        if (!parsed?.updatedAt || now - parsed.updatedAt > UPLOAD_CHECKPOINT_TTL_MS) {
          toRemove.push(k);
        }
      } catch {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch {
    // ignore
  }
}

async function waitUntilOnlineOrDelay(delayMs: number): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false && typeof window !== 'undefined') {
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.removeEventListener('online', onOnline);
        window.clearTimeout(timer);
        resolve();
      };
      const onOnline = () => finish();
      const timer = window.setTimeout(finish, Math.max(delayMs, 15_000));
      window.addEventListener('online', onOnline, { once: true });
    });
    return;
  }
  await new Promise((r) => setTimeout(r, delayMs));
}

class HttpStatusError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function sendBinaryXhr<T>(
  endpoint: string,
  blob: Blob,
  onProgress?: (loadedBytes: number, totalBytes: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    void (async () => {
      try {
        const token = await getClipcutAuthToken();
        const xhr = new XMLHttpRequest();
        xhr.open('POST', apiUrl(endpoint), true);
        xhr.setRequestHeader('Content-Type', 'application/octet-stream');
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        const keyHeaders = getStoredGeminiKeyHeaders();
        for (const [k, v] of Object.entries(keyHeaders)) {
          xhr.setRequestHeader(k, v);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && onProgress) {
            onProgress(ev.loaded, ev.total);
          }
        };
        xhr.onload = () => {
          let data: any;
          try {
            data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
          } catch {
            if (xhr.status === 413) {
              reject(
                new HttpStatusError(
                  'Ukuran berkas melebihi batas unggahan tunggal server (413).',
                  413
                )
              );
              return;
            }
            reject(new HttpStatusError(`Respon server tidak valid (${xhr.status})`, xhr.status));
            return;
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(data as T);
          } else {
            const err: any = new HttpStatusError(
              data?.error || `Unggah gagal (${xhr.status})`,
              xhr.status
            );
            if (data?.code) err.code = data.code;
            if (isFfmpegMissingError(err)) {
              err.code = 'FFMPEG_NOT_AVAILABLE';
              setRuntimeLocalFallback(
                'Server tidak memiliki FFmpeg aktif — beralih otomatis ke Mode Lokal Perangkat.'
              );
            }
            reject(err);
          }
        };
        xhr.onerror = () => reject(new HttpStatusError('Koneksi terputus saat mengunggah berkas.', 0));
        xhr.onabort = () => reject(new HttpStatusError('Unggahan dibatalkan.', 0));
        xhr.send(blob);
      } catch (err) {
        reject(err);
      }
    })();
  });
}

/**
 * Stream raw file upload via XMLHttpRequest to expose real per-file upload progress.
 * Uses apiUrl() so Web and Capacitor Android APK target the active backend properly.
 */
export function uploadRawFileWithProgress<T>(
  endpoint: string,
  file: File,
  onProgress?: (pct: number) => void
): Promise<T> {
  const bgTaskId = androidBackground.beginWork(
    'upload',
    `Mengunggah ${file.name}`,
    1,
    'Mengirim berkas ke server...'
  );
  return sendBinaryXhr<T>(endpoint, file, (loaded, total) => {
    if (total > 0) {
      const pct = Math.min(99, Math.round((loaded / total) * 100));
      androidBackground.updateWork(bgTaskId, pct, `${pct}% · ${file.name}`);
      onProgress?.(pct);
    }
  })
    .then((res) => {
      onProgress?.(100);
      return res;
    })
    .finally(() => {
      androidBackground.endWork(bgTaskId);
    });
}

async function uploadFileChunked<T>(params: {
  initEndpoint: string;
  initBody: Record<string, unknown>;
  buildChunkEndpoint: (uploadId: string, index: number) => string;
  finishEndpoint: string;
  buildFinishBody: (uploadId: string) => Record<string, unknown>;
  abortEndpoint: (uploadId: string) => string;
  file: File;
  onProgress?: (pct: number) => void;
}): Promise<T> {
  purgeExpiredUploadCheckpoints();
  const totalSize = Math.max(1, params.file.size);
  const uploadCfg = getUploadChunkConfig();
  const fingerprint = buildUploadFingerprint(params.file, params.initEndpoint, params.initBody);
  const bgTaskId = androidBackground.beginWork(
    'upload',
    `Mengunggah ${params.file.name}`,
    1,
    'Menyiapkan potongan berkas...'
  );

  let uploadId = '';
  try {
    const initRes = await postJson<{
      ok: boolean;
      upload_id: string;
      chunk_size: number;
      total_chunks: number;
      uploaded_chunks?: number[];
      resumed?: boolean;
    }>(params.initEndpoint, {
      ...params.initBody,
      filename: params.file.name,
      total_size: params.file.size,
      chunk_size: uploadCfg.chunkBytes,
      fingerprint,
    });

    uploadId = initRes.upload_id;
    const chunkSize = Math.max(256 * 1024, initRes.chunk_size || uploadCfg.chunkBytes);
    const totalChunks = Math.max(1, initRes.total_chunks || Math.ceil(totalSize / chunkSize));
    const alreadyUploaded = new Set<number>(
      Array.isArray(initRes.uploaded_chunks)
        ? initRes.uploaded_chunks.filter((n) => Number.isInteger(n) && n >= 0 && n < totalChunks)
        : []
    );

    saveUploadCheckpoint(fingerprint, {
      uploadId,
      chunkSize,
      totalChunks,
      updatedAt: Date.now(),
    });

    const chunkLoadedBytes = new Map<number, number>();
    for (const doneIdx of alreadyUploaded) {
      const start = doneIdx * chunkSize;
      const end = Math.min(params.file.size, start + chunkSize);
      chunkLoadedBytes.set(doneIdx, Math.max(0, end - start));
    }

    const reportAggregate = () => {
      let totalLoaded = 0;
      for (const b of chunkLoadedBytes.values()) totalLoaded += b;
      const pct = Math.max(1, Math.min(95, Math.round((totalLoaded / totalSize) * 95)));
      androidBackground.updateWork(
        bgTaskId,
        pct,
        `${alreadyUploaded.size}/${totalChunks} bagian · ${pct}%`
      );
      params.onProgress?.(pct);
    };

    if (alreadyUploaded.size > 0) {
      reportAggregate();
    }

    const pendingIndices: number[] = [];
    for (let i = 0; i < totalChunks; i++) {
      if (!alreadyUploaded.has(i)) pendingIndices.push(i);
    }

    let cursor = 0;
    const workerCount = Math.min(uploadCfg.concurrency, Math.max(1, pendingIndices.length));
    if (pendingIndices.length > 0) {
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (true) {
            const pos = cursor++;
            if (pos >= pendingIndices.length) break;
            const idx = pendingIndices[pos];
            const start = idx * chunkSize;
            const end = Math.min(params.file.size, start + chunkSize);
            const slice = params.file.slice(start, end);

            let lastErr: any;
            for (let attempt = 0; attempt < 5; attempt++) {
              try {
                await sendBinaryXhr(params.buildChunkEndpoint(uploadId, idx), slice, (loaded) => {
                  chunkLoadedBytes.set(idx, Math.min(end - start, loaded));
                  reportAggregate();
                });
                chunkLoadedBytes.set(idx, end - start);
                alreadyUploaded.add(idx);
                saveUploadCheckpoint(fingerprint, {
                  uploadId,
                  chunkSize,
                  totalChunks,
                  updatedAt: Date.now(),
                });
                reportAggregate();
                lastErr = null;
                break;
              } catch (err: any) {
                lastErr = err;
                const status = Number(err?.status || 0);
                if (status >= 400 && status < 500 && status !== 429 && status !== 408) {
                  throw err;
                }
                if (attempt < 4) {
                  const backoffMs = Math.min(8000, 500 * Math.pow(2, attempt));
                  await waitUntilOnlineOrDelay(backoffMs);
                }
              }
            }
            if (lastErr) throw lastErr;
          }
        })
      );
    }

    androidBackground.updateWork(bgTaskId, 96, 'Menggabungkan file di server...');
    const result = await postJson<T>(params.finishEndpoint, params.buildFinishBody(uploadId));
    clearUploadCheckpoint(fingerprint);
    params.onProgress?.(100);
    return result;
  } catch (err: any) {
    const status = Number(err?.status || 0);
    const isDeterministicClientRejection =
      status >= 400 && status < 500 && status !== 408 && status !== 429;
    // Keep partial chunks intact on network interruption / backgrounding so next retry resumes
    if (isDeterministicClientRejection && uploadId) {
      clearUploadCheckpoint(fingerprint);
      requestJson(params.abortEndpoint(uploadId), { method: 'DELETE' }).catch(() => {});
    }
    throw err;
  } finally {
    androidBackground.endWork(bgTaskId);
  }
}

export const clipcutApi = {
  // Campaigns & Hub
  listCampaigns: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).listCampaigns()
      : requestJsonGetCached<{
          campaigns: CampaignSummary[];
          session: SessionState;
          templates: ProjectTemplate[];
          studio_settings: StudioSettingsInfo['studio_settings'];
          workspace: string;
          output_dir: string;
        }>('/api/clipcut/campaigns', 2500),

  listProjectsWithVideos: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).listProjectsWithVideos()
      : requestJsonGetCached<ProjectsWithVideosResponse>('/api/clipcut/projects-with-videos', 2500),

  cleanupEmptyDraftProjects: async (excludeCampaignIds: string[] = []) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).cleanupEmptyDraftProjects(excludeCampaignIds)
      : postJson<{ ok: boolean; deleted_campaign_ids: string[]; deleted_count: number }>(
          '/api/clipcut/projects/cleanup-empty',
          { exclude_campaign_ids: excludeCampaignIds }
        ),

  reapplyCampaignSettings: async (
    campaignId: string,
    mode: 'unrendered' | 'rerender_all',
    autoStart = true
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).reapplyCampaignSettings(campaignId, mode, autoStart)
      : postJson<{
          ok: boolean;
          mode: 'unrendered' | 'rerender_all';
          updated_count: number;
          target_video_ids: string[];
          enqueued_count: number;
          queue_state: QueueState | null;
        }>(`/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/reapply-settings`, {
          mode,
          auto_start: autoStart,
        }),

  getRecentVideos: async (limit = 12) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).getRecentVideos(limit)
      : requestJson<{ videos: RecentClipCutVideoItem[] }>(
          `/api/clipcut/recent-videos?limit=${encodeURIComponent(String(limit))}`
        ),

  getCampaignDetail: async (id: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).getCampaignDetail(id)
      : requestJsonGetCached<CampaignDetailResponse>(
          `/api/clipcut/campaigns/${encodeURIComponent(id)}`,
          1500
        ),

  createCampaign: async (payload: Partial<CampaignConfig> & { title: string }) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).createCampaign(payload)
      : postJson<CampaignSummary>('/api/clipcut/campaigns', payload),

  updateCampaign: async (id: string, payload: Partial<CampaignConfig>) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).updateCampaign(id, payload)
      : patchJson<CampaignSummary>(`/api/clipcut/campaigns/${encodeURIComponent(id)}`, payload),

  deleteCampaign: async (id: string, mode: 'archive' | 'delete' = 'archive') =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).deleteCampaign(id, mode)
      : requestJson<{ ok: boolean }>(
          `/api/clipcut/campaigns/${encodeURIComponent(id)}?mode=${encodeURIComponent(mode)}`,
          { method: 'DELETE' }
        ),

  bulkDeleteCampaigns: async (
    campaignIds: string[],
    mode: 'archive' | 'delete' = 'delete'
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).bulkDeleteCampaigns(campaignIds, mode)
      : postJson<{
          ok: boolean;
          deleted_ids: string[];
          skipped_running_ids: string[];
          not_found_ids: string[];
        }>('/api/clipcut/campaigns/bulk-delete', {
          campaign_ids: campaignIds,
          mode,
        }),

  resetWorkspace: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).resetWorkspace()
      : postJson<{ ok: boolean; deleted_campaigns?: number }>(
          '/api/clipcut/workspace/reset',
          {}
        ),

  // Gagaswara Handoff & SRT Alignment
  alignSrt: async (
    payload: {
      audio_base64: string;
      audio_ext?: 'wav' | 'mp3' | 'm4a';
      script_text: string;
      segments?: Array<{
        spokenDialogue?: string;
        roleLabel?: string;
        visualDirection?: string;
        overlayText?: string;
        timeRange?: string;
      }>;
      max_words_per_cue?: number;
    },
    opts?: { signal?: AbortSignal }
  ) => {
    if (isLocalClipcutMode()) {
      return (await getLocalEngine()).alignSrt(payload);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 28_000);
    const onParentAbort = () => ctrl.abort();
    if (opts?.signal) {
      if (opts.signal.aborted) ctrl.abort();
      else opts.signal.addEventListener('abort', onParentAbort, { once: true });
    }
    try {
      return await postJson<AlignSrtResponse>('/api/clipcut/align-srt', payload, {
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
      if (opts?.signal) opts.signal.removeEventListener('abort', onParentAbort);
    }
  },

  importFromGagaswara: async (payload: GagaswaraToClipCutPayload) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).importFromGagaswara(payload)
      : postJson<GagaswaraToClipCutResponse>('/api/clipcut/import-from-gagaswara', payload),

  importBatchFromGagaswara: async (payload: GagaswaraBatchImportPayload) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).importBatchFromGagaswara(payload)
      : postJson<GagaswaraBatchImportResponse>('/api/clipcut/import-batch-from-gagaswara', payload),

  // Templates & Session
  saveTemplate: async (
    name: string,
    payload: { campaign_id?: string; settings?: Partial<CampaignConfig> }
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).saveTemplate(name, payload)
      : postJson<ProjectTemplate>('/api/clipcut/templates', { name, ...payload }),

  deleteTemplate: async (id: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).deleteTemplate(id)
      : requestJson<{ ok: boolean }>(`/api/clipcut/templates/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),

  // Custom Edit Presets & Recommendations
  listCustomPresets: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).listCustomPresets()
      : requestJson<{ presets: CustomEditPreset[] }>('/api/clipcut/presets/custom'),

  saveCustomPreset: async (payload: {
    id?: string;
    name: string;
    deskripsi?: string;
    settings: Partial<CampaignConfig>;
  }) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).saveCustomPreset(payload)
      : postJson<CustomEditPreset>('/api/clipcut/presets/custom', payload),

  deleteCustomPreset: async (id: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).deleteCustomPreset(id)
      : requestJson<{ ok: boolean }>(`/api/clipcut/presets/custom/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),

  recommendPreset: async (params: {
    preset?: string | null;
    nama_produk?: string | null;
    vo_durasi?: number | null;
  }) => {
    if (isLocalClipcutMode()) {
      return (await getLocalEngine()).recommendPreset(params);
    }
    const q = new URLSearchParams();
    if (params.preset) q.set('preset', params.preset);
    if (params.nama_produk) q.set('nama_produk', params.nama_produk);
    if (typeof params.vo_durasi === 'number' && params.vo_durasi > 0) {
      q.set('vo_durasi', String(params.vo_durasi));
    }
    return requestJson<PresetRecommendation>(`/api/clipcut/presets/recommend?${q.toString()}`);
  },

  saveSession: async (payload: {
    last_campaign_id?: string | null;
    last_video_id?: string | null;
    last_proyek_key?: string | null;
  }) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).saveSession(payload)
      : postJson<SessionState>('/api/clipcut/session', payload),

  // Bank Bahan
  uploadBankAsset: async (
    campaignId: string,
    bucket: AssetBucket,
    file: File,
    skipDuplicate: boolean,
    onProgress?: (pct: number) => void,
    mediaRole?: MediaRole,
    allowReuse = false
  ) => {
    if (isLocalClipcutMode()) {
      return (await getLocalEngine()).uploadBankAsset(
        campaignId,
        bucket,
        file,
        skipDuplicate,
        onProgress,
        mediaRole,
        allowReuse
      );
    }
    type BankUploadRes = {
      ok: boolean;
      filename: string;
      skipped_duplicate?: boolean;
      duplicate_of?: string;
      duplicate_status?: 'available' | 'reserved' | 'consumed';
      duplicate_bucket?: AssetBucket;
      can_reuse?: boolean;
      reused_existing?: boolean;
      restored_from_status?: 'available' | 'reserved' | 'consumed';
      script_attached_to?: string | null;
    };
    const cidEnc = encodeURIComponent(campaignId);
    const runChunked = () =>
      uploadFileChunked<BankUploadRes>({
        initEndpoint: `/api/clipcut/campaigns/${cidEnc}/bank/upload/init`,
        initBody: {
          mode: 'direct',
          bucket,
          skip_duplicate: skipDuplicate,
          allow_reuse: allowReuse,
          ...(mediaRole ? { media_role: mediaRole } : {}),
        },
        buildChunkEndpoint: (uploadId, index) =>
          `/api/clipcut/campaigns/${cidEnc}/bank/upload/chunk?upload_id=${encodeURIComponent(uploadId)}&index=${index}`,
        finishEndpoint: `/api/clipcut/campaigns/${cidEnc}/bank/upload/finish`,
        buildFinishBody: (uploadId) => ({ upload_id: uploadId }),
        abortEndpoint: (uploadId) =>
          `/api/clipcut/campaigns/${cidEnc}/bank/upload/${encodeURIComponent(uploadId)}`,
        file,
        onProgress,
      });

    if (file.size > getUploadChunkConfig().thresholdBytes) {
      return runChunked();
    }

    const q = new URLSearchParams({
      bucket,
      nama: file.name,
      ...(skipDuplicate ? { skip_duplicate: '1' } : {}),
      ...(allowReuse ? { allow_reuse: '1' } : {}),
      ...(mediaRole ? { media_role: mediaRole } : {}),
    });
    try {
      return await uploadRawFileWithProgress<BankUploadRes>(
        `/api/clipcut/campaigns/${cidEnc}/bank/upload?${q.toString()}`,
        file,
        onProgress
      );
    } catch (err: any) {
      if (err?.status === 413) {
        return runChunked();
      }
      throw err;
    }
  },

  releaseBankAsset: async (campaignId: string, entryId: string, force = false) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).releaseBankAsset(campaignId, entryId, force)
      : postJson<{ ok: boolean; entry?: LedgerEntry }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/${encodeURIComponent(entryId)}/release`,
          { force }
        ),

  setBankAssetUsable: async (campaignId: string, entryId: string, usable: boolean) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).setBankAssetUsable(campaignId, entryId, usable)
      : patchJson<{ ok: boolean; entry?: LedgerEntry }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/${encodeURIComponent(entryId)}/usable`,
          { usable }
        ),

  deleteBankAsset: async (campaignId: string, entryId: string, bucket?: AssetBucket) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).deleteBankAsset(campaignId, entryId)
      : requestJson<{ ok: boolean }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/${encodeURIComponent(entryId)}${
            bucket ? `?bucket=${encodeURIComponent(bucket)}` : ''
          }`,
          { method: 'DELETE' }
        ),

  moveBankAssetBucket: async (
    campaignId: string,
    entryId: string,
    bucket: Extract<AssetBucket, 'detail' | 'demo' | 'umum'>,
    mediaRole?: MediaRole
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).moveBankAssetBucket(campaignId, entryId, bucket, mediaRole)
      : patchJson<{ ok: boolean }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/${encodeURIComponent(entryId)}/bucket`,
          { bucket, ...(mediaRole ? { media_role: mediaRole } : {}) }
        ),

  setBgmMood: async (campaignId: string, filename: string, mood: BgmMood) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).setBgmMood(campaignId, filename, mood)
      : patchJson<{ ok: boolean; bgm_moods: Record<string, BgmMood> }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bgm/mood`,
          { filename, mood }
        ),

  listRelatedOldClips: async (campaignId: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).listRelatedOldClips(campaignId)
      : requestJson<RelatedOldClipsResponse>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/related-old-clips`
        ),

  importOldClipsToCampaign: async (
    campaignId: string,
    items: Array<{
      source_campaign_id: string;
      entry_id: string;
      target_bucket?: 'detail' | 'demo' | 'umum';
    }>
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).importOldClipsToCampaign(campaignId, items)
      : postJson<{ ok: boolean; imported?: any[]; imported_count?: number; skipped_duplicates: number }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/import-old-clips`,
          { items }
        ),

  // Smart Auto-Intake
  getSmartCapabilities: async (campaignId: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).getSmartCapabilities()
      : requestJson<{ ai_vision_available: boolean }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/smart-capabilities`
        ),

  startSmartLocalScan: (
    campaignId: string,
    payload: {
      folder_path: string;
      skip_duplicate: boolean;
      use_ai_vision: boolean;
      forced_bucket?: ForcedFootageBucket | null;
      video_only?: boolean;
    }
  ) => {
    if (isLocalClipcutMode()) {
      return Promise.reject(
        new Error('Pemindaian folder server tidak diperlukan di Mode Lokal Perangkat. Pilih video langsung dari galeri.')
      );
    }
    return postJson<SmartImportJobSummary>(
      `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/smart-scan`,
      payload
    );
  },

  uploadSmartFile: async (
    campaignId: string,
    batchId: string,
    file: File,
    relPath: string,
    skipDuplicate: boolean,
    useAiVision: boolean,
    onProgress?: (pct: number) => void,
    forcedBucket?: ForcedFootageBucket | null,
    videoOnly = false
  ) => {
    if (isLocalClipcutMode()) {
      return (await getLocalEngine()).uploadSmartFile(
        campaignId,
        batchId,
        file,
        relPath,
        skipDuplicate,
        useAiVision,
        onProgress,
        forcedBucket,
        videoOnly
      );
    }
    type SmartUploadRes = { ok: boolean; batch_id: string; item: SmartClassifiedItem };
    const cidEnc = encodeURIComponent(campaignId);
    const runChunked = () =>
      uploadFileChunked<SmartUploadRes>({
        initEndpoint: `/api/clipcut/campaigns/${cidEnc}/bank/upload/init`,
        initBody: {
          mode: 'smart',
          batch_id: batchId,
          rel_path: relPath || file.name,
          skip_duplicate: skipDuplicate,
          use_ai_vision: useAiVision,
          ...(forcedBucket ? { forced_bucket: forcedBucket } : {}),
          video_only: videoOnly,
        },
        buildChunkEndpoint: (uploadId, index) =>
          `/api/clipcut/campaigns/${cidEnc}/bank/upload/chunk?upload_id=${encodeURIComponent(uploadId)}&index=${index}`,
        finishEndpoint: `/api/clipcut/campaigns/${cidEnc}/bank/upload/finish`,
        buildFinishBody: (uploadId) => ({ upload_id: uploadId }),
        abortEndpoint: (uploadId) =>
          `/api/clipcut/campaigns/${cidEnc}/bank/upload/${encodeURIComponent(uploadId)}`,
        file,
        onProgress,
      });

    if (file.size > getUploadChunkConfig().thresholdBytes) {
      return runChunked();
    }

    const q = new URLSearchParams({
      batch_id: batchId,
      nama: file.name,
      rel_path: relPath || file.name,
      skip_duplicate: skipDuplicate ? '1' : '0',
      use_ai_vision: useAiVision ? '1' : '0',
      ...(forcedBucket ? { forced_bucket: forcedBucket } : {}),
      ...(videoOnly ? { video_only: '1' } : {}),
    });
    try {
      return await uploadRawFileWithProgress<SmartUploadRes>(
        `/api/clipcut/campaigns/${cidEnc}/bank/smart-upload?${q.toString()}`,
        file,
        onProgress
      );
    } catch (err: any) {
      if (err?.status === 413) {
        return runChunked();
      }
      throw err;
    }
  },

  finalizeSmartUpload: async (campaignId: string, batchId: string, useAiVision: boolean) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).finalizeSmartUpload(campaignId, batchId)
      : postJson<SmartImportJobSummary>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/smart-upload/finalize`,
          { batch_id: batchId, use_ai_vision: useAiVision }
        ),

  getSmartJob: async (campaignId: string, batchId: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).getSmartJob(campaignId, batchId)
      : requestJson<SmartImportJobSummary>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/smart-jobs/${encodeURIComponent(batchId)}`
        ),

  discardSmartJob: async (campaignId: string, batchId: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).discardSmartJob(campaignId, batchId)
      : requestJson<{ ok: boolean }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/smart-jobs/${encodeURIComponent(batchId)}`,
          { method: 'DELETE' }
        ),

  commitSmartImport: async (
    campaignId: string,
    payload: { batch_id: string; skip_duplicate: boolean; decisions: SmartCommitDecision[] }
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).commitSmartImport(campaignId, payload)
      : postJson<SmartCommitResult>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/smart-commit`,
          payload
        ),

  smartPreviewUrl: (
    campaignId: string,
    batchId: string,
    itemId: string,
    kind: 'thumb' | 'audio'
  ) =>
    isLocalClipcutMode()
      ? loadedLocalEngineModule?.clipcutLocalEngine.smartPreviewUrl(
          campaignId,
          batchId,
          itemId,
          kind
        ) || ''
      : apiUrl(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/bank/staging/preview?batch_id=${encodeURIComponent(
            batchId
          )}&item_id=${encodeURIComponent(itemId)}&kind=${kind}`
        ),

  // Videos & Auto-Pair
  previewAutoPair: async (
    campaignId: string,
    params: {
      min_detail?: number;
      min_demo?: number;
      rasio_durasi_min?: number;
      wajib_detail_dan_demo?: boolean;
      maks_video?: number | null;
      footage_mode?: FootageMode;
      allow_preflight_override?: boolean;
    }
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).previewAutoPair(campaignId, params)
      : postJson<AutoPairPreview>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/auto-pair/preview`,
          params
        ),

  runAutoPair: async (
    campaignId: string,
    params: {
      min_detail?: number;
      min_demo?: number;
      rasio_durasi_min?: number;
      wajib_detail_dan_demo?: boolean;
      maks_video?: number | null;
      footage_mode?: FootageMode;
      allow_preflight_override?: boolean;
    }
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).runAutoPair(campaignId, params)
      : postJson<{ created: VideoUnitSummary[]; preview: AutoPairPreview }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/auto-pair`,
          params
        ),

  createManualVideo: async (
    campaignId: string,
    payload: {
      title?: string | null;
      vo_entry_id?: string | null;
      detail_entry_ids: string[];
      demo_entry_ids: string[];
      umum_entry_ids: string[];
      notes?: string;
    }
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).createManualVideo(campaignId, payload)
      : postJson<VideoUnitSummary>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos`,
          payload
        ),

  updateVideoMeta: async (
    campaignId: string,
    videoId: string,
    patch: {
      title?: string;
      marked_ready?: boolean;
      strategi_hook?: string;
      strategi_cta?: string;
      gaya_edit?: EditStylePreset;
      hook_text_override?: string | null;
    }
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).updateVideoMeta(campaignId, videoId, patch)
      : patchJson<VideoUnitSummary>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(videoId)}`,
          patch
        ),

  createHookVariants: async (
    campaignId: string,
    videoId: string,
    payload: {
      count?: number;
      variants?: Array<{
        title?: string;
        hook_text_override?: string | null;
        strategi_hook?: string;
        gaya_edit?: EditStylePreset;
      }>;
    }
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).createHookVariants(campaignId, videoId, payload)
      : postJson<{ ok: boolean; created: VideoUnitSummary[] }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(videoId)}/hook-variants`,
          payload
        ),

  reorderVideos: async (campaignId: string, videoIds: string[]) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).reorderVideos(campaignId, videoIds)
      : postJson<{ videos: VideoUnitSummary[] }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/reorder`,
          { video_ids: videoIds }
        ),

  deleteOrReleaseVideo: async (campaignId: string, videoId: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).deleteOrReleaseVideo(campaignId, videoId)
      : requestJson<{ ok: boolean; released_to_bank: number; permanently_consumed: boolean }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(videoId)}`,
          { method: 'DELETE' }
        ),

  getVideoNeighbors: async (campaignId: string, videoId: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).getVideoNeighbors(campaignId, videoId)
      : requestJson<{
          current: VideoUnitSummary;
          prev: VideoUnitSummary | null;
          next: VideoUnitSummary | null;
          next_unready: VideoUnitSummary | null;
          index: number;
          total: number;
        }>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(videoId)}/neighbors`
        ),

  // Manual Editor & Timeline
  getRencana: async (proyekKey: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).getRencana(proyekKey)
      : requestJson<RencanaResponse>(`/api/clipcut/rencana?proyek=${encodeURIComponent(proyekKey)}`),

  uploadEditorMedia: async (
    proyekKey: string,
    jenis: 'audio' | 'video' | 'skrip',
    file: File,
    bucket?: 'detail' | 'demo' | 'umum',
    onProgress?: (pct: number) => void
  ) => {
    if (isLocalClipcutMode()) {
      return (await getLocalEngine()).uploadEditorMedia(proyekKey, jenis, file, bucket, onProgress);
    }
    type MediaUploadRes = { ok: boolean; file: string; ukuran: number };
    const runChunked = () =>
      uploadFileChunked<MediaUploadRes>({
        initEndpoint: '/api/clipcut/media/upload/init',
        initBody: {
          proyek: proyekKey,
          jenis,
          ...(bucket ? { bucket } : {}),
        },
        buildChunkEndpoint: (uploadId, index) =>
          `/api/clipcut/media/upload/chunk?proyek=${encodeURIComponent(proyekKey)}&upload_id=${encodeURIComponent(uploadId)}&index=${index}`,
        finishEndpoint: '/api/clipcut/media/upload/finish',
        buildFinishBody: (uploadId) => ({ proyek: proyekKey, upload_id: uploadId }),
        abortEndpoint: (uploadId) =>
          `/api/clipcut/media/upload/${encodeURIComponent(uploadId)}`,
        file,
        onProgress,
      });

    if (file.size > getUploadChunkConfig().thresholdBytes) {
      return runChunked();
    }

    const q = new URLSearchParams({ proyek: proyekKey, jenis, nama: file.name });
    if (bucket) q.set('bucket', bucket);
    try {
      return await uploadRawFileWithProgress<MediaUploadRes>(
        `/api/clipcut/media/upload?${q.toString()}`,
        file,
        onProgress
      );
    } catch (err: any) {
      if (err?.status === 413) {
        return runChunked();
      }
      throw err;
    }
  },

  deleteEditorMedia: async (proyekKey: string, nama: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).deleteEditorMedia(proyekKey, nama)
      : postJson<{ ok: boolean }>('/api/clipcut/media/hapus', { proyek: proyekKey, nama }),

  saveSkrip: async (proyekKey: string, teks: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).saveSkrip(proyekKey, teks)
      : postJson<{ ok: boolean }>('/api/clipcut/skrip', { proyek: proyekKey, teks }),

  transkripVo: async (proyekKey: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).transkripVo(proyekKey)
      : postJson<{
          ok: boolean;
          teks_transkrip: string;
          sumber: string;
          status: string;
          kemiripan_skrip: number | null;
          peringatan: string | null;
          segmen: Array<{ mulai: number; akhir: number; teks: string; peran_alur?: string }>;
        }>('/api/clipcut/vo/transkrip', { proyek: proyekKey }),

  runAnalisis: async (
    proyekKey: string,
    eksporOtomatis: boolean,
    mesinPerencana: MesinPerencana = 'lama'
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).runAnalisis(proyekKey, eksporOtomatis, mesinPerencana)
      : postJson<{ ok: boolean; waktu_detik: number; output_file: string | null }>(
          '/api/clipcut/analisis',
          {
            proyek: proyekKey,
            ekspor_otomatis: eksporOtomatis,
            mesin_perencana: mesinPerencana,
          }
        ),

  getAnalisisProgress: async (proyekKey: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).getAnalisisProgress(proyekKey)
      : requestJson<{ active: boolean; step: string; pct: number }>(
          `/api/clipcut/analisis/progress?proyek=${encodeURIComponent(proyekKey)}`
        ),

  getKandidat: async (
    proyekKey: string,
    slotIdx: number
  ): Promise<{ alternatif: KandidatItem[]; semua_kandidat: KandidatItem[] }> => {
    if (isLocalClipcutMode()) {
      return (await getLocalEngine()).getKandidat(proyekKey, slotIdx);
    }
    const raw = await requestJson<
      KandidatItem[] | { alternatif?: KandidatItem[]; semua_kandidat?: KandidatItem[] }
    >(`/api/clipcut/kandidat?proyek=${encodeURIComponent(proyekKey)}&slot=${slotIdx}`);
    if (Array.isArray(raw)) {
      return { alternatif: raw, semua_kandidat: raw };
    }
    const alternatif = Array.isArray(raw?.alternatif) ? raw.alternatif : [];
    const semua = Array.isArray(raw?.semua_kandidat) ? raw.semua_kandidat : alternatif;
    return { alternatif, semua_kandidat: semua };
  },

  gantiKlipSlot: async (payload: {
    proyek: string;
    slot_indeks: number;
    video_id: number;
    sumber_mulai: number;
    sumber_durasi?: number | null;
    alasan?: string | null;
    clause_text?: string | null;
    peran_alur?: string | null;
    rejected_video_id?: number | null;
    rejected_video_file?: string | null;
    rejected_event_label?: string | null;
    preferred_video_file?: string | null;
    preferred_tags?: string[];
    preferred_shot_type?: string | null;
  }) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).gantiKlipSlot(payload)
      : postJson<{ ok: boolean }>('/api/clipcut/slot/ganti', payload),

  saveSceneClassOverride: async (
    proyekKey: string,
    payload: {
      video_path: string;
      source_sha256?: string;
      start_sec: number;
      end_sec: number;
      scene_class: 'HOOK' | 'PRODUK_SOLUSI' | 'DETAIL' | 'CTA' | 'BUANG';
      discard_reason?: string;
      note?: string;
    }
  ) =>
    postJson<{ ok: boolean; override?: Record<string, unknown> }>(
      `/api/clipcut/media/scene-class-override?proyek=${encodeURIComponent(proyekKey)}`,
      payload
    ),

  ubahWaktuSlot: async (payload: {
    proyek: string;
    slot_indeks: number;
    sumber_mulai?: number | null;
    durasi?: number | null;
    peran_alur?: string | null;
    boomerang?: boolean | null;
  }) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).ubahWaktuSlot(payload)
      : postJson<{ ok: boolean }>('/api/clipcut/slot/waktu', payload),

  pindahSlot: async (proyek: string, dariIndeks: number, keIndeks: number) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).pindahSlot(proyek, dariIndeks, keIndeks)
      : postJson<{ ok: boolean }>('/api/clipcut/slot/pindah', {
          proyek,
          dari_indeks: dariIndeks,
          ke_indeks: keIndeks,
        }),

  hapusSlot: async (proyek: string, slotIndeks: number) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).hapusSlot(proyek, slotIndeks)
      : postJson<{ ok: boolean }>('/api/clipcut/slot/hapus', { proyek, slot_indeks: slotIndeks }),

  kunciSlot: async (proyek: string, slotIndeks: number, terkunci: boolean) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).kunciSlot(proyek, slotIndeks, terkunci)
      : postJson<{ ok: boolean }>('/api/clipcut/slot/kunci', {
          proyek,
          slot_indeks: slotIndeks,
          terkunci,
        }),

  ubahFramingSlot: async (payload: {
    proyek: string;
    slot_indeks: number;
    manual_zoom: number;
    manual_pan_x: number;
    manual_pan_y: number;
  }) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).ubahFramingSlot(payload)
      : postJson<{ ok: boolean }>('/api/clipcut/slot/framing', payload),

  pisahSlot: async (proyek: string, slotIndeks: number, titikDetikLokal?: number | null) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).pisahSlot(proyek, slotIndeks, titikDetikLokal)
      : postJson<{ ok: boolean; rencana?: Rencana; validasi?: ValidasiResult | null }>(
          '/api/clipcut/slot/pisah',
          {
            proyek,
            slot_indeks: slotIndeks,
            titik_detik_lokal: titikDetikLokal ?? null,
          }
        ),

  restoreRencana: async (
    proyek: string,
    snapshot: {
      slot: any[];
      produk?: Record<string, any>;
      pengaturan?: Record<string, any>;
      overlay?: Record<string, any>;
    }
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).restoreRencana(proyek, snapshot)
      : postJson<{ ok: boolean; rencana?: Rencana; validasi?: ValidasiResult | null }>(
          '/api/clipcut/rencana/restore',
          {
            proyek,
            ...snapshot,
          }
        ),

  auditAndAutoFixQuality: async (proyekKey: string, autoFix = true) => {
    if (isLocalClipcutMode()) {
      return (await getLocalEngine()).auditAndAutoFixQuality(proyekKey, autoFix);
    }
    const [renResp, { auditAndAutoFixLocalRencana }, { validateLocalRencana, tegakkanAntiUlangRencanaLokal }] = await Promise.all([
      requestJson<RencanaResponse>(`/api/clipcut/rencana?proyek=${encodeURIComponent(proyekKey)}`),
      import('../utils/clipcutQualityAudit'),
      import('../utils/clipcutLocalPlanner'),
    ]);
    if (!renResp.rencana) {
      throw new Error('Rencana proyek tidak ditemukan.');
    }
    const audited = auditAndAutoFixLocalRencana({
      rencana: renResp.rencana,
      sourceEntries: [],
      voDuration: renResp.rencana.durasi_audio,
      applyFix: autoFix,
    });
    tegakkanAntiUlangRencanaLokal(audited.rencana);
    const nextValidasi = validateLocalRencana(
      audited.rencana,
      audited.validasiPatch,
      audited.extraIssues
    );
    if (autoFix && audited.fixedCount > 0) {
      await postJson<{ ok: boolean }>('/api/clipcut/rencana/restore', {
        proyek: proyekKey,
        slot: audited.rencana.slot,
        produk: audited.rencana.produk,
        pengaturan: audited.rencana.pengaturan,
        overlay: audited.rencana.overlay as Record<string, any> | undefined,
      }).catch(() => {});
    }
    return {
      ok: true,
      rencana: audited.rencana,
      validasi: nextValidasi,
      fixed_count: audited.fixedCount,
      fixes_applied: audited.fixesApplied,
    };
  },

  simpanOverlay: async (payload: Record<string, any>) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).simpanOverlay(payload)
      : postJson<{ ok: boolean }>('/api/clipcut/overlay', payload),

  renderPreview: async (proyekKey: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).renderPreview(proyekKey)
      : postJson<{ ok: boolean; output_path: string }>('/api/clipcut/preview', { proyek: proyekKey }),

  renderFinal: async (proyekKey: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).renderFinal(proyekKey)
      : postJson<{ ok: boolean; output_path: string }>('/api/clipcut/ekspor', { proyek: proyekKey }),

  // Media Stream & Thumbnail Helpers (resolved locally in Local Mode, or via apiUrl)
  thumbUrl: (proyekKey: string, videoId: number, t: number) =>
    isLocalClipcutMode()
      ? getLocalClipcutThumbUrlSync(proyekKey, videoId, t)
      : apiUrl(
          `/api/clipcut/thumb?proyek=${encodeURIComponent(proyekKey)}&video_id=${encodeURIComponent(
            String(videoId)
          )}&t=${encodeURIComponent(String(t.toFixed(2)))}`
        ),

  videoCoverThumbUrl: (proyekKey: string, bust?: number | string) => {
    if (isLocalClipcutMode()) {
      return getVideoCoverThumbUrl(proyekKey);
    }
    const q = new URLSearchParams({ proyek: proyekKey, t: '0.4' });
    if (bust !== undefined) q.set('_t', String(bust));
    return apiUrl(`/api/clipcut/thumb?${q.toString()}`);
  },

  videoStreamUrl: (
    proyekKey: string,
    jenis: 'preview' | 'final' | 'source' | 'vo' | 'file',
    opts?: {
      videoId?: number;
      file?: string;
      download?: boolean;
      filename?: string;
      bust?: number | string;
      proxy?: boolean;
      version?: number;
    }
  ) => {
    if (isLocalClipcutMode()) {
      return getLocalClipcutStreamUrlSync(proyekKey, jenis, opts);
    }
    const q = new URLSearchParams({ proyek: proyekKey, jenis });
    if (opts?.videoId !== undefined) q.set('video_id', String(opts.videoId));
    if (opts?.file) q.set('file', opts.file);
    if (opts?.download) q.set('download', '1');
    if (opts?.filename) q.set('filename', opts.filename);
    if (opts?.proxy) q.set('proxy', '1');
    if (opts?.version !== undefined) q.set('version', String(opts.version));
    if (opts?.bust !== undefined) q.set('_t', String(opts.bust));
    return apiUrl(`/api/clipcut/video?${q.toString()}`);
  },

  switchVideoVersion: async (campaignId: string, videoId: string, version: number) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).switchVideoVersion(campaignId, videoId, version)
      : postJson<VideoUnitSummary>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(
            videoId
          )}/switch-version`,
          { version }
        ),

  // Export Upload Package & Multi-Platform Export
  exportPackage: async (campaignId: string, videoId: string, platformTarget?: PlatformTarget) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).exportPackage(campaignId, videoId, platformTarget)
      : postJson<ExportPackageMetadata>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(
            videoId
          )}/export-package`,
          platformTarget ? { platform_target: platformTarget } : {}
        ),

  exportPackageCoverUrl: (
    campaignId: string,
    videoId: string,
    platformTarget: PlatformTarget = 'universal'
  ) =>
    isLocalClipcutMode()
      ? getCachedObjectUrlByMediaKey(`cover_${videoId}_${platformTarget}`)
      : apiUrl(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(
            videoId
          )}/export-package/cover?platform=${encodeURIComponent(platformTarget)}`
        ),

  exportPackageDownloadUrl: (
    campaignId: string,
    videoId: string,
    platformTarget: PlatformTarget = 'universal'
  ) =>
    isLocalClipcutMode()
      ? `localclipcut://zip/package/${encodeURIComponent(campaignId)}/${encodeURIComponent(videoId)}/${encodeURIComponent(platformTarget)}`
      : apiUrl(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(
            videoId
          )}/export-package/download?platform=${encodeURIComponent(platformTarget)}`
        ),

  exportMultiPlatform: async (
    campaignId: string,
    videoId: string,
    platforms: Array<Exclude<PlatformTarget, 'universal'>>
  ) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).exportMultiPlatform(campaignId, videoId, platforms)
      : postJson<MultiPlatformExportResult>(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(
            videoId
          )}/export-multi-platform`,
          { platforms }
        ),

  exportMultiPlatformDownloadUrl: (campaignId: string, videoId: string) =>
    isLocalClipcutMode()
      ? `localclipcut://zip/multi/${encodeURIComponent(campaignId)}/${encodeURIComponent(videoId)}`
      : apiUrl(
          `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(
            videoId
          )}/export-multi-platform/download`
        ),

  campaignDownloadAllUrl: (campaignId: string) =>
    isLocalClipcutMode()
      ? `localclipcut://zip/campaign/${encodeURIComponent(campaignId)}`
      : apiUrl(`/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/download-all`),

  prepareAllZipDownload: async (
    campaignId: string,
    fallbackFilename?: string
  ): Promise<{ url: string; filename: string }> => {
    if (isLocalClipcutMode()) {
      return (await getLocalEngine()).prepareCampaignOutputsZipDownload(campaignId);
    }
    return {
      url: apiUrl(`/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/download-all`),
      filename: fallbackFilename || `${campaignId}.zip`,
    };
  },

  prepareSelectedZipDownload: async (
    campaignId: string,
    videoIds: string[]
  ): Promise<{ url: string; filename: string }> => {
    if (isLocalClipcutMode()) {
      return (await getLocalEngine()).prepareCampaignOutputsZipDownload(campaignId, videoIds);
    }
    const res = await postJson<{
      ok: boolean;
      filename: string;
      video_count: number;
      download_url: string;
    }>(
      `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/download-selected-zip?prepare=1`,
      { video_ids: videoIds }
    );
    return {
      url: apiUrl(res.download_url),
      filename: res.filename,
    };
  },

  campaignBackupZipUrl: (campaignId: string) =>
    isLocalClipcutMode()
      ? `localclipcut://zip/backup/${encodeURIComponent(campaignId)}`
      : apiUrl(`/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/backup-zip`),

  // Queue
  queueStreamUrl: () => (isLocalClipcutMode() ? '' : apiUrl('/api/clipcut/queue/stream')),

  getQueue: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).getQueue()
      : requestJsonGetCached<QueueState>('/api/clipcut/queue', 1800),

  enqueueCampaign: async (
    campaignId: string,
    mode: QueueMode,
    videoIds?: string[] | null,
    autoStart = true,
    prioritize = false,
    qualityOverride?: RenderQualityPreset | null,
    allowPreflightOverride = false,
    mesinPerencana?: MesinPerencana
  ) => {
    // Tanpa argumen eksplisit, baca saklar tersimpan proyek ini agar
    // jalur generate mana pun tidak diam-diam memakai mesin lama.
    const mesin = mesinPerencana || bacaMesinPerencana(campaignId);
    return isLocalClipcutMode()
      ? (await getLocalEngine()).enqueueCampaign(
          campaignId,
          mode,
          videoIds,
          autoStart,
          prioritize,
          qualityOverride,
          allowPreflightOverride,
          mesin
        )
      : postJson<{ added: any[]; skipped_duplicates: string[]; state: QueueState }>(
          '/api/clipcut/queue/enqueue',
          {
            campaign_id: campaignId,
            mode,
            video_ids: videoIds ?? null,
            auto_start: autoStart,
            prioritize,
            mesin_perencana: mesin,
            ...(qualityOverride ? { quality_override: qualityOverride } : {}),
            ...(allowPreflightOverride ? { allow_preflight_override: true } : {}),
          }
        );
  },

  enqueueSingle: async (
    proyekKey: string,
    mode: QueueMode,
    meta?: Partial<{
      campaign_id: string;
      campaign_title: string;
      video_id: string;
      video_title: string;
      prioritize: boolean;
      quality_override: RenderQualityPreset | null;
      mesin_perencana: MesinPerencana;
    }>
  ) => {
    const mesin =
      meta?.mesin_perencana || bacaMesinPerencana(meta?.campaign_id);
    const metaMesin = { ...meta, mesin_perencana: mesin };
    return isLocalClipcutMode()
      ? (await getLocalEngine()).enqueueSingle(proyekKey, mode, metaMesin)
      : postJson<{ added: any[]; skipped_duplicates: string[]; state: QueueState }>(
          '/api/clipcut/queue/enqueue',
          {
            mode,
            auto_start: true,
            prioritize: Boolean(meta?.prioritize),
            mesin_perencana: mesin,
            ...(meta?.quality_override ? { quality_override: meta.quality_override } : {}),
            items: [{ proyek_key: proyekKey, ...metaMesin, mode }],
          }
        );
  },

  startQueue: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).startQueue()
      : postJson<QueueState>('/api/clipcut/queue/start'),
  pauseQueue: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).pauseQueue()
      : postJson<QueueState>('/api/clipcut/queue/pause'),
  retryQueue: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).retryQueue()
      : postJson<QueueState>('/api/clipcut/queue/retry'),
  retryQueueJob: async (jobId: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).retryQueueJob(jobId)
      : postJson<QueueState>(`/api/clipcut/queue/jobs/${encodeURIComponent(jobId)}/retry`),
  clearQueue: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).clearQueue()
      : postJson<QueueState>('/api/clipcut/queue/clear'),
  setAntiSleep: async (enabled: boolean) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).setAntiSleep(enabled)
      : postJson<QueueState>('/api/clipcut/queue/anti-sleep', { enabled }),

  moveQueueJob: async (jobId: string, direction: 'up' | 'down' | 'top') =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).moveQueueJob(jobId, direction)
      : postJson<QueueState>(`/api/clipcut/queue/jobs/${encodeURIComponent(jobId)}/move`, {
          direction,
        }),

  deleteQueueJob: async (jobId: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).deleteQueueJob(jobId)
      : requestJson<QueueState>(`/api/clipcut/queue/jobs/${encodeURIComponent(jobId)}`, {
          method: 'DELETE',
        }),

  // Studio Settings & Directory Browser
  getStudioSettings: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).getStudioSettings()
      : requestJson<StudioSettingsInfo>('/api/clipcut/settings/studio'),

  saveStudioSettings: async (payload: {
    output_dir?: string;
    reset_dir?: boolean;
    output_naming_format?: OutputNamingFormat;
    render_quality_preset?: RenderQualityPreset;
    jumlah_worker_render?: number;
    brand_kit?: Partial<BrandKitSettings>;
  }) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).saveStudioSettings(payload)
      : postJson<{ ok: boolean; output_dir: string; is_custom: boolean }>(
          '/api/clipcut/settings/studio',
          payload
        ),

  listDirectories: async (dirPath?: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).listDirectories()
      : requestJson<DirectoryListResponse>(
          `/api/clipcut/settings/directories${dirPath ? `?path=${encodeURIComponent(dirPath)}` : ''}`
        ),

  browseNativeDir: async () =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).browseNativeDir()
      : postJson<{ cancelled: boolean; unsupported_native?: boolean; path: string | null }>(
          '/api/clipcut/settings/output-dir/browse'
        ),

  openOutputDir: async (outputDir?: string) =>
    isLocalClipcutMode()
      ? (await getLocalEngine()).openOutputDir()
      : postJson<{ ok: boolean; headless?: boolean; path: string; message?: string }>(
          '/api/clipcut/settings/output-dir/open',
          { output_dir: outputDir }
        ),
};
