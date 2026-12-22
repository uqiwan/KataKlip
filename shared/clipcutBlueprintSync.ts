/**
 * Shared Stage 1–4 → Stage 5 (ClipCut) Blueprint Sync Contract & Helpers.
 * Keeps structured Panduan Visual, audio confidence, duration targets,
 * mood/SFX guidance, and pre-flight readiness aligned across Server, Local/Android, and UI.
 */

import { sinyalRevealKuatDariTeks } from "./clipcutProductIntro.ts";

/**
 * Gelombang 12: panduan tahap 4 produk sebagai solusi / hangtag /
 * kemasan plastik dipegang adalah pengenalan produk, bukan detail.
 */
const RE_PANDUAN_PENGENALAN_BLUEPRINT =
  /\bproduk\s+sebagai\s+solusi\b|\b(hangtag|hang\s+tag)\b[^.!?]{0,60}\b(kemasan|plastik|plastic|packaging|dipegang|memegang|terbaca|merek|utuh|terbungkus)\b|\b(kemasan|plastik|plastic|packaging)\b[^.!?]{0,60}\b(hangtag|hang\s+tag)\b|\bkemasan\s+plastik\b[^.!?]{0,60}\b(dipegang|memegang|tangan|utuh|terbaca|merek|bening|transparan)\b|\b(dipegang|memegang|tangan\s+memegang)\b[^.!?]{0,60}\b(kemasan\s+plastik|kemasan\s+utuh|plastik\s+bening|plastik\s+transparan|clear\s+plastic|hangtag)\b|\bclear\s+plastic\s+packaging\b/;

function dialogRevealKuat(spokenDialogue?: string | null): boolean {
  return sinyalRevealKuatDariTeks(spokenDialogue).kuat;
}

function panduanPengenalanKuat(visualDirection?: string | null): boolean {
  return RE_PANDUAN_PENGENALAN_BLUEPRINT.test(
    String(visualDirection || "").toLowerCase()
  );
}

export type BlueprintSegmentPillar =
  | "hook"
  | "solusi_produk"
  | "penjelasan_produk"
  | "penutup";

export type BlueprintShotType = "wide" | "medium" | "close-up" | "action";

export type BlueprintUnboxingStage =
  | "none"
  | "sealed_package"
  | "opening_process"
  | "product_reveal"
  | "full_unboxing_sequence";

export type BlueprintEnergyLevel = "low" | "medium" | "high";

export type BlueprintSrtMethod =
  | "gemini_audio_align"
  | "ffmpeg_silence_align"
  | "client_fallback"
  | "unknown";

/**
 * Subtype struktur asli tahap 4 (sebelum dipetakan ke pilar kanonis).
 * Nama segmen asli selalu dipertahankan apa adanya di `original_segment_name`;
 * subtype ini hanya label turunan deterministik agar kontrak semantik per slot
 * tetap membedakan mis. PROBLEM vs DEMO vs VALUE yang sama-sama masuk pilar
 * penjelasan_produk, atau BEFORE vs AFTER.
 */
export type BlueprintSegmentSubtype =
  | "hook"
  | "problem"
  | "before"
  | "solusi"
  | "reveal_curiosity"
  | "unboxing"
  | "demo"
  | "tutorial"
  | "detail"
  | "benefit"
  | "after"
  | "testimoni"
  | "perbandingan"
  | "objection"
  | "promo"
  | "cta"
  | "penutup"
  | "transisi"
  | "lainnya";

export function deriveSegmentSubtype(params: {
  segmentName?: string | null;
  visualDirection?: string | null;
  spokenDialogue?: string | null;
}): BlueprintSegmentSubtype {
  const name = String(params.segmentName || "").toLowerCase();
  const fromName = subtypeFromText(name);
  // Gelombang 12: kalimat reveal bermerek di dialog ("spill celana
  // formal dari riliza") dan panduan produk sebagai solusi/hangtag/
  // kemasan plastik dipegang mengalahkan nama segmen lain
  // (detail/demo/benefit/...) — dulu kalimat reveal diratakan jadi
  // detail. Nama hook/before/after/cta/penutup eksplisit tetap
  // dihormati di level segmen; slot reveal di dalamnya ditandai
  // tandaiPeranPengenalanSlot dari teks VO per klausa.
  const namaTerjaga = ["hook", "before", "after", "cta", "penutup"].includes(
    fromName
  );
  if (
    !namaTerjaga &&
    (dialogRevealKuat(params.spokenDialogue) ||
      panduanPengenalanKuat(params.visualDirection))
  ) {
    return "reveal_curiosity";
  }
  // Nama segmen adalah sumber utama; panduan visual/dialog hanya cadangan
  // bila nama generik ("Segmen 3") tidak memberi sinyal apa pun.
  if (fromName !== "lainnya") return fromName;
  if (name.trim() && !/^(segmen|segment|bagian|part)\s*\d*$/.test(name.trim())) return "lainnya";
  const fallback = `${String(params.visualDirection || "").toLowerCase()} ${String(
    params.spokenDialogue || ""
  ).toLowerCase()}`;
  return subtypeFromText(fallback);
}

function subtypeFromText(text: string): BlueprintSegmentSubtype {
  const t = ` ${text.replace(/[_-]+/g, " ")} `;
  if (/\b(before|sebelum|kondisi awal|awal mula)\b/.test(t)) return "before";
  if (/\b(after|sesudah|transformasi|hasil akhir|hasilnya)\b/.test(t)) return "after";
  if (/\b(product reveal|reveal produk|reveal curiosity|reveal|curiosity)\b/.test(t)) return "reveal_curiosity";
  // Gelombang 12: frasa reveal narasi/panduan sebelum detail/demo.
  if (
    /\b(akhirnya (nemu|ketemu|dapat)|untungnya|spill|kenalin|produk ini|solusinya)\b[^.!?]{0,80}\bdari\b/.test(t) ||
    /\bproduk sebagai solusi\b/.test(t) ||
    RE_PANDUAN_PENGENALAN_BLUEPRINT.test(t)
  ) {
    return "reveal_curiosity";
  }
  if (/\b(unbox|unboxing|buka kemasan|pembukaan paket)\b/.test(t)) return "unboxing";
  if (/\b(hook|pembuka|teaser|stop scroll|scroll stopper)\b/.test(t)) return "hook";
  if (/\b(problem|masalah|pain|keluhan|kendala)\b/.test(t)) return "problem";
  if (/\b(cta|call to action|ajakan|checkout|keranjang)\b/.test(t)) return "cta";
  if (/\b(closing|penutup|outro)\b/.test(t)) return "penutup";
  if (/\b(testimoni|testimonial|review jujur|kata mereka|pengalaman)\b/.test(t)) return "testimoni";
  if (/\b(perbandingan|compare|versus|vs|banding)\b/.test(t)) return "perbandingan";
  if (/\b(objection|keberatan|ragu|faq|tanya jawab|pertanyaan)\b/.test(t)) return "objection";
  if (/\b(promo|diskon|harga|penawaran|flash sale)\b/.test(t)) return "promo";
  if (/\b(tutorial|cara pakai|cara menggunakan|langkah|step)\b/.test(t)) return "tutorial";
  if (/\b(feature demonstration|demonstration|demo|demonstrasi|praktik|uji|pembuktian|bukti)\b/.test(t)) return "demo";
  if (/\b(detail|fitur|spesifikasi|tekstur|bahan|jahitan|close up|makro|macro)\b/.test(t)) return "detail";
  if (/\b(benefit|manfaat|value|keunggulan|kelebihan|keinginan|alasan)\b/.test(t)) return "benefit";
  if (/\b(solusi|solution|perkenalan|kenalin|produk)\b/.test(t)) return "solusi";
  if (/\b(transisi|transition|bridge|jembatan)\b/.test(t)) return "transisi";
  return "lainnya";
}

export interface StructuredSegmentSpec {
  /** Nama segmen asli tahap 4, dipertahankan apa adanya di samping pilar kanonis. */
  original_segment_name: string | null;
  segment_subtype: BlueprintSegmentSubtype;
  pillar: BlueprintSegmentPillar;
  required_shot_type: BlueprintShotType;
  required_unboxing_stage: BlueprintUnboxingStage;
  /** Gelombang 10: identitas reveal dipertahankan (bukan diratakan solusi). */
  is_reveal_curiosity?: boolean;
  /** Target slot pertama reveal: full unboxing sequence + merek terbaca. */
  target_full_unboxing_sequence?: boolean;
  must_show_product: boolean;
  target_emotion: string;
  target_energy: BlueprintEnergyLevel;
  target_duration_sec: number | null;
  target_duration_ratio: number | null;
}

export interface DurationAlignmentReport {
  hasTarget: boolean;
  targetSec: number | null;
  actualVoSec: number | null;
  deltaSec: number | null;
  deltaRatio: number | null;
  status: "aligned" | "slightly_off" | "mismatch" | "unknown";
  recommendedTempoFactor: number | null;
  message: string | null;
}

export interface PreflightPillarItem {
  pillar: BlueprintSegmentPillar;
  label: string;
  requirement: string;
  status: "ready" | "warning" | "missing";
  matchedCount: number;
  sampleFiles: string[];
  suggestion: string | null;
}

export interface PanduanVisualPreflightReport {
  ready: boolean;
  score: number;
  items: PreflightPillarItem[];
  missingWarnings: string[];
  totalUsableClips: number;
}

export interface AudioVibeRecommendation {
  bgmMood: "enerjik" | "santai" | "estetik";
  sfxIntensity: "soft" | "normal" | "punchy";
  reason: string;
}

export interface BlueprintSyncAudit {
  has_blueprint: boolean;
  srt_method: BlueprintSrtMethod;
  audio_confidence_high: boolean;
  duration_alignment: DurationAlignmentReport;
  overlay_truncation_warnings: string[];
  segment_count: number;
  mapped_slot_count: number;
  vibe_recommendation?: AudioVibeRecommendation;
  warnings: string[];
}

/**
 * Parses common Stage 4 time_range formats like "0-3s", "00:03 - 00:08", "3–7 detik", "0.0-2.5".
 */
export function parseBlueprintTimeRangeSec(
  raw?: string | null
): { startSec: number; endSec: number; durationSec: number } | null {
  const txt = String(raw || "").trim().toLowerCase();
  if (!txt) return null;

  const parseToken = (tok: string): number | null => {
    const clean = tok.replace(/(detik|dtk|sec|s)$/i, "").trim();
    const mmss = clean.match(/^(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
    if (mmss) {
      return Number(mmss[1]) * 60 + Number(mmss[2]);
    }
    const num = Number(clean.replace(",", "."));
    return Number.isFinite(num) && num >= 0 ? num : null;
  };

  const parts = txt.split(/\s*(?:-|–|—|to|s\/d|sd|sampai)\s*/i).filter(Boolean);
  if (parts.length < 2) return null;
  const startSec = parseToken(parts[0]);
  const endSec = parseToken(parts[1]);
  if (startSec == null || endSec == null || endSec <= startSec) return null;

  return {
    startSec: Number(startSec.toFixed(2)),
    endSec: Number(endSec.toFixed(2)),
    durationSec: Number((endSec - startSec).toFixed(2)),
  };
}

/**
 * Derives a deterministic, structured Stage 4 → Stage 5 specification from a script segment.
 */
export function inferStructuredSegmentSpec(params: {
  segmentName?: string | null;
  visualDirection?: string | null;
  spokenDialogue?: string | null;
  overlayText?: string | null;
  audioNote?: string | null;
  timeRange?: string | null;
  index: number;
  total: number;
  totalTargetDurationSec?: number | null;
}): StructuredSegmentSpec {
  const idx = Math.max(0, params.index);
  const total = Math.max(1, params.total);
  const ratio = total > 1 ? idx / (total - 1) : 0;

  const nameLow = String(params.segmentName || "").toLowerCase();
  const visLow = String(params.visualDirection || "").toLowerCase();
  const textLow = String(params.spokenDialogue || "").toLowerCase();
  const noteLow = String(params.audioNote || "").toLowerCase();
  const combined = `${nameLow} ${visLow} ${textLow}`;
  // Gelombang 12: dialog reveal bermerek / panduan pengenalan kuat
  // memaksa pilar solusi_produk walau nama segmen detail/demo dan
  // walau posisinya bukan segmen kedua; nama hook/after/before/cta/
  // penutup eksplisit dan ajakan checkout di segmen akhir terjaga.
  const revealKuat =
    dialogRevealKuat(params.spokenDialogue) ||
    panduanPengenalanKuat(params.visualDirection);
  const namaTerjaga =
    /\b(hook|pembuka|teaser|stop\s*scroll|after|before|cta|call\s*to\s*action|closing|penutup)\b/.test(
      nameLow
    );
  const ajakanAkhir =
    idx === total - 1 &&
    /\b(keranjang|checkout|klik\s+tautan|beli\s+sekarang)\b/.test(textLow);

  let pillar: BlueprintSegmentPillar = "penjelasan_produk";
  if (revealKuat && !namaTerjaga && !ajakanAkhir) {
    pillar = "solusi_produk";
  } else if (
    idx === 0 ||
    /\b(hook|pembuka|teaser|stop\s*scroll|panduan\s*1)\b/.test(nameLow)
  ) {
    pillar = "hook";
  } else if (
    idx === total - 1 ||
    /\b(cta|call\s*to\s*action|closing|penutup|ajakan|panduan\s*4)\b/.test(nameLow) ||
    (/\b(keranjang|checkout|klik\s+tautan|beli\s+sekarang|pilihan\s+warna|pilihan\s+ukuran|tersedia\s+ukuran|tersedia\s+warna)\b/.test(
      textLow
    ) &&
      ratio >= 0.55)
  ) {
    pillar = "penutup";
  } else if (
    // Gelombang 10: AFTER/BEFORE + PRODUCT REVEAL dengan panduan hasil
    // dipakai tidak dipaksa jadi solusi/unboxing.
    !(/\b(after|before)\b/.test(nameLow) &&
      /\b(hasil dipakai|hasil pemakaian|dipakai model|model memakai|sedang dipakai|full look|hasil akhir)\b/.test(
        `${visLow} ${textLow}`
      )) &&
    (/\b(solusi|solution|produk\s+sebagai\s+solusi|perkenalan|reveal|curiosity|unboxing|kemasan|panduan\s*2)\b/.test(
      nameLow
    ) ||
    /\b(terbungkus|tersegel|mau\s+dibuka|buka\s+kemasan|unboxing|label|hangtag|kemasan\s+plastik|produk\s+sebagai\s+solusi|identitas\s+merek|merek\s+jelas|kotak|box)\b/.test(
      `${visLow} ${textLow}`
    ))
  ) {
    pillar = "solusi_produk";
  } else {
    pillar = "penjelasan_produk";
  }

  let required_shot_type: BlueprintShotType = "medium";
  if (revealKuat && pillar === "solusi_produk") {
    // Kemasan utuh bermerek dipegang: medium agar merek besar +
    // hangtag + produk terbaca, bukan close-up detail bahan.
    required_shot_type = "medium";
  } else if (
    pillar === "penjelasan_produk" ||
    /\b(close[\s-]?up|macro|makro|jarak\s+dekat|detail|tekstur|jahitan|pori|label|bahan|serat|kancing|resleting)\b/.test(
      `${visLow} ${nameLow}`
    )
  ) {
    required_shot_type = "close-up";
  } else if (
    pillar === "hook" &&
    /\b(gerak|aksi|dinamis|tarik|buka|tuang|semprot|jalan|lompat|cepat|snap|pop)\b/.test(
      `${visLow} ${textLow}`
    )
  ) {
    required_shot_type = "action";
  } else if (
    /\b(wide|luas|seluruh\s+badan|full\s+body|ruangan|display|banyak\s+warna|deretan|koleksi|semua\s+varian)\b/.test(
      `${visLow} ${textLow}`
    )
  ) {
    required_shot_type = "wide";
  } else if (pillar === "solusi_produk") {
    required_shot_type = "medium";
  }

  const subtypeSegmen = deriveSegmentSubtype({
    segmentName: params.segmentName,
    visualDirection: params.visualDirection,
    spokenDialogue: params.spokenDialogue,
  });
  const isRevealCuriosity = subtypeSegmen === "reveal_curiosity";
  let required_unboxing_stage: BlueprintUnboxingStage = "none";
  if (pillar === "solusi_produk") {
    if (/\b(rangkaian lengkap|full unboxing|kemasan utuh dibuka sampai|dibuka sampai merek|sampai merek terbaca)\b/.test(combined)) {
      required_unboxing_stage = "full_unboxing_sequence";
    } else if (/\b(tersegel|masih\s+terbungkus|terbungkus rapi|kemasan utuh|segel|sealed|belum\s+dibuka)\b/.test(combined)) {
      required_unboxing_stage = "sealed_package";
    } else if (/\b(buka\s+kemasan|membuka|robek|sobek|mau\s+dibuka|unboxing|unbox)\b/.test(combined)) {
      required_unboxing_stage = "opening_process";
    } else if (isRevealCuriosity) {
      required_unboxing_stage = "full_unboxing_sequence";
    } else {
      required_unboxing_stage = "product_reveal";
    }
  }

  const isPureProblemHook =
    pillar === "hook" &&
    /\b(masalah|problem|pain|kesal|capek|ribet|gagal|rusak|pusing|susah)\b/.test(combined) &&
    !/\b(produk|kemasan|unbox|pakai\s+ini|solusi|merek|brand)\b/.test(visLow);
  const must_show_product = !isPureProblemHook;

  let target_emotion = "informatif";
  if (pillar === "hook") target_emotion = "penasaran";
  else if (pillar === "solusi_produk") target_emotion = "antusias";
  else if (pillar === "penutup") target_emotion = "hangat";
  if (/\b(tegang|kaget|shock|stop|jangan|bahaya|awas|panik)\b/.test(`${noteLow} ${textLow}`)) {
    target_emotion = "tegang";
  } else if (/\b(tenang|jujur|hangat|santai|kalem|nyaman|elegan|estetik|soft)\b/.test(`${noteLow} ${textLow}`)) {
    target_emotion = "hangat";
  } else if (/\b(seru|cepat|semangat|antusias|promo|heboh|energi)\b/.test(`${noteLow} ${textLow}`)) {
    target_emotion = "antusias";
  }

  let target_energy: BlueprintEnergyLevel = "medium";
  if (
    pillar === "hook" ||
    /\b(cepat|enerjik|punchy|hentak|tinggi|tegas|promo|flash|heboh|dinamis)\b/.test(
      `${noteLow} ${visLow}`
    )
  ) {
    target_energy = "high";
  } else if (
    /\b(pelan|lambat|tenang|santai|kalem|soft|lembut|intimate|estetik|reflektif)\b/.test(
      `${noteLow} ${visLow}`
    )
  ) {
    target_energy = "low";
  }

  const parsedRange = parseBlueprintTimeRangeSec(params.timeRange);
  const target_duration_sec = parsedRange ? parsedRange.durationSec : null;
  const target_duration_ratio =
    target_duration_sec != null &&
    typeof params.totalTargetDurationSec === "number" &&
    params.totalTargetDurationSec > 0
      ? Number(Math.min(1, target_duration_sec / params.totalTargetDurationSec).toFixed(3))
      : null;

  return {
    original_segment_name: String(params.segmentName || "").trim() || null,
    segment_subtype: subtypeSegmen,
    is_reveal_curiosity: isRevealCuriosity,
    target_full_unboxing_sequence: isRevealCuriosity,
    pillar,
    required_shot_type,
    required_unboxing_stage,
    must_show_product,
    target_emotion,
    target_energy,
    target_duration_sec,
    target_duration_ratio,
  };
}

/**
 * Recommends BGM mood and SFX intensity directly from Stage 4 notes, hook type, persona, and style.
 */
export function extractAudioVibeFromNotes(params: {
  audioNotes?: Array<string | undefined | null>;
  hookType?: string | null;
  persona?: string | null;
  angle?: string | null;
  gayaEdit?: string | null;
  ritmeEditing?: string | null;
}): AudioVibeRecommendation {
  const joined = [
    ...(params.audioNotes || []).filter(Boolean),
    params.hookType,
    params.persona,
    params.angle,
    params.gayaEdit,
    params.ritmeEditing,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const isEstetik =
    /\b(estetik|elegan|mewah|luxury|minimalis|premium|kalem|soft|skincare|beauty|reflektif|sinematik)\b/.test(
      joined
    );
  const isEnergik =
    /\b(promo|flash|urgensi|cepat|enerjik|hentak|punchy|heboh|diskon|scarcity|high[\s-]?energy|antusias|standar.*cepat)\b/.test(
      joined
    ) || params.ritmeEditing === "cepat";
  const isSantai =
    /\b(santai|jujur|review\s+jujur|ngobrol|ugc|natural|storytelling|cerita|hangat|pelan|lambat|curhat)\b/.test(
      joined
    ) || params.ritmeEditing === "santai";

  if (isEstetik && !isEnergik) {
    return {
      bgmMood: "estetik",
      sfxIntensity: "soft",
      reason: "Catatan gaya/audio mengarah ke nuansa estetik & elegan (BGM estetik, SFX halus).",
    };
  }
  if (isEnergik && !isSantai) {
    return {
      bgmMood: "enerjik",
      sfxIntensity: "punchy",
      reason: "Catatan hook/ritme mengarah ke promo/energi tinggi (BGM enerjik, SFX tegas).",
    };
  }
  if (isSantai) {
    return {
      bgmMood: "santai",
      sfxIntensity: "soft",
      reason: "Catatan narasi mengarah ke gaya santai/UGC natural (BGM santai, SFX ringan).",
    };
  }
  return {
    bgmMood: "santai",
    sfxIntensity: "normal",
    reason: "Menggunakan profil audio seimbang (BGM santai, SFX standar).",
  };
}

/**
 * Compares Stage 4 planned duration target against actual recorded/generated Voice Over duration.
 */
export function evaluateDurationAlignment(
  targetSec?: number | null,
  actualVoSec?: number | null
): DurationAlignmentReport {
  const target = Number(targetSec || 0);
  const actual = Number(actualVoSec || 0);
  if (!(target > 0) || !(actual > 0)) {
    return {
      hasTarget: target > 0,
      targetSec: target > 0 ? Number(target.toFixed(1)) : null,
      actualVoSec: actual > 0 ? Number(actual.toFixed(1)) : null,
      deltaSec: null,
      deltaRatio: null,
      status: "unknown",
      recommendedTempoFactor: null,
      message: null,
    };
  }

  const deltaSec = Number((actual - target).toFixed(2));
  const deltaRatio = Number((deltaSec / target).toFixed(3));
  const absRatio = Math.abs(deltaRatio);

  if (absRatio <= 0.12) {
    return {
      hasTarget: true,
      targetSec: Number(target.toFixed(1)),
      actualVoSec: Number(actual.toFixed(1)),
      deltaSec,
      deltaRatio,
      status: "aligned",
      recommendedTempoFactor: null,
      message: `Durasi VO (${actual.toFixed(1)} dtk) selaras dengan target skrip (${target.toFixed(1)} dtk).`,
    };
  }

  if (absRatio <= 0.22) {
    const tempo = Number(Math.max(0.92, Math.min(1.12, actual / target)).toFixed(2));
    return {
      hasTarget: true,
      targetSec: Number(target.toFixed(1)),
      actualVoSec: Number(actual.toFixed(1)),
      deltaSec,
      deltaRatio,
      status: "slightly_off",
      recommendedTempoFactor: tempo !== 1 ? tempo : null,
      message: `Durasi VO (${actual.toFixed(1)} dtk) sedikit ${deltaSec > 0 ? "lebih panjang" : "lebih pendek"} dari target ${target.toFixed(1)} dtk.`,
    };
  }

  const tempo =
    deltaSec > 0
      ? Number(Math.min(1.14, actual / target).toFixed(2))
      : Number(Math.max(0.9, actual / target).toFixed(2));
  return {
    hasTarget: true,
    targetSec: Number(target.toFixed(1)),
    actualVoSec: Number(actual.toFixed(1)),
    deltaSec,
    deltaRatio,
    status: "mismatch",
    recommendedTempoFactor: tempo !== 1 ? tempo : null,
    message:
      deltaSec > 0
        ? `Durasi VO (${actual.toFixed(1)} dtk) lebih panjang ${deltaSec.toFixed(1)} dtk dari target konsep (${target.toFixed(1)} dtk). Pertimbangkan tempo ${tempo}x atau ringkas naskah.`
        : `Durasi VO (${actual.toFixed(1)} dtk) lebih pendek ${Math.abs(deltaSec).toFixed(1)} dtk dari target konsep (${target.toFixed(1)} dtk). Pertimbangkan tambah detail manfaat produk.`,
  };
}

export interface PreflightMediaClip {
  file: string;
  role?: string | null;
  usable?: boolean | null;
  has_product_visible?: boolean | null;
  shot_type?: string | null;
  visual_summary?: string | null;
  is_scroll_stopper?: boolean | null;
  is_packaging_hero?: boolean | null;
  is_unboxing_reveal?: boolean | null;
  is_packing_hero?: boolean | null;
  is_product_in_use?: boolean | null;
  has_color_variants?: boolean | null;
  brand_visibility_score?: number | null;
  macro_detail_quality?: number | null;
  unboxing_stage?: string | null;
  affiliate_pillar?: string | null;
  motion_score?: number | null;
}

/**
 * Checks whether uploaded Bank Bahan clips satisfy the 4-part Panduan Visual
 * BEFORE spending time rendering.
 */
export function evaluatePanduanVisualPreflight(params: {
  clips: PreflightMediaClip[];
  blueprintSegments?: Array<{
    segment_name?: string;
    visual_direction?: string;
    pillar?: BlueprintSegmentPillar;
    required_unboxing_stage?: BlueprintUnboxingStage;
  }> | null;
}): PanduanVisualPreflightReport {
  const usable = (params.clips || []).filter(
    (c) => c && c.usable !== false && c.has_product_visible !== false
  );

  const matchLabel = (c: PreflightMediaClip) =>
    `${c.file || ""} ${c.visual_summary || ""} ${c.role || ""}`.toLowerCase();

  const hookMatches = usable.filter(
    (c) =>
      c.is_scroll_stopper ||
      c.affiliate_pillar === "hook" ||
      (c.motion_score ?? 0) >= 0.45 ||
      /\b(hook|opener|aksi|gerak|stop|dynamic|hero)\b/.test(matchLabel(c))
  );

  const solutionMatches = usable.filter(
    (c) =>
      c.is_packaging_hero ||
      c.is_unboxing_reveal ||
      (c.brand_visibility_score ?? 0) >= 0.5 ||
      c.unboxing_stage === "sealed_package" ||
      c.unboxing_stage === "opening_process" ||
      c.unboxing_stage === "product_reveal" ||
      c.unboxing_stage === "full_unboxing_sequence" ||
      c.affiliate_pillar === "solusi_produk" ||
      /\b(unbox|buka|kemasan|box|paket|segel|label|brand|merek|packaging)\b/.test(matchLabel(c))
  );

  const detailMatches = usable.filter(
    (c) =>
      c.role === "detail" ||
      c.shot_type === "close-up" ||
      (c.macro_detail_quality ?? 0) >= 0.48 ||
      c.affiliate_pillar === "penjelasan_produk" ||
      /\b(detail|close|macro|tekstur|bahan|jahitan|fitur|label|kain|motif|komponen)\b/.test(
        matchLabel(c)
      )
  );

  const ctaMatches = usable.filter(
    (c) =>
      c.is_product_in_use ||
      c.has_color_variants ||
      c.is_packing_hero ||
      c.affiliate_pillar === "penutup" ||
      c.role === "demo" ||
      /\b(pakai|worn|use|variant|varian|warna|ukuran|size|packing|cta|closing|hasil|terbaik)\b/.test(
        matchLabel(c)
      )
  );

  const buildItem = (
    pillar: BlueprintSegmentPillar,
    label: string,
    requirement: string,
    matches: PreflightMediaClip[],
    missingSuggestion: string
  ): PreflightPillarItem => {
    const count = matches.length;
    const status: PreflightPillarItem["status"] =
      count > 0 ? "ready" : usable.length > 0 ? "warning" : "missing";
    return {
      pillar,
      label,
      requirement,
      status,
      matchedCount: count,
      sampleFiles: matches.slice(0, 2).map((m) => m.file),
      suggestion: count > 0 ? null : missingSuggestion,
    };
  };

  const items: PreflightPillarItem[] = [
    buildItem(
      "hook",
      "1. Hook",
      "Visual dinamis/menarik perhatian (scroll-stopper)",
      hookMatches,
      "Tambahkan klip pembuka beraksi/gerak jelas agar audiens berhenti scroll."
    ),
    buildItem(
      "solusi_produk",
      "2. Produk sebagai Solusi",
      "Kemasan terbungkus, momen dibuka/unboxing, & label merek",
      solutionMatches,
      "Tambahkan klip produk masih terbungkus/proses unboxing dengan merek terbaca jelas."
    ),
    buildItem(
      "penjelasan_produk",
      "3. Detail Fitur & Manfaat",
      "Close-up jarak dekat bagian detail, tekstur, atau fitur produk",
      detailMatches,
      "Tambahkan klip close-up tajam yang menyorot tekstur, jahitan, atau bagian utama produk."
    ),
    buildItem(
      "penutup",
      "4. CTA / Penutup",
      "Produk kondisi terbaik saat dipakai atau pilihan warna/ukuran",
      ctaMatches,
      "Tambahkan klip produk dipakai nyaman atau deretan pilihan warna/ukuran."
    ),
  ];

  const readyCount = items.filter((i) => i.status === "ready").length;
  const score = Math.round((readyCount / items.length) * 100);
  const missingWarnings = items
    .filter((i) => i.suggestion)
    .map((i) => `${i.label}: ${i.suggestion}`);

  return {
    ready: readyCount === items.length,
    score,
    items,
    missingWarnings,
    totalUsableClips: usable.length,
  };
}

/**
 * Checks if a Stage 4 overlay string gets truncated by ClipCut word-limit rules.
 */
export function detectOverlayTruncation(
  original?: string | null,
  maxWords = 7
): { truncated: boolean; originalWords: number; maxWords: number; warning: string | null } {
  const clean = String(original || "").trim().replace(/\s+/g, " ");
  if (!clean) {
    return { truncated: false, originalWords: 0, maxWords, warning: null };
  }
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) {
    return { truncated: false, originalWords: words.length, maxWords, warning: null };
  }
  return {
    truncated: true,
    originalWords: words.length,
    maxWords,
    warning: `Teks overlay "${clean.slice(0, 42)}${clean.length > 42 ? "…" : ""}" (${words.length} kata) dipersingkat agar muat ${maxWords} kata di layar.`,
  };
}
