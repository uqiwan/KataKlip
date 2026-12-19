/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileSearch,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { CreatorBrief } from '../../types/creator';
import { CREATOR_CONTENT_KINDS } from '../../utils/creatorHelpers';
import {
  CREATOR_AGE_PRESETS,
  CREATOR_AUDIENCE_ORIGINS,
  CREATOR_CATEGORY_PRESETS,
  CREATOR_CONTENT_KIND_HINTS,
  CREATOR_DEPTH_LEVELS,
  CREATOR_GENDER_PRESETS,
  CREATOR_KNOWLEDGE_PRESETS,
  addUniqueListEntry,
  getCreatorBriefSummaryMetrics,
  getOrderedDiscussionPoints,
  getPointPriorityStatus,
  moveListEntry,
  removeDiscussionPointAt,
  removeListEntryAt,
  renameDiscussionPoint,
  sanitizeListEntries,
  setPointPriorityStatus,
  updateListEntryAt,
  type CreatorBriefTab,
  type CreatorSupportFactsTab,
} from '../../utils/creatorBriefUiHelpers';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ColorfulSelectMenu } from './ColorfulSelectMenu';
import { CreatorBriefSourcesModal } from './CreatorBriefSourcesModal';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';

interface CreatorBriefPageProps {
  brief: CreatorBrief;
  onChangeBrief: (next: CreatorBrief) => void;
  onSaveBrief: () => void;
  onBackToAnalysis: () => void;
  onReanalyze: () => void;
  onProceedToScript?: () => void;
  isReanalyzing: boolean;
}

interface InteractiveListEditorProps {
  label: string;
  items: string[];
  onChange: (nextItems: string[]) => void;
  addPlaceholder: string;
  testIdPrefix: string;
}

const InteractiveListEditor: React.FC<InteractiveListEditorProps> = ({
  label,
  items,
  onChange,
  addPlaceholder,
  testIdPrefix,
}) => {
  const [draft, setDraft] = useState('');

  const handleAdd = () => {
    const next = addUniqueListEntry(items, draft);
    if (next !== items) {
      onChange(next);
    }
    setDraft('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100">
          {label}
        </span>
        <span className="text-[11px] font-medium text-slate-400 dark:text-zinc-500 tabular-nums">
          {items.length} item
        </span>
      </div>

      {items.length > 0 && (
        <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 rounded-xl border border-slate-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 overflow-hidden">
          {items.map((item, idx) => (
            <div key={`${testIdPrefix}-${idx}`} className="flex items-center gap-2 px-3 py-1">
              <span
                aria-hidden="true"
                className="w-4 text-[11px] font-mono tabular-nums text-slate-400 dark:text-zinc-500 shrink-0"
              >
                {String(idx + 1).padStart(2, '0')}
              </span>
              <input
                type="text"
                data-testid={`${testIdPrefix}-item-${idx}`}
                value={item}
                onChange={(e) => onChange(updateListEntryAt(items, idx, e.target.value))}
                onKeyDown={(e) => e.stopPropagation()}
                className="flex-1 min-w-0 min-h-[40px] py-1.5 bg-transparent text-xs sm:text-sm text-[#0F1E45] dark:text-white focus:outline-none"
              />
              <button
                type="button"
                data-testid={`${testIdPrefix}-remove-${idx}`}
                onClick={() => onChange(removeListEntryAt(items, idx))}
                aria-label={`Hapus ${label} ke-${idx + 1}`}
                className="min-w-[40px] min-h-[40px] rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 cursor-pointer transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          type="text"
          data-testid={`${testIdPrefix}-add-input`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={addPlaceholder}
          className="flex-1 min-w-0 h-11 px-3 rounded-xl text-xs sm:text-sm bg-white dark:bg-zinc-900/90 border border-slate-200/90 dark:border-zinc-700/80 text-[#0F1E45] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/15 transition-colors"
        />
        <button
          type="button"
          data-testid={`${testIdPrefix}-add-btn`}
          onClick={handleAdd}
          disabled={!draft.trim()}
          className={`h-11 px-3.5 rounded-xl text-xs font-bold ${GLOBAL_THEME_SURFACES.secondaryBtn} inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 whitespace-nowrap`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Tambah</span>
        </button>
      </div>
    </div>
  );
};

interface InteractiveTagEditorProps {
  label: string;
  items: string[];
  onChange: (nextItems: string[]) => void;
  placeholder: string;
}

const InteractiveTagEditor: React.FC<InteractiveTagEditorProps> = ({
  label,
  items,
  onChange,
  placeholder,
}) => {
  const [draft, setDraft] = useState('');

  const handleAdd = () => {
    const next = addUniqueListEntry(items, draft);
    if (next !== items) {
      onChange(next);
    }
    setDraft('');
  };

  return (
    <div className="space-y-2">
      <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
        {label}
      </label>

      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {items.map((tag, idx) => (
            <span
              key={`${tag}-${idx}`}
              className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg text-xs font-medium bg-slate-100/90 dark:bg-zinc-800/90 text-[#0F1E45] dark:text-zinc-100 border border-slate-200/80 dark:border-zinc-700"
            >
              <span className="max-w-[220px] truncate">{tag}</span>
              <button
                type="button"
                onClick={() => onChange(removeListEntryAt(items, idx))}
                aria-label={`Hapus ${tag}`}
                className="w-6 h-6 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={placeholder}
          className="flex-1 min-w-0 h-10 px-3 rounded-xl text-xs bg-white dark:bg-zinc-900/90 border border-slate-200/90 dark:border-zinc-700/80 text-[#0F1E45] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-violet-500 transition-colors"
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={!draft.trim()}
          className="h-10 px-3 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-violet-50 dark:bg-zinc-800 dark:hover:bg-violet-950/60 text-slate-700 dark:text-zinc-200 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0"
        >
          + Tambah
        </button>
      </div>
    </div>
  );
};

const CreatorBriefPageComponent: React.FC<CreatorBriefPageProps> = ({
  brief,
  onChangeBrief,
  onReanalyze,
  onProceedToScript,
  isReanalyzing,
}) => {
  const [activeTab, setActiveTab] = useState<CreatorBriefTab>('core');
  const [supportTab, setSupportTab] = useState<CreatorSupportFactsTab>('facts');
  const [showCoreExtras, setShowCoreExtras] = useState(false);
  const [showAudienceOriginEditor, setShowAudienceOriginEditor] = useState(
    () =>
      brief.targetAudience.audienceOrigin === 'Berdasarkan asumsi AI' ||
      brief.targetAudience.audienceOrigin === 'Belum diketahui'
  );
  const [showAudienceExtras, setShowAudienceExtras] = useState(false);
  const [showCustomKnowledge, setShowCustomKnowledge] = useState(false);
  const [showSourcesModal, setShowSourcesModal] = useState(false);
  const [newPointDraft, setNewPointDraft] = useState('');

  const metrics = useMemo(() => getCreatorBriefSummaryMetrics(brief), [brief]);

  const orderedPoints = useMemo(
    () =>
      getOrderedDiscussionPoints(
        brief.keyPoints.points || [],
        brief.keyPoints.discussionOrder || []
      ),
    [brief.keyPoints.points, brief.keyPoints.discussionOrder]
  );

  const combinedNeedsAndMotivations = useMemo(
    () =>
      sanitizeListEntries([
        ...(brief.targetAudience.needs || []),
        ...(brief.targetAudience.motivations || []),
      ]),
    [brief.targetAudience.needs, brief.targetAudience.motivations]
  );

  const fieldCls =
    'rounded-xl border border-slate-200/90 dark:border-zinc-700/80 bg-white dark:bg-zinc-900/85 text-[#0F1E45] dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-violet-500/15 focus:border-violet-500 transition-colors';

  const handleAddDiscussionPoint = () => {
    const cleaned = newPointDraft.trim();
    if (!cleaned) return;
    const nextOrdered = addUniqueListEntry(orderedPoints, cleaned);
    if (nextOrdered !== orderedPoints) {
      const nextPoints = addUniqueListEntry(brief.keyPoints.points || [], cleaned);
      onChangeBrief({
        ...brief,
        keyPoints: {
          ...brief.keyPoints,
          points: nextPoints,
          discussionOrder: nextOrdered,
        },
      });
    }
    setNewPointDraft('');
  };

  const tabItems = [
    {
      id: 'core' as const,
      label: 'Inti Konten',
      line1: 'Inti',
      line2: 'Konten',
      Icon: Sparkles,
      isComplete: metrics.hasTopic && metrics.hasCoreDirection,
      count: 0,
    },
    {
      id: 'points' as const,
      label: 'Poin & Fakta',
      line1: 'Poin &',
      line2: 'Fakta',
      Icon: ListChecks,
      isComplete: metrics.pointsCount > 0,
      count: metrics.pointsCount,
    },
    {
      id: 'audience' as const,
      label: 'Audiens',
      line1: 'Target',
      line2: 'Audiens',
      Icon: Users,
      isComplete: metrics.hasAudienceProfile,
      count: 0,
    },
  ];

  const supportTabItems = [
    {
      id: 'facts' as const,
      label: 'Fakta & Angka',
      count: sanitizeListEntries(brief.keyPoints.factsAndNumbers || []).length,
    },
    {
      id: 'examples' as const,
      label: 'Contoh & Analogi',
      count: sanitizeListEntries(brief.keyPoints.supportingExamples || []).length,
    },
    {
      id: 'quotes' as const,
      label: 'Kutipan',
      count: sanitizeListEntries(brief.keyPoints.relevantQuotes || []).length,
    },
    {
      id: 'references' as const,
      label: 'Referensi',
      count: sanitizeListEntries(brief.keyPoints.sourceReferences || []).length,
    },
  ];

  const hasAuditAttention = metrics.warningCount > 0 || metrics.unverifiedCount > 0;
  const activeKindHint = CREATOR_CONTENT_KIND_HINTS[brief.categoryAndNiche.contentType];

  return (
    <div className="flex-1 flex flex-col gap-3.5">
      <div className="space-y-3 sm:space-y-4">

      {/* Contextual Source Status Strip (replaces bulky Section A accordion) */}
      <div
        className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors ${
          hasAuditAttention
            ? 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-300/75 dark:border-amber-800/50 text-amber-900 dark:text-amber-200'
            : 'bg-white/90 dark:bg-[#141A29] border-slate-200/90 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 text-xs font-medium">
          {hasAuditAttention ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span className="truncate tabular-nums">
            {brief.inputSummary.analyzedCount} sumber dianalisis
            {brief.inputSummary.failedCount > 0
              ? ` · ${brief.inputSummary.failedCount} gagal`
              : ''}
            {metrics.warningCount > 0
              ? ` · ${metrics.warningCount} catatan konflik/relevansi`
              : ''}
            {metrics.unverifiedCount > 0
              ? ` · ${metrics.unverifiedCount} klaim perlu dicek`
              : ''}
          </span>
        </div>

        <button
          type="button"
          data-testid="creator-brief-open-sources"
          onClick={() => setShowSourcesModal(true)}
          className={`min-h-[36px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 whitespace-nowrap ${
            hasAuditAttention
              ? 'bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-950 dark:text-amber-100'
              : GLOBAL_THEME_SURFACES.secondaryBtn
          }`}
        >
          <FileSearch className="w-3.5 h-3.5" />
          <span>Tinjau Bahan</span>
        </button>
      </div>

      {/* Page 5-Style Segmented 3-Tab Switcher */}
      <div
        role="tablist"
        aria-label="Bagian brief konten"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 select-none w-full"
      >
        {tabItems.map(({ id, label, line1, line2, Icon, isComplete, count }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              role="tab"
              aria-selected={active}
              aria-label={label}
              type="button"
              data-testid={`creator-brief-tab-${id}`}
              onClick={() => setActiveTab(id)}
              className={`interactive-btn flex items-center justify-center gap-1.5 py-1.5 px-1.5 sm:px-3 min-h-[44px] rounded-lg cursor-pointer transition-all min-w-0 text-[11px] sm:text-xs font-bold ${
                active
                  ? 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs ring-1 ring-violet-300/80 dark:ring-violet-700/80'
                  : 'text-slate-700 dark:text-zinc-200 hover:bg-white/70 dark:hover:bg-zinc-800/70'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 hidden sm:block ${
                  active
                    ? 'text-violet-600 dark:text-violet-400'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              />
              <span className="flex flex-col items-center justify-center text-center leading-[1.18] tracking-tight">
                <span>{line1}</span>
                <span>{line2}</span>
              </span>
              {count > 0 ? (
                <span className="text-[10px] font-extrabold text-violet-600 dark:text-violet-300 tabular-nums leading-none shrink-0">
                  ({count})
                </span>
              ) : (
                isComplete && (
                  <Check
                    aria-hidden="true"
                    className="w-3 h-3 text-emerald-600 dark:text-emerald-400 stroke-[2.75] shrink-0"
                  />
                )
              )}
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Clean 3-Tab Brief Studio */}
        <div className={`lg:col-span-8 ${GLOBAL_THEME_SURFACES.card} p-4 sm:p-6 space-y-5`}>

          {/* TAB 1: INTI & ARAH KONTEN */}
          {activeTab === 'core' && (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
              {/* Document-First Title & Topic */}
              <div className="pb-4 space-y-3">
                <div className="space-y-1">
                  <label
                    htmlFor="creator-brief-working-title"
                    className="block text-xs font-bold text-slate-600 dark:text-zinc-400"
                  >
                    Judul Kerja Konten *
                  </label>
                  <AutoResizeTextarea
                    id="creator-brief-working-title"
                    minHeight={44}
                    data-testid="creator-brief-working-title"
                    placeholder="Tulis judul kerja atau ide headline video..."
                    value={brief.topicAndCore.workingTitle}
                    onChange={(e) =>
                      onChangeBrief({
                        ...brief,
                        topicAndCore: {
                          ...brief.topicAndCore,
                          workingTitle: e.target.value,
                        },
                      })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm sm:text-base font-bold bg-slate-50/60 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 text-[#0F1E45] dark:text-white leading-snug focus:bg-white dark:focus:bg-zinc-900 focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/15 transition-colors"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="creator-brief-main-topic"
                    className="block text-xs font-bold text-slate-600 dark:text-zinc-400"
                  >
                    Topik Utama *
                  </label>
                  <input
                    id="creator-brief-main-topic"
                    type="text"
                    data-testid="creator-brief-main-topic"
                    placeholder="Tema pokok yang dibahas (3–8 kata)"
                    value={brief.topicAndCore.mainTopic}
                    onChange={(e) =>
                      onChangeBrief({
                        ...brief,
                        topicAndCore: {
                          ...brief.topicAndCore,
                          mainTopic: e.target.value,
                        },
                      })
                    }
                    onKeyDown={(e) => e.stopPropagation()}
                    className={`w-full h-11 px-3.5 text-xs sm:text-sm font-medium ${fieldCls}`}
                  />
                </div>
              </div>

              {/* Arah Narasi */}
              <div className="py-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                      Pesan Utama (Core Message)
                    </label>
                    <AutoResizeTextarea
                      minHeight={64}
                      placeholder="Satu kesimpulan utama yang ingin ditanamkan ke penonton"
                      value={brief.topicAndCore.coreMessage}
                      onChange={(e) =>
                        onChangeBrief({
                          ...brief,
                          topicAndCore: {
                            ...brief.topicAndCore,
                            coreMessage: e.target.value,
                          },
                        })
                      }
                      className={`w-full p-3 text-xs sm:text-sm leading-relaxed ${fieldCls}`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                      Sudut Pandang (Angle Konten)
                    </label>
                    <AutoResizeTextarea
                      minHeight={64}
                      placeholder="Pendekatan unik agar topik terasa segar dan menarik"
                      value={brief.topicAndCore.angle}
                      onChange={(e) =>
                        onChangeBrief({
                          ...brief,
                          topicAndCore: {
                            ...brief.topicAndCore,
                            angle: e.target.value,
                          },
                        })
                      }
                      className={`w-full p-3 text-xs sm:text-sm leading-relaxed ${fieldCls}`}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="creator-brief-content-goal"
                    className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200"
                  >
                    Tujuan Konten
                  </label>
                  <AutoResizeTextarea
                    id="creator-brief-content-goal"
                    minHeight={48}
                    data-testid="creator-brief-content-goal"
                    placeholder="Hasil atau tindakan yang diharapkan dari audiens setelah menonton"
                    value={brief.topicAndCore.contentGoal}
                    onChange={(e) =>
                      onChangeBrief({
                        ...brief,
                        topicAndCore: {
                          ...brief.topicAndCore,
                          contentGoal: e.target.value,
                        },
                      })
                    }
                    className={`w-full px-3 py-2.5 text-xs sm:text-sm leading-snug ${fieldCls}`}
                  />
                </div>
              </div>

              {/* Jenis Konten & Kategori (1-Click Quick Select) */}
              <div className="py-4 space-y-3">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                      Jenis Konten
                    </span>
                    {activeKindHint && (
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                        {activeKindHint}
                      </span>
                    )}
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Jenis Konten"
                    data-testid="creator-brief-content-type"
                    className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
                  >
                    {CREATOR_CONTENT_KINDS.map((kind) => {
                      const active = brief.categoryAndNiche.contentType === kind;
                      return (
                        <button
                          key={kind}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() =>
                            onChangeBrief({
                              ...brief,
                              categoryAndNiche: {
                                ...brief.categoryAndNiche,
                                contentType: kind,
                              },
                            })
                          }
                          className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border text-center cursor-pointer transition-colors whitespace-nowrap truncate ${
                            active
                              ? 'bg-violet-600 text-white border-violet-600 shadow-2xs'
                              : 'bg-white dark:bg-zinc-900/80 border-slate-200/90 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-violet-400/70 hover:text-violet-700 dark:hover:text-violet-300'
                          }`}
                        >
                          {kind}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                      Kategori
                    </label>
                    <input
                      type="text"
                      value={brief.categoryAndNiche.category}
                      onChange={(e) =>
                        onChangeBrief({
                          ...brief,
                          categoryAndNiche: {
                            ...brief.categoryAndNiche,
                            category: e.target.value,
                          },
                        })
                      }
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Misal: Edukasi & Karir"
                      className={`w-full h-10 px-3 text-xs sm:text-sm ${fieldCls}`}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {CREATOR_CATEGORY_PRESETS.slice(0, 5).map((cat) => {
                        const selected =
                          brief.categoryAndNiche.category.trim().toLowerCase() ===
                          cat.toLowerCase();
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() =>
                              onChangeBrief({
                                ...brief,
                                categoryAndNiche: {
                                  ...brief.categoryAndNiche,
                                  category: cat,
                                },
                              })
                            }
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                              selected
                                ? 'bg-violet-600 text-white'
                                : 'bg-slate-100 hover:bg-violet-50 dark:bg-zinc-800 dark:hover:bg-violet-950/60 text-slate-600 hover:text-violet-700 dark:text-zinc-300 dark:hover:text-violet-300'
                            }`}
                          >
                            {cat}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                      Sub-Niche
                    </label>
                    <input
                      type="text"
                      value={brief.categoryAndNiche.subNiche}
                      onChange={(e) =>
                        onChangeBrief({
                          ...brief,
                          categoryAndNiche: {
                            ...brief.categoryAndNiche,
                            subNiche: e.target.value,
                          },
                        })
                      }
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Misal: Manajemen Waktu Kreator"
                      className={`w-full h-10 px-3 text-xs sm:text-sm ${fieldCls}`}
                    />
                  </div>
                </div>
              </div>

              {/* Progressive Disclosure: Detail & Subtopik Tambahan */}
              <div className="pt-3">
                <button
                  type="button"
                  aria-expanded={showCoreExtras}
                  onClick={() => setShowCoreExtras((prev) => !prev)}
                  className="min-h-[40px] w-full flex items-center justify-between text-left text-xs font-bold text-slate-600 hover:text-[#0F1E45] dark:text-zinc-400 dark:hover:text-white cursor-pointer transition-colors"
                >
                  <span>
                    Konteks &amp; Subtopik Tambahan
                    {brief.topicAndCore.subTopics.length > 0
                      ? ` · ${brief.topicAndCore.subTopics.length} subtopik`
                      : ''}
                  </span>
                  {showCoreExtras ? (
                    <ChevronUp className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                </button>

                {showCoreExtras && (
                  <div className="pt-3 space-y-3">
                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                        Janji Konten (Value Proposition)
                      </label>
                      <AutoResizeTextarea
                        minHeight={44}
                        placeholder="Manfaat nyata yang diperoleh penonton dari video ini"
                        value={brief.topicAndCore.valueProposition}
                        onChange={(e) =>
                          onChangeBrief({
                            ...brief,
                            topicAndCore: {
                              ...brief.topicAndCore,
                              valueProposition: e.target.value,
                            },
                          })
                        }
                        className={`w-full px-3 py-2 text-xs sm:text-sm leading-snug ${fieldCls}`}
                      />
                    </div>

                    <InteractiveTagEditor
                      label="Subtopik Pendukung"
                      items={brief.topicAndCore.subTopics}
                      onChange={(nextSubTopics) =>
                        onChangeBrief({
                          ...brief,
                          topicAndCore: {
                            ...brief.topicAndCore,
                            subTopics: nextSubTopics,
                          },
                        })
                      }
                      placeholder="Ketik subtopik lalu tekan Enter..."
                    />

                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                        Ringkasan Pemahaman Bahan
                      </label>
                      <AutoResizeTextarea
                        minHeight={56}
                        value={brief.topicAndCore.appUnderstandingSummary}
                        onChange={(e) =>
                          onChangeBrief({
                            ...brief,
                            topicAndCore: {
                              ...brief.topicAndCore,
                              appUnderstandingSummary: e.target.value,
                            },
                          })
                        }
                        className={`w-full p-2.5 text-xs leading-relaxed ${fieldCls}`}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: POIN & BAHAN FAKTA */}
          {activeTab === 'points' && (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
              {/* Kedalaman Pembahasan (Segmented 1-Click) */}
              <div className="pb-4 space-y-2">
                <span className="block text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100">
                  Kedalaman Pembahasan
                </span>
                <div
                  role="radiogroup"
                  aria-label="Kedalaman Pembahasan"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/90 border border-slate-200/75 dark:border-zinc-800"
                >
                  {CREATOR_DEPTH_LEVELS.map((level) => {
                    const active = brief.keyPoints.depthLevel === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          onChangeBrief({
                            ...brief,
                            keyPoints: {
                              ...brief.keyPoints,
                              depthLevel: level,
                            },
                          })
                        }
                        className={`min-h-[40px] rounded-lg text-xs font-semibold cursor-pointer transition-all whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-[#1E293B] text-violet-600 dark:text-violet-300 shadow-xs font-bold'
                            : 'text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-zinc-200'
                        }`}
                      >
                        {level}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Unified Interactive Ordered Discussion Points */}
              <div className="py-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100">
                    Alur Poin Pembahasan
                  </h3>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 tabular-nums">
                    {orderedPoints.length} poin
                    {metrics.expandCount > 0 ? ` · ${metrics.expandCount} diperdalam` : ''}
                    {metrics.omitCount > 0 ? ` · ${metrics.omitCount} dilewati` : ''}
                  </span>
                </div>

                {orderedPoints.length > 0 && (
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 rounded-xl border border-slate-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 overflow-hidden">
                    {orderedPoints.map((point, idx) => {
                      const status = getPointPriorityStatus(
                        point,
                        brief.keyPoints.pointsToExpand || [],
                        brief.keyPoints.pointsToOmit || []
                      );
                      return (
                        <div
                          key={`point-row-${idx}`}
                          className={`p-2.5 sm:px-3 flex flex-col sm:flex-row sm:items-center gap-2 transition-colors ${
                            status === 'omit'
                              ? 'bg-slate-50/80 dark:bg-zinc-950/60 opacity-70'
                              : status === 'expand'
                              ? 'bg-violet-50/40 dark:bg-violet-950/20'
                              : ''
                          }`}
                        >
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <span className="w-5 text-[11px] font-mono font-semibold tabular-nums text-slate-400 dark:text-zinc-500 shrink-0">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <input
                              type="text"
                              value={point}
                              onChange={(e) =>
                                onChangeBrief({
                                  ...brief,
                                  keyPoints: renameDiscussionPoint(
                                    brief.keyPoints,
                                    point,
                                    e.target.value,
                                    orderedPoints,
                                    idx
                                  ),
                                })
                              }
                              onKeyDown={(e) => e.stopPropagation()}
                              className={`flex-1 min-w-0 min-h-[38px] bg-transparent text-xs sm:text-sm focus:outline-none ${
                                status === 'omit'
                                  ? 'line-through text-slate-500 dark:text-zinc-400'
                                  : 'text-[#0F1E45] dark:text-white font-medium'
                              }`}
                            />
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-1 pl-7 sm:pl-0 shrink-0">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeBrief({
                                    ...brief,
                                    keyPoints: setPointPriorityStatus(
                                      brief.keyPoints,
                                      point,
                                      status === 'expand' ? 'normal' : 'expand'
                                    ),
                                  })
                                }
                                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                                  status === 'expand'
                                    ? 'bg-violet-600 text-white'
                                    : 'bg-slate-100 hover:bg-violet-50 dark:bg-zinc-800 dark:hover:bg-violet-950/50 text-slate-600 hover:text-violet-700 dark:text-zinc-300'
                                }`}
                              >
                                Perdalam
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeBrief({
                                    ...brief,
                                    keyPoints: setPointPriorityStatus(
                                      brief.keyPoints,
                                      point,
                                      status === 'omit' ? 'normal' : 'omit'
                                    ),
                                  })
                                }
                                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                                  status === 'omit'
                                    ? 'bg-slate-700 text-white dark:bg-zinc-600'
                                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300'
                                }`}
                              >
                                Lewati
                              </button>
                            </div>

                            <div className="flex items-center gap-0.5 ml-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  onChangeBrief({
                                    ...brief,
                                    keyPoints: {
                                      ...brief.keyPoints,
                                      discussionOrder: moveListEntry(orderedPoints, idx, -1),
                                    },
                                  })
                                }
                                aria-label={`Naikkan urutan poin ${idx + 1}`}
                                className="min-w-[34px] min-h-[34px] rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-[#0F1E45] hover:bg-slate-100 dark:hover:text-white dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === orderedPoints.length - 1}
                                onClick={() =>
                                  onChangeBrief({
                                    ...brief,
                                    keyPoints: {
                                      ...brief.keyPoints,
                                      discussionOrder: moveListEntry(orderedPoints, idx, 1),
                                    },
                                  })
                                }
                                aria-label={`Turunkan urutan poin ${idx + 1}`}
                                className="min-w-[34px] min-h-[34px] rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-[#0F1E45] hover:bg-slate-100 dark:hover:text-white dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeBrief({
                                    ...brief,
                                    keyPoints: removeDiscussionPointAt(
                                      brief.keyPoints,
                                      orderedPoints,
                                      idx
                                    ),
                                  })
                                }
                                aria-label={`Hapus poin ${idx + 1}`}
                                className="min-w-[34px] min-h-[34px] rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 cursor-pointer transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newPointDraft}
                    onChange={(e) => setNewPointDraft(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddDiscussionPoint();
                      }
                    }}
                    placeholder="Tambah poin pembahasan baru..."
                    className={`flex-1 min-w-0 h-11 px-3 text-xs sm:text-sm ${fieldCls}`}
                  />
                  <button
                    type="button"
                    onClick={handleAddDiscussionPoint}
                    disabled={!newPointDraft.trim()}
                    className="h-11 px-3.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-violet-50 dark:bg-zinc-800 dark:hover:bg-violet-950/60 text-[#0F1E45] hover:text-violet-700 dark:text-zinc-100 dark:hover:text-violet-300 border border-slate-200/90 dark:border-zinc-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah</span>
                  </button>
                </div>
              </div>

              {/* Supporting Facts, Examples, Quotes, References Switcher */}
              <div className="pt-4 space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {supportTabItems.map(({ id, label, count }) => {
                    const active = supportTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSupportTab(id)}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap tabular-nums ${
                          active
                            ? 'bg-violet-50/90 dark:bg-violet-950/50 border-violet-500/80 dark:border-violet-400 text-violet-700 dark:text-violet-200 font-bold'
                            : 'bg-white dark:bg-zinc-900/70 border-slate-200/90 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-zinc-200'
                        }`}
                      >
                        {label}
                        {count > 0 ? ` (${count})` : ''}
                      </button>
                    );
                  })}
                </div>

                {supportTab === 'facts' && (
                  <InteractiveListEditor
                    label="Fakta & Angka Penting"
                    items={brief.keyPoints.factsAndNumbers}
                    onChange={(next) =>
                      onChangeBrief({
                        ...brief,
                        keyPoints: {
                          ...brief.keyPoints,
                          factsAndNumbers: sanitizeListEntries(next),
                        },
                      })
                    }
                    addPlaceholder="+ Tambah fakta atau angka terverifikasi..."
                    testIdPrefix="creator-brief-facts-numbers"
                  />
                )}

                {supportTab === 'examples' && (
                  <InteractiveListEditor
                    label="Contoh & Ilustrasi Pendukung"
                    items={brief.keyPoints.supportingExamples}
                    onChange={(next) =>
                      onChangeBrief({
                        ...brief,
                        keyPoints: {
                          ...brief.keyPoints,
                          supportingExamples: sanitizeListEntries(next),
                        },
                      })
                    }
                    addPlaceholder="+ Tambah contoh kasus atau analogi..."
                    testIdPrefix="creator-brief-supporting-examples"
                  />
                )}

                {supportTab === 'quotes' && (
                  <InteractiveListEditor
                    label="Kutipan Asli"
                    items={brief.keyPoints.relevantQuotes}
                    onChange={(next) =>
                      onChangeBrief({
                        ...brief,
                        keyPoints: {
                          ...brief.keyPoints,
                          relevantQuotes: sanitizeListEntries(next),
                        },
                      })
                    }
                    addPlaceholder="+ Tambah kutipan langsung dari sumber..."
                    testIdPrefix="creator-brief-quotes"
                  />
                )}

                {supportTab === 'references' && (
                  <InteractiveListEditor
                    label="Referensi Sumber"
                    items={brief.keyPoints.sourceReferences}
                    onChange={(next) =>
                      onChangeBrief({
                        ...brief,
                        keyPoints: {
                          ...brief.keyPoints,
                          sourceReferences: sanitizeListEntries(next),
                        },
                      })
                    }
                    addPlaceholder="+ Tambah nama artikel, buku, atau sumber..."
                    testIdPrefix="creator-brief-source-refs"
                  />
                )}
              </div>
            </div>
          )}

          {/* TAB 3: TARGET AUDIENS */}
          {activeTab === 'audience' && (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
              {/* Calm Audience Origin Header + Optional Assumptions */}
              <div className="pb-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-slate-600 dark:text-zinc-300">
                    <span className="font-semibold text-slate-500 dark:text-zinc-400">
                      Sumber profil audiens:{' '}
                    </span>
                    <span className="font-bold text-[#0F1E45] dark:text-white">
                      {brief.targetAudience.audienceOrigin}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAudienceOriginEditor((prev) => !prev)}
                    className="text-xs font-semibold text-violet-600 dark:text-violet-300 hover:underline cursor-pointer"
                  >
                    {showAudienceOriginEditor ? 'Sembunyikan' : 'Ubah sumber & catatan'}
                  </button>
                </div>

                {showAudienceOriginEditor && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <ColorfulSelectMenu
                      label="Asal Penentuan Audiens"
                      columns={1}
                      value={brief.targetAudience.audienceOrigin}
                      options={CREATOR_AUDIENCE_ORIGINS.map((o) => ({ value: o, label: o }))}
                      onChange={(val) =>
                        onChangeBrief({
                          ...brief,
                          targetAudience: {
                            ...brief.targetAudience,
                            audienceOrigin: val,
                          },
                        })
                      }
                    />
                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                        Catatan Fakta vs Asumsi
                      </label>
                      <AutoResizeTextarea
                        minHeight={38}
                        data-testid="creator-brief-assumption-notes"
                        placeholder="Penjelasan mana data sumber dan mana perkiraan AI"
                        value={brief.targetAudience.assumptionNotes || ''}
                        onChange={(e) =>
                          onChangeBrief({
                            ...brief,
                            targetAudience: {
                              ...brief.targetAudience,
                              assumptionNotes: e.target.value,
                            },
                          })
                        }
                        className={`w-full px-3 py-2 text-xs leading-snug ${fieldCls}`}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Demographic & Knowledge Chips */}
              <div className="py-4 space-y-4">
                {/* Tingkat Pengetahuan */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                      Tingkat Pengetahuan Audiens
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCustomKnowledge((prev) => !prev)}
                      className="text-[11px] font-semibold text-violet-600 dark:text-violet-300 hover:underline cursor-pointer"
                    >
                      {showCustomKnowledge ? 'Gunakan preset' : 'Ketik khusus'}
                    </button>
                  </div>

                  {showCustomKnowledge ? (
                    <input
                      type="text"
                      placeholder="Misal: Praktisi senior, pemilik UMKM"
                      value={brief.targetAudience.knowledgeLevel}
                      onChange={(e) =>
                        onChangeBrief({
                          ...brief,
                          targetAudience: {
                            ...brief.targetAudience,
                            knowledgeLevel: e.target.value,
                          },
                        })
                      }
                      onKeyDown={(e) => e.stopPropagation()}
                      className={`w-full h-10 px-3 text-xs sm:text-sm ${fieldCls}`}
                    />
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {CREATOR_KNOWLEDGE_PRESETS.map((lvl) => {
                        const selected =
                          brief.targetAudience.knowledgeLevel.trim().toLowerCase() ===
                          lvl.toLowerCase();
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() =>
                              onChangeBrief({
                                ...brief,
                                targetAudience: {
                                  ...brief.targetAudience,
                                  knowledgeLevel: selected ? '' : lvl,
                                },
                              })
                            }
                            className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                              selected
                                ? 'bg-violet-600 text-white border-violet-600'
                                : 'bg-white dark:bg-zinc-900/80 border-slate-200/90 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-violet-400/70'
                            }`}
                          >
                            {lvl}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Usia & Gender Presets */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                        Rentang Usia
                      </label>
                      {brief.targetAudience.ageRange && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeBrief({
                              ...brief,
                              targetAudience: { ...brief.targetAudience, ageRange: '' },
                            })
                          }
                          className="text-[11px] font-medium text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          Kosongkan
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="Kosongkan jika belum diketahui"
                      value={brief.targetAudience.ageRange}
                      onChange={(e) =>
                        onChangeBrief({
                          ...brief,
                          targetAudience: {
                            ...brief.targetAudience,
                            ageRange: e.target.value,
                          },
                        })
                      }
                      onKeyDown={(e) => e.stopPropagation()}
                      className={`w-full h-10 px-3 text-xs sm:text-sm ${fieldCls}`}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {CREATOR_AGE_PRESETS.map((age) => {
                        const selected =
                          brief.targetAudience.ageRange.trim().toLowerCase() ===
                          age.toLowerCase();
                        return (
                          <button
                            key={age}
                            type="button"
                            onClick={() =>
                              onChangeBrief({
                                ...brief,
                                targetAudience: {
                                  ...brief.targetAudience,
                                  ageRange: selected ? '' : age,
                                },
                              })
                            }
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                              selected
                                ? 'bg-violet-600 text-white'
                                : 'bg-slate-100 hover:bg-violet-50 dark:bg-zinc-800 dark:hover:bg-violet-950/60 text-slate-600 hover:text-violet-700 dark:text-zinc-300'
                            }`}
                          >
                            {age}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                        Gender (jika relevan)
                      </label>
                      {brief.targetAudience.gender && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeBrief({
                              ...brief,
                              targetAudience: { ...brief.targetAudience, gender: '' },
                            })
                          }
                          className="text-[11px] font-medium text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          Kosongkan
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="Kosongkan jika umum / belum diketahui"
                      value={brief.targetAudience.gender}
                      onChange={(e) =>
                        onChangeBrief({
                          ...brief,
                          targetAudience: {
                            ...brief.targetAudience,
                            gender: e.target.value,
                          },
                        })
                      }
                      onKeyDown={(e) => e.stopPropagation()}
                      className={`w-full h-10 px-3 text-xs sm:text-sm ${fieldCls}`}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {CREATOR_GENDER_PRESETS.map((g) => {
                        const selected =
                          brief.targetAudience.gender.trim().toLowerCase() === g.toLowerCase();
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() =>
                              onChangeBrief({
                                ...brief,
                                targetAudience: {
                                  ...brief.targetAudience,
                                  gender: selected ? '' : g,
                                },
                              })
                            }
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                              selected
                                ? 'bg-violet-600/15 border border-violet-500/45 text-violet-700 dark:text-violet-300'
                                : GLOBAL_THEME_SURFACES.mutedBtn
                            }`}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Psikologi Audiens */}
              <div className="py-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                      Situasi Audiens Saat Ini
                    </label>
                    <AutoResizeTextarea
                      minHeight={56}
                      data-testid="creator-brief-audience-situation"
                      placeholder="Kondisi nyata yang sedang dihadapi audiens"
                      value={brief.targetAudience.audienceSituation}
                      onChange={(e) =>
                        onChangeBrief({
                          ...brief,
                          targetAudience: {
                            ...brief.targetAudience,
                            audienceSituation: e.target.value,
                          },
                        })
                      }
                      className={`w-full p-2.5 text-xs sm:text-sm leading-relaxed ${fieldCls}`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                      Hasil yang Diharapkan Audiens
                    </label>
                    <AutoResizeTextarea
                      minHeight={56}
                      data-testid="creator-brief-expected-outcome"
                      placeholder="Perubahan atau hasil yang dicari audiens"
                      value={brief.targetAudience.expectedOutcome}
                      onChange={(e) =>
                        onChangeBrief({
                          ...brief,
                          targetAudience: {
                            ...brief.targetAudience,
                            expectedOutcome: e.target.value,
                          },
                        })
                      }
                      className={`w-full p-2.5 text-xs sm:text-sm leading-relaxed ${fieldCls}`}
                    />
                  </div>
                </div>

                <InteractiveListEditor
                  label="Masalah Utama Audiens"
                  items={brief.targetAudience.mainProblems}
                  onChange={(next) =>
                    onChangeBrief({
                      ...brief,
                      targetAudience: {
                        ...brief.targetAudience,
                        mainProblems: sanitizeListEntries(next),
                      },
                    })
                  }
                  addPlaceholder="+ Tambah masalah audiens..."
                  testIdPrefix="creator-brief-problems"
                />

                <InteractiveListEditor
                  label="Kebutuhan & Motivasi Menonton"
                  items={combinedNeedsAndMotivations}
                  onChange={(next) =>
                    onChangeBrief({
                      ...brief,
                      targetAudience: {
                        ...brief.targetAudience,
                        needs: sanitizeListEntries(next),
                        motivations: [],
                      },
                    })
                  }
                  addPlaceholder="+ Tambah kebutuhan atau motivasi audiens..."
                  testIdPrefix="creator-brief-needs"
                />
              </div>

              {/* Progressive Disclosure: Lokasi & Kebiasaan Konsumsi */}
              <div className="pt-3">
                <button
                  type="button"
                  aria-expanded={showAudienceExtras}
                  onClick={() => setShowAudienceExtras((prev) => !prev)}
                  className="min-h-[40px] w-full flex items-center justify-between text-left text-xs font-bold text-slate-600 hover:text-[#0F1E45] dark:text-zinc-400 dark:hover:text-white cursor-pointer transition-colors"
                >
                  <span>Lokasi &amp; Kebiasaan Konsumsi Konten (Opsional)</span>
                  {showAudienceExtras ? (
                    <ChevronUp className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                </button>

                {showAudienceExtras && (
                  <div className="pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                        Lokasi / Konteks Geografis
                      </label>
                      <input
                        type="text"
                        placeholder="Kosongkan jika tidak spesifik"
                        value={brief.targetAudience.location}
                        onChange={(e) =>
                          onChangeBrief({
                            ...brief,
                            targetAudience: {
                              ...brief.targetAudience,
                              location: e.target.value,
                            },
                          })
                        }
                        onKeyDown={(e) => e.stopPropagation()}
                        className={`w-full h-10 px-3 text-xs sm:text-sm ${fieldCls}`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                        Kebiasaan Konsumsi Konten
                      </label>
                      <AutoResizeTextarea
                        minHeight={40}
                        placeholder="Misal: Suka video cepat di bawah 60 detik"
                        value={brief.targetAudience.consumptionHabits}
                        onChange={(e) =>
                          onChangeBrief({
                            ...brief,
                            targetAudience: {
                              ...brief.targetAudience,
                              consumptionHabits: e.target.value,
                            },
                          })
                        }
                        className={`w-full px-3 py-2 text-xs leading-snug ${fieldCls}`}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Live Brief Strategy Snapshot (Desktop) */}
        <aside
          aria-label="Ringkasan strategi brief konten"
          className={`hidden lg:block lg:col-span-4 lg:sticky lg:top-20 ${GLOBAL_THEME_SURFACES.card} p-4 sm:p-5 space-y-3`}
        >
          <div className="flex items-center gap-2 text-xs font-bold text-[#0F1E45] dark:text-white">
            <ClipboardCheck className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
            <span>Ringkasan Strategi Brief</span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 text-xs">
            <div className="py-2 first:pt-0 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400 shrink-0">Judul / Topik</span>
              <span className="font-bold text-[#0F1E45] dark:text-white truncate max-w-[175px]">
                {brief.topicAndCore.workingTitle.trim() ||
                  brief.topicAndCore.mainTopic.trim() ||
                  'Belum diisi'}
              </span>
            </div>

            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400 shrink-0">Format</span>
              <span className="font-semibold text-slate-700 dark:text-zinc-300 truncate max-w-[175px]">
                {brief.categoryAndNiche.contentType} · {brief.keyPoints.depthLevel}
              </span>
            </div>

            <div className="py-2 flex items-start justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400 shrink-0">Angle</span>
              <span className="font-medium text-slate-700 dark:text-zinc-300 text-right line-clamp-2 max-w-[180px]">
                {brief.topicAndCore.angle.trim() || 'Opsional'}
              </span>
            </div>

            <div className="py-2 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400 shrink-0">Poin Bahasan</span>
              <span className="font-semibold text-violet-700 dark:text-violet-300 tabular-nums">
                {metrics.pointsCount} poin
                {metrics.expandCount > 0 ? ` · ${metrics.expandCount} fokus` : ''}
              </span>
            </div>

            <div className="py-2 last:pb-0 flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-zinc-400 shrink-0">Audiens</span>
              <span className="font-semibold text-slate-700 dark:text-zinc-300 truncate max-w-[175px]">
                {metrics.audienceSummaryLine}
              </span>
            </div>
          </div>
        </aside>
      </div>
      </div>

      {/* Uniform Sticky Bottom Action Bar */}
      <div className={GLOBAL_THEME_SURFACES.stickyBottomBar}>
        <div className="min-w-0 flex items-center gap-2">
          <button
            type="button"
            onClick={onReanalyze}
            disabled={isReanalyzing}
            className={`interactive-btn min-h-[38px] px-3 rounded-xl text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0`}
          >
            {isReanalyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{isReanalyzing ? 'Menganalisis...' : 'Analisis Ulang'}</span>
          </button>

          <span className="hidden sm:inline text-[11px] font-medium text-slate-500 dark:text-zinc-400 truncate tabular-nums">
            {metrics.pointsCount} poin bahasan
          </span>
        </div>

        {onProceedToScript && (
          <button
            type="button"
            data-testid="creator-step2-primary-btn"
            onClick={onProceedToScript}
            disabled={!metrics.hasTopic}
            className="interactive-press min-h-[42px] px-4 sm:px-6 rounded-xl bg-violet-600 hover:bg-violet-700 active:bg-violet-800 disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200 dark:disabled:bg-zinc-800/90 dark:disabled:text-zinc-500 dark:disabled:border-zinc-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm shadow-violet-600/20 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <span>Lanjut Atur Skrip</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        )}
      </div>

      {/* Source Summary & Audit Drawer/Modal */}
      <CreatorBriefSourcesModal
        isOpen={showSourcesModal}
        onClose={() => setShowSourcesModal(false)}
        brief={brief}
        onChangeBrief={onChangeBrief}
      />
    </div>
  );
};

export const CreatorBriefPage = React.memo(CreatorBriefPageComponent);
