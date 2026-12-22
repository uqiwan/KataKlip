/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gelombang 11 lokal: reveal nyata masih produk mau dipakai padahal
 * unboxing kemasan utuh bermerek ada di footage detail. Pool utama
 * tier dulu jarak kemudian, pass akhir upgrade, meta event tidak
 * mewarisi hero/OCR entry, field vision tersimpan, rencana lama
 * invalidasi, dan Director QA tidak menurunkan utama.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bolehPenyesuaianDirekturLokal,
  buildLocalRencanaForVideo,
  generateLocalKandidatRanked,
  metaKeadaanLokal,
  nilaiPengenalanLokal,
  saringPoolUtamaPengenalanLokal,
  terapkanPengenalanProdukLokal,
  tierPengenalanLokal,
} from './clipcutLocalPlanner';
import {
  entryPerluVisionLokal,
  LOCAL_PLANNER_VERSION,
  LOCAL_VISION_FIELD_VERSION,
  petakanFieldKeadaanVisionLokal,
  rencanaLokalPerluDibangunUlang,
  stempelVersiRencanaLokal,
} from '../services/clipcutLocalDb';
import { revealDiagnostikSatuBaris } from '../components/clipcut/qcCoverageView';

function entry(overrides: any = {}): any {
  return {
    id: 'e_x',
    campaign_id: 'c1',
    sha256: 'sha-x',
    filename: 'x.mp4',
    media_key: 'm_x',
    bucket: 'demo',
    media_role: 'demo',
    status: 'available',
    durasi: 12,
    size_bytes: 1,
    added_at: '2026-01-01T00:00:00Z',
    usable: true,
    has_product_visible: true,
    has_meaningful_activity: true,
    ai_vision_done: true,
    visual_events: [],
    ...overrides,
  };
}

function ev(overrides: any = {}): any {
  return {
    start_frac: 0,
    end_frac: 0.25,
    event_label: 'Adegan produk',
    shot_type: 'medium',
    polarity: 'process',
    motion_score: 0.5,
    sharpness_score: 0.9,
    has_product_visible: true,
    has_meaningful_activity: true,
    usable: true,
    ...overrides,
  };
}

/** Demo lolos lemah: kemasan dipegang, merek tidak terbaca. */
function entryDemoLemah(): any {
  return entry({
    id: 'e_demo',
    filename: 'demo.mp4',
    media_key: 'm_demo',
    bucket: 'demo',
    media_role: 'demo',
    visual_events: [
      ev({
        start_frac: 0,
        end_frac: 0.25,
        event_label: 'Model kaget masalah celana longgar',
        is_scroll_stopper: true,
        scroll_stop_score: 0.9,
        keadaan_produk: 'dipakai_model',
        is_product_in_use: true,
      }),
      ev({
        start_frac: 0.3,
        end_frac: 0.55,
        event_label: 'Kemasan produk dipegang model',
        keadaan_produk: 'terbungkus',
        is_packaging_hero: true,
        brand_visibility_score: 0.3,
      }),
      ev({
        start_frac: 0.6,
        end_frac: 0.85,
        event_label: 'Model memakai celana hasil terbaik',
        keadaan_produk: 'dipakai_model',
        is_product_in_use: true,
      }),
    ],
  });
}

/** Detail full: unboxing kemasan utuh bermerek Riliza. */
function entryDetailFull(): any {
  return entry({
    id: 'e_detail',
    filename: 'detail.mp4',
    media_key: 'm_detail',
    bucket: 'detail',
    media_role: 'detail',
    visual_events: [
      ev({
        start_frac: 0,
        end_frac: 0.3,
        apex_start_frac: 0.18,
        apex_end_frac: 0.28,
        event_label: 'Unboxing kemasan utuh merek Riliza terbaca',
        shot_type: 'close-up',
        unboxing_stage: 'full_unboxing_sequence',
        keadaan_produk: 'baru_dibuka',
        is_unboxing_reveal: true,
        is_packaging_hero: true,
        brand_visibility_score: 0.95,
        visible_text_ocr: ['RILIZA'],
        merek_terbaca: 'Riliza',
      }),
      ev({
        start_frac: 0.4,
        end_frac: 0.65,
        event_label: 'Detail jahitan celana rapi',
        shot_type: 'close-up',
        keadaan_produk: 'detail_bahan',
        content_category: 'detail_produk',
        macro_detail_quality: 0.9,
      }),
    ],
  });
}

function campaign(): any {
  return {
    id: 'camp_1',
    title: 'Kampanye Riliza',
    nama_produk: 'Celana Riliza',
    preset: 'ugc_natural',
    platform_target: 'tiktok',
    ritme_editing: 'standar',
    mode_bingkai: 'crop',
    profil_warna: 'natural_crisp',
    font_gaya: 'tebal_modern',
    hook_text_default: 'Stop!',
    cta_text_default: 'Checkout',
    cta_jenis: 'keranjang',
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

function video(overrides: any = {}): any {
  return {
    id: 'vid_1',
    campaign_id: 'camp_1',
    proyek_key: 'camp_1__vid_1',
    title: 'Uji G11',
    order: 1,
    vo_file: 'vo.mp3',
    vo_entry_id: 'vo_1',
    detail_files: ['detail.mp4'],
    demo_files: ['demo.mp4'],
    umum_files: [],
    detail_entry_ids: ['e_detail'],
    demo_entry_ids: ['e_demo'],
    umum_entry_ids: [],
    status: 'draft_timeline',
    has_vo: true,
    has_detail: true,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 12,
    footage_durasi_total: 24,
    peringatan: [],
    slot_count: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

const blueprint: any = {
  version: 1,
  source_origin: 'gagaswara_affiliate',
  script_title: 'Celana Riliza',
  segments: [
    {
      segment_index: 0,
      segment_name: 'HOOK',
      segment_subtype: 'hook',
      spoken_dialogue: 'Stop dulu, celana longgar bikin nggak pede.',
      visual_direction: 'Model kaget masalah celana',
    },
    {
      segment_index: 1,
      segment_name: 'PRODUCT REVEAL + CURIOSITY',
      segment_subtype: 'reveal_curiosity',
      spoken_dialogue: 'Kenalin celana Riliza, ini kemasannya.',
      visual_direction: 'Unboxing kemasan utuh merek Riliza terbaca',
    },
    {
      segment_index: 2,
      segment_name: 'DETAIL',
      segment_subtype: 'detail',
      spoken_dialogue: 'Jahitannya rapi dan bahannya adem.',
      visual_direction: 'Detail jahitan jarak dekat',
    },
    {
      segment_index: 3,
      segment_name: 'CTA',
      segment_subtype: 'cta',
      spoken_dialogue: 'Klik keranjang kuning sekarang.',
      visual_direction: 'Model memakai hasil terbaik',
    },
  ],
  cue_segment_map: [0, 1, 2, 3],
};

function utamaDari(rencana: any): any {
  return rencana.slot.find(
    (s: any) => s.pengenalan_peran === 'pengenalan_utama'
  );
}

test('G11 pool utama: tier dulu jarak kemudian, demo lemah tidak mengunci detail full', () => {
  const demo = entryDemoLemah();
  const detail = entryDetailFull();
  const nilaiDemo = nilaiPengenalanLokal({
    entry: demo,
    ev: demo.visual_events[1],
    merekDisebut: 'Riliza',
  });
  const nilaiDetail = nilaiPengenalanLokal({
    entry: detail,
    ev: detail.visual_events[0],
    merekDisebut: 'Riliza',
  });
  assert.equal(nilaiDemo.lolos, true, 'demo memang lolos lemah');
  assert.ok(tierPengenalanLokal(nilaiDetail) > tierPengenalanLokal(nilaiDemo));
  const pool = saringPoolUtamaPengenalanLokal(
    [
      { role: 'demo', nilaiPengenalan: nilaiDemo },
      { role: 'detail', nilaiPengenalan: nilaiDetail },
    ],
    [{ role: 'demo', nilaiPengenalan: nilaiDemo }],
    'demo'
  );
  assert.deepEqual(pool.map((c) => c.role), ['detail']);
  // Tier sama: jarak pasangan tetap menang.
  const poolSama = saringPoolUtamaPengenalanLokal(
    [
      { role: 'demo', nilaiPengenalan: nilaiDemo },
      { role: 'detail', nilaiPengenalan: nilaiDemo },
    ],
    [{ role: 'demo', nilaiPengenalan: nilaiDemo }],
    'demo'
  );
  assert.deepEqual(poolSama.map((c) => c.role), ['demo']);
});

test('G11 SRT: pasangan demo lolos lemah vs detail full -> utama detail full', () => {
  const srtText = [
    '1', '00:00:00,000 --> 00:00:03,000',
    'Stop dulu, celana longgar bikin nggak pede.', '',
    '2', '00:00:03,000 --> 00:00:06,000',
    'Kenalin celana Riliza, ini kemasannya.', '',
    '3', '00:00:06,000 --> 00:00:09,000',
    'Jahitannya rapi dan bahannya adem.', '',
    '4', '00:00:09,000 --> 00:00:12,000',
    'Klik keranjang kuning sekarang.', '',
  ].join('\n');
  const { rencana } = buildLocalRencanaForVideo({
    campaign: campaign(),
    video: video(),
    voEntry: null,
    voDuration: 12,
    scriptText: blueprint.segments.map((s: any) => s.spoken_dialogue).join(' '),
    srtText,
    blueprint,
    sourceEntries: [entryDemoLemah(), entryDetailFull()],
    bgmFiles: [],
  });
  const utama = utamaDari(rencana);
  assert.ok(utama, 'slot utama ada');
  assert.equal(utama.video_file, 'detail.mp4');
  assert.equal(utama.rangkaian_lengkap, true);
  assert.equal(utama.pengenalan_tingkat, 'penuh');
  assert.equal((utama as any).reveal_sumber_role, 'detail');
  assert.equal(
    (rencana.ringkasan as any).planner_local_version,
    LOCAL_PLANNER_VERSION
  );
});

test('G11 fallback tanpa SRT: demo lolos lemah vs detail full -> utama detail full', () => {
  const { rencana } = buildLocalRencanaForVideo({
    campaign: campaign(),
    video: video(),
    voEntry: null,
    voDuration: 12,
    scriptText: blueprint.segments.map((s: any) => s.spoken_dialogue).join(' '),
    srtText: '',
    blueprint,
    sourceEntries: [entryDemoLemah(), entryDetailFull()],
    bgmFiles: [],
  });
  const utama = utamaDari(rencana);
  assert.ok(utama, 'slot utama ada di fallback');
  assert.equal(utama.video_file, 'detail.mp4');
  assert.equal(utama.rangkaian_lengkap, true);
  assert.equal(utama.pengenalan_tingkat, 'penuh');
});

test('G11 pass akhir: lolos lemah di-upgrade ke full detail', () => {
  const slots: any[] = [
    {
      indeks: 0, mulai: 0, akhir: 2, durasi: 2,
      teks_asli: 'Stop dulu', video_id: 1, video_file: 'demo.mp4',
      video_path: 'm_demo', sumber_mulai: 0, sumber_durasi: 2,
      segmen_indeks: 0, segmen_nama: 'HOOK', segmen_subtype: 'hook',
      sub_indeks: 0, kategori_media: 'demo', terkunci: false,
    },
    {
      indeks: 1, mulai: 2, akhir: 5, durasi: 3,
      teks_asli: 'Kenalin celana Riliza',
      arahan_visual: 'Unboxing kemasan utuh merek Riliza',
      video_id: 1, video_file: 'demo.mp4', video_path: 'm_demo',
      sumber_mulai: 3.6, sumber_durasi: 3,
      segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL + CURIOSITY',
      segmen_subtype: 'reveal_curiosity', sub_indeks: 0,
      affiliate_pillar: 'solusi_produk', anchor_type: 'SOLUSI_PRODUK',
      kategori_media: 'demo', terkunci: false,
      footage_kurang: true,
      missing_reason: 'Shot pengenalan produk belum memenuhi syarat',
    },
    {
      indeks: 2, mulai: 5, akhir: 7, durasi: 2,
      teks_asli: 'Jahitannya rapi', video_id: 2, video_file: 'detail.mp4',
      video_path: 'm_detail', sumber_mulai: 4.8, sumber_durasi: 2,
      segmen_indeks: 2, segmen_nama: 'DETAIL', segmen_subtype: 'detail',
      sub_indeks: 0, kategori_media: 'detail', terkunci: false,
    },
  ];
  terapkanPengenalanProdukLokal({
    slots: slots as any,
    sourceEntries: [entryDemoLemah(), entryDetailFull()],
    videoSumber: [
      { id: 1, file: 'demo.mp4', path: 'm_demo', durasi: 12, role: 'demo' },
      { id: 2, file: 'detail.mp4', path: 'm_detail', durasi: 12, role: 'detail' },
    ],
    namaProduk: 'Celana Riliza',
  });
  assert.equal(slots[1].video_id, 2, 'upgrade ke detail full');
  assert.equal(slots[1].rangkaian_lengkap, true);
  assert.equal(slots[1].pengenalan_tingkat, 'penuh');
  assert.equal(slots[1].reveal_sumber_role, 'detail');
  assert.equal(slots[1].footage_kurang, undefined, 'flag lama dibersihkan');
});

test('G11 meta inheritance: hero/OCR entry tidak menciptakan merek_ditunjukkan untuk event dipakai', () => {
  const e = entry({
    is_packaging_hero: true,
    brand_visibility_score: 0.95,
    visible_text_ocr: ['RILIZA'],
    merek_terbaca: 'Riliza',
    visual_summary: 'Unboxing kemasan utuh merek Riliza terbaca',
    keadaan_produk: 'merek_ditunjukkan',
  });
  const eventDipakai = ev({
    event_label: 'Produk mau dipakai model di depan kamera',
    keadaan_produk: undefined,
  });
  const meta = metaKeadaanLokal(e, eventDipakai);
  assert.equal(meta.keadaan_produk, 'dipakai_model');
  assert.equal(meta.is_packaging_hero, undefined);
  assert.deepEqual(meta.visible_text_ocr, []);
  assert.equal(meta.brand_visibility_score, undefined);
  const nilai = nilaiPengenalanLokal({
    entry: e,
    ev: eventDipakai,
    merekDisebut: 'Riliza',
  });
  assert.equal(nilai.keadaan, 'dipakai_model');
  assert.equal(nilai.lolos, false);
  // Tanpa event, metadata klip tetap dipakai (perilaku lama).
  assert.equal(metaKeadaanLokal(e, null).is_packaging_hero, true);
});

test('G11 field vision tersimpan + entry perlu vision bila field tertinggal', () => {
  const field = petakanFieldKeadaanVisionLokal({
    keadaan_produk: 'terbungkus',
    keadaan_produk_keyakinan: 1.4,
    merek_terbaca: ' Riliza ',
    warna_dominan_produk: 'navy',
    varian_label: 'ukuran L',
  });
  assert.deepEqual(field, {
    keadaan_produk: 'terbungkus',
    keadaan_produk_keyakinan: 1,
    merek_terbaca: 'Riliza',
    warna_dominan_produk: 'navy',
    varian_label: 'ukuran L',
  });
  assert.deepEqual(
    petakanFieldKeadaanVisionLokal({ keadaan_produk: 'ngawur', merek_terbaca: '' }),
    {}
  );
  const dasar = {
    ai_vision_done: true,
    visual_events: [{}],
    vision_schema_version: 8,
    media_key: 'm_x',
  };
  assert.equal(entryPerluVisionLokal(dasar, 8), true, 'field lokal belum ada');
  assert.equal(
    entryPerluVisionLokal(
      { ...dasar, vision_local_version: LOCAL_VISION_FIELD_VERSION },
      8
    ),
    false
  );
  assert.equal(
    entryPerluVisionLokal(
      { ...dasar, vision_local_version: LOCAL_VISION_FIELD_VERSION },
      9
    ),
    true,
    'versi bersama naik tetap perlu vision'
  );
});

test('G11 rencana lama tanpa versi dibangun ulang, stempel baru tidak', () => {
  assert.equal(rencanaLokalPerluDibangunUlang({ ringkasan: {} }, 8), true);
  assert.equal(rencanaLokalPerluDibangunUlang(null, 8), true);
  assert.equal(
    rencanaLokalPerluDibangunUlang(
      { ringkasan: { planner_local_version: LOCAL_PLANNER_VERSION } },
      8
    ),
    true,
    'vision lokal belum terstempel'
  );
  assert.equal(
    rencanaLokalPerluDibangunUlang(
      { ringkasan: { ...stempelVersiRencanaLokal(8) } },
      8
    ),
    false
  );
  assert.equal(
    rencanaLokalPerluDibangunUlang(
      { ringkasan: { ...stempelVersiRencanaLokal(7) } },
      8
    ),
    true,
    'vision bersama tertinggal'
  );
});

test('G11 Director QA: tidak menurunkan utama full ke demo dipakai', () => {
  const detail = entryDetailFull();
  const demo = entryDemoLemah();
  const nilaiFull = nilaiPengenalanLokal({
    entry: detail,
    ev: detail.visual_events[0],
    merekDisebut: 'Riliza',
  });
  const nilaiDipakai = nilaiPengenalanLokal({
    entry: demo,
    ev: demo.visual_events[2],
    merekDisebut: 'Riliza',
  });
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'pengenalan_utama',
      nilaiSebelum: nilaiFull,
      nilaiKandidat: nilaiDipakai,
      utamaTerpenuhi: true,
    }),
    false
  );
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'pengenalan_utama',
      nilaiSebelum: nilaiDipakai,
      nilaiKandidat: nilaiFull,
      utamaTerpenuhi: false,
    }),
    true,
    'upgrade utama boleh'
  );
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'bukan_pengenalan',
      nilaiSebelum: nilaiDipakai,
      nilaiKandidat: nilaiFull,
      utamaTerpenuhi: false,
    }),
    false,
    'slot lain tidak mengambil full sebelum utama penuh'
  );
});

test('G11 kandidat alternatif utama: full detail di puncak, bukan demo lemah', () => {
  const rencana: any = {
    proyek: 'uji',
    produk: { nama_produk: 'Celana Riliza' },
    video_sumber: [
      { id: 1, file: 'demo.mp4', path: 'm_demo', durasi: 12, role: 'demo' },
      { id: 2, file: 'detail.mp4', path: 'm_detail', durasi: 12, role: 'detail' },
    ],
    slot: [
      {
        indeks: 0, durasi: 3, teks_asli: 'Kenalin celana Riliza',
        arahan_visual: 'Unboxing kemasan utuh merek Riliza',
        segmen_nama: 'PRODUCT REVEAL + CURIOSITY',
        segmen_subtype: 'reveal_curiosity', segmen_indeks: 1, sub_indeks: 0,
        pengenalan_peran: 'pengenalan_utama',
        affiliate_pillar: 'solusi_produk', anchor_type: 'SOLUSI_PRODUK',
        video_id: 1, video_file: 'demo.mp4', sumber_mulai: 3.6,
        sumber_durasi: 3, kategori_media: 'demo',
      },
      {
        indeks: 1, durasi: 2, teks_asli: 'Jahitannya rapi',
        segmen_nama: 'DETAIL', segmen_subtype: 'detail',
        segmen_indeks: 2, sub_indeks: 0,
        pengenalan_peran: 'bukan_pengenalan',
        video_id: 2, video_file: 'detail.mp4', sumber_mulai: 4.8,
        sumber_durasi: 2, kategori_media: 'detail',
      },
    ],
    ringkasan: {},
  };
  const ranked = generateLocalKandidatRanked(rencana, 0, [
    entryDemoLemah(),
    entryDetailFull(),
  ]);
  assert.ok(ranked.alternatif.length > 0);
  assert.equal(ranked.alternatif[0].video_file, 'detail.mp4');
  assert.equal((ranked.alternatif[0] as any).rangkaian_lengkap, true);
  assert.ok(
    ranked.alternatif.every(
      (k: any) => k.pengenalan_tier === (ranked.alternatif[0] as any).pengenalan_tier
    ),
    'alternatif utama hanya tier terbaik'
  );
});

test('G11 diagnostik UI: satu baris keadaan/sumber/merek/alasan fallback', () => {
  const diag = revealDiagnostikSatuBaris(
    [
      {
        pengenalan_peran: 'pengenalan_utama',
        keadaan_produk: 'dipakai_model',
        kategori_media: 'demo',
        reveal_sumber_role: 'demo',
        status_merek: 'tidak_terbaca',
        merek_disebut: 'Riliza',
        pengenalan_tingkat: 'fallback_qc',
        reveal_qc_flag: 'reveal_awal_belum_terpenuhi',
        rangkaian_lengkap: false,
      },
    ] as any,
    [{ id: 1, role: 'demo' }]
  );
  assert.ok(diag);
  assert.equal(diag!.peringatan, true);
  assert.match(diag!.teks, /Sudah dipakai model/);
  assert.match(diag!.teks, /dari footage demo/);
  assert.match(diag!.teks, /Merek tidak terbaca/);
  assert.match(diag!.teks, /belum unboxing kemasan utuh/);

  const penuh = revealDiagnostikSatuBaris([
    {
      pengenalan_peran: 'pengenalan_utama',
      keadaan_produk: 'baru_dibuka',
      reveal_sumber_role: 'detail',
      status_merek: 'cocok',
      merek_disebut: 'Riliza',
      pengenalan_tingkat: 'penuh',
      rangkaian_lengkap: true,
    },
  ] as any);
  assert.equal(penuh!.peringatan, false);
  assert.match(penuh!.teks, /dari footage detail/);
  assert.match(penuh!.teks, /unboxing kemasan utuh lengkap/);
});
