/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { cleanSpokenParagraph } from './clipcutAdapter';
import { isClauseStarterWord, isDanglingTailWord } from './clipcutProEditorRules';

export interface ClipCutSegmentInput {
  spokenDialogue?: string;
  roleLabel?: string;
  visualDirection?: string;
  overlayText?: string;
  timeRange?: string;
}

export function formatSrtTimestampClient(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hrs = Math.floor(totalMin / 60);

  return `${String(hrs).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function splitSubtitlePhrasesWithMetaClient(
  scriptText: string,
  segments?: ClipCutSegmentInput[],
  maxWordsPerCue = 5
): Array<{ text: string; segmentIndex?: number }> {
  const blocks: Array<{ text: string; segmentIndex?: number }> = [];
  if (Array.isArray(segments) && segments.length > 0) {
    segments.forEach((seg, idx) => {
      const clean = cleanSpokenParagraph(seg.spokenDialogue || '');
      if (clean) blocks.push({ text: clean, segmentIndex: idx });
    });
  }
  if (!blocks.length && scriptText) {
    for (const line of String(scriptText).split(/\r?\n+/)) {
      const clean = cleanSpokenParagraph(line);
      if (clean) blocks.push({ text: clean });
    }
  }

  const phrases: Array<{ text: string; segmentIndex?: number }> = [];
  for (const block of blocks) {
    const clauses = block.text
      .split(/(?<=[.!?;:—,])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const clause of clauses) {
      const words = clause.split(/\s+/).filter(Boolean);
      let cursor = 0;
      while (cursor < words.length) {
        const remaining = words.length - cursor;
        if (remaining <= maxWordsPerCue + 1) {
          const chunk = words.slice(cursor).join(' ');
          if (chunk) {
            phrases.push({
              text: chunk,
              ...(block.segmentIndex !== undefined ? { segmentIndex: block.segmentIndex } : {}),
            });
          }
          break;
        }

        // Syntactic Phrase Guard: look for natural clause starter or non-dangling word boundary near maxWordsPerCue
        let splitLen = Math.min(maxWordsPerCue, remaining);
        const searchStart = Math.max(2, maxWordsPerCue - 2);
        const searchEnd = Math.min(remaining - 2, maxWordsPerCue + 1);

        let chosenLen = -1;
        // 1. Prefer cutting right before a clause starter ("tapi", "karena", "jadi", etc.)
        for (let len = searchEnd; len >= searchStart; len--) {
          const prevWord = words[cursor + len - 1] || '';
          const nextWord = words[cursor + len] || '';
          if (isClauseStarterWord(nextWord) && !isDanglingTailWord(prevWord)) {
            chosenLen = len;
            break;
          }
        }
        // 2. Otherwise pick the longest boundary <= maxWordsPerCue+1 that does NOT leave a dangling tail word
        if (chosenLen < 0) {
          for (let len = Math.min(remaining - 2, maxWordsPerCue); len >= searchStart; len--) {
            if (!isDanglingTailWord(words[cursor + len - 1] || '')) {
              chosenLen = len;
              break;
            }
          }
        }
        if (chosenLen > 0) {
          splitLen = chosenLen;
        } else if (isDanglingTailWord(words[cursor + splitLen - 1] || '') && cursor + splitLen + 1 < words.length) {
          splitLen += 1;
        }

        const chunk = words.slice(cursor, cursor + splitLen).join(' ');
        if (chunk) {
          phrases.push({
            text: chunk,
            ...(block.segmentIndex !== undefined ? { segmentIndex: block.segmentIndex } : {}),
          });
        }
        cursor += splitLen;
      }
    }
  }
  return phrases;
}

export function splitSubtitlePhrasesClient(
  scriptText: string,
  segments?: ClipCutSegmentInput[],
  maxWordsPerCue = 5
): string[] {
  return splitSubtitlePhrasesWithMetaClient(scriptText, segments, maxWordsPerCue).map((p) => p.text);
}

export function buildFallbackSrtWithSegmentMapFromScript(
  scriptText: string,
  durationSec: number,
  segments?: ClipCutSegmentInput[],
  maxWordsPerCue = 5
): { srtText: string; cueSegmentMap: number[] } {
  const phraseItems = splitSubtitlePhrasesWithMetaClient(scriptText, segments, maxWordsPerCue);
  if (!phraseItems.length) return { srtText: '', cueSegmentMap: [] };

  const phrases = phraseItems.map((p) => p.text);
  const wordCount = phrases.reduce((sum, p) => sum + p.split(/\s+/).length, 0);
  const safeDuration = Math.max(1.5, durationSec > 0 ? durationSec : wordCount / 2.6);
  const weights = phrases.map((p) => {
    const chars = Math.max(2, p.replace(/[^a-zA-Z0-9]/g, '').length);
    const tail = p.trim();
    const pauseW = /[.!?]["']?$/.test(tail) ? 3.5 : /[,;:—]["']?$/.test(tail) ? 1.8 : 0;
    return chars + pauseW;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  let cursor = 0;
  const blocks: string[] = [];
  const cueSegmentMap: number[] = [];
  for (let i = 0; i < phraseItems.length; i++) {
    const isLast = i === phraseItems.length - 1;
    const span = (weights[i] / totalWeight) * safeDuration;
    const end = isLast ? safeDuration : Math.min(safeDuration - 0.1, cursor + Math.max(0.35, span));
    blocks.push(
      `${i + 1}\n${formatSrtTimestampClient(cursor)} --> ${formatSrtTimestampClient(Math.max(cursor + 0.25, end))}\n${phraseItems[i].text}`
    );
    if (phraseItems[i].segmentIndex !== undefined) {
      cueSegmentMap.push(phraseItems[i].segmentIndex!);
    }
    cursor = end;
  }
  return {
    srtText: blocks.join('\n\n') + '\n',
    cueSegmentMap: cueSegmentMap.length === blocks.length ? cueSegmentMap : [],
  };
}

export function buildFallbackSrtFromScript(
  scriptText: string,
  durationSec: number,
  segments?: ClipCutSegmentInput[],
  maxWordsPerCue = 5
): string {
  return buildFallbackSrtWithSegmentMapFromScript(
    scriptText,
    durationSec,
    segments,
    maxWordsPerCue
  ).srtText;
}

export function buildAudioEnergyAlignedSrt(params: {
  scriptText: string;
  durationSec: number;
  intervals?: Array<{ start: number; end: number }>;
  silences?: Array<{ start: number; end: number }>;
  segments?: ClipCutSegmentInput[];
  maxWordsPerCue?: number;
}): { srtText: string; cueSegmentMap: number[] } {
  const maxWordsPerCue = params.maxWordsPerCue || 5;
  const intervals = (params.intervals || []).filter((iv) => iv.end > iv.start + 0.05);
  if (intervals.length === 0) {
    return buildFallbackSrtWithSegmentMapFromScript(
      params.scriptText,
      params.durationSec,
      params.segments,
      maxWordsPerCue
    );
  }

  const phraseItems = splitSubtitlePhrasesWithMetaClient(
    params.scriptText,
    params.segments,
    maxWordsPerCue
  );
  if (!phraseItems.length) return { srtText: '', cueSegmentMap: [] };

  const totalSpeechSec = intervals.reduce((acc, iv) => acc + (iv.end - iv.start), 0);
  if (totalSpeechSec < 0.8) {
    return buildFallbackSrtWithSegmentMapFromScript(
      params.scriptText,
      params.durationSec,
      params.segments,
      maxWordsPerCue
    );
  }

  // Map virtual speech coordinate [0, totalSpeechSec] -> actual audio timestamp
  const cumSpeech: Array<{ vStart: number; vEnd: number; aStart: number; aEnd: number }> = [];
  let vCursor = 0;
  for (const iv of intervals) {
    const len = iv.end - iv.start;
    cumSpeech.push({ vStart: vCursor, vEnd: vCursor + len, aStart: iv.start, aEnd: iv.end });
    vCursor += len;
  }

  const mapVirtualToActual = (vPos: number): number => {
    const clamped = Math.max(0, Math.min(totalSpeechSec, vPos));
    for (const seg of cumSpeech) {
      if (clamped <= seg.vEnd + 1e-6) {
        return seg.aStart + (clamped - seg.vStart);
      }
    }
    return cumSpeech[cumSpeech.length - 1].aEnd;
  };

  // Combine speech gaps and explicit silence valleys for boundary snapping
  const pauseCandidates: Array<{ start: number; end: number; mid: number }> = [];
  for (let idx = 1; idx < intervals.length; idx++) {
    const gStart = intervals[idx - 1].end;
    const gEnd = intervals[idx].start;
    if (gEnd > gStart + 0.04) {
      pauseCandidates.push({ start: gStart, end: gEnd, mid: (gStart + gEnd) * 0.5 });
    }
  }
  for (const sil of params.silences || []) {
    if (sil.end > sil.start + 0.06) {
      pauseCandidates.push({ start: sil.start, end: sil.end, mid: (sil.start + sil.end) * 0.5 });
    }
  }

  const weights = phraseItems.map((p) => {
    const charW = Math.max(2, p.text.replace(/[^a-zA-Z0-9]/g, '').length);
    const tail = p.text.trim();
    // Account for natural breath hold on sentence/comma endings
    const pauseW = /[.!?]$/.test(tail) ? 3.5 : /[,;:—]$/.test(tail) ? 1.8 : 0;
    return charW + pauseW;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;

  let vPos = 0;
  let prevActualEnd = 0;
  const blocks: string[] = [];
  const cueSegmentMap: number[] = [];

  for (let i = 0; i < phraseItems.length; i++) {
    const isLast = i === phraseItems.length - 1;
    const vSpan = (weights[i] / totalWeight) * totalSpeechSec;
    const vEnd = isLast ? totalSpeechSec : Math.min(totalSpeechSec, vPos + vSpan);
    const actualStart = Math.max(prevActualEnd, i === 0 ? mapVirtualToActual(0) : prevActualEnd);
    let rawActualEnd = mapVirtualToActual(vEnd);

    // Snap intermediate cue boundary toward nearest real silence gap inside +/- 0.24s
    if (!isLast && pauseCandidates.length > 0) {
      let bestMid: number | null = null;
      let bestDist = 0.24;
      for (const pc of pauseCandidates) {
        if (pc.mid <= actualStart + 0.25) continue;
        const d = Math.abs(pc.mid - rawActualEnd);
        if (d < bestDist) {
          bestDist = d;
          bestMid = Math.max(pc.start + 0.02, pc.end - 0.03);
        }
      }
      if (bestMid !== null) {
        rawActualEnd = bestMid;
      }
    }

    const actualEnd = isLast
      ? Math.max(actualStart + 0.25, Math.min(params.durationSec || rawActualEnd, rawActualEnd))
      : Math.max(actualStart + 0.25, rawActualEnd);

    blocks.push(
      `${i + 1}\n${formatSrtTimestampClient(actualStart)} --> ${formatSrtTimestampClient(actualEnd)}\n${phraseItems[i].text}`
    );
    if (phraseItems[i].segmentIndex !== undefined) {
      cueSegmentMap.push(phraseItems[i].segmentIndex!);
    }
    prevActualEnd = actualEnd;
    vPos = vEnd;
  }

  return {
    srtText: blocks.join('\n\n') + '\n',
    cueSegmentMap: cueSegmentMap.length === blocks.length ? cueSegmentMap : [],
  };
}
