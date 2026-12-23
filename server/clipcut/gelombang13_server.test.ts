import assert from "node:assert/strict";
import test from "node:test";
import { buatKonfigurasiDefault } from "./config.ts";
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

test("G19 versi logika + render cache naik", () => {
  assert.equal(VERSI_LOGIKA_PEMILIHAN, 19);
  assert.match(VERSI_RENDER_CACHE_FINAL, /g19/);
});
