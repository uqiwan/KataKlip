import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultCreatorBrief } from './creatorHelpers.ts';
import {
  addUniqueListEntry,
  getCreatorBriefSummaryMetrics,
  getOrderedDiscussionPoints,
  getPointPriorityStatus,
  moveListEntry,
  removeDiscussionPointAt,
  renameDiscussionPoint,
  setPointPriorityStatus,
} from './creatorBriefUiHelpers.ts';

test('getOrderedDiscussionPoints merges discussionOrder with any missing points without duplicates', () => {
  const ordered = getOrderedDiscussionPoints(
    ['Hook masalah', 'Studi kasus', 'Langkah praktis'],
    ['Studi kasus', 'Hook masalah']
  );
  assert.deepEqual(ordered, ['Studi kasus', 'Hook masalah', 'Langkah praktis']);
});

test('setPointPriorityStatus toggles expand and omit mutually exclusively', () => {
  const brief = createDefaultCreatorBrief();
  brief.keyPoints.points = ['Poin A', 'Poin B'];

  let next = setPointPriorityStatus(brief.keyPoints, 'Poin A', 'expand');
  assert.equal(getPointPriorityStatus('Poin A', next.pointsToExpand, next.pointsToOmit), 'expand');
  assert.deepEqual(next.pointsToExpand, ['Poin A']);
  assert.deepEqual(next.pointsToOmit, []);

  next = setPointPriorityStatus(next, 'Poin A', 'omit');
  assert.equal(getPointPriorityStatus('Poin A', next.pointsToExpand, next.pointsToOmit), 'omit');
  assert.deepEqual(next.pointsToExpand, []);
  assert.deepEqual(next.pointsToOmit, ['Poin A']);

  next = setPointPriorityStatus(next, 'Poin A', 'normal');
  assert.equal(getPointPriorityStatus('Poin A', next.pointsToExpand, next.pointsToOmit), 'normal');
  assert.deepEqual(next.pointsToExpand, []);
  assert.deepEqual(next.pointsToOmit, []);
});

test('moveListEntry, renameDiscussionPoint, and removeDiscussionPointAt keep discussionOrder and priority tags synced', () => {
  const brief = createDefaultCreatorBrief();
  brief.keyPoints.points = ['Poin 1', 'Poin 2', 'Poin 3'];
  brief.keyPoints.discussionOrder = ['Poin 1', 'Poin 2', 'Poin 3'];
  brief.keyPoints.pointsToExpand = ['Poin 2'];

  const reordered = moveListEntry(brief.keyPoints.discussionOrder, 1, -1);
  assert.deepEqual(reordered, ['Poin 2', 'Poin 1', 'Poin 3']);

  const renamed = renameDiscussionPoint(
    brief.keyPoints,
    'Poin 2',
    'Poin 2 (Revisi)',
    brief.keyPoints.discussionOrder,
    1
  );
  assert.deepEqual(renamed.pointsToExpand, ['Poin 2 (Revisi)']);
  assert.deepEqual(renamed.discussionOrder, ['Poin 1', 'Poin 2 (Revisi)', 'Poin 3']);

  const afterRemove = removeDiscussionPointAt(renamed, renamed.discussionOrder, 1);
  assert.deepEqual(afterRemove.discussionOrder, ['Poin 1', 'Poin 3']);
  assert.deepEqual(afterRemove.pointsToExpand, []);
});

test('addUniqueListEntry ignores duplicates case-insensitively', () => {
  const list = ['Produktivitas'];
  assert.deepEqual(addUniqueListEntry(list, 'produktivitas'), ['Produktivitas']);
  assert.deepEqual(addUniqueListEntry(list, 'Fokus Kerja'), ['Produktivitas', 'Fokus Kerja']);
});

test('getCreatorBriefSummaryMetrics computes readiness and warning counters cleanly', () => {
  const brief = createDefaultCreatorBrief();
  let metrics = getCreatorBriefSummaryMetrics(brief);
  assert.equal(metrics.hasTopic, false);
  assert.match(metrics.readinessText, /Isi Judul Kerja atau Topik Utama/);

  brief.topicAndCore.workingTitle = 'Cara Kerja 90 Menit';
  brief.topicAndCore.angle = 'Praktik langsung';
  brief.keyPoints.points = ['Blok fokus', 'Matikan notifikasi'];
  brief.keyPoints.pointsToExpand = ['Blok fokus'];
  brief.targetAudience.knowledgeLevel = 'Pemula';
  brief.targetAudience.ageRange = '25–34 tahun';
  brief.inputSummary.conflictWarnings = ['Perbedaan durasi antar sumber'];

  metrics = getCreatorBriefSummaryMetrics(brief);
  assert.equal(metrics.hasTopic, true);
  assert.equal(metrics.hasCoreDirection, true);
  assert.equal(metrics.pointsCount, 2);
  assert.equal(metrics.expandCount, 1);
  assert.equal(metrics.warningCount, 1);
  assert.equal(metrics.audienceSummaryLine, 'Pemula · 25–34 tahun');
  assert.match(metrics.readinessText, /Brief siap: 2 poin · arah narasi siap · audiens terpetakan/);
});
