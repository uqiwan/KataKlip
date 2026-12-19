/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CloudOff,
  HardDrive,
  Loader2,
  RotateCcw,
  Server,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { isLocalClipcutMode } from '../services/clipcutLocalMode';
import {
  executeWorkspaceFreshReset,
  getAlwaysFreshPreference,
  setAlwaysFreshPreference,
  type WorkspaceFreshResetResult,
} from '../utils/workspaceReset';

export interface WorkspaceFreshResetModalProps {
  open: boolean;
  onClose: () => void;
  serverConnected: boolean;
  isCloudSignedIn: boolean;
  cloudUid?: string | null;
  onClearCloudHistory?: (uid: string) => Promise<void>;
  onSignOutCloud?: () => Promise<void>;
  onCompleted: (
    result: WorkspaceFreshResetResult,
    opts: {
      clearBrowserTemp: boolean;
      clearBrowserProjectsAndMedia: boolean;
      resetServerWorkspace: boolean;
      clearCloudAndSignOut: boolean;
    }
  ) => void;
}

export const WorkspaceFreshResetModal: React.FC<WorkspaceFreshResetModalProps> = ({
  open,
  onClose,
  serverConnected,
  isCloudSignedIn,
  cloudUid,
  onClearCloudHistory,
  onSignOutCloud,
  onCompleted,
}) => {
  const isLocalOnly = isLocalClipcutMode();
  const serverAvailable = serverConnected && !isLocalOnly;

  const [clearBrowserTemp, setClearBrowserTemp] = useState(true);
  const [clearBrowserProjectsAndMedia, setClearBrowserProjectsAndMedia] = useState(true);
  const [resetServerWorkspace, setResetServerWorkspace] = useState(serverAvailable);
  const [clearCloudAndSignOut, setClearCloudAndSignOut] = useState(false);
  const [alwaysFreshPref, setAlwaysFreshPref] = useState(() => getAlwaysFreshPreference());
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setClearBrowserTemp(true);
    setClearBrowserProjectsAndMedia(true);
    setResetServerWorkspace(serverAvailable);
    setClearCloudAndSignOut(false);
    setAlwaysFreshPref(getAlwaysFreshPreference());
    setErrorMsg(null);
  }, [open, serverAvailable]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const nothingSelected =
    !clearBrowserTemp &&
    !clearBrowserProjectsAndMedia &&
    !(resetServerWorkspace && serverAvailable) &&
    !(clearCloudAndSignOut && isCloudSignedIn);

  const handleToggleAlwaysFresh = (checked: boolean) => {
    setAlwaysFreshPref(checked);
    setAlwaysFreshPreference(checked);
  };

  const handleExecuteReset = async () => {
    if (busy || nothingSelected) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const opts = {
        clearBrowserTemp,
        clearBrowserProjectsAndMedia,
        resetServerWorkspace: resetServerWorkspace && serverAvailable,
        clearCloudAndSignOut: clearCloudAndSignOut && isCloudSignedIn,
      };
      const result = await executeWorkspaceFreshReset({
        ...opts,
        cloudUid,
        onClearCloudHistory,
        onSignOutCloud,
        serverConnected: serverAvailable,
      });
      if (result.errors.length > 0 && !result.clearedBrowserTemp && !result.clearedBrowserProjectsAndMedia && !result.clearedServer) {
        setErrorMsg(result.errors[0]);
        return;
      }
      onCompleted(result, opts);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal mereset ruang kerja.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[1320] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mulai Fresh Ruang Kerja"
        data-testid="workspace-fresh-reset-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
      >
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <RotateCcw className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white leading-tight truncate">
                Mulai Fresh / Reset Total
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                Pilih cakupan pembersihan ruang kerja KataKlip
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Tutup dialog mulai fresh"
            className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-500 dark:text-zinc-300 flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto overscroll-contain space-y-3 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-2">
            {/* Layer 1 */}
            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 cursor-pointer hover:border-blue-300 dark:hover:border-sky-700 transition-colors">
              <input
                type="checkbox"
                data-testid="fresh-reset-layer-temp"
                checked={clearBrowserTemp}
                onChange={(e) => setClearBrowserTemp(e.target.checked)}
                disabled={busy}
                className="mt-0.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
              />
              <div className="min-w-0 flex-1">
                <div className="font-bold text-[#0F1E45] dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                  <span>Form &amp; sesi aktif sementara di browser</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  Membersihkan brief aktif, draf kreator yang sedang dibuka, mode aktif, dan checkpoint unggahan.
                </p>
              </div>
            </label>

            {/* Layer 2 */}
            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 cursor-pointer hover:border-rose-300 dark:hover:border-rose-800 transition-colors">
              <input
                type="checkbox"
                data-testid="fresh-reset-layer-browser-projects"
                checked={clearBrowserProjectsAndMedia}
                onChange={(e) => setClearBrowserProjectsAndMedia(e.target.checked)}
                disabled={busy}
                className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <div className="min-w-0 flex-1">
                <div className="font-bold text-[#0F1E45] dark:text-white flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>Proyek, riwayat skrip &amp; media lokal browser</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  Menghapus riwayat skrip, master produk lokal, cache Voice Over, dan video lokal (IndexedDB). API Key &amp; tema tetap aman.
                </p>
              </div>
            </label>

            {/* Layer 3 */}
            <label
              className={`flex items-start gap-3 p-3 rounded-xl border transition-colors ${
                serverAvailable
                  ? 'border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 cursor-pointer hover:border-rose-300 dark:hover:border-rose-800'
                  : 'border-slate-200/70 dark:border-zinc-800/60 bg-slate-100/60 dark:bg-zinc-900/25 opacity-60 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                data-testid="fresh-reset-layer-server"
                checked={resetServerWorkspace && serverAvailable}
                onChange={(e) => setResetServerWorkspace(e.target.checked)}
                disabled={busy || !serverAvailable}
                className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <div className="min-w-0 flex-1">
                <div className="font-bold text-[#0F1E45] dark:text-white flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Semua proyek &amp; footage di Workspace Server</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  {serverAvailable
                    ? 'Menghapus seluruh folder proyek, footage, arsip, templat, dan antrean di server Node.js/FFmpeg.'
                    : 'Server Node.js/FFmpeg tidak terhubung atau sedang memakai Mode Lokal perangkat.'}
                </p>
              </div>
            </label>

            {/* Layer 4 */}
            {isCloudSignedIn && (
              <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 cursor-pointer hover:border-rose-300 dark:hover:border-rose-800 transition-colors">
                <input
                  type="checkbox"
                  data-testid="fresh-reset-layer-cloud"
                  checked={clearCloudAndSignOut}
                  onChange={(e) => setClearCloudAndSignOut(e.target.checked)}
                  disabled={busy}
                  className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-[#0F1E45] dark:text-white flex items-center gap-1.5">
                    <CloudOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Hapus riwayat skrip Cloud &amp; keluar akun</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                    Menghapus riwayat tersinkron di Firestore akun Anda dan memutus sesi login agar tidak otomatis masuk kembali.
                  </p>
                </div>
              </label>
            )}
          </div>

          {/* Persistent preference toggle */}
          <div className="pt-2 border-t border-slate-100 dark:border-zinc-800">
            <label className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-blue-50/60 dark:bg-sky-950/25 border border-blue-200/70 dark:border-sky-800/60 cursor-pointer">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#0F1E45] dark:text-white">
                  Selalu Fresh saat Buka Baru
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Buka aplikasi dengan form kosong di tab baru (proyek tersimpan tetap aman).
                </p>
              </div>
              <input
                type="checkbox"
                data-testid="fresh-reset-always-fresh-toggle"
                checked={alwaysFreshPref}
                onChange={(e) => handleToggleAlwaysFresh(e.target.checked)}
                disabled={busy}
                className="h-4 w-4 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF] shrink-0"
              />
            </label>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#0F1524] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            data-testid="fresh-reset-confirm-btn"
            disabled={busy || nothingSelected}
            onClick={() => void handleExecuteReset()}
            className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            <span>{busy ? 'Membersihkan...' : 'Reset Sekarang'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
