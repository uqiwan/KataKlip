import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type CanonicalSceneClass =
  | "HOOK"
  | "PRODUK_SOLUSI"
  | "DETAIL"
  | "CTA"
  | "BUANG";

export type SceneDiscardReason =
  | "camera_setup"
  | "walking_away"
  | "blurry"
  | "dark"
  | "no_product"
  | "transition_blank"
  | "watermark_heavy"
  | "other";

export type VerifierVerdict = "COCOK" | "RAGU" | "SALAH";

export interface SceneClassOverrideEntry {
  sha256: string;
  start_sec: number;
  end_sec: number;
  scene_class: CanonicalSceneClass;
  discard_reason?: SceneDiscardReason | null;
  note?: string;
  updated_at: string;
}

export interface BenchmarkStageSummary {
  stage: string;
  duration_ms: number;
  meta?: Record<string, string | number | boolean | null>;
}

export interface PipelineBenchmarkReport {
  version: 1;
  project_name: string;
  started_at: string;
  finished_at: string;
  total_ms: number;
  cache_hits: number;
  cache_misses: number;
  encode_passes: number;
  fast_copy_assembly: boolean;
  stages: BenchmarkStageSummary[];
  totals_by_phase: {
    analysis_ms: number;
    vision_ms: number;
    timeline_ms: number;
    verify_ms: number;
    render_ms: number;
  };
}

interface HashIndexEntry {
  sha256: string;
  size: number;
  mtimeMs: number;
}

const memorySha256ByStat = new Map<string, string>();
const MAX_MEM_HASH_ENTRIES = 1024;
const HASH_INDEX_FILENAME = "_content_sha256_index.json";
const SCENE_OVERRIDE_FILENAME = "scene_class_overrides.json";

function statSignature(absPath: string, size: number, mtimeMs: number): string {
  return `${absPath}|${size}|${Math.round(mtimeMs)}`;
}

function readDiskHashIndex(indexDir?: string): Record<string, HashIndexEntry> {
  if (!indexDir) return {};
  const fp = path.join(indexDir, HASH_INDEX_FILENAME);
  try {
    if (!fs.existsSync(fp)) return {};
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeDiskHashIndex(indexDir: string, data: Record<string, HashIndexEntry>): void {
  const fp = path.join(indexDir, HASH_INDEX_FILENAME);
  try {
    fs.mkdirSync(indexDir, { recursive: true });
    const keys = Object.keys(data);
    if (keys.length > 800) {
      for (const k of keys.slice(0, keys.length - 600)) {
        delete data[k];
      }
    }
    const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), "utf8");
    fs.renameSync(tmp, fp);
  } catch {
    // ignore non-critical index write failures
  }
}

/**
 * Computes a deterministic SHA-256 hash of a file's actual byte content.
 * Uses an in-memory and optional disk stat-index so repeated lookups on an unchanged
 * file are O(1) without re-reading multi-hundred-MB footage.
 */
export function computeFileContentSha256(filePath: string, indexDir?: string): string {
  const abs = path.resolve(filePath);
  const st = fs.statSync(abs);
  const memKey = statSignature(abs, st.size, st.mtimeMs);
  const hit = memorySha256ByStat.get(memKey);
  if (hit) return hit;

  if (indexDir) {
    const idx = readDiskHashIndex(indexDir);
    const entry = idx[memKey];
    if (
      entry &&
      typeof entry.sha256 === "string" &&
      entry.sha256.length === 64 &&
      entry.size === st.size &&
      Math.round(entry.mtimeMs) === Math.round(st.mtimeMs)
    ) {
      memorySha256ByStat.set(memKey, entry.sha256);
      return entry.sha256;
    }
  }

  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(abs, "r");
  const bufSize = 1024 * 1024;
  const buf = Buffer.allocUnsafe(bufSize);
  try {
    while (true) {
      const readBytes = fs.readSync(fd, buf, 0, bufSize, null);
      if (readBytes <= 0) break;
      hash.update(readBytes === bufSize ? buf : buf.subarray(0, readBytes));
    }
  } finally {
    fs.closeSync(fd);
  }

  const digest = hash.digest("hex");
  if (memorySha256ByStat.size >= MAX_MEM_HASH_ENTRIES) {
    const oldest = memorySha256ByStat.keys().next().value;
    if (oldest) memorySha256ByStat.delete(oldest);
  }
  memorySha256ByStat.set(memKey, digest);

  if (indexDir) {
    const idx = readDiskHashIndex(indexDir);
    idx[memKey] = { sha256: digest, size: st.size, mtimeMs: st.mtimeMs };
    writeDiskHashIndex(indexDir, idx);
  }
  return digest;
}

/**
 * Registers a known SHA-256 (e.g. already streamed during chunked upload) so
 * subsequent analysis/cache lookups avoid re-reading the file.
 */
export function registerKnownFileSha256(filePath: string, sha256: string): void {
  try {
    const clean = String(sha256 || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(clean)) return;
    const abs = path.resolve(filePath);
    const st = fs.statSync(abs);
    memorySha256ByStat.set(statSignature(abs, st.size, st.mtimeMs), clean);
  } catch {
    // ignore
  }
}

export function shortHashKey(parts: Array<string | number | boolean | null | undefined>, len = 20): string {
  const joined = parts.map((p) => (p == null ? "" : String(p))).join("|");
  return crypto.createHash("sha256").update(joined).digest("hex").slice(0, len);
}

/**
 * Safe LRU cleanup for disk caches (proxies, rendered segments) to prevent unbounded disk growth.
 */
export function pruneCacheDirectoryLru(
  dirPath: string,
  opts?: { maxBytes?: number; maxAgeMs?: number; extensions?: string[] }
): { removedFiles: number; reclaimedBytes: number } {
  const maxBytes = opts?.maxBytes ?? 1536 * 1024 * 1024; // 1.5 GB default cap
  const maxAgeMs = opts?.maxAgeMs ?? 7 * 24 * 60 * 60 * 1000; // 7 days
  const extSet = opts?.extensions ? new Set(opts.extensions.map((e) => e.toLowerCase())) : null;

  let removedFiles = 0;
  let reclaimedBytes = 0;
  if (!dirPath || !fs.existsSync(dirPath)) return { removedFiles, reclaimedBytes };

  const now = Date.now();
  const entries: Array<{ full: string; size: number; mtimeMs: number }> = [];
  try {
    for (const name of fs.readdirSync(dirPath)) {
      if (name.startsWith(".tmp_")) continue;
      const full = path.join(dirPath, name);
      let st: fs.Stats;
      try {
        st = fs.statSync(full);
      } catch {
        continue;
      }
      if (!st.isFile()) continue;
      if (extSet && !extSet.has(path.extname(name).toLowerCase())) continue;
      entries.push({ full, size: st.size, mtimeMs: st.mtimeMs });
    }
  } catch {
    return { removedFiles, reclaimedBytes };
  }

  let totalBytes = entries.reduce((acc, e) => acc + e.size, 0);
  // First pass: remove expired files
  const remaining: typeof entries = [];
  for (const e of entries) {
    if (maxAgeMs > 0 && now - e.mtimeMs > maxAgeMs) {
      try {
        fs.unlinkSync(e.full);
        removedFiles++;
        reclaimedBytes += e.size;
        totalBytes -= e.size;
        continue;
      } catch {
        // keep
      }
    }
    remaining.push(e);
  }

  // Second pass: oldest-first LRU eviction until under maxBytes
  if (totalBytes > maxBytes) {
    remaining.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const e of remaining) {
      if (totalBytes <= maxBytes) break;
      try {
        fs.unlinkSync(e.full);
        removedFiles++;
        reclaimedBytes += e.size;
        totalBytes -= e.size;
      } catch {
        // ignore
      }
    }
  }
  return { removedFiles, reclaimedBytes };
}

export function loadSceneClassOverrides(cacheDir?: string | null): SceneClassOverrideEntry[] {
  if (!cacheDir) return [];
  const fp = path.join(cacheDir, SCENE_OVERRIDE_FILENAME);
  try {
    if (!fs.existsSync(fp)) return [];
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSceneClassOverride(
  cacheDir: string,
  entry: Omit<SceneClassOverrideEntry, "updated_at">
): SceneClassOverrideEntry {
  fs.mkdirSync(cacheDir, { recursive: true });
  const fp = path.join(cacheDir, SCENE_OVERRIDE_FILENAME);
  const existing = loadSceneClassOverrides(cacheDir);
  const normalized: SceneClassOverrideEntry = {
    sha256: String(entry.sha256 || "").trim().toLowerCase(),
    start_sec: Number(Math.max(0, Number(entry.start_sec || 0)).toFixed(2)),
    end_sec: Number(Math.max(0, Number(entry.end_sec || 0)).toFixed(2)),
    scene_class: entry.scene_class,
    discard_reason: entry.scene_class === "BUANG" ? entry.discard_reason || "other" : null,
    note: entry.note ? String(entry.note).trim().slice(0, 160) : undefined,
    updated_at: new Date().toISOString(),
  };

  // Replace any existing override targeting the same SHA-256 + overlapping interval
  const filtered = existing.filter((old) => {
    if (old.sha256 !== normalized.sha256) return true;
    const ov = Math.min(old.end_sec, normalized.end_sec) - Math.max(old.start_sec, normalized.start_sec);
    const minLen = Math.max(0.2, Math.min(old.end_sec - old.start_sec, normalized.end_sec - normalized.start_sec));
    return ov / minLen < 0.45;
  });
  filtered.push(normalized);

  const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(filtered.slice(-300), null, 2), "utf8");
  fs.renameSync(tmp, fp);
  return normalized;
}

export function findMatchingSceneClassOverride(
  overrides: SceneClassOverrideEntry[],
  sha256: string,
  startSec: number,
  endSec: number
): SceneClassOverrideEntry | null {
  if (!overrides.length || !sha256) return null;
  const target = sha256.toLowerCase();
  let best: SceneClassOverrideEntry | null = null;
  let bestRatio = 0;
  const span = Math.max(0.15, endSec - startSec);
  for (const ov of overrides) {
    if (ov.sha256 !== target) continue;
    const overlap = Math.min(ov.end_sec, endSec) - Math.max(ov.start_sec, startSec);
    if (overlap <= 0) continue;
    const ratio = overlap / Math.max(0.15, Math.min(span, ov.end_sec - ov.start_sec));
    if (ratio >= 0.45 && ratio > bestRatio) {
      bestRatio = ratio;
      best = ov;
    }
  }
  return best;
}

export function normalizeCanonicalSceneClass(raw: unknown): CanonicalSceneClass | null {
  const s = String(raw || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (s === "HOOK" || s === "OPENING") return "HOOK";
  if (
    s === "PRODUK_SOLUSI" ||
    s === "SOLUSI_PRODUK" ||
    s === "PRODUK" ||
    s === "SOLUSI" ||
    s === "UNBOXING"
  ) {
    return "PRODUK_SOLUSI";
  }
  if (s === "DETAIL" || s === "DETAIL_PRODUK" || s === "PENJELASAN_PRODUK" || s === "DEMO") {
    return "DETAIL";
  }
  if (s === "CTA" || s === "PENUTUP" || s === "CLOSING") return "CTA";
  if (s === "BUANG" || s === "DISCARD" || s === "SKIP" || s === "INVALID") return "BUANG";
  return null;
}

export function inferCanonicalSceneClassFromLegacy(ev: {
  usable?: boolean;
  empty_moment_type?: string;
  is_scroll_stopper?: boolean;
  is_unboxing_reveal?: boolean;
  is_packaging_hero?: boolean;
  is_packing_hero?: boolean;
  is_product_in_use?: boolean;
  has_color_variants?: boolean;
  affiliate_pillar?: string;
  content_category?: string;
  shot_type?: string;
  brand_visibility_score?: number;
}): CanonicalSceneClass {
  if (ev.usable === false) return "BUANG";
  if (
    ev.empty_moment_type &&
    ev.empty_moment_type !== "none" &&
    ev.empty_moment_type !== "unknown"
  ) {
    return "BUANG";
  }
  if (ev.is_scroll_stopper || ev.affiliate_pillar === "hook") return "HOOK";
  if (
    ev.is_packing_hero ||
    ev.has_color_variants ||
    ev.affiliate_pillar === "penutup"
  ) {
    return "CTA";
  }
  if (
    ev.is_unboxing_reveal ||
    ev.is_packaging_hero ||
    ev.content_category === "kemasan" ||
    ev.affiliate_pillar === "solusi_produk" ||
    (typeof ev.brand_visibility_score === "number" && ev.brand_visibility_score >= 0.65)
  ) {
    return "PRODUK_SOLUSI";
  }
  if (ev.is_product_in_use && ev.content_category === "hasil") return "CTA";
  return "DETAIL";
}

export class StageBenchmarkTracker {
  private readonly projectName: string;
  private readonly startedAtMs: number;
  private readonly startedAtIso: string;
  private readonly stages: BenchmarkStageSummary[] = [];
  private cacheHits = 0;
  private cacheMisses = 0;
  private encodePasses = 1;
  private fastCopyAssembly = false;

  constructor(projectName: string) {
    this.projectName = projectName;
    this.startedAtMs = Date.now();
    this.startedAtIso = new Date(this.startedAtMs).toISOString();
  }

  recordStage(
    stage: string,
    durationMs: number,
    meta?: Record<string, string | number | boolean | null>
  ): void {
    this.stages.push({
      stage,
      duration_ms: Math.max(0, Math.round(durationMs)),
      ...(meta ? { meta } : {}),
    });
  }

  async measure<T>(
    stage: string,
    fn: () => Promise<T>,
    meta?: Record<string, string | number | boolean | null>
  ): Promise<T> {
    const t0 = Date.now();
    try {
      return await fn();
    } finally {
      this.recordStage(stage, Date.now() - t0, meta);
    }
  }

  noteCacheHit(count = 1): void {
    this.cacheHits += Math.max(0, count);
  }

  noteCacheMiss(count = 1): void {
    this.cacheMisses += Math.max(0, count);
  }

  noteRenderInfo(opts: { encodePasses?: number; fastCopyAssembly?: boolean }): void {
    if (typeof opts.encodePasses === "number") this.encodePasses = opts.encodePasses;
    if (typeof opts.fastCopyAssembly === "boolean") this.fastCopyAssembly = opts.fastCopyAssembly;
  }

  buildReport(): PipelineBenchmarkReport {
    const sumByPrefix = (prefixes: string[]) =>
      this.stages
        .filter((s) => prefixes.some((p) => s.stage.startsWith(p)))
        .reduce((acc, s) => acc + s.duration_ms, 0);

    return {
      version: 1,
      project_name: this.projectName,
      started_at: this.startedAtIso,
      finished_at: new Date().toISOString(),
      total_ms: Math.max(0, Date.now() - this.startedAtMs),
      cache_hits: this.cacheHits,
      cache_misses: this.cacheMisses,
      encode_passes: this.encodePasses,
      fast_copy_assembly: this.fastCopyAssembly,
      stages: [...this.stages],
      totals_by_phase: {
        analysis_ms: sumByPrefix(["analysis", "scene", "metrics", "vo"]),
        vision_ms: sumByPrefix(["vision", "three_point", "embedding"]),
        timeline_ms: sumByPrefix(["timeline", "planner", "rerank"]),
        verify_ms: sumByPrefix(["verify", "critique"]),
        render_ms: sumByPrefix(["render", "export", "qc"]),
      },
    };
  }

  persist(folderLaporan: string): PipelineBenchmarkReport {
    const report = this.buildReport();
    try {
      fs.mkdirSync(folderLaporan, { recursive: true });
      fs.writeFileSync(
        path.join(folderLaporan, "benchmark.json"),
        JSON.stringify(report, null, 2),
        "utf8"
      );
    } catch {
      // ignore non-critical benchmark write failures
    }
    return report;
  }
}
