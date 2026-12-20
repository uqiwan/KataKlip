/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type StepNavNumber = 1 | 2 | 3 | 4 | 5;
export type StepVisualState = 'completed' | 'active' | 'inactive';

export interface StepThemePalette {
  step: StepNavNumber;
  label: string;
  /** Light-mode RGBA fill at 20% opacity (80% transparent) */
  fillLight: string;
  /** Dark-mode RGBA fill at 22% opacity (78% transparent) */
  fillDark: string;
  /** Border stroke & raised badge color */
  borderColor: string;
  /** Subtle outer glow when active */
  glowColor: string;
  /** Raised number circle gradient/background */
  badgeGradient: string;
  /** Readable label/icon color classes */
  textClass: string;
  /** Arrow accent color class */
  arrowClass: string;
}

export const STEP_BUTTON_FILL_OPACITY = 0.2;
export const WORKFLOW_NAV_CONTAINER_OPACITY = 0.2;

/**
 * Connected Chevron Stepper palette:
 * - Active & Completed steps use dominant royal blue (`#2563EB` / `#0066FF`) for unified clarity.
 * - Upcoming steps use neutral slate/gray (`INACTIVE_STEP_THEME`).
 */
export const STEP_NAV_ITEMS: readonly StepThemePalette[] = [
  {
    step: 1,
    label: 'Ide/Produk',
    fillLight: 'rgba(37, 99, 235, 0.13)',
    fillDark: 'rgba(59, 130, 246, 0.24)',
    borderColor: '#3B82F6',
    glowColor: 'rgba(37, 99, 235, 0.28)',
    badgeGradient: 'linear-gradient(145deg, #3B82F6, #1D4ED8)',
    textClass: 'text-[#0B57D0] dark:text-sky-200',
    arrowClass: 'text-[#0F1E45] dark:text-sky-300',
  },
  {
    step: 2,
    label: 'Brief',
    fillLight: 'rgba(37, 99, 235, 0.13)',
    fillDark: 'rgba(59, 130, 246, 0.24)',
    borderColor: '#3B82F6',
    glowColor: 'rgba(37, 99, 235, 0.28)',
    badgeGradient: 'linear-gradient(145deg, #3B82F6, #1D4ED8)',
    textClass: 'text-[#0B57D0] dark:text-sky-200',
    arrowClass: 'text-[#0F1E45] dark:text-sky-300',
  },
  {
    step: 3,
    label: 'Skrip',
    fillLight: 'rgba(37, 99, 235, 0.13)',
    fillDark: 'rgba(59, 130, 246, 0.24)',
    borderColor: '#3B82F6',
    glowColor: 'rgba(37, 99, 235, 0.28)',
    badgeGradient: 'linear-gradient(145deg, #3B82F6, #1D4ED8)',
    textClass: 'text-[#0B57D0] dark:text-sky-200',
    arrowClass: 'text-[#0F1E45] dark:text-sky-300',
  },
  {
    step: 4,
    label: 'Suara',
    fillLight: 'rgba(37, 99, 235, 0.13)',
    fillDark: 'rgba(59, 130, 246, 0.24)',
    borderColor: '#3B82F6',
    glowColor: 'rgba(37, 99, 235, 0.28)',
    badgeGradient: 'linear-gradient(145deg, #3B82F6, #1D4ED8)',
    textClass: 'text-[#0B57D0] dark:text-sky-200',
    arrowClass: 'text-[#0F1E45] dark:text-sky-300',
  },
  {
    step: 5,
    label: 'Visual & Render',
    fillLight: 'rgba(37, 99, 235, 0.13)',
    fillDark: 'rgba(59, 130, 246, 0.24)',
    borderColor: '#3B82F6',
    glowColor: 'rgba(37, 99, 235, 0.28)',
    badgeGradient: 'linear-gradient(145deg, #3B82F6, #1D4ED8)',
    textClass: 'text-[#0B57D0] dark:text-sky-200',
    arrowClass: 'text-[#0F1E45] dark:text-sky-300',
  },
] as const;

export const COMPLETED_STEP_THEME = {
  fillLight: 'rgba(239, 246, 255, 0.92)',
  fillDark: 'rgba(30, 58, 138, 0.28)',
  borderColor: '#93C5FD',
  badgeBg: '#2563EB',
  textClass: 'text-[#1D4ED8] dark:text-sky-300',
  arrowClass: 'text-[#1D4ED8] dark:text-sky-300',
} as const;

export const INACTIVE_STEP_THEME = {
  fillLight: 'rgba(241, 245, 249, 0.65)',
  fillDark: 'rgba(39, 39, 42, 0.45)',
  borderColor: '#CBD5E1',
  borderColorDark: '#52525B',
  badgeGradient: 'linear-gradient(145deg, #94A3B8, #78849B)',
  textClass: 'text-slate-600 dark:text-zinc-400',
  arrowClass: 'text-slate-400 dark:text-zinc-500',
};

/**
 * Left-to-right progress visual rule:
 * - step < currentStep => 'completed' (blue checkmark, static)
 * - step === currentStep => 'active' (dominant royal blue, prominent number & label)
 * - step > currentStep => 'inactive' (neutral gray/slate)
 */
export function getStepVisualState(
  step: StepNavNumber,
  currentStep: StepNavNumber
): StepVisualState {
  if (step < currentStep) return 'completed';
  if (step === currentStep) return 'active';
  return 'inactive';
}

export function isStepAnimated(
  step: StepNavNumber,
  currentStep: StepNavNumber
): boolean {
  return getStepVisualState(step, currentStep) === 'active';
}

export type WorkflowStepClickOutcome = 'navigate' | 'stay' | 'blocked_locked';

export interface WorkflowStepClickInput {
  clickedStep: StepNavNumber;
  currentStep: StepNavNumber;
  maxUnlockedStep: StepNavNumber;
}

/**
 * Stepper satu jalur bersifat pasif: hanya penunjuk + navigasi.
 * - Tahap yang sudah tercapai (<= maxUnlockedStep): klik = pindah layar saja.
 * - Tahap aktif: klik = tidak melakukan apa-apa ('stay').
 * - Tahap terkunci (> maxUnlockedStep): 'blocked_locked' — pemanggil boleh
 *   memberi umpan balik validasi/toast, tetapi TIDAK menjalankan aksi
 *   generate/render/resync tersembunyi. Kemajuan tahap hanya lewat CTA
 *   primer di dalam layar tahap aktif.
 * Nomor tahap tidak berubah dari skema lama (1..5) sehingga state proyek
 * tersimpan tetap terbaca; yang berubah hanya label & semantik klik.
 * Pemetaan label: 1 Ide/Produk, 2 Brief, 3 Skrip, 4 Suara, 5 Visual & Render.
 */
export function resolveWorkflowStepClick(
  input: WorkflowStepClickInput
): WorkflowStepClickOutcome {
  const { clickedStep, currentStep, maxUnlockedStep } = input;

  if (clickedStep === currentStep) return 'stay';
  if (clickedStep <= maxUnlockedStep) return 'navigate';
  return 'blocked_locked';
}

/** Tahap sudah tercapai/terbuka untuk navigasi stepper. */
export function isWorkflowStepUnlocked(
  step: StepNavNumber,
  maxUnlockedStep: StepNavNumber
): boolean {
  return step <= maxUnlockedStep;
}

/**
 * Semua tombol stepper dapat diklik: tahap terkunci tetap menerima klik
 * agar pemanggil bisa menampilkan umpan balik validasi (toast), tanpa
 * menjalankan aksi apa pun.
 */
export function isWorkflowStepClickable(
  _step: StepNavNumber,
  _currentStep: StepNavNumber,
  _maxUnlockedStep: StepNavNumber
): boolean {
  return true;
}

export type ClipCutSubStage = 'setup' | 'results' | 'editor';
export type ClipCutLegacyStep = 'setup' | 'results' | 'express' | 'bank' | 'videos' | 'editor';

/**
 * Label sub-tahap tahap Visual & Render. Sub-tahap hasil ('results') adalah
 * tujuan akhir alur, jadi labelnya selalu memuat kata "Selesai" — termasuk
 * label ringkas untuk layar sempit — agar terbaca sebagai tahap selesai,
 * bukan sekadar daftar render. Nilai sub-tahap tersimpan tidak berubah
 * ('setup' | 'results' | 'editor'), sehingga state proyek lama tetap terbaca.
 */
export function getClipCutSubStageLabel(
  stage: ClipCutSubStage,
  opts?: { compact?: boolean; readyCount?: number }
): string {
  const compact = Boolean(opts?.compact);
  const readyCount = Math.max(0, Math.floor(opts?.readyCount || 0));
  switch (stage) {
    case 'results': {
      const base = compact ? 'Selesai · Hasil' : 'Selesai · Hasil & Render';
      return readyCount > 0 ? `${base} (${readyCount})` : base;
    }
    case 'editor':
      return compact ? 'Edit Manual' : 'Edit Manual Video';
    case 'setup':
    default:
      return compact ? 'Siapkan Video' : 'Visual · Siapkan Video';
  }
}

/**
 * Normalizes legacy 4-tab ClipCut step identifiers ('express', 'bank', 'videos', 'editor')
 * into the unified 3-sub-stage Step 5 navigation ('setup' | 'results' | 'editor').
 */
export function normalizeClipCutSubStage(
  step?: ClipCutLegacyStep | null,
  hasVideoId = false
): ClipCutSubStage {
  if (step === 'editor') return 'editor';
  if (step === 'videos' || step === 'results') return 'results';
  if (step === 'setup' || step === 'express' || step === 'bank') return 'setup';
  return hasVideoId ? 'editor' : 'setup';
}

export interface ClipCutSmartLandingInput {
  explicitStep?: ClipCutLegacyStep | null;
  videoId?: string | null;
  hasActiveQueueJobs: boolean;
  videosCount: number;
  renderableVideosCount?: number;
  availableVoCount: number;
  hasCompletedOutputs?: boolean;
}

/**
 * Determines which sub-stage (5.1 Setup, 5.2 Antrean & Hasil, or 5.3 Edit Manual)
 * should open first when entering Step 5 for a campaign:
 * - Explicit videoId always lands in 5.3 ('editor').
 * - Explicit 'videos' / 'results' lands in 5.2 ('results').
 * - Explicit 'setup' / 'express' / 'bank' lands in 5.1 ('setup', Masukkan Footage).
 * - Otherwise auto-lands in 5.2 ('results') when the campaign has completed outputs,
 *   active/queued renders, or when all available VOs have already been assembled into renderable videos; else 5.1 ('setup').
 */
export function resolveClipCutSmartLandingStage(
  input: ClipCutSmartLandingInput
): ClipCutSubStage {
  if (input.videoId) return 'editor';
  if (input.explicitStep === 'videos' || input.explicitStep === 'results') return 'results';
  if (
    input.explicitStep === 'setup' ||
    input.explicitStep === 'express' ||
    input.explicitStep === 'bank'
  ) {
    return 'setup';
  }
  if (input.hasActiveQueueJobs || input.hasCompletedOutputs) return 'results';
  const effectiveResultsCount = input.renderableVideosCount ?? input.videosCount;
  if (effectiveResultsCount > 0 && input.availableVoCount === 0) return 'results';
  return 'setup';
}

export interface ClipCutStageAvailability {
  setup: boolean;
  results: boolean;
  editor: boolean;
  effectiveStage: ClipCutSubStage;
}

/**
 * Enforces sequential progressive disclosure inside Step 5 (Visual & Render):
 * - Stage 1 ('setup') is always unlocked so users can add/manage footage.
 * - Stage 2 ('results') is locked until at least 1 renderable video (with paired footage)
 *   is assembled or an active render job exists.
 * - Stage 3 ('editor') is optional and only unlocked when at least 1 renderable video exists
 *   AND a video is selected/active.
 *   Never renders an empty Stage 2 or Stage 3 screen before Stage 1 produces footage-paired videos.
 */
export function resolveClipCutStageAvailability(params: {
  requestedStage: ClipCutSubStage;
  videosCount: number;
  renderableVideosCount?: number;
  hasActiveQueueJobs: boolean;
  hasActiveVideo: boolean;
}): ClipCutStageAvailability {
  const effectiveResultsCount = params.renderableVideosCount ?? params.videosCount;
  const canOpenResults = effectiveResultsCount > 0 || params.hasActiveQueueJobs;
  const canOpenEditor = effectiveResultsCount > 0 && params.hasActiveVideo;

  let effectiveStage: ClipCutSubStage = params.requestedStage;
  if (effectiveStage === 'editor' && !canOpenEditor) {
    effectiveStage = canOpenResults ? 'results' : 'setup';
  }
  if (effectiveStage === 'results' && !canOpenResults) {
    effectiveStage = 'setup';
  }

  return {
    setup: true,
    results: canOpenResults,
    editor: canOpenEditor,
    effectiveStage,
  };
}


