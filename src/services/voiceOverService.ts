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
import { buildSafeApiKeyHeader } from '../utils/apiKeys';
import type {
  AnalyzeVoiceResponse,
  GenerateVoiceOverRequest,
  GenerateVoiceOverResponse,
  PresetVoiceId,
  PreviewVoiceResponse,
} from '../types/voiceOver';
import {
  directAnalyzeRecordedVoice,
  directGenerateVoiceOver,
  directPreviewPresetVoice,
  resolveDirectApiKeys,
} from './directVoiceOverService';
import {
  buildFallbackPersonalVoiceProfile,
  convertAudioBlobToWav,
} from '../utils/audioWavConverter';

const clientPreviewUrlCache = new Map<PresetVoiceId, string>();


function shouldPreferDirectVoiceApi(explicitApiKey?: string): boolean {
  if (!isMobileApp() || hasCustomBackendUrl()) return false;
  return resolveDirectApiKeys(explicitApiKey).length > 0;
}

function buildBackendUnavailableMissingKeyError(): Error {
  const err: any = new Error(
    'Server Voice Over tidak tersedia di aplikasi. Masukkan API Key Google AI Studio Anda di menu Akun (kanan atas) agar Voice Over berjalan langsung dari perangkat.'
  );
  err.isMissingKey = true;
  err.status = 401;
  return err;
}

export function base64ToAudioBlob(base64: string, mimeType = 'audio/wav'): Blob {
  const cleanBase64 = base64.includes(',') ? base64.split(',')[1] : base64;
  const binaryStr = atob(cleanBase64);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader === 'undefined') {
    const arr = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < arr.length; i += chunk) {
      binary += String.fromCharCode(...arr.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Gagal membaca data rekaman audio.'));
    reader.readAsDataURL(blob);
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Gagal mengonversi rekaman audio.'));
    reader.readAsDataURL(blob);
  });
}

export async function saveBlobWithNativeOrBrowser(
  blob: Blob,
  filename: string
): Promise<boolean> {
  const bridge =
    typeof window !== 'undefined' ? (window as any).AndroidFloatingBridge : undefined;
  const cleanMime = (blob.type || 'application/octet-stream').split(';')[0].trim();

  if (isMobileApp() && bridge) {
    try {
      const b64 = await blobToBase64(blob);
      if (
        typeof bridge.beginFileSave === 'function' &&
        typeof bridge.appendFileSaveChunk === 'function' &&
        typeof bridge.finishFileSave === 'function'
      ) {
        const token = bridge.beginFileSave();
        if (token) {
          const CHUNK_SIZE = 262144;
          for (let i = 0; i < b64.length; i += CHUNK_SIZE) {
            const ok = bridge.appendFileSaveChunk(token, b64.slice(i, i + CHUNK_SIZE));
            if (!ok) {
              bridge.cancelFileSave?.(token);
              return false;
            }
          }
          const finished = Boolean(bridge.finishFileSave(token, filename, cleanMime));
          if (finished) return true;
        }
      }

      if (typeof bridge.saveFileToDownloads === 'function') {
        return Boolean(bridge.saveFileToDownloads(b64, filename, cleanMime));
      }
      return false;
    } catch {
      return false;
    }
  }

  fallbackBrowserDownload(blob, filename);
  return true;
}

function fallbackBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export async function downloadAudioBlob(blob: Blob, filename: string): Promise<boolean> {
  return await saveBlobWithNativeOrBrowser(blob, filename);
}

export async function analyzeRecordedVoice(params: {
  audioBlob: Blob;
  profileName: string;
  durationSeconds: number;
  apiKey?: string;
  signal?: AbortSignal;
}): Promise<AnalyzeVoiceResponse> {
  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const converted = await convertAudioBlobToWav(params.audioBlob, 16000);
  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const uploadBlob = converted.wavBlob || params.audioBlob;
  const audioBase64 = await blobToBase64(uploadBlob);
  const mimeType = (uploadBlob.type || 'audio/wav').split(';')[0].trim();
  const effectiveDuration = Math.max(
    2,
    Math.round(params.durationSeconds || converted.durationSeconds || 5)
  );

  const tryAcousticFallback = (err: any): AnalyzeVoiceResponse => {
    if (params.signal?.aborted || err?.name === 'AbortError' || err?.code === 'ABORT_ERR') {
      throw err;
    }
    if (err?.isAuthRequired || err?.isLicenseError || err?.status === 403) {
      throw err;
    }
    const msg = String(err?.message || '');
    const isQuota =
      Boolean(err?.isQuotaExhausted) ||
      err?.status === 429 ||
      msg.includes('TOKEN_QUOTA_EXHAUSTED') ||
      msg.includes('RESOURCE_EXHAUSTED');
    if (isQuota) throw err;

    const isMissingKey =
      Boolean(err?.isMissingKey) ||
      err?.status === 401 ||
      msg.includes('API Key Google AI Studio belum diatur');
    if (isMissingKey && resolveDirectApiKeys(params.apiKey).length === 0 && !converted.acousticProfile) {
      throw err;
    }

    return {
      profile: buildFallbackPersonalVoiceProfile({
        profileName: params.profileName,
        durationSeconds: effectiveDuration,
        acoustics: converted.acousticProfile,
      }),
    };
  };

  if (shouldPreferDirectVoiceApi(params.apiKey)) {
    try {
      return await directAnalyzeRecordedVoice({
        audioBase64,
        mimeType,
        profileName: params.profileName,
        durationSeconds: effectiveDuration,
        apiKey: params.apiKey,
        signal: params.signal,
      });
    } catch (directErr: any) {
      return tryAcousticFallback(directErr);
    }
  }

  try {
    const response = await fetchApiWithFallback('/api/voice-over/analyze-voice', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildSafeApiKeyHeader(params.apiKey),
      },
      body: JSON.stringify({
        audioBase64,
        mimeType,
        profileName: params.profileName,
        durationSeconds: effectiveDuration,
      }),
      signal: params.signal,
    });

    return await safeParseJsonResponse<AnalyzeVoiceResponse>(
      response,
      'menganalisis karakteristik rekaman suara'
    );
  } catch (proxyErr: any) {
    if (params.signal?.aborted || proxyErr?.name === 'AbortError' || proxyErr?.code === 'ABORT_ERR') {
      throw proxyErr;
    }
    if (isBackendUnavailableError(proxyErr)) {
      if (resolveDirectApiKeys(params.apiKey).length > 0) {
        try {
          return await directAnalyzeRecordedVoice({
            audioBase64,
            mimeType,
            profileName: params.profileName,
            durationSeconds: effectiveDuration,
            apiKey: params.apiKey,
            signal: params.signal,
          });
        } catch (directErr: any) {
          return tryAcousticFallback(directErr);
        }
      }
      if (converted.acousticProfile) {
        return {
          profile: buildFallbackPersonalVoiceProfile({
            profileName: params.profileName,
            durationSeconds: effectiveDuration,
            acoustics: converted.acousticProfile,
          }),
        };
      }
      throw buildBackendUnavailableMissingKeyError();
    }
    return tryAcousticFallback(proxyErr);
  }
}

export async function fetchPresetVoicePreviewUrl(params: {
  voiceId: PresetVoiceId;
  apiKey?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const existingUrl = clientPreviewUrlCache.get(params.voiceId);
  if (existingUrl) {
    return existingUrl;
  }

  let data: PreviewVoiceResponse;

  if (shouldPreferDirectVoiceApi(params.apiKey)) {
    data = await directPreviewPresetVoice({
      voiceId: params.voiceId,
      apiKey: params.apiKey,
      signal: params.signal,
    });
  } else {
    try {
      const response = await fetchApiWithFallback('/api/voice-over/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildSafeApiKeyHeader(params.apiKey),
        },
        body: JSON.stringify({
          voiceId: params.voiceId,
        }),
        signal: params.signal,
      });

      data = await safeParseJsonResponse<PreviewVoiceResponse>(
        response,
        `memuat preview suara ${params.voiceId}`
      );
    } catch (proxyErr: any) {
      if (
        !params.signal?.aborted &&
        proxyErr?.name !== 'AbortError' &&
        isBackendUnavailableError(proxyErr)
      ) {
        if (resolveDirectApiKeys(params.apiKey).length > 0) {
          data = await directPreviewPresetVoice({
            voiceId: params.voiceId,
            apiKey: params.apiKey,
            signal: params.signal,
          });
        } else {
          throw buildBackendUnavailableMissingKeyError();
        }
      } else {
        throw proxyErr;
      }
    }
  }

  const blob = base64ToAudioBlob(data.audioBase64, data.mimeType || 'audio/wav');
  const objectUrl = URL.createObjectURL(blob);
  clientPreviewUrlCache.set(params.voiceId, objectUrl);
  return objectUrl;
}

export async function generateVoiceOver(
  params: GenerateVoiceOverRequest & { apiKey?: string; signal?: AbortSignal }
): Promise<{
  audioUrl: string;
  audioBlob: Blob;
  mimeType: string;
  voiceUsed: PresetVoiceId;
  modelUsed: string;
  replicationMode: 'preset' | 'audio_analysis_voice_design';
}> {
  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  // Jangan kirim sampleAudioDataUrl ke endpoint generate untuk menjaga payload ringan & cepat
  const cleanPersonalProfile = params.personalProfile
    ? { ...params.personalProfile, sampleAudioDataUrl: undefined }
    : null;

  const cleanRequest: GenerateVoiceOverRequest & { apiKey?: string; signal?: AbortSignal } = {
    text: params.text,
    voiceMode: params.voiceMode,
    presetVoice: params.presetVoice,
    personalProfile: cleanPersonalProfile,
    style: params.style,
    pace: params.pace,
    accent: params.accent,
    pronunciationRules: params.pronunciationRules,
    apiKey: params.apiKey,
    signal: params.signal,
  };

  let data: GenerateVoiceOverResponse;

  if (shouldPreferDirectVoiceApi(params.apiKey)) {
    data = await directGenerateVoiceOver(cleanRequest);
  } else {
    try {
      const response = await fetchApiWithFallback('/api/voice-over/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildSafeApiKeyHeader(params.apiKey),
        },
        body: JSON.stringify({
          text: params.text,
          voiceMode: params.voiceMode,
          presetVoice: params.presetVoice,
          personalProfile: cleanPersonalProfile,
          style: params.style,
          pace: params.pace,
          accent: params.accent,
          pronunciationRules: params.pronunciationRules,
        }),
        signal: params.signal,
      });

      data = await safeParseJsonResponse<GenerateVoiceOverResponse>(
        response,
        'membuat audio Voice Over'
      );
    } catch (proxyErr: any) {
      if (
        !params.signal?.aborted &&
        proxyErr?.name !== 'AbortError' &&
        isBackendUnavailableError(proxyErr)
      ) {
        if (resolveDirectApiKeys(params.apiKey).length > 0) {
          data = await directGenerateVoiceOver(cleanRequest);
        } else {
          throw buildBackendUnavailableMissingKeyError();
        }
      } else {
        throw proxyErr;
      }
    }
  }

  const audioBlob = base64ToAudioBlob(data.audioBase64, data.mimeType || 'audio/wav');
  const audioUrl = URL.createObjectURL(audioBlob);

  return {
    audioUrl,
    audioBlob,
    mimeType: data.mimeType || 'audio/wav',
    voiceUsed: data.voiceUsed,
    modelUsed: data.modelUsed,
    replicationMode: data.replicationMode,
  };
}
