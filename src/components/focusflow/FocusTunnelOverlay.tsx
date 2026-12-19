/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  BellOff,
  CheckCircle2,
  ChevronDown,
  Coffee,
  Eye,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  Square,
  Target,
  X,
  Zap,
} from 'lucide-react';
import type { FocusScheduleTask } from '../../types/focusFlow';
import {
  useFocusClockDisplay,
  type FocusSessionController,
} from '../../hooks/useFocusSessionController';
import { FOCUS_CATEGORY_META } from '../../utils/focusFlowHelpers';

interface FocusTunnelOverlayProps {
  session: FocusSessionController;
  tasks: FocusScheduleTask[];
  onSelectTaskId: (scheduleId: string | null) => void;
  onOpenWorkspaceShortcut: (target: 'studio' | 'teleprompter' | 'clipcut') => void;
  onOpenScheduleTab: () => void;
}

export const FocusTunnelOverlay: React.FC<FocusTunnelOverlayProps> = ({
  session,
  tasks,
  onSelectTaskId,
  onOpenWorkspaceShortcut,
  onOpenScheduleTab,
}) => {
  const [showOtherTasks, setShowOtherTasks] = useState<boolean>(false);
  const { formattedTime, progressPct } = useFocusClockDisplay(session);

  const isRunning = session.phase === 'running';
  const isPaused = session.phase === 'break';
  const isResting = session.phase === 'resting';
  const isCompleted = session.phase === 'completed';
  const isSessionActive = isRunning || isPaused;

  useEffect(() => {
    if (!session.isTunnelModeOpen) {
      setShowOtherTasks(false);
    }
  }, [session.isTunnelModeOpen]);

  useEffect(() => {
    if (!session.isTunnelModeOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        session.closeTunnelMode();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [session.isTunnelModeOpen, session.closeTunnelMode]);

  const otherPendingTasks = tasks.filter(
    (t) => t.kanban_status !== 'done' && t.schedule_id !== session.selectedTask?.schedule_id
  );

  const categoryMeta = session.selectedTask
    ? FOCUS_CATEGORY_META[session.selectedTask.task_category] ||
      FOCUS_CATEGORY_META.produksi_batch
    : null;

  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progressPct / 100) * circumference;

  const ringColor = isCompleted
    ? '#10B981'
    : isResting
    ? '#0D9488'
    : isPaused
    ? '#F59E0B'
    : '#1677FF';

  const dndIsNative = session.dndStatus.supported;
  const dndReadyActive = dndIsNative ? session.dndStatus.active : session.dndConfirmed;

  return (
    <>
      {/* 1. Single-Task Tunnel Mode Overlay */}
      {session.isTunnelModeOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mode Fokus Satu Tugas"
            data-testid="focusflow-tunnel-overlay"
            className="fixed inset-0 z-[85] bg-[#F5F8FD] dark:bg-[#090D16] flex flex-col justify-between overflow-y-auto"
          >
            {/* Minimal Top Controls */}
            <div className="px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-2 max-w-2xl w-full mx-auto">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#1677FF] dark:text-sky-400">
                  <Target className="w-4 h-4 shrink-0" />
                  <span>Satu Tugas</span>
                </span>
                {session.isMicroSession && !isCompleted && (
                  <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                    <Zap className="w-3 h-3 shrink-0" />
                    5 Menit
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* DND Toggle / Permission Shortcut */}
                <button
                  type="button"
                  onClick={() => {
                    if (dndIsNative) {
                      if (!session.dndStatus.permissionGranted) {
                        session.requestDndPermission();
                      } else {
                        session.applyDndState(!session.dndStatus.active, true);
                      }
                    } else {
                      session.setDndConfirmed(!session.dndConfirmed);
                    }
                  }}
                  className={`h-9 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                    dndReadyActive
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-[#1677FF]'
                  }`}
                  title={
                    dndIsNative
                      ? session.dndStatus.permissionGranted
                        ? 'Ubah status Jangan Ganggu Android'
                        : 'Berikan izin Jangan Ganggu Android'
                      : 'Tandai bahwa notifikasi HP sudah disenyapkan'
                  }
                >
                  <BellOff className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">
                    {dndIsNative
                      ? session.dndStatus.permissionGranted
                        ? dndReadyActive
                          ? 'DND Aktif'
                          : 'DND Mati'
                        : 'Izin DND'
                      : dndReadyActive
                      ? 'Hening OK'
                      : 'Mode Hening'}
                  </span>
                </button>

                {/* Floating Window Button */}
                {session.isFloatingSupported && (
                  <button
                    type="button"
                    onClick={() => void session.toggleWebFloatingWindow()}
                    className={`h-9 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                      session.isWebPipOpen
                        ? 'bg-blue-50 dark:bg-sky-950/50 border-[#1677FF] text-[#1677FF] dark:text-sky-300'
                        : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:border-[#1677FF]'
                    }`}
                    title="Tampilkan kontrol fokus melayang di atas aplikasi lain"
                  >
                    <PictureInPicture2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Melayang</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="focusflow-tunnel-minimize-btn"
                  onClick={session.closeTunnelMode}
                  className="h-9 px-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-bold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
                  title="Tutup tampilan fokus (timer tetap berjalan)"
                >
                  <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Kecilkan</span>
                </button>
              </div>
            </div>

            {/* Single-Task Centerpiece */}
            <div className="flex-1 flex flex-col items-center justify-center px-5 py-4 max-w-lg w-full mx-auto text-center">
              {categoryMeta && (
                <span className="text-xs font-bold text-[#1677FF] dark:text-sky-400 tracking-wide mb-2">
                  {categoryMeta.label}
                  {session.selectedTask?.time_block ? ` · ${session.selectedTask.time_block}` : ''}
                </span>
              )}

              <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F1E45] dark:text-white leading-snug tracking-tight max-w-md">
                {session.selectedTask?.product_title || 'Sesi Fokus Produksi Affiliate'}
              </h2>

              <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-400 mt-2 max-w-sm leading-relaxed">
                {session.isMicroSession
                  ? `Langkah 5 menit: ${session.activeMicroAction.fiveMinStep}`
                  : session.activeMicroAction.shortGoal}
              </p>

              {/* Dominant Timer Ring */}
              <div className="relative w-52 h-52 sm:w-56 sm:h-56 my-6 flex items-center justify-center">
                <svg className="w-full h-full" viewBox="0 0 216 216" aria-hidden="true">
                  <g transform="rotate(-90 108 108)">
                    <circle
                      cx={108}
                      cy={108}
                      r={radius}
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth="8"
                      className="dark:stroke-zinc-800"
                    />
                    <circle
                      cx={108}
                      cy={108}
                      r={radius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      className="transition-[stroke-dashoffset,stroke] duration-500 ease-out"
                    />
                  </g>
                </svg>

                <div className="absolute inset-0 flex flex-col items-center justify-center px-4">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-zinc-500 mb-1">
                    {isCompleted
                      ? session.microCompletedPromptOpen
                        ? '5 Menit Tercapai'
                        : 'Sesi Selesai'
                      : isResting
                      ? 'Istirahat'
                      : isPaused
                      ? 'Dijeda'
                      : isRunning
                      ? 'Sedang Fokus'
                      : 'Siap Mulai'}
                  </span>
                  <span
                    data-testid="focusflow-tunnel-timer"
                    className="text-4xl sm:text-5xl font-extrabold font-mono tabular-nums tracking-tight text-[#0F1E45] dark:text-white leading-none"
                  >
                    {formattedTime}
                  </span>
                </div>
              </div>

              {/* Contextual Workspace Shortcut */}
              {!isCompleted && !isResting && (
                <button
                  type="button"
                  onClick={() => {
                    session.closeTunnelMode();
                    onOpenWorkspaceShortcut(session.activeMicroAction.shortcutTarget);
                  }}
                  className="mb-5 h-10 px-4 rounded-xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-700 hover:border-[#1677FF] text-xs font-bold text-[#0F1E45] dark:text-zinc-100 inline-flex items-center gap-1.5 shadow-2xs cursor-pointer transition-colors"
                >
                  <span>{session.activeMicroAction.shortcutLabel}</span>
                  <ArrowUpRight className="w-4 h-4 text-[#1677FF] shrink-0" />
                </button>
              )}

              {/* Primary Action Controls */}
              {session.microCompletedPromptOpen ? (
                <div className="w-full space-y-2.5 bg-white dark:bg-[#141A29] border border-emerald-200 dark:border-emerald-800/70 rounded-2xl p-4 shadow-sm">
                  <p className="text-sm font-bold text-[#0F1E45] dark:text-white">
                    Bagus! Anda sudah berhasil mulai.
                  </p>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Selagi momentumnya masih hangat, mau lanjut ke sesi penuh atau cukup dulu?
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      data-testid="focusflow-micro-continue-btn"
                      onClick={() => void session.continueFromMicroSession(20)}
                      className="h-11 px-4 rounded-xl bg-[#1677FF] hover:bg-[#1262D6] text-white text-xs font-extrabold cursor-pointer shadow-sm transition-colors"
                    >
                      Lanjut 20 Menit
                    </button>
                    <button
                      type="button"
                      data-testid="focusflow-micro-finish-btn"
                      onClick={session.finishMicroSessionAsDone}
                      className="h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      Selesai untuk Sekarang
                    </button>
                  </div>
                </div>
              ) : isCompleted ? (
                <div className="w-full grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => session.startRestSession(5)}
                    className="h-11 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Coffee className="w-4 h-4 shrink-0" />
                    <span>Istirahat 5 Menit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      session.resetSession();
                      session.closeTunnelMode();
                    }}
                    className="h-11 px-4 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Selesai & Tutup</span>
                  </button>
                </div>
              ) : isResting ? (
                <button
                  type="button"
                  onClick={session.interruptSession}
                  className="w-full h-11 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Play className="w-4 h-4 fill-current shrink-0" />
                  <span>Lewati Istirahat & Siap Fokus</span>
                </button>
              ) : isSessionActive ? (
                <div className="w-full space-y-2.5">
                  <button
                    type="button"
                    onClick={session.toggleBreak}
                    className={`w-full h-12 px-5 rounded-2xl text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors ${
                      isPaused
                        ? 'bg-amber-500 hover:bg-amber-600'
                        : 'bg-[#1677FF] hover:bg-[#1262D6]'
                    }`}
                  >
                    {isPaused ? (
                      <>
                        <Play className="w-4 h-4 fill-current shrink-0" />
                        <span>Lanjutkan Fokus</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-4 h-4 fill-current shrink-0" />
                        <span>Jeda Sebentar</span>
                      </>
                    )}
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={session.completeSession}
                      className="h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Tandai Selesai</span>
                    </button>
                    <button
                      type="button"
                      onClick={session.interruptSession}
                      className="h-10 px-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 hover:border-rose-300 text-slate-600 dark:text-zinc-300 hover:text-rose-600 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                      <span>Hentikan</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void session.startSession(false)}
                    className="h-12 px-4 rounded-2xl bg-[#1677FF] hover:bg-[#1262D6] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span>Mulai {session.durationMin} mnt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void session.startMicroSession()}
                    className="h-12 px-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300/80 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-amber-100 transition-colors"
                  >
                    <Zap className="w-4 h-4 shrink-0" />
                    <span>Malas? 5 Menit</span>
                  </button>
                </div>
              )}

              {session.distractionCount > 0 && isSessionActive && (
                <p className="mt-4 text-xs font-semibold text-amber-700 dark:text-amber-400 inline-flex items-center gap-1.5 tabular-nums">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{session.distractionCount}x keluar dari KataKlip pada sesi ini</span>
                </p>
              )}
            </div>

            {/* Bottom Intentional Peek Toggle (Other tasks stay hidden by default) */}
            <div className="px-4 sm:px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 max-w-lg w-full mx-auto">
              <button
                type="button"
                onClick={() => setShowOtherTasks((prev) => !prev)}
                className="w-full py-2 text-xs font-semibold text-slate-400 dark:text-zinc-500 hover:text-slate-600 dark:hover:text-zinc-300 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {showOtherTasks
                    ? 'Sembunyikan tugas lain'
                    : `Lihat tugas lain (${otherPendingTasks.length})`}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    showOtherTasks ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showOtherTasks && (
                <div className="mt-2 bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-800 rounded-2xl p-2.5 space-y-1.5 max-h-48 overflow-y-auto">
                  {otherPendingTasks.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-zinc-400 text-center py-2">
                      Tidak ada tugas tertunda lainnya hari ini.
                    </p>
                  ) : (
                    otherPendingTasks.map((t) => (
                      <button
                        key={t.schedule_id}
                        type="button"
                        onClick={() => {
                          onSelectTaskId(t.schedule_id);
                          setShowOtherTasks(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-zinc-900 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                      >
                        <span className="text-xs font-semibold text-[#0F1E45] dark:text-zinc-100 truncate">
                          {t.product_title}
                        </span>
                        <span className="text-[11px] font-medium text-slate-400 shrink-0 tabular-nums">
                          {t.time_block}
                        </span>
                      </button>
                    ))
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      session.closeTunnelMode();
                      onOpenScheduleTab();
                    }}
                    className="w-full py-1.5 text-center text-[11px] font-bold text-[#1677FF] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Buka Semua Jadwal
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* 2. One-Tap Recovery Card (fires after user returns from distraction) */}
      {session.isRecoveryPromptOpen &&
        !session.isTunnelModeOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-label="Kembali Fokus"
            data-testid="focusflow-recovery-card"
            className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[360px] z-[88] bg-white dark:bg-[#141A29] border border-blue-200 dark:border-sky-800 rounded-2xl shadow-2xl p-4 space-y-3 animate-in slide-in-from-bottom-4 duration-150"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Anda sempat keluar ({session.distractionCount}x)</span>
                </p>
                <p className="text-sm font-extrabold text-[#0F1E45] dark:text-white mt-0.5 truncate">
                  {session.selectedTask?.product_title || 'Lanjutkan Sesi Fokus'}
                </p>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                  Sisa waktu {formattedTime} · ketuk sekali untuk lanjut & aktifkan hening
                </p>
              </div>
              <button
                type="button"
                onClick={session.dismissRecoveryPrompt}
                aria-label="Tutup pengingat kembali fokus"
                className="w-7 h-7 rounded-full hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-400 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                data-testid="focusflow-recovery-primary-btn"
                onClick={() => void session.recoverFocusNow()}
                className="w-full h-10 px-4 rounded-xl bg-[#1677FF] hover:bg-[#1262D6] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors"
              >
                <Target className="w-4 h-4 shrink-0" />
                <span>Kembali Fokus Sekarang</span>
              </button>
              <button
                type="button"
                onClick={() => void session.recoverFocusNow({ useFiveMinReset: true })}
                className="w-full h-9 px-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Zap className="w-3.5 h-3.5 shrink-0" />
                <span>Buyar? Ulang 5 Menit Dulu</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
