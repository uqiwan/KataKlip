import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  StageBenchmarkTracker,
  computeFileContentSha256,
  findMatchingSceneClassOverride,
  inferCanonicalSceneClassFromLegacy,
  loadSceneClassOverrides,
  normalizeCanonicalSceneClass,
  pruneCacheDirectoryLru,
  saveSceneClassOverride,
} from "./content_cache.ts";
import { runUnifiedEditorialBeamSearch } from "../../../shared/clipcutEditorialBrain.ts";

test("computeFileContentSha256 returns identical digest across renamed/copied files", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kataklip-sha-"));
  try {
    const fileA = path.join(tmpDir, "demo_asli.mp4");
    const fileB = path.join(tmpDir, "batch2_renamed_copy.mp4");
    const payload = Buffer.from("kataklip-identical-video-bytes-1234567890");
    fs.writeFileSync(fileA, payload);
    fs.writeFileSync(fileB, payload);
    // Shift mtime so stat-based keys would miss
    const future = new Date(Date.now() + 60_000);
    fs.utimesSync(fileB, future, future);

    const hashA = computeFileContentSha256(fileA, tmpDir);
    const hashB = computeFileContentSha256(fileB, tmpDir);
    assert.equal(hashA, hashB);
    assert.equal(hashA.length, 64);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("saveSceneClassOverride persists and matches overlapping intervals by SHA-256", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kataklip-ov-"));
  try {
    const sha = "a".repeat(64);
    saveSceneClassOverride(tmpDir, {
      sha256: sha,
      start_sec: 4.0,
      end_sec: 8.0,
      scene_class: "DETAIL",
      note: "Close-up jahitan pinggang",
    });
    saveSceneClassOverride(tmpDir, {
      sha256: sha,
      start_sec: 4.2,
      end_sec: 7.8,
      scene_class: "BUANG",
      discard_reason: "blurry",
    });

    const loaded = loadSceneClassOverrides(tmpDir);
    assert.equal(loaded.length, 1);
    const hit = findMatchingSceneClassOverride(loaded, sha, 4.5, 7.5);
    assert.ok(hit);
    assert.equal(hit!.scene_class, "BUANG");
    assert.equal(hit!.discard_reason, "blurry");

    const miss = findMatchingSceneClassOverride(loaded, "b".repeat(64), 4.5, 7.5);
    assert.equal(miss, null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("pruneCacheDirectoryLru evicts oldest files down to maxBytes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kataklip-lru-"));
  try {
    const f1 = path.join(tmpDir, "old.mp4");
    const f2 = path.join(tmpDir, "mid.mp4");
    const f3 = path.join(tmpDir, "new.mp4");
    fs.writeFileSync(f1, Buffer.alloc(1000));
    fs.writeFileSync(f2, Buffer.alloc(1000));
    fs.writeFileSync(f3, Buffer.alloc(1000));
    const base = Date.now() - 10_000;
    fs.utimesSync(f1, new Date(base), new Date(base));
    fs.utimesSync(f2, new Date(base + 3000), new Date(base + 3000));
    fs.utimesSync(f3, new Date(base + 6000), new Date(base + 6000));

    const res = pruneCacheDirectoryLru(tmpDir, {
      maxBytes: 2100,
      maxAgeMs: 0,
      extensions: [".mp4"],
    });
    assert.equal(res.removedFiles, 1);
    assert.equal(fs.existsSync(f1), false);
    assert.equal(fs.existsSync(f2), true);
    assert.equal(fs.existsSync(f3), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("5-class normalization maps legacy attributes deterministically", () => {
  assert.equal(normalizeCanonicalSceneClass("hook"), "HOOK");
  assert.equal(normalizeCanonicalSceneClass("solusi_produk"), "PRODUK_SOLUSI");
  assert.equal(normalizeCanonicalSceneClass("detail_produk"), "DETAIL");
  assert.equal(normalizeCanonicalSceneClass("penutup"), "CTA");
  assert.equal(normalizeCanonicalSceneClass("buang"), "BUANG");

  assert.equal(inferCanonicalSceneClassFromLegacy({ usable: false }), "BUANG");
  assert.equal(
    inferCanonicalSceneClassFromLegacy({ usable: true, empty_moment_type: "empty_background" }),
    "BUANG"
  );
  assert.equal(inferCanonicalSceneClassFromLegacy({ usable: true, is_scroll_stopper: true }), "HOOK");
  assert.equal(
    inferCanonicalSceneClassFromLegacy({ usable: true, is_unboxing_reveal: true }),
    "PRODUK_SOLUSI"
  );
  assert.equal(
    inferCanonicalSceneClassFromLegacy({ usable: true, has_color_variants: true }),
    "CTA"
  );
});

test("StageBenchmarkTracker records phases and persists benchmark.json", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kataklip-bench-"));
  try {
    const tracker = new StageBenchmarkTracker("TestProduk");
    tracker.recordStage("three_point_verify", 120, { events: 6, workers: 3 });
    tracker.recordStage("verify_batch_critic", 450, { slots: 5 });
    tracker.recordStage("render_export_final", 980);
    tracker.noteCacheHit(4);
    tracker.noteCacheMiss(1);
    tracker.noteRenderInfo({ encodePasses: 1, fastCopyAssembly: true });

    const rep = tracker.persist(tmpDir);
    assert.equal(rep.encode_passes, 1);
    assert.equal(rep.fast_copy_assembly, true);
    assert.equal(rep.cache_hits, 4);
    assert.equal(rep.totals_by_phase.vision_ms, 120);
    assert.equal(rep.totals_by_phase.verify_ms, 450);
    assert.equal(rep.totals_by_phase.render_ms, 980);
    assert.ok(fs.existsSync(path.join(tmpDir, "benchmark.json")));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("runUnifiedEditorialBeamSearch flags honest shortage when core slot has only contradictory clips", () => {
  const res = runUnifiedEditorialBeamSearch({
    slots: [
      {
        pillar: "penutup",
        isPriorityHeroSlot: true,
        isCorePillar: true,
      },
    ],
    scoredMatrix: [
      [
        {
          unitId: 1,
          videoId: 0,
          binKey: "0:0",
          startSec: 0,
          durationSec: 3,
          score: 0.4,
          shotType: "medium",
          isUnusable: false,
          hasProductVisible: true,
          hardContradiction: true,
          unmatchedVisualGap: true,
          unitPillar: "hook",
        },
      ],
    ],
    strictAffiliateGate: true,
    enforceChronological: true,
    videoCount: 1,
    beamWidth: 4,
    topBranch: 4,
  });

  assert.ok(res.unusableFallbackSlots?.includes(0));
});
