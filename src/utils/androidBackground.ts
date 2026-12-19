/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

type WorkKind = 'upload' | 'render';

interface ActiveWorkTask {
  id: string;
  kind: WorkKind;
  title: string;
  detail: string;
  pct: number;
  updatedAt: number;
}

interface NativeBackgroundBridge {
  isBackgroundWorkSupported?: () => boolean;
  startBackgroundWork?: (title: string, detail: string, progress: number) => boolean;
  updateBackgroundWork?: (title: string, detail: string, progress: number) => boolean;
  stopBackgroundWork?: () => boolean;
  supportsNativeMediaAnalysis?: () => boolean;
  beginNativeMediaAnalysis?: (extHint: string) => string;
  appendNativeMediaAnalysisChunk?: (token: string, base64Chunk: string) => boolean;
  cancelNativeMediaAnalysis?: (token: string) => void;
  pollNativeMediaAnalysis?: (jobId: string) => string;
  startNativeAudioAnalysis?: (token: string) => string;
  startNativeVideoAnalysis?: (token: string) => string;
}

const activeTasks = new Map<string, ActiveWorkTask>();
let taskSeq = 0;
let isNativeServiceRunning = false;
let lastNativePushAt = 0;
let lastNativePushedPct = -999;
let lastNativePushedKey = '';
let webWakeLock: {
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
} | null = null;

function getNativeBridge(): NativeBackgroundBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as any).AndroidFloatingBridge as NativeBackgroundBridge | undefined;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

export function isBackgroundWorkSupported(): boolean {
  const bridge = getNativeBridge();
  return Boolean(bridge && typeof bridge.startBackgroundWork === 'function');
}

async function syncWebWakeLock(enable: boolean): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const wl = (navigator as any).wakeLock;
  if (!wl || typeof wl.request !== 'function') return;
  try {
    if (enable && !webWakeLock) {
      webWakeLock = await wl.request('screen');
      webWakeLock?.addEventListener?.('release', () => {
        webWakeLock = null;
      });
    } else if (!enable && webWakeLock) {
      await webWakeLock.release().catch(() => {});
      webWakeLock = null;
    }
  } catch {
    // Ignore browser wake lock errors in background tabs
  }
}

function summarizeActiveWork(): { title: string; detail: string; pct: number } | null {
  if (activeTasks.size === 0) return null;
  const tasks = Array.from(activeTasks.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  const primary = tasks[0];
  if (tasks.length === 1) {
    return {
      title: primary.title,
      detail: primary.detail || (primary.pct >= 0 ? `Progres ${Math.round(primary.pct)}%` : 'Berjalan...'),
      pct: Math.round(primary.pct),
    };
  }
  const hasUpload = tasks.some((t) => t.kind === 'upload');
  const hasRender = tasks.some((t) => t.kind === 'render');
  const title =
    hasUpload && hasRender
      ? `KataKlip (${tasks.length} proses aktif)`
      : primary.kind === 'upload'
        ? `Mengunggah ${tasks.length} berkas...`
        : `Merender ${tasks.length} video...`;
  const detail = primary.detail
    ? `${primary.title} · ${primary.detail}`
    : `${primary.title} (${Math.max(0, Math.round(primary.pct))}%)`;
  return {
    title,
    detail,
    pct: Math.round(primary.pct),
  };
}

function pushNativeState(force = false): void {
  const summary = summarizeActiveWork();
  const bridge = getNativeBridge();

  if (!summary) {
    void syncWebWakeLock(false);
    if (isNativeServiceRunning && bridge?.stopBackgroundWork) {
      try {
        bridge.stopBackgroundWork();
      } catch {
        // ignore
      }
    }
    isNativeServiceRunning = false;
    lastNativePushedPct = -999;
    lastNativePushedKey = '';
    return;
  }

  void syncWebWakeLock(true);
  if (!bridge?.startBackgroundWork) return;

  const now = Date.now();
  const key = `${summary.title}|${summary.detail}`;
  const pctDelta = Math.abs(summary.pct - lastNativePushedPct);
  if (
    !force &&
    isNativeServiceRunning &&
    key === lastNativePushedKey &&
    pctDelta < 2 &&
    now - lastNativePushAt < 400
  ) {
    return;
  }

  lastNativePushAt = now;
  lastNativePushedPct = summary.pct;
  lastNativePushedKey = key;

  try {
    if (!isNativeServiceRunning || !bridge.updateBackgroundWork) {
      bridge.startBackgroundWork(summary.title, summary.detail, summary.pct);
      isNativeServiceRunning = true;
    } else {
      bridge.updateBackgroundWork(summary.title, summary.detail, summary.pct);
    }
  } catch {
    // ignore
  }
}

async function runNativeMediaAnalysisJob<T>(
  blob: Blob,
  extHint: string,
  starter: 'startNativeAudioAnalysis' | 'startNativeVideoAnalysis'
): Promise<T | null> {
  const bridge = getNativeBridge();
  if (
    !bridge?.supportsNativeMediaAnalysis?.() ||
    !bridge.beginNativeMediaAnalysis ||
    !bridge.appendNativeMediaAnalysisChunk ||
    !bridge.pollNativeMediaAnalysis ||
    typeof bridge[starter] !== 'function'
  ) {
    return null;
  }
  // Guard native bridge for blobs <= 32MB
  if (blob.size > 32 * 1024 * 1024) return null;

  const token = bridge.beginNativeMediaAnalysis(extHint);
  if (!token) return null;

  try {
    const chunkBytes = 192 * 1024;
    const buf = new Uint8Array(await blob.arrayBuffer());
    for (let off = 0; off < buf.length; off += chunkBytes) {
      const slice = buf.subarray(off, Math.min(buf.length, off + chunkBytes));
      let bin = '';
      for (let i = 0; i < slice.length; i++) {
        bin += String.fromCharCode(slice[i]);
      }
      const b64 = btoa(bin);
      if (!bridge.appendNativeMediaAnalysisChunk(token, b64)) {
        bridge.cancelNativeMediaAnalysis?.(token);
        return null;
      }
    }

    const jobId = bridge[starter]!(token);
    if (!jobId) {
      bridge.cancelNativeMediaAnalysis?.(token);
      return null;
    }

    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 90));
      const raw = bridge.pollNativeMediaAnalysis(jobId);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed?.status === 'completed' && parsed?.ok && parsed?.result) {
        return parsed.result as T;
      }
      if (parsed?.status === 'failed') {
        return null;
      }
    }
    return null;
  } catch {
    bridge.cancelNativeMediaAnalysis?.(token);
    return null;
  }
}

export async function analyzeNativeAudioProsody(blob: Blob): Promise<{
  duration: number;
  speechStart: number;
  speechEnd: number;
  intervals: Array<{ start: number; end: number }>;
  silences?: Array<{ start: number; end: number; strength?: number }>;
  energyProfile?: Array<{ t: number; rms: number; zcr?: number }>;
  prosody200ms?: Array<{ t: number; rms: number; zcr: number }>;
} | null> {
  const ext = (blob as File).name?.split('.').pop() || (blob.type.includes('wav') ? 'wav' : 'm4a');
  return runNativeMediaAnalysisJob(blob, ext, 'startNativeAudioAnalysis');
}

export async function analyzeNativeVideoSubEvents(blob: Blob): Promise<{
  duration: number;
  avg_luma?: number;
  warmth_score?: number;
  luma_histogram?: number[];
  motion_curve?: Array<{ t: number; motion: number }>;
  visible_text_ocr?: string[];
  is_packaging_hero?: boolean;
  is_scroll_stopper?: boolean;
  brand_visibility_score?: number;
  brand_focus_box?: { x: number; y: number; w: number; h: number } | null;
  subEvents: Array<{
    start_frac: number;
    end_frac: number;
    apex_start_frac?: number;
    apex_end_frac?: number;
    event_label: string;
    shot_type: string;
    polarity: 'problem' | 'process' | 'payoff' | 'neutral';
    motion_score: number;
    sharpness_score?: number;
    avg_luma?: number;
    warmth_score?: number;
    luma_histogram?: number[];
    dhash?: string;
    visible_text_ocr?: string[];
    is_packaging_hero?: boolean;
    is_scroll_stopper?: boolean;
    scroll_stop_reason?: string;
    brand_visibility_score?: number;
    brand_focus_box?: { x: number; y: number; w: number; h: number } | null;
    visual_tags?: string[];
  }>;
} | null> {
  const ext = (blob as File).name?.split('.').pop() || 'mp4';
  return runNativeMediaAnalysisJob(blob, ext, 'startNativeVideoAnalysis');
}

export const androidBackground = {
  isSupported: isBackgroundWorkSupported,

  beginWork(kind: WorkKind, title: string, pct = 0, detail = ''): string {
    const id = `${kind}_${++taskSeq}_${Date.now().toString(36)}`;
    activeTasks.set(id, {
      id,
      kind,
      title: title || (kind === 'upload' ? 'Mengunggah footage...' : 'Merender video...'),
      detail,
      pct,
      updatedAt: Date.now(),
    });
    pushNativeState(true);
    return id;
  },

  updateWork(taskId: string, pct: number, detail?: string, title?: string): void {
    const task = activeTasks.get(taskId);
    if (!task) return;
    task.pct = pct;
    if (detail !== undefined) task.detail = detail;
    if (title !== undefined) task.title = title;
    task.updatedAt = Date.now();
    pushNativeState(false);
  },

  endWork(taskId: string): void {
    if (!taskId || !activeTasks.has(taskId)) return;
    activeTasks.delete(taskId);
    pushNativeState(true);
  },
};
