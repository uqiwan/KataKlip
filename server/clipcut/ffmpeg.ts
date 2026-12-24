import { execFile, execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  EKSTENSI_AUDIO,
  FOLDER_SFX_DEFAULT,
  FOLDER_UTAMA,
  memoriTersediaGb,
} from "./config.ts";

// Helper memori tersedia (S1) didefinisikan di config.ts untuk menghindari
// siklus impor config <-> ffmpeg; diekspor ulang dari sini agar pemanggil
// gerbang konkurensi (termasuk edl.ts/studio_manager.ts) cukup mengimpor
// dari ffmpeg.ts. Di darwin nilainya dari vm_stat (free+inactive+
// speculative), bukan os.freemem() mentah. Kill-switch
// KATAKLIP_MEM_GATE_LAMA=1 mengembalikan perilaku lama.
export {
  clearMemoriTersediaCache,
  memoriTersediaGb,
  parseVmStatMemoriGb,
} from "./config.ts";
import {
  computeFileContentSha256,
  pruneCacheDirectoryLru,
} from "./utils/content_cache.ts";
import type {
  BgmMood,
  BgmStructureSummary,
  EditStylePreset,
  FfmpegCapabilities,
  InfoVideo,
  KonfigurasiData,
  LoudnessInfo,
  MotionDirection,
  ProsodySegmentSummary,
  VisualUnitAnalysis,
} from "./types.ts";

const execFileAsync = promisify(execFile);

class Semaphore {
  private active = 0;
  private maxConcurrent: number;
  private waiters: Array<() => void> = [];

  constructor(maxConcurrent: number) {
    this.maxConcurrent = Math.max(1, maxConcurrent);
  }

  setLimit(limit: number): void {
    this.maxConcurrent = Math.max(1, Math.min(8, Math.round(limit)));
    this.drain();
  }

  private drain(): void {
    while (this.active < this.maxConcurrent && this.waiters.length > 0) {
      const next = this.waiters.shift();
      if (next) next();
    }
  }

  async acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      throw new Error("Proses dibatalkan.");
    }
    if (this.active < this.maxConcurrent) {
      this.active++;
      return () => {
        this.active = Math.max(0, this.active - 1);
        this.drain();
      };
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.waiters.indexOf(grant);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error("Proses dibatalkan saat menunggu antrean FFmpeg."));
      };
      const grant = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.waiters.push(grant);
    });
    this.active++;
    return () => {
      this.active = Math.max(0, this.active - 1);
      this.drain();
    };
  }
}

const require = createRequire(import.meta.url);
const ffmpegSemaphore = new Semaphore(4);
const resolvedBinaryCache = new Map<string, string>();
let cachedMediaStatus: {
  checkedAt: number;
  hasFfmpeg: boolean;
  hasFfprobe: boolean;
  ffmpegPath: string | null;
  ffprobePath: string | null;
} | null = null;

export class FfmpegUnavailableError extends Error {
  readonly code = "FFMPEG_NOT_AVAILABLE";
  readonly statusCode = 503;

  constructor(cmd: string, cause?: unknown) {
    super(
      `Server tidak memiliki program ${cmd} yang aktif (ENOENT). Gunakan Mode Lokal Perangkat di Pengaturan Studio atau jalankan server MacBook/Node dengan FFmpeg terpasang.`,
      cause ? { cause } : undefined
    );
    this.name = "FfmpegUnavailableError";
  }
}

export function isFfmpegEnoentError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof FfmpegUnavailableError) return true;
  const anyErr = err as any;
  if (anyErr?.code === "FFMPEG_NOT_AVAILABLE" || anyErr?.code === "ENOENT") return true;
  const msg = String(anyErr?.message || err || "");
  return /FFMPEG_NOT_AVAILABLE|spawn\s+(?:ffmpeg|ffprobe)\s+ENOENT|ENOENT.*(?:ffmpeg|ffprobe)/i.test(msg);
}

let activeUploadOps = 0;
let lastUploadEndedAt = 0;

export function beginUploadActivity(): () => void {
  activeUploadOps++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    activeUploadOps = Math.max(0, activeUploadOps - 1);
    lastUploadEndedAt = Date.now();
  };
}

export function isUploadInProgress(): boolean {
  return activeUploadOps > 0 || Date.now() - lastUploadEndedAt < 1200;
}

async function waitForUploadIdle(maxWaitMs = 45_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  while (isUploadInProgress() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 600));
  }
}

let activeRenderOps = 0;

/** Tandai pipeline/render final aktif agar pekerjaan latar (proxy/normalisasi) mengalah. */
export function beginRenderActivity(): () => void {
  activeRenderOps++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    activeRenderOps = Math.max(0, activeRenderOps - 1);
  };
}

export function isRenderInProgress(): boolean {
  return activeRenderOps > 0;
}

async function waitForBackgroundIdle(maxWaitMs = 30 * 60_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  while ((isRenderInProgress() || isUploadInProgress()) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 800));
  }
}

function isExecutableBinaryFile(candidate: string): boolean {
  try {
    if (!candidate || !fs.existsSync(candidate)) return false;
    const st = fs.statSync(candidate);
    if (!st.isFile()) return false;
    if (process.platform !== "win32") {
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
      } catch {
        fs.chmodSync(candidate, 0o755);
      }
    }
    return true;
  } catch {
    return false;
  }
}

function resolveBundledStaticBinary(bin: "ffmpeg" | "ffprobe"): string | null {
  try {
    if (bin === "ffmpeg") {
      const staticPath = require("ffmpeg-static");
      if (typeof staticPath === "string" && isExecutableBinaryFile(staticPath)) {
        return staticPath;
      }
    } else {
      const staticPkg = require("ffprobe-static");
      const staticPath = staticPkg?.path;
      if (typeof staticPath === "string" && isExecutableBinaryFile(staticPath)) {
        return staticPath;
      }
    }
  } catch {
    // bundled static package optional or unavailable on this platform/arch
  }
  return null;
}

function probeMediaBinaryMajorVersion(candidate: string): number | null {
  try {
    const out = execFileSync(candidate, ["-version"], {
      timeout: 2500,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const m = out.match(/\b(?:ffmpeg|ffprobe)\s+version\s+n?(\d+)\./i);
    if (!m) return null;
    const major = Number.parseInt(m[1], 10);
    return Number.isFinite(major) ? major : null;
  } catch {
    return null;
  }
}

export function resolveMediaBinary(bin: "ffmpeg" | "ffprobe"): string {
  const cached = resolvedBinaryCache.get(bin);
  if (cached && isExecutableBinaryFile(cached)) return cached;

  const envKey = bin === "ffmpeg" ? "FFMPEG_PATH" : "FFPROBE_PATH";
  const envVal = (process.env[envKey] || "").trim();
  if (envVal && isExecutableBinaryFile(envVal)) {
    resolvedBinaryCache.set(bin, envVal);
    return envVal;
  }

  const bundled = resolveBundledStaticBinary(bin);
  const bundledMajor = bundled ? probeMediaBinaryMajorVersion(bundled) : null;

  const exeNames = process.platform === "win32" ? [`${bin}.exe`, bin] : [bin];
  const pathDirs = (process.env.PATH || "")
    .split(path.delimiter)
    .map((d) => d.trim())
    .filter(Boolean);
  const fallbackDirs = [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/opt/local/bin",
  ];
  const searchDirs = [...new Set([...pathDirs, ...fallbackDirs])];

  let legacySystemCandidate: string | null = null;
  for (const dir of searchDirs) {
    for (const name of exeNames) {
      const candidate = path.join(dir, name);
      if (!isExecutableBinaryFile(candidate)) continue;
      if (bundled && (bundledMajor === null || bundledMajor >= 5)) {
        const sysMajor = probeMediaBinaryMajorVersion(candidate);
        if (sysMajor !== null && sysMajor < 5) {
          if (!legacySystemCandidate) legacySystemCandidate = candidate;
          continue;
        }
      }
      resolvedBinaryCache.set(bin, candidate);
      return candidate;
    }
  }

  if (bundled) {
    resolvedBinaryCache.set(bin, bundled);
    return bundled;
  }

  if (legacySystemCandidate) {
    resolvedBinaryCache.set(bin, legacySystemCandidate);
    return legacySystemCandidate;
  }

  return bin;
}

const ffmpegFilterCache = new Map<string, Set<string>>();

export function ffmpegHasFilter(filterName: string): boolean {
  const bin = resolveMediaBinary("ffmpeg");
  let set = ffmpegFilterCache.get(bin);
  if (!set) {
    set = new Set<string>();
    try {
      const out = execFileSync(bin, ["-hide_banner", "-filters"], {
        timeout: 3500,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/^\s*[.A-Z]{2,4}\s+([a-zA-Z0-9_]+)\s+/);
        if (m) set.add(m[1]);
      }
    } catch {
      // leave empty set; caller treats as unavailable
    }
    ffmpegFilterCache.set(bin, set);
  }
  return set.has(filterName);
}

export function clearMediaBinaryCache(): void {
  resolvedBinaryCache.clear();
  ffmpegFilterCache.clear();
  cachedMediaStatus = null;
}

export async function getMediaBinariesStatus(forceRefresh = false): Promise<{
  hasFfmpeg: boolean;
  hasFfprobe: boolean;
  supportsClipcut: boolean;
  ffmpegPath: string | null;
  ffprobePath: string | null;
}> {
  if (!forceRefresh && cachedMediaStatus && Date.now() - cachedMediaStatus.checkedAt < 30_000) {
    return {
      hasFfmpeg: cachedMediaStatus.hasFfmpeg,
      hasFfprobe: cachedMediaStatus.hasFfprobe,
      supportsClipcut: cachedMediaStatus.hasFfmpeg && cachedMediaStatus.hasFfprobe,
      ffmpegPath: cachedMediaStatus.ffmpegPath,
      ffprobePath: cachedMediaStatus.ffprobePath,
    };
  }

  const probeOne = async (bin: "ffmpeg" | "ffprobe"): Promise<{ ok: boolean; resolved: string | null }> => {
    const resolved = resolveMediaBinary(bin);
    try {
      await execFileAsync(resolved, ["-version"], { timeout: 5000, maxBuffer: 512 * 1024 });
      return { ok: true, resolved };
    } catch {
      return { ok: false, resolved: null };
    }
  };

  const [ff, fp] = await Promise.all([probeOne("ffmpeg"), probeOne("ffprobe")]);
  cachedMediaStatus = {
    checkedAt: Date.now(),
    hasFfmpeg: ff.ok,
    hasFfprobe: fp.ok,
    ffmpegPath: ff.resolved,
    ffprobePath: fp.resolved,
  };
  return {
    hasFfmpeg: ff.ok,
    hasFfprobe: fp.ok,
    supportsClipcut: ff.ok && fp.ok,
    ffmpegPath: ff.resolved,
    ffprobePath: fp.resolved,
  };
}

export function setFfmpegMaxConcurrency(limit: number): void {
  ffmpegSemaphore.setLimit(limit);
}

export function computeOptimalFfmpegConcurrency(requestedWorkers = 2): number {
  const cpuCount = Math.max(1, os.cpus()?.length || 2);
  const freeMemGb = memoriTersediaGb();
  const memCapped = freeMemGb < 2.2 ? 1 : freeMemGb < 3.6 ? 2 : Math.max(2, Math.floor(freeMemGb / 1.4));
  const cpuCapped = Math.max(1, Math.min(4, Math.floor(cpuCount / 2) || 1));
  const reqCapped = Math.max(1, Math.min(4, Math.round(requestedWorkers) + 1));
  const optimal = Math.max(1, Math.min(reqCapped, cpuCapped, memCapped));
  return optimal;
}

export function applyAdaptiveFfmpegSemaphoreLimit(requestedWorkers = 2): number {
  const optimal = computeOptimalFfmpegConcurrency(requestedWorkers);
  ffmpegSemaphore.setLimit(optimal);
  return optimal;
}

export function computeBoundedFfmpegThreads(
  activeWorkers = 1,
  cpuCount = Math.max(1, os.cpus()?.length || 4)
): number {
  const workers = Math.max(1, Math.round(activeWorkers || 1));
  if (workers <= 1) return 0;
  return Math.max(1, Math.floor(Math.max(1, cpuCount) / workers));
}

export async function jalankanPerintah(
  cmd: string,
  args: string[],
  cwd?: string,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<{ stdout: string; stderr: string }> {
  const usesLimiter = cmd === "ffmpeg" || cmd === "ffprobe";
  const execCmd =
    cmd === "ffmpeg" || cmd === "ffprobe" ? resolveMediaBinary(cmd) : cmd;
  const release = usesLimiter ? await ffmpegSemaphore.acquire(options?.signal) : null;
  try {
    const { stdout, stderr } = await execFileAsync(execCmd, args, {
      cwd,
      maxBuffer: 32 * 1024 * 1024,
      signal: options?.signal,
      timeout: options?.timeoutMs,
      killSignal: "SIGKILL",
    });
    return { stdout: stdout ?? "", stderr: stderr ?? "" };
  } catch (err: any) {
    if (err?.name === "AbortError" || options?.signal?.aborted) {
      throw new Error(`Proses ${cmd} dibatalkan.`, { cause: err });
    }
    if (usesLimiter && (err?.code === "ENOENT" || /\bENOENT\b/.test(String(err?.message || "")))) {
      throw new FfmpegUnavailableError(cmd, err);
    }
    const stderr = String(err?.stderr || err?.message || "");
    throw new Error(`Perintah gagal (${cmd}): ${stderr.slice(-1500)}`, { cause: err });
  } finally {
    if (release) release();
  }
}

export interface ProgressCommandOptions {
  cwd?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  stallTimeoutMs?: number;
  expectedDurationSec?: number;
  onProgress?: (fraction: number, detail?: { outTimeSec: number; speed?: string }) => void;
}

function parseProgressTimeToSec(lineValue: string): number | null {
  const m = lineValue.trim().match(/^(\d+):(\d+):(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const sec = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return Number.isFinite(sec) && sec >= 0 ? sec : null;
}

export async function jalankanPerintahDenganProgress(
  cmd: string,
  args: string[],
  options?: ProgressCommandOptions
): Promise<{ stdout: string; stderr: string }> {
  const usesLimiter = cmd === "ffmpeg" || cmd === "ffprobe";
  const execCmd =
    cmd === "ffmpeg" || cmd === "ffprobe" ? resolveMediaBinary(cmd) : cmd;
  const release = usesLimiter ? await ffmpegSemaphore.acquire(options?.signal) : null;

  const finalArgs =
    cmd === "ffmpeg" && !args.includes("-progress")
      ? ["-progress", "pipe:1", "-nostats", ...args]
      : [...args];

  const stallMs = Math.max(20_000, options?.stallTimeoutMs ?? 120_000);
  const totalTimeoutMs = options?.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : 0;
  const expectedDur =
    options?.expectedDurationSec && options.expectedDurationSec > 0
      ? options.expectedDurationSec
      : 0;

  try {
    return await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      if (options?.signal?.aborted) {
        reject(new Error(`Proses ${cmd} dibatalkan.`));
        return;
      }

      const child = spawn(execCmd, finalArgs, {
        cwd: options?.cwd,
        stdio: ["ignore", "pipe", "pipe"],
      });

      let settled = false;
      let stdoutBuf = "";
      let stderrTail = "";
      let lastActivityAt = Date.now();
      let lastReportAt = 0;
      let latestOutTimeSec = 0;
      let latestSpeed: string | undefined;
      let lineRemainder = "";

      const killChildHard = () => {
        try {
          child.kill("SIGTERM");
        } catch {
          // ignore
        }
        const forceTimer = setTimeout(() => {
          try {
            if (!child.killed) child.kill("SIGKILL");
          } catch {
            // ignore
          }
        }, 600);
        forceTimer.unref?.();
      };

      const cleanup = () => {
        clearInterval(stallTimer);
        if (hardTimeout) clearTimeout(hardTimeout);
        options?.signal?.removeEventListener("abort", onAbort);
      };

      const failWith = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        killChildHard();
        reject(err);
      };

      const onAbort = () => {
        failWith(new Error(`Proses ${cmd} dibatalkan.`));
      };
      options?.signal?.addEventListener("abort", onAbort, { once: true });

      const hardTimeout = totalTimeoutMs
        ? setTimeout(() => {
            failWith(new Error(`Proses ${cmd} melebihi batas waktu (${Math.round(totalTimeoutMs / 1000)} dtk).`));
          }, totalTimeoutMs)
        : null;
      hardTimeout?.unref?.();

      const stallTimer = setInterval(() => {
        if (Date.now() - lastActivityAt > stallMs) {
          failWith(
            new Error(
              `Proses ${cmd} berhenti merespons selama ${Math.round(stallMs / 1000)} detik.`
            )
          );
        }
      }, 5_000);
      stallTimer.unref?.();

      const emitProgressUpdate = (isEnd = false) => {
        if (!options?.onProgress) return;
        const now = Date.now();
        if (!isEnd && now - lastReportAt < 250) return;
        lastReportAt = now;
        const frac = isEnd
          ? 0.995
          : expectedDur > 0
            ? Math.max(0, Math.min(0.99, latestOutTimeSec / expectedDur))
            : 0;
        try {
          options.onProgress(frac, { outTimeSec: latestOutTimeSec, speed: latestSpeed });
        } catch {
          // ignore callback errors
        }
      };

      child.stdout?.on("data", (chunk: Buffer) => {
        lastActivityAt = Date.now();
        const text = chunk.toString("utf8");
        if (stdoutBuf.length < 256_000) {
          stdoutBuf += text;
        }
        lineRemainder += text;
        const lines = lineRemainder.split(/\r?\n/);
        lineRemainder = lines.pop() ?? "";
        for (const line of lines) {
          const eq = line.indexOf("=");
          if (eq <= 0) continue;
          const k = line.slice(0, eq).trim();
          const v = line.slice(eq + 1).trim();
          if (k === "out_time_us" || k === "out_time_ms") {
            const us = Number(v);
            if (Number.isFinite(us) && us >= 0) {
              latestOutTimeSec = Math.max(latestOutTimeSec, us / 1_000_000);
            }
          } else if (k === "out_time") {
            const parsed = parseProgressTimeToSec(v);
            if (parsed !== null) {
              latestOutTimeSec = Math.max(latestOutTimeSec, parsed);
            }
          } else if (k === "speed") {
            latestSpeed = v;
          } else if (k === "progress") {
            emitProgressUpdate(v === "end");
          }
        }
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        lastActivityAt = Date.now();
        stderrTail += chunk.toString("utf8");
        if (stderrTail.length > 24_000) {
          stderrTail = stderrTail.slice(-20_000);
        }
      });

      child.on("error", (err: any) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (usesLimiter && (err?.code === "ENOENT" || /\bENOENT\b/.test(String(err?.message || "")))) {
          reject(new FfmpegUnavailableError(cmd, err));
          return;
        }
        reject(new Error(`Perintah gagal (${cmd}): ${err.message}`, { cause: err }));
      });

      child.on("close", (code, sig) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (code === 0) {
          emitProgressUpdate(true);
          resolve({ stdout: stdoutBuf, stderr: stderrTail });
          return;
        }
        const detail = stderrTail.trim().slice(-1500) || `exit code=${code ?? sig ?? "unknown"}`;
        reject(new Error(`Perintah gagal (${cmd}): ${detail}`));
      });
    });
  } finally {
    if (release) release();
  }
}

export function jalankanPerintahSync(
  cmd: string,
  args: string[],
  cwd?: string
): { stdout: string; stderr: string } {
  const usesLimiter = cmd === "ffmpeg" || cmd === "ffprobe";
  const execCmd = usesLimiter ? resolveMediaBinary(cmd) : cmd;
  try {
    const stdout = execFileSync(execCmd, args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { stdout: stdout ?? "", stderr: "" };
  } catch (err: any) {
    if (usesLimiter && (err?.code === "ENOENT" || /\bENOENT\b/.test(String(err?.message || "")))) {
      throw new FfmpegUnavailableError(cmd, err);
    }
    const stderr = String(err?.stderr || err?.message || "");
    throw new Error(`Perintah gagal (${cmd}): ${stderr.slice(-1500)}`, { cause: err });
  }
}

function parseFfprobeDurationOutput(stdout: string): number | null {
  for (const rawLine of stdout.split(/\r?\n/)) {
    const val = parseFloat(rawLine.trim());
    if (Number.isFinite(val) && val > 0) return val;
  }
  return null;
}

function parseFfmpegDurationFromStderr(stderr: string): number | null {
  const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
  if (durMatch) {
    const hrs = Number(durMatch[1]);
    const mins = Number(durMatch[2]);
    const secs = Number(durMatch[3]);
    const total = hrs * 3600 + mins * 60 + secs;
    if (Number.isFinite(total) && total > 0) return total;
  }
  const timeMatches = [...stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/gi)];
  const last = timeMatches.at(-1);
  if (last) {
    const total = Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
    if (Number.isFinite(total) && total > 0) return total;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Cache probe in-memory (S5) + dedup in-flight analisis (S2)
//
// Probe ffprobe yang sama (path+size+mtime identik) tidak perlu di-spawn
// berulang dalam satu proses: validasi, normalisasi, dan render sering
// menanyakan durasi/info file yang sama. Kunci menyertakan size+mtime
// sehingga file yang berubah otomatis miss. Hanya hasil yang benar-benar
// terbaca yang disimpan (probe gagal/default tidak di-cache, agar tidak
// meracuni panggilan berikutnya). Nilai yang dikembalikan selalu salinan
// agar mutasi pemanggil tidak mengubah isi cache.
// Kill-switch: KATAKLIP_PROBE_CACHE=0.
// ---------------------------------------------------------------------------

export function probeCacheDinonaktifkan(
  env: Record<string, string | undefined> = process.env
): boolean {
  return String(env.KATAKLIP_PROBE_CACHE || "").trim() === "0";
}

const PROBE_CACHE_MAKS_ENTRI = 512;
const probeCache = new Map<string, unknown>();
const probeInFlight = new Map<string, Promise<unknown>>();

export function clearProbeCache(): void {
  probeCache.clear();
}

export function statistikProbeCache(): { entri: number; inFlight: number } {
  return { entri: probeCache.size, inFlight: probeInFlight.size };
}

function kunciProbe(jenis: string, filePath: string): string | null {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return null;
    return `${jenis}|${path.resolve(filePath)}|${st.size}|${st.mtimeMs}`;
  } catch {
    return null;
  }
}

function simpanProbeCache(kunci: string, hasil: unknown): void {
  probeCache.delete(kunci);
  probeCache.set(kunci, hasil);
  while (probeCache.size > PROBE_CACHE_MAKS_ENTRI) {
    const tertua = probeCache.keys().next().value;
    if (tertua === undefined) break;
    probeCache.delete(tertua);
  }
}

async function denganCacheProbe<T>(
  jenis: string,
  filePath: string,
  kerja: () => Promise<T>,
  layakSimpan: (hasil: T) => boolean,
  salin: (hasil: T) => T
): Promise<T> {
  if (probeCacheDinonaktifkan()) return kerja();
  const kunci = kunciProbe(jenis, filePath);
  if (!kunci) return kerja();
  const tersimpan = probeCache.get(kunci);
  if (tersimpan !== undefined) {
    // Segarkan urutan LRU.
    probeCache.delete(kunci);
    probeCache.set(kunci, tersimpan);
    return salin(tersimpan as T);
  }
  const berjalan = probeInFlight.get(kunci);
  if (berjalan) return salin((await berjalan) as T);
  const janji = (async () => {
    const hasil = await kerja();
    if (layakSimpan(hasil)) simpanProbeCache(kunci, hasil);
    return hasil;
  })();
  probeInFlight.set(kunci, janji);
  try {
    return salin(await janji);
  } finally {
    if (probeInFlight.get(kunci) === janji) probeInFlight.delete(kunci);
  }
}

// Dedup in-flight untuk analisis berat (frame metrics / deteksi adegan):
// panggilan paralel untuk file+parameter yang sama berbagi satu pekerjaan
// ffmpeg. Kunci memakai kunci cache konten yang sudah ada bila cache disk
// aktif, selain itu path+size+mtime. Folder cache ikut kunci agar efek
// samping penulisan cache disk tiap pemanggil tidak hilang. Hasil tiap
// pemanggil disalin agar mutasi satu pemanggil tidak menular ke pemanggil
// lain yang berbagi janji yang sama.
const analisisInFlight = new Map<string, Promise<unknown>>();

function dedupAnalisisInFlight<T>(
  kunci: string,
  kerja: () => Promise<T>,
  salin: (hasil: T) => T
): Promise<T> {
  const berjalan = analisisInFlight.get(kunci);
  if (berjalan) return berjalan.then((hasil) => salin(hasil as T));
  const janji = (async () => kerja())();
  analisisInFlight.set(kunci, janji);
  const bersihkan = () => {
    if (analisisInFlight.get(kunci) === janji) analisisInFlight.delete(kunci);
  };
  janji.then(bersihkan, bersihkan);
  return janji.then((hasil) => salin(hasil));
}

function kunciDedupAnalisis(
  jenis: string,
  videoPath: string,
  suffixCache: string,
  cfg: KonfigurasiData,
  folderCache: string | undefined,
  ekstra = ""
): string {
  let identitas: string;
  try {
    if (cfg.gunakan_cache) {
      identitas = computeFastContentCacheKey(videoPath, suffixCache);
    } else {
      const st = fs.statSync(videoPath);
      identitas = `${path.resolve(videoPath)}|${st.size}|${st.mtimeMs}`;
    }
  } catch {
    identitas = path.resolve(videoPath);
  }
  const folder =
    folderCache && cfg.gunakan_cache ? path.resolve(folderCache) : "-";
  return `${jenis}|${identitas}|cache=${folder}|${ekstra}`;
}

export function durasiFileSync(filePath: string): number {
  const kunci = probeCacheDinonaktifkan() ? null : kunciProbe("durasi", filePath);
  if (kunci) {
    const tersimpan = probeCache.get(kunci);
    if (typeof tersimpan === "number" && tersimpan > 0) return tersimpan;
  }
  const { stdout } = jalankanPerintahSync("ffprobe", [
    "-v",
    "error",
    "-analyzeduration",
    "20M",
    "-probesize",
    "20M",
    "-show_entries",
    "format=duration:stream=duration",
    "-of",
    "default=nw=1:nk=1",
    filePath,
  ]);
  const val = parseFfprobeDurationOutput(stdout);
  if (val !== null) {
    if (kunci) simpanProbeCache(kunci, val);
    return val;
  }
  throw new Error(`Durasi media tidak terbaca untuk ${path.basename(filePath)}`);
}

export async function durasiFile(filePath: string): Promise<number> {
  return denganCacheProbe(
    "durasi",
    filePath,
    () => durasiFileTanpaCache(filePath),
    (durasi) => Number.isFinite(durasi) && durasi > 0,
    (durasi) => durasi
  );
}

async function durasiFileTanpaCache(filePath: string): Promise<number> {
  try {
    const { stdout } = await jalankanPerintah("ffprobe", [
      "-v",
      "error",
      "-analyzeduration",
      "20M",
      "-probesize",
      "20M",
      "-show_entries",
      "format=duration:stream=duration",
      "-of",
      "default=nw=1:nk=1",
      filePath,
    ]);
    const val = parseFfprobeDurationOutput(stdout);
    if (val !== null) return val;
  } catch {
    // try ffmpeg fallback below
  }

  try {
    const execCmd = resolveMediaBinary("ffmpeg");
    let stderrOut = "";
    try {
      const res = await execFileAsync(execCmd, ["-hide_banner", "-i", filePath, "-f", "null", "-"], {
        maxBuffer: 16 * 1024 * 1024,
        timeout: 18000,
        killSignal: "SIGKILL",
      });
      stderrOut = `${res.stdout || ""}\n${res.stderr || ""}`;
    } catch (err: any) {
      stderrOut = String(err?.stderr || err?.message || "");
    }
    const fallbackDur = parseFfmpegDurationFromStderr(stderrOut);
    if (fallbackDur !== null) return fallbackDur;
  } catch {
    // ignore
  }

  throw new Error(`Durasi media tidak terbaca untuk ${path.basename(filePath)}`);
}

export async function hasValidVideoStream(videoPath: string): Promise<boolean> {
  try {
    const { stdout } = await jalankanPerintah(
      "ffprobe",
      [
        "-v",
        "error",
        "-analyzeduration",
        "20M",
        "-probesize",
        "20M",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=codec_type,width,height",
        "-of",
        "json",
        videoPath,
      ],
      undefined,
      { timeoutMs: 18000 }
    );
    const parsed = JSON.parse(stdout || "{}");
    const st = parsed?.streams?.[0];
    if (st && st.codec_type === "video" && Number(st.width) >= 16 && Number(st.height) >= 16) {
      return true;
    }
  } catch {
    // try 1-frame decode fallback below
  }

  try {
    await jalankanPerintah(
      "ffmpeg",
      ["-v", "error", "-i", videoPath, "-map", "0:v:0", "-frames:v", "1", "-f", "null", "-"],
      undefined,
      { timeoutMs: 18000 }
    );
    return true;
  } catch {
    return false;
  }
}

export async function deteksiInfoVideo(videoPath: string): Promise<InfoVideo> {
  return denganCacheProbe(
    "info",
    videoPath,
    () => deteksiInfoVideoTanpaCache(videoPath),
    // Hanya cache bila stream benar-benar terbaca (codec_name ada);
    // hasil default 1080x1920 dari probe gagal tidak boleh di-cache.
    (info) =>
      info.lebar >= 16 &&
      info.tinggi >= 16 &&
      Boolean((info as unknown as Record<string, unknown>).codec_name),
    (info) => ({ ...info })
  );
}

async function deteksiInfoVideoTanpaCache(videoPath: string): Promise<InfoVideo> {
  let data: any;
  try {
    const { stdout } = await jalankanPerintah("ffprobe", [
      "-v",
      "error",
      "-analyzeduration",
      "20M",
      "-probesize",
      "20M",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=codec_name,width,height,avg_frame_rate,r_frame_rate,color_transfer,color_primaries,color_space,color_range,pix_fmt,bits_per_raw_sample:stream_side_data=side_data_type,rotation",
      "-of",
      "json",
      videoPath,
    ]);
    data = JSON.parse(stdout || "{}");
  } catch {
    try {
      const { stdout } = await jalankanPerintah("ffprobe", [
        "-v",
        "error",
        "-analyzeduration",
        "20M",
        "-probesize",
        "20M",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=codec_name,width,height,avg_frame_rate,r_frame_rate,color_transfer,color_primaries,color_space,color_range,pix_fmt,bits_per_raw_sample:stream_tags=rotate",
        "-of",
        "json",
        videoPath,
      ]);
      data = JSON.parse(stdout || "{}");
    } catch {
      data = {};
    }
  }

  const streams = data.streams || [];
  const st = streams[0] || {};
  let w = Number(st.width || 1080);
  let h = Number(st.height || 1920);
  const sideList: any[] = st.side_data_list || [];
  const sideTypes = sideList.map((sd) => String(sd.side_data_type || "").toLowerCase());
  let rotated90 = false;
  for (const sd of sideList) {
    if (sd.rotation != null) {
      const rot = Number(sd.rotation);
      if (Number.isFinite(rot) && Math.abs(rot) % 180 === 90) {
        rotated90 = true;
      }
    }
  }
  if (!rotated90 && st.tags?.rotate != null) {
    const rot = Number(st.tags.rotate);
    if (Number.isFinite(rot) && Math.abs(rot) % 180 === 90) {
      rotated90 = true;
    }
  }
  if (rotated90) {
    [w, h] = [h, w];
  }

  const trc = String(st.color_transfer || "").trim().toLowerCase();
  const prim = String(st.color_primaries || "").trim().toLowerCase();
  const space = String(st.color_space || "").trim().toLowerCase();
  const crange = String(st.color_range || "").trim().toLowerCase();
  const pixFmt = String(st.pix_fmt || "yuv420p").trim().toLowerCase();

  let bitDepth = 8;
  if (st.bits_per_raw_sample != null) {
    const parsed = Number(st.bits_per_raw_sample);
    if (Number.isFinite(parsed) && parsed > 0) bitDepth = parsed;
  } else if (/(12le|12be|p012|p12)/.test(pixFmt)) {
    bitDepth = 12;
  } else if (/(10le|10be|p010|p10)/.test(pixFmt)) {
    bitDepth = 10;
  }

  const isHdr =
    ["arib-std-b67", "smpte2084", "smpte428"].includes(trc) ||
    ((prim === "bt2020" || space.includes("2020")) && bitDepth >= 10) ||
    sideTypes.some((s) => s.includes("dolby vision") || s.includes("mastering display"));

  const parseRate = (raw: unknown): number => {
    const str = String(raw || "").trim();
    if (!str || str === "0/0") return 0;
    if (str.includes("/")) {
      const [num, den] = str.split("/").map(Number);
      if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
        return num / den;
      }
    }
    const n = Number(str);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const fpsVal = parseRate(st.avg_frame_rate) || parseRate(st.r_frame_rate) || 30;

  return {
    // codec_name tidak ada di tipe InfoVideo; ditempel untuk keputusan
    // normalisasi sumber (codec bermasalah) tanpa mengubah tipe bersama.
    ...({ codec_name: String(st.codec_name || "").trim().toLowerCase() } as Record<string, string>),
    lebar: w,
    tinggi: h,
    fps: Number(Math.max(1, Math.min(240, fpsVal)).toFixed(2)),
    color_transfer: trc,
    color_primaries: prim,
    color_space: space,
    color_range: crange,
    pix_fmt: pixFmt,
    bit_depth: bitDepth,
    is_hdr: isHdr,
  };
}

export async function ambilThumbnailSlot(
  videoPath: string,
  waktuDetik: number,
  folderProyek: string
): Promise<string> {
  const absV = path.resolve(videoPath);
  if (!fs.existsSync(absV)) {
    throw new Error(`Video tidak ditemukan untuk thumbnail: ${absV}`);
  }

  const key = crypto
    .createHash("sha256")
    .update(`${absV}:${waktuDetik.toFixed(2)}`)
    .digest("hex")
    .slice(0, 20);
  const folderThumb = path.join(folderProyek, "_cache", "web_thumbs");
  fs.mkdirSync(folderThumb, { recursive: true });
  const outJpg = path.join(folderThumb, `${key}.jpg`);

  if (fs.existsSync(outJpg) && fs.statSync(outJpg).size > 500) {
    return outJpg;
  }

  await jalankanPerintah("ffmpeg", [
    "-y",
    "-ss",
    Math.max(0, waktuDetik).toFixed(3),
    "-i",
    absV,
    "-frames:v",
    "1",
    "-vf",
    "scale=270:-2",
    "-q:v",
    "4",
    outJpg,
  ]);
  return outJpg;
}

export function cleanupWebThumbCache(folderProyek: string, maxFiles = 250): void {
  const folderThumb = path.join(folderProyek, "_cache", "web_thumbs");
  if (!fs.existsSync(folderThumb)) return;
  try {
    const entries = fs
      .readdirSync(folderThumb)
      .filter((f) => f.endsWith(".jpg"))
      .map((f) => {
        const fp = path.join(folderThumb, f);
        return { fp, mtimeMs: fs.statSync(fp).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (let i = maxFiles; i < entries.length; i++) {
      try {
        fs.unlinkSync(entries[i].fp);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

export async function deteksiJedaAudio(
  audioPath: string,
  durAudio: number,
  opts?: { noiseDb?: number; minDur?: number }
): Promise<Array<{ start: number; end: number }>> {
  const noiseDb = Number.isFinite(opts?.noiseDb) ? Number(opts!.noiseDb) : -38;
  const minDur = Number.isFinite(opts?.minDur) ? Math.max(0.08, Number(opts!.minDur)) : 0.16;
  const release = await ffmpegSemaphore.acquire();
  try {
    const { stderr } = await execFileAsync(
      resolveMediaBinary("ffmpeg"),
      [
        "-i",
        audioPath,
        "-af",
        `silencedetect=noise=${noiseDb}dB:d=${minDur.toFixed(2)}`,
        "-f",
        "null",
        "-",
      ],
      { maxBuffer: 16 * 1024 * 1024 }
    );
    const silences: Array<{ start: number; end: number }> = [];
    const lines = (stderr || "").split("\n");
    let currentStart: number | null = null;
    for (const line of lines) {
      const ms = line.match(/silence_start:\s*([0-9.]+)/);
      if (ms) {
        currentStart = parseFloat(ms[1]);
      }
      const me = line.match(/silence_end:\s*([0-9.]+)/);
      if (me) {
        const endVal = parseFloat(me[1]);
        const startVal = currentStart ?? Math.max(0, endVal - 0.25);
        silences.push({ start: startVal, end: endVal });
        currentStart = null;
      }
    }
    if (currentStart !== null && currentStart < durAudio) {
      silences.push({ start: currentStart, end: durAudio });
    }
    return silences;
  } catch {
    return [];
  } finally {
    release();
  }
}

/**
 * Dual-pass breath-gap & energy-valley detector:
 * Combines FFmpeg silencedetect (-32dB / 0.08s micro-breath pauses) with 25ms PCM RMS
 * energy valleys so fast natural narration still reveals safe inter-phrase breath dips.
 */
/**
 * Gelombang 23: cache analisis audio VO per identitas file
 * (path+ukuran+mtime). Hasil deteksi jeda/puncak deterministik dari isi
 * file yang sama, jadi generate/variasi berikutnya tidak perlu spawn
 * empat ffmpeg audio lagi. Hanya hasil tidak kosong yang di-cache agar
 * kegagalan sesaat tidak terkunci sebagai "tidak ada jeda".
 */
function pathCacheAnalisisAudioVo(
  audioPath: string,
  jenis: string,
  folderCache?: string
): string | null {
  if (!folderCache) return null;
  try {
    const st = fs.statSync(audioPath);
    const key = crypto
      .createHash("sha256")
      .update(`${path.resolve(audioPath)}:${st.size}:${st.mtimeMs}:${jenis}_g23_v1`)
      .digest("hex")
      .slice(0, 20);
    fs.mkdirSync(folderCache, { recursive: true });
    return path.join(folderCache, `${jenis}_${key}.json`);
  } catch {
    return null;
  }
}

function bacaCacheAnalisisAudioVo<T>(cacheFile: string | null): T | null {
  if (!cacheFile) return null;
  try {
    if (fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      if (Array.isArray(cached) && cached.length) return cached as T;
    }
  } catch {
    // cache rusak: analisis ulang
  }
  return null;
}

function tulisCacheAnalisisAudioVo(cacheFile: string | null, hasil: unknown[]): void {
  if (!cacheFile || !hasil.length) return;
  try {
    fs.writeFileSync(cacheFile, JSON.stringify(hasil), "utf8");
  } catch {
    // ignore cache write failure
  }
}

export async function deteksiJedaMikroDanEnergi(
  audioPath: string,
  durAudio: number,
  folderCache?: string
): Promise<Array<{ start: number; end: number }>> {
  const cacheFileVo = pathCacheAnalisisAudioVo(
    audioPath,
    `jeda_vo_${durAudio.toFixed(3)}`,
    folderCache
  );
  const jedaCache = bacaCacheAnalisisAudioVo<Array<{ start: number; end: number }>>(
    cacheFileVo
  );
  if (jedaCache) return jedaCache;
  const [macroSilences, microSilences] = await Promise.all([
    deteksiJedaAudio(audioPath, durAudio, { noiseDb: -32, minDur: 0.22 }),
    deteksiJedaAudio(audioPath, durAudio, { noiseDb: -28, minDur: 0.075 }),
  ]);

  let valleys: Array<{ start: number; end: number }> = [];
  try {
    const rate = 4000;
    const pcm = await jalankanPerintahBuffer("ffmpeg", [
      "-v",
      "error",
      "-i",
      audioPath,
      "-ac",
      "1",
      "-ar",
      String(rate),
      "-f",
      "f32le",
      "-",
    ]);
    const totalSamples = Math.floor(pcm.length / 4);
    const winSamples = Math.max(1, Math.floor(rate * 0.020)); // 20ms windows
    const rmsArr: number[] = [];
    for (let i = 0; i + winSamples <= totalSamples; i += winSamples) {
      let sq = 0;
      for (let j = 0; j < winSamples; j++) {
        const v = pcm.readFloatLE((i + j) * 4);
        sq += v * v;
      }
      rmsArr.push(Math.sqrt(sq / winSamples));
    }
    const sortedRms = [...rmsArr].sort((a, b) => a - b);
    const noiseFloor = sortedRms.length
      ? sortedRms[Math.floor(sortedRms.length * 0.1)]
      : 0.002;
    const active = sortedRms.filter((r) => r > Math.max(0.004, noiseFloor * 2.2));
    const speechMed = active.length ? active[Math.floor(active.length * 0.5)] : 0.02;
    // Adaptive threshold anchored between room noise floor and median speech level
    const dipThresh = Math.max(
      0.0035,
      Math.min(speechMed * 0.24, Math.max(noiseFloor * 1.65, speechMed * 0.14))
    );
    let dipStart: number | null = null;
    for (let idx = 0; idx < rmsArr.length; idx++) {
      const t = idx * 0.020;
      if (rmsArr[idx] <= dipThresh) {
        if (dipStart === null) dipStart = t;
      } else if (dipStart !== null) {
        if (t - dipStart >= 0.085) {
          valleys.push({
            start: Number(dipStart.toFixed(3)),
            end: Number(t.toFixed(3)),
          });
        }
        dipStart = null;
      }
    }
    if (dipStart !== null && durAudio - dipStart >= 0.085) {
      valleys.push({
        start: Number(dipStart.toFixed(3)),
        end: Number(durAudio.toFixed(3)),
      });
    }
  } catch {
    valleys = [];
  }

  const combined = [...macroSilences, ...microSilences, ...valleys]
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start + 0.065)
    .sort((a, b) => a.start - b.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const s of combined) {
    const prev = merged[merged.length - 1];
    if (prev && s.start <= prev.end + 0.04) {
      prev.end = Math.max(prev.end, s.end);
    } else {
      merged.push({ start: s.start, end: s.end });
    }
  }
  tulisCacheAnalisisAudioVo(cacheFileVo, merged);
  return merged;
}

/**
 * Detects hard scene cuts / sudden whip-pan transitions inside a source video
 * using FFmpeg's `select='gt(scene,threshold)'` metadata output.
 */
export async function deteksiShotBoundariesFFmpeg(
  videoPath: string,
  durasi: number,
  threshold = 0.28
): Promise<number[]> {
  if (!videoPath || !fs.existsSync(videoPath) || durasi < 0.8) return [];
  const safeThresh = Math.max(0.18, Math.min(0.6, threshold));
  try {
    const { stderr } = await jalankanPerintah(
      "ffmpeg",
      [
        "-v",
        "info",
        "-i",
        videoPath,
        "-an",
        "-vf",
        `scale=160:-2,select='gt(scene,${safeThresh.toFixed(2)})',showinfo`,
        "-f",
        "null",
        "-",
      ],
      undefined,
      { timeoutMs: 14_000 }
    );
    const cuts: number[] = [];
    const lines = String(stderr || "").split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/pts_time:\s*([0-9]+(?:\.[0-9]+)?)/i);
      if (!m) continue;
      const t = Number(m[1]);
      if (Number.isFinite(t) && t > 0.12 && t < durasi - 0.12) {
        if (!cuts.length || t - cuts[cuts.length - 1] >= 0.25) {
          cuts.push(Number(t.toFixed(3)));
        }
      }
    }
    return cuts;
  } catch {
    return [];
  }
}

export interface ThreePointCheckResult {
  passed: boolean;
  startBad: boolean;
  midBad: boolean;
  endBad: boolean;
  trimStartSec: number;
  trimEndSec: number;
  reason: string | null;
}

/** Statistik luma/kontras satu frame gray 48x48 pada offset buffer. */
export function statistikFrameGray48(
  buf: Buffer,
  offset = 0
): { luma: number; contrast: number } | null {
  if (buf.length - offset < 48 * 48) return null;
  let sum = 0;
  let sq = 0;
  const n = 48 * 48;
  for (let i = 0; i < n; i++) {
    const v = buf[offset + i] / 255;
    sum += v;
    sq += v * v;
  }
  const mean = sum / n;
  const variance = Math.max(0, sq / n - mean * mean);
  return { luma: mean, contrast: Math.sqrt(variance) };
}

function hasilTigaTitik(
  startSec: number,
  endSec: number,
  dur: number,
  sStat: { luma: number; contrast: number } | null,
  mStat: { luma: number; contrast: number } | null,
  eStat: { luma: number; contrast: number } | null
): ThreePointCheckResult {
  const isPointBad = (pt: { luma: number; contrast: number } | null) =>
    pt != null && (pt.luma < 0.08 || pt.luma > 0.94 || pt.contrast < 0.035);
  const startBad = isPointBad(sStat);
  const midBad = isPointBad(mStat);
  const endBad = isPointBad(eStat);
  if (!startBad && !midBad && !endBad) {
    return {
      passed: true,
      startBad: false,
      midBad: false,
      endBad: false,
      trimStartSec: startSec,
      trimEndSec: endSec,
      reason: null,
    };
  }
  const trimStartSec = startBad && !midBad ? Number(Math.min(endSec - 0.5, startSec + dur * 0.18).toFixed(3)) : startSec;
  const trimEndSec = endBad && !midBad ? Number(Math.max(trimStartSec + 0.5, endSec - dur * 0.18).toFixed(3)) : endSec;
  const reasons: string[] = [];
  if (startBad) reasons.push("awal gelap/kosong");
  if (midBad) reasons.push("tengah gelap/kosong");
  if (endBad) reasons.push("akhir gelap/kosong");
  return {
    passed: !midBad && (!startBad || !endBad),
    startBad,
    midBad,
    endBad,
    trimStartSec,
    trimEndSec,
    reason: reasons.join(", "),
  };
}

/**
 * Fast 3-point edge verification (12%, 50%, 88%) over a candidate slice using raw gray frames
 * to detect black frames, blown-out flashes, or sudden blank/empty-wall dips at slice edges.
 */
export async function verifikasiTigaTitikKlip(
  videoPath: string,
  startSec: number,
  endSec: number
): Promise<ThreePointCheckResult> {
  const dur = Math.max(0.25, endSec - startSec);
  const defaultOk: ThreePointCheckResult = {
    passed: true,
    startBad: false,
    midBad: false,
    endBad: false,
    trimStartSec: startSec,
    trimEndSec: endSec,
    reason: null,
  };
  if (!videoPath || !fs.existsSync(videoPath) || dur < 0.45) return defaultOk;

  const sampleAt = async (tSec: number): Promise<{ luma: number; contrast: number } | null> => {
    try {
      const buf = await jalankanPerintahBuffer(
        "ffmpeg",
        [
          "-v",
          "error",
          "-ss",
          Math.max(0, tSec).toFixed(3),
          "-i",
          videoPath,
          "-frames:v",
          "1",
          "-vf",
          "scale=48:48:flags=area,format=gray",
          "-f",
          "rawvideo",
          "-",
        ],
        6_000
      );
      return statistikFrameGray48(buf);
    } catch {
      return null;
    }
  };

  const tStart = startSec + dur * 0.1;
  const tMid = startSec + dur * 0.5;
  const tEnd = startSec + dur * 0.9;
  const [sStat, mStat, eStat] = await Promise.all([
    sampleAt(tStart),
    sampleAt(tMid),
    sampleAt(tEnd),
  ]);

  return hasilTigaTitik(startSec, endSec, dur, sStat, mStat, eStat);
}

/**
 * Gelombang 17: verifikasi tiga titik untuk banyak jendela pada file
 * yang sama dalam SATU pass decode.
 *
 * Cara lama memanggil verifikasiTigaTitikKlip per slot: 10 slot = 30
 * proses ffmpeg yang masing-masing seek+decode dari keyframe terdekat,
 * dan itu mendominasi Auto-QC sesudah render 1080p. Di sini frame yang
 * sama persis (indeks frame dari waktu titik yang sama: awal+10%,
 * tengah, akhir-10%) dipilih dengan filter select dalam satu decode,
 * diskala 48x48 gray yang sama, dan dinilai dengan ambang yang sama.
 * Melempar error bila jumlah frame hasil tidak persis sejumlah titik
 * unik yang diminta, agar pemanggil jatuh ke cara per slot lama.
 */
/**
 * Gelombang 23: expr select + indeks frame titik tiga (awal+10%, tengah,
 * akhir-10%) untuk banyak jendela. Dipakai batch tiga titik dan scan QC
 * gabungan satu decode; indeks frame persis sama dengan jalur lama.
 */
export function bangunExprSelectTigaTitik(
  windows: Array<{ startSec: number; endSec: number }>,
  fps: number
): { exprSelect: string; indeksUnik: number[] } {
  const fpsAman = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const titikPerJendela = titikTigaTitikPerJendela(windows, fpsAman);
  const indeksUnik = [...new Set(titikPerJendela.flatMap((t) => t || []))].sort(
    (a, b) => a - b
  );
  return {
    exprSelect: indeksUnik.map((n) => `eq(n\\,${n})`).join("+"),
    indeksUnik,
  };
}

function titikTigaTitikPerJendela(
  windows: Array<{ startSec: number; endSec: number }>,
  fpsAman: number
): Array<[number, number, number] | null> {
  return windows.map((w) => {
    const dur = Math.max(0.25, w.endSec - w.startSec);
    if (dur < 0.45) return null;
    const idx = (t: number) => Math.max(0, Math.round(t * fpsAman));
    return [
      idx(w.startSec + dur * 0.1),
      idx(w.startSec + dur * 0.5),
      idx(w.startSec + dur * 0.9),
    ];
  });
}

/**
 * Nilai buffer frame gray 48x48 hasil select titik tiga. Null bila
 * jumlah frame tidak persis sejumlah titik unik (pemanggil fallback).
 */
export function hasilTigaTitikDariBuffer(
  buf: Buffer,
  windows: Array<{ startSec: number; endSec: number }>,
  fps: number
): ThreePointCheckResult[] | null {
  const fpsAman = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const hasil: ThreePointCheckResult[] = windows.map((w) => ({
    passed: true,
    startBad: false,
    midBad: false,
    endBad: false,
    trimStartSec: w.startSec,
    trimEndSec: w.endSec,
    reason: null,
  }));
  const titikPerJendela = titikTigaTitikPerJendela(windows, fpsAman);
  const indeksUnik = [...new Set(titikPerJendela.flatMap((t) => t || []))].sort(
    (a, b) => a - b
  );
  const ukuranFrame = 48 * 48;
  if (buf.length !== indeksUnik.length * ukuranFrame) return null;
  const statPerIndeks = new Map<number, { luma: number; contrast: number } | null>();
  indeksUnik.forEach((n, i) => {
    statPerIndeks.set(n, statistikFrameGray48(buf, i * ukuranFrame));
  });
  windows.forEach((w, i) => {
    const titik = titikPerJendela[i];
    if (!titik) return;
    const dur = Math.max(0.25, w.endSec - w.startSec);
    hasil[i] = hasilTigaTitik(
      w.startSec,
      w.endSec,
      dur,
      statPerIndeks.get(titik[0]) ?? null,
      statPerIndeks.get(titik[1]) ?? null,
      statPerIndeks.get(titik[2]) ?? null
    );
  });
  return hasil;
}

export async function verifikasiTigaTitikBatch(
  videoPath: string,
  windows: Array<{ startSec: number; endSec: number }>,
  fps: number
): Promise<ThreePointCheckResult[]> {
  const fpsAman = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const hasil: ThreePointCheckResult[] = windows.map((w) => ({
    passed: true,
    startBad: false,
    midBad: false,
    endBad: false,
    trimStartSec: w.startSec,
    trimEndSec: w.endSec,
    reason: null,
  }));
  if (!videoPath || !fs.existsSync(videoPath) || !windows.length) return hasil;

  const { exprSelect, indeksUnik } = bangunExprSelectTigaTitik(windows, fpsAman);
  if (!indeksUnik.length) return hasil;
  const jalan = (inputArgs: string[]) =>
    jalankanPerintahBuffer(
      "ffmpeg",
      [
        "-v",
        "error",
        ...inputArgs,
        "-i",
        videoPath,
        "-an",
        "-vf",
        `select='${exprSelect}',scale=48:48:flags=area,format=gray`,
        "-fps_mode",
        "vfr",
        "-f",
        "rawvideo",
        "-",
      ],
      60_000
    );
  const hwArgs = await argumenDecodeAnalisisHwaccel();
  let buf: Buffer;
  try {
    buf = await jalan(hwArgs);
  } catch (hwErr) {
    if (!hwArgs.length) throw hwErr;
    tandaiDecodeAnalisisHwaccelGagal();
    buf = await jalan([]);
  }
  const dariBuffer = hasilTigaTitikDariBuffer(buf, windows, fpsAman);
  if (!dariBuffer) {
    throw new Error(
      `Batch tiga titik: ${buf.length / (48 * 48)} frame diterima, ${indeksUnik.length} diminta.`
    );
  }
  return dariBuffer;
}

/**
 * Gelombang 23: batch tiga titik dengan cache hasil per identitas file +
 * daftar jendela. Jendela kandidat event vision sama pada generate
 * berikutnya (event vision sendiri ter-cache), jadi verifikasi tidak
 * perlu decode ulang footage panjang tiap generate. Hasil yang di-cache
 * persis hasil batch; kegagalan batch tetap melempar agar pemanggil
 * jatuh ke cara per klip lama dan tidak ikut ter-cache.
 */
export async function verifikasiTigaTitikBatchTerCache(
  videoPath: string,
  windows: Array<{ startSec: number; endSec: number }>,
  fps: number,
  folderCache?: string
): Promise<ThreePointCheckResult[]> {
  let cacheFile: string | null = null;
  if (folderCache && windows.length) {
    try {
      const st = fs.statSync(videoPath);
      const sigJendela = windows
        .map((w) => `${w.startSec.toFixed(3)}-${w.endSec.toFixed(3)}`)
        .join(",");
      const key = crypto
        .createHash("sha256")
        .update(
          `${path.resolve(videoPath)}:${st.size}:${st.mtimeMs}:fps=${fps}:${sigJendela}:tiga_titik_g23_v1`
        )
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `tiga_titik_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (Array.isArray(cached) && cached.length === windows.length) {
          return cached as ThreePointCheckResult[];
        }
      }
    } catch {
      cacheFile = null;
    }
  }
  const hasil = await verifikasiTigaTitikBatch(videoPath, windows, fps);
  if (cacheFile) {
    try {
      fs.writeFileSync(cacheFile, JSON.stringify(hasil), "utf8");
    } catch {
      // ignore cache write failure
    }
  }
  return hasil;
}

function computeFastContentCacheKey(filePath: string, suffix: string): string {
  const st = fs.statSync(filePath);
  const hash = crypto.createHash("sha256");
  hash.update(`v3:${st.size}:${suffix}:`);
  try {
    const chunkSize = 64 * 1024;
    const fd = fs.openSync(filePath, "r");
    try {
      const head = Buffer.alloc(Math.min(chunkSize, st.size));
      if (head.length > 0) {
        fs.readSync(fd, head, 0, head.length, 0);
        hash.update(head);
      }
      if (st.size > chunkSize) {
        const tailLen = Math.min(chunkSize, st.size - chunkSize);
        const tail = Buffer.alloc(tailLen);
        fs.readSync(fd, tail, 0, tailLen, Math.max(0, st.size - tailLen));
        hash.update(tail);
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    hash.update(`${path.resolve(filePath)}:${st.mtimeMs}`);
  }
  return hash.digest("hex").slice(0, 20);
}

// ---------------------------------------------------------------------------
// Gelombang 23 (efektivitas render): analisis video gabungan satu decode.
//
// Sebelumnya tiap footage dingin di-decode penuh tiga kali: deteksi adegan
// (scale 320 + select scene, fps penuh), metrik gray 6fps, dan warmth RGB
// 3fps — ketiganya paralel sehingga berebut CPU/thread decode. Kini satu
// proses ffmpeg dengan split=3 menghasilkan ketiga keluaran dari satu
// decode: filter tiap cabang persis sama, buffer gray/RGB identik byte per
// byte, dan pts_time showinfo yang sama (terverifikasi di test G23).
// File cache adegan/frame yang ditulis sama persis dengan jalur lama,
// jadi cache lama tetap terbaca dan sebaliknya. Kegagalan jalur gabungan
// jatuh ke jalur lama terpisah; kill-switch KATAKLIP_ANALISIS_GABUNGAN=0.
// ---------------------------------------------------------------------------

export function analisisGabunganDinonaktifkanDariEnv(
  env: Record<string, string | undefined> = process.env
): boolean {
  const v = String(env.KATAKLIP_ANALISIS_GABUNGAN || "").trim().toLowerCase();
  return v === "0" || v === "false" || v === "off" || v === "no";
}

function pathCacheAdegan(
  videoPath: string,
  cfg: KonfigurasiData,
  folderCache?: string
): string | null {
  if (!folderCache || !cfg.gunakan_cache) return null;
  try {
    const key = computeFastContentCacheKey(videoPath, `${cfg.batas_adegan_panjang}:adegan_v3`);
    fs.mkdirSync(folderCache, { recursive: true });
    return path.join(folderCache, `adegan_${key}.json`);
  } catch {
    return null;
  }
}

function bacaCacheAdegan(cacheFile: string | null): Array<[number, number]> | null {
  if (!cacheFile) return null;
  try {
    if (fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      if (Array.isArray(cached) && cached.length) return cached;
    }
  } catch {
    // cache rusak: analisis ulang
  }
  return null;
}

function pathCacheFrameMetrics(
  videoPath: string,
  cfg: KonfigurasiData,
  folderCache?: string
): string | null {
  if (!folderCache || !cfg.gunakan_cache) return null;
  try {
    const key = computeFastContentCacheKey(videoPath, "frames160_v8_g19");
    fs.mkdirSync(folderCache, { recursive: true });
    return path.join(folderCache, `frames_${key}.json`);
  } catch {
    return null;
  }
}

function bacaCacheFrameMetrics(cacheFile: string | null): FrameVisualMetric[] | null {
  if (!cacheFile) return null;
  try {
    if (fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      if (Array.isArray(cached) && cached.length) return cached;
    }
  } catch {
    // cache rusak: analisis ulang
  }
  return null;
}

/** Parse hard cut dari stderr showinfo; aturan persis jalur lama. */
function parseHardCutsAdegan(
  stderr: string,
  trimStart: number,
  trimEnd: number
): number[] {
  const hardCuts: number[] = [trimStart];
  const reTime = /pts_time:([0-9.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = reTime.exec(stderr || "")) !== null) {
    const t = parseFloat(m[1]);
    if (Number.isFinite(t) && t > trimStart + 0.7 && t < trimEnd - 0.7) {
      if (t - hardCuts[hardCuts.length - 1] >= 1.0) {
        hardCuts.push(t);
      }
    }
  }
  hardCuts.push(trimEnd);
  return hardCuts;
}

/**
 * Susun segmen adegan dari hard cut + metrik frame (lembah gerak).
 * Logika persis deteksiAdeganVideoInternal lama, diekstrak agar jalur
 * gabungan memakai penyusunan yang sama persis.
 */
function susunSegmenAdegan(
  hardCuts: number[],
  trimStart: number,
  trimEnd: number,
  durasi: number,
  cfg: KonfigurasiData,
  frameMetrics: FrameVisualMetric[]
): Array<[number, number]> {
  const maxUnitSpan = Math.min(Math.max(cfg.batas_adegan_panjang || 5.0, cfg.durasi_maks || 4.0), 5.2);
  const refinedSegs: Array<[number, number]> = [];

  for (let i = 0; i < hardCuts.length - 1; i++) {
    const segA = hardCuts[i];
    const segB = hardCuts[i + 1];
    const segDur = segB - segA;
    if (segDur < 0.75) continue;

    if (segDur <= maxUnitSpan) {
      refinedSegs.push([Number(segA.toFixed(3)), Number(segB.toFixed(3))]);
      continue;
    }

    let cursor = segA;
    while (segB - cursor > maxUnitSpan) {
      const target = cursor + Math.min(2.6, maxUnitSpan * 0.72);
      const minCut = cursor + 1.35;
      const maxCut = Math.min(segB - 1.25, cursor + maxUnitSpan);
      let bestCut = Math.max(minCut, Math.min(maxCut, target));

      if (frameMetrics.length && maxCut > minCut + 0.2) {
        let bestValleyScore = Infinity;
        for (const fm of frameMetrics) {
          if (fm.t < minCut || fm.t > maxCut) continue;
          const distPenalty = Math.abs(fm.t - target) * 0.14;
          const blurPenalty = fm.sharpness < 0.2 ? -0.15 : 0;
          const valleyScore = fm.motion + distPenalty + blurPenalty;
          if (valleyScore < bestValleyScore) {
            bestValleyScore = valleyScore;
            bestCut = fm.t;
          }
        }
      }

      if (bestCut - cursor >= 0.8 && segB - bestCut >= 0.8) {
        refinedSegs.push([Number(cursor.toFixed(3)), Number(bestCut.toFixed(3))]);
        cursor = bestCut;
      } else {
        break;
      }
    }

    if (segB - cursor >= 0.75) {
      refinedSegs.push([Number(cursor.toFixed(3)), Number(segB.toFixed(3))]);
    }
  }

  let hasil: Array<[number, number]> = refinedSegs;
  if (!hasil.length) {
    const step = Math.max(2.0, Math.min(maxUnitSpan, durasi));
    const segs: Array<[number, number]> = [];
    let t = trimStart;
    while (t < trimEnd - 0.5) {
      const nextT = Math.min(trimEnd, t + step);
      if (nextT - t >= 0.75) segs.push([Number(t.toFixed(3)), Number(nextT.toFixed(3))]);
      t = nextT;
    }
    hasil = segs.length ? segs : [[0, Math.max(0.5, durasi)]];
  }
  return hasil;
}

export async function deteksiAdeganVideo(
  videoPath: string,
  durasi: number,
  cfg: KonfigurasiData,
  folderCache?: string
): Promise<Array<[number, number]>> {
  // Parameter yang memengaruhi hasil ikut kunci: dua panggilan paralel
  // dengan durasi/batas berbeda tidak boleh berbagi hasil.
  const kunci = kunciDedupAnalisis(
    "adegan",
    videoPath,
    `${cfg.batas_adegan_panjang}:adegan_v3`,
    cfg,
    folderCache,
    `dur=${durasi}|batas=${cfg.batas_adegan_panjang}|maks=${cfg.durasi_maks}`
  );
  return dedupAnalisisInFlight(
    kunci,
    () => deteksiAdeganVideoInternal(videoPath, durasi, cfg, folderCache),
    (segs) => segs.map((s) => [s[0], s[1]] as [number, number])
  );
}

async function deteksiAdeganVideoInternal(
  videoPath: string,
  durasi: number,
  cfg: KonfigurasiData,
  folderCache?: string
): Promise<Array<[number, number]>> {
  const cacheFile = pathCacheAdegan(videoPath, cfg, folderCache);
  const cached = bacaCacheAdegan(cacheFile);
  if (cached) return cached;

  const trimStart = durasi > 3.0 ? 0.25 : 0;
  const trimEnd = durasi > 3.0 ? Math.max(trimStart + 1.2, durasi - 0.25) : durasi;

  let hardCuts: number[] = [trimStart, trimEnd];
  try {
    // Gelombang 17: decode VideoToolbox di macOS (hasil eksak, filter
    // analisis CPU sama); kegagalan jatuh ke retry decode CPU sekali.
    const jalankanDeteksi = (inputArgs: string[]) =>
      jalankanPerintah(
        "ffmpeg",
        [
          "-v",
          "info",
          ...inputArgs,
          "-i",
          videoPath,
          "-an",
          "-vf",
          "scale=320:-2,select='gt(scene,0.20)',showinfo",
          "-f",
          "null",
          "-",
        ],
        undefined,
        { timeoutMs: Math.max(90000, Math.round(durasi * 4500)) }
      );
    const hwArgs = await argumenDecodeAnalisisHwaccel();
    let stderr = "";
    try {
      ({ stderr } = await jalankanDeteksi(hwArgs));
    } catch (hwErr) {
      if (!hwArgs.length) throw hwErr;
      tandaiDecodeAnalisisHwaccelGagal();
      ({ stderr } = await jalankanDeteksi([]));
    }
    hardCuts = parseHardCutsAdegan(stderr, trimStart, trimEnd);
  } catch {
    // Fallback cleanly to signal-based or uniform splits below
  }

  // Use 48x48 visual signal metrics to split long continuous takes on natural motion valleys
  const frameMetrics = await ekstrakFrameMetricsVideo(videoPath, cfg, folderCache).catch(() => []);
  const hasil = susunSegmenAdegan(hardCuts, trimStart, trimEnd, durasi, cfg, frameMetrics);

  if (cacheFile) {
    try {
      fs.writeFileSync(cacheFile, JSON.stringify(hasil), "utf8");
    } catch {
      // ignore cache write failure
    }
  }
  return hasil;
}

/**
 * Gelombang 23: deteksi adegan + metrik frame dalam satu decode.
 * Hasil, file cache, dan semantik kegagalan sama dengan memanggil
 * deteksiAdeganVideo + ekstrakFrameMetricsVideo terpisah:
 * - kedua cache hit: nol ffmpeg;
 * - satu cache hit: hanya yang miss yang dikerjakan (jalur lama);
 * - kedua miss: satu proses ffmpeg split=3 (scene/gray/rgb), buffer
 *   identik dengan pass terpisah; gagal -> fallback jalur lama.
 * frameMetrics kosong hanya bila jalur lama pun kosong.
 */
export async function deteksiAdeganDanFrameMetrics(
  videoPath: string,
  durasi: number,
  cfg: KonfigurasiData,
  folderCache?: string
): Promise<{ adegan: Array<[number, number]>; frameMetrics: FrameVisualMetric[] }> {
  const kunci = kunciDedupAnalisis(
    "gabungan",
    videoPath,
    `${cfg.batas_adegan_panjang}:adegan_v3`,
    cfg,
    folderCache,
    `dur=${durasi}|batas=${cfg.batas_adegan_panjang}|maks=${cfg.durasi_maks}`
  );
  return dedupAnalisisInFlight(
    kunci,
    () => deteksiAdeganDanFrameMetricsInternal(videoPath, durasi, cfg, folderCache),
    (hasil) => ({
      adegan: hasil.adegan.map((seg) => [seg[0], seg[1]] as [number, number]),
      frameMetrics: hasil.frameMetrics.map((m) => ({ ...m })),
    })
  );
}

async function deteksiAdeganDanFrameMetricsInternal(
  videoPath: string,
  durasi: number,
  cfg: KonfigurasiData,
  folderCache?: string
): Promise<{ adegan: Array<[number, number]>; frameMetrics: FrameVisualMetric[] }> {
  const cacheAdegan = pathCacheAdegan(videoPath, cfg, folderCache);
  const cacheFrames = pathCacheFrameMetrics(videoPath, cfg, folderCache);
  const adeganCache = bacaCacheAdegan(cacheAdegan);
  const framesCache = bacaCacheFrameMetrics(cacheFrames);
  if (adeganCache && framesCache) {
    return { adegan: adeganCache, frameMetrics: framesCache };
  }

  const jalurLama = async () => {
    const [adegan, frameMetrics] = await Promise.all([
      adeganCache
        ? Promise.resolve(adeganCache)
        : deteksiAdeganVideo(videoPath, durasi, cfg, folderCache),
      framesCache
        ? Promise.resolve(framesCache)
        : ekstrakFrameMetricsVideo(videoPath, cfg, folderCache).catch(
            () => [] as FrameVisualMetric[]
          ),
    ]);
    return { adegan, frameMetrics };
  };

  // Satu sisi sudah ter-cache: kerjakan sisi lain saja lewat jalur lama
  // (decode gabungan tidak menghemat apa pun di sini).
  if (adeganCache || framesCache) return jalurLama();
  if (analisisGabunganDinonaktifkanDariEnv()) return jalurLama();

  const trimStart = durasi > 3.0 ? 0.25 : 0;
  const trimEnd = durasi > 3.0 ? Math.max(trimStart + 1.2, durasi - 0.25) : durasi;
  let folderTmp: string | null = null;
  try {
    const basisTmp = folderCache && cfg.gunakan_cache ? folderCache : os.tmpdir();
    fs.mkdirSync(basisTmp, { recursive: true });
    folderTmp = fs.mkdtempSync(path.join(basisTmp, ".tmp-analisis-g23-"));
    const grayPath = path.join(folderTmp, "gray.raw");
    const rgbPath = path.join(folderTmp, "rgb.raw");
    const graf =
      "[0:v]split=3[vs][vg][vr];" +
      // eq(n,0): cabang scene tanpa cut sama sekali menghasilkan nol
      // frame dan ffmpeg menggagalkan seluruh proses (encoder null
      // tidak pernah terbuka); frame pertama wajib lolos, pts_time=0
      // disaring parseHardCutsAdegan (t <= trimStart+0,7).
      "[vs]scale=320:-2,select='gt(scene,0.20)+eq(n,0)',showinfo[vscene];" +
      "[vg]fps=6,scale=160:284:flags=bilinear,format=gray[vgray];" +
      "[vr]fps=3,scale=24:24:flags=area,format=rgb24[vrgb]";
    const jalankanGabungan = (inputArgs: string[]) =>
      jalankanPerintah(
        "ffmpeg",
        [
          "-y",
          "-v",
          "info",
          ...inputArgs,
          "-i",
          videoPath,
          "-filter_complex",
          graf,
          "-map",
          "[vscene]",
          "-an",
          "-f",
          "null",
          "-",
          "-map",
          "[vgray]",
          "-an",
          "-f",
          "rawvideo",
          grayPath,
          "-map",
          "[vrgb]",
          "-an",
          "-f",
          "rawvideo",
          rgbPath,
        ],
        undefined,
        { timeoutMs: Math.max(90000, Math.round(durasi * 4500)) }
      );
    const hwArgs = await argumenDecodeAnalisisHwaccel();
    let stderr = "";
    try {
      ({ stderr } = await jalankanGabungan(hwArgs));
    } catch (hwErr) {
      if (!hwArgs.length) throw hwErr;
      tandaiDecodeAnalisisHwaccelGagal();
      ({ stderr } = await jalankanGabungan([]));
    }
    const buf = fs.readFileSync(grayPath);
    const rgbBuf = fs.readFileSync(rgbPath);
    const frameMetrics = hitungFrameMetricsDariBuffer(buf, rgbBuf);
    if (!frameMetrics.length) {
      throw new Error("Analisis gabungan tidak menghasilkan metrik frame.");
    }
    const hardCuts = parseHardCutsAdegan(stderr, trimStart, trimEnd);
    const adegan = susunSegmenAdegan(hardCuts, trimStart, trimEnd, durasi, cfg, frameMetrics);
    if (cacheFrames) {
      try {
        fs.writeFileSync(cacheFrames, JSON.stringify(frameMetrics), "utf8");
      } catch {
        // ignore cache write failure
      }
    }
    if (cacheAdegan) {
      try {
        fs.writeFileSync(cacheAdegan, JSON.stringify(adegan), "utf8");
      } catch {
        // ignore cache write failure
      }
    }
    return { adegan, frameMetrics };
  } catch (gabunganErr) {
    console.warn(
      "[ffmpeg] Analisis gabungan gagal, fallback jalur terpisah:",
      (gabunganErr as Error)?.message || gabunganErr
    );
    return jalurLama();
  } finally {
    if (folderTmp) {
      try {
        fs.rmSync(folderTmp, { recursive: true, force: true });
      } catch {
        // ignore temp cleanup failure
      }
    }
  }
}

export async function ukurLoudnessEbur128(mediaPath: string): Promise<LoudnessInfo> {
  try {
    const { stderr } = await execFileAsync(
      resolveMediaBinary("ffmpeg"),
      ["-nostats", "-i", mediaPath, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"],
      { maxBuffer: 16 * 1024 * 1024 }
    );
    const mi = [...stderr.matchAll(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/g)];
    const mlra = [...stderr.matchAll(/LRA:\s*(-?\d+(?:\.\d+)?)\s*LU/g)];
    const mtp = [...stderr.matchAll(/Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/g)];
    return {
      integrated_lufs: mi.length ? parseFloat(mi[mi.length - 1][1]) : null,
      lra_lu: mlra.length ? parseFloat(mlra[mlra.length - 1][1]) : null,
      true_peak_dbfs: mtp.length ? parseFloat(mtp[mtp.length - 1][1]) : null,
    };
  } catch {
    return { integrated_lufs: null, lra_lu: null, true_peak_dbfs: null };
  }
}

export function cariSfx(nama: string, folderProyek: string, folderUtama = FOLDER_UTAMA): string | null {
  for (const lokasi of [folderProyek, FOLDER_SFX_DEFAULT, folderUtama]) {
    if (!lokasi || !fs.existsSync(lokasi)) continue;
    for (const ext of [".wav", ".mp3", ".m4a"]) {
      const p = path.join(lokasi, nama + ext);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

export async function buatSfx(
  folderProyek: string,
  folderUtama = FOLDER_UTAMA
): Promise<{ sfxAwal: string; sfxTrans: string }> {
  let sfxAwal = cariSfx("sfx_awal", folderProyek, folderUtama);
  let sfxTrans = cariSfx("sfx_transisi", folderProyek, folderUtama);
  const targetFolder = fs.existsSync(FOLDER_SFX_DEFAULT) ? FOLDER_SFX_DEFAULT : folderUtama;

  if (!sfxAwal) {
    sfxAwal = path.join(targetFolder, "sfx_awal.wav");
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=60:duration=0.7",
      "-f",
      "lavfi",
      "-i",
      "anoisesrc=color=white:duration=0.5:amplitude=0.8",
      "-filter_complex",
      "[0:a]afade=t=out:st=0.05:d=0.65,volume=2.2[thump];[1:a]highpass=f=1500,afade=t=in:d=0.12,afade=t=out:st=0.12:d=0.38,volume=0.6[hiss];[thump][hiss]amix=inputs=2:duration=longest:normalize=0,aformat=sample_rates=44100:channel_layouts=stereo,alimiter=limit=0.9[o]",
      "-map",
      "[o]",
      sfxAwal,
    ]);
  }

  if (!sfxTrans) {
    sfxTrans = path.join(targetFolder, "sfx_transisi.wav");
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "anoisesrc=color=pink:duration=0.35:amplitude=0.9",
      "-af",
      "highpass=f=500,lowpass=f=7000,afade=t=in:d=0.15,afade=t=out:st=0.15:d=0.20,aformat=sample_rates=44100:channel_layouts=stereo",
      sfxTrans,
    ]);
  }

  return { sfxAwal, sfxTrans };
}

export async function kumpulkanSfxTransisi(
  folderProyek: string,
  folderUtama = FOLDER_UTAMA
): Promise<string[]> {
  const { sfxTrans } = await buatSfx(folderProyek, folderUtama);
  const scan = (lokasi: string): string[] => {
    if (!lokasi || !fs.existsSync(lokasi)) return [];
    const out: string[] = [];
    for (const nama of fs.readdirSync(lokasi).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))) {
      if (nama.startsWith(".")) continue;
      const low = nama.toLowerCase();
      const ext = path.extname(low);
      if (low.startsWith("sfx_transisi") && [".wav", ".mp3", ".m4a"].includes(ext)) {
        out.push(path.join(lokasi, nama));
      }
    }
    return out;
  };

  const daftar = scan(folderProyek);
  const namaAda = new Set(daftar.map((p) => path.basename(p).toLowerCase()));
  for (const dir of [FOLDER_SFX_DEFAULT, folderUtama]) {
    for (const k of scan(dir)) {
      const bn = path.basename(k).toLowerCase();
      if (!namaAda.has(bn)) {
        daftar.push(k);
        namaAda.add(bn);
      }
    }
  }
  return daftar.length ? daftar : [sfxTrans];
}

export async function siapkanSfxOverlay(
  folderProyek: string,
  folderUtama = FOLDER_UTAMA
): Promise<{
  sfxKetik: string;
  sfxTing: string;
  sfxHookPop: string;
  sfxCtaWhoosh: string;
  sfxCtaClick: string;
  sfxCtaSparkle: string;
}> {
  const cari = (nama: string): string | null => {
    for (const loc of [folderProyek, FOLDER_SFX_DEFAULT, folderUtama]) {
      if (!loc) continue;
      const p = path.join(loc, nama);
      if (fs.existsSync(p)) return p;
    }
    return null;
  };
  const targetDir = fs.existsSync(FOLDER_SFX_DEFAULT) ? FOLDER_SFX_DEFAULT : folderUtama;

  let sfxKetik = cari("sfx_ketik.wav");
  if (!sfxKetik) {
    sfxKetik = path.join(targetDir, "sfx_ketik.wav");
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "anoisesrc=color=white:duration=0.036:amplitude=0.8",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=2400:duration=0.036",
      "-filter_complex",
      "[0:a]highpass=f=1800,lowpass=f=6500,afade=t=out:st=0.005:d=0.031,volume=0.85[n];[1:a]afade=t=out:st=0.002:d=0.030,volume=0.35[t];[n][t]amix=inputs=2:duration=longest:normalize=0,aformat=sample_rates=44100:channel_layouts=stereo",
      sfxKetik,
    ]);
  }

  let sfxTing = cari("sfx_ting.wav");
  if (!sfxTing) {
    sfxTing = path.join(targetDir, "sfx_ting.wav");
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=1567.98:duration=0.45",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=3135.96:duration=0.38",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=4703.94:duration=0.25",
      "-filter_complex",
      "[0:a]afade=t=in:d=0.004,afade=t=out:st=0.02:d=0.43,volume=0.85[f1];[1:a]afade=t=in:d=0.003,afade=t=out:st=0.015:d=0.365,volume=0.38[f2];[2:a]afade=t=in:d=0.002,afade=t=out:st=0.01:d=0.24,volume=0.16[f3];[f1][f2][f3]amix=inputs=3:duration=longest:normalize=0,aformat=sample_rates=44100:channel_layouts=stereo",
      sfxTing,
    ]);
  }

  let sfxHookPop = cari("sfx_hook_pop.wav");
  if (!sfxHookPop) {
    sfxHookPop = path.join(targetDir, "sfx_hook_pop.wav");
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=520:duration=0.11",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=1280:duration=0.065",
      "-f",
      "lavfi",
      "-i",
      "anoisesrc=color=white:duration=0.05:amplitude=0.6",
      "-filter_complex",
      "[0:a]afade=t=in:d=0.003,afade=t=out:st=0.015:d=0.095,volume=1.1[low];[1:a]afade=t=in:d=0.002,afade=t=out:st=0.008:d=0.057,volume=0.55[hi];[2:a]highpass=f=2200,afade=t=out:st=0.004:d=0.046,volume=0.45[snap];[low][hi][snap]amix=inputs=3:duration=longest:normalize=0,aformat=sample_rates=44100:channel_layouts=stereo,alimiter=limit=0.92",
      sfxHookPop,
    ]);
  }

  let sfxCtaWhoosh = cari("sfx_cta_whoosh.wav");
  if (!sfxCtaWhoosh) {
    sfxCtaWhoosh = path.join(targetDir, "sfx_cta_whoosh.wav");
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "anoisesrc=color=pink:duration=0.22:amplitude=0.9",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=680:duration=0.16",
      "-filter_complex",
      "[0:a]bandpass=f=1100:width_type=h:width=900,afade=t=in:d=0.05,afade=t=out:st=0.08:d=0.14,volume=0.95[w];[1:a]afade=t=in:d=0.015,afade=t=out:st=0.04:d=0.12,volume=0.32[s];[w][s]amix=inputs=2:duration=longest:normalize=0,aformat=sample_rates=44100:channel_layouts=stereo,alimiter=limit=0.92",
      sfxCtaWhoosh,
    ]);
  }

  let sfxCtaClick = cari("sfx_cta_click.wav");
  if (!sfxCtaClick) {
    sfxCtaClick = path.join(targetDir, "sfx_cta_click.wav");
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=960:duration=0.055",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=2250:duration=0.04",
      "-f",
      "lavfi",
      "-i",
      "anoisesrc=color=white:duration=0.025:amplitude=0.7",
      "-filter_complex",
      "[0:a]afade=t=in:d=0.002,afade=t=out:st=0.008:d=0.047,volume=0.9[b1];[1:a]afade=t=in:d=0.001,afade=t=out:st=0.005:d=0.035,volume=0.6[b2];[2:a]highpass=f=2600,afade=t=out:st=0.003:d=0.022,volume=0.5[n];[b1][b2][n]amix=inputs=3:duration=longest:normalize=0,aformat=sample_rates=44100:channel_layouts=stereo,alimiter=limit=0.92",
      sfxCtaClick,
    ]);
  }

  let sfxCtaSparkle = cari("sfx_cta_sparkle.wav");
  if (!sfxCtaSparkle) {
    sfxCtaSparkle = path.join(targetDir, "sfx_cta_sparkle.wav");
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=1318.5:duration=0.22",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=1567.98:duration=0.24",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=2093.0:duration=0.30",
      "-filter_complex",
      "[0:a]afade=t=in:d=0.005,afade=t=out:st=0.03:d=0.19,volume=0.6[c1];[1:a]afade=t=in:d=0.005,afade=t=out:st=0.03:d=0.21,adelay=55|55,volume=0.65[c2];[2:a]afade=t=in:d=0.005,afade=t=out:st=0.04:d=0.26,adelay=110|110,volume=0.72[c3];[c1][c2][c3]amix=inputs=3:duration=longest:normalize=0,aformat=sample_rates=44100:channel_layouts=stereo,alimiter=limit=0.92",
      sfxCtaSparkle,
    ]);
  }

  return { sfxKetik, sfxTing, sfxHookPop, sfxCtaWhoosh, sfxCtaClick, sfxCtaSparkle };
}

export async function siapkanSfxStorytelling(
  folderProyek: string,
  folderUtama = FOLDER_UTAMA
): Promise<{ sfxRiser: string; sfxSubDrop: string }> {
  const cari = (nama: string): string | null => {
    for (const loc of [folderProyek, FOLDER_SFX_DEFAULT, folderUtama]) {
      if (!loc) continue;
      const p = path.join(loc, nama);
      if (fs.existsSync(p)) return p;
    }
    return null;
  };
  const targetDir = fs.existsSync(FOLDER_SFX_DEFAULT) ? FOLDER_SFX_DEFAULT : folderUtama;

  let sfxRiser = cari("sfx_riser.wav");
  if (!sfxRiser) {
    sfxRiser = path.join(targetDir, "sfx_riser.wav");
    try {
      await jalankanPerintah("ffmpeg", [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "anoisesrc=color=pink:duration=0.65:amplitude=0.75",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=420:duration=0.65",
        "-filter_complex",
        "[0:a]highpass=f=600,lowpass=f=5200,afade=t=in:d=0.48,afade=t=out:st=0.52:d=0.13,volume=0.85[n];[1:a]afade=t=in:d=0.45,afade=t=out:st=0.52:d=0.13,volume=0.28[s];[n][s]amix=inputs=2:duration=longest:normalize=0,aformat=sample_rates=44100:channel_layouts=stereo,alimiter=limit=0.9",
        sfxRiser,
      ]);
    } catch {
      const { sfxTrans } = await buatSfx(folderProyek, folderUtama);
      sfxRiser = sfxTrans;
    }
  }

  let sfxSubDrop = cari("sfx_sub_drop.wav");
  if (!sfxSubDrop) {
    sfxSubDrop = path.join(targetDir, "sfx_sub_drop.wav");
    try {
      await jalankanPerintah("ffmpeg", [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "aevalsrc='0.75*sin(2*PI*(88-50*min(t,0.45)/0.45)*t)*exp(-t*4.2)':s=44100:d=0.55",
        "-af",
        "afade=t=in:d=0.008,afade=t=out:st=0.18:d=0.37,aformat=sample_rates=44100:channel_layouts=stereo,alimiter=limit=0.9",
        sfxSubDrop,
      ]);
    } catch {
      const { sfxAwal } = await buatSfx(folderProyek, folderUtama);
      sfxSubDrop = sfxAwal;
    }
  }

  return { sfxRiser, sfxSubDrop };
}

export function moodBgmUntukGayaEdit(gaya?: EditStylePreset | string | null): BgmMood {
  const k = String(gaya || "").toLowerCase();
  if (k === "flash_promo" || k === "problem_solusi") return "enerjik";
  if (k === "estetik_premium") return "estetik";
  return "santai";
}

export function klasifikasiMoodBgm(
  filename: string,
  customMoods?: Record<string, BgmMood> | null
): { mood: BgmMood; manual: boolean } {
  const base = path.basename(filename);
  if (customMoods && typeof customMoods === "object") {
    const direct = customMoods[base] ?? customMoods[filename];
    if (direct === "enerjik" || direct === "santai" || direct === "estetik") {
      return { mood: direct, manual: true };
    }
    const lowerMap = Object.entries(customMoods).find(
      ([k]) => k.toLowerCase() === base.toLowerCase()
    );
    if (
      lowerMap &&
      (lowerMap[1] === "enerjik" || lowerMap[1] === "santai" || lowerMap[1] === "estetik")
    ) {
      return { mood: lowerMap[1], manual: true };
    }
  }
  const low = base.toLowerCase();
  if (/(promo|flash|upbeat|energi|enerjik|hype|beat|fast|punch|viral|power|rock|dance|electro|trap)/.test(low)) {
    return { mood: "enerjik", manual: false };
  }
  if (/(estetik|aesthetic|lofi|lo-fi|ambient|chill|luxury|soft|minimal|piano|cinema|cinematic|dream|warm)/.test(low)) {
    return { mood: "estetik", manual: false };
  }
  return { mood: "santai", manual: false };
}

function bacaCustomBgmMoodsProyek(folderProyek: string): Record<string, BgmMood> | undefined {
  const candPaths = [
    path.join(path.resolve(folderProyek, "..", ".."), "_project.json"),
    path.join(path.resolve(folderProyek), "_project.json"),
  ];
  for (const p of candPaths) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
        if (parsed?.bgm_moods && typeof parsed.bgm_moods === "object") {
          return parsed.bgm_moods as Record<string, BgmMood>;
        }
      }
    } catch {
      // ignore invalid project json
    }
  }
  return undefined;
}

export function cariBgm(
  folderProyek: string,
  cfg: KonfigurasiData,
  bgmPilihan?: string | null,
  options?: {
    customMoods?: Record<string, BgmMood> | null;
    preferredMood?: BgmMood | null;
    seed?: string | null;
  }
): string | null {
  if (!cfg.bgm_aktif) return null;
  if (bgmPilihan) {
    for (const p of [
      bgmPilihan,
      path.join(folderProyek, bgmPilihan),
      path.join(cfg.bgm_folder, bgmPilihan),
    ]) {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return path.resolve(p);
    }
    return null;
  }

  const allBgm = daftarSemuaBgm(folderProyek, cfg);
  if (!allBgm.length) return null;

  const customMoods = options?.customMoods ?? bacaCustomBgmMoodsProyek(folderProyek);
  const targetMood: BgmMood | null =
    options?.preferredMood ??
    (cfg.gaya_edit && cfg.gaya_edit !== "custom" ? moodBgmUntukGayaEdit(cfg.gaya_edit) : null);

  let pool = allBgm;
  if (targetMood) {
    const matched = allBgm.filter(
      (p) => klasifikasiMoodBgm(path.basename(p), customMoods).mood === targetMood
    );
    if (matched.length) pool = matched;
  }

  if (cfg.variasi_anti_duplikat && pool.length > 1) {
    const seedKey = String(options?.seed || cfg.anti_duplikat_seed || path.basename(folderProyek));
    const digest = crypto.createHash("sha256").update(seedKey).digest();
    const idx = digest.readUInt32BE(0) % pool.length;
    return pool[idx];
  }
  return pool[0];
}

export function daftarSemuaBgm(folderProyek: string, cfg: KonfigurasiData): string[] {
  if (!cfg.bgm_aktif) return [];
  const hasil: string[] = [];
  const dilihat = new Set<string>();
  for (const loc of [path.join(folderProyek, "bgm"), cfg.bgm_folder]) {
    if (!loc) continue;
    let entries: string[] = [];
    try {
      if (!fs.existsSync(loc)) continue;
      entries = fs.readdirSync(loc).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    } catch {
      continue;
    }
    for (const nama of entries) {
      if (nama.startsWith(".")) continue;
      const p = path.join(loc, nama);
      try {
        if (
          fs.statSync(p).isFile() &&
          EKSTENSI_AUDIO.has(path.extname(nama).toLowerCase()) &&
          !dilihat.has(nama.toLowerCase())
        ) {
          hasil.push(path.resolve(p));
          dilihat.add(nama.toLowerCase());
        }
      } catch {
        // skip unreadable BGM entry
      }
    }
  }
  return hasil;
}

/** Kapabilitas tambahan lokal (filter scale GPU) tanpa mengubah tipe bersama. */
export interface FfmpegCapabilitiesExt extends FfmpegCapabilities {
  hasScaleVt: boolean;
  hasScaleCuda: boolean;
  hasScaleVaapi: boolean;
}

let cachedCaps: FfmpegCapabilitiesExt | null = null;

export function markHardwareEncoderUnavailable(
  codec: "videotoolbox" | "nvenc" | "vaapi" = "videotoolbox"
): void {
  if (!cachedCaps) return;
  if (codec === "nvenc") {
    cachedCaps = { ...cachedCaps, hasNvenc: false };
  } else if (codec === "vaapi") {
    cachedCaps = { ...cachedCaps, hasVaapi: false };
  } else {
    cachedCaps = { ...cachedCaps, hasVideoToolbox: false };
  }
}

export function markVideoToolboxUnavailable(): void {
  markHardwareEncoderUnavailable("videotoolbox");
}

/**
 * VideoToolbox tidak boleh diam-diam jatuh ke encode software (S9):
 * dengan -allow_sw 1, sesi hardware yang gagal tetap "berhasil" lewat
 * jalur software yang lambat dan fallback libx264 yang sudah ada tidak
 * pernah terpicu. Default sekarang -allow_sw 0 pada probe kapabilitas
 * maupun encode, sehingga kegagalan hardware terlihat sebagai error dan
 * pemanggil beralih ke libx264. Bitrate/preset tidak berubah.
 * Kill-switch: KATAKLIP_VT_ALLOW_SW=1 mengembalikan -allow_sw 1.
 */
export function vtAllowSwDariEnv(
  env: Record<string, string | undefined> = process.env
): boolean {
  return String(env.KATAKLIP_VT_ALLOW_SW || "").trim() === "1";
}

export function argumenAllowSwVideoToolbox(
  env: Record<string, string | undefined> = process.env
): string[] {
  return ["-allow_sw", vtAllowSwDariEnv(env) ? "1" : "0"];
}

export async function deteksiKapabilitasFfmpeg(): Promise<FfmpegCapabilitiesExt> {
  if (cachedCaps) return cachedCaps;
  const ffmpegBin = resolveMediaBinary("ffmpeg");
  let encOut = "";
  let fltOut = "";
  let dmxOut = "";
  try {
    const [e, f, d] = await Promise.all([
      execFileAsync(ffmpegBin, ["-hide_banner", "-encoders"], { maxBuffer: 4 * 1024 * 1024 }),
      execFileAsync(ffmpegBin, ["-hide_banner", "-filters"], { maxBuffer: 4 * 1024 * 1024 }),
      execFileAsync(ffmpegBin, ["-hide_banner", "-demuxers"], { maxBuffer: 4 * 1024 * 1024 }),
    ]);
    encOut = e.stdout || "";
    fltOut = f.stdout || "";
    dmxOut = d.stdout || "";
  } catch {
    // fallback false
  }

  let hasVideoToolbox =
    process.platform === "darwin" && encOut.includes("h264_videotoolbox");
  if (hasVideoToolbox) {
    try {
      await execFileAsync(
        ffmpegBin,
        [
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          "color=c=black:s=64x64:d=0.04",
          "-frames:v",
          "1",
          "-c:v",
          "h264_videotoolbox",
          ...argumenAllowSwVideoToolbox(),
          "-f",
          "null",
          "-",
        ],
        { timeout: 5000 }
      );
    } catch {
      hasVideoToolbox = false;
    }
  }

  let hasNvenc = encOut.includes("h264_nvenc");
  if (hasNvenc) {
    try {
      await execFileAsync(
        ffmpegBin,
        [
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          "color=c=black:s=64x64:d=0.04",
          "-frames:v",
          "1",
          "-c:v",
          "h264_nvenc",
          "-f",
          "null",
          "-",
        ],
        { timeout: 5000 }
      );
    } catch {
      hasNvenc = false;
    }
  }

  let hasVaapi =
    process.platform === "linux" &&
    encOut.includes("h264_vaapi") &&
    fs.existsSync("/dev/dri/renderD128");
  if (hasVaapi) {
    try {
      await execFileAsync(
        ffmpegBin,
        [
          "-v",
          "error",
          "-vaapi_device",
          "/dev/dri/renderD128",
          "-f",
          "lavfi",
          "-i",
          "color=c=black:s=64x64:d=0.04",
          "-vf",
          "format=nv12,hwupload",
          "-frames:v",
          "1",
          "-c:v",
          "h264_vaapi",
          "-f",
          "null",
          "-",
        ],
        { timeout: 5000 }
      );
    } catch {
      hasVaapi = false;
    }
  }

  cachedCaps = {
    hasVideoToolbox,
    hasNvenc,
    hasVaapi,
    hasZscale: fltOut.includes("zscale"),
    hasTonemap: fltOut.includes("tonemap"),
    hasColorspace: /\bcolorspace\b/.test(fltOut),
    hasLibrsvg: dmxOut.includes("svg_pipe") || dmxOut.includes("librsvg"),
    hasAfftdn: fltOut.includes("afftdn"),
    hasSignalstats: fltOut.includes("signalstats"),
    hasScaleVt: /\bscale_vt\b/.test(fltOut),
    hasScaleCuda: /\bscale_cuda\b/.test(fltOut),
    hasScaleVaapi: /\bscale_vaapi\b/.test(fltOut),
  };
  return cachedCaps;
}

export interface VideoEncoderSelection {
  useVideoToolbox: boolean;
  isHardware?: boolean;
  hwCodec?: "videotoolbox" | "nvenc" | "vaapi" | null;
  needsVaapiUpload?: boolean;
  hwaccelInputArgs: string[];
  videoCodecArgs: string[];
  label: string;
}

function resolveFfmpegThreadsArg(cfg?: Partial<KonfigurasiData> | null, activeWorkers = 1): string {
  const configured = Number(cfg?.ffmpeg_threads || 0);
  if (Number.isFinite(configured) && configured > 0) {
    return String(Math.max(1, Math.round(configured)));
  }
  return String(computeBoundedFfmpegThreads(activeWorkers));
}

export function buildLibx264EncoderConfig(
  cfg: KonfigurasiData,
  activeWorkers = 1
): VideoEncoderSelection {
  const quality = cfg.render_quality_preset || "standar_1080p";
  const preset =
    quality === "cepat_720p" || cfg.lebar < 720
      ? "ultrafast"
      : quality === "tinggi_1080p"
        ? "veryfast"
        : "superfast";
  const crf =
    quality === "cepat_720p" || cfg.lebar < 720
      ? "23"
      : quality === "tinggi_1080p"
        ? "18"
        : "21";
  const maxrate =
    quality === "cepat_720p" || cfg.lebar < 720
      ? "3500k"
      : quality === "tinggi_1080p"
        ? "8500k"
        : "5500k";
  const bufsize =
    quality === "cepat_720p" || cfg.lebar < 720
      ? "7000k"
      : quality === "tinggi_1080p"
        ? "17000k"
        : "11000k";
  const threadsArg = resolveFfmpegThreadsArg(cfg, activeWorkers);

  return {
    useVideoToolbox: false,
    isHardware: false,
    hwCodec: null,
    needsVaapiUpload: false,
    hwaccelInputArgs: [],
    videoCodecArgs: [
      "-c:v",
      "libx264",
      "-preset",
      preset,
      "-crf",
      crf,
      "-maxrate",
      maxrate,
      "-bufsize",
      bufsize,
      "-threads",
      threadsArg,
      "-pix_fmt",
      "yuv420p",
    ],
    label: `libx264 (${preset} crf=${crf} max=${maxrate} thr=${threadsArg})`,
  };
}

export function buildIntermediateEncoderArgs(
  enc: { useVideoToolbox: boolean; isHardware?: boolean; videoCodecArgs: string[] },
  cfg?: Partial<KonfigurasiData> | null,
  activeWorkers = 1
): string[] {
  if (enc.useVideoToolbox || enc.isHardware) {
    return enc.videoCodecArgs;
  }
  const threadsArg = resolveFfmpegThreadsArg(cfg, activeWorkers);
  return [
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "16",
    "-tune",
    "fastdecode",
    "-bf",
    "0",
    "-threads",
    threadsArg,
    "-pix_fmt",
    "yuv420p",
  ];
}

export async function pilihEncoderVideo(
  cfg: KonfigurasiData,
  activeWorkers = 1
): Promise<VideoEncoderSelection> {
  const caps = await deteksiKapabilitasFfmpeg();
  const mode = cfg.akselerasi_hardware || "auto";
  const quality = cfg.render_quality_preset || "standar_1080p";
  const wantVt =
    mode === "videotoolbox" || (mode === "auto" && caps.hasVideoToolbox);
  const bitrate =
    cfg.lebar <= 480
      ? "2200k"
      : cfg.lebar < 1080 || quality === "cepat_720p"
        ? "4500k"
        : quality === "tinggi_1080p"
          ? "12500k"
          : "8500k";

  if (wantVt && caps.hasVideoToolbox) {
    return {
      useVideoToolbox: true,
      isHardware: true,
      hwCodec: "videotoolbox",
      needsVaapiUpload: false,
      hwaccelInputArgs: [],
      videoCodecArgs: [
        "-c:v",
        "h264_videotoolbox",
        "-b:v",
        bitrate,
        ...argumenAllowSwVideoToolbox(),
        "-pix_fmt",
        "yuv420p",
      ],
      label: `h264_videotoolbox (${bitrate})`,
    };
  }

  if (mode === "auto" && caps.hasNvenc) {
    const cq =
      quality === "cepat_720p" || cfg.lebar < 720
        ? "24"
        : quality === "tinggi_1080p"
          ? "19"
          : "21";
    const maxrate =
      quality === "cepat_720p" || cfg.lebar < 720
        ? "4500k"
        : quality === "tinggi_1080p"
          ? "12500k"
          : "8500k";
    return {
      useVideoToolbox: false,
      isHardware: true,
      hwCodec: "nvenc",
      needsVaapiUpload: false,
      hwaccelInputArgs: [],
      videoCodecArgs: [
        "-c:v",
        "h264_nvenc",
        "-preset",
        "p3",
        "-rc",
        "vbr",
        "-cq",
        cq,
        "-b:v",
        bitrate,
        "-maxrate",
        maxrate,
        "-pix_fmt",
        "yuv420p",
      ],
      label: `h264_nvenc (${bitrate})`,
    };
  }

  if (mode === "auto" && caps.hasVaapi) {
    const qp =
      quality === "cepat_720p" || cfg.lebar < 720
        ? "24"
        : quality === "tinggi_1080p"
          ? "19"
          : "21";
    return {
      useVideoToolbox: false,
      isHardware: true,
      hwCodec: "vaapi",
      needsVaapiUpload: true,
      hwaccelInputArgs: ["-vaapi_device", "/dev/dri/renderD128"],
      videoCodecArgs: [
        "-c:v",
        "h264_vaapi",
        "-qp",
        qp,
      ],
      label: `h264_vaapi (qp=${qp})`,
    };
  }

  return buildLibx264EncoderConfig(cfg, activeWorkers);
}

/**
 * Ringkasan encoder + konkurensi + memori untuk dicatat koordinator di
 * benchmark meta (S8), tanpa mengubah pipeline/edl. Bila pilihan encoder
 * sudah ada di tangan pemanggil, pakai infoDariPilihanEncoder agar tidak
 * mem-probe ulang; infoEncoderTerpilih memilih encoder lebih dulu.
 */
export interface InfoEncoderTerpilih {
  /** Label encoder persis seperti VideoEncoderSelection.label. */
  label: string;
  hwCodec: "videotoolbox" | "nvenc" | "vaapi" | null;
  useVideoToolbox: boolean;
  isHardware: boolean;
  /** Nilai -allow_sw pada argumen encode; null bila bukan VideoToolbox. */
  allowSwVideoToolbox: boolean | null;
  /** Memori tersedia sebenarnya (GiB, vm_stat di darwin). */
  memoriTersediaGb: number;
  /** Konkurensi ffmpeg optimal menurut computeOptimalFfmpegConcurrency. */
  konkurensiFfmpegOptimal: number;
  jumlahWorkerDiminta: number;
  jumlahCpu: number;
}

export function infoDariPilihanEncoder(
  enc: VideoEncoderSelection,
  requestedWorkers = 2
): InfoEncoderTerpilih {
  const idxAllowSw = enc.videoCodecArgs.indexOf("-allow_sw");
  return {
    label: enc.label,
    hwCodec: enc.hwCodec ?? null,
    useVideoToolbox: enc.useVideoToolbox,
    isHardware: Boolean(enc.isHardware),
    allowSwVideoToolbox:
      idxAllowSw >= 0 ? enc.videoCodecArgs[idxAllowSw + 1] === "1" : null,
    memoriTersediaGb: Number(memoriTersediaGb().toFixed(2)),
    konkurensiFfmpegOptimal: computeOptimalFfmpegConcurrency(requestedWorkers),
    jumlahWorkerDiminta: requestedWorkers,
    jumlahCpu: Math.max(1, os.cpus()?.length || 1),
  };
}

export async function infoEncoderTerpilih(
  cfg: KonfigurasiData,
  activeWorkers = 1
): Promise<InfoEncoderTerpilih> {
  const enc = await pilihEncoderVideo(cfg, activeWorkers);
  return infoDariPilihanEncoder(enc, cfg.jumlah_worker_render || activeWorkers);
}

// ---------------------------------------------------------------------------
// Hardware decode + scale GPU terjaga (Gelombang 3)
//
// Decode GPU (-hwaccel) dan scale GPU (scale_vt/scale_cuda/scale_vaapi)
// HANYA dipakai bila encoder hardware memang terpilih DAN graf filter
// potongan sederhana (scale/crop statis). Graf kompleks — overlay ASS/
// drawtext, blur, PiP/split, tonemap HDR, crop animasi, eq warna,
// transisi — tetap CPU persis seperti sebelumnya, karena filter-filter itu
// tidak punya padanan GPU yang setara di semua platform dan memaksakannya
// berisiko mengubah tampilan. Bitrate/preset encoder final tidak berubah.
//
// Bila proses GPU gagal, pemanggil mengulang potongan yang sama dengan
// decode/filter CPU (encoder hardware yang sama); kegagalan dicatat di sini
// agar potongan berikutnya tidak mencoba GPU lagi dalam proses yang sama.
// Kill-switch: KATAKLIP_HWACCEL=0.
// ---------------------------------------------------------------------------

export type HwCodec = "videotoolbox" | "nvenc" | "vaapi";

export function hwaccelDinonaktifkanDariEnv(
  env: Record<string, string | undefined> = process.env
): boolean {
  const v = String(env.KATAKLIP_HWACCEL || "").trim().toLowerCase();
  return v === "0" || v === "false" || v === "off" || v === "no";
}

const hwaccelDecodeGagal = new Set<HwCodec>();

export function markHwaccelDecodeUnavailable(codec: HwCodec): void {
  hwaccelDecodeGagal.add(codec);
}

export function isHwaccelDecodeUnavailable(codec: HwCodec): boolean {
  return hwaccelDecodeGagal.has(codec);
}

/** Argumen input decode GPU (sebelum -i). Kosong bila kill-switch aktif. */
export function bangunArgumenDecodeHwaccel(
  codec: HwCodec | null | undefined,
  env: Record<string, string | undefined> = process.env
): string[] {
  if (!codec || hwaccelDinonaktifkanDariEnv(env)) return [];
  switch (codec) {
    case "videotoolbox":
      return ["-hwaccel", "videotoolbox", "-hwaccel_output_format", "videotoolbox_vld"];
    case "nvenc":
      return ["-hwaccel", "cuda", "-hwaccel_output_format", "cuda"];
    case "vaapi":
      return [
        "-vaapi_device",
        "/dev/dri/renderD128",
        "-hwaccel",
        "vaapi",
        "-hwaccel_device",
        "/dev/dri/renderD128",
        "-hwaccel_output_format",
        "vaapi",
      ];
  }
}

export function namaFilterScaleGpu(codec: HwCodec): string {
  return codec === "videotoolbox"
    ? "scale_vt"
    : codec === "nvenc"
      ? "scale_cuda"
      : "scale_vaapi";
}

export interface KeputusanHwaccelPotongan {
  pakai: boolean;
  alasan: string;
  /** Argumen input decode GPU; kosong bila CPU. */
  inputArgs: string[];
  /** Nama filter scale GPU bila pakai, selain itu null. */
  filterScale: string | null;
}

/**
 * Keputusan murni (dapat diuji unit tanpa GPU): bolehkah potongan ini
 * memakai decode + scale GPU? Semua syarat harus lolos; satu saja gagal
 * berarti jalur CPU lama yang sudah teruji.
 */
export function putuskanHwaccelPotongan(params: {
  hwCodec: HwCodec | null | undefined;
  isHardware: boolean;
  env?: Record<string, string | undefined>;
  /** Overlay (ASS/drawtext/CTA/progress) dibakar di potongan ini. */
  adaOverlay: boolean;
  hdr: boolean;
  blur: boolean;
  pipAtauSplit: boolean;
  /** Crop animasi/eq warna/transisi/minterpolate/whip dsb. */
  grafKompleks: boolean;
  codecSumber: string;
  bitDepth: number;
  pixFmt: string;
  /** Filter scale GPU tersedia di build ffmpeg ini (undefined = belum tahu, anggap ada; kegagalan proses jatuh ke fallback CPU). */
  filterScaleTersedia?: boolean;
  /** Decode GPU codec ini sudah pernah gagal dalam proses ini. */
  decodePernahGagal?: boolean;
}): KeputusanHwaccelPotongan {
  const cpu = (alasan: string): KeputusanHwaccelPotongan => ({
    pakai: false,
    alasan,
    inputArgs: [],
    filterScale: null,
  });
  if (!params.isHardware || !params.hwCodec) return cpu("encoder_cpu");
  if (hwaccelDinonaktifkanDariEnv(params.env ?? process.env)) return cpu("kill_switch_env");
  if (params.decodePernahGagal ?? isHwaccelDecodeUnavailable(params.hwCodec)) {
    return cpu("decode_gpu_pernah_gagal");
  }
  if (params.adaOverlay) return cpu("overlay_di_potongan");
  if (params.hdr) return cpu("hdr_tonemap_cpu");
  if (params.blur) return cpu("blur_cpu");
  if (params.pipAtauSplit) return cpu("pip_split_cpu");
  if (params.grafKompleks) return cpu("graf_kompleks_cpu");
  const codec = String(params.codecSumber || "").toLowerCase();
  if (codec !== "h264" && codec !== "hevc") return cpu(`codec_sumber_${codec || "tak_dikenal"}`);
  if (params.bitDepth > 8) return cpu("bit_depth_di_atas_8");
  const pix = String(params.pixFmt || "").toLowerCase();
  if (pix && pix !== "yuv420p" && pix !== "yuvj420p" && pix !== "nv12") {
    return cpu(`pix_fmt_${pix}`);
  }
  if (params.filterScaleTersedia === false) return cpu("filter_scale_gpu_tidak_ada");
  return {
    pakai: true,
    alasan: "graf_sederhana_scale_crop",
    inputArgs: bangunArgumenDecodeHwaccel(params.hwCodec, params.env ?? process.env),
    filterScale: namaFilterScaleGpu(params.hwCodec),
  };
}

/**
 * Gelombang 17: decode hardware SAJA (tanpa scale GPU) untuk graf kompleks.
 *
 * Jalur satu-encode membakar overlay/crop animasi/eq warna di potongan,
 * sehingga putuskanHwaccelPotongan menolak decode GPU dan sumber
 * 1080p/4K HEVC/H.264 di-decode CPU penuh sebelum filter CPU + encode
 * VideoToolbox. Padahal decode adalah pekerjaan media engine yang
 * hasilnya eksak: tanpa -hwaccel_output_format, FFmpeg mengunduh frame
 * hasil decode hardware ke memori sistem, lalu seluruh graf filter CPU
 * dan encoder/bitrate/preset final berjalan persis seperti sebelumnya.
 * Kualitas final tidak berubah; yang berpindah hanya siapa yang decode.
 *
 * VAAPI dikecualikan: frame-nya tetap surface VAAPI dan butuh
 * hwdownload eksplisit di awal tiap graf filter_complex, jadi graf
 * kompleks VAAPI tetap CPU seperti sebelumnya. Kegagalan proses decode
 * hardware jatuh ke retry CPU per potongan (runEncodeWithFallback di
 * edl.ts) dan mematikan decode hardware untuk sisa proses.
 */
export function bangunArgumenDecodeSajaHwaccel(
  codec: HwCodec | null | undefined,
  env: Record<string, string | undefined> = process.env
): string[] {
  if (!codec || codec === "vaapi" || hwaccelDinonaktifkanDariEnv(env)) return [];
  return codec === "videotoolbox"
    ? ["-hwaccel", "videotoolbox"]
    : ["-hwaccel", "cuda"];
}

export interface KeputusanDecodeSajaHwaccel {
  pakai: boolean;
  alasan: string;
  inputArgs: string[];
}

/**
 * Keputusan murni decode-saja: overlay/graf kompleks BOLEH (filter tetap
 * CPU), tetapi sumber harus cukup besar agar biaya transfer frame
 * sepadan, 8-bit, dan codec yang didukung media engine. HDR/10-bit
 * tetap CPU agar jalur tonemap tidak berubah sama sekali.
 */
export function putuskanDecodeSajaHwaccel(params: {
  hwCodec: HwCodec | null | undefined;
  isHardware: boolean;
  env?: Record<string, string | undefined>;
  hdr: boolean;
  codecSumber: string;
  bitDepth: number;
  pixFmt: string;
  lebarSumber: number;
  tinggiSumber: number;
  decodePernahGagal?: boolean;
}): KeputusanDecodeSajaHwaccel {
  const cpu = (alasan: string): KeputusanDecodeSajaHwaccel => ({
    pakai: false,
    alasan,
    inputArgs: [],
  });
  if (!params.isHardware || !params.hwCodec) return cpu("encoder_cpu");
  if (params.hwCodec === "vaapi") return cpu("vaapi_perlu_hwdownload");
  if (hwaccelDinonaktifkanDariEnv(params.env ?? process.env)) return cpu("kill_switch_env");
  if (params.decodePernahGagal ?? isHwaccelDecodeUnavailable(params.hwCodec)) {
    return cpu("decode_gpu_pernah_gagal");
  }
  if (params.hdr) return cpu("hdr_tonemap_cpu");
  const codec = String(params.codecSumber || "").toLowerCase();
  if (codec !== "h264" && codec !== "hevc") return cpu(`codec_sumber_${codec || "tak_dikenal"}`);
  if (params.bitDepth > 8) return cpu("bit_depth_di_atas_8");
  const pix = String(params.pixFmt || "").toLowerCase();
  if (pix && pix !== "yuv420p" && pix !== "yuvj420p" && pix !== "nv12") {
    return cpu(`pix_fmt_${pix}`);
  }
  const sisiPanjang = Math.max(Number(params.lebarSumber || 0), Number(params.tinggiSumber || 0));
  if (sisiPanjang < 1280) return cpu("sumber_kecil_transfer_tidak_sepadan");
  return {
    pakai: true,
    alasan: "decode_hardware_filter_cpu",
    inputArgs: bangunArgumenDecodeSajaHwaccel(params.hwCodec, params.env ?? process.env),
  };
}

/**
 * Argumen decode VideoToolbox untuk pass analisis/QC (deteksi adegan,
 * frame metrics, freeze/black scan): decode eksak di media engine,
 * filter analisis CPU sesudahnya tidak berubah. Hanya darwin dengan
 * VideoToolbox terbukti jalan (probe kapabilitas yang sama dengan
 * encoder); platform lain dan kill-switch KATAKLIP_HWACCEL=0 kembali
 * ke decode CPU persis seperti sebelumnya. Pemanggil wajib retry CPU
 * bila proses dengan argumen ini gagal, lalu memanggil
 * tandaiDecodeAnalisisHwaccelGagal() agar pass berikutnya tidak
 * mencoba lagi dalam proses yang sama.
 */
export async function argumenDecodeAnalisisHwaccel(
  env: Record<string, string | undefined> = process.env
): Promise<string[]> {
  if (process.platform !== "darwin") return [];
  if (hwaccelDinonaktifkanDariEnv(env)) return [];
  if (isHwaccelDecodeUnavailable("videotoolbox")) return [];
  const caps = await deteksiKapabilitasFfmpeg().catch(() => null);
  if (!caps?.hasVideoToolbox) return [];
  return ["-hwaccel", "videotoolbox"];
}

export function tandaiDecodeAnalisisHwaccelGagal(): void {
  markHwaccelDecodeUnavailable("videotoolbox");
}

export function jalankanPerintahBuffer(
  cmd: string,
  args: string[],
  timeoutMs = 90000
): Promise<Buffer> {
  const execCmd =
    cmd === "ffmpeg" || cmd === "ffprobe" ? resolveMediaBinary(cmd) : cmd;
  return new Promise((resolve, reject) => {
    execFile(
      execCmd,
      args,
      { encoding: "buffer", maxBuffer: 24 * 1024 * 1024, timeout: timeoutMs },
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || ""));
      }
    );
  });
}

/**
 * G19: varian streaming tanpa maxBuffer execFile. Akar layar
 * kosong yang tidak pernah terdeteksi di footage detail arufi:
 * metrik frame gray 6fps 160x284 = 54,5 MB untuk detail 199,83
 * dtk, melewati maxBuffer 24 MB — execFile membunuh proses,
 * catch mengembalikan buffer kosong, dan SELURUH sinyal piksel
 * footage >~92 dtk hilang diam-diam (deteksi kosong piksel G18
 * tidak pernah melihat satu frame pun). Streaming spawn
 * mengumpulkan chunk dengan batas pengaman eksplisit yang jauh
 * lebih besar; kegagalan tetap reject, bukan buffer kosong palsu
 * yang disamarkan sebagai "tidak ada frame".
 */
export function jalankanPerintahBufferStream(
  cmd: string,
  args: string[],
  timeoutMs = 300000,
  maksByte = 512 * 1024 * 1024
): Promise<Buffer> {
  const execCmd =
    cmd === "ffmpeg" || cmd === "ffprobe" ? resolveMediaBinary(cmd) : cmd;
  return new Promise((resolve, reject) => {
    const anak = spawn(execCmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const potongan: Buffer[] = [];
    let total = 0;
    let selesai = false;
    const timer = setTimeout(() => {
      if (selesai) return;
      selesai = true;
      anak.kill("SIGKILL");
      reject(new Error(`Perintah ${cmd} melewati batas waktu ${timeoutMs}ms`));
    }, timeoutMs);
    anak.stdout.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maksByte) {
        if (!selesai) {
          selesai = true;
          clearTimeout(timer);
          anak.kill("SIGKILL");
          reject(new Error(`Keluaran ${cmd} melewati batas ${maksByte} byte`));
        }
        return;
      }
      potongan.push(chunk);
    });
    anak.stderr.on("data", () => {});
    anak.on("error", (err) => {
      if (selesai) return;
      selesai = true;
      clearTimeout(timer);
      reject(err);
    });
    anak.on("close", (kode) => {
      if (selesai) return;
      selesai = true;
      clearTimeout(timer);
      if (kode !== 0) {
        reject(new Error(`Perintah ${cmd} gagal dengan kode ${kode}`));
        return;
      }
      resolve(Buffer.concat(potongan, total));
    });
  });
}

export async function probeAudioChannelCount(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await jalankanPerintah(
      "ffprobe",
      [
        "-v",
        "error",
        "-analyzeduration",
        "20M",
        "-probesize",
        "20M",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=channels",
        "-of",
        "default=nw=1:nk=1",
        filePath,
      ],
      undefined,
      { timeoutMs: 8000 }
    );
    const ch = parseInt(stdout.trim(), 10);
    return Number.isFinite(ch) ? ch : null;
  } catch {
    return null;
  }
}

export interface FrameVisualMetric {
  t: number;
  luma: number;
  motion: number;
  sharpness: number;
  centerSharpness: number;
  outerSharpness: number;
  laplacianSharpness?: number;
  edgeDensity?: number;
  clippedFrac?: number;
  shake: number;
  staticFraction?: number;
  fx: number;
  fy: number;
  fxDelta?: number;
  fyDelta?: number;
  warmth?: number;
  roiMinX?: number;
  roiMinY?: number;
  roiMaxX?: number;
  roiMaxY?: number;
  dhash?: string;
}

export function computeDHashFromGrayBuffer(
  buf: Uint8Array,
  offset: number,
  w: number,
  h: number
): string {
  if (!buf || w < 9 || h < 8 || offset < 0 || offset + w * h > buf.length) return "";
  const COLS = 9;
  const ROWS = 8;
  const grid: number[] = new Array(ROWS * COLS).fill(0);

  for (let r = 0; r < ROWS; r++) {
    const y0 = Math.floor((r * h) / ROWS);
    const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * h) / ROWS));
    for (let c = 0; c < COLS; c++) {
      const x0 = Math.floor((c * w) / COLS);
      const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * w) / COLS));
      let sum = 0;
      let cnt = 0;
      for (let y = y0; y < y1; y++) {
        const rowOff = offset + y * w;
        for (let x = x0; x < x1; x++) {
          sum += buf[rowOff + x];
          cnt++;
        }
      }
      grid[r * COLS + c] = cnt > 0 ? sum / cnt : 0;
    }
  }

  let hashBits = 0n;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const bitPos = BigInt(r * (COLS - 1) + c);
      if (grid[r * COLS + c] > grid[r * COLS + c + 1]) {
        hashBits |= 1n << bitPos;
      }
    }
  }
  return hashBits.toString(16).padStart(16, "0");
}

export function hammingDistanceHex64(a?: string | null, b?: string | null): number {
  if (!a || !b) return 64;
  try {
    let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
    let dist = 0;
    while (x > 0n) {
      x &= x - 1n;
      dist++;
    }
    return dist;
  } catch {
    return 64;
  }
}

/**
 * Gelombang 23: perhitungan metrik frame murni dari buffer gray 6fps
 * 160x284 + RGB 3fps 24x24. Dipakai jalur lama (dua pass terpisah) dan
 * jalur gabungan satu decode; rumus dan pembulatan persis sama sehingga
 * metrik yang masuk perencana tidak berubah sedikit pun.
 */
function hitungFrameMetricsDariBuffer(buf: Buffer, rgbBuf: Buffer): FrameVisualMetric[] {
  const W = 160;
  const H = 284;
  const FPS = 6;
  const frameSize = W * H;
  const rw = 24;
  const rh = 24;
  // Lightweight 3fps 24x24 RGB warmth pass (-1 cool to +1 warm)
  const warmthByRgbFrame: number[] = [];
  try {
    const rgbFrameBytes = rw * rh * 3;
    const totalRgbFrames = Math.floor(rgbBuf.length / rgbFrameBytes);
    for (let rf = 0; rf < totalRgbFrames; rf++) {
      const base = rf * rgbFrameBytes;
      let rbDiff = 0;
      for (let p = 0; p < rw * rh; p++) {
        const r = rgbBuf[base + p * 3];
        const b = rgbBuf[base + p * 3 + 2];
        rbDiff += (r - b) / 255;
      }
      warmthByRgbFrame.push(Number(Math.max(-1, Math.min(1, rbDiff / (rw * rh))).toFixed(4)));
    }
  } catch {
    // non-fatal warmth pass
  }

  const totalFrames = Math.floor(buf.length / frameSize);
  const frameMetrics: FrameVisualMetric[] = [];
  const rawLapScores: number[] = [];
  const cxMin = Math.floor(W * 0.2);
  const cxMax = Math.ceil(W * 0.8);
  const cyMin = Math.floor(H * 0.2);
  const cyMax = Math.ceil(H * 0.8);
  let prevFx = 0.5;
  let prevFy = 0.5;

  for (let f = 0; f < totalFrames; f++) {
    const off = f * frameSize;
    const prevOff = (f - 1) * frameSize;
    let sumLuma = 0;
    let clippedPx = 0;
    let sumDiff = 0;
    let sumGrad = 0;
    let sumCenterGrad = 0;
    let centerCount = 0;
    let sumOuterGrad = 0;
    let outerCount = 0;
    let sumLap = 0;
    let sumLapSq = 0;
    let sumCenterLap = 0;
    let lapCount = 0;
    let edgePx = 0;
    let globalChangedPx = 0;
    let staticPx = 0;
    let wSum = 0;
    let wx = 0;
    let wy = 0;
    let rx0 = 1;
    let ry0 = 1;
    let rx1 = 0;
    let ry1 = 0;
    let highEnergyPts = 0;

    for (let y = 0; y < H; y++) {
      const inCy = y >= cyMin && y <= cyMax;
      const hasInnerY = y > 0 && y < H - 1;
      for (let x = 0; x < W; x++) {
        const idx = off + y * W + x;
        const val = buf[idx];
        sumLuma += val;
        if (val < 12 || val > 245) clippedPx++;

        const gx = x + 1 < W ? Math.abs(val - buf[idx + 1]) : 0;
        const gy = y + 1 < H ? Math.abs(val - buf[idx + W]) : 0;
        const grad = (gx + gy) * 0.5;
        sumGrad += grad;
        if (grad >= 10) edgePx++;

        let lap = 0;
        if (hasInnerY && x > 0 && x < W - 1) {
          lap = Math.abs(4 * val - buf[idx - 1] - buf[idx + 1] - buf[idx - W] - buf[idx + W]);
          sumLap += lap;
          sumLapSq += lap * lap;
          lapCount++;
          if (inCy && x >= cxMin && x <= cxMax) {
            sumCenterLap += lap;
          }
        }

        if (inCy && x >= cxMin && x <= cxMax) {
          sumCenterGrad += grad;
          centerCount++;
        } else {
          sumOuterGrad += grad;
          outerCount++;
        }

        let diff = 0;
        if (f > 0) {
          diff = Math.abs(val - buf[prevOff + y * W + x]);
          sumDiff += diff;
          if (diff >= 12) globalChangedPx++;
          if (diff <= 2) staticPx++;
        }

        const energy = grad * 0.65 + diff * 1.35 + lap * 0.15;
        if (energy > 4) {
          const nx = (x + 0.5) / W;
          const ny = (y + 0.5) / H;
          wSum += energy;
          wx += nx * energy;
          wy += ny * energy;
          if (energy > 20) {
            highEnergyPts++;
            if (nx < rx0) rx0 = nx;
            if (ny < ry0) ry0 = ny;
            if (nx > rx1) rx1 = nx;
            if (ny > ry1) ry1 = ny;
          }
        }
      }
    }

    const luma = sumLuma / frameSize / 255;
    const clippedFrac = clippedPx / frameSize;
    const motion = f > 0 ? Math.min(1, sumDiff / frameSize / 26) : 0;
    const gradSharp = Math.min(1, sumGrad / frameSize / 18);
    const lapMean = lapCount > 0 ? sumLap / lapCount : 0;
    const lapVar = lapCount > 0 ? Math.max(0, sumLapSq / lapCount - lapMean * lapMean) : 0;
    const laplacianSharpness = Math.min(1, Math.sqrt(lapVar) / 26);
    rawLapScores.push(laplacianSharpness);

    const edgeDensity = Math.min(1, (edgePx / frameSize) * 2.8);
    const sharpness = Math.min(1, gradSharp * 0.55 + laplacianSharpness * 0.45);
    const centerGradSharp = centerCount > 0 ? Math.min(1, sumCenterGrad / centerCount / 18) : gradSharp;
    const centerLapSharp = centerCount > 0 ? Math.min(1, (sumCenterLap / centerCount) / 22) : laplacianSharpness;
    const centerSharpness = Math.min(1, centerGradSharp * 0.55 + centerLapSharp * 0.45);
    const outerSharpness = outerCount > 0 ? Math.min(1, sumOuterGrad / outerCount / 18) : sharpness;
    const globalChangedFrac = f > 0 ? globalChangedPx / frameSize : 0;
    const staticFraction = f > 0 ? staticPx / frameSize : 0;
    // Whip-pan / camera shake: most of the frame shifts simultaneously while spatial detail drops
    const shake =
      f > 0 && motion > 0.25 && globalChangedFrac > 0.68
        ? Math.min(1, (globalChangedFrac - 0.5) * 1.6 + Math.max(0, 0.32 - sharpness) * 1.4)
        : 0;

    const fxVal = wSum > 0 ? wx / wSum : 0.5;
    const fyVal = wSum > 0 ? wy / wSum : 0.5;
    const fxDelta = f > 0 ? fxVal - prevFx : 0;
    const fyDelta = f > 0 ? fyVal - prevFy : 0;
    prevFx = fxVal;
    prevFy = fyVal;

    const hasBox = highEnergyPts >= 8 && rx1 > rx0 && ry1 > ry0;
    const rgbIdx = Math.min(warmthByRgbFrame.length - 1, Math.floor(f / 2));
    const warmth = warmthByRgbFrame.length > 0 && rgbIdx >= 0 ? warmthByRgbFrame[rgbIdx] : 0;

    const dhash = computeDHashFromGrayBuffer(buf, off, W, H);
    frameMetrics.push({
      t: Number((f / FPS).toFixed(3)),
      luma: Number(luma.toFixed(4)),
      motion: Number(motion.toFixed(4)),
      sharpness: Number(sharpness.toFixed(4)),
      centerSharpness: Number(centerSharpness.toFixed(4)),
      outerSharpness: Number(outerSharpness.toFixed(4)),
      laplacianSharpness: Number(laplacianSharpness.toFixed(4)),
      edgeDensity: Number(edgeDensity.toFixed(4)),
      clippedFrac: Number(clippedFrac.toFixed(4)),
      shake: Number(shake.toFixed(4)),
      staticFraction: Number(staticFraction.toFixed(4)),
      fx: Number(fxVal.toFixed(4)),
      fy: Number(fyVal.toFixed(4)),
      fxDelta: Number(fxDelta.toFixed(4)),
      fyDelta: Number(fyDelta.toFixed(4)),
      warmth,
      roiMinX: Number((hasBox ? rx0 : Math.max(0.15, fxVal - 0.22)).toFixed(3)),
      roiMinY: Number((hasBox ? ry0 : Math.max(0.15, fyVal - 0.22)).toFixed(3)),
      roiMaxX: Number((hasBox ? rx1 : Math.min(0.85, fxVal + 0.22)).toFixed(3)),
      roiMaxY: Number((hasBox ? ry1 : Math.min(0.85, fyVal + 0.22)).toFixed(3)),
      ...(dhash ? { dhash } : {}),
    });
  }

  // Per-video P75/P90 relative sharpness calibration so lighting/lens variations rank cleanly
  if (frameMetrics.length >= 4) {
    const sortedS = [...frameMetrics].map((m) => m.sharpness).sort((a, b) => a - b);
    const p90 = sortedS[Math.min(sortedS.length - 1, Math.floor(sortedS.length * 0.9))] || 0.35;
    if (p90 > 0.14) {
      for (const m of frameMetrics) {
        const relSharp = Math.min(1, m.sharpness / Math.max(0.22, p90));
        const blendedSharp = m.sharpness * 0.65 + relSharp * 0.35;
        m.sharpness = Number(Math.min(1, blendedSharp).toFixed(4));
      }
    }
  }

  return frameMetrics;
}

export async function ekstrakFrameMetricsVideo(
  videoPath: string,
  cfg: KonfigurasiData,
  folderCache?: string
): Promise<FrameVisualMetric[]> {
  const kunci = kunciDedupAnalisis(
    "frames",
    videoPath,
    "frames160_v8_g19",
    cfg,
    folderCache
  );
  return dedupAnalisisInFlight(
    kunci,
    () => ekstrakFrameMetricsVideoInternal(videoPath, cfg, folderCache),
    (metrics) => metrics.map((m) => ({ ...m }))
  );
}

async function ekstrakFrameMetricsVideoInternal(
  videoPath: string,
  cfg: KonfigurasiData,
  folderCache?: string
): Promise<FrameVisualMetric[]> {
  const cacheFile = pathCacheFrameMetrics(videoPath, cfg, folderCache);
  const cachedFrames = bacaCacheFrameMetrics(cacheFile);
  if (cachedFrames) return cachedFrames;

  const W = 160;
  const H = 284;
  const FPS = 6;
  const frameSize = W * H;

  // Gelombang 17: pass gray 6fps dan warmth RGB 3fps sama-sama decode
  // penuh sumber yang sama; jalankan paralel (dulu berurutan) dengan
  // decode VideoToolbox di macOS dan retry CPU per pass bila gagal.
  // Nilai metrik tidak berubah: filter dan urutan frame persis sama.
  const hwArgs = await argumenDecodeAnalisisHwaccel();
  const ambilBufferAnalisis = async (vf: string): Promise<Buffer> => {
    const jalan = (inputArgs: string[]) =>
      jalankanPerintahBufferStream("ffmpeg", [
        "-v",
        "error",
        ...inputArgs,
        "-i",
        videoPath,
        "-an",
        "-vf",
        vf,
        "-f",
        "rawvideo",
        "-",
      ]);
    try {
      return await jalan(hwArgs);
    } catch (hwErr) {
      if (!hwArgs.length) throw hwErr;
      tandaiDecodeAnalisisHwaccelGagal();
      return jalan([]);
    }
  };
  const rw = 24;
  const rh = 24;
  const [buf, rgbBuf] = await Promise.all([
    ambilBufferAnalisis(`fps=${FPS},scale=${W}:${H}:flags=bilinear,format=gray`).catch(
      () => Buffer.alloc(0)
    ),
    ambilBufferAnalisis(`fps=3,scale=${rw}:${rh}:flags=area,format=rgb24`).catch(() =>
      Buffer.alloc(0)
    ),
  ]);

  const frameMetrics = hitungFrameMetricsDariBuffer(buf, rgbBuf);

  if (cacheFile && frameMetrics.length) {
    try {
      fs.writeFileSync(cacheFile, JSON.stringify(frameMetrics), "utf8");
    } catch {
      // ignore
    }
  }
  return frameMetrics;
}

export async function generateTimestampedStoryboardSheet(params: {
  videoPath: string;
  durasi: number;
  outJpgPath: string;
  maxFrames?: number;
  frameMetrics?: FrameVisualMetric[];
}): Promise<{
  sheetPath: string;
  samples: Array<{ index: number; row: number; col: number; tSec: number }>;
}> {
  const { videoPath, durasi, outJpgPath, maxFrames = 16, frameMetrics } = params;
  const dur = Math.max(0.4, Number(durasi || 1));
  const count = Math.max(4, Math.min(maxFrames, Math.max(4, Math.round(dur * 2))));
  const cols = 4;
  const rows = Math.max(1, Math.ceil(count / cols));
  fs.mkdirSync(path.dirname(outJpgPath), { recursive: true });

  // Adaptive Keyframe Sampling biased toward motion/sharpness peaks & visual transitions
  if (Array.isArray(frameMetrics) && frameMetrics.length >= count + 2 && dur >= 1.5) {
    try {
      const sampleFps = 4;
      const quantStep = 1 / sampleFps;
      const maxFrameIdx = Math.max(1, Math.floor((dur - 0.12) * sampleFps));
      const pickedIndices = new Set<number>();
      // Baseline anchors (~40%) ensure full temporal coverage
      const anchorCount = Math.max(3, Math.floor(count * 0.4));
      for (let i = 0; i < anchorCount; i++) {
        const t = ((i + 0.35) / anchorCount) * Math.max(0.3, dur - 0.12);
        const fIdx = Math.max(0, Math.min(maxFrameIdx, Math.round(t * sampleFps)));
        pickedIndices.add(fIdx);
      }

      // Salience ranking (~60% adaptive peaks): action + sharpness + luma change, penalizing shake
      const scoredCandidates = frameMetrics
        .filter((m) => m.t >= 0.1 && m.t <= dur - 0.12)
        .map((m, idx, arr) => {
          const prev = idx > 0 ? arr[idx - 1] : m;
          const deltaLuma = Math.abs(m.luma - prev.luma);
          const salience =
            m.motion * 0.44 +
            m.centerSharpness * 0.44 +
            (m.edgeDensity ?? 0) * 0.24 +
            deltaLuma * 0.32 -
            m.shake * 0.72;
          return {
            fIdx: Math.max(0, Math.min(maxFrameIdx, Math.round(m.t * sampleFps))),
            salience,
          };
        })
        .sort((a, b) => b.salience - a.salience);

      for (const c of scoredCandidates) {
        if (pickedIndices.size >= count) break;
        const tooClose = [...pickedIndices].some((x) => Math.abs(x - c.fIdx) < 1);
        if (!tooClose) pickedIndices.add(c.fIdx);
      }

      // Top-up uniformly if needed
      for (let i = 0; i <= maxFrameIdx && pickedIndices.size < count; i++) {
        pickedIndices.add(i);
      }

      const sortedIdx = [...pickedIndices].sort((a, b) => a - b).slice(0, count);
      if (sortedIdx.length >= 4) {
        const selectExpr = sortedIdx.map((idx) => `eq(n\\,${idx})`).join("+");
        const tileWidth = count <= 12 ? 640 : 540;
        await jalankanPerintah(
          "ffmpeg",
          [
            "-y",
            "-i",
            videoPath,
            "-an",
            "-vf",
            `fps=${sampleFps},select='${selectExpr}',scale=${tileWidth}:-2,tile=${cols}x${rows}`,
            "-fps_mode",
            "vfr",
            "-frames:v",
            "1",
            "-q:v",
            "4",
            outJpgPath,
          ],
          undefined,
          { timeoutMs: 25_000 }
        );
        if (fs.existsSync(outJpgPath) && fs.statSync(outJpgPath).size > 512) {
          const samples = sortedIdx.map((fIdx, i) => ({
            index: i + 1,
            row: Math.floor(i / cols) + 1,
            col: (i % cols) + 1,
            tSec: Number(Math.min(Math.max(0, dur - 0.08), fIdx * quantStep).toFixed(2)),
          }));
          return { sheetPath: outJpgPath, samples };
        }
      }
    } catch {
      // fallback cleanly to uniform grid below
    }
  }

  const step = dur / Math.max(1, count);
  const samples: Array<{ index: number; row: number; col: number; tSec: number }> = [];
  for (let i = 0; i < count; i++) {
    const tSec = Number(Math.min(Math.max(0, dur - 0.08), (i + 0.35) * step).toFixed(2));
    samples.push({
      index: i + 1,
      row: Math.floor(i / cols) + 1,
      col: (i % cols) + 1,
      tSec,
    });
  }

  const targetFps = count / dur;
  await jalankanPerintah(
    "ffmpeg",
    [
      "-y",
      "-i",
      videoPath,
      "-an",
      "-vf",
      `fps=${targetFps.toFixed(4)},scale=540:-2,tile=${cols}x${rows}`,
      "-frames:v",
      "1",
      "-q:v",
      "4",
      outJpgPath,
    ],
    undefined,
    { timeoutMs: 25_000 }
  );
  return { sheetPath: outJpgPath, samples };
}

export async function generateTimelineSlotsContactStrip(params: {
  slots: Array<{
    slotIdx: number;
    videoPath: string;
    timestampSec: number;
    timestampsSec?: number[];
  }>;
  outJpgPath: string;
  maxSlots?: number;
}): Promise<{
  stripPath: string;
  tileMappingText: string;
  base64: string;
} | null> {
  const { slots, outJpgPath, maxSlots = 12 } = params;
  const valid = slots
    .filter((s) => s && s.videoPath && fs.existsSync(s.videoPath))
    .slice(0, Math.max(1, maxSlots));
  if (valid.length === 0) return null;

  try {
    fs.mkdirSync(path.dirname(outJpgPath), { recursive: true });
    const hasTriplet = valid.some(
      (s) => Array.isArray(s.timestampsSec) && s.timestampsSec.length >= 2
    );
    const cols = hasTriplet ? Math.min(2, valid.length) : Math.min(4, valid.length);
    const rows = Math.max(1, Math.ceil(valid.length / cols));
    const args: string[] = ["-y"];
    const filterParts: string[] = [];
    const concatInputs: string[] = [];
    const mapLabels: string[] = [];

    let inputIdx = 0;
    valid.forEach((s, idx) => {
      const rawTimes =
        Array.isArray(s.timestampsSec) && s.timestampsSec.length >= 2
          ? s.timestampsSec.slice(0, 3).map((t) => Math.max(0, Number(t || 0)))
          : [Math.max(0, Number(s.timestampSec || 0))];

      const row = Math.floor(idx / cols) + 1;
      const col = (idx % cols) + 1;

      if (hasTriplet) {
        const subLabels: string[] = [];
        const paddedTimes =
          rawTimes.length === 3
            ? rawTimes
            : rawTimes.length === 2
              ? [rawTimes[0], (rawTimes[0] + rawTimes[1]) / 2, rawTimes[1]]
              : [rawTimes[0], rawTimes[0], rawTimes[0]];

        paddedTimes.forEach((ts, fi) => {
          args.push("-ss", ts.toFixed(3), "-i", s.videoPath);
          const lbl = `[f${idx}_${fi}]`;
          filterParts.push(
            `[${inputIdx}:v]trim=frames=1,scale=136:210:force_original_aspect_ratio=increase,crop=136:210,setsar=1${lbl}`
          );
          subLabels.push(lbl);
          inputIdx++;
        });
        filterParts.push(
          `${subLabels.join("")}hstack=inputs=3,pad=416:218:4:4:color=#0B1020,setsar=1[v${idx}]`
        );
        mapLabels.push(
          `Kotak #${idx + 1} (baris ${row}, kol ${col}) = Slot #${s.slotIdx} (${path.basename(s.videoPath)} | awal ${paddedTimes[0].toFixed(2)}s, tengah ${paddedTimes[1].toFixed(2)}s, akhir ${paddedTimes[2].toFixed(2)}s)`
        );
      } else {
        const ts = rawTimes[0];
        args.push("-ss", ts.toFixed(3), "-i", s.videoPath);
        filterParts.push(
          `[${inputIdx}:v]trim=frames=1,scale=200:280:force_original_aspect_ratio=increase,crop=200:280,pad=206:286:3:3:color=#0B1020,setsar=1[v${idx}]`
        );
        inputIdx++;
        mapLabels.push(
          `Kotak #${idx + 1} (baris ${row}, kol ${col}) = Slot #${s.slotIdx} (${path.basename(s.videoPath)} @ ${ts.toFixed(2)}s)`
        );
      }
      concatInputs.push(`[v${idx}]`);
    });

    const filterComplex = `${filterParts.join(";")};${concatInputs.join("")}concat=n=${valid.length}:v=1:a=0,tile=${cols}x${rows}[out]`;
    args.push("-an", "-filter_complex", filterComplex, "-map", "[out]", "-frames:v", "1", "-q:v", "4", outJpgPath);

    await jalankanPerintah("ffmpeg", args, undefined, { timeoutMs: 26_000 });
    if (!fs.existsSync(outJpgPath) || fs.statSync(outJpgPath).size < 256) {
      return null;
    }
    const base64 = fs.readFileSync(outJpgPath).toString("base64");
    if (!base64) return null;
    return {
      stripPath: outJpgPath,
      tileMappingText: mapLabels.join(" | "),
      base64,
    };
  } catch {
    return null;
  }
}

export async function probeVideoDiegeticAudioProfile(
  videoPath: string,
  durasi: number,
  folderCache?: string
): Promise<{ hasAudio: boolean; windows: Array<{ t: number; rms: number }> }> {
  if (!videoPath || !fs.existsSync(videoPath)) return { hasAudio: false, windows: [] };
  let cacheFile: string | null = null;
  if (folderCache) {
    try {
      const st = fs.statSync(videoPath);
      const key = crypto
        .createHash("sha256")
        .update(`${path.resolve(videoPath)}:${st.size}:${st.mtimeMs}:diegetic_v1`)
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `diegetic_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (cached && Array.isArray(cached.windows)) return cached;
      }
    } catch {
      cacheFile = null;
    }
  }

  const audioCount = await cekAudioStreamsVideo(videoPath).catch(() => 0);
  if (audioCount <= 0) {
    const res = { hasAudio: false, windows: [] };
    if (cacheFile) {
      try { fs.writeFileSync(cacheFile, JSON.stringify(res), "utf8"); } catch {}
    }
    return res;
  }

  try {
    const rate = 2000;
    const pcm = await jalankanPerintahBuffer("ffmpeg", [
      "-v",
      "error",
      "-t",
      Math.min(60, Math.max(2, durasi)).toFixed(1),
      "-i",
      videoPath,
      "-vn",
      "-ac",
      "1",
      "-ar",
      String(rate),
      "-f",
      "f32le",
      "-",
    ]);
    const totalSamples = Math.floor(pcm.length / 4);
    const winSamples = Math.floor(rate * 0.2);
    const windows: Array<{ t: number; rms: number }> = [];
    for (let i = 0; i + winSamples <= totalSamples; i += winSamples) {
      let sq = 0;
      for (let j = 0; j < winSamples; j++) {
        const val = pcm.readFloatLE((i + j) * 4);
        sq += val * val;
      }
      windows.push({
        t: Number(((i / rate)).toFixed(2)),
        rms: Number(Math.sqrt(sq / winSamples).toFixed(4)),
      });
    }
    const res = { hasAudio: windows.length > 0, windows };
    if (cacheFile) {
      try { fs.writeFileSync(cacheFile, JSON.stringify(res), "utf8"); } catch {}
    }
    return res;
  } catch {
    return { hasAudio: false, windows: [] };
  }
}

export async function analisisSinyalUnitVideo(params: {
  videoPath: string;
  videoIndex: number;
  units: Array<{ unit: number; video: number; a: number; b: number; durasi: number }>;
  folderCache?: string;
  cfg: KonfigurasiData;
}): Promise<VisualUnitAnalysis[]> {
  const { videoPath, videoIndex, units, folderCache, cfg } = params;
  const unitsVideo = units.filter((u) => u.video === videoIndex);
  if (!unitsVideo.length) return [];

  let cacheFile: string | null = null;
  if (folderCache && cfg.gunakan_cache) {
    try {
      const st = fs.statSync(videoPath);
      const unitSig = unitsVideo.map((u) => `${u.a.toFixed(2)}-${u.b.toFixed(2)}`).join(",");
      const trimFlag = cfg.auto_trim_edge_blur !== false ? 1 : 0;
      const key = crypto
        .createHash("sha256")
        .update(`${path.resolve(videoPath)}:${st.size}:${st.mtimeMs}:${unitSig}:v12:trim=${trimFlag}`)
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `sinyal_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (Array.isArray(cached) && cached.length === unitsVideo.length) {
          return cached;
        }
      }
    } catch {
      cacheFile = null;
    }
  }

  const frameMetrics = await ekstrakFrameMetricsVideo(videoPath, cfg, folderCache);
  const maxUnitB = unitsVideo.reduce((mx, u) => Math.max(mx, u.b), 5);
  const diegeticProfile = await probeVideoDiegeticAudioProfile(videoPath, maxUnitB, folderCache).catch(
    () => ({ hasAudio: false, windows: [] })
  );

  const hasil: VisualUnitAnalysis[] = unitsVideo.map((u) => {
    const inUnitRaw = frameMetrics.filter((m) => m.t >= u.a - 0.15 && m.t <= u.b + 0.15);
    if (!inUnitRaw.length) {
      return {
        ...u,
        gerak: 0.55,
        gerak_awal: 0.55,
        peak_motion_offset: Number(u.a.toFixed(3)),
        peak_sharpness_offset: Number(u.a.toFixed(3)),
        apex_start: Number(u.a.toFixed(3)),
        apex_end: Number(u.b.toFixed(3)),
        apex_peak_t: Number(((u.a + u.b) * 0.5).toFixed(3)),
        pre_roll_start: Number(u.a.toFixed(3)),
        is_action_peak: false,
        motion_envelope_score: 0.5,
        roi_box: { x: 0.25, y: 0.2, w: 0.5, h: 0.6 },
        sharpness_center: 0.65,
        shake_ratio: 0,
        is_unusable: false,
        kecemerlangan: 0.68,
        kontras_ketajaman: 0.68,
        focus_x: 0.5,
        focus_y: 0.5,
        jenis_bidikan: "medium",
        luma_avg: 0.52,
        warmth_score: 0,
        motion_direction: "static",
        sharpness_stability: 0.85,
        has_clean_diegetic_audio: false,
        diegetic_audio_rms: 0,
        tags_visual: ["demo_jelas"],
      };
    }

    let uA = Number(u.a);
    let uB = Number(u.b);
    const isEdgeBad = (m: { shake: number; sharpness: number; luma: number }): boolean =>
      m.shake > 0.35 || m.sharpness < 0.14 || m.luma < 0.08 || m.luma > 0.94;

    if (cfg.auto_trim_edge_blur !== false && inUnitRaw.length >= 4 && uB - uA >= 1.2) {
      const sorted = [...inUnitRaw].sort((x, y) => x.t - y.t);
      const minDur = 0.85;
      const unitDurRaw = uB - uA;
      const canTrimWalk = unitDurRaw >= 2.2;
      const maxEdgeTrim = canTrimWalk
        ? Math.min(2.5, Number((unitDurRaw * 0.36).toFixed(3)))
        : 1.05;
      const sortedShp = [...sorted].map((m) => m.sharpness).sort((x, y) => x - y);
      const medianSharp = sortedShp[Math.floor(sortedShp.length * 0.5)] || 0.3;
      const isEdgeWalkOrBad = (m: FrameVisualMetric): boolean => {
        if (isEdgeBad(m)) return true;
        if (!canTrimWalk) return false;
        const rapidCentroidShift =
          Math.abs(m.fxDelta ?? 0) > 0.022 || Math.abs(m.fyDelta ?? 0) > 0.022;
        const softEdgeDrop = m.sharpness < medianSharp * 0.88;
        const roiW = (m.roiMaxX ?? 0.7) - (m.roiMinX ?? 0.3);
        const borderOrWideWalk =
          (roiW > 0.72 || (m.roiMinX ?? 0.3) < 0.08 || (m.roiMaxX ?? 0.7) > 0.92) &&
          m.motion > 0.34;
        return m.shake > 0.32 || (m.motion > 0.38 && (rapidCentroidShift || softEdgeDrop)) || borderOrWideWalk;
      };

      let trimStart = uA;
      let trimEnd = uB;

      // Trim consecutive shaky/blurry/dark or tripod walk-in frames at start edge
      for (let idx = 0; idx < sorted.length; idx++) {
        const m = sorted[idx];
        if (m.t < uA - 0.05) continue;
        if (m.t - uA > maxEdgeTrim) break;
        if (!isEdgeWalkOrBad(m)) break;
        const candidateStart = Math.min(uA + maxEdgeTrim, sorted[idx + 1]?.t ?? m.t + 0.2);
        if (trimEnd - candidateStart >= minDur) {
          trimStart = Math.max(trimStart, candidateStart);
        } else {
          break;
        }
      }

      // Trim consecutive shaky/blurry/dark or tripod walk-out frames at end edge
      for (let idx = sorted.length - 1; idx >= 0; idx--) {
        const m = sorted[idx];
        if (m.t > uB + 0.05) continue;
        if (uB - m.t > maxEdgeTrim) break;
        if (!isEdgeWalkOrBad(m)) break;
        const candidateEnd = Math.max(uB - maxEdgeTrim, sorted[idx - 1]?.t ?? m.t - 0.2);
        if (candidateEnd - trimStart >= minDur) {
          trimEnd = Math.min(trimEnd, candidateEnd);
        } else {
          break;
        }
      }

      // Also locate best contiguous clean sub-envelope if internal whip-pan/defocus split exists in long takes
      if (trimEnd - trimStart >= 2.2) {
        let bestRunStart = -1;
        let bestRunEnd = -1;
        let curRunStart = -1;
        for (const m of sorted) {
          if (m.t < trimStart || m.t > trimEnd) continue;
          if (!isEdgeBad(m)) {
            if (curRunStart < 0) curRunStart = m.t;
            if (m.t - curRunStart > bestRunEnd - bestRunStart) {
              bestRunStart = curRunStart;
              bestRunEnd = m.t;
            }
          } else {
            curRunStart = -1;
          }
        }
        if (bestRunStart >= 0 && bestRunEnd - bestRunStart >= 1.25 && bestRunEnd - bestRunStart < (trimEnd - trimStart) * 0.85) {
          trimStart = Math.max(trimStart, bestRunStart);
          trimEnd = Math.min(trimEnd, bestRunEnd);
        }
      }

      if (trimEnd - trimStart >= minDur) {
        uA = Number(trimStart.toFixed(3));
        uB = Number(trimEnd.toFixed(3));
      }
    }

    const inUnitFiltered = frameMetrics.filter((m) => m.t >= uA - 0.12 && m.t <= uB + 0.12);
    const inUnit = inUnitFiltered.length ? inUnitFiltered : inUnitRaw;

    const avgMotion = inUnit.reduce((a, m) => a + m.motion, 0) / inUnit.length;
    const avgLuma = inUnit.reduce((a, m) => a + m.luma, 0) / inUnit.length;
    const avgWarmth = inUnit.reduce((a, m) => a + (m.warmth ?? 0), 0) / inUnit.length;
    const avgSharp = inUnit.reduce((a, m) => a + m.sharpness, 0) / inUnit.length;
    const avgCenterSharp = inUnit.reduce((a, m) => a + m.centerSharpness, 0) / inUnit.length;
    const avgOuterSharp = inUnit.reduce((a, m) => a + m.outerSharpness, 0) / inUnit.length;
    const avgShake = inUnit.reduce((a, m) => a + m.shake, 0) / inUnit.length;
    const avgEdgeDensity = inUnit.reduce((a, m) => a + (m.edgeDensity ?? m.sharpness), 0) / inUnit.length;
    const avgClipped = inUnit.reduce((a, m) => a + (m.clippedFrac ?? 0), 0) / inUnit.length;
    const sortedShpUnit = [...inUnit].map((m) => m.sharpness).sort((x, y) => x - y);
    const p75Sharpness =
      sortedShpUnit[Math.min(sortedShpUnit.length - 1, Math.floor(sortedShpUnit.length * 0.75))] ?? avgSharp;
    const frozenSamples = inUnit.filter((m) => (m.staticFraction ?? 0) >= 0.96 && m.motion < 0.025).length;
    const freezeRatio = Number((frozenSamples / Math.max(1, inUnit.length)).toFixed(3));
    const avgFx = inUnit.reduce((a, m) => a + m.fx, 0) / inUnit.length;
    const avgFy = inUnit.reduce((a, m) => a + m.fy, 0) / inUnit.length;
    const sumFxDelta = inUnit.reduce((a, m) => a + (m.fxDelta ?? 0), 0);
    const sumFyDelta = inUnit.reduce((a, m) => a + (m.fyDelta ?? 0), 0);
    const sharpVar =
      inUnit.reduce((a, m) => a + Math.pow(m.sharpness - avgSharp, 2), 0) / inUnit.length;
    const sharpnessStability = Number(
      Math.max(0.15, Math.min(0.99, 1 - Math.sqrt(sharpVar) * 2.5)).toFixed(3)
    );

    let motionDirection: MotionDirection = "static";
    if (avgShake > 0.38) {
      motionDirection = "erratic";
    } else if (Math.abs(sumFxDelta) > 0.09 && Math.abs(sumFxDelta) >= Math.abs(sumFyDelta) * 1.15) {
      motionDirection = sumFxDelta > 0 ? "right" : "left";
    } else if (Math.abs(sumFyDelta) > 0.09) {
      motionDirection = "vertical";
    } else if (avgMotion >= 0.28) {
      const halfIdx = Math.max(1, Math.floor(inUnit.length / 2));
      const earlyRoiW =
        inUnit.slice(0, halfIdx).reduce((acc, m) => acc + ((m.roiMaxX ?? 0.7) - (m.roiMinX ?? 0.3)), 0) /
        halfIdx;
      const lateRoiW =
        inUnit.slice(halfIdx).reduce((acc, m) => acc + ((m.roiMaxX ?? 0.7) - (m.roiMinX ?? 0.3)), 0) /
        Math.max(1, inUnit.length - halfIdx);
      if (lateRoiW - earlyRoiW > 0.06) motionDirection = "push_in";
      else if (earlyRoiW - lateRoiW > 0.06) motionDirection = "pull_out";
    }

    // 1. Motion-Acceleration -> Apex -> Settle detector (for Hook / Demo / Proof Action)
    let bestMotionOffset = uA;
    let bestMotionScore = -1;
    let bestWinMotion = avgMotion;
    let bestEnvelopeScore = 0;
    let apexStart = uA;
    let apexEnd = Math.min(uB, uA + 1.2);

    // 2. Best crisp & steady product-focus window (for Bukti / Solusi / Keinginan / CTA)
    let bestSharpOffset = uA;
    let bestSharpScore = -1;

    const maxOffset = Math.max(uA, uB - 0.85);
    for (let tCand = uA; tCand <= maxOffset + 0.01; tCand += 0.16) {
      const winFrames = inUnit.filter((m) => m.t >= tCand && m.t <= tCand + 0.6);
      if (!winFrames.length) continue;
      const wMot = winFrames.reduce((a, m) => a + m.motion, 0) / winFrames.length;
      const wShp = winFrames.reduce((a, m) => a + m.sharpness, 0) / winFrames.length;
      const wCtr = winFrames.reduce((a, m) => a + m.centerSharpness, 0) / winFrames.length;
      const wShk = winFrames.reduce((a, m) => a + m.shake, 0) / winFrames.length;
      const accel =
        winFrames.length >= 2
          ? Math.max(0, winFrames[winFrames.length - 1].motion - winFrames[0].motion)
          : 0;

      const envScore = wMot * 0.55 + accel * 0.25 + wShp * 0.30 - wShk * 0.65;
      if (envScore > bestMotionScore) {
        bestMotionScore = envScore;
        bestEnvelopeScore = Math.max(0, Math.min(1, envScore));
        bestWinMotion = wMot;
        apexStart = Number(tCand.toFixed(3));
        // Pre-roll 0.32s lead-in before apex climax
        bestMotionOffset = Math.max(uA, Number((tCand - 0.32).toFixed(3)));
      }

      const shpScore = wCtr * 0.55 + wShp * 0.35 - wShk * 0.65 - Math.max(0, wMot - 0.72) * 0.25;
      if (shpScore > bestSharpScore) {
        bestSharpScore = shpScore;
        bestSharpOffset = Math.max(uA, tCand - 0.05);
      }
    }

    // Expand apexEnd forward while motion stays active (>= 55% of apex intensity) up to +1.8s
    const sortedUnit = [...inUnit].sort((x, y) => x.t - y.t);
    const thresholdMot = Math.max(0.18, bestWinMotion * 0.55);
    let endCand = Math.min(uB, apexStart + 0.8);
    for (const m of sortedUnit) {
      if (m.t < apexStart + 0.45) continue;
      if (m.t > apexStart + 1.85) break;
      if (m.motion >= thresholdMot && m.shake < 0.45) {
        endCand = Math.min(uB, Math.max(endCand, m.t + 0.18));
      } else if (m.t > apexStart + 0.9 && m.motion < thresholdMot * 0.75) {
        break;
      }
    }
    apexEnd = Number(Math.max(apexStart + 0.45, Math.min(uB, endCand)).toFixed(3));
    const preRollStart = Number(Math.max(uA, apexStart - 0.32).toFixed(3));

    // Exact single crisp instant peak inside [apexStart, apexEnd] for Apex-to-Vocal-Stress alignment
    const apexCandidates = sortedUnit.filter((m) => m.t >= apexStart - 0.08 && m.t <= apexEnd + 0.08);
    let apexPeakT = Number(((apexStart + apexEnd) * 0.5).toFixed(3));
    let apexPeakScore = -Infinity;
    for (const m of apexCandidates) {
      const sc = m.motion * 0.58 + m.centerSharpness * 0.35 + m.sharpness * 0.15 - m.shake * 0.7;
      if (sc > apexPeakScore) {
        apexPeakScore = sc;
        apexPeakT = Number(m.t.toFixed(3));
      }
    }

    // Aggregate ROI bounding box around apex/active frames
    const apexFrames = sortedUnit.filter((m) => m.t >= apexStart - 0.15 && m.t <= apexEnd + 0.15);
    const roiPool = apexFrames.length ? apexFrames : sortedUnit;
    const minX = roiPool.reduce((acc, m) => acc + (m.roiMinX ?? Math.max(0.1, m.fx - 0.2)), 0) / roiPool.length;
    const minY = roiPool.reduce((acc, m) => acc + (m.roiMinY ?? Math.max(0.1, m.fy - 0.2)), 0) / roiPool.length;
    const maxX = roiPool.reduce((acc, m) => acc + (m.roiMaxX ?? Math.min(0.9, m.fx + 0.2)), 0) / roiPool.length;
    const maxY = roiPool.reduce((acc, m) => acc + (m.roiMaxY ?? Math.min(0.9, m.fy + 0.2)), 0) / roiPool.length;
    const roiW = Math.max(0.24, Math.min(0.9, maxX - minX));
    const roiH = Math.max(0.24, Math.min(0.9, maxY - minY));
    const roiX = Math.max(0.05, Math.min(1 - roiW - 0.05, minX));
    const roiY = Math.max(0.05, Math.min(1 - roiH - 0.05, minY));
    const roiBox = {
      x: Number(roiX.toFixed(3)),
      y: Number(roiY.toFixed(3)),
      w: Number(roiW.toFixed(3)),
      h: Number(roiH.toFixed(3)),
    };

    // Penalize overly dark (<0.18), blown-out (>0.90), or heavily clipped frames
    let expScore = 1 - Math.abs(avgLuma - 0.52) * 1.35 - Math.max(0, avgClipped - 0.12) * 0.9;
    if (avgLuma < 0.16 || avgLuma > 0.91) expScore *= 0.6;
    const kecemerlangan = Number(Math.max(0.15, Math.min(0.98, expScore)).toFixed(3));
    const gerak = Number(Math.max(0.12, Math.min(0.98, 0.2 + avgMotion * 0.85)).toFixed(3));
    const gerakAwal = Number(Math.max(0.12, Math.min(0.98, 0.2 + bestWinMotion * 0.85)).toFixed(3));
    const kontrasKetajaman = Number(
      Math.max(0.15, Math.min(0.98, 0.2 + avgSharp * 0.62 + p75Sharpness * 0.22)).toFixed(3)
    );
    const sharpnessCenter = Number(
      Math.max(0.15, Math.min(0.98, 0.2 + avgCenterSharp * 0.84)).toFixed(3)
    );
    const shakeRatio = Number(Math.max(0, Math.min(1, avgShake)).toFixed(3));
    const centerRatio = avgCenterSharp / Math.max(0.05, avgOuterSharp);
    const macroDetailQuality = Number(
      Math.max(
        0,
        Math.min(1, avgCenterSharp * 0.5 + avgEdgeDensity * 0.28 + (centerRatio >= 1.15 ? 0.22 : 0.08))
      ).toFixed(3)
    );

    const hasMacroTexture =
      avgCenterSharp >= 0.29 || (macroDetailQuality >= 0.48 && avgEdgeDensity >= 0.11);
    const isUnusable =
      avgLuma < 0.09 ||
      avgLuma > 0.94 ||
      avgClipped >= 0.52 ||
      (avgSharp < 0.16 && avgCenterSharp < 0.19) ||
      shakeRatio > 0.65 ||
      (freezeRatio >= 0.9 && avgMotion < 0.025 && avgSharp < 0.28 && !hasMacroTexture);

    const isActionPeak =
      !isUnusable &&
      bestEnvelopeScore >= 0.4 &&
      bestWinMotion >= Math.max(0.28, avgMotion * 1.2) &&
      avgSharp >= 0.2 &&
      shakeRatio < 0.55;

    let jenisBidikan = "medium";
    if (gerak >= 0.58 && shakeRatio < 0.6) {
      jenisBidikan = "action";
    } else if (
      (centerRatio >= 1.18 && sharpnessCenter >= 0.48) ||
      (kontrasKetajaman >= 0.6 && gerak < 0.52)
    ) {
      jenisBidikan = "close-up";
    } else if (gerak < 0.35 && sharpnessCenter < 0.44) {
      jenisBidikan = "wide";
    }

    const motionVar =
      inUnit.reduce((a, m) => a + Math.pow(m.motion - avgMotion, 2), 0) / inUnit.length;
    const tagsVisual: string[] = [];
    if (gerak >= 0.56 || gerakAwal >= 0.64) tagsVisual.push("gerak_tinggi");
    if (motionVar >= 0.012 || gerakAwal >= 0.7 || isActionPeak) tagsVisual.push("aksi_cepat");
    if (isActionPeak) tagsVisual.push("momen_puncak");
    if ((kontrasKetajaman >= 0.58 || centerRatio >= 1.18) && gerak < 0.56) {
      tagsVisual.push("close_up_tajam");
    }
    if (centerRatio >= 1.2) tagsVisual.push("fokus_tengah");
    if (avgLuma >= 0.4 && avgLuma <= 0.78) tagsVisual.push("cerah");
    if (gerak >= 0.4 && kontrasKetajaman >= 0.52 && !isUnusable) tagsVisual.push("demo_jelas");
    if (freezeRatio >= 0.85) tagsVisual.push("gambar_beku");
    if (isUnusable) tagsVisual.push("kurang_layak");

    const isScrollStopperHeuristic =
      !isUnusable && ((isActionPeak && gerakAwal >= 0.6) || (motionVar >= 0.018 && kontrasKetajaman >= 0.5));
    const affiliatePillarHeuristic: VisualUnitAnalysis["affiliate_pillar"] = isScrollStopperHeuristic
      ? "hook"
      : jenisBidikan === "close-up" || macroDetailQuality >= 0.66
        ? "penjelasan_produk"
        : avgLuma >= 0.45 && kontrasKetajaman >= 0.55 && gerak < 0.52 && avgClipped < 0.16
          ? "penutup"
          : "solusi_produk";

    const focusBlendX = avgFx * 0.6 + (roiBox.x + roiBox.w * 0.5) * 0.4;
    const focusBlendY = avgFy * 0.6 + (roiBox.y + roiBox.h * 0.5) * 0.4;

    const repTargetT = isActionPeak ? apexPeakT : (uA + uB) * 0.5;
    let repDhash: string | undefined;
    let bestDhashDist = Infinity;
    for (const m of inUnit) {
      if (!m.dhash) continue;
      const d = Math.abs(m.t - repTargetT);
      if (d < bestDhashDist) {
        bestDhashDist = d;
        repDhash = m.dhash;
      }
    }

    const diegeticWin = diegeticProfile.hasAudio
      ? diegeticProfile.windows.filter((w) => w.t >= uA && w.t <= uB)
      : [];
    const diegeticAvg =
      diegeticWin.length > 0
        ? diegeticWin.reduce((acc, w) => acc + w.rms, 0) / diegeticWin.length
        : 0;
    const diegeticMax =
      diegeticWin.length > 0 ? diegeticWin.reduce((mx, w) => Math.max(mx, w.rms), 0) : 0;
    const hasCleanDiegeticAudio =
      diegeticProfile.hasAudio && !isUnusable && diegeticAvg >= 0.008 && diegeticMax <= 0.65;

    return {
      ...u,
      a: uA,
      b: uB,
      durasi: Number(Math.max(0.2, uB - uA).toFixed(3)),
      gerak,
      gerak_awal: gerakAwal,
      peak_motion_offset: Number(bestMotionOffset.toFixed(3)),
      peak_sharpness_offset: Number(bestSharpOffset.toFixed(3)),
      apex_start: apexStart,
      apex_end: apexEnd,
      apex_peak_t: apexPeakT,
      pre_roll_start: preRollStart,
      is_action_peak: isActionPeak,
      motion_envelope_score: Number(bestEnvelopeScore.toFixed(3)),
      roi_box: roiBox,
      sharpness_center: sharpnessCenter,
      shake_ratio: shakeRatio,
      freeze_ratio: freezeRatio,
      edge_density: Number(avgEdgeDensity.toFixed(3)),
      clipped_exposure_ratio: Number(avgClipped.toFixed(3)),
      sharpness_p75: Number(p75Sharpness.toFixed(3)),
      macro_detail_quality: macroDetailQuality,
      affiliate_pillar: affiliatePillarHeuristic,
      ...(isScrollStopperHeuristic
        ? { is_scroll_stopper: true, scroll_stop_reason: "Lonjakan aksi awal tajam" }
        : {}),
      is_unusable: isUnusable,
      kecemerlangan,
      kontras_ketajaman: kontrasKetajaman,
      focus_x: Number(Math.max(0.15, Math.min(0.85, focusBlendX)).toFixed(3)),
      focus_y: Number(Math.max(0.15, Math.min(0.85, focusBlendY)).toFixed(3)),
      jenis_bidikan: jenisBidikan,
      luma_avg: Number(avgLuma.toFixed(3)),
      warmth_score: Number(avgWarmth.toFixed(3)),
      motion_direction: motionDirection,
      sharpness_stability: sharpnessStability,
      has_clean_diegetic_audio: hasCleanDiegeticAudio,
      diegetic_audio_rms: Number(diegeticAvg.toFixed(4)),
      tags_visual: tagsVisual,
      ...(repDhash ? { visual_dhash: repDhash } : {}),
    };
  });

  if (cacheFile) {
    try {
      fs.writeFileSync(cacheFile, JSON.stringify(hasil), "utf8");
    } catch {
      // ignore cache write failure
    }
  }
  return hasil;
}

export function remapTimestampAfterTrim(
  t: number,
  keepSegments: Array<[number, number]>
): number {
  if (!keepSegments.length) return Number(Math.max(0, t).toFixed(4));
  let acc = 0;
  for (const [a, b] of keepSegments) {
    if (t <= a) return Number(acc.toFixed(4));
    if (t <= b) return Number((acc + (t - a)).toFixed(4));
    acc += Math.max(0, b - a);
  }
  return Number(acc.toFixed(4));
}

export async function preprosesAudioUntukTranskrip(
  audioPath: string,
  folderCache?: string
): Promise<string> {
  if (!audioPath || !fs.existsSync(audioPath)) return audioPath;
  try {
    const st = fs.statSync(audioPath);
    if (st.size < 256) return audioPath;
    const key = crypto
      .createHash("sha256")
      .update(`${path.resolve(audioPath)}:${st.size}:${st.mtimeMs}:stt_prep_v1`)
      .digest("hex")
      .slice(0, 20);
    const cacheDir = folderCache || path.join(os.tmpdir(), "clipcut_stt_cache");
    fs.mkdirSync(cacheDir, { recursive: true });
    const outWav = path.join(cacheDir, `stt_clean_${key}.wav`);
    if (fs.existsSync(outWav) && fs.statSync(outWav).size > 2000) {
      return outWav;
    }

    const caps = await deteksiKapabilitasFfmpeg();
    const afChain = [
      "highpass=f=85",
      "lowpass=f=7500",
      caps.hasAfftdn ? "afftdn=nf=-25" : "",
      "loudnorm=I=-16:TP=-1.5:LRA=11",
    ]
      .filter(Boolean)
      .join(",");

    await jalankanPerintah("ffmpeg", [
      "-y",
      "-i",
      audioPath,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-af",
      afChain,
      "-c:a",
      "pcm_s16le",
      outWav,
    ]);
    if (fs.existsSync(outWav) && fs.statSync(outWav).size > 2000) {
      return outWav;
    }
  } catch {
    // Graceful fallback to raw audio (e.g. small test fixtures or unsupported codecs)
  }
  return audioPath;
}

export async function cekAudioStreamsVideo(videoPath: string): Promise<number> {
  if (!videoPath || !fs.existsSync(videoPath)) return 0;
  try {
    const { stdout } = await jalankanPerintah("ffprobe", [
      "-v",
      "error",
      "-analyzeduration",
      "20M",
      "-probesize",
      "20M",
      "-select_streams",
      "a",
      "-show_entries",
      "stream=index",
      "-of",
      "csv=p=0",
      videoPath,
    ]);
    return stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean).length;
  } catch {
    return 0;
  }
}

export async function stripAudioFromVideoLossless(
  videoPath: string
): Promise<{ stripped: boolean; reason?: string }> {
  if (!videoPath || !fs.existsSync(videoPath)) {
    return { stripped: false, reason: "missing_file" };
  }
  let tmpPath = "";
  try {
    const st = fs.statSync(videoPath);
    if (!st.isFile() || st.size < 256) {
      return { stripped: false, reason: "file_too_small" };
    }
    const audioCount = await cekAudioStreamsVideo(videoPath);
    if (audioCount <= 0) {
      return { stripped: false, reason: "no_audio_stream" };
    }
    const dir = path.dirname(videoPath);
    const ext = path.extname(videoPath) || ".mp4";
    const extLower = ext.toLowerCase();
    const base = path.basename(videoPath, ext);
    tmpPath = path.join(dir, `.${base}_noaudio_${Date.now()}_${Math.random().toString(36).slice(2, 6)}${ext}`);

    const ffArgs = [
      "-y",
      "-i",
      videoPath,
      "-map",
      "0:v",
      "-c:v",
      "copy",
      "-an",
      ...(extLower === ".mp4" || extLower === ".m4v" || extLower === ".mov"
        ? ["-movflags", "+faststart"]
        : []),
      tmpPath,
    ];
    await jalankanPerintah("ffmpeg", ffArgs);

    if (!fs.existsSync(tmpPath) || fs.statSync(tmpPath).size < 256) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      return { stripped: false, reason: "empty_output" };
    }

    const outAudioCount = await cekAudioStreamsVideo(tmpPath);
    if (outAudioCount > 0) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      return { stripped: false, reason: "strip_incomplete" };
    }

    fs.renameSync(tmpPath, videoPath);
    return { stripped: true };
  } catch (err: any) {
    try {
      if (tmpPath && fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    return { stripped: false, reason: err?.message || "ffmpeg_failed" };
  }
}

const STANDARD_RENDER_VIDEO_EXT = new Set([".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"]);

export interface ProbeVideoFastSummary {
  durasi: number | null;
  validStream: boolean;
  audioCount: number;
  info: InfoVideo | null;
}

/**
 * Satu probe ffprobe untuk durasi + validitas stream + info video +
 * jumlah audio (setara durasiFile + hasValidVideoStream +
 * deteksiInfoVideo untuk file yang sehat). Diekspor agar validasiVideo
 * di project.ts tidak men-spawn tiga probe terpisah per file. Hasil
 * sehat di-cache in-memory (path+size+mtime, lihat denganCacheProbe);
 * hasil tidak valid tidak di-cache agar jalur perbaikan tetap segar.
 * Pemanggil yang butuh fallback decode (durasi dari ffmpeg, cek 1 frame)
 * tetap harus melakukannya sendiri bila ringkasan ini tidak lengkap.
 */
export async function probeVideoFastSummary(
  videoPath: string
): Promise<ProbeVideoFastSummary> {
  return denganCacheProbe(
    "fast",
    videoPath,
    () => probeVideoFastSummaryTanpaCache(videoPath),
    (hasil) => hasil.validStream && hasil.durasi !== null && hasil.info !== null,
    (hasil) => ({ ...hasil, info: hasil.info ? { ...hasil.info } : null })
  );
}

async function probeVideoFastSummaryTanpaCache(
  videoPath: string
): Promise<ProbeVideoFastSummary> {
  try {
    const { stdout } = await jalankanPerintah(
      "ffprobe",
      [
        "-v",
        "error",
        "-analyzeduration",
        "20M",
        "-probesize",
        "20M",
        "-show_entries",
        "format=duration:stream=codec_type,codec_name,duration,width,height,avg_frame_rate,r_frame_rate,color_transfer,color_primaries,color_space,color_range,pix_fmt,bits_per_raw_sample:stream_side_data=side_data_type,rotation:stream_tags=rotate",
        "-of",
        "json",
        videoPath,
      ],
      undefined,
      { timeoutMs: 18000 }
    );
    const parsed = JSON.parse(stdout || "{}") || {};
    const streams: any[] = Array.isArray(parsed.streams) ? parsed.streams : [];
    const videoStream = streams.find((s) => s?.codec_type === "video");
    const audioCount = streams.filter((s) => s?.codec_type === "audio").length;

    const durCandidates: number[] = [];
    for (const raw of [parsed?.format?.duration, videoStream?.duration, ...streams.map((s) => s?.duration)]) {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) durCandidates.push(n);
    }
    const durasi = durCandidates.length ? durCandidates[0] : null;

    if (!videoStream || Number(videoStream.width) < 16 || Number(videoStream.height) < 16) {
      return { durasi, validStream: false, audioCount, info: null };
    }

    let w = Number(videoStream.width || 1080);
    let h = Number(videoStream.height || 1920);
    const sideList: any[] = Array.isArray(videoStream.side_data_list) ? videoStream.side_data_list : [];
    const sideTypes = sideList.map((sd) => String(sd.side_data_type || "").toLowerCase());
    let rotated90 = false;
    for (const sd of sideList) {
      if (sd.rotation != null) {
        const rot = Number(sd.rotation);
        if (Number.isFinite(rot) && Math.abs(rot) % 180 === 90) rotated90 = true;
      }
    }
    if (!rotated90 && videoStream.tags?.rotate != null) {
      const rot = Number(videoStream.tags.rotate);
      if (Number.isFinite(rot) && Math.abs(rot) % 180 === 90) rotated90 = true;
    }
    if (rotated90) [w, h] = [h, w];

    const trc = String(videoStream.color_transfer || "").trim().toLowerCase();
    const prim = String(videoStream.color_primaries || "").trim().toLowerCase();
    const space = String(videoStream.color_space || "").trim().toLowerCase();
    const crange = String(videoStream.color_range || "").trim().toLowerCase();
    const pixFmt = String(videoStream.pix_fmt || "yuv420p").trim().toLowerCase();
    let bitDepth = 8;
    if (videoStream.bits_per_raw_sample != null) {
      const p = Number(videoStream.bits_per_raw_sample);
      if (Number.isFinite(p) && p > 0) bitDepth = p;
    } else if (/(12le|12be|p012|p12)/.test(pixFmt)) {
      bitDepth = 12;
    } else if (/(10le|10be|p010|p10)/.test(pixFmt)) {
      bitDepth = 10;
    }
    const isHdr =
      ["arib-std-b67", "smpte2084", "smpte428"].includes(trc) ||
      ((prim === "bt2020" || space.includes("2020")) && bitDepth >= 10) ||
      sideTypes.some((s) => s.includes("dolby vision") || s.includes("mastering display"));

    const parseRate = (raw: unknown): number => {
      const str = String(raw || "").trim();
      if (!str || str === "0/0") return 0;
      if (str.includes("/")) {
        const [num, den] = str.split("/").map(Number);
        if (Number.isFinite(num) && Number.isFinite(den) && den > 0) return num / den;
      }
      const n = Number(str);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    const fpsVal = parseRate(videoStream.avg_frame_rate) || parseRate(videoStream.r_frame_rate) || 30;

    return {
      durasi,
      validStream: true,
      audioCount,
      info: {
        // Sama seperti deteksiInfoVideo: codec_name ditempel di luar tipe.
        ...({ codec_name: String(videoStream.codec_name || "").trim().toLowerCase() } as Record<string, string>),
        lebar: w,
        tinggi: h,
        fps: Number(Math.max(1, Math.min(240, fpsVal)).toFixed(2)),
        color_transfer: trc,
        color_primaries: prim,
        color_space: space,
        color_range: crange,
        pix_fmt: pixFmt,
        bit_depth: bitDepth,
        is_hdr: isHdr,
      },
    };
  } catch {
    return { durasi: null, validStream: false, audioCount: 0, info: null };
  }
}

export async function ensureRenderableVideoFile(
  videoPath: string,
  options?: { stripAudio?: boolean; forceNormalize?: boolean; fastUpload?: boolean }
): Promise<{
  finalPath: string;
  normalized: boolean;
  audioStripped?: boolean;
  durasi: number;
  sizeBytes: number;
}> {
  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error("Berkas video tidak ditemukan di disk.");
  }
  const st = fs.statSync(videoPath);
  if (!st.isFile() || st.size < 256) {
    throw new Error(`Berkas '${path.basename(videoPath)}' berukuran terlalu kecil atau kosong.`);
  }

  const extLower = path.extname(videoPath).toLowerCase();
  const fastProbe = await probeVideoFastSummary(videoPath);
  let dur: number | null = fastProbe.durasi;
  let validStream = fastProbe.validStream;
  let info: InfoVideo | null = fastProbe.info;

  if (dur === null || !Number.isFinite(dur) || dur < 0.15) {
    try {
      dur = await durasiFile(videoPath);
    } catch {
      dur = null;
    }
  }
  if (!validStream) {
    validStream = await hasValidVideoStream(videoPath);
    if (validStream && !info) {
      try {
        info = await deteksiInfoVideo(videoPath);
      } catch {
        info = null;
      }
    }
  }

  const needsContainerTranscode = !STANDARD_RENDER_VIDEO_EXT.has(extLower);
  // In fastUpload mode, defer synchronous HDR/10-bit libx264 re-encoding AND full-file -an rewrite
  // so detail & demo uploads finish symmetrically fast. Background warm-up + renderPotongan handle HDR/SDR & -an.
  const needsHdrOrBitTranscode = !options?.fastUpload && Boolean(info && (info.is_hdr || info.bit_depth > 8));
  const needsHeaderOrStreamRepair =
    dur === null ||
    !Number.isFinite(dur) ||
    dur < 0.15 ||
    !validStream ||
    !info ||
    info.lebar < 16 ||
    info.tinggi < 16 ||
    needsHdrOrBitTranscode;

  if (!options?.forceNormalize && !needsContainerTranscode && !needsHeaderOrStreamRepair) {
    let audioStripped = false;
    if (options?.stripAudio && !options?.fastUpload && fastProbe.audioCount > 0) {
      const stStrip = await stripAudioFromVideoLossless(videoPath);
      audioStripped = Boolean(stStrip.stripped);
    }
    const finalSize = fs.statSync(videoPath).size;
    return {
      finalPath: videoPath,
      normalized: false,
      audioStripped,
      durasi: Number(dur!.toFixed(2)),
      sizeBytes: finalSize,
    };
  }

  const dir = path.dirname(videoPath);
  const stem = path.basename(videoPath, path.extname(videoPath));
  const outMp4 =
    extLower === ".mp4"
      ? path.join(dir, `.${stem}_norm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp4`)
      : path.join(dir, `${stem}.mp4`);
  let finalTarget = path.join(dir, `${stem}.mp4`);
  if (extLower !== ".mp4" && fs.existsSync(finalTarget) && path.resolve(finalTarget) !== path.resolve(videoPath)) {
    finalTarget = path.join(dir, `${stem}_${Date.now().toString(36).slice(-4)}.mp4`);
  }
  const tmpTarget =
    path.resolve(outMp4) === path.resolve(finalTarget)
      ? path.join(dir, `.${stem}_norm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp4`)
      : outMp4;

  try {
    const audioCount = options?.stripAudio ? 0 : fastProbe.audioCount || (await cekAudioStreamsVideo(videoPath));
    const ffArgs = [
      "-y",
      "-i",
      videoPath,
      "-map",
      "0:v:0",
      ...(audioCount > 0 ? ["-map", "0:a:0?", "-c:a", "aac", "-b:a", "128k"] : ["-an"]),
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "19",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      tmpTarget,
    ];
    await jalankanPerintah("ffmpeg", ffArgs, undefined, { timeoutMs: 180000 });

    const normDur = await durasiFile(tmpTarget);
    const normValid = await hasValidVideoStream(tmpTarget);
    if (!normValid || !Number.isFinite(normDur) || normDur < 0.15) {
      throw new Error("Hasil normalisasi video tetap tidak valid.");
    }

    if (extLower === ".mp4") {
      fs.renameSync(tmpTarget, videoPath);
      finalTarget = videoPath;
    } else {
      fs.renameSync(tmpTarget, finalTarget);
      if (path.resolve(videoPath) !== path.resolve(finalTarget) && fs.existsSync(videoPath)) {
        try {
          fs.unlinkSync(videoPath);
        } catch {
          // ignore old unnormalized file cleanup error
        }
      }
    }

    return {
      finalPath: finalTarget,
      normalized: true,
      audioStripped: Boolean(options?.stripAudio),
      durasi: Number(normDur.toFixed(2)),
      sizeBytes: fs.statSync(finalTarget).size,
    };
  } catch (err: any) {
    try {
      if (fs.existsSync(tmpTarget)) fs.unlinkSync(tmpTarget);
    } catch {
      // ignore
    }
    if (isFfmpegEnoentError(err)) {
      throw err instanceof FfmpegUnavailableError ? err : new FfmpegUnavailableError("ffmpeg", err);
    }
    const mediaStatus = await getMediaBinariesStatus();
    if (!mediaStatus.supportsClipcut) {
      throw new FfmpegUnavailableError(!mediaStatus.hasFfprobe ? "ffprobe" : "ffmpeg", err);
    }
    throw new Error(
      `Video '${path.basename(videoPath)}' rusak atau tidak memiliki gambar video yang valid (${err?.message || "probe gagal"}).`,
      { cause: err }
    );
  }
}

export function rencanakanKeepSegmentsVo(
  silences: Array<{ start: number; end: number }>,
  durAudio: number,
  options?: {
    dramaticPauseStarts?: number[];
    rmsEnvelope?: Array<{ t: number; rms: number }>;
  }
): {
  keep: Array<[number, number]>;
  totalTrimmed: number;
  trimmedLeading: boolean;
  preservedDramaticPauses: number;
} {
  const keep: Array<[number, number]> = [];
  let cursor = 0;
  let totalTrimmed = 0;
  let trimmedLeading = false;
  let preservedDramaticPauses = 0;

  const dramaticStarts = options?.dramaticPauseStarts || [];
  const rmsEnv = options?.rmsEnvelope || [];
  let medianRms = 0.02;
  if (rmsEnv.length) {
    const sortedRms = rmsEnv.map((x) => x.rms).sort((a, b) => a - b);
    medianRms = Math.max(0.005, sortedRms[Math.floor(sortedRms.length * 0.5)] || 0.02);
  }

  for (const sil of silences) {
    const sStart = Math.max(cursor, sil.start);
    const sEnd = Math.min(durAudio, sil.end);
    const sLen = sEnd - sStart;
    if (sLen <= 0) continue;
    const isLeading = sStart <= 0.05;
    const isTrailing = sEnd >= durAudio - 0.04;

    if (isLeading && sLen > 0.18) {
      const newStart = Math.max(0, sEnd - 0.055);
      if (newStart > cursor + 0.08) {
        totalTrimmed += newStart - cursor;
        cursor = newStart;
        trimmedLeading = true;
      }
    } else if (isTrailing && sLen > 0.42) {
      const segEnd = Math.min(durAudio, sStart + 0.24);
      if (segEnd - cursor > 0.05) keep.push([Number(cursor.toFixed(4)), Number(segEnd.toFixed(4))]);
      totalTrimmed += durAudio - segEnd;
      cursor = durAudio;
    } else if (!isLeading && !isTrailing && sLen > 0.52) {
      // Check if this pause is a dramatic storytelling pause (preceded by vocal stress inflection or explicit cue)
      const explicitDramatic = dramaticStarts.some((d) => Math.abs(d - sStart) <= 0.32);
      const preEnv = rmsEnv.filter((x) => x.t >= sStart - 0.45 && x.t <= sStart);
      const peakBefore = preEnv.length ? Math.max(...preEnv.map((x) => x.rms)) : 0;
      const energyDramatic = rmsEnv.length > 0 && peakBefore >= medianRms * 1.38 && sLen <= 1.25;

      if ((explicitDramatic || energyDramatic) && sLen <= 0.95) {
        // Protect meaningful dramatic pause (<0.95s) intact so emotional tension breathes!
        preservedDramaticPauses++;
        continue;
      }

      // If pause is dramatic but overly long (>0.95s), gently trim only to ~0.68s instead of tight 0.24s
      const targetPause =
        explicitDramatic || energyDramatic
          ? Math.min(0.75, Math.max(0.55, sLen * 0.62))
          : Math.min(0.42, 0.22 + (sLen - 0.52) * 0.14);
      if (explicitDramatic || energyDramatic) preservedDramaticPauses++;

      const halfPad = targetPause * 0.5;
      const keepBefore = Math.min(sEnd, sStart + halfPad);
      if (keepBefore - cursor > 0.05) keep.push([Number(cursor.toFixed(4)), Number(keepBefore.toFixed(4))]);
      const resumeAt = Math.max(keepBefore, sEnd - halfPad);
      totalTrimmed += Math.max(0, resumeAt - keepBefore);
      cursor = resumeAt;
    }
  }

  if (durAudio - cursor > 0.005) {
    keep.push([Number(cursor.toFixed(4)), Number(durAudio.toFixed(4))]);
  }
  return {
    keep,
    totalTrimmed: Number(totalTrimmed.toFixed(4)),
    trimmedLeading,
    preservedDramaticPauses,
  };
}

export async function rapikanAudioVoOtomatis(params: {
  fileAudio: string;
  durAudio: number;
  folderCache: string;
  cfg: KonfigurasiData;
}): Promise<{
  audioEfektif: string;
  durasiEfektif: number;
  diTrim: boolean;
  detikDibuang: number;
  keepSegments: Array<[number, number]>;
}> {
  const { fileAudio, durAudio } = params;
  const fullKeep: Array<[number, number]> = durAudio > 0 ? [[0, Number(durAudio.toFixed(4))]] : [];
  // Kebijakan KataKlip Step 5: jangan memotong hening VO dari Tahap 4 agar narasi & ritme suara tetap utuh.
  return {
    audioEfektif: fileAudio,
    durasiEfektif: durAudio,
    diTrim: false,
    detikDibuang: 0,
    keepSegments: fullKeep,
  };
}

export async function ekstrakRawProsodyEnvelope(
  audioPath: string
): Promise<Array<{ t: number; rms: number; zcr: number }>> {
  try {
    const rate = 4000;
    const pcm = await jalankanPerintahBuffer("ffmpeg", [
      "-v",
      "error",
      "-i",
      audioPath,
      "-ac",
      "1",
      "-ar",
      String(rate),
      "-f",
      "f32le",
      "-",
    ]);
    const totalSamples = Math.floor(pcm.length / 4);
    const winSamples = Math.floor(rate * 0.08); // 80ms windows
    const env: Array<{ t: number; rms: number; zcr: number }> = [];
    for (let i = 0; i + winSamples <= totalSamples; i += winSamples) {
      let sq = 0;
      let crossings = 0;
      let prev = pcm.readFloatLE(i * 4);
      sq += prev * prev;
      for (let j = 1; j < winSamples; j++) {
        const val = pcm.readFloatLE((i + j) * 4);
        sq += val * val;
        if ((prev >= 0 && val < 0) || (prev < 0 && val >= 0)) crossings++;
        prev = val;
      }
      env.push({
        t: Number((i / rate).toFixed(3)),
        rms: Number(Math.sqrt(sq / winSamples).toFixed(5)),
        zcr: Number((crossings / winSamples).toFixed(4)),
      });
    }
    return env;
  } catch {
    return [];
  }
}

export async function ekstrakProfilProsodiVo(
  audioPath: string,
  windows: Array<{ mulai: number; akhir: number; wordCount?: number }>,
  silences: Array<{ start: number; end: number }> = []
): Promise<ProsodySegmentSummary[]> {
  const env = await ekstrakRawProsodyEnvelope(audioPath);
  if (!env.length || !windows.length) {
    return windows.map((w) => ({
      mulai: w.mulai,
      akhir: w.akhir,
      rms_energy: 0.05,
      pitch_brightness: 0.25,
      vocal_stress_time: Number(((w.mulai + w.akhir) * 0.5).toFixed(3)),
      energy_score: 5,
      pace_feel: "normal",
      has_dramatic_pause_after: false,
    }));
  }

  // Aggregate 200ms prosody curve windows for dynamic cognitive pacing & speech energy tracking
  const curve200ms: Array<{ t: number; rms: number; zcr: number }> = [];
  for (let i = 0; i < env.length; i += 2) {
    const a = env[i];
    const b = env[i + 1] || a;
    curve200ms.push({
      t: Number(((a.t + b.t) * 0.5).toFixed(3)),
      rms: (a.rms + b.rms) * 0.5,
      zcr: (a.zcr + b.zcr) * 0.5,
    });
  }

  const activeRms = env.map((e) => e.rms).filter((r) => r > 0.004).sort((a, b) => a - b);
  const medianRms = activeRms.length ? activeRms[Math.floor(activeRms.length * 0.5)] : 0.025;
  const maxRms = activeRms.length ? activeRms[Math.min(activeRms.length - 1, Math.floor(activeRms.length * 0.92))] : 0.1;

  const wpsValues = windows
    .map((w) => {
      const d = Math.max(0.2, w.akhir - w.mulai);
      return w.wordCount && w.wordCount > 0 ? w.wordCount / d : 0;
    })
    .filter((v) => v > 0);
  const avgWps = wpsValues.length ? wpsValues.reduce((s, v) => s + v, 0) / wpsValues.length : 2.6;

  return windows.map((w) => {
    const dur = Math.max(0.15, w.akhir - w.mulai);
    const segFrames = env.filter((e) => e.t >= w.mulai && e.t <= w.akhir);
    const activeSeg = segFrames.filter((e) => e.rms > Math.max(0.003, medianRms * 0.25));
    const pool = activeSeg.length ? activeSeg : segFrames;

    const seg200 = curve200ms.filter((c) => c.t >= w.mulai && c.t <= w.akhir);
    const avgRms = pool.length ? pool.reduce((a, e) => a + e.rms, 0) / pool.length : medianRms;
    const avgZcr = pool.length ? pool.reduce((a, e) => a + e.zcr, 0) / pool.length : 0.2;
    const rmsVariance200 =
      seg200.length >= 2
        ? Math.max(...seg200.map((c) => c.rms)) - Math.min(...seg200.map((c) => c.rms))
        : 0;

    // Stress peak prefers interior points (avoiding edge 60ms clipping)
    const innerPool = pool.filter((e) => e.t >= w.mulai + Math.min(0.12, dur * 0.12) && e.t <= w.akhir - Math.min(0.12, dur * 0.12));
    const peakPool = innerPool.length ? innerPool : pool;
    let stressTime = (w.mulai + w.akhir) * 0.5;
    let bestStressScore = -Infinity;
    for (const e of peakPool) {
      const normRms = maxRms > 0 ? e.rms / maxRms : 0;
      const sc = normRms * 0.72 + Math.min(1, e.zcr * 2.4) * 0.28;
      if (sc > bestStressScore) {
        bestStressScore = sc;
        stressTime = e.t;
      }
    }

    const relEnergy = medianRms > 0 ? avgRms / medianRms : 1;
    const localWps = w.wordCount && w.wordCount > 0 ? w.wordCount / dur : avgWps;
    const wpsDelta = avgWps > 0 ? (localWps - avgWps) / avgWps : 0;
    const dynamicBurst = medianRms > 0 ? Math.min(1.2, (rmsVariance200 / medianRms) * 0.45) : 0;
    const energyScore = Math.max(
      1,
      Math.min(
        10,
        Math.round(5 + (relEnergy - 1) * 4.2 + (avgZcr - 0.18) * 6.5 + wpsDelta * 2.1 + dynamicBurst)
      )
    );
    const speechDensity = segFrames.length ? activeSeg.length / segFrames.length : 0.75;
    let paceFeel: "cepat" | "normal" | "lambat_reflektif" = "normal";
    if ((energyScore >= 7 && speechDensity >= 0.76) || wpsDelta >= 0.22) paceFeel = "cepat";
    else if (energyScore <= 4 || speechDensity <= 0.58 || wpsDelta <= -0.22) paceFeel = "lambat_reflektif";

    const hasDramaticPauseAfter = silences.some(
      (s) => Math.abs(s.start - w.akhir) <= 0.22 && s.end - s.start >= 0.34
    );

    return {
      mulai: w.mulai,
      akhir: w.akhir,
      rms_energy: Number(avgRms.toFixed(4)),
      pitch_brightness: Number(avgZcr.toFixed(4)),
      vocal_stress_time: Number(stressTime.toFixed(3)),
      energy_score: energyScore,
      pace_feel: paceFeel,
      has_dramatic_pause_after: hasDramaticPauseAfter,
    };
  });
}

export async function deteksiPuncakEnergiVo(
  audioPath: string,
  folderCache?: string
): Promise<number[]> {
  const cacheFileVo = pathCacheAnalisisAudioVo(audioPath, "puncak_vo", folderCache);
  const puncakCache = bacaCacheAnalisisAudioVo<number[]>(cacheFileVo);
  if (puncakCache) return puncakCache;
  try {
    const rate = 2000;
    const pcm = await jalankanPerintahBuffer("ffmpeg", [
      "-v",
      "error",
      "-i",
      audioPath,
      "-ac",
      "1",
      "-ar",
      String(rate),
      "-f",
      "f32le",
      "-",
    ]);
    const totalSamples = Math.floor(pcm.length / 4);
    const winSamples = Math.floor(rate * 0.1); // 100ms window
    const energies: number[] = [];
    for (let i = 0; i + winSamples <= totalSamples; i += winSamples) {
      let sq = 0;
      for (let j = 0; j < winSamples; j++) {
        const val = pcm.readFloatLE((i + j) * 4);
        sq += val * val;
      }
      energies.push(Math.sqrt(sq / winSamples));
    }
    if (!energies.length) return [];
    const sorted = [...energies].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length * 0.5)] || 0.01;
    const peaks: number[] = [];
    for (let i = 1; i < energies.length - 1; i++) {
      if (
        energies[i] > median * 1.45 &&
        energies[i] >= energies[i - 1] &&
        energies[i] >= energies[i + 1]
      ) {
        const t = Number((i * 0.1).toFixed(2));
        if (!peaks.length || t - peaks[peaks.length - 1] >= 0.6) {
          peaks.push(t);
        }
      }
    }
    tulisCacheAnalisisAudioVo(cacheFileVo, peaks);
    return peaks;
  } catch {
    return [];
  }
}

export async function analisisStrukturBgm(
  bgmPath: string | null,
  folderCache?: string
): Promise<BgmStructureSummary | null> {
  if (!bgmPath || !fs.existsSync(bgmPath)) return null;
  let cacheFile: string | null = null;
  if (folderCache) {
    try {
      const st = fs.statSync(bgmPath);
      const key = crypto
        .createHash("sha256")
        .update(`${path.resolve(bgmPath)}:${st.size}:${st.mtimeMs}:bgm_struct_v1`)
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `bgm_struct_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (cached && Array.isArray(cached.beats)) return cached;
      }
    } catch {
      cacheFile = null;
    }
  }

  try {
    const rate = 2000;
    const pcm = await jalankanPerintahBuffer("ffmpeg", [
      "-v",
      "error",
      "-t",
      "75",
      "-i",
      bgmPath,
      "-ac",
      "1",
      "-ar",
      String(rate),
      "-f",
      "f32le",
      "-",
    ]);
    const totalSamples = Math.floor(pcm.length / 4);
    const winSamples = Math.floor(rate * 0.05); // 50ms windows
    const env: number[] = [];
    for (let i = 0; i + winSamples <= totalSamples; i += winSamples) {
      let sq = 0;
      for (let j = 0; j < winSamples; j++) {
        const v = pcm.readFloatLE((i + j) * 4);
        sq += v * v;
      }
      env.push(Math.sqrt(sq / winSamples));
    }
    if (env.length < 8) return null;

    const beats: number[] = [];
    const avg = env.reduce((a, b) => a + b, 0) / Math.max(1, env.length);
    for (let i = 2; i < env.length - 2; i++) {
      const flux = env[i] - env[i - 1];
      if (
        flux > avg * 0.24 &&
        env[i] > avg * 1.12 &&
        env[i] >= env[i - 1] &&
        env[i] >= env[i + 1]
      ) {
        const t = Number((i * 0.05).toFixed(2));
        if (!beats.length || t - beats[beats.length - 1] >= 0.34) {
          beats.push(t);
        }
      }
    }

    // Estimate BPM from median inter-beat interval
    const ibis: number[] = [];
    for (let i = 1; i < beats.length; i++) {
      const d = beats[i] - beats[i - 1];
      if (d >= 0.32 && d <= 1.2) ibis.push(d);
    }
    ibis.sort((a, b) => a - b);
    const medianIbi = ibis.length ? ibis[Math.floor(ibis.length / 2)] : 0.55;
    let bpm = Math.round(60 / Math.max(0.32, medianIbi));
    while (bpm < 72) bpm *= 2;
    while (bpm > 168) bpm = Math.round(bpm / 2);

    // Every 4th beat serves as downbeat/phrase anchor
    const downbeats = beats.filter((_, idx) => idx % 4 === 0);

    // Divide into ~4s macro energy curve blocks (intro/build/peak/calm)
    const blockWindows = 80; // 80 * 50ms = 4s
    const sortedEnv = [...env].sort((a, b) => a - b);
    const medEnv = Math.max(0.005, sortedEnv[Math.floor(sortedEnv.length * 0.5)] || avg || 0.01);
    const energyCurve: BgmStructureSummary["energy_curve"] = [];
    for (let s = 0; s < env.length; s += blockWindows) {
      const slice = env.slice(s, Math.min(env.length, s + blockWindows));
      if (!slice.length) break;
      const lvl = slice.reduce((a, b) => a + b, 0) / slice.length;
      const prevLvl = energyCurve.length ? energyCurve[energyCurve.length - 1].level : lvl;
      const norm = Number(Math.max(0.1, Math.min(1.5, lvl / medEnv)).toFixed(3));
      let phase: "intro" | "build" | "peak" | "calm" = "build";
      if (s === 0 && norm < 0.85) phase = "intro";
      else if (norm >= 1.15) phase = "peak";
      else if (norm < 0.78) phase = "calm";
      else if (norm > prevLvl + 0.1) phase = "build";
      energyCurve.push({
        mulai: Number((s * 0.05).toFixed(2)),
        akhir: Number((Math.min(env.length, s + blockWindows) * 0.05).toFixed(2)),
        level: norm,
        phase,
      });
    }

    const result: BgmStructureSummary = { bpm, beats, downbeats, energy_curve: energyCurve };
    if (cacheFile) {
      try { fs.writeFileSync(cacheFile, JSON.stringify(result), "utf8"); } catch {}
    }
    return result;
  } catch {
    return null;
  }
}

export async function deteksiBeatBgm(
  bgmPath: string | null,
  folderCache?: string
): Promise<number[]> {
  if (!bgmPath || !fs.existsSync(bgmPath)) return [];
  let cacheFile: string | null = null;
  if (folderCache) {
    try {
      const st = fs.statSync(bgmPath);
      const key = crypto
        .createHash("sha256")
        .update(`${path.resolve(bgmPath)}:${st.size}:${st.mtimeMs}`)
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `beats_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (Array.isArray(cached)) return cached;
      }
    } catch {
      cacheFile = null;
    }
  }

  try {
    const rate = 2000;
    const pcm = await jalankanPerintahBuffer("ffmpeg", [
      "-v",
      "error",
      "-t",
      "65",
      "-i",
      bgmPath,
      "-ac",
      "1",
      "-ar",
      String(rate),
      "-af",
      "lowpass=f=220",
      "-f",
      "f32le",
      "-",
    ]);
    const totalSamples = Math.floor(pcm.length / 4);
    const winSamples = Math.floor(rate * 0.05); // 50ms windows
    const env: number[] = [];
    for (let i = 0; i + winSamples <= totalSamples; i += winSamples) {
      let sq = 0;
      for (let j = 0; j < winSamples; j++) {
        const v = pcm.readFloatLE((i + j) * 4);
        sq += v * v;
      }
      env.push(Math.sqrt(sq / winSamples));
    }
    const beats: number[] = [];
    const avg = env.reduce((a, b) => a + b, 0) / Math.max(1, env.length);
    for (let i = 2; i < env.length - 2; i++) {
      const flux = env[i] - env[i - 1];
      if (
        flux > avg * 0.25 &&
        env[i] > avg * 1.15 &&
        env[i] >= env[i - 1] &&
        env[i] >= env[i + 1]
      ) {
        const t = Number((i * 0.05).toFixed(2));
        if (!beats.length || t - beats[beats.length - 1] >= 0.35) {
          beats.push(t);
        }
      }
    }
    if (cacheFile) {
      fs.writeFileSync(cacheFile, JSON.stringify(beats), "utf8");
    }
    return beats;
  } catch {
    return [];
  }
}

export async function deteksiAwalEnergiBgm(
  bgmPath: string | null,
  folderCache?: string
): Promise<number> {
  if (!bgmPath || !fs.existsSync(bgmPath)) return 0;
  let cacheFile: string | null = null;
  if (folderCache) {
    try {
      const st = fs.statSync(bgmPath);
      const key = crypto
        .createHash("sha256")
        .update(`${path.resolve(bgmPath)}:${st.size}:${st.mtimeMs}:energy_start`)
        .digest("hex")
        .slice(0, 20);
      fs.mkdirSync(folderCache, { recursive: true });
      cacheFile = path.join(folderCache, `bgm_start_${key}.json`);
      if (fs.existsSync(cacheFile)) {
        const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
        if (typeof cached?.offset === "number" && Number.isFinite(cached.offset)) {
          return cached.offset;
        }
      }
    } catch {
      cacheFile = null;
    }
  }

  let offset = 0;
  try {
    const durBgm = await durasiFile(bgmPath).catch(() => 0);
    if (durBgm > 8) {
      const scanSec = Math.min(28, Math.max(8, durBgm - 5));
      const rate = 2000;
      const pcm = await jalankanPerintahBuffer("ffmpeg", [
        "-v",
        "error",
        "-t",
        scanSec.toFixed(1),
        "-i",
        bgmPath,
        "-ac",
        "1",
        "-ar",
        String(rate),
        "-f",
        "f32le",
        "-",
      ]);
      const totalSamples = Math.floor(pcm.length / 4);
      const winSamples = Math.floor(rate * 0.2); // 200ms RMS windows
      const rms: number[] = [];
      for (let i = 0; i + winSamples <= totalSamples; i += winSamples) {
        let sq = 0;
        for (let j = 0; j < winSamples; j++) {
          const v = pcm.readFloatLE((i + j) * 4);
          sq += v * v;
        }
        rms.push(Math.sqrt(sq / winSamples));
      }
      if (rms.length >= 6) {
        const sorted = [...rms].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length * 0.5)] || 0.01;
        const earlyAvg = rms.slice(0, 4).reduce((a, b) => a + b, 0) / 4;
        // Only skip intro if the first 0.8s is significantly quieter (<70% of median energy)
        if (earlyAvg < median * 0.7) {
          for (let i = 2; i < rms.length - 2; i++) {
            if (rms[i] >= median * 1.05 && rms[i + 1] >= median * 0.9) {
              offset = Number(Math.max(0, i * 0.2 - 0.1).toFixed(2));
              break;
            }
          }
        }
      }
    }
  } catch {
    offset = 0;
  }

  if (cacheFile) {
    try {
      fs.writeFileSync(cacheFile, JSON.stringify({ offset }), "utf8");
    } catch {
      // ignore
    }
  }
  return offset;
}

export async function ukurLoudnessTwoPass(
  argsFilterComplexInput: string[],
  filterAudioPass1: string,
  targetLufs: number,
  cwd?: string
): Promise<{
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  offset: string;
} | null> {
  const release = await ffmpegSemaphore.acquire();
  try {
    const fc = `${filterAudioPass1},loudnorm=I=${targetLufs.toFixed(1)}:TP=-1.5:LRA=11:print_format=json[a_m]`;
    const { stderr } = await execFileAsync(
      resolveMediaBinary("ffmpeg"),
      [...argsFilterComplexInput, "-vn", "-filter_complex", fc, "-map", "[a_m]", "-f", "null", "-"],
      { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 120_000, killSignal: "SIGKILL" }
    );
    const jsonMatches = [...(stderr || "").matchAll(/\{[\s\S]*?"input_i"[\s\S]*?\}/g)];
    if (!jsonMatches.length) return null;
    const raw = JSON.parse(jsonMatches[jsonMatches.length - 1][0]);
    if (
      raw.input_i &&
      raw.input_tp &&
      raw.input_lra &&
      raw.input_thresh &&
      raw.target_offset &&
      raw.input_i !== "-inf"
    ) {
      return {
        input_i: String(raw.input_i),
        input_tp: String(raw.input_tp),
        input_lra: String(raw.input_lra),
        input_thresh: String(raw.input_thresh),
        offset: String(raw.target_offset),
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    release();
  }
}

const activeProxyJobs = new Map<string, Promise<string>>();

/**
 * Gelombang 17: folder cache proxy bersama. Struktur campaign
 * `<campaign>/videos/<video>` memakai `<campaign>/_cache/web_proxies`
 * (pola yang sama dengan normalized_sources), sehingga footage yang
 * sama tidak di-encode proxy ulang untuk tiap folder video dalam batch
 * 20-30. Kunci file tetap hash konten, jadi berbagi folder aman.
 * Proyek tunggal di luar struktur videos tetap memakai _cache lokal.
 */
export function resolveSourceProxyCacheDir(folderProyek: string): string {
  const resolved = path.resolve(folderProyek);
  const parent = path.dirname(resolved);
  const cacheRoot =
    path.basename(parent) === "videos" ? path.dirname(parent) : resolved;
  return path.join(cacheRoot, "_cache", "web_proxies");
}

function computeSourceProxyCachePath(videoPath: string, folderProyek: string): {
  cacheDir: string;
  proxyPath: string;
  key: string;
} | null {
  try {
    if (!videoPath || !folderProyek || !fs.existsSync(videoPath)) return null;
    const st = fs.statSync(videoPath);
    if (!st.isFile() || st.size < 256) return null;
    const cacheDir = resolveSourceProxyCacheDir(folderProyek);
    const contentHash = computeFileContentSha256(videoPath, cacheDir);
    const key = crypto
      .createHash("sha256")
      .update(`${contentHash}:proxy540_v2`)
      .digest("hex")
      .slice(0, 20);
    return {
      cacheDir,
      proxyPath: path.join(cacheDir, `proxy_${key}.mp4`),
      key,
    };
  } catch {
    return null;
  }
}

export function getSourceProxyPathIfReady(
  videoPath: string,
  folderProyek: string
): string | null {
  const info = computeSourceProxyCachePath(videoPath, folderProyek);
  if (!info) return null;
  try {
    if (fs.existsSync(info.proxyPath) && fs.statSync(info.proxyPath).size > 4096) {
      return info.proxyPath;
    }
  } catch {
    return null;
  }
  return null;
}

export async function ensureSourceVideoProxy(
  videoPath: string,
  folderProyek: string
): Promise<string> {
  const info = computeSourceProxyCachePath(videoPath, folderProyek);
  if (!info) return videoPath;
  try {
    if (fs.existsSync(info.proxyPath) && fs.statSync(info.proxyPath).size > 4096) {
      return info.proxyPath;
    }
  } catch {
    // rebuild below
  }

  const inflight = activeProxyJobs.get(info.key);
  if (inflight) return inflight;

  const job = (async () => {
    const tmpPath = path.join(
      info.cacheDir,
      `.tmp_proxy_${info.key}_${Date.now()}.mp4`
    );
    try {
      await fs.promises.mkdir(info.cacheDir, { recursive: true });
      await jalankanPerintah(
        "ffmpeg",
        [
          "-y",
          "-v",
          "error",
          "-i",
          videoPath,
          "-vf",
          "scale='min(540,iw)':-2:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=24,format=yuv420p",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-crf",
          "28",
          "-profile:v",
          "baseline",
          "-level",
          "3.1",
          "-g",
          "24",
          "-an",
          "-movflags",
          "+faststart",
          tmpPath,
        ],
        undefined,
        { timeoutMs: 90000 }
      );
      const st = await fs.promises.stat(tmpPath).catch(() => null);
      if (st && st.isFile() && st.size > 4096) {
        await fs.promises.rename(tmpPath, info.proxyPath);
        pruneCacheDirectoryLru(info.cacheDir, { maxBytes: 768 * 1024 * 1024, extensions: [".mp4"] });
        return info.proxyPath;
      }
    } catch {
      try {
        if (fs.existsSync(tmpPath)) await fs.promises.unlink(tmpPath);
      } catch {
        // ignore
      }
    }
    return videoPath;
  })().finally(() => {
    activeProxyJobs.delete(info.key);
  });

  activeProxyJobs.set(info.key, job);
  return job;
}

export function jadwalkanProxyVideoProyek(
  videoPaths: string[],
  folderProyek: string
): void {
  const unique = [...new Set((videoPaths || []).filter((p) => p && fs.existsSync(p)))].slice(0, 16);
  if (!unique.length || !folderProyek) return;
  setTimeout(() => {
    void (async () => {
      for (const vp of unique) {
        if (getSourceProxyPathIfReady(vp, folderProyek)) continue;
        // Proxy adalah pekerjaan latar: jangan berebut CPU dengan render/upload.
        await waitForBackgroundIdle();
        if (getSourceProxyPathIfReady(vp, folderProyek)) continue;
        await ensureSourceVideoProxy(vp, folderProyek).catch(() => null);
      }
    })();
  }, 150);
}

const activeNormalizedSourceJobs = new Map<
  string,
  Promise<{ path: string; info: InfoVideo; normalized: boolean }>
>();

export interface PemakaianSumberRender {
  jumlahSlot: number;
  totalDurasiSlotDetik: number;
  durasiSumberDetik: number;
}

const CODEC_BERMASALAH_NORMALISASI = new Set([
  "av1", "vp9", "prores", "dnxhd", "mjpeg", "mpeg2video", "vc1", "wmv3",
  "theora", "huffyuv", "ffv1", "rawvideo",
]);

/**
 * Keputusan normalisasi penuh satu sumber sebelum render potongan.
 * Sumber besar/fps tinggi TIDAK lagi dinormalisasi penuh secara default:
 * filter potongan sudah menurunkan fps + skala saat encode potongan.
 * Normalisasi hanya untuk HDR/10-bit, codec/pix_fmt bermasalah, atau bila
 * menguntungkan karena sumber yang sama dipakai banyak slot berulang
 * (total durasi slot jauh melebihi durasi sumber).
 */
export function putuskanNormalisasiSumber(
  infoVideo: InfoVideo,
  cfg: KonfigurasiData,
  pemakaian?: PemakaianSumberRender | null
): {
  normalisasi: boolean;
  alasan: string;
  needsDownscale: boolean;
  needsFpsCap: boolean;
  needsHdrFix: boolean;
  codecBermasalah: boolean;
} {
  const srcFps = Number(infoVideo.fps || 30);
  const targetLong = Math.max(cfg.tinggi || 1280, cfg.lebar || 720);
  const targetShort = Math.min(cfg.tinggi || 1280, cfg.lebar || 720);
  const maxDimTarget = Math.max(720, targetLong);
  const maxShortTarget = Math.max(480, targetShort);
  const longSide = Math.max(infoVideo.lebar || 0, infoVideo.tinggi || 0);
  const shortSide = Math.min(infoVideo.lebar || 0, infoVideo.tinggi || 0);
  const needsDownscale = longSide > maxDimTarget * 1.15 || shortSide > maxShortTarget * 1.15;
  const needsFpsCap = srcFps > Math.max(35, (cfg.fps || 30) + 5);
  const needsHdrFix = Boolean(infoVideo.is_hdr && cfg.hdr_ke_sdr) || (infoVideo.bit_depth || 8) > 8;
  const codec = String(
    (infoVideo as unknown as Record<string, unknown>).codec_name || ""
  ).toLowerCase();
  const pixFmt = String(infoVideo.pix_fmt || "").toLowerCase();
  const pixBermasalah =
    pixFmt !== "" &&
    !/^(yuv420p|yuvj420p|nv12|nv21|yuv420p10le|yuv420p10be|p010le|p010be)$/.test(pixFmt);
  const codecBermasalah = CODEC_BERMASALAH_NORMALISASI.has(codec) || pixBermasalah;

  if (needsHdrFix) {
    return { normalisasi: true, alasan: "hdr_10bit", needsDownscale, needsFpsCap, needsHdrFix, codecBermasalah };
  }
  if (codecBermasalah) {
    return { normalisasi: true, alasan: `codec_bermasalah:${codec || pixFmt}`, needsDownscale, needsFpsCap, needsHdrFix, codecBermasalah };
  }
  const jumlahSlot = Number(pemakaian?.jumlahSlot || 0);
  const totalSlot = Number(pemakaian?.totalDurasiSlotDetik || 0);
  const durSumber = Number(pemakaian?.durasiSumberDetik || 0);
  const rasioPakaiUlang = durSumber > 0 ? totalSlot / durSumber : 0;
  if ((needsDownscale || needsFpsCap) && jumlahSlot >= 4 && rasioPakaiUlang >= 1.25) {
    return { normalisasi: true, alasan: "menguntungkan_banyak_slot", needsDownscale, needsFpsCap, needsHdrFix, codecBermasalah };
  }
  return {
    normalisasi: false,
    alasan: needsDownscale || needsFpsCap ? "besar_fps_ditangani_filter_potongan" : "sudah_sesuai",
    needsDownscale,
    needsFpsCap,
    needsHdrFix,
    codecBermasalah,
  };
}

export async function ensureNormalizedSourceForRender(
  videoPath: string,
  infoVideo: InfoVideo,
  folderProyek: string,
  cfg: KonfigurasiData,
  pemakaian?: PemakaianSumberRender | null,
  onProgress?: (fraction: number) => void
): Promise<{ path: string; info: InfoVideo; normalized: boolean }> {
  const absV = path.resolve(videoPath);
  const targetLong = Math.max(cfg.tinggi || 1280, cfg.lebar || 720);
  const targetShort = Math.min(cfg.tinggi || 1280, cfg.lebar || 720);
  const maxDimTarget = Math.max(720, targetLong);
  const maxShortTarget = Math.max(480, targetShort);
  const keputusan = putuskanNormalisasiSumber(infoVideo, cfg, pemakaian);
  const { needsDownscale, needsFpsCap, needsHdrFix } = keputusan;
  const forceDenseKeyframe = false;

  let st: fs.Stats;
  try {
    st = fs.statSync(absV);
  } catch {
    return { path: absV, info: infoVideo, normalized: false };
  }

  const targetFps = Math.min(30, Math.max(24, Math.round(cfg.fps || 30)));
  const resolvedProj = path.resolve(folderProyek);
  const isVideoSubdir = path.basename(path.dirname(resolvedProj)) === "videos";
  const cacheRoot = isVideoSubdir ? path.dirname(path.dirname(resolvedProj)) : resolvedProj;
  const cacheDir = path.join(cacheRoot, "_cache", "normalized_sources");
  const key = crypto
    .createHash("sha256")
    .update(
      `${absV}:${st.size}:${st.mtimeMs}:${maxShortTarget}x${maxDimTarget}:fps${targetFps}:hdr${needsHdrFix ? 1 : 0}:norm_render_v3`
    )
    .digest("hex")
    .slice(0, 20);
  const outMp4 = path.join(cacheDir, `norm_${key}.mp4`);
  const metaJson = path.join(cacheDir, `norm_${key}.meta.json`);

  if (fs.existsSync(outMp4) && fs.statSync(outMp4).size > 4096) {
    try {
      if (fs.existsSync(metaJson)) {
        const cachedMeta = JSON.parse(fs.readFileSync(metaJson, "utf8")) as InfoVideo;
        if (
          cachedMeta &&
          Number(cachedMeta.lebar) > 0 &&
          Number(cachedMeta.tinggi) > 0 &&
          typeof cachedMeta.pix_fmt === "string"
        ) {
          return { path: outMp4, info: cachedMeta, normalized: true };
        }
      }
      const normInfo = await deteksiInfoVideo(outMp4);
      try {
        fs.writeFileSync(metaJson, JSON.stringify(normInfo), "utf8");
      } catch {
        // ignore sidecar write error
      }
      return { path: outMp4, info: normInfo, normalized: true };
    } catch {
      // rebuild below
    }
  }

  // Cache normalisasi yang sudah ada tetap dipakai (sudah terlanjur dibayar);
  // yang dihindari adalah membuat normalisasi penuh baru yang tak perlu.
  if (!keputusan.normalisasi) {
    return { path: absV, info: infoVideo, normalized: false };
  }

  const inflight = activeNormalizedSourceJobs.get(key);
  if (inflight) return inflight;

  const job = (async () => {
    const tmpOut = path.join(cacheDir, `.tmp_norm_${key}_${Date.now()}.mp4`);
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      const caps = await deteksiKapabilitasFfmpeg();
      const hdrPrefix =
        infoVideo.is_hdr && cfg.hdr_ke_sdr
          ? caps.hasZscale && caps.hasTonemap
            ? "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,"
            : caps.hasColorspace
              ? "colorspace=all=bt709:iall=bt2020:fast=1,format=yuv420p,"
              : ""
          : "";
      const isPortraitSrc = (infoVideo.tinggi || 0) >= (infoVideo.lebar || 0);
      const scaleExpr = needsDownscale
        ? isPortraitSrc
          ? `scale='min(${maxShortTarget},iw)':-2:force_original_aspect_ratio=decrease`
          : `scale=-2:'min(${maxShortTarget},ih)':force_original_aspect_ratio=decrease`
        : "";
      const vfParts = [
        hdrPrefix ? hdrPrefix.replace(/,$/, "") : "",
        needsFpsCap || forceDenseKeyframe ? `fps=${targetFps}` : "",
        scaleExpr,
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "format=yuv420p",
      ].filter(Boolean);
      const threadsArg = resolveFfmpegThreadsArg(cfg, Number(cfg.jumlah_worker_render || 2));

      await jalankanPerintahDenganProgress(
        "ffmpeg",
        [
          "-y",
          "-v",
          "error",
          "-i",
          absV,
          "-an",
          "-vf",
          vfParts.join(","),
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-crf",
          "18",
          "-g",
          "15",
          "-keyint_min",
          "15",
          "-sc_threshold",
          "0",
          "-threads",
          threadsArg,
          "-pix_fmt",
          "yuv420p",
          "-movflags",
          "+faststart",
          tmpOut,
        ],
        {
          expectedDurationSec: Number(pemakaian?.durasiSumberDetik || 0) || undefined,
          stallTimeoutMs: 90_000,
          timeoutMs: 240_000,
          onProgress: onProgress
            ? (frac) => {
                onProgress(frac);
              }
            : undefined,
        }
      );

      if (fs.existsSync(tmpOut) && fs.statSync(tmpOut).size > 4096) {
        fs.renameSync(tmpOut, outMp4);
        const normInfo = await deteksiInfoVideo(outMp4);
        try {
          fs.writeFileSync(metaJson, JSON.stringify(normInfo), "utf8");
        } catch {
          // ignore sidecar write error
        }
        return { path: outMp4, info: normInfo, normalized: true };
      }
    } catch {
      try {
        if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
      } catch {
        // ignore
      }
    }
    return { path: absV, info: infoVideo, normalized: false };
  })().finally(() => {
    activeNormalizedSourceJobs.delete(key);
  });

  activeNormalizedSourceJobs.set(key, job);
  return job;
}

export function jadwalkanNormalisasiSumberProyek(
  videoPaths: string[],
  folderProyek: string,
  cfg: KonfigurasiData
): void {
  const unique = [...new Set((videoPaths || []).filter((p) => p && fs.existsSync(p)))].slice(0, 24);
  if (!unique.length || !folderProyek) return;
  setTimeout(() => {
    void (async () => {
      await waitForBackgroundIdle();
      for (const vp of unique) {
        await waitForBackgroundIdle();
        try {
          const info = await deteksiInfoVideo(vp);
          await ensureNormalizedSourceForRender(vp, info, folderProyek, cfg);
        } catch {
          // ignore background warm-up failure
        }
      }
    })();
  }, 1400);
}

