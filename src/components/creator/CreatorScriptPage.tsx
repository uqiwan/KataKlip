/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  Film,
  ListTree,
  Loader2,
  Lock,
  Mic,
  MoreVertical,
  PenLine,
  RotateCcw,
  Sliders,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  CreatorBrief,
  CreatorCtaKind,
  CreatorCtaStyle,
  CreatorDurationPreset,
  CreatorFormat,
  CreatorGoal,
  CreatorHookKind,
  CreatorNarratorMode,
  CreatorOrientation,
  CreatorOutputFormatMode,
  CreatorPlatform,
  CreatorPov,
  CreatorScriptPreset,
  CreatorScriptSettings,
  CreatorStructureKind,
  CreatorSuccessMetric,
  CreatorTone,
  CreatorWpmPreset,
} from '../../types/creator';
import {
  CREATOR_DURATION_OPTIONS,
  calculateCreatorWordTargets,
  createDefaultCreatorScriptSettings,
} from '../../utils/creatorHelpers';
import {
  deleteCreatorScriptPreset,
  deriveBriefAudienceDefaults,
  loadCreatorScriptPresets,
  recommendCreatorScriptSettings,
  recommendOutputModeForContext,
  saveCreatorScriptPreset,
} from '../../utils/creatorScriptPresets';
import {
  CREATOR_DIRECTIVE_CHIPS,
  OTHER_PLATFORMS,
  QUICK_SCRIPT_PRESETS,
  SCRIPT_GLOSSARY,
  SIMPLE_PLATFORM_CHIPS,
  appendCreatorDirective,
  applyAdaptiveDurationKey,
  computeModifiedFieldsMap,
  evaluateCreatorScriptWarnings,
  formatCompactDuration,
  getAdaptiveDurationChips,
  isOtherPlatform,
  mapSectionToStudioTab,
  resetCreatorScriptSection,
  resolveAdaptiveDurationKey,
  type CreatorAdvancedSectionId,
  type CreatorResetSectionKey,
  type CreatorScriptStudioTab,
  type GlossaryEntry,
} from '../../utils/creatorScriptUiState';
import { getOrderedDiscussionPoints } from '../../utils/creatorBriefUiHelpers';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ColorfulSelectMenu } from './ColorfulSelectMenu';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { scrollElementBelowGlobalHeader } from '../../utils/accordionScroll';
import {
  AiRecommendationModal,
  EstimateDetailSheet,
  FullConfigSummarySheet,
  GlossaryInfoSheet,
  PresetManagerModal,
  ResetSettingsConfirmModal,
} from './CreatorScriptSupportModals';
import {
  FieldLabelWithMeta,
  MultiSelectChipGroup,
  SegmentedControl,
  SliderWithSteppers,
  StepperInput,
  ToggleSwitchRow,
} from './ScriptMobileControls';

interface CreatorScriptPageProps {
  settings: CreatorScriptSettings;
  brief?: CreatorBrief | null;
  onChangeSettings: (next: CreatorScriptSettings) => void;
  hasGeneratedScript?: boolean;
  onGenerateScript: (variationNote?: string) => void;
  isGenerating: boolean;
  hasApiKey: boolean;
  onRequireApiKey: () => void;
  onShowToast?: (text: string, type?: 'success' | 'error' | 'info') => void;
  onBackToBrief?: () => void;
  onViewGeneratedScript?: () => void;
}

const GOALS: CreatorGoal[] = [
  'Edukasi',
  'Informasi',
  'Storytelling',
  'Hiburan',
  'Branding',
  'Engagement',
  'Review',
  'Penjualan',
  'Dokumentasi',
  'Persuasi',
];

const SUCCESS_METRICS: CreatorSuccessMetric[] = [
  'Watch time',
  'Retensi',
  'Views',
  'Komentar',
  'Share',
  'Follow atau subscribe',
  'Klik',
  'Konversi',
];

const FORMATS: CreatorFormat[] = [
  'Video pendek',
  'Video panjang',
  'Talking head',
  'Voice over',
  'Tutorial',
  'Video storytelling',
  'Video dokumenter',
  'Podcast',
  'Iklan',
  'Livestream',
];

const EXTRA_DURATION_OPTIONS: Array<{
  value: CreatorDurationPreset;
  label: string;
}> = CREATOR_DURATION_OPTIONS.map((opt) => ({
  value: opt.value,
  label: opt.label,
}));

const WPM_SEGMENTED_OPTIONS: Array<{ value: CreatorWpmPreset; label: string }> = [
  { value: 'slow', label: 'Lambat' },
  { value: 'normal', label: 'Normal' },
  { value: 'fast', label: 'Cepat' },
  { value: 'custom', label: 'Custom' },
];

const HOOK_TYPES: CreatorHookKind[] = [
  'Masalah yang relatable',
  'Pertanyaan',
  'Fakta mengejutkan',
  'Pernyataan kuat',
  'Cerita singkat',
  'Kesalahan umum',
  'Konflik',
  'Kontras',
  'Rasa penasaran',
  'Pengalaman atau pengamatan',
];

const STRUCTURES: CreatorStructureKind[] = [
  'Problem–Solution',
  'Storytelling',
  'Listicle',
  'Tutorial langkah demi langkah',
  'Before–After',
  'Myth–Fact',
  'Case Study',
  'Analisis',
  'Dokumenter',
  'Review',
  'Struktur bebas',
];

const CTA_TYPES: CreatorCtaKind[] = [
  'Simpan video',
  'Follow',
  'Subscribe',
  'Komentar',
  'Share',
  'Klik tautan',
  'Beli produk',
  'Kunjungi website',
  'CTA custom',
];

const CTA_STYLES: CreatorCtaStyle[] = ['Natural', 'Halus', 'Persuasif', 'Tegas'];

const TONES: CreatorTone[] = [
  'Santai',
  'Natural',
  'Hangat',
  'Serius',
  'Humoris',
  'Inspiratif',
  'Reflektif',
  'Persuasif',
  'Profesional',
  'Emosional',
];

const NARRATOR_MODES: CreatorNarratorMode[] = [
  'Kreator sendiri',
  'Narator',
  'AI voice',
  'Dialog beberapa karakter',
];

const POV_OPTIONS: CreatorPov[] = ['Orang pertama', 'Orang kedua', 'Orang ketiga', 'Campuran'];

const OUTPUT_MODE_ITEMS: Array<{
  value: CreatorOutputFormatMode;
  title: string;
  subtitle: string;
}> = [
  {
    value: 'narration_only',
    title: 'Narasi bersih siap baca',
    subtitle: 'Teks lisan murni tanpa tag produksi, langsung nyaman untuk Teleprompter',
  },
  {
    value: 'with_production_notes',
    title: 'Skrip dengan catatan produksi',
    subtitle: 'Narasi disertai penanda visual, teks overlay, dan arahan audio',
  },
  {
    value: 'full_storyboard',
    title: 'Skrip lengkap dengan storyboard sederhana',
    subtitle: 'Dibagi per segmen & adegan lengkap dengan arahan kamera dan B-roll',
  },
];

const HOOK_INTENSITY_SEGMENTED: Array<{ value: 'Lembut' | 'Sedang' | 'Tinggi'; label: string }> = [
  { value: 'Lembut', label: 'Ringan' },
  { value: 'Sedang', label: 'Sedang' },
  { value: 'Tinggi', label: 'Tinggi' },
];

const CTA_FIRMNESS_SEGMENTED: Array<{ value: 'Ringan' | 'Sedang' | 'Kuat'; label: string }> = [
  { value: 'Ringan', label: 'Ringan' },
  { value: 'Sedang', label: 'Sedang' },
  { value: 'Kuat', label: 'Tegas' },
];

const PAYOFF_OPTIONS: Array<{
  value: 'Tengah & Akhir' | 'Akhir Video' | 'Bertahap per Segmen';
  label: string;
}> = [
  { value: 'Akhir Video', label: 'Akhir Video' },
  { value: 'Tengah & Akhir', label: 'Tengah & Akhir' },
  { value: 'Bertahap per Segmen', label: 'Bertahap per Segmen' },
];

const CTA_POSITION_OPTIONS: Array<{
  value: 'Akhir Video' | 'Tengah & Akhir' | 'Awal & Akhir' | 'Tanpa CTA';
  label: string;
}> = [
  { value: 'Akhir Video', label: 'Akhir Video' },
  { value: 'Tengah & Akhir', label: 'Tengah & Akhir' },
  { value: 'Awal & Akhir', label: 'Awal & Akhir' },
  { value: 'Tanpa CTA', label: 'Tanpa CTA' },
];

const FORMALITY_OPTIONS: Array<{ value: 'Kasual' | 'Semi-Formal' | 'Formal'; label: string }> = [
  { value: 'Kasual', label: 'Kasual' },
  { value: 'Semi-Formal', label: 'Semi-Formal' },
  { value: 'Formal', label: 'Formal' },
];

const SLANG_OPTIONS: Array<{ value: 'Tidak ada' | 'Sedikit natural' | 'Cukup sering'; label: string }> = [
  { value: 'Tidak ada', label: 'Tidak ada' },
  { value: 'Sedikit natural', label: 'Sedikit' },
  { value: 'Cukup sering', label: 'Sering' },
];

const TECH_TERM_OPTIONS: Array<{
  value: 'Hindari istilah rumit' | 'Seimbang dengan penjelasan' | 'Boleh teknis';
  label: string;
}> = [
  { value: 'Hindari istilah rumit', label: 'Hindari istilah rumit' },
  { value: 'Seimbang dengan penjelasan', label: 'Seimbang dengan penjelasan' },
  { value: 'Boleh teknis', label: 'Boleh teknis' },
];

const SENTENCE_LEN_OPTIONS: Array<{
  value: 'Pendek & punchy' | 'Sedang natural' | 'Variatif mengalir';
  label: string;
}> = [
  { value: 'Pendek & punchy', label: 'Pendek & punchy' },
  { value: 'Sedang natural', label: 'Sedang natural' },
  { value: 'Variatif mengalir', label: 'Variatif mengalir' },
];

const ORIENTATION_SEGMENTED: Array<{
  value: 'Orientasi vertikal' | 'Orientasi horizontal';
  label: string;
}> = [
  { value: 'Orientasi vertikal', label: 'Vertikal (9:16)' },
  { value: 'Orientasi horizontal', label: 'Horizontal (16:9)' },
];

const ALL_ORIENTATION_OPTIONS: Array<{ value: CreatorOrientation; label: string }> = [
  { value: 'Orientasi vertikal', label: 'Orientasi vertikal (9:16)' },
  { value: 'Orientasi horizontal', label: 'Orientasi horizontal (16:9)' },
  { value: 'Format video dengan narasi', label: 'Format video dengan narasi' },
  { value: 'Format audio saja', label: 'Format audio saja (Podcast)' },
];

const CITATION_STYLE_OPTIONS: Array<{
  value: 'Terpisah di catatan produksi' | 'Sebutkan singkat secara lisan' | 'Tanpa penyebutan di narasi';
  label: string;
}> = [
  {
    value: 'Terpisah di catatan produksi',
    label: 'Terpisah di catatan produksi (tidak masuk teleprompter)',
  },
  {
    value: 'Sebutkan singkat secara lisan',
    label: 'Sebutkan singkat di narasi lisan',
  },
  {
    value: 'Tanpa penyebutan di narasi',
    label: 'Tanpa penyebutan sumber di narasi',
  },
];

const STUDIO_TABS: Array<{
  id: CreatorScriptStudioTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'foundation', label: 'Platform & Durasi', icon: Sliders },
  { id: 'content', label: 'Isi & Alur Skrip', icon: Film },
  { id: 'voice', label: 'Gaya & Produksi', icon: Mic },
];

const INPUT_BASE_CLASS =
  'w-full min-h-11 px-3 py-2 rounded-xl text-xs sm:text-[13px] bg-white dark:bg-zinc-900/90 border border-slate-200/90 dark:border-zinc-700/80 text-[#0F1E45] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 transition-colors';

const TEXTAREA_BASE_CLASS =
  'w-full px-3 py-2 rounded-xl text-xs sm:text-[13px] bg-white dark:bg-zinc-900/90 border border-slate-200/90 dark:border-zinc-700/80 text-[#0F1E45] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 leading-relaxed focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 transition-colors';

export const CreatorScriptPage: React.FC<CreatorScriptPageProps> = ({
  settings,
  brief,
  onChangeSettings,
  hasGeneratedScript = false,
  onGenerateScript,
  isGenerating,
  hasApiKey,
  onRequireApiKey,
  onShowToast,
  onBackToBrief,
  onViewGeneratedScript,
}) => {
  const [activeTab, setActiveTab] = useState<CreatorScriptStudioTab>('foundation');
  const [showFormatExtras, setShowFormatExtras] = useState<boolean>(false);
  const [showRetentionNotes, setShowRetentionNotes] = useState<boolean>(false);
  const [showProductionExtras, setShowProductionExtras] = useState<boolean>(() =>
    Boolean(settings.productionSupport?.sponsorEnabled || settings.productionSupport?.seoEnabled)
  );

  // Popover & Modal / Sheet states
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [fullSummaryOpen, setFullSummaryOpen] = useState(false);
  const [estimateSheetOpen, setEstimateSheetOpen] = useState(false);
  const [glossaryEntry, setGlossaryEntry] = useState<GlossaryEntry | null>(null);
  const [otherPlatformOpen, setOtherPlatformOpen] = useState(false);
  const [otherDurationOpen, setOtherDurationOpen] = useState(false);

  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [presets, setPresets] = useState<CreatorScriptPreset[]>(() => loadCreatorScriptPresets());

  const [highlightedFieldId, setHighlightedFieldId] = useState<string | null>(null);
  const [pendingJumpTarget, setPendingJumpTarget] = useState<{ fieldId: string } | null>(null);

  const overflowRef = useRef<HTMLDivElement>(null);
  const platformBlockRef = useRef<HTMLDivElement>(null);
  const durationBlockRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!overflowMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        setOverflowMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOverflowMenuOpen(false);
    };
    document.addEventListener('click', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [overflowMenuOpen]);

  useEffect(() => {
    if (!otherPlatformOpen && !otherDurationOpen) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (otherPlatformOpen && platformBlockRef.current && !platformBlockRef.current.contains(target)) {
        setOtherPlatformOpen(false);
      }
      if (otherDurationOpen && durationBlockRef.current && !durationBlockRef.current.contains(target)) {
        setOtherDurationOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOtherPlatformOpen(false);
        setOtherDurationOpen(false);
      }
    };
    document.addEventListener('click', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [otherPlatformOpen, otherDurationOpen]);

  useEffect(() => {
    if (!pendingJumpTarget) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(pendingJumpTarget.fieldId);
      if (el) {
        scrollElementBelowGlobalHeader(el, 16);
        setHighlightedFieldId(pendingJumpTarget.fieldId);
        window.setTimeout(() => {
          setHighlightedFieldId((curr) =>
            curr === pendingJumpTarget.fieldId ? null : curr
          );
        }, 1600);
      }
      setPendingJumpTarget(null);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [pendingJumpTarget, activeTab, showFormatExtras, showRetentionNotes, showProductionExtras]);

  const modifiedMap = useMemo(() => computeModifiedFieldsMap(settings), [settings]);
  const combinationWarnings = useMemo(() => evaluateCreatorScriptWarnings(settings), [settings]);

  const orderedBriefPoints = useMemo(() => {
    if (!brief) return [];
    const omitSet = new Set(
      (brief.keyPoints.pointsToOmit || []).map((item) => item.trim().toLowerCase())
    );
    return getOrderedDiscussionPoints(
      brief.keyPoints.points || [],
      brief.keyPoints.discussionOrder || []
    ).filter((p) => !omitSet.has(p.trim().toLowerCase()));
  }, [brief]);

  const autoOutputRec = useMemo(
    () =>
      recommendOutputModeForContext(
        settings.foundation.platform,
        settings.foundation.primaryGoal,
        settings.foundation.format
      ),
    [settings.foundation.platform, settings.foundation.primaryGoal, settings.foundation.format]
  );

  const isAutoOutputEnabled = settings.productionSupport.autoOutputMode !== false;
  const briefAudienceDefaults = useMemo(() => deriveBriefAudienceDefaults(brief), [brief]);

  const aiRecommendation = useMemo(
    () =>
      recommendCreatorScriptSettings({
        primaryGoal: settings.foundation.primaryGoal,
        platform: settings.foundation.platform,
        currentSettings: settings,
        brief,
      }),
    [settings, brief]
  );

  const updateFoundation = (patch: Partial<CreatorScriptSettings['foundation']>) => {
    const nextFoundation = { ...settings.foundation, ...patch };
    let nextProd = settings.productionSupport;
    if (settings.productionSupport.autoOutputMode !== false) {
      const nextRec = recommendOutputModeForContext(
        nextFoundation.platform,
        nextFoundation.primaryGoal,
        nextFoundation.format
      );
      nextProd = {
        ...settings.productionSupport,
        autoOutputMode: true,
        outputMode: nextRec.outputMode,
      };
    }
    onChangeSettings({
      ...settings,
      foundation: nextFoundation,
      productionSupport: nextProd,
    });
  };

  const updateHook = (patch: Partial<CreatorScriptSettings['hookAndRetention']>) =>
    onChangeSettings({
      ...settings,
      hookAndRetention: { ...settings.hookAndRetention, ...patch },
    });

  const updateVoice = (patch: Partial<CreatorScriptSettings['voiceAndCharacter']>) =>
    onChangeSettings({
      ...settings,
      voiceAndCharacter: { ...settings.voiceAndCharacter, ...patch },
    });

  const updateProd = (patch: Partial<CreatorScriptSettings['productionSupport']>) =>
    onChangeSettings({
      ...settings,
      productionSupport: { ...settings.productionSupport, ...patch },
    });

  const handleApplyAiRecommendation = () => {
    onChangeSettings(aiRecommendation.recommendedSettings);
    setAiModalOpen(false);
    onShowToast?.('Rekomendasi konfigurasi AI diterapkan!', 'success');
  };

  const handleSavePreset = (name: string) => {
    const next = saveCreatorScriptPreset(name, settings, presets);
    setPresets(next);
    onShowToast?.(`Preset "${name.trim() || 'Preset Skrip'}" tersimpan!`, 'success');
  };

  const handleApplyPreset = (preset: CreatorScriptPreset) => {
    onChangeSettings(preset.settings);
    setPresetModalOpen(false);
    onShowToast?.(`Preset "${preset.name}" diterapkan.`, 'success');
  };

  const handleDeletePreset = (id: string) => {
    const next = deleteCreatorScriptPreset(id, presets);
    setPresets(next);
    onShowToast?.('Preset dihapus.', 'info');
  };

  const handleConfirmReset = () => {
    onChangeSettings(createDefaultCreatorScriptSettings());
    setResetConfirmOpen(false);
    onShowToast?.('Pengaturan dikembalikan ke setelan default.', 'info');
  };

  const handleResetCurrentTab = () => {
    const sectionMap: Record<
      CreatorScriptStudioTab,
      { key: CreatorResetSectionKey; label: string }
    > = {
      foundation: { key: 'foundation', label: 'Platform & Durasi' },
      content: { key: 'hookAndRetention', label: 'Isi & Alur Skrip' },
      voice: { key: 'voiceAndCharacter', label: 'Gaya & Produksi' },
    };
    const target = sectionMap[activeTab];
    let next = resetCreatorScriptSection(settings, target.key);
    if (activeTab === 'voice') {
      next = resetCreatorScriptSection(next, 'productionSupport');
    }
    onChangeSettings(next);
    onShowToast?.(`Bagian ${target.label} dikembalikan ke setelan awal.`, 'info');
  };

  const handleFillAudienceFromBrief = () => {
    updateFoundation({
      targetAudience: briefAudienceDefaults.targetAudience || settings.foundation.targetAudience || '',
      audienceCharacteristics:
        briefAudienceDefaults.audienceCharacteristics ||
        settings.foundation.audienceCharacteristics ||
        '',
    });
    onShowToast?.('Info audiens diambil dari Racik Brief.', 'info');
  };

  const navigateToField = (tab: CreatorScriptStudioTab, fieldId: string, openOptional = false) => {
    setActiveTab(tab);
    if (openOptional) {
      if (tab === 'foundation') setShowFormatExtras(true);
      if (tab === 'content') setShowRetentionNotes(true);
      if (tab === 'voice') setShowProductionExtras(true);
    }
    setPendingJumpTarget({ fieldId });
  };

  const handleJumpFromWarning = (
    section: CreatorAdvancedSectionId,
    openOptional: boolean | undefined,
    fieldId: string
  ) => {
    const targetTab = mapSectionToStudioTab(section, fieldId);
    navigateToField(targetTab, fieldId, Boolean(openOptional));
  };

  const durationChips = useMemo(
    () => getAdaptiveDurationChips(settings.foundation.platform),
    [settings.foundation.platform]
  );

  const activeDurationKey = resolveAdaptiveDurationKey(
    settings.foundation.platform,
    settings.foundation.durationPreset,
    settings.foundation.customDurationSeconds
  );

  const activeWordTargets = calculateCreatorWordTargets(settings.foundation);
  const platformIsOther = isOtherPlatform(settings.foundation.platform);

  const fieldHighlightClass = (fieldId: string) =>
    highlightedFieldId === fieldId
      ? 'ring-2 ring-violet-500/70 rounded-xl p-1.5 -m-1.5 transition-all duration-300'
      : '';

  const selectedVisualCount = [
    settings.productionSupport.includeBRoll,
    settings.productionSupport.includeOverlayText,
    settings.productionSupport.includeVisualCues,
    settings.productionSupport.includeExpressionCues,
    settings.productionSupport.includeMovementCues,
    settings.productionSupport.includeSceneBreakdown,
  ].filter(Boolean).length;

  const selectedAudioCount = [
    settings.productionSupport.includeSfx,
    settings.productionSupport.includeBgm,
    settings.productionSupport.includePauseMarkers,
    settings.productionSupport.includeIntonationEmphasis,
  ].filter(Boolean).length;

  const currentOrientationSegValue: 'Orientasi vertikal' | 'Orientasi horizontal' =
    settings.foundation.orientation === 'Orientasi horizontal'
      ? 'Orientasi horizontal'
      : 'Orientasi vertikal';

  const triggerPrimaryAction = () => {
    if (!hasApiKey) {
      onRequireApiKey();
      return;
    }
    onGenerateScript();
  };

  return (
    <div className="flex-1 flex flex-col gap-4">
      <div className="space-y-4">

      {/* 1. STRIP PRESET CEPAT & SARAN AI */}
      <section
        data-testid="creator-top-controls-card"
        aria-label="Preset Cepat Konten Kreator"
        className={`${GLOBAL_THEME_SURFACES.card} p-3.5 sm:p-4 space-y-2.5`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 inline-flex items-center justify-center shrink-0">
              <Zap className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white truncate">
                Preset Cepat
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                1-klik isi otomatis setelan optimal sesuai platform
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="creator-estimate-detail-btn"
              onClick={() => setEstimateSheetOpen(true)}
              className="hidden sm:inline-flex min-h-9 px-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 items-center cursor-pointer transition-colors whitespace-nowrap"
            >
              Hitungan
            </button>
            <button
              type="button"
              data-testid="creator-config-summary-detail-btn"
              onClick={() => setFullSummaryOpen(true)}
              className="hidden sm:inline-flex min-h-9 px-2.5 rounded-xl text-xs font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40 items-center cursor-pointer transition-colors whitespace-nowrap"
            >
              Setelan
            </button>
            <button
              type="button"
              data-testid="creator-ai-recommend-btn"
              onClick={() => setAiModalOpen(true)}
              className={`interactive-btn min-h-9 px-3 rounded-xl ${GLOBAL_THEME_SURFACES.secondaryBtn} text-violet-700 dark:text-violet-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Saran AI</span>
            </button>

            <div ref={overflowRef} className="relative">
              <button
                type="button"
                data-testid="creator-header-more-btn"
                aria-haspopup="menu"
                aria-expanded={overflowMenuOpen}
                aria-label="Menu preset dan reset"
                onClick={() => setOverflowMenuOpen((prev) => !prev)}
                className={`w-9 h-9 rounded-xl ${GLOBAL_THEME_SURFACES.mutedBtn} flex items-center justify-center cursor-pointer`}
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {overflowMenuOpen && (
                <div
                  role="menu"
                  data-testid="creator-header-more-menu"
                  className="absolute right-0 mt-1.5 w-56 bg-white dark:bg-[#141A29] border border-slate-200/95 dark:border-zinc-800 rounded-xl shadow-xl p-1.5 z-50 space-y-1 animate-in fade-in slide-in-from-top-1 duration-150"
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="creator-preset-btn"
                    onClick={() => {
                      setOverflowMenuOpen(false);
                      setPresetModalOpen(true);
                    }}
                    className="w-full min-h-10 px-2.5 rounded-lg text-left text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                    <span>Simpan &amp; Kelola Preset</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="creator-reset-btn"
                    onClick={() => {
                      setOverflowMenuOpen(false);
                      setResetConfirmOpen(true);
                    }}
                    className="w-full min-h-10 px-2.5 rounded-lg text-left text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>Reset Semua Pengaturan</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div
          data-testid="creator-quick-presets-strip"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2"
        >
          {QUICK_SCRIPT_PRESETS.map((tpl) => {
            const active = tpl.matches(settings);
            return (
              <button
                key={tpl.id}
                type="button"
                data-testid={tpl.id}
                onClick={() => {
                  onChangeSettings(tpl.apply(settings, brief));
                  onShowToast?.(`Preset "${tpl.label}" diterapkan.`, 'success');
                }}
                className={`interactive-btn min-h-[42px] text-left px-3 py-2 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                  active
                    ? 'bg-violet-50/90 dark:bg-violet-950/45 border-violet-500 dark:border-violet-400 ring-1 ring-violet-500/20'
                    : 'bg-slate-50/60 dark:bg-zinc-900/50 border-slate-200/90 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                }`}
              >
                <span
                  className={`text-xs font-bold leading-tight truncate ${
                    active
                      ? 'text-violet-800 dark:text-violet-200'
                      : 'text-[#0F1E45] dark:text-white'
                  }`}
                >
                  {tpl.label}
                </span>
                {active && (
                  <span className="w-4 h-4 rounded-full bg-violet-600 text-white flex items-center justify-center shrink-0">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}

          {presets.map((saved) => (
            <button
              key={saved.id}
              type="button"
              onClick={() => handleApplyPreset(saved)}
              className="interactive-btn min-h-[42px] text-left px-3 py-2 rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-900/50 hover:border-slate-300 dark:hover:border-zinc-700 text-[#0F1E45] dark:text-white flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
              <span className="text-xs font-bold truncate">{saved.name}</span>
            </button>
          ))}
        </div>
      </section>

      {/* 2. WORKSPACE UTAMA STUDIO 3 TAB */}
      <div className="w-full space-y-2.5 sm:space-y-3.5">
        {/* Page 5-Style Tab Strip */}
        <div
          role="tablist"
          aria-label="Bagian Pengaturan Skrip"
          data-testid="creator-studio-tabs"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 select-none w-full"
        >
          {STUDIO_TABS.map((tab) => {
            const IconComp = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`creator-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[38px] px-1.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 min-w-0 cursor-pointer transition-all whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs ring-1 ring-violet-300/80 dark:ring-violet-700/80'
                    : 'text-slate-700 dark:text-zinc-200 hover:bg-white/70 dark:hover:bg-zinc-800/70'
                }`}
              >
                <IconComp
                  className={`w-3.5 h-3.5 shrink-0 ${
                    active ? 'text-violet-600 dark:text-violet-400' : 'text-slate-500 dark:text-zinc-400'
                  }`}
                />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className={`w-full ${GLOBAL_THEME_SURFACES.card} overflow-hidden`}>

          {/* =============================================================== */}
          {/* TAB 1: PLATFORM & DURASI                                        */}
          {/* =============================================================== */}
          {activeTab === 'foundation' && (
            <div
              role="tabpanel"
              aria-labelledby="creator-tab-foundation"
              data-testid="creator-panel-foundation"
              className="p-4 sm:p-5 divide-y divide-slate-100 dark:divide-zinc-800/80 animate-in fade-in duration-150"
            >
              {/* Platform & Durasi Adaptif */}
              <div className="pb-4 space-y-3.5">
                <div
                  id="simple-field-platform"
                  ref={platformBlockRef}
                  className={fieldHighlightClass('simple-field-platform')}
                >
                  <FieldLabelWithMeta label="Platform" modified={modifiedMap.foundation.platform} />
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {SIMPLE_PLATFORM_CHIPS.map((chip) => {
                      const isOtherChip = chip.key === 'other';
                      const selected = isOtherChip
                        ? platformIsOther
                        : settings.foundation.platform === chip.key;
                      const displayLabel =
                        isOtherChip && platformIsOther
                          ? `Lainnya · ${
                              settings.foundation.platform === 'YouTube Shorts'
                                ? 'YT Shorts'
                                : settings.foundation.platform === 'Platform lainnya'
                                ? 'Lainnya'
                                : settings.foundation.platform
                            }`
                          : chip.label;

                      return (
                        <button
                          key={chip.key}
                          type="button"
                          data-testid={`creator-platform-chip-${chip.key}`}
                          aria-pressed={selected}
                          aria-expanded={isOtherChip ? otherPlatformOpen : undefined}
                          onClick={() => {
                            if (isOtherChip) {
                              setOtherDurationOpen(false);
                              setOtherPlatformOpen((prev) => !prev);
                            } else {
                              setOtherPlatformOpen(false);
                              updateFoundation({ platform: chip.key as CreatorPlatform });
                            }
                          }}
                          className={`min-h-11 sm:min-h-9.5 px-2.5 py-1 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                            selected || (isOtherChip && otherPlatformOpen)
                              ? 'bg-violet-50/90 dark:bg-violet-950/45 border-violet-500 dark:border-violet-400 text-violet-800 dark:text-violet-200 ring-1 ring-violet-500/20'
                              : 'bg-white dark:bg-zinc-900 border-slate-200/90 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700'
                          }`}
                        >
                          <span className="truncate">{displayLabel}</span>
                          {isOtherChip && (
                            <ChevronDown
                              className={`w-3.5 h-3.5 shrink-0 opacity-75 transition-transform duration-150 ${
                                otherPlatformOpen ? 'rotate-180' : ''
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {otherPlatformOpen && (
                    <div
                      role="listbox"
                      aria-label="Pilih Platform Lainnya"
                      data-testid="creator-other-platform-panel"
                      className="mt-1.5 w-full bg-white dark:bg-[#141A29] rounded-xl border border-slate-200/90 dark:border-zinc-800 shadow-md p-1.5 animate-in fade-in slide-in-from-top-1 duration-150"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {OTHER_PLATFORMS.map((platformOpt, idx) => {
                          const active = settings.foundation.platform === platformOpt;
                          return (
                            <button
                              key={platformOpt}
                              type="button"
                              role="option"
                              aria-selected={active}
                              data-testid={`creator-other-platform-opt-${idx}`}
                              onClick={() => {
                                updateFoundation({ platform: platformOpt });
                                setOtherPlatformOpen(false);
                              }}
                              className={`min-h-10 sm:min-h-8.5 px-2.5 py-1 rounded-lg border text-left text-[11px] sm:text-xs font-semibold flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                                active
                                  ? 'bg-violet-50/90 dark:bg-violet-950/45 border-violet-500 dark:border-violet-400 text-violet-800 dark:text-violet-200'
                                  : 'bg-slate-50/75 dark:bg-zinc-900 border-slate-200/80 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-slate-300'
                              }`}
                            >
                              <span className="truncate">{platformOpt}</span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Durasi Target Adaptif */}
                <div
                  id="simple-field-duration"
                  ref={durationBlockRef}
                  className={`space-y-1.5 ${fieldHighlightClass('simple-field-duration')}`}
                >
                  <FieldLabelWithMeta
                    label="Durasi Target"
                    modified={modifiedMap.foundation.durationPreset}
                    rightSlot={
                      <span className="text-[11px] font-medium text-slate-400 dark:text-zinc-500 tabular-nums">
                        ~{activeWordTargets.estimatedWords} kata
                      </span>
                    }
                  />
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                    {durationChips.map((chip) => {
                      const isOtherChip = chip.key === 'other';
                      const selected = activeDurationKey === chip.key;
                      const labelText =
                        isOtherChip && selected
                          ? `Custom · ${formatCompactDuration(activeWordTargets.targetDurationSeconds)}`
                          : chip.label;

                      return (
                        <button
                          key={chip.key}
                          type="button"
                          data-testid={`creator-duration-chip-${chip.key}`}
                          aria-pressed={selected}
                          aria-expanded={isOtherChip ? otherDurationOpen : undefined}
                          onClick={() => {
                            if (chip.key === 'other') {
                              setOtherPlatformOpen(false);
                              setOtherDurationOpen((prev) => !prev);
                            } else {
                              setOtherDurationOpen(false);
                              updateFoundation(applyAdaptiveDurationKey(chip.key));
                            }
                          }}
                          className={`min-h-11 sm:min-h-9.5 px-2 py-1 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                            isOtherChip ? 'col-span-2 sm:col-span-1' : ''
                          } ${
                            selected || (isOtherChip && otherDurationOpen)
                              ? 'bg-violet-50/90 dark:bg-violet-950/45 border-violet-500 dark:border-violet-400 text-violet-800 dark:text-violet-200 ring-1 ring-violet-500/20'
                              : 'bg-white dark:bg-zinc-900 border-slate-200/90 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700'
                          }`}
                        >
                          <span className="truncate tabular-nums">{labelText}</span>
                          {isOtherChip && (
                            <ChevronDown
                              className={`w-3.5 h-3.5 shrink-0 opacity-75 transition-transform duration-150 ${
                                otherDurationOpen ? 'rotate-180' : ''
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {otherDurationOpen && (
                    <div
                      role="listbox"
                      aria-label="Pilih Durasi Lainnya"
                      data-testid="creator-other-duration-panel"
                      className="mt-1.5 w-full bg-white dark:bg-[#141A29] rounded-xl border border-slate-200/90 dark:border-zinc-800 shadow-md p-1.5 animate-in fade-in slide-in-from-top-1 duration-150"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {EXTRA_DURATION_OPTIONS.map((opt, idx) => {
                          const active = settings.foundation.durationPreset === opt.value;
                          return (
                            <button
                              key={String(opt.value)}
                              type="button"
                              role="option"
                              aria-selected={active}
                              data-testid={`creator-other-duration-opt-${idx}`}
                              onClick={() => {
                                updateFoundation({ durationPreset: opt.value });
                                if (opt.value !== 'custom') {
                                  setOtherDurationOpen(false);
                                }
                              }}
                              className={`min-h-10 sm:min-h-8.5 px-2.5 py-1 rounded-lg border text-left text-[11px] sm:text-xs font-semibold flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                                active
                                  ? 'bg-violet-50/90 dark:bg-violet-950/45 border-violet-500 dark:border-violet-400 text-violet-800 dark:text-violet-200'
                                  : 'bg-slate-50/75 dark:bg-zinc-900 border-slate-200/80 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-slate-300'
                              }`}
                            >
                              <span className="truncate">{opt.label}</span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {settings.foundation.durationPreset === 'custom' && activeDurationKey === 'other' && (
                    <div className="pt-1">
                      <StepperInput
                        testId="creator-custom-duration-stepper"
                        label="Durasi Custom (detik)"
                        unit="detik"
                        value={settings.foundation.customDurationSeconds}
                        min={10}
                        max={3600}
                        step={15}
                        onChange={(val) => updateFoundation({ customDurationSeconds: val })}
                      />
                    </div>
                  )}
                </div>

                {/* Tujuan & Aksi Penonton */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    id="simple-field-primary-goal"
                    className={fieldHighlightClass('simple-field-primary-goal')}
                  >
                    <ColorfulSelectMenu
                      accentMode="creator"
                      label="Tujuan Utama"
                      modified={modifiedMap.foundation.primaryGoal}
                      testId="creator-select-primary-goal"
                      value={settings.foundation.primaryGoal}
                      options={GOALS.map((g) => ({ value: g, label: g }))}
                      onChange={(val) => updateFoundation({ primaryGoal: val })}
                    />
                  </div>

                  <div>
                    <FieldLabelWithMeta
                      htmlFor="adv-viewer-action"
                      label="Aksi Penonton yang Diharapkan"
                      modified={modifiedMap.foundation.expectedViewerAction}
                    />
                    <input
                      id="adv-viewer-action"
                      type="text"
                      value={settings.foundation.expectedViewerAction}
                      onChange={(e) => updateFoundation({ expectedViewerAction: e.target.value })}
                      placeholder="Contoh: Menyimak tuntas & menyimpan video"
                      className={INPUT_BASE_CLASS}
                    />
                  </div>
                </div>
              </div>

              {/* Format Output Skrip (3 Pilihan Rapi Tanpa Dropdown Tertutup) */}
              <div
                id="field-output-mode"
                className={`py-4 space-y-2.5 ${fieldHighlightClass('field-output-mode')}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white">
                    Format Output Skrip
                  </h4>
                  <button
                    type="button"
                    data-testid="creator-simple-auto-output-toggle"
                    onClick={() => {
                      const nextAuto = !isAutoOutputEnabled;
                      updateProd({
                        autoOutputMode: nextAuto,
                        outputMode: nextAuto
                          ? autoOutputRec.outputMode
                          : settings.productionSupport.outputMode,
                      });
                    }}
                    className={`min-h-9 px-2.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                      isAutoOutputEnabled
                        ? 'bg-violet-50 dark:bg-violet-950/50 border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300'
                        : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-50'
                    }`}
                  >
                    {isAutoOutputEnabled ? 'Otomatis: Aktif' : 'Aktifkan Otomatis'}
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 rounded-xl border border-slate-200/85 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900/50">
                  {OUTPUT_MODE_ITEMS.map((item) => {
                    const active = settings.productionSupport.outputMode === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        data-testid={`creator-output-option-${item.value}`}
                        onClick={() =>
                          updateProd({
                            autoOutputMode: false,
                            outputMode: item.value,
                          })
                        }
                        className={`w-full min-h-12 px-3.5 py-2.5 text-left flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                          active
                            ? 'bg-violet-50/70 dark:bg-violet-950/35'
                            : 'hover:bg-slate-50/80 dark:hover:bg-zinc-900/70'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-xs font-bold leading-snug ${
                              active
                                ? 'text-violet-800 dark:text-violet-200'
                                : 'text-[#0F1E45] dark:text-white'
                            }`}
                          >
                            {item.title}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-snug">
                            {item.subtitle}
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                            active
                              ? 'bg-violet-600 border-violet-600 text-white'
                              : 'border-slate-300 dark:border-zinc-600'
                          }`}
                        >
                          {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Detail Format, Tempo Bicara & Audiens (1 Level Disclosure) */}
              <div className="pt-3">
                <button
                  type="button"
                  data-testid="creator-foundation-extras-toggle"
                  aria-expanded={showFormatExtras}
                  onClick={() => setShowFormatExtras((prev) => !prev)}
                  className="min-h-11 w-full flex items-center justify-between gap-2 text-left text-xs font-bold text-slate-600 hover:text-[#0F1E45] dark:text-zinc-400 dark:hover:text-white cursor-pointer transition-colors"
                >
                  <span>Orientasi, Kecepatan Bicara (WPM) &amp; Profil Audiens (Opsional)</span>
                  {showFormatExtras ? (
                    <ChevronUp className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                </button>

                {showFormatExtras && (
                  <div className="pt-3 space-y-3.5 animate-in fade-in duration-150">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <ColorfulSelectMenu
                        accentMode="creator"
                        label="Format Konten"
                        modified={modifiedMap.foundation.format}
                        value={settings.foundation.format}
                        options={FORMATS.map((f) => ({ value: f, label: f }))}
                        onChange={(val) => updateFoundation({ format: val })}
                      />

                      <div id="field-orientation" className={fieldHighlightClass('field-orientation')}>
                        <SegmentedControl
                          testId="creator-adv-orientation-segmented"
                          label="Orientasi Video"
                          modified={modifiedMap.foundation.orientation}
                          value={currentOrientationSegValue}
                          options={ORIENTATION_SEGMENTED}
                          onChange={(val) => updateFoundation({ orientation: val })}
                        />
                        {(settings.foundation.orientation === 'Format audio saja' ||
                          settings.foundation.orientation === 'Format video dengan narasi' ||
                          settings.foundation.platform === 'Podcast') && (
                          <div className="mt-2">
                            <ColorfulSelectMenu
                              accentMode="creator"
                              label="Mode Orientasi Khusus"
                              value={settings.foundation.orientation}
                              options={ALL_ORIENTATION_OPTIONS}
                              onChange={(val) => updateFoundation({ orientation: val })}
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-2">
                        <SegmentedControl
                          testId="creator-adv-wpm-segmented"
                          label="Kecepatan Bicara (WPM)"
                          modified={modifiedMap.foundation.wpmPreset}
                          value={settings.foundation.wpmPreset}
                          options={WPM_SEGMENTED_OPTIONS}
                          onChange={(val) => updateFoundation({ wpmPreset: val })}
                        />
                        {settings.foundation.wpmPreset === 'custom' && (
                          <StepperInput
                            testId="creator-custom-wpm-stepper"
                            label="WPM Custom"
                            unit="kata/mnt"
                            value={settings.foundation.customWpm}
                            min={70}
                            max={240}
                            step={5}
                            onChange={(val) => updateFoundation({ customWpm: val })}
                          />
                        )}
                      </div>

                      <SliderWithSteppers
                        id="adv-speaking-ratio"
                        label="Porsi Waktu Bicara"
                        value={settings.foundation.speakingRatio}
                        modified={modifiedMap.foundation.speakingRatio}
                        onChange={(val) => updateFoundation({ speakingRatio: val })}
                      />
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0F1E45] dark:text-white">
                          Profil Audiens Khusus Skrip
                        </span>
                        {(briefAudienceDefaults.targetAudience ||
                          briefAudienceDefaults.audienceCharacteristics) && (
                          <button
                            type="button"
                            onClick={handleFillAudienceFromBrief}
                            className="min-h-8 px-2.5 rounded-lg border border-violet-200 dark:border-violet-800/70 text-[11px] font-bold text-violet-700 dark:text-violet-300 bg-violet-50/75 dark:bg-violet-950/50 hover:bg-violet-100/80 cursor-pointer whitespace-nowrap"
                          >
                            Ambil dari Racik Brief
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <FieldLabelWithMeta
                            htmlFor="adv-target-audience"
                            label="Target Audiens"
                            modified={modifiedMap.foundation.targetAudience}
                          />
                          <AutoResizeTextarea
                            id="adv-target-audience"
                            data-testid="creator-foundation-target-audience"
                            minHeight={60}
                            rows={2}
                            value={settings.foundation.targetAudience || ''}
                            onChange={(e) => updateFoundation({ targetAudience: e.target.value })}
                            placeholder={
                              briefAudienceDefaults.targetAudience ||
                              'Contoh: Pekerja muda 22–32 tahun di kota besar'
                            }
                            className={TEXTAREA_BASE_CLASS}
                          />
                        </div>
                        <div>
                          <FieldLabelWithMeta
                            htmlFor="adv-audience-characteristics"
                            label="Karakteristik Audiens"
                            modified={modifiedMap.foundation.audienceCharacteristics}
                          />
                          <AutoResizeTextarea
                            id="adv-audience-characteristics"
                            data-testid="creator-foundation-audience-characteristics"
                            minHeight={60}
                            rows={2}
                            value={settings.foundation.audienceCharacteristics || ''}
                            onChange={(e) =>
                              updateFoundation({ audienceCharacteristics: e.target.value })
                            }
                            placeholder={
                              briefAudienceDefaults.audienceCharacteristics ||
                              'Contoh: Sibuk, butuh penjelasan ringkas & praktis'
                            }
                            className={TEXTAREA_BASE_CLASS}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <ColorfulSelectMenu
                        accentMode="creator"
                        multiple
                        label="Tujuan Sekunder"
                        modified={modifiedMap.foundation.secondaryGoals}
                        placeholder="Pilih tujuan sekunder"
                        value={settings.foundation.secondaryGoals}
                        options={GOALS.filter((g) => g !== settings.foundation.primaryGoal).map(
                          (g) => ({ value: g, label: g })
                        )}
                        onChange={(next) => updateFoundation({ secondaryGoals: next })}
                      />
                      <ColorfulSelectMenu
                        accentMode="creator"
                        multiple
                        label="Indikator Keberhasilan"
                        modified={modifiedMap.foundation.successMetrics}
                        placeholder="Pilih indikator"
                        value={settings.foundation.successMetrics}
                        options={SUCCESS_METRICS.map((m) => ({ value: m, label: m }))}
                        onChange={(next) => updateFoundation({ successMetrics: next })}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 2: ISI & ALUR SKRIP                                         */}
          {/* =============================================================== */}
          {activeTab === 'content' && (
            <div
              role="tabpanel"
              aria-labelledby="creator-tab-content"
              data-testid="creator-panel-content"
              className="p-4 sm:p-5 divide-y divide-slate-100 dark:divide-zinc-800/80 animate-in fade-in duration-150"
            >
              {/* Konteks Bahan dari Racik Brief */}
              <div className="pb-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ListTree className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                    <span className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white truncate">
                      Bahan Pokok dari Racik Brief
                    </span>
                  </div>
                  {onBackToBrief && (
                    <button
                      type="button"
                      onClick={onBackToBrief}
                      className="min-h-8 px-2.5 rounded-lg text-[11px] font-bold text-violet-700 dark:text-violet-300 bg-violet-50/80 dark:bg-violet-950/50 hover:bg-violet-100/80 border border-violet-200 dark:border-violet-800/70 inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <PenLine className="w-3 h-3" />
                      <span>Edit Brief</span>
                    </button>
                  )}
                </div>

                {orderedBriefPoints.length > 0 ? (
                  <ol className="space-y-1 text-xs text-slate-600 dark:text-zinc-300">
                    {orderedBriefPoints.slice(0, 3).map((pt, idx) => (
                      <li key={`brief-pt-${idx}`} className="flex items-baseline gap-2 min-w-0">
                        <span className="font-mono text-[11px] text-slate-400 dark:text-zinc-500 tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="truncate">{pt}</span>
                      </li>
                    ))}
                    {orderedBriefPoints.length > 3 && (
                      <li className="text-[11px] text-slate-400 dark:text-zinc-500 pl-6">
                        +{orderedBriefPoints.length - 3} poin pembahasan lainnya dari brief
                      </li>
                    )}
                  </ol>
                ) : (
                  <p className="text-xs text-slate-400 dark:text-zinc-500">
                    Belum ada poin pembahasan.
                  </p>
                )}
              </div>

              {/* 01. Kerangka & Panjang Isi */}
              <div className="py-4 space-y-3">
                <div className="text-xs font-bold text-[#0F1E45] dark:text-white">
                  01. Kerangka &amp; Pembagian Isi
                </div>

                <div
                  id="adv-field-structure"
                  className={fieldHighlightClass('adv-field-structure')}
                >
                  <ColorfulSelectMenu
                    accentMode="creator"
                    label="Struktur Skrip"
                    modified={modifiedMap.hookAndRetention.structure}
                    testId="creator-select-structure"
                    value={settings.hookAndRetention.structure}
                    options={STRUCTURES.map((s) => ({ value: s, label: s }))}
                    onChange={(val) => updateHook({ structure: val })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    id="field-segment-count"
                    className={fieldHighlightClass('field-segment-count')}
                  >
                    <StepperInput
                      testId="creator-segment-count-stepper"
                      label="Jumlah Segmen"
                      unit="segmen"
                      modified={modifiedMap.hookAndRetention.segmentCount}
                      value={settings.hookAndRetention.segmentCount}
                      min={2}
                      max={12}
                      step={1}
                      onChange={(val) => updateHook({ segmentCount: val })}
                    />
                  </div>

                  <ColorfulSelectMenu
                    accentMode="creator"
                    label="Kapan Inti Jawaban Disampaikan"
                    modified={modifiedMap.hookAndRetention.payoffPlacement}
                    glossary={SCRIPT_GLOSSARY.payoff}
                    onOpenGlossary={setGlossaryEntry}
                    value={settings.hookAndRetention.payoffPlacement}
                    options={PAYOFF_OPTIONS}
                    onChange={(val) => updateHook({ payoffPlacement: val })}
                  />
                </div>
              </div>

              {/* 02. Pembukaan (Hook) */}
              <div className="py-4 space-y-3">
                <div className="text-xs font-bold text-[#0F1E45] dark:text-white">
                  02. Pembukaan (Hook)
                </div>

                <div
                  id="adv-field-hook-type"
                  className={fieldHighlightClass('adv-field-hook-type')}
                >
                  <ColorfulSelectMenu
                    accentMode="creator"
                    label="Jenis Hook"
                    modified={modifiedMap.hookAndRetention.hookType}
                    testId="creator-select-hook-type"
                    value={settings.hookAndRetention.hookType}
                    options={HOOK_TYPES.map((h) => ({ value: h, label: h }))}
                    onChange={(val) => updateHook({ hookType: val })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    id="field-hook-duration"
                    className={fieldHighlightClass('field-hook-duration')}
                  >
                    <StepperInput
                      testId="creator-hook-duration-stepper"
                      label="Durasi Hook"
                      unit="detik"
                      modified={modifiedMap.hookAndRetention.hookDurationSeconds}
                      value={settings.hookAndRetention.hookDurationSeconds}
                      min={2}
                      max={15}
                      step={1}
                      onChange={(val) => updateHook({ hookDurationSeconds: val })}
                    />
                  </div>

                  <SegmentedControl
                    testId="creator-hook-intensity-segmented"
                    label="Intensitas Hook"
                    modified={modifiedMap.hookAndRetention.hookIntensity}
                    value={settings.hookAndRetention.hookIntensity}
                    options={HOOK_INTENSITY_SEGMENTED}
                    onChange={(val) => updateHook({ hookIntensity: val })}
                  />
                </div>
              </div>

              {/* 03. Penutup (CTA) & Retensi Penonton */}
              <div className="pt-4 space-y-3">
                <div className="text-xs font-bold text-[#0F1E45] dark:text-white">
                  03. Penutup (CTA) &amp; Teknik Retensi
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    id="adv-field-cta-type"
                    className={fieldHighlightClass('adv-field-cta-type')}
                  >
                    <ColorfulSelectMenu
                      accentMode="creator"
                      label="Jenis CTA"
                      modified={modifiedMap.hookAndRetention.ctaType}
                      testId="creator-simple-cta-type"
                      value={settings.hookAndRetention.ctaType}
                      options={CTA_TYPES.map((c) => ({ value: c, label: c }))}
                      onChange={(val) => updateHook({ ctaType: val })}
                    />
                  </div>

                  <ColorfulSelectMenu
                    accentMode="creator"
                    label="Posisi CTA"
                    modified={modifiedMap.hookAndRetention.ctaPosition}
                    value={settings.hookAndRetention.ctaPosition}
                    options={CTA_POSITION_OPTIONS}
                    onChange={(val) => updateHook({ ctaPosition: val })}
                  />
                </div>

                {settings.hookAndRetention.ctaType === 'CTA custom' && (
                  <div>
                    <FieldLabelWithMeta
                      htmlFor="adv-custom-cta"
                      label="Teks CTA Custom"
                      modified={modifiedMap.hookAndRetention.customCtaText}
                    />
                    <input
                      id="adv-custom-cta"
                      type="text"
                      value={settings.hookAndRetention.customCtaText}
                      onChange={(e) => updateHook({ customCtaText: e.target.value })}
                      placeholder="Tulis kalimat ajakan (CTA) custom Anda..."
                      className={INPUT_BASE_CLASS}
                    />
                  </div>
                )}

                {settings.hookAndRetention.ctaPosition !== 'Tanpa CTA' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <ColorfulSelectMenu
                      accentMode="creator"
                      label="Gaya CTA"
                      modified={modifiedMap.hookAndRetention.ctaStyle}
                      value={settings.hookAndRetention.ctaStyle}
                      options={CTA_STYLES.map((cs) => ({ value: cs, label: cs }))}
                      onChange={(val) => updateHook({ ctaStyle: val })}
                    />

                    <SegmentedControl
                      testId="creator-cta-firmness-segmented"
                      label="Ketegasan CTA"
                      modified={modifiedMap.hookAndRetention.ctaFirmness}
                      value={settings.hookAndRetention.ctaFirmness}
                      options={CTA_FIRMNESS_SEGMENTED}
                      onChange={(val) => updateHook({ ctaFirmness: val })}
                    />
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <ToggleSwitchRow
                    testId="creator-switch-open-loop"
                    label="Open Loop (Pancing di awal, jawab di akhir)"
                    checked={settings.hookAndRetention.useOpenLoop}
                    modified={modifiedMap.hookAndRetention.useOpenLoop}
                    glossary={SCRIPT_GLOSSARY.open_loop}
                    onOpenGlossary={setGlossaryEntry}
                    accentColor="violet"
                    onChange={(checked) => updateHook({ useOpenLoop: checked })}
                  />
                  <ToggleSwitchRow
                    testId="creator-switch-curiosity-gap"
                    label="Curiosity Gap (Jeda rasa ingin tahu)"
                    checked={settings.hookAndRetention.useCuriosityGap}
                    modified={modifiedMap.hookAndRetention.useCuriosityGap}
                    glossary={SCRIPT_GLOSSARY.curiosity_gap}
                    onOpenGlossary={setGlossaryEntry}
                    accentColor="violet"
                    onChange={(checked) => updateHook({ useCuriosityGap: checked })}
                  />
                  <ToggleSwitchRow
                    testId="creator-switch-repeat-key"
                    label="Tegaskan Ulang Poin Kunci"
                    checked={settings.hookAndRetention.repeatKeyPoints}
                    modified={modifiedMap.hookAndRetention.repeatKeyPoints}
                    accentColor="violet"
                    onChange={(checked) => updateHook({ repeatKeyPoints: checked })}
                  />
                </div>

                <div>
                  <button
                    type="button"
                    data-testid="creator-retention-notes-toggle"
                    aria-expanded={showRetentionNotes}
                    onClick={() => setShowRetentionNotes((prev) => !prev)}
                    className="min-h-10 w-full flex items-center justify-between gap-2 text-left text-xs font-bold text-slate-600 hover:text-[#0F1E45] dark:text-zinc-400 dark:hover:text-white cursor-pointer transition-colors"
                  >
                    <span>Pertanyaan Tengah Video &amp; Catatan Retensi (Opsional)</span>
                    {showRetentionNotes ? (
                      <ChevronUp className="w-4 h-4 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    )}
                  </button>

                  {showRetentionNotes && (
                    <div className="pt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3 animate-in fade-in duration-150">
                      <div>
                        <FieldLabelWithMeta
                          htmlFor="adv-retention-pattern"
                          label="Cara menjaga penonton tetap menonton"
                          modified={modifiedMap.hookAndRetention.retentionTriggers}
                          glossary={SCRIPT_GLOSSARY.retensi}
                          onOpenGlossary={setGlossaryEntry}
                        />
                        <AutoResizeTextarea
                          id="adv-retention-pattern"
                          minHeight={60}
                          rows={2}
                          value={settings.hookAndRetention.retentionTriggers}
                          onChange={(e) => updateHook({ retentionTriggers: e.target.value })}
                          className={TEXTAREA_BASE_CLASS}
                        />
                      </div>
                      <div>
                        <FieldLabelWithMeta
                          htmlFor="adv-mid-question"
                          label="Pertanyaan Tengah Video"
                          modified={modifiedMap.hookAndRetention.midVideoQuestion}
                        />
                        <input
                          id="adv-mid-question"
                          type="text"
                          value={settings.hookAndRetention.midVideoQuestion}
                          onChange={(e) => updateHook({ midVideoQuestion: e.target.value })}
                          placeholder="Contoh: Lalu kenapa cara ini sering gagal?"
                          className={INPUT_BASE_CLASS}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 3: GAYA BAHASA & PRODUKSI                                   */}
          {/* =============================================================== */}
          {activeTab === 'voice' && (
            <div
              role="tabpanel"
              aria-labelledby="creator-tab-voice"
              data-testid="creator-panel-voice"
              className="p-4 sm:p-5 divide-y divide-slate-100 dark:divide-zinc-800/80 animate-in fade-in duration-150"
            >
              {/* Karakter & Pembawaan Suara */}
              <div className="pb-4 space-y-3">
                <div
                  id="simple-field-tones"
                  className={fieldHighlightClass('simple-field-tones')}
                >
                  <ColorfulSelectMenu
                    accentMode="creator"
                    multiple
                    minSelected={1}
                    columns={2}
                    label="Tone Suara / Gaya Bahasa"
                    modified={modifiedMap.voiceAndCharacter.tones}
                    testId="creator-select-tone-suara"
                    value={settings.voiceAndCharacter.tones}
                    options={TONES.map((t) => ({ value: t, label: t }))}
                    onChange={(next) =>
                      updateVoice({ tones: next.length > 0 ? next : ['Natural'] })
                    }
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <SegmentedControl
                    testId="creator-formality-segmented"
                    label="Formalitas"
                    modified={modifiedMap.voiceAndCharacter.formality}
                    value={settings.voiceAndCharacter.formality}
                    options={FORMALITY_OPTIONS}
                    onChange={(val) => updateVoice({ formality: val })}
                  />

                  <ColorfulSelectMenu
                    accentMode="creator"
                    label="Sudut Pandang"
                    modified={modifiedMap.voiceAndCharacter.pov}
                    value={settings.voiceAndCharacter.pov}
                    options={POV_OPTIONS.map((p) => ({ value: p, label: p }))}
                    onChange={(val) => updateVoice({ pov: val })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <SegmentedControl
                    testId="creator-slang-segmented"
                    label="Bahasa Gaul"
                    modified={modifiedMap.voiceAndCharacter.slangUsage}
                    value={settings.voiceAndCharacter.slangUsage}
                    options={SLANG_OPTIONS}
                    onChange={(val) => updateVoice({ slangUsage: val })}
                  />

                  <ColorfulSelectMenu
                    accentMode="creator"
                    label="Pembawa Narasi"
                    modified={modifiedMap.voiceAndCharacter.narratorMode}
                    value={settings.voiceAndCharacter.narratorMode}
                    options={NARRATOR_MODES.map((n) => ({ value: n, label: n }))}
                    onChange={(val) => updateVoice({ narratorMode: val })}
                  />

                  <ColorfulSelectMenu
                    accentMode="creator"
                    label="Istilah Teknis"
                    modified={modifiedMap.voiceAndCharacter.technicalTerms}
                    value={settings.voiceAndCharacter.technicalTerms}
                    options={TECH_TERM_OPTIONS}
                    onChange={(val) => updateVoice({ technicalTerms: val })}
                  />

                  <ColorfulSelectMenu
                    accentMode="creator"
                    label="Panjang Kalimat"
                    modified={modifiedMap.voiceAndCharacter.sentenceLength}
                    value={settings.voiceAndCharacter.sentenceLength}
                    options={SENTENCE_LEN_OPTIONS}
                    onChange={(val) => updateVoice({ sentenceLength: val })}
                  />
                </div>
              </div>

              {/* Arahan Penulisan & Gaya Pribadi (Langsung Terlihat) */}
              <div className="py-4 space-y-3">
                <div className="text-xs font-bold text-[#0F1E45] dark:text-white">
                  Arahan Penulisan &amp; Gaya Pribadi
                </div>

                <div className="space-y-2">
                  <FieldLabelWithMeta
                    htmlFor="adv-special-instr"
                    label="Instruksi Penulisan Khusus"
                    modified={modifiedMap.voiceAndCharacter.specialInstructions}
                  />
                  <AutoResizeTextarea
                    id="adv-special-instr"
                    data-testid="creator-special-instructions-input"
                    minHeight={64}
                    rows={2}
                    value={settings.voiceAndCharacter.specialInstructions}
                    onChange={(e) => updateVoice({ specialInstructions: e.target.value })}
                    placeholder="Contoh: Pakai bahasa sehari-hari, jangan mengarang pengalaman pribadi"
                    className={TEXTAREA_BASE_CLASS}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {CREATOR_DIRECTIVE_CHIPS.map((chip) => {
                      const alreadyAdded = settings.voiceAndCharacter.specialInstructions
                        .toLowerCase()
                        .includes(chip.instruction.toLowerCase());
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          data-testid={`creator-directive-chip-${chip.id}`}
                          onClick={() =>
                            updateVoice({
                              specialInstructions: appendCreatorDirective(
                                settings.voiceAndCharacter.specialInstructions,
                                chip.instruction
                              ),
                            })
                          }
                          className={`min-h-8 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                            alreadyAdded
                              ? 'bg-violet-50 dark:bg-violet-950/50 border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300'
                              : 'bg-slate-50 dark:bg-zinc-900 border-slate-200/90 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-violet-300 hover:text-violet-700'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabelWithMeta
                      htmlFor="adv-creator-persona"
                      label="Persona &amp; Nama Kreator"
                      modified={modifiedMap.voiceAndCharacter.creatorPersona}
                    />
                    <input
                      id="adv-creator-persona"
                      type="text"
                      value={settings.voiceAndCharacter.creatorPersona}
                      onChange={(e) => updateVoice({ creatorPersona: e.target.value })}
                      placeholder="Contoh: Mentor keuangan yang jujur & santai"
                      className={INPUT_BASE_CLASS}
                    />
                  </div>
                  <div>
                    <FieldLabelWithMeta
                      htmlFor="adv-avoid-words"
                      label="Kata yang Dihindari"
                      modified={modifiedMap.voiceAndCharacter.avoidWords}
                    />
                    <input
                      id="adv-avoid-words"
                      type="text"
                      value={settings.voiceAndCharacter.avoidWords}
                      onChange={(e) => updateVoice({ avoidWords: e.target.value })}
                      placeholder="Contoh: guys, kalimat klise"
                      className={INPUT_BASE_CLASS}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabelWithMeta
                      htmlFor="adv-signature-phrases"
                      label="Kosakata / Frasa Khas"
                      modified={modifiedMap.voiceAndCharacter.signaturePhrases}
                    />
                    <input
                      id="adv-signature-phrases"
                      type="text"
                      value={settings.voiceAndCharacter.signaturePhrases}
                      onChange={(e) => updateVoice({ signaturePhrases: e.target.value })}
                      placeholder='Contoh: "Jujur aja...", "Simpelnya gini..."'
                      className={INPUT_BASE_CLASS}
                    />
                  </div>
                  <div>
                    <FieldLabelWithMeta
                      htmlFor="adv-sample-script"
                      label="Contoh Skrip Lama (Tiru Gaya)"
                      modified={modifiedMap.voiceAndCharacter.sampleOldScript}
                    />
                    <AutoResizeTextarea
                      id="adv-sample-script"
                      minHeight={44}
                      rows={1}
                      value={settings.voiceAndCharacter.sampleOldScript}
                      onChange={(e) => updateVoice({ sampleOldScript: e.target.value })}
                      placeholder="Tempel 1 contoh skrip lama Anda jika ingin AI meniru gaya bicara..."
                      className={TEXTAREA_BASE_CLASS}
                    />
                  </div>
                </div>
              </div>

              {/* Kebutuhan Produksi, Sponsor & SEO (1 Level Disclosure) */}
              <div className="pt-3">
                <button
                  type="button"
                  data-testid="creator-production-extras-toggle"
                  aria-expanded={showProductionExtras}
                  onClick={() => setShowProductionExtras((prev) => !prev)}
                  className="min-h-11 w-full flex items-center justify-between gap-2 text-left text-xs font-bold text-slate-600 hover:text-[#0F1E45] dark:text-zinc-400 dark:hover:text-white cursor-pointer transition-colors"
                >
                  <span>Elemen Visual, Audio, Sponsor &amp; SEO (Opsional)</span>
                  {showProductionExtras ? (
                    <ChevronUp className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                </button>

                {showProductionExtras && (
                  <div className="pt-3 space-y-3.5 animate-in fade-in duration-150">
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200 flex items-center gap-1.5 tabular-nums">
                        <Eye className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                        <span>Elemen Visual ({selectedVisualCount}/6 aktif)</span>
                      </h4>
                      <MultiSelectChipGroup
                        testIdPrefix="creator-visual-chip"
                        items={[
                          {
                            key: 'includeBRoll',
                            label: 'Catatan B-roll',
                            checked: settings.productionSupport.includeBRoll,
                          },
                          {
                            key: 'includeOverlayText',
                            label: 'Teks Overlay',
                            checked: settings.productionSupport.includeOverlayText,
                          },
                          {
                            key: 'includeVisualCues',
                            label: 'Petunjuk Visual',
                            checked: settings.productionSupport.includeVisualCues,
                          },
                          {
                            key: 'includeExpressionCues',
                            label: 'Petunjuk Ekspresi',
                            checked: settings.productionSupport.includeExpressionCues,
                          },
                          {
                            key: 'includeMovementCues',
                            label: 'Petunjuk Gerakan',
                            checked: settings.productionSupport.includeMovementCues,
                          },
                          {
                            key: 'includeSceneBreakdown',
                            label: 'Pembagian Adegan',
                            checked: settings.productionSupport.includeSceneBreakdown,
                          },
                        ]}
                        onToggle={(key, nextChecked) =>
                          updateProd({ [key]: nextChecked } as Partial<
                            CreatorScriptSettings['productionSupport']
                          >)
                        }
                      />
                    </div>

                    <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-zinc-800">
                      <h4 className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200 flex items-center gap-1.5 tabular-nums">
                        <Volume2 className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                        <span>Elemen Audio ({selectedAudioCount}/4 aktif)</span>
                      </h4>
                      <MultiSelectChipGroup
                        testIdPrefix="creator-audio-chip"
                        items={[
                          {
                            key: 'includeSfx',
                            label: 'Efek Suara',
                            checked: settings.productionSupport.includeSfx,
                          },
                          {
                            key: 'includeBgm',
                            label: 'Musik Latar',
                            checked: settings.productionSupport.includeBgm,
                          },
                          {
                            key: 'includePauseMarkers',
                            label: 'Penanda Jeda',
                            checked: settings.productionSupport.includePauseMarkers,
                          },
                          {
                            key: 'includeIntonationEmphasis',
                            label: 'Penekanan Intonasi',
                            checked: settings.productionSupport.includeIntonationEmphasis,
                          },
                        ]}
                        onToggle={(key, nextChecked) =>
                          updateProd({ [key]: nextChecked } as Partial<
                            CreatorScriptSettings['productionSupport']
                          >)
                        }
                      />
                    </div>

                    <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-zinc-800">
                      <ToggleSwitchRow
                        testId="creator-switch-sponsor"
                        label="Integrasi Brand & Sponsor"
                        checked={settings.productionSupport.sponsorEnabled}
                        modified={modifiedMap.productionSupport.sponsorEnabled}
                        accentColor="violet"
                        onChange={(checked) => updateProd({ sponsorEnabled: checked })}
                      />
                      {settings.productionSupport.sponsorEnabled && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div>
                            <FieldLabelWithMeta htmlFor="sponsor-brand" label="Nama Brand" />
                            <input
                              id="sponsor-brand"
                              type="text"
                              value={settings.productionSupport.brandName}
                              onChange={(e) => updateProd({ brandName: e.target.value })}
                              placeholder="Nama brand"
                              className={INPUT_BASE_CLASS}
                            />
                          </div>
                          <div>
                            <FieldLabelWithMeta
                              htmlFor="sponsor-mandatory"
                              label="Pesan Wajib Sponsor"
                            />
                            <input
                              id="sponsor-mandatory"
                              type="text"
                              value={settings.productionSupport.mandatoryMessage}
                              onChange={(e) => updateProd({ mandatoryMessage: e.target.value })}
                              placeholder="Pesan wajib sponsor"
                              className={INPUT_BASE_CLASS}
                            />
                          </div>
                          <div>
                            <FieldLabelWithMeta
                              htmlFor="sponsor-allowed"
                              label="Klaim Diperbolehkan"
                            />
                            <input
                              id="sponsor-allowed"
                              type="text"
                              value={settings.productionSupport.allowedClaims}
                              onChange={(e) => updateProd({ allowedClaims: e.target.value })}
                              placeholder="Klaim yang diperbolehkan"
                              className={INPUT_BASE_CLASS}
                            />
                          </div>
                          <div>
                            <FieldLabelWithMeta htmlFor="sponsor-forbidden" label="Klaim Dilarang" />
                            <input
                              id="sponsor-forbidden"
                              type="text"
                              value={settings.productionSupport.forbiddenClaims}
                              onChange={(e) => updateProd({ forbiddenClaims: e.target.value })}
                              placeholder="Klaim yang dilarang"
                              className={INPUT_BASE_CLASS}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-zinc-800">
                      <ToggleSwitchRow
                        testId="creator-switch-seo"
                        label="Paket SEO & Discoverability"
                        checked={settings.productionSupport.seoEnabled}
                        modified={modifiedMap.productionSupport.seoEnabled}
                        accentColor="violet"
                        onChange={(checked) => updateProd({ seoEnabled: checked })}
                      />
                      {settings.productionSupport.seoEnabled && (
                        <div>
                          <FieldLabelWithMeta
                            htmlFor="seo-primary-keyword"
                            label="Target Keyword Utama"
                          />
                          <input
                            id="seo-primary-keyword"
                            type="text"
                            value={settings.productionSupport.targetPrimaryKeyword}
                            onChange={(e) =>
                              updateProd({ targetPrimaryKeyword: e.target.value })
                            }
                            placeholder="Kosongkan untuk saran otomatis AI"
                            className={INPUT_BASE_CLASS}
                          />
                        </div>
                      )}
                    </div>

                    <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-zinc-800">
                      <ColorfulSelectMenu
                        accentMode="creator"
                        label="Cara Penulisan Sumber"
                        modified={modifiedMap.productionSupport.accuracy}
                        columns={1}
                        value={settings.productionSupport.citationStyle}
                        options={CITATION_STYLE_OPTIONS}
                        onChange={(val) => updateProd({ citationStyle: val })}
                      />
                      <div>
                        <FieldLabelWithMeta
                          htmlFor="accuracy-facts-verify"
                          label="Catatan Fakta yang Perlu Diverifikasi"
                        />
                        <input
                          id="accuracy-facts-verify"
                          type="text"
                          value={settings.productionSupport.factsToVerify}
                          onChange={(e) => updateProd({ factsToVerify: e.target.value })}
                          placeholder="Catatan fakta yang perlu diverifikasi ulang..."
                          className={INPUT_BASE_CLASS}
                        />
                      </div>
                      <ToggleSwitchRow
                        testId="creator-switch-mark-unverified"
                        label="Tandai Klaim Belum Terverifikasi"
                        checked={settings.productionSupport.markUnverifiedClaims}
                        accentColor="violet"
                        onChange={(checked) => updateProd({ markUnverifiedClaims: checked })}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Footer Halus di Kartu Pengaturan */}
          <div className="px-4 sm:px-5 py-2.5 bg-slate-50/75 dark:bg-zinc-900/45 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-end gap-2 text-[11px]">
            <button
              type="button"
              data-testid="creator-reset-current-tab-btn"
              onClick={handleResetCurrentTab}
              className={`min-h-8 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.mutedBtn} font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Tab Ini</span>
            </button>
          </div>
        </div>

        {/* Peringatan Kombinasi (Jika ada) */}
        {combinationWarnings.length > 0 && (
          <div
            data-testid="creator-combination-warnings"
            className="p-3 rounded-xl bg-amber-50/85 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>Catatan Kombinasi Pengaturan</span>
            </div>
            <div className="space-y-1.5">
              {combinationWarnings.map((w) => (
                <div
                  key={w.id}
                  className="flex items-start justify-between gap-2 text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-snug"
                >
                  <span className="flex-1">{w.message}</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleJumpFromWarning(w.targetSection, w.openOptional, w.targetFieldId)
                    }
                    className={`shrink-0 min-h-7 px-2 rounded-lg ${GLOBAL_THEME_SURFACES.mutedBtn} border-amber-400/50 text-[11px] font-bold text-amber-800 dark:text-amber-200 cursor-pointer`}
                  >
                    Sesuaikan
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Uniform Sticky Bottom Action Bar */}
      <div className={GLOBAL_THEME_SURFACES.stickyBottomBar}>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-[#0F1E45] dark:text-white truncate tabular-nums">
            {formatCompactDuration(activeWordTargets.targetDurationSeconds)} · ~
            {activeWordTargets.estimatedWords} kata
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate tabular-nums">
            {settings.foundation.platform} · {settings.hookAndRetention.segmentCount} segmen
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          {hasGeneratedScript && onViewGeneratedScript && (
            <button
              type="button"
              data-testid="creator-view-existing-script-btn"
              onClick={onViewGeneratedScript}
              className={`interactive-btn min-h-[40px] px-3 rounded-xl text-xs font-bold ${GLOBAL_THEME_SURFACES.secondaryBtn} hidden sm:inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap`}
            >
              <span>Lihat Skrip</span>
            </button>
          )}

          <button
            type="button"
            data-testid="creator-generate-script-btn"
            disabled={isGenerating}
            onClick={triggerPrimaryAction}
            className="interactive-press min-h-[42px] px-4 sm:px-6 rounded-xl bg-violet-600 hover:bg-violet-700 active:bg-violet-800 disabled:bg-slate-200 dark:disabled:bg-zinc-800 text-white disabled:text-slate-400 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors shadow-sm shadow-violet-600/20 whitespace-nowrap"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Menyusun...</span>
              </>
            ) : !hasApiKey ? (
              <>
                <Lock className="w-4 h-4 shrink-0" />
                <span>Atur API Key</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>{hasGeneratedScript ? 'Susun Ulang Skrip' : 'Susun Skrip Final'}</span>
                <ArrowRight className="w-4 h-4 shrink-0 hidden sm:inline" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Supporting Modals */}
      <EstimateDetailSheet
        isOpen={estimateSheetOpen}
        settings={settings}
        onClose={() => setEstimateSheetOpen(false)}
      />

      <FullConfigSummarySheet
        isOpen={fullSummaryOpen}
        settings={settings}
        brief={brief}
        onClose={() => setFullSummaryOpen(false)}
      />

      <GlossaryInfoSheet entry={glossaryEntry} onClose={() => setGlossaryEntry(null)} />

      <AiRecommendationModal
        isOpen={aiModalOpen}
        recommendation={aiRecommendation}
        onApply={handleApplyAiRecommendation}
        onClose={() => setAiModalOpen(false)}
      />

      <PresetManagerModal
        isOpen={presetModalOpen}
        presets={presets}
        currentSettings={settings}
        onSavePreset={handleSavePreset}
        onApplyPreset={handleApplyPreset}
        onDeletePreset={handleDeletePreset}
        onClose={() => setPresetModalOpen(false)}
      />

      <ResetSettingsConfirmModal
        isOpen={resetConfirmOpen}
        onConfirm={handleConfirmReset}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </div>
  );
};
