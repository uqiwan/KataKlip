/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CampaignEvaluation,
  FocusAudioPreferences,
  FocusConnectorId,
  FocusDisciplinePreferences,
  FocusHabitSummary,
  FocusMorningBlueprintBlock,
  FocusMorningIntensity,
  FocusPlatformConnector,
  FocusPlatformId,
  FocusScheduleTask,
  FocusTaskCategory,
  LinkableScriptOption,
} from '../types/focusFlow';
import type { HistorySession, ScriptItem } from '../types';
import type { CreatorHistorySession } from '../types/creator';

export const FOCUS_TASKS_STORAGE_KEY = 'gagaswara_focusflow_tasks_v1';
export const FOCUS_HABITS_STORAGE_KEY = 'gagaswara_focusflow_habits_v1';
export const FOCUS_CONNECTORS_STORAGE_KEY = 'gagaswara_focusflow_connectors_v1';
export const FOCUS_CONNECTOR_TOKENS_KEY = 'gagaswara_focusflow_connector_tokens_v1';
export const FOCUS_AUDIO_PREFS_KEY = 'gagaswara_focusflow_audio_prefs_v1';
export const FOCUS_DISCIPLINE_PREFS_KEY = 'kataklip_focusflow_discipline_prefs_v1';

/**
 * Strict 1-hour daily time-blocking slots (07:00 - 23:00).
 */
export const STRICT_TIME_BLOCKS: readonly string[] = Array.from({ length: 16 }, (_, i) => {
  const start = 7 + i;
  const end = start + 1;
  const s = `${String(start).padStart(2, '0')}:00`;
  const e = `${String(end).padStart(2, '0')}:00`;
  return `${s} - ${e}`;
});

export const FOCUS_CATEGORY_META: Record<
  FocusTaskCategory,
  { label: string; shortLabel: string; colorClass: string }
> = {
  riset: {
    label: 'Riset & Angle',
    shortLabel: 'Riset',
    colorClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  },
  produksi_batch: {
    label: 'Produksi Batch',
    shortLabel: 'Produksi',
    colorClass:
      'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800',
  },
  rekam_teleprompter: {
    label: 'Rekam Teleprompter',
    shortLabel: 'Rekam',
    colorClass:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  },
  edit_publish: {
    label: 'Edit & Publish',
    shortLabel: 'Publish',
    colorClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
};

export const DEFAULT_AUDIO_PREFERENCES: FocusAudioPreferences = {
  enabled: true,
  volume: 0.65,
  startToneEnabled: true,
  tickEnabled: true,
  breakToneEnabled: true,
  completionToneEnabled: true,
  processCompletionToneEnabled: true,
};

export const DEFAULT_DISCIPLINE_PREFERENCES: FocusDisciplinePreferences = {
  autoDndEnabled: true,
  autoFloatingWindowEnabled: true,
  autoTunnelModeEnabled: true,
  defaultMorningStartTime: '08:00',
  defaultMorningIntensity: 'standar',
};

export interface FocusMicroActionMeta {
  shortGoal: string;
  fiveMinStep: string;
  shortcutLabel: string;
  shortcutTarget: 'studio' | 'teleprompter' | 'clipcut';
}

export const FOCUS_MICRO_ACTIONS: Record<FocusTaskCategory, FocusMicroActionMeta> = {
  riset: {
    shortGoal: 'Pilih produk & sudut hook terbaik',
    fiveMinStep: 'Cari 1 produk potensial & catat 1 ide hook pembuka.',
    shortcutLabel: 'Buka Studio Ide',
    shortcutTarget: 'studio',
  },
  produksi_batch: {
    shortGoal: 'Tulis draf skrip siap rekam',
    fiveMinStep: 'Buka generator skrip & buat 1 draf skrip pertama.',
    shortcutLabel: 'Buka Generator Skrip',
    shortcutTarget: 'studio',
  },
  rekam_teleprompter: {
    shortGoal: 'Rekam take video berurutan',
    fiveMinStep: 'Buka teleprompter & rekam 1 take hook pembuka saja.',
    shortcutLabel: 'Buka Teleprompter',
    shortcutTarget: 'teleprompter',
  },
  edit_publish: {
    shortGoal: 'Potong klip, rapikan & unggah',
    fiveMinStep: 'Pilih 1 klip terbaik & masukkan ke timeline ClipCut.',
    shortcutLabel: 'Buka ClipCut Editor',
    shortcutTarget: 'clipcut',
  },
};

export function getMicroActionForCategory(
  category?: FocusTaskCategory
): FocusMicroActionMeta {
  if (category && FOCUS_MICRO_ACTIONS[category]) {
    return FOCUS_MICRO_ACTIONS[category];
  }
  return FOCUS_MICRO_ACTIONS.produksi_batch;
}

export interface MorningBlueprintPreset {
  id: FocusMorningIntensity;
  label: string;
  description: string;
  totalMinutesLabel: string;
  durations: {
    riset: number;
    produksi_batch: number;
    rekam_teleprompter: number;
    edit_publish: number;
  };
  breaks: {
    afterRiset: number;
    afterProduksi: number;
    afterRekam: number;
  };
}

export const MORNING_BLUEPRINT_PRESETS: Record<
  FocusMorningIntensity,
  MorningBlueprintPreset
> = {
  ringan: {
    id: 'ringan',
    label: 'Ringan (1 video)',
    description: 'Cocok saat energi rendah atau baru bangun kebiasaan',
    totalMinutesLabel: '~90 mnt',
    durations: {
      riset: 15,
      produksi_batch: 20,
      rekam_teleprompter: 20,
      edit_publish: 25,
    },
    breaks: {
      afterRiset: 5,
      afterProduksi: 5,
      afterRekam: 5,
    },
  },
  standar: {
    id: 'standar',
    label: 'Standar (2–3 video)',
    description: 'Ritme pagi seimbang untuk konsisten posting tiap hari',
    totalMinutesLabel: '~2 jam 40 mnt',
    durations: {
      riset: 25,
      produksi_batch: 30,
      rekam_teleprompter: 40,
      edit_publish: 45,
    },
    breaks: {
      afterRiset: 5,
      afterProduksi: 10,
      afterRekam: 10,
    },
  },
  intensif: {
    id: 'intensif',
    label: 'Intensif (Batch 4–5)',
    description: 'Fokus penuh untuk menabung stok video affiliate',
    totalMinutesLabel: '~3 jam 55 mnt',
    durations: {
      riset: 30,
      produksi_batch: 50,
      rekam_teleprompter: 60,
      edit_publish: 70,
    },
    breaks: {
      afterRiset: 5,
      afterProduksi: 10,
      afterRekam: 10,
    },
  },
};

export function generateMorningBlueprintBlocks(
  startTime: string,
  intensity: FocusMorningIntensity
): FocusMorningBlueprintBlock[] {
  const preset = MORNING_BLUEPRINT_PRESETS[intensity] || MORNING_BLUEPRINT_PRESETS.standar;
  const parsedStart = timeStringToMinutes(startTime);
  let cursor = parsedStart !== null ? parsedStart : 8 * 60;

  const specs: Array<{
    task_category: FocusTaskCategory;
    product_title: string;
    duration: number;
    breakAfter: number;
  }> = [
    {
      task_category: 'riset',
      product_title:
        intensity === 'ringan'
          ? 'Riset 1 produk & hook pembuka'
          : intensity === 'intensif'
          ? 'Riset 4–5 produk trending & hook'
          : 'Riset 2–3 produk & sudut hook',
      duration: preset.durations.riset,
      breakAfter: preset.breaks.afterRiset,
    },
    {
      task_category: 'produksi_batch',
      product_title:
        intensity === 'ringan'
          ? 'Tulis 1 skrip affiliate siap rekam'
          : intensity === 'intensif'
          ? 'Batch 4–5 skrip & siapkan VO'
          : 'Tulis batch skrip & siapkan VO',
      duration: preset.durations.produksi_batch,
      breakAfter: preset.breaks.afterProduksi,
    },
    {
      task_category: 'rekam_teleprompter',
      product_title:
        intensity === 'ringan'
          ? 'Rekam 1 video via teleprompter'
          : intensity === 'intensif'
          ? 'Rekam marathon 4–5 take video'
          : 'Rekam video affiliate berurutan',
      duration: preset.durations.rekam_teleprompter,
      breakAfter: preset.breaks.afterRekam,
    },
    {
      task_category: 'edit_publish',
      product_title:
        intensity === 'ringan'
          ? 'Edit cepat di ClipCut & publish'
          : intensity === 'intensif'
          ? 'Edit batch, QC & jadwalkan unggah'
          : 'Edit di ClipCut, rapikan & unggah',
      duration: preset.durations.edit_publish,
      breakAfter: 0,
    },
  ];

  return specs.map((spec) => {
    const startStr = minutesToTimeString(cursor);
    const endMinutes = Math.min(23 * 60 + 59, cursor + spec.duration);
    const endStr = minutesToTimeString(endMinutes);
    cursor = Math.min(23 * 60 + 59, endMinutes + spec.breakAfter);
    return {
      task_category: spec.task_category,
      product_title: spec.product_title,
      time_block: formatTimeBlock(startStr, endStr),
      focus_duration_minutes: Math.max(5, endMinutes - (timeStringToMinutes(startStr) || 0)),
      break_after_minutes: spec.breakAfter,
      micro_hint: FOCUS_MICRO_ACTIONS[spec.task_category].fiveMinStep,
    };
  });
}

export function sanitizeFirestoreDocId(raw: string, prefix = 'ff'): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 110);
  if (cleaned && /^[a-zA-Z0-9_-]+$/.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createFocusScheduleId(): string {
  return sanitizeFirestoreDocId(
    `sched_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    'sched'
  );
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function findNextAvailableTimeBlock(
  tasks: FocusScheduleTask[],
  dateKey: string
): string {
  const taken = new Set(
    tasks.filter((t) => t.scheduled_date === dateKey).map((t) => t.time_block)
  );
  const currentHour = new Date().getHours();
  const ordered = [
    ...STRICT_TIME_BLOCKS.filter((b) => parseInt(b.slice(0, 2), 10) >= currentHour),
    ...STRICT_TIME_BLOCKS.filter((b) => parseInt(b.slice(0, 2), 10) < currentHour),
  ];
  return ordered.find((b) => !taken.has(b)) || STRICT_TIME_BLOCKS[2];
}

export function timeStringToMinutes(timeStr: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec((timeStr || '').trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function minutesToTimeString(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function computeTimeDurationMinutes(start: string, end: string): number {
  const s = timeStringToMinutes(start);
  const e = timeStringToMinutes(end);
  if (s === null || e === null) return 0;
  return e - s;
}

export function parseTimeBlock(
  timeBlock: string
): { start: string; end: string; durationMinutes: number } | null {
  const match = /^(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})$/.exec((timeBlock || '').trim());
  if (!match) return null;
  const start = match[1];
  const end = match[2];
  const durationMinutes = computeTimeDurationMinutes(start, end);
  return { start, end, durationMinutes: Math.max(0, durationMinutes) };
}

export function formatTimeBlock(start: string, end: string): string {
  const s = timeStringToMinutes(start);
  const e = timeStringToMinutes(end);
  if (s === null || e === null) return '09:00 - 10:00';
  return `${minutesToTimeString(s)} - ${minutesToTimeString(e)}`;
}

export function addMinutesToTimeStr(start: string, deltaMinutes: number): string {
  const s = timeStringToMinutes(start);
  if (s === null) return '10:00';
  return minutesToTimeString(Math.min(23 * 60 + 59, s + deltaMinutes));
}

export function formatDurationId(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 menit';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs > 0 && mins > 0) return `${hrs} jam ${mins} menit`;
  if (hrs > 0) return `${hrs} jam`;
  return `${mins} menit`;
}

export function suggestDefaultTimeRange(
  tasks: FocusScheduleTask[],
  dateKey: string
): { start: string; end: string } {
  const dayBlocks = tasks
    .filter((t) => t.scheduled_date === dateKey)
    .map((t) => parseTimeBlock(t.time_block))
    .filter((b): b is NonNullable<typeof b> => Boolean(b))
    .sort((a, b) => (timeStringToMinutes(a.end) || 0) - (timeStringToMinutes(b.end) || 0));

  if (dayBlocks.length > 0) {
    const lastEnd = timeStringToMinutes(dayBlocks[dayBlocks.length - 1].end);
    if (lastEnd !== null && lastEnd < 22 * 60 + 30) {
      const start = minutesToTimeString(lastEnd);
      const end = minutesToTimeString(Math.min(23 * 60 + 59, lastEnd + 60));
      return { start, end };
    }
  }

  const fallback = findNextAvailableTimeBlock(tasks, dateKey);
  const parsed = parseTimeBlock(fallback);
  return parsed ? { start: parsed.start, end: parsed.end } : { start: '09:00', end: '10:00' };
}

export function formatIndoDateLabel(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateKey || '').trim());
  if (!match) return dateKey;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    return dateKey;
  }
}

export function computeHabitStreak(habits: FocusHabitSummary[], referenceDate: Date = new Date()): number {
  const completedDates = new Set(
    habits.filter((h) => h.completed_blocks > 0).map((h) => h.dateKey)
  );
  if (completedDates.size === 0) return 0;

  let streak = 0;
  const cursor = new Date(referenceDate);
  const todayKey = getLocalDateKey(cursor);

  // If today has no completion yet, allow active streak up to yesterday
  if (!completedDates.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }

  for (let i = 0; i < 365; i++) {
    const key = getLocalDateKey(cursor);
    if (completedDates.has(key)) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function getLastNDates(days: number, referenceDate: Date = new Date()): string[] {
  const list: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(referenceDate);
    d.setDate(d.getDate() - i);
    list.push(getLocalDateKey(d));
  }
  return list;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateKey || '').trim());
  const d = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
  d.setDate(d.getDate() + deltaDays);
  return getLocalDateKey(d);
}

export interface ScheduleDateStripItem {
  dateKey: string;
  dayShort: string;
  dayNum: number;
  isToday: boolean;
}

export function getScheduleDateStrip(
  anchorDateKey: string,
  todayKey: string = getLocalDateKey()
): ScheduleDateStripItem[] {
  const shortDays = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((anchorDateKey || '').trim());
  const anchor = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();

  const items: ScheduleDateStripItem[] = [];
  for (let offset = -3; offset <= 3; offset++) {
    const d = new Date(anchor);
    d.setDate(d.getDate() + offset);
    const dateKey = getLocalDateKey(d);
    items.push({
      dateKey,
      dayShort: shortDays[d.getDay()],
      dayNum: d.getDate(),
      isToday: dateKey === todayKey,
    });
  }
  return items;
}

/**
 * Evaluates synced social metrics into a clear Winning Campaign recommendation.
 */
export function evaluateCampaignPerformance(
  task: FocusScheduleTask
): CampaignEvaluation | null {
  const metrics = task.analytics_integration?.metrics;
  if (!metrics) return null;

  const views = Math.max(0, Number(metrics.views) || 0);
  const er = Math.max(0, Number(metrics.engagement_rate) || 0);
  const clicks = Math.max(0, Number(metrics.conversion_clicks) || 0);
  const ctr = views > 0 ? (clicks / views) * 100 : 0;

  const score = Math.min(100, Math.round(er * 9 + ctr * 18 + Math.log10(views + 10) * 8));

  if ((er >= 4.0 && clicks >= 25) || ctr >= 2.0 || score >= 65) {
    return {
      recommendation: 'maintain',
      label: 'Pertahankan',
      score,
      reason: `Winning campaign (${er.toFixed(1)}% ER, ${clicks} klik konversi).`,
    };
  }

  if (views >= 100 && er < 1.8 && clicks < 8) {
    return {
      recommendation: 'stop',
      label: 'Hentikan / Uji Hook Baru',
      score,
      reason: `Retensi rendah (${er.toFixed(1)}% ER dari ${views.toLocaleString('id-ID')} views).`,
    };
  }

  return {
    recommendation: 'monitor',
    label: 'Pantau',
    score,
    reason: `Performa moderat (${er.toFixed(1)}% ER, ${ctr.toFixed(2)}% CTR).`,
  };
}

/**
 * Collects linkable scripts connected 1-to-1 with Affiliate history sessions and
 * Konten Kreator history sessions (avoiding duplicate entries per script variation).
 */
export function collectLinkableScripts(params: {
  activeAffiliateScripts: ScriptItem[];
  activeProductName?: string;
  affiliateHistory: HistorySession[];
  creatorHistory: CreatorHistorySession[];
}): LinkableScriptOption[] {
  const map = new Map<string, LinkableScriptOption>();
  const seenAffiliateTitles = new Set<string>();

  const buildNarrationPreview = (script?: ScriptItem): string => {
    if (!script) return '';
    return (
      script.voiceoverOnly ||
      (script.segments || []).map((s) => s.spokenDialogue).filter(Boolean).join(' ')
    ).slice(0, 180);
  };

  for (const session of params.affiliateHistory) {
    const firstScript = session.scripts?.[0];
    const title = (session.productName || firstScript?.title || 'Skrip Affiliate').trim();
    const contentId = sanitizeFirestoreDocId(
      session.id || firstScript?.id || title,
      'aff'
    );
    if (map.has(contentId)) continue;
    seenAffiliateTitles.add(title.toLowerCase());
    map.set(contentId, {
      content_id: contentId,
      content_mode: 'affiliate',
      product_title: title,
      script_title: firstScript?.title || title,
      narration_preview: buildNarrationPreview(firstScript),
      duration_seconds: firstScript?.estimatedDurationSeconds || 30,
    });
  }

  // Fallback only when active Affiliate workspace has scripts not yet in history
  if (params.activeAffiliateScripts.length > 0) {
    const firstActive = params.activeAffiliateScripts[0];
    const activeTitle = (params.activeProductName || firstActive.title || 'Skrip Affiliate').trim();
    if (!seenAffiliateTitles.has(activeTitle.toLowerCase())) {
      const contentId = sanitizeFirestoreDocId(firstActive.id || activeTitle, 'aff');
      if (!map.has(contentId)) {
        map.set(contentId, {
          content_id: contentId,
          content_mode: 'affiliate',
          product_title: activeTitle,
          script_title: firstActive.title || 'Konsep Affiliate',
          narration_preview: buildNarrationPreview(firstActive),
          duration_seconds: firstActive.estimatedDurationSeconds || 30,
        });
      }
    }
  }

  for (const cs of params.creatorHistory) {
    const firstVersion = cs.project?.scriptVersions?.[0];
    const title = (cs.title || cs.project?.projectName || 'Konten Kreator').trim();
    const contentId = sanitizeFirestoreDocId(
      cs.id || cs.project?.projectId || firstVersion?.id || title,
      'cre'
    );
    if (map.has(contentId)) continue;
    const narration =
      cs.project?.finalNarration || firstVersion?.narration || '';
    map.set(contentId, {
      content_id: contentId,
      content_mode: 'creator',
      product_title: title,
      script_title: firstVersion?.title || title,
      narration_preview: narration.slice(0, 180),
      duration_seconds: firstVersion?.estimatedDurationSeconds || 60,
    });
  }

  return Array.from(map.values());
}

/**
 * Exports a FocusScheduleTask to the exact PRD Section 6 JSON format.
 */
export function toPrdIntegrationJson(task: FocusScheduleTask) {
  return {
    schedule_id: task.schedule_id,
    content_id: task.content_id,
    product_title: task.product_title,
    time_block: task.time_block,
    focus_session_status:
      task.focus_session_status === 'completed' || task.focus_session_status === 'interrupted'
        ? task.focus_session_status
        : 'interrupted',
    habit_streak_count: task.habit_streak_count,
    analytics_integration: task.analytics_integration
      ? {
          platform: task.analytics_integration.platform,
          last_synced: task.analytics_integration.last_synced,
          metrics: {
            views: task.analytics_integration.metrics.views,
            engagement_rate: task.analytics_integration.metrics.engagement_rate,
            conversion_clicks: task.analytics_integration.metrics.conversion_clicks,
          },
        }
      : {
          platform: 'tiktok' as FocusPlatformId,
          last_synced: task.updatedAt,
          metrics: {
            views: 0,
            engagement_rate: 0,
            conversion_clicks: 0,
          },
        },
  };
}

export function createDefaultConnectors(): FocusPlatformConnector[] {
  const now = new Date().toISOString();
  const platforms: FocusConnectorId[] = ['tiktok', 'instagram', 'youtube', 'webhook'];
  return platforms.map((platform) => ({
    platform,
    enabled: false,
    accountHandle: '',
    targetId: '',
    webhookUrl: '',
    hasToken: false,
    tokenHint: '',
    autoSyncEnabled: false,
    syncIntervalMinutes: 60,
    lastSynced: '',
    lastStatus: '',
    updatedAt: now,
  }));
}

export function loadLocalFocusTasks(): FocusScheduleTask[] {
  try {
    const raw = localStorage.getItem(FOCUS_TASKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalFocusTasks(tasks: FocusScheduleTask[]): void {
  try {
    localStorage.setItem(FOCUS_TASKS_STORAGE_KEY, JSON.stringify(tasks.slice(0, 200)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalFocusHabits(): FocusHabitSummary[] {
  try {
    const raw = localStorage.getItem(FOCUS_HABITS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalFocusHabits(habits: FocusHabitSummary[]): void {
  try {
    localStorage.setItem(FOCUS_HABITS_STORAGE_KEY, JSON.stringify(habits.slice(0, 120)));
  } catch {
    // ignore
  }
}

export function loadLocalFocusConnectors(): FocusPlatformConnector[] {
  try {
    const raw = localStorage.getItem(FOCUS_CONNECTORS_STORAGE_KEY);
    if (!raw) return createDefaultConnectors();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return createDefaultConnectors();
    const defaults = createDefaultConnectors();
    return defaults.map((def) => parsed.find((p: any) => p.platform === def.platform) || def);
  } catch {
    return createDefaultConnectors();
  }
}

export function saveLocalFocusConnectors(connectors: FocusPlatformConnector[]): void {
  try {
    localStorage.setItem(FOCUS_CONNECTORS_STORAGE_KEY, JSON.stringify(connectors));
  } catch {
    // ignore
  }
}

export function loadLocalConnectorTokens(): Record<string, string> {
  try {
    const raw = localStorage.getItem(FOCUS_CONNECTOR_TOKENS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalConnectorTokens(tokens: Record<string, string>): void {
  try {
    localStorage.setItem(FOCUS_CONNECTOR_TOKENS_KEY, JSON.stringify(tokens));
  } catch {
    // ignore
  }
}

export function loadLocalAudioPreferences(): FocusAudioPreferences {
  try {
    const raw = localStorage.getItem(FOCUS_AUDIO_PREFS_KEY);
    if (!raw) return DEFAULT_AUDIO_PREFERENCES;
    return { ...DEFAULT_AUDIO_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_AUDIO_PREFERENCES;
  }
}

export function saveLocalAudioPreferences(prefs: FocusAudioPreferences): void {
  try {
    localStorage.setItem(FOCUS_AUDIO_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function loadLocalDisciplinePreferences(): FocusDisciplinePreferences {
  try {
    const raw = localStorage.getItem(FOCUS_DISCIPLINE_PREFS_KEY);
    if (!raw) return DEFAULT_DISCIPLINE_PREFERENCES;
    const parsed = JSON.parse(raw);
    const intensity: FocusMorningIntensity =
      parsed?.defaultMorningIntensity === 'ringan' ||
      parsed?.defaultMorningIntensity === 'intensif'
        ? parsed.defaultMorningIntensity
        : 'standar';
    return {
      autoDndEnabled: parsed?.autoDndEnabled !== false,
      autoFloatingWindowEnabled: parsed?.autoFloatingWindowEnabled !== false,
      autoTunnelModeEnabled: parsed?.autoTunnelModeEnabled !== false,
      defaultMorningStartTime:
        typeof parsed?.defaultMorningStartTime === 'string' &&
        /^\d{2}:\d{2}$/.test(parsed.defaultMorningStartTime)
          ? parsed.defaultMorningStartTime
          : DEFAULT_DISCIPLINE_PREFERENCES.defaultMorningStartTime,
      defaultMorningIntensity: intensity,
    };
  } catch {
    return DEFAULT_DISCIPLINE_PREFERENCES;
  }
}

export function saveLocalDisciplinePreferences(
  prefs: FocusDisciplinePreferences
): void {
  try {
    localStorage.setItem(FOCUS_DISCIPLINE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export type EvaluasiPeriod = '7d' | '30d' | 'all';

export interface EvaluasiStatsSummary {
  period: EvaluasiPeriod;
  syncedCount: number;
  totalViews: number;
  totalClicks: number;
  avgEr: number;
  completedFocusCount: number;
  byPlatform: Record<FocusPlatformId, number>;
  viewsDeltaPct: number | null;
  erDeltaPoints: number | null;
  clicksDeltaPct: number | null;
  sessionsDelta: number | null;
}

export interface ViewsTrendPoint {
  dateKey: string;
  label: string;
  shortLabel: string;
  views: number;
}

const INDO_SHORT_DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

function parseDateKeyLocal(dateKey: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateKey || '').trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function getTaskEvaluationDateKey(task: FocusScheduleTask): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(task.scheduled_date || '')) {
    return task.scheduled_date;
  }
  const syncedDate = task.analytics_integration?.last_synced?.slice(0, 10) || '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(syncedDate)) {
    return syncedDate;
  }
  const createdDate = task.createdAt?.slice(0, 10) || '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(createdDate)) {
    return createdDate;
  }
  return getLocalDateKey();
}

export function filterTasksByEvaluasiPeriod(
  tasks: FocusScheduleTask[],
  period: EvaluasiPeriod,
  referenceDate: Date = new Date()
): { current: FocusScheduleTask[]; previous: FocusScheduleTask[] } {
  if (period === 'all') {
    return { current: tasks, previous: [] };
  }

  const days = period === '7d' ? 7 : 30;
  const refEnd = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const currStart = new Date(refEnd);
  currStart.setDate(currStart.getDate() - (days - 1));

  const prevEnd = new Date(currStart);
  prevEnd.setDate(prevEnd.getDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setDate(prevStart.getDate() - (days - 1));

  const currStartKey = getLocalDateKey(currStart);
  const currEndKey = getLocalDateKey(refEnd);
  const prevStartKey = getLocalDateKey(prevStart);
  const prevEndKey = getLocalDateKey(prevEnd);

  const current: FocusScheduleTask[] = [];
  const previous: FocusScheduleTask[] = [];

  for (const t of tasks) {
    const dk = getTaskEvaluationDateKey(t);
    if (dk >= currStartKey && dk <= currEndKey) {
      current.push(t);
    } else if (dk >= prevStartKey && dk <= prevEndKey) {
      previous.push(t);
    }
  }

  return { current, previous };
}

export function computeEvaluasiStats(
  tasks: FocusScheduleTask[],
  period: EvaluasiPeriod,
  referenceDate: Date = new Date()
): EvaluasiStatsSummary {
  const { current, previous } = filterTasksByEvaluasiPeriod(tasks, period, referenceDate);

  const syncedTasks = current.filter((t) => Boolean(t.analytics_integration));
  const totalViews = syncedTasks.reduce(
    (sum, t) => sum + (t.analytics_integration?.metrics.views || 0),
    0
  );
  const totalClicks = syncedTasks.reduce(
    (sum, t) => sum + (t.analytics_integration?.metrics.conversion_clicks || 0),
    0
  );
  const avgEr =
    syncedTasks.length > 0
      ? syncedTasks.reduce(
          (sum, t) => sum + (t.analytics_integration?.metrics.engagement_rate || 0),
          0
        ) / syncedTasks.length
      : 0;
  const completedFocusCount = current.filter(
    (t) => t.focus_session_status === 'completed'
  ).length;

  const byPlatform: Record<FocusPlatformId, number> = {
    tiktok: 0,
    instagram: 0,
    youtube: 0,
  };
  syncedTasks.forEach((t) => {
    if (t.analytics_integration) {
      byPlatform[t.analytics_integration.platform] +=
        t.analytics_integration.metrics.views || 0;
    }
  });

  // Only compute previous-period comparisons when previous period actually has data
  const prevSynced = previous.filter((t) => Boolean(t.analytics_integration));
  const prevViews = prevSynced.reduce(
    (sum, t) => sum + (t.analytics_integration?.metrics.views || 0),
    0
  );
  const prevClicks = prevSynced.reduce(
    (sum, t) => sum + (t.analytics_integration?.metrics.conversion_clicks || 0),
    0
  );
  const prevAvgEr =
    prevSynced.length > 0
      ? prevSynced.reduce(
          (sum, t) => sum + (t.analytics_integration?.metrics.engagement_rate || 0),
          0
        ) / prevSynced.length
      : 0;
  const prevCompleted = previous.filter(
    (t) => t.focus_session_status === 'completed'
  ).length;

  const viewsDeltaPct =
    period !== 'all' && prevSynced.length > 0 && prevViews > 0
      ? Math.round(((totalViews - prevViews) / prevViews) * 100)
      : null;

  const erDeltaPoints =
    period !== 'all' && prevSynced.length > 0 && syncedTasks.length > 0
      ? Number((avgEr - prevAvgEr).toFixed(1))
      : null;

  const clicksDeltaPct =
    period !== 'all' && prevSynced.length > 0 && prevClicks > 0
      ? Math.round(((totalClicks - prevClicks) / prevClicks) * 100)
      : null;

  const sessionsDelta =
    period !== 'all' && prevCompleted > 0 ? completedFocusCount - prevCompleted : null;

  return {
    period,
    syncedCount: syncedTasks.length,
    totalViews,
    totalClicks,
    avgEr,
    completedFocusCount,
    byPlatform,
    viewsDeltaPct,
    erDeltaPoints,
    clicksDeltaPct,
    sessionsDelta,
  };
}

export function buildViewsLineSeries(
  tasks: FocusScheduleTask[],
  period: EvaluasiPeriod,
  referenceDate: Date = new Date()
): ViewsTrendPoint[] {
  const { current } = filterTasksByEvaluasiPeriod(tasks, period, referenceDate);
  const syncedTasks = current.filter((t) => Boolean(t.analytics_integration));
  if (syncedTasks.length === 0) return [];

  const viewsByDate = new Map<string, number>();
  for (const t of syncedTasks) {
    const dk = getTaskEvaluationDateKey(t);
    viewsByDate.set(
      dk,
      (viewsByDate.get(dk) || 0) + (t.analytics_integration?.metrics.views || 0)
    );
  }

  const formatShortDate = (dateKey: string): string => {
    const d = parseDateKeyLocal(dateKey);
    if (!d) return dateKey;
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
      }).format(d);
    } catch {
      return dateKey;
    }
  };

  if (period === 'all') {
    const sortedKeys = Array.from(viewsByDate.keys()).sort();
    return sortedKeys.map((dk) => ({
      dateKey: dk,
      label: formatIndoDateLabel(dk),
      shortLabel: formatShortDate(dk),
      views: viewsByDate.get(dk) || 0,
    }));
  }

  const days = period === '7d' ? 7 : 30;
  const refEnd = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  const points: ViewsTrendPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(refEnd);
    d.setDate(d.getDate() - i);
    const dk = getLocalDateKey(d);
    points.push({
      dateKey: dk,
      label: formatIndoDateLabel(dk),
      shortLabel: period === '7d' ? INDO_SHORT_DAYS[d.getDay()] : formatShortDate(dk),
      views: viewsByDate.get(dk) || 0,
    });
  }

  return points;
}

export function formatCompactMetricNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) {
    const jt = value / 1_000_000;
    return `${jt % 1 === 0 ? jt.toFixed(0) : jt.toFixed(1).replace('.', ',')} jt`;
  }
  if (value >= 1_000) {
    const rb = value / 1_000;
    return `${rb % 1 === 0 ? rb.toFixed(0) : rb.toFixed(1).replace('.', ',')} rb`;
  }
  return Math.round(value).toLocaleString('id-ID');
}

