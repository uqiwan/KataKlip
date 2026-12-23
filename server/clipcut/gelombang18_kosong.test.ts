/**
 * Gelombang 18A server: batas render jendela bersih, penanda
 * kosong piksel di inventaris, dan deteksi layar kosong post-QC.
 * Konfigurasi meniru bukti nyata: detail 199,83 dtk, jendela
 * bersih pilihan warna 182-190,9 lalu meja kosong 190,9-199,83,
 * slot CTA 6 dtk.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { hitungBatasRenderPotongan } from "./edl.ts";
import { annotateSceneStructure } from "./pipeline.ts";
import { deteksiSegmenKosongTerang } from "./post_render_qc.ts";
import { penandaTerlarangUnitServer } from "./perencana_baru_adapter.ts";
import type { FrameVisualMetric, VisualUnitAnalysis } from "./types.ts";

test("G19 render: slot sejendela bersih terisi maju slow-mo tak-terlihat", () => {
  const batas = hitungBatasRenderPotongan({
    mulaiSumber: 184.9,
    butuhDetik: 6,
    faktor: 1,
    durasiVideoSumber: 199.83,
    sumberDurasi: 6.0, // jendela bersih 184,9-190,9
  });
  // Batas input tetap jendela bersih (tidak menerus masuk meja
  // kosong 190,9+) dan tidak ada putar-mundur/loop darurat.
  assert.equal(batas.perluLoopMajuDarurat, false);
  assert.equal(batas.slowmoDarurat, false);
  assert.equal(batas.batasInputDetik, 6.0);
  assert.equal(batas.effMulaiSumber, 184.9);
  assert.ok(batas.availSrcDur <= 6.0);
});

test("G19 render: jendela pendek di tengah footage panjang tidak diteruskan", () => {
  const batas = hitungBatasRenderPotongan({
    mulaiSumber: 130,
    butuhDetik: 3.8,
    faktor: 1,
    durasiVideoSumber: 199.83,
    sumberDurasi: 2.5,
  });
  // Kekurangan nyata terflag slow-mo/loop maju darurat, batas
  // baca tetap 2,5 dtk jendela bersih.
  assert.equal(batas.slowmoDarurat, true);
  assert.equal(batas.availSrcDur, 2.5);
  assert.equal(batas.batasInputDetik, 2.5);
});

test("G18 render: awal tidak digeser masuk ekor footage", () => {
  const batas = hitungBatasRenderPotongan({
    mulaiSumber: 196,
    butuhDetik: 6,
    faktor: 1,
    durasiVideoSumber: 199.83,
    sumberDurasi: 3.83,
  });
  assert.equal(batas.effMulaiSumber, 196);
  assert.equal(batas.perluLoopMajuDarurat, true);
  assert.ok(batas.batasInputDetik != null && batas.batasInputDetik <= 3.83);
});

test("G19 render: jendela cukup panjang tanpa darurat", () => {
  const batas = hitungBatasRenderPotongan({
    mulaiSumber: 40,
    butuhDetik: 3,
    faktor: 1,
    durasiVideoSumber: 199.83,
    sumberDurasi: 8,
  });
  assert.equal(batas.perluLoopMajuDarurat, false);
  assert.equal(batas.slowmoDarurat, false);
  assert.equal(batas.batasInputDetik, 8);
});

function metrik(t: number, kosong: boolean): FrameVisualMetric {
  return {
    t,
    luma: kosong ? 0.84 : 0.62,
    motion: kosong ? 0.001 : 0.08,
    sharpness: kosong ? 0.13 : 0.24,
    centerSharpness: kosong ? 0.045 : 0.2,
    outerSharpness: 0.15,
    edgeDensity: kosong ? 0.12 : 0.26,
    shake: 0,
    staticFraction: kosong ? 0.99 : 0.7,
    fx: 0.5,
    fy: 0.5,
    dhash: "0123456789abcdef",
  };
}

function unitDasar(a: number, b: number): VisualUnitAnalysis {
  return {
    unit: 0,
    video: 1,
    a,
    b,
    durasi: b - a,
    gerak: 0.5,
    peak_motion_offset: a,
    peak_sharpness_offset: a,
    apex_start: a,
    apex_end: b,
    apex_peak_t: (a + b) / 2,
    pre_roll_start: a,
    is_action_peak: false,
    motion_envelope_score: 0.5,
    roi_box: { x: 0.25, y: 0.2, w: 0.5, h: 0.6 },
    sharpness_center: 0.6,
    shake_ratio: 0,
    is_unusable: false,
    kecemerlangan: 0.7,
    kontras_ketajaman: 0.7,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "medium",
    luma_avg: 0.6,
    warmth_score: 0,
    motion_direction: "static",
    sharpness_stability: 0.9,
    tags_visual: [],
    event_label: "black, grey and navy pants shown one after another",
    visual_summary: "black, grey and navy pants shown one after another",
    has_product_visible: true,
    has_meaningful_activity: true,
    has_color_variants: true,
  } as VisualUnitAnalysis;
}

test("G18 pipeline: penanda kosong piksel lahir walau vision tidak membuat unit kosong", () => {
  const metrics: FrameVisualMetric[] = [];
  for (let t = 182; t < 191; t += 1 / 6) metrics.push(metrik(t, false));
  for (let t = 191; t < 199.83; t += 1 / 6) metrics.push(metrik(t, true));
  const units = [unitDasar(182, 199.83)];
  const hasil = annotateSceneStructure(
    units,
    new Map([[1, metrics]])
  );
  const penanda = hasil.find((u) =>
    (u.scene_forbidden_reasons || []).includes("kosong_piksel")
  );
  assert.ok(penanda, "unit penanda kosong piksel harus ada");
  assert.ok(penanda.a <= 191.1 && penanda.b >= 199.5);
  assert.equal(penanda.is_unusable, true);
  assert.deepEqual(penandaTerlarangUnitServer(penanda), ["kosong"]);
  // Induk campuran dipotong sebelum ekor kosong.
  const induk = hasil.find((u) => u.a === 182);
  assert.ok(induk);
  assert.ok(
    (induk.scene_trimmed_end ?? 999) <= 191.2,
    `scene_trimmed_end induk ${induk.scene_trimmed_end}`
  );
  // Id unit unik sesudah penanda masuk (adapter memakai u<unit>).
  const ids = hasil.map((u) => u.unit);
  assert.equal(new Set(ids).size, ids.length);
});

test("G18 post-QC: segmen meja terang kosong terdeteksi, produk tidak", () => {
  const W = 72;
  const H = 128;
  const fps = 3;
  const frame = (terang: number, gelap: number) => {
    const buf = Buffer.alloc(W * H, 150);
    buf.fill(230, 0, Math.floor(W * H * terang));
    buf.fill(40, Math.floor(W * H * terang), Math.floor(W * H * (terang + gelap)));
    return buf;
  };
  // 3 dtk produk (terang 0,59/gelap 0,27), 4 dtk kosong
  // (0,88/0,02), 2 dtk produk.
  const buf = Buffer.concat([
    ...Array.from({ length: 9 }, () => frame(0.59, 0.27)),
    ...Array.from({ length: 12 }, () => frame(0.88, 0.02)),
    ...Array.from({ length: 6 }, () => frame(0.59, 0.27)),
  ]);
  const segmen = deteksiSegmenKosongTerang(buf, fps, W, H);
  assert.equal(segmen.length, 1);
  assert.ok(Math.abs(segmen[0].start - 3) < 0.01);
  assert.ok(Math.abs(segmen[0].end - 7) < 0.01);
});
