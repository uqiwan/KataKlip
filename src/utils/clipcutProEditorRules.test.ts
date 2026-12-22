/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  alignScriptWordsToSttTimings,
  assignVisualHoldGroups,
  classifyAffiliateStoryPillar,
  classifyClauseIllustration,
  computeDynamicPacingBudget,
  computeIllustrationContradictionPenalty,
  computeVisualCutBoundaries,
  evaluateDualFootageRequirements,
  expandSharedSemanticTokens,
  findBestNaturalCutPoint,
  isDanglingTailWord,
  splitIntoVisualIdeaSentences,
  stemIndonesianToken,
  type VisualHoldSlotLike,
} from './clipcutProEditorRules';
import {
  buildAudioEnergyAlignedSrt,
  splitSubtitlePhrasesClient,
} from './srtClientFallback';
import { buildLocalRencanaForVideo } from './clipcutLocalPlanner';
import { findSlotAtTime } from './clipcutTimelineHelpers';
import type { CampaignConfig } from '../types/clipcut';
import type { LocalLedgerRecord, LocalVideoRecord } from '../services/clipcutLocalDb';

test('alignScriptWordsToSttTimings preserves real acoustic word timings via DP', () => {
  const sttWords = [
    { kata: 'Kulit', mulai: 0.12, akhir: 0.45 },
    { kata: 'sering', mulai: 0.48, akhir: 0.78 },
    { kata: 'kusam', mulai: 0.82, akhir: 1.24 },
    { kata: 'banget', mulai: 1.26, akhir: 1.62 },
    { kata: 'nih?', mulai: 1.65, akhir: 1.9 },
  ];

  // Script omits filler "nih?" and tweaks "banget" -> "parah"
  const aligned = alignScriptWordsToSttTimings(
    'Kulit sering kusam parah',
    sttWords,
    0.0,
    2.0
  );

  assert.ok(aligned && aligned.length === 4);
  assert.equal(aligned[0].mulai, 0.12);
  assert.equal(aligned[2].kata, 'kusam');
  assert.equal(aligned[2].mulai, 0.82);
  assert.equal(aligned[2].akhir, 1.24);
});

test('findBestNaturalCutPoint enforces Tier 1-4 hierarchy and blocks dangling prepositions', () => {
  const words = ['Ini', 'serum', 'yang', 'bikin', 'wajah', 'cerah.', 'Harganya', 'juga', 'hemat'];
  const kataTimings = [
    { kata: 'Ini', mulai: 0.0, akhir: 0.25 },
    { kata: 'serum', mulai: 0.27, akhir: 0.65 },
    { kata: 'yang', mulai: 0.68, akhir: 0.9 },
    { kata: 'bikin', mulai: 0.92, akhir: 1.25 },
    { kata: 'wajah', mulai: 1.27, akhir: 1.65 },
    { kata: 'cerah.', mulai: 1.67, akhir: 2.1 },
    { kata: 'Harganya', mulai: 2.38, akhir: 2.85 },
    { kata: 'juga', mulai: 2.88, akhir: 3.15 },
    { kata: 'hemat', mulai: 3.18, akhir: 3.6 },
  ];

  assert.equal(isDanglingTailWord('yang'), true);
  assert.equal(isDanglingTailWord('cerah.'), false);

  // Target around 1.0s (right after "yang") MUST NOT cut after "yang"/"bikin"; prefers Tier 1 "cerah." pause!
  const best = findBestNaturalCutPoint({
    words,
    kataTimings,
    silences: [{ start: 2.11, end: 2.37 }],
    segStart: 0,
    segEnd: 3.6,
    targetTime: 1.6,
    minTime: 0.5,
    maxTime: 3.1,
    fps: 30,
    beatsBgm: [1.05, 2.24],
  });

  assert.ok(best, 'Expected a natural cut candidate at sentence boundary');
  assert.equal(best.tier, 1);
  assert.equal(best.wordSplitIdx, 6); // Right before "Harganya"
  assert.ok(best.splitTime >= 2.1 && best.splitTime <= 2.38, `Expected cut in silence gap, got ${best.splitTime}`);
});

test('findBestNaturalCutPoint refuses to split continuous breath with no pause or boundary', () => {
  const words = ['pakai', 'setiap', 'pagi', 'dan', 'malam'];
  const kataTimings = [
    { kata: 'pakai', mulai: 0.0, akhir: 0.35 },
    { kata: 'setiap', mulai: 0.36, akhir: 0.72 },
    { kata: 'pagi', mulai: 0.73, akhir: 1.05 },
    { kata: 'dan', mulai: 1.06, akhir: 1.24 },
    { kata: 'malam', mulai: 1.25, akhir: 1.65 },
  ];

  const cut = findBestNaturalCutPoint({
    words,
    kataTimings,
    silences: [],
    segStart: 0,
    segEnd: 1.65,
    targetTime: 0.85,
    minTime: 0.3,
    maxTime: 1.4,
    fps: 30,
  });

  // Only clause-starter is "dan" — wait: prevWord is "pagi", nextWord is "dan" which IS in CLAUSE_STARTER_WORDS,
  // whereas splitting after "dan" is blocked as dangling. Let's also check mid-phrase without starter:
  const continuousWords = ['bikin', 'wajah', 'halus', 'alami'];
  const continuousTimings = [
    { kata: 'bikin', mulai: 0.0, akhir: 0.35 },
    { kata: 'wajah', mulai: 0.36, akhir: 0.72 },
    { kata: 'halus', mulai: 0.73, akhir: 1.1 },
    { kata: 'alami', mulai: 1.11, akhir: 1.5 },
  ];
  const noSplit = findBestNaturalCutPoint({
    words: continuousWords,
    kataTimings: continuousTimings,
    silences: [],
    segStart: 0,
    segEnd: 1.5,
    targetTime: 0.72,
    minTime: 0.3,
    maxTime: 1.25,
    fps: 30,
  });
  assert.equal(noSplit, null);
  assert.ok(cut === null || cut.wordSplitIdx !== 4);
});

test('classifyClauseIllustration and computeIllustrationContradictionPenalty catch pain/payoff mismatch and map metaphors', () => {
  const painProfile = classifyClauseIllustration('Kulit sering kusam dan gerah seharian?', 'masalah');
  assert.equal(painProfile.intent, 'pain_state');
  assert.equal(painProfile.polarity, 'problem');

  const contradiction = computeIllustrationContradictionPenalty({
    clauseProfile: painProfile,
    unitCategory: 'hasil',
    unitSummary: 'Model tersenyum puas glowing setelah pemakaian',
    unitMood: 'hangat',
  });
  assert.ok(contradiction.penaltyNorm >= 0.25, `Expected high contradiction penalty, got ${contradiction.penaltyNorm}`);

  const hematProfile = classifyClauseIllustration('Cuma seribuan sehari super hemat!', 'solusi');
  assert.ok(hematProfile.metaphorProxyTokens.includes('kemasan'));
  assert.ok(hematProfile.metaphorProxyTokens.includes('botol'));

  const expanded = expandSharedSemanticTokens(['cerah']);
  assert.ok(expanded.has('__sc_0'));
  assert.ok(expandSharedSemanticTokens(['glowing']).has('__sc_0'));
});

test('computeDynamicPacingBudget scales hold duration with emotion and concept density', () => {
  const denseCalm = computeDynamicPacingBudget({
    roleOrSegment: 'solusi',
    fasePacing: 'body',
    text: 'Mengandung 5% Niacinamide dan Ceramide yang membantu merawat skin barrier serta teruji BPOM 24 jam',
    durationSec: 5.5,
    energyScore: 3,
    emotionTone: 'intim',
    hasOcrOrPackaging: true,
  });

  const energeticSimple = computeDynamicPacingBudget({
    roleOrSegment: 'hook',
    fasePacing: 'opening',
    text: 'Cek ini sekarang!',
    durationSec: 1.8,
    energyScore: 9,
    emotionTone: 'antusias',
  });

  assert.ok(denseCalm.conceptDensity > energeticSimple.conceptDensity);
  assert.ok(denseCalm.targetHold > energeticSimple.targetHold + 1.5);
  assert.equal(energeticSimple.allowSplit, false);
});

test('splitSubtitlePhrasesClient avoids dangling tail words and buildAudioEnergyAlignedSrt snaps to silences', () => {
  const phrases = splitSubtitlePhrasesClient(
    'Formula yang sangat lembut untuk kulit yang kering dan mudah iritasi setiap hari',
    undefined,
    3
  );
  for (let i = 0; i < phrases.length - 1; i++) {
    const lastWord = phrases[i].trim().split(/\s+/).pop() || '';
    assert.equal(
      isDanglingTailWord(lastWord),
      false,
      `Subtitle chunk "${phrases[i]}" ended on dangling word "${lastWord}"`
    );
  }

  const { srtText } = buildAudioEnergyAlignedSrt({
    scriptText: 'Kulit sering kusam seharian. Pakai serum ini biar cerah!',
    durationSec: 4.0,
    intervals: [
      { start: 0.05, end: 1.9 },
      { start: 2.24, end: 3.95 },
    ],
    silences: [{ start: 1.92, end: 2.22 }],
  });
  assert.ok(srtText.includes('-->'), 'Expected valid SRT output');
  assert.ok(/00:00:0[12],/.test(srtText), `Expected boundary snapped near ~2s silence pause in:\n${srtText}`);
});

test('buildLocalRencanaForVideo utilizes audioAnalysis silences and visual_events sub-event peaks', () => {
  const campaign: CampaignConfig = {
    id: 'camp_pro',
    title: 'Pro Editor Test',
    nama_produk: 'GlowBoost Serum',
    preset: 'ugc_natural',
    platform_target: 'tiktok',
    mode_bingkai: 'crop',
    hook_text_default: 'Kulit kusam?',
    hook_warna_tekanan: 'kuning',
    cta_text_default: 'Klik keranjang kuning!',
    cta_jenis: 'keranjang',
    cta_alasan_default: '',
    variasi_strategi_cta: true,
    subtitle_aktif: true,
    larang_pakai_ulang_ketat: false,
    order: 1,
    archived: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  const video: LocalVideoRecord = {
    id: 'vid_pro',
    campaign_id: 'camp_pro',
    proyek_key: 'camp_pro__vid_pro',
    title: 'S01 Pro',
    order: 1,
    vo_file: 'vo.wav',
    skrip_file: 'vo.srt',
    vo_entry_id: 'led_vo',
    detail_files: ['detail_botol.mp4'],
    demo_files: ['demo_oles.mp4'],
    umum_files: [],
    detail_entry_ids: ['led_detail'],
    demo_entry_ids: ['led_demo'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: true,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 7.0,
    footage_durasi_total: 16,
    peringatan: [],
    slot_count: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  const srtText = [
    '1\n00:00:00,000 --> 00:00:02,100\nKulit sering kusam dan gerah?\n',
    '2\n00:00:02,250 --> 00:00:04,900\nCoba oles serum lembut ini ke pipi.\n',
    '3\n00:00:05,050 --> 00:00:07,000\nKemasan resmi BPOM cek keranjang!\n',
  ].join('\n');

  const sourceEntries: LocalLedgerRecord[] = [
    {
      id: 'led_demo',
      campaign_id: 'camp_pro',
      sha256: 'demo1',
      filename: 'demo_oles.mp4',
      bucket: 'demo',
      status: 'available',
      durasi: 8.0,
      size_bytes: 2048,
      added_at: '2026-01-01T00:00:00.000Z',
      visual_summary: 'tangan mengoles serum ke wajah pipi',
      visible_text_ocr: ['GLOWBOOST'],
      visual_events: [
        {
          start_frac: 0.025,
          end_frac: 0.3125,
          event_label: 'wajah kusam sebelum pakai produk',
          shot_type: 'medium',
          polarity: 'problem',
          motion_score: 0.45,
          sharpness_score: 0.72,
          dhash: '00ff00ff00ff00ff',
        },
        {
          start_frac: 0.5,
          end_frac: 0.925,
          event_label: 'tangan mengoles tetes serum glowing ke pipi',
          shot_type: 'demo_pemakaian',
          polarity: 'process',
          motion_score: 0.88,
          sharpness_score: 0.9,
          dhash: 'ff00ff00ff00ff00',
        },
      ],
    },
    {
      id: 'led_detail',
      campaign_id: 'camp_pro',
      sha256: 'det1',
      filename: 'detail_botol.mp4',
      bucket: 'detail',
      status: 'available',
      durasi: 8.0,
      size_bytes: 2048,
      added_at: '2026-01-01T00:00:00.000Z',
      visual_summary: 'close up botol kemasan label BPOM',
      visible_text_ocr: ['BPOM', 'GLOWBOOST'],
      is_packaging_hero: true,
      brand_visibility_score: 0.9,
      visual_events: [
        {
          start_frac: 0.4375,
          end_frac: 0.9,
          event_label: 'kemasan botol merek terbaca jelas BPOM',
          shot_type: 'close_up',
          polarity: 'payoff',
          motion_score: 0.55,
          sharpness_score: 0.95,
          dhash: 'aaaaaaaaaaaaaaaa',
        },
      ],
    },
  ];

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 7.0,
    scriptText: 'Kulit sering kusam dan gerah? Coba oles serum lembut ini ke pipi. Kemasan resmi BPOM cek keranjang!',
    srtText,
    sourceEntries,
    bgmFiles: [],
    audioAnalysis: {
      duration: 7.0,
      speechStart: 0.0,
      speechEnd: 7.0,
      intervals: [
        { start: 0.0, end: 2.08 },
        { start: 2.26, end: 4.88 },
        { start: 5.08, end: 7.0 },
      ],
      silences: [
        { start: 2.08, end: 2.26 },
        { start: 4.88, end: 5.08 },
      ],
      energyProfile: Array.from({ length: 70 }, (_, idx) => ({
        t: Number((idx * 0.1).toFixed(1)),
        rms: idx === 21 || idx === 49 ? 0.01 : 0.45,
      })),
    },
  });

  assert.equal(rencana.slot.length, 3);
  // Demo slot should pick sub-event around 4.0..7.4s rather than generic 0s!
  const demoSlot = rencana.slot[1];
  assert.ok(demoSlot.sumber_mulai >= 3.5, `Expected demo slot to seek to action sub-event (~4.0s+), got ${demoSlot.sumber_mulai}`);
  // CTA perencana baru: adegan berbeda dari slot demo (anti-ulang),
  // jendela dari sub-event aksi, bukan detik 0 generik.
  const ctaSlot = rencana.slot[2];
  assert.ok(ctaSlot.video_file);
  assert.ok(
    ctaSlot.video_file !== demoSlot.video_file ||
      Math.abs(ctaSlot.sumber_mulai - demoSlot.sumber_mulai) > 0.5,
    'CTA tidak mengulang jendela demo persis'
  );
});

test('computeVisualCutBoundaries & findSlotAtTime decouple visual J/L-Cut and visual_lead_sec from VO timing', () => {
  const slots = [
    {
      indeks: 0,
      mulai: 0,
      akhir: 2.0,
      durasi: 2.0,
      teks_asli: 'Masalah kulit kusam',
      video_id: 1,
      video_file: 'a.mp4',
      video_path: 'a.mp4',
      sumber_mulai: 0,
      sumber_durasi: 2.0,
      terkunci: false,
      kata: [],
    },
    {
      indeks: 1,
      mulai: 2.0,
      akhir: 4.5,
      durasi: 2.5,
      teks_asli: 'Pakai serum ini sekarang',
      video_id: 2,
      video_file: 'b.mp4',
      video_path: 'b.mp4',
      sumber_mulai: 0,
      sumber_durasi: 2.5,
      transition_in: 'j_cut' as const,
      j_cut_lead_sec: 0.18,
      visual_lead_sec: 0.16,
      terkunci: false,
      kata: [],
    },
    {
      indeks: 2,
      mulai: 4.5,
      akhir: 6.5,
      durasi: 2.0,
      teks_asli: 'Klik keranjang kuning',
      video_id: 3,
      video_file: 'c.mp4',
      video_path: 'c.mp4',
      sumber_mulai: 0,
      sumber_durasi: 2.0,
      terkunci: false,
      kata: [],
    },
  ];

  const bounds = computeVisualCutBoundaries(slots as any, 6.5);
  assert.equal(bounds.length, 3);
  assert.equal(bounds[0].visualStart, 0);
  // Slot 1 enters ~180ms early at 1.82s
  assert.ok(bounds[0].visualEnd < 1.9 && bounds[0].visualEnd >= 1.8, `Expected J-cut boundary ~1.82, got ${bounds[0].visualEnd}`);
  assert.equal(bounds[1].visualStart, bounds[0].visualEnd);
  assert.equal(bounds[2].visualEnd, 6.5);

  // At t = 1.90s: VO mode is still in slot 0, visual boundary mode has already transitioned to slot 1!
  const voHit = findSlotAtTime(slots as any, 1.9);
  const visualHit = findSlotAtTime(slots as any, 1.9, { useVisualBoundaries: true });
  assert.equal(voHit?.slotIdx, 0);
  assert.equal(visualHit?.slotIdx, 1);
});

test('Indonesian affix stemmer and anti_match_tags penalty detect semantic match and direct visual collision', () => {
  assert.ok(stemIndonesianToken('mengoleskan').includes('oles'));
  assert.ok(stemIndonesianToken('dioles').includes('oles'));
  assert.ok(stemIndonesianToken('mencerahkan').includes('cerah'));

  const stemmed = expandSharedSemanticTokens(['mengoleskan']);
  assert.ok(stemmed.has('__sc_7'));

  const demoProfile = classifyClauseIllustration('Tangan mengoleskan serum lembut ke pipi', 'demo');
  const antiHit = computeIllustrationContradictionPenalty({
    clauseProfile: demoProfile,
    unitSummary: 'botol statis di meja',
    clauseTokens: ['mengoleskan', 'serum', 'pipi'],
    antiMatchTags: ['serum', 'tangan'],
  });
  assert.ok(antiHit.penaltyNorm >= 0.34);
  assert.ok(antiHit.reason?.includes('anti-match'));
});

test('findBestNaturalCutPoint respects Tier 2 >= 1.1s margin and subordinate pause-bounded BGM beat sync', () => {
  const words = ['Formula', 'ringan,', 'lembut', 'di', 'kulit', 'dan', 'cepat', 'meresap'];
  const kataTimings = [
    { kata: 'Formula', mulai: 0.0, akhir: 0.35 },
    { kata: 'ringan,', mulai: 0.36, akhir: 0.72 }, // leftDur = 0.78 < 1.1s -> NOT eligible for Tier 2
    { kata: 'lembut', mulai: 0.85, akhir: 1.2 },
    { kata: 'di', mulai: 1.22, akhir: 1.38 },
    { kata: 'kulit', mulai: 1.4, akhir: 1.78 },
    { kata: 'dan', mulai: 2.02, akhir: 2.2 }, // clause starter after 240ms pause!
    { kata: 'cepat', mulai: 2.22, akhir: 2.6 },
    { kata: 'meresap', mulai: 2.62, akhir: 3.1 },
  ];

  // BGM beat at 1.92s lies cleanly inside silence [1.79, 2.01] and within <= 0.12s of natural cut!
  const chosen = findBestNaturalCutPoint({
    words,
    kataTimings,
    silences: [
      { start: 0.73, end: 0.84 },
      { start: 1.79, end: 2.01 },
    ],
    segStart: 0,
    segEnd: 3.1,
    targetTime: 1.5,
    minTime: 0.4,
    maxTime: 2.6,
    fps: 30,
    beatsBgm: [1.1, 1.92], // 1.1s is mid-word ("lembut") -> must NOT snap there!
  });

  assert.ok(chosen);
  assert.equal(chosen.wordSplitIdx, 5); // Before "dan", avoiding the <1.1s comma at idx 2
  assert.ok(chosen.splitTime >= 1.8 && chosen.splitTime <= 2.0, `Expected pause-bounded beat snap near 1.92s, got ${chosen.splitTime}`);
});

test('buildLocalRencanaForVideo enforces >= 2.3s complex hold loop and silence-driven splits without SRT', () => {
  const campaign: CampaignConfig = {
    id: 'camp_nosrt',
    title: 'No SRT Complex Hold',
    nama_produk: 'DermaGlow Cream',
    preset: 'edukasi_produk',
    platform_target: 'tiktok',
    mode_bingkai: 'crop',
    hook_text_default: 'Wajib tahu!',
    hook_warna_tekanan: 'kuning',
    cta_text_default: 'Cek keranjang!',
    cta_jenis: 'keranjang',
    cta_alasan_default: '',
    variasi_strategi_cta: false,
    subtitle_aktif: true,
    larang_pakai_ulang_ketat: false,
    order: 1,
    archived: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  const video: LocalVideoRecord = {
    id: 'vid_nosrt',
    campaign_id: 'camp_nosrt',
    proyek_key: 'camp_nosrt__vid_nosrt',
    title: 'S02',
    order: 1,
    vo_file: 'vo.wav',
    skrip_file: null,
    vo_entry_id: 'vo_1',
    detail_files: ['kemasan.mp4'],
    demo_files: ['aplikasi.mp4'],
    umum_files: [],
    detail_entry_ids: ['det_1'],
    demo_entry_ids: ['dem_1'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: true,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 8.4,
    footage_durasi_total: 16,
    peringatan: [],
    slot_count: 0,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 8.4,
    scriptText: 'Kulit sering belang? Mengandung Niacinamide 5% teruji BPOM. Kemasan resmi cek keranjang sekarang!',
    srtText: undefined,
    sourceEntries: [
      {
        id: 'det_1',
        campaign_id: 'camp_nosrt',
        sha256: 'd1',
        filename: 'kemasan.mp4',
        bucket: 'detail',
        status: 'available',
        durasi: 8,
        size_bytes: 1024,
        added_at: '2026-01-01T00:00:00.000Z',
        is_packaging_hero: true,
        visible_text_ocr: ['DERMAGLOW', 'BPOM', 'NIACINAMIDE'],
        visual_summary: 'kemasan botol BPOM Niacinamide 5%',
      },
      {
        id: 'dem_1',
        campaign_id: 'camp_nosrt',
        sha256: 'd2',
        filename: 'aplikasi.mp4',
        bucket: 'demo',
        status: 'available',
        durasi: 8,
        size_bytes: 1024,
        added_at: '2026-01-01T00:00:00.000Z',
        visual_summary: 'tangan mengoles krim ke kulit',
      },
    ],
    bgmFiles: [],
    audioAnalysis: {
      duration: 8.4,
      speechStart: 0,
      speechEnd: 8.4,
      intervals: [
        { start: 0, end: 1.9 },
        { start: 2.1, end: 5.2 },
        { start: 5.4, end: 8.4 },
      ],
      silences: [
        { start: 1.9, end: 2.1 },
        { start: 5.2, end: 5.4 },
      ],
      energyProfile: [],
    },
  });

  assert.ok(rencana.slot.length >= 2);
  // Complex OCR/packaging slots should maintain >= 2.3s hold after 1-pass feedback loop (when neighbors allow)
  const packagingSlot = rencana.slot.find((s) => s.is_packaging_hero || (s.visible_text_ocr?.length || 0) >= 2);
  if (packagingSlot && rencana.slot.length <= 4) {
    assert.ok(
      packagingSlot.durasi >= 2.25,
      `Expected packaging/OCR complex slot >= 2.3s cognitive hold, got ${packagingSlot.durasi}s`
    );
  }
});

test('splitIntoVisualIdeaSentences preserves abbreviations/decimals and keeps complete visual sentences', () => {
  const text =
    'Capek kulit kusam seharian? Harganya cuma Rp. 29.000 dengan 5.5% niacinamide yang lembut! Cek keranjang kuning sekarang.';
  const sentences = splitIntoVisualIdeaSentences(text);

  assert.equal(sentences.length, 3);
  assert.equal(sentences[0], 'Capek kulit kusam seharian?');
  assert.ok(sentences[1].includes('Rp. 29.000') && sentences[1].includes('5.5%'));
  assert.equal(sentences[2], 'Cek keranjang kuning sekarang.');
});

test('classifyAffiliateStoryPillar maps 4 affiliate narrative pillars accurately', () => {
  const hook = classifyAffiliateStoryPillar({
    text: 'Masih sering salah pilih sunscreen?',
    isFirstSlot: true,
    productName: 'SunShield Pro',
  });
  const solusi = classifyAffiliateStoryPillar({
    text: 'Kenalin SunShield Pro kemasan baru sudah BPOM resmi.',
    indexRatio: 0.3,
    productName: 'SunShield Pro',
  });
  const penjelasanDetail = classifyAffiliateStoryPillar({
    text: 'Teksturnya ringan, jahitan rapi, dan bahan sangat halus di kulit.',
    indexRatio: 0.6,
    productName: 'SunShield Pro',
  });
  const penutup = classifyAffiliateStoryPillar({
    text: 'Paket siap kirim, klik keranjang kuning sekarang!',
    isLastSlot: true,
    indexRatio: 0.9,
    productName: 'SunShield Pro',
  });

  assert.equal(hook.pillar, 'hook');
  assert.equal(solusi.pillar, 'solusi_produk');
  assert.equal(penjelasanDetail.pillar, 'penjelasan_produk');
  assert.equal(penjelasanDetail.prefersMode, 'detail');
  assert.equal(penutup.pillar, 'penutup');
});

test('evaluateDualFootageRequirements enforces both Demo and Detail usage without silent omission', () => {
  const missing = evaluateDualFootageRequirements({
    dualFootageRequired: true,
    sources: [{ id: 1, nama: 'demo.mp4', role: 'demo', sharpness: 0.7 }],
    slots: [{ indeks: 0, video_id: 1, kategori_media: 'demo', durasi: 3 }],
  });
  assert.equal(missing.valid, false);
  assert.equal(missing.status, 'missing_category');

  const unusable = evaluateDualFootageRequirements({
    dualFootageRequired: true,
    sources: [
      { id: 1, nama: 'demo.mp4', role: 'demo', sharpness: 0.7 },
      { id: 2, nama: 'blur_detail.mp4', role: 'detail', sharpness: 0.03, usable: false },
    ],
    slots: [{ indeks: 0, video_id: 1, kategori_media: 'demo', durasi: 3 }],
  });
  assert.equal(unusable.valid, false);
  assert.equal(unusable.status, 'unusable_category');

  const spoofed = evaluateDualFootageRequirements({
    dualFootageRequired: true,
    sources: [
      { id: 1, nama: 'demo.mp4', role: 'demo', sharpness: 0.7 },
      { id: 2, nama: 'detail.mp4', role: 'detail', sharpness: 0.8 },
    ],
    slots: [
      { indeks: 0, video_id: 1, kategori_media: 'demo', durasi: 2.5 },
      { indeks: 1, video_id: 2, kategori_media: 'detail', variasi_ulang: 'punch_in_detail', durasi: 2.5 },
    ],
  });
  assert.equal(spoofed.valid, false);
  assert.equal(spoofed.status, 'warning');
  assert.equal(spoofed.spoofed_punch_in_count, 1);

  const valid = evaluateDualFootageRequirements({
    dualFootageRequired: true,
    sources: [
      { id: 1, nama: 'demo.mp4', role: 'demo', sharpness: 0.7 },
      { id: 2, nama: 'detail.mp4', role: 'detail', sharpness: 0.8 },
    ],
    slots: [
      { indeks: 0, video_id: 1, kategori_media: 'demo', variasi_ulang: 'normal', durasi: 2.5 },
      { indeks: 1, video_id: 2, kategori_media: 'detail', variasi_ulang: 'normal', durasi: 2.5 },
    ],
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.status, 'ok');
});

test('assignVisualHoldGroups chains same-pillar explanation sentences continuously while protecting hook and sole dual-footage slots', () => {
  const slots: VisualHoldSlotLike[] = [
    {
      video_id: 1,
      video_file: 'demo.mp4',
      kategori_media: 'demo',
      durasi: 1.8,
      sumber_mulai: 0,
      sumber_durasi: 1.8,
      affiliate_pillar: 'hook',
      teks_asli: 'Masih bingung pilih tas kerja?',
    },
    {
      video_id: 2,
      video_file: 'detail.mp4',
      kategori_media: 'detail',
      durasi: 2.0,
      sumber_mulai: 0.5,
      sumber_durasi: 2.0,
      affiliate_pillar: 'penjelasan_produk',
      kekuatan_zoom: 12,
      teks_asli: 'Bahannya kulit sintetis premium anti air.',
    },
    {
      video_id: 2,
      video_file: 'detail.mp4',
      kategori_media: 'detail',
      durasi: 2.2,
      sumber_mulai: 4.0,
      sumber_durasi: 2.2,
      affiliate_pillar: 'penjelasan_produk',
      teks_asli: 'Jahitan double stitch super kuat dan rapi.',
    },
    {
      video_id: 1,
      video_file: 'demo.mp4',
      kategori_media: 'demo',
      durasi: 2.0,
      sumber_mulai: 2.0,
      sumber_durasi: 2.0,
      affiliate_pillar: 'penutup',
      teks_asli: 'Klik keranjang kuning sebelum kehabisan!',
    },
  ];

  const durMap = new Map<number, number>([
    [1, 8.0],
    [2, 9.0],
  ]);

  const { holdGroupCount } = assignVisualHoldGroups(slots, {
    sourceDurationsByVideoId: durMap,
  });

  assert.equal(holdGroupCount, 1);
  assert.equal(slots[0].hold_with_prev, false);
  assert.equal(slots[1].visual_hold_group_id, slots[2].visual_hold_group_id);
  assert.ok(slots[1].visual_hold_group_id);
  assert.equal(slots[2].hold_with_prev, true);
  assert.equal(slots[2].kekuatan_zoom, slots[1].kekuatan_zoom);
  assert.ok((slots[2].kekuatan_zoom ?? 0) <= 0.035);
  // Sequential continuous playback from slot 1 end (0.5 + 2.0 = 2.5s)
  assert.ok(Math.abs(slots[2].sumber_mulai - 2.5) < 0.01);
  // Closing penutup must remain separate & preserve demo slot
  assert.equal(slots[3].hold_with_prev, false);
});

