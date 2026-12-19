/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThinkingLevel } from '@google/genai';
import { callGeminiTextPreferStream } from './gemini.ts';
import { AUDIO_ANALYSIS_MODELS } from '../src/utils/apiKeys.ts';
import { cleanJsonString, parseJsonObjectSafe } from '../src/utils/scriptHelpers.ts';
import {
  CREATOR_BRIEF_SYSTEM_PROMPT,
  buildCreatorBriefUserPrompt,
  parseCreatorBriefFromRaw,
} from '../src/utils/creatorBriefHelpers.ts';
import {
  CREATOR_ENGINE_MODELS,
  runCreatorScriptEnginePipeline,
  runCreatorScriptRefinePipeline,
  type CreatorAiExecutor,
} from '../src/utils/creatorScriptEngine.ts';
import type {
  CreatorBrief,
  CreatorInputSource,
  CreatorScriptSettings,
  CreatorScriptVersion,
  CreatorVideoGoal,
} from '../src/types/creator.ts';

export { CREATOR_BRIEF_SYSTEM_PROMPT };

function createServerCreatorAiExecutor(
  customApiKey?: string,
  baseSignal?: AbortSignal
): CreatorAiExecutor {
  return async (req) => {
    const selectedModel =
      req.preferredModel && req.preferredModel.trim()
        ? req.preferredModel.trim()
        : CREATOR_ENGINE_MODELS[0];

    const config: Record<string, any> = {
      systemInstruction: req.systemInstruction,
      responseMimeType: req.responseMimeType || 'application/json',
      maxOutputTokens: req.maxOutputTokens || 8192,
      temperature: typeof req.temperature === 'number' ? req.temperature : 0.7,
    };

    if (req.thinkingLevel === 'MEDIUM') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.MEDIUM };
    } else if (req.thinkingLevel === 'LOW') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }

    const timeoutMs = Math.min(req.timeoutMs || 85000, 95000);
    const response = await callGeminiTextPreferStream(
      {
        model: selectedModel,
        contents: req.prompt,
        config,
      },
      customApiKey,
      timeoutMs,
      CREATOR_ENGINE_MODELS,
      {
        firstChunkTimeoutMs: 40000,
        idleChunkTimeoutMs: 30000,
      },
      req.signal || baseSignal
    );

    return String(response?.text || '').trim();
  };
}

export async function transcribeCreatorAudio(params: {
  audioBase64: string;
  mimeType: string;
  fileName: string;
  customApiKey?: string;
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

  const response = await callGeminiTextPreferStream(
    {
      model: params.preferredModel || AUDIO_ANALYSIS_MODELS[0],
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: params.audioBase64,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
      },
    },
    params.customApiKey,
    35000,
    AUDIO_ANALYSIS_MODELS,
    undefined,
    params.signal
  );

  const raw = (response.text || '').trim();
  const parsed = parseJsonObjectSafe(cleanJsonString(raw));
  if (parsed && parsed.readable === false) {
    throw new Error(parsed.reason || 'Audio tidak dapat ditranskripsikan karena tidak ada ucapan yang terbaca.');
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

export async function analyzeCreatorImage(params: {
  base64Data: string;
  mimeType: string;
  fileName: string;
  customApiKey?: string;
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

  const response = await callGeminiTextPreferStream(
    {
      model: params.preferredModel,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType || 'image/jpeg',
              data: params.base64Data,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
      },
    },
    params.customApiKey,
    35000,
    undefined,
    undefined,
    params.signal
  );

  const parsed = parseJsonObjectSafe(cleanJsonString(response.text || ''));
  if (!parsed || Object.keys(parsed).length === 0) {
    const fallbackText = (response.text || '').trim();
    if (!fallbackText) {
      throw new Error('Gambar gagal dianalisis oleh AI.');
    }
    return {
      extractedContent: fallbackText,
      mainObjects: [],
      contextSummary: fallbackText,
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

export async function analyzeCreatorVideo(params: {
  fileName: string;
  durationSeconds?: number;
  dimensions?: string;
  videoGoal: CreatorVideoGoal;
  frames?: Array<{ timestampSec: number; base64Data: string; mimeType: string }>;
  videoBase64?: string;
  videoMimeType?: string;
  customApiKey?: string;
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
  "limitations": "catatan keterbatasan analisis secara jujur (misal: hanya menganalisis 6 frame sampel tanpa audio)"
}`;

  parts.push({ text: prompt });

  const response = await callGeminiTextPreferStream(
    {
      model: params.preferredModel,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
      },
    },
    params.customApiKey,
    45000,
    undefined,
    undefined,
    params.signal
  );

  const parsed = parseJsonObjectSafe(cleanJsonString(response.text || ''));
  if (!parsed || Object.keys(parsed).length === 0) {
    const rawText = (response.text || '').trim();
    if (!rawText) throw new Error('Video gagal diproses oleh AI.');
    return {
      extractedContent: rawText,
      transcript: '',
      visualSummary: rawText,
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

export async function generateCreatorBrief(params: {
  sources: CreatorInputSource[];
  combinedContext: string;
  customApiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<CreatorBrief> {
  const userPrompt = buildCreatorBriefUserPrompt({
    sources: params.sources,
    combinedContext: params.combinedContext,
  });

  const response = await callGeminiTextPreferStream(
    {
      model: params.preferredModel || CREATOR_ENGINE_MODELS[0],
      contents: userPrompt,
      config: {
        systemInstruction: CREATOR_BRIEF_SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        temperature: 0.4,
      },
    },
    params.customApiKey,
    45000,
    CREATOR_ENGINE_MODELS,
    {
      firstChunkTimeoutMs: 30000,
      idleChunkTimeoutMs: 25000,
    },
    params.signal
  );

  return parseCreatorBriefFromRaw(response.text || '', params.sources);
}

/**
 * Runs Mesin B — Creator Script Engine (completely separate from Affiliate Engine).
 * Always produces ONE cohesive final CreatorScriptVersion tailored to target duration & WPM.
 */
export async function generateCreatorScript(params: {
  brief: CreatorBrief;
  settings: CreatorScriptSettings;
  combinedContext: string;
  versionNumber: number;
  variationNote?: string;
  customApiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<CreatorScriptVersion> {
  const executor = createServerCreatorAiExecutor(params.customApiKey, params.signal);
  return await runCreatorScriptEnginePipeline(executor, {
    brief: params.brief,
    settings: params.settings,
    combinedContext: params.combinedContext,
    versionNumber: params.versionNumber,
    regenerateNote: params.variationNote,
    preferredModel: params.preferredModel,
    signal: params.signal,
  });
}

export async function refineCreatorScript(params: {
  version: CreatorScriptVersion;
  brief: CreatorBrief;
  settings: CreatorScriptSettings;
  instruction: string;
  customApiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<CreatorScriptVersion> {
  const executor = createServerCreatorAiExecutor(params.customApiKey, params.signal);
  return await runCreatorScriptRefinePipeline(executor, {
    version: params.version,
    brief: params.brief,
    settings: params.settings,
    instruction: params.instruction,
    preferredModel: params.preferredModel,
    signal: params.signal,
  });
}
