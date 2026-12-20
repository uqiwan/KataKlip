/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { ProductBrief, GenerationConfig, ScriptItem } from '../src/types/index.ts';
import {
  buildAntiDuplicatePromptSummary,
  type PreviousWaveContext,
} from '../shared/projectHierarchy.ts';
import type { ScrapedPageResult } from './ssrf.ts';
import { STATIC_AFFILIATE_SYSTEM_PROMPT } from '../src/utils/constants.ts';
import {
  sanitizeCrossPlatformText,
  getTargetWordsForDuration,
  createBatchTasks,
  getAssignedAngles,
  runWithConcurrency,
  extractCompletedJsonObjects,
  normalizeRawScripts,
  extractScriptsFromRawText,
  buildFallbackScript,
  buildBatchUserPrompt,
  buildRefineScriptPrompt,
  buildRefinedScriptFromRaw,
  buildScriptExtrasPrompt,
  postProcessScriptExtra,
  postProcessScriptOverlayResult,
  buildProductExtractionPrompt,
  finalizeProductBrief,
} from '../src/utils/scriptHelpers.ts';
import {
  buildTeleprompterFormatPrompt,
  parseTeleprompterFormatResponse,
} from '../src/utils/prompterFormatter.ts';

import {
  SUPPORTED_GOOGLE_MODELS,
  GEMINI_MODEL,
  CANDIDATE_MODELS,
  resolveOrderedModelList,
  isGeminiQuotaError,
  isGeminiInvalidKeyError,
  isGeminiProxyDisabledError,
  normalizePreferredModel,
  parseApiKeys,
  cleanSingleKey,
  safeHeaderValue,
} from '../src/utils/apiKeys.ts';

export {
  SUPPORTED_GOOGLE_MODELS,
  GEMINI_MODEL,
  CANDIDATE_MODELS,
  normalizePreferredModel,
  parseApiKeys,
  cleanSingleKey,
  safeHeaderValue,
  sanitizeCrossPlatformText,
  normalizeRawScripts,
  extractCompletedJsonObjects,
  extractScriptsFromRawText,
};

const aiClientsCache = new Map<string, GoogleGenAI>();

type AiClientLike = Pick<GoogleGenAI, 'models'>;
let testAiClientResolver: ((apiKey: string) => AiClientLike) | null = null;

export function setAiClientResolverForTesting(resolver: ((apiKey: string) => AiClientLike) | null): void {
  testAiClientResolver = resolver;
  if (!resolver) {
    aiClientsCache.clear();
  }
}

function getAiClient(apiKey: string): AiClientLike {
  if (testAiClientResolver) {
    return testAiClientResolver(apiKey);
  }
  const cleanKey = cleanSingleKey(apiKey);
  const safeVal = safeHeaderValue(cleanKey);
  const cached = aiClientsCache.get(safeVal);
  if (cached) {
    return cached;
  }
  const client = safeVal.startsWith('ya29.')
    ? new GoogleGenAI({
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
            Authorization: `Bearer ${safeVal}`,
          },
        },
      })
    : new GoogleGenAI({
        apiKey: safeVal,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
  // Prevent unbounded cache growth
  if (aiClientsCache.size > 20) {
    const first = aiClientsCache.keys().next().value;
    if (first) aiClientsCache.delete(first);
  }
  aiClientsCache.set(safeVal, client);
  return client;
}


/**
 * Verifikasi cepat API Key Google AI Studio (mendukung banyak kunci sekaligus).
 * Menguji kunci secara efisien dan responsif tanpa antrean panjang.
 */
export async function testGeminiApiKey(
  apiKey: string,
  preferredModel?: string
): Promise<{ valid: boolean; count?: number; error?: string }> {
  const keys = parseApiKeys(apiKey);
  if (keys.length === 0) {
    return { valid: false, error: 'Harap masukkan minimal satu API Key yang valid dari Google AI Studio.' };
  }

  // Model prioritization: Model yang dipilih pengguna diuji terlebih dahulu (maks 2 model sampel)
  const testModels = resolveOrderedModelList(preferredModel).slice(0, 2);

  let validCount = 0;
  let lastError: any;

  // Uji cepat kunci pertama terlebih dahulu untuk konfirmasi instan
  const sampleKeys = keys.slice(0, Math.min(2, keys.length));
  for (const singleKey of sampleKeys) {
    for (const model of testModels) {
      let pingTimer: NodeJS.Timeout | undefined;
      try {
        const testAi = getAiClient(singleKey);
        await Promise.race([
          testAi.models.generateContent({
            model,
            contents: 'Ping',
          }),
          new Promise((_, reject) => {
            pingTimer = setTimeout(() => reject(new Error('TIMEOUT_PING')), 5000);
          }),
        ]);
        if (pingTimer) clearTimeout(pingTimer);
        validCount++;
        break; // Kunci ini valid, lanjut ke kunci berikutnya
      } catch (err: any) {
        if (pingTimer) clearTimeout(pingTimer);
        lastError = err;
        const rawMsg = err?.message || '';
        if (isGeminiProxyDisabledError(err)) {
          try {
            const testAi = getAiClient(singleKey);
            const stream = await testAi.models.generateContentStream({
              model,
              contents: 'Ping',
            });
            for await (const _chunk of stream) {
              break;
            }
            validCount++;
            break;
          } catch (streamErr: any) {
            lastError = streamErr;
          }
        }
        if (
          rawMsg.includes('API_KEY_INVALID') ||
          rawMsg.includes('API key not valid') ||
          rawMsg.includes('PERMISSION_DENIED')
        ) {
          // Kunci ini tidak valid, hentikan perulangan model untuk kunci ini
          break;
        }
        continue;
      }
    }
  }

  if (validCount > 0) {
    return { valid: true, count: keys.length };
  }

  // Jika generateContent mengalami timeout atau antrean server sementara,
  // lakukan pengecekan ringan via endpoint resmi model list Google
  try {
    const directRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanSingleKey(keys[0]))}`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (directRes.ok) {
      return { valid: true, count: keys.length };
    }
    const errObj = await directRes.json().catch(() => null);
    if (errObj?.error?.message) {
      return { valid: false, error: errObj.error.message };
    }
  } catch {}

  let errorText = lastError?.message || 'Gagal memverifikasi API Key.';
  if (errorText.includes('TIMEOUT_PING')) {
    // Model sedang dingin atau sibuk, tetapi format API Key valid
    return { valid: true, count: keys.length };
  }

  try {
    if (typeof errorText === 'string' && errorText.startsWith('{')) {
      const parsed = JSON.parse(errorText);
      if (parsed.error?.message) {
        errorText = parsed.error.message;
      }
    }
  } catch {}

  return { valid: false, error: errorText };
}

/**
 * Menyesuaikan parameter config Gemini secara aman per model sesuai spesifikasi @google/genai.
 */
export function buildModelRequestConfig(
  modelName: string,
  rawConfig: any,
  abortSignal?: AbortSignal
): Record<string, any> {
  const baseConfig: Record<string, any> = rawConfig ? { ...rawConfig } : {};
  if (baseConfig.thinkingConfig) {
    baseConfig.thinkingConfig = { ...baseConfig.thinkingConfig };
    if ('thinkingBudget' in baseConfig.thinkingConfig) {
      delete baseConfig.thinkingConfig.thinkingBudget;
    }
  }

  if (modelName.startsWith('gemini-4-')) {
    delete baseConfig.temperature;
    delete baseConfig.topP;
    delete baseConfig.topK;
    delete baseConfig.candidateCount;
    const requestedLevel = baseConfig.thinkingConfig?.thinkingLevel;
    baseConfig.thinkingConfig = {
      thinkingLevel:
        requestedLevel && requestedLevel !== ThinkingLevel.MINIMAL
          ? requestedLevel
          : ThinkingLevel.LOW,
    };
  } else if (
    (modelName.includes('3.1-flash-lite') || modelName.includes('gemini-3')) &&
    !modelName.includes('transcribe') &&
    !modelName.includes('-tts')
  ) {
    if (!baseConfig.thinkingConfig) {
      baseConfig.thinkingConfig = {
        thinkingLevel: modelName.includes('flash-lite') ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
      };
    }
  } else {
    // Rolling aliases (*-latest) atau model non-3/4 bisa menolak thinkingLevel
    delete baseConfig.thinkingConfig;
  }

  if (abortSignal) {
    baseConfig.abortSignal = abortSignal;
  }

  return baseConfig;
}

// Index rotasi global untuk membagi beban (load balance) secara merata ke seluruh API Key aktif
let globalKeyRotationIndex = 0;

// Tracker untuk melacak kunci yang sedang mengalami kehabisan kuota dengan cooldown 5 menit
const quotaExhaustedTracker = new Map<string, number>();
const QUOTA_COOLDOWN_MS = 5 * 60 * 1000;

// Tracker untuk melacak kunci/proxy yang menolak generateContent (PROXY_GENERATION_DISABLED) selama 10 menit
const proxyUnaryDisabledTracker = new Map<string, number>();
const PROXY_DISABLED_COOLDOWN_MS = 10 * 60 * 1000;

export function clearGeminiRuntimeTrackersForTesting(): void {
  quotaExhaustedTracker.clear();
  proxyUnaryDisabledTracker.clear();
}

/**
 * Menjalankan panggilan Gemini generateContent dengan rotasi multi-API Key aktif (Round-Robin)
 * dan failover model terdepan:
 * 1. gemini-3.1-flash-lite (Bawaan utama, ultra cepat)
 * 2. gemini-flash-lite-latest (Alternatif ke-2, stabil & ringan)
 * 3. gemini-4-hydrogen (Alternatif ke-3, kapasitas & penalaran)
 * 4. gemini-flash-latest (Cadangan terakhir)
 *
 * Seluruh API Key yang dimasukkan pengguna aktif bersamaan dan bergantian secara merata (Load Balancing),
 * bukan sekadar "cadangan pasif". Jika ada satu kunci yang kehabisan token (429/quota), sistem langsung
 * beralih seketika ke kunci aktif lainnya tanpa membuang waktu.
 */
export async function callGeminiWithRetry(
  options: any,
  customApiKey?: string | string[],
  timeoutPerCallMs = 18000,
  candidateBaseModels?: readonly string[],
  allowStreamFallback = true,
  signal?: AbortSignal
): Promise<any> {
  if (signal?.aborted) {
    const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
    abortErr.name = 'AbortError';
    throw abortErr;
  }
  let rawKeys: string[] = [];

  if (Array.isArray(customApiKey)) {
    rawKeys = customApiKey.flatMap((k) => parseApiKeys(k));
  } else if (typeof customApiKey === 'string') {
    rawKeys = parseApiKeys(customApiKey);
  }

  // Fallback ke process.env jika tidak ada custom key
  if (rawKeys.length === 0 && typeof process !== 'undefined' && process.env?.GEMINI_API_KEY) {
    rawKeys = parseApiKeys(process.env.GEMINI_API_KEY);
  }

  if (rawKeys.length === 0) {
    const noKeyErr: any = new Error(
      'API Key Google AI Studio belum diatur. Silakan atur API Key Anda di menu profil kanan atas.'
    );
    noKeyErr.isMissingKey = true;
    noKeyErr.status = 401;
    throw noKeyErr;
  }

  const totalKeys = rawKeys.length;
  // Urutkan kunci dengan round-robin aktif agar semua kunci berpartisipasi merata
  const startIdx = (globalKeyRotationIndex++) % totalKeys;
  const orderedKeys: { key: string; originalIndex: number }[] = [];
  for (let i = 0; i < totalKeys; i++) {
    const idx = (startIdx + i) % totalKeys;
    orderedKeys.push({ key: rawKeys[idx], originalIndex: idx });
  }

  const candidateModels = resolveOrderedModelList(options.model, candidateBaseModels);

  const now = Date.now();
  // Jika seluruh kunci sedang dalam cooldown, bersihkan tracker agar tidak memblokir pengguna
  const allInCooldown = totalKeys > 1 && orderedKeys.every(({ key }) => {
    const until = quotaExhaustedTracker.get(key);
    return Boolean(until && now < until);
  });
  if (allInCooldown) {
    quotaExhaustedTracker.clear();
  }

  // Jika seluruh kunci sudah terbukti menolak unary generateContent (PROXY_GENERATION_DISABLED),
  // langsung lewati ke jalur generateContentStream tanpa membuang waktu/timeout
  if (
    allowStreamFallback &&
    orderedKeys.every(({ key }) => {
      const disabledUntil = proxyUnaryDisabledTracker.get(key);
      return Boolean(disabledUntil && now < disabledUntil);
    })
  ) {
    const streamTimeoutMs = Math.max(timeoutPerCallMs, 65000);
    const streamedText = await callGeminiStreamWithRetry(
      options,
      customApiKey,
      undefined,
      streamTimeoutMs,
      {
        signal,
        firstChunkTimeoutMs: Math.min(45000, Math.max(25000, Math.round(streamTimeoutMs * 0.65))),
        idleChunkTimeoutMs: 30000,
      },
      candidateBaseModels,
      false
    );
    return { text: streamedText };
  }

  let lastError: any;
  let keysExhaustedQuotaCount = 0;
  let keysTriedCount = 0;
  let sawProxyDisabledError = false;

  // LOOP UTAMA: Rotasi antar-kunci API pengguna (Aktif Berputar / Round-Robin)
  for (const { key: currentKey, originalIndex } of orderedKeys) {
    if (signal?.aborted) {
      const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    // Cek cooldown hanya jika bukan seluruh kunci yang cooldown
    const exhaustedUntil = quotaExhaustedTracker.get(currentKey);
    if (exhaustedUntil && now < exhaustedUntil && totalKeys > 1) {
      keysExhaustedQuotaCount++;
      continue;
    }

    keysTriedCount++;
    const client = getAiClient(currentKey);
    let keyQuotaExhaustedAllModels = true;

    for (const modelName of candidateModels) {
      if (signal?.aborted) {
        const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      let timeoutTimer: NodeJS.Timeout | undefined;
      const attemptAbort = new AbortController();
      const onParentAbort = () => attemptAbort.abort();
      signal?.addEventListener('abort', onParentAbort, { once: true });
      try {
        const baseConfig = buildModelRequestConfig(modelName, options.config, attemptAbort.signal);
        const payload = { ...options, model: modelName, config: baseConfig };

        // Eksekusi generateContent dengan fallback config otomatis untuk 400 / 503
        const generatePromise = (async () => {
          try {
            return await client.models.generateContent(payload);
          } catch (callErr: any) {
            if (attemptAbort.signal.aborted || isGeminiProxyDisabledError(callErr)) {
              throw callErr;
            }
            const callMsg = callErr?.message || '';
            if (
              (callMsg.includes('thinkingConfig') ||
                callMsg.includes('thinking_config') ||
                callMsg.includes('thinkingLevel') ||
                callMsg.includes('thinkingBudget') ||
                callMsg.includes('temperature')) &&
              payload.config
            ) {
              const fallbackConfig = { ...payload.config };
              delete fallbackConfig.thinkingConfig;
              delete fallbackConfig.temperature;
              return await client.models.generateContent({ ...payload, config: fallbackConfig });
            }
            if (
              (callErr?.status === 503 || callMsg.includes('503') || callMsg.includes('high demand') || callErr?.status === 400) &&
              payload.config?.responseMimeType
            ) {
              const fallbackConfig = { ...payload.config };
              delete fallbackConfig.responseMimeType;
              return await client.models.generateContent({ ...payload, config: fallbackConfig });
            }
            throw callErr;
          }
        })();

        const timeoutPromise = new Promise((_, reject) => {
          timeoutTimer = setTimeout(() => {
            attemptAbort.abort();
            const timeoutErr: any = new Error(`Model ${modelName} melebihi batas waktu respon.`);
            timeoutErr.status = 504;
            reject(timeoutErr);
          }, timeoutPerCallMs);
        });

        const result: any = await Promise.race([generatePromise, timeoutPromise]);
        if (timeoutTimer) clearTimeout(timeoutTimer);
        signal?.removeEventListener('abort', onParentAbort);

        // Jika berhasil, bersihkan tracker kuota kunci ini jika sebelumnya pernah tercatat
        quotaExhaustedTracker.delete(currentKey);
        proxyUnaryDisabledTracker.delete(currentKey);

        if (totalKeys > 1) {
          console.info(
            `[Gemini Multi-Key Sukses] Kunci aktif #${originalIndex + 1}/${totalKeys} berhasil memproses dengan ${modelName}`
          );
        } else if (modelName !== candidateModels[0]) {
          console.info(`[Gemini Failover Berhasil] Sukses dengan model alternatif ${modelName}`);
        }
        return result;
      } catch (err: any) {
        if (timeoutTimer) clearTimeout(timeoutTimer);
        signal?.removeEventListener('abort', onParentAbort);
        if (signal?.aborted) {
          const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        lastError = err;
        const msg = err?.message || '';

        if (isGeminiProxyDisabledError(err)) {
          keyQuotaExhaustedAllModels = false;
          sawProxyDisabledError = true;
          proxyUnaryDisabledTracker.set(currentKey, Date.now() + PROXY_DISABLED_COOLDOWN_MS);
          console.warn(
            `[Gemini Proxy Notice] Kunci #${originalIndex + 1}/${totalKeys} menolak generateContent (${modelName}), menghentikan percobaan unary untuk kunci ini...`
          );
          break;
        }

        const isQuota =
          err?.status === 429 ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('quota') ||
          msg.includes('Quota exceeded') ||
          msg.includes('rate limit');

        const isInvalid =
          msg.includes('API_KEY_INVALID') ||
          msg.includes('API key not valid') ||
          msg.includes('PERMISSION_DENIED');

        if (isQuota) {
          console.warn(
            `[Gemini Key Quota] API Key #${originalIndex + 1}/${totalKeys} kuota habis pada ${modelName}. Mencoba model alternatif atau kunci berikutnya...`
          );
          // Coba model berikutnya dulu pada kunci yang sama karena kuotanya terpisah
          continue;
        }

        if (isInvalid) {
          keyQuotaExhaustedAllModels = false;
          console.warn(
            `[Gemini Key Invalid] API Key #${originalIndex + 1}/${totalKeys} tidak valid/ditolak. Beralih ke kunci berikutnya...`
          );
          break;
        }

        // Jika kendala adalah 503 (high demand) atau timeout, failover ke model berikutnya pada kunci yang sama
        keyQuotaExhaustedAllModels = false;
        const statusDesc =
          err?.status === 503
            ? 'Beban antrean tinggi (503)'
            : String(err?.status || 'Kendala respon');
        console.info(
          `[Model Failover] Kunci #${originalIndex + 1}: ${modelName} (${statusDesc}), beralih ke model alternatif...`
        );
        continue;
      }
    }

    if (keyQuotaExhaustedAllModels) {
      keysExhaustedQuotaCount++;
      quotaExhaustedTracker.set(currentKey, Date.now() + QUOTA_COOLDOWN_MS);
    }
  }

  // HANYA JIKA SELURUH KUNCI TERBUKTI HABIS KUOTANYA (100% dari totalKeys):
  if (keysExhaustedQuotaCount >= totalKeys && totalKeys > 0) {
    const quotaExhaustedErr: any = new Error(
      `TOKEN_QUOTA_EXHAUSTED: Token/kuota dari seluruh ${totalKeys} API Key Google Anda telah mencapai batas. Harap masukkan atau ganti dengan API Key Google AI Studio baru yang masih memiliki kuota untuk melanjutkan.`
    );
    quotaExhaustedErr.isQuotaExhausted = true;
    quotaExhaustedErr.status = 429;
    throw quotaExhaustedErr;
  }

  // Fallback otomatis ke jalur generateContentStream jika lingkungan/proxy menolak generateContent
  if (allowStreamFallback && (sawProxyDisabledError || (lastError && isGeminiProxyDisabledError(lastError)))) {
    console.warn('[Gemini Fallback] generateContent ditolak proxy, beralih otomatis ke generateContentStream...');
    const streamTimeoutMs = Math.max(timeoutPerCallMs, 65000);
    const streamedText = await callGeminiStreamWithRetry(
      options,
      customApiKey,
      undefined,
      streamTimeoutMs,
      {
        signal,
        firstChunkTimeoutMs: Math.min(45000, Math.max(25000, Math.round(streamTimeoutMs * 0.65))),
        idleChunkTimeoutMs: 30000,
      },
      candidateBaseModels,
      false
    );
    return { text: streamedText };
  }

  throw lastError;
}

/**
 * Menjalankan panggilan Gemini generateContentStream dengan rotasi multi-API Key dan failover model terdepan.
 * Mengalirkan potongan teks langsung ke callback onChunk secara real-time (Time to First Token 1-2 detik).
 */
export async function callGeminiStreamWithRetry(
  options: any,
  customApiKey?: string | string[],
  onChunk?: (text: string) => void,
  timeoutPerCallMs = 45000,
  callbacks?: {
    onAttemptStart?: () => void;
    signal?: AbortSignal;
    firstChunkTimeoutMs?: number;
    idleChunkTimeoutMs?: number;
  },
  candidateBaseModels?: readonly string[],
  allowUnaryFallback = true
): Promise<string> {
  let rawKeys: string[] = [];

  if (Array.isArray(customApiKey)) {
    rawKeys = customApiKey.flatMap((k) => parseApiKeys(k));
  } else if (typeof customApiKey === 'string') {
    rawKeys = parseApiKeys(customApiKey);
  }

  // Fallback ke process.env jika tidak ada custom key
  if (rawKeys.length === 0 && typeof process !== 'undefined' && process.env?.GEMINI_API_KEY) {
    rawKeys = parseApiKeys(process.env.GEMINI_API_KEY);
  }

  if (rawKeys.length === 0) {
    const noKeyErr: any = new Error(
      'API Key Google AI Studio belum diatur. Silakan atur API Key Anda di menu profil kanan atas.'
    );
    noKeyErr.isMissingKey = true;
    noKeyErr.status = 401;
    throw noKeyErr;
  }

  const totalKeys = rawKeys.length;
  const startIdx = (globalKeyRotationIndex++) % totalKeys;
  const orderedKeys: { key: string; originalIndex: number }[] = [];
  for (let i = 0; i < totalKeys; i++) {
    const idx = (startIdx + i) % totalKeys;
    orderedKeys.push({ key: rawKeys[idx], originalIndex: idx });
  }

  const candidateModels = resolveOrderedModelList(options.model, candidateBaseModels);

  const now = Date.now();
  const allInCooldown = totalKeys > 1 && orderedKeys.every(({ key }) => {
    const until = quotaExhaustedTracker.get(key);
    return Boolean(until && now < until);
  });
  if (allInCooldown) {
    quotaExhaustedTracker.clear();
  }

  const firstChunkTimeoutMs = callbacks?.firstChunkTimeoutMs ?? 16000;
  const idleChunkTimeoutMs = callbacks?.idleChunkTimeoutMs ?? 20000;
  let lastError: any;
  let keysExhaustedQuotaCount = 0;
  let sawProxyDisabledError = false;

  for (const { key: currentKey, originalIndex } of orderedKeys) {
    if (callbacks?.signal?.aborted) {
      const abortErr: any = new Error('STREAM_ABORTED_BY_CLIENT');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const exhaustedUntil = quotaExhaustedTracker.get(currentKey);
    if (exhaustedUntil && now < exhaustedUntil && totalKeys > 1) {
      keysExhaustedQuotaCount++;
      continue;
    }

    const client = getAiClient(currentKey);
    let keyQuotaExhaustedAllModels = true;

    for (const modelName of candidateModels) {
      if (callbacks?.signal?.aborted) {
        const abortErr: any = new Error('STREAM_ABORTED_BY_CLIENT');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      let totalTimer: NodeJS.Timeout | undefined;
      let stallTimer: NodeJS.Timeout | undefined;
      const attemptAbort = new AbortController();
      const onParentAbort = () => attemptAbort.abort();
      callbacks?.signal?.addEventListener('abort', onParentAbort, { once: true });

      try {
        callbacks?.onAttemptStart?.();
        const baseConfig = buildModelRequestConfig(modelName, options.config, attemptAbort.signal);
        const payload = { ...options, model: modelName, config: baseConfig };

        let rejectTimeout: ((err: any) => void) | null = null;
        const timeoutPromise = new Promise<string>((_, reject) => {
          rejectTimeout = reject;
          totalTimer = setTimeout(() => {
            attemptAbort.abort();
            const timeoutErr: any = new Error(`Model ${modelName} stream timeout.`);
            timeoutErr.status = 504;
            reject(timeoutErr);
          }, timeoutPerCallMs);

          stallTimer = setTimeout(() => {
            attemptAbort.abort();
            const ttftErr: any = new Error(`Model ${modelName} first-chunk timeout.`);
            ttftErr.status = 504;
            reject(ttftErr);
          }, firstChunkTimeoutMs);
        });

        const resetIdleTimer = () => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(() => {
            attemptAbort.abort();
            const idleErr: any = new Error(`Model ${modelName} stream stalled.`);
            idleErr.status = 504;
            rejectTimeout?.(idleErr);
          }, idleChunkTimeoutMs);
        };

        const streamPromise = (async () => {
          let accumulated = '';
          let responseStream;
          try {
            responseStream = await client.models.generateContentStream(payload);
          } catch (initErr: any) {
            if (attemptAbort.signal.aborted || isGeminiProxyDisabledError(initErr)) {
              throw initErr;
            }
            const initMsg = initErr?.message || '';
            if (
              (initMsg.includes('thinkingConfig') ||
                initMsg.includes('thinking_config') ||
                initMsg.includes('thinkingLevel') ||
                initMsg.includes('thinkingBudget') ||
                initMsg.includes('temperature')) &&
              payload.config
            ) {
              const fallbackConfig = { ...payload.config };
              delete fallbackConfig.thinkingConfig;
              delete fallbackConfig.temperature;
              responseStream = await client.models.generateContentStream({
                ...payload,
                config: fallbackConfig,
              });
            } else if (
              (initErr?.status === 503 || initMsg.includes('503') || initMsg.includes('high demand') || initErr?.status === 400) &&
              payload.config?.responseMimeType
            ) {
              const fallbackConfig = { ...payload.config };
              delete fallbackConfig.responseMimeType;
              responseStream = await client.models.generateContentStream({
                ...payload,
                config: fallbackConfig,
              });
            } else {
              throw initErr;
            }
          }

          for await (const chunk of responseStream) {
            if (attemptAbort.signal.aborted) break;
            const hasCandidates = Array.isArray((chunk as any)?.candidates) && (chunk as any).candidates.length > 0;
            const chunkText = chunk.text;
            if (chunkText || hasCandidates) {
              resetIdleTimer();
            }
            if (chunkText) {
              accumulated += chunkText;
              if (onChunk) {
                try {
                  onChunk(chunkText);
                } catch {
                  // callback error ignored
                }
              }
            }
          }
          return accumulated;
        })();

        const fullText = await Promise.race([streamPromise, timeoutPromise]);
        if (totalTimer) clearTimeout(totalTimer);
        if (stallTimer) clearTimeout(stallTimer);
        callbacks?.signal?.removeEventListener('abort', onParentAbort);

        quotaExhaustedTracker.delete(currentKey);
        return fullText;
      } catch (err: any) {
        if (totalTimer) clearTimeout(totalTimer);
        if (stallTimer) clearTimeout(stallTimer);
        attemptAbort.abort();
        callbacks?.signal?.removeEventListener('abort', onParentAbort);

        if (callbacks?.signal?.aborted) {
          throw err;
        }

        lastError = err;
        const msg = err?.message || '';

        if (isGeminiProxyDisabledError(err)) {
          keyQuotaExhaustedAllModels = false;
          sawProxyDisabledError = true;
          break;
        }

        const isQuota =
          err?.status === 429 ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('quota') ||
          msg.includes('Quota exceeded') ||
          msg.includes('rate limit');

        const isInvalid =
          msg.includes('API_KEY_INVALID') ||
          msg.includes('API key not valid') ||
          msg.includes('PERMISSION_DENIED');

        if (isQuota) {
          console.warn(
            `[Gemini Stream Quota] Kunci #${originalIndex + 1}/${totalKeys} kuota habis pada ${modelName}. Failover...`
          );
          continue;
        }

        if (isInvalid) {
          keyQuotaExhaustedAllModels = false;
          console.warn(
            `[Gemini Stream Invalid Key] Kunci #${originalIndex + 1}/${totalKeys} ditolak. Beralih kunci...`
          );
          break;
        }

        keyQuotaExhaustedAllModels = false;
        console.info(
          `[Stream Model Failover] Kunci #${originalIndex + 1}: ${modelName} (${msg || err?.status || 'error'}), mencoba model berikutnya...`
        );
        continue;
      }
    }

    if (keyQuotaExhaustedAllModels) {
      keysExhaustedQuotaCount++;
      quotaExhaustedTracker.set(currentKey, Date.now() + QUOTA_COOLDOWN_MS);
    }
  }

  if (keysExhaustedQuotaCount >= totalKeys && totalKeys > 0) {
    const quotaExhaustedErr: any = new Error(
      `TOKEN_QUOTA_EXHAUSTED: Token/kuota dari seluruh ${totalKeys} API Key Google Anda telah mencapai batas.`
    );
    quotaExhaustedErr.isQuotaExhausted = true;
    quotaExhaustedErr.status = 429;
    throw quotaExhaustedErr;
  }

  if (allowUnaryFallback && (sawProxyDisabledError || (lastError && isGeminiProxyDisabledError(lastError)))) {
    console.warn('[Gemini Stream Fallback] streamGenerateContent ditolak proxy, mencoba generateContent...');
    const unaryRes = await callGeminiWithRetry(
      options,
      customApiKey,
      timeoutPerCallMs,
      candidateBaseModels,
      false,
      callbacks?.signal
    );
    const unaryText = String(unaryRes?.text || '');
    if (unaryText && onChunk) {
      try {
        onChunk(unaryText);
      } catch {}
    }
    return unaryText;
  }

  throw lastError;
}

/**
 * Menjalankan panggilan Gemini dengan prioritas generateContentStream (aman terhadap proxy yang
 * menonaktifkan generateContent), dan fallback otomatis ke generateContent bila perlu.
 */
export async function callGeminiTextPreferStream(
  options: any,
  customApiKey?: string | string[],
  timeoutPerCallMs = 60000,
  candidateBaseModels?: readonly string[],
  streamTimeouts?: {
    firstChunkTimeoutMs?: number;
    idleChunkTimeoutMs?: number;
  },
  signal?: AbortSignal
): Promise<{ text: string }> {
  const effectiveTimeout = Math.max(timeoutPerCallMs, 35000);
  const firstChunkTimeoutMs =
    streamTimeouts?.firstChunkTimeoutMs ??
    Math.min(45000, Math.max(25000, Math.round(effectiveTimeout * 0.65)));
  const idleChunkTimeoutMs = streamTimeouts?.idleChunkTimeoutMs ?? 30000;

  const streamedText = await callGeminiStreamWithRetry(
    options,
    customApiKey,
    undefined,
    effectiveTimeout,
    {
      signal,
      firstChunkTimeoutMs,
      idleChunkTimeoutMs,
    },
    candidateBaseModels,
    true
  );

  return { text: streamedText };
}

/**
 * Extracts product brief from multiple sources (text, page scrape, images).
 */
export async function extractProductBrief(params: {
  inputMode?: 'mixed' | 'images' | 'url' | 'text';
  textDescription?: string;
  urlData?: ScrapedPageResult;
  images?: Array<{ mimeType: string; base64Data: string; name: string }>;
  customApiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{ brief: ProductBrief; notes: string; conflicts: string[] }> {
  const parts: any[] = [];
  const mode = params.inputMode || 'mixed';
  const imageCount = (mode === 'images' || mode === 'mixed') ? (params.images?.length || 0) : 0;

  if (imageCount > 0 && params.images) {
    for (const img of params.images.slice(0, 10)) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.base64Data,
        },
      });
    }
  }

  const promptContext = buildProductExtractionPrompt({
    mode,
    textDescription: params.textDescription,
    productUrl: params.urlData?.resolvedUrl,
    urlData: params.urlData,
    imageCount: Math.min(imageCount, 10),
  });

  parts.push({ text: promptContext });

  let rawText = '{}';
  try {
    const response = await callGeminiWithRetry(
      {
        model: normalizePreferredModel(params.preferredModel) || GEMINI_MODEL,
        contents: { parts },
        config: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          maxOutputTokens: 3072,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MINIMAL,
          },
        },
      },
      params.customApiKey,
      imageCount > 3 ? 45000 : 25000,
      undefined,
      true,
      params.signal
    );
    rawText = response.text || '{}';
  } catch (err: any) {
    if (
      err?.name === 'AbortError' ||
      params.signal?.aborted ||
      err?.isMissingKey ||
      isGeminiQuotaError(err) ||
      isGeminiInvalidKeyError(err) ||
      isGeminiProxyDisabledError(err)
    ) {
      throw err;
    }
    console.warn('[extractProductBrief] AI call error, falling back to structured synthesis:', err?.message || '');
  }

  return finalizeProductBrief({
    rawText,
    mode,
    textDescription: params.textDescription,
    urlData: params.urlData,
    imageCount: Math.min(imageCount, 10),
  });
}

/**
 * Generates a focused batch of scripts with distinct assigned angles and structured segments.
 * Uses STATIC_AFFILIATE_SYSTEM_PROMPT for 100% prefix cache hits on Gemini servers.
 */
async function generateBatchOfScripts(params: {
  productBrief: ProductBrief;
  config: GenerationConfig;
  batchNumber: number;
  startIndex: number;
  batchCount: number;
  assignedAngles: string[];
  targetWords: { min: number; max: number };
  systemPrompt?: string;
  customApiKey?: string;
  preferredModel?: string;
  previousWaveContext?: PreviousWaveContext;
  signal?: AbortSignal;
}): Promise<ScriptItem[]> {
  const {
    productBrief,
    config,
    batchNumber,
    startIndex,
    batchCount,
    assignedAngles,
    targetWords,
    customApiKey,
    preferredModel,
    previousWaveContext,
    signal,
  } = params;

  const endIndex = startIndex + batchCount - 1;
  const basePrompt = buildBatchUserPrompt({
    productBrief,
    config,
    batchNumber,
    startIndex,
    endIndex,
    batchCount,
    assignedAngles,
    targetWords,
  });
  const antiDupNote = buildAntiDuplicatePromptSummary(previousWaveContext);
  const userPrompt = antiDupNote ? `${antiDupNote}\n\n${basePrompt}` : basePrompt;

  let rawScripts: any[] = [];
  try {
    const response = await callGeminiWithRetry(
      {
        model: normalizePreferredModel(preferredModel),
        contents: userPrompt,
        config: {
          systemInstruction: STATIC_AFFILIATE_SYSTEM_PROMPT,
          temperature: 0.85,
          responseMimeType: 'application/json',
          maxOutputTokens: 8192,
        },
      },
      customApiKey,
      35000,
      undefined,
      true,
      signal
    );

    const rawText = response.text || '[]';
    rawScripts = extractScriptsFromRawText(
      rawText,
      productBrief,
      config,
      assignedAngles,
      startIndex,
      targetWords
    );
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
    const msg = err?.message || '';
    if (
      err?.isQuotaExhausted ||
      err?.isMissingKey ||
      isGeminiProxyDisabledError(err) ||
      msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
      msg.includes('429') ||
      msg.includes('RESOURCE_EXHAUSTED') ||
      msg.includes('quota') ||
      msg.includes('API_KEY_INVALID')
    ) {
      throw err;
    }

    console.warn(`[Gemini Batch #${batchNumber}] Fallback due to:`, msg);
    return assignedAngles.slice(0, batchCount).map((angle, idx) =>
      buildFallbackScript(productBrief, config, angle, startIndex + idx, targetWords)
    );
  }

  if (rawScripts.length === 0) {
    return assignedAngles.slice(0, batchCount).map((angle, idx) =>
      buildFallbackScript(productBrief, config, angle, startIndex + idx, targetWords)
    );
  }

  return rawScripts;
}

/**
 * Generates a batch of scripts with live streaming chunks (TTFT 1-2s) and progressive parsing.
 */
async function generateBatchOfScriptsStream(params: {
  productBrief: ProductBrief;
  config: GenerationConfig;
  batchNumber: number;
  startIndex: number;
  batchCount: number;
  assignedAngles: string[];
  targetWords: { min: number; max: number };
  customApiKey?: string;
  preferredModel?: string;
  previousWaveContext?: PreviousWaveContext;
  onChunk?: (text: string) => void;
  onScriptReady?: (script: ScriptItem) => void;
  signal?: AbortSignal;
}): Promise<ScriptItem[]> {
  const {
    productBrief,
    config,
    batchNumber,
    startIndex,
    batchCount,
    assignedAngles,
    targetWords,
    customApiKey,
    preferredModel,
    previousWaveContext,
    onChunk,
    onScriptReady,
    signal,
  } = params;

  const endIndex = startIndex + batchCount - 1;
  const basePrompt = buildBatchUserPrompt({
    productBrief,
    config,
    batchNumber,
    startIndex,
    endIndex,
    batchCount,
    assignedAngles,
    targetWords,
  });
  const antiDupNote = buildAntiDuplicatePromptSummary(previousWaveContext);
  const userPrompt = antiDupNote ? `${antiDupNote}\n\n${basePrompt}` : basePrompt;

  let accumulatedText = '';
  let lastScannedLength = 0;
  const emittedIndices = new Set<number>();

  try {
    accumulatedText = await callGeminiStreamWithRetry(
      {
        model: normalizePreferredModel(preferredModel),
        contents: userPrompt,
        config: {
          systemInstruction: STATIC_AFFILIATE_SYSTEM_PROMPT,
          temperature: 0.85,
          responseMimeType: 'application/json',
          maxOutputTokens: 8192,
        },
      },
      customApiKey,
      (chunk) => {
        accumulatedText += chunk;
        if (onChunk) onChunk(chunk);
        // Throttle incremental object extraction to avoid O(N^2) rescans on every brace
        if (
          onScriptReady &&
          chunk.includes('}') &&
          accumulatedText.length > 80 &&
          accumulatedText.length - lastScannedLength >= 100
        ) {
          lastScannedLength = accumulatedText.length;
          const completedObjs = extractCompletedJsonObjects(accumulatedText);
          if (completedObjs.length > 0) {
            const partial = normalizeRawScripts(
              completedObjs,
              productBrief,
              config,
              assignedAngles,
              startIndex,
              targetWords
            );
            partial.forEach((item, pIdx) => {
              if (!emittedIndices.has(pIdx) && item.segments && item.segments.length >= 3) {
                emittedIndices.add(pIdx);
                onScriptReady(item);
              }
            });
          }
        }
      },
      45000,
      {
        onAttemptStart: () => {
          accumulatedText = '';
          lastScannedLength = 0;
        },
        signal,
        firstChunkTimeoutMs: 16000,
        idleChunkTimeoutMs: 20000,
      }
    );
  } catch (err: any) {
    if (signal?.aborted) {
      throw err;
    }
    const msg = err?.message || '';
    if (
      err?.isQuotaExhausted ||
      err?.isMissingKey ||
      isGeminiProxyDisabledError(err) ||
      msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
      msg.includes('429') ||
      msg.includes('RESOURCE_EXHAUSTED') ||
      msg.includes('quota') ||
      msg.includes('API_KEY_INVALID') ||
      msg.includes('API key not valid') ||
      msg.includes('PERMISSION_DENIED')
    ) {
      throw err;
    }

    console.warn(`[Gemini Stream Batch #${batchNumber}] Fallback due to:`, msg);
    const fallbacks = assignedAngles.slice(0, batchCount).map((angle, idx) => {
      const fb = buildFallbackScript(productBrief, config, angle, startIndex + idx, targetWords);
      if (onScriptReady && !emittedIndices.has(idx)) {
        emittedIndices.add(idx);
        onScriptReady(fb);
      }
      return fb;
    });
    return fallbacks;
  }

  // Final parsing of all scripts in this batch
  const finalScripts = extractScriptsFromRawText(
    accumulatedText,
    productBrief,
    config,
    assignedAngles,
    startIndex,
    targetWords
  );

  if (finalScripts.length === 0) {
    return assignedAngles.slice(0, batchCount).map((angle, idx) => {
      const fb = buildFallbackScript(productBrief, config, angle, startIndex + idx, targetWords);
      if (onScriptReady && !emittedIndices.has(idx)) {
        emittedIndices.add(idx);
        onScriptReady(fb);
      }
      return fb;
    });
  }

  // Emit any scripts not yet emitted
  finalScripts.forEach((item, pIdx) => {
    if (onScriptReady && !emittedIndices.has(pIdx)) {
      emittedIndices.add(pIdx);
      onScriptReady(item);
    }
  });

  return finalScripts;
}

/**
 * Generates TikTok & multi-platform affiliate scripts based on verified brief and configuration.
 * Uses STATIC_AFFILIATE_SYSTEM_PROMPT to benefit from Gemini implicit Prompt Caching.
 */
export async function generateScripts(params: {
  productBrief: ProductBrief;
  config: GenerationConfig;
  customApiKey?: string;
  preferredModel?: string;
  previousWaveContext?: PreviousWaveContext;
  signal?: AbortSignal;
}): Promise<ScriptItem[]> {
  const { productBrief, config, customApiKey, preferredModel, previousWaveContext, signal } = params;

  const targetWords = getTargetWordsForDuration(config.durationSeconds);
  const totalCount = Math.max(1, Math.min(30, config.scriptCount));
  const batchTasks = createBatchTasks(totalCount, config.selectedAngles);

  const batchResults = await runWithConcurrency(
    batchTasks,
    Math.min(4, batchTasks.length),
    async (task) => {
      return await generateBatchOfScripts({
        productBrief,
        config,
        batchNumber: task.batchNumber,
        startIndex: task.startIndex,
        batchCount: task.batchCount,
        assignedAngles: task.assignedAngles,
        targetWords,
        customApiKey,
        preferredModel,
        previousWaveContext,
        signal,
      });
    }
  );

  let combinedScripts: ScriptItem[] = [];
  for (const bRes of batchResults) {
    if (Array.isArray(bRes)) {
      combinedScripts.push(...bRes);
    }
  }

  if (combinedScripts.length < totalCount && !signal?.aborted) {
    const missingCount = totalCount - combinedScripts.length;
    const topUpStartIndex = combinedScripts.length + 1;
    const topUpAngles = getAssignedAngles(topUpStartIndex, missingCount, config.selectedAngles);

    try {
      const topUpScripts = await generateBatchOfScripts({
        productBrief,
        config,
        batchNumber: batchTasks.length + 1,
        startIndex: topUpStartIndex,
        batchCount: missingCount,
        assignedAngles: topUpAngles,
        targetWords,
        customApiKey,
        preferredModel,
        previousWaveContext,
        signal,
      });
      if (Array.isArray(topUpScripts)) {
        combinedScripts.push(...topUpScripts);
      }
    } catch (topUpErr: any) {
      const msg = topUpErr?.message || '';
      if (
        topUpErr?.isQuotaExhausted ||
        topUpErr?.isMissingKey ||
        msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('quota')
      ) {
        throw topUpErr;
      }
      console.warn('Top-up script generation notice:', topUpErr);
    }
  }

  if (combinedScripts.length > totalCount) {
    combinedScripts = combinedScripts.slice(0, totalCount);
  }

  const validatedScripts = combinedScripts.map((s, idx) => {
    const itemNum = idx + 1;
    let title = s.title;
    if (!title || !title.toLowerCase().startsWith('konsep #')) {
      title = `Konsep #${itemNum}: ${s.angle || 'Affiliate'}`;
    }
    return {
      ...s,
      id: `script-${Date.now()}-${itemNum}`,
      title: sanitizeCrossPlatformText(title),
    };
  });

  return validatedScripts;
}

/**
 * Streaming version: Streams tokens in real-time (Time to First Token 1-2s) and progressively emits scripts.
 */
export async function generateScriptsStream(params: {
  productBrief: ProductBrief;
  config: GenerationConfig;
  customApiKey?: string;
  preferredModel?: string;
  previousWaveContext?: PreviousWaveContext;
  onChunk?: (text: string) => void;
  onScriptReady?: (script: ScriptItem) => void;
  signal?: AbortSignal;
}): Promise<ScriptItem[]> {
  const {
    productBrief,
    config,
    customApiKey,
    preferredModel,
    previousWaveContext,
    onChunk,
    onScriptReady,
    signal,
  } = params;

  const targetWords = getTargetWordsForDuration(config.durationSeconds);
  const totalCount = Math.max(1, Math.min(30, config.scriptCount));
  const batchTasks = createBatchTasks(totalCount, config.selectedAngles);

  let allScripts: ScriptItem[] = [];

  if (batchTasks.length === 1) {
    allScripts = await generateBatchOfScriptsStream({
      productBrief,
      config,
      batchNumber: batchTasks[0].batchNumber,
      startIndex: batchTasks[0].startIndex,
      batchCount: batchTasks[0].batchCount,
      assignedAngles: batchTasks[0].assignedAngles,
      targetWords,
      customApiKey,
      preferredModel,
      previousWaveContext,
      onChunk,
      onScriptReady,
      signal,
    });
  } else {
    // Run up to 3 concurrent streaming batches to keep 20-30 script sessions fast and responsive
    const batchResults = await runWithConcurrency(
      batchTasks,
      Math.min(3, batchTasks.length),
      async (task, taskIdx) => {
        return await generateBatchOfScriptsStream({
          productBrief,
          config,
          batchNumber: task.batchNumber,
          startIndex: task.startIndex,
          batchCount: task.batchCount,
          assignedAngles: task.assignedAngles,
          targetWords,
          customApiKey,
          preferredModel,
          previousWaveContext,
          onChunk: taskIdx === 0 ? onChunk : undefined,
          onScriptReady,
          signal,
        });
      }
    );

    for (const b of batchResults) {
      if (Array.isArray(b)) {
        allScripts.push(...b);
      }
    }
  }

  // Top-up missing scripts if any batch returned fewer items than requested
  if (allScripts.length < totalCount && !signal?.aborted) {
    const missingCount = totalCount - allScripts.length;
    const topUpStartIndex = allScripts.length + 1;
    const topUpAngles = getAssignedAngles(topUpStartIndex, missingCount, config.selectedAngles);
    for (let i = 0; i < missingCount; i++) {
      const fb = buildFallbackScript(
        productBrief,
        config,
        topUpAngles[i] || 'Problem-Solution (Solusi Masalah)',
        topUpStartIndex + i,
        targetWords
      );
      allScripts.push(fb);
      if (onScriptReady) {
        onScriptReady(fb);
      }
    }
  }

  const validatedScripts = allScripts.slice(0, totalCount).map((s, idx) => {
    const itemNum = idx + 1;
    let title = s.title;
    if (!title || !title.toLowerCase().startsWith('konsep #')) {
      title = `Konsep #${itemNum}: ${s.angle || 'Affiliate'}`;
    }
    return {
      ...s,
      id: `script-${Date.now()}-${itemNum}`,
      title: sanitizeCrossPlatformText(title),
    };
  });

  return validatedScripts;
}

/**
 * Refines a single script with targeted adjustments without compromising factual integrity.
 */
export async function refineSingleScript(params: {
  script: ScriptItem;
  productBrief: ProductBrief;
  config: GenerationConfig;
  refinementType: string;
  customInstruction?: string;
  customApiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<ScriptItem> {
  const { script, productBrief, config, refinementType, customInstruction, customApiKey, preferredModel, signal } = params;

  const prompt = buildRefineScriptPrompt({
    script,
    productBrief,
    config,
    refinementType,
    customInstruction,
  });

  const response = await callGeminiWithRetry(
    {
      model: normalizePreferredModel(preferredModel),
      contents: prompt,
      config: {
        systemInstruction: STATIC_AFFILIATE_SYSTEM_PROMPT,
        temperature: 0.6,
        responseMimeType: 'application/json',
        maxOutputTokens: 3072,
      },
    },
    customApiKey,
    18000,
    undefined,
    true,
    signal
  );

  return buildRefinedScriptFromRaw(response.text || '{}', script, config);
}

/**
 * Menghasilkan konten pelengkap skrip secara cepat:
 * - 'overlay': 1 kalimat pendek hook overlay yang memicu rasa penasaran / perdebatan / pertanyaan.
 * - 'caption': Caption lengkap beserta tagar untuk TikTok, Instagram Reels, Facebook, dan YouTube Shorts.
 */
export async function generateScriptExtras(params: {
  script: ScriptItem;
  productBrief?: ProductBrief;
  extraType: 'overlay' | 'caption';
  customApiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{ text: string; alternatives?: string[]; extraType: 'overlay' | 'caption' }> {
  const { script, productBrief, extraType, customApiKey, preferredModel, signal } = params;

  const prompt = buildScriptExtrasPrompt({
    script,
    productBrief,
    extraType,
  });

  const response = await callGeminiWithRetry(
    {
      model: normalizePreferredModel(preferredModel),
      contents: prompt,
      config: {
        temperature: extraType === 'overlay' ? 0.7 : 0.75,
        responseMimeType: 'application/json',
        maxOutputTokens: 2048,
      },
    },
    customApiKey,
    18000,
    undefined,
    true,
    signal
  );

  if (extraType === 'overlay') {
    const overlayResult = postProcessScriptOverlayResult(response.text || '');
    return {
      text: overlayResult.text,
      alternatives: overlayResult.alternatives,
      extraType,
    };
  }

  return {
    text: postProcessScriptExtra(response.text || '', extraType),
    extraType,
  };
}

/**
 * Menghasilkan format teleprompter cerdas berbasis makna kalimat:
 * 1. Kode Intonasi (frasa kunci semantik [[...]] + jeda / & // tanpa mengubah isi naskah)
 * 2. Versi Kata Kunci (Memory Trigger terstruktur bernomor + petunjuk tindakan visual terpisah)
 */
export async function generateTeleprompterFormat(params: {
  script: ScriptItem;
  productBrief?: ProductBrief;
  customApiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}) {
  const { script, productBrief, customApiKey, preferredModel, signal } = params;
  const prompt = buildTeleprompterFormatPrompt({ script, productBrief });

  const response = await callGeminiWithRetry(
    {
      model: normalizePreferredModel(preferredModel),
      contents: prompt,
      config: {
        temperature: 0.3,
        responseMimeType: 'application/json',
        maxOutputTokens: 4096,
      },
    },
    customApiKey,
    25000,
    undefined,
    true,
    signal
  );

  return parseTeleprompterFormatResponse(response.text || '{}', script);
}

