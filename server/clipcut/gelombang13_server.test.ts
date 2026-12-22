import assert from "node:assert/strict";
import test from "node:test";
import { buatKonfigurasiDefault } from "./config.ts";
import { terapkanKataKunciSlot } from "./narration.ts";
import { pilihKlipGlobalOptimal } from "./pipeline.ts";
import {
  penggantiMenurunkanKontrakUtama,
  VERSI_LOGIKA_PEMILIHAN,
} from "./project.ts";
import { VERSI_RENDER_CACHE_FINAL } from "./edl.ts";
import {
  normalisasiLabelBuktiVisual,
  PROMPT_KEADAAN_PRODUK,
  VERSI_CACHE_VISION,
  visionCacheLengkap,
} from "./services/gemini_client.ts";
import type { VisualUnitAnalysis } from "./types.ts";

const cfg: any = buatKonfigurasiDefault();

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
    visual_tags: ["celana"],
    ...partial,
  } as VisualUnitAnalysis;
}

function slot(teks: string, mulai = 0, akhir = 2.4, extra: any = {}) {
  const words = teks.split(/\s+/);
  const d = (akhir - mulai) / words.length;
  return {
    mulai,
    akhir,
    teks_asli: teks,
    peran_alur: "Isi",
    fase_pacing: "body",
    label_bukti: [],
    kata: words.map((kata, i) => ({
      kata,
      mulai: mulai + i * d,
      akhir: mulai + (i + 1) * d,
    })),
    ...extra,
  } as any;
}

function pilih(slots: any[], units: VisualUnitAnalysis[], videoRoles?: any) {
  return pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: units,
    durasiVideo: [20, 20],
    cfg,
    videoRoles,
    productName: "Celana Kulot Riliza",
    productCategory: "pakaian celana",
  } as any);
}

test("G13 bahan: detail bahan menang atas demo jauh yang lebih tajam", () => {
  const slots = [slot("bahannya adem banget dipakai seharian")];
  const hasil = pilih(slots, [
    unit({
      unit: 0, video: 0, jenis_bidikan: "wide", kontras_ketajaman: 0.98,
      visual_summary: "model memakai celana berjalan jauh",
      event_label: "model demo jauh", content_category: "demo_pemakaian",
      label_bukti_visual: ["model_memakai_celana"],
    }),
    unit({
      unit: 1, video: 1, a: 5, b: 9, jenis_bidikan: "close-up",
      kontras_ketajaman: 0.7,
      visual_summary: "close-up fabric texture hand touching fabric",
      event_label: "detail bahan", content_category: "detail_produk",
    }),
  ]);
  assert.equal(slots[0].kata_kunci_utama.id, "detail_bahan");
  assert.equal(hasil.chosenPerSlot[0].unit, 1);
  assert.equal((hasil.chosenPerSlot[0] as any).kata_kunci_status, "terbukti");
  assert.deepEqual(hasil.kataKunciGapSlots, []);
});

test("G13 jahitan: detail jahitan menang atas detail bahan generik", () => {
  const slots = [slot("jahitannya rapi dan kuat banget")];
  const hasil = pilih(slots, [
    unit({
      unit: 0, video: 0, jenis_bidikan: "close-up", kontras_ketajaman: 0.98,
      visual_summary: "close-up fabric texture",
      event_label: "detail bahan generik", content_category: "detail_produk",
      label_bukti_visual: ["detail_bahan", "detail_tekstur"],
    }),
    unit({
      unit: 1, video: 1, a: 5, b: 9, jenis_bidikan: "close-up",
      kontras_ketajaman: 0.7,
      visual_summary: "close-up stitching seam detail",
      event_label: "detail jahitan", content_category: "detail_produk",
    }),
  ]);
  assert.equal(slots[0].kata_kunci_utama.id, "detail_jahitan");
  assert.equal(hasil.chosenPerSlot[0].unit, 1);
  assert.equal((hasil.chosenPerSlot[0] as any).kata_kunci_status, "terbukti");
});

test("G13 kaki jenjang: model kaki terlihat menang atas close-up produk", () => {
  const slots = [slot("kaki jenjang kelihatan makin panjang")];
  const hasil = pilih(slots, [
    unit({
      unit: 0, video: 0, jenis_bidikan: "close-up", kontras_ketajaman: 0.98,
      visual_summary: "close-up fabric texture stitching",
      event_label: "detail close-up", content_category: "detail_produk",
      label_bukti_visual: ["detail_bahan", "detail_jahitan"],
    }),
    unit({
      unit: 1, video: 1, a: 5, b: 9, jenis_bidikan: "wide",
      kontras_ketajaman: 0.7,
      visual_summary: "full body model wearing pants legs visible",
      event_label: "model kaki penuh", content_category: "demo_pemakaian",
      human_presence: "full_body",
    }),
  ]);
  assert.equal(slots[0].kata_kunci_utama.id, "model_kaki_jenjang");
  assert.equal(hasil.chosenPerSlot[0].unit, 1);
  assert.equal((hasil.chosenPerSlot[0] as any).kata_kunci_status, "terbukti");
});

test("G13 Riliza tetap: kemasan utuh bermerek menang di reveal (tanpa regresi G12)", () => {
  const slots = [
    slot("akhirnya nemu solusi dari Riliza", 0, 2.4, {
      segmen_nama: "PRODUCT REVEAL + CURIOSITY",
      segmen_indeks: 1,
      affiliate_pillar: "solusi_produk",
    }),
  ];
  const hasil = pilih(slots, [
    unit({
      unit: 0, video: 0, jenis_bidikan: "medium", kontras_ketajaman: 0.98,
      visual_summary: "model memakai celana nametag RILIZA",
      event_label: "model memakai", content_category: "demo_pemakaian",
      keadaan_produk: "dipakai_model", is_product_in_use: true,
      merek_terbaca: "RILIZA", visible_text_ocr: ["RILIZA"],
    }),
    unit({
      unit: 1, video: 1, a: 5, b: 9, jenis_bidikan: "close-up",
      kontras_ketajaman: 0.7,
      visual_summary: "celana terlipat dalam plastik bening bertuliskan RILIZA hangtag",
      event_label: "kemasan utuh bermerek", content_category: "kemasan",
      keadaan_produk: "terbungkus", is_product_in_use: false,
      is_packaging_hero: true, unboxing_stage: "sealed_package",
      merek_terbaca: "RILIZA", visible_text_ocr: ["RILIZA"],
      visible_objects: ["kemasan_plastik_bening", "hangtag", "tangan"],
    }),
  ]);
  assert.equal(slots[0].kata_kunci_utama.id, "kemasan_utuh_bermerek");
  assert.equal(hasil.chosenPerSlot[0].unit, 1);
  assert.equal((hasil.chosenPerSlot[0] as any).kata_kunci_status, "terbukti");
});

test("G13 multi keras pecah sub-slot urut ucapan + jangkar detik kata", () => {
  const hasil = terapkanKataKunciSlot(
    [slot("bahannya adem dan jahitannya rapi sekali", 0, 4)],
    { kategori: "pakaian celana", merek: "Celana Kulot Riliza" }
  );
  assert.equal(hasil.length, 2);
  assert.equal(hasil[0].kata_kunci_utama.id, "detail_bahan");
  assert.equal(hasil[1].kata_kunci_utama.id, "detail_jahitan");
  assert.ok(hasil[0].akhir <= hasil[1].mulai + 1e-9, "sub-slot berurutan");
  assert.equal(typeof hasil[0].kata_kunci_jangkar_detik, "number");
  assert.ok(
    hasil[1].kata_kunci_jangkar_detik > hasil[0].kata_kunci_jangkar_detik,
    "jangkar mengikuti urutan ucapan"
  );
});

test("G13 multi keras gagal pecah: utama aturan kekuatan + flag jujur", () => {
  const hasil = terapkanKataKunciSlot([slot("bahan adem jahitan rapi", 0, 1.2)], {
    kategori: "celana",
  });
  assert.equal(hasil.length, 1);
  // keras terakhir menang atas keras pertama
  assert.equal(hasil[0].kata_kunci_utama.id, "detail_jahitan");
  assert.match(String(hasil[0].kata_kunci_flag), /multi_keras_tidak_terpecah/);
});

test("G13 bukti absen: fallback tetap dipilih, gap + saran shot terflag", () => {
  const slots = [slot("jahitannya rapi dan kuat banget")];
  const hasil = pilih(slots, [
    unit({
      unit: 0, video: 0,
      visual_summary: "model memakai celana berjalan",
      event_label: "demo", content_category: "demo_pemakaian",
    }),
  ]);
  assert.equal(hasil.chosenPerSlot.length, 1, "render tetap punya pilihan");
  assert.equal((hasil.chosenPerSlot[0] as any).kata_kunci_status, "belum_ada");
  assert.deepEqual(hasil.kataKunciGapSlots, [0]);
  assert.equal((hasil.chosenPerSlot[0] as any).footage_kurang, true);
  assert.match(
    String((hasil.chosenPerSlot[0] as any).suggested_shot_to_record || ""),
    /jahitan/i
  );
});

test("G13 guard mutasi: pengganti tidak boleh menurunkan bukti kata kunci keras", () => {
  const kini = {
    kata_kunci_kekuatan: "keras",
    kata_kunci_status: "terbukti",
    kata_kunci_tingkat: 2,
  } as any;
  assert.equal(
    penggantiMenurunkanKontrakUtama(kini, {
      kata_kunci_kekuatan: "keras",
      kata_kunci_status: "pendukung",
      kata_kunci_tingkat: 1,
    } as any),
    true,
    "terbukti -> pendukung dilarang"
  );
  assert.equal(
    penggantiMenurunkanKontrakUtama(kini, {
      kata_kunci_kekuatan: "keras",
      kata_kunci_status: "belum_ada",
      kata_kunci_tingkat: 0,
    } as any),
    true,
    "terbukti -> belum_ada dilarang"
  );
  assert.equal(
    penggantiMenurunkanKontrakUtama(kini, {
      kata_kunci_kekuatan: "keras",
      kata_kunci_status: "terbukti",
      kata_kunci_tingkat: 2,
    } as any),
    false,
    "terbukti -> terbukti boleh"
  );
  assert.equal(
    penggantiMenurunkanKontrakUtama(
      { kata_kunci_kekuatan: "lunak", kata_kunci_status: "terbukti" } as any,
      { kata_kunci_kekuatan: "lunak", kata_kunci_status: "belum_ada" } as any
    ),
    false,
    "lunak tidak mengunci mutasi"
  );
});

test("G13 proyek lama: metadata deskripsi Inggris saja cukup jadi bukti", () => {
  // Tanpa label_bukti_visual sama sekali (cache lama).
  const slots = [slot("bahannya adem dan jahitannya rapi", 0, 4)];
  const terpecah = terapkanKataKunciSlot(slots, {
    kategori: "pakaian celana",
    merek: "Celana Kulot Riliza",
  });
  const hasil = pilih(terpecah, [
    unit({
      unit: 0, video: 0, jenis_bidikan: "close-up",
      visual_summary: "close-up fabric texture, hand rubbing the cloth",
      event_label: "fabric detail", content_category: "detail_produk",
    }),
    unit({
      unit: 1, video: 1, a: 5, b: 9, jenis_bidikan: "close-up",
      visual_summary: "extreme close-up of stitching and seam",
      event_label: "stitching detail", content_category: "detail_produk",
    }),
    unit({
      unit: 2, video: 0, a: 10, b: 14, jenis_bidikan: "wide",
      visual_summary: "full body model wearing pants, legs visible",
      event_label: "model demo", content_category: "demo_pemakaian",
    }),
  ]);
  assert.equal(hasil.chosenPerSlot[0].unit, 0, "sub-slot bahan -> fabric detail");
  assert.equal(hasil.chosenPerSlot[1].unit, 1, "sub-slot jahitan -> stitching detail");
});

test("G13 pasangan detail/demo: pool kata kunci keras kedua sisi", () => {
  // Bahan di slot penutup (anchor demo): pembukti hanya di footage detail.
  const slotsBahan = [
    slot("bahannya adem banget dipakai seharian", 0, 2.4, {
      affiliate_pillar: "penutup",
      fase_pacing: "closing",
    }),
  ];
  const hasilBahan = pilih(
    slotsBahan,
    [
      unit({
        unit: 0, video: 0, jenis_bidikan: "wide",
        visual_summary: "model memakai celana",
        event_label: "demo jauh", content_category: "demo_pemakaian",
      }),
      unit({
        unit: 1, video: 1, a: 5, b: 9, jenis_bidikan: "close-up",
        visual_summary: "close-up fabric texture",
        event_label: "detail bahan", content_category: "detail_produk",
      }),
    ],
    ["demo", "detail"]
  );
  assert.equal(hasilBahan.chosenPerSlot[0].unit, 1, "detail bahan tidak terkunci sisi demo");

  // Kaki jenjang di segmen detail: pembukti hanya di footage demo/model.
  const slotsJenjang = [
    slot("kaki jenjang kelihatan makin panjang", 0, 2.4, {
      affiliate_pillar: "penjelasan_produk",
      segmen_nama: "DETAIL PRODUK",
    }),
  ];
  const hasilJenjang = pilih(
    slotsJenjang,
    [
      unit({
        unit: 0, video: 0, jenis_bidikan: "wide",
        visual_summary: "full body model wearing pants legs visible",
        event_label: "model kaki", content_category: "demo_pemakaian",
        human_presence: "full_body",
      }),
      unit({
        unit: 1, video: 1, a: 5, b: 9, jenis_bidikan: "close-up",
        visual_summary: "close-up fabric texture",
        event_label: "detail bahan", content_category: "detail_produk",
      }),
    ],
    ["demo", "detail"]
  );
  assert.equal(hasilJenjang.chosenPerSlot[0].unit, 0, "demo kaki jenjang tidak terkunci sisi detail");
});

test("G13 vision: cache v11 menolak tanpa label_bukti_visual, normalisasi membuang label karangan", () => {
  assert.match(VERSI_CACHE_VISION, /v11_label_bukti_kata_kunci/);
  assert.match(PROMPT_KEADAAN_PRODUK, /label_bukti_visual/);
  assert.match(PROMPT_KEADAAN_PRODUK, /detail_jahitan/);
  assert.equal(
    visionCacheLengkap([
      { keadaan_produk: "terbungkus", merek_terbaca: "RILIZA", is_packaging_hero: true },
    ] as any),
    false,
    "cache lama tanpa label_bukti_visual dianalisis ulang"
  );
  assert.equal(
    visionCacheLengkap([
      {
        keadaan_produk: "terbungkus",
        merek_terbaca: "RILIZA",
        is_packaging_hero: true,
        label_bukti_visual: ["kemasan_utuh_bermerek"],
      },
    ] as any),
    true
  );
  assert.deepEqual(
    normalisasiLabelBuktiVisual([
      "detail_bahan",
      "Detail Jahitan",
      "label_karangan_vision",
      "warna_navy",
      "detail_bahan",
    ]),
    ["detail_bahan", "detail_jahitan", "warna_navy"],
    "hanya id kamus sah yang dipertahankan"
  );
});

test("G13 versi logika + render cache naik", () => {
  assert.equal(VERSI_LOGIKA_PEMILIHAN, 14); // Gelombang 14 saklar mesin
  assert.match(VERSI_RENDER_CACHE_FINAL, /g13/);
});
