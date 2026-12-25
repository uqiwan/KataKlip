import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buatKonfigurasiDefault,
  resolusiOutputDefault,
  resolusiWorkspaceDefault,
  terapkanPresetKualitas,
} from "./config.ts";
import { eksporFinal } from "./edl.ts";
import {
  applyAdaptiveFfmpegSemaphoreLimit,
  computeBoundedFfmpegThreads,
  memoriTersediaGb,
} from "./ffmpeg.ts";
import { jalankanPipeline } from "./pipeline.ts";
import { tandaVariasiDariSlotRencana } from "../../shared/clipcutPerencanaBaru.ts";
import { keputusanRenderOnly, muatRencana } from "./project.ts";
import {
  ensureInitialVersionArchived,
  getStudioSettings,
  listCampaignVideos,
  loadCampaignConfig,
  loadLedger,
  markProyekKeyConsumed,
  parseProyekKey,
  pulihkanMediaFolderVideo,
  registerVideoOutputVersion,
  resolveProyekFolder,
  resolveVideoOutputPath,
} from "./studio_manager.ts";
import { withProjectLock } from "./app_state.ts";
import { atomicWriteJsonSync } from "./utils/fs_safe.ts";
import type { QueueJob, QueueMode, QueueState, RenderQualityPreset } from "./types.ts";

type QueueListener = (state: QueueState) => void;

let wsRootGlobal = path.resolve(resolusiWorkspaceDefault());
let outDirGlobal = path.resolve(resolusiOutputDefault());
let stateCache: QueueState | null = null;
let workerActive = false;
// Gelombang 17: worker antrean dapat bertambah saat batch baru masuk
// ketika antrean sudah berjalan (lihat sesuaikanJumlahWorkerAntrean).
let queueWorkersAktif = 0;
let queueActiveJobIds: Set<string> | null = null;
let queueWorkerBudget = 1;
let caffeinateProc: ChildProcess | null = null;
const listeners = new Set<QueueListener>();
let lastDiskFlushMs = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const DISK_FLUSH_INTERVAL_MS = 1500;
const campaignBatchReservations = new Map<string, Map<string, Array<Record<string, any>>>>();

function extractSlotSignatures(rencana: any): Array<Record<string, any>> {
  if (!Array.isArray(rencana?.slot) || rencana.slot.length === 0) return [];
  const sigs: Array<Record<string, any>> = [];
  rencana.slot.forEach((sl: any, idx: number) => {
    const tanda = tandaVariasiDariSlotRencana(sl);
    if (!tanda.videoFile && !tanda.footageId) return;
    sigs.push({
      slot_idx: idx,
      video_id: Number(sl.video_id),
      sumber_mulai: Number(sl.sumber_mulai || 0),
      peran: tanda.peran,
      mulai_timeline: tanda.mulaiTimeline,
      adegan_id: null,
      footage_id: tanda.footageId,
      video_file: tanda.videoFile,
      jendela_mulai: tanda.jendelaMulai,
      jendela_selesai: tanda.jendelaSelesai,
    });
  });
  return sigs;
}

function recordBatchReservation(campaignId: string, dirName: string, rencana: any): void {
  const sigs = extractSlotSignatures(rencana);
  if (sigs.length === 0) return;
  let campMap = campaignBatchReservations.get(campaignId);
  if (!campMap) {
    campMap = new Map();
    campaignBatchReservations.set(campaignId, campMap);
  }
  campMap.set(dirName, sigs);
}

function queueFilePath(): string {
  return path.join(wsRootGlobal, "_queue.json");
}

function nowIso(): string {
  return new Date().toISOString();
}

function writeQueueFileNow(): void {
  if (!stateCache) return;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  fs.mkdirSync(wsRootGlobal, { recursive: true });
  atomicWriteJsonSync(queueFilePath(), stateCache);
  lastDiskFlushMs = Date.now();
}

function notifyListeners(): void {
  if (!stateCache) return;
  for (const fn of listeners) {
    try {
      fn(stateCache);
    } catch {
      // ignore listener error
    }
  }
}

function persistQueueState(immediate = true): void {
  if (!stateCache) return;
  stateCache.updated_at = nowIso();
  const elapsed = Date.now() - lastDiskFlushMs;
  if (immediate || elapsed >= DISK_FLUSH_INTERVAL_MS) {
    writeQueueFileNow();
  } else if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      writeQueueFileNow();
    }, Math.max(200, DISK_FLUSH_INTERVAL_MS - elapsed));
  }
  notifyListeners();
}

function startAntiSleepIfNeeded(): void {
  if (process.platform !== "darwin") return;
  if (!stateCache?.anti_sleep || stateCache.status !== "running") return;
  if (caffeinateProc && !caffeinateProc.killed) return;
  try {
    caffeinateProc = spawn("caffeinate", ["-i", "-w", String(process.pid)], {
      stdio: "ignore",
      detached: false,
    });
    caffeinateProc.on("error", () => {
      caffeinateProc = null;
    });
    caffeinateProc.on("exit", () => {
      caffeinateProc = null;
    });
  } catch {
    caffeinateProc = null;
  }
}

function stopAntiSleep(): void {
  if (caffeinateProc && !caffeinateProc.killed) {
    try {
      caffeinateProc.kill();
    } catch {
      // ignore
    }
  }
  caffeinateProc = null;
}

export function setQueueOutputDir(outputDir?: string | null): string {
  outDirGlobal = path.resolve(outputDir || resolusiOutputDefault());
  return outDirGlobal;
}

export function resolveSafeQueueMaxWorkers(
  requestedWorkers = 2,
  cpuCount = Math.max(1, os.cpus()?.length || 2),
  // Memori tersedia sebenarnya (vm_stat di darwin), bukan freemem mentah
  // yang di macOS hampir selalu terlihat < 2.2 GiB.
  freeMemGb = memoriTersediaGb()
): number {
  const req = Math.max(1, Math.min(3, Math.round(Number(requestedWorkers) || 1)));
  if (freeMemGb < 2.2 || cpuCount <= 2) return 1;
  if (freeMemGb < 4.5 || cpuCount <= 4) return Math.min(2, req);
  return req;
}

export function initQueueWorker(
  wsRoot?: string | null,
  outputDir?: string | null,
  options?: { autoResume?: boolean }
): QueueState {
  if (wsRoot) wsRootGlobal = path.resolve(wsRoot);
  if (outputDir !== undefined && outputDir !== null) outDirGlobal = path.resolve(outputDir);

  const fp = queueFilePath();
  if (fs.existsSync(fp)) {
    try {
      const raw = JSON.parse(fs.readFileSync(fp, "utf8")) as QueueState;
      const jobs: QueueJob[] = Array.isArray(raw.jobs) ? raw.jobs : [];
      const wasRunning = raw.status === "running";
      let hadInterrupted = false;
      for (const j of jobs) {
        if (j.status === "running") {
          j.status = "queued";
          j.step = "Siap dilanjutkan setelah restart";
          j.progress_pct = 0;
          hadInterrupted = true;
        }
      }
      const hasQueued = jobs.some((j) => j.status === "queued");
      const shouldAutoResume = Boolean(
        options?.autoResume && hasQueued && (hadInterrupted || wasRunning)
      );
      stateCache = {
        status: shouldAutoResume ? "running" : hadInterrupted || hasQueued ? "paused" : "idle",
        pause_after_current: false,
        anti_sleep: raw.anti_sleep !== false,
        active_job_id: null,
        jobs,
        updated_at: nowIso(),
      };
      persistQueueState();
      if (shouldAutoResume) {
        startAntiSleepIfNeeded();
        setImmediate(() => {
          void runQueueLoop();
        });
      }
      return stateCache;
    } catch {
      // recreate clean queue below
    }
  }

  stateCache = {
    status: "idle",
    pause_after_current: false,
    anti_sleep: true,
    active_job_id: null,
    jobs: [],
    updated_at: nowIso(),
  };
  persistQueueState();
  return stateCache;
}

export function getQueueState(): QueueState {
  if (!stateCache) return initQueueWorker();
  return stateCache;
}

export function subscribeQueue(listener: QueueListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function enqueueQueueJobs(
  items: Array<{
    proyek_key: string;
    campaign_id?: string;
    campaign_title?: string;
    video_id?: string;
    video_title?: string;
    mode?: QueueMode;
    quality_override?: RenderQualityPreset | null;
    mesin_perencana?: "lama" | "baru" | null;
  }>,
  autoStart = true,
  prioritize = false
): { added: QueueJob[]; skipped_duplicates: string[]; state: QueueState } {
  const st = getQueueState();
  const added: QueueJob[] = [];
  const skippedDuplicates: string[] = [];
  let maxOrder = st.jobs.reduce((m, j) => Math.max(m, j.order || 0), 0);
  let minQueuedOrder = st.jobs
    .filter((j) => j.status === "queued")
    .reduce((m, j) => Math.min(m, j.order || 0), 0);

  for (const item of items) {
    const key = String(item.proyek_key || "").trim();
    if (!key) continue;
    const alreadyActive = st.jobs.find(
      (j) => j.proyek_key === key && (j.status === "queued" || j.status === "running")
    );
    if (alreadyActive) {
      if (prioritize && alreadyActive.status === "queued") {
        minQueuedOrder -= 1;
        alreadyActive.order = minQueuedOrder;
      }
      if (item.quality_override && alreadyActive.status === "queued") {
        alreadyActive.quality_override = item.quality_override;
      }
      if (alreadyActive.status === "queued") {
        alreadyActive.mesin_perencana = "baru";
      }
      skippedDuplicates.push(key);
      continue;
    }

    const parsed = parseProyekKey(key);
    const campId = item.campaign_id || (parsed.isCampaign ? parsed.campaignId : "__legacy__");
    let campTitle = item.campaign_title || campId;
    const vidId = item.video_id || (parsed.isCampaign ? parsed.videoId : parsed.legacyName);
    const vidTitle = item.video_title || vidId;

    let campProjectMeta: {
      project_id?: string;
      project_name?: string;
      product_id?: string;
      product_name?: string;
      wave_id?: string;
      wave_number?: number;
      wave_code?: string;
    } = {};
    if (parsed.isCampaign) {
      try {
        const loadedCfg = loadCampaignConfig(parsed.campaignId, wsRootGlobal);
        if (!item.campaign_title) campTitle = loadedCfg.title;
        campProjectMeta = {
          ...(loadedCfg.project_id ? { project_id: loadedCfg.project_id } : {}),
          ...(loadedCfg.project_name ? { project_name: loadedCfg.project_name } : {}),
          ...(loadedCfg.product_id ? { product_id: loadedCfg.product_id } : {}),
          ...(loadedCfg.nama_produk ? { product_name: loadedCfg.nama_produk } : {}),
          ...(loadedCfg.wave_id ? { wave_id: loadedCfg.wave_id } : {}),
          ...(loadedCfg.wave_number ? { wave_number: loadedCfg.wave_number } : {}),
          ...(loadedCfg.wave_code ? { wave_code: loadedCfg.wave_code } : {}),
        };
      } catch {
        // fallback
      }
    }

    const scriptCodeMatch = String(vidTitle || "").match(/^(S\d{2,3}(?:-[A-Z0-9]+)?)\b/i);
    const assignedOrder = prioritize ? --minQueuedOrder : ++maxOrder;
    const job: QueueJob = {
      id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      campaign_id: campId,
      campaign_title: campTitle,
      video_id: vidId,
      video_title: vidTitle,
      proyek_key: key,
      mode: item.mode || "full_auto",
      status: "queued",
      step: prioritize ? "Prioritas render" : "Menunggu giliran",
      progress_pct: 0,
      order: assignedOrder,
      output_file: null,
      error: null,
      created_at: nowIso(),
      started_at: null,
      finished_at: null,
      duration_sec: null,
      ...(item.quality_override ? { quality_override: item.quality_override } : {}),
      mesin_perencana: "baru",
      ...campProjectMeta,
      ...(scriptCodeMatch?.[1] ? { script_code: scriptCodeMatch[1].toUpperCase() } : {}),
    };
    st.jobs.push(job);
    added.push(job);
  }

  if (prioritize) {
    st.jobs.sort((a, b) => {
      const rank = (s: string) => (s === "running" ? 0 : s === "queued" ? 1 : 2);
      const rDiff = rank(a.status) - rank(b.status);
      return rDiff !== 0 ? rDiff : a.order - b.order;
    });
  }

  persistQueueState();
  if (autoStart && st.jobs.some((j) => j.status === "queued")) {
    startOrResumeQueue();
  }
  return { added, skipped_duplicates: skippedDuplicates, state: st };
}

export function enqueueCampaignVideos(
  campaignId: string,
  mode: QueueMode = "full_auto",
  videoIds?: string[] | null,
  autoStart = true,
  prioritize = false,
  qualityOverride?: RenderQualityPreset | null,
  allowPreflightOverride = false,
  mesinPerencana?: "lama" | "baru" | null
): { added: QueueJob[]; skipped_duplicates: string[]; state: QueueState } {
  const campCfg = loadCampaignConfig(campaignId, wsRootGlobal);
  const allVideos = listCampaignVideos(campaignId, wsRootGlobal, outDirGlobal);

  const candidateVideos = videoIds && videoIds.length
    ? allVideos.filter((v) => videoIds.includes(v.id))
    : allVideos.filter((v) => {
        if (v.status === "menunggu_bahan") return false;
        if (mode === "auto_draft") return v.status === "siap_proses";
        if (mode === "reroll_auto") return true;
        if (mode === "render_only") {
          return (
            v.status === "draft_timeline" ||
            v.status === "siap_ekspor" ||
            v.status === "perlu_ekspor_ulang" ||
            v.status === "perlu_perhatian"
          );
        }
        return v.status !== "selesai";
      });

  const selected = candidateVideos.filter((v) => v.status !== "menunggu_bahan");
  if (videoIds && videoIds.length > 0 && candidateVideos.length > 0 && selected.length === 0) {
    throw new Error(
      "Video belum memiliki klip footage yang dipasangkan. Unggah dan pasangkan klip Demo/Detail di Langkah 1 terlebih dahulu."
    );
  }

  if (mode !== "auto_draft" && !allowPreflightOverride) {
    const blockedVid = selected.find((v) => {
      const vMode = v.footage_mode || campCfg.footage_mode || "multi_demo_detail";
      return (
        vMode === "multi_demo_detail" &&
        v.umum_files.length === 0 &&
        (v.demo_files.length === 0 || v.detail_files.length === 0)
      );
    });
    if (blockedVid) {
      const missingCat = blockedVid.demo_files.length === 0 ? "Demo" : "Detail";
      throw new Error(
        `Pre-Flight Gate: "${blockedVid.title}" menggunakan mode Demo + Detail tetapi belum memiliki klip ${missingCat}. Tambahkan klip ${missingCat} atau ubah ke Mode 1 Klip / Video.`
      );
    }

    const isStrictUnique =
      campCfg.pairing_policy === "strict_unique" ||
      (campCfg.pairing_policy === undefined && campCfg.larang_pakai_ulang_ketat === true);
    if (isStrictUnique && selected.length > 0) {
      const ledger = loadLedger(campaignId, wsRootGlobal);
      const unrenderedNonVariant = allVideos.filter((v) => !v.is_variant && !v.has_output);
      const availVoCount = ledger.entries.filter(
        (e) => e.bucket === "vo" && e.status === "available"
      ).length;
      const pendingScripts = unrenderedNonVariant.length + availVoCount;
      const isRenderingUnrendered = selected.some((v) => !v.has_output);

      const hasOwnFootageAttached = (v: (typeof allVideos)[number]) => {
        const vMode = v.footage_mode || campCfg.footage_mode || "multi_demo_detail";
        if (vMode === "single_per_video") {
          return v.umum_files.length + v.demo_files.length + v.detail_files.length > 0;
        }
        return v.umum_files.length > 0 || (v.demo_files.length > 0 && v.detail_files.length > 0);
      };
      const isReRenderOrAllSelectedReady =
        mode === "reroll_auto" ||
        mode === "render_only" ||
        Boolean(videoIds && videoIds.length > 0 && selected.every((v) => v.has_output || hasOwnFootageAttached(v)));

      if (isRenderingUnrendered && pendingScripts >= 1 && !isReRenderOrAllSelectedReady) {
        const unrenderedIds = new Set(unrenderedNonVariant.map((v) => v.id));
        const seenSha = new Set<string>();
        const activeFootage = ledger.entries.filter((e) => {
          if (e.bucket === "vo" || e.bucket === "bgm") return false;
          const isAvail =
            e.status === "available" ||
            (e.status === "reserved" &&
              (!e.assigned_video_id || unrenderedIds.has(e.assigned_video_id)));
          if (!isAvail) return false;
          const sha = String(e.sha256 || "").trim();
          if (sha) {
            if (seenSha.has(sha)) return false;
            seenSha.add(sha);
          }
          return true;
        });

        if (activeFootage.length > 0 || unrenderedNonVariant.some((v) => v.status === "menunggu_bahan")) {
          const demoStock = activeFootage.filter((e) => e.bucket === "demo").length;
          const detailStock = activeFootage.filter((e) => e.bucket === "detail").length;
          const umumStock = activeFootage.filter((e) => e.bucket === "umum").length;
          const totalStock = demoStock + detailStock + umumStock;
          const campMode = campCfg.footage_mode || "multi_demo_detail";

          if (campMode === "single_per_video" && totalStock < pendingScripts) {
            throw new Error(
              `Syarat minimal footage belum terpenuhi: Ada ${pendingScripts} skrip aktif, tetapi baru tersedia ${totalStock} footage (mode 1 Klip/Video wajib minimal ${pendingScripts} footage).`
            );
          }
          if (
            campMode === "multi_demo_detail" &&
            umumStock === 0 &&
            (demoStock < pendingScripts || detailStock < pendingScripts)
          ) {
            throw new Error(
              `Syarat minimal footage belum terpenuhi: Untuk ${pendingScripts} skrip pada mode Demo + Detail, wajib minimal ${pendingScripts} Klip Demo (tersedia ${demoStock}) dan ${pendingScripts} Klip Detail (tersedia ${detailStock}).`
            );
          }
        }
      }
    }
  }

  return enqueueQueueJobs(
    selected.map((v) => ({
      proyek_key: v.proyek_key,
      campaign_id: campaignId,
      campaign_title: campCfg.title,
      video_id: v.id,
      video_title: v.title,
      mode,
      quality_override: qualityOverride ?? null,
      mesin_perencana: "baru",
    })),
    autoStart,
    prioritize
  );
}

export function startOrResumeQueue(): QueueState {
  const st = getQueueState();
  st.pause_after_current = false;
  if (st.jobs.some((j) => j.status === "queued")) {
    st.status = "running";
    persistQueueState();
    startAntiSleepIfNeeded();
    // Bila antrean sudah berjalan, runQueueLoop menambah worker sampai
    // batas aman alih-alih membiarkan batch baru menunggu satu worker.
    void runQueueLoop();
  } else {
    st.status = "idle";
    persistQueueState();
  }
  return st;
}

export function pauseQueueAfterCurrent(): QueueState {
  const st = getQueueState();
  if (st.status === "running") {
    st.pause_after_current = true;
    if (!st.active_job_id) {
      st.status = "paused";
      st.pause_after_current = false;
      stopAntiSleep();
    }
    persistQueueState();
  }
  return st;
}

export function removeOrSkipQueueJob(jobId: string): QueueState {
  const st = getQueueState();
  const idx = st.jobs.findIndex((j) => j.id === jobId);
  if (idx === -1) throw new Error("Tugas antrean tidak ditemukan.");
  const job = st.jobs[idx];
  if (job.status === "running") {
    throw new Error("Tugas sedang berjalan dan tidak dapat dihapus saat ini.");
  }
  st.jobs.splice(idx, 1);
  if (!st.jobs.some((j) => j.status === "queued") && !st.active_job_id) {
    st.status = "idle";
  }
  persistQueueState();
  return st;
}

export function moveQueueJob(jobId: string, dir: "up" | "down" | "top"): QueueState {
  const st = getQueueState();
  const queued = st.jobs.filter((j) => j.status === "queued").sort((a, b) => a.order - b.order);
  const idx = queued.findIndex((j) => j.id === jobId);
  if (idx === -1) return st;

  if (dir === "up" && idx > 0) {
    const tmp = queued[idx - 1].order;
    queued[idx - 1].order = queued[idx].order;
    queued[idx].order = tmp;
  } else if (dir === "down" && idx < queued.length - 1) {
    const tmp = queued[idx + 1].order;
    queued[idx + 1].order = queued[idx].order;
    queued[idx].order = tmp;
  } else if (dir === "top" && idx > 0) {
    const minOrd = queued[0].order;
    queued[idx].order = minOrd - 1;
  }
  st.jobs.sort((a, b) => {
    const rank = (s: string) => (s === "running" ? 0 : s === "queued" ? 1 : 2);
    const rDiff = rank(a.status) - rank(b.status);
    return rDiff !== 0 ? rDiff : a.order - b.order;
  });
  persistQueueState();
  return st;
}

export function retryFailedJobs(autoStart = true): QueueState {
  const st = getQueueState();
  let count = 0;
  for (const j of st.jobs) {
    if (j.status === "failed" || j.status === "skipped") {
      j.status = "queued";
      j.step = "Menunggu ulang";
      j.progress_pct = 0;
      j.error = null;
      j.finished_at = null;
      count++;
    }
  }
  persistQueueState();
  if (autoStart && count > 0) {
    return startOrResumeQueue();
  }
  return st;
}

export function retryQueueJob(jobId: string, autoStart = true): QueueState {
  const st = getQueueState();
  const job = st.jobs.find((j) => j.id === jobId);
  if (!job) throw new Error("Tugas antrean tidak ditemukan.");
  if (job.status === "running") {
    throw new Error("Tugas sedang berjalan.");
  }
  job.status = "queued";
  job.step = "Menunggu ulang";
  job.progress_pct = 0;
  job.error = null;
  job.started_at = null;
  job.finished_at = null;
  job.duration_sec = null;
  persistQueueState();
  if (autoStart) {
    return startOrResumeQueue();
  }
  return st;
}

export function clearFinishedJobs(): QueueState {
  const st = getQueueState();
  st.jobs = st.jobs.filter((j) => j.status === "queued" || j.status === "running");
  if (!st.jobs.length) st.status = "idle";
  persistQueueState();
  return st;
}

export function removeQueueJobsByCampaign(campaignId: string): QueueState {
  const st = getQueueState();
  const target = String(campaignId || "").trim();
  if (!target) return st;
  const before = st.jobs.length;
  st.jobs = st.jobs.filter((j) => !(j.campaign_id === target && j.status !== "running"));
  if (st.jobs.length !== before) {
    if (!st.jobs.some((j) => j.status === "queued") && !st.active_job_id) {
      st.status = "idle";
    }
    persistQueueState();
  }
  return st;
}

export function removeQueueJobsByVideo(campaignId: string, videoId: string): QueueState {
  const st = getQueueState();
  const cid = String(campaignId || "").trim();
  const vid = String(videoId || "").trim();
  if (!cid || !vid) return st;
  const before = st.jobs.length;
  st.jobs = st.jobs.filter(
    (j) => !(j.campaign_id === cid && j.video_id === vid && j.status !== "running")
  );
  if (st.jobs.length !== before) {
    if (!st.jobs.some((j) => j.status === "queued") && !st.active_job_id) {
      st.status = "idle";
    }
    persistQueueState();
  }
  return st;
}

export function getRunningCampaignIds(): Set<string> {
  const st = getQueueState();
  const running = new Set<string>();
  for (const job of st.jobs) {
    if (job.status === "running" || (st.active_job_id && job.id === st.active_job_id)) {
      const cid = String(job.campaign_id || "").trim();
      if (cid) running.add(cid);
    }
  }
  return running;
}

export function resetQueueState(): {
  ok: boolean;
  blocked_running: boolean;
  state: QueueState;
} {
  const st = getQueueState();
  const hasRunning =
    st.jobs.some((j) => j.status === "running") || Boolean(st.active_job_id);
  if (hasRunning) {
    return {
      ok: false,
      blocked_running: true,
      state: st,
    };
  }
  st.jobs = [];
  st.status = "idle";
  st.active_job_id = null;
  st.pause_after_current = false;
  stopAntiSleep();
  persistQueueState();
  return {
    ok: true,
    blocked_running: false,
    state: st,
  };
}

export function setAntiSleepEnabled(enabled: boolean): QueueState {
  const st = getQueueState();
  st.anti_sleep = Boolean(enabled);
  if (!st.anti_sleep) stopAntiSleep();
  else startAntiSleepIfNeeded();
  persistQueueState();
  return st;
}

async function processQueueJob(
  nextJob: QueueJob,
  isMultiBatch: boolean,
  activeJobIds: Set<string>,
  workerCountBudget: number
): Promise<void> {
  const st = getQueueState();
  const tStart = Date.now();
  try {
    const info = resolveProyekFolder(nextJob.proyek_key, wsRootGlobal);
    const studioCfg = getStudioSettings(wsRootGlobal);
    const effectiveQuality: RenderQualityPreset =
      nextJob.quality_override || studioCfg.render_quality_preset;
    const isExplicitHdOverride =
      nextJob.quality_override === "standar_1080p" ||
      nextJob.quality_override === "tinggi_1080p";
    const isFastPreset = effectiveQuality === "cepat_720p";
    const skipAudioHeavyPass = !isExplicitHdOverride && (isMultiBatch || isFastPreset);
    const boundedThreads = computeBoundedFfmpegThreads(
      Math.max(1, Math.max(activeJobIds.size, workerCountBudget))
    );
    const outTarget = resolveVideoOutputPath(nextJob.proyek_key, wsRootGlobal, outDirGlobal);
    const cliOv: Record<string, any> = {
      mesin_perencana: "baru",
      workspace_proyek: wsRootGlobal,
      folder_output: outDirGlobal,
      render_quality_preset: effectiveQuality,
      jumlah_worker_render: studioCfg.jumlah_worker_render,
      ffmpeg_threads: boundedThreads,
      output_naming_format: studioCfg.output_naming_format,
      ...(skipAudioHeavyPass
        ? {
            skip_loudness_audit: true,
            skip_two_pass_loudnorm: true,
            skip_auto_qc_repair: true,
            skip_full_frame_scan: true,
          }
        : {}),
    };

    nextJob.step = "Memeriksa & memulihkan file footage proyek...";
    nextJob.progress_pct = 6;
    persistQueueState();
    await withProjectLock(`camp:${nextJob.campaign_id}`, () =>
      pulihkanMediaFolderVideo(info.folder, wsRootGlobal)
    );

    if (nextJob.mode !== "auto_draft") {
      await withProjectLock(`camp:${nextJob.campaign_id}`, () =>
        ensureInitialVersionArchived(nextJob.proyek_key, wsRootGlobal, outDirGlobal)
      );
    }

    if (nextJob.mode === "reroll_auto") {
      // G17: tanda pilihan SEMUA versi sebelumnya (snapshot
      // _versions/rencana_v*.json + rencana aktif) masuk
      // perencana, jadi varian ke-3 juga menghindari varian 1-2,
      // bukan hanya versi terakhir.
      const berkasRencanaSebelumnya: string[] = [];
      const folderVersi = path.join(info.folder, "_versions");
      let indeksVariasi = 2;
      try {
        if (fs.existsSync(folderVersi)) {
          for (const nama of fs.readdirSync(folderVersi).sort()) {
            const cocok = nama.match(/^rencana_v(\d+)\.json$/);
            if (!cocok) continue;
            berkasRencanaSebelumnya.push(path.join(folderVersi, nama));
            indeksVariasi = Math.max(indeksVariasi, Number(cocok[1]) + 1);
          }
        }
      } catch {
        // snapshot tidak terbaca: rencana aktif tetap dipakai
      }
      berkasRencanaSebelumnya.push(path.join(info.folder, "rencana.json"));
      const priorSlotSignatures: Array<Record<string, any>> = [];
      for (const berkas of berkasRencanaSebelumnya) {
        if (!fs.existsSync(berkas)) continue;
        try {
          const prevR = muatRencana(berkas);
          (prevR.slot || []).forEach((sl: any, idx: number) => {
            const tanda = tandaVariasiDariSlotRencana(sl);
            priorSlotSignatures.push({
              slot_idx: idx,
              video_id: Number(sl.video_id),
              sumber_mulai: Number(sl.sumber_mulai || 0),
              arah_zoom:
                sl.arah_zoom === "in" || sl.arah_zoom === "out"
                  ? sl.arah_zoom
                  : undefined,
              peran: tanda.peran,
              mulai_timeline: tanda.mulaiTimeline,
              adegan_id: tanda.adeganId,
              footage_id: tanda.footageId,
              video_file: tanda.videoFile,
              jendela_mulai: tanda.jendelaMulai,
              jendela_selesai: tanda.jendelaSelesai,
            });
          });
        } catch {
          // satu snapshot rusak tidak menggagalkan variasi
        }
      }
      const rerollSeed = `reroll_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      nextJob.step = "Menyusun ulang variasi klip & ritme baru...";
      nextJob.progress_pct = 12;
      persistQueueState();

      const res = await jalankanPipeline({
        folderProyek: info.folder,
        cfg: buatKonfigurasiDefault(),
        cliOverrides: {
          ...cliOv,
          reroll_seed: rerollSeed,
          variasi_indeks: indeksVariasi,
          prior_slot_signatures: priorSlotSignatures,
        },
        hanyaRencana: false,
        output: outTarget,
        onProgress: (step, pct) => {
          nextJob.step = step;
          nextJob.progress_pct = pct;
          persistQueueState(false);
        },
      });
      nextJob.step = "Menyimpan versi baru & mengunci bahan...";
      nextJob.progress_pct = 98;
      persistQueueState(true);
      await withProjectLock(`camp:${nextJob.campaign_id}`, () => {
        markProyekKeyConsumed(nextJob.proyek_key, res.output_path, wsRootGlobal);
        registerVideoOutputVersion(nextJob.proyek_key, res.output_path, {
          seed: rerollSeed,
          summary: (() => {
            const v = (res.rencana as any)?.ringkasan?.perencana_baru?.variasi;
            return v?.persenJendelaBerbeda != null
              ? `Variasi ${indeksVariasi} · ${v.persenAdeganBerbeda}% adegan / ${v.persenJendelaBerbeda}% jendela berbeda`
              : res.rencana?.slot?.[0]?.video_file
                ? `Variasi · Opening ${res.rencana.slot[0].video_file}`
                : "Render ulang variasi";
          })(),
          wsRoot: wsRootGlobal,
          outputDir: outDirGlobal,
        });
      });
      nextJob.output_file = res.output_path ? path.basename(res.output_path) : null;
    } else if (nextJob.mode === "render_only") {
      const rencanaPath = path.join(info.folder, "rencana.json");
      let loadedRencana: ReturnType<typeof muatRencana> | null = null;
      if (fs.existsSync(rencanaPath)) {
        try {
          const candidate = muatRencana(rencanaPath);
          const audioExists = Boolean(candidate.audio && fs.existsSync(candidate.audio));
          const allClipsExist =
            Array.isArray(candidate.slot) &&
            candidate.slot.length > 0 &&
            candidate.slot.every((sl) => Boolean(sl.video_path && fs.existsSync(sl.video_path)));
          const keputusan = keputusanRenderOnly(
            candidate,
            "baru"
          );
          if (audioExists && allClipsExist && keputusan.aksi === "render_only") {
            loadedRencana = candidate;
          } else if (audioExists && allClipsExist) {
            // Gelombang 11: rencana logika lama tidak dirender diam-diam;
            // jatuh ke replanning full pipeline di bawah (slot terkunci
            // dipertahankan pipeline).
            console.warn(
              `[queue_worker] ${keputusan.alasan} (${nextJob.proyek_key})`
            );
            nextJob.step = "Menyusun ulang adegan dengan logika pemilihan terbaru...";
            nextJob.progress_pct = 12;
            persistQueueState();
          } else {
            console.warn(
              `[queue_worker] Media pada rencana.json berubah/hilang untuk ${nextJob.proyek_key}, menyusun ulang timeline...`
            );
          }
        } catch (rencanaErr: any) {
          console.warn(
            `[queue_worker] rencana.json usang/rusak untuk ${nextJob.proyek_key}, menyusun ulang otomatis:`,
            rencanaErr?.message || rencanaErr
          );
          loadedRencana = null;
        }
      }
      if (loadedRencana) {
        nextJob.step = isExplicitHdOverride
          ? "Merender ulang versi HD (1080p)..."
          : "Menyatukan video akhir dari susunan adegan...";
        nextJob.progress_pct = 55;
        persistQueueState();
        loadedRencana.pengaturan = {
          ...(loadedRencana.pengaturan || {}),
          render_quality_preset: effectiveQuality,
          jumlah_worker_render: studioCfg.jumlah_worker_render,
          ffmpeg_threads: boundedThreads,
        };
        const cfgQ = buatKonfigurasiDefault(loadedRencana.pengaturan);
        terapkanPresetKualitas(cfgQ, effectiveQuality);
        loadedRencana.pengaturan.lebar = cfgQ.lebar;
        loadedRencana.pengaturan.tinggi = cfgQ.tinggi;
        loadedRencana.pengaturan.cta_ikon_y_bawah = cfgQ.cta_ikon_y_bawah;
        const exp = await eksporFinal(
          loadedRencana,
          info.folder,
          rencanaPath,
          outTarget,
          (subPct, stepLabel) => {
            nextJob.step = stepLabel || "Menyatukan video akhir dari susunan adegan...";
            nextJob.progress_pct = Math.max(
              55,
              Math.min(95, Math.round(55 + (subPct / 100) * 40))
            );
            persistQueueState(false);
          },
          {
            skipLoudnessAudit: skipAudioHeavyPass,
            skipTwoPassLoudnorm: skipAudioHeavyPass,
            skipAutoQcRepair: skipAudioHeavyPass,
            skipFullFrameScan: skipAudioHeavyPass,
          }
        );
        nextJob.step = "Mengunci bahan agar tidak dipakai ulang...";
        nextJob.progress_pct = 96;
        persistQueueState();
        await withProjectLock(`camp:${nextJob.campaign_id}`, () => {
          markProyekKeyConsumed(nextJob.proyek_key, exp.output_path, wsRootGlobal);
          registerVideoOutputVersion(nextJob.proyek_key, exp.output_path, {
            summary: isExplicitHdOverride ? "Render HD 1080p" : "Render Manual",
            wsRoot: wsRootGlobal,
            outputDir: outDirGlobal,
          });
        });
        nextJob.output_file = path.basename(exp.output_path);
      } else {
        const res = await jalankanPipeline({
          folderProyek: info.folder,
          cfg: buatKonfigurasiDefault(),
          cliOverrides: cliOv,
          hanyaRencana: false,
          output: outTarget,
          onProgress: (step, pct) => {
            nextJob.step = step;
            nextJob.progress_pct = pct;
            persistQueueState(false);
          },
        });
        nextJob.step = "Mengunci bahan agar tidak dipakai ulang...";
        nextJob.progress_pct = 98;
        persistQueueState(true);
        await withProjectLock(`camp:${nextJob.campaign_id}`, () => {
          markProyekKeyConsumed(nextJob.proyek_key, res.output_path, wsRootGlobal);
          registerVideoOutputVersion(nextJob.proyek_key, res.output_path, {
            summary: "Render awal",
            wsRoot: wsRootGlobal,
            outputDir: outDirGlobal,
          });
        });
        nextJob.output_file = res.output_path ? path.basename(res.output_path) : null;
      }
    } else if (nextJob.mode === "auto_draft" || nextJob.mode === "full_auto") {
      // Pakem 6: anti-ulang adegan lintas video dalam satu kampanye/batch.
      // Kumpulkan tanda jendela dari rencana.json video saudara yang sudah
      // selesai di kampanye yang sama agar video berikutnya memakai adegan
      // berbeda tanpa mengorbankan pakem bukti kata kunci.
      let batchCliOv = cliOv;
      const currentDirName = path.basename(info.folder);
      try {
        const campaignDir = path.dirname(info.folder);
        const siblingSigs: Array<Record<string, any>> = [];
        const seenDirs = new Set<string>();
        let siblingCount = 0;
        const campMap = campaignBatchReservations.get(nextJob.campaign_id);
        if (campMap) {
          for (const [dirName, sigs] of campMap.entries()) {
            if (dirName === currentDirName || sigs.length === 0) continue;
            seenDirs.add(dirName);
            siblingCount++;
            siblingSigs.push(...sigs);
          }
        }
        if (fs.existsSync(campaignDir)) {
          for (const entry of fs.readdirSync(campaignDir, { withFileTypes: true })) {
            if (
              !entry.isDirectory() ||
              entry.name === currentDirName ||
              entry.name.startsWith("_") ||
              seenDirs.has(entry.name)
            ) {
              continue;
            }
            const siblingRencana = path.join(campaignDir, entry.name, "rencana.json");
            if (!fs.existsSync(siblingRencana)) continue;
            try {
              const prevR = muatRencana(siblingRencana);
              const sigs = extractSlotSignatures(prevR);
              if (sigs.length === 0) continue;
              siblingCount++;
              siblingSigs.push(...sigs);
              recordBatchReservation(nextJob.campaign_id, entry.name, prevR);
            } catch {
              // satu rencana saudara rusak tidak menghentikan batch
            }
          }
        }
        if (siblingSigs.length > 0 && siblingCount > 0) {
          batchCliOv = {
            ...cliOv,
            reroll_seed: `batch_${nextJob.campaign_id}_${currentDirName}`,
            variasi_indeks: siblingCount + 1,
            lintas_video_batch: true,
            prior_slot_signatures: siblingSigs,
          };
        }
      } catch {
        // fallback ke perencanaan standar bila pembacaan saudara gagal
      }
      if (nextJob.mode === "auto_draft") {
        const res = await jalankanPipeline({
          folderProyek: info.folder,
          cfg: buatKonfigurasiDefault(),
          cliOverrides: batchCliOv,
          hanyaRencana: true,
          output: outTarget,
          onProgress: (step, pct) => {
            nextJob.step = step;
            nextJob.progress_pct = pct;
            persistQueueState(false);
          },
        });
        recordBatchReservation(nextJob.campaign_id, currentDirName, res.rencana);
        nextJob.output_file = res.rencana_path ? path.basename(res.rencana_path) : null;
      } else {
        // full_auto
        const res = await jalankanPipeline({
          folderProyek: info.folder,
          cfg: buatKonfigurasiDefault(),
          cliOverrides: batchCliOv,
          hanyaRencana: false,
          output: outTarget,
          onProgress: (step, pct) => {
            nextJob.step = step;
            nextJob.progress_pct = pct;
            persistQueueState(false);
          },
        });
        recordBatchReservation(nextJob.campaign_id, currentDirName, res.rencana);
        nextJob.step = "Mengunci bahan agar tidak dipakai ulang...";
        nextJob.progress_pct = 98;
        persistQueueState();
        await withProjectLock(`camp:${nextJob.campaign_id}`, () => {
          markProyekKeyConsumed(nextJob.proyek_key, res.output_path, wsRootGlobal);
          registerVideoOutputVersion(nextJob.proyek_key, res.output_path, {
            summary: res.rencana?.slot?.[0]?.video_file
              ? `Auto · Opening ${res.rencana.slot[0].video_file}`
              : "Render otomatis",
            wsRoot: wsRootGlobal,
            outputDir: outDirGlobal,
          });
        });
        nextJob.output_file = res.output_path ? path.basename(res.output_path) : null;
      }
    }

    nextJob.status = "completed";
    nextJob.step = "Selesai";
    nextJob.progress_pct = 100;
    nextJob.finished_at = nowIso();
    nextJob.duration_sec = Number(((Date.now() - tStart) / 1000).toFixed(2));
  } catch (err: any) {
    // Fail-safe: mark this job failed, do NOT consume its assets, and continue to next job!
    nextJob.status = "failed";
    nextJob.step = "Gagal";
    nextJob.error = String(err?.message || err || "Terjadi kesalahan saat memproses.");
    nextJob.finished_at = nowIso();
    nextJob.duration_sec = Number(((Date.now() - tStart) / 1000).toFixed(2));
  } finally {
    activeJobIds.delete(nextJob.id);
    st.active_job_id = [...activeJobIds][0] || null;
    persistQueueState();
  }
}

/**
 * Jumlah worker antrean yang dibutuhkan untuk pekerjaan saat ini:
 * sebanyak job yang menunggu+berjalan, dibatasi batas aman memori/CPU.
 */
export function hitungWorkerAntreanDibutuhkan(
  jumlahQueued: number,
  jumlahRunning: number,
  maxWorkers: number
): number {
  const maks = Math.max(1, Math.round(maxWorkers || 1));
  const total = Math.max(0, Math.round(jumlahQueued || 0)) + Math.max(0, Math.round(jumlahRunning || 0));
  return Math.min(maks, total);
}

async function runSingleQueueWorker(): Promise<void> {
  const activeJobIds = queueActiveJobIds;
  if (!activeJobIds) return;
  while (true) {
    const st = getQueueState();
    if (st.pause_after_current || st.status === "paused") {
      break;
    }

    const queuedList = st.jobs
      .filter((j) => j.status === "queued")
      .sort((a, b) => a.order - b.order);
    const nextJob = queuedList[0];
    if (!nextJob) break;

    const isMultiBatch = queuedList.length + activeJobIds.size > 1;
    activeJobIds.add(nextJob.id);
    st.status = "running";
    st.active_job_id = st.active_job_id || nextJob.id;
    nextJob.status = "running";
    nextJob.step = "Memulai pemrosesan...";
    nextJob.progress_pct = 3;
    nextJob.started_at = nowIso();
    nextJob.error = null;
    persistQueueState();

    await processQueueJob(nextJob, isMultiBatch, activeJobIds, queueWorkerBudget);
  }
}

function spawnQueueWorker(): void {
  queueWorkersAktif++;
  void runSingleQueueWorker()
    .catch((err) => {
      console.error("[queue_worker] Worker antrean berhenti karena error:", err);
    })
    .finally(() => {
      queueWorkersAktif = Math.max(0, queueWorkersAktif - 1);
      if (queueWorkersAktif > 0) return;
      // Worker terakhir keluar. Job yang masuk tepat pada momen ini
      // tidak boleh tertinggal tanpa worker selama status masih running.
      const finalSt = getQueueState();
      const hasRemainingQueued = finalSt.jobs.some((j) => j.status === "queued");
      if (
        hasRemainingQueued &&
        finalSt.status === "running" &&
        !finalSt.pause_after_current
      ) {
        sesuaikanJumlahWorkerAntrean();
        if (queueWorkersAktif > 0) return;
      }
      finalSt.status = hasRemainingQueued ? "paused" : "idle";
      finalSt.pause_after_current = false;
      finalSt.active_job_id = null;
      persistQueueState();
      workerActive = false;
      queueActiveJobIds = null;
      stopAntiSleep();
    });
}

/**
 * Gelombang 17: sesuaikan jumlah worker dengan antrean saat ini.
 *
 * Dulu jumlah worker dikunci dari jumlah job saat loop pertama mulai:
 * generate 1 video lalu menambahkan batch 20-30 saat video pertama
 * masih berjalan membuat seluruh batch dikerjakan 1 worker dengan
 * semaphore FFmpeg untuk 1 worker. Kini worker ditambah sampai batas
 * aman yang sama (resolveSafeQueueMaxWorkers: memori/CPU) dan batas
 * semaphore FFmpeg dinaikkan mengikuti. Worker tidak pernah dikurangi
 * paksa; worker berlebih keluar sendiri saat antrean kosong.
 */
function sesuaikanJumlahWorkerAntrean(): void {
  if (!workerActive || !queueActiveJobIds) return;
  const st = getQueueState();
  if (st.pause_after_current || st.status === "paused") return;
  const studioCfg = getStudioSettings(wsRootGlobal);
  const maxWorkers = resolveSafeQueueMaxWorkers(studioCfg.jumlah_worker_render || 2);
  const jumlahQueued = st.jobs.filter((j) => j.status === "queued").length;
  const dibutuhkan = hitungWorkerAntreanDibutuhkan(
    jumlahQueued,
    queueActiveJobIds.size,
    maxWorkers
  );
  if (dibutuhkan > queueWorkerBudget) {
    queueWorkerBudget = dibutuhkan;
    applyAdaptiveFfmpegSemaphoreLimit(dibutuhkan);
  }
  while (queueWorkersAktif < dibutuhkan) {
    spawnQueueWorker();
  }
}

async function runQueueLoop(): Promise<void> {
  if (workerActive) {
    sesuaikanJumlahWorkerAntrean();
    return;
  }
  workerActive = true;
  queueActiveJobIds = new Set<string>();
  const studioCfg = getStudioSettings(wsRootGlobal);
  const maxWorkers = resolveSafeQueueMaxWorkers(studioCfg.jumlah_worker_render || 2);
  const initialQueuedCount = getQueueState().jobs.filter((j) => j.status === "queued").length;
  const workerCount = Math.min(maxWorkers, Math.max(1, initialQueuedCount));
  queueWorkerBudget = workerCount;
  applyAdaptiveFfmpegSemaphoreLimit(workerCount);
  for (let i = 0; i < workerCount; i++) {
    spawnQueueWorker();
  }
}
