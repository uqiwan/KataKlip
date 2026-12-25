/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ProductBrief, ScriptItem } from '../types/index.ts';
import type { PlatformTarget } from '../types/clipcut.ts';
import type {
  CreatorBrief,
  CreatorContentKind,
  CreatorDurationPreset,
  CreatorInputSource,
  CreatorPlatform,
  CreatorProject,
  CreatorScriptSettings,
  CreatorScriptVersion,
  CreatorWpmPreset,
} from '../types/creator.ts';
import { persistJsonWithQuotaPruning } from './historyHelpers.ts';
import { countWords } from './wordCount.ts';

export const CREATOR_CONTENT_KINDS: CreatorContentKind[] = [
  'Edukasi',
  'Inspirasi',
  'Hiburan',
  'Tutorial',
  'Storytelling',
  'Review',
  'Promosi',
  'Opini',
];

export function normalizeCreatorContentKind(raw: unknown): CreatorContentKind {
  const val = String(raw || '').trim();
  if ((CREATOR_CONTENT_KINDS as string[]).includes(val)) {
    return val as CreatorContentKind;
  }
  if (val === 'Dokumenter') return 'Storytelling';
  if (val === 'Podcast') return 'Opini';
  if (val === 'Berita atau informasi') return 'Edukasi';
  return 'Edukasi';
}

export const CREATOR_DURATION_OPTIONS: Array<{ value: CreatorDurationPreset; label: string }> = [
  { value: 30, label: '30 detik' },
  { value: 60, label: '60 detik' },
  { value: 180, label: '3 menit' },
  { value: 480, label: '8 menit' },
  { value: 600, label: '10 menit' },
  { value: 900, label: '15 menit' },
  { value: 1200, label: '20 menit' },
  { value: 'custom', label: 'Custom' },
];

const REMOVED_CREATOR_DURATION_PRESETS = new Set<number>([15, 45, 90, 300]);

export function normalizeCreatorDurationPreset(
  preset: CreatorDurationPreset | undefined,
  customDurationSeconds: number | undefined
): { durationPreset: CreatorDurationPreset; customDurationSeconds: number } {
  const safeCustom = Math.max(10, Math.min(3600, Math.round(Number(customDurationSeconds) || 60)));
  if (typeof preset === 'number' && REMOVED_CREATOR_DURATION_PRESETS.has(preset)) {
    return {
      durationPreset: 'custom',
      customDurationSeconds: preset,
    };
  }
  return {
    durationPreset: preset ?? 60,
    customDurationSeconds: safeCustom,
  };
}

export const CREATOR_PROJECTS_STORAGE_KEY = 'gagaswara_creator_projects';
export const CREATOR_ACTIVE_PROJECT_STORAGE_KEY = 'gagaswara_creator_active_project';
export const APP_MODE_STORAGE_KEY = 'gagaswara_active_mode';

export const CREATOR_FILE_LIMITS = {
  maxFilesPerSession: 10,
  maxDocumentBytes: 15 * 1024 * 1024, // 15 MB
  maxAudioBytes: 15 * 1024 * 1024, // 15 MB
  maxVideoBytes: 25 * 1024 * 1024, // 25 MB
  maxImageBytes: 10 * 1024 * 1024, // 10 MB
  supportedDocExtensions: ['.pdf', '.docx', '.txt', '.pptx', '.ppt', '.csv', '.xlsx', '.xls'],
  supportedAudioExtensions: ['.mp3', '.wav', '.m4a', '.ogg', '.webm', '.aac', '.flac'],
  supportedVideoExtensions: ['.mp4', '.webm', '.mov', '.m4v'],
  supportedImageExtensions: ['.jpg', '.jpeg', '.png', '.webp'],
} as const;

export function createCreatorId(prefix = 'cr'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultCreatorBrief(): CreatorBrief {
  return {
    inputSummary: {
      totalSources: 0,
      analyzedCount: 0,
      failedCount: 0,
      combinedSummary: '',
      importantExtractedInfo: [],
      failedSources: [],
      conflictWarnings: [],
      lowRelevanceWarnings: [],
      limitationNotes: [],
      perSource: [],
    },
    topicAndCore: {
      mainTopic: '',
      subTopics: [],
      workingTitle: '',
      appUnderstandingSummary: '',
      coreMessage: '',
      angle: '',
      valueProposition: '',
      contentGoal: '',
    },
    keyPoints: {
      points: [],
      discussionOrder: [],
      factsAndNumbers: [],
      supportingExamples: [],
      relevantQuotes: [],
      sourceReferences: [],
      depthLevel: 'Menengah',
      pointsToExpand: [],
      pointsToOmit: [],
      unverifiedMarkers: [],
    },
    targetAudience: {
      ageRange: '',
      gender: '',
      location: '',
      knowledgeLevel: '',
      interests: [],
      audienceSituation: '',
      expectedOutcome: '',
      mainProblems: [],
      needs: [],
      motivations: [],
      consumptionHabits: '',
      audienceOrigin: 'Belum diketahui',
      assumptionNotes: '',
    },
    categoryAndNiche: {
      category: 'Umum',
      subNiche: '',
      contentType: 'Edukasi',
    },
  };
}

export function createDefaultCreatorScriptSettings(): CreatorScriptSettings {
  return {
    foundation: {
      primaryGoal: 'Edukasi',
      secondaryGoals: [],
      expectedViewerAction: 'Menyimak sampai selesai dan memahami poin utama',
      targetAudience: '',
      audienceCharacteristics: '',
      successMetrics: ['Watch time', 'Retensi'],
      platform: 'TikTok',
      format: 'Video pendek',
      orientation: 'Orientasi vertikal',
      durationPreset: 60,
      customDurationSeconds: 60,
      wpmPreset: 'normal',
      customWpm: 130,
      speakingRatio: 1.0,
    },
    hookAndRetention: {
      hookType: 'Masalah yang relatable',
      hookDurationSeconds: 4,
      hookIntensity: 'Sedang',
      openingStyle: 'Langsung ke inti masalah atau rasa ingin tahu audiens',
      useOpenLoop: true,
      useCuriosityGap: false,
      discussionPattern: 'Bertahap dari konteks ke inti solusi & kesimpulan',
      retentionTriggers: 'Transisi pertanyaan singkat di pertengahan pembahasan',
      midVideoQuestion: '',
      repeatKeyPoints: false,
      segmentTransitionStyle: 'Transisi lisan natural',
      perspectiveShift: '',
      payoffPlacement: 'Akhir Video',
      structure: 'Problem–Solution',
      segmentCount: 4,
      discussionOrderNote: '',
      conclusionPlacement: 'Sebelum CTA',
      ctaType: 'Simpan video',
      customCtaText: '',
      ctaPosition: 'Akhir Video',
      ctaCount: 1,
      ctaStyle: 'Natural',
      ctaFirmness: 'Ringan',
    },
    voiceAndCharacter: {
      tones: ['Santai', 'Natural'],
      formality: 'Kasual',
      speechTone: 'Akrab, jelas, dan enak didengar',
      language: 'Bahasa Indonesia',
      dialect: 'Indonesia sehari-hari',
      slangUsage: 'Sedikit natural',
      technicalTerms: 'Seimbang dengan penjelasan',
      humorLevel: 'Ringan',
      sentenceLength: 'Sedang natural',
      creatorPersona: 'Kreator informatif yang ramah',
      creatorName: '',
      narratorMode: 'Kreator sendiri',
      pov: 'Orang pertama',
      signatureVocabulary: '',
      signaturePhrases: '',
      voiceCharacter: 'Jelas, ekspresif, tidak menggurui',
      sampleOldScript: '',
      avoidWords: '',
      requiredWords: '',
      openingRule: '',
      closingRule: '',
      claimRestrictions: 'Jangan mengarang fakta atau pengalaman pribadi kreator.',
      specialInstructions: '',
    },
    productionSupport: {
      autoOutputMode: true,
      outputMode: 'with_production_notes',
      includeBRoll: true,
      includeOverlayText: true,
      includeVisualCues: true,
      includeSfx: false,
      includeBgm: false,
      includePauseMarkers: true,
      includeIntonationEmphasis: true,
      includeExpressionCues: false,
      includeMovementCues: false,
      includeSceneBreakdown: true,
      sponsorEnabled: false,
      brandName: '',
      productInfo: '',
      mandatoryMessage: '',
      allowedClaims: '',
      forbiddenClaims: '',
      sponsorNotes: '',
      promoDurationSeconds: 10,
      promoPortion: 'Singkat (10%)',
      promoDeliveryStyle: 'Soft integration',
      seoEnabled: false,
      targetPrimaryKeyword: '',
      askTrendTips: false,
      factsToVerify: '',
      referenceNotes: '',
      citationStyle: 'Terpisah di catatan produksi',
      markUnverifiedClaims: true,
      limitationNote: '',
    },
  };
}

export function mapPlatformTargetToCreatorPlatform(platform: PlatformTarget): CreatorPlatform {
  switch (platform) {
    case 'tiktok':
      return 'TikTok';
    case 'reels':
      return 'Instagram Reels';
    case 'shorts':
      return 'YouTube Shorts';
    case 'shopee':
      return 'Platform lainnya';
    case 'universal':
    default:
      return 'YouTube';
  }
}

export function mapCreatorPlatformToPlatformTarget(platform?: string | null): PlatformTarget {
  const p = String(platform || '').toLowerCase();
  if (p.includes('tiktok')) return 'tiktok';
  if (p.includes('reel') || p.includes('instagram')) return 'reels';
  if (p.includes('short')) return 'shorts';
  if (p.includes('shopee')) return 'shopee';
  return 'universal';
}

export function createEmptyCreatorProject(
  name = 'Proyek Konten Baru',
  confirmed = false,
  platformTarget: PlatformTarget = 'universal'
): CreatorProject {
  const now = Date.now();
  const baseSettings = createDefaultCreatorScriptSettings();
  return {
    projectId: createCreatorId('proj'),
    projectName: name,
    projectConfirmed: confirmed,
    platformTarget,
    mode: 'creator',
    createdAt: now,
    updatedAt: now,
    currentStep: 1,
    isBriefApproved: false,
    inputSources: [],
    extractedContent: '',
    analysisResult: null,
    brief: createDefaultCreatorBrief(),
    scriptSettings: {
      ...baseSettings,
      foundation: {
        ...baseSettings.foundation,
        platform: mapPlatformTargetToCreatorPlatform(platformTarget),
      },
    },
    scriptVersions: [],
    selectedScriptVersionId: null,
    finalNarration: '',
    productionNotes: '',
    references: [],
  };
}

export function resolveWpmValue(preset: CreatorWpmPreset, customWpm = 130): number {
  switch (preset) {
    case 'slow':
      return 110;
    case 'fast':
      return 160;
    case 'custom': {
      const clamped = Math.round(Number(customWpm) || 130);
      return Math.max(70, Math.min(240, clamped));
    }
    case 'normal':
    default:
      return 130;
  }
}

export interface CreatorWordTargets {
  targetDurationSeconds: number;
  wpm: number;
  speakingRatio: number;
  effectiveSpeakingSeconds: number;
  estimatedWords: number;
  minWords: number;
  maxWords: number;
}

export function calculateCreatorWordTargets(
  foundation: CreatorScriptSettings['foundation']
): CreatorWordTargets {
  const targetDurationSeconds =
    foundation.durationPreset === 'custom'
      ? Math.max(10, Math.min(3600, Math.round(Number(foundation.customDurationSeconds) || 60)))
      : foundation.durationPreset;

  const wpm = resolveWpmValue(foundation.wpmPreset, foundation.customWpm);
  const rawRatio = Number(foundation.speakingRatio);
  const speakingRatio = Number.isFinite(rawRatio) ? Math.max(0.6, Math.min(1, rawRatio)) : 1.0;
  const effectiveSpeakingSeconds = Math.round(targetDurationSeconds * speakingRatio);
  const durationMinutes = effectiveSpeakingSeconds / 60;
  const estimatedWords = Math.max(15, Math.round(durationMinutes * wpm));

  // Reasonable tolerance band: +/-10% for long-form (>= 3 min), +/-15% for short-form
  const lowerFactor = targetDurationSeconds >= 180 ? 0.9 : 0.85;
  const upperFactor = targetDurationSeconds >= 180 ? 1.12 : 1.15;
  const autoMin = Math.max(10, Math.round(estimatedWords * lowerFactor));
  const autoMax = Math.max(autoMin + 5, Math.round(estimatedWords * upperFactor));

  const minWords =
    typeof foundation.minWordsOverride === 'number' && foundation.minWordsOverride > 0
      ? Math.round(foundation.minWordsOverride)
      : autoMin;
  const maxWords =
    typeof foundation.maxWordsOverride === 'number' && foundation.maxWordsOverride >= minWords
      ? Math.round(foundation.maxWordsOverride)
      : autoMax;

  return {
    targetDurationSeconds,
    wpm,
    speakingRatio,
    effectiveSpeakingSeconds,
    estimatedWords,
    minWords,
    maxWords,
  };
}

export function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) return `${safe} detik`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${mins} menit` : `${mins} menit ${rem} detik`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateCreatorUrl(raw: string): { valid: boolean; normalizedUrl?: string; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Masukkan tautan URL terlebih dahulu.' };
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'URL harus menggunakan protokol http:// atau https://.' };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { valid: false, error: 'Domain URL tidak lengkap. Contoh: https://contoh.com/artikel' };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return { valid: false, error: 'Format URL tidak valid. Contoh: https://contoh.com/artikel' };
  }
}

export function detectUrlPlatform(url: string): string {
  const lower = (url || '').toLowerCase();
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'YouTube';
  if (lower.includes('tiktok.com')) return 'TikTok';
  if (lower.includes('instagram.com')) return 'Instagram';
  if (lower.includes('facebook.com') || lower.includes('fb.watch')) return 'Facebook';
  if (lower.includes('twitter.com') || lower.includes('x.com')) return 'X / Twitter';
  if (lower.includes('threads.net')) return 'Threads';
  return 'Web';
}

export function isValidAnalyzeableSource(source: CreatorInputSource): boolean {
  return (
    (source.status === 'success' || source.status === 'attention') &&
    source.extractedContent.trim().length > 0
  );
}

/**
 * Combines all valid sources into one structured analysis payload for the AI brief generator.
 * Failed or empty sources are recorded separately and never sent as raw binary data.
 */
export function combineCreatorSourcesContext(sources: CreatorInputSource[]): {
  validSources: CreatorInputSource[];
  failedSources: CreatorInputSource[];
  combinedText: string;
} {
  const validSources = sources.filter(isValidAnalyzeableSource);
  const failedSources = sources.filter((s) => s.status === 'error');

  const combinedText = validSources
    .map((src, idx) => {
      const metaParts: string[] = [];
      if (src.metadata?.textGoal) metaParts.push(`Tujuan: ${src.metadata.textGoal}`);
      if (src.metadata?.urlRefType) metaParts.push(`Jenis Referensi: ${src.metadata.urlRefType}`);
      if (src.metadata?.url) metaParts.push(`URL: ${src.metadata.url}`);
      if (src.metadata?.videoGoal) metaParts.push(`Tujuan Video: ${src.metadata.videoGoal}`);
      if (src.metadata?.durationSeconds) {
        metaParts.push(`Durasi: ${formatDurationLabel(src.metadata.durationSeconds)}`);
      }
      if (src.metadata?.extractionMethod) {
        metaParts.push(`Metode Ekstraksi: ${src.metadata.extractionMethod}`);
      }
      if (src.metadata?.limitations) {
        metaParts.push(`Keterbatasan: ${src.metadata.limitations}`);
      }
      const header = `[SUMBER ${idx + 1}] Jenis: ${src.type.toUpperCase()} | Nama: ${src.sourceName}${
        metaParts.length > 0 ? ` | ${metaParts.join(' | ')}` : ''
      }`;
      return `${header}\n${src.extractedContent.trim()}`;
    })
    .join('\n\n---\n\n');

  return {
    validSources,
    failedSources,
    combinedText,
  };
}

/**
 * Strips any accidental B-Roll, visual cues, SFX/BGM tags, segment headers, or metadata
 * so Teleprompter and Voice Over strictly receive pure spoken narration only.
 */
export function stripCreatorNonSpokenMarkup(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n/g, '\n')
    // Remove bracketed cues like [B-ROLL: ...], [VISUAL: ...], [SFX: ...], [BGM: ...], [KAMERA: ...], [OVERLAY: ...]
    .replace(/\[(?:B-?ROLL|VISUAL|KAMERA|CAMERA|OVERLAY|TEKS LAYAR|SFX|BGM|MUSIK|AUDIO|CATATAN|EKSPRESI|GERAKAN|SCENE|ADEGAN|PAUSE|JEDA)[^\]]*\]/gi, '')
    // Remove parenthetical production directions like (B-roll ...), (visual ...), (pause ...)
    .replace(/\((?:B-?roll|Visual|Kamera|SFX|BGM|Catatan|Pause|Jeda)[^)]*\)/gi, '')
    // Remove markdown headings or segment label lines like "### SEGMEN 1: HOOK (0-10 detik)"
    .replace(/^\s*(?:#+\s*)?(?:SEGMEN\s*\d+|BABAK\s*\d+|PART\s*\d+)\b[^\n]*$/gim, '')
    // Remove bolded cue prefixes at line start like **Visual:** ... or **B-Roll:** ...
    .replace(/^\s*\*{0,2}(?:Visual|B-?Roll|Kamera|Audio|SFX|BGM|Overlay|Catatan Produksi|Referensi)\*{0,2}\s*:[^\n]*$/gim, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Strips production/visual/reference brackets and builds clean spoken narration text
 * for Teleprompter and Voice Over.
 */
export function buildCleanCreatorNarration(version: CreatorScriptVersion): string {
  if (version.narration && version.narration.trim()) {
    return stripCreatorNonSpokenMarkup(version.narration);
  }
  if (Array.isArray(version.segments) && version.segments.length > 0) {
    return version.segments
      .map((s) => stripCreatorNonSpokenMarkup(s.narration || ''))
      .filter(Boolean)
      .join('\n\n');
  }
  return '';
}

/**
 * Adapter: converts a CreatorScriptVersion into a ScriptItem compatible with the existing
 * TeleprompterModal & FloatingTeleprompter WITHOUT injecting visual cues, references, or metadata.
 */
export function creatorScriptVersionToScriptItem(
  version: CreatorScriptVersion,
  project?: Pick<CreatorProject, 'brief' | 'scriptSettings'>
): ScriptItem {
  const cleanNarration = buildCleanCreatorNarration(version);
  const wordCount = countWords(cleanNarration);
  const wpm = project?.scriptSettings?.foundation
    ? resolveWpmValue(
        project.scriptSettings.foundation.wpmPreset,
        project.scriptSettings.foundation.customWpm
      )
    : version.targetWpm || 130;
  const estimatedDurationSeconds =
    version.estimatedDurationSeconds ||
    Math.max(5, Math.round((wordCount / wpm) * 60));

  const segments =
    version.segments && version.segments.length > 0
      ? version.segments.map((seg) => ({
          timeRange: seg.timeRange || '',
          segmentName: seg.segmentName || 'SEGMEN',
          // Keep visualDirection empty in Teleprompter item unless production notes are viewed in ScriptCard
          visualDirection: seg.visualNote || '',
          spokenDialogue: stripCreatorNonSpokenMarkup(seg.narration || ''),
          overlayText: seg.overlayText || '',
          strategyNote: seg.audioNote || '',
        }))
      : [
          {
            timeRange: `0-${estimatedDurationSeconds} detik`,
            segmentName: 'NARASI',
            visualDirection: '',
            spokenDialogue: cleanNarration,
            overlayText: '',
            strategyNote: '',
          },
        ];

  const firstSegOverlay = version.segments?.find((s) => s.overlayText && s.overlayText.trim())?.overlayText?.trim();
  const hookOverlayText = version.hookOverlayText?.trim() || firstSegOverlay || undefined;
  const hookOverlayAlternatives =
    version.hookOverlayAlternatives && version.hookOverlayAlternatives.length > 0
      ? version.hookOverlayAlternatives
      : hookOverlayText
      ? [hookOverlayText]
      : undefined;

  const seoCaption = version.seoMetadata
    ? [
        version.seoMetadata.videoTitle?.trim(),
        version.seoMetadata.videoDescription?.trim(),
        Array.isArray(version.seoMetadata.hashtags) && version.seoMetadata.hashtags.length > 0
          ? version.seoMetadata.hashtags.join(' ')
          : '',
      ]
        .filter(Boolean)
        .join('\n\n')
    : '';
  const socialCaption = version.socialCaption?.trim() || seoCaption || undefined;

  return {
    id: version.id,
    title: version.title || project?.brief?.topicAndCore?.workingTitle || 'Skrip Konten Kreator',
    angle: project?.brief?.topicAndCore?.angle || project?.scriptSettings?.hookAndRetention?.structure || 'Konten Kreator',
    persona: project?.scriptSettings?.voiceAndCharacter?.creatorPersona || 'Kreator',
    differentiator: project?.brief?.topicAndCore?.coreMessage || '',
    hookType: project?.scriptSettings?.hookAndRetention?.hookType || 'Pertanyaan',
    triggers: [],
    estimatedDurationSeconds,
    spokenWordCount: wordCount,
    durationStatus: 'ok',
    segments,
    voiceoverOnly: cleanNarration,
    hookOverlayText,
    hookOverlayAlternatives,
    socialCaption,
    qualityChecklist: [],
    warnings: [],
  };
}

export function creatorBriefToProductBriefStub(brief?: CreatorBrief | null): ProductBrief {
  const safeBrief = brief || ({} as Partial<CreatorBrief>);
  return {
    name:
      safeBrief.topicAndCore?.workingTitle ||
      safeBrief.topicAndCore?.mainTopic ||
      'Konten Kreator',
    category: safeBrief.categoryAndNiche?.category || 'Umum',
    description:
      safeBrief.topicAndCore?.appUnderstandingSummary ||
      safeBrief.topicAndCore?.coreMessage ||
      '',
    features: Array.isArray(safeBrief.keyPoints?.points)
      ? safeBrief.keyPoints.points.slice(0, 6)
      : [],
    benefits: safeBrief.topicAndCore?.valueProposition
      ? [safeBrief.topicAndCore.valueProposition]
      : [],
    audience: `${safeBrief.targetAudience?.ageRange || 'Umum'} (${
      safeBrief.targetAudience?.knowledgeLevel || 'Umum'
    })`,
    painPoints: Array.isArray(safeBrief.targetAudience?.mainProblems)
      ? safeBrief.targetAudience.mainProblems
      : [],
    restrictions: [],
    sources: [],
    conflicts: [],
  };
}

export function sanitizeProjectForStorage(project: CreatorProject): CreatorProject {
  return {
    ...project,
    inputSources: project.inputSources.map((src) => ({
      ...src,
      metadata: src.metadata
        ? {
            ...src.metadata,
            // Strip large in-memory base64 retry payloads and blob URLs before saving to localStorage
            retryPayload: undefined,
            previewUrl: src.metadata.previewUrl?.startsWith('blob:') ? undefined : src.metadata.previewUrl,
          }
        : undefined,
    })),
  };
}

export function normalizeCreatorProject(raw: unknown): CreatorProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<CreatorProject>;
  if (typeof candidate.projectId !== 'string' || candidate.mode !== 'creator') {
    return null;
  }
  const defaultBrief = createDefaultCreatorBrief();
  const defaultSettings = createDefaultCreatorScriptSettings();
  const rawBrief = (candidate.brief || {}) as Partial<CreatorBrief>;
  const rawSettings = (candidate.scriptSettings || {}) as Partial<CreatorScriptSettings>;

  const rawTargetAudience = {
    ...defaultBrief.targetAudience,
    ...(rawBrief.targetAudience || {}),
  } as CreatorBrief['targetAudience'] & { creatorCloseness?: unknown };
  delete rawTargetAudience.creatorCloseness;

  return {
    ...createEmptyCreatorProject(candidate.projectName || 'Proyek Konten Baru'),
    ...candidate,
    mode: 'creator',
    inputSources: Array.isArray(candidate.inputSources) ? candidate.inputSources : [],
    scriptVersions: Array.isArray(candidate.scriptVersions) ? candidate.scriptVersions : [],
    references: Array.isArray(candidate.references) ? candidate.references : [],
    brief: {
      inputSummary: {
        ...defaultBrief.inputSummary,
        ...(rawBrief.inputSummary || {}),
        conflictWarnings: Array.isArray(rawBrief.inputSummary?.conflictWarnings)
          ? rawBrief.inputSummary.conflictWarnings.map(String)
          : [],
        lowRelevanceWarnings: Array.isArray(rawBrief.inputSummary?.lowRelevanceWarnings)
          ? rawBrief.inputSummary.lowRelevanceWarnings.map(String)
          : [],
      },
      topicAndCore: {
        ...defaultBrief.topicAndCore,
        ...(rawBrief.topicAndCore || {}),
        contentGoal: String(rawBrief.topicAndCore?.contentGoal || ''),
      },
      keyPoints: {
        ...defaultBrief.keyPoints,
        ...(rawBrief.keyPoints || {}),
        supportingExamples: Array.isArray(rawBrief.keyPoints?.supportingExamples)
          ? rawBrief.keyPoints.supportingExamples.map(String)
          : [],
      },
      targetAudience: {
        ...rawTargetAudience,
        audienceSituation: String(rawTargetAudience.audienceSituation || ''),
        expectedOutcome: String(rawTargetAudience.expectedOutcome || ''),
      },
      categoryAndNiche: {
        ...defaultBrief.categoryAndNiche,
        ...(rawBrief.categoryAndNiche || {}),
        contentType: normalizeCreatorContentKind(rawBrief.categoryAndNiche?.contentType),
      },
    },
    scriptSettings: {
      foundation: {
        ...defaultSettings.foundation,
        ...(rawSettings.foundation || {}),
        targetAudience: String(rawSettings.foundation?.targetAudience || ''),
        audienceCharacteristics: String(rawSettings.foundation?.audienceCharacteristics || ''),
        ...normalizeCreatorDurationPreset(
          rawSettings.foundation?.durationPreset,
          rawSettings.foundation?.customDurationSeconds
        ),
      },
      hookAndRetention: {
        ...defaultSettings.hookAndRetention,
        ...(rawSettings.hookAndRetention || {}),
      },
      voiceAndCharacter: {
        ...defaultSettings.voiceAndCharacter,
        ...(rawSettings.voiceAndCharacter || {}),
      },
      productionSupport: {
        ...defaultSettings.productionSupport,
        ...(rawSettings.productionSupport || {}),
        autoOutputMode:
          typeof rawSettings.productionSupport?.autoOutputMode === 'boolean'
            ? rawSettings.productionSupport.autoOutputMode
            : defaultSettings.productionSupport.autoOutputMode,
      },
    },
  };
}

export function loadCreatorProjects(): CreatorProject[] {
  try {
    const raw = localStorage.getItem(CREATOR_PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeCreatorProject)
      .filter((p): p is CreatorProject => p !== null)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export function saveCreatorProjects(projects: CreatorProject[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    persistJsonWithQuotaPruning(
      localStorage,
      CREATOR_PROJECTS_STORAGE_KEY,
      projects.slice(0, 25),
      sanitizeProjectForStorage
    );
  } catch {
    // ignore storage errors
  }
}

export function upsertCreatorProject(
  projects: CreatorProject[],
  incoming: CreatorProject
): CreatorProject[] {
  const updated: CreatorProject = {
    ...incoming,
    mode: 'creator',
    updatedAt: Date.now(),
  };
  const rest = projects.filter((p) => p.projectId !== updated.projectId);
  return [updated, ...rest].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 25);
}

export function duplicateCreatorProject(source: CreatorProject): CreatorProject {
  const now = Date.now();
  return {
    ...JSON.parse(JSON.stringify(sanitizeProjectForStorage(source))),
    projectId: createCreatorId('proj'),
    projectName: `${source.projectName || 'Proyek'} (Salinan)`,
    createdAt: now,
    updatedAt: now,
  };
}

export function renameCreatorProject(
  projects: CreatorProject[],
  projectId: string,
  nextName: string
): CreatorProject[] {
  const trimmed = nextName.trim();
  if (!trimmed) return projects;
  return projects.map((p) =>
    p.projectId === projectId ? { ...p, projectName: trimmed, updatedAt: Date.now() } : p
  );
}

export function deleteCreatorProject(
  projects: CreatorProject[],
  projectId: string
): CreatorProject[] {
  return projects.filter((p) => p.projectId !== projectId);
}

/**
 * Sorts Daftar Bahan from newest to oldest (top-to-bottom) without mutating input array.
 */
export function sortCreatorSourcesNewestFirst(
  sources: CreatorInputSource[]
): CreatorInputSource[] {
  return sources
    .map((src, idx) => ({ src, idx }))
    .sort((a, b) => {
      const diff = (b.src.createdAt || 0) - (a.src.createdAt || 0);
      return diff !== 0 ? diff : a.idx - b.idx;
    })
    .map((entry) => entry.src);
}

/**
 * Returns true if a creator project has meaningful progress AND has not completed script generation yet.
 * Finished projects (scriptVersions.length > 0) belong in Riwayat Skrip rather than Proyek Tersimpan.
 */
export function isCreatorProjectUnfinished(project: CreatorProject): boolean {
  if (!project || project.mode !== 'creator') return false;
  if (Array.isArray(project.scriptVersions) && project.scriptVersions.length > 0) {
    return false;
  }
  const hasTopic = Boolean(
    project.brief?.topicAndCore?.mainTopic?.trim() ||
      project.brief?.topicAndCore?.workingTitle?.trim()
  );
  return (
    (Array.isArray(project.inputSources) && project.inputSources.length > 0) ||
    hasTopic ||
    Boolean(project.isBriefApproved) ||
    (Boolean(project.projectName) && project.projectName !== 'Proyek Konten Baru')
  );
}

/**
 * Filters a project list to only unfinished drafts sorted by most recently updated.
 */
export function getIncompleteCreatorProjects(projects: CreatorProject[]): CreatorProject[] {
  return projects
    .filter((p) => p && p.mode === 'creator' && (!p.scriptVersions || p.scriptVersions.length === 0))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function loadActiveCreatorProject(): CreatorProject | null {
  try {
    const raw = localStorage.getItem(CREATOR_ACTIVE_PROJECT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return normalizeCreatorProject(parsed);
  } catch {
    return null;
  }
}

export function saveActiveCreatorProject(project: CreatorProject): void {
  try {
    localStorage.setItem(
      CREATOR_ACTIVE_PROJECT_STORAGE_KEY,
      JSON.stringify(sanitizeProjectForStorage(project))
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/**
 * Computes smooth 0% -> 100% progress and active stage index (0..3)
 * for the floating Konten Kreator script generation modal.
 */
export function resolveCreatorGenerationProgress(params: {
  elapsedMs: number;
  targetDurationSeconds: number;
  isFinishing: boolean;
}): { percent: number; stageIndex: number; estimatedTotalMs: number } {
  const safeDurationSec = Math.max(15, Number(params.targetDurationSeconds) || 60);
  // Longer creator scripts run outline + multi-batch writing + expansion passes
  const estimatedTotalMs = Math.min(90000, Math.max(10000, 9000 + safeDurationSec * 65));

  if (params.isFinishing) {
    return { percent: 100, stageIndex: 3, estimatedTotalMs };
  }

  const elapsed = Math.max(0, params.elapsedMs);
  let percent = 0;
  if (elapsed < estimatedTotalMs * 0.85) {
    const ratio = elapsed / (estimatedTotalMs * 0.85);
    percent = Math.floor(ratio * 85);
  } else if (elapsed < estimatedTotalMs * 1.35) {
    const overtime = elapsed - estimatedTotalMs * 0.85;
    const ratio = Math.min(1, overtime / (estimatedTotalMs * 0.5));
    percent = Math.floor(85 + ratio * 10);
  } else {
    const creep = Math.min(3, Math.floor((elapsed - estimatedTotalMs * 1.35) / 1500));
    percent = Math.min(98, 95 + creep);
  }

  const stageIndex =
    percent >= 85 ? 3 : percent >= 60 ? 2 : percent >= 25 ? 1 : 0;

  return { percent, stageIndex, estimatedTotalMs };
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { name?: string; code?: string; message?: string };
  if (anyErr.name === 'AbortError' || anyErr.code === 'ABORT_ERR') return true;
  const msg = String(anyErr.message || '').toLowerCase();
  return msg.includes('aborted') || msg.includes('dibatalkan');
}

export type CreatorScanAccordionSection = 'savedProjects' | 'history' | null;

/**
 * Toggles a collapsible section on Scan Input ensuring at most 1 section is open at a time.
 */
export function toggleCreatorAccordionSection(
  current: CreatorScanAccordionSection,
  target: Exclude<CreatorScanAccordionSection, null>
): CreatorScanAccordionSection {
  return current === target ? null : target;
}

/**
 * Reconciles the unfinished "Project Tersimpan" list when an active project updates:
 * - Finished projects (scriptVersions.length > 0) are removed from unfinished saved projects
 *   because they belong in Riwayat Skrip.
 * - Unfinished projects with meaningful progress are upserted and sorted newest first.
 * - Empty untouched drafts are ignored without altering existing unfinished projects.
 */
export function reconcileSavedCreatorProjects(
  projects: CreatorProject[],
  activeProject: CreatorProject
): CreatorProject[] {
  const existingIncomplete = getIncompleteCreatorProjects(projects);
  if (!activeProject || activeProject.mode !== 'creator') {
    return existingIncomplete;
  }
  if (Array.isArray(activeProject.scriptVersions) && activeProject.scriptVersions.length > 0) {
    return existingIncomplete.filter((p) => p.projectId !== activeProject.projectId);
  }
  if (isCreatorProjectUnfinished(activeProject)) {
    return getIncompleteCreatorProjects(upsertCreatorProject(existingIncomplete, activeProject));
  }
  return existingIncomplete;
}

/**
 * Builds a CreatorInputSource from a text draft when user triggers Scan Input.
 */
export function createTextSourceFromDraft(params: {
  text: string;
  title?: string;
  goal: NonNullable<CreatorInputSource['metadata']>['textGoal'];
  createdAt?: number;
}): CreatorInputSource {
  const clean = (params.text || '').trim();
  const titleTrim = (params.title || '').trim();
  const goalLabel = params.goal || 'Buat skrip dari ide';
  const label =
    titleTrim || `${goalLabel} (${clean.slice(0, 32)}${clean.length > 32 ? '...' : ''})`;
  return {
    id: createCreatorId('src'),
    type: 'text',
    sourceName: label,
    extractedContent: clean,
    status: 'success',
    createdAt: params.createdAt ?? Date.now(),
    metadata: {
      textGoal: goalLabel,
    },
  };
}

