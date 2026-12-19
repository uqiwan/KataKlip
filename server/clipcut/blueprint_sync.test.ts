import assert from "node:assert/strict";
import test from "node:test";
import {
  detectOverlayTruncation,
  evaluateDurationAlignment,
  evaluatePanduanVisualPreflight,
  extractAudioVibeFromNotes,
  inferStructuredSegmentSpec,
  parseBlueprintTimeRangeSec,
} from "../../shared/clipcutBlueprintSync.ts";
import { buildGagaswaraBlueprintFromAffiliateScript } from "../../src/utils/clipcutAdapter.ts";
import { buildLocalRencanaForVideo } from "../../src/utils/clipcutLocalPlanner.ts";
import type { ProductBrief, ScriptItem } from "../../src/types/index.ts";
import type { LocalVideoRecord } from "../../src/services/clipcutLocalDb.ts";
import type { CampaignConfig } from "../../src/types/clipcut.ts";

test("parseBlueprintTimeRangeSec parses Indonesian and colon formats", () => {
  assert.deepEqual(parseBlueprintTimeRangeSec("0-3s"), {
    startSec: 0,
    endSec: 3,
    durationSec: 3,
  });
  assert.deepEqual(parseBlueprintTimeRangeSec("00:03 - 00:08"), {
    startSec: 3,
    endSec: 8,
    durationSec: 5,
  });
  assert.deepEqual(parseBlueprintTimeRangeSec("3–7 detik"), {
    startSec: 3,
    endSec: 7,
    durationSec: 4,
  });
  assert.equal(parseBlueprintTimeRangeSec("invalid"), null);
});

test("inferStructuredSegmentSpec maps all 4 Panduan Visual parts accurately", () => {
  const hook = inferStructuredSegmentSpec({
    segmentName: "Hook Pembuka",
    visualDirection: "Aksi dinamis cepat menarik perhatian stop scroll",
    spokenDialogue: "Jangan salah pilih jaket lagi!",
    timeRange: "0-3s",
    index: 0,
    total: 4,
    totalTargetDurationSec: 20,
  });
  assert.equal(hook.pillar, "hook");
  assert.equal(hook.required_shot_type, "action");
  assert.equal(hook.target_energy, "high");
  assert.equal(hook.target_duration_sec, 3);
  assert.equal(hook.target_duration_ratio, 0.15);
  assert.equal(hook.must_show_product, true);

  const painHook = inferStructuredSegmentSpec({
    segmentName: "Hook Masalah",
    visualDirection: "Ekspresi kesal karena baju lama cepat kusut",
    spokenDialogue: "Capek nggak sih baju gampang lecek?",
    timeRange: "0-3s",
    index: 0,
    total: 4,
  });
  assert.equal(painHook.must_show_product, false);

  const solution = inferStructuredSegmentSpec({
    segmentName: "Produk sebagai Solusi",
    visualDirection: "Kemasan masih terbungkus rapi dengan label merek jelas mau dibuka",
    spokenDialogue: "Kenalin jaket anti air yang baru datang.",
    timeRange: "3-8s",
    index: 1,
    total: 4,
  });
  assert.equal(solution.pillar, "solusi_produk");
  assert.equal(solution.required_unboxing_stage, "sealed_package");

  const detail = inferStructuredSegmentSpec({
    segmentName: "Detail Fitur & Manfaat",
    visualDirection: "Close-up jarak dekat jahitan dan tekstur bahan premium",
    spokenDialogue: "Lihat jahitan dobelnya super rapi.",
    timeRange: "8-15s",
    index: 2,
    total: 4,
  });
  assert.equal(detail.pillar, "penjelasan_produk");
  assert.equal(detail.required_shot_type, "close-up");

  const cta = inferStructuredSegmentSpec({
    segmentName: "CTA / Call to Action",
    visualDirection: "Model memakai produk nyaman dengan deretan pilihan warna",
    spokenDialogue: "Checkout sekarang mumpung pilihan warna lengkap!",
    timeRange: "15-20s",
    index: 3,
    total: 4,
  });
  assert.equal(cta.pillar, "penutup");
  assert.equal(cta.required_shot_type, "wide");
});

test("extractAudioVibeFromNotes detects estetik, enerjik, and santai profiles", () => {
  const estetik = extractAudioVibeFromNotes({
    audioNotes: ["musik lembut estetik elegan"],
    persona: "Beauty enthusiast",
  });
  assert.equal(estetik.bgmMood, "estetik");
  assert.equal(estetik.sfxIntensity, "soft");

  const enerjik = extractAudioVibeFromNotes({
    audioNotes: ["hentakan cepat promo flash"],
    ritmeEditing: "cepat",
  });
  assert.equal(enerjik.bgmMood, "enerjik");
  assert.equal(enerjik.sfxIntensity, "punchy");

  const santai = extractAudioVibeFromNotes({
    audioNotes: ["gaya ngobrol santai review jujur"],
  });
  assert.equal(santai.bgmMood, "santai");
  assert.equal(santai.sfxIntensity, "soft");
});

test("evaluateDurationAlignment classifies aligned, slightly_off, and mismatch", () => {
  assert.equal(evaluateDurationAlignment(20, 21.5).status, "aligned");
  const slightlyOff = evaluateDurationAlignment(20, 24);
  assert.equal(slightlyOff.status, "slightly_off");
  assert.ok(slightlyOff.recommendedTempoFactor && slightlyOff.recommendedTempoFactor > 1);
  const mismatch = evaluateDurationAlignment(20, 27);
  assert.equal(mismatch.status, "mismatch");
  assert.ok(mismatch.message?.includes("27.0"));
});

test("evaluatePanduanVisualPreflight detects complete vs missing 4-part assets", () => {
  const ready = evaluatePanduanVisualPreflight({
    clips: [
      { file: "hook_aksi.mp4", usable: true, is_scroll_stopper: true, motion_score: 0.7 },
      { file: "unbox_brand.mp4", usable: true, is_packaging_hero: true, unboxing_stage: "sealed_package" },
      { file: "detail_jahitan.mp4", usable: true, role: "detail", shot_type: "close-up", macro_detail_quality: 0.75 },
      { file: "cta_pakai_warna.mp4", usable: true, is_product_in_use: true, has_color_variants: true },
    ],
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.score, 100);
  assert.equal(ready.missingWarnings.length, 0);

  const partial = evaluatePanduanVisualPreflight({
    clips: [
      { file: "detail_bahan.mp4", usable: true, role: "detail", shot_type: "close-up" },
    ],
  });
  assert.equal(partial.ready, false);
  assert.ok(partial.score < 100);
  assert.ok(partial.missingWarnings.length > 0);
});

test("detectOverlayTruncation flags Stage 4 overlays exceeding word limit", () => {
  assert.equal(detectOverlayTruncation("Wajib Cek Ini", 7).truncated, false);
  const longCheck = detectOverlayTruncation(
    "Jangan Sampai Kamu Menyesal Karena Salah Pilih Produk Yang Tidak Original",
    7
  );
  assert.equal(longCheck.truncated, true);
  assert.ok(longCheck.warning?.includes("dipersingkat"));
});

test("buildGagaswaraBlueprintFromAffiliateScript forwards structured specs and metadata", () => {
  const script: ScriptItem = {
    id: "scr-1",
    title: "Review Jaket Anti Air",
    angle: "Review Jujur",
    persona: "Pekerja komuter",
    differentiator: "Bahan taslan waterproof",
    hookType: "Pain Callout",
    triggers: ["Urgensi"],
    estimatedDurationSeconds: 20,
    spokenWordCount: 16,
    durationStatus: "ok",
    hookOverlayText: "JAKET ANTI HUJAN WAJIB PUNYA",
    qualityChecklist: [],
    warnings: [],
    voiceoverOnly: "Jangan basah lagi! Kenalin jaket ini. Jahitan rapat. Klik keranjang.",
    segments: [
      {
        segmentName: "Hook",
        timeRange: "0-4s",
        spokenDialogue: "Jangan basah lagi di jalan!",
        visualDirection: "Aksi air disiram ke jaket",
        overlayText: "ANTI BASAH!",
        strategyNote: "Stop scroll cepat",
      },
      {
        segmentName: "Produk sebagai Solusi",
        timeRange: "4-9s",
        spokenDialogue: "Kenalin jaket anti air premium ini.",
        visualDirection: "Kemasan terbungkus mau dibuka dengan label merek",
        overlayText: "SOLUSI HUJAN",
        strategyNote: "Tampilkan merek",
      },
      {
        segmentName: "Detail Produk",
        timeRange: "9-15s",
        spokenDialogue: "Lihat jahitan dan resletingnya rapat banget.",
        visualDirection: "Close-up jarak dekat jahitan",
        overlayText: "JAHITAN RAPAT",
        strategyNote: "Bukti kualitas",
      },
      {
        segmentName: "CTA",
        timeRange: "15-20s",
        spokenDialogue: "Klik keranjang kiri mumpung pilihan warna lengkap.",
        visualDirection: "Model memakai produk dengan pilihan warna",
        overlayText: "CEK KERANJANG",
        strategyNote: "Ajakan jelas",
      },
    ],
  };
  const productBrief = {
    name: "Jaket Hujan Pro",
    category: "fashion",
    description: "Jaket anti air taslan",
    keyBenefits: ["Anti air", "Jahitan dobel"],
    targetAudience: "Pekerja komuter",
    pricePoint: "199rb",
  } as unknown as ProductBrief;

  const bp = buildGagaswaraBlueprintFromAffiliateScript({
    script,
    productBrief,
    targetDurationSec: 20,
    srtMethod: "client_fallback",
  });
  assert.equal(bp.srt_method, "client_fallback");
  assert.equal(bp.target_duration_sec, 20);
  assert.equal(bp.hook_type, "Pain Callout");
  assert.equal(bp.segments[0].pillar, "hook");
  assert.equal(bp.segments[1].required_unboxing_stage, "opening_process");
  assert.equal(bp.segments[2].required_shot_type, "close-up");
  assert.equal(bp.segments[3].pillar, "penutup");
});

test("buildLocalRencanaForVideo marks client_fallback SRT low-confidence and attaches sync audit", () => {
  const productBrief = {
    name: "Tas Kulit",
    category: "fashion",
    description: "Tas kulit sintetis awet",
    keyBenefits: ["Muat banyak", "Anti gores"],
    targetAudience: "Mahasiswa",
    pricePoint: "120rb",
  } as unknown as ProductBrief;

  const bp = buildGagaswaraBlueprintFromAffiliateScript({
    script: {
      id: "scr-local-1",
      title: "Tes Sync Lokal",
      angle: "Estetik",
      persona: "Kreator harian",
      differentiator: "Desain minimalis",
      hookType: "Curiosity",
      triggers: ["Estetik"],
      estimatedDurationSeconds: 12,
      spokenWordCount: 12,
      durationStatus: "ok",
      hookOverlayText: "Teks Overlay Panjang Sekali Yang Akan Dipersingkat Otomatis Di Layar Video",
      qualityChecklist: [],
      warnings: [],
      voiceoverOnly: "Ini hook. Ini solusi. Ini detail. Ini CTA.",
      segments: [
        {
          segmentName: "Hook",
          timeRange: "0-3s",
          spokenDialogue: "Ini hook pembuka.",
          visualDirection: "Aksi gerak cepat",
          overlayText: "HOOK",
          strategyNote: "Stop scroll",
        },
        {
          segmentName: "Solusi",
          timeRange: "3-6s",
          spokenDialogue: "Ini produk sebagai solusi.",
          visualDirection: "Kemasan terbungkus label merek",
          overlayText: "SOLUSI",
          strategyNote: "Reveal merek",
        },
        {
          segmentName: "Detail",
          timeRange: "6-9s",
          spokenDialogue: "Ini detail bahan.",
          visualDirection: "Close-up tekstur bahan",
          overlayText: "DETAIL",
          strategyNote: "Close up",
        },
        {
          segmentName: "CTA",
          timeRange: "9-12s",
          spokenDialogue: "Cek keranjang sekarang.",
          visualDirection: "Model memakai produk pilihan warna",
          overlayText: "CTA",
          strategyNote: "Closing",
        },
      ],
    },
    productBrief,
    targetDurationSec: 12,
    srtMethod: "client_fallback",
  });

  const campaign = {
    id: "camp-1",
    title: "Test Campaign",
    nama_produk: "Tas Kulit",
    preset: "fashion",
    platform_target: "tiktok",
    mode_bingkai: "crop",
    hook_text_default: "",
    hook_warna_tekanan: "kuning",
    cta_text_default: "Cek keranjang",
    cta_jenis: "keranjang",
    subtitle_aktif: true,
    larang_pakai_ulang_ketat: false,
    order: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  } as CampaignConfig;

  const video = {
    id: "vid-1",
    campaign_id: "camp-1",
    proyek_key: "local:camp-1:vid-1",
    title: "Video 1",
    order: 0,
    vo_file: "vo.mp3",
    skrip_file: null,
    detail_files: ["detail_bahan.mp4"],
    demo_files: ["unbox_brand.mp4"],
    umum_files: [],
    detail_entry_ids: ["c-2"],
    demo_entry_ids: ["c-1"],
    umum_entry_ids: [],
    status: "siap_proses",
    has_vo: true,
    has_detail: true,
    has_demo: true,
    has_rencana: false,
    has_output: false,
    is_consumed: false,
    vo_durasi: 18,
    footage_durasi_total: 20,
    peringatan: [],
    slot_count: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  } as unknown as LocalVideoRecord;

  const { rencana } = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry: {
      id: "vo-1",
      campaign_id: "camp-1",
      sha256: "vo",
      filename: "vo.mp3",
      bucket: "vo",
      status: "available",
      durasi: 18,
      size_bytes: 1000,
      added_at: new Date().toISOString(),
    },
    voDuration: 18,
    scriptText: "Ini hook pembuka. Ini produk sebagai solusi. Ini detail bahan. Ini CTA.",
    srtText: [
      "1",
      "00:00:00,000 --> 00:00:04,500",
      "Ini hook pembuka.",
      "",
      "2",
      "00:00:04,500 --> 00:00:09,000",
      "Ini produk sebagai solusi.",
      "",
      "3",
      "00:00:09,000 --> 00:00:13,500",
      "Ini detail bahan.",
      "",
      "4",
      "00:00:13,500 --> 00:00:18,000",
      "Cek keranjang sekarang.",
    ].join("\n"),
    blueprint: bp,
    sourceEntries: [
      {
        id: "c-1",
        campaign_id: "camp-1",
        sha256: "c1",
        filename: "unbox_brand.mp4",
        bucket: "demo",
        media_role: "demo",
        status: "available",
        durasi: 10,
        size_bytes: 10000,
        added_at: new Date().toISOString(),
        usable: true,
        is_packaging_hero: true,
        is_scroll_stopper: true,
        motion_score: 0.7,
      },
      {
        id: "c-2",
        campaign_id: "camp-1",
        sha256: "c2",
        filename: "detail_bahan.mp4",
        bucket: "detail",
        media_role: "detail",
        status: "available",
        durasi: 10,
        size_bytes: 10000,
        added_at: new Date().toISOString(),
        usable: true,
        macro_detail_quality: 0.8,
      },
    ],
    bgmFiles: [],
  });

  assert.equal(rencana.ringkasan?.stt_confidence_high, false);
  const audit = rencana.ringkasan?.blueprint_sync_audit;
  assert.ok(audit, "blueprint_sync_audit must exist");
  assert.equal(audit.has_blueprint, true);
  assert.equal(audit.srt_method, "client_fallback");
  assert.equal(audit.audio_confidence_high, false);
  assert.equal(audit.duration_alignment.status, "mismatch");
  assert.ok(audit.overlay_truncation_warnings.length >= 1);
  assert.ok(rencana.ringkasan?.panduan_visual_preflight);
  assert.ok(rencana.slot.every((s) => s.stt_confidence_high === false));
});
