/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ScriptItem, ScriptSegment } from '../types/index.ts';
import { countWords, evaluateDurationStatus } from './wordCount.ts';
import { sanitizeCrossPlatformText } from './scriptHelpers.ts';

export type SegmentFlowRole = 'hook' | 'problem' | 'demo' | 'solution' | 'cta' | 'body';

export interface ScriptReadingBlock {
  id: string;
  orderNumber: number;
  orderLabel: string;
  role: SegmentFlowRole;
  roleLabel: string;
  timeRange: string;
  dialogue: string;
  visualDirection: string;
  overlayText: string;
  strategyNote: string;
}

function cleanDialogue(text?: string | null): string {
  let cleaned = (text || '').trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith('“') && cleaned.endsWith('”'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

/**
 * Translates raw segment names (including English uppercase generator labels)
 * into concise, natural Indonesian editorial labels.
 */
export function getSegmentRoleMeta(
  segmentName: string | undefined,
  index: number,
  totalSegments: number
): { role: SegmentFlowRole; roleLabel: string } {
  const raw = (segmentName || '').trim().toLowerCase();

  if (raw.includes('hook') || raw.includes('pembuka') || raw.includes('teaser')) {
    return { role: 'hook', roleLabel: 'Hook' };
  }
  if (raw.includes('cta') || raw.includes('ajak') || raw.includes('checkout') || raw.includes('tutup')) {
    return { role: 'cta', roleLabel: 'CTA' };
  }
  if (
    raw.includes('problem') ||
    raw.includes('masalah') ||
    raw.includes('agitate') ||
    raw.includes('before')
  ) {
    return { role: 'problem', roleLabel: 'Masalah' };
  }
  if (
    raw.includes('demo') ||
    raw.includes('feature') ||
    raw.includes('fitur') ||
    raw.includes('reason') ||
    raw.includes('alasan') ||
    raw.includes('bukti') ||
    raw.includes('proof')
  ) {
    return { role: 'demo', roleLabel: 'Demo & Bukti' };
  }
  if (
    raw.includes('solusi') ||
    raw.includes('solution') ||
    raw.includes('benefit') ||
    raw.includes('manfaat') ||
    raw.includes('after') ||
    raw.includes('payoff') ||
    raw.includes('desire') ||
    raw.includes('reveal') ||
    raw.includes('bridge')
  ) {
    return { role: 'solution', roleLabel: 'Solusi' };
  }

  if (index === 0) return { role: 'hook', roleLabel: 'Hook' };
  if (totalSegments > 1 && index === totalSegments - 1) return { role: 'cta', roleLabel: 'CTA' };
  if (totalSegments >= 3 && index === 1) return { role: 'problem', roleLabel: 'Isi & Konteks' };
  return { role: 'body', roleLabel: `Bagian ${index + 1}` };
}

/**
 * Normalizes a ScriptItem into structured, readable flow blocks so the user
 * immediately sees Hook -> Isi -> CTA and timing inside the Naskah tab.
 */
export function buildScriptReadingBlocks(script: ScriptItem): ScriptReadingBlock[] {
  const segments = Array.isArray(script.segments) ? script.segments : [];
  const validSegments = segments.filter((seg) => cleanDialogue(seg.spokenDialogue).length > 0);

  if (validSegments.length > 0) {
    return validSegments.map((seg, idx) => {
      const { role, roleLabel } = getSegmentRoleMeta(seg.segmentName, idx, validSegments.length);
      return {
        id: `seg-${idx}-${role}`,
        orderNumber: idx + 1,
        orderLabel: String(idx + 1).padStart(2, '0'),
        role,
        roleLabel,
        timeRange: (seg.timeRange || '').trim(),
        dialogue: cleanDialogue(seg.spokenDialogue),
        visualDirection: (seg.visualDirection || '').trim(),
        overlayText: (seg.overlayText || '').trim(),
        strategyNote: (seg.strategyNote || '').trim(),
      };
    });
  }

  const rawText = (script.voiceoverOnly || '').trim();
  if (!rawText) return [];

  const paragraphs = rawText
    .split(/\n\s*\n+/)
    .map((p) => cleanDialogue(p))
    .filter(Boolean);
  const lines =
    paragraphs.length > 1
      ? paragraphs
      : rawText
          .split(/\n+/)
          .map((p) => cleanDialogue(p))
          .filter(Boolean);

  const totalSec = Math.max(10, script.estimatedDurationSeconds || 30);
  const perSlice = Math.max(3, Math.round(totalSec / Math.max(1, lines.length)));

  return lines.map((line, idx) => {
    const { role, roleLabel } = getSegmentRoleMeta(undefined, idx, lines.length);
    const startSec = idx * perSlice;
    const endSec = idx === lines.length - 1 ? totalSec : Math.min(totalSec, (idx + 1) * perSlice);
    return {
      id: `para-${idx}-${role}`,
      orderNumber: idx + 1,
      orderLabel: String(idx + 1).padStart(2, '0'),
      role,
      roleLabel,
      timeRange: `${startSec}–${endSec} dtk`,
      dialogue: line,
      visualDirection: '',
      overlayText: '',
      strategyNote: '',
    };
  });
}

/**
 * Formats a compact time label for script flow rows, keeping existing Indonesian timing readable.
 */
export function formatCompactTimeRange(timeRange?: string): string {
  const trimmed = (timeRange || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\bdetik\b/gi, 'dtk').replace(/-/g, '–');
}

const ENGLISH_TO_INDONESIAN_PHRASES: Array<[RegExp, string]> = [
  [/\bproblem\s*[-/&+]\s*solution\b/gi, 'Solusi Masalah'],
  [/\bpersonal\s+story\b/gi, 'Kisah Nyata'],
  [/\bsocial\s+proof\b/gi, 'Bukti Sosial'],
  [/\bbefore\s*[-/&+]\s*after\b/gi, 'Sebelum & Sesudah'],
  [/\bpattern\s+interrupt\b/gi, 'Hook Kejutan'],
  [/\bsoft\s+selling\b/gi, 'Jualan Halus'],
  [/\bhard\s+selling\b/gi, 'Jualan Langsung'],
  [/\bunboxing\b/gi, 'Buka Kemasan'],
  [/\btesting\s+viral\b/gi, 'Uji Tren Viral'],
  [/\bstress\s+test\b/gi, 'Uji Ketahanan'],
  [/\bhead\s*[-]\s*to\s*[-]\s*head\b/gi, 'Adu Keunggulan'],
  [/\bemergency\s+fix\b/gi, 'Solusi Mendesak'],
  [/\bmyth\s*[- ]?\s*busting\b/gi, 'Bongkar Mitos'],
  [/\bday\s+in\s+the\s+life\b/gi, 'Aktivitas Harian'],
  [/\bbehind\s+the\s+scenes\b/gi, 'Di Balik Layar'],
  [/\bstory\s*telling\b/gi, 'Cerita Pengalaman'],
  [/\bcomparison\b/gi, 'Perbandingan Produk'],
  [/\bhow\s*[- ]?\s*to\b/gi, 'Panduan Pakai'],
  [/\btutorial\b/gi, 'Panduan Pakai'],
  [/\breview\b/gi, 'Ulasan Jujur'],
  [/\bpain\s*[- ]?\s*point\b/gi, 'Masalah Utama'],
  [/\bcuriosity\b/gi, 'Pancing Rasa Penasaran'],
  [/\btransformation\b/gi, 'Hasil Perubahan'],
  [/\beducational?\b/gi, 'Edukasi Singkat'],
  [/\btestimonial\b/gi, 'Testimoni Nyata'],
  [/\bpov\b/gi, 'Sudut Pandang'],
  [/\blisticle\b/gi, 'Daftar Poin'],
  [/\bfomo\b/gi, 'Takut Ketinggalan'],
];

/**
 * Normalizes script/angle titles into clean Indonesian without S01/S02 codes.
 */
export function toPureIndonesianTitle(
  rawText?: string | null,
  fallback = 'Konsep Skrip'
): string {
  let text = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;

  // Strip leading or bracketed script codes like "S01 ·", "S02:", "Skrip 01 -", "(S01)"
  text = text
    .replace(/\(\s*S\d{1,3}\s*\)/gi, '')
    .replace(/^(?:S\d{1,3}|Skrip\s*#?\d+|Konsep\s*#?\d+)\s*[·:\-–—|]?\s*/i, '')
    .trim();

  // If formatted like "English Label (Terjemahan Indonesia)", extract the Indonesian translation when present
  const parenMatch = text.match(/^([A-Za-z0-9\s\-/&+]+)\s*\(([^()]+)\)$/);
  if (parenMatch) {
    const outer = parenMatch[1].trim();
    const inner = parenMatch[2].trim();
    const outerTranslated = ENGLISH_TO_INDONESIAN_PHRASES.some(([pattern]) => pattern.test(outer));
    if (outerTranslated || /\b(?:uji|adu|ulasan|solusi|kisah|bukti|sebelum|panduan|masalah|cerita|jualan|bongkar|edukasi)\b/i.test(inner)) {
      text = inner;
    }
  }

  for (const [pattern, replacement] of ENGLISH_TO_INDONESIAN_PHRASES) {
    text = text.replace(pattern, replacement);
  }

  text = text.replace(/\s*[·\-–—|:]\s*$/, '').replace(/\s{2,}/g, ' ').trim();
  return text || fallback;
}

/**
 * Builds concise switcher label info so users can distinguish Skrip 01..N at a glance.
 */
export function getScriptSwitcherSummary(script: ScriptItem, index: number): {
  shortCode: string;
  angleHint: string;
  fullAriaLabel: string;
} {
  const shortCode = `Skrip ${String(index + 1).padStart(2, '0')}`;
  const rawAngle = toPureIndonesianTitle(script.angle || script.title, 'Konsep');
  const angleHint =
    rawAngle.length > 22 ? `${rawAngle.slice(0, 20).trimEnd()}…` : rawAngle || 'Konsep';
  return {
    shortCode,
    angleHint,
    fullAriaLabel: `${shortCode}: ${rawAngle || 'Variasi Skrip'}`,
  };
}

/**
 * Compiles editable segment dialogues back into a synchronized voiceover string and updated ScriptItem.
 */
export function buildUpdatedScriptFromSegmentEdits(input: {
  originalScript: ScriptItem;
  editedTitle: string;
  editedPersona: string;
  editedSegmentDialogues: string[];
  existingSegments: ScriptSegment[];
  creatorWordTargets?: {
    targetDurationSeconds: number;
    wpm: number;
    estimatedWords: number;
    minWords: number;
    maxWords: number;
  };
}): ScriptItem {
  const sanitizedDialogues = input.editedSegmentDialogues
    .map((text) => sanitizeCrossPlatformText(text.trim()))
    .filter(Boolean);

  const finalVoiceover = sanitizedDialogues.join('\n\n');
  const prevSegs = input.existingSegments || [];

  const finalSegments: ScriptSegment[] =
    sanitizedDialogues.length > 0
      ? sanitizedDialogues.map((dialogue, idx) => {
          const matchedPrev = prevSegs[idx] || prevSegs[prevSegs.length - 1];
          return {
            timeRange: matchedPrev?.timeRange || `${idx * 8}–${(idx + 1) * 8} dtk`,
            segmentName:
              matchedPrev?.segmentName ||
              (idx === 0 ? 'HOOK' : idx === sanitizedDialogues.length - 1 ? 'CTA' : 'BODY'),
            visualDirection:
              matchedPrev?.visualDirection || 'Tatap kamera santai memegang produk',
            spokenDialogue: dialogue,
            overlayText: matchedPrev?.overlayText || '',
            strategyNote: matchedPrev?.strategyNote || 'Dialog hasil edit manual',
          };
        })
      : [
          {
            timeRange: `0–${input.originalScript.estimatedDurationSeconds || 30} dtk`,
            segmentName: 'DIALOG',
            visualDirection: 'Tampilkan produk ke kamera smartphone',
            spokenDialogue: '',
            overlayText: '',
            strategyNote: 'Dialog hasil edit manual',
          },
        ];

  const words = countWords(finalVoiceover);
  const evalStatus = input.creatorWordTargets
    ? {
        status:
          words < input.creatorWordTargets.minWords
            ? ('short' as const)
            : words > input.creatorWordTargets.maxWords
            ? ('long' as const)
            : ('ok' as const),
      }
    : evaluateDurationStatus(words, (input.originalScript.estimatedDurationSeconds || 30) as any);

  const nextEstDurationSeconds = input.creatorWordTargets
    ? Math.max(5, Math.round((words / Math.max(1, input.creatorWordTargets.wpm)) * 60))
    : input.originalScript.estimatedDurationSeconds;

  return {
    ...input.originalScript,
    title: input.editedTitle.trim() || input.originalScript.title,
    persona: input.editedPersona.trim() || input.originalScript.persona,
    segments: finalSegments,
    voiceoverOnly: finalVoiceover,
    spokenWordCount: words,
    estimatedDurationSeconds: nextEstDurationSeconds,
    durationStatus: evalStatus.status,
    teleprompterIntonation: undefined,
    teleprompterKeywords: undefined,
    teleprompterSourceHash: undefined,
  };
}
