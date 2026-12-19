/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AUDIO_PREFERENCES,
  DEFAULT_DISCIPLINE_PREFERENCES,
  FOCUS_MICRO_ACTIONS,
  STRICT_TIME_BLOCKS,
  addMinutesToTimeStr,
  buildViewsLineSeries,
  collectLinkableScripts,
  computeEvaluasiStats,
  computeHabitStreak,
  computeTimeDurationMinutes,
  evaluateCampaignPerformance,
  findNextAvailableTimeBlock,
  formatCompactMetricNumber,
  formatDurationId,
  formatTimeBlock,
  generateMorningBlueprintBlocks,
  getLocalDateKey,
  getMicroActionForCategory,
  getScheduleDateStrip,
  parseTimeBlock,
  sanitizeFirestoreDocId,
  shiftDateKey,
  toPrdIntegrationJson,
} from './focusFlowHelpers.ts';
import type { FocusHabitSummary, FocusScheduleTask } from '../types/focusFlow.ts';

test('STRICT_TIME_BLOCKS covers 16 strict 1-hour blocks from 07:00 to 23:00', () => {
  assert.equal(STRICT_TIME_BLOCKS.length, 16);
  assert.equal(STRICT_TIME_BLOCKS[0], '07:00 - 08:00');
  assert.equal(STRICT_TIME_BLOCKS[15], '22:00 - 23:00');
});

test('computeHabitStreak counts consecutive completed days up to reference date', () => {
  const ref = new Date('2026-05-10T12:00:00');
  const habits: FocusHabitSummary[] = [
    { dateKey: '2026-05-10', completed_blocks: 2, completed_focus_minutes: 50, habit_streak_count: 3, updatedAt: '' },
    { dateKey: '2026-05-09', completed_blocks: 1, completed_focus_minutes: 25, habit_streak_count: 2, updatedAt: '' },
    { dateKey: '2026-05-08', completed_blocks: 1, completed_focus_minutes: 25, habit_streak_count: 1, updatedAt: '' },
    { dateKey: '2026-05-06', completed_blocks: 1, completed_focus_minutes: 25, habit_streak_count: 1, updatedAt: '' },
  ];
  assert.equal(computeHabitStreak(habits, ref), 3);
});

test('findNextAvailableTimeBlock avoids already scheduled slots on same date', () => {
  const dateKey = getLocalDateKey(new Date('2026-05-10T10:00:00'));
  const tasks: FocusScheduleTask[] = STRICT_TIME_BLOCKS.slice(0, 15).map((slot, idx) => ({
    schedule_id: `sched_${idx}`,
    content_id: `c_${idx}`,
    product_title: 'Test',
    task_category: 'produksi_batch',
    scheduled_date: dateKey,
    time_block: slot,
    kanban_status: 'todo',
    focus_session_status: 'idle',
    habit_streak_count: 0,
    createdAt: '',
    updatedAt: '',
  }));
  assert.equal(findNextAvailableTimeBlock(tasks, dateKey), '22:00 - 23:00');
});

test('evaluateCampaignPerformance classifies winning vs underperforming campaigns', () => {
  const winningTask: FocusScheduleTask = {
    schedule_id: 's1',
    content_id: 'c1',
    product_title: 'Serum Vitamin C',
    task_category: 'edit_publish',
    scheduled_date: '2026-05-10',
    time_block: '09:00 - 10:00',
    kanban_status: 'done',
    focus_session_status: 'completed',
    habit_streak_count: 4,
    analytics_integration: {
      platform: 'tiktok',
      last_synced: '2026-05-10T10:00:00Z',
      metrics: { views: 12000, engagement_rate: 5.4, conversion_clicks: 140 },
    },
    createdAt: '',
    updatedAt: '',
  };

  const weakTask: FocusScheduleTask = {
    ...winningTask,
    schedule_id: 's2',
    analytics_integration: {
      platform: 'instagram',
      last_synced: '2026-05-10T10:00:00Z',
      metrics: { views: 800, engagement_rate: 0.7, conversion_clicks: 1 },
    },
  };

  assert.equal(evaluateCampaignPerformance(winningTask)?.recommendation, 'maintain');
  assert.equal(evaluateCampaignPerformance(weakTask)?.recommendation, 'stop');

  const prdJson = toPrdIntegrationJson(winningTask);
  assert.equal(prdJson.schedule_id, 's1');
  assert.equal(prdJson.analytics_integration.platform, 'tiktok');
  assert.equal(prdJson.analytics_integration.metrics.conversion_clicks, 140);
});

test('collectLinkableScripts merges Affiliator and Kreator scripts without duplicates', () => {
  const result = collectLinkableScripts({
    activeAffiliateScripts: [
      {
        id: 'aff-1',
        title: 'Skrip A',
        angle: 'PAS',
        persona: 'Umum',
        differentiator: '',
        hookType: 'Pain',
        triggers: [],
        estimatedDurationSeconds: 30,
        spokenWordCount: 50,
        durationStatus: 'ok',
        segments: [],
        voiceoverOnly: 'Halo ini skrip A',
        qualityChecklist: [],
        warnings: [],
      },
    ],
    activeProductName: 'Produk A',
    affiliateHistory: [],
    creatorHistory: [
      {
        id: 'cre-1',
        timestamp: Date.now(),
        title: 'Konten Edukasi',
        category: 'Edukasi',
        scriptCount: 1,
        project: {
          projectId: 'proj-1',
          projectName: 'Konten Edukasi',
          mode: 'creator',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          currentStep: 4,
          isBriefApproved: true,
          inputSources: [],
          extractedContent: '',
          analysisResult: null,
          brief: {} as any,
          scriptSettings: {} as any,
          scriptVersions: [
            {
              id: 'ver-1',
              versionNumber: 1,
              title: 'Konten Edukasi',
              narration: 'Materi edukasi',
              segments: [],
              cta: '',
              references: [],
              accuracyNotes: {
                sourceFacts: [],
                interpretationsOrOpinions: [],
                unverifiedClaims: [],
                limitations: [],
              },
              outputMode: 'narration_only',
              wordCount: 2,
              estimatedDurationSeconds: 60,
              createdAt: Date.now(),
            },
          ],
          selectedScriptVersionId: 'ver-1',
          finalNarration: 'Materi edukasi',
          productionNotes: '',
          references: [],
        },
      },
    ],
  });

  assert.equal(result.length, 2);
  assert.equal(sanitizeFirestoreDocId('a b/c'), 'a_b_c');
});

test('flexible schedule time helpers parse, format, add minutes, and compute durations accurately', () => {
  assert.deepEqual(parseTimeBlock('08:15 - 09:45'), {
    start: '08:15',
    end: '09:45',
    durationMinutes: 90,
  });
  assert.equal(formatTimeBlock('08:05', '09:35'), '08:05 - 09:35');

  assert.equal(computeTimeDurationMinutes('09:00', '09:30'), 30);
  assert.equal(computeTimeDurationMinutes('09:00', '09:45'), 45);
  assert.equal(computeTimeDurationMinutes('09:15', '10:45'), 90);
  assert.equal(computeTimeDurationMinutes('13:00', '15:00'), 120);
  assert.ok(computeTimeDurationMinutes('22:00', '21:00') <= 0);
  assert.equal(computeTimeDurationMinutes('10:00', '10:00'), 0);

  assert.equal(formatDurationId(30), '30 menit');
  assert.equal(formatDurationId(60), '1 jam');
  assert.equal(formatDurationId(90), '1 jam 30 menit');
  assert.equal(formatDurationId(120), '2 jam');

  assert.equal(addMinutesToTimeStr('08:30', 45), '09:15');
  assert.equal(addMinutesToTimeStr('23:30', 60), '23:59');
});

test('collectLinkableScripts shows 1 item per history entry even when each history has 4 script variations', () => {
  const makeScript = (id: string, title: string) => ({
    id,
    title,
    angle: 'PAS',
    persona: 'Umum',
    differentiator: '',
    hookType: 'Pain',
    triggers: [],
    estimatedDurationSeconds: 30,
    spokenWordCount: 40,
    durationStatus: 'ok' as const,
    segments: [],
    voiceoverOnly: `VO ${title}`,
    qualityChecklist: [],
    warnings: [],
  });

  const result = collectLinkableScripts({
    activeProductName: 'Serum Glow',
    activeAffiliateScripts: [
      makeScript('s-1', 'Konsep 1'),
      makeScript('s-2', 'Konsep 2'),
      makeScript('s-3', 'Konsep 3'),
      makeScript('s-4', 'Konsep 4'),
    ],
    affiliateHistory: [
      {
        id: 'hist-1',
        timestamp: Date.now(),
        productName: 'Serum Glow',
        category: 'Skincare',
        scriptCount: 4,
        durationSeconds: 30,
        productBrief: {} as any,
        config: {} as any,
        scripts: [
          makeScript('s-1', 'Konsep 1'),
          makeScript('s-2', 'Konsep 2'),
          makeScript('s-3', 'Konsep 3'),
          makeScript('s-4', 'Konsep 4'),
        ],
      },
      {
        id: 'hist-2',
        timestamp: Date.now() - 1000,
        productName: 'Lampu Belajar',
        category: 'Elektronik',
        scriptCount: 4,
        durationSeconds: 30,
        productBrief: {} as any,
        config: {} as any,
        scripts: [
          makeScript('l-1', 'Hook A'),
          makeScript('l-2', 'Hook B'),
          makeScript('l-3', 'Hook C'),
          makeScript('l-4', 'Hook D'),
        ],
      },
    ],
    creatorHistory: [],
  });

  assert.equal(result.length, 2);
  assert.deepEqual(
    result.map((r) => r.product_title),
    ['Serum Glow', 'Lampu Belajar']
  );
});

test('computeEvaluasiStats and buildViewsLineSeries compute real metrics and empty states accurately', () => {
  const ref = new Date(2026, 11, 8); // 2026-12-08
  const emptyStats = computeEvaluasiStats([], '7d', ref);
  assert.equal(emptyStats.totalViews, 0);
  assert.equal(emptyStats.viewsDeltaPct, null);
  assert.deepEqual(buildViewsLineSeries([], '7d', ref), []);

  const makeSyncedTask = (
    id: string,
    date: string,
    platform: 'tiktok' | 'instagram' | 'youtube',
    views: number,
    er: number,
    clicks: number
  ): FocusScheduleTask => ({
    schedule_id: id,
    content_id: id,
    product_title: `Produk ${id}`,
    task_category: 'produksi_batch',
    scheduled_date: date,
    time_block: '09:00 - 10:00',
    kanban_status: 'done',
    focus_session_status: 'completed',
    habit_streak_count: 1,
    createdAt: `${date}T09:00:00Z`,
    updatedAt: `${date}T10:00:00Z`,
    analytics_integration: {
      platform,
      last_synced: `${date}T10:00:00Z`,
      metrics: { views, engagement_rate: er, conversion_clicks: clicks },
    },
  });

  const tasks: FocusScheduleTask[] = [
    makeSyncedTask('t1', '2026-12-08', 'tiktok', 6000, 5.0, 120),
    makeSyncedTask('t2', '2026-12-07', 'instagram', 4000, 3.0, 80),
    // Previous 7-day window (2026-11-25 .. 2026-12-01)
    makeSyncedTask('t3', '2026-12-01', 'youtube', 5000, 2.0, 100),
  ];

  const stats7d = computeEvaluasiStats(tasks, '7d', ref);
  assert.equal(stats7d.totalViews, 10000);
  assert.equal(stats7d.avgEr, 4.0);
  assert.equal(stats7d.totalClicks, 200);
  assert.equal(stats7d.completedFocusCount, 2);
  assert.equal(stats7d.byPlatform.tiktok, 6000);
  assert.equal(stats7d.byPlatform.instagram, 4000);
  assert.equal(stats7d.byPlatform.youtube, 0);
  assert.equal(stats7d.viewsDeltaPct, 100);
  assert.equal(stats7d.erDeltaPoints, 2.0);
  assert.equal(stats7d.clicksDeltaPct, 100);

  const series7d = buildViewsLineSeries(tasks, '7d', ref);
  assert.equal(series7d.length, 7);
  assert.equal(series7d[5].views, 4000);
  assert.equal(series7d[6].views, 6000);

  const seriesAll = buildViewsLineSeries(tasks, 'all', ref);
  assert.equal(seriesAll.length, 3);
  assert.equal(formatCompactMetricNumber(6200), '6,2 rb');
  assert.equal(formatCompactMetricNumber(1200000), '1,2 jt');
});

test('shiftDateKey and getScheduleDateStrip generate accurate 7-day navigation strip', () => {
  assert.equal(shiftDateKey('2026-12-08', -1), '2026-12-07');
  assert.equal(shiftDateKey('2026-12-08', 1), '2026-12-09');
  assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01');

  const strip = getScheduleDateStrip('2026-12-08', '2026-12-08');
  assert.equal(strip.length, 7);
  assert.equal(strip[0].dateKey, '2026-12-05');
  assert.equal(strip[3].dateKey, '2026-12-08');
  assert.equal(strip[3].isToday, true);
  assert.equal(strip[6].dateKey, '2026-12-11');
  assert.equal(strip[6].isToday, false);
});

test('DEFAULT_AUDIO_PREFERENCES enables clock tick and process completion audio by default', () => {
  assert.equal(DEFAULT_AUDIO_PREFERENCES.enabled, true);
  assert.equal(DEFAULT_AUDIO_PREFERENCES.tickEnabled, true);
  assert.equal(DEFAULT_AUDIO_PREFERENCES.processCompletionToneEnabled, true);
  assert.equal(DEFAULT_AUDIO_PREFERENCES.completionToneEnabled, true);
});

test('generateMorningBlueprintBlocks creates 4 ordered non-overlapping morning affiliate blocks with breaks', () => {
  const standar = generateMorningBlueprintBlocks('08:00', 'standar');
  assert.equal(standar.length, 4);
  assert.deepEqual(
    standar.map((b) => b.task_category),
    ['riset', 'produksi_batch', 'rekam_teleprompter', 'edit_publish']
  );
  assert.equal(standar[0].time_block, '08:00 - 08:25');
  assert.equal(standar[1].time_block, '08:30 - 09:00');
  assert.equal(standar[2].time_block, '09:10 - 09:50');
  assert.equal(standar[3].time_block, '10:00 - 10:45');

  const ringan = generateMorningBlueprintBlocks('07:30', 'ringan');
  assert.equal(ringan[0].time_block, '07:30 - 07:45');
  assert.equal(ringan[0].focus_duration_minutes, 15);

  const intensif = generateMorningBlueprintBlocks('09:00', 'intensif');
  assert.ok(intensif[3].focus_duration_minutes > standar[3].focus_duration_minutes);
});

test('FOCUS_MICRO_ACTIONS and DEFAULT_DISCIPLINE_PREFERENCES provide actionable 5-min steps and safe defaults', () => {
  assert.equal(DEFAULT_DISCIPLINE_PREFERENCES.autoDndEnabled, true);
  assert.equal(DEFAULT_DISCIPLINE_PREFERENCES.autoFloatingWindowEnabled, true);
  assert.equal(DEFAULT_DISCIPLINE_PREFERENCES.autoTunnelModeEnabled, true);
  assert.equal(getMicroActionForCategory('rekam_teleprompter').shortcutTarget, 'teleprompter');
  assert.equal(getMicroActionForCategory('edit_publish').shortcutTarget, 'clipcut');
  assert.equal(getMicroActionForCategory(undefined).shortcutTarget, 'studio');
  assert.ok(FOCUS_MICRO_ACTIONS.riset.fiveMinStep.length > 10);
});
