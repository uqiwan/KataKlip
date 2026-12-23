import { Router, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  buildDownloadVideoStem,
  buildProjectZipFilename,
  cleanConceptTitle,
  formatConsistentScriptTitle,
  formatScriptCode,
} from "../../../shared/scriptNaming.ts";
import {
  buatMarkdownRingkasanBatch,
  buatMarkdownUploadItem,
  type MinimalRencanaForExport,
  type SharedPlatformTarget,
} from "../../../shared/clipcutExportMeta.ts";
import {
  EKSTENSI_AUDIO,
  buatKonfigurasiDefault,
  inferRecommendedFootageMode,
  rekomendasikanPresetGayaEdit,
  terapkanPresetKualitas,
} from "../config.ts";
import {
  beginUploadActivity,
  jadwalkanNormalisasiSumberProyek,
  jadwalkanProxyVideoProyek,
  klasifikasiMoodBgm,
  stripAudioFromVideoLossless,
} from "../ffmpeg.ts";
import { registerKnownFileSha256 } from "../utils/content_cache.ts";
import { bersihkanNamaFile } from "../project.ts";
import {
  addAvailableAssetsToVideo,
  archiveOrDeleteCampaign,
  autoPairVideos,
  bulkArchiveOrDeleteCampaigns,
  campaignDir,
  cleanupEmptyDraftProjects,
  commitPreparedUploadToBankBahan,
  createCampaign,
  createHookVariants,
  createVideoUnitFromEntries,
  deleteBankBahanAsset,
  deleteCustomEditPreset,
  deleteProjectTemplate,
  exportVideoMultiPlatform,
  exportVideoPaketSiapUpload,
  findCampaignByGagaswaraProjectId,
  getSession,
  getStudioSettings,
  getVideoNeighbors,
  getVideoPaketCoverPath,
  importOldClipsToCampaign,
  listCampaignVideos,
  listCampaigns,
  listCustomEditPresets,
  listProjectsWithVideos,
  listProjectTemplates,
  listRecentClipcutVideos,
  listRelatedOldClips,
  loadCampaignConfig,
  loadLedger,
  moveBankBahanAssetBucket,
  prepareStreamedUploadToBankBahan,
  previewAutoPair,
  reapplyCampaignSettingsToVideos,
  reconcileOrphanedReservedAssets,
  releaseBankBahanAsset,
  releaseOrDeleteVideoUnit,
  reorderCampaignVideos,
  resetWorkspaceStorage,
  resolveBankEntryThumbOrCache,
  resolveCampaignBackupZipEntries,
  resolveCampaignVideoOutputs,
  resolveInitialOutputDir,
  resolveMultiPlatformZipEntries,
  resolveVideoPaketZipEntries,
  saveCustomEditPreset,
  saveGagaswaraBlueprintToBank,
  saveLedger,
  saveProjectTemplate,
  saveSession,
  setBankBahanAssetUsability,
  setCampaignBgmMood,
  slugAman,
  summarizeCampaign,
  switchVideoOutputVersion,
  updateCampaign,
  updateVideoUnitMeta,
  uploadToBankBahan,
  validateBankUploadMeta,
} from "../studio_manager.ts";
import {
  enqueueCampaignVideos,
  getRunningCampaignIds,
  removeQueueJobsByCampaign,
  removeQueueJobsByVideo,
  resetQueueState,
} from "../queue_worker.ts";
import { alignScriptAudioToSrt } from "../services/srt_aligner.ts";
import {
  addStreamedFileToSmartBatch,
  commitSmartImportBatch,
  discardSmartImportJob,
  finalizeUploadSmartBatch,
  getSmartImportCapabilities,
  getSmartImportJob,
  resolveStagingPreviewFile,
  startLocalFolderSmartScan,
} from "../services/smart_classifier.ts";
import type { AssetBucket, ForcedFootageBucket, MediaRole } from "../types.ts";
import { hashFileStream, streamRequestToTempFile } from "../utils/fs_safe.ts";
import {
  abortChunkUploadSession,
  assembleChunkSessionToFile,
  chunkPartPath,
  getChunkUploadSession,
  initChunkUploadSession,
  MAX_CHUNK_BYTES,
} from "../utils/chunked_upload.ts";
import {
  asyncHandler,
  getQueryString,
  kirimJson,
  parseWithSchema,
} from "../utils/http.ts";
import { ensureCachedZipStoreArchive } from "../zip_stream.ts";
import { appState, kirimFileMedia, withProjectLock } from "../app_state.ts";

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

const createCampaignSchema = z.object({
  title: z.string().trim().min(1, "Nama Project tidak boleh kosong."),
  nama_produk: z.string().optional(),
  preset: z.string().optional(),
  platform_target: z.enum(["universal", "tiktok", "shopee", "reels", "shorts"]).optional(),
  mode_bingkai: z.enum(["crop", "blur"]).optional(),
  hook_text_default: z.string().optional(),
  hook_warna_tekanan: z.enum(["kuning", "merah"]).optional(),
  cta_text_default: z.string().optional(),
  cta_alasan_default: z.string().optional(),
  cta_jenis: z.enum(["produk", "promo", "follow", "komentar", "keranjang"]).optional(),
  cta_gaya_visual: z
    .enum([
      "floating_pill",
      "dual_card",
      "center_spotlight",
      "glass_banner",
      "promo_ribbon",
      "cursor_tap",
      "pill_minimal",
    ])
    .optional(),
  cta_posisi: z.enum(["auto", "atas", "tengah", "bawah"]).optional(),
  cta_warna_tema: z
    .enum(["neutral_contrast", "dark_glass", "emerald_trust", "coral_amber", "gold_accent"])
    .optional(),
  cta_ikon: z
    .enum(["auto", "bag", "link", "tag", "tap", "follow", "comment", "cart", "none"])
    .optional(),
  cta_animasi: z
    .enum(["shimmer_pop", "tap_pulse", "slide_arrow", "halo_pulse", "statis"])
    .optional(),
  cta_sfx_preset: z.enum(["whoosh_click", "ting_pop", "promo_sparkle", "silent"]).optional(),
  variasi_strategi_cta: z.boolean().optional(),
  subtitle_aktif: z.boolean().optional(),
  progress_bar_aktif: z.boolean().optional(),
  proof_callout_aktif: z.boolean().optional(),
  variasi_strategi_hook: z.boolean().optional(),
  hook_gaya_teks: z.enum(["box_kontras", "outline"]).optional(),
  hook_animasi_mode: z.enum(["instant_pop", "ketik_cepat", "statis"]).optional(),
  ritme_editing: z.enum(["santai", "standar", "cepat"]).optional(),
  pacing_speed_lift: z.coerce.number().optional(),
  bgm_aktif: z.boolean().optional(),
  bgm_volume: z.coerce.number().optional(),
  sfx_aktif: z.boolean().optional(),
  trim_hening_vo: z.boolean().optional(),
  bisukan_audio_footage: z.boolean().optional(),
  subtitle_ukuran: z.enum(["kecil", "sedang", "besar"]).optional(),
  subtitle_posisi: z.enum(["bawah", "standar", "agak_atas"]).optional(),
  font_gaya: z.enum(["tebal_modern", "rounded", "minimalis"]).optional(),
  watermark_text: z.string().optional(),
  watermark_posisi: z.enum(["kiri_atas", "kanan_atas", "bawah_kanan"]).optional(),
  autopair_wajib_detail_demo: z.boolean().optional(),
  autopair_min_detail: z.coerce.number().optional(),
  autopair_min_demo: z.coerce.number().optional(),
  autopair_rasio_durasi: z.coerce.number().optional(),
  gaya_edit: z
    .enum(["custom", "flash_promo", "review_jujur", "problem_solusi", "ugc_natural", "estetik_premium"])
    .optional(),
  profil_warna: z.enum(["natural_crisp", "clean_bright", "warm_cozy", "vivid_promo"]).optional(),
  transisi_gaya: z
    .enum(["none", "quick_fade", "whip_slide", "micro_flash", "key_flash", "soft_dissolve"])
    .optional()
    .transform((v) =>
      v === "key_flash" ? ("micro_flash" as const) : v === "soft_dissolve" ? ("quick_fade" as const) : v
    ),
  motion_preset: z
    .enum(["none", "dynamic", "smooth", "cinematic", "energetic", "minimal"])
    .optional(),
  efek_vignette: z.boolean().optional(),
  vo_mastering: z.boolean().optional(),
  promo_badge_text: z.string().optional(),
  variasi_anti_duplikat: z.boolean().optional(),
  auto_trim_edge_blur: z.boolean().optional(),
  subtitle_highlight_bukti: z.boolean().optional(),
  seamless_loop: z.boolean().optional(),
  efek_layout_bukti: z.enum(["normal", "pip_bukti", "split_before_after"]).optional(),
  efek_spotlight_bukti: z.boolean().optional(),
  custom_preset_id: z.string().optional(),
  bgm_moods: z.record(z.string(), z.enum(["enerjik", "santai", "estetik"])).optional(),
  smart_classifier_hints: z
    .object({
      folder_tokens: z.record(z.string(), z.enum(["detail", "demo", "umum", "vo", "bgm"])).optional(),
      prefix_tokens: z.record(z.string(), z.enum(["detail", "demo", "umum", "vo", "bgm"])).optional(),
      sha256_overrides: z.record(z.string(), z.enum(["detail", "demo", "umum", "vo", "bgm"])).optional(),
    })
    .optional(),
  larang_pakai_ulang_ketat: z.boolean().optional(),
  pairing_policy: z.enum(["share_pool", "strict_unique"]).optional(),
  order: z.coerce.number().int().min(0).max(100000).optional(),
  archived: z.boolean().optional(),
  footage_mode: z.enum(["single_per_video", "multi_demo_detail"]).optional(),
  gagaswara_project_id: z.string().optional(),
  product_id: z.string().trim().max(160).optional(),
  source_origin: z.enum(["gagaswara_affiliate", "gagaswara_creator", "manual"]).optional(),
});

const updateCampaignSchema = createCampaignSchema.partial();

const reapplySettingsSchema = z.object({
  mode: z.enum(["unrendered", "rerender_all"]).optional(),
  auto_start: z.boolean().optional(),
});

const updateVideoUnitMetaSchema = z.object({
  title: z.string().trim().min(1).max(240).optional(),
  order: z.coerce.number().int().min(0).max(100000).optional(),
  marked_ready: z.boolean().optional(),
  notes: z.string().max(4000).optional(),
  strategi_hook: z
    .enum([
      "auto",
      "pain_callout",
      "larangan",
      "bukti_ekstrem",
      "curiosity_gap",
      "before_after",
      "value_anchor",
    ])
    .optional(),
  strategi_cta: z
    .enum(["auto", "urgensi_promo", "manfaat_langsung", "jaminan_kualitas", "sosial_follow"])
    .optional(),
  gaya_edit: z
    .enum(["custom", "flash_promo", "review_jujur", "problem_solusi", "ugc_natural", "estetik_premium"])
    .optional(),
  hook_text_override: z.string().max(500).nullable().optional(),
});

const bgmMoodSchema = z.object({
  filename: z.string().trim().min(1),
  mood: z.enum(["enerjik", "santai", "estetik"]),
});

const hookVariantsSchema = z.object({
  count: z.coerce.number().int().min(1).max(3).optional(),
  variants: z
    .array(
      z.object({
        title: z.string().optional(),
        hook_text_override: z.string().nullable().optional(),
        strategi_hook: z
          .enum([
            "auto",
            "pain_callout",
            "larangan",
            "bukti_ekstrem",
            "curiosity_gap",
            "before_after",
            "value_anchor",
          ])
          .optional(),
        gaya_edit: z
          .enum(["custom", "flash_promo", "review_jujur", "problem_solusi", "ugc_natural", "estetik_premium"])
          .optional(),
      })
    )
    .optional(),
});

const createVideoSchema = z.object({
  title: z.string().nullable().optional(),
  vo_entry_id: z.string().nullable().optional(),
  detail_entry_ids: z.array(z.string()).optional(),
  demo_entry_ids: z.array(z.string()).optional(),
  umum_entry_ids: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

const autoPairSchema = z.object({
  min_detail: z.coerce.number().optional(),
  min_demo: z.coerce.number().optional(),
  rasio_durasi_min: z.coerce.number().optional(),
  wajib_detail_dan_demo: z.boolean().optional(),
  maks_video: z.coerce.number().nullable().optional(),
  footage_mode: z.enum(["single_per_video", "multi_demo_detail"]).optional(),
  allow_preflight_override: z.boolean().optional(),
});

const reorderSchema = z.object({
  video_ids: z.array(z.string()).default([]),
});

const addAssetsSchema = z.object({
  entry_ids: z.array(z.string()).default([]),
});

const templateSaveSchema = z.object({
  name: z.string().trim().min(1, "Nama template tidak boleh kosong."),
  campaign_id: z.string().optional(),
  settings: z.record(z.string(), z.any()).optional(),
});

const customPresetSaveSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Nama preset tidak boleh kosong."),
  deskripsi: z.string().optional(),
  settings: z.record(z.string(), z.any()).default({}),
});

const exportPackageSchema = z.object({
  platform_target: z.enum(["universal", "tiktok", "shopee", "reels", "shorts"]).optional(),
});

const multiPlatformExportSchema = z.object({
  platforms: z
    .array(z.enum(["tiktok", "shopee", "reels", "shorts"]))
    .min(1, "Pilih minimal 1 platform."),
});

const switchVersionSchema = z.object({
  version: z.coerce.number().int().min(1),
});

const moveBucketSchema = z.object({
  bucket: z.enum(["detail", "demo", "umum"]),
  media_role: z.enum(["detail", "demo", "umum", "hybrid"]).optional(),
});

const smartScanSchema = z.object({
  folder_path: z.string().trim().min(1, "Lokasi folder lokal harus dipilih."),
  skip_duplicate: z.boolean().optional().default(true),
  use_ai_vision: z.boolean().optional().default(true),
  forced_bucket: z.enum(["detail", "demo", "umum", "hybrid"]).nullable().optional(),
  video_only: z.boolean().optional().default(false),
});

const smartFinalizeSchema = z.object({
  batch_id: z.string().trim().min(1),
  use_ai_vision: z.boolean().optional(),
});

const smartCommitSchema = z.object({
  batch_id: z.string().trim().min(1),
  skip_duplicate: z.boolean().optional().default(true),
  decisions: z
    .array(
      z.object({
        item_id: z.string().min(1),
        final_bucket: z.enum(["vo", "detail", "demo", "umum", "bgm", "script", "ignore"]),
        media_role: z.enum(["detail", "demo", "umum", "hybrid"]).optional(),
        paired_vo_item_id: z.string().nullable().optional(),
        paired_vo_existing_filename: z.string().nullable().optional(),
      })
    )
    .default([]),
});

export function createRawBankUploadRouter(): Router {
  const router = Router();

  router.post(
    "/api/clipcut/campaigns/:id/bank/upload",
    asyncHandler(async (req: Request, res: Response) => {
      const campaignId = String(req.params.id || "");
      const bucketRaw = (getQueryString(req.query.bucket) || "umum").toLowerCase();
      const bucket: AssetBucket =
        bucketRaw === "vo" ||
        bucketRaw === "detail" ||
        bucketRaw === "demo" ||
        bucketRaw === "umum" ||
        bucketRaw === "bgm"
          ? bucketRaw
          : "umum";
      const namaRaw = getQueryString(req.query.nama) || "media.bin";
      const skipDup = getQueryString(req.query.skip_duplicate) === "1";
      const allowReuse = getQueryString(req.query.allow_reuse) === "1";
      const mediaRoleRaw = (getQueryString(req.query.media_role) || "").toLowerCase();
      const mediaRole: MediaRole | undefined =
        mediaRoleRaw === "detail" ||
        mediaRoleRaw === "demo" ||
        mediaRoleRaw === "umum" ||
        mediaRoleRaw === "hybrid"
          ? mediaRoleRaw
          : undefined;

      // Validate metadata & extension before streaming bytes to disk
      const meta = validateBankUploadMeta({
        campaignId,
        bucket,
        originalName: namaRaw,
        wsRoot: appState.folderUtama,
      });

      const tmpDir = path.join(meta.cDir, "_bank_bahan", "_tmp");
      const safeName = bersihkanNamaFile(namaRaw, "media.bin");
      const tmpDest = path.join(
        tmpDir,
        `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`
      );

      const endUpload = beginUploadActivity();
      let result;
      try {
        const streamed = await streamRequestToTempFile(req, tmpDest, MAX_UPLOAD_BYTES);
        try {
          const prepared = await prepareStreamedUploadToBankBahan({
            campaignId,
            bucket,
            mediaRole,
            originalName: namaRaw,
            tempPath: streamed.tempPath,
            sizeBytes: streamed.sizeBytes,
            sha256: streamed.sha256,
            wsRoot: appState.folderUtama,
          });

          result = await withProjectLock(`camp:${campaignId}`, () =>
            commitPreparedUploadToBankBahan(prepared, {
              wsRoot: appState.folderUtama,
              skipDuplicate: skipDup,
              allowReuse,
            })
          );
        } catch (err) {
          if (fs.existsSync(streamed.tempPath)) {
            try {
              fs.unlinkSync(streamed.tempPath);
            } catch {
              // ignore
            }
          }
          throw err;
        }
      } finally {
        endUpload();
      }

      if (
        (bucket === "detail" || bucket === "demo" || bucket === "umum") &&
        result?.filename &&
        !result.skipped_duplicate
      ) {
        const storedPath = path.join(meta.cDir, "_bank_bahan", bucket, result.filename);
        const studioCfg = getStudioSettings(appState.folderUtama);
        const normCfg = buatKonfigurasiDefault({
          render_quality_preset: studioCfg.render_quality_preset,
          jumlah_worker_render: studioCfg.jumlah_worker_render,
        });
        terapkanPresetKualitas(normCfg, studioCfg.render_quality_preset);
        jadwalkanNormalisasiSumberProyek([storedPath], meta.cDir, normCfg);
      }

      kirimJson(res, 200, { ok: true, ...result });
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/bank/smart-upload",
    asyncHandler(async (req: Request, res: Response) => {
      const campaignId = String(req.params.id || "");
      const cDir = campaignDir(campaignId, appState.folderUtama);
      const batchId = getQueryString(req.query.batch_id) || undefined;
      const namaRaw = getQueryString(req.query.nama) || "media.bin";
      const relPath = getQueryString(req.query.rel_path) || namaRaw;
      const skipDup = getQueryString(req.query.skip_duplicate) !== "0";
      const useAiVision = getQueryString(req.query.use_ai_vision) !== "0";
      const videoOnly = getQueryString(req.query.video_only) === "1";
      const forcedRaw = (getQueryString(req.query.forced_bucket) || "").toLowerCase();
      const forcedBucket: ForcedFootageBucket | null =
        forcedRaw === "detail" ||
        forcedRaw === "demo" ||
        forcedRaw === "umum" ||
        forcedRaw === "hybrid"
          ? forcedRaw
          : null;

      if (videoOnly) {
        const ext = path.extname(namaRaw.trim().toLowerCase());
        if (ext !== ".mp4" && ext !== ".mov") {
          throw new Error(`Hanya file video .mp4 atau .mov yang diizinkan (${namaRaw}).`);
        }
      }

      const tmpDir = path.join(cDir, "_bank_bahan", "_tmp");
      const safeName = bersihkanNamaFile(namaRaw, "media.bin");
      const tmpDest = path.join(
        tmpDir,
        `smart_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`
      );

      const streamed = await streamRequestToTempFile(req, tmpDest, MAX_UPLOAD_BYTES);

      try {
        const result = await addStreamedFileToSmartBatch({
          campaignId,
          batchId,
          originalName: namaRaw,
          relativePath: relPath,
          tempPath: streamed.tempPath,
          sizeBytes: streamed.sizeBytes,
          sha256: streamed.sha256,
          skipDuplicate: skipDup,
          useAiVision,
          forcedBucket,
          videoOnly,
          wsRoot: appState.folderUtama,
        });
        kirimJson(res, 200, { ok: true, ...result });
      } catch (err) {
        if (fs.existsSync(streamed.tempPath)) {
          try {
            fs.unlinkSync(streamed.tempPath);
          } catch {
            // ignore
          }
        }
        throw err;
      }
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/bank/upload/chunk",
    asyncHandler(async (req: Request, res: Response) => {
      const campaignId = String(req.params.id || "");
      const uploadId = getQueryString(req.query.upload_id) || "";
      const idxRaw = Number(getQueryString(req.query.index));
      const { sessionDir, meta } = getChunkUploadSession(
        appState.folderUtama,
        uploadId,
        `camp:${campaignId}`
      );
      if (!Number.isInteger(idxRaw) || idxRaw < 0 || idxRaw >= meta.totalChunks) {
        throw new Error(`Indeks potongan unggahan tidak valid (${idxRaw}).`);
      }
      const targetPart = chunkPartPath(sessionDir, idxRaw);
      const tmpPart = `${targetPart}.${Date.now()}.part`;
      const endUpload = beginUploadActivity();
      try {
        const streamed = await streamRequestToTempFile(req, tmpPart, MAX_CHUNK_BYTES);
        fs.renameSync(streamed.tempPath, targetPart);
        kirimJson(res, 200, {
          ok: true,
          index: idxRaw,
          received_bytes: streamed.sizeBytes,
        });
      } finally {
        endUpload();
      }
    })
  );

  return router;
}

export function createCampaignsRouter(): Router {
  const router = Router();

  router.get(
    "/api/clipcut/templates",
    asyncHandler((_req: Request, res: Response) => {
      kirimJson(res, 200, { templates: listProjectTemplates(appState.folderUtama) });
    })
  );

  router.post(
    "/api/clipcut/templates",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(templateSaveSchema, req.body);
      const tpl = await withProjectLock("templates", () => {
        let settings = body.settings || {};
        if (body.campaign_id) {
          settings = loadCampaignConfig(body.campaign_id, appState.folderUtama);
        }
        return saveProjectTemplate(
          {
            name: body.name,
            settings,
          },
          appState.folderUtama
        );
      });
      kirimJson(res, 200, tpl);
    })
  );

  router.delete(
    "/api/clipcut/templates/:id",
    asyncHandler(async (req: Request, res: Response) => {
      const tid = String(req.params.id || "");
      await withProjectLock("templates", () =>
        deleteProjectTemplate(tid, appState.folderUtama)
      );
      kirimJson(res, 200, { ok: true });
    })
  );

  router.get(
    "/api/clipcut/presets/custom",
    asyncHandler((_req: Request, res: Response) => {
      kirimJson(res, 200, { presets: listCustomEditPresets(appState.folderUtama) });
    })
  );

  router.post(
    "/api/clipcut/presets/custom",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(customPresetSaveSchema, req.body || {});
      const saved = await withProjectLock("custom_presets", () =>
        saveCustomEditPreset(
          {
            id: body.id,
            name: body.name,
            deskripsi: body.deskripsi,
            settings: body.settings,
          },
          appState.folderUtama
        )
      );
      kirimJson(res, 200, saved);
    })
  );

  router.delete(
    "/api/clipcut/presets/custom/:id",
    asyncHandler(async (req: Request, res: Response) => {
      const pid = String(req.params.id || "");
      await withProjectLock("custom_presets", () =>
        deleteCustomEditPreset(pid, appState.folderUtama)
      );
      kirimJson(res, 200, { ok: true });
    })
  );

  router.get(
    "/api/clipcut/presets/recommend",
    asyncHandler((req: Request, res: Response) => {
      const preset = getQueryString(req.query.preset) || "umum";
      const namaProduk = getQueryString(req.query.nama_produk) || "";
      const voDurRaw = Number(getQueryString(req.query.vo_durasi));
      const voDurasi = Number.isFinite(voDurRaw) && voDurRaw > 0 ? voDurRaw : null;
      kirimJson(res, 200, rekomendasikanPresetGayaEdit({ preset, voDurasi, namaProduk }));
    })
  );

  router.get(
    "/api/clipcut/campaigns",
    asyncHandler((_req: Request, res: Response) => {
      const campaigns = listCampaigns(appState.folderUtama, false, appState.folderOutput);
      const session = getSession(appState.folderUtama);
      const templates = listProjectTemplates(appState.folderUtama);
      kirimJson(res, 200, {
        campaigns,
        session,
        templates,
        studio_settings: getStudioSettings(appState.folderUtama),
        workspace: appState.folderUtama,
        output_dir: appState.folderOutput,
      });
    })
  );

  router.get(
    "/api/clipcut/projects-with-videos",
    asyncHandler((_req: Request, res: Response) => {
      const payload = listProjectsWithVideos(appState.folderUtama, appState.folderOutput);
      kirimJson(res, 200, payload);
    })
  );

  router.post(
    "/api/clipcut/projects/cleanup-empty",
    asyncHandler(async (req: Request, res: Response) => {
      const rawExclude = Array.isArray(req.body?.exclude_campaign_ids)
        ? req.body.exclude_campaign_ids.map((x: any) => String(x || "").trim()).filter(Boolean)
        : [];
      const result = await withProjectLock("campaigns_index", () =>
        cleanupEmptyDraftProjects(appState.folderUtama, appState.folderOutput, rawExclude)
      );
      for (const deletedId of result.deleted_campaign_ids) {
        removeQueueJobsByCampaign(deletedId);
      }
      kirimJson(res, 200, { ok: true, ...result });
    })
  );

  router.get(
    "/api/clipcut/recent-videos",
    asyncHandler((req: Request, res: Response) => {
      const limitRaw = Number(getQueryString(req.query.limit) || "12");
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(30, limitRaw)) : 12;
      const videos = listRecentClipcutVideos(appState.folderUtama, appState.folderOutput, limit);
      kirimJson(res, 200, { videos });
    })
  );

  router.post(
    "/api/clipcut/campaigns",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(createCampaignSchema, req.body);
      const created = await withProjectLock("campaigns_index", () =>
        createCampaign(body, appState.folderUtama)
      );
      saveSession({ last_campaign_id: created.id }, appState.folderUtama);
      kirimJson(res, 200, created);
    })
  );

  const selectedZipSchema = z.object({
    video_ids: z.array(z.string().trim().min(1)).min(1, "Pilih minimal 1 video untuk diunduh."),
  });

  const buildCampaignOutputsZip = async (params: {
    cid: string;
    selectedVideoIds?: string[];
  }) => {
    const { cid, selectedVideoIds } = params;
    const cfg = loadCampaignConfig(cid, appState.folderUtama);
    const allOutputs = resolveCampaignVideoOutputs(
      cid,
      appState.folderUtama,
      appState.folderOutput
    );
    const wantedSet =
      Array.isArray(selectedVideoIds) && selectedVideoIds.length > 0
        ? new Set(selectedVideoIds)
        : null;
    const outputs = wantedSet
      ? allOutputs.filter((item) => wantedSet.has(item.video_id))
      : allOutputs;

    if (!outputs.length) {
      return null;
    }

    const baseZipFilename = buildProjectZipFilename(cfg.nama_produk || cfg.title || cfg.id, cid, {
      batchDate: cfg.created_at,
    });
    const zipFilename = wantedSet
      ? `${baseZipFilename.replace(/\.zip$/i, "")}_Terpilih_${outputs.length}.zip`
      : baseZipFilename;

    const cDir = campaignDir(cid, appState.folderUtama);
    const mdCacheDir = path.join(cDir, "_bank_bahan", "_tmp", "upload_md");
    fs.mkdirSync(mdCacheDir, { recursive: true });
    const writeIfChanged = (targetPath: string, content: string) => {
      try {
        if (fs.existsSync(targetPath) && fs.readFileSync(targetPath, "utf8") === content) {
          return;
        }
      } catch {
        // rewrite on read failure
      }
      fs.writeFileSync(targetPath, content, "utf8");
    };

    const zipEntries: Array<{
      archiveName: string;
      filePath: string;
      sizeBytes?: number;
      mtime?: Date;
    }> = [];
    const summaryItems: Array<{
      orderNumber: number;
      videoFilename: string;
      mdFilename: string;
      rencana: MinimalRencanaForExport;
      videoTitle?: string;
    }> = [];

    for (const item of outputs) {
      zipEntries.push({
        archiveName: item.archive_name,
        filePath: item.file_path,
        sizeBytes: item.size_bytes,
        mtime: item.mtime,
      });

      const vDir = path.join(cDir, "videos", item.video_id);
      let rencana: MinimalRencanaForExport | null = null;
      try {
        const rencanaPath = path.join(vDir, "rencana.json");
        if (fs.existsSync(rencanaPath)) {
          rencana = JSON.parse(fs.readFileSync(rencanaPath, "utf8")) as MinimalRencanaForExport;
        }
      } catch {
        rencana = null;
      }
      if (!rencana) {
        let proyekData: Record<string, any> = {};
        let bpData: Record<string, any> = {};
        try {
          const pPath = path.join(vDir, "proyek.json");
          if (fs.existsSync(pPath)) proyekData = JSON.parse(fs.readFileSync(pPath, "utf8"));
        } catch {}
        try {
          const bpPath = path.join(vDir, "gagaswara_blueprint.json");
          if (fs.existsSync(bpPath)) bpData = JSON.parse(fs.readFileSync(bpPath, "utf8"));
        } catch {}
        rencana = {
          proyek: item.video_id,
          judul_skrip: item.title,
          produk: {
            nama_produk: bpData.product_name || proyekData.nama_produk || cfg.nama_produk || cfg.title,
            preset: proyekData.preset || cfg.preset || "umum",
            kategori_produk: bpData.product_category || proyekData.kategori_produk || null,
            hook_text: bpData.hook_overlay || proyekData.hook_text || cfg.hook_text_default || null,
            cta_text: bpData.cta_text || proyekData.cta_text || cfg.cta_text_default || null,
            social_caption: bpData.social_caption || proyekData.social_caption || null,
            hashtags: bpData.hashtags || proyekData.hashtags || null,
            angle: bpData.angle || proyekData.angle || null,
            comment_starters: bpData.comment_starters || proyekData.comment_starters || null,
          },
          pengaturan: {
            platform_target: cfg.platform_target || "universal",
            promo_badge_text: cfg.promo_badge_text || "",
          },
        };
      }

      const mp4Stem = path.basename(item.archive_name, path.extname(item.archive_name));
      const mdFilename = `${mp4Stem}.md`;
      const mdContent = buatMarkdownUploadItem({
        rencana,
        videoFilename: item.archive_name,
        videoTitle: item.title,
        orderNumber: item.order,
        platformOverride: (cfg.platform_target as SharedPlatformTarget) || "universal",
      });
      const mdPath = path.join(mdCacheDir, `${item.video_id}_${mdFilename}`);
      writeIfChanged(mdPath, mdContent);
      const mdStat = fs.statSync(mdPath);
      zipEntries.push({
        archiveName: mdFilename,
        filePath: mdPath,
        sizeBytes: mdStat.size,
        mtime: mdStat.mtime,
      });
      summaryItems.push({
        orderNumber: item.order,
        videoFilename: item.archive_name,
        mdFilename,
        rencana,
        videoTitle: item.title,
      });
    }

    if (summaryItems.length > 0) {
      const ringkasanContent = buatMarkdownRingkasanBatch({
        campaignTitle: cfg.title || cfg.id,
        productName: cfg.nama_produk || cfg.title,
        platformTarget: (cfg.platform_target as SharedPlatformTarget) || "universal",
        items: summaryItems,
      });
      const ringkasanKey = wantedSet
        ? `00_RINGKASAN_UPLOAD_TERPILIH_${cid}_${outputs.map((o) => o.video_id).join("_").slice(0, 64)}.md`
        : `00_RINGKASAN_UPLOAD_SEMUA_${cid}.md`;
      const ringkasanPath = path.join(mdCacheDir, ringkasanKey);
      writeIfChanged(ringkasanPath, ringkasanContent);
      const ringkasanStat = fs.statSync(ringkasanPath);
      zipEntries.unshift({
        archiveName: "00_RINGKASAN_UPLOAD_SEMUA.md",
        filePath: ringkasanPath,
        sizeBytes: ringkasanStat.size,
        mtime: ringkasanStat.mtime,
      });
    }

    const zipCacheDir = path.join(cDir, "_bank_bahan", "_tmp");
    const zipPath = await ensureCachedZipStoreArchive(
      zipCacheDir,
      wantedSet ? `sel_${cid}` : `all_${cid}`,
      zipEntries
    );
    return {
      zipPath,
      zipFilename,
      videoCount: outputs.length,
      videoIds: outputs.map((o) => o.video_id),
    };
  };

  router.get(
    "/api/clipcut/campaigns/:id/download-all",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const built = await buildCampaignOutputsZip({ cid });
      if (!built) {
        kirimJson(res, 404, {
          error: "Belum ada video selesai untuk diunduh di project ini.",
        });
        return;
      }
      res.setHeader("X-Video-Count", String(built.videoCount));
      kirimFileMedia(req, res, built.zipPath, built.zipFilename);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/download-selected-zip",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(selectedZipSchema, req.body || {});
      const built = await buildCampaignOutputsZip({
        cid,
        selectedVideoIds: body.video_ids,
      });
      if (!built) {
        kirimJson(res, 404, {
          error: "Video terpilih belum memiliki hasil render untuk diunduh.",
        });
        return;
      }
      if (getQueryString(req.query.prepare) === "1") {
        kirimJson(res, 200, {
          ok: true,
          filename: built.zipFilename,
          video_count: built.videoCount,
          download_url: `/api/clipcut/campaigns/${encodeURIComponent(cid)}/download-selected-zip?ids=${encodeURIComponent(built.videoIds.join(","))}`,
        });
        return;
      }
      res.setHeader("X-Video-Count", String(built.videoCount));
      kirimFileMedia(req, res, built.zipPath, built.zipFilename);
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/download-selected-zip",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const rawIds = getQueryString(req.query.ids) || getQueryString(req.query.video_ids) || "";
      const selectedVideoIds = rawIds
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (selectedVideoIds.length === 0) {
        kirimJson(res, 400, { error: "Parameter ids video tidak boleh kosong." });
        return;
      }
      const built = await buildCampaignOutputsZip({
        cid,
        selectedVideoIds,
      });
      if (!built) {
        kirimJson(res, 404, {
          error: "Video terpilih belum memiliki hasil render untuk diunduh.",
        });
        return;
      }
      res.setHeader("X-Video-Count", String(built.videoCount));
      kirimFileMedia(req, res, built.zipPath, built.zipFilename);
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/backup-zip",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const { entries, filename } = resolveCampaignBackupZipEntries(
        cid,
        appState.folderUtama,
        appState.folderOutput
      );
      if (!entries.length) {
        kirimJson(res, 404, {
          error: "Belum ada berkas proyek untuk di-backup.",
        });
        return;
      }
      const zipCacheDir = path.join(campaignDir(cid, appState.folderUtama), "_bank_bahan", "_tmp");
      const zipPath = await ensureCachedZipStoreArchive(zipCacheDir, `backup_${cid}`, entries);
      kirimFileMedia(req, res, zipPath, filename);
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id",
    asyncHandler((req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      reconcileOrphanedReservedAssets(cid, appState.folderUtama, appState.folderOutput);
      const campaign = summarizeCampaign(cid, appState.folderUtama, appState.folderOutput);
      const ledger = loadLedger(cid, appState.folderUtama);
      const videos = listCampaignVideos(cid, appState.folderUtama, appState.folderOutput);
      const bgmDir = path.join(campaignDir(cid, appState.folderUtama), "_bank_bahan", "bgm");
      const bgmFiles = fs.existsSync(bgmDir)
        ? fs
            .readdirSync(bgmDir)
            .filter((n) => EKSTENSI_AUDIO.has(path.extname(n).toLowerCase()))
            .sort()
        : [];
      const bgmItems = bgmFiles.map((filename) => ({
        filename,
        ...klasifikasiMoodBgm(filename, campaign.bgm_moods),
      }));
      const autoPairPrev = previewAutoPair({ campaignId: cid }, appState.folderUtama);
      const cDir = campaignDir(cid, appState.folderUtama);
      const voDir = path.join(cDir, "_bank_bahan", "vo");
      const collectedBlueprints: Array<Record<string, any>> = [];
      for (const entry of ledger.entries) {
        if (entry.bucket === "vo" && entry.blueprint_file) {
          const bpPath = path.join(voDir, path.basename(entry.blueprint_file));
          if (fs.existsSync(bpPath)) {
            try {
              const parsed = JSON.parse(fs.readFileSync(bpPath, "utf8"));
              if (parsed && typeof parsed === "object") collectedBlueprints.push(parsed);
            } catch {
              // ignore malformed blueprint
            }
          }
        }
      }
      if (collectedBlueprints.length === 0) {
        for (const vid of videos) {
          const bpPath = path.join(cDir, "videos", vid.id, "gagaswara_blueprint.json");
          if (fs.existsSync(bpPath)) {
            try {
              const parsed = JSON.parse(fs.readFileSync(bpPath, "utf8"));
              if (parsed && typeof parsed === "object") collectedBlueprints.push(parsed);
            } catch {
              // ignore malformed blueprint
            }
          }
        }
      }
      const primaryBp = collectedBlueprints[0] || null;
      const stage4BlueprintSummary =
        primaryBp && Array.isArray(primaryBp.segments) && primaryBp.segments.length > 0
          ? {
              script_count: collectedBlueprints.length,
              structure_name: primaryBp.structure_name || null,
              hook_overlay: primaryBp.hook_overlay || null,
              cta_text: primaryBp.cta_text || null,
              daftar_bukti: Array.isArray(primaryBp.daftar_bukti) ? primaryBp.daftar_bukti.slice(0, 6) : [],
              segments: primaryBp.segments.slice(0, 12).map((seg: any) => ({
                name: String(seg?.segment_name || seg?.name || seg?.section || "Segmen"),
                visual_direction: typeof seg?.visual_direction === "string" ? seg.visual_direction : undefined,
                required_shot_type: typeof seg?.required_shot_type === "string" ? seg.required_shot_type : undefined,
                required_unboxing_stage:
                  typeof seg?.required_unboxing_stage === "string" ? seg.required_unboxing_stage : undefined,
                target_emotion: typeof seg?.target_emotion === "string" ? seg.target_emotion : undefined,
                target_energy: typeof seg?.target_energy === "string" ? seg.target_energy : undefined,
                overlay_text: typeof seg?.overlay_text === "string" ? seg.overlay_text : undefined,
                audio_note: typeof seg?.audio_note === "string" ? seg.audio_note : undefined,
                must_show_product: typeof seg?.must_show_product === "boolean" ? seg.must_show_product : undefined,
              })),
            }
          : null;
      kirimJson(res, 200, {
        campaign,
        ledger: ledger.entries,
        videos,
        bgm_files: bgmFiles,
        bgm_items: bgmItems,
        auto_pair_preview: autoPairPrev,
        stage4_blueprint_summary: stage4BlueprintSummary,
      });
    })
  );

  router.patch(
    "/api/clipcut/campaigns/:id/bgm/mood",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(bgmMoodSchema, req.body || {});
      const bgm_moods = await withProjectLock(`camp:${cid}`, () =>
        setCampaignBgmMood(cid, body.filename, body.mood, appState.folderUtama)
      );
      kirimJson(res, 200, { ok: true, bgm_moods });
    })
  );

  router.patch(
    "/api/clipcut/campaigns/:id",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(updateCampaignSchema, req.body || {});
      const updated = await withProjectLock(`camp:${cid}`, () =>
        updateCampaign(cid, body, appState.folderUtama)
      );
      kirimJson(res, 200, updated);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/reapply-settings",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(reapplySettingsSchema, req.body || {});
      const mode = body.mode === "rerender_all" ? "rerender_all" : "unrendered";
      const autoStart = body.auto_start !== false;
      const applied = await withProjectLock(`camp:${cid}`, () =>
        reapplyCampaignSettingsToVideos(cid, mode, appState.folderUtama, appState.folderOutput)
      );
      let enqueuedCount = 0;
      let queueState = null;
      if (mode === "rerender_all" && applied.target_video_ids.length > 0) {
        const enq = enqueueCampaignVideos(
          cid,
          "full_auto",
          applied.target_video_ids,
          autoStart,
          false
        );
        enqueuedCount = enq.added.length;
        queueState = enq.state;
      }
      kirimJson(res, 200, {
        ok: true,
        mode,
        updated_count: applied.updated_count,
        target_video_ids: applied.target_video_ids,
        enqueued_count: enqueuedCount,
        queue_state: queueState,
      });
    })
  );

  router.delete(
    "/api/clipcut/campaigns/:id",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const mode = getQueryString(req.query.mode) === "delete" ? "delete" : "archive";
      await withProjectLock(`camp:${cid}`, () =>
        archiveOrDeleteCampaign(cid, mode, appState.folderUtama, appState.folderOutput)
      );
      if (mode === "delete") {
        removeQueueJobsByCampaign(cid);
      }
      kirimJson(res, 200, { ok: true });
    })
  );

  router.post(
    "/api/clipcut/campaigns/bulk-delete",
    asyncHandler(async (req: Request, res: Response) => {
      const bulkSchema = z.object({
        campaign_ids: z.array(z.string().trim().min(1)).min(1).max(200),
        mode: z.enum(["archive", "delete"]).optional(),
      });
      const body = parseWithSchema(bulkSchema, req.body || {});
      const mode = body.mode === "archive" ? "archive" : "delete";
      const runningIds = getRunningCampaignIds();
      const result = await withProjectLock("campaigns_index", () =>
        bulkArchiveOrDeleteCampaigns(
          body.campaign_ids,
          mode,
          appState.folderUtama,
          appState.folderOutput,
          runningIds
        )
      );
      if (mode === "delete") {
        for (const cid of result.deleted_ids) {
          removeQueueJobsByCampaign(cid);
        }
      }
      kirimJson(res, 200, result);
    })
  );

  router.post(
    "/api/clipcut/workspace/reset",
    asyncHandler(async (_req: Request, res: Response) => {
      if (getRunningCampaignIds().size > 0) {
        kirimJson(res, 409, {
          ok: false,
          error: "Masih ada proses render yang berjalan. Tunggu atau hentikan antrean terlebih dahulu.",
        });
        return;
      }
      const result = await withProjectLock("campaigns_index", () => {
        const qRes = resetQueueState();
        if (!qRes.ok) {
          return { blocked: true as const, deleted_campaigns: 0 };
        }
        const wsRes = resetWorkspaceStorage(appState.folderUtama, appState.folderOutput);
        appState.folderOutput = resolveInitialOutputDir(appState.folderUtama);
        return { blocked: false as const, deleted_campaigns: wsRes.deleted_campaigns };
      });
      if (result.blocked) {
        kirimJson(res, 409, {
          ok: false,
          error: "Masih ada proses render yang berjalan. Tunggu atau hentikan antrean terlebih dahulu.",
        });
        return;
      }
      kirimJson(res, 200, { ok: true, deleted_campaigns: result.deleted_campaigns });
    })
  );

  router.patch(
    "/api/clipcut/campaigns/:id/bank/:entryId/bucket",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const entryId = String(req.params.entryId || "");
      const body = parseWithSchema(moveBucketSchema, req.body || {});
      const updated = await withProjectLock(`camp:${cid}`, () =>
        moveBankBahanAssetBucket({
          campaignId: cid,
          entryId,
          targetBucket: body.bucket,
          targetMediaRole: body.media_role,
          wsRoot: appState.folderUtama,
        })
      );
      kirimJson(res, 200, { ok: true, entry: updated });
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/bank/:entryId/release",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const entryId = String(req.params.entryId || "");
      const force = Boolean(req.body?.force);
      const released = await withProjectLock(`camp:${cid}`, () =>
        releaseBankBahanAsset(cid, entryId, appState.folderUtama, force)
      );
      kirimJson(res, 200, { ok: true, entry: released });
    })
  );

  router.patch(
    "/api/clipcut/campaigns/:id/bank/:entryId/usable",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const entryId = String(req.params.entryId || "");
      const usable = req.body?.usable !== false;
      const updated = await withProjectLock(`camp:${cid}`, () =>
        setBankBahanAssetUsability(cid, entryId, usable, appState.folderUtama)
      );
      kirimJson(res, 200, { ok: true, entry: updated });
    })
  );

  router.delete(
    "/api/clipcut/campaigns/:id/bank/:entryId",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const entryId = String(req.params.entryId || "");
      const bucketQ = getQueryString(req.query.bucket) as AssetBucket | null;
      await withProjectLock(`camp:${cid}`, () =>
        deleteBankBahanAsset(cid, entryId, bucketQ, appState.folderUtama)
      );
      kirimJson(res, 200, { ok: true });
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/bank/:entryId/thumb",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const entryId = String(req.params.entryId || "");
      const thumbPath = await resolveBankEntryThumbOrCache(cid, entryId, appState.folderUtama);
      if (!thumbPath || !fs.existsSync(thumbPath)) {
        kirimJson(res, 404, { error: "Thumbnail klip tidak tersedia." });
        return;
      }
      res.setHeader("Cache-Control", "private, max-age=300");
      res.sendFile(thumbPath);
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/related-old-clips",
    asyncHandler((req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const payload = listRelatedOldClips(cid, appState.folderUtama, appState.folderOutput);
      kirimJson(res, 200, payload);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/import-old-clips",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const schema = z.object({
        mode: z.enum(["reference", "copy"]).optional(),
        items: z
          .array(
            z.object({
              source_campaign_id: z.string().trim().min(1),
              entry_id: z.string().trim().min(1),
              target_bucket: z.enum(["detail", "demo", "umum"]).optional(),
            })
          )
          .min(1)
          .max(50),
      });
      const body = parseWithSchema(schema, req.body || {});
      const result = await withProjectLock(`camp:${cid}`, () =>
        importOldClipsToCampaign(cid, body.items, appState.folderUtama, {
          mode: body.mode || "reference",
        })
      );
      kirimJson(res, 200, result);
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/bank/smart-capabilities",
    asyncHandler((_req: Request, res: Response) => {
      kirimJson(res, 200, getSmartImportCapabilities());
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/bank/smart-scan",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(smartScanSchema, req.body || {});
      const job = await startLocalFolderSmartScan({
        campaignId: cid,
        folderPath: body.folder_path,
        skipDuplicate: body.skip_duplicate,
        useAiVision: body.use_ai_vision,
        forcedBucket: body.forced_bucket ?? null,
        videoOnly: Boolean(body.video_only),
        wsRoot: appState.folderUtama,
      });
      kirimJson(res, 200, job);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/bank/smart-upload/finalize",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(smartFinalizeSchema, req.body || {});
      const job = await finalizeUploadSmartBatch({
        campaignId: cid,
        batchId: body.batch_id,
        useAiVision: body.use_ai_vision,
      });
      kirimJson(res, 200, job);
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/bank/smart-jobs/:batchId",
    asyncHandler((req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const batchId = String(req.params.batchId || "");
      kirimJson(res, 200, getSmartImportJob(cid, batchId));
    })
  );

  const bankChunkInitSchema = z.object({
    filename: z.string().trim().min(1).max(260),
    total_size: z.coerce.number().int().positive(),
    chunk_size: z.coerce.number().int().positive().optional(),
    fingerprint: z.string().trim().max(240).optional(),
    mode: z.enum(["direct", "smart"]).default("direct"),
    bucket: z.enum(["vo", "detail", "demo", "umum", "bgm"]).optional(),
    media_role: z.enum(["detail", "demo", "umum", "hybrid"]).optional(),
    skip_duplicate: z.boolean().optional().default(true),
    allow_reuse: z.boolean().optional().default(false),
    batch_id: z.string().trim().optional(),
    rel_path: z.string().trim().max(500).optional(),
    use_ai_vision: z.boolean().optional().default(true),
    forced_bucket: z.enum(["detail", "demo", "umum", "hybrid"]).nullable().optional(),
    video_only: z.boolean().optional().default(false),
  });

  const bankChunkFinishSchema = z.object({
    upload_id: z.string().trim().min(1),
  });

  router.post(
    "/api/clipcut/campaigns/:id/bank/upload/init",
    asyncHandler((req: Request, res: Response) => {
      const campaignId = String(req.params.id || "");
      const body = parseWithSchema(bankChunkInitSchema, req.body || {});
      const bucket: AssetBucket = body.bucket || "umum";

      if (body.mode === "direct") {
        validateBankUploadMeta({
          campaignId,
          bucket,
          originalName: body.filename,
          wsRoot: appState.folderUtama,
        });
      } else {
        campaignDir(campaignId, appState.folderUtama);
        if (body.video_only) {
          const ext = path.extname(body.filename.trim().toLowerCase());
          if (ext !== ".mp4" && ext !== ".mov") {
            throw new Error(`Hanya file video .mp4 atau .mov yang diizinkan (${body.filename}).`);
          }
        }
      }

      const meta = initChunkUploadSession({
        wsRoot: appState.folderUtama,
        scopeKey: `camp:${campaignId}`,
        filename: body.filename,
        totalSize: body.total_size,
        maxTotalBytes: MAX_UPLOAD_BYTES,
        requestedChunkSize: body.chunk_size,
        fingerprint: body.fingerprint,
        extra: {
          mode: body.mode,
          bucket,
          media_role: body.media_role,
          skip_duplicate: body.skip_duplicate,
          allow_reuse: body.allow_reuse,
          batch_id: body.batch_id,
          rel_path: body.rel_path || body.filename,
          use_ai_vision: body.use_ai_vision,
          forced_bucket: body.forced_bucket ?? null,
          video_only: body.video_only,
        },
      });

      kirimJson(res, 200, {
        ok: true,
        upload_id: meta.uploadId,
        chunk_size: meta.chunkSize,
        total_chunks: meta.totalChunks,
        uploaded_chunks: meta.uploadedChunks,
        resumed: meta.resumed,
      });
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/bank/upload/finish",
    asyncHandler(async (req: Request, res: Response) => {
      const campaignId = String(req.params.id || "");
      const body = parseWithSchema(bankChunkFinishSchema, req.body || {});
      const { meta } = getChunkUploadSession(
        appState.folderUtama,
        body.upload_id,
        `camp:${campaignId}`
      );
      const cDir = campaignDir(campaignId, appState.folderUtama);
      const tmpDir = path.join(cDir, "_bank_bahan", "_tmp");
      const safeName = bersihkanNamaFile(meta.filename, "media.bin");
      const tmpDest = path.join(
        tmpDir,
        `chunk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`
      );

      const endUpload = beginUploadActivity();
      try {
        const assembled = await assembleChunkSessionToFile({
          wsRoot: appState.folderUtama,
          uploadId: body.upload_id,
          destTempPath: tmpDest,
          expectedScopeKey: `camp:${campaignId}`,
        });

        const extra = assembled.meta.extra || {};
        const mode = extra.mode === "smart" ? "smart" : "direct";

        try {
          if (mode === "smart") {
            const result = await addStreamedFileToSmartBatch({
              campaignId,
              batchId: typeof extra.batch_id === "string" ? extra.batch_id : undefined,
              originalName: assembled.meta.filename,
              relativePath:
                typeof extra.rel_path === "string" ? extra.rel_path : assembled.meta.filename,
              tempPath: assembled.tempPath,
              sizeBytes: assembled.sizeBytes,
              sha256: assembled.sha256,
              skipDuplicate: extra.skip_duplicate !== false,
              useAiVision: extra.use_ai_vision !== false,
              forcedBucket: (extra.forced_bucket as ForcedFootageBucket | null) ?? null,
              videoOnly: Boolean(extra.video_only),
              wsRoot: appState.folderUtama,
            });
            kirimJson(res, 200, { ok: true, ...result });
            return;
          }

          const bucket = (extra.bucket as AssetBucket) || "umum";
          const mediaRole = extra.media_role as MediaRole | undefined;
          const prepared = await prepareStreamedUploadToBankBahan({
            campaignId,
            bucket,
            mediaRole,
            originalName: assembled.meta.filename,
            tempPath: assembled.tempPath,
            sizeBytes: assembled.sizeBytes,
            sha256: assembled.sha256,
            wsRoot: appState.folderUtama,
          });
          const result = await withProjectLock(`camp:${campaignId}`, () =>
            commitPreparedUploadToBankBahan(prepared, {
              wsRoot: appState.folderUtama,
              skipDuplicate: extra.skip_duplicate !== false,
              allowReuse: Boolean(extra.allow_reuse),
            })
          );
          if (
            (bucket === "detail" || bucket === "demo" || bucket === "umum") &&
            result?.filename &&
            !result.skipped_duplicate
          ) {
            const storedPath = path.join(cDir, "_bank_bahan", bucket, result.filename);
            if (assembled.sha256) {
              registerKnownFileSha256(storedPath, assembled.sha256);
            }
            const studioCfg = getStudioSettings(appState.folderUtama);
            const normCfg = buatKonfigurasiDefault({
              render_quality_preset: studioCfg.render_quality_preset,
              jumlah_worker_render: studioCfg.jumlah_worker_render,
            });
            terapkanPresetKualitas(normCfg, studioCfg.render_quality_preset);
            jadwalkanNormalisasiSumberProyek([storedPath], cDir, normCfg);
            jadwalkanProxyVideoProyek([storedPath], cDir);
          }
          kirimJson(res, 200, { ok: true, ...result });
        } catch (err) {
          if (fs.existsSync(assembled.tempPath)) {
            try {
              fs.unlinkSync(assembled.tempPath);
            } catch {
              // ignore
            }
          }
          throw err;
        }
      } finally {
        endUpload();
      }
    })
  );

  router.delete(
    "/api/clipcut/campaigns/:id/bank/upload/:uploadId",
    asyncHandler((req: Request, res: Response) => {
      const uploadId = String(req.params.uploadId || "");
      abortChunkUploadSession(appState.folderUtama, uploadId);
      kirimJson(res, 200, { ok: true });
    })
  );

  router.delete(
    "/api/clipcut/campaigns/:id/bank/smart-jobs/:batchId",
    asyncHandler((req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const batchId = String(req.params.batchId || "");
      discardSmartImportJob(cid, batchId, appState.folderUtama);
      kirimJson(res, 200, { ok: true });
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/bank/staging/preview",
    asyncHandler((req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const batchId = getQueryString(req.query.batch_id) || "";
      const itemId = getQueryString(req.query.item_id) || "";
      const kind = getQueryString(req.query.kind) === "audio" ? "audio" : "thumb";
      const filePath = resolveStagingPreviewFile({
        campaignId: cid,
        batchId,
        itemId,
        kind,
        wsRoot: appState.folderUtama,
      });
      res.setHeader("Cache-Control", "private, max-age=300");
      res.sendFile(filePath);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/bank/smart-commit",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(smartCommitSchema, req.body || {});
      const result = await withProjectLock(`camp:${cid}`, () =>
        commitSmartImportBatch({
          campaignId: cid,
          batchId: body.batch_id,
          decisions: body.decisions,
          skipDuplicate: body.skip_duplicate,
          wsRoot: appState.folderUtama,
        })
      );
      const committedVideos = result.committed_video_paths || [];
      if (committedVideos.length > 0) {
        const cfg = loadCampaignConfig(cid, appState.folderUtama);
        const cDir = campaignDir(cid, appState.folderUtama);
        const studioCfg = getStudioSettings(appState.folderUtama);
        const normCfg = buatKonfigurasiDefault({
          render_quality_preset: studioCfg.render_quality_preset,
          jumlah_worker_render: studioCfg.jumlah_worker_render,
        });
        terapkanPresetKualitas(normCfg, studioCfg.render_quality_preset);

        void (async () => {
          try {
            if (cfg.bisukan_audio_footage !== false) {
              const updatedMeta: Array<{ filePath: string; sha256: string; sizeBytes: number }> = [];
              const maxConc = Math.min(2, committedVideos.length);
              let nextIdx = 0;
              await Promise.all(
                Array.from({ length: maxConc }, async () => {
                  while (true) {
                    const idx = nextIdx++;
                    if (idx >= committedVideos.length) break;
                    const vp = committedVideos[idx];
                    try {
                      const st = await stripAudioFromVideoLossless(vp);
                      if (st.stripped && fs.existsSync(vp)) {
                        updatedMeta.push({
                          filePath: vp,
                          sha256: await hashFileStream(vp),
                          sizeBytes: fs.statSync(vp).size,
                        });
                      }
                    } catch {
                      // ignore non-fatal audio strip failure
                    }
                  }
                })
              );
              if (updatedMeta.length > 0) {
                await withProjectLock(`camp:${cid}`, () => {
                  const ledger = loadLedger(cid, appState.folderUtama);
                  const bankRoot = path.join(cDir, "_bank_bahan");
                  for (const item of updatedMeta) {
                    const rel = path.relative(bankRoot, item.filePath);
                    const parts = rel.split(path.sep);
                    const bucket = parts[0];
                    const fname = parts.slice(1).join(path.sep);
                    const entry = ledger.entries.find(
                      (e) => e.bucket === bucket && e.filename === fname
                    );
                    if (entry) {
                      entry.sha256 = item.sha256;
                      entry.size_bytes = item.sizeBytes;
                    }
                  }
                  saveLedger(ledger, appState.folderUtama);
                });
              }
            }
          } finally {
            jadwalkanNormalisasiSumberProyek(committedVideos, cDir, normCfg);
          }
        })();
      }
      kirimJson(res, 200, { ok: true, ...result, stripped_videos_count: 0 });
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/videos",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(createVideoSchema, req.body);
      const created = await withProjectLock(`camp:${cid}`, () =>
        createVideoUnitFromEntries(
          {
            campaignId: cid,
            title: body.title,
            voEntryId: body.vo_entry_id,
            detailEntryIds: body.detail_entry_ids || [],
            demoEntryIds: body.demo_entry_ids || [],
            umumEntryIds: body.umum_entry_ids || [],
            notes: body.notes,
          },
          appState.folderUtama,
          appState.folderOutput
        )
      );
      kirimJson(res, 200, created);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/videos/auto-pair/preview",
    asyncHandler((req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(autoPairSchema, req.body || {});
      const preview = previewAutoPair(
        {
          campaignId: cid,
          minDetail: body.min_detail,
          minDemo: body.min_demo,
          rasioDurasiMin: body.rasio_durasi_min,
          wajibDetailDanDemo: body.wajib_detail_dan_demo,
          maksVideo: body.maks_video,
          footageMode: body.footage_mode,
          allowPreflightOverride: body.allow_preflight_override,
        },
        appState.folderUtama
      );
      kirimJson(res, 200, preview);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/videos/auto-pair",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(autoPairSchema, req.body || {});
      try {
        const result = await withProjectLock(`camp:${cid}`, () =>
          autoPairVideos(
            {
              campaignId: cid,
              minDetail: body.min_detail,
              minDemo: body.min_demo,
              rasioDurasiMin: body.rasio_durasi_min,
              wajibDetailDanDemo: body.wajib_detail_dan_demo,
              maksVideo: body.maks_video,
              footageMode: body.footage_mode,
              allowPreflightOverride: body.allow_preflight_override,
            },
            appState.folderUtama,
            appState.folderOutput
          )
        );
        kirimJson(res, 200, result);
      } catch (err: any) {
        const msg = String(err?.message || "Auto-pair terblokir pre-flight gate.");
        kirimJson(res, 400, { error: msg });
      }
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/videos/reorder",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const body = parseWithSchema(reorderSchema, req.body);
      const videos = await withProjectLock(`camp:${cid}`, () =>
        reorderCampaignVideos(cid, body.video_ids, appState.folderUtama, appState.folderOutput)
      );
      kirimJson(res, 200, { videos });
    })
  );

  router.patch(
    "/api/clipcut/campaigns/:id/videos/:vid",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      const body = parseWithSchema(updateVideoUnitMetaSchema, req.body || {});
      const updated = await withProjectLock(`camp:${cid}`, () =>
        updateVideoUnitMeta(cid, vid, body, appState.folderUtama, appState.folderOutput)
      );
      kirimJson(res, 200, updated);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/videos/:vid/hook-variants",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      const body = parseWithSchema(hookVariantsSchema, req.body || {});
      const created = await withProjectLock(`camp:${cid}`, () =>
        createHookVariants(
          {
            campaignId: cid,
            sourceVideoId: vid,
            count: body.count,
            variants: body.variants,
          },
          appState.folderUtama,
          appState.folderOutput
        )
      );
      kirimJson(res, 200, { ok: true, created });
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/videos/:vid/assets",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      const body = parseWithSchema(addAssetsSchema, req.body);
      const updated = await withProjectLock(`camp:${cid}`, () =>
        addAvailableAssetsToVideo(
          { campaignId: cid, videoId: vid, entryIds: body.entry_ids },
          appState.folderUtama,
          appState.folderOutput
        )
      );
      kirimJson(res, 200, updated);
    })
  );

  router.delete(
    "/api/clipcut/campaigns/:id/videos/:vid",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      removeQueueJobsByVideo(cid, vid);
      const resDel = await withProjectLock(`camp:${cid}`, () =>
        releaseOrDeleteVideoUnit(cid, vid, appState.folderUtama)
      );
      kirimJson(res, 200, { ok: true, ...resDel });
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/videos/:vid/neighbors",
    asyncHandler((req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      kirimJson(
        res,
        200,
        getVideoNeighbors(cid, vid, appState.folderUtama, appState.folderOutput)
      );
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/videos/:vid/switch-version",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      const body = parseWithSchema(switchVersionSchema, req.body || {});
      const updated = await withProjectLock(`camp:${cid}`, () =>
        switchVideoOutputVersion(cid, vid, body.version, appState.folderUtama, appState.folderOutput)
      );
      kirimJson(res, 200, updated);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/videos/:vid/export-package",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      const body = parseWithSchema(exportPackageSchema, req.body || {});
      const pkg = await withProjectLock(`camp:${cid}`, () =>
        exportVideoPaketSiapUpload({
          campaignId: cid,
          videoId: vid,
          platformOverride: body.platform_target || null,
          wsRoot: appState.folderUtama,
          outputDir: appState.folderOutput,
        })
      );
      kirimJson(res, 200, pkg);
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/videos/:vid/export-package/cover",
    asyncHandler((req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      const platform = getQueryString(req.query.platform) || "universal";
      const coverPath = getVideoPaketCoverPath(cid, vid, platform, appState.folderUtama);
      if (!coverPath) {
        kirimJson(res, 404, { error: "Cover thumbnail belum tersedia." });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      res.sendFile(coverPath);
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/videos/:vid/export-package/download",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      const platform = getQueryString(req.query.platform) || "universal";
      const entries = resolveVideoPaketZipEntries(
        cid,
        vid,
        platform,
        appState.folderUtama,
        appState.folderOutput
      );
      if (!entries.length) {
        kirimJson(res, 404, { error: "Paket upload belum tersedia. Buat paket terlebih dahulu." });
        return;
      }
      const cfg = loadCampaignConfig(cid, appState.folderUtama);
      const unit = listCampaignVideos(cid, appState.folderUtama, appState.folderOutput).find((v) => v.id === vid);
      const stem = buildDownloadVideoStem({
        projectName: cfg.nama_produk || cfg.title || cid,
        order: unit?.order || 1,
        rawTitle: unit?.title || vid,
        batchDate: cfg.created_at,
        fallbackId: vid,
      });
      const zipName = `${stem}_${slugAman(platform, "universal")}_Paket.zip`;
      const zipCacheDir = path.join(campaignDir(cid, appState.folderUtama), "_bank_bahan", "_tmp");
      const zipPath = await ensureCachedZipStoreArchive(zipCacheDir, `pkg_${vid}_${platform}`, entries);
      kirimFileMedia(req, res, zipPath, zipName);
    })
  );

  router.post(
    "/api/clipcut/campaigns/:id/videos/:vid/export-multi-platform",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      const body = parseWithSchema(multiPlatformExportSchema, req.body || {});
      const result = await withProjectLock(`camp:${cid}`, () =>
        exportVideoMultiPlatform({
          campaignId: cid,
          videoId: vid,
          platforms: body.platforms,
          wsRoot: appState.folderUtama,
          outputDir: appState.folderOutput,
        })
      );
      kirimJson(res, 200, result);
    })
  );

  router.get(
    "/api/clipcut/campaigns/:id/videos/:vid/export-multi-platform/download",
    asyncHandler(async (req: Request, res: Response) => {
      const cid = String(req.params.id || "");
      const vid = String(req.params.vid || "");
      const entries = resolveMultiPlatformZipEntries(cid, vid, appState.folderUtama);
      if (!entries.length) {
        kirimJson(res, 404, { error: "Hasil ekspor multi-platform belum tersedia." });
        return;
      }
      const cfg = loadCampaignConfig(cid, appState.folderUtama);
      const unit = listCampaignVideos(cid, appState.folderUtama, appState.folderOutput).find((v) => v.id === vid);
      const stem = buildDownloadVideoStem({
        projectName: cfg.nama_produk || cfg.title || cid,
        order: unit?.order || 1,
        rawTitle: unit?.title || vid,
        batchDate: cfg.created_at,
        fallbackId: vid,
      });
      const zipName = `${stem}_MultiPlatform.zip`;
      const zipCacheDir = path.join(campaignDir(cid, appState.folderUtama), "_bank_bahan", "_tmp");
      const zipPath = await ensureCachedZipStoreArchive(zipCacheDir, `multi_${vid}`, entries);
      kirimFileMedia(req, res, zipPath, zipName);
    })
  );

  const alignSrtSchema = z.object({
    audio_base64: z.string().min(32),
    audio_ext: z.enum(["wav", "mp3", "m4a"]).optional(),
    script_text: z.string().trim().min(1).max(80000),
    segments: z
      .array(
        z.object({
          spokenDialogue: z.string().optional(),
          roleLabel: z.string().optional(),
          visualDirection: z.string().optional(),
          overlayText: z.string().optional(),
          timeRange: z.string().optional(),
        })
      )
      .optional(),
    max_words_per_cue: z.coerce.number().min(3).max(12).optional(),
  });

  router.post(
    "/api/clipcut/align-srt",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(alignSrtSchema, req.body || {});
      const cleanB64 = body.audio_base64.replace(/^data:[^;]+;base64,/, "").trim();
      const audioBuf = Buffer.from(cleanB64, "base64");
      if (audioBuf.length < 64) {
        kirimJson(res, 400, { error: "Data audio terlalu kecil atau tidak valid." });
        return;
      }
      const aligned = await alignScriptAudioToSrt({
        audioBuffer: audioBuf,
        audioExt: body.audio_ext || "wav",
        scriptText: body.script_text,
        segments: body.segments,
        maxWordsPerCue: body.max_words_per_cue || 5,
      });
      kirimJson(res, 200, {
        ok: true,
        ...aligned,
      });
    })
  );

  const gagaswaraBlueprintSegmentSchema = z.object({
    segment_index: z.coerce.number().int().min(0),
    segment_name: z.string().trim().min(1).max(120),
    time_range: z.string().trim().max(80).optional(),
    spoken_dialogue: z.string().max(20000).default(""),
    visual_direction: z.string().max(4000).default(""),
    overlay_text: z.string().max(500).optional(),
    audio_note: z.string().max(2000).optional(),
    pillar: z.enum(["hook", "solusi_produk", "penjelasan_produk", "penutup"]).optional(),
    required_shot_type: z.enum(["wide", "medium", "close-up", "action"]).optional(),
    required_unboxing_stage: z.enum(["none", "sealed_package", "opening_process", "product_reveal", "full_unboxing_sequence"]).optional(),
    must_show_product: z.boolean().optional(),
    target_emotion: z.string().trim().max(60).optional(),
    target_energy: z.enum(["low", "medium", "high"]).optional(),
    target_duration_sec: z.coerce.number().min(0).max(600).nullable().optional(),
    target_duration_ratio: z.coerce.number().min(0).max(1).nullable().optional(),
  });

  const gagaswaraBlueprintSchema = z.object({
    version: z.literal(1).default(1),
    source_origin: z.enum(["gagaswara_affiliate", "gagaswara_creator", "manual"]).default("gagaswara_affiliate"),
    script_id: z.string().trim().max(160).optional(),
    script_order: z.coerce.number().int().min(1).max(999).optional(),
    script_title: z.string().trim().max(200),
    structure_id: z.string().trim().max(120).optional(),
    structure_name: z.string().trim().max(200).optional(),
    product_name: z.string().trim().max(200).optional(),
    product_category: z.string().trim().max(160).optional(),
    daftar_bukti: z.array(z.string().trim().max(200)).max(20).optional(),
    hook_overlay: z.string().trim().max(300).optional(),
    cta_text: z.string().trim().max(300).optional(),
    social_caption: z.string().trim().max(4000).optional(),
    hashtags: z.array(z.string().trim().max(80)).max(20).optional(),
    angle: z.string().trim().max(240).optional(),
    comment_starters: z.array(z.string().trim().max(500)).max(6).optional(),
    hook_type: z.string().trim().max(120).optional(),
    persona: z.string().trim().max(160).optional(),
    differentiator: z.string().trim().max(240).optional(),
    triggers: z.array(z.string().trim().max(80)).max(10).optional(),
    target_duration_sec: z.coerce.number().min(1).max(600).optional(),
    estimated_duration_sec: z.coerce.number().min(1).max(600).optional(),
    srt_method: z.enum(["gemini_audio_align", "ffmpeg_silence_align", "client_fallback", "unknown"]).optional(),
    vo_settings_snapshot: z
      .object({
        wpm_preset: z.string().max(40).optional(),
        speed_multiplier: z.coerce.number().min(0.5).max(2).optional(),
        voice_name: z.string().max(80).optional(),
        tone: z.string().max(80).optional(),
      })
      .optional(),
    segments: z.array(gagaswaraBlueprintSegmentSchema).max(30),
    cue_segment_map: z.array(z.coerce.number().int().min(0)).max(1000).optional(),
  });

  const importFromGagaswaraSchema = z.object({
    campaign_id: z.string().trim().optional(),
    gagaswara_project_id: z.string().trim().max(160).optional(),
    product_id: z.string().trim().max(160).optional(),
    project_id: z.string().trim().max(160).optional(),
    project_name: z.string().trim().max(160).optional(),
    wave_id: z.string().trim().max(160).optional(),
    wave_number: z.coerce.number().int().min(1).max(999).optional(),
    wave_code: z.string().trim().max(24).optional(),
    angle_tag: z.string().trim().max(40).optional(),
    source_origin: z.enum(["gagaswara_affiliate", "gagaswara_creator", "manual"]).optional(),
    campaign_title: z.string().trim().max(160).optional(),
    product_name: z.string().trim().max(160).optional(),
    product_category: z.string().trim().max(160).optional(),
    daftar_bukti: z.array(z.string().trim().max(200)).max(20).optional(),
    platform_target: z.enum(["universal", "tiktok", "shopee", "reels", "shorts"]).optional(),
    ritme_editing: z.enum(["santai", "standar", "cepat"]).optional(),
    gaya_edit: z
      .enum(["custom", "flash_promo", "review_jujur", "problem_solusi", "ugc_natural", "estetik_premium"])
      .optional(),
    cta_jenis: z.enum(["keranjang", "produk", "promo", "follow", "komentar"]).optional(),
    preset: z.string().trim().max(60).optional(),
    footage_mode: z.enum(["single_per_video", "multi_demo_detail"]).optional(),
    structure_id: z.string().trim().max(120).optional(),
    structure_name: z.string().trim().max(200).optional(),
    script_order: z.coerce.number().int().min(1).max(999).optional(),
    script_title: z.string().trim().min(1).max(160),
    script_text: z.string().trim().min(1).max(80000),
    srt_text: z.string().trim().max(120000).optional(),
    srt_method: z.enum(["gemini_audio_align", "ffmpeg_silence_align", "client_fallback", "unknown"]).optional(),
    audio_base64: z.string().optional(),
    audio_ext: z.enum(["wav", "mp3", "m4a"]).optional(),
    hook_overlay: z.string().trim().max(300).optional(),
    cta_text: z.string().trim().max(300).optional(),
    gagaswara_blueprint: gagaswaraBlueprintSchema.optional(),
    create_video_unit: z.boolean().optional(),
  });

  router.post(
    "/api/clipcut/import-from-gagaswara",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(importFromGagaswaraSchema, req.body || {});
      const existingList = listCampaigns(appState.folderUtama, false, appState.folderOutput);
      let targetCampaign = body.campaign_id
        ? existingList.find((c) => c.id === body.campaign_id)
        : undefined;

      if (!targetCampaign && body.gagaswara_project_id) {
        targetCampaign = findCampaignByGagaswaraProjectId(
          body.gagaswara_project_id,
          appState.folderUtama,
          appState.folderOutput
        );
      }

      const inferredFootageMode =
        body.footage_mode ??
        inferRecommendedFootageMode(
          [body.product_category, body.product_name, body.preset].filter(Boolean).join(" ")
        );

      if (!targetCampaign) {
        const title =
          body.campaign_title ||
          body.product_name ||
          `KataKlip - ${body.script_title.slice(0, 40)}`;
        targetCampaign = createCampaign(
          {
            title,
            nama_produk: body.product_name || title,
            hook_text_default: body.hook_overlay || "",
            cta_text_default: body.cta_text || "",
            ...(body.platform_target ? { platform_target: body.platform_target } : {}),
            ...(body.ritme_editing ? { ritme_editing: body.ritme_editing } : {}),
            ...(body.gaya_edit ? { gaya_edit: body.gaya_edit } : {}),
            ...(body.cta_jenis ? { cta_jenis: body.cta_jenis } : {}),
            ...(body.preset ? { preset: body.preset } : {}),
            footage_mode: inferredFootageMode,
            gagaswara_project_id: body.gagaswara_project_id,
            ...(body.product_id ? { product_id: body.product_id } : {}),
            ...(body.project_id ? { project_id: body.project_id } : {}),
            ...(body.project_name ? { project_name: body.project_name } : {}),
            ...(body.wave_id ? { wave_id: body.wave_id } : {}),
            ...(body.wave_number ? { wave_number: body.wave_number } : {}),
            ...(body.wave_code ? { wave_code: body.wave_code } : {}),
            source_origin: body.source_origin || "gagaswara_affiliate",
          },
          appState.folderUtama
        );
      } else if (
        body.campaign_title ||
        body.product_name ||
        body.hook_overlay ||
        body.cta_text ||
        body.gagaswara_project_id ||
        body.product_id ||
        body.project_id ||
        body.project_name ||
        body.wave_id ||
        body.wave_number ||
        body.wave_code ||
        body.platform_target ||
        body.ritme_editing ||
        body.gaya_edit ||
        body.cta_jenis ||
        body.preset ||
        !targetCampaign.footage_mode
      ) {
        targetCampaign = updateCampaign(
          targetCampaign.id,
          {
            ...(body.campaign_title ? { title: body.campaign_title } : {}),
            ...(body.product_name ? { nama_produk: body.product_name } : {}),
            ...(body.hook_overlay ? { hook_text_default: body.hook_overlay } : {}),
            ...(body.cta_text ? { cta_text_default: body.cta_text } : {}),
            ...(body.platform_target ? { platform_target: body.platform_target } : {}),
            ...(body.ritme_editing ? { ritme_editing: body.ritme_editing } : {}),
            ...(body.gaya_edit ? { gaya_edit: body.gaya_edit } : {}),
            ...(body.cta_jenis ? { cta_jenis: body.cta_jenis } : {}),
            ...(body.preset ? { preset: body.preset } : {}),
            ...(!targetCampaign.footage_mode ? { footage_mode: inferredFootageMode } : {}),
            ...(body.gagaswara_project_id
              ? { gagaswara_project_id: body.gagaswara_project_id }
              : {}),
            ...(body.product_id ? { product_id: body.product_id } : {}),
            ...(body.project_id ? { project_id: body.project_id } : {}),
            ...(body.project_name ? { project_name: body.project_name } : {}),
            ...(body.wave_id ? { wave_id: body.wave_id } : {}),
            ...(body.wave_number ? { wave_number: body.wave_number } : {}),
            ...(body.wave_code ? { wave_code: body.wave_code } : {}),
            ...(body.source_origin ? { source_origin: body.source_origin } : {}),
          },
          appState.folderUtama
        );
      }

      const cid = targetCampaign.id;
      const singleOrder = body.script_order || body.gagaswara_blueprint?.script_order || 1;
      const singleCode = formatScriptCode(singleOrder);
      const cleanSingleTitle = cleanConceptTitle(body.script_title);
      const consistentSingleTitle = formatConsistentScriptTitle({
        order: singleOrder,
        rawTitle: body.script_title,
      });
      const stem = `${singleCode}_${slugAman(cleanSingleTitle, "skrip").slice(0, 36)}_${Date.now().toString(36).slice(-4)}`;
      const hasSrt = Boolean(body.srt_text && body.srt_text.trim());
      const scriptFilename = hasSrt ? `${stem}.srt` : `${stem}.txt`;
      const scriptBody = hasSrt ? body.srt_text!.trim() : body.script_text;

      if (body.gagaswara_blueprint) {
        await withProjectLock(`camp:${cid}`, () =>
          saveGagaswaraBlueprintToBank({
            campaignId: cid,
            stem,
            blueprint: {
              ...body.gagaswara_blueprint!,
              script_order: singleOrder,
              script_title: consistentSingleTitle,
              ...(body.product_name && !body.gagaswara_blueprint!.product_name
                ? { product_name: body.product_name }
                : {}),
              ...(body.product_category && !body.gagaswara_blueprint!.product_category
                ? { product_category: body.product_category }
                : {}),
              ...(body.daftar_bukti?.length && !body.gagaswara_blueprint!.daftar_bukti?.length
                ? { daftar_bukti: body.daftar_bukti }
                : {}),
            },
            wsRoot: appState.folderUtama,
          })
        );
      }

      const scriptUpload = await withProjectLock(`camp:${cid}`, () =>
        uploadToBankBahan({
          campaignId: cid,
          bucket: "vo",
          originalName: scriptFilename,
          buffer: Buffer.from(scriptBody, "utf8"),
          wsRoot: appState.folderUtama,
          skipDuplicate: true,
        })
      );

      let voEntry = null;
      if (body.audio_base64 && body.audio_base64.trim()) {
        const cleanB64 = body.audio_base64.replace(/^data:[^;]+;base64,/, "").trim();
        const audioBuf = Buffer.from(cleanB64, "base64");
        if (audioBuf.length >= 64) {
          const ext = body.audio_ext || "wav";
          const voFilename = `${stem}.${ext}`;
          const voUpload = await withProjectLock(`camp:${cid}`, () =>
            uploadToBankBahan({
              campaignId: cid,
              bucket: "vo",
              originalName: voFilename,
              buffer: audioBuf,
              wsRoot: appState.folderUtama,
              skipDuplicate: true,
            })
          );
          voEntry = voUpload.entry || null;
        }
      }

      let videoUnit = null;
      if (body.create_video_unit && voEntry?.id) {
        videoUnit = await withProjectLock(`camp:${cid}`, () =>
          createVideoUnitFromEntries(
            {
              campaignId: cid,
              title: consistentSingleTitle,
              voEntryId: voEntry!.id,
              notes: body.hook_overlay ? `Hook Overlay: ${body.hook_overlay}` : "",
            },
            appState.folderUtama,
            appState.folderOutput
          )
        );
      }

      saveSession({ last_campaign_id: cid }, appState.folderUtama);
      const refreshedSummary = summarizeCampaign(cid, appState.folderUtama, appState.folderOutput);

      kirimJson(res, 200, {
        ok: true,
        campaign_id: cid,
        campaign_title: refreshedSummary.title,
        campaign_summary: refreshedSummary,
        script_filename: scriptUpload.filename,
        has_srt: hasSrt,
        vo_entry: voEntry,
        video_unit: videoUnit,
      });
    })
  );

  const importBatchFromGagaswaraSchema = z.object({
    campaign_id: z.string().trim().optional(),
    gagaswara_project_id: z.string().trim().max(160).optional(),
    product_id: z.string().trim().max(160).optional(),
    project_id: z.string().trim().max(160).optional(),
    project_name: z.string().trim().max(160).optional(),
    wave_id: z.string().trim().max(160).optional(),
    wave_number: z.coerce.number().int().min(1).max(999).optional(),
    wave_code: z.string().trim().max(24).optional(),
    source_origin: z.enum(["gagaswara_affiliate", "gagaswara_creator", "manual"]).optional(),
    campaign_title: z.string().trim().max(160).optional(),
    product_name: z.string().trim().max(160).optional(),
    product_category: z.string().trim().max(160).optional(),
    daftar_bukti: z.array(z.string().trim().max(200)).max(20).optional(),
    platform_target: z.enum(["universal", "tiktok", "shopee", "reels", "shorts"]).optional(),
    ritme_editing: z.enum(["santai", "standar", "cepat"]).optional(),
    gaya_edit: z
      .enum(["custom", "flash_promo", "review_jujur", "problem_solusi", "ugc_natural", "estetik_premium"])
      .optional(),
    cta_jenis: z.enum(["keranjang", "produk", "promo", "follow", "komentar"]).optional(),
    preset: z.string().trim().max(60).optional(),
    footage_mode: z.enum(["single_per_video", "multi_demo_detail"]).optional(),
    hook_overlay: z.string().trim().max(300).optional(),
    cta_text: z.string().trim().max(300).optional(),
    replace_unconsumed: z.boolean().optional(),
    items: z
      .array(
        z.object({
          script_id: z.string().trim().max(160).optional(),
          script_order: z.coerce.number().int().min(1).max(999).optional(),
          script_title: z.string().trim().min(1).max(160),
          script_text: z.string().trim().min(1).max(80000),
          srt_text: z.string().trim().max(120000).optional(),
          srt_method: z.enum(["gemini_audio_align", "ffmpeg_silence_align", "client_fallback", "unknown"]).optional(),
          audio_base64: z.string().optional(),
          audio_ext: z.enum(["wav", "mp3", "m4a"]).optional(),
          hook_overlay: z.string().trim().max(300).optional(),
          cta_text: z.string().trim().max(300).optional(),
          structure_id: z.string().trim().max(120).optional(),
          structure_name: z.string().trim().max(200).optional(),
          gagaswara_blueprint: gagaswaraBlueprintSchema.optional(),
        })
      )
      .min(1)
      .max(50),
  });

  router.post(
    "/api/clipcut/import-batch-from-gagaswara",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(importBatchFromGagaswaraSchema, req.body || {});
      const existingList = listCampaigns(appState.folderUtama, false, appState.folderOutput);
      let targetCampaign = body.campaign_id
        ? existingList.find((c) => c.id === body.campaign_id)
        : undefined;
      let createdCampaign = false;

      if (!targetCampaign && body.gagaswara_project_id) {
        targetCampaign = findCampaignByGagaswaraProjectId(
          body.gagaswara_project_id,
          appState.folderUtama,
          appState.folderOutput
        );
      }

      const inferredBatchFootageMode =
        body.footage_mode ??
        inferRecommendedFootageMode(
          [body.product_category, body.product_name, body.preset].filter(Boolean).join(" ")
        );

      if (!targetCampaign) {
        const title =
          body.campaign_title ||
          body.product_name ||
          `KataKlip (${body.items.length} Skrip)`;
        targetCampaign = createCampaign(
          {
            title,
            nama_produk: body.product_name || title,
            hook_text_default: body.hook_overlay || body.items[0]?.hook_overlay || "",
            cta_text_default: body.cta_text || body.items[0]?.cta_text || "",
            ...(body.platform_target ? { platform_target: body.platform_target } : {}),
            ...(body.ritme_editing ? { ritme_editing: body.ritme_editing } : {}),
            ...(body.gaya_edit ? { gaya_edit: body.gaya_edit } : {}),
            ...(body.cta_jenis ? { cta_jenis: body.cta_jenis } : {}),
            ...(body.preset ? { preset: body.preset } : {}),
            footage_mode: inferredBatchFootageMode,
            gagaswara_project_id: body.gagaswara_project_id,
            ...(body.product_id ? { product_id: body.product_id } : {}),
            ...(body.project_id ? { project_id: body.project_id } : {}),
            ...(body.project_name ? { project_name: body.project_name } : {}),
            ...(body.wave_id ? { wave_id: body.wave_id } : {}),
            ...(body.wave_number ? { wave_number: body.wave_number } : {}),
            ...(body.wave_code ? { wave_code: body.wave_code } : {}),
            source_origin: body.source_origin || "gagaswara_affiliate",
          },
          appState.folderUtama
        );
        createdCampaign = true;
      } else if (
        body.campaign_title ||
        body.product_name ||
        body.hook_overlay ||
        body.cta_text ||
        body.gagaswara_project_id ||
        body.product_id ||
        body.project_id ||
        body.project_name ||
        body.wave_id ||
        body.wave_number ||
        body.wave_code ||
        body.platform_target ||
        body.ritme_editing ||
        body.gaya_edit ||
        body.cta_jenis ||
        body.preset ||
        !targetCampaign.footage_mode
      ) {
        targetCampaign = updateCampaign(
          targetCampaign.id,
          {
            ...(body.campaign_title ? { title: body.campaign_title } : {}),
            ...(body.product_name ? { nama_produk: body.product_name } : {}),
            ...(body.hook_overlay ? { hook_text_default: body.hook_overlay } : {}),
            ...(body.cta_text ? { cta_text_default: body.cta_text } : {}),
            ...(body.platform_target ? { platform_target: body.platform_target } : {}),
            ...(body.ritme_editing ? { ritme_editing: body.ritme_editing } : {}),
            ...(body.gaya_edit ? { gaya_edit: body.gaya_edit } : {}),
            ...(body.cta_jenis ? { cta_jenis: body.cta_jenis } : {}),
            ...(body.preset ? { preset: body.preset } : {}),
            ...(!targetCampaign.footage_mode ? { footage_mode: inferredBatchFootageMode } : {}),
            ...(body.gagaswara_project_id
              ? { gagaswara_project_id: body.gagaswara_project_id }
              : {}),
            ...(body.product_id ? { product_id: body.product_id } : {}),
            ...(body.project_id ? { project_id: body.project_id } : {}),
            ...(body.project_name ? { project_name: body.project_name } : {}),
            ...(body.wave_id ? { wave_id: body.wave_id } : {}),
            ...(body.wave_number ? { wave_number: body.wave_number } : {}),
            ...(body.wave_code ? { wave_code: body.wave_code } : {}),
            ...(body.source_origin ? { source_origin: body.source_origin } : {}),
          },
          appState.folderUtama
        );
      }

      const cid = targetCampaign.id;
      const normalizeTextForMatch = (txt: string) =>
        String(txt || '')
          .replace(/\r\n/g, '\n')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();

      const preservedByItemIndex = new Map<
        number,
        {
          vo_filename: string;
          vo_entry_id: string;
          script_filename: string;
          has_srt: boolean;
        }
      >();

      if (body.replace_unconsumed) {
        await withProjectLock(`camp:${cid}`, () => {
          const ledger = loadLedger(cid, appState.folderUtama);
          const availableVos = ledger.entries.filter(
            (e) => e.bucket === "vo" && e.status === "available"
          );
          const voDir = path.join(campaignDir(cid, appState.folderUtama), "_bank_bahan", "vo");
          const usedEntryIds = new Set<string>();

          for (let i = 0; i < body.items.length; i++) {
            const item = body.items[i];
            if (item.audio_base64 && item.audio_base64.trim()) continue;
            const normItemText = normalizeTextForMatch(item.script_text);

            const match = availableVos.find((entry) => {
              if (usedEntryIds.has(entry.id)) return false;
              let bp: any = null;
              if (entry.blueprint_file) {
                const bpPath = path.join(voDir, path.basename(entry.blueprint_file));
                if (fs.existsSync(bpPath)) {
                  try {
                    bp = JSON.parse(fs.readFileSync(bpPath, "utf8"));
                  } catch {
                    bp = null;
                  }
                }
              }
              const idMatched = Boolean(
                item.script_id && bp?.script_id && bp.script_id === item.script_id
              );
              const titleMatched = Boolean(
                !item.script_id &&
                  bp?.script_title &&
                  normalizeTextForMatch(bp.script_title) ===
                    normalizeTextForMatch(item.script_title)
              );
              if (!idMatched && !titleMatched) return false;

              if (Array.isArray(bp?.segments) && bp.segments.length > 0) {
                const bpText = normalizeTextForMatch(
                  bp.segments.map((s: any) => s?.spoken_dialogue || "").join(" ")
                );
                if (bpText && normItemText && bpText !== normItemText) {
                  return false;
                }
              }
              return true;
            });

            if (match) {
              usedEntryIds.add(match.id);
              preservedByItemIndex.set(i, {
                vo_filename: match.filename,
                vo_entry_id: match.id,
                script_filename: match.script_file || "",
                has_srt: Boolean(
                  match.script_file && match.script_file.toLowerCase().endsWith(".srt")
                ),
              });
            }
          }

          for (const entry of availableVos) {
            if (usedEntryIds.has(entry.id)) continue;
            try {
              if (entry.script_file) {
                const sp = path.join(voDir, path.basename(entry.script_file));
                if (fs.existsSync(sp)) fs.unlinkSync(sp);
              }
              if (entry.blueprint_file) {
                const bp = path.join(voDir, path.basename(entry.blueprint_file));
                if (fs.existsSync(bp)) fs.unlinkSync(bp);
              }
              deleteBankBahanAsset(cid, entry.id, "vo", appState.folderUtama);
            } catch {
              // ignore individual cleanup issues
            }
          }
          // Also remove orphaned unconsumed script/blueprint files left without a VO audio entry
          const refreshedLedger = loadLedger(cid, appState.folderUtama);
          const keepFiles = new Set<string>();
          for (const entry of refreshedLedger.entries) {
            if (entry.bucket === "vo") {
              if (entry.filename) keepFiles.add(path.basename(entry.filename));
              if (entry.script_file) keepFiles.add(path.basename(entry.script_file));
              if (entry.blueprint_file) keepFiles.add(path.basename(entry.blueprint_file));
            }
          }
          if (fs.existsSync(voDir)) {
            for (const fname of fs.readdirSync(voDir)) {
              const lower = fname.toLowerCase();
              const isScriptOrBlueprint =
                lower.endsWith(".txt") || lower.endsWith(".srt") || lower.endsWith(".blueprint.json");
              if (isScriptOrBlueprint && !keepFiles.has(fname)) {
                try {
                  fs.unlinkSync(path.join(voDir, fname));
                } catch {
                  // ignore
                }
              }
            }
          }
        });
      }

      const importedItems: Array<{
        script_title: string;
        script_filename: string;
        has_srt: boolean;
        vo_filename: string | null;
        vo_entry_id: string | null;
        skipped_duplicate: boolean;
      }> = [];

      const batchTag = Date.now().toString(36).slice(-4);
      for (let i = 0; i < body.items.length; i++) {
        const item = body.items[i];
        const itemOrder = item.script_order || item.gagaswara_blueprint?.script_order || (i + 1);
        const cleanConcept = cleanConceptTitle(item.script_title);
        const consistentTitle = formatConsistentScriptTitle({
          order: itemOrder,
          rawTitle: item.script_title,
        });
        const preserved = preservedByItemIndex.get(i);
        if (preserved) {
          importedItems.push({
            script_title: consistentTitle,
            script_filename: preserved.script_filename,
            has_srt: preserved.has_srt,
            vo_filename: preserved.vo_filename,
            vo_entry_id: preserved.vo_entry_id,
            skipped_duplicate: true,
          });
          continue;
        }

        const idxPrefix = formatScriptCode(itemOrder);
        const stem = `${idxPrefix}_${slugAman(cleanConcept, "skrip").slice(0, 36)}_${batchTag}`;
        const hasSrt = Boolean(item.srt_text && item.srt_text.trim());
        const scriptFilename = hasSrt ? `${stem}.srt` : `${stem}.txt`;
        const scriptContent = hasSrt ? item.srt_text!.trim() : item.script_text;

        if (item.gagaswara_blueprint) {
          await withProjectLock(`camp:${cid}`, () =>
            saveGagaswaraBlueprintToBank({
              campaignId: cid,
              stem,
              blueprint: {
                ...item.gagaswara_blueprint!,
                script_order: itemOrder,
                script_title: consistentTitle,
                ...(body.product_name && !item.gagaswara_blueprint!.product_name
                  ? { product_name: body.product_name }
                  : {}),
                ...(body.product_category && !item.gagaswara_blueprint!.product_category
                  ? { product_category: body.product_category }
                  : {}),
                ...(body.daftar_bukti?.length && !item.gagaswara_blueprint!.daftar_bukti?.length
                  ? { daftar_bukti: body.daftar_bukti }
                  : {}),
              },
              wsRoot: appState.folderUtama,
            })
          );
        }

        const scriptUpload = await withProjectLock(`camp:${cid}`, () =>
          uploadToBankBahan({
            campaignId: cid,
            bucket: "vo",
            originalName: scriptFilename,
            buffer: Buffer.from(scriptContent, "utf8"),
            wsRoot: appState.folderUtama,
            skipDuplicate: true,
          })
        );

        let voFilename: string | null = null;
        let voEntryId: string | null = null;
        let skippedDuplicate = false;

        if (item.audio_base64 && item.audio_base64.trim()) {
          const cleanB64 = item.audio_base64.replace(/^data:[^;]+;base64,/, "").trim();
          const audioBuf = Buffer.from(cleanB64, "base64");
          if (audioBuf.length >= 64) {
            const ext = item.audio_ext || "wav";
            const candidateVoName = `${stem}.${ext}`;
            const voUpload = await withProjectLock(`camp:${cid}`, () =>
              uploadToBankBahan({
                campaignId: cid,
                bucket: "vo",
                originalName: candidateVoName,
                buffer: audioBuf,
                wsRoot: appState.folderUtama,
                skipDuplicate: true,
              })
            );
            voFilename = voUpload.filename || candidateVoName;
            voEntryId = voUpload.entry?.id || null;
            skippedDuplicate = Boolean(voUpload.skipped_duplicate);
          }
        }

        importedItems.push({
          script_title: consistentTitle,
          script_filename: scriptUpload.filename,
          has_srt: hasSrt,
          vo_filename: voFilename,
          vo_entry_id: voEntryId,
          skipped_duplicate: skippedDuplicate,
        });
      }

      saveSession({ last_campaign_id: cid }, appState.folderUtama);
      const refreshedSummary = summarizeCampaign(cid, appState.folderUtama, appState.folderOutput);

      kirimJson(res, 200, {
        ok: true,
        campaign_id: cid,
        campaign_title: refreshedSummary.title,
        campaign_summary: refreshedSummary,
        created_campaign: createdCampaign,
        imported_count: importedItems.length,
        items: importedItems,
      });
    })
  );

  return router;
}
