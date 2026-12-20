/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ProductBrief,
  GenerationConfig,
  ScriptItem,
  ExtractProductResponse,
  GenerateScriptsResponse,
  RefineScriptResponse,
  InputMode,
  ScriptExtraType,
  GenerateScriptExtraResponse,
} from '../types';
import {
  CANDIDATE_MODELS,
  parseApiKeys,
  cleanSingleKey,
  extractTextFromGeminiParts,
  extractNonThoughtTextFromGeminiParts,
  safeHeaderValue,
  resolveOrderedModelList,
  isGeminiQuotaError,
  isGeminiInvalidKeyError,
  isGeminiProxyDisabledError,
} from '../utils/apiKeys';
import { STATIC_AFFILIATE_SYSTEM_PROMPT } from '../utils/constants';
import {
  buildAntiDuplicatePromptSummary,
  type PreviousWaveContext,
} from '../../shared/projectHierarchy';
import {
  buildTeleprompterFormatPrompt,
  parseTeleprompterFormatResponse,
} from '../utils/prompterFormatter';
import {
  cleanJsonString,
  sanitizeCrossPlatformText,
  parseJsonObjectSafe,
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
} from '../utils/scriptHelpers';

export { cleanJsonString, sanitizeCrossPlatformText, CANDIDATE_MODELS };

function resolveDirectModelList(
  preferredModel?: string,
  baseModels: readonly string[] = CANDIDATE_MODELS
): string[] {
  return resolveOrderedModelList(preferredModel, baseModels);
}

function buildDirectRequestBody(params: {
  model: string;
  contents: any;
  systemInstruction?: string;
  responseMimeType?: string;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingLevel?: 'LOW' | 'MEDIUM';
}): any {
  const {
    model,
    contents,
    systemInstruction,
    responseMimeType = 'application/json',
    temperature = 0.7,
    maxOutputTokens = 8192,
    thinkingLevel,
  } = params;

  const isGemini4 = model.includes('4-') || model.startsWith('gemini-4');
  const isGemini3 = model.includes('3.') || model.includes('gemini-3');
  const isLatestAlias = model.endsWith('-latest');

  const generationConfig: Record<string, any> = {
    maxOutputTokens,
  };

  if (!isGemini4 && typeof temperature === 'number') {
    generationConfig.temperature = temperature;
  }

  if (responseMimeType) {
    generationConfig.responseMimeType = responseMimeType;
  }

  if (isGemini4) {
    generationConfig.thinkingConfig = {
      thinkingLevel: thinkingLevel === 'MEDIUM' ? 'MEDIUM' : 'LOW',
    };
  } else if (isGemini3 && !isLatestAlias) {
    generationConfig.thinkingConfig = {
      thinkingLevel: model.includes('flash-lite')
        ? 'MINIMAL'
        : thinkingLevel === 'MEDIUM'
        ? 'MEDIUM'
        : 'LOW',
    };
  }

  const reqBody: any = {
    generationConfig,
  };

  if (systemInstruction) {
    reqBody.systemInstruction = {
      parts: [{ text: systemInstruction }],
    };
  }

  if (typeof contents === 'string') {
    reqBody.contents = [{ parts: [{ text: contents }] }];
  } else if (Array.isArray(contents)) {
    reqBody.contents = [{ parts: contents }];
  } else if (contents && contents.parts) {
    reqBody.contents = [contents];
  } else {
    reqBody.contents = [{ parts: [{ text: JSON.stringify(contents) }] }];
  }

  return reqBody;
}

let directRotationIndex = 0;
const directQuotaTracker = new Map<string, number>();
const DIRECT_COOLDOWN_MS = 5 * 60 * 1000;
const directProxyUnaryDisabledTracker = new Map<string, number>();
const DIRECT_PROXY_DISABLED_COOLDOWN_MS = 10 * 60 * 1000;

export function clearDirectGeminiTrackersForTesting() {
  directRotationIndex = 0;
  directQuotaTracker.clear();
  directProxyUnaryDisabledTracker.clear();
}

/**
 * Executes a Gemini generateContent request directly against Google's public REST API.
 * Completely client-side, zero backend server requirement, supports all Google AI Studio keys.
 */
export async function callGeminiDirect(params: {
  contents: any;
  systemInstruction?: string;
  preferredModel?: string;
  baseModels?: readonly string[];
  responseMimeType?: string;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingLevel?: 'LOW' | 'MEDIUM';
  apiKey?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  allowStreamFallback?: boolean;
}): Promise<string> {
  const {
    contents,
    systemInstruction,
    preferredModel,
    baseModels = CANDIDATE_MODELS,
    responseMimeType = 'application/json',
    temperature = 0.7,
    maxOutputTokens = 8192,
    thinkingLevel,
    apiKey,
    timeoutMs = 45000,
    signal: externalSignal,
    allowStreamFallback = true,
  } = params;

  if (externalSignal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  let rawKeys: string[] = [];
  if (apiKey) {
    rawKeys = parseApiKeys(apiKey);
  }
  if (rawKeys.length === 0 && typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('affiliate_script_lab_api_key');
      if (stored) rawKeys = parseApiKeys(stored);
    } catch {}
  }

  if (rawKeys.length === 0) {
    const err: any = new Error(
      'MISSING_MOBILE_API_KEY: API Key Google AI Studio belum diatur. Harap masukkan API Key Anda di menu profil/kunci kanan atas.'
    );
    err.isMissingKey = true;
    err.status = 401;
    throw err;
  }

  const totalKeys = rawKeys.length;
  const startIdx = (directRotationIndex++) % totalKeys;
  const orderedKeys: { key: string; index: number }[] = [];
  for (let i = 0; i < totalKeys; i++) {
    const idx = (startIdx + i) % totalKeys;
    orderedKeys.push({ key: rawKeys[idx], index: idx });
  }

  const models = resolveDirectModelList(preferredModel, baseModels);

  const now = Date.now();
  const validKeys = orderedKeys
    .map(({ key }) => cleanSingleKey(key))
    .filter((k) => Boolean(k && k.length >= 6));
  const allInCooldown =
    validKeys.length > 1 &&
    validKeys.every((k) => {
      const until = directQuotaTracker.get(k);
      return Boolean(until && now < until);
    });
  if (allInCooldown) {
    directQuotaTracker.clear();
  }

  const allProxyUnaryDisabled =
    allowStreamFallback &&
    validKeys.length > 0 &&
    validKeys.every((k) => {
      const until = directProxyUnaryDisabledTracker.get(k);
      return Boolean(until && now < until);
    });

  if (allProxyUnaryDisabled) {
    const streamTimeoutMs = Math.max(timeoutMs, 65000);
    return await callGeminiDirectStream({
      contents,
      systemInstruction,
      preferredModel,
      baseModels,
      responseMimeType,
      temperature,
      maxOutputTokens,
      thinkingLevel,
      apiKey,
      timeoutMs: streamTimeoutMs,
      firstChunkTimeoutMs: Math.min(45000, Math.max(25000, Math.round(streamTimeoutMs * 0.65))),
      idleChunkTimeoutMs: 30000,
      signal: externalSignal,
      allowUnaryFallback: false,
    });
  }

  let lastError: any;
  let exhaustedCount = 0;
  let sawProxyDisabledError = false;

  for (const { key: rawKey } of orderedKeys) {
    const cleanKey = cleanSingleKey(rawKey);
    if (!cleanKey || cleanKey.length < 6) continue;

    const cooldownUntil = directQuotaTracker.get(cleanKey);
    if (cooldownUntil && now < cooldownUntil && validKeys.length > 1) {
      exhaustedCount++;
      continue;
    }

    if (allowStreamFallback) {
      const proxyDisabledUntil = directProxyUnaryDisabledTracker.get(cleanKey);
      if (proxyDisabledUntil && now < proxyDisabledUntil) {
        sawProxyDisabledError = true;
        continue;
      }
    }

    let keyQuotaExhaustedAllModels = true;
    let keySawQuotaError = false;

    for (const model of models) {
      let controller: AbortController | null = null;
      let timer: any = null;
      let onExternalAbort: (() => void) | null = null;

      try {
        if (externalSignal?.aborted) {
          const abortErr = new Error('Permintaan dibatalkan.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        controller = new AbortController();
        timer = setTimeout(() => controller?.abort(), timeoutMs);
        if (externalSignal) {
          onExternalAbort = () => controller?.abort();
          externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }

        const isOAuthToken = cleanKey.startsWith('ya29.');
        const endpoint = isOAuthToken
          ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
              model
            )}:generateContent`
          : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
              model
            )}:generateContent?key=${encodeURIComponent(cleanKey)}`;

        const reqBody = buildDirectRequestBody({
          model,
          contents,
          systemInstruction,
          responseMimeType,
          temperature,
          maxOutputTokens,
          thinkingLevel,
        });

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        };
        if (isOAuthToken) {
          headers['Authorization'] = `Bearer ${safeHeaderValue(cleanKey)}`;
        }

        let res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(reqBody),
          signal: controller.signal,
        });

        if (!res.ok && res.status === 400) {
          const errPreview = await res.json().catch(() => null);
          const errMsgPreview = errPreview?.error?.message || '';
          if (
            !isGeminiProxyDisabledError({ message: errMsgPreview, status: res.status }) &&
            (errMsgPreview.includes('thinkingConfig') ||
              errMsgPreview.includes('thinking_config') ||
              errMsgPreview.includes('thinkingLevel') ||
              errMsgPreview.includes('temperature') ||
              errMsgPreview.includes('responseMimeType'))
          ) {
            const strippedBody = {
              ...reqBody,
              generationConfig: { maxOutputTokens },
            };
            res = await fetch(endpoint, {
              method: 'POST',
              headers,
              body: JSON.stringify(strippedBody),
              signal: controller.signal,
            });
          } else {
            const err: any = new Error(errMsgPreview || `HTTP ${res.status}`);
            err.status = res.status;
            throw err;
          }
        }

        clearTimeout(timer);

        if (!res.ok) {
          const errorJson = await res.json().catch(() => null);
          const errorMsg =
            errorJson?.error?.message ||
            `HTTP ${res.status} ${res.statusText || 'Gagal memproses'}`;
          const err: any = new Error(errorMsg);
          err.status = res.status;
          throw err;
        }

        const data = await res.json();
        const candidate = data?.candidates?.[0];
        const text = extractTextFromGeminiParts(candidate?.content?.parts);

        // Success: clear quota cooldown & proxy-disabled flag
        directQuotaTracker.delete(cleanKey);
        directProxyUnaryDisabledTracker.delete(cleanKey);
        return text;
      } catch (err: any) {
        if (timer) clearTimeout(timer);
        if (onExternalAbort && externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
        if (externalSignal?.aborted) {
          const abortErr = new Error('Permintaan dibatalkan.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        lastError = err;

        if (isGeminiProxyDisabledError(err)) {
          keyQuotaExhaustedAllModels = false;
          sawProxyDisabledError = true;
          directProxyUnaryDisabledTracker.set(
            cleanKey,
            Date.now() + DIRECT_PROXY_DISABLED_COOLDOWN_MS
          );
          console.warn(
            `[DirectGemini] Kunci menolak generateContent (${model}), beralih ke streamGenerateContent`
          );
          break;
        }

        const isQuota = isGeminiQuotaError(err);
        const isKeyInvalid =
          (err?.status === 400 || err?.status === 403) &&
          isGeminiInvalidKeyError(err);

        if (isQuota) {
          keySawQuotaError = true;
          console.warn(`[DirectGemini] Kuota habis untuk model ${model}, mencoba model/kunci berikutnya`);
          continue; // Try next model on same key, or next key
        }

        keyQuotaExhaustedAllModels = false;

        if (isKeyInvalid) {
          console.warn(`[DirectGemini] Kunci tidak valid, beralih ke kunci berikutnya`);
          break; // Stop testing models on this invalid key
        }

        // High demand 503 or model not found -> try next model
        continue;
      } finally {
        if (timer) clearTimeout(timer);
        if (onExternalAbort && externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
      }
    }

    if (keyQuotaExhaustedAllModels && keySawQuotaError) {
      directQuotaTracker.set(cleanKey, Date.now() + DIRECT_COOLDOWN_MS);
      exhaustedCount++;
    }
  }

  if (exhaustedCount >= validKeys.length && validKeys.length > 0) {
    const quotaErr: any = new Error(
      'TOKEN_QUOTA_EXHAUSTED: Token/kuota dari seluruh API Key Google Anda telah mencapai batas. Harap ganti dengan API Key Google AI Studio baru yang masih memiliki kuota untuk melanjutkan.'
    );
    quotaErr.isQuotaExhausted = true;
    quotaErr.status = 429;
    throw quotaErr;
  }

  if (
    allowStreamFallback &&
    (sawProxyDisabledError || (lastError && isGeminiProxyDisabledError(lastError)))
  ) {
    console.warn('[DirectGemini] generateContent disabled on proxy/key, falling back to streamGenerateContent');
    const streamTimeoutMs = Math.max(timeoutMs, 65000);
    return await callGeminiDirectStream({
      contents,
      systemInstruction,
      preferredModel,
      baseModels,
      responseMimeType,
      temperature,
      maxOutputTokens,
      thinkingLevel,
      apiKey,
      timeoutMs: streamTimeoutMs,
      firstChunkTimeoutMs: Math.min(45000, Math.max(25000, Math.round(streamTimeoutMs * 0.65))),
      idleChunkTimeoutMs: 30000,
      signal: externalSignal,
      allowUnaryFallback: false,
    });
  }

  throw lastError || new Error('Gagal menghubungi Google AI Studio. Pastikan koneksi internet aktif.');
}

/**
 * Streams tokens directly from Google Generative Language REST API using SSE (?alt=sse).
 * Works directly in Android APK WebView or Web browser with zero server latency (TTFT 1-2s).
 */
export async function callGeminiDirectStream(params: {
  contents: any;
  systemInstruction?: string;
  preferredModel?: string;
  baseModels?: readonly string[];
  responseMimeType?: string;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingLevel?: 'LOW' | 'MEDIUM';
  apiKey?: string;
  timeoutMs?: number;
  firstChunkTimeoutMs?: number;
  idleChunkTimeoutMs?: number;
  signal?: AbortSignal;
  onChunk?: (text: string) => void;
  onAttemptStart?: () => void;
  allowUnaryFallback?: boolean;
}): Promise<string> {
  const {
    contents,
    systemInstruction,
    preferredModel,
    baseModels = CANDIDATE_MODELS,
    responseMimeType = 'application/json',
    temperature = 0.7,
    maxOutputTokens = 8192,
    thinkingLevel,
    apiKey,
    timeoutMs = 45000,
    firstChunkTimeoutMs = 16000,
    idleChunkTimeoutMs = 20000,
    signal: externalSignal,
    onChunk,
    onAttemptStart,
    allowUnaryFallback = true,
  } = params;

  if (externalSignal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  let rawKeys: string[] = [];
  if (apiKey) {
    rawKeys = parseApiKeys(apiKey);
  }
  if (rawKeys.length === 0 && typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('affiliate_script_lab_api_key');
      if (stored) rawKeys = parseApiKeys(stored);
    } catch {}
  }

  if (rawKeys.length === 0) {
    const err: any = new Error(
      'MISSING_MOBILE_API_KEY: API Key Google AI Studio belum diatur. Harap masukkan API Key Anda di menu profil/kunci kanan atas.'
    );
    err.isMissingKey = true;
    err.status = 401;
    throw err;
  }

  const totalKeys = rawKeys.length;
  const startIdx = (directRotationIndex++) % totalKeys;
  const orderedKeys: { key: string; index: number }[] = [];
  for (let i = 0; i < totalKeys; i++) {
    const idx = (startIdx + i) % totalKeys;
    orderedKeys.push({ key: rawKeys[idx], index: idx });
  }

  const models = resolveDirectModelList(preferredModel, baseModels);

  const now = Date.now();
  const validKeys = orderedKeys
    .map(({ key }) => cleanSingleKey(key))
    .filter((k) => Boolean(k && k.length >= 6));
  const allInCooldown =
    validKeys.length > 1 &&
    validKeys.every((k) => {
      const until = directQuotaTracker.get(k);
      return Boolean(until && now < until);
    });
  if (allInCooldown) {
    directQuotaTracker.clear();
  }

  let lastError: any;
  let exhaustedCount = 0;
  let sawProxyDisabledError = false;

  for (const { key: rawKey } of orderedKeys) {
    const cleanKey = cleanSingleKey(rawKey);
    if (!cleanKey || cleanKey.length < 6) continue;

    const cooldownUntil = directQuotaTracker.get(cleanKey);
    if (cooldownUntil && now < cooldownUntil && validKeys.length > 1) {
      exhaustedCount++;
      continue;
    }

    let keyQuotaExhaustedAllModels = true;
    let keySawQuotaError = false;

    for (const model of models) {
      let controller: AbortController | null = null;
      let totalTimer: any = null;
      let stallTimer: any = null;
      let onExternalAbort: (() => void) | null = null;

      try {
        if (externalSignal?.aborted) {
          const abortErr = new Error('Permintaan dibatalkan.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        onAttemptStart?.();
        controller = new AbortController();
        totalTimer = setTimeout(() => controller?.abort(), timeoutMs);
        stallTimer = setTimeout(() => controller?.abort(), firstChunkTimeoutMs);
        if (externalSignal) {
          onExternalAbort = () => controller?.abort();
          externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }

        const resetIdleTimer = () => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(() => controller?.abort(), idleChunkTimeoutMs);
        };

        const isOAuthToken = cleanKey.startsWith('ya29.');
        const endpoint = isOAuthToken
          ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
              model
            )}:streamGenerateContent?alt=sse`
          : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
              model
            )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(cleanKey)}`;

        const reqBody = buildDirectRequestBody({
          model,
          contents,
          systemInstruction,
          responseMimeType,
          temperature,
          maxOutputTokens,
          thinkingLevel,
        });

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
        };
        if (isOAuthToken) {
          headers['Authorization'] = `Bearer ${safeHeaderValue(cleanKey)}`;
        }

        let res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(reqBody),
          signal: controller.signal,
        });

        if (!res.ok && res.status === 400) {
          const errPreview = await res.json().catch(() => null);
          const errMsgPreview = errPreview?.error?.message || '';
          if (
            !isGeminiProxyDisabledError({ message: errMsgPreview, status: res.status }) &&
            (errMsgPreview.includes('thinkingConfig') ||
              errMsgPreview.includes('thinking_config') ||
              errMsgPreview.includes('thinkingLevel') ||
              errMsgPreview.includes('temperature') ||
              errMsgPreview.includes('responseMimeType'))
          ) {
            const strippedBody = {
              ...reqBody,
              generationConfig: { maxOutputTokens },
            };
            res = await fetch(endpoint, {
              method: 'POST',
              headers,
              body: JSON.stringify(strippedBody),
              signal: controller.signal,
            });
          } else {
            const err: any = new Error(errMsgPreview || `HTTP ${res.status}`);
            err.status = res.status;
            throw err;
          }
        }

        if (!res.ok) {
          const errorJson = await res.json().catch(() => null);
          const errorMsg =
            errorJson?.error?.message ||
            `HTTP ${res.status} ${res.statusText || 'Gagal memproses'}`;
          const err: any = new Error(errorMsg);
          err.status = res.status;
          throw err;
        }

        if (!res.body) {
          throw new Error('ReadableStream tidak didukung di lingkungan ini.');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let accumulated = '';
        let buffer = '';

        const consumeLine = (rawLine: string) => {
          const trimmed = rawLine.trim();
          if (!trimmed.startsWith('data:')) return;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr || jsonStr === '[DONE]') return;
          try {
            const parsedChunk = JSON.parse(jsonStr);
            const hasCandidates =
              Array.isArray(parsedChunk?.candidates) && parsedChunk.candidates.length > 0;
            const chunkText = extractNonThoughtTextFromGeminiParts(
              parsedChunk?.candidates?.[0]?.content?.parts
            );
            if (chunkText || hasCandidates) {
              resetIdleTimer();
            }
            if (chunkText) {
              accumulated += chunkText;
              if (onChunk) {
                try {
                  onChunk(chunkText);
                } catch {}
              }
            }
          } catch {}
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            buffer += decoder.decode();
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';
          for (const line of lines) {
            consumeLine(line);
          }
        }

        if (buffer.trim()) {
          for (const line of buffer.split(/\r?\n/)) {
            consumeLine(line);
          }
        }

        if (totalTimer) clearTimeout(totalTimer);
        if (stallTimer) clearTimeout(stallTimer);
        directQuotaTracker.delete(cleanKey);
        return accumulated;
      } catch (err: any) {
        if (totalTimer) clearTimeout(totalTimer);
        if (stallTimer) clearTimeout(stallTimer);
        if (onExternalAbort && externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
        if (externalSignal?.aborted) {
          const abortErr = new Error('Permintaan dibatalkan.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        lastError = err;

        if (isGeminiProxyDisabledError(err)) {
          keyQuotaExhaustedAllModels = false;
          sawProxyDisabledError = true;
          break;
        }

        const isQuota = isGeminiQuotaError(err);
        const isKeyInvalid =
          (err?.status === 400 || err?.status === 403) &&
          isGeminiInvalidKeyError(err);

        if (isQuota) {
          keySawQuotaError = true;
          continue;
        }

        keyQuotaExhaustedAllModels = false;

        if (isKeyInvalid) {
          break;
        }

        continue;
      } finally {
        if (totalTimer) clearTimeout(totalTimer);
        if (stallTimer) clearTimeout(stallTimer);
        if (onExternalAbort && externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
      }
    }

    if (keyQuotaExhaustedAllModels && keySawQuotaError) {
      directQuotaTracker.set(cleanKey, Date.now() + DIRECT_COOLDOWN_MS);
      exhaustedCount++;
    }
  }

  if (exhaustedCount >= validKeys.length && validKeys.length > 0) {
    const quotaErr: any = new Error(
      'TOKEN_QUOTA_EXHAUSTED: Token/kuota dari seluruh API Key Google Anda telah mencapai batas. Harap ganti dengan API Key Google AI Studio baru yang masih memiliki kuota untuk melanjutkan.'
    );
    quotaErr.isQuotaExhausted = true;
    quotaErr.status = 429;
    throw quotaErr;
  }

  if (
    allowUnaryFallback &&
    (sawProxyDisabledError || (lastError && isGeminiProxyDisabledError(lastError)))
  ) {
    console.warn('[DirectGemini] streamGenerateContent disabled on proxy/key, falling back to generateContent');
    const unaryText = await callGeminiDirect({
      contents,
      systemInstruction,
      preferredModel,
      baseModels,
      responseMimeType,
      temperature,
      maxOutputTokens,
      thinkingLevel,
      apiKey,
      timeoutMs,
      signal: externalSignal,
      allowStreamFallback: false,
    });
    if (unaryText && onChunk) {
      try {
        onChunk(unaryText);
      } catch {}
    }
    return unaryText;
  }

  throw lastError || new Error('Gagal streaming dari Google AI Studio.');
}

/**
 * Direct Client-Side call prioritizing streamGenerateContent (?alt=sse) and automatically
 * falling back to unary generateContent if streaming is rejected by a proxy.
 */
export async function callGeminiDirectPreferStream(params: {
  contents: any;
  systemInstruction?: string;
  preferredModel?: string;
  baseModels?: readonly string[];
  responseMimeType?: string;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingLevel?: 'LOW' | 'MEDIUM';
  apiKey?: string;
  timeoutMs?: number;
  firstChunkTimeoutMs?: number;
  idleChunkTimeoutMs?: number;
  signal?: AbortSignal;
  onChunk?: (text: string) => void;
  onAttemptStart?: () => void;
}): Promise<string> {
  const effectiveTimeout = Math.max(params.timeoutMs ?? 60000, 35000);
  const firstChunkTimeoutMs =
    params.firstChunkTimeoutMs ??
    Math.min(45000, Math.max(25000, Math.round(effectiveTimeout * 0.65)));
  const idleChunkTimeoutMs = params.idleChunkTimeoutMs ?? 30000;

  return await callGeminiDirectStream({
    ...params,
    timeoutMs: effectiveTimeout,
    firstChunkTimeoutMs,
    idleChunkTimeoutMs,
    allowUnaryFallback: true,
  });
}

/**
 * Direct Client-Side Product Extraction:
 * Runs completely inside Android APK WebView / Browser directly with Google AI Studio.
 */
export async function directExtractProduct(params: {
  inputMode: InputMode;
  textDescription?: string;
  productUrl?: string;
  images?: Array<{ name: string; mimeType: string; base64Data: string; size: number }>;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<ExtractProductResponse> {
  const mode = params.inputMode || 'mixed';
  const parts: any[] = [];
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

  const prompt = buildProductExtractionPrompt({
    mode,
    textDescription: params.textDescription,
    productUrl: params.productUrl,
    imageCount: Math.min(imageCount, 10),
  });

  parts.push({ text: prompt });

  const rawText = await callGeminiDirect({
    contents: parts,
    apiKey: params.apiKey,
    preferredModel: params.preferredModel,
    temperature: 0.2,
    responseMimeType: 'application/json',
    maxOutputTokens: 3072,
    timeoutMs: imageCount > 3 ? 50000 : 35000,
    signal: params.signal,
  });

  const { brief, conflicts } = finalizeProductBrief({
    rawText,
    mode,
    textDescription: params.textDescription,
    imageCount: Math.min(imageCount, 10),
  });

  return {
    productBrief: brief,
    conflictsFound: conflicts,
    warning: undefined,
  };
}

/**
 * Direct Client-Side Script Generation:
 * Generates 1 to 30 high-converting affiliate scripts directly with Google AI Studio.
 */
export async function directGenerateScripts(params: {
  productBrief: ProductBrief;
  config: GenerationConfig;
  apiKey?: string;
  preferredModel?: string;
  previousWaveContext?: PreviousWaveContext | null;
  signal?: AbortSignal;
}): Promise<GenerateScriptsResponse> {
  const { productBrief, config, apiKey, preferredModel, previousWaveContext, signal } = params;

  if (signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const targetWords = getTargetWordsForDuration(config.durationSeconds);
  const totalCount = Math.max(1, Math.min(30, config.scriptCount));
  const batchTasks = createBatchTasks(totalCount, config.selectedAngles);
  const antiDupNote = buildAntiDuplicatePromptSummary(previousWaveContext);

  const batchResults = await runWithConcurrency(
    batchTasks,
    Math.min(3, batchTasks.length),
    async (task) => {
      if (signal?.aborted) {
        const abortErr = new Error('Permintaan dibatalkan.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      const endIndex = task.startIndex + task.batchCount - 1;
      const basePrompt = buildBatchUserPrompt({
        productBrief,
        config,
        batchNumber: task.batchNumber,
        startIndex: task.startIndex,
        endIndex,
        batchCount: task.batchCount,
        assignedAngles: task.assignedAngles,
        targetWords,
      });
      const userPrompt = antiDupNote ? `${antiDupNote}\n\n${basePrompt}` : basePrompt;

      try {
        const rawText = await callGeminiDirect({
          contents: userPrompt,
          systemInstruction: STATIC_AFFILIATE_SYSTEM_PROMPT,
          apiKey,
          preferredModel,
          temperature: 0.8,
          responseMimeType: 'application/json',
          maxOutputTokens: 8192,
          signal,
        });

        const parsedScripts = extractScriptsFromRawText(
          rawText,
          productBrief,
          config,
          task.assignedAngles,
          task.startIndex,
          targetWords
        );

        if (parsedScripts.length === 0) {
          return task.assignedAngles.map((ang, idx) =>
            buildFallbackScript(productBrief, config, ang, task.startIndex + idx, targetWords)
          );
        }

        return parsedScripts;
      } catch (batchErr: any) {
        if (signal?.aborted || batchErr?.name === 'AbortError') {
          throw batchErr;
        }
        const msg = batchErr?.message || '';
        if (
          batchErr?.isQuotaExhausted ||
          batchErr?.isMissingKey ||
          isGeminiInvalidKeyError(batchErr) ||
          isGeminiProxyDisabledError(batchErr) ||
          msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
          msg.includes('429') ||
          msg.includes('MISSING_MOBILE_API_KEY')
        ) {
          throw batchErr;
        }

        console.warn(`[DirectGemini Batch Error] Using fallback synthesis:`, msg);
        return task.assignedAngles.map((ang, idx) =>
          buildFallbackScript(productBrief, config, ang, task.startIndex + idx, targetWords)
        );
      }
    }
  );

  let combinedScripts = batchResults.flat();
  if (combinedScripts.length < totalCount) {
    const missingCount = totalCount - combinedScripts.length;
    const topUpStartIndex = combinedScripts.length + 1;
    const topUpAngles = getAssignedAngles(topUpStartIndex, missingCount, config.selectedAngles);
    for (let i = 0; i < missingCount; i++) {
      combinedScripts.push(
        buildFallbackScript(
          productBrief,
          config,
          topUpAngles[i] || 'Problem-Solution (Solusi Masalah)',
          topUpStartIndex + i,
          targetWords
        )
      );
    }
  }

  const normalizedScripts = combinedScripts.slice(0, totalCount).map((s, idx) => {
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

  return {
    productBrief,
    scripts: normalizedScripts,
  };
}

/**
 * Direct Client-Side Script Generation with Live Real-Time Token Streaming (TTFT 1-2s).
 * Enables word-by-word streaming on Native Android APK (Capacitor) directly against Google AI Studio API.
 */
export async function directGenerateScriptsStream(params: {
  productBrief: ProductBrief;
  config: GenerationConfig;
  apiKey?: string;
  preferredModel?: string;
  previousWaveContext?: PreviousWaveContext | null;
  signal?: AbortSignal;
  onChunk?: (text: string) => void;
  onScriptReady?: (script: ScriptItem) => void;
}): Promise<GenerateScriptsResponse> {
  const { productBrief, config, apiKey, preferredModel, previousWaveContext, signal, onChunk, onScriptReady } = params;

  if (signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const targetWords = getTargetWordsForDuration(config.durationSeconds);
  const totalCount = Math.max(1, Math.min(30, config.scriptCount));
  const batchTasks = createBatchTasks(totalCount, config.selectedAngles);
  const antiDupNote = buildAntiDuplicatePromptSummary(previousWaveContext);

  const processBatchTask = async (
    task: typeof batchTasks[0],
    taskIdx: number
  ): Promise<ScriptItem[]> => {
    if (signal?.aborted) {
      const abortErr = new Error('Permintaan dibatalkan.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const endIndex = task.startIndex + task.batchCount - 1;
    const basePrompt = buildBatchUserPrompt({
      productBrief,
      config,
      batchNumber: task.batchNumber,
      startIndex: task.startIndex,
      endIndex,
      batchCount: task.batchCount,
      assignedAngles: task.assignedAngles,
      targetWords,
    });
    const userPrompt = antiDupNote ? `${antiDupNote}\n\n${basePrompt}` : basePrompt;

    let accumulatedText = '';
    let lastScannedLength = 0;
    const emittedIndices = new Set<number>();

    try {
      accumulatedText = await callGeminiDirectStream({
        contents: userPrompt,
        systemInstruction: STATIC_AFFILIATE_SYSTEM_PROMPT,
        apiKey,
        preferredModel,
        temperature: 0.8,
        responseMimeType: 'application/json',
        maxOutputTokens: 8192,
        signal,
        onAttemptStart: () => {
          accumulatedText = '';
          lastScannedLength = 0;
        },
        onChunk: (chunk) => {
          accumulatedText += chunk;
          if (taskIdx === 0 && onChunk) onChunk(chunk);
          if (
            onScriptReady &&
            chunk.includes('}') &&
            accumulatedText.length > 80 &&
            accumulatedText.length - lastScannedLength >= 100
          ) {
            lastScannedLength = accumulatedText.length;
            const completedObjs = extractCompletedJsonObjects(accumulatedText);
            if (completedObjs.length > 0) {
              const parsed = normalizeRawScripts(
                completedObjs,
                productBrief,
                config,
                task.assignedAngles,
                task.startIndex,
                targetWords
              );
              parsed.forEach((script, idx) => {
                if (!emittedIndices.has(idx) && script.segments && script.segments.length >= 3) {
                  emittedIndices.add(idx);
                  onScriptReady(script);
                }
              });
            }
          }
        },
      });

      const batchScripts = extractScriptsFromRawText(
        accumulatedText,
        productBrief,
        config,
        task.assignedAngles,
        task.startIndex,
        targetWords
      );
      const outputList: ScriptItem[] = [];
      if (batchScripts.length === 0) {
        task.assignedAngles.forEach((ang, idx) => {
          const fb = buildFallbackScript(
            productBrief,
            config,
            ang,
            task.startIndex + idx,
            targetWords
          );
          if (onScriptReady && !emittedIndices.has(idx)) {
            emittedIndices.add(idx);
            onScriptReady(fb);
          }
          outputList.push(fb);
        });
      } else {
        batchScripts.forEach((script, idx) => {
          if (onScriptReady && !emittedIndices.has(idx)) {
            emittedIndices.add(idx);
            onScriptReady(script);
          }
          outputList.push(script);
        });
      }
      return outputList;
    } catch (batchErr: any) {
      if (signal?.aborted || batchErr?.name === 'AbortError') {
        throw batchErr;
      }
      const msg = batchErr?.message || '';
      if (
        batchErr?.isQuotaExhausted ||
        batchErr?.isMissingKey ||
        isGeminiInvalidKeyError(batchErr) ||
        isGeminiProxyDisabledError(batchErr) ||
        msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
        msg.includes('429') ||
        msg.includes('MISSING_MOBILE_API_KEY')
      ) {
        throw batchErr;
      }

      console.warn(`[DirectGemini Stream Batch Error] Using fallback synthesis:`, msg);
      const fallbackList: ScriptItem[] = [];
      task.assignedAngles.forEach((ang, idx) => {
        const fb = buildFallbackScript(
          productBrief,
          config,
          ang,
          task.startIndex + idx,
          targetWords
        );
        if (onScriptReady && !emittedIndices.has(idx)) {
          emittedIndices.add(idx);
          onScriptReady(fb);
        }
        fallbackList.push(fb);
      });
      return fallbackList;
    }
  };

  let allScripts: ScriptItem[] = [];

  if (batchTasks.length === 1) {
    allScripts = await processBatchTask(batchTasks[0], 0);
  } else {
    const results = await runWithConcurrency(
      batchTasks,
      Math.min(2, batchTasks.length),
      async (task, taskIdx) => processBatchTask(task, taskIdx)
    );
    for (const r of results) {
      if (Array.isArray(r)) allScripts.push(...r);
    }
  }

  if (allScripts.length < totalCount) {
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
      onScriptReady?.(fb);
    }
  }

  const normalizedScripts = allScripts.slice(0, totalCount).map((s, idx) => {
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

  return {
    productBrief,
    scripts: normalizedScripts,
  };
}

/**
 * Direct Client-Side Script Refinement:
 * Refines a single script directly with Google AI Studio.
 */
export async function directRefineScript(params: {
  script: ScriptItem;
  productBrief: ProductBrief;
  config: GenerationConfig;
  refinementType: string;
  customInstruction?: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<RefineScriptResponse> {
  const { script, productBrief, config, refinementType, customInstruction, apiKey, preferredModel, signal } = params;

  const userPrompt = buildRefineScriptPrompt({
    script,
    productBrief,
    config,
    refinementType,
    customInstruction,
  });

  try {
    const rawText = await callGeminiDirect({
      contents: userPrompt,
      systemInstruction: STATIC_AFFILIATE_SYSTEM_PROMPT,
      apiKey,
      preferredModel,
      temperature: 0.7,
      responseMimeType: 'application/json',
      maxOutputTokens: 3072,
      signal,
    });

    const parsed = parseJsonObjectSafe(rawText);
    if (Array.isArray(parsed.segments) || (parsed.voiceoverOnly && typeof parsed.voiceoverOnly === 'string')) {
      return {
        script: buildRefinedScriptFromRaw(rawText, script, config),
      };
    }
  } catch (err: any) {
    if (signal?.aborted || err?.name === 'AbortError') {
      throw err;
    }
    const msg = err?.message || '';
    if (
      err?.isQuotaExhausted ||
      err?.isMissingKey ||
      msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
      msg.includes('429')
    ) {
      throw err;
    }
    console.warn('[DirectRefine] Refinement failed, returning original script:', msg);
  }

  return { script };
}

/**
 * Direct Client-Side Script Extras (Teks Overlay Hook & Multi-Platform Caption + Hashtags)
 */
export async function directGenerateScriptExtras(params: {
  script: ScriptItem;
  productBrief?: ProductBrief;
  extraType: ScriptExtraType;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<GenerateScriptExtraResponse> {
  const { script, productBrief, extraType, apiKey, preferredModel, signal } = params;

  const prompt = buildScriptExtrasPrompt({
    script,
    productBrief,
    extraType,
  });

  const rawText = await callGeminiDirect({
    contents: prompt,
    apiKey,
    preferredModel,
    temperature: 0.75,
    responseMimeType: 'application/json',
    maxOutputTokens: 2048,
    signal,
  });

  if (extraType === 'overlay') {
    const overlayResult = postProcessScriptOverlayResult(rawText);
    return {
      text: overlayResult.text,
      alternatives: overlayResult.alternatives,
      extraType,
    };
  }

  return {
    text: postProcessScriptExtra(rawText, extraType),
    extraType,
  };
}

/**
 * Direct Client-Side Teleprompter Format (Kode Intonasi frasa semantik + Kata Kunci)
 */
export async function directGenerateTeleprompterFormat(params: {
  script: ScriptItem;
  productBrief?: ProductBrief;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}) {
  const { script, productBrief, apiKey, preferredModel, signal } = params;

  const prompt = buildTeleprompterFormatPrompt({ script, productBrief });

  const rawText = await callGeminiDirect({
    contents: prompt,
    apiKey,
    preferredModel,
    temperature: 0.3,
    responseMimeType: 'application/json',
    maxOutputTokens: 4096,
    signal,
  });

  return parseTeleprompterFormatResponse(rawText, script);
}

