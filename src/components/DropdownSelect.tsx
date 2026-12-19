/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, X } from 'lucide-react';
import type { AppMode } from '../types/creator';

export interface DropdownOption<T extends string | number = string | number> {
  value: T;
  label: string;
  sublabel?: string;
  badge?: string;
  icon?: React.ComponentType<{ className?: string }>;
}

interface DropdownSelectProps<T extends string | number> {
  id?: string;
  label?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tooltip?: React.ReactNode;
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
  accentBorderClass?: string;
  accentMode?: AppMode;
  rightBadge?: React.ReactNode;
}

export function DropdownSelect<T extends string | number>({
  id,
  label,
  icon: HeaderIcon,
  tooltip,
  value,
  options,
  onChange,
  disabled = false,
  className = '',
  accentMode = 'affiliate',
  rightBadge,
}: DropdownSelectProps<T>) {
  const [isOpen, setIsOpen] = useState(false);

  const selectedOption = options.find((opt) => opt.value === value) || options[0];
  const isCreator = accentMode === 'creator';

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  const handleSelectOption = (optVal: T) => {
    onChange(optVal);
    setIsOpen(false);
  };

  const openTriggerCls = isCreator
    ? 'border-violet-500 dark:border-violet-400 ring-2 ring-violet-500/20'
    : 'border-blue-500 dark:border-sky-400 ring-2 ring-blue-500/20';

  const actionChipCls = isCreator
    ? 'bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800/60'
    : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-sky-300 border-blue-200 dark:border-sky-800/60';

  const selectedRowCls = isCreator
    ? 'bg-violet-50/75 dark:bg-violet-950/40 border-violet-500 dark:border-violet-400 ring-1 ring-violet-500/15'
    : 'bg-blue-50/75 dark:bg-blue-950/40 border-blue-500 dark:border-sky-400 ring-1 ring-blue-500/15';

  const selectedCheckCls = isCreator ? 'bg-violet-600 text-white' : 'bg-blue-600 text-white';

  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={id}
            className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-zinc-100 flex items-center gap-1.5"
          >
            {HeaderIcon && (
              <HeaderIcon className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" />
            )}
            <span>{label}</span>
            {tooltip}
          </label>
          {rightBadge}
        </div>
      )}

      {/* Trigger Button — Calm Neutral 1px Surface */}
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className={`w-full py-2.5 px-3.5 rounded-xl bg-white dark:bg-zinc-900/90 border flex flex-col justify-center gap-1 text-left cursor-pointer select-none transition-all ${
          disabled
            ? 'opacity-60 cursor-not-allowed bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800'
            : isOpen
            ? openTriggerCls
            : 'border-slate-200/90 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
        }`}
      >
        <div className="flex items-center justify-between w-full gap-2">
          <span className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white leading-snug truncate">
            {selectedOption?.label}
          </span>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 whitespace-nowrap ${actionChipCls}`}
          >
            <span>Ubah</span>
            <ChevronDown className="w-3 h-3" />
          </span>
        </div>

        {selectedOption?.sublabel && (
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-medium leading-normal w-full text-left">
            {selectedOption.sublabel}
          </p>
        )}
      </button>

      {/* Portal Modal Sheet */}
      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={label ? `Pilihan ${label}` : 'Pilihan Menu'}
            className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center p-3.5 sm:p-6 pb-4 sm:pb-6 bg-slate-950/55 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsOpen(false);
              }
            }}
          >
            <div className="w-full max-w-lg bg-white dark:bg-[#141A29] rounded-2xl border border-slate-200/90 dark:border-zinc-800 shadow-2xl flex flex-col max-h-[85dvh] overflow-hidden animate-in zoom-in-95 duration-200 text-slate-900 dark:text-white">
              {/* Header */}
              <div className="px-5 py-4 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  {HeaderIcon && (
                    <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700 flex items-center justify-center shrink-0">
                      <HeaderIcon className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-[#0F1E45] dark:text-white leading-tight truncate">
                      {label ? `Pilih ${label}` : 'Pilih Opsi'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Pilih opsi yang paling sesuai untuk video Anda
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                  aria-label="Tutup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Calm Neutral Options List */}
              <div className="p-4 overflow-y-auto space-y-2 flex-1">
                {options.map((option) => {
                  const isSelected = option.value === value;
                  const OptionIcon = option.icon || HeaderIcon;

                  return (
                    <button
                      key={String(option.value)}
                      type="button"
                      onClick={() => handleSelectOption(option.value)}
                      className={`w-full p-3.5 rounded-xl border text-left flex items-start gap-3 cursor-pointer select-none transition-colors ${
                        isSelected
                          ? selectedRowCls
                          : 'bg-white dark:bg-zinc-900/60 border-slate-200/90 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/60'
                      }`}
                    >
                      {OptionIcon && (
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                            isSelected
                              ? isCreator
                                ? 'bg-violet-600 text-white border-violet-600'
                                : 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-50 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700'
                          }`}
                        >
                          <OptionIcon className="w-4 h-4" />
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span
                            className={`text-xs sm:text-sm font-bold leading-snug ${
                              isSelected
                                ? isCreator
                                  ? 'text-violet-900 dark:text-violet-100'
                                  : 'text-blue-900 dark:text-sky-100'
                                : 'text-[#0F1E45] dark:text-white'
                            }`}
                          >
                            {option.label}
                          </span>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {option.badge && (
                              <span className="text-[10px] px-2 py-0.5 rounded-md font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700">
                                {option.badge}
                              </span>
                            )}

                            {isSelected && (
                              <span
                                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${selectedCheckCls}`}
                              >
                                <Check className="w-3 h-3 stroke-[3]" />
                              </span>
                            )}
                          </div>
                        </div>

                        {option.sublabel && (
                          <p className="text-xs mt-1 leading-relaxed text-slate-600 dark:text-zinc-400">
                            {option.sublabel}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="px-5 py-3 border-t border-slate-100 dark:border-zinc-800 bg-white dark:bg-[#141A29] flex items-center justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
