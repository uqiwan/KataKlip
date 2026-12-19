/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AUDIO_ANALYSIS_MODELS,
  cleanSingleKey,
  parseApiKeys,
} from '../utils/apiKeys';
import { callGeminiDirectPreferStream } from './directGeminiService';
import { cleanJsonString, parseJsonObjectSafe } from '../utils/scriptHelpers';
import {
  CREATOR_BRIEF_SYSTEM_PROMPT,
  buildCreatorBriefUserPrompt,
  parseCreatorBriefFromRaw,
} from '../utils/creatorBriefHelpers';
import {
  CREATOR_ENGINE_MODELS,
  runCreatorScriptEnginePipeline,
  runCreatorScriptRefinePipeline,
  type CreatorAiExecRequest,
  type CreatorAiExecutor,
} from '../utils/creatorScriptEngine';
import type {
  CreatorBrief,
  CreatorInputSource,
  CreatorScriptSettings,
  CreatorScriptVersion,
  CreatorVideoGoal,
} from '../types/creator';

export function resolveDirectCreatorApiKeys(explicitApiKey?: string): string[] {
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

async function callCreatorGeminiDirect(params: {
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
}): Promise<string> {
  const text = await callGeminiDirectPreferStream({
    contents: params.contents,
    systemInstruction: params.systemInstruction,
    preferredModel: params.preferredModel,
    baseModels: params.baseModels || CREATOR_ENGINE_MODELS,
    responseMimeType: params.responseMimeType || 'application/json',
    temperature: params.temperature,
    maxOutputTokens: params.maxOutputTokens || 8192,
    thinkingLevel: params.thinkingLevel,
    apiKey: params.apiKey,
    timeoutMs: params.timeoutMs || 85000,
    firstChunkTimeoutMs: params.firstChunkTimeoutMs,
    idleChunkTimeoutMs: params.idleChunkTimeoutMs,
    signal: params.signal,
  });
  return text.trim();
}

function createDirectCreatorExecutor(apiKey?: string): CreatorAiExecutor {
  return async (req: CreatorAiExecRequest) => {
    const effectiveTimeout = Math.min(req.timeoutMs || 85000, 95000);
    return await callCreatorGeminiDirect({
      contents: req.prompt,
      systemInstruction: req.systemInstruction,
      preferredModel: req.preferredModel || CREATOR_ENGINE_MODELS[0],
      baseModels: CREATOR_ENGINE_MODELS,
      responseMimeType: req.responseMimeType || 'application/json',
      temperature: typeof req.temperature === 'number' ? req.temperature : 0.7,
      maxOutputTokens: req.maxOutputTokens || 8192,
      thinkingLevel: req.thinkingLevel || 'LOW',
      timeoutMs: effectiveTimeout,
      firstChunkTimeoutMs: 40000,
      idleChunkTimeoutMs: 30000,
      signal: req.signal,
      apiKey,
    });
  };
}

export async function directTranscribeCreatorAudio(params: {
  audioBase64: string;
  mimeType: string;
  fileName: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{ transcript: string; languageNote?: string }> {
  const mimeType = params.mimeType || 'audio/mp3';
  const prompt = `Transkripsikan seluruh isi rekaman audio "${params.fileName}" secara akurat dalam bahasa aslinya (umumnya Bahasa Indonesia/Inggris).
Ketentuan wajib:
- Tulis kata demi kata apa yang benar-benar terdengar di audio.
- JANGAN mengarang, meringkas, atau menambahkan kalimat yang tidak diucapkan.
- Jika audio kosong, hanya berisi noise, atau ucapan tidak dapat dikenali sama sekali, kembalikan {"readable": false, "reason": "Audio tidak berisi ucapan yang jelas atau tidak dapat dikenali."}.
Kembalikan JSON valid:
{"readable": true, "transcript": "...", "languageNote": "..."}`;

  const raw = await callCreatorGeminiDirect({
    preferredModel: params.preferredModel || AUDIO_ANALYSIS_MODELS[0],
    baseModels: AUDIO_ANALYSIS_MODELS,
    contents: [
      {
        inlineData: {
          mimeType,
          data: params.audioBase64,
        },
      },
      { text: prompt },
    ],
    responseMimeType: 'application/json',
    apiKey: params.apiKey,
    timeoutMs: 45000,
    signal: params.signal,
  });

  const parsed = parseJsonObjectSafe(cleanJsonString(raw));
  if (parsed && parsed.readable === false) {
    throw new Error(
      parsed.reason || 'Audio tidak dapat ditranskripsikan karena tidak ada ucapan yang terbaca.'
    );
  }
  const transcript = String(parsed?.transcript || raw).trim();
  if (!transcript || transcript.length < 3) {
    throw new Error('Hasil transkripsi audio kosong. Pastikan audio memiliki suara bicara yang jelas.');
  }
  return {
    transcript,
    languageNote: parsed?.languageNote ? String(parsed.languageNote) : undefined,
  };
}

export async function directAnalyzeCreatorImage(params: {
  base64Data: string;
  mimeType: string;
  fileName: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{
  extractedContent: string;
  mainObjects: string[];
  contextSummary: string;
  visibleText: string;
  contentIdeas: string[];
}> {
  const prompt = `Analisis gambar "${params.fileName}" sebagai bahan riset konten kreator.
Ekstrak HANYA informasi yang benar-benar terlihat pada gambar (JANGAN mengarang hal yang tidak tampak).
Kembalikan JSON valid:
{
  "mainObjects": ["daftar objek utama yang terlihat"],
  "contextSummary": "situasi, suasana, atau konteks visual yang tampak",
  "visibleText": "seluruh teks yang terbaca di gambar (OCR), atau 'Tidak ada teks terlihat'",
  "relevantVisualInfo": "detail visual penting (warna, ekspresi, data infografis, komposisi)",
  "contentIdeas": ["2-3 ide sudut pandang konten yang bisa dikembangkan dari gambar ini"]
}`;

  const raw = await callCreatorGeminiDirect({
    preferredModel: params.preferredModel,
    contents: [
      {
        inlineData: {
          mimeType: params.mimeType || 'image/jpeg',
          data: params.base64Data,
        },
      },
      { text: prompt },
    ],
    responseMimeType: 'application/json',
    apiKey: params.apiKey,
    timeoutMs: 45000,
    signal: params.signal,
  });

  const parsed = parseJsonObjectSafe(cleanJsonString(raw));
  if (!parsed || Object.keys(parsed).length === 0) {
    if (!raw) throw new Error('Gambar gagal dianalisis oleh AI.');
    return {
      extractedContent: raw,
      mainObjects: [],
      contextSummary: raw,
      visibleText: '',
      contentIdeas: [],
    };
  }

  const mainObjects = Array.isArray(parsed.mainObjects) ? parsed.mainObjects.map(String) : [];
  const contextSummary = String(parsed.contextSummary || '').trim();
  const visibleText = String(parsed.visibleText || '').trim();
  const relevantVisualInfo = String(parsed.relevantVisualInfo || '').trim();
  const contentIdeas = Array.isArray(parsed.contentIdeas) ? parsed.contentIdeas.map(String) : [];

  const formatted = [
    mainObjects.length ? `Objek Utama: ${mainObjects.join(', ')}` : '',
    contextSummary ? `Situasi & Konteks: ${contextSummary}` : '',
    visibleText && visibleText !== 'Tidak ada teks terlihat' ? `Teks Terlihat (OCR): ${visibleText}` : '',
    relevantVisualInfo ? `Informasi Visual Relevan: ${relevantVisualInfo}` : '',
    contentIdeas.length ? `Ide Pengembangan Konten:\n- ${contentIdeas.join('\n- ')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    extractedContent: formatted || contextSummary || 'Analisis gambar selesai.',
    mainObjects,
    contextSummary,
    visibleText,
    contentIdeas,
  };
}

export async function directAnalyzeCreatorVideo(params: {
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
}): Promise<{
  extractedContent: string;
  transcript: string;
  visualSummary: string;
  analyzedVisual: boolean;
  analyzedAudio: boolean;
  limitations?: string;
}> {
  const hasFrames = Array.isArray(params.frames) && params.frames.length > 0;
  const hasInlineVideo = Boolean(params.videoBase64 && params.videoMimeType);
  if (!hasFrames && !hasInlineVideo) {
    throw new Error('Tidak ada frame visual maupun data video yang dapat dianalisis.');
  }

  const parts: any[] = [];
  if (hasInlineVideo) {
    parts.push({
      inlineData: {
        mimeType: params.videoMimeType!,
        data: params.videoBase64!,
      },
    });
  } else if (hasFrames) {
    for (const frame of params.frames!.slice(0, 6)) {
      parts.push({
        inlineData: {
          mimeType: frame.mimeType || 'image/jpeg',
          data: frame.base64Data,
        },
      });
    }
  }

  const prompt = `Analisis bahan video "${params.fileName}" (Durasi: ${
    params.durationSeconds ? `${Math.round(params.durationSeconds)} detik` : 'tidak diketahui'
  }${params.dimensions ? `, Resolusi: ${params.dimensions}` : ''}).
Tujuan pengguna terhadap video ini: "${params.videoGoal}".
${
  hasInlineVideo
    ? 'Anda menerima file video utuh. Jika ada ucapan/audio, transkripsikan secara jujur; jika tidak ada suara bicara, nyatakan video tidak memiliki narasi lisan.'
    : `Anda menerima ${params.frames!.length} potongan frame visual dari beberapa detik video (TANPA trek audio). JANGAN mengarang ucapan atau dialog yang tidak terdengar.`
}

Kembalikan JSON valid:
{
  "analyzedVisual": true/false,
  "analyzedAudio": true/false,
  "visualSummary": "deskripsi adegan visual yang benar-benar tampak beserta urutan waktunya",
  "transcript": "transkrip ucapan jika ada audio bicara yang jelas, atau string kosong jika tanpa audio/diam",
  "sceneSuggestions": ["ide narasi/voice over per adegan sesuai tujuan video"],
  "limitations": "catatan keterbatasan analisis secara jujur"
}`;

  parts.push({ text: prompt });

  const raw = await callCreatorGeminiDirect({
    preferredModel: params.preferredModel,
    contents: parts,
    responseMimeType: 'application/json',
    apiKey: params.apiKey,
    timeoutMs: 55000,
    signal: params.signal,
  });

  const parsed = parseJsonObjectSafe(cleanJsonString(raw));
  if (!parsed || Object.keys(parsed).length === 0) {
    if (!raw) throw new Error('Video gagal diproses oleh AI.');
    return {
      extractedContent: raw,
      transcript: '',
      visualSummary: raw,
      analyzedVisual: true,
      analyzedAudio: hasInlineVideo,
      limitations: hasInlineVideo
        ? undefined
        : 'Analisis visual diambil dari beberapa frame kunci video (tanpa trek audio).',
    };
  }

  const analyzedVisual = Boolean(parsed.analyzedVisual ?? true);
  const analyzedAudio = hasInlineVideo ? Boolean(parsed.analyzedAudio) : false;
  const visualSummary = String(parsed.visualSummary || '').trim();
  const transcript = analyzedAudio ? String(parsed.transcript || '').trim() : '';
  const sceneSuggestions = Array.isArray(parsed.sceneSuggestions)
    ? parsed.sceneSuggestions.map(String)
    : [];
  const limitations =
    String(parsed.limitations || '').trim() ||
    (!hasInlineVideo
      ? `Analisis didasarkan pada ${params.frames?.length || 0} frame sampel visual video (trek audio tidak dikirim ke model).`
      : !analyzedAudio
      ? 'Video dianalisis secara visual; tidak terdeteksi ucapan/narasi lisan yang jelas pada audio.'
      : undefined);

  const blocks = [
    `Tujuan Video: ${params.videoGoal}`,
    visualSummary ? `Ringkasan Visual & Adegan:\n${visualSummary}` : '',
    transcript ? `Transkrip Audio Video:\n${transcript}` : '',
    sceneSuggestions.length ? `Saran Arah Narasi:\n- ${sceneSuggestions.join('\n- ')}` : '',
  ].filter(Boolean);

  return {
    extractedContent: blocks.join('\n\n'),
    transcript,
    visualSummary,
    analyzedVisual,
    analyzedAudio,
    limitations,
  };
}

export async function directGenerateCreatorBrief(params: {
  sources: CreatorInputSource[];
  combinedContext: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{ brief: CreatorBrief }> {
  const userPrompt = buildCreatorBriefUserPrompt({
    sources: params.sources,
    combinedContext: params.combinedContext,
  });

  const raw = await callCreatorGeminiDirect({
    preferredModel: params.preferredModel || CREATOR_ENGINE_MODELS[0],
    baseModels: CREATOR_ENGINE_MODELS,
    systemInstruction: CREATOR_BRIEF_SYSTEM_PROMPT,
    contents: userPrompt,
    responseMimeType: 'application/json',
    temperature: 0.4,
    thinkingLevel: 'LOW',
    apiKey: params.apiKey,
    timeoutMs: 45000,
    firstChunkTimeoutMs: 30000,
    idleChunkTimeoutMs: 25000,
    signal: params.signal,
  });

  return { brief: parseCreatorBriefFromRaw(raw, params.sources) };
}

export async function directGenerateCreatorScript(params: {
  brief: CreatorBrief;
  settings: CreatorScriptSettings;
  combinedContext: string;
  versionNumber: number;
  variationNote?: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{ scriptVersion: CreatorScriptVersion }> {
  const executor = createDirectCreatorExecutor(params.apiKey);
  const scriptVersion = await runCreatorScriptEnginePipeline(executor, {
    brief: params.brief,
    settings: params.settings,
    combinedContext: params.combinedContext,
    versionNumber: params.versionNumber,
    regenerateNote: params.variationNote,
    preferredModel: params.preferredModel,
    signal: params.signal,
  });
  return { scriptVersion };
}

export async function directRefineCreatorScript(params: {
  version: CreatorScriptVersion;
  brief: CreatorBrief;
  settings: CreatorScriptSettings;
  instruction: string;
  apiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<{ scriptVersion: CreatorScriptVersion }> {
  const executor = createDirectCreatorExecutor(params.apiKey);
  const scriptVersion = await runCreatorScriptRefinePipeline(executor, {
    version: params.version,
    brief: params.brief,
    settings: params.settings,
    instruction: params.instruction,
    preferredModel: params.preferredModel,
    signal: params.signal,
  });
  return { scriptVersion };
}
