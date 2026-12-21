/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalLedgerRecord, LocalVideoRecord } from '../services/clipcutLocalDb';
import type { CampaignConfig } from '../types/clipcut';
import { buildLocalRencanaForVideo, generateLocalKandidatRanked } from './clipcutLocalPlanner';

function makeCampaign(): CampaignConfig {
  return {
    id: 'camp_1',
    title: 'Kampanye Glowvita',
    nama_produk: 'Serum Glowvita',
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

function makeEntry(overrides: Partial<LocalLedgerRecord>): LocalLedgerRecord {
  return {
    id: `entry_${Math.random().toString(36).slice(2, 8)}`,
    campaign_id: 'camp_1',
    sha256: 'sha_test',
    bucket: 'detail',
    filename: 'clip.mp4',
    media_key: 'media_clip',
    status: 'available',
    durasi: 4.5,
    size_bytes: 2048,
    added_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

test('buildLocalRencanaForVideo prioritizes scroll-stopper Hook clip and packaging/OCR brand hero for Solusi', () => {
  const campaign = makeCampaign();
  const srtText = [
    '1',
    '00:00:00,000 --> 00:00:02,200',
    'Stop scroll! Jangan sampai kulit kusam bikin nggak percaya diri.',
    '',
    '2',
    '00:00:02,200 --> 00:00:06,200',
    'Solusinya pakai Serum Glowvita dengan kemasan botol resmi ini.',
    '',
    '3',
    '00:00:06,200 --> 00:00:09,000',
    'Klik keranjang kuning sekarang mumpung promo.',
  ].join('\n');

  const scriptText =
    'Jangan sampai kulit kusam! Kenalin Serum Glowvita kemasan baru. Langsung checkout sekarang.';

  const video: LocalVideoRecord = {
    id: 'vid_1',
    campaign_id: 'camp_1',
    proyek_key: 'camp_1__vid_1',
    title: 'Skrip Uji Akurasi',
    order: 1,
    vo_file: 'vo.mp3',
    skrip_file: 'vo.srt',
    vo_entry_id: 'vo_1',
    detail_files: ['hook_kaget_tutup_botol.mp4', 'botol_serum_glowvita_label.mp4'],
    demo_files: ['meja_kosong.mp4'],
    umum_files: [],
    detail_entry_ids: ['clip_hook', 'clip_solusi_brand'],
    demo_entry_ids: ['clip_passive'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: true,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 9.0,
    footage_durasi_total: 14.6,
    peringatan: [],
    slot_count: 0,
    script_text: scriptText,
    srt_text: srtText,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  // Clip A: passive background shot (no scroll stopper, no brand visibility)
  const passiveClip = makeEntry({
    id: 'clip_passive',
    filename: 'meja_kosong.mp4',
    media_key: 'm_passive',
    bucket: 'demo',
    media_role: 'demo',
    durasi: 6.0,
    motion_score: 0.12,
    sharpness_score: 0.5,
    is_scroll_stopper: false,
    is_packaging_hero: false,
    brand_visibility_score: 0,
    ai_vision_done: true,
    visual_summary: 'Meja kosong dan tirai ruangan',
    usable: true,
  });

  // Clip B: short dramatic scroll-stopper clip (<= 3.5s) for Hook
  const hookStopperClip = makeEntry({
    id: 'clip_hook',
    filename: 'hook_kaget_tutup_botol.mp4',
    media_key: 'm_hook',
    bucket: 'detail',
    media_role: 'detail',
    durasi: 3.1,
    motion_score: 0.88,
    sharpness_score: 0.9,
    is_scroll_stopper: true,
    scroll_stop_reason: 'Gerakan cepat membuka botol di depan kamera',
    is_packaging_hero: false,
    brand_visibility_score: 0.25,
    ai_vision_done: true,
    visual_summary: 'Ekspresi kaget dan gerakan cepat memegang botol skincare di depan wajah',
    fit_roles: ['hook', 'masalah'],
    usable: true,
  });

  // Clip C: packaging hero with brand OCR & brand_focus_box for Solusi
  const packagingHeroClip = makeEntry({
    id: 'clip_solusi_brand',
    filename: 'botol_serum_glowvita_label.mp4',
    media_key: 'm_solusi',
    bucket: 'detail',
    media_role: 'detail',
    durasi: 5.5,
    motion_score: 0.45,
    sharpness_score: 0.94,
    is_scroll_stopper: false,
    is_packaging_hero: true,
    brand_visibility_score: 0.95,
    visible_text_ocr: ['GLOWVITA', 'SERUM', 'BPOM'],
    brand_focus_box: { x: 0.52, y: 0.44, w: 0.36, h: 0.5 },
    ai_vision_done: true,
    visual_summary: 'Close-up botol Serum Glowvita dengan label brand sangat jelas',
    fit_roles: ['solusi', 'produk', 'bukti'],
    usable: true,
    visual_events: [
      {
        start_frac: 0.1,
        end_frac: 0.85,
        event_label: 'Kemasan Serum Glowvita jelas menghadap kamera',
        shot_type: 'close_up',
        polarity: 'payoff',
        motion_score: 0.45,
        sharpness_score: 0.96,
        visible_text_ocr: ['GLOWVITA', 'SERUM'],
        is_packaging_hero: true,
        brand_visibility_score: 0.96,
        brand_focus_box: { x: 0.52, y: 0.44, w: 0.36, h: 0.5 },
      },
    ],
  });

  const sourceEntries = [passiveClip, hookStopperClip, packagingHeroClip];
  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: {
      id: 'vo_1',
      campaign_id: 'camp_1',
      sha256: 'sha_vo',
      bucket: 'vo',
      filename: 'vo.mp3',
      status: 'available',
      durasi: 9.0,
      size_bytes: 1024,
      added_at: '2026-01-01T00:00:00Z',
    },
    voDuration: 9.0,
    scriptText,
    srtText,
    blueprint: {
      version: 1,
      source_origin: 'gagaswara_affiliate',
      script_title: 'Serum Glowvita',
      segments: [
        {
          segment_index: 0,
          segment_name: 'Hook',
          spoken_dialogue: 'Stop scroll! Jangan sampai kulit kusam bikin nggak percaya diri.',
          visual_direction: 'Visual stop scroll ekspresif',
        },
        {
          segment_index: 1,
          segment_name: 'Solusi',
          spoken_dialogue: 'Solusinya pakai Serum Glowvita dengan kemasan botol resmi ini.',
          visual_direction: 'Tunjukkan kemasan produk dengan label merek Glowvita jelas',
        },
        {
          segment_index: 2,
          segment_name: 'CTA',
          spoken_dialogue: 'Klik keranjang kuning sekarang mumpung promo.',
          visual_direction: 'Ajakan checkout produk',
        },
      ],
      cue_segment_map: [0, 1, 2],
    },
    sourceEntries,
    bgmFiles: [],
  });

  assert.equal(rencana.slot.length, 3);
  // Slot 0 (Hook) must pick the scroll-stopper clip
  assert.equal(rencana.slot[0].video_file, 'hook_kaget_tutup_botol.mp4');
  // Slot 1 (Solusi) must lock onto the packaging/OCR hero clip and propagate brand_focus_box
  assert.equal(rencana.slot[1].video_file, 'botol_serum_glowvita_label.mp4');
  assert.ok(rencana.slot[1].brand_focus_box || rencana.slot[1].roi_box);

  // Swap candidate ranking with sourceEntries must rank packagingHeroClip above passiveClip for Solusi slot
  const ranked = generateLocalKandidatRanked(rencana, 1, sourceEntries);
  const pkgIdx = ranked.semua_kandidat.findIndex((k) => k.video_file === 'botol_serum_glowvita_label.mp4');
  const passiveIdx = ranked.semua_kandidat.findIndex((k) => k.video_file === 'meja_kosong.mp4');
  assert.ok(pkgIdx >= 0 && passiveIdx >= 0);
  assert.ok(pkgIdx < passiveIdx);
});

test('buildLocalRencanaForVideo excludes usable=false clips, aligns Hook opening to apex_start_frac, and emits missing_clip_hints', () => {
  const campaign = makeCampaign();
  const srtText = [
    '1',
    '00:00:00,000 --> 00:00:02,000',
    'Stop scroll dulu! Lihat reaksi cepat ini.',
    '',
    '2',
    '00:00:02,000 --> 00:00:05,000',
    'Pakai setiap pagi biar makin glowing.',
  ].join('\n');

  const unusableClip = makeEntry({
    id: 'clip_blur',
    filename: 'blur_gelap.mp4',
    media_key: 'm_blur',
    bucket: 'detail',
    durasi: 5.0,
    usable: false,
    is_scroll_stopper: true,
    is_packaging_hero: true,
    brand_visibility_score: 0.99,
  });

  const apexHookClip = makeEntry({
    id: 'clip_apex',
    filename: 'reaksi_natural.mp4',
    media_key: 'm_apex',
    bucket: 'demo',
    media_role: 'demo',
    durasi: 6.0,
    motion_score: 0.55,
    sharpness_score: 0.85,
    is_scroll_stopper: false,
    is_packaging_hero: false,
    brand_visibility_score: 0,
    usable: true,
    visual_events: [
      {
        start_frac: 0.35,
        end_frac: 0.9,
        apex_start_frac: 0.5, // 3.0s inside a 6s clip -> pre-roll should land near 2.88s
        apex_end_frac: 0.85,
        event_label: 'Gerakan puncak di tengah klip',
        shot_type: 'action',
        polarity: 'problem',
        motion_score: 0.72,
        sharpness_score: 0.88,
        usable: true,
      },
    ],
  });

  const scriptText = 'Stop scroll dulu! Pakai setiap pagi biar makin glowing.';
  const video: LocalVideoRecord = {
    id: 'vid_2',
    campaign_id: 'camp_1',
    proyek_key: 'camp_1__vid_2',
    title: 'Uji Apex & Missing Hints',
    order: 2,
    vo_file: 'vo2.mp3',
    skrip_file: 'vo2.srt',
    vo_entry_id: 'vo_2',
    detail_files: ['blur_gelap.mp4'],
    demo_files: ['reaksi_natural.mp4'],
    umum_files: [],
    detail_entry_ids: ['clip_blur'],
    demo_entry_ids: ['clip_apex'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: true,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 5.0,
    footage_durasi_total: 11.0,
    peringatan: [],
    slot_count: 0,
    script_text: scriptText,
    srt_text: srtText,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: null,
    voDuration: 5.0,
    scriptText,
    srtText,
    sourceEntries: [unusableClip, apexHookClip],
    bgmFiles: [],
  });

  assert.ok(rencana.slot.length >= 2);
  // Unusable clip should never be chosen when a usable clip exists
  assert.ok(rencana.slot.every((s) => s.video_file !== 'blur_gelap.mp4'));
  // Opening Hook slot should start near apex_start_frac (3.0 - 0.12 = 2.88s)
  assert.ok(rencana.slot[0].sumber_mulai >= 2.5 && rencana.slot[0].sumber_mulai <= 3.1);
  // Missing Scroll-Stopper & Packaging Hero hints should be surfaced
  const hints = Array.isArray(rencana.ringkasan?.missing_clip_hints)
    ? (rencana.ringkasan?.missing_clip_hints as string[])
    : [];
  assert.ok(hints.length >= 1);
});


function makeVideoUji(id: string, voDurasi: number): LocalVideoRecord {
  return {
    id,
    campaign_id: 'camp_1',
    proyek_key: `camp_1__${id}`,
    title: 'Skrip Uji Jeda Napas',
    order: 3,
    vo_file: 'vo.mp3',
    skrip_file: 'vo.srt',
    vo_entry_id: 'vo_1',
    detail_files: [],
    demo_files: [],
    umum_files: [],
    detail_entry_ids: [],
    demo_entry_ids: [],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: true,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: voDurasi,
    footage_durasi_total: 24,
    peringatan: [],
    slot_count: 0,
    script_text: '',
    srt_text: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function makeEntriesUji() {
  return [0, 1, 2].map((i) =>
    makeEntry({
      id: `clip_napas_${i}`,
      filename: `klip_napas_${i}.mp4`,
      media_key: `m_napas_${i}`,
      bucket: i === 0 ? 'detail' : 'demo',
      media_role: i === 0 ? 'detail' : 'demo',
      durasi: 8,
      motion_score: 0.5,
      sharpness_score: 0.85,
      usable: true,
      visual_summary: 'Produk dipakai dan ditunjukkan jelas ke kamera',
    })
  );
}

test('Gelombang 5 irisan B lokal: grouping tidak merge menyeberangi jeda napas', () => {
  const campaign = makeCampaign();
  const srtText = [
    '1',
    '00:00:00,000 --> 00:00:02,000',
    'Bahannya katun adem dipakai',
    '',
    '2',
    '00:00:02,000 --> 00:00:04,300',
    'seharian tanpa bikin gerah sama sekali.',
    '',
    '3',
    '00:00:04,300 --> 00:00:06,200',
    'Klik keranjang kuning sekarang juga.',
  ].join('\n');
  const base = {
    campaign,
    video: makeVideoUji('vid_napas', 6.2),
    voEntry: null,
    voDuration: 6.2,
    scriptText: 'Bahannya katun adem dipakai seharian. Klik keranjang kuning sekarang juga.',
    srtText,
    sourceEntries: makeEntriesUji(),
    bgmFiles: [],
    audioAnalysis: {
      duration: 6.2,
      speechStart: 0,
      speechEnd: 6.2,
      intervals: [{ start: 0, end: 6.2 }],
      silences: [{ start: 1.85, end: 2.15 }],
    },
  };
  const aktif = buildLocalRencanaForVideo({ ...base });
  const mati = buildLocalRencanaForVideo({ ...base, breathCutsEnabled: false });
  // Tanpa guard, keepWholeSentence menyatukan cue 1+2 menjadi satu group.
  assert.equal(mati.rencana.slot.length, 2);
  // Dengan jeda napas 0.3 dtk di batas, cue 1 dan 2 menjadi shot terpisah.
  assert.equal(aktif.rencana.slot.length, 3);
  assert.ok(
    aktif.rencana.slot.some((s: any) => s.alasan_potong),
    'metadata alasan_potong diteruskan ke slot rencana'
  );
});

test('Gelombang 5 irisan B lokal: fallback blueprint 1 segmen dipecah per kalimat', () => {
  const campaign = makeCampaign();
  const spoken =
    'Kulitku dulu kusam dan kering banget. Sekarang pakai serum Glowvita wajah terasa cerah. Klik keranjang kuning sekarang mumpung promo besar.';
  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video: makeVideoUji('vid_satu_segmen', 9),
    voEntry: null,
    voDuration: 9,
    scriptText: spoken,
    blueprint: {
      version: 1,
      source_origin: 'gagaswara_affiliate',
      script_title: 'Serum Glowvita',
      segments: [
        {
          segment_index: 0,
          segment_name: 'Solusi',
          spoken_dialogue: spoken,
          visual_direction: 'Tunjukkan kemasan serum dan wajah cerah',
        },
      ],
      cue_segment_map: [],
    },
    sourceEntries: makeEntriesUji(),
    bgmFiles: [],
    audioAnalysis: {
      duration: 9,
      speechStart: 0,
      speechEnd: 9,
      intervals: [{ start: 0, end: 9 }],
      silences: [
        { start: 2.7, end: 3.0 },
        { start: 5.8, end: 6.1 },
      ],
    },
  });
  assert.ok(rencana.slot.length >= 3, `satu segmen menjadi beberapa slot, dapat ${rencana.slot.length}`);
  assert.ok(
    rencana.slot.every((s) => s.segmen_indeks === 0),
    'semua pecahan mewarisi segmen_indeks induk'
  );
  assert.equal(rencana.slot[0].mulai, 0);
  assert.ok(Math.abs(rencana.slot[rencana.slot.length - 1].akhir - 9) < 0.05);
  for (let i = 1; i < rencana.slot.length; i++) {
    assert.ok(rencana.slot[i].mulai >= rencana.slot[i - 1].akhir - 0.05, 'urutan monotonic');
  }
});

function fixturePengenalanLokal() {
  const campaign = makeCampaign();
  const srtText = [
    '1',
    '00:00:00,000 --> 00:00:02,000',
    'Stop scroll! Kulit kusam bikin nggak percaya diri.',
    '',
    '2',
    '00:00:02,000 --> 00:00:05,000',
    'Solusinya pakai Serum Glowvita ini.',
    '',
    '3',
    '00:00:05,000 --> 00:00:08,000',
    'Lihat detail label dan teksturnya dari dekat.',
    '',
    '4',
    '00:00:08,000 --> 00:00:10,000',
    'Klik keranjang kuning sekarang juga.',
  ].join('\n');
  const blueprint = {
    version: 1,
    source_origin: 'gagaswara_affiliate',
    script_title: 'Serum Glowvita',
    segments: [
      {
        segment_index: 0,
        segment_name: 'Hook',
        spoken_dialogue: 'Stop scroll! Kulit kusam bikin nggak percaya diri.',
        visual_direction: 'Visual stop scroll ekspresif masalah kulit kusam',
      },
      {
        segment_index: 1,
        segment_name: 'Solusi',
        spoken_dialogue: 'Solusinya pakai Serum Glowvita ini.',
        visual_direction: 'Tunjukkan kemasan masih terbungkus dengan merek Glowvita terbaca',
      },
      {
        segment_index: 2,
        segment_name: 'Detail',
        spoken_dialogue: 'Lihat detail label dan teksturnya dari dekat.',
        visual_direction: 'Detail produk jarak dekat label dan tekstur',
      },
      {
        segment_index: 3,
        segment_name: 'CTA',
        spoken_dialogue: 'Klik keranjang kuning sekarang juga.',
        visual_direction: 'Produk keadaan terbaik ajakan checkout',
      },
    ],
    cue_segment_map: [0, 1, 2, 3],
  } as any;
  const ev = (over: Record<string, unknown>) =>
    ({
      start_frac: 0.05,
      end_frac: 0.9,
      event_label: 'Adegan produk',
      shot_type: 'medium',
      polarity: 'payoff',
      motion_score: 0.5,
      sharpness_score: 0.9,
      usable: true,
      has_product_visible: true,
      has_meaningful_activity: true,
      ...over,
    }) as any;
  const hook = makeEntry({
    id: 'clip_hook8',
    filename: 'hook_kusam.mp4',
    media_key: 'm_hook8',
    bucket: 'demo',
    media_role: 'demo',
    durasi: 5,
    is_scroll_stopper: true,
    motion_score: 0.85,
    sharpness_score: 0.9,
    usable: true,
    visual_summary: 'Wajah kusam kaget stop scroll masalah kulit',
    visual_events: [
      ev({
        event_label: 'Ekspresi kaget kulit kusam stop scroll',
        polarity: 'problem',
        is_scroll_stopper: true,
        motion_score: 0.85,
      }),
    ],
  });
  const terbungkus = makeEntry({
    id: 'clip_terbungkus8',
    filename: 'kemasan_terbungkus_merah.mp4',
    media_key: 'm_terbungkus8',
    bucket: 'demo',
    media_role: 'demo',
    durasi: 6,
    is_scroll_stopper: true,
    is_packaging_hero: true,
    brand_visibility_score: 0.95,
    visible_text_ocr: ['GLOWVITA'],
    motion_score: 0.6,
    sharpness_score: 0.94,
    usable: true,
    visual_summary: 'Kemasan Serum Glowvita masih terbungkus tersegel warna merah merek terbaca',
    visual_events: [
      ev({
        start_frac: 0.1,
        end_frac: 0.75,
        event_label: 'Kemasan Glowvita masih terbungkus tersegel dipegang ke kamera',
        unboxing_stage: 'sealed_package',
        is_packaging_hero: true,
        brand_visibility_score: 0.96,
        visible_text_ocr: ['GLOWVITA'],
        warna_dominan_produk: 'merah',
        varian_label: 'merah',
      }),
    ],
  });
  const dipakai = makeEntry({
    id: 'clip_dipakai8',
    filename: 'model_memakai_merah.mp4',
    media_key: 'm_dipakai8',
    bucket: 'demo',
    media_role: 'demo',
    durasi: 6,
    motion_score: 0.7,
    sharpness_score: 0.92,
    usable: true,
    visual_summary: 'Model memakai Serum Glowvita di wajah kulit cerah glowing',
    visual_events: [
      ev({
        event_label: 'Model memakai serum Glowvita di wajah sampai cerah',
        is_product_in_use: true,
        content_category: 'demo_pemakaian',
        warna_dominan_produk: 'merah',
        varian_label: 'merah',
      }),
    ],
  });
  const detailMerah = makeEntry({
    id: 'clip_detail_merah8',
    filename: 'detail_label_merah.mp4',
    media_key: 'm_detail_merah8',
    bucket: 'detail',
    media_role: 'detail',
    durasi: 5,
    macro_detail_quality: 0.8,
    motion_score: 0.4,
    sharpness_score: 0.94,
    usable: true,
    visual_summary: 'Detail label tekstur botol merah jarak dekat',
    visual_events: [
      ev({
        event_label: 'Detail label dan tekstur botol merah jarak dekat',
        shot_type: 'close_up',
        content_category: 'detail_produk',
        macro_detail_quality: 0.85,
        warna_dominan_produk: 'merah',
        varian_label: 'merah',
      }),
    ],
  });
  const detailBiru = makeEntry({
    id: 'clip_detail_biru8',
    filename: 'detail_label_biru.mp4',
    media_key: 'm_detail_biru8',
    bucket: 'detail',
    media_role: 'detail',
    durasi: 5,
    macro_detail_quality: 0.95,
    motion_score: 0.65,
    sharpness_score: 0.97,
    usable: true,
    visual_summary: 'Detail label tekstur botol biru jarak dekat sangat tajam',
    visual_events: [
      ev({
        event_label: 'Detail label dan tekstur botol biru jarak dekat',
        shot_type: 'close_up',
        content_category: 'detail_produk',
        macro_detail_quality: 0.95,
        warna_dominan_produk: 'biru',
        varian_label: 'biru',
      }),
    ],
  });
  const cta = makeEntry({
    id: 'clip_cta8',
    filename: 'cta_keadaan_terbaik.mp4',
    media_key: 'm_cta8',
    bucket: 'demo',
    media_role: 'demo',
    durasi: 5,
    motion_score: 0.55,
    sharpness_score: 0.92,
    usable: true,
    visual_summary: 'Produk Glowvita keadaan terbaik tersenyum checkout',
    visual_events: [
      ev({
        event_label: 'Model tersenyum memakai produk keadaan terbaik',
        is_product_in_use: true,
        is_packing_hero: true,
        warna_dominan_produk: 'merah',
      }),
    ],
  });
  const video = makeVideoUji('vid_pengenalan8', 10);
  return { campaign, srtText, blueprint, video, hook, terbungkus, dipakai, detailMerah, detailBiru, cta };
}

test('Gelombang 8 lokal: slot pengenalan menolak dipakai, memilih terbungkus; cadangan tidak habis hook; warna selaras', () => {
  const f = fixturePengenalanLokal();
  const { rencana } = buildLocalRencanaForVideo({
    campaign: f.campaign,
    video: f.video,
    voEntry: null,
    voDuration: 10,
    scriptText:
      'Stop scroll! Solusinya pakai Serum Glowvita ini. Lihat detailnya. Klik keranjang kuning.',
    srtText: f.srtText,
    blueprint: f.blueprint,
    sourceEntries: [f.hook, f.dipakai, f.terbungkus, f.detailBiru, f.detailMerah, f.cta],
    bgmFiles: [],
  });
  const idxIntro = rencana.slot.findIndex((s: any) => s.slot_pengenalan);
  console.log(JSON.stringify(rencana.slot.map((s:any)=>({f:s.video_file,t:s.teks_asli,seg:s.segmen_nama,p:s.affiliate_pillar,a:s.anchor_type,ar:s.arahan_visual,sp:s.slot_pengenalan,k:s.keadaan_produk,m:s.status_merek,md:s.merek_disebut,pg:s.pengenalan_produk})),null,1));
  assert.ok(idxIntro > 0, JSON.stringify(rencana.slot.map((s) => s.video_file)));
  const intro = rencana.slot[idxIntro] as any;
  assert.equal(intro.video_file, 'kemasan_terbungkus_merah.mp4');
  assert.ok(
    ['terbungkus', 'merek_ditunjukkan'].includes(intro.keadaan_produk),
    `keadaan ${intro.keadaan_produk}`
  );
  assert.equal(intro.status_merek, 'cocok');
  assert.equal(intro.pengenalan_produk?.lolos, true);
  // Jendela mikro mulai di awal rangkaian event (0.1 * 6 dtk).
  assert.ok(Math.abs(intro.sumber_mulai - 0.6) < 0.05, `mulai ${intro.sumber_mulai}`);
  // Cadangan tidak dipakai slot lain.
  assert.ok(
    rencana.slot.every(
      (s, i) => i === idxIntro || s.video_file !== 'kemasan_terbungkus_merah.mp4'
    )
  );
  // Kesinambungan warna: detail merah, bukan biru yang lebih tajam.
  assert.equal(rencana.slot[idxIntro + 1].video_file, 'detail_label_merah.mp4');
  assert.equal(
    (rencana.slot[idxIntro + 1] as any).kesinambungan_kemasan?.lolos,
    true
  );
});

test('Gelombang 8 lokal: tanpa shot pengenalan terflag eksplisit + saran rekam, bukan lolos diam-diam', () => {
  const f = fixturePengenalanLokal();
  const { rencana } = buildLocalRencanaForVideo({
    campaign: f.campaign,
    video: f.video,
    voEntry: null,
    voDuration: 10,
    scriptText:
      'Stop scroll! Solusinya pakai Serum Glowvita ini. Lihat detailnya. Klik keranjang kuning.',
    srtText: f.srtText,
    blueprint: f.blueprint,
    sourceEntries: [f.hook, f.dipakai, f.detailMerah, f.cta],
    bgmFiles: [],
  });
  const idxIntro = rencana.slot.findIndex((s: any) => s.slot_pengenalan);
  assert.ok(idxIntro > 0);
  const intro = rencana.slot[idxIntro] as any;
  assert.equal(intro.status_merek, 'belum_ada_shot');
  assert.equal(intro.belum_ada_shot_pengenalan, true);
  assert.equal(intro.pengenalan_produk?.lolos, false);
  assert.equal(intro.footage_kurang, true);
  assert.match(intro.missing_reason || '', /Belum ada shot unboxing\/merek/);
  assert.match(intro.suggested_shot_to_record || '', /kemasan utuh/i);
  const hints = (rencana.ringkasan?.missing_clip_hints as string[]) || [];
  assert.ok(hints.some((h) => /Belum ada shot unboxing\/merek/.test(h)));
  const klausa = (rencana.ringkasan?.qc_coverage_pra_render as any)?.klausa || [];
  const klausaIntro = klausa.find((k: any) => k.slot_index === idxIntro);
  assert.equal(klausaIntro?.merek_status, 'belum_ada_shot');
  assert.equal(klausaIntro?.pengenalan_lolos, false);
});

test('Gelombang 8 lokal: panduan eksplisit model memakai dihormati, bukan slot pengenalan', () => {
  const f = fixturePengenalanLokal();
  const blueprint = JSON.parse(JSON.stringify(f.blueprint));
  blueprint.segments[1].visual_direction =
    'Model memakai produk di wajah, demo pemakaian langsung';
  const { rencana } = buildLocalRencanaForVideo({
    campaign: f.campaign,
    video: f.video,
    voEntry: null,
    voDuration: 10,
    scriptText:
      'Stop scroll! Solusinya pakai Serum Glowvita ini. Lihat detailnya. Klik keranjang kuning.',
    srtText: f.srtText,
    blueprint,
    sourceEntries: [f.hook, f.dipakai, f.detailMerah, f.cta],
    bgmFiles: [],
  });
  assert.ok(
    rencana.slot.every((s: any) => !s.belum_ada_shot_pengenalan),
    'panduan dipakai model tidak ditandai belum ada shot unboxing'
  );
  const hints = (rencana.ringkasan?.missing_clip_hints as string[]) || [];
  assert.ok(!hints.some((h) => /Belum ada shot unboxing\/merek/.test(h)));
});
