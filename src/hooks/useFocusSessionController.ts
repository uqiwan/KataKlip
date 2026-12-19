/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type {
  FocusAudioPreferences,
  FocusDisciplinePreferences,
  FocusScheduleTask,
  FocusSessionStatus,
  LinkableScriptOption,
} from '../types/focusFlow';
import {
  playFocusAudioProtocol,
  unlockFocusAudioContext,
} from '../utils/focusAudioProtocol';
import {
  getMicroActionForCategory,
  loadLocalDisciplinePreferences,
  saveLocalDisciplinePreferences,
} from '../utils/focusFlowHelpers';
import {
  closeWebFloatingFocusWindow,
  getAndroidDndStatus,
  hasAndroidOverlayPermission,
  isAndroidDndBridgeAvailable,
  isAndroidFloatingFocusAvailable,
  isDocumentPipSupported,
  isWebFloatingFocusOpen,
  openAndroidDndPermissionSettings,
  openWebFloatingFocusWindow,
  requestAndroidOverlayPermission,
  setAndroidDndActive,
  startOrUpdateAndroidFloatingFocus,
  stopAndroidFloatingFocus,
  subscribeNativeFocusActions,
  updateWebFloatingFocusWindow,
  type AndroidDndStatus,
  type FloatingFocusPayload,
} from '../utils/androidFocusBridge';

export type FocusSessionPhase = 'idle' | 'running' | 'break' | 'resting' | 'completed';

interface UseFocusSessionControllerParams {
  tasks: FocusScheduleTask[];
  activeTaskId: string | null;
  linkableScripts: LinkableScriptOption[];
  audioPrefs: FocusAudioPreferences;
  onSessionOutcome: (params: {
    scheduleId: string;
    status: FocusSessionStatus;
    durationMinutes: number;
  }) => void;
  onShowToast: (text: string, type?: 'success' | 'error' | 'info') => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(safe / 60)).padStart(2, '0');
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function useFocusSessionController({
  tasks,
  activeTaskId,
  linkableScripts,
  audioPrefs,
  onSessionOutcome,
  onShowToast,
}: UseFocusSessionControllerParams) {
  const pendingTasks = useMemo(
    () => tasks.filter((t) => t.kanban_status !== 'done'),
    [tasks]
  );

  const selectedTask = useMemo(() => {
    if (activeTaskId) {
      const exact = tasks.find((t) => t.schedule_id === activeTaskId);
      if (exact) return exact;
    }
    return pendingTasks[0] || tasks[0] || null;
  }, [tasks, pendingTasks, activeTaskId]);

  const linkedScript = useMemo(() => {
    if (!selectedTask) return null;
    return linkableScripts.find((s) => s.content_id === selectedTask.content_id) || null;
  }, [selectedTask, linkableScripts]);

  const activeMicroAction = useMemo(
    () => getMicroActionForCategory(selectedTask?.task_category),
    [selectedTask?.task_category]
  );

  const [durationMin, setDurationMinState] = useState<number>(25);
  const [restDurationMin, setRestDurationMinState] = useState<number>(5);
  const [phase, setPhase] = useState<FocusSessionPhase>('idle');
  const [distractionCount, setDistractionCount] = useState<number>(0);
  const [dndConfirmed, setDndConfirmed] = useState<boolean>(false);
  const [isAppFullscreen, setIsAppFullscreen] = useState<boolean>(false);

  // Discipline & Focus Recovery state
  const [disciplinePrefs, setDisciplinePrefs] = useState<FocusDisciplinePreferences>(() =>
    loadLocalDisciplinePreferences()
  );
  const [isMicroSession, setIsMicroSession] = useState<boolean>(false);
  const [microCompletedPromptOpen, setMicroCompletedPromptOpen] = useState<boolean>(false);
  const [isTunnelModeOpen, setIsTunnelModeOpen] = useState<boolean>(false);
  const [isRecoveryPromptOpen, setIsRecoveryPromptOpen] = useState<boolean>(false);
  const [dndStatus, setDndStatus] = useState<AndroidDndStatus>(() => getAndroidDndStatus());
  const [overlayGranted, setOverlayGranted] = useState<boolean>(() =>
    isAndroidFloatingFocusAvailable() ? hasAndroidOverlayPermission() : false
  );
  const [isWebPipOpen, setIsWebPipOpen] = useState<boolean>(false);

  // Ref-backed 1-second clock so ticking never re-renders App.tsx or sibling suites
  const secondsLeftRef = useRef<number>(25 * 60);
  const clockListenersRef = useRef<Set<() => void>>(new Set());

  const emitClock = useCallback(() => {
    clockListenersRef.current.forEach((cb) => {
      try {
        cb();
      } catch {
        // ignore
      }
    });
  }, []);

  const setSecondsLeft = useCallback(
    (nextOrUpdater: number | ((prev: number) => number)) => {
      const next =
        typeof nextOrUpdater === 'function'
          ? nextOrUpdater(secondsLeftRef.current)
          : nextOrUpdater;
      if (next !== secondsLeftRef.current) {
        secondsLeftRef.current = next;
        emitClock();
      }
    },
    [emitClock]
  );

  const subscribeClock = useCallback((listener: () => void) => {
    clockListenersRef.current.add(listener);
    return () => {
      clockListenersRef.current.delete(listener);
    };
  }, []);

  const getSecondsSnapshot = useCallback(() => secondsLeftRef.current, []);

  const wakeLockRef = useRef<any>(null);
  const breakTriggeredRef = useRef<boolean>(false);
  const audioPrefsRef = useRef(audioPrefs);
  const disciplinePrefsRef = useRef(disciplinePrefs);
  const selectedTaskRef = useRef(selectedTask);
  const isMicroSessionRef = useRef(isMicroSession);
  const durationMinRef = useRef(durationMin);
  const restDurationMinRef = useRef(restDurationMin);
  const phaseRef = useRef(phase);
  const onSessionOutcomeRef = useRef(onSessionOutcome);
  const onShowToastRef = useRef(onShowToast);

  audioPrefsRef.current = audioPrefs;
  disciplinePrefsRef.current = disciplinePrefs;
  selectedTaskRef.current = selectedTask;
  isMicroSessionRef.current = isMicroSession;
  durationMinRef.current = durationMin;
  restDurationMinRef.current = restDurationMin;
  phaseRef.current = phase;
  onSessionOutcomeRef.current = onSessionOutcome;
  onShowToastRef.current = onShowToast;

  const updateDisciplinePrefs = useCallback((patch: Partial<FocusDisciplinePreferences>) => {
    setDisciplinePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveLocalDisciplinePreferences(next);
      return next;
    });
  }, []);

  const refreshNativeStatuses = useCallback(() => {
    setDndStatus(getAndroidDndStatus());
    if (isAndroidFloatingFocusAvailable()) {
      setOverlayGranted(hasAndroidOverlayPermission());
    }
    setIsWebPipOpen(isWebFloatingFocusOpen());
  }, []);

  const syncFloatingOutputs = useCallback(
    (
      nextPhase: FocusSessionPhase,
      secsLeft: number,
      totalSecs: number,
      micro: boolean,
      forceStartAndroid = false
    ) => {
      if (nextPhase === 'idle') {
        stopAndroidFloatingFocus();
        if (isWebFloatingFocusOpen()) {
          closeWebFloatingFocusWindow();
          setIsWebPipOpen(false);
        }
        return;
      }

      const payload: FloatingFocusPayload = {
        title: selectedTaskRef.current?.product_title || 'Sesi Fokus KataKlip',
        formattedTime: formatClock(secsLeft),
        secondsLeft: secsLeft,
        totalSeconds: Math.max(1, totalSecs),
        phase: nextPhase,
        halfwayReached: nextPhase === 'running' && secsLeft > 0 && secsLeft <= totalSecs / 2,
        microMode: micro,
      };

      if (isWebFloatingFocusOpen()) {
        updateWebFloatingFocusWindow(payload);
      } else if (isWebPipOpen) {
        setIsWebPipOpen(false);
      }

      if (
        isAndroidFloatingFocusAvailable() &&
        disciplinePrefsRef.current.autoFloatingWindowEnabled &&
        hasAndroidOverlayPermission()
      ) {
        if (forceStartAndroid || nextPhase === 'running' || nextPhase === 'break' || nextPhase === 'resting') {
          startOrUpdateAndroidFloatingFocus(payload);
        } else if (nextPhase === 'completed') {
          stopAndroidFloatingFocus();
        }
      }
    },
    [isWebPipOpen]
  );

  const applyDndState = useCallback(
    (active: boolean, notifyIfNeedsPermission = false) => {
      if (!isAndroidDndBridgeAvailable()) return;
      if (active && !disciplinePrefsRef.current.autoDndEnabled) return;
      const result = setAndroidDndActive(active);
      setDndStatus(getAndroidDndStatus());
      if (result.applied) {
        setDndConfirmed(active);
      } else if (active && result.needsPermission && notifyIfNeedsPermission) {
        onShowToastRef.current(
          'Aktifkan izin "Jangan Ganggu" di setelan Android agar notifikasi sosmed otomatis hening.',
          'info'
        );
      }
    },
    []
  );

  const requestDndPermission = useCallback(() => {
    if (!isAndroidDndBridgeAvailable()) {
      onShowToastRef.current(
        'Di browser, aktifkan mode Jangan Ganggu langsung dari kontrol HP Anda.',
        'info'
      );
      return;
    }
    const opened = openAndroidDndPermissionSettings();
    if (!opened) {
      onShowToastRef.current('Tidak dapat membuka setelan Jangan Ganggu perangkat.', 'error');
    }
  }, []);

  const requestOverlayPermissionAction = useCallback(() => {
    if (!isAndroidFloatingFocusAvailable()) return;
    requestAndroidOverlayPermission();
  }, []);

  const setDurationMin = useCallback(
    (minutes: number) => {
      const clamped = Math.max(1, Math.min(180, Math.round(minutes) || 25));
      setDurationMinState(clamped);
      if (phase === 'idle' || phase === 'completed') {
        setPhase('idle');
        setIsMicroSession(false);
        setMicroCompletedPromptOpen(false);
        setSecondsLeft(clamped * 60);
      }
    },
    [phase, setSecondsLeft]
  );

  // Keep fullscreen state synced with browser fullscreenchange event
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFsChange = () => {
      setIsAppFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Refresh native permissions when returning to KataKlip
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshNativeStatuses();
      }
    };
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('focus', onFocusOrVisible);
    return () => {
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('focus', onFocusOrVisible);
    };
  }, [refreshNativeStatuses]);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    } catch {
      // ignore
    }
  }, []);

  const exitAppFullscreen = useCallback(async () => {
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
    setIsAppFullscreen(false);
  }, []);

  const enterAppFullscreen = useCallback(async () => {
    try {
      if (
        typeof document !== 'undefined' &&
        document.documentElement.requestFullscreen &&
        !document.fullscreenElement
      ) {
        await document.documentElement.requestFullscreen();
        setIsAppFullscreen(true);
        return true;
      }
    } catch {
      // Fullscreen may be blocked inside embedded preview iframes; fail gracefully
    }
    return false;
  }, []);

  const toggleAppFullscreen = useCallback(async () => {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      await exitAppFullscreen();
      onShowToastRef.current('Keluar dari mode layar penuh.', 'info');
      return;
    }
    const entered = await enterAppFullscreen();
    if (entered) {
      onShowToastRef.current('KataKlip masuk layar penuh agar fokus tanpa distraksi luar.', 'success');
    } else {
      onShowToastRef.current(
        'Layar penuh browser dibatasi di mode preview ini; pemantau fokus tetap aktif.',
        'info'
      );
    }
  }, [enterAppFullscreen, exitAppFullscreen]);

  useEffect(() => {
    return () => {
      void releaseWakeLock();
      stopAndroidFloatingFocus();
      applyDndState(false);
    };
  }, [releaseWakeLock, applyDndState]);

  // Persistent countdown tick for both focus ('running') and Pomodoro rest ('resting')
  useEffect(() => {
    if (phase !== 'running' && phase !== 'resting') return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        const prefs = audioPrefsRef.current;
        const currentTask = selectedTaskRef.current;
        const currentDurMin = durationMinRef.current;
        const currentRestMin = restDurationMinRef.current;
        const isMicro = isMicroSessionRef.current;

        if (prev <= 1) {
          window.clearInterval(timer);
          if (phase === 'resting') {
            if (prefs.enabled && prefs.breakToneEnabled) {
              playFocusAudioProtocol('break', prefs.volume);
            }
            setPhase('idle');
            syncFloatingOutputs('idle', currentDurMin * 60, currentDurMin * 60, false);
            onShowToastRef.current('Waktu istirahat selesai! Siap lanjut sesi fokus berikutnya.', 'success');
            return currentDurMin * 60;
          }

          if (prefs.enabled && prefs.completionToneEnabled) {
            playFocusAudioProtocol('completion', prefs.volume);
          }
          void releaseWakeLock();
          applyDndState(false);
          stopAndroidFloatingFocus();

          if (isMicro) {
            setPhase('completed');
            setMicroCompletedPromptOpen(true);
            setIsTunnelModeOpen(true);
            syncFloatingOutputs('completed', 0, currentDurMin * 60, true);
            onShowToastRef.current(
              'Mantap! 5 menit pertama selesai. Lanjut 20 menit selagi momentum naik?',
              'success'
            );
            return 0;
          }

          setPhase('completed');
          setMicroCompletedPromptOpen(false);
          syncFloatingOutputs('completed', 0, currentDurMin * 60, false);
          if (currentTask) {
            onSessionOutcomeRef.current({
              scheduleId: currentTask.schedule_id,
              status: 'completed',
              durationMinutes: currentDurMin,
            });
          }
          onShowToastRef.current('Sesi fokus selesai! Tugas ditandai Done & streak bertambah.', 'success');
          return 0;
        }

        const nextSec = prev - 1;
        const totalSecs = phase === 'resting' ? currentRestMin * 60 : currentDurMin * 60;
        syncFloatingOutputs(phase, nextSec, totalSecs, isMicro);

        if (
          phase === 'running' &&
          !isMicro &&
          currentDurMin >= 25 &&
          !breakTriggeredRef.current &&
          prev === Math.floor((currentDurMin * 60) / 2)
        ) {
          breakTriggeredRef.current = true;
          if (prefs.enabled && prefs.breakToneEnabled) {
            playFocusAudioProtocol('break', prefs.volume);
          }
          onShowToastRef.current(
            'Setengah jalan terlewati! Jaga fokus sebentar lagi sampai tuntas di KataKlip.',
            'info'
          );
        } else if (phase === 'running' && prev > 1 && prefs.enabled && prefs.tickEnabled !== false) {
          playFocusAudioProtocol('tick', prefs.volume);
        }
        return nextSec;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [phase, releaseWakeLock, applyDndState, setSecondsLeft, syncFloatingOutputs]);

  // Anti-distraction visibility monitor (fires only when user leaves KataKlip tab/app during focus)
  useEffect(() => {
    if (phase !== 'running') return;
    const handleVisibility = () => {
      const prefs = audioPrefsRef.current;
      if (document.visibilityState === 'hidden') {
        setDistractionCount((c) => c + 1);
      } else if (document.visibilityState === 'visible') {
        if (prefs.enabled && prefs.breakToneEnabled) {
          playFocusAudioProtocol('break', prefs.volume);
        }
        setIsRecoveryPromptOpen(true);
        onShowToastRef.current('Kembali ke KataKlip — ketuk "Kembali Fokus" untuk lanjut.', 'info');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [phase]);

  const startSession = useCallback(
    async (
      withFullscreen = false,
      customDurationMin?: number,
      options?: { isMicro?: boolean; openTunnel?: boolean }
    ) => {
      const isMicro = Boolean(options?.isMicro);
      const targetDuration = customDurationMin
        ? Math.max(1, Math.min(180, Math.round(customDurationMin)))
        : durationMin;
      if (customDurationMin) {
        setDurationMinState(targetDuration);
      }
      breakTriggeredRef.current = false;
      setDistractionCount(0);
      setIsMicroSession(isMicro);
      setMicroCompletedPromptOpen(false);
      setIsRecoveryPromptOpen(false);
      setSecondsLeft(targetDuration * 60);
      setPhase('running');

      const shouldOpenTunnel =
        options?.openTunnel !== undefined
          ? options.openTunnel
          : disciplinePrefsRef.current.autoTunnelModeEnabled;
      if (shouldOpenTunnel) {
        setIsTunnelModeOpen(true);
      }

      unlockFocusAudioContext();
      if (audioPrefs.enabled && audioPrefs.startToneEnabled) {
        playFocusAudioProtocol('start', audioPrefs.volume);
      }

      applyDndState(true, true);
      syncFloatingOutputs('running', targetDuration * 60, targetDuration * 60, isMicro, true);

      if (withFullscreen) {
        await enterAppFullscreen();
      }

      try {
        const nav = navigator as any;
        if (nav?.wakeLock?.request) {
          wakeLockRef.current = await nav.wakeLock.request('screen');
        }
      } catch {
        // Wake Lock optional
      }

      onShowToast(
        isMicro
          ? 'Mulai 5 menit dimulai! Cukup kerjakan 1 langkah kecil dulu.'
          : selectedTask
          ? `Fokus dimulai untuk "${selectedTask.product_title}" — tetap di KataKlip!`
          : 'Timer Fokus dimulai — tetap fokus menyelesaikan konten di KataKlip!',
        'success'
      );
    },
    [durationMin, audioPrefs, applyDndState, enterAppFullscreen, onShowToast, selectedTask, setSecondsLeft, syncFloatingOutputs]
  );

  const startMicroSession = useCallback(async () => {
    await startSession(false, 5, { isMicro: true, openTunnel: true });
  }, [startSession]);

  const continueFromMicroSession = useCallback(
    async (minutes = 20) => {
      setMicroCompletedPromptOpen(false);
      await startSession(false, minutes, { isMicro: false, openTunnel: true });
    },
    [startSession]
  );

  const startRestSession = useCallback(
    (minutes = 5) => {
      const clampedRest = Math.max(1, Math.min(30, Math.round(minutes) || 5));
      setRestDurationMinState(clampedRest);
      setIsMicroSession(false);
      setMicroCompletedPromptOpen(false);
      setIsRecoveryPromptOpen(false);
      setSecondsLeft(clampedRest * 60);
      setPhase('resting');
      void releaseWakeLock();
      applyDndState(false);
      syncFloatingOutputs('resting', clampedRest * 60, clampedRest * 60, false, true);

      if (audioPrefs.enabled && audioPrefs.breakToneEnabled) {
        playFocusAudioProtocol('break', audioPrefs.volume);
      }
      onShowToast(`Mode istirahat ${clampedRest} menit dimulai. Rileks sejenak!`, 'info');
    },
    [audioPrefs, applyDndState, onShowToast, releaseWakeLock, setSecondsLeft, syncFloatingOutputs]
  );

  const resetSession = useCallback(() => {
    setPhase('idle');
    setIsMicroSession(false);
    setMicroCompletedPromptOpen(false);
    setIsRecoveryPromptOpen(false);
    setSecondsLeft(durationMin * 60);
    setDistractionCount(0);
    void releaseWakeLock();
    applyDndState(false);
    syncFloatingOutputs('idle', durationMin * 60, durationMin * 60, false);
  }, [durationMin, applyDndState, releaseWakeLock, setSecondsLeft, syncFloatingOutputs]);

  const toggleBreak = useCallback(() => {
    if (phase === 'running') {
      setPhase('break');
      applyDndState(false);
      syncFloatingOutputs(
        'break',
        secondsLeftRef.current,
        durationMin * 60,
        isMicroSessionRef.current,
        true
      );
      if (audioPrefs.enabled && audioPrefs.breakToneEnabled) {
        playFocusAudioProtocol('break', audioPrefs.volume);
      }
      onShowToast('Timer Fokus dijeda sejenak.', 'info');
    } else if (phase === 'break') {
      setPhase('running');
      setIsRecoveryPromptOpen(false);
      applyDndState(true, false);
      syncFloatingOutputs(
        'running',
        secondsLeftRef.current,
        durationMin * 60,
        isMicroSessionRef.current,
        true
      );
      if (audioPrefs.enabled && audioPrefs.startToneEnabled) {
        playFocusAudioProtocol('start', audioPrefs.volume);
      }
      onShowToast('Sesi fokus dilanjutkan.', 'success');
    }
  }, [phase, audioPrefs, applyDndState, durationMin, onShowToast, syncFloatingOutputs]);

  const completeSession = useCallback(() => {
    if (audioPrefs.enabled && audioPrefs.completionToneEnabled) {
      playFocusAudioProtocol('completion', audioPrefs.volume);
    }
    const elapsedMin = Math.max(1, Math.round((durationMin * 60 - secondsLeftRef.current) / 60));
    setPhase('completed');
    setIsMicroSession(false);
    setMicroCompletedPromptOpen(false);
    setIsRecoveryPromptOpen(false);
    void releaseWakeLock();
    applyDndState(false);
    syncFloatingOutputs('completed', 0, durationMin * 60, false);
    if (selectedTask) {
      onSessionOutcome({
        scheduleId: selectedTask.schedule_id,
        status: 'completed',
        durationMinutes: elapsedMin,
      });
    }
    onShowToast('Sesi selesai! Progres & streak harian diperbarui.', 'success');
  }, [audioPrefs, applyDndState, durationMin, releaseWakeLock, selectedTask, onSessionOutcome, onShowToast, syncFloatingOutputs]);

  const finishMicroSessionAsDone = useCallback(() => {
    setIsMicroSession(false);
    setMicroCompletedPromptOpen(false);
    setIsTunnelModeOpen(false);
    if (selectedTask) {
      onSessionOutcome({
        scheduleId: selectedTask.schedule_id,
        status: 'completed',
        durationMinutes: Math.max(5, durationMin),
      });
    }
    onShowToast('Tugas kecil selesai! Kebiasaan konsisten tetap terjaga hari ini.', 'success');
  }, [durationMin, selectedTask, onSessionOutcome, onShowToast]);

  const interruptSession = useCallback(() => {
    if (phase === 'resting') {
      setPhase('idle');
      setSecondsLeft(durationMin * 60);
      syncFloatingOutputs('idle', durationMin * 60, durationMin * 60, false);
      onShowToast('Waktu istirahat dilewati. Siap fokus kembali!', 'info');
      return;
    }
    const elapsedMin = Math.max(0, Math.round((durationMin * 60 - secondsLeftRef.current) / 60));
    if (selectedTask && phase !== 'idle') {
      onSessionOutcome({
        scheduleId: selectedTask.schedule_id,
        status: 'interrupted',
        durationMinutes: elapsedMin,
      });
    }
    setPhase('idle');
    setIsMicroSession(false);
    setMicroCompletedPromptOpen(false);
    setIsRecoveryPromptOpen(false);
    setIsTunnelModeOpen(false);
    setSecondsLeft(durationMin * 60);
    void releaseWakeLock();
    applyDndState(false);
    syncFloatingOutputs('idle', durationMin * 60, durationMin * 60, false);
    onShowToast('Sesi fokus dihentikan.', 'info');
  }, [phase, applyDndState, durationMin, selectedTask, onSessionOutcome, releaseWakeLock, onShowToast, setSecondsLeft, syncFloatingOutputs]);

  const recoverFocusNow = useCallback(
    async (opts?: { useFiveMinReset?: boolean }) => {
      setIsRecoveryPromptOpen(false);
      setIsTunnelModeOpen(true);

      if (opts?.useFiveMinReset) {
        await startSession(false, 5, { isMicro: true, openTunnel: true });
        return;
      }

      if (phase === 'break') {
        toggleBreak();
        return;
      }

      if (phase === 'running') {
        applyDndState(true, true);
        syncFloatingOutputs(
          'running',
          secondsLeftRef.current,
          durationMin * 60,
          isMicroSessionRef.current,
          true
        );
        onShowToast('Kembali fokus! Timer & perlindungan hening tetap aktif.', 'success');
        return;
      }

      const taskDur = selectedTask?.focus_duration_minutes
        ? Math.max(5, Math.min(180, Math.round(selectedTask.focus_duration_minutes)))
        : durationMin;
      await startSession(false, taskDur, { isMicro: false, openTunnel: true });
    },
    [phase, toggleBreak, applyDndState, durationMin, selectedTask, startSession, syncFloatingOutputs, onShowToast]
  );

  const openTunnelMode = useCallback(() => {
    setIsTunnelModeOpen(true);
    setIsRecoveryPromptOpen(false);
  }, []);

  const closeTunnelMode = useCallback(() => {
    setIsTunnelModeOpen(false);
  }, []);

  const dismissRecoveryPrompt = useCallback(() => {
    setIsRecoveryPromptOpen(false);
  }, []);

  const toggleWebFloatingWindow = useCallback(async () => {
    if (isAndroidFloatingFocusAvailable()) {
      if (!hasAndroidOverlayPermission()) {
        requestAndroidOverlayPermission();
        onShowToast('Izinkan "Tampilkan di atas aplikasi lain" agar kontrol fokus melayang.', 'info');
        return;
      }
      const totalSecs =
        phase === 'resting' ? restDurationMin * 60 : Math.max(1, durationMin * 60);
      startOrUpdateAndroidFloatingFocus({
        title: selectedTask?.product_title || 'Sesi Fokus KataKlip',
        formattedTime: formatClock(secondsLeftRef.current),
        secondsLeft: secondsLeftRef.current,
        totalSeconds: totalSecs,
        phase: phase === 'idle' ? 'running' : phase,
        halfwayReached:
          phase === 'running' &&
          secondsLeftRef.current > 0 &&
          secondsLeftRef.current <= totalSecs / 2,
        microMode: isMicroSessionRef.current,
      });
      onShowToast('Floating Focus aktif di atas aplikasi lain.', 'success');
      return;
    }

    if (isWebFloatingFocusOpen()) {
      closeWebFloatingFocusWindow();
      setIsWebPipOpen(false);
      onShowToast('Jendela fokus melayang ditutup.', 'info');
      return;
    }

    if (!isDocumentPipSupported()) {
      onShowToast(
        'Jendela melayang browser tersedia di Chrome/Edge desktop, atau gunakan APK Android KataKlip.',
        'info'
      );
      return;
    }

    const totalSecs =
      phase === 'resting' ? restDurationMin * 60 : Math.max(1, durationMin * 60);
    const opened = await openWebFloatingFocusWindow(
      {
        title: selectedTask?.product_title || 'Sesi Fokus KataKlip',
        formattedTime: formatClock(secondsLeftRef.current),
        secondsLeft: secondsLeftRef.current,
        totalSeconds: totalSecs,
        phase: phase === 'idle' ? 'running' : phase,
        halfwayReached:
          phase === 'running' &&
          secondsLeftRef.current > 0 &&
          secondsLeftRef.current <= totalSecs / 2,
        microMode: isMicroSessionRef.current,
      },
      (action) => {
        if (action === 'toggle_pause') {
          if (phaseRef.current === 'idle') {
            void startSession(false);
          } else {
            toggleBreak();
          }
        } else if (action === 'complete') {
          completeSession();
        } else if (action === 'open_app') {
          setIsTunnelModeOpen(true);
        } else if (action === 'stop') {
          interruptSession();
        }
      }
    );
    setIsWebPipOpen(opened);
    if (opened) {
      onShowToast('Jendela fokus melayang aktif! Bisa dipindah di atas aplikasi lain.', 'success');
    }
  }, [phase, durationMin, restDurationMin, selectedTask, onShowToast, startSession, toggleBreak, completeSession, interruptSession]);

  // Listen for actions from Android FloatingFocusService pill & persistent notification
  useEffect(() => {
    const unsubscribe = subscribeNativeFocusActions((action) => {
      if (action === 'toggle_pause') {
        toggleBreak();
      } else if (action === 'complete') {
        completeSession();
      } else if (action === 'open_app') {
        setIsRecoveryPromptOpen(false);
        setIsTunnelModeOpen(true);
      } else if (action === 'stop') {
        interruptSession();
      }
    });
    return unsubscribe;
  }, [toggleBreak, completeSession, interruptSession]);

  const isFloatingSupported =
    isAndroidFloatingFocusAvailable() || isDocumentPipSupported();

  return useMemo(
    () => ({
      selectedTask,
      linkedScript,
      activeMicroAction,
      durationMin,
      restDurationMin,
      setDurationMin,
      phase,
      distractionCount,
      dndConfirmed,
      setDndConfirmed,
      dndStatus,
      overlayGranted,
      isAppFullscreen,
      disciplinePrefs,
      updateDisciplinePrefs,
      isMicroSession,
      microCompletedPromptOpen,
      isTunnelModeOpen,
      isRecoveryPromptOpen,
      isFloatingSupported,
      isWebPipOpen,
      subscribeClock,
      getSecondsSnapshot,
      startSession,
      startMicroSession,
      continueFromMicroSession,
      finishMicroSessionAsDone,
      startRestSession,
      resetSession,
      toggleBreak,
      completeSession,
      interruptSession,
      toggleAppFullscreen,
      openTunnelMode,
      closeTunnelMode,
      dismissRecoveryPrompt,
      recoverFocusNow,
      requestDndPermission,
      requestOverlayPermissionAction,
      toggleWebFloatingWindow,
      applyDndState,
    }),
    [
      selectedTask,
      linkedScript,
      activeMicroAction,
      durationMin,
      restDurationMin,
      setDurationMin,
      phase,
      distractionCount,
      dndConfirmed,
      dndStatus,
      overlayGranted,
      isAppFullscreen,
      disciplinePrefs,
      updateDisciplinePrefs,
      isMicroSession,
      microCompletedPromptOpen,
      isTunnelModeOpen,
      isRecoveryPromptOpen,
      isFloatingSupported,
      isWebPipOpen,
      subscribeClock,
      getSecondsSnapshot,
      startSession,
      startMicroSession,
      continueFromMicroSession,
      finishMicroSessionAsDone,
      startRestSession,
      resetSession,
      toggleBreak,
      completeSession,
      interruptSession,
      toggleAppFullscreen,
      openTunnelMode,
      closeTunnelMode,
      dismissRecoveryPrompt,
      recoverFocusNow,
      requestDndPermission,
      requestOverlayPermissionAction,
      toggleWebFloatingWindow,
      applyDndState,
    ]
  );
}

export type FocusSessionController = ReturnType<typeof useFocusSessionController>;

export function useFocusClockDisplay(session: FocusSessionController) {
  const secondsLeft = useSyncExternalStore(
    session.subscribeClock,
    session.getSecondsSnapshot,
    session.getSecondsSnapshot
  );
  const totalSeconds =
    session.phase === 'resting'
      ? Math.max(1, session.restDurationMin * 60)
      : Math.max(1, session.durationMin * 60);
  const progressPct = Math.min(
    100,
    Math.max(0, ((totalSeconds - secondsLeft) / totalSeconds) * 100)
  );
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  return {
    secondsLeft,
    formattedTime: `${mm}:${ss}`,
    progressPct,
  };
}
