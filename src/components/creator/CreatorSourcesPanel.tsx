/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  FileText,
  Link2,
  Upload,
  Mic,
  Video,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Clock,
  Loader2,
  Copy,
  Check,
  Edit3,
  Trash2,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  BookOpen,
} from 'lucide-react';
import type {
  CreatorInputSource,
  CreatorInputStatus,
  CreatorInputType,
} from '../../types/creator';
import { CREATOR_FILE_LIMITS } from '../../utils/creatorHelpers';
import {
  CREATOR_INPUT_TYPE_LABELS,
  getCreatorSourceWordStats,
} from '../../utils/creatorInputHelpers';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { AutoResizeTextarea } from './AutoResizeTextarea';

interface CreatorSourcesPanelProps {
  sources: CreatorInputSource[];
  validCount: number;
  failedCount: number;
  processingCount: number;
  isAnalyzingBrief: boolean;
  editingSourceId: string | null;
  editingTitleDraft: string;
  editingContentDraft: string;
  copiedFieldKey: string | null;
  onStartEdit: (src: CreatorInputSource) => void;
  onCancelEdit: () => void;
  onChangeEditingTitle: (val: string) => void;
  onChangeEditingContent: (val: string) => void;
  onSaveEdit: (src: CreatorInputSource) => void;
  onCopyContent: (content: string, fieldKey: string) => void;
  onDeleteSource: (id: string) => void;
  onRetrySource: (src: CreatorInputSource) => void;
  onAnalyzeReadySources: () => void;
}

function getSourceTypeIcon(type: CreatorInputType) {
  switch (type) {
    case 'url':
      return Link2;
    case 'file':
      return Upload;
    case 'audio':
      return Mic;
    case 'video':
      return Video;
    case 'image':
      return ImageIcon;
    case 'text':
    default:
      return FileText;
  }
}

function getSourceStatusMeta(status: CreatorInputStatus) {
  switch (status) {
    case 'success':
      return {
        label: 'Siap',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        Icon: CheckCircle2,
      };
    case 'processing':
      return {
        label: 'Memproses...',
        textClass: 'text-violet-700 dark:text-violet-300',
        Icon: Loader2,
      };
    case 'error':
      return {
        label: 'Gagal',
        textClass: 'text-rose-700 dark:text-rose-400',
        Icon: AlertCircle,
      };
    case 'attention':
      return {
        label: 'Perlu cek',
        textClass: 'text-amber-700 dark:text-amber-400',
        Icon: AlertTriangle,
      };
    case 'waiting':
    default:
      return {
        label: 'Menunggu',
        textClass: 'text-slate-500 dark:text-zinc-400',
        Icon: Clock,
      };
  }
}

export const CreatorSourcesPanel: React.FC<CreatorSourcesPanelProps> = ({
  sources,
  validCount,
  failedCount,
  processingCount,
  isAnalyzingBrief,
  editingSourceId,
  editingTitleDraft,
  editingContentDraft,
  copiedFieldKey,
  onStartEdit,
  onCancelEdit,
  onChangeEditingTitle,
  onChangeEditingContent,
  onSaveEdit,
  onCopyContent,
  onDeleteSource,
  onRetrySource,
  onAnalyzeReadySources,
}) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const hasSources = sources.length > 0;

  return (
    <aside
      aria-label="Bahan siap pindai"
      className={`${
        hasSources ? 'flex' : 'hidden lg:flex'
      } flex-col ${GLOBAL_THEME_SURFACES.card} p-4 sm:p-5 gap-3.5`}
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
            <h2 className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white tracking-tight">
              Bahan Siap Pindai
            </h2>
          </div>
          {hasSources && (
            <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              {validCount} siap
              {failedCount > 0 ? ` · ${failedCount} gagal` : ''}
              {processingCount > 0 ? ` · ${processingCount} memproses` : ''}
            </p>
          )}
        </div>
        <span className="text-xs font-bold text-slate-500 dark:text-zinc-400 tabular-nums shrink-0">
          {sources.length}/{CREATOR_FILE_LIMITS.maxFilesPerSession}
        </span>
      </div>

      {/* Minimal Empty Placeholder OR Populated List */}
      {!hasSources ? (
        <div className="pt-3 border-t border-slate-100 dark:border-zinc-800/80 text-xs text-slate-400 dark:text-zinc-500 flex items-center gap-2">
          <span>Belum ada bahan.</span>
        </div>
      ) : (
        /* Populated Readable List (Hairline Dividers, Zero Nested Cards) */
        <div
          data-testid="creator-sources-list"
          className="border-t border-slate-100 dark:border-zinc-800/90 divide-y divide-slate-100 dark:divide-zinc-800/90"
        >
          {sources.map((src) => {
            const TypeIcon = getSourceTypeIcon(src.type);
            const statusMeta = getSourceStatusMeta(src.status);
            const StatusIcon = statusMeta.Icon;
            const isEditing = editingSourceId === src.id;
            const bodyText = (src.extractedContent || src.errorMessage || '').trim();
            const stats = getCreatorSourceWordStats(src.extractedContent || '');
            const isExpanded = Boolean(expandedIds[src.id]);
            const contentCopied = copiedFieldKey === `${src.id}-content`;
            const canRetry = src.status === 'error' && Boolean(src.metadata?.retryPayload);

            return (
              <article
                key={src.id}
                data-testid={`creator-source-item-${src.id}`}
                className="py-3.5 first:pt-3 last:pb-0.5 space-y-2"
              >
                {/* Clean Unboxed Metadata Line */}
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-zinc-300">
                      <TypeIcon className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                      <span>{CREATOR_INPUT_TYPE_LABELS[src.type]}</span>
                    </span>
                    <span className="text-slate-300 dark:text-zinc-700" aria-hidden="true">
                      ·
                    </span>
                    <span className={`inline-flex items-center gap-1 font-semibold ${statusMeta.textClass}`}>
                      <StatusIcon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          src.status === 'processing' ? 'animate-spin' : ''
                        }`}
                      />
                      <span>{statusMeta.label}</span>
                    </span>
                    {stats.words > 0 && (
                      <>
                        <span className="text-slate-300 dark:text-zinc-700" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500 dark:text-zinc-400 tabular-nums">
                          ~{stats.words.toLocaleString('id-ID')} kata
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Source Title */}
                {!isEditing && (
                  <h3 className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white leading-snug line-clamp-2 break-words">
                    {src.sourceName}
                  </h3>
                )}

                {/* Inline Editor OR Readable Preview + Expandable Full Reader */}
                {isEditing ? (
                  <div className="space-y-2 pt-0.5">
                    <input
                      type="text"
                      value={editingTitleDraft}
                      onChange={(e) => onChangeEditingTitle(e.target.value)}
                      placeholder="Judul bahan..."
                      aria-label="Judul bahan"
                      className="w-full h-9 px-3 rounded-lg text-xs font-bold bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#0F1E45] dark:text-white focus:border-violet-500 focus:ring-2 focus:ring-violet-500/15 focus:outline-none"
                    />
                    <AutoResizeTextarea
                      minHeight={108}
                      value={editingContentDraft}
                      onChange={(e) => onChangeEditingContent(e.target.value)}
                      placeholder="Isi bahan..."
                      aria-label="Isi bahan"
                      className="w-full p-3 rounded-xl text-xs bg-white dark:bg-zinc-900 border border-violet-400 dark:border-violet-500 text-[#0F1E45] dark:text-white focus:outline-none leading-relaxed"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={onCancelEdit}
                        className="interactive-btn h-8 px-3 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => onSaveEdit(src)}
                        className="interactive-btn h-8 px-3.5 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-700 text-white cursor-pointer"
                      >
                        Simpan
                      </button>
                    </div>
                  </div>
                ) : src.status === 'processing' ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                    Sedang membaca dan merangkum isi bahan...
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <div
                      className={
                        isExpanded
                          ? 'max-h-64 overflow-y-auto pr-1 text-xs text-slate-700 dark:text-zinc-300 leading-relaxed whitespace-pre-line break-words'
                          : 'text-xs text-slate-600 dark:text-zinc-300 leading-relaxed whitespace-pre-line break-words line-clamp-4'
                      }
                    >
                      {bodyText || 'Belum ada teks isi.'}
                    </div>

                    {stats.isLongPreview && (
                      <button
                        type="button"
                        data-testid={`creator-toggle-read-source-${src.id}`}
                        onClick={() => toggleExpand(src.id)}
                        className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-violet-700 dark:text-violet-300 hover:underline cursor-pointer py-0.5"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>Tutup Bacaan</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>Baca Penuh</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* Streamlined Action Row */}
                {!isEditing && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`creator-edit-source-${src.id}`}
                        onClick={() => onStartEdit(src)}
                        className="interactive-btn h-8 px-2.5 rounded-lg text-[11.5px] font-semibold bg-slate-100/90 hover:bg-slate-200/80 dark:bg-zinc-800/90 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5 shrink-0" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        data-testid={`creator-copy-source-content-${src.id}`}
                        disabled={!bodyText}
                        onClick={() => onCopyContent(bodyText, `${src.id}-content`)}
                        className={`interactive-btn h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40 transition-colors ${
                          contentCopied
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100/90 hover:bg-slate-200/80 dark:bg-zinc-800/90 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200'
                        }`}
                      >
                        {contentCopied ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{contentCopied ? 'Tersalin' : 'Salin Isi'}</span>
                      </button>

                      {canRetry && (
                        <button
                          type="button"
                          data-testid={`creator-retry-source-${src.id}`}
                          onClick={() => onRetrySource(src)}
                          className="interactive-btn h-8 px-2.5 rounded-lg text-[11.5px] font-semibold bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/60 dark:hover:bg-violet-900/70 text-violet-700 dark:text-violet-300 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                          <span>Coba Lagi</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      data-testid={`creator-delete-source-${src.id}`}
                      onClick={() => onDeleteSource(src.id)}
                      aria-label={`Hapus bahan ${src.sourceName}`}
                      title="Hapus bahan"
                      className="interactive-btn h-8 px-2.5 rounded-lg text-[11.5px] font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Hapus</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Partial Failure Helper */}
      {failedCount > 0 && validCount > 0 && (
        <div className="pt-3 border-t border-slate-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-amber-700 dark:text-amber-300 font-medium">
            {failedCount} gagal dibaca, {validCount} bahan siap.
          </span>
          <button
            type="button"
            onClick={onAnalyzeReadySources}
            disabled={isAnalyzingBrief || processingCount > 0}
            className="interactive-btn h-8 px-3 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 font-semibold cursor-pointer disabled:opacity-50"
          >
            Analisis yang Siap
          </button>
        </div>
      )}
    </aside>
  );
};
