import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateVisualMomentUsability,
  runUnifiedEditorialBeamSearch,
  type UnifiedBeamCandidate,
  type UnifiedBeamSlotMeta,
} from "../../shared/clipcutEditorialBrain.ts";
import {
  classifyAffiliateStoryPillar,
  computeIllustrationContradictionPenalty,
  computeVisualCutBoundaries,
  shouldMergeSameVisualIdea,
  classifyClauseIllustration,
} from "../../src/utils/clipcutProEditorRules.ts";
import {
  findAffiliateNoProductSlotIndices,
  findMidWordCutSlotIndices,
  repairImpactedSlotsForPostQc,
} from "./post_render_qc.ts";
import type { Rencana, SlotRencana } from "./types.ts";

function makeCand(overrides: Partial<UnifiedBeamCandidate>): UnifiedBeamCandidate {
  return {
    unitId: 1,
    videoId: 0,
    binKey: "0:0",
    startSec: 0,
    durationSec: 2,
    score: 0.7,
    shotType: "medium",
    role: "demo",
    dhash: null,
    lumaAvg: 0.5,
    warmthScore: 0.5,
    motionDirection: "steady",
    proofScore: 70,
    isUnusable: false,
    isActionPeak: false,
    hasProductVisible: true,
    hasVerifiedVision: true,
    ...overrides,
  };
}

test("affiliate product gate rejects has_product_visible=false even when someone is moving", () => {
  const verdict = evaluateVisualMomentUsability({
    usable: true,
    has_product_visible: false,
    has_meaningful_activity: true,
    human_presence: "present",
    sharpness_score: 0.7,
    require_product_visible: true,
    affiliate_mode: true,
  });
  assert.equal(verdict.usable, false);

  // Brand/packaging hero evidence overrides ambiguous absence flag
  const brandHeroVerdict = evaluateVisualMomentUsability({
    usable: true,
    has_product_visible: false,
    is_packaging_hero: true,
    brand_visibility_score: 0.82,
    require_product_visible: true,
    affiliate_mode: true,
  });
  assert.equal(brandHeroVerdict.usable, true);
});

test("blurred detail texture does not bypass unusable blur gate without verified product", () => {
  const verdict = evaluateVisualMomentUsability({
    bucket: "detail",
    is_blurry: true,
    macro_detail_quality: 0.35,
    sharpness_score: 0.14,
    edge_density: 0.15,
    has_product_visible: null,
    require_product_visible: true,
    affiliate_mode: true,
  });
  assert.equal(verdict.usable, false);
});

test("beam search enforces 4-part Panduan Visual roles and unboxing chronological order", () => {
  const slots: UnifiedBeamSlotMeta[] = [
    { isPriorityHeroSlot: true, isOpeningMicroCut: false, isSegmentSwitch: false, preferDetail: false, preferDemo: true, pillar: "hook", segmentIndex: 0 },
    { isPriorityHeroSlot: true, isOpeningMicroCut: false, isSegmentSwitch: true, preferDetail: false, preferDemo: true, pillar: "solusi_produk", segmentIndex: 1 },
    { isPriorityHeroSlot: true, isOpeningMicroCut: false, isSegmentSwitch: false, preferDetail: false, preferDemo: true, pillar: "solusi_produk", segmentIndex: 1 },
    { isPriorityHeroSlot: true, isOpeningMicroCut: false, isSegmentSwitch: true, preferDetail: true, preferDemo: false, pillar: "penjelasan_produk", segmentIndex: 2 },
    { isPriorityHeroSlot: true, isOpeningMicroCut: false, isSegmentSwitch: true, preferDetail: false, preferDemo: true, pillar: "penutup", segmentIndex: 3 },
  ];

  const hookScrollStopper = makeCand({ unitId: 10, videoId: 1, score: 0.72, isScrollStopper: true, isActionPeak: true, unitPillar: "hook" });
  const sealedPkg = makeCand({ unitId: 20, videoId: 0, startSec: 0, score: 0.7, unboxingStage: "sealed_package", isBrandHero: true, unitPillar: "solusi_produk" });
  const openingPkg = makeCand({ unitId: 21, videoId: 0, startSec: 3, score: 0.7, unboxingStage: "opening_process", isUnboxingReveal: true, unitPillar: "solusi_produk" });
  const revealBackwards = makeCand({ unitId: 22, videoId: 0, startSec: 6, score: 0.72, unboxingStage: "product_reveal", isUnboxingReveal: true, unitPillar: "solusi_produk" });
  const detailMacro = makeCand({ unitId: 30, videoId: 2, score: 0.71, shotType: "close-up", isMacroDetail: true, role: "detail", unitPillar: "penjelasan_produk" });
  const ctaVariants = makeCand({ unitId: 40, videoId: 3, score: 0.71, hasColorVariants: true, isProductInUse: true, isClosingHero: true, unitPillar: "penutup" });
  const noProductBad = makeCand({ unitId: 99, videoId: 9, score: 0.99, hasProductVisible: false, isUnusable: true });

  const result = runUnifiedEditorialBeamSearch({
    slots,
    scoredMatrix: [
      [noProductBad, hookScrollStopper, sealedPkg],
      [noProductBad, revealBackwards, sealedPkg],
      [noProductBad, openingPkg, sealedPkg],
      [noProductBad, ctaVariants, detailMacro],
      [noProductBad, detailMacro, ctaVariants],
    ],
    videoCount: 4,
    heroUnitIds: new Set([10]),
    hasDetailAndDemo: true,
    enforceRoleQuota: false,
    strictNoReuse: true,
    strictAffiliateGate: true,
    enforceChronological: true,
  });

  assert.equal(result.chosenPerSlot[0].candidate.unitId, 10);
  assert.equal(result.chosenPerSlot[1].candidate.unitId, 20);
  assert.equal(result.chosenPerSlot[2].candidate.unitId, 21);
  assert.equal(result.chosenPerSlot[3].candidate.unitId, 30);
  assert.equal(result.chosenPerSlot[4].candidate.unitId, 40);
  assert.equal(result.unusableFallbackSlots?.length ?? 0, 0);
});

test("beam search reports unusableFallbackSlots when every candidate is unusable", () => {
  const onlyBad = makeCand({ unitId: 1, videoId: 0, isUnusable: true, hasProductVisible: false });
  const result = runUnifiedEditorialBeamSearch({
    slots: [
      { isPriorityHeroSlot: true, isOpeningMicroCut: false, isSegmentSwitch: false, preferDetail: false, preferDemo: true, pillar: "solusi_produk" },
    ],
    scoredMatrix: [[onlyBad]],
    videoCount: 1,
    heroUnitIds: new Set(),
    hasDetailAndDemo: false,
    enforceRoleQuota: false,
    strictNoReuse: false,
    strictAffiliateGate: true,
    enforceChronological: true,
  });
  assert.equal(result.chosenPerSlot[0].usedUnusableFallback, true);
  assert.deepEqual(result.unusableFallbackSlots, [0]);
});

test("contradiction gate emits hardReject on anti-match collision and pain/payoff clash", () => {
  const profile = classifyClauseIllustration("bahannya kaku bikin gerah seharian", "Masalah", "tunjukkan masalah");
  const clash = computeIllustrationContradictionPenalty({
    clauseProfile: profile,
    unitCategory: "hero_beauty",
    unitPolarity: "payoff",
    unitSummary: "senang tersenyum produk nyaman dipakai",
    clauseTokens: ["kaku", "gerah", "seharian"],
    antiMatchTags: ["gerah"],
  });
  assert.equal(clash.hardReject, true);
  assert.ok(clash.penaltyNorm >= 0.36);
});

test("classifyAffiliateStoryPillar accurately maps 4-part Panduan Visual stages", () => {
  assert.equal(classifyAffiliateStoryPillar({ roleOrSegment: "Panduan 1 Hook", text: "Stop scroll dulu" }).pillar, "hook");
  assert.equal(
    classifyAffiliateStoryPillar({ roleOrSegment: "Produk sebagai solusi", text: "Masih terbungkus rapi dengan label merek" }).pillar,
    "solusi_produk"
  );
  assert.equal(
    classifyAffiliateStoryPillar({ roleOrSegment: "Detail produk fitur dan manfaat", text: "Lihat tekstur jahitan dari dekat" }).pillar,
    "penjelasan_produk"
  );
  assert.equal(
    classifyAffiliateStoryPillar({ roleOrSegment: "Call to action", text: "Banyak pilihan warna dan pilihan ukuran di keranjang" }).pillar,
    "penutup"
  );
});

test("shouldMergeSameVisualIdea holds same visual idea and splits on pillar switch", () => {
  assert.equal(
    shouldMergeSameVisualIdea(
      { pillar: "penjelasan_produk", teks: "bahannya lembut banget dan adem", objek_fokus: ["bahan"] },
      { pillar: "penjelasan_produk", teks: "bahan ini nyaman dipakai seharian", objek_fokus: ["bahan"] }
    ),
    true
  );
  assert.equal(
    shouldMergeSameVisualIdea(
      { pillar: "solusi_produk", teks: "buka kemasannya dulu", objek_fokus: ["kemasan"] },
      { pillar: "penjelasan_produk", teks: "detail jahitan rapi", objek_fokus: ["jahitan"] }
    ),
    false
  );
});

test("computeVisualCutBoundaries disables J/L-cut shifts when stt_confidence_high=false", () => {
  const slots = [
    { mulai: 0, akhir: 2.0, j_cut_lead_sec: 0.2, l_cut_tail_sec: 0.2, stt_confidence_high: false },
    { mulai: 2.0, akhir: 4.5, j_cut_lead_sec: 0.2, l_cut_tail_sec: 0.2, stt_confidence_high: false },
  ];
  const bounds = computeVisualCutBoundaries(slots, 4.5);
  assert.equal(bounds[0].visualEnd, 2.0);
  assert.equal(bounds[1].visualStart, 2.0);
});

test("post_render_qc detects no-product slots, mid-word cuts, and avoids blind offset shifts", () => {
  const makeSlot = (overrides: Partial<SlotRencana>): SlotRencana => ({
    indeks: 0,
    mulai: 0,
    akhir: 2,
    durasi: 2,
    teks_asli: "halo dunia",
    teks_terjemahan: "halo dunia",
    padat: false,
    kepadatan_kata: null,
    kata: [
      { kata: "halo", mulai: 0.1, akhir: 0.8 },
      { kata: "dunia", mulai: 1.5, akhir: 2.4 },
    ],
    video_id: 0,
    video_file: "a.mp4",
    video_path: "/tmp/a.mp4",
    sumber_mulai: 0,
    sumber_durasi: 2,
    faktor_slowmo: 1,
    arah_zoom: "in",
    kekuatan_zoom: 1,
    level: 1,
    unit: 1,
    bin: 0,
    frame_tengah: null,
    jenis_bidikan: "medium",
    isi_utama: "demo",
    kategori_bukti_klip: [],
    skor: {},
    alasan: "",
    peran_alur: null,
    metode_peran: null,
    label_bukti: [],
    kandidat_alternatif: [],
    overlay: { hook_text: null, cta_text: null, subtitle: null },
    terkunci: false,
    pakai_ulang_slot: false,
    ...overrides,
  });

  const s0 = makeSlot({ indeks: 0, mulai: 0, akhir: 2.0, has_product_visible: false, affiliate_pillar: "solusi_produk" });
  const s1 = makeSlot({ indeks: 1, mulai: 2.0, akhir: 4.0, has_product_visible: true, affiliate_pillar: "penjelasan_produk" });

  assert.deepEqual(findMidWordCutSlotIndices([s0, s1]), [1]);
  assert.deepEqual(findAffiliateNoProductSlotIndices([s0, s1]).noProductSlots, [0]);

  const rencana = {
    slot: [s0],
    video_sumber: [{ id: 0, file: "a.mp4", path: "/tmp/a.mp4", durasi: 10 }],
  } as unknown as Rencana;

  // No safe alternative -> MUST NOT blindly shift sumber_mulai
  const repaired = repairImpactedSlotsForPostQc(rencana, [0]);
  assert.deepEqual(repaired, []);
  assert.equal(s0.sumber_mulai, 0);

  // When a product-visible alternative exists, pick it and skip no-product alt
  s0.kandidat_alternatif = [
    {
      video_id: 1,
      video_file: "empty.mp4",
      video_path: "/tmp/empty.mp4",
      sumber_mulai: 0,
      sumber_durasi: 2,
      faktor_slowmo: 1,
      skor: { total: 0.9 },
      alasan: "",
      has_product_visible: false,
    },
    {
      video_id: 2,
      video_file: "product.mp4",
      video_path: "/tmp/product.mp4",
      sumber_mulai: 1,
      sumber_durasi: 2,
      faktor_slowmo: 1,
      skor: { total: 0.8 },
      alasan: "",
      has_product_visible: true,
    },
  ];
  const repairedWithAlt = repairImpactedSlotsForPostQc(rencana, [0]);
  assert.deepEqual(repairedWithAlt, [0]);
  assert.equal(s0.video_file, "product.mp4");
  assert.equal(s0.has_product_visible, true);
});
