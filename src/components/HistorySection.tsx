/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  History,
  ArrowRight,
  Trash2,
  Search,
  X,
  ArrowUpDown,
  AlertTriangle,
  CheckSquare,
  Square,
  ChevronDown,
  Pin,
  Copy,
  CopyPlus,
  Pencil,
  MoreVertical,
  Eye,
  Check,
  RotateCcw,
} from 'lucide-react';
import { HistorySession } from '../types';
import type { CreatorHistorySession } from '../types/creator';
import {
  filterAndSortHistory,
  formatHistoryRelativeTime,
  formatHistoryScriptCount,
  getHistoryTimeGroup,
  HistorySortOption,
  toggleHistorySelection,
  toggleSelectAllHistory,
} from '../utils/historyHelpers';
import { filterAndSortCreatorHistory } from '../utils/creatorHistoryHelpers';

export function formatHistoryTimestamp(ts: number): string {
  try {
    const d = new Date(ts);
    return d.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Baru saja';
  }
}

export interface SharedHistoryScriptPreview {
  id: string;
  title: string;
  subtitle?: string;
  snippet?: string;
}

export interface SharedHistoryRow<T> {
  id: string;
  title: string;
  timestamp: number;
  scriptCount: number;
  mode?: 'affiliate' | 'creator';
  metadataParts?: string[];
  previewScripts?: SharedHistoryScriptPreview[];
  raw: T;
}

interface FloatingRowMenuState {
  top: number;
  left: number;
}

interface SharedHistoryRowItemProps<T> {
  item: SharedHistoryRow<T>;
  isChecked: boolean;
  isPinned: boolean;
  isPreviewOpen: boolean;
  isRenaming: boolean;
  renameDraft: string;
  testIdPrefix: string;
  loadTitle: string;
  accentColor: 'blue' | 'violet';
  onToggleSelect: (id: string) => void;
  onTogglePreview: (id: string) => void;
  onStartRename: (item: SharedHistoryRow<T>) => void;
  onRenameDraftChange: (val: string) => void;
  onCommitRename: (id: string) => void;
  onCancelRename: () => void;
  onTogglePin?: (id: string) => void;
  onCopyItem?: (raw: T) => void;
  onDuplicateItem?: (raw: T) => void;
  onRequestDelete: (item: SharedHistoryRow<T>) => void;
  onLoadItem: (raw: T) => void;
  hasMoreActions: boolean;
}

function SharedHistoryRowItemInner<T>({
  item,
  isChecked,
  isPinned,
  isPreviewOpen,
  isRenaming,
  renameDraft,
  testIdPrefix,
  loadTitle,
  accentColor,
  onToggleSelect,
  onTogglePreview,
  onStartRename,
  onRenameDraftChange,
  onCommitRename,
  onCancelRename,
  onTogglePin,
  onCopyItem,
  onDuplicateItem,
  onRequestDelete,
  onLoadItem,
  hasMoreActions,
}: SharedHistoryRowItemProps<T>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuCoords, setMenuCoords] = useState<FloatingRowMenuState | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);

  const openMenu = () => {
    const btn = moreBtnRef.current;
    if (!btn || typeof window === 'undefined') {
      setMenuOpen((prev) => !prev);
      return;
    }
    const rect = btn.getBoundingClientRect();
    const menuWidth = 208;
    const estHeight = 228;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(12, Math.min(vw - menuWidth - 12, rect.right - menuWidth));
    const openUpward = rect.bottom + estHeight + 12 > vh && rect.top - estHeight - 8 > 12;
    const top = openUpward ? Math.max(12, rect.top - estHeight - 6) : Math.min(vh - estHeight - 12, rect.bottom + 6);
    setMenuCoords({ top, left });
    setMenuOpen(true);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        menuPanelRef.current?.contains(target) ||
        moreBtnRef.current?.contains(target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const handleClose = () => setMenuOpen(false);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        moreBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const loadBtnClasses =
    accentColor === 'violet'
      ? 'text-violet-700 dark:text-violet-200 bg-violet-500/15 hover:bg-violet-500/25 dark:bg-violet-500/20 dark:hover:bg-violet-500/30 border-violet-400/40 dark:border-violet-400/35'
      : 'text-blue-700 dark:text-blue-200 bg-blue-500/15 hover:bg-blue-500/25 dark:bg-blue-500/20 dark:hover:bg-blue-500/30 border-blue-400/40 dark:border-blue-400/35';

  const metadataSummary = useMemo(() => {
    const parts: string[] = [];
    if (item.mode === 'affiliate') parts.push('Affiliator');
    if (item.mode === 'creator') parts.push('Konten Kreator');
    if (item.metadataParts && item.metadataParts.length > 0) {
      for (const p of item.metadataParts) {
        if (p && p.trim()) parts.push(p.trim());
      }
    }
    parts.push(formatHistoryScriptCount(item.scriptCount));
    parts.push(formatHistoryRelativeTime(item.timestamp));
    return parts;
  }, [item]);

  const previews = item.previewScripts || [];

  return (
    <div
      data-testid={`${testIdPrefix}-row-${item.id}`}
      className={`px-3 py-2.5 rounded-xl border transition-colors bg-white dark:bg-zinc-900/50 space-y-1.5 ${
        isChecked
          ? 'border-indigo-400/70 dark:border-indigo-500/60 bg-indigo-50/35 dark:bg-indigo-950/20'
          : isPinned
          ? 'border-amber-300/75 dark:border-amber-500/40 bg-amber-50/20 dark:bg-amber-950/10'
          : 'border-slate-200/85 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
      }`}
    >
      {/* Row 1: Checkbox + Pin badge + Clickable Title (or inline Rename Input) */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          role="checkbox"
          aria-checked={isChecked}
          aria-label={`Pilih riwayat ${item.title}`}
          onClick={() => onToggleSelect(item.id)}
          className="shrink-0 w-6 h-6 -ml-1 rounded-md text-slate-400 hover:text-indigo-600 dark:text-zinc-500 dark:hover:text-indigo-400 cursor-pointer flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50"
        >
          {isChecked ? (
            <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          ) : (
            <Square className="w-4 h-4" />
          )}
        </button>

        {isRenaming ? (
          <form
            className="flex-1 min-w-0 flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              onCommitRename(item.id);
            }}
          >
            <input
              type="text"
              autoFocus
              value={renameDraft}
              onChange={(e) => onRenameDraftChange(e.target.value)}
              aria-label="Ubah judul riwayat"
              data-testid={`${testIdPrefix}-rename-input-${item.id}`}
              className="flex-1 min-w-0 h-7 px-2 rounded-lg text-xs font-semibold bg-white dark:bg-zinc-900 border border-indigo-400 dark:border-indigo-500 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <button
              type="submit"
              aria-label="Simpan judul"
              className="w-7 h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onCancelRename}
              aria-label="Batal ubah judul"
              className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => onTogglePreview(item.id)}
            aria-expanded={isPreviewOpen}
            title={`${item.title} — klik untuk pratinjau cepat`}
            className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer group focus:outline-none focus-visible:underline"
          >
            {isPinned && (
              <Pin
                className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 fill-amber-500/25"
                aria-label="Disematkan"
              />
            )}
            <h4 className="flex-1 min-w-0 text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white truncate leading-tight group-hover:text-blue-700 dark:group-hover:text-sky-300 transition-colors">
              {item.title}
            </h4>
            {previews.length > 0 && (
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 shrink-0 transition-transform duration-150 ${
                  isPreviewOpen ? 'rotate-180 text-blue-600 dark:text-sky-400' : ''
                }`}
              />
            )}
          </button>
        )}
      </div>

      {/* Row 2: Unboxed Typographic Metadata + Right Action Cluster */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pl-0 sm:pl-7 min-w-0">
        <div
          title={formatHistoryTimestamp(item.timestamp)}
          className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0 flex-1 text-[10.5px] sm:text-[11px] text-slate-500 dark:text-zinc-400 leading-snug"
        >
          {metadataSummary.map((part, idx) => {
            const isCount = part.endsWith(' Skrip');
            const isModeTag = part === 'Affiliator' || part === 'Konten Kreator';
            return (
              <React.Fragment key={`${part}-${idx}`}>
                {idx > 0 && (
                  <span aria-hidden="true" className="text-slate-300 dark:text-zinc-600">
                    ·
                  </span>
                )}
                <span
                  className={
                    isCount
                      ? 'font-bold text-blue-600 dark:text-sky-400 tabular-nums'
                      : isModeTag
                      ? part === 'Konten Kreator'
                        ? 'font-semibold text-violet-700 dark:text-violet-300'
                        : 'font-semibold text-sky-700 dark:text-sky-300'
                      : 'tabular-nums truncate max-w-[140px] sm:max-w-none'
                  }
                >
                  {part}
                </span>
              </React.Fragment>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {hasMoreActions && (
            <button
              ref={moreBtnRef}
              type="button"
              onClick={() => (menuOpen ? setMenuOpen(false) : openMenu())}
              data-testid={`${testIdPrefix}-more-btn-${item.id}`}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Opsi lainnya (Pratinjau, Salin, Duplikat, Sematkan, Ubah Judul)"
              aria-label={`Opsi lainnya untuk ${item.title}`}
              className="inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700/70 transition-colors cursor-pointer"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onRequestDelete(item)}
            data-testid={`${testIdPrefix}-delete-btn-${item.id}`}
            className="inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-lg text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-slate-200/80 dark:border-zinc-700/70 transition-colors cursor-pointer"
            title="Hapus sesi ini dari riwayat"
            aria-label={`Hapus riwayat ${item.title}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onLoadItem(item.raw)}
            data-testid={`${testIdPrefix}-load-btn-${item.id}`}
            className={`interactive-btn inline-flex items-center justify-center gap-1 px-2.5 h-8 sm:h-7 rounded-lg text-[11px] font-bold border cursor-pointer shrink-0 whitespace-nowrap ${loadBtnClasses}`}
            title={loadTitle}
          >
            <span>Muat</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Inline Expandable Quick Preview Panel */}
      {isPreviewOpen && (
        <div
          data-testid={`${testIdPrefix}-preview-${item.id}`}
          className="ml-7 mt-1.5 pt-2 border-t border-slate-100 dark:border-zinc-800/80 space-y-2 animate-in fade-in duration-150"
        >
          {previews.length > 0 ? (
            <div className="space-y-1.5">
              {previews.slice(0, 3).map((p, idx) => (
                <div
                  key={p.id || idx}
                  className="text-[11px] leading-relaxed text-slate-700 dark:text-zinc-300"
                >
                  <div className="font-semibold text-slate-900 dark:text-zinc-100 truncate">
                    {idx + 1}. {p.title}
                    {p.subtitle ? (
                      <span className="font-normal text-slate-500 dark:text-zinc-400">
                        {' '}
                        · {p.subtitle}
                      </span>
                    ) : null}
                  </div>
                  {p.snippet && (
                    <p className="text-[10.5px] text-slate-500 dark:text-zinc-400 line-clamp-2 mt-0.5">
                      “{p.snippet}”
                    </p>
                  )}
                </div>
              ))}
              {item.scriptCount > 3 && (
                <p className="text-[10.5px] font-medium text-slate-400 dark:text-zinc-500">
                  +{item.scriptCount - 3} variasi skrip lainnya di dalam sesi ini
                </p>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Tidak ada cuplikan teks tersedia. Tekan Muat untuk membuka sesi ini.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {onCopyItem && (
              <button
                type="button"
                onClick={() => onCopyItem(item.raw)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 cursor-pointer transition-colors"
              >
                <Copy className="w-3 h-3" />
                <span>Salin Narasi</span>
              </button>
            )}
            {onDuplicateItem && (
              <button
                type="button"
                onClick={() => onDuplicateItem(item.raw)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 cursor-pointer transition-colors"
              >
                <CopyPlus className="w-3 h-3" />
                <span>Duplikat ke Draf</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Portal-rendered Row Action Menu (never clipped inside scroll containers) */}
      {menuOpen &&
        menuCoords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuPanelRef}
            role="menu"
            aria-label={`Aksi riwayat ${item.title}`}
            style={{ top: `${menuCoords.top}px`, left: `${menuCoords.left}px` }}
            className="fixed z-[92] w-52 rounded-xl bg-white dark:bg-[#1C1F2A] border border-slate-200 dark:border-zinc-700/80 shadow-xl p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-100"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onTogglePreview(item.id);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer text-left"
            >
              <Eye className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>{isPreviewOpen ? 'Tutup Pratinjau' : 'Pratinjau Skrip'}</span>
            </button>

            {onCopyItem && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onCopyItem(item.raw);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer text-left"
              >
                <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Salin Semua Narasi</span>
              </button>
            )}

            {onDuplicateItem && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onDuplicateItem(item.raw);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer text-left"
              >
                <CopyPlus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Duplikat ke Draf Baru</span>
              </button>
            )}

            {onTogglePin && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onTogglePin(item.id);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer text-left"
              >
                <Pin className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>{isPinned ? 'Lepas Sematan' : 'Sematkan di Atas'}</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onStartRename(item);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer text-left"
            >
              <Pencil className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Ubah Judul</span>
            </button>

            <div className="my-1 border-t border-slate-100 dark:border-zinc-800" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onRequestDelete(item);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer text-left"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Hapus Riwayat</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}

const SharedHistoryRowItem = React.memo(SharedHistoryRowItemInner) as typeof SharedHistoryRowItemInner;

export interface SharedHistoryListProps<T> {
  items: SharedHistoryRow<T>[];
  onLoadItem: (raw: T) => void;
  onDeleteItem: (id: string) => void;
  onDeleteItems?: (ids: string[]) => void;
  onClearAll: () => void;
  sortBy: HistorySortOption;
  onSortChange: (sort: HistorySortOption) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  searchPlaceholder: string;
  emptyTitle: string;
  emptyDescription: React.ReactNode;
  loadTitle: string;
  testIdPrefix?: string;
  emptyCompact?: boolean;
  initialVisibleLimit?: number;
  isSearchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
  searchFocusToken?: number;
  pinnedIds?: string[];
  onTogglePin?: (id: string) => void;
  onRenameItem?: (id: string, newTitle: string) => void;
  onCopyItem?: (raw: T) => void;
  onDuplicateItem?: (raw: T) => void;
  accentColor?: 'blue' | 'violet';
  groupByDate?: boolean;
  maxScrollHeightClass?: string;
}

const SORT_OPTION_LABELS: Record<HistorySortOption, string> = {
  newest: 'Terbaru',
  oldest: 'Terlama',
  name_asc: 'Nama A–Z',
  scripts_desc: 'Terbanyak',
};

const SORT_OPTIONS: Array<{ value: HistorySortOption; label: string }> = [
  { value: 'newest', label: 'Terbaru' },
  { value: 'oldest', label: 'Terlama' },
  { value: 'name_asc', label: 'Nama A–Z' },
  { value: 'scripts_desc', label: 'Terbanyak' },
];

export function SharedHistorySessionList<T>({
  items,
  onLoadItem,
  onDeleteItem,
  onDeleteItems,
  onClearAll,
  sortBy,
  onSortChange,
  searchQuery,
  onSearchQueryChange,
  searchPlaceholder,
  emptyTitle,
  emptyDescription,
  loadTitle,
  testIdPrefix = 'history',
  emptyCompact = false,
  initialVisibleLimit,
  isSearchOpen: controlledSearchOpen,
  onSearchOpenChange,
  searchFocusToken,
  pinnedIds = [],
  onTogglePin,
  onRenameItem,
  onCopyItem,
  onDuplicateItem,
  accentColor = 'blue',
  groupByDate = true,
  maxScrollHeightClass,
}: SharedHistoryListProps<T>) {
  const [internalSearchOpen, setInternalSearchOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [sortMenuCoords, setSortMenuCoords] = useState<FloatingRowMenuState | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<SharedHistoryRow<T> | null>(null);
  const [pendingBulkDelete, setPendingBulkDelete] = useState(false);
  const [pendingClearAll, setPendingClearAll] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const sortBtnRef = useRef<HTMLButtonElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  const isSearchVisible =
    (controlledSearchOpen !== undefined ? controlledSearchOpen : internalSearchOpen) ||
    searchQuery.trim().length > 0;

  const setSearchExpanded = React.useCallback(
    (open: boolean) => {
      if (onSearchOpenChange) onSearchOpenChange(open);
      else setInternalSearchOpen(open);
    },
    [onSearchOpenChange]
  );

  useEffect(() => {
    if (searchFocusToken && searchFocusToken > 0) {
      setSearchExpanded(true);
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 40);
    }
  }, [searchFocusToken, setSearchExpanded]);

  const toggleSortMenu = React.useCallback(() => {
    if (sortMenuOpen) {
      setSortMenuOpen(false);
      return;
    }
    const btn = sortBtnRef.current;
    if (!btn || typeof window === 'undefined') {
      setSortMenuOpen(true);
      return;
    }
    const rect = btn.getBoundingClientRect();
    const menuWidth = 160;
    const estHeight = 168;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(12, Math.min(vw - menuWidth - 12, rect.right - menuWidth));
    const openUpward = rect.bottom + estHeight + 12 > vh && rect.top - estHeight - 8 > 12;
    const top = openUpward
      ? Math.max(12, rect.top - estHeight - 6)
      : Math.min(vh - estHeight - 12, rect.bottom + 6);
    setSortMenuCoords({ top, left });
    setSortMenuOpen(true);
  }, [sortMenuOpen]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (sortMenuRef.current?.contains(target) || sortBtnRef.current?.contains(target)) {
        return;
      }
      setSortMenuOpen(false);
    };
    const handleClose = () => setSortMenuOpen(false);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSortMenuOpen(false);
        sortBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [sortMenuOpen]);

  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);

  // Float pinned items to top while preserving the active sort order inside each bucket
  const orderedItems = useMemo(() => {
    if (pinnedSet.size === 0) return items;
    const pinned = items.filter((item) => pinnedSet.has(item.id));
    const unpinned = items.filter((item) => !pinnedSet.has(item.id));
    return [...pinned, ...unpinned];
  }, [items, pinnedSet]);

  const hasLimit =
    typeof initialVisibleLimit === 'number' &&
    initialVisibleLimit > 0 &&
    !searchQuery.trim() &&
    !showAllSessions &&
    orderedItems.length > initialVisibleLimit;

  const visibleItems = hasLimit
    ? orderedItems.slice(0, initialVisibleLimit)
    : orderedItems;

  const groupedSections = useMemo(() => {
    if (!groupByDate || sortBy === 'name_asc' || sortBy === 'scripts_desc') {
      return [{ label: '', rows: visibleItems }];
    }
    const groups = new Map<string, SharedHistoryRow<T>[]>();
    for (const item of visibleItems) {
      const groupName = pinnedSet.has(item.id)
        ? 'Disematkan'
        : getHistoryTimeGroup(item.timestamp);
      const list = groups.get(groupName);
      if (list) list.push(item);
      else groups.set(groupName, [item]);
    }
    return Array.from(groups.entries()).map(([label, rows]) => ({ label, rows }));
  }, [visibleItems, groupByDate, sortBy, pinnedSet]);

  const visibleIds = useMemo(() => visibleItems.map((s) => s.id), [visibleItems]);
  const validSelectedIds = useMemo(() => {
    const existingSet = new Set(items.map((s) => s.id));
    return selectedIds.filter((id) => existingSet.has(id));
  }, [items, selectedIds]);

  const selectedSet = useMemo(() => new Set(validSelectedIds), [validSelectedIds]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
  const selectedCount = validSelectedIds.length;
  const isAllHistorySelected = items.length > 0 && selectedCount === items.length;

  const handleToggleRowSelection = React.useCallback((id: string) => {
    setSelectedIds((prev) => toggleHistorySelection(prev, id));
  }, []);

  const handleTogglePreview = React.useCallback((id: string) => {
    setPreviewId((prev) => (prev === id ? null : id));
  }, []);

  const handleStartRename = React.useCallback((item: SharedHistoryRow<T>) => {
    setRenamingId(item.id);
    setRenameDraft(item.title);
  }, []);

  const handleCommitRename = React.useCallback(
    (id: string) => {
      const trimmed = renameDraft.trim();
      if (trimmed && onRenameItem) {
        onRenameItem(id, trimmed);
      }
      setRenamingId(null);
      setRenameDraft('');
    },
    [renameDraft, onRenameItem]
  );

  const handleCancelRename = React.useCallback(() => {
    setRenamingId(null);
    setRenameDraft('');
  }, []);

  const handleRequestDeleteRow = React.useCallback((item: SharedHistoryRow<T>) => {
    setPendingDeleteItem(item);
  }, []);

  const handleConfirmSingleDelete = () => {
    if (!pendingDeleteItem) return;
    const targetId = pendingDeleteItem.id;
    setPendingDeleteItem(null);
    setSelectedIds((prev) => prev.filter((id) => id !== targetId));
    onDeleteItem(targetId);
  };

  const handleConfirmBulkDelete = () => {
    if (selectedCount === 0) return;
    const idsToDelete = [...validSelectedIds];
    setPendingBulkDelete(false);
    setSelectedIds([]);
    if (idsToDelete.length >= items.length && !searchQuery.trim()) {
      onClearAll();
    } else if (onDeleteItems) {
      onDeleteItems(idsToDelete);
    } else {
      idsToDelete.forEach((id) => onDeleteItem(id));
    }
  };

  const handleConfirmClearAll = () => {
    setPendingClearAll(false);
    setSelectedIds([]);
    onClearAll();
  };

  if (items.length === 0 && !searchQuery.trim()) {
    return (
      <div className={`text-center px-4 space-y-2 ${emptyCompact ? 'py-6' : 'py-10'}`}>
        <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-400 dark:text-zinc-500 flex items-center justify-center mx-auto">
          <History className="w-4 h-4" />
        </div>
        <div className="space-y-1">
          <h3 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-zinc-100">
            {emptyTitle}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 max-w-sm mx-auto leading-relaxed">
            {emptyDescription}
          </p>
        </div>
      </div>
    );
  }

  const hasAnyExtraAction = Boolean(onTogglePin || onRenameItem || onCopyItem || onDuplicateItem);
  const effectiveScrollClass =
    maxScrollHeightClass !== undefined
      ? maxScrollHeightClass
      : showAllSessions
      ? 'max-h-[430px] sm:max-h-[480px] overflow-y-auto pr-0.5'
      : '';

  return (
    <div className="w-full min-w-0 space-y-2.5">
      {/* Compact 4-Icon Toolbar: 1. Urutkan, 2. Pilih Semua, 3. Hapus Semua, 4. Cari */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-0.5 min-w-0">
        <div className="min-w-0 flex items-center gap-2 text-[11px]">
          {selectedCount > 0 ? (
            <>
              <span className="font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums truncate">
                {selectedCount} dipilih
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="font-semibold text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 underline-offset-2 hover:underline cursor-pointer shrink-0"
              >
                Batal
              </button>
            </>
          ) : (
            <span className="font-medium text-slate-500 dark:text-zinc-400 truncate tabular-nums">
              {SORT_OPTION_LABELS[sortBy]} · {items.length} riwayat
            </span>
          )}
        </div>

        <div
          role="toolbar"
          aria-label="Kontrol daftar riwayat"
          className="flex items-center gap-1.5 shrink-0"
        >
          {/* 1. Urutkan (Icon Only) */}
          <button
            ref={sortBtnRef}
            type="button"
            onClick={toggleSortMenu}
            aria-expanded={sortMenuOpen}
            aria-haspopup="menu"
            data-testid={`${testIdPrefix}-sort-btn`}
            title={`Urutkan: ${SORT_OPTION_LABELS[sortBy]}`}
            aria-label={`Urutkan riwayat (${SORT_OPTION_LABELS[sortBy]})`}
            className={`inline-flex items-center justify-center w-10 h-10 sm:w-8 sm:h-8 rounded-xl border transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
              sortMenuOpen || sortBy !== 'newest'
                ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400/50 text-indigo-700 dark:text-indigo-300'
                : 'bg-slate-50 dark:bg-zinc-900/70 border-slate-200/90 dark:border-zinc-700/70 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <ArrowUpDown className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
          </button>

          {/* 2. Pilih Semua (Icon Only) */}
          <button
            type="button"
            onClick={() => setSelectedIds((prev) => toggleSelectAllHistory(prev, visibleIds))}
            data-testid={`${testIdPrefix}-select-all-btn`}
            title={allVisibleSelected ? 'Batal Pilih Semua' : 'Pilih Semua'}
            aria-label={allVisibleSelected ? 'Batal pilih semua riwayat' : 'Pilih semua riwayat'}
            aria-pressed={allVisibleSelected}
            className={`inline-flex items-center justify-center w-10 h-10 sm:w-8 sm:h-8 rounded-xl border transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
              allVisibleSelected
                ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400/50 text-indigo-700 dark:text-indigo-300'
                : 'bg-slate-50 dark:bg-zinc-900/70 border-slate-200/90 dark:border-zinc-700/70 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            {allVisibleSelected ? (
              <CheckSquare className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
            ) : (
              <Square className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
            )}
          </button>

          {/* 3. Hapus Semua / Terpilih (Icon Only) */}
          <button
            type="button"
            disabled={selectedCount === 0 && items.length === 0}
            onClick={() => {
              if (selectedCount > 0) setPendingBulkDelete(true);
              else setPendingClearAll(true);
            }}
            data-testid={`${testIdPrefix}-bulk-delete-btn`}
            title={
              selectedCount > 0
                ? isAllHistorySelected
                  ? `Hapus Semua (${selectedCount})`
                  : `Hapus (${selectedCount}) Terpilih`
                : 'Hapus Semua Riwayat'
            }
            aria-label={
              selectedCount > 0
                ? `Hapus ${selectedCount} riwayat terpilih`
                : 'Hapus semua riwayat'
            }
            className={`inline-flex items-center justify-center w-10 h-10 sm:w-8 sm:h-8 rounded-xl border transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 ${
              selectedCount > 0
                ? 'bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-950/70 border-rose-300/80 dark:border-rose-700/60 text-rose-600 dark:text-rose-400 cursor-pointer'
                : items.length > 0
                ? 'bg-slate-50 dark:bg-zinc-900/70 hover:bg-rose-50 dark:hover:bg-rose-950/35 border-slate-200/90 dark:border-zinc-700/70 hover:border-rose-300/70 text-slate-600 hover:text-rose-600 dark:text-zinc-300 dark:hover:text-rose-400 cursor-pointer'
                : 'bg-slate-100/70 dark:bg-zinc-900/40 border-slate-200/70 dark:border-zinc-800 text-slate-400 dark:text-zinc-600 cursor-not-allowed'
            }`}
          >
            <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
          </button>

          {/* 4. Cari (Icon -> Expand menjadi kotak panjang saat diklik) */}
          <button
            type="button"
            onClick={() => {
              if (isSearchVisible && !searchQuery.trim()) {
                setSearchExpanded(false);
              } else if (isSearchVisible && searchQuery.trim()) {
                searchInputRef.current?.focus();
              } else {
                setSearchExpanded(true);
                window.setTimeout(() => {
                  searchInputRef.current?.focus();
                }, 40);
              }
            }}
            data-testid={`${testIdPrefix}-search-toggle-btn`}
            aria-expanded={isSearchVisible}
            title={isSearchVisible ? 'Tutup kolom pencarian' : 'Cari riwayat'}
            aria-label={isSearchVisible ? 'Tutup kolom pencarian' : 'Cari riwayat'}
            className={`inline-flex items-center justify-center w-10 h-10 sm:w-8 sm:h-8 rounded-xl border transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
              isSearchVisible
                ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400/50 text-indigo-700 dark:text-indigo-300'
                : 'bg-slate-50 dark:bg-zinc-900/70 border-slate-200/90 dark:border-zinc-700/70 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
          </button>
        </div>
      </div>

      {/* Expandable Long Search Input Box (muncul saat icon kaca pembesar diklik) */}
      {isSearchVisible && (
        <div className="relative animate-in fade-in slide-in-from-top-1 duration-150">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                if (searchQuery.trim()) {
                  onSearchQueryChange('');
                } else {
                  setSearchExpanded(false);
                }
              }
            }}
            placeholder={searchPlaceholder}
            aria-label="Cari riwayat"
            data-testid={`${testIdPrefix}-search-input`}
            className="w-full h-10 sm:h-9 pl-8.5 pr-9 text-xs rounded-xl bg-slate-50/90 dark:bg-zinc-900/75 border border-slate-200 dark:border-zinc-700/80 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 focus:border-indigo-500/60 transition-colors"
          />
          <button
            type="button"
            onClick={() => {
              if (searchQuery.trim()) {
                onSearchQueryChange('');
                searchInputRef.current?.focus();
              } else {
                setSearchExpanded(false);
              }
            }}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-zinc-800 cursor-pointer"
            aria-label={searchQuery.trim() ? 'Hapus kata kunci pencarian' : 'Tutup pencarian'}
            title={searchQuery.trim() ? 'Hapus kata kunci' : 'Tutup pencarian'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Portal-rendered Sort Menu */}
      {sortMenuOpen &&
        sortMenuCoords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={sortMenuRef}
            role="menu"
            aria-label="Pilih urutan riwayat"
            data-testid={`${testIdPrefix}-sort-menu`}
            style={{ top: `${sortMenuCoords.top}px`, left: `${sortMenuCoords.left}px` }}
            className="fixed z-[92] w-40 rounded-xl bg-white dark:bg-[#1C1F2A] border border-slate-200 dark:border-zinc-700/80 shadow-xl p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-100"
          >
            {SORT_OPTIONS.map((opt) => {
              const active = sortBy === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onSortChange(opt.value);
                    setSortMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer text-left transition-colors ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold'
                      : 'text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 font-medium'
                  }`}
                >
                  <span>{opt.label}</span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}

      {/* Grouped History Rows or Empty Search Filter State */}
      {orderedItems.length === 0 ? (
        <div className="text-center py-6 px-4 space-y-2.5">
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Tidak ditemukan riwayat yang cocok dengan kata kunci{' '}
            <strong className="text-slate-700 dark:text-zinc-200">“{searchQuery.trim()}”</strong>.
          </p>
          <button
            type="button"
            onClick={() => onSearchQueryChange('')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Pencarian</span>
          </button>
        </div>
      ) : (
        <div className={`space-y-3 ${effectiveScrollClass}`}>
          {groupedSections.map((group) => (
            <div key={group.label || 'all'} className="space-y-1.5">
              {group.label && (
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                    {group.label}
                  </span>
                  <span className="h-px flex-1 bg-slate-200/70 dark:bg-zinc-800/80" />
                </div>
              )}
              <div className="space-y-1.5">
                {group.rows.map((item) => (
                  <SharedHistoryRowItem
                    key={item.id}
                    item={item}
                    isChecked={selectedSet.has(item.id)}
                    isPinned={pinnedSet.has(item.id)}
                    isPreviewOpen={previewId === item.id}
                    isRenaming={renamingId === item.id}
                    renameDraft={renamingId === item.id ? renameDraft : ''}
                    testIdPrefix={testIdPrefix}
                    loadTitle={loadTitle}
                    accentColor={accentColor}
                    onToggleSelect={handleToggleRowSelection}
                    onTogglePreview={handleTogglePreview}
                    onStartRename={handleStartRename}
                    onRenameDraftChange={setRenameDraft}
                    onCommitRename={handleCommitRename}
                    onCancelRename={handleCancelRename}
                    onTogglePin={onTogglePin}
                    onCopyItem={onCopyItem}
                    onDuplicateItem={onDuplicateItem}
                    onRequestDelete={handleRequestDeleteRow}
                    onLoadItem={onLoadItem}
                    hasMoreActions={hasAnyExtraAction}
                  />
                ))}
              </div>
            </div>
          ))}

          {hasLimit && (
            <button
              type="button"
              onClick={() => setShowAllSessions(true)}
              className={`w-full py-2 rounded-xl text-[11px] font-semibold border cursor-pointer transition-colors ${
                accentColor === 'violet'
                  ? 'text-violet-700 dark:text-violet-300 bg-violet-500/10 hover:bg-violet-500/18 border-violet-400/25'
                  : 'text-blue-700 dark:text-blue-300 bg-blue-500/10 hover:bg-blue-500/18 border-blue-400/25'
              }`}
            >
              Tampilkan Semua Riwayat ({orderedItems.length})
            </button>
          )}
        </div>
      )}

      {/* Portal-rendered Confirmation Dialog (never clipped by parent overflow/transform) */}
      {(pendingDeleteItem || pendingBulkDelete || pendingClearAll) &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={() => {
              setPendingDeleteItem(null);
              setPendingBulkDelete(false);
              setPendingClearAll(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={
                pendingClearAll
                  ? 'Konfirmasi Kosongkan Semua Riwayat'
                  : pendingBulkDelete
                  ? 'Konfirmasi Hapus Riwayat Terpilih'
                  : 'Konfirmasi Hapus Konsep Skrip'
              }
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-zinc-800 shadow-2xl p-4 space-y-3 animate-in zoom-in-95 duration-150"
            >
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                    {pendingClearAll
                      ? 'Hapus Semua Riwayat?'
                      : pendingBulkDelete
                      ? 'Hapus Riwayat Terpilih?'
                      : 'Hapus Konsep Skrip?'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                    {pendingClearAll
                      ? `Seluruh ${items.length} riwayat skrip pada daftar ini akan dihapus permanen. Lanjutkan?`
                      : pendingBulkDelete
                      ? `Anda setuju untuk menghapus ${selectedCount} riwayat skrip yang dipilih?`
                      : `Anda setuju untuk menghapus "${pendingDeleteItem?.title}" dari riwayat?`}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPendingDeleteItem(null);
                    setPendingBulkDelete(false);
                    setPendingClearAll(false);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-confirm-delete-btn`}
                  onClick={
                    pendingClearAll
                      ? handleConfirmClearAll
                      : pendingBulkDelete
                      ? handleConfirmBulkDelete
                      : handleConfirmSingleDelete
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
                >
                  Ya, Hapus
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export function buildAffiliateHistoryRow(session: HistorySession): SharedHistoryRow<HistorySession> {
  const meta: string[] = [];
  if (session.category && session.category.trim()) meta.push(session.category.trim());
  if (session.durationSeconds) meta.push(`${session.durationSeconds} dtk`);
  if (session.productBrief?.platform) meta.push(session.productBrief.platform);

  const previews: SharedHistoryScriptPreview[] = (session.scripts || []).slice(0, 3).map((s) => ({
    id: s.id,
    title: s.title,
    subtitle: [s.angle, s.estimatedDurationSeconds ? `${s.estimatedDurationSeconds} dtk` : '']
      .filter(Boolean)
      .join(' · '),
    snippet:
      s.segments?.[0]?.spokenDialogue?.trim() ||
      (s.voiceoverOnly || '').split(/\n+/)[0]?.trim() ||
      '',
  }));

  return {
    id: session.id,
    title: session.productName,
    timestamp: session.timestamp,
    scriptCount: session.scripts.length,
    metadataParts: meta,
    previewScripts: previews,
    raw: session,
  };
}

export function buildCreatorHistoryRow(
  session: CreatorHistorySession
): SharedHistoryRow<CreatorHistorySession> {
  const foundation = session.project?.scriptSettings?.foundation;
  const meta: string[] = [];
  if (foundation?.platform) meta.push(foundation.platform);
  if (session.category && session.category !== 'Konten Kreator') meta.push(session.category);
  const firstVersion = session.project?.scriptVersions?.[0];
  const durSec = firstVersion?.estimatedDurationSeconds || foundation?.customDurationSeconds;
  if (durSec) {
    meta.push(durSec >= 60 ? `${Math.round(durSec / 60)} mnt` : `${durSec} dtk`);
  }

  const previews: SharedHistoryScriptPreview[] = (session.project?.scriptVersions || [])
    .slice(0, 3)
    .map((v) => ({
      id: v.id,
      title: v.title,
      subtitle: `${v.wordCount || 0} kata · ${v.estimatedDurationSeconds || 0} dtk`,
      snippet: (v.narration || v.segments?.[0]?.narration || '').split(/\n+/)[0]?.trim() || '',
    }));

  return {
    id: session.id,
    title: session.title,
    timestamp: session.timestamp,
    scriptCount: session.project?.scriptVersions?.length ?? session.scriptCount ?? 0,
    metadataParts: meta,
    previewScripts: previews,
    raw: session,
  };
}

interface HistorySessionListProps {
  history: HistorySession[];
  onLoadSession: (session: HistorySession) => void;
  onDeleteSession: (id: string) => void;
  onDeleteSessions?: (ids: string[]) => void;
  onClearHistory: () => void;
  emptyCompact?: boolean;
  initialVisibleLimit?: number;
  isSearchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
  searchFocusToken?: number;
  pinnedIds?: string[];
  onTogglePin?: (id: string) => void;
  onRenameSession?: (id: string, newTitle: string) => void;
  onCopySession?: (session: HistorySession) => void;
  onDuplicateSession?: (session: HistorySession) => void;
}

export const HistorySessionList: React.FC<HistorySessionListProps> = React.memo(({
  history,
  onLoadSession,
  onDeleteSession,
  onDeleteSessions,
  onClearHistory,
  emptyCompact = false,
  initialVisibleLimit,
  isSearchOpen,
  onSearchOpenChange,
  searchFocusToken,
  pinnedIds,
  onTogglePin,
  onRenameSession,
  onCopySession,
  onDuplicateSession,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<HistorySortOption>('newest');

  const items = useMemo<SharedHistoryRow<HistorySession>[]>(() => {
    const filtered = filterAndSortHistory(history, searchQuery, sortBy);
    return filtered.map(buildAffiliateHistoryRow);
  }, [history, searchQuery, sortBy]);

  return (
    <SharedHistorySessionList
      items={items}
      onLoadItem={onLoadSession}
      onDeleteItem={onDeleteSession}
      onDeleteItems={onDeleteSessions}
      onClearAll={onClearHistory}
      sortBy={sortBy}
      onSortChange={setSortBy}
      searchQuery={searchQuery}
      onSearchQueryChange={setSearchQuery}
      searchPlaceholder="Cari nama produk, kategori, atau isi skrip..."
      emptyTitle="Belum Ada Riwayat Tersimpan"
      emptyDescription={
        <>
          Setiap kali Anda menekan <strong>"Buat Skrip"</strong>, paket skrip akan otomatis tersimpan di sini.
        </>
      }
      loadTitle="Buka kembali skrip ini di workspace"
      testIdPrefix="history"
      emptyCompact={emptyCompact}
      initialVisibleLimit={initialVisibleLimit}
      isSearchOpen={isSearchOpen}
      onSearchOpenChange={onSearchOpenChange}
      searchFocusToken={searchFocusToken}
      pinnedIds={pinnedIds}
      onTogglePin={onTogglePin}
      onRenameItem={onRenameSession}
      onCopyItem={onCopySession}
      onDuplicateItem={onDuplicateSession}
      accentColor="blue"
    />
  );
});

interface CreatorHistorySessionListProps {
  history: CreatorHistorySession[];
  onLoadSession: (session: CreatorHistorySession) => void;
  onDeleteSession: (id: string) => void;
  onDeleteSessions?: (ids: string[]) => void;
  onClearHistory: () => void;
  emptyCompact?: boolean;
  initialVisibleLimit?: number;
  isSearchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
  searchFocusToken?: number;
  pinnedIds?: string[];
  onTogglePin?: (id: string) => void;
  onRenameSession?: (id: string, newTitle: string) => void;
  onCopySession?: (session: CreatorHistorySession) => void;
  onDuplicateSession?: (session: CreatorHistorySession) => void;
}

export const CreatorHistorySessionList: React.FC<CreatorHistorySessionListProps> = React.memo(({
  history,
  onLoadSession,
  onDeleteSession,
  onDeleteSessions,
  onClearHistory,
  emptyCompact = false,
  initialVisibleLimit,
  isSearchOpen,
  onSearchOpenChange,
  searchFocusToken,
  pinnedIds,
  onTogglePin,
  onRenameSession,
  onCopySession,
  onDuplicateSession,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<HistorySortOption>('newest');

  const items = useMemo<SharedHistoryRow<CreatorHistorySession>[]>(() => {
    const filtered = filterAndSortCreatorHistory(history, searchQuery, sortBy);
    return filtered.map(buildCreatorHistoryRow);
  }, [history, searchQuery, sortBy]);

  return (
    <SharedHistorySessionList
      items={items}
      onLoadItem={onLoadSession}
      onDeleteItem={onDeleteSession}
      onDeleteItems={onDeleteSessions}
      onClearAll={onClearHistory}
      sortBy={sortBy}
      onSortChange={setSortBy}
      searchQuery={searchQuery}
      onSearchQueryChange={setSearchQuery}
      searchPlaceholder="Cari judul, platform, atau isi skrip..."
      emptyTitle="Belum Ada Riwayat Konten Kreator"
      emptyDescription={
        <>
          Setiap skrip Konten Kreator yang selesai dibuat akan otomatis tersimpan di sini agar bisa dibuka kembali ke halaman Hasil Skrip.
        </>
      }
      loadTitle="Buka kembali skrip ini di halaman Hasil Skrip"
      testIdPrefix="creator-history"
      emptyCompact={emptyCompact}
      initialVisibleLimit={initialVisibleLimit}
      isSearchOpen={isSearchOpen}
      onSearchOpenChange={onSearchOpenChange}
      searchFocusToken={searchFocusToken}
      pinnedIds={pinnedIds}
      onTogglePin={onTogglePin}
      onRenameItem={onRenameSession}
      onCopyItem={onCopySession}
      onDuplicateItem={onDuplicateSession}
      accentColor="violet"
    />
  );
});
