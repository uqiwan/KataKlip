import fs from "node:fs";
import path from "node:path";
import { jalankanPerintah } from "./ffmpeg.ts";
import type { CtaJenis, PlatformTarget, Rencana } from "./types.ts";
import {
  labelPlatform as sharedLabelPlatform,
  adaptCtaForPlatform as sharedAdaptCtaForPlatform,
  buatPaketCaptionUpload as sharedBuatPaketCaptionUpload,
  buatMarkdownUploadItem,
} from "../../shared/clipcutExportMeta.ts";

export function labelPlatform(platform: PlatformTarget): string {
  return sharedLabelPlatform(platform);
}

export function adaptCtaForPlatform(params: {
  ctaText: string;
  ctaJenis?: CtaJenis | string | null;
  platform: PlatformTarget;
}): { ctaText: string; ctaJenis: CtaJenis } {
  return sharedAdaptCtaForPlatform(params) as { ctaText: string; ctaJenis: CtaJenis };
}

export function buatPaketCaptionUpload(
  rencana: Rencana,
  platformOverride?: PlatformTarget | null
): {
  platform_target: PlatformTarget;
  title_hook: string;
  caption: string;
  hashtags: string[];
  caption_txt: string;
  cta_text: string;
} {
  return sharedBuatPaketCaptionUpload(rencana, platformOverride) as {
    platform_target: PlatformTarget;
    title_hook: string;
    caption: string;
    hashtags: string[];
    caption_txt: string;
    cta_text: string;
  };
}

export async function ekstrakCoverThumbnail(params: {
  videoPath: string;
  rencana: Rencana;
  outJpgPath: string;
}): Promise<string> {
  const { videoPath, rencana, outJpgPath } = params;
  fs.mkdirSync(path.dirname(outJpgPath), { recursive: true });
  const slots = rencana.slot || [];
  const hookSlot =
    slots.find((s) => s.fase_pacing === "opening" || s.peran_alur === "Hook") || slots[0];
  const durVid = Math.max(0.5, Number(rencana.overlay?.durasi_video_total || rencana.durasi_audio || 3));
  let targetSec = 0.25;
  if (hookSlot) {
    const mid = Number(hookSlot.mulai || 0) + Math.min(0.45, Number(hookSlot.durasi || 1) * 0.45);
    targetSec = Math.max(0.08, Math.min(durVid - 0.15, mid));
  }

  await jalankanPerintah("ffmpeg", [
    "-y",
    "-ss",
    targetSec.toFixed(3),
    "-i",
    path.resolve(videoPath),
    "-frames:v",
    "1",
    "-q:v",
    "2",
    outJpgPath,
  ]);

  if (!fs.existsSync(outJpgPath)) {
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-ss",
      "0.05",
      "-i",
      path.resolve(videoPath),
      "-frames:v",
      "1",
      "-q:v",
      "2",
      outJpgPath,
    ]);
  }

  return outJpgPath;
}

export async function buatDanSimpanPaketUpload(params: {
  rencana: Rencana;
  videoPath: string | null;
  folderProyek: string;
  platformOverride?: PlatformTarget | null;
}): Promise<{
  platform_target: PlatformTarget;
  title_hook: string;
  caption: string;
  hashtags: string[];
  caption_txt: string;
  cta_text: string;
  cover_path: string | null;
  caption_path: string;
}> {
  const { rencana, videoPath, folderProyek, platformOverride } = params;
  const meta = buatPaketCaptionUpload(rencana, platformOverride);
  const pkgDir = path.join(folderProyek, "_exports_paket", meta.platform_target);
  fs.mkdirSync(pkgDir, { recursive: true });

  const captionPath = path.join(pkgDir, "caption.txt");
  fs.writeFileSync(captionPath, meta.caption_txt, "utf8");

  const mdContent = buatMarkdownUploadItem({
    rencana,
    videoFilename: videoPath ? path.basename(videoPath) : undefined,
    platformOverride: meta.platform_target,
  });
  fs.writeFileSync(path.join(pkgDir, "panduan_upload.md"), mdContent, "utf8");

  let coverPath: string | null = null;
  if (videoPath && fs.existsSync(videoPath)) {
    const outCover = path.join(pkgDir, "cover.jpg");
    await ekstrakCoverThumbnail({ videoPath, rencana, outJpgPath: outCover });
    if (fs.existsSync(outCover)) {
      coverPath = outCover;
    }
  }

  return {
    ...meta,
    cover_path: coverPath,
    caption_path: captionPath,
  };
}
