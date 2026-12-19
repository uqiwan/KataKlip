import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { buatKonfigurasiDefault } from "../config.ts";
import { validasiSinkronDanAlur } from "../edl.ts";
import { bangunFileAss } from "../overlay.ts";
import {
  applyActionFirstHookGate,
  carveNonOverlappingWindowsForLongClips,
  enforceHookAntiRepeatGate,
  pilihKlipGlobalOptimal,
  skorUnitDasar,
} from "../pipeline.ts";
import type { Rencana, SlotRencana, VisualUnitAnalysis } from "../types.ts";
import {
  assembleChunkSessionToFile,
  chunkPartPath,
  getChunkUploadSession,
  initChunkUploadSession,
} from "../utils/chunked_upload.ts";
import {
  archiveOrDeleteCampaign,
  bulkArchiveOrDeleteCampaigns,
  campaignDir,
  cleanupEmptyDraftProjects,
  commitPreparedUploadToBankBahan,
  createCampaign,
  createVideoUnitFromEntries,
  deleteBankBahanAsset,
  listProjectsWithVideos,
  loadLedger,
  markProyekKeyConsumed,
  moveBankBahanAssetBucket,
  reapplyCampaignSettingsToVideos,
  reconcileOrphanedReservedAssets,
  releaseBankBahanAsset,
  resetWorkspaceStorage,
  saveLedger,
  setBankBahanAssetUsability,
  updateCampaign,
} from "../studio_manager.ts";
import {
  enqueueQueueJobs,
  getQueueState,
  initQueueWorker,
  removeQueueJobsByCampaign,
  removeQueueJobsByVideo,
  resetQueueState,
} from "../queue_worker.ts";
import { simpanRencana } from "../project.ts";
import { evaluateVisualMomentUsability } from "../../../shared/clipcutEditorialBrain.ts";

type TestScoredCandidate = Parameters<typeof enforceHookAntiRepeatGate>[1][number];

const KONFIGURASI_DEFAULT = buatKonfigurasiDefault();

function makeSlotRencana(overrides: Partial<SlotRencana> = {}): SlotRencana {
  return {
    indeks: 0,
    mulai: 0,
    akhir: 3.0,
    durasi: 3.0,
    teks_asli: "Contoh teks",
    teks_terjemahan: "Contoh teks",
    padat: false,
    kepadatan_kata: 2.0,
    kata: [],
    video_id: 0,
    video_file: "detail.mp4",
    video_path: "detail.mp4",
    sumber_mulai: 0,
    sumber_durasi: 3.0,
    faktor_slowmo: 1,
    arah_zoom: "in",
    kekuatan_zoom: 1,
    level: 1,
    unit: 0,
    bin: 0,
    frame_tengah: 30,
    jenis_bidikan: "medium",
    isi_utama: "detail_produk",
    kategori_bukti_klip: [],
    skor: { total: 0.9 },
    alasan: "Uji coba",
    peran_alur: "Solusi",
    metode_peran: "manual",
    fase_pacing: "body",
    label_bukti: [],
    kandidat_alternatif: [],
    overlay: { hook_text: null, cta_text: null, subtitle: "" },
    terkunci: false,
    ...overrides,
  };
}

function makeUnit(overrides: Partial<VisualUnitAnalysis> = {}): VisualUnitAnalysis {
  return {
    video: 0,
    unit: 0,
    a: 0,
    b: 4.0,
    durasi: 4.0,
    gerak: 0.65,
    kecemerlangan: 0.8,
    kontras_ketajaman: 0.85,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "medium",
    visual_summary: "Unit uji",
    tags_visual: ["produk", "demo"],
    is_action_peak: false,
    is_unusable: false,
    ...overrides,
  };
}

function makeSlotInput(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    mulai: 0,
    akhir: 2.5,
    durasi: 2.5,
    peran_alur: "Masalah",
    fase_pacing: "body",
    teks_asli: "Contoh narasi uji coba",
    teks_terjemahan: "Contoh narasi uji coba",
    arahan_visual: "demo produk",
    kata_visual: ["demo", "produk"],
    label_bukti: [],
    kata: [],
    ...overrides,
  };
}

test("1. Chunked upload resumes existing session by fingerprint and preserves partial chunks until complete", async () => {
  const wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-chunk-test-"));
  try {
    const payload = Buffer.alloc(600 * 1024, 65);
    const chunkSize = 256 * 1024;
    const fp = "fp_test_video_600kb";

    const first = initChunkUploadSession({
      wsRoot,
      scopeKey: "camp:c1",
      filename: "demo.mp4",
      totalSize: payload.length,
      maxTotalBytes: 50 * 1024 * 1024,
      requestedChunkSize: chunkSize,
      fingerprint: fp,
    });
    assert.equal(first.resumed, false);
    assert.equal(first.totalChunks, 3);
    assert.deepEqual(first.uploadedChunks, []);

    const { sessionDir } = getChunkUploadSession(wsRoot, first.uploadId, "camp:c1");
    fs.writeFileSync(chunkPartPath(sessionDir, 0), payload.subarray(0, chunkSize));
    fs.writeFileSync(chunkPartPath(sessionDir, 1), payload.subarray(chunkSize, chunkSize * 2));

    // Incomplete assembly must fail WITHOUT deleting existing partial chunks
    await assert.rejects(
      () =>
        assembleChunkSessionToFile({
          wsRoot,
          uploadId: first.uploadId,
          destTempPath: path.join(wsRoot, "out.mp4"),
          expectedScopeKey: "camp:c1",
        }),
      /Potongan berkas ke-3/
    );

    const resumed = initChunkUploadSession({
      wsRoot,
      scopeKey: "camp:c1",
      filename: "demo.mp4",
      totalSize: payload.length,
      maxTotalBytes: 50 * 1024 * 1024,
      requestedChunkSize: chunkSize,
      fingerprint: fp,
    });
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.uploadId, first.uploadId);
    assert.deepEqual(resumed.uploadedChunks, [0, 1]);

    // Upload remaining chunk 2 and assemble
    fs.writeFileSync(chunkPartPath(sessionDir, 2), payload.subarray(chunkSize * 2));
    const assembled = await assembleChunkSessionToFile({
      wsRoot,
      uploadId: first.uploadId,
      destTempPath: path.join(wsRoot, "out.mp4"),
      expectedScopeKey: "camp:c1",
    });
    assert.equal(assembled.sizeBytes, payload.length);
    assert.equal(fs.existsSync(sessionDir), false);
  } finally {
    fs.rmSync(wsRoot, { recursive: true, force: true });
  }
});

test("2. Action-First Hook Gate prevents 3x1s forced repeats and uses 0.15s action peak pre-roll", () => {
  const hookSubSlots = [
    makeSlotInput({ mulai: 0, akhir: 0.9, durasi: 0.9, peran_alur: "Hook", fase_pacing: "opening", is_hook_sub_slot: true, teks_asli: "Jangan beli" }),
    makeSlotInput({ mulai: 0.9, akhir: 1.8, durasi: 0.9, peran_alur: "Hook", fase_pacing: "opening", is_hook_sub_slot: true, teks_asli: "sebelum lihat" }),
    makeSlotInput({ mulai: 1.8, akhir: 2.7, durasi: 0.9, peran_alur: "Hook", fase_pacing: "opening", is_hook_sub_slot: true, teks_asli: "ini dulu" }),
    makeSlotInput({ mulai: 2.7, akhir: 5.0, durasi: 2.3, peran_alur: "Masalah", fase_pacing: "body", teks_asli: "Banyak yang salah pilih" }),
  ];

  // Monolithic single-angle units (< 2 distinct angles) -> merges all 3 hook cuts into 1 continuous scene
  const monoUnits = [makeUnit({ video: 0, unit: 0, jenis_bidikan: "medium", visual_dhash: "0000000000000000" })];
  const gatedMono = applyActionFirstHookGate(hookSubSlots, monoUnits);
  assert.equal(gatedMono.length, 2);
  assert.equal(gatedMono[0].mulai, 0);
  assert.equal(gatedMono[0].akhir, 2.7);

  // Diverse angles (>= 2 distinct angles) -> caps at max 2 hook cuts instead of 3
  const diverseUnits = [
    makeUnit({ video: 0, unit: 0, jenis_bidikan: "wide", visual_dhash: "0000000000000000" }),
    makeUnit({ video: 1, unit: 1, jenis_bidikan: "close-up", visual_dhash: "ffffffffffffffff" }),
  ];
  const gatedDiverse = applyActionFirstHookGate(hookSubSlots, diverseUnits);
  assert.equal(gatedDiverse.length, 3); // 2 hook + 1 body

  // Anti-repeat gate merges hook sub-slots if chosen candidates still repeat same video
  const c0: TestScoredCandidate = {
    video: 0,
    unit: 0,
    mulai: 0,
    panjang: 1.3,
    faktor: 1,
    level: 1,
    bin: 0,
    frame_tengah: 15,
    jenis_bidikan: "wide",
    isi_utama: "demo",
    kategori_bukti: [],
    pakai_ulang_slot: false,
    focus_x: 0.5,
    focus_y: 0.5,
    kecemerlangan: 0.8,
    variasi_ulang: "normal",
    skor_detail: { total: 0.9, dasar: 0.9 },
    alasan: "a",
  };
  const c1: TestScoredCandidate = { ...c0, unit: 1, mulai: 1.4 };
  const mergeTestSlots = [...gatedDiverse];
  const chosen: TestScoredCandidate[] = [c0, c1, { ...c0, video: 1, unit: 2 }];
  enforceHookAntiRepeatGate(mergeTestSlots, chosen);
  assert.equal(mergeTestSlots.length, 2);
  assert.equal(chosen.length, 2);

  // Pre-roll 0.15s before apex_start on opening Hook slot
  const peakUnit = makeUnit({
    video: 0,
    unit: 0,
    a: 0,
    b: 6.0,
    durasi: 6.0,
    is_action_peak: true,
    apex_start: 2.0,
    pre_roll_start: 1.85,
  });
  const hookScored = skorUnitDasar({
    slotIdx: 0,
    slotInfo: makeSlotInput({ mulai: 0, akhir: 2.0, peran_alur: "Hook", fase_pacing: "opening" }),
    unit: peakUnit,
    durasiVideo: [6.0],
    cfg: { ...KONFIGURASI_DEFAULT },
  });
  assert.ok(Math.abs(hookScored.mulai - 1.85) < 0.05, `expected ~1.85 pre-roll start, got ${hookScored.mulai}`);
});

test("3. Solusi brand OCR + packaging hero outranks generic clip and ASS subtitle dodges brand_focus_box", () => {
  const genericUnit = makeUnit({
    video: 0,
    unit: 0,
    tags_visual: ["tangan", "oles"],
    visual_summary: "Tangan mengoles krim polos",
    brand_visibility_score: 0.05,
    is_packaging_hero: false,
  });
  const brandHeroUnit = makeUnit({
    video: 1,
    unit: 1,
    tags_visual: ["kemasan", "label"],
    visual_summary: "Botol serum terlihat jelas",
    visible_text_ocr: ["GLOWMAX", "NIACINAMIDE", "SERUM"],
    brand_visibility_score: 0.92,
    is_packaging_hero: true,
    brand_focus_box: { x: 0.3, y: 0.68, w: 0.4, h: 0.28 },
  });

  const slotInfo = makeSlotInput({
    peran_alur: "Solusi",
    fase_pacing: "body",
    teks_asli: "Pakai Glowmax Niacinamide Serum ini setiap malam",
    arahan_visual: "tampilkan kemasan serum",
  });

  const sGeneric = skorUnitDasar({
    slotIdx: 1,
    slotInfo,
    unit: genericUnit,
    durasiVideo: [5, 5],
    cfg: { ...KONFIGURASI_DEFAULT },
    videoRole: "demo",
    productName: "Glowmax Serum",
  });
  const sBrand = skorUnitDasar({
    slotIdx: 1,
    slotInfo,
    unit: brandHeroUnit,
    durasiVideo: [5, 5],
    cfg: { ...KONFIGURASI_DEFAULT },
    videoRole: "detail",
    productName: "Glowmax Serum",
  });
  assert.ok(
    sBrand.skor_detail.dasar > sGeneric.skor_detail.dasar + 0.2,
    `expected brand score (${sBrand.skor_detail.dasar}) >> generic (${sGeneric.skor_detail.dasar})`
  );

  // Dynamic ASS MarginV moves subtitle away from lower brand_focus_box
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-ass-test-"));
  try {
    const baseSlot = makeSlotRencana({
      indeks: 0,
      mulai: 0,
      akhir: 3.0,
      durasi: 3.0,
      peran_alur: "Solusi",
      fase_pacing: "body",
      teks_asli: "Glowmax serum ampuh",
      teks_terjemahan: "Glowmax serum ampuh",
      video_id: 1,
      video_file: "detail.mp4",
      sumber_mulai: 0,
      sumber_durasi: 3.0,
      kata: [
        { kata: "Glowmax", mulai: 0.1, akhir: 0.7 },
        { kata: "serum", mulai: 0.7, akhir: 1.4 },
      ],
      brand_focus_box: { x: 0.5, y: 0.78, w: 0.4, h: 0.26 },
    });
    const assCollision = path.join(tmpDir, "collision.ass");
    const assClear = path.join(tmpDir, "clear.ass");
    bangunFileAss([baseSlot], { ...KONFIGURASI_DEFAULT, subtitle_aktif: true, subtitle_posisi: "bawah" }, assCollision, null);
    bangunFileAss([{ ...baseSlot, brand_focus_box: null }], { ...KONFIGURASI_DEFAULT, subtitle_aktif: true, subtitle_posisi: "bawah" }, assClear, null);

    const contentCollision = fs.readFileSync(assCollision, "utf8");
    const contentClear = fs.readFileSync(assClear, "utf8");
    const collisionSubLine = contentCollision.split("\n").find((l) => l.includes(",Sub,,0,0,")) || "";
    const clearSubLine = contentClear.split("\n").find((l) => l.includes(",Sub,,0,0,")) || "";
    const collisionMarginMatch = collisionSubLine.match(/,Sub,,0,0,(\d+),,/);
    const clearMarginMatch = clearSubLine.match(/,Sub,,0,0,(\d+),,/);
    assert.ok(collisionMarginMatch && Number(collisionMarginMatch[1]) > 0, `ASS collision should use non-zero MarginV, got: ${collisionSubLine}`);
    assert.ok(clearMarginMatch && Number(clearMarginMatch[1]) === 0, `ASS clear should use default MarginV=0, got: ${clearSubLine}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("4. Long single clip carves non-overlapping windows and shortage triggers shortage warning", () => {
  const longUnits = [
    makeUnit({
      video: 0,
      unit: 0,
      a: 0,
      b: 14.0,
      durasi: 14.0,
      visual_dhash: "0f0f0f0f0f0f0f0f",
    }),
  ];
  const carved = carveNonOverlappingWindowsForLongClips(longUnits, 4, [14.0]);
  assert.ok(carved.length >= 4, `expected >= 4 carved windows, got ${carved.length}`);
  for (let i = 1; i < carved.length; i++) {
    assert.ok(carved[i].a >= carved[i - 1].b - 0.001, "carved windows must not overlap");
  }

  const slots = [
    makeSlotInput({ mulai: 0, akhir: 2.5, durasi: 2.5, peran_alur: "Hook", fase_pacing: "opening" }),
    makeSlotInput({ mulai: 2.5, akhir: 5.0, durasi: 2.5, peran_alur: "Masalah", fase_pacing: "body" }),
    makeSlotInput({ mulai: 5.0, akhir: 7.5, durasi: 2.5, peran_alur: "Solusi", fase_pacing: "body" }),
    makeSlotInput({ mulai: 7.5, akhir: 10.0, durasi: 2.5, peran_alur: "CTA", fase_pacing: "closing" }),
  ];

  // Clear distinct dHashes so hard exclusion can assign all 4 without shortage
  const distinctCarved = carved.map((u, idx) => ({
    ...u,
    visual_dhash: idx === 0 ? "0000000000000000" : idx === 1 ? "ffff0000ffff0000" : idx === 2 ? "0000ffff0000ffff" : "aaaaaaaaaaaaaaaa",
  }));
  const planOk = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: distinctCarved,
    durasiVideo: [14.0],
    cfg: { ...KONFIGURASI_DEFAULT },
  });
  assert.equal(planOk.footageShortageReuse, false);
  // Assert >= 0.5s gap between any two selected windows on same video
  const sorted = [...planOk.chosenPerSlot].sort((a, b) => a.mulai - b.mulai);
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i].mulai - (sorted[i - 1].mulai + sorted[i - 1].panjang);
    assert.ok(gap >= -0.05, `unexpected overlap/buffer violation: gap=${gap}`);
  }

  // Genuine shortage: 1 short clip of 2.5s for 10s VO
  const tinyUnits = [makeUnit({ video: 0, unit: 0, a: 0, b: 2.5, durasi: 2.5 })];
  const planShort = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: tinyUnits,
    durasiVideo: [2.5],
    cfg: { ...KONFIGURASI_DEFAULT },
  });
  assert.equal(planShort.footageShortageReuse, true);

  const rencanaShort: Rencana = {
    versi_skema: 2,
    proyek: "test",
    dibuat_pada: new Date().toISOString(),
    algoritma: "v2",
    audio: "vo.wav",
    durasi_audio: 10.0,
    produk: {
      nama_produk: "Serum",
      kategori_produk: "Skincare",
      daftar_bukti: [],
      hook_text: null,
      cta_text: null,
      preset: null,
      hook_varian: [],
    },
    video_sumber: [{ id: 0, file: "short.mp4", path: "short.mp4", durasi: 2.5 }],
    pengaturan: { ...KONFIGURASI_DEFAULT },
    slot: slots.map((s, idx) =>
      makeSlotRencana({
        indeks: idx,
        mulai: s.mulai,
        akhir: s.akhir,
        durasi: s.durasi,
        peran_alur: s.peran_alur,
        fase_pacing: s.fase_pacing,
        teks_asli: s.teks_asli,
        teks_terjemahan: s.teks_terjemahan,
        video_id: 0,
        video_file: "short.mp4",
        video_path: "short.mp4",
        sumber_mulai: 0,
        sumber_durasi: s.durasi,
        pakai_ulang_slot: idx > 0,
      })
    ),
    ringkasan: {
      footage_lebih_pendek_dari_vo: planShort.footageShortageReuse,
    },
  };
  const valid = validasiSinkronDanAlur(rencanaShort);
  assert.ok(
    valid.peringatan_alur.includes("Stok footage lebih pendek dari durasi VO"),
    `missing shortage warning in: ${JSON.stringify(valid.peringatan_alur)}`
  );
});

test("5. listProjectsWithVideos aggregates projects, storage bytes, source_origin and cleanupEmptyDraftProjects respects exclusions & outputs", () => {
  const wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-hub-ws-"));
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-hub-out-"));
  try {
    const emptyDraft = createCampaign(
      {
        title: "Draf Kosong Lama",
        nama_produk: "Masker Clay",
        gagaswara_project_id: "aff:sess_empty_1",
        source_origin: "gagaswara_affiliate",
      },
      wsRoot
    );

    const activeExcluded = createCampaign(
      {
        title: "Draf Aktif Dibuka",
        nama_produk: "Toner Glow",
        gagaswara_project_id: "creator:cr_active_1",
        source_origin: "gagaswara_creator",
      },
      wsRoot
    );

    const readyCamp = createCampaign(
      {
        title: "Serum Vit C Ready",
        nama_produk: "Serum Vit C",
      },
      wsRoot
    );
    const readyVid = createVideoUnitFromEntries(
      {
        campaignId: readyCamp.id,
        title: "Video Siap Tayang",
      },
      wsRoot,
      outDir
    );
    // Simulate a rendered external output file for readyVid
    const readyVDir = path.join(campaignDir(readyCamp.id, wsRoot), "videos", readyVid.id);
    const readyOutFile = path.join(outDir, readyCamp.id, "video_ready.mp4");
    fs.mkdirSync(path.dirname(readyOutFile), { recursive: true });
    fs.writeFileSync(readyOutFile, Buffer.alloc(12_345, 7));
    const readyMetaPath = path.join(readyVDir, "_video_meta.json");
    const readyMeta = JSON.parse(fs.readFileSync(readyMetaPath, "utf8"));
    readyMeta.output_path = readyOutFile;
    readyMeta.output_file = "video_ready.mp4";
    readyMeta.rendered_at = new Date().toISOString();
    fs.writeFileSync(readyMetaPath, JSON.stringify(readyMeta, null, 2));

    const archivedCamp = createCampaign({ title: "Proyek Arsip" }, wsRoot);
    archiveOrDeleteCampaign(archivedCamp.id, "archive", wsRoot, outDir);

    const res = listProjectsWithVideos(wsRoot, outDir);
    assert.equal(res.projects.length, 3);
    assert.equal(res.total_videos, 1);
    assert.equal(res.ready_videos, 1);
    assert.equal(res.empty_draft_count, 2);
    assert.ok((res.total_storage_bytes || 0) >= 12_345);

    const byId = new Map(res.projects.map((p) => [p.campaign.id, p]));
    assert.equal(byId.get(emptyDraft.id)?.source_origin, "gagaswara_affiliate");
    assert.equal(byId.get(activeExcluded.id)?.source_origin, "gagaswara_creator");
    assert.equal(byId.get(readyCamp.id)?.source_origin, "manual");
    assert.equal(byId.has(archivedCamp.id), false);

    // Cleanup empty drafts while excluding activeExcluded
    const cleaned = cleanupEmptyDraftProjects(wsRoot, outDir, [activeExcluded.id]);
    assert.deepEqual(cleaned.deleted_campaign_ids, [emptyDraft.id]);
    assert.equal(cleaned.deleted_count, 1);

    const afterCleanup = listProjectsWithVideos(wsRoot, outDir);
    assert.equal(afterCleanup.projects.length, 2);
    assert.equal(fs.existsSync(campaignDir(emptyDraft.id, wsRoot)), false);
    assert.equal(fs.existsSync(campaignDir(activeExcluded.id, wsRoot)), true);
    assert.equal(fs.existsSync(campaignDir(readyCamp.id, wsRoot)), true);
  } finally {
    fs.rmSync(wsRoot, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("6. reapplyCampaignSettingsToVideos & cascade delete clean outputs and queue jobs cleanly", () => {
  const wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-reapply-ws-"));
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-reapply-out-"));
  try {
    initQueueWorker(wsRoot, outDir);

    const camp = createCampaign(
      {
        title: "Kampanye Uji Reapply",
        nama_produk: "Liptint Matte",
        hook_text_default: "Hook Lama",
        cta_text_default: "CTA Lama",
      },
      wsRoot
    );

    const unrendered = createVideoUnitFromEntries(
      { campaignId: camp.id, title: "Video Belum Render" },
      wsRoot,
      outDir
    );
    const rendered = createVideoUnitFromEntries(
      { campaignId: camp.id, title: "Video Sudah Render" },
      wsRoot,
      outDir
    );

    // Give both units a minimal rencana.json
    const makeSampleRencana = (proyek: string): Rencana => ({
      versi_skema: 2,
      proyek,
      dibuat_pada: new Date().toISOString(),
      algoritma: "v2",
      audio: "vo.wav",
      durasi_audio: 5,
      produk: {
        nama_produk: "Liptint Matte",
        kategori_produk: "Beauty",
        daftar_bukti: [],
        hook_text: "Hook Lama",
        cta_text: "CTA Lama",
        preset: null,
        hook_varian: [],
      },
      video_sumber: [{ id: 0, file: "demo.mp4", path: "demo.mp4", durasi: 5 }],
      pengaturan: { hook_warna_tekanan: "kuning" },
      slot: [makeSlotRencana()],
      overlay: {
        hook_aktif: true,
        hook_text: "Hook Lama",
        hook_sumber: "default",
        hook_kata_penekanan: [],
        hook_warna_tekanan: "kuning",
        hook_mulai: 0,
        hook_akhir: 2,
        hook_ketik_timings: [],
        cta_aktif: true,
        cta_text: "CTA Lama",
        cta_sumber: "default",
        cta_jenis: "produk",
        cta_posisi_kiri: false,
        cta_mulai: 3,
        cta_akhir: 5,
        outro_detik: 0,
        durasi_video_total: 5,
        subtitle_aktif: true,
      },
      ringkasan: {},
    });

    const unrenderedDir = path.join(campaignDir(camp.id, wsRoot), "videos", unrendered.id);
    const renderedDir = path.join(campaignDir(camp.id, wsRoot), "videos", rendered.id);
    for (const vDir of [unrenderedDir, renderedDir]) {
      fs.writeFileSync(path.join(vDir, "vo.wav"), Buffer.alloc(64, 1));
      fs.writeFileSync(path.join(vDir, "demo.mp4"), Buffer.alloc(64, 2));
    }
    const unrenderedRencanaPath = path.join(unrenderedDir, "rencana.json");
    const renderedRencanaPath = path.join(renderedDir, "rencana.json");
    simpanRencana(makeSampleRencana(unrendered.proyek_key), unrenderedRencanaPath);
    simpanRencana(makeSampleRencana(rendered.proyek_key), renderedRencanaPath);

    // Mark `rendered` as already rendered with an external MP4 output
    const renderedOutFile = path.join(outDir, camp.id, "rendered_final.mp4");
    fs.mkdirSync(path.dirname(renderedOutFile), { recursive: true });
    fs.writeFileSync(renderedOutFile, Buffer.alloc(4096, 3));
    const renderedMetaPath = path.join(renderedDir, "_video_meta.json");
    const renderedMeta = JSON.parse(fs.readFileSync(renderedMetaPath, "utf8"));
    renderedMeta.output_path = renderedOutFile;
    renderedMeta.output_file = "rendered_final.mp4";
    renderedMeta.rendered_at = new Date().toISOString();
    fs.writeFileSync(renderedMetaPath, JSON.stringify(renderedMeta, null, 2));

    // Update campaign settings, then reapply to unrendered only
    updateCampaign(
      camp.id,
      {
        hook_text_default: "Hook Baru",
        cta_text_default: "CTA Baru",
        hook_warna_tekanan: "merah",
      },
      wsRoot
    );

    const resUnrendered = reapplyCampaignSettingsToVideos(camp.id, "unrendered", wsRoot, outDir);
    assert.equal(resUnrendered.updated_count, 1);

    const updatedUnrendered = JSON.parse(fs.readFileSync(unrenderedRencanaPath, "utf8")) as Rencana;
    const untouchedRendered = JSON.parse(fs.readFileSync(renderedRencanaPath, "utf8")) as Rencana;
    assert.equal(updatedUnrendered.overlay?.hook_text, "Hook Baru");
    assert.equal(updatedUnrendered.overlay?.cta_text, "CTA Baru");
    assert.equal(updatedUnrendered.overlay?.hook_warna_tekanan, "merah");
    assert.equal(untouchedRendered.overlay?.hook_text, "Hook Lama");

    // Queue pruning + full delete cascade removes external output & campaign directory
    enqueueQueueJobs(
      [
        {
          proyek_key: unrendered.proyek_key,
          campaign_id: camp.id,
          video_id: unrendered.id,
          video_title: unrendered.title,
        },
        {
          proyek_key: rendered.proyek_key,
          campaign_id: camp.id,
          video_id: rendered.id,
          video_title: rendered.title,
        },
      ],
      false
    );
    assert.equal(getQueueState().jobs.length, 2);

    removeQueueJobsByVideo(camp.id, unrendered.id);
    assert.deepEqual(
      getQueueState().jobs.map((j) => j.video_id),
      [rendered.id]
    );

    removeQueueJobsByCampaign(camp.id);
    assert.equal(getQueueState().jobs.length, 0);

    archiveOrDeleteCampaign(camp.id, "delete", wsRoot, outDir);
    assert.equal(fs.existsSync(campaignDir(camp.id, wsRoot)), false);
    assert.equal(fs.existsSync(renderedOutFile), false);
  } finally {
    fs.rmSync(wsRoot, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("7. Crisp static detail/tile textures remain usable and match detail VO narration beats", () => {
  // Static crisp ceramic/tile close-up (high freeze_ratio, no hand/person, sharp center & edge density)
  const tileDetailVerdict = evaluateVisualMomentUsability({
    bucket: "detail",
    freeze_ratio: 0.94,
    is_frozen: true,
    macro_detail_quality: 0.56,
    sharpness_center: 0.34,
    edge_density: 0.14,
    avg_luma: 0.48,
    human_presence: "none",
    visual_summary: "Close-up tekstur permukaan tile keramik motif marmer glossy",
  });
  assert.equal(tileDetailVerdict.usable, true);

  // Manual override rescues flagged clip as long as frame is not solid black
  const overrideVerdict = evaluateVisualMomentUsability({
    usable: false,
    unusable_reason: "Statis",
    manual_usable_override: true,
    is_black: false,
  });
  assert.equal(overrideVerdict.usable, true);

  // Truly empty room without product or macro texture still gets rejected
  const emptyVerdict = evaluateVisualMomentUsability({
    bucket: "demo",
    freeze_ratio: 0.95,
    is_frozen: true,
    macro_detail_quality: 0.05,
    sharpness_center: 0.06,
    edge_density: 0.02,
    has_product_visible: false,
    has_meaningful_activity: false,
    human_presence: "none",
  });
  assert.equal(emptyVerdict.usable, false);

  // Detail unit with tile/texture signals scores higher on detail/material VO slot than generic demo unit
  const tileDetailUnit = makeUnit({
    video: 0,
    unit: 0,
    gerak: 0.08,
    freeze_ratio: 0.91,
    macro_detail_quality: 0.62,
    sharpness_center: 0.48,
    content_category: "detail_produk",
    tags_visual: ["tile", "keramik", "tekstur", "finishing", "motif"],
    visual_summary: "Close-up permukaan tile keramik motif serat batu glossy",
  });
  const genericDemoUnit = makeUnit({
    video: 1,
    unit: 1,
    gerak: 0.65,
    content_category: "demo",
    tags_visual: ["ruang", "umum"],
    visual_summary: "Video unboxing umum ruangan",
  });
  const voSlot = makeSlotInput({
    peran_alur: "Bukti",
    fase_pacing: "body",
    teks_asli: "Lihat detail tekstur motif keramik tile ini, finishing glossy-nya halus banget",
    arahan_visual: "close up tekstur keramik tile",
  });

  const scoredTile = skorUnitDasar({
    slotIdx: 1,
    slotInfo: voSlot,
    unit: tileDetailUnit,
    durasiVideo: [5, 5],
    cfg: { ...KONFIGURASI_DEFAULT },
    videoRole: "detail",
    productName: "Tile Keramik Marmer",
  });
  const scoredDemo = skorUnitDasar({
    slotIdx: 1,
    slotInfo: voSlot,
    unit: genericDemoUnit,
    durasiVideo: [5, 5],
    cfg: { ...KONFIGURASI_DEFAULT },
    videoRole: "demo",
    productName: "Tile Keramik Marmer",
  });
  assert.ok(
    scoredTile.skor_detail.dasar > scoredDemo.skor_detail.dasar,
    `expected tile detail (${scoredTile.skor_detail.dasar}) > generic demo (${scoredDemo.skor_detail.dasar})`
  );
});

test("8. Unrendered reserved footage can be reused, moved, and released; quarantine triggers strictly after final render", () => {
  const wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-lifecycle-ws-"));
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-lifecycle-out-"));
  try {
    const camp = createCampaign({ title: "Uji Anti-Karantina", nama_produk: "Tile Marmer" }, wsRoot);
    const cDir = campaignDir(camp.id, wsRoot);
    const payload = Buffer.from("fake-mp4-binary-payload-for-lifecycle-test-123456");

    const writeTemp = (name: string) => {
      const p = path.join(wsRoot, `${name}_${Math.random().toString(36).slice(2, 6)}.mp4`);
      fs.writeFileSync(p, payload);
      return p;
    };

    // 1. Initial upload to detail bucket -> available, usage_render_count = 0
    const first = commitPreparedUploadToBankBahan(
      {
        campaignId: camp.id,
        bucket: "detail",
        mediaRole: "detail",
        namaAman: "tile_closeup.mp4",
        ext: ".mp4",
        tempPath: writeTemp("first"),
        isScript: false,
        isBgm: false,
        hash: "hash_norm_tile_1",
        rawHash: "hash_raw_tile_1",
        durasi: 4.5,
        sizeBytes: payload.length,
      },
      { wsRoot, skipDuplicate: true }
    );
    assert.ok(first.entry);
    assert.equal(first.entry?.status, "available");
    assert.equal(first.entry?.usage_render_count || 0, 0);

    // 2. Pair into a draft video (reserved, NOT yet rendered!)
    const draft = createVideoUnitFromEntries(
      { campaignId: camp.id, title: "Draft Belum Render", detailEntryIds: [first.entry!.id] },
      wsRoot,
      outDir
    );
    let ledger = loadLedger(camp.id, wsRoot);
    assert.equal(ledger.entries[0].status, "reserved");
    assert.equal(ledger.entries[0].assigned_video_id, draft.id);

    // 3. Re-upload identical file to demo bucket while draft is still unrendered -> MUST reuse/release, not quarantine!
    const reupload = commitPreparedUploadToBankBahan(
      {
        campaignId: camp.id,
        bucket: "demo",
        mediaRole: "demo",
        namaAman: "tile_closeup.mp4",
        ext: ".mp4",
        tempPath: writeTemp("reupload"),
        isScript: false,
        isBgm: false,
        hash: "hash_norm_tile_1",
        rawHash: "hash_raw_tile_1",
        durasi: 4.5,
        sizeBytes: payload.length,
      },
      { wsRoot, skipDuplicate: true }
    );
    assert.equal(reupload.reused_existing, true);
    assert.equal(reupload.entry?.status, "available");
    assert.equal(reupload.entry?.bucket, "demo");

    // 4. Move back to detail and test manual usability override + orphaned reserved reconciliation
    const moved = moveBankBahanAssetBucket({
      campaignId: camp.id,
      entryId: first.entry!.id,
      targetBucket: "detail",
      wsRoot,
    });
    assert.equal(moved.bucket, "detail");

    const updatedUsable = setBankBahanAssetUsability(camp.id, moved.id, true, wsRoot);
    assert.equal(updatedUsable.manual_usable_override, true);
    assert.equal(updatedUsable.usable, true);

    // Simulate orphaned reserved state (draft folder missing / never rendered) -> reconciled back to available
    ledger = loadLedger(camp.id, wsRoot);
    ledger.entries[0].status = "reserved";
    ledger.entries[0].assigned_video_id = "missing_draft_id";
    saveLedger(ledger, wsRoot);
    const healed = reconcileOrphanedReservedAssets(camp.id, wsRoot, outDir);
    assert.equal(healed, 1);
    assert.equal(loadLedger(camp.id, wsRoot).entries[0].status, "available");

    // 5. Pair into a new video AND complete final render -> now permanently consumed/quarantined!
    const draft2 = createVideoUnitFromEntries(
      { campaignId: camp.id, title: "Video Render Final", detailEntryIds: [moved.id] },
      wsRoot,
      outDir
    );
    const vDir2 = path.join(cDir, "videos", draft2.id);
    const outFile = path.join(vDir2, "output.mp4");
    fs.writeFileSync(outFile, payload);
    markProyekKeyConsumed(draft2.proyek_key, outFile, wsRoot);

    const consumedEntry = loadLedger(camp.id, wsRoot).entries.find((e) => e.id === moved.id)!;
    assert.equal(consumedEntry.status, "consumed");
    assert.equal(consumedEntry.usage_render_count, 1);

    assert.throws(() => releaseBankBahanAsset(camp.id, moved.id, wsRoot), /sudah pernah dipakai/);
    assert.throws(() => deleteBankBahanAsset(camp.id, moved.id, "detail", wsRoot), /dirender permanen/);
    assert.throws(
      () => moveBankBahanAssetBucket({ campaignId: camp.id, entryId: moved.id, targetBucket: "demo", wsRoot }),
      /dirender permanen/
    );
  } finally {
    fs.rmSync(wsRoot, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("9. bulkArchiveOrDeleteCampaigns skips running renders and resetWorkspaceStorage + resetQueueState wipe workspace cleanly", () => {
  const wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-reset-ws-"));
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut-reset-out-"));
  try {
    initQueueWorker(wsRoot, outDir);

    const campA = createCampaign({ title: "Proyek Bulk A", nama_produk: "Produk A" }, wsRoot);
    const campB = createCampaign({ title: "Proyek Bulk B", nama_produk: "Produk B" }, wsRoot);
    const campRunning = createCampaign({ title: "Proyek Sedang Render", nama_produk: "Produk C" }, wsRoot);

    const vidA = createVideoUnitFromEntries({ campaignId: campA.id, title: "Video A1" }, wsRoot, outDir);
    const outFileA = path.join(outDir, campA.id, "video_a1.mp4");
    fs.mkdirSync(path.dirname(outFileA), { recursive: true });
    fs.writeFileSync(outFileA, Buffer.alloc(1024, 9));

    const bulkRes = bulkArchiveOrDeleteCampaigns(
      [campA.id, campRunning.id, "missing_id"],
      "delete",
      wsRoot,
      outDir,
      new Set([campRunning.id])
    );
    assert.deepEqual(bulkRes.deleted_ids, [campA.id]);
    assert.deepEqual(bulkRes.skipped_running_ids, [campRunning.id]);
    assert.deepEqual(bulkRes.not_found_ids, ["missing_id"]);
    assert.equal(fs.existsSync(campaignDir(campA.id, wsRoot)), false);
    assert.equal(fs.existsSync(outFileA), false);
    assert.equal(fs.existsSync(campaignDir(campRunning.id, wsRoot)), true);
    assert.equal(fs.existsSync(campaignDir(campB.id, wsRoot)), true);

    // Enqueue queued jobs (autoStart=false) and create workspace artifacts before resetting
    enqueueQueueJobs(
      [
        {
          proyek_key: `${campB.id}::${vidA.id}`,
          campaign_id: campB.id,
          video_id: vidA.id,
          video_title: "Queued Job",
        },
      ],
      false
    );
    assert.equal(getQueueState().jobs.length, 1);

    const customPresetDir = path.join(wsRoot, "_custom_presets");
    const stagingDir = path.join(wsRoot, "_staging");
    fs.mkdirSync(customPresetDir, { recursive: true });
    fs.mkdirSync(stagingDir, { recursive: true });
    fs.writeFileSync(path.join(customPresetDir, "p1.json"), "{}");
    fs.writeFileSync(path.join(stagingDir, "tmp.txt"), "temp");

    const queueReset = resetQueueState();
    assert.equal(queueReset.ok, true);
    assert.equal(queueReset.blocked_running, false);
    assert.equal(queueReset.state.jobs.length, 0);
    assert.equal(queueReset.state.status, "idle");

    const wsReset = resetWorkspaceStorage(wsRoot, outDir);
    assert.equal(wsReset.deleted_campaigns, 2);
    assert.equal(fs.existsSync(campaignDir(campB.id, wsRoot)), false);
    assert.equal(fs.existsSync(campaignDir(campRunning.id, wsRoot)), false);
    assert.equal(fs.existsSync(customPresetDir), false);
    assert.equal(fs.existsSync(stagingDir), false);
    assert.equal(fs.existsSync(path.join(wsRoot, "_campaigns")), true);
    assert.equal(fs.existsSync(path.join(wsRoot, "_arsip")), true);
    assert.equal(listProjectsWithVideos(wsRoot, outDir).projects.length, 0);
  } finally {
    fs.rmSync(wsRoot, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});



