/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { isDynamicImportError } from '../utils/lazyWithRetry';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset?: () => void },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; onReset?: () => void }) {
    super(props);
    this.state = { hasError: false, message: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error || 'Terjadi kesalahan sistem.');
    const isChunkError = isDynamicImportError(error);
    let readable = raw;
    if (isChunkError) {
      readable =
        'Modul tampilan gagal dimuat sementara. Silakan muat ulang halaman untuk menyegarkan aplikasi.';
    } else {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.error === 'string') {
          readable = `Akses database memerlukan izin atau sinkronisasi ulang (${parsed.error}).`;
        }
      } catch {
        // keep raw message
      }
    }
    return { hasError: true, message: readable, isChunkError };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[App ErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#F2F5FB] dark:bg-[#090D16] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-800 p-6 shadow-lg space-y-4 text-center">
            <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-extrabold text-[#0F1E45] dark:text-white">
                Terjadi Gangguan Aplikasi
              </h2>
              <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                {this.state.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (this.state.isChunkError && typeof window !== 'undefined') {
                  window.location.reload();
                  return;
                }
                this.setState({ hasError: false, message: '', isChunkError: false });
                this.props.onReset?.();
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1677FF] text-white text-xs font-bold hover:bg-[#0958D9] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{this.state.isChunkError ? 'Muat Ulang Halaman' : 'Muat Ulang Tampilan'}</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
