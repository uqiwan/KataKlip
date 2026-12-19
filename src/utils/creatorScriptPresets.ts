/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CreatorBrief,
  CreatorCtaKind,
  CreatorDurationPreset,
  CreatorFormat,
  CreatorGoal,
  CreatorHookKind,
  CreatorOrientation,
  CreatorOutputFormatMode,
  CreatorPlatform,
  CreatorScriptPreset,
  CreatorScriptSettings,
  CreatorStructureKind,
  CreatorTone,
} from '../types/creator.ts';
import {
  calculateCreatorWordTargets,
  createCreatorId,
  createDefaultCreatorScriptSettings,
  formatDurationLabel,
  normalizeCreatorDurationPreset,
} from './creatorHelpers.ts';

export const CREATOR_SCRIPT_PRESETS_STORAGE_KEY = 'gagaswara_creator_script_presets';

export interface OutputModeRecommendation {
  outputMode: CreatorOutputFormatMode;
  shortLabel: string;
  reason: string;
}

export function recommendOutputModeForContext(
  platform: CreatorPlatform,
  primaryGoal: CreatorGoal,
  format?: CreatorFormat
): OutputModeRecommendation {
  if (platform === 'Podcast' || format === 'Podcast') {
    return {
      outputMode: 'narration_only',
      shortLabel: 'Skrip narasi saja (bersih siap baca)',
      reason: 'Format audio/podcast paling efisien menggunakan narasi bersih siap baca tanpa catatan visual.',
    };
  }
  if (
    primaryGoal === 'Storytelling' ||
    primaryGoal === 'Dokumentasi' ||
    format === 'Video dokumenter' ||
    format === 'Video storytelling' ||
    format === 'Iklan'
  ) {
    return {
      outputMode: 'full_storyboard',
      shortLabel: 'Skrip lengkap dengan storyboard sederhana',
      reason: 'Konten naratif visual dan dokumentasi terbantu oleh panduan adegan, B-roll, serta overlay.',
    };
  }
  return {
    outputMode: 'with_production_notes',
    shortLabel: 'Skrip dengan catatan produksi',
    reason: 'Seimbang untuk narasi lisan yang rapi sekaligus arahan B-roll dan teks layar utama.',
  };
}

export function deriveBriefAudienceDefaults(brief?: CreatorBrief | null): {
  targetAudience: string;
  audienceCharacteristics: string;
} {
  if (!brief?.targetAudience) {
    return { targetAudience: '', audienceCharacteristics: '' };
  }
  const ta = brief.targetAudience;
  const audienceParts = [
    ta.ageRange ? `Usia ${ta.ageRange}` : '',
    ta.gender || '',
    ta.location || '',
    ta.knowledgeLevel ? `Pemahaman: ${ta.knowledgeLevel}` : '',
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  const charParts = [
    ta.audienceSituation?.trim() || '',
    Array.isArray(ta.mainProblems) && ta.mainProblems.length > 0
      ? `Masalah: ${ta.mainProblems.slice(0, 2).join(', ')}`
      : '',
    ta.consumptionHabits?.trim() || '',
  ].filter(Boolean);

  return {
    targetAudience: audienceParts.join(' · '),
    audienceCharacteristics: charParts.join(' | '),
  };
}

export interface AiScriptRecommendationResult {
  recommendedSettings: CreatorScriptSettings;
  rationale: string;
  highlights: Array<{ label: string; value: string }>;
}

export function recommendCreatorScriptSettings(params: {
  primaryGoal: CreatorGoal;
  platform: CreatorPlatform;
  currentSettings: CreatorScriptSettings;
  brief?: CreatorBrief | null;
}): AiScriptRecommendationResult {
  const { primaryGoal, platform, currentSettings, brief } = params;
  const base = createDefaultCreatorScriptSettings();

  const isShortVerticalPlatform =
    platform === 'TikTok' || platform === 'Instagram Reels' || platform === 'YouTube Shorts';
  const isAudioPlatform = platform === 'Podcast';
  const isLongVideoPlatform = platform === 'YouTube';

  let format: CreatorFormat = isAudioPlatform
    ? 'Podcast'
    : isShortVerticalPlatform
    ? 'Video pendek'
    : isLongVideoPlatform
    ? 'Video panjang'
    : 'Talking head';

  let orientation: CreatorOrientation = isAudioPlatform
    ? 'Format audio saja'
    : isShortVerticalPlatform
    ? 'Orientasi vertikal'
    : 'Orientasi horizontal';

  let durationPreset: CreatorDurationPreset = isAudioPlatform
    ? 900
    : isLongVideoPlatform
    ? 480
    : 60;

  let structure: CreatorStructureKind = 'Problem–Solution';
  let hookType: CreatorHookKind = 'Masalah yang relatable';
  let tones: CreatorTone[] = ['Santai', 'Natural'];
  let ctaType: CreatorCtaKind = 'Simpan video';
  let segmentCount = isLongVideoPlatform ? 7 : isAudioPlatform ? 8 : 4;
  let sentenceLength: CreatorScriptSettings['voiceAndCharacter']['sentenceLength'] =
    isShortVerticalPlatform ? 'Pendek & punchy' : 'Sedang natural';
  let formality: CreatorScriptSettings['voiceAndCharacter']['formality'] = 'Kasual';
  let useOpenLoop = true;
  let useCuriosityGap = false;
  let ctaPosition: CreatorScriptSettings['hookAndRetention']['ctaPosition'] = 'Akhir Video';
  let ctaFirmness: CreatorScriptSettings['hookAndRetention']['ctaFirmness'] = 'Ringan';

  switch (primaryGoal) {
    case 'Edukasi':
      structure = isLongVideoPlatform ? 'Analisis' : 'Problem–Solution';
      hookType = 'Kesalahan umum';
      tones = ['Natural', 'Hangat'];
      ctaType = isLongVideoPlatform ? 'Subscribe' : 'Simpan video';
      useCuriosityGap = true;
      break;
    case 'Informasi':
      structure = 'Listicle';
      hookType = 'Fakta mengejutkan';
      tones = ['Profesional', 'Natural'];
      formality = 'Semi-Formal';
      ctaType = isLongVideoPlatform ? 'Subscribe' : 'Share';
      break;
    case 'Storytelling':
      structure = 'Storytelling';
      hookType = 'Cerita singkat';
      tones = ['Hangat', 'Emosional'];
      format = isShortVerticalPlatform ? 'Video storytelling' : isAudioPlatform ? 'Podcast' : 'Video storytelling';
      useOpenLoop = true;
      useCuriosityGap = true;
      ctaType = 'Komentar';
      break;
    case 'Hiburan':
      structure = 'Struktur bebas';
      hookType = 'Kontras';
      tones = ['Humoris', 'Santai'];
      durationPreset = isShortVerticalPlatform ? 30 : isLongVideoPlatform ? 480 : 60;
      ctaType = 'Share';
      break;
    case 'Branding':
      structure = 'Before–After';
      hookType = 'Pernyataan kuat';
      tones = ['Inspiratif', 'Profesional'];
      formality = 'Semi-Formal';
      ctaType = 'Follow';
      break;
    case 'Engagement':
      structure = 'Myth–Fact';
      hookType = 'Pertanyaan';
      tones = ['Santai', 'Persuasif'];
      ctaType = 'Komentar';
      ctaPosition = 'Tengah & Akhir';
      break;
    case 'Review':
      structure = 'Review';
      hookType = 'Pengalaman atau pengamatan';
      tones = ['Natural', 'Profesional'];
      durationPreset = isLongVideoPlatform ? 480 : 60;
      ctaType = isLongVideoPlatform ? 'Subscribe' : 'Simpan video';
      break;
    case 'Penjualan':
      structure = 'Problem–Solution';
      hookType = 'Masalah yang relatable';
      tones = ['Persuasif', 'Hangat'];
      ctaType = 'Klik tautan';
      ctaFirmness = 'Sedang';
      durationPreset = isShortVerticalPlatform ? 60 : 180;
      break;
    case 'Dokumentasi':
      structure = 'Dokumenter';
      hookType = 'Konflik';
      tones = ['Reflektif', 'Serius'];
      formality = 'Semi-Formal';
      format = isAudioPlatform ? 'Podcast' : 'Video dokumenter';
      durationPreset = isLongVideoPlatform ? 600 : 180;
      ctaType = 'Subscribe';
      break;
    case 'Persuasi':
      structure = 'Case Study';
      hookType = 'Pernyataan kuat';
      tones = ['Persuasif', 'Inspiratif'];
      ctaType = 'Follow';
      ctaFirmness = 'Sedang';
      useCuriosityGap = true;
      break;
  }

  if (platform === 'YouTube' && primaryGoal === 'Edukasi') {
    format = 'Tutorial';
  }

  const outputRec = recommendOutputModeForContext(platform, primaryGoal, format);
  const briefAudience = deriveBriefAudienceDefaults(brief);
  const resolvedAudience =
    currentSettings.foundation.targetAudience?.trim() || briefAudience.targetAudience;
  const resolvedChars =
    currentSettings.foundation.audienceCharacteristics?.trim() || briefAudience.audienceCharacteristics;

  const expectedViewerAction =
    brief?.topicAndCore?.contentGoal?.trim() || currentSettings.foundation.expectedViewerAction || base.foundation.expectedViewerAction;

  const recommendedSettings: CreatorScriptSettings = {
    ...currentSettings,
    foundation: {
      ...currentSettings.foundation,
      primaryGoal,
      platform,
      format,
      orientation,
      durationPreset,
      expectedViewerAction,
      targetAudience: resolvedAudience,
      audienceCharacteristics: resolvedChars,
    },
    hookAndRetention: {
      ...currentSettings.hookAndRetention,
      hookType,
      structure,
      segmentCount,
      useOpenLoop,
      useCuriosityGap,
      ctaType,
      ctaPosition,
      ctaFirmness,
    },
    voiceAndCharacter: {
      ...currentSettings.voiceAndCharacter,
      tones,
      formality,
      sentenceLength,
    },
    productionSupport: {
      ...currentSettings.productionSupport,
      autoOutputMode: true,
      outputMode: outputRec.outputMode,
      includeBRoll: !isAudioPlatform,
      includeOverlayText: !isAudioPlatform,
      includeVisualCues: !isAudioPlatform,
      includeSceneBreakdown: outputRec.outputMode === 'full_storyboard' || isLongVideoPlatform,
    },
  };

  const durationText = formatDurationLabel(
    calculateCreatorWordTargets(recommendedSettings.foundation).targetDurationSeconds
  );

  const rationale = `Saran dioptimalkan untuk tujuan ${primaryGoal} di platform ${platform} (${format.toLowerCase()}, ${durationText}) dengan ritme kalimat ${sentenceLength.toLowerCase()}.`;

  const highlights: Array<{ label: string; value: string }> = [
    { label: 'Durasi & Format', value: `${durationText} · ${format}` },
    { label: 'Struktur Skrip', value: structure },
    { label: 'Jenis Hook', value: hookType },
    { label: 'Tone Suara', value: tones.join(', ') },
    { label: 'Format Output', value: outputRec.shortLabel },
    { label: 'CTA Disarankan', value: `${ctaType} (${ctaPosition})` },
  ];

  return {
    recommendedSettings,
    rationale,
    highlights,
  };
}

export interface ConfigurationSummaryGroup {
  title: string;
  items: Array<{ label: string; value: string }>;
}

export function buildScriptConfigurationSummary(
  settings: CreatorScriptSettings,
  brief?: CreatorBrief | null
): ConfigurationSummaryGroup[] {
  const f = settings.foundation;
  const h = settings.hookAndRetention;
  const v = settings.voiceAndCharacter;
  const p = settings.productionSupport;
  const targets = calculateCreatorWordTargets(f);
  const briefAudience = deriveBriefAudienceDefaults(brief);

  const outputLabelMap: Record<CreatorOutputFormatMode, string> = {
    narration_only: 'Skrip narasi saja (bersih siap baca)',
    with_production_notes: 'Skrip dengan catatan produksi',
    full_storyboard: 'Skrip lengkap dengan storyboard sederhana',
  };

  const visualEnabled = [
    p.includeBRoll && 'B-roll',
    p.includeOverlayText && 'Teks Overlay',
    p.includeVisualCues && 'Visual',
    p.includeExpressionCues && 'Ekspresi',
    p.includeMovementCues && 'Gerakan',
    p.includeSceneBreakdown && 'Adegan',
  ].filter(Boolean) as string[];

  const audioEnabled = [
    p.includeSfx && 'Efek Suara',
    p.includeBgm && 'Musik Latar',
    p.includePauseMarkers && 'Penanda Jeda',
    p.includeIntonationEmphasis && 'Intonasi',
  ].filter(Boolean) as string[];

  return [
    {
      title: 'Fondasi',
      items: [
        { label: 'Tujuan & Platform', value: `${f.primaryGoal} · ${f.platform}` },
        { label: 'Format & Orientasi', value: `${f.format} · ${f.orientation}` },
        {
          label: 'Durasi & Estimasi',
          value: `${formatDurationLabel(targets.targetDurationSeconds)} (~${targets.estimatedWords} kata, ${targets.wpm} WPM)`,
        },
        { label: 'Struktur Skrip', value: h.structure },
        {
          label: 'Target Audiens',
          value: f.targetAudience?.trim() || briefAudience.targetAudience || 'Mengikuti brief / umum',
        },
      ],
    },
    {
      title: 'Hook & Retensi',
      items: [
        { label: 'Hook Pembuka', value: `${h.hookType} (${h.hookDurationSeconds}d · ${h.hookIntensity})` },
        { label: 'Alur & Segmen', value: `${h.segmentCount} segmen · Payoff ${h.payoffPlacement}` },
        {
          label: 'CTA & Penutup',
          value:
            h.ctaPosition === 'Tanpa CTA'
              ? 'Tanpa CTA'
              : `${h.ctaType === 'CTA custom' ? h.customCtaText || 'CTA custom' : h.ctaType} (${h.ctaPosition}, ${h.ctaStyle})`,
        },
      ],
    },
    {
      title: 'Gaya Bahasa',
      items: [
        { label: 'Tone & Formalitas', value: `${v.tones.join(', ')} · ${v.formality}` },
        { label: 'Narator & POV', value: `${v.narratorMode} · ${v.pov}` },
        { label: 'Panjang Kalimat', value: v.sentenceLength },
      ],
    },
    {
      title: 'Produksi',
      items: [
        {
          label: 'Format Output',
          value: `${outputLabelMap[p.outputMode]}${p.autoOutputMode ? ' (Rekomendasi AI)' : ''}`,
        },
        { label: 'Elemen Visual', value: visualEnabled.length > 0 ? visualEnabled.join(', ') : 'Tidak aktif' },
        { label: 'Elemen Audio', value: audioEnabled.length > 0 ? audioEnabled.join(', ') : 'Tidak aktif' },
      ],
    },
  ];
}

export function normalizeCreatorScriptSettings(
  raw: Partial<CreatorScriptSettings> | null | undefined
): CreatorScriptSettings {
  const defaults = createDefaultCreatorScriptSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    foundation: {
      ...defaults.foundation,
      ...(raw.foundation || {}),
      targetAudience: String(raw.foundation?.targetAudience || ''),
      audienceCharacteristics: String(raw.foundation?.audienceCharacteristics || ''),
      ...normalizeCreatorDurationPreset(
        raw.foundation?.durationPreset,
        raw.foundation?.customDurationSeconds
      ),
    },
    hookAndRetention: {
      ...defaults.hookAndRetention,
      ...(raw.hookAndRetention || {}),
    },
    voiceAndCharacter: {
      ...defaults.voiceAndCharacter,
      ...(raw.voiceAndCharacter || {}),
    },
    productionSupport: {
      ...defaults.productionSupport,
      ...(raw.productionSupport || {}),
      autoOutputMode:
        typeof raw.productionSupport?.autoOutputMode === 'boolean'
          ? raw.productionSupport.autoOutputMode
          : defaults.productionSupport.autoOutputMode,
    },
  };
}

export function loadCreatorScriptPresets(): CreatorScriptPreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CREATOR_SCRIPT_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
      .map((item) => ({
        id: item.id,
        name: item.name.trim() || 'Preset Skrip',
        createdAt: Number(item.createdAt) || Date.now(),
        settings: normalizeCreatorScriptSettings(item.settings),
      }))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20);
  } catch {
    return [];
  }
}

function persistCreatorScriptPresets(presets: CreatorScriptPreset[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CREATOR_SCRIPT_PRESETS_STORAGE_KEY, JSON.stringify(presets.slice(0, 20)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function saveCreatorScriptPreset(
  name: string,
  settings: CreatorScriptSettings,
  existingPresets?: CreatorScriptPreset[]
): CreatorScriptPreset[] {
  const trimmedName = name.trim() || 'Preset Skrip';
  const current = existingPresets ?? loadCreatorScriptPresets();
  const nextPreset: CreatorScriptPreset = {
    id: createCreatorId('preset'),
    name: trimmedName,
    createdAt: Date.now(),
    settings: normalizeCreatorScriptSettings(JSON.parse(JSON.stringify(settings))),
  };
  const updated = [nextPreset, ...current].slice(0, 20);
  persistCreatorScriptPresets(updated);
  return updated;
}

export function deleteCreatorScriptPreset(
  presetId: string,
  existingPresets?: CreatorScriptPreset[]
): CreatorScriptPreset[] {
  const current = existingPresets ?? loadCreatorScriptPresets();
  const updated = current.filter((p) => p.id !== presetId);
  persistCreatorScriptPresets(updated);
  return updated;
}
