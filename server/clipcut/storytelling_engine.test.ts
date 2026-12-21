import test from "node:test";
import assert from "node:assert/strict";
import { buatKonfigurasiDefault } from "./config.ts";
import { rencanakanKeepSegmentsVo } from "./ffmpeg.ts";
import {
  bangunJadwalAudioJL,
  bangunKurvaEnvelopeBgm,
  ubahFramingSlot,
  ubahMulaiDanDurasiSlot,
  validasiSinkronDanAlur,
} from "./edl.ts";
import {
  deteksiGenreNarasi,
  extractBlueprintIntent,
  gabungkanSlotKontinuitasVisual,
  inferEmosiDanMetaphoraLokal,
} from "./narration.ts";
import { buatCtaText } from "./overlay.ts";
import {
  pilihKlipGlobalOptimal,
  scoreEmotionMoodMatch,
  skorUnitDasar,
} from "./pipeline.ts";
import { susunRencana } from "./project.ts";
import type { InfoProyek, VisualUnitAnalysis } from "./types.ts";

test("rencanakanKeepSegmentsVo protects dramatic pauses after vocal inflection while trimming dead air", () => {
  const rmsEnvelope = [
    { t: 1.0, rms: 0.02 },
    { t: 1.5, rms: 0.021 },
    { t: 2.0, rms: 0.045 }, // peak inflection right before 2.15 pause (> 1.38 * median)
    { t: 5.0, rms: 0.018 }, // normal/low energy before 5.10 dead air
  ];

  const plan = rencanakanKeepSegmentsVo(
    [
      { start: 0, end: 0.42 }, // leading dead air -> trim
      { start: 2.15, end: 2.95 }, // 0.80s dramatic pause -> must stay intact!
      { start: 5.1, end: 6.7 }, // 1.60s dead air -> compress
    ],
    8.0,
    {
      dramaticPauseStarts: [2.15],
      rmsEnvelope,
    }
  );

  assert.equal(plan.trimmedLeading, true);
  assert.ok(plan.preservedDramaticPauses >= 1);
  // First kept segment spans smoothly past 2.15..2.95 without slicing the dramatic pause
  assert.ok(plan.keep[0][1] > 5.0, `Expected dramatic pause at 2.15..2.95 to stay intact, got keep[0]=${JSON.stringify(plan.keep[0])}`);
  assert.ok(plan.totalTrimmed > 0.9, "Dead air at start and 5.1..6.7 should still be trimmed");
});

test("deteksiGenreNarasi and buatCtaText adapt narrative genres cleanly beyond affiliate sales", () => {
  const cfg = buatKonfigurasiDefault();

  const vlogInfo: InfoProyek = {
    folder: "/tmp/vlog",
    nama: "pagi_kopi",
    nama_produk: null,
    kategori_produk: null,
    daftar_bukti: [],
    hook_text: null,
    cta_text: null,
    bahasa: "id",
    pengaturan: {},
    sumber_config: null,
    preset: null,
    hook_varian: [],
  };
  const genreVlog = deteksiGenreNarasi({
    teksFull: "Pagi ini aku jalan pelan menikmati suasana alam dan segelas kopi hangat sebelum kerja.",
    infoProyek: vlogInfo,
  });
  assert.equal(genreVlog, "cinematic_vlog");

  const eduGenre = deteksiGenreNarasi({
    teksFull: "Ternyata ada tiga langkah mudah agar algoritma belajar membaca ritme ceritamu.",
    infoProyek: vlogInfo,
  });
  assert.equal(eduGenre, "education_explainer");

  const storyGenre = deteksiGenreNarasi({
    teksFull: "Dulu aku hampir menyerah karena merasa semua usahaku selalu buntu di tengah jalan.",
    infoProyek: vlogInfo,
  });
  assert.equal(storyGenre, "creator_storytelling");

  // Non-affiliate fallback CTA must not push shopping basket copy
  const storyCta = buatCtaText(
    vlogInfo,
    [{ fase_pacing: "body", peran_alur: "Cerita", teks_asli: "Akhirnya aku belajar menikmati prosesnya.", narrative_genre: storyGenre }],
    cfg
  );
  assert.equal(storyCta.sumber, "default_story");
  assert.match(storyCta.ctaText.toLowerCase(), /follow|simpan/);
});

test("inferEmosiDanMetaphoraLokal and gabungkanSlotKontinuitasVisual let calm reflective beats hold longer", () => {
  const cfg = buatKonfigurasiDefault();
  const moodSetup = inferEmosiDanMetaphoraLokal("Jujur rasanya lelah banget waktu sendirian malam itu.", "Masalah", "body", {
    energy_score: 3,
    dramatic_pause_after: true,
  });
  assert.equal(moodSetup.emotion_tone, "tegang");
  assert.equal(moodSetup.contrast_role, "setup");

  const moodIntim = inferEmosiDanMetaphoraLokal("Pelan-pelan aku ingat lagi alasan kenapa mulai dari hati.", "Cerita", "body", {
    energy_score: 3,
    dramatic_pause_after: true,
  });
  assert.equal(moodIntim.emotion_tone, "intim");
  assert.equal(moodIntim.transition_hint, "l_cut");

  const calmCues = [
    {
      mulai: 0,
      akhir: 1.9,
      teks_asli: "Jujur dulu aku sering merasa ragu setiap malam.",
      peran_alur: "Solusi",
      fase_pacing: "body",
      segmen_indeks: 0,
      energy_score: 3,
      emotion_tone: "intim",
      dramatic_pause_after: false,
      label_bukti: [],
      kata_visual: [],
      visual_cue: "wajah tenang di ruangan redup",
      kata: [],
      intent_visual: extractBlueprintIntent("Jujur dulu aku sering merasa ragu setiap malam.", "wajah tenang", "body", []),
    },
    {
      mulai: 1.9,
      akhir: 3.9,
      teks_asli: "Pelan-pelan aku belajar bernapas dan menerima ritme hidup.",
      peran_alur: "Solusi",
      fase_pacing: "body",
      segmen_indeks: 0,
      energy_score: 3,
      emotion_tone: "intim",
      dramatic_pause_after: true,
      label_bukti: [],
      kata_visual: [],
      visual_cue: "wajah tenang di ruangan redup",
      kata: [],
      intent_visual: extractBlueprintIntent("Pelan-pelan aku belajar bernapas dan menerima ritme hidup.", "wajah tenang", "body", []),
    },
    {
      mulai: 3.9,
      akhir: 5.5,
      teks_asli: "Dari situ semuanya mulai terasa lebih hangat.",
      peran_alur: "Solusi",
      fase_pacing: "body",
      segmen_indeks: 0,
      energy_score: 4,
      emotion_tone: "hangat",
      dramatic_pause_after: false,
      label_bukti: [],
      kata_visual: [],
      visual_cue: "cahaya hangat",
      kata: [],
      intent_visual: extractBlueprintIntent("Dari situ semuanya mulai terasa lebih hangat.", "cahaya hangat", "body", []),
    },
  ];

  const mergedCalm = gabungkanSlotKontinuitasVisual(calmCues, cfg);
  assert.equal(mergedCalm.length, 1, "Calm intimate cues within calmHoldBonus (5.5s <= 6.15s) merge into a breathing beat");
  assert.equal(mergedCalm[0].dramatic_pause_after, false);
  assert.ok(Number((mergedCalm[0].akhir - mergedCalm[0].mulai).toFixed(2)) >= 5.4);
});

test("skorUnitDasar aligns visual apex_peak_t to vocal_stress_time and scores emotional tone match", () => {
  const cfg = buatKonfigurasiDefault();
  const moodPlus = scoreEmotionMoodMatch("hangat", "hangat", 0.08, 0.7);
  const moodMinus = scoreEmotionMoodMatch("intim", "energik", -0.05, 0.4);
  assert.ok(moodPlus > 0.14);
  assert.ok(moodMinus < 0);

  const slotInfo = {
    mulai: 2.0,
    akhir: 4.0, // slot dur = 2.0s
    peran_alur: "Bukti",
    segmen_nama: "Momen Klimaks",
    fase_pacing: "body",
    arahan_visual: "Tunjukkan momen produk ditarik atau dibuka",
    label_bukti: ["tekstur"],
    teks_asli: "Lihat langsung hasilnya pas ditarik!",
    emotion_tone: "antusias",
    vocal_stress_time: 3.1, // +1.1s inside slot
    intent_visual: extractBlueprintIntent("Lihat langsung hasilnya pas ditarik!", "Tunjukkan momen ditarik", "body", ["tekstur"]),
  };

  // Unit [0..5.0] has apex_peak_t at 2.6s -> aligned start should be ~ (2.6 - 1.1) = 1.5s so apex hits exactly at vocal stress (+1.1s)!
  const apexUnit: VisualUnitAnalysis = {
    unit: 0,
    video: 0,
    a: 0,
    b: 5.0,
    durasi: 5.0,
    gerak: 0.72,
    gerak_awal: 0.75,
    kecemerlangan: 0.68,
    kontras_ketajaman: 0.74,
    focus_x: 0.5,
    focus_y: 0.46,
    jenis_bidikan: "action",
    is_action_peak: true,
    apex_start: 2.2,
    apex_end: 3.0,
    apex_peak_t: 2.6,
    pre_roll_start: 0.2,
    emotion_mood: "energik",
    warmth_score: 0.04,
    visual_summary: "tangan menarik kain langsung elastis",
    visual_tags: ["tarik", "hasilnya", "langsung"],
    vision_score: 89,
  };

  const scored = skorUnitDasar({
    slotIdx: 1,
    slotInfo,
    unit: apexUnit,
    durasiVideo: [6.0],
    cfg,
    videoRole: "demo",
  });

  assert.ok(Math.abs(scored.mulai - 1.5) <= 0.15, `Expected startOffset ~1.5s to align apex 2.6s with stress +1.1s, got ${scored.mulai}`);
  assert.ok(scored.apex_sync_offset_ms != null && Math.abs(scored.apex_sync_offset_ms) <= 120, `Expected tight apex sync offset <= 120ms, got ${scored.apex_sync_offset_ms}`);
});

test("pilihKlipGlobalOptimal penalizes jarring exposure jumps and opposing camera motion directions", () => {
  const cfg = buatKonfigurasiDefault();
  const slots = [
    {
      mulai: 0,
      akhir: 1.8,
      teks_asli: "Pagi yang cerah mulai bergerak.",
      peran_alur: "Hook",
      fase_pacing: "opening",
      arahan_visual: "Kamera bergerak halus",
      label_bukti: [],
      emotion_tone: "hangat",
    },
    {
      mulai: 1.8,
      akhir: 3.8,
      teks_asli: "Suasana tetap menyambung tenang.",
      peran_alur: "Solusi",
      fase_pacing: "body",
      arahan_visual: "Lanjutkan alur gerakan yang sama",
      label_bukti: [],
      emotion_tone: "hangat",
    },
  ];

  // Unit 0: bright warm pan_right
  // Unit 1: dark cold pan_left (slightly higher raw vision_score, but jarring jump in luma + warmth + opposing pan!)
  // Unit 2: bright warm pan_right (coherent continuation!)
  const units: VisualUnitAnalysis[] = [
    {
      unit: 0,
      video: 0,
      a: 0,
      b: 3.0,
      durasi: 3.0,
      gerak: 0.65,
      gerak_awal: 0.66,
      kecemerlangan: 0.72,
      kontras_ketajaman: 0.7,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "action",
      luma_avg: 0.74,
      warmth_score: 0.08,
      motion_direction: "right",
      emotion_mood: "hangat",
      vision_score: 90,
      visual_summary: "pagi cerah bergerak",
      visual_tags: ["pagi", "cerah", "bergerak"],
    },
    {
      unit: 1,
      video: 1,
      a: 0,
      b: 3.0,
      durasi: 3.0,
      gerak: 0.62,
      gerak_awal: 0.6,
      kecemerlangan: 0.25,
      kontras_ketajaman: 0.72,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "medium",
      luma_avg: 0.22,
      warmth_score: -0.09,
      motion_direction: "left",
      emotion_mood: "hangat",
      vision_score: 84,
      visual_summary: "suasana menyambung tenang",
      visual_tags: ["suasana", "menyambung", "tenang"],
    },
    {
      unit: 2,
      video: 2,
      a: 0,
      b: 3.0,
      durasi: 3.0,
      gerak: 0.6,
      gerak_awal: 0.6,
      kecemerlangan: 0.7,
      kontras_ketajaman: 0.7,
      focus_x: 0.5,
      focus_y: 0.5,
      jenis_bidikan: "medium",
      luma_avg: 0.71,
      warmth_score: 0.07,
      motion_direction: "right",
      emotion_mood: "hangat",
      vision_score: 82,
      visual_summary: "suasana menyambung tenang",
      visual_tags: ["suasana", "menyambung", "tenang"],
    },
  ];

  const { chosenPerSlot } = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: units,
    durasiVideo: [4, 4, 4],
    cfg,
  });

  assert.equal(chosenPerSlot[0].video, 0);
  assert.equal(chosenPerSlot[1].video, 2, "Beam search must avoid jarring exposure/warmth/direction jump on video 1");
});

test("bangunKurvaEnvelopeBgm, bangunJadwalAudioJL, and validasiSinkronDanAlur build dynamic audio choreography and storytelling_audit", () => {
  const cfg = buatKonfigurasiDefault();
  const infoProyek: InfoProyek = {
    folder: "/tmp/story_render",
    nama: "story_render",
    nama_produk: null,
    kategori_produk: null,
    daftar_bukti: [],
    hook_text: "Kenapa Kita Sering Lupa?",
    cta_text: "Follow untuk cerita lanjutan",
    bahasa: "id",
    pengaturan: { storytelling_mode: true, j_l_cut_aktif: true, diegetic_audio_aktif: true },
    sumber_config: null,
    preset: null,
    hook_varian: [],
  };

  const slots = [
    {
      mulai: 0,
      akhir: 1.5,
      teks_asli: "Pernah gak ngerasa hari berjalan terlalu cepat?",
      peran_alur: "Hook",
      fase_pacing: "opening",
      label_bukti: [],
      emotion_tone: "intim",
      energy_score: 3,
      contrast_role: "setup",
      transition_in: "hard_cut",
      diegetic_audio_aktif: false,
      luma_avg: 0.52,
    },
    {
      mulai: 1.5,
      akhir: 3.8,
      teks_asli: "Sampai akhirnya suara langkah kaki sendiri bikin kita sadar.",
      peran_alur: "Bukti",
      fase_pacing: "body",
      label_bukti: [],
      emotion_tone: "antusias",
      energy_score: 9,
      contrast_role: "climax_payoff",
      transition_in: "j_cut",
      vocal_stress_time: 2.3,
      j_cut_lead_sec: 0.25,
      diegetic_audio_aktif: true,
      diegetic_gain: 0.2,
      luma_avg: 0.58,
    },
    {
      mulai: 3.8,
      akhir: 5.5,
      teks_asli: "Follow untuk cerita lanjutan.",
      peran_alur: "CTA",
      fase_pacing: "closing",
      label_bukti: [],
      emotion_tone: "hangat",
      energy_score: 6,
      contrast_role: "resolution",
      transition_in: "l_cut",
      diegetic_audio_aktif: false,
      luma_avg: 0.6,
    },
  ];

  const pilihan = [
    {
      video: 0,
      mulai: 0.5,
      panjang: 1.5,
      jenis_bidikan: "medium",
      skor_detail: { total: 0.84, gerakan: 0.6, kejelasan: 0.8 },
      apex_sync_offset_ms: 45,
    },
    {
      video: 1,
      mulai: 1.0,
      panjang: 2.3,
      jenis_bidikan: "close-up",
      skor_detail: { total: 0.88, gerakan: 0.72, kejelasan: 0.85 },
      apex_sync_offset_ms: 60,
      has_clean_diegetic_audio: true,
      diegetic_audio_rms: 0.03,
    },
    {
      video: 2,
      mulai: 0.4,
      panjang: 1.7,
      jenis_bidikan: "wide",
      skor_detail: { total: 0.82, gerakan: 0.55, kejelasan: 0.82 },
    },
  ];

  const rencana = susunRencana({
    infoProyek,
    cfg,
    fileAudio: "/tmp/story_render/vo.wav",
    durAudio: 5.5,
    videoSah: ["/tmp/story_render/v0.mp4", "/tmp/story_render/v1.mp4", "/tmp/story_render/v2.mp4"],
    durasiVideo: [6, 6, 6],
    slots,
    pilihan,
    pakaiUlang: 0,
  });

  const bgmCurve = bangunKurvaEnvelopeBgm(rencana.slot, 5.5, 0.12, 3.8, true);
  assert.match(bgmCurve, /volume=0\.760:enable=/, "Calm beat should dip BGM dynamically");
  assert.match(bgmCurve, /volume=1\.140:enable=/, "Climax payoff beat should swell BGM dynamically");
  assert.match(bgmCurve, /volume=0\.45:enable=/, "Pre-climax anticipation dip before climax beat");

  const jlClips = bangunJadwalAudioJL(rencana.slot, cfg, 5.5);
  assert.equal(jlClips.length, 1);
  assert.equal(jlClips[0].slotIdx, 1);
  assert.ok(jlClips[0].outStart < 1.5, `Expected J-cut pre-lap before 1.5s, got outStart=${jlClips[0].outStart}`);
  assert.ok(jlClips[0].srcStart < 1.0, `Expected source audio to lead visual cut, got srcStart=${jlClips[0].srcStart}`);

  const audit = validasiSinkronDanAlur(rencana);
  assert.ok(audit.storytelling_audit);
  assert.ok(audit.storytelling_audit!.skor >= 75, `Expected strong storytelling score, got ${audit.storytelling_audit!.skor}`);
  assert.ok(audit.storytelling_audit!.sinkron_stres_vokal >= 85);
});

test("ubahFramingSlot and ubahMulaiDanDurasiSlot clamp framing and backfill extended scene source starts", () => {
  const cfg = buatKonfigurasiDefault();
  const infoProyek: InfoProyek = {
    folder: "/tmp/framing_test",
    nama: "framing_test",
    nama_produk: "Serum",
    kategori_produk: "Skincare",
    daftar_bukti: [],
    hook_text: null,
    cta_text: null,
    bahasa: "id",
    pengaturan: {},
    sumber_config: null,
    preset: null,
    hook_varian: [],
  };
  const rencana = susunRencana({
    infoProyek,
    cfg,
    fileAudio: "/tmp/framing_test/vo.wav",
    durAudio: 6.0,
    videoSah: ["/tmp/framing_test/v0.mp4", "/tmp/framing_test/v1.mp4"],
    durasiVideo: [6, 8],
    slots: [
      { mulai: 0, akhir: 3, teks_asli: "Adegan pertama", peran_alur: "Hook", label_bukti: [] },
      { mulai: 3, akhir: 6, teks_asli: "Adegan kedua", peran_alur: "CTA", label_bukti: [] },
    ],
    pilihan: [
      { video: 0, mulai: 4.0, panjang: 3.0, jenis_bidikan: "close-up" },
      { video: 1, mulai: 0.5, panjang: 3.0, jenis_bidikan: "wide" },
    ],
    pakaiUlang: 0,
  });

  ubahFramingSlot(rencana, { slotIdx: 0, manualZoom: 3.1, manualPanX: -0.6, manualPanY: 1.8 });
  assert.equal(rencana.slot[0].manual_zoom, 2.5);
  assert.equal(rencana.slot[0].manual_pan_x, -0.4);
  assert.equal(rencana.slot[0].manual_pan_y, 1.4);

  ubahFramingSlot(rencana, { slotIdx: 0, manualZoom: 1.0, manualPanX: 0.3, manualPanY: 0.3 });
  assert.equal(rencana.slot[0].manual_zoom, 1);
  assert.equal(rencana.slot[0].manual_pan_x, 0.3);
  assert.equal(rencana.slot[0].manual_pan_y, 0.3);

  ubahFramingSlot(rencana, { slotIdx: 0, manualZoom: 1.0, manualPanX: 0.5, manualPanY: 0.5 });
  assert.equal(rencana.slot[0].manual_zoom, undefined);

  // Extending slot 0 to 4.5s on a 6s clip starting at 4.0s backfills sumber_mulai accounting for slowmo_maks 1.35 (6 - 4.5/1.35 ≈ 2.667s)
  ubahMulaiDanDurasiSlot(rencana, { slotIdx: 0, durasiSlot: 4.5 });
  assert.equal(rencana.slot[0].durasi, 4.5);
  assert.ok(rencana.slot[0].sumber_mulai < 4.0 && rencana.slot[0].sumber_mulai <= 2.68, `Expected backfilled sumber_mulai <= 2.68, got ${rencana.slot[0].sumber_mulai}`);

  ubahMulaiDanDurasiSlot(rencana, { slotIdx: 0, boomerang: true });
  assert.equal(rencana.slot[0].boomerang, true);
});

test("Gelombang 4: slot Detail hanya dari footage dekat, slot lain hanya dari jauh", () => {
  const cfg = buatKonfigurasiDefault();
  const slots = Array.from({ length: 6 }, (_, i) => ({
    mulai: i * 2,
    akhir: (i + 1) * 2,
    teks_asli:
      i === 2 || i === 3
        ? "Lihat detail jahitan dan tekstur bahannya dari dekat"
        : `Narasi produk bagian ${i + 1}`,
    peran_alur: i === 0 ? "Hook" : i === 5 ? "CTA" : i === 2 || i === 3 ? "Detail" : "Solusi",
    affiliate_pillar: i === 2 || i === 3 ? "penjelasan_produk" : undefined,
    fase_pacing: (i === 0 ? "opening" : i === 5 ? "closing" : "body") as "opening" | "body" | "closing",
    label_bukti: [],
  }));

  const units: VisualUnitAnalysis[] = [
    { video: 0, a: 0.8, b: 3.2, jenis_bidikan: "wide", vision_score: 79, visual_summary: "orang memakai produk di tangan", content_category: "demo_pemakaian" },
    { video: 0, a: 4.0, b: 6.5, jenis_bidikan: "medium", vision_score: 80, visual_summary: "demonstrasi cara pakai produk", content_category: "demo_pemakaian" },
    { video: 0, a: 7.5, b: 9.9, jenis_bidikan: "action", vision_score: 78, visual_summary: "uji coba hasil pemakaian", content_category: "demo_pemakaian" },
    { video: 1, a: 0.5, b: 2.9, jenis_bidikan: "close-up", vision_score: 88, visual_summary: "close up kemasan botol produk", content_category: "detail_produk" },
    { video: 1, a: 3.5, b: 6.0, jenis_bidikan: "close-up", vision_score: 87, visual_summary: "detail tekstur serum", content_category: "detail_produk" },
    { video: 1, a: 6.5, b: 8.9, jenis_bidikan: "close-up", vision_score: 86, visual_summary: "detail label komposisi", content_category: "detail_produk" },
  ].map((u, idx) => ({
    unit: idx,
    video: u.video,
    a: u.a,
    b: u.b,
    durasi: Number((u.b - u.a).toFixed(2)),
    gerak: 0.65,
    gerak_awal: 0.65,
    kecemerlangan: 0.72,
    kontras_ketajaman: 0.78,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: u.jenis_bidikan,
    visual_summary: u.visual_summary,
    visual_tags: [u.content_category, "produk"],
    vision_score: u.vision_score,
  }));

  const { chosenPerSlot } = pilihKlipGlobalOptimal({
    slots,
    analyzedUnits: units,
    durasiVideo: [12, 12],
    cfg,
    videoRoles: ["demo", "detail"],
  });
  // Slot Detail (indeks 2,3) wajib dari footage dekat (video 1);
  // slot lain wajib dari footage jauh/model (video 0). Tidak ada kuota campur.
  assert.equal(chosenPerSlot[2].video, 1, "slot Detail harus dari footage dekat");
  assert.equal(chosenPerSlot[3].video, 1, "slot Detail harus dari footage dekat");
  for (const i of [0, 1, 4, 5]) {
    assert.equal(chosenPerSlot[i].video, 0, `slot ${i} harus dari footage jauh`);
  }
});

