/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  SWAP_BIAS_CAP,
  computeSwapBias,
  emptySwapLearningState,
  recordSwapLearningEvent,
} from "../../shared/swapLearning.ts";
import { buatKonfigurasiDefault } from "./config.ts";
import {
  loadSwapLearningState,
  pilihKlipGlobalOptimal,
  recordManualSwapFeedback,
} from "./pipeline.ts";
import type { VisualUnitAnalysis } from "./types.ts";

function detailUnit(unit: number, video: number, parts: string[]): VisualUnitAnalysis {
  return {
    unit,
    video,
    a: 0,
    b: 4,
    durasi: 4,
    gerak: 0.4,
    gerak_awal: 0.4,
    kecemerlangan: 0.7,
    kontras_ketajaman: 0.8,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "close-up",
    luma_avg: 0.6,
    warmth_score: 0.05,
    vision_score: 85,
    visual_summary: "close-up detail bahan jahitan kerah",
    visual_tags: ["detail", "bahan"],
    visible_parts: parts,
    visible_actions: ["meregangkan_bahan"],
    has_product_visible: true,
    macro_detail_quality: 0.8,
    affiliate_pillar: "penjelasan_produk",
    content_category: "detail_produk",
  } as VisualUnitAnalysis;
}

const slots = [
  {
    mulai: 0,
    akhir: 1.5,
    teks_asli: "Stop, lihat dulu bahan baju ini!",
    peran_alur: "Hook",
    segmen_nama: "Hook",
    fase_pacing: "opening",
    affiliate_pillar: "hook",
    arahan_visual: "Gerakan cepat produk masuk frame",
    label_bukti: [],
    emotion_tone: "penasaran",
  },
  {
    mulai: 1.5,
    akhir: 3.5,
    teks_asli: "Lihat jahitannya, rapi dan kuat banget.",
    peran_alur: "Bukti",
    segmen_nama: "Detail bahan",
    segmen_subtype: "detail",
    fase_pacing: "body",
    affiliate_pillar: "penjelasan_produk",
    arahan_visual: "Close-up jahitan dan kerah saat bahan diregangkan",
    label_bukti: ["jahitan"],
    emotion_tone: "percaya",
  },
  {
    mulai: 3.5,
    akhir: 5.5,
    teks_asli: "Kerahnya juga kokoh, tidak mudah melar.",
    peran_alur: "Bukti",
    segmen_nama: "Detail bahan",
    segmen_subtype: "detail",
    fase_pacing: "body",
    affiliate_pillar: "penjelasan_produk",
    arahan_visual: "Close-up kerah produk",
    label_bukti: ["kerah"],
    emotion_tone: "percaya",
  },
];

function runPlanner(swapLearning?: ReturnType<typeof emptySwapLearningState> | null) {
  return pilihKlipGlobalOptimal({
    slots: slots.map((s) => ({ ...s })),
    analyzedUnits: [
      detailUnit(0, 0, ["jahitan", "kerah"]),
      detailUnit(1, 1, ["saku"]),
      detailUnit(2, 2, ["jahitan"]),
    ],
    durasiVideo: [4, 4, 4],
    cfg: buatKonfigurasiDefault(),
    videoFiles: ["detail_a.mp4", "detail_b.mp4", "detail_c.mp4"],
    ...(swapLearning !== undefined ? { swapLearning } : {}),
  });
}

test("swap learning pipeline: state kosong = skor persis perilaku lama", () => {
  const baseline = runPlanner();
  const empty = runPlanner(emptySwapLearningState());
  const totals = (r: ReturnType<typeof runPlanner>) =>
    r.scoredMatrix.map((row) => row.map((c) => [c.unit, c.skor_detail.total]));
  assert.deepEqual(totals(empty), totals(baseline));
});

test("swap learning pipeline: bias kecil ter-cap hanya untuk kandidat pola cocok", () => {
  let state = emptySwapLearningState();
  for (let i = 0; i < 20; i++) {
    state = recordSwapLearningEvent(state, {
      pattern: {
        anchor: "DETAIL_PRODUK",
        segmentName: "Detail bahan",
        segmentSubtype: "detail",
        peranAlur: "Bukti",
      },
      preferred: {
        parts: ["jahitan", "kerah"],
        actions: ["meregangkan_bahan"],
        shotType: "close-up",
        videoFile: `pilihan_${i}.mp4`,
      },
      now: new Date(1_700_000_000_000 + i * 1000),
      id: `swap_pipe_${i}`,
    });
  }
  const baseline = runPlanner();
  const biased = runPlanner(state);
  const baseByUnit = new Map(
    baseline.scoredMatrix[1].map((c) => [c.unit, c.skor_detail.total])
  );
  let sawPositiveBias = false;
  for (const cand of biased.scoredMatrix[1]) {
    const delta = cand.skor_detail.total - (baseByUnit.get(cand.unit) ?? 0);
    assert.ok(
      delta <= SWAP_BIAS_CAP + 0.001,
      `delta bias unit ${cand.unit} = ${delta} melewati cap`
    );
    if (cand.unit === 0 && delta > 0) {
      sawPositiveBias = true;
      assert.match(cand.alasan, /bias swap/);
    }
    // Kandidat gagal syarat keras tidak pernah menerima bias positif.
    if (cand.hard_gate_pass === false) {
      assert.ok(delta <= 0, `kandidat gagal gate menerima bias ${delta}`);
    }
  }
  assert.ok(sawPositiveBias, "kandidat pola cocok harus menerima bias positif");
});

test("swap learning pipeline: recordManualSwapFeedback juga mencatat pola swap persisten", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "kataklip-swap-"));
  const rule = recordManualSwapFeedback(folder, {
    clause_text: "Lihat jahitannya rapi dan kuat",
    peran_alur: "Bukti",
    anchor_type: "DETAIL_PRODUK",
    segmen_nama: "Detail bahan",
    segmen_subtype: "detail",
    rejected_video_file: "kemasan.mp4",
    preferred_video_file: "detail_jahitan.mp4",
    preferred_parts: ["jahitan"],
    preferred_actions: ["meregangkan_bahan"],
    preferred_tags: ["close_up"],
    preferred_shot_type: "close-up",
  });
  assert.ok(rule, "rule manual_feedback lama tetap tercatat");
  assert.ok(fs.existsSync(path.join(folder, "_cache", "manual_feedback.json")));
  assert.ok(fs.existsSync(path.join(folder, "_cache", "swap_learning.json")));

  const loaded = loadSwapLearningState(folder);
  assert.equal(loaded.events.length, 1);
  const bias = computeSwapBias(loaded, {
    pattern: {
      anchor: "DETAIL_PRODUK",
      segmentName: "Detail bahan",
      segmentSubtype: "detail",
      peranAlur: "Bukti",
    },
    candidate: {
      parts: ["jahitan"],
      actions: ["meregangkan_bahan"],
      tags: ["close_up"],
      shotType: "close-up",
      videoFile: "detail_lain.mp4",
    },
    hardGatePass: true,
    strict: true,
  });
  assert.ok(bias > 0);
});
