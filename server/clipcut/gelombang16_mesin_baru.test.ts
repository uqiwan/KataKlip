/**
 * Gelombang 16 bagian B: perencana baru satu-satunya.
 * Pengguna tidak memilih mesin; input "lama" dari klien/proyek lama
 * dinormalisasi ke baru di semua pintu (config, normalisasi bersama,
 * render-only), UI tahap 5 tanpa saklar, dan jalur pemilih lama
 * (beam global + mutasi pasca-pemilihan + Director/embedding) tidak
 * lagi terjangkau dari generate server maupun lokal.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buatKonfigurasiDefault, terapkanOverride } from "./config.ts";
import { keputusanRenderOnly, VERSI_LOGIKA_PEMILIHAN } from "./project.ts";
import { normalisasiMesinPerencana } from "../../shared/clipcutPerencanaBaruAdapter.ts";

const akar = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const baca = (rel: string) => fs.readFileSync(path.join(akar, rel), "utf8");

test("G16B normalisasi: nilai apa pun menjadi perencana baru", () => {
  assert.equal(normalisasiMesinPerencana("lama"), "baru");
  assert.equal(normalisasiMesinPerencana("baru"), "baru");
  assert.equal(normalisasiMesinPerencana(undefined), "baru");
  assert.equal(normalisasiMesinPerencana("aneh"), "baru");
  assert.equal(buatKonfigurasiDefault().mesin_perencana, "baru");
  assert.equal(
    buatKonfigurasiDefault({ mesin_perencana: "lama" } as any).mesin_perencana,
    "baru"
  );
  const cfg: any = buatKonfigurasiDefault();
  terapkanOverride(cfg, { mesin_perencana: "lama" });
  assert.equal(cfg.mesin_perencana, "baru");
});

test("G16B versi 16: rencana mesin lama disusun ulang, rencana baru render saja", () => {
  assert.equal(VERSI_LOGIKA_PEMILIHAN, 16);
  assert.equal(
    keputusanRenderOnly(
      { versi_logika_pemilihan: 16, pengaturan: { mesin_perencana: "lama" } },
      "lama"
    ).aksi,
    "replanning"
  );
  assert.equal(
    keputusanRenderOnly(
      { versi_logika_pemilihan: 14, pengaturan: { mesin_perencana: "baru" } },
      "baru"
    ).aksi,
    "replanning"
  );
  assert.equal(
    keputusanRenderOnly(
      { versi_logika_pemilihan: 16, pengaturan: { mesin_perencana: "baru" } },
      "lama"
    ).aksi,
    "render_only"
  );
});

test("G16B UI tahap 5 tanpa saklar mesin, panel QC tanpa badge mesin", () => {
  const daftar = baca("src/components/clipcut/ClipCutVideoListTab.tsx");
  assert.ok(!daftar.includes("Mesin lama"), "tidak ada pilihan mesin lama");
  assert.ok(!daftar.includes("Mesin baru (uji)"), "tidak ada label uji");
  assert.ok(!daftar.includes("clipcut-mesin-"), "tidak ada tombol saklar");
  assert.ok(!daftar.includes("bacaMesinPerencana"), "tidak ada persistensi pilihan");
  const panel = baca("src/components/clipcut/QcCoveragePanel.tsx");
  assert.ok(!panel.includes("clipcut-mesin-dipakai"), "tidak ada badge mesin");
  assert.ok(!panel.includes("Mesin lama"));
  assert.ok(panel.includes("clipcut-kata-kunci-ringkasan"), "status bukti kata kunci tetap tampil");
  assert.ok(!fs.existsSync(path.join(akar, "src/utils/clipcutMesinPerencana.ts")));
});

test("G16B jalur pemilih lama tidak terjangkau dari generate server+lokal", () => {
  const pipeline = baca("server/clipcut/pipeline.ts");
  for (const mati of [
    "pilihKlipGlobalOptimal",
    "rerankStoryboardWithGemini",
    "critiqueStoryboardWithGemini",
    "computeTextEmbeddingsWithGemini",
    "tegakkanAntiUlangPilihanServer",
    "!mesinBaru",
  ]) {
    assert.ok(!pipeline.includes(mati), `pipeline masih memuat ${mati}`);
  }
  assert.ok(pipeline.includes("rencanakanBaruServer"), "server memakai perencana baru");
  const engine = baca("src/services/clipcutLocalEngine.ts");
  for (const mati of [
    "runGeminiDirectorQAForRencana",
    "computeLocalSemanticMatrices",
    "generateLocalStoryBeatSheetWithGemini",
    "!mesinBaru",
  ]) {
    assert.ok(!engine.includes(mati), `engine lokal masih memuat ${mati}`);
  }
  const planner = baca("src/utils/clipcutLocalPlanner.ts");
  assert.ok(!planner.includes("!mesinBaru"), "planner lokal tanpa cabang mesin lama");
  assert.ok(planner.includes("bangunSlotMesinBaruLokal"), "lokal memakai perencana baru");
});
