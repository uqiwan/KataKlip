import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  EKSTENSI_AUDIO,
  EKSTENSI_SKRIP,
  EKSTENSI_VIDEO,
  EKSTENSI_VIDEO_MASUK,
} from "../config.ts";
import { durasiFile, ensureRenderableVideoFile } from "../ffmpeg.ts";
import { bersihkanNamaFile } from "../project.ts";
import {
  campaignDir,
  copyOrHardlinkSafely,
  ensureCampaignDirs,
  isForbiddenBrowsePath,
  isLedgerEntryConsumed,
  loadCampaignConfig,
  loadLedger,
  moveFileSafely,
  nowIso,
  releaseBankBahanAsset,
  saveCampaignConfig,
  saveLedger,
  slugAman,
  uniqueDestPath,
} from "../studio_manager.ts";
import type {
  AssetBucket,
  FootageMode,
  ForcedFootageBucket,
  LedgerEntry,
  MediaRole,
  SmartBucketTarget,
  SmartClassifiedItem,
  SmartClassifierHints,
  SmartImportJobSummary,
  SmartMediaKind,
} from "../types.ts";
import { assertPathInside, hashFileStream } from "../utils/fs_safe.ts";
import { classifyAudioFile, tokenizeRelativePath } from "./audio_classifier.ts";
import {
  classifyVideoContactSheetsWithGemini,
  isGeminiConfigured,
  transcribeShortVoWithGemini,
} from "./gemini_client.ts";
import { inspectScriptFile, pairScriptsToVos } from "./script_matcher.ts";
import { classifyVideoFile } from "./video_classifier.ts";

const MAX_SCAN_FILES = 400;
const MAX_SCAN_DEPTH = 5;
const STAGING_TTL_MS = 2 * 60 * 60 * 1000;

interface InternalSmartItem extends SmartClassifiedItem {
  source_path: string;
  thumb_path: string | null;
  script_tokens?: string[];
}

interface InternalSmartJob {
  batch_id: string;
  campaign_id: string;
  ws_root: string | null;
  source_mode: "local_scan" | "upload";
  source_label: string;
  source_root: string | null;
  skip_duplicate: boolean;
  ai_vision_requested: boolean;
  ai_vision_available: boolean;
  ai_warning: string | null;
  status: "scanning" | "ready" | "committing" | "committed" | "failed";
  total_files: number;
  processed_files: number;
  error: string | null;
  items: InternalSmartItem[];
  created_at: string;
  updated_at: string;
}

const activeJobs = new Map<string, InternalSmartJob>();

function jobKey(campaignId: string, batchId: string): string {
  return `${campaignId}:${batchId}`;
}

function stagingRoot(campaignId: string, wsRoot?: string | null): string {
  const cDir = campaignDir(campaignId, wsRoot);
  ensureCampaignDirs(cDir);
  return path.join(cDir, "_bank_bahan", "_staging");
}

function stagingBatchDir(campaignId: string, batchId: string, wsRoot?: string | null): string {
  const safeBatch = slugAman(batchId, "batch");
  return path.join(stagingRoot(campaignId, wsRoot), safeBatch);
}

function toPublicSummary(job: InternalSmartJob): SmartImportJobSummary {
  return {
    batch_id: job.batch_id,
    campaign_id: job.campaign_id,
    source_mode: job.source_mode,
    source_label: job.source_label,
    status: job.status,
    total_files: job.total_files,
    processed_files: job.processed_files,
    ai_vision_requested: job.ai_vision_requested,
    ai_vision_available: job.ai_vision_available,
    ai_warning: job.ai_warning,
    error: job.error,
    items: job.items.map((it) => ({
      item_id: it.item_id,
      original_name: it.original_name,
      relative_path: it.relative_path,
      media_kind: it.media_kind,
      detected_bucket: it.detected_bucket,
      media_role: it.media_role,
      forced_bucket: it.forced_bucket ?? null,
      confidence: it.confidence,
      needs_review: it.needs_review,
      reasons: it.reasons,
      durasi: it.durasi,
      size_bytes: it.size_bytes,
      sha256: it.sha256,
      duplicate_of: it.duplicate_of,
      preview_thumb_ready: it.preview_thumb_ready,
      preview_audio_ready: it.preview_audio_ready,
      script_excerpt: it.script_excerpt ?? null,
      paired_vo_item_id: it.paired_vo_item_id ?? null,
      paired_vo_existing_filename: it.paired_vo_existing_filename ?? null,
      ai_used: Boolean(it.ai_used),
      ai_warning: it.ai_warning ?? null,
    })),
    created_at: job.created_at,
    updated_at: job.updated_at,
  };
}

export const EKSTENSI_VIDEO_STRICT = new Set([".mp4", ".mov"]);

export function detectMediaKind(filename: string, videoOnly = false): SmartMediaKind {
  const ext = path.extname(String(filename || "")).toLowerCase();
  if (videoOnly) {
    return EKSTENSI_VIDEO_STRICT.has(ext) ? "video" : "unsupported";
  }
  if (EKSTENSI_SKRIP.has(ext)) return "script";
  if (EKSTENSI_AUDIO.has(ext)) return "audio";
  if (EKSTENSI_VIDEO.has(ext) || EKSTENSI_VIDEO_MASUK.has(ext)) return "video";
  return "unsupported";
}

export function cleanupStaleStagingBatches(wsRoot: string, maxAgeMs = STAGING_TTL_MS): number {
  let removed = 0;
  const campaignsDir = path.join(path.resolve(wsRoot), "_campaigns");
  if (!fs.existsSync(campaignsDir)) return 0;
  const now = Date.now();
  try {
    for (const camp of fs.readdirSync(campaignsDir)) {
      const sDir = path.join(campaignsDir, camp, "_bank_bahan", "_staging");
      if (!fs.existsSync(sDir)) continue;
      for (const batch of fs.readdirSync(sDir)) {
        const bp = path.join(sDir, batch);
        try {
          const st = fs.statSync(bp);
          if (st.isDirectory() && now - st.mtimeMs > maxAgeMs) {
            fs.rmSync(bp, { recursive: true, force: true });
            removed++;
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
  return removed;
}

async function buildExistingHashLookup(
  campaignId: string,
  wsRoot?: string | null
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const ledger = loadLedger(campaignId, wsRoot);
  for (const e of ledger.entries) {
    if (!isLedgerEntryConsumed(e) && e.status === "reserved") {
      continue;
    }
    if (e.sha256) map.set(e.sha256, e.filename);
    if (e.sha256_raw) map.set(e.sha256_raw, e.filename);
  }
  const bgmDir = path.join(campaignDir(campaignId, wsRoot), "_bank_bahan", "bgm");
  if (fs.existsSync(bgmDir)) {
    for (const name of fs.readdirSync(bgmDir)) {
      const fp = path.join(bgmDir, name);
      if (EKSTENSI_AUDIO.has(path.extname(name).toLowerCase()) && fs.statSync(fp).isFile()) {
        try {
          const h = await hashFileStream(fp);
          if (!map.has(h)) map.set(h, name);
        } catch {
          // ignore unreadable bgm
        }
      }
    }
  }
  return map;
}

async function analyzeStagedItem(params: {
  itemId: string;
  sourcePath: string;
  originalName: string;
  relativePath: string;
  sizeBytes: number;
  sha256: string;
  thumbDir: string;
  existingHashes: Map<string, string>;
  hints?: SmartClassifierHints;
  forcedBucket?: ForcedFootageBucket | null;
  campaignFootageMode?: FootageMode;
  videoOnly?: boolean;
}): Promise<InternalSmartItem> {
  const kind = detectMediaKind(params.originalName, Boolean(params.videoOnly));
  const dupExisting = params.existingHashes.get(params.sha256) ?? null;

  if (kind === "unsupported") {
    return {
      item_id: params.itemId,
      original_name: params.originalName,
      relative_path: params.relativePath,
      media_kind: "unsupported",
      detected_bucket: "ignore",
      confidence: 100,
      needs_review: false,
      reasons: ["Format berkas bukan audio, video, atau skrip"],
      durasi: null,
      size_bytes: params.sizeBytes,
      sha256: params.sha256,
      duplicate_of: dupExisting,
      preview_thumb_ready: false,
      preview_audio_ready: false,
      source_path: params.sourcePath,
      thumb_path: null,
    };
  }

  if (kind === "script") {
    const parsed = inspectScriptFile(params.sourcePath, params.originalName);
    return {
      item_id: params.itemId,
      original_name: params.originalName,
      relative_path: params.relativePath,
      media_kind: "script",
      detected_bucket: parsed.valid ? "script" : "ignore",
      confidence: parsed.valid ? 90 : 60,
      needs_review: !parsed.valid,
      reasons: [parsed.reason],
      durasi: null,
      size_bytes: params.sizeBytes,
      sha256: params.sha256,
      duplicate_of: null,
      preview_thumb_ready: false,
      preview_audio_ready: false,
      script_excerpt: parsed.excerpt,
      paired_vo_item_id: null,
      paired_vo_existing_filename: null,
      source_path: params.sourcePath,
      thumb_path: null,
      script_tokens: parsed.tokens,
    };
  }

  let dur: number | null;
  try {
    dur = Number((await durasiFile(params.sourcePath)).toFixed(2));
  } catch {
    dur = null;
  }

  if (kind === "audio") {
    const res = await classifyAudioFile({
      filePath: params.sourcePath,
      relativePath: params.relativePath,
      sizeBytes: params.sizeBytes,
      durasi: dur,
      hints: params.hints,
    });
    return {
      item_id: params.itemId,
      original_name: params.originalName,
      relative_path: params.relativePath,
      media_kind: "audio",
      detected_bucket: res.bucket,
      confidence: res.confidence,
      needs_review: res.needs_review,
      reasons: res.reasons,
      durasi: dur,
      size_bytes: params.sizeBytes,
      sha256: params.sha256,
      duplicate_of: dupExisting,
      preview_thumb_ready: false,
      preview_audio_ready: true,
      source_path: params.sourcePath,
      thumb_path: null,
    };
  }

  let effectiveSourcePath = params.sourcePath;
  let effectiveOriginalName = params.originalName;
  let effectiveSizeBytes = params.sizeBytes;
  let effectiveSha256 = params.sha256;

  if (kind === "video") {
    try {
      const checked = await ensureRenderableVideoFile(params.sourcePath, {
        stripAudio: false,
        fastUpload: true,
      });
      dur = checked.durasi;
      effectiveSizeBytes = checked.sizeBytes;
      if (checked.finalPath !== params.sourcePath) {
        effectiveSourcePath = checked.finalPath;
        const baseOrig = path.basename(
          effectiveOriginalName,
          path.extname(effectiveOriginalName)
        );
        effectiveOriginalName = `${baseOrig}.mp4`;
        effectiveSha256 = await hashFileStream(effectiveSourcePath);
      } else if (checked.normalized) {
        effectiveSha256 = await hashFileStream(effectiveSourcePath);
      }
    } catch (err: any) {
      return {
        item_id: params.itemId,
        original_name: params.originalName,
        relative_path: params.relativePath,
        media_kind: "unsupported",
        detected_bucket: "ignore",
        confidence: 100,
        needs_review: true,
        reasons: [err?.message || "Video rusak atau tidak memiliki stream gambar valid"],
        durasi: null,
        size_bytes: params.sizeBytes,
        sha256: params.sha256,
        duplicate_of: dupExisting,
        preview_thumb_ready: false,
        preview_audio_ready: false,
        source_path: params.sourcePath,
        thumb_path: null,
      };
    }
  }

  const thumbPath = path.join(params.thumbDir, `${params.itemId}.jpg`);
  const res = await classifyVideoFile({
    filePath: effectiveSourcePath,
    relativePath: params.relativePath,
    durasi: dur,
    outThumbPath: thumbPath,
    sha256: effectiveSha256,
    hints: params.hints,
  });

  const forced = params.forcedBucket ?? null;
  if (forced === "hybrid" || (!forced && params.campaignFootageMode === "single_per_video")) {
    return {
      item_id: params.itemId,
      original_name: effectiveOriginalName,
      relative_path: params.relativePath,
      media_kind: "video",
      detected_bucket: "umum",
      media_role: "hybrid",
      forced_bucket: forced ?? "hybrid",
      confidence: 100,
      needs_review: false,
      reasons: ["Mode 1 Video = 1 Footage (1-Shot Lengkap)"],
      durasi: dur,
      size_bytes: effectiveSizeBytes,
      sha256: effectiveSha256,
      duplicate_of: dupExisting,
      preview_thumb_ready: res.thumb_ready,
      preview_audio_ready: false,
      source_path: effectiveSourcePath,
      thumb_path: res.thumb_ready ? thumbPath : null,
    };
  }

  if (forced === "demo" || forced === "detail" || forced === "umum") {
    const labelMap: Record<"demo" | "detail" | "umum", string> = {
      demo: "Video Demo / Pemakaian",
      detail: "Video Detail / Close-Up",
      umum: "Video Umum",
    };
    return {
      item_id: params.itemId,
      original_name: effectiveOriginalName,
      relative_path: params.relativePath,
      media_kind: "video",
      detected_bucket: forced,
      media_role: forced,
      forced_bucket: forced,
      confidence: 100,
      needs_review: false,
      reasons: [`Dipilih langsung oleh pengguna (${labelMap[forced]})`],
      durasi: dur,
      size_bytes: effectiveSizeBytes,
      sha256: effectiveSha256,
      duplicate_of: dupExisting,
      preview_thumb_ready: res.thumb_ready,
      preview_audio_ready: false,
      source_path: effectiveSourcePath,
      thumb_path: res.thumb_ready ? thumbPath : null,
    };
  }

  const detectedRole: MediaRole =
    res.bucket === "detail" || res.bucket === "demo" ? res.bucket : "umum";

  return {
    item_id: params.itemId,
    original_name: effectiveOriginalName,
    relative_path: params.relativePath,
    media_kind: "video",
    detected_bucket: res.bucket,
    media_role: detectedRole,
    forced_bucket: null,
    confidence: res.confidence,
    needs_review: res.needs_review,
    reasons: res.reasons,
    durasi: dur,
    size_bytes: effectiveSizeBytes,
    sha256: effectiveSha256,
    duplicate_of: dupExisting,
    preview_thumb_ready: res.thumb_ready,
    preview_audio_ready: false,
    source_path: effectiveSourcePath,
    thumb_path: res.thumb_ready ? thumbPath : null,
  };
}

function markIntraBatchDuplicates(items: InternalSmartItem[]): void {
  const seen = new Map<string, string>();
  for (const item of items) {
    if (item.media_kind === "script" || item.media_kind === "unsupported") continue;
    if (item.duplicate_of) {
      if (!seen.has(item.sha256)) seen.set(item.sha256, item.duplicate_of);
      continue;
    }
    const prior = seen.get(item.sha256);
    if (prior) {
      item.duplicate_of = prior;
    } else {
      seen.set(item.sha256, item.original_name);
    }
  }
}

async function runPostScanEnrichment(job: InternalSmartJob): Promise<void> {
  markIntraBatchDuplicates(job.items);
  const cfg = loadCampaignConfig(job.campaign_id, job.ws_root);
  const isSingleMode = cfg.footage_mode === "single_per_video";

  // Ensure single-shot mode locks all non-explicitly-forced video items cleanly
  if (isSingleMode) {
    for (const it of job.items) {
      if (it.media_kind === "video" && (!it.forced_bucket || it.forced_bucket === "hybrid")) {
        it.detected_bucket = "umum";
        it.media_role = "hybrid";
        it.confidence = 100;
        it.needs_review = false;
        it.reasons = ["Mode 1 Video = 1 Footage (1-Shot Lengkap)"];
      }
    }
  }

  // Phase 2: Gemini Vision AI for video contact sheets (skip items forced, in single_per_video mode, or pinned by sha256)
  const shaOverrides = cfg.smart_classifier_hints?.sha256_overrides || {};
  if (job.ai_vision_requested && !isSingleMode && isGeminiConfigured()) {
    const videoCandidates = job.items.filter(
      (it) =>
        it.media_kind === "video" &&
        it.preview_thumb_ready &&
        it.thumb_path &&
        !it.duplicate_of &&
        !it.forced_bucket &&
        !shaOverrides[it.sha256]
    );

    if (videoCandidates.length) {
      const { verdicts, warning } = await classifyVideoContactSheetsWithGemini({
        items: videoCandidates.map((it) => ({
          item_id: it.item_id,
          original_name: it.original_name,
          relative_path: it.relative_path,
          contactSheetPath: it.thumb_path!,
        })),
        productTitle: cfg.title,
        productName: cfg.nama_produk || cfg.title,
        preset: cfg.preset || "umum",
      });

      if (warning) {
        job.ai_warning = warning;
      }

      for (const it of videoCandidates) {
        const v = verdicts.get(it.item_id);
        if (!v) continue;
        it.detected_bucket = v.bucket;
        it.media_role = v.bucket;
        it.confidence = v.confidence;
        it.needs_review = v.confidence < 74;
        it.ai_used = true;
        it.reasons = [`Vision AI: ${v.reason}`, ...it.reasons.filter((r) => !r.includes("Nama generik"))].slice(0, 3);
      }
    }
  }

  // Script-to-VO pairing (with optional Gemini transcription fallback for mismatched filenames)
  const ledger = loadLedger(job.campaign_id, job.ws_root);
  const scriptItems = job.items.filter((it) => it.detected_bucket === "script");
  const voItems = job.items.filter((it) => it.detected_bucket === "vo" && !it.duplicate_of);
  const scriptCleanTexts = new Map<string, string[]>();
  for (const sc of scriptItems) {
    if (sc.script_tokens) scriptCleanTexts.set(sc.item_id, sc.script_tokens);
  }

  pairScriptsToVos({
    scriptItems,
    scriptCleanTexts,
    voItems,
    existingLedgerVos: ledger.entries,
  });

  // Optional AI speech verification:
  // 1) disambiguate uncertain audio files (needs_review: VO vs BGM) even without scripts
  // 2) match unpaired scripts against unpaired VOs via actual spoken words
  const stillUnpairedScripts = scriptItems.filter(
    (s) => !s.paired_vo_item_id && !s.paired_vo_existing_filename
  );
  const pairedVoIds = new Set(scriptItems.map((s) => s.paired_vo_item_id).filter(Boolean));
  const stillUnpairedVos = voItems.filter((v) => !pairedVoIds.has(v.item_id));
  const ambiguousAudios = job.items.filter(
    (it) => it.media_kind === "audio" && !it.duplicate_of && it.needs_review
  );

  const audioToInspectMap = new Map<string, InternalSmartItem>();
  for (const it of ambiguousAudios) audioToInspectMap.set(it.item_id, it);
  if (stillUnpairedScripts.length > 0) {
    for (const vo of stillUnpairedVos) audioToInspectMap.set(vo.item_id, vo);
  }
  const audioToInspect = Array.from(audioToInspectMap.values()).slice(0, 8);

  if (job.ai_vision_requested && isGeminiConfigured() && audioToInspect.length > 0) {
    const voTranscriptTokens = new Map<string, string[]>();
    const bDir = stagingBatchDir(job.campaign_id, job.batch_id, job.ws_root);
    const cacheDir = path.join(bDir, "stt_cache");
    for (const aud of audioToInspect) {
      const { transcript, warning } = await transcribeShortVoWithGemini(aud.source_path, {
        productName: cfg.nama_produk || cfg.title,
        folderCache: cacheDir,
      });
      if (warning && !job.ai_warning) job.ai_warning = warning;
      if (!transcript) continue;
      if (transcript.trim().toUpperCase() === "[MUSIK_SAJA]") {
        aud.detected_bucket = "bgm";
        aud.confidence = 90;
        aud.needs_review = false;
        aud.ai_used = true;
        aud.reasons = ["AI Audio: terdeteksi musik tanpa ucapan"];
      } else {
        const allWords = transcript
          .toLowerCase()
          .split(/[^a-z0-9\u00c0-\u024f]+/i)
          .filter(Boolean);
        if (allWords.length >= 3) {
          aud.detected_bucket = "vo";
          aud.confidence = Math.max(aud.confidence, 88);
          aud.needs_review = false;
          aud.ai_used = true;
          const excerpt = transcript.trim().replace(/\s+/g, " ").slice(0, 52);
          aud.reasons = [
            `AI Audio: "${excerpt}${transcript.length > 52 ? "..." : ""}"`,
            ...aud.reasons.filter((r) => !r.startsWith("AI Audio:")),
          ].slice(0, 3);
        }
        const toks = allWords.filter((w) => w.length >= 3);
        if (toks.length) voTranscriptTokens.set(aud.item_id, toks);
      }
    }
    if (voTranscriptTokens.size > 0 && stillUnpairedScripts.length > 0) {
      pairScriptsToVos({
        scriptItems,
        scriptCleanTexts,
        voItems: job.items.filter((it) => it.detected_bucket === "vo" && !it.duplicate_of),
        existingLedgerVos: ledger.entries,
        voTranscriptTokens,
      });
    }
  }

  job.updated_at = nowIso();
}

export function getSmartImportCapabilities(): { ai_vision_available: boolean } {
  return { ai_vision_available: isGeminiConfigured() };
}

export function getSmartImportJob(
  campaignId: string,
  batchId: string
): SmartImportJobSummary {
  const job = activeJobs.get(jobKey(campaignId, batchId));
  if (!job) {
    throw new Error("Sesi pemindaian bahan pintar tidak ditemukan atau sudah kedaluwarsa.");
  }
  return toPublicSummary(job);
}

export function discardSmartImportJob(
  campaignId: string,
  batchId: string,
  wsRoot?: string | null
): void {
  activeJobs.delete(jobKey(campaignId, batchId));
  const bDir = stagingBatchDir(campaignId, batchId, wsRoot);
  if (fs.existsSync(bDir)) {
    fs.rmSync(bDir, { recursive: true, force: true });
  }
}

function expandLocalFolderPath(rawInput: string): string {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed || trimmed.includes("\0")) {
    throw new Error("Alamat folder tidak valid.");
  }
  const home = os.homedir();
  const expanded =
    trimmed === "~"
      ? home
      : trimmed.startsWith("~/") || trimmed.startsWith("~\\")
        ? path.join(home, trimmed.slice(2))
        : trimmed;
  const resolved = path.resolve(expanded);
  if (isForbiddenBrowsePath(resolved)) {
    throw new Error(`Folder sistem '${resolved}' tidak diizinkan untuk dipindai.`);
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Folder tidak ditemukan: '${resolved}'.`);
  }
  return resolved;
}

function collectFilesRecursive(
  rootDir: string,
  currentDir: string,
  depth: number,
  out: Array<{ fullPath: string; relPath: string; sizeBytes: number }>,
  videoOnly = false
): void {
  if (depth > MAX_SCAN_DEPTH || out.length >= MAX_SCAN_FILES) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const ent of entries) {
    if (out.length >= MAX_SCAN_FILES) break;
    if (
      !ent.name ||
      ent.name.startsWith(".") ||
      ent.name.startsWith("._") ||
      ent.name === "node_modules" ||
      ent.name === "Thumbs.db"
    ) {
      continue;
    }
    const full = path.join(currentDir, ent.name);
    if (ent.isDirectory()) {
      collectFilesRecursive(rootDir, full, depth + 1, out, videoOnly);
    } else if (ent.isFile()) {
      const kind = detectMediaKind(ent.name, videoOnly);
      if (kind === "unsupported") continue;
      try {
        const st = fs.statSync(full);
        if (st.size < (videoOnly ? 1024 : 1)) continue;
        out.push({
          fullPath: full,
          relPath: path.relative(rootDir, full).replace(/\\/g, "/"),
          sizeBytes: st.size,
        });
      } catch {
        // ignore unreadable file
      }
    }
  }
}

export async function startLocalFolderSmartScan(params: {
  campaignId: string;
  folderPath: string;
  skipDuplicate: boolean;
  useAiVision: boolean;
  forcedBucket?: ForcedFootageBucket | null;
  videoOnly?: boolean;
  wsRoot?: string | null;
}): Promise<SmartImportJobSummary> {
  const { campaignId, folderPath, skipDuplicate, useAiVision, forcedBucket, videoOnly = false, wsRoot } = params;
  const cfg = loadCampaignConfig(campaignId, wsRoot);
  const resolvedDir = expandLocalFolderPath(folderPath);

  const collected: Array<{ fullPath: string; relPath: string; sizeBytes: number }> = [];
  collectFilesRecursive(resolvedDir, resolvedDir, 0, collected, videoOnly);
  if (!collected.length) {
    throw new Error(
      videoOnly
        ? `Tidak ditemukan file video .mp4 atau .mov di folder '${path.basename(resolvedDir)}'.`
        : `Tidak ada berkas audio, video, atau skrip yang didukung di folder '${path.basename(resolvedDir)}'.`
    );
  }

  const batchId = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const bDir = stagingBatchDir(campaignId, batchId, wsRoot);
  const thumbDir = path.join(bDir, "thumbs");
  fs.mkdirSync(thumbDir, { recursive: true });

  const job: InternalSmartJob = {
    batch_id: batchId,
    campaign_id: campaignId,
    ws_root: wsRoot ?? null,
    source_mode: "local_scan",
    source_label: resolvedDir,
    source_root: resolvedDir,
    skip_duplicate: skipDuplicate,
    ai_vision_requested: useAiVision,
    ai_vision_available: isGeminiConfigured(),
    ai_warning: null,
    status: "scanning",
    total_files: collected.length,
    processed_files: 0,
    error: null,
    items: [],
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  activeJobs.set(jobKey(campaignId, batchId), job);

  // Run scan asynchronously with bounded concurrency of 3
  void (async () => {
    try {
      const existingHashes = await buildExistingHashLookup(campaignId, wsRoot);
      const indexed = collected.map((f, idx) => ({ f, idx }));
      const results: InternalSmartItem[] = new Array(collected.length);

      const workers = Array.from({ length: Math.min(3, indexed.length) }, async () => {
        while (indexed.length > 0) {
          const next = indexed.shift();
          if (!next) break;
          const itemId = `it_${next.idx + 1}_${Math.random().toString(36).slice(2, 6)}`;
          const hash = await hashFileStream(next.f.fullPath);
          const analyzed = await analyzeStagedItem({
            itemId,
            sourcePath: next.f.fullPath,
            originalName: path.basename(next.f.fullPath),
            relativePath: next.f.relPath,
            sizeBytes: next.f.sizeBytes,
            sha256: hash,
            thumbDir,
            existingHashes,
            hints: cfg.smart_classifier_hints,
            forcedBucket: forcedBucket ?? null,
            campaignFootageMode: cfg.footage_mode,
            videoOnly,
          });
          results[next.idx] = analyzed;
          job.processed_files += 1;
          job.updated_at = nowIso();
        }
      });

      await Promise.all(workers);
      job.items = results.filter(Boolean);
      await runPostScanEnrichment(job);
      job.status = "ready";
      job.updated_at = nowIso();
    } catch (err: any) {
      job.status = "failed";
      job.error = err?.message || "Gagal memindai folder lokal.";
      job.updated_at = nowIso();
    }
  })();

  return toPublicSummary(job);
}

export async function addStreamedFileToSmartBatch(params: {
  campaignId: string;
  batchId?: string | null;
  originalName: string;
  relativePath: string;
  tempPath: string;
  sizeBytes: number;
  sha256: string;
  skipDuplicate: boolean;
  useAiVision: boolean;
  forcedBucket?: ForcedFootageBucket | null;
  videoOnly?: boolean;
  wsRoot?: string | null;
}): Promise<{ batch_id: string; item: SmartClassifiedItem }> {
  const {
    campaignId,
    originalName,
    relativePath,
    tempPath,
    sizeBytes,
    sha256,
    skipDuplicate,
    useAiVision,
    forcedBucket,
    videoOnly = false,
    wsRoot,
  } = params;

  const cfg = loadCampaignConfig(campaignId, wsRoot);
  const batchId = slugAman(params.batchId || "", `up_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const key = jobKey(campaignId, batchId);

  const bDir = stagingBatchDir(campaignId, batchId, wsRoot);
  const filesDir = path.join(bDir, "files");
  const thumbDir = path.join(bDir, "thumbs");
  fs.mkdirSync(filesDir, { recursive: true });
  fs.mkdirSync(thumbDir, { recursive: true });

  let job = activeJobs.get(key);
  if (!job) {
    job = {
      batch_id: batchId,
      campaign_id: campaignId,
      ws_root: wsRoot ?? null,
      source_mode: "upload",
      source_label: videoOnly ? "Unggahan Folder Video (MP4/MOV)" : "Unggahan Folder Campuran",
      source_root: null,
      skip_duplicate: skipDuplicate,
      ai_vision_requested: useAiVision,
      ai_vision_available: isGeminiConfigured(),
      ai_warning: null,
      status: "scanning",
      total_files: 0,
      processed_files: 0,
      error: null,
      items: [],
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    activeJobs.set(key, job);
  }

  const itemId = `it_${job.items.length + 1}_${Math.random().toString(36).slice(2, 6)}`;
  const safeName = bersihkanNamaFile(originalName, "media.bin");
  const stagedPath = path.join(filesDir, `${itemId}_${safeName}`);
  moveFileSafely(tempPath, stagedPath);

  const existingHashes = await buildExistingHashLookup(campaignId, wsRoot);
  const analyzed = await analyzeStagedItem({
    itemId,
    sourcePath: stagedPath,
    originalName: safeName,
    relativePath: relativePath || safeName,
    sizeBytes,
    sha256,
    thumbDir,
    existingHashes,
    hints: cfg.smart_classifier_hints,
    forcedBucket: forcedBucket ?? null,
    campaignFootageMode: cfg.footage_mode,
    videoOnly,
  });

  job.items.push(analyzed);
  job.total_files = job.items.length;
  job.processed_files = job.items.length;
  job.updated_at = nowIso();

  return { batch_id: batchId, item: toPublicSummary(job).items.at(-1)! };
}

export async function finalizeUploadSmartBatch(params: {
  campaignId: string;
  batchId: string;
  useAiVision?: boolean;
}): Promise<SmartImportJobSummary> {
  const job = activeJobs.get(jobKey(params.campaignId, params.batchId));
  if (!job) {
    throw new Error("Batch unggahan pintar tidak ditemukan.");
  }
  if (typeof params.useAiVision === "boolean") {
    job.ai_vision_requested = params.useAiVision;
  }
  await runPostScanEnrichment(job);
  job.status = "ready";
  job.updated_at = nowIso();
  return toPublicSummary(job);
}

export function resolveStagingPreviewFile(params: {
  campaignId: string;
  batchId: string;
  itemId: string;
  kind: "thumb" | "audio";
  wsRoot?: string | null;
}): string {
  const job = activeJobs.get(jobKey(params.campaignId, params.batchId));
  if (!job) {
    throw new Error("Sesi preview tidak ditemukan.");
  }
  const item = job.items.find((it) => it.item_id === params.itemId);
  if (!item) {
    throw new Error("Item preview tidak ditemukan.");
  }
  const bDir = stagingBatchDir(params.campaignId, params.batchId, params.wsRoot);

  if (params.kind === "thumb") {
    if (!item.thumb_path || !fs.existsSync(item.thumb_path)) {
      throw new Error("Thumbnail belum tersedia.");
    }
    return assertPathInside(item.thumb_path, path.join(bDir, "thumbs"), "Thumbnail");
  }

  if (item.media_kind !== "audio" || !fs.existsSync(item.source_path)) {
    throw new Error("Berkas audio preview tidak ditemukan.");
  }
  const allowedBase = job.source_mode === "upload" ? path.join(bDir, "files") : job.source_root!;
  return assertPathInside(item.source_path, allowedBase, "Audio preview");
}

function learnHintsFromCorrection(
  cfg: ReturnType<typeof loadCampaignConfig>,
  item: InternalSmartItem,
  finalBucket: AssetBucket
): number {
  const { folderSlugs, prefixToken } = tokenizeRelativePath(item.relative_path);
  const hints: SmartClassifierHints = {
    folder_tokens: { ...(cfg.smart_classifier_hints?.folder_tokens || {}) },
    prefix_tokens: { ...(cfg.smart_classifier_hints?.prefix_tokens || {}) },
    sha256_overrides: { ...(cfg.smart_classifier_hints?.sha256_overrides || {}) },
  };
  let learned = 0;

  if (item.sha256 && hints.sha256_overrides![item.sha256] !== finalBucket) {
    hints.sha256_overrides![item.sha256] = finalBucket;
    learned++;
  }

  const genericWords = new Set(["bahan", "folder", "asset", "assets", "media", "file", "files", "raw", "new"]);

  const directFolder = folderSlugs.length ? folderSlugs[folderSlugs.length - 1] : null;
  if (directFolder && directFolder.length >= 2 && !genericWords.has(directFolder) && !/^\d+$/.test(directFolder)) {
    if (hints.folder_tokens![directFolder] !== finalBucket) {
      hints.folder_tokens![directFolder] = finalBucket;
      learned++;
    }
  }
  if (
    prefixToken &&
    prefixToken.length >= 2 &&
    !/^\d+$/.test(prefixToken) &&
    !/^(img|vid|aud|mv|mov)$/i.test(prefixToken)
  ) {
    if (hints.prefix_tokens![prefixToken] !== finalBucket) {
      hints.prefix_tokens![prefixToken] = finalBucket;
      learned++;
    }
  }

  cfg.smart_classifier_hints = hints;
  return learned;
}

export interface SmartCommitDecision {
  item_id: string;
  final_bucket: SmartBucketTarget;
  media_role?: MediaRole;
  paired_vo_item_id?: string | null;
  paired_vo_existing_filename?: string | null;
}

export function commitSmartImportBatch(params: {
  campaignId: string;
  batchId: string;
  decisions: SmartCommitDecision[];
  skipDuplicate: boolean;
  wsRoot?: string | null;
}): {
  committed_count: number;
  skipped_duplicates: number;
  scripts_linked: number;
  learned_hints_count: number;
  by_bucket: Record<AssetBucket | "script", number>;
  committed_video_paths: string[];
} {
  const { campaignId, batchId, decisions, skipDuplicate, wsRoot } = params;
  const key = jobKey(campaignId, batchId);
  const job = activeJobs.get(key);
  if (!job) {
    throw new Error("Sesi impor pintar tidak ditemukan atau sudah selesai.");
  }

  job.status = "committing";
  const cDir = campaignDir(campaignId, wsRoot);
  ensureCampaignDirs(cDir);
  const cfg = loadCampaignConfig(campaignId, wsRoot);
  const ledger = loadLedger(campaignId, wsRoot);

  const byBucket: Record<AssetBucket | "script", number> = {
    vo: 0,
    detail: 0,
    demo: 0,
    umum: 0,
    bgm: 0,
    script: 0,
  };
  let skippedDuplicates = 0;
  let scriptsLinked = 0;
  let learnedHintsCount = 0;
  const committedVideoPaths: string[] = [];

  const decisionMap = new Map(decisions.map((d) => [d.item_id, d]));
  const batchVoIdToFinalName = new Map<string, string>();
  const batchVoEntryByName = new Map<string, LedgerEntry>();

  const transferFile = (src: string, dest: string) => {
    if (job.source_mode === "upload") {
      moveFileSafely(src, dest);
    } else {
      copyOrHardlinkSafely(src, dest);
    }
  };

  try {
    // Pass 1: Commit media buckets (vo, detail, demo, umum, bgm)
    for (const item of job.items) {
      const dec = decisionMap.get(item.item_id);
      const target = dec ? dec.final_bucket : item.detected_bucket;
      if (target === "ignore" || target === "script") continue;
      if (!fs.existsSync(item.source_path)) continue;

      // Enforce media-kind compatibility cleanly
      if ((target === "vo" || target === "bgm") && item.media_kind !== "audio") continue;
      if ((target === "detail" || target === "demo" || target === "umum") && item.media_kind !== "video") {
        continue;
      }

      if (target !== item.detected_bucket) {
        learnedHintsCount += learnHintsFromCorrection(cfg, item, target);
      }

      const dupEntry =
        target !== "bgm"
          ? ledger.entries.find(
              (e) => e.sha256 === item.sha256 || e.sha256_raw === item.sha256
            )
          : undefined;

      if (dupEntry) {
        if (!isLedgerEntryConsumed(dupEntry)) {
          if (dupEntry.status === "reserved") {
            saveLedger(ledger, wsRoot);
            releaseBankBahanAsset(campaignId, dupEntry.id, wsRoot);
            const refreshed = loadLedger(campaignId, wsRoot);
            ledger.entries = refreshed.entries;
          }
          const latestDup = ledger.entries.find((e) => e.id === dupEntry.id);
          if (latestDup && latestDup.bucket !== target && target !== "bgm") {
            const oldPath = path.join(cDir, "_bank_bahan", latestDup.bucket, latestDup.filename);
            const destDir = path.join(cDir, "_bank_bahan", target);
            const dest = uniqueDestPath(destDir, latestDup.filename);
            if (fs.existsSync(oldPath)) {
              moveFileSafely(oldPath, dest.path);
              latestDup.filename = dest.filename;
            }
            latestDup.bucket = target;
            latestDup.media_role = target === "detail" || target === "demo" ? target : latestDup.media_role;
            byBucket[target]++;
            if (target === "detail" || target === "demo" || target === "umum") {
              committedVideoPaths.push(dest.path);
            }
            continue;
          }
        }
        if (skipDuplicate) {
          skippedDuplicates++;
          continue;
        }
        throw new Error(`Duplikasi ditolak: '${item.original_name}' sudah ada di Project ini.`);
      }

      const safeName = bersihkanNamaFile(item.original_name, "media.bin");
      const destDir = path.join(cDir, "_bank_bahan", target);
      const dest = uniqueDestPath(destDir, safeName);
      transferFile(item.source_path, dest.path);

      if (target === "bgm") {
        byBucket.bgm++;
        continue;
      }

      let resolvedRole: MediaRole | undefined;
      if (target === "detail" || target === "demo") {
        resolvedRole = target;
      } else if (target === "umum") {
        resolvedRole =
          dec?.media_role === "hybrid" ||
          item.media_role === "hybrid" ||
          item.forced_bucket === "hybrid" ||
          cfg.footage_mode === "single_per_video"
            ? "hybrid"
            : "umum";
      }

      const entry: LedgerEntry = {
        id: `${target}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        sha256: item.sha256,
        sha256_raw: item.sha256,
        filename: dest.filename,
        bucket: target,
        ...(resolvedRole ? { media_role: resolvedRole } : {}),
        status: "available",
        durasi: item.durasi,
        size_bytes: item.size_bytes,
        script_file: null,
        assigned_video_id: null,
        added_at: nowIso(),
        reserved_at: null,
        consumed_at: null,
        usage_render_count: 0,
        last_rendered_video_id: null,
      };
      ledger.entries.push(entry);
      byBucket[target]++;
      if (target === "detail" || target === "demo" || target === "umum") {
        committedVideoPaths.push(dest.path);
      }

      if (target === "vo") {
        batchVoIdToFinalName.set(item.item_id, dest.filename);
        batchVoEntryByName.set(dest.filename, entry);
      }
    }

    // Pass 2: Commit scripts into _bank_bahan/vo and attach to paired VOs
    for (const item of job.items) {
      const dec = decisionMap.get(item.item_id);
      const target = dec ? dec.final_bucket : item.detected_bucket;
      if (target !== "script" || item.media_kind !== "script") continue;
      if (!fs.existsSync(item.source_path)) continue;

      const voDir = path.join(cDir, "_bank_bahan", "vo");
      const safeName = bersihkanNamaFile(item.original_name, "skrip.txt");
      const dest = uniqueDestPath(voDir, safeName);
      transferFile(item.source_path, dest.path);
      byBucket.script++;

      const pairedVoItemId =
        dec && dec.paired_vo_item_id !== undefined ? dec.paired_vo_item_id : item.paired_vo_item_id;
      const pairedExisting =
        dec && dec.paired_vo_existing_filename !== undefined
          ? dec.paired_vo_existing_filename
          : item.paired_vo_existing_filename;

      let targetVoEntry: LedgerEntry | undefined;
      if (pairedVoItemId && batchVoIdToFinalName.has(pairedVoItemId)) {
        const voName = batchVoIdToFinalName.get(pairedVoItemId)!;
        targetVoEntry = batchVoEntryByName.get(voName);
      } else if (pairedExisting) {
        targetVoEntry = ledger.entries.find(
          (e) => e.bucket === "vo" && e.filename === pairedExisting
        );
      } else {
        const stem = path.basename(dest.filename, path.extname(dest.filename)).toLowerCase();
        targetVoEntry = ledger.entries.find(
          (e) =>
            e.bucket === "vo" &&
            path.basename(e.filename, path.extname(e.filename)).toLowerCase() === stem
        );
      }

      if (targetVoEntry) {
        targetVoEntry.script_file = dest.filename;
        scriptsLinked++;
      }
    }

    if (learnedHintsCount > 0) {
      saveCampaignConfig(cfg, wsRoot);
    }
    saveLedger(ledger, wsRoot);
    job.status = "committed";

    // Cleanup staging folder and job cache
    discardSmartImportJob(campaignId, batchId, wsRoot);

    const committedCount =
      byBucket.vo + byBucket.detail + byBucket.demo + byBucket.umum + byBucket.bgm + byBucket.script;

    return {
      committed_count: committedCount,
      skipped_duplicates: skippedDuplicates,
      scripts_linked: scriptsLinked,
      learned_hints_count: learnedHintsCount,
      by_bucket: byBucket,
      committed_video_paths: committedVideoPaths,
    };
  } catch (err) {
    job.status = "ready";
    throw err;
  }
}
