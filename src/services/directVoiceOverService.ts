/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AnalyzeVoiceResponse,
  GenerateVoiceOverRequest,
  GenerateVoiceOverResponse,
  PresetVoiceId,
  PreviewVoiceResponse,
} from '../types/voiceOver';
import { getPresetVoiceById } from '../utils/voiceOverConfig';
import {
  VOICE_ANALYSIS_PROMPT,
  applyVoiceOverPronunciationRules,
  buildPersonalVoiceProfileFromRaw,
  buildVoiceOverStyleInstruction,
  buildPresetPreviewStyleInstruction,
} from '../utils/voiceOverPrompts';
import {
  AUDIO_ANALYSIS_MODELS,
  TTS_DEFAULT_MODELS,
  TTS_PERSONAL_MODELS,
  cleanSingleKey,
  extractTextFromGeminiParts,
  isGeminiInvalidKeyError,
  isGeminiQuotaError,
  isSpeechMetadataUnsupportedError,
  parseApiKeys,
  safeHeaderValue,
} from '../utils/apiKeys';
import {
  VO_DEFAULT_CHUNK_MAX_CHARS,
  concatenateWavBase64Strings,
  splitVoiceOverTextIntoChunks,
} from '../utils/voiceOverLongText';

let directVoKeyRotationIndex = 0;

export function resolveDirectApiKeys(explicitApiKey?: string): string[] {
  let rawKeys: string[] = [];
  if (typeof explicitApiKey === 'string' && explicitApiKey.trim()) {
    rawKeys = parseApiKeys(explicitApiKey);
  }
  if (rawKeys.length === 0 && typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('affiliate_script_lab_api_key');
      if (stored) rawKeys = parseApiKeys(stored);
    } catch {}
  }
  return rawKeys.map(cleanSingleKey).filter((k) => k.length >= 6);
}

function getOrderedKeys(explicitApiKey?: string): string[] {
  const keys = resolveDirectApiKeys(explicitApiKey);
  if (keys.length === 0) {
    const err: any = new Error(
      'API Key Google AI Studio belum diatur. Harap masukkan API Key Anda di menu akun kanan atas.'
    );
    err.isMissingKey = true;
    err.status = 401;
    throw err;
  }
  const total = keys.length;
  const start = (directVoKeyRotationIndex++) % total;
  const ordered: string[] = [];
  for (let i = 0; i < total; i++) {
    ordered.push(keys[(start + i) % total]);
  }
  return ordered;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode.apply(null, slice as unknown as number[]));
  }
  return btoa(parts.join(''));
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function ensureWavUint8Array(
  rawBytes: Uint8Array,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16
): Uint8Array {
  if (
    rawBytes.length >= 12 &&
    rawBytes[0] === 0x52 &&
    rawBytes[1] === 0x49 &&
    rawBytes[2] === 0x46 &&
    rawBytes[3] === 0x46 && // RIFF
    rawBytes[8] === 0x57 &&
    rawBytes[9] === 0x41 &&
    rawBytes[10] === 0x56 &&
    rawBytes[11] === 0x45 // WAVE
  ) {
    return rawBytes;
  }

  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = rawBytes.length;
  const wavBytes = new Uint8Array(44 + dataSize);
  const view = new DataView(wavBytes.buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  wavBytes.set(rawBytes, 44);
  return wavBytes;
}

const isQuotaError = isGeminiQuotaError;
const isInvalidKeyError = isGeminiInvalidKeyError;


async function postGeminiRest(params: {
  model: string;
  apiKey: string;
  body: any;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<any> {
  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const cleanKey = cleanSingleKey(params.apiKey);
  const isOAuthToken = cleanKey.startsWith('ya29.');
  const endpoint = isOAuthToken
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        params.model
      )}:generateContent`
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        params.model
      )}:generateContent?key=${encodeURIComponent(cleanKey)}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (isOAuthToken) {
    headers['Authorization'] = `Bearer ${safeHeaderValue(cleanKey)}`;
  }

  const controller = new AbortController();
  let abortedByTimeout = false;
  const onExternalAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = setTimeout(() => {
    abortedByTimeout = true;
    controller.abort();
  }, params.timeoutMs || 55000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(params.body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errorJson = await res.json().catch(() => null);
      const errorMsg =
        errorJson?.error?.message || `HTTP ${res.status} ${res.statusText || 'Gagal memproses'}`;
      const err: any = new Error(errorMsg);
      err.status = res.status;
      throw err;
    }

    return await res.json();
  } catch (err: any) {
    if (params.signal?.aborted) {
      const abortErr = new Error('Permintaan dibatalkan.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (err?.name === 'AbortError' || abortedByTimeout) {
      const tErr: any = new Error('Permintaan audio Voice Over melebihi batas waktu (timeout).');
      tErr.status = 504;
      throw tErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function directAnalyzeRecordedVoice(params: {
  audioBase64: string;
  mimeType: string;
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

  const orderedKeys = getOrderedKeys(params.apiKey);
  const candidateModels = AUDIO_ANALYSIS_MODELS;

  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim();

  let lastErr: any;
  let quotaCount = 0;

  for (const key of orderedKeys) {
    let keyQuotaAllModels = true;

    for (const model of candidateModels) {
      if (params.signal?.aborted) {
        const abortErr = new Error('Permintaan dibatalkan.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      try {
        const data = await postGeminiRest({
          model,
          apiKey: key,
          timeoutMs: 45000,
          signal: params.signal,
          body: {
            contents: [
              {
                parts: [
                  {
                    inlineData: {
                      mimeType: cleanMime,
                      data: params.audioBase64,
                    },
                  },
                  { text: VOICE_ANALYSIS_PROMPT },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
            },
          },
        });

        const raw = extractTextFromGeminiParts(data?.candidates?.[0]?.content?.parts) || '{}';
        const profile = buildPersonalVoiceProfileFromRaw({
          rawJsonText: raw,
          profileName: params.profileName,
          durationSeconds: params.durationSeconds,
        });

        return { profile };
      } catch (err: any) {
        if (params.signal?.aborted || err?.name === 'AbortError') {
          throw err;
        }
        lastErr = err;
        if (isQuotaError(err)) {
          continue;
        }
        keyQuotaAllModels = false;
        if (isInvalidKeyError(err)) {
          break;
        }
        continue;
      }
    }

    if (keyQuotaAllModels) quotaCount++;
  }

  if (quotaCount >= orderedKeys.length) {
    const quotaErr: any = new Error(
      'TOKEN_QUOTA_EXHAUSTED: Kuota API Key Google Anda habis saat menganalisis rekaman suara.'
    );
    quotaErr.isQuotaExhausted = true;
    quotaErr.status = 429;
    throw quotaErr;
  }

  throw lastErr || new Error('Gagal menganalisis karakteristik suara dari rekaman mikrofon.');
}

async function synthesizeSpeechDirect(params: {
  text: string;
  voiceName: PresetVoiceId;
  styleInstruction: string;
  models: string[];
  apiKey?: string;
  signal?: AbortSignal;
}): Promise<{ audioBase64: string; mimeType: string; modelUsed: string }> {
  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const orderedKeys = getOrderedKeys(params.apiKey);
  let lastErr: any;
  let quotaCount = 0;

  for (const key of orderedKeys) {
    let keyQuotaAllModels = true;

    const metadataFallbackModels: string[] = [];

    for (const model of params.models) {
      if (params.signal?.aborted) {
        const abortErr = new Error('Permintaan dibatalkan.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      try {
        const supportsSpeechMetadata = model.includes('3.8');
        const userPart = supportsSpeechMetadata
          ? {
              text: params.text,
              speechMetadata: {
                style: params.styleInstruction,
              },
            }
          : {
              text: params.text,
            };

        const data = await postGeminiRest({
          model,
          apiKey: key,
          timeoutMs: 60000,
          signal: params.signal,
          body: {
            contents: [
              {
                role: 'user',
                parts: [userPart],
              },
            ],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: params.voiceName,
                  },
                },
              },
            },
          },
        });

        const parts = data?.candidates?.[0]?.content?.parts || [];
        const audioPart = parts.find((p: any) => p?.inlineData?.data);
        const rawBase64 = audioPart?.inlineData?.data;
        if (!rawBase64) {
          throw new Error(`Model ${model} tidak mengembalikan data audio.`);
        }

        const rawBytes = base64ToUint8Array(rawBase64);
        const wavBytes = ensureWavUint8Array(rawBytes);

        return {
          audioBase64: uint8ArrayToBase64(wavBytes),
          mimeType: 'audio/wav',
          modelUsed: model,
        };
      } catch (err: any) {
        if (params.signal?.aborted || err?.name === 'AbortError') {
          throw err;
        }
        lastErr = err;
        if (isSpeechMetadataUnsupportedError(err)) {
          keyQuotaAllModels = false;
          metadataFallbackModels.push(model);
          continue;
        }
        if (isQuotaError(err)) {
          continue;
        }
        keyQuotaAllModels = false;
        if (isInvalidKeyError(err)) {
          break;
        }
        continue;
      }
    }

    if (metadataFallbackModels.length > 0) {
      let fallbackAllQuota = true;
      for (const fallbackModel of metadataFallbackModels) {
        if (params.signal?.aborted) {
          const abortErr = new Error('Permintaan dibatalkan.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        try {
          const data = await postGeminiRest({
            model: fallbackModel,
            apiKey: key,
            timeoutMs: 60000,
            signal: params.signal,
            body: {
              contents: [
                {
                  role: 'user',
                  parts: [{ text: params.text }],
                },
              ],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: params.voiceName,
                    },
                  },
                },
              },
            },
          });

          const parts = data?.candidates?.[0]?.content?.parts || [];
          const audioPart = parts.find((p: any) => p?.inlineData?.data);
          const rawBase64 = audioPart?.inlineData?.data;
          if (!rawBase64) {
            throw new Error(`Model ${fallbackModel} tidak mengembalikan data audio.`);
          }

          const rawBytes = base64ToUint8Array(rawBase64);
          const wavBytes = ensureWavUint8Array(rawBytes);

          return {
            audioBase64: uint8ArrayToBase64(wavBytes),
            mimeType: 'audio/wav',
            modelUsed: fallbackModel,
          };
        } catch (fallbackErr: any) {
          if (params.signal?.aborted || fallbackErr?.name === 'AbortError') {
            throw fallbackErr;
          }
          lastErr = fallbackErr;
          if (isQuotaError(fallbackErr)) {
            continue;
          }
          fallbackAllQuota = false;
          if (isInvalidKeyError(fallbackErr)) {
            break;
          }
        }
      }
      if (fallbackAllQuota) {
        keyQuotaAllModels = true;
      }
    }

    if (keyQuotaAllModels) quotaCount++;
  }

  if (quotaCount >= orderedKeys.length) {
    const quotaErr: any = new Error(
      'TOKEN_QUOTA_EXHAUSTED: Token/kuota dari seluruh API Key Google Anda telah habis.'
    );
    quotaErr.isQuotaExhausted = true;
    quotaErr.status = 429;
    throw quotaErr;
  }

  throw lastErr || new Error('Gagal menghasilkan audio Voice Over.');
}

export async function directPreviewPresetVoice(params: {
  voiceId: PresetVoiceId;
  apiKey?: string;
  signal?: AbortSignal;
}): Promise<PreviewVoiceResponse> {
  const voiceOpt = getPresetVoiceById(params.voiceId);
  const styleInstruction = buildPresetPreviewStyleInstruction(voiceOpt);

  const result = await synthesizeSpeechDirect({
    text: voiceOpt.previewText,
    voiceName: voiceOpt.id,
    styleInstruction,
    models: TTS_DEFAULT_MODELS,
    apiKey: params.apiKey,
    signal: params.signal,
  });

  return {
    voiceId: voiceOpt.id,
    audioBase64: result.audioBase64,
    mimeType: result.mimeType,
    cached: false,
  };
}

export async function directGenerateVoiceOver(
  params: GenerateVoiceOverRequest & { apiKey?: string; signal?: AbortSignal }
): Promise<GenerateVoiceOverResponse> {
  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const exactScriptText = (params.text || '').trim();
  if (!exactScriptText) {
    const err: any = new Error('Teks Voice Over tidak boleh kosong.');
    err.status = 400;
    throw err;
  }

  const { selectedVoice, isPersonal, styleInstruction } = buildVoiceOverStyleInstruction({
    voiceMode: params.voiceMode,
    presetVoice: params.presetVoice,
    personalProfile: params.personalProfile,
    style: params.style,
    pace: params.pace,
    accent: params.accent,
  });

  const { text: speechText } = applyVoiceOverPronunciationRules(
    exactScriptText,
    params.pronunciationRules
  );

  const models = isPersonal ? TTS_PERSONAL_MODELS : TTS_DEFAULT_MODELS;
  const chunks = splitVoiceOverTextIntoChunks(speechText, VO_DEFAULT_CHUNK_MAX_CHARS);

  if (chunks.length <= 1) {
    const synthesized = await synthesizeSpeechDirect({
      text: speechText,
      voiceName: selectedVoice,
      styleInstruction,
      models,
      apiKey: params.apiKey,
      signal: params.signal,
    });

    return {
      audioBase64: synthesized.audioBase64,
      mimeType: synthesized.mimeType,
      voiceUsed: selectedVoice,
      modelUsed: synthesized.modelUsed,
      replicationMode: isPersonal ? 'audio_analysis_voice_design' : 'preset',
    };
  }

  // Paralel maks 2 chunk seperti jalur server; hasil disimpan per indeks
  // agar urutan gabungan tetap. Error pertama membatalkan chunk lain yang
  // sedang berjalan lewat AbortController gabungan, lalu error asli
  // (bukan AbortError saudara) yang dilempar.
  const audioBase64Chunks: string[] = new Array(chunks.length);
  const modelPerChunk: string[] = new Array(chunks.length).fill(models[0]);
  const gabungan = new AbortController();
  const teruskanAbort = () => gabungan.abort();
  if (params.signal?.aborted) {
    gabungan.abort();
  } else {
    params.signal?.addEventListener('abort', teruskanAbort, { once: true });
  }
  let nextIdx = 0;
  let chunkError: any = null;
  try {
    await Promise.all(
      Array.from({ length: Math.min(2, chunks.length) }, async () => {
        while (!chunkError) {
          const i = nextIdx++;
          if (i >= chunks.length) break;
          if (gabungan.signal.aborted) {
            if (!chunkError) {
              const abortErr = new Error('Permintaan dibatalkan.');
              abortErr.name = 'AbortError';
              chunkError = abortErr;
            }
            break;
          }
          const chunkStyle =
            i === 0
              ? styleInstruction
              : `${styleInstruction} Maintain consistent pitch, tempo, and vocal tone seamlessly continuing from the previous segment.`;
          try {
            const synthesized = await synthesizeSpeechDirect({
              text: chunks[i],
              voiceName: selectedVoice,
              styleInstruction: chunkStyle,
              models,
              apiKey: params.apiKey,
              signal: gabungan.signal,
            });
            audioBase64Chunks[i] = synthesized.audioBase64;
            modelPerChunk[i] = synthesized.modelUsed;
          } catch (err: any) {
            if (!chunkError) {
              chunkError = err;
              gabungan.abort();
            }
            break;
          }
        }
      })
    );
  } finally {
    params.signal?.removeEventListener('abort', teruskanAbort);
  }
  if (chunkError) throw chunkError;
  const modelUsed = modelPerChunk[chunks.length - 1];

  return {
    audioBase64: concatenateWavBase64Strings(audioBase64Chunks, 120),
    mimeType: 'audio/wav',
    voiceUsed: selectedVoice,
    modelUsed,
    replicationMode: isPersonal ? 'audio_analysis_voice_design' : 'preset',
  };
}
