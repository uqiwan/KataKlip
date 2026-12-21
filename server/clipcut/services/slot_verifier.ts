/**
 * Verifier vision per slot — sisi server (Gelombang 3, keselarasan lanjutan).
 *
 * Mode (Gelombang 4, verifier selektif):
 * - `KATAKLIP_SLOT_VERIFIER=0` (juga false/off/no): mati total, nol
 *   ekstraksi frame dan nol panggilan Gemini.
 * - `KATAKLIP_SLOT_VERIFIER=selective`: hanya slot ragu yang dinilai,
 *   dibatasi `KATAKLIP_SLOT_VERIFIER_MAX` (default 4).
 * - Selain itu, termasuk tidak diset (Gelombang 7): SEMUA slot dinilai
 *   (rerank vision semua slot), dibatasi cap biaya
 *   `KATAKLIP_SLOT_VERIFIER_MAX` (default 24, slot ragu diprioritaskan),
 *   ter-cache per slot sehingga run ulang tidak memanggil lagi.
 * Tanpa API key slot terpilih berstatus `tidak_dinilai` tanpa panggilan
 * jaringan. Verifier hanya metadata QC — tidak memblokir render dan tidak
 * menukar klip.
 *
 * Cache hasil per slot disimpan di `<folderCache>/slot_verifier_cache.json`
 * dengan kunci hash slot+frame+teks dari shared/slotVerifier.ts, sehingga
 * run ulang dengan pilihan klip/narasi yang sama tidak memanggil Gemini lagi
 * (dan hasil cache tetap terbaca walau API key sedang tidak tersedia).
 */

import fs from "node:fs";
import path from "node:path";
import {
  SLOT_VERIFIER_DEFAULT_MAX,
  verifySlotsWithVision,
  type SlotVerifierCache,
  type SlotVerifierDoubtSignal,
  type SlotVerifierFrameProvider,
  type SlotVerifierMode,
  type SlotVerifierReport,
  type SlotVerifierSlotInput,
  type SlotVerifierSlotResult,
  type SlotVerifierVisionCaller,
} from "../../../shared/slotVerifier.ts";
import { CLIPCUT_DIRECTOR_MODEL } from "../../../src/utils/apiKeys.ts";
import { isGeminiConfigured, verifySlotFramesWithGemini } from "./gemini_client.ts";

export const SLOT_VERIFIER_ENV_FLAG = "KATAKLIP_SLOT_VERIFIER";
export const SLOT_VERIFIER_MAX_ENV_FLAG = "KATAKLIP_SLOT_VERIFIER_MAX";
export type { SlotVerifierMode };
const SLOT_VERIFIER_CACHE_FILENAME = "slot_verifier_cache.json";
const SLOT_VERIFIER_CACHE_MAX_ENTRIES = 500;

export function resolveSlotVerifierMode(
  env: Record<string, string | undefined> = process.env
): SlotVerifierMode {
  const raw = String(env[SLOT_VERIFIER_ENV_FLAG] || "").trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "off" || raw === "no") {
    return "off";
  }
  if (raw === "selective" || raw === "selektif") return "selective";
  // Termasuk tidak diset, "1", "true", "all": semua slot (cap biaya).
  return "all";
}

/** Cap biaya verifier dari KATAKLIP_SLOT_VERIFIER_MAX (selektif 4, semua 24). */
export function resolveSlotVerifierMax(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = String(env[SLOT_VERIFIER_MAX_ENV_FLAG] || "").trim();
  const bawaan = resolveSlotVerifierMode(env) === "all" ? 24 : SLOT_VERIFIER_DEFAULT_MAX;
  if (!raw) return bawaan;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return bawaan;
  return Math.min(50, parsed);
}

export function isSlotVerifierEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return resolveSlotVerifierMode(env) !== "off";
}

interface SlotVerifierCacheFile {
  version: 1;
  entries: Record<string, { stored_at: string; result: SlotVerifierSlotResult }>;
}

/**
 * Cache file verifier. Baca malas (lazy) sekali, tulis tembus (write-through)
 * setiap hasil baru, pangkas entri tertua di atas batas. Semua kegagalan IO
 * ditelan: cache rusak/hilang hanya berarti penilaian ulang, bukan error.
 */
export function createFileSlotVerifierCache(folderCache: string): SlotVerifierCache {
  const cacheFile = path.join(folderCache, SLOT_VERIFIER_CACHE_FILENAME);
  let loaded: SlotVerifierCacheFile | null = null;

  const load = (): SlotVerifierCacheFile => {
    if (loaded) return loaded;
    try {
      if (fs.existsSync(cacheFile)) {
        const parsed = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (parsed && typeof parsed === "object" && parsed.entries) {
          loaded = {
            version: 1,
            entries: parsed.entries as SlotVerifierCacheFile["entries"],
          };
          return loaded;
        }
      }
    } catch {
      // cache rusak: mulai kosong
    }
    loaded = { version: 1, entries: {} };
    return loaded;
  };

  return {
    get(key) {
      const entry = load().entries[key];
      return entry?.result ?? null;
    },
    set(key, result) {
      const data = load();
      data.entries[key] = { stored_at: new Date().toISOString(), result };
      const keys = Object.keys(data.entries);
      if (keys.length > SLOT_VERIFIER_CACHE_MAX_ENTRIES) {
        const sorted = keys.sort((a, b) =>
          String(data.entries[a].stored_at).localeCompare(
            String(data.entries[b].stored_at)
          )
        );
        for (const old of sorted.slice(0, keys.length - SLOT_VERIFIER_CACHE_MAX_ENTRIES)) {
          delete data.entries[old];
        }
      }
      try {
        fs.mkdirSync(folderCache, { recursive: true });
        fs.writeFileSync(cacheFile, JSON.stringify(data), "utf8");
      } catch {
        // gagal menulis cache tidak menggagalkan verifier/render
      }
    },
  };
}

/**
 * Menjalankan verifier per slot untuk satu rencana. Penyedia frame
 * disuntikkan pipeline (ekstraksi strip awal/tengah/akhir per slot dari
 * ffmpeg yang sudah ada); pemanggil vision bisa disuntikkan untuk test.
 * Tidak pernah throw.
 */
export async function runServerSlotVerifier(params: {
  slots: SlotVerifierSlotInput[];
  folderCache: string;
  frameProvider: SlotVerifierFrameProvider;
  env?: Record<string, string | undefined>;
  callVision?: SlotVerifierVisionCaller;
  hasApiKey?: boolean | (() => boolean);
  /** Menimpa mode dari env bila diisi. */
  mode?: SlotVerifierMode;
  /** Menimpa cap KATAKLIP_SLOT_VERIFIER_MAX bila diisi. */
  maxSlots?: number;
  /** Sinyal keraguan per slotIndex (alignment/margin/conceptHits/varian). */
  selectionSignals?: SlotVerifierDoubtSignal[];
}): Promise<SlotVerifierReport> {
  const callVision: SlotVerifierVisionCaller =
    params.callVision ||
    (async ({ prompt, frames }) =>
      verifySlotFramesWithGemini({
        prompt,
        frames: frames.map((f) => ({
          mimeType: f.mimeType,
          dataBase64: f.dataBase64,
        })),
      }));
  const mode = params.mode || resolveSlotVerifierMode(params.env);
  return verifySlotsWithVision({
    slots: params.slots,
    enabled: mode !== "off",
    mode,
    maxSlots: params.maxSlots ?? resolveSlotVerifierMax(params.env),
    selectionSignals: params.selectionSignals,
    hasApiKey: params.hasApiKey ?? (() => isGeminiConfigured()),
    cache: createFileSlotVerifierCache(params.folderCache),
    // Model ikut kunci cache: ganti model = penilaian ulang.
    cacheSalt: CLIPCUT_DIRECTOR_MODEL,
    frameProvider: params.frameProvider,
    callVision,
  });
}
