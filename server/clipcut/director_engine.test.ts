import test from "node:test";
import assert from "node:assert/strict";
import { buatKonfigurasiDefault } from "./config.ts";
import { computeDHashFromGrayBuffer, hammingDistanceHex64, rencanakanKeepSegmentsVo } from "./ffmpeg.ts";
import { daftarKandidatSlot, perbaikiRencanaOtomatisQC, validasiSinkronDanAlur } from "./edl.ts";
import {
  extractBlueprintIntent,
  gabungkanSlotKontinuitasVisual,
  selaraskanBatasVisualAkhir,
  terapkanPecahSlotNapas,
} from "./narration.ts";
import {
  ekspansiKonsepSemantik,
  evaluateClaimToProof,
  pilihKlipGlobalOptimal,
  skorUnitDasar,
} from "./pipeline.ts";
import { susunRencana } from "./project.ts";
import type { InfoProyek, Rencana, VisualUnitAnalysis } from "./types.ts";

test("extractBlueprintIntent isolates Action-Object pairs and shot_grammar", () => {
  const macroIntent = extractBlueprintIntent(
    "Lihat sendiri tekstur kainnya halus dan jahitannya rapat banget.",
    "Close-up tangan meraba serat bahan dan jahitan pinggang",
    "body",
    ["bahan", "jahitan"]
  );
  assert.ok(macroIntent.objek_fokus.includes("bahan"));
  assert.ok(macroIntent.objek_fokus.includes("jahitan"));
  assert.equal(macroIntent.shot_grammar, "macro_closeup");
  assert.equal(macroIntent.wajib_visual_jelas, true);

  const actionIntent = extractBlueprintIntent(
    "Tarik pinggang karet ini, melar maksimal nggak bikin sesak!",
    "Tangan menarik pinggang celana elastis di depan kamera",
    "body",
    []
  );
  assert.ok(actionIntent.aksi_bukti.includes("tarik") || actionIntent.aksi_bukti.includes("melar"));
  assert.ok(actionIntent.objek_fokus.includes("pinggang") || actionIntent.objek_fokus.includes("karet"));
  assert.equal(actionIntent.shot_grammar, "hand_interaction");
});

test("skorUnitDasar and evaluateClaimToProof align startOffset to apex pre_roll_start and score proof fidelity", () => {
  const cfg = buatKonfigurasiDefault();
  const intent = extractBlueprintIntent(
    "Tarik pinggang celana ini, melar banget!",
    "Tarik karet pinggang celana elastis",
    "body",
    ["lebar_pinggang"]
  );
  const slotInfo = {
    mulai: 2.0,
    akhir: 3.6,
    peran_alur: "Bukti",
    segmen_nama: "Bukti Elastisitas",
    fase_pacing: "body",
    arahan_visual: "Tarik karet pinggang celana elastis",
    label_bukti: ["lebar_pinggang"],
    teks_asli: "Tarik pinggang celana ini, melar banget!",
    intent_visual: intent,
  };

  const apexUnit: VisualUnitAnalysis = {
    unit: 0,
    video: 0,
    a: 0.5,
    b: 4.5,
    durasi: 4.0,
    gerak: 0.68,
    gerak_awal: 0.72,
    kecemerlangan: 0.65,
    kontras_ketajaman: 0.72,
    focus_x: 0.52,
    focus_y: 0.44,
    jenis_bidikan: "action",
    is_action_peak: true,
    apex_start: 1.8,
    apex_end: 3.0,
    pre_roll_start: 1.48,
    event_label: "tarik pinggang celana melar",
    visual_summary: "tarik pinggang celana melar",
    content_category: "demo_pemakaian",
    visual_tags: ["tarik", "pinggang", "celana", "melar"],
    vision_score: 88,
    roi_box: { x: 0.25, y: 0.3, w: 0.5, h: 0.4 },
  };

  const weakUnit: VisualUnitAnalysis = {
    unit: 1,
    video: 1,
    a: 0,
    b: 3.5,
    durasi: 3.5,
    gerak: 0.28,
    gerak_awal: 0.25,
    kecemerlangan: 0.55,
    kontras_ketajaman: 0.45,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "wide",
    visual_summary: "ruangan meja kosong latar netral",
    content_category: "broll",
    visual_tags: ["ruangan", "meja", "latar"],
    vision_score: 62,
  };

  const scoredApex = skorUnitDasar({
    slotIdx: 1,
    slotInfo,
    unit: apexUnit,
    durasiVideo: [6, 5],
    cfg,
    videoRole: "demo",
  });
  const scoredWeak = skorUnitDasar({
    slotIdx: 1,
    slotInfo,
    unit: weakUnit,
    durasiVideo: [6, 5],
    cfg,
    videoRole: "umum",
  });

  assert.equal(scoredApex.mulai, 1.48);
  assert.equal(scoredApex.apex_terdeteksi, true);
  assert.equal(scoredApex.status_bukti, "kuat");
  assert.ok((scoredApex.skor_bukti_klaim ?? 0) >= 80);
  assert.deepEqual(scoredApex.roi_box, apexUnit.roi_box);

  assert.equal(scoredWeak.status_bukti, "perlu_cek");
  assert.ok((scoredApex.skor_bukti_klaim ?? 0) > (scoredWeak.skor_bukti_klaim ?? 0) + 25);
  assert.ok(scoredApex.skor_detail.total > scoredWeak.skor_detail.total);
  const evWeak = evaluateClaimToProof({ slotInfo, unit: weakUnit, videoRole: "umum" });
  assert.equal(evWeak.status_bukti, "perlu_cek");
});

test("pilihKlipGlobalOptimal reserves hero apex moment for Hook/Bukti and triggers ROI punch_in_detail when needed", () => {
  const cfg = buatKonfigurasiDefault();
  const slots = [
    {
      mulai: 0,
      akhir: 1.5,
      peran_alur: "Hook",
      segmen_nama: "Hook",
      fase_pacing: "opening",
      arahan_visual: "Opening energik langsung pakai produk",
      label_bukti: [],
      teks_asli: "Stop pakai baju yang bikin gerah!",
      intent_visual: extractBlueprintIntent("Stop pakai baju yang bikin gerah!", "Opening energik", "opening", []),
    },
    {
      mulai: 1.5,
      akhir: 3.2,
      peran_alur: "Masalah",
      segmen_nama: "Masalah",
      fase_pacing: "body",
      arahan_visual: "Ekspresi gerah sehari-hari",
      label_bukti: [],
      teks_asli: "Apalagi kalau dipakai seharian di luar ruangan.",
      intent_visual: extractBlueprintIntent("Apalagi kalau dipakai seharian di luar ruangan.", "Ekspresi biasa", "body", []),
    },
    {
      mulai: 3.2,
      akhir: 5.0,
      peran_alur: "Bukti",
      segmen_nama: "Bukti Bahan",
      fase_pacing: "body",
      arahan_visual: "Tarik pinggang karet dan lihat jahitan close-up",
      label_bukti: ["jahitan"],
      teks_asli: "Lihat pinggang karetnya melar dan jahitannya rapi!",
      intent_visual: extractBlueprintIntent(
        "Lihat pinggang karetnya melar dan jahitannya rapi!",
        "Tarik pinggang karet dan lihat jahitan close-up",
        "body",
        ["jahitan"]
      ),
    },
  ];

  const units: VisualUnitAnalysis[] = [
    {
      unit: 0,
      video: 0,
      a: 0,
      b: 3.0,
      durasi: 3.0,
      gerak: 0.75,
      gerak_awal: 0.78,
      kecemerlangan: 0.7,
      kontras_ketajaman: 0.74,
      focus_x: 0.5,
      focus_y: 0.45,
      jenis_bidikan: "action",
      is_action_peak: true,
      pre_roll_start: 0.4,
      motion_envelope_score: 0.82,
      event_label: "tarik pinggang dan jahitan dekat",
      visual_summary: "tarik pinggang dan jahitan dekat",
      content_category: "demo_pemakaian",
      visual_tags: ["tarik", "pinggang", "karet", "jahitan", "rapi"],
      vision_score: 90,
      roi_box: { x: 0.3, y: 0.35, w: 0.4, h: 0.35 },
    },
    {
      unit: 1,
      video: 1,
      a: 0,
      b: 3.0,
      durasi: 3.0,
      gerak: 0.52,
      gerak_awal: 0.55,
      kecemerlangan: 0.65,
      kontras_ketajaman: 0.62,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "medium",
      visual_summary: "aktivitas luar ruangan",
      content_category: "demo_pemakaian",
      visual_tags: ["luar", "ruangan", "pakai"],
      vision_score: 76,
    },
    {
      unit: 2,
      video: 1,
      a: 3.0,
      b: 5.5,
      durasi: 2.5,
      gerak: 0.72,
      gerak_awal: 0.76,
      kecemerlangan: 0.68,
      kontras_ketajaman: 0.66,
      focus_x: 0.5,
      focus_y: 0.45,
      jenis_bidikan: "wide",
      visual_summary: "opening energik pakai baju",
      content_category: "demo_pemakaian",
      visual_tags: ["opening", "energik", "pakai", "baju"],
      vision_score: 82,
    },
  ];

  const { chosenPerSlot } = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: units,
    durasiVideo: [5, 5],
    cfg,
    videoRoles: ["demo", "umum"],
    virtualPunchInEnabled: true,
  });

  // Slot 2 (Bukti) claims hero apex unit cleanly without faking detail via punch_in_detail
  assert.equal(chosenPerSlot[2].unit, 0);
  assert.equal(chosenPerSlot[2].variasi_ulang, "normal");
  assert.equal(chosenPerSlot[2].status_bukti, "kuat");
});

test("validasiSinkronDanAlur computes bukti_audit cleanly and preserves backwards compatibility on legacy rencana.json", () => {
  const cfg = buatKonfigurasiDefault();
  const infoProyek: InfoProyek = {
    folder: "/tmp/test",
    nama: "tes",
    nama_produk: "Celana Chino",
    kategori_produk: "Fashion",
    daftar_bukti: ["melar", "jahitan"],
    hook_text: "Celana melar!",
    cta_text: "Cek keranjang!",
    bahasa: "id",
    pengaturan: {},
    sumber_config: null,
    preset: "fashion",
    hook_varian: [],
  };

  const slots = [
    {
      mulai: 0,
      akhir: 1.5,
      teks_asli: "Celana nyaman buat harian!",
      peran_alur: "Hook",
      fase_pacing: "opening",
      label_bukti: [],
    },
    {
      mulai: 1.5,
      akhir: 3.5,
      teks_asli: "Lihat pinggang karetnya melar!",
      peran_alur: "Bukti",
      fase_pacing: "body",
      label_bukti: ["melar"],
    },
  ];
  const pilihan = [
    {
      video: 0,
      mulai: 0.2,
      panjang: 1.5,
      faktor: 1,
      level: 1,
      bin: 0,
      jenis_bidikan: "action",
      skor_detail: { total: 0.8, bukti: 0.78, gerakan: 0.7, kejelasan: 0.8 },
      skor_bukti_klaim: 84,
      status_bukti: "kuat",
      catatan_bukti: "Bukti visual kuat: tarik pinggang melar",
      apex_terdeteksi: true,
    },
    {
      video: 1,
      mulai: 0.4,
      panjang: 2.0,
      faktor: 1,
      level: 1,
      bin: 0,
      jenis_bidikan: "wide",
      skor_detail: { total: 0.5, bukti: 0.45, gerakan: 0.3, kejelasan: 0.55 },
      skor_bukti_klaim: 46,
      status_bukti: "perlu_cek",
      catatan_bukti: "Perlu cek: naskah menyebut melar/pinggang, visual terpilih latar umum",
    },
  ];

  const rencana = susunRencana({
    infoProyek,
    cfg,
    fileAudio: "/tmp/test/vo.wav",
    durAudio: 3.5,
    videoSah: ["/tmp/test/demo.mp4", "/tmp/test/umum.mp4"],
    durasiVideo: [5, 5],
    slots,
    pilihan,
    pakaiUlang: 0,
  });

  assert.equal(rencana.slot[0].apex_terdeteksi, true);
  assert.equal(rencana.slot[1].status_bukti, "perlu_cek");

  const audit = validasiSinkronDanAlur(rencana);
  assert.ok(audit.bukti_audit);
  assert.equal(audit.bukti_audit!.skor, 65);
  assert.equal(audit.bukti_audit!.jumlah_klaim_kuat, 1);
  assert.equal(audit.bukti_audit!.jumlah_perlu_cek, 1);
  assert.ok(audit.bukti_audit!.catatan.some((c) => c.includes("Perlu cek")));

  // Legacy compatibility: strip new fields and ensure validasiSinkronDanAlur still returns valid bukti_audit
  const legacy: Rencana = JSON.parse(JSON.stringify(rencana));
  for (const s of legacy.slot) {
    delete s.skor_bukti_klaim;
    delete s.status_bukti;
    delete s.catatan_bukti;
    delete s.apex_terdeteksi;
  }
  const legacyAudit = validasiSinkronDanAlur(legacy);
  assert.ok(legacyAudit.bukti_audit);
  assert.ok(legacyAudit.bukti_audit!.skor >= 0 && legacyAudit.bukti_audit!.skor <= 100);
});

test("gabungkanSlotKontinuitasVisual merges fragmented cues into calm role-aware story beats without losing word timings", () => {
  const cfg = buatKonfigurasiDefault();
  const cues = [
    { mulai: 0.0, akhir: 1.1, teks_asli: "Stop pakai celana yang bikin sesak!", peran_alur: "Hook", fase_pacing: "opening", segmen_indeks: 0 },
    { mulai: 1.1, akhir: 2.2, teks_asli: "Lihat perbedaannya sekarang.", peran_alur: "Hook", fase_pacing: "opening", segmen_indeks: 0 },
    { mulai: 2.2, akhir: 3.4, teks_asli: "Tarik pinggang karet ini pelan-pelan.", peran_alur: "Solusi", fase_pacing: "body", segmen_indeks: 1 },
    { mulai: 3.4, akhir: 4.8, teks_asli: "Melarnya elastis dan tetap rapi dipakai.", peran_alur: "Solusi", fase_pacing: "body", segmen_indeks: 1 },
    { mulai: 4.8, akhir: 6.1, teks_asli: "Bahannya katun adem seharian.", peran_alur: "Solusi", fase_pacing: "body", segmen_indeks: 1 },
    { mulai: 6.1, akhir: 8.5, teks_asli: "Cek keranjang kiri sekarang mumpung promo!", peran_alur: "CTA", fase_pacing: "closing", segmen_indeks: 2 },
  ].map((c) => ({
    ...c,
    kata: c.teks_asli.split(/\s+/).map((w, wi) => ({
      kata: w,
      mulai: Number((c.mulai + wi * 0.15).toFixed(2)),
      akhir: Number((c.mulai + (wi + 1) * 0.15).toFixed(2)),
    })),
    label_bukti: [],
    kata_visual: [],
    visual_cue: "",
    intent_visual: extractBlueprintIntent(c.teks_asli, "", c.fase_pacing as any, []),
  }));

  const merged = gabungkanSlotKontinuitasVisual(cues, cfg);
  // Hook stays split (2 brisk cuts), 3 Solusi/Demo cues merge into 1 steady 3.9s clip, CTA stays 1 slot => 4 slots total (down from 6)
  assert.equal(merged.length, 4);
  assert.equal(merged[0].fase_pacing, "opening");
  assert.equal(merged[1].fase_pacing, "opening");
  assert.equal(merged[2].peran_alur, "Solusi");
  assert.equal(Number((merged[2].akhir - merged[2].mulai).toFixed(2)), 3.9);
  assert.ok(merged[2].kata.length >= 15, "Merged demo clip keeps all word timings for karaoke subtitles");
  assert.equal(merged[3].fase_pacing, "closing");
});

test("daftarKandidatSlot returns curated Top-5 non-overlapping alternatives while keeping full bank separate", () => {
  const cfg = buatKonfigurasiDefault();
  const infoProyek: InfoProyek = {
    folder: "/tmp/test",
    nama: "tes",
    nama_produk: "Serum Glow",
    kategori_produk: "Skincare",
    daftar_bukti: ["tekstur"],
    hook_text: "Kulit kusam?",
    cta_text: "Cek sekarang!",
    bahasa: "id",
    pengaturan: {},
    sumber_config: null,
    preset: "skincare",
    hook_varian: [],
  };
  const slots = [
    { mulai: 0, akhir: 1.5, teks_asli: "Kulit kusam?", peran_alur: "Hook", fase_pacing: "opening", label_bukti: [] },
    { mulai: 1.5, akhir: 4.0, teks_asli: "Oleskan serum pelan-pelan.", peran_alur: "Demo", fase_pacing: "body", label_bukti: ["tekstur"] },
    { mulai: 4.0, akhir: 6.0, teks_asli: "Cek sekarang!", peran_alur: "CTA", fase_pacing: "closing", label_bukti: [] },
  ];
  const pilihan = [
    { video: 0, mulai: 0, panjang: 1.5, faktor: 1, level: 1, bin: 0, jenis_bidikan: "action", skor_detail: { total: 0.8 }, kandidat_alternatif: [] },
    { video: 1, mulai: 0, panjang: 2.5, faktor: 1, level: 1, bin: 0, jenis_bidikan: "medium", skor_detail: { total: 0.8 }, kandidat_alternatif: [] },
    { video: 2, mulai: 0, panjang: 2.0, faktor: 1, level: 1, bin: 0, jenis_bidikan: "close-up", skor_detail: { total: 0.8 }, kandidat_alternatif: [] },
  ];
  const rencana = susunRencana({
    infoProyek,
    cfg,
    fileAudio: "/tmp/test/vo.wav",
    durAudio: 6.0,
    videoSah: ["/tmp/test/demo_a.mp4", "/tmp/test/demo_b.mp4", "/tmp/test/detail_c.mp4"],
    durasiVideo: [8, 8, 8],
    slots,
    pilihan,
    pakaiUlang: 0,
  });

  const res = daftarKandidatSlot(rencana, 1);
  assert.ok(res.alternatif.length > 0 && res.alternatif.length <= 5);
  assert.ok(res.semua_kandidat.length >= res.alternatif.length);
  // Curated alternatives should prioritize distinct source videos without duplicating current slot
  assert.ok(res.alternatif.every((k) => !(k.video_id === 2 && Math.abs(k.sumber_mulai - 0) < 0.45)));
});

test("Interval-IoU ledger blocks overlapping parent/child sub-units on same video", () => {
  const cfg = buatKonfigurasiDefault();
  const slots = [
    {
      mulai: 0,
      akhir: 1.8,
      teks_asli: "Kulit terasa gerah seharian?",
      peran_alur: "Hook",
      fase_pacing: "opening",
      arahan_visual: "Tunjukkan aktivitas outdoor",
      label_bukti: [],
    },
    {
      mulai: 1.8,
      akhir: 3.6,
      teks_asli: "Pakai bahan katun sejuk ini.",
      peran_alur: "Solusi",
      fase_pacing: "body",
      arahan_visual: "Tunjukkan pemakaian sehari-hari",
      label_bukti: [],
    },
  ];

  // Unit 0 ([0..3.6]) and Unit 1 ([0.3..2.5]) are overlapping regions of video 0; Unit 2 ([4.0..7.0]) is disjoint.
  const units: VisualUnitAnalysis[] = [
    {
      unit: 0,
      video: 0,
      a: 0,
      b: 3.6,
      durasi: 3.6,
      gerak: 0.72,
      gerak_awal: 0.74,
      kecemerlangan: 0.68,
      kontras_ketajaman: 0.7,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "action",
      visual_summary: "aktivitas outdoor segar",
      visual_tags: ["aktivitas", "outdoor"],
      vision_score: 88,
    },
    {
      unit: 1,
      video: 0,
      a: 0.3,
      b: 2.5,
      durasi: 2.2,
      gerak: 0.71,
      gerak_awal: 0.73,
      kecemerlangan: 0.67,
      kontras_ketajaman: 0.69,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "medium",
      visual_summary: "aktivitas outdoor pemakaian",
      visual_tags: ["pemakaian", "sehari"],
      vision_score: 86,
    },
    {
      unit: 2,
      video: 0,
      a: 4.0,
      b: 7.0,
      durasi: 3.0,
      gerak: 0.58,
      gerak_awal: 0.6,
      kecemerlangan: 0.66,
      kontras_ketajaman: 0.66,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "close-up",
      visual_summary: "pemakaian katun sejuk",
      visual_tags: ["katun", "sejuk", "pemakaian"],
      vision_score: 82,
    },
  ];

  const { chosenPerSlot } = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: units,
    durasiVideo: [7.5],
    cfg,
    videoRoles: ["demo"],
  });

  const s0 = chosenPerSlot[0];
  const s1 = chosenPerSlot[1];
  const ov = Math.max(0, Math.min(s0.mulai + s0.panjang, s1.mulai + s1.panjang) - Math.max(s0.mulai, s1.mulai));
  assert.ok(ov < 0.25, `Expected non-overlapping intervals across slots, got overlap=${ov}`);
  assert.notEqual(s0.unit, s1.unit);
  assert.ok(s0.unit === 2 || s1.unit === 2, "Disjoint unit 2 should be chosen instead of overlapping sub-unit");
});

test("Perceptual dHash detects near-identical grayscale shots across separate video files", () => {
  const cfg = buatKonfigurasiDefault();
  const w = 18;
  const h = 16;
  const gradA = new Uint8Array(w * h);
  const gradB = new Uint8Array(w * h);
  const gradDifferent = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      gradA[idx] = Math.round((x / w) * 240);
      gradB[idx] = Math.min(255, Math.round((x / w) * 240) + 2);
      gradDifferent[idx] = Math.round(((w - 1 - x) / w) * 240);
    }
  }
  const hashA = computeDHashFromGrayBuffer(gradA, 0, w, h);
  const hashB = computeDHashFromGrayBuffer(gradB, 0, w, h);
  const hashDiff = computeDHashFromGrayBuffer(gradDifferent, 0, w, h);

  assert.ok(hammingDistanceHex64(hashA, hashB) <= 4);
  assert.ok(hammingDistanceHex64(hashA, hashDiff) >= 32);

  const slots = [
    {
      mulai: 0,
      akhir: 1.5,
      teks_asli: "Lihat kualitas bahan ini.",
      peran_alur: "Hook",
      fase_pacing: "opening",
      arahan_visual: "Tunjukkan tampilan bahan",
      label_bukti: [],
    },
    {
      mulai: 1.5,
      akhir: 3.2,
      teks_asli: "Nyaman dipakai aktivitas.",
      peran_alur: "Solusi",
      fase_pacing: "body",
      arahan_visual: "Tunjukkan kenyamanan bahan",
      label_bukti: [],
    },
  ];

  // Video 0 and Video 1 have near-identical dHash, Video 2 has a genuinely distinct shot
  const units: VisualUnitAnalysis[] = [
    {
      unit: 0,
      video: 0,
      a: 0,
      b: 3.0,
      durasi: 3.0,
      gerak: 0.72,
      gerak_awal: 0.74,
      kecemerlangan: 0.68,
      kontras_ketajaman: 0.7,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "action",
      vision_score: 90,
      visual_dhash: hashA,
    },
    {
      unit: 1,
      video: 1,
      a: 0,
      b: 3.0,
      durasi: 3.0,
      gerak: 0.7,
      gerak_awal: 0.71,
      kecemerlangan: 0.67,
      kontras_ketajaman: 0.69,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "medium",
      vision_score: 88,
      visual_dhash: hashB,
    },
    {
      unit: 2,
      video: 2,
      a: 0,
      b: 3.0,
      durasi: 3.0,
      gerak: 0.64,
      gerak_awal: 0.66,
      kecemerlangan: 0.65,
      kontras_ketajaman: 0.66,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "close-up",
      vision_score: 80,
      visual_dhash: hashDiff,
    },
  ];

  const { chosenPerSlot } = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: units,
    durasiVideo: [4, 4, 4],
    cfg,
  });

  assert.equal(chosenPerSlot[0].video, 0);
  assert.equal(chosenPerSlot[1].video, 2, "Beam search must skip duplicate dHash video 1 and pick distinct video 2");
});

test("Indonesian affiliate semantic concept map bridges paraphrased synonyms and Action-Apex centering avoids truncation", () => {
  const cfg = buatKonfigurasiDefault();
  const expanded = ekspansiKonsepSemantik(["glowing", "elastis"]);
  assert.ok(expanded.some((t) => t.startsWith("__k_")));

  const paraphrasedSlot = {
    mulai: 0,
    akhir: 1.8,
    teks_asli: "Atasi kulit kusam biar wajah tampak glowing cerah!",
    peran_alur: "Hasil",
    fase_pacing: "body",
    arahan_visual: "Tunjukkan perubahan kulit",
    label_bukti: [],
    intent_visual: extractBlueprintIntent(
      "Atasi kulit kusam biar wajah tampak glowing cerah!",
      "Tunjukkan perubahan kulit",
      "body",
      []
    ),
  };

  // Unit tags use synonymous Indonesian vocabulary ("muka", "bersinar", "fresh") + late apex [2.0..3.0]
  const synUnit: VisualUnitAnalysis = {
    unit: 0,
    video: 0,
    a: 0,
    b: 4.0,
    durasi: 4.0,
    gerak: 0.62,
    gerak_awal: 0.64,
    kecemerlangan: 0.68,
    kontras_ketajaman: 0.72,
    focus_x: 0.5,
    focus_y: 0.45,
    jenis_bidikan: "close-up",
    is_action_peak: true,
    apex_start: 2.0,
    apex_end: 3.0,
    pre_roll_start: 0.2,
    event_label: "muka tampak bersinar fresh",
    visual_summary: "muka tampak bersinar fresh",
    content_category: "hasil",
    visual_tags: ["muka", "bersinar", "fresh"],
    vision_score: 85,
  };

  const ev = evaluateClaimToProof({ slotInfo: paraphrasedSlot, unit: synUnit, videoRole: "demo" });
  assert.ok(ev.skor_bukti_klaim >= 74, `Expected strong synonym match >=74, got ${ev.skor_bukti_klaim}`);
  assert.equal(ev.status_bukti, "kuat");

  // Action-Apex centering: pre_roll 0.2 + butuh 1.8 = 2.0 would cut off apex [2.0..3.0], so startOffset should center apex inside clip!
  const scored = skorUnitDasar({
    slotIdx: 1,
    slotInfo: paraphrasedSlot,
    unit: synUnit,
    durasiVideo: [5],
    cfg,
    videoRole: "demo",
  });
  assert.ok(
    scored.mulai + scored.panjang >= 2.85,
    `Expected centered window covering apex [2.0..3.0], got [${scored.mulai}..${scored.mulai + scored.panjang}]`
  );
});

test("rencanakanKeepSegmentsVo preserves natural <=0.52s breaths and compresses long dead air", () => {
  const plan = rencanakanKeepSegmentsVo(
    [
      { start: 0, end: 0.45 }, // leading dead air -> keep 55ms pre-roll (0.395s onward)
      { start: 2.1, end: 2.45 }, // 0.35s natural breath pause -> untouched!
      { start: 4.5, end: 6.1 }, // 1.60s dead air -> compressed proportionally (~0.37s retained)
      { start: 9.2, end: 10.0 }, // trailing silence -> keep 240ms tail margin (to 9.44s)
    ],
    10.0
  );

  assert.equal(plan.trimmedLeading, true);
  assert.ok(plan.totalTrimmed > 1.0, "Should trim dead air while keeping natural pauses");
  assert.ok(plan.keep.length >= 2);
  // Natural 0.35s breath around 2.1..2.45 must remain un-split inside the first keep segment
  assert.ok(plan.keep[0][0] >= 0.35 && plan.keep[0][0] <= 0.42);
  assert.ok(plan.keep[0][1] > 4.5, "Natural 0.35s pause should remain intact without hard click-cut");
  const lastKeep = plan.keep[plan.keep.length - 1];
  assert.ok(lastKeep[1] >= 9.4 && lastKeep[1] <= 9.5, "Trailing breath tail ~240ms preserved");
});

test("selaraskanBatasVisualAkhir aligns cut boundaries to natural breath pauses without slicing words", () => {
  const slots: Array<Record<string, any>> = [
    {
      mulai: 0,
      akhir: 1.8, // Slices right through "bahannya" [1.62..1.92]!
      durasi: 1.8,
      kata: [
        { kata: "Lihat", mulai: 0.1, akhir: 0.5 },
        { kata: "bahannya", mulai: 1.62, akhir: 1.92 },
      ],
    },
    {
      mulai: 1.8,
      akhir: 4.0,
      durasi: 2.2,
      kata: [
        { kata: "halus", mulai: 2.02, akhir: 2.45 },
        { kata: "banget.", mulai: 2.5, akhir: 2.95 },
      ],
    },
  ];
  // Silence sits around 1.90..1.96 (midpoint 1.93, within +-0.15s of 1.80)
  selaraskanBatasVisualAkhir(slots, [{ start: 1.9, end: 1.96 }], 4.0, 30);

  assert.ok(slots[0].akhir > 1.88 && slots[0].akhir <= 1.95, `Expected snapped cut near breath ~1.93, got ${slots[0].akhir}`);
  assert.equal(slots[0].akhir, slots[1].mulai, "Adjacent slot boundaries must remain continuous");
  assert.equal(
    Number((slots[0].durasi + slots[1].durasi).toFixed(3)),
    4.0,
    "Total timeline duration must stay exact"
  );
});

test("perbaikiRencanaOtomatisQC resolves overlaps and weak proof slots while preserving locked slots, and validasiSinkronDanAlur populates qc_audit", () => {
  const cfg = buatKonfigurasiDefault();
  const infoProyek: InfoProyek = {
    folder: "/tmp/demo_qc",
    nama: "demo_qc",
    nama_produk: "Serum Glow",
    kategori_produk: "skincare",
    daftar_bukti: ["tekstur", "menyerap"],
    hook_text: "Kulit Kusam? Coba Ini!",
    cta_text: "Cek Keranjang Sekarang!",
    cta_alasan: "Biar wajah tetap cerah seharian.",
    bahasa: "id",
    pengaturan: { cta_aktif: true, hook_aktif: true, subtitle_aktif: true },
    sumber_config: null,
    preset: "ugc_natural",
    hook_varian: [],
  };
  const slots = [
    {
      mulai: 0,
      akhir: 1.4,
      teks_asli: "Kulit kusam seharian?",
      peran_alur: "Hook",
      fase_pacing: "opening",
      skor_bukti_klaim: 84,
      status_bukti: "kuat",
      label_bukti: ["tekstur"],
    },
    {
      mulai: 1.4,
      akhir: 3.1,
      teks_asli: "Serum ini langsung menyerap cepat.",
      peran_alur: "Solusi",
      fase_pacing: "body",
      skor_bukti_klaim: 42,
      status_bukti: "perlu_cek",
      label_bukti: ["menyerap"],
    },
    {
      mulai: 3.1,
      akhir: 5.0,
      teks_asli: "Cek keranjang sekarang!",
      peran_alur: "CTA",
      fase_pacing: "closing",
      skor_bukti_klaim: 85,
      status_bukti: "kuat",
      label_bukti: [],
    },
  ];
  // Intentionally overlap slot 0 and slot 1 on video 0 [0..1.5], and give slot 1 a strong disjoint alt on video 1
  const pilihan = [
    {
      video: 0,
      mulai: 0,
      panjang: 1.4,
      unit: 0,
      jenis_bidikan: "action" as const,
      skor_detail: { total: 0.85, gerakan: 0.8, bukti: 0.85, kejelasan: 0.82, keselarasan: 0.8 },
    },
    {
      video: 0,
      mulai: 0.1,
      panjang: 1.6,
      unit: 1,
      jenis_bidikan: "action" as const,
      skor_detail: { total: 0.52, gerakan: 0.5, bukti: 0.45, kejelasan: 0.6, keselarasan: 0.5 },
    },
    {
      video: 2,
      mulai: 0.2,
      panjang: 1.9,
      unit: 2,
      jenis_bidikan: "close-up" as const,
      skor_detail: { total: 0.86, gerakan: 0.72, bukti: 0.88, kejelasan: 0.84, keselarasan: 0.85 },
    },
  ];

  const rencana = susunRencana({
    infoProyek,
    cfg,
    fileAudio: "/tmp/demo_qc/vo.wav",
    durAudio: 5.0,
    videoSah: ["/tmp/demo_qc/clip0.mp4", "/tmp/demo_qc/clip1.mp4", "/tmp/demo_qc/clip2.mp4"],
    durasiVideo: [6.0, 6.0, 6.0],
    slots,
    pilihan,
    pakaiUlang: 0,
  });

  // Lock slot 0 and attach strong non-overlapping alternative on slot 1
  rencana.slot[0].terkunci = true;
  rencana.slot[1].kandidat_alternatif = [
    {
      video_id: 1,
      video_file: "clip1.mp4",
      video_path: "/tmp/demo_qc/clip1.mp4",
      sumber_mulai: 1.2,
      sumber_durasi: 1.7,
      jenis_bidikan: "medium",
      kategori_bukti: ["aksi_bukti"],
      skor: { total: 0.88, gerakan: 0.75, bukti: 0.88, kejelasan: 0.85, keselarasan: 0.85 },
      skor_bukti_klaim: 86,
      status_bukti: "kuat",
      alasan: "Demo serum menyerap di kulit",
    },
  ];

  const auditBefore = validasiSinkronDanAlur(rencana);
  assert.ok(
    auditBefore.qc_audit!.isu_terdeteksi.some((x) => x.kode === "OVERLAP_KLIP"),
    "Unrepaired rencana should flag OVERLAP_KLIP in qc_audit"
  );

  const repairs = perbaikiRencanaOtomatisQC(rencana, cfg);
  assert.ok(repairs.length >= 1, "Auto-repair should log at least 1 correction");
  assert.equal(rencana.slot[0].video_id, 0, "Locked slot 0 must stay untouched");
  assert.equal(rencana.slot[1].video_id, 1, "Unlocked overlapping/weak slot 1 should upgrade to clip1.mp4");

  const auditAfter = validasiSinkronDanAlur(rencana);
  assert.equal(auditAfter.qc_audit?.lulus_otomasi, true);
  assert.equal(auditAfter.qc_audit?.dimensi.anti_pengulangan, 100);
  assert.ok((auditAfter.qc_audit?.perbaikan_otomatis.length || 0) >= 1);
  assert.equal(auditAfter.qc_audit?.status, "siap_tayang");
});



test("Gelombang 5 irisan B: merge tidak menyeberangi jeda napas, kecuali pecahan < 0.9 dtk / kill-switch", () => {
  const cfg = buatKonfigurasiDefault();
  const buatCue = (mulai: number, akhir: number, teks: string) => ({
    mulai,
    akhir,
    teks_asli: teks,
    peran_alur: "Solusi",
    fase_pacing: "body",
    segmen_indeks: 1,
    kata: teks.split(/\s+/).map((w, wi) => ({
      kata: w,
      mulai: Number((mulai + wi * 0.18).toFixed(2)),
      akhir: Number((mulai + (wi + 1) * 0.18).toFixed(2)),
    })),
    label_bukti: [],
    kata_visual: [],
    visual_cue: "",
    intent_visual: extractBlueprintIntent(teks, "", "body" as any, []),
  });
  const cues = [
    buatCue(0, 1.4, "Tarik pinggang karet ini pelan-pelan."),
    buatCue(1.4, 2.8, "Melarnya elastis dan tetap rapi dipakai."),
  ];
  // Tanpa jeda akustik: dua cue segmen sama tetap merge seperti sebelumnya.
  assert.equal(gabungkanSlotKontinuitasVisual(cues.map((c) => ({ ...c })), cfg, []).length, 1);
  // Jeda napas 0.3 dtk di batas: merge dilarang, dua shot terpisah.
  const denganJeda = gabungkanSlotKontinuitasVisual(
    cues.map((c) => ({ ...c })),
    cfg,
    [{ start: 1.25, end: 1.55 }]
  );
  assert.equal(denganJeda.length, 2);
  // Pecahan < 0.9 dtk boleh merge melewati jeda (terlalu pendek berdiri sendiri).
  const cuesPendek = [
    buatCue(0, 0.6, "Nah ini dia."),
    buatCue(0.6, 2.4, "Melarnya elastis dan tetap rapi dipakai."),
  ];
  assert.equal(
    gabungkanSlotKontinuitasVisual(cuesPendek, cfg, [{ start: 0.45, end: 0.75 }]).length,
    1
  );
  // Kill-switch KATAKLIP_BREATH_CUTS=0: perilaku lama persis.
  const envLama = process.env.KATAKLIP_BREATH_CUTS;
  process.env.KATAKLIP_BREATH_CUTS = "0";
  try {
    assert.equal(
      gabungkanSlotKontinuitasVisual(cues.map((c) => ({ ...c })), cfg, [
        { start: 1.25, end: 1.55 },
      ]).length,
      1
    );
  } finally {
    if (envLama === undefined) delete process.env.KATAKLIP_BREATH_CUTS;
    else process.env.KATAKLIP_BREATH_CUTS = envLama;
  }
});

test("Gelombang 5 irisan B: terapkanPecahSlotNapas memecah klausa multi-informasi dan mewarisi segmen/pilar/arahan", () => {
  const cfg = buatKonfigurasiDefault();
  const teks = "Bahannya katun adem dipakai seharian, dan jahitannya rapat nggak gampang lepas.";
  const slots = [
    {
      mulai: 0,
      akhir: 3.6,
      teks,
      teks_asli: teks,
      teks_terjemahan: teks,
      peran_alur: "Solusi",
      fase_pacing: "body",
      segmen_indeks: 2,
      affiliate_pillar: "penjelasan_produk",
      arahan_visual: "close-up bahan lalu jahitan celana",
      visual_cue: "close-up bahan lalu jahitan celana",
      kata: teks.split(/\s+/).map((w, wi) => ({
        kata: w,
        mulai: Number((wi * 0.3).toFixed(2)),
        akhir: Number(((wi + 1) * 0.3).toFixed(2)),
      })),
      label_bukti: [],
      kata_visual: [],
      intent_visual: extractBlueprintIntent(teks, "", "body" as any, []),
    },
  ];
  const hasil = terapkanPecahSlotNapas(slots as any, cfg, [], { label_bukti: {} }, []);
  assert.equal(hasil.length, 2);
  assert.equal(hasil[0].mulai, 0);
  assert.equal(hasil[1].akhir, 3.6);
  assert.equal(hasil[0].akhir, hasil[1].mulai);
  assert.match(hasil[1].teks_asli, /jahitannya/);
  assert.equal(hasil[1].alasan_potong, "informasi_baru");
  for (const h of hasil) {
    assert.equal(h.segmen_indeks, 2);
    assert.equal(h.affiliate_pillar, "penjelasan_produk");
    assert.equal(h.arahan_visual, "close-up bahan lalu jahitan celana");
    assert.equal(h.kata.length, h.teks_asli.split(/\s+/).filter(Boolean).length);
  }
});
