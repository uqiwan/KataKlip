/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Info } from 'lucide-react';
import type { AppMode } from '../../types/creator';
import { scrollElementBelowGlobalHeader } from '../../utils/accordionScroll';
import type { GlossaryEntry } from '../../utils/creatorScriptUiState';

export interface ColorfulSelectOption<T extends string | number = string> {
  value: T;
  label: string;
}

interface BaseProps {
  label?: string;
  labelIcon?: React.ReactNode;
  modified?: boolean;
  glossary?: GlossaryEntry;
  onOpenGlossary?: (entry: GlossaryEntry) => void;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  columns?: 1 | 2;
  testId?: string;
  variant?: 'default' | 'softBlue' | 'elegantBorder';
  accentIndex?: number;
  accentMode?: AppMode;
  scrollOnOpen?: boolean;
}

interface SingleSelectProps<T extends string | number> extends BaseProps {
  multiple?: false;
  value: T;
  options: ColorfulSelectOption<T>[];
  onChange: (value: T) => void;
}

interface MultiSelectProps<T extends string | number> extends BaseProps {
  multiple: true;
  value: T[];
  options: ColorfulSelectOption<T>[];
  onChange: (value: T[]) => void;
  minSelected?: number;
}

export type ColorfulSelectMenuProps<T extends string | number> =
  | SingleSelectProps<T>
  | MultiSelectProps<T>;

/**
 * Contextual inline dropdown with calm neutral 1px surfaces and mode-consistent accent.
 * Keeps existing prop signature intact for seamless drop-in compatibility.
 */
export function ColorfulSelectMenu<T extends string | number>(
  props: ColorfulSelectMenuProps<T>
) {
  const {
    label,
    labelIcon,
    modified = false,
    glossary,
    onOpenGlossary,
    disabled = false,
    className = '',
    placeholder = 'Pilih...',
    columns = 1,
    testId,
    accentMode = 'creator',
    scrollOnOpen = true,
  } = props;

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const prevIsOpenRef = useRef(false);

  useEffect(() => {
    if (prevIsOpenRef.current === isOpen) return;
    prevIsOpenRef.current = isOpen;
    if (!isOpen || !scrollOnOpen) return;

    let rafId = 0;
    let timeoutId = 0;
    rafId = window.requestAnimationFrame(() => {
      timeoutId = window.setTimeout(() => {
        scrollElementBelowGlobalHeader(containerRef.current, 10);
      }, 65);
    });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [isOpen, scrollOnOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('click', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const isMultiple = props.multiple === true;
  const isCreator = accentMode === 'creator';

  const selectedSingleLabel = !isMultiple
    ? props.options.find((o) => o.value === props.value)?.label || String(props.value)
    : '';

  const selectedMultiOptions = isMultiple
    ? props.options.filter((o) => props.value.includes(o.value))
    : [];

  const handleToggleOption = (optValue: T) => {
    if (!isMultiple) {
      props.onChange(optValue);
      setIsOpen(false);
      return;
    }

    const current = props.value;
    const exists = current.includes(optValue);
    const minSelected = props.minSelected ?? 0;

    if (exists) {
      if (current.length <= minSelected) return;
      props.onChange(current.filter((v) => v !== optValue));
    } else {
      props.onChange([...current, optValue]);
    }
  };

  const hasLongLabels = props.options.some((o) => o.label.length > 20);
  const gridColsClass =
    columns === 2 && !hasLongLabels ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1';

  const activeTriggerCls = isCreator
    ? 'border-violet-500 dark:border-violet-400 ring-2 ring-violet-500/20 text-[#0F1E45] dark:text-white'
    : 'border-blue-500 dark:border-sky-400 ring-2 ring-blue-500/20 text-[#0F1E45] dark:text-white';

  const selectedOptionCls = isCreator
    ? 'bg-violet-50/85 dark:bg-violet-950/45 border-violet-500 dark:border-violet-400 text-violet-900 dark:text-violet-100'
    : 'bg-blue-50/85 dark:bg-blue-950/45 border-blue-500 dark:border-sky-400 text-blue-900 dark:text-sky-100';

  const checkBadgeCls = isCreator ? 'bg-violet-600 text-white' : 'bg-blue-600 text-white';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <div className="flex items-center justify-between gap-2 mb-1">
          <label className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-[#0F1E45] dark:text-zinc-200 leading-snug">
            {labelIcon}
            <span>{label}</span>
            {modified && (
              <span
                title="Diubah dari setelan default"
                aria-label="Diubah dari default"
                className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                  isCreator ? 'bg-violet-600 dark:bg-violet-400' : 'bg-blue-600 dark:bg-sky-400'
                }`}
              />
            )}
          </label>
          {glossary && onOpenGlossary && (
            <button
              type="button"
              onClick={() => onOpenGlossary(glossary)}
              aria-label={`Penjelasan ${glossary.term}`}
              className="w-5 h-5 rounded-full inline-flex items-center justify-center text-slate-400 hover:text-violet-600 hover:bg-violet-50 dark:hover:bg-violet-950/50 cursor-pointer shrink-0"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        data-testid={testId}
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`w-full min-h-9.5 px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center justify-between gap-2 text-left cursor-pointer transition-all disabled:opacity-55 bg-white dark:bg-zinc-900/90 ${
          isOpen
            ? activeTriggerCls
            : 'border-slate-200/90 dark:border-zinc-800 text-[#0F1E45] dark:text-zinc-100 hover:border-slate-300 dark:hover:border-zinc-700'
        }`}
      >
        {isMultiple ? (
          selectedMultiOptions.length > 0 ? (
            <span className="flex flex-wrap items-center gap-1 min-w-0 flex-1">
              {selectedMultiOptions.map((item) => (
                <span
                  key={String(item.value)}
                  className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-semibold border bg-slate-100/90 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700 text-[#0F1E45] dark:text-zinc-100"
                >
                  {item.label}
                </span>
              ))}
            </span>
          ) : (
            <span className="truncate opacity-80">{placeholder}</span>
          )
        ) : (
          <span className="leading-snug flex-1 min-w-0 truncate">
            {selectedSingleLabel || placeholder}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-zinc-400 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-multiselectable={isMultiple || undefined}
          aria-label={label ? `Pilihan ${label}` : 'Daftar Pilihan'}
          data-testid={testId ? `${testId}-panel` : undefined}
          className="mt-1.5 w-full bg-white dark:bg-[#141A29] rounded-xl border border-slate-200/95 dark:border-zinc-800 shadow-lg p-1.5 space-y-1.5 animate-in fade-in slide-in-from-top-1 duration-150"
        >
          <div
            className={`max-h-[min(440px,58dvh)] overflow-y-auto overscroll-contain pr-0.5 grid gap-1 ${gridColsClass}`}
          >
            {props.options.map((opt, idx) => {
              const selected = isMultiple
                ? props.value.includes(opt.value)
                : props.value === opt.value;

              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-testid={testId ? `${testId}-opt-${idx}` : undefined}
                  onClick={() => handleToggleOption(opt.value)}
                  className={`w-full min-h-8.5 px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    selected
                      ? selectedOptionCls
                      : 'bg-white dark:bg-zinc-900/60 border-slate-200/80 dark:border-zinc-800 text-[#0F1E45] dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800/60'
                  }`}
                >
                  <span className="text-xs font-semibold leading-snug flex-1 min-w-0">
                    {opt.label}
                  </span>
                  {selected && (
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${checkBadgeCls}`}
                    >
                      <Check className="w-3 h-3 stroke-[2.75]" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {isMultiple && (
            <div className="pt-1 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-end">
              <button
                type="button"
                data-testid={testId ? `${testId}-done` : undefined}
                onClick={() => setIsOpen(false)}
                className="min-h-8 px-3 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer transition-colors"
              >
                Selesai ({selectedMultiOptions.length})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
