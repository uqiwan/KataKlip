import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  EKSTENSI_AUDIO,
  EKSTENSI_SKRIP,
  EKSTENSI_VIDEO,
  EKSTENSI_VIDEO_MASUK,
  inferRecommendedFootageMode,
  PRESET_GAYA_EDIT,
  PRESET_KATEGORI_PRODUK,
  resolusiOutputDefault,
  resolusiWorkspaceDefault,
  ukuranFontDariPreset,
} from "./config.ts";
import { perbaruiOverlayRencana, eksporFinal, validasiSinkronDanAlur } from "./edl.ts";
import {
  adaptCtaForPlatform,
  buatDanSimpanPaketUpload,
  labelPlatform,
} from "./export_package.ts";
import { ambilThumbnailSlot, durasiFile, ensureRenderableVideoFile, jadwalkanNormalisasiSumberProyek } from "./ffmpeg.ts";
import {
  buatKonfigurasiDefault,
  terapkanPresetKualitas,
} from "./config.ts";
import {
  bersihkanNamaFile,
  muatRencana,
  pathOutputProyek,
  simpanRencana,
} from "./project.ts";
import {
  buildDownloadVideoStem,
  buildHierarchyVideoStem,
  buildOrderConceptDownloadStem,
  extractScriptCodeInfo,
  formatConsistentScriptTitle,
} from "../../shared/scriptNaming.ts";
import { evaluateDualFootageRequirements } from "../../src/utils/clipcutProEditorRules.ts";
import { assignCameraMotionToSlots } from "../../shared/clipcutCameraMotion.ts";
import type { ZipEntryInput } from "./zip_stream.ts";
import { atomicWriteJsonSync, hashFileStream } from "./utils/fs_safe.ts";
import type {
  AssetBucket,
  AssetStatus,
  BgmMood,
  BrandKitSettings,
  CampaignConfig,
  CampaignSummary,
  ClipcutSourceOrigin,
  ColorLookPreset,
  CtaAnimasi,
  CtaGayaVisual,
  CtaIkon,
  CtaJenis,
  CtaPosisi,
  CtaSfxPreset,
  CtaWarnaTema,
  CustomEditPreset,
  EditStylePreset,
  EfekLayoutBukti,
  ExportPackageMetadata,
  FontGaya,
  FootageMode,
  GagaswaraScriptBlueprint,
  LedgerEntry,
  MediaRole,
  MotionPresetId,
  MultiPlatformExportItem,
  MultiPlatformExportResult,
  OutputNamingFormat,
  PairingPolicy,
  PlatformTarget,
  ProjectLedger,
  ProjectTemplate,
  ProjectWithVideosItem,
  ProjectsWithVideosResponse,
  RecentClipCutVideoItem,
  RelatedOldClipItem,
  RelatedOldClipsResponse,
  Rencana,
  RenderQualityPreset,
  RitmeEditing,
  StrategiCta,
  StrategiHook,
  StudioSettings,
  SubtitlePosisi,
  SubtitleUkuranPreset,
  TransisiGaya,
  VideoOutputVersion,
  VideoUnitMeta,
  VideoUnitStatus,
  VideoUnitSummary,
  WatermarkPosisi,
} from "./types.ts";

const CAMPAIGNS_DIR = "_campaigns";
const ARCHIVE_DIR = "_arsip";
const STRATEGI_HOOK_ROTASI: StrategiHook[] = [
  "pain_callout",
  "larangan",
  "bukti_ekstrem",
  "curiosity_gap",
  "before_after",
  "value_anchor",
];
const STRATEGI_CTA_ROTASI: StrategiCta[] = [
  "manfaat_langsung",
  "urgensi_promo",
  "jaminan_kualitas",
];

export interface SessionState {
  last_campaign_id: string | null;
  last_video_id: string | null;
  last_proyek_key: string | null;
  output_dir?: string | null;
  studio_settings?: StudioSettings;
  updated_at: string;
}

export function defaultBrandKit(): BrandKitSettings {
  return {
    enabled: false,
    auto_apply_new_campaign: true,
    platform_target: "universal",
    mode_bingkai: "crop",
    gaya_edit: "ugc_natural",
    profil_warna: "natural_crisp",
    transisi_gaya: "none",
    motion_preset: "dynamic",
    efek_vignette: false,
    hook_gaya_teks: "box_kontras",
    hook_warna_tekanan: "kuning",
    hook_animasi_mode: "instant_pop",
    cta_text_default: "Cek produknya di tautan sekarang!",
    cta_gaya_visual: "floating_pill",
    cta_warna_tema: "neutral_contrast",
    cta_animasi: "shimmer_pop",
    subtitle_ukuran: "sedang",
    subtitle_posisi: "standar",
    font_gaya: "tebal_modern",
    watermark_text: "",
    watermark_posisi: "kanan_atas",
    bgm_aktif: true,
    bgm_volume: 0.22,
    sfx_aktif: true,
    vo_mastering: true,
  };
}

export function normalizeBrandKit(raw?: Partial<BrandKitSettings> | null): BrandKitSettings {
  const def = defaultBrandKit();
  if (!raw || typeof raw !== "object") return def;
  const volNum = Number(raw.bgm_volume);
  const bgm_volume = Number.isFinite(volNum)
    ? Math.max(0.05, Math.min(0.6, Number(volNum.toFixed(2))))
    : def.bgm_volume;
  const rawTr = String(raw.transisi_gaya || "none").toLowerCase();
  const normTransisi =
    rawTr === "quick_fade" || rawTr === "soft_dissolve"
      ? "quick_fade"
      : rawTr === "whip_slide"
        ? "whip_slide"
        : rawTr === "micro_flash" || rawTr === "key_flash"
          ? "micro_flash"
          : "none";
  return {
    enabled: Boolean(raw.enabled),
    auto_apply_new_campaign: raw.auto_apply_new_campaign !== undefined ? Boolean(raw.auto_apply_new_campaign) : def.auto_apply_new_campaign,
    platform_target: (raw.platform_target || def.platform_target) as PlatformTarget,
    mode_bingkai: raw.mode_bingkai === "blur" ? "blur" : "crop",
    gaya_edit: (raw.gaya_edit || def.gaya_edit) as EditStylePreset,
    profil_warna: (raw.profil_warna || def.profil_warna) as ColorLookPreset,
    transisi_gaya: normTransisi as any,
    motion_preset: (raw.motion_preset || def.motion_preset || "dynamic") as any,
    efek_vignette: raw.efek_vignette !== undefined ? Boolean(raw.efek_vignette) : def.efek_vignette,
    hook_gaya_teks: raw.hook_gaya_teks === "outline" ? "outline" : "box_kontras",
    hook_warna_tekanan: raw.hook_warna_tekanan === "merah" ? "merah" : "kuning",
    hook_animasi_mode:
      raw.hook_animasi_mode === "ketik_cepat" || raw.hook_animasi_mode === "statis"
        ? raw.hook_animasi_mode
        : "instant_pop",
    cta_text_default:
      typeof raw.cta_text_default === "string" && raw.cta_text_default.trim()
        ? raw.cta_text_default.trim().slice(0, 120)
        : def.cta_text_default,
    cta_gaya_visual: (raw.cta_gaya_visual || def.cta_gaya_visual) as CtaGayaVisual,
    cta_warna_tema: (raw.cta_warna_tema || def.cta_warna_tema) as CtaWarnaTema,
    cta_animasi: (raw.cta_animasi || def.cta_animasi) as CtaAnimasi,
    subtitle_ukuran: (raw.subtitle_ukuran || def.subtitle_ukuran) as SubtitleUkuranPreset,
    subtitle_posisi: (raw.subtitle_posisi || def.subtitle_posisi) as SubtitlePosisi,
    font_gaya: (raw.font_gaya || def.font_gaya) as FontGaya,
    watermark_text: sanitizeWatermarkText(raw.watermark_text || ""),
    watermark_posisi: (raw.watermark_posisi || def.watermark_posisi) as WatermarkPosisi,
    bgm_aktif: raw.bgm_aktif !== undefined ? Boolean(raw.bgm_aktif) : def.bgm_aktif,
    bgm_volume,
    sfx_aktif: raw.sfx_aktif !== undefined ? Boolean(raw.sfx_aktif) : def.sfx_aktif,
    vo_mastering: raw.vo_mastering !== undefined ? Boolean(raw.vo_mastering) : def.vo_mastering,
  };
}

export function defaultStudioSettings(): StudioSettings {
  return {
    output_naming_format: "product_title",
    render_quality_preset: "cepat_720p",
    jumlah_worker_render:
      os.freemem() / (1024 * 1024 * 1024) < 2.2 || (os.cpus()?.length || 1) <= 2
        ? 1
        : Math.min(3, Math.max(1, Math.floor((os.cpus()?.length || 2) / 2))),
    brand_kit: defaultBrandKit(),
  };
}

export function sanitizeWatermarkText(raw: unknown): string {
  return String(raw || "")
    .replace(/[\r\n\t\0<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 32);
}

export function normalizeStudioSettings(raw?: Partial<StudioSettings> | null): StudioSettings {
  const def = defaultStudioSettings();
  const fmtRaw = String(raw?.output_naming_format || def.output_naming_format);
  const output_naming_format: OutputNamingFormat =
    fmtRaw === "id" ||
    fmtRaw === "order_title" ||
    fmtRaw === "product_title" ||
    fmtRaw === "date_product" ||
    fmtRaw === "hierarchy"
      ? fmtRaw
      : def.output_naming_format;
  const qualRaw = String(raw?.render_quality_preset || def.render_quality_preset);
  const render_quality_preset: RenderQualityPreset =
    qualRaw === "standar_1080p" || qualRaw === "tinggi_1080p" ? qualRaw : "cepat_720p";
  const workerNum = Number(raw?.jumlah_worker_render ?? def.jumlah_worker_render);
  const jumlah_worker_render = Number.isFinite(workerNum)
    ? Math.max(1, Math.min(4, Math.round(workerNum)))
    : def.jumlah_worker_render;
  return {
    output_naming_format,
    render_quality_preset,
    jumlah_worker_render,
    brand_kit: normalizeBrandKit(raw?.brand_kit),
  };
}

export interface AutoPairPlanItem {
  vo: LedgerEntry;
  skrip_file: string | null;
  detail: LedgerEntry[];
  demo: LedgerEntry[];
  umum: LedgerEntry[];
  total_durasi_footage: number;
  target_durasi: number;
  mode_used?: FootageMode;
  pairing_strategy?:
    | "balanced_demo_detail"
    | "single_shot"
    | "shared_master_slice"
    | "demo_punch_in_fallback";
  shared_entry_ids?: string[];
  segment_slice_index?: number;
  segment_slice_total?: number;
  virtual_punch_in_detail?: boolean;
  existing_video_id?: string;
  existing_video_title?: string;
  note?: string;
}

export interface PreflightGateInfo {
  status: "ready" | "warning" | "blocked";
  can_proceed: boolean;
  blocking_issues: string[];
  warnings: string[];
  recommended_actions: Array<
    "upload_footage" | "upload_detail" | "upload_demo" | "switch_single_per_video" | "replace_blurry_clips"
  >;
}

export interface AutoPairPreview {
  footage_mode?: FootageMode;
  siap_dibuat: AutoPairPlanItem[];
  sisa_vo_kurang: Array<{
    vo: LedgerEntry;
    alasan: string;
    kurang_detail: number;
    kurang_demo: number;
    kurang_footage: number;
    kurang_durasi_detik: number;
  }>;
  ringkasan: {
    vo_tersedia: number;
    footage_tersedia: number;
    akan_dibuat: number;
    vo_menunggu_bahan: number;
    required_scripts?: number;
    butuh_detail_tambahan: number;
    butuh_demo_tambahan: number;
    butuh_footage_tambahan: number;
    butuh_durasi_tambahan: number;
    detail_tersedia?: number;
    demo_tersedia?: number;
    umum_tersedia?: number;
    hybrid_tersedia?: number;
    unique_videos_available?: number;
    shared_reuse_count?: number;
    virtual_punch_in_count?: number;
  };
  dual_footage_warnings?: string[];
  dual_footage_valid?: boolean;
  preflight_gate?: PreflightGateInfo;
}

export function slugAman(teks: string, fallback: string): string {
  const cleaned = String(teks || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "");
  return cleaned || fallback;
}

export function nowIso(): string {
  return new Date().toISOString();
}

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath: string): string {
  const fd = fs.openSync(filePath, "r");
  const hash = crypto.createHash("sha256");
  const chunk = Buffer.allocUnsafe(64 * 1024);
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      hash.update(bytesRead === chunk.length ? chunk : chunk.subarray(0, bytesRead));
    }
    return hash.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}

export function moveFileSafely(src: string, dest: string): void {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.renameSync(src, dest);
  } catch {
    fs.copyFileSync(src, dest);
    fs.unlinkSync(src);
  }
}

export function copyOrHardlinkSafely(src: string, dest: string): void {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest)) return;
  try {
    fs.linkSync(src, dest);
  } catch {
    fs.copyFileSync(src, dest);
  }
}

export function uniqueDestPath(dir: string, filename: string): { path: string; filename: string } {
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(filename);
  const stem = path.basename(filename, ext);
  let candidate = filename;
  let counter = 2;
  while (fs.existsSync(path.join(dir, candidate))) {
    candidate = `${stem}_${counter}${ext}`;
    counter++;
  }
  return { path: path.join(dir, candidate), filename: candidate };
}

export function campaignsRoot(wsRoot?: string | null): string {
  const base = path.resolve(wsRoot || resolusiWorkspaceDefault());
  const dir = path.join(base, CAMPAIGNS_DIR);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function campaignDir(campaignId: string, wsRoot?: string | null): string {
  const safeId = slugAman(campaignId, "");
  if (!safeId || safeId.includes("/") || safeId.includes("..")) {
    throw new Error(`ID Project tidak valid: '${campaignId}'`);
  }
  return path.join(campaignsRoot(wsRoot), safeId);
}

export function makeProyekKey(campaignId: string, videoId: string): string {
  return `c:${campaignId}:${videoId}`;
}

export function parseProyekKey(
  proyekKey?: string | null
): { isCampaign: true; campaignId: string; videoId: string } | { isCampaign: false; legacyName: string } {
  const raw = String(proyekKey || "").trim();
  if (raw.startsWith("c:")) {
    const parts = raw.slice(2).split(":");
    if (parts.length >= 2 && parts[0] && parts[1]) {
      return { isCampaign: true, campaignId: parts[0], videoId: parts[1] };
    }
  }
  return { isCampaign: false, legacyName: raw };
}

export function resolveProyekFolder(
  proyekKey: string,
  wsRoot?: string | null
): {
  folder: string;
  nama: string;
  campaignId: string | null;
  videoId: string | null;
  campaignSubdir: string | null;
} {
  const parsed = parseProyekKey(proyekKey);
  if (parsed.isCampaign) {
    const cDir = campaignDir(parsed.campaignId, wsRoot);
    const rawVid = String(parsed.videoId || "").trim();
    const rawSafe =
      /^[a-z0-9._-]+$/i.test(rawVid) && !rawVid.includes("..") ? rawVid : "";
    const vSafe = slugAman(rawVid, "");
    const rawDir = rawSafe ? path.join(cDir, "videos", rawSafe) : "";
    const resolvedVideoId =
      rawDir && fs.existsSync(rawDir) && fs.statSync(rawDir).isDirectory()
        ? rawSafe
        : vSafe;
    if (!resolvedVideoId) throw new Error(`ID Video tidak valid: '${parsed.videoId}'`);
    const vDir = path.join(cDir, "videos", resolvedVideoId);
    if (!fs.existsSync(vDir) || !fs.statSync(vDir).isDirectory()) {
      throw new Error(`Video '${resolvedVideoId}' pada Project '${parsed.campaignId}' tidak ditemukan.`);
    }
    return {
      folder: path.resolve(vDir),
      nama: resolvedVideoId,
      campaignId: parsed.campaignId,
      videoId: resolvedVideoId,
      campaignSubdir: parsed.campaignId,
    };
  }
  const base = path.resolve(wsRoot || resolusiWorkspaceDefault());
  const folder = path.resolve(base, parsed.legacyName);
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) {
    throw new Error(`Folder proyek '${proyekKey}' tidak ditemukan.`);
  }
  return {
    folder,
    nama: path.basename(folder),
    campaignId: null,
    videoId: null,
    campaignSubdir: null,
  };
}

export function resolveVideoOutputPath(
  proyekKey: string,
  wsRoot?: string | null,
  outputDir?: string | null
): string {
  const info = resolveProyekFolder(proyekKey, wsRoot);
  const outRoot = outputDir !== undefined ? outputDir : resolusiOutputDefault();
  const settings = getStudioSettings(wsRoot);
  const fmt = settings.output_naming_format;

  if (info.campaignId && info.videoId && fmt !== "id") {
    try {
      const cDir = campaignDir(info.campaignId, wsRoot);
      const vDir = path.join(cDir, "videos", info.videoId);
      const campCfg = loadCampaignConfig(info.campaignId, wsRoot);
      const meta = loadVideoMeta(vDir);
      const orderNum = Math.max(1, Number(meta.order || 1));
      const projectLabel = campCfg.nama_produk || campCfg.title || info.campaignId;
      const dateStr = new Date().toISOString().slice(0, 10);

      let customStem = info.videoId;
      if (fmt === "hierarchy") {
        customStem = buildHierarchyVideoStem({
          projectName: campCfg.project_name || campCfg.nama_produk || campCfg.title || info.campaignId,
          productName: campCfg.nama_produk || campCfg.title || info.campaignId,
          waveNumber: campCfg.wave_number ?? null,
          waveCode: campCfg.wave_code ?? null,
          order: orderNum,
          rawTitle: meta.title || info.videoId,
          fallbackId: info.videoId,
        });
      } else if (fmt === "order_title") {
        customStem = buildOrderConceptDownloadStem({
          order: orderNum,
          rawTitle: meta.title || info.videoId,
          fallbackId: info.videoId,
        });
      } else if (fmt === "product_title") {
        customStem = buildDownloadVideoStem({
          projectName: campCfg.project_name || projectLabel,
          productName: campCfg.nama_produk || projectLabel,
          waveNumber: campCfg.wave_number ?? null,
          waveCode: campCfg.wave_code ?? null,
          order: orderNum,
          rawTitle: meta.title || info.videoId,
          fallbackId: info.videoId,
        });
      } else if (fmt === "date_product") {
        customStem = `${dateStr}_${buildDownloadVideoStem({
          projectName: campCfg.project_name || projectLabel,
          productName: campCfg.nama_produk || projectLabel,
          waveNumber: campCfg.wave_number ?? null,
          waveCode: campCfg.wave_code ?? null,
          order: orderNum,
          rawTitle: meta.title || info.videoId,
          fallbackId: info.videoId,
        })}`;
      }
      return pathOutputProyek(
        info.nama,
        info.folder,
        outRoot,
        `${customStem}.mp4`,
        info.campaignSubdir
      );
    } catch {
      // fall through to default ID naming
    }
  }

  return pathOutputProyek(
    info.nama,
    info.folder,
    outRoot,
    null,
    info.campaignSubdir
  );
}

/* ---------------- Session & Studio Settings Persistence ---------------- */

export function getSession(wsRoot?: string | null): SessionState {
  const base = path.resolve(wsRoot || resolusiWorkspaceDefault());
  const p = path.join(base, "_session.json");
  if (fs.existsSync(p)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
      return {
        last_campaign_id: parsed.last_campaign_id || null,
        last_video_id: parsed.last_video_id || null,
        last_proyek_key: parsed.last_proyek_key || null,
        output_dir:
          typeof parsed.output_dir === "string" && parsed.output_dir.trim()
            ? parsed.output_dir.trim()
            : null,
        studio_settings: normalizeStudioSettings(parsed.studio_settings),
        updated_at: parsed.updated_at || nowIso(),
      };
    } catch {
      // ignore corrupt session
    }
  }
  return {
    last_campaign_id: null,
    last_video_id: null,
    last_proyek_key: null,
    output_dir: null,
    studio_settings: defaultStudioSettings(),
    updated_at: nowIso(),
  };
}

export function saveSession(
  patch: Partial<SessionState>,
  wsRoot?: string | null
): SessionState {
  const base = path.resolve(wsRoot || resolusiWorkspaceDefault());
  fs.mkdirSync(base, { recursive: true });
  const prev = getSession(base);
  const next: SessionState = {
    ...prev,
    ...patch,
    studio_settings: patch.studio_settings
      ? normalizeStudioSettings({ ...prev.studio_settings, ...patch.studio_settings })
      : normalizeStudioSettings(prev.studio_settings),
    updated_at: nowIso(),
  };
  atomicWriteJsonSync(path.join(base, "_session.json"), next);
  return next;
}

export function getStudioSettings(wsRoot?: string | null): StudioSettings {
  return normalizeStudioSettings(getSession(wsRoot).studio_settings);
}

export function saveStudioSettings(
  patch: Partial<StudioSettings>,
  wsRoot?: string | null
): StudioSettings {
  const prev = getStudioSettings(wsRoot);
  const merged = normalizeStudioSettings({
    ...prev,
    ...patch,
    brand_kit: patch.brand_kit
      ? { ...(prev.brand_kit || defaultBrandKit()), ...patch.brand_kit }
      : prev.brand_kit,
  });
  saveSession({ studio_settings: merged }, wsRoot);
  return merged;
}

const FORBIDDEN_OUTPUT_ROOTS = [
  "/",
  "/bin",
  "/sbin",
  "/usr",
  "/etc",
  "/var",
  "/dev",
  "/proc",
  "/sys",
  "/System",
  "/Library",
];

export function expandAndValidateOutputDir(rawInput: string): string {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed || trimmed.includes("\0")) {
    throw new Error("Alamat folder output tidak valid.");
  }
  const expanded =
    trimmed === "~"
      ? os.homedir()
      : trimmed.startsWith("~/") || trimmed.startsWith("~\\")
        ? path.join(os.homedir(), trimmed.slice(2))
        : trimmed;
  const resolved = path.resolve(expanded);

  for (const root of FORBIDDEN_OUTPUT_ROOTS) {
    if (
      resolved === root ||
      (root !== "/" &&
        resolved.startsWith(root + path.sep) &&
        !resolved.startsWith("/var/folders/") &&
        !resolved.startsWith("/private/var/folders/"))
    ) {
      throw new Error(`Folder sistem '${resolved}' tidak boleh digunakan sebagai folder output.`);
    }
  }

  fs.mkdirSync(resolved, { recursive: true });
  const st = fs.statSync(resolved);
  if (!st.isDirectory()) {
    throw new Error(`Path '${resolved}' bukan sebuah folder.`);
  }
  fs.accessSync(resolved, fs.constants.R_OK | fs.constants.W_OK);
  return resolved;
}

export function isForbiddenBrowsePath(resolved: string): boolean {
  for (const root of FORBIDDEN_OUTPUT_ROOTS) {
    if (
      resolved === root ||
      (root !== "/" &&
        resolved.startsWith(root + path.sep) &&
        !resolved.startsWith("/var/folders/") &&
        !resolved.startsWith("/private/var/folders/"))
    ) {
      return true;
    }
  }
  return false;
}

export function listLocalDirectories(rawInput?: string | null): {
  current_path: string;
  parent_path: string | null;
  can_go_up: boolean;
  directories: Array<{ name: string; path: string }>;
} {
  const home = os.homedir();
  const candidates: string[] = [];
  if (rawInput && String(rawInput).trim()) {
    const trimmed = String(rawInput).trim();
    const expanded =
      trimmed === "~"
        ? home
        : trimmed.startsWith("~/") || trimmed.startsWith("~\\")
          ? path.join(home, trimmed.slice(2))
          : trimmed;
    candidates.push(path.resolve(expanded));
    candidates.push(path.dirname(path.resolve(expanded)));
  }
  candidates.push(home);

  let current = home;
  for (const cand of candidates) {
    try {
      if (!isForbiddenBrowsePath(cand) && fs.existsSync(cand) && fs.statSync(cand).isDirectory()) {
        current = cand;
        break;
      }
    } catch {
      // try next candidate
    }
  }

  const parent = path.dirname(current);
  const canGoUp = parent !== current && !isForbiddenBrowsePath(parent);
  const directories: Array<{ name: string; path: string }> = [];
  try {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name.startsWith(".")) continue;
      if (ent.isDirectory()) {
        directories.push({
          name: ent.name,
          path: path.join(current, ent.name),
        });
      }
    }
    directories.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  } catch {
    // unreadable directory returns empty list cleanly
  }

  return {
    current_path: current,
    parent_path: canGoUp ? parent : null,
    can_go_up: canGoUp,
    directories,
  };
}

export function resolveInitialOutputDir(wsRoot?: string | null): string {
  const sess = getSession(wsRoot);
  if (sess.output_dir) {
    try {
      return expandAndValidateOutputDir(sess.output_dir);
    } catch {
      // Fall back safely to default if saved custom folder became unavailable
    }
  }
  const def = path.resolve(resolusiOutputDefault());
  try {
    fs.mkdirSync(def, { recursive: true });
  } catch {
    // ignore
  }
  return def;
}

/* ---------------- Campaign Structure & Ledger Helpers ---------------- */

export function ensureCampaignDirs(cDir: string): void {
  for (const sub of [
    "_bank_bahan/vo",
    "_bank_bahan/detail",
    "_bank_bahan/demo",
    "_bank_bahan/umum",
    "_bank_bahan/bgm",
    "_terpakai",
    "videos",
  ]) {
    fs.mkdirSync(path.join(cDir, sub), { recursive: true });
  }
}

export function loadCampaignConfig(campaignId: string, wsRoot?: string | null): CampaignConfig {
  const cDir = campaignDir(campaignId, wsRoot);
  const cfgPath = path.join(cDir, "_project.json");
  if (!fs.existsSync(cfgPath)) {
    throw new Error(`Project '${campaignId}' tidak ditemukan.`);
  }
  return JSON.parse(fs.readFileSync(cfgPath, "utf8")) as CampaignConfig;
}

export function saveCampaignConfig(cfg: CampaignConfig, wsRoot?: string | null): CampaignConfig {
  const cDir = campaignDir(cfg.id, wsRoot);
  ensureCampaignDirs(cDir);
  cfg.updated_at = nowIso();
  atomicWriteJsonSync(path.join(cDir, "_project.json"), cfg);
  return cfg;
}

export function loadLedger(campaignId: string, wsRoot?: string | null): ProjectLedger {
  const cDir = campaignDir(campaignId, wsRoot);
  const lp = path.join(cDir, "_ledger.json");
  if (!fs.existsSync(lp)) {
    const empty: ProjectLedger = { campaign_id: campaignId, entries: [] };
    atomicWriteJsonSync(lp, empty);
    return empty;
  }
  const raw = JSON.parse(fs.readFileSync(lp, "utf8")) as ProjectLedger;
  if (!Array.isArray(raw.entries)) raw.entries = [];
  return raw;
}

export function saveLedger(ledger: ProjectLedger, wsRoot?: string | null): void {
  const cDir = campaignDir(ledger.campaign_id, wsRoot);
  atomicWriteJsonSync(path.join(cDir, "_ledger.json"), ledger);
}

function loadVideoMeta(vDir: string, fallbackOrder = 1): VideoUnitMeta {
  const mp = path.join(vDir, "_video_meta.json");
  const vid = path.basename(vDir);
  if (fs.existsSync(mp)) {
    try {
      const m = JSON.parse(fs.readFileSync(mp, "utf8")) as VideoUnitMeta;
      return {
        id: m.id || vid,
        title: m.title || vid,
        order: Number(m.order ?? fallbackOrder),
        vo_file: m.vo_file ?? null,
        skrip_file: m.skrip_file ?? null,
        detail_files: Array.isArray(m.detail_files) ? m.detail_files : [],
        demo_files: Array.isArray(m.demo_files) ? m.demo_files : [],
        umum_files: Array.isArray(m.umum_files) ? m.umum_files : [],
        marked_ready: Boolean(m.marked_ready),
        created_at: m.created_at || nowIso(),
        updated_at: m.updated_at || nowIso(),
        rendered_at: m.rendered_at ?? null,
        output_file: m.output_file ?? null,
        output_path: m.output_path ?? null,
        notes: m.notes || "",
        ...(m.strategi_hook ? { strategi_hook: m.strategi_hook } : {}),
        ...(m.strategi_cta ? { strategi_cta: m.strategi_cta } : {}),
        ...(m.gaya_edit ? { gaya_edit: m.gaya_edit } : {}),
        ...(m.footage_mode ? { footage_mode: m.footage_mode } : {}),
        ...(m.pairing_strategy ? { pairing_strategy: m.pairing_strategy } : {}),
        ...(m.segment_slice_index !== undefined ? { segment_slice_index: m.segment_slice_index } : {}),
        ...(m.segment_slice_total !== undefined ? { segment_slice_total: m.segment_slice_total } : {}),
        ...(Array.isArray(m.shared_entry_ids) && m.shared_entry_ids.length
          ? { shared_entry_ids: m.shared_entry_ids }
          : {}),
        ...(m.virtual_punch_in_detail !== undefined
          ? { virtual_punch_in_detail: Boolean(m.virtual_punch_in_detail) }
          : {}),
        ...(m.variant_of !== undefined ? { variant_of: m.variant_of } : {}),
        ...(m.is_variant !== undefined ? { is_variant: Boolean(m.is_variant) } : {}),
        ...(m.hook_text_override !== undefined ? { hook_text_override: m.hook_text_override } : {}),
        ...(m.anti_duplikat_seed !== undefined ? { anti_duplikat_seed: m.anti_duplikat_seed } : {}),
        ...(Array.isArray(m.output_versions) && m.output_versions.length
          ? { output_versions: m.output_versions }
          : {}),
        ...(m.active_version != null ? { active_version: Number(m.active_version) } : {}),
      };
    } catch {
      // fallback below
    }
  }
  return {
    id: vid,
    title: vid,
    order: fallbackOrder,
    vo_file: null,
    skrip_file: null,
    detail_files: [],
    demo_files: [],
    umum_files: [],
    marked_ready: false,
    created_at: nowIso(),
    updated_at: nowIso(),
    rendered_at: null,
    output_file: null,
    notes: "",
  };
}

function saveVideoMeta(vDir: string, meta: VideoUnitMeta): VideoUnitMeta {
  meta.updated_at = nowIso();
  atomicWriteJsonSync(path.join(vDir, "_video_meta.json"), meta);
  return meta;
}

function readGagaswaraBlueprintFromDir(vDir: string): GagaswaraScriptBlueprint | null {
  const bpPath = path.join(vDir, "gagaswara_blueprint.json");
  if (!fs.existsSync(bpPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(bpPath, "utf8")) as GagaswaraScriptBlueprint;
    if (raw && Array.isArray(raw.segments)) return raw;
  } catch {
    // ignore malformed blueprint
  }
  return null;
}

export function saveGagaswaraBlueprintToBank(params: {
  campaignId: string;
  stem: string;
  blueprint: GagaswaraScriptBlueprint;
  wsRoot?: string | null;
}): string {
  const cDir = campaignDir(params.campaignId, params.wsRoot);
  const voDir = path.join(cDir, "_bank_bahan", "vo");
  fs.mkdirSync(voDir, { recursive: true });
  const safeStem = bersihkanNamaFile(params.stem, "gagaswara").replace(/\.+$/, "");
  const bpFilename = `${safeStem}.blueprint.json`;
  const bpPath = path.join(voDir, bpFilename);
  atomicWriteJsonSync(bpPath, params.blueprint);

  const ledger = loadLedger(params.campaignId, params.wsRoot);
  let changed = false;
  for (const e of ledger.entries) {
    if (
      e.bucket === "vo" &&
      path.basename(e.filename, path.extname(e.filename)).toLowerCase() === safeStem.toLowerCase()
    ) {
      e.blueprint_file = bpFilename;
      changed = true;
    }
  }
  if (changed) saveLedger(ledger, params.wsRoot);
  return bpFilename;
}

function writeVideoProyekJson(
  vDir: string,
  campCfg: CampaignConfig,
  meta: VideoUnitMeta
): void {
  const cDir = path.dirname(path.dirname(vDir));
  const bgmPoolDir = path.join(cDir, "_bank_bahan", "bgm");
  const bp = readGagaswaraBlueprintFromDir(vDir);
  const ledgerPath = path.join(cDir, "_ledger.json");
  const hybridFilenames = new Set<string>();
  if (fs.existsSync(ledgerPath)) {
    try {
      const rawLedger = JSON.parse(fs.readFileSync(ledgerPath, "utf8")) as ProjectLedger;
      for (const e of rawLedger.entries || []) {
        if (e.media_role === "hybrid") hybridFilenames.add(e.filename);
      }
    } catch {
      // ignore unreadable ledger
    }
  }
  const effectiveFootageMode: FootageMode =
    meta.footage_mode || campCfg.footage_mode || "multi_demo_detail";
  const mediaRoles: Record<string, MediaRole> = {};
  for (const f of meta.detail_files) mediaRoles[f] = "detail";
  for (const f of meta.demo_files) mediaRoles[f] = "demo";
  for (const f of meta.umum_files) {
    mediaRoles[f] =
      hybridFilenames.has(f) || effectiveFootageMode === "single_per_video" ? "hybrid" : "umum";
  }

  const presetDef = PRESET_KATEGORI_PRODUK[campCfg.preset] || PRESET_KATEGORI_PRODUK.umum;
  const hasCampaignBgm =
    fs.existsSync(bgmPoolDir) &&
    fs.readdirSync(bgmPoolDir).some((n) => EKSTENSI_AUDIO.has(path.extname(n).toLowerCase()));

  const strategiVideo: StrategiHook =
    meta.strategi_hook ||
    (campCfg.variasi_strategi_hook !== false
      ? STRATEGI_HOOK_ROTASI[(Math.max(1, Number(meta.order || 1)) - 1) % STRATEGI_HOOK_ROTASI.length]
      : "auto");

  const isFollowDefault =
    campCfg.cta_jenis === "follow" ||
    (!campCfg.cta_jenis &&
      (campCfg.platform_target === "reels" || campCfg.platform_target === "shorts"));
  const strategiCtaVideo: StrategiCta =
    meta.strategi_cta ||
    (isFollowDefault
      ? "sosial_follow"
      : campCfg.variasi_strategi_cta !== false
        ? STRATEGI_CTA_ROTASI[(Math.max(1, Number(meta.order || 1)) - 1) % STRATEGI_CTA_ROTASI.length]
        : "auto");

  const bgmVolRaw = Number(campCfg.bgm_volume ?? 0.22);
  const bgmVolume = Number.isFinite(bgmVolRaw) ? Math.max(0.05, Math.min(0.6, bgmVolRaw)) : 0.22;
  const speedLiftRaw = Number(campCfg.pacing_speed_lift ?? 1.05);
  const pacingSpeedLift = Number.isFinite(speedLiftRaw) ? Math.max(1.0, Math.min(1.25, speedLiftRaw)) : 1.05;
  const ritmeEditing: RitmeEditing =
    campCfg.ritme_editing === "santai" || campCfg.ritme_editing === "cepat"
      ? campCfg.ritme_editing
      : "standar";
  const subtitleUkuranFont = ukuranFontDariPreset(campCfg.subtitle_ukuran || "sedang");
  const subtitlePosisi: SubtitlePosisi =
    campCfg.subtitle_posisi === "bawah" || campCfg.subtitle_posisi === "agak_atas"
      ? campCfg.subtitle_posisi
      : "standar";
  const watermarkText = sanitizeWatermarkText(campCfg.watermark_text || "");
  const watermarkPosisi: WatermarkPosisi =
    campCfg.watermark_posisi === "kiri_atas" || campCfg.watermark_posisi === "bawah_kanan"
      ? campCfg.watermark_posisi
      : "kanan_atas";

  const gayaEdit: EditStylePreset = meta.gaya_edit || campCfg.gaya_edit || "custom";
  const gayaDef = gayaEdit !== "custom" ? PRESET_GAYA_EDIT[gayaEdit] : undefined;
  const overrideVideoPreset = Boolean(meta.gaya_edit && meta.gaya_edit !== campCfg.gaya_edit && gayaDef);

  const effHookWarna = overrideVideoPreset ? gayaDef!.hook_warna_tekanan : campCfg.hook_warna_tekanan || "kuning";
  const effHookGaya = overrideVideoPreset ? gayaDef!.hook_gaya_teks : campCfg.hook_gaya_teks || "box_kontras";
  const effHookAnim = overrideVideoPreset ? gayaDef!.hook_animasi_mode : campCfg.hook_animasi_mode || "instant_pop";
  const effCtaGaya = overrideVideoPreset ? gayaDef!.cta_gaya_visual : campCfg.cta_gaya_visual || "floating_pill";
  const effCtaTema = overrideVideoPreset ? gayaDef!.cta_warna_tema : campCfg.cta_warna_tema || "neutral_contrast";
  const effCtaAnim = overrideVideoPreset ? gayaDef!.cta_animasi : campCfg.cta_animasi || "shimmer_pop";
  const effCtaSfx = overrideVideoPreset ? gayaDef!.cta_sfx_preset : campCfg.cta_sfx_preset || "whoosh_click";
  const effFontGaya: FontGaya = overrideVideoPreset
    ? gayaDef!.font_gaya
    : campCfg.font_gaya === "rounded" || campCfg.font_gaya === "minimalis"
      ? campCfg.font_gaya
      : "tebal_modern";
  const effSubFont = overrideVideoPreset
    ? ukuranFontDariPreset(gayaDef!.subtitle_ukuran)
    : subtitleUkuranFont;
  const effRitme: RitmeEditing = overrideVideoPreset ? gayaDef!.ritme_editing : ritmeEditing;
  const effSpeedLift = overrideVideoPreset ? gayaDef!.pacing_speed_lift : pacingSpeedLift;
  const effBgmVol = overrideVideoPreset ? gayaDef!.bgm_volume : bgmVolume;
  const effBgmAktif = overrideVideoPreset ? gayaDef!.bgm_aktif : campCfg.bgm_aktif !== false;
  const effProfilWarna: ColorLookPreset = overrideVideoPreset
    ? gayaDef!.profil_warna
    : campCfg.profil_warna || "natural_crisp";
  const rawCampTransisi = String(
    overrideVideoPreset ? gayaDef!.transisi_gaya : campCfg.transisi_gaya || "none"
  ).toLowerCase();
  const effTransisiGaya: TransisiGaya =
    rawCampTransisi === "quick_fade" || rawCampTransisi === "soft_dissolve"
      ? "quick_fade"
      : rawCampTransisi === "whip_slide"
        ? "whip_slide"
        : rawCampTransisi === "micro_flash" || rawCampTransisi === "key_flash"
          ? "micro_flash"
          : "none";
  const effMotionPreset = campCfg.motion_preset || "dynamic";
  const effVignette = overrideVideoPreset ? gayaDef!.efek_vignette : Boolean(campCfg.efek_vignette);
  const effVoMaster = overrideVideoPreset ? gayaDef!.vo_mastering : campCfg.vo_mastering !== false;

  const hookOverride =
    typeof meta.hook_text_override === "string" && meta.hook_text_override.trim()
      ? meta.hook_text_override.trim()
      : null;

  const bpDaftarBukti = Array.isArray(bp?.daftar_bukti)
    ? bp!.daftar_bukti.map((s) => String(s || "").trim()).filter(Boolean)
    : [];

  const proyekJson = {
    nama_produk: bp?.product_name?.trim() || campCfg.nama_produk || campCfg.title,
    kategori_produk: bp?.product_category?.trim() || presetDef.kategori_produk,
    preset: campCfg.preset || "umum",
    daftar_bukti: bpDaftarBukti.length ? bpDaftarBukti : presetDef.daftar_bukti,
    hook_text: hookOverride || bp?.hook_overlay?.trim() || campCfg.hook_text_default || null,
    ...(hookOverride ? { hook_text_override: hookOverride } : {}),
    cta_text: bp?.cta_text?.trim() || campCfg.cta_text_default || null,
    cta_alasan: campCfg.cta_alasan_default || null,
    strategi_hook: strategiVideo,
    strategi_cta: strategiCtaVideo,
    ...(bp?.social_caption?.trim() ? { social_caption: bp.social_caption.trim() } : {}),
    ...(Array.isArray(bp?.hashtags) && bp.hashtags.length ? { hashtags: bp.hashtags } : {}),
    ...(bp?.angle?.trim() ? { angle: bp.angle.trim() } : {}),
    ...(Array.isArray(bp?.comment_starters) && bp.comment_starters.length
      ? { comment_starters: bp.comment_starters }
      : {}),
    bahasa: "id",
    larang_pakai_ulang_ketat:
      campCfg.pairing_policy !== undefined
        ? campCfg.pairing_policy === "strict_unique"
        : Boolean(campCfg.larang_pakai_ulang_ketat),
    pairing_policy:
      campCfg.pairing_policy === "strict_unique" || campCfg.pairing_policy === "share_pool"
        ? campCfg.pairing_policy
        : campCfg.larang_pakai_ulang_ketat
          ? "strict_unique"
          : "share_pool",
    media_roles: mediaRoles,
    pengaturan: {
      platform_target: campCfg.platform_target || "universal",
      mode_bingkai: campCfg.mode_bingkai || "crop",
      gaya_edit: gayaEdit,
      profil_warna: effProfilWarna,
      transisi_gaya: effTransisiGaya,
      motion_preset: effMotionPreset,
      efek_vignette: effVignette,
      vo_mastering: effVoMaster,
      promo_badge_text: String(campCfg.promo_badge_text || "").trim().slice(0, 28),
      variasi_anti_duplikat: Boolean(campCfg.variasi_anti_duplikat),
      anti_duplikat_seed: meta.anti_duplikat_seed || meta.id,
      ...(gayaDef ? { zoom_maks: gayaDef.zoom_maks, zoom_hook: gayaDef.zoom_hook } : {}),
      hook_warna_tekanan: effHookWarna,
      hook_gaya_teks: effHookGaya,
      hook_animasi_mode: effHookAnim,
      strategi_hook: strategiVideo,
      strategi_cta: strategiCtaVideo,
      cta_jenis: campCfg.cta_jenis || "produk",
      cta_alasan_default: campCfg.cta_alasan_default || "",
      cta_gaya_visual: effCtaGaya,
      cta_posisi: campCfg.cta_posisi || "auto",
      cta_warna_tema: effCtaTema,
      cta_ikon: campCfg.cta_ikon || "auto",
      cta_animasi: effCtaAnim,
      cta_sfx_preset: effCtaSfx,
      subtitle_aktif: Boolean(campCfg.subtitle_aktif),
      subtitle_ukuran_font: effSubFont,
      subtitle_posisi: subtitlePosisi,
      font_gaya: effFontGaya,
      watermark_text: watermarkText,
      watermark_posisi: watermarkPosisi,
      retention_progress_bar: campCfg.progress_bar_aktif !== false,
      retention_proof_callout: campCfg.proof_callout_aktif !== false,
      ritme_editing: effRitme,
      pacing_speed_lift: effSpeedLift,
      bgm_aktif: effBgmAktif,
      bgm_volume: effBgmVol,
      sfx_aktif: campCfg.sfx_aktif !== false,
      trim_hening_vo: false,
      auto_trim_edge_blur: campCfg.auto_trim_edge_blur !== false,
      subtitle_highlight_bukti: campCfg.subtitle_highlight_bukti !== false,
      seamless_loop: Boolean(campCfg.seamless_loop),
      efek_layout_bukti: campCfg.efek_layout_bukti || "normal",
      efek_spotlight_bukti: Boolean(campCfg.efek_spotlight_bukti),
      footage_mode: effectiveFootageMode,
      ...(meta.pairing_strategy ? { pairing_strategy: meta.pairing_strategy } : {}),
      ...(meta.segment_slice_index !== undefined
        ? { segment_slice_index: meta.segment_slice_index }
        : {}),
      ...(meta.segment_slice_total !== undefined
        ? { segment_slice_total: meta.segment_slice_total }
        : {}),
      ...(meta.virtual_punch_in_detail !== undefined
        ? { virtual_punch_in_detail: meta.virtual_punch_in_detail }
        : {}),
      ...(campCfg.custom_preset_id ? { custom_preset_id: campCfg.custom_preset_id } : {}),
      ...(hasCampaignBgm ? { bgm_folder: bgmPoolDir } : {}),
    },
  };
  atomicWriteJsonSync(path.join(vDir, "proyek.json"), proyekJson);
}

/* ---------------- Campaign CRUD ---------------- */

export function createCampaign(
  params: {
    title: string;
    nama_produk?: string;
    preset?: string;
    platform_target?: PlatformTarget;
    mode_bingkai?: "crop" | "blur";
    hook_text_default?: string;
    hook_warna_tekanan?: "kuning" | "merah";
    cta_text_default?: string;
    cta_alasan_default?: string;
    cta_jenis?: CtaJenis;
    cta_gaya_visual?: CtaGayaVisual;
    cta_posisi?: CtaPosisi;
    cta_warna_tema?: CtaWarnaTema;
    cta_ikon?: CtaIkon;
    cta_animasi?: CtaAnimasi;
    cta_sfx_preset?: CtaSfxPreset;
    variasi_strategi_cta?: boolean;
    subtitle_aktif?: boolean;
    progress_bar_aktif?: boolean;
    proof_callout_aktif?: boolean;
    variasi_strategi_hook?: boolean;
    hook_gaya_teks?: "box_kontras" | "outline";
    hook_animasi_mode?: "instant_pop" | "ketik_cepat" | "statis";
    ritme_editing?: RitmeEditing;
    pacing_speed_lift?: number;
    bgm_aktif?: boolean;
    bgm_volume?: number;
    sfx_aktif?: boolean;
    trim_hening_vo?: boolean;
    bisukan_audio_footage?: boolean;
    subtitle_ukuran?: SubtitleUkuranPreset;
    subtitle_posisi?: SubtitlePosisi;
    font_gaya?: FontGaya;
    watermark_text?: string;
    watermark_posisi?: WatermarkPosisi;
    autopair_wajib_detail_demo?: boolean;
    autopair_min_detail?: number;
    autopair_min_demo?: number;
    autopair_rasio_durasi?: number;
    gaya_edit?: EditStylePreset;
    profil_warna?: ColorLookPreset;
    transisi_gaya?: TransisiGaya;
    motion_preset?: MotionPresetId;
    efek_vignette?: boolean;
    vo_mastering?: boolean;
    promo_badge_text?: string;
    variasi_anti_duplikat?: boolean;
    auto_trim_edge_blur?: boolean;
    subtitle_highlight_bukti?: boolean;
    seamless_loop?: boolean;
    efek_layout_bukti?: EfekLayoutBukti;
    efek_spotlight_bukti?: boolean;
    custom_preset_id?: string;
    footage_mode?: FootageMode;
    pairing_policy?: PairingPolicy;
    larang_pakai_ulang_ketat?: boolean;
    gagaswara_project_id?: string;
    product_id?: string;
    project_id?: string;
    project_name?: string;
    wave_id?: string;
    wave_number?: number;
    wave_code?: string;
    source_origin?: "gagaswara_affiliate" | "gagaswara_creator" | "manual";
  },
  wsRoot?: string | null
): CampaignSummary {
  const title = String(params.title || "").trim();
  if (!title) throw new Error("Nama Project tidak boleh kosong.");
  const root = campaignsRoot(wsRoot);
  const baseSlug = slugAman(title, "project");
  let id = baseSlug;
  let n = 2;
  while (fs.existsSync(path.join(root, id))) {
    id = `${baseSlug}_${n}`;
    n++;
  }
  const existing = listCampaigns(wsRoot, true);
  const maxOrder = existing.reduce((m, x) => Math.max(m, x.order || 0), 0);

  const brandKitRaw = getStudioSettings(wsRoot).brand_kit;
  const bk = brandKitRaw?.enabled && brandKitRaw?.auto_apply_new_campaign ? brandKitRaw : undefined;

  const gayaEdit: EditStylePreset = params.gaya_edit || bk?.gaya_edit || "custom";
  const gayaDef = gayaEdit !== "custom" ? PRESET_GAYA_EDIT[gayaEdit] : undefined;

  const isCreatorOrigin = params.source_origin === "gagaswara_creator";
  const defaultCtaText = isCreatorOrigin
    ? "Follow & simpan video ini!"
    : (bk?.cta_text_default || "Cek produknya di tautan sekarang!");
  const defaultCtaJenis = isCreatorOrigin ? "follow" : "produk";

  const cfg: CampaignConfig = {
    id,
    title,
    nama_produk: String(params.nama_produk || title).trim(),
    preset: String(params.preset || "umum").toLowerCase(),
    platform_target: params.platform_target || bk?.platform_target || "universal",
    mode_bingkai: params.mode_bingkai || bk?.mode_bingkai || "crop",
    hook_text_default: String(params.hook_text_default || "").trim(),
    hook_warna_tekanan: params.hook_warna_tekanan || bk?.hook_warna_tekanan || gayaDef?.hook_warna_tekanan || "kuning",
    cta_text_default: String(params.cta_text_default || defaultCtaText).trim(),
    cta_alasan_default: String(params.cta_alasan_default || "").trim(),
    cta_jenis: params.cta_jenis || defaultCtaJenis,
    cta_gaya_visual: params.cta_gaya_visual || bk?.cta_gaya_visual || gayaDef?.cta_gaya_visual || "floating_pill",
    cta_posisi: params.cta_posisi || "auto",
    cta_warna_tema: params.cta_warna_tema || bk?.cta_warna_tema || gayaDef?.cta_warna_tema || "neutral_contrast",
    cta_ikon: params.cta_ikon || "auto",
    cta_animasi: params.cta_animasi || bk?.cta_animasi || gayaDef?.cta_animasi || "shimmer_pop",
    cta_sfx_preset: params.cta_sfx_preset || gayaDef?.cta_sfx_preset || "whoosh_click",
    variasi_strategi_cta: params.variasi_strategi_cta !== false,
    subtitle_aktif: Boolean(params.subtitle_aktif),
    progress_bar_aktif: params.progress_bar_aktif !== false,
    proof_callout_aktif: params.proof_callout_aktif !== false,
    pairing_policy:
      params.pairing_policy === "strict_unique" || params.pairing_policy === "share_pool"
        ? params.pairing_policy
        : params.larang_pakai_ulang_ketat !== undefined
          ? params.larang_pakai_ulang_ketat
            ? "strict_unique"
            : "share_pool"
          : "share_pool",
    larang_pakai_ulang_ketat:
      params.pairing_policy !== undefined
        ? params.pairing_policy === "strict_unique"
        : params.larang_pakai_ulang_ketat !== undefined
          ? Boolean(params.larang_pakai_ulang_ketat)
          : false,
    variasi_strategi_hook: params.variasi_strategi_hook !== false,
    hook_gaya_teks: params.hook_gaya_teks || bk?.hook_gaya_teks || gayaDef?.hook_gaya_teks || "box_kontras",
    hook_animasi_mode: params.hook_animasi_mode || bk?.hook_animasi_mode || gayaDef?.hook_animasi_mode || "instant_pop",
    ritme_editing: params.ritme_editing || gayaDef?.ritme_editing || "standar",
    pacing_speed_lift: Number.isFinite(Number(params.pacing_speed_lift))
      ? Math.max(1.0, Math.min(1.25, Number(params.pacing_speed_lift)))
      : (gayaDef?.pacing_speed_lift ?? 1.05),
    bgm_aktif: params.bgm_aktif !== undefined ? params.bgm_aktif : (bk ? bk.bgm_aktif : (gayaDef?.bgm_aktif ?? true)),
    bgm_volume: Number.isFinite(Number(params.bgm_volume))
      ? Math.max(0.05, Math.min(0.6, Number(params.bgm_volume)))
      : (bk ? bk.bgm_volume : (gayaDef?.bgm_volume ?? 0.22)),
    sfx_aktif: params.sfx_aktif !== undefined ? params.sfx_aktif : (bk ? bk.sfx_aktif : true),
    trim_hening_vo: false,
    bisukan_audio_footage: params.bisukan_audio_footage !== false,
    subtitle_ukuran: params.subtitle_ukuran || bk?.subtitle_ukuran || "sedang",
    subtitle_posisi: params.subtitle_posisi || bk?.subtitle_posisi || "standar",
    font_gaya: params.font_gaya || bk?.font_gaya || gayaDef?.font_gaya || "tebal_modern",
    watermark_text: sanitizeWatermarkText(params.watermark_text !== undefined ? params.watermark_text : (bk?.watermark_text || "")),
    watermark_posisi: params.watermark_posisi || bk?.watermark_posisi || "kanan_atas",
    autopair_wajib_detail_demo: Boolean(params.autopair_wajib_detail_demo),
    autopair_min_detail: Math.max(0, Math.min(5, Number(params.autopair_min_detail ?? 0))),
    autopair_min_demo: Math.max(0, Math.min(5, Number(params.autopair_min_demo ?? 0))),
    autopair_rasio_durasi: Math.max(0.8, Math.min(2.5, Number(params.autopair_rasio_durasi ?? 1.2))),
    gaya_edit: gayaEdit,
    profil_warna: params.profil_warna || bk?.profil_warna || gayaDef?.profil_warna || "natural_crisp",
    transisi_gaya: params.transisi_gaya || bk?.transisi_gaya || gayaDef?.transisi_gaya || "none",
    motion_preset: params.motion_preset || bk?.motion_preset || "dynamic",
    efek_vignette: params.efek_vignette !== undefined ? Boolean(params.efek_vignette) : (bk ? bk.efek_vignette : Boolean(gayaDef?.efek_vignette)),
    vo_mastering: params.vo_mastering !== undefined ? Boolean(params.vo_mastering) : (bk ? bk.vo_mastering : (gayaDef?.vo_mastering ?? true)),
    promo_badge_text: String(params.promo_badge_text || "").replace(/[\r\n\t\0<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28),
    variasi_anti_duplikat: Boolean(params.variasi_anti_duplikat),
    auto_trim_edge_blur: params.auto_trim_edge_blur !== false,
    subtitle_highlight_bukti: params.subtitle_highlight_bukti !== false,
    seamless_loop: Boolean(params.seamless_loop),
    efek_layout_bukti: params.efek_layout_bukti || "normal",
    efek_spotlight_bukti: Boolean(params.efek_spotlight_bukti),
    footage_mode:
      params.footage_mode ||
      inferRecommendedFootageMode(
        [params.preset, params.nama_produk, title].filter(Boolean).join(" ")
      ),
    ...(params.custom_preset_id ? { custom_preset_id: String(params.custom_preset_id) } : {}),
    ...(params.gagaswara_project_id
      ? { gagaswara_project_id: String(params.gagaswara_project_id).trim() }
      : {}),
    ...(params.product_id ? { product_id: String(params.product_id).trim() } : {}),
    ...(params.project_id ? { project_id: String(params.project_id).trim() } : {}),
    ...(params.project_name ? { project_name: String(params.project_name).trim() } : {}),
    ...(params.wave_id ? { wave_id: String(params.wave_id).trim() } : {}),
    ...(params.wave_number ? { wave_number: Math.max(1, Math.round(Number(params.wave_number))) } : {}),
    ...(params.wave_code ? { wave_code: String(params.wave_code).trim() } : {}),
    ...(params.source_origin ? { source_origin: params.source_origin } : {}),
    bgm_moods: {},
    order: maxOrder + 1,
    archived: false,
    created_at: nowIso(),
    updated_at: nowIso(),
  };

  const cDir = campaignDir(id, wsRoot);
  ensureCampaignDirs(cDir);
  saveCampaignConfig(cfg, wsRoot);
  saveLedger({ campaign_id: id, entries: [] }, wsRoot);

  return summarizeCampaign(id, wsRoot);
}

export function findCampaignByGagaswaraProjectId(
  gagaswaraProjectId: string,
  wsRoot?: string | null,
  outRoot?: string | null
): CampaignSummary | undefined {
  const target = String(gagaswaraProjectId || "").trim();
  if (!target) return undefined;
  const all = listCampaigns(wsRoot, false, outRoot);
  return all.find((c) => (c.gagaswara_project_id || "").trim() === target);
}

export function updateCampaign(
  campaignId: string,
  patch: Partial<CampaignConfig>,
  wsRoot?: string | null
): CampaignSummary {
  const cfg = loadCampaignConfig(campaignId, wsRoot);
  const cleanPatch: Partial<CampaignConfig> = { ...patch };
  if (cleanPatch.watermark_text !== undefined) {
    cleanPatch.watermark_text = sanitizeWatermarkText(cleanPatch.watermark_text);
  }
  if (cleanPatch.promo_badge_text !== undefined) {
    cleanPatch.promo_badge_text = String(cleanPatch.promo_badge_text || "")
      .replace(/[\r\n\t\0<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 28);
  }
  if (cleanPatch.bgm_volume !== undefined) {
    const v = Number(cleanPatch.bgm_volume);
    cleanPatch.bgm_volume = Number.isFinite(v) ? Math.max(0.05, Math.min(0.6, v)) : cfg.bgm_volume;
  }
  if (cleanPatch.pacing_speed_lift !== undefined) {
    const p = Number(cleanPatch.pacing_speed_lift);
    cleanPatch.pacing_speed_lift = Number.isFinite(p) ? Math.max(1.0, Math.min(1.25, p)) : cfg.pacing_speed_lift;
  }
  if (cleanPatch.pairing_policy !== undefined) {
    cleanPatch.larang_pakai_ulang_ketat = cleanPatch.pairing_policy === "strict_unique";
  } else if (cleanPatch.larang_pakai_ulang_ketat !== undefined) {
    cleanPatch.pairing_policy = cleanPatch.larang_pakai_ulang_ketat ? "strict_unique" : "share_pool";
  }
  const updated: CampaignConfig = {
    ...cfg,
    ...cleanPatch,
    id: cfg.id,
    created_at: cfg.created_at,
  };
  saveCampaignConfig(updated, wsRoot);

  // Sync defaults into existing un-rendered video proyek.json where applicable
  const cDir = campaignDir(campaignId, wsRoot);
  const vRoot = path.join(cDir, "videos");
  if (fs.existsSync(vRoot)) {
    for (const vid of fs.readdirSync(vRoot)) {
      const vDir = path.join(vRoot, vid);
      if (!fs.statSync(vDir).isDirectory()) continue;
      const meta = loadVideoMeta(vDir);
      writeVideoProyekJson(vDir, updated, meta);
    }
  }
  return summarizeCampaign(campaignId, wsRoot);
}

export function setCampaignBgmMood(
  campaignId: string,
  filename: string,
  mood: BgmMood,
  wsRoot?: string | null
): Record<string, BgmMood> {
  const cfg = loadCampaignConfig(campaignId, wsRoot);
  const base = path.basename(String(filename || "").trim());
  if (!base) throw new Error("Nama file BGM tidak valid.");
  cfg.bgm_moods = { ...(cfg.bgm_moods || {}), [base]: mood };
  saveCampaignConfig(cfg, wsRoot);
  return cfg.bgm_moods;
}

export function archiveOrDeleteCampaign(
  campaignId: string,
  mode: "archive" | "delete" = "archive",
  wsRoot?: string | null,
  outputDir?: string | null
): void {
  const cDir = campaignDir(campaignId, wsRoot);
  if (!fs.existsSync(cDir)) throw new Error(`Project '${campaignId}' tidak ditemukan.`);
  if (mode === "delete") {
    const outBase = path.resolve(
      outputDir !== undefined && outputDir !== null ? outputDir : resolusiOutputDefault()
    );
    const vRoot = path.join(cDir, "videos");
    if (fs.existsSync(vRoot)) {
      for (const vid of fs.readdirSync(vRoot)) {
        const vDir = path.join(vRoot, vid);
        if (vid.startsWith(".") || !fs.statSync(vDir).isDirectory()) continue;
        try {
          const meta = loadVideoMeta(vDir);
          const candidateOut = meta.output_path ? path.resolve(meta.output_path) : "";
          if (
            candidateOut &&
            candidateOut.startsWith(outBase + path.sep) &&
            fs.existsSync(candidateOut) &&
            fs.statSync(candidateOut).isFile()
          ) {
            fs.rmSync(candidateOut, { force: true });
          }
          if (Array.isArray(meta.output_versions)) {
            for (const ver of meta.output_versions) {
              const vp = ver.output_path ? path.resolve(ver.output_path) : "";
              if (
                vp &&
                vp.startsWith(outBase + path.sep) &&
                fs.existsSync(vp) &&
                fs.statSync(vp).isFile()
              ) {
                fs.rmSync(vp, { force: true });
              }
            }
          }
        } catch {
          // ignore unreadable video meta during deletion
        }
      }
    }
    const campOutDir = path.join(outBase, campaignId);
    if (fs.existsSync(campOutDir)) {
      fs.rmSync(campOutDir, { recursive: true, force: true });
    }
    fs.rmSync(cDir, { recursive: true, force: true });
    return;
  }
  const base = path.resolve(wsRoot || resolusiWorkspaceDefault());
  const archDir = path.join(base, ARCHIVE_DIR);
  fs.mkdirSync(archDir, { recursive: true });
  const target = uniqueDestPath(archDir, campaignId).path;
  moveFileSafely(cDir, target);
}

export function bulkArchiveOrDeleteCampaigns(
  campaignIds: string[],
  mode: "archive" | "delete" = "delete",
  wsRoot?: string | null,
  outputDir?: string | null,
  runningCampaignIds: ReadonlySet<string> = new Set()
): {
  ok: boolean;
  deleted_ids: string[];
  skipped_running_ids: string[];
  not_found_ids: string[];
} {
  const seen = new Set<string>();
  const uniqueIds: string[] = [];
  for (const raw of campaignIds || []) {
    const id = String(raw || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    uniqueIds.push(id);
  }

  const deleted_ids: string[] = [];
  const skipped_running_ids: string[] = [];
  const not_found_ids: string[] = [];

  for (const cid of uniqueIds) {
    if (runningCampaignIds.has(cid)) {
      skipped_running_ids.push(cid);
      continue;
    }
    let cDir: string;
    try {
      cDir = campaignDir(cid, wsRoot);
    } catch {
      not_found_ids.push(cid);
      continue;
    }
    if (!fs.existsSync(cDir)) {
      not_found_ids.push(cid);
      continue;
    }
    archiveOrDeleteCampaign(cid, mode, wsRoot, outputDir);
    deleted_ids.push(cid);
  }

  return {
    ok: true,
    deleted_ids,
    skipped_running_ids,
    not_found_ids,
  };
}

export function resetWorkspaceStorage(
  wsRoot?: string | null,
  outputDir?: string | null
): { deleted_campaigns: number } {
  const base = path.resolve(wsRoot || resolusiWorkspaceDefault());
  const cRoot = campaignsRoot(base);
  const outBase = path.resolve(
    outputDir !== undefined && outputDir !== null ? outputDir : resolusiOutputDefault()
  );

  let deletedCampaigns = 0;
  if (fs.existsSync(cRoot)) {
    for (const name of fs.readdirSync(cRoot)) {
      const full = path.join(cRoot, name);
      if (name.startsWith(".")) continue;
      try {
        if (fs.statSync(full).isDirectory() && fs.existsSync(path.join(full, "_project.json"))) {
          archiveOrDeleteCampaign(name, "delete", base, outBase);
          deletedCampaigns++;
          continue;
        }
      } catch {
        // fall through to direct cleanup below
      }
      try {
        fs.rmSync(full, { recursive: true, force: true });
      } catch {
        // ignore leftover locked file
      }
    }
  }

  for (const targetName of [
    ARCHIVE_DIR,
    "_templates",
    "_custom_presets",
    "_staging",
    "_tmp",
    "_session.json",
    "_queue.json",
  ]) {
    const targetPath = path.join(base, targetName);
    try {
      if (fs.existsSync(targetPath)) {
        fs.rmSync(targetPath, { recursive: true, force: true });
      }
    } catch {
      // ignore
    }
  }

  fs.mkdirSync(path.join(base, CAMPAIGNS_DIR), { recursive: true });
  fs.mkdirSync(path.join(base, ARCHIVE_DIR), { recursive: true });

  return { deleted_campaigns: deletedCampaigns };
}

export function reapplyCampaignSettingsToVideos(
  campaignId: string,
  mode: "unrendered" | "rerender_all",
  wsRoot?: string | null,
  outputDir?: string | null
): { updated_count: number; target_video_ids: string[] } {
  const cfg = loadCampaignConfig(campaignId, wsRoot);
  const cDir = campaignDir(campaignId, wsRoot);
  const vRoot = path.join(cDir, "videos");
  if (!fs.existsSync(vRoot)) {
    return { updated_count: 0, target_video_ids: [] };
  }
  const videos = listCampaignVideos(campaignId, wsRoot, outputDir);
  let updatedCount = 0;
  const targetVideoIds: string[] = [];

  for (const v of videos) {
    const vDir = path.join(vRoot, v.id);
    if (!fs.existsSync(vDir)) continue;
    const meta = loadVideoMeta(vDir);
    writeVideoProyekJson(vDir, cfg, meta);
    const proyekJsonPath = path.join(vDir, "proyek.json");
    let proyekJson: Record<string, any> | null = null;
    try {
      if (fs.existsSync(proyekJsonPath)) {
        proyekJson = JSON.parse(fs.readFileSync(proyekJsonPath, "utf8"));
      }
    } catch {
      proyekJson = null;
    }

    if (mode === "unrendered") {
      if (v.has_output) continue;
      updatedCount++;
      const rencanaPath = path.join(vDir, "rencana.json");
      if (fs.existsSync(rencanaPath) && proyekJson) {
        try {
          const rencana = muatRencana(rencanaPath);
          rencana.pengaturan = {
            ...(rencana.pengaturan || {}),
            ...(proyekJson.pengaturan || {}),
          };
          rencana.produk = {
            ...rencana.produk,
            nama_produk: proyekJson.nama_produk ?? rencana.produk.nama_produk,
            hook_text: proyekJson.hook_text ?? rencana.produk.hook_text,
            cta_text: proyekJson.cta_text ?? rencana.produk.cta_text,
            cta_alasan: proyekJson.cta_alasan ?? rencana.produk.cta_alasan,
          };
          if (rencana.overlay) {
            const ov = rencana.overlay as Record<string, any>;
            const pSet = proyekJson.pengaturan || {};
            ov.hook_text = proyekJson.hook_text ?? ov.hook_text;
            ov.cta_text = proyekJson.cta_text ?? ov.cta_text;
            ov.hook_warna_tekanan = pSet.hook_warna_tekanan ?? ov.hook_warna_tekanan;
            ov.hook_gaya_teks = pSet.hook_gaya_teks ?? ov.hook_gaya_teks;
            ov.hook_animasi_mode = pSet.hook_animasi_mode ?? ov.hook_animasi_mode;
            ov.cta_gaya_visual = pSet.cta_gaya_visual ?? ov.cta_gaya_visual;
            ov.cta_posisi = pSet.cta_posisi ?? ov.cta_posisi;
            ov.cta_warna_tema = pSet.cta_warna_tema ?? ov.cta_warna_tema;
            ov.cta_ikon = pSet.cta_ikon ?? ov.cta_ikon;
            ov.cta_animasi = pSet.cta_animasi ?? ov.cta_animasi;
            ov.cta_sfx_preset = pSet.cta_sfx_preset ?? ov.cta_sfx_preset;
            ov.subtitle_aktif = pSet.subtitle_aktif ?? ov.subtitle_aktif;
            ov.subtitle_ukuran_font = pSet.subtitle_ukuran_font ?? ov.subtitle_ukuran_font;
            ov.subtitle_posisi = pSet.subtitle_posisi ?? ov.subtitle_posisi;
            ov.font_gaya = pSet.font_gaya ?? ov.font_gaya;
            ov.watermark_text = pSet.watermark_text ?? ov.watermark_text;
            ov.watermark_posisi = pSet.watermark_posisi ?? ov.watermark_posisi;
            ov.promo_badge_text = pSet.promo_badge_text ?? ov.promo_badge_text;
            ov.bgm_aktif = pSet.bgm_aktif ?? ov.bgm_aktif;
            ov.bgm_volume = pSet.bgm_volume ?? ov.bgm_volume;
            ov.sfx_aktif = pSet.sfx_aktif ?? ov.sfx_aktif;
            ov.profil_warna = pSet.profil_warna ?? ov.profil_warna;
            ov.transisi_gaya = pSet.transisi_gaya ?? ov.transisi_gaya ?? "none";
            ov.motion_preset = pSet.motion_preset ?? ov.motion_preset ?? "dynamic";
            ov.efek_vignette = pSet.efek_vignette ?? ov.efek_vignette;
            ov.vo_mastering = pSet.vo_mastering ?? ov.vo_mastering;
            ov.progress_bar_aktif = pSet.retention_progress_bar ?? ov.progress_bar_aktif;
            ov.proof_callout_aktif = pSet.retention_proof_callout ?? ov.proof_callout_aktif;
            ov.gaya_edit = pSet.gaya_edit ?? ov.gaya_edit;
          }
          if (Array.isArray(rencana.slot)) {
            rencana.slot = assignCameraMotionToSlots(
              rencana.slot,
              cfg.motion_preset || "dynamic",
              cfg.id || v.id
            );
          }
          simpanRencana(rencana, rencanaPath);
        } catch {
          // ignore if rencana.json cannot be updated; next analysis will regenerate
        }
      }
    } else if (mode === "rerender_all") {
      if (v.status !== "menunggu_bahan") {
        targetVideoIds.push(v.id);
        updatedCount++;
      }
    }
  }

  return {
    updated_count: updatedCount,
    target_video_ids: targetVideoIds,
  };
}

/* ---------------- Video Status & Summary ---------------- */

export function summarizeVideoUnit(
  campaignId: string,
  videoId: string,
  ledger: ProjectLedger,
  wsRoot?: string | null,
  outputDir?: string | null
): VideoUnitSummary {
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  if (!fs.existsSync(vDir)) {
    throw new Error(`Video '${videoId}' tidak ditemukan di '${campaignId}'.`);
  }
  const meta = loadVideoMeta(vDir);
  const directEntries = ledger.entries.filter((e) => e.assigned_video_id === videoId);
  const sourceEntries =
    directEntries.length > 0
      ? directEntries
      : meta.variant_of
        ? ledger.entries.filter((e) => e.assigned_video_id === meta.variant_of)
        : [];
  const isConsumed =
    directEntries.some((e) => e.status === "consumed") ||
    Boolean(meta.is_variant && (meta.output_file || meta.rendered_at));

  const voEntry = sourceEntries.find((e) => e.bucket === "vo");
  const detailEntries = sourceEntries.filter((e) => e.bucket === "detail");
  const demoEntries = sourceEntries.filter((e) => e.bucket === "demo");
  const umumEntries = sourceEntries.filter((e) => e.bucket === "umum");
  const sharedIds = Array.isArray(meta.shared_entry_ids) ? new Set(meta.shared_entry_ids) : null;
  const sharedFootageEntries = sharedIds
    ? ledger.entries.filter((e) => sharedIds.has(e.id) && e.bucket !== "vo")
    : [];

  const hasVo = Boolean(meta.vo_file && fs.existsSync(path.join(vDir, meta.vo_file)));
  const hasDetail = meta.detail_files.some((f) => fs.existsSync(path.join(vDir, f)));
  const hasDemo = meta.demo_files.some((f) => fs.existsSync(path.join(vDir, f)));
  const hasUmum = meta.umum_files.some((f) => fs.existsSync(path.join(vDir, f)));

  const rencanaPath = path.join(vDir, "rencana.json");
  const hasRencana = fs.existsSync(rencanaPath);

  const outPathPrimary = pathOutputProyek(
    videoId,
    vDir,
    outputDir !== undefined ? outputDir : resolusiOutputDefault(),
    null,
    campaignId
  );
  let outPathNamed: string;
  try {
    outPathNamed = resolveVideoOutputPath(makeProyekKey(campaignId, videoId), wsRoot, outputDir);
  } catch {
    outPathNamed = outPathPrimary;
  }
  const fallbackSaved =
    meta.output_path &&
    path.extname(meta.output_path).toLowerCase() === ".mp4" &&
    fs.existsSync(meta.output_path) &&
    fs.statSync(meta.output_path).isFile()
      ? meta.output_path
      : null;
  const outPath = fs.existsSync(outPathNamed)
    ? outPathNamed
    : fs.existsSync(outPathPrimary)
      ? outPathPrimary
      : fallbackSaved || outPathNamed;
  const hasOutput = fs.existsSync(outPath);

  const voDurasi = voEntry?.durasi ?? null;
  const allFootageEntriesMap = new Map<string, LedgerEntry>();
  for (const e of [...detailEntries, ...demoEntries, ...umumEntries, ...sharedFootageEntries]) {
    allFootageEntriesMap.set(e.id, e);
  }
  const footageDurasiTotal = Number(
    Array.from(allFootageEntriesMap.values())
      .reduce((acc, e) => acc + Number(e.durasi || 0), 0)
      .toFixed(2)
  );

  const peringatan: string[] = [];
  let slotCount = 0;
  let rencanaMtime = 0;
  let outMtime = 0;
  let rencanaKorup = false;
  let timelineTidakSinkron = false;

  if (hasRencana) {
    try {
      rencanaMtime = fs.statSync(rencanaPath).mtimeMs;
      const rencana = JSON.parse(fs.readFileSync(rencanaPath, "utf8")) as Rencana;
      slotCount = (rencana.slot || []).length;
      const val = validasiSinkronDanAlur(rencana);
      if (!val.sinkron) {
        timelineTidakSinkron = true;
        peringatan.push("Durasi adegan belum sinkron dengan suara narasi.");
      }
      for (const p of val.peringatan_alur || []) peringatan.push(p);
    } catch {
      rencanaKorup = true;
      peringatan.push("Susunan adegan perlu dibuat ulang.");
    }
  }
  if (hasOutput) {
    outMtime = fs.statSync(outPath).mtimeMs;
  }

  if (!hasVo) peringatan.unshift("Suara narasi belum terpasang.");
  if (!hasDetail && !hasDemo && !hasUmum) {
    peringatan.push("Belum ada video bahan terpasang (minimal 1 video bahan).");
  }

  let status: VideoUnitStatus;
  if (!hasVo || (!hasDetail && !hasDemo && !hasUmum)) {
    status = "menunggu_bahan";
  } else if (hasOutput) {
    if (hasRencana && rencanaMtime > outMtime + 1500) {
      status = "perlu_ekspor_ulang";
    } else {
      status = "selesai";
    }
  } else if (hasRencana) {
    if ((rencanaKorup || timelineTidakSinkron) && !meta.marked_ready) {
      status = "perlu_perhatian";
    } else if (meta.marked_ready) {
      status = "siap_ekspor";
    } else {
      status = "draft_timeline";
    }
  } else {
    status = "siap_proses";
  }

  return {
    ...meta,
    campaign_id: campaignId,
    proyek_key: makeProyekKey(campaignId, videoId),
    status,
    has_vo: hasVo,
    has_detail: hasDetail,
    has_demo: hasDemo,
    has_rencana: hasRencana,
    has_output: hasOutput,
    output_file: hasOutput ? path.basename(outPath) : meta.output_file ?? null,
    output_path: hasOutput ? outPath : meta.output_path ?? null,
    output_versions: Array.isArray(meta.output_versions) ? meta.output_versions : [],
    active_version: meta.active_version ?? (Array.isArray(meta.output_versions) && meta.output_versions.length ? meta.output_versions[meta.output_versions.length - 1].version : null),
    is_consumed: isConsumed,
    vo_durasi: voDurasi,
    footage_durasi_total: footageDurasiTotal,
    peringatan,
    slot_count: slotCount,
  };
}

export function listCampaignVideos(
  campaignId: string,
  wsRoot?: string | null,
  outputDir?: string | null
): VideoUnitSummary[] {
  const cDir = campaignDir(campaignId, wsRoot);
  const vRoot = path.join(cDir, "videos");
  if (!fs.existsSync(vRoot)) return [];
  const ledger = loadLedger(campaignId, wsRoot);

  const items: VideoUnitSummary[] = [];
  for (const dirName of fs.readdirSync(vRoot)) {
    const full = path.join(vRoot, dirName);
    if (dirName.startsWith(".") || !fs.statSync(full).isDirectory()) continue;
    items.push(summarizeVideoUnit(campaignId, dirName, ledger, wsRoot, outputDir));
  }
  items.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return items;
}

export function summarizeCampaign(
  campaignId: string,
  wsRoot?: string | null,
  outputDir?: string | null
): CampaignSummary {
  const cfg = loadCampaignConfig(campaignId, wsRoot);
  const ledger = loadLedger(campaignId, wsRoot);
  const videos = listCampaignVideos(campaignId, wsRoot, outputDir);
  const cDir = campaignDir(campaignId, wsRoot);

  const avail = ledger.entries.filter((e) => e.status === "available");
  const bgmDir = path.join(cDir, "_bank_bahan", "bgm");
  const bgmCount = fs.existsSync(bgmDir)
    ? fs.readdirSync(bgmDir).filter((n) => EKSTENSI_AUDIO.has(path.extname(n).toLowerCase())).length
    : 0;

  const detailAvail = avail.filter((e) => e.bucket === "detail");
  const demoAvail = avail.filter((e) => e.bucket === "demo");
  const umumAvail = avail.filter((e) => e.bucket === "umum");
  const hybridAvail = umumAvail.filter((e) => e.media_role === "hybrid");

  return {
    ...cfg,
    stok: {
      vo_tersedia: avail.filter((e) => e.bucket === "vo").length,
      detail_tersedia: detailAvail.length,
      demo_tersedia: demoAvail.length,
      umum_tersedia: umumAvail.length,
      hybrid_tersedia: hybridAvail.length,
      bgm_tersedia: bgmCount,
      total_terpakai: ledger.entries.filter((e) => e.status === "consumed").length,
      durasi_detail_tersedia: Number(
        detailAvail.reduce((s, e) => s + Number(e.durasi || 0), 0).toFixed(1)
      ),
      durasi_demo_tersedia: Number(
        demoAvail.reduce((s, e) => s + Number(e.durasi || 0), 0).toFixed(1)
      ),
      durasi_umum_tersedia: Number(
        umumAvail.reduce((s, e) => s + Number(e.durasi || 0), 0).toFixed(1)
      ),
    },
    progres: {
      total_video: videos.length,
      selesai: videos.filter((v) => v.status === "selesai").length,
      siap_ekspor: videos.filter((v) => v.status === "siap_ekspor" || v.status === "perlu_ekspor_ulang").length,
      draft: videos.filter((v) => v.status === "draft_timeline").length,
      siap_proses: videos.filter((v) => v.status === "siap_proses").length,
      menunggu_bahan: videos.filter((v) => v.status === "menunggu_bahan").length,
      perlu_perhatian: videos.filter((v) => v.status === "perlu_perhatian").length,
    },
  };
}

export function listCampaigns(
  wsRoot?: string | null,
  includeArchived = false,
  outputDir?: string | null
): CampaignSummary[] {
  const root = campaignsRoot(wsRoot);
  const out: CampaignSummary[] = [];
  for (const name of fs.readdirSync(root)) {
    const full = path.join(root, name);
    if (name.startsWith(".") || !fs.statSync(full).isDirectory()) continue;
    if (!fs.existsSync(path.join(full, "_project.json"))) continue;
    const sum = summarizeCampaign(name, wsRoot, outputDir);
    if (!includeArchived && sum.archived) continue;
    out.push(sum);
  }
  out.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  return out;
}

export function resolveCampaignSourceOrigin(
  cfg: Pick<CampaignConfig, "source_origin" | "gagaswara_project_id">
): ClipcutSourceOrigin {
  if (
    cfg.source_origin === "gagaswara_creator" ||
    String(cfg.gagaswara_project_id || "").startsWith("creator:")
  ) {
    return "gagaswara_creator";
  }
  if (
    cfg.source_origin === "gagaswara_affiliate" ||
    String(cfg.gagaswara_project_id || "").startsWith("aff:")
  ) {
    return "gagaswara_affiliate";
  }
  return "manual";
}

function computeDirSizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (ent.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          // ignore
        }
      }
    }
  }
  return total;
}

export function listProjectsWithVideos(
  wsRoot?: string | null,
  outputDir?: string | null
): ProjectsWithVideosResponse {
  const campaigns = listCampaigns(wsRoot, false, outputDir);
  const outBase = path.resolve(
    outputDir !== undefined && outputDir !== null ? outputDir : resolusiOutputDefault()
  );
  const projects: ProjectWithVideosItem[] = [];
  let totalVideos = 0;
  let readyVideos = 0;
  let totalStorageBytes = 0;
  let emptyDraftCount = 0;

  for (const camp of campaigns) {
    const videos = listCampaignVideos(camp.id, wsRoot, outputDir);
    const cDir = campaignDir(camp.id, wsRoot);
    let bytes = computeDirSizeBytes(cDir);
    const seenOutPaths = new Set<string>();
    for (const v of videos) {
      if (v.output_path) {
        const resolved = path.resolve(v.output_path);
        if (
          !resolved.startsWith(cDir + path.sep) &&
          !seenOutPaths.has(resolved) &&
          fs.existsSync(resolved)
        ) {
          seenOutPaths.add(resolved);
          try {
            bytes += fs.statSync(resolved).size;
          } catch {
            // ignore
          }
        }
      }
    }
    const campOutDir = path.join(outBase, camp.id);
    if (!campOutDir.startsWith(cDir + path.sep) && fs.existsSync(campOutDir)) {
      bytes += computeDirSizeBytes(campOutDir);
    }

    let latestMs = Date.parse(camp.updated_at || camp.created_at || "") || 0;
    for (const v of videos) {
      const vt = Date.parse(v.rendered_at || v.updated_at || "") || 0;
      if (vt > latestMs) latestMs = vt;
    }

    const hasAnyOutput = videos.some((v) => v.has_output);
    if (videos.length === 0 || (!hasAnyOutput && camp.stok.total_terpakai === 0)) {
      emptyDraftCount++;
    }

    totalVideos += videos.length;
    readyVideos += videos.filter((v) => v.has_output || v.status === "selesai").length;
    totalStorageBytes += bytes;

    projects.push({
      campaign: camp,
      videos,
      source_origin: resolveCampaignSourceOrigin(camp),
      ...(camp.gagaswara_project_id ? { gagaswara_project_id: camp.gagaswara_project_id } : {}),
      storage_bytes: bytes,
      latest_activity_at: latestMs ? new Date(latestMs).toISOString() : camp.updated_at || camp.created_at,
    });
  }

  projects.sort((a, b) => {
    const ta = Date.parse(a.latest_activity_at || "") || 0;
    const tb = Date.parse(b.latest_activity_at || "") || 0;
    return tb - ta;
  });

  return {
    projects,
    total_videos: totalVideos,
    ready_videos: readyVideos,
    total_storage_bytes: totalStorageBytes,
    empty_draft_count: emptyDraftCount,
  };
}

export function cleanupEmptyDraftProjects(
  wsRoot?: string | null,
  outputDir?: string | null,
  excludeCampaignIds: string[] = []
): { deleted_campaign_ids: string[]; deleted_count: number } {
  const excludeSet = new Set(excludeCampaignIds.map((id) => String(id || "").trim()).filter(Boolean));
  const { projects } = listProjectsWithVideos(wsRoot, outputDir);
  const deletedIds: string[] = [];
  for (const item of projects) {
    if (excludeSet.has(item.campaign.id)) continue;
    const hasAnyOutput = item.videos.some((v) => v.has_output);
    if (item.videos.length === 0 || (!hasAnyOutput && item.campaign.stok.total_terpakai === 0)) {
      archiveOrDeleteCampaign(item.campaign.id, "delete", wsRoot, outputDir);
      deletedIds.push(item.campaign.id);
    }
  }
  return {
    deleted_campaign_ids: deletedIds,
    deleted_count: deletedIds.length,
  };
}

export function listRecentClipcutVideos(
  wsRoot?: string | null,
  outputDir?: string | null,
  limit = 12
): RecentClipCutVideoItem[] {
  const root = campaignsRoot(wsRoot);
  const collected: RecentClipCutVideoItem[] = [];
  for (const name of fs.readdirSync(root)) {
    const full = path.join(root, name);
    if (name.startsWith(".") || !fs.statSync(full).isDirectory()) continue;
    if (!fs.existsSync(path.join(full, "_project.json"))) continue;
    let cfg: CampaignConfig;
    try {
      cfg = loadCampaignConfig(name, wsRoot);
    } catch {
      continue;
    }
    if (cfg.archived) continue;
    const videos = listCampaignVideos(name, wsRoot, outputDir);
    const resolvedOrigin = resolveCampaignSourceOrigin(cfg);
    for (const v of videos) {
      if (!v.has_output && !v.has_rencana) continue;
      collected.push({
        campaign_id: cfg.id,
        campaign_title: cfg.title,
        nama_produk: cfg.nama_produk,
        video_id: v.id,
        proyek_key: v.proyek_key,
        title: v.title,
        status: v.status,
        has_output: v.has_output,
        has_rencana: v.has_rencana,
        vo_durasi: v.vo_durasi,
        rendered_at: v.rendered_at || null,
        updated_at: v.updated_at,
        source_origin: resolvedOrigin,
      });
    }
  }
  collected.sort((a, b) => {
    if (a.has_output !== b.has_output) return a.has_output ? -1 : 1;
    const ta = Date.parse(a.rendered_at || a.updated_at || "") || 0;
    const tb = Date.parse(b.rendered_at || b.updated_at || "") || 0;
    return tb - ta;
  });
  return collected.slice(0, Math.max(1, Math.min(30, Math.round(limit))));
}

/* ---------------- Bank Bahan Upload & Strict Per-Project Zero-Reuse Ledger ---------------- */

export interface PreparedBankUpload {
  campaignId: string;
  bucket: AssetBucket;
  mediaRole?: MediaRole;
  namaAman: string;
  ext: string;
  isScript: boolean;
  isBgm: boolean;
  hash: string;
  rawHash?: string;
  durasi: number | null;
  sizeBytes: number;
  tempPath: string;
  buffer?: Buffer;
}

export function validateBankUploadMeta(params: {
  campaignId: string;
  bucket: AssetBucket;
  originalName: string;
  wsRoot?: string | null;
}): {
  cDir: string;
  namaAman: string;
  ext: string;
  isScript: boolean;
  isBgm: boolean;
} {
  const { campaignId, bucket, originalName, wsRoot } = params;
  const baseRaw = path.basename(String(originalName || "").trim());
  if (!baseRaw || baseRaw.startsWith(".") || baseRaw.startsWith("._")) {
    throw new Error(`Berkas sistem '${baseRaw || originalName}' dilewati.`);
  }
  const cDir = campaignDir(campaignId, wsRoot);
  ensureCampaignDirs(cDir);

  const namaAman = bersihkanNamaFile(originalName, "media.bin");
  const ext = path.extname(namaAman.toLowerCase());
  const isScript = bucket === "vo" && EKSTENSI_SKRIP.has(ext);
  const isBgm = bucket === "bgm";

  if (!isScript) {
    if (bucket === "vo" || bucket === "bgm") {
      if (!EKSTENSI_AUDIO.has(ext)) {
        throw new Error(`Format suara tidak didukung: ${ext}`);
      }
    } else if (!EKSTENSI_VIDEO.has(ext) && !EKSTENSI_VIDEO_MASUK.has(ext)) {
      throw new Error(`Format video tidak didukung: ${ext}`);
    }
  }

  return { cDir, namaAman, ext, isScript, isBgm };
}

export async function prepareStreamedUploadToBankBahan(params: {
  campaignId: string;
  bucket: AssetBucket;
  mediaRole?: MediaRole;
  originalName: string;
  tempPath: string;
  sizeBytes: number;
  sha256: string;
  wsRoot?: string | null;
}): Promise<PreparedBankUpload> {
  const { campaignId, bucket, originalName, tempPath, sizeBytes, sha256, wsRoot } = params;
  if (!sizeBytes) throw new Error("Berkas unggahan kosong.");
  const meta = validateBankUploadMeta({ campaignId, bucket, originalName, wsRoot });

  if (meta.isScript || meta.isBgm) {
    return {
      campaignId,
      bucket,
      namaAman: meta.namaAman,
      ext: meta.ext,
      isScript: meta.isScript,
      isBgm: meta.isBgm,
      hash: sha256,
      rawHash: sha256,
      durasi: null,
      sizeBytes,
      tempPath,
    };
  }

  let effectiveTempPath = tempPath;
  let effectiveName = meta.namaAman;
  let effectiveExt = meta.ext;
  let effectiveHash = sha256;
  const rawHash = sha256;
  let effectiveSize = sizeBytes;
  let dur: number | null = null;
  let resolvedMediaRole: MediaRole | undefined = params.mediaRole;
  if (bucket === "detail" || bucket === "demo" || bucket === "umum") {
    const campCfg = loadCampaignConfig(campaignId, wsRoot);
    if (!resolvedMediaRole) {
      resolvedMediaRole =
        bucket === "umum" && campCfg.footage_mode === "single_per_video" ? "hybrid" : bucket;
    }
    const norm = await ensureRenderableVideoFile(tempPath, {
      stripAudio: campCfg.bisukan_audio_footage !== false,
      fastUpload: true,
    });
    effectiveTempPath = norm.finalPath;
    dur = norm.durasi;
    effectiveSize = norm.sizeBytes;
    if (norm.normalized) {
      const baseStem = path.basename(meta.namaAman, path.extname(meta.namaAman)) || "video";
      effectiveName = `${baseStem}.mp4`;
      effectiveExt = ".mp4";
    }
    if (norm.normalized || norm.audioStripped || effectiveSize !== sizeBytes) {
      effectiveHash = await hashFileStream(effectiveTempPath);
    }
  } else {
    try {
      dur = Number((await durasiFile(effectiveTempPath)).toFixed(2));
    } catch {
      dur = null;
    }
  }

  return {
    campaignId,
    bucket,
    ...(resolvedMediaRole ? { mediaRole: resolvedMediaRole } : {}),
    namaAman: effectiveName,
    ext: effectiveExt,
    isScript: false,
    isBgm: false,
    hash: effectiveHash,
    rawHash,
    durasi: dur,
    sizeBytes: effectiveSize,
    tempPath: effectiveTempPath,
  };
}

export async function prepareUploadToBankBahan(params: {
  campaignId: string;
  bucket: AssetBucket;
  mediaRole?: MediaRole;
  originalName: string;
  buffer: Buffer;
  wsRoot?: string | null;
}): Promise<PreparedBankUpload> {
  const { campaignId, bucket, originalName, buffer, wsRoot } = params;
  if (!buffer.length) throw new Error("Berkas unggahan kosong.");

  const meta = validateBankUploadMeta({ campaignId, bucket, originalName, wsRoot });

  if (meta.isScript || meta.isBgm) {
    return {
      campaignId,
      bucket,
      namaAman: meta.namaAman,
      ext: meta.ext,
      isScript: meta.isScript,
      isBgm: meta.isBgm,
      hash: "",
      durasi: null,
      sizeBytes: buffer.length,
      tempPath: "",
      buffer,
    };
  }

  // Probe duration & compute hash outside the ledger lock for fast concurrent uploads
  const hash = sha256Buffer(buffer);
  const rawHash = hash;
  const tmpDir = path.join(meta.cDir, "_bank_bahan", "_tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  const tmpName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${meta.namaAman}`;
  const tempPath = path.resolve(tmpDir, tmpName);
  if (!tempPath.startsWith(path.resolve(tmpDir) + path.sep)) {
    throw new Error("Nama berkas tidak valid.");
  }
  fs.writeFileSync(tempPath, buffer);

  let effectiveTempPath = tempPath;
  let effectiveName = meta.namaAman;
  let effectiveExt = meta.ext;
  let effectiveHash = hash;
  let effectiveSize = buffer.length;
  let dur: number | null = null;
  let resolvedMediaRole: MediaRole | undefined = params.mediaRole;
  try {
    if (bucket === "detail" || bucket === "demo" || bucket === "umum") {
      const campCfg = loadCampaignConfig(campaignId, wsRoot);
      if (!resolvedMediaRole) {
        resolvedMediaRole =
          bucket === "umum" && campCfg.footage_mode === "single_per_video" ? "hybrid" : bucket;
      }
      const norm = await ensureRenderableVideoFile(tempPath, {
        stripAudio: campCfg.bisukan_audio_footage !== false,
        fastUpload: true,
      });
      effectiveTempPath = norm.finalPath;
      dur = norm.durasi;
      effectiveSize = norm.sizeBytes;
      if (norm.normalized) {
        const baseStem = path.basename(meta.namaAman, path.extname(meta.namaAman)) || "video";
        effectiveName = `${baseStem}.mp4`;
        effectiveExt = ".mp4";
      }
      if (norm.normalized || norm.audioStripped || effectiveSize !== buffer.length) {
        effectiveHash = await hashFileStream(effectiveTempPath);
      }
    } else {
      try {
        dur = Number((await durasiFile(effectiveTempPath)).toFixed(2));
      } catch {
        dur = null;
      }
    }
  } catch (err) {
    for (const cand of [tempPath, effectiveTempPath]) {
      if (cand && fs.existsSync(cand)) {
        try {
          fs.unlinkSync(cand);
        } catch {
          // ignore
        }
      }
    }
    throw err;
  }

  return {
    campaignId,
    bucket,
    ...(resolvedMediaRole ? { mediaRole: resolvedMediaRole } : {}),
    namaAman: effectiveName,
    ext: effectiveExt,
    isScript: false,
    isBgm: false,
    hash: effectiveHash,
    rawHash,
    durasi: dur,
    sizeBytes: effectiveSize,
    tempPath: effectiveTempPath,
  };
}

export function isLedgerEntryConsumed(e: LedgerEntry): boolean {
  return e.status === "consumed" || Number(e.usage_render_count || 0) >= 1;
}

function detachEntryFromDraftVideo(cDir: string, entry: LedgerEntry): string | null {
  if (!entry.assigned_video_id) return null;
  const vDir = path.join(cDir, "videos", entry.assigned_video_id);
  if (!fs.existsSync(vDir)) return null;
  const meta = loadVideoMeta(vDir);
  if (entry.bucket === "vo") {
    if (meta.vo_file === entry.filename) meta.vo_file = null;
  } else if (entry.bucket === "detail") {
    meta.detail_files = meta.detail_files.filter((f) => f !== entry.filename);
  } else if (entry.bucket === "demo") {
    meta.demo_files = meta.demo_files.filter((f) => f !== entry.filename);
  } else if (entry.bucket === "umum") {
    meta.umum_files = meta.umum_files.filter((f) => f !== entry.filename);
  }
  meta.updated_at = nowIso();
  saveVideoMeta(vDir, meta);
  const srcInVid = path.join(vDir, entry.filename);
  return fs.existsSync(srcInVid) ? srcInVid : null;
}

export function reconcileOrphanedReservedAssets(
  campaignId: string,
  wsRoot?: string | null,
  outputDir?: string | null
): number {
  const cDir = campaignDir(campaignId, wsRoot);
  const ledger = loadLedger(campaignId, wsRoot);
  let changed = 0;

  for (const e of ledger.entries) {
    if (e.status !== "reserved") continue;
    if (isLedgerEntryConsumed(e)) continue;

    let shouldRelease = false;
    let srcFile: string | null = null;
    if (!e.assigned_video_id) {
      shouldRelease = true;
    } else {
      const vDir = path.join(cDir, "videos", e.assigned_video_id);
      if (!fs.existsSync(vDir)) {
        shouldRelease = true;
      } else {
        const meta = loadVideoMeta(vDir);
        const existingOut = resolveExistingVideoOutputFileForDir(
          campaignId,
          e.assigned_video_id,
          vDir,
          meta,
          wsRoot,
          outputDir
        );
        if (existingOut || meta.rendered_at) {
          // Video actually rendered in legacy flow without updating ledger; mark consumed accurately
          e.status = "consumed";
          e.usage_render_count = Math.max(1, Number(e.usage_render_count || 0));
          e.last_rendered_video_id = e.assigned_video_id;
          e.consumed_at = e.consumed_at || meta.rendered_at || nowIso();
          changed++;
          continue;
        }
        const referenced =
          (e.bucket === "vo" && meta.vo_file === e.filename) ||
          (e.bucket === "detail" && meta.detail_files.includes(e.filename)) ||
          (e.bucket === "demo" && meta.demo_files.includes(e.filename)) ||
          (e.bucket === "umum" && meta.umum_files.includes(e.filename));
        const inVidPath = path.join(vDir, e.filename);
        const inBankPath = path.join(cDir, "_bank_bahan", e.bucket, e.filename);
        if (!referenced || (!fs.existsSync(inVidPath) && fs.existsSync(inBankPath))) {
          shouldRelease = true;
          if (fs.existsSync(inVidPath)) srcFile = inVidPath;
        }
      }
    }

    if (shouldRelease) {
      const bankDir = path.join(cDir, "_bank_bahan", e.bucket);
      const bankPath = path.join(bankDir, e.filename);
      if (!fs.existsSync(bankPath) && srcFile && fs.existsSync(srcFile)) {
        const dest = uniqueDestPath(bankDir, e.filename);
        moveFileSafely(srcFile, dest.path);
        e.filename = dest.filename;
      }
      e.status = "available";
      e.assigned_video_id = null;
      e.reserved_at = null;
      changed++;
    }
  }

  if (changed > 0) {
    saveLedger(ledger, wsRoot);
  }
  return changed;
}

export function commitPreparedUploadToBankBahan(
  prep: PreparedBankUpload,
  opts?: { wsRoot?: string | null; skipDuplicate?: boolean; allowReuse?: boolean }
): {
  entry?: LedgerEntry;
  script_attached_to?: string | null;
  filename: string;
  skipped_duplicate?: boolean;
  duplicate_of?: string;
  duplicate_status?: AssetStatus;
  duplicate_bucket?: AssetBucket;
  can_reuse?: boolean;
  reused_existing?: boolean;
  restored_from_status?: AssetStatus;
} {
  const wsRoot = opts?.wsRoot;
  const cDir = campaignDir(prep.campaignId, wsRoot);

  try {
    if (prep.isScript && (prep.buffer || prep.tempPath)) {
      const voDir = path.join(cDir, "_bank_bahan", "vo");
      const targetScript = path.join(voDir, prep.namaAman);
      if (prep.buffer) {
        fs.writeFileSync(targetScript, prep.buffer);
      } else if (prep.tempPath) {
        moveFileSafely(prep.tempPath, targetScript);
      }
      const stem = path.basename(prep.namaAman, prep.ext).toLowerCase();
      const ledger = loadLedger(prep.campaignId, wsRoot);
      let matchedVo: string | null = null;
      for (const e of ledger.entries) {
        if (
          e.bucket === "vo" &&
          path.basename(e.filename, path.extname(e.filename)).toLowerCase() === stem
        ) {
          e.script_file = prep.namaAman;
          matchedVo = e.filename;
        }
      }
      saveLedger(ledger, wsRoot);
      return { filename: prep.namaAman, script_attached_to: matchedVo };
    }

    if (prep.isBgm && (prep.buffer || prep.tempPath)) {
      const bgmDir = path.join(cDir, "_bank_bahan", "bgm");
      const dest = uniqueDestPath(bgmDir, prep.namaAman);
      if (prep.buffer) {
        fs.writeFileSync(dest.path, prep.buffer);
      } else if (prep.tempPath) {
        moveFileSafely(prep.tempPath, dest.path);
      }
      return { filename: dest.filename };
    }

    const ledger = loadLedger(prep.campaignId, wsRoot);
    const dup = ledger.entries.find(
      (e) =>
        e.sha256 === prep.hash ||
        (prep.rawHash && (e.sha256_raw === prep.rawHash || e.sha256 === prep.rawHash))
    );
    if (dup && !opts?.allowReuse) {
      const consumed = isLedgerEntryConsumed(dup);
      if (!consumed) {
        // Asset has NEVER generated a final video (usage_render_count === 0):
        // If it was locked in an unrendered draft ('reserved') or sitting in another bucket,
        // automatically release/re-home it to the user's requested bucket so it stays usable!
        const prevStatus = dup.status;
        if (dup.status === "reserved") {
          const srcInVid = detachEntryFromDraftVideo(cDir, dup);
          const targetDir = path.join(cDir, "_bank_bahan", prep.bucket);
          const bankCandidate = path.join(targetDir, dup.filename);
          if (!fs.existsSync(bankCandidate)) {
            if (srcInVid && fs.existsSync(srcInVid)) {
              const dest = uniqueDestPath(targetDir, dup.filename);
              moveFileSafely(srcInVid, dest.path);
              dup.filename = dest.filename;
            } else if (prep.tempPath && fs.existsSync(prep.tempPath)) {
              const dest = uniqueDestPath(targetDir, prep.namaAman);
              moveFileSafely(prep.tempPath, dest.path);
              dup.filename = dest.filename;
            }
          }
          dup.bucket = prep.bucket;
          if (prep.bucket === "detail" || prep.bucket === "demo") {
            dup.media_role = prep.bucket;
          } else if (prep.mediaRole) {
            dup.media_role = prep.mediaRole;
          }
          dup.status = "available";
          dup.assigned_video_id = null;
          dup.reserved_at = null;
          dup.sha256 = prep.hash;
          if (prep.rawHash) dup.sha256_raw = prep.rawHash;
          if (prep.durasi !== null) dup.durasi = prep.durasi;
          saveLedger(ledger, wsRoot);
          return {
            entry: dup,
            filename: dup.filename,
            reused_existing: true,
            restored_from_status: prevStatus,
          };
        }

        if (dup.status === "available" && dup.bucket !== prep.bucket) {
          const oldPath = path.join(cDir, "_bank_bahan", dup.bucket, dup.filename);
          const targetDir = path.join(cDir, "_bank_bahan", prep.bucket);
          const dest = uniqueDestPath(targetDir, dup.filename);
          if (fs.existsSync(oldPath)) {
            moveFileSafely(oldPath, dest.path);
            dup.filename = dest.filename;
          } else if (prep.tempPath && fs.existsSync(prep.tempPath)) {
            moveFileSafely(prep.tempPath, dest.path);
            dup.filename = dest.filename;
          }
          dup.bucket = prep.bucket;
          if (prep.bucket === "detail" || prep.bucket === "demo") {
            dup.media_role = prep.bucket;
          } else if (prep.mediaRole) {
            dup.media_role = prep.mediaRole;
          }
          dup.sha256 = prep.hash;
          if (prep.rawHash) dup.sha256_raw = prep.rawHash;
          saveLedger(ledger, wsRoot);
          return {
            entry: dup,
            filename: dup.filename,
            reused_existing: true,
            restored_from_status: prevStatus,
          };
        }

        // Same bucket and already available: ensure physical file exists on disk
        const existingPath = path.join(cDir, "_bank_bahan", dup.bucket, dup.filename);
        if (!fs.existsSync(existingPath) && prep.tempPath && fs.existsSync(prep.tempPath)) {
          fs.mkdirSync(path.dirname(existingPath), { recursive: true });
          moveFileSafely(prep.tempPath, existingPath);
        }
        if (prep.rawHash && !dup.sha256_raw) {
          dup.sha256_raw = prep.rawHash;
          saveLedger(ledger, wsRoot);
        }
        if (opts?.skipDuplicate) {
          return {
            entry: dup,
            filename: dup.filename,
            skipped_duplicate: true,
            duplicate_of: dup.filename,
            duplicate_status: dup.status,
            duplicate_bucket: dup.bucket,
            can_reuse: true,
          };
        }
        return {
          entry: dup,
          filename: dup.filename,
          reused_existing: true,
        };
      }

      // Already consumed in at least 1 final rendered video
      if (opts?.skipDuplicate) {
        return {
          filename: dup.filename,
          skipped_duplicate: true,
          duplicate_of: dup.filename,
          duplicate_status: "consumed",
          duplicate_bucket: dup.bucket,
          can_reuse: true,
        };
      }
      throw new Error(
        `Duplikasi ditolak: '${prep.namaAman}' sudah berhasil dipakai render pada video '${dup.last_rendered_video_id || dup.assigned_video_id || "-"}'.`
      );
    }

    const targetDir = path.join(cDir, "_bank_bahan", prep.bucket);
    const dest = uniqueDestPath(targetDir, prep.namaAman);
    const finalName = dest.filename;
    moveFileSafely(prep.tempPath, dest.path);

    let matchedScript: string | null = null;
    let matchedBlueprint: string | null = null;
    if (prep.bucket === "vo") {
      const voDir = path.join(cDir, "_bank_bahan", "vo");
      const stem = path.basename(finalName, path.extname(finalName)).toLowerCase();
      for (const f of fs.readdirSync(voDir)) {
        const lower = f.toLowerCase();
        if (lower.endsWith(".blueprint.json")) {
          const bpStem = lower.slice(0, -".blueprint.json".length);
          if (bpStem === stem) matchedBlueprint = f;
          continue;
        }
        const fExt = path.extname(f).toLowerCase();
        if (EKSTENSI_SKRIP.has(fExt) && path.basename(f, fExt).toLowerCase() === stem) {
          matchedScript = f;
        }
      }
    }

    const entry: LedgerEntry = {
      id: `${prep.bucket}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      sha256: prep.hash,
      ...(prep.rawHash ? { sha256_raw: prep.rawHash } : {}),
      filename: finalName,
      bucket: prep.bucket,
      ...(prep.mediaRole ? { media_role: prep.mediaRole } : {}),
      status: "available",
      durasi: prep.durasi,
      size_bytes: prep.sizeBytes,
      script_file: matchedScript,
      ...(matchedBlueprint ? { blueprint_file: matchedBlueprint } : {}),
      assigned_video_id: null,
      added_at: nowIso(),
      reserved_at: null,
      consumed_at: null,
      usage_render_count: 0,
      last_rendered_video_id: null,
    };
    ledger.entries.push(entry);
    saveLedger(ledger, wsRoot);

    return { entry, filename: finalName, script_attached_to: matchedScript };
  } finally {
    if (prep.tempPath && fs.existsSync(prep.tempPath)) {
      try {
        fs.unlinkSync(prep.tempPath);
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

export async function uploadToBankBahan(params: {
  campaignId: string;
  bucket: AssetBucket;
  mediaRole?: MediaRole;
  originalName: string;
  buffer: Buffer;
  wsRoot?: string | null;
  skipDuplicate?: boolean;
  allowReuse?: boolean;
}): Promise<{
  entry?: LedgerEntry;
  script_attached_to?: string | null;
  filename: string;
  skipped_duplicate?: boolean;
  duplicate_of?: string;
  duplicate_status?: AssetStatus;
  duplicate_bucket?: AssetBucket;
  can_reuse?: boolean;
  reused_existing?: boolean;
  restored_from_status?: AssetStatus;
}> {
  const prep = await prepareUploadToBankBahan(params);
  return commitPreparedUploadToBankBahan(prep, {
    wsRoot: params.wsRoot,
    skipDuplicate: params.skipDuplicate,
    allowReuse: params.allowReuse,
  });
}

export function releaseBankBahanAsset(
  campaignId: string,
  entryId: string,
  wsRoot?: string | null,
  forceFromConsumed = false
): LedgerEntry {
  const cDir = campaignDir(campaignId, wsRoot);
  const ledger = loadLedger(campaignId, wsRoot);
  const entry = ledger.entries.find((e) => e.id === entryId);
  if (!entry) throw new Error("Bahan tidak ditemukan di Stok Bahan.");

  if (entry.status === "available") {
    return entry;
  }
  if (isLedgerEntryConsumed(entry) && !forceFromConsumed) {
    throw new Error(
      `Bahan '${entry.filename}' sudah pernah dipakai render final (${entry.usage_render_count || 1}x).`
    );
  }

  const srcInVid = detachEntryFromDraftVideo(cDir, entry);
  const bankDir = path.join(cDir, "_bank_bahan", entry.bucket);
  const existingBankPath = path.join(bankDir, entry.filename);
  if (!fs.existsSync(existingBankPath)) {
    if (srcInVid && fs.existsSync(srcInVid)) {
      const dest = uniqueDestPath(bankDir, entry.filename);
      moveFileSafely(srcInVid, dest.path);
      entry.filename = dest.filename;
    } else if (entry.assigned_video_id) {
      const terpakaiSrc = path.join(cDir, "_terpakai", entry.assigned_video_id, entry.filename);
      if (fs.existsSync(terpakaiSrc)) {
        const dest = uniqueDestPath(bankDir, entry.filename);
        copyOrHardlinkSafely(terpakaiSrc, dest.path);
        entry.filename = dest.filename;
      }
    }
  }

  entry.status = "available";
  entry.assigned_video_id = null;
  entry.reserved_at = null;
  if (!entry.usage_render_count) {
    entry.consumed_at = null;
  }
  saveLedger(ledger, wsRoot);
  return entry;
}

export function setBankBahanAssetUsability(
  campaignId: string,
  entryId: string,
  usable: boolean,
  wsRoot?: string | null
): LedgerEntry {
  const ledger = loadLedger(campaignId, wsRoot);
  const entry = ledger.entries.find((e) => e.id === entryId);
  if (!entry) throw new Error("Bahan tidak ditemukan di Stok Bahan.");
  entry.manual_usable_override = usable;
  entry.usable = usable;
  entry.unusable_reason = usable ? null : entry.unusable_reason || "Ditandai manual tidak layak pakai";
  saveLedger(ledger, wsRoot);
  return entry;
}

export function deleteBankBahanAsset(
  campaignId: string,
  entryIdOrFilename: string,
  bucket?: AssetBucket | null,
  wsRoot?: string | null
): void {
  const cDir = campaignDir(campaignId, wsRoot);
  if (bucket === "bgm") {
    const safe = bersihkanNamaFile(entryIdOrFilename, "");
    const p = path.join(cDir, "_bank_bahan", "bgm", safe);
    if (safe && fs.existsSync(p)) fs.unlinkSync(p);
    return;
  }

  const ledger = loadLedger(campaignId, wsRoot);
  const idx = ledger.entries.findIndex(
    (e) => e.id === entryIdOrFilename || (bucket ? e.bucket === bucket && e.filename === entryIdOrFilename : false)
  );
  if (idx === -1) throw new Error("Bahan tidak ditemukan di Stok Bahan.");
  const entry = ledger.entries[idx];
  if (isLedgerEntryConsumed(entry)) {
    throw new Error(
      `Bahan '${entry.filename}' sudah selesai dirender permanen dan tidak dapat dihapus dari Stok Bahan.`
    );
  }
  // Guard deletion if footage is still referenced as a shared master by any VideoUnit
  const vRoot = path.join(cDir, "videos");
  if (fs.existsSync(vRoot)) {
    const referencingVideos: string[] = [];
    for (const vid of fs.readdirSync(vRoot)) {
      const vMetaPath = path.join(vRoot, vid, "meta.json");
      if (!fs.existsSync(vMetaPath)) continue;
      try {
        const vm = JSON.parse(fs.readFileSync(vMetaPath, "utf8"));
        if (Array.isArray(vm.shared_entry_ids) && vm.shared_entry_ids.includes(entry.id)) {
          referencingVideos.push(vm.title || vid);
        }
      } catch {
        // ignore corrupt meta
      }
    }
    if (referencingVideos.length > 0) {
      throw new Error(
        `Bahan '${entry.filename}' sedang dipakai bersama oleh ${referencingVideos.length} video (${referencingVideos.slice(0, 2).join(", ")}). Hapus atau lepas referensi video terkait terlebih dahulu.`
      );
    }
  }
  if (entry.status === "reserved") {
    const inVid = detachEntryFromDraftVideo(cDir, entry);
    if (inVid && fs.existsSync(inVid)) {
      fs.unlinkSync(inVid);
    }
  }
  const p = path.join(cDir, "_bank_bahan", entry.bucket, entry.filename);
  if (fs.existsSync(p)) fs.unlinkSync(p);
  if (entry.bucket === "vo" && entry.blueprint_file) {
    const bpPath = path.join(cDir, "_bank_bahan", "vo", path.basename(entry.blueprint_file));
    if (fs.existsSync(bpPath)) fs.unlinkSync(bpPath);
  }
  ledger.entries.splice(idx, 1);
  saveLedger(ledger, wsRoot);
}

export function moveBankBahanAssetBucket(params: {
  campaignId: string;
  entryId: string;
  targetBucket: Extract<AssetBucket, "detail" | "demo" | "umum">;
  targetMediaRole?: MediaRole;
  wsRoot?: string | null;
}): LedgerEntry {
  const { campaignId, entryId, targetBucket, targetMediaRole, wsRoot } = params;
  const cDir = campaignDir(campaignId, wsRoot);
  ensureCampaignDirs(cDir);
  const ledger = loadLedger(campaignId, wsRoot);
  const entry = ledger.entries.find((e) => e.id === entryId);
  if (!entry) throw new Error("Bahan tidak ditemukan di Stok Bahan.");
  if (isLedgerEntryConsumed(entry)) {
    throw new Error(
      `Bahan '${entry.filename}' sudah selesai dirender permanen dan tidak dapat dipindahkan kategorinya.`
    );
  }
  if (entry.bucket !== "detail" && entry.bucket !== "demo" && entry.bucket !== "umum") {
    throw new Error("Hanya klip video (Detail / Demo / Umum) yang dapat dipindahkan kategorinya.");
  }

  let srcInVid: string | null = null;
  if (entry.status === "reserved") {
    srcInVid = detachEntryFromDraftVideo(cDir, entry);
    entry.status = "available";
    entry.assigned_video_id = null;
    entry.reserved_at = null;
  }

  const nextRole: MediaRole =
    targetBucket === "detail" || targetBucket === "demo"
      ? targetBucket
      : targetMediaRole === "hybrid"
        ? "hybrid"
        : "umum";

  if (entry.bucket !== targetBucket || srcInVid) {
    const bankPath = path.join(cDir, "_bank_bahan", entry.bucket, entry.filename);
    const srcPath = srcInVid && fs.existsSync(srcInVid) ? srcInVid : bankPath;
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Berkas fisik '${entry.filename}' tidak ditemukan di _bank_bahan/${entry.bucket}.`);
    }
    const destDir = path.join(cDir, "_bank_bahan", targetBucket);
    const dest = uniqueDestPath(destDir, entry.filename);
    moveFileSafely(srcPath, dest.path);

    entry.bucket = targetBucket;
    entry.filename = dest.filename;
  }

  entry.media_role = nextRole;
  saveLedger(ledger, wsRoot);

  // Persist user's explicit correction for future imports of the same clip
  const hashes = [entry.sha256, entry.sha256_raw].filter(Boolean) as string[];
  if (hashes.length > 0) {
    const cfg = loadCampaignConfig(campaignId, wsRoot);
    const nextOverrides = { ...(cfg.smart_classifier_hints?.sha256_overrides || {}) };
    for (const h of hashes) {
      nextOverrides[h] = targetBucket;
    }
    cfg.smart_classifier_hints = {
      ...(cfg.smart_classifier_hints || {}),
      sha256_overrides: nextOverrides,
    };
    saveCampaignConfig(cfg, wsRoot);
  }

  return entry;
}

/* ---------------- Video Unit Creation, Auto-Pair, & Lifecycle ---------------- */

function nextVideoId(campaignId: string, labelHint?: string | null, wsRoot?: string | null): string {
  const cDir = campaignDir(campaignId, wsRoot);
  const vRoot = path.join(cDir, "videos");
  fs.mkdirSync(vRoot, { recursive: true });
  const existing = fs.readdirSync(vRoot);
  let maxNum = 0;
  for (const name of existing) {
    const m = name.match(/^v(\d+)/i);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }
  const numStr = String(maxNum + 1).padStart(3, "0");
  const hint = labelHint
    ? slugAman(path.basename(labelHint, path.extname(labelHint)), "")
        .slice(0, 22)
        .replace(/[_.-]+$/g, "")
    : "";
  let candidate = hint ? `v${numStr}_${hint}` : `v${numStr}`;
  let k = 2;
  while (fs.existsSync(path.join(vRoot, candidate))) {
    candidate = `${hint ? `v${numStr}_${hint}` : `v${numStr}`}_${k}`;
    k++;
  }
  return candidate;
}

function resolveSharedEntrySourcePath(cDir: string, entry: LedgerEntry): string | null {
  if (entry.source_asset_path) {
    const resolvedRef = path.resolve(entry.source_asset_path);
    const campaignsBase = path.resolve(path.dirname(cDir));
    const wsBase = path.resolve(path.dirname(campaignsBase));
    if (
      (resolvedRef.startsWith(campaignsBase + path.sep) ||
        resolvedRef.startsWith(path.join(wsBase, "_product_cache") + path.sep)) &&
      fs.existsSync(resolvedRef)
    ) {
      return resolvedRef;
    }
  }
  const bankPath = path.join(cDir, "_bank_bahan", entry.bucket, entry.filename);
  if (fs.existsSync(bankPath)) return bankPath;
  if (entry.assigned_video_id) {
    const videoPath = path.join(cDir, "videos", entry.assigned_video_id, entry.filename);
    if (fs.existsSync(videoPath)) return videoPath;
    const terpakaiPath = path.join(cDir, "_terpakai", entry.assigned_video_id, entry.filename);
    if (fs.existsSync(terpakaiPath)) return terpakaiPath;
  }
  return null;
}

export function createVideoUnitFromEntries(
  params: {
    campaignId: string;
    title?: string | null;
    voEntryId?: string | null;
    detailEntryIds?: string[];
    demoEntryIds?: string[];
    umumEntryIds?: string[];
    sharedEntryIds?: string[];
    footage_mode?: FootageMode;
    pairing_strategy?: VideoUnitMeta["pairing_strategy"];
    segment_slice_index?: number;
    segment_slice_total?: number;
    virtual_punch_in_detail?: boolean;
    notes?: string;
    strategi_hook?: StrategiHook;
  },
  wsRoot?: string | null,
  outputDir?: string | null
): VideoUnitSummary {
  const { campaignId } = params;
  const campCfg = loadCampaignConfig(campaignId, wsRoot);
  const ledger = loadLedger(campaignId, wsRoot);
  const cDir = campaignDir(campaignId, wsRoot);

  const sharedSet = new Set(params.sharedEntryIds || []);
  const requestedIds = [
    ...(params.voEntryId ? [params.voEntryId] : []),
    ...(params.detailEntryIds || []),
    ...(params.demoEntryIds || []),
    ...(params.umumEntryIds || []),
  ];
  const uniqueRequested = [...new Set(requestedIds)];
  const entriesToOwn: LedgerEntry[] = [];
  const entriesToShare: Array<{ entry: LedgerEntry; srcPath: string }> = [];

  for (const id of uniqueRequested) {
    const entry = ledger.entries.find((e) => e.id === id);
    if (!entry) throw new Error(`Aset '${id}' tidak ditemukan di Project.`);
    const isShared = sharedSet.has(id) && entry.bucket !== "vo";
    if (isShared) {
      if (entry.status !== "available" && entry.status !== "reserved") {
        throw new Error(
          `Aset berbagi '${entry.filename}' sudah tidak dapat dipakai (status: ${entry.status}).`
        );
      }
      const srcPath = resolveSharedEntrySourcePath(cDir, entry);
      if (!srcPath) {
        throw new Error(`Berkas fisik '${entry.filename}' tidak ditemukan untuk dipakai bersama.`);
      }
      entriesToShare.push({ entry, srcPath });
    } else {
      if (entry.status !== "available") {
        throw new Error(
          `Aset '${entry.filename}' sudah tidak tersedia (status: ${entry.status}${entry.assigned_video_id ? ` di ${entry.assigned_video_id}` : ""}).`
        );
      }
      const srcPath = path.join(cDir, "_bank_bahan", entry.bucket, entry.filename);
      if (!fs.existsSync(srcPath)) {
        throw new Error(`Berkas fisik '${entry.filename}' hilang dari _bank_bahan/${entry.bucket}.`);
      }
      entriesToOwn.push(entry);
    }
  }

  const existingVideos = listCampaignVideos(campaignId, wsRoot, outputDir);
  const maxOrder = existingVideos.reduce((m, x) => Math.max(m, x.order || 0), 0);

  const voEntry = entriesToOwn.find((e) => e.bucket === "vo") || null;
  const videoId = nextVideoId(campaignId, params.title || voEntry?.filename, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  fs.mkdirSync(vDir, { recursive: true });

  const detailFiles: string[] = [];
  const demoFiles: string[] = [];
  const umumFiles: string[] = [];
  let voFile: string | null = null;
  let skripFile: string | null = null;

  const tsNow = nowIso();
  for (const entry of entriesToOwn) {
    const src = path.join(cDir, "_bank_bahan", entry.bucket, entry.filename);
    const dest = uniqueDestPath(vDir, entry.filename);
    moveFileSafely(src, dest.path);
    entry.filename = dest.filename;
    entry.status = "reserved";
    entry.assigned_video_id = videoId;
    entry.reserved_at = tsNow;

    if (entry.bucket === "vo") {
      voFile = dest.filename;
      if (entry.script_file) {
        const scrSrc = path.join(cDir, "_bank_bahan", "vo", entry.script_file);
        if (fs.existsSync(scrSrc)) {
          const scrExt = path.extname(entry.script_file).toLowerCase();
          const destScriptName = scrExt === ".srt" ? "skrip.srt" : "skrip.txt";
          moveFileSafely(scrSrc, path.join(vDir, destScriptName));
          skripFile = destScriptName;
        }
      }
      const voStem = path.basename(entry.filename, path.extname(entry.filename)).toLowerCase();
      const bpCandidate = entry.blueprint_file
        ? path.join(cDir, "_bank_bahan", "vo", path.basename(entry.blueprint_file))
        : path.join(cDir, "_bank_bahan", "vo", `${voStem}.blueprint.json`);
      if (fs.existsSync(bpCandidate)) {
        moveFileSafely(bpCandidate, path.join(vDir, "gagaswara_blueprint.json"));
      }
    } else if (entry.bucket === "detail") {
      detailFiles.push(dest.filename);
    } else if (entry.bucket === "demo") {
      demoFiles.push(dest.filename);
    } else if (entry.bucket === "umum") {
      umumFiles.push(dest.filename);
    }
  }

  const resolvedSharedIds: string[] = [];
  for (const { entry, srcPath } of entriesToShare) {
    const dest = uniqueDestPath(vDir, entry.filename);
    copyOrHardlinkSafely(srcPath, dest.path);
    resolvedSharedIds.push(entry.id);
    if (entry.bucket === "detail") {
      detailFiles.push(dest.filename);
    } else if (entry.bucket === "demo") {
      demoFiles.push(dest.filename);
    } else if (entry.bucket === "umum") {
      umumFiles.push(dest.filename);
    }
  }

  const bp = readGagaswaraBlueprintFromDir(vDir);
  const orderNum = maxOrder + 1;
  const scriptOrder = bp?.script_order && bp.script_order > 0 ? bp.script_order : orderNum;
  const rawTitleInput =
    String(params.title || "").trim() ||
    bp?.script_title?.trim() ||
    voFile ||
    videoId;
  const cleanTitle = formatConsistentScriptTitle({
    order: scriptOrder,
    rawTitle: rawTitleInput,
  });

  const strategiAuto: StrategiHook =
    campCfg.variasi_strategi_hook !== false
      ? STRATEGI_HOOK_ROTASI[(orderNum - 1) % STRATEGI_HOOK_ROTASI.length]
      : "auto";

  const meta: VideoUnitMeta = {
    id: videoId,
    title: cleanTitle,
    order: orderNum,
    vo_file: voFile,
    skrip_file: skripFile,
    detail_files: detailFiles,
    demo_files: demoFiles,
    umum_files: umumFiles,
    ...(params.footage_mode ? { footage_mode: params.footage_mode } : {}),
    ...(params.pairing_strategy ? { pairing_strategy: params.pairing_strategy } : {}),
    ...(params.segment_slice_index !== undefined
      ? { segment_slice_index: params.segment_slice_index }
      : {}),
    ...(params.segment_slice_total !== undefined
      ? { segment_slice_total: params.segment_slice_total }
      : {}),
    ...(resolvedSharedIds.length ? { shared_entry_ids: resolvedSharedIds } : {}),
    ...(params.virtual_punch_in_detail !== undefined
      ? { virtual_punch_in_detail: params.virtual_punch_in_detail }
      : {}),
    marked_ready: false,
    created_at: tsNow,
    updated_at: tsNow,
    rendered_at: null,
    output_file: null,
    notes: params.notes || "",
    strategi_hook: params.strategi_hook || strategiAuto,
  };

  saveLedger(ledger, wsRoot);
  saveVideoMeta(vDir, meta);
  writeVideoProyekJson(vDir, campCfg, meta);

  return summarizeVideoUnit(campaignId, videoId, ledger, wsRoot, outputDir);
}

function finalizeSliceMetadata(siapDibuat: AutoPairPlanItem[]): void {
  const usageCounts = new Map<string, number>();
  for (const item of siapDibuat) {
    const seenInItem = new Set<string>();
    for (const e of [...item.detail, ...item.demo, ...item.umum]) {
      if (!seenInItem.has(e.id)) {
        seenInItem.add(e.id);
        usageCounts.set(e.id, (usageCounts.get(e.id) || 0) + 1);
      }
    }
  }
  const nextSliceIdx = new Map<string, number>();
  for (const item of siapDibuat) {
    const sharedCandidates = [...item.detail, ...item.demo, ...item.umum].filter(
      (e) => (usageCounts.get(e.id) || 0) > 1
    );
    if (sharedCandidates.length > 0) {
      const primaryMaster = sharedCandidates[0];
      const totalSlices = usageCounts.get(primaryMaster.id) || 1;
      const curIdx = nextSliceIdx.get(primaryMaster.id) || 0;
      nextSliceIdx.set(primaryMaster.id, curIdx + 1);
      item.segment_slice_index = curIdx;
      item.segment_slice_total = totalSlices;
      if (!item.note) {
        item.note =
          curIdx === 0
            ? `Potongan 1/${totalSlices} dari master footage`
            : `Potongan ${curIdx + 1}/${totalSlices} dari master footage (timestamp unik)`;
      }
    }
  }
}

export function previewAutoPair(
  params: {
    campaignId: string;
    minDetail?: number;
    minDemo?: number;
    rasioDurasiMin?: number;
    wajibDetailDanDemo?: boolean;
    maksVideo?: number | null;
    footageMode?: FootageMode;
    allowPreflightOverride?: boolean;
  },
  wsRoot?: string | null
): AutoPairPreview {
  const { campaignId } = params;
  let campDefaults: CampaignConfig | null;
  try {
    campDefaults = loadCampaignConfig(campaignId, wsRoot);
  } catch {
    campDefaults = null;
  }
  const footageMode: FootageMode =
    params.footageMode || campDefaults?.footage_mode || "multi_demo_detail";
  const ledger = loadLedger(campaignId, wsRoot);
  const avail = ledger.entries.filter((e) => e.status === "available");
  const hasHybridAvail = avail.some((e) => e.bucket === "umum" && e.media_role === "hybrid");
  const allowPreflightOverride = params.allowPreflightOverride === true;
  const wajibKeduanya =
    footageMode === "multi_demo_detail" &&
    !hasHybridAvail &&
    !allowPreflightOverride &&
    params.wajibDetailDanDemo !== false;
  const minDetail = Math.max(
    0,
    Number(params.minDetail ?? campDefaults?.autopair_min_detail ?? (wajibKeduanya ? 1 : 0))
  );
  const minDemo = Math.max(
    0,
    Number(params.minDemo ?? campDefaults?.autopair_min_demo ?? (wajibKeduanya ? 1 : 0))
  );
  const rasio = Math.max(
    0.8,
    Number(params.rasioDurasiMin ?? campDefaults?.autopair_rasio_durasi ?? 1.2)
  );

  const waitingVideos = listCampaignVideos(campaignId, wsRoot).filter(
    (v) =>
      v.status === "menunggu_bahan" &&
      v.has_vo &&
      !v.has_detail &&
      !v.has_demo &&
      v.umum_files.length === 0
  );
  const waitingCandidates: Array<{
    vo: LedgerEntry;
    existingVideoId?: string;
    existingVideoTitle?: string;
  }> = waitingVideos.map((v) => {
    const voLedger =
      ledger.entries.find((e) => e.assigned_video_id === v.id && e.bucket === "vo") ||
      ({
        id: `__waiting_vo_${v.id}`,
        sha256: "",
        filename: v.vo_file || `${v.id}.wav`,
        bucket: "vo",
        status: "reserved",
        durasi: v.vo_durasi,
        size_bytes: 0,
        script_file: v.skrip_file || null,
        assigned_video_id: v.id,
        added_at: v.created_at,
      } as LedgerEntry);
    return {
      vo: voLedger,
      existingVideoId: v.id,
      existingVideoTitle: v.title,
    };
  });

  const voPool = avail
    .filter((e) => e.bucket === "vo")
    .sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }));
  const combinedVoCandidates: Array<{
    vo: LedgerEntry;
    existingVideoId?: string;
    existingVideoTitle?: string;
  }> = [...waitingCandidates, ...voPool.map((vo) => ({ vo }))];

  const seenSha = new Set<string>();
  const dedupUniqueBySha = (entries: LedgerEntry[]): LedgerEntry[] =>
    entries.filter((e) => {
      const sha = String(e.sha256 || "").trim();
      if (!sha) return true;
      if (seenSha.has(sha)) return false;
      seenSha.add(sha);
      return true;
    });

  const isEntryUsable = (e: LedgerEntry): boolean => {
    const anyE = e as any;
    if (anyE.manual_usable_override === true) return true;
    if (anyE.usable === false) return false;
    if (typeof anyE.black_ratio === "number" && anyE.black_ratio >= 0.72) return false;
    const hasCrispDetailTexture =
      (typeof anyE.macro_detail_quality === "number" && anyE.macro_detail_quality >= 0.35) ||
      (typeof anyE.sharpness_center === "number" && anyE.sharpness_center >= 0.22) ||
      (typeof anyE.edge_density === "number" && anyE.edge_density >= 0.08) ||
      (e.bucket === "detail" &&
        typeof anyE.sharpness_score === "number" &&
        anyE.sharpness_score >= 0.16);
    if (
      typeof anyE.freeze_ratio === "number" &&
      anyE.freeze_ratio >= 0.92 &&
      !hasCrispDetailTexture
    ) {
      return false;
    }
    if (typeof anyE.sharpness_score === "number" && anyE.sharpness_score < 0.08 && !hasCrispDetailTexture) {
      return false;
    }
    return true;
  };
  const detailPoolAll = dedupUniqueBySha(
    avail
      .filter((e) => e.bucket === "detail")
      .sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }))
  );
  const demoPoolAll = dedupUniqueBySha(
    avail
      .filter((e) => e.bucket === "demo")
      .sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }))
  );
  const detailPool = detailPoolAll.filter(isEntryUsable);
  const demoPool = demoPoolAll.filter(isEntryUsable);
  const umumPool = dedupUniqueBySha(
    avail
      .filter((e) => e.bucket === "umum" && isEntryUsable(e))
      .sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }))
  );

  const strictUniquePerScript =
    campDefaults?.pairing_policy === "strict_unique" ||
    (campDefaults?.pairing_policy === undefined && campDefaults?.larang_pakai_ulang_ketat === true);
  const hybridPool = umumPool.filter((e) => e.media_role === "hybrid");
  const pureUmumPool = umumPool.filter((e) => e.media_role !== "hybrid");
  const totalFootageAvail = detailPool.length + demoPool.length + umumPool.length;
  const limit =
    params.maksVideo && params.maksVideo > 0 ? params.maksVideo : combinedVoCandidates.length;
  const targetCount = Math.min(combinedVoCandidates.length, limit);
  const siapDibuat: AutoPairPlanItem[] = [];
  const sisaKurang: AutoPairPreview["sisa_vo_kurang"] = [];

  let needDetailTotal = 0;
  let needDemoTotal = 0;
  let needFootageTotal = 0;
  let needDurTotal = 0;

  if (footageMode === "single_per_video") {
    const masterOrder = [...hybridPool, ...pureUmumPool, ...detailPool, ...demoPool];
    const singleQueue = [...masterOrder];

    if (singleQueue.length === 0) {
      for (let i = 0; i < targetCount; i++) {
        const cand = combinedVoCandidates[i];
        const vo = cand.vo;
        const voDur = Math.max(3, Number(vo.durasi || 15));
        const targetDur = Number((voDur * rasio).toFixed(1));
        needFootageTotal += 1;
        needDurTotal += targetDur;
        sisaKurang.push({
          vo,
          alasan: "Menunggu minimal 1 video footage (1-Shot Lengkap)",
          kurang_detail: 0,
          kurang_demo: 0,
          kurang_footage: 1,
          kurang_durasi_detik: targetDur,
        });
      }
    } else {
      const ownedCount = Math.min(targetCount, singleQueue.length);
      for (let i = 0; i < ownedCount; i++) {
        const cand = combinedVoCandidates[i];
        const vo = cand.vo;
        const voDur = Math.max(3, Number(vo.durasi || 15));
        const targetDur = Number((voDur * rasio).toFixed(1));
        const clip = singleQueue.shift()!;
        siapDibuat.push({
          vo,
          skrip_file: vo.script_file || null,
          detail: clip.bucket === "detail" ? [clip] : [],
          demo: clip.bucket === "demo" ? [clip] : [],
          umum: clip.bucket === "umum" ? [clip] : [],
          total_durasi_footage: Number(Number(clip.durasi || 4).toFixed(1)),
          target_durasi: targetDur,
          mode_used: "single_per_video",
          pairing_strategy: "single_shot",
          virtual_punch_in_detail: false,
          ...(cand.existingVideoId
            ? { existing_video_id: cand.existingVideoId, existing_video_title: cand.existingVideoTitle }
            : {}),
        });
      }

      if (
        siapDibuat.length > 0 &&
        singleQueue.length > 0 &&
        ownedCount >= combinedVoCandidates.length
      ) {
        let progressMade = true;
        while (singleQueue.length > 0 && progressMade) {
          progressMade = false;
          const orderIdx = siapDibuat
            .map((_, idx) => idx)
            .sort((a, b) => {
              const needA = siapDibuat[a].total_durasi_footage < siapDibuat[a].target_durasi ? 0 : 1;
              const needB = siapDibuat[b].total_durasi_footage < siapDibuat[b].target_durasi ? 0 : 1;
              if (needA !== needB) return needA - needB;
              const countA =
                siapDibuat[a].detail.length + siapDibuat[a].demo.length + siapDibuat[a].umum.length;
              const countB =
                siapDibuat[b].detail.length + siapDibuat[b].demo.length + siapDibuat[b].umum.length;
              if (countA !== countB) return countA - countB;
              return siapDibuat[a].total_durasi_footage - siapDibuat[b].total_durasi_footage;
            });

          for (const idx of orderIdx) {
            if (!singleQueue.length) break;
            const targetItem = siapDibuat[idx];
            const countClips =
              targetItem.detail.length + targetItem.demo.length + targetItem.umum.length;
            if (targetItem.total_durasi_footage >= targetItem.target_durasi * 1.5 && countClips >= 3) {
              continue;
            }
            const extra = singleQueue.shift()!;
            if (extra.bucket === "detail") targetItem.detail.push(extra);
            else if (extra.bucket === "demo") targetItem.demo.push(extra);
            else targetItem.umum.push(extra);
            targetItem.total_durasi_footage = Number(
              (targetItem.total_durasi_footage + Number(extra.durasi || 4)).toFixed(1)
            );
            progressMade = true;
          }
        }
      }

      for (let i = ownedCount; i < targetCount; i++) {
        const cand = combinedVoCandidates[i];
        const vo = cand.vo;
        const voDur = Math.max(3, Number(vo.durasi || 15));
        const targetDur = Number((voDur * rasio).toFixed(1));
        if (strictUniquePerScript) {
          needFootageTotal += 1;
          needDurTotal += targetDur;
          sisaKurang.push({
            vo,
            alasan: "Butuh 1 file video unik berbeda lagi (1 skrip = 1 video berbeda)",
            kurang_detail: 0,
            kurang_demo: 0,
            kurang_footage: 1,
            kurang_durasi_detik: targetDur,
          });
        } else {
          const master = masterOrder[i % masterOrder.length];
          siapDibuat.push({
            vo,
            skrip_file: vo.script_file || null,
            detail: master.bucket === "detail" ? [master] : [],
            demo: master.bucket === "demo" ? [master] : [],
            umum: master.bucket === "umum" ? [master] : [],
            total_durasi_footage: Number(Number(master.durasi || 4).toFixed(1)),
            target_durasi: targetDur,
            mode_used: "single_per_video",
            pairing_strategy: "shared_master_slice",
            shared_entry_ids: [master.id],
            virtual_punch_in_detail: false,
            ...(cand.existingVideoId
              ? { existing_video_id: cand.existingVideoId, existing_video_title: cand.existingVideoTitle }
              : {}),
          });
        }
      }

      if (!strictUniquePerScript) {
        // In share_pool mode, mark any master referenced by >= 2 scripts as shared
        // so the original file stays intact inside _bank_bahan (hardlink/copy only).
        const useCounts = new Map<string, number>();
        for (const item of siapDibuat) {
          for (const e of [...item.detail, ...item.demo, ...item.umum]) {
            useCounts.set(e.id, (useCounts.get(e.id) || 0) + 1);
          }
        }
        for (const item of siapDibuat) {
          const sharedIds = [...item.detail, ...item.demo, ...item.umum]
            .filter((e) => (useCounts.get(e.id) || 0) > 1)
            .map((e) => e.id);
          if (sharedIds.length > 0) {
            item.shared_entry_ids = Array.from(new Set([...(item.shared_entry_ids || []), ...sharedIds]));
            if (item.pairing_strategy === "single_shot") {
              item.pairing_strategy = "shared_master_slice";
            }
          }
        }
      }

      finalizeSliceMetadata(siapDibuat);
    }
  } else if (wajibKeduanya) {
    const detWork = [...detailPool];
    const demWork = [...demoPool];
    const umWork = [...umumPool];
    const sharedDemoAnchor = demoPool;
    const sharedDetailAnchor = detailPool;

    for (let i = 0; i < targetCount; i++) {
      const cand = combinedVoCandidates[i];
      const vo = cand.vo;
      const voDur = Math.max(3, Number(vo.durasi || 15));
      const targetDur = Number((voDur * rasio).toFixed(1));
      const reqDet = Math.max(1, minDetail);
      const reqDem = Math.max(1, minDemo);

      if (detWork.length < reqDet || demWork.length < reqDem) {
        if (!strictUniquePerScript && sharedDetailAnchor.length >= reqDet && sharedDemoAnchor.length >= reqDem) {
          const detClip = sharedDetailAnchor[i % sharedDetailAnchor.length];
          const demClip = sharedDemoAnchor[i % sharedDemoAnchor.length];
          siapDibuat.push({
            vo,
            skrip_file: vo.script_file || null,
            detail: [detClip],
            demo: [demClip],
            umum: [],
            total_durasi_footage: Number((Number(detClip.durasi || 4) + Number(demClip.durasi || 4)).toFixed(1)),
            target_durasi: targetDur,
            mode_used: "multi_demo_detail",
            pairing_strategy: "shared_master_slice",
            shared_entry_ids: [detClip.id, demClip.id],
            virtual_punch_in_detail: false,
            note: "Berbagi pasangan klip Demo & Detail asli",
            ...(cand.existingVideoId
              ? { existing_video_id: cand.existingVideoId, existing_video_title: cand.existingVideoTitle }
              : {}),
          });
          continue;
        }
        const kDet = Math.max(0, reqDet - detWork.length);
        const kDem = Math.max(0, reqDem - demWork.length);
        needDetailTotal += kDet;
        needDemoTotal += kDem;
        needFootageTotal += kDet + kDem;
        needDurTotal += targetDur;
        const alasanParts: string[] = [];
        if (kDet > 0) {
          alasanParts.push(
            detailPool.length === 0 && detailPoolAll.length > 0
              ? "semua video Detail tidak layak (blur/gelap/freeze)"
              : `kurang ${kDet} video detail`
          );
        }
        if (kDem > 0) {
          alasanParts.push(
            demoPool.length === 0 && demoPoolAll.length > 0
              ? "semua video Demo tidak layak (blur/gelap/freeze)"
              : `kurang ${kDem} video demo`
          );
        }
        sisaKurang.push({
          vo,
          alasan: alasanParts.join(" & "),
          kurang_detail: kDet,
          kurang_demo: kDem,
          kurang_footage: kDet + kDem,
          kurang_durasi_detik: targetDur,
        });
        continue;
      }

      const pickedDetail: LedgerEntry[] = detWork.slice(0, reqDet);
      const pickedDemo: LedgerEntry[] = demWork.slice(0, reqDem);
      const pickedUmum: LedgerEntry[] = [];
      detWork.splice(0, reqDet);
      demWork.splice(0, reqDem);

      // Only absorb surplus clips into earlier scripts if enough remain for all upcoming VOs
      const remainingVos = Math.max(0, combinedVoCandidates.length - i - 1);
      const sumDur = () =>
        [...pickedDetail, ...pickedDemo, ...pickedUmum].reduce(
          (s, x) => s + Number(x.durasi || 4),
          0
        );

      let turnDemo = true;
      while (sumDur() < targetDur) {
        let added = false;
        const canTakeDemo = demWork.length > remainingVos * reqDem;
        const canTakeDetail = detWork.length > remainingVos * reqDet;
        if (turnDemo && canTakeDemo) {
          pickedDemo.push(demWork.shift()!);
          added = true;
        } else if (!turnDemo && canTakeDetail) {
          pickedDetail.push(detWork.shift()!);
          added = true;
        } else if (canTakeDemo) {
          pickedDemo.push(demWork.shift()!);
          added = true;
        } else if (canTakeDetail) {
          pickedDetail.push(detWork.shift()!);
          added = true;
        } else if (umWork.length > 0) {
          pickedUmum.push(umWork.shift()!);
          added = true;
        }
        turnDemo = !turnDemo;
        if (!added) break;
      }

      const totalDur = Number(sumDur().toFixed(1));
      siapDibuat.push({
        vo,
        skrip_file: vo.script_file || null,
        detail: pickedDetail,
        demo: pickedDemo,
        umum: pickedUmum,
        total_durasi_footage: totalDur,
        target_durasi: targetDur,
        mode_used: "multi_demo_detail",
        pairing_strategy: "balanced_demo_detail",
        virtual_punch_in_detail: false,
        ...(cand.existingVideoId
          ? { existing_video_id: cand.existingVideoId, existing_video_title: cand.existingVideoTitle }
          : {}),
      });
    }
    if (!strictUniquePerScript) {
      const useCounts = new Map<string, number>();
      for (const item of siapDibuat) {
        for (const e of [...item.detail, ...item.demo, ...item.umum]) {
          useCounts.set(e.id, (useCounts.get(e.id) || 0) + 1);
        }
      }
      for (const item of siapDibuat) {
        const sharedIds = [...item.detail, ...item.demo, ...item.umum]
          .filter((e) => (useCounts.get(e.id) || 0) > 1)
          .map((e) => e.id);
        if (sharedIds.length > 0) {
          item.shared_entry_ids = Array.from(new Set([...(item.shared_entry_ids || []), ...sharedIds]));
          if (item.pairing_strategy === "balanced_demo_detail" && siapDibuat.length > 1) {
            item.pairing_strategy = "shared_master_slice";
          }
        }
      }
    }
    if (siapDibuat.some((it) => (it.shared_entry_ids?.length || 0) > 0)) {
      finalizeSliceMetadata(siapDibuat);
    }
  } else {
    // Multi-script fair balanced pairing for 1 Video = 2+ Footage:
    // When strictUniquePerScript is active (default), guarantee every ready script receives
    // distinct unique source video files without sharing across sibling scripts.
    const allMasters = [...demoPool, ...detailPool, ...pureUmumPool, ...hybridPool];
    if (allMasters.length === 0) {
      for (let i = 0; i < targetCount; i++) {
        const cand = combinedVoCandidates[i];
        const vo = cand.vo;
        const voDur = Math.max(3, Number(vo.durasi || 15));
        const targetDur = Number((voDur * rasio).toFixed(1));
        needFootageTotal += 1;
        needDurTotal += targetDur;
        sisaKurang.push({
          vo,
          alasan: "Menunggu minimal 1 video bahan (Demo / Detail)",
          kurang_detail: 1,
          kurang_demo: 1,
          kurang_footage: 1,
          kurang_durasi_detik: targetDur,
        });
      }
    } else if (targetCount > 0) {
      const detQ = [...detailPool];
      const demQ = [...demoPool];
      const umQ = [...pureUmumPool, ...hybridPool];

      const readyCount = strictUniquePerScript
        ? Math.min(targetCount, allMasters.length)
        : targetCount;

      const plans = Array.from({ length: readyCount }, (_, i) => {
        const cand = combinedVoCandidates[i];
        const vo = cand.vo;
        const voDur = Math.max(3, Number(vo.durasi || 15));
        return {
          vo,
          existingVideoId: cand.existingVideoId,
          existingVideoTitle: cand.existingVideoTitle,
          targetDur: Number((voDur * rasio).toFixed(1)),
          detail: [] as LedgerEntry[],
          demo: [] as LedgerEntry[],
          umum: [] as LedgerEntry[],
          sharedIds: new Set<string>(),
          dur: 0,
        };
      });

      const addClipToPlan = (
        p: (typeof plans)[number],
        clip: LedgerEntry,
        isShared = false
      ) => {
        if (clip.bucket === "detail") p.detail.push(clip);
        else if (clip.bucket === "demo") p.demo.push(clip);
        else p.umum.push(clip);
        if (isShared) p.sharedIds.add(clip.id);
        p.dur = Number((p.dur + Number(clip.durasi || 4)).toFixed(1));
      };

      if (strictUniquePerScript) {
        // Pass 0: Guarantee 1 unique source video file for every ready script
        for (const p of plans) {
          if (demQ.length > 0) addClipToPlan(p, demQ.shift()!);
          else if (umQ.length > 0) addClipToPlan(p, umQ.shift()!);
          else if (detQ.length > 0) addClipToPlan(p, detQ.shift()!);
        }

        // Pass 1: Complement missing Demo or Detail using remaining unique clips
        for (const p of plans) {
          if (p.demo.length === 0 && demQ.length > 0) {
            addClipToPlan(p, demQ.shift()!);
          }
          if (p.detail.length === 0 && detQ.length > 0) {
            addClipToPlan(p, detQ.shift()!);
          }
        }
      } else {
        // share_pool mode: give every script access to the combined Scene Library (demo + detail + umum)
        // so all N scripts produce N distinct videos drawing from both demo & detail angles.
        const maxPerPlanPool = 12;
        const shareDemo = demoPool.slice(0, maxPerPlanPool);
        const shareDetail = detailPool.slice(0, maxPerPlanPool);
        const shareUmum = [...pureUmumPool, ...hybridPool].slice(0, maxPerPlanPool);
        const totalSharedPool = shareDemo.length + shareDetail.length + shareUmum.length;

        if (totalSharedPool <= maxPerPlanPool) {
          for (const p of plans) {
            const seenInPlan = new Set<string>();
            for (const c of [...shareDemo, ...shareDetail, ...shareUmum]) {
              if (seenInPlan.has(c.id)) continue;
              seenInPlan.add(c.id);
              addClipToPlan(p, c, plans.length > 1);
            }
          }
        } else {
          // Larger library: give each script a balanced rotated slice combining demo + detail + umum
          for (let pi = 0; pi < plans.length; pi++) {
            const p = plans[pi];
            const takeFrom = (arr: LedgerEntry[], count: number) => {
              if (arr.length === 0) return;
              const n = Math.min(arr.length, count);
              for (let k = 0; k < n; k++) {
                addClipToPlan(p, arr[(pi + k) % arr.length], plans.length > 1);
              }
            };
            takeFrom(shareDemo, 3);
            takeFrom(shareDetail, 3);
            takeFrom(shareUmum, 2);
          }
        }
        // Drain queues so Pass 3 does not duplicate clips already assigned
        detQ.length = 0;
        demQ.length = 0;
        umQ.length = 0;
      }

      // Pass 3: Evenly distribute surplus clips only when no other scripts are still waiting for footage
      const hasWaitingVosBeyondPlans = combinedVoCandidates.length > readyCount;
      let progressMade = !hasWaitingVosBeyondPlans;
      while (detQ.length + demQ.length + umQ.length > 0 && progressMade) {
        progressMade = false;
        const sortedIdx = plans
          .map((_, idx) => idx)
          .sort((a, b) => {
            const pa = plans[a];
            const pb = plans[b];
            const lackA =
              (pa.detail.length === 0 && detQ.length > 0) || (pa.demo.length === 0 && demQ.length > 0)
                ? 0
                : 1;
            const lackB =
              (pb.detail.length === 0 && detQ.length > 0) || (pb.demo.length === 0 && demQ.length > 0)
                ? 0
                : 1;
            if (lackA !== lackB) return lackA - lackB;
            const needA = pa.dur < pa.targetDur ? 0 : 1;
            const needB = pb.dur < pb.targetDur ? 0 : 1;
            if (needA !== needB) return needA - needB;
            const cntA = pa.detail.length + pa.demo.length + pa.umum.length;
            const cntB = pb.detail.length + pb.demo.length + pb.umum.length;
            if (cntA !== cntB) return cntA - cntB;
            return pa.dur - pb.dur;
          });

        for (const idx of sortedIdx) {
          if (detQ.length + demQ.length + umQ.length === 0) break;
          const p = plans[idx];
          const cnt = p.detail.length + p.demo.length + p.umum.length;
          if (p.dur >= p.targetDur * 1.5 && cnt >= 4) continue;

          let extra: LedgerEntry | undefined;
          if (p.detail.length === 0 && detQ.length > 0) extra = detQ.shift();
          else if (p.demo.length === 0 && demQ.length > 0) extra = demQ.shift();
          else if (demQ.length >= detQ.length && demQ.length > 0) extra = demQ.shift();
          else if (detQ.length > 0) extra = detQ.shift();
          else if (umQ.length > 0) extra = umQ.shift();

          if (extra) {
            addClipToPlan(p, extra);
            progressMade = true;
          }
        }
      }

      for (const p of plans) {
        const sharedArr = Array.from(p.sharedIds);
        const hasDet = p.detail.length > 0;
        const hasDem = p.demo.length > 0;
        let strategy: AutoPairPlanItem["pairing_strategy"] = "balanced_demo_detail";
        let note: string | undefined;

        if (sharedArr.length > 0) {
          strategy = "shared_master_slice";
          note = "Berbagi potongan waktu unik dari master footage";
        } else if (hasDet && hasDem) {
          strategy = "balanced_demo_detail";
        } else {
          strategy = "single_shot";
        }

        siapDibuat.push({
          vo: p.vo,
          skrip_file: p.vo.script_file || null,
          detail: p.detail,
          demo: p.demo,
          umum: p.umum,
          total_durasi_footage: p.dur,
          target_durasi: p.targetDur,
          mode_used: "multi_demo_detail",
          pairing_strategy: strategy,
          ...(sharedArr.length ? { shared_entry_ids: sharedArr } : {}),
          virtual_punch_in_detail: false,
          ...(p.existingVideoId
            ? { existing_video_id: p.existingVideoId, existing_video_title: p.existingVideoTitle }
            : {}),
          ...(note ? { note } : {}),
        });
      }

      if (strictUniquePerScript && readyCount < targetCount) {
        for (let i = readyCount; i < targetCount; i++) {
          const cand = combinedVoCandidates[i];
          const vo = cand.vo;
          const voDur = Math.max(3, Number(vo.durasi || 15));
          const targetDur = Number((voDur * rasio).toFixed(1));
          needFootageTotal += 1;
          needDurTotal += targetDur;
          sisaKurang.push({
            vo,
            alasan: "Butuh 1 file video unik berbeda lagi (1 skrip = 1 video berbeda)",
            kurang_detail: 0,
            kurang_demo: 0,
            kurang_footage: 1,
            kurang_durasi_detik: targetDur,
          });
        }
      }

      finalizeSliceMetadata(siapDibuat);
    }
  }

  const dualSourcesEval = [...demoPoolAll, ...detailPoolAll].map((e) => ({
    id: e.id,
    nama: e.filename,
    role: e.bucket,
    usable: isEntryUsable(e),
    sharpness: (e as any).sharpness_score ?? null,
    blackRatio: (e as any).black_ratio ?? null,
    freezeRatio: (e as any).freeze_ratio ?? null,
  }));
  const hasPendingPairingTarget = targetCount > 0;
  const dualRequiredCheck =
    hasPendingPairingTarget && footageMode === "multi_demo_detail" && hybridPool.length === 0;
  const dualSlotsEval = siapDibuat.flatMap((item, idx) => [
    ...item.demo.map((d) => ({
      indeks: idx * 2,
      video_id: d.id,
      kategori_media: "demo",
      variasi_ulang: null,
      durasi: Number(d.durasi || 4),
    })),
    ...item.detail.map((d) => ({
      indeks: idx * 2 + 1,
      video_id: d.id,
      kategori_media: "detail",
      variasi_ulang: null,
      durasi: Number(d.durasi || 4),
    })),
  ]);
  const dualEval = evaluateDualFootageRequirements({
    dualFootageRequired: dualRequiredCheck,
    sources: dualSourcesEval,
    slots: dualSlotsEval,
  });

  const recommendedActions: PreflightGateInfo["recommended_actions"] = [];
  if (dualRequiredCheck && demoPoolAll.length === 0) recommendedActions.push("upload_demo");
  if (dualRequiredCheck && detailPoolAll.length === 0) recommendedActions.push("upload_detail");
  if (
    dualRequiredCheck &&
    ((demoPoolAll.length > 0 && demoPool.length === 0) ||
      (detailPoolAll.length > 0 && detailPool.length === 0))
  ) {
    recommendedActions.push("replace_blurry_clips");
  }
  if (dualRequiredCheck && (!dualEval.valid || sisaKurang.some((s) => s.kurang_detail > 0 || s.kurang_demo > 0))) {
    recommendedActions.push("switch_single_per_video");
  }

  const quotaBlockingReasons: string[] = [];
  if (targetCount > 0 && strictUniquePerScript && !allowPreflightOverride) {
    if (footageMode === "single_per_video") {
      if (totalFootageAvail < targetCount) {
        const missingSingle = targetCount - totalFootageAvail;
        quotaBlockingReasons.push(
          `Mode 1 Klip/Video butuh minimal ${targetCount} footage untuk ${targetCount} skrip (baru tersedia ${totalFootageAvail}, kurang ${missingSingle} footage).`
        );
        recommendedActions.push("upload_footage");
      }
    } else if (dualRequiredCheck) {
      if (demoPool.length < targetCount) {
        const missingDemo = targetCount - demoPool.length;
        quotaBlockingReasons.push(
          `Kurang ${missingDemo} Klip Demo untuk ${targetCount} skrip (tersedia ${demoPool.length}/${targetCount}).`
        );
        recommendedActions.push("upload_demo");
      }
      if (detailPool.length < targetCount) {
        const missingDetail = targetCount - detailPool.length;
        quotaBlockingReasons.push(
          `Kurang ${missingDetail} Klip Detail untuk ${targetCount} skrip (tersedia ${detailPool.length}/${targetCount}).`
        );
        recommendedActions.push("upload_detail");
      }
    } else if (totalFootageAvail < targetCount) {
      const missingAny = targetCount - totalFootageAvail;
      quotaBlockingReasons.push(
        `Dibutuhkan minimal ${targetCount} footage untuk ${targetCount} skrip (baru tersedia ${totalFootageAvail}, kurang ${missingAny} footage).`
      );
      recommendedActions.push("upload_footage");
    }
  }

  const gateBlocked =
    quotaBlockingReasons.length > 0 ||
    (dualRequiredCheck &&
      !allowPreflightOverride &&
      (demoPool.length === 0 || detailPool.length === 0));
  const combinedBlockingIssues = gateBlocked
    ? Array.from(new Set([...quotaBlockingReasons, ...dualEval.blocking_reasons]))
    : [];
  const preflightGate: PreflightGateInfo = {
    status: gateBlocked
      ? "blocked"
      : !dualEval.valid || sisaKurang.length > 0 || dualEval.warnings.length > 0
        ? "warning"
        : "ready",
    can_proceed: !gateBlocked && siapDibuat.length > 0,
    blocking_issues: combinedBlockingIssues,
    warnings: dualEval.warnings,
    recommended_actions: Array.from(new Set(recommendedActions)),
  };

  return {
    footage_mode: footageMode,
    siap_dibuat: siapDibuat,
    sisa_vo_kurang: sisaKurang,
    ringkasan: {
      vo_tersedia: combinedVoCandidates.length,
      footage_tersedia: totalFootageAvail,
      akan_dibuat: siapDibuat.length,
      vo_menunggu_bahan: sisaKurang.length,
      required_scripts: targetCount,
      butuh_detail_tambahan: needDetailTotal,
      butuh_demo_tambahan: needDemoTotal,
      butuh_footage_tambahan: needFootageTotal,
      butuh_durasi_tambahan: Number(needDurTotal.toFixed(1)),
      detail_tersedia: detailPool.length,
      demo_tersedia: demoPool.length,
      umum_tersedia: pureUmumPool.length,
      hybrid_tersedia: hybridPool.length,
      unique_videos_available: totalFootageAvail,
      shared_reuse_count: siapDibuat.filter((it) => (it.shared_entry_ids?.length || 0) > 0).length,
      virtual_punch_in_count: 0,
    },
    dual_footage_warnings: dualEval.warnings,
    dual_footage_valid: dualEval.valid,
    preflight_gate: preflightGate,
  };
}

function resolveDisplayTitleForVoEntry(
  cDir: string,
  voEntry: LedgerEntry,
  orderHint: number
): string {
  const voDir = path.join(cDir, "_bank_bahan", "vo");
  const voStem = path.basename(voEntry.filename, path.extname(voEntry.filename));
  const bpCandidates = [
    voEntry.blueprint_file ? path.join(voDir, path.basename(voEntry.blueprint_file)) : null,
    path.join(voDir, `${voStem}.blueprint.json`),
  ].filter((p): p is string => Boolean(p));

  for (const bpPath of bpCandidates) {
    if (!fs.existsSync(bpPath)) continue;
    try {
      const bp = JSON.parse(fs.readFileSync(bpPath, "utf8")) as GagaswaraScriptBlueprint;
      if (bp?.script_title) {
        return formatConsistentScriptTitle({
          order: bp.script_order && bp.script_order > 0 ? bp.script_order : orderHint,
          rawTitle: bp.script_title,
        });
      }
    } catch {
      // fallback to VO filename
    }
  }

  return formatConsistentScriptTitle({
    order: orderHint,
    rawTitle: voEntry.filename,
  });
}

function attachFootageToExistingVideoUnit(
  params: {
    campaignId: string;
    videoId: string;
    detailEntryIds?: string[];
    demoEntryIds?: string[];
    umumEntryIds?: string[];
    sharedEntryIds?: string[];
    footage_mode?: FootageMode;
    pairing_strategy?: VideoUnitMeta["pairing_strategy"];
    segment_slice_index?: number;
    segment_slice_total?: number;
    virtual_punch_in_detail?: boolean;
  },
  wsRoot?: string | null,
  outputDir?: string | null
): VideoUnitSummary {
  const { campaignId, videoId } = params;
  const campCfg = loadCampaignConfig(campaignId, wsRoot);
  const ledger = loadLedger(campaignId, wsRoot);
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  if (!fs.existsSync(vDir)) throw new Error(`Video '${videoId}' tidak ditemukan.`);
  const meta = loadVideoMeta(vDir);

  const sharedSet = new Set(params.sharedEntryIds || []);
  const requestedIds = [
    ...(params.detailEntryIds || []),
    ...(params.demoEntryIds || []),
    ...(params.umumEntryIds || []),
  ];
  const uniqueRequested = [...new Set(requestedIds)];
  const entriesToOwn: LedgerEntry[] = [];
  const entriesToShare: Array<{ entry: LedgerEntry; srcPath: string }> = [];

  for (const id of uniqueRequested) {
    const entry = ledger.entries.find((e) => e.id === id);
    if (!entry) throw new Error(`Aset '${id}' tidak ditemukan di Project.`);
    const isShared = sharedSet.has(id) && entry.bucket !== "vo";
    if (isShared) {
      if (entry.status !== "available" && entry.status !== "reserved") {
        throw new Error(
          `Aset berbagi '${entry.filename}' sudah tidak dapat dipakai (status: ${entry.status}).`
        );
      }
      const srcPath = resolveSharedEntrySourcePath(cDir, entry);
      if (!srcPath) {
        throw new Error(`Berkas fisik '${entry.filename}' tidak ditemukan untuk dipakai bersama.`);
      }
      entriesToShare.push({ entry, srcPath });
    } else {
      if (entry.status !== "available") {
        throw new Error(
          `Aset '${entry.filename}' sudah tidak tersedia (status: ${entry.status}).`
        );
      }
      const srcPath = path.join(cDir, "_bank_bahan", entry.bucket, entry.filename);
      if (!fs.existsSync(srcPath)) {
        throw new Error(`Berkas fisik '${entry.filename}' hilang dari _bank_bahan/${entry.bucket}.`);
      }
      entriesToOwn.push(entry);
    }
  }

  const tsNow = nowIso();
  for (const entry of entriesToOwn) {
    const src = path.join(cDir, "_bank_bahan", entry.bucket, entry.filename);
    const dest = uniqueDestPath(vDir, entry.filename);
    moveFileSafely(src, dest.path);
    entry.filename = dest.filename;
    entry.status = "reserved";
    entry.assigned_video_id = videoId;
    entry.reserved_at = tsNow;

    if (entry.bucket === "detail") meta.detail_files.push(dest.filename);
    else if (entry.bucket === "demo") meta.demo_files.push(dest.filename);
    else if (entry.bucket === "umum") meta.umum_files.push(dest.filename);
  }

  const resolvedSharedIds: string[] = Array.isArray(meta.shared_entry_ids)
    ? [...meta.shared_entry_ids]
    : [];
  for (const { entry, srcPath } of entriesToShare) {
    const dest = uniqueDestPath(vDir, entry.filename);
    copyOrHardlinkSafely(srcPath, dest.path);
    if (!resolvedSharedIds.includes(entry.id)) resolvedSharedIds.push(entry.id);
    if (entry.bucket === "detail") meta.detail_files.push(dest.filename);
    else if (entry.bucket === "demo") meta.demo_files.push(dest.filename);
    else if (entry.bucket === "umum") meta.umum_files.push(dest.filename);
  }

  if (params.footage_mode) meta.footage_mode = params.footage_mode;
  if (params.pairing_strategy) meta.pairing_strategy = params.pairing_strategy;
  if (params.segment_slice_index !== undefined) meta.segment_slice_index = params.segment_slice_index;
  if (params.segment_slice_total !== undefined) meta.segment_slice_total = params.segment_slice_total;
  if (resolvedSharedIds.length) meta.shared_entry_ids = resolvedSharedIds;
  if (params.virtual_punch_in_detail !== undefined) {
    meta.virtual_punch_in_detail = params.virtual_punch_in_detail;
  }
  meta.updated_at = tsNow;

  saveLedger(ledger, wsRoot);
  saveVideoMeta(vDir, meta);
  writeVideoProyekJson(vDir, campCfg, meta);
  return summarizeVideoUnit(campaignId, videoId, ledger, wsRoot, outputDir);
}

export function autoPairVideos(
  params: {
    campaignId: string;
    minDetail?: number;
    minDemo?: number;
    rasioDurasiMin?: number;
    wajibDetailDanDemo?: boolean;
    maksVideo?: number | null;
    footageMode?: FootageMode;
    allowPreflightOverride?: boolean;
  },
  wsRoot?: string | null,
  outputDir?: string | null
): { created: VideoUnitSummary[]; preview: AutoPairPreview } {
  const preview = previewAutoPair(params, wsRoot);
  if (
    !params.allowPreflightOverride &&
    preview.preflight_gate?.status === "blocked" &&
    preview.ringkasan.vo_tersedia > 0
  ) {
    throw new Error(
      preview.preflight_gate.blocking_issues[0] ||
        "Mode 2 kategori footage wajib memiliki minimal 1 klip Demo dan 1 klip Detail yang layak pakai."
    );
  }
  const cDir = campaignDir(params.campaignId, wsRoot);
  const existingCount = listCampaignVideos(params.campaignId, wsRoot, outputDir).length;
  const created: VideoUnitSummary[] = [];
  let newCreateOffset = 0;
  for (let idx = 0; idx < preview.siap_dibuat.length; idx++) {
    const item = preview.siap_dibuat[idx];
    if (item.existing_video_id) {
      const updated = attachFootageToExistingVideoUnit(
        {
          campaignId: params.campaignId,
          videoId: item.existing_video_id,
          detailEntryIds: item.detail.map((d) => d.id),
          demoEntryIds: item.demo.map((d) => d.id),
          umumEntryIds: item.umum.map((u) => u.id),
          sharedEntryIds: item.shared_entry_ids,
          footage_mode: item.mode_used || preview.footage_mode,
          pairing_strategy: item.pairing_strategy,
          segment_slice_index: item.segment_slice_index,
          segment_slice_total: item.segment_slice_total,
          virtual_punch_in_detail: item.virtual_punch_in_detail,
        },
        wsRoot,
        outputDir
      );
      created.push(updated);
      continue;
    }

    const resolvedTitle = resolveDisplayTitleForVoEntry(
      cDir,
      item.vo,
      existingCount + newCreateOffset + 1
    );
    newCreateOffset++;
    const v = createVideoUnitFromEntries(
      {
        campaignId: params.campaignId,
        title: resolvedTitle,
        voEntryId: item.vo.id,
        detailEntryIds: item.detail.map((d) => d.id),
        demoEntryIds: item.demo.map((d) => d.id),
        umumEntryIds: item.umum.map((u) => u.id),
        sharedEntryIds: item.shared_entry_ids,
        footage_mode: item.mode_used || preview.footage_mode,
        pairing_strategy: item.pairing_strategy,
        segment_slice_index: item.segment_slice_index,
        segment_slice_total: item.segment_slice_total,
        virtual_punch_in_detail: item.virtual_punch_in_detail,
      },
      wsRoot,
      outputDir
    );
    created.push(v);
  }
  return { created, preview };
}

export function addAvailableAssetsToVideo(
  params: {
    campaignId: string;
    videoId: string;
    entryIds: string[];
  },
  wsRoot?: string | null,
  outputDir?: string | null
): VideoUnitSummary {
  const { campaignId, videoId, entryIds } = params;
  const campCfg = loadCampaignConfig(campaignId, wsRoot);
  const ledger = loadLedger(campaignId, wsRoot);
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  if (!fs.existsSync(vDir)) throw new Error(`Video '${videoId}' tidak ditemukan.`);
  const meta = loadVideoMeta(vDir);

  for (const id of entryIds) {
    const entry = ledger.entries.find((e) => e.id === id);
    if (!entry) throw new Error(`Aset '${id}' tidak ditemukan.`);
    if (entry.status !== "available") {
      throw new Error(`Aset '${entry.filename}' sudah tidak tersedia (${entry.status}).`);
    }
    const src = path.join(cDir, "_bank_bahan", entry.bucket, entry.filename);
    if (!fs.existsSync(src)) throw new Error(`Berkas fisik '${entry.filename}' tidak ditemukan.`);
    const dest = uniqueDestPath(vDir, entry.filename);
    moveFileSafely(src, dest.path);
    entry.filename = dest.filename;
    entry.status = "reserved";
    entry.assigned_video_id = videoId;
    entry.reserved_at = nowIso();

    if (entry.bucket === "vo") {
      meta.vo_file = dest.filename;
    } else if (entry.bucket === "detail") {
      meta.detail_files.push(dest.filename);
    } else if (entry.bucket === "demo") {
      meta.demo_files.push(dest.filename);
    } else if (entry.bucket === "umum") {
      meta.umum_files.push(dest.filename);
    }
  }

  saveLedger(ledger, wsRoot);
  saveVideoMeta(vDir, meta);
  writeVideoProyekJson(vDir, campCfg, meta);
  return summarizeVideoUnit(campaignId, videoId, ledger, wsRoot, outputDir);
}

export function updateVideoUnitMeta(
  campaignId: string,
  videoId: string,
  patch: {
    title?: string;
    order?: number;
    marked_ready?: boolean;
    notes?: string;
    strategi_hook?: StrategiHook;
    strategi_cta?: StrategiCta;
    gaya_edit?: EditStylePreset;
    hook_text_override?: string | null;
  },
  wsRoot?: string | null,
  outputDir?: string | null
): VideoUnitSummary {
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  if (!fs.existsSync(vDir)) throw new Error(`Video '${videoId}' tidak ditemukan.`);
  const meta = loadVideoMeta(vDir);
  if (patch.title !== undefined) meta.title = String(patch.title).trim() || meta.title;
  if (patch.order !== undefined && Number.isFinite(Number(patch.order))) {
    meta.order = Number(patch.order);
  }
  if (patch.marked_ready !== undefined) meta.marked_ready = Boolean(patch.marked_ready);
  if (patch.notes !== undefined) meta.notes = String(patch.notes);
  if (patch.strategi_hook !== undefined) {
    meta.strategi_hook = patch.strategi_hook;
  }
  if (patch.strategi_cta !== undefined) {
    meta.strategi_cta = patch.strategi_cta;
  }
  if (patch.gaya_edit !== undefined) {
    meta.gaya_edit = patch.gaya_edit;
  }
  if (patch.hook_text_override !== undefined) {
    const cleanH = patch.hook_text_override === null ? null : String(patch.hook_text_override).trim() || null;
    meta.hook_text_override = cleanH;
  }
  saveVideoMeta(vDir, meta);

  const shouldSyncConfig =
    patch.strategi_hook !== undefined ||
    patch.strategi_cta !== undefined ||
    patch.gaya_edit !== undefined ||
    patch.hook_text_override !== undefined;
  if (shouldSyncConfig) {
    const campCfg = loadCampaignConfig(campaignId, wsRoot);
    writeVideoProyekJson(vDir, campCfg, meta);
    const rencanaPath = path.join(vDir, "rencana.json");
    if (fs.existsSync(rencanaPath)) {
      try {
        const rencana = muatRencana(rencanaPath);
        perbaruiOverlayRencana(rencana, {
          ...(patch.strategi_hook ? { strategiHook: patch.strategi_hook } : {}),
          ...(patch.strategi_cta ? { strategiCta: patch.strategi_cta } : {}),
          ...(patch.gaya_edit ? { gayaEdit: patch.gaya_edit } : {}),
          ...(patch.hook_text_override !== undefined
            ? { hookText: patch.hook_text_override || campCfg.hook_text_default || "" }
            : {}),
        });
        simpanRencana(rencana, rencanaPath);
      } catch {
        // ignore invalid existing rencana
      }
    }
  }
  const ledger = loadLedger(campaignId, wsRoot);
  return summarizeVideoUnit(campaignId, videoId, ledger, wsRoot, outputDir);
}

export function createHookVariants(
  params: {
    campaignId: string;
    sourceVideoId: string;
    count?: number;
    variants?: Array<{
      title?: string;
      hook_text_override?: string | null;
      strategi_hook?: StrategiHook;
      gaya_edit?: EditStylePreset;
    }>;
  },
  wsRoot?: string | null,
  outputDir?: string | null
): VideoUnitSummary[] {
  const { campaignId, sourceVideoId } = params;
  const campCfg = loadCampaignConfig(campaignId, wsRoot);
  const cDir = campaignDir(campaignId, wsRoot);
  const srcDir = path.join(cDir, "videos", sourceVideoId);
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Video sumber '${sourceVideoId}' tidak ditemukan.`);
  }
  const srcMeta = loadVideoMeta(srcDir);
  if (!srcMeta.vo_file || !fs.existsSync(path.join(srcDir, srcMeta.vo_file))) {
    throw new Error("Video sumber harus memiliki Suara Narasi (VO) terlebih dahulu.");
  }
  const hasFootage =
    srcMeta.detail_files.length + srcMeta.demo_files.length + srcMeta.umum_files.length > 0;
  if (!hasFootage) {
    throw new Error("Video sumber harus memiliki minimal 1 video bahan.");
  }

  const desiredCount = params.variants?.length
    ? Math.max(1, Math.min(3, params.variants.length))
    : Math.max(1, Math.min(3, Math.round(Number(params.count || 2))));

  const srcStrategy = srcMeta.strategi_hook || "auto";
  const candidateStrategies = STRATEGI_HOOK_ROTASI.filter((s) => s !== srcStrategy);
  const labels = ["B", "C", "D"];

  const existingVideos = listCampaignVideos(campaignId, wsRoot, outputDir);
  let nextOrder = existingVideos.reduce((m, x) => Math.max(m, x.order || 0), 0) + 1;
  const created: VideoUnitSummary[] = [];
  const ledger = loadLedger(campaignId, wsRoot);

  for (let idx = 0; idx < desiredCount; idx++) {
    const spec = params.variants?.[idx] || {};
    const strat =
      spec.strategi_hook ||
      candidateStrategies[idx % candidateStrategies.length] ||
      STRATEGI_HOOK_ROTASI[idx % STRATEGI_HOOK_ROTASI.length];
    const tag = labels[idx] || String(idx + 2);
    const parsedSrcCode = extractScriptCodeInfo(srcMeta.title, srcMeta.order);
    const title = spec.title?.trim()
      ? formatConsistentScriptTitle({
          order: parsedSrcCode.order,
          rawTitle: spec.title,
          variantTag: tag,
        })
      : formatConsistentScriptTitle({
          order: parsedSrcCode.order,
          rawTitle: srcMeta.title,
          variantTag: tag,
        });
    const newId = nextVideoId(campaignId, `${sourceVideoId}_hook_${tag}`, wsRoot);
    const vDir = path.join(cDir, "videos", newId);
    fs.mkdirSync(vDir, { recursive: true });

    // Share physical VO, script, blueprint, and footage safely via hardlink/copy without touching source ledger ownership
    copyOrHardlinkSafely(path.join(srcDir, srcMeta.vo_file), path.join(vDir, srcMeta.vo_file));
    if (srcMeta.skrip_file && fs.existsSync(path.join(srcDir, srcMeta.skrip_file))) {
      copyOrHardlinkSafely(path.join(srcDir, srcMeta.skrip_file), path.join(vDir, srcMeta.skrip_file));
    }
    const srcBp = path.join(srcDir, "gagaswara_blueprint.json");
    if (fs.existsSync(srcBp)) {
      copyOrHardlinkSafely(srcBp, path.join(vDir, "gagaswara_blueprint.json"));
    }
    for (const f of [...srcMeta.detail_files, ...srcMeta.demo_files, ...srcMeta.umum_files]) {
      const fp = path.join(srcDir, f);
      if (fs.existsSync(fp)) {
        copyOrHardlinkSafely(fp, path.join(vDir, f));
      }
    }

    const tsNow = nowIso();
    const newMeta: VideoUnitMeta = {
      id: newId,
      title,
      order: nextOrder++,
      vo_file: srcMeta.vo_file,
      skrip_file: srcMeta.skrip_file,
      detail_files: [...srcMeta.detail_files],
      demo_files: [...srcMeta.demo_files],
      umum_files: [...srcMeta.umum_files],
      marked_ready: false,
      created_at: tsNow,
      updated_at: tsNow,
      rendered_at: null,
      output_file: null,
      notes: srcMeta.notes || "",
      strategi_hook: strat,
      ...(srcMeta.strategi_cta ? { strategi_cta: srcMeta.strategi_cta } : {}),
      ...(spec.gaya_edit
        ? { gaya_edit: spec.gaya_edit }
        : srcMeta.gaya_edit
          ? { gaya_edit: srcMeta.gaya_edit }
          : {}),
      is_variant: true,
      variant_of: sourceVideoId,
      ...(spec.hook_text_override !== undefined
        ? { hook_text_override: spec.hook_text_override ? String(spec.hook_text_override).trim() : null }
        : {}),
      anti_duplikat_seed: `${newId}_${strat}_${idx + 1}`,
    };

    saveVideoMeta(vDir, newMeta);
    writeVideoProyekJson(vDir, campCfg, newMeta);
    created.push(summarizeVideoUnit(campaignId, newId, ledger, wsRoot, outputDir));
  }

  return created;
}

export function reorderCampaignVideos(
  campaignId: string,
  orderedVideoIds: string[],
  wsRoot?: string | null,
  outputDir?: string | null
): VideoUnitSummary[] {
  const cDir = campaignDir(campaignId, wsRoot);
  orderedVideoIds.forEach((vid, idx) => {
    const vDir = path.join(cDir, "videos", vid);
    if (!fs.existsSync(vDir)) return;
    const meta = loadVideoMeta(vDir);
    meta.order = idx + 1;
    saveVideoMeta(vDir, meta);
  });
  return listCampaignVideos(campaignId, wsRoot, outputDir);
}

/**
 * Release an unconsumed video back to _bank_bahan/, OR delete video only if allowed.
 * Consumed assets are NEVER returned to _bank_bahan/ so zero-reuse holds strictly.
 */
export function releaseOrDeleteVideoUnit(
  campaignId: string,
  videoId: string,
  wsRoot?: string | null
): { released_to_bank: number; permanently_consumed: boolean } {
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  if (!fs.existsSync(vDir)) throw new Error(`Video '${videoId}' tidak ditemukan.`);
  const meta = loadVideoMeta(vDir);

  if (meta.is_variant || meta.variant_of) {
    fs.rmSync(vDir, { recursive: true, force: true });
    return { released_to_bank: 0, permanently_consumed: false };
  }

  const ledger = loadLedger(campaignId, wsRoot);
  const assigned = ledger.entries.filter((e) => e.assigned_video_id === videoId);
  const hasConsumed = assigned.some((e) => e.status === "consumed");

  if (hasConsumed) {
    // Archive consumed files in _terpakai/<videoId>/ and keep ledger entries permanently consumed
    const terpakaiDir = path.join(cDir, "_terpakai", videoId);
    fs.mkdirSync(terpakaiDir, { recursive: true });
    for (const e of assigned) {
      const src = path.join(vDir, e.filename);
      if (fs.existsSync(src)) {
        copyOrHardlinkSafely(src, path.join(terpakaiDir, e.filename));
      }
      e.status = "consumed";
      e.consumed_at = e.consumed_at || nowIso();
    }
    saveLedger(ledger, wsRoot);
    fs.rmSync(vDir, { recursive: true, force: true });
    return { released_to_bank: 0, permanently_consumed: true };
  }

  // Unconsumed (reserved only): return physical files safely back to _bank_bahan/<bucket>/
  let released = 0;
  for (const e of assigned) {
    const src = path.join(vDir, e.filename);
    const bankDir = path.join(cDir, "_bank_bahan", e.bucket);
    if (fs.existsSync(src)) {
      const dest = uniqueDestPath(bankDir, e.filename);
      moveFileSafely(src, dest.path);
      e.filename = dest.filename;
    }
    e.status = "available";
    e.assigned_video_id = null;
    e.reserved_at = null;
    released++;
  }
  saveLedger(ledger, wsRoot);
  fs.rmSync(vDir, { recursive: true, force: true });
  return { released_to_bank: released, permanently_consumed: false };
}

/**
 * Permanently burn/consume all VO & footage assets used by a Video after final .mp4 export.
 */
export function markProyekKeyConsumed(
  proyekKey: string,
  outputPath?: string | null,
  wsRoot?: string | null
): { consumed_count: number } {
  const parsed = parseProyekKey(proyekKey);
  if (!parsed.isCampaign) return { consumed_count: 0 };

  const { campaignId, videoId } = parsed;
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  if (!fs.existsSync(vDir)) return { consumed_count: 0 };

  const ledger = loadLedger(campaignId, wsRoot);
  const terpakaiDir = path.join(cDir, "_terpakai", videoId);
  fs.mkdirSync(terpakaiDir, { recursive: true });

  const tsNow = nowIso();
  let consumedCount = 0;
  for (const e of ledger.entries) {
    if (e.assigned_video_id === videoId) {
      e.status = "consumed";
      e.consumed_at = e.consumed_at || tsNow;
      e.usage_render_count = Number(e.usage_render_count || 0) + 1;
      e.last_rendered_video_id = videoId;
      const src = path.join(vDir, e.filename);
      if (fs.existsSync(src)) {
        copyOrHardlinkSafely(src, path.join(terpakaiDir, e.filename));
      }
      consumedCount++;
    }
  }

  // Also ensure any manually uploaded files inside vDir are hashed & locked in ledger
  const meta = loadVideoMeta(vDir);
  const allManualCandidates: Array<{ file: string; bucket: AssetBucket }> = [
    ...(meta.vo_file ? [{ file: meta.vo_file, bucket: "vo" as AssetBucket }] : []),
    ...meta.detail_files.map((file) => ({ file, bucket: "detail" as AssetBucket })),
    ...meta.demo_files.map((file) => ({ file, bucket: "demo" as AssetBucket })),
    ...meta.umum_files.map((file) => ({ file, bucket: "umum" as AssetBucket })),
  ];
  for (const cand of allManualCandidates) {
    const fp = path.join(vDir, cand.file);
    if (!fs.existsSync(fp)) continue;
    const h = sha256File(fp);
    const existing = ledger.entries.find((e) => e.sha256 === h || e.sha256_raw === h);
    if (!existing) {
      ledger.entries.push({
        id: `${cand.bucket}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sha256: h,
        sha256_raw: h,
        filename: cand.file,
        bucket: cand.bucket,
        status: "consumed",
        durasi: null,
        size_bytes: fs.statSync(fp).size,
        assigned_video_id: videoId,
        added_at: tsNow,
        reserved_at: tsNow,
        consumed_at: tsNow,
        usage_render_count: 1,
        last_rendered_video_id: videoId,
      });
      copyOrHardlinkSafely(fp, path.join(terpakaiDir, cand.file));
      consumedCount++;
    }
  }

  saveLedger(ledger, wsRoot);

  meta.rendered_at = tsNow;
  meta.marked_ready = true;
  if (outputPath) {
    meta.output_file = path.basename(outputPath);
    meta.output_path = path.resolve(outputPath);
  }
  saveVideoMeta(vDir, meta);

  return { consumed_count: consumedCount };
}

function resolveExistingVideoOutputFileForDir(
  campaignId: string,
  videoId: string,
  vDir: string,
  meta: VideoUnitMeta,
  wsRoot?: string | null,
  outputDir?: string | null
): string | null {
  const candidates: string[] = [];
  try {
    candidates.push(resolveVideoOutputPath(makeProyekKey(campaignId, videoId), wsRoot, outputDir));
  } catch {
    // ignore
  }
  candidates.push(
    pathOutputProyek(
      videoId,
      vDir,
      outputDir !== undefined ? outputDir : resolusiOutputDefault(),
      null,
      campaignId
    )
  );
  if (meta.output_path) candidates.push(meta.output_path);
  for (const c of candidates) {
    if (c && fs.existsSync(c) && fs.statSync(c).isFile()) {
      return path.resolve(c);
    }
  }
  return null;
}

export function ensureInitialVersionArchived(
  proyekKey: string,
  wsRoot?: string | null,
  outputDir?: string | null
): void {
  const parsed = parseProyekKey(proyekKey);
  if (!parsed.isCampaign) return;
  const { campaignId, videoId } = parsed;
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  if (!fs.existsSync(vDir)) return;

  const meta = loadVideoMeta(vDir);
  if (Array.isArray(meta.output_versions) && meta.output_versions.length > 0) return;

  const existingOut = resolveExistingVideoOutputFileForDir(
    campaignId,
    videoId,
    vDir,
    meta,
    wsRoot,
    outputDir
  );
  if (!existingOut) return;

  const versionsDir = path.join(vDir, "_versions");
  fs.mkdirSync(versionsDir, { recursive: true });
  const v1Mp4 = path.join(versionsDir, "v1.mp4");
  const v1Tmp = `${v1Mp4}.tmp.${process.pid}`;
  fs.copyFileSync(existingOut, v1Tmp);
  fs.renameSync(v1Tmp, v1Mp4);

  const rencanaPath = path.join(vDir, "rencana.json");
  let v1RencanaRel: string | null = null;
  let slotCount = 0;
  let summary = "Versi awal";
  if (fs.existsSync(rencanaPath)) {
    try {
      const rObj = JSON.parse(fs.readFileSync(rencanaPath, "utf8")) as Rencana;
      slotCount = Array.isArray(rObj.slot) ? rObj.slot.length : 0;
      const hookFile = rObj.slot?.[0]?.video_file;
      if (hookFile) summary = `Opening: ${hookFile}`;
    } catch {
      // ignore
    }
    const v1Json = path.join(versionsDir, "rencana_v1.json");
    fs.copyFileSync(rencanaPath, v1Json);
    v1RencanaRel = "_versions/rencana_v1.json";
  }

  meta.output_versions = [
    {
      version: 1,
      output_file: path.basename(existingOut),
      output_path: v1Mp4,
      rencana_snapshot_file: v1RencanaRel,
      created_at: meta.rendered_at || meta.updated_at || nowIso(),
      reroll_seed: meta.anti_duplikat_seed || null,
      summary,
      slot_count: slotCount,
    },
  ];
  meta.active_version = 1;
  saveVideoMeta(vDir, meta);
}

export function registerVideoOutputVersion(
  proyekKey: string,
  outputPath: string | null | undefined,
  opts?: {
    seed?: string | null;
    summary?: string | null;
    wsRoot?: string | null;
    outputDir?: string | null;
  }
): VideoOutputVersion | null {
  if (!outputPath || !fs.existsSync(outputPath)) return null;
  const parsed = parseProyekKey(proyekKey);
  if (!parsed.isCampaign) return null;
  const { campaignId, videoId } = parsed;
  const cDir = campaignDir(campaignId, opts?.wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  if (!fs.existsSync(vDir)) return null;

  const meta = loadVideoMeta(vDir);
  const versions: VideoOutputVersion[] = Array.isArray(meta.output_versions)
    ? [...meta.output_versions]
    : [];
  const nextVer = versions.reduce((m, item) => Math.max(m, Number(item.version || 0)), 0) + 1;

  const versionsDir = path.join(vDir, "_versions");
  fs.mkdirSync(versionsDir, { recursive: true });
  const verMp4 = path.join(versionsDir, `v${nextVer}.mp4`);
  const verTmp = `${verMp4}.tmp.${process.pid}`;
  fs.copyFileSync(outputPath, verTmp);
  fs.renameSync(verTmp, verMp4);

  const rencanaPath = path.join(vDir, "rencana.json");
  let verRencanaRel: string | null = null;
  let slotCount = 0;
  let hookSummary = opts?.summary || "";
  if (fs.existsSync(rencanaPath)) {
    try {
      const rObj = JSON.parse(fs.readFileSync(rencanaPath, "utf8")) as Rencana;
      slotCount = Array.isArray(rObj.slot) ? rObj.slot.length : 0;
      if (!hookSummary && rObj.slot?.[0]?.video_file) {
        hookSummary = `Opening: ${rObj.slot[0].video_file}`;
      }
    } catch {
      // ignore
    }
    const verJson = path.join(versionsDir, `rencana_v${nextVer}.json`);
    fs.copyFileSync(rencanaPath, verJson);
    verRencanaRel = `_versions/rencana_v${nextVer}.json`;
  }

  const newEntry: VideoOutputVersion = {
    version: nextVer,
    output_file: path.basename(outputPath),
    output_path: verMp4,
    rencana_snapshot_file: verRencanaRel,
    created_at: nowIso(),
    reroll_seed: opts?.seed || null,
    summary: hookSummary || `Render v${nextVer}`,
    slot_count: slotCount,
  };
  versions.push(newEntry);

  const MAX_VERSIONS = 5;
  while (versions.length > MAX_VERSIONS) {
    const evicted = versions.shift();
    if (evicted) {
      if (evicted.output_path && fs.existsSync(evicted.output_path)) {
        try {
          fs.unlinkSync(evicted.output_path);
        } catch {
          // ignore
        }
      }
      if (evicted.rencana_snapshot_file) {
        const snapPath = path.join(vDir, evicted.rencana_snapshot_file);
        if (fs.existsSync(snapPath)) {
          try {
            fs.unlinkSync(snapPath);
          } catch {
            // ignore
          }
        }
      }
    }
  }

  meta.output_versions = versions;
  meta.active_version = nextVer;
  meta.output_file = path.basename(outputPath);
  meta.output_path = path.resolve(outputPath);
  meta.rendered_at = nowIso();
  saveVideoMeta(vDir, meta);
  return newEntry;
}

export function switchVideoOutputVersion(
  campaignId: string,
  videoId: string,
  version: number,
  wsRoot?: string | null,
  outputDir?: string | null
): VideoUnitSummary {
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  if (!fs.existsSync(vDir)) {
    throw new Error(`Video '${videoId}' tidak ditemukan.`);
  }
  const meta = loadVideoMeta(vDir);
  const versions = Array.isArray(meta.output_versions) ? meta.output_versions : [];
  const targetVer = versions.find((v) => Number(v.version) === Number(version));
  if (!targetVer) {
    throw new Error(`Versi v${version} tidak ditemukan untuk video ini.`);
  }
  const archiveMp4 =
    targetVer.output_path && fs.existsSync(targetVer.output_path)
      ? targetVer.output_path
      : path.join(vDir, "_versions", `v${version}.mp4`);
  if (!fs.existsSync(archiveMp4)) {
    throw new Error(`File video versi v${version} sudah tidak tersedia di disk.`);
  }

  const outTarget = resolveVideoOutputPath(makeProyekKey(campaignId, videoId), wsRoot, outputDir);
  fs.mkdirSync(path.dirname(outTarget), { recursive: true });
  const tmpOut = `${outTarget}.tmp.${process.pid}`;
  fs.copyFileSync(archiveMp4, tmpOut);
  fs.renameSync(tmpOut, outTarget);

  if (targetVer.rencana_snapshot_file) {
    const snapPath = path.join(vDir, targetVer.rencana_snapshot_file);
    if (fs.existsSync(snapPath)) {
      const rencanaDest = path.join(vDir, "rencana.json");
      const tmpR = `${rencanaDest}.tmp.${process.pid}`;
      fs.copyFileSync(snapPath, tmpR);
      fs.renameSync(tmpR, rencanaDest);
    }
  }

  meta.active_version = Number(version);
  meta.output_file = path.basename(outTarget);
  meta.output_path = path.resolve(outTarget);
  saveVideoMeta(vDir, meta);

  const ledger = loadLedger(campaignId, wsRoot);
  return summarizeVideoUnit(campaignId, videoId, ledger, wsRoot, outputDir);
}

/**
 * Sync deletions or direct uploads performed inside Editor Studio when editing a Campaign Video.
 */
export async function syncEditorMediaToCampaignVideo(params: {
  proyekKey: string;
  action: "upload" | "delete";
  filename: string;
  bucketHint?: AssetBucket;
  buffer?: Buffer;
  hash?: string;
  sizeBytes?: number;
  wsRoot?: string | null;
}): Promise<string | void> {
  const parsed = parseProyekKey(params.proyekKey);
  if (!parsed.isCampaign) return;

  const { campaignId, videoId } = parsed;
  const campCfg = loadCampaignConfig(campaignId, params.wsRoot);
  const ledger = loadLedger(campaignId, params.wsRoot);
  const cDir = campaignDir(campaignId, params.wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  const meta = loadVideoMeta(vDir);

  if (params.action === "upload" && (params.buffer || params.hash)) {
    const ext = path.extname(params.filename.toLowerCase());
    if (EKSTENSI_SKRIP.has(ext)) {
      meta.skrip_file = ext === ".srt" ? "skrip.srt" : "skrip.txt";
      saveVideoMeta(vDir, meta);
      return;
    }
    const bucket: AssetBucket = EKSTENSI_AUDIO.has(ext)
      ? "vo"
      : params.bucketHint === "detail" || params.bucketHint === "demo"
        ? params.bucketHint
        : "umum";
    let filePath = path.join(vDir, params.filename);
    let finalFilename = params.filename;
    let hash =
      params.hash ||
      (params.buffer ? sha256Buffer(params.buffer) : await hashFileStream(filePath));
    const sizeBytes =
      params.sizeBytes ?? (params.buffer ? params.buffer.length : fs.statSync(filePath).size);
    const dup = ledger.entries.find(
      (e) => e.sha256 === hash && e.assigned_video_id !== videoId
    );
    if (dup) {
      throw new Error(
        `Duplikasi ditolak: '${params.filename}' identik dengan '${dup.filename}' (${dup.status} pada ${dup.assigned_video_id || dup.bucket}) di Project ini.`
      );
    }
    const alreadySelf = ledger.entries.find(
      (e) => e.sha256 === hash && e.assigned_video_id === videoId
    );
    let finalSizeBytes = sizeBytes;
    let dur: number | null = null;
    if (bucket === "detail" || bucket === "demo" || bucket === "umum") {
      const norm = await ensureRenderableVideoFile(filePath, {
        stripAudio: !alreadySelf && campCfg.bisukan_audio_footage !== false,
        fastUpload: true,
      });
      filePath = norm.finalPath;
      finalFilename = path.basename(filePath);
      finalSizeBytes = norm.sizeBytes;
      dur = norm.durasi;
      if (norm.normalized) {
        hash = await hashFileStream(filePath);
      }
    } else {
      try {
        dur = Number((await durasiFile(filePath)).toFixed(2));
      } catch {
        dur = null;
      }
    }
    if (!alreadySelf) {
      ledger.entries.push({
        id: `${bucket}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sha256: hash,
        filename: finalFilename,
        bucket,
        status: "reserved",
        durasi: dur,
        size_bytes: finalSizeBytes,
        assigned_video_id: videoId,
        added_at: nowIso(),
        reserved_at: nowIso(),
        consumed_at: null,
      });
    }
    if (bucket === "vo") meta.vo_file = finalFilename;
    else if (bucket === "detail" && !meta.detail_files.includes(finalFilename)) {
      meta.detail_files.push(finalFilename);
    } else if (bucket === "demo" && !meta.demo_files.includes(finalFilename)) {
      meta.demo_files.push(finalFilename);
    } else if (bucket === "umum" && !meta.umum_files.includes(finalFilename)) {
      meta.umum_files.push(finalFilename);
    }
    saveLedger(ledger, params.wsRoot);
    saveVideoMeta(vDir, meta);
    writeVideoProyekJson(vDir, campCfg, meta);
    return finalFilename;
  }

  if (params.action === "delete") {
    const idx = ledger.entries.findIndex(
      (e) => e.assigned_video_id === videoId && e.filename === params.filename
    );
    if (idx !== -1) {
      if (ledger.entries[idx].status === "consumed") {
        // Consumed stays recorded in ledger forever so it cannot be reused
      } else {
        ledger.entries.splice(idx, 1);
      }
      saveLedger(ledger, params.wsRoot);
    }
    if (meta.vo_file === params.filename) meta.vo_file = null;
    meta.detail_files = meta.detail_files.filter((f) => f !== params.filename);
    meta.demo_files = meta.demo_files.filter((f) => f !== params.filename);
    meta.umum_files = meta.umum_files.filter((f) => f !== params.filename);
    saveVideoMeta(vDir, meta);
    writeVideoProyekJson(vDir, campCfg, meta);
  }
}

export function getVideoNeighbors(
  campaignId: string,
  videoId: string,
  wsRoot?: string | null,
  outputDir?: string | null
): {
  current: VideoUnitSummary;
  prev: VideoUnitSummary | null;
  next: VideoUnitSummary | null;
  next_unready: VideoUnitSummary | null;
  index: number;
  total: number;
} {
  const list = listCampaignVideos(campaignId, wsRoot, outputDir);
  const idx = list.findIndex((v) => v.id === videoId);
  if (idx === -1) throw new Error(`Video '${videoId}' tidak ditemukan.`);
  const prev = idx > 0 ? list[idx - 1] : null;
  const next = idx < list.length - 1 ? list[idx + 1] : null;
  const after = list.slice(idx + 1).find((v) => v.status !== "selesai");
  const wrap = list.slice(0, idx).find((v) => v.status !== "selesai");
  return {
    current: list[idx],
    prev,
    next,
    next_unready: after || wrap || next || null,
    index: idx,
    total: list.length,
  };
}

export interface CampaignOutputFileItem {
  video_id: string;
  title: string;
  order: number;
  archive_name: string;
  file_path: string;
  size_bytes: number;
  mtime: Date;
}

export function resolveCampaignVideoOutputs(
  campaignId: string,
  wsRoot?: string | null,
  outputDir?: string | null
): CampaignOutputFileItem[] {
  const campCfg = loadCampaignConfig(campaignId, wsRoot);
  const videos = listCampaignVideos(campaignId, wsRoot, outputDir);
  const usedNames = new Set<string>();
  const items: CampaignOutputFileItem[] = [];

  for (const v of videos) {
    if (!v.has_output || !v.output_path) continue;
    if (!fs.existsSync(v.output_path)) continue;
    const st = fs.statSync(v.output_path);
    if (!st.isFile() || path.extname(v.output_path).toLowerCase() !== ".mp4") continue;

    const stem = buildDownloadVideoStem({
      projectName: campCfg.nama_produk || campCfg.title || campaignId,
      order: v.order || items.length + 1,
      rawTitle: v.title || v.id,
      fallbackId: v.id,
    });
    let candidate = `${stem}.mp4`;
    let n = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${stem}_${n}.mp4`;
      n++;
    }
    usedNames.add(candidate.toLowerCase());

    items.push({
      video_id: v.id,
      title: v.title || v.id,
      order: v.order,
      archive_name: candidate,
      file_path: v.output_path,
      size_bytes: st.size,
      mtime: st.mtime,
    });
  }

  return items;
}

export function resolveCampaignBackupZipEntries(
  campaignId: string,
  wsRoot?: string | null,
  outputDir?: string | null
): { entries: ZipEntryInput[]; filename: string } {
  const cfg = loadCampaignConfig(campaignId, wsRoot);
  const cDir = campaignDir(campaignId, wsRoot);
  const entries: ZipEntryInput[] = [];
  const usedNames = new Set<string>();

  const pushFile = (archiveName: string, filePath: string) => {
    const cleanArch = archiveName.replace(/^[\\/]+/, "").replace(/\\/g, "/");
    if (!cleanArch || usedNames.has(cleanArch.toLowerCase())) return;
    if (!fs.existsSync(filePath)) return;
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size <= 0) return;
    usedNames.add(cleanArch.toLowerCase());
    entries.push({
      archiveName: cleanArch,
      filePath,
      sizeBytes: st.size,
      mtime: st.mtime,
    });
  };

  pushFile("_project.json", path.join(cDir, "_project.json"));
  pushFile("_ledger.json", path.join(cDir, "_ledger.json"));

  const bankDir = path.join(cDir, "_bank_bahan");
  const bankBuckets = ["vo", "detail", "demo", "umum", "bgm"];
  for (const b of bankBuckets) {
    const bDir = path.join(bankDir, b);
    if (!fs.existsSync(bDir)) continue;
    for (const f of fs.readdirSync(bDir)) {
      if (f.startsWith(".") || f === "_tmp") continue;
      pushFile(`_bank_bahan/${b}/${f}`, path.join(bDir, f));
    }
  }

  const videosDir = path.join(cDir, "videos");
  if (fs.existsSync(videosDir)) {
    for (const vid of fs.readdirSync(videosDir)) {
      if (vid.startsWith(".")) continue;
      const vDir = path.join(videosDir, vid);
      let stVid: fs.Stats;
      try {
        stVid = fs.statSync(vDir);
      } catch {
        continue;
      }
      if (!stVid.isDirectory()) continue;
      for (const f of fs.readdirSync(vDir)) {
        if (f.startsWith(".") || f.endsWith(".tmp") || f.endsWith(".zip")) continue;
        pushFile(`videos/${vid}/${f}`, path.join(vDir, f));
      }
    }
  }

  const outputs = resolveCampaignVideoOutputs(campaignId, wsRoot, outputDir);
  for (const out of outputs) {
    pushFile(`renders/${out.archive_name}`, out.file_path);
  }

  const slug = slugAman(cfg.nama_produk || cfg.title || cfg.id, "project").slice(0, 40);
  const dateStamp = new Date().toISOString().slice(0, 10);
  return {
    entries,
    filename: `${slug}_backup_${dateStamp}.zip`,
  };
}

/* ---------------- Project Templates (_templates.json) ---------------- */

function templatesFilePath(wsRoot?: string | null): string {
  const base = path.resolve(wsRoot || resolusiWorkspaceDefault());
  fs.mkdirSync(base, { recursive: true });
  return path.join(base, "_templates.json");
}

export function extractReusableTemplateSettings(cfg: Partial<CampaignConfig>): Partial<CampaignConfig> {
  return {
    preset: cfg.preset || "umum",
    platform_target: cfg.platform_target || "universal",
    mode_bingkai: cfg.mode_bingkai || "crop",
    hook_warna_tekanan: cfg.hook_warna_tekanan || "kuning",
    cta_text_default: cfg.cta_text_default || "Cek produknya di tautan sekarang!",
    cta_jenis: cfg.cta_jenis || "produk",
    cta_alasan_default: cfg.cta_alasan_default || "",
    variasi_strategi_cta: cfg.variasi_strategi_cta !== false,
    cta_gaya_visual: cfg.cta_gaya_visual || "floating_pill",
    cta_posisi: cfg.cta_posisi || "auto",
    cta_warna_tema: cfg.cta_warna_tema || "neutral_contrast",
    cta_ikon: cfg.cta_ikon || "auto",
    cta_animasi: cfg.cta_animasi || "shimmer_pop",
    cta_sfx_preset: cfg.cta_sfx_preset || "whoosh_click",
    subtitle_aktif: Boolean(cfg.subtitle_aktif),
    variasi_strategi_hook: cfg.variasi_strategi_hook !== false,
    hook_gaya_teks: cfg.hook_gaya_teks || "box_kontras",
    hook_animasi_mode: cfg.hook_animasi_mode || "instant_pop",
    progress_bar_aktif: cfg.progress_bar_aktif !== false,
    proof_callout_aktif: cfg.proof_callout_aktif !== false,
    ritme_editing: cfg.ritme_editing || "standar",
    pacing_speed_lift: Number(cfg.pacing_speed_lift ?? 1.05),
    bgm_aktif: cfg.bgm_aktif !== false,
    bgm_volume: Number(cfg.bgm_volume ?? 0.22),
    sfx_aktif: cfg.sfx_aktif !== false,
    trim_hening_vo: false,
    bisukan_audio_footage: cfg.bisukan_audio_footage !== false,
    subtitle_ukuran: cfg.subtitle_ukuran || "sedang",
    subtitle_posisi: cfg.subtitle_posisi || "standar",
    font_gaya: cfg.font_gaya || "tebal_modern",
    watermark_text: sanitizeWatermarkText(cfg.watermark_text || ""),
    watermark_posisi: cfg.watermark_posisi || "kanan_atas",
    autopair_wajib_detail_demo: Boolean(cfg.autopair_wajib_detail_demo),
    autopair_min_detail: Number(cfg.autopair_min_detail ?? 0),
    autopair_min_demo: Number(cfg.autopair_min_demo ?? 0),
    autopair_rasio_durasi: Number(cfg.autopair_rasio_durasi ?? 1.2),
    gaya_edit: cfg.gaya_edit || "custom",
    profil_warna: cfg.profil_warna || "natural_crisp",
    transisi_gaya: cfg.transisi_gaya || "none",
    motion_preset: cfg.motion_preset || "dynamic",
    efek_vignette: Boolean(cfg.efek_vignette),
    vo_mastering: cfg.vo_mastering !== false,
    promo_badge_text: String(cfg.promo_badge_text || "").trim(),
    variasi_anti_duplikat: Boolean(cfg.variasi_anti_duplikat),
    auto_trim_edge_blur: cfg.auto_trim_edge_blur !== false,
    subtitle_highlight_bukti: cfg.subtitle_highlight_bukti !== false,
    seamless_loop: Boolean(cfg.seamless_loop),
    efek_layout_bukti: cfg.efek_layout_bukti || "normal",
    efek_spotlight_bukti: Boolean(cfg.efek_spotlight_bukti),
    ...(cfg.custom_preset_id ? { custom_preset_id: cfg.custom_preset_id } : {}),
  };
}

export function listProjectTemplates(wsRoot?: string | null): ProjectTemplate[] {
  const fp = templatesFilePath(wsRoot);
  if (!fs.existsSync(fp)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveProjectTemplate(
  params: { name: string; settings: Partial<CampaignConfig> },
  wsRoot?: string | null
): ProjectTemplate {
  const cleanName = String(params.name || "").trim().slice(0, 60);
  if (!cleanName) throw new Error("Nama template tidak boleh kosong.");
  const list = listProjectTemplates(wsRoot);
  const id = slugAman(cleanName, `tpl_${Date.now()}`);
  const now = nowIso();
  const existingIdx = list.findIndex((t) => t.id === id);
  const tpl: ProjectTemplate = {
    id,
    name: cleanName,
    created_at: existingIdx >= 0 ? list[existingIdx].created_at : now,
    updated_at: now,
    settings: extractReusableTemplateSettings(params.settings || {}),
  };
  if (existingIdx >= 0) {
    list[existingIdx] = tpl;
  } else {
    list.push(tpl);
  }
  atomicWriteJsonSync(templatesFilePath(wsRoot), list);
  return tpl;
}

export function deleteProjectTemplate(templateId: string, wsRoot?: string | null): void {
  const safeId = slugAman(templateId, "");
  if (!safeId) throw new Error("ID template tidak valid.");
  const list = listProjectTemplates(wsRoot);
  const next = list.filter((t) => t.id !== safeId);
  atomicWriteJsonSync(templatesFilePath(wsRoot), next);
}

/* ---------------- Custom User Edit Presets (_custom_presets.json) ---------------- */

function customPresetsFilePath(wsRoot?: string | null): string {
  const base = path.resolve(wsRoot || resolusiWorkspaceDefault());
  fs.mkdirSync(base, { recursive: true });
  return path.join(base, "_custom_presets.json");
}

export function listCustomEditPresets(wsRoot?: string | null): CustomEditPreset[] {
  const fp = customPresetsFilePath(wsRoot);
  if (!fs.existsSync(fp)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveCustomEditPreset(
  params: {
    id?: string;
    name: string;
    deskripsi?: string;
    settings: CustomEditPreset["settings"];
  },
  wsRoot?: string | null
): CustomEditPreset {
  const cleanName = String(params.name || "").trim().slice(0, 48);
  if (!cleanName) throw new Error("Nama preset tidak boleh kosong.");
  const cleanDesc = String(params.deskripsi || "").trim().slice(0, 140);
  const list = listCustomEditPresets(wsRoot);
  const id = params.id ? slugAman(params.id, `preset_${Date.now()}`) : slugAman(cleanName, `preset_${Date.now()}`);
  const now = nowIso();
  const idx = list.findIndex((p) => p.id === id);

  const s = params.settings || {};
  const normalizedSettings: CustomEditPreset["settings"] = {
    ritme_editing: s.ritme_editing || "standar",
    profil_warna: s.profil_warna || "natural_crisp",
    transisi_gaya: s.transisi_gaya || "none",
    motion_preset: s.motion_preset || "dynamic",
    efek_vignette: Boolean(s.efek_vignette),
    efek_layout_bukti: s.efek_layout_bukti || "normal",
    efek_spotlight_bukti: Boolean(s.efek_spotlight_bukti),
    seamless_loop: Boolean(s.seamless_loop),
    auto_trim_edge_blur: s.auto_trim_edge_blur !== false,
    subtitle_highlight_bukti: s.subtitle_highlight_bukti !== false,
    hook_gaya_teks: s.hook_gaya_teks || "box_kontras",
    hook_animasi_mode: s.hook_animasi_mode || "instant_pop",
    hook_warna_tekanan: s.hook_warna_tekanan || "kuning",
    subtitle_ukuran: s.subtitle_ukuran || "sedang",
    subtitle_posisi: s.subtitle_posisi || "standar",
    font_gaya: s.font_gaya || "tebal_modern",
    cta_gaya_visual: s.cta_gaya_visual || "floating_pill",
    cta_warna_tema: s.cta_warna_tema || "neutral_contrast",
    cta_animasi: s.cta_animasi || "shimmer_pop",
    cta_sfx_preset: s.cta_sfx_preset || "whoosh_click",
    progress_bar_aktif: s.progress_bar_aktif !== false,
    proof_callout_aktif: s.proof_callout_aktif !== false,
    bgm_aktif: s.bgm_aktif !== false,
    bgm_volume: Number.isFinite(Number(s.bgm_volume)) ? Math.max(0.05, Math.min(0.6, Number(s.bgm_volume))) : 0.22,
    sfx_aktif: s.sfx_aktif !== false,
    vo_mastering: s.vo_mastering !== false,
    pacing_speed_lift: Number.isFinite(Number(s.pacing_speed_lift))
      ? Math.max(1.0, Math.min(1.25, Number(s.pacing_speed_lift)))
      : 1.05,
  };

  const preset: CustomEditPreset = {
    id,
    name: cleanName,
    ...(cleanDesc ? { deskripsi: cleanDesc } : {}),
    created_at: idx >= 0 ? list[idx].created_at : now,
    updated_at: now,
    settings: normalizedSettings,
  };
  if (idx >= 0) {
    list[idx] = preset;
  } else {
    list.push(preset);
  }
  atomicWriteJsonSync(customPresetsFilePath(wsRoot), list);
  return preset;
}

export function deleteCustomEditPreset(presetId: string, wsRoot?: string | null): void {
  const safeId = slugAman(presetId, "");
  if (!safeId) throw new Error("ID preset tidak valid.");
  const list = listCustomEditPresets(wsRoot);
  const next = list.filter((p) => p.id !== safeId);
  atomicWriteJsonSync(customPresetsFilePath(wsRoot), next);
}

/* ---------------- Paket Siap Upload & Ekspor Multi-Platform ---------------- */

export async function exportVideoPaketSiapUpload(params: {
  campaignId: string;
  videoId: string;
  platformOverride?: PlatformTarget | null;
  wsRoot?: string | null;
  outputDir?: string | null;
}): Promise<ExportPackageMetadata> {
  const { campaignId, videoId, platformOverride, wsRoot, outputDir } = params;
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  const rencanaPath = path.join(vDir, "rencana.json");
  if (!fs.existsSync(rencanaPath)) {
    throw new Error("Video belum memiliki timeline (rencana.json). Proses video terlebih dahulu.");
  }
  const rencana = muatRencana(rencanaPath);
  const ledger = loadLedger(campaignId, wsRoot);
  const summary = summarizeVideoUnit(campaignId, videoId, ledger, wsRoot, outputDir);
  const videoPath = summary.has_output && summary.output_path ? summary.output_path : null;

  const pkg = await buatDanSimpanPaketUpload({
    rencana,
    videoPath,
    folderProyek: vDir,
    platformOverride,
  });

  const paketMeta: ExportPackageMetadata = {
    campaign_id: campaignId,
    video_id: videoId,
    video_title: summary.title || videoId,
    platform_target: pkg.platform_target,
    title_hook: pkg.title_hook,
    caption: pkg.caption,
    hashtags: pkg.hashtags,
    caption_txt: pkg.caption_txt,
    cta_text: pkg.cta_text,
    cover_file: pkg.cover_path ? path.basename(pkg.cover_path) : null,
    cover_url: pkg.cover_path
      ? `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(videoId)}/export-package/cover?platform=${encodeURIComponent(pkg.platform_target)}`
      : null,
    video_file: videoPath ? path.basename(videoPath) : null,
    generated_at: nowIso(),
  };

  atomicWriteJsonSync(
    path.join(vDir, "_exports_paket", pkg.platform_target, "paket.json"),
    paketMeta
  );
  return paketMeta;
}

export function getVideoPaketCoverPath(
  campaignId: string,
  videoId: string,
  platform: PlatformTarget | string,
  wsRoot?: string | null
): string | null {
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  const safePlat = slugAman(String(platform || "universal"), "universal");
  const coverPath = path.join(vDir, "_exports_paket", safePlat, "cover.jpg");
  return fs.existsSync(coverPath) ? coverPath : null;
}

export function resolveVideoPaketZipEntries(
  campaignId: string,
  videoId: string,
  platform: PlatformTarget | string,
  wsRoot?: string | null,
  outputDir?: string | null
): ZipEntryInput[] {
  const campCfg = loadCampaignConfig(campaignId, wsRoot);
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  const safePlat = slugAman(String(platform || "universal"), "universal");
  const pkgDir = path.join(vDir, "_exports_paket", safePlat);
  const ledger = loadLedger(campaignId, wsRoot);
  const summary = summarizeVideoUnit(campaignId, videoId, ledger, wsRoot, outputDir);
  const stem = buildDownloadVideoStem({
    projectName: campCfg.nama_produk || campCfg.title || campaignId,
    order: summary.order || 1,
    rawTitle: summary.title || videoId,
    fallbackId: videoId,
  });

  const entries: ZipEntryInput[] = [];
  if (summary.has_output && summary.output_path && fs.existsSync(summary.output_path)) {
    entries.push({
      archiveName: `${stem}_${safePlat}.mp4`,
      filePath: summary.output_path,
    });
  }
  const coverPath = path.join(pkgDir, "cover.jpg");
  if (fs.existsSync(coverPath)) {
    entries.push({ archiveName: "cover.jpg", filePath: coverPath });
  }
  const captionPath = path.join(pkgDir, "caption.txt");
  if (fs.existsSync(captionPath)) {
    entries.push({ archiveName: "caption.txt", filePath: captionPath });
  }
  const mdPath = path.join(pkgDir, "panduan_upload.md");
  if (fs.existsSync(mdPath)) {
    entries.push({ archiveName: `${stem}_${safePlat}.md`, filePath: mdPath });
  }
  return entries;
}

export async function exportVideoMultiPlatform(params: {
  campaignId: string;
  videoId: string;
  platforms: Array<Exclude<PlatformTarget, "universal">>;
  wsRoot?: string | null;
  outputDir?: string | null;
}): Promise<MultiPlatformExportResult> {
  const { campaignId, videoId, platforms, wsRoot, outputDir } = params;
  const uniquePlatforms = Array.from(
    new Set(
      platforms.filter(
        (p): p is Exclude<PlatformTarget, "universal"> =>
          p === "tiktok" || p === "shopee" || p === "reels" || p === "shorts"
      )
    )
  );
  if (!uniquePlatforms.length) {
    throw new Error("Pilih minimal 1 platform target (TikTok, Shopee, Reels, atau Shorts).");
  }

  const campCfg = loadCampaignConfig(campaignId, wsRoot);
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  const rencanaPath = path.join(vDir, "rencana.json");
  if (!fs.existsSync(rencanaPath)) {
    throw new Error("Video belum memiliki timeline (rencana.json). Proses video terlebih dahulu.");
  }

  const baseRencana = muatRencana(rencanaPath);
  const ledger = loadLedger(campaignId, wsRoot);
  const summary = summarizeVideoUnit(campaignId, videoId, ledger, wsRoot, outputDir);
  const stem = buildDownloadVideoStem({
    projectName: campCfg.nama_produk || campCfg.title || campaignId,
    order: summary.order || 1,
    rawTitle: summary.title || videoId,
    fallbackId: videoId,
  });

  const items: MultiPlatformExportItem[] = [];
  for (const plat of uniquePlatforms) {
    const clone: Rencana = JSON.parse(JSON.stringify(baseRencana));
    const currentCta = String(clone.overlay?.cta_text || clone.produk?.cta_text || "").trim();
    const adapted = adaptCtaForPlatform({
      ctaText: currentCta,
      ctaJenis: clone.overlay?.cta_jenis,
      platform: plat,
    });

    perbaruiOverlayRencana(clone, {
      platformTarget: plat,
      ctaText: adapted.ctaText,
      ctaJenis: adapted.ctaJenis,
    });

    const platDir = path.join(vDir, "_exports_paket", plat);
    fs.mkdirSync(platDir, { recursive: true });
    const outMp4 = path.join(platDir, `${stem}_${plat}.mp4`);

    await eksporFinal(clone, vDir, null, outMp4);

    const pkg = await buatDanSimpanPaketUpload({
      rencana: clone,
      videoPath: outMp4,
      folderProyek: vDir,
      platformOverride: plat,
    });

    items.push({
      platform: plat,
      platform_label: labelPlatform(plat),
      video_file: path.basename(outMp4),
      cover_file: pkg.cover_path ? path.basename(pkg.cover_path) : null,
      caption_file: path.basename(pkg.caption_path),
      cta_text: pkg.cta_text,
      title_hook: pkg.title_hook,
      caption: pkg.caption,
      hashtags: pkg.hashtags,
      durasi_total: Number(clone.overlay?.durasi_video_total || clone.durasi_audio || 0),
    });
  }

  const result: MultiPlatformExportResult = {
    campaign_id: campaignId,
    video_id: videoId,
    video_title: summary.title || videoId,
    exported_at: nowIso(),
    items,
    zip_download_url: `/api/clipcut/campaigns/${encodeURIComponent(campaignId)}/videos/${encodeURIComponent(videoId)}/export-multi-platform/download`,
  };
  atomicWriteJsonSync(path.join(vDir, "_exports_paket", "multi_platform_manifest.json"), result);
  return result;
}

export function resolveMultiPlatformZipEntries(
  campaignId: string,
  videoId: string,
  wsRoot?: string | null
): ZipEntryInput[] {
  const cDir = campaignDir(campaignId, wsRoot);
  const vDir = path.join(cDir, "videos", videoId);
  const manifestPath = path.join(vDir, "_exports_paket", "multi_platform_manifest.json");
  if (!fs.existsSync(manifestPath)) return [];

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as MultiPlatformExportResult;
  const entries: ZipEntryInput[] = [];
  for (const item of manifest.items || []) {
    const platDir = path.join(vDir, "_exports_paket", item.platform);
    const mp4 = path.join(platDir, item.video_file);
    if (fs.existsSync(mp4)) {
      entries.push({ archiveName: `${item.platform}/${item.video_file}`, filePath: mp4 });
    }
    if (item.cover_file) {
      const cov = path.join(platDir, item.cover_file);
      if (fs.existsSync(cov)) {
        entries.push({ archiveName: `${item.platform}/${item.cover_file}`, filePath: cov });
      }
    }
    const cap = path.join(platDir, item.caption_file);
    if (fs.existsSync(cap)) {
      entries.push({ archiveName: `${item.platform}/${item.caption_file}`, filePath: cap });
    }
    const md = path.join(platDir, "panduan_upload.md");
    if (fs.existsSync(md)) {
      const mdStem = path.basename(item.video_file, path.extname(item.video_file));
      entries.push({ archiveName: `${item.platform}/${mdStem}.md`, filePath: md });
    }
  }
  return entries;
}

function findRecoverableAssetSource(
  cDir: string,
  videoId: string,
  filename: string,
  bucketHint?: AssetBucket,
  variantOf?: string | null
): string | null {
  const baseName = path.basename(filename);
  const candidates: string[] = [];

  if (variantOf) {
    candidates.push(path.join(cDir, "videos", variantOf, baseName));
  }
  candidates.push(path.join(cDir, "_terpakai", videoId, baseName));
  if (bucketHint && bucketHint !== "bgm") {
    candidates.push(path.join(cDir, "_bank_bahan", bucketHint, baseName));
  }
  for (const b of ["detail", "demo", "umum", "vo"] as const) {
    candidates.push(path.join(cDir, "_bank_bahan", b, baseName));
  }
  const terpakaiRoot = path.join(cDir, "_terpakai");
  if (fs.existsSync(terpakaiRoot)) {
    try {
      for (const sub of fs.readdirSync(terpakaiRoot)) {
        candidates.push(path.join(terpakaiRoot, sub, baseName));
      }
    } catch {
      // ignore
    }
  }

  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile() && fs.statSync(cand).size >= 64) {
        return cand;
      }
    } catch {
      // keep checking
    }
  }
  return null;
}

/**
 * Automatically recovers missing or broken media files in a video unit folder from
 * _bank_bahan, _terpakai, shared entries, or variant parent folders, and repairs
 * non-standard video footage containers before render starts.
 */
export async function pulihkanMediaFolderVideo(
  folderProyek: string,
  wsRoot?: string | null
): Promise<{ recoveredFiles: string[]; normalizedFiles: string[] }> {
  const vDir = path.resolve(folderProyek);
  const metaPath = path.join(vDir, "_video_meta.json");
  if (!fs.existsSync(metaPath)) {
    return { recoveredFiles: [], normalizedFiles: [] };
  }

  const parentVideosDir = path.dirname(vDir);
  if (path.basename(parentVideosDir) !== "videos") {
    return { recoveredFiles: [], normalizedFiles: [] };
  }

  const cDir = path.dirname(parentVideosDir);
  const campaignId = path.basename(cDir);
  const videoId = path.basename(vDir);
  const meta = loadVideoMeta(vDir);

  let campCfg: CampaignConfig | null = null;
  let ledger: ProjectLedger | null = null;
  try {
    campCfg = loadCampaignConfig(campaignId, wsRoot || path.dirname(path.dirname(cDir)));
  } catch {
    campCfg = null;
  }
  try {
    ledger = loadLedger(campaignId, wsRoot || path.dirname(path.dirname(cDir)));
  } catch {
    ledger = null;
  }

  const recoveredFiles: string[] = [];
  const normalizedFiles: string[] = [];
  let metaDirty = false;
  let ledgerDirty = false;

  const tryRecoverFile = (filename: string | null | undefined, bucket: AssetBucket): string | null => {
    if (!filename) return null;
    const base = path.basename(filename);
    const target = path.join(vDir, base);
    try {
      if (fs.existsSync(target) && fs.statSync(target).isFile() && fs.statSync(target).size >= 64) {
        return target;
      }
    } catch {
      // attempt recovery
    }
    const src = findRecoverableAssetSource(cDir, videoId, base, bucket, meta.variant_of);
    if (src) {
      copyOrHardlinkSafely(src, target);
      recoveredFiles.push(base);
      return target;
    }
    return null;
  };

  if (meta.vo_file) {
    tryRecoverFile(meta.vo_file, "vo");
  }
  if (meta.skrip_file && !fs.existsSync(path.join(vDir, meta.skrip_file))) {
    tryRecoverFile(meta.skrip_file, "vo");
  }
  if (!fs.existsSync(path.join(vDir, "gagaswara_blueprint.json")) && meta.variant_of) {
    const parentBp = path.join(cDir, "videos", meta.variant_of, "gagaswara_blueprint.json");
    if (fs.existsSync(parentBp)) {
      copyOrHardlinkSafely(parentBp, path.join(vDir, "gagaswara_blueprint.json"));
      recoveredFiles.push("gagaswara_blueprint.json");
    }
  }

  for (const f of meta.detail_files) tryRecoverFile(f, "detail");
  for (const f of meta.demo_files) tryRecoverFile(f, "demo");
  for (const f of meta.umum_files) tryRecoverFile(f, "umum");

  // Also restore any ledger entries assigned or shared to this video if not yet present locally
  if (ledger) {
    const sharedSet = new Set(meta.shared_entry_ids || []);
    const relatedEntries = ledger.entries.filter(
      (e) =>
        e.assigned_video_id === videoId ||
        sharedSet.has(e.id) ||
        (meta.variant_of && e.assigned_video_id === meta.variant_of)
    );
    for (const entry of relatedEntries) {
      const destPath = path.join(vDir, entry.filename);
      const existsValid =
        fs.existsSync(destPath) && fs.statSync(destPath).isFile() && fs.statSync(destPath).size >= 64;
      if (!existsValid) {
        const src = resolveSharedEntrySourcePath(cDir, entry) ||
          findRecoverableAssetSource(cDir, videoId, entry.filename, entry.bucket, meta.variant_of);
        if (src) {
          copyOrHardlinkSafely(src, destPath);
          recoveredFiles.push(entry.filename);
        }
      }
      if (fs.existsSync(destPath)) {
        if (entry.bucket === "vo" && !meta.vo_file) {
          meta.vo_file = entry.filename;
          metaDirty = true;
        } else if (entry.bucket === "detail" && !meta.detail_files.includes(entry.filename)) {
          meta.detail_files.push(entry.filename);
          metaDirty = true;
        } else if (entry.bucket === "demo" && !meta.demo_files.includes(entry.filename)) {
          meta.demo_files.push(entry.filename);
          metaDirty = true;
        } else if (entry.bucket === "umum" && !meta.umum_files.includes(entry.filename)) {
          meta.umum_files.push(entry.filename);
          metaDirty = true;
        }
      }
    }
  }

  // Ensure every registered footage file in vDir is renderable (.mp4 H.264/yuv420p if broken/exotic)
  const normalizeBucketList = async (list: string[], bucket: "detail" | "demo" | "umum") => {
    for (let i = 0; i < list.length; i++) {
      const fname = list[i];
      const fp = path.join(vDir, fname);
      if (!fs.existsSync(fp)) continue;
      try {
        const res = await ensureRenderableVideoFile(fp, { stripAudio: false });
        if (res.normalized) {
          const newBase = path.basename(res.finalPath);
          normalizedFiles.push(newBase);
          if (newBase !== fname) {
            list[i] = newBase;
            metaDirty = true;
            if (ledger) {
              for (const e of ledger.entries) {
                if (e.assigned_video_id === videoId && e.bucket === bucket && e.filename === fname) {
                  e.filename = newBase;
                  e.durasi = res.durasi;
                  e.size_bytes = res.sizeBytes;
                  ledgerDirty = true;
                }
              }
            }
          }
        }
      } catch {
        // Leave validasiVideo to surface descriptive per-file diagnostic if completely corrupt
      }
    }
  };

  await normalizeBucketList(meta.detail_files, "detail");
  await normalizeBucketList(meta.demo_files, "demo");
  await normalizeBucketList(meta.umum_files, "umum");

  if (metaDirty) {
    saveVideoMeta(vDir, meta);
    if (campCfg) writeVideoProyekJson(vDir, campCfg, meta);
  }
  if (ledgerDirty && ledger) {
    saveLedger(ledger, wsRoot || path.dirname(path.dirname(cDir)));
  }

  return { recoveredFiles, normalizedFiles };
}

function normalizeProductNameKeyForImport(raw?: string | null): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function resolveBankEntryThumbOrCache(
  campaignId: string,
  entryId: string,
  wsRoot?: string | null
): Promise<string | null> {
  const cDir = campaignDir(campaignId, wsRoot);
  const ledger = loadLedger(campaignId, wsRoot);
  const entry = ledger.entries.find((e) => e.id === entryId);
  if (!entry) return null;
  if (entry.bucket !== "detail" && entry.bucket !== "demo" && entry.bucket !== "umum") {
    return null;
  }
  const srcPath =
    resolveSharedEntrySourcePath(cDir, entry) ||
    findRecoverableAssetSource(cDir, entry.assigned_video_id || "", entry.filename, entry.bucket);
  if (!srcPath || !fs.existsSync(srcPath)) return null;
  const thumbSec = Math.min(0.8, Math.max(0.1, Number(entry.durasi || 1.2) * 0.25));
  try {
    return await ambilThumbnailSlot(srcPath, thumbSec, cDir);
  } catch {
    return null;
  }
}

export function listRelatedOldClips(
  campaignId: string,
  wsRoot?: string | null,
  outRoot?: string | null
): RelatedOldClipsResponse {
  const curCfg = loadCampaignConfig(campaignId, wsRoot);
  const curLedger = loadLedger(campaignId, wsRoot);
  const curShas = new Set(curLedger.entries.map((e) => e.sha256).filter(Boolean));
  const curProductId = String(curCfg.product_id || "").trim();
  const curProductKey = normalizeProductNameKeyForImport(curCfg.nama_produk || curCfg.title);

  const allCampaigns = listCampaigns(wsRoot, false, outRoot);
  const clips: RelatedOldClipItem[] = [];

  for (const camp of allCampaigns) {
    if (camp.id === campaignId) continue;
    const otherPid = String(camp.product_id || "").trim();
    const otherKey = normalizeProductNameKeyForImport(camp.nama_produk || camp.title);

    let matches = false;
    if (curProductId && otherPid) {
      matches = curProductId === otherPid;
    } else if (curProductKey && otherKey) {
      matches = curProductKey === otherKey;
    }
    if (!matches) continue;

    const otherCDir = campaignDir(camp.id, wsRoot);
    const otherLedger = loadLedger(camp.id, wsRoot);
    const seenSourceShas = new Set<string>();

    for (const entry of otherLedger.entries) {
      if (entry.bucket !== "detail" && entry.bucket !== "demo" && entry.bucket !== "umum") {
        continue;
      }
      const srcPath =
        resolveSharedEntrySourcePath(otherCDir, entry) ||
        findRecoverableAssetSource(otherCDir, entry.assigned_video_id || "", entry.filename, entry.bucket);
      if (!srcPath || !fs.existsSync(srcPath)) continue;
      if (entry.sha256 && seenSourceShas.has(entry.sha256)) continue;
      if (entry.sha256) seenSourceShas.add(entry.sha256);

      clips.push({
        source_campaign_id: camp.id,
        source_campaign_title: camp.title,
        source_created_at: camp.created_at,
        entry_id: entry.id,
        filename: entry.filename,
        bucket: entry.bucket,
        ...(entry.media_role ? { media_role: entry.media_role } : {}),
        durasi: entry.durasi ?? null,
        size_bytes: entry.size_bytes || fs.statSync(srcPath).size,
        thumb_url: `/api/clipcut/campaigns/${encodeURIComponent(camp.id)}/bank/${encodeURIComponent(entry.id)}/thumb`,
        already_in_campaign: Boolean(entry.sha256 && curShas.has(entry.sha256)),
      });
    }
  }

  const bucketRank: Record<string, number> = { detail: 0, demo: 1, umum: 2 };
  clips.sort((a, b) => {
    const rb = (bucketRank[a.bucket] ?? 9) - (bucketRank[b.bucket] ?? 9);
    if (rb !== 0) return rb;
    return (Date.parse(b.source_created_at || "") || 0) - (Date.parse(a.source_created_at || "") || 0);
  });

  return {
    clips,
    product_name: curCfg.nama_produk || curCfg.title,
  };
}

export async function importOldClipsToCampaign(
  campaignId: string,
  items: Array<{
    source_campaign_id: string;
    entry_id: string;
    target_bucket?: "detail" | "demo" | "umum";
  }>,
  wsRoot?: string | null,
  options?: { mode?: "reference" | "copy" }
): Promise<{ ok: boolean; imported: LedgerEntry[]; skipped_duplicates: number; mode: "reference" | "copy" }> {
  const mode: "reference" | "copy" = options?.mode === "copy" ? "copy" : "reference";
  const cDir = campaignDir(campaignId, wsRoot);
  ensureCampaignDirs(cDir);
  const targetLedger = loadLedger(campaignId, wsRoot);
  const existingShas = new Set(targetLedger.entries.map((e) => e.sha256).filter(Boolean));
  const imported: LedgerEntry[] = [];
  const copiedPaths: string[] = [];
  let skippedDuplicates = 0;

  for (const item of items) {
    if (!item?.source_campaign_id || !item?.entry_id || item.source_campaign_id === campaignId) {
      continue;
    }
    const srcCDir = campaignDir(item.source_campaign_id, wsRoot);
    const srcLedger = loadLedger(item.source_campaign_id, wsRoot);
    const srcEntry = srcLedger.entries.find((e) => e.id === item.entry_id);
    if (
      !srcEntry ||
      (srcEntry.bucket !== "detail" && srcEntry.bucket !== "demo" && srcEntry.bucket !== "umum")
    ) {
      continue;
    }
    const srcPath =
      resolveSharedEntrySourcePath(srcCDir, srcEntry) ||
      findRecoverableAssetSource(
        srcCDir,
        srcEntry.assigned_video_id || "",
        srcEntry.filename,
        srcEntry.bucket
      );
    if (!srcPath || !fs.existsSync(srcPath)) continue;

    const sha = srcEntry.sha256 || (await hashFileStream(srcPath));
    if (sha && existingShas.has(sha)) {
      skippedDuplicates++;
      continue;
    }
    if (sha) existingShas.add(sha);

    const targetBucket = item.target_bucket || srcEntry.bucket;
    let finalFilename = srcEntry.filename;
    let finalSize = srcEntry.size_bytes || fs.statSync(srcPath).size;
    let finalDur = srcEntry.durasi;
    let sourceAssetPath: string | undefined;

    if (mode === "reference") {
      // Zero-copy Product Media Bank reuse: point directly to verified source file & retain analysis metadata
      sourceAssetPath = path.resolve(srcPath);
    } else {
      const destDir = path.join(cDir, "_bank_bahan", targetBucket);
      const dest = uniqueDestPath(destDir, srcEntry.filename);
      fs.copyFileSync(srcPath, dest.path);
      copiedPaths.push(dest.path);
      finalFilename = dest.filename;
      finalSize = fs.statSync(dest.path).size;
    }

    if (finalDur == null || !Number.isFinite(finalDur)) {
      try {
        finalDur = Number((await durasiFile(sourceAssetPath || path.join(cDir, "_bank_bahan", targetBucket, finalFilename))).toFixed(2));
      } catch {
        finalDur = null;
      }
    }

    const newEntry: LedgerEntry = {
      id: `${targetBucket}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      sha256: sha,
      filename: finalFilename,
      bucket: targetBucket,
      ...(srcEntry.media_role ? { media_role: srcEntry.media_role } : {}),
      status: "available",
      durasi: finalDur,
      size_bytes: finalSize,
      script_file: null,
      assigned_video_id: null,
      added_at: nowIso(),
      reserved_at: null,
      consumed_at: null,
      source_campaign_id: srcEntry.source_campaign_id || item.source_campaign_id,
      shared_product_asset_id: srcEntry.shared_product_asset_id || srcEntry.id,
      ...(sourceAssetPath ? { source_asset_path: sourceAssetPath } : {}),
      ...(srcEntry.sharpness_score != null ? { sharpness_score: srcEntry.sharpness_score } : {}),
      ...(srcEntry.motion_score != null ? { motion_score: srcEntry.motion_score } : {}),
      ...(srcEntry.macro_detail_quality != null ? { macro_detail_quality: srcEntry.macro_detail_quality } : {}),
      ...(srcEntry.visual_summary ? { visual_summary: srcEntry.visual_summary } : {}),
      ...(srcEntry.shot_type ? { shot_type: srcEntry.shot_type } : {}),
      ...(srcEntry.ai_vision_done ? { ai_vision_done: srcEntry.ai_vision_done } : {}),
    };
    targetLedger.entries.push(newEntry);
    imported.push(newEntry);
  }

  if (imported.length > 0) {
    saveLedger(targetLedger, wsRoot);
    if (copiedPaths.length > 0) {
      try {
        const studioCfg = getStudioSettings(wsRoot);
        const normCfg = buatKonfigurasiDefault({
          render_quality_preset: studioCfg.render_quality_preset,
          jumlah_worker_render: studioCfg.jumlah_worker_render,
        });
        terapkanPresetKualitas(normCfg, studioCfg.render_quality_preset);
        jadwalkanNormalisasiSumberProyek(copiedPaths, cDir, normCfg);
      } catch {
        // ignore non-fatal normalization scheduling error
      }
    }
  }

  return { ok: true, imported, skipped_duplicates: skippedDuplicates, mode };
}
