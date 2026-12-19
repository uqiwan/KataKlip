/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PlatformTarget } from './clipcut';

export type AppMode = 'affiliate' | 'creator';
export type CreatorStep = 1 | 2 | 3 | 4 | 5;

export type CreatorInputType = 'text' | 'url' | 'file' | 'audio' | 'video' | 'image';

export type CreatorInputStatus =
  | 'waiting'
  | 'processing'
  | 'success'
  | 'error'
  | 'attention';

export type CreatorTextGoal =
  | 'Buat skrip dari ide'
  | 'Perbaiki skrip lama'
  | 'Tulis ulang skrip'
  | 'Ringkas menjadi narasi'
  | 'Kembangkan materi menjadi konten baru';

export type CreatorUrlRefType =
  | 'Artikel atau blog'
  | 'Video YouTube'
  | 'Posting media sosial'
  | 'Konten kompetitor'
  | 'Konten inspirasi'
  | 'Halaman web lainnya';

export type CreatorVideoGoal =
  | 'Buat narasi berdasarkan video'
  | 'Buat voice over berdasarkan adegan'
  | 'Analisis isi video'
  | 'Perbaiki narasi yang sudah ada';

export interface CreatorInputSource {
  id: string;
  type: CreatorInputType;
  sourceName: string;
  extractedContent: string;
  status: CreatorInputStatus;
  errorMessage?: string;
  createdAt: number;
  metadata?: {
    textGoal?: CreatorTextGoal;
    url?: string;
    urlRefType?: CreatorUrlRefType;
    urlPlatform?: string;
    fileType?: string;
    fileSize?: number;
    extractionMethod?: string;
    limitations?: string;
    durationSeconds?: number;
    videoGoal?: CreatorVideoGoal;
    videoDimensions?: string;
    analyzedVisual?: boolean;
    analyzedAudio?: boolean;
    transcript?: string;
    visualSummary?: string;
    previewUrl?: string;
    mimeType?: string;
    /** Temporary retry payload kept in memory only (not persisted to localStorage) */
    retryPayload?: {
      rawUrl?: string;
      urlRefType?: CreatorUrlRefType;
      base64Data?: string;
      mimeType?: string;
      fileName?: string;
      fileSize?: number;
      videoGoal?: CreatorVideoGoal;
      durationSeconds?: number;
      frames?: Array<{ timestampSec: number; base64Data: string; mimeType: string }>;
    };
  };
}

export type AudienceOrigin =
  | 'Berdasarkan informasi input'
  | 'Berdasarkan referensi sumber'
  | 'Berdasarkan asumsi AI'
  | 'Berdasarkan kombinasi beberapa sumber'
  | 'Belum diketahui';

export type CreatorContentKind =
  | 'Edukasi'
  | 'Inspirasi'
  | 'Hiburan'
  | 'Tutorial'
  | 'Storytelling'
  | 'Review'
  | 'Promosi'
  | 'Opini';

export interface CreatorBriefSourceSummary {
  sourceId: string;
  sourceName: string;
  sourceType: CreatorInputType;
  status: CreatorInputStatus;
  summary: string;
  keyFacts: string[];
  limitations?: string;
}

export interface CreatorBrief {
  inputSummary: {
    totalSources: number;
    analyzedCount: number;
    failedCount: number;
    combinedSummary: string;
    importantExtractedInfo: string[];
    failedSources: string[];
    conflictWarnings: string[];
    lowRelevanceWarnings: string[];
    limitationNotes: string[];
    perSource: CreatorBriefSourceSummary[];
  };
  topicAndCore: {
    mainTopic: string;
    subTopics: string[];
    workingTitle: string;
    appUnderstandingSummary: string;
    coreMessage: string;
    angle: string;
    valueProposition: string;
    contentGoal: string;
  };
  keyPoints: {
    points: string[];
    discussionOrder: string[];
    factsAndNumbers: string[];
    supportingExamples: string[];
    relevantQuotes: string[];
    sourceReferences: string[];
    depthLevel: 'Ringkas' | 'Menengah' | 'Mendalam';
    pointsToExpand: string[];
    pointsToOmit: string[];
    unverifiedMarkers: string[];
  };
  targetAudience: {
    ageRange: string;
    gender: string;
    location: string;
    knowledgeLevel: string;
    interests: string[];
    audienceSituation: string;
    expectedOutcome: string;
    mainProblems: string[];
    needs: string[];
    motivations: string[];
    consumptionHabits: string;
    audienceOrigin: AudienceOrigin;
    assumptionNotes?: string;
  };
  categoryAndNiche: {
    category: string;
    subNiche: string;
    contentType: CreatorContentKind;
  };
}

export type CreatorGoal =
  | 'Informasi'
  | 'Edukasi'
  | 'Hiburan'
  | 'Branding'
  | 'Engagement'
  | 'Penjualan'
  | 'Review'
  | 'Storytelling'
  | 'Dokumentasi'
  | 'Persuasi';

export type CreatorSuccessMetric =
  | 'Views'
  | 'Watch time'
  | 'Retensi'
  | 'Komentar'
  | 'Share'
  | 'Follow atau subscribe'
  | 'Klik'
  | 'Konversi';

export type CreatorPlatform =
  | 'YouTube'
  | 'YouTube Shorts'
  | 'TikTok'
  | 'Instagram Reels'
  | 'Facebook'
  | 'Podcast'
  | 'Platform lainnya';

export type CreatorFormat =
  | 'Video pendek'
  | 'Video panjang'
  | 'Talking head'
  | 'Voice over'
  | 'Podcast'
  | 'Tutorial'
  | 'Iklan'
  | 'Livestream'
  | 'Video dokumenter'
  | 'Video storytelling';

export type CreatorOrientation =
  | 'Orientasi vertikal'
  | 'Orientasi horizontal'
  | 'Format audio saja'
  | 'Format video dengan narasi';

export type CreatorDurationPreset =
  | 15
  | 30
  | 45
  | 60
  | 90
  | 180
  | 300
  | 480
  | 600
  | 900
  | 1200
  | 'custom';

export type CreatorWpmPreset = 'slow' | 'normal' | 'fast' | 'custom';

export type CreatorHookKind =
  | 'Pertanyaan'
  | 'Masalah yang relatable'
  | 'Fakta mengejutkan'
  | 'Pernyataan kuat'
  | 'Cerita singkat'
  | 'Kesalahan umum'
  | 'Konflik'
  | 'Kontras'
  | 'Rasa penasaran'
  | 'Pengalaman atau pengamatan';

export type CreatorStructureKind =
  | 'Problem–Solution'
  | 'Storytelling'
  | 'Listicle'
  | 'Tutorial langkah demi langkah'
  | 'Before–After'
  | 'Myth–Fact'
  | 'Case Study'
  | 'Analisis'
  | 'Dokumenter'
  | 'Review'
  | 'Struktur bebas';

export type CreatorCtaKind =
  | 'Follow'
  | 'Subscribe'
  | 'Komentar'
  | 'Share'
  | 'Simpan video'
  | 'Klik tautan'
  | 'Beli produk'
  | 'Kunjungi website'
  | 'CTA custom';

export type CreatorCtaStyle = 'Halus' | 'Natural' | 'Persuasif' | 'Tegas';

export type CreatorTone =
  | 'Santai'
  | 'Serius'
  | 'Hangat'
  | 'Humoris'
  | 'Inspiratif'
  | 'Reflektif'
  | 'Persuasif'
  | 'Profesional'
  | 'Emosional'
  | 'Natural';

export type CreatorNarratorMode =
  | 'Kreator sendiri'
  | 'Narator'
  | 'AI voice'
  | 'Dialog beberapa karakter';

export type CreatorPov =
  | 'Orang pertama'
  | 'Orang kedua'
  | 'Orang ketiga'
  | 'Campuran';

export type CreatorOutputFormatMode =
  | 'narration_only'
  | 'with_production_notes'
  | 'full_storyboard';

export interface CreatorScriptSettings {
  // Prioritas 1: Fondasi Konten
  foundation: {
    primaryGoal: CreatorGoal;
    secondaryGoals: CreatorGoal[];
    expectedViewerAction: string;
    targetAudience?: string;
    audienceCharacteristics?: string;
    successMetrics: CreatorSuccessMetric[];
    platform: CreatorPlatform;
    format: CreatorFormat;
    orientation: CreatorOrientation;
    durationPreset: CreatorDurationPreset;
    customDurationSeconds: number;
    wpmPreset: CreatorWpmPreset;
    customWpm: number;
    speakingRatio: number; // 0.65 - 1.0 (accounts for pauses/visual cues)
    minWordsOverride?: number;
    maxWordsOverride?: number;
  };
  // Prioritas 2: Kerangka & Daya Tarik
  hookAndRetention: {
    hookType: CreatorHookKind;
    hookDurationSeconds: number;
    hookIntensity: 'Lembut' | 'Sedang' | 'Tinggi';
    openingStyle: string;
    useOpenLoop: boolean;
    useCuriosityGap: boolean;
    discussionPattern: string;
    retentionTriggers: string;
    midVideoQuestion: string;
    repeatKeyPoints: boolean;
    segmentTransitionStyle: string;
    perspectiveShift: string;
    payoffPlacement: 'Tengah & Akhir' | 'Akhir Video' | 'Bertahap per Segmen';
    structure: CreatorStructureKind;
    segmentCount: number;
    discussionOrderNote: string;
    conclusionPlacement: 'Akhir Video' | 'Sebelum CTA' | 'Ringkas di Akhir';
    ctaType: CreatorCtaKind;
    customCtaText: string;
    ctaPosition: 'Akhir Video' | 'Tengah & Akhir' | 'Awal & Akhir' | 'Tanpa CTA';
    ctaCount: number;
    ctaStyle: CreatorCtaStyle;
    ctaFirmness: 'Ringan' | 'Sedang' | 'Kuat';
  };
  // Prioritas 3: Gaya Bahasa & Karakter Kreator
  voiceAndCharacter: {
    tones: CreatorTone[];
    formality: 'Kasual' | 'Semi-Formal' | 'Formal';
    speechTone: string;
    language: string;
    dialect: string;
    slangUsage: 'Tidak ada' | 'Sedikit natural' | 'Cukup sering';
    technicalTerms: 'Hindari istilah rumit' | 'Seimbang dengan penjelasan' | 'Boleh teknis';
    humorLevel: 'Tanpa humor' | 'Ringan' | 'Aktif';
    sentenceLength: 'Pendek & punchy' | 'Sedang natural' | 'Variatif mengalir';
    creatorPersona: string;
    creatorName: string;
    narratorMode: CreatorNarratorMode;
    pov: CreatorPov;
    signatureVocabulary: string;
    signaturePhrases: string;
    voiceCharacter: string;
    sampleOldScript: string;
    avoidWords: string;
    requiredWords: string;
    openingRule: string;
    closingRule: string;
    claimRestrictions: string;
    specialInstructions: string;
  };
  // Prioritas 4: Pendukung Produksi
  productionSupport: {
    autoOutputMode?: boolean;
    outputMode: CreatorOutputFormatMode;
    includeBRoll: boolean;
    includeOverlayText: boolean;
    includeVisualCues: boolean;
    includeSfx: boolean;
    includeBgm: boolean;
    includePauseMarkers: boolean;
    includeIntonationEmphasis: boolean;
    includeExpressionCues: boolean;
    includeMovementCues: boolean;
    includeSceneBreakdown: boolean;
    // Brand & Sponsor (opsional)
    sponsorEnabled: boolean;
    brandName: string;
    productInfo: string;
    mandatoryMessage: string;
    allowedClaims: string;
    forbiddenClaims: string;
    sponsorNotes: string;
    promoDurationSeconds: number;
    promoPortion: 'Singkat (10%)' | 'Sedang (20%)' | 'Terintegrasi';
    promoDeliveryStyle: 'Soft integration' | 'Segmen khusus' | 'Storytelling';
    // SEO & Discoverability (opsional)
    seoEnabled: boolean;
    targetPrimaryKeyword: string;
    askTrendTips: boolean;
    // Akurasi & Sumber
    factsToVerify: string;
    referenceNotes: string;
    citationStyle: 'Terpisah di catatan produksi' | 'Sebutkan singkat secara lisan' | 'Tanpa penyebutan di narasi';
    markUnverifiedClaims: boolean;
    limitationNote: string;
  };
}

export interface CreatorScriptPreset {
  id: string;
  name: string;
  createdAt: number;
  settings: CreatorScriptSettings;
}

export interface CreatorScriptSegment {
  segmentNumber: number;
  segmentName: string;
  timeRange: string;
  narration: string;
  visualNote: string;
  overlayText: string;
  audioNote: string;
  expressionOrMovement?: string;
}

export interface CreatorSeoMetadata {
  primaryKeyword: string;
  secondaryKeywords: string[];
  videoTitle: string;
  videoDescription: string;
  hashtags: string[];
  searchPhrases: string[];
  keywordPlacementTips: string[];
  trendDisclaimer: string;
}

export type CreatorEngineId = 'creator-script-engine';

export interface CreatorScriptOutlineSegment {
  segmentNumber: number;
  segmentName: string;
  objective: string;
  keyIdeas: string[];
  targetWords: number;
  estimatedSeconds: number;
}

export interface CreatorScriptValidation {
  engineId: CreatorEngineId;
  targetDurationSeconds: number;
  targetWpm: number;
  targetWords: number;
  minWords: number;
  maxWords: number;
  actualWords: number;
  estimatedDurationSeconds: number;
  status: 'on_target' | 'near_target' | 'below_target' | 'above_target';
  statusLabel: string;
  hasOpeningHook: boolean;
  hasClosingPayoff: boolean;
  singleScriptVerified: boolean;
  briefAlignmentVerified: boolean;
  expandedSegments: boolean;
  issues: string[];
}

export interface CreatorScriptVersion {
  id: string;
  engineId?: CreatorEngineId;
  versionNumber: number;
  title: string;
  narration: string;
  segments: CreatorScriptSegment[];
  outline?: CreatorScriptOutlineSegment[];
  validation?: CreatorScriptValidation;
  targetDurationSeconds?: number;
  targetWpm?: number;
  targetWords?: number;
  cta: string;
  references: string[];
  accuracyNotes: {
    sourceFacts: string[];
    interpretationsOrOpinions: string[];
    unverifiedClaims: string[];
    limitations: string[];
  };
  seoMetadata?: CreatorSeoMetadata;
  hookOverlayText?: string;
  hookOverlayAlternatives?: string[];
  socialCaption?: string;
  outputMode: CreatorOutputFormatMode;
  wordCount: number;
  estimatedDurationSeconds: number;
  createdAt: number;
}

export interface CreatorProject {
  projectId: string;
  projectName: string;
  projectConfirmed?: boolean;
  platformTarget?: PlatformTarget;
  mode: 'creator';
  createdAt: number;
  updatedAt: number;
  currentStep: CreatorStep;
  isBriefApproved: boolean;
  inputSources: CreatorInputSource[];
  extractedContent: string;
  analysisResult: CreatorBrief | null;
  brief: CreatorBrief;
  scriptSettings: CreatorScriptSettings;
  scriptVersions: CreatorScriptVersion[];
  selectedScriptVersionId: string | null;
  finalNarration: string;
  productionNotes: string;
  references: string[];
}

export interface CreatorHistorySession {
  id: string;
  timestamp: number;
  title: string;
  category: string;
  scriptCount: number;
  project: CreatorProject;
}
