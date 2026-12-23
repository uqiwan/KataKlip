import test from "node:test";
import assert from "node:assert/strict";
import {
  assignCameraMotionToSlots,
  pickSlotCameraMotion,
  resolveSlotCameraTransform,
  retentionFxDinonaktifkanDariEnv,
  type CameraMotionType,
  type PitaSkalaMotion,
} from "./clipcutCameraMotion.ts";

type SlotUji = {
  indeks: number;
  peran_alur: string;
  fase_pacing?: string;
  durasi: number;
  jenis_bidikan: string;
  video_id: number;
  scene_class?: string;
  contrast_role?: string;
  camera_motion?: CameraMotionType;
  kekuatan_zoom?: number;
  pita_skala?: PitaSkalaMotion;
  skala_target?: number;
};

function slot(
  indeks: number,
  peran: string,
  extra: Partial<SlotUji> = {}
): SlotUji {
  return {
    indeks,
    peran_alur: peran,
    durasi: 2,
    jenis_bidikan: "medium",
    video_id: 1,
    ...extra,
  };
}

test("dua shot berurutan bidikan+video sama: motion beda dan pita skala lebar vs ketat", () => {
  const hasil = assignCameraMotionToSlots(
    [slot(0, "Solusi"), slot(1, "Solusi"), slot(2, "Solusi")],
    "dynamic",
    "seed-uji"
  );
  for (let i = 1; i < hasil.length; i++) {
    assert.notEqual(
      hasil[i].camera_motion,
      hasil[i - 1].camera_motion,
      `motion slot ${i} tidak boleh sama dengan sebelumnya`
    );
    assert.notEqual(hasil[i].pita_skala, hasil[i - 1].pita_skala);
  }
  const pitas = hasil.map((s) => s.pita_skala);
  assert.ok(pitas.includes("lebar") && pitas.includes("ketat"), `pita=${pitas}`);
  for (const s of hasil) {
    if (s.pita_skala === "lebar") {
      assert.ok(
        (s.skala_target ?? 0) >= 1.0 && (s.skala_target ?? 9) <= 1.04,
        `lebar skala=${s.skala_target}`
      );
    }
    if (s.pita_skala === "ketat") {
      assert.ok(
        (s.skala_target ?? 0) >= 1.12 && (s.skala_target ?? 9) <= 1.2,
        `ketat skala=${s.skala_target}`
      );
    }
  }
});

test("motion sama dilarang berurutan di cabang hook, bukti, dan CTA", () => {
  const hasil = assignCameraMotionToSlots(
    [
      slot(0, "Hook", { fase_pacing: "opening", video_id: 1 }),
      slot(1, "Hook", { fase_pacing: "opening", video_id: 2 }),
      slot(2, "Bukti", { video_id: 3 }),
      slot(3, "Bukti", { video_id: 4 }),
      slot(4, "CTA", { fase_pacing: "closing", video_id: 5 }),
      slot(5, "CTA", { fase_pacing: "closing", video_id: 6 }),
    ],
    "energetic",
    "seed-cabang"
  );
  for (let i = 1; i < hasil.length; i++) {
    assert.notEqual(
      hasil[i].camera_motion,
      hasil[i - 1].camera_motion,
      `slot ${i} (${hasil[i].peran_alur}) mengulang motion sebelumnya`
    );
  }
});

test("static beat muncul tiap 3-4 shot pada preset dynamic dan sebelum CTA", () => {
  const banyak = assignCameraMotionToSlots(
    Array.from({ length: 10 }, (_, i) =>
      slot(i, i === 0 ? "Hook" : "Solusi", {
        fase_pacing: i === 0 ? "opening" : "body",
        video_id: i + 1,
        jenis_bidikan: i % 2 ? "wide" : "medium",
      })
    ),
    "dynamic",
    "seed-beat"
  );
  const beatIdx = banyak
    .map((s, i) => (s.camera_motion === "static" ? i : -1))
    .filter((i) => i >= 0);
  assert.ok(beatIdx.length >= 1, "harus ada static beat");
  assert.ok(beatIdx.every((i) => i > 0 && i < banyak.length - 1));
  for (const i of beatIdx) {
    assert.equal(banyak[i].pita_skala, "statis");
    assert.equal(banyak[i].kekuatan_zoom, 0);
    assert.notEqual(banyak[i - 1].camera_motion, "static");
  }

  const sebelumCta = assignCameraMotionToSlots(
    [
      slot(0, "Hook", { fase_pacing: "opening", video_id: 1 }),
      slot(1, "Solusi", { video_id: 2 }),
      slot(2, "Solusi", { video_id: 3 }),
      slot(3, "CTA", { fase_pacing: "closing", video_id: 4 }),
    ],
    "energetic",
    "seed-cta"
  );
  assert.equal(sebelumCta[2].camera_motion, "static", "beat tepat sebelum CTA");
  assert.notEqual(sebelumCta[3].camera_motion, "static");
});

test("planner deterministik: seed sama hasil sama persis", () => {
  const buat = () => [
    slot(0, "Hook", { fase_pacing: "opening" }),
    slot(1, "Solusi"),
    slot(2, "Bukti"),
    slot(3, "Solusi"),
    slot(4, "CTA", { fase_pacing: "closing" }),
  ];
  const a = assignCameraMotionToSlots(buat(), "dynamic", "seed-tetap");
  const b = assignCameraMotionToSlots(buat(), "dynamic", "seed-tetap");
  assert.deepEqual(a, b);
});

test("Detail close-up tetap ketat dan tidak dilebarkan alternasi run", () => {
  const hasil = assignCameraMotionToSlots(
    [
      slot(0, "Solusi", { jenis_bidikan: "close-up" }),
      slot(1, "Detail", { jenis_bidikan: "close-up", scene_class: "DETAIL" }),
      slot(2, "Detail", { jenis_bidikan: "close-up", scene_class: "DETAIL" }),
      slot(3, "Solusi", { jenis_bidikan: "close-up" }),
    ],
    "dynamic",
    "seed-detail"
  );
  for (const i of [1, 2]) {
    assert.equal(hasil[i].pita_skala, "ketat", `detail slot ${i}`);
    assert.ok((hasil[i].skala_target ?? 0) >= 1.12);
    assert.notEqual(hasil[i].camera_motion, "static");
  }
  for (let i = 1; i < hasil.length; i++) {
    assert.notEqual(hasil[i].camera_motion, hasil[i - 1].camera_motion);
  }
});

test("kill-switch motion_preset=none: planner statis dan ROI punch kalah", () => {
  const hasil = assignCameraMotionToSlots(
    [slot(0, "Hook"), slot(1, "Detail", { scene_class: "DETAIL" })],
    "none",
    "seed-none"
  );
  assert.ok(hasil.every((s) => s.camera_motion === "static" && s.kekuatan_zoom === 0));

  const roi = resolveSlotCameraTransform({
    cameraMotion: "punch_in",
    motionPreset: "none",
    kekuatanZoom: 0.16,
    progress01: 0.9,
    localSec: 1.8,
    slotDuration: 2,
    isPunchInDetail: true,
    hasBrandOrRoiBox: true,
    requiresRoiPunchIn: true,
  });
  assert.equal(roi.zoomScale, 1);
  assert.equal(roi.panOffsetX, 0);
});

test("kill-switch retentionFx mati: perilaku lama tanpa pita/static beat", () => {
  assert.equal(retentionFxDinonaktifkanDariEnv({ KATAKLIP_RETENTION_FX: "0" }), true);
  assert.equal(retentionFxDinonaktifkanDariEnv({ KATAKLIP_RETENTION_FX: "off" }), true);
  assert.equal(retentionFxDinonaktifkanDariEnv({}), false);
  assert.equal(retentionFxDinonaktifkanDariEnv({ KATAKLIP_RETENTION_FX: "1" }), false);

  const hasil = assignCameraMotionToSlots(
    Array.from({ length: 8 }, (_, i) => slot(i, i === 0 ? "Hook" : "Solusi")),
    "dynamic",
    "seed-lama",
    { retentionFx: false }
  );
  assert.ok(hasil.every((s) => s.pita_skala === undefined));
  assert.ok(hasil.every((s) => s.camera_motion !== "static"));
});

test("amplitudo pita dihormati transform: pan lebar 1.03, punch ketat ~1.16, static beat tidak di-ROI", () => {
  const panLebar = resolveSlotCameraTransform({
    cameraMotion: "pan_left",
    motionPreset: "dynamic",
    kekuatanZoom: 0.03,
    progress01: 0.5,
    localSec: 1,
    slotDuration: 2,
  });
  assert.equal(panLebar.zoomScale, 1.03);

  const punchKetat = resolveSlotCameraTransform({
    cameraMotion: "punch_in",
    motionPreset: "dynamic",
    kekuatanZoom: 0.16,
    progress01: 1,
    localSec: 2,
    slotDuration: 2,
  });
  assert.ok(punchKetat.zoomScale >= 1.15 && punchKetat.zoomScale <= 1.18);

  const beat = resolveSlotCameraTransform({
    cameraMotion: "static",
    motionPreset: "dynamic",
    kekuatanZoom: 0,
    progress01: 0.8,
    localSec: 1.6,
    slotDuration: 2,
    hasBrandOrRoiBox: true,
    requiresRoiPunchIn: true,
  });
  assert.equal(beat.zoomScale, 1);
});

test("pickSlotCameraMotion menghormati prevMotion di cabang hook/CTA", () => {
  const hook = pickSlotCameraMotion({
    slotIdx: 0,
    peranAlur: "Hook",
    fasePacing: "opening",
    motionPreset: "dynamic",
    seed: "x",
    prevMotion: "punch_in",
  });
  assert.notEqual(hook.camera_motion, "punch_in");
  const cta = pickSlotCameraMotion({
    slotIdx: 5,
    peranAlur: "CTA",
    fasePacing: "closing",
    motionPreset: "dynamic",
    seed: "x",
    prevMotion: "zoom_in",
  });
  assert.notEqual(cta.camera_motion, "zoom_in");
});
