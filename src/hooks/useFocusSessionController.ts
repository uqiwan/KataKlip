/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type {
  FocusAudioPreferences,
  FocusScheduleTask,
  FocusSessionStatus,
  LinkableScriptOption,
} from '../types/focusFlow';
import {
  playFocusAudioProtocol,
  unlockFocusAudioContext,
} from '../utils/focusAudioProtocol';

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

  const [durationMin, setDurationMinState] = useState<number>(25);
  const [restDurationMin, setRestDurationMinState] = useState<number>(5);
  const [phase, setPhase] = useState<FocusSessionPhase>('idle');
  const [distractionCount, setDistractionCount] = useState<number>(0);
  const [dndConfirmed, setDndConfirmed] = useState<boolean>(false);
  const [isAppFullscreen, setIsAppFullscreen] = useState<boolean>(false);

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
  const selectedTaskRef = useRef(selectedTask);
  const onSessionOutcomeRef = useRef(onSessionOutcome);
  const onShowToastRef = useRef(onShowToast);

  audioPrefsRef.current = audioPrefs;
  selectedTaskRef.current = selectedTask;
  onSessionOutcomeRef.current = onSessionOutcome;
  onShowToastRef.current = onShowToast;

  const setDurationMin = useCallback(
    (minutes: number) => {
      const clamped = Math.max(1, Math.min(180, Math.round(minutes) || 25));
      setDurationMinState(clamped);
      if (phase === 'idle' || phase === 'completed') {
        setPhase('idle');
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
      onShowToastRef.current('Gagaswara masuk layar penuh agar fokus tanpa distraksi luar.', 'success');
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
    };
  }, [releaseWakeLock]);

  // Persistent countdown tick for both focus ('running') and Pomodoro rest ('resting')
  useEffect(() => {
    if (phase !== 'running' && phase !== 'resting') return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        const prefs = audioPrefsRef.current;
        const currentTask = selectedTaskRef.current;

        if (prev <= 1) {
          window.clearInterval(timer);
          if (phase === 'resting') {
            if (prefs.enabled && prefs.breakToneEnabled) {
              playFocusAudioProtocol('break', prefs.volume);
            }
            setPhase('idle');
            onShowToastRef.current('Waktu istirahat selesai! Siap lanjut sesi fokus berikutnya.', 'success');
            return durationMin * 60;
          }

          if (prefs.enabled && prefs.completionToneEnabled) {
            playFocusAudioProtocol('completion', prefs.volume);
          }
          setPhase('completed');
          void releaseWakeLock();
          if (currentTask) {
            onSessionOutcomeRef.current({
              scheduleId: currentTask.schedule_id,
              status: 'completed',
              durationMinutes: durationMin,
            });
          }
          onShowToastRef.current('Sesi fokus selesai! Tugas ditandai Done & streak bertambah.', 'success');
          return 0;
        }

        if (
          phase === 'running' &&
          durationMin >= 45 &&
          !breakTriggeredRef.current &&
          prev === Math.floor((durationMin * 60) / 2)
        ) {
          breakTriggeredRef.current = true;
          if (prefs.enabled && prefs.breakToneEnabled) {
            playFocusAudioProtocol('break', prefs.volume);
          }
          onShowToastRef.current(
            'Jeda mikro 10 detik: tarik napas lalu lanjut berkarya di Gagaswara.',
            'info'
          );
        } else if (phase === 'running' && prev > 1 && prefs.enabled && prefs.tickEnabled !== false) {
          playFocusAudioProtocol('tick', prefs.volume);
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [phase, durationMin, releaseWakeLock, setSecondsLeft]);

  // Anti-distraction visibility monitor (fires only when user leaves Gagaswara tab/app during focus)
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
        onShowToastRef.current('Kembali ke Gagaswara — lanjutkan tugas kontenmu sampai tuntas.', 'info');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [phase]);

  const startSession = useCallback(
    async (withFullscreen = false, customDurationMin?: number) => {
      const targetDuration = customDurationMin
        ? Math.max(1, Math.min(180, Math.round(customDurationMin)))
        : durationMin;
      if (customDurationMin) {
        setDurationMinState(targetDuration);
      }
      breakTriggeredRef.current = false;
      setDistractionCount(0);
      setSecondsLeft(targetDuration * 60);
      setPhase('running');

      unlockFocusAudioContext();
      if (audioPrefs.enabled && audioPrefs.startToneEnabled) {
        playFocusAudioProtocol('start', audioPrefs.volume);
      }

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
        selectedTask
          ? `Fokus dimulai untuk "${selectedTask.product_title}" — tetap gunakan Gagaswara!`
          : 'Timer Fokus dimulai — tetap fokus menyelesaikan konten di Gagaswara!',
        'success'
      );
    },
    [durationMin, audioPrefs, enterAppFullscreen, onShowToast, selectedTask, setSecondsLeft]
  );

  const startRestSession = useCallback(
    (minutes = 5) => {
      const clampedRest = Math.max(1, Math.min(30, Math.round(minutes) || 5));
      setRestDurationMinState(clampedRest);
      setSecondsLeft(clampedRest * 60);
      setPhase('resting');
      void releaseWakeLock();

      if (audioPrefs.enabled && audioPrefs.breakToneEnabled) {
        playFocusAudioProtocol('break', audioPrefs.volume);
      }
      onShowToast(`Mode istirahat ${clampedRest} menit dimulai. Rileks sejenak!`, 'info');
    },
    [audioPrefs, onShowToast, releaseWakeLock, setSecondsLeft]
  );

  const resetSession = useCallback(() => {
    setPhase('idle');
    setSecondsLeft(durationMin * 60);
    setDistractionCount(0);
    void releaseWakeLock();
  }, [durationMin, releaseWakeLock, setSecondsLeft]);

  const toggleBreak = useCallback(() => {
    if (phase === 'running') {
      setPhase('break');
      if (audioPrefs.enabled && audioPrefs.breakToneEnabled) {
        playFocusAudioProtocol('break', audioPrefs.volume);
      }
      onShowToast('Timer Fokus dijeda sejenak.', 'info');
    } else if (phase === 'break') {
      setPhase('running');
      if (audioPrefs.enabled && audioPrefs.startToneEnabled) {
        playFocusAudioProtocol('start', audioPrefs.volume);
      }
      onShowToast('Sesi fokus dilanjutkan.', 'success');
    }
  }, [phase, audioPrefs, onShowToast]);

  const completeSession = useCallback(() => {
    if (audioPrefs.enabled && audioPrefs.completionToneEnabled) {
      playFocusAudioProtocol('completion', audioPrefs.volume);
    }
    const elapsedMin = Math.max(1, Math.round((durationMin * 60 - secondsLeftRef.current) / 60));
    setPhase('completed');
    void releaseWakeLock();
    if (selectedTask) {
      onSessionOutcome({
        scheduleId: selectedTask.schedule_id,
        status: 'completed',
        durationMinutes: elapsedMin,
      });
    }
    onShowToast('Sesi selesai! Progres & streak harian diperbarui.', 'success');
  }, [audioPrefs, durationMin, releaseWakeLock, selectedTask, onSessionOutcome, onShowToast]);

  const interruptSession = useCallback(() => {
    if (phase === 'resting') {
      setPhase('idle');
      setSecondsLeft(durationMin * 60);
      onShowToast('Waktu istirahat dilewati. Siap fokus kembali!', 'info');
      return;
    }
    const elapsedMin = Math.max(0, Math.round((durationMin * 60 - secondsLeftRef.current) / 60));
    if (selectedTask) {
      onSessionOutcome({
        scheduleId: selectedTask.schedule_id,
        status: 'interrupted',
        durationMinutes: elapsedMin,
      });
    }
    setPhase('idle');
    setSecondsLeft(durationMin * 60);
    void releaseWakeLock();
    onShowToast('Sesi fokus dihentikan.', 'info');
  }, [phase, durationMin, selectedTask, onSessionOutcome, releaseWakeLock, onShowToast, setSecondsLeft]);

  return useMemo(
    () => ({
      selectedTask,
      linkedScript,
      durationMin,
      restDurationMin,
      setDurationMin,
      phase,
      distractionCount,
      dndConfirmed,
      setDndConfirmed,
      isAppFullscreen,
      subscribeClock,
      getSecondsSnapshot,
      startSession,
      startRestSession,
      resetSession,
      toggleBreak,
      completeSession,
      interruptSession,
      toggleAppFullscreen,
    }),
    [
      selectedTask,
      linkedScript,
      durationMin,
      restDurationMin,
      setDurationMin,
      phase,
      distractionCount,
      dndConfirmed,
      isAppFullscreen,
      subscribeClock,
      getSecondsSnapshot,
      startSession,
      startRestSession,
      resetSession,
      toggleBreak,
      completeSession,
      interruptSession,
      toggleAppFullscreen,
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
