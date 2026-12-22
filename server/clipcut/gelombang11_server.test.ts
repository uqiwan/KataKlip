import assert from "node:assert/strict";
import test from "node:test";
import { buatKonfigurasiDefault } from "./config.ts";
import { perbaikiRencanaOtomatisQC } from "./edl.ts";
import {
  ekstrakMerekSlot,
} from "./pipeline.ts";
import {
  VERSI_LOGIKA_PEMILIHAN,
  ekstrakMerekDariNamaProduk,
  keputusanRenderOnly,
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
  // G16: versi kini tanpa catatan mesin baru = rencana mesin lama.
  assert.equal(
    keputusanRenderOnly({ versi_logika_pemilihan: VERSI_LOGIKA_PEMILIHAN }).aksi,
    "replanning"
  );
  assert.equal(
    keputusanRenderOnly({
      versi_logika_pemilihan: VERSI_LOGIKA_PEMILIHAN,
      pengaturan: { mesin_perencana: "baru" },
    }).aksi,
    "render_only"
  );
  assert.equal(
    keputusanRenderOnly({
      versi_logika_pemilihan: VERSI_LOGIKA_PEMILIHAN + 1,
      pengaturan: { mesin_perencana: "baru" },
    }).aksi,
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
