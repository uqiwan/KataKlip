/**
 * Verifier vision per slot — sisi server (Gelombang 3, keselarasan lanjutan).
 *
 * Flag: `KATAKLIP_SLOT_VERIFIER=1` (juga menerima true/yes/on).
 * Default MATI: tanpa flag ini tidak ada ekstraksi frame tambahan dan tidak
 * ada panggilan Gemini tambahan; laporan QC tetap masuk metadata dengan
 * status `dilewati`. Bila aktif pun verifier hanya metadata QC — tidak
 * memblokir render dan tidak menukar klip.
 *
 * Cache hasil per slot disimpan di `<folderCache>/slot_verifier_cache.json`
 * dengan kunci hash slot+frame+teks dari shared/slotVerifier.ts, sehingga
 * run ulang dengan pilihan klip/narasi yang sama tidak memanggil Gemini lagi
 * (dan hasil cache tetap terbaca walau API key sedang tidak tersedia).
 */

import fs from "node:fs";
import path from "node:path";
import {
  verifySlotsWithVision,
  type SlotVerifierCache,
  type SlotVerifierFrameProvider,
  type SlotVerifierReport,
  type SlotVerifierSlotInput,
  type SlotVerifierSlotResult,
  type SlotVerifierVisionCaller,
} from "../../../shared/slotVerifier.ts";
import { CLIPCUT_DIRECTOR_MODEL } from "../../../src/utils/apiKeys.ts";
import { isGeminiConfigured, verifySlotFramesWithGemini } from "./gemini_client.ts";

export const SLOT_VERIFIER_ENV_FLAG = "KATAKLIP_SLOT_VERIFIER";
const SLOT_VERIFIER_CACHE_FILENAME = "slot_verifier_cache.json";
const SLOT_VERIFIER_CACHE_MAX_ENTRIES = 500;

export function isSlotVerifierEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  const raw = String(env[SLOT_VERIFIER_ENV_FLAG] || "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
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
  return verifySlotsWithVision({
    slots: params.slots,
    enabled: isSlotVerifierEnabled(params.env),
    hasApiKey: params.hasApiKey ?? (() => isGeminiConfigured()),
    cache: createFileSlotVerifierCache(params.folderCache),
    // Model ikut kunci cache: ganti model = penilaian ulang.
    cacheSalt: CLIPCUT_DIRECTOR_MODEL,
    frameProvider: params.frameProvider,
    callVision,
  });
}
