/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BellRing,
  Check,
  CheckCircle2,
  Coffee,
  ListTodo,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  Settings,
  Square,
  Target,
  Timer,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type {
  FocusAudioPreferences,
  FocusFlowTabId,
  FocusScheduleTask,
} from '../../types/focusFlow';
import {
  useFocusClockDisplay,
  type FocusSessionController,
} from '../../hooks/useFocusSessionController';

interface HeaderFocusTimerProps {
  session: FocusSessionController;
  tasks?: FocusScheduleTask[];
  onSelectTaskId?: (scheduleId: string | null) => void;
  todayDoneCount: number;
  todayTotalCount: number;
  audioPrefs?: FocusAudioPreferences;
  onUpdateAudioPrefs?: (prefs: FocusAudioPreferences) => void;
  activeProcessLabel?: string | null;
  onOpenSettings: (tab?: FocusFlowTabId) => void;
  onPopoverToggle?: (open: boolean) => void;
  closeSignal?: number;
}

const QUICK_POPOVER_DURATIONS = [15, 25, 50] as const;

export const HeaderFocusTimer: React.FC<HeaderFocusTimerProps> = ({
  session,
  tasks = [],
  onSelectTaskId,
  todayDoneCount,
  todayTotalCount,
  audioPrefs,
  onUpdateAudioPrefs,
  activeProcessLabel = null,
  onOpenSettings,
  onPopoverToggle,
  closeSignal = 0,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false
  );
  const [sheetDragY, setSheetDragY] = useState<number>(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState<boolean>(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartYRef = useRef<number | null>(null);

  const { formattedTime, progressPct } = useFocusClockDisplay(session);

  const isRunning = session.phase === 'running';
  const isPaused = session.phase === 'break';
  const isResting = session.phase === 'resting';
  const isCompleted = session.phase === 'completed';
  const isIdle = session.phase === 'idle';
  const isSessionActive = isRunning || isPaused;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const syncViewport = () => setIsMobileViewport(mq.matches);
    syncViewport();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', syncViewport);
      return () => mq.removeEventListener('change', syncViewport);
    }
    mq.addListener(syncViewport);
    return () => mq.removeListener(syncViewport);
  }, []);

  // Close timer popover if parent triggers closeSignal (e.g. account menu opened)
  useEffect(() => {
    if (closeSignal > 0) {
      setIsOpen(false);
    }
  }, [closeSignal]);

  useEffect(() => {
    onPopoverToggle?.(isOpen);
  }, [isOpen, onPopoverToggle]);

  // Reset swipe drag offset whenever closed
  useEffect(() => {
    if (!isOpen) {
      setSheetDragY(0);
      setIsDraggingSheet(false);
      dragStartYRef.current = null;
    }
  }, [isOpen]);

  // Lock background scroll while Mobile Bottom Sheet is open
  useEffect(() => {
    if (!isOpen || !isMobileViewport || typeof document === 'undefined') return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, isMobileViewport]);

  // Close popover on outside click (desktop) / Escape without stopping timer
  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (isMobileViewport) return;
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (!isMobileViewport) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('touchstart', handleOutside);
    }
    window.addEventListener('keydown', handleKey);
    return () => {
      if (!isMobileViewport) {
        document.removeEventListener('mousedown', handleOutside);
        document.removeEventListener('touchstart', handleOutside);
      }
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, isMobileViewport]);

  const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    dragStartYRef.current = e.touches[0].clientY;
    setIsDraggingSheet(true);
  };

  const handleSheetTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const deltaY = e.touches[0].clientY - dragStartYRef.current;
    if (deltaY > 0) {
      setSheetDragY(Math.min(deltaY, 220));
    } else {
      setSheetDragY(0);
    }
  };

  const handleSheetTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    dragStartYRef.current = null;
    setIsDraggingSheet(false);
    if (sheetDragY > 56) {
      setIsOpen(false);
    } else {
      setSheetDragY(0);
    }
  };

  // Mini progress circle in header icon
  const miniRadius = 8.5;
  const miniCirc = 2 * Math.PI * miniRadius;
  const miniOffset = miniCirc - (progressPct / 100) * miniCirc;

  // Large progress ring in popover
  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progressPct / 100) * circumference;
  const progressDeg = (progressPct / 100) * 360;

  const ringColor = isCompleted
    ? '#10B981'
    : isResting
    ? '#0D9488'
    : isPaused
    ? '#F59E0B'
    : '#1677FF';

  const statusTextClass = isCompleted
    ? 'text-emerald-600 dark:text-emerald-400'
    : isResting
    ? 'text-teal-600 dark:text-teal-400'
    : isPaused
    ? 'text-amber-600 dark:text-amber-400'
    : isRunning
    ? 'text-[#1677FF] dark:text-sky-400'
    : 'text-slate-400 dark:text-zinc-500';

  const statusLabel = isRunning
    ? 'Fokus Aktif'
    : isPaused
    ? 'Dijeda'
    : isResting
    ? 'Istirahat'
    : isCompleted
    ? 'Selesai'
    : 'Siap Fokus';

  const handlePrimaryPlayPause = () => {
    if (isSessionActive) {
      session.toggleBreak();
    } else if (isResting) {
      session.interruptSession();
    } else {
      void session.startSession(false);
    }
  };

  const taskScheduleDuration = session.selectedTask?.focus_duration_minutes
    ? Math.max(5, Math.min(180, Math.round(session.selectedTask.focus_duration_minutes)))
    : null;

  const showTaskDurationShortcut =
    Boolean(taskScheduleDuration) &&
    !QUICK_POPOVER_DURATIONS.includes(taskScheduleDuration as 15 | 25 | 50);

  const pendingOrAllTasks = tasks.filter((t) => t.kanban_status !== 'done');
  const selectableTasks = pendingOrAllTasks.length > 0 ? pendingOrAllTasks : tasks;

  const panelBody = (
    <>
      {/* Top Bar: Inline Task Switcher & Close */}
      <div className="flex items-center justify-between gap-2 mb-3">
        {onSelectTaskId && selectableTasks.length > 0 ? (
          <select
            value={session.selectedTask?.schedule_id || ''}
            onChange={(e) => onSelectTaskId(e.target.value || null)}
            disabled={isSessionActive || isResting}
            aria-label="Pilih aktivitas fokus"
            className="flex-1 min-w-0 h-9 px-2.5 rounded-xl border border-slate-200/90 dark:border-zinc-700 bg-slate-50/85 dark:bg-zinc-900 text-xs font-semibold text-[#0F1E45] dark:text-zinc-100 truncate focus:outline-none focus:border-[#1677FF] disabled:opacity-75"
          >
            {selectableTasks.map((t) => (
              <option key={t.schedule_id} value={t.schedule_id}>
                {t.product_title} ({t.time_block})
              </option>
            ))}
          </select>
        ) : (
          <span className="text-xs font-bold text-slate-600 dark:text-zinc-300 truncate flex-1">
            {session.selectedTask?.product_title || 'Timer Fokus KataKlip'}
          </span>
        )}

        <button
          type="button"
          data-testid="focusflow-popover-close-btn"
          onClick={() => setIsOpen(false)}
          aria-label="Tutup panel timer"
          className="w-9 h-9 sm:w-8 sm:h-8 rounded-full bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-500 dark:text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Dominant Circular Progress Timer */}
      <div className="flex flex-col items-center">
        <div className="relative w-44 h-44 sm:w-48 sm:h-48 flex items-center justify-center">
          <svg
            className="w-full h-full"
            viewBox="0 0 184 184"
            aria-hidden="true"
          >
            <g transform="rotate(-90 92 92)">
              <circle
                cx={92}
                cy={92}
                r={radius}
                fill="none"
                stroke="#EEF2F7"
                strokeWidth="6"
                className="dark:stroke-zinc-800"
              />
              <circle
                cx={92}
                cy={92}
                r={radius}
                fill="none"
                stroke={ringColor}
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset,stroke] duration-500 ease-out"
              />
            </g>

            {/* Synchronized rotating head dot locked to arc progress angle */}
            {progressPct > 0 && (
              <g
                style={{
                  transform: `rotate(${progressDeg}deg)`,
                  transformOrigin: '92px 92px',
                  transition: 'transform 500ms ease-out',
                }}
              >
                <circle
                  cx={92}
                  cy={92 - radius}
                  r="5"
                  fill="#FFFFFF"
                  stroke={ringColor}
                  strokeWidth="2.5"
                />
              </g>
            )}
          </svg>

          {/* Center: Status, Big MM:SS & Primary Action */}
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-5">
            <span
              className={`text-[10px] font-extrabold uppercase tracking-wider mb-1 ${statusTextClass}`}
            >
              {statusLabel}
            </span>

            <span className="text-3xl sm:text-[34px] font-extrabold font-mono tabular-nums tracking-tight text-[#0F1E45] dark:text-white leading-none">
              {formattedTime}
            </span>

            {isCompleted ? (
              <button
                type="button"
                data-testid="focusflow-companion-start-btn"
                onClick={handlePrimaryPlayPause}
                aria-label="Ulangi sesi fokus"
                title="Ulangi sesi fokus"
                className="mt-3 w-12 h-12 rounded-full flex items-center justify-center bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-md shadow-emerald-600/25 active:scale-[0.95] transition-all"
              >
                <RotateCcw className="w-5 h-5" />
              </button>
            ) : isResting ? (
              <button
                type="button"
                data-testid="focusflow-companion-start-btn"
                onClick={handlePrimaryPlayPause}
                aria-label="Lewati istirahat"
                title="Lewati istirahat"
                className="mt-3 w-12 h-12 rounded-full flex items-center justify-center bg-teal-600 hover:bg-teal-700 text-white cursor-pointer shadow-md shadow-teal-600/25 active:scale-[0.95] transition-all"
              >
                <Coffee className="w-5 h-5" />
              </button>
            ) : (
              <button
                type="button"
                data-testid="focusflow-companion-start-btn"
                onClick={handlePrimaryPlayPause}
                aria-label={
                  isRunning
                    ? 'Jeda timer'
                    : isPaused
                    ? 'Lanjutkan timer'
                    : 'Mulai timer'
                }
                title={
                  isRunning
                    ? 'Jeda timer'
                    : isPaused
                    ? 'Lanjutkan timer'
                    : 'Mulai timer'
                }
                className={`mt-3 w-12 h-12 rounded-full flex items-center justify-center text-white cursor-pointer shadow-md active:scale-[0.95] transition-all ${
                  isPaused
                    ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/25'
                    : 'bg-[#1677FF] hover:bg-[#1262D6] shadow-[#1677FF]/30'
                }`}
              >
                {isRunning ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Inline Quick Duration Switcher + 5-Min Anti-Procrastination Micro-Start */}
        {isIdle && (
          <div className="mt-3 w-full space-y-2">
            <button
              type="button"
              data-testid="focusflow-micro-start-btn"
              onClick={() => {
                setIsOpen(false);
                void session.startMicroSession();
              }}
              className="w-full h-9 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/45 dark:hover:bg-amber-900/50 border border-amber-200/90 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span>Malas? Mulai 5 Menit Dulu</span>
            </button>

            <div
              role="group"
              aria-label="Pilih cepat durasi fokus"
              className="flex items-center justify-center gap-1.5 flex-wrap"
            >
              {QUICK_POPOVER_DURATIONS.map((mins) => {
                const active = session.durationMin === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => session.setDurationMin(mins)}
                    className={`h-8 px-3 rounded-xl text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1677FF] text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-zinc-800/90 text-slate-600 dark:text-zinc-300 hover:bg-slate-200/80 dark:hover:bg-zinc-700'
                    }`}
                  >
                    {mins} mnt
                  </button>
                );
              })}

              {showTaskDurationShortcut && taskScheduleDuration && (
                <button
                  type="button"
                  onClick={() => session.setDurationMin(taskScheduleDuration)}
                  title="Gunakan durasi sesuai blok jadwal"
                  className={`h-8 px-2.5 rounded-xl text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                    session.durationMin === taskScheduleDuration
                      ? 'bg-[#0F1E45] dark:bg-sky-500 text-white shadow-xs'
                      : 'bg-blue-50 dark:bg-sky-950/50 text-[#1677FF] dark:text-sky-300 hover:bg-blue-100'
                  }`}
                >
                  Jadwal {taskScheduleDuration}m
                </button>
              )}
            </div>
          </div>
        )}

        {/* Active Focus Complete / Stop + 1-Tap Return to Tunnel Mode & Floating Window */}
        {isSessionActive && (
          <div className="mt-3 w-full space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="focusflow-companion-complete-btn"
                onClick={session.completeSession}
                className="h-10 sm:h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Selesai</span>
              </button>

              <button
                type="button"
                onClick={session.interruptSession}
                className="h-10 sm:h-9 px-3 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-600 dark:text-zinc-300 hover:text-rose-600 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                <span>Hentikan</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="focusflow-open-tunnel-btn"
                onClick={() => {
                  setIsOpen(false);
                  void session.recoverFocusNow();
                }}
                className="flex-1 h-9 px-3 rounded-xl bg-blue-50 dark:bg-sky-950/45 hover:bg-blue-100 text-[#1677FF] dark:text-sky-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Target className="w-3.5 h-3.5 shrink-0" />
                <span>Kembali Fokus</span>
              </button>

              {session.isFloatingSupported && (
                <button
                  type="button"
                  onClick={() => void session.toggleWebFloatingWindow()}
                  aria-label="Buka jendela fokus melayang"
                  title="Tampilkan kontrol fokus melayang di atas aplikasi lain"
                  className="h-9 px-2.5 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-blue-50 text-slate-600 dark:text-zinc-300 hover:text-[#1677FF] inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Resting Action */}
        {isResting && (
          <div className="mt-3 w-full">
            <button
              type="button"
              onClick={session.interruptSession}
              className="w-full h-10 sm:h-9 px-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 text-teal-700 dark:text-teal-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <span>Lewati Istirahat & Siap Fokus</span>
            </button>
          </div>
        )}

        {/* Completed Actions: Start 5m Break or Reset */}
        {isCompleted && (
          <div className="mt-3 w-full grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => session.startRestSession(5)}
              className="h-10 sm:h-9 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Coffee className="w-3.5 h-3.5 shrink-0" />
              <span>Istirahat 5m</span>
            </button>

            <button
              type="button"
              onClick={session.resetSession}
              className="h-10 sm:h-9 px-3 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 text-slate-700 dark:text-zinc-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Reset</span>
            </button>
          </div>
        )}
      </div>

      {/* Quick Tick & Upload/Render Monitor Controls */}
      {(audioPrefs && onUpdateAudioPrefs) || activeProcessLabel ? (
        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-zinc-800 space-y-2">
          {audioPrefs && onUpdateAudioPrefs && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                data-testid="focusflow-popover-tick-toggle"
                onClick={() =>
                  onUpdateAudioPrefs({
                    ...audioPrefs,
                    enabled: audioPrefs.tickEnabled === false ? true : audioPrefs.enabled,
                    tickEnabled: audioPrefs.tickEnabled === false,
                  })
                }
                className="inline-flex items-center gap-1.5 text-slate-600 dark:text-zinc-300 hover:text-[#1677FF] font-semibold cursor-pointer transition-colors"
              >
                {audioPrefs.enabled && audioPrefs.tickEnabled !== false ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#1677FF] shrink-0" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
                <span>Detik Jam</span>
                <span
                  className={`font-bold ${
                    audioPrefs.enabled && audioPrefs.tickEnabled !== false
                      ? 'text-[#1677FF] dark:text-sky-400'
                      : 'text-slate-400 dark:text-zinc-500'
                  }`}
                >
                  {audioPrefs.enabled && audioPrefs.tickEnabled !== false ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                data-testid="focusflow-popover-process-alert-toggle"
                onClick={() =>
                  onUpdateAudioPrefs({
                    ...audioPrefs,
                    enabled:
                      audioPrefs.processCompletionToneEnabled === false
                        ? true
                        : audioPrefs.enabled,
                    processCompletionToneEnabled:
                      audioPrefs.processCompletionToneEnabled === false,
                  })
                }
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 hover:text-[#1677FF] cursor-pointer transition-colors"
                title="Bunyi saat upload atau render selesai"
              >
                <BellRing
                  className={`w-3.5 h-3.5 shrink-0 ${
                    audioPrefs.enabled && audioPrefs.processCompletionToneEnabled !== false
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400 dark:text-zinc-500'
                  }`}
                />
                <span>
                  {audioPrefs.enabled && audioPrefs.processCompletionToneEnabled !== false
                    ? 'Alert Aktif'
                    : 'Alert Mati'}
                </span>
              </button>
            </div>
          )}

          {activeProcessLabel && (
            <p className="text-[11px] font-medium text-[#1677FF] dark:text-sky-400 truncate">
              Memantau: {activeProcessLabel}
            </p>
          )}
        </div>
      ) : null}

      {/* Footer Bar: Schedule Shortcut | Today Progress or Empty CTA | Settings */}
      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setIsOpen(false);
            onOpenSettings('schedule');
          }}
          title="Buka Jadwal FlowFocus"
          aria-label="Buka Jadwal FlowFocus"
          className="h-10 sm:h-9 px-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:text-[#1677FF] inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer transition-colors shrink-0"
        >
          <ListTodo className="w-4 h-4 shrink-0" />
          <span>Jadwal</span>
        </button>

        {todayTotalCount === 0 ? (
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              onOpenSettings('schedule');
            }}
            className="text-xs font-semibold text-[#1677FF] dark:text-sky-400 hover:underline cursor-pointer truncate"
          >
            Buat jadwal
          </button>
        ) : (
          <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
            Hari ini{' '}
            <span className="font-bold text-[#1677FF] dark:text-sky-400">
              {todayDoneCount}/{todayTotalCount}
            </span>
          </span>
        )}

        <button
          type="button"
          data-testid="focusflow-center-menu-trigger"
          onClick={() => {
            setIsOpen(false);
            onOpenSettings('vault');
          }}
          title="Buka Pengaturan FlowFocus"
          aria-label="Buka Pengaturan FlowFocus"
          className="inline-flex items-center gap-1.5 h-10 sm:h-9 px-3 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-blue-50 dark:hover:bg-sky-950/50 text-slate-700 dark:text-zinc-200 hover:text-[#1677FF] text-xs font-bold cursor-pointer transition-colors shrink-0"
        >
          <Settings className="w-3.5 h-3.5 shrink-0" />
          <span>Setelan</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="relative" ref={containerRef}>
      {/* Compact Header Timer Button */}
      <button
        type="button"
        data-testid="focusflow-header-timer-btn"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-label={
          isIdle
            ? `Buka FlowFocus (${session.durationMin} menit)`
            : `Timer FlowFocus ${formattedTime}`
        }
        title={
          session.selectedTask
            ? `FlowFocus · ${session.selectedTask.product_title}`
            : 'Buka timer FlowFocus'
        }
        className={`interactive-btn inline-flex items-center gap-1.5 h-9 px-2.5 rounded-full border cursor-pointer transition-all select-none shrink-0 ${
          isRunning
            ? 'bg-blue-50/95 dark:bg-sky-950/60 border-[#1677FF]/60 text-[#1677FF] dark:text-sky-300 shadow-xs'
            : isPaused
            ? 'bg-amber-50/95 dark:bg-amber-950/50 border-amber-400/70 text-amber-700 dark:text-amber-300 shadow-xs'
            : isResting
            ? 'bg-teal-50/95 dark:bg-teal-950/50 border-teal-400/70 text-teal-700 dark:text-teal-300 shadow-xs'
            : isCompleted
            ? 'bg-emerald-50/95 dark:bg-emerald-950/50 border-emerald-400/70 text-emerald-700 dark:text-emerald-300 shadow-xs'
            : isOpen
            ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-400/70 text-[#0F1E45] dark:text-white shadow-xs'
            : 'bg-white/95 dark:bg-zinc-900/80 hover:bg-slate-50 dark:hover:bg-zinc-800 border-slate-200/90 dark:border-zinc-700/80 text-[#0F1E45] dark:text-zinc-100 shadow-2xs'
        }`}
      >
        {/* Clean status icon or live progress ring */}
        {isIdle ? (
          <Timer className="w-4 h-4 text-[#1677FF] dark:text-sky-400 shrink-0" />
        ) : (
          <span className="relative w-5 h-5 flex items-center justify-center shrink-0">
            <svg
              className="w-full h-full -rotate-90"
              viewBox="0 0 22 22"
              aria-hidden="true"
            >
              <circle
                cx="11"
                cy="11"
                r={miniRadius}
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.18"
                strokeWidth="2.2"
              />
              {progressPct > 0 && (
                <circle
                  cx="11"
                  cy="11"
                  r={miniRadius}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeDasharray={miniCirc}
                  strokeDashoffset={miniOffset}
                />
              )}
            </svg>
            {isPaused ? (
              <Pause className="w-2.5 h-2.5 absolute fill-current" />
            ) : isResting ? (
              <Coffee className="w-2.5 h-2.5 absolute" />
            ) : isCompleted ? (
              <Check className="w-2.5 h-2.5 absolute stroke-[2.8]" />
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-[#1677FF] dark:bg-sky-300 absolute" />
            )}
          </span>
        )}

        {/* Text: concise "Fokus" on mobile idle; "Fokus · 25m" on desktop idle; live MM:SS when active */}
        <span
          data-testid="focusflow-companion-timer"
          className={`text-xs font-extrabold tracking-tight whitespace-nowrap ${
            isIdle ? '' : 'font-mono tabular-nums'
          }`}
        >
          {isIdle ? (
            <>
              <span>Fokus</span>
              <span className="hidden sm:inline text-slate-400 dark:text-zinc-400 font-semibold ml-1 tabular-nums">
                · {session.durationMin}m
              </span>
            </>
          ) : (
            formattedTime
          )}
        </span>

        {/* Active task title cue on larger screens */}
        {!isIdle && session.selectedTask && (
          <span className="hidden md:inline max-w-[96px] truncate text-[11px] font-semibold opacity-80 border-l border-current/20 pl-1.5">
            {session.selectedTask.product_title}
          </span>
        )}
      </button>

      {/* Desktop Dropdown Popover (>= 640px) */}
      {isOpen && !isMobileViewport && (
        <div
          role="dialog"
          aria-label="Panel Timer FlowFocus"
          data-testid="focusflow-timer-popover"
          className="absolute right-0 top-full mt-2.5 w-[328px] bg-white dark:bg-[#141A29] rounded-2xl shadow-[0_18px_45px_-12px_rgba(15,30,69,0.28)] border border-slate-200/90 dark:border-zinc-700/80 p-4 z-50 animate-in fade-in zoom-in-95 duration-150"
        >
          <div
            aria-hidden="true"
            className="absolute -top-1.5 right-6 w-3 h-3 rotate-45 bg-white dark:bg-[#141A29] border-l border-t border-slate-200/90 dark:border-zinc-700/80"
          />
          {panelBody}
        </div>
      )}

      {/* Mobile / Android Native-Feel Bottom Sheet with Backdrop (< 640px) */}
      {isOpen &&
        isMobileViewport &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Panel Timer FlowFocus"
            data-testid="focusflow-timer-mobile-backdrop"
            className="fixed inset-0 z-[75] flex items-end justify-center bg-slate-950/45 backdrop-blur-[1px] animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsOpen(false);
              }
            }}
          >
            <div
              data-testid="focusflow-timer-popover"
              style={{
                transform: sheetDragY > 0 ? `translateY(${sheetDragY}px)` : undefined,
                transition: isDraggingSheet
                  ? 'none'
                  : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
                paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
              }}
              className="w-full max-w-md bg-white dark:bg-[#141A29] rounded-t-3xl border-t border-slate-200/90 dark:border-zinc-800 shadow-[0_-14px_42px_-10px_rgba(15,30,69,0.3)] px-4 pt-1 overflow-hidden animate-in slide-in-from-bottom-4 duration-150"
            >
              {/* Swipe-Down Handle */}
              <div
                onTouchStart={handleSheetTouchStart}
                onTouchMove={handleSheetTouchMove}
                onTouchEnd={handleSheetTouchEnd}
                onTouchCancel={handleSheetTouchEnd}
                className="pt-2 pb-2.5 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
                aria-hidden="true"
              >
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
              </div>

              {panelBody}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
