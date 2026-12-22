/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gelombang 12 lokal: reveal VO solusi Riliza wajib shot kemasan
 * plastik bening utuh RILIZA besar + hangtag + tangan (detail)
 * menang atas demo nametag/dikeluarkan/mau dipakai, 1 maupun 2
 * footage; tanpa blueprint teks reveal kuat tidak diveto; rencana
 * lama/hash berubah dibangun ulang; Director tidak menurunkan tier.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bolehPenyesuaianDirekturLokal,
  buildLocalRencanaForVideo,
  generateLocalKandidatRanked,
  inferRoleFromIndex,
  nilaiPengenalanLokal,
  saringPoolUtamaPengenalanLokal,
  tandaiPeranSlotLokal,
  teksRevealKuatLokal,
  terapkanPengenalanProdukLokal,
  tierPengenalanLokal,
} from './clipcutLocalPlanner';
import {
  entryPerluVisionLokal,
  hashInputRencanaLokal,
  LOCAL_PLANNER_VERSION,
  LOCAL_VISION_FIELD_VERSION,
  petakanFieldKeadaanVisionLokal,
  petakanFieldVisionSmartLokal,
  rencanaLokalPerluDibangunUlang,
  stempelVersiRencanaLokal,
} from '../services/clipcutLocalDb';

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
    vision_local_version: LOCAL_VISION_FIELD_VERSION,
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

/** Detail sealed: celana navy plastik bening RILIZA besar + hangtag + tangan. */
function entryDetailSealed(): any {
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
        apex_start_frac: 0.1,
        apex_end_frac: 0.25,
        event_label:
          'Tangan memegang kemasan plastik bening utuh celana navy tulisan RILIZA besar hangtag',
        shot_type: 'close-up',
        keadaan_produk: 'terbungkus',
        unboxing_stage: 'sealed_package',
        is_unboxing_reveal: true,
        is_product_in_use: false,
        is_packaging_hero: true,
        brand_visibility_score: 0.97,
        visible_text_ocr: ['RILIZA'],
        merek_terbaca: 'Riliza',
        human_presence: 'hands_or_fingers_only',
        visible_parts: ['kemasan plastik', 'hangtag', 'tangan'],
        warna_dominan_produk: 'navy',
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
      ev({
        start_frac: 0.7,
        end_frac: 0.95,
        event_label: 'Model memakai celana hasil terbaik',
        keadaan_produk: 'dipakai_model',
        is_product_in_use: true,
      }),
    ],
  });
}

/** Demo nametag: merek terbaca, tetapi produk sudah keluar/mau dipakai. */
function entryDemoNametag(): any {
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
        event_label: 'Nametag Riliza ditunjukkan jarak dekat',
        keadaan_produk: 'merek_ditunjukkan',
        is_packaging_hero: true,
        brand_visibility_score: 0.95,
        visible_text_ocr: ['RILIZA'],
        merek_terbaca: 'Riliza',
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
    title: 'Uji G12',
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
      spoken_dialogue: 'Akhirnya nemu solusi dari Riliza.',
      visual_direction: 'Kemasan plastik utuh merek Riliza terbaca',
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

test('G12 tier halus: sealed bermerek 3 > nametag bermerek 2 > dikeluarkan 1 > dipakai 0', () => {
  const detail = entryDetailSealed();
  const demo = entryDemoNametag();
  const nilaiSealed = nilaiPengenalanLokal({
    entry: detail,
    ev: detail.visual_events[0],
    merekDisebut: 'Riliza',
  });
  const nilaiNametag = nilaiPengenalanLokal({
    entry: demo,
    ev: demo.visual_events[1],
    merekDisebut: 'Riliza',
  });
  assert.equal(nilaiSealed.keadaan, 'terbungkus');
  assert.equal(tierPengenalanLokal(nilaiSealed), 3);
  assert.equal(tierPengenalanLokal(nilaiNametag), 2);

  const nilaiDari = (keadaan: string, extra: any = {}) =>
    nilaiPengenalanLokal({
      entry: entry({
        visual_events: [
          ev({ keadaan_produk: keadaan, keadaan_produk_keyakinan: 0.92, ...extra }),
        ],
      }),
      ev: ev({ keadaan_produk: keadaan, keadaan_produk_keyakinan: 0.92, ...extra }),
      merekDisebut: 'Riliza',
    });
  assert.equal(tierPengenalanLokal(nilaiDari('baru_dibuka')), 1, 'baru dibuka tanpa merek');
  assert.equal(
    tierPengenalanLokal(nilaiDari('baru_dibuka', { visible_text_ocr: ['RILIZA'] })),
    2,
    'baru dibuka bermerek'
  );
  assert.equal(tierPengenalanLokal(nilaiDari('terbungkus')), 2, 'sealed tanpa merek');
  assert.equal(tierPengenalanLokal(nilaiDari('dikeluarkan')), 1);
  assert.equal(
    tierPengenalanLokal(nilaiDari('dipakai_model', { is_product_in_use: true })),
    0
  );
  assert.equal(
    tierPengenalanLokal(
      nilaiDari('baru_dibuka', {
        unboxing_stage: 'full_unboxing_sequence',
        visible_text_ocr: ['RILIZA'],
      })
    ),
    3,
    'full bermerek'
  );

  // Saring pool: detail sealed tidak dibuang demi role demo.
  const pool = saringPoolUtamaPengenalanLokal(
    [
      { role: 'demo', nilaiPengenalan: nilaiNametag },
      { role: 'detail', nilaiPengenalan: nilaiSealed },
    ],
    [{ role: 'demo', nilaiPengenalan: nilaiNametag }],
    'demo'
  );
  assert.deepEqual(pool.map((c) => c.role), ['detail']);

  // Tier sama (sealed tanpa merek 2 vs nametag bermerek 2): sealed menang.
  const nilaiSealedTanpa = nilaiDari('terbungkus');
  const poolSama = saringPoolUtamaPengenalanLokal(
    [
      { role: 'demo', nilaiPengenalan: nilaiNametag },
      { role: 'detail', nilaiPengenalan: nilaiSealedTanpa },
    ],
    [{ role: 'demo', nilaiPengenalan: nilaiNametag }],
    'demo'
  );
  assert.deepEqual(poolSama.map((c) => c.role), ['detail']);
});

test('G12 dua footage: sealed detail menang atas nametag demo di reveal', () => {
  const srtText = [
    '1', '00:00:00,000 --> 00:00:03,000',
    'Stop dulu, celana longgar bikin nggak pede.', '',
    '2', '00:00:03,000 --> 00:00:06,000',
    'Akhirnya nemu solusi dari Riliza.', '',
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
    sourceEntries: [entryDemoNametag(), entryDetailSealed()],
    bgmFiles: [],
  });
  const utama = utamaDari(rencana);
  assert.ok(utama, 'slot utama ada');
  assert.equal(utama.video_file, 'detail.mp4');
  assert.equal(utama.keadaan_produk, 'terbungkus');
  assert.equal(utama.pengenalan_tier, 3);
  assert.equal(utama.pengenalan_tingkat, 'penuh');
  assert.equal(utama.reveal_sumber_role, 'detail');
  assert.equal(
    (rencana.ringkasan as any).planner_local_version,
    LOCAL_PLANNER_VERSION
  );
  assert.ok((rencana.ringkasan as any).planner_input_hash, 'hash input terstempel');
});

test('G12 satu footage: sealed menang atas nametag dalam file yang sama', () => {
  const satu = entryDetailSealed();
  satu.visual_events.push(
    ev({
      start_frac: 0.32,
      end_frac: 0.39,
      event_label: 'Nametag Riliza ditunjukkan jarak dekat',
      keadaan_produk: 'merek_ditunjukkan',
      visible_text_ocr: ['RILIZA'],
      brand_visibility_score: 0.95,
    })
  );
  const { rencana } = buildLocalRencanaForVideo({
    campaign: campaign(),
    video: video({
      demo_files: [],
      demo_entry_ids: [],
      has_demo: false,
      footage_durasi_total: 12,
    }),
    voEntry: null,
    voDuration: 12,
    scriptText: blueprint.segments.map((s: any) => s.spoken_dialogue).join(' '),
    srtText: '',
    blueprint,
    sourceEntries: [satu],
    bgmFiles: [],
  });
  const utama = utamaDari(rencana);
  assert.ok(utama, 'slot utama ada');
  assert.equal(utama.video_file, 'detail.mp4');
  assert.equal(utama.keadaan_produk, 'terbungkus');
  assert.equal(utama.pengenalan_tier, 3);
  assert.ok(utama.sumber_mulai < 3.6, 'jendela sealed di awal event');
});

test('G12 tanpa blueprint: VO Riliza indeks 2 jadi utama sealed detail', () => {
  assert.equal(teksRevealKuatLokal('Akhirnya nemu solusi dari Riliza.', 2, 5), true);
  assert.equal(
    teksRevealKuatLokal('Untungnya ada produk ini dari Riliza.', 2, 5),
    true
  );
  assert.equal(
    inferRoleFromIndex(2, 5, '', 'Akhirnya nemu solusi dari Riliza.'),
    'solusi'
  );
  // Pillar demo hasil inferensi tidak memveto teks reveal kuat.
  const slots: any[] = [
    { teks_asli: 'Stop dulu celana longgar.', affiliate_pillar: 'masalah', peran_alur: 'hook' },
    { teks_asli: 'Dipakai sebentar saja sudah gerah.', affiliate_pillar: 'masalah', peran_alur: 'masalah' },
    {
      teks_asli: 'Akhirnya nemu solusi dari Riliza.',
      affiliate_pillar: 'demo',
      peran_alur: 'demo',
      sub_indeks: 2,
    },
    { teks_asli: 'Jahitannya rapi.', affiliate_pillar: 'penjelasan_produk', peran_alur: 'bukti' },
    { teks_asli: 'Klik keranjang sekarang.', affiliate_pillar: 'penutup', peran_alur: 'cta' },
  ];
  assert.equal(tandaiPeranSlotLokal(slots)[2], 'pengenalan_utama');
  assert.equal(slots[2].sub_indeks, 0, 'sub_indeks per segmen, bukan global');

  const srtText = [
    '1', '00:00:00,000 --> 00:00:03,000',
    'Stop dulu, celana longgar bikin nggak pede.', '',
    '2', '00:00:03,000 --> 00:00:06,000',
    'Dipakai sebentar saja sudah gerah dan kusut.', '',
    '3', '00:00:06,000 --> 00:00:09,000',
    'Akhirnya nemu solusi dari Riliza.', '',
    '4', '00:00:09,000 --> 00:00:12,000',
    'Jahitannya rapi dan bahannya adem.', '',
    '5', '00:00:12,000 --> 00:00:15,000',
    'Klik keranjang kuning sekarang.', '',
  ].join('\n');
  const { rencana } = buildLocalRencanaForVideo({
    campaign: campaign(),
    video: video({ vo_durasi: 15 }),
    voEntry: null,
    voDuration: 15,
    scriptText:
      'Stop dulu, celana longgar bikin nggak pede. Dipakai sebentar saja sudah gerah dan kusut. Akhirnya nemu solusi dari Riliza. Jahitannya rapi dan bahannya adem. Klik keranjang kuning sekarang.',
    srtText,
    blueprint: undefined,
    sourceEntries: [entryDemoNametag(), entryDetailSealed()],
    bgmFiles: [],
  });
  const utama = utamaDari(rencana);
  assert.ok(utama, 'slot utama ada tanpa blueprint');
  assert.match(String(utama.teks_asli || ''), /Riliza/);
  assert.equal(utama.video_file, 'detail.mp4');
  assert.equal(utama.keadaan_produk, 'terbungkus');
  assert.equal(utama.pengenalan_tier, 3);
});

test('G12 pass akhir: nametag demo di-upgrade ke sealed detail', () => {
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
      teks_asli: 'Akhirnya nemu solusi dari Riliza.',
      arahan_visual: 'Kemasan plastik utuh merek Riliza',
      video_id: 1, video_file: 'demo.mp4', video_path: 'm_demo',
      sumber_mulai: 3.6, sumber_durasi: 3,
      segmen_indeks: 1, segmen_nama: 'PRODUCT REVEAL + CURIOSITY',
      segmen_subtype: 'reveal_curiosity', sub_indeks: 0,
      affiliate_pillar: 'solusi_produk', anchor_type: 'SOLUSI_PRODUK',
      kategori_media: 'demo', terkunci: false,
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
    sourceEntries: [entryDemoNametag(), entryDetailSealed()],
    videoSumber: [
      { id: 1, file: 'demo.mp4', path: 'm_demo', durasi: 12, role: 'demo' },
      { id: 2, file: 'detail.mp4', path: 'm_detail', durasi: 12, role: 'detail' },
    ],
    namaProduk: 'Celana Riliza',
  });
  assert.equal(slots[1].video_id, 2, 'upgrade ke sealed detail');
  assert.equal(slots[1].keadaan_produk, 'terbungkus');
  assert.equal(slots[1].pengenalan_tier, 3);
  assert.equal(slots[1].pengenalan_tingkat, 'penuh');
});

test('G12 cache: versi lama dan hash input berubah wajib rebuild', () => {
  assert.equal(LOCAL_PLANNER_VERSION, 14); // Gelombang 14 saklar mesin
  assert.ok(LOCAL_VISION_FIELD_VERSION >= 3);
  const hashA = hashInputRencanaLokal({
    footage: [{ id: 'e_detail', sha256: 'a', bucket: 'detail', vision_local_version: 2 }],
    scriptText: 'Akhirnya nemu solusi dari Riliza.',
    srtText: 'srt-a',
    namaProduk: 'Celana Riliza',
    versiVisionBersama: 8,
  });
  const hashB = hashInputRencanaLokal({
    footage: [{ id: 'e_detail', sha256: 'a', bucket: 'detail', vision_local_version: 2 }],
    scriptText: 'Untungnya ada produk ini dari Riliza.',
    srtText: 'srt-a',
    namaProduk: 'Celana Riliza',
    versiVisionBersama: 8,
  });
  assert.notEqual(hashA, hashB, 'skrip berubah -> hash berubah');
  assert.equal(
    rencanaLokalPerluDibangunUlang(
      { ringkasan: { planner_local_version: 11, vision_local_version: 1 } },
      8,
      hashA
    ),
    true,
    'rencana G11 dibangun ulang'
  );
  assert.equal(
    rencanaLokalPerluDibangunUlang(
      { ringkasan: { ...stempelVersiRencanaLokal(8, hashA) } },
      8,
      hashA
    ),
    false
  );
  assert.equal(
    rencanaLokalPerluDibangunUlang(
      { ringkasan: { ...stempelVersiRencanaLokal(8, hashA) } },
      8,
      hashB
    ),
    true,
    'versi sama tetapi input berubah -> rebuild'
  );
  assert.equal(
    entryPerluVisionLokal(
      {
        ai_vision_done: true,
        visual_events: [{}],
        vision_schema_version: 8,
        vision_local_version: 1,
        media_key: 'm_x',
      },
      8
    ),
    true,
    'field vision lokal lama perlu vision ulang'
  );
});

test('G12 Director: sealed tidak diturunkan ke nametag, tier 3 tidak dicuri slot lain', () => {
  const detail = entryDetailSealed();
  const demo = entryDemoNametag();
  const nilaiSealed = nilaiPengenalanLokal({
    entry: detail,
    ev: detail.visual_events[0],
    merekDisebut: 'Riliza',
  });
  const nilaiNametag = nilaiPengenalanLokal({
    entry: demo,
    ev: demo.visual_events[1],
    merekDisebut: 'Riliza',
  });
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'pengenalan_utama',
      nilaiSebelum: nilaiSealed,
      nilaiKandidat: nilaiNametag,
      utamaTerpenuhi: true,
    }),
    false
  );
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'pengenalan_utama',
      nilaiSebelum: nilaiNametag,
      nilaiKandidat: nilaiSealed,
      utamaTerpenuhi: false,
    }),
    true
  );
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'bukan_pengenalan',
      nilaiSebelum: nilaiNametag,
      nilaiKandidat: nilaiSealed,
      utamaTerpenuhi: false,
    }),
    false,
    'slot lain tidak mengambil sealed sebelum utama terpenuhi'
  );
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'bukan_pengenalan',
      nilaiSebelum: nilaiNametag,
      nilaiKandidat: nilaiSealed,
      utamaTerpenuhi: true,
    }),
    true
  );
});

test('G12 smart parser + label Inggris + hero false eksplisit', () => {
  const field = petakanFieldVisionSmartLokal(
    {
      is_packaging_hero: false,
      brand_visibility_score: 0.97,
      unboxing_stage: 'sealed',
      is_unboxing_reveal: true,
      is_product_in_use: false,
      human_presence: 'hands_or_fingers_only',
      visible_parts: ['Kemasan Plastik', 'Hangtag', 'Tangan'],
    },
    0.97
  );
  assert.equal(field.is_packaging_hero, false, 'hero false tidak ditimpa skor merek');
  assert.equal(field.unboxing_stage, 'sealed_package');
  assert.equal(field.is_unboxing_reveal, true);
  assert.equal(field.is_product_in_use, false);
  assert.equal(field.human_presence, 'hands_or_fingers_only');
  assert.deepEqual(field.visible_parts, ['kemasan plastik', 'hangtag', 'tangan']);

  assert.equal(
    petakanFieldKeadaanVisionLokal({ keadaan_produk: 'sealed_package' })
      .keadaan_produk,
    'terbungkus'
  );
  assert.equal(
    petakanFieldKeadaanVisionLokal({ product_state: 'brand shown' })
      .keadaan_produk,
    'merek_ditunjukkan'
  );
  assert.equal(
    petakanFieldKeadaanVisionLokal({ keadaan_produk: 'in_use' }).keadaan_produk,
    'dipakai_model'
  );
});

test('G12 alternatif utama: sealed detail di puncak tier 3', () => {
  const rencana: any = {
    proyek: 'uji',
    produk: { nama_produk: 'Celana Riliza' },
    video_sumber: [
      { id: 1, file: 'demo.mp4', path: 'm_demo', durasi: 12, role: 'demo' },
      { id: 2, file: 'detail.mp4', path: 'm_detail', durasi: 12, role: 'detail' },
    ],
    slot: [
      {
        indeks: 0, durasi: 3,
        teks_asli: 'Akhirnya nemu solusi dari Riliza.',
        arahan_visual: 'Kemasan plastik utuh merek Riliza',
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
    entryDemoNametag(),
    entryDetailSealed(),
  ]);
  assert.ok(ranked.alternatif.length > 0);
  assert.equal(ranked.alternatif[0].video_file, 'detail.mp4');
  assert.equal((ranked.alternatif[0] as any).pengenalan_tier, 3);
  assert.equal((ranked.alternatif[0] as any).keadaan_produk, 'terbungkus');
});
