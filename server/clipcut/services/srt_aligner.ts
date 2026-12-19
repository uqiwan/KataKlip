import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ThinkingLevel, Type } from "@google/genai";
import { deteksiJedaAudio, durasiFile, preprosesAudioUntukTranskrip } from "../ffmpeg.ts";
import { getGeminiClient, isGeminiConfigured } from "./gemini_client.ts";
import { CLIPCUT_DIRECTOR_MODEL } from "../../../src/utils/apiKeys.ts";
import { isClauseStarterWord, isDanglingTailWord } from "../../../src/utils/clipcutProEditorRules.ts";

export interface SrtCue {
  index: number;
  start: number;
  end: number;
  text: string;
  segment_index?: number;
  segment_name?: string;
}

export interface AlignSrtSegmentInput {
  spokenDialogue?: string;
  roleLabel?: string;
  visualDirection?: string;
  overlayText?: string;
  timeRange?: string;
}

interface PhraseWithSegment {
  text: string;
  segment_index?: number;
  segment_name?: string;
}

export interface AlignScriptToSrtResult {
  srt_text: string;
  duration_sec: number;
  cues: SrtCue[];
  method: "gemini_audio_align" | "ffmpeg_silence_align";
  warning?: string | null;
}

const BREAK_WORDS = new Set([
  "dan",
  "tapi",
  "tetapi",
  "namun",
  "karena",
  "soalnya",
  "sehingga",
  "padahal",
  "lalu",
  "kemudian",
  "terus",
  "biar",
  "supaya",
  "untuk",
  "yang",
  "atau",
  "jadi",
  "makanya",
  "untungnya",
]);

export function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hrs = Math.floor(totalMin / 60);

  return `${String(hrs).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function buildSrtFromCues(cues: Array<{ start: number; end: number; text: string }>): string {
  const blocks: string[] = [];
  let idx = 1;
  for (const cue of cues) {
    const cleanText = String(cue.text || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleanText) continue;
    const start = Math.max(0, cue.start);
    const end = Math.max(start + 0.15, cue.end);
    blocks.push(
      `${idx}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${cleanText}`
    );
    idx++;
  }
  return blocks.join("\n\n") + (blocks.length ? "\n" : "");
}

function cleanSpokenLine(raw: string): string {
  return String(raw || "")
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/[*_`~#>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitChunkByWords(chunk: string, maxWords: number): string[] {
  const words = chunk.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.length ? [words.join(" ")] : [];

  const result: string[] = [];
  let i = 0;
  while (i < words.length) {
    const remaining = words.length - i;
    if (remaining <= maxWords) {
      result.push(words.slice(i).join(" "));
      break;
    }

    // Look for a natural clause starter or non-dangling word boundary near maxWords (3..maxWords)
    let splitLen = maxWords;
    const minSearch = Math.min(3, maxWords);
    let chosenLen = -1;
    for (let k = maxWords; k >= minSearch; k--) {
      const prevW = words[i + k - 1] || "";
      const nextW = words[i + k] || "";
      const candidate = nextW.toLowerCase().replace(/[^a-z]/g, "");
      if ((BREAK_WORDS.has(candidate) || isClauseStarterWord(nextW)) && !isDanglingTailWord(prevW) && remaining - k >= 2) {
        chosenLen = k;
        break;
      }
    }
    if (chosenLen < 0) {
      for (let k = Math.min(maxWords, remaining - 2); k >= minSearch; k--) {
        if (!isDanglingTailWord(words[i + k - 1] || "")) {
          chosenLen = k;
          break;
        }
      }
    }
    if (chosenLen > 0) {
      splitLen = chosenLen;
    }
    // Avoid leaving a 1-word orphan at the end
    if (remaining - splitLen === 1 && splitLen > minSearch) {
      splitLen -= 1;
    }

    result.push(words.slice(i, i + splitLen).join(" "));
    i += splitLen;
  }
  return result;
}

export function splitScriptIntoSubtitlePhrasesWithMeta(
  scriptText: string,
  segments?: AlignSrtSegmentInput[],
  maxWordsPerCue = 5
): PhraseWithSegment[] {
  const sourceBlocks: Array<{ text: string; segment_index?: number; segment_name?: string }> = [];
  if (Array.isArray(segments) && segments.length > 0) {
    segments.forEach((seg, idx) => {
      const clean = cleanSpokenLine(seg.spokenDialogue || "");
      if (clean) {
        sourceBlocks.push({
          text: clean,
          segment_index: idx,
          segment_name: seg.roleLabel ? String(seg.roleLabel).trim() : undefined,
        });
      }
    });
  }
  if (!sourceBlocks.length && scriptText) {
    for (const line of String(scriptText).split(/\r?\n+/)) {
      const clean = cleanSpokenLine(line);
      if (clean) sourceBlocks.push({ text: clean });
    }
  }

  const phrases: PhraseWithSegment[] = [];
  for (const block of sourceBlocks) {
    // Split on strong sentence/clause punctuation while keeping punctuation attached
    const rawClauses = block.text
      .split(/(?<=[.!?;:—])\s+|(?<=,)\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    // Merge tiny fragments (1-2 words) into neighbor if total <= maxWordsPerCue
    const mergedClauses: string[] = [];
    for (const clause of rawClauses) {
      const wCount = clause.split(/\s+/).filter(Boolean).length;
      if (mergedClauses.length > 0 && wCount <= 2) {
        const prev = mergedClauses[mergedClauses.length - 1];
        const prevCount = prev.split(/\s+/).filter(Boolean).length;
        if (prevCount + wCount <= maxWordsPerCue) {
          mergedClauses[mergedClauses.length - 1] = `${prev} ${clause}`;
          continue;
        }
      }
      mergedClauses.push(clause);
    }

    for (const clause of mergedClauses) {
      for (const piece of splitChunkByWords(clause, maxWordsPerCue)) {
        if (!piece) continue;
        phrases.push({
          text: piece,
          ...(block.segment_index !== undefined ? { segment_index: block.segment_index } : {}),
          ...(block.segment_name ? { segment_name: block.segment_name } : {}),
        });
      }
    }
  }

  return phrases;
}

export function splitScriptIntoSubtitlePhrases(
  scriptText: string,
  segments?: AlignSrtSegmentInput[],
  maxWordsPerCue = 5
): string[] {
  return splitScriptIntoSubtitlePhrasesWithMeta(scriptText, segments, maxWordsPerCue).map((p) => p.text);
}

function phraseSpeechWeight(text: string): number {
  const clean = text.replace(/[^a-zA-Z0-9]/g, "");
  const punctPause = /[.!?]$/.test(text.trim()) ? 2.8 : /[,;:]$/.test(text.trim()) ? 1.4 : 0.4;
  return Math.max(2, clean.length * 0.45 + punctPause);
}

function buildSpeechWindows(
  durAudio: number,
  silences: Array<{ start: number; end: number }>
): Array<{ start: number; end: number }> {
  const safeDur = Math.max(0.5, durAudio);
  if (!silences.length) return [{ start: 0, end: safeDur }];

  const sorted = [...silences]
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .sort((a, b) => a.start - b.start);

  const windows: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (const s of sorted) {
    const gapStart = Math.max(cursor, Math.min(safeDur, s.start));
    const gapEnd = Math.max(gapStart, Math.min(safeDur, s.end));
    if (gapStart - cursor >= 0.14) {
      windows.push({ start: cursor, end: gapStart });
    }
    cursor = Math.max(cursor, gapEnd);
  }
  if (safeDur - cursor >= 0.14) {
    windows.push({ start: cursor, end: safeDur });
  }

  return windows.length ? windows : [{ start: 0, end: safeDur }];
}

export function alignPhrasesToSilencesDeterministic(
  phrases: Array<string | PhraseWithSegment>,
  durAudio: number,
  silences: Array<{ start: number; end: number }> = []
): SrtCue[] {
  if (!phrases.length) return [];
  const items: PhraseWithSegment[] = phrases.map((p) =>
    typeof p === "string" ? { text: p } : p
  );
  const safeDur = Math.max(0.6, durAudio);

  // Trim leading/trailing silence edges if detected at very start or very end
  const sortedSilences = [...silences].sort((a, b) => a.start - b.start);
  let speechStart = 0;
  let speechEnd = safeDur;
  if (sortedSilences.length > 0 && sortedSilences[0].start <= 0.08 && sortedSilences[0].end < safeDur * 0.35) {
    speechStart = Math.max(0, sortedSilences[0].end - 0.04);
  }
  const lastSil = sortedSilences[sortedSilences.length - 1];
  if (lastSil && lastSil.end >= safeDur - 0.08 && lastSil.start > speechStart + 0.5) {
    speechEnd = Math.min(safeDur, lastSil.start + 0.06);
  }

  const windows = buildSpeechWindows(safeDur, sortedSilences);
  const silenceMidpoints = sortedSilences
    .filter((s) => s.end - s.start >= 0.14 && s.start > speechStart + 0.15 && s.end < speechEnd - 0.15)
    .map((s) => (s.start + s.end) / 2);

  // Distribute phrase time proportionally across [speechStart, speechEnd]
  const weights = items.map((p) => phraseSpeechWeight(p.text));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
  const activeSpan = Math.max(0.4, speechEnd - speechStart);

  // Build cumulative target boundaries, snapping gently to silence midpoints when close
  const cues: SrtCue[] = [];
  let cursor = speechStart;
  let accWeight = 0;

  for (let i = 0; i < items.length; i++) {
    accWeight += weights[i];
    const isLast = i === items.length - 1;
    let targetEnd = isLast
      ? speechEnd
      : speechStart + (accWeight / totalWeight) * activeSpan;

    if (!isLast && silenceMidpoints.length > 0) {
      let bestMid: number | null = null;
      let bestDist = 0.28;
      for (const mid of silenceMidpoints) {
        if (mid <= cursor + 0.22 || mid >= speechEnd - 0.2) continue;
        const dist = Math.abs(mid - targetEnd);
        if (dist < bestDist) {
          bestDist = dist;
          bestMid = mid;
        }
      }
      if (bestMid !== null) {
        targetEnd = bestMid;
      }
    }

    // Ensure non-zero strictly monotonic cue
    const minRemaining = (items.length - 1 - i) * 0.22;
    const clampedEnd = isLast
      ? Math.max(cursor + 0.2, speechEnd)
      : Math.min(safeDur - minRemaining, Math.max(cursor + 0.24, targetEnd));

    // If cursor is inside a long silence window, advance start lightly to window start
    let cueStart = cursor;
    for (const w of windows) {
      if (cueStart < w.start && w.start < clampedEnd - 0.2 && w.start - cueStart <= 0.45) {
        cueStart = w.start;
        break;
      }
    }

    cues.push({
      index: i + 1,
      start: Number(cueStart.toFixed(3)),
      end: Number(clampedEnd.toFixed(3)),
      text: items[i].text,
      ...(items[i].segment_index !== undefined ? { segment_index: items[i].segment_index } : {}),
      ...(items[i].segment_name ? { segment_name: items[i].segment_name } : {}),
    });
    cursor = clampedEnd;
  }

  return cues;
}

const GEMINI_ALIGN_TIMEOUT_MS = 18_000;

async function alignPhrasesWithGemini(params: {
  audioPath: string;
  preprocessedWavPath?: string | null;
  durAudio: number;
  phrases: PhraseWithSegment[];
  silences: Array<{ start: number; end: number }>;
}): Promise<SrtCue[] | null> {
  const { audioPath, preprocessedWavPath, durAudio, phrases, silences } = params;
  if (!phrases.length || !isGeminiConfigured()) return null;

  let sttPath = audioPath;
  let cleanupWav: string | null = null;
  if (preprocessedWavPath && fs.existsSync(preprocessedWavPath) && fs.statSync(preprocessedWavPath).size > 256) {
    sttPath = preprocessedWavPath;
    cleanupWav = preprocessedWavPath;
  } else {
    try {
      // Convert large or exotic formats to compact 16kHz mono wav for fast accurate Gemini audio alignment
      const tmpPre = path.join(
        os.tmpdir(),
        `clipcut_align_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.wav`
      );
      await preprosesAudioUntukTranskrip(audioPath, tmpPre);
      if (fs.existsSync(tmpPre) && fs.statSync(tmpPre).size > 256) {
        sttPath = tmpPre;
        cleanupWav = tmpPre;
      }
    } catch {
      // Fallback to raw audio file
    }
  }

  try {
    const ext = path.extname(sttPath).toLowerCase();
    const mimeType =
      ext === ".mp3"
        ? "audio/mp3"
        : ext === ".m4a" || ext === ".aac"
          ? "audio/mp4"
          : ext === ".ogg"
            ? "audio/ogg"
            : "audio/wav";
    const audioB64 = fs.readFileSync(sttPath).toString("base64");

    const linesList = phrases.map((p, idx) => `${idx + 1}. ${p.text}`).join("\n");
    const silenceSummary = silences.length
      ? silences
          .slice(0, 40)
          .map((s) => `${s.start.toFixed(2)}s-${s.end.toFixed(2)}s`)
          .join(", ")
      : "none";

    const prompt = [
      `Listen carefully to this Indonesian voice-over audio (total duration: ${durAudio.toFixed(2)} seconds).`,
      `Detected acoustic silence windows: ${silenceSummary}.`,
      `Align EACH numbered subtitle line below to its exact spoken start and end timestamps in seconds.`,
      `Rules:`,
      `- Return exactly ${phrases.length} items with line_index from 1 to ${phrases.length} in order.`,
      `- Timestamps MUST be monotonically increasing: 0 <= start < end <= ${durAudio.toFixed(2)}.`,
      `- Match the actual spoken voice in the audio closely (do not invent gaps if speech is continuous).`,
      ``,
      `Subtitle lines:`,
      linesList,
    ].join("\n");

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: CLIPCUT_DIRECTOR_MODEL,
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { data: audioB64, mimeType } },
            { text: prompt },
          ],
        },
      ],
      config: {
        abortSignal: AbortSignal.timeout(GEMINI_ALIGN_TIMEOUT_MS),
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            cues: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  line_index: { type: Type.INTEGER },
                  start: { type: Type.NUMBER },
                  end: { type: Type.NUMBER },
                },
                required: ["line_index", "start", "end"],
              },
            },
          },
          required: ["cues"],
        },
      },
    });

    const parsed = JSON.parse(response.text || "{}") as {
      cues?: Array<{ line_index: number; start: number; end: number }>;
    };
    const rawCues = Array.isArray(parsed?.cues) ? parsed.cues : [];
    if (!rawCues.length) return null;

    // Build lookup by 1-based index
    const byIdx = new Map<number, { start: number; end: number }>();
    for (const item of rawCues) {
      const idx = Number(item.line_index);
      const s = Number(item.start);
      const e = Number(item.end);
      if (Number.isFinite(idx) && Number.isFinite(s) && Number.isFinite(e) && e > s) {
        byIdx.set(idx, { start: s, end: e });
      }
    }

    // Require at least 60% valid matches; otherwise fallback deterministically
    if (byIdx.size < Math.max(1, Math.floor(phrases.length * 0.6))) {
      return null;
    }

    const silenceMidpoints = silences
      .filter((s) => s.end - s.start >= 0.14)
      .map((s) => (s.start + s.end) / 2);

    const normalized: SrtCue[] = [];
    let prevEnd = 0;

    for (let i = 0; i < phrases.length; i++) {
      const hit = byIdx.get(i + 1);
      const fallbackEnd =
        prevEnd +
        Math.max(
          0.25,
          ((durAudio - prevEnd) / Math.max(1, phrases.length - i))
        );
      let s = hit ? Math.max(prevEnd, Math.min(durAudio - 0.2, hit.start)) : prevEnd;
      let e = hit ? Math.max(s + 0.22, Math.min(durAudio, hit.end)) : Math.min(durAudio, fallbackEnd);

      // Gentle snap of boundary to nearby acoustic silence midpoint
      if (i < phrases.length - 1 && silenceMidpoints.length) {
        for (const mid of silenceMidpoints) {
          if (mid > s + 0.2 && mid < durAudio - 0.15 && Math.abs(mid - e) <= 0.14) {
            e = mid;
            break;
          }
        }
      }

      if (i === phrases.length - 1) {
        e = Math.max(s + 0.2, Math.min(durAudio, Math.max(e, durAudio - 0.15)));
      }

      normalized.push({
        index: i + 1,
        start: Number(s.toFixed(3)),
        end: Number(e.toFixed(3)),
        text: phrases[i].text,
        ...(phrases[i].segment_index !== undefined ? { segment_index: phrases[i].segment_index } : {}),
        ...(phrases[i].segment_name ? { segment_name: phrases[i].segment_name } : {}),
      });
      prevEnd = e;
    }

    return normalized;
  } finally {
    if (cleanupWav && fs.existsSync(cleanupWav)) {
      try {
        fs.unlinkSync(cleanupWav);
      } catch {
        // ignore
      }
    }
  }
}

export async function alignScriptAudioToSrt(params: {
  audioBuffer: Buffer;
  audioExt?: "wav" | "mp3" | "m4a";
  scriptText: string;
  segments?: AlignSrtSegmentInput[];
  maxWordsPerCue?: number;
}): Promise<AlignScriptToSrtResult> {
  const ext = params.audioExt || "wav";
  const tmpAudio = path.join(
    os.tmpdir(),
    `gagaswara_vo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`
  );

  let tmpPreWav: string | null = null;
  try {
    fs.writeFileSync(tmpAudio, params.audioBuffer);
    const durAudio = await durasiFile(tmpAudio);
    const phrases = splitScriptIntoSubtitlePhrasesWithMeta(
      params.scriptText,
      params.segments,
      params.maxWordsPerCue || 5
    );

    if (!phrases.length) {
      return {
        srt_text: "",
        duration_sec: durAudio,
        cues: [],
        method: "ffmpeg_silence_align",
      };
    }

    const useGemini = isGeminiConfigured();
    if (useGemini) {
      tmpPreWav = path.join(
        os.tmpdir(),
        `clipcut_align_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.wav`
      );
    }

    const [silences] = await Promise.all([
      deteksiJedaAudio(tmpAudio, durAudio, {
        noiseDb: -38,
        minDur: 0.14,
      }),
      tmpPreWav
        ? preprosesAudioUntukTranskrip(tmpAudio, tmpPreWav).catch(() => {
            tmpPreWav = null;
          })
        : Promise.resolve(),
    ]);

    let cues: SrtCue[] | null = null;
    let warning: string | null = null;
    if (useGemini) {
      try {
        cues = await alignPhrasesWithGemini({
          audioPath: tmpAudio,
          preprocessedWavPath: tmpPreWav,
          durAudio,
          phrases,
          silences,
        });
      } catch (err: any) {
        const isTimeout = err?.name === "TimeoutError" || /timeout|aborted/i.test(String(err?.message || ""));
        warning = isTimeout
          ? "Penyelarasan audio Gemini melebihi batas waktu, memakai jeda FFmpeg."
          : err?.message || "Penyelarasan audio Gemini gagal, memakai jeda FFmpeg.";
        cues = null;
      }
    }

    if (cues && cues.length) {
      return {
        srt_text: buildSrtFromCues(cues),
        duration_sec: durAudio,
        cues,
        method: "gemini_audio_align",
        warning,
      };
    }

    const fallbackCues = alignPhrasesToSilencesDeterministic(phrases, durAudio, silences);
    return {
      srt_text: buildSrtFromCues(fallbackCues),
      duration_sec: durAudio,
      cues: fallbackCues,
      method: "ffmpeg_silence_align",
      warning,
    };
  } finally {
    if (tmpPreWav && fs.existsSync(tmpPreWav)) {
      try {
        fs.unlinkSync(tmpPreWav);
      } catch {
        // ignore
      }
    }
    if (fs.existsSync(tmpAudio)) {
      try {
        fs.unlinkSync(tmpAudio);
      } catch {
        // ignore
      }
    }
  }
}
