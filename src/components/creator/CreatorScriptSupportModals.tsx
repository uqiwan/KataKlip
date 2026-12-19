/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Sparkles,
  BookmarkPlus,
  RotateCcw,
  Trash2,
  Check,
  X,
  ClipboardList,
  Clock,
  Info,
} from 'lucide-react';
import type { CreatorBrief, CreatorScriptPreset, CreatorScriptSettings } from '../../types/creator';
import {
  buildScriptConfigurationSummary,
  type AiScriptRecommendationResult,
} from '../../utils/creatorScriptPresets';
import { formatDurationLabel, calculateCreatorWordTargets } from '../../utils/creatorHelpers';
import { formatEstimateSummaryBar, type GlossaryEntry } from '../../utils/creatorScriptUiState';

function useEscapeToClose(isOpen: boolean, onClose: () => void) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);
}

interface AiRecommendationModalProps {
  isOpen: boolean;
  recommendation: AiScriptRecommendationResult;
  onApply: () => void;
  onClose: () => void;
}

export const AiRecommendationModal: React.FC<AiRecommendationModalProps> = ({
  isOpen,
  recommendation,
  onApply,
  onClose,
}) => {
  useEscapeToClose(isOpen, onClose);
  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="creator-ai-rec-title"
      data-testid="creator-ai-recommend-modal"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        className="w-full max-w-md bg-white dark:bg-[#141A29] border-t sm:border border-slate-200/80 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4 max-h-[85dvh] overflow-y-auto animate-in fade-in slide-in-from-bottom-2 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center sm:hidden">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4
                id="creator-ai-rec-title"
                className="text-sm sm:text-base font-bold text-[#0F1E45] dark:text-white leading-snug"
              >
                Rekomendasi Konfigurasi AI
              </h4>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Disusun otomatis sesuai Tujuan &amp; Platform Anda
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup rekomendasi AI"
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs sm:text-[13px] text-slate-700 dark:text-zinc-300 leading-relaxed bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800 rounded-xl p-3">
          {recommendation.rationale}
        </p>

        <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200/80 dark:border-zinc-800 rounded-xl overflow-hidden">
          {recommendation.highlights.map((item) => (
            <div
              key={item.label}
              className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white dark:bg-[#141A29]"
            >
              <span className="text-slate-500 dark:text-zinc-400 font-medium shrink-0">
                {item.label}
              </span>
              <span className="font-bold text-[#0F1E45] dark:text-white text-right break-words">
                {item.value}
              </span>
            </div>
          ))}
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            data-testid="creator-ai-recommend-apply-btn"
            onClick={onApply}
            className="min-h-12 px-4 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>Terapkan Rekomendasi</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface PresetManagerModalProps {
  isOpen: boolean;
  presets: CreatorScriptPreset[];
  currentSettings: CreatorScriptSettings;
  onSavePreset: (name: string) => void;
  onApplyPreset: (preset: CreatorScriptPreset) => void;
  onDeletePreset: (id: string) => void;
  onClose: () => void;
}

export const PresetManagerModal: React.FC<PresetManagerModalProps> = ({
  isOpen,
  presets,
  currentSettings,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
  onClose,
}) => {
  const [presetName, setPresetName] = useState('');

  useEffect(() => {
    if (isOpen) {
      const dur = formatDurationLabel(
        calculateCreatorWordTargets(currentSettings.foundation).targetDurationSeconds
      );
      setPresetName(
        `${currentSettings.foundation.platform} · ${currentSettings.foundation.primaryGoal} (${dur})`
      );
    }
  }, [isOpen, currentSettings]);

  useEscapeToClose(isOpen, onClose);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSavePreset(presetName);
    setPresetName('');
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="creator-preset-title"
      data-testid="creator-preset-modal"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        className="w-full max-w-md bg-white dark:bg-[#141A29] border-t sm:border border-slate-200/80 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4 max-h-[85dvh] overflow-y-auto animate-in fade-in slide-in-from-bottom-2 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center sm:hidden">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <BookmarkPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4
                id="creator-preset-title"
                className="text-sm sm:text-base font-bold text-[#0F1E45] dark:text-white leading-snug"
              >
                Simpan &amp; Gunakan Preset
              </h4>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Simpan pengaturan favorit untuk dipakai kembali nanti
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengelola preset"
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSaveSubmit} className="space-y-2">
          <label
            htmlFor="creator-preset-name-field"
            className="block text-xs font-semibold text-slate-700 dark:text-zinc-300"
          >
            Simpan Konfigurasi Saat Ini
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="creator-preset-name-field"
              type="text"
              data-testid="creator-preset-name-input"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Contoh: TikTok Edukasi Santai"
              className="flex-1 min-w-0 h-12 px-3.5 rounded-xl text-xs sm:text-sm bg-slate-50 dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              data-testid="creator-preset-save-btn"
              className="min-h-12 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <BookmarkPlus className="w-4 h-4 shrink-0" />
              <span>Simpan</span>
            </button>
          </div>
        </form>

        <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-zinc-800">
          <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
            Preset Tersimpan ({presets.length})
          </div>
          {presets.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center bg-slate-50 dark:bg-zinc-900/50 rounded-xl border border-dashed border-slate-200 dark:border-zinc-800">
              Belum ada preset tersimpan. Simpan konfigurasi di atas agar bisa dipakai ulang kapan saja.
            </p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
              {presets.map((preset) => {
                const dur = formatDurationLabel(
                  calculateCreatorWordTargets(preset.settings.foundation).targetDurationSeconds
                );
                return (
                  <div
                    key={preset.id}
                    className="p-3 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/75 dark:bg-zinc-900/60 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white truncate">
                        {preset.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                        {preset.settings.foundation.primaryGoal} · {preset.settings.foundation.platform} · {dur}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid={`creator-preset-apply-${preset.id}`}
                        onClick={() => onApplyPreset(preset)}
                        className="min-h-11 px-3.5 rounded-lg bg-white dark:bg-zinc-800 border border-sky-300 dark:border-sky-600 text-sky-700 dark:text-sky-300 text-xs font-bold hover:bg-sky-50 dark:hover:bg-sky-950/60 cursor-pointer"
                      >
                        Pakai
                      </button>
                      <button
                        type="button"
                        data-testid={`creator-preset-delete-${preset.id}`}
                        onClick={() => onDeletePreset(preset.id)}
                        aria-label={`Hapus preset ${preset.name}`}
                        className="w-11 h-11 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

interface ResetSettingsConfirmModalProps {
  isOpen: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ResetSettingsConfirmModal: React.FC<ResetSettingsConfirmModalProps> = ({
  isOpen,
  onConfirm,
  onCancel,
}) => {
  useEscapeToClose(isOpen, onCancel);
  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="creator-reset-confirm-title"
      data-testid="creator-reset-confirm-modal"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs sm:p-4"
      onClick={onCancel}
    >
      <div
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        className="w-full max-w-sm bg-white dark:bg-[#141A29] border-t sm:border border-slate-200/80 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center sm:hidden">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h4
              id="creator-reset-confirm-title"
              className="text-sm sm:text-base font-bold text-[#0F1E45] dark:text-white"
            >
              Reset Pengaturan Skrip?
            </h4>
            <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1 leading-relaxed">
              Semua pengaturan Fondasi, Hook &amp; Retensi, Gaya Bahasa, dan Produksi akan dikembalikan ke setelan awal yang direkomendasikan.
            </p>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-12 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            data-testid="creator-reset-confirm-btn"
            onClick={onConfirm}
            className="min-h-12 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Ya, Reset Default</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface EstimateDetailSheetProps {
  isOpen: boolean;
  settings: CreatorScriptSettings;
  onClose: () => void;
}

export const EstimateDetailSheet: React.FC<EstimateDetailSheetProps> = ({
  isOpen,
  settings,
  onClose,
}) => {
  useEscapeToClose(isOpen, onClose);
  if (!isOpen || typeof document === 'undefined') return null;
  const info = formatEstimateSummaryBar(settings);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Detail Estimasi Durasi dan Kata"
      data-testid="creator-estimate-detail-sheet"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] sm:p-4"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        className="w-full max-w-md bg-white dark:bg-[#141A29] border-t sm:border border-slate-200/90 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl px-4 pt-2.5 sm:p-5 space-y-3.5 animate-in slide-in-from-bottom-4 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center sm:hidden">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-[#0F1E45] dark:text-white">
                Detail Target Durasi &amp; Kata
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Dihitung otomatis dari durasi, kecepatan bicara, dan porsi bicara
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail estimasi"
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">Target Durasi</div>
            <div className="text-sm font-extrabold text-[#0F1E45] dark:text-white mt-0.5 tabular-nums">
              {info.fullDuration}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">Waktu Bicara Efektif</div>
            <div className="text-sm font-extrabold text-[#0F1E45] dark:text-white mt-0.5 tabular-nums">
              {info.speakingDuration}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">Estimasi Jumlah Kata</div>
            <div className="text-sm font-extrabold text-violet-700 dark:text-violet-300 mt-0.5 tabular-nums">
              ~{info.estimatedWords} kata
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900/70 border border-slate-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">Rentang Aman</div>
            <div className="text-sm font-extrabold text-[#0F1E45] dark:text-white mt-0.5 tabular-nums">
              {info.minWords}–{info.maxWords} kata
            </div>
          </div>
        </div>

        <div className="px-3.5 py-2.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/35 border border-sky-200/80 dark:border-sky-800/60 text-xs flex items-center justify-between">
          <span className="text-slate-600 dark:text-zinc-300">Kecepatan Bicara Aktif</span>
          <span className="font-bold text-[#0F3D8A] dark:text-sky-200 tabular-nums">
            {info.wpm} kata/menit (WPM)
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface FullConfigSummarySheetProps {
  isOpen: boolean;
  settings: CreatorScriptSettings;
  brief?: CreatorBrief | null;
  onClose: () => void;
}

export const FullConfigSummarySheet: React.FC<FullConfigSummarySheetProps> = ({
  isOpen,
  settings,
  brief,
  onClose,
}) => {
  useEscapeToClose(isOpen, onClose);
  if (!isOpen || typeof document === 'undefined') return null;
  const groups = buildScriptConfigurationSummary(settings, brief);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Detail Ringkasan Konfigurasi"
      data-testid="creator-config-summary-sheet"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] sm:p-4"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        className="w-full max-w-2xl bg-white dark:bg-[#141A29] border-t sm:border border-slate-200/90 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl px-4 pt-2.5 sm:p-5 space-y-3.5 max-h-[85dvh] flex flex-col animate-in slide-in-from-bottom-4 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center sm:hidden shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-zinc-800 text-[#0F1E45] dark:text-zinc-200 flex items-center justify-center shrink-0">
              <ClipboardList className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-[#0F1E45] dark:text-white">
                Detail Ringkasan Konfigurasi
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Seluruh pengaturan aktif sebelum menyusun skrip
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup ringkasan konfigurasi"
            className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto pr-0.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {groups.map((group) => (
            <div
              key={group.title}
              className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-zinc-800 space-y-2"
            >
              <div className="text-xs font-bold text-[#0F1E45] dark:text-white">
                {group.title}
              </div>
              <dl className="space-y-1.5">
                {group.items.map((item) => (
                  <div key={item.label} className="text-[11px] leading-snug">
                    <dt className="text-slate-500 dark:text-zinc-400">{item.label}</dt>
                    <dd className="font-semibold text-slate-900 dark:text-zinc-100 break-words">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
};

interface GlossaryInfoSheetProps {
  entry: GlossaryEntry | null;
  onClose: () => void;
}

export const GlossaryInfoSheet: React.FC<GlossaryInfoSheetProps> = ({ entry, onClose }) => {
  useEscapeToClose(Boolean(entry), onClose);
  if (!entry || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Penjelasan ${entry.term}`}
      data-testid="creator-glossary-sheet"
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-[2px] sm:p-4"
      onClick={onClose}
    >
      <div
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        className="w-full max-w-sm bg-white dark:bg-[#141A29] border-t sm:border border-slate-200/90 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl shadow-2xl px-4 pt-2.5 sm:p-5 space-y-3 animate-in slide-in-from-bottom-4 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center sm:hidden">
          <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
              <Info className="w-4 h-4" />
            </div>
            <h4 className="text-sm font-bold text-[#0F1E45] dark:text-white leading-snug">
              {entry.term}
            </h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup info"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs sm:text-[13px] text-slate-700 dark:text-zinc-300 leading-relaxed">
          {entry.description}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-11 rounded-xl bg-slate-100 dark:bg-zinc-800 text-[#0F1E45] dark:text-white text-xs font-bold cursor-pointer hover:bg-slate-200 dark:hover:bg-zinc-700"
        >
          Mengerti
        </button>
      </div>
    </div>,
    document.body
  );
};
