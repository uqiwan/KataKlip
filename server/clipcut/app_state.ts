import type { Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { resolusiWorkspaceDefault } from "./config.ts";
import { durasiFile } from "./ffmpeg.ts";
import {
  bacaSkripNarasi,
  bersihkanNamaFile,
  cariFileMedia,
  muatRencana,
} from "./project.ts";
import {
  parseProyekKey,
  resolveInitialOutputDir,
  resolveProyekFolder,
} from "./studio_manager.ts";
import type { Rencana } from "./types.ts";
import { KeyedMutex, LruCache } from "./utils/fs_safe.ts";
import { AppError, kirimJson } from "./utils/http.ts";

export interface AppState {
  folderUtama: string;
  folderOutput: string;
  durasiCache: LruCache<string, number | null>;
}

const initialWorkspaceDir = path.resolve(resolusiWorkspaceDefault());

export const appState: AppState = {
  folderUtama: initialWorkspaceDir,
  folderOutput: resolveInitialOutputDir(initialWorkspaceDir),
  durasiCache: new LruCache<string, number | null>(1000),
};

export const projectMutex = new KeyedMutex();

export function lockKeyForProyek(proyekKey?: string | null): string {
  const parsed = parseProyekKey(proyekKey);
  if (parsed.isCampaign) return `camp:${parsed.campaignId}`;
  return `legacy:${parsed.legacyName || "__default__"}`;
}

export function withProjectLock<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
  return projectMutex.run(key, fn);
}

export const liveTaskProgress = new Map<
  string,
  { active: boolean; step: string; pct: number; updated_at: number }
>();

export function setLiveProgress(
  proyekKey: string,
  active: boolean,
  step: string,
  pct: number
): void {
  liveTaskProgress.set(proyekKey, {
    active,
    step,
    pct: Math.max(0, Math.min(100, Math.round(pct))),
    updated_at: Date.now(),
  });
}

export async function durasiCached(pathFile: string): Promise<number | null> {
  try {
    const abs = path.resolve(pathFile);
    const st = await fs.promises.stat(abs);
    const key = `${abs}:${st.size}:${st.mtimeMs}`;
    if (appState.durasiCache.has(key)) {
      return appState.durasiCache.get(key) ?? null;
    }
    let val: number | null = null;
    try {
      val = Number((await durasiFile(abs)).toFixed(2));
    } catch {
      val = null;
    }
    appState.durasiCache.set(key, val);
    return val;
  } catch {
    return null;
  }
}

export function selesaikanProyek(namaAtauPath?: string | null): {
  nama: string;
  folder: string;
  proyekKey: string;
  campaignId: string | null;
  videoId: string | null;
  campaignSubdir: string | null;
} {
  const target = namaAtauPath ? String(namaAtauPath).trim() : "";
  if (!target) {
    throw new AppError("Pilih video dari Project terlebih dahulu.", 400);
  }
  const resolved = resolveProyekFolder(target, appState.folderUtama);
  return {
    ...resolved,
    proyekKey: target,
  };
}

export function muatProyekRencana(namaAtauPath?: string | null): {
  nama: string;
  folder: string;
  rencanaPath: string;
  rencana: Rencana;
} {
  const { nama, folder } = selesaikanProyek(namaAtauPath);
  const rencanaPath = path.join(folder, "rencana.json");
  const rencana = muatRencana(rencanaPath);
  return { nama, folder, rencanaPath, rencana };
}

export async function ringkasanMediaProyek(folder: string) {
  const { audio: audioFiles, video: videoFiles } = cariFileMedia(folder);
  const audio = await Promise.all(
    audioFiles.map(async (a) => ({
      file: path.basename(a),
      durasi: await durasiCached(a),
    }))
  );
  const video = await Promise.all(
    videoFiles.map(async (v) => ({
      file: path.basename(v),
      durasi: await durasiCached(v),
    }))
  );
  const { path: skripP, teks: skripTeks } = bacaSkripNarasi(folder);
  return {
    audio,
    video,
    skrip: {
      file: skripP ? path.basename(skripP) : null,
      teks: skripTeks,
    },
  };
}

export function mimeFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".mp4":
    case ".m4v":
      return "video/mp4";
    case ".mov":
      return "video/quicktime";
    case ".webm":
      return "video/webm";
    case ".mkv":
      return "video/x-matroska";
    case ".avi":
      return "video/x-msvideo";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".mp3":
      return "audio/mpeg";
    case ".wav":
      return "audio/wav";
    case ".m4a":
      return "audio/mp4";
    case ".aac":
      return "audio/aac";
    case ".ogg":
      return "audio/ogg";
    case ".flac":
      return "audio/flac";
    default:
      return "application/octet-stream";
  }
}

const MAX_RANGE_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MiB chunk cap keeps 206 responses well below Cloud Run / proxy 32 MiB limits
const VALID_MP4_BOXES = new Set(["ftyp", "free", "wide", "mdat", "moov", "skip"]);

function hasValidMp4ContainerHeader(filePath: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, buf, 0, 64, 0);
    if (bytesRead < 12) return false;
    const boxType = buf.subarray(4, 8).toString("ascii");
    if (VALID_MP4_BOXES.has(boxType)) return true;
    return buf.subarray(0, bytesRead).toString("ascii").includes("ftyp");
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }
}

export function kirimFileMedia(
  req: Request,
  res: Response,
  pathFile: string,
  downloadFilename?: string | null,
  options?: { cacheControl?: string; verifyMp4Header?: boolean }
): void {
  if (!pathFile) {
    kirimJson(res, 404, { error: "File media belum tersedia." });
    return;
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(pathFile);
  } catch {
    kirimJson(res, 404, { error: "File media belum tersedia." });
    return;
  }

  if (!stat.isFile()) {
    kirimJson(res, 404, { error: "File media belum tersedia." });
    return;
  }

  const ukuran = stat.size;
  if (ukuran < 256) {
    kirimJson(res, 422, { error: "File media kosong atau belum selesai dirender." });
    return;
  }
  if (
    options?.verifyMp4Header &&
    path.extname(pathFile).toLowerCase() === ".mp4" &&
    !hasValidMp4ContainerHeader(pathFile)
  ) {
    kirimJson(res, 422, {
      error: "File video belum selesai dirender atau rusak. Silakan render ulang video ini.",
    });
    return;
  }
  const ctype = mimeFromPath(pathFile);
  const etag = `W/"${ukuran}-${Math.round(stat.mtimeMs)}"`;
  const rng = req.headers.range;
  let dispHeader: Record<string, string> = {};
  if (downloadFilename) {
    let safeName = bersihkanNamaFile(downloadFilename, "video.mp4");
    const extDisk = path.extname(pathFile).toLowerCase() || ".mp4";
    if (!path.extname(safeName)) {
      safeName = `${safeName}${extDisk}`;
    }
    const asciiName = safeName.replace(/[^\x20-\x7E]/g, "_");
    dispHeader = {
      "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    };
  }

  const resolvedCacheControl =
    options?.cacheControl || (downloadFilename ? "no-store, private" : "no-cache");

  const securityHeaders: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": resolvedCacheControl,
    ETag: etag,
  };

  if (!rng && !downloadFilename && req.headers["if-none-match"] === etag) {
    res.writeHead(304, securityHeaders);
    res.end();
    return;
  }

  let stream: fs.ReadStream;
  if (typeof rng === "string") {
    const m = rng.trim().match(/^bytes=(\d+)-(\d*)$/);
    if (m) {
      const start = parseInt(m[1], 10);
      const requestedEnd = m[2]
        ? Math.min(parseInt(m[2], 10), ukuran - 1)
        : Math.min(ukuran - 1, start + MAX_RANGE_CHUNK_BYTES - 1);
      const end = Math.min(requestedEnd, start + MAX_RANGE_CHUNK_BYTES - 1, ukuran - 1);
      if (start <= end && end < ukuran) {
        const panjang = end - start + 1;
        res.writeHead(206, {
          "Content-Type": ctype,
          "Accept-Ranges": "bytes",
          "Content-Range": `bytes ${start}-${end}/${ukuran}`,
          "Content-Length": String(panjang),
          ...securityHeaders,
          ...dispHeader,
        });
        if (req.method === "HEAD") {
          res.end();
          return;
        }
        stream = fs.createReadStream(pathFile, { start, end });
        attachStreamLifecycle(req, res, stream);
        stream.pipe(res);
        return;
      }
      res.writeHead(416, {
        "Content-Range": `bytes */${ukuran}`,
        ...securityHeaders,
      });
      res.end();
      return;
    }
  }

  res.writeHead(200, {
    "Content-Type": ctype,
    "Accept-Ranges": "bytes",
    "Content-Length": String(ukuran),
    ...securityHeaders,
    ...dispHeader,
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  stream = fs.createReadStream(pathFile);
  attachStreamLifecycle(req, res, stream);
  stream.pipe(res);
}

function attachStreamLifecycle(
  req: Request,
  res: Response,
  stream: fs.ReadStream
): void {
  const destroyStream = () => {
    if (!stream.destroyed) stream.destroy();
  };
  req.on("close", destroyStream);
  res.on("close", destroyStream);
  stream.on("error", () => {
    if (!res.headersSent) {
      res.status(500).end();
    } else {
      res.destroy();
    }
  });
}
