/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI } from '@google/genai';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { resolveMediaBinary } from './clipcut/ffmpeg.ts';
import type {
  AnalyzeVoiceResponse,
  GenerateVoiceOverRequest,
  GenerateVoiceOverResponse,
  PresetVoiceId,
  PreviewVoiceResponse,
} from '../src/types/voiceOver.ts';
import { getPresetVoiceById } from '../src/utils/voiceOverConfig.ts';
import {
  VOICE_ANALYSIS_PROMPT,
  applyVoiceOverPronunciationRules,
  buildPersonalVoiceProfileFromRaw,
  buildVoiceOverStyleInstruction,
  buildPresetPreviewStyleInstruction,
} from '../src/utils/voiceOverPrompts.ts';
import {
  AUDIO_ANALYSIS_MODELS,
  TTS_DEFAULT_MODELS,
  TTS_PERSONAL_MODELS,
  cleanSingleKey,
  isGeminiInvalidKeyError,
  isGeminiQuotaError,
  isSpeechMetadataUnsupportedError,
  parseApiKeys,
  safeHeaderValue,
} from '../src/utils/apiKeys.ts';
import {
  VO_DEFAULT_CHUNK_MAX_CHARS,
  concatenateWavBase64Strings,
  splitVoiceOverTextIntoChunks,
} from '../src/utils/voiceOverLongText.ts';

const analysisClientsCache = new Map<string, GoogleGenAI>();
const ttsClientsCache = new Map<string, GoogleGenAI>();
const previewCache = new Map<PresetVoiceId, { audioBase64: string; mimeType: string }>();
let voKeyRotationIndex = 0;

function getAnalysisAiClient(apiKey: string): GoogleGenAI {
  const cleanKey = cleanSingleKey(apiKey);
  const safeVal = safeHeaderValue(cleanKey);
  const cached = analysisClientsCache.get(safeVal);
  if (cached) return cached;

  const client = safeVal.startsWith('ya29.')
    ? new GoogleGenAI({
        httpOptions: {
          headers: {
            Authorization: `Bearer ${safeVal}`,
            'User-Agent': 'aistudio-build',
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

  if (analysisClientsCache.size > 20) {
    const first = analysisClientsCache.keys().next().value;
    if (first) analysisClientsCache.delete(first);
  }
  analysisClientsCache.set(safeVal, client);
  return client;
}

function getTtsAiClient(apiKey: string): GoogleGenAI {
  const cleanKey = cleanSingleKey(apiKey);
  const safeVal = safeHeaderValue(cleanKey);
  const cached = ttsClientsCache.get(safeVal);
  if (cached) return cached;

  // speechMetadata and speechConfig require v1beta (SDK 3.0+ defaults to v1).
  const client = safeVal.startsWith('ya29.')
    ? new GoogleGenAI({
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            Authorization: `Bearer ${safeVal}`,
            'User-Agent': 'aistudio-build',
          },
        },
      })
    : new GoogleGenAI({
        apiKey: safeVal,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

  if (ttsClientsCache.size > 20) {
    const first = ttsClientsCache.keys().next().value;
    if (first) ttsClientsCache.delete(first);
  }
  ttsClientsCache.set(safeVal, client);
  return client;
}

function resolveOrderedApiKeys(customApiKey?: string): string[] {
  let rawKeys: string[] = [];
  if (typeof customApiKey === 'string' && customApiKey.trim()) {
    rawKeys = parseApiKeys(customApiKey);
  }
  if (rawKeys.length === 0 && typeof process !== 'undefined' && process.env?.GEMINI_API_KEY) {
    rawKeys = parseApiKeys(process.env.GEMINI_API_KEY);
  }
  if (rawKeys.length === 0) {
    const err: any = new Error(
      'API Key Google AI Studio belum diatur. Atur GEMINI_API_KEY atau masukkan API Key di menu akun.'
    );
    err.isMissingKey = true;
    err.status = 401;
    throw err;
  }

  const total = rawKeys.length;
  const start = (voKeyRotationIndex++) % total;
  const ordered: string[] = [];
  for (let i = 0; i < total; i++) {
    ordered.push(rawKeys[(start + i) % total]);
  }
  return ordered;
}

const isQuotaError = isGeminiQuotaError;
const isInvalidKeyError = isGeminiInvalidKeyError;

/**
 * Ensures returned audio buffer has a valid RIFF/WAVE header.
 * Gemini 3.8 unary TTS returns a complete WAV file, while raw PCM chunks omit the header.
 */
function ensureWavBuffer(rawBuffer: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  if (
    rawBuffer.length >= 12 &&
    rawBuffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    rawBuffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return rawBuffer;
  }

  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = rawBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, rawBuffer]);
}

/**
 * Menganalisis rekaman suara mikrofon pengguna menggunakan model multimodal Gemini
 * untuk mengekstrak warna suara, intonasi, aksen, ritme, dan Voice Design blueprint.
 */
export async function analyzePersonalVoiceRecording(params: {
  audioBase64: string;
  mimeType: string;
  profileName: string;
  durationSeconds: number;
  customApiKey?: string;
  signal?: AbortSignal;
}): Promise<AnalyzeVoiceResponse> {
  if (params.signal?.aborted) {
    const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const orderedKeys = resolveOrderedApiKeys(params.customApiKey);
  const candidateModels = AUDIO_ANALYSIS_MODELS;

  const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim();

  let lastErr: any;
  let quotaCount = 0;

  for (const key of orderedKeys) {
    if (params.signal?.aborted) {
      const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const client = getAnalysisAiClient(key);
    let keyQuotaAllModels = true;

    for (const model of candidateModels) {
      if (params.signal?.aborted) {
        const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      try {
        const response = await client.models.generateContent({
          model,
          contents: {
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
          config: {
            responseMimeType: 'application/json',
            ...(params.signal ? { abortSignal: params.signal } : {}),
          },
        });

        const profile = buildPersonalVoiceProfileFromRaw({
          rawJsonText: response.text || '{}',
          profileName: params.profileName,
          durationSeconds: params.durationSeconds,
        });

        return { profile };
      } catch (err: any) {
        if (params.signal?.aborted || err?.name === 'AbortError') {
          const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
          abortErr.name = 'AbortError';
          throw abortErr;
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

const TTS_ATTEMPT_TIMEOUT_MS = 45_000;

function createTimedSignal(parentSignal?: AbortSignal, timeoutMs = TTS_ATTEMPT_TIMEOUT_MS): {
  signal: AbortSignal;
  isTimedOut: () => boolean;
  cleanup: () => void;
} {
  const ctrl = new AbortController();
  let timedOut = false;
  const onParentAbort = () => ctrl.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      ctrl.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  return {
    signal: ctrl.signal,
    isTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    },
  };
}

async function synthesizeSpeechWithGemini(params: {
  text: string;
  voiceName: PresetVoiceId;
  styleInstruction: string;
  models: string[];
  customApiKey?: string;
  signal?: AbortSignal;
}): Promise<{ audioBase64: string; mimeType: string; modelUsed: string }> {
  if (params.signal?.aborted) {
    const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const orderedKeys = resolveOrderedApiKeys(params.customApiKey);
  let lastErr: any;
  let quotaCount = 0;

  for (const key of orderedKeys) {
    if (params.signal?.aborted) {
      const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const client = getTtsAiClient(key);
    let keyQuotaAllModels = true;

    const metadataFallbackModels: string[] = [];

    for (const model of params.models) {
      if (params.signal?.aborted) {
        const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const attempt = createTimedSignal(params.signal, TTS_ATTEMPT_TIMEOUT_MS);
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

        const response = await client.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [userPart],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: params.voiceName,
                },
              },
            },
            abortSignal: attempt.signal,
          },
        });

        const part = response?.candidates?.[0]?.content?.parts?.find(
          (p: any) => p?.inlineData?.data
        );
        const rawBase64 = part?.inlineData?.data;
        if (!rawBase64) {
          throw new Error(`Model ${model} tidak mengembalikan data audio.`);
        }

        const rawBuf = Buffer.from(rawBase64, 'base64');
        const wavBuf = ensureWavBuffer(rawBuf);

        return {
          audioBase64: wavBuf.toString('base64'),
          mimeType: 'audio/wav',
          modelUsed: model,
        };
      } catch (err: any) {
        if (params.signal?.aborted) {
          const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        if (attempt.isTimedOut()) {
          lastErr = new Error(`Timeout model TTS (${model}) melebihi ${Math.round(TTS_ATTEMPT_TIMEOUT_MS / 1000)} detik.`);
          keyQuotaAllModels = false;
          continue;
        }
        if (err?.name === 'AbortError') {
          const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
          abortErr.name = 'AbortError';
          throw abortErr;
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
      } finally {
        attempt.cleanup();
      }
    }

    // Only strip speechMetadata if none of the candidate models accepted speechMetadata on this key
    if (metadataFallbackModels.length > 0) {
      let fallbackAllQuota = true;
      for (const fallbackModel of metadataFallbackModels) {
        if (params.signal?.aborted) {
          const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        const fallbackAttempt = createTimedSignal(params.signal, TTS_ATTEMPT_TIMEOUT_MS);
        try {
          const response = await client.models.generateContent({
            model: fallbackModel,
            contents: [
              {
                role: 'user',
                parts: [{ text: params.text }],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: params.voiceName,
                  },
                },
              },
              abortSignal: fallbackAttempt.signal,
            },
          });

          const part = response?.candidates?.[0]?.content?.parts?.find(
            (p: any) => p?.inlineData?.data
          );
          const rawBase64 = part?.inlineData?.data;
          if (!rawBase64) {
            throw new Error(`Model ${fallbackModel} tidak mengembalikan data audio.`);
          }

          const rawBuf = Buffer.from(rawBase64, 'base64');
          const wavBuf = ensureWavBuffer(rawBuf);

          return {
            audioBase64: wavBuf.toString('base64'),
            mimeType: 'audio/wav',
            modelUsed: fallbackModel,
          };
        } catch (fallbackErr: any) {
          if (params.signal?.aborted) {
            const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
            abortErr.name = 'AbortError';
            throw abortErr;
          }
          if (fallbackAttempt.isTimedOut()) {
            lastErr = new Error(`Timeout model TTS (${fallbackModel}) melebihi ${Math.round(TTS_ATTEMPT_TIMEOUT_MS / 1000)} detik.`);
            fallbackAllQuota = false;
            continue;
          }
          if (fallbackErr?.name === 'AbortError') {
            const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
            abortErr.name = 'AbortError';
            throw abortErr;
          }
          lastErr = fallbackErr;
          if (isQuotaError(fallbackErr)) {
            continue;
          }
          fallbackAllQuota = false;
          if (isInvalidKeyError(fallbackErr)) {
            break;
          }
        } finally {
          fallbackAttempt.cleanup();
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

/**
 * Menghasilkan contoh suara singkat untuk salah satu dari 8 suara bawaan resmi Gemini TTS.
 * Hasilnya di-cache di memori server untuk menghemat kuota API.
 */
export async function previewPresetVoice(params: {
  voiceId: PresetVoiceId;
  customApiKey?: string;
  signal?: AbortSignal;
}): Promise<PreviewVoiceResponse> {
  const voiceOpt = getPresetVoiceById(params.voiceId);
  const cached = previewCache.get(voiceOpt.id);
  if (cached) {
    return {
      voiceId: voiceOpt.id,
      audioBase64: cached.audioBase64,
      mimeType: cached.mimeType,
      cached: true,
    };
  }

  const styleInstruction = buildPresetPreviewStyleInstruction(voiceOpt);

  const result = await synthesizeSpeechWithGemini({
    text: voiceOpt.previewText,
    voiceName: voiceOpt.id,
    styleInstruction,
    models: TTS_DEFAULT_MODELS,
    customApiKey: params.customApiKey,
    signal: params.signal,
  });

  if (previewCache.size >= 16) {
    const oldest = previewCache.keys().next().value;
    if (oldest) previewCache.delete(oldest);
  }
  previewCache.set(voiceOpt.id, {
    audioBase64: result.audioBase64,
    mimeType: result.mimeType,
  });

  return {
    voiceId: voiceOpt.id,
    audioBase64: result.audioBase64,
    mimeType: result.mimeType,
    cached: false,
  };
}

/**
 * Menghasilkan audio Voice Over lengkap dari teks skrip dengan mempertahankan
 * isi dan makna skrip secara utuh sambil menerapkan suara, style, pace, dan aksen.
 */
export async function generateVoiceOverAudio(
  params: GenerateVoiceOverRequest & { customApiKey?: string; signal?: AbortSignal }
): Promise<GenerateVoiceOverResponse> {
  if (params.signal?.aborted) {
    const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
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
    const synthesized = await synthesizeSpeechWithGemini({
      text: speechText,
      voiceName: selectedVoice,
      styleInstruction,
      models,
      customApiKey: params.customApiKey,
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

  const chunkAudios: string[] = new Array(chunks.length);
  let lastModelUsed = models[0];
  let nextIdx = 0;
  const workerCount = Math.min(2, chunks.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const i = nextIdx++;
        if (i >= chunks.length) break;
        if (params.signal?.aborted) {
          const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        const chunkStyle = `${styleInstruction} (Bagian ${i + 1} dari ${chunks.length}: pertahankan tempo, nada, dan karakter suara konsisten secara berkesinambungan.)`;
        const partResult = await synthesizeSpeechWithGemini({
          text: chunks[i],
          voiceName: selectedVoice,
          styleInstruction: chunkStyle,
          models,
          customApiKey: params.customApiKey,
          signal: params.signal,
        });
        chunkAudios[i] = partResult.audioBase64;
        lastModelUsed = partResult.modelUsed;
      }
    })
  );

  const mergedBase64 = concatenateWavBase64Strings(chunkAudios, 120);

  return {
    audioBase64: mergedBase64,
    mimeType: 'audio/wav',
    voiceUsed: selectedVoice,
    modelUsed: lastModelUsed,
    replicationMode: isPersonal ? 'audio_analysis_voice_design' : 'preset',
  };
}

const execFileAsync = promisify(execFile);

export function detectAudioExtension(buf: Buffer): string {
  if (buf.length >= 12) {
    const riff = buf.subarray(0, 4).toString('ascii');
    const wave = buf.subarray(8, 12).toString('ascii');
    if (riff === 'RIFF' && wave === 'WAVE') return 'wav';
    if (riff === 'OggS') return 'ogg';
    if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'm4a';
  }
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return 'webm';
  }
  if (
    buf.length >= 3 &&
    (buf.subarray(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0))
  ) {
    return 'mp3';
  }
  return 'wav';
}

function parseWavDurationSeconds(buf: Buffer, totalFileSize?: number): number | null {
  if (
    buf.length < 44 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    return null;
  }

  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;
  const effectiveLen = typeof totalFileSize === 'number' && totalFileSize > buf.length ? totalFileSize : buf.length;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ' && offset + 20 <= buf.length) {
      byteRate = buf.readUInt32LE(offset + 16);
    } else if (chunkId === 'data') {
      const available = Math.max(0, effectiveLen - (offset + 8));
      dataSize = chunkSize > 0 && chunkSize <= available ? chunkSize : available;
      break;
    }
    const nextOffset = offset + 8 + chunkSize + (chunkSize % 2);
    if (nextOffset <= offset) break;
    offset = nextOffset;
  }

  if (byteRate > 0 && dataSize > 0) {
    return dataSize / byteRate;
  }
  return null;
}

async function probeAudioDurationSeconds(audioPath: string, headerBuf: Buffer, totalFileSize?: number): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      resolveMediaBinary('ffprobe'),
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration:stream=duration',
        '-of',
        'json',
        audioPath,
      ],
      { timeout: 10000, maxBuffer: 1024 * 1024 }
    );
    const parsed = JSON.parse(stdout || '{}');
    const candidates: number[] = [];
    const fmtDur = Number(parsed?.format?.duration);
    if (Number.isFinite(fmtDur) && fmtDur > 0) candidates.push(fmtDur);
    if (Array.isArray(parsed?.streams)) {
      for (const st of parsed.streams) {
        const d = Number(st?.duration);
        if (Number.isFinite(d) && d > 0) candidates.push(d);
      }
    }
    if (candidates.length > 0) {
      return Math.max(...candidates);
    }
  } catch {
    // Fallback to WAV header duration below
  }
  return parseWavDurationSeconds(headerBuf, totalFileSize);
}

/**
 * Merender file video MP4 (H.264 + AAC) langsung dari file frame PNG & audio di disk.
 */
export async function renderConceptVideoMp4FromFiles(params: {
  imagePath: string;
  audioPath: string;
  outputPath?: string;
}): Promise<Buffer> {
  const ownTmpOutput = !params.outputPath;
  const outputPath = params.outputPath || `${params.audioPath}.out.mp4`;

  try {
    const stat = await fs.stat(params.audioPath);
    const fh = await fs.open(params.audioPath, 'r');
    const headerLen = Math.min(4096, stat.size);
    const headerBuf = Buffer.alloc(headerLen);
    try {
      if (headerLen > 0) {
        await fh.read(headerBuf, 0, headerLen, 0);
      }
    } finally {
      await fh.close();
    }

    const audioDuration = await probeAudioDurationSeconds(params.audioPath, headerBuf, stat.size);
    const exactDurationArg =
      audioDuration && audioDuration > 0 ? audioDuration.toFixed(3) : null;
    const ffmpegTimeoutMs = Math.min(
      360000,
      Math.max(120000, Math.round((audioDuration || 60) * 1500) + 60000)
    );

    const ffmpegArgs = [
      '-v',
      'error',
      '-nostats',
      '-y',
      '-loop',
      '1',
      '-framerate',
      '30',
      '-i',
      params.imagePath,
      '-i',
      params.audioPath,
      ...(exactDurationArg ? ['-t', exactDurationArg] : ['-shortest']),
      '-c:v',
      'libx264',
      '-profile:v',
      'main',
      '-level',
      '4.0',
      '-bf',
      '0',
      '-tune',
      'stillimage',
      '-preset',
      'ultrafast',
      '-crf',
      '20',
      '-r',
      '30',
      '-g',
      '30',
      '-fps_mode',
      'cfr',
      '-pix_fmt',
      'yuv420p',
      '-vf',
      'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
      '-af',
      'aresample=async=1:first_pts=0,apad',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      outputPath,
    ];

    await execFileAsync(resolveMediaBinary('ffmpeg'), ffmpegArgs, {
      timeout: ffmpegTimeoutMs,
      maxBuffer: 8 * 1024 * 1024,
    });

    const mp4Buffer = await fs.readFile(outputPath);
    if (!mp4Buffer || mp4Buffer.length < 1000) {
      throw new Error('Gagal menghasilkan berkas video MP4.');
    }
    return mp4Buffer;
  } finally {
    if (ownTmpOutput) {
      await fs.rm(outputPath, { force: true }).catch(() => {});
    }
  }
}

/**
 * Menggabungkan gambar frame 9:16 PNG (berisi nomor & penjelasan konsep video) + audio VO
 * menjadi file video MP4 (H.264 + AAC) berdurasi utuh tanpa terpotong di bagian akhir.
 */
export async function renderConceptVideoMp4(params: {
  imageBase64: string;
  audioBase64: string;
}): Promise<Buffer> {
  const cleanImage = (params.imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  const cleanAudio = (params.audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();

  if (!cleanImage || !cleanAudio) {
    const err: any = new Error('Data gambar frame dan audio wajib tersedia untuk membuat video.');
    err.status = 400;
    throw err;
  }

  const imageBuffer = Buffer.from(cleanImage, 'base64');
  const audioBuffer = Buffer.from(cleanAudio, 'base64');
  const audioExt = detectAudioExtension(audioBuffer);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vo-video-'));
  const imagePath = path.join(tmpDir, 'frame.png');
  const audioPath = path.join(tmpDir, `audio.${audioExt}`);
  const outputPath = path.join(tmpDir, 'output.mp4');

  try {
    await Promise.all([
      fs.writeFile(imagePath, imageBuffer),
      fs.writeFile(audioPath, audioBuffer),
    ]);

    return await renderConceptVideoMp4FromFiles({
      imagePath,
      audioPath,
      outputPath,
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Mengonversi file audio (WAV/PCM/dll) di disk menjadi MP3 berkualitas tinggi
 * menggunakan libmp3lame (192 kbps CBR, 44.1 kHz) agar unduhan cepat & suara tetap jernih.
 */
export async function convertAudioFileToMp3(params: {
  audioPath: string;
  outputPath?: string;
}): Promise<Buffer> {
  const ownTmpOutput = !params.outputPath;
  const outputPath = params.outputPath || `${params.audioPath}.out.mp3`;

  try {
    const stat = await fs.stat(params.audioPath);
    const fh = await fs.open(params.audioPath, 'r');
    const headerLen = Math.min(4096, stat.size);
    const headerBuf = Buffer.alloc(headerLen);
    try {
      if (headerLen > 0) {
        await fh.read(headerBuf, 0, headerLen, 0);
      }
    } finally {
      await fh.close();
    }

    const audioDuration = await probeAudioDurationSeconds(params.audioPath, headerBuf, stat.size);
    const ffmpegTimeoutMs = Math.min(
      180000,
      Math.max(45000, Math.round((audioDuration || 60) * 500) + 30000)
    );

    const ffmpegArgs = [
      '-v',
      'error',
      '-nostats',
      '-y',
      '-i',
      params.audioPath,
      '-vn',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '192k',
      '-ar',
      '44100',
      '-write_xing',
      '1',
      '-id3v2_version',
      '3',
      outputPath,
    ];

    await execFileAsync(resolveMediaBinary('ffmpeg'), ffmpegArgs, {
      timeout: ffmpegTimeoutMs,
      maxBuffer: 8 * 1024 * 1024,
    });

    const mp3Buffer = await fs.readFile(outputPath);
    if (!mp3Buffer || mp3Buffer.length < 256) {
      throw new Error('Gagal menghasilkan berkas audio MP3.');
    }
    return mp3Buffer;
  } finally {
    if (ownTmpOutput) {
      await fs.rm(outputPath, { force: true }).catch(() => {});
    }
  }
}

/**
 * Mengonversi Buffer audio (WAV/OGG/M4A/WEBM) menjadi MP3 berkualitas tinggi (192 kbps).
 */
export async function convertAudioBufferToMp3(audioBuffer: Buffer): Promise<Buffer> {
  if (!audioBuffer || audioBuffer.length < 32) {
    const err: any = new Error('Data audio Voice Over wajib tersedia untuk dikonversi ke MP3.');
    err.status = 400;
    throw err;
  }

  const audioExt = detectAudioExtension(audioBuffer);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vo-mp3-'));
  const audioPath = path.join(tmpDir, `audio.${audioExt}`);
  const outputPath = path.join(tmpDir, 'output.mp3');

  try {
    await fs.writeFile(audioPath, audioBuffer);
    return await convertAudioFileToMp3({
      audioPath,
      outputPath,
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

