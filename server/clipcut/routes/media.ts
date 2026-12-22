import { Router, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  EKSTENSI_AUDIO,
  EKSTENSI_SKRIP,
  EKSTENSI_VIDEO,
  EKSTENSI_VIDEO_MASUK,
  buatKonfigurasiDefault,
  terapkanOverride,
  terapkanPresetKualitas,
  terapkanPresetRitme,
} from "../config.ts";
import {
  daftarKandidatSlot,
  eksporFinal,
  eksporPreviewCepat,
  gantiKlipSlot,
  hapusSlot,
  kunciSlot,
  perbaruiOverlayRencana,
  pindahSlot,
  pisahSlot,
  pulihkanSnapshotRencana,
  rehitungTimelineSlot,
  ubahFramingSlot,
  ubahMulaiDanDurasiSlot,
  validasiSinkronDanAlur,
} from "../edl.ts";
import {
  ambilThumbnailSlot,
  cleanupWebThumbCache,
  durasiFile,
  ensureRenderableVideoFile,
  getSourceProxyPathIfReady,
  jadwalkanProxyVideoProyek,
  rapikanAudioVoOtomatis,
} from "../ffmpeg.ts";
import {
  computeFileContentSha256,
  normalizeCanonicalSceneClass,
  registerKnownFileSha256,
  saveSceneClassOverride,
  type SceneDiscardReason,
} from "../utils/content_cache.ts";
import { resolveProductSharedCacheDir } from "../pipeline.ts";
import { analisisNarasi, type TranskripMeta } from "../narration.ts";
import { jalankanPipeline, recordManualSwapFeedback } from "../pipeline.ts";
import {
  bacaSkripNarasi,
  bersihkanNamaFile,
  cariFileMedia,
  muatInfoProyek,
  muatRencana,
  pathOutputProyek,
  selesaikanAudio,
  simpanRencana,
  terapkanPresetProyek,
} from "../project.ts";
import {
  getStudioSettings,
  listCampaignVideos,
  markProyekKeyConsumed,
  pulihkanMediaFolderVideo,
  resolveVideoOutputPath,
  syncEditorMediaToCampaignVideo,
} from "../studio_manager.ts";
import type { AssetBucket, Rencana } from "../types.ts";
import {
  assertPathInside,
  atomicWriteFileSync,
  streamRequestToTempFile,
} from "../utils/fs_safe.ts";
import {
  abortChunkUploadSession,
  assembleChunkSessionToFile,
  chunkPartPath,
  getChunkUploadSession,
  initChunkUploadSession,
  MAX_CHUNK_BYTES,
} from "../utils/chunked_upload.ts";
import {
  AppError,
  asyncHandler,
  getQueryString,
  kirimJson,
  parseWithSchema,
} from "../utils/http.ts";
import {
  appState,
  kirimFileMedia,
  liveTaskProgress,
  lockKeyForProyek,
  muatProyekRencana,
  ringkasanMediaProyek,
  selesaikanProyek,
  setLiveProgress,
  withProjectLock,
} from "../app_state.ts";

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

const deleteMediaSchema = z.object({
  proyek: z.string().min(1),
  nama: z.string().min(1),
});

const skripSchema = z.object({
  proyek: z.string().min(1),
  teks: z.string().default(""),
});

const analisisSchema = z.object({
  proyek: z.string().min(1),
  ekspor_otomatis: z.boolean().optional(),
  mesin_perencana: z.enum(["lama", "baru"]).optional(),
});

const slotGantiSchema = z.object({
  proyek: z.string().min(1),
  slot_indeks: z.coerce.number().int().min(0),
  video_id: z.coerce.number().int().min(0),
  sumber_mulai: z.coerce.number().min(0),
  sumber_durasi: z.coerce.number().positive().nullable().optional(),
  alasan: z.string().nullable().optional(),
  clause_text: z.string().nullable().optional(),
  peran_alur: z.string().nullable().optional(),
  rejected_video_id: z.coerce.number().int().min(0).nullable().optional(),
  rejected_video_file: z.string().nullable().optional(),
  rejected_event_label: z.string().nullable().optional(),
  preferred_video_file: z.string().nullable().optional(),
  preferred_tags: z.array(z.string()).nullable().optional(),
  preferred_shot_type: z.string().nullable().optional(),
  anchor_type: z.string().nullable().optional(),
  segmen_nama: z.string().nullable().optional(),
  segmen_subtype: z.string().nullable().optional(),
  struktur_nama: z.string().nullable().optional(),
  preferred_parts: z.array(z.string()).nullable().optional(),
  preferred_actions: z.array(z.string()).nullable().optional(),
  rejected_parts: z.array(z.string()).nullable().optional(),
  rejected_actions: z.array(z.string()).nullable().optional(),
  rejected_tags: z.array(z.string()).nullable().optional(),
  rejected_shot_type: z.string().nullable().optional(),
});

const slotWaktuSchema = z.object({
  proyek: z.string().min(1),
  slot_indeks: z.coerce.number().int().min(0),
  sumber_mulai: z.coerce.number().min(0).nullable().optional(),
  durasi: z.coerce.number().positive().nullable().optional(),
  peran_alur: z.string().trim().max(120).nullable().optional(),
  boomerang: z.boolean().nullable().optional(),
});

const slotPindahSchema = z.object({
  proyek: z.string().min(1),
  dari_indeks: z.coerce.number().int().min(0),
  ke_indeks: z.coerce.number().int().min(0),
});

const slotHapusSchema = z.object({
  proyek: z.string().min(1),
  slot_indeks: z.coerce.number().int().min(0),
});

const slotKunciSchema = z.object({
  proyek: z.string().min(1),
  slot_indeks: z.coerce.number().int().min(0),
  terkunci: z.boolean().optional(),
});

const slotFramingSchema = z.object({
  proyek: z.string().min(1),
  slot_indeks: z.coerce.number().int().min(0),
  manual_zoom: z.coerce.number().min(0.4).max(2.5),
  manual_pan_x: z.coerce.number().min(-0.4).max(1.4).default(0.5),
  manual_pan_y: z.coerce.number().min(-0.4).max(1.4).default(0.5),
});

const slotPisahSchema = z.object({
  proyek: z.string().min(1),
  slot_indeks: z.coerce.number().int().min(0),
  titik_detik_lokal: z.coerce.number().min(0).nullable().optional(),
});

const rencanaRestoreSchema = z.object({
  proyek: z.string().min(1),
  slot: z.array(z.any()).min(1),
  produk: z.record(z.string(), z.any()).optional(),
  pengaturan: z.record(z.string(), z.any()).optional(),
  overlay: z.record(z.string(), z.any()).optional(),
});

const overlaySchema = z.object({
  proyek: z.string().min(1),
  hook_text: z.string().nullable().optional(),
  cta_text: z.string().nullable().optional(),
  cta_alasan: z.string().nullable().optional(),
  cta_alasan_aktif: z.boolean().optional(),
  strategi_cta: z.any().optional(),
  cta_gaya_visual: z.any().optional(),
  cta_jenis: z.any().optional(),
  cta_posisi: z.any().optional(),
  cta_warna_tema: z.any().optional(),
  cta_ikon: z.any().optional(),
  cta_animasi: z.any().optional(),
  cta_sfx_preset: z.any().optional(),
  platform_target: z.any().optional(),
  hook_aktif: z.boolean().optional(),
  cta_aktif: z.boolean().optional(),
  subtitle_aktif: z.boolean().optional(),
  subtitle_ukuran_font: z.coerce.number().optional(),
  subtitle_posisi: z.any().optional(),
  font_gaya: z.any().optional(),
  watermark_text: z.string().optional(),
  watermark_posisi: z.any().optional(),
  bgm_aktif: z.boolean().optional(),
  bgm_volume: z.coerce.number().optional(),
  bgm_file: z.string().nullable().optional(),
  sfx_aktif: z.boolean().optional(),
  progress_bar_aktif: z.boolean().optional(),
  proof_callout_aktif: z.boolean().optional(),
  hook_warna_tekanan: z.any().optional(),
  hook_animasi_mode: z.any().optional(),
  hook_gaya_teks: z.any().optional(),
  hook_posisi: z.any().optional(),
  hook_pos_x: z.coerce.number().nullable().optional(),
  hook_pos_y: z.coerce.number().nullable().optional(),
  hook_scale: z.coerce.number().nullable().optional(),
  cta_pos_x: z.coerce.number().nullable().optional(),
  cta_pos_y: z.coerce.number().nullable().optional(),
  cta_scale: z.coerce.number().nullable().optional(),
  subtitle_pos_x: z.coerce.number().nullable().optional(),
  subtitle_pos_y: z.coerce.number().nullable().optional(),
  strategi_hook: z.any().optional(),
  mode_bingkai: z.any().optional(),
  gaya_edit: z.any().optional(),
  profil_warna: z.any().optional(),
  transisi_gaya: z.any().optional(),
  motion_preset: z.any().optional(),
  efek_vignette: z.boolean().optional(),
  vo_mastering: z.boolean().optional(),
  promo_badge_text: z.string().nullable().optional(),
  variasi_anti_duplikat: z.boolean().optional(),
  seamless_loop: z.boolean().optional(),
  subtitle_highlight_bukti: z.boolean().optional(),
  efek_layout_bukti: z.any().optional(),
  efek_spotlight_bukti: z.boolean().optional(),
  auto_trim_edge_blur: z.boolean().optional(),
});

const proyekBodySchema = z.object({
  proyek: z.string().min(1),
});

export function createRawMediaUploadRouter(): Router {
  const router = Router();

  router.post(
    "/api/clipcut/media/upload",
    asyncHandler(async (req: Request, res: Response) => {
      const proyekQ = getQueryString(req.query.proyek);
      const jenis = (getQueryString(req.query.jenis) || "video").toLowerCase();
      const namaRaw = getQueryString(req.query.nama) || "upload.bin";
      let namaAman = bersihkanNamaFile(namaRaw, "upload.bin");
      const ext = path.extname(namaAman.toLowerCase());

      if (jenis === "audio" && !EKSTENSI_AUDIO.has(ext)) {
        throw new AppError(`Ekstensi audio tidak didukung: ${ext}`, 400);
      }
      if (jenis === "video" && !EKSTENSI_VIDEO.has(ext) && !EKSTENSI_VIDEO_MASUK.has(ext)) {
        throw new AppError(`Ekstensi video tidak didukung: ${ext}`, 400);
      }
      if (jenis === "skrip") {
        if (!EKSTENSI_SKRIP.has(ext)) {
          throw new AppError(`Ekstensi skrip tidak didukung: ${ext}`, 400);
        }
        if (ext === ".txt") {
          namaAman = "skrip.txt";
        }
      }

      const bucketHintRaw = (getQueryString(req.query.bucket) || "").toLowerCase();
      const bucketHint: AssetBucket | undefined =
        bucketHintRaw === "detail" || bucketHintRaw === "demo" || bucketHintRaw === "umum"
          ? bucketHintRaw
          : undefined;

      const { folder, proyekKey } = selesaikanProyek(proyekQ);
      const tujuan = assertPathInside(path.join(folder, namaAman), folder, "Berkas unggahan");
      const tmpDest = path.join(
        folder,
        `.upload_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.tmp`
      );

      const streamed = await streamRequestToTempFile(req, tmpDest, MAX_UPLOAD_BYTES);

      let finalUploadedName = namaAman;
      try {
        await withProjectLock(lockKeyForProyek(proyekKey), async () => {
          fs.renameSync(streamed.tempPath, tujuan);
          try {
            if (proyekKey.startsWith("c:")) {
              const syncedName = await syncEditorMediaToCampaignVideo({
                proyekKey,
                action: "upload",
                filename: namaAman,
                bucketHint,
                hash: streamed.sha256,
                sizeBytes: streamed.sizeBytes,
                wsRoot: appState.folderUtama,
              });
              if (syncedName) finalUploadedName = syncedName;
          } else if (jenis === "video") {
              registerKnownFileSha256(tujuan, streamed.sha256);
              const norm = await ensureRenderableVideoFile(tujuan, {
                stripAudio: true,
                fastUpload: true,
              });
              finalUploadedName = path.basename(norm.finalPath);
              registerKnownFileSha256(norm.finalPath, streamed.sha256);
              jadwalkanProxyVideoProyek([norm.finalPath], folder);
            }
          } catch (err) {
            if (fs.existsSync(tujuan)) fs.unlinkSync(tujuan);
            throw err;
          }
        });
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

      kirimJson(res, 200, { ok: true, file: finalUploadedName, ukuran: streamed.sizeBytes });
    })
  );

  router.post(
    "/api/clipcut/media/scene-class-override",
    asyncHandler(async (req: Request, res: Response) => {
      const proyekQ = getQueryString(req.query.proyek);
      const { folder } = selesaikanProyek(proyekQ);
      const body = z
        .object({
          video_path: z.string().min(1),
          source_sha256: z.string().optional(),
          start_sec: z.number().min(0),
          end_sec: z.number().min(0),
          scene_class: z.string().min(1),
          discard_reason: z.string().optional(),
          note: z.string().optional(),
        })
        .parse(req.body || {});
      const canonical = normalizeCanonicalSceneClass(body.scene_class);
      if (!canonical) {
        throw new AppError(`Kelas adegan tidak valid: ${body.scene_class}`, 400);
      }
      const cacheDir = resolveProductSharedCacheDir(folder);
      const sha256 =
        (body.source_sha256 && /^[0-9a-f]{64}$/i.test(body.source_sha256.trim())
          ? body.source_sha256.trim().toLowerCase()
          : null) ||
        (fs.existsSync(body.video_path)
          ? computeFileContentSha256(body.video_path, cacheDir)
          : "");
      if (!sha256) {
        throw new AppError("Tidak dapat mengidentifikasi hash SHA-256 sumber video.", 400);
      }
      const saved = saveSceneClassOverride(cacheDir, {
        sha256,
        start_sec: body.start_sec,
        end_sec: Math.max(body.start_sec + 0.2, body.end_sec),
        scene_class: canonical,
        discard_reason: (body.discard_reason as SceneDiscardReason | undefined) || null,
        note: body.note,
      });
      kirimJson(res, 200, { ok: true, override: saved });
    })
  );

  router.post(
    "/api/clipcut/media/upload/chunk",
    asyncHandler(async (req: Request, res: Response) => {
      const uploadId = getQueryString(req.query.upload_id) || "";
      const proyekQ = getQueryString(req.query.proyek);
      const { proyekKey } = selesaikanProyek(proyekQ);
      const idxRaw = Number(getQueryString(req.query.index));
      const { sessionDir, meta } = getChunkUploadSession(
        appState.folderUtama,
        uploadId,
        `media:${proyekKey}`
      );
      if (!Number.isInteger(idxRaw) || idxRaw < 0 || idxRaw >= meta.totalChunks) {
        throw new Error(`Indeks potongan unggahan tidak valid (${idxRaw}).`);
      }
      const targetPart = chunkPartPath(sessionDir, idxRaw);
      const tmpPart = `${targetPart}.${Date.now()}.part`;
      const streamed = await streamRequestToTempFile(req, tmpPart, MAX_CHUNK_BYTES);
      fs.renameSync(streamed.tempPath, targetPart);
      kirimJson(res, 200, { ok: true, index: idxRaw, received_bytes: streamed.sizeBytes });
    })
  );

  return router;
}

export function createEditorMediaRouter(): Router {
  const router = Router();

  router.get(
    "/api/clipcut/rencana",
    asyncHandler(async (req: Request, res: Response) => {
      const proyekQ = getQueryString(req.query.proyek);
      const payload = await withProjectLock(lockKeyForProyek(proyekQ), async () => {
        const { nama, folder, proyekKey, campaignId, videoId } = selesaikanProyek(proyekQ);
        if (proyekKey.startsWith("c:") && (!fs.existsSync(path.join(folder, "rencana.json")) || !cariFileMedia(folder).video.length)) {
          await pulihkanMediaFolderVideo(folder, appState.folderUtama);
        }
        const media = await ringkasanMediaProyek(folder);
        let hasOutput: boolean;
        let outputFile: string | null;
        if (campaignId && videoId) {
          const unit = listCampaignVideos(
            campaignId,
            appState.folderUtama,
            appState.folderOutput
          ).find((v) => v.id === videoId);
          hasOutput = Boolean(unit?.has_output);
          outputFile = unit?.output_file || null;
        } else {
          const pOut = pathOutputProyek(nama, folder, appState.folderOutput, null, null);
          const pLokal = path.join(folder, `hasil_${nama}.mp4`);
          const found = fs.existsSync(pOut) ? pOut : fs.existsSync(pLokal) ? pLokal : null;
          hasOutput = Boolean(found);
          outputFile = found ? path.basename(found) : null;
        }
        const rencanaPath = path.join(folder, "rencana.json");
        if (!fs.existsSync(rencanaPath)) {
          return {
            proyek: nama,
            has_rencana: false,
            has_output: hasOutput,
            output_file: outputFile,
            media,
            rencana: null,
            validasi: null,
          };
        }
        try {
          const rencana = muatRencana(rencanaPath);
          return {
            proyek: nama,
            has_rencana: true,
            has_output: hasOutput,
            output_file: outputFile,
            media,
            rencana,
            validasi: validasiSinkronDanAlur(rencana),
          };
        } catch (err: any) {
          return {
            proyek: nama,
            has_rencana: false,
            has_output: hasOutput,
            output_file: outputFile,
            media,
            rencana: null,
            validasi: null,
            rencana_usang_error: String(err?.message || err),
          };
        }
      });
      kirimJson(res, 200, payload);
    })
  );

  router.get(
    "/api/clipcut/kandidat",
    asyncHandler(async (req: Request, res: Response) => {
      const proyekQ = getQueryString(req.query.proyek);
      const slotI = parseInt(getQueryString(req.query.slot) || "0", 10);
      const payload = await withProjectLock(lockKeyForProyek(proyekQ), () => {
        const { rencana } = muatProyekRencana(proyekQ);
        const result = daftarKandidatSlot(rencana, slotI);
        try {
          const resolved = selesaikanProyek(proyekQ);
          if (resolved.campaignId) {
            const siblings = listCampaignVideos(resolved.campaignId, appState.folderUtama);
            const usedBySibling = new Map<string, string>();
            for (const sib of siblings) {
              if (sib.id === resolved.videoId) continue;
              const allFiles = [
                ...(sib.detail_files || []),
                ...(sib.demo_files || []),
                ...(sib.umum_files || []),
              ];
              for (const fn of allFiles) {
                const key = String(fn || "").trim().toLowerCase();
                if (key && !usedBySibling.has(key)) {
                  usedBySibling.set(key, sib.title || sib.id);
                }
              }
            }
            if (usedBySibling.size > 0) {
              const annotateAndSort = <T extends { video_file: string; dipakai_skrip_lain?: string | null }>(
                list: T[]
              ): T[] =>
                list
                  .map((item) => ({
                    ...item,
                    dipakai_skrip_lain:
                      usedBySibling.get(String(item.video_file || "").trim().toLowerCase()) || null,
                  }))
                  .sort((a, b) => {
                    const aUsed = a.dipakai_skrip_lain ? 1 : 0;
                    const bUsed = b.dipakai_skrip_lain ? 1 : 0;
                    return aUsed - bUsed;
                  });
              result.alternatif = annotateAndSort(result.alternatif);
              result.semua_kandidat = annotateAndSort(result.semua_kandidat);
            }
          }
        } catch {
          // ignore cross-sibling check failures
        }
        return result;
      });
      kirimJson(res, 200, payload);
    })
  );

  router.get(
    "/api/clipcut/thumb",
    asyncHandler(async (req: Request, res: Response) => {
      const proyekQ = getQueryString(req.query.proyek);
      const vidIdRaw = getQueryString(req.query.video_id);
      const vidId = vidIdRaw ? parseInt(vidIdRaw, 10) : NaN;
      const tDtk = parseFloat(getQueryString(req.query.t) || "0");
      const resolved = selesaikanProyek(proyekQ);

      let targetVideoPath: string | null = null;
      let targetTime = Number.isFinite(tDtk) ? Math.max(0, tDtk) : 0;

      const { folder, rencana } = await withProjectLock(lockKeyForProyek(proyekQ), async () => {
        if (
          resolved.proyekKey.startsWith("c:") &&
          !fs.existsSync(path.join(resolved.folder, "rencana.json"))
        ) {
          await pulihkanMediaFolderVideo(resolved.folder, appState.folderUtama);
        }
        const rencanaPath = path.join(resolved.folder, "rencana.json");
        let parsedRencana: Rencana | null = null;
        if (fs.existsSync(rencanaPath)) {
          try {
            parsedRencana = muatRencana(rencanaPath);
          } catch {
            parsedRencana = null;
          }
        }
        return { folder: resolved.folder, rencana: parsedRencana };
      });

      if (rencana) {
        if (Number.isFinite(vidId) && vidId > 0) {
          const sumber = (rencana.video_sumber || []).find((v) => Number(v.id) === vidId);
          if (sumber && fs.existsSync(sumber.path)) {
            targetVideoPath = sumber.path;
          }
        } else {
          const firstSlot = rencana.slot?.[0];
          const sumber = firstSlot
            ? (rencana.video_sumber || []).find((v) => Number(v.id) === Number(firstSlot.video_id))
            : (rencana.video_sumber || [])[0];
          if (sumber && fs.existsSync(sumber.path)) {
            targetVideoPath = sumber.path;
            if (!getQueryString(req.query.t) && firstSlot) {
              targetTime = Math.max(0, Number(firstSlot.sumber_mulai) || 0);
            }
          }
        }
      }

      if (!targetVideoPath && (!Number.isFinite(vidId) || vidId <= 0)) {
        // Fallback 1: Final rendered output MP4
        const pOut = pathOutputProyek(
          resolved.nama,
          folder,
          appState.folderOutput,
          null,
          resolved.campaignSubdir
        );
        const pLokal = path.join(folder, `hasil_${resolved.nama}.mp4`);
        if (fs.existsSync(pOut)) {
          targetVideoPath = pOut;
        } else if (resolved.campaignId && resolved.videoId) {
          const unit = listCampaignVideos(
            resolved.campaignId,
            appState.folderUtama,
            appState.folderOutput
          ).find((v) => v.id === resolved.videoId);
          if (unit?.output_path && fs.existsSync(unit.output_path)) {
            targetVideoPath = unit.output_path;
          }
        }
        if (!targetVideoPath && fs.existsSync(pLokal)) {
          targetVideoPath = pLokal;
        }
        // Fallback 2: First source footage clip inside the video folder
        if (!targetVideoPath) {
          const media = cariFileMedia(folder);
          if (media.video.length > 0 && fs.existsSync(media.video[0])) {
            targetVideoPath = media.video[0];
          }
        }
      }

      if (!targetVideoPath) {
        kirimJson(res, 404, { error: "Video tidak ditemukan" });
        return;
      }

      const jpg = await ambilThumbnailSlot(targetVideoPath, targetTime, folder);
      cleanupWebThumbCache(folder, 250);
      kirimFileMedia(req, res, jpg, null, {
        cacheControl: "private, max-age=3600, immutable",
      });
    })
  );

  router.get(
    "/api/clipcut/video",
    asyncHandler(async (req: Request, res: Response) => {
      const proyekQ = getQueryString(req.query.proyek);
      const jenis = getQueryString(req.query.jenis) || "preview";
      const resolved = selesaikanProyek(proyekQ);

      let pVid: string;
      if (jenis === "preview") {
        pVid = path.join(resolved.folder, "_laporan", "preview_cepat.mp4");
      } else if (jenis === "final") {
        const versionParam = parseInt(getQueryString(req.query.version) || "", 10);
        if (Number.isFinite(versionParam) && versionParam >= 1) {
          const verCandidate = path.join(resolved.folder, "_versions", `v${versionParam}.mp4`);
          if (fs.existsSync(verCandidate) && fs.statSync(verCandidate).isFile()) {
            pVid = verCandidate;
          } else {
            pVid = pathOutputProyek(
              resolved.nama,
              resolved.folder,
              appState.folderOutput,
              null,
              resolved.campaignSubdir
            );
          }
        } else {
          const pOut = pathOutputProyek(
            resolved.nama,
            resolved.folder,
            appState.folderOutput,
            null,
            resolved.campaignSubdir
          );
          const pLokal = path.join(resolved.folder, `hasil_${resolved.nama}.mp4`);
          if (fs.existsSync(pOut)) {
            pVid = pOut;
          } else if (resolved.campaignId && resolved.videoId) {
            const unit = listCampaignVideos(
              resolved.campaignId,
              appState.folderUtama,
              appState.folderOutput
            ).find((v) => v.id === resolved.videoId);
            pVid = unit?.output_path && fs.existsSync(unit.output_path) ? unit.output_path : pLokal;
          } else {
            pVid = pLokal;
          }
        }
      } else if (jenis === "file") {
        const namaFile = bersihkanNamaFile(getQueryString(req.query.file) || "", "");
        if (!namaFile) {
          throw new AppError("Parameter file kosong", 400);
        }
        const outDirCamp = resolved.campaignSubdir
          ? path.join(appState.folderOutput, resolved.campaignSubdir)
          : appState.folderOutput;
        const kandidatOut = outDirCamp ? path.join(outDirCamp, namaFile) : "";
        const kandidatLokal = path.join(resolved.folder, namaFile);
        pVid = kandidatOut && fs.existsSync(kandidatOut) ? kandidatOut : kandidatLokal;
      } else if (jenis === "vo") {
        const rencanaPath = path.join(resolved.folder, "rencana.json");
        let audioTarget = "";
        if (fs.existsSync(rencanaPath)) {
          try {
            const rawRencana = JSON.parse(fs.readFileSync(rencanaPath, "utf8")) as Partial<Rencana>;
            if (rawRencana.audio && fs.existsSync(rawRencana.audio)) {
              audioTarget = rawRencana.audio;
            }
          } catch {
            // fallback to raw media audio
          }
        }
        if (!audioTarget) {
          const media = cariFileMedia(resolved.folder);
          if (!media.audio.length) {
            kirimJson(res, 404, { error: "Audio VO tidak ada" });
            return;
          }
          audioTarget = media.audio[0];
        }
        pVid = audioTarget;
      } else {
        const { folder, rencana } = await withProjectLock(lockKeyForProyek(proyekQ), () =>
          muatProyekRencana(proyekQ)
        );
        const vidId = parseInt(getQueryString(req.query.video_id) || "0", 10);
        const sumber = (rencana.video_sumber || []).find((v) => Number(v.id) === vidId);
        if (!sumber) {
          kirimJson(res, 404, { error: "Video sumber tidak ada" });
          return;
        }
        const wantProxy = getQueryString(req.query.proxy) === "1";
        pVid = wantProxy
          ? getSourceProxyPathIfReady(sumber.path, folder) || sumber.path
          : sumber.path;
      }

      const wantDownload = getQueryString(req.query.download) === "1";
      const downloadName = wantDownload
        ? getQueryString(req.query.filename) || path.basename(pVid || "video.mp4")
        : null;
      kirimFileMedia(req, res, pVid, downloadName, {
        cacheControl: wantDownload ? "no-store, private" : "private, max-age=300",
        verifyMp4Header: jenis === "final",
      });
    })
  );

  router.post(
    "/api/clipcut/media/hapus",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(deleteMediaSchema, req.body);
      await withProjectLock(lockKeyForProyek(body.proyek), async () => {
        const { folder, proyekKey } = selesaikanProyek(body.proyek);
        const namaFile = bersihkanNamaFile(body.nama, "");
        if (namaFile) {
          const folderAbs = path.resolve(folder);
          const target = assertPathInside(path.join(folderAbs, namaFile), folderAbs, "File media");
          if (fs.existsSync(target) && fs.statSync(target).isFile()) {
            fs.unlinkSync(target);
            await syncEditorMediaToCampaignVideo({
              proyekKey,
              action: "delete",
              filename: namaFile,
              wsRoot: appState.folderUtama,
            });
            const rencanaPath = path.join(folderAbs, "rencana.json");
            if (fs.existsSync(rencanaPath)) {
              try {
                const raw = JSON.parse(fs.readFileSync(rencanaPath, "utf8")) as Partial<Rencana>;
                const ext = path.extname(namaFile.toLowerCase());
                const isAudio = EKSTENSI_AUDIO.has(ext);
                const audioStale =
                  isAudio &&
                  (!raw.audio ||
                    path.resolve(raw.audio) === target ||
                    !fs.existsSync(raw.audio) ||
                    path.resolve(raw.audio).startsWith(path.join(folderAbs, "_cache") + path.sep) ||
                    cariFileMedia(folderAbs).audio.length === 0);
                const videoUsed =
                  EKSTENSI_VIDEO.has(ext) &&
                  ((raw.video_sumber || []).some((v) => path.resolve(v.path) === target) ||
                    (raw.slot || []).some((s) => path.resolve(s.video_path) === target));
                if (audioStale || videoUsed) {
                  fs.unlinkSync(rencanaPath);
                }
              } catch {
                fs.unlinkSync(rencanaPath);
              }
            }
          }
        }
      });
      kirimJson(res, 200, { ok: true });
    })
  );

  router.post(
    "/api/clipcut/skrip",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(skripSchema, req.body);
      await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { folder } = selesaikanProyek(body.proyek);
        atomicWriteFileSync(path.join(folder, "skrip.txt"), body.teks, "utf8");
      });
      kirimJson(res, 200, { ok: true });
    })
  );

  router.post(
    "/api/clipcut/vo/transkrip",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(proyekBodySchema, req.body);
      const { folder, proyekKey } = selesaikanProyek(body.proyek);
      const folderCache = path.join(folder, "_cache");
      const cfg = buatKonfigurasiDefault();
      const infoProyek = muatInfoProyek(folder);
      if (infoProyek.preset) terapkanPresetProyek(infoProyek, infoProyek.preset);
      terapkanOverride(cfg, infoProyek.pengaturan);
      terapkanPresetRitme(cfg, cfg.ritme_editing);

      const { audio: daftarAudio } = cariFileMedia(folder);
      const fileAudioAsli = selesaikanAudio(daftarAudio, folder);
      const durAudioAsli = Number((await durasiFile(fileAudioAsli)).toFixed(4));
      const voTrim = await rapikanAudioVoOtomatis({
        fileAudio: fileAudioAsli,
        durAudio: durAudioAsli,
        folderCache,
        cfg,
      });

      const { path: skripPath, teks: skripTeks } = bacaSkripNarasi(folder);
      let transkripMeta: TranskripMeta | null = null;
      const slots = await analisisNarasi({
        fileAudio: voTrim.audioEfektif,
        durAudio: voTrim.durasiEfektif,
        cfg,
        infoProyek,
        skripTeks,
        skripPath,
        folderCache,
        voKeepSegments: voTrim.keepSegments,
        onTranskripInfo: (meta) => {
          transkripMeta = meta;
        },
      });

      const metaObj = transkripMeta as TranskripMeta | null;
      const teksGabung =
        metaObj?.teks_transkrip_vo ||
        slots
          .map((s) => String(s.teks_asli || "").trim())
          .filter(Boolean)
          .join(" ");

      const rencanaPath = path.join(folder, "rencana.json");
      if (fs.existsSync(rencanaPath)) {
        await withProjectLock(lockKeyForProyek(proyekKey), () => {
          try {
            const rencana = muatRencana(rencanaPath);
            if (!rencana.ringkasan) rencana.ringkasan = {};
            if (metaObj) {
              rencana.ringkasan.transkrip_status = metaObj.status;
              rencana.ringkasan.transkrip_sumber = metaObj.sumber;
              rencana.ringkasan.transkrip_peringatan = metaObj.peringatan;
              rencana.ringkasan.transkrip_kemiripan_skrip = metaObj.kemiripan_skrip;
              rencana.ringkasan.transkrip_vo_teks = teksGabung;
            }
            if (rencana.slot.length === slots.length) {
              rencana.slot = rencana.slot.map((s, idx) => ({
                ...s,
                teks_asli: slots[idx]?.teks_asli ?? s.teks_asli,
                teks_terjemahan: slots[idx]?.teks_terjemahan || s.teks_terjemahan,
                kata: slots[idx]?.kata || s.kata,
                peran_alur: slots[idx]?.peran_alur || s.peran_alur,
                metode_peran: slots[idx]?.metode_peran || s.metode_peran,
                segmen_nama: slots[idx]?.segmen_nama ?? s.segmen_nama,
                segmen_indeks: slots[idx]?.segmen_indeks ?? s.segmen_indeks,
                arahan_visual: slots[idx]?.arahan_visual ?? s.arahan_visual,
                overlay_segmen: slots[idx]?.overlay_segmen ?? s.overlay_segmen,
                fase_pacing: slots[idx]?.fase_pacing ?? s.fase_pacing,
                label_bukti: slots[idx]?.label_bukti || s.label_bukti,
                overlay: {
                  ...s.overlay,
                  subtitle: rencana.overlay?.subtitle_aktif ? (slots[idx]?.teks_asli ?? null) : null,
                },
              }));
            }
            rehitungTimelineSlot(rencana, buatKonfigurasiDefault(rencana.pengaturan));
            simpanRencana(rencana, rencanaPath);
          } catch {
            // ignore if rencana does not exist or is incomplete
          }
        });
      }

      kirimJson(res, 200, {
        ok: true,
        teks_transkrip: teksGabung,
        sumber: metaObj?.sumber || "tanpa_teks",
        status: metaObj?.status || "tanpa_teks",
        kemiripan_skrip: metaObj?.kemiripan_skrip ?? null,
        peringatan: metaObj?.peringatan ?? null,
        segmen: slots.map((s) => ({
          mulai: s.mulai,
          akhir: s.akhir,
          teks: String(s.teks_asli || ""),
          peran_alur: s.peran_alur || undefined,
          segmen_nama: s.segmen_nama || undefined,
          fase_pacing: s.fase_pacing || undefined,
        })),
      });
    })
  );

  router.get("/api/clipcut/analisis/progress", (req: Request, res: Response) => {
    const proyekQ = getQueryString(req.query.proyek) || "";
    const st = liveTaskProgress.get(proyekQ) || {
      active: false,
      step: "",
      pct: 0,
      updated_at: 0,
    };
    kirimJson(res, 200, st);
  });

  router.post(
    "/api/clipcut/analisis",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(analisisSchema, req.body);
      const resolved = selesaikanProyek(body.proyek);
      const proyekKeyForProg = resolved.proyekKey;
      try {
        const eksporOtomatis =
          body.ekspor_otomatis !== undefined ? body.ekspor_otomatis : true;
        const studioCfg = getStudioSettings(appState.folderUtama);
        const cliOv: Record<string, any> = {
          ...(body.mesin_perencana
            ? { mesin_perencana: body.mesin_perencana }
            : {}),
          workspace_proyek: appState.folderUtama,
          render_quality_preset: studioCfg.render_quality_preset,
          jumlah_worker_render: studioCfg.jumlah_worker_render,
          output_naming_format: studioCfg.output_naming_format,
        };
        if (appState.folderOutput) {
          cliOv.folder_output = appState.folderOutput;
        }
        const outTarget = resolved.campaignSubdir
          ? resolveVideoOutputPath(
              resolved.proyekKey,
              appState.folderUtama,
              appState.folderOutput
            )
          : undefined;

        setLiveProgress(proyekKeyForProg, true, "Memulai pemrosesan video...", 5);
        const hasil = await jalankanPipeline({
          folderProyek: resolved.folder,
          cfg: buatKonfigurasiDefault(),
          cliOverrides: cliOv,
          hanyaRencana: !eksporOtomatis,
          output: outTarget,
          onProgress: (step, pct) => {
            setLiveProgress(proyekKeyForProg, true, step, pct);
          },
        });
        const outP = hasil.output_path;
        if (eksporOtomatis && outP) {
          setLiveProgress(
            proyekKeyForProg,
            true,
            "Mengunci bahan agar tidak dipakai ulang...",
            96
          );
          await withProjectLock(lockKeyForProyek(proyekKeyForProg), () =>
            markProyekKeyConsumed(resolved.proyekKey, outP, appState.folderUtama)
          );
        }
        setLiveProgress(proyekKeyForProg, false, "Selesai", 100);
        kirimJson(res, 200, {
          ok: true,
          waktu_detik: hasil.waktu_detik || 0,
          output_path: outP,
          output_file: outP ? path.basename(outP) : null,
        });
      } catch (err) {
        setLiveProgress(proyekKeyForProg, false, "Gagal", 0);
        throw err;
      }
    })
  );

  router.post(
    "/api/clipcut/slot/ganti",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(slotGantiSchema, req.body);
      const validasi = await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { folder, rencanaPath, rencana } = muatProyekRencana(body.proyek);
        const prevSlot = rencana.slot[body.slot_indeks];
        const prefSrc = (rencana.video_sumber || []).find(
          (v) => Number(v.id) === Number(body.video_id)
        );
        gantiKlipSlot(rencana, {
          slotIdx: body.slot_indeks,
          videoId: body.video_id,
          sumberMulai: body.sumber_mulai,
          sumberDurasi: body.sumber_durasi ?? null,
          alasan: body.alasan ?? null,
        });
        simpanRencana(rencana, rencanaPath);
        recordManualSwapFeedback(folder, {
          proyek_key: body.proyek,
          clause_text: body.clause_text ?? prevSlot?.teks_asli ?? null,
          peran_alur: body.peran_alur ?? prevSlot?.peran_alur ?? null,
          rejected_video_id: body.rejected_video_id ?? prevSlot?.video_id,
          rejected_video_file: body.rejected_video_file ?? prevSlot?.video_file,
          rejected_event_label:
            body.rejected_event_label ?? prevSlot?.event_label ?? prevSlot?.isi_utama ?? undefined,
          preferred_video_id: body.video_id,
          preferred_video_file: body.preferred_video_file ?? prefSrc?.file,
          preferred_tags: body.preferred_tags ?? undefined,
          preferred_shot_type: body.preferred_shot_type ?? undefined,
          anchor_type: body.anchor_type ?? prevSlot?.anchor_type ?? null,
          segmen_nama: body.segmen_nama ?? prevSlot?.segmen_nama ?? null,
          segmen_subtype: body.segmen_subtype ?? prevSlot?.segmen_subtype ?? null,
          struktur_nama: body.struktur_nama ?? prevSlot?.struktur_asli?.nama_struktur ?? null,
          preferred_parts: body.preferred_parts ?? undefined,
          preferred_actions: body.preferred_actions ?? undefined,
          rejected_parts: body.rejected_parts ?? undefined,
          rejected_actions: body.rejected_actions ?? undefined,
          rejected_tags: body.rejected_tags ?? undefined,
          rejected_shot_type: body.rejected_shot_type ?? undefined,
        });
        return validasiSinkronDanAlur(rencana);
      });
      kirimJson(res, 200, { ok: true, validasi });
    })
  );

  router.post(
    "/api/clipcut/slot/waktu",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(slotWaktuSchema, req.body);
      const validasi = await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { rencanaPath, rencana } = muatProyekRencana(body.proyek);
        ubahMulaiDanDurasiSlot(rencana, {
          slotIdx: body.slot_indeks,
          sumberMulai: body.sumber_mulai ?? null,
          durasiSlot: body.durasi ?? null,
          peranAlur: body.peran_alur ?? null,
          boomerang: body.boomerang ?? null,
        });
        simpanRencana(rencana, rencanaPath);
        return validasiSinkronDanAlur(rencana);
      });
      kirimJson(res, 200, { ok: true, validasi });
    })
  );

  router.post(
    "/api/clipcut/slot/pindah",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(slotPindahSchema, req.body);
      const validasi = await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { rencanaPath, rencana } = muatProyekRencana(body.proyek);
        pindahSlot(rencana, body.dari_indeks, body.ke_indeks);
        simpanRencana(rencana, rencanaPath);
        return validasiSinkronDanAlur(rencana);
      });
      kirimJson(res, 200, { ok: true, validasi });
    })
  );

  router.post(
    "/api/clipcut/slot/hapus",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(slotHapusSchema, req.body);
      const validasi = await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { rencanaPath, rencana } = muatProyekRencana(body.proyek);
        hapusSlot(rencana, body.slot_indeks);
        simpanRencana(rencana, rencanaPath);
        return validasiSinkronDanAlur(rencana);
      });
      kirimJson(res, 200, { ok: true, validasi });
    })
  );

  router.post(
    "/api/clipcut/slot/kunci",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(slotKunciSchema, req.body);
      await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { rencanaPath, rencana } = muatProyekRencana(body.proyek);
        kunciSlot(rencana, body.slot_indeks, body.terkunci ?? true);
        simpanRencana(rencana, rencanaPath);
      });
      kirimJson(res, 200, { ok: true });
    })
  );

  router.post(
    "/api/clipcut/slot/framing",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(slotFramingSchema, req.body);
      const validasi = await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { rencanaPath, rencana } = muatProyekRencana(body.proyek);
        ubahFramingSlot(rencana, {
          slotIdx: body.slot_indeks,
          manualZoom: body.manual_zoom,
          manualPanX: body.manual_pan_x,
          manualPanY: body.manual_pan_y,
        });
        simpanRencana(rencana, rencanaPath);
        return validasiSinkronDanAlur(rencana);
      });
      kirimJson(res, 200, { ok: true, validasi });
    })
  );

  router.post(
    "/api/clipcut/slot/pisah",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(slotPisahSchema, req.body);
      const out = await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { rencanaPath, rencana } = muatProyekRencana(body.proyek);
        pisahSlot(rencana, body.slot_indeks, body.titik_detik_lokal ?? null);
        simpanRencana(rencana, rencanaPath);
        return { validasi: validasiSinkronDanAlur(rencana), rencana };
      });
      kirimJson(res, 200, { ok: true, ...out });
    })
  );

  router.post(
    "/api/clipcut/rencana/restore",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(rencanaRestoreSchema, req.body);
      const out = await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { rencanaPath, rencana } = muatProyekRencana(body.proyek);
        pulihkanSnapshotRencana(rencana, {
          slot: body.slot,
          produk: body.produk,
          pengaturan: body.pengaturan,
          overlay: body.overlay,
        });
        simpanRencana(rencana, rencanaPath);
        return { validasi: validasiSinkronDanAlur(rencana), rencana };
      });
      kirimJson(res, 200, { ok: true, ...out });
    })
  );

  router.post(
    "/api/clipcut/overlay",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(overlaySchema, req.body);
      const validasi = await withProjectLock(lockKeyForProyek(body.proyek), () => {
        const { rencanaPath, rencana } = muatProyekRencana(body.proyek);
        perbaruiOverlayRencana(rencana, {
          hookText: body.hook_text,
          ctaText: body.cta_text,
          ctaAlasan: body.cta_alasan,
          ctaAlasanAktif: body.cta_alasan_aktif,
          strategiCta: body.strategi_cta,
          ctaGayaVisual: body.cta_gaya_visual,
          ctaJenis: body.cta_jenis,
          ctaPosisi: body.cta_posisi,
          ctaWarnaTema: body.cta_warna_tema,
          ctaIkon: body.cta_ikon,
          ctaAnimasi: body.cta_animasi,
          ctaSfxPreset: body.cta_sfx_preset,
          platformTarget: body.platform_target,
          hookAktif: body.hook_aktif,
          ctaAktif: body.cta_aktif,
          subtitleAktif: body.subtitle_aktif,
          subtitleUkuranFont: body.subtitle_ukuran_font,
          subtitlePosisi: body.subtitle_posisi,
          fontGaya: body.font_gaya,
          watermarkText: body.watermark_text,
          watermarkPosisi: body.watermark_posisi,
          bgmAktif: body.bgm_aktif,
          bgmVolume: body.bgm_volume,
          bgmFile: body.bgm_file,
          sfxAktif: body.sfx_aktif,
          progressBarAktif: body.progress_bar_aktif,
          proofCalloutAktif: body.proof_callout_aktif,
          hookWarnaTekanan: body.hook_warna_tekanan,
          hookAnimasiMode: body.hook_animasi_mode,
          hookGayaTeks: body.hook_gaya_teks,
          hookPosisi: body.hook_posisi,
          hookPosX: body.hook_pos_x,
          hookPosY: body.hook_pos_y,
          hookScale: body.hook_scale,
          ctaPosX: body.cta_pos_x,
          ctaPosY: body.cta_pos_y,
          ctaScale: body.cta_scale,
          subtitlePosX: body.subtitle_pos_x,
          subtitlePosY: body.subtitle_pos_y,
          strategiHook: body.strategi_hook,
          modeBingkai: body.mode_bingkai,
          gayaEdit: body.gaya_edit,
          profilWarna: body.profil_warna,
          transisiGaya: body.transisi_gaya,
          motionPreset: body.motion_preset,
          efekVignette: body.efek_vignette,
          voMastering: body.vo_mastering,
          promoBadgeText: body.promo_badge_text,
          variasiAntiDuplikat: body.variasi_anti_duplikat,
          seamlessLoop: body.seamless_loop,
          subtitleHighlightBukti: body.subtitle_highlight_bukti,
          efekLayoutBukti: body.efek_layout_bukti,
          efekSpotlightBukti: body.efek_spotlight_bukti,
          autoTrimEdgeBlur: body.auto_trim_edge_blur,
        });
        simpanRencana(rencana, rencanaPath);
        return validasiSinkronDanAlur(rencana);
      });
      kirimJson(res, 200, { ok: true, validasi });
    })
  );

  router.post(
    "/api/clipcut/preview",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(proyekBodySchema, req.body);
      const resolved = selesaikanProyek(body.proyek);
      const proyekKeyForProg = resolved.proyekKey;
      try {
        setLiveProgress(proyekKeyForProg, true, "Menyiapkan pratinjau cepat...", 30);
        const { folder, rencana } = await withProjectLock(
          lockKeyForProyek(proyekKeyForProg),
          async () => {
            await pulihkanMediaFolderVideo(resolved.folder, appState.folderUtama);
            return muatProyekRencana(body.proyek);
          }
        );
        setLiveProgress(proyekKeyForProg, true, "Merender pratinjau cepat...", 65);
        const hasil = await eksporPreviewCepat(rencana, folder);
        setLiveProgress(proyekKeyForProg, false, "Pratinjau selesai", 100);
        kirimJson(res, 200, hasil);
      } catch (err) {
        setLiveProgress(proyekKeyForProg, false, "Gagal", 0);
        throw err;
      }
    })
  );

  router.post(
    "/api/clipcut/ekspor",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(proyekBodySchema, req.body);
      const resolved = selesaikanProyek(body.proyek);
      const proyekKeyForProg = resolved.proyekKey;
      try {
        setLiveProgress(proyekKeyForProg, true, "Menyiapkan video akhir...", 25);
        const { folder, rencanaPath, rencana } = await withProjectLock(
          lockKeyForProyek(proyekKeyForProg),
          async () => {
            await pulihkanMediaFolderVideo(resolved.folder, appState.folderUtama);
            return muatProyekRencana(body.proyek);
          }
        );
        const studioCfg = getStudioSettings(appState.folderUtama);
        rencana.pengaturan = {
          ...(rencana.pengaturan || {}),
          render_quality_preset: studioCfg.render_quality_preset,
          jumlah_worker_render: studioCfg.jumlah_worker_render,
          output_naming_format: studioCfg.output_naming_format,
        };
        const cfgQ = buatKonfigurasiDefault(rencana.pengaturan);
        terapkanPresetKualitas(cfgQ, studioCfg.render_quality_preset);
        rencana.pengaturan.lebar = cfgQ.lebar;
        rencana.pengaturan.tinggi = cfgQ.tinggi;
        rencana.pengaturan.cta_ikon_y_bawah = cfgQ.cta_ikon_y_bawah;
        const outTarget = resolved.campaignSubdir
          ? resolveVideoOutputPath(
              resolved.proyekKey,
              appState.folderUtama,
              appState.folderOutput
            )
          : pathOutputProyek(
              resolved.nama,
              folder,
              appState.folderOutput,
              null,
              resolved.campaignSubdir
            );
        setLiveProgress(proyekKeyForProg, true, "Merender & menyimpan video akhir...", 65);
        const hasil = await eksporFinal(
          rencana,
          folder,
          rencanaPath,
          outTarget,
          (subPct, stepLabel) => {
            const mapped = Math.max(65, Math.min(94, Math.round(65 + (subPct / 100) * 29)));
            setLiveProgress(
              proyekKeyForProg,
              true,
              stepLabel || "Merender & menyimpan video akhir...",
              mapped
            );
          }
        );
        setLiveProgress(
          proyekKeyForProg,
          true,
          "Mengunci bahan agar tidak dipakai ulang...",
          95
        );
        await withProjectLock(lockKeyForProyek(proyekKeyForProg), () =>
          markProyekKeyConsumed(resolved.proyekKey, hasil.output_path, appState.folderUtama)
        );
        setLiveProgress(proyekKeyForProg, false, "Selesai", 100);
        kirimJson(res, 200, hasil);
      } catch (err) {
        setLiveProgress(proyekKeyForProg, false, "Gagal", 0);
        throw err;
      }
    })
  );

  const mediaChunkInitSchema = z.object({
    proyek: z.string().min(1),
    filename: z.string().trim().min(1).max(260),
    total_size: z.coerce.number().int().positive(),
    chunk_size: z.coerce.number().int().positive().optional(),
    fingerprint: z.string().trim().max(240).optional(),
    jenis: z.enum(["video", "audio", "skrip"]).default("video"),
    bucket: z.enum(["detail", "demo", "umum"]).optional(),
  });

  const mediaChunkFinishSchema = z.object({
    proyek: z.string().min(1),
    upload_id: z.string().trim().min(1),
  });

  router.post(
    "/api/clipcut/media/upload/init",
    asyncHandler((req: Request, res: Response) => {
      const body = parseWithSchema(mediaChunkInitSchema, req.body || {});
      let namaAman = bersihkanNamaFile(body.filename, "upload.bin");
      const ext = path.extname(namaAman.toLowerCase());
      if (body.jenis === "audio" && !EKSTENSI_AUDIO.has(ext)) {
        throw new AppError(`Ekstensi audio tidak didukung: ${ext}`, 400);
      }
      if (body.jenis === "video" && !EKSTENSI_VIDEO.has(ext) && !EKSTENSI_VIDEO_MASUK.has(ext)) {
        throw new AppError(`Ekstensi video tidak didukung: ${ext}`, 400);
      }
      if (body.jenis === "skrip") {
        if (!EKSTENSI_SKRIP.has(ext)) {
          throw new AppError(`Ekstensi skrip tidak didukung: ${ext}`, 400);
        }
        if (ext === ".txt") namaAman = "skrip.txt";
      }
      const { proyekKey } = selesaikanProyek(body.proyek);
      const meta = initChunkUploadSession({
        wsRoot: appState.folderUtama,
        scopeKey: `media:${proyekKey}`,
        filename: namaAman,
        totalSize: body.total_size,
        maxTotalBytes: MAX_UPLOAD_BYTES,
        requestedChunkSize: body.chunk_size,
        fingerprint: body.fingerprint,
        extra: {
          jenis: body.jenis,
          bucket: body.bucket,
          namaAman,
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
    "/api/clipcut/media/upload/finish",
    asyncHandler(async (req: Request, res: Response) => {
      const body = parseWithSchema(mediaChunkFinishSchema, req.body || {});
      const { folder, proyekKey } = selesaikanProyek(body.proyek);
      const { meta } = getChunkUploadSession(
        appState.folderUtama,
        body.upload_id,
        `media:${proyekKey}`
      );
      const extra = meta.extra || {};
      const namaAman = String(extra.namaAman || bersihkanNamaFile(meta.filename, "upload.bin"));
      const jenis = String(extra.jenis || "video");
      const bucketHint = extra.bucket as AssetBucket | undefined;
      const tujuan = assertPathInside(path.join(folder, namaAman), folder, "Berkas unggahan");
      const tmpDest = path.join(
        folder,
        `.upload_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.tmp`
      );
      const assembled = await assembleChunkSessionToFile({
        wsRoot: appState.folderUtama,
        uploadId: body.upload_id,
        destTempPath: tmpDest,
        expectedScopeKey: `media:${proyekKey}`,
      });

      let finalUploadedName = namaAman;
      try {
        await withProjectLock(lockKeyForProyek(proyekKey), async () => {
          fs.renameSync(assembled.tempPath, tujuan);
          try {
            if (proyekKey.startsWith("c:")) {
              const syncedName = await syncEditorMediaToCampaignVideo({
                proyekKey,
                action: "upload",
                filename: namaAman,
                bucketHint,
                hash: assembled.sha256,
                sizeBytes: assembled.sizeBytes,
                wsRoot: appState.folderUtama,
              });
              if (syncedName) finalUploadedName = syncedName;
            } else if (jenis === "video") {
              const norm = await ensureRenderableVideoFile(tujuan, { stripAudio: true });
              finalUploadedName = path.basename(norm.finalPath);
            }
          } catch (err) {
            if (fs.existsSync(tujuan)) fs.unlinkSync(tujuan);
            throw err;
          }
        });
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

      kirimJson(res, 200, { ok: true, file: finalUploadedName, ukuran: assembled.sizeBytes });
    })
  );

  router.delete(
    "/api/clipcut/media/upload/:uploadId",
    asyncHandler((req: Request, res: Response) => {
      abortChunkUploadSession(appState.folderUtama, String(req.params.uploadId || ""));
      kirimJson(res, 200, { ok: true });
    })
  );

  router.get("/api/clipcut/health", (_req: Request, res: Response) => {
    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    kirimJson(res, 200, {
      ok: true,
      status: "ready",
      rss_mb: memMb,
      uptime_sec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
