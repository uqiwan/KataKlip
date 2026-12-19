/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CREATOR_ENGINE_ID,
  CREATOR_EXPANSION_SYSTEM_PROMPT,
  CREATOR_OUTLINE_SYSTEM_PROMPT,
  CREATOR_SCRIPT_WRITER_SYSTEM_PROMPT,
  CREATOR_SHORT_COMBINED_SYSTEM_PROMPT,
  allocateWordBudgetsForCount,
  computeAdaptiveSegmentCount,
  detectMultiVariationLeak,
  groupOutlineIntoWritingBatches,
  rebalanceOutlineSegments,
  runCreatorScriptEnginePipeline,
  validateCreatorScriptOutput,
  type CreatorAiExecutor,
} from './creatorScriptEngine.ts';
import {
  calculateCreatorWordTargets,
  createDefaultCreatorBrief,
  createDefaultCreatorScriptSettings,
} from './creatorHelpers.ts';
import { parseCreatorBriefFromRaw } from './creatorBriefHelpers.ts';
import { STATIC_AFFILIATE_SYSTEM_PROMPT, DURATION_WORD_TARGETS } from './constants.ts';
import { getTargetWordsForDuration } from './scriptHelpers.ts';

function repeatSampleWords(wordCount: number, prefix = 'analisis'): string {
  const vocab = [
    prefix,
    'keuangan',
    'harian',
    'yang',
    'terencana',
    'membantu',
    'pekerja',
    'muda',
    'mengatur',
    'anggaran',
    'bulanan',
    'secara',
    'konsisten',
    'tanpa',
    'stres',
    'berlebih.',
  ];
  const out: string[] = [];
  for (let i = 0; i < wordCount; i++) {
    out.push(vocab[i % vocab.length]);
  }
  return out.join(' ');
}

test('Creator Script Engine is decoupled from Affiliate System Prompt & word targets', () => {
  assert.notEqual(CREATOR_OUTLINE_SYSTEM_PROMPT, STATIC_AFFILIATE_SYSTEM_PROMPT);
  assert.notEqual(CREATOR_SCRIPT_WRITER_SYSTEM_PROMPT, STATIC_AFFILIATE_SYSTEM_PROMPT);
  assert.ok(!CREATOR_SCRIPT_WRITER_SYSTEM_PROMPT.includes('keranjang kuning'));

  // Ensure Affiliate Engine short-form targets remain intact
  assert.deepEqual(getTargetWordsForDuration(30), {
    min: DURATION_WORD_TARGETS[30].min,
    max: DURATION_WORD_TARGETS[30].max,
  });
  assert.deepEqual(getTargetWordsForDuration(60), {
    min: DURATION_WORD_TARGETS[60].min,
    max: DURATION_WORD_TARGETS[60].max,
  });
});

test('Adaptive segment count & word budget allocation cover 3m to 20m at 130 WPM accurately', () => {
  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.wpmPreset = 'normal';
  settings.foundation.speakingRatio = 1.0;

  const expectedByDuration: Array<[3 | 5 | 8 | 10 | 15 | 20, number]> = [
    [3, 390],
    [5, 650],
    [8, 1040],
    [10, 1300],
    [15, 1950],
    [20, 2600],
  ];

  for (const [mins, expectedWords] of expectedByDuration) {
    settings.foundation.durationPreset = (mins * 60) as any;
    const targets = calculateCreatorWordTargets(settings.foundation);
    assert.equal(targets.estimatedWords, expectedWords);

    const segCount = computeAdaptiveSegmentCount(targets.targetDurationSeconds, 4);
    const budgets = allocateWordBudgetsForCount(targets.estimatedWords, segCount);
    const total = budgets.reduce((a, b) => a + b, 0);
    assert.equal(total, expectedWords);

    const outline = rebalanceOutlineSegments([], targets, segCount);
    const batches = groupOutlineIntoWritingBatches(outline);
    if (mins >= 8) {
      assert.ok(batches.length >= 2, `Expected multiple sequential batches for ${mins} menit`);
    }
  }
});

test('validateCreatorScriptOutput rejects 2-minute script (~260 words) for 10-minute (1300 word) target', () => {
  const brief = createDefaultCreatorBrief();
  brief.topicAndCore.mainTopic = 'Strategi Investasi Pemula';
  brief.topicAndCore.workingTitle = 'Strategi Investasi Pemula Anti Boncos';

  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.durationPreset = 600; // 10 menit -> 1300 kata
  const wordTargets = calculateCreatorWordTargets(settings.foundation);

  const shortValidation = validateCreatorScriptOutput({
    title: brief.topicAndCore.workingTitle,
    narration: repeatSampleWords(260, 'investasi'),
    segments: [
      {
        segmentNumber: 1,
        segmentName: 'HOOK',
        timeRange: '0-20d',
        narration: repeatSampleWords(60, 'investasi'),
        visualNote: '',
        overlayText: '',
        audioNote: '',
      },
      {
        segmentNumber: 2,
        segmentName: 'ISI',
        timeRange: '20d-120d',
        narration: repeatSampleWords(200, 'investasi'),
        visualNote: '',
        overlayText: '',
        audioNote: '',
      },
    ],
    brief,
    wordTargets,
  });

  assert.equal(shortValidation.status, 'below_target');
  assert.ok(shortValidation.issues.some((i) => i.includes('di bawah rentang target')));

  // Detect multi-variation leakage
  assert.equal(detectMultiVariationLeak('Konsep 1: halo\n\nVersi 2: ini versi lain'), true);
  assert.equal(detectMultiVariationLeak('Ini narasi utuh satu video dari awal sampai akhir.'), false);
});

test('runCreatorScriptEnginePipeline writes 10-min script in batches and expands thin segments automatically', async () => {
  const brief = createDefaultCreatorBrief();
  brief.topicAndCore.mainTopic = 'Manajemen Waktu Kerja Deep Work';
  brief.topicAndCore.workingTitle = 'Cara Fokus Deep Work Tanpa Burnout';
  brief.keyPoints.points = [
    'Kenali penyebab distraksi digital',
    'Terapkan blok waktu 90 menit',
    'Evaluasi energi harian',
  ];

  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.durationPreset = 600; // 10 menit -> 1300 kata @ 130 WPM

  const systemPromptsSeen: string[] = [];
  let expansionTriggered = false;

  const fakeExecutor: CreatorAiExecutor = async (req) => {
    systemPromptsSeen.push(req.systemInstruction);

    // Stage 1: Outline call
    if (req.systemInstruction === CREATOR_OUTLINE_SYSTEM_PROMPT) {
      return JSON.stringify({
        title: 'Cara Fokus Deep Work Tanpa Burnout',
        outline: Array.from({ length: 8 }, (_, idx) => ({
          segmentNumber: idx + 1,
          segmentName: idx === 0 ? 'HOOK' : idx === 7 ? 'PENUTUP & CTA' : `PEMBAHASAN ${idx}`,
          objective: `Bahas manajemen waktu deep work poin ${idx + 1}`,
          keyIdeas: ['deep work'],
          targetWords: 162,
        })),
        cta: 'Simpan panduan deep work ini.',
        references: ['Buku Deep Work'],
      });
    }

    // Stage 4: Expansion pass when output was intentionally short
    if (req.systemInstruction === CREATOR_EXPANSION_SYSTEM_PROMPT) {
      expansionTriggered = true;
      const specMatches = [
        ...req.prompt.matchAll(/- Segmen (\d+) "[^"]+":[\s\S]*?TARGET BARU WAJIB: ~(\d+) kata/g),
      ];
      return JSON.stringify({
        segments: specMatches.map((m) => {
          const segmentNumber = Number(m[1]);
          const target = Math.min(270, Math.max(180, Number(m[2])));
          return {
            segmentNumber,
            narration: repeatSampleWords(target, `deepwork${segmentNumber}`),
          };
        }),
      });
    }

    // Stage 2: Batch writing (deliberately emit thinner text with accidental [B-ROLL] tag to test stripping & expansion!)
    const segMatches = [...req.prompt.matchAll(/- Segmen (\d+) "([^"]+)"/g)];
    return JSON.stringify({
      segments: segMatches.map((m) => ({
        segmentNumber: Number(m[1]),
        segmentName: m[2],
        narration: `[B-ROLL: laptop] ${repeatSampleWords(80, `draft${m[1]}`)}`,
        visualNote: 'Rekam meja kerja rapi',
        overlayText: 'Blok 90 Menit',
        audioNote: 'Intonasi tenang',
      })),
    });
  };

  const result = await runCreatorScriptEnginePipeline(fakeExecutor, {
    brief,
    settings,
    combinedContext: 'Deep work membutuhkan blok fokus 90 menit bebas notifikasi.',
    versionNumber: 1,
  });

  assert.equal(result.engineId, CREATOR_ENGINE_ID);
  assert.equal(result.versionNumber, 1);
  assert.equal(result.targetDurationSeconds, 600);
  assert.equal(result.targetWpm, 130);
  assert.equal(result.targetWords, 1300);

  // Confirm outline + multi-batch writing + automatic deep expansion all ran
  assert.ok(systemPromptsSeen.includes(CREATOR_OUTLINE_SYSTEM_PROMPT));
  assert.ok(systemPromptsSeen.includes(CREATOR_SCRIPT_WRITER_SYSTEM_PROMPT));
  assert.equal(expansionTriggered, true);
  assert.equal(result.validation?.expandedSegments, true);
  assert.equal(result.validation?.singleScriptVerified, true);

  // Verify [B-ROLL] cue was stripped completely from spoken narration
  assert.ok(!result.narration.includes('[B-ROLL'));
  // After expansion, total spoken words reached target band (1170-1456 for 1300 target)
  assert.ok(
    result.wordCount >= 1170,
    `Expected expanded 10-min script >= 1170 words, got ${result.wordCount}`
  );
  assert.equal(result.validation?.status, 'on_target');
});

test('runCreatorScriptEnginePipeline forwards foundation targetAudience and audienceCharacteristics', async () => {
  const brief = createDefaultCreatorBrief();
  brief.topicAndCore.mainTopic = 'Produktivitas Pagi';
  brief.topicAndCore.workingTitle = 'Rutinitas Pagi 15 Menit';

  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.durationPreset = 30;
  settings.foundation.targetAudience = 'Mahasiswa tingkat akhir';
  settings.foundation.audienceCharacteristics = 'Mudah terdistraksi dan suka langkah praktis';

  const promptsSeen: string[] = [];
  const fakeExecutor: CreatorAiExecutor = async (req) => {
    promptsSeen.push(req.prompt);
    if (req.systemInstruction === CREATOR_OUTLINE_SYSTEM_PROMPT) {
      return JSON.stringify({
        title: 'Rutinitas Pagi 15 Menit',
        segments: [
          { segmentNumber: 1, segmentName: 'HOOK', objective: 'Buka', keyIdeas: ['pagi'], targetWords: 20 },
          { segmentNumber: 2, segmentName: 'ISI', objective: 'Inti', keyIdeas: ['praktis'], targetWords: 30 },
          { segmentNumber: 3, segmentName: 'PENUTUP', objective: 'Tutup', keyIdeas: ['cta'], targetWords: 15 },
        ],
        cta: 'Simpan video ini',
      });
    }
    const segMatches = [...req.prompt.matchAll(/- Segmen (\d+) "([^"]+)"/g)];
    return JSON.stringify({
      segments: segMatches.map((m) => ({
        segmentNumber: Number(m[1]),
        segmentName: m[2],
        narration: repeatSampleWords(22, 'produktivitas'),
        visualNote: 'Meja pagi',
        overlayText: '15 Menit',
        audioNote: 'Ringan',
      })),
    });
  };

  await runCreatorScriptEnginePipeline(fakeExecutor, {
    brief,
    settings,
    combinedContext: 'Rutinitas pagi membantu fokus belajar.',
    versionNumber: 1,
  });

  assert.ok(promptsSeen.some((p) => p.includes('Mahasiswa tingkat akhir')));
  assert.ok(promptsSeen.some((p) => p.includes('Mudah terdistraksi dan suka langkah praktis')));
});

test('runCreatorScriptEnginePipeline immediately rethrows quota/auth errors from outline without wasting batch calls', async () => {
  const brief = createDefaultCreatorBrief();
  brief.topicAndCore.mainTopic = 'Produktivitas';
  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.durationPreset = 60;

  let callCount = 0;
  const quotaExecutor: CreatorAiExecutor = async () => {
    callCount++;
    const err: any = new Error('TOKEN_QUOTA_EXHAUSTED');
    err.isQuotaExhausted = true;
    err.status = 429;
    throw err;
  };

  await assert.rejects(
    () =>
      runCreatorScriptEnginePipeline(quotaExecutor, {
        brief,
        settings,
        combinedContext: 'Konteks singkat.',
        versionNumber: 1,
      }),
    (err: any) => err?.isQuotaExhausted === true && err?.status === 429
  );
  assert.equal(callCount, 1);
});

test('parseCreatorBriefFromRaw rejects empty or invalid non-object responses instead of synthesizing empty brief', () => {
  assert.throws(() => parseCreatorBriefFromRaw('', []), /format brief terstruktur/i);
  assert.throws(() => parseCreatorBriefFromRaw('not json at all', []), /format brief terstruktur/i);
  assert.throws(() => parseCreatorBriefFromRaw('{}', []), /format brief terstruktur/i);
});

test('runCreatorScriptEnginePipeline uses single combined AI call for short-form scripts (<= 90s)', async () => {
  const brief = createDefaultCreatorBrief();
  brief.topicAndCore.mainTopic = 'Trik Rekam Audio Jernih di Kamar';
  brief.topicAndCore.workingTitle = 'Cara Rekam Audio Jernih Tanpa Studio Mahal';
  brief.keyPoints.points = ['Posisikan mic 15 cm', 'Kurangi gema dengan tirai'];

  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.durationPreset = 60; // 60d -> 130 kata @ 130 WPM
  settings.foundation.wpmPreset = 'normal';
  settings.foundation.speakingRatio = 1.0;

  const systemPromptsSeen: string[] = [];
  const fakeExecutor: CreatorAiExecutor = async (req) => {
    systemPromptsSeen.push(req.systemInstruction);
    const segMatches = [...req.prompt.matchAll(/- Segmen (\d+) "([^"]+)" \[TARGET KETAT: ~(\d+) kata/g)];
    assert.ok(segMatches.length >= 2, 'Expected segment specifications in short combined prompt');
    return JSON.stringify({
      title: 'Cara Rekam Audio Jernih Tanpa Studio Mahal',
      segments: segMatches.map((m) => ({
        segmentNumber: Number(m[1]),
        segmentName: m[2],
        objective: `Tujuan segmen ${m[1]}`,
        keyIdeas: ['audio jernih'],
        targetWords: Number(m[3]),
        narration: `[B-ROLL: mic] ${repeatSampleWords(Number(m[3]), `short${m[1]}`)}`,
        visualNote: 'Close-up mikrofon meja',
        overlayText: 'Jarak Ideal 15cm',
        audioNote: 'Suara jernih',
        expressionOrMovement: 'Tunjuk mikrofon',
      })),
      cta: 'Simpan trik audio ini.',
      references: ['Panduan Produksi Rumah'],
    });
  };

  const result = await runCreatorScriptEnginePipeline(fakeExecutor, {
    brief,
    settings,
    combinedContext: 'Rekam suara jernih dengan menjaga jarak mic dan meredam pantulan dinding.',
    versionNumber: 1,
  });

  assert.equal(systemPromptsSeen.length, 1);
  assert.equal(systemPromptsSeen[0], CREATOR_SHORT_COMBINED_SYSTEM_PROMPT);
  assert.ok(!result.narration.includes('[B-ROLL'));
  assert.equal(result.validation?.status, 'on_target');
  assert.ok(result.segments.every((s) => s.narration.trim().length > 0 && s.visualNote.includes('Close-up')));
});

test('runCreatorScriptEnginePipeline falls back to Stage 3 batch writing if short combined output omits narration', async () => {
  const brief = createDefaultCreatorBrief();
  brief.topicAndCore.mainTopic = 'Kebiasaan Menulis Pagi';
  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.durationPreset = 60;
  settings.foundation.wpmPreset = 'normal';
  settings.foundation.speakingRatio = 1.0;

  const systemPromptsSeen: string[] = [];
  const fakeExecutor: CreatorAiExecutor = async (req) => {
    systemPromptsSeen.push(req.systemInstruction);
    if (req.systemInstruction === CREATOR_SHORT_COMBINED_SYSTEM_PROMPT) {
      return JSON.stringify({
        title: 'Kebiasaan Menulis Pagi',
        segments: [
          { segmentNumber: 1, segmentName: 'HOOK PEMBUKA', targetWords: 30, narration: '' },
          { segmentNumber: 2, segmentName: 'ISI', targetWords: 65, narration: '' },
          { segmentNumber: 3, segmentName: 'PENUTUP', targetWords: 35, narration: '' },
        ],
      });
    }
    const segMatches = [...req.prompt.matchAll(/- Segmen (\d+) "([^"]+)"/g)];
    return JSON.stringify({
      segments: segMatches.map((m) => ({
        segmentNumber: Number(m[1]),
        segmentName: m[2],
        narration: repeatSampleWords(44, `fallback${m[1]}`),
        visualNote: 'Meja kerja',
        overlayText: '',
        audioNote: '',
      })),
    });
  };

  const result = await runCreatorScriptEnginePipeline(fakeExecutor, {
    brief,
    settings,
    combinedContext: 'Menulis pagi melatih kejernihan berpikir.',
    versionNumber: 1,
  });

  assert.equal(systemPromptsSeen[0], CREATOR_SHORT_COMBINED_SYSTEM_PROMPT);
  assert.ok(systemPromptsSeen.includes(CREATOR_SCRIPT_WRITER_SYSTEM_PROMPT));
  assert.ok(result.wordCount >= 100);
});


