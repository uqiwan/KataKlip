/**
 * Gelombang 14 lokal: saklar mesin perencana lama vs baru.
 * Adapter inventaris lokal (visual_events proyek 01: demo hitam
 * dipakai/jongkok, detail navy kemasan RILIZA/kucek/jahitan/
 * pengait/warna, meja kosong terlarang) ke prototipe yang sama
 * dengan server; default lama; ganti saklar = hash beda = susun
 * ulang; mode pasangan dan satu footage.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocalRencanaForVideo,
  labelBuktiUnitLokal,
  metaKeadaanLokal,
} from './clipcutLocalPlanner';
import { bangunSlotMesinBaruLokal } from './clipcutPerencanaBaruLokal';
import {
  hashInputRencanaLokal,
  LOCAL_PLANNER_VERSION,
  LOCAL_VISION_FIELD_VERSION,
  rencanaLokalPerluDibangunUlang,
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

function ev(dur: number, mulai: number, selesai: number, overrides: any = {}): any {
  return {
    start_frac: mulai / dur,
    end_frac: selesai / dur,
    apex_start_frac: (mulai + (selesai - mulai) * 0.55) / dur,
    apex_end_frac: (mulai + (selesai - mulai) * 0.8) / dur,
    event_label: 'Adegan produk',
    shot_type: 'medium',
    polarity: 'process',
    motion_score: 0.5,
    sharpness_score: 0.9,
    quality_score: 0.85,
    has_product_visible: true,
    has_meaningful_activity: true,
    usable: true,
    ...overrides,
  };
}

function entryDemo(): any {
  const d = 87.73;
  return entry({
    id: 'e_demo',
    filename: 'demo-hitam.mp4',
    media_key: 'm_demo',
    bucket: 'demo',
    media_role: 'demo',
    durasi: d,
    visual_events: [
      ev(d, 18, 24, {
        event_label: 'Model membentangkan pinggang celana hitam lebar',
        shot_type: 'wide',
        is_scroll_stopper: true,
        scroll_stop_score: 0.95,
        human_presence: 'full_body',
        visible_actions: ['membentangkan celana'],
        label_bukti_visual: ['dipegang_model', 'pinggang_melar'],
      }),
      ev(d, 26, 30, {
        event_label: 'Model membentangkan celana hitam lagi',
        shot_type: 'wide',
        scroll_stop_score: 0.8,
        human_presence: 'full_body',
        visible_actions: ['membentangkan celana'],
        label_bukti_visual: ['dipegang_model'],
      }),
      ev(d, 60, 67, {
        event_label: 'Model memakai celana hitam menarik paha',
        shot_type: 'wide',
        keadaan_produk: 'dipakai_model',
        is_product_in_use: true,
        human_presence: 'full_body',
        label_bukti_visual: ['model_memakai_celana'],
      }),
      ev(d, 70, 74, {
        event_label: 'Model memakai celana hitam utuh kaki penuh terlihat',
        shot_type: 'wide',
        keadaan_produk: 'dipakai_model',
        is_product_in_use: true,
        human_presence: 'full_body',
        visible_parts: ['kaki', 'celana'],
        label_bukti_visual: ['model_kaki_jenjang', 'model_memakai_celana'],
      }),
      ev(d, 74, 78, {
        event_label: 'Model jongkok memakai celana hitam lalu berdiri',
        shot_type: 'wide',
        keadaan_produk: 'dipakai_model',
        is_product_in_use: true,
        human_presence: 'full_body',
        visible_actions: ['jongkok'],
        label_bukti_visual: ['jongkok_dipakai', 'model_memakai_celana'],
      }),
      ev(d, 78, 83, {
        event_label: 'Model memakai celana hitam tampak samping belakang',
        shot_type: 'wide',
        keadaan_produk: 'dipakai_model',
        is_product_in_use: true,
        human_presence: 'full_body',
        label_bukti_visual: ['model_memakai_celana'],
      }),
      ev(d, 84, 87.73, {
        event_label: 'Ruangan kosong model meninggalkan frame',
        usable: false,
        has_product_visible: false,
        has_meaningful_activity: false,
        empty_moment_type: 'tail_empty',
        activity_phase: 'exit_winddown',
        unusable_reason: 'ekor kosong',
      }),
    ],
  });
}

function entryDetail(): any {
  const d = 199.83;
  const close = { shot_type: 'close-up', human_presence: 'hands_or_fingers_only' };
  return entry({
    id: 'e_detail',
    filename: 'detail-navy.mp4',
    media_key: 'm_detail',
    bucket: 'detail',
    media_role: 'detail',
    durasi: d,
    visual_events: [
      // Induk unboxing menimpa anak kemasan: dedup harus membuang induk.
      ev(d, 0, 12, {
        ...close,
        event_label: 'Unboxing celana navy dari kemasan sampai terlipat',
        unboxing_stage: 'full_unboxing_sequence',
        label_bukti_visual: ['kemasan_ditunjukkan'],
      }),
      ev(d, 0, 2, {
        ...close,
        event_label:
          'Tangan meletakkan celana navy masih dalam kemasan plastik bening utuh tulisan RILIZA terbaca',
        keadaan_produk: 'terbungkus',
        unboxing_stage: 'sealed_package',
        is_unboxing_reveal: true,
        is_packaging_hero: true,
        brand_visibility_score: 0.97,
        visible_text_ocr: ['RILIZA'],
        merek_terbaca: 'Riliza',
        label_bukti_visual: ['kemasan_utuh_bermerek', 'merek_terbaca'],
      }),
      ev(d, 2, 4, {
        ...close,
        event_label: 'Tangan membuka kemasan plastik celana navy',
        keadaan_produk: 'baru_dibuka',
        unboxing_stage: 'opening_process',
        label_bukti_visual: ['unboxing_dibuka'],
      }),
      ev(d, 4, 12, {
        ...close,
        event_label: 'Celana navy terlipat hangtag ditunjukkan',
        keadaan_produk: 'dikeluarkan',
        unboxing_stage: 'product_reveal',
        label_bukti_visual: ['kemasan_ditunjukkan', 'nametag_ditunjukkan'],
      }),
      ev(d, 12, 22, {
        ...close,
        event_label: 'Tangan membentangkan dan mengelus celana navy utuh',
        visible_actions: ['membentangkan celana', 'mengelus kain'],
        label_bukti_visual: ['produk_dibentangkan'],
      }),
      ev(d, 22, 28, {
        ...close,
        event_label: 'Close-up jahitan keliman celana navy rapi',
        keadaan_produk: 'detail_bahan',
        visible_parts: ['jahitan'],
        label_bukti_visual: ['detail_jahitan'],
      }),
      ev(d, 28, 40, {
        ...close,
        event_label: 'Tangan mengucek bahan celana navy uji kusut',
        keadaan_produk: 'detail_bahan',
        visible_actions: ['mengucek kain'],
        label_bukti_visual: ['detail_bahan', 'anti_kusut'],
      }),
      ev(d, 40, 48, {
        ...close,
        event_label: 'Celana navy dibentangkan utuh di meja',
        visible_actions: ['membentangkan celana'],
        label_bukti_visual: ['produk_dibentangkan'],
      }),
      ev(d, 48, 62, {
        ...close,
        event_label: 'Detail pinggang kantong jahitan celana navy',
        keadaan_produk: 'detail_bahan',
        visible_parts: ['pinggang', 'kantong', 'jahitan'],
        label_bukti_visual: ['detail_jahitan', 'ban_pinggang'],
      }),
      ev(d, 98, 118, {
        ...close,
        event_label: 'Furing pengait pinggang resleting celana navy jarak dekat',
        keadaan_produk: 'detail_bahan',
        visible_parts: ['pengait', 'resleting', 'jahitan'],
        label_bukti_visual: ['detail_jahitan', 'resleting_ditunjukkan'],
      }),
      ev(d, 118, 134, {
        ...close,
        event_label: 'Tangan mengibas celana navy menunjukkan jatuhnya bahan',
        visible_actions: ['mengibas celana'],
        label_bukti_visual: ['detail_bahan'],
      }),
      ev(d, 134, 142, {
        ...close,
        event_label: 'Meja putih kosong tanpa produk',
        usable: false,
        has_product_visible: false,
        has_meaningful_activity: false,
        empty_moment_type: 'empty_table',
        unusable_reason: 'meja kosong',
      }),
      ev(d, 154, 168, {
        ...close,
        event_label: 'Tangan mengucek bahan celana navy besar-besaran',
        keadaan_produk: 'detail_bahan',
        visible_actions: ['mengucek kain'],
        label_bukti_visual: ['detail_bahan', 'anti_kusut'],
      }),
      ev(d, 190, 196, {
        event_label: 'Pilihan warna celana hitam abu navy ditata',
        shot_type: 'medium',
        has_color_variants: true,
        label_bukti_visual: ['pilihan_warna'],
      }),
      ev(d, 196, 199.83, {
        event_label: 'Meja kosong akhir video',
        usable: false,
        has_product_visible: false,
        has_meaningful_activity: false,
        empty_moment_type: 'tail_empty',
        unusable_reason: 'ekor kosong',
      }),
    ],
  });
}

const KLAUSA: Array<[number, number, string, string]> = [
  [0, 5.18, 'Sering kesulitan cari celana formal ukuran jumbo yang nggak bikin gerah atau terasa sesak pas dipakai duduk?', 'HOOK'],
  [6.14, 8.3, 'Aku baru nemu solusi dari Riliza.', 'PRODUCT REVEAL + CURIOSITY'],
  [8.63, 13.51, 'Ini celana formal khusus ukuran jumbo, mulai dari size 39 sampai 50.', 'PRODUCT REVEAL + CURIOSITY'],
  [14.13, 15.3, 'Penasaran nggak kenapa ini beda?', 'PRODUCT REVEAL + CURIOSITY'],
  [16.03, 18.88, 'Bahannya pakai semi wool yang tebal dan nggak gampang kusut.', 'DETAIL'],
  [19.4, 22.75, 'Pas dipakai jongkok atau aktif bergerak, tetap nyaman dan nggak terasa kaku.', 'DEMO'],
  [23.39, 26.45, 'Jahitannya juga rapi banget, terutama di bagian pengait pinggangnya.', 'DETAIL'],
  [27.19, 31.25, 'Hasilnya? Tampilan jadi jauh lebih profesional dan rapi seharian.', 'DEMO'],
  [31.88, 36.47, 'Potongan slimfit-nya beneran bikin kesan kaki lebih jenjang dan proporsional untuk postur tubuh besar.', 'DEMO'],
  [37.12, 42.36, 'Buat yang mau tampil rapi tanpa drama, langsung cek variasi ukuran dan warna di keranjang kiri bawah sekarang.', 'CTA'],
];

function slotTemplat(): any[] {
  return KLAUSA.map(([mulai, akhir, teks, segmen], i) => {
    const kataTeks = teks.split(/\s+/);
    const d = (akhir - mulai) / kataTeks.length;
    return {
      indeks: i,
      mulai,
      akhir,
      durasi: akhir - mulai,
      teks_asli: teks,
      teks_terjemahan: teks,
      padat: false,
      kata: kataTeks.map((kata, j) => ({
        kata,
        mulai: mulai + j * d,
        akhir: mulai + (j + 1) * d,
      })),
      video_id: 1,
      video_file: 'demo-hitam.mp4',
      video_path: 'm_demo',
      sumber_mulai: 0,
      sumber_durasi: akhir - mulai,
      faktor_slowmo: 1,
      arah_zoom: 'in',
      kekuatan_zoom: 0.1,
      jenis_bidikan: 'medium',
      isi_utama: null,
      peran_alur: segmen.toLowerCase(),
      segmen_nama: segmen,
      arahan_visual: null,
      alasan: 'templat',
      label_bukti: [],
      terkunci: false,
    };
  });
}

function adaptasiPasangan(variasi?: any) {
  return bangunSlotMesinBaruLokal({
    variasi: variasi ?? null,
    slotTemplat: slotTemplat(),
    sourceEntries: [entryDemo(), entryDetail()],
    videoSumber: [
      { id: 1, file: 'demo-hitam.mp4', path: 'm_demo', durasi: 87.73, role: 'demo' },
      { id: 2, file: 'detail-navy.mp4', path: 'm_detail', durasi: 199.83, role: 'detail' },
    ],
    durAudio: 42.36,
    merek: 'Riliza',
    kategori: 'celana formal jumbo',
    labelBuktiUnit: labelBuktiUnitLokal,
    metaKeadaan: metaKeadaanLokal as any,
  });
}

test('G14 lokal pasangan proyek 01: momen kunci, kosong terlarang, anti-ulang', () => {
  const { slots, hasil, inventaris } = adaptasiPasangan();
  // Induk unboxing v2e0 dibuang dedup, anak kemasan v2e1 dipertahankan.
  assert.ok(!inventaris.some((a) => a.id === 'v2e0'));
  assert.ok(inventaris.some((a) => a.id === 'v2e1'));

  const reveal = slots.filter((s: any) => s.perencana_baru?.peran === 'reveal_merek');
  assert.equal(reveal.length, 1);
  assert.equal(reveal[0].unit, 'v2e1');
  assert.equal(reveal[0].kata_kunci_status, 'terbukti');
  // G20: satu unboxing berkesinambungan panjang dari kemasan
  // berisi melewati membuka sampai produk tampak.
  assert.ok(reveal[0].sumber_mulai >= 0 && reveal[0].sumber_mulai <= 0.41);
  assert.ok(reveal[0].sumber_mulai + reveal[0].sumber_durasi > 9);

  const hook = slots.filter((s: any) => s.perencana_baru?.peran === 'hook');
  assert.ok(hook.length >= 1 && hook.every((s: any) => s.video_id === 1));

  const cari = (pola: RegExp) =>
    slots.find((s: any) => pola.test(String(s.teks_asli || '')));
  // Tempo napas G15: kalimat bahan satu potongan utuh dari adegan
  // kucek yang membuktikan bahan + anti kusut sekaligus.
  assert.ok(
    ['v2e6', 'v2e12'].includes(String(cari(/Bahannya/)?.unit)),
    'bahan satu potongan dari kucek'
  );
  assert.equal(cari(/Bahannya/), cari(/wool yang tebal/));
  assert.equal(cari(/jongkok/)?.unit, 'v1e4');
  assert.equal(cari(/pengait/)?.unit, 'v2e9');
  // G20 tempo kalimat: jahitan+pengait satu visual furing/pengait
  // sepanjang kalimatnya.
  assert.equal(cari(/Jahitannya/)?.unit, 'v2e9');
  // Tempo napas G15: slimfit + kaki jenjang satu kalimat satu
  // potongan demo dipakai; status kaki jenjang per kata kunci
  // terbukti (status utama slot mengikuti slimfit pendukung).
  assert.ok(
    ['v1e2', 'v1e3', 'v1e5'].includes(String(cari(/jenjang/)?.unit)),
    'kaki jenjang dari demo dipakai'
  );
  assert.equal(
    (cari(/jenjang/)?.perencana_baru?.kata_kunci as any[])?.find(
      (k: any) => k.id === 'model_kaki_jenjang'
    )?.status,
    'terbukti'
  );
  assert.equal(cari(/dan warna di keranjang/)?.unit, 'v2e13');

  for (const s of slots as any[]) {
    assert.ok(!['v1e6', 'v2e11', 'v2e14'].includes(String(s.unit)), `kosong ${s.unit}`);
    assert.equal(s.jendela_terkunci, true);
    assert.equal(s.mesin_perencana, 'baru');
  }
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a: any = slots[i];
      const b: any = slots[j];
      if (a.video_id !== b.video_id) continue;
      const overlap =
        Math.min(a.sumber_mulai + a.sumber_durasi, b.sumber_mulai + b.sumber_durasi) -
        Math.max(a.sumber_mulai, b.sumber_mulai);
      assert.ok(overlap <= 0.12, `overlap slot ${i}/${j}: ${overlap}`);
    }
  }
  assert.deepEqual(hasil.pelanggaran, []);
});

test('G14 lokal satu footage detail: sumber tunggal, reveal tetap', () => {
  const { slots, inventaris, hasil } = bangunSlotMesinBaruLokal({
    slotTemplat: slotTemplat(),
    sourceEntries: [entryDetail()],
    videoSumber: [
      { id: 1, file: 'detail-navy.mp4', path: 'm_detail', durasi: 199.83, role: 'detail' },
    ],
    durAudio: 42.36,
    merek: 'Riliza',
    kategori: 'celana formal jumbo',
    labelBuktiUnit: labelBuktiUnitLokal,
    metaKeadaan: metaKeadaanLokal as any,
  });
  assert.ok(inventaris.every((a) => a.sumber === 'tunggal'));
  const reveal = slots.find((s: any) => s.perencana_baru?.peran === 'reveal_merek') as any;
  assert.equal(reveal?.unit, 'v1e1');
  assert.ok(slots.every((s: any) => !['v1e11', 'v1e14'].includes(String(s.unit))));
  assert.deepEqual(hasil.pelanggaran, []);
});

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

function video(): any {
  return {
    id: 'vid_1',
    campaign_id: 'camp_1',
    proyek_key: 'camp_1__vid_1',
    title: 'Uji G14',
    order: 1,
    vo_file: 'vo.mp3',
    vo_entry_id: 'vo_1',
    detail_files: ['detail-navy.mp4'],
    demo_files: ['demo-hitam.mp4'],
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
    vo_durasi: 42.36,
    footage_durasi_total: 287.56,
    peringatan: [],
    slot_count: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

function srtDariKlausa(): string {
  const fmt = (detik: number) => {
    const m = Math.floor(detik / 60);
    const d = Math.floor(detik % 60);
    const ms = Math.round((detik - Math.floor(detik)) * 1000);
    return `00:${String(m).padStart(2, '0')}:${String(d).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };
  return KLAUSA.map(
    ([mulai, akhir, teks], i) => `${i + 1}\n${fmt(mulai)} --> ${fmt(akhir)}\n${teks}\n`
  ).join('\n');
}

function blueprint(): any {
  return {
    version: 1,
    source_origin: 'gagaswara_affiliate',
    script_title: 'Celana Riliza',
    product_category: 'celana',
    segments: KLAUSA.map(([mulai, akhir, teks, segmen], i) => ({
      segment_index: i,
      segment_name: segmen,
      segment_subtype:
        segmen === 'HOOK'
          ? 'hook'
          : segmen === 'CTA'
            ? 'cta'
            : segmen === 'DETAIL'
              ? 'detail'
              : segmen === 'DEMO'
                ? 'demo'
                : 'reveal_curiosity',
      spoken_dialogue: teks,
      visual_direction: '',
    })),
    cue_segment_map: KLAUSA.map((_, i) => i),
  };
}

function bangun(mesinPerencana?: 'lama' | 'baru'): any {
  return buildLocalRencanaForVideo({
    campaign: campaign(),
    video: video(),
    voEntry: null,
    voDuration: 42.36,
    scriptText: KLAUSA.map((k) => k[2]).join(' '),
    srtText: srtDariKlausa(),
    blueprint: blueprint(),
    sourceEntries: [entryDetail(), entryDemo()],
    bgmFiles: [],
    mesinPerencana,
  }).rencana;
}

test('G16 lokal tanpa saklar: tanpa pilihan dan permintaan lama sama-sama perencana baru', () => {
  const tanpaPilihan = bangun();
  for (const rencana of [tanpaPilihan, bangun('lama')]) {
    assert.equal(rencana.pengaturan.mesin_perencana, 'baru');
    assert.equal(rencana.ringkasan.mesin_perencana, 'baru');
    assert.ok(rencana.ringkasan.perencana_baru);
    assert.ok(rencana.slot.every((s: any) => s.jendela_terkunci === true));
  }
  const reveal = tanpaPilihan.slot.find((s: any) => s.perencana_baru?.peran === 'reveal_merek');
  assert.ok(reveal, 'slot reveal perencana baru ada');
  assert.equal(reveal.kata_kunci_status, 'terbukti');
  // G20: jendela reveal adalah unboxing berkesinambungan panjang
  // dari kemasan berisi sampai produk tampak.
  assert.ok(
    reveal.sumber_mulai <= 0.41 &&
      reveal.sumber_mulai + reveal.sumber_durasi > 9,
    `jendela unboxing ${reveal.sumber_mulai}+${reveal.sumber_durasi}`
  );
});

test('G20 lokal cache: versi 20, rencana G19 wajib susun ulang', () => {
  assert.equal(LOCAL_PLANNER_VERSION, 21);
  const dasar = {
    footage: [{ id: 'e_detail', sha256: 'a', bucket: 'detail' }],
    scriptText: 'Aku baru nemu solusi dari Riliza.',
    srtText: '',
    namaProduk: 'Celana Riliza',
    versiVisionBersama: 9,
  };
  const hashKini = hashInputRencanaLokal({ ...dasar, mesinPerencana: 'lama' });
  assert.match(hashKini, /^g21-/);
  assert.equal(hashKini, hashInputRencanaLokal(dasar));
  const rencanaMesinLama = {
    ringkasan: {
      planner_local_version: 14,
      vision_local_version: LOCAL_VISION_FIELD_VERSION,
      vision_schema_version: 9,
      planner_input_hash: 'g14-00000000-1',
      mesin_perencana: 'lama',
    },
  };
  assert.equal(rencanaLokalPerluDibangunUlang(rencanaMesinLama, 9, hashKini), true);
  const rencanaKini = {
    ringkasan: {
      planner_local_version: 21,
      vision_local_version: LOCAL_VISION_FIELD_VERSION,
      vision_schema_version: 9,
      planner_input_hash: hashKini,
      mesin_perencana: 'baru',
    },
  };
  assert.equal(rencanaLokalPerluDibangunUlang(rencanaKini, 9, hashKini), false);
});


test('G17 lokal: variasi berbenih masuk adapter, reveal tetap kemasan', () => {
  const v1 = adaptasiPasangan();
  const sebelumnya = v1.slots.map((s: any) => ({
    peran: s.perencana_baru?.peran,
    mulaiTimeline: s.mulai,
    adeganId: s.perencana_baru?.adegan_id,
    footageId: s.perencana_baru?.footage_id,
    jendelaMulai: s.sumber_mulai,
    jendelaSelesai: s.sumber_mulai + s.sumber_durasi,
  }));
  const v2 = adaptasiPasangan({ benih: 'lokal-2', indeks: 2, sebelumnya });
  assert.equal(v2.hasil.variasi.aktif, true);
  assert.ok((v2.hasil.variasi.persenJendelaBerbeda ?? 0) >= 50,
    JSON.stringify(v2.hasil.variasi));
  assert.equal(
    (v2.ringkasanMesinBaru as any).variasi.persenJendelaBerbeda,
    v2.hasil.variasi.persenJendelaBerbeda
  );
  const reveal = v2.slots.find(
    (s: any) => s.perencana_baru?.peran === 'reveal_merek'
  ) as any;
  assert.equal(reveal?.unit, 'v2e1');
  assert.equal(reveal?.perencana_baru?.variasi?.berbedaAdegan, false);
  assert.deepEqual(v2.hasil.pelanggaran, []);
  assert.equal(v2.hasil.ringkasan.kerasTerbukti, v1.hasil.ringkasan.kerasTerbukti);
});
