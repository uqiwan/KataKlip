/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronUp,
  Folder,
  FolderOpen,
  Info,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import type { DirectoryListResponse, VideoUnitStatus } from '../../types/clipcut';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';

export interface ClipCutToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

export function fmtDurasi(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '—';
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${rem}s` : `${sec.toFixed(1)}s`;
}

export function fmtBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const VIDEO_STATUS_META: Record<
  VideoUnitStatus,
  { label: string; badgeClass: string }
> = {
  menunggu_bahan: {
    label: 'Menunggu Bahan',
    badgeClass:
      'bg-slate-100 text-slate-600 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
  },
  siap_proses: {
    label: 'Siap Proses',
    badgeClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
  },
  draft_timeline: {
    label: 'Draft Timeline',
    badgeClass:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  },
  perlu_perhatian: {
    label: 'Perlu Perhatian',
    badgeClass:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  },
  siap_ekspor: {
    label: 'Siap Render',
    badgeClass:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-sky-300 dark:border-blue-800',
  },
  selesai: {
    label: 'Selesai',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
  perlu_ekspor_ulang: {
    label: 'Perlu Render Ulang',
    badgeClass:
      'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
  },
};

export const SectionCard: React.FC<{
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}> = ({ title, subtitle, right, className = '', children }) => (
  <div className={`${GLOBAL_THEME_SURFACES.card} p-4 sm:p-5 ${className}`}>
    {(title || right) && (
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3.5">
        <div className="min-w-0">
          {title && (
            <h3 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white tracking-tight">
              {title}
            </h3>
          )}
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">{subtitle}</p>
          )}
        </div>
        {right && <div className="flex items-center gap-2 flex-wrap">{right}</div>}
      </div>
    )}
    {children}
  </div>
);

export const SwitchField: React.FC<{
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  flat?: boolean;
}> = ({ label, hint, checked, onChange, disabled, flat = false }) => (
  <label
    className={`flex items-center justify-between gap-3 ${
      flat
        ? 'py-2.5 px-1'
        : 'p-2.5 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/45'
    } ${
      disabled
        ? 'opacity-50 cursor-not-allowed'
        : flat
          ? 'cursor-pointer'
          : 'cursor-pointer hover:border-blue-300 dark:hover:border-sky-700'
    }`}
  >
    <div className="min-w-0">
      <div className="text-xs font-semibold text-[#0F1E45] dark:text-zinc-100">{label}</div>
      {hint && <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">{hint}</div>}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault();
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
        checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-zinc-700'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-4.5' : 'translate-x-1'
        }`}
      />
    </button>
  </label>
);

export const ConfirmModal: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, title, message, confirmLabel = 'Lanjutkan', danger, onConfirm, onCancel }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-md bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-2xl p-5">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              danger
                ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400'
                : 'bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-sky-400'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="text-sm font-extrabold text-[#0F1E45] dark:text-white">{title}</h4>
            <p className="text-xs text-slate-600 dark:text-zinc-300 mt-1 whitespace-pre-line">
              {message}
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onCancel();
            }}
            className={`h-9 px-4 rounded-xl text-xs font-bold text-white cursor-pointer ${
              danger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ToastStack: React.FC<{
  toasts: ClipCutToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (!toasts.length) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[110] flex flex-col gap-1.5 max-w-xs w-[calc(100%-2rem)] pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          onClick={() => onDismiss(t.id)}
          className={`pointer-events-auto cursor-pointer animate-in fade-in slide-in-from-bottom-1 duration-150 flex items-center gap-2 px-3 py-2 rounded-xl border shadow-lg text-xs font-semibold bg-white/95 dark:bg-[#141A29]/95 backdrop-blur-md active:scale-[0.98] transition-transform ${
            t.type === 'error'
              ? 'border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : t.type === 'success'
              ? 'border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'border-slate-200 dark:border-zinc-700 text-slate-800 dark:text-zinc-100'
          }`}
        >
          {t.type === 'error' ? (
            <XCircle className="w-4 h-4 shrink-0 text-rose-500" />
          ) : t.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
          ) : (
            <Info className="w-4 h-4 shrink-0 text-blue-500" />
          )}
          <span className="flex-1 break-words leading-snug">{t.message}</span>
          <button
            type="button"
            aria-label="Tutup notifikasi"
            onClick={(e) => {
              e.stopPropagation();
              onDismiss(t.id);
            }}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer p-0.5 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

export const DirBrowserModal: React.FC<{
  open: boolean;
  title?: string;
  initialPath?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}> = ({ open, title = 'Pilih Folder', initialPath, onSelect, onClose }) => {
  const [data, setData] = useState<DirectoryListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const loadDir = async (dir?: string) => {
    setLoading(true);
    setErr('');
    try {
      const res = await clipcutApi.listDirectories(dir);
      setData(res);
    } catch (e: any) {
      setErr(e.message || 'Gagal memuat folder');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void loadDir(initialPath);
    }
  }, [open, initialPath]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between bg-slate-50 dark:bg-[#0F1524]">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-blue-600 dark:text-sky-400" />
            <span className="text-sm font-extrabold text-[#0F1E45] dark:text-white">
              {title}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-y-auto space-y-3">
          {data?.shortcuts && data.shortcuts.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {data.shortcuts.map((s) => (
                <button
                  key={s.path}
                  type="button"
                  onClick={() => void loadDir(s.path)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 hover:border-blue-400 cursor-pointer"
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            <button
              type="button"
              disabled={!data?.can_go_up || loading}
              onClick={() => data?.parent_path && void loadDir(data.parent_path)}
              className="h-7 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-semibold disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
            >
              <ChevronUp className="w-3.5 h-3.5" />
              Naik
            </button>
            <code className="text-[11px] text-slate-700 dark:text-zinc-300 truncate flex-1">
              {data?.current_path || 'Memuat...'}
            </code>
          </div>

          {err && <div className="text-xs text-rose-600 dark:text-rose-400">{err}</div>}

          {loading ? (
            <div className="py-10 flex items-center justify-center text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin mr-2" />
              <span className="text-xs">Membaca direktori...</span>
            </div>
          ) : (
            <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
              {(data?.directories || []).map((d) => (
                <button
                  key={d.path}
                  type="button"
                  onClick={() => void loadDir(d.path)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                >
                  <Folder className="w-4 h-4 text-blue-500 shrink-0" />
                  <span className="truncate">{d.name}</span>
                </button>
              ))}
              {!data?.directories.length && (
                <div className="text-center py-6 text-xs text-slate-400">
                  Tidak ada subfolder di direktori ini.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-end gap-2 bg-slate-50 dark:bg-[#0F1524]">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!data?.current_path}
            onClick={() => {
              if (data?.current_path) {
                onSelect(data.current_path);
                onClose();
              }
            }}
            className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
          >
            Pilih Folder Ini
          </button>
        </div>
      </div>
    </div>
  );
};
