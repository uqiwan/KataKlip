/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  fetchApiWithFallback,
  hasCustomBackendUrl,
  isBackendUnavailableError,
  isMobileApp,
  safeParseJsonResponse,
} from '../utils/api';
import { buildSafeApiKeyHeader, isGeminiProxyDisabledError } from '../utils/apiKeys';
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
  GenerateTeleprompterFormatResponse,
} from '../types';
import {
  directExtractProduct,
  directGenerateScripts,
  directGenerateScriptsStream,
  directRefineScript,
  directGenerateScriptExtras,
  directGenerateTeleprompterFormat,
} from './directGeminiService';
import { resolveDirectApiKeys } from './directVoiceOverService';
import { parseSseEventsFromBuffer } from '../utils/sseParser';


export interface AnalyzeInputParams {
  inputMode: InputMode;
  textDescription?: string;
  productUrl?: string;
  images?: Array<{ name: string; mimeType: string; base64Data: string; size: number }>;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}

/**
 * Universal Extraction:
 * Prioritizes backend proxy to support SSRF protection, URL scraping, and server-side keys.
 * If offline or backend proxy is unreachable, gracefully falls back to client-side direct Gemini call.
 */
export async function executeExtractProduct(
  params: AnalyzeInputParams
): Promise<ExtractProductResponse> {
  const apiKey = params.apiKey?.trim();
  const hasUrlInput = params.inputMode === 'url' || Boolean(params.productUrl && params.productUrl.trim());

  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  if (!hasUrlInput && isMobileApp() && !hasCustomBackendUrl() && resolveDirectApiKeys(apiKey).length > 0) {
    return await directExtractProduct(params);
  }

  // 1. Try backend proxy first (Web and Android both supported via cloud backend)
  try {
    const response = await fetchApiWithFallback('/api/extract-product', {
      method: 'POST',
      signal: params.signal,
      headers: {
        'Content-Type': 'application/json',
        ...buildSafeApiKeyHeader(apiKey),
      },
      body: JSON.stringify({
        inputMode: params.inputMode,
        textDescription: params.textDescription,
        productUrl: params.productUrl,
        images: params.images,
        apiKey,
        preferredModel: params.preferredModel,
      }),
    });

    return await safeParseJsonResponse<ExtractProductResponse>(
      response,
      'mengekstrak informasi produk'
    );
  } catch (proxyErr: any) {
    if (params.signal?.aborted || proxyErr?.name === 'AbortError') {
      throw proxyErr;
    }
    // If proxy failed due to network / sleeping backend and user has API key, run directly
    if (
      (isBackendUnavailableError(proxyErr) || isGeminiProxyDisabledError(proxyErr)) &&
      resolveDirectApiKeys(apiKey).length > 0
    ) {
      console.info('[aiClientService] Proxy offline/disabled, falling back to direct Google AI Studio API.');
      return await directExtractProduct(params);
    }

    throw proxyErr;
  }
}

/**
 * Universal Script Generation:
 * Calls server proxy with automatic client-side fallback if backend is unreachable.
 */
export async function executeGenerateScripts(params: {
  productBrief: ProductBrief;
  config: GenerationConfig;
  apiKey?: string;
  preferredModel?: string;
  previousWaveContext?: import('../../shared/projectHierarchy').PreviousWaveContext | null;
  signal?: AbortSignal;
}): Promise<GenerateScriptsResponse> {
  const apiKey = params.apiKey?.trim();

  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  if (isMobileApp() && !hasCustomBackendUrl() && resolveDirectApiKeys(apiKey).length > 0) {
    return await directGenerateScripts(params);
  }

  try {
    const response = await fetchApiWithFallback('/api/generate-scripts', {
      method: 'POST',
      signal: params.signal,
      headers: {
        'Content-Type': 'application/json',
        ...buildSafeApiKeyHeader(apiKey),
      },
      body: JSON.stringify({
        productBrief: params.productBrief,
        config: params.config,
        apiKey,
        preferredModel: params.preferredModel,
        ...(params.previousWaveContext ? { previousWaveContext: params.previousWaveContext } : {}),
      }),
    });

    return await safeParseJsonResponse<GenerateScriptsResponse>(
      response,
      'membuat skrip video'
    );
  } catch (proxyErr: any) {
    if (params.signal?.aborted || proxyErr?.name === 'AbortError') {
      throw proxyErr;
    }
    if (
      (isBackendUnavailableError(proxyErr) || isGeminiProxyDisabledError(proxyErr)) &&
      resolveDirectApiKeys(apiKey).length > 0
    ) {
      console.info('[aiClientService] Proxy unavailable/disabled, falling back to direct Google AI Studio API.');
      return await directGenerateScripts(params);
    }

    throw proxyErr;
  }
}

/**
 * Universal Real-Time Script Generation with Live Token Streaming:
 * In Web & Android APK, connects to /api/generate-scripts-stream via SSE fetch reader
 * with automatic client-side fallback if backend proxy is offline.
 */
export async function executeGenerateScriptsStream(params: {
  productBrief: ProductBrief;
  config: GenerationConfig;
  apiKey?: string;
  preferredModel?: string;
  previousWaveContext?: import('../../shared/projectHierarchy').PreviousWaveContext | null;
  signal?: AbortSignal;
  onChunk: (chunk: string) => void;
  onScriptReady: (script: ScriptItem) => void;
}): Promise<GenerateScriptsResponse> {
  const apiKey = params.apiKey?.trim();

  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  if (isMobileApp() && !hasCustomBackendUrl() && resolveDirectApiKeys(apiKey).length > 0) {
    return await directGenerateScriptsStream({
      productBrief: params.productBrief,
      config: params.config,
      apiKey,
      preferredModel: params.preferredModel,
      previousWaveContext: params.previousWaveContext,
      signal: params.signal,
      onChunk: params.onChunk,
      onScriptReady: params.onScriptReady,
    });
  }

  const streamAbortController = new AbortController();
  const IDLE_READ_TIMEOUT_MS = 45000;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let didIdleTimeout = false;

  const onExternalAbort = () => {
    streamAbortController.abort();
  };
  if (params.signal) {
    params.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const resetIdleWatchdog = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      didIdleTimeout = true;
      streamAbortController.abort();
    }, IDLE_READ_TIMEOUT_MS);
  };

  const clearIdleWatchdog = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const streamedScripts: ScriptItem[] = [];
  let finalScripts: ScriptItem[] = [];

  const handleParsedEvents = (events: ReturnType<typeof parseSseEventsFromBuffer>['events']) => {
    for (const ev of events) {
      const { eventType, data } = ev;
      if (!data) continue;

      if (eventType === 'chunk' && data.text) {
        params.onChunk(data.text);
      } else if (eventType === 'script' && data.script) {
        const script = data.script as ScriptItem;
        if (!streamedScripts.some((s) => s.id === script.id && s.title === script.title)) {
          streamedScripts.push(script);
        }
        params.onScriptReady(script);
      } else if (eventType === 'done' && Array.isArray(data.scripts)) {
        finalScripts = data.scripts;
      } else if (eventType === 'error') {
        const err: any = new Error(data.error || 'Kendala saat streaming skrip');
        if (typeof data.status === 'number') err.status = data.status;
        if (data.isQuota) err.isQuotaExhausted = true;
        if (data.isMissingKey) {
          err.isMissingKey = true;
          if (!err.status) err.status = 401;
        }
        throw err;
      }
    }
  };

  // In Web environment, try SSE proxy endpoint first
  try {
    resetIdleWatchdog();
    const response = await fetchApiWithFallback('/api/generate-scripts-stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        ...buildSafeApiKeyHeader(apiKey),
      },
      body: JSON.stringify({
        productBrief: params.productBrief,
        config: params.config,
        apiKey,
        preferredModel: params.preferredModel,
        ...(params.previousWaveContext ? { previousWaveContext: params.previousWaveContext } : {}),
      }),
      signal: streamAbortController.signal,
    });

    if (!response.ok) {
      clearIdleWatchdog();
      const errJson = await response.json().catch(() => null);
      const err: any = new Error(errJson?.error || `HTTP ${response.status}`);
      err.status = response.status;
      err.isAuthRequired = Boolean(errJson?.isAuthRequired);
      err.isLicenseError = Boolean(errJson?.isLicenseError);
      err.licenseStatus = errJson?.licenseStatus;
      err.isMissingKey = (!err.isAuthRequired && response.status === 401) || Boolean(errJson?.isMissingKey);
      err.isQuotaExhausted = Boolean(errJson?.isQuotaExhausted || response.status === 429);
      throw err;
    }

    if (!response.body) {
      clearIdleWatchdog();
      throw new Error('ReadableStream tidak tersedia.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      resetIdleWatchdog();
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        const flushed = parseSseEventsFromBuffer(buffer, true);
        handleParsedEvents(flushed.events);
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseEventsFromBuffer(buffer, false);
      buffer = parsed.remainder;
      handleParsedEvents(parsed.events);
    }

    clearIdleWatchdog();

    const resolvedScripts = finalScripts.length > 0 ? finalScripts : streamedScripts;
    if (resolvedScripts.length > 0) {
      return {
        productBrief: params.productBrief,
        scripts: resolvedScripts,
      };
    }

    if (params.signal?.aborted) {
      const abortErr = new Error('Permintaan dibatalkan.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    // Stream closed cleanly without emitting any scripts -> recover via non-streaming endpoint
    console.warn('[aiClientService] SSE stream selesai tanpa skrip. Beralih ke fallback /api/generate-scripts...');
    const fallbackRes = await executeGenerateScripts({
      productBrief: params.productBrief,
      config: params.config,
      apiKey,
      preferredModel: params.preferredModel,
      signal: params.signal,
    });
    if (fallbackRes.scripts && fallbackRes.scripts.length > 0) {
      fallbackRes.scripts.forEach((script) => params.onScriptReady(script));
      return fallbackRes;
    }

    throw new Error('Server tidak menghasilkan konsep skrip apa pun. Silakan coba lagi.');
  } catch (proxyErr: any) {
    clearIdleWatchdog();

    if (params.signal?.aborted || proxyErr?.name === 'AbortError') {
      const abortErr = new Error('Permintaan dibatalkan.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    if (didIdleTimeout && !proxyErr?.status) {
      proxyErr = new Error('Koneksi streaming terhenti terlalu lama (idle timeout).');
      proxyErr.status = 504;
    }

    const msg = String(proxyErr?.message || '');
    const isAuthOrQuotaError =
      Boolean(proxyErr?.isAuthRequired) ||
      Boolean(proxyErr?.isLicenseError) ||
      Boolean(proxyErr?.isMissingKey) ||
      Boolean(proxyErr?.isQuotaExhausted) ||
      proxyErr?.status === 401 ||
      proxyErr?.status === 403 ||
      proxyErr?.status === 429 ||
      msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
      msg.includes('API_KEY_INVALID') ||
      msg.includes('API key not valid') ||
      msg.includes('PERMISSION_DENIED') ||
      msg.includes('API Key Google AI Studio belum diatur');

    if (streamedScripts.length > 0 && !isAuthOrQuotaError) {
      return {
        productBrief: params.productBrief,
        scripts: streamedScripts,
      };
    }

    if (!isAuthOrQuotaError) {
      if (
        (isBackendUnavailableError(proxyErr) || isGeminiProxyDisabledError(proxyErr)) &&
        resolveDirectApiKeys(apiKey).length > 0
      ) {
        console.info(
          '[aiClientService] Proxy streaming unavailable/disabled, falling back to direct Google AI Studio API.'
        );
        return await directGenerateScriptsStream({
          productBrief: params.productBrief,
          config: params.config,
          apiKey,
          preferredModel: params.preferredModel,
          signal: params.signal,
          onChunk: params.onChunk,
          onScriptReady: params.onScriptReady,
        });
      }

      // Recover via standard non-streaming JSON endpoint if SSE transport dropped/timed out
      try {
        console.warn('[aiClientService] SSE streaming gagal, mencoba fallback /api/generate-scripts:', msg);
        const fallbackRes = await executeGenerateScripts({
          productBrief: params.productBrief,
          config: params.config,
          apiKey,
          preferredModel: params.preferredModel,
          signal: params.signal,
        });
        if (fallbackRes.scripts && fallbackRes.scripts.length > 0) {
          fallbackRes.scripts.forEach((script) => params.onScriptReady(script));
          return fallbackRes;
        }
      } catch (fallbackErr: any) {
        if (params.signal?.aborted || fallbackErr?.name === 'AbortError') {
          throw fallbackErr;
        }
        if (
          fallbackErr?.isMissingKey ||
          fallbackErr?.isQuotaExhausted ||
          fallbackErr?.status === 401 ||
          fallbackErr?.status === 429
        ) {
          throw fallbackErr;
        }
      }
    }

    throw proxyErr;
  } finally {
    if (params.signal) {
      params.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Universal Script Refinement:
 * Calls server proxy with automatic client-side fallback if backend is unreachable.
 */
export async function executeRefineScript(params: {
  script: ScriptItem;
  productBrief: ProductBrief;
  config: GenerationConfig;
  refinementType: any;
  customInstruction?: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<RefineScriptResponse> {
  const apiKey = params.apiKey?.trim();

  if (isMobileApp() && !hasCustomBackendUrl() && resolveDirectApiKeys(apiKey).length > 0) {
    return await directRefineScript(params);
  }

  // Try proxy first
  try {
    const response = await fetchApiWithFallback('/api/refine-script', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildSafeApiKeyHeader(apiKey),
      },
      body: JSON.stringify({
        script: params.script,
        productBrief: params.productBrief,
        config: params.config,
        refinementType: params.refinementType,
        customInstruction: params.customInstruction,
        apiKey,
        preferredModel: params.preferredModel,
      }),
      signal: params.signal,
    });

    return await safeParseJsonResponse<RefineScriptResponse>(
      response,
      'memperbaiki skrip'
    );
  } catch (proxyErr: any) {
    if (
      !params.signal?.aborted &&
      proxyErr?.name !== 'AbortError' &&
      (isBackendUnavailableError(proxyErr) || isGeminiProxyDisabledError(proxyErr)) &&
      resolveDirectApiKeys(apiKey).length > 0
    ) {
      console.info('[aiClientService] Proxy endpoint offline/disabled, falling back to direct Google AI Studio API.');
      return await directRefineScript(params);
    }

    throw proxyErr;
  }
}

/**
 * Generate Hook Overlay text or Multi-Platform Caption + Hashtags for a ScriptItem.
 */
export async function executeGenerateScriptExtras(params: {
  script: ScriptItem;
  productBrief?: ProductBrief;
  extraType: ScriptExtraType;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<GenerateScriptExtraResponse> {
  const apiKey = params.apiKey?.trim();

  if (isMobileApp() && !hasCustomBackendUrl() && resolveDirectApiKeys(apiKey).length > 0) {
    return await directGenerateScriptExtras(params);
  }

  try {
    const response = await fetchApiWithFallback('/api/generate-script-extras', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildSafeApiKeyHeader(apiKey),
      },
      body: JSON.stringify({
        script: params.script,
        productBrief: params.productBrief,
        extraType: params.extraType,
        apiKey,
        preferredModel: params.preferredModel,
      }),
      signal: params.signal,
    });

    return await safeParseJsonResponse<GenerateScriptExtraResponse>(
      response,
      params.extraType === 'overlay' ? 'membuat teks overlay hook' : 'membuat caption lengkap'
    );
  } catch (proxyErr: any) {
    if (
      !params.signal?.aborted &&
      proxyErr?.name !== 'AbortError' &&
      (isBackendUnavailableError(proxyErr) || isGeminiProxyDisabledError(proxyErr)) &&
      resolveDirectApiKeys(apiKey).length > 0
    ) {
      return await directGenerateScriptExtras(params);
    }
    throw proxyErr;
  }
}

/**
 * Generate semantic Kode Intonasi + Kata Kunci (Memory Triggers) for teleprompter.
 */
export async function executeGenerateTeleprompterFormat(params: {
  script: ScriptItem;
  productBrief?: ProductBrief;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<GenerateTeleprompterFormatResponse> {
  const apiKey = params.apiKey?.trim();

  if (isMobileApp() && !hasCustomBackendUrl() && resolveDirectApiKeys(apiKey).length > 0) {
    return await directGenerateTeleprompterFormat(params);
  }

  try {
    const response = await fetchApiWithFallback('/api/scripts/teleprompter-format', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildSafeApiKeyHeader(apiKey),
      },
      body: JSON.stringify({
        script: params.script,
        productBrief: params.productBrief,
        apiKey,
        preferredModel: params.preferredModel,
      }),
      signal: params.signal,
    });

    return await safeParseJsonResponse<GenerateTeleprompterFormatResponse>(
      response,
      'membuat format teleprompter'
    );
  } catch (proxyErr: any) {
    if (
      !params.signal?.aborted &&
      proxyErr?.name !== 'AbortError' &&
      (isBackendUnavailableError(proxyErr) || isGeminiProxyDisabledError(proxyErr)) &&
      resolveDirectApiKeys(apiKey).length > 0
    ) {
      return await directGenerateTeleprompterFormat(params);
    }
    throw proxyErr;
  }
}

