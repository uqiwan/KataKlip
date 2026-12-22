import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buatKonfigurasiDefault } from "./config.ts";
import { perbaikiRencanaOtomatisQC, VERSI_RENDER_CACHE_FINAL } from "./edl.ts";
import {
  buatUnitAwalTerbungkusDariEvent,
  carveNonOverlappingWindowsForLongClips,
  eventPunyaBuktiTerbungkus,
  metaKeadaanDariUnit,
  pilihKlipGlobalOptimal,
} from "./pipeline.ts";
import {
  VERSI_LOGIKA_PEMILIHAN,
  geserJendelaMenurunkanRevealUtama,
  keputusanRenderOnly,
  penggantiMenurunkanKontrakUtama,
  pilihAlternatifSplitAntiFreezeUtama,
  tierRevealUtamaServer,
} from "./project.ts";
import {
  PROMPT_KEADAAN_PRODUK,
  VERSI_CACHE_VISION,
  visionCacheLengkap,
} from "./services/gemini_client.ts";
import {
  perbaruiMetadataIntroLedgerDariFolderVideo,
  sumberAllocatorDariEntryLedger,
} from "./studio_manager.ts";
import type { VisualUnitAnalysis } from "./types.ts";

function unit(
  partial: Partial<VisualUnitAnalysis> & { unit: number; video: number }
): VisualUnitAnalysis {
  return {
    a: 0,
    b: 4,
    durasi: 4,
    gerak: 0.55,
    gerak_awal: 0.55,
    kontras_ketajaman: 0.85,
    kecemerlangan: 0.65,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "medium",
    has_product_visible: true,
    has_meaningful_activity: true,
    vision_score: 88,
    visual_tags: ["celana", "kulot"],
    ...partial,
  } as VisualUnitAnalysis;
}

// Event panjang khas arufi: kemasan plastik bening RILIZA besar +
// hangtag dipegang tangan di awal, lalu membuka/detail (apex di fase
// membuka). Inilah momen yang hilang di Gelombang 11.
const eventKemasanPanjang: any = {
  usable: true,
  event_label: "tangan memegang kemasan plastik bening lalu membuka celana",
  pre_roll_start: 0.18,
  apex_start: 2.6,
  apex_end: 7.4,
  apex_peak_t: 4.2,
  kemasan_utuh_mulai: 0.5,
  kemasan_utuh_akhir: 2.4,
  keadaan_produk: "baru_dibuka",
  keadaan_produk_keyakinan: 0.92,
  merek_terbaca: "RILIZA",
  visible_text_ocr: ["RILIZA"],
  brand_visibility_score: 0.94,
  is_packaging_hero: true,
  is_unboxing_reveal: true,
  is_product_in_use: false,
  unboxing_stage: "opening_process",
  content_category: "kemasan",
  scene_class: "PRODUK_SOLUSI",
  visible_objects: ["kemasan_plastik_bening", "hangtag", "tangan", "celana_terlipat"],
  visible_parts: ["teks_merek_besar_pada_plastik", "hangtag"],
  visible_actions: ["memegang_kemasan_utuh", "mau_membuka_kemasan"],
  visual_tags: ["kemasan", "unboxing"],
  fit_roles: ["pengenalan_produk"],
  human_presence: "hands_or_fingers_only",
  shot_type: "close-up",
  kategori_produk: "pakaian celana",
};

test("G12 metaKeadaanDariUnit meneruskan semua bukti + kategori + false eksplisit", () => {
  const meta = metaKeadaanDariUnit(
    unit({
      unit: 0, video: 1, keadaan_produk: "terbungkus",
      is_product_in_use: false, is_packaging_hero: true,
      is_unboxing_reveal: true, unboxing_stage: "sealed_package",
      content_category: "kemasan", scene_class: "PRODUK_SOLUSI",
      merek_terbaca: "RILIZA", visible_text_ocr: ["RILIZA"],
      visible_objects: ["kemasan_plastik_bening", "hangtag", "tangan"],
      visible_parts: ["teks_merek_besar_pada_plastik"],
      visible_actions: ["memegang_kemasan_utuh"],
      visual_tags: ["kemasan"], fit_roles: ["pengenalan_produk"],
      jendela_awal_terbungkus: true, awal_terbungkus: 0.5,
    } as any),
    "pakaian celana"
  );
  assert.equal(meta.is_product_in_use, false, "false eksplisit tidak hilang");
  assert.deepEqual(meta.visible_objects, ["kemasan_plastik_bening", "hangtag", "tangan"]);
  assert.deepEqual(meta.visual_tags, ["kemasan"]);
  assert.deepEqual(meta.fit_roles, ["pengenalan_produk"]);
  assert.equal(meta.scene_class, "PRODUK_SOLUSI");
  assert.equal(meta.kategori_produk, "pakaian celana");
  assert.equal(meta.merek_terbaca, "RILIZA");
  assert.equal(meta.jendela_awal_terbungkus, true);
});

test("G12 unitisasi: event panjang membuka melahirkan jendela awal terbungkus tier 3", () => {
  const dasar = unit({
    unit: 0, video: 1, a: 0, b: 8, durasi: 8,
    keadaan_produk: "baru_dibuka", is_product_in_use: true,
    event_label: "membuka kemasan lalu detail celana",
  } as any);
  const awal = buatUnitAwalTerbungkusDariEvent(dasar, eventKemasanPanjang);
  assert.ok(awal, "unit awal terbungkus lahir");
  assert.equal(awal!.a, 0.5, "mulai di kemasan_utuh_mulai vision");
  assert.ok(awal!.b <= 2.75 + 1e-6, "berhenti sebelum ekor membuka/detail");
  assert.equal(awal!.keadaan_produk, "terbungkus");
  assert.equal(awal!.is_product_in_use, false, "false eksplisit menang warisan dipakai");
  assert.equal(awal!.jendela_awal_terbungkus, true);
  assert.equal(
    tierRevealUtamaServer({
      pengenalan_lolos: true,
      keadaan_produk: awal!.keadaan_produk,
      merek_status: "cocok",
      merek_disebut: "Riliza",
      merek_terbaca: awal!.merek_terbaca,
      visible_text_ocr: awal!.visible_text_ocr,
      unboxing_stage: awal!.unboxing_stage,
      is_product_in_use: awal!.is_product_in_use,
      jendela_awal_terbungkus: awal!.jendela_awal_terbungkus,
    }),
    3,
    "terbungkus bermerek = tier 3"
  );

  // Event detail jahitan ber-OCR merek saja BUKAN bukti kemasan.
  const eventDetail: any = {
    usable: true, event_label: "close-up jahitan rapi",
    pre_roll_start: 0, apex_start: 1, apex_end: 6, apex_peak_t: 3,
    keadaan_produk: "detail_bahan", merek_terbaca: "RILIZA",
    visible_text_ocr: ["RILIZA"], visible_parts: ["jahitan"],
  };
  assert.equal(eventPunyaBuktiTerbungkus(eventDetail), false);
  assert.equal(buatUnitAwalTerbungkusDariEvent(dasar, eventDetail), null);
});

test("G12 carve: jendela awal terbungkus lahir walau pool unit sudah cukup", () => {
  const units = [
    unit({ unit: 0, video: 1, a: 0, b: 8, durasi: 8, keadaan_produk: "baru_dibuka" } as any),
    unit({ unit: 1, video: 0, a: 0, b: 4 }),
    unit({ unit: 2, video: 0, a: 5, b: 9 }),
    unit({ unit: 3, video: 2, a: 0, b: 4 }),
    unit({ unit: 4, video: 2, a: 5, b: 9 }),
    unit({ unit: 5, video: 0, a: 10, b: 14 }),
  ];
  const carved = carveNonOverlappingWindowsForLongClips(
    units,
    2,
    [20, 20, 20],
    new Map(),
    new Map([[1, [eventKemasanPanjang]]])
  );
  const awal = carved.find((u) => u.jendela_awal_terbungkus);
  assert.ok(awal, "jendela awal terbungkus ada di hasil carve");
  assert.equal(awal!.keadaan_produk, "terbungkus");
  assert.equal(awal!.is_product_in_use, false);
  assert.ok(Math.abs(awal!.a - 0.5) < 0.01);
});

test("G12/G13 cache vision v11 menolak label salah detail/dipakai ber-bukti kemasan", () => {
  assert.match(VERSI_CACHE_VISION, /v11_label_bukti_kata_kunci/);
  // Label salah terkunci cache lama: detail_bahan padahal kemasan RILIZA.
  assert.equal(
    visionCacheLengkap([
      {
        keadaan_produk: "detail_bahan", merek_terbaca: "RILIZA", label_bukti_visual: [],
        visible_text_ocr: ["RILIZA"],
        visible_objects: ["kemasan_plastik_bening", "hangtag"],
        brand_visibility_score: 0.94,
      },
    ]),
    false,
    "detail_bahan + OCR merek + kemasan ditolak (analisis ulang)"
  );
  assert.equal(
    visionCacheLengkap([
      {
        keadaan_produk: "dipakai_model", visible_text_ocr: ["RILIZA"], label_bukti_visual: [],
        is_packaging_hero: true, unboxing_stage: "sealed_package",
      },
    ]),
    false,
    "dipakai_model + packaging hero/stage unboxing ditolak"
  );
  // Nametag merek pada produk benar-benar dipakai tetap sah.
  assert.equal(
    visionCacheLengkap([
      {
        keadaan_produk: "dipakai_model", merek_terbaca: "RILIZA", label_bukti_visual: ["model_memakai_celana"],
        visible_text_ocr: ["RILIZA"], is_packaging_hero: false,
        visible_parts: ["label_merek"],
      },
    ]),
    true,
    "dipakai_model ber-OCR nametag saja sah"
  );
  assert.equal(
    visionCacheLengkap([
      { keadaan_produk: "terbungkus", merek_terbaca: "RILIZA", is_packaging_hero: true, label_bukti_visual: ["kemasan_utuh_bermerek"] },
    ]),
    true
  );
  // Prompt kemasan plastik bening pakaian eksplisit.
  assert.match(PROMPT_KEADAAN_PRODUK, /KEMASAN PLASTIK BENING PAKAIAN/);
  assert.match(PROMPT_KEADAAN_PRODUK, /TEKS MEREK BESAR/);
  assert.match(PROMPT_KEADAAN_PRODUK, /hangtag/);
  assert.match(PROMPT_KEADAAN_PRODUK, /BARU MAU DIBUKA/);
});

test("G12 tier reveal utama: terbungkus/full bermerek 3, nametag 2, dikeluarkan 1", () => {
  const utama = { pengenalan_peran: "pengenalan_utama", merek_disebut: "Riliza" };
  const terbungkusBermerek = {
    ...utama, pengenalan_lolos: true, keadaan_produk: "terbungkus",
    merek_status: "cocok", merek_terbaca: "RILIZA", is_product_in_use: false,
  };
  assert.equal(tierRevealUtamaServer(terbungkusBermerek), 3);
  assert.equal(
    tierRevealUtamaServer({ ...utama, pengenalan_lolos: true, rangkaian_lengkap: true, merek_status: "cocok" }),
    3,
    "full bermerek = 3"
  );
  assert.equal(
    tierRevealUtamaServer({ ...utama, pengenalan_lolos: true, keadaan_produk: "baru_dibuka", merek_status: "cocok", merek_terbaca: "RILIZA" }),
    2,
    "baru dibuka = 2"
  );
  assert.equal(
    tierRevealUtamaServer({ ...utama, pengenalan_lolos: true, keadaan_produk: "merek_ditunjukkan", merek_status: "cocok", merek_terbaca: "RILIZA" }),
    2,
    "nametag bermerek = 2 (bukan setara kemasan utuh)"
  );
  assert.equal(
    tierRevealUtamaServer({ ...utama, pengenalan_lolos: true, keadaan_produk: "terbungkus", merek_status: "tidak_terbaca" }),
    2,
    "terbungkus tanpa merek = 2"
  );
  assert.equal(
    tierRevealUtamaServer({ ...utama, pengenalan_lolos: true, rangkaian_lengkap: true, merek_status: "tidak_terbaca" }),
    2,
    "full tanpa merek = 2"
  );
  assert.equal(
    tierRevealUtamaServer({ ...utama, pengenalan_lolos: true, keadaan_produk: "dikeluarkan", merek_status: "tidak_terbaca" }),
    1
  );
  assert.equal(
    tierRevealUtamaServer({ ...utama, pengenalan_lolos: false, keadaan_produk: "dipakai_model", is_product_in_use: true }),
    0
  );
  assert.equal(
    tierRevealUtamaServer({ ...terbungkusBermerek, merek_status: "beda" }),
    0,
    "merek beda selalu 0"
  );
  // Alternatif lama tanpa pengenalan_lolos tetap dinilai dari bukti.
  assert.equal(
    tierRevealUtamaServer({
      pengenalan_peran: "pengenalan_utama", keadaan_produk: "terbungkus",
      merek_status: "cocok", merek_disebut: "Riliza", merek_terbaca: "RILIZA",
    }),
    3
  );

  const nametag = {
    ...utama, pengenalan_lolos: true, keadaan_produk: "merek_ditunjukkan",
    merek_status: "cocok", merek_terbaca: "RILIZA",
  };
  const dikeluarkan = {
    ...utama, pengenalan_lolos: true, keadaan_produk: "dikeluarkan",
    merek_status: "tidak_terbaca",
  };
  assert.equal(penggantiMenurunkanKontrakUtama(terbungkusBermerek, nametag), true, "3->2 ditolak");
  assert.equal(penggantiMenurunkanKontrakUtama(terbungkusBermerek, dikeluarkan), true, "3->1 ditolak");
  assert.equal(penggantiMenurunkanKontrakUtama(terbungkusBermerek, { ...terbungkusBermerek }), false, "3->3 boleh");
  assert.equal(penggantiMenurunkanKontrakUtama(nametag, terbungkusBermerek), false, "2->3 boleh");
  assert.equal(
    penggantiMenurunkanKontrakUtama(terbungkusBermerek, nametag, "bukan_pengenalan"),
    false,
    "slot non-utama tidak dibatasi"
  );
});

test("G12 guard geser + split anti-freeze utama tier-aware", () => {
  const kini = {
    pengenalan_peran: "pengenalan_utama", slot_pengenalan_produk: true,
    pengenalan_lolos: true, keadaan_produk: "terbungkus",
    merek_status: "cocok", merek_disebut: "Riliza", merek_terbaca: "RILIZA",
    sumber_mulai: 0.5,
  };
  assert.equal(geserJendelaMenurunkanRevealUtama(kini, 3.2), true, "geser ke ekor ditolak");
  assert.equal(geserJendelaMenurunkanRevealUtama(kini, 0.7), false, "geser halus boleh");
  assert.equal(
    geserJendelaMenurunkanRevealUtama({ ...kini, keadaan_produk: "merek_ditunjukkan" }, 3.2),
    false,
    "tier 2 tidak dibatasi guard geser"
  );

  const altLemah = {
    keadaan_produk: "merek_ditunjukkan", pengenalan_lolos: true,
    merek_status: "cocok", merek_disebut: "Riliza", merek_terbaca: "RILIZA",
    skor_bukti_klaim: 99,
  };
  const altTanpaMeta = { video_id: 2, sumber_mulai: 0, skor_bukti_klaim: 100 };
  const altSetara = {
    keadaan_produk: "terbungkus", pengenalan_lolos: true,
    merek_status: "cocok", merek_disebut: "Riliza", merek_terbaca: "RILIZA",
    skor_bukti_klaim: 80,
  };
  assert.equal(
    pilihAlternatifSplitAntiFreezeUtama(kini, [altLemah, altTanpaMeta]),
    null,
    "split tanpa alternatif tier setara = jangan split"
  );
  assert.equal(
    pilihAlternatifSplitAntiFreezeUtama(kini, [altLemah, altSetara]),
    altSetara
  );
});

test("G12 reroll tidak menghindari/menggeser jendela terbungkus bermerek terpilih", () => {
  const slots: any[] = [
    {
      mulai: 0, akhir: 2, segmen_indeks: 0, segmen_nama: "Hook",
      affiliate_pillar: "hook", fase_pacing: "opening",
      teks_asli: "Celana kulot ini adem banget dipakai seharian",
      arahan_visual: "Model memakai celana kulot bergerak nyaman",
      label_bukti: [],
    },
    {
      mulai: 2, akhir: 4.5, segmen_indeks: 1,
      segmen_nama: "Product Reveal + Curiosity",
      affiliate_pillar: "solusi_produk", fase_pacing: "body",
      teks_asli: "Akhirnya nemu solusi dari Riliza",
      arahan_visual: "Kemasan plastik bening utuh teks merek RILIZA besar hangtag dipegang tangan",
      label_bukti: ["brand_kemasan"],
    },
    {
      mulai: 4.5, akhir: 6.5, segmen_indeks: 2, segmen_nama: "Detail Produk",
      affiliate_pillar: "penjelasan_produk", fase_pacing: "body",
      teks_asli: "Jahitannya rapi dan bahannya adem",
      arahan_visual: "Close-up detail jahitan dan tekstur kain",
      label_bukti: ["jahitan"],
    },
    {
      mulai: 6.5, akhir: 8.5, segmen_indeks: 3, segmen_nama: "CTA",
      affiliate_pillar: "penutup", fase_pacing: "closing",
      teks_asli: "Klik keranjang kuning sekarang juga",
      arahan_visual: "Model memakai celana hasil terbaik tersenyum",
      label_bukti: [],
    },
  ];
  const units = [
    unit({
      unit: 0, video: 0, a: 0, b: 4, keadaan_produk: "dipakai_model",
      is_product_in_use: true, content_category: "demo_pemakaian",
      human_presence: "full_body", event_label: "model memakai kulot",
      visual_summary: "model memakai celana kulot bergerak",
    } as any),
    unit({
      unit: 1, video: 0, a: 5, b: 9, keadaan_produk: "merek_ditunjukkan",
      keadaan_produk_keyakinan: 0.9, merek_terbaca: "Riliza",
      visible_text_ocr: ["Riliza"], brand_visibility_score: 0.92,
      is_packaging_hero: false, content_category: "demo_pemakaian",
      human_presence: "half_body", event_label: "menunjukkan nametag Riliza",
      visual_summary: "model menunjukkan nametag merek Riliza",
      visible_parts: ["label_merek"],
    } as any),
    unit({
      unit: 2, video: 0, a: 10, b: 14, keadaan_produk: "dipakai_model",
      is_product_in_use: true, content_category: "hasil",
      human_presence: "full_body", event_label: "hasil terbaik dipakai model",
      visual_summary: "model tersenyum memakai celana kulot",
    } as any),
    // Detail: kemasan plastik bening utuh RILIZA besar + hangtag.
    unit({
      unit: 3, video: 1, a: 0.5, b: 3.4, durasi: 2.9, jenis_bidikan: "close-up",
      keadaan_produk: "terbungkus", keadaan_produk_keyakinan: 0.96,
      merek_terbaca: "RILIZA", visible_text_ocr: ["RILIZA"],
      brand_visibility_score: 0.95, is_packaging_hero: true,
      is_unboxing_reveal: true, is_product_in_use: false,
      unboxing_stage: "sealed_package", content_category: "kemasan",
      scene_class: "PRODUK_SOLUSI", affiliate_pillar: "solusi_produk",
      human_presence: "hands_or_fingers_only",
      event_label: "kemasan utuh awal: tangan memegang plastik bening RILIZA",
      visual_summary: "celana navy terlipat dalam plastik bening bertuliskan RILIZA hangtag",
      visible_objects: ["kemasan_plastik_bening", "hangtag", "tangan", "celana_terlipat"],
      visible_parts: ["teks_merek_besar_pada_plastik", "hangtag"],
      visible_actions: ["memegang_kemasan_utuh", "mau_membuka_kemasan"],
      visual_tags: ["kemasan", "unboxing"], fit_roles: ["pengenalan_produk"],
      jendela_awal_terbungkus: true, awal_terbungkus: 0.5,
      kemasan_utuh_mulai: 0.5, kemasan_utuh_akhir: 2.4,
      apex_start: 0.5, apex_end: 2.2, apex_peak_t: 1.1, pre_roll_start: 0.5,
    } as any),
    unit({
      unit: 4, video: 1, a: 6, b: 10, jenis_bidikan: "close-up",
      keadaan_produk: "detail_bahan", content_category: "detail_produk",
      human_presence: "hands_or_fingers_only", macro_detail_quality: 0.85,
      event_label: "detail jahitan rapi",
      visual_summary: "close-up jahitan dan tekstur kain",
      visible_parts: ["jahitan", "tekstur_kain"],
    } as any),
    unit({
      unit: 5, video: 1, a: 11, b: 15, jenis_bidikan: "close-up",
      keadaan_produk: "detail_bahan", content_category: "detail_produk",
      human_presence: "hands_or_fingers_only", macro_detail_quality: 0.7,
      event_label: "detail bahan adem",
      visual_summary: "close-up bahan celana kulot",
      visible_parts: ["tekstur_kain"],
    } as any),
  ];
  const cfg: any = buatKonfigurasiDefault();
  cfg.reroll_seed = "reroll-g12";
  cfg.prior_slot_signatures = [
    { slot_idx: 1, video_id: 1, sumber_mulai: 0.5 },
  ];
  const hasil = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: units,
    durasiVideo: [30, 30],
    cfg,
    videoRoles: ["demo", "detail"],
    videoFiles: ["demo.mp4", "detail.mp4"],
    productName: "Celana Kulot Riliza",
    productCategory: "pakaian celana",
    durAudio: 8.5,
  } as any);
  const revealIdx = hasil.pengenalanPeranPerSlot.indexOf("pengenalan_utama");
  assert.equal(revealIdx, 1, "VO solusi/nama merek = slot reveal utama");
  const terpilih: any = hasil.chosenPerSlot[revealIdx];
  assert.equal(terpilih.unit, 3, "reroll tetap memilih kemasan utuh bermerek detail");
  assert.equal(terpilih.pengenalan_tier, 3);
  assert.ok(
    Math.abs(terpilih.mulai - 0.5) <= 0.35,
    `awal jendela tetap di momen kemasan (mulai=${terpilih.mulai})`
  );
  assert.equal(terpilih.is_product_in_use, false);
});

test("G12 QC EDL anti-freeze tidak menggeser slot utama tier 3 ke ekor", () => {
  const rencana: any = {
    produk: { nama_produk: "Celana Kulot Riliza" },
    durasi_audio: 4,
    video_sumber: [
      { id: 1, file: "detail.mp4", path: "/tmp/detail.mp4", durasi: 10, role: "detail" },
      { id: 2, file: "demo.mp4", path: "/tmp/demo.mp4", durasi: 12, role: "demo" },
    ],
    slot: [
      {
        indeks: 0, mulai: 0, akhir: 2, durasi: 2, teks_asli: "Akhirnya nemu solusi dari Riliza",
        video_id: 1, video_file: "detail.mp4", video_path: "/tmp/detail.mp4",
        sumber_mulai: 9, sumber_durasi: 0.8, faktor_slowmo: 1.35, terkunci: false,
        kategori_media: "detail", kata: [],
        pengenalan_peran: "pengenalan_utama", slot_pengenalan_produk: true,
        pengenalan_lolos: true, pengenalan_tier: 3, rangkaian_lengkap: false,
        merek_status: "cocok", merek_disebut: "Riliza",
        keadaan_produk: "terbungkus", merek_terbaca: "RILIZA",
        is_product_in_use: false, jendela_awal_terbungkus: true,
        kandidat_alternatif: [],
      },
      {
        indeks: 1, mulai: 2, akhir: 4, durasi: 2, teks_asli: "Klik keranjang kuning",
        video_id: 2, video_file: "demo.mp4", video_path: "/tmp/demo.mp4",
        sumber_mulai: 0, sumber_durasi: 2, faktor_slowmo: 1, terkunci: false,
        kategori_media: "demo", kata: [], kandidat_alternatif: [],
      },
    ],
    overlay: {},
    ringkasan: {},
  };
  const log = perbaikiRencanaOtomatisQC(rencana, buatKonfigurasiDefault());
  assert.equal(rencana.slot[0].sumber_mulai, 9, "awal kemasan dipertahankan, bukan geser ekor");
  assert.equal(rencana.slot[0].boomerang, true);
  assert.ok(log.some((l: string) => /kemasan utuh bermerek dipertahankan/.test(l)));
});

test("G12 allocator ledger membawa metadata intro + write-back ledger", () => {
  const entry: any = {
    id: "detail_1", filename: "detail_unboxing_riliza.mp4", bucket: "detail",
    media_role: "detail", durasi: 12, status: "available",
    keadaan_produk: "terbungkus", unboxing_stage: "sealed_package",
    is_unboxing_reveal: true, is_packaging_hero: true, is_product_in_use: false,
    content_category: "kemasan", merek_terbaca: "RILIZA",
    visible_text_ocr: ["RILIZA"], brand_visibility_score: 0.95,
    visible_objects: ["kemasan_plastik_bening", "hangtag", "tangan"],
    visible_actions: ["memegang_kemasan_utuh"],
    visual_summary: "kemasan plastik bening RILIZA hangtag",
    is_product_intro_shot: true,
  };
  const sumber: any = sumberAllocatorDariEntryLedger(entry, "pakaian celana");
  assert.equal(sumber.keadaan_produk, "terbungkus");
  assert.equal(sumber.is_product_in_use, false);
  assert.equal(sumber.kategori_produk, "pakaian celana");
  assert.ok(Array.isArray(sumber.visual_events) && sumber.visual_events.length === 1);
  assert.match(sumber.semanticText, /kemasan plastik bening/);
  assert.match(sumber.semanticText, /hangtag/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kataklip-g12-"));
  try {
    const campaign = path.join(tmp, "campaign");
    const folderVideo = path.join(campaign, "videos", "video-1");
    fs.mkdirSync(folderVideo, { recursive: true });
    fs.writeFileSync(
      path.join(campaign, "_ledger.json"),
      JSON.stringify({
        campaign_id: "c1",
        entries: [
          { id: "detail_1", filename: "detail.mp4", bucket: "detail", sha256: "abc", status: "available" },
        ],
      })
    );
    const n = perbaruiMetadataIntroLedgerDariFolderVideo(folderVideo, [
      {
        filename: "detail.mp4",
        sha256: "abc",
        metadata: {
          keadaan_produk: "terbungkus",
          unboxing_stage: "sealed_package",
          is_product_in_use: false,
          merek_terbaca: "RILIZA",
          visible_objects: ["kemasan_plastik_bening", "hangtag"],
          visual_events: [{ keadaan_produk: "terbungkus", merek_terbaca: "RILIZA" }],
          is_product_intro_shot: true,
        },
      },
    ]);
    assert.equal(n, 1);
    const ledger = JSON.parse(fs.readFileSync(path.join(campaign, "_ledger.json"), "utf8"));
    assert.equal(ledger.entries[0].keadaan_produk, "terbungkus");
    assert.equal(ledger.entries[0].is_product_in_use, false);
    assert.equal(ledger.entries[0].is_product_intro_shot, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("G12/G13/G14 versi logika 14 + render cache g13: rencana v13 replanning", () => {
  assert.equal(VERSI_LOGIKA_PEMILIHAN, 14);
  assert.equal(keputusanRenderOnly({ versi_logika_pemilihan: 13 }).aksi, "replanning");
  assert.equal(keputusanRenderOnly({ versi_logika_pemilihan: 14 }).aksi, "render_only");
  assert.match(VERSI_RENDER_CACHE_FINAL, /g13/);
});
