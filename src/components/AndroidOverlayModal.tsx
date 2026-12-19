/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Smartphone,
  ShieldCheck,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';
import { openAndroidAppDetails } from '../utils/androidPrompterSettings';

interface AndroidOverlayModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartFloatingWidget?: () => void;
  sampleScriptText?: string;
}

export const AndroidOverlayModal: React.FC<AndroidOverlayModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [isAndroidBridgeAvailable, setIsAndroidBridgeAvailable] = useState<boolean>(false);
  const [hasOverlayPermission, setHasOverlayPermission] = useState<boolean>(false);

  const syncAndroidPermissionState = useCallback(() => {
    if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge) {
      setIsAndroidBridgeAvailable(true);
      try {
        const hasPerm = (window as any).AndroidFloatingBridge.checkOverlayPermission?.();
        setHasOverlayPermission(Boolean(hasPerm));
      } catch {
        setHasOverlayPermission(false);
      }
    } else {
      setIsAndroidBridgeAvailable(false);
      setHasOverlayPermission(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    syncAndroidPermissionState();

    const handleResume = () => syncAndroidPermissionState();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncAndroidPermissionState();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, syncAndroidPermissionState, onClose]);

  const handleRequestAndroidPermission = () => {
    if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge?.requestOverlayPermission) {
      try {
        (window as any).AndroidFloatingBridge.requestOverlayPermission();
      } catch (err) {
        console.warn('Gagal membuka pengaturan izin overlay Android:', err);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Setelan Teleprompter Melayang Android"
        className="relative w-full max-w-md rounded-2xl bg-white dark:bg-[#1C1C1E] border-[1.5px] border-amber-400/40 dark:border-amber-500/35 shadow-2xl text-slate-900 dark:text-white overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-zinc-800 bg-white dark:bg-[#1C1C1E]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/12 dark:bg-amber-500/20 border border-amber-400/35 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-tight truncate">
                Setelan Teleprompter Melayang Android
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                Perizinan tampil di atas aplikasi lain
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="interactive-btn p-1.5 rounded-xl text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Hanya Perizinan Overlay Android */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-amber-500/10 dark:bg-amber-950/30 border border-amber-400/35 text-amber-900 dark:text-amber-200 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-300">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Izin Tampil di Atas Aplikasi Lain</span>
            </div>
            <p className="text-[11px] leading-relaxed text-amber-900/85 dark:text-amber-200/90">
              Aktifkan izin akses khusus ini agar jendela teleprompter KataKlip dapat tetap melayang saat Anda membuka kamera HP, TikTok, Shopee Video, atau CapCut.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-zinc-900/60 border border-slate-200/90 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-zinc-200">
                Status Izin Perangkat
              </span>
              {isAndroidBridgeAvailable ? (
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                    hasOverlayPermission
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {hasOverlayPermission ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Aktif</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Belum Diaktifkan</span>
                    </>
                  )}
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                  Mode Browser Web
                </span>
              )}
            </div>

            {isAndroidBridgeAvailable ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleRequestAndroidPermission}
                  className="interactive-btn w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-blue-700 dark:text-blue-200 bg-blue-500/15 hover:bg-blue-500/25 dark:bg-blue-500/20 dark:hover:bg-blue-500/30 border border-blue-400/45 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {hasOverlayPermission
                      ? 'Kelola Izin Tampil di Atas Aplikasi Lain'
                      : 'Buka Pengaturan Izin Tampil di Atas Aplikasi Lain'}
                  </span>
                </button>

                <div className="pt-2.5 border-t border-slate-200/80 dark:border-zinc-800 space-y-2">
                  <p className="text-[11px] text-slate-600 dark:text-zinc-400 leading-relaxed">
                    Untuk perangkat <strong>Xiaomi, Vivo, Oppo, atau Realme</strong>, aktifkan juga izin jendela pop-up di latar belakang jika prompter tertutup saat berpindah aplikasi.
                  </p>
                  <button
                    type="button"
                    onClick={openAndroidAppDetails}
                    className="interactive-btn w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-[11px] font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 border border-slate-200 dark:border-zinc-700 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>Buka Info Aplikasi (Izin Latar Belakang)</span>
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                Perizinan sistem Android hanya perlu diaktifkan saat aplikasi dijalankan pada perangkat Android (APK).
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-5 py-3.5 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50">
          <button
            type="button"
            onClick={onClose}
            className="interactive-btn px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 border border-slate-200 dark:border-zinc-700 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
