/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Check, Info, Minus, Plus, X } from 'lucide-react';
import type { GlossaryEntry } from '../../utils/creatorScriptUiState';

interface FieldLabelWithMetaProps {
  htmlFor?: string;
  label: string;
  modified?: boolean;
  glossary?: GlossaryEntry;
  onOpenGlossary?: (entry: GlossaryEntry) => void;
  rightSlot?: React.ReactNode;
}

export const FieldLabelWithMeta: React.FC<FieldLabelWithMetaProps> = ({
  htmlFor,
  label,
  modified = false,
  glossary,
  onOpenGlossary,
  rightSlot,
}) => (
  <div className="flex items-center justify-between gap-2 mb-1 min-h-[20px]">
    <label
      htmlFor={htmlFor}
      className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-[#0F1E45] dark:text-zinc-200 leading-snug"
    >
      <span>{label}</span>
      {modified && (
        <span
          title="Diubah dari setelan default"
          aria-label="Diubah dari default"
          className="inline-block w-1.5 h-1.5 rounded-full bg-violet-600 dark:bg-violet-400 shrink-0"
        />
      )}
    </label>
    <div className="flex items-center gap-1.5 shrink-0">
      {rightSlot}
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
  </div>
);

interface StepperInputProps {
  id?: string;
  testId?: string;
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  modified?: boolean;
  glossary?: GlossaryEntry;
  onOpenGlossary?: (entry: GlossaryEntry) => void;
  onChange: (next: number) => void;
}

export const StepperInput: React.FC<StepperInputProps> = ({
  id,
  testId,
  label,
  unit,
  value,
  min,
  max,
  step = 1,
  modified = false,
  glossary,
  onOpenGlossary,
  onChange,
}) => {
  const clamped = Math.max(min, Math.min(max, value));
  return (
    <div id={id}>
      <FieldLabelWithMeta
        label={label}
        modified={modified}
        glossary={glossary}
        onOpenGlossary={onOpenGlossary}
      />
      <div
        data-testid={testId}
        className="min-h-11 sm:min-h-9.5 p-0.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 flex items-center justify-between gap-2"
      >
        <button
          type="button"
          data-testid={testId ? `${testId}-minus` : undefined}
          aria-label={`Kurangi ${label}`}
          disabled={clamped <= min}
          onClick={() => onChange(Math.max(min, clamped - step))}
          className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200/90 dark:border-zinc-700 text-[#0F1E45] dark:text-white flex items-center justify-center cursor-pointer hover:bg-slate-100 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
        >
          <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>
        <div
          data-testid={testId ? `${testId}-value` : undefined}
          className="flex-1 text-center text-xs sm:text-sm font-extrabold text-[#0F1E45] dark:text-white tabular-nums select-none"
        >
          {clamped}
          {unit ? (
            <span className="ml-1 text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
              {unit}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          data-testid={testId ? `${testId}-plus` : undefined}
          aria-label={`Tambah ${label}`}
          disabled={clamped >= max}
          onClick={() => onChange(Math.min(max, clamped + step))}
          className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200/90 dark:border-zinc-700 text-[#0F1E45] dark:text-white flex items-center justify-center cursor-pointer hover:bg-slate-100 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>
      </div>
    </div>
  );
};

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  id?: string;
  testId?: string;
  label?: string;
  value: T;
  options: SegmentedOption<T>[];
  modified?: boolean;
  glossary?: GlossaryEntry;
  onOpenGlossary?: (entry: GlossaryEntry) => void;
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({
  id,
  testId,
  label,
  value,
  options,
  modified = false,
  glossary,
  onOpenGlossary,
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <div id={id}>
      {label && (
        <FieldLabelWithMeta
          label={label}
          modified={modified}
          glossary={glossary}
          onOpenGlossary={onOpenGlossary}
        />
      )}
      <div
        role="radiogroup"
        aria-label={label || 'Pilihan segmen'}
        data-testid={testId}
        className="w-full p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/85 dark:border-zinc-800 flex items-stretch gap-1"
      >
        {options.map((opt, idx) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={testId ? `${testId}-opt-${idx}` : undefined}
              onClick={() => onChange(opt.value)}
              className={`flex-1 min-w-0 min-h-10 sm:min-h-8.5 px-2 py-1 rounded-lg text-[11px] sm:text-xs font-bold leading-tight text-center transition-all cursor-pointer flex items-center justify-center border ${
                active
                  ? 'bg-white dark:bg-zinc-800 border-violet-500/80 dark:border-violet-400 text-violet-700 dark:text-violet-200 shadow-2xs'
                  : 'bg-transparent border-transparent text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-white'
              }`}
            >
              <span className="truncate">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface ToggleSwitchRowProps {
  id?: string;
  testId?: string;
  label: string;
  description?: string;
  checked: boolean;
  modified?: boolean;
  glossary?: GlossaryEntry;
  onOpenGlossary?: (entry: GlossaryEntry) => void;
  accentColor?: 'emerald' | 'violet' | 'amber' | 'sky';
  onChange: (checked: boolean) => void;
}

const ACCENT_BG: Record<NonNullable<ToggleSwitchRowProps['accentColor']>, string> = {
  emerald: 'bg-emerald-600 dark:bg-emerald-500',
  violet: 'bg-violet-600 dark:bg-violet-500',
  amber: 'bg-violet-600 dark:bg-violet-500',
  sky: 'bg-blue-600 dark:bg-blue-500',
};

export const ToggleSwitchRow: React.FC<ToggleSwitchRowProps> = ({
  id,
  testId,
  label,
  description,
  checked,
  modified = false,
  glossary,
  onOpenGlossary,
  accentColor = 'violet',
  onChange,
}) => {
  return (
    <div
      id={id}
      className={`min-h-11 px-3 py-2 rounded-xl border transition-colors flex items-center justify-between gap-2.5 ${
        checked
          ? 'bg-slate-50/90 dark:bg-zinc-900/80 border-slate-300/90 dark:border-zinc-700'
          : 'bg-white dark:bg-[#141A29] border-slate-200/85 dark:border-zinc-800'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-bold text-[#0F1E45] dark:text-white leading-snug">
            {label}
          </span>
          {modified && (
            <span
              title="Diubah dari setelan default"
              className="inline-block w-1.5 h-1.5 rounded-full bg-violet-600 dark:bg-violet-400 shrink-0"
            />
          )}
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
        {description && (
          <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-zinc-400 leading-snug mt-0.5">
            {description}
          </p>
        )}
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        data-testid={testId}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex items-center shrink-0 w-10 h-6 rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-violet-400/40 ${
          checked ? ACCENT_BG[accentColor] : 'bg-slate-300 dark:bg-zinc-700'
        }`}
      >
        <span
          className={`inline-block w-4 h-4 rounded-full bg-white shadow-sm transform transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
};

interface ChipToggleItem {
  key: string;
  label: string;
  checked: boolean;
}

interface MultiSelectChipGroupProps {
  items: ChipToggleItem[];
  onToggle: (key: string, nextChecked: boolean) => void;
  testIdPrefix?: string;
}

export const MultiSelectChipGroup: React.FC<MultiSelectChipGroupProps> = ({
  items,
  onToggle,
  testIdPrefix,
}) => (
  <div className="flex flex-wrap gap-1.5">
    {items.map((item) => (
      <button
        key={item.key}
        type="button"
        role="checkbox"
        aria-checked={item.checked}
        data-testid={testIdPrefix ? `${testIdPrefix}-${item.key}` : undefined}
        onClick={() => onToggle(item.key, !item.checked)}
        className={`min-h-8 px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
          item.checked
            ? 'bg-violet-50/90 dark:bg-violet-950/45 border-violet-500 dark:border-violet-400 text-violet-900 dark:text-violet-100'
            : 'bg-white dark:bg-zinc-900 border-slate-200/90 dark:border-zinc-800 text-[#0F1E45] dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700'
        }`}
      >
        <span
          className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
            item.checked
              ? 'bg-violet-600 text-white border-transparent'
              : 'border-slate-300 dark:border-zinc-600 bg-transparent'
          }`}
        >
          {item.checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
        </span>
        <span>{item.label}</span>
      </button>
    ))}
  </div>
);

interface SliderWithSteppersProps {
  id: string;
  label: string;
  value: number; // 0.65 .. 1.0
  min?: number;
  max?: number;
  step?: number;
  modified?: boolean;
  onChange: (next: number) => void;
}

export const SliderWithSteppers: React.FC<SliderWithSteppersProps> = ({
  id,
  label,
  value,
  min = 0.65,
  max = 1,
  step = 0.05,
  modified = false,
  onChange,
}) => {
  const pct = Math.round(value * 100);
  const clamp = (n: number) =>
    Math.round(Math.max(min, Math.min(max, n)) * 100) / 100;

  return (
    <div>
      <FieldLabelWithMeta
        htmlFor={id}
        label={label}
        modified={modified}
        rightSlot={
          <span className="text-xs font-extrabold text-violet-700 dark:text-violet-300 tabular-nums">
            {pct}%
          </span>
        }
      />
      <div className="min-h-9.5 px-1 py-0.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 flex items-center gap-1.5">
        <button
          type="button"
          aria-label={`Kurangi ${label}`}
          disabled={value <= min + 0.001}
          onClick={() => onChange(clamp(value - step))}
          className="w-8 h-7.5 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200/90 dark:border-zinc-700 text-[#0F1E45] dark:text-white flex items-center justify-center cursor-pointer hover:bg-slate-100 dark:hover:bg-zinc-700 disabled:opacity-40 shrink-0"
        >
          <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(clamp(Number(e.target.value)))}
          className="flex-1 min-w-0 accent-violet-600 cursor-pointer h-6"
        />
        <button
          type="button"
          aria-label={`Tambah ${label}`}
          disabled={value >= max - 0.001}
          onClick={() => onChange(clamp(value + step))}
          className="w-8 h-7.5 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200/90 dark:border-zinc-700 text-[#0F1E45] dark:text-white flex items-center justify-center cursor-pointer hover:bg-slate-100 dark:hover:bg-zinc-700 disabled:opacity-40 shrink-0"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>
      </div>
    </div>
  );
};

interface OptionSheetItem<T extends string | number> {
  value: T;
  label: string;
  subtitle?: string;
}

interface OptionBottomSheetProps<T extends string | number> {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  value: T;
  options: OptionSheetItem<T>[];
  onSelect: (value: T) => void;
  onClose: () => void;
  testId?: string;
}

export function OptionBottomSheet<T extends string | number>({
  isOpen,
  title,
  subtitle,
  value,
  options,
  onSelect,
  onClose,
  testId,
}: OptionBottomSheetProps<T>) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={testId}
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] sm:p-4"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        className="w-full max-w-md bg-white dark:bg-[#141A29] border-t sm:border border-slate-200/90 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl px-4 pt-2.5 sm:p-4 space-y-3 animate-in slide-in-from-bottom-4 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center sm:hidden">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-zinc-800">
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-[#0F1E45] dark:text-white leading-snug">
              {title}
            </h4>
            {subtitle && (
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Tutup ${title}`}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2 max-h-[56dvh] overflow-y-auto pr-0.5">
          {options.map((opt, idx) => {
            const active = opt.value === value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                data-testid={testId ? `${testId}-opt-${idx}` : undefined}
                onClick={() => {
                  onSelect(opt.value);
                  onClose();
                }}
                className={`w-full min-h-12 px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-violet-50/90 dark:bg-violet-950/50 border-violet-500 dark:border-violet-400 text-violet-900 dark:text-violet-100'
                    : 'bg-white dark:bg-zinc-900/60 border-slate-200 dark:border-zinc-800 text-[#0F1E45] dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold leading-snug">{opt.label}</div>
                  {opt.subtitle && (
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                      {opt.subtitle}
                    </div>
                  )}
                </div>
                {active && (
                  <span className="w-5 h-5 rounded-md bg-violet-600 text-white flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
}
