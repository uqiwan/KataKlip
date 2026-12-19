import assert from "node:assert/strict";
import test from "node:test";
import {
  assignVisualHoldGroups,
  buildAcousticWordTimings,
  buildEditingTelemetry,
  classifyAffiliateStoryPillar,
  computeDynamicPacingBudget,
  evaluateDualFootageRequirements,
  splitIntoVisualIdeaSentences,
} from "../../src/utils/clipcutProEditorRules.ts";
import { resolveVisualHoldSpan } from "../../src/utils/clipcutTimelineHelpers.ts";
import { carveNonOverlappingWindowsForLongClips } from "./pipeline.ts";
import {
  findImpactedSlotIndices,
  parseFfmpegFreezeBlackOutput,
} from "./post_render_qc.ts";

test("cross-category 4 affiliate pillars classify skincare, fashion, electronics, and F&B accurately", () => {
  const cases = [
    {
      cat: "Skincare",
      text: "Wajah kusam bikin nggak pede? Serum Niacinamide ini langsung menyerap ringan tanpa lengket.",
      role: "Solusi",
      expectedFirst: "solusi_produk",
      expectedMode: "demo",
    },
    {
      cat: "Fashion",
      text: "Jangan salah pilih celana! Lihat detail jahitan rapi dan bahan katun adem saat ditarik.",
      role: "Bukti",
      expectedFirst: "penjelasan_produk",
      expectedMode: "detail",
    },
    {
      cat: "Elektronik",
      text: "Power bank fast charging 20000mAh ini muat di saku dan bisa ngecas 3 HP sekaligus.",
      role: "Penjelasan",
      expectedFirst: "penjelasan_produk",
      expectedMode: "demo",
    },
    {
      cat: "F&B",
      text: "Keripik renyah gurih ini lagi promo beli 2 gratis 1, langsung cek keranjang kuning sekarang!",
      role: "CTA",
      expectedFirst: "penutup",
      expectedMode: "demo",
    },
  ];

  for (const item of cases) {
    const sentences = splitIntoVisualIdeaSentences(item.text);
    assert.ok(sentences.length >= 1, `${item.cat} must produce complete idea sentences`);
    const lastSentence = sentences[sentences.length - 1];
    const classified = classifyAffiliateStoryPillar({
      text: lastSentence,
      roleOrSegment: item.role,
      productName: item.cat,
    });
    assert.equal(
      classified.pillar,
      item.expectedFirst,
      `${item.cat} pillar expected ${item.expectedFirst}, got ${classified.pillar}`
    );
    assert.equal(
      classified.prefersMode,
      item.expectedMode,
      `${item.cat} prefersMode expected ${item.expectedMode}, got ${classified.prefersMode}`
    );
  }
});

test("buildAcousticWordTimings snaps word boundaries onto energetic speech activity without splitting mid-syllable", () => {
  const text = "Stop pakai serum abal-abal yang lengket!";
  const words = text.split(/\s+/);
  const timings = buildAcousticWordTimings({
    text,
    start: 0,
    end: 2.8,
    speechIntervals: [
      { start: 0.05, end: 1.15 },
      { start: 1.45, end: 2.7 },
    ],
  });
  assert.equal(timings.length, words.length);
  for (let i = 0; i < timings.length; i++) {
    assert.ok(timings[i].akhir > timings[i].mulai);
    if (i > 0) {
      assert.ok(timings[i].mulai >= timings[i - 1].akhir - 1e-6);
    }
  }
  assert.ok(timings[0].mulai >= 0);
  assert.ok(timings[timings.length - 1].akhir <= 2.8 + 1e-6);
});

test("computeDynamicPacingBudget differentiates slow vs fast VO without forcing micro-cuts", () => {
  const slow = computeDynamicPacingBudget({
    roleOrSegment: "Solusi",
    ritme: "santai",
    energyScore: 3,
    emotionTone: "reflektif",
    text: "Bahan katun combed premium menjaga kulit tetap sejuk dan nyaman seharian.",
  });
  const fast = computeDynamicPacingBudget({
    roleOrSegment: "Hook",
    ritme: "cepat",
    energyScore: 9,
    emotionTone: "energik",
    text: "Jangan skip promo hari ini!",
  });
  assert.ok(slow.targetHold > fast.targetHold);
  assert.ok(slow.maxHold > fast.maxHold);
  assert.ok(fast.minChildDur >= 1.0);
});

test("short clips (<3.2s) are preserved whole while long >45s takes yield non-overlapping peak action windows", () => {
  const shortUnit: any = {
    video: 0,
    unit: 0,
    a: 0,
    b: 2.7,
    durasi: 2.7,
    gerak: 0.45,
    gerak_awal: 0.45,
    kecemerlangan: 0.65,
    kontras_ketajaman: 0.65,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "medium",
    tags_visual: [],
  };
  const shortWin = carveNonOverlappingWindowsForLongClips([shortUnit], 3, [2.7]);
  assert.equal(shortWin.length, 1);
  assert.equal(shortWin[0].a, 0);
  assert.equal(shortWin[0].b, 2.7);

  const longUnit: any = {
    ...shortUnit,
    video: 1,
    a: 0,
    b: 48,
    durasi: 48,
  };
  const peakEventsByVideo = new Map<number, any[]>([
    [
      1,
      [
        { pre_roll_start: 5.5, apex_start: 6.0, apex_end: 10.5, usable: true, is_action_peak: true, event_label: "unboxing kemasan" },
        { pre_roll_start: 16.0, apex_start: 16.5, apex_end: 21.0, usable: true, is_scroll_stopper: true, event_label: "aplikasi produk" },
        { pre_roll_start: 27.0, apex_start: 27.5, apex_end: 32.0, usable: true, is_unboxing_reveal: true, event_label: "tekstur produk" },
        { pre_roll_start: 38.0, apex_start: 38.5, apex_end: 43.0, usable: true, is_packing_hero: true, event_label: "close-up hero" },
      ],
    ],
  ]);
  const longWin = carveNonOverlappingWindowsForLongClips([longUnit], 4, [48], undefined, peakEventsByVideo);
  assert.ok(longWin.length >= 4);
  for (let i = 1; i < longWin.length; i++) {
    assert.ok(longWin[i].a >= longWin[i - 1].b - 1e-6);
    assert.ok(longWin[i].b <= 48 + 1e-6);
  }
});

test("EditorialShot continuous visual hold, telemetry, and resolveVisualHoldSpan stay consistent across sentence boundaries", () => {
  const slots: any[] = [
    {
      indeks: 0,
      mulai: 0,
      akhir: 2.1,
      durasi: 2.1,
      video_id: 1,
      video_file: "demo_hook.mp4",
      kategori_media: "demo",
      affiliate_pillar: "hook",
      sumber_mulai: 0,
      sumber_durasi: 2.1,
      teks_asli: "Jangan skip kalau kulitmu masih kusam.",
    },
    {
      indeks: 1,
      mulai: 2.1,
      akhir: 4.3,
      durasi: 2.2,
      video_id: 2,
      video_file: "detail_tekstur.mp4",
      kategori_media: "detail",
      affiliate_pillar: "penjelasan_produk",
      sumber_mulai: 0.5,
      sumber_durasi: 2.2,
      teks_asli: "Teksturnya cair cepat meresap di kulit.",
      arah_zoom: "in",
      kekuatan_zoom: 0.025,
    },
    {
      indeks: 2,
      mulai: 4.3,
      akhir: 6.5,
      durasi: 2.2,
      video_id: 3,
      video_file: "detail_botol.mp4",
      kategori_media: "detail",
      affiliate_pillar: "penjelasan_produk",
      sumber_mulai: 0.2,
      sumber_durasi: 2.2,
      teks_asli: "Sudah BPOM dan aman dipakai setiap pagi.",
    },
    {
      indeks: 3,
      mulai: 6.5,
      akhir: 9.0,
      durasi: 2.5,
      video_id: 4,
      video_file: "demo_cta.mp4",
      kategori_media: "demo",
      affiliate_pillar: "penutup",
      sumber_mulai: 0,
      sumber_durasi: 2.5,
      teks_asli: "Klik keranjang kuning sekarang mumpung diskon.",
    },
  ];

  const sourceDurMap = new Map<number, number>([
    [1, 6],
    [2, 12],
    [3, 8],
    [4, 7],
  ]);

  const { holdGroupCount } = assignVisualHoldGroups(slots, {
    sourceDurationsByVideoId: sourceDurMap,
    productName: "Serum Vitamin C",
  });

  assert.equal(holdGroupCount, 1);
  assert.equal(slots[1].visual_hold_group_id, slots[2].visual_hold_group_id);
  assert.equal(slots[2].hold_with_prev, true);
  assert.equal(slots[2].video_id, 2);
  assert.equal(slots[2].sumber_mulai, 2.7);

  const spanMid = resolveVisualHoldSpan(slots, 2, 4.3);
  assert.equal(spanMid.groupFirstIdx, 1);
  assert.equal(spanMid.groupLastIdx, 2);
  assert.equal(Number(spanMid.groupDuration.toFixed(2)), 4.4);
  assert.equal(Number(spanMid.progress01.toFixed(2)), 0.5);

  const telemetry = buildEditingTelemetry(slots);
  assert.equal(telemetry.total_slots, 4);
  assert.equal(telemetry.editorial_shot_count, 3);
  assert.equal(telemetry.cut_count, 2);
  assert.equal(telemetry.held_sentence_count, 1);
  assert.equal(telemetry.dual_footage_summary.demo_slots, 2);
  assert.equal(telemetry.dual_footage_summary.detail_slots, 2);
});

test("blurry/dark dual-footage assets and strict 0.45s freeze / 0.12s black post-render defects trigger blocking & repair", () => {
  const req = evaluateDualFootageRequirements({
    dualFootageRequired: true,
    sources: [
      { id: 1, role: "demo", usable: true, sharpness: 0.42 },
      { id: 2, role: "detail", usable: false, sharpness: 0.03 },
    ],
    slots: [
      { video_id: 1, kategori_media: "demo", durasi: 4 },
      { video_id: 1, kategori_media: "demo", durasi: 4 },
    ],
  });
  assert.equal(req.required, true);
  assert.equal(req.valid, false);
  assert.equal(req.status, "unusable_category");
  assert.ok(req.blocking_reasons.length >= 1);

  const parsed = parseFfmpegFreezeBlackOutput(
    "[freezedetect] lavfi.freezedetect.freeze_start: 1.0\n" +
      "[freezedetect] lavfi.freezedetect.freeze_end: 1.52\n" +
      "[blackdetect] black_start:3.2 black_end:3.45 black_duration:0.25",
    6
  );
  const impacted = findImpactedSlotIndices(
    [
      { indeks: 0, mulai: 0, akhir: 2, durasi: 2, terkunci: false } as any,
      { indeks: 1, mulai: 2, akhir: 4, durasi: 2, terkunci: false } as any,
    ],
    parsed.freezeSegments,
    parsed.blackSegments
  );
  assert.deepEqual(impacted, [0, 1]);
});
