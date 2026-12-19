/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCleanCreatorNarration,
  calculateCreatorWordTargets,
  combineCreatorSourcesContext,
  createDefaultCreatorScriptSettings,
  createEmptyCreatorProject,
  createTextSourceFromDraft,
  creatorScriptVersionToScriptItem,
  deleteCreatorProject,
  detectUrlPlatform,
  duplicateCreatorProject,
  getIncompleteCreatorProjects,
  CREATOR_DURATION_OPTIONS,
  isAbortError,
  isCreatorProjectUnfinished,
  normalizeCreatorDurationPreset,
  normalizeCreatorProject,
  reconcileSavedCreatorProjects,
  renameCreatorProject,
  resolveCreatorGenerationProgress,
  sortCreatorSourcesNewestFirst,
  stripCreatorNonSpokenMarkup,
  toggleCreatorAccordionSection,
  upsertCreatorProject,
  validateCreatorUrl,
} from './creatorHelpers.ts';
import type { CreatorInputSource, CreatorScriptVersion } from '../types/creator.ts';

test('calculateCreatorWordTargets computes words from duration, WPM (130 normal), and speaking ratio', () => {
  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.durationPreset = 60;
  settings.foundation.wpmPreset = 'normal'; // 130 WPM
  settings.foundation.speakingRatio = 1.0;

  const targets = calculateCreatorWordTargets(settings.foundation);
  assert.equal(targets.targetDurationSeconds, 60);
  assert.equal(targets.wpm, 130);
  assert.equal(targets.estimatedWords, 130);
  assert.ok(targets.minWords < targets.estimatedWords);
  assert.ok(targets.maxWords > targets.estimatedWords);

  // 10 menit = 1300 kata, 20 menit = 2600 kata at 130 WPM
  settings.foundation.durationPreset = 600;
  assert.equal(calculateCreatorWordTargets(settings.foundation).estimatedWords, 1300);
  settings.foundation.durationPreset = 1200;
  assert.equal(calculateCreatorWordTargets(settings.foundation).estimatedWords, 2600);
});

test('calculateCreatorWordTargets respects custom duration and custom WPM bounds', () => {
  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.durationPreset = 'custom';
  settings.foundation.customDurationSeconds = 120;
  settings.foundation.wpmPreset = 'custom';
  settings.foundation.customWpm = 150;
  settings.foundation.speakingRatio = 0.8;

  const targets = calculateCreatorWordTargets(settings.foundation);
  // 120s * 0.8 = 96s = 1.6m * 150 WPM = 240 words
  assert.equal(targets.effectiveSpeakingSeconds, 96);
  assert.equal(targets.estimatedWords, 240);
});

test('validateCreatorUrl validates and normalizes URLs properly', () => {
  assert.equal(validateCreatorUrl('').valid, false);
  assert.equal(validateCreatorUrl('not-a-domain').valid, false);
  const ok = validateCreatorUrl('youtube.com/watch?v=abc123');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedUrl, 'https://youtube.com/watch?v=abc123');
  assert.equal(detectUrlPlatform(ok.normalizedUrl!), 'YouTube');
});

test('combineCreatorSourcesContext isolates failed sources and keeps valid/attention sources', () => {
  const sources: CreatorInputSource[] = [
    {
      id: 's1',
      type: 'text',
      sourceName: 'Ide Utama',
      extractedContent: 'Cara mengatur keuangan bulanan anak muda',
      status: 'success',
      createdAt: 1000,
    },
    {
      id: 's2',
      type: 'url',
      sourceName: 'Link Gagal',
      extractedContent: '',
      status: 'error',
      errorMessage: 'Login required',
      createdAt: 1001,
    },
    {
      id: 's3',
      type: 'url',
      sourceName: 'YouTube Metadata',
      extractedContent: 'Judul video: Tips Hemat Gaji UMR',
      status: 'attention',
      createdAt: 1002,
      metadata: {
        limitations: 'Hanya judul dan metadata yang berhasil diambil',
      },
    },
  ];

  const combined = combineCreatorSourcesContext(sources);
  assert.equal(combined.validSources.length, 2);
  assert.equal(combined.failedSources.length, 1);
  assert.ok(combined.combinedText.includes('Cara mengatur keuangan bulanan anak muda'));
  assert.ok(combined.combinedText.includes('Tips Hemat Gaji UMR'));
  assert.ok(!combined.combinedText.includes('Link Gagal'));
});

test('creatorScriptVersionToScriptItem maps ONLY clean spoken narration to teleprompter', () => {
  const version: CreatorScriptVersion = {
    id: 'ver-1',
    versionNumber: 1,
    title: 'Cara Hemat Gaji Pertama',
    narration: 'Banyak orang mengira menabung harus tunggu gaji besar.\n\nPadahal kuncinya ada di pembagian pos sejak hari pertama.',
    segments: [
      {
        segmentNumber: 1,
        segmentName: 'HOOK',
        timeRange: '0-5 detik',
        narration: 'Banyak orang mengira menabung harus tunggu gaji besar.',
        visualNote: 'Close-up kamera sambil pegang buku catatan',
        overlayText: 'Gaji Pertama Langsung Habis?',
        audioNote: 'BGM lo-fi pelan',
      },
      {
        segmentNumber: 2,
        segmentName: 'ISI',
        timeRange: '5-20 detik',
        narration: 'Padahal kuncinya ada di pembagian pos sejak hari pertama.',
        visualNote: 'Tampilkan B-roll aplikasi pencatatan',
        overlayText: 'Atur Pos Hari Pertama',
        audioNote: 'SFX whoosh ringan',
      },
    ],
    cta: 'Simpan video ini biar nggak lupa.',
    references: ['Laporan Literasi Keuangan OJK 2024'],
    accuracyNotes: {
      sourceFacts: ['Data survei 2024'],
      interpretationsOrOpinions: [],
      unverifiedClaims: [],
      limitations: [],
    },
    outputMode: 'with_production_notes',
    wordCount: 19,
    estimatedDurationSeconds: 10,
    createdAt: 2000,
  };

  assert.equal(
    buildCleanCreatorNarration(version),
    'Banyak orang mengira menabung harus tunggu gaji besar.\n\nPadahal kuncinya ada di pembagian pos sejak hari pertama.'
  );

  const scriptItem = creatorScriptVersionToScriptItem(version);
  assert.equal(scriptItem.title, 'Cara Hemat Gaji Pertama');
  assert.ok(!scriptItem.voiceoverOnly.includes('Close-up kamera'));
  assert.ok(!scriptItem.voiceoverOnly.includes('BGM lo-fi'));
  assert.ok(!scriptItem.voiceoverOnly.includes('Laporan Literasi Keuangan'));
  assert.equal(scriptItem.segments[0].spokenDialogue, 'Banyak orang mengira menabung harus tunggu gaji besar.');
  assert.equal(scriptItem.hookOverlayText, 'Gaji Pertama Langsung Habis?');

  const withSeoAndCaption: CreatorScriptVersion = {
    ...version,
    hookOverlayText: 'Hook Utama Overlay',
    socialCaption: 'Caption siap posting #edukasi',
  };
  const mappedCustom = creatorScriptVersionToScriptItem(withSeoAndCaption);
  assert.equal(mappedCustom.hookOverlayText, 'Hook Utama Overlay');
  assert.equal(mappedCustom.socialCaption, 'Caption siap posting #edukasi');
  assert.ok(!mappedCustom.voiceoverOnly.includes('Caption siap posting'));

  const withSeoFallback: CreatorScriptVersion = {
    ...version,
    seoMetadata: {
      primaryKeyword: 'hemat gaji',
      secondaryKeywords: ['kelola gaji'],
      videoTitle: 'Cara Atur Gaji Pertama',
      videoDescription: 'Trik simpel membagi gaji sejak hari pertama.',
      hashtags: ['#keuangan', '#gaji'],
      searchPhrases: [],
      keywordPlacementTips: [],
      trendDisclaimer: '',
    },
  };
  const mappedSeo = creatorScriptVersionToScriptItem(withSeoFallback);
  assert.ok(mappedSeo.socialCaption?.includes('Cara Atur Gaji Pertama'));
  assert.ok(mappedSeo.socialCaption?.includes('#keuangan #gaji'));
});

test('creator project CRUD helpers upsert, duplicate, rename, and delete cleanly', () => {
  const p1 = createEmptyCreatorProject('Proyek Pertama');
  let list = upsertCreatorProject([], p1);
  assert.equal(list.length, 1);

  const dup = duplicateCreatorProject(p1);
  assert.notEqual(dup.projectId, p1.projectId);
  assert.ok(dup.projectName.includes('(Salinan)'));
  list = upsertCreatorProject(list, dup);
  assert.equal(list.length, 2);

  list = renameCreatorProject(list, p1.projectId, 'Proyek Revisi');
  assert.equal(list.find((x) => x.projectId === p1.projectId)?.projectName, 'Proyek Revisi');

  list = deleteCreatorProject(list, dup.projectId);
  assert.equal(list.length, 1);
  assert.equal(list[0].projectId, p1.projectId);
});

test('stripCreatorNonSpokenMarkup strips B-ROLL, VISUAL, SFX, and segment headers from pure narration', () => {
  const dirty = `### SEGMEN 1: HOOK (0-10d)
[B-ROLL: orang bekerja di depan laptop]
Pernah merasa penghasilan habis sebelum tanggal tua?
**Visual:** Close up buku catatan
(Pause 1 detik)
Kuncinya bukan sekadar menahan jajan, tapi mengatur alur kas sejak hari pertama gajian. [SFX: whoosh]`;

  const clean = stripCreatorNonSpokenMarkup(dirty);
  assert.ok(!clean.includes('B-ROLL'));
  assert.ok(!clean.includes('SEGMEN 1'));
  assert.ok(!clean.includes('Visual:'));
  assert.ok(!clean.includes('SFX'));
  assert.ok(clean.includes('Pernah merasa penghasilan habis sebelum tanggal tua?'));
  assert.ok(clean.includes('mengatur alur kas sejak hari pertama gajian.'));
});

test('sortCreatorSourcesNewestFirst orders newest createdAt first without mutating original array', () => {
  const sOld: CreatorInputSource = {
    id: 'old',
    type: 'text',
    sourceName: 'Lama',
    extractedContent: 'isi lama',
    status: 'success',
    createdAt: 1000,
  };
  const sMid: CreatorInputSource = {
    id: 'mid',
    type: 'text',
    sourceName: 'Sedang',
    extractedContent: 'isi sedang',
    status: 'success',
    createdAt: 2000,
  };
  const sNew: CreatorInputSource = {
    id: 'new',
    type: 'text',
    sourceName: 'Baru',
    extractedContent: 'isi baru',
    status: 'success',
    createdAt: 3000,
  };

  const original = [sOld, sNew, sMid];
  const sorted = sortCreatorSourcesNewestFirst(original);
  assert.deepEqual(sorted.map((s) => s.id), ['new', 'mid', 'old']);
  assert.deepEqual(original.map((s) => s.id), ['old', 'new', 'mid']);
});

test('unfinished vs finished creator project filtering keeps only incomplete drafts in Proyek Tersimpan', () => {
  const emptyDraft = createEmptyCreatorProject();
  assert.equal(isCreatorProjectUnfinished(emptyDraft), false);

  const unfinishedWithSource = {
    ...createEmptyCreatorProject('Draft Ide AI'),
    updatedAt: 5000,
    inputSources: [
      {
        id: 'src-1',
        type: 'text' as const,
        sourceName: 'Ide',
        extractedContent: 'materi',
        status: 'success' as const,
        createdAt: 5000,
      },
    ],
  };
  assert.equal(isCreatorProjectUnfinished(unfinishedWithSource), true);

  const finishedProject = {
    ...createEmptyCreatorProject('Sudah Selesai'),
    updatedAt: 9000,
    scriptVersions: [
      {
        id: 'v1',
        versionNumber: 1,
        title: 'Final',
        narration: 'halo dunia',
        segments: [],
        cta: '',
        references: [],
        accuracyNotes: { sourceFacts: [], interpretationsOrOpinions: [], unverifiedClaims: [], limitations: [] },
        outputMode: 'narration_only' as const,
        wordCount: 2,
        estimatedDurationSeconds: 5,
        createdAt: 9000,
      },
    ],
  };
  assert.equal(isCreatorProjectUnfinished(finishedProject), false);

  const olderDraft = {
    ...createEmptyCreatorProject('Draft Lama'),
    updatedAt: 3000,
    isBriefApproved: true,
  };

  const filtered = getIncompleteCreatorProjects([olderDraft, finishedProject, unfinishedWithSource]);
  assert.deepEqual(filtered.map((p) => p.projectId), [unfinishedWithSource.projectId, olderDraft.projectId]);
});

test('resolveCreatorGenerationProgress scales 0% to 100% smoothly and isAbortError detects aborts', () => {
  const start = resolveCreatorGenerationProgress({ elapsedMs: 0, targetDurationSeconds: 60, isFinishing: false });
  assert.equal(start.percent, 0);
  assert.equal(start.stageIndex, 0);

  const mid = resolveCreatorGenerationProgress({ elapsedMs: 7000, targetDurationSeconds: 60, isFinishing: false });
  assert.ok(mid.percent > 20 && mid.percent < 90);

  const cap = resolveCreatorGenerationProgress({ elapsedMs: 500000, targetDurationSeconds: 60, isFinishing: false });
  assert.ok(cap.percent <= 98);

  const done = resolveCreatorGenerationProgress({ elapsedMs: 5000, targetDurationSeconds: 60, isFinishing: true });
  assert.equal(done.percent, 100);
  assert.equal(done.stageIndex, 3);

  const abortErr = new Error('The user aborted a request.');
  abortErr.name = 'AbortError';
  assert.equal(isAbortError(abortErr), true);
  assert.equal(isAbortError(new Error('Network failed')), false);
});

test('toggleCreatorAccordionSection enforces default closed and single open menu at a time', () => {
  let state: 'savedProjects' | 'history' | null = null;
  state = toggleCreatorAccordionSection(state, 'savedProjects');
  assert.equal(state, 'savedProjects');
  // Clicking the other section automatically hides the previously open section
  state = toggleCreatorAccordionSection(state, 'history');
  assert.equal(state, 'history');
  // Clicking the currently open section hides it
  state = toggleCreatorAccordionSection(state, 'history');
  assert.equal(state, null);
});

test('reconcileSavedCreatorProjects keeps unfinished drafts and removes completed projects', () => {
  const draft = {
    ...createEmptyCreatorProject('Draft Belum Selesai'),
    inputSources: [
      createTextSourceFromDraft({
        text: 'Catatan konten edukasi finansial',
        goal: 'Buat skrip dari ide',
        createdAt: 1000,
      }),
    ],
  };

  let saved = reconcileSavedCreatorProjects([], draft);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].projectId, draft.projectId);

  // Empty untouched project does not pollute saved projects
  const empty = createEmptyCreatorProject();
  saved = reconcileSavedCreatorProjects(saved, empty);
  assert.equal(saved.length, 1);

  // Once scriptVersions has a completed script, remove from unfinished saved projects
  const completed = {
    ...draft,
    scriptVersions: [
      {
        id: 'v1',
        versionNumber: 1,
        title: 'Skrip Selesai',
        narration: 'Ini narasi lengkap',
        segments: [],
        cta: '',
        references: [],
        accuracyNotes: { sourceFacts: [], interpretationsOrOpinions: [], unverifiedClaims: [], limitations: [] },
        outputMode: 'narration_only' as const,
        wordCount: 3,
        estimatedDurationSeconds: 5,
        createdAt: 2000,
      },
    ],
  };

  saved = reconcileSavedCreatorProjects(saved, completed);
  assert.equal(saved.length, 0);
});

test('normalizeCreatorProject fills missing nested brief and scriptSettings sub-objects safely', () => {
  const partial = {
    projectId: 'legacy-1',
    mode: 'creator',
    projectName: 'Proyek Lama',
    currentStep: 3,
    scriptSettings: {
      foundation: {
        platform: 'YouTube',
      },
    },
  };
  const normalized = normalizeCreatorProject(partial);
  assert.ok(normalized);
  assert.equal(normalized.scriptSettings.foundation.platform, 'YouTube');
  assert.equal(normalized.scriptSettings.productionSupport.sponsorEnabled, false);
  assert.equal(normalized.scriptSettings.hookAndRetention.structure, 'Problem–Solution');
  assert.equal(normalized.brief.categoryAndNiche.category, 'Umum');
  assert.equal(normalizeCreatorProject({ projectId: 'x', mode: 'affiliate' }), null);
});

test('CREATOR_DURATION_OPTIONS excludes 15s, 45s, 90s, and 5m while legacy projects migrate cleanly', () => {
  const values = CREATOR_DURATION_OPTIONS.map((o) => o.value);
  assert.deepEqual(values, [30, 60, 180, 480, 600, 900, 1200, 'custom']);
  for (const removed of [15, 45, 90, 300] as const) {
    assert.ok(!values.includes(removed), `Expected ${removed}s to be removed from CREATOR_DURATION_OPTIONS`);
    const migrated = normalizeCreatorDurationPreset(removed, 60);
    assert.equal(migrated.durationPreset, 'custom');
    assert.equal(migrated.customDurationSeconds, removed);
  }

  const legacyProj = normalizeCreatorProject({
    projectId: 'legacy-dur',
    mode: 'creator',
    scriptSettings: {
      foundation: {
        durationPreset: 300,
      },
    },
  });
  assert.ok(legacyProj);
  assert.equal(legacyProj.scriptSettings.foundation.durationPreset, 'custom');
  assert.equal(legacyProj.scriptSettings.foundation.customDurationSeconds, 300);
});



