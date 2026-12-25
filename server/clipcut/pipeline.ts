import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  BOBOT_FASE_PACING,
  BOBOT_KRITERIA_PERAN,
  buatKonfigurasiDefault,
  terapkanOverride,
  terapkanPresetGayaEdit,
  terapkanPresetKualitas,
  terapkanPresetRitme,
} from "./config.ts";
import { eksporFinal, perbaikiRencanaOtomatisQC } from "./edl.ts";
import { rencanakanBaruServer } from "./perencana_baru_adapter.ts";
import {
  StageBenchmarkTracker,
  computeFileContentSha256,
  findMatchingSceneClassOverride,
  inferCanonicalSceneClassFromLegacy,
  loadSceneClassOverrides,
} from "./utils/content_cache.ts";
import {
  analisisSinyalUnitVideo,
  beginRenderActivity,
  analisisStrukturBgm,
  cariBgm,
  deteksiAdeganDanFrameMetrics,
  deteksiAwalEnergiBgm,
  deteksiBeatBgm,
  durasiFile,
  ekstrakFrameMetricsVideo,
  generateTimelineSlotsContactStrip,
  hammingDistanceHex64,
  jadwalkanProxyVideoProyek,
  jalankanPerintah,
  rapikanAudioVoOtomatis,
  ukurLoudnessEbur128,
  verifikasiTigaTitikBatchTerCache,
  verifikasiTigaTitikKlip,
  deteksiInfoVideo,
  infoEncoderTerpilih,
} from "./ffmpeg.ts";
import { analisisNarasi, anotasiKataKunciSlot, extractBlueprintIntent, type TranskripMeta } from "./narration.ts";
import { hitungRencanaOverlay } from "./overlay.ts";
import {
  bacaSkripNarasi,
  cariFileMedia,
  ekstrakMerekDariNamaProduk,
  muatInfoProyek,
  selesaikanAudio,
  simpanRencana,
  susunRencana,
  terapkanPresetProyek,
  tierRevealUtamaServer,
  validasiVideo,
} from "./project.ts";
import {
  perbaruiMetadataIntroLedgerDariFolderVideo,
  pulihkanMediaFolderVideo,
} from "./studio_manager.ts";
import {
  labelBuktiDariMetadata,
  nilaiKandidatBuktiKataKunci,
  type HasilNilaiBukti,
  type LabelBuktiAdegan,
} from "../../shared/clipcutKataKunci.ts";
import {
  assignCameraMotionToSlots,
  computeSlotColorContinuityAdjustments,
} from "../../shared/clipcutCameraMotion.ts";
import {
  extractFeedbackKeywords,
  type ManualSwapFeedbackRule,
} from "../../shared/clipcutEditorialBrain.ts";
import {
  deriveSegmentSubtype,
  detectOverlayTruncation,
  evaluateDurationAlignment,
  evaluatePanduanVisualPreflight,
  extractAudioVibeFromNotes,
  type BlueprintSyncAudit,
  type PreflightMediaClip,
} from "../../shared/clipcutBlueprintSync.ts";
import {
  emptySwapLearningState,
  recordSwapLearningEvent,
  sanitizeSwapLearningState,
  type SwapLearningState,
} from "../../shared/swapLearning.ts";
import type { SlotVerifierSlotInput } from "../../shared/slotVerifier.ts";
import { shapeCandidateWindow, segmentShots, judgeClauseVisual, deteksiRentangKosongPiksel, type SceneFrameSignal } from "../../shared/clipcutSceneStructure.ts";
import {
  klasifikasiMaksudKlausa,
} from "../../shared/clipcutHumanEdit.ts";
import { runServerSlotVerifier } from "./services/slot_verifier.ts";
import {
  bentukJendelaUnboxingMikro,
  durasiMinimumPengenalan,
  ekstrakMerekDisebut,
  isSlotPengenalanProduk,
  nilaiPengenalanProduk,
  revealAwalAktif,
  saranShotPengenalanProduk,
  tandaiPeranPengenalanSlot,
  type NilaiPengenalanProduk,
  type PeranPengenalanSlot,
} from "../../shared/clipcutProductIntro.ts";
import {
  antiUlangAktif,
  auditJendelaFinal,
  bentrokDenganTerpakai,
  hitungFlagPakaiUlang,
  pesanKekuranganAdeganUnik,
  type JendelaSumber,
} from "../../shared/clipcutAntiUlangAdegan.ts";
import {
  analyzeSourceVideoPeakEventsWithGemini,
  analyzeVideoStoryboardWithGemini,
  isGeminiConfigured,
  tentukanPackagingHero,
} from "./services/gemini_client.ts";
import type {
  AffiliateStoryPillar,
  BgmStructureSummary,
  BlueprintIntent,
  EmotionMood,
  FasePacing,
  FrameVisualMetric,
  KandidatAlternatif,
  KonfigurasiData,
  LoudnessInfo,
  MediaRole,
  MotionDirection,
  PeakVisualEvent,
  Rencana,
  SlotRencana,
  StrategiHook,
  SubjectBox,
  VisualUnitAnalysis,
} from "./types.ts";
import {
  buildEditingTelemetry,
  classifyAffiliateStoryPillar,
  classifyClauseIllustration,
  computeIllustrationContradictionPenalty,
  expandSharedSemanticTokens,
} from "../../src/utils/clipcutProEditorRules.ts";
import {
  applyContinuityToAlignmentAudit,
  buildClauseVisualBrief,
  buildSlotAlignmentAudit,
  buildSlotSemanticContract,
  buildSuggestedShotForAnchor,
  buildSuggestedShotForContract,
  computeAlignedSlotClipOffset,
  computeContinuityScore,
  evaluateCoverageQc,
  evaluateContractVisualMatch,
  evaluateNarrationVisualModalityMatch,
  evaluatePillarVisualAlignment,
  evaluateVisualMomentUsability,
  resolveFourAnchorType,
  resolvePreferredUnitFocus,
  type CoverageQcSlotInput,
  type FourAnchorType,
  type SlotAlignmentAudit,
  type VisualRequirementContract,
} from "../../shared/clipcutEditorialBrain.ts";

function extractFilenameTokens(filePath: string): string[] {
  const base = path.basename(filePath, path.extname(filePath)).toLowerCase();
  return base
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w));
}

function buatUnit(
  adeganVideo: Array<Array<[number, number]>>,
  durasiVideo: number[],
  cfg: KonfigurasiData
): Array<{ unit: number; video: number; a: number; b: number; durasi: number }> {
  const units: Array<{ unit: number; video: number; a: number; b: number; durasi: number }> = [];
  adeganVideo.forEach((daftar, vi) => {
    const dur = durasiVideo[vi];
    for (const [a, b] of daftar) {
      const panjangSeg = b - a;
      // Preserve short raw clips (< 3.2s) whole without uniform chopping
      if (panjangSeg < 3.2) {
        const microMargin = panjangSeg >= 2.2 ? 0.08 : 0;
        const ua = Number((a + (a <= 0.05 ? microMargin : 0)).toFixed(3));
        const ub = Number((b - (b >= dur - 0.05 ? microMargin : 0)).toFixed(3));
        if (ub - ua >= 0.7) {
          units.push({
            unit: units.length,
            video: vi,
            a: ua,
            b: ub,
            durasi: Number((ub - ua).toFixed(3)),
          });
        }
        continue;
      }
      // Trim camera start/stop dead frames on raw clips >= 3.2s when auto_trim_edge_blur is active
      const trimStartDead = cfg.auto_trim_edge_blur !== false ? 0.32 : 0;
      const trimEndDead = cfg.auto_trim_edge_blur !== false ? 0.28 : 0;
      const margin =
        panjangSeg <= 4.0
          ? Math.min(cfg.margin_transisi, 0.12)
          : Math.min(cfg.margin_transisi, 0.25);
      let aAman = a + (a > 0.05 ? margin : trimStartDead);
      let bAman = b - (b < dur - 0.05 ? margin : trimEndDead);
      if (bAman - aAman < 1.2) {
        aAman = a;
        bAman = b;
      }
      const panjang = bAman - aAman;
      if (panjang < 0.7) continue;
      // Keep longer monolithic scenes coherent up to ~8s here; fine event-driven carving happens later once peaks/metrics are extracted
      const maxCoarseSpan = Math.max(6.5, cfg.batas_adegan_panjang * 1.45);
      const n = panjang <= maxCoarseSpan ? 1 : Math.max(1, Math.ceil(panjang / maxCoarseSpan));
      const lebar = panjang / n;
      for (let k = 0; k < n; k++) {
        const ua = aAman + k * lebar;
        const ub = aAman + (k + 1) * lebar;
        units.push({
          unit: units.length,
          video: vi,
          a: Number(ua.toFixed(3)),
          b: Number(ub.toFixed(3)),
          durasi: Number((ub - ua).toFixed(3)),
        });
      }
    }
  });

  if (!units.length) {
    durasiVideo.forEach((dur, vi) => {
      units.push({ unit: units.length, video: vi, a: 0, b: dur, durasi: dur });
    });
  }
  return units;
}

interface ScoredCandidate {
  unit: number;
  video: number;
  mulai: number;
  panjang: number;
  faktor: number;
  level: number;
  bin: number;
  frame_tengah: number;
  jenis_bidikan: string;
  isi_utama: string;
  kategori_bukti: string[];
  pakai_ulang_slot: boolean;
  focus_x: number;
  focus_y: number;
  kecemerlangan: number;
  variasi_ulang: NonNullable<SlotRencana["variasi_ulang"]>;
  kategori_media?: MediaRole;
  skor_detail: Record<string, number>;
  alasan: string;
  skor_bukti_klaim?: number;
  status_bukti?: "kuat" | "cukup" | "perlu_cek";
  catatan_bukti?: string;
  apex_terdeteksi?: boolean;
  event_label?: string;
  roi_box?: SubjectBox;
  visual_dhash?: string;
  luma_avg?: number;
  warmth_score?: number;
  motion_direction?: MotionDirection;
  has_clean_diegetic_audio?: boolean;
  diegetic_audio_rms?: number;
  apex_sync_offset_ms?: number;
  emotion_mood?: EmotionMood;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  is_packaging_hero?: boolean;
  brand_focus_box?: SubjectBox | null;
  affiliate_pillar?: AffiliateStoryPillar;
  freeze_ratio?: number;
  apex_start?: number;
  apex_end?: number;
  apex_peak_t?: number;
  anchor_type?: FourAnchorType;
  anchor_status?: "valid" | "perlu_perbaikan" | "fleksibel";
  unmatched_visual_gap?: boolean;
  gap_hint?: string | null;
  hard_contradiction?: boolean;
  has_product_visible?: boolean | null;
  unusable_fallback?: boolean;
  footage_kurang?: boolean;
  missing_reason?: string | null;
  suggested_shot_to_record?: string | null;
  scene_id?: string | null;
  scene_class?: "HOOK" | "PRODUK_SOLUSI" | "DETAIL" | "CTA" | "BUANG";
  source_sha256?: string;
  verifier_verdict?: "COCOK" | "RAGU" | "SALAH";
  verifier_score?: number;
  verifier_reason?: string | null;
  hard_gate_pass?: boolean;
  hard_gate_failures?: string[];
  skor_keselarasan?: SlotAlignmentAudit;
  segmen_subtype?: string | null;
  struktur_asli?: SlotAlignmentAudit["struktur_asli"];
  /** QC verifier vision per slot (metadata saja, tidak memblokir render). */
  qc_verifier_status?: string;
  qc_verifier_skor?: number | null;
  qc_verifier_alasan?: string;
  brief_klausa?: import("../../shared/clipcutEditorialBrain.ts").ClauseVisualBrief;
  repick_hasil?: string;
  scene_forbidden?: boolean;
  scene_forbidden_reasons?: string[];
  evidence_score?: number;
  peak_inside_window?: boolean;
  tail_ratio?: number;
  /** Gelombang 8: pengenalan produk (keadaan/merek/nilai/fallback). */
  keadaan_produk?: string | null;
  keadaan_produk_keyakinan?: number | null;
  merek_terbaca?: string | null;
  warna_dominan_produk?: string | null;
  varian_label?: string | null;
  slot_pengenalan_produk?: boolean;
  merek_disebut?: string | null;
  merek_status?: string | null;
  pengenalan_lolos?: boolean | null;
  pengenalan_skor?: number | null;
  pengenalan_alasan?: string | null;
  pengenalan_gagal?: string[];
  pengenalan_fallback?: boolean;
  pengenalan_peran?: string | null;
  pengenalan_tingkat?: string | null;
  reveal_qc_flag?: string | null;
  rangkaian_lengkap?: boolean;
  adegan_berulang_dengan?: number[];
  jangkar_kata?: string;
  jangkar_merek?: string | null;
  jangkar_tercapai?: boolean;
  /** Gelombang 12: bukti + tier reveal kandidat (guard tier-aware). */
  pengenalan_tier?: number;
  unboxing_stage?: string | null;
  is_unboxing_reveal?: boolean;
  is_product_in_use?: boolean;
  visible_objects?: string[];
  visible_parts?: string[];
  visible_actions?: string[];
  visual_tags?: string[];
  fit_roles?: string[];
  kategori_produk?: string | null;
  jendela_awal_terbungkus?: boolean;
  awal_terbungkus?: number;
  maksud_klausa?: string;
  /** Gelombang 13: label bukti + status bukti kata kunci kandidat. */
  label_bukti_visual?: string[];
  kata_kunci_id?: string | null;
  kata_kunci_kekuatan?: "keras" | "lunak" | null;
  kata_kunci_status?: "terbukti" | "pendukung" | "belum_ada" | null;
  kata_kunci_tingkat?: number;
  kata_kunci_skor?: number;
  kata_kunci_alasan?: string | null;
  kata_kunci_saran?: string | null;
  kata_kunci_jangkar_detik?: number | null;
  bukti_maksud_skor?: number;
  bukti_maksud_lolos?: boolean;
  bukti_maksud_kekurangan?: string[];
}

/** Kill-switch Gelombang 8: KATAKLIP_PRODUCT_INTRO=0 mematikan gerbang baru. */
export function productIntroAktif(): boolean {
  return process.env.KATAKLIP_PRODUCT_INTRO !== "0";
}

/** Kill-switch Gelombang 10. */
export function revealAwalServerAktif(): boolean {
  return productIntroAktif() && revealAwalAktif();
}
export function antiUlangServerAktif(): boolean {
  return antiUlangAktif();
}

/** Tandai peran reveal semua slot + sub_indeks per segmen (server). */
export function tandaiPeranSlotServer(slots: Array<Record<string, any>>): PeranPengenalanSlot[] {
  const hitungSub = new Map<string, number>();
  const subPerSlot = slots.map((s, i) => {
    if (typeof s.sub_indeks === "number") return s.sub_indeks;
    const kunci = String(s.segmen_indeks ?? s.segmen_nama ?? s.peran_alur ?? i);
    const sub = hitungSub.get(kunci) || 0;
    hitungSub.set(kunci, sub + 1);
    return sub;
  });
  const peran = tandaiPeranPengenalanSlot(
    slots.map((s, i) => ({
      segmen_indeks: typeof s.segmen_indeks === "number" ? s.segmen_indeks : null,
      segmen_nama: s.segmen_nama || s.struktur_asli?.nama_segmen || s.peran_alur || null,
      segmen_subtype: s.segmen_subtype || s.struktur_asli?.subtype || null,
      pillar: s.affiliate_pillar || null,
      anchorType: s.anchor_type || null,
      sub_indeks: subPerSlot[i],
      indeks: i,
      maksud: s.maksud_klausa || null,
      teks: String(s.teks_asli || ""),
      visualDirection: String(s.arahan_visual || s.visual_cue || ""),
    })),
    { aktif: revealAwalServerAktif() }
  );
  slots.forEach((s, i) => {
    s.pengenalan_peran = peran[i].peran;
    if (typeof s.sub_indeks !== "number") s.sub_indeks = subPerSlot[i];
  });
  return peran.map((h) => h.peran);
}

/**
 * Metadata keadaan produk satu unit untuk clipcutProductIntro.
 * Gelombang 12: SEMUA field bukti diteruskan (visible_objects,
 * visual_tags, fit_roles, scene_class, kategori produk, dst.) —
 * sebelumnya bukti kemasan plastik bening/hangtag yang hanya ada di
 * visible_objects/visual_tags/fit_roles dibuang di sini sehingga
 * klasifikasi keadaan menelan label detail/dipakai yang salah.
 * False eksplisit (is_product_in_use/is_packaging_hero/
 * is_unboxing_reveal) dipertahankan sebagai false, bukan null.
 */
export function metaKeadaanDariUnit(
  unit: VisualUnitAnalysis,
  kategoriProduk?: string | null
): Record<string, unknown> {
  const ocr = [
    ...(Array.isArray(unit.visible_text_ocr) ? unit.visible_text_ocr : []),
    ...(unit.merek_terbaca ? [unit.merek_terbaca] : []),
  ];
  const kategori =
    unit.kategori_produk || kategoriProduk || null;
  return {
    keadaan_produk: unit.keadaan_produk || null,
    keadaan_produk_keyakinan: unit.keadaan_produk_keyakinan ?? null,
    is_product_in_use: unit.is_product_in_use ?? null,
    is_packaging_hero: unit.is_packaging_hero ?? null,
    is_packing_hero: unit.is_packing_hero ?? null,
    is_unboxing_reveal: unit.is_unboxing_reveal ?? null,
    unboxing_stage: unit.unboxing_stage || null,
    content_category: unit.content_category || null,
    visible_text_ocr: ocr,
    merek_terbaca: unit.merek_terbaca || null,
    brand_visibility_score: unit.brand_visibility_score ?? null,
    event_label: unit.event_label || null,
    visual_summary: unit.visual_summary || null,
    visible_actions: unit.visible_actions || [],
    visible_parts: unit.visible_parts || [],
    visible_objects: unit.visible_objects || [],
    visual_tags: unit.visual_tags || [],
    tags_visual: unit.tags_visual || [],
    fit_roles: unit.fit_roles || [],
    anti_match_tags: unit.anti_match_tags || [],
    scene_class: unit.scene_class || null,
    affiliate_pillar: unit.affiliate_pillar || null,
    activity_phase: unit.activity_phase || null,
    human_presence: unit.human_presence || null,
    has_product_visible: unit.has_product_visible ?? null,
    has_meaningful_activity: unit.has_meaningful_activity ?? null,
    empty_moment_type: unit.empty_moment_type || null,
    shot_type: unit.jenis_bidikan || null,
    jenis_bidikan: unit.jenis_bidikan || null,
    kategori_produk: kategori,
    product_category: kategori,
    kategori,
    jendela_awal_terbungkus: unit.jendela_awal_terbungkus ?? null,
    awal_terbungkus: unit.awal_terbungkus ?? null,
    kemasan_utuh_mulai: unit.kemasan_utuh_mulai ?? null,
    kemasan_utuh_akhir: unit.kemasan_utuh_akhir ?? null,
    warna_dominan_produk: unit.warna_dominan_produk || null,
    varian_label: unit.varian_label || null,
    has_color_variants: unit.has_color_variants ?? null,
    macro_detail_quality: unit.macro_detail_quality ?? null,
    brand_focus_box: unit.brand_focus_box || null,
    label_bukti_visual: unit.label_bukti_visual || [],
  };
}

const RE_BUKTI_TERBUNGKUS_EVENT =
  /\b(kemasan\s*(plastik|utuh|bening|transparan)|plastik\s*(bening|transparan)|bungkus\s*plastik|hangtag|hang\s*tag|masih\s+terbungkus|terbungkus\s+rapi|kemasan\s+masih\s+utuh|box\s+utuh|kotak\s+utuh|teks\s+merek\s+besar|merek\s+besar\s+pada\s+(plastik|bungkus|kemasan)|memegang\s+kemasan|mau\s+membuka\s+kemasan|baru\s+mau\s+dibuka|sealed\s+package|still\s+sealed)\b/i;

/**
 * Gelombang 12: event peak memuat fase terbungkus/kemasan utuh?
 * Bukti dari keadaan/stage/hero/kategori kemasan atau teks bukti
 * (label, objek, bagian, aksi, tag) — bukan sekadar OCR merek,
 * karena nametag produk dipakai juga ber-OCR merek.
 */
export function eventPunyaBuktiTerbungkus(ev: any): boolean {
  if (!ev || typeof ev !== "object") return false;
  const keadaan = String(ev.keadaan_produk || "").toLowerCase();
  const stage = String(ev.unboxing_stage || "").toLowerCase();
  if (
    keadaan === "terbungkus" ||
    stage === "sealed_package" ||
    stage === "full_unboxing_sequence" ||
    ev.is_packaging_hero === true ||
    String(ev.content_category || "").toLowerCase() === "kemasan" ||
    (typeof ev.kemasan_utuh_mulai === "number" && ev.kemasan_utuh_mulai >= 0)
  ) {
    return true;
  }
  const blob = [
    ev.event_label,
    ev.visual_summary,
    ...(Array.isArray(ev.visible_objects) ? ev.visible_objects : []),
    ...(Array.isArray(ev.visible_parts) ? ev.visible_parts : []),
    ...(Array.isArray(ev.visible_actions) ? ev.visible_actions : []),
    ...(Array.isArray(ev.visual_tags) ? ev.visual_tags : []),
    ...(Array.isArray(ev.fit_roles) ? ev.fit_roles : []),
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/[_-]+/g, " ");
  return RE_BUKTI_TERBUNGKUS_EVENT.test(blob);
}

/**
 * Gelombang 12 unitisasi: event panjang yang memuat fase terbungkus
 * melahirkan unit jendela AWAL terbungkus tersendiri. Sebelumnya
 * event membuka/detail panjang hanya jadi satu unit dengan apex di
 * momen membuka/detail dan pre_roll 0,32 dtk, sehingga momen kemasan
 * utuh bermerek di awal event tidak pernah jadi kandidat slot reveal.
 *
 * Jendela awal mulai di kemasan_utuh_mulai vision bila ada, selain
 * itu di awal event (pre_roll/apex_start), dan berhenti sebelum ekor
 * event. Metadata unit awal ditegaskan terbungkus (stage full tetap
 * dipertahankan agar rangkaian lengkap tidak hilang), is_product_in_use
 * false eksplisit. Mengembalikan null bila event pendek, tanpa bukti
 * terbungkus, atau unit dasarnya sendiri sudah jendela terbungkus
 * yang sempit.
 */
export function buatUnitAwalTerbungkusDariEvent(
  unitDasar: VisualUnitAnalysis,
  ev: PeakVisualEvent
): VisualUnitAnalysis | null {
  if (!ev || ev.usable === false) return null;
  if (!eventPunyaBuktiTerbungkus(ev)) return null;
  const awalEvent = Math.min(
    Number.isFinite(ev.pre_roll_start) ? ev.pre_roll_start : ev.apex_start,
    ev.apex_start
  );
  const akhirEvent = Math.max(ev.apex_end, awalEvent);
  const spanEvent = akhirEvent - awalEvent;
  const kemasanMulai =
    typeof ev.kemasan_utuh_mulai === "number" && ev.kemasan_utuh_mulai >= 0
      ? ev.kemasan_utuh_mulai
      : null;
  // Event pendek yang apex-nya sendiri momen terbungkus sudah jadi
  // kandidat kemasan; tidak perlu unit duplikat.
  const keadaanEv = String(ev.keadaan_produk || "").toLowerCase();
  const stageEv = String(ev.unboxing_stage || "").toLowerCase();
  const apexSudahTerbungkus =
    (keadaanEv === "terbungkus" || stageEv === "sealed_package") &&
    (ev.apex_peak_t == null || ev.apex_peak_t - awalEvent <= 1.8);
  if (spanEvent < 3.0 && apexSudahTerbungkus && kemasanMulai == null) {
    return null;
  }
  if (spanEvent < 2.2 && kemasanMulai == null) return null;
  const mulai = Number(
    Math.max(0, kemasanMulai != null ? kemasanMulai : awalEvent).toFixed(3)
  );
  const kemasanAkhir =
    typeof ev.kemasan_utuh_akhir === "number" &&
    ev.kemasan_utuh_akhir > mulai
      ? ev.kemasan_utuh_akhir
      : null;
  const durasiAwal = Math.max(
    1.4,
    Math.min(3.0, spanEvent * 0.38, Math.max(1.4, akhirEvent - mulai - 0.6))
  );
  const akhir = Number(
    Math.min(
      Math.max(mulai + 1.2, akhirEvent),
      kemasanAkhir != null
        ? Math.max(mulai + 1.2, Math.min(kemasanAkhir + 0.35, mulai + 3.2))
        : mulai + durasiAwal
    ).toFixed(3)
  );
  if (akhir - mulai < 1.0) return null;
  // Unit dasar sudah persis jendela awal ini: tidak ada yang dilahirkan.
  if (
    unitDasar.jendela_awal_terbungkus &&
    Math.abs(unitDasar.a - mulai) < 0.05 &&
    Math.abs(unitDasar.b - akhir) < 0.05
  ) {
    return null;
  }
  const durasi = Number((akhir - mulai).toFixed(3));
  const stageAwal =
    stageEv === "full_unboxing_sequence"
      ? "full_unboxing_sequence"
      : "sealed_package";
  return {
    ...unitDasar,
    a: mulai,
    b: akhir,
    durasi,
    is_unusable: false,
    unusable_reason: undefined,
    is_action_peak: true,
    apex_start: mulai,
    apex_end: Number(Math.min(akhir, mulai + Math.max(0.6, durasi * 0.6)).toFixed(3)),
    apex_peak_t: Number((mulai + Math.min(0.6, durasi * 0.35)).toFixed(3)),
    pre_roll_start: mulai,
    awal_terbungkus: mulai,
    kemasan_utuh_mulai: kemasanMulai ?? mulai,
    kemasan_utuh_akhir: kemasanAkhir,
    jendela_awal_terbungkus: true,
    keadaan_produk: "terbungkus",
    keadaan_produk_keyakinan:
      ev.keadaan_produk_keyakinan ?? unitDasar.keadaan_produk_keyakinan ?? 0.9,
    unboxing_stage: stageAwal as VisualUnitAnalysis["unboxing_stage"],
    is_unboxing_reveal: true,
    is_packaging_hero:
      typeof ev.is_packaging_hero === "boolean"
        ? ev.is_packaging_hero
        : unitDasar.is_packaging_hero,
    // Kemasan utuh belum dipakai: false eksplisit menang warisan unit.
    is_product_in_use: false,
    content_category: "kemasan",
    scene_class: "PRODUK_SOLUSI",
    affiliate_pillar: "solusi_produk",
    event_label: `kemasan utuh awal: ${ev.event_label || unitDasar.event_label || "produk terbungkus bermerek"}`,
    visual_summary:
      ev.event_label || unitDasar.visual_summary || "kemasan utuh bermerek baru mau dibuka",
    visible_text_ocr: ev.visible_text_ocr?.length
      ? ev.visible_text_ocr
      : unitDasar.visible_text_ocr,
    merek_terbaca: ev.merek_terbaca || unitDasar.merek_terbaca,
    label_bukti_visual: ev.label_bukti_visual?.length
      ? ev.label_bukti_visual
      : unitDasar.label_bukti_visual,
    brand_visibility_score:
      ev.brand_visibility_score ?? unitDasar.brand_visibility_score,
    brand_focus_box: ev.brand_focus_box || unitDasar.brand_focus_box,
    visible_objects: ev.visible_objects?.length
      ? ev.visible_objects
      : unitDasar.visible_objects,
    visible_parts: ev.visible_parts?.length
      ? ev.visible_parts
      : unitDasar.visible_parts,
    visible_actions: ev.visible_actions?.length
      ? ev.visible_actions
      : unitDasar.visible_actions,
    visual_tags: ev.visual_tags?.length ? ev.visual_tags : unitDasar.visual_tags,
    fit_roles: ev.fit_roles?.length ? ev.fit_roles : unitDasar.fit_roles,
    human_presence: ev.human_presence || unitDasar.human_presence,
    jenis_bidikan: ev.shot_type || unitDasar.jenis_bidikan,
    kategori_produk: ev.kategori_produk || unitDasar.kategori_produk || null,
    tags_visual: [...(unitDasar.tags_visual || [])],
  };
}

/**
 * Merek disebut dari VO klausa -> panduan visual -> brief/nama produk
 * singkat. Nama produk panjang (deskripsi) tidak dipaksa jadi merek.
 */
export function ekstrakMerekSlot(
  slotInfo: Record<string, any>,
  productName?: string | null
): string | null {
  const teks = String(slotInfo.teks_asli || "");
  const arahan = String(slotInfo.arahan_visual || slotInfo.visual_cue || "");
  const dariTeks = ekstrakMerekDisebut(teks) || ekstrakMerekDisebut(arahan);
  if (dariTeks) return dariTeks;
  // Nama produk polos: "Riliza" / "Celana Kulot Riliza" -> "Riliza"
  // (sebelumnya nama >2 kata menghasilkan null).
  return ekstrakMerekDariNamaProduk(productName);
}

export interface HasilPengenalanSlot {
  slotPengenalan: boolean;
  peran: PeranPengenalanSlot;
  merekDisebut: string | null;
  nilai: NilaiPengenalanProduk | null;
  merekStatus: string | null;
}

/** Nilai pengenalan satu unit untuk satu slot (gerbang Gelombang 8). */
export function nilaiPengenalanUnit(params: {
  unit: VisualUnitAnalysis;
  slotInfo: Record<string, any>;
  slotIdx: number;
  pillar?: string | null;
  anchorType?: string | null;
  maksud?: string | null;
  productName?: string | null;
  productCategory?: string | null;
}): HasilPengenalanSlot {
  const { unit, slotInfo, slotIdx } = params;
  const arahan = String(slotInfo.arahan_visual || slotInfo.visual_cue || "");
  const peranMentah = String(slotInfo.pengenalan_peran || "");
  const peran: PeranPengenalanSlot =
    revealAwalServerAktif() &&
    ["pengenalan_utama", "pengenalan_lanjutan", "bukan_pengenalan"].includes(peranMentah)
      ? (peranMentah as PeranPengenalanSlot)
      : productIntroAktif() &&
          isSlotPengenalanProduk({
            pillar: params.pillar || slotInfo.affiliate_pillar || null,
            anchorType: params.anchorType || slotInfo.anchor_type || null,
            maksud: params.maksud || slotInfo.maksud_klausa || null,
            indeks: slotIdx,
            teks: String(slotInfo.teks_asli || ""),
            visualDirection: arahan,
          })
        ? "pengenalan_utama"
        : "bukan_pengenalan";
  const merekDisebut = ekstrakMerekSlot(slotInfo, params.productName);
  if (!productIntroAktif()) {
    return { slotPengenalan: false, peran: "bukan_pengenalan", merekDisebut, nilai: null, merekStatus: null };
  }
  // Nilai selalu dihitung: beam/reservasi perlu tahu full sequence +
  // merek kandidat di slot mana pun, bukan hanya slot utama.
  const nilai = nilaiPengenalanProduk({
    meta: metaKeadaanDariUnit(unit, params.productCategory) as never,
    merekDisebut,
    panduanVisual: arahan,
    teksKlausa: String(slotInfo.teks_asli || ""),
    kategoriProduk: params.productCategory || unit.kategori_produk || null,
  });
  const merekStatus = !merekDisebut ? "tidak_disebut" : nilai.merek.status;
  return {
    slotPengenalan: peran === "pengenalan_utama",
    peran,
    merekDisebut,
    nilai,
    merekStatus,
  };
}

const MANUAL_FEEDBACK_FILENAME = "manual_feedback.json";
const SWAP_LEARNING_FILENAME = "swap_learning.json";
const HOOK_LEDGER_FILENAME = "hook_ledger.json";

interface HookLedgerEntry {
  video_id: string;
  video_file: string;
  start_sec: number;
  end_sec: number;
  updated_at: string;
}

export function resolveCampaignSharedCacheDir(folderAbs: string): string {
  const parent = path.dirname(folderAbs);
  if (path.basename(parent) === "videos") {
    return path.join(path.dirname(parent), "_shared_cache");
  }
  return path.join(folderAbs, "_cache");
}

function normalizeProductCacheSlug(raw?: string | null): string {
  const s = String(raw || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return s;
}

export function resolveProductSharedCacheDir(
  folderAbs: string,
  hint?: { product_id?: string | null; nama_produk?: string | null } | null
): string {
  const campaignCacheDir = resolveCampaignSharedCacheDir(folderAbs);
  const parent = path.dirname(folderAbs);
  if (path.basename(parent) !== "videos") {
    return campaignCacheDir;
  }
  const cDir = path.dirname(parent);
  const campaignsRootDir = path.dirname(cDir);
  const wsRootDir = path.dirname(campaignsRootDir);

  let rawProductId = String(hint?.product_id || "").trim();
  let rawProductName = String(hint?.nama_produk || "").trim();
  if (!rawProductId) {
    try {
      const campJsonPath = path.join(cDir, "campaign.json");
      if (fs.existsSync(campJsonPath)) {
        const parsed = JSON.parse(fs.readFileSync(campJsonPath, "utf8")) as {
          product_id?: string;
          nama_produk?: string;
        };
        rawProductId = String(parsed?.product_id || "").trim();
        if (!rawProductName) {
          rawProductName = String(parsed?.nama_produk || "").trim();
        }
      }
    } catch {
      // fall back to nama_produk hint or campaign-level shared cache
    }
  }

  const productKey = rawProductId
    ? `pid_${normalizeProductCacheSlug(rawProductId)}`
    : rawProductName
      ? `name_${normalizeProductCacheSlug(rawProductName)}`
      : "";
  if (!productKey || productKey === "pid_" || productKey === "name_") {
    return campaignCacheDir;
  }
  return path.join(wsRootDir, "_product_cache", productKey);
}

function readHookLedgerFile(fp: string): HookLedgerEntry[] {
  if (!fs.existsSync(fp)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
    return Array.isArray(parsed) ? (parsed as HookLedgerEntry[]) : [];
  } catch {
    return [];
  }
}

export function loadCrossScriptHookLedger(
  folderAbs: string,
  productHint?: { product_id?: string | null; nama_produk?: string | null } | null
): HookLedgerEntry[] {
  const campaignCacheDir = resolveCampaignSharedCacheDir(folderAbs);
  const productCacheDir = resolveProductSharedCacheDir(folderAbs, productHint);
  const byVideoId = new Map<string, HookLedgerEntry>();

  const dirs = productCacheDir !== campaignCacheDir
    ? [productCacheDir, campaignCacheDir]
    : [campaignCacheDir];

  for (const dir of dirs) {
    const entries = readHookLedgerFile(path.join(dir, HOOK_LEDGER_FILENAME));
    for (const e of entries) {
      if (!e || !e.video_id) continue;
      const prev = byVideoId.get(e.video_id);
      if (!prev || (Date.parse(e.updated_at || "") || 0) >= (Date.parse(prev.updated_at || "") || 0)) {
        byVideoId.set(e.video_id, e);
      }
    }
  }
  return Array.from(byVideoId.values()).slice(-120);
}

export function recordCrossScriptHookLedger(
  folderAbs: string,
  entry: Omit<HookLedgerEntry, "updated_at">,
  productHint?: { product_id?: string | null; nama_produk?: string | null } | null
): void {
  try {
    const nowIsoStr = new Date().toISOString();
    const campaignCacheDir = resolveCampaignSharedCacheDir(folderAbs);
    const productCacheDir = resolveProductSharedCacheDir(folderAbs, productHint);
    const targetDirs = productCacheDir !== campaignCacheDir
      ? [campaignCacheDir, productCacheDir]
      : [campaignCacheDir];

    for (const dir of targetDirs) {
      fs.mkdirSync(dir, { recursive: true });
      const fp = path.join(dir, HOOK_LEDGER_FILENAME);
      const existing = readHookLedgerFile(fp).filter((e) => e.video_id !== entry.video_id);
      existing.push({ ...entry, updated_at: nowIsoStr });
      fs.writeFileSync(fp, JSON.stringify(existing.slice(-120), null, 2), "utf8");
    }
  } catch {
    // non-fatal ledger persistence failure
  }
}

/**
 * Pembelajaran swap manual (Gelombang 3): state pola struktur/bagian/aksi
 * dari swap pengguna, disimpan di `_cache/swap_learning.json` (dibaca juga
 * dari cache bersama kampanye seperti manual_feedback). Biasnya kecil,
 * ter-cap, dan hanya untuk kandidat lolos syarat keras — lihat
 * shared/swapLearning.ts. State kosong = perilaku lama persis.
 */
export function loadSwapLearningState(folderAbs: string): SwapLearningState {
  const paths = [path.join(folderAbs, "_cache", SWAP_LEARNING_FILENAME)];
  const parentCache = path.join(resolveCampaignSharedCacheDir(folderAbs), SWAP_LEARNING_FILENAME);
  if (!paths.includes(parentCache)) paths.push(parentCache);
  let merged = emptySwapLearningState();
  for (const fp of paths) {
    try {
      if (!fs.existsSync(fp)) continue;
      const parsed = sanitizeSwapLearningState(JSON.parse(fs.readFileSync(fp, "utf8")));
      const known = new Set(merged.events.map((e) => e.id));
      merged = {
        version: 1,
        enabled: merged.enabled && parsed.enabled,
        events: [...merged.events, ...parsed.events.filter((e) => !known.has(e.id))],
      };
    } catch {
      // abaikan file pembelajaran swap yang rusak
    }
  }
  return sanitizeSwapLearningState(merged);
}

export function recordSwapLearningFromManualSwap(
  folderAbs: string,
  input: {
    anchor_type?: string | null;
    segmen_nama?: string | null;
    segmen_subtype?: string | null;
    struktur_nama?: string | null;
    peran_alur?: string | null;
    preferred_parts?: string[];
    preferred_actions?: string[];
    preferred_tags?: string[];
    preferred_shot_type?: string | null;
    preferred_video_file?: string;
    rejected_parts?: string[];
    rejected_actions?: string[];
    rejected_tags?: string[];
    rejected_shot_type?: string | null;
    rejected_video_file?: string;
    rejected_event_label?: string;
  }
): SwapLearningState | null {
  try {
    const current = loadSwapLearningState(folderAbs);
    const next = recordSwapLearningEvent(current, {
      pattern: {
        anchor: input.anchor_type ?? null,
        segmentName: input.segmen_nama ?? null,
        segmentSubtype: input.segmen_subtype ?? null,
        structureName: input.struktur_nama ?? null,
        peranAlur: input.peran_alur ?? null,
      },
      preferred: {
        parts: input.preferred_parts,
        actions: input.preferred_actions,
        tags: input.preferred_tags,
        shotType: input.preferred_shot_type ?? null,
        videoFile: input.preferred_video_file ?? null,
      },
      rejected: {
        parts: input.rejected_parts,
        actions: input.rejected_actions,
        tags: [
          ...(input.rejected_tags || []),
          ...(input.rejected_event_label ? [input.rejected_event_label] : []),
        ],
        shotType: input.rejected_shot_type ?? null,
        videoFile: input.rejected_video_file ?? null,
      },
    });
    if (next === current) return null;
    const cacheDir = path.join(folderAbs, "_cache");
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, SWAP_LEARNING_FILENAME), JSON.stringify(next, null, 2), "utf8");
    return next;
  } catch {
    return null;
  }
}

export function recordManualSwapFeedback(
  folderAbs: string,
  input: {
    proyek_key?: string;
    clause_text?: string | null;
    peran_alur?: string | null;
    rejected_video_id?: number;
    rejected_video_file?: string;
    rejected_event_label?: string;
    preferred_video_id?: number;
    preferred_video_file?: string;
    preferred_tags?: string[];
    preferred_shot_type?: string | null;
    // Pola struktur/bagian/aksi untuk pembelajaran swap (opsional; pemanggil
    // lama tanpa field ini tetap tercatat dengan pola peran/tag/shot/file).
    anchor_type?: string | null;
    segmen_nama?: string | null;
    segmen_subtype?: string | null;
    struktur_nama?: string | null;
    preferred_parts?: string[];
    preferred_actions?: string[];
    rejected_parts?: string[];
    rejected_actions?: string[];
    rejected_tags?: string[];
    rejected_shot_type?: string | null;
  }
): ManualSwapFeedbackRule | null {
  const clauseKeywords = extractFeedbackKeywords(input.clause_text);
  if (!clauseKeywords.length && !input.peran_alur) return null;
  if (!input.preferred_video_file && input.preferred_video_id == null) return null;

  const rule: ManualSwapFeedbackRule = {
    id: `fb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    proyek_key: input.proyek_key,
    created_at: new Date().toISOString(),
    peran_alur: input.peran_alur ?? null,
    clause_keywords: clauseKeywords,
    ...(input.rejected_video_id != null ? { rejected_video_id: Number(input.rejected_video_id) } : {}),
    ...(input.rejected_video_file ? { rejected_video_file: String(input.rejected_video_file) } : {}),
    ...(input.rejected_event_label ? { rejected_event_label: String(input.rejected_event_label) } : {}),
    ...(input.preferred_video_id != null ? { preferred_video_id: Number(input.preferred_video_id) } : {}),
    ...(input.preferred_video_file ? { preferred_video_file: String(input.preferred_video_file) } : {}),
    ...(Array.isArray(input.preferred_tags) && input.preferred_tags.length
      ? { preferred_tags: input.preferred_tags.slice(0, 8) }
      : {}),
    ...(input.preferred_shot_type ? { preferred_shot_type: input.preferred_shot_type } : {}),
    weight: 1.0,
  };

  // Pembelajaran swap berpola struktur/bagian/aksi (aditif terhadap rule
  // manual_feedback lama; kegagalannya tidak menggagalkan pencatatan rule).
  recordSwapLearningFromManualSwap(folderAbs, {
    anchor_type: input.anchor_type ?? null,
    segmen_nama: input.segmen_nama ?? null,
    segmen_subtype: input.segmen_subtype ?? null,
    struktur_nama: input.struktur_nama ?? null,
    peran_alur: input.peran_alur ?? null,
    preferred_parts: input.preferred_parts,
    preferred_actions: input.preferred_actions,
    preferred_tags: input.preferred_tags,
    preferred_shot_type: input.preferred_shot_type ?? null,
    preferred_video_file: input.preferred_video_file,
    rejected_parts: input.rejected_parts,
    rejected_actions: input.rejected_actions,
    rejected_tags: input.rejected_tags,
    rejected_shot_type: input.rejected_shot_type ?? null,
    rejected_video_file: input.rejected_video_file,
    rejected_event_label: input.rejected_event_label,
  });

  const cacheDir = path.join(folderAbs, "_cache");
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const fp = path.join(cacheDir, MANUAL_FEEDBACK_FILENAME);
    let existing: ManualSwapFeedbackRule[] = [];
    if (fs.existsSync(fp)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
        if (Array.isArray(parsed)) existing = parsed;
      } catch {
        existing = [];
      }
    }
    const next = [...existing, rule].slice(-60);
    fs.writeFileSync(fp, JSON.stringify(next, null, 2), "utf8");
    return rule;
  } catch {
    return null;
  }
}

const STOP_WORDS_BRAND = new Set([
  "yang", "dan", "ini", "itu", "untuk", "dengan", "dari", "atau", "bisa", "jadi",
  "akan", "kalau", "jika", "buat", "cara", "pakai", "banget", "sekali", "lebih",
  "paling", "saja", "juga", "sudah", "belum", "tidak", "bukan", "ada", "sama",
  "kamu", "kalian", "kita", "mereka", "nya", "nih", "sih", "yuk", "cek", "klik",
  "lihat", "solusi", "produk", "promo", "murah", "bagus", "keren", "the", "and",
]);

export function extractProductBrandTokens(
  productName?: string | null,
  slotText?: string | null,
  arahanVisual?: string | null
): string[] {
  const raw = [productName, slotText, arahanVisual].filter(Boolean).join(" ").toLowerCase();
  const tokens = raw
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_WORDS_BRAND.has(t) && !/^\d+$/.test(t));
  return Array.from(new Set(tokens));
}

export function countDistinctVisualAngles(units: VisualUnitAnalysis[]): number {
  const usable = units.filter((u) => !u.is_unusable);
  if (usable.length <= 1) return usable.length;
  const reps: VisualUnitAnalysis[] = [];
  for (const u of usable) {
    const isContrastingFromAllReps = reps.every((r) => {
      if (r.video !== u.video) return true;
      if (r.visual_dhash && u.visual_dhash && hammingDistanceHex64(r.visual_dhash, u.visual_dhash) > 8) {
        return true;
      }
      const rClose = r.jenis_bidikan === "close-up";
      const uClose = u.jenis_bidikan === "close-up";
      if (rClose !== uClose && Math.abs(r.a - u.a) >= 1.8) {
        return true;
      }
      return false;
    });
    if (isContrastingFromAllReps) {
      reps.push(u);
    }
  }
  return reps.length;
}


export function carveNonOverlappingWindowsForLongClips(
  analyzedUnits: VisualUnitAnalysis[],
  targetSlotCount: number,
  durasiVideo: number[],
  frameMetricsByVideo?: Map<number, FrameVisualMetric[]>,
  peakEventsByVideo?: Map<number, PeakVisualEvent[]>
): VisualUnitAnalysis[] {
  const usable = analyzedUnits.filter((u) => !u.is_unusable);
  const hasLongEventCarveCandidate = usable.some((u) => {
    if (u.durasi < 4.2) return false;
    const evs = peakEventsByVideo?.get(u.video) || [];
    const tumpang = evs.filter(
      (ev) => ev.usable && ev.apex_end > u.a + 0.6 && ev.pre_roll_start < u.b - 0.6
    );
    // Gelombang 12: satu event panjang berfase terbungkus saja cukup
    // alasan carve — jendela awal kemasan utuh harus lahir walau pool
    // unit sudah cukup banyak.
    return (
      tumpang.length >= 2 ||
      tumpang.some(
        (ev) =>
          eventPunyaBuktiTerbungkus(ev) &&
          ev.apex_end - Math.min(ev.pre_roll_start, ev.apex_start) >= 3.0
      )
    );
  });
  if (usable.length >= targetSlotCount && durasiVideo.length > 2 && !hasLongEventCarveCandidate) {
    return analyzedUnits;
  }
  const carved: VisualUnitAnalysis[] = [];
  const gapSec = 0.2;
  const desiredWindowDur = Math.max(
    1.9,
    Math.min(
      3.15,
      (durasiVideo.reduce((a, b) => a + b, 0) - gapSec * Math.max(0, targetSlotCount - 1)) /
        Math.max(2, targetSlotCount)
    )
  );

  const findMotionValleyCut = (
    videoId: number,
    idealT: number,
    minT: number,
    maxT: number
  ): number => {
    const metrics = frameMetricsByVideo?.get(videoId);
    if (!metrics || metrics.length < 3 || maxT <= minT + 0.1) {
      return Number(idealT.toFixed(3));
    }
    let bestT = idealT;
    let bestScore = Infinity;
    for (let i = 1; i < metrics.length - 1; i++) {
      const m = metrics[i];
      if (m.t < minT || m.t > maxT || Math.abs(m.t - idealT) > 0.6) continue;
      if (m.luma < 0.08) continue;
      const dHashPrev = hammingDistanceHex64(metrics[i - 1].dhash, m.dhash);
      const isSceneSwitch = dHashPrev >= 9 ? -0.42 : 0;
      const distBias = Math.abs(m.t - idealT) * 0.22;
      const score = m.motion + isSceneSwitch + distBias;
      if (score < bestScore) {
        bestScore = score;
        bestT = m.t;
      }
    }
    return Number(bestT.toFixed(3));
  };

  for (const u of analyzedUnits) {
    const vidPeaksAll = peakEventsByVideo?.get(u.video) || [];
    const evTumpangU = vidPeaksAll.filter(
      (ev) => ev.usable && ev.apex_end > u.a + 0.6 && ev.pre_roll_start < u.b - 0.6
    );
    const hasTerbungkusAwal =
      !u.is_unusable &&
      u.durasi >= 3.2 &&
      evTumpangU.some(
        (ev) =>
          eventPunyaBuktiTerbungkus(ev) &&
          ev.apex_end - Math.min(ev.pre_roll_start, ev.apex_start) >= 3.0
      );
    const hasEventSplit =
      !u.is_unusable &&
      u.durasi >= 4.2 &&
      evTumpangU.length >= 2;
    // Keep short clips (< 3.2s) and already-sufficient pools intact unless the unit houses >=2 distinct semantic events
    if (
      u.is_unusable ||
      u.durasi < 3.2 ||
      (usable.length >= targetSlotCount + 2 && !hasEventSplit && !hasTerbungkusAwal)
    ) {
      carved.push(u);
      continue;
    }

    // 1. Prefer real semantic action-event boundaries from Vision Peak Events or dHash scene changes
    const vidPeaks = (peakEventsByVideo?.get(u.video) || [])
      .filter(
        (ev) =>
          ev.usable &&
          ev.apex_end > u.a + 0.6 &&
          ev.pre_roll_start < u.b - 0.6
      )
      .sort((a, b) => a.pre_roll_start - b.pre_roll_start);

    if (vidPeaks.length >= 2 || hasTerbungkusAwal) {
      const eventWindows: VisualUnitAnalysis[] = [];
      let prevEnd = u.a;
      for (const ev of vidPeaks) {
        const wa = Number(Math.max(prevEnd, Math.max(u.a, ev.pre_roll_start)).toFixed(3));
        const rawEnd = Math.min(u.b, Math.max(wa + 1.4, ev.apex_end + 0.25));
        const wb = Number(rawEnd.toFixed(3));
        const wDur = Number((wb - wa).toFixed(3));
        if (wDur >= 1.2) {
          eventWindows.push({
            ...u,
            a: wa,
            b: wb,
            durasi: wDur,
            is_action_peak: Boolean(ev.is_action_peak),
            apex_start: Math.max(wa, ev.apex_start),
            apex_end: Math.min(wb, ev.apex_end),
            pre_roll_start: wa,
            event_label: ev.event_label || u.event_label,
            visual_summary: ev.event_label || u.visual_summary,
            content_category: ev.content_category || u.content_category,
            affiliate_pillar: ev.affiliate_pillar || u.affiliate_pillar,
            is_scroll_stopper: ev.is_scroll_stopper || u.is_scroll_stopper,
            scroll_stop_score: ev.scroll_stop_score ?? u.scroll_stop_score,
            visible_parts: ev.visible_parts?.length ? ev.visible_parts : u.visible_parts,
            visible_objects: ev.visible_objects?.length ? ev.visible_objects : u.visible_objects,
            visible_actions: ev.visible_actions?.length ? ev.visible_actions : u.visible_actions,
            visual_tags: ev.visual_tags?.length ? ev.visual_tags : u.visual_tags,
            fit_roles: ev.fit_roles?.length ? ev.fit_roles : u.fit_roles,
            scene_class: ev.scene_class || u.scene_class,
            label_bukti_visual: ev.label_bukti_visual?.length
              ? ev.label_bukti_visual
              : u.label_bukti_visual,
            kemasan_utuh_mulai: ev.kemasan_utuh_mulai ?? u.kemasan_utuh_mulai ?? null,
            kemasan_utuh_akhir: ev.kemasan_utuh_akhir ?? u.kemasan_utuh_akhir ?? null,
            // False eksplisit event menang warisan unit (bukan OR).
            is_unboxing_reveal:
              typeof ev.is_unboxing_reveal === "boolean"
                ? ev.is_unboxing_reveal
                : u.is_unboxing_reveal,
            is_packing_hero:
              typeof ev.is_packing_hero === "boolean"
                ? ev.is_packing_hero
                : u.is_packing_hero,
            is_product_in_use:
              typeof ev.is_product_in_use === "boolean"
                ? ev.is_product_in_use
                : u.is_product_in_use,
            has_color_variants:
              typeof ev.has_color_variants === "boolean"
                ? ev.has_color_variants
                : u.has_color_variants,
            activity_phase: ev.activity_phase || u.activity_phase,
            unboxing_stage: ev.unboxing_stage || u.unboxing_stage,
            is_packaging_hero:
              typeof ev.is_packaging_hero === "boolean"
                ? ev.is_packaging_hero
                : u.is_packaging_hero,
            brand_visibility_score: ev.brand_visibility_score ?? u.brand_visibility_score,
            visible_text_ocr: ev.visible_text_ocr?.length ? ev.visible_text_ocr : u.visible_text_ocr,
            brand_focus_box: ev.brand_focus_box || u.brand_focus_box,
            keadaan_produk: ev.keadaan_produk || u.keadaan_produk,
            keadaan_produk_keyakinan: ev.keadaan_produk_keyakinan ?? u.keadaan_produk_keyakinan,
            merek_terbaca: ev.merek_terbaca || u.merek_terbaca,
            warna_dominan_produk: ev.warna_dominan_produk || u.warna_dominan_produk,
            varian_label: ev.varian_label || u.varian_label,
            jenis_bidikan: ev.shot_type || u.jenis_bidikan,
            macro_detail_quality: ev.macro_detail_quality ?? u.macro_detail_quality,
            tags_visual: [...(u.tags_visual || [])],
          });
          prevEnd = wb + gapSec;
        }
      }
      // Gelombang 12: lahirkan jendela awal terbungkus dari event
      // panjang berfase kemasan utuh, di samping jendela event utama.
      for (const ev of vidPeaks) {
        const awalTerbungkus = buatUnitAwalTerbungkusDariEvent(u, ev);
        if (
          awalTerbungkus &&
          !eventWindows.some(
            (w) =>
              Math.abs(w.a - awalTerbungkus.a) < 0.05 &&
              Math.abs(w.b - awalTerbungkus.b) < 0.05
          )
        ) {
          eventWindows.push(awalTerbungkus);
        }
      }
      if (eventWindows.length >= 2) {
        carved.push(...eventWindows);
        continue;
      }
      if (hasTerbungkusAwal && eventWindows.length === 1) {
        carved.push(u, ...eventWindows);
        continue;
      }
    }

    // 2. Fallback: Split long monolithic units (>= 4.6s) at dHash shot transitions & motion valleys
    if (u.durasi < 4.6) {
      carved.push(u);
      continue;
    }
    const vidMetrics = (frameMetricsByVideo?.get(u.video) || []).filter(
      (m) => m.t >= u.a + 0.9 && m.t <= u.b - 0.9
    );
    const shotCutPoints: number[] = [];
    for (let mi = 1; mi < vidMetrics.length; mi++) {
      const dh = hammingDistanceHex64(vidMetrics[mi - 1].dhash, vidMetrics[mi].dhash);
      const lastCut = shotCutPoints[shotCutPoints.length - 1] ?? u.a;
      if (dh >= 9 && vidMetrics[mi].t - lastCut >= 1.35 && u.b - vidMetrics[mi].t >= 1.25) {
        shotCutPoints.push(Number(vidMetrics[mi].t.toFixed(3)));
      }
    }

    if (shotCutPoints.length >= 1) {
      const bounds = [u.a, ...shotCutPoints, u.b];
      for (let bi = 0; bi < bounds.length - 1; bi++) {
        const wa = Number((bounds[bi] + (bi > 0 ? gapSec * 0.5 : 0)).toFixed(3));
        const wb = Number((bounds[bi + 1] - (bi < bounds.length - 2 ? gapSec * 0.5 : 0)).toFixed(3));
        const wDur = Number((wb - wa).toFixed(3));
        if (wDur < 1.15) continue;
        const apexInWindow =
          u.apex_start != null && u.apex_start >= wa - 0.15 && u.apex_start <= wb - 0.35;
        carved.push({
          ...u,
          a: wa,
          b: wb,
          durasi: wDur,
          is_action_peak: Boolean(u.is_action_peak && apexInWindow),
          tags_visual: [...(u.tags_visual || [])],
        });
      }
      continue;
    }

    const maxPieces = Math.max(2, Math.min(6, Math.floor((u.durasi + gapSec) / (desiredWindowDur + gapSec))));
    const pieceSpan = (u.durasi - gapSec * (maxPieces - 1)) / maxPieces;
    if (pieceSpan < 1.55) {
      carved.push(u);
      continue;
    }
    let cursorA = u.a;
    for (let k = 0; k < maxPieces; k++) {
      const isLast = k === maxPieces - 1;
      const idealEnd = isLast ? u.b : cursorA + pieceSpan;
      const snappedEnd = isLast
        ? u.b
        : findMotionValleyCut(
            u.video,
            idealEnd,
            cursorA + 1.25,
            Math.min(u.b - (maxPieces - 1 - k) * 1.25, idealEnd + 0.55)
          );
      const wa = Number(cursorA.toFixed(3));
      const wb = Number(Math.min(u.b, snappedEnd).toFixed(3));
      const wDur = Number((wb - wa).toFixed(3));
      cursorA = Math.min(u.b, wb + gapSec);
      if (wDur < 1.2) continue;
      const apexInWindow =
        u.apex_start != null &&
        u.apex_start >= wa - 0.15 &&
        u.apex_start <= wb - 0.35;
      carved.push({
        ...u,
        a: wa,
        b: wb,
        durasi: wDur,
        is_action_peak: Boolean(u.is_action_peak && apexInWindow),
        peak_motion_offset:
          u.peak_motion_offset != null &&
          u.peak_motion_offset >= wa &&
          u.peak_motion_offset <= wb
            ? u.peak_motion_offset
            : Number((wa + wDur * 0.25).toFixed(3)),
        pre_roll_start:
          apexInWindow && u.apex_start != null
            ? Number(Math.max(wa, u.apex_start - 0.15).toFixed(3))
            : wa,
        tags_visual: [...(u.tags_visual || [])],
      });
    }
  }

  carved.sort((a, b) => a.video - b.video || a.a - b.a || a.b - b.b);
  carved.forEach((u, idx) => {
    u.unit = idx;
  });
  return carved;
}


export function scoreEmotionMoodMatch(
  slotMood: string | undefined,
  unitMood: string | undefined,
  warmth?: number,
  kecemerlangan?: number
): number {
  const s = String(slotMood || "").toLowerCase();
  const u = String(unitMood || "").toLowerCase();
  if (!s) return 0;

  let bonus = 0;
  if (u) {
    if (s === u) {
      bonus += 0.14;
    } else if (
      (["intim", "reflektif", "hangat"].includes(s) && ["tenang", "hangat", "intim"].includes(u)) ||
      (["antusias", "penasaran"].includes(s) && ["energik", "dramatis"].includes(u)) ||
      (["tegang", "serius"].includes(s) && ["dramatis", "tegang", "serius"].includes(u))
    ) {
      bonus += 0.08;
    } else if (
      (["intim", "reflektif"].includes(s) && ["energik", "tegang"].includes(u)) ||
      (s === "antusias" && u === "tenang")
    ) {
      bonus -= 0.08;
    }
  }

  if (typeof warmth === "number") {
    if ((s === "hangat" || s === "intim") && warmth >= 0.03) bonus += 0.04;
    else if (s === "tegang" && (warmth <= -0.02 || (kecemerlangan ?? 0.5) < 0.45)) bonus += 0.04;
  }
  return Number(bonus.toFixed(4));
}

export interface ArahanVisualIntent {
  preferDetail: boolean;
  preferDemo: boolean;
  preferMasalah: boolean;
  preferHasil: boolean;
  preferAction: boolean;
  preferCloseupShot: boolean;
  preferWideOrMedium: boolean;
}

export function extractVisualIntentFromArahan(
  arahanVisual: string,
  fasePacing: FasePacing,
  labelBukti: string[] = []
): ArahanVisualIntent {
  const ar = String(arahanVisual || "").toLowerCase();
  const needDetailLabels = labelBukti.some((lb) =>
    [
      "bahan",
      "jahitan",
      "detail_produk",
      "brand_kemasan",
      "ukuran",
      "lebar_pinggang",
      "tekstur_formula",
      "kemasan_varian",
      "fitur_teknis",
    ].includes(lb)
  );
  const needDemoLabels = labelBukti.some((lb) =>
    ["dikenakan_model", "tampilan_keseluruhan", "ajakan_pembelian", "pemakaian_aplikasi", "hasil_efek"].includes(lb)
  );

  const preferDetail =
    /\b(close.?up|makro|detail|tekstur|bahan|kain|serat|jahitan|kerah|kancing|label|kemasan|botol|formula|swatch|zoom|tile|keramik|ubin|granit|marmer|motif|corak|pola|permukaan|finishing|glossy|matte|doff)\b/i.test(
      ar
    ) || needDetailLabels;
  const preferDemo =
    /\b(demo|pakai|kenakan|dipakai|dipasang|oles|semprot|tetes|aplikasi|uji|tes|stretch|model|orang|wajah|badan|berjalan|berdiri|duduk|coba|fit|potongan|gaya|ekspresi|senyum|pose|peragaan)\b/i.test(
      ar
    ) || needDemoLabels;
  const preferMasalah =
    /\b(before|masalah|keluhan|kesal|repot|kusam|kusut|berantakan|pecah|bocor|sesak|sempit|kering|jerawat|buram|gelap|rusak|pusing|bingung|biasa|lama)\b/i.test(
      ar
    );
  const preferHasil =
    /\b(after|hasil|payoff|glowing|rapi|nyaman|percaya\s*diri|senang|puas|cerah|mulus|fit\s*sempurna|transformasi|rapi|elegan)\b/i.test(
      ar
    );
  const preferAction =
    /\b(cepat|gerak|transisi|kibas|putar|goyang|lempar|buka|tuang|swipe|tap|tunjuk|keranjang|klik|angkat)\b/i.test(
      ar
    ) || fasePacing === "opening";
  const preferCloseupShot =
    /\b(close.?up|makro|detail|tekstur|jahitan|kemasan|botol|tangan|jari|tile|keramik|ubin|granit|marmer|motif|permukaan|finishing)\b/i.test(ar);
  const preferWideOrMedium =
    /\b(full.?body|seluruh\s*tubuh|sebadan|berjalan|outfit|ootd|ruangan|latar|wide|medium)\b/i.test(
      ar
    );

  return {
    preferDetail,
    preferDemo,
    preferMasalah,
    preferHasil,
    preferAction,
    preferCloseupShot,
    preferWideOrMedium,
  };
}

function gerakRewardFase(
  fasePacing: FasePacing,
  intent: ArahanVisualIntent,
  gerak: number
): number {
  if (fasePacing === "opening" || intent.preferAction) return gerak;
  if (intent.preferMasalah || intent.preferHasil) return 0.85 * gerak + 0.15 * 0.7;
  if (intent.preferDetail) return 0.55 * gerak + 0.45 * (1 - Math.abs(gerak - 0.45));
  return 0.7 * gerak + 0.3 * 0.65;
}

const STOPWORDS_ARAHAN = new Set([
  "yang", "dan", "atau", "dengan", "pada", "untuk", "buat", "dari", "saat", "sambil",
  "terlihat", "menunjukkan", "tampilkan", "menampilkan", "video", "klip", "adegan", "shot",
  "foto", "gambar", "produk", "secara", "agar", "biar", "lebih", "sangat", "sedang",
]);

function tokenizeArahanVisual(arahan: string): string[] {
  return String(arahan || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOPWORDS_ARAHAN.has(w));
}

const AFFILIATE_CONCEPT_GROUPS: string[][] = [
  ["kusam", "cerah", "glowing", "bersinar", "bright", "radiant", "bening", "fresh"],
  ["melar", "elastis", "stretch", "lentur", "karet", "ditarik", "fleksibel"],
  ["adem", "sejuk", "katun", "nyaman", "ringan", "breathable", "dingin"],
  ["jahitan", "benang", "rapi", "kuat", "kokoh", "awet", "tebal", "rapat"],
  ["halus", "lembut", "serat", "tekstur", "kain", "bahan", "soft"],
  ["bocor", "rembes", "tumpah", "tahan_air", "waterproof", "anti_air", "kering"],
  ["gerah", "panas", "pengap", "keringat", "sesak", "sumuk"],
  ["oles", "usap", "aplikasi", "pakai", "kenakan", "dipakai", "pakaikan"],
  ["semprot", "spray", "tetes", "tuang", "pompa"],
  ["tarik", "regang", "kibas", "putar", "angkat", "goyang"],
  ["wajah", "muka", "kulit", "pipi", "pori", "dahi"],
  ["pinggang", "karet", "perut", "pinggul"],
  ["baju", "kaos", "atasan", "kemeja", "gamis", "outfit", "tunik", "outer"],
  ["celana", "bawahan", "rok", "legging", "kulot", "chino"],
  ["jerawat", "komedo", "bruntusan", "noda", "flek", "mulus"],
  ["lembab", "hidrasi", "melembabkan", "dehidrasi", "glow"],
  ["kemasan", "botol", "box", "packaging", "unbox", "wadah", "jar", "tube"],
  ["promo", "diskon", "keranjang", "checkout", "order", "beli", "murah", "hemat"],
  ["serum", "cream", "krim", "lotion", "toner", "sunscreen", "sabun", "cleanser"],
  ["keramik", "tile", "ubin", "granit", "marmer", "porselen", "permukaan", "motif", "corak", "finishing", "glossy", "matte"],
];

const TOKEN_TO_CONCEPT_IDS = new Map<string, string[]>();
AFFILIATE_CONCEPT_GROUPS.forEach((group, idx) => {
  const cid = `__k_${idx}`;
  for (const raw of group) {
    for (const part of raw.split("_")) {
      if (part.length < 3) continue;
      const prev = TOKEN_TO_CONCEPT_IDS.get(part) || [];
      if (!prev.includes(cid)) prev.push(cid);
      TOKEN_TO_CONCEPT_IDS.set(part, prev);
    }
    const prevFull = TOKEN_TO_CONCEPT_IDS.get(raw) || [];
    if (!prevFull.includes(cid)) prevFull.push(cid);
    TOKEN_TO_CONCEPT_IDS.set(raw, prevFull);
  }
});

export function ekspansiKonsepSemantik(tokens: string[]): string[] {
  const out = expandSharedSemanticTokens(tokens);
  for (const raw of tokens) {
    const t = String(raw || "").trim().toLowerCase();
    if (!t) continue;
    out.add(t);
    const cids = TOKEN_TO_CONCEPT_IDS.get(t);
    if (cids) {
      for (const c of cids) out.add(c);
    }
  }
  return [...out];
}

export function evaluateClaimToProof(params: {
  slotInfo: Record<string, any>;
  unit: VisualUnitAnalysis;
  videoRole?: MediaRole;
  filenameTokens?: string[];
  intent?: ArahanVisualIntent;
  semanticSim?: number | null;
}): {
  skor_bukti_klaim: number;
  status_bukti: "kuat" | "cukup" | "perlu_cek";
  catatan_bukti: string;
} {
  const { slotInfo, unit, videoRole, filenameTokens = [], semanticSim } = params;
  const fasePacing: FasePacing = slotInfo.fase_pacing || "body";
  const arahanVisual = String(slotInfo.arahan_visual || slotInfo.visual_cue || "").trim();
  const bpIntent: BlueprintIntent =
    slotInfo.intent_visual ||
    extractBlueprintIntent(
      String(slotInfo.teks_asli || ""),
      arahanVisual,
      fasePacing,
      slotInfo.label_bukti || []
    );

  const tokenize = (text?: string) =>
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3);

  const rawUnitTokens = [
    ...filenameTokens.map((t) => t.toLowerCase()),
    ...(unit.visual_tags || []).map((t) => String(t).toLowerCase()),
    ...(unit.visible_actions || []).map((t) => String(t).toLowerCase()),
    ...(unit.visible_objects || []).map((t) => String(t).toLowerCase()),
    ...tokenize(unit.visual_summary),
    ...tokenize(unit.event_label),
    ...(unit.content_category ? unit.content_category.split("_") : []),
  ];
  const unitSemanticSet = new Set<string>(ekspansiKonsepSemantik(rawUnitTokens));

  const matchesSemantic = (tok: string): boolean => {
    const low = tok.toLowerCase();
    if (unitSemanticSet.has(low)) return true;
    const cids = TOKEN_TO_CONCEPT_IDS.get(low);
    return Boolean(cids && cids.some((c) => unitSemanticSet.has(c)));
  };

  const clauseProfile = classifyClauseIllustration(
    String(slotInfo.teks_asli || ""),
    String(slotInfo.segmen_nama || slotInfo.peran_alur || ""),
    arahanVisual
  );
  const matchedActions = bpIntent.aksi_bukti.filter((a) => matchesSemantic(a));
  const matchedObjects = bpIntent.objek_fokus.filter((o) => matchesSemantic(o));
  const arahanTokens = tokenizeArahanVisual(arahanVisual);
  const matchedArahan = arahanTokens.filter((t) => matchesSemantic(t));
  const textTokens = tokenize(String(slotInfo.teks_asli || "")).filter(
    (t) => !STOPWORDS_ARAHAN.has(t)
  );
  const matchedSpokenConcepts = textTokens.filter((t) => matchesSemantic(t));
  const matchedMetaphors = clauseProfile.metaphorProxyTokens.filter((m) => matchesSemantic(m));

  let score = 58;
  score += Math.min(20, matchedActions.length * 10);
  score += Math.min(14, matchedObjects.length * 7);
  score += Math.min(10, matchedArahan.length * 4);
  if (matchedMetaphors.length > 0) {
    score += Math.min(12, matchedMetaphors.length * 6);
  }
  if (matchedActions.length + matchedObjects.length === 0 && matchedSpokenConcepts.length > 0) {
    score += Math.min(14, matchedSpokenConcepts.length * 6);
  }
  if (typeof semanticSim === "number" && semanticSim > 0.36) {
    score += Math.min(16, Math.round((semanticSim - 0.36) * 34));
  }

  const shot = unit.jenis_bidikan || "medium";
  if (bpIntent.shot_grammar === "macro_closeup" || clauseProfile.intent === "macro_proof") {
    if (shot === "close-up" || unit.content_category === "detail_produk" || videoRole === "detail") {
      score += 11;
    } else if (shot === "wide") {
      score -= 10;
    }
  } else if (bpIntent.shot_grammar === "hand_interaction") {
    if (shot === "close-up" || shot === "action" || unit.content_category === "demo_pemakaian" || unit.content_category === "detail_produk") {
      score += 9;
    }
  } else if (bpIntent.shot_grammar === "body_fit" || bpIntent.shot_grammar === "wide_context") {
    if (shot === "medium" || shot === "wide" || shot === "action" || videoRole === "demo" || unit.content_category === "demo_pemakaian") {
      score += 10;
    } else if (shot === "close-up") {
      score -= 7;
    }
  } else if (bpIntent.shot_grammar === "dynamic_action") {
    if (shot === "action" || unit.is_action_peak || unit.gerak >= 0.56) {
      score += 10;
    }
  }

  if (unit.is_action_peak) score += 9;
  if (unit.vision_score != null) score += Math.round((unit.vision_score - 62) * 0.25);
  if (unit.kontras_ketajaman >= 0.55) score += 5;
  if (unit.is_unusable) score -= 36;

  // Negative Contradiction Matrix check: penalize severe narrative-visual mismatch
  const contradiction = computeIllustrationContradictionPenalty({
    clauseProfile,
    unitCategory: unit.content_category,
    unitPolarity: unit.polarity || null,
    unitSummary: [unit.event_label, unit.visual_summary].filter(Boolean).join(" "),
    unitTags: unit.visual_tags || [],
    antiMatchTags: unit.anti_match_tags || [],
    clauseTokens: textTokens,
    unitMood: unit.emotion_mood,
    motionLevel: unit.gerak,
  });
  if (contradiction.penaltyNorm > 0) {
    score -= Math.round(contradiction.penaltyNorm * 95);
  }
  if (unit.polarity && clauseProfile.polarity !== "neutral" && unit.polarity === clauseProfile.polarity) {
    score += 7;
  }

  const hasSemanticInfo = Boolean(unit.visual_summary || unit.event_label || (unit.visual_tags && unit.visual_tags.length));
  const totalEvidenceHits =
    matchedActions.length +
    matchedObjects.length +
    matchedArahan.length +
    matchedSpokenConcepts.length +
    matchedMetaphors.length;
  if (
    bpIntent.wajib_visual_jelas &&
    totalEvidenceHits === 0 &&
    !(typeof semanticSim === "number" && semanticSim >= 0.52) &&
    hasSemanticInfo &&
    (unit.content_category === "broll" || (videoRole === "umum" && !unit.is_action_peak))
  ) {
    score -= 15;
  }

  const finalScore = Math.max(15, Math.min(99, Math.round(score)));
  const status: "kuat" | "cukup" | "perlu_cek" =
    finalScore >= 74 ? "kuat" : finalScore >= 54 ? "cukup" : "perlu_cek";

  const matchedAll = [
    ...new Set([...matchedActions, ...matchedObjects, ...matchedArahan, ...matchedMetaphors, ...matchedSpokenConcepts]),
  ].slice(0, 3);
  const deskripsiVisual = unit.event_label || unit.visual_summary || "";
  let catatan = "";
  if (contradiction.reason && status === "perlu_cek") {
    catatan = contradiction.reason;
  } else if (status === "kuat") {
    catatan = deskripsiVisual
      ? `Bukti visual kuat: ${deskripsiVisual}${matchedAll.length ? ` (${matchedAll.join(", ")})` : ""}`
      : `Bukti visual kuat${matchedAll.length ? ` (${matchedAll.join(", ")})` : ` (${shot})`}`;
  } else if (status === "cukup") {
    catatan = deskripsiVisual
      ? `Selaras adegan: ${deskripsiVisual}`
      : `Kualitas & framing memadai (${shot})`;
  } else {
    const kebutuhan = [...bpIntent.aksi_bukti, ...bpIntent.objek_fokus, ...arahanTokens].slice(0, 2);
    catatan = kebutuhan.length
      ? `Perlu cek: naskah menyebut ${kebutuhan.join("/")}, visual terpilih ${deskripsiVisual || shot}`
      : `Perlu cek kesesuaian visual (${unit.is_unusable ? "kualitas gambar rendah" : deskripsiVisual || shot})`;
  }

  return {
    skor_bukti_klaim: finalScore,
    status_bukti: status,
    catatan_bukti: catatan,
  };
}


/**
 * Gelombang 13: kata kunci utama slot; slot lama/proyek lama tanpa
 * anotasi narasi diekstrak di tempat dari teks+panduan+kategori/merek
 * brief agar gerbang kata kunci tetap bekerja.
 */
export function kataKunciUtamaSlotServer(
  slotInfo: Record<string, any>,
  slotIdx: number,
  productName?: string | null,
  productCategory?: string | null
): Record<string, any> | null {
  if (slotInfo.kata_kunci_utama?.id) return slotInfo.kata_kunci_utama;
  if (Array.isArray(slotInfo.kata_kunci)) return null;
  anotasiKataKunciSlot(slotInfo, {
    kategori: productCategory || slotInfo.kategori_produk || null,
    merek: productName || null,
    indeksSlot: slotIdx,
  });
  return slotInfo.kata_kunci_utama || null;
}

/** Label bukti adegan unit: heuristik metadata lama + label vision baru. */
export function labelBuktiUnitServer(
  unit: VisualUnitAnalysis,
  merek?: string | null,
  kategori?: string | null
): LabelBuktiAdegan[] {
  const heuristik = labelBuktiDariMetadata({
    visual_summary: unit.visual_summary || null,
    event_label: unit.event_label || null,
    content_category: unit.content_category || null,
    visual_tags: unit.visual_tags || [],
    visible_objects: unit.visible_objects || [],
    visible_actions: unit.visible_actions || [],
    visible_parts: unit.visible_parts || [],
    keadaan_produk: unit.keadaan_produk || null,
    merek_terbaca: unit.merek_terbaca || null,
    visible_text_ocr: unit.visible_text_ocr || [],
    warna_dominan_produk: unit.warna_dominan_produk || null,
    merek: merek || null,
    kategori: kategori || unit.kategori_produk || null,
  });
  const gabung = new Map<string, LabelBuktiAdegan>();
  for (const l of heuristik) gabung.set(l.label, l);
  for (const label of unit.label_bukti_visual || []) {
    const lama = gabung.get(label);
    if (!lama || lama.keyakinan < 0.95) {
      gabung.set(label, {
        label,
        keyakinan: 0.95,
        alasan: "Label bukti eksplisit vision (label_bukti_visual)",
      });
    }
  }
  return [...gabung.values()];
}

/** Nilai bukti satu unit terhadap kata kunci utama (ringkas) slot. */
export function nilaiBuktiKataKunciUnitServer(params: {
  unit: VisualUnitAnalysis;
  utama: Record<string, any> | null;
  segmen?: string | null;
  merek?: string | null;
  kategori?: string | null;
  labelBukti?: LabelBuktiAdegan[];
}): HasilNilaiBukti | null {
  const { unit, utama } = params;
  if (!utama?.id) return null;
  return nilaiKandidatBuktiKataKunci({
    kataKunci: {
      id: utama.id,
      kategori: utama.kategori,
      kelompok: utama.kelompok,
      label: utama.label,
      kekuatan: utama.kekuatan,
      prioritas: utama.prioritas ?? 80,
      teksCocok: utama.teks_cocok || utama.teks || "",
      posisiMulai: 0,
      posisiSelesai: 0,
      fraksiPosisi: 0,
      detikJangkar: utama.detik_jangkar ?? null,
      sumber: utama.sumber || "vo",
      diperkuatPanduan: Boolean(utama.diperkuat_panduan),
      dinamis: utama.dinamis ?? null,
      merek: utama.merek ?? null,
      warna: utama.warna ?? null,
      kunciSegmen: utama.kunci_segmen ?? null,
      masalah: Boolean(utama.masalah),
      labelBukti: utama.label_bukti || [utama.id],
      labelPendukung: utama.label_pendukung || [],
      visualWajib: utama.visual_wajib || "",
      visualTerlarang: [],
      saranShot: utama.saran_shot || "",
    } as never,
    kategori: params.kategori || utama.kategori || null,
    labelBuktiAdegan:
      params.labelBukti ||
      labelBuktiUnitServer(unit, params.merek || utama.merek, params.kategori),
    segmen: params.segmen || null,
  });
}

export function skorUnitDasar(params: {
  slotIdx: number;
  slotInfo: Record<string, any>;
  unit: VisualUnitAnalysis;
  durasiVideo: number[];
  cfg: KonfigurasiData;
  videoRole?: MediaRole;
  filenameTokens?: string[];
  strategiHook?: StrategiHook;
  sliceIndex?: number;
  sliceTotal?: number;
  semanticSim?: number | null;
  productName?: string | null;
  productCategory?: string | null;
  totalSlots?: number;
}): ScoredCandidate {
  const {
    slotIdx,
    slotInfo,
    unit,
    durasiVideo,
    cfg,
    videoRole,
    filenameTokens = [],
    strategiHook = "auto",
    sliceIndex,
    sliceTotal,
    semanticSim,
    productName = null,
    productCategory = null,
    totalSlots,
  } = params;
  const butuh = Math.max(0.25, Number(slotInfo.akhir) - Number(slotInfo.mulai));
  const segLabel = String(
    slotInfo.segmen_nama || slotInfo.peran_alur || (slotIdx === 0 ? "Pembuka" : "Isi")
  );
  const fasePacing: FasePacing =
    slotInfo.fase_pacing ||
    (slotIdx === 0 || slotInfo.peran_alur === "Hook"
      ? "opening"
      : slotInfo.peran_alur === "CTA"
        ? "closing"
        : "body");
  const arahanVisual = String(slotInfo.arahan_visual || slotInfo.visual_cue || "").trim();
  const intent = extractVisualIntentFromArahan(
    arahanVisual,
    fasePacing,
    slotInfo.label_bukti || []
  );

  // Gelombang 13: bukti kata kunci utama + bonus lunak kandidat ini.
  const kataKunciUtama = kataKunciUtamaSlotServer(
    slotInfo,
    slotIdx,
    productName,
    productCategory
  );
  const merekKataKunci =
    kataKunciUtama?.merek || ekstrakMerekDariNamaProduk(productName) || null;
  const labelBuktiUnit = kataKunciUtama
    ? labelBuktiUnitServer(unit, merekKataKunci, productCategory)
    : [];
  const nilaiKataKunci = kataKunciUtama
    ? nilaiBuktiKataKunciUnitServer({
        unit,
        utama: kataKunciUtama,
        segmen: segLabel,
        merek: merekKataKunci,
        kategori: productCategory,
        labelBukti: labelBuktiUnit,
      })
    : null;
  const tingkatKataKunci =
    nilaiKataKunci?.status === "terbukti"
      ? 2
      : nilaiKataKunci?.status === "pendukung"
        ? 1
        : 0;
  let bonusLunakKataKunci = 0;
  if (Array.isArray(slotInfo.kata_kunci)) {
    for (const lunak of slotInfo.kata_kunci) {
      if (lunak?.kekuatan !== "lunak" || lunak.id === kataKunciUtama?.id) continue;
      const nilaiLunak = nilaiBuktiKataKunciUnitServer({
        unit,
        utama: lunak,
        segmen: segLabel,
        merek: merekKataKunci,
        kategori: productCategory,
        labelBukti: labelBuktiUnit.length
          ? labelBuktiUnit
          : labelBuktiUnitServer(unit, merekKataKunci, productCategory),
      });
      if (nilaiLunak && !nilaiLunak.terlarangSegmen) {
        bonusLunakKataKunci += nilaiLunak.skor * 0.12;
      }
    }
    bonusLunakKataKunci = Math.min(0.25, bonusLunakKataKunci);
  }

  // Action-Apex Peak Centering + Vocal-Stress Synchronization (unified shared editorial helper)
  const vocalStressRel =
    cfg.prosody_sync !== false &&
    typeof slotInfo.vocal_stress_time === "number" &&
    Number.isFinite(slotInfo.vocal_stress_time) &&
    slotInfo.vocal_stress_time >= Number(slotInfo.mulai || 0) &&
    slotInfo.vocal_stress_time <= Number(slotInfo.akhir || 0)
      ? Math.max(
          0.08,
          Math.min(butuh - 0.08, Number(slotInfo.vocal_stress_time) - Number(slotInfo.mulai || 0))
        )
      : null;
  const alignedOffset = computeAlignedSlotClipOffset({
    unitStart: unit.a,
    unitEnd: unit.b,
    slotDuration: butuh,
    isOpeningHook: slotIdx === 0 || fasePacing === "opening",
    prosodySyncEnabled: cfg.prosody_sync !== false,
    vocalStressRel,
    isActionPeak: Boolean(unit.is_action_peak),
    apexStart: unit.apex_start,
    apexEnd: unit.apex_end,
    apexPeakT: unit.apex_peak_t,
    preRollStart: unit.pre_roll_start,
    peakMotionOffset: unit.peak_motion_offset,
    peakSharpnessOffset: unit.peak_sharpness_offset,
    gerakAwal: unit.gerak_awal,
    preferActionOrDemo: Boolean(intent.preferAction || intent.preferMasalah || videoRole === "demo"),
  });
  const sceneEnd = Math.min(unit.b, unit.scene_trimmed_end ?? unit.b);
  const startOffset = Math.min(alignedOffset.startOffset, Math.max(unit.a, sceneEnd - 0.25));
  const apexSyncOffsetMs = alignedOffset.apexSyncOffsetMs;
  const availFromOffset = Math.max(0.25, sceneEnd - startOffset);
  const panjang = Math.min(butuh, availFromOffset);
  const faktor = butuh / Math.max(0.1, panjang);
  // Gelombang 8: jendela final bisa dibentuk ulang sebagai jendela mikro
  // unboxing pada slot pengenalan (di bawah, sesudah pilar/anchor tahu).
  let mulaiFinal = startOffset;
  let panjangFinal = panjang;
  let faktorFinal = faktor;
  const bobot =
    BOBOT_FASE_PACING[fasePacing] ||
    BOBOT_KRITERIA_PERAN[String(slotInfo.peran_alur || "")] ||
    BOBOT_FASE_PACING.body;

  const jenisBidikan = unit.jenis_bidikan || "medium";
  const gerakan = unit.gerak;
  const gerakAwal = unit.gerak_awal ?? gerakan;
  const kejelasanBase =
    unit.kontras_ketajaman * 0.55 +
    (unit.sharpness_center ?? unit.kontras_ketajaman) * 0.15 +
    unit.kecemerlangan * 0.3;
  const kejelasan = Number(
    Math.min(
      0.98,
      unit.vision_score != null
        ? kejelasanBase * 0.65 + (unit.vision_score / 100) * 0.35
        : kejelasanBase
    ).toFixed(3)
  );

  const centerFocusScore = unit.sharpness_center ?? unit.kontras_ketajaman;
  const effGerakForDemo =
    videoRole === "demo"
      ? Number((Math.min(gerakan, 0.75) * 0.7 + centerFocusScore * 0.3).toFixed(3))
      : gerakan;
  let dayaTarik = Number(
    (
      videoRole === "demo"
        ? 0.34 * gerakRewardFase(fasePacing, intent, effGerakForDemo) + 0.66 * kejelasan
        : 0.45 * gerakRewardFase(fasePacing, intent, gerakan) + 0.55 * kejelasan
    ).toFixed(3)
  );
  if (fasePacing === "opening") {
    dayaTarik = Number(
      (
        videoRole === "demo"
          ? 0.3 * gerakAwal + 0.2 * effGerakForDemo + 0.5 * kejelasan
          : 0.42 * gerakAwal + 0.23 * gerakan + 0.35 * kejelasan
      ).toFixed(3)
    );
  }

  let bukti = (slotInfo.label_bukti || []).length ? 0.58 : 0.62;
  if (intent.preferDetail || intent.preferDemo || (slotInfo.label_bukti || []).length) {
    const detailBonus =
      intent.preferCloseupShot && jenisBidikan === "close-up"
        ? 0.26
        : jenisBidikan === "close-up"
          ? 0.2
          : jenisBidikan === "medium"
            ? 0.14
            : 0.06;
    bukti = Number(Math.min(0.96, 0.45 + unit.kontras_ketajaman * 0.35 + detailBonus).toFixed(3));
  }

  const narasi = Number(
    Math.min(0.95, 0.5 + kejelasan * 0.35 + (faktor <= 1.1 ? 0.1 : 0)).toFixed(3)
  );
  const informasi = Number(Math.min(0.95, 0.45 + unit.kontras_ketajaman * 0.45).toFixed(3));

  const gerakWeightMult = videoRole === "demo" ? 0.72 : 1.0;
  let dasar =
    (bobot.daya_tarik || 0.2) * dayaTarik +
    (bobot.narasi || 0.2) * narasi +
    (bobot.kejelasan || 0.2) * kejelasan +
    (bobot.gerakan || 0.1) * gerakWeightMult * (fasePacing === "opening" ? gerakAwal : effGerakForDemo) +
    (bobot.informasi || 0.1) * informasi +
    (bobot.bukti || 0.2) * bukti;

  if (unit.is_unusable) {
    dasar -= 0.65;
  } else {
    const isCrispDetailUnit =
      videoRole === "detail" ||
      jenisBidikan === "close-up" ||
      (unit.macro_detail_quality ?? 0) >= 0.42;
    if ((unit.shake_ratio ?? 0) > 0.45) {
      dasar -= 0.18 * (unit.shake_ratio ?? 0);
    }
    if ((unit.freeze_ratio ?? 0) >= 0.85 && !isCrispDetailUnit) {
      dasar -= 0.55;
    } else if ((unit.freeze_ratio ?? 0) >= 0.55 && !isCrispDetailUnit) {
      dasar -= 0.26;
    }
  }

  // Opening hook energy & Scroll-Stopper action check
  if (fasePacing === "opening") {
    const isStrongCalmDemo =
      videoRole === "demo" &&
      kejelasan >= 0.58 &&
      (Boolean(unit.is_action_peak) || (unit.vision_score ?? 0) >= 65);
    const hasInteractionOrAction =
      Boolean(unit.is_action_peak) ||
      unit.content_category === "demo_pemakaian" ||
      jenisBidikan === "action";
    if (hasInteractionOrAction && gerakan >= 0.42) {
      dasar += 0.16;
    }
    if (gerakAwal < cfg.ambang_gerak_hook_min && !isStrongCalmDemo && !unit.is_action_peak) {
      dasar -= cfg.penalti_hook_statis * 1.25;
    } else if (gerakAwal >= 0.62 && kejelasan >= 0.6) {
      dasar += cfg.bonus_hook_atraktif;
    }
    if (jenisBidikan === "close-up" && gerakAwal < 0.38 && !intent.preferCloseupShot) {
      dasar -= cfg.penalti_hook_closeup_lambat;
    }
    if ((strategiHook === "bukti_ekstrem" || strategiHook === "value_anchor") && slotIdx === 0) {
      if (videoRole === "detail" || jenisBidikan === "close-up") dasar += 0.13;
    } else if (
      (strategiHook === "pain_callout" ||
        strategiHook === "larangan" ||
        strategiHook === "before_after") &&
      slotIdx === 0
    ) {
      if (videoRole === "demo" || jenisBidikan === "action") dasar += 0.13;
    }
  }

  // Soft upload-bucket prior: extracted scenes are treated as one unified Scene Library;
  // bucket tag (demo/detail/hybrid) is only a weak initial tie-breaker, never a rigid rule.
  if (videoRole === "demo") {
    if (intent.preferDemo) dasar += 0.06;
    else if (intent.preferMasalah || intent.preferHasil) dasar += 0.04;
    else if (fasePacing === "opening") dasar += 0.04;
  } else if (videoRole === "detail") {
    if (intent.preferDetail) dasar += 0.05;
    else if (fasePacing === "closing") dasar += 0.04;
  } else if (videoRole === "hybrid") {
    dasar += intent.preferDemo || intent.preferDetail ? 0.04 : 0.02;
  }

  // Timestamp slice rotation when multiple scripts share long master footage
  if (sliceTotal && sliceTotal > 1 && sliceIndex != null) {
    const durVSlice = Math.max(0.5, durasiVideo[unit.video] || 1);
    const normIdx = ((sliceIndex % sliceTotal) + sliceTotal) % sliceTotal;
    const unitMidRatio = Math.min(0.999, Math.max(0, (unit.a + unit.durasi * 0.5) / durVSlice));
    const targetStart = normIdx / sliceTotal;
    const targetEnd = (normIdx + 1) / sliceTotal;
    if (unitMidRatio >= targetStart && unitMidRatio <= targetEnd) {
      dasar += 0.26;
    } else {
      const dist = unitMidRatio < targetStart ? targetStart - unitMidRatio : unitMidRatio - targetEnd;
      dasar -= Math.min(0.18, 0.08 + dist * 0.25);
    }
  }

  // Framing preference from arahan_visual + structured blueprint spec
  const reqShotType = slotInfo.required_shot_type as string | undefined;
  const reqUnboxingStage = slotInfo.required_unboxing_stage as string | undefined;
  if (reqShotType && jenisBidikan === reqShotType) {
    dasar += 0.16;
  } else if (intent.preferCloseupShot && jenisBidikan === "close-up") {
    dasar += 0.14;
  } else if (intent.preferWideOrMedium && (jenisBidikan === "wide" || jenisBidikan === "medium" || jenisBidikan === "action")) {
    dasar += 0.12;
  }
  if (
    reqUnboxingStage &&
    reqUnboxingStage !== "none" &&
    unit.unboxing_stage &&
    unit.unboxing_stage !== "none"
  ) {
    if (
      unit.unboxing_stage === reqUnboxingStage ||
      unit.unboxing_stage === "full_unboxing_sequence"
    ) {
      dasar += 0.2;
    } else {
      dasar += 0.08;
    }
  }

  // Primary semantic matching: Gagaswara arahan_visual + spoken synonyms + metaphor proxies + kata_visual + label_bukti
  const clauseProfile = classifyClauseIllustration(
    String(slotInfo.teks_asli || ""),
    segLabel,
    arahanVisual
  );
  const arahanTokens = tokenizeArahanVisual(arahanVisual);
  const spokenConceptTokens = tokenizeArahanVisual(String(slotInfo.teks_asli || ""));
  const slotVisualTokens: string[] = [
    ...(Array.isArray(slotInfo.kata_visual) ? slotInfo.kata_visual : []),
    ...(Array.isArray(slotInfo.label_bukti)
      ? slotInfo.label_bukti.flatMap((lb: string) => String(lb).toLowerCase().split(/[_\s]+/))
      : []),
    ...clauseProfile.metaphorProxyTokens,
    ...spokenConceptTokens,
  ].filter((t) => t.length >= 3);

  const summaryTokens = [unit.visual_summary, unit.event_label]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  const rawUnitSemantic = [
    ...filenameTokens,
    ...(unit.visual_tags || []).map((t) => String(t).toLowerCase()),
    ...(unit.visible_actions || []).map((t) => String(t).toLowerCase()),
    ...(unit.visible_objects || []).map((t) => String(t).toLowerCase()),
    ...summaryTokens,
    ...(unit.content_category ? unit.content_category.split("_") : []),
  ];
  const unitSemanticSet = new Set<string>(ekspansiKonsepSemantik(rawUnitSemantic));

  const hasConceptMatch = (tok: string): boolean => {
    const low = tok.toLowerCase();
    if (unitSemanticSet.has(low)) return true;
    const cids = TOKEN_TO_CONCEPT_IDS.get(low);
    return Boolean(cids && cids.some((c) => unitSemanticSet.has(c)));
  };

  const matchedArahan: string[] = [];
  for (const tok of arahanTokens) {
    if (hasConceptMatch(tok) && !matchedArahan.includes(tok)) {
      matchedArahan.push(tok);
    }
  }
  if (matchedArahan.length > 0) {
    const arahanRatio = Math.min(
      1,
      matchedArahan.length / Math.max(2, Math.min(4, arahanTokens.length))
    );
    dasar += Number((0.36 * arahanRatio).toFixed(3));
  }

  const matchedCues: string[] = [...matchedArahan];
  for (const tok of slotVisualTokens) {
    if (hasConceptMatch(tok) && !matchedCues.includes(tok)) {
      matchedCues.push(tok);
    }
  }
  const extraMatches = matchedCues.length - matchedArahan.length;
  if (extraMatches > 0) {
    const overlapRatio = Math.min(1, extraMatches / Math.max(2, Math.min(5, slotVisualTokens.length)));
    dasar += Number((0.22 * overlapRatio).toFixed(3));
  }

  if (typeof semanticSim === "number" && semanticSim > 0.36) {
    dasar += Number(Math.min(0.26, (semanticSim - 0.36) * 0.48).toFixed(3));
  }

  // Storyboard fit_roles flexible match (handles phase keywords or segment keywords)
  if (Array.isArray(unit.fit_roles) && unit.fit_roles.length) {
    const segLower = segLabel.toLowerCase();
    const fitLower = unit.fit_roles.map((r) => String(r).toLowerCase());
    const directRoleHit = fitLower.some(
      (r) =>
        r === fasePacing ||
        segLower.includes(r) ||
        (intent.preferDetail && r.includes("detail")) ||
        (intent.preferDemo && r.includes("demo")) ||
        (intent.preferMasalah && (r.includes("masalah") || r.includes("before"))) ||
        (intent.preferHasil && (r.includes("hasil") || r.includes("after")))
    );
    if (directRoleHit) dasar += 0.16;
  }

  // Visual content_category matching against arahan_visual intent & fase_pacing
  if (unit.content_category) {
    if (unit.content_category === "masalah") {
      if (intent.preferMasalah || fasePacing === "opening") {
        dasar += 0.22;
      } else if (fasePacing === "closing") {
        dasar -= 0.14;
      }
    } else if (unit.content_category === "detail_produk" || unit.content_category === "kemasan") {
      if (intent.preferDetail || fasePacing === "closing") {
        dasar += 0.18;
      } else if (intent.preferMasalah && !intent.preferDetail) {
        dasar -= 0.08;
      }
    } else if (unit.content_category === "demo_pemakaian") {
      if (intent.preferDemo) {
        dasar += 0.22;
      } else if (fasePacing === "body" || fasePacing === "opening") {
        dasar += 0.15;
      }
    } else if (unit.content_category === "hasil") {
      if (intent.preferHasil || fasePacing === "closing") {
        dasar += 0.2;
      } else if (fasePacing === "body") {
        dasar += 0.12;
      }
    }
  }

  const tagsVis = unit.tags_visual || [];
  if (intent.preferDetail && tagsVis.includes("close_up_tajam")) dasar += 0.1;
  if (intent.preferDemo && (tagsVis.includes("gerak_tinggi") || tagsVis.includes("demo_jelas"))) {
    dasar += 0.1;
  }
  if (intent.preferHasil && tagsVis.includes("cerah")) dasar += 0.08;
  if (intent.preferAction && tagsVis.includes("aksi_cepat")) dasar += 0.07;

  if (fasePacing === "closing") {
    if (unit.kontras_ketajaman >= 0.52 && unit.kecemerlangan >= 0.36 && unit.kecemerlangan <= 0.8) {
      dasar += 0.14;
    }
    if (unit.focus_y >= 0.24 && unit.focus_y <= 0.62) {
      dasar += 0.12;
    } else if (unit.focus_y > 0.74) {
      dasar -= 0.1;
    }
    if (gerakan > 0.82) {
      dasar -= 0.1;
    }
    if (tagsVis.includes("close_up_tajam") || tagsVis.includes("demo_jelas")) {
      dasar += 0.08;
    }
  }

  if (faktor > cfg.slowmo_maks) {
    dasar -= 0.18 * (faktor - cfg.slowmo_maks);
  }

  const claimEval = evaluateClaimToProof({
    slotInfo,
    unit,
    videoRole,
    filenameTokens,
    intent,
    semanticSim,
  });
  dasar += Number(((claimEval.skor_bukti_klaim - 60) * 0.0045).toFixed(4));
  const contradictionUnit = computeIllustrationContradictionPenalty({
    clauseProfile,
    unitCategory: unit.content_category,
    unitPolarity: unit.polarity || null,
    unitSummary: [unit.event_label, unit.visual_summary].filter(Boolean).join(" "),
    unitTags: unit.visual_tags || [],
    antiMatchTags: unit.anti_match_tags || [],
    clauseTokens: spokenConceptTokens,
    unitMood: unit.emotion_mood,
    motionLevel: gerakan,
  });
  if (contradictionUnit.hardReject) {
    dasar -= Math.max(0.55, contradictionUnit.penaltyNorm);
  } else if (contradictionUnit.penaltyNorm > 0) {
    dasar -= contradictionUnit.penaltyNorm;
  }
  const modalityMatch = evaluateNarrationVisualModalityMatch({
    spokenText: String(slotInfo.teks_asli || ""),
    visualCue: arahanVisual,
    spokenTokens: spokenConceptTokens,
    humanPresence: unit.human_presence,
    shotType: jenisBidikan,
    contentCategory: unit.content_category,
    hasTalkingHead: unit.has_talking_head,
    macroDetailQuality: unit.macro_detail_quality,
    isPackagingHero: unit.is_packaging_hero,
    visibleActions: unit.visible_actions,
    visibleObjects: unit.visible_objects,
    visualTags: unit.visual_tags,
    eventLabel: unit.event_label,
    visualSummary: unit.visual_summary,
  });
  if (modalityMatch.deltaNorm !== 0) {
    dasar += modalityMatch.deltaNorm;
  }
  if (unit.polarity && clauseProfile.polarity !== "neutral" && unit.polarity === clauseProfile.polarity) {
    dasar += 0.08;
  }
  if (unit.is_action_peak) {
    if (fasePacing === "opening" || intent.preferAction || intent.preferDemo || (slotInfo.label_bukti || []).length > 0) {
      dasar += 0.12;
    }
  }

  // Storytelling Layer 4: Emotional & Kinetic Energy Congruence + Stage 4 Guidance + Diegetic Audio
  const stage4EmotionRaw = String((slotInfo as any).target_emotion || "").trim();
  const stage4EnergyRaw = String((slotInfo as any).target_energy || "").trim().toLowerCase();
  const effectiveEmotionTone = slotInfo.emotion_tone || (stage4EmotionRaw || undefined);
  const effectiveEnergyScore =
    typeof slotInfo.energy_score === "number"
      ? slotInfo.energy_score
      : stage4EnergyRaw === "high"
        ? 8
        : stage4EnergyRaw === "medium"
          ? 5.5
          : stage4EnergyRaw === "low"
            ? 3
            : undefined;
  const moodBonus = scoreEmotionMoodMatch(
    effectiveEmotionTone,
    unit.emotion_mood,
    unit.warmth_score,
    unit.kecemerlangan
  );
  dasar += moodBonus;
  if (typeof effectiveEnergyScore === "number") {
    const targetGerak = Math.min(0.9, Math.max(0.2, effectiveEnergyScore / 10));
    const energyDiff = Math.abs(gerakan - targetGerak);
    if (energyDiff <= 0.18) dasar += 0.08;
    else if (energyDiff >= 0.44) dasar -= 0.08;
  }
  const reqShotNorm = String(slotInfo.required_shot_type || "").trim().toLowerCase();
  const unitShotNorm = String(unit.jenis_bidikan || "").trim().toLowerCase();
  if (reqShotNorm && unitShotNorm) {
    const isShotMatch =
      unitShotNorm.includes(reqShotNorm) ||
      (reqShotNorm.includes("close") && /close|macro|detail/.test(unitShotNorm)) ||
      (reqShotNorm.includes("medium") && /medium|mid|waist/.test(unitShotNorm)) ||
      (reqShotNorm.includes("wide") && /wide|full|establish/.test(unitShotNorm)) ||
      (reqShotNorm.includes("action") && /action|dynamic|motion/.test(unitShotNorm));
    if (isShotMatch) dasar += 0.11;
  }
  if (slotInfo.must_show_product === true) {
    if (unit.has_product_visible === true) dasar += 0.08;
    else if (unit.has_product_visible === false) dasar -= 0.22;
  }
  if (apexSyncOffsetMs != null && Math.abs(apexSyncOffsetMs) <= 180) {
    dasar += 0.09;
  }
  if (unit.has_embedded_text) {
    dasar -= 0.14;
  }
  if (
    unit.has_clean_diegetic_audio &&
    cfg.diegetic_audio_aktif !== false &&
    (slotInfo.contrast_role === "climax_payoff" || intent.preferAction || intent.preferDemo)
  ) {
    dasar += 0.05;
  }

  // Brand OCR & Packaging Hero Matching ("Solusi / Produk" beat alignment)
  const slotTextStr = String(slotInfo.teks_asli || "");
  const combinedBeatContext = `${segLabel} ${slotTextStr} ${arahanVisual}`.toLowerCase();
  const isSolutionOrProductBeat =
    /\b(solusi|produk|rekomendasi|kenalin|pakai|varian|kemasan|merek|brand|label|nametag|name\s*tag|nama)\b/i.test(
      combinedBeatContext
    ) || slotInfo.contrast_role === "resolution";

  const unitOcrTexts = Array.isArray(unit.visible_text_ocr) ? unit.visible_text_ocr : [];
  const brandScore = Number(unit.brand_visibility_score ?? 0);
  // Gelombang 11: hero tidak disintesis dari skor merek saja; false
  // eksplisit vision menang, sintesis perlu bukti kemasan.
  const packagingHero = tentukanPackagingHero({
    flagEksplisit:
      typeof unit.is_packaging_hero === "boolean" ? unit.is_packaging_hero : null,
    brandVisibilityScore: brandScore,
    contentCategory: unit.content_category,
    keadaanProduk: unit.keadaan_produk,
    unboxingStage: unit.unboxing_stage,
    isUnboxingReveal: unit.is_unboxing_reveal,
    teksBukti: [
      unit.event_label,
      unit.visual_summary,
      ...(unit.visible_objects || []),
      ...(unit.visible_parts || []),
      ...(unit.visual_tags || []),
    ],
  });
  const isPackagingHero = packagingHero === true;
  if (unitOcrTexts.length > 0) {
    const targetTokens = extractProductBrandTokens(productName, slotTextStr, arahanVisual);
    const ocrJoined = unitOcrTexts.join(" ").toLowerCase();
    const matchedBrandTokens = targetTokens.filter((tok) => ocrJoined.includes(tok));
    if (matchedBrandTokens.length > 0) {
      const cov = Math.min(1, matchedBrandTokens.length / Math.max(1, Math.min(3, targetTokens.length)));
      dasar += Number((0.2 + 0.16 * cov).toFixed(3));
    }
  }
  if (isSolutionOrProductBeat) {
    if (isPackagingHero) {
      dasar += 0.28;
    } else if (brandScore >= 0.45) {
      dasar += 0.12;
    } else if (brandScore === 0 && unitOcrTexts.length === 0 && unit.content_category === "broll") {
      dasar -= 0.08;
    }
  }

  const {
    effectiveRoiBox,
    focusX: effectiveFocusX,
    focusY: effectiveFocusY,
  } = resolvePreferredUnitFocus({
    brandFocusBox: unit.brand_focus_box,
    roiBox: unit.roi_box,
    focusX: unit.focus_x,
    focusY: unit.focus_y,
  });

  // 4-Pillar Affiliate Story Visual Selection Bias (Hook -> Brand Intro -> Detail Close-Up -> Closing)
  const pillarRes = classifyAffiliateStoryPillar({
    text: slotTextStr,
    roleOrSegment: segLabel,
    fasePacing,
    isFirstSlot: slotIdx === 0,
    isLastSlot: fasePacing === "closing",
    productName,
  });
  const slotPillar: AffiliateStoryPillar =
    (slotInfo.affiliate_pillar as AffiliateStoryPillar) || pillarRes.pillar;

  const pillarAlignment = evaluatePillarVisualAlignment({
    slotPillar,
    prefersMode: pillarRes.prefersMode,
    unitPillar: unit.affiliate_pillar,
    shotType: jenisBidikan,
    role: videoRole,
    contentCategory: unit.content_category,
    isScrollStopper: unit.is_scroll_stopper,
    isActionPeak: unit.is_action_peak,
    isPackagingHero,
    isUnboxingReveal: unit.is_unboxing_reveal,
    isPackingHero: unit.is_packing_hero,
    isProductInUse: unit.is_product_in_use,
    hasColorVariants: unit.has_color_variants,
    brandVisibilityScore: brandScore,
    macroDetailQuality: unit.macro_detail_quality,
    motionScore: gerakan,
    sharpnessScore: unit.kontras_ketajaman,
    textBlob: [unit.event_label, unit.visual_summary, ...(unit.visual_tags || [])].filter(Boolean).join(" "),
    activityPhase: unit.activity_phase,
    unboxingStage: unit.unboxing_stage,
    sceneClass: unit.scene_class,
  });
  dasar += pillarAlignment.score;

  const anchorType = resolveFourAnchorType({
    slotIdx,
    totalSlots: Math.max(slotIdx + 1, Number(totalSlots || slotInfo.total_slots || slotIdx + 1)),
    pillar: slotPillar,
    peranAlur: slotInfo.peran_alur,
    segmenNama: segLabel,
    fasePacing,
    teks: slotTextStr,
  });

  // Gelombang 8: gerbang pengenalan produk. Slot solusi tidak lagi bisa
  // dimenangkan produk dipakai model/detail/merek-beda selama ada
  // kandidat terbungkus/dikeluarkan/baru dibuka/merek ditunjukkan.
  const maksudSlot =
    slotInfo.maksud_klausa ||
    klasifikasiMaksudKlausa({
      teksKlausa: slotTextStr,
      panduanVisual: arahanVisual,
      pilar: slotPillar,
      anchorType,
    }).maksud;
  const pengenalan = nilaiPengenalanUnit({
    unit,
    slotInfo,
    slotIdx,
    pillar: slotPillar,
    anchorType,
    maksud: maksudSlot,
    productName,
    productCategory,
  });
  let jangkarMerek: string | null = null;
  if (pengenalan.slotPengenalan && pengenalan.nilai) {
    const nilai = pengenalan.nilai;
    dasar += ((nilai.skor / 100) - 0.5) * 0.7;
    if (nilai.lolos) {
      dasar += 0.45;
      // Jendela mikro unboxing: awal rangkaian -> sesudah reveal,
      // berhenti sebelum ekor/dipakai (sceneEnd = batas anti-ekor),
      // durasi minimum wajar dalam klausa, puncak sejajar kata merek.
      const jendela = bentukJendelaUnboxingMikro({
        mulai: unit.a,
        akhir: sceneEnd,
        // Awal kemasan utuh menang atas pre_roll apex (0,32 dtk sebelum
        // momen membuka) yang bisa melewati momen terbungkus.
        awalRangkaian:
          unit.awal_terbungkus ??
          unit.kemasan_utuh_mulai ??
          unit.pre_roll_start ??
          unit.a,
        puncak: unit.apex_peak_t ?? unit.apex_end ?? null,
        durasiTarget: butuh,
      });
      if (jendela.akhir > jendela.mulai + 0.2) {
        mulaiFinal = Math.max(unit.a, Math.min(jendela.mulai, sceneEnd - 0.25));
        panjangFinal = Math.min(butuh, jendela.akhir - mulaiFinal);
        const durasiMin = durasiMinimumPengenalan(butuh);
        if (panjangFinal < durasiMin) {
          const perlu = durasiMin - panjangFinal;
          const tambahAkhir = Math.min(perlu, Math.max(0, sceneEnd - (mulaiFinal + panjangFinal)));
          panjangFinal += tambahAkhir;
          const sisa = durasiMin - panjangFinal;
          if (sisa > 0) {
            const geserAwal = Math.min(sisa, Math.max(0, mulaiFinal - unit.a));
            mulaiFinal -= geserAwal;
            panjangFinal += geserAwal;
          }
        }
        panjangFinal = Number(Math.max(0.25, Math.min(butuh, panjangFinal)).toFixed(4));
        mulaiFinal = Number(Math.max(unit.a, Math.min(mulaiFinal, sceneEnd - panjangFinal)).toFixed(4));
      }
      // Jangkar kata merek: reveal/puncak mendarat saat nama merek
      // diucapkan (sinkron kata penunjuk Gelombang 7, kata merek
      // sebagai jangkar slot pengenalan).
      const merekTokens = String(pengenalan.merekDisebut || "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3);
      const kataSlot = Array.isArray(slotInfo.kata) ? slotInfo.kata : [];
      const kataMerek = kataSlot.find((k: any) => {
        const w = String(k?.kata || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        return w && merekTokens.some((t) => w === t || w.startsWith(t) || t.startsWith(w));
      });
      const puncakSumber = unit.apex_peak_t ?? unit.apex_end ?? null;
      if (kataMerek && typeof puncakSumber === "number") {
        const offsetKata = Math.max(
          0,
          Math.min(panjangFinal, Number(kataMerek.mulai || 0) - Number(slotInfo.mulai || 0))
        );
        const diinginkan = puncakSumber - offsetKata;
        let terbatas = Math.max(unit.a, Math.min(sceneEnd - panjangFinal, diinginkan));
        // Gelombang 12: jangkar apex generik tidak boleh menggeser
        // jendela terbungkus/full bermerek (tier 3) keluar momen
        // kemasan utuh demi mengejar puncak membuka/detail. Teks merek
        // besar pada bungkus adalah puncak reveal-nya sendiri.
        const tierKandidat = tierRevealUtamaServer({
          pengenalan_lolos: nilai.lolos,
          keadaan_produk: nilai.keadaan,
          rangkaian_lengkap: nilai.rangkaianLengkap,
          merek_status: pengenalan.merekStatus,
          merek_disebut: pengenalan.merekDisebut,
          merek_terbaca: unit.merek_terbaca,
          visible_text_ocr: unit.visible_text_ocr,
          unboxing_stage: unit.unboxing_stage,
          is_product_in_use: unit.is_product_in_use,
          jendela_awal_terbungkus: unit.jendela_awal_terbungkus,
        });
        if (
          tierKandidat >= 3 &&
          Math.abs(terbatas - mulaiFinal) > 0.35
        ) {
          terbatas = mulaiFinal;
        }
        if (Math.abs(terbatas - mulaiFinal) >= 0.04) {
          mulaiFinal = Number(terbatas.toFixed(4));
        }
        jangkarMerek = String(kataMerek.kata || pengenalan.merekDisebut || "");
      }
      faktorFinal = butuh / Math.max(0.1, panjangFinal);
    } else {
      dasar -= 1.15;
      if (pengenalan.merekStatus === "beda") dasar -= 0.8;
    }
    if (pengenalan.merekStatus === "cocok") dasar += 0.3;
    if (pengenalan.nilai?.rangkaianLengkap) {
      dasar += pengenalan.merekStatus === "cocok" ? 0.55 : 0.3;
    }
  } else if (pengenalan.nilai?.rangkaianLengkap && revealAwalServerAktif()) {
    // Full sequence dicadangkan untuk slot utama reveal.
    dasar -= pengenalan.peran === "pengenalan_lanjutan" ? 1.15 : 0.95;
  } else if (pengenalan.peran === "pengenalan_lanjutan" && pengenalan.nilai?.lolos) {
    dasar += 0.18;
  }

  // Kontrak semantik per slot (core bersama): struktur asli tahap 4 +
  // pilar kanonis + panduan visual + narasi; anchor ketat = syarat keras.
  const segmenSubtype =
    slotInfo.segmen_subtype ||
    slotInfo.struktur_asli?.subtype ||
    deriveSegmentSubtype({
      segmentName: slotInfo.segmen_nama || slotInfo.peran_alur,
      visualDirection: arahanVisual,
      spokenDialogue: slotTextStr,
    });
  const slotContract: VisualRequirementContract = buildSlotSemanticContract({
    slotIdx,
    totalSlots: Math.max(slotIdx + 1, Number(totalSlots || slotInfo.total_slots || slotIdx + 1)),
    pillar: slotPillar,
    peranAlur: slotInfo.peran_alur,
    segmenNama: slotInfo.segmen_nama || segLabel,
    segmentSubtype: segmenSubtype,
    structureName: slotInfo.struktur_asli?.nama_struktur || null,
    fasePacing,
    teks: slotTextStr,
    visualDirection: arahanVisual,
    requiredParts: Array.isArray(slotInfo.label_bukti)
      ? slotInfo.label_bukti.map((x: unknown) => String(x))
      : [],
    preferredShotScale:
      intent.preferCloseupShot || anchorType === "DETAIL_PRODUK" ? "close-up" : null,
    clauseIntent: clauseProfile.intent,
    requireBrandVisible: slotPillar === "solusi_produk" || isSolutionOrProductBeat,
    aiContract: slotInfo.visual_contract || null,
    slotPengenalanProduk: pengenalan.slotPengenalan,
    merekDisebut: pengenalan.merekDisebut,
    productIntroAktif: productIntroAktif(),
    maksudKlausa: maksudSlot,
  });
  const contractEval = evaluateContractVisualMatch(slotContract, {
    polarity: unit.polarity || null,
    shotType: jenisBidikan,
    role: videoRole,
    contentCategory: unit.content_category,
    activityPhase: unit.activity_phase,
    unboxingStage: unit.unboxing_stage,
    isScrollStopper: unit.is_scroll_stopper,
    scrollStopScore: unit.scroll_stop_score,
    isActionPeak: unit.is_action_peak,
    isPackagingHero,
    isUnboxingReveal: unit.is_unboxing_reveal,
    isPackingHero: unit.is_packing_hero,
    isProductInUse: unit.is_product_in_use,
    hasColorVariants: unit.has_color_variants,
    brandVisibilityScore: brandScore,
    macroDetailQuality: unit.macro_detail_quality,
    motionScore: gerakan,
    sharpnessScore: unit.kontras_ketajaman,
    visibleParts: unit.visible_parts,
    visibleObjects: unit.visible_objects,
    visibleActions: unit.visible_actions,
    visualTags: unit.visual_tags,
    eventLabel: unit.event_label,
    visualSummary: unit.visual_summary,
    emptyMomentType: unit.empty_moment_type,
    hasProductVisible: unit.has_product_visible,
    hasMeaningfulActivity: unit.has_meaningful_activity,
    visibleTextOcr: unitOcrTexts,
    sceneClass: unit.scene_class,
    unitPillar: unit.affiliate_pillar,
    freezeRatio: unit.freeze_ratio,
    humanPresence: unit.human_presence,
    // Gelombang 5: propagasi varian/anti-match agar kontradiksi warna/aksi
    // benar-benar jadi gate, termasuk slot PENDUKUNG.
    variantKey: (unit as any).variant_key || null,
    warnaDominanProduk: unit.warna_dominan_produk || null,
    varianLabel: unit.varian_label || null,
    antiMatchTags: unit.anti_match_tags || [],
    keadaanProduk: pengenalan.nilai?.keadaan || unit.keadaan_produk || null,
    keadaanKeyakinan: pengenalan.nilai?.keyakinan ?? unit.keadaan_produk_keyakinan ?? null,
    merekTerbaca: unit.merek_terbaca || null,
    pengenalanLolos: pengenalan.nilai ? pengenalan.nilai.lolos : null,
    pengenalanSkor: pengenalan.nilai ? pengenalan.nilai.skor : null,
    pengenalanGagal: pengenalan.nilai ? pengenalan.nilai.gagal : null,
    merekStatus: pengenalan.merekStatus,
  });
  dasar += contractEval.score;
  // Gate menentukan: kegagalan syarat keras anchor tidak bisa ditebus
  // ketajaman/gerakan (bonus-bonus itu jauh lebih kecil dari penalti ini).
  const hardGate = contractEval.hardGate;
  if (hardGate.strict && !hardGate.pass) {
    dasar -= 1.1;
  }
  const alignmentAudit = buildSlotAlignmentAudit({
    contract: slotContract,
    contractEval,
    pillarScore: pillarAlignment.score,
    panduanVisualScore: arahanVisual
      ? Math.min(1, matchedArahan.length / Math.max(1, Math.min(4, arahanTokens.length)))
      : null,
    narrationScore:
      typeof semanticSim === "number"
        ? Math.max(0, Math.min(1, (semanticSim - 0.2) / 0.6))
        : Math.min(1, matchedCues.length / Math.max(1, Math.min(5, slotVisualTokens.length))),
    timingScore:
      apexSyncOffsetMs != null
        ? Math.max(0, 1 - Math.abs(apexSyncOffsetMs) / 600)
        : unit.is_action_peak
          ? 0.7
          : null,
    qualityScore: Math.max(
      0,
      Math.min(
        1,
        0.5 * unit.kontras_ketajaman +
          0.3 * (unit.macro_detail_quality ?? unit.kontras_ketajaman) +
          0.2 * Math.min(1, gerakan / 0.6) -
          ((unit.freeze_ratio ?? 0) >= 0.5 ? 0.15 : 0)
      )
    ),
    penaltyNorm:
      (contradictionUnit.penaltyNorm || 0) +
      (modalityMatch.deltaNorm < 0 ? Math.abs(modalityMatch.deltaNorm) : 0),
    extraReasons: [
      pillarAlignment.reason,
      ...(modalityMatch.deltaNorm > 0 && modalityMatch.reason
        ? [modalityMatch.reason]
        : []),
    ],
  });

  if (slotPillar === "hook") {
    if (unit.is_scroll_stopper || unit.affiliate_pillar === "hook") dasar += 0.14;
    if (unit.is_action_peak) dasar += 0.1;
    if ((unit.freeze_ratio ?? 0) >= 0.5 && (unit.macro_detail_quality ?? 0) < 0.42) dasar -= 0.22;
  } else if (slotPillar === "solusi_produk") {
    if (isPackagingHero || brandScore >= 0.55) dasar += 0.14;
    if (unit.is_unboxing_reveal || unit.content_category === "kemasan") dasar += 0.1;
  } else if (slotPillar === "penjelasan_produk") {
    if (pillarRes.prefersMode === "detail" && (unit.macro_detail_quality ?? 0) >= 0.58) {
      dasar += 0.12;
    }
  } else if (slotPillar === "penutup") {
    if (unit.kecemerlangan >= 0.42 && unit.kecemerlangan <= 0.82 && unit.kontras_ketajaman >= 0.55) {
      dasar += 0.08;
    }
    if (unit.motion_direction !== "erratic" && gerakan >= 0.22 && gerakan <= 0.72) {
      dasar += 0.06;
    }
  }

  // Gelombang 13 skor bukti kata kunci: keras terbukti menang besar,
  // pendukung fallback terdekat, belum_ada/terlarang segmen dihukum;
  // lunak hanya bonus (tidak pernah menggugurkan kandidat).
  if (kataKunciUtama && nilaiKataKunci) {
    if (kataKunciUtama.kekuatan === "keras") {
      if (nilaiKataKunci.terlarangSegmen) dasar -= 0.85;
      else if (nilaiKataKunci.status === "terbukti") dasar += 0.55 + nilaiKataKunci.skor * 0.45;
      else if (nilaiKataKunci.status === "pendukung") dasar += 0.16;
      else dasar -= 0.6;
    } else if (!nilaiKataKunci.terlarangSegmen) {
      dasar += nilaiKataKunci.skor * 0.22;
    }
  }
  dasar += bonusLunakKataKunci;

  const durV = Math.max(1, durasiVideo[unit.video] || 1);
  const numBin = Math.max(3, Math.round(durV / 6));
  const tengah = mulaiFinal + panjangFinal / 2;
  const bin = Math.min(numBin - 1, Math.floor((tengah / durV) * numBin));

  const roleTag = videoRole ? ` [${videoRole.toUpperCase()}]` : "";
  const cueNote = matchedCues.length ? ` · cocok "${matchedCues.slice(0, 3).join(", ")}"` : "";
  const summaryNote = unit.event_label || unit.visual_summary ? ` — ${unit.event_label || unit.visual_summary}` : "";
  const peakTag = unit.is_action_peak ? " · APEX" : "";
  return {
    unit: unit.unit,
    video: unit.video,
    mulai: mulaiFinal,
    panjang: panjangFinal,
    faktor: faktorFinal,
    level: 1,
    bin,
    frame_tengah: Math.round((mulaiFinal + panjangFinal * 0.5) / Math.max(0.1, cfg.step_sampel)),
    jenis_bidikan: jenisBidikan,
    isi_utama:
      unit.content_category ||
      (videoRole === "detail"
        ? "detail_produk"
        : videoRole === "demo"
          ? "produk_demonstrasi"
          : jenisBidikan === "close-up"
            ? "detail_produk"
            : jenisBidikan === "action"
              ? "produk_demonstrasi"
              : "produk_dengan_kemasan"),
    kategori_bukti: [...(slotInfo.label_bukti || [])],
    pakai_ulang_slot: false,
    focus_x: effectiveFocusX,
    focus_y: effectiveFocusY,
    kecemerlangan: unit.kecemerlangan,
    variasi_ulang: "normal",
    ...(videoRole ? { kategori_media: videoRole } : {}),
    skor_bukti_klaim: claimEval.skor_bukti_klaim,
    status_bukti: claimEval.status_bukti,
    catatan_bukti: claimEval.catatan_bukti,
    ...(unit.is_action_peak ? { apex_terdeteksi: true } : {}),
    ...(unit.event_label ? { event_label: unit.event_label } : {}),
    ...(effectiveRoiBox ? { roi_box: effectiveRoiBox } : {}),
    ...(unitOcrTexts.length ? { visible_text_ocr: unitOcrTexts } : {}),
    ...(brandScore > 0 ? { brand_visibility_score: brandScore } : {}),
    ...(packagingHero !== undefined ? { is_packaging_hero: packagingHero } : {}),
    ...(unit.brand_focus_box ? { brand_focus_box: unit.brand_focus_box } : {}),
    ...(unit.visual_dhash ? { visual_dhash: unit.visual_dhash } : {}),
    ...(unit.luma_avg != null ? { luma_avg: unit.luma_avg } : {}),
    ...(unit.warmth_score != null ? { warmth_score: unit.warmth_score } : {}),
    ...(unit.motion_direction ? { motion_direction: unit.motion_direction } : {}),
    ...(unit.has_clean_diegetic_audio != null
      ? { has_clean_diegetic_audio: unit.has_clean_diegetic_audio }
      : {}),
    ...(unit.diegetic_audio_rms != null ? { diegetic_audio_rms: unit.diegetic_audio_rms } : {}),
    ...(apexSyncOffsetMs != null ? { apex_sync_offset_ms: apexSyncOffsetMs } : {}),
    ...(unit.apex_start != null ? { apex_start: unit.apex_start } : {}),
    ...(unit.apex_end != null ? { apex_end: unit.apex_end } : {}),
    ...(unit.apex_peak_t != null ? { apex_peak_t: unit.apex_peak_t } : {}),
    ...(unit.emotion_mood ? { emotion_mood: unit.emotion_mood as EmotionMood } : {}),
    ...(unit.scene_class ? { scene_class: unit.scene_class } : {}),
    ...(unit.source_sha256 ? { source_sha256: unit.source_sha256 } : {}),
    affiliate_pillar: slotPillar,
    anchor_type: anchorType,
    anchor_status:
      anchorType === "PENDUKUNG"
        ? "fleksibel"
        : contractEval.meetsContract
          ? "valid"
          : "perlu_perbaikan",
    ...(unit.freeze_ratio != null ? { freeze_ratio: unit.freeze_ratio } : {}),
    scene_id: `v${unit.video}_${unit.a.toFixed(1)}_${unit.b.toFixed(1)}`,
    ...(!contractEval.meetsContract
      ? {
          unmatched_visual_gap: true,
          gap_hint: contractEval.gapHint || pillarAlignment.missingRequirementHint || null,
          ...(anchorType !== "PENDUKUNG"
            ? {
                footage_kurang: true,
                missing_reason:
                  (pengenalan.slotPengenalan && pengenalan.nilai && !pengenalan.nilai.lolos
                    ? pengenalan.nilai.gagal.join(" ")
                    : null) ||
                  contractEval.reason ||
                  pillarAlignment.missingRequirementHint ||
                  `Visual belum memenuhi syarat struktur ${anchorType}`,
                suggested_shot_to_record:
                  pengenalan.slotPengenalan
                    ? saranShotPengenalanProduk(pengenalan.merekDisebut)
                    : buildSuggestedShotForContract(slotContract, hardGate.failures) ||
                      contractEval.gapHint ||
                      buildSuggestedShotForAnchor(anchorType),
              }
            : {}),
        }
      : {}),
    ...(contradictionUnit.hardReject ||
    contractEval.hardContradiction ||
    (pengenalan.slotPengenalan && pengenalan.merekStatus === "beda")
      ? {
          hard_contradiction: true,
          footage_kurang: true,
          missing_reason:
            pengenalan.slotPengenalan && pengenalan.merekStatus === "beda"
              ? pengenalan.nilai?.gagal.join(" ") ||
                "Merek terbaca berbeda dari merek yang disebut."
              : contradictionUnit.reason || "Visual bertentangan dengan narasi",
          suggested_shot_to_record: pengenalan.slotPengenalan
            ? saranShotPengenalanProduk(pengenalan.merekDisebut)
            : buildSuggestedShotForContract(slotContract, hardGate.failures) ||
              contractEval.gapHint ||
              buildSuggestedShotForAnchor(anchorType),
        }
      : {}),
    ...(unit.has_product_visible !== undefined ? { has_product_visible: unit.has_product_visible } : {}),
    hard_gate_pass: hardGate.pass,
    hard_gate_failures: hardGate.failures.map((f) => f.code),
    ...(unit.scene_forbidden ? { scene_forbidden: true, scene_forbidden_reasons: unit.scene_forbidden_reasons || [] } : {}),
    ...(typeof unit.evidence_score === "number" ? { evidence_score: unit.evidence_score } : {}),
    ...(typeof unit.peak_inside_window === "boolean" ? { peak_inside_window: unit.peak_inside_window } : {}),
    ...(typeof unit.tail_ratio === "number" ? { tail_ratio: unit.tail_ratio } : {}),
    ...(unit.keadaan_produk || pengenalan.nilai
      ? { keadaan_produk: pengenalan.nilai?.keadaan || unit.keadaan_produk }
      : {}),
    ...(pengenalan.nilai
      ? { keadaan_produk_keyakinan: pengenalan.nilai.keyakinan }
      : unit.keadaan_produk_keyakinan != null
        ? { keadaan_produk_keyakinan: unit.keadaan_produk_keyakinan }
        : {}),
    ...(unit.merek_terbaca ? { merek_terbaca: unit.merek_terbaca } : {}),
    ...(unit.warna_dominan_produk ? { warna_dominan_produk: unit.warna_dominan_produk } : {}),
    ...(unit.varian_label ? { varian_label: unit.varian_label } : {}),
    pengenalan_peran: pengenalan.peran,
    rangkaian_lengkap: Boolean(pengenalan.nilai?.rangkaianLengkap),
    // Gelombang 12: bukti + tier ikut kandidat agar guard mutasi
    // pasca-beam (swap/rescue/re-pick/QC/reroll/anti-freeze) menilai
    // tier reveal dari bukti yang sama dengan beam.
    pengenalan_tier: tierRevealUtamaServer({
      pengenalan_lolos: pengenalan.nilai?.lolos ?? null,
      keadaan_produk: pengenalan.nilai?.keadaan || unit.keadaan_produk,
      rangkaian_lengkap: Boolean(pengenalan.nilai?.rangkaianLengkap),
      merek_status: pengenalan.merekStatus,
      merek_disebut: pengenalan.merekDisebut,
      merek_terbaca: unit.merek_terbaca,
      visible_text_ocr: unitOcrTexts,
      unboxing_stage: unit.unboxing_stage,
      is_product_in_use: unit.is_product_in_use,
      jendela_awal_terbungkus: unit.jendela_awal_terbungkus,
    }),
    // Gelombang 13: label bukti + status kata kunci ikut kandidat
    // (beam, guard mutasi, alternatif, QC membaca bukti yang sama).
    ...(labelBuktiUnit.length
      ? { label_bukti_visual: labelBuktiUnit.map((l) => l.label) }
      : unit.label_bukti_visual?.length
        ? { label_bukti_visual: unit.label_bukti_visual }
        : {}),
    ...(kataKunciUtama && nilaiKataKunci
      ? {
          kata_kunci_id: kataKunciUtama.id,
          kata_kunci_kekuatan: kataKunciUtama.kekuatan,
          kata_kunci_status: nilaiKataKunci.status,
          kata_kunci_tingkat: tingkatKataKunci,
          kata_kunci_skor: Number(nilaiKataKunci.skor.toFixed(4)),
          kata_kunci_alasan: nilaiKataKunci.alasan,
          kata_kunci_saran: nilaiKataKunci.saranShot || kataKunciUtama.saran_shot || null,
          kata_kunci_jangkar_detik: kataKunciUtama.detik_jangkar ?? null,
        }
      : {}),
    ...(unit.unboxing_stage ? { unboxing_stage: unit.unboxing_stage } : {}),
    ...(typeof unit.is_unboxing_reveal === "boolean"
      ? { is_unboxing_reveal: unit.is_unboxing_reveal }
      : {}),
    ...(typeof unit.is_product_in_use === "boolean"
      ? { is_product_in_use: unit.is_product_in_use }
      : {}),
    ...(unit.visible_objects?.length ? { visible_objects: unit.visible_objects } : {}),
    ...(unit.visible_parts?.length ? { visible_parts: unit.visible_parts } : {}),
    ...(unit.visible_actions?.length ? { visible_actions: unit.visible_actions } : {}),
    ...(unit.visual_tags?.length ? { visual_tags: unit.visual_tags } : {}),
    ...(unit.fit_roles?.length ? { fit_roles: unit.fit_roles } : {}),
    ...((unit.kategori_produk || productCategory)
      ? { kategori_produk: unit.kategori_produk || productCategory }
      : {}),
    ...(unit.jendela_awal_terbungkus ? { jendela_awal_terbungkus: true } : {}),
    ...(typeof unit.awal_terbungkus === "number"
      ? { awal_terbungkus: unit.awal_terbungkus }
      : typeof unit.kemasan_utuh_mulai === "number"
        ? { awal_terbungkus: unit.kemasan_utuh_mulai }
        : {}),
    ...(pengenalan.slotPengenalan || pengenalan.peran === "pengenalan_lanjutan"
      ? {
          slot_pengenalan_produk: pengenalan.slotPengenalan,
          merek_disebut: pengenalan.merekDisebut,
          merek_status: pengenalan.merekStatus,
          pengenalan_lolos: pengenalan.nilai?.lolos ?? null,
          pengenalan_skor: pengenalan.nilai?.skor ?? null,
          pengenalan_alasan: pengenalan.nilai?.alasan.join(" ") || null,
          pengenalan_gagal: pengenalan.nilai?.gagal || [],
          ...(jangkarMerek ? { jangkar_merek: jangkarMerek, jangkar_kata: jangkarMerek } : {}),
        }
      : {}),
    brief_klausa: buildClauseVisualBrief({
      teksKlausa: slotTextStr,
      visualDirection: arahanVisual,
      contract: slotContract,
      clauseIntent: clauseProfile.intent,
      maksudKlausa: maksudSlot,
      merekDisebut: pengenalan.merekDisebut,
      slotPengenalanProduk: pengenalan.slotPengenalan,
    }),
    skor_keselarasan: alignmentAudit,
    segmen_subtype: segmenSubtype,
    struktur_asli: alignmentAudit.struktur_asli,
    skor_detail: {
      total: Number(Math.max(-2, dasar).toFixed(4)),
      dasar: Number(Math.max(-2, dasar).toFixed(4)),
      daya_tarik: dayaTarik,
      narasi,
      kejelasan,
      gerakan,
      informasi,
      bukti,
      produk: Number(Math.min(0.95, (bukti + kejelasan) / 2).toFixed(3)),
      // Komponen keselarasan terpisah (audit per slot, 0..1; -1 = tak ada bukti)
      selaras_total: alignmentAudit.total,
      selaras_panduan_visual: alignmentAudit.komponen.panduan_visual ?? -1,
      selaras_narasi: alignmentAudit.komponen.narasi ?? -1,
      selaras_struktur: alignmentAudit.komponen.struktur ?? -1,
      selaras_coverage: alignmentAudit.komponen.coverage_bagian_aksi ?? -1,
      selaras_kontrak: alignmentAudit.komponen.kontrak_khusus ?? -1,
      selaras_timing: alignmentAudit.komponen.timing ?? -1,
      selaras_kualitas: alignmentAudit.komponen.kualitas ?? -1,
      selaras_penalti: alignmentAudit.penalti,
      syarat_keras_lolos: hardGate.pass ? 1 : 0,
      ...(kataKunciUtama && nilaiKataKunci
        ? {
            kata_kunci_skor: Number(nilaiKataKunci.skor.toFixed(4)),
            kata_kunci_tingkat: tingkatKataKunci,
          }
        : {}),
      ...(pengenalan.slotPengenalan && pengenalan.nilai
        ? {
            pengenalan_skor: pengenalan.nilai.skor,
            pengenalan_lolos: pengenalan.nilai.lolos ? 1 : 0,
            merek_cocok: pengenalan.merekStatus === "cocok" ? 1 : 0,
          }
        : {}),
    },
    alasan: `Segmen ${segLabel}${roleTag} (${jenisBidikan}${peakTag}, gerak=${gerakan.toFixed(2)}, tajam=${unit.kontras_ketajaman.toFixed(2)}${cueNote})${summaryNote}${pengenalan.slotPengenalan && pengenalan.nilai ? ` · pengenalan=${pengenalan.nilai.keadaan}/${pengenalan.merekStatus} skor=${pengenalan.nilai.skor}` : ""}${kataKunciUtama && nilaiKataKunci ? ` · kata_kunci=${kataKunciUtama.id}/${nilaiKataKunci.status}` : ""}: skor=${dasar.toFixed(3)}`,
  };
}


/**
 * Gelombang 6: anotasi struktur adegan per unit dari frame metrics yang
 * sudah ter-cache + metadata vision unit. Jendela dipotong sebelum ekor
 * (model keluar frame/mematikan kamera); adegan kosong/transisi/buram
 * ditandai terlarang agar beam tidak pernah memilihnya. Kill-switch
 * KATAKLIP_SCENE_STRUCTURE=0 mengembalikan perilaku lama.
 */
export function annotateSceneStructure(
  units: VisualUnitAnalysis[],
  frameMetricsByVideo?: Map<number, FrameVisualMetric[]>
): VisualUnitAnalysis[] {
  if (process.env.KATAKLIP_SCENE_STRUCTURE === "0") return units;
  for (const u of units) {
    const metrics = frameMetricsByVideo?.get(u.video) || [];
    const signals: SceneFrameSignal[] = metrics.map((m, i) => ({
      t: m.t,
      motion: m.motion,
      sharpness: m.sharpness,
      centerSharpness: m.centerSharpness,
      edgeDensity: m.edgeDensity,
      clippedFrac: m.clippedFrac,
      luma: m.luma,
      staticFraction: m.staticFraction,
      shake: m.shake,
      dhashDistance: i > 0 ? hammingDistanceHex64(metrics[i - 1].dhash, m.dhash) : 0,
      subjectScale:
        m.roiMaxX != null && m.roiMinX != null ? Math.max(0, m.roiMaxX - m.roiMinX) : null,
      productVisible: u.has_product_visible ?? null,
      modelVisible:
        u.human_presence && u.human_presence !== "none" ? true : u.human_presence === "none" ? false : null,
      meaningfulActivity: u.has_meaningful_activity ?? null,
      emptyMomentType: u.empty_moment_type || null,
      activityPhase: u.activity_phase || null,
    }));
    // Segmentasi shot eksplisit: unit yang menyeberangi cut keras dibatasi
    // ke shot yang memuat puncaknya.
    const shots = segmentShots(signals.filter((x) => x.t >= u.a - 0.01 && x.t <= u.b + 0.01));
    let winStart = u.a;
    let winEnd = u.b;
    if (shots.length > 1) {
      const peakShot = [...shots].sort((x, y) => y.evidenceScore - x.evidenceScore)[0];
      if (peakShot && !peakShot.forbidden) {
        winStart = Math.max(u.a, peakShot.startSec);
        winEnd = Math.min(u.b, peakShot.endSec);
      }
    }
    const shaped = shapeCandidateWindow(winStart, winEnd, signals, {
      allowStaticProduct: true,
    });
    u.scene_forbidden = shaped.hardReject || Boolean(u.is_unusable);
    u.scene_forbidden_reasons = shaped.rejectReasons;
    u.evidence_score = shaped.evidenceScore;
    u.peak_inside_window = shaped.peakInsideWindow;
    u.tail_ratio = shaped.tailRatio;
    u.scene_peak_sec = shaped.peakSec;
    u.scene_trimmed_end = shaped.endSec;
    u.scene_trimmed_start = shaped.startSec;
    if (shaped.hardReject) {
      u.is_unusable = true;
      u.unusable_reason = u.unusable_reason || shaped.rejectReasons.join("; ");
    }
  }

  // Gelombang 18: segmen kosong piksel yang tidak menjadi unit
  // vision (ekor meja kosong sesudah pilihan warna, kosong di
  // tengah detail) disintesis menjadi unit penanda terlarang dari
  // frame metrics yang sudah ada. Tanpa penanda ini inventaris
  // perencana tidak tahu rentang kosongnya: unit induk campuran
  // produk->kosong tampak bersih utuh dan jendelanya masuk meja
  // kosong (output nyata 19,0-22,7 dan 34,5-40,57 dtk). Penanda
  // ikut bangunInventarisBaru sebagai terlarang, rentang bersih
  // induk dikurangi rentang ini, dan unit yang seluruhnya tertutup
  // kosong ditandai tidak layak. Berlaku walau cache analisis/
  // vision lama dipakai: metrik frame selalu dibaca ulang di sini.
  if (frameMetricsByVideo && frameMetricsByVideo.size > 0) {
    const penanda: VisualUnitAnalysis[] = [];
    for (const [videoIdx, metrics] of frameMetricsByVideo) {
      if (!metrics.length) continue;
      const signals: SceneFrameSignal[] = metrics.map((m) => ({
        t: m.t,
        motion: m.motion,
        sharpness: m.sharpness,
        centerSharpness: m.centerSharpness,
        edgeDensity: m.edgeDensity,
        clippedFrac: m.clippedFrac,
        luma: m.luma,
        staticFraction: m.staticFraction,
        shake: m.shake,
      }));
      const rentangKosong = deteksiRentangKosongPiksel(signals);
      if (!rentangKosong.length) continue;
      const template = units.find((u) => u.video === videoIdx);
      for (const r of rentangKosong) {
        // Unit yang >=70% tertutup kosong piksel tidak layak,
        // apa pun label vision-nya.
        for (const u of units) {
          if (u.video !== videoIdx || u.is_unusable) continue;
          const tumpang =
            Math.min(u.b, r.selesai) - Math.max(u.a, r.mulai);
          if (tumpang >= 0.7 * Math.max(0.1, u.b - u.a)) {
            u.is_unusable = true;
            u.scene_forbidden = true;
            u.scene_forbidden_reasons = [
              ...(u.scene_forbidden_reasons || []),
              "kosong_piksel",
            ];
            u.unusable_reason =
              u.unusable_reason || "Meja/ruangan kosong (deteksi piksel)";
          }
        }
        if (!template) continue;
        penanda.push({
          ...template,
          unit: -1,
          video: videoIdx,
          a: r.mulai,
          b: r.selesai,
          durasi: Number((r.selesai - r.mulai).toFixed(3)),
          is_unusable: true,
          unusable_reason: "Meja/ruangan kosong (deteksi piksel)",
          scene_forbidden: true,
          scene_forbidden_reasons: ["kosong_piksel"],
          scene_class: "BUANG",
          discard_reason: "transition_blank",
          empty_moment_type: "empty_background",
          has_product_visible: false,
          has_meaningful_activity: false,
          human_presence: "none",
          is_packaging_hero: false,
          is_product_in_use: false,
          has_color_variants: false,
          // G19: penanda kosong tidak mewarisi identitas reveal
          // unit template (merek/unboxing/keadaan terbungkus).
          merek_terbaca: null,
          unboxing_stage: "none",
          keadaan_produk: null,
          event_label: "Meja kosong, hanya kemasan di latar (deteksi piksel)",
          visual_summary:
            "empty table surface, only packaging in background (pixel detection)",
          content_category: "transisi_kosong",
          visible_actions: [],
          visible_objects: [],
          visible_parts: [],
          visual_tags: ["kosong_piksel"],
          label_bukti_visual: [],
          apex_start: r.mulai,
          apex_end: r.selesai,
          apex_peak_t: (r.mulai + r.selesai) / 2,
          scene_peak_sec: (r.mulai + r.selesai) / 2,
          scene_trimmed_start: r.mulai,
          scene_trimmed_end: r.selesai,
        });
      }
    }
    if (penanda.length) {
      units.push(...penanda);
      units.sort((a, b) => a.video - b.video || a.a - b.a || a.b - b.b);
      units.forEach((u, idx) => {
        u.unit = idx;
      });
    }
  }
  return units;
}



/** Jendela sumber dari kandidat/pilihan server untuk anti-ulang. */
export function jendelaSumberDariKandidat(c: any, idx: number, slotInfo?: any): JendelaSumber {
  return {
    videoId: c?.video ?? c?.video_id ?? null,
    kunciSumber: c?.source_sha256 || null,
    mulai: Number(c?.mulai ?? c?.sumber_mulai ?? 0),
    durasi: Number(c?.panjang ?? c?.sumber_durasi ?? c?.durasi ?? 0),
    unitId: c?.unit ?? null,
    sceneKey:
      c?.sceneKey ||
      (typeof c?.scene_id === "string" && c.scene_id.startsWith("unboxing:") ? c.scene_id : null) ||
      (c?.rangkaian_lengkap || c?.jendela_awal_terbungkus
        ? `unboxing:${c?.video ?? c?.video_id ?? "tanpa-video"}:${c?.unit ?? "full"}`
        : null),
    dhash: c?.visual_dhash || c?.dhash || null,
    slotIndeks: idx,
    terkunci: Boolean(c?.terkunci || slotInfo?.terkunci),
    holdGroupId: slotInfo?.visual_hold_group_id || c?.visual_hold_group_id || null,
    callbackEksplisit: Boolean(
      c?.callback_eksplisit ||
        slotInfo?.callback_eksplisit ||
        /\b(callback|loop(?:ing)?|kembali ke (?:adegan|shot) (?:awal|pembuka)|ulang(?:i)? adegan (?:awal|pembuka))\b/i.test(
          String(slotInfo?.arahan_visual || slotInfo?.visual_direction || "")
        )
    ),
  };
}


/** Guard mutasi pasca-beam: kandidat tidak bentrok slot mana pun. */
export function kandidatBebasAntiUlangServer(
  cand: any,
  idx: number,
  pilihan: any[],
  slots?: any[]
): boolean {
  if (!antiUlangServerAktif()) return true;
  const peran = slots?.[idx]?.pengenalan_peran || cand?.pengenalan_peran;
  if (
    (cand?.rangkaian_lengkap || cand?.jendela_awal_terbungkus) &&
    peran &&
    peran !== "pengenalan_utama"
  ) {
    const utamaIdx = (slots || []).findIndex((sl: any) => sl?.pengenalan_peran === "pengenalan_utama");
    if (utamaIdx >= 0) {
      const utama = pilihan[utamaIdx];
      if (!utama?.rangkaian_lengkap && !utama?.jendela_awal_terbungkus) return false;
      if (jendelaSumberDariKandidat(cand, idx, slots?.[idx]).sceneKey === jendelaSumberDariKandidat(utama, utamaIdx, slots?.[utamaIdx]).sceneKey) return false;
    }
  }
  const terpakai = pilihan
    .map((lain, j) => (j === idx || !lain ? null : jendelaSumberDariKandidat(lain, j, slots?.[j])))
    .filter(Boolean) as JendelaSumber[];
  return !bentrokDenganTerpakai(jendelaSumberDariKandidat(cand, idx, slots?.[idx]), terpakai);
}

/**
 * Gerbang final anti-ulang server (idempoten) sebelum simpan/render:
 * sesudah swap/rescue/re-pick/hold/jangkar/pass pengenalan. Mengganti
 * slot bentrok dengan kandidat bebas terbaik semantik dari matriks,
 * menggeser hanya di rentang event layak, sisanya terflag kekurangan.
 */

export async function jalankanPipeline(
  params: Parameters<typeof jalankanPipelineInternal>[0]
): ReturnType<typeof jalankanPipelineInternal> {
  const endRenderActivity = beginRenderActivity();
  try {
    return await jalankanPipelineInternal(params);
  } finally {
    endRenderActivity();
  }
}

async function jalankanPipelineInternal(params: {
  folderProyek: string;
  audio?: string | null;
  cfg?: KonfigurasiData | null;
  cliOverrides?: Record<string, any> | null;
  hanyaRencana?: boolean;
  bgm?: string | null;
  output?: string | null;
  preset?: string | null;
  onProgress?: (step: string, pct: number) => void;
}): Promise<{
  rencana_path: string;
  output_path: string | null;
  loudness: LoudnessInfo | null;
  waktu_detik: number;
  rencana: Rencana;
}> {
  const report = (step: string, pct: number) => {
    try {
      params.onProgress?.(step, pct);
    } catch {
      // ignore callback error
    }
  };

  const mulaiTotal = Date.now();
  const folderAbs = path.resolve(params.folderProyek);
  const folderCache = path.join(folderAbs, "_cache");
  const infoProyek = muatInfoProyek(folderAbs);
  // Product-level shared analysis cache: reuses FFmpeg scene/frame metrics across scripts AND future batches of the same product!
  const sharedVideoCache = resolveProductSharedCacheDir(folderAbs, {
    nama_produk: infoProyek.nama_produk,
  });
  const benchmark = new StageBenchmarkTracker(infoProyek.nama || path.basename(folderAbs));
  // Penanda fase dinding berurutan: tiap mark mencatat durasi sejak mark sebelumnya.
  let phaseMarkMs = Date.now();
  const markPhase = (stage: string, meta?: Record<string, string | number | boolean | null>) => {
    const now = Date.now();
    benchmark.recordStage(stage, now - phaseMarkMs, meta);
    phaseMarkMs = now;
  };
  const sceneClassOverrides = loadSceneClassOverrides(sharedVideoCache);
  const cfg = params.cfg ? { ...params.cfg } : buatKonfigurasiDefault();

  if (params.preset) terapkanPresetProyek(infoProyek, params.preset);
  const gayaEditAktif =
    params.cliOverrides?.gaya_edit ?? infoProyek.pengaturan?.gaya_edit ?? cfg.gaya_edit;
  if (gayaEditAktif && gayaEditAktif !== "custom") {
    terapkanPresetGayaEdit(cfg, gayaEditAktif);
  }
  terapkanOverride(cfg, infoProyek.pengaturan);
  if (params.cliOverrides) terapkanOverride(cfg, params.cliOverrides);
  terapkanPresetRitme(cfg, cfg.ritme_editing);
  terapkanPresetKualitas(cfg, cfg.render_quality_preset);
  if (params.cliOverrides?.reroll_seed) {
    cfg.reroll_seed = String(params.cliOverrides.reroll_seed);
  }
  if (Array.isArray(params.cliOverrides?.prior_slot_signatures)) {
    cfg.prior_slot_signatures = params.cliOverrides.prior_slot_signatures;
  }
  if (params.cliOverrides?.variasi_indeks != null) {
    cfg.variasi_indeks = Number(params.cliOverrides.variasi_indeks) || undefined;
  }
  if (params.cliOverrides?.lintas_video_batch != null) {
    cfg.lintas_video_batch = Boolean(params.cliOverrides.lintas_video_batch);
  }
  if (!cfg.anti_duplikat_seed) {
    cfg.anti_duplikat_seed =
      infoProyek.pengaturan?.anti_duplikat_seed || path.basename(folderAbs);
  }
  if (params.cliOverrides?.jumlah_worker_render != null) {
    const w = Number(params.cliOverrides.jumlah_worker_render);
    if (Number.isFinite(w)) cfg.jumlah_worker_render = Math.max(1, Math.min(4, Math.round(w)));
  }
  // Gelombang 16: perencana baru satu-satunya. Nilai mesin_perencana
  // apa pun dari proyek/klien lama dinormalisasi ke 'baru'; tidak ada
  // lagi jalur pemilih lama yang bisa dipilih.
  cfg.mesin_perencana = "baru";

  report("Memeriksa suara narasi & memulihkan video bahan...", 8);
  await pulihkanMediaFolderVideo(folderAbs, cfg.workspace_proyek);
  const { audio: daftarAudio, video: daftarVideo } = cariFileMedia(folderAbs);
  const fileAudioAsli = selesaikanAudio(daftarAudio, folderAbs, params.audio);
  const { videoSah, durasiVideo } = await validasiVideo(daftarVideo);
  const { path: skripPath, teks: skripTeks } = bacaSkripNarasi(folderAbs);

  const durAudioAsli = Number((await durasiFile(fileAudioAsli)).toFixed(4));

  // 0. Smart VO dead-air trimming (optional, cached)
  report("Merapikan jeda suara narasi...", 16);
  const voTrim = await rapikanAudioVoOtomatis({
    fileAudio: fileAudioAsli,
    durAudio: durAudioAsli,
    folderCache,
    cfg,
  });
  const fileAudio = voTrim.audioEfektif;
  const durAudio = voTrim.durasiEfektif;

  const bpForVibe = infoProyek.gagaswara_blueprint || null;
  const vibeRec = extractAudioVibeFromNotes({
    audioNotes: bpForVibe?.segments?.map((sg) => sg.audio_note) || [],
    hookType: bpForVibe?.hook_type || infoProyek.strategi_hook || null,
    persona: bpForVibe?.persona || null,
    angle: bpForVibe?.angle || infoProyek.angle || null,
    gayaEdit: cfg.gaya_edit || null,
    ritmeEditing: cfg.ritme_editing || null,
  });
  if (cfg.sfx_aktif !== false && bpForVibe) {
    const sfxScale = vibeRec.sfxIntensity === "soft" ? 0.8 : vibeRec.sfxIntensity === "punchy" ? 1.12 : 1.0;
    cfg.volume_sfx_transisi = Number(Math.max(0.08, Math.min(1.0, (cfg.volume_sfx_transisi || 0.35) * sfxScale)).toFixed(3));
    cfg.sfx_padat_skala_volume = Number(Math.max(0.3, Math.min(1.3, (cfg.sfx_padat_skala_volume || 0.85) * sfxScale)).toFixed(3));
  }
  const shouldUseBlueprintMood = !params.bgm && Boolean(bpForVibe) && (!cfg.gaya_edit || cfg.gaya_edit === "custom");

  const bgmDipilih = cariBgm(folderAbs, cfg, params.bgm, {
    preferredMood: shouldUseBlueprintMood ? vibeRec.bgmMood : null,
    seed: cfg.reroll_seed
      ? `${cfg.anti_duplikat_seed || path.basename(folderAbs)}:${cfg.reroll_seed}`
      : cfg.anti_duplikat_seed || path.basename(folderAbs),
  });
  const [beatsBgm, bgmStartOffset, bgmStructure]: [number[], number, BgmStructureSummary | null] =
    await Promise.all([
      cfg.beat_sync_bgm ? deteksiBeatBgm(bgmDipilih, folderCache) : Promise.resolve([]),
      bgmDipilih && cfg.bgm_auto_energy_start
        ? deteksiAwalEnergiBgm(bgmDipilih, folderCache)
        : Promise.resolve(0),
      bgmDipilih && cfg.bgm_dynamic_envelope !== false
        ? analisisStrukturBgm(bgmDipilih, folderCache)
        : Promise.resolve(null),
    ]);

  // 1-2. Analisis narasi, STT AI / Whisper lokal, pause/beat alignment & micro-cuts Hook
  markPhase("vo_persiapan");
  report("Menyusun naskah & pembagian adegan...", 28);
  const transkripHolder: { meta: TranskripMeta | null } = { meta: null };
  const slots = await analisisNarasi({
    fileAudio,
    durAudio,
    cfg,
    infoProyek,
    skripTeks,
    skripPath,
    beatsBgm,
    folderCache,
    voKeepSegments: voTrim.keepSegments,
    onTranskripInfo: (meta) => {
      transkripHolder.meta = meta;
    },
  });

  // 3. Deteksi adegan (cached) + analisis sinyal visual nyata secara paralel terkendali
  markPhase("analysis_narasi");
  report("Menganalisis adegan & kualitas gambar video...", 44);
  const adeganVideo: Array<Array<[number, number]>> = new Array(videoSah.length);
  const frameMetricsByVideo = new Map<number, FrameVisualMetric[]>();
  const prepWorkerCount = Math.min(3, Math.max(1, videoSah.length));
  let nextPrepIdx = 0;
  await Promise.all(
    Array.from({ length: prepWorkerCount }, async () => {
      while (nextPrepIdx < videoSah.length) {
        const vi = nextPrepIdx++;
        // Gelombang 23: satu decode untuk adegan + metrik frame
        // (sebelumnya tiga decode penuh paralel per footage dingin).
        // Hasil dan file cache sama persis; gagal jatuh ke jalur lama
        // di dalam fungsi gabungan itu sendiri.
        const { adegan: scenes, frameMetrics: fms } =
          await deteksiAdeganDanFrameMetrics(
            videoSah[vi],
            durasiVideo[vi],
            cfg,
            sharedVideoCache
          );
        adeganVideo[vi] = scenes;
        if (fms.length > 0) frameMetricsByVideo.set(vi, fms);
      }
    })
  );

  const rawUnits = buatUnit(adeganVideo, durasiVideo, cfg);
  const analyzedUnitsByVideo: VisualUnitAnalysis[][] = new Array(videoSah.length);
  let nextSigIdx = 0;
  await Promise.all(
    Array.from({ length: prepWorkerCount }, async () => {
      while (nextSigIdx < videoSah.length) {
        const vi = nextSigIdx++;
        analyzedUnitsByVideo[vi] = await analisisSinyalUnitVideo({
          videoPath: videoSah[vi],
          videoIndex: vi,
          units: rawUnits,
          folderCache: sharedVideoCache,
          cfg,
        });
      }
    })
  );
  const analyzedUnits: VisualUnitAnalysis[] = analyzedUnitsByVideo.flat();
  analyzedUnits.sort((a, b) => a.unit - b.unit);

  const peakEventsByVideo = new Map<number, PeakVisualEvent[]>();
  markPhase("scene_metrics");
  if (isGeminiConfigured() && analyzedUnits.length > 0) {
    report("Mengenali momen puncak & aksi video dengan AI Vision...", 50);
    const extraPeakUnits: VisualUnitAnalysis[] = [];
    const totalVisionVideos = Math.max(1, videoSah.length);
    let completedVisionVideos = 0;
    let nextVisionIdx = 0;
    const visionWorkerCount = Math.min(3, totalVisionVideos);

    const runVisionForVideo = async (vp: string, vi: number) => {
      const unitsForVideo = analyzedUnits.filter((u) => u.video === vi);
      if (!unitsForVideo.length) return;
      const durVid = durasiVideo[vi] || 0;

      // Layer 3 Primary: Temporal Native Video Pass / Adaptive Keyframe Sheet Peak Indexing
      const frameMetrics =
        frameMetricsByVideo.get(vi) ||
        (await ekstrakFrameMetricsVideo(vp, cfg, sharedVideoCache));
      const peakRes = await analyzeSourceVideoPeakEventsWithGemini({
        videoPath: vp,
        videoFile: path.basename(vp),
        durasi: durVid,
        productName: infoProyek.nama_produk,
        productCategory: infoProyek.kategori_produk || infoProyek.preset,
        folderCache: sharedVideoCache,
        frameMetrics,
        useTemporalVideo: cfg.temporal_video_ai !== false,
      });

      if (peakRes.events.length > 0) {
        peakEventsByVideo.set(vi, peakRes.events);
        const applyEventToUnit = (u: VisualUnitAnalysis, ev: PeakVisualEvent) => {
          u.visual_summary = ev.event_label;
          u.event_label = ev.event_label;
          u.content_category = ev.content_category;
          u.visual_tags = ev.visual_tags;
          u.fit_roles = ev.fit_roles;
          u.vision_score = ev.quality_score;
          u.jenis_bidikan = ev.shot_type;
          if (ev.scene_class) u.scene_class = ev.scene_class;
          if (ev.discard_reason) u.discard_reason = ev.discard_reason;
          if (ev.source_sha256) u.source_sha256 = ev.source_sha256;
          if (!u.scene_class) {
            u.scene_class = inferCanonicalSceneClassFromLegacy(ev);
          }
          if (u.scene_class === "BUANG") {
            u.is_unusable = true;
            u.unusable_reason = u.unusable_reason || ev.discard_reason || "Diklasifikasikan BUANG";
          }
          if (ev.apex_peak_t != null) u.apex_peak_t = Math.max(u.a, Math.min(u.b, ev.apex_peak_t));
          if (ev.emotion_mood) u.emotion_mood = ev.emotion_mood;
          if (ev.facial_expression) u.facial_expression = ev.facial_expression;
          if (ev.lighting_mood) u.lighting_mood = ev.lighting_mood;
          if (ev.motion_direction) u.motion_direction = ev.motion_direction;
          if (ev.has_talking_head != null) u.has_talking_head = ev.has_talking_head;
          if (ev.has_embedded_text != null) u.has_embedded_text = ev.has_embedded_text;
          if (Array.isArray(ev.visible_text_ocr) && ev.visible_text_ocr.length) {
            u.visible_text_ocr = ev.visible_text_ocr;
          }
          if (typeof ev.brand_visibility_score === "number") {
            u.brand_visibility_score = ev.brand_visibility_score;
          }
          // False eksplisit menimpa warisan unit dasar (bukan dibuang).
          if (typeof ev.is_packaging_hero === "boolean") {
            u.is_packaging_hero = ev.is_packaging_hero;
          }
          if (ev.brand_focus_box) {
            u.brand_focus_box = ev.brand_focus_box;
          }
          if (ev.keadaan_produk) u.keadaan_produk = ev.keadaan_produk;
          if (typeof ev.keadaan_produk_keyakinan === "number") {
            u.keadaan_produk_keyakinan = ev.keadaan_produk_keyakinan;
          }
          if (ev.merek_terbaca) u.merek_terbaca = ev.merek_terbaca;
          if (ev.warna_dominan_produk) u.warna_dominan_produk = ev.warna_dominan_produk;
          if (ev.varian_label) u.varian_label = ev.varian_label;
          if (ev.affiliate_pillar) u.affiliate_pillar = ev.affiliate_pillar;
          if (ev.is_scroll_stopper) u.is_scroll_stopper = true;
          if (typeof ev.scroll_stop_score === "number") u.scroll_stop_score = ev.scroll_stop_score;
          if (ev.scroll_stop_reason) u.scroll_stop_reason = ev.scroll_stop_reason;
          if (Array.isArray(ev.visible_parts) && ev.visible_parts.length) u.visible_parts = ev.visible_parts;
          // Gelombang 12: false eksplisit event menang warisan unit
          // dasar (is_product_in_use=false kemasan utuh tidak boleh
          // kalah OR dari unit demo/detail yang memuatnya).
          if (typeof ev.is_unboxing_reveal === "boolean") u.is_unboxing_reveal = ev.is_unboxing_reveal;
          if (typeof ev.is_packing_hero === "boolean") u.is_packing_hero = ev.is_packing_hero;
          if (typeof ev.is_product_in_use === "boolean") u.is_product_in_use = ev.is_product_in_use;
          if (typeof ev.has_color_variants === "boolean") u.has_color_variants = ev.has_color_variants;
          if (Array.isArray(ev.label_bukti_visual)) u.label_bukti_visual = ev.label_bukti_visual;
          if (typeof ev.kemasan_utuh_mulai === "number") u.kemasan_utuh_mulai = ev.kemasan_utuh_mulai;
          if (typeof ev.kemasan_utuh_akhir === "number") u.kemasan_utuh_akhir = ev.kemasan_utuh_akhir;
          u.kategori_produk =
            ev.kategori_produk || infoProyek.kategori_produk || infoProyek.preset || u.kategori_produk;
          if (ev.activity_phase) u.activity_phase = ev.activity_phase;
          if (ev.unboxing_stage) u.unboxing_stage = ev.unboxing_stage;
          if (typeof ev.macro_detail_quality === "number") {
            u.macro_detail_quality = Math.max(u.macro_detail_quality ?? 0, ev.macro_detail_quality);
          }
          if (ev.polarity) {
            u.polarity = ev.polarity;
          }
          if (Array.isArray(ev.visible_actions) && ev.visible_actions.length) {
            u.visible_actions = ev.visible_actions;
          }
          if (Array.isArray(ev.visible_objects) && ev.visible_objects.length) {
            u.visible_objects = ev.visible_objects;
          }
          if (Array.isArray(ev.anti_match_tags) && ev.anti_match_tags.length) {
            u.anti_match_tags = ev.anti_match_tags;
          }
          if (ev.has_product_visible !== undefined) u.has_product_visible = ev.has_product_visible;
          if (ev.has_meaningful_activity !== undefined) u.has_meaningful_activity = ev.has_meaningful_activity;
          if (ev.empty_moment_type) u.empty_moment_type = ev.empty_moment_type;
          if (ev.unusable_reason) u.unusable_reason = ev.unusable_reason;
          if (ev.human_presence) u.human_presence = ev.human_presence;
          const usability = evaluateVisualMomentUsability({
            usable: ev.usable,
            empty_moment_type: ev.empty_moment_type,
            has_product_visible: ev.has_product_visible,
            has_meaningful_activity: ev.has_meaningful_activity,
            human_presence: ev.human_presence,
            is_packaging_hero: ev.is_packaging_hero,
            brand_visibility_score: ev.brand_visibility_score,
            visible_text_ocr: ev.visible_text_ocr,
            macro_detail_quality: ev.macro_detail_quality ?? u.macro_detail_quality,
            sharpness_score: u.kontras_ketajaman,
            event_label: ev.event_label,
            unusable_reason: ev.unusable_reason,
            activity_phase: ev.activity_phase,
            require_product_visible: true,
            affiliate_mode: true,
          });
          if (!usability.usable) {
            u.is_unusable = true;
            u.unusable_reason = usability.reason || ev.unusable_reason || "Momen kosong / tanpa produk";
          }
          if (ev.is_action_peak && usability.usable) {
            u.is_action_peak = true;
            u.apex_start = Math.max(u.a, ev.apex_start);
            u.apex_end = Math.min(u.b, ev.apex_end);
            u.pre_roll_start = Math.max(u.a, Math.min(ev.pre_roll_start, ev.apex_start - 0.15));
          }
          const primaryFocusBox = ev.brand_focus_box || ev.subject_box;
          if (primaryFocusBox) {
            u.roi_box = primaryFocusBox;
            u.focus_x = Number(
              Math.max(0.15, Math.min(0.85, primaryFocusBox.x + primaryFocusBox.w * 0.5)).toFixed(3)
            );
            u.focus_y = Number(
              Math.max(0.15, Math.min(0.85, primaryFocusBox.y + primaryFocusBox.h * 0.5)).toFixed(3)
            );
          }
        };

        const usablePeakEvs = peakRes.events.filter((ev) => {
          const sha = ev.source_sha256 || "";
          const ov = findMatchingSceneClassOverride(sceneClassOverrides, sha, ev.apex_start, ev.apex_end);
          if (ov) {
            ev.scene_class = ov.scene_class;
            if (ov.scene_class === "BUANG") return false;
            return true;
          }
          return ev.usable && ev.scene_class !== "BUANG";
        });
        if (usablePeakEvs.length >= 2) {
          // Event-First Unit Segmentation with PARALLEL 3-point verification (eliminates sequential FFmpeg bottleneck)
          for (const uOld of unitsForVideo) {
            uOld.is_unusable = true;
            uOld.unusable_reason = "Digantikan oleh segmentasi event-first AI";
          }
          const t3Start = Date.now();
          const candidates = usablePeakEvs
            .map((ev) => {
              const rawEvA = Number(Math.max(0, Math.min(ev.pre_roll_start, ev.apex_start)).toFixed(3));
              const rawEvB = Number(Math.min(durVid, Math.max(rawEvA + 0.8, ev.apex_end + 0.25)).toFixed(3));
              return { ev, rawEvA, rawEvB };
            })
            .filter((item) => item.rawEvB - item.rawEvA >= 0.75);

          // Gelombang 23: semua kandidat satu file diverifikasi dalam
          // satu decode batch (dulu 3 spawn seek per kandidat) dan
          // hasilnya di-cache per file+jendela, karena jendela event
          // yang sama berulang pada generate berikutnya. Frame titik,
          // ambang, dan trim yang sama persis; batch gagal jatuh ke
          // cara per klip lama.
          let threePtResults: Array<Awaited<ReturnType<typeof verifikasiTigaTitikKlip>> | null> =
            new Array(candidates.length).fill(null);
          let threePtJalur = "batch";
          try {
            const infoSumber = await deteksiInfoVideo(vp).catch(() => null);
            threePtResults = await verifikasiTigaTitikBatchTerCache(
              vp,
              candidates.map((item) => ({
                startSec: item.rawEvA,
                endSec: item.rawEvB,
              })),
              infoSumber?.fps || 30,
              sharedVideoCache
            );
          } catch {
            threePtJalur = "per_klip_fallback";
            let next3Idx = 0;
            const threePtWorkers = Math.min(3, Math.max(1, candidates.length));
            await Promise.all(
              Array.from({ length: threePtWorkers }, async () => {
                while (next3Idx < candidates.length) {
                  const idx = next3Idx++;
                  const item = candidates[idx];
                  threePtResults[idx] = await verifikasiTigaTitikKlip(
                    vp,
                    item.rawEvA,
                    item.rawEvB
                  ).catch(() => null);
                }
              })
            );
          }
          benchmark.recordStage("three_point_verify", Date.now() - t3Start, {
            events: candidates.length,
            jalur: threePtJalur,
          });

          const videoShaFallback = (() => {
            try {
              return computeFileContentSha256(vp, sharedVideoCache);
            } catch {
              return "";
            }
          })();

          for (let ci = 0; ci < candidates.length; ci++) {
            const { ev, rawEvA, rawEvB } = candidates[ci];
            const threePt = threePtResults[ci];
            const evA =
              threePt?.trimStartSec != null && threePt.trimStartSec < rawEvB - 0.65
                ? Number(threePt.trimStartSec.toFixed(3))
                : rawEvA;
            const evB =
              threePt?.trimEndSec != null && threePt.trimEndSec > evA + 0.65
                ? Number(threePt.trimEndSec.toFixed(3))
                : rawEvB;
            if (evB - evA < 0.65) continue;
            let bestBase = unitsForVideo[0];
            let bestOv = -Infinity;
            for (const uBase of unitsForVideo) {
              const ov = Math.min(uBase.b, evB) - Math.max(uBase.a, evA);
              if (ov > bestOv) {
                bestOv = ov;
                bestBase = uBase;
              }
            }
            const evUnit: VisualUnitAnalysis = {
              ...bestBase,
              a: evA,
              b: evB,
              durasi: Number((evB - evA).toFixed(3)),
              is_unusable: false,
              unusable_reason: undefined,
              source_sha256: ev.source_sha256 || videoShaFallback || bestBase.source_sha256,
              tags_visual: [...(bestBase.tags_visual || [])],
            };
            applyEventToUnit(evUnit, ev);
            const matchedOv = findMatchingSceneClassOverride(
              sceneClassOverrides,
              evUnit.source_sha256 || "",
              evA,
              evB
            );
            if (matchedOv) {
              evUnit.scene_class = matchedOv.scene_class;
              if (matchedOv.scene_class === "BUANG") {
                evUnit.is_unusable = true;
                evUnit.unusable_reason = "Ditandai BUANG oleh koreksi pengguna";
              } else {
                evUnit.is_unusable = false;
                evUnit.unusable_reason = undefined;
              }
            }
            if (!evUnit.is_unusable) {
              extraPeakUnits.push(evUnit);
              // Gelombang 12: event panjang terbungkus→membuka/detail
              // melahirkan unit jendela awal terbungkus di samping
              // unit event utama (apex membuka tidak menelan kemasan).
              const unitAwal = buatUnitAwalTerbungkusDariEvent(evUnit, ev);
              if (unitAwal && !unitAwal.is_unusable) extraPeakUnits.push(unitAwal);
            }
          }
          return;
        }

        for (const u of unitsForVideo) {
          let bestEv: PeakVisualEvent | null = null;
          let bestOverlap = -1;
          for (const ev of peakRes.events) {
            const evA = Math.min(ev.pre_roll_start, ev.apex_start);
            const evB = ev.apex_end;
            const ov = Math.min(u.b, evB) - Math.max(u.a, evA);
            if (ov > bestOverlap) {
              bestOverlap = ov;
              bestEv = ev;
            }
          }
          if (bestEv) {
            applyEventToUnit(u, bestEv);
            const unitAwalFallback = buatUnitAwalTerbungkusDariEvent(u, bestEv);
            if (unitAwalFallback && !unitAwalFallback.is_unusable) {
              extraPeakUnits.push(unitAwalFallback);
            }
            // Trim unusable transition/setup edges when a unit overlaps an unusable event at its start or end
            if (!u.is_unusable && bestEv.usable && u.durasi >= 2.2) {
              const badStart = Math.max(u.a, Math.min(bestEv.pre_roll_start, bestEv.apex_start));
              const badEnd = Math.min(u.b, Math.max(bestEv.apex_end + 0.25, badStart + 1.0));
              const hasBadNeighbor = peakRes.events.some(
                (other) => !other.usable && other.apex_end > u.a + 0.05 && other.pre_roll_start < u.b - 0.05
              );
              if (hasBadNeighbor && badEnd - badStart >= 1.1) {
                u.a = Number(badStart.toFixed(3));
                u.b = Number(badEnd.toFixed(3));
                u.durasi = Number((u.b - u.a).toFixed(3));
              }
            }
          }

          // Inject tighter peak sub-unit when a long unit houses a crisp action peak inside it
          if (u.durasi >= 3.2) {
            for (const ev of peakRes.events) {
              if (!ev.is_action_peak || !ev.usable) continue;
              const subA = Number(Math.max(u.a, ev.pre_roll_start).toFixed(3));
              const subB = Number(Math.min(u.b, ev.apex_end + 0.35).toFixed(3));
              const subDur = Number((subB - subA).toFixed(3));
              if (subDur >= 1.2 && subDur <= u.durasi - 0.85) {
                const subUnit: VisualUnitAnalysis = {
                  ...u,
                  a: subA,
                  b: subB,
                  durasi: subDur,
                  tags_visual: [...(u.tags_visual || [])],
                };
                applyEventToUnit(subUnit, ev);
                extraPeakUnits.push(subUnit);
                const unitAwalSub = buatUnitAwalTerbungkusDariEvent(subUnit, ev);
                if (unitAwalSub && !unitAwalSub.is_unusable) extraPeakUnits.push(unitAwalSub);
              }
            }
          }
        }
        return;
      }

      // Fallback: per-unit storyboard verdicts when peak indexing returned no events
      const { verdicts } = await analyzeVideoStoryboardWithGemini({
        videoPath: vp,
        videoFile: path.basename(vp),
        units: unitsForVideo,
        productName: infoProyek.nama_produk,
        productCategory: infoProyek.kategori_produk || infoProyek.preset,
        folderCache: sharedVideoCache,
        extractFrameFn: async (tSec, outJpg) => {
          await jalankanPerintah(
            "ffmpeg",
            [
              "-y",
              "-ss",
              Math.max(0, tSec).toFixed(3),
              "-i",
              vp,
              "-frames:v",
              "1",
              "-vf",
              "scale=540:-2",
              "-q:v",
              "4",
              outJpg,
            ],
            undefined,
            { timeoutMs: 8_000 }
          );
        },
      });
      for (const u of unitsForVideo) {
        const v = verdicts.get(u.unit);
        if (!v) continue;
        u.visual_summary = v.visual_summary;
        u.content_category = v.content_category;
        u.visual_tags = v.visual_tags;
        u.fit_roles = v.fit_roles;
        u.vision_score = v.quality_score;
        if (Array.isArray(v.visible_text_ocr) && v.visible_text_ocr.length) {
          u.visible_text_ocr = v.visible_text_ocr;
        }
        if (typeof v.brand_visibility_score === "number") {
          u.brand_visibility_score = v.brand_visibility_score;
        }
        if (typeof v.is_packaging_hero === "boolean") {
          u.is_packaging_hero = v.is_packaging_hero;
        }
        if (v.brand_focus_box) {
          u.brand_focus_box = v.brand_focus_box;
          u.roi_box = v.brand_focus_box;
          u.focus_x = Number(
            Math.max(0.15, Math.min(0.85, v.brand_focus_box.x + v.brand_focus_box.w * 0.5)).toFixed(3)
          );
          u.focus_y = Number(
            Math.max(0.15, Math.min(0.85, v.brand_focus_box.y + v.brand_focus_box.h * 0.5)).toFixed(3)
          );
        }
        if (v.keadaan_produk) u.keadaan_produk = v.keadaan_produk;
        if (typeof v.keadaan_produk_keyakinan === "number") {
          u.keadaan_produk_keyakinan = v.keadaan_produk_keyakinan;
        }
        if (v.merek_terbaca) u.merek_terbaca = v.merek_terbaca;
        if (v.warna_dominan_produk) u.warna_dominan_produk = v.warna_dominan_produk;
        if (v.varian_label) u.varian_label = v.varian_label;
        if (v.has_product_visible !== undefined) u.has_product_visible = v.has_product_visible;
        if (v.has_meaningful_activity !== undefined) u.has_meaningful_activity = v.has_meaningful_activity;
        if (v.empty_moment_type) u.empty_moment_type = v.empty_moment_type;
        if (v.unusable_reason) u.unusable_reason = v.unusable_reason;
        if (v.human_presence) u.human_presence = v.human_presence;
        const sbUsability = evaluateVisualMomentUsability({
          usable: v.usable,
          empty_moment_type: v.empty_moment_type,
          has_product_visible: v.has_product_visible,
          has_meaningful_activity: v.has_meaningful_activity,
          human_presence: v.human_presence,
          is_packaging_hero: v.is_packaging_hero,
          brand_visibility_score: v.brand_visibility_score,
          visible_text_ocr: v.visible_text_ocr,
          macro_detail_quality: u.macro_detail_quality,
          sharpness_score: u.kontras_ketajaman,
          visual_summary: v.visual_summary,
          unusable_reason: v.unusable_reason,
          require_product_visible: true,
          affiliate_mode: true,
        });
        if (!sbUsability.usable) {
          u.is_unusable = true;
          u.unusable_reason = sbUsability.reason || v.unusable_reason || "Momen kosong / tanpa produk";
        }
        if (v.shot_type) u.jenis_bidikan = v.shot_type;
        // Gelombang 12: bukti storyboard kemasan utuh ikut unit,
        // termasuk false eksplisit is_product_in_use.
        if (v.unboxing_stage) u.unboxing_stage = v.unboxing_stage as typeof u.unboxing_stage;
        if (typeof v.is_unboxing_reveal === "boolean") u.is_unboxing_reveal = v.is_unboxing_reveal;
        if (typeof v.is_product_in_use === "boolean") u.is_product_in_use = v.is_product_in_use;
        if (v.visible_actions?.length) u.visible_actions = v.visible_actions;
        if (v.visible_parts?.length) u.visible_parts = v.visible_parts;
        if (v.visible_objects?.length) u.visible_objects = v.visible_objects;
        if (Array.isArray(v.label_bukti_visual)) u.label_bukti_visual = v.label_bukti_visual;
        u.kategori_produk =
          infoProyek.kategori_produk || infoProyek.preset || u.kategori_produk;
      }
    };

    await Promise.all(
      Array.from({ length: visionWorkerCount }, async () => {
        while (nextVisionIdx < videoSah.length) {
          const vi = nextVisionIdx++;
          const vp = videoSah[vi];
          try {
            await runVisionForVideo(vp, vi);
          } catch (visionErr: any) {
            console.warn(
              `[pipeline] Vision AI dilewati untuk ${path.basename(vp)}:`,
              visionErr?.message || visionErr
            );
          } finally {
            completedVisionVideos++;
            const subPct = Math.min(
              53,
              50 + Math.round((completedVisionVideos / totalVisionVideos) * 3)
            );
            report(
              `Mengenali momen puncak & aksi video (${completedVisionVideos}/${totalVisionVideos})...`,
              subPct
            );
          }
        }
      })
    );

    if (extraPeakUnits.length > 0) {
      analyzedUnits.push(...extraPeakUnits);
      analyzedUnits.sort((a, b) => a.video - b.video || a.a - b.a || a.b - b.b);
      analyzedUnits.forEach((u, idx) => {
        u.unit = idx;
      });
    }
  }

  // Non-overlapping event-driven window carving for long single/dual clip sets (with valley cut snapping) + Action-First Hook Gate
  const carvedUnits = carveNonOverlappingWindowsForLongClips(
    analyzedUnits,
    slots.length,
    durasiVideo,
    frameMetricsByVideo,
    peakEventsByVideo
  );
  analyzedUnits.splice(0, analyzedUnits.length, ...carvedUnits);
  annotateSceneStructure(analyzedUnits, frameMetricsByVideo);
  for (const u of analyzedUnits) {
    u.kategori_produk =
      u.kategori_produk || infoProyek.kategori_produk || infoProyek.preset || null;
  }
  // Gelombang 12: tulis balik metadata intro hasil vision ke ledger
  // campaign agar allocator skrip berikutnya tidak buta intro
  // (footage kemasan utuh bermerek tidak yatim). Non-fatal; hanya
  // unit ber-bukti vision nyata, label heuristik offline tidak ikut.
  try {
    const kategoriProdukLedger =
      infoProyek.kategori_produk || infoProyek.preset || null;
    const itemsLedger = videoSah
      .map((vp, vi) => {
        const unitsVideo = analyzedUnits.filter(
          (u) =>
            u.video === vi &&
            !u.is_unusable &&
            (u.keadaan_produk ||
              u.merek_terbaca ||
              (u.visible_text_ocr || []).length ||
              u.is_packaging_hero === true ||
              (u.unboxing_stage && u.unboxing_stage !== "none"))
        );
        if (!unitsVideo.length) return null;
        const terbaik = [...unitsVideo].sort(
          (x, y) =>
            tierRevealUtamaServer({
              pengenalan_lolos: true,
              keadaan_produk: y.keadaan_produk,
              merek_terbaca: y.merek_terbaca,
              visible_text_ocr: y.visible_text_ocr,
              unboxing_stage: y.unboxing_stage,
              is_product_in_use: y.is_product_in_use,
              jendela_awal_terbungkus: y.jendela_awal_terbungkus,
            }) -
            tierRevealUtamaServer({
              pengenalan_lolos: true,
              keadaan_produk: x.keadaan_produk,
              merek_terbaca: x.merek_terbaca,
              visible_text_ocr: x.visible_text_ocr,
              unboxing_stage: x.unboxing_stage,
              is_product_in_use: x.is_product_in_use,
              jendela_awal_terbungkus: x.jendela_awal_terbungkus,
            })
        )[0];
        return {
          filename: path.basename(vp),
          sha256: terbaik.source_sha256 || null,
          metadata: {
            ...metaKeadaanDariUnit(terbaik, kategoriProdukLedger),
            visual_summary: terbaik.visual_summary || terbaik.event_label || null,
            is_product_intro_shot:
              terbaik.keadaan_produk === "terbungkus" ||
              terbaik.is_packaging_hero === true ||
              terbaik.unboxing_stage === "sealed_package" ||
              terbaik.unboxing_stage === "full_unboxing_sequence",
            visual_events: unitsVideo.map((u) => ({
              ...metaKeadaanDariUnit(u, kategoriProdukLedger),
              mulai: u.a,
              akhir: u.b,
              apex_start: u.apex_start ?? u.a,
              apex_end: u.apex_end ?? u.b,
              apex_peak_t: u.apex_peak_t ?? null,
              pre_roll_start: u.pre_roll_start ?? u.a,
            })),
          },
        };
      })
      .filter(Boolean) as any[];
    if (itemsLedger.length) {
      perbaruiMetadataIntroLedgerDariFolderVideo(folderAbs, itemsLedger);
    }
  } catch {
    // Ledger write-back tidak boleh menggagalkan pipeline.
  }
  const videoRoles = videoSah.map((v) => infoProyek.media_roles?.[path.basename(v)]);
  const videoFilenameTokens = videoSah.map((v) => extractFilenameTokens(v));
  // Offline signal enrichment when Gemini Vision labels are absent: respect explicit demo/detail role
  // so close-up hand motion in detail.mp4 is not mislabeled as Hook or demo_pemakaian.
  for (const u of analyzedUnits) {
    const peranMedia = videoRoles[u.video];
    const hasVision = Boolean(u.content_category && u.event_label);
    if (!hasVision && peranMedia === "detail" && u.affiliate_pillar === "hook") {
      u.affiliate_pillar = "penjelasan_produk";
      u.is_scroll_stopper = false;
    } else if (!hasVision && peranMedia === "demo" && u.affiliate_pillar === "penjelasan_produk") {
      u.affiliate_pillar = u.is_action_peak ? "hook" : "solusi_produk";
    }
    if (!u.content_category) {
      if (peranMedia === "detail") {
        u.content_category = "detail_produk";
      } else if (peranMedia === "demo") {
        u.content_category = "demo_pemakaian";
      } else {
        u.content_category =
          u.affiliate_pillar === "penjelasan_produk" || (u.macro_detail_quality ?? 0) >= 0.65
            ? "detail_produk"
            : u.affiliate_pillar === "hook" || u.is_action_peak
              ? "demo_pemakaian"
              : u.affiliate_pillar === "penutup"
                ? "kemasan"
                : "demo_pemakaian";
      }
    }
    if (!u.event_label) {
      u.event_label =
        peranMedia === "detail"
          ? "Detail tekstur & fokus produk tajam"
          : peranMedia === "demo"
            ? u.affiliate_pillar === "hook" || u.is_action_peak
              ? "Momen aksi pembuka menonjol"
              : "Demonstrasi penggunaan produk"
            : u.affiliate_pillar === "hook"
              ? "Momen aksi pembuka menonjol"
              : u.affiliate_pillar === "penjelasan_produk"
                ? "Detail tekstur & fokus produk tajam"
                : u.affiliate_pillar === "penutup"
                  ? "Tampilan akhir produk rapi & terang"
                  : "Demonstrasi penggunaan produk";
    }
  }
  // Gelombang 7: maksud klausa per slot (deterministik, tanpa panggilan AI).
  const maksudPerSlot = slots.map((s: any) =>
    klasifikasiMaksudKlausa({
      teksKlausa: String(s.teks_asli || ""),
      panduanVisual: String(s.arahan_visual || s.visual_cue || s.visual_contract?.required_visual_proof || ""),
      pilar: s.affiliate_pillar || s.peran_alur || null,
      anchorType: s.anchor_type || null,
    })
  );
  slots.forEach((s: any, i: number) => {
    s.maksud_klausa = maksudPerSlot[i].maksud;
    s.maksud_keyakinan = maksudPerSlot[i].keyakinan;
    s.kontrak_bukti = maksudPerSlot[i].kontrakBukti.deskripsi;
  });

  const strategiHookAktif: StrategiHook = infoProyek.strategi_hook || cfg.strategi_hook || "auto";
  const sliceIndex =
    infoProyek.pengaturan?.segment_slice_index != null
      ? Number(infoProyek.pengaturan.segment_slice_index)
      : undefined;
  const sliceTotal =
    infoProyek.pengaturan?.segment_slice_total != null
      ? Number(infoProyek.pengaturan.segment_slice_total)
      : undefined;
  const hasExplicitDualRoles =
    videoRoles.includes("demo") && videoRoles.includes("detail");
  const isStrictDualMode =
    infoProyek.pengaturan?.footage_mode === "multi_demo_detail" &&
    !videoRoles.includes("hybrid");
  markPhase("vision");
  const productCacheHint = { nama_produk: infoProyek.nama_produk };
  const currentVideoId = path.basename(folderAbs);

  // 4. Pemilihan adegan sekali oleh perencana baru (inventaris adegan
  // sumber kebenaran tunggal, gerbang keras kata kunci, tanpa mutasi
  // pasca-pemilihan; celah bukti diflag jujur).
  markPhase("pemilihan");
  report("Memilih klip terbaik untuk setiap adegan...", 58);
  let ringkasanMesinBaru: Record<string, any> | null = null;
  let { chosenPerSlot, scoredMatrix, footageShortageReuse, unusableFallbackSlots, visualEvidenceGapSlots } =
    (() => {
      const adaptasi = rencanakanBaruServer({
        slots,
        analyzedUnits,
        durasiVideo,
        cfg,
        videoRoles,
        videoFiles: videoSah.map((v) => path.basename(v)),
        videoFilenameTokens,
        strategiHook: strategiHookAktif,
        sliceIndex,
        sliceTotal,
        productName: infoProyek.nama_produk,
        productCategory: infoProyek.kategori_produk || infoProyek.preset,
        merek: ekstrakMerekDariNamaProduk(infoProyek.nama_produk),
        // G22: mode pasangan dari pilihan pengguna, bukan dari
        // adegan yang kebetulan layak; bila peran eksplisit belum
        // terisi, kirim null agar inferSumberDariNama tetap bekerja.
        modePasangan: isStrictDualMode || hasExplicitDualRoles ? true : null,
        durAudio,
        skorUnitDasar,
        labelBuktiUnit: labelBuktiUnitServer,
        // G17: benih/indeks/tanda reroll & batch lintas-video masuk
        // perencana baru agar setiap variasi benar-benar berbeda.
        variasi:
          cfg.reroll_seed || (Array.isArray(cfg.prior_slot_signatures) && cfg.prior_slot_signatures.length > 0)
            ? {
                benih: cfg.reroll_seed || `batch_${currentVideoId}`,
                indeks: cfg.variasi_indeks ?? 2,
                lintasVideo: Boolean(
                  cfg.lintas_video_batch || String(cfg.reroll_seed || "").startsWith("batch_")
                ),
                sebelumnya: (cfg.prior_slot_signatures || []).map((sig) => ({
                  peran: sig.peran ?? null,
                  mulaiTimeline: sig.mulai_timeline ?? null,
                  adeganId: sig.adegan_id ?? null,
                  footageId: sig.footage_id ?? `v${sig.video_id}`,
                  videoFile: sig.video_file ?? null,
                  jendelaMulai: sig.jendela_mulai ?? sig.sumber_mulai,
                  jendelaSelesai: sig.jendela_selesai ?? null,
                })),
              }
            : null,
      });
      slots.splice(0, slots.length, ...adaptasi.slotsBaru);
      ringkasanMesinBaru = adaptasi.ringkasanMesinBaru;
      return adaptasi;
    })();

  if (chosenPerSlot[0] && videoSah[chosenPerSlot[0].video]) {
    recordCrossScriptHookLedger(
      folderAbs,
      {
        video_id: currentVideoId,
        video_file: path.basename(videoSah[chosenPerSlot[0].video]),
        start_sec: Number(chosenPerSlot[0].mulai || 0),
        end_sec: Number((chosenPerSlot[0].mulai || 0) + (chosenPerSlot[0].panjang || 2)),
      },
      productCacheHint
    );
  }

  // Keputusan perencana final: tidak ada rescue/rerank/mutasi pasca-
  // pemilihan; kekurangan bukti diflag jujur untuk QC.
  const targetAlt = Math.max(3, Math.min(6, cfg.jumlah_kandidat_alternatif || 5));
  const intervalOverlapSec = (a1: number, l1: number, a2: number, l2: number) =>
    Math.max(0, Math.min(a1 + l1, a2 + l2) - Math.max(a1, a2));

  let pakaiUlang = 0;
  const pilihan: any[] = chosenPerSlot.map((best, i) => {
    if (best.pakai_ulang_slot) pakaiUlang++;
    const prevChosen = i > 0 ? chosenPerSlot[i - 1] : null;
    const nextChosen = i + 1 < chosenPerSlot.length ? chosenPerSlot[i + 1] : null;
    const slotInfo = slots[i] || {};
    const peranSlot = String(slotInfo.segmen_nama || slotInfo.peran_alur || "Adegan").trim();

    const pool = scoredMatrix[i].filter(
      (c) =>
        !(c.video === best.video && Math.abs(c.mulai - best.mulai) < 0.55) &&
        kandidatBebasAntiUlangServer(c, i, chosenPerSlot, slots) &&
        !(
          (c.rangkaian_lengkap || c.jendela_awal_terbungkus) &&
          slotInfo.pengenalan_peran !== "pengenalan_utama"
        )
    );

    const scoredPool = pool.map((c) => {
      let rel = c.skor_detail.total + (((c.skor_bukti_klaim ?? 60) - 60) * 0.004);
      if (c.apex_terdeteksi) rel += 0.08;
      if (c.jenis_bidikan && c.jenis_bidikan !== best.jenis_bidikan) rel += 0.06;

      const ovPrev =
        prevChosen && prevChosen.video === c.video
          ? intervalOverlapSec(c.mulai, c.panjang, prevChosen.mulai, prevChosen.panjang)
          : 0;
      const ovNext =
        nextChosen && nextChosen.video === c.video
          ? intervalOverlapSec(c.mulai, c.panjang, nextChosen.mulai, nextChosen.panjang)
          : 0;
      if (ovPrev > 0.35 || ovNext > 0.35) {
        rel -= 0.28;
      } else if (
        (prevChosen && prevChosen.video === c.video) ||
        (nextChosen && nextChosen.video === c.video)
      ) {
        rel -= 0.06;
      }
      return { cand: c, rel };
    });

    const chosenAlt: ScoredCandidate[] = [];
    const remaining = [...scoredPool].sort((a, b) => b.rel - a.rel);

    while (chosenAlt.length < targetAlt && remaining.length > 0) {
      let bestIdx = 0;
      let bestMmr = -Infinity;

      for (let j = 0; j < Math.min(remaining.length, 32); j++) {
        const item = remaining[j];
        let maxSim = 0;
        for (const picked of chosenAlt) {
          let sim = 0;
          if (picked.video === item.cand.video) {
            sim += 0.45;
            const dt = Math.abs(picked.mulai - item.cand.mulai);
            if (dt < 0.9) sim += 0.5;
            else if (dt < 2.2) sim += 0.32;
            else sim += 0.12;
          }
          if (picked.jenis_bidikan === item.cand.jenis_bidikan) sim += 0.16;
          if (picked.isi_utama === item.cand.isi_utama) sim += 0.08;
          if (sim > maxSim) maxSim = sim;
        }
        const mmr = 0.72 * item.rel - 0.28 * maxSim;
        if (mmr > bestMmr) {
          bestMmr = mmr;
          bestIdx = j;
        }
      }

      const [pickedItem] = remaining.splice(bestIdx, 1);
      if (pickedItem) {
        chosenAlt.push(pickedItem.cand);
      }
    }

    const alternatif: KandidatAlternatif[] = chosenAlt.map((alt) => {
      const angleDiff =
        alt.video !== best.video && alt.jenis_bidikan !== best.jenis_bidikan
          ? "Beda video & sudut"
          : alt.video !== best.video
            ? "Video lain"
            : alt.jenis_bidikan !== best.jenis_bidikan
              ? `Sudut ${alt.jenis_bidikan}`
              : "Momen alternatif";
      const apexLabel = alt.apex_terdeteksi ? " · Momen Puncak" : "";
      const evLabel = alt.event_label ? ` — ${alt.event_label}` : "";
      return {
        video_id: alt.video,
        video_file: path.basename(videoSah[alt.video]),
        video_path: videoSah[alt.video],
        sumber_mulai: Number(alt.mulai.toFixed(6)),
        sumber_durasi: Number(alt.panjang.toFixed(6)),
        faktor_slowmo: Number(alt.faktor.toFixed(6)),
        frame_tengah: alt.frame_tengah,
        jenis_bidikan: alt.jenis_bidikan,
        isi_utama: alt.isi_utama,
        kategori_bukti: alt.kategori_bukti,
        skor: alt.skor_detail,
        focus_x: alt.focus_x,
        focus_y: alt.focus_y,
        kecemerlangan: alt.kecemerlangan,
        ...(alt.kategori_media ? { kategori_media: alt.kategori_media } : {}),
        ...(alt.skor_bukti_klaim != null ? { skor_bukti_klaim: alt.skor_bukti_klaim } : {}),
        ...(alt.status_bukti ? { status_bukti: alt.status_bukti } : {}),
        ...(alt.apex_terdeteksi ? { apex_terdeteksi: alt.apex_terdeteksi } : {}),
        ...(alt.event_label ? { event_label: alt.event_label } : {}),
        ...(Array.isArray(alt.visible_text_ocr) && alt.visible_text_ocr.length
          ? { visible_text_ocr: alt.visible_text_ocr }
          : {}),
        ...(typeof alt.brand_visibility_score === "number"
          ? { brand_visibility_score: alt.brand_visibility_score }
          : {}),
        ...(typeof alt.is_packaging_hero === "boolean"
          ? { is_packaging_hero: alt.is_packaging_hero }
          : {}),
        ...(alt.brand_focus_box ? { brand_focus_box: alt.brand_focus_box } : {}),
        ...(alt.keadaan_produk ? { keadaan_produk: alt.keadaan_produk } : {}),
        // Status pengenalan alternatif (Gelombang 11): guard mutasi
        // QC/anti-ulang/post-QC membaca tingkat kontrak dari sini.
        ...(typeof alt.pengenalan_lolos === "boolean"
          ? { pengenalan_lolos: alt.pengenalan_lolos }
          : {}),
        ...(alt.pengenalan_skor != null ? { pengenalan_skor: alt.pengenalan_skor } : {}),
        ...((alt.pengenalan_peran || slotInfo.pengenalan_peran)
          ? { pengenalan_peran: alt.pengenalan_peran || slotInfo.pengenalan_peran }
          : {}),
        ...(alt.rangkaian_lengkap ? { rangkaian_lengkap: true } : {}),
        ...(alt.merek_status ? { merek_status: alt.merek_status } : {}),
        ...(alt.merek_disebut ? { merek_disebut: alt.merek_disebut } : {}),
        ...(alt.slot_pengenalan_produk ? { slot_pengenalan_produk: true } : {}),
        ...(alt.keadaan_produk_keyakinan != null
          ? { keadaan_produk_keyakinan: alt.keadaan_produk_keyakinan }
          : {}),
        ...(alt.merek_terbaca ? { merek_terbaca: alt.merek_terbaca } : {}),
        ...(alt.warna_dominan_produk ? { warna_dominan_produk: alt.warna_dominan_produk } : {}),
        ...(alt.varian_label ? { varian_label: alt.varian_label } : {}),
        ...(alt.scene_class ? { scene_class: alt.scene_class } : {}),
        // Gelombang 12: bukti/tier alternatif ikut agar guard QC
        // menilai tier dari bukti, bukan label saja.
        ...(typeof alt.pengenalan_tier === "number"
          ? { pengenalan_tier: alt.pengenalan_tier }
          : {}),
        ...(alt.unboxing_stage ? { unboxing_stage: alt.unboxing_stage } : {}),
        ...(typeof alt.is_unboxing_reveal === "boolean"
          ? { is_unboxing_reveal: alt.is_unboxing_reveal }
          : {}),
        ...(typeof alt.is_product_in_use === "boolean"
          ? { is_product_in_use: alt.is_product_in_use }
          : {}),
        ...(alt.visible_objects?.length ? { visible_objects: alt.visible_objects } : {}),
        ...(alt.visible_parts?.length ? { visible_parts: alt.visible_parts } : {}),
        ...(alt.visible_actions?.length ? { visible_actions: alt.visible_actions } : {}),
        ...(alt.visual_tags?.length ? { visual_tags: alt.visual_tags } : {}),
        ...(alt.fit_roles?.length ? { fit_roles: alt.fit_roles } : {}),
        ...(alt.kategori_produk ? { kategori_produk: alt.kategori_produk } : {}),
        ...(alt.jendela_awal_terbungkus ? { jendela_awal_terbungkus: true } : {}),
        ...(typeof alt.awal_terbungkus === "number"
          ? { awal_terbungkus: alt.awal_terbungkus }
          : {}),
        ...(alt.source_sha256 ? { source_sha256: alt.source_sha256 } : {}),
        ...(alt.label_bukti_visual?.length
          ? { label_bukti_visual: alt.label_bukti_visual }
          : {}),
        ...(alt.kata_kunci_id ? { kata_kunci_id: alt.kata_kunci_id } : {}),
        ...(alt.kata_kunci_kekuatan
          ? { kata_kunci_kekuatan: alt.kata_kunci_kekuatan }
          : {}),
        ...(alt.kata_kunci_status ? { kata_kunci_status: alt.kata_kunci_status } : {}),
        ...(typeof alt.kata_kunci_tingkat === "number"
          ? { kata_kunci_tingkat: alt.kata_kunci_tingkat }
          : {}),
        ...(typeof alt.kata_kunci_skor === "number"
          ? { kata_kunci_skor: alt.kata_kunci_skor }
          : {}),
        ...(alt.kata_kunci_alasan ? { kata_kunci_alasan: alt.kata_kunci_alasan } : {}),
        ...(alt.kata_kunci_saran ? { kata_kunci_saran: alt.kata_kunci_saran } : {}),
        ...(alt.hard_gate_pass != null ? { syarat_keras_lolos: alt.hard_gate_pass } : {}),
        ...(alt.skor_keselarasan
          ? { skor_keselarasan_total: alt.skor_keselarasan.total }
          : {}),
        alasan: `Cocok untuk ${peranSlot} · ${angleDiff} (${alt.jenis_bidikan}${apexLabel})${evLabel}`,
      };
    });
    return { ...best, kandidat_alternatif: alternatif };
  });

  // 5. Hitung overlay & pertahankan slot terkunci dari rencana.json sebelumnya
  const overlayInfo = hitungRencanaOverlay(infoProyek, slots, durAudio, cfg);
  overlayInfo.bgm_file = bgmDipilih;
  overlayInfo.bgm_start_offset = bgmStartOffset;
  if (bgmStructure) overlayInfo.bgm_structure = bgmStructure;
  if (slots[0]?.narrative_genre) overlayInfo.narrative_genre = slots[0].narrative_genre;

  // Story risers leading into climax_payoff / reversal transitions
  const storyRisers: number[] = [];
  for (let i = 1; i < slots.length; i++) {
    const role = slots[i].contrast_role;
    const prevRole = slots[i - 1].contrast_role;
    if ((role === "climax_payoff" || role === "reversal") && prevRole !== role) {
      const cutT = Number(slots[i].mulai || 0);
      if (cutT >= 1.2 && storyRisers.length < 2) {
        storyRisers.push(Number(cutT.toFixed(3)));
      }
    }
  }
  if (storyRisers.length) overlayInfo.story_risers = storyRisers;

  const rencanaPath = path.join(folderAbs, "rencana.json");
  let terkunciLama: any[] = [];
  if (fs.existsSync(rencanaPath)) {
    try {
      const oldData = JSON.parse(fs.readFileSync(rencanaPath, "utf8"));
      terkunciLama = (oldData.slot || []).filter((x: any) => x && x.terkunci === true);
    } catch {
      terkunciLama = [];
    }
  }

  const diegeticMixed = Boolean(
    cfg.diegetic_audio_aktif !== false &&
      !cfg.bisukan_audio_footage &&
      pilihan.some((p) => p.has_clean_diegetic_audio)
  );

  const demoVideoIds = videoSah
    .map((_, idx) => idx)
    .filter((idx) => videoRoles[idx] === "demo");
  const detailVideoIds = videoSah
    .map((_, idx) => idx)
    .filter((idx) => videoRoles[idx] === "detail");
  const usableDemoVideos = demoVideoIds.filter((idx) =>
    analyzedUnits.some((u) => u.video === idx && !u.is_unusable)
  ).length;
  const usableDetailVideos = detailVideoIds.filter((idx) =>
    analyzedUnits.some((u) => u.video === idx && !u.is_unusable)
  ).length;

  // QC coverage pra-render (tidak memblokir): per segmen tahap 4, kandidat
  // layak berbeda yang lolos syarat keras + kecukupan durasinya.
  const unitDurById = new Map(analyzedUnits.map((u) => [u.unit, Math.max(0, u.durasi)]));
  pilihan.forEach((picked: any, i: number) => {
    if (picked?.skor_keselarasan && i > 0) {
      const prev = pilihan[i - 1];
      picked.skor_keselarasan = applyContinuityToAlignmentAudit(
        picked.skor_keselarasan,
        computeContinuityScore(
          {
            videoId: prev?.video,
            shotType: prev?.jenis_bidikan,
            lumaAvg: prev?.luma_avg,
            warmthScore: prev?.warmth_score,
          },
          {
            videoId: picked.video,
            shotType: picked.jenis_bidikan,
            lumaAvg: picked.luma_avg,
            warmthScore: picked.warmth_score,
          }
        )
      );
    }
  });
  // Gelombang 7: sinkron kata penunjuk + antisipasi J/L-cut + bukti maksud
  // pada jendela final. Geser jendela sumber dalam batas unit/shot, tidak
  // masuk ekor (scene_trimmed_end), subtitle tetap sinkron VO karena yang
  // digeser hanya jendela sumber, bukan timing slot.
  const qcCoverageInputs: CoverageQcSlotInput[] = slots.map((slotInfo: any, i: number) => {
    const picked: any = pilihan[i] || {};
    return {
      slotIndex: i,
      segmentKey: slotInfo.segmen_indeks ?? null,
      segmentLabel:
        slotInfo.segmen_nama || slotInfo.peran_alur || picked.anchor_type || `Slot ${i + 1}`,
      anchor: picked.anchor_type || null,
      segmentSubtype: picked.segmen_subtype || slotInfo.segmen_subtype || null,
      requiredDurationSec: Math.max(0, Number(slotInfo.akhir) - Number(slotInfo.mulai)),
      chosenKey: picked.unit != null ? `unit:${picked.unit}` : null,
      chosenGatePass: picked.hard_gate_pass ?? null,
      chosenAlignment:
        typeof picked.skor_keselarasan?.total === "number"
          ? picked.skor_keselarasan.total
          : null,
      candidates: (scoredMatrix[i] || []).map((c) => ({
        key: `unit:${c.unit}`,
        durationSec: unitDurById.get(c.unit) ?? c.panjang,
        hardGatePass: c.hard_gate_pass ?? null,
        usable: !analyzedUnits.find((u) => u.unit === c.unit)?.is_unusable,
      })),
      suggestedShot: picked.suggested_shot_to_record || null,
      teksKlausa: String(slotInfo.teks_asli || "") || null,
      briefRingkasan: picked.brief_klausa?.ringkasan || null,
      klipTerpilihLabel:
        picked.video != null
          ? `${videoSah[picked.video] ? path.basename(videoSah[picked.video]) : `video ${picked.video}`} @${Number(picked.mulai || 0).toFixed(1).replace(".", ",")} dtk`
          : null,
      bagianCocok: picked.skor_keselarasan?.bagian_cocok || [],
      bagianHilang: (picked.brief_klausa?.objekWajib || []).filter(
        (o: string) => !(picked.skor_keselarasan?.bagian_cocok || []).includes(o)
      ),
      verifierStatus: picked.qc_verifier_status || null,
      verifierSkor: picked.qc_verifier_skor ?? null,
      verifierAlasan: picked.qc_verifier_alasan || null,
      repickHasil: picked.repick_hasil || null,
      ...(() => {
        const unit = analyzedUnits.find((u) => u.unit === picked.unit);
        const judge = judgeClauseVisual({
          productVisible: picked.has_product_visible ?? unit?.has_product_visible ?? null,
          // Judge ikut gagal bila slot pengenalan gagal keadaan/merek.
          actionMatchesClause:
            picked.slot_pengenalan_produk && picked.pengenalan_lolos === false
              ? false
              : picked.hard_gate_pass ?? null,
          variantCorrect: picked.hard_contradiction ? false : null,
          isTailOrTransitionOrEmpty: picked.scene_forbidden ? true : unit ? false : null,
          peakInsideWindow: picked.peak_inside_window ?? null,
          evidenceScore: picked.evidence_score ?? null,
          maksudKlausa: picked.maksud_klausa || slotInfo.maksud_klausa || null,
          buktiMaksudSkor: picked.bukti_maksud_skor ?? null,
          buktiMaksudLolos: picked.bukti_maksud_lolos ?? null,
        });
        return {
          judgeSkor: judge.score,
          judgeGatePass: judge.hardGatePass,
          judgeFailures: judge.failures,
          judgeAnswers: judge.answers,
          maksudKlausa: picked.maksud_klausa || slotInfo.maksud_klausa || null,
          buktiAda: typeof picked.bukti_maksud_lolos === "boolean" ? picked.bukti_maksud_lolos : null,
          saranShot: picked.suggested_shot_to_record || null,
          semuaKandidatTerlarang:
            (scoredMatrix[i] || []).length > 0 &&
            (scoredMatrix[i] || []).every((c: any) => c.scene_forbidden),
          slotPengenalanProduk: Boolean(picked.slot_pengenalan_produk),
          pengenalanLolos:
            typeof picked.pengenalan_lolos === "boolean" ? picked.pengenalan_lolos : null,
          pengenalanKeadaan: picked.keadaan_produk || null,
          pengenalanMerekStatus: picked.merek_status || null,
          pengenalanAlasan:
            picked.pengenalan_lolos === false
              ? (picked.pengenalan_gagal || []).join(" ") || picked.missing_reason || null
              : picked.pengenalan_alasan || null,
          pengenalanSaran: picked.slot_pengenalan_produk
            ? saranShotPengenalanProduk(picked.merek_disebut || null)
            : null,
          adaKandidatPengenalanLolos: (scoredMatrix[i] || []).some(
            (c: any) => c.pengenalan_lolos === true
          ),
          pengenalanPeran: picked.pengenalan_peran || slotInfo.pengenalan_peran || null,
          rangkaianLengkap: Boolean(picked.rangkaian_lengkap),
          adaFullBermerek: (scoredMatrix[i] || []).some(
            (c: any) => c.rangkaian_lengkap && (c.merek_status === "cocok" || !c.merek_disebut)
          ),
          adeganBerulangDengan: picked.adegan_berulang_dengan || [],
          kataKunciId: picked.kata_kunci_id || slotInfo.kata_kunci_utama?.id || null,
          kataKunciLabel: slotInfo.kata_kunci_utama?.label || null,
          kataKunciKekuatan:
            picked.kata_kunci_kekuatan || slotInfo.kata_kunci_utama?.kekuatan || null,
          kataKunciStatus: picked.kata_kunci_status || null,
          kataKunciSaran:
            picked.kata_kunci_saran || slotInfo.kata_kunci_utama?.saran_shot || null,
          adaKandidatKataKunciTerbukti: (scoredMatrix[i] || []).some(
            (c: any) => c.kata_kunci_status === "terbukti"
          ),
        };
      })(),
    };
  });
  let qcCoveragePraRender = evaluateCoverageQc(qcCoverageInputs);
  // Gap bukti visual final: slot anchor ketat yang terpilih gagal syarat
  // keras dinyatakan gap secara eksplisit (bukan diam-diam dianggap valid).
  visualEvidenceGapSlots = Array.from(
    new Set([
      ...visualEvidenceGapSlots,
      ...pilihan
        .map((picked: any, i: number) =>
          picked?.hard_gate_pass === false &&
          picked?.anchor_type &&
          picked.anchor_type !== "PENDUKUNG"
            ? i
            : -1
        )
        .filter((i: number) => i >= 0),
    ])
  ).sort((a, b) => a - b);

  // Verifier vision per slot (opsional, ter-cache, tidak memblokir):
  // menilai frame awal/tengah/akhir klip terpilih terhadap narasi +
  // panduan visual tahap 4 + struktur slot. Default SELEKTIF hanya slot
  // ragu (cap 4/video, ter-cache); KATAKLIP_SLOT_VERIFIER=0 mematikan,
  // =all memverifikasi semua slot. Hasil masuk metadata QC qc_verifier_slot;
  // verifier tidak menukar klip dan kegagalannya tidak menggagalkan render.
  const tSlotVerifier0 = Date.now();
  const slotVerifierInputs: SlotVerifierSlotInput[] = slots.map((slotInfo: any, i: number) => {
    const picked: any = pilihan[i] || {};
    const mulai = Math.max(0, Number(picked.mulai || 0));
    const panjang = Math.max(0.2, Number(picked.panjang || 0.8));
    const frameAt = (position: "awal" | "tengah" | "akhir", frac: number) => ({
      position,
      videoId: picked.video ?? null,
      videoFile: videoSah[picked.video] ? path.basename(videoSah[picked.video]) : null,
      sourceSha256: picked.source_sha256 || null,
      timestampSec: Number((mulai + panjang * frac).toFixed(3)),
    });
    return {
      slotIndex: i,
      narration: String(slotInfo.teks_asli || ""),
      visualDirection:
        slotInfo.visual_contract?.visualDirection ||
        slotInfo.visual_contract?.required_visual_proof ||
        slotInfo.arahan_visual ||
        slotInfo.visual_metaphor ||
        null,
      structure: {
        anchor: picked.anchor_type || slotInfo.anchor_type || null,
        segmentName: slotInfo.segmen_nama || null,
        segmentSubtype: picked.segmen_subtype || slotInfo.segmen_subtype || null,
        structureName:
          picked.struktur_asli?.nama_struktur ||
          slotInfo.struktur_asli?.nama_struktur ||
          null,
        peranAlur: slotInfo.peran_alur || null,
      },
      requiredParts: slotInfo.visual_contract?.required_parts || [],
      requiredActions: slotInfo.visual_contract?.required_actions || [],
      chosenAlignment:
        typeof picked.skor_keselarasan?.total === "number"
          ? picked.skor_keselarasan.total
          : undefined,
      variantKey: (picked as any).variant_key || undefined,
      kataKunci: slotInfo.kata_kunci_utama
        ? {
            id: slotInfo.kata_kunci_utama.id,
            label: slotInfo.kata_kunci_utama.label,
            kekuatan: slotInfo.kata_kunci_utama.kekuatan,
            visualWajib: slotInfo.kata_kunci_utama.visual_wajib,
            saranShot: slotInfo.kata_kunci_utama.saran_shot,
            status: picked.kata_kunci_status || null,
          }
        : null,
      frames: [frameAt("awal", 0.12), frameAt("tengah", 0.5), frameAt("akhir", 0.88)],
    };
  });
  const qcVerifierSlot = await runServerSlotVerifier({
    slots: slotVerifierInputs,
    folderCache,
    frameProvider: async (slotInput) => {
      const picked: any = pilihan[slotInput.slotIndex] || {};
      const videoPath = videoSah[picked.video] || "";
      if (!videoPath) return null;
      const stripOut = path.join(
        folderCache,
        `_slot_verifier_${slotInput.slotIndex}_${Date.now()}.jpg`
      );
      try {
        const strip = await generateTimelineSlotsContactStrip({
          slots: [
            {
              slotIdx: slotInput.slotIndex,
              videoPath,
              timestampSec: slotInput.frames[1]?.timestampSec || 0,
              timestampsSec: slotInput.frames.map((f) => f.timestampSec || 0),
            },
          ],
          outJpgPath: stripOut,
        });
        if (!strip?.base64) return null;
        return [
          {
            positions: ["awal", "tengah", "akhir"] as Array<"awal" | "tengah" | "akhir">,
            mimeType: "image/jpeg",
            dataBase64: strip.base64,
          },
        ];
      } finally {
        try {
          fs.rmSync(stripOut, { force: true });
        } catch {
          // abaikan kegagalan bersih-bersih strip verifier
        }
      }
    },
  }).catch(() => null);
  benchmark.recordStage("verify_slot_vision", Date.now() - tSlotVerifier0, {
    aktif: qcVerifierSlot?.aktif ?? false,
    panggilan_vision: qcVerifierSlot?.statistik.panggilan_vision ?? 0,
    dari_cache: qcVerifierSlot?.statistik.dari_cache ?? 0,
  });
  if (qcVerifierSlot) {
    qcVerifierSlot.slot.forEach((result) => {
      const picked: any = pilihan[result.slot_index];
      if (!picked) return;
      picked.qc_verifier_status = result.status;
      picked.qc_verifier_skor = result.skor;
      picked.qc_verifier_alasan = result.alasan;
    });

    // Re-pick otomatis satu putaran (Gelombang 5): slot tidak_cocok yang
    // tidak terkunci diganti kandidat lain terbaik dari matriks skor yang
    // sama — lolos syarat keras, bukan kontradiksi, tidak dipakai slot lain,
    // alignment tidak turun jauh. Gagal → pilihan awal + tandai QC.

    // QC coverage dihitung ulang sesudah verifier/re-pick agar status
    // segmen tidak lagi "lolos" bersamaan verifier tidak_cocok.
    qcCoverageInputs.forEach((input, i) => {
      const picked: any = pilihan[i] || {};
      input.chosenKey = picked.unit != null ? `unit:${picked.unit}` : null;
      input.chosenGatePass = picked.hard_gate_pass ?? null;
      input.chosenAlignment =
        typeof picked.skor_keselarasan?.total === "number"
          ? picked.skor_keselarasan.total
          : null;
      input.briefRingkasan = picked.brief_klausa?.ringkasan || null;
      input.klipTerpilihLabel =
        picked.video != null
          ? `${videoSah[picked.video] ? path.basename(videoSah[picked.video]) : `video ${picked.video}`} @${Number(picked.mulai || 0).toFixed(1).replace(".", ",")} dtk`
          : null;
      input.bagianCocok = picked.skor_keselarasan?.bagian_cocok || [];
      input.bagianHilang = (picked.brief_klausa?.objekWajib || []).filter(
        (o: string) => !(picked.skor_keselarasan?.bagian_cocok || []).includes(o)
      );
      input.verifierStatus = picked.qc_verifier_status || null;
      input.verifierSkor = picked.qc_verifier_skor ?? null;
      input.verifierAlasan = picked.qc_verifier_alasan || null;
      input.repickHasil = picked.repick_hasil || null;
      input.slotPengenalanProduk = Boolean(picked.slot_pengenalan_produk);
      input.pengenalanLolos =
        typeof picked.pengenalan_lolos === "boolean" ? picked.pengenalan_lolos : null;
      input.pengenalanKeadaan = picked.keadaan_produk || null;
      input.pengenalanMerekStatus = picked.merek_status || null;
      input.pengenalanAlasan =
        picked.pengenalan_lolos === false
          ? (picked.pengenalan_gagal || []).join(" ") || picked.missing_reason || null
          : picked.pengenalan_alasan || null;
      input.pengenalanSaran = picked.slot_pengenalan_produk
        ? saranShotPengenalanProduk(picked.merek_disebut || null)
        : null;
      input.kataKunciId = picked.kata_kunci_id || slots[i]?.kata_kunci_utama?.id || null;
      input.kataKunciLabel = slots[i]?.kata_kunci_utama?.label || null;
      input.kataKunciKekuatan =
        picked.kata_kunci_kekuatan || slots[i]?.kata_kunci_utama?.kekuatan || null;
      input.kataKunciStatus = picked.kata_kunci_status || null;
      input.kataKunciSaran =
        picked.kata_kunci_saran || slots[i]?.kata_kunci_utama?.saran_shot || null;
    });
    qcCoveragePraRender = evaluateCoverageQc(qcCoverageInputs);
  }

  // Audit final anti-ulang sebelum rencana disimpan/dirender: flag
  // bentrok tanpa mengganti/menggeser pilihan perencana.
  const kekuranganAdeganUnikFinal = (() => {
        // Audit saja: flag bentrok tanpa mengganti/menggeser pilihan.
        const jendelaAudit = pilihan.map((c: any, i: number) =>
          jendelaSumberDariKandidat(c, i, slots[i])
        );
        for (const flag of hitungFlagPakaiUlang(jendelaAudit)) {
          const c = pilihan[flag.slotIndeks];
          if (!c) continue;
          c.pakai_ulang_slot = flag.pakaiUlang;
          c.adegan_berulang_dengan = flag.berulangDengan;
          if (flag.pakaiUlang) c.footage_kurang = true;
        }
        const pasanganAudit = auditJendelaFinal(jendelaAudit);
        return {
          ada: pasanganAudit.length > 0,
          pasangan: pasanganAudit.map((x) => ({
            slotA: x.slotA,
            slotB: x.slotB,
            overlapDetik: x.overlapDetik,
            sebab: (x.terkunciA || x.terkunciB ? "terkunci" : "stok_habis") as
              | "terkunci"
              | "stok_habis",
            pesan: x.pesan,
          })),
          saran:
            pasanganAudit.length > 0
              ? "Tambahkan footage adegan lain atau longgarkan kunci slot yang berulang."
              : null,
        };
      })();
  pakaiUlang = pilihan.filter((p: any) => p?.pakai_ulang_slot).length;
  qcCoverageInputs.forEach((input, i) => {
    const picked: any = pilihan[i] || {};
    input.adeganBerulangDengan = picked.adegan_berulang_dengan || [];
    input.pengenalanPeran = picked.pengenalan_peran || slots[i]?.pengenalan_peran || null;
    input.rangkaianLengkap = Boolean(picked.rangkaian_lengkap);
    input.kataKunciStatus = picked.kata_kunci_status || null;
    input.kataKunciId = picked.kata_kunci_id || slots[i]?.kata_kunci_utama?.id || null;
    input.kataKunciKekuatan =
      picked.kata_kunci_kekuatan || slots[i]?.kata_kunci_utama?.kekuatan || null;
  });
  qcCoveragePraRender = evaluateCoverageQc(qcCoverageInputs);

  const rencana = susunRencana({
    infoProyek,
    cfg,
    fileAudio,
    durAudio,
    videoSah,
    durasiVideo,
    slots,
    pilihan,
    pakaiUlang,
    catatanTambahan: {
      mesin_perencana: cfg.mesin_perencana,
      ...(ringkasanMesinBaru ? { perencana_baru: ringkasanMesinBaru } : {}),
      vo_di_trim: voTrim.diTrim,
      vo_detik_dibuang: voTrim.detikDibuang,
      beat_sync_aktif: beatsBgm.length > 0,
      platform_target: cfg.platform_target,
      footage_lebih_pendek_dari_vo: footageShortageReuse,
      unusable_fallback_slots: unusableFallbackSlots,
      kekurangan_bukti_visual: visualEvidenceGapSlots.length > 0,
      bukti_visual_kurang_slots: visualEvidenceGapSlots,
      ...(visualEvidenceGapSlots.length > 0
        ? {
            affiliate_compliance_warning: `${visualEvidenceGapSlots.length} slot kekurangan bukti visual yang sesuai struktur/panduan (bukan kekurangan durasi footage); klip cadangan dipakai. Rekam shot yang membuktikan slot tersebut.`,
          }
        : {}),
      qc_coverage_pra_render: qcCoveragePraRender,
      kekurangan_adegan_unik: kekuranganAdeganUnikFinal,
      ...(pesanKekuranganAdeganUnik(kekuranganAdeganUnikFinal)
        ? { kekurangan_adegan_unik_pesan: pesanKekuranganAdeganUnik(kekuranganAdeganUnikFinal) }
        : {}),
      ...(qcVerifierSlot ? { qc_verifier_slot: qcVerifierSlot } : {}),
      stt_confidence_high: slots.every((s) => s.stt_confidence_high !== false),
      wajib_dua_kategori: isStrictDualMode || hasExplicitDualRoles,
      demo_tersedia: demoVideoIds.length,
      detail_tersedia: detailVideoIds.length,
      demo_layak: usableDemoVideos,
      detail_layak: usableDetailVideos,
      ...(() => {
        const gapHints = Array.from(
          new Set(
            pilihan
              .filter((p) => p.unmatched_visual_gap && p.gap_hint)
              .map((p) => String(p.gap_hint))
          )
        );
        const roleHints =
          isStrictDualMode && (usableDemoVideos === 0 || usableDetailVideos === 0)
            ? [
                ...(usableDemoVideos === 0
                  ? ["Mode 2 kategori wajib memiliki minimal 1 video Demo yang tajam & terang."]
                  : []),
                ...(usableDetailVideos === 0
                  ? ["Mode 2 kategori wajib memiliki minimal 1 video Detail produk yang tajam & terang."]
                  : []),
              ]
            : [];
        const allHints = Array.from(
          new Set([...roleHints, ...gapHints, ...qcCoveragePraRender.pesan])
        );
        return allHints.length > 0 ? { missing_clip_hints: allHints } : {};
      })(),
      narrative_genre: slots[0]?.narrative_genre || "affiliate_persuasion",
      director_critique_score: null,
      transkrip_status: transkripHolder.meta?.status || null,
      transkrip_sumber: transkripHolder.meta?.sumber || null,
      transkrip_peringatan: transkripHolder.meta?.peringatan || null,
      transkrip_kemiripan_skrip: transkripHolder.meta?.kemiripan_skrip ?? null,
      teks_transkrip_vo: transkripHolder.meta?.teks_transkrip_vo || null,
      ...(() => {
        const bp = infoProyek.gagaswara_blueprint || null;
        const hasBp = Boolean(bp && Array.isArray(bp.segments) && bp.segments.length > 0);
        const srtMethod = bp?.srt_method || "unknown";
        const audioConfidenceHigh = slots.every((s) => s.stt_confidence_high !== false);
        const durationAlignment = evaluateDurationAlignment(
          bp?.target_duration_sec || bp?.estimated_duration_sec || null,
          durAudio
        );
        const overlayTruncWarnings: string[] = [
          ...(Array.isArray(overlayInfo.overlay_truncation_warnings)
            ? overlayInfo.overlay_truncation_warnings
            : []),
        ];
        if (hasBp) {
          for (const seg of bp!.segments) {
            if (seg.overlay_text) {
              const chk = detectOverlayTruncation(seg.overlay_text, cfg.hook_text_kata_maks || 7);
              if (chk.truncated && chk.warning && !overlayTruncWarnings.includes(chk.warning)) {
                overlayTruncWarnings.push(chk.warning);
              }
            }
          }
        }
        const preflightClips: PreflightMediaClip[] = videoSah.map((vp, idx) => {
          const uList = analyzedUnits.filter((u) => u.video === idx);
          const usableList = uList.filter((u) => !u.is_unusable);
          const bestAny = usableList[0] || uList[0];
          const maxBrand = uList.reduce((m, u) => Math.max(m, Number(u.brand_visibility_score ?? 0)), 0);
          const maxMacro = uList.reduce((m, u) => Math.max(m, Number(u.macro_detail_quality ?? 0)), 0);
          const maxMotion = uList.reduce((m, u) => Math.max(m, Number(u.gerak ?? 0)), 0);
          const unboxingStage =
            uList.find((u) => u.unboxing_stage && u.unboxing_stage !== "none")?.unboxing_stage ||
            "none";
          return {
            file: path.basename(vp),
            role: videoRoles[idx] || null,
            usable: usableList.length > 0,
            has_product_visible: uList.some((u) => u.has_product_visible !== false),
            shot_type:
              uList.some((u) => u.jenis_bidikan === "close-up")
                ? "close-up"
                : bestAny?.jenis_bidikan || null,
            visual_summary: uList
              .map((u) => `${u.visual_summary || ""} ${u.event_label || ""}`)
              .join(" ")
              .trim(),
            is_scroll_stopper: uList.some((u) => u.is_scroll_stopper),
            is_packaging_hero: uList.some((u) => u.is_packaging_hero),
            is_unboxing_reveal: uList.some((u) => u.is_unboxing_reveal),
            is_packing_hero: uList.some((u) => u.is_packing_hero),
            is_product_in_use: uList.some((u) => u.is_product_in_use),
            has_color_variants: uList.some((u) => u.has_color_variants),
            brand_visibility_score: maxBrand,
            macro_detail_quality: maxMacro,
            unboxing_stage: unboxingStage,
            affiliate_pillar: bestAny?.affiliate_pillar || null,
            motion_score: maxMotion,
          };
        });
        const panduanVisualPreflight = evaluatePanduanVisualPreflight({
          clips: preflightClips,
          blueprintSegments: bp?.segments || null,
        });
        const auditWarnings: string[] = [];
        if (!hasBp) {
          auditWarnings.push(
            "Blueprint Tahap 4 tidak ditemukan; ClipCut memakai analisis naskah otomatis tanpa panduan visual terstruktur."
          );
        }
        if (srtMethod === "client_fallback" || !audioConfidenceHigh) {
          auditWarnings.push(
            "Timing suara belum memakai alignment akustik penuh; potongan dijaga tetap pada jeda bicara tanpa J/L-cut."
          );
        }
        if (durationAlignment.status === "mismatch" && durationAlignment.message) {
          auditWarnings.push(durationAlignment.message);
        }
        for (const w of overlayTruncWarnings) auditWarnings.push(w);
        const mappedSlotCount = slots.filter((s) => s.segmen_indeks != null).length;
        const blueprintSyncAudit: BlueprintSyncAudit = {
          has_blueprint: hasBp,
          srt_method: srtMethod,
          audio_confidence_high: audioConfidenceHigh,
          duration_alignment: durationAlignment,
          overlay_truncation_warnings: overlayTruncWarnings,
          segment_count: bp?.segments?.length || 0,
          mapped_slot_count: mappedSlotCount,
          vibe_recommendation: vibeRec,
          warnings: auditWarnings,
        };
        return {
          blueprint_sync_audit: blueprintSyncAudit,
          panduan_visual_preflight: panduanVisualPreflight,
        };
      })(),
      audio_footage_dibisukan: !diegeticMixed,
      mix_channels: [
        "VO",
        ...(diegeticMixed ? ["AMBIENCE"] : []),
        ...(cfg.sfx_aktif !== false ? ["SFX"] : []),
        ...(bgmDipilih ? ["BGM"] : []),
      ],
    },
    overlayInfo,
  });

  if (terkunciLama.length) {
    const videoAbsMap = new Map(videoSah.map((vp, vi) => [path.resolve(vp), vi]));
    const dipakaiBaru = new Set<number>();
    for (const oldS of terkunciLama) {
      const vpOld = path.resolve(String(oldS.video_path || ""));
      if (!videoAbsMap.has(vpOld)) continue;
      const oa = Number(oldS.mulai || 0);
      const ob = Number(oldS.akhir || 0);
      let kandidatIdx: number | null = null;
      let overlapMaks = -1;
      rencana.slot.forEach((ns, j) => {
        if (dipakaiBaru.has(j)) return;
        const ovLen = Math.min(ob, ns.akhir) - Math.max(oa, ns.mulai);
        if (ovLen > overlapMaks) {
          overlapMaks = ovLen;
          kandidatIdx = j;
        }
      });
      if (kandidatIdx === null || overlapMaks <= 0.1) continue;
      dipakaiBaru.add(kandidatIdx);
      const targetS = rencana.slot[kandidatIdx];
      const srcDur = Number(oldS.sumber_durasi || targetS.durasi);
      targetS.video_id = videoAbsMap.get(vpOld)!;
      targetS.video_file = path.basename(vpOld);
      targetS.video_path = vpOld;
      targetS.sumber_mulai = Number(Number(oldS.sumber_mulai || 0).toFixed(6));
      targetS.sumber_durasi = Number(srcDur.toFixed(6));
      targetS.faktor_slowmo = Number(
        Math.min(1.12, cfg.slowmo_maks || 1.12, Math.max(1.0, targetS.durasi / Math.max(0.1, srcDur))).toFixed(6)
      );
      if (oldS.arah_zoom === "in" || oldS.arah_zoom === "out") targetS.arah_zoom = oldS.arah_zoom;
      if (oldS.kekuatan_zoom != null) targetS.kekuatan_zoom = Number(oldS.kekuatan_zoom);
      delete (targetS as unknown as Record<string, unknown>).boomerang;
      targetS.terkunci = true;
    }
  }

  // Slot terkunci tidak digeser gerbang final; bentroknya terflag.
  if (antiUlangServerAktif()) {
    const jendelaRencana = rencana.slot.map((sl, i) =>
      jendelaSumberDariKandidat(
        {
          video: sl.video_id,
          mulai: sl.sumber_mulai,
          panjang: sl.sumber_durasi,
          unit: sl.unit,
          scene_id: sl.scene_id,
          source_sha256: sl.source_sha256,
          rangkaian_lengkap: (sl as any).rangkaian_lengkap,
          terkunci: sl.terkunci,
        },
        i,
        slots[i]
      )
    );
    const pasanganTerkunci = auditJendelaFinal(jendelaRencana);
    for (const flag of hitungFlagPakaiUlang(jendelaRencana)) {
      const sl = rencana.slot[flag.slotIndeks];
      if (!sl) continue;
      sl.pakai_ulang_slot = flag.pakaiUlang;
      if (flag.berulangDengan.length) sl.adegan_berulang_dengan = flag.berulangDengan;
    }
    if (pasanganTerkunci.length) {
      (rencana.ringkasan as any).kekurangan_adegan_unik = {
        ada: true,
        pasangan: pasanganTerkunci.map((x) => ({
          slotA: x.slotA,
          slotB: x.slotB,
          overlapDetik: x.overlapDetik,
          sebab: x.terkunciA || x.terkunciB ? "terkunci" : "stok_habis",
          pesan: x.pesan,
        })),
        saran: "Tambahkan footage adegan lain atau longgarkan kunci slot yang berulang.",
      };
    }
    rencana.ringkasan.potongan_adegan_dipakai_ulang = rencana.slot.filter(
      (sl) => sl.pakai_ulang_slot
    ).length;
  }

  const sourceDurMap = new Map<number, number>();
  (rencana.video_sumber || []).forEach((v) => {
    sourceDurMap.set(Number(v.id), Number(v.durasi || 0));
  });

  // G19: slot yang jendela bersihnya masih lebih pendek dari slot
  // sesudah pemecahan perencana adalah kekurangan footage nyata:
  // diflag jujur, render mengisi maju dengan slow-mo terbatas
  // darurat. Tidak ada putar-mundur di jalur mana pun.
  const slowmoHardCap = Math.min(1.12, Math.max(1.0, Number(cfg.slowmo_maks || 1.12)));
  for (const cur of rencana.slot) {
    delete (cur as unknown as Record<string, unknown>).boomerang;
    if (
      Number(cur.sumber_durasi || 0) * slowmoHardCap <
      Number(cur.durasi || 0) - 0.05
    ) {
      cur.footage_kurang = true;
      cur.catatan_bukti = [
        cur.catatan_bukti,
        "Jendela bersih lebih pendek dari slot dan cutaway pembukti lain habis; slow-mo terbatas dipakai.",
      ]
        .filter(Boolean)
        .join(" ");
    }
  }
  rencana.slot.forEach((sl, idx) => {
    sl.indeks = idx;
  });


  const qcRepairs = perbaikiRencanaOtomatisQC(rencana, cfg);
  if (qcRepairs.length > 0) {
    report(`Auto-QC menyempurnakan ${qcRepairs.length} penyesuaian akhir...`, 71);
  }

  const assignedMotion = assignCameraMotionToSlots(
    rencana.slot,
    cfg.motion_preset || "dynamic",
    String(cfg.anti_duplikat_seed || infoProyek.nama || "kataklip")
  );
  rencana.slot = rencana.slot.map((sl, idx) =>
    sl.terkunci && sl.camera_motion ? sl : assignedMotion[idx] || sl
  );
  const continuityAdj = computeSlotColorContinuityAdjustments(rencana.slot);
  rencana.slot.forEach((sl, idx) => {
    const cAdj = continuityAdj[idx];
    if (!cAdj) return;
    sl.color_continuity_luma_delta = cAdj.lumaDelta;
    sl.color_continuity_warmth_delta = cAdj.warmthDelta;
  });

  if (cfg.reroll_seed && Array.isArray(cfg.prior_slot_signatures) && rencana.slot.length > 0) {
    const priorZoomMap = new Map<number, "in" | "out">();
    for (const sig of cfg.prior_slot_signatures) {
      if (sig && (sig.arah_zoom === "in" || sig.arah_zoom === "out")) {
        priorZoomMap.set(Number(sig.slot_idx), sig.arah_zoom);
      }
    }
    rencana.slot.forEach((sl, idx) => {
      if (sl.terkunci) return;
      const prevZ = priorZoomMap.get(idx);
      if (prevZ) {
        sl.arah_zoom = prevZ === "in" ? "out" : "in";
      } else if (idx % 2 === 0) {
        sl.arah_zoom = sl.arah_zoom === "in" ? "out" : "in";
      }
    });
  }

  rencana.ringkasan = rencana.ringkasan || {};
  rencana.ringkasan.editing_telemetry = buildEditingTelemetry(
    rencana.slot,
    rencana.video_sumber
  );

  simpanRencana(rencana, rencanaPath);

  let outputPath: string | null = null;
  let loudness: LoudnessInfo | null = null;
  if (!params.hanyaRencana) {
    const skipLoudnessAudit = Boolean(
      params.cliOverrides?.skip_loudness_audit || cfg.render_quality_preset === "cepat_720p"
    );
    const skipTwoPassLoudnorm = Boolean(params.cliOverrides?.skip_two_pass_loudnorm);
    const skipAutoQcRepair = Boolean(
      params.cliOverrides?.skip_auto_qc_repair || cfg.render_quality_preset === "cepat_720p"
    );
    const skipFullFrameScan = Boolean(
      params.cliOverrides?.skip_full_frame_scan || cfg.render_quality_preset === "cepat_720p"
    );
    markPhase("timeline_pemilihan_rerank");
    report("Menyatukan video akhir & menyelaraskan suara...", 72);
    const tRender0 = Date.now();
    const exp = await eksporFinal(
      rencana,
      folderAbs,
      rencanaPath,
      params.output,
      (subPct, stepLabel) => {
        const mapped = Math.max(72, Math.min(97, Math.round(72 + (subPct / 100) * 25)));
        report(stepLabel || "Menyatukan video akhir & menyelaraskan suara...", mapped);
      },
      { skipLoudnessAudit, skipTwoPassLoudnorm, skipAutoQcRepair, skipFullFrameScan }
    );
    benchmark.recordStage("render_export_final", Date.now() - tRender0, {
      cache_hit: exp.cache_hit,
      total_potongan: exp.total_potongan,
      encode_passes: exp.encode_passes ?? 1,
      fast_copy_assembly: Boolean(exp.fast_copy_assembly),
      ...(exp.phase_timings_ms
        ? Object.fromEntries(
            Object.entries(exp.phase_timings_ms).map(([k, v]) => [`fase_${k}_ms`, v])
          )
        : {}),
    });
    phaseMarkMs = Date.now();
    benchmark.noteCacheHit(exp.cache_hit);
    benchmark.noteCacheMiss(Math.max(0, exp.total_potongan - exp.cache_hit));
    benchmark.noteRenderInfo({
      encodePasses: exp.encode_passes ?? 1,
      fastCopyAssembly: Boolean(exp.fast_copy_assembly),
      // Diagnosis M1: encoder + konkurensi + memori yang benar-benar dipakai.
      ...(await infoEncoderTerpilih(cfg).catch(() => ({}))),
    });
    outputPath = exp.output_path;
    loudness = exp.loudness;
    if (outputPath && !loudness && !skipLoudnessAudit) {
      loudness = await ukurLoudnessEbur128(outputPath);
    }
    // Jadwalkan proxy preview setelah render final selesai agar FFmpeg tidak berebut CPU/disk saat ekspor
    jadwalkanProxyVideoProyek(videoSah, folderAbs);
  } else {
    jadwalkanProxyVideoProyek(videoSah, folderAbs);
  }

  const benchmarkReport = benchmark.persist(path.join(folderAbs, "_laporan"));
  rencana.ringkasan = rencana.ringkasan || {};
  (rencana.ringkasan as any).benchmark = benchmarkReport;
  simpanRencana(rencana, rencanaPath);

  const waktuDetik = Number(((Date.now() - mulaiTotal) / 1000).toFixed(2));

  return {
    rencana_path: rencanaPath,
    output_path: outputPath,
    loudness,
    waktu_detik: waktuDetik,
    rencana,
  };
}
