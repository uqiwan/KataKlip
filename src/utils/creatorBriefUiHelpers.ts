/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AudienceOrigin, CreatorBrief, CreatorContentKind } from '../types/creator.ts';

export type CreatorBriefTab = 'core' | 'points' | 'audience';
export type CreatorSupportFactsTab = 'facts' | 'examples' | 'quotes' | 'references';
export type PointPriorityStatus = 'normal' | 'expand' | 'omit';

export const CREATOR_DEPTH_LEVELS: readonly ('Ringkas' | 'Menengah' | 'Mendalam')[] = [
  'Ringkas',
  'Menengah',
  'Mendalam',
] as const;

export const CREATOR_AUDIENCE_ORIGINS: readonly AudienceOrigin[] = [
  'Berdasarkan informasi input',
  'Berdasarkan referensi sumber',
  'Berdasarkan asumsi AI',
  'Berdasarkan kombinasi beberapa sumber',
  'Belum diketahui',
] as const;

export const CREATOR_KNOWLEDGE_PRESETS: readonly string[] = [
  'Pemula',
  'Menengah',
  'Lanjutan',
  'Umum',
] as const;

export const CREATOR_AGE_PRESETS: readonly string[] = [
  'Semua usia',
  '18–24 tahun',
  '25–34 tahun',
  '35–44 tahun',
  '45+ tahun',
] as const;

export const CREATOR_GENDER_PRESETS: readonly string[] = [
  'Semua',
  'Perempuan',
  'Laki-laki',
] as const;

export const CREATOR_CATEGORY_PRESETS: readonly string[] = [
  'Edukasi & Karir',
  'Bisnis & Keuangan',
  'Teknologi & AI',
  'Produktivitas',
  'Gaya Hidup',
  'Kesehatan',
  'Hiburan & Opini',
] as const;

export const CREATOR_CONTENT_KIND_HINTS: Record<CreatorContentKind, string> = {
  Edukasi: 'Menjelaskan konsep atau wawasan',
  Inspirasi: 'Mendorong semangat & perspektif baru',
  Hiburan: 'Ringan, menghibur, dan relatable',
  Tutorial: 'Langkah praktis yang bisa ditiru',
  Storytelling: 'Mengalir lewat cerita atau pengalaman',
  Review: 'Mengulas kelebihan & pengalaman pakai',
  Promosi: 'Mengajak bertindak atau mengenal penawaran',
  Opini: 'Sudut pandang pribadi terhadap suatu isu',
};

function normalizeMatch(val: string): string {
  return val.trim().toLowerCase();
}

export function sanitizeListEntries(list: string[]): string[] {
  return (list || []).map((item) => item.trim()).filter(Boolean);
}

export function addUniqueListEntry(list: string[], rawValue: string): string[] {
  const cleaned = rawValue.trim();
  if (!cleaned) return list;
  const exists = list.some((item) => normalizeMatch(item) === normalizeMatch(cleaned));
  if (exists) return list;
  return [...list, cleaned];
}

export function updateListEntryAt(list: string[], index: number, nextValue: string): string[] {
  if (index < 0 || index >= list.length) return list;
  return list.map((item, idx) => (idx === index ? nextValue : item));
}

export function removeListEntryAt(list: string[], index: number): string[] {
  if (index < 0 || index >= list.length) return list;
  return list.filter((_, idx) => idx !== index);
}

export function moveListEntry(list: string[], index: number, direction: -1 | 1): string[] {
  const target = index + direction;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return list;
  }
  const next = [...list];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

/**
 * Resolves the active ordered discussion points list.
 * Prefers `discussionOrder` when present, falling back to `points`.
 * Also appends any `points` items that were not yet present in `discussionOrder`.
 */
export function getOrderedDiscussionPoints(
  points: string[],
  discussionOrder: string[]
): string[] {
  const cleanPoints = sanitizeListEntries(points);
  const cleanOrder = sanitizeListEntries(discussionOrder);
  if (cleanOrder.length === 0) return cleanPoints;

  const seen = new Set(cleanOrder.map(normalizeMatch));
  const extras = cleanPoints.filter((p) => !seen.has(normalizeMatch(p)));
  return [...cleanOrder, ...extras];
}

export function getPointPriorityStatus(
  point: string,
  pointsToExpand: string[],
  pointsToOmit: string[]
): PointPriorityStatus {
  const target = normalizeMatch(point);
  if (!target) return 'normal';
  if ((pointsToOmit || []).some((p) => normalizeMatch(p) === target)) {
    return 'omit';
  }
  if ((pointsToExpand || []).some((p) => normalizeMatch(p) === target)) {
    return 'expand';
  }
  return 'normal';
}

export function setPointPriorityStatus(
  keyPoints: CreatorBrief['keyPoints'],
  point: string,
  nextStatus: PointPriorityStatus
): CreatorBrief['keyPoints'] {
  const cleanPoint = point.trim();
  const target = normalizeMatch(cleanPoint);
  if (!target) return keyPoints;

  const nextExpand = (keyPoints.pointsToExpand || []).filter(
    (p) => normalizeMatch(p) !== target
  );
  const nextOmit = (keyPoints.pointsToOmit || []).filter(
    (p) => normalizeMatch(p) !== target
  );

  if (nextStatus === 'expand') {
    nextExpand.push(cleanPoint);
  } else if (nextStatus === 'omit') {
    nextOmit.push(cleanPoint);
  }

  return {
    ...keyPoints,
    pointsToExpand: nextExpand,
    pointsToOmit: nextOmit,
  };
}

export function renameDiscussionPoint(
  keyPoints: CreatorBrief['keyPoints'],
  oldPoint: string,
  newPointRaw: string,
  orderedPoints: string[],
  index: number
): CreatorBrief['keyPoints'] {
  const nextOrdered = updateListEntryAt(orderedPoints, index, newPointRaw);
  const oldNorm = normalizeMatch(oldPoint);
  const trimmedNew = newPointRaw.trim();

  const replaceInList = (arr: string[]) => {
    if (!oldNorm) return arr;
    return arr
      .map((item) => (normalizeMatch(item) === oldNorm ? trimmedNew : item))
      .filter(Boolean);
  };

  const nextPoints =
    keyPoints.points.length > 0
      ? replaceInList(keyPoints.points)
      : sanitizeListEntries(nextOrdered);

  return {
    ...keyPoints,
    points: nextPoints.length > 0 ? nextPoints : sanitizeListEntries(nextOrdered),
    discussionOrder: nextOrdered,
    pointsToExpand: replaceInList(keyPoints.pointsToExpand || []),
    pointsToOmit: replaceInList(keyPoints.pointsToOmit || []),
  };
}

export function removeDiscussionPointAt(
  keyPoints: CreatorBrief['keyPoints'],
  orderedPoints: string[],
  index: number
): CreatorBrief['keyPoints'] {
  const removed = orderedPoints[index] || '';
  const removedNorm = normalizeMatch(removed);
  const nextOrdered = removeListEntryAt(orderedPoints, index);

  return {
    ...keyPoints,
    points: (keyPoints.points || []).filter((p) => normalizeMatch(p) !== removedNorm),
    discussionOrder: nextOrdered,
    pointsToExpand: (keyPoints.pointsToExpand || []).filter(
      (p) => normalizeMatch(p) !== removedNorm
    ),
    pointsToOmit: (keyPoints.pointsToOmit || []).filter(
      (p) => normalizeMatch(p) !== removedNorm
    ),
  };
}

export interface CreatorBriefSummaryMetrics {
  hasTopic: boolean;
  hasCoreDirection: boolean;
  pointsCount: number;
  expandCount: number;
  omitCount: number;
  factsAndExamplesCount: number;
  hasAudienceProfile: boolean;
  warningCount: number;
  unverifiedCount: number;
  audienceSummaryLine: string;
  readinessText: string;
}

export function getCreatorBriefSummaryMetrics(
  brief: CreatorBrief
): CreatorBriefSummaryMetrics {
  const mainTopic = brief.topicAndCore.mainTopic?.trim() || '';
  const workingTitle = brief.topicAndCore.workingTitle?.trim() || '';
  const hasTopic = Boolean(mainTopic || workingTitle);

  const hasCoreDirection = Boolean(
    brief.topicAndCore.coreMessage?.trim() ||
      brief.topicAndCore.angle?.trim() ||
      brief.topicAndCore.contentGoal?.trim()
  );

  const orderedPoints = getOrderedDiscussionPoints(
    brief.keyPoints.points || [],
    brief.keyPoints.discussionOrder || []
  );
  const pointsCount = orderedPoints.length;
  const expandCount = sanitizeListEntries(brief.keyPoints.pointsToExpand || []).length;
  const omitCount = sanitizeListEntries(brief.keyPoints.pointsToOmit || []).length;

  const factsAndExamplesCount =
    sanitizeListEntries(brief.keyPoints.factsAndNumbers || []).length +
    sanitizeListEntries(brief.keyPoints.supportingExamples || []).length +
    sanitizeListEntries(brief.keyPoints.relevantQuotes || []).length;

  const hasAudienceProfile = Boolean(
    brief.targetAudience.knowledgeLevel?.trim() ||
      brief.targetAudience.ageRange?.trim() ||
      brief.targetAudience.audienceSituation?.trim() ||
      brief.targetAudience.expectedOutcome?.trim() ||
      sanitizeListEntries(brief.targetAudience.mainProblems || []).length > 0 ||
      sanitizeListEntries(brief.targetAudience.needs || []).length > 0
  );

  const warningCount =
    sanitizeListEntries(brief.inputSummary.conflictWarnings || []).length +
    sanitizeListEntries(brief.inputSummary.lowRelevanceWarnings || []).length +
    sanitizeListEntries(brief.inputSummary.failedSources || []).length;

  const unverifiedCount = sanitizeListEntries(
    brief.keyPoints.unverifiedMarkers || []
  ).length;

  const audienceBits = [
    brief.targetAudience.knowledgeLevel?.trim(),
    brief.targetAudience.ageRange?.trim(),
    brief.targetAudience.gender?.trim(),
  ].filter(Boolean);
  const audienceSummaryLine =
    audienceBits.length > 0
      ? audienceBits.join(' · ')
      : brief.targetAudience.audienceSituation?.trim() || 'Belum ditentukan';

  let readinessText = 'Isi Judul Kerja atau Topik Utama untuk melanjutkan.';
  if (hasTopic) {
    const readyParts: string[] = [];
    if (pointsCount > 0) readyParts.push(`${pointsCount} poin`);
    if (hasCoreDirection) readyParts.push('arah narasi siap');
    if (hasAudienceProfile) readyParts.push('audiens terpetakan');
    readinessText =
      readyParts.length > 0
        ? `Brief siap: ${readyParts.join(' · ')}`
        : 'Brief siap dilanjutkan ke pengaturan skrip.';
  }

  return {
    hasTopic,
    hasCoreDirection,
    pointsCount,
    expandCount,
    omitCount,
    factsAndExamplesCount,
    hasAudienceProfile,
    warningCount,
    unverifiedCount,
    audienceSummaryLine,
    readinessText,
  };
}
