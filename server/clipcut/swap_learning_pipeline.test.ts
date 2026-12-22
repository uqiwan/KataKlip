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
  computeSwapBias,
} from "../../shared/swapLearning.ts";
import {
  loadSwapLearningState,
  recordManualSwapFeedback,
} from "./pipeline.ts";
import type { VisualUnitAnalysis } from "./types.ts";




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
