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
import { CREATOR_ENGINE_ID } from '../utils/creatorScriptEngine';
import {
  directAnalyzeCreatorImage,
  directAnalyzeCreatorVideo,
  directGenerateCreatorBrief,
  directGenerateCreatorScript,
  directRefineCreatorScript,
  directTranscribeCreatorAudio,
  resolveDirectCreatorApiKeys,
} from './directCreatorService';
import type {
  CreatorBrief,
  CreatorInputSource,
  CreatorInputStatus,
  CreatorScriptSettings,
  CreatorScriptVersion,
  CreatorUrlRefType,
  CreatorVideoGoal,
} from '../types/creator';

function shouldPreferDirectCreatorApi(explicitApiKey?: string): boolean {
  if (!isMobileApp() || hasCustomBackendUrl()) return false;
  return resolveDirectCreatorApiKeys(explicitApiKey).length > 0;
}

async function runWithCreatorDirectFallback<T>(params: {
  apiKey?: string;
  serverCall: () => Promise<T>;
  directCall: () => Promise<T>;
}): Promise<T> {
  if (shouldPreferDirectCreatorApi(params.apiKey)) {
    return await params.directCall();
  }
  try {
    return await params.serverCall();
  } catch (err: any) {
    if (
      (isBackendUnavailableError(err) || isGeminiProxyDisabledError(err)) &&
      resolveDirectCreatorApiKeys(params.apiKey).length > 0
    ) {
      return await params.directCall();
    }
    throw err;
  }
}

export interface ExtractCreatorUrlResponse {
  status: CreatorInputStatus;
  sourceName: string;
  extractedContent: string;
  platform: string;
  extractionMethod: string;
  limitations?: string;
  errorMessage?: string;
}

export interface ExtractCreatorFileResponse {
  status: CreatorInputStatus;
  sourceName: string;
  extractedContent: string;
  fileType: string;
  extractionMethod: string;
  limitations?: string;
  errorMessage?: string;
}

export interface TranscribeCreatorAudioResponse {
  transcript: string;
  languageNote?: string;
}

export interface AnalyzeCreatorImageResponse {
  extractedContent: string;
  mainObjects: string[];
  contextSummary: string;
  visibleText: string;
  contentIdeas: string[];
}

export interface AnalyzeCreatorVideoResponse {
  extractedContent: string;
  transcript: string;
  visualSummary: string;
  analyzedVisual: boolean;
  analyzedAudio: boolean;
  limitations?: string;
}

export async function extractCreatorUrlApi(params: {
  url: string;
  urlRefType?: CreatorUrlRefType;
  signal?: AbortSignal;
}): Promise<ExtractCreatorUrlResponse> {
  const res = await fetchApiWithFallback('/api/creator/extract-url', {
    method: 'POST',
    signal: params.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'creator',
      url: params.url,
      urlRefType: params.urlRefType,
    }),
  });
  return safeParseJsonResponse<ExtractCreatorUrlResponse>(res, 'membaca tautan URL');
}

export async function extractCreatorFileApi(params: {
  fileName: string;
  mimeType: string;
  base64Data: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<ExtractCreatorFileResponse> {
  const apiKey = params.apiKey?.trim();
  const res = await fetchApiWithFallback('/api/creator/extract-file', {
    method: 'POST',
    signal: params.signal,
    headers: {
      'Content-Type': 'application/json',
      ...buildSafeApiKeyHeader(apiKey),
    },
    body: JSON.stringify({
      mode: 'creator',
      fileName: params.fileName,
      mimeType: params.mimeType,
      base64Data: params.base64Data,
      apiKey,
      preferredModel: params.preferredModel,
    }),
  });
  return safeParseJsonResponse<ExtractCreatorFileResponse>(res, 'mengekstrak dokumen');
}

export async function transcribeCreatorAudioApi(params: {
  audioBase64: string;
  mimeType: string;
  fileName: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<TranscribeCreatorAudioResponse> {
  const apiKey = params.apiKey?.trim();
  return runWithCreatorDirectFallback({
    apiKey,
    serverCall: async () => {
      const res = await fetchApiWithFallback('/api/creator/transcribe-audio', {
        method: 'POST',
        signal: params.signal,
        headers: {
          'Content-Type': 'application/json',
          ...buildSafeApiKeyHeader(apiKey),
        },
        body: JSON.stringify({
          mode: 'creator',
          audioBase64: params.audioBase64,
          mimeType: params.mimeType,
          fileName: params.fileName,
          apiKey,
          preferredModel: params.preferredModel,
        }),
      });
      return safeParseJsonResponse<TranscribeCreatorAudioResponse>(res, 'mentranskripsi audio');
    },
    directCall: () =>
      directTranscribeCreatorAudio({
        audioBase64: params.audioBase64,
        mimeType: params.mimeType,
        fileName: params.fileName,
        apiKey,
        preferredModel: params.preferredModel,
        signal: params.signal,
      }),
  });
}

export async function analyzeCreatorImageApi(params: {
  base64Data: string;
  mimeType: string;
  fileName: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<AnalyzeCreatorImageResponse> {
  const apiKey = params.apiKey?.trim();
  return runWithCreatorDirectFallback({
    apiKey,
    serverCall: async () => {
      const res = await fetchApiWithFallback('/api/creator/analyze-image', {
        method: 'POST',
        signal: params.signal,
        headers: {
          'Content-Type': 'application/json',
          ...buildSafeApiKeyHeader(apiKey),
        },
        body: JSON.stringify({
          mode: 'creator',
          base64Data: params.base64Data,
          mimeType: params.mimeType,
          fileName: params.fileName,
          apiKey,
          preferredModel: params.preferredModel,
        }),
      });
      return safeParseJsonResponse<AnalyzeCreatorImageResponse>(res, 'menganalisis gambar');
    },
    directCall: () =>
      directAnalyzeCreatorImage({
        base64Data: params.base64Data,
        mimeType: params.mimeType,
        fileName: params.fileName,
        apiKey,
        preferredModel: params.preferredModel,
        signal: params.signal,
      }),
  });
}

export async function analyzeCreatorVideoApi(params: {
  fileName: string;
  durationSeconds?: number;
  dimensions?: string;
  videoGoal: CreatorVideoGoal;
  frames?: Array<{ timestampSec: number; base64Data: string; mimeType: string }>;
  videoBase64?: string;
  videoMimeType?: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<AnalyzeCreatorVideoResponse> {
  const apiKey = params.apiKey?.trim();
  return runWithCreatorDirectFallback({
    apiKey,
    serverCall: async () => {
      const res = await fetchApiWithFallback('/api/creator/analyze-video', {
        method: 'POST',
        signal: params.signal,
        headers: {
          'Content-Type': 'application/json',
          ...buildSafeApiKeyHeader(apiKey),
        },
        body: JSON.stringify({
          mode: 'creator',
          fileName: params.fileName,
          durationSeconds: params.durationSeconds,
          dimensions: params.dimensions,
          videoGoal: params.videoGoal,
          frames: params.frames,
          videoBase64: params.videoBase64,
          videoMimeType: params.videoMimeType,
          apiKey,
          preferredModel: params.preferredModel,
        }),
      });
      return safeParseJsonResponse<AnalyzeCreatorVideoResponse>(res, 'menganalisis video');
    },
    directCall: () =>
      directAnalyzeCreatorVideo({
        fileName: params.fileName,
        durationSeconds: params.durationSeconds,
        dimensions: params.dimensions,
        videoGoal: params.videoGoal,
        frames: params.frames,
        videoBase64: params.videoBase64,
        videoMimeType: params.videoMimeType,
        apiKey,
        preferredModel: params.preferredModel,
        signal: params.signal,
      }),
  });
}

export async function generateCreatorBriefApi(params: {
  sources: CreatorInputSource[];
  combinedContext: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{ brief: CreatorBrief }> {
  const apiKey = params.apiKey?.trim();
  // Strip retryPayload & previewUrl before sending source metadata to backend
  const cleanSources = params.sources.map((s) => ({
    ...s,
    metadata: s.metadata
      ? {
          ...s.metadata,
          retryPayload: undefined,
          previewUrl: undefined,
        }
      : undefined,
  }));

  return runWithCreatorDirectFallback({
    apiKey,
    serverCall: async () => {
      const res = await fetchApiWithFallback('/api/creator/generate-brief', {
        method: 'POST',
        signal: params.signal,
        headers: {
          'Content-Type': 'application/json',
          ...buildSafeApiKeyHeader(apiKey),
        },
        body: JSON.stringify({
          mode: 'creator',
          engine: CREATOR_ENGINE_ID,
          sources: cleanSources,
          combinedContext: params.combinedContext,
          apiKey,
          preferredModel: params.preferredModel,
        }),
      });
      return safeParseJsonResponse<{ brief: CreatorBrief }>(res, 'menyusun brief konten');
    },
    directCall: () =>
      directGenerateCreatorBrief({
        sources: cleanSources,
        combinedContext: params.combinedContext,
        apiKey,
        preferredModel: params.preferredModel,
        signal: params.signal,
      }),
  });
}

export async function generateCreatorScriptApi(params: {
  brief: CreatorBrief;
  settings: CreatorScriptSettings;
  combinedContext: string;
  versionNumber: number;
  variationNote?: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{ scriptVersion: CreatorScriptVersion }> {
  const apiKey = params.apiKey?.trim();
  return runWithCreatorDirectFallback({
    apiKey,
    serverCall: async () => {
      const res = await fetchApiWithFallback('/api/creator/generate-script', {
        method: 'POST',
        signal: params.signal,
        headers: {
          'Content-Type': 'application/json',
          ...buildSafeApiKeyHeader(apiKey),
        },
        body: JSON.stringify({
          mode: 'creator',
          engine: CREATOR_ENGINE_ID,
          brief: params.brief,
          settings: params.settings,
          combinedContext: params.combinedContext,
          versionNumber: params.versionNumber,
          variationNote: params.variationNote,
          apiKey,
          preferredModel: params.preferredModel,
        }),
      });
      return safeParseJsonResponse<{ scriptVersion: CreatorScriptVersion }>(
        res,
        'membuat skrip kreator'
      );
    },
    directCall: () =>
      directGenerateCreatorScript({
        brief: params.brief,
        settings: params.settings,
        combinedContext: params.combinedContext,
        versionNumber: params.versionNumber,
        variationNote: params.variationNote,
        apiKey,
        preferredModel: params.preferredModel,
        signal: params.signal,
      }),
  });
}

export async function refineCreatorScriptApi(params: {
  version: CreatorScriptVersion;
  brief: CreatorBrief;
  settings: CreatorScriptSettings;
  instruction: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{ scriptVersion: CreatorScriptVersion }> {
  const apiKey = params.apiKey?.trim();
  return runWithCreatorDirectFallback({
    apiKey,
    serverCall: async () => {
      const res = await fetchApiWithFallback('/api/creator/refine-script', {
        method: 'POST',
        signal: params.signal,
        headers: {
          'Content-Type': 'application/json',
          ...buildSafeApiKeyHeader(apiKey),
        },
        body: JSON.stringify({
          mode: 'creator',
          engine: CREATOR_ENGINE_ID,
          version: params.version,
          brief: params.brief,
          settings: params.settings,
          instruction: params.instruction,
          apiKey,
          preferredModel: params.preferredModel,
        }),
      });
      return safeParseJsonResponse<{ scriptVersion: CreatorScriptVersion }>(
        res,
        'menyempurnakan skrip'
      );
    },
    directCall: () =>
      directRefineCreatorScript({
        version: params.version,
        brief: params.brief,
        settings: params.settings,
        instruction: params.instruction,
        apiKey,
        preferredModel: params.preferredModel,
        signal: params.signal,
      }),
  });
}
