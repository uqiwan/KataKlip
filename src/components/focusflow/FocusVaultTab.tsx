/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coffee,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RotateCcw,
  Square,
  Target,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type {
  FocusAudioPreferences,
  FocusScheduleTask,
} from '../../types/focusFlow';
import {
  useFocusClockDisplay,
  type FocusSessionController,
} from '../../hooks/useFocusSessionController';
import {
  type FocusAudioToneType,
  playFocusAudioProtocol,
} from '../../utils/focusAudioProtocol';
import { FOCUS_CATEGORY_META } from '../../utils/focusFlowHelpers';

interface FocusVaultTabProps {
  tasks: FocusScheduleTask[];
  activeTaskId: string | null;
  onSelectTaskId: (id: string | null) => void;
  session: FocusSessionController;
  audioPrefs: FocusAudioPreferences;
  onUpdateAudioPrefs: (prefs: FocusAudioPreferences) => void;
}

const DURATION_PRESETS = [
  { minutes: 15, label: 'Sprint', sub: '15 mnt' },
  { minutes: 25, label: 'Pomodoro', sub: '25 mnt' },
  { minutes: 50, label: 'Deep Block', sub: '50 mnt' },
];

interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
  disabled?: boolean;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={onChange}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1677FF] disabled:cursor-not-allowed ${
      checked
        ? 'bg-emerald-500 dark:bg-emerald-500'
        : 'bg-slate-200 dark:bg-zinc-700'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform duration-200 ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

export const FocusVaultTab: React.FC<FocusVaultTabProps> = ({
  tasks,
  onSelectTaskId,
  session,
  audioPrefs,
  onUpdateAudioPrefs,
}) => {
  const [showAdvancedFocus, setShowAdvancedFocus] = useState<boolean>(false);
  const [playingTone, setPlayingTone] = useState<FocusAudioToneType | null>(null);
  const toneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toneTimerRef.current !== null) {
        window.clearTimeout(toneTimerRef.current);
      }
    };
  }, []);

  const { formattedTime, progressPct } = useFocusClockDisplay(session);

  const {
    selectedTask,
    linkedScript,
    durationMin,
    setDurationMin,
    phase,
    distractionCount,
    dndConfirmed,
    setDndConfirmed,
    dndStatus,
    overlayGranted,
    disciplinePrefs,
    updateDisciplinePrefs,
    isFloatingSupported,
    isWebPipOpen,
    isAppFullscreen,
    startSession,
    startMicroSession,
    startRestSession,
    resetSession,
    toggleBreak,
    completeSession,
    interruptSession,
    toggleAppFullscreen,
    openTunnelMode,
    requestDndPermission,
    requestOverlayPermissionAction,
    toggleWebFloatingWindow,
  } = session;

  const isRunning = phase === 'running';
  const isPaused = phase === 'break';
  const isResting = phase === 'resting';
  const isCompleted = phase === 'completed';
  const isSessionActive = isRunning || isPaused;

  const handlePrimaryTimerAction = () => {
    if (isSessionActive) {
      toggleBreak();
    } else if (isResting) {
      interruptSession();
    } else {
      void startSession(false);
    }
  };

  const handleTestTone = (tone: FocusAudioToneType) => {
    playFocusAudioProtocol(tone, audioPrefs.volume);
    setPlayingTone(tone);
    if (toneTimerRef.current !== null) {
      window.clearTimeout(toneTimerRef.current);
    }
    toneTimerRef.current = window.setTimeout(() => {
      setPlayingTone(null);
      toneTimerRef.current = null;
    }, 1100);
  };

  const selectedCategoryMeta = selectedTask
    ? FOCUS_CATEGORY_META[selectedTask.task_category] ||
      FOCUS_CATEGORY_META.produksi_batch
    : null;

  const taskScheduleDuration = selectedTask?.focus_duration_minutes
    ? Math.max(5, Math.min(180, Math.round(selectedTask.focus_duration_minutes)))
    : null;

  const statusColorClass = isCompleted
    ? 'text-emerald-600 dark:text-emerald-400'
    : isResting
    ? 'text-teal-600 dark:text-teal-400'
    : isPaused
    ? 'text-amber-600 dark:text-amber-400'
    : isRunning
    ? 'text-[#1677FF] dark:text-sky-400'
    : 'text-slate-500 dark:text-zinc-400';

  const statusText = isRunning
    ? 'Fokus Berjalan'
    : isPaused
    ? 'Dijeda'
    : isResting
    ? 'Sedang Istirahat'
    : isCompleted
    ? 'Sesi Selesai'
    : 'Siap Fokus';

  const progressBarClass = isCompleted
    ? 'bg-emerald-500'
    : isResting
    ? 'bg-teal-500'
    : isPaused
    ? 'bg-amber-500'
    : 'bg-[#1677FF]';

  return (
    <div className="space-y-3.5 pb-1">
      {/* 1. Compact Active Timer Strip (No duplicate giant circle blocking settings) */}
      <section className="relative overflow-hidden bg-white dark:bg-[#141A29] rounded-2xl shadow-[0_4px_20px_-8px_rgba(15,30,69,0.09)] border border-slate-100 dark:border-zinc-800/80 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className={`block text-[11px] font-extrabold uppercase tracking-wider ${statusColorClass}`}>
              {statusText}
            </span>
            <span
              data-testid="focusvault-timer-display"
              className="block text-3xl sm:text-4xl font-extrabold font-mono tabular-nums tracking-tight text-[#0F1E45] dark:text-white leading-tight mt-0.5"
            >
              {formattedTime}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isSessionActive && (
              <>
                <button
                  type="button"
                  data-testid="focusvault-complete-btn"
                  onClick={completeSession}
                  title="Tandai sesi selesai"
                  className="h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="hidden min-[420px]:inline">Selesai</span>
                </button>
                <button
                  type="button"
                  onClick={interruptSession}
                  title="Hentikan sesi"
                  aria-label="Hentikan sesi"
                  className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-rose-50 dark:bg-zinc-800 dark:hover:bg-rose-950/40 text-slate-600 hover:text-rose-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              </>
            )}

            {isCompleted && (
              <>
                <button
                  type="button"
                  onClick={() => startRestSession(5)}
                  className="h-10 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Coffee className="w-4 h-4 shrink-0" />
                  <span>Istirahat 5m</span>
                </button>
                <button
                  type="button"
                  onClick={resetSession}
                  title="Reset timer"
                  aria-label="Reset timer"
                  className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 text-slate-700 dark:text-zinc-200 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              type="button"
              data-testid="focusvault-start-btn"
              onClick={handlePrimaryTimerAction}
              aria-label={
                isRunning
                  ? 'Jeda timer fokus'
                  : isPaused
                  ? 'Lanjutkan timer fokus'
                  : isResting
                  ? 'Lewati istirahat'
                  : 'Mulai timer fokus'
              }
              className={`w-11 h-11 rounded-full flex items-center justify-center text-white cursor-pointer shadow-sm active:scale-[0.96] transition-all ${
                isPaused
                  ? 'bg-amber-500 hover:bg-amber-600'
                  : isResting
                  ? 'bg-teal-600 hover:bg-teal-700'
                  : isCompleted
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-[#1677FF] hover:bg-[#1262D6]'
              }`}
            >
              {isRunning ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : isResting ? (
                <Coffee className="w-5 h-5" />
              ) : isCompleted ? (
                <RotateCcw className="w-5 h-5" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </button>
          </div>
        </div>

        {/* Quick 5-Min Anti-Procrastination Micro-Start */}
        {!isSessionActive && !isResting && (
          <button
            type="button"
            data-testid="focusvault-micro-start-btn"
            onClick={() => void startMicroSession()}
            className="w-full h-10 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/45 dark:hover:bg-amber-900/50 border border-amber-200/90 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Zap className="w-4 h-4 shrink-0" />
            <span>Malas Mulai? Coba Tugas Kecil 5 Menit</span>
          </button>
        )}

        {/* Duration Presets + Custom Duration Stepper + Schedule Sync */}
        <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-zinc-300">
              Durasi Sesi Fokus
            </span>
            {taskScheduleDuration && taskScheduleDuration !== durationMin && (
              <button
                type="button"
                disabled={isSessionActive || isResting}
                onClick={() => setDurationMin(taskScheduleDuration)}
                className="text-[11px] font-bold text-[#1677FF] dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed tabular-nums"
              >
                Sesuai jadwal ({taskScheduleDuration} mnt)
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Pilihan durasi fokus"
            className="grid grid-cols-3 gap-2"
          >
            {DURATION_PRESETS.map((preset) => {
              const active = durationMin === preset.minutes;
              return (
                <button
                  key={preset.minutes}
                  type="button"
                  disabled={isSessionActive || isResting}
                  onClick={() => setDurationMin(preset.minutes)}
                  className={`py-2 px-2 rounded-xl text-center transition-all cursor-pointer disabled:cursor-not-allowed ${
                    active
                      ? 'bg-[#1677FF] text-white shadow-xs'
                      : 'bg-slate-100/90 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800 disabled:opacity-50'
                  }`}
                >
                  <span className="block text-xs font-bold leading-tight">
                    {preset.label}
                  </span>
                  <span
                    className={`block text-[10px] font-medium mt-0.5 tabular-nums ${
                      active
                        ? 'text-blue-100'
                        : 'text-slate-400 dark:text-zinc-500'
                    }`}
                  >
                    {preset.sub}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Custom Duration Slider & Stepper (5 - 180 min) */}
          <div
            className={`flex items-center gap-2.5 bg-slate-50/90 dark:bg-zinc-900/65 rounded-xl px-3 py-2 ${
              isSessionActive || isResting ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            <button
              type="button"
              onClick={() => setDurationMin(Math.max(5, durationMin - 5))}
              aria-label="Kurangi durasi 5 menit"
              className="w-8 h-8 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-200 flex items-center justify-center cursor-pointer shrink-0 hover:bg-slate-100"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={5}
              max={180}
              step={5}
              value={durationMin}
              onChange={(e) => setDurationMin(Number(e.target.value))}
              aria-label="Durasi fokus kustom dalam menit"
              className="flex-1 accent-[#1677FF] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setDurationMin(Math.min(180, durationMin + 5))}
              aria-label="Tambah durasi 5 menit"
              className="w-8 h-8 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-200 flex items-center justify-center cursor-pointer shrink-0 hover:bg-slate-100"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-extrabold tabular-nums text-[#0F1E45] dark:text-white w-14 text-right shrink-0">
              {durationMin} mnt
            </span>
          </div>
        </div>

        {/* Thin bottom linear progress bar */}
        {progressPct > 0 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-100 dark:bg-zinc-800">
            <div
              style={{ width: `${progressPct}%` }}
              className={`h-full transition-[width] duration-500 ${progressBarClass}`}
            />
          </div>
        )}
      </section>

      {/* 2. Pengaturan Fokus (Elevated clearly above the fold) */}
      <section className="bg-white dark:bg-[#141A29] rounded-2xl shadow-[0_4px_20px_-8px_rgba(15,30,69,0.09)] border border-slate-100 dark:border-zinc-800/80 p-4 space-y-3">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
          Pengaturan Fokus
        </h4>

        <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
          {/* Layar Penuh Gagaswara */}
          <div className="py-2.5 first:pt-0 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  isAppFullscreen
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                }`}
              >
                {isAppFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white leading-tight">
                  Layar Penuh KataKlip
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                  Minimalkan gangguan tab atau jendela lain
                </p>
              </div>
            </div>
            <ToggleSwitch
              checked={isAppFullscreen}
              onChange={() => void toggleAppFullscreen()}
              ariaLabel="Aktifkan Layar Penuh KataKlip"
            />
          </div>

          {/* Mode Satu Tugas Otomatis */}
          <div className="py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  disciplinePrefs.autoTunnelModeEnabled
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                }`}
              >
                <Target className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white leading-tight">
                  Mode Satu Tugas Saja
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-snug">
                  Sembunyikan tugas lain & menu saat timer berjalan
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={openTunnelMode}
                className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-blue-50 text-[11px] font-bold text-[#1677FF] dark:text-sky-400 cursor-pointer"
              >
                Buka
              </button>
              <ToggleSwitch
                checked={disciplinePrefs.autoTunnelModeEnabled}
                onChange={() =>
                  updateDisciplinePrefs({
                    autoTunnelModeEnabled: !disciplinePrefs.autoTunnelModeEnabled,
                  })
                }
                ariaLabel="Aktifkan Mode Satu Tugas otomatis saat mulai fokus"
              />
            </div>
          </div>

          {/* Mode Jangan Ganggu (DND) — Otomatis di APK Android, Pengingat di Browser */}
          <div className="py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  (dndStatus.supported ? disciplinePrefs.autoDndEnabled && dndStatus.permissionGranted : dndConfirmed)
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                }`}
              >
                <BellOff className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white leading-tight">
                  Mode Jangan Ganggu (DND)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-snug">
                  {dndStatus.supported
                    ? dndStatus.permissionGranted
                      ? 'Aktif otomatis (Priority Only) saat fokus dimulai, pulih saat selesai'
                      : 'Berikan izin Akses Jangan Ganggu Android agar notifikasi sosmed hening otomatis'
                    : 'Pengingat bahwa notifikasi HP sudah disenyapkan manual saat di browser'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {dndStatus.supported && !dndStatus.permissionGranted && (
                <button
                  type="button"
                  onClick={requestDndPermission}
                  className="h-8 px-2.5 rounded-lg bg-[#1677FF] hover:bg-[#1262D6] text-white text-[11px] font-bold cursor-pointer"
                >
                  Izinkan
                </button>
              )}
              <ToggleSwitch
                checked={dndStatus.supported ? disciplinePrefs.autoDndEnabled : dndConfirmed}
                onChange={() => {
                  if (dndStatus.supported) {
                    updateDisciplinePrefs({ autoDndEnabled: !disciplinePrefs.autoDndEnabled });
                  } else {
                    setDndConfirmed(!dndConfirmed);
                  }
                }}
                ariaLabel="Aktifkan Mode Jangan Ganggu saat fokus"
              />
            </div>
          </div>

          {/* Jendela Fokus Melayang (Android Native Floating Pill / Web Document PiP) */}
          <div className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  disciplinePrefs.autoFloatingWindowEnabled || isWebPipOpen
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                }`}
              >
                <PictureInPicture2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white leading-tight">
                  Kontrol Fokus Melayang
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-snug">
                  {dndStatus.supported
                    ? overlayGranted
                      ? 'Muncul sebagai kapsul timer di atas TikTok, Kamera, atau CapCut'
                      : 'Berikan izin tampil di atas aplikasi lain agar timer tetap terlihat'
                    : isFloatingSupported
                    ? 'Buka jendela mini melayang di atas aplikasi lain (Chrome/Edge)'
                    : 'Tersedia penuh di APK Android KataKlip & Chrome/Edge desktop'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {dndStatus.supported && !overlayGranted ? (
                <button
                  type="button"
                  onClick={requestOverlayPermissionAction}
                  className="h-8 px-2.5 rounded-lg bg-[#1677FF] hover:bg-[#1262D6] text-white text-[11px] font-bold cursor-pointer"
                >
                  Izinkan
                </button>
              ) : (
                isFloatingSupported && (
                  <button
                    type="button"
                    onClick={() => void toggleWebFloatingWindow()}
                    className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-blue-50 text-[11px] font-bold text-[#1677FF] dark:text-sky-400 cursor-pointer"
                  >
                    {isWebPipOpen ? 'Tutup' : 'Buka'}
                  </button>
                )
              )}
              <ToggleSwitch
                checked={disciplinePrefs.autoFloatingWindowEnabled}
                onChange={() =>
                  updateDisciplinePrefs({
                    autoFloatingWindowEnabled: !disciplinePrefs.autoFloatingWindowEnabled,
                  })
                }
                ariaLabel="Aktifkan kontrol fokus melayang otomatis"
              />
            </div>
          </div>
        </div>

        {/* Opsi Tambahan */}
        <div className="pt-1 border-t border-slate-100 dark:border-zinc-800/80">
          <button
            type="button"
            onClick={() => setShowAdvancedFocus((prev) => !prev)}
            aria-expanded={showAdvancedFocus}
            className="w-full py-1.5 flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-zinc-400 hover:text-[#1677FF] dark:hover:text-sky-400 cursor-pointer transition-colors"
          >
            <span>Opsi Tambahan</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${
                showAdvancedFocus ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showAdvancedFocus && (
            <div className="pt-2 space-y-2.5 animate-in fade-in duration-150">
              {!isSessionActive && !isResting && (
                <button
                  type="button"
                  onClick={() => void startSession(true)}
                  className="w-full h-10 px-3 rounded-xl bg-blue-50 dark:bg-sky-950/40 hover:bg-blue-100 text-[#1677FF] dark:text-sky-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Mulai Fokus + Masuk Layar Penuh</span>
                </button>
              )}
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400 bg-slate-50 dark:bg-zinc-900/70 rounded-xl px-3 py-2">
                Pemantau perpindahan tab aktif otomatis saat timer berjalan agar Anda tetap fokus di KataKlip.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 3. Protokol Audio Notifikasi */}
      <section className="bg-white dark:bg-[#141A29] rounded-2xl shadow-[0_4px_20px_-8px_rgba(15,30,69,0.09)] border border-slate-100 dark:border-zinc-800/80 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                audioPrefs.enabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-400 dark:text-zinc-500'
              }`}
            >
              {audioPrefs.enabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h4 className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white leading-tight">
                Protokol Audio Notifikasi
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                {audioPrefs.enabled ? 'Notifikasi suara aktif' : 'Semua nada dibisukan'}
              </p>
            </div>
          </div>

          <ToggleSwitch
            checked={audioPrefs.enabled}
            onChange={() =>
              onUpdateAudioPrefs({ ...audioPrefs, enabled: !audioPrefs.enabled })
            }
            ariaLabel="Aktifkan Protokol Audio Notifikasi"
          />
        </div>

        {/* Sub-controls dimmed & disabled when master switch is OFF */}
        <div
          aria-disabled={!audioPrefs.enabled}
          className={`space-y-3 transition-opacity duration-200 ${
            audioPrefs.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none select-none'
          }`}
        >
          {/* Volume Slider Ringkas */}
          <div className="flex items-center gap-3 bg-slate-50/85 dark:bg-zinc-900/65 rounded-xl px-3 py-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 shrink-0">
              Volume
            </span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              disabled={!audioPrefs.enabled}
              value={audioPrefs.volume}
              onChange={(e) =>
                onUpdateAudioPrefs({ ...audioPrefs, volume: Number(e.target.value) })
              }
              aria-label="Volume audio notifikasi"
              className="flex-1 accent-[#1677FF] cursor-pointer"
            />
            <span className="text-[11px] font-bold tabular-nums text-slate-600 dark:text-zinc-300 w-9 text-right shrink-0">
              {Math.round(audioPrefs.volume * 100)}%
            </span>
          </div>

          {/* 5 Pengaturan Nada & Notifikasi Proses */}
          <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
            {[
              {
                key: 'startToneEnabled' as const,
                tone: 'start' as const,
                label: 'Nada Mulai',
                icon: Play,
              },
              {
                key: 'tickEnabled' as const,
                tone: 'tick' as const,
                label: 'Detik Jam Fokus',
                icon: Clock,
              },
              {
                key: 'breakToneEnabled' as const,
                tone: 'break' as const,
                label: 'Nada Jeda',
                icon: Coffee,
              },
              {
                key: 'completionToneEnabled' as const,
                tone: 'completion' as const,
                label: 'Nada Selesai Timer',
                icon: CheckCircle2,
              },
              {
                key: 'processCompletionToneEnabled' as const,
                tone: 'render_done' as const,
                label: 'Notifikasi Upload & Render',
                icon: BellRing,
              },
            ].map((item) => {
              const Icon = item.icon;
              const isOn = audioPrefs[item.key] !== false;
              const isPlayingNow = playingTone === item.tone;
              return (
                <div
                  key={item.key}
                  className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isOn ? 'text-[#1677FF]' : 'text-slate-400 dark:text-zinc-500'
                      }`}
                    />
                    <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                      {item.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      disabled={!audioPrefs.enabled}
                      onClick={() => handleTestTone(item.tone)}
                      className={`h-8 px-3 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                        isPlayingNow
                          ? 'bg-[#1677FF] text-white'
                          : 'bg-slate-100 dark:bg-zinc-800 hover:bg-blue-50 dark:hover:bg-sky-950/50 text-slate-600 dark:text-zinc-300 hover:text-[#1677FF]'
                      }`}
                    >
                      {isPlayingNow ? 'Diputar...' : 'Tes'}
                    </button>
                    <ToggleSwitch
                      checked={isOn}
                      disabled={!audioPrefs.enabled}
                      onChange={() =>
                        onUpdateAudioPrefs({ ...audioPrefs, [item.key]: !isOn })
                      }
                      ariaLabel={`Aktifkan ${item.label}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Aktivitas yang Sedang Dikerjakan */}
      <section className="bg-white dark:bg-[#141A29] rounded-2xl shadow-[0_4px_20px_-8px_rgba(15,30,69,0.09)] border border-slate-100 dark:border-zinc-800/80 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
            Aktivitas yang Sedang Dikerjakan
          </h4>
        </div>

        <select
          value={selectedTask?.schedule_id || ''}
          onChange={(e) => onSelectTaskId(e.target.value || null)}
          aria-label="Pilih aktivitas yang sedang dikerjakan"
          className="w-full h-10 px-3 rounded-xl border border-slate-200/90 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900 text-xs sm:text-sm font-semibold text-slate-800 dark:text-white focus:outline-none focus:border-[#1677FF]"
        >
          {tasks.length === 0 ? (
            <option value="">Timer Umum (belum ada jadwal)</option>
          ) : (
            tasks.map((t) => (
              <option key={t.schedule_id} value={t.schedule_id}>
                {t.product_title} · {t.time_block}
              </option>
            ))
          )}
        </select>

        {selectedTask ? (
          <div className="rounded-xl bg-slate-50/85 dark:bg-zinc-900/65 px-3.5 py-3 space-y-1.5">
            <p className="text-sm font-bold text-[#0F1E45] dark:text-white leading-snug break-words">
              {selectedTask.product_title}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
              {selectedCategoryMeta && (
                <span className="font-semibold text-[#1677FF] dark:text-sky-400">
                  {selectedCategoryMeta.label}
                </span>
              )}
              <span className="text-slate-300 dark:text-zinc-700" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                <CalendarClock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {selectedTask.time_block}
              </span>
            </div>
            {linkedScript?.narration_preview && (
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400 line-clamp-2 pt-0.5">
                {linkedScript.narration_preview}
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-zinc-400 px-1">
            Anda bisa langsung menyalakan timer fokus atau menambahkan jadwal aktivitas di tab Jadwal.
          </p>
        )}

        {distractionCount > 0 && (
          <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/35 text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2 tabular-nums">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Terdeteksi {distractionCount}x keluar dari tab KataKlip</span>
          </div>
        )}
      </section>
    </div>
  );
};
