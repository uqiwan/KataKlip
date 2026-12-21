import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buatKonfigurasiDefault, inferRecommendedFootageMode } from "./config.ts";
import { pilihKlipGlobalOptimal, skorUnitDasar } from "./pipeline.ts";
import {
  autoPairVideos,
  campaignDir,
  createCampaign,
  loadCampaignConfig,
  loadLedger,
  moveBankBahanAssetBucket,
  previewAutoPair,
  saveLedger,
} from "./studio_manager.ts";
import type { AssetBucket, LedgerEntry, MediaRole, VisualUnitAnalysis } from "./types.ts";

function makeTempWorkspace(): { ws: string; out: string; cleanup: () => void } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut_batch_mode_"));
  const ws = path.join(root, "ws");
  const out = path.join(root, "out");
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(out, { recursive: true });
  return {
    ws,
    out,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

function seedLedgerAsset(params: {
  campaignId: string;
  wsRoot: string;
  id: string;
  filename: string;
  bucket: AssetBucket;
  media_role?: MediaRole;
  durasi: number;
}): LedgerEntry {
  const cDir = campaignDir(params.campaignId, params.wsRoot);
  const bucketDir = path.join(cDir, "_bank_bahan", params.bucket);
  fs.mkdirSync(bucketDir, { recursive: true });
  const filePath = path.join(bucketDir, params.filename);
  fs.writeFileSync(filePath, `dummy-${params.id}`, "utf8");
  return {
    id: params.id,
    sha256: `sha_${params.id}`,
    filename: params.filename,
    bucket: params.bucket,
    ...(params.media_role ? { media_role: params.media_role } : {}),
    status: "available",
    durasi: params.durasi,
    size_bytes: 2048,
    script_file: null,
    assigned_video_id: null,
    added_at: new Date().toISOString(),
  };
}

test("inferRecommendedFootageMode distinguishes wearable/large products vs small handheld products", () => {
  assert.equal(inferRecommendedFootageMode("Celana Cargo Jumbo"), "multi_demo_detail");
  assert.equal(inferRecommendedFootageMode("Fashion Pria"), "multi_demo_detail");
  assert.equal(inferRecommendedFootageMode("Gamis Syari Wanita"), "multi_demo_detail");
  assert.equal(inferRecommendedFootageMode("Buku Anak Interaktif"), "single_per_video");
  assert.equal(inferRecommendedFootageMode("Power Bank 20000mAh"), "single_per_video");
  assert.equal(inferRecommendedFootageMode("Skincare Serum Vitamin C"), "single_per_video");
});

test("balanced multi_demo_detail batch pairing allocates 1 Demo + 1 Detail to every script first", () => {
  const { ws, cleanup } = makeTempWorkspace();
  try {
    const camp = createCampaign(
      { title: "Batch Celana", nama_produk: "Celana Cargo", footage_mode: "multi_demo_detail" },
      ws
    );
    const ledger = loadLedger(camp.id, ws);
    for (let i = 1; i <= 5; i++) {
      ledger.entries.push(
        seedLedgerAsset({
          campaignId: camp.id,
          wsRoot: ws,
          id: `vo_${i}`,
          filename: `skrip_0${i}.wav`,
          bucket: "vo",
          durasi: 20,
        }),
        seedLedgerAsset({
          campaignId: camp.id,
          wsRoot: ws,
          id: `demo_${i}`,
          filename: `demo_0${i}.mp4`,
          bucket: "demo",
          media_role: "demo",
          durasi: 12,
        }),
        seedLedgerAsset({
          campaignId: camp.id,
          wsRoot: ws,
          id: `detail_${i}`,
          filename: `detail_0${i}.mp4`,
          bucket: "detail",
          media_role: "detail",
          durasi: 10,
        })
      );
    }
    saveLedger(ledger, ws);

    const preview = previewAutoPair({ campaignId: camp.id }, ws);
    assert.equal(preview.footage_mode, "multi_demo_detail");
    assert.equal(preview.ringkasan.akan_dibuat, 5);
    assert.equal(preview.sisa_vo_kurang.length, 0);
    assert.equal(preview.ringkasan.virtual_punch_in_count, 0);

    for (const item of preview.siap_dibuat) {
      assert.equal(item.demo.length, 1);
      assert.equal(item.detail.length, 1);
      assert.equal(item.pairing_strategy, "balanced_demo_detail");
      assert.equal(item.virtual_punch_in_detail, false);
    }
  } finally {
    cleanup();
  }
});

test("imbalanced multi_demo_detail (7 Demo + 3 Detail for 5 VOs) enforces strict dual-footage pairing without faking detail via Demo zoom", () => {
  const { ws, cleanup } = makeTempWorkspace();
  try {
    const camp = createCampaign(
      {
        title: "Batch Imbalanced",
        nama_produk: "Jaket Denim",
        footage_mode: "multi_demo_detail",
        pairing_policy: "strict_unique",
      },
      ws
    );
    const ledger = loadLedger(camp.id, ws);
    for (let i = 1; i <= 5; i++) {
      ledger.entries.push(
        seedLedgerAsset({
          campaignId: camp.id,
          wsRoot: ws,
          id: `vo_${i}`,
          filename: `vo_0${i}.wav`,
          bucket: "vo",
          durasi: 20,
        })
      );
    }
    for (let i = 1; i <= 7; i++) {
      ledger.entries.push(
        seedLedgerAsset({
          campaignId: camp.id,
          wsRoot: ws,
          id: `demo_${i}`,
          filename: `demo_0${i}.mp4`,
          bucket: "demo",
          media_role: "demo",
          durasi: 15,
        })
      );
    }
    for (let i = 1; i <= 3; i++) {
      ledger.entries.push(
        seedLedgerAsset({
          campaignId: camp.id,
          wsRoot: ws,
          id: `detail_${i}`,
          filename: `detail_0${i}.mp4`,
          bucket: "detail",
          media_role: "detail",
          durasi: 10,
        })
      );
    }
    saveLedger(ledger, ws);

    const preview = previewAutoPair({ campaignId: camp.id }, ws);
    assert.equal(preview.ringkasan.akan_dibuat, 3);
    assert.equal(preview.sisa_vo_kurang.length, 2);
    assert.equal(preview.ringkasan.virtual_punch_in_count, 0);
    assert.ok(preview.preflight_gate?.recommended_actions.includes("switch_single_per_video"));

    for (const item of preview.siap_dibuat) {
      assert.equal(item.pairing_strategy, "balanced_demo_detail");
      assert.equal(item.virtual_punch_in_detail, false);
      assert.ok(item.demo.length >= 1);
      assert.ok(item.detail.length >= 1);
    }

    // 0 Detail in multi_demo_detail triggers Pre-Flight Gate block
    const campMissingDetail = createCampaign(
      { title: "Missing Detail Gate", nama_produk: "Kemeja", footage_mode: "multi_demo_detail" },
      ws
    );
    const lMissing = loadLedger(campMissingDetail.id, ws);
    lMissing.entries.push(
      seedLedgerAsset({
        campaignId: campMissingDetail.id,
        wsRoot: ws,
        id: "vo_miss_1",
        filename: "vo_miss.wav",
        bucket: "vo",
        durasi: 15,
      }),
      seedLedgerAsset({
        campaignId: campMissingDetail.id,
        wsRoot: ws,
        id: "demo_miss_1",
        filename: "demo_miss.mp4",
        bucket: "demo",
        media_role: "demo",
        durasi: 15,
      })
    );
    saveLedger(lMissing, ws);
    const blockedPreview = previewAutoPair({ campaignId: campMissingDetail.id }, ws);
    assert.equal(blockedPreview.preflight_gate?.status, "blocked");
    assert.equal(blockedPreview.preflight_gate?.can_proceed, false);
    assert.ok(blockedPreview.preflight_gate?.recommended_actions.includes("upload_detail"));
    assert.throws(() => autoPairVideos({ campaignId: campMissingDetail.id }, ws, ws), /Detail/i);
  } finally {
    cleanup();
  }
});

test("Gelombang 4: footage tidak dipakai ulang antar-video walau pairing_policy lama share_pool", () => {
  const { ws, out, cleanup } = makeTempWorkspace();
  try {
    const camp = createCampaign(
      {
        title: "Power Bank 1-Shot",
        nama_produk: "Power Bank 20000mAh",
        footage_mode: "single_per_video",
        pairing_policy: "strict_unique",
      },
      ws
    );
    const ledger = loadLedger(camp.id, ws);
    for (let i = 1; i <= 5; i++) {
      ledger.entries.push(
        seedLedgerAsset({
          campaignId: camp.id,
          wsRoot: ws,
          id: `vo_${i}`,
          filename: `pb_vo_0${i}.wav`,
          bucket: "vo",
          durasi: 18,
        })
      );
    }
    const hyb1 = seedLedgerAsset({
      campaignId: camp.id,
      wsRoot: ws,
      id: "hyb_1",
      filename: "master_pb_a.mp4",
      bucket: "umum",
      media_role: "hybrid",
      durasi: 60,
    });
    const hyb2 = seedLedgerAsset({
      campaignId: camp.id,
      wsRoot: ws,
      id: "hyb_2",
      filename: "master_pb_b.mp4",
      bucket: "umum",
      media_role: "hybrid",
      durasi: 60,
    });
    // Renamed copy sharing exact same sha256 as hyb_1 should NOT count as a 3rd unique video
    const hybDup = seedLedgerAsset({
      campaignId: camp.id,
      wsRoot: ws,
      id: "hyb_dup",
      filename: "master_pb_a_copy.mp4",
      bucket: "umum",
      media_role: "hybrid",
      durasi: 60,
    });
    hybDup.sha256 = hyb1.sha256;
    ledger.entries.push(hyb1, hyb2, hybDup);
    saveLedger(ledger, ws);

    // 1. Explicit strict_unique policy: 2 unique videos for 5 VOs => only 2 created, 3 waiting for unique videos
    const strictPreview = previewAutoPair({ campaignId: camp.id }, ws);
    assert.equal(strictPreview.ringkasan.unique_videos_available, 2);
    assert.equal(strictPreview.siap_dibuat.length, 2);
    assert.equal(strictPreview.sisa_vo_kurang.length, 3);
    assert.equal(strictPreview.ringkasan.shared_reuse_count, 0);

    // 2. When 5 distinct demo+detail pairs exist in strict_unique mode, all 5 scripts receive distinct pairs
    const campMulti = createCampaign(
      {
        title: "5 Unik Multi",
        nama_produk: "Gamis",
        footage_mode: "multi_demo_detail",
        pairing_policy: "strict_unique",
      },
      ws
    );
    const ledgerMulti = loadLedger(campMulti.id, ws);
    for (let i = 1; i <= 5; i++) {
      ledgerMulti.entries.push(
        seedLedgerAsset({
          campaignId: campMulti.id,
          wsRoot: ws,
          id: `m_vo_${i}`,
          filename: `vo_m_${i}.wav`,
          bucket: "vo",
          durasi: 15,
        }),
        seedLedgerAsset({
          campaignId: campMulti.id,
          wsRoot: ws,
          id: `m_dem_${i}`,
          filename: `dem_m_${i}.mp4`,
          bucket: "demo",
          media_role: "demo",
          durasi: 12,
        }),
        seedLedgerAsset({
          campaignId: campMulti.id,
          wsRoot: ws,
          id: `m_det_${i}`,
          filename: `det_m_${i}.mp4`,
          bucket: "detail",
          media_role: "detail",
          durasi: 12,
        })
      );
    }
    saveLedger(ledgerMulti, ws);
    const fiveUniqueRes = autoPairVideos({ campaignId: campMulti.id }, ws, out);
    assert.equal(fiveUniqueRes.created.length, 5);
    assert.equal(fiveUniqueRes.preview.sisa_vo_kurang.length, 0);
    const assignedFiles = fiveUniqueRes.created.map((v) =>
      [...v.demo_files, ...v.detail_files, ...v.umum_files].join(",")
    );
    assert.equal(new Set(assignedFiles).size, 5, "All 5 scripts must use 5 different video pairs");

    // 3. Gelombang 4: pairing_policy lama share_pool tidak lagi mengizinkan
    // pakai ulang; 2 footage unik untuk 5 skrip = terblokir dengan pesan jelas.
    const cfgPath = path.join(campaignDir(camp.id, ws), "_project.json");
    const campCfg = loadCampaignConfig(camp.id, ws);
    campCfg.pairing_policy = "share_pool";
    campCfg.larang_pakai_ulang_ketat = false;
    fs.writeFileSync(cfgPath, JSON.stringify(campCfg, null, 2), "utf8");

    const previewShareLama = previewAutoPair({ campaignId: camp.id }, ws);
    assert.equal(previewShareLama.siap_dibuat.length, 2);
    assert.equal(previewShareLama.sisa_vo_kurang.length, 3);
    assert.equal(previewShareLama.ringkasan.shared_reuse_count, 0);
    assert.equal(previewShareLama.preflight_gate?.status, "blocked");
    assert.throws(() => autoPairVideos({ campaignId: camp.id }, ws, out), /tidak dipakai ulang|kurang/i);

    // 4. Default campaign baru strict_unique: 1 pasangan untuk N skrip hanya
    // membuat 1 video, sisanya kekurangan eksplisit (bukan reuse).
    for (const n of [1, 5, 10]) {
      const cShare = createCampaign(
        { title: `Anti Reuse ${n}`, nama_produk: "Jaket", footage_mode: "multi_demo_detail" },
        ws
      );
      assert.equal(cShare.pairing_policy, "strict_unique");
      const lShare = loadLedger(cShare.id, ws);
      for (let i = 1; i <= n; i++) {
        lShare.entries.push(
          seedLedgerAsset({
            campaignId: cShare.id,
            wsRoot: ws,
            id: `sp_${n}_vo_${i}`,
            filename: `vo_${n}_${i}.wav`,
            bucket: "vo",
            durasi: 15,
          })
        );
      }
      lShare.entries.push(
        seedLedgerAsset({
          campaignId: cShare.id,
          wsRoot: ws,
          id: `sp_${n}_dem`,
          filename: `demo_master_${n}.mp4`,
          bucket: "demo",
          media_role: "demo",
          durasi: 30,
        }),
        seedLedgerAsset({
          campaignId: cShare.id,
          wsRoot: ws,
          id: `sp_${n}_det`,
          filename: `detail_master_${n}.mp4`,
          bucket: "detail",
          media_role: "detail",
          durasi: 25,
        })
      );
      saveLedger(lShare, ws);
      const sharePreview = previewAutoPair({ campaignId: cShare.id }, ws);
      assert.equal(sharePreview.siap_dibuat.length, 1, `1 pasangan hanya untuk 1 dari ${n} skrip`);
      assert.equal(sharePreview.sisa_vo_kurang.length, n - 1);
      assert.equal(sharePreview.ringkasan.shared_reuse_count, 0);
      if (n === 1) {
        const shareRes = autoPairVideos({ campaignId: cShare.id }, ws, out);
        assert.equal(shareRes.created.length, 1);
        assert.ok(shareRes.created[0].demo_files.length >= 1 && shareRes.created[0].detail_files.length >= 1);
      }
    }
  } finally {
    cleanup();
  }
});

test("moveBankBahanAssetBucket switches clip role between demo, detail, and hybrid cleanly", () => {
  const { ws, cleanup } = makeTempWorkspace();
  try {
    const camp = createCampaign({ title: "Switch Role", footage_mode: "multi_demo_detail" }, ws);
    const ledger = loadLedger(camp.id, ws);
    ledger.entries.push(
      seedLedgerAsset({
        campaignId: camp.id,
        wsRoot: ws,
        id: "clip_1",
        filename: "produk_clip.mp4",
        bucket: "demo",
        media_role: "demo",
        durasi: 15,
      })
    );
    saveLedger(ledger, ws);

    moveBankBahanAssetBucket({
      campaignId: camp.id,
      entryId: "clip_1",
      targetBucket: "umum",
      targetMediaRole: "hybrid",
      wsRoot: ws,
    });
    let updated = loadLedger(camp.id, ws).entries.find((e) => e.id === "clip_1");
    assert.equal(updated?.bucket, "umum");
    assert.equal(updated?.media_role, "hybrid");

    moveBankBahanAssetBucket({
      campaignId: camp.id,
      entryId: "clip_1",
      targetBucket: "detail",
      targetMediaRole: "detail",
      wsRoot: ws,
    });
    updated = loadLedger(camp.id, ws).entries.find((e) => e.id === "clip_1");
    assert.equal(updated?.bucket, "detail");
    assert.equal(updated?.media_role, "detail");
    assert.equal(loadCampaignConfig(camp.id, ws).footage_mode, "multi_demo_detail");
  } finally {
    cleanup();
  }
});

test("skorUnitDasar slice rotation favors matching timestamp slice and pilihKlipGlobalOptimal assigns punch_in_detail", () => {
  const cfg = buatKonfigurasiDefault();
  const slotInfo = {
    mulai: 3,
    akhir: 5.5,
    fase_pacing: "body",
    arahan_visual: "Close-up detail jahitan dan tekstur kain",
    label_bukti: ["jahitan"],
  };

  const earlyUnit: VisualUnitAnalysis = {
    unit: 0,
    video: 0,
    a: 2,
    b: 10,
    durasi: 8,
    gerak: 0.6,
    gerak_awal: 0.6,
    kontras_ketajaman: 0.72,
    kecemerlangan: 0.6,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "medium",
  };
  const lateUnit: VisualUnitAnalysis = {
    unit: 1,
    video: 0,
    a: 42,
    b: 50,
    durasi: 8,
    gerak: 0.6,
    gerak_awal: 0.6,
    kontras_ketajaman: 0.72,
    kecemerlangan: 0.6,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "medium",
  };

  const scoreEarlyForSlice2 = skorUnitDasar({
    slotIdx: 1,
    slotInfo,
    unit: earlyUnit,
    durasiVideo: [60],
    cfg,
    videoRole: "hybrid",
    sliceIndex: 2,
    sliceTotal: 3,
  });
  const scoreLateForSlice2 = skorUnitDasar({
    slotIdx: 1,
    slotInfo,
    unit: lateUnit,
    durasiVideo: [60],
    cfg,
    videoRole: "hybrid",
    sliceIndex: 2,
    sliceTotal: 3,
  });

  assert.ok(
    scoreLateForSlice2.skor_detail.total > scoreEarlyForSlice2.skor_detail.total,
    "Late segment should score significantly higher when script uses slice 2/3"
  );

  const { chosenPerSlot } = pilihKlipGlobalOptimal({
    slots: [
      { mulai: 0, akhir: 2.5, fase_pacing: "opening", arahan_visual: "Model pakai produk", label_bukti: [] },
      slotInfo,
    ],
    analyzedUnits: [earlyUnit, lateUnit],
    durasiVideo: [60],
    cfg,
    videoRoles: ["hybrid"],
    sliceIndex: 2,
    sliceTotal: 3,
    virtualPunchInEnabled: true,
  });

  assert.equal(chosenPerSlot[0].variasi_ulang, "normal");
  assert.equal(chosenPerSlot[1].variasi_ulang, "zoom_ketat");
});

test("previewAutoPair blocks rendering until uploaded footage matches script quota in single_per_video and multi_demo_detail modes", () => {
  const { ws, cleanup } = makeTempWorkspace();
  try {
    // Case 1: single_per_video with 5 scripts/VOs and only 1 footage clip -> BLOCKED
    const campSingle = createCampaign(
      {
        title: "Quota Single",
        nama_produk: "Buku Anak",
        footage_mode: "single_per_video",
        pairing_policy: "strict_unique",
      },
      ws
    );
    const lSingle = loadLedger(campSingle.id, ws);
    for (let i = 1; i <= 5; i++) {
      lSingle.entries.push(
        seedLedgerAsset({
          campaignId: campSingle.id,
          wsRoot: ws,
          id: `svo_${i}`,
          filename: `skrip_0${i}.wav`,
          bucket: "vo",
          durasi: 18,
        })
      );
    }
    lSingle.entries.push(
      seedLedgerAsset({
        campaignId: campSingle.id,
        wsRoot: ws,
        id: "sclip_1",
        filename: "clip_01.mp4",
        bucket: "umum",
        media_role: "hybrid",
        durasi: 22,
      })
    );
    saveLedger(lSingle, ws);

    const blockedSingle = previewAutoPair({ campaignId: campSingle.id, footageMode: "single_per_video" }, ws);
    assert.equal(blockedSingle.preflight_gate?.status, "blocked");
    assert.equal(blockedSingle.preflight_gate?.can_proceed, false);

    // Add 4 more clips so total = 5 clips for 5 scripts -> READY/CAN PROCEED
    for (let i = 2; i <= 5; i++) {
      lSingle.entries.push(
        seedLedgerAsset({
          campaignId: campSingle.id,
          wsRoot: ws,
          id: `sclip_${i}`,
          filename: `clip_0${i}.mp4`,
          bucket: "umum",
          media_role: "hybrid",
          durasi: 22,
        })
      );
    }
    saveLedger(lSingle, ws);
    const readySingle = previewAutoPair({ campaignId: campSingle.id, footageMode: "single_per_video" }, ws);
    assert.notEqual(readySingle.preflight_gate?.status, "blocked");
    assert.equal(readySingle.preflight_gate?.can_proceed, true);

    // Case 2: multi_demo_detail with 5 scripts/VOs and 5 demo + 3 detail -> BLOCKED until 5 demo + 5 detail
    const campDual = createCampaign(
      {
        title: "Quota Dual",
        nama_produk: "Celana Formal",
        footage_mode: "multi_demo_detail",
        pairing_policy: "strict_unique",
      },
      ws
    );
    const lDual = loadLedger(campDual.id, ws);
    for (let i = 1; i <= 5; i++) {
      lDual.entries.push(
        seedLedgerAsset({
          campaignId: campDual.id,
          wsRoot: ws,
          id: `dvo_${i}`,
          filename: `skrip_0${i}.wav`,
          bucket: "vo",
          durasi: 18,
        }),
        seedLedgerAsset({
          campaignId: campDual.id,
          wsRoot: ws,
          id: `ddemo_${i}`,
          filename: `demo_0${i}.mp4`,
          bucket: "demo",
          media_role: "demo",
          durasi: 12,
        })
      );
      if (i <= 3) {
        lDual.entries.push(
          seedLedgerAsset({
            campaignId: campDual.id,
            wsRoot: ws,
            id: `ddetail_${i}`,
            filename: `detail_0${i}.mp4`,
            bucket: "detail",
            media_role: "detail",
            durasi: 10,
          })
        );
      }
    }
    saveLedger(lDual, ws);

    const blockedDual = previewAutoPair({ campaignId: campDual.id, footageMode: "multi_demo_detail" }, ws);
    assert.equal(blockedDual.preflight_gate?.status, "blocked");
    assert.equal(blockedDual.preflight_gate?.can_proceed, false);
  } finally {
    cleanup();
  }
});

test("previewAutoPair does not emit false missing Demo/Detail block when all scripts are paired/consumed", () => {
  const { ws, cleanup } = makeTempWorkspace();
  try {
    const campDone = createCampaign(
      { title: "Done Multi", nama_produk: "Jaket", footage_mode: "multi_demo_detail" },
      ws
    );
    const lDone = loadLedger(campDone.id, ws);
    const voDone = seedLedgerAsset({
      campaignId: campDone.id,
      wsRoot: ws,
      id: "done_vo_1",
      filename: "done_01.wav",
      bucket: "vo",
      durasi: 15,
    });
    voDone.status = "consumed";
    const demDone = seedLedgerAsset({
      campaignId: campDone.id,
      wsRoot: ws,
      id: "done_dem_1",
      filename: "VID_done_demo.mp4",
      bucket: "demo",
      media_role: "demo",
      durasi: 30,
    });
    demDone.status = "consumed";
    const detDone = seedLedgerAsset({
      campaignId: campDone.id,
      wsRoot: ws,
      id: "done_det_1",
      filename: "VID_done_detail.mp4",
      bucket: "detail",
      media_role: "detail",
      durasi: 30,
    });
    detDone.status = "consumed";
    lDone.entries.push(voDone, demDone, detDone);
    saveLedger(lDone, ws);

    const preview = previewAutoPair({ campaignId: campDone.id, footageMode: "multi_demo_detail" }, ws);
    assert.notEqual(preview.preflight_gate?.status, "blocked");
    assert.equal(preview.preflight_gate?.blocking_issues.length ?? 0, 0);
    assert.equal(preview.dual_footage_valid, true);
  } finally {
    cleanup();
  }
});

test("single_per_video with 5 scripts and 5 footage pairs 5 distinct videos and maksVideo=1 never starves the other 4 scripts", () => {
  const { ws, cleanup } = makeTempWorkspace();
  try {
    const camp = createCampaign(
      { title: "Five Batch", nama_produk: "Tas Kulit", footage_mode: "single_per_video" },
      ws
    );
    const l = loadLedger(camp.id, ws);
    for (let i = 1; i <= 5; i++) {
      l.entries.push(
        seedLedgerAsset({
          campaignId: camp.id,
          wsRoot: ws,
          id: `vo5_${i}`,
          filename: `vo_${i}.wav`,
          bucket: "vo",
          durasi: 15,
        })
      );
      l.entries.push(
        seedLedgerAsset({
          campaignId: camp.id,
          wsRoot: ws,
          id: `clip5_${i}`,
          filename: `VID_clip_${i}.mp4`,
          bucket: "umum",
          media_role: "hybrid",
          durasi: 20,
        })
      );
    }
    saveLedger(l, ws);

    const fullPreview = previewAutoPair({ campaignId: camp.id, footageMode: "single_per_video" }, ws);
    assert.equal(fullPreview.siap_dibuat.length, 5);
    assert.equal(fullPreview.sisa_vo_kurang.length, 0);
    const usedIds = new Set(
      fullPreview.siap_dibuat.flatMap((it) => [...it.detail, ...it.demo, ...it.umum].map((e) => e.id))
    );
    assert.equal(usedIds.size, 5);

    const onePreview = previewAutoPair(
      { campaignId: camp.id, footageMode: "single_per_video", maksVideo: 1 },
      ws
    );
    assert.equal(onePreview.siap_dibuat.length, 1);
    const firstClipCount =
      onePreview.siap_dibuat[0].detail.length +
      onePreview.siap_dibuat[0].demo.length +
      onePreview.siap_dibuat[0].umum.length;
    assert.equal(firstClipCount, 1);
  } finally {
    cleanup();
  }
});
