/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ScriptItem } from '../types/index.ts';
import type { CreatorScriptValidation } from '../types/creator.ts';
import { formatDurationLabel, type CreatorWordTargets } from './creatorHelpers.ts';
import {
  buildScriptReadingBlocks,
  buildUpdatedScriptFromSegmentEdits,
  formatCompactTimeRange,
  type ScriptReadingBlock,
} from './affiliateResultHelpers.ts';
import { countWords } from './wordCount.ts';

export type CreatorReadinessTone = 'emerald' | 'sky' | 'amber';

export interface CreatorReadinessSummary {
  status: 'on_target' | 'near_target' | 'below_target' | 'above_target';
  label: string;
  tone: CreatorReadinessTone;
  actualWords: number;
  targetWords: number;
  estimatedDurationSeconds: number;
  targetDurationSeconds: number;
  wpm: number;
  wordsSummary: string;
  durationSummary: string;
  wpmSummary: string;
}

export type CreatorReadinessWordTargets = Pick<
  CreatorWordTargets,
  'targetDurationSeconds' | 'wpm' | 'estimatedWords' | 'minWords' | 'maxWords'
>;

export function evaluateCreatorReadinessSummary(input: {
  actualWords: number;
  estimatedDurationSeconds: number;
  wordTargets: CreatorReadinessWordTargets;
  validation?: CreatorScriptValidation | null;
}): CreatorReadinessSummary {
  const actualWords = Math.max(0, Math.round(input.actualWords || 0));
  const { wordTargets, validation } = input;
  const estSec = Math.max(
    5,
    Math.round(
      input.estimatedDurationSeconds ||
        (actualWords / Math.max(1, wordTargets.wpm)) * 60
    )
  );

  let status: CreatorReadinessSummary['status'];
  if (validation && validation.actualWords === actualWords) {
    status = validation.status;
  } else if (actualWords >= wordTargets.minWords && actualWords <= wordTargets.maxWords) {
    status = 'on_target';
  } else if (actualWords < wordTargets.minWords) {
    status =
      actualWords >= Math.round(wordTargets.minWords * 0.85)
        ? 'near_target'
        : 'below_target';
  } else {
    status =
      actualWords <= Math.round(wordTargets.maxWords * 1.15)
        ? 'near_target'
        : 'above_target';
  }

  const label =
    status === 'on_target'
      ? 'Sesuai Target'
      : status === 'near_target'
        ? 'Mendekati Target'
        : status === 'below_target'
          ? 'Perlu Ditambah'
          : 'Perlu Diringkas';

  const tone: CreatorReadinessTone =
    status === 'on_target'
      ? 'emerald'
      : status === 'near_target'
        ? 'sky'
        : 'amber';

  return {
    status,
    label,
    tone,
    actualWords,
    targetWords: wordTargets.estimatedWords,
    estimatedDurationSeconds: estSec,
    targetDurationSeconds: wordTargets.targetDurationSeconds,
    wpm: wordTargets.wpm,
    wordsSummary: `${actualWords}/${wordTargets.estimatedWords} kata`,
    durationSummary: `~${formatDurationLabel(estSec)}`,
    wpmSummary: `${wordTargets.wpm} WPM`,
  };
}

export function formatSegmentedCopyText(
  blocks: ScriptReadingBlock[],
  title?: string
): string {
  const cleanTitle = (title || '').trim();
  const formattedBlocks = blocks
    .filter((b) => b.dialogue && b.dialogue.trim().length > 0)
    .map((block) => {
      const compactTime = formatCompactTimeRange(block.timeRange);
      const headerParts = [`${block.orderLabel} · ${block.roleLabel}`];
      if (compactTime) headerParts.push(compactTime);
      return `[${headerParts.join(' · ')}]\n${block.dialogue.trim()}`;
    });

  if (formattedBlocks.length === 0) {
    return cleanTitle;
  }

  return cleanTitle
    ? `${cleanTitle}\n\n${formattedBlocks.join('\n\n')}`
    : formattedBlocks.join('\n\n');
}

export function buildPostingPackageCopyText(input: {
  overlayText?: string;
  captionText?: string;
  seoTitle?: string;
  primaryKeyword?: string;
}): string {
  const sections: string[] = [];
  const overlay = (input.overlayText || '').trim();
  const seoTitle = (input.seoTitle || '').trim();
  const caption = (input.captionText || '').trim();
  const keyword = (input.primaryKeyword || '').trim();

  if (overlay) {
    sections.push(`Hook Teks Overlay:\n${overlay}`);
  }
  if (seoTitle && (!caption || !caption.includes(seoTitle))) {
    sections.push(`Judul Video (SEO):\n${seoTitle}`);
  }
  if (caption) {
    sections.push(`Caption & Tagar:\n${caption}`);
  }
  if (keyword && !caption) {
    sections.push(`Kata Kunci Utama: ${keyword}`);
  }

  return sections.join('\n\n').trim();
}

export function updateSingleSegmentDialogue(input: {
  originalScript: ScriptItem;
  segmentIndex: number;
  nextDialogue: string;
  creatorWordTargets?: CreatorReadinessWordTargets;
}): ScriptItem {
  const blocks = buildScriptReadingBlocks(input.originalScript);
  const existingSegments =
    input.originalScript.segments && input.originalScript.segments.length > 0
      ? input.originalScript.segments
      : blocks.map((blk) => ({
          timeRange: blk.timeRange || '0–30 dtk',
          segmentName: blk.roleLabel.toUpperCase(),
          visualDirection: blk.visualDirection || '',
          spokenDialogue: blk.dialogue,
          overlayText: blk.overlayText || '',
          strategyNote: blk.strategyNote || '',
        }));

  const currentDialogues = existingSegments.map((s) => (s.spokenDialogue || '').trim());
  const safeIdx = Math.max(0, Math.min(currentDialogues.length - 1, input.segmentIndex));
  const cleanedNext = input.nextDialogue.trim();
  const nextDialogues = currentDialogues.map((d, idx) =>
    idx === safeIdx ? cleanedNext : d
  );

  const nonEmptyDialogues = nextDialogues.filter(Boolean);
  if (nonEmptyDialogues.length === 0) {
    return input.originalScript;
  }

  // Keep existing segments aligned with non-empty edited segments
  const alignedExisting = existingSegments.filter((_, idx) => Boolean(nextDialogues[idx]));

  return buildUpdatedScriptFromSegmentEdits({
    originalScript: input.originalScript,
    editedTitle: input.originalScript.title,
    editedPersona: input.originalScript.persona || '',
    editedSegmentDialogues: nonEmptyDialogues,
    existingSegments: alignedExisting.length > 0 ? alignedExisting : existingSegments,
    creatorWordTargets: input.creatorWordTargets,
  });
}

export function countSingleSegmentWords(text: string): number {
  return countWords(text || '');
}
