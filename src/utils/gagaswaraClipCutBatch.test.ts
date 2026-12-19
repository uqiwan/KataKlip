import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProductBrief, ScriptItem } from '../types/index.ts';
import type { CreatorProject, CreatorScriptVersion } from '../types/creator.ts';
import {
  buildClipCutPayloadFromAffiliateScript,
  buildClipCutPayloadFromCreatorScript,
  extractCanonicalNarrationText,
  mapAffiliateConfigToClipCutSettings,
  mapCreatorSettingsToClipCutSettings,
} from './clipcutAdapter.ts';
import {
  buildFallbackSrtFromScript,
  buildFallbackSrtWithSegmentMapFromScript,
  buildGagaswaraSyncFingerprint,
  collectCachedVoiceOversForScripts,
  ensureVoiceOverBlobForScript,
  extractSpokenScriptForVoiceOver,
  generateSrtForSingleScript,
  hasFreshCachedVoiceOverForScript,
  resolveSmartClipCutStep,
} from './gagaswaraClipCutBatch.ts';
import {
  buildVoiceOverCacheKey,
  buildVoiceOverSettingsSignature,
  hashVoiceOverText,
  normalizeVoiceOverSourceText,
  saveCachedVoiceOver,
  saveCachedVoiceOverSrt,
} from './voiceOverCache.ts';
import { DEFAULT_VOICE_OVER_SETTINGS } from './voiceOverConfig.ts';

const SAMPLE_BRIEF: ProductBrief = {
  name: 'Serum Vit C Glow',
  category: 'Skincare',
  description: 'Mencerahkan kulit kusam dalam 14 hari.',
  features: ['Vitamin C stabil 10%', 'Tekstur ringan'],
  benefits: ['Mencerahkan kulit'],
  audience: 'Wanita 20-35 tahun',
  painPoints: ['Kulit kusam'],
  promoDetails: 'Diskon 30%',
  restrictions: [],
  sources: [{ field: 'name', source: 'user', confidence: 'high' }],
  conflicts: [],
};

const SAMPLE_SCRIPT: ScriptItem = {
  id: 'scr_01',
  title: 'Testimoni Kulit Cerah',
  hookType: 'Pain Point',
  angle: 'Before-After-Bridge Demo',
  scriptStructure: 'before_after_bridge_demo',
  persona: 'Pekerja kantor/Gen-Z',
  differentiator: 'Vitamin C stabil tanpa perih',
  triggers: ['Kulit kusam'],
  estimatedDurationSeconds: 25,
  spokenWordCount: 30,
  durationStatus: 'ok',
  hookOverlayText: 'Kulit kusam susah cerah?',
  voiceoverOnly:
    '[Antusias] Kulit wajah masih kelihatan kusam padahal sudah rajin cuci muka? Sekarang jauh lebih cerah setelah rutin pakai serum pagi.',
  segments: [
    {
      segmentName: 'Before (Kondisi Awal)',
      timeRange: '00:00 - 00:04',
      visualDirection: 'Close-up wajah kusam di bawah lampu ruangan natural',
      spokenDialogue: 'Kulit wajah masih kelihatan kusam padahal sudah rajin cuci muka?',
      overlayText: 'Kulit kusam?',
      strategyNote: 'Tarik perhatian lewat kondisi sebelum pakai produk.',
    },
    {
      segmentName: 'Bridge (Demo Serum)',
      timeRange: '00:04 - 00:12',
      visualDirection: 'Teteskan pipet serum ke punggung tangan lalu ratakan',
      spokenDialogue: 'Cukup dua tetes setiap pagi dan teksturnya langsung meresap ringan.',
      overlayText: '2 TETES MERESAP',
      strategyNote: 'Perlihatkan cara pakai dan tekstur.',
    },
    {
      segmentName: 'After & Ajakan',
      timeRange: '00:12 - 00:25',
      visualDirection: 'Wajah tampak lebih glowing lalu tunjuk keranjang kiri bawah',
      spokenDialogue: 'Langsung cek keranjang kuning mumpung masih promo.',
      overlayText: 'Klik keranjang sekarang!',
      strategyNote: 'Dorong audiens untuk klik keranjang kuning.',
    },
  ],
  qualityChecklist: ['Hook relevan'],
  warnings: [],
};

test('extractSpokenScriptForVoiceOver cleans cues and keeps hook + CTA', () => {
  const extracted = extractSpokenScriptForVoiceOver(SAMPLE_SCRIPT);
  assert.ok(!extracted.spokenText.includes('[Antusias]'));
  assert.equal(extracted.hookOverlay, 'Kulit kusam susah cerah?');
  assert.equal(extracted.ctaText, 'Klik keranjang sekarang!');
  assert.equal(extracted.structureId, 'before_after_bridge_demo');
  assert.equal(extracted.segments.length, 3);
  assert.equal(extracted.segments[1].roleLabel, 'Bridge (Demo Serum)');
});

test('buildFallbackSrtFromScript produces valid numbered SRT blocks covering full text', () => {
  const srt = buildFallbackSrtFromScript(
    'Kulit kusam susah cerah? Pakai serum ini tiap pagi, langsung cek keranjang sekarang!',
    9.0
  );
  assert.ok(srt.includes('1\n00:00:00,000 --> '));
  assert.ok(srt.includes('Kulit kusam susah cerah?'));
  assert.ok(srt.includes('keranjang sekarang!'));
});

test('buildFallbackSrtWithSegmentMapFromScript maps dynamic Gagaswara segments accurately', () => {
  const extracted = extractSpokenScriptForVoiceOver(SAMPLE_SCRIPT);
  const { srtText, cueSegmentMap } = buildFallbackSrtWithSegmentMapFromScript(
    extracted.spokenText,
    12.0,
    extracted.segments,
    7
  );
  assert.ok(srtText.includes('1\n00:00:00,000 --> '));
  assert.ok(cueSegmentMap.length >= 3);
  assert.equal(cueSegmentMap[0], 0);
  assert.ok(cueSegmentMap.includes(1));
  assert.equal(cueSegmentMap[cueSegmentMap.length - 1], 2);
});

test('buildClipCutPayloadFromAffiliateScript attaches gagaswara_blueprint, cue_segment_map, and srtText', () => {
  const cueSegmentMap = [0, 0, 1, 2];
  const payload = buildClipCutPayloadFromAffiliateScript({
    script: SAMPLE_SCRIPT,
    productBrief: SAMPLE_BRIEF,
    gagaswaraProjectId: 'aff:sess_123',
    srtText: '1\n00:00:00,000 --> 00:00:02,500\nKulit kusam?',
    cueSegmentMap,
    audioBase64: 'UklGRg==',
    audioExt: 'wav',
    createVideoUnit: true,
  });

  assert.equal(payload.gagaswara_project_id, 'aff:sess_123');
  assert.equal(payload.source_origin, 'gagaswara_affiliate');
  assert.equal(payload.structure_id, 'before_after_bridge_demo');
  assert.ok(payload.srt_text?.includes('00:00:00,000 --> 00:00:02,500'));
  assert.equal(payload.create_video_unit, true);
  assert.ok(payload.gagaswara_blueprint);
  assert.equal(payload.gagaswara_blueprint?.segments.length, 3);
  assert.equal(payload.gagaswara_blueprint?.segments[1].segment_name, 'Bridge (Demo Serum)');
  assert.equal(
    payload.gagaswara_blueprint?.segments[1].visual_direction,
    'Teteskan pipet serum ke punggung tangan lalu ratakan'
  );
  assert.equal(payload.gagaswara_blueprint?.segments[1].overlay_text, '2 TETES MERESAP');
  assert.deepEqual(payload.gagaswara_blueprint?.cue_segment_map, cueSegmentMap);
});

test('buildClipCutPayloadFromCreatorScript carries dynamic creator blueprint & visualNote', () => {
  const creatorVersion = {
    id: 'ver_1',
    versionNumber: 1,
    title: 'Kenapa Kamera HP Sering Blur?',
    narration: 'Banyak orang lupa bersihkan lensa. Pakai kain mikrofiber ini biar tajam seketika.',
    cta: 'Simpan biar gak lupa!',
    hookOverlayText: 'KAMERA SERING BLUR?',
    outputMode: 'full_storyboard',
    wordCount: 15,
    estimatedDurationSeconds: 20,
    references: [],
    accuracyNotes: {
      sourceFacts: [],
      interpretationsOrOpinions: [],
      unverifiedClaims: [],
      limitations: [],
    },
    segments: [
      {
        segmentNumber: 1,
        segmentName: 'Teaser Visual',
        timeRange: '00:00 - 00:04',
        narration: 'Banyak orang lupa bersihkan lensa sebelum rekam.',
        visualNote: 'Shot lensa kamera buram penuh sidik jari',
        overlayText: 'LUPA BERSIHKAN LENSA?',
        audioNote: 'Intonasi cepat dan penasaran',
      },
      {
        segmentNumber: 2,
        segmentName: 'Eksperimen Lapangan',
        timeRange: '00:04 - 00:14',
        narration: 'Lap perlahan memakai kain mikrofiber khusus lensa.',
        visualNote: 'Close-up lap mikrofiber menyeka lensa sampai mengkilap',
        overlayText: 'TAJAM SEKETIKA',
        audioNote: 'Nada tenang meyakinkan',
      },
      {
        segmentNumber: 3,
        segmentName: 'Penutup Simpan',
        timeRange: '00:14 - 00:20',
        narration: 'Simpan video ini buat persiapan syuting besok.',
        visualNote: 'Hasil rekaman jernih + animasi tombol save',
        overlayText: 'Simpan biar gak lupa!',
        audioNote: 'Ajakan jelas',
      },
    ],
    createdAt: Date.now(),
  } satisfies CreatorScriptVersion;

  const creatorProject = {
    projectId: 'cp_1',
    projectName: 'Tips Rekam Tajam',
    mode: 'creator',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    currentStep: 4,
    isBriefApproved: true,
    inputSources: [],
    extractedContent: '',
    analysisResult: null,
    finalNarration: '',
    productionNotes: '',
    references: [],
    selectedScriptVersionId: 'ver_1',
    scriptVersions: [creatorVersion],
    brief: {
      inputSummary: {
        totalSources: 0,
        analyzedCount: 0,
        failedCount: 0,
        combinedSummary: '',
        importantExtractedInfo: [],
        failedSources: [],
        conflictWarnings: [],
        lowRelevanceWarnings: [],
        limitationNotes: [],
        perSource: [],
      },
      categoryAndNiche: {
        category: 'Edukasi Konten',
        subNiche: 'Videografi HP',
        contentType: 'Tutorial',
      },
      topicAndCore: {
        mainTopic: 'Kebersihan lensa HP',
        subTopics: [],
        workingTitle: 'Rahasia Video HP Tajam',
        appUnderstandingSummary: 'Panduan membersihkan lensa HP sebelum merekam.',
        coreMessage: 'Lensa bersih bikin video lebih jernih.',
        angle: 'Eksperimen Singkat',
        valueProposition: 'Video tajam tanpa ganti HP',
        contentGoal: 'Edukasi cepat',
      },
      keyPoints: {
        points: ['Bersihkan lensa dengan mikrofiber'],
        discussionOrder: ['Masalah', 'Solusi'],
        factsAndNumbers: [],
        supportingExamples: ['Perbandingan langsung sebelum dan sesudah dilap'],
        relevantQuotes: [],
        sourceReferences: [],
        depthLevel: 'Ringkas',
        pointsToExpand: [],
        pointsToOmit: [],
        unverifiedMarkers: [],
      },
      targetAudience: {
        ageRange: '18-35',
        gender: 'Semua',
        location: 'Indonesia',
        knowledgeLevel: 'Pemula',
        interests: ['Videografi'],
        audienceSituation: 'Sering merekam pakai HP',
        expectedOutcome: 'Video jernih',
        mainProblems: ['Hasil video berkabut'],
        needs: ['Tips cepat'],
        motivations: ['Konten lebih profesional'],
        consumptionHabits: 'Short video',
        audienceOrigin: 'Berdasarkan informasi input',
      },
    },
    scriptSettings: {
      hookAndRetention: {
        structure: 'Tutorial langkah demi langkah',
      },
    } as CreatorProject['scriptSettings'],
  } satisfies CreatorProject;

  const payload = buildClipCutPayloadFromCreatorScript({
    version: creatorVersion,
    project: creatorProject,
    cueSegmentMap: [0, 1, 2],
  });

  assert.equal(payload.source_origin, 'gagaswara_creator');
  assert.equal(payload.structure_name, 'Tutorial langkah demi langkah');
  assert.ok(payload.gagaswara_blueprint);
  assert.equal(payload.gagaswara_blueprint?.segments[0].segment_name, 'Teaser Visual');
  assert.equal(
    payload.gagaswara_blueprint?.segments[1].visual_direction,
    'Close-up lap mikrofiber menyeka lensa sampai mengkilap'
  );
  assert.deepEqual(payload.gagaswara_blueprint?.cue_segment_map, [0, 1, 2]);
});

test('extractCanonicalNarrationText preserves paragraph breaks and aligns VO hashes', () => {
  const canonical = extractCanonicalNarrationText(SAMPLE_SCRIPT);
  const extracted = extractSpokenScriptForVoiceOver(SAMPLE_SCRIPT);
  const payload = buildClipCutPayloadFromAffiliateScript({
    script: SAMPLE_SCRIPT,
    productBrief: SAMPLE_BRIEF,
  });

  assert.ok(canonical.includes('\n\n'));
  assert.equal(canonical, extracted.spokenText);
  assert.equal(payload.script_text, canonical);
  assert.equal(hashVoiceOverText(canonical), hashVoiceOverText(extracted.spokenText));
});

test('mapAffiliateConfigToClipCutSettings & mapCreatorSettingsToClipCutSettings map metadata accurately', () => {
  const aff = mapAffiliateConfigToClipCutSettings(
    {
      durationSeconds: 15,
      style: 'UGC review/demo',
      ctaType: 'Direct instruction (keranjang kiri bawah)',
    },
    { category: 'Skincare Wajah', platform: 'TikTok Shop' }
  );
  assert.equal(aff.platform_target, 'tiktok');
  assert.equal(aff.ritme_editing, 'cepat');
  assert.equal(aff.gaya_edit, 'ugc_natural');
  assert.equal(aff.cta_jenis, 'keranjang');
  assert.equal(aff.preset, 'skincare');

  const creator = mapCreatorSettingsToClipCutSettings(
    {
      foundation: {
        primaryGoal: 'Edukasi',
        secondaryGoals: [],
        expectedViewerAction: '',
        successMetrics: [],
        platform: 'Instagram Reels',
        format: 'Tutorial',
        orientation: 'Orientasi vertikal',
        durationPreset: 60,
        customDurationSeconds: 60,
        wpmPreset: 'normal',
        customWpm: 140,
        speakingRatio: 0.9,
      },
      hookAndRetention: {
        hookType: 'Pertanyaan',
        hookDurationSeconds: 3,
        hookIntensity: 'Sedang',
        openingStyle: '',
        useOpenLoop: false,
        useCuriosityGap: false,
        discussionPattern: '',
        retentionTriggers: '',
        midVideoQuestion: '',
        repeatKeyPoints: false,
        segmentTransitionStyle: '',
        perspectiveShift: '',
        payoffPlacement: 'Akhir Video',
        structure: 'Tutorial langkah demi langkah',
        segmentCount: 3,
        discussionOrderNote: '',
        conclusionPlacement: 'Akhir Video',
        ctaType: 'Follow',
        customCtaText: '',
        ctaPosition: 'Akhir Video',
        ctaCount: 1,
        ctaStyle: 'Natural',
        ctaFirmness: 'Sedang',
      },
    },
    {
      categoryAndNiche: { category: 'Teknologi & Gadget', subNiche: '', contentType: 'Tutorial' },
    }
  );
  assert.equal(creator.platform_target, 'reels');
  assert.equal(creator.ritme_editing, 'standar');
  assert.equal(creator.gaya_edit, 'problem_solusi');
  assert.equal(creator.cta_jenis, 'follow');
  assert.equal(creator.preset, 'elektronik');
});

test('resolveSmartClipCutStep prevents empty Timeline Editor trap when footage is 0', () => {
  assert.equal(resolveSmartClipCutStep(null), 'express');
  assert.equal(
    resolveSmartClipCutStep(
      {
        stok: {
          vo_tersedia: 3,
          detail_tersedia: 0,
          demo_tersedia: 0,
          umum_tersedia: 0,
        },
        progres: { total_video: 1, selesai: 0 },
      } as any,
      { hasVideoUnit: true }
    ),
    'express'
  );
  assert.equal(
    resolveSmartClipCutStep(
      {
        stok: {
          vo_tersedia: 2,
          detail_tersedia: 3,
          demo_tersedia: 2,
          umum_tersedia: 0,
        },
        progres: { total_video: 2, selesai: 0 },
      } as any,
      { hasVideoUnit: false }
    ),
    'videos'
  );
  assert.equal(
    resolveSmartClipCutStep(
      {
        stok: {
          vo_tersedia: 2,
          detail_tersedia: 3,
          demo_tersedia: 2,
          umum_tersedia: 0,
        },
        progres: { total_video: 2, selesai: 0 },
      } as any,
      { hasVideoUnit: true }
    ),
    'editor'
  );
});

test('buildGagaswaraSyncFingerprint detects script text updates cleanly', () => {
  const fp1 = buildGagaswaraSyncFingerprint({
    gagaswaraProjectId: 'aff:sess_1',
    campaignTitle: 'Serum Vit C',
    scripts: [SAMPLE_SCRIPT],
    platformTarget: 'tiktok',
  });
  const modified: ScriptItem = {
    ...SAMPLE_SCRIPT,
    segments: SAMPLE_SCRIPT.segments.map((s, idx) =>
      idx === 0 ? { ...s, spokenDialogue: 'Hook baru yang lebih tajam!' } : s
    ),
  };
  const fp2 = buildGagaswaraSyncFingerprint({
    gagaswaraProjectId: 'aff:sess_1',
    campaignTitle: 'Serum Vit C',
    scripts: [modified],
    platformTarget: 'tiktok',
  });
  assert.notEqual(fp1, fp2);
});

test('hasFreshCachedVoiceOverForScript & ensureVoiceOverBlobForScript reuse cache and guard missing API key', async () => {
  const testScript: ScriptItem = {
    ...SAMPLE_SCRIPT,
    id: 'scr_cache_test_01',
  };
  const { spokenText } = extractSpokenScriptForVoiceOver(testScript);
  const settings = { ...DEFAULT_VOICE_OVER_SETTINGS, selectedPresetVoice: 'Kore' as const };
  const cacheKey = buildVoiceOverCacheKey({
    scriptId: testScript.id,
    scriptNumber: 1,
    productName: SAMPLE_BRIEF.name,
    sourceText: spokenText,
  });

  // 1. Cache miss without API key triggers isMissingKey error
  await assert.rejects(
    () =>
      ensureVoiceOverBlobForScript({
        script: testScript,
        scriptIndex: 0,
        productName: SAMPLE_BRIEF.name,
        voiceOverSettings: settings,
        personalVoiceProfiles: [],
        apiKey: '',
        hasApiKey: false,
      }),
    (err: any) => err?.isMissingKey === true
  );

  // 2. Save VO into cache -> hit even without API key
  const fakeBlob = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'audio/wav' });
  await saveCachedVoiceOver({
    cacheKey,
    sourceTextHash: hashVoiceOverText(spokenText),
    settingsSignature: buildVoiceOverSettingsSignature(settings),
    voText: normalizeVoiceOverSourceText(spokenText),
    audioBlob: fakeBlob,
    voiceUsed: 'Kore',
    modelUsed: 'gemini-2.5-flash-preview-tts',
    replicationMode: 'preset',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });

  const precheckHit = await hasFreshCachedVoiceOverForScript({
    script: testScript,
    scriptIndex: 0,
    productName: SAMPLE_BRIEF.name,
    voiceOverSettings: settings,
  });
  assert.ok(precheckHit.cachedBlob);
  assert.equal(precheckHit.cachedBlob?.size, 5);

  const ensuredHit = await ensureVoiceOverBlobForScript({
    script: testScript,
    scriptIndex: 0,
    productName: SAMPLE_BRIEF.name,
    voiceOverSettings: settings,
    personalVoiceProfiles: [],
    apiKey: '',
    hasApiKey: false,
  });
  assert.equal(ensuredHit.usedCache, true);
  assert.equal(ensuredHit.audioBlob?.size, 5);

  // 3. Changing voice settings invalidates cache freshness
  const changedVoice = { ...settings, selectedPresetVoice: 'Aoede' as const };
  const precheckStaleVoice = await hasFreshCachedVoiceOverForScript({
    script: testScript,
    scriptIndex: 0,
    productName: SAMPLE_BRIEF.name,
    voiceOverSettings: changedVoice,
  });
  assert.equal(precheckStaleVoice.cachedBlob, null);

  // 4. Empty script returns null audio gracefully without throwing
  const emptyResult = await ensureVoiceOverBlobForScript({
    script: { ...testScript, id: 'scr_empty', title: '', voiceoverOnly: '', segments: [] },
    scriptIndex: 0,
    productName: SAMPLE_BRIEF.name,
    voiceOverSettings: settings,
    personalVoiceProfiles: [],
    apiKey: '',
    hasApiKey: false,
  });
  assert.equal(emptyResult.audioBlob, null);
  assert.equal(emptyResult.spokenText, '');
});

test('hasFreshCachedVoiceOverForScript, collectCachedVoiceOversForScripts & generateSrtForSingleScript reuse saved aligned SRT', async () => {
  const testScript: ScriptItem = {
    ...SAMPLE_SCRIPT,
    id: 'scr_srt_reuse_01',
  };
  const { spokenText } = extractSpokenScriptForVoiceOver(testScript);
  const settings = { ...DEFAULT_VOICE_OVER_SETTINGS, selectedPresetVoice: 'Kore' as const };
  const sig = buildVoiceOverSettingsSignature(settings);
  const cacheKey = buildVoiceOverCacheKey({
    scriptId: testScript.id,
    scriptNumber: 1,
    productName: SAMPLE_BRIEF.name,
    sourceText: spokenText,
  });

  const fakeBlob = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: 'audio/wav' });
  await saveCachedVoiceOver({
    cacheKey,
    sourceTextHash: hashVoiceOverText(spokenText),
    settingsSignature: sig,
    voText: normalizeVoiceOverSourceText(spokenText),
    audioBlob: fakeBlob,
    voiceUsed: 'Kore',
    modelUsed: 'gemini-2.5-flash-preview-tts',
    replicationMode: 'preset',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });

  const alignedSrt = [
    '1',
    '00:00:00,000 --> 00:00:01,850',
    'Masih sering kusam tiap pagi?',
    '',
    '2',
    '00:00:01,850 --> 00:00:04,200',
    'Pakai serum vit C ini dua tetes saja.',
    '',
  ].join('\n');

  await saveCachedVoiceOverSrt({
    cacheKey,
    sourceText: spokenText,
    settingsSignature: sig,
    srtText: alignedSrt,
    cueSegmentMap: [0, 1],
    srtMethod: 'ffmpeg_silence_align',
  });

  const precheck = await hasFreshCachedVoiceOverForScript({
    script: testScript,
    scriptIndex: 0,
    productName: SAMPLE_BRIEF.name,
    voiceOverSettings: settings,
  });
  assert.equal(precheck.cachedSrtText, alignedSrt);
  assert.deepEqual(precheck.cachedCueSegmentMap, [0, 1]);
  assert.equal(precheck.cachedSrtMethod, 'ffmpeg_silence_align');

  const collected = await collectCachedVoiceOversForScripts({
    scripts: [testScript],
    sourceOrigin: 'gagaswara_affiliate',
    productName: SAMPLE_BRIEF.name,
    voiceOverSettings: settings,
  });
  assert.equal(collected.cachedCount, 1);
  assert.equal(collected.cachedSrtCount, 1);
  assert.equal(collected.items[0].srt_text, alignedSrt);
  assert.deepEqual(collected.items[0].gagaswara_blueprint?.cue_segment_map, [0, 1]);

  const directSrt = await generateSrtForSingleScript({
    audioBlob: fakeBlob,
    scriptText: spokenText,
    cacheKey,
    settingsSignature: sig,
    cacheSourceText: spokenText,
  });
  assert.equal(directSrt.usedSrtCache, true);
  assert.equal(directSrt.srtText, alignedSrt);
  assert.deepEqual(directSrt.cueSegmentMap, [0, 1]);
});


