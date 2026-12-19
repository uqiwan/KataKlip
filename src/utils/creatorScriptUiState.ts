/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CreatorBrief,
  CreatorDurationPreset,
  CreatorOutputFormatMode,
  CreatorPlatform,
  CreatorScriptSettings,
  CreatorStructureKind,
} from '../types/creator.ts';
import {
  calculateCreatorWordTargets,
  createDefaultCreatorScriptSettings,
  formatDurationLabel,
} from './creatorHelpers.ts';
import { recommendCreatorScriptSettings } from './creatorScriptPresets.ts';

export type CreatorScriptUiMode = 'simple' | 'advanced';
export type CreatorScriptStudioTab = 'foundation' | 'content' | 'voice';
export type CreatorAdvancedSectionId = 1 | 2 | 3 | 4;
export type CreatorResetSectionKey =
  | 'foundation'
  | 'hookAndRetention'
  | 'voiceAndCharacter'
  | 'productionSupport';

export const CREATOR_SCRIPT_MODE_STORAGE_KEY = 'gagaswara_creator_script_mode';

export function loadSavedScriptUiMode(): CreatorScriptUiMode {
  try {
    if (typeof localStorage === 'undefined') return 'simple';
    const raw = localStorage.getItem(CREATOR_SCRIPT_MODE_STORAGE_KEY);
    return raw === 'advanced' ? 'advanced' : 'simple';
  } catch {
    return 'simple';
  }
}

export function saveScriptUiMode(mode: CreatorScriptUiMode): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CREATOR_SCRIPT_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors safely
  }
}

export interface QuickPresetChipTemplate {
  id: string;
  label: string;
  apply: (current: CreatorScriptSettings, brief?: CreatorBrief | null) => CreatorScriptSettings;
  matches: (settings: CreatorScriptSettings) => boolean;
}

export const QUICK_SCRIPT_PRESETS: QuickPresetChipTemplate[] = [
  {
    id: 'quick-edukasi-yt-8m',
    label: 'Edukasi YouTube 8m',
    apply: (current, brief) => {
      const rec = recommendCreatorScriptSettings({
        primaryGoal: 'Edukasi',
        platform: 'YouTube',
        currentSettings: current,
        brief,
      }).recommendedSettings;
      return {
        ...rec,
        foundation: {
          ...rec.foundation,
          durationPreset: 480,
          customDurationSeconds: 480,
          orientation: 'Orientasi horizontal',
        },
      };
    },
    matches: (s) =>
      s.foundation.primaryGoal === 'Edukasi' &&
      s.foundation.platform === 'YouTube' &&
      s.foundation.durationPreset === 480,
  },
  {
    id: 'quick-tiktok-1m',
    label: 'TikTok 1 menit',
    apply: (current, brief) => {
      const rec = recommendCreatorScriptSettings({
        primaryGoal: 'Edukasi',
        platform: 'TikTok',
        currentSettings: current,
        brief,
      }).recommendedSettings;
      return {
        ...rec,
        foundation: {
          ...rec.foundation,
          durationPreset: 60,
          customDurationSeconds: 60,
          orientation: 'Orientasi vertikal',
        },
      };
    },
    matches: (s) =>
      s.foundation.platform === 'TikTok' &&
      s.foundation.durationPreset === 60 &&
      s.foundation.orientation === 'Orientasi vertikal',
  },
  {
    id: 'quick-reels-story-3m',
    label: 'Reels Storytelling 3m',
    apply: (current, brief) => {
      const rec = recommendCreatorScriptSettings({
        primaryGoal: 'Storytelling',
        platform: 'Instagram Reels',
        currentSettings: current,
        brief,
      }).recommendedSettings;
      return {
        ...rec,
        foundation: {
          ...rec.foundation,
          durationPreset: 180,
          customDurationSeconds: 180,
          orientation: 'Orientasi vertikal',
        },
      };
    },
    matches: (s) =>
      s.foundation.primaryGoal === 'Storytelling' &&
      s.foundation.platform === 'Instagram Reels' &&
      s.foundation.durationPreset === 180,
  },
  {
    id: 'quick-review-3m',
    label: 'Review Produk 3m',
    apply: (current, brief) => {
      const rec = recommendCreatorScriptSettings({
        primaryGoal: 'Review',
        platform: 'TikTok',
        currentSettings: current,
        brief,
      }).recommendedSettings;
      return {
        ...rec,
        foundation: {
          ...rec.foundation,
          durationPreset: 180,
          customDurationSeconds: 180,
        },
      };
    },
    matches: (s) =>
      s.foundation.primaryGoal === 'Review' &&
      s.foundation.durationPreset === 180,
  },
];

export interface SimplePlatformChip {
  key: 'YouTube' | 'TikTok' | 'Instagram Reels' | 'other';
  label: string;
}

export const SIMPLE_PLATFORM_CHIPS: SimplePlatformChip[] = [
  { key: 'YouTube', label: 'YouTube' },
  { key: 'TikTok', label: 'TikTok' },
  { key: 'Instagram Reels', label: 'Reels' },
  { key: 'other', label: 'Lainnya' },
];

export const OTHER_PLATFORMS: CreatorPlatform[] = [
  'YouTube Shorts',
  'Facebook',
  'Podcast',
  'Platform lainnya',
];

export function isOtherPlatform(platform: CreatorPlatform): boolean {
  return (
    platform !== 'YouTube' &&
    platform !== 'TikTok' &&
    platform !== 'Instagram Reels'
  );
}

export type QuickDurationKey = '3m' | '5m' | '8m' | '10m' | 'other';

export const SIMPLE_DURATION_CHIPS: Array<{ key: QuickDurationKey; label: string }> = [
  { key: '3m', label: '3m' },
  { key: '5m', label: '5m' },
  { key: '8m', label: '8m' },
  { key: '10m', label: '10m' },
  { key: 'other', label: 'Lainnya' },
];

export function resolveActiveQuickDurationKey(
  durationPreset: CreatorDurationPreset,
  customDurationSeconds: number
): QuickDurationKey {
  if (durationPreset === 180) return '3m';
  if (
    durationPreset === 300 ||
    (durationPreset === 'custom' && Math.round(Number(customDurationSeconds)) === 300)
  ) {
    return '5m';
  }
  if (durationPreset === 480) return '8m';
  if (durationPreset === 600) return '10m';
  return 'other';
}

export function applyQuickDurationKey(key: Exclude<QuickDurationKey, 'other'>): {
  durationPreset: CreatorDurationPreset;
  customDurationSeconds: number;
} {
  switch (key) {
    case '3m':
      return { durationPreset: 180, customDurationSeconds: 180 };
    case '5m':
      // Preserves CREATOR_DURATION_OPTIONS compatibility (300s is stored cleanly as custom 300)
      return { durationPreset: 'custom', customDurationSeconds: 300 };
    case '8m':
      return { durationPreset: 480, customDurationSeconds: 480 };
    case '10m':
      return { durationPreset: 600, customDurationSeconds: 600 };
  }
}

export function formatCompactDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) return `${safe} dtk`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${mins} mnt` : `${mins}m ${rem}d`;
}

export type AdaptiveDurationKey = '30s' | '60s' | '90s' | '3m' | '5m' | '8m' | '10m' | 'other';

export interface AdaptiveDurationChip {
  key: AdaptiveDurationKey;
  label: string;
}

const SHORT_FORM_PLATFORMS = new Set<CreatorPlatform>([
  'TikTok',
  'Instagram Reels',
  'YouTube Shorts',
]);

export function isShortFormPlatform(platform: CreatorPlatform): boolean {
  return SHORT_FORM_PLATFORMS.has(platform);
}

export function getAdaptiveDurationChips(platform: CreatorPlatform): AdaptiveDurationChip[] {
  if (isShortFormPlatform(platform)) {
    return [
      { key: '30s', label: '30 dtk' },
      { key: '60s', label: '60 dtk' },
      { key: '90s', label: '90 dtk' },
      { key: '3m', label: '3 mnt' },
      { key: 'other', label: 'Custom' },
    ];
  }
  return [
    { key: '3m', label: '3 mnt' },
    { key: '5m', label: '5 mnt' },
    { key: '8m', label: '8 mnt' },
    { key: '10m', label: '10 mnt' },
    { key: 'other', label: 'Custom' },
  ];
}

export function resolveAdaptiveDurationKey(
  platform: CreatorPlatform,
  durationPreset: CreatorDurationPreset,
  customDurationSeconds: number
): AdaptiveDurationKey {
  const effectiveSec =
    durationPreset === 'custom'
      ? Math.round(Number(customDurationSeconds) || 0)
      : Number(durationPreset);

  if (isShortFormPlatform(platform)) {
    if (effectiveSec === 30) return '30s';
    if (effectiveSec === 60) return '60s';
    if (effectiveSec === 90) return '90s';
    if (effectiveSec === 180) return '3m';
    return 'other';
  }

  if (effectiveSec === 180) return '3m';
  if (effectiveSec === 300) return '5m';
  if (effectiveSec === 480) return '8m';
  if (effectiveSec === 600) return '10m';
  return 'other';
}

export function applyAdaptiveDurationKey(
  key: Exclude<AdaptiveDurationKey, 'other'>
): {
  durationPreset: CreatorDurationPreset;
  customDurationSeconds: number;
} {
  switch (key) {
    case '30s':
      return { durationPreset: 30, customDurationSeconds: 30 };
    case '60s':
      return { durationPreset: 60, customDurationSeconds: 60 };
    case '90s':
      return { durationPreset: 'custom', customDurationSeconds: 90 };
    case '3m':
      return { durationPreset: 180, customDurationSeconds: 180 };
    case '5m':
      return { durationPreset: 'custom', customDurationSeconds: 300 };
    case '8m':
      return { durationPreset: 480, customDurationSeconds: 480 };
    case '10m':
      return { durationPreset: 600, customDurationSeconds: 600 };
  }
}

export const STRUCTURE_HINTS: Record<CreatorStructureKind, string> = {
  'Problem–Solution': 'Buka dengan masalah audiens, bahas akar penyebab, lalu tutup dengan solusi praktis.',
  Storytelling: 'Bangun situasi awal, konflik atau titik balik, lalu pelajaran utama yang membekas.',
  Listicle: 'Rangkum gagasan ke dalam poin-poin bernomor yang cepat dipindai dan mudah diingat.',
  'Tutorial langkah demi langkah': 'Pandu audiens secara berurutan dari persiapan hingga hasil akhir yang bisa ditiru.',
  'Before–After': 'Kontraskan kondisi sebelum dan sesudah penerapan agar perubahan terasa nyata.',
  'Myth–Fact': 'Patahkan anggapan keliru yang populer, lalu luruskan dengan fakta atau konteks tepat.',
  'Case Study': 'Bedah satu kasus nyata secara mendalam lengkap dengan alasan dan pelajaran kuncinya.',
  Analisis: 'Urai topik dari berbagai sudut secara objektif sebelum menarik kesimpulan utama.',
  Dokumenter: 'Sajikan alur kronologis atau investigatif berbasis konteks, fakta, dan kutipan kuat.',
  Review: 'Ulas pengalaman pemakaian, kelebihan, kekurangan, serta siapa yang paling cocok.',
  'Struktur bebas': 'Bebas menyesuaikan alur narasi paling alami berdasarkan poin dari Racik Brief.',
};

export interface CreatorDirectiveChip {
  id: string;
  label: string;
  instruction: string;
}

export const CREATOR_DIRECTIVE_CHIPS: readonly CreatorDirectiveChip[] = [
  {
    id: 'short-punchy',
    label: '+ Kalimat pendek',
    instruction: 'Gunakan kalimat pendek yang padat dan enak diucapkan dalam satu tarikan napas.',
  },
  {
    id: 'daily-examples',
    label: '+ Contoh sehari-hari',
    instruction: 'Sertakan contoh atau analogi kehidupan sehari-hari agar mudah dipahami.',
  },
  {
    id: 'no-jargon',
    label: '+ Hindari istilah rumit',
    instruction: 'Gunakan bahasa sederhana dan jelaskan langsung bila ada istilah teknis.',
  },
  {
    id: 'straight-to-point',
    label: '+ Langsung ke inti',
    instruction: 'Hindari basa-basi pembuka dan langsung masuk ke inti bahasan setelah hook.',
  },
] as const;

export function appendCreatorDirective(current: string, addition: string): string {
  const trimmed = current.trim();
  const cleanAddition = addition.trim();
  if (!cleanAddition) return current;
  if (!trimmed) return cleanAddition;
  if (trimmed.toLowerCase().includes(cleanAddition.toLowerCase())) {
    return current;
  }
  return `${current.replace(/\s+$/, '')} ${cleanAddition}`;
}

export interface SectionProgressInfo {
  filled: number;
  total: number;
  optionalFilled: number;
}

function isNonEmpty(val: string | undefined | null): boolean {
  return Boolean(val && val.trim().length > 0);
}

export function computeSectionProgress(settings: CreatorScriptSettings): Record<
  CreatorAdvancedSectionId,
  SectionProgressInfo
> {
  const f = settings.foundation;
  const h = settings.hookAndRetention;
  const v = settings.voiceAndCharacter;
  const p = settings.productionSupport;

  // 01. Fondasi (12 items total)
  const foundationCore = [
    isNonEmpty(f.primaryGoal),
    isNonEmpty(f.platform),
    Boolean(f.durationPreset),
    isNonEmpty(h.structure),
    isNonEmpty(f.expectedViewerAction),
  ];
  const foundationOptional = [
    isNonEmpty(f.format),
    isNonEmpty(f.orientation),
    Boolean(f.wpmPreset),
    typeof f.speakingRatio === 'number',
    isNonEmpty(f.targetAudience),
    isNonEmpty(f.audienceCharacteristics),
    f.secondaryGoals.length > 0 || f.successMetrics.length > 0,
  ];

  // 02. Hook & Retensi (12 items total)
  const hookCore = [
    isNonEmpty(h.hookType),
    h.hookDurationSeconds > 0,
    isNonEmpty(h.hookIntensity),
    isNonEmpty(h.ctaType),
    isNonEmpty(h.ctaPosition),
  ];
  const hookOptional = [
    h.segmentCount > 0,
    isNonEmpty(h.payoffPlacement),
    h.useOpenLoop || h.useCuriosityGap || h.repeatKeyPoints,
    isNonEmpty(h.retentionTriggers),
    isNonEmpty(h.midVideoQuestion),
    isNonEmpty(h.ctaStyle),
    isNonEmpty(h.ctaFirmness),
  ];

  // 03. Gaya Bahasa (11 items total)
  const voiceCore = [
    v.tones.length > 0,
    isNonEmpty(v.formality),
    isNonEmpty(v.pov),
  ];
  const voiceOptional = [
    isNonEmpty(v.slangUsage),
    isNonEmpty(v.technicalTerms),
    isNonEmpty(v.sentenceLength),
    isNonEmpty(v.narratorMode),
    isNonEmpty(v.creatorPersona),
    isNonEmpty(v.signaturePhrases),
    isNonEmpty(v.sampleOldScript),
    isNonEmpty(v.avoidWords) || isNonEmpty(v.specialInstructions),
  ];

  // 04. Produksi (6 items total)
  const visualCount = [
    p.includeBRoll,
    p.includeOverlayText,
    p.includeVisualCues,
    p.includeExpressionCues,
    p.includeMovementCues,
    p.includeSceneBreakdown,
  ].filter(Boolean).length;

  const audioCount = [
    p.includeSfx,
    p.includeBgm,
    p.includePauseMarkers,
    p.includeIntonationEmphasis,
  ].filter(Boolean).length;

  const prodCore = [isNonEmpty(p.outputMode)];
  const prodOptional = [
    visualCount > 0,
    audioCount > 0,
    p.sponsorEnabled,
    p.seoEnabled,
    isNonEmpty(p.citationStyle) && (isNonEmpty(p.factsToVerify) || p.markUnverifiedClaims),
  ];

  const countTrue = (arr: boolean[]) => arr.filter(Boolean).length;

  return {
    1: {
      filled: countTrue(foundationCore) + countTrue(foundationOptional),
      total: foundationCore.length + foundationOptional.length,
      optionalFilled: countTrue(foundationOptional),
    },
    2: {
      filled: countTrue(hookCore) + countTrue(hookOptional),
      total: hookCore.length + hookOptional.length,
      optionalFilled: countTrue(hookOptional),
    },
    3: {
      filled: countTrue(voiceCore) + countTrue(voiceOptional),
      total: voiceCore.length + voiceOptional.length,
      optionalFilled: countTrue(voiceOptional),
    },
    4: {
      filled: countTrue(prodCore) + countTrue(prodOptional),
      total: prodCore.length + prodOptional.length,
      optionalFilled: countTrue(prodOptional),
    },
  };
}

export function resetCreatorScriptSection(
  settings: CreatorScriptSettings,
  sectionKey: CreatorResetSectionKey
): CreatorScriptSettings {
  const defaults = createDefaultCreatorScriptSettings();
  if (sectionKey === 'foundation') {
    return {
      ...settings,
      foundation: { ...defaults.foundation },
      hookAndRetention: {
        ...settings.hookAndRetention,
        structure: defaults.hookAndRetention.structure,
      },
    };
  }
  if (sectionKey === 'hookAndRetention') {
    return {
      ...settings,
      hookAndRetention: {
        ...defaults.hookAndRetention,
        // Preserve structure because Struktur Skrip is edited under Fondasi
        structure: settings.hookAndRetention.structure,
      },
    };
  }
  if (sectionKey === 'voiceAndCharacter') {
    return {
      ...settings,
      voiceAndCharacter: { ...defaults.voiceAndCharacter },
    };
  }
  return {
    ...settings,
    productionSupport: { ...defaults.productionSupport },
  };
}

export interface CreatorScriptModifiedMap {
  foundation: Record<string, boolean>;
  hookAndRetention: Record<string, boolean>;
  voiceAndCharacter: Record<string, boolean>;
  productionSupport: Record<string, boolean>;
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, idx) => v === b[idx]);
}

export function computeModifiedFieldsMap(
  settings: CreatorScriptSettings
): CreatorScriptModifiedMap {
  const d = createDefaultCreatorScriptSettings();
  const f = settings.foundation;
  const h = settings.hookAndRetention;
  const v = settings.voiceAndCharacter;
  const p = settings.productionSupport;

  return {
    foundation: {
      primaryGoal: f.primaryGoal !== d.foundation.primaryGoal,
      platform: f.platform !== d.foundation.platform,
      durationPreset:
        f.durationPreset !== d.foundation.durationPreset ||
        (f.durationPreset === 'custom' &&
          f.customDurationSeconds !== d.foundation.customDurationSeconds),
      format: f.format !== d.foundation.format,
      orientation: f.orientation !== d.foundation.orientation,
      wpmPreset:
        f.wpmPreset !== d.foundation.wpmPreset ||
        (f.wpmPreset === 'custom' && f.customWpm !== d.foundation.customWpm),
      speakingRatio: Math.abs(f.speakingRatio - d.foundation.speakingRatio) > 0.001,
      expectedViewerAction:
        f.expectedViewerAction.trim() !== d.foundation.expectedViewerAction.trim(),
      targetAudience: (f.targetAudience || '').trim() !== '',
      audienceCharacteristics: (f.audienceCharacteristics || '').trim() !== '',
      secondaryGoals: !sameStringArray(f.secondaryGoals, d.foundation.secondaryGoals),
      successMetrics: !sameStringArray(f.successMetrics, d.foundation.successMetrics),
    },
    hookAndRetention: {
      structure: h.structure !== d.hookAndRetention.structure,
      hookType: h.hookType !== d.hookAndRetention.hookType,
      hookDurationSeconds: h.hookDurationSeconds !== d.hookAndRetention.hookDurationSeconds,
      hookIntensity: h.hookIntensity !== d.hookAndRetention.hookIntensity,
      segmentCount: h.segmentCount !== d.hookAndRetention.segmentCount,
      payoffPlacement: h.payoffPlacement !== d.hookAndRetention.payoffPlacement,
      useOpenLoop: h.useOpenLoop !== d.hookAndRetention.useOpenLoop,
      useCuriosityGap: h.useCuriosityGap !== d.hookAndRetention.useCuriosityGap,
      repeatKeyPoints: h.repeatKeyPoints !== d.hookAndRetention.repeatKeyPoints,
      retentionTriggers:
        h.retentionTriggers.trim() !== d.hookAndRetention.retentionTriggers.trim(),
      midVideoQuestion: h.midVideoQuestion.trim() !== '',
      ctaType: h.ctaType !== d.hookAndRetention.ctaType,
      ctaPosition: h.ctaPosition !== d.hookAndRetention.ctaPosition,
      ctaStyle: h.ctaStyle !== d.hookAndRetention.ctaStyle,
      ctaFirmness: h.ctaFirmness !== d.hookAndRetention.ctaFirmness,
      customCtaText: h.customCtaText.trim() !== '',
    },
    voiceAndCharacter: {
      tones: !sameStringArray(v.tones, d.voiceAndCharacter.tones),
      formality: v.formality !== d.voiceAndCharacter.formality,
      pov: v.pov !== d.voiceAndCharacter.pov,
      slangUsage: v.slangUsage !== d.voiceAndCharacter.slangUsage,
      technicalTerms: v.technicalTerms !== d.voiceAndCharacter.technicalTerms,
      sentenceLength: v.sentenceLength !== d.voiceAndCharacter.sentenceLength,
      narratorMode: v.narratorMode !== d.voiceAndCharacter.narratorMode,
      creatorPersona: v.creatorPersona.trim() !== d.voiceAndCharacter.creatorPersona.trim(),
      signaturePhrases: v.signaturePhrases.trim() !== '',
      sampleOldScript: v.sampleOldScript.trim() !== '',
      avoidWords: v.avoidWords.trim() !== '',
      specialInstructions: v.specialInstructions.trim() !== '',
    },
    productionSupport: {
      outputMode:
        p.autoOutputMode !== d.productionSupport.autoOutputMode ||
        p.outputMode !== d.productionSupport.outputMode,
      visual:
        p.includeBRoll !== d.productionSupport.includeBRoll ||
        p.includeOverlayText !== d.productionSupport.includeOverlayText ||
        p.includeVisualCues !== d.productionSupport.includeVisualCues ||
        p.includeExpressionCues !== d.productionSupport.includeExpressionCues ||
        p.includeMovementCues !== d.productionSupport.includeMovementCues ||
        p.includeSceneBreakdown !== d.productionSupport.includeSceneBreakdown,
      audio:
        p.includeSfx !== d.productionSupport.includeSfx ||
        p.includeBgm !== d.productionSupport.includeBgm ||
        p.includePauseMarkers !== d.productionSupport.includePauseMarkers ||
        p.includeIntonationEmphasis !== d.productionSupport.includeIntonationEmphasis,
      sponsorEnabled: p.sponsorEnabled !== d.productionSupport.sponsorEnabled,
      seoEnabled: p.seoEnabled !== d.productionSupport.seoEnabled,
      accuracy:
        p.citationStyle !== d.productionSupport.citationStyle ||
        p.factsToVerify.trim() !== '' ||
        p.markUnverifiedClaims !== d.productionSupport.markUnverifiedClaims,
    },
  };
}

export interface CreatorScriptCombinationWarning {
  id: string;
  message: string;
  targetSection: CreatorAdvancedSectionId;
  openOptional?: boolean;
  targetFieldId: string;
}

export function evaluateCreatorScriptWarnings(
  settings: CreatorScriptSettings
): CreatorScriptCombinationWarning[] {
  const warnings: CreatorScriptCombinationWarning[] = [];
  const targets = calculateCreatorWordTargets(settings.foundation);
  const totalSec = targets.targetDurationSeconds;
  const hookSec = settings.hookAndRetention.hookDurationSeconds;
  const segments = Math.max(1, settings.hookAndRetention.segmentCount);
  const wordsPerSegment = Math.round(targets.estimatedWords / segments);

  // 1. Hook duration takes up too much of total duration
  if (hookSec / Math.max(1, totalSec) >= 0.25) {
    warnings.push({
      id: 'hook-too-long',
      message: `Durasi hook (${hookSec} detik) cukup panjang untuk video ${formatCompactDuration(
        totalSec
      )}. Disarankan 3–5 detik agar penonton cepat masuk ke inti bahasan.`,
      targetSection: 2,
      openOptional: false,
      targetFieldId: 'field-hook-duration',
    });
  }

  // 2. Too many segments for short video
  if (wordsPerSegment < 22 && segments > 3) {
    warnings.push({
      id: 'too-many-segments',
      message: `${segments} segmen pada durasi ${formatCompactDuration(
        totalSec
      )} menghasilkan rata-rata ~${wordsPerSegment} kata per segmen. Pertimbangkan mengurangi segmen agar alur terasa utuh.`,
      targetSection: 2,
      openOptional: true,
      targetFieldId: 'field-segment-count',
    });
  }

  // 3. Long video with Podcast/Audio platform & visual cues still active
  if (
    settings.foundation.platform === 'Podcast' &&
    settings.foundation.orientation !== 'Format audio saja' &&
    settings.productionSupport.outputMode === 'full_storyboard'
  ) {
    warnings.push({
      id: 'podcast-storyboard-mismatch',
      message:
        'Platform Podcast dipilih dengan Storyboard lengkap. Pertimbangkan Orientasi "Format audio saja" atau Output "Narasi saja".',
      targetSection: 4,
      openOptional: false,
      targetFieldId: 'field-output-mode',
    });
  }

  // 4. Short vertical platform set to horizontal orientation
  if (
    (settings.foundation.platform === 'TikTok' ||
      settings.foundation.platform === 'Instagram Reels' ||
      settings.foundation.platform === 'YouTube Shorts') &&
    settings.foundation.orientation === 'Orientasi horizontal'
  ) {
    warnings.push({
      id: 'short-vertical-horizontal-mismatch',
      message: `${settings.foundation.platform} umumnya tampil optimal dengan orientasi Vertikal (9:16).`,
      targetSection: 1,
      openOptional: true,
      targetFieldId: 'field-orientation',
    });
  }

  return warnings;
}

export interface ConfigSummaryJumpChip {
  id: string;
  label: string;
  section: CreatorAdvancedSectionId;
  openOptional?: boolean;
  simpleFieldId?: string;
  advancedFieldId: string;
}

export function buildConfigSummaryChips(
  settings: CreatorScriptSettings
): ConfigSummaryJumpChip[] {
  const targets = calculateCreatorWordTargets(settings.foundation);
  const f = settings.foundation;
  const h = settings.hookAndRetention;
  const v = settings.voiceAndCharacter;

  return [
    {
      id: 'chip-goal',
      label: f.primaryGoal,
      section: 1,
      simpleFieldId: 'simple-field-primary-goal',
      advancedFieldId: 'adv-field-primary-goal',
    },
    {
      id: 'chip-platform',
      label: f.platform === 'Instagram Reels' ? 'Reels' : f.platform,
      section: 1,
      simpleFieldId: 'simple-field-platform',
      advancedFieldId: 'adv-field-platform',
    },
    {
      id: 'chip-duration',
      label: formatCompactDuration(targets.targetDurationSeconds),
      section: 1,
      simpleFieldId: 'simple-field-duration',
      advancedFieldId: 'adv-field-duration',
    },
    {
      id: 'chip-structure',
      label: h.structure,
      section: 1,
      simpleFieldId: 'simple-field-structure',
      advancedFieldId: 'adv-field-structure',
    },
    {
      id: 'chip-tone',
      label: v.tones.slice(0, 2).join(' · ') || 'Natural',
      section: 3,
      simpleFieldId: 'simple-field-tones',
      advancedFieldId: 'adv-field-tones',
    },
    {
      id: 'chip-hook',
      label: `Hook: ${h.hookType}`,
      section: 2,
      simpleFieldId: 'simple-field-hook-type',
      advancedFieldId: 'adv-field-hook-type',
    },
    {
      id: 'chip-cta',
      label:
        h.ctaPosition === 'Tanpa CTA'
          ? 'Tanpa CTA'
          : `CTA: ${h.ctaType === 'CTA custom' ? h.customCtaText || 'Custom' : h.ctaType}`,
      section: 2,
      simpleFieldId: 'simple-field-extra',
      advancedFieldId: 'adv-field-cta-type',
    },
  ];
}

export interface GlossaryEntry {
  key: 'open_loop' | 'curiosity_gap' | 'payoff' | 'retensi' | 'sticky_info';
  term: string;
  description: string;
}

export const SCRIPT_GLOSSARY: Record<GlossaryEntry['key'], GlossaryEntry> = {
  open_loop: {
    key: 'open_loop',
    term: 'Open Loop',
    description:
      'Menaruh pertanyaan atau janji jawaban di awal skrip lalu baru menuntaskannya di akhir agar penonton bertahan sampai selesai.',
  },
  curiosity_gap: {
    key: 'curiosity_gap',
    term: 'Curiosity Gap',
    description:
      'Celah rasa ingin tahu antara apa yang sudah diketahui penonton dan fakta penting yang ingin mereka temukan.',
  },
  payoff: {
    key: 'payoff',
    term: 'Kapan inti jawaban disampaikan (Payoff)',
    description:
      'Momen utama saat solusi atau inti jawaban yang dijanjikan di hook diberikan secara tuntas kepada penonton.',
  },
  retensi: {
    key: 'retensi',
    term: 'Retensi Penonton',
    description:
      'Teknik menjaga perhatian penonton lewat transisi, pertanyaan singkat, atau pergantian fokus agar tidak melewati video.',
  },
  sticky_info: {
    key: 'sticky_info',
    term: 'Skrip Final Utuh',
    description:
      'AI menyusun 1 skrip final yang siap dibaca sesuai durasi target, kecepatan bicara, dan seluruh pengaturan Anda.',
  },
};

export function formatEstimateSummaryBar(settings: CreatorScriptSettings): {
  shortDuration: string;
  fullDuration: string;
  speakingDuration: string;
  estimatedWords: number;
  minWords: number;
  maxWords: number;
  wpm: number;
  summaryLine: string;
  stickyLine: string;
} {
  const targets = calculateCreatorWordTargets(settings.foundation);
  const shortDuration = formatCompactDuration(targets.targetDurationSeconds);
  const fullDuration = formatDurationLabel(targets.targetDurationSeconds);
  const speakingDuration = formatDurationLabel(targets.effectiveSpeakingSeconds);

  return {
    shortDuration,
    fullDuration,
    speakingDuration,
    estimatedWords: targets.estimatedWords,
    minWords: targets.minWords,
    maxWords: targets.maxWords,
    wpm: targets.wpm,
    summaryLine: `${shortDuration} • ~${targets.estimatedWords} kata • aman ${targets.minWords}–${targets.maxWords}`,
    stickyLine: `${fullDuration} • ~${targets.estimatedWords} kata`,
  };
}

export interface CreatorOutlinePreviewStep {
  id: string;
  indexLabel: string;
  title: string;
  timeRange: string;
  detail: string;
  targetTab: CreatorScriptStudioTab;
  targetFieldId: string;
}

export function mapSectionToStudioTab(
  section: CreatorAdvancedSectionId,
  fieldId?: string
): CreatorScriptStudioTab {
  if (fieldId === 'adv-field-structure' || fieldId === 'simple-field-structure') {
    return 'content';
  }
  if (fieldId === 'field-output-mode') {
    return 'foundation';
  }
  if (section === 1) return 'foundation';
  if (section === 2) return 'content';
  return 'voice';
}

export function buildCreatorScriptOutlinePreview(
  settings: CreatorScriptSettings,
  brief?: CreatorBrief | null
): CreatorOutlinePreviewStep[] {
  const targets = calculateCreatorWordTargets(settings.foundation);
  const totalSec = Math.max(10, targets.targetDurationSeconds);
  const h = settings.hookAndRetention;
  const hookSec = Math.min(Math.max(2, h.hookDurationSeconds || 4), Math.max(3, Math.floor(totalSec * 0.35)));
  const hasCta = h.ctaPosition !== 'Tanpa CTA';
  const ctaSec = hasCta ? Math.min(Math.max(4, Math.round(totalSec * 0.14)), Math.max(4, Math.floor(totalSec * 0.25))) : 0;
  const bodyEndSec = Math.max(hookSec + 2, totalSec - ctaSec);

  const briefPointsCount =
    brief?.keyPoints.discussionOrder.length || brief?.keyPoints.points.length || 0;
  const bodyDetailParts = [
    h.structure,
    `${h.segmentCount} segmen`,
    briefPointsCount > 0 ? `${briefPointsCount} poin brief` : `Payoff ${h.payoffPlacement}`,
  ];

  const steps: CreatorOutlinePreviewStep[] = [
    {
      id: 'outline-hook',
      indexLabel: '00',
      title: 'Hook Pembuka',
      timeRange: `0–${formatCompactDuration(hookSec)}`,
      detail: `${h.hookType} · Intensitas ${h.hookIntensity}`,
      targetTab: 'content',
      targetFieldId: 'field-hook-duration',
    },
    {
      id: 'outline-body',
      indexLabel: '01',
      title: 'Badan Utama',
      timeRange: `${formatCompactDuration(hookSec)}–${formatCompactDuration(bodyEndSec)}`,
      detail: bodyDetailParts.join(' · '),
      targetTab: 'content',
      targetFieldId: 'adv-field-structure',
    },
  ];

  if (hasCta) {
    const ctaLabel =
      h.ctaType === 'CTA custom' ? h.customCtaText.trim() || 'CTA Custom' : h.ctaType;
    steps.push({
      id: 'outline-cta',
      indexLabel: '02',
      title: 'Penutup & CTA',
      timeRange: `${formatCompactDuration(bodyEndSec)}–${formatCompactDuration(totalSec)}`,
      detail: `${ctaLabel} · ${h.ctaPosition} (${h.ctaStyle})`,
      targetTab: 'content',
      targetFieldId: 'adv-field-cta-type',
    });
  } else {
    steps.push({
      id: 'outline-closing',
      indexLabel: '02',
      title: 'Penutup Ringkas',
      timeRange: `${formatCompactDuration(Math.max(hookSec + 2, totalSec - 5))}–${formatCompactDuration(totalSec)}`,
      detail: 'Tanpa CTA eksplisit · Tutup dengan kesimpulan utuh',
      targetTab: 'content',
      targetFieldId: 'adv-field-cta-type',
    });
  }

  return steps;
}

export function getOutputFormatPreviewText(mode: CreatorOutputFormatMode): {
  title: string;
  description: string;
} {
  switch (mode) {
    case 'narration_only':
      return {
        title: 'Narasi Bersih Siap Baca',
        description: 'Hanya teks lisan utuh tanpa tag produksi—langsung nyaman dibaca di Teleprompter.',
      };
    case 'with_production_notes':
      return {
        title: 'Skrip dengan Catatan Produksi',
        description: 'Narasi lisan disertai penanda visual, teks overlay, dan catatan audio pendukung.',
      };
    case 'full_storyboard':
      return {
        title: 'Skrip + Storyboard Adegan',
        description: 'Teks dibagi per segmen lengkap dengan arahan kamera, visual B-roll, dan audio.',
      };
  }
}
