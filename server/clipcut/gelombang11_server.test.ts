import assert from "node:assert/strict";
import test from "node:test";
import { buatKonfigurasiDefault } from "./config.ts";
import { perbaikiRencanaOtomatisQC } from "./edl.ts";
import {
  ekstrakMerekSlot,
  pilihKlipGlobalOptimal,
  tegakkanAntiUlangPilihanServer,
} from "./pipeline.ts";
import {
  VERSI_LOGIKA_PEMILIHAN,
  ekstrakMerekDariNamaProduk,
  keputusanRenderOnly,
  penggantiMenurunkanKontrakUtama,
  tingkatKontrakPengenalanKandidat,
} from "./project.ts";
import {
  PROMPT_KEADAAN_PRODUK,
  tentukanPackagingHero,
  visionCacheLengkap,
} from "./services/gemini_client.ts";
import type { VisualUnitAnalysis } from "./types.ts";

function unit(partial: Partial<VisualUnitAnalysis> & { unit: number; video: number }): VisualUnitAnalysis {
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

test("G11 pool reveal utama kedua sisi: detail full-bermerek menang atas demo lolos lemah", () => {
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
      teks_asli: "Kenalin celana kulot dari Riliza",
      arahan_visual: "Unboxing kemasan plastik utuh merek Riliza",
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
    // demo (video 0)
    unit({
      unit: 0, video: 0, a: 0, b: 4, keadaan_produk: "dipakai_model",
      is_product_in_use: true, content_category: "demo_pemakaian",
      human_presence: "full_body", event_label: "model memakai kulot",
      visual_summary: "model memakai celana kulot bergerak",
    }),
    // demo lolos LEMAH: merek ditunjukkan, tanpa rangkaian unboxing.
    unit({
      unit: 1, video: 0, a: 5, b: 9, keadaan_produk: "merek_ditunjukkan",
      keadaan_produk_keyakinan: 0.9, merek_terbaca: "Riliza",
      visible_text_ocr: ["Riliza"], brand_visibility_score: 0.92,
      is_packaging_hero: false, content_category: "demo_pemakaian",
      human_presence: "half_body", event_label: "menunjukkan nametag Riliza",
      visual_summary: "model menunjukkan nametag merek Riliza",
      visible_parts: ["label_merek"],
    }),
    unit({
      unit: 2, video: 0, a: 10, b: 14, keadaan_produk: "dipakai_model",
      is_product_in_use: true, content_category: "hasil",
      human_presence: "full_body", event_label: "hasil terbaik dipakai model",
      visual_summary: "model tersenyum memakai celana kulot",
    }),
    // detail (video 1): unboxing kemasan utuh bermerek, rangkaian lengkap.
    unit({
      unit: 3, video: 1, a: 0, b: 5, durasi: 5, jenis_bidikan: "close-up",
      keadaan_produk: "terbungkus", keadaan_produk_keyakinan: 0.95,
      merek_terbaca: "Riliza", visible_text_ocr: ["Riliza"],
      brand_visibility_score: 0.9, is_packaging_hero: true,
      is_unboxing_reveal: true, unboxing_stage: "full_unboxing_sequence",
      content_category: "kemasan", human_presence: "hands_or_fingers_only",
      event_label: "unboxing kemasan plastik Riliza",
      visual_summary: "kemasan plastik transparan label Riliza dibuka",
      visible_objects: ["kemasan", "plastik"], visible_parts: ["label_merek"],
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

  const hasil = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: units,
    durasiVideo: [30, 30],
    cfg: buatKonfigurasiDefault(),
    videoRoles: ["demo", "detail"],
    videoFiles: ["demo.mp4", "detail.mp4"],
    productName: "Celana Kulot Riliza",
    durAudio: 8.5,
  });

  const revealIdx = hasil.pengenalanPeranPerSlot.indexOf("pengenalan_utama");
  assert.equal(revealIdx, 1);
  // Pool reveal memuat kedua sisi pasangan, termasuk demo lolos lemah.
  const poolReveal = hasil.scoredMatrix[revealIdx];
  assert.ok(poolReveal.some((c) => c.video === 0), "pool memuat demo");
  assert.ok(poolReveal.some((c) => c.video === 1), "pool memuat detail");
  const demoLemah = poolReveal.find((c) => c.unit === 1);
  assert.equal(demoLemah?.pengenalan_lolos, true, "demo memang lolos lemah");
  assert.ok(!demoLemah?.rangkaian_lengkap);
  assert.equal(demoLemah?.is_packaging_hero, false, "false eksplisit dipertahankan");
  // Tier beam: full-bermerek detail yang menang, bukan demo lemah.
  const terpilih = hasil.chosenPerSlot[revealIdx];
  assert.equal(terpilih.video, 1, "reveal dari footage detail");
  assert.equal(terpilih.unit, 3);
  assert.equal(terpilih.rangkaian_lengkap, true);
  assert.equal(terpilih.pengenalan_tingkat, "penuh");
  assert.equal(terpilih.merek_disebut, "Riliza");
});

test("G11 guard mutasi: full-bermerek tidak turun ke lolos lemah", () => {
  const full = {
    pengenalan_peran: "pengenalan_utama", slot_pengenalan_produk: true,
    pengenalan_lolos: true, rangkaian_lengkap: true,
    merek_status: "cocok", merek_disebut: "Riliza",
  };
  const lemah = {
    pengenalan_peran: "pengenalan_utama",
    pengenalan_lolos: true, rangkaian_lengkap: false,
    merek_status: "cocok", merek_disebut: "Riliza",
    keadaan_produk: "merek_ditunjukkan", merek_terbaca: "Riliza",
  };
  assert.equal(tingkatKontrakPengenalanKandidat(full), 3);
  assert.equal(tingkatKontrakPengenalanKandidat(lemah), 2);
  assert.equal(penggantiMenurunkanKontrakUtama(full, lemah), true);
  assert.equal(penggantiMenurunkanKontrakUtama(lemah, full), false);
  assert.equal(
    penggantiMenurunkanKontrakUtama(
      { ...full, pengenalan_peran: "bukan_pengenalan", slot_pengenalan_produk: false },
      lemah,
      "bukan_pengenalan"
    ),
    false
  );

  // Gerbang anti-ulang final: bentrok tidak diselesaikan dengan
  // menurunkan kontrak; kekurangan adegan unik terflag.
  const pilihan: any[] = [
    { video: 1, mulai: 0, panjang: 2, unit: 1, skor_detail: { total: 90 } },
    {
      video: 1, mulai: 1, panjang: 2, unit: 3, skor_detail: { total: 95 },
      ...full,
    },
  ];
  const kekurangan = tegakkanAntiUlangPilihanServer({
    pilihan,
    scoredMatrix: [
      [],
      [{ video: 2, mulai: 0, panjang: 2, unit: 9, skor_detail: { total: 99 }, ...lemah }],
    ],
    slots: [{}, { pengenalan_peran: "pengenalan_utama" }],
    analyzedUnits: [],
  });
  assert.equal(pilihan[1].unit, 3, "full-bermerek tetap terpilih");
  assert.equal(kekurangan.ada, true, "bentrok terflag, bukan diturunkan diam-diam");
});

test("G11 QC EDL: alternatif lemah tidak mengganti full-bermerek slot utama", () => {
  const rencana: any = {
    produk: { nama_produk: "Celana Kulot Riliza" },
    durasi_audio: 4,
    video_sumber: [
      { id: 1, file: "detail.mp4", path: "/tmp/detail.mp4", durasi: 12, role: "detail" },
      { id: 2, file: "demo.mp4", path: "/tmp/demo.mp4", durasi: 12, role: "demo" },
    ],
    slot: [
      { indeks: 0, mulai: 0, akhir: 2, durasi: 2, teks_asli: "Hook", video_id: 1, video_file: "detail.mp4", video_path: "/tmp/detail.mp4", sumber_mulai: 0, sumber_durasi: 2, faktor_slowmo: 1, terkunci: false, kategori_media: "detail", kata: [] },
      {
        indeks: 1, mulai: 2, akhir: 4, durasi: 2, teks_asli: "Kenalin Riliza",
        video_id: 1, video_file: "detail.mp4", video_path: "/tmp/detail.mp4",
        sumber_mulai: 1, sumber_durasi: 2, faktor_slowmo: 1, terkunci: false,
        kategori_media: "detail", kata: [],
        pengenalan_peran: "pengenalan_utama", slot_pengenalan_produk: true,
        pengenalan_lolos: true, rangkaian_lengkap: true,
        merek_status: "cocok", merek_disebut: "Riliza",
        keadaan_produk: "terbungkus", merek_terbaca: "Riliza",
        kandidat_alternatif: [
          {
            video_id: 2, video_file: "demo.mp4", video_path: "/tmp/demo.mp4",
            sumber_mulai: 0, sumber_durasi: 2, alasan: "lolos lemah bebas",
            kategori_media: "demo", skor: { kecocokan: 0.99 },
            pengenalan_peran: "pengenalan_utama", pengenalan_lolos: true,
            rangkaian_lengkap: false, merek_status: "cocok",
            merek_disebut: "Riliza", keadaan_produk: "merek_ditunjukkan",
            merek_terbaca: "Riliza", is_packaging_hero: false,
          },
        ],
      },
    ],
    overlay: {},
    ringkasan: {},
  };
  perbaikiRencanaOtomatisQC(rencana, buatKonfigurasiDefault());
  assert.equal(rencana.slot[1].video_id, 1, "slot utama tetap full-bermerek detail");
  assert.equal(rencana.slot[1].rangkaian_lengkap, true);
});

test("G11 packaging hero: skor merek saja tidak mensintesis, false eksplisit menang", () => {
  assert.equal(
    tentukanPackagingHero({
      flagEksplisit: false, brandVisibilityScore: 0.95,
      contentCategory: "kemasan", keadaanProduk: "terbungkus",
      teksBukti: ["kemasan plastik"],
    }),
    false
  );
  assert.equal(
    tentukanPackagingHero({
      brandVisibilityScore: 0.95, keadaanProduk: "dipakai_model",
      teksBukti: ["nametag merek terbaca jelas"],
    }),
    undefined
  );
  assert.equal(
    tentukanPackagingHero({
      brandVisibilityScore: 0.95, keadaanProduk: "lainnya",
      teksBukti: ["model tersenyum"],
    }),
    undefined
  );
  assert.equal(
    tentukanPackagingHero({
      brandVisibilityScore: 0.8, keadaanProduk: "terbungkus",
      teksBukti: ["kemasan plastik transparan label merek"],
    }),
    true
  );
  assert.equal(
    tentukanPackagingHero({
      brandVisibilityScore: 0.8, contentCategory: "kemasan",
      keadaanProduk: "baru_dibuka", teksBukti: ["membuka box bersegel"],
    }),
    true
  );
  // Prompt vision mengenali kemasan per kategori.
  assert.match(PROMPT_KEADAAN_PRODUK, /plastik transparan/);
  assert.match(PROMPT_KEADAAN_PRODUK, /box\/kotak\/dus bersegel/);
});

test("G11 validasi cache vision: tanpa keadaan/merek kemasan tidak lengkap", () => {
  assert.equal(visionCacheLengkap([]), false);
  assert.equal(visionCacheLengkap([{ event_label: "tanpa keadaan" }]), false);
  assert.equal(
    visionCacheLengkap([{ keadaan_produk: "terbungkus", is_packaging_hero: true }]),
    false,
    "klaim kemasan tanpa merek/OCR tidak lengkap"
  );
  assert.equal(
    visionCacheLengkap([
      { keadaan_produk: "terbungkus", is_packaging_hero: true, merek_terbaca: "Riliza", label_bukti_visual: ["kemasan_utuh_bermerek"] },
    ]),
    true
  );
  assert.equal(
    visionCacheLengkap([
      { keadaan_produk: "terbungkus", visible_text_ocr: ["Riliza"], label_bukti_visual: ["kemasan_utuh_bermerek"] },
      { keadaan_produk: "detail_bahan", label_bukti_visual: ["detail_bahan"] },
      { keadaan_produk: "dipakai_model", is_packaging_hero: false, label_bukti_visual: [] },
    ]),
    true,
    "event non-kemasan tidak wajib merek"
  );
});

test("G11 render_only: rencana versi lama/tanpa versi replanning", () => {
  assert.equal(keputusanRenderOnly(null).aksi, "replanning");
  assert.equal(keputusanRenderOnly({}).aksi, "replanning");
  assert.equal(
    keputusanRenderOnly({ versi_logika_pemilihan: VERSI_LOGIKA_PEMILIHAN - 1 }).aksi,
    "replanning"
  );
  assert.equal(
    keputusanRenderOnly({ versi_logika_pemilihan: VERSI_LOGIKA_PEMILIHAN }).aksi,
    "render_only"
  );
  assert.equal(
    keputusanRenderOnly({ versi_logika_pemilihan: VERSI_LOGIKA_PEMILIHAN + 1 }).aksi,
    "render_only"
  );
});

test("G11 merek dari nama produk polos", () => {
  assert.equal(ekstrakMerekDariNamaProduk("Riliza"), "Riliza");
  assert.equal(ekstrakMerekDariNamaProduk("Celana Kulot Riliza"), "Riliza");
  assert.equal(ekstrakMerekDariNamaProduk("Riliza Celana Kulot"), "Riliza");
  assert.equal(ekstrakMerekDariNamaProduk("Celana Kulot"), null);
  assert.equal(
    ekstrakMerekDariNamaProduk(
      "Celana Kulot Wanita Premium Adem Nyaman Dipakai Seharian Promo Terbaru"
    ),
    null
  );
  assert.equal(
    ekstrakMerekSlot({ teks_asli: "Ini solusinya buat kamu" }, "Celana Kulot Riliza"),
    "Riliza"
  );
  assert.equal(ekstrakMerekSlot({ teks_asli: "Ini solusinya" }, "Riliza"), "Riliza");
});
