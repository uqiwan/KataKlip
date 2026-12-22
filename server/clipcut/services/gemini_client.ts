import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import {
  CLIPCUT_DIRECTOR_MODEL,
  CLIPCUT_EMBEDDING_MODEL,
  CLIPCUT_TRANSCRIBE_MODEL,
  cleanSingleKey,
  parseApiKeys,
  safeHeaderValue,
} from "../../../src/utils/apiKeys.ts";
import {
  buildUnifiedContractPromptGuidance,
  evaluateVisualMomentUsability,
  normalizeActivityTemporalPhase,
  normalizeEmptyMomentType,
  normalizeUnboxingStage,
  type EmptyMomentType,
  type VisualRequirementContract,
} from "../../../shared/clipcutEditorialBrain.ts";
import {
  ensureSourceVideoProxy,
  generateTimestampedStoryboardSheet,
  jalankanPerintah,
  preprosesAudioUntukTranskrip,
  type FrameVisualMetric,
} from "../ffmpeg.ts";
import {
  computeFileContentSha256,
  inferCanonicalSceneClassFromLegacy,
  normalizeCanonicalSceneClass,
} from "../utils/content_cache.ts";
import {
  DAFTAR_ENTRI_KATA_KUNCI,
  DAFTAR_WARNA,
} from "../../../shared/clipcutKataKunci.ts";
import type {
  AssetBucket,
  DirectorCritiqueResult,
  EmotionMood,
  MotionDirection,
  NarrativeGenre,
  PeakVisualEvent,
  StoryBeatBrief,
  TransitionHint,
  VisualContrastRole,
} from "../types.ts";

/** Gelombang 8: 7 golongan keadaan produk eksplisit dari vision server. */
export const KEADAAN_PRODUK_VISION = [
  "terbungkus",
  "dikeluarkan",
  "baru_dibuka",
  "merek_ditunjukkan",
  "detail_bahan",
  "dipakai_model",
  "lainnya",
] as const;

export function normalizeKeadaanProdukVision(raw: unknown): string | undefined {
  const v = String(raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (KEADAAN_PRODUK_VISION as readonly string[]).includes(v) ? v : undefined;
}

function parseKeadaanMerekVision(row: any): {
  keadaan_produk?: string;
  keadaan_produk_keyakinan?: number;
  merek_terbaca?: string;
  warna_dominan_produk?: string;
  varian_label?: string;
} {
  const keadaan = normalizeKeadaanProdukVision(row?.keadaan_produk);
  const keyRaw = Number(row?.keadaan_produk_keyakinan);
  const merek = String(row?.merek_terbaca || "").trim().slice(0, 64);
  const warna = String(row?.warna_dominan_produk || "").trim().slice(0, 48);
  const varian = String(row?.varian_label || "").trim().slice(0, 64);
  return {
    ...(keadaan ? { keadaan_produk: keadaan } : {}),
    ...(keadaan && Number.isFinite(keyRaw)
      ? { keadaan_produk_keyakinan: Number(Math.max(0, Math.min(1, keyRaw)).toFixed(3)) }
      : {}),
    ...(merek ? { merek_terbaca: merek } : {}),
    ...(warna ? { warna_dominan_produk: warna } : {}),
    ...(varian ? { varian_label: varian } : {}),
  };
}

export interface BuktiPackagingHero {
  /** Flag eksplisit vision; false tidak pernah ditimpa sintesis skor. */
  flagEksplisit?: boolean | null;
  brandVisibilityScore?: number | null;
  contentCategory?: string | null;
  keadaanProduk?: string | null;
  unboxingStage?: string | null;
  isUnboxingReveal?: boolean | null;
  /** Teks bukti: label event, ringkasan, objek/bagian/tag terlihat. */
  teksBukti?: Array<string | null | undefined>;
}

const RE_BUKTI_KEMASAN =
  /\b(kemasan|plastik|box|kotak|dus|segel|bungkus|terbungkus|packaging|sealed|label kemasan|stiker merek)\b/i;

/**
 * Gelombang 11: tentukan is_packaging_hero tanpa sintesis dari skor
 * merek saja. Merek/nametag terbaca pada produk yang sudah dipakai
 * bukan kemasan hero. Flag eksplisit vision selalu menang (termasuk
 * false). Tanpa flag, hero hanya disintesis bila skor merek tinggi
 * DAN ada bukti kemasan/plastik/box/label kemasan (kategori kemasan,
 * keadaan terbungkus/dikeluarkan/baru_dibuka/merek_ditunjukkan,
 * tahap unboxing, atau teks bukti kemasan) dan keadaan bukan
 * dipakai_model/detail_bahan. Hasil undefined = tidak diketahui.
 */
export function tentukanPackagingHero(
  bukti: BuktiPackagingHero
): boolean | undefined {
  if (typeof bukti.flagEksplisit === "boolean") return bukti.flagEksplisit;
  const keadaan = normalizeKeadaanProdukVision(bukti.keadaanProduk);
  if (keadaan === "dipakai_model" || keadaan === "detail_bahan") {
    return undefined;
  }
  const skor = Number(bukti.brandVisibilityScore ?? 0);
  if (!Number.isFinite(skor) || skor < 0.72) return undefined;
  const stage = String(bukti.unboxingStage || "").trim().toLowerCase();
  const adaBuktiKemasan =
    String(bukti.contentCategory || "").trim().toLowerCase() === "kemasan" ||
    keadaan === "terbungkus" ||
    keadaan === "dikeluarkan" ||
    keadaan === "baru_dibuka" ||
    keadaan === "merek_ditunjukkan" ||
    stage === "sealed_package" ||
    stage === "opening_process" ||
    stage === "product_reveal" ||
    stage === "full_unboxing_sequence" ||
    bukti.isUnboxingReveal === true ||
    RE_BUKTI_KEMASAN.test(
      (bukti.teksBukti || []).filter(Boolean).join(" ")
    );
  return adaBuktiKemasan ? true : undefined;
}

/** Gelombang 13: versi cache vision (storyboard + peak events). */
export const VERSI_CACHE_VISION = "v11_label_bukti_kata_kunci";

/** Seluruh id label bukti sah dari kamus kata kunci Gelombang 13. */
export const DAFTAR_LABEL_BUKTI_VISUAL: string[] = Array.from(
  new Set([
    ...DAFTAR_ENTRI_KATA_KUNCI.flatMap((e) => [e.id, ...e.labelBukti, ...e.labelPendukung]),
    ...Object.keys(DAFTAR_WARNA).map((w) => `warna_${w}`),
  ])
).sort();
const SET_LABEL_BUKTI_VISUAL = new Set(DAFTAR_LABEL_BUKTI_VISUAL);

/**
 * Normalisasi label_bukti_visual vision: hanya id kamus kata kunci
 * (atau warna_<kanonis>) yang sah, unik, maks 8. Label karangan
 * vision dibuang, bukan dipercaya sebagai bukti.
 */
export function normalisasiLabelBuktiVisual(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const hasil: string[] = [];
  for (const item of raw) {
    const label = String(item || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (label && SET_LABEL_BUKTI_VISUAL.has(label) && !hasil.includes(label)) {
      hasil.push(label);
    }
    if (hasil.length >= 8) break;
  }
  return hasil;
}

const RE_BUKTI_KEMASAN_CACHE =
  /\b(kemasan|plastik|bungkus|hangtag|hang tag|terbungkus|tersegel|segel kemasan|box utuh|kotak utuh|kemasan utuh|mau dibuka|baru mau dibuka)\b/i;

/**
 * Gelombang 12: kelengkapan cache vision (peak/storyboard). Setiap
 * event/verdict wajib membawa keadaan_produk; event yang mengklaim
 * kemasan/unboxing/pengenalan wajib membawa merek terbaca atau OCR.
 * Label detail_bahan/dipakai_model yang buktinya sendiri menunjukkan
 * kemasan/merek pada bungkus (OCR merek + kemasan/plastik/hangtag,
 * packaging hero, atau tahap unboxing) adalah label salah yang
 * terkunci cache lama — ditolak agar dianalisis ulang, bukan dipakai.
 * Nametag merek pada produk yang benar-benar sudah dipakai (OCR saja,
 * tanpa bukti kemasan) tetap sah dipakai_model.
 * Cache tidak lengkap tidak dipakai (analisis ulang sekali pada run
 * itu) dan hasil analisis baru yang tetap tidak lengkap diterima
 * untuk run tersebut tetapi TIDAK di-cache, agar tidak ada loop dalam
 * satu run dan cache rusak tidak permanen mengunci label kosong.
 */
export function visionCacheLengkap(rows: unknown): boolean {
  if (!Array.isArray(rows) || !rows.length) return false;
  return rows.every((row: any) => {
    // Gelombang 13: cache tanpa label_bukti_visual (field baru)
    // ditolak agar dianalisis ulang dengan prompt v11.
    if (!Array.isArray(row?.label_bukti_visual)) return false;
    const keadaan = normalizeKeadaanProdukVision(row?.keadaan_produk);
    if (!keadaan) return false;
    const merek = String(row?.merek_terbaca || "").trim();
    const ocr = Array.isArray(row?.visible_text_ocr)
      ? row.visible_text_ocr.filter((t: unknown) => String(t || "").trim())
      : [];
    const stage = String(row?.unboxing_stage || "").trim().toLowerCase();
    const blobBukti = [
      row?.event_label,
      row?.visual_summary,
      ...(Array.isArray(row?.visible_objects) ? row.visible_objects : []),
      ...(Array.isArray(row?.visible_parts) ? row.visible_parts : []),
      ...(Array.isArray(row?.visible_actions) ? row.visible_actions : []),
      ...(Array.isArray(row?.visual_tags) ? row.visual_tags : []),
      ...(Array.isArray(row?.fit_roles) ? row.fit_roles : []),
    ]
      .filter(Boolean)
      .join(" ")
      .replace(/[_-]+/g, " ");
    const buktiKemasan =
      RE_BUKTI_KEMASAN_CACHE.test(blobBukti) ||
      row?.is_packaging_hero === true ||
      stage === "sealed_package" ||
      stage === "opening_process" ||
      stage === "full_unboxing_sequence";
    if (
      (keadaan === "detail_bahan" || keadaan === "dipakai_model") &&
      (merek || ocr.length) &&
      buktiKemasan
    ) {
      return false;
    }
    if (
      keadaan === "detail_bahan" &&
      (merek || ocr.length) &&
      Number(row?.brand_visibility_score ?? 0) >= 0.7
    ) {
      // Close-up yang fokusnya merek terbaca jelas bukan detail bahan.
      return false;
    }
    const klaimKemasan =
      row?.is_packaging_hero === true ||
      row?.is_unboxing_reveal === true ||
      String(row?.content_category || "").toLowerCase() === "kemasan" ||
      (row?.unboxing_stage && row.unboxing_stage !== "none") ||
      keadaan === "terbungkus" ||
      keadaan === "dikeluarkan" ||
      keadaan === "baru_dibuka" ||
      keadaan === "merek_ditunjukkan";
    if (!klaimKemasan) return true;
    return Boolean(merek || ocr.length);
  });
}

export const PROMPT_KEADAAN_PRODUK =
  `- keadaan_produk: TEPAT SATU dari 7 golongan keadaan produk yang BENAR-BENAR terlihat: terbungkus (masih di kemasan/segel/plastik, belum dibuka) | dikeluarkan (sedang/baru dikeluarkan dari kotak/kemasan, belum dipakai) | baru_dibuka (sedang/baru membuka kemasan/segel) | merek_ditunjukkan (merek/nametag/label ditunjuk/didekatkan sampai terbaca jelas, belum dipakai) | dipakai_model (sudah dipakai/dikenakan/digunakan model) | detail_bahan (close-up bagian/tekstur/jahitan/fitur) | lainnya. Produk yang sudah dipakai model WAJIB dipakai_model meskipun merek terbaca; close-up bagian WAJIB detail_bahan. Jangan menebak dari nama produk/brief.\n` +
  `- KEMASAN PER KATEGORI (wajib dikenali sebagai awal unboxing, bukan dipakai/detail): PAKAIAN — produk terlipat di dalam kemasan plastik transparan dengan label/merek pada plastiknya = terbungkus walau produk terlihat menembus plastik; tangan mulai membuka plastik = baru_dibuka; produk ditarik keluar dari plastik = dikeluarkan. ELEKTRONIK — box/kotak/dus bersegel atau bermerek yang belum dibuka = terbungkus; membuka segel/box = baru_dibuka; unit dikeluarkan dari box = dikeluarkan. KECANTIKAN/MAKANAN — botol/kotak/sachet bersegel utuh bermerek = terbungkus. Pada semua kategori, kemasan utuh bermerek yang ditunjukkan ke kamera adalah momen pengenalan produk (is_packaging_hero=true), sedangkan produk yang sudah dipakai/dikenakan model BUKAN kemasan hero walau merek/nametag terbaca jelas (is_packaging_hero=false).\n` +
  `- KEMASAN PLASTIK BENING PAKAIAN (momen reveal terpenting, wajib dikenali persis): pakaian/celana terlipat di dalam kemasan plastik bening/transparan, TEKS MEREK BESAR tercetak pada plastiknya (huruf besar memenuhi bungkus, terbaca jelas), ada hangtag/tag kertas tergantung, dan tangan memegang kemasan utuh yang BARU MAU DIBUKA (belum dirobek/dibuka) = keadaan_produk "terbungkus", is_packaging_hero=true, is_product_in_use=false, content_category "kemasan", scene_class PRODUK_SOLUSI, merek_terbaca = teks merek besar pada plastik itu, visible_text_ocr memuat teks tersebut. Ini BUKAN detail_bahan dan BUKAN dipakai_model walaupun bidikannya close-up, berada di footage detail, dan produk terlihat menembus plastik bening. Tangan mulai merobek/membuka segel plastik = baru_dibuka; produk ditarik keluar dari plastik = dikeluarkan; hangtag saja pada produk yang sudah keluar/dipakai BUKAN terbungkus (nilai sesuai keadaan sebenarnya).\n` +
  `- keadaan_produk_keyakinan: angka 0.0-1.0 keyakinan golongan keadaan_produk.\n` +
  `- merek_terbaca: teks merek PERSIS seperti terbaca di kemasan/label/nametag, atau "" jika tidak terbaca jelas (jangan mengisi dari brief/nama produk).\n` +
  `- warna_dominan_produk: warna dominan produk yang benar-benar terlihat (mis. "abu-abu", "navy"), atau "" jika tidak terlihat/beberapa warna setara; jangan menebak dari brief.\n` +
  `- varian_label: label varian bebas yang terbaca/terlihat jelas (mis. "abu muda", "ukuran L"), atau "" jika tidak diketahui.\n` +
  `- label_bukti_visual: daftar 0-8 id label bukti dari kamus berikut yang BENAR-BENAR terlihat jelas pada adegan ini (kosongkan [] bila tidak ada yang yakin; jangan menebak dari brief/nama produk): ${DAFTAR_LABEL_BUKTI_VISUAL.join(", ")}. Aturan ketat: detail_bahan hanya close-up kain/bahan/tekstur diraba/dilihat dekat; detail_jahitan hanya jahitan/stitching terlihat jelas (bukan kain generik); model_kaki_jenjang hanya model memakai celana dengan kaki penuh terlihat; kemasan_utuh_bermerek hanya kemasan masih utuh dengan teks merek terbaca; warna_<warna> hanya warna dominan produk yang terlihat. Satu adegan boleh membawa beberapa label bila semuanya benar-benar terlihat.\n`;

const clipcutGeminiKeyStorage = new AsyncLocalStorage<string[]>();
const MAX_CACHED_CLIP_AI_CLIENTS = 32;
const clipcutAiClients = new Map<string, GoogleGenAI>();

export function runWithClipcutGeminiKey<T>(apiKey: string | undefined, fn: () => T): T {
  const keys = parseApiKeys(apiKey)
    .map((k) => safeHeaderValue(cleanSingleKey(k)))
    .filter(Boolean);
  if (!keys.length) {
    return fn();
  }
  return clipcutGeminiKeyStorage.run(keys, fn);
}

export function resolveEffectiveClipcutApiKeys(): string[] {
  const reqKeys = clipcutGeminiKeyStorage.getStore() || [];
  const envKeys = parseApiKeys(process.env.GEMINI_API_KEY)
    .map((k) => safeHeaderValue(cleanSingleKey(k)))
    .filter(Boolean);
  const merged = [...reqKeys, ...envKeys].filter(Boolean);
  if (merged.length > 0) {
    return Array.from(new Set(merged));
  }
  const rawEnv = (process.env.GEMINI_API_KEY || "").trim();
  return rawEnv ? [rawEnv] : [];
}

function resolveEffectiveClipcutApiKey(): string {
  return resolveEffectiveClipcutApiKeys()[0] || "";
}

export function isGeminiConfigured(): boolean {
  return resolveEffectiveClipcutApiKeys().length > 0;
}

let geminiRateLimitCooldownUntilMs = 0;

export function isGeminiRateLimitCoolingDown(): boolean {
  return Date.now() < geminiRateLimitCooldownUntilMs;
}

export function noteGeminiPossibleRateLimitError(err: unknown): boolean {
  const anyErr = err as any;
  const status = Number(anyErr?.status || anyErr?.code || 0);
  const msg = String(anyErr?.message || err || "").toLowerCase();
  const isLimited =
    status === 429 ||
    msg.includes("429") ||
    msg.includes("rate exceeded") ||
    msg.includes("resource_exhausted") ||
    msg.includes("too many requests") ||
    msg.includes("quota exceeded");
  if (isLimited) {
    geminiRateLimitCooldownUntilMs = Math.max(geminiRateLimitCooldownUntilMs, Date.now() + 20_000);
  }
  return isLimited;
}

export function getGeminiClient(explicitKey?: string): GoogleGenAI {
  const apiKey = (explicitKey || resolveEffectiveClipcutApiKey()).trim();
  if (!apiKey) {
    throw new Error("API Key Gemini belum tersedia. Atur GEMINI_API_KEY di server atau masukkan API Key di menu Profil.");
  }
  const existing = clipcutAiClients.get(apiKey);
  if (existing) {
    return existing;
  }
  const client = apiKey.startsWith("ya29.")
    ? new GoogleGenAI({
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
            Authorization: `Bearer ${apiKey}`,
          },
        },
      })
    : new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });
  if (clipcutAiClients.size >= MAX_CACHED_CLIP_AI_CLIENTS) {
    const oldestKey = clipcutAiClients.keys().next().value;
    if (oldestKey) clipcutAiClients.delete(oldestKey);
  }
  clipcutAiClients.set(apiKey, client);
  return client;
}

async function withPromiseTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timeout (${Math.round(timeoutMs / 1000)}s) saat ${label}.`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface VideoVisionCandidate {
  item_id: string;
  original_name: string;
  relative_path: string;
  contactSheetPath: string;
}

export type VisionHumanPresence =
  | "none"
  | "hands_or_fingers_only"
  | "half_body"
  | "full_body";

export type VisionCameraFraming =
  | "macro_closeup"
  | "medium_shot"
  | "wide_full_shot";

export type VisionProductAction =
  | "static_showcase"
  | "hand_touch_detail"
  | "active_movement_or_wearing"
  | "unrelated_broll";

export interface VideoVisionAttributes {
  human_presence: VisionHumanPresence;
  camera_framing: VisionCameraFraming;
  product_action: VisionProductAction;
}

export interface VideoVisionVerdict {
  item_id: string;
  bucket: Extract<AssetBucket, "detail" | "demo" | "umum">;
  confidence: number;
  reason: string;
  attributes?: VideoVisionAttributes;
}

function normalizeHumanPresence(raw: unknown): VisionHumanPresence {
  const s = String(raw || "").toLowerCase().trim();
  if (s === "full_body" || s === "fullbody" || s.includes("full")) return "full_body";
  if (s === "half_body" || s === "halfbody" || s.includes("half") || s.includes("setengah")) {
    return "half_body";
  }
  if (s === "hands_or_fingers_only" || s.includes("hand") || s.includes("tangan") || s.includes("jari")) {
    return "hands_or_fingers_only";
  }
  return "none";
}

function normalizeCameraFraming(raw: unknown): VisionCameraFraming {
  const s = String(raw || "").toLowerCase().trim();
  if (s === "wide_full_shot" || s.includes("wide") || s.includes("full")) return "wide_full_shot";
  if (s === "medium_shot" || s.includes("medium")) return "medium_shot";
  return "macro_closeup";
}

function normalizeProductAction(raw: unknown): VisionProductAction {
  const s = String(raw || "").toLowerCase().trim();
  if (s === "unrelated_broll" || s.includes("unrelated") || s.includes("broll")) return "unrelated_broll";
  if (
    s === "active_movement_or_wearing" ||
    s.includes("active") ||
    s.includes("wear") ||
    s.includes("movement") ||
    s.includes("demo")
  ) {
    return "active_movement_or_wearing";
  }
  if (s === "hand_touch_detail" || s.includes("hand_touch") || s.includes("touch")) {
    return "hand_touch_detail";
  }
  return "static_showcase";
}

/**
 * Deterministic rule engine over objective Vision AI visual attributes:
 * - Any half_body or full_body person interacting/moving/holding product = DEMO PEMAKAIAN
 *   (even if pants/shirt are held/shaken in front of body and not worn on legs yet).
 * - Hands/fingers only at close-up range showcasing fabric/texture/stitch/label = DETAIL PRODUK.
 */
export function deriveBucketFromVisionAttributes(params: {
  rawBucket: string;
  rawConfidence: number;
  rawReason: string;
  human_presence?: unknown;
  camera_framing?: unknown;
  product_action?: unknown;
}): {
  bucket: Extract<AssetBucket, "detail" | "demo" | "umum">;
  confidence: number;
  reason: string;
  attributes: VideoVisionAttributes;
} {
  const bRaw = String(params.rawBucket || "").toLowerCase().trim();
  const rawBucket: Extract<AssetBucket, "detail" | "demo" | "umum"> =
    bRaw === "detail" || bRaw === "demo" || bRaw === "umum" ? bRaw : "umum";
  const human_presence = normalizeHumanPresence(params.human_presence);
  const camera_framing = normalizeCameraFraming(params.camera_framing);
  const product_action = normalizeProductAction(params.product_action);
  const attributes: VideoVisionAttributes = {
    human_presence,
    camera_framing,
    product_action,
  };

  let conf = Number.isFinite(params.rawConfidence) ? Math.round(params.rawConfidence) : 78;
  conf = Math.max(55, Math.min(98, conf));
  let reason = String(params.rawReason || "Klasifikasi visual AI").trim().slice(0, 96);

  if (human_presence === "full_body" || human_presence === "half_body") {
    if (product_action === "unrelated_broll" && rawBucket === "umum") {
      return { bucket: "umum", confidence: conf, reason, attributes };
    }
    const bodyLabel = human_presence === "full_body" ? "full badan" : "setengah badan";
    if (rawBucket !== "demo") {
      conf = Math.max(86, conf);
      reason = `Terlihat aktivitas ${bodyLabel} memperagakan produk`;
    } else if (!reason.toLowerCase().includes("badan") && !reason.toLowerCase().includes("orang")) {
      reason = `${reason} (${bodyLabel})`.slice(0, 96);
    }
    return { bucket: "demo", confidence: conf, reason, attributes };
  }

  if (product_action === "active_movement_or_wearing") {
    if (rawBucket === "detail" && camera_framing !== "macro_closeup") {
      conf = Math.max(82, conf);
      reason = `Terlihat gerakan peragaan produk secara aktif`;
    }
    return { bucket: "demo", confidence: conf, reason, attributes };
  }

  if (
    (human_presence === "none" || human_presence === "hands_or_fingers_only") &&
    (camera_framing === "macro_closeup" || product_action === "hand_touch_detail")
  ) {
    if (product_action === "unrelated_broll" && rawBucket === "umum") {
      return { bucket: "umum", confidence: conf, reason, attributes };
    }
    if (rawBucket !== "detail") {
      conf = Math.max(82, conf);
      reason =
        human_presence === "hands_or_fingers_only"
          ? "Close-up tangan menyorot detail produk"
          : "Close-up detail fisik produk jarak dekat";
    }
    return { bucket: "detail", confidence: conf, reason, attributes };
  }

  if (product_action === "static_showcase" && human_presence === "none") {
    return {
      bucket: rawBucket === "umum" ? "umum" : "detail",
      confidence: conf,
      reason,
      attributes,
    };
  }

  return { bucket: rawBucket, confidence: conf, reason, attributes };
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || "Gagal menghubungi Gemini API");
  if (raw.includes("PERMISSION_DENIED") || raw.includes("403") || raw.includes("API_KEY_INVALID")) {
    return "API key Gemini belum valid atau tidak memiliki izin. Periksa Settings > Secrets.";
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return "Kuota Gemini API sedang penuh (429). Sebagian klasifikasi menggunakan analisis lokal FFmpeg.";
  }
  return `Analisis Vision AI dilewati sementara: ${raw.slice(0, 160)}`;
}

export async function classifyVideoContactSheetsWithGemini(params: {
  items: VideoVisionCandidate[];
  productTitle: string;
  productName: string;
  preset: string;
}): Promise<{ verdicts: Map<string, VideoVisionVerdict>; warning: string | null }> {
  const verdicts = new Map<string, VideoVisionVerdict>();
  if (!params.items.length) return { verdicts, warning: null };
  if (!isGeminiConfigured()) {
    return { verdicts, warning: null };
  }

  const ai = getGeminiClient();
  const chunkSize = 5;
  let lastWarning: string | null = null;

  for (let i = 0; i < params.items.length; i += chunkSize) {
    const chunk = params.items.slice(i, i + chunkSize).filter((it) => fs.existsSync(it.contactSheetPath));
    if (!chunk.length) continue;

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      {
        text:
          `Konteks produk affiliate: "${params.productName || params.productTitle}" (kategori: ${params.preset || "umum"}).\n` +
          `Setiap item memiliki 1 gambar contact sheet berurutan kiri-ke-kanan (3–4 frame dari awal sampai akhir klip).\n\n` +
          `LANGKAH 1 — Amati fakta visual objektif terlebih dulu:\n` +
          `1. human_presence:\n` +
          `   - "none": tidak ada orang sama sekali (hanya produk/latar).\n` +
          `   - "hands_or_fingers_only": HANYA jari atau telapak tangan jarak dekat (tanpa terlihat torso/badan/bahu/kepala/kaki).\n` +
          `   - "half_body": terlihat setengah badan seseorang (torso/bahu/lengan atas/pinggang ke atas atau ke bawah, mis. orang berdiri memegang/mengibas celana atau baju).\n` +
          `   - "full_body": terlihat tubuh penuh seseorang dari atas sampai bawah.\n` +
          `2. camera_framing: "macro_closeup" (jarak dekat/mikro pada produk atau tangan), "medium_shot" (jarak sedang), atau "wide_full_shot" (jarak jauh/full body).\n` +
          `3. product_action: "static_showcase" (produk diam/diputar statis), "hand_touch_detail" (tangan dekat menunjukkan tekstur kain/jahitan/botol/label), "active_movement_or_wearing" (orang menggerakkan/mengibas/memperagakan/memakai/mengoles/menyemprot produk), atau "unrelated_broll" (latar tanpa produk).\n\n` +
          `LANGKAH 2 — Aturan WAJIB penentuan bucket:\n` +
          `- "demo": WAJIB pilih "demo" jika terlihat aktivitas orang setengah badan (half_body) ATAU full badan (full_body) yang memegang, menggerak-gerakkan, mengibas, mencoba, atau memakai produk (termasuk saat celana/baju dipegang dan digerakkan di depan badan meski belum dipakai di kaki), ATAU saat produk diaplikasikan langsung.\n` +
          `- "detail": Pilih "detail" jika fokus close-up produk jarak dekat tanpa badan manusia, ATAU hanya telapak tangan/jari jarak dekat (hands_or_fingers_only + macro_closeup) yang memperlihatkan tekstur bahan, serat, jahitan, permukaan ubin/keramik/tile/granit, motif, finishing, kemasan, atau label (MESKIPUN tanpa teks dan tanpa tangan).\n` +
          `- "umum": B-roll ruangan/latar kosong netral tanpa fokus produk maupun demo.\n\n` +
          `Berikan alasan singkat bahasa Indonesia (maks 10 kata) dan confidence integer 55-98.`,
      },
    ];

    for (const item of chunk) {
      try {
        const b64 = fs.readFileSync(item.contactSheetPath).toString("base64");
        parts.push({
          text: `item_id: ${item.item_id} | file: ${item.original_name} | folder: ${item.relative_path}`,
        });
        parts.push({
          inlineData: {
            mimeType: "image/jpeg",
            data: b64,
          },
        });
      } catch {
        // skip unreadable thumb
      }
    }

    try {
      const response = await withPromiseTimeout(
        ai.models.generateContent({
          model: CLIPCUT_DIRECTOR_MODEL,
          contents: { parts },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: "application/json",
            responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                item_id: { type: Type.STRING },
                human_presence: { type: Type.STRING },
                camera_framing: { type: Type.STRING },
                product_action: { type: Type.STRING },
                bucket: { type: Type.STRING },
                confidence: { type: Type.INTEGER },
                reason: { type: Type.STRING },
              },
              required: [
                "item_id",
                "human_presence",
                "camera_framing",
                "product_action",
                "bucket",
                "confidence",
                "reason",
              ],
              },
            },
          },
        }),
        30_000,
        "klasifikasi contact sheet Vision AI"
      );

      const rawText = (response.text ?? "[]").trim();
      const parsed = JSON.parse(rawText);
      if (Array.isArray(parsed)) {
        for (const row of parsed) {
          const id = String(row?.item_id || "").trim();
          if (!id) continue;
          const derived = deriveBucketFromVisionAttributes({
            rawBucket: String(row?.bucket || "umum"),
            rawConfidence: Number(row?.confidence ?? 78),
            rawReason: String(row?.reason || "Klasifikasi visual AI"),
            human_presence: row?.human_presence,
            camera_framing: row?.camera_framing,
            product_action: row?.product_action,
          });
          verdicts.set(id, {
            item_id: id,
            bucket: derived.bucket,
            confidence: derived.confidence,
            reason: derived.reason,
            attributes: derived.attributes,
          });
        }
      }
    } catch (err) {
      lastWarning = formatGeminiError(err);
    }
  }

  return { verdicts, warning: lastWarning };
}

function mimeTypeUntukAudio(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    ".mp3": "audio/mp3",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
  };
  return mimeMap[ext] || "audio/mpeg";
}

export async function transcribeShortVoWithGemini(
  audioPath: string,
  opts?: { productName?: string | null; hints?: string[]; folderCache?: string }
): Promise<{ transcript: string | null; warning: string | null }> {
  if (!isGeminiConfigured() || !fs.existsSync(audioPath)) {
    return { transcript: null, warning: null };
  }
  try {
    const preppedPath = await preprosesAudioUntukTranskrip(audioPath, opts?.folderCache);
    const readPath = fs.existsSync(preppedPath) ? preppedPath : audioPath;
    const stat = fs.statSync(readPath);
    if (stat.size > 15 * 1024 * 1024) {
      return { transcript: null, warning: null };
    }
    const ai = getGeminiClient();
    const b64 = fs.readFileSync(readPath).toString("base64");
    const konteks = [
      opts?.productName ? `Produk: "${opts.productName}"` : "",
      opts?.hints?.length ? `Istilah relevan: ${opts.hints.slice(0, 12).join(", ")}` : "",
    ]
      .filter(Boolean)
      .join(". ");

    const response = await ai.models.generateContent({
      model: CLIPCUT_TRANSCRIBE_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeTypeUntukAudio(readPath),
              data: b64,
            },
          },
          {
            text:
              `${konteks ? `Konteks: ${konteks}.\n` : ""}` +
              `Transkripsikan ucapan manusia pada audio ini secara akurat dan apa adanya (verbatim bahasa Indonesia/campuran). ` +
              `Jika hanya musik atau instrumental tanpa ucapan manusia yang jelas, balas persis dengan [MUSIK_SAJA].`,
          },
        ],
      },
    });
    const txt = (response.text ?? "").trim();
    return { transcript: txt || null, warning: null };
  } catch (err) {
    return { transcript: null, warning: formatGeminiError(err) };
  }
}

export async function transcribeVerbatimVoWithGemini(params: {
  audioPath: string;
  productName?: string | null;
  hints?: string[];
  folderCache?: string;
}): Promise<{ transcript: string | null; isMusicOnly: boolean; warning: string | null }> {
  const { audioPath, productName, hints, folderCache } = params;
  if (!isGeminiConfigured() || !fs.existsSync(audioPath)) {
    return { transcript: null, isMusicOnly: false, warning: null };
  }

  let cacheFile: string | null = null;
  try {
    const preppedPath = await preprosesAudioUntukTranskrip(audioPath, folderCache);
    const readPath = fs.existsSync(preppedPath) ? preppedPath : audioPath;
    const stat = fs.statSync(readPath);
    if (stat.size > 15 * 1024 * 1024) {
      return { transcript: null, isMusicOnly: false, warning: null };
    }

    if (folderCache) {
      const hintSig = (hints || []).slice(0, 12).join(",");
      const key = crypto
        .createHash("sha256")
        .update(`${path.resolve(readPath)}:${stat.size}:${stat.mtimeMs}:${productName || ""}:${hintSig}:verb_v1`)
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `gemini_verb_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (typeof cached?.transcript === "string") {
          return {
            transcript: cached.transcript,
            isMusicOnly: Boolean(cached.isMusicOnly),
            warning: null,
          };
        }
      }
    }

    const { transcript, warning } = await transcribeShortVoWithGemini(readPath, {
      productName,
      hints,
      folderCache,
    });
    if (!transcript) {
      return { transcript: null, isMusicOnly: false, warning };
    }
    const isMusicOnly = transcript.trim().toUpperCase() === "[MUSIK_SAJA]";
    if (cacheFile) {
      try {
        fs.writeFileSync(cacheFile, JSON.stringify({ transcript, isMusicOnly }), "utf8");
      } catch {
        // ignore
      }
    }
    return { transcript, isMusicOnly, warning };
  } catch (err) {
    return { transcript: null, isMusicOnly: false, warning: formatGeminiError(err) };
  }
}

export interface GeminiVoWord {
  word: string;
  start: number;
  end: number;
}

export interface GeminiVoSegment {
  start: number;
  end: number;
  text: string;
  peran_alur?: string;
  visual_cue?: string;
  emotion_tone?: EmotionMood;
  energy_score?: number;
  vocal_stress_word?: string;
  dramatic_pause_after?: boolean;
  pace_feel?: "cepat" | "normal" | "lambat_reflektif";
  visual_metaphor?: string;
  words?: GeminiVoWord[];
}

export async function transcribeVoSegmentsWithGemini(params: {
  audioPath: string;
  durAudio: number;
  existingScriptText?: string;
  productName?: string | null;
  hints?: string[];
  silences?: Array<{ start: number; end: number }>;
  folderCache?: string;
}): Promise<{
  segments: GeminiVoSegment[];
  verbatimTranscript: string | null;
  warning: string | null;
}> {
  const {
    audioPath,
    durAudio,
    existingScriptText = "",
    productName,
    hints = [],
    silences = [],
    folderCache,
  } = params;
  if (!isGeminiConfigured() || !fs.existsSync(audioPath)) {
    return { segments: [], verbatimTranscript: null, warning: null };
  }

  let cacheFile: string | null = null;
  try {
    const preppedPath = await preprosesAudioUntukTranskrip(audioPath, folderCache);
    const readPath = fs.existsSync(preppedPath) ? preppedPath : audioPath;
    const stat = fs.statSync(readPath);
    if (stat.size > 15 * 1024 * 1024) {
      return { segments: [], verbatimTranscript: null, warning: null };
    }
    const hintSig = hints.slice(0, 12).join(",");
    const silSig = silences
      .slice(0, 12)
      .map((s) => `${s.start.toFixed(2)}-${s.end.toFixed(2)}`)
      .join(",");

    if (folderCache) {
      const audioContentHash = computeFileContentSha256(readPath, folderCache);
      const key = crypto
        .createHash("sha256")
        .update(
          `${audioContentHash}:${durAudio.toFixed(2)}:${existingScriptText.trim()}:${hintSig}:${silSig}:vo_seg_v5_sha`
        )
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `gemini_vo_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (Array.isArray(cached?.segments) && cached.segments.length) {
          return {
            segments: cached.segments,
            verbatimTranscript: cached.verbatimTranscript ?? null,
            warning: null,
          };
        }
      }
    }

    // Stage 1: Dedicated verbatim speech transcription via gemini-3.5-transcribe
    const verbRes = await transcribeVerbatimVoWithGemini({
      audioPath: readPath,
      productName,
      hints,
      folderCache,
    });
    if (verbRes.isMusicOnly) {
      return {
        segments: [],
        verbatimTranscript: "[MUSIK_SAJA]",
        warning: "Audio terdeteksi hanya musik tanpa ucapan manusia yang jelas.",
      };
    }

    const ai = getGeminiClient();
    const b64 = fs.readFileSync(readPath).toString("base64");
    const mimeType = mimeTypeUntukAudio(readPath);

    const verbatimBlock = verbRes.transcript
      ? `Transkrip verbatim aktual dari audio (PRIORITAS UTAMA — pertahankan kata-kata aktual ini):\n"""\n${verbRes.transcript.trim().slice(0, 3500)}\n"""\n`
      : `Tidak ada transkrip awal — dengarkan audio kata demi kata dengan teliti.\n`;

    const refBlock = existingScriptText.trim()
      ? `Referensi ejaan/naskah pengguna (HANYA gunakan sebagai rujukan ejaan istilah jika memang diucapkan di audio; JANGAN menukar kata yang berbeda dari suara aktual):\n"""\n${existingScriptText.trim().slice(0, 2500)}\n"""\n`
      : "";

    const silHintBlock = silences.length
      ? `Jeda hening akustik terdeteksi (detik): ${silences
          .slice(0, 14)
          .map((s) => `${s.start.toFixed(2)}–${s.end.toFixed(2)}`)
          .join(", ")}. Gunakan jeda ini untuk memotong batas segmen tepat saat pembicara berhenti.\n`
      : "";

    const promptText =
      `Kamu adalah Sutradara Video Storytelling & Editor Audio-Visual profesional (untuk konten "${productName || "narasi video"}").\n` +
      (hints.length ? `Konteks / kata kunci utama: ${hints.slice(0, 12).join(", ")}.\n` : "") +
      `Durasi total audio adalah ${durAudio.toFixed(2)} detik.\n` +
      verbatimBlock +
      refBlock +
      silHintBlock +
      `Tugas:\n` +
      `1. Pecah ucapan pada audio ini menjadi KALIMAT LENGKAP / unit makna visual yang utuh berdasarkan batas kalimat alami, jeda napas, dan pergantian informasi (JANGAN memotong di tengah kalimat atau memotong berdasar interval detik kaku seperti tiap 2–3 detik). Jika satu kalimat berlangsung 4–7 detik dengan satu ide visual utuh, pertahankan sebagai satu segmen utuh.\n` +
      `2. Timestamp start/end harus urut naik presisi dari 0 sampai ${durAudio.toFixed(2)} tanpa celah atau memotong kata.\n` +
      `3. Isi "text" dengan kalimat LENGKAP PERSIS seperti yang diucapkan di audio pada rentang [start, end].\n` +
      `4. Isi "words" dengan daftar kata-kata di segmen tersebut beserta timestamp [start, end] akurat hingga tingkat kata.\n` +
      `5. Isi "peran_alur" sesuai 4 pilar video affiliate: Pembuka/Hook (tarik perhatian), Produk Sebagai Solusi (kenalin/unboxing/kemasan & brand), Penjelasan Produk (tekstur/bahan/jahitan/bagian/cara pakai), atau Penutup/CTA (hero shot/siap beli/pengemasan).\n` +
      `6. Isi "visual_cue" dengan 4-7 kata kunci visual konkret bahasa Indonesia.\n` +
      `7. Dengarkan INTONASI, EMOSI, dan RITME vokal pembicara untuk mengisi:\n` +
      `   - "emotion_tone": TEPAT SATU dari hangat | tegang | intim | energik | reflektif | triumphant | netral\n` +
      `   - "energy_score": integer 1-10 (1=sangat pelan/lembut, 10=berapi-api/klimaks)\n` +
      `   - "vocal_stress_word": 1-2 kata yang paling ditekan nadanya dalam segmen ini\n` +
      `   - "dramatic_pause_after": true jika pembicara memberi jeda emosional/dramatis sesudah kalimat ini\n` +
      `   - "pace_feel": cepat | normal | lambat_reflektif\n` +
      `   - "visual_metaphor": ide visual simbolis/metafora singkat jika makna kalimat bersifat emosional/abstrak (atau literal konkret).`;

    const response = await ai.models.generateContent({
      model: CLIPCUT_DIRECTOR_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: b64,
            },
          },
          { text: promptText },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              start: { type: Type.NUMBER },
              end: { type: Type.NUMBER },
              text: { type: Type.STRING },
              peran_alur: { type: Type.STRING },
              visual_cue: { type: Type.STRING },
              emotion_tone: { type: Type.STRING },
              energy_score: { type: Type.INTEGER },
              vocal_stress_word: { type: Type.STRING },
              dramatic_pause_after: { type: Type.BOOLEAN },
              pace_feel: { type: Type.STRING },
              visual_metaphor: { type: Type.STRING },
              words: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    word: { type: Type.STRING },
                    start: { type: Type.NUMBER },
                    end: { type: Type.NUMBER },
                  },
                  required: ["word", "start", "end"],
                },
              },
            },
            required: ["start", "end", "text", "peran_alur", "visual_cue", "emotion_tone", "energy_score"],
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "[]").trim());
    if (!Array.isArray(parsed) || !parsed.length) {
      return {
        segments: [],
        verbatimTranscript: verbRes.transcript,
        warning: verbRes.warning,
      };
    }

    const validMoods = new Set(["hangat", "tegang", "intim", "energik", "antusias", "penasaran", "reflektif", "triumphant", "netral"]);
    const cleaned: GeminiVoSegment[] = [];
    let cursor = 0;
    for (let i = 0; i < parsed.length; i++) {
      const row = parsed[i];
      const text = String(row?.text || "").trim();
      if (!text) continue;
      let start = i === 0 ? 0 : Math.max(cursor, Number(row?.start ?? cursor));
      let end =
        i === parsed.length - 1
          ? durAudio
          : Math.min(durAudio - 0.3, Math.max(start + 0.55, Number(row?.end ?? start + 1.5)));
      if (!Number.isFinite(start)) start = cursor;
      if (!Number.isFinite(end) || end <= start) end = Math.min(durAudio, start + 1.2);
      const peranRaw = String(row?.peran_alur || "").trim();
      const peran_alur = peranRaw ? peranRaw.slice(0, 60) : undefined;
      const moodRaw = String(row?.emotion_tone || "netral").trim().toLowerCase();
      const emotion_tone = validMoods.has(moodRaw) ? (moodRaw as EmotionMood) : "netral";
      const energyNum = Number(row?.energy_score);
      const energy_score = Number.isFinite(energyNum) ? Math.max(1, Math.min(10, Math.round(energyNum))) : 5;
      const paceRaw = String(row?.pace_feel || "normal").trim().toLowerCase();
      const pace_feel = (
        ["cepat", "normal", "lambat_reflektif"].includes(paceRaw) ? paceRaw : "normal"
      ) as GeminiVoSegment["pace_feel"];

      const rawWords = Array.isArray(row?.words) ? row.words : [];
      const cleanWords: GeminiVoWord[] = [];
      let wCursor = start;
      for (const rw of rawWords) {
        const wt = String(rw?.word || "").trim();
        if (!wt) continue;
        let ws = Number(rw?.start ?? wCursor);
        let we = Number(rw?.end ?? ws + 0.18);
        if (!Number.isFinite(ws)) ws = wCursor;
        ws = Math.max(start, Math.min(end - 0.04, Math.max(wCursor, ws)));
        if (!Number.isFinite(we) || we <= ws) we = ws + 0.12;
        we = Math.max(ws + 0.04, Math.min(end, we));
        cleanWords.push({
          word: wt,
          start: Number(ws.toFixed(3)),
          end: Number(we.toFixed(3)),
        });
        wCursor = we;
      }

      cleaned.push({
        start: Number(start.toFixed(3)),
        end: Number(end.toFixed(3)),
        text,
        ...(peran_alur ? { peran_alur } : {}),
        visual_cue: String(row?.visual_cue || "").trim(),
        emotion_tone,
        energy_score,
        ...(row?.vocal_stress_word ? { vocal_stress_word: String(row.vocal_stress_word).trim().slice(0, 48) } : {}),
        dramatic_pause_after: Boolean(row?.dramatic_pause_after),
        pace_feel,
        ...(row?.visual_metaphor ? { visual_metaphor: String(row.visual_metaphor).trim().slice(0, 120) } : {}),
        ...(cleanWords.length ? { words: cleanWords } : {}),
      });
      cursor = end;
    }
    if (cleaned.length) {
      cleaned[0].start = 0;
      cleaned[cleaned.length - 1].end = Number(durAudio.toFixed(3));
      if (cacheFile) {
        try {
          fs.writeFileSync(
            cacheFile,
            JSON.stringify({
              segments: cleaned,
              verbatimTranscript: verbRes.transcript,
            }),
            "utf8"
          );
        } catch {
          // ignore cache write failure
        }
      }
    }
    return {
      segments: cleaned,
      verbatimTranscript: verbRes.transcript,
      warning: verbRes.warning,
    };
  } catch (err) {
    return {
      segments: [],
      verbatimTranscript: null,
      warning: formatGeminiError(err),
    };
  }
}

export interface UnitStoryboardVerdict {
  unit: number;
  visual_summary: string;
  content_category: "detail_produk" | "demo_pemakaian" | "masalah" | "hasil" | "kemasan" | "broll";
  shot_type: "close-up" | "medium" | "wide" | "action";
  human_presence?: VisionHumanPresence;
  fit_roles: string[];
  visual_tags: string[];
  usable: boolean;
  quality_score: number;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  is_packaging_hero?: boolean;
  brand_focus_box?: { x: number; y: number; w: number; h: number } | null;
  keadaan_produk?: string;
  keadaan_produk_keyakinan?: number;
  merek_terbaca?: string;
  warna_dominan_produk?: string;
  varian_label?: string;
  has_product_visible?: boolean;
  has_meaningful_activity?: boolean;
  empty_moment_type?: EmptyMomentType;
  unusable_reason?: string;
  /** Gelombang 12: tahap unboxing + bukti aksi/bagian/objek storyboard. */
  unboxing_stage?: string;
  is_unboxing_reveal?: boolean;
  is_product_in_use?: boolean;
  visible_actions?: string[];
  visible_parts?: string[];
  visible_objects?: string[];
  /** Gelombang 13: label bukti visual eksplisit (id kamus kata kunci). */
  label_bukti_visual?: string[];
}

export async function analyzeVideoStoryboardWithGemini(params: {
  videoPath: string;
  videoFile: string;
  units: Array<{ unit: number; a: number; b: number; peak_sharpness_offset?: number }>;
  productName?: string | null;
  productCategory?: string | null;
  folderCache?: string;
  extractFrameFn: (tSec: number, outJpg: string) => Promise<void>;
}): Promise<{ verdicts: Map<number, UnitStoryboardVerdict>; warning: string | null }> {
  const verdicts = new Map<number, UnitStoryboardVerdict>();
  const { videoPath, videoFile, units, productName, productCategory, folderCache, extractFrameFn } = params;
  if (!isGeminiConfigured() || !units.length) {
    return { verdicts, warning: null };
  }

  const cryptoMod = await import("node:crypto");
  let cacheFile: string | null = null;
  try {
    const sig = units.map((u) => `${u.unit}:${u.a.toFixed(2)}-${u.b.toFixed(2)}`).join(",");
    if (folderCache) {
      const videoContentHash = computeFileContentSha256(videoPath, folderCache);
      const key = cryptoMod.default
        .createHash("sha256")
        .update(`${videoContentHash}:${sig}:sb_${VERSI_CACHE_VISION}`)
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `storyboard_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        // Cache tanpa keadaan/merek kemasan = tidak lengkap: jangan
        // dipakai, analisis ulang sekali pada run ini.
        if (visionCacheLengkap(cached)) {
          for (const row of cached) {
            if (typeof row?.unit === "number") verdicts.set(row.unit, row);
          }
          return { verdicts, warning: null };
        }
      }
    }
  } catch {
    cacheFile = null;
  }

  const ai = getGeminiClient();
  const tmpDir = path.join(
    folderCache || "/tmp",
    `_sb_tmp_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`
  );
  fs.mkdirSync(tmpDir, { recursive: true });
  let lastWarning: string | null = null;
  const chunkSize = 8;

  try {
    for (let i = 0; i < units.length; i += chunkSize) {
      const batch = units.slice(i, i + chunkSize);
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        {
          text:
            `Produk affiliate: "${productName || "produk"}" (kategori: ${productCategory || "umum"}).\n` +
            `File sumber: ${videoFile}.\n` +
            `Setiap unit berikut memiliki 1–2 frame berurutan dari potongan adegan video untuk memperlihatkan gerakan.\n` +
            `Analisis setiap unit:\n` +
            `- human_presence: "none" (tanpa orang), "hands_or_fingers_only" (hanya tangan/jari close-up), "half_body" (setengah badan/torso terlihat), atau "full_body" (tubuh penuh).\n` +
            `- visual_summary: deskripsi singkat padat apa yang terlihat di video — objek, aksi, ekspresi, tekstur, warna, suasana (5-10 kata bahasa Indonesia)\n` +
            `- content_category: pilih TEPAT SATU: detail_produk | demo_pemakaian | masalah | hasil | kemasan | broll.\n` +
            `  ATURAN PENTING: jika human_presence "half_body" atau "full_body" sedang memegang, mengibas, memperagakan, atau memakai produk -> WAJIB "demo_pemakaian" (bukan detail_produk). "detail_produk" hanya untuk close-up produk/tangan jarak dekat.\n` +
            `- shot_type: close-up | medium | wide | action\n` +
            `- fit_roles: 1-3 momen paling cocok untuk adegan ini (mis. opening, detail_bahan, demo_pemakaian, before_problem, after_result, produk_hero, closing)\n` +
            `- visual_tags: 4-8 kata kunci objek, aksi, bahan, atau suasana visual konkret bahasa Indonesia\n` +
            `- visible_text_ocr: daftar 0-8 teks merek, logo, nama varian, label kemasan, atau name tag yang benar-benar terbaca jelas di frame (kosongkan [] jika tidak ada teks terbaca)\n` +
            `- brand_visibility_score: angka 0.0-1.0 seberapa fokus, jelas, dan terbaca merek/label/kemasan utuh di frame (>=0.7 jika kemasan & merek tampak sangat jelas)\n` +
            `- is_packaging_hero: true HANYA jika frame menonjolkan KEMASAN utuh (plastik transparan berisi produk terlipat berlabel merek, box/kotak bersegel, botol/sachet bersegel) atau label kemasan secara jelas & fokus; false jika produk sudah dipakai/dikenakan model walau merek/nametag terbaca jelas — skor merek tinggi saja bukan kemasan hero\n` +
            `- brand_focus_box_x, brand_focus_box_y, brand_focus_box_w, brand_focus_box_h: rasio 0.0-1.0 kotak posisi label/kemasan/merek jika terlihat jelas (isi 0 semua jika tidak terlihat)\n` +
            PROMPT_KEADAAN_PRODUK +
            `- unboxing_stage: TEPAT SATU dari sealed_package (kemasan utuh belum dibuka, termasuk kemasan plastik bening pakaian berteks merek besar + hangtag dipegang tangan baru mau dibuka) | opening_process (sedang membuka kemasan/segel) | product_reveal (produk baru dikeluarkan/terlihat utuh) | full_unboxing_sequence (rangkaian terbungkus -> dibuka -> merek terlihat dalam unit ini) | none\n` +
            `- is_unboxing_reveal: true jika unit menampakkan kemasan utuh mau dibuka / proses membuka / reveal produk sebagai solusi; false jika tidak (termasuk produk sudah dipakai/detail bahan)\n` +
            `- is_product_in_use: true HANYA jika produk sedang dipakai/dikenakan/diperagakan nyata; false eksplisit bila produk masih terbungkus/baru dibuka/dikeluarkan/detail (jangan dikosongkan)\n` +
            `- visible_actions: 0-5 aksi nyata terlihat (mis. ["memegang_kemasan_utuh", "mau_membuka_kemasan", "membuka_plastik", "menunjukkan_hangtag", "memakai_produk"])\n` +
            `- visible_parts: 0-6 bagian spesifik terlihat (mis. ["teks_merek_besar_pada_plastik", "hangtag", "kemasan_plastik_bening", "jahitan", "tekstur_kain", "label_merek"])\n` +
            `- visible_objects: 1-5 benda/subjek fisik jelas tampak (mis. ["kemasan_plastik_bening", "hangtag", "tangan", "celana_terlipat"])\n` +
            `- has_product_visible: boolean true jika produk/kemasan/bahan tampak nyata di frame, false jika produk tidak terlihat\n` +
            `- has_meaningful_activity: boolean true jika ada pemakaian, demonstrasi, ekspresi, atau sorotan produk bermakna; false jika hanya ruangan/meja/background kosong, diam menunggu, atau orang baru berjalan ke kamera\n` +
            `- empty_moment_type: TEPAT SATU dari "none" | "empty_background" | "camera_setup_walk" | "idle_waiting" | "blur_black_blocked"\n` +
            `- usable: WAJIB true jika menampakkan produk/kemasan/tekstur/bahan/motif/keramik/tile/detail fisik produk yang TAJAM (meskipun tanpa orang, tanpa tangan, dan tanpa teks). WAJIB false hanya jika tidak ada produk DAN tidak ada aktivitas, ruangan/latar kosong, frame sangat gelap/blur parah, lantai kosong tak berproduk, jari menutup kamera, ATAU orang baru berjalan mendekati/menjauhi kamera untuk menekan tombol rekam/stop.\n` +
            `- unusable_reason: alasan singkat jika usable=false (kosongkan "" jika usable=true)\n` +
            `- quality_score: nilai visual 1-100`,
        },
      ];

      let addedFrames = 0;
      for (const u of batch) {
        const span = u.b - u.a;
        const times =
          span >= 1.0
            ? [
                Math.min(u.b - 0.08, u.a + span * 0.12),
                Math.min(u.b - 0.08, u.a + span * 0.5),
                Math.min(u.b - 0.08, u.a + span * 0.88),
              ]
            : span >= 0.6
              ? [
                  Math.min(u.b - 0.08, u.a + span * 0.22),
                  Math.min(u.b - 0.08, u.a + span * 0.78),
                ]
              : [
                  u.peak_sharpness_offset != null
                    ? Math.min(u.b - 0.15, Math.max(u.a + 0.15, u.peak_sharpness_offset + 0.25))
                    : (u.a + u.b) / 2,
                ];

        const unitImages: string[] = [];
        for (let fi = 0; fi < times.length; fi++) {
          const jpg = path.join(tmpDir, `u_${u.unit}_${fi}.jpg`);
          try {
            await withPromiseTimeout(
              extractFrameFn(times[fi], jpg),
              8_000,
              `ekstrak frame storyboard ${videoFile}`
            );
            if (fs.existsSync(jpg) && fs.statSync(jpg).size > 250) {
              unitImages.push(fs.readFileSync(jpg).toString("base64"));
            }
          } catch {
            // skip unreadable or timed-out frame
          }
        }

        if (unitImages.length > 0) {
          parts.push({
            text: `unit: ${u.unit} | rentang: ${u.a.toFixed(1)}s - ${u.b.toFixed(1)}s (${unitImages.length} frame)`,
          });
          for (const b64 of unitImages) {
            parts.push({ inlineData: { mimeType: "image/jpeg", data: b64 } });
          }
          addedFrames++;
        }
      }

      if (!addedFrames) continue;

      try {
        const response = await withPromiseTimeout(
          ai.models.generateContent({
            model: CLIPCUT_DIRECTOR_MODEL,
            contents: { parts },
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    unit: { type: Type.INTEGER },
                    human_presence: { type: Type.STRING },
                    visual_summary: { type: Type.STRING },
                    content_category: { type: Type.STRING },
                    shot_type: { type: Type.STRING },
                    fit_roles: { type: Type.ARRAY, items: { type: Type.STRING } },
                    visual_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    visible_text_ocr: { type: Type.ARRAY, items: { type: Type.STRING } },
                    brand_visibility_score: { type: Type.NUMBER },
                    is_packaging_hero: { type: Type.BOOLEAN },
                    brand_focus_box_x: { type: Type.NUMBER },
                    brand_focus_box_y: { type: Type.NUMBER },
                    brand_focus_box_w: { type: Type.NUMBER },
                    brand_focus_box_h: { type: Type.NUMBER },
                    keadaan_produk: { type: Type.STRING },
                    keadaan_produk_keyakinan: { type: Type.NUMBER },
                    merek_terbaca: { type: Type.STRING },
                    warna_dominan_produk: { type: Type.STRING },
                    varian_label: { type: Type.STRING },
                    unboxing_stage: { type: Type.STRING },
                    is_unboxing_reveal: { type: Type.BOOLEAN },
                    is_product_in_use: { type: Type.BOOLEAN },
                    visible_actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    visible_parts: { type: Type.ARRAY, items: { type: Type.STRING } },
                    visible_objects: { type: Type.ARRAY, items: { type: Type.STRING } },
                    label_bukti_visual: { type: Type.ARRAY, items: { type: Type.STRING } },
                    has_product_visible: { type: Type.BOOLEAN },
                    has_meaningful_activity: { type: Type.BOOLEAN },
                    empty_moment_type: { type: Type.STRING },
                    usable: { type: Type.BOOLEAN },
                    unusable_reason: { type: Type.STRING },
                    quality_score: { type: Type.INTEGER },
                  },
                  required: [
                    "unit",
                    "human_presence",
                    "visual_summary",
                    "content_category",
                    "shot_type",
                    "fit_roles",
                    "visual_tags",
                    "visible_text_ocr",
                    "brand_visibility_score",
                    "is_packaging_hero",
                    "keadaan_produk",
                    "keadaan_produk_keyakinan",
                    "merek_terbaca",
                    "unboxing_stage",
                    "is_unboxing_reveal",
                    "is_product_in_use",
                    "visible_actions",
                    "visible_parts",
                    "visible_objects",
                    "label_bukti_visual",
                    "has_product_visible",
                    "has_meaningful_activity",
                    "empty_moment_type",
                    "usable",
                    "quality_score",
                  ],
                },
              },
            },
          }),
          25_000,
          `analisis storyboard AI (${videoFile})`
        );

        const parsed = JSON.parse((response.text ?? "[]").trim());
        if (Array.isArray(parsed)) {
          for (const row of parsed) {
            const unitId = Number(row?.unit);
            if (!Number.isFinite(unitId)) continue;
            const validCats = new Set([
              "detail_produk",
              "demo_pemakaian",
              "masalah",
              "hasil",
              "kemasan",
              "broll",
            ]);
            const humanPresence = normalizeHumanPresence(row?.human_presence);
            const catRaw = String(row?.content_category || "broll").trim().toLowerCase();
            let content_category = (
              validCats.has(catRaw) ? catRaw : "broll"
            ) as UnitStoryboardVerdict["content_category"];
            // Enforce user's body-scale rule on storyboard scenes too
            if (
              (humanPresence === "half_body" || humanPresence === "full_body") &&
              (content_category === "detail_produk" || content_category === "broll")
            ) {
              content_category = "demo_pemakaian";
            }
            const shotRaw = String(row?.shot_type || "medium").trim().toLowerCase();
            const shot_type = (
              ["close-up", "medium", "wide", "action"].includes(shotRaw) ? shotRaw : "medium"
            ) as UnitStoryboardVerdict["shot_type"];
            const fit_roles = Array.isArray(row?.fit_roles)
              ? row.fit_roles
                  .map((r: unknown) => String(r).trim())
                  .filter(Boolean)
                  .slice(0, 5)
              : [];
            const visual_tags = Array.isArray(row?.visual_tags)
              ? row.visual_tags.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean)
              : [];
            const visible_text_ocr = Array.isArray(row?.visible_text_ocr)
              ? row.visible_text_ocr.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 8)
              : [];
            const rawBrandScore = Number(row?.brand_visibility_score ?? 0);
            const brand_visibility_score = Number.isFinite(rawBrandScore)
              ? Number(Math.max(0, Math.min(1, rawBrandScore)).toFixed(3))
              : 0;
            const bfx = Number(row?.brand_focus_box_x);
            const bfy = Number(row?.brand_focus_box_y);
            const bfw = Number(row?.brand_focus_box_w);
            const bfh = Number(row?.brand_focus_box_h);
            const hasBrandBox =
              Number.isFinite(bfx) &&
              Number.isFinite(bfy) &&
              Number.isFinite(bfw) &&
              Number.isFinite(bfh) &&
              bfw > 0.04 &&
              bfh > 0.04;
            const brand_focus_box = hasBrandBox
              ? {
                  x: Number(Math.max(0.01, Math.min(0.94, bfx)).toFixed(3)),
                  y: Number(Math.max(0.01, Math.min(0.94, bfy)).toFixed(3)),
                  w: Number(Math.max(0.05, Math.min(0.98, bfw)).toFixed(3)),
                  h: Number(Math.max(0.05, Math.min(0.98, bfh)).toFixed(3)),
                }
              : null;
            const visualSummaryStr = String(row?.visual_summary || "").trim().slice(0, 120);
            const visible_actions = Array.isArray(row?.visible_actions)
              ? row.visible_actions.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6)
              : [];
            const visible_parts = Array.isArray(row?.visible_parts)
              ? row.visible_parts.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6)
              : [];
            const visible_objects = Array.isArray(row?.visible_objects)
              ? row.visible_objects.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6)
              : [];
            const unboxingStageSb = normalizeUnboxingStage(row?.unboxing_stage);
            const pkgHero = tentukanPackagingHero({
              flagEksplisit:
                typeof row?.is_packaging_hero === "boolean"
                  ? row.is_packaging_hero
                  : null,
              brandVisibilityScore: brand_visibility_score,
              contentCategory: content_category,
              keadaanProduk: row?.keadaan_produk,
              unboxingStage: unboxingStageSb,
              isUnboxingReveal: row?.is_unboxing_reveal === true,
              teksBukti: [
                visualSummaryStr,
                ...visual_tags,
                ...fit_roles,
                ...visible_objects,
                ...visible_parts,
                ...visible_actions,
              ],
            });
            const isPkgHero = pkgHero === true;
            const hasProductVisible =
              typeof row?.has_product_visible === "boolean" ? row.has_product_visible : undefined;
            const hasMeaningfulActivity =
              typeof row?.has_meaningful_activity === "boolean" ? row.has_meaningful_activity : undefined;
            const emptyMomentType = normalizeEmptyMomentType(row?.empty_moment_type);
            const usabilityVerdict = evaluateVisualMomentUsability({
              usable: row?.usable !== false,
              empty_moment_type: emptyMomentType,
              has_product_visible: hasProductVisible,
              has_meaningful_activity: hasMeaningfulActivity,
              human_presence: humanPresence,
              is_packaging_hero: isPkgHero,
              brand_visibility_score,
              visible_text_ocr,
              macro_detail_quality: content_category === "detail_produk" && shot_type === "close-up" ? 0.55 : undefined,
              visual_summary: visualSummaryStr,
              unusable_reason: typeof row?.unusable_reason === "string" ? row.unusable_reason : null,
            });
            verdicts.set(unitId, {
              unit: unitId,
              human_presence: humanPresence,
              visual_summary: visualSummaryStr,
              content_category,
              shot_type,
              fit_roles,
              visual_tags: visual_tags.slice(0, 8),
              usable: usabilityVerdict.usable,
              quality_score: Math.max(1, Math.min(100, Math.round(Number(row?.quality_score ?? 70)))),
              ...(hasProductVisible !== undefined ? { has_product_visible: hasProductVisible } : {}),
              ...(hasMeaningfulActivity !== undefined ? { has_meaningful_activity: hasMeaningfulActivity } : {}),
              empty_moment_type: usabilityVerdict.emptyType,
              ...(usabilityVerdict.reason ? { unusable_reason: usabilityVerdict.reason } : {}),
              ...(visible_text_ocr.length ? { visible_text_ocr } : {}),
              ...(brand_visibility_score > 0 ? { brand_visibility_score } : {}),
              // False eksplisit dipertahankan, bukan dibuang.
              ...(pkgHero !== undefined ? { is_packaging_hero: pkgHero } : {}),
              ...(brand_focus_box ? { brand_focus_box } : {}),
              ...parseKeadaanMerekVision(row),
              // Gelombang 12: false eksplisit dipertahankan agar tidak
              // kalah warisan unit dasar di pipeline.
              unboxing_stage: unboxingStageSb,
              ...(typeof row?.is_unboxing_reveal === "boolean"
                ? { is_unboxing_reveal: row.is_unboxing_reveal }
                : {}),
              ...(typeof row?.is_product_in_use === "boolean"
                ? { is_product_in_use: row.is_product_in_use }
                : {}),
              ...(visible_actions.length ? { visible_actions } : {}),
              ...(visible_parts.length ? { visible_parts } : {}),
              ...(visible_objects.length ? { visible_objects } : {}),
              // Selalu ada (boleh kosong) agar cache v11 terbedakan.
              label_bukti_visual: normalisasiLabelBuktiVisual(row?.label_bukti_visual),
            });
          }
        }
      } catch (err) {
        lastWarning = formatGeminiError(err);
      }
    }

    // Hasil tetap tidak lengkap diterima run ini tetapi tidak di-cache
    // (run berikutnya mencoba analisis lagi; tidak loop dalam run ini).
    if (cacheFile && verdicts.size > 0 && visionCacheLengkap([...verdicts.values()])) {
      try {
        fs.writeFileSync(cacheFile, JSON.stringify([...verdicts.values()]), "utf8");
      } catch {
        // ignore
      }
    }
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }

  return { verdicts, warning: lastWarning };
}

export async function analyzeSourceVideoPeakEventsWithGemini(params: {
  videoPath: string;
  videoFile: string;
  durasi: number;
  productName?: string | null;
  productCategory?: string | null;
  folderCache?: string;
  frameMetrics?: FrameVisualMetric[];
  useTemporalVideo?: boolean;
}): Promise<{ events: PeakVisualEvent[]; warning: string | null }> {
  const {
    videoPath,
    videoFile,
    durasi,
    productName,
    productCategory,
    folderCache,
    frameMetrics,
    useTemporalVideo = true,
  } = params;
  if (!isGeminiConfigured() || !fs.existsSync(videoPath)) {
    return { events: [], warning: null };
  }

  let cacheFile: string | null = null;
  let sourceVideoSha256 = "";
  try {
    sourceVideoSha256 = computeFileContentSha256(videoPath, folderCache);
    if (folderCache) {
      // Cache key is strictly based on video BYTE content SHA-256 + schema version
      // so renaming the file, copying to a new batch, or renaming the product NEVER invalidates analysis.
      const key = crypto
        .createHash("sha256")
        .update(`${sourceVideoSha256}:peak_events_${VERSI_CACHE_VISION}`)
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `peak_events_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        // Cache tanpa keadaan/merek kemasan = tidak lengkap: jangan
        // dipakai, analisis ulang sekali pada run ini.
        if (visionCacheLengkap(cached)) {
          return {
            events: (cached as PeakVisualEvent[]).map((ev) => ({
              ...ev,
              source_sha256: ev.source_sha256 || sourceVideoSha256,
              scene_class:
                ev.scene_class || inferCanonicalSceneClassFromLegacy(ev),
            })),
            warning: null,
          };
        }
      }
    }
  } catch {
    cacheFile = null;
  }

  const tmpDir = path.join(
    folderCache || "/tmp",
    `_pk_tmp_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`
  );
  fs.mkdirSync(tmpDir, { recursive: true });
  const sheetPath = path.join(tmpDir, "contact_sheet.jpg");

  try {
    const ai = getGeminiClient();

    // Native Temporal Video pass on compact cached proxy (<7.5MB, <=45s) with seamless fallback to adaptive storyboard sheet
    let mediaParts: Array<Record<string, any>> = [];
    let temporalHeader = "";
    let usedNativeVideo = false;
    if (useTemporalVideo && durasi <= 180) {
      try {
        const proxyPath = await withPromiseTimeout(
          ensureSourceVideoProxy(videoPath, folderCache || tmpDir),
          20_000,
          `membuat proxy temporal (${videoFile})`
        );
        if (proxyPath && fs.existsSync(proxyPath)) {
          const pStat = fs.statSync(proxyPath);
          if (pStat.size > 4096 && pStat.size <= 7_500_000) {
            mediaParts = [
              {
                inlineData: {
                  mimeType: "video/mp4",
                  data: fs.readFileSync(proxyPath).toString("base64"),
                },
              },
            ];
            temporalHeader = `Video temporal utuh "${videoFile}" (durasi ${durasi.toFixed(2)} detik) dilampirkan langsung agar kamu bisa mengamati gerakan nyata, perubahan ekspresi, transisi aksi, dan suasana pencahayaan antar-detik.\n\n`;
            usedNativeVideo = true;
          } else if (durasi > 45) {
            // Chunk long proxy into up to 3 overlapping 35s MP4 parts so long videos keep temporal motion fidelity
            const chunkDur = 35;
            const stride = Math.max(32, (durasi - chunkDur) / 2);
            const chunkStarts = [0, Math.min(durasi - chunkDur, stride)];
            if (durasi > 80) chunkStarts.push(Math.max(0, durasi - chunkDur));
            const uniqueStarts = Array.from(new Set(chunkStarts.map((s) => Number(Math.max(0, s).toFixed(2)))));
            const chunkParts: Array<Record<string, any>> = [];
            const chunkNotes: string[] = [];
            for (let ci = 0; ci < uniqueStarts.length; ci++) {
              const cs = uniqueStarts[ci];
              const chunkOut = path.join(tmpDir, `chunk_${ci}.mp4`);
              await jalankanPerintah(
                "ffmpeg",
                ["-y", "-v", "error", "-ss", cs.toFixed(2), "-i", proxyPath, "-t", String(chunkDur), "-c", "copy", chunkOut],
                undefined,
                { timeoutMs: 8_000 }
              );
              if (fs.existsSync(chunkOut)) {
                const cStat = fs.statSync(chunkOut);
                if (cStat.size > 4096 && cStat.size <= 5_500_000) {
                  chunkParts.push({
                    inlineData: {
                      mimeType: "video/mp4",
                      data: fs.readFileSync(chunkOut).toString("base64"),
                    },
                  });
                  chunkNotes.push(`Bagian #${ci + 1}: ${cs.toFixed(1)}s-${Math.min(durasi, cs + chunkDur).toFixed(1)}s`);
                }
              }
            }
            if (chunkParts.length > 0) {
              mediaParts = chunkParts;
              temporalHeader = `Video temporal "${videoFile}" (durasi ${durasi.toFixed(2)} detik) dilampirkan dalam ${chunkParts.length} segmen berurutan (${chunkNotes.join(", ")}). Gunakan rentang detik asli 0..${durasi.toFixed(2)}s untuk tiap event.\n\n`;
              usedNativeVideo = true;
            }
          }
        }
      } catch {
        usedNativeVideo = false;
      }
    }

    if (!usedNativeVideo) {
      const { samples } = await withPromiseTimeout(
        generateTimestampedStoryboardSheet({
          videoPath,
          durasi,
          outJpgPath: sheetPath,
          maxFrames: 16,
          frameMetrics,
        }),
        25_000,
        `membuat adaptive contact sheet (${videoFile})`
      );
      if (!fs.existsSync(sheetPath) || fs.statSync(sheetPath).size < 400) {
        return { events: [], warning: null };
      }
      const b64 = fs.readFileSync(sheetPath).toString("base64");
      const gridIndexText = samples
        .map((s) => `Tile #${s.index} (baris ${s.row}, kol ${s.col}) = ${s.tSec.toFixed(2)}s`)
        .join(" | ");
      mediaParts = [{ inlineData: { mimeType: "image/jpeg", data: b64 } }];
      temporalHeader =
        `Gambar contact sheet adaptif ini adalah seluruh video "${videoFile}" (durasi total ${durasi.toFixed(2)} detik) disusun kronologis.\n` +
        `Pemetaan waktu tiap kotak: ${gridIndexText}\n\n`;
    }

    const promptText =
      `Kamu adalah Sutradara Video & Editor Storytelling profesional untuk "${productName || "konten video"}" (kategori/tema: ${productCategory || "umum"}).\n` +
      temporalHeader +
      `Tugas: Identifikasi daftar peristiwa visual kronologis (2-6 event utama yang terpisah jelas) dalam video ini beserta momen puncak & atmosfer emosionalnya:\n` +
      `- apex_start, apex_end: rentang detik presisi saat aksi visual/pembuktian/ekspresi terbaik berlangsung (0..${durasi.toFixed(2)}, minimal 0.6s). WAJIB bebas dari momen transisi kosong, panning/geser kamera, atau berjalan mendekati/menjauhi tripod di awal/akhir rekaman.\n` +
      `- apex_peak_t: satu detik paling puncak (instan klimaks tepat saat dampak aksi/ekspresi/demonstrasi produk terjadi ke kamera, antara apex_start dan apex_end).\n` +
      `- EVENT KEMASAN UTUH WAJIB TERPISAH: bila video memuat kemasan utuh bermerek yang baru mau dibuka (pakaian dalam plastik bening berteks merek BESAR + hangtag dipegang tangan, box utuh bermerek, botol/sachet bersegel), buat event tersendiri untuk momen terbungkus itu — apex_start saat kemasan utuh pertama jelas terlihat/dipegang, apex_end sebelum/saat mulai dibuka, apex_peak_t saat teks merek besar + hangtag paling jelas terbaca (BUKAN momen membuka/detail sesudahnya), keadaan_produk terbungkus, unboxing_stage sealed_package, is_packaging_hero true, is_product_in_use false, content_category kemasan, scene_class PRODUK_SOLUSI. Event panjang yang mulai terbungkus lalu membuka/mengeluarkan/detail WAJIB dipecah minimal 2 event (terbungkus awal + membuka/detail berikutnya) dengan keadaan/stage masing-masing; jangan menelan momen terbungkus ke dalam apex membuka/detail.\n` +
      `- kemasan_utuh_mulai, kemasan_utuh_akhir: detik kemasan utuh bermerek pertama jelas terlihat/dipegang dan detik terakhir masih utuh sebelum dibuka, untuk event apa pun yang memuat fase terbungkus (termasuk full_unboxing_sequence/opening_process); isi -1 dan -1 bila tidak ada kemasan utuh.\n` +
      `- is_action_peak: true HANYA untuk 1-2 momen klimaks demonstrasi produk/pemakaian/reaksi paling kuat (JANGAN memilih gerakan berjalan menyalakan/mematikan kamera atau masuk/keluar frame).\n` +
      `- event_label: deskripsi ringkas konkret 3-6 kata bahasa Indonesia.\n` +
      `- content_category: TEPAT SATU dari detail_produk | demo_pemakaian | masalah | hasil | kemasan | broll.\n` +
      `- shot_type: close-up | medium | wide | action.\n` +
      `- human_presence: none | hands_or_fingers_only | half_body | full_body.\n` +
      `- emotion_mood: TEPAT SATU dari hangat | tegang | intim | energik | reflektif | triumphant | netral.\n` +
      `- facial_expression: deskripsi singkat ekspresi wajah / bahasa tubuh (mis. "tersenyum puas", "fokus serius", "lelah frustrasi", atau "tanpa wajah").\n` +
      `- lighting_mood: terang_bersih | hangat_keemasan | dramatis_gelap | natural.\n` +
      `- motion_direction: static | left | right | push_in | pull_out | vertical | erratic.\n` +
      `- has_talking_head: true jika ada orang berbicara langsung menatap kamera.\n` +
      `- has_embedded_text: true jika footage sudah membawa teks besar/watermark bawaan di layar.\n` +
      `- subject_box_x, subject_box_y, subject_box_w, subject_box_h: rasio 0.0-1.0 kotak subjek utama.\n` +
      `- visible_text_ocr: daftar 0-8 tulisan merek, varian, label kemasan, atau name tag yang benar-benar terbaca jelas di layar.\n` +
      `- brand_visibility_score: angka 0.0-1.0 seberapa jelas & fokus merek/label/kemasan utuh tampak di frame (>=0.7 jika terbaca jelas).\n` +
      `- is_packaging_hero: true HANYA jika momen menampakkan KEMASAN produk utuh (plastik transparan berisi produk terlipat berlabel merek, box/kotak bersegel, botol/sachet bersegel) atau label kemasan terbaca jelas; false jika produk sudah dipakai/dikenakan model walau merek/nametag terbaca jelas — skor merek tinggi saja bukan kemasan hero.\n` +
      `- brand_focus_box_x, brand_focus_box_y, brand_focus_box_w, brand_focus_box_h: rasio 0.0-1.0 posisi label/kemasan/name tag di frame (isi 0 jika tidak ada).\n` +
      PROMPT_KEADAAN_PRODUK +
      `- fit_roles: 1-3 kecocokan peran (opening, detail_bahan, demo_pemakaian, before_problem, after_result, produk_hero, emotional_broll, closing).\n` +
      `- polarity: TEPAT SATU dari problem | process | payoff | neutral (problem=kondisi kusam/keluhan/before, process=sedang dioles/dipakai/uji/tekstur, payoff=hasil cerah/senyum puas/kemasan hero).\n` +
      `- visible_actions: 0-5 kata kerja aksi nyata yang terlihat (mis. ["memegang_kemasan_utuh", "mau_membuka_kemasan", "membuka_plastik", "mengoles", "menekan", "tersenyum"]).\n` +
      `- visible_objects: 1-5 benda/subjek fisik yang jelas tampak; kemasan plastik bening/hangtag/tangan yang terlihat WAJIB disebut (mis. ["kemasan_plastik_bening", "hangtag", "tangan", "celana_terlipat"]).\n` +
      `- anti_match_tags: 0-4 tag konteks yang SALAH jika dipasangkan dengan klip ini (mis. ["masalah_jerawat", "kulit_kusam"] untuk klip senyum glowing; atau ["hasil_akhir", "senyum_puas"] untuk klip masalah).\n` +
      `- affiliate_pillar: TEPAT SATU dari hook | solusi_produk | penjelasan_produk | penutup:\n` +
      `  * hook: visual kuat, dinamis/unik/mengejutkan/kontras yang menghentikan scroll.\n` +
      `  * solusi_produk: momen unboxing/pembukaan produk (produk masih terbungkus -> proses dibuka -> produk & identitas merek/label terlihat pertama kali).\n` +
      `  * penjelasan_produk: close-up detail bagian penting (tekstur bahan, jahitan, kekuatan material, komponen) atau demo fungsi.\n` +
      `  * penutup: closing yang menampilkan produk saat digunakan ATAU pilihan warna/varian yang tersedia, atau hero shot siap beli.\n` +
      `- activity_phase: TEPAT SATU dari entry_approach | active_process | climax_peak | exit_winddown:\n` +
      `  * entry_approach: model mulai masuk ke frame, mendekati kamera, mengambil produk, atau bersiap menunjukkannya ke audiens (PRIORITAS).\n` +
      `  * active_process: demonstrasi, unboxing, pemakaian, atau penjelasan sedang berlangsung aktif.\n` +
      `  * climax_peak: momen puncak aksi/reaksi/reveal paling kuat.\n` +
      `  * exit_winddown: model sedang meninggalkan frame, berjalan menjauh, menaruh kembali produk karena selesai, atau hendak mematikan kamera (WAJIB usable=false).\n` +
      `- unboxing_stage: TEPAT SATU dari sealed_package | opening_process | product_reveal | full_unboxing_sequence | none (terbungkus -> proses dibuka -> produk & merek terlihat pertama kali).\n` +
      `- is_scroll_stopper: true jika segmen punya aksi mengejutkan/kuat (ekspresi kaget/keluhan, before-after mencolok, model masuk frame langsung beraksi, atau gerakan cepat kontras) yang efektif menghentikan scrolling di 1.5-2 detik awal.\n` +
      `- scroll_stop_score: angka 0.0-1.0 kekuatan daya henti scroll pada 1.5 detik pertama (0.8-1.0 jika sangat kuat).\n` +
      `- scroll_stop_reason: alasan singkat mengapa momen ini cocok sebagai scroll-stopper (atau string kosong).\n` +
      `- is_unboxing_reveal: true jika menampakkan adegan membuka kemasan/reveal produk sebagai solusi.\n` +
      `- is_packing_hero: true jika menampakkan hero shot produk rapi/siap dibeli atau pengemasan menarik untuk penutup.\n` +
      `- is_product_in_use: true HANYA jika produk sedang dipakai/dikenakan/diperagakan secara nyata; false eksplisit bila masih terbungkus/baru dibuka/dikeluarkan/detail (jangan dikosongkan).\n` +
      `- has_color_variants: true jika menampilkan pilihan warna, variasi, atau beberapa varian produk sekaligus.\n` +
      `- macro_detail_quality: angka 0.0-1.0 kejelasan tekstur/jahitan/detail fisik produk.\n` +
      `- visible_parts: daftar 0-6 bagian spesifik produk yang terlihat jelas; teks merek besar pada plastik dan hangtag WAJIB disebut bila terlihat (mis. ["teks_merek_besar_pada_plastik", "hangtag", "jahitan", "tekstur_kain", "label_merek"]).\n` +
      `- visual_tags: 4-10 kata kunci objek, aksi, emosi, suasana, dan sinonim bahasa Indonesia.\n` +
      `- has_product_visible: boolean true jika produk/kemasan/bahan tampak nyata di segmen ini, false jika produk tidak terlihat.\n` +
      `- has_meaningful_activity: boolean true jika ada demonstrasi, pemakaian, ekspresi, peragaan, atau sorotan produk bermakna; false jika hanya ruangan/latar/meja kosong, momen transisi kosong, diam menunggu tanpa aksi, atau berjalan ke kamera.\n` +
      `- empty_moment_type: TEPAT SATU dari "none" | "empty_background" | "empty_transition" | "camera_setup_walk" | "idle_waiting" | "blur_black_blocked".\n` +
      `- scene_class: WAJIB TEPAT SATU dari 5 kelas kanonis: HOOK | PRODUK_SOLUSI | DETAIL | CTA | BUANG:\n` +
      `  * HOOK: visual penarik perhatian kuat (scroll-stopper, ekspresi/masalah kontras, before-after, aksi dinamis).\n` +
      `  * PRODUK_SOLUSI: produk baru dibuka/unboxing/reveal atau produk utuh dengan merek/label terlihat jelas.\n` +
      `  * DETAIL: close-up/macro detail fisik (tekstur bahan, jahitan, fitur, tombol, komponen, cara pakai jarak dekat).\n` +
      `  * CTA: kondisi terbaik produk (dipakai nyaman, hero shot rapi siap beli, atau pilihan warna/ukuran/varian).\n` +
      `  * BUANG: transisi kosong, jalan menyalakan/mematikan kamera, ruangan kosong tanpa produk, blur parah, gelap, watermark berat.\n` +
      `- discard_reason: jika scene_class=BUANG wajib isi salah satu: camera_setup | walking_away | blurry | dark | no_product | transition_blank | watermark_heavy (selain itu "").\n` +
      `- product_visibility: clear | partial | none.\n` +
      `- brand_visibility: clear | partial | none.\n` +
      `- confidence: angka 0.0-1.0 tingkat keyakinan klasifikasi scene_class.\n` +
      `- usable: WAJIB true untuk close-up/makro produk fisik, permukaan bahan, tekstur, ubin/keramik/tile/granit, motif, jahitan, atau detail produk yang TAJAM (meskipun statis, tanpa orang, dan tanpa teks). WAJIB false jika tidak ada produk DAN tidak ada aktivitas, momen transisi kosong/whip-pan/geser kamera, blur parah, gelap total, kamar/ruangan/meja/latar kosong tanpa objek produk, jari menutup lensa, ATAU gerakan berjalan menyalakan/mematikan kamera.\n` +
      `- unusable_reason: alasan singkat jika usable=false (mis. "jalan nyalakan/matikan kamera", "latar kosong tanpa produk", "blur", "gelap").\n` +
      `- quality_score: 1-100.`;

    const response = await withPromiseTimeout(
      ai.models.generateContent({
        model: CLIPCUT_DIRECTOR_MODEL,
        contents: {
          parts: [...mediaParts, { text: promptText }],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                apex_start: { type: Type.NUMBER },
                apex_end: { type: Type.NUMBER },
                apex_peak_t: { type: Type.NUMBER },
                kemasan_utuh_mulai: { type: Type.NUMBER },
                kemasan_utuh_akhir: { type: Type.NUMBER },
                is_action_peak: { type: Type.BOOLEAN },
                event_label: { type: Type.STRING },
                content_category: { type: Type.STRING },
                shot_type: { type: Type.STRING },
                human_presence: { type: Type.STRING },
                emotion_mood: { type: Type.STRING },
                facial_expression: { type: Type.STRING },
                lighting_mood: { type: Type.STRING },
                motion_direction: { type: Type.STRING },
                has_talking_head: { type: Type.BOOLEAN },
                has_embedded_text: { type: Type.BOOLEAN },
                subject_box_x: { type: Type.NUMBER },
                subject_box_y: { type: Type.NUMBER },
                subject_box_w: { type: Type.NUMBER },
                subject_box_h: { type: Type.NUMBER },
                visible_text_ocr: { type: Type.ARRAY, items: { type: Type.STRING } },
                brand_visibility_score: { type: Type.NUMBER },
                is_packaging_hero: { type: Type.BOOLEAN },
                brand_focus_box_x: { type: Type.NUMBER },
                brand_focus_box_y: { type: Type.NUMBER },
                brand_focus_box_w: { type: Type.NUMBER },
                brand_focus_box_h: { type: Type.NUMBER },
                keadaan_produk: { type: Type.STRING },
                keadaan_produk_keyakinan: { type: Type.NUMBER },
                merek_terbaca: { type: Type.STRING },
                warna_dominan_produk: { type: Type.STRING },
                varian_label: { type: Type.STRING },
                fit_roles: { type: Type.ARRAY, items: { type: Type.STRING } },
                polarity: { type: Type.STRING },
                visible_actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                visible_objects: { type: Type.ARRAY, items: { type: Type.STRING } },
                anti_match_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                affiliate_pillar: { type: Type.STRING },
                is_scroll_stopper: { type: Type.BOOLEAN },
                scroll_stop_score: { type: Type.NUMBER },
                scroll_stop_reason: { type: Type.STRING },
                visible_parts: { type: Type.ARRAY, items: { type: Type.STRING } },
                is_unboxing_reveal: { type: Type.BOOLEAN },
                is_packing_hero: { type: Type.BOOLEAN },
                is_product_in_use: { type: Type.BOOLEAN },
                has_color_variants: { type: Type.BOOLEAN },
                activity_phase: { type: Type.STRING },
                unboxing_stage: { type: Type.STRING },
                macro_detail_quality: { type: Type.NUMBER },
                visual_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                label_bukti_visual: { type: Type.ARRAY, items: { type: Type.STRING } },
                has_product_visible: { type: Type.BOOLEAN },
                has_meaningful_activity: { type: Type.BOOLEAN },
                empty_moment_type: { type: Type.STRING },
                usable: { type: Type.BOOLEAN },
                unusable_reason: { type: Type.STRING },
                quality_score: { type: Type.INTEGER },
                scene_class: { type: Type.STRING },
                discard_reason: { type: Type.STRING },
                product_visibility: { type: Type.STRING },
                brand_visibility: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
              },
              required: [
                "apex_start",
                "apex_end",
                "kemasan_utuh_mulai",
                "kemasan_utuh_akhir",
                "is_action_peak",
                "event_label",
                "content_category",
                "shot_type",
                "human_presence",
                "emotion_mood",
                "fit_roles",
                "visual_tags",
                "visible_text_ocr",
                "brand_visibility_score",
                "is_packaging_hero",
                "keadaan_produk",
                "keadaan_produk_keyakinan",
                "merek_terbaca",
                "unboxing_stage",
                "is_unboxing_reveal",
                "label_bukti_visual",
                "has_product_visible",
                "has_meaningful_activity",
                "empty_moment_type",
                "scene_class",
                "usable",
                "quality_score",
              ],
            },
          },
        },
      }),
      40_000,
      `analisis momen puncak AI (${videoFile})`
    );

    const parsed = JSON.parse((response.text ?? "[]").trim());
    if (!Array.isArray(parsed) || !parsed.length) {
      return { events: [], warning: null };
    }

    const validCats = new Set([
      "detail_produk",
      "demo_pemakaian",
      "masalah",
      "hasil",
      "kemasan",
      "broll",
    ]);
    const validMoods = new Set(["hangat", "tegang", "intim", "energik", "reflektif", "triumphant", "netral"]);
    const validDirs = new Set(["static", "left", "right", "push_in", "pull_out", "vertical", "erratic"]);
    const validPillars = new Set(["hook", "solusi_produk", "penjelasan_produk", "penutup"]);

    const events: PeakVisualEvent[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const row = parsed[i];
      let a = Number(row?.apex_start ?? 0);
      let b = Number(row?.apex_end ?? a + 1.2);
      if (!Number.isFinite(a)) a = 0;
      if (!Number.isFinite(b)) b = a + 1.2;
      a = Math.max(0, Math.min(Math.max(0, durasi - 0.5), a));
      b = Math.max(a + 0.5, Math.min(durasi, b));
      let peakT = Number(row?.apex_peak_t);
      if (!Number.isFinite(peakT)) peakT = (a + b) * 0.5;
      peakT = Math.max(a, Math.min(b, peakT));

      const kemasanMulaiRaw = Number(row?.kemasan_utuh_mulai);
      const kemasanAkhirRaw = Number(row?.kemasan_utuh_akhir);
      const kemasan_utuh_mulai =
        Number.isFinite(kemasanMulaiRaw) && kemasanMulaiRaw >= 0
          ? Number(Math.max(0, Math.min(durasi, kemasanMulaiRaw)).toFixed(3))
          : null;
      const kemasan_utuh_akhir =
        kemasan_utuh_mulai != null &&
        Number.isFinite(kemasanAkhirRaw) &&
        kemasanAkhirRaw > kemasan_utuh_mulai
          ? Number(Math.max(kemasan_utuh_mulai, Math.min(durasi, kemasanAkhirRaw)).toFixed(3))
          : null;
      const preRoll = Math.max(0, Number((a - 0.32).toFixed(3)));
      const humanPresence = normalizeHumanPresence(row?.human_presence);
      const catRaw = String(row?.content_category || "broll").trim().toLowerCase();
      let content_category = (
        validCats.has(catRaw) ? catRaw : "broll"
      ) as PeakVisualEvent["content_category"];
      if (
        (humanPresence === "half_body" || humanPresence === "full_body") &&
        (content_category === "detail_produk" || content_category === "broll")
      ) {
        content_category = "demo_pemakaian";
      }
      const shotRaw = String(row?.shot_type || "medium").trim().toLowerCase();
      const shot_type = (
        ["close-up", "medium", "wide", "action"].includes(shotRaw) ? shotRaw : "medium"
      ) as PeakVisualEvent["shot_type"];
      const moodRaw = String(row?.emotion_mood || "netral").trim().toLowerCase();
      const emotion_mood = (validMoods.has(moodRaw) ? moodRaw : "netral") as EmotionMood;
      const dirRaw = String(row?.motion_direction || "static").trim().toLowerCase();
      const motion_direction = (validDirs.has(dirRaw) ? dirRaw : "static") as MotionDirection;

      const bx = Number(row?.subject_box_x);
      const by = Number(row?.subject_box_y);
      const bw = Number(row?.subject_box_w);
      const bh = Number(row?.subject_box_h);
      const hasBox =
        Number.isFinite(bx) &&
        Number.isFinite(by) &&
        Number.isFinite(bw) &&
        Number.isFinite(bh) &&
        bw > 0.05 &&
        bh > 0.05;
      const subject_box = hasBox
        ? {
            x: Number(Math.max(0.02, Math.min(0.9, bx)).toFixed(3)),
            y: Number(Math.max(0.02, Math.min(0.9, by)).toFixed(3)),
            w: Number(Math.max(0.1, Math.min(0.95, bw)).toFixed(3)),
            h: Number(Math.max(0.1, Math.min(0.95, bh)).toFixed(3)),
          }
        : undefined;

      const visible_text_ocr = Array.isArray(row?.visible_text_ocr)
        ? row.visible_text_ocr.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 8)
        : [];
      const rawBrandScore = Number(row?.brand_visibility_score ?? 0);
      const brand_visibility_score = Number.isFinite(rawBrandScore)
        ? Number(Math.max(0, Math.min(1, rawBrandScore)).toFixed(3))
        : 0;
      const bfx = Number(row?.brand_focus_box_x);
      const bfy = Number(row?.brand_focus_box_y);
      const bfw = Number(row?.brand_focus_box_w);
      const bfh = Number(row?.brand_focus_box_h);
      const hasBrandBox =
        Number.isFinite(bfx) &&
        Number.isFinite(bfy) &&
        Number.isFinite(bfw) &&
        Number.isFinite(bfh) &&
        bfw > 0.04 &&
        bfh > 0.04;
      const brand_focus_box = hasBrandBox
        ? {
            x: Number(Math.max(0.01, Math.min(0.94, bfx)).toFixed(3)),
            y: Number(Math.max(0.01, Math.min(0.94, bfy)).toFixed(3)),
            w: Number(Math.max(0.05, Math.min(0.98, bfw)).toFixed(3)),
            h: Number(Math.max(0.05, Math.min(0.98, bfh)).toFixed(3)),
          }
        : undefined;

      const rawPolarity = String(row?.polarity || "").trim().toLowerCase();
      const polarity = (
        ["problem", "process", "payoff", "neutral"].includes(rawPolarity)
          ? rawPolarity
          : content_category === "masalah"
            ? "problem"
            : content_category === "hasil"
              ? "payoff"
              : content_category === "demo_pemakaian" || content_category === "detail_produk"
                ? "process"
                : "neutral"
      ) as PeakVisualEvent["polarity"];
      const visible_actions = Array.isArray(row?.visible_actions)
        ? row.visible_actions.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6)
        : [];
      const visible_objects = Array.isArray(row?.visible_objects)
        ? row.visible_objects.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6)
        : [];
      const anti_match_tags = Array.isArray(row?.anti_match_tags)
        ? row.anti_match_tags.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 5)
        : [];

      const rawPillar = String(row?.affiliate_pillar || "").trim().toLowerCase();
      const affiliate_pillar = (
        validPillars.has(rawPillar)
          ? rawPillar
          : row?.is_scroll_stopper
            ? "hook"
            : row?.is_unboxing_reveal || row?.is_packaging_hero || content_category === "kemasan"
              ? "solusi_produk"
              : row?.is_packing_hero || content_category === "hasil"
                ? "penutup"
                : "penjelasan_produk"
      ) as PeakVisualEvent["affiliate_pillar"];
      const macroRaw = Number(row?.macro_detail_quality);
      const macro_detail_quality = Number.isFinite(macroRaw)
        ? Number(Math.max(0, Math.min(1, macroRaw)).toFixed(3))
        : undefined;
      const scrollStopScoreRaw = Number(row?.scroll_stop_score);
      const scroll_stop_score = Number.isFinite(scrollStopScoreRaw)
        ? Number(Math.max(0, Math.min(1, scrollStopScoreRaw)).toFixed(3))
        : undefined;
      const visible_parts = Array.isArray(row?.visible_parts)
        ? row.visible_parts.map((p: unknown) => String(p).trim().toLowerCase()).filter(Boolean).slice(0, 6)
        : [];

      const eventLabelStr = String(row?.event_label || "").trim().slice(0, 96) || "momen visual";
      const hasProductVisible =
        typeof row?.has_product_visible === "boolean" ? row.has_product_visible : undefined;
      const hasMeaningfulActivity =
        typeof row?.has_meaningful_activity === "boolean" ? row.has_meaningful_activity : undefined;
      const emptyMomentType = normalizeEmptyMomentType(row?.empty_moment_type);
      const activityPhase = normalizeActivityTemporalPhase(row?.activity_phase);
      const unboxingStage = normalizeUnboxingStage(row?.unboxing_stage);
      const pkgHero = tentukanPackagingHero({
        flagEksplisit:
          typeof row?.is_packaging_hero === "boolean"
            ? row.is_packaging_hero
            : null,
        brandVisibilityScore: brand_visibility_score,
        contentCategory: content_category,
        keadaanProduk: row?.keadaan_produk,
        unboxingStage,
        isUnboxingReveal: row?.is_unboxing_reveal === true,
        teksBukti: [
          eventLabelStr,
          ...visible_objects,
          ...visible_parts,
          ...(Array.isArray(row?.visual_tags) ? row.visual_tags : []),
        ],
      });
      const isPkgHero = pkgHero === true;
      const usabilityVerdict = evaluateVisualMomentUsability({
        usable: row?.usable !== false,
        empty_moment_type: emptyMomentType,
        has_product_visible: hasProductVisible,
        has_meaningful_activity: hasMeaningfulActivity,
        human_presence: humanPresence,
        is_packaging_hero: isPkgHero,
        brand_visibility_score,
        visible_text_ocr,
        macro_detail_quality,
        event_label: eventLabelStr,
        unusable_reason: typeof row?.unusable_reason === "string" ? row.unusable_reason : null,
        activity_phase: activityPhase,
      });

      events.push({
        event_id: i + 1,
        apex_start: Number(a.toFixed(3)),
        apex_end: Number(b.toFixed(3)),
        apex_peak_t: Number(peakT.toFixed(3)),
        pre_roll_start: preRoll,
        is_action_peak: Boolean(row?.is_action_peak) && usabilityVerdict.usable,
        event_label: eventLabelStr,
        content_category,
        shot_type,
        human_presence: humanPresence,
        emotion_mood,
        ...(row?.facial_expression ? { facial_expression: String(row.facial_expression).trim().slice(0, 64) } : {}),
        ...(row?.lighting_mood ? { lighting_mood: String(row.lighting_mood).trim().slice(0, 40) } : {}),
        motion_direction,
        ...(typeof row?.has_talking_head === "boolean" ? { has_talking_head: row.has_talking_head } : {}),
        ...(typeof row?.has_embedded_text === "boolean" ? { has_embedded_text: row.has_embedded_text } : {}),
        ...(subject_box ? { subject_box } : {}),
        ...(visible_text_ocr.length ? { visible_text_ocr } : {}),
        ...(brand_visibility_score > 0 ? { brand_visibility_score } : {}),
        // False eksplisit dipertahankan, bukan dibuang.
        ...(pkgHero !== undefined ? { is_packaging_hero: pkgHero } : {}),
        ...(brand_focus_box ? { brand_focus_box } : {}),
        ...parseKeadaanMerekVision(row),
        polarity,
        ...(visible_actions.length ? { visible_actions } : {}),
        ...(visible_objects.length ? { visible_objects } : {}),
        ...(anti_match_tags.length ? { anti_match_tags } : {}),
        affiliate_pillar,
        ...(row?.is_scroll_stopper === true && usabilityVerdict.usable ? { is_scroll_stopper: true } : {}),
        ...(scroll_stop_score !== undefined ? { scroll_stop_score } : {}),
        ...(row?.scroll_stop_reason ? { scroll_stop_reason: String(row.scroll_stop_reason).trim().slice(0, 96) } : {}),
        ...(visible_parts.length ? { visible_parts } : {}),
        // Gelombang 12: false eksplisit dipertahankan (terutama
        // is_product_in_use=false pada kemasan utuh) agar tidak kalah
        // warisan OR unit dasar di pipeline.
        ...(typeof row?.is_unboxing_reveal === "boolean"
          ? { is_unboxing_reveal: row.is_unboxing_reveal }
          : {}),
        ...(typeof row?.is_packing_hero === "boolean"
          ? { is_packing_hero: row.is_packing_hero }
          : {}),
        ...(typeof row?.is_product_in_use === "boolean"
          ? { is_product_in_use: row.is_product_in_use }
          : {}),
        ...(typeof row?.has_color_variants === "boolean"
          ? { has_color_variants: row.has_color_variants }
          : {}),
        ...(activityPhase !== "unknown" ? { activity_phase: activityPhase } : {}),
        unboxing_stage: unboxingStage,
        kemasan_utuh_mulai,
        kemasan_utuh_akhir,
        ...(macro_detail_quality !== undefined ? { macro_detail_quality } : {}),
        ...(hasProductVisible !== undefined ? { has_product_visible: hasProductVisible } : {}),
        ...(hasMeaningfulActivity !== undefined ? { has_meaningful_activity: hasMeaningfulActivity } : {}),
        empty_moment_type: usabilityVerdict.emptyType,
        fit_roles: Array.isArray(row?.fit_roles)
          ? row.fit_roles.map((r: unknown) => String(r).trim()).filter(Boolean).slice(0, 5)
          : [],
        visual_tags: Array.isArray(row?.visual_tags)
          ? row.visual_tags.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 10)
          : [],
        // Selalu ada (boleh kosong) agar cache v11 terbedakan.
        label_bukti_visual: normalisasiLabelBuktiVisual(row?.label_bukti_visual),
        usable: usabilityVerdict.usable && normalizeCanonicalSceneClass(row?.scene_class) !== "BUANG",
        quality_score: Math.max(1, Math.min(100, Math.round(Number(row?.quality_score ?? 75)))),
        ...(usabilityVerdict.reason ? { unusable_reason: usabilityVerdict.reason.slice(0, 96) } : {}),
        scene_class:
          !usabilityVerdict.usable
            ? "BUANG"
            : normalizeCanonicalSceneClass(row?.scene_class) ||
              inferCanonicalSceneClassFromLegacy({
                usable: usabilityVerdict.usable,
                empty_moment_type: usabilityVerdict.emptyType,
                is_scroll_stopper: row?.is_scroll_stopper === true,
                is_unboxing_reveal: row?.is_unboxing_reveal === true,
                is_packaging_hero: isPkgHero,
                is_packing_hero: row?.is_packing_hero === true,
                is_product_in_use: row?.is_product_in_use === true,
                has_color_variants: row?.has_color_variants === true,
                affiliate_pillar,
                content_category,
                shot_type,
                brand_visibility_score,
              }),
        ...(row?.discard_reason ? { discard_reason: String(row.discard_reason).trim().slice(0, 48) } : {}),
        ...(row?.product_visibility === "clear" || row?.product_visibility === "partial" || row?.product_visibility === "none"
          ? { product_visibility: row.product_visibility }
          : { product_visibility: hasProductVisible === false ? "none" : "clear" }),
        ...(row?.brand_visibility === "clear" || row?.brand_visibility === "partial" || row?.brand_visibility === "none"
          ? { brand_visibility: row.brand_visibility }
          : { brand_visibility: brand_visibility_score >= 0.65 ? "clear" : brand_visibility_score >= 0.25 ? "partial" : "none" }),
        ...(Number.isFinite(Number(row?.confidence))
          ? { confidence: Number(Math.max(0, Math.min(1, Number(row.confidence))).toFixed(3)) }
          : {}),
        ...(sourceVideoSha256 ? { source_sha256: sourceVideoSha256 } : {}),
        ...(row?.has_color_variants === true
          ? { variant_cue: { has_color_variants: true } }
          : {}),
      });
    }

    // Hasil tetap tidak lengkap diterima run ini tetapi tidak di-cache
    // (run berikutnya mencoba analisis lagi; tidak loop dalam run ini).
    if (cacheFile && events.length > 0 && visionCacheLengkap(events)) {
      try {
        fs.writeFileSync(cacheFile, JSON.stringify(events), "utf8");
      } catch {
        // ignore cache write failure
      }
    }
    return { events, warning: null };
  } catch (err) {
    return { events: [], warning: formatGeminiError(err) };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

export function cosineSimilarity(a?: number[] | null, b?: number[] | null): number {
  if (!a || !b || !a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  if (na <= 1e-12 || nb <= 1e-12) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export async function computeTextEmbeddingsWithGemini(
  texts: string[],
  folderCache?: string
): Promise<number[][] | null> {
  if (!isGeminiConfigured() || !texts.length) return null;

  const cleaned = texts.map((t) => String(t || "").trim().slice(0, 600));
  const results: Array<number[] | null> = new Array(cleaned.length).fill(null);
  const missingIndices: number[] = [];
  const cachePaths: Array<string | null> = new Array(cleaned.length).fill(null);

  if (folderCache) {
    try {
      fs.mkdirSync(folderCache, { recursive: true });
    } catch {
      // ignore cache dir failure
    }
  }

  for (let i = 0; i < cleaned.length; i++) {
    const txt = cleaned[i];
    if (!txt) {
      results[i] = [];
      continue;
    }
    if (folderCache) {
      const hash = crypto
        .createHash("sha256")
        .update(`embed_v1:${txt}`)
        .digest("hex")
        .slice(0, 20);
      const cp = path.join(folderCache, `emb_${hash}.json`);
      cachePaths[i] = cp;
      try {
        if (fs.existsSync(cp)) {
          const parsed = JSON.parse(fs.readFileSync(cp, "utf8"));
          if (Array.isArray(parsed) && parsed.length > 0) {
            results[i] = parsed;
            continue;
          }
        }
      } catch {
        // ignore invalid cache
      }
    }
    missingIndices.push(i);
  }

  if (missingIndices.length > 0) {
    try {
      const ai = getGeminiClient();
      const BATCH_SIZE = 32;
      for (let off = 0; off < missingIndices.length; off += BATCH_SIZE) {
        const batchIdx = missingIndices.slice(off, off + BATCH_SIZE);
        const batchTexts = batchIdx.map((idx) => cleaned[idx]);
        const res = await withPromiseTimeout(
          ai.models.embedContent({
            model: CLIPCUT_EMBEDDING_MODEL,
            contents: batchTexts,
          }),
          15_000,
          "embedding semantik teks/visual"
        );
        const embs = res.embeddings || [];
        for (let j = 0; j < batchIdx.length; j++) {
          const idx = batchIdx[j];
          const vec = Array.isArray(embs[j]?.values) ? (embs[j].values as number[]) : [];
          results[idx] = vec;
          const cp = cachePaths[idx];
          if (cp && vec.length > 0) {
            try {
              fs.writeFileSync(cp, JSON.stringify(vec), "utf8");
            } catch {
              // ignore cache write failure
            }
          }
        }
      }
    } catch {
      // Fall back gracefully to whatever vectors we already cached or null if none
    }
  }

  const anyValid = results.some((v) => Array.isArray(v) && v.length > 0);
  if (!anyValid) return null;
  return results.map((v) => v || []);
}

export interface HolisticSlotInput {
  slotIdx: number;
  peran: string;
  teks: string;
  arahan: string;
  anchorType?: string;
  requiredShotType?: string;
  requiredUnboxingStage?: string;
  targetEmotion?: string;
  targetEnergy?: string;
  overlayText?: string;
  requiredProof?: string;
}

export interface HolisticCandidateInput {
  unit: number;
  video: number;
  summary: string;
  shot: string;
  category: string;
  score: number;
}

export async function rerankStoryboardWithGemini(params: {
  slots: HolisticSlotInput[];
  candidatesPerSlot: HolisticCandidateInput[][];
  productName?: string | null;
  folderCache?: string;
  contactStripBase64?: string | null;
  tileMappingText?: string | null;
}): Promise<Map<string, number>> {
  const bonuses = new Map<string, number>();
  const { slots, candidatesPerSlot, productName, folderCache, contactStripBase64, tileMappingText } = params;
  if (!isGeminiConfigured() || !slots.length || candidatesPerSlot.length !== slots.length) {
    return bonuses;
  }

  const compactPayload = slots.map((s, idx) => ({
    slot_idx: s.slotIdx,
    anchor: s.anchorType || "PENDUKUNG",
    peran: s.peran,
    narasi: s.teks.slice(0, 140),
    arahan: s.arahan.slice(0, 140),
    ...(s.requiredShotType ? { target_shot: s.requiredShotType } : {}),
    ...(s.requiredUnboxingStage ? { unboxing_stage: s.requiredUnboxingStage } : {}),
    ...(s.targetEmotion ? { target_emotion: s.targetEmotion } : {}),
    ...(s.targetEnergy ? { target_energy: s.targetEnergy } : {}),
    ...(s.overlayText ? { overlay_text: s.overlayText.slice(0, 60) } : {}),
    ...(s.requiredProof ? { required_proof: s.requiredProof.slice(0, 100) } : {}),
    kandidat: (candidatesPerSlot[idx] || []).slice(0, 4).map((c) => ({
      unit: c.unit,
      video: c.video,
      shot: c.shot,
      kategori: c.category,
      visual: c.summary.slice(0, 110),
      skor_awal: Number(c.score.toFixed(3)),
    })),
  }));

  let cacheFile: string | null = null;
  if (folderCache) {
    try {
      fs.mkdirSync(folderCache, { recursive: true });
      const stripSig = contactStripBase64 ? crypto.createHash("sha1").update(contactStripBase64.slice(0, 2048)).digest("hex").slice(0, 10) : "noimg";
      const key = crypto
        .createHash("sha256")
        .update(`director_rerank_v4_stage4sync:${productName || ""}:${stripSig}:${JSON.stringify(compactPayload)}`)
        .digest("hex")
        .slice(0, 20);
      cacheFile = path.join(folderCache, `rerank_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (Array.isArray(cached)) {
          for (const row of cached) {
            const sIdx = Number(row?.slot_idx);
            const uId = Number(row?.unit);
            const delta = Number(row?.delta);
            if (Number.isFinite(sIdx) && Number.isFinite(uId) && Number.isFinite(delta)) {
              bonuses.set(`${sIdx}:${uId}`, Math.max(-0.65, Math.min(0.75, delta)));
            }
          }
          return bonuses;
        }
      }
    } catch {
      cacheFile = null;
    }
  }

  if (isGeminiRateLimitCoolingDown()) {
    return bonuses;
  }

  try {
    const ai = getGeminiClient();
    const stripNote = contactStripBase64
      ? `\nGambar contact strip terlampir menampilkan 3 frame per kandidat urutan #1 (strip horizontal: AWAL - TENGAH - AKHIR tiap kotak): ${tileMappingText || "sesuai slot_idx 0..N"}.\n` +
        `PERIKSA KETIGA FRAME (AWAL, TENGAH, AKHIR) DI CONTACT STRIP: Jika SALAH SATU frame kandidat teratas terlihat kosong (tembok/meja/lantai), blur/gelap, transisi kosong tanpa produk/model, atau objek/aksi di gambar TIDAK MEMBUKTIKAN klaim narasi slot tersebut, BERI penalti delta negatif (-0.30..-0.42) pada kandidat teratas dan beri delta positif (+0.28..+0.42) pada kandidat lain yang deskripsinya lebih membuktikan narasi & menampilkan produk jelas sepanjang klip!\n`
      : "";
    const prompt =
      `Kamu adalah Kepala Sutradara & Video Director editing iklan profesional untuk produk "${productName || "produk"}".\n` +
      `Berikut urutan slot cerita video (dari Hook sampai CTA) beserta top kandidat klip visual per slot:\n` +
      `${JSON.stringify(compactPayload)}\n${stripNote}\n` +
      `Evaluasi kesesuaian visual-dengan-narasi sebagai PENGAMBIL KEPUTUSAN UTAMA:\n` +
      `- WAJIB patuhi urutan kronologis 4 Bagian Panduan Visual:\n` +
      `  (1) HOOK: visual paling menarik/dinamis untuk menghentikan scroll (scroll-stopper).\n` +
      `  (2) SOLUSI_PRODUK (Informasi produk sebagai solusi): momen pertama produk mau dibuka/unboxing — masih terbungkus kemasan, ada label atau identitas merek yang jelas.\n` +
      `  (3) DETAIL_PRODUK (Detail fitur & manfaat): shot jarak dekat/close-up bagian detail, tekstur, bahan, jahitan, fungsi, dan manfaat nyata.\n` +
      `  (4) CTA (Call to Action): produk atau model dalam keadaan terbaik — sedang dipakai dengan nyaman, siap dikemas, atau menampilkan banyak pilihan warna/ukuran/varian.\n` +
      `- Patuhi panduan Tahap 4 bila tersedia pada slot (target_shot, unboxing_stage, target_emotion, target_energy, required_proof, overlay_text) sehingga klip terpilih selaras secara visual, jenis bidikan, energi gerak, dan nuansa emosi dengan narasi VO.\n` +
      `- Berikan delta (-0.42 sampai +0.42): beri +0.28..+0.42 pada kandidat yang paling tepat membuktikan narasi & tahap Panduan Visual tersebut, dan -0.30..-0.42 pada kandidat yang meleset, tidak menampilkan produk, pasif, transisi kosong, atau melompat mundur secara kronologis.\n` +
      `- Prioritaskan urutan cerita kronologis yang mengalir alami dan nol adegan kosong/tanpa produk (kepatuhan video affiliate).`;

    const contents = contactStripBase64
      ? {
          parts: [
            { inlineData: { mimeType: "image/jpeg", data: contactStripBase64 } },
            { text: prompt },
          ],
        }
      : prompt;

    const response = await withPromiseTimeout(
      ai.models.generateContent({
        model: CLIPCUT_DIRECTOR_MODEL,
        contents,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                slot_idx: { type: Type.INTEGER },
                unit: { type: Type.INTEGER },
                delta: { type: Type.NUMBER },
              },
              required: ["slot_idx", "unit", "delta"],
            },
          },
        },
      }),
      22_000,
      "rerank storyboard AI"
    );

    const parsed = JSON.parse((response.text ?? "[]").trim());
    if (Array.isArray(parsed)) {
      const normalizedRows: Array<{ slot_idx: number; unit: number; delta: number }> = [];
      for (const row of parsed) {
        const sIdx = Number(row?.slot_idx);
        const uId = Number(row?.unit);
        const rawDelta = Number(row?.delta);
        if (!Number.isFinite(sIdx) || !Number.isFinite(uId) || !Number.isFinite(rawDelta)) continue;
        const delta = Number(Math.max(-0.42, Math.min(0.42, rawDelta)).toFixed(4));
        bonuses.set(`${sIdx}:${uId}`, delta);
        normalizedRows.push({ slot_idx: sIdx, unit: uId, delta });
      }
      if (cacheFile && normalizedRows.length > 0) {
        try {
          fs.writeFileSync(cacheFile, JSON.stringify(normalizedRows), "utf8");
        } catch {
          // ignore cache write failure
        }
      }
    }
  } catch (err) {
    noteGeminiPossibleRateLimitError(err);
    // Graceful offline / API-failure fallback
  }

  return bonuses;
}

export async function generateStoryBeatSheetWithGemini(params: {
  slots: Array<{
    slot_idx: number;
    mulai: number;
    akhir: number;
    teks: string;
    peran_alur?: string;
    arahan_visual?: string;
    emotion_tone?: string;
    energy_score?: number;
  }>;
  productName?: string | null;
  productCategory?: string | null;
  angle?: string | null;
  folderCache?: string;
}): Promise<{ genre: NarrativeGenre; beats: StoryBeatBrief[] }> {
  const { slots, productName, productCategory, angle, folderCache } = params;
  if (!isGeminiConfigured() || !slots.length) {
    return { genre: "affiliate_persuasion", beats: [] };
  }

  const payload = slots.map((s) => ({
    slot_idx: s.slot_idx,
    t: `${s.mulai.toFixed(1)}-${s.akhir.toFixed(1)}s`,
    peran: s.peran_alur || "",
    narasi: s.teks.slice(0, 160),
    arahan: (s.arahan_visual || "").slice(0, 100),
    emosi_vokal: s.emotion_tone || "netral",
    energi_vokal: s.energy_score ?? 5,
  }));

  let cacheFile: string | null = null;
  if (folderCache) {
    try {
      fs.mkdirSync(folderCache, { recursive: true });
      const key = crypto
        .createHash("sha256")
        .update(`story_beat_v2_contract:${productName || ""}:${angle || ""}:${JSON.stringify(payload)}`)
        .digest("hex")
        .slice(0, 20);
      cacheFile = path.join(folderCache, `story_beat_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (cached && Array.isArray(cached.beats)) {
          return cached;
        }
      }
    } catch {
      cacheFile = null;
    }
  }

  if (isGeminiRateLimitCoolingDown()) {
    return { genre: "affiliate_persuasion", beats: [] };
  }

  try {
    const ai = getGeminiClient();
    const prompt =
      `Kamu adalah Sutradara Film & Story Editor lintas-genre (Storytelling, Edukasi, Vlog Sinematik, dan Affiliate).\n` +
      `Konteks proyek: nama="${productName || "konten"}", kategori="${productCategory || "umum"}", angle="${angle || "-"}".\n` +
      `Berikut daftar segmen narasi terurut waktu:\n${JSON.stringify(payload)}\n\n` +
      `Tugas:\n` +
      `1. Tentukan "genre": affiliate_persuasion | creator_storytelling | education_explainer | cinematic_vlog.\n` +
      `2. Untuk setiap slot_idx, susun "beats":\n` +
      `   - target_mood: hangat | tegang | intim | energik | reflektif | triumphant | netral\n` +
      `   - target_energy: integer 1-10\n` +
      `   - visual_metaphor: terjemahkan makna/emosi kalimat ini menjadi konsep adegan visual konkret (atau metafora visual yang menyentuh jika narasinya abstrak/batin)\n` +
      `   - contrast_role: setup | escalation | reversal | climax_payoff | resolution\n` +
      `   - transition_hint: hard_cut | j_cut | l_cut | beat_drop (potongan visual selalu hard cut bersih; j_cut/l_cut hanya untuk overlap audio)\n` +
      `   - lighting_preference: terang | hangat | dramatis | netral\n` +
      `   - ${buildUnifiedContractPromptGuidance()}`;

    const response = await withPromiseTimeout(
      ai.models.generateContent({
        model: CLIPCUT_DIRECTOR_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              genre: { type: Type.STRING },
              beats: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    slot_idx: { type: Type.INTEGER },
                    target_mood: { type: Type.STRING },
                    target_energy: { type: Type.INTEGER },
                    visual_metaphor: { type: Type.STRING },
                    contrast_role: { type: Type.STRING },
                    transition_hint: { type: Type.STRING },
                    lighting_preference: { type: Type.STRING },
                    visual_contract: {
                      type: Type.OBJECT,
                      properties: {
                        pillar: { type: Type.STRING },
                        strictness: { type: Type.STRING },
                        required_visual_proof: { type: Type.STRING },
                        required_parts: { type: Type.ARRAY, items: { type: Type.STRING } },
                        required_actions: { type: Type.ARRAY, items: { type: Type.STRING } },
                        preferred_shot_scale: { type: Type.STRING },
                        unboxing_stage_needed: { type: Type.STRING },
                        require_brand_visible: { type: Type.BOOLEAN },
                        hook_scroll_stop_criteria: { type: Type.ARRAY, items: { type: Type.STRING } },
                        forbidden_visuals: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                    },
                  },
                  required: [
                    "slot_idx",
                    "target_mood",
                    "target_energy",
                    "visual_metaphor",
                    "contrast_role",
                    "transition_hint",
                  ],
                },
              },
            },
            required: ["genre", "beats"],
          },
        },
      }),
      20_000,
      "menyusun story beat sheet AI"
    );

    const parsed = JSON.parse((response.text ?? "{}").trim());
    const validGenres = new Set([
      "affiliate_persuasion",
      "creator_storytelling",
      "education_explainer",
      "cinematic_vlog",
    ]);
    const validMoods = new Set(["hangat", "tegang", "intim", "energik", "antusias", "penasaran", "reflektif", "triumphant", "netral"]);
    const validRoles = new Set(["setup", "escalation", "reversal", "climax_payoff", "resolution"]);
    const validTrans = new Set(["hard_cut", "j_cut", "l_cut", "beat_drop"]);
    const validLight = new Set(["terang", "hangat", "dramatis", "netral"]);

    const genreRaw = String(parsed?.genre || "").trim().toLowerCase();
    const genre = (validGenres.has(genreRaw) ? genreRaw : "affiliate_persuasion") as NarrativeGenre;
    const rawBeats = Array.isArray(parsed?.beats) ? parsed.beats : [];
    const beats: StoryBeatBrief[] = rawBeats
      .map((b: any) => {
        const sIdx = Number(b?.slot_idx);
        if (!Number.isFinite(sIdx)) return null;
        const mRaw = String(b?.target_mood || "netral").trim().toLowerCase();
        const rRaw = String(b?.contrast_role || "setup").trim().toLowerCase();
        const tRaw = String(b?.transition_hint || "hard_cut").trim().toLowerCase();
        const lRaw = String(b?.lighting_preference || "netral").trim().toLowerCase();
        const rawVc = b?.visual_contract;
        const visual_contract: VisualRequirementContract | undefined = rawVc && typeof rawVc === "object"
          ? {
              pillar: String(rawVc.pillar || "penjelasan_produk").trim(),
              strictness: rawVc.strictness === "strict" ? "strict" : "flexible",
              ...(rawVc.required_visual_proof ? { required_visual_proof: String(rawVc.required_visual_proof).trim().slice(0, 120) } : {}),
              ...(Array.isArray(rawVc.required_parts) ? { required_parts: rawVc.required_parts.map((x: unknown) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 5) } : {}),
              ...(Array.isArray(rawVc.required_actions) ? { required_actions: rawVc.required_actions.map((x: unknown) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 4) } : {}),
              ...(rawVc.preferred_shot_scale ? { preferred_shot_scale: String(rawVc.preferred_shot_scale).trim().toLowerCase() } : {}),
              ...(rawVc.unboxing_stage_needed ? { unboxing_stage_needed: String(rawVc.unboxing_stage_needed).trim().toLowerCase() } : {}),
              ...(typeof rawVc.require_brand_visible === "boolean" ? { require_brand_visible: rawVc.require_brand_visible } : {}),
              ...(Array.isArray(rawVc.hook_scroll_stop_criteria) ? { hook_scroll_stop_criteria: rawVc.hook_scroll_stop_criteria.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 3) } : {}),
              ...(Array.isArray(rawVc.forbidden_visuals) ? { forbidden_visuals: rawVc.forbidden_visuals.map((x: unknown) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 4) } : {}),
            }
          : undefined;
        return {
          slot_idx: sIdx,
          narrative_genre: genre,
          target_mood: (validMoods.has(mRaw) ? mRaw : "netral") as EmotionMood,
          target_energy: Math.max(1, Math.min(10, Math.round(Number(b?.target_energy ?? 5)))),
          visual_metaphor: String(b?.visual_metaphor || "").trim().slice(0, 140),
          contrast_role: (validRoles.has(rRaw) ? rRaw : "setup") as VisualContrastRole,
          transition_hint: (validTrans.has(tRaw) ? tRaw : "hard_cut") as TransitionHint,
          lighting_preference: (validLight.has(lRaw) ? lRaw : "netral") as StoryBeatBrief["lighting_preference"],
          ...(visual_contract ? { visual_contract } : {}),
        } satisfies StoryBeatBrief;
      })
      .filter(Boolean) as StoryBeatBrief[];

    const result = { genre, beats };
    if (cacheFile && beats.length) {
      try {
        fs.writeFileSync(cacheFile, JSON.stringify(result), "utf8");
      } catch {}
    }
    return result;
  } catch (err) {
    noteGeminiPossibleRateLimitError(err);
    return { genre: "affiliate_persuasion", beats: [] };
  }
}

export async function critiqueStoryboardWithGemini(params: {
  timelineSummary: Array<{
    slot_idx: number;
    peran: string;
    narasi: string;
    emosi: string;
    visual_terpilih: string;
    mood_visual: string;
    shot: string;
    alternatif: Array<{
      video_id: number;
      sumber_mulai: number;
      visual: string;
      mood: string;
      shot: string;
    }>;
  }>;
  productName?: string | null;
  genre?: NarrativeGenre;
  folderCache?: string;
  contactStripBase64?: string | null;
  tileMappingText?: string | null;
}): Promise<DirectorCritiqueResult | null> {
  const {
    timelineSummary,
    productName,
    genre = "affiliate_persuasion",
    folderCache,
    contactStripBase64,
    tileMappingText,
  } = params;
  if (!isGeminiConfigured() || timelineSummary.length < 2) return null;

  let cacheFile: string | null = null;
  if (folderCache) {
    try {
      fs.mkdirSync(folderCache, { recursive: true });
      const stripSig = contactStripBase64 ? crypto.createHash("sha1").update(contactStripBase64.slice(0, 2048)).digest("hex").slice(0, 10) : "noimg";
      const key = crypto
        .createHash("sha256")
        .update(`critic_v2_vision:${genre}:${productName || ""}:${stripSig}:${JSON.stringify(timelineSummary)}`)
        .digest("hex")
        .slice(0, 20);
      cacheFile = path.join(folderCache, `critic_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (cached && typeof cached.narrative_coherence_score === "number") return cached;
      }
    } catch {
      cacheFile = null;
    }
  }

  if (isGeminiRateLimitCoolingDown()) {
    return null;
  }

  try {
    const ai = getGeminiClient();
    const stripNote = contactStripBase64
      ? `\nGambar contact strip terlampir memperlihatkan 3 frame aktual tiap slot yang saat ini terpilih (AWAL - TENGAH - AKHIR dalam satu strip horizontal per kotak: ${tileMappingText || "kiri-ke-kanan, atas-ke-bawah sesuai slot_idx"}).\n` +
        `WAJIB INSPEKSI KETIGA FRAME (AWAL, TENGAH, AKHIR): Periksa apakah di awal, tengah, atau akhir slot muncul ruangan/meja/lantai kosong, transisi tanpa produk, blur/gelap, atau objek yang melenceng dari klaim "narasi" yang diucapkan. Jika melenceng atau melanggar kepatuhan affiliate (produk tidak tampak) sedangkan ada "alternatif" yang lebih akurat, WAJIB ganti slot tersebut!\n`
      : "";
    const prompt =
      `Kamu adalah Kepala Sutradara / Senior Film Editor yang melakukan QA Visual-Audio terakhir sebelum video dirender (genre: ${genre}, produk/topik: "${productName || "-"}").\n` +
      `Berikut susunan timeline saat ini beserta kandidat alternatif yang tersedia per slot:\n` +
      `${JSON.stringify(timelineSummary)}\n${stripNote}\n` +
      `Audit keselarasan frame visual dengan makna narasi, urutan kronologis 4 Bagian Panduan Visual (1. Hook scroll-stopper -> 2. Produk sebagai solusi/unboxing/label merek -> 3. Detail produk/close-up fitur & manfaat -> 4. CTA terbaik/dipakai/pilihan warna & ukuran), dan variasi visual antar-slot:\n` +
      `1. Beri skor 0-100 untuk narrative_coherence_score, emotional_arc_score, dan audio_visual_sync_score.\n` +
      `2. Untuk SETIAP slot (0..${timelineSummary.length - 1}), kembalikan entri pada "adjustments" berisi:\n` +
      `   - "slot_idx": nomor slot\n` +
      `   - "verdict": TEPAT SATU dari "COCOK" (visual benar-benar cocok narasi & kelas), "RAGU" (kurang spesifik/agak lemah), atau "SALAH" (melenceng/kosong/salah kelas)\n` +
      `   - "match_score": angka 0-100 keselarasan visual aktual dengan kalimat narasi\n` +
      `   - "reason": 1 kalimat singkat konkret bahasa Indonesia\n` +
      `   - "issue": ringkasan masalah jika RAGU/SALAH (kosongkan "" jika COCOK)\n` +
      `   - "severity": "major" jika SALAH, "minor" jika RAGU/COCOK\n` +
      `   - Jika RAGU/SALAH dan ada kandidat lebih tepat, isi "suggested_alt_video_id" & "suggested_alt_start" PERSIS dari daftar "alternatif" slot tersebut, atau sarankan "suggested_transition" (hard_cut|j_cut|l_cut|beat_drop).`;

    const contents = contactStripBase64
      ? {
          parts: [
            { inlineData: { mimeType: "image/jpeg", data: contactStripBase64 } },
            { text: prompt },
          ],
        }
      : prompt;

    const response = await withPromiseTimeout(
      ai.models.generateContent({
        model: CLIPCUT_DIRECTOR_MODEL,
        contents,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              narrative_coherence_score: { type: Type.INTEGER },
              emotional_arc_score: { type: Type.INTEGER },
              audio_visual_sync_score: { type: Type.INTEGER },
              summary: { type: Type.STRING },
              adjustments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    slot_idx: { type: Type.INTEGER },
                    verdict: { type: Type.STRING },
                    match_score: { type: Type.INTEGER },
                    reason: { type: Type.STRING },
                    issue: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    suggested_alt_video_id: { type: Type.INTEGER },
                    suggested_alt_start: { type: Type.NUMBER },
                    suggested_transition: { type: Type.STRING },
                  },
                  required: ["slot_idx", "verdict", "match_score", "reason", "issue", "severity"],
                },
              },
            },
            required: [
              "narrative_coherence_score",
              "emotional_arc_score",
              "audio_visual_sync_score",
              "summary",
              "adjustments",
            ],
          },
        },
      }),
      28_000,
      "kritik sutradara storytelling AI"
    );

    const parsed = JSON.parse((response.text ?? "{}").trim());
    const validTrans = new Set(["hard_cut", "j_cut", "l_cut", "beat_drop"]);
    const validVerdicts = new Set(["COCOK", "RAGU", "SALAH"]);
    const result: DirectorCritiqueResult = {
      narrative_coherence_score: Math.max(0, Math.min(100, Math.round(Number(parsed?.narrative_coherence_score ?? 80)))),
      emotional_arc_score: Math.max(0, Math.min(100, Math.round(Number(parsed?.emotional_arc_score ?? 80)))),
      audio_visual_sync_score: Math.max(0, Math.min(100, Math.round(Number(parsed?.audio_visual_sync_score ?? 80)))),
      summary: String(parsed?.summary || "Alur cerita visual-audio seimbang.").slice(0, 200),
      adjustments: Array.isArray(parsed?.adjustments)
        ? parsed.adjustments
            .filter((a: any) => Number.isFinite(Number(a?.slot_idx)))
            .slice(0, Math.max(12, timelineSummary.length))
            .map((a: any) => {
              const transRaw = String(a?.suggested_transition || "").trim().toLowerCase();
              const rawVerdict = String(a?.verdict || "").trim().toUpperCase();
              const scoreNum = Number(a?.match_score);
              const verdict = (
                validVerdicts.has(rawVerdict)
                  ? rawVerdict
                  : Number.isFinite(scoreNum)
                    ? scoreNum >= 75
                      ? "COCOK"
                      : scoreNum >= 55
                        ? "RAGU"
                        : "SALAH"
                    : a?.severity === "major"
                      ? "SALAH"
                      : "RAGU"
              ) as "COCOK" | "RAGU" | "SALAH";
              const matchScore = Number.isFinite(scoreNum)
                ? Math.max(0, Math.min(100, Math.round(scoreNum)))
                : verdict === "COCOK"
                  ? 84
                  : verdict === "RAGU"
                    ? 64
                    : 38;
              return {
                slot_idx: Number(a.slot_idx),
                verdict,
                match_score: matchScore,
                reason: String(a?.reason || a?.issue || "").trim().slice(0, 180),
                issue: String(a?.issue || "").trim().slice(0, 160),
                severity: verdict === "SALAH" || a?.severity === "major" ? "major" : "minor",
                ...(Number.isFinite(Number(a?.suggested_alt_video_id))
                  ? { suggested_alt_video_id: Number(a.suggested_alt_video_id) }
                  : {}),
                ...(Number.isFinite(Number(a?.suggested_alt_start))
                  ? { suggested_alt_start: Number(a.suggested_alt_start) }
                  : {}),
                ...(validTrans.has(transRaw) ? { suggested_transition: transRaw as TransitionHint } : {}),
              };
            })
        : [],
    };
    if (cacheFile) {
      try {
        fs.writeFileSync(cacheFile, JSON.stringify(result), "utf8");
      } catch {}
    }
    return result;
  } catch (err) {
    noteGeminiPossibleRateLimitError(err);
    return null;
  }
}




/**
 * Pemanggil vision untuk verifier per slot (Gelombang 3).
 *
 * Satu panggilan untuk satu slot: frame awal/tengah/akhir (atau strip
 * gabungannya) + prompt dari shared/slotVerifier.ts. Mengembalikan teks
 * mentah jawaban model untuk diparse `parseSlotVerifierResponse`, atau null
 * bila Gemini tidak terkonfigurasi / sedang cooldown rate-limit / gagal —
 * pemanggil memperlakukan null sebagai "tidak dinilai", bukan error render.
 * Keputusan aktif/tidak (flag KATAKLIP_SLOT_VERIFIER) dan cache ada di
 * server/clipcut/services/slot_verifier.ts; fungsi ini tidak dipanggil
 * sama sekali bila flag mati atau cache hit.
 */
export async function verifySlotFramesWithGemini(params: {
  prompt: string;
  frames: Array<{ mimeType: string; dataBase64: string }>;
}): Promise<string | null> {
  if (!isGeminiConfigured() || isGeminiRateLimitCoolingDown()) return null;
  const frames = (params.frames || []).filter((f) => f && f.dataBase64);
  if (frames.length === 0 || !params.prompt.trim()) return null;
  try {
    const ai = getGeminiClient();
    const response = await withPromiseTimeout(
      ai.models.generateContent({
        model: CLIPCUT_DIRECTOR_MODEL,
        contents: {
          parts: [
            ...frames.map((f) => ({
              inlineData: { mimeType: f.mimeType || "image/jpeg", data: f.dataBase64 },
            })),
            { text: params.prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              status: { type: Type.STRING },
              skor: { type: Type.INTEGER },
              alasan: { type: Type.STRING },
              masalah: { type: Type.STRING },
              catatan_frame: {
                type: Type.OBJECT,
                properties: {
                  awal: { type: Type.STRING },
                  tengah: { type: Type.STRING },
                  akhir: { type: Type.STRING },
                },
              },
            },
            required: ["status", "skor", "alasan", "masalah"],
          },
        },
      }),
      25_000,
      "verifier vision per slot"
    );
    const text = String(response.text ?? "").trim();
    return text || null;
  } catch (err) {
    noteGeminiPossibleRateLimitError(err);
    return null;
  }
}
