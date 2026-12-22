/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_EDITORIAL_VISION_VERSION,
  buildFourAnchorsAuditSummary,
  buildUnifiedLocalVisionPrompt,
  deteksiKontradiksiPanduanNarasi,
  ekstrakWarnaDisebut,
  penaltiVarianKonsistensi,
  turunkanSyaratDariPanduanDanNarasi,
  buildSlotAlignmentAudit,
  buildSlotSemanticContract,
  evaluateCoverageQc,
  evaluateSlotHardRequirements,
  computeAlignedSlotClipOffset,
  evaluateContractVisualMatch,
  evaluateNarrationVisualModalityMatch,
  evaluatePillarVisualAlignment,
  evaluateTrueFootageShortage,
  evaluateVisualMomentUsability,
  extractVocalStressTimeFromTextAndTimings,
  resolveFourAnchorType,
  resolvePreferredUnitFocus,
  runUnifiedEditorialBeamSearch,
  snapCutTimeToBgmBeats,
  buildClauseVisualBrief,
} from './clipcutEditorialBrain.ts';
import { classifyAffiliateStoryPillar } from '../src/utils/clipcutProEditorRules.ts';
import {
  deriveSegmentSubtype,
  inferStructuredSegmentSpec,
} from './clipcutBlueprintSync.ts';
import { generateTimelineSlotsContactStrip } from '../server/clipcut/ffmpeg.ts';
import {
  buildLocalRencanaForVideo,
  generateLocalKandidatRanked,
  validateLocalRencana,
} from '../src/utils/clipcutLocalPlanner.ts';
import { auditAndAutoFixLocalRencana } from '../src/utils/clipcutQualityAudit.ts';
import type { LocalLedgerRecord, LocalVideoRecord } from '../src/services/clipcutLocalDb.ts';
import type { CampaignConfig, Rencana } from '../src/types/clipcut.ts';
import { buatKonfigurasiDefault } from '../server/clipcut/config.ts';
import { pilihKlipGlobalOptimal } from '../server/clipcut/pipeline.ts';
import { validasiSinkronDanAlur } from '../server/clipcut/edl.ts';
import { susunRencana } from '../server/clipcut/project.ts';
import type { InfoProyek, VisualUnitAnalysis } from '../server/clipcut/types.ts';

function makeLocalCampaign(): CampaignConfig {
  return {
    id: 'camp_brain',
    title: 'Kampanye Brain Test',
    nama_produk: 'Serum Lumina',
    preset: 'ugc_natural',
    platform_target: 'tiktok',
    ritme_editing: 'cepat',
    mode_bingkai: 'crop',
    profil_warna: 'natural_crisp',
    font_gaya: 'tebal_modern',
    hook_text_default: 'Jangan skip!',
    hook_warna_tekanan: 'kuning',
    hook_gaya_teks: 'box_kontras',
    cta_text_default: 'Checkout sekarang',
    cta_jenis: 'keranjang',
    cta_alasan_default: '',
    variasi_strategi_cta: true,
    subtitle_aktif: true,
    bgm_aktif: false,
    bgm_volume: 0.15,
    transisi_gaya: 'none',
    efek_vignette: false,
    larang_pakai_ulang_ketat: false,
    order: 1,
    archived: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function makeLocalEntry(overrides: Partial<LocalLedgerRecord>): LocalLedgerRecord {
  return {
    id: `entry_${Math.random().toString(36).slice(2, 8)}`,
    filename: 'clip_brain.mp4',
    campaign_id: 'camp_brain',
    sha256: 'sha_brain',
    bucket: 'demo',
    media_role: 'hybrid',
    status: 'available',
    durasi: 6.0,
    size_bytes: 2048,
    added_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

test('evaluateVisualMomentUsability strictly blocks empty rooms, idle waiting, camera walks, and no-product scenes', () => {
  assert.equal(
    evaluateVisualMomentUsability({ empty_moment_type: 'empty_background', usable: true }).usable,
    false
  );
  assert.equal(
    evaluateVisualMomentUsability({ empty_moment_type: 'camera_setup_walk', usable: true }).usable,
    false
  );
  assert.equal(
    evaluateVisualMomentUsability({ empty_moment_type: 'idle_waiting', usable: true }).usable,
    false
  );
  assert.equal(
    evaluateVisualMomentUsability({
      has_product_visible: false,
      has_meaningful_activity: false,
      usable: true,
    }).usable,
    false
  );
  assert.equal(
    evaluateVisualMomentUsability({
      human_presence: 'none',
      has_product_visible: false,
      usable: true,
    }).usable,
    false
  );
  assert.equal(
    evaluateVisualMomentUsability({
      visual_summary: 'Orang baru berjalan menyalakan kamera dan merapikan tripod',
      usable: true,
    }).usable,
    false
  );
  assert.equal(
    evaluateVisualMomentUsability({
      visual_summary: 'Kamar kosong tanpa aktivitas atau produk',
      usable: true,
    }).usable,
    false
  );

  // Clean product closeup (no model face, product clearly shown) must pass
  assert.equal(
    evaluateVisualMomentUsability({
      human_presence: 'none',
      has_product_visible: true,
      has_meaningful_activity: true,
      empty_moment_type: 'none',
      visual_summary: 'Close-up botol Serum Lumina berkilau di meja',
      usable: true,
    }).usable,
    true
  );
});

test('local planner excludes empty/idle sub-moments inside mixed footage, never emits false footage shortage for long file, and keeps swap alternatif clean', () => {
  const campaign = makeLocalCampaign();
  const srtText = [
    '1',
    '00:00:00,000 --> 00:00:03,800',
    'Jangan sampai kulit kusam bikin penampilan kurang maksimal.',
    '',
    '2',
    '00:00:03,800 --> 00:00:08,000',
    'Kenalin Serum Lumina dengan kemasan resmi yang praktis dibawa.',
    '',
    '3',
    '00:00:08,000 --> 00:00:12,200',
    'Cukup oles merata setiap pagi supaya wajah tampak cerah alami.',
    '',
    '4',
    '00:00:12,200 --> 00:00:16,000',
    'Langsung cek keranjang kuning sekarang sebelum stoknya habis.',
  ].join('\n');

  // Empty room clip (should NEVER appear on timeline or top-5 swap recommendations)
  const emptyRoomClip = makeLocalEntry({
    id: 'clip_empty',
    filename: 'kamar_kosong.mp4',
    media_key: 'm_empty',
    bucket: 'demo',
    media_role: 'demo',
    durasi: 8.0,
    has_product_visible: false,
    has_meaningful_activity: false,
    empty_moment_type: 'empty_background',
    visual_summary: 'Ruangan kosong sebelum ada model atau produk',
    usable: true, // even if an older caller forgot usable=false, brain catches it!
  });

  // Single 28s long video covering 16s VO cleanly across multiple usable product/demo moments,
  // while its 0..4.2s intro is a camera_setup_walk that must be skipped.
  const longMasterClip = makeLocalEntry({
    id: 'clip_long_master',
    filename: 'master_review_serum_lumina.mp4',
    media_key: 'm_long',
    bucket: 'demo',
    media_role: 'hybrid',
    durasi: 28.0,
    has_product_visible: true,
    has_meaningful_activity: true,
    visual_summary: 'Review dan demo lengkap Serum Lumina dari kemasan sampai pemakaian',
    is_scroll_stopper: true,
    is_packaging_hero: true,
    brand_visibility_score: 0.9,
    visible_text_ocr: ['LUMINA', 'SERUM'],
    usable: true,
    visual_events: [
      {
        start_frac: 0.0,
        end_frac: 0.15, // 0..4.2s: walking to camera -> MUST BE BLOCKED!
        event_label: 'Kreator berjalan mendekati kamera dan atur tripod',
        shot_type: 'wide',
        polarity: 'neutral',
        motion_score: 0.7,
        sharpness_score: 0.5,
        has_product_visible: false,
        has_meaningful_activity: false,
        empty_moment_type: 'camera_setup_walk',
        usable: false,
      },
      {
        start_frac: 0.18,
        end_frac: 0.42, // 5.04..11.76s
        apex_start_frac: 0.22,
        apex_end_frac: 0.4,
        event_label: 'Ekspresi kaget menunjukkan keluhan kulit kusam ke kamera',
        shot_type: 'medium',
        polarity: 'problem',
        affiliate_pillar: 'hook',
        is_scroll_stopper: true,
        has_product_visible: true,
        has_meaningful_activity: true,
        empty_moment_type: 'none',
        motion_score: 0.85,
        sharpness_score: 0.9,
        usable: true,
        dhash: '1111222233334444',
      },
      {
        start_frac: 0.44,
        end_frac: 0.7, // 12.32..19.6s
        apex_start_frac: 0.48,
        apex_end_frac: 0.68,
        event_label: 'Menampilkan kemasan botol Serum Lumina dengan label resmi',
        shot_type: 'close_up',
        polarity: 'payoff',
        affiliate_pillar: 'solusi_produk',
        is_packaging_hero: true,
        brand_visibility_score: 0.95,
        visible_text_ocr: ['LUMINA', 'SERUM'],
        has_product_visible: true,
        has_meaningful_activity: true,
        empty_moment_type: 'none',
        motion_score: 0.45,
        sharpness_score: 0.94,
        usable: true,
        dhash: 'aaaa5555bbbb6666',
      },
      {
        start_frac: 0.72,
        end_frac: 0.98, // 20.16..27.44s
        apex_start_frac: 0.75,
        apex_end_frac: 0.95,
        event_label: 'Mengoleskan tetesan serum ke pipi hingga wajah tampak cerah',
        shot_type: 'action',
        polarity: 'process',
        affiliate_pillar: 'penjelasan_produk',
        has_product_visible: true,
        has_meaningful_activity: true,
        empty_moment_type: 'none',
        motion_score: 0.76,
        sharpness_score: 0.92,
        usable: true,
        dhash: 'ffff0000eeee1111',
      },
    ],
  });

  const video: LocalVideoRecord = {
    id: 'vid_long_1',
    campaign_id: 'camp_brain',
    proyek_key: 'camp_brain__vid_long_1',
    title: 'Master Panjang 28 Detik',
    order: 1,
    vo_file: 'vo.mp3',
    skrip_file: 'vo.srt',
    vo_entry_id: 'vo_1',
    detail_files: [],
    demo_files: ['kamar_kosong.mp4', 'master_review_serum_lumina.mp4'],
    umum_files: [],
    detail_entry_ids: [],
    demo_entry_ids: ['clip_empty', 'clip_long_master'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: false,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 16.0,
    footage_durasi_total: 28.0,
    peringatan: [],
    slot_count: 0,
    script_text:
      'Jangan sampai kulit kusam bikin penampilan kurang maksimal. Kenalin Serum Lumina dengan kemasan resmi yang praktis dibawa. Cukup oles merata setiap pagi supaya wajah tampak cerah alami. Langsung cek keranjang kuning sekarang sebelum stoknya habis.',
    srt_text: srtText,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const sourceEntries = [emptyRoomClip, longMasterClip];
  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 16.0,
    scriptText: video.script_text!,
    srtText,
    sourceEntries,
    bgmFiles: [],
  });

  // 1. Empty room clip must NEVER appear on timeline
  assert.ok(rencana.slot.length >= 4);
  assert.ok(
    rencana.slot.every((s) => s.video_file !== 'kamar_kosong.mp4'),
    'Empty room clip must never be scheduled'
  );

  // 2. Camera setup walk segment (0..4.2s) inside master_review_serum_lumina.mp4 must NEVER be used
  for (const s of rencana.slot) {
    assert.ok(
      s.sumber_mulai >= 4.2,
      `Expected slot #${s.indeks} to skip camera-setup 0..4.2s segment, got ${s.sumber_mulai}s`
    );
  }

  // 3. NO false "Stok footage lebih pendek dari durasi VO" warning on 28s master video!
  assert.equal(Boolean(rencana.ringkasan?.footage_lebih_pendek_dari_vo), false);
  const val = validateLocalRencana(rencana);
  assert.ok(
    !val.peringatan_alur.some((p) => /lebih pendek/i.test(p)),
    `Unexpected false footage shortage warning: ${JSON.stringify(val.peringatan_alur)}`
  );

  // 4. Swap modal top-5 recommendations exclude empty room clip, and semua_kandidat ranks it at the bottom
  const ranked = generateLocalKandidatRanked(rencana, 1, sourceEntries);
  assert.ok(
    ranked.alternatif.every((c) => c.video_file !== 'kamar_kosong.mp4'),
    'Curated swap alternatif must exclude empty room clip'
  );
  const emptyItems = ranked.semua_kandidat.filter((c) => c.video_file === 'kamar_kosong.mp4');
  assert.ok(emptyItems.every((c) => (c.skor_kecocokan ?? 0) <= 10));
});

test('auditAndAutoFixLocalRencana detects and replaces slot pointing to empty/no-product moment', () => {
  const dirtyRencana: Rencana = {
    proyek: 'p_empty_fix',
    audio: 'vo.wav',
    durasi_audio: 6.0,
    produk: {
      nama_produk: 'Serum Lumina',
      kategori_produk: 'skincare',
      daftar_bukti: [],
      hook_text: 'Stop!',
      cta_text: 'Checkout!',
      preset: 'ugc_natural',
    },
    pengaturan: { trim_hening_vo: false },
    video_sumber: [
      { id: 1, file: 'tembok_kosong.mp4', path: 'm_bad', durasi: 5.0, role: 'demo' },
      { id: 2, file: 'demo_bagus.mp4', path: 'm_good', durasi: 6.0, role: 'demo' },
    ],
    slot: [
      {
        indeks: 0,
        mulai: 0,
        akhir: 3.0,
        durasi: 3.0,
        teks_asli: 'Coba pakai serum ini setiap pagi.',
        teks_terjemahan: 'Coba pakai serum ini setiap pagi.',
        padat: false,
        video_id: 1,
        video_file: 'tembok_kosong.mp4',
        video_path: 'm_bad',
        sumber_mulai: 0,
        sumber_durasi: 3.0,
        faktor_slowmo: 1,
        arah_zoom: 'in',
        kekuatan_zoom: 0.03,
        jenis_bidikan: 'wide',
        isi_utama: null,
        peran_alur: 'hook',
        alasan: '',
        label_bukti: [],
        terkunci: false,
        kategori_media: 'demo',
      },
      {
        indeks: 1,
        mulai: 3.0,
        akhir: 6.0,
        durasi: 3.0,
        teks_asli: 'Klik keranjang kuning sekarang juga.',
        teks_terjemahan: 'Klik keranjang kuning sekarang juga.',
        padat: false,
        video_id: 2,
        video_file: 'demo_bagus.mp4',
        video_path: 'm_good',
        sumber_mulai: 1.0,
        sumber_durasi: 3.0,
        faktor_slowmo: 1,
        arah_zoom: 'out',
        kekuatan_zoom: 0.03,
        jenis_bidikan: 'medium',
        isi_utama: null,
        peran_alur: 'cta',
        alasan: '',
        label_bukti: [],
        terkunci: false,
        kategori_media: 'demo',
      },
    ],
  };

  const sources: LocalLedgerRecord[] = [
    makeLocalEntry({
      id: 'm_bad',
      filename: 'tembok_kosong.mp4',
      media_key: 'm_bad',
      durasi: 5.0,
      has_product_visible: false,
      has_meaningful_activity: false,
      empty_moment_type: 'empty_background',
      visual_summary: 'Dinding kamar kosong tanpa produk',
      usable: false,
    }),
    makeLocalEntry({
      id: 'm_good',
      filename: 'demo_bagus.mp4',
      media_key: 'm_good',
      durasi: 6.0,
      has_product_visible: true,
      has_meaningful_activity: true,
      empty_moment_type: 'none',
      visual_summary: 'Model mengoleskan serum sambil menunjukkan botol produk',
      usable: true,
      best_moments: [
        {
          start_sec: 1.2,
          end_sec: 4.5,
          start_frac: 0.2,
          end_frac: 0.75,
          score: 94,
          sharpness: 0.9,
          motion: 0.7,
          avg_luma: 0.55,
          recommended_mode: 'demo',
          label: 'Demo produk jelas',
        },
      ],
    }),
  ];

  const fixed = auditAndAutoFixLocalRencana({
    rencana: dirtyRencana,
    sourceEntries: sources,
    voDuration: 6.0,
    applyFix: true,
  });

  assert.equal(fixed.rencana.slot[0].video_file, 'demo_bagus.mp4');
  assert.ok(fixed.fixedCount >= 1);
});

test('server pilihKlipGlobalOptimal and validasiSinkronDanAlur avoid empty units and suppress false shortage warnings on sliced 28s footage', () => {
  const cfg = buatKonfigurasiDefault();
  const durAudio = 14.0;
  const durasiVideo = [28.0, 5.0];

  const analyzedUnits: VisualUnitAnalysis[] = [
    {
      unit: 0,
      video: 1, // empty idle clip -> marked is_unusable
      a: 0,
      b: 5.0,
      durasi: 5.0,
      gerak: 0.1,
      kecemerlangan: 0.6,
      kontras_ketajaman: 0.5,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: 'wide',
      is_unusable: true,
      empty_moment_type: 'empty_background',
      has_product_visible: false,
      has_meaningful_activity: false,
      vision_score: 95, // high bait score, must still be excluded!
      visual_summary: 'Latar belakang kamar kosong',
    },
    {
      unit: 1,
      video: 0, // clean long unit 0..28s sliced into multiple non-overlapping slots
      a: 2.0,
      b: 28.0,
      durasi: 26.0,
      gerak: 0.68,
      kecemerlangan: 0.85,
      kontras_ketajaman: 0.88,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: 'action',
      is_unusable: false,
      has_product_visible: true,
      has_meaningful_activity: true,
      empty_moment_type: 'none',
      vision_score: 86,
      visual_summary: 'Demo produk lengkap dari kemasan sampai pemakaian',
    },
  ];

  const slots = [
    { mulai: 0, akhir: 3.5, teks_asli: 'Stop scroll kulit kusam.', peran_alur: 'Hook', fase_pacing: 'opening' },
    { mulai: 3.5, akhir: 7.0, teks_asli: 'Kenalin serum lumina baru.', peran_alur: 'Solusi', fase_pacing: 'body' },
    { mulai: 7.0, akhir: 10.5, teks_asli: 'Oles merata ke seluruh wajah.', peran_alur: 'Demo', fase_pacing: 'body' },
    { mulai: 10.5, akhir: 14.0, teks_asli: 'Cek keranjang sekarang.', peran_alur: 'CTA', fase_pacing: 'closing' },
  ];

  const { chosenPerSlot, footageShortageReuse } = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits,
    durasiVideo,
    cfg,
    videoRoles: ['hybrid', 'demo'],
    strictNoReuse: false,
    durAudio,
  });

  // 1. Unusable unit 0 must NEVER be picked
  assert.ok(
    chosenPerSlot.every((c) => c.video === 0 && c.unit === 1),
    'Server optimizer must exclude is_unusable unit'
  );
  // 2. Footage is 33s total (> 14s VO) sliced without overlapping -> no false shortage!
  assert.equal(footageShortageReuse, false);

  const infoProyek: InfoProyek = {
    folder: '/tmp/test_brain',
    nama: 'test_brain',
    nama_produk: 'Serum Lumina',
    kategori_produk: 'skincare',
    bahasa: 'id',
    daftar_bukti: [],
    hook_text: 'Stop!',
    cta_text: 'Checkout!',
    preset: 'ugc_natural',
    hook_varian: [],
    pengaturan: cfg,
    sumber_config: 'default',
  };

  const rencana = susunRencana({
    infoProyek,
    cfg,
    fileAudio: '/tmp/test_brain/vo.mp3',
    durAudio,
    videoSah: ['/tmp/test_brain/master_28s.mp4', '/tmp/test_brain/empty_5s.mp4'],
    durasiVideo,
    slots,
    pilihan: chosenPerSlot,
    pakaiUlang: chosenPerSlot.filter((c) => c.pakai_ulang_slot).length,
    catatanTambahan: { footage_lebih_pendek_dari_vo: footageShortageReuse },
  });

  const valServer = validasiSinkronDanAlur(rencana);
  assert.ok(
    !valServer.peringatan_alur.some((w) => /lebih pendek/i.test(w)),
    `Unexpected server shortage warning: ${JSON.stringify(valServer.peringatan_alur)}`
  );
});

test('evaluateTrueFootageShortage accurately differentiates sliced sufficient footage vs genuine overlap shortage', () => {
  // 1 video of 25s sliced cleanly across 15s VO -> NOT a shortage
  assert.equal(
    evaluateTrueFootageShortage({
      totalUniqueSourceDuration: 25.0,
      durAudio: 15.0,
      slots: [
        { video_id: 0, sumber_mulai: 1.0, sumber_durasi: 4.0 },
        { video_id: 0, sumber_mulai: 6.0, sumber_durasi: 4.0 },
        { video_id: 0, sumber_mulai: 11.0, sumber_durasi: 4.0 },
        { video_id: 0, sumber_mulai: 16.0, sumber_durasi: 3.0 },
      ],
      videoDurationsById: new Map([[0, 25.0]]),
    }),
    false
  );

  // Total 5s video looped across 14s VO with overlapping slots -> GENUINE shortage
  assert.equal(
    evaluateTrueFootageShortage({
      totalUniqueSourceDuration: 5.0,
      durAudio: 14.0,
      slots: [
        { video_id: 0, sumber_mulai: 0.0, sumber_durasi: 3.5 },
        { video_id: 0, sumber_mulai: 1.5, sumber_durasi: 3.5 },
        { video_id: 0, sumber_mulai: 0.2, sumber_durasi: 3.5 },
      ],
      videoDurationsById: new Map([[0, 5.0]]),
    }),
    true
  );

  // Beam search smoke check: unusable candidate is never selected when usable candidates exist
  const beam = runUnifiedEditorialBeamSearch({
    slots: [{ isPriorityHeroSlot: true }, { isPriorityHeroSlot: false }],
    scoredMatrix: [
      [
        { unitId: 1, videoId: 1, binKey: 'b1', startSec: 0, durationSec: 2, score: 9.9, shotType: 'wide', isUnusable: true },
        { unitId: 2, videoId: 2, binKey: 'b2', startSec: 0, durationSec: 2, score: 1.5, shotType: 'action', isUnusable: false },
      ],
      [
        { unitId: 3, videoId: 2, binKey: 'b3', startSec: 3, durationSec: 2, score: 1.4, shotType: 'close-up', isUnusable: false },
      ],
    ],
    videoCount: 2,
  });
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 2);
  assert.equal(beam.chosenPerSlot[1].candidate.unitId, 3);
  assert.equal(beam.overlapReuseCount, 0);
});

test('Fase 1: shared computeAlignedSlotClipOffset, extractVocalStressTime, and resolvePreferredUnitFocus sync apex to vocal stress', () => {
  const stress = extractVocalStressTimeFromTextAndTimings({
    text: 'Lihat hasil glowing langsung saat dioles ke kulit',
    slotStart: 2.0,
    slotEnd: 4.5,
    prosody200ms: [
      { t: 2.2, rms: 0.08 },
      { t: 2.6, rms: 0.1 },
      { t: 3.1, rms: 0.29 },
      { t: 3.8, rms: 0.09 },
    ],
    productName: 'Serum Glowvita',
  });
  assert.ok(stress.vocalStressTime > 2.0 && stress.vocalStressTime < 4.5);
  assert.ok(stress.vocalStressWord);

  // Align apex_peak_t (4.2s) inside unit [1.0..7.0] to vocalStressRel=1.1s -> startOffset ~ 3.1s
  const aligned = computeAlignedSlotClipOffset({
    unitStart: 1.0,
    unitEnd: 7.0,
    slotDuration: 2.5,
    isOpeningHook: false,
    vocalStressRel: 1.1,
    isActionPeak: true,
    apexStart: 3.8,
    apexEnd: 4.6,
    apexPeakT: 4.2,
    preRollStart: 1.2,
  });
  assert.ok(Math.abs(aligned.startOffset - 3.1) <= 0.05);
  assert.ok(aligned.apexSyncOffsetMs != null && Math.abs(aligned.apexSyncOffsetMs) <= 60);

  // Classic pre_roll_start preserved when vocalStressRel is absent
  const noStress = computeAlignedSlotClipOffset({
    unitStart: 0,
    unitEnd: 5.0,
    slotDuration: 2.0,
    isOpeningHook: false,
    isActionPeak: true,
    apexStart: 1.8,
    apexEnd: 2.5,
    preRollStart: 1.48,
  });
  assert.equal(noStress.startOffset, 1.48);

  const focus = resolvePreferredUnitFocus({
    brandFocusBox: { x: 0.6, y: 0.2, w: 0.2, h: 0.4 },
    focusX: 0.5,
    focusY: 0.5,
  });
  assert.equal(focus.focusX, 0.7);
  assert.equal(focus.focusY, 0.4);
  assert.deepEqual(focus.effectiveRoiBox, { x: 0.6, y: 0.2, w: 0.2, h: 0.4 });
});

test('Fase 1: local planner differentiates sub-events within the same clip via cueSemanticSimByKey and syncs apex to vocal stress', async () => {
  const campaign = makeLocalCampaign();
  const srtText = [
    '1',
    '00:00:00,000 --> 00:00:02,200',
    'Perhatikan baik-baik momen pertama ini.',
    '',
    '2',
    '00:00:02,200 --> 00:00:5,000',
    'Sekarang fokus ke bagian kedua yang jauh lebih detail.',
  ].join('\n');

  const multiEventEntry = makeLocalEntry({
    id: 'clip_multi_sub',
    filename: 'klip_panjang.mp4',
    media_key: 'm_multi_sub',
    bucket: 'demo',
    media_role: 'hybrid',
    durasi: 18.0,
    usable: true,
    visual_summary: 'Dua bagian produk',
    visual_events: [
      {
        start_frac: 0.05,
        end_frac: 0.45, // 0.9s .. 8.1s
        apex_start_frac: 0.15,
        apex_end_frac: 0.3,
        event_label: 'Bagian awal netral',
        shot_type: 'medium',
        polarity: 'neutral',
        motion_score: 0.6,
        sharpness_score: 0.85,
        usable: true,
      },
      {
        start_frac: 0.55,
        end_frac: 0.95, // 9.9s .. 17.1s
        apex_start_frac: 0.68, // 12.24s
        apex_end_frac: 0.82, // 14.76s -> apexPeak = 13.5s
        event_label: 'Bagian akhir fokus detail',
        shot_type: 'close-up',
        polarity: 'neutral',
        motion_score: 0.62,
        sharpness_score: 0.9,
        brand_focus_box: { x: 0.25, y: 0.35, w: 0.3, h: 0.3 },
        usable: true,
      },
    ],
  });

  const video: LocalVideoRecord = {
    id: 'vid_sub_emb',
    campaign_id: 'camp_brain',
    proyek_key: 'camp_brain__vid_sub_emb',
    title: 'Uji Sub-Event Semantic & Apex Sync',
    order: 1,
    vo_file: 'vo.mp3',
    skrip_file: 'vo.srt',
    vo_entry_id: 'vo_1',
    detail_files: [],
    demo_files: ['klip_panjang.mp4'],
    umum_files: [],
    detail_entry_ids: [],
    demo_entry_ids: ['clip_multi_sub'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: false,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 5.0,
    footage_durasi_total: 18.0,
    peringatan: [],
    slot_count: 0,
    script_text: 'Perhatikan baik-baik momen pertama ini. Sekarang fokus ke bagian kedua yang jauh lebih detail.',
    srt_text: srtText,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  // Semantic similarity explicitly favors ev:1 for cue 0 and ev:0 for cue 1
  const cueSemanticSimByKey: Array<Record<string, number>> = [
    { 'clip_multi_sub::ev:0': 0.25, 'clip_multi_sub::ev:1': 0.92, 'clip_multi_sub::clip': 0.5 },
    { 'clip_multi_sub::ev:0': 0.91, 'clip_multi_sub::ev:1': 0.22, 'clip_multi_sub::clip': 0.5 },
  ];

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 5.0,
    scriptText: video.script_text!,
    srtText,
    sourceEntries: [multiEventEntry],
    bgmFiles: [],
    cueSemanticSimByKey,
  });

  assert.equal(rencana.slot.length, 2);
  // Slot 0 should lock onto sub-event 1 (9.9..17.1s) thanks to ev:1 semantic score 0.92
  assert.ok(rencana.slot[0].sumber_mulai >= 9.5, `Expected Slot 0 inside ev:1 (>=9.5s), got ${rencana.slot[0].sumber_mulai}`);
  // Slot 1 should lock onto sub-event 0 (0.9..8.1s) thanks to ev:0 semantic score 0.91
  assert.ok(rencana.slot[1].sumber_mulai <= 8.2, `Expected Slot 1 inside ev:0 (<=8.2s), got ${rencana.slot[1].sumber_mulai}`);
  assert.ok(rencana.slot[0].vocal_stress_time != null);
  assert.ok(rencana.slot[0].focus_x === 0.4 && rencana.slot[0].focus_y === 0.5);

  // Contact strip graceful fallback on missing video paths
  const emptyStrip = await generateTimelineSlotsContactStrip({
    slots: [{ slotIdx: 0, videoPath: '/nonexistent/path/video.mp4', timestampSec: 1.0 }],
    outJpgPath: '/tmp/clipcut_nonexistent_strip.jpg',
  });
  assert.equal(emptyStrip, null);
});

test('Fase 2: evaluateNarrationVisualModalityMatch scores human presence, shot scale, macro texture, and action/object overlap', () => {
  // 1. Face/skin narration penalizes none vs half_body
  const faceNoPerson = evaluateNarrationVisualModalityMatch({
    spokenText: 'Lihat wajah glowing bebas flek hitam di pipi',
    humanPresence: 'none',
    shotType: 'close-up',
  });
  const faceWithPerson = evaluateNarrationVisualModalityMatch({
    spokenText: 'Lihat wajah glowing bebas flek hitam di pipi',
    humanPresence: 'half_body',
    shotType: 'medium',
  });
  assert.ok(faceNoPerson.deltaNorm < 0);
  assert.ok(faceWithPerson.deltaNorm > faceNoPerson.deltaNorm);

  // 2. Wearable fit narration needs body framing
  const fitHandsOnly = evaluateNarrationVisualModalityMatch({
    spokenText: 'Potongan nyaman dipakai dan cutting rapi seharian',
    humanPresence: 'hands_or_fingers_only',
  });
  const fitFullBody = evaluateNarrationVisualModalityMatch({
    spokenText: 'Potongan nyaman dipakai dan cutting rapi seharian',
    humanPresence: 'full_body',
  });
  assert.ok(fitHandsOnly.deltaNorm < 0);
  assert.ok(fitFullBody.deltaNorm > 0);

  // 3. Macro texture + visible actions/objects boost
  const macroWide = evaluateNarrationVisualModalityMatch({
    spokenText: 'Lihat tekstur serat lembut dan oles merata di tangan',
    humanPresence: 'none',
    shotType: 'wide',
    macroDetailQuality: 0.2,
  });
  const macroCloseupMatch = evaluateNarrationVisualModalityMatch({
    spokenText: 'Lihat tekstur serat lembut dan oles merata di tangan',
    humanPresence: 'hands_or_fingers_only',
    shotType: 'close-up',
    macroDetailQuality: 0.85,
    visibleActions: ['oles', 'usap'],
    visibleObjects: ['tekstur', 'serat'],
  });
  assert.ok(macroWide.deltaNorm < 0);
  assert.ok(macroCloseupMatch.deltaNorm >= 0.18);
  assert.ok(macroCloseupMatch.matchedTokens.includes('oles'));
  assert.ok(macroCloseupMatch.matchedTokens.includes('tekstur'));
});

test('Fase 2: snapCutTimeToBgmBeats snaps flexible cut boundaries within tolerance and respects speech valleys', () => {
  const snapped = snapCutTimeToBgmBeats({
    cutTime: 2.84,
    minTime: 1.5,
    maxTime: 4.5,
    beatsBgm: [1.0, 2.0, 2.95, 4.0],
    silences: [{ start: 2.75, end: 3.05 }],
    maxShiftSec: 0.22,
  });
  assert.equal(snapped.snapped, true);
  assert.equal(snapped.time, 2.95);

  // Beat outside pause valley and > 0.09s away must NOT break active speech pause
  const preservedPause = snapCutTimeToBgmBeats({
    cutTime: 2.82,
    minTime: 1.5,
    maxTime: 4.5,
    beatsBgm: [2.64],
    silences: [{ start: 2.78, end: 2.92 }],
    maxShiftSec: 0.22,
  });
  assert.equal(preservedPause.snapped, false);
});

test('Fase 2: local planner applies storyBeats, bgmBeats cut snapping, and full anti_match/modality guards', () => {
  const campaign = makeLocalCampaign();
  campaign.bgm_aktif = true;
  const srtText = [
    '1',
    '00:00:00,000 --> 00:00:02,850',
    'Jangan biarkan pakaian kusut merusak penampilan saat meeting.',
    '',
    '2',
    '00:00:02,850 --> 00:00:06,000',
    'Bahan ini nyaman dipakai seharian dengan cutting rapi di badan.',
  ].join('\n');

  const wrongModalClip = makeLocalEntry({
    id: 'clip_wrong_modal',
    filename: 'kemeja_kusut_meja.mp4',
    media_key: 'm_wrong',
    bucket: 'demo',
    media_role: 'demo',
    durasi: 8.0,
    usable: true,
    human_presence: 'none',
    shot_type: 'wide',
    anti_match_tags: ['nyaman', 'dipakai', 'cutting'],
    visual_summary: 'Kemasan kotak di atas meja',
    visual_events: [
      {
        start_frac: 0.1,
        end_frac: 0.9,
        event_label: 'Kemasan kotak di atas meja tanpa model',
        shot_type: 'wide',
        human_presence: 'none',
        anti_match_tags: ['nyaman', 'dipakai', 'cutting'],
        polarity: 'neutral',
        motion_score: 0.3,
        sharpness_score: 0.85,
        usable: true,
      },
    ],
  });

  const rightBodyClip = makeLocalEntry({
    id: 'clip_right_body',
    filename: 'fitting_model_ootd.mp4',
    media_key: 'm_right',
    bucket: 'demo',
    media_role: 'demo',
    durasi: 10.0,
    usable: true,
    human_presence: 'full_body',
    shot_type: 'medium',
    visual_summary: 'Model memakai pakaian rapi saat fitting',
    visual_events: [
      {
        start_frac: 0.1,
        end_frac: 0.9,
        event_label: 'Model mengenakan pakaian dengan cutting rapi di badan',
        shot_type: 'medium',
        human_presence: 'full_body',
        visible_actions: ['dipakai', 'fitting'],
        visible_objects: ['cutting', 'pakaian'],
        polarity: 'payoff',
        motion_score: 0.65,
        sharpness_score: 0.9,
        usable: true,
      },
    ],
  });

  const video: LocalVideoRecord = {
    id: 'vid_f2',
    campaign_id: 'camp_brain',
    proyek_key: 'camp_brain__vid_f2',
    title: 'Uji Modality & Beat Sync',
    order: 1,
    vo_file: 'vo.mp3',
    skrip_file: 'vo.srt',
    vo_entry_id: 'vo_1',
    detail_files: [],
    demo_files: ['kemeja_kusut_meja.mp4', 'fitting_model_ootd.mp4'],
    umum_files: [],
    detail_entry_ids: [],
    demo_entry_ids: ['clip_wrong_modal', 'clip_right_body'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: false,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 6.0,
    footage_durasi_total: 18.0,
    peringatan: [],
    slot_count: 0,
    script_text:
      'Jangan biarkan pakaian kusut merusak penampilan saat meeting. Bahan ini nyaman dipakai seharian dengan cutting rapi di badan.',
    srt_text: srtText,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 6.0,
    scriptText: video.script_text!,
    srtText,
    sourceEntries: [wrongModalClip, rightBodyClip],
    bgmFiles: ['bgm_upbeat.mp3'],
    bgmBeats: { beats: [0.5, 1.5, 2.98, 4.5, 5.5], bpm: 120 },
    storyBeats: [
      {
        slot_idx: 0,
        target_mood: 'tegang',
        target_energy: 9,
        visual_metaphor: 'ekspresi terganggu pakaian kusut',
        contrast_role: 'setup',
        transition_hint: 'hard_cut',
      },
      {
        slot_idx: 1,
        target_mood: 'triumphant',
        target_energy: 8,
        visual_metaphor: 'model percaya diri memakai fitting rapi',
        contrast_role: 'climax_payoff',
        transition_hint: 'beat_drop',
      },
    ],
    narrativeGenre: 'affiliate_persuasion',
  });

  assert.equal(rencana.slot.length, 2);
  // Slot 1 must pick fitting_model_ootd.mp4 due to modality + anti_match guard
  assert.equal(rencana.slot[1].video_file, 'fitting_model_ootd.mp4');
  // Beat snap pulled cut boundary ~2.85s onto BGM beat 2.98s
  assert.ok(Math.abs(rencana.slot[0].akhir - 2.98) <= 0.05, `Expected beat-snapped boundary ~2.98, got ${rencana.slot[0].akhir}`);
  assert.equal(rencana.slot[1].transition_in, 'beat_drop');
  assert.equal(rencana.slot[1].emotion_tone, 'triumphant');
  assert.equal(rencana.slot[1].visual_metaphor, 'model percaya diri memakai fitting rapi');
  assert.equal(rencana.ringkasan?.beat_sync_aktif, true);
  assert.equal(rencana.ringkasan?.bgm_bpm, 120);
});

test('Fase 3: empty_transition gate, 4-stage story-arc pillar alignment, and core-pillar beam continuity', () => {
  // 1. Empty transition moments (whip pan, camera shift, empty panning) are strictly blocked
  const transVerdict = evaluateVisualMomentUsability({
    empty_moment_type: 'empty_transition',
    has_product_visible: false,
    has_meaningful_activity: false,
  });
  assert.equal(transVerdict.usable, false);
  assert.equal(transVerdict.emptyType, 'empty_transition');

  const textTransVerdict = evaluateVisualMomentUsability({
    event_label: 'transisi kosong panning kamera bergeser antar pose',
    has_product_visible: false,
    has_meaningful_activity: false,
  });
  assert.equal(textTransVerdict.usable, false);
  assert.equal(textTransVerdict.emptyType, 'empty_transition');

  // 2. 4-Stage Story-Arc Classification & Visual Alignment:
  // Hook -> Pengenalan Produk & Brand -> Detail Close-Up -> Closing (Pemakaian / Pilihan Warna)
  const pIntro = classifyAffiliateStoryPillar({
    text: 'Ini dia Lumina Serum, solusi praktis untuk kulit kusam',
    roleOrSegment: 'Solusi',
    fasePacing: 'body',
    productName: 'Lumina Serum',
    indexRatio: 0.25,
  });
  assert.equal(pIntro.pillar, 'solusi_produk');

  const pDetail = classifyAffiliateStoryPillar({
    text: 'Lihat tekstur bahan lembut dan jahitan rapi di bagian kerah',
    roleOrSegment: 'Bukti',
    fasePacing: 'body',
    indexRatio: 0.55,
  });
  assert.equal(pDetail.pillar, 'penjelasan_produk');
  assert.equal(pDetail.prefersMode, 'detail');

  const pClosingColor = classifyAffiliateStoryPillar({
    text: 'Tersedia banyak pilihan warna menarik, buruan checkout di keranjang',
    roleOrSegment: 'CTA',
    fasePacing: 'closing',
    isLastSlot: true,
    indexRatio: 1.0,
  });
  assert.equal(pClosingColor.pillar, 'penutup');

  const alignBrand = evaluatePillarVisualAlignment({
    slotPillar: 'solusi_produk',
    isPackagingHero: true,
    brandVisibilityScore: 0.85,
    contentCategory: 'kemasan',
  });
  const alignGenericBroll = evaluatePillarVisualAlignment({
    slotPillar: 'solusi_produk',
    isPackagingHero: false,
    brandVisibilityScore: 0,
    contentCategory: 'broll',
  });
  assert.ok(alignBrand.score > alignGenericBroll.score + 0.4);

  const alignClosingVariant = evaluatePillarVisualAlignment({
    slotPillar: 'penutup',
    hasColorVariants: true,
    textBlob: 'showcase pilihan warna lengkap',
  });
  const alignClosingInUse = evaluatePillarVisualAlignment({
    slotPillar: 'penutup',
    isProductInUse: true,
    contentCategory: 'demo_pemakaian',
  });
  assert.ok(alignClosingVariant.isStrongMatch);
  assert.ok(alignClosingInUse.isStrongMatch);

  // 3. Core pillar beam search allows consecutive detail close-ups when narration explains multiple product details
  const beam = runUnifiedEditorialBeamSearch({
    slots: [
      { isPriorityHeroSlot: true, pillar: 'penjelasan_produk', isCorePillar: true, preferDetail: true },
      { isPriorityHeroSlot: true, pillar: 'penjelasan_produk', isCorePillar: true, preferDetail: true },
    ],
    scoredMatrix: [
      [
        { unitId: 10, videoId: 1, binKey: '1_b0', startSec: 0, durationSec: 2, score: 2.8, shotType: 'close-up', role: 'detail', pillarFitScore: 0.45 },
        { unitId: 11, videoId: 2, binKey: '2_b0', startSec: 0, durationSec: 2, score: 2.1, shotType: 'wide', role: 'demo', pillarFitScore: -0.1 },
      ],
      [
        { unitId: 12, videoId: 3, binKey: '3_b0', startSec: 0, durationSec: 2, score: 2.75, shotType: 'close-up', role: 'detail', pillarFitScore: 0.45 },
        { unitId: 13, videoId: 2, binKey: '2_b1', startSec: 3, durationSec: 2, score: 2.2, shotType: 'wide', role: 'demo', pillarFitScore: -0.1 },
      ],
    ],
    videoCount: 3,
    hasDetailAndDemo: true,
    enforceRoleQuota: true,
  });
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 10);
  assert.equal(beam.chosenPerSlot[1].candidate.unitId, 12);
});

test('Fase 4: temporal activity direction (entry_approach vs exit_winddown) and unboxing reveal sequence', () => {
  // 1. Model leaving frame / ending activity to turn off camera MUST be blocked even with high motion
  const exitVerdict = evaluateVisualMomentUsability({
    activity_phase: 'exit_winddown',
    motion_score: 0.85,
    sharpness_score: 0.72,
    has_product_visible: true,
    has_meaningful_activity: true,
    event_label: 'model berjalan menjauh meninggalkan frame untuk mematikan kamera',
  });
  assert.equal(exitVerdict.usable, false);

  const exitTextVerdict = evaluateVisualMomentUsability({
    motion_score: 0.75,
    event_label: 'menaruh kembali produk dan berjalan pergi meninggalkan frame',
  });
  assert.equal(exitTextVerdict.usable, false);

  // 2. Model entering frame / approaching camera with product MUST be usable
  const entryVerdict = evaluateVisualMomentUsability({
    activity_phase: 'entry_approach',
    motion_score: 0.68,
    sharpness_score: 0.74,
    has_product_visible: true,
    has_meaningful_activity: true,
    event_label: 'model masuk frame mendekati kamera sambil mengangkat produk',
  });
  assert.equal(entryVerdict.usable, true);

  // 3. Unboxing sequence (sealed -> opening -> product + brand reveal) outscores random product shot for solusi_produk
  const fullUnboxing = evaluatePillarVisualAlignment({
    slotPillar: 'solusi_produk',
    unboxingStage: 'full_unboxing_sequence',
    isPackagingHero: true,
    brandVisibilityScore: 0.88,
    contentCategory: 'kemasan',
  });
  const randomShot = evaluatePillarVisualAlignment({
    slotPillar: 'solusi_produk',
    unboxingStage: 'none',
    isPackagingHero: false,
    brandVisibilityScore: 0.1,
    contentCategory: 'broll',
  });
  assert.ok(fullUnboxing.isStrongMatch);
  assert.ok(fullUnboxing.score > randomShot.score + 0.5);
  assert.ok(randomShot.missingRequirementHint && randomShot.missingRequirementHint.length > 10);

  // 4. End-to-end local planner test with mixed temporal phases & unboxing reveal
  const campaign = makeLocalCampaign();
  const video = {
    id: 'vid_f4',
    title: 'Lumina Serum',
    order: 1,
    vo_file: 'vo.mp3',
    skrip_file: 'skrip.txt',
    detail_files: ['detail_tekstur.mp4'],
    demo_files: ['hook_dan_exit.mp4', 'unboxing_lumina.mp4', 'closing_pemakaian.mp4'],
    umum_files: [],
    detail_entry_ids: ['e_detail'],
    demo_entry_ids: ['e_hook_exit', 'e_unbox', 'e_close'],
    umum_entry_ids: [],
    script_text:
      'Kusam bikin gak pede? Kenalin Lumina Serum dengan kemasan segel resmi. Tekstur cairannya ringan cepat meresap. Pakai rutin setiap pagi untuk hasil glowing!',
  } as unknown as LocalVideoRecord;

  const entryHookExit = makeLocalEntry({
    id: 'e_hook_exit',
    campaign_id: campaign.id,
    filename: 'hook_dan_exit.mp4',
    bucket: 'demo',
    durasi: 6.0,
    usable: true,
    visual_summary: 'model masuk frame lalu di akhir meninggalkan frame',
    visual_events: [
      {
        start_frac: 0.0,
        end_frac: 0.5,
        apex_start_frac: 0.08,
        apex_end_frac: 0.45,
        event_label: 'model masuk frame mendekati kamera memegang serum',
        shot_type: 'action',
        polarity: 'problem',
        motion_score: 0.72,
        sharpness_score: 0.78,
        activity_phase: 'entry_approach',
        affiliate_pillar: 'hook',
        is_scroll_stopper: true,
        has_product_visible: true,
        has_meaningful_activity: true,
        usable: true,
      },
      {
        start_frac: 0.52,
        end_frac: 1.0,
        event_label: 'model meninggalkan frame hendak mematikan kamera',
        shot_type: 'wide',
        polarity: 'neutral',
        motion_score: 0.88,
        sharpness_score: 0.7,
        activity_phase: 'exit_winddown',
        has_product_visible: true,
        has_meaningful_activity: false,
        usable: false,
      },
    ],
  });

  const entryUnbox = makeLocalEntry({
    id: 'e_unbox',
    campaign_id: campaign.id,
    filename: 'unboxing_lumina.mp4',
    bucket: 'demo',
    durasi: 5.0,
    usable: true,
    is_packaging_hero: true,
    is_unboxing_reveal: true,
    brand_visibility_score: 0.9,
    visible_text_ocr: ['Lumina', 'Serum'],
    visual_summary: 'buka kemasan kotak tersegel hingga botol Lumina Serum terlihat',
    visual_events: [
      {
        start_frac: 0.0,
        end_frac: 1.0,
        apex_start_frac: 0.15,
        apex_end_frac: 0.9,
        event_label: 'proses unboxing buka segel kotak hingga merek Lumina terlihat',
        shot_type: 'medium',
        polarity: 'process',
        motion_score: 0.58,
        sharpness_score: 0.82,
        activity_phase: 'active_process',
        unboxing_stage: 'full_unboxing_sequence',
        affiliate_pillar: 'solusi_produk',
        is_unboxing_reveal: true,
        is_packaging_hero: true,
        brand_visibility_score: 0.9,
        visible_text_ocr: ['Lumina', 'Serum'],
        has_product_visible: true,
        has_meaningful_activity: true,
        usable: true,
      },
    ],
  });

  const entryDetail = makeLocalEntry({
    id: 'e_detail',
    campaign_id: campaign.id,
    filename: 'detail_tekstur.mp4',
    bucket: 'detail',
    durasi: 4.0,
    usable: true,
    macro_detail_quality: 0.88,
    visual_summary: 'close-up tekstur cairan serum ringan di pipet',
    visual_events: [
      {
        start_frac: 0.0,
        end_frac: 1.0,
        event_label: 'close up tekstur cairan serum ringan dan pipet',
        shot_type: 'close-up',
        polarity: 'process',
        motion_score: 0.3,
        sharpness_score: 0.88,
        macro_detail_quality: 0.88,
        content_category: 'detail_produk',
        affiliate_pillar: 'penjelasan_produk',
        has_product_visible: true,
        has_meaningful_activity: true,
        usable: true,
      },
    ],
  });

  const entryClosing = makeLocalEntry({
    id: 'e_close',
    campaign_id: campaign.id,
    filename: 'closing_pemakaian.mp4',
    bucket: 'demo',
    durasi: 4.0,
    usable: true,
    visual_summary: 'model mengoleskan serum ke wajah tersenyum puas',
    visual_events: [
      {
        start_frac: 0.0,
        end_frac: 1.0,
        event_label: 'model memakai serum di wajah hasil glowing',
        shot_type: 'medium',
        polarity: 'payoff',
        motion_score: 0.52,
        sharpness_score: 0.82,
        activity_phase: 'climax_peak',
        is_product_in_use: true,
        content_category: 'demo_pemakaian',
        affiliate_pillar: 'penutup',
        has_product_visible: true,
        has_meaningful_activity: true,
        usable: true,
      },
    ],
  });

  const srtText = [
    '1\n00:00:00,000 --> 00:00:02,200\nKusam bikin gak pede?',
    '2\n00:00:02,200 --> 00:00:05,200\nKenalin Lumina Serum dengan kemasan segel resmi.',
    '3\n00:00:05,200 --> 00:00:08,200\nTekstur cairannya ringan cepat meresap.',
    '4\n00:00:08,200 --> 00:00:11,500\nPakai rutin setiap pagi untuk hasil glowing!',
  ].join('\n\n');

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 11.5,
    scriptText: video.script_text!,
    srtText,
    sourceEntries: [entryHookExit, entryUnbox, entryDetail, entryClosing],
    bgmFiles: [],
  });

  assert.equal(rencana.slot.length, 4);
  // Hook selects entry_approach window (< 3.0s) and NEVER enters exit_winddown (>= 3.12s)
  assert.equal(rencana.slot[0].video_file, 'hook_dan_exit.mp4');
  assert.ok(rencana.slot[0].sumber_mulai < 2.5, `Hook must not pick exit_winddown, got ${rencana.slot[0].sumber_mulai}`);
  // Solusi selects unboxing_lumina.mp4
  assert.equal(rencana.slot[1].video_file, 'unboxing_lumina.mp4');
  // Detail selects detail_tekstur.mp4
  assert.equal(rencana.slot[2].video_file, 'detail_tekstur.mp4');
  // Closing selects closing_pemakaian.mp4
  assert.equal(rencana.slot[3].video_file, 'closing_pemakaian.mp4');
});

test('Fase 5: VisualRequirementContract enforces Hook scroll-stoppers, exact part close-ups, and Honest Gap reporting', () => {
  // 1. Hook scroll-stopper contract prioritizes high scroll_stop_score + entry_approach over calm static clip
  const hookContract = {
    pillar: 'hook',
    strictness: 'strict' as const,
    required_visual_proof: 'Model masuk frame langsung memperlihatkan kontras masalah',
    hook_scroll_stop_criteria: ['entry_approach', 'gerakan_dinamis_cepat'],
  };
  const strongHook = evaluateContractVisualMatch(hookContract, {
    isScrollStopper: true,
    scrollStopScore: 0.92,
    activityPhase: 'entry_approach',
    motionScore: 0.78,
    shotType: 'action',
  });
  const weakHook = evaluateContractVisualMatch(hookContract, {
    isScrollStopper: false,
    scrollStopScore: 0.15,
    activityPhase: 'active_process',
    motionScore: 0.12,
    shotType: 'medium',
  });
  assert.equal(strongHook.meetsContract, true);
  assert.equal(weakHook.meetsContract, false);
  assert.ok(weakHook.gapHint && weakHook.gapHint.includes('Hook scroll-stopper'));
  assert.ok(strongHook.score > weakHook.score + 0.5);

  // 2. Specific part matching ("jahitan", "kerah") beats generic detail clip
  const partContract = {
    pillar: 'penjelasan_produk',
    strictness: 'strict' as const,
    required_visual_proof: 'Close-up jahitan rapi di bagian kerah baju',
    required_parts: ['jahitan', 'kerah'],
    preferred_shot_scale: 'close-up',
  };
  const exactPart = evaluateContractVisualMatch(partContract, {
    shotType: 'close-up',
    role: 'detail',
    macroDetailQuality: 0.86,
    visibleParts: ['jahitan', 'kerah', 'kancing'],
    eventLabel: 'close-up jahitan rapi pada bagian kerah',
  });
  const wrongPart = evaluateContractVisualMatch(partContract, {
    shotType: 'wide',
    role: 'demo',
    macroDetailQuality: 0.2,
    visibleParts: ['lengan'],
    eventLabel: 'model berdiri jauh memperlihatkan lengan',
  });
  assert.equal(exactPart.meetsContract, true);
  assert.deepEqual(exactPart.matchedParts, ['jahitan', 'kerah']);
  assert.equal(wrongPart.meetsContract, false);
  assert.ok(wrongPart.gapHint && wrongPart.gapHint.includes('jahitan'));

  // 3. Honest Gap in local planner when footage lacks unboxing & scroll-stopper Hook
  const campaign = makeLocalCampaign();
  const video = {
    id: 'vid_gap',
    title: 'Kemeja Linen',
    order: 1,
    vo_file: 'vo.mp3',
    skrip_file: 'skrip.txt',
    detail_files: ['generic_kain.mp4'],
    demo_files: ['static_berdiri.mp4'],
    umum_files: [],
    detail_entry_ids: ['e_gen_kain'],
    demo_entry_ids: ['e_stat'],
    umum_entry_ids: [],
    script_text:
      'Baju gampang kusut? Kenalin Kemeja Linen dari kemasan segel resmi. Lihat jahitan kerah yang super rapi.',
  } as unknown as LocalVideoRecord;

  const entryStatic = makeLocalEntry({
    id: 'e_stat',
    filename: 'static_berdiri.mp4',
    bucket: 'demo',
    durasi: 5.0,
    usable: true,
    visual_events: [
      {
        start_frac: 0,
        end_frac: 1,
        event_label: 'model berdiri diam memegang baju tanpa aksi',
        shot_type: 'medium',
        polarity: 'neutral',
        motion_score: 0.14,
        is_scroll_stopper: false,
        scroll_stop_score: 0.1,
        has_product_visible: true,
        has_meaningful_activity: true,
        usable: true,
      },
    ],
  });

  const entryGenericKain = makeLocalEntry({
    id: 'e_gen_kain',
    filename: 'generic_kain.mp4',
    bucket: 'detail',
    durasi: 5.0,
    usable: true,
    visual_events: [
      {
        start_frac: 0,
        end_frac: 1,
        event_label: 'permukaan kain polos tanpa detail khusus',
        shot_type: 'medium',
        polarity: 'process',
        motion_score: 0.25,
        macro_detail_quality: 0.3,
        visible_parts: ['permukaan_kain'],
        has_product_visible: true,
        has_meaningful_activity: true,
        usable: true,
      },
    ],
  });

  const srt = [
    '1\n00:00:00,000 --> 00:00:02,500\nBaju gampang kusut?',
    '2\n00:00:02,500 --> 00:00:05,500\nKenalin Kemeja Linen dari kemasan segel resmi.',
    '3\n00:00:05,500 --> 00:00:08,500\nLihat jahitan kerah yang super rapi.',
  ].join('\n\n');

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 8.5,
    scriptText: video.script_text!,
    srtText: srt,
    sourceEntries: [entryStatic, entryGenericKain],
    bgmFiles: [],
  });

  // Honest gap flags and hints must be emitted instead of silently claiming a valid match
  assert.ok(rencana.slot.some((s) => s.unmatched_visual_gap === true));
  assert.ok(
    Array.isArray(rencana.ringkasan?.missing_clip_hints) &&
      rencana.ringkasan!.missing_clip_hints!.length > 0
  );
});

test('Fase 6: Four Critical Visual Anchors (HOOK, SOLUSI_PRODUK, DETAIL_PRODUK, CTA) strict validation & audit summary', () => {
  assert.equal(resolveFourAnchorType({ slotIdx: 0, totalSlots: 5, pillar: 'hook' }), 'HOOK');
  assert.equal(resolveFourAnchorType({ slotIdx: 1, totalSlots: 5, pillar: 'solusi_produk' }), 'SOLUSI_PRODUK');
  assert.equal(resolveFourAnchorType({ slotIdx: 2, totalSlots: 5, pillar: 'penjelasan_produk' }), 'DETAIL_PRODUK');
  assert.equal(resolveFourAnchorType({ slotIdx: 3, totalSlots: 5, pillar: 'broll', peranAlur: 'Transisi' }), 'PENDUKUNG');
  assert.equal(resolveFourAnchorType({ slotIdx: 4, totalSlots: 5, pillar: 'penutup' }), 'CTA');

  // Strict DETAIL_PRODUK allows demo footage ONLY when it supports the feature/detail, rejects generic broll
  const detailDemoOk = evaluateContractVisualMatch(
    { pillar: 'penjelasan_produk', strictness: 'strict', required_parts: ['jahitan'] },
    { role: 'demo', isProductInUse: true, visibleParts: ['jahitan'], shotType: 'close-up' }
  );
  assert.equal(detailDemoOk.meetsContract, true);

  const detailGenericBad = evaluateContractVisualMatch(
    { pillar: 'penjelasan_produk', strictness: 'strict' },
    { role: 'umum', shotType: 'wide', macroDetailQuality: 0.15, contentCategory: 'broll' }
  );
  assert.equal(detailGenericBad.meetsContract, false);

  // Strict CTA rejects problem clips and accepts color/size variants or product in use
  const ctaProblemBad = evaluateContractVisualMatch(
    { pillar: 'penutup', strictness: 'strict' },
    { contentCategory: 'masalah', role: 'demo' }
  );
  assert.equal(ctaProblemBad.meetsContract, false);

  const ctaSizeColorOk = evaluateContractVisualMatch(
    { pillar: 'penutup', strictness: 'strict' },
    { hasColorVariants: true, eventLabel: 'pilihan warna dan ukuran lengkap tersedia', role: 'detail' }
  );
  assert.equal(ctaSizeColorOk.meetsContract, true);

  // Audit summary reports all 4 anchors clearly and leaves PENDUKUNG flexible
  const auditPass = buildFourAnchorsAuditSummary([
    { indeks: 0, anchor_type: 'HOOK', anchor_status: 'valid' },
    { indeks: 1, anchor_type: 'SOLUSI_PRODUK', anchor_status: 'valid' },
    { indeks: 2, anchor_type: 'DETAIL_PRODUK', anchor_status: 'valid' },
    { indeks: 3, anchor_type: 'PENDUKUNG', anchor_status: 'fleksibel' },
    { indeks: 4, anchor_type: 'CTA', anchor_status: 'valid' },
  ]);
  assert.equal(auditPass.semua_anchor_valid, true);
  assert.equal(auditPass.skor, 100);

  const auditFail = buildFourAnchorsAuditSummary([
    { indeks: 0, anchor_type: 'HOOK', anchor_status: 'valid' },
    { indeks: 1, anchor_type: 'SOLUSI_PRODUK', anchor_status: 'perlu_perbaikan', unmatched_visual_gap: true, gap_hint: 'Butuh klip unboxing & merek' },
    { indeks: 2, anchor_type: 'DETAIL_PRODUK', anchor_status: 'valid' },
    { indeks: 3, anchor_type: 'CTA', anchor_status: 'valid' },
  ]);
  assert.equal(auditFail.semua_anchor_valid, false);
  assert.equal(auditFail.skor, 75);
  assert.equal(auditFail.ringkasan.SOLUSI_PRODUK, 'perlu_perbaikan');
  assert.deepEqual(auditFail.slot_bermasalah, [1]);
});







test('Gelombang 2: struktur asli tahap 4 dipertahankan di samping pilar kanonis', () => {
  assert.equal(deriveSegmentSubtype({ segmentName: 'PROBLEM' }), 'problem');
  assert.equal(deriveSegmentSubtype({ segmentName: 'Before (Kondisi Awal)' }), 'before');
  assert.equal(deriveSegmentSubtype({ segmentName: 'After (Transformasi)' }), 'after');
  assert.equal(deriveSegmentSubtype({ segmentName: 'DEMO' }), 'demo');
  assert.equal(deriveSegmentSubtype({ segmentName: 'VALUE' }), 'benefit');

  const spec = inferStructuredSegmentSpec({
    segmentName: 'Before (Kondisi Awal)',
    visualDirection: 'Tunjukkan kondisi awal sebelum pakai produk',
    spokenDialogue: 'Dulu kulitku kusam banget.',
    index: 1,
    total: 4,
  });
  assert.equal(spec.original_segment_name, 'Before (Kondisi Awal)');
  assert.equal(spec.segment_subtype, 'before');
  assert.equal(spec.pillar, 'penjelasan_produk');

  const contract = buildSlotSemanticContract({
    slotIdx: 1,
    totalSlots: 4,
    pillar: 'penjelasan_produk',
    segmenNama: 'Before (Kondisi Awal)',
    segmentSubtype: 'before',
    structureName: 'Before-After-Bridge',
    teks: 'Dulu kulitku kusam banget.',
    visualDirection: 'Kondisi awal kusam tanpa produk',
  });
  assert.equal(contract.pillar, 'penjelasan_produk');
  assert.equal(contract.originalSegmentName, 'Before (Kondisi Awal)');
  assert.equal(contract.segmentSubtype, 'before');
  assert.equal(contract.structureName, 'Before-After-Bridge');
  assert.equal(contract.anchorType, 'DETAIL_PRODUK');
  assert.equal(contract.strictness, 'strict');
});

test('Gelombang 2: syarat keras anchor Hook/Solusi/Detail/CTA + subtype struktur lain', () => {
  const hook = buildSlotSemanticContract({
    slotIdx: 0, totalSlots: 4, pillar: 'hook', segmenNama: 'HOOK', teks: 'Stop!',
  });
  // Tajam + bergerak tetapi frame transisi kosong: tetap gagal.
  const hookEmpty = evaluateSlotHardRequirements(hook, {
    shotType: 'action', motionScore: 0.9, sharpnessScore: 0.95,
    isScrollStopper: true, emptyMomentType: 'empty_transition',
    hasProductVisible: false, hasMeaningfulActivity: false,
  });
  assert.equal(hookEmpty.pass, false);
  assert.ok(hookEmpty.failures.some((f) => f.code === 'frame_kosong'));
  const hookOk = evaluateSlotHardRequirements(hook, {
    shotType: 'action', motionScore: 0.7, isScrollStopper: true,
    activityPhase: 'entry_approach', hasProductVisible: true,
    hasMeaningfulActivity: true,
  });
  assert.equal(hookOk.pass, true);

  const solusi = buildSlotSemanticContract({
    slotIdx: 1, totalSlots: 4, pillar: 'solusi_produk', segmenNama: 'Solusi',
    teks: 'Kenalin produk ini.',
  });
  const unboxNoBrand = evaluateSlotHardRequirements(solusi, {
    unboxingStage: 'opening_process', isUnboxingReveal: true,
    brandVisibilityScore: 0.1, visibleTextOcr: [],
  });
  // Gelombang 8: keadaan membuka yang kuat lolos walau merek belum
  // terbaca (dicatat di satisfied, skor lebih rendah dari merek cocok).
  assert.equal(unboxNoBrand.pass, true);
  assert.ok(unboxNoBrand.satisfied.some((x) => /merek belum terbaca/.test(x)));
  const unboxBrand = evaluateSlotHardRequirements(solusi, {
    unboxingStage: 'product_reveal', isUnboxingReveal: true,
    brandVisibilityScore: 0.8, visibleTextOcr: ['Lumina'],
  });
  assert.equal(unboxBrand.pass, true);
  // Gelombang 8: akar meleset G7 — produk dipakai model + OCR merek
  // TIDAK lagi lolos slot pengenalan/solusi.
  const firstUseBrand = evaluateSlotHardRequirements(solusi, {
    isProductInUse: true, contentCategory: 'demo_pemakaian',
    visibleTextOcr: ['Lumina'], brandVisibilityScore: 0.5,
  });
  assert.equal(firstUseBrand.pass, false);
  assert.ok(firstUseBrand.failures.some((f) => f.code === 'pengenalan_keadaan_salah'));
  // Panduan visual eksplisit meminta dipakai model dihormati.
  const solusiDipakai = buildSlotSemanticContract({
    slotIdx: 1, totalSlots: 4, pillar: 'solusi_produk', segmenNama: 'Solusi',
    teks: 'Kenalin produk ini.',
    visualDirection: 'Model memakai produk sambil tersenyum ke kamera',
  });
  assert.equal(evaluateSlotHardRequirements(solusiDipakai, {
    isProductInUse: true, contentCategory: 'demo_pemakaian',
    visibleTextOcr: ['Lumina'], brandVisibilityScore: 0.5,
  }).pass, true);

  const detail = buildSlotSemanticContract({
    slotIdx: 2, totalSlots: 4, pillar: 'penjelasan_produk', segmenNama: 'DETAIL',
    segmentSubtype: 'detail', teks: 'Jahitannya kuat, lihat tarik bahannya.',
    requiredParts: ['jahitan'], requiredActions: ['tarik'],
  });
  const detailWideSharp = evaluateSlotHardRequirements(detail, {
    shotType: 'wide', role: 'demo', motionScore: 0.8, sharpnessScore: 0.95,
    macroDetailQuality: 0.2, visibleParts: ['lengan'],
  });
  assert.equal(detailWideSharp.pass, false);
  const detailOk = evaluateSlotHardRequirements(detail, {
    shotType: 'close-up', role: 'detail', macroDetailQuality: 0.8,
    visibleParts: ['jahitan'], visibleActions: ['tarik bahan'],
  });
  assert.equal(detailOk.pass, true);

  const cta = buildSlotSemanticContract({
    slotIdx: 3, totalSlots: 4, pillar: 'penutup', segmenNama: 'CTA', teks: 'Checkout!',
  });
  const ctaProblem = evaluateSlotHardRequirements(cta, {
    contentCategory: 'masalah', polarity: 'problem', isProductInUse: true,
    motionScore: 0.8, sharpnessScore: 0.9,
  });
  assert.equal(ctaProblem.pass, false);
  assert.ok(ctaProblem.failures.some((f) => f.code === 'cta_adegan_masalah'));
  const ctaVariants = evaluateSlotHardRequirements(cta, {
    hasColorVariants: true, eventLabel: 'pilihan warna lengkap',
  });
  assert.equal(ctaVariants.pass, true);

  // Subtype struktur tahap sebelumnya di dalam pilar penjelasan.
  const problemSeg = buildSlotSemanticContract({
    slotIdx: 1, totalSlots: 5, pillar: 'penjelasan_produk', segmenNama: 'PROBLEM',
    segmentSubtype: 'problem', teks: 'Kulit kusam bikin minder.',
  });
  assert.equal(
    evaluateSlotHardRequirements(problemSeg, { polarity: 'payoff', contentCategory: 'hasil' }).pass,
    false
  );
  assert.equal(
    evaluateSlotHardRequirements(problemSeg, { polarity: 'problem', contentCategory: 'masalah' }).pass,
    true
  );
  const demoSeg = buildSlotSemanticContract({
    slotIdx: 2, totalSlots: 5, pillar: 'penjelasan_produk', segmenNama: 'DEMO',
    segmentSubtype: 'demo', teks: 'Oleskan merata seperti ini.',
  });
  assert.equal(
    evaluateSlotHardRequirements(demoSeg, { polarity: 'problem', contentCategory: 'masalah' }).pass,
    false
  );
  assert.equal(
    evaluateSlotHardRequirements(demoSeg, {
      polarity: 'process', isProductInUse: true, visibleActions: ['mengoles'],
    }).pass,
    true
  );
});

test('Gelombang 2: gate beam menentukan — gagal syarat keras tidak menang karena skor tinggi, gap dinyatakan jujur', () => {
  const beam = runUnifiedEditorialBeamSearch({
    slots: [
      { isPriorityHeroSlot: true, pillar: 'penutup', isCorePillar: true, anchorType: 'CTA', hardGateStrict: true },
    ],
    scoredMatrix: [[
      // Skor jauh lebih tinggi (tajam/bergerak) tetapi gagal syarat keras CTA.
      { unitId: 1, videoId: 1, binKey: '1_b0', startSec: 0, durationSec: 2, score: 5.0, shotType: 'action', hardGatePass: false, hardGateFailures: ['cta_adegan_masalah'] },
      { unitId: 2, videoId: 2, binKey: '2_b0', startSec: 0, durationSec: 2, score: 1.0, shotType: 'medium', hardGatePass: true },
    ]],
    videoCount: 2,
  });
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 2);
  assert.deepEqual(beam.unusableFallbackSlots, []);

  const gapBeam = runUnifiedEditorialBeamSearch({
    slots: [
      { isPriorityHeroSlot: true, pillar: 'solusi_produk', isCorePillar: true, anchorType: 'SOLUSI_PRODUK', hardGateStrict: true },
    ],
    scoredMatrix: [[
      { unitId: 3, videoId: 1, binKey: '1_b0', startSec: 0, durationSec: 2, score: 4.0, shotType: 'medium', hardGatePass: false, hardGateFailures: ['solusi_merek_tidak_terbaca'] },
    ]],
    videoCount: 1,
  });
  // Tetap ada pilihan cadangan, tetapi slot dinyatakan gap secara eksplisit.
  assert.equal(gapBeam.chosenPerSlot[0].candidate.unitId, 3);
  assert.deepEqual(gapBeam.unusableFallbackSlots, [0]);
  assert.equal(gapBeam.chosenPerSlot[0].usedUnusableFallback, true);
});

test('Gelombang 2: skor keselarasan terpisah per komponen + penalti terpisah + alasan audit', () => {
  const contract = buildSlotSemanticContract({
    slotIdx: 2, totalSlots: 4, pillar: 'penjelasan_produk', segmenNama: 'DETAIL',
    segmentSubtype: 'detail', structureName: 'Hook-Solusi-Detail-CTA',
    teks: 'Jahitan kerah rapi dan kuat.',
    visualDirection: 'Close-up jahitan kerah sambil ditarik',
    requiredParts: ['jahitan', 'kerah'], requiredActions: ['tarik'],
  });
  const evalOk = evaluateContractVisualMatch(contract, {
    shotType: 'close-up', role: 'detail', macroDetailQuality: 0.85,
    visibleParts: ['jahitan', 'kerah'], visibleActions: ['tarik bahan'],
  });
  const audit = buildSlotAlignmentAudit({
    contract,
    contractEval: evalOk,
    pillarScore: 0.4,
    panduanVisualScore: 0.9,
    narrationScore: 0.8,
    timingScore: 0.95,
    qualityScore: 0.85,
    continuityScore: 0.7,
  });
  assert.equal(audit.komponen.panduan_visual, 0.9);
  assert.equal(audit.komponen.narasi, 0.8);
  assert.equal(audit.komponen.coverage_bagian_aksi, 1);
  assert.ok(audit.komponen.struktur != null && audit.komponen.struktur > 0.8);
  assert.ok(audit.komponen.kontrak_khusus != null && audit.komponen.kontrak_khusus > 0.7);
  assert.equal(audit.penalti, 0);
  assert.equal(audit.syarat_keras.lolos, true);
  assert.deepEqual(audit.bagian_cocok, ['jahitan', 'kerah']);
  assert.equal(audit.struktur_asli.nama_segmen, 'DETAIL');
  assert.equal(audit.pilar_kanonis, 'penjelasan_produk');
  assert.ok(audit.alasan_pilihan.length > 0);
  assert.ok(audit.total > 0.75);

  const evalBad = evaluateContractVisualMatch(contract, {
    shotType: 'wide', role: 'demo', macroDetailQuality: 0.15,
    visibleParts: ['lengan'], sharpnessScore: 0.95, motionScore: 0.9,
  });
  assert.equal(evalBad.meetsContract, false);
  assert.equal(evalBad.hardGate.pass, false);
  const auditBad = buildSlotAlignmentAudit({
    contract, contractEval: evalBad, pillarScore: -0.2,
    panduanVisualScore: 0.1, narrationScore: 0.2, qualityScore: 0.95,
  });
  assert.ok(auditBad.penalti <= -0.3);
  assert.ok(auditBad.total < audit.total - 0.3);
  assert.ok(auditBad.alasan_pilihan.some((r) => r.includes('Syarat keras gagal')));
});

test('Gelombang 2: QC coverage pra-render per segmen (lolos/peringatan/perlu swap/perlu footage, tidak memblokir)', () => {
  const report = evaluateCoverageQc([
    {
      slotIndex: 0, segmentKey: 0, segmentLabel: 'HOOK', anchor: 'HOOK',
      requiredDurationSec: 2,
      chosenKey: 'unit:1', chosenGatePass: true,
      candidates: [
        { key: 'unit:1', durationSec: 3, hardGatePass: true },
        { key: 'unit:1', durationSec: 3, hardGatePass: true },
        { key: 'unit:2', durationSec: 2.5, hardGatePass: true },
        { key: 'unit:3', durationSec: 4, hardGatePass: false },
      ],
    },
    {
      slotIndex: 1, segmentKey: 1, segmentLabel: 'Solusi', anchor: 'SOLUSI_PRODUK',
      requiredDurationSec: 3,
      chosenKey: 'unit:9', chosenGatePass: false,
      candidates: [
        { key: 'unit:9', durationSec: 4, hardGatePass: false },
        { key: 'unit:10', durationSec: 3.5, hardGatePass: true },
      ],
      suggestedShot: 'Rekam unboxing dengan merek terbaca jelas.',
    },
    {
      slotIndex: 2, segmentKey: 2, segmentLabel: 'DETAIL', anchor: 'DETAIL_PRODUK',
      requiredDurationSec: 3,
      chosenKey: 'unit:20', chosenGatePass: false,
      candidates: [{ key: 'unit:20', durationSec: 5, hardGatePass: false }],
      suggestedShot: 'Rekam close-up makro jahitan sambil ditarik (≥2,5 detik).',
    },
    {
      slotIndex: 3, segmentKey: 3, segmentLabel: 'CTA', anchor: 'CTA',
      requiredDurationSec: 4,
      chosenKey: 'unit:30', chosenGatePass: true,
      candidates: [{ key: 'unit:30', durationSec: 3, hardGatePass: true }],
    },
  ]);
  const byLabel = new Map(report.segmen.map((s) => [s.label, s]));
  assert.equal(byLabel.get('HOOK')?.status, 'lolos');
  // Kandidat berbeda dihitung dari kunci unik, bukan jumlah baris pool.
  assert.equal(byLabel.get('HOOK')?.kandidat_layak_berbeda, 2);
  assert.equal(byLabel.get('Solusi')?.status, 'perlu_swap');
  assert.equal(byLabel.get('DETAIL')?.status, 'perlu_footage');
  assert.equal(byLabel.get('CTA')?.status, 'peringatan');
  assert.equal(report.status, 'perlu_footage');
  assert.equal(report.memblokir_render, false);
  assert.equal(report.dapat_dilanjutkan, true);
  assert.ok(report.slot_bermasalah.includes(1));
  assert.ok(report.slot_bermasalah.includes(2));
  assert.ok(report.pesan.some((p) => p.includes('close-up makro jahitan')));
  assert.ok(report.ringkasan.includes('tidak diblokir'));
});

test('Gelombang 2: rencana lokal menyimpan struktur asli, audit keselarasan, dan QC coverage', () => {
  const campaign = makeLocalCampaign();
  const video = {
    id: 'vid_g2',
    title: 'Serum Lumina',
    order: 1,
    vo_file: 'vo.mp3',
    skrip_file: 'skrip.txt',
    detail_files: ['detail_pipet.mp4'],
    demo_files: ['hook_masalah.mp4', 'unboxing_lumina.mp4', 'closing_glowing.mp4'],
    umum_files: [],
    detail_entry_ids: ['e_g2_detail'],
    demo_entry_ids: ['e_g2_hook', 'e_g2_unbox', 'e_g2_close'],
    umum_entry_ids: [],
    script_text:
      'Kulit kusam bikin minder? Kenalin Serum Lumina dari kemasan segelnya. Tekstur pipetnya ringan cepat meresap. Hasilnya glowing, checkout sekarang!',
  } as unknown as LocalVideoRecord;

  const entries = [
    makeLocalEntry({
      id: 'e_g2_hook', filename: 'hook_masalah.mp4', bucket: 'demo', durasi: 5,
      visual_summary: 'model kaget melihat kulit kusam di cermin',
      visual_events: [{
        start_frac: 0, end_frac: 1, event_label: 'model kaget kulit kusam',
        shot_type: 'action', polarity: 'problem', motion_score: 0.72,
        sharpness_score: 0.8, activity_phase: 'entry_approach',
        affiliate_pillar: 'hook', is_scroll_stopper: true, scroll_stop_score: 0.9,
        has_product_visible: true, has_meaningful_activity: true, usable: true,
      }],
    }),
    makeLocalEntry({
      id: 'e_g2_unbox', filename: 'unboxing_lumina.mp4', bucket: 'demo', durasi: 5,
      is_packaging_hero: true, is_unboxing_reveal: true,
      brand_visibility_score: 0.9, visible_text_ocr: ['Lumina'],
      visual_summary: 'unboxing kemasan segel merek Lumina terlihat',
      visual_events: [{
        start_frac: 0, end_frac: 1, event_label: 'buka segel kemasan merek Lumina',
        shot_type: 'medium', polarity: 'process', motion_score: 0.55,
        sharpness_score: 0.82, activity_phase: 'active_process',
        unboxing_stage: 'full_unboxing_sequence', affiliate_pillar: 'solusi_produk',
        is_unboxing_reveal: true, is_packaging_hero: true,
        brand_visibility_score: 0.9, visible_text_ocr: ['Lumina'],
        has_product_visible: true, has_meaningful_activity: true, usable: true,
      }],
    }),
    makeLocalEntry({
      id: 'e_g2_detail', filename: 'detail_pipet.mp4', bucket: 'detail', durasi: 5,
      macro_detail_quality: 0.88,
      visual_summary: 'close-up tekstur pipet serum',
      visual_events: [{
        start_frac: 0, end_frac: 1, event_label: 'close up tekstur pipet serum menetes',
        shot_type: 'close-up', polarity: 'process', motion_score: 0.4,
        sharpness_score: 0.88, macro_detail_quality: 0.88,
        content_category: 'detail_produk', affiliate_pillar: 'penjelasan_produk',
        visible_parts: ['pipet', 'tekstur'], visible_actions: ['menetes'],
        has_product_visible: true, has_meaningful_activity: true, usable: true,
      }],
    }),
    makeLocalEntry({
      id: 'e_g2_close', filename: 'closing_glowing.mp4', bucket: 'demo', durasi: 5,
      visual_summary: 'model memakai serum hasil glowing',
      visual_events: [{
        start_frac: 0, end_frac: 1, event_label: 'model memakai serum hasil glowing',
        shot_type: 'medium', polarity: 'payoff', motion_score: 0.5,
        sharpness_score: 0.82, activity_phase: 'climax_peak',
        is_product_in_use: true, content_category: 'demo_pemakaian',
        affiliate_pillar: 'penutup',
        has_product_visible: true, has_meaningful_activity: true, usable: true,
      }],
    }),
  ];

  const srtText = [
    '1\n00:00:00,000 --> 00:00:02,500\nKulit kusam bikin minder?',
    '2\n00:00:02,500 --> 00:00:05,500\nKenalin Serum Lumina dari kemasan segelnya.',
    '3\n00:00:05,500 --> 00:00:08,500\nTekstur pipetnya ringan cepat meresap.',
    '4\n00:00:08,500 --> 00:00:11,500\nHasilnya glowing, checkout sekarang!',
  ].join('\n\n');

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 11.5,
    scriptText: video.script_text!,
    srtText,
    blueprint: {
      version: 1,
      source_origin: 'gagaswara_affiliate',
      script_title: 'Serum Lumina',
      structure_name: 'Problem-Solusi-Demo-CTA',
      segments: [
        { segment_index: 0, segment_name: 'PROBLEM', spoken_dialogue: 'Kulit kusam bikin minder?', visual_direction: 'Masalah kusam penghenti scroll' },
        { segment_index: 1, segment_name: 'Solusi', spoken_dialogue: 'Kenalin Serum Lumina dari kemasan segelnya.', visual_direction: 'Unboxing kemasan merek terbaca' },
        { segment_index: 2, segment_name: 'DEMO', spoken_dialogue: 'Tekstur pipetnya ringan cepat meresap.', visual_direction: 'Close-up tekstur pipet menetes' },
        { segment_index: 3, segment_name: 'CTA', spoken_dialogue: 'Hasilnya glowing, checkout sekarang!', visual_direction: 'Produk dipakai hasil glowing' },
      ],
      cue_segment_map: [0, 1, 2, 3],
    },
    sourceEntries: entries,
    bgmFiles: [],
  });

  // Gelombang 5: sub-slot jeda napas/informasi bisa menambah jumlah slot.
  assert.ok(rencana.slot.length >= 4, `slot ${rencana.slot.length}`);
  // Struktur asli dipertahankan di samping pilar kanonis.
  assert.equal(rencana.slot[0].segmen_nama, 'PROBLEM');
  assert.equal(rencana.slot[0].segmen_subtype, 'problem');
  assert.equal(rencana.slot[0].struktur_asli?.nama_struktur, 'Problem-Solusi-Demo-CTA');
  assert.ok(rencana.slot.some((s) => s.segmen_subtype === 'demo'));
  assert.ok(rencana.slot[1].affiliate_pillar);
  // Audit keselarasan per slot dengan komponen terpisah.
  for (const slot of rencana.slot) {
    assert.ok(slot.skor_keselarasan, 'skor_keselarasan harus ada');
    assert.ok(slot.skor_keselarasan!.komponen.struktur != null);
    assert.ok(slot.syarat_keras);
    assert.ok(slot.skor_keselarasan!.alasan_pilihan.length > 0);
  }
  // QC coverage pra-render tersedia untuk UI dan tidak memblokir.
  const qc = rencana.ringkasan?.qc_coverage_pra_render;
  assert.ok(qc, 'qc_coverage_pra_render harus ada di ringkasan');
  assert.equal(qc.memblokir_render, false);
  assert.equal(qc.dapat_dilanjutkan, true);
  assert.ok(Array.isArray(qc.segmen) && qc.segmen.length >= 1);
});

test('Gelombang 8/13: prompt vision v9 meminta warna/varian + keadaan produk + merek terbaca + label_bukti_visual', () => {
  assert.equal(CURRENT_EDITORIAL_VISION_VERSION, 9);
  const prompt = buildUnifiedLocalVisionPrompt({
    productName: 'Kemeja Linen',
    filename: 'kemeja.mp4',
    durationSec: 12,
  });
  assert.match(prompt, /warna_dominan_produk/);
  assert.match(prompt, /varian_label/);
  assert.match(prompt, /keadaan_produk/);
  for (const keadaan of ['terbungkus', 'dikeluarkan', 'baru_dibuka', 'merek_ditunjukkan', 'dipakai_model', 'detail_bahan', 'lainnya']) {
    assert.match(prompt, new RegExp(keadaan));
  }
  assert.match(prompt, /merek_terbaca/);
  assert.match(prompt, /label_bukti_visual/);
  assert.match(prompt, /detail_jahitan/);
  assert.match(prompt, /kemasan_utuh_bermerek/);
  assert.match(prompt, /bbox merek/);
  assert.match(prompt, /has_color_variants HANYA true jika >=2 warna\/varian/);
  assert.deepEqual(ekstrakWarnaDisebut('Warna abu-abu ini adem, bukan navy'), [
    'abu',
    'navy',
  ]);
  assert.deepEqual(ekstrakWarnaDisebut('biru dongker elegan'), ['navy']);
});

test('Gelombang 4: narasi abu-abu mengalahkan kandidat navy yang lebih tajam', () => {
  const contract = buildSlotSemanticContract({
    slotIdx: 2, totalSlots: 4, pillar: 'penjelasan_produk', segmenNama: 'DETAIL',
    segmentSubtype: 'detail',
    teks: 'Warna abu-abu ini tidak gampang kusut, lihat jahitannya.',
    visualDirection: 'Close-up jahitan kemeja abu-abu',
  });
  const navyTajam = evaluateContractVisualMatch(contract, {
    shotType: 'close-up', role: 'detail', macroDetailQuality: 0.95,
    sharpnessScore: 0.98, motionScore: 0.8,
    visibleParts: ['jahitan'], visibleActions: ['meregangkan bahan'],
    warnaDominanProduk: 'navy',
  });
  const abuKurangTajam = evaluateContractVisualMatch(contract, {
    shotType: 'close-up', role: 'detail', macroDetailQuality: 0.6,
    sharpnessScore: 0.55, motionScore: 0.3,
    visibleParts: ['jahitan'], visibleActions: ['meregangkan bahan'],
    warnaDominanProduk: 'abu-abu',
  });
  assert.equal(navyTajam.hardContradiction, true);
  assert.equal(navyTajam.meetsContract, false);
  assert.equal(navyTajam.hardGate.pass, false);
  assert.ok(
    navyTajam.hardGate.failures.some((f) => f.code === 'warna_varian_bertentangan')
  );
  assert.equal(abuKurangTajam.hardContradiction, false);
  assert.equal(abuKurangTajam.variantKey, 'abu');
  assert.ok(abuKurangTajam.score > navyTajam.score + 0.5);

  // Beam: slot menyebut abu-abu, navy berskor dasar lebih tinggi tetap kalah.
  const beam = runUnifiedEditorialBeamSearch({
    slots: [{
      isPriorityHeroSlot: true, pillar: 'penjelasan_produk', isCorePillar: true,
      anchorType: 'DETAIL_PRODUK', hardGateStrict: true,
      narrationText: 'Warna abu-abu ini adem dipakai.',
      visualDirection: 'Close-up kemeja abu-abu',
    }],
    scoredMatrix: [[
      { unitId: 1, videoId: 1, binKey: '1_b0', startSec: 0, durationSec: 2, score: 1.6, shotType: 'close-up', hardGatePass: true, variantKey: 'navy' },
      { unitId: 2, videoId: 2, binKey: '2_b0', startSec: 0, durationSec: 2, score: 1.0, shotType: 'close-up', hardGatePass: true, variantKey: 'abu' },
    ]],
    videoCount: 2,
  });
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 2);
});

test('Gelombang 4: tanpa penyebutan warna beam memilih satu varian konsisten', () => {
  const slotMeta = {
    isPriorityHeroSlot: false, pillar: 'penjelasan_produk', isCorePillar: true,
    anchorType: 'DETAIL_PRODUK', hardGateStrict: true,
    narrationText: 'Jahitannya rapi dan kuat.',
  };
  const beam = runUnifiedEditorialBeamSearch({
    slots: [slotMeta, { ...slotMeta }],
    scoredMatrix: [
      [
        { unitId: 1, videoId: 1, binKey: '1_b0', startSec: 0, durationSec: 2, score: 1.0, shotType: 'close-up', hardGatePass: true, variantKey: 'abu' },
      ],
      [
        // Navy lebih tajam, tetapi beralih dari varian mapan abu.
        { unitId: 2, videoId: 2, binKey: '2_b0', startSec: 0, durationSec: 2, score: 1.35, shotType: 'close-up', hardGatePass: true, variantKey: 'navy' },
        { unitId: 3, videoId: 3, binKey: '3_b0', startSec: 0, durationSec: 2, score: 1.0, shotType: 'close-up', hardGatePass: true, variantKey: 'abu' },
      ],
    ],
    videoCount: 3,
  });
  assert.deepEqual(
    beam.chosenPerSlot.map((c) => c.candidate.variantKey),
    ['abu', 'abu']
  );

  // Pengecualian: showcase varian di CTA dan teks menyebut varian lain.
  const showcase = penaltiVarianKonsistensi({
    varianMapan: 'abu', variantKeyKandidat: 'navy', hasColorVariants: true,
    anchorType: 'CTA', pillar: 'penutup',
  });
  assert.equal(showcase.delta, 0);
  assert.equal(showcase.hardContradiction, false);
  assert.equal(showcase.varianMapanBerikutnya, 'abu');
  const disebutLain = penaltiVarianKonsistensi({
    varianMapan: 'abu', variantKeyKandidat: 'navy',
    teksSlot: 'Juga tersedia pilihan warna lain, ini yang navy.',
  });
  assert.ok(disebutLain.delta >= 0);
  assert.equal(disebutLain.varianMapanBerikutnya, 'navy');
});

test('Gelombang 4: detail close-up jahitan disebut mengalahkan bagian lain/medium tajam', () => {
  const turunan = turunkanSyaratDariPanduanDanNarasi({
    visualDirection: 'Close-up jahitan sambil bahan diregangkan',
    narrationText: 'Lihat jahitannya, rapi dan kuat saat ditarik.',
  });
  assert.ok(turunan.bagianTurunan.includes('jahitan'));
  assert.ok(turunan.aksiTurunan.includes('meregangkan'));

  const contract = buildSlotSemanticContract({
    slotIdx: 2, totalSlots: 4, pillar: 'penjelasan_produk', segmenNama: 'DETAIL',
    segmentSubtype: 'detail',
    teks: 'Lihat jahitannya, rapi dan kuat saat ditarik.',
    visualDirection: 'Close-up jahitan sambil bahan diregangkan',
    // Sengaja tanpa requiredParts eksplisit: turunan panduan/VO yang menilai.
  });
  const jahitanDekat = evaluateContractVisualMatch(contract, {
    shotType: 'close-up', role: 'detail', macroDetailQuality: 0.62,
    sharpnessScore: 0.6, visibleParts: ['jahitan'],
    visibleActions: ['tarik bahan'],
  });
  const kerahTajam = evaluateContractVisualMatch(contract, {
    shotType: 'close-up', role: 'detail', macroDetailQuality: 0.95,
    sharpnessScore: 0.98, visibleParts: ['kerah'],
    visibleActions: ['tarik bahan'],
  });
  const mediumTajam = evaluateContractVisualMatch(contract, {
    shotType: 'medium', role: 'demo', macroDetailQuality: 0.3,
    sharpnessScore: 0.98, motionScore: 0.9, visibleParts: ['jahitan'],
  });
  assert.equal(jahitanDekat.hardGate.pass, true);
  assert.ok(jahitanDekat.matchedParts.includes('jahitan'));
  assert.equal(kerahTajam.hardGate.pass, false);
  assert.ok(
    kerahTajam.hardGate.failures.some((f) => f.code === 'detail_bagian_tidak_terlihat')
  );
  assert.ok(jahitanDekat.score > kerahTajam.score);
  assert.ok(jahitanDekat.score > mediumTajam.score);
});

test('Gelombang 4: hook shot kuat mengalahkan klip statis tajam', () => {
  const contract = buildSlotSemanticContract({
    slotIdx: 0, totalSlots: 4, pillar: 'hook', segmenNama: 'HOOK',
    teks: 'Stop, baju ini langsung beda!',
    visualDirection: 'Model masuk frame langsung beraksi menunjukkan produk',
  });
  const hookKuat = evaluateContractVisualMatch(contract, {
    shotType: 'action', role: 'demo', isScrollStopper: true,
    scrollStopScore: 0.9, activityPhase: 'entry_approach',
    motionScore: 0.75, sharpnessScore: 0.55,
    eventLabel: 'model masuk frame langsung memakai produk',
  });
  const statisTajam = evaluateContractVisualMatch(contract, {
    shotType: 'medium', role: 'detail', isScrollStopper: false,
    scrollStopScore: 0.1, activityPhase: 'active_process',
    motionScore: 0.08, sharpnessScore: 0.99, macroDetailQuality: 0.9,
    eventLabel: 'produk diam di meja sangat tajam',
  });
  assert.equal(hookKuat.hardGate.pass, true);
  assert.equal(statisTajam.hardGate.pass, false);
  assert.ok(hookKuat.score > statisTajam.score + 0.4);
});

test('Gelombang 4: klip bertentangan aksi/anti-match kalah walau lebih tajam', () => {
  const contract = buildSlotSemanticContract({
    slotIdx: 1, totalSlots: 4, pillar: 'solusi_produk', segmenNama: 'Solusi',
    teks: 'Kita buka segel kemasannya, mereknya langsung terlihat.',
    visualDirection: 'Membuka segel kemasan, label merek terbaca',
  });
  const membuka = evaluateContractVisualMatch(contract, {
    shotType: 'medium', role: 'demo', unboxingStage: 'opening_process',
    isUnboxingReveal: true, isPackagingHero: true, brandVisibilityScore: 0.8,
    sharpnessScore: 0.6, visibleParts: ['segel', 'kemasan', 'label'],
    visibleActions: ['membuka segel'], eventLabel: 'membuka segel kemasan merek terlihat',
  });
  const menutupTajam = evaluateContractVisualMatch(contract, {
    shotType: 'close-up', role: 'detail', isPackagingHero: true,
    brandVisibilityScore: 0.9, sharpnessScore: 0.99, macroDetailQuality: 0.95,
    visibleParts: ['segel', 'kemasan', 'label'],
    visibleActions: ['menutup kemasan'], eventLabel: 'menutup kemasan rapat-rapat',
  });
  assert.equal(membuka.hardContradiction, false);
  assert.equal(menutupTajam.hardContradiction, true);
  assert.ok(
    menutupTajam.hardGate.failures.some((f) => f.code === 'aksi_bertentangan')
  );
  assert.ok(membuka.score > menutupTajam.score + 0.5);

  const anti = deteksiKontradiksiPanduanNarasi(
    {
      narrationText: 'Jahitannya rapi banget.',
      visualDirection: 'Close-up jahitan',
    },
    { antiMatchTags: ['jahitan'], visibleParts: ['jahitan'] }
  );
  assert.equal(anti.hardContradiction, true);
  assert.ok(anti.codes.includes('anti_match_bertentangan'));
});

test('Gelombang 4: QC alignment rendah/verifier ragu bukan lolos', () => {
  const basis = {
    segmentLabel: 'DETAIL', anchor: 'DETAIL_PRODUK', requiredDurationSec: 2,
    chosenKey: 'unit:1', chosenGatePass: true,
    candidates: [
      { key: 'unit:1', durationSec: 3, hardGatePass: true },
      { key: 'unit:2', durationSec: 3, hardGatePass: true },
    ],
  };
  const rendah = evaluateCoverageQc([
    { ...basis, slotIndex: 2, segmentKey: 2, chosenAlignment: 0.54 },
  ]);
  assert.notEqual(rendah.segmen[0].status, 'lolos');
  assert.equal(rendah.segmen[0].status, 'peringatan');
  assert.match(rendah.segmen[0].pesan, /slot 3/);
  assert.match(rendah.segmen[0].pesan, /alignment/);
  assert.deepEqual(rendah.segmen[0].slot_alignment_rendah, [2]);
  assert.ok(rendah.slot_bermasalah.includes(2));

  const ragu = evaluateCoverageQc([
    { ...basis, slotIndex: 1, segmentKey: 1, chosenAlignment: 0.9, verifierStatus: 'ragu', verifierSkor: 60 },
  ]);
  assert.equal(ragu.segmen[0].status, 'peringatan');
  assert.match(ragu.segmen[0].pesan, /slot 2 verifier ragu/);
  assert.deepEqual(ragu.segmen[0].slot_verifier_ragu, [1]);

  const tidakCocok = evaluateCoverageQc([
    { ...basis, slotIndex: 3, segmentKey: 3, chosenAlignment: 0.9, verifierStatus: 'tidak_cocok', verifierSkor: 35 },
  ]);
  assert.equal(tidakCocok.segmen[0].status, 'perlu_swap');
  assert.ok(tidakCocok.slot_bermasalah.includes(3));

  const yakin = evaluateCoverageQc([
    { ...basis, slotIndex: 0, segmentKey: 0, chosenAlignment: 0.9, verifierStatus: 'cocok', verifierSkor: 90 },
  ]);
  assert.equal(yakin.segmen[0].status, 'lolos');
});

test('Gelombang 5: brief klausa eksplisit dari panduan+VO', () => {
  const contract = buildSlotSemanticContract({
    slotIdx: 2, totalSlots: 5, pillar: 'penjelasan_produk',
    teks: 'Jahitannya rapi dan kuat, warna abu-abu tidak mudah pudar',
    visualDirection: 'Close-up jahitan celana abu-abu ditarik',
  });
  const brief = buildClauseVisualBrief({ teksKlausa: contract.narrationText, contract });
  assert.equal(brief.anchorType, 'DETAIL_PRODUK');
  assert.equal(brief.skalaShot, 'close-up');
  assert.ok(brief.objekWajib.some((o) => o.includes('jahitan')));
  assert.ok(brief.warnaWajib.includes('abu-abu') || brief.warnaWajib.includes('abu'));
  assert.ok(brief.dilarang.some((d) => d.includes('varian warna lain')));
  assert.match(brief.ringkasan, /DETAIL_PRODUK/);
});

test('Gelombang 5: beam menghormati bannedUnits (re-pick verifier)', () => {
  const cand = (unitId: number, score: number) => ({
    unitId, videoId: unitId, binKey: `b${unitId}`, startSec: 0, durationSec: 2,
    score, shotType: 'medium', hasProductVisible: true,
  });
  const slots = [{ isPriorityHeroSlot: false, anchorType: 'PENDUKUNG' }];
  const matrix = [[cand(1, 10), cand(2, 9)]];
  const normal = runUnifiedEditorialBeamSearch({ slots, scoredMatrix: matrix, videoCount: 2 });
  assert.equal(normal.chosenPerSlot[0].candidate.unitId, 1);
  const repick = runUnifiedEditorialBeamSearch({
    slots, scoredMatrix: matrix, videoCount: 2,
    bannedUnitsPerSlot: new Map([[0, new Set([1])]]),
  });
  assert.equal(repick.chosenPerSlot[0].candidate.unitId, 2);
});

test('Gelombang 5: QC per klausa membawa teks, brief, klip, verifier, re-pick', () => {
  const qc = evaluateCoverageQc([{
    slotIndex: 0, segmentKey: 0, anchor: 'DETAIL_PRODUK', requiredDurationSec: 2,
    chosenKey: 'unit:7', chosenGatePass: true, chosenAlignment: 0.9,
    candidates: [{ key: 'unit:7', durationSec: 3, hardGatePass: true }],
    teksKlausa: 'Jahitannya rapi', briefRingkasan: 'DETAIL_PRODUK · close-up · wajib: jahitan',
    klipTerpilihLabel: 'celana-abu.mp4 @12,0 dtk', bagianCocok: ['jahitan'], bagianHilang: [],
    verifierStatus: 'cocok', verifierAlasan: 'jahitan terlihat', repickHasil: 'diganti dari unit 3',
  }]);
  assert.equal(qc.klausa?.[0].teks_klausa, 'Jahitannya rapi');
  assert.match(qc.klausa?.[0].brief || '', /jahitan/);
  assert.match(qc.klausa?.[0].klip_terpilih || '', /celana-abu/);
  assert.equal(qc.klausa?.[0].repick_hasil, 'diganti dari unit 3');
});

test('Gelombang 7: beam klausa membuktikan menolak produk diam, memilih uji bahan', () => {
  const beam = runUnifiedEditorialBeamSearch({
    slots: [{ isPriorityHeroSlot: false, maksudKlausa: 'membuktikan', narrationText: 'Bahannya adem dan tidak nerawang' }],
    scoredMatrix: [[
      { unitId: 1, videoId: 1, binKey: 'b1', startSec: 0, durationSec: 2, score: 9.9, shotType: 'wide', hasProductVisible: true, buktiMaksudSkor: 0.3, buktiMaksudLolos: false },
      { unitId: 2, videoId: 1, binKey: 'b2', startSec: 3, durationSec: 2, score: 1.2, shotType: 'close-up', hasProductVisible: true, buktiMaksudSkor: 0.95, buktiMaksudLolos: true },
    ]],
    videoCount: 1,
  });
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 2);
});

test('Gelombang 7: judge gagal/bukti belum ada mengubah status QC, bukan lolos', () => {
  const report = evaluateCoverageQc([{
    slotIndex: 0, requiredDurationSec: 2, chosenKey: 'unit:1', chosenGatePass: true,
    chosenAlignment: 0.9,
    candidates: [{ key: 'unit:1', durationSec: 3, hardGatePass: true, usable: true }],
    teksKlausa: 'Bahannya adem tidak nerawang', maksudKlausa: 'membuktikan',
    buktiAda: false, judgeSkor: 0.4, judgeGatePass: false,
    judgeFailures: ['bukti maksud klausa belum ada (membuktikan)'],
    saranShot: 'Rekam tangan menarik bahan menghadap cahaya.',
  }]);
  assert.notEqual(report.status, 'lolos');
  assert.equal(report.klausa?.[0].maksud_klausa, 'membuktikan');
  assert.equal(report.klausa?.[0].bukti_ada, false);
  assert.match(report.klausa?.[0].saran_shot || '', /menarik bahan/);
});

test('Gelombang 8: beam slot pengenalan menolak dipakai model, memilih terbungkus', () => {
  const beam = runUnifiedEditorialBeamSearch({
    slots: [{
      isPriorityHeroSlot: true, pillar: 'solusi_produk', isCorePillar: true,
      anchorType: 'SOLUSI_PRODUK', hardGateStrict: true, slotIndex: 1,
      narrationText: 'Solusinya celana dari Riliza', merekDisebut: 'Riliza',
    }],
    scoredMatrix: [[
      { unitId: 1, videoId: 0, binKey: 'b1', startSec: 0, durationSec: 2.5, score: 9.9, shotType: 'action', hasProductVisible: true, isProductInUse: true, keadaanProduk: 'dipakai_model', pengenalanLolos: false, pengenalanSkor: 12, merekStatus: 'cocok', hardGatePass: false },
      { unitId: 2, videoId: 0, binKey: 'b2', startSec: 4, durationSec: 2.5, score: 1.0, shotType: 'medium', hasProductVisible: true, keadaanProduk: 'terbungkus', keadaanKeyakinan: 0.95, pengenalanLolos: true, pengenalanSkor: 70, merekStatus: 'tidak_terbaca', hardGatePass: true },
      { unitId: 3, videoId: 0, binKey: 'b3', startSec: 8, durationSec: 2.5, score: 8.0, shotType: 'close-up', hasProductVisible: true, keadaanProduk: 'detail_bahan', pengenalanLolos: false, pengenalanSkor: 14, merekStatus: 'tidak_terbaca', hardGatePass: false },
    ]],
    videoCount: 1,
  });
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 2);
  assert.deepEqual(beam.pengenalanFallbackSlots, []);
});

test('Gelombang 8: merek cocok menang atas terbungkus tanpa merek; merek beda kontradiksi', () => {
  const slot = {
    isPriorityHeroSlot: true, pillar: 'solusi_produk', isCorePillar: true,
    anchorType: 'SOLUSI_PRODUK', hardGateStrict: true, slotIndex: 1,
    narrationText: 'Solusinya celana dari Riliza', merekDisebut: 'Riliza',
  };
  const beam = runUnifiedEditorialBeamSearch({
    slots: [slot],
    scoredMatrix: [[
      { unitId: 1, videoId: 0, binKey: 'b1', startSec: 0, durationSec: 2.5, score: 2.4, shotType: 'medium', hasProductVisible: true, keadaanProduk: 'terbungkus', pengenalanLolos: true, pengenalanSkor: 62, merekStatus: 'tidak_terbaca', hardGatePass: true },
      { unitId: 2, videoId: 0, binKey: 'b2', startSec: 4, durationSec: 2.5, score: 1.0, shotType: 'medium', hasProductVisible: true, keadaanProduk: 'merek_ditunjukkan', merekTerbaca: 'Riliza', pengenalanLolos: true, pengenalanSkor: 98, merekStatus: 'cocok', hardGatePass: true },
      { unitId: 3, videoId: 0, binKey: 'b3', startSec: 8, durationSec: 2.5, score: 9.9, shotType: 'medium', hasProductVisible: true, keadaanProduk: 'merek_ditunjukkan', merekTerbaca: 'Rilana', pengenalanLolos: false, pengenalanSkor: 15, merekStatus: 'beda', hardGatePass: false, hardContradiction: true },
    ]],
    videoCount: 1,
  });
  assert.equal(beam.chosenPerSlot[0].candidate.unitId, 2);

  const contract = buildSlotSemanticContract({
    slotIdx: 1, totalSlots: 4, pillar: 'solusi_produk', segmenNama: 'Solusi',
    teks: 'Solusinya celana dari Riliza', merekDisebut: 'Riliza',
  });
  const beda = evaluateSlotHardRequirements(contract, {
    keadaanProduk: 'merek_ditunjukkan', merekTerbaca: 'Rilana',
    pengenalanLolos: false, merekStatus: 'beda',
    pengenalanGagal: ['merek terbaca (Rilana) berbeda dari merek disebut "Riliza"'],
    visibleTextOcr: ['Rilana'], brandVisibilityScore: 0.9,
  });
  assert.equal(beda.pass, false);
  assert.ok(beda.failures.some((f) => f.code === 'pengenalan_merek_beda'));
  assert.match(beda.failures[0].shot_disarankan, /Riliza/);
});

test('Gelombang 8: tanpa kandidat pengenalan terflag fallback + QC perlu footage', () => {
  const beam = runUnifiedEditorialBeamSearch({
    slots: [{
      isPriorityHeroSlot: true, pillar: 'solusi_produk', isCorePillar: true,
      anchorType: 'SOLUSI_PRODUK', hardGateStrict: true, slotIndex: 1,
      narrationText: 'Solusinya celana dari Riliza', merekDisebut: 'Riliza',
    }],
    scoredMatrix: [[
      { unitId: 1, videoId: 0, binKey: 'b1', startSec: 0, durationSec: 2.5, score: 5, shotType: 'action', hasProductVisible: true, isProductInUse: true, keadaanProduk: 'dipakai_model', pengenalanLolos: false, pengenalanSkor: 10, merekStatus: 'cocok', hardGatePass: false },
    ]],
    videoCount: 1,
  });
  assert.deepEqual(beam.pengenalanFallbackSlots, [0]);
  assert.equal(beam.chosenPerSlot[0].usedUnusableFallback, true);

  const report = evaluateCoverageQc([{
    slotIndex: 1, segmentLabel: 'Solusi', anchor: 'SOLUSI_PRODUK',
    requiredDurationSec: 2.5, chosenKey: 'unit:1', chosenGatePass: false,
    chosenAlignment: 0.9,
    candidates: [{ key: 'unit:1', durationSec: 3, hardGatePass: false, usable: true }],
    teksKlausa: 'Solusinya celana dari Riliza',
    slotPengenalanProduk: true, pengenalanLolos: false,
    pengenalanKeadaan: 'dipakai_model', pengenalanMerekStatus: 'cocok',
    pengenalanAlasan: 'produk sudah dipakai model',
    pengenalanSaran: 'Rekam kemasan utuh Riliza lalu dekatkan merek/nametag Riliza.',
    adaKandidatPengenalanLolos: false,
  }]);
  assert.equal(report.status, 'perlu_footage');
  assert.deepEqual(report.segmen[0].slot_pengenalan_gagal, [1]);
  assert.equal(report.klausa?.[0].keadaan_produk, 'dipakai_model');
  assert.equal(report.klausa?.[0].pengenalan_lolos, false);
  assert.match(report.pesan.join(' '), /Riliza/);
});

test('Gelombang 8: kesinambungan kemasan menghukum warna beda di slot berikut', () => {
  const beam = runUnifiedEditorialBeamSearch({
    slots: [
      { isPriorityHeroSlot: true, pillar: 'solusi_produk', anchorType: 'SOLUSI_PRODUK', hardGateStrict: true, slotIndex: 1, narrationText: 'Solusinya dari Riliza', merekDisebut: 'Riliza' },
      { isPriorityHeroSlot: false, pillar: 'penjelasan_produk', anchorType: 'DETAIL_PRODUK', slotIndex: 2, narrationText: 'Jahitannya rapi' },
    ],
    scoredMatrix: [
      [{ unitId: 1, videoId: 0, binKey: 'b1', startSec: 0, durationSec: 2.5, score: 2, shotType: 'medium', hasProductVisible: true, keadaanProduk: 'terbungkus', pengenalanLolos: true, pengenalanSkor: 80, merekStatus: 'cocok', warnaDominanProduk: 'abu-abu', varianLabel: 'abu muda', hardGatePass: true }],
      [
        { unitId: 2, videoId: 0, binKey: 'b2', startSec: 4, durationSec: 2.5, score: 3.0, shotType: 'close-up', hasProductVisible: true, warnaDominanProduk: 'navy', varianLabel: 'navy' },
        { unitId: 3, videoId: 0, binKey: 'b3', startSec: 8, durationSec: 2.5, score: 1.0, shotType: 'close-up', hasProductVisible: true, warnaDominanProduk: 'abu-abu', varianLabel: 'abu muda' },
      ],
    ],
    videoCount: 1,
  });
  assert.equal(beam.chosenPerSlot[1].candidate.unitId, 3);
});

test('Gelombang 8 server: pilihKlip slot solusi menolak dipakai model, memilih terbungkus merek cocok', () => {
  const cfg = buatKonfigurasiDefault();
  const unitDasar = {
    gerak: 0.5, kecemerlangan: 0.7, kontras_ketajaman: 0.8,
    focus_x: 0.5, focus_y: 0.5, is_unusable: false,
    has_product_visible: true, has_meaningful_activity: true,
    empty_moment_type: 'none' as const, vision_score: 90,
  };
  const units: VisualUnitAnalysis[] = [
    {
      ...unitDasar, unit: 0, video: 0, a: 0, b: 3, durasi: 3,
      jenis_bidikan: 'action', gerak: 0.95, kontras_ketajaman: 0.98,
      content_category: 'demo_pemakaian', is_product_in_use: true,
      keadaan_produk: 'dipakai_model', merek_terbaca: 'Riliza',
      visible_text_ocr: ['Riliza'], brand_visibility_score: 0.9,
      event_label: 'Model memakai celana Riliza sambil berjalan',
      visual_summary: 'Model memakai celana Riliza',
    },
    {
      ...unitDasar, unit: 1, video: 0, a: 4, b: 7, durasi: 3,
      jenis_bidikan: 'medium', gerak: 0.3, kontras_ketajaman: 0.6,
      content_category: 'kemasan', is_packaging_hero: true,
      keadaan_produk: 'terbungkus', merek_terbaca: 'Riliza',
      visible_text_ocr: ['Riliza'], brand_visibility_score: 0.85,
      warna_dominan_produk: 'abu-abu', varian_label: 'abu muda',
      event_label: 'Kemasan utuh celana Riliza masih terbungkus',
      visual_summary: 'Kemasan utuh Riliza terbungkus',
    },
    {
      ...unitDasar, unit: 2, video: 0, a: 8, b: 11, durasi: 3,
      jenis_bidikan: 'close-up', gerak: 0.2,
      content_category: 'detail_produk',
      keadaan_produk: 'detail_bahan', macro_detail_quality: 0.9,
      event_label: 'Close-up jahitan bahan celana',
      visual_summary: 'Detail jahitan bahan',
    },
  ];
  const slots = [
    { mulai: 0, akhir: 2, teks_asli: 'Celana cepat melar itu nyebelin.', peran_alur: 'Hook', fase_pacing: 'opening', affiliate_pillar: 'hook' },
    {
      mulai: 2, akhir: 4.5, teks_asli: 'Solusinya celana dari Riliza.',
      peran_alur: 'Solusi', fase_pacing: 'body', affiliate_pillar: 'solusi_produk',
      arahan_visual: 'Kemasan utuh lalu merek ditunjukkan',
      kata: [
        { kata: 'Solusinya', mulai: 2.0, akhir: 2.5 },
        { kata: 'celana', mulai: 2.5, akhir: 3.0 },
        { kata: 'dari', mulai: 3.0, akhir: 3.3 },
        { kata: 'Riliza', mulai: 3.3, akhir: 4.0 },
      ],
    },
    { mulai: 4.5, akhir: 7, teks_asli: 'Jahitannya rapi dan bahannya adem.', peran_alur: 'Detail', fase_pacing: 'body', affiliate_pillar: 'penjelasan_produk' },
    { mulai: 7, akhir: 9, teks_asli: 'Cek keranjang sekarang.', peran_alur: 'CTA', fase_pacing: 'closing', affiliate_pillar: 'penutup' },
  ];
  const hasil = pilihKlipGlobalOptimal({
    slots, analyzedUnits: units, durasiVideo: [12], cfg,
    productName: 'Celana Kulot Riliza',
  });
  const solusi = hasil.chosenPerSlot[1];
  assert.equal(solusi.unit, 1, 'slot solusi harus kemasan terbungkus, bukan dipakai model/detail');
  assert.equal(solusi.keadaan_produk, 'terbungkus');
  assert.equal(solusi.merek_status, 'cocok');
  assert.equal(solusi.pengenalan_lolos, true);
  assert.deepEqual(hasil.pengenalanFallbackSlots, []);

  // Tanpa kandidat lolos: fallback terflag, bukan diam-diam lolos.
  const tanpaLolos = pilihKlipGlobalOptimal({
    slots, analyzedUnits: [units[0], units[2]], durasiVideo: [12], cfg,
    productName: 'Celana Kulot Riliza',
  });
  assert.deepEqual(tanpaLolos.pengenalanFallbackSlots, [1]);
  assert.equal(tanpaLolos.chosenPerSlot[1].pengenalan_lolos, false);
  assert.equal(tanpaLolos.chosenPerSlot[1].footage_kurang, true);
  assert.match(tanpaLolos.chosenPerSlot[1].suggested_shot_to_record || '', /Riliza/);
  assert.ok(tanpaLolos.visualEvidenceGapSlots.includes(1));

  // Kill-switch mematikan gerbang baru.
  process.env.KATAKLIP_PRODUCT_INTRO = '0';
  try {
    const mati = pilihKlipGlobalOptimal({
      slots, analyzedUnits: units, durasiVideo: [12], cfg,
      productName: 'Celana Kulot Riliza',
    });
    assert.deepEqual(mati.pengenalanFallbackSlots, []);
    assert.notEqual(mati.chosenPerSlot[1].slot_pengenalan_produk, true);
  } finally {
    delete process.env.KATAKLIP_PRODUCT_INTRO;
  }
});
