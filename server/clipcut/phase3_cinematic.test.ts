import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCanvasColorFilterString,
  buildFfmpegPiecewiseSpeedRampPtsExpr,
  computeSlotColorContinuityAdjustments,
  mapSlotTimeWithSpeedRamp,
  resolveSlotCameraTransform,
  resolveSlotSpeedRampProfile,
} from "../../shared/clipcutCameraMotion.ts";
import {
  computeSelectiveDiegeticWindows,
  extractFeedbackKeywords,
  extractVoSilenceWindowsFromSlots,
  resolveApexOrJCutSfxTiming,
  scoreCandidateWithManualFeedback,
  type ManualSwapFeedbackRule,
} from "../../shared/clipcutEditorialBrain.ts";
import { buatKonfigurasiDefault } from "./config.ts";
import {
  amplitudoPitaSkalaEfektif,
  bangunDuckBgmSfxKataKunci,
  bangunJadwalAudioJL,
  hitungJadwalRiser,
  pilihTitikSfxKataKunci,
  volumeSfxAwalEfektif,
} from "./edl.ts";
import type { SlotRencana } from "./types.ts";

test("Dynamic ROI Punch-In pushes zoom +12%..+22% smoothly and keeps focal ROI centered", () => {
  const neutral = resolveSlotCameraTransform({
    cameraMotion: "static",
    motionPreset: "none",
    progress01: 0.75,
    localSec: 1.5,
    slotDuration: 2.0,
    hasBrandOrRoiBox: false,
    requiresRoiPunchIn: false,
  });
  assert.equal(neutral.zoomScale, 1);

  const brandPunch = resolveSlotCameraTransform({
    cameraMotion: "pan_left",
    motionPreset: "dynamic",
    progress01: 0.8,
    localSec: 1.6,
    slotDuration: 2.0,
    hasBrandOrRoiBox: true,
    requiresRoiPunchIn: true,
  });
  assert.ok(brandPunch.zoomScale >= 1.14, `Expected >= 1.14 ROI punch-in zoom, got ${brandPunch.zoomScale}`);
  assert.ok(brandPunch.zoomScale <= 1.24, `Expected reasonable punch-in cap, got ${brandPunch.zoomScale}`);

  const detailPunch = resolveSlotCameraTransform({
    cameraMotion: "zoom_in",
    motionPreset: "dynamic",
    progress01: 0.9,
    localSec: 1.8,
    slotDuration: 2.0,
    isPunchInDetail: true,
  });
  assert.ok(detailPunch.zoomScale >= 1.18 && detailPunch.zoomScale <= 1.25);
});

test("Micro Speed-Ramp preserves exact time conservation src(0)=0 and src(slotDur)=srcDur with slower apex", () => {
  const profile = resolveSlotSpeedRampProfile({
    slotDur: 2.6,
    srcDur: 2.6,
    sumberMulai: 1.0,
    faktorSlowmo: 1.0,
    boomerang: false,
    holdWithPrev: false,
    peranAlur: "Demo",
    jenisBidikan: "action",
    apexTerdeteksi: true,
    apexStart: 1.7,
    apexEnd: 2.6,
    apexPeakT: 2.1,
  });

  assert.equal(profile.enabled, true);
  assert.ok(profile.w2 < profile.w1 && profile.w2 < profile.w3);

  const atZero = mapSlotTimeWithSpeedRamp(profile, 0);
  const atMid = mapSlotTimeWithSpeedRamp(profile, profile.a1 * profile.slotDur + 0.25);
  const atEnd = mapSlotTimeWithSpeedRamp(profile, profile.slotDur);

  assert.ok(Math.abs(atZero.srcOffset - 0) < 1e-4, `Expected src(0)=0, got ${atZero.srcOffset}`);
  assert.ok(
    Math.abs(atEnd.srcOffset - profile.srcDur) < 1e-3,
    `Expected src(slotDur)=${profile.srcDur}, got ${atEnd.srcOffset}`
  );
  assert.ok(atMid.playbackRate < atZero.playbackRate, "Apex showcase must play slower than entry ramp");

  const expr = buildFfmpegPiecewiseSpeedRampPtsExpr(profile);
  assert.ok(expr && expr.startsWith("setpts=") && expr.includes("(PTS-STARTPTS)*TB"));

  const disabledBoomerang = resolveSlotSpeedRampProfile({
    slotDur: 2.6,
    srcDur: 1.6,
    boomerang: true,
    apexTerdeteksi: true,
  });
  assert.equal(disabledBoomerang.enabled, false);
});

test("Auto-Color & Warmth Continuity Smoothing narrows exposure and temperature jumps softly", () => {
  const slots = [
    { luma_avg: 0.62, warmth_score: 0.14, hold_with_prev: false },
    { luma_avg: 0.34, warmth_score: -0.14, hold_with_prev: false },
    { luma_avg: 0.60, warmth_score: 0.12, hold_with_prev: false },
  ];
  const adj = computeSlotColorContinuityAdjustments(slots);
  assert.equal(adj.length, 3);
  // Dark & cool middle clip is gently brightened & warmed toward neighbors
  assert.ok(adj[1].lumaDelta > 0.02 && adj[1].lumaDelta <= 0.075, `Got lumaDelta=${adj[1].lumaDelta}`);
  assert.ok(adj[1].warmthDelta > 0.015 && adj[1].warmthDelta <= 0.06, `Got warmthDelta=${adj[1].warmthDelta}`);

  const warmFilter = buildCanvasColorFilterString({
    colorLook: "natural_crisp",
    lumaDelta: adj[1].lumaDelta,
    warmthDelta: adj[1].warmthDelta,
  });
  assert.ok(warmFilter.includes("brightness(") && warmFilter.includes("sepia("));

  const coolFilter = buildCanvasColorFilterString({
    colorLook: "natural_crisp",
    lumaDelta: -0.04,
    warmthDelta: -0.035,
  });
  assert.ok(coolFilter.includes("hue-rotate("));
});

test("Audio Engineering locks transition SFX to entry apex or 80-120ms J-Cut anticipation and swells ASMR inside VO silence", () => {
  const apexLocked = resolveApexOrJCutSfxTiming({
    cutTime: 3.0,
    slotDur: 2.2,
    sumberMulai: 1.0,
    sumberDurasi: 2.2,
    faktorSlowmo: 1.0,
    apexPeakT: 1.25,
    transitionIn: "hard_cut",
    sfxAdvanceSec: 0.02,
  });
  assert.equal(apexLocked.mode, "apex_locked");
  assert.ok(Math.abs(apexLocked.timeSec - 3.23) < 0.02, `Expected ~3.23s, got ${apexLocked.timeSec}`);

  const jCutAntic = resolveApexOrJCutSfxTiming({
    cutTime: 3.0,
    slotDur: 2.2,
    sumberMulai: 0,
    sumberDurasi: 2.2,
    apexPeakT: 1.8, // late in slot, not entry
    transitionIn: "j_cut",
  });
  assert.equal(jCutAntic.mode, "j_cut_anticipation");
  assert.ok(jCutAntic.timeSec >= 2.88 && jCutAntic.timeSec <= 2.92);

  const slotsForVo = [
    {
      mulai: 0,
      akhir: 2.0,
      kata: [
        { kata: "Lihat", mulai: 0.05, akhir: 0.45 },
        { kata: "klik", mulai: 0.5, akhir: 0.85 },
        // Silence breath window at 0.85..1.45
        { kata: "rapi", mulai: 1.45, akhir: 1.95 },
      ],
    },
  ];
  const voSilences = extractVoSilenceWindowsFromSlots(slotsForVo, 2.0, 0.11);
  assert.ok(voSilences.some((w) => w.start >= 0.8 && w.end <= 1.5 && w.end - w.start >= 0.5));

  const wins = computeSelectiveDiegeticWindows({
    slotOutStart: 0,
    slotOutEnd: 2.0,
    sumberMulai: 0,
    sumberDurasi: 2.0,
    faktorSlowmo: 1.0,
    apexStart: 0.9,
    apexEnd: 1.4,
    baseDiegeticGain: 0.22,
    voSilences,
    hasVo: true,
  });
  assert.ok(wins.length >= 1);
  assert.equal(wins[0].kind, "asmr_apex");
  assert.ok(wins[0].gain >= 0.16 && wins[0].gain <= 0.25);

  const cfg = buatKonfigurasiDefault();
  cfg.bisukan_audio_footage = false;
  cfg.diegetic_audio_aktif = true;
  const mockEdlSlot = {
    indeks: 0,
    mulai: 0,
    akhir: 2.0,
    durasi: 2.0,
    teks_asli: "Lihat klik rapi",
    teks_terjemahan: "Lihat klik rapi",
    padat: false,
    kata: slotsForVo[0].kata,
    video_id: 1,
    video_file: "demo.mp4",
    video_path: "/tmp/demo.mp4",
    sumber_mulai: 0,
    sumber_durasi: 2.0,
    faktor_slowmo: 1,
    arah_zoom: "in",
    kekuatan_zoom: 0.04,
    jenis_bidikan: "action",
    isi_utama: "klik pengunci",
    peran_alur: "Demo",
    alasan: "test",
    label_bukti: [],
    terkunci: false,
    diegetic_audio_aktif: true,
    diegetic_gain: 0.21,
    apex_terdeteksi: true,
    apex_start: 0.9,
    apex_end: 1.4,
  } as unknown as SlotRencana;

  const audioSchedule = bangunJadwalAudioJL([mockEdlSlot], cfg, 2.0);
  assert.ok(audioSchedule.some((item) => item.asmrWindows && item.asmrWindows.length > 0));
});

test("Manual Swap Feedback boosts preferred clip/tags and penalizes rejected clip on similar clauses", () => {
  const kws = extractFeedbackKeywords("Bahannya lembut banget dan langsung meresap di kulit");
  assert.ok(kws.includes("lembut") && kws.includes("meresap"));

  const rules: ManualSwapFeedbackRule[] = [
    {
      id: "r1",
      created_at: new Date().toISOString(),
      peran_alur: "Demo",
      clause_keywords: kws,
      rejected_video_id: 10,
      rejected_video_file: "botol_jauh.mp4",
      preferred_video_id: 22,
      preferred_video_file: "tekstur_serum.mp4",
      preferred_tags: ["tekstur", "meresap"],
      preferred_shot_type: "close_up",
      weight: 1.0,
    },
  ];

  const preferredScore = scoreCandidateWithManualFeedback({
    rules,
    clauseText: "Tekstur lembut cepat meresap tanpa lengket",
    peranAlur: "Demo",
    candidateVideoId: 22,
    candidateVideoFile: "tekstur_serum.mp4",
    candidateTags: ["tekstur", "meresap"],
    candidateShotType: "close_up",
  });
  const rejectedScore = scoreCandidateWithManualFeedback({
    rules,
    clauseText: "Tekstur lembut cepat meresap tanpa lengket",
    peranAlur: "Demo",
    candidateVideoId: 10,
    candidateVideoFile: "botol_jauh.mp4",
    candidateTags: ["kemasan"],
    candidateShotType: "wide",
  });

  assert.ok(preferredScore.delta > 0.12, `Expected strong positive delta, got ${preferredScore.delta}`);
  assert.ok(rejectedScore.delta < -0.08, `Expected negative delta for rejected clip, got ${rejectedScore.delta}`);
});


test("SFX kata kunci: proof callout + kata bukti, cap 6, jeda min 1.2 dtk, volume pelan, kill-switch", () => {
  const slots = [
    {
      mulai: 2,
      akhir: 4,
      peran_alur: "Bukti",
      label_bukti: ["jahitan"],
      kata: [
        { kata: "Jahitannya", mulai: 2.1, akhir: 2.5 },
        { kata: "jahitan", mulai: 2.6, akhir: 3.0 },
      ],
    },
    {
      mulai: 8,
      akhir: 10,
      peran_alur: "Detail",
      label_bukti: ["tekstur"],
      kata: [{ kata: "tekstur", mulai: 8.4, akhir: 8.8 }],
    },
  ] as unknown as SlotRencana[];
  const titik = pilihTitikSfxKataKunci({
    proofCallouts: [
      { mulai: 1.0, akhir: 2.0, teks: "BUKTI", peran: "Bukti" },
      { mulai: 1.5, akhir: 2.5, teks: "RAPAT", peran: "Bukti" },
      { mulai: 5.0, akhir: 6.0, teks: "KUAT", peran: "Bukti" },
      { mulai: 6.0, akhir: 7.0, teks: "AWET", peran: "Bukti" },
      { mulai: 9.0, akhir: 10.0, teks: "HALUS", peran: "Detail" },
      { mulai: 12.0, akhir: 13.0, teks: "RINGAN", peran: "Bukti" },
      { mulai: 14.0, akhir: 15.0, teks: "ADEM", peran: "Bukti" },
      { mulai: 16.0, akhir: 17.0, teks: "NYAMAN", peran: "Bukti" },
      { mulai: 18.0, akhir: 19.0, teks: "PAS", peran: "CTA" },
    ],
    slots,
    durTotalVideo: 20,
    sfxAktif: true,
    retentionFx: true,
  });
  assert.ok(titik.length <= 6, `cap 6, dapat ${titik.length}`);
  assert.ok(titik.length >= 4);
  for (let i = 1; i < titik.length; i++) {
    assert.ok(titik[i].waktu - titik[i - 1].waktu >= 1.2, "jeda minimum 1.2 dtk");
  }
  for (const t of titik) {
    assert.ok(t.volume >= 0.18 && t.volume <= 0.25, `volume pelan ${t.volume}`);
  }
  // Deterministik
  const ulang = pilihTitikSfxKataKunci({
    proofCallouts: [{ mulai: 5.0, akhir: 6.0, teks: "KUAT", peran: "Bukti" }],
    slots,
    durTotalVideo: 20,
    sfxAktif: true,
    retentionFx: true,
  });
  assert.ok(ulang.some((t) => t.sumber === "kata_bukti"));

  // Kill-switch: sfx_aktif=false dan retentionFx=false sama-sama kosong.
  assert.deepEqual(
    pilihTitikSfxKataKunci({ proofCallouts: [{ mulai: 5 }], slots, durTotalVideo: 20, sfxAktif: false }),
    []
  );
  assert.deepEqual(
    pilihTitikSfxKataKunci({
      proofCallouts: [{ mulai: 5 }],
      slots,
      durTotalVideo: 20,
      sfxAktif: true,
      retentionFx: false,
    }),
    []
  );

  // Ducking BGM deterministik di jendela SFX.
  const duck = bangunDuckBgmSfxKataKunci([{ waktu: 5, volume: 0.22, sumber: "proof_callout" }]);
  assert.ok(duck.includes("volume=0.600:enable='between(t,4.980,5.300)'"), duck);
  assert.equal(bangunDuckBgmSfxKataKunci([]), "");
});

test("Riser berakhir tepat di climax, volume sfx_awal di-cap 0.3, amplitudo pita dikenali", () => {
  assert.deepEqual(hitungJadwalRiser(5, 0.65), { mulai: 4.35, trimMulai: 0 });
  assert.deepEqual(hitungJadwalRiser(1.2, 2), { mulai: 0, trimMulai: 0.8 });
  assert.equal(volumeSfxAwalEfektif(0.9), 0.3);
  assert.equal(volumeSfxAwalEfektif(0.2), 0.2);
  assert.equal(buatKonfigurasiDefault().volume_sfx_awal, 0.3);
  assert.equal(amplitudoPitaSkalaEfektif(0.03), 0.03);
  assert.equal(amplitudoPitaSkalaEfektif(0.16), 0.16);
  assert.equal(amplitudoPitaSkalaEfektif(0.08), null);
  assert.equal(amplitudoPitaSkalaEfektif(0), null);
});
