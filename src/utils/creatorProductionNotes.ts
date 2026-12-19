/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CreatorProject, CreatorScriptVersion } from '../types/creator';

export interface SegmentProductionCue {
  segmentNumber: number;
  segmentName: string;
  timeRange?: string;
  visualNote: string;
  audioNote: string;
  overlayText: string;
  expressionOrMovement: string;
}

export interface CreatorProductionNotesSummary {
  technicalSpecs: Array<{ label: string; value: string }>;
  segmentCues: SegmentProductionCue[];
  accuracyChecklist: {
    sourceFacts: string[];
    interpretationsOrOpinions: string[];
    unverifiedClaims: string[];
    limitations: string[];
  };
  customNotes: string;
  hasStructuredNotes: boolean;
}

/**
 * Extracts structured production cues, technical setup, accuracy notes, and custom notes
 * for the Page 4 "Catatan Produksi" dropdown in Konten Kreator mode.
 */
export function buildCreatorProductionNotesSummary(
  project: CreatorProject,
  activeVersion?: CreatorScriptVersion
): CreatorProductionNotesSummary {
  const { foundation, voiceAndCharacter, productionSupport } = project.scriptSettings;

  const technicalSpecs: Array<{ label: string; value: string }> = [
    { label: 'Platform', value: foundation.platform },
    { label: 'Format', value: foundation.format },
    { label: 'Orientasi', value: foundation.orientation },
    { label: 'Mode Narator', value: voiceAndCharacter.narratorMode },
    { label: 'Gaya Kutipan', value: productionSupport.citationStyle },
  ].filter((item) => Boolean(item.value && String(item.value).trim()));

  const segmentCues: SegmentProductionCue[] = (activeVersion?.segments ?? [])
    .map((seg, idx) => ({
      segmentNumber: seg.segmentNumber || idx + 1,
      segmentName: seg.segmentName || `Segmen ${idx + 1}`,
      timeRange: seg.timeRange?.trim() || undefined,
      visualNote: (seg.visualNote || '').trim(),
      audioNote: (seg.audioNote || '').trim(),
      overlayText: (seg.overlayText || '').trim(),
      expressionOrMovement: (seg.expressionOrMovement || '').trim(),
    }))
    .filter(
      (cue) =>
        cue.visualNote.length > 0 ||
        cue.audioNote.length > 0 ||
        cue.overlayText.length > 0 ||
        cue.expressionOrMovement.length > 0
    );

  const acc = activeVersion?.accuracyNotes;
  const accuracyChecklist = {
    sourceFacts: (acc?.sourceFacts ?? []).map((s) => s.trim()).filter(Boolean),
    interpretationsOrOpinions: (acc?.interpretationsOrOpinions ?? []).map((s) => s.trim()).filter(Boolean),
    unverifiedClaims: (acc?.unverifiedClaims ?? []).map((s) => s.trim()).filter(Boolean),
    limitations: (acc?.limitations ?? []).map((s) => s.trim()).filter(Boolean),
  };

  const customNotes = (project.productionNotes || '').trim();
  const hasAccuracy =
    accuracyChecklist.sourceFacts.length > 0 ||
    accuracyChecklist.interpretationsOrOpinions.length > 0 ||
    accuracyChecklist.unverifiedClaims.length > 0 ||
    accuracyChecklist.limitations.length > 0;

  return {
    technicalSpecs,
    segmentCues,
    accuracyChecklist,
    customNotes,
    hasStructuredNotes:
      technicalSpecs.length > 0 || segmentCues.length > 0 || hasAccuracy || customNotes.length > 0,
  };
}
