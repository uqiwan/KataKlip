/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gelombang 13 lokal: kata kunci voice over menentukan visual slot.
 * bahan -> detail bahan, jahitan -> detail jahitan, Riliza -> kemasan
 * utuh bermerek, kaki jenjang -> model kaki terlihat; keras hanya
 * pembukti (kedua sisi pasangan), lunak hanya bonus, multi keras
 * pecah sub-slot, jangkar detik kata estimasi lokal, flag jujur bila
 * pembukti absen, Director tidak menurunkan bukti keras.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bolehPenyesuaianDirekturLokal,
  buildLocalRencanaForVideo,
  generateLocalKandidatRanked,
  nilaiKataKunciKandidatLokal,
  rencanaPecahKataKunciLokal,
  statusKataKunciDariMetadataLokal,
} from './clipcutLocalPlanner';
import {
  hashInputRencanaLokal,
  LOCAL_PLANNER_VERSION,
  LOCAL_VISION_FIELD_VERSION,
  normalisasiLabelBuktiVisualLokal,
  petakanFieldKeadaanVisionLokal,
} from '../services/clipcutLocalDb';
import { CURRENT_EDITORIAL_VISION_VERSION } from '../../shared/clipcutEditorialBrain';
import {
  bannerPeringatanSatuBaris,
  buildStoryboardView,
} from '../components/clipcut/qcCoverageView';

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
    durasi: 24,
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
    end_frac: 0.2,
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

/** Detail: sealed RILIZA, detail bahan, detail jahitan, generik tajam. */
function entryDetail(): any {
  return entry({
    id: 'e_detail',
    filename: 'detail.mp4',
    media_key: 'm_detail',
    bucket: 'detail',
    media_role: 'detail',
    visual_events: [
      ev({
        start_frac: 0,
        end_frac: 0.18,
        apex_start_frac: 0.06,
        apex_end_frac: 0.15,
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
        label_bukti_visual: ['kemasan_utuh_bermerek', 'warna_navy'],
      }),
      ev({
        start_frac: 0.22,
        end_frac: 0.4,
        apex_start_frac: 0.28,
        apex_end_frac: 0.36,
        event_label: 'Tangan meraba tekstur kain celana jarak dekat',
        shot_type: 'close-up',
        keadaan_produk: 'detail_bahan',
        content_category: 'detail_produk',
        macro_detail_quality: 0.92,
        visible_actions: ['meraba kain'],
        label_bukti_visual: ['detail_bahan'],
      }),
      ev({
        start_frac: 0.44,
        end_frac: 0.62,
        apex_start_frac: 0.5,
        apex_end_frac: 0.58,
        event_label: 'Close-up stitching seam jahitan celana rapi',
        shot_type: 'close-up',
        keadaan_produk: 'detail_bahan',
        content_category: 'detail_produk',
        macro_detail_quality: 0.92,
        visible_parts: ['jahitan'],
        label_bukti_visual: ['detail_jahitan'],
      }),
      ev({
        start_frac: 0.66,
        end_frac: 0.84,
        event_label: 'Celana dilipat di meja studio terang',
        shot_type: 'close-up',
        macro_detail_quality: 0.95,
        sharpness_score: 0.99,
        motion_score: 0.7,
      }),
      ev({
        start_frac: 0.86,
        end_frac: 0.99,
        event_label: 'Pilihan warna celana ditata rapi',
        shot_type: 'medium',
        has_color_variants: true,
        label_bukti_visual: ['pilihan_warna'],
      }),
    ],
  });
}

/** Demo: hook masalah, model kaki jenjang full body, CTA terbaik. */
function entryDemo(): any {
  return entry({
    id: 'e_demo',
    filename: 'demo.mp4',
    media_key: 'm_demo',
    bucket: 'demo',
    media_role: 'demo',
    visual_events: [
      ev({
        start_frac: 0,
        end_frac: 0.18,
        event_label: 'Model kaget masalah celana longgar',
        is_scroll_stopper: true,
        scroll_stop_score: 0.9,
        keadaan_produk: 'dipakai_model',
        is_product_in_use: true,
      }),
      ev({
        start_frac: 0.24,
        end_frac: 0.46,
        apex_start_frac: 0.32,
        apex_end_frac: 0.42,
        event_label:
          'Model full body memakai celana kaki penuh terlihat berjalan',
        shot_type: 'wide',
        keadaan_produk: 'dipakai_model',
        is_product_in_use: true,
        human_presence: 'full_body',
        visible_parts: ['kaki', 'celana'],
        label_bukti_visual: ['model_kaki_jenjang', 'model_memakai_celana'],
      }),
      ev({
        start_frac: 0.52,
        end_frac: 0.72,
        event_label: 'Nametag Riliza ditunjukkan jarak dekat',
        keadaan_produk: 'merek_ditunjukkan',
        is_packaging_hero: true,
        brand_visibility_score: 0.95,
        visible_text_ocr: ['RILIZA'],
        merek_terbaca: 'Riliza',
      }),
      ev({
        start_frac: 0.76,
        end_frac: 0.98,
        event_label: 'Model memakai celana hasil terbaik tersenyum',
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
    title: 'Uji G13',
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
    vo_durasi: 18,
    footage_durasi_total: 48,
    peringatan: [],
    slot_count: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

const segmenDasar = [
  ['HOOK', 'hook', 'Stop dulu, celana longgar bikin nggak pede.', 'Model kaget masalah celana'],
  ['PRODUCT REVEAL + CURIOSITY', 'reveal_curiosity', 'Akhirnya nemu solusi dari Riliza.', 'Kemasan plastik utuh merek Riliza terbaca'],
  ['DETAIL', 'detail', 'Bahannya adem banget dipakai seharian.', 'Detail bahan jarak dekat'],
  ['DETAIL', 'detail', 'Jahitannya rapi banget nggak gampang lepas.', 'Detail jahitan jarak dekat'],
  ['DEMO', 'demo', 'Dipakai langsung kaki jenjang kelihatan.', 'Model memakai celana kaki terlihat'],
  ['CTA', 'cta', 'Klik keranjang kuning sekarang.', 'Model memakai hasil terbaik'],
] as const;

function blueprintDari(segmen: ReadonlyArray<readonly string[]>): any {
  return {
    version: 1,
    source_origin: 'gagaswara_affiliate',
    script_title: 'Celana Riliza',
    product_category: 'celana',
    segments: segmen.map(([name, subtype, dialogue, visual], i) => ({
      segment_index: i,
      segment_name: name,
      segment_subtype: subtype,
      spoken_dialogue: dialogue,
      visual_direction: visual,
    })),
    cue_segment_map: segmen.map((_, i) => i),
  };
}

function srtDari(teks: string[], perCue = 3): string {
  const fmt = (detik: number) => {
    const m = Math.floor(detik / 60);
    const d = detik % 60;
    return `00:${String(m).padStart(2, '0')}:${String(d).padStart(2, '0')},000`;
  };
  return teks
    .map(
      (t, i) =>
        `${i + 1}\n${fmt(i * perCue)} --> ${fmt((i + 1) * perCue)}\n${t}\n`
    )
    .join('\n');
}

function bangunDuaFootage(): any {
  const blueprint = blueprintDari(segmenDasar);
  const { rencana } = buildLocalRencanaForVideo({
    campaign: campaign(),
    video: video(),
    voEntry: null,
    voDuration: 18,
    scriptText: segmenDasar.map((s) => s[2]).join(' '),
    srtText: srtDari(segmenDasar.map((s) => s[2])),
    blueprint,
    sourceEntries: [entryDemo(), entryDetail()],
    bgmFiles: [],
  });
  return rencana;
}

function slotDengan(rencana: any, pola: RegExp): any {
  // Teks slot perencana baru teriris di jangkar kata kunci (kata
  // pertama bisa masuk slot sebelumnya); cocokkan juga id kata kunci.
  const idDariPola: Record<string, string> = {
    Bahannya: 'detail_bahan',
    Jahitannya: 'detail_jahitan',
    Riliza: 'kemasan_utuh_bermerek',
    'kaki jenjang': 'model_kaki_jenjang',
  };
  const id = idDariPola[pola.source.replace(/\\/g, '')];
  return (
    rencana.slot.find((s: any) => pola.test(String(s.teks_asli || ''))) ||
    (id ? rencana.slot.find((s: any) => s.kata_kunci_utama?.id === id) : undefined)
  );
}

test('G20 versi: planner 20, vision field 3, vision bersama 9, hash g19', () => {
  assert.equal(LOCAL_PLANNER_VERSION, 20);
  assert.equal(LOCAL_VISION_FIELD_VERSION, 3);
  assert.equal(CURRENT_EDITORIAL_VISION_VERSION, 9);
  const hash = hashInputRencanaLokal({
    footage: [{ id: 'e_detail', sha256: 'a', bucket: 'detail' }],
    scriptText: 'Bahannya adem.',
    srtText: '',
    namaProduk: 'Celana Riliza',
    versiVisionBersama: CURRENT_EDITORIAL_VISION_VERSION,
  });
  assert.match(hash, /^g20-/);
});

test('G13 label_bukti_visual: normalisasi + petakan vision, kosong dibuang', () => {
  assert.deepEqual(
    normalisasiLabelBuktiVisualLokal([
      'Detail Jahitan',
      'detail-jahitan',
      'kemasan_utuh_bermerek',
      'x',
      42,
    ]),
    ['detail_jahitan', 'kemasan_utuh_bermerek']
  );
  assert.equal(normalisasiLabelBuktiVisualLokal([]), undefined);
  const mapped = petakanFieldKeadaanVisionLokal({
    keadaan_produk: 'detail_bahan',
    label_bukti_visual: ['detail_bahan', 'Detail Bahan'],
  } as any);
  assert.deepEqual(mapped.label_bukti_visual, ['detail_bahan']);
});

test('G13 dua footage: bahan/jahitan/Riliza/kaki jenjang terbukti visualnya', () => {
  const rencana = bangunDuaFootage();

  const bahan = slotDengan(rencana, /Bahannya/);
  assert.ok(bahan, 'slot bahan ada');
  assert.equal(bahan.kata_kunci_utama?.kekuatan, 'keras');
  assert.equal(bahan.kata_kunci_status, 'terbukti', rencana.slot.map((x:any)=>`${x.teks_asli} => ${x.video_file}@${x.sumber_mulai} kk=${x.kata_kunci_utama?.id}/${x.kata_kunci_status} label=${(x.label_bukti_visual||[]).join(',')}`).join('\n'));
  assert.ok(
    (bahan.label_bukti_visual || []).includes('detail_bahan'),
    'label detail_bahan'
  );
  assert.equal(bahan.video_file, 'detail.mp4');
  assert.equal(bahan.kata_kunci_jangkar_estimasi, true, 'jangkar lokal estimasi');
  assert.ok(typeof bahan.kata_kunci_jangkar_detik === 'number');

  const jahitan = slotDengan(rencana, /Jahitannya/);
  assert.ok(jahitan, 'slot jahitan ada');
  assert.equal(jahitan.kata_kunci_status, 'terbukti');
  assert.ok((jahitan.label_bukti_visual || []).includes('detail_jahitan'));
  assert.equal(jahitan.video_file, 'detail.mp4');
  // Anti-ulang: bahan dan jahitan adegan berbeda.
  assert.notEqual(bahan.sumber_mulai, jahitan.sumber_mulai);

  const reveal = slotDengan(rencana, /Riliza/);
  assert.ok(reveal, 'slot reveal ada');
  assert.equal(reveal.kata_kunci_status, 'terbukti');
  assert.ok(
    (reveal.label_bukti_visual || []).includes('kemasan_utuh_bermerek'),
    'kemasan utuh bermerek'
  );
  assert.equal(reveal.keadaan_produk, 'terbungkus');
  assert.equal(reveal.video_file, 'detail.mp4');

  const kaki = slotDengan(rencana, /kaki jenjang/i);
  assert.ok(kaki, 'slot kaki jenjang ada');
  assert.equal(kaki.kata_kunci_status, 'terbukti');
  assert.ok(
    (kaki.label_bukti_visual || []).some((l: string) =>
      /model_kaki_jenjang|model_memakai_celana/.test(l)
    ),
    'model kaki terlihat'
  );
  assert.equal(kaki.video_file, 'demo.mp4');
});

test('G13 satu footage: kata kunci keras tetap terbukti dari file yang sama', () => {
  const satu = entryDetail();
  satu.visual_events.push(
    ev({
      start_frac: 0.845,
      end_frac: 0.855,
      event_label: 'Model kaget masalah celana longgar',
      is_scroll_stopper: true,
      scroll_stop_score: 0.9,
    })
  );
  // Kaki jenjang tidak ada di detail: pakai demo sebagai satu-satunya
  // file berisi sealed+bahan+jahitan+kaki.
  const satuDemo = entryDemo();
  satuDemo.visual_events.push(
    ev({
      start_frac: 0.47,
      end_frac: 0.51,
      event_label:
        'Tangan memegang kemasan plastik bening utuh tulisan RILIZA besar hangtag',
      shot_type: 'close-up',
      keadaan_produk: 'terbungkus',
      unboxing_stage: 'sealed_package',
      is_unboxing_reveal: true,
      is_packaging_hero: true,
      visible_text_ocr: ['RILIZA'],
      merek_terbaca: 'Riliza',
      label_bukti_visual: ['kemasan_utuh_bermerek'],
    }),
    ev({
      start_frac: 0.73,
      end_frac: 0.755,
      event_label: 'Tangan meraba tekstur kain celana jarak dekat',
      shot_type: 'close-up',
      keadaan_produk: 'detail_bahan',
      label_bukti_visual: ['detail_bahan'],
    })
  );
  const blueprint = blueprintDari(segmenDasar.slice(0, 3).concat([segmenDasar[4], segmenDasar[5]]));
  const teks = blueprint.segments.map((s: any) => s.spoken_dialogue);
  const { rencana } = buildLocalRencanaForVideo({
    campaign: campaign(),
    video: video({
      detail_files: [],
      detail_entry_ids: [],
      has_detail: false,
      vo_durasi: 15,
      footage_durasi_total: 24,
    }),
    voEntry: null,
    voDuration: 15,
    scriptText: teks.join(' '),
    srtText: srtDari(teks),
    blueprint,
    sourceEntries: [satuDemo],
    bgmFiles: [],
  });
  for (const pola of [/Riliza/, /Bahannya/, /kaki jenjang/i]) {
    const slot = slotDengan(rencana, pola);
    assert.ok(slot, `slot ${pola} ada`);
    assert.equal(
      slot.kata_kunci_status,
      'terbukti',
      `${pola}: ${JSON.stringify(slot.kata_kunci_utama)} ${slot.video_file}@${slot.sumber_mulai}`
    );
    assert.equal(slot.video_file, 'demo.mp4');
  }
});

test('G13 multi kata kunci keras pecah menjadi sub-slot berurutan', () => {
  const pecah = rencanaPecahKataKunciLokal({
    teks: 'Bahannya adem, jahitannya rapi banget.',
    mulai: 6,
    akhir: 9,
    kategori: 'celana',
    segmen: 'DETAIL',
  });
  assert.ok(pecah && pecah.length === 2, 'dua sub-slot');
  assert.match(pecah[0].teks, /Bahannya/);
  assert.match(pecah[1].teks, /jahitannya/i);
  assert.ok(pecah[0].akhir <= pecah[1].mulai + 0.001);

  const segmen = [
    segmenDasar[0],
    segmenDasar[1],
    ['DETAIL', 'detail', 'Bahannya adem, jahitannya rapi banget.', 'Detail bahan dan jahitan'] as const,
    segmenDasar[5],
  ];
  const blueprint = blueprintDari(segmen);
  const teks = segmen.map((s) => s[2]);
  const { rencana } = buildLocalRencanaForVideo({
    campaign: campaign(),
    video: video({ vo_durasi: 12 }),
    voEntry: null,
    voDuration: 12,
    scriptText: teks.join(' '),
    srtText: srtDari(teks),
    blueprint,
    sourceEntries: [entryDemo(), entryDetail()],
    bgmFiles: [],
  });
  const bahan = slotDengan(rencana, /Bahannya/);
  const jahitan = slotDengan(rencana, /jahitannya/i);
  assert.ok(bahan && jahitan && bahan !== jahitan, 'sub-slot terpisah');
  assert.equal(bahan.kata_kunci_status, 'terbukti');
  assert.equal(jahitan.kata_kunci_status, 'terbukti');
  assert.ok(bahan.mulai < jahitan.mulai, 'urutan bahan lalu jahitan');
});

test('G13 metadata lama deskripsi saja tetap jadi label bukti; label klip tidak diwariskan', () => {
  const lama = entry({
    visual_events: [
      ev({ event_label: 'close-up stitching seam' }),
    ],
  });
  const status = statusKataKunciDariMetadataLokal({
    teks: 'Jahitannya rapi banget.',
    segmen: 'DETAIL',
    kategori: 'celana',
    entry: lama,
    ev: lama.visual_events[0],
  });
  assert.equal(status.nilai.status, 'terbukti');

  const bahanLama = entry({
    visual_events: [ev({ event_label: 'hand touching fabric close-up' })],
  });
  assert.equal(
    statusKataKunciDariMetadataLokal({
      teks: 'Bahannya adem banget.',
      segmen: 'DETAIL',
      kategori: 'celana',
      entry: bahanLama,
      ev: bahanLama.visual_events[0],
    }).nilai.status,
    'terbukti'
  );

  // Label tingkat klip tidak boleh membuktikan event generik lain.
  const klipSaja = entry({
    label_bukti_visual: ['detail_jahitan'],
    visual_events: [ev({ event_label: 'Celana dilipat di meja studio' })],
  });
  assert.notEqual(
    statusKataKunciDariMetadataLokal({
      teks: 'Jahitannya rapi banget.',
      segmen: 'DETAIL',
      kategori: 'celana',
      entry: klipSaja,
      ev: klipSaja.visual_events[0],
    }).nilai.status,
    'terbukti'
  );
});

test('G13 flag jujur bila pembukti absen + banner satu baris tanpa ganda', () => {
  const detailTanpaBahan = entryDetail();
  detailTanpaBahan.visual_events = detailTanpaBahan.visual_events.filter(
    (e: any) => !(e.label_bukti_visual || []).includes('detail_bahan')
  );
  for (const e of detailTanpaBahan.visual_events) {
    // Keadaan detail_bahan generik tidak boleh membuktikan bahan.
    if (e.keadaan_produk === 'detail_bahan') e.keadaan_produk = 'lainnya';
    if (/meraba tekstur kain/.test(e.event_label)) {
      e.event_label = 'Celana dilipat di meja studio terang';
      delete e.label_bukti_visual;
      delete e.visible_actions;
    }
  }
  const blueprint = blueprintDari(segmenDasar);
  const { rencana } = buildLocalRencanaForVideo({
    campaign: campaign(),
    video: video(),
    voEntry: null,
    voDuration: 18,
    scriptText: segmenDasar.map((s) => s[2]).join(' '),
    srtText: srtDari(segmenDasar.map((s) => s[2])),
    blueprint,
    sourceEntries: [entryDemo(), detailTanpaBahan],
    bgmFiles: [],
  });
  const bahan = slotDengan(rencana, /Bahannya/);
  assert.ok(bahan);
  assert.notEqual(bahan.kata_kunci_status, 'terbukti');
  if (bahan.kata_kunci_status === 'belum_ada') {
    assert.match(String(bahan.kata_kunci_flag || ''), /belum_ada/);
    assert.equal(bahan.footage_kurang, true);
    assert.ok(bahan.kata_kunci_saran_shot, 'saran shot ada');
    assert.match(String(bahan.missing_reason || ''), /kata kunci/i);
  }
  const banner = bannerPeringatanSatuBaris(rencana.slot, rencana.video_sumber);
  assert.ok(banner, 'banner ada');
  if (bahan.kata_kunci_status === 'belum_ada') {
    assert.match(banner.teks, /Kata kunci belum ada visualnya/);
    assert.match(banner.teks, /Detail bahan/);
  }
  // Merek reveal tidak diulang sebagai kata kunci belum ada.
  assert.doesNotMatch(banner.teks, /Kata kunci belum ada visualnya:[^·]*Riliza/);
});

test('G13 lunak hanya bonus, tidak menghukum kandidat tanpa bukti lunak', () => {
  const status = statusKataKunciDariMetadataLokal({
    teks: 'Bahannya adem dan nyaman banget.',
    segmen: 'DETAIL',
    kategori: 'celana',
    entry: entryDetail(),
    ev: entryDetail().visual_events[3],
  });
  const lunak = status.kataKunci.filter((k) => k.kekuatan === 'lunak');
  if (lunak.length > 0) {
    const nilai = nilaiKataKunciKandidatLokal({
      kataKunci: lunak,
      utama: lunak[0],
      labelBukti: [],
      segmen: 'DETAIL',
    });
    assert.ok(nilai.delta >= 0, 'lunak tanpa bukti tidak minus');
  }
});

test('G13 guard Director tidak menurunkan bukti kata kunci keras', () => {
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'detail',
      kataKunciKekuatan: 'keras',
      kataKunciStatusSebelum: 'terbukti',
      kataKunciStatusKandidat: 'belum_ada',
    }),
    false
  );
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'detail',
      kataKunciKekuatan: 'keras',
      kataKunciStatusSebelum: 'terbukti',
      kataKunciStatusKandidat: 'pendukung',
    }),
    false
  );
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'detail',
      kataKunciKekuatan: 'keras',
      kataKunciStatusSebelum: 'terbukti',
      kataKunciStatusKandidat: 'terbukti',
    }),
    true
  );
  assert.equal(
    bolehPenyesuaianDirekturLokal({
      peran: 'detail',
      kataKunciKekuatan: 'lunak',
      kataKunciStatusSebelum: 'terbukti',
      kataKunciStatusKandidat: 'belum_ada',
    }),
    true,
    'lunak boleh turun'
  );
});

test('G13 storyboard + alternatif membawa status kata kunci', () => {
  const rencana = bangunDuaFootage();
  const storyboard = buildStoryboardView(
    rencana.ringkasan?.qc_coverage_pra_render,
    rencana.slot
  );
  const barisJahitan = storyboard.baris.find((r: any) =>
    /Jahitannya/.test(r.teks)
  );
  assert.ok(barisJahitan, 'baris jahitan ada');
  assert.ok(barisJahitan.kataKunci, 'kata kunci tampil di storyboard');
  assert.equal(barisJahitan.kataKunci.status, 'terbukti');
  assert.match(barisJahitan.kataKunci.labelSiap, /Kata kunci .*terbukti/);

  const idxJahitan = rencana.slot.findIndex((s: any) =>
    /Jahitannya/.test(String(s.teks_asli || ''))
  );
  const ranked = generateLocalKandidatRanked(rencana, idxJahitan, [
    entryDemo(),
    entryDetail(),
  ]);
  assert.ok(ranked.semua_kandidat.length > 0);
  assert.ok(
    ranked.semua_kandidat.every(
      (c: any) => 'kata_kunci_status' in c && Array.isArray(c.label_bukti_visual)
    ),
    'kandidat membawa status + label bukti'
  );
  const bebasTerbukti = ranked.alternatif.filter(
    (c: any) => !c.bentrok_adegan && c.kata_kunci_status === 'terbukti'
  );
  if (ranked.alternatif.length > 0) {
    assert.ok(
      bebasTerbukti.length > 0 ||
        ranked.alternatif.every((c: any) => c.kata_kunci_status !== 'belum_ada'),
      'alternatif curated mengutamakan pembukti'
    );
  }
});
