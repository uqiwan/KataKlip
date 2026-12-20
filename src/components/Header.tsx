/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  History,
  Key,
  LogOut,
  ChevronDown,
  ChevronRight,
  ArrowLeftRight,
  User,
  Cloud,
  Clock,
  LogIn,
  Moon,
  RotateCcw,
  Sun,
} from 'lucide-react';
import type { AppMode } from '../types/creator';
import type {
  FocusAudioPreferences,
  FocusFlowTabId,
  FocusScheduleTask,
} from '../types/focusFlow';
import type { FocusSessionController } from '../hooks/useFocusSessionController';
import { HeaderFocusTimer } from './focusflow/HeaderFocusTimer';

interface HeaderUserInfo {
  displayName?: string | null;
  email?: string | null;
  photoURL?: string | null;
}

interface HeaderProps {
  user?: HeaderUserInfo | null;
  onSignInGoogle?: () => void;
  onLogout?: () => void;
  isCloudSynced?: boolean;
  isFocusFlowOpen?: boolean;
  onToggleFocusFlow?: () => void;
  focusStreakCount?: number;
  focusSession?: FocusSessionController;
  focusTasks?: FocusScheduleTask[];
  onSelectFocusTaskId?: (scheduleId: string | null) => void;
  todayFocusDoneCount?: number;
  todayFocusTotalCount?: number;
  focusAudioPrefs?: FocusAudioPreferences;
  onUpdateFocusAudioPrefs?: (prefs: FocusAudioPreferences) => void;
  activeProcessLabel?: string | null;
  onOpenFocusFlowSettings?: (tab?: FocusFlowTabId) => void;
  onOpenApiKey: () => void;
  onOpenHistory: () => void;
  historyCount: number;
  affiliateHistoryCount?: number;
  creatorHistoryCount?: number;
  hasApiKey: boolean;
  apiKeyCount?: number;
  settingsSheetOpen?: boolean;
  onToggleSettingsSheet?: (open: boolean) => void;
  activeMode?: AppMode | null;
  onOpenModeSelector?: () => void;
  onSwitchModeDirect?: (mode: AppMode) => void;
  onOpenFreshReset?: () => void;
  isEmbeddedInStickyTop?: boolean;
}

const HeaderComponent: React.FC<HeaderProps> = ({
  user,
  onSignInGoogle,
  onLogout,
  isCloudSynced = false,
  focusSession,
  focusTasks,
  onSelectFocusTaskId,
  todayFocusDoneCount = 0,
  todayFocusTotalCount = 0,
  focusAudioPrefs,
  onUpdateFocusAudioPrefs,
  activeProcessLabel = null,
  onOpenFocusFlowSettings,
  onOpenApiKey,
  onOpenHistory,
  historyCount,
  affiliateHistoryCount,
  creatorHistoryCount,
  hasApiKey,
  apiKeyCount = 0,
  settingsSheetOpen: externalSettingsSheetOpen,
  onToggleSettingsSheet,
  activeMode,
  onOpenModeSelector,
  onSwitchModeDirect,
  onOpenFreshReset,
  isEmbeddedInStickyTop = false,
}) => {
  const [internalMenuOpen, setInternalMenuOpen] = useState<boolean>(false);
  const [timerPopoverOpen, setTimerPopoverOpen] = useState<boolean>(false);
  const [timerCloseSignal, setTimerCloseSignal] = useState<number>(0);
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const saved = window.localStorage.getItem('gagaswara_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return document.documentElement.classList.contains('dark');
    } catch {
      return false;
    }
  });
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false
  );
  const [sheetDragY, setSheetDragY] = useState<number>(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dragStartYRef = useRef<number | null>(null);

  const isMenuOpen = externalSettingsSheetOpen !== undefined ? externalSettingsSheetOpen : internalMenuOpen;
  const setMenuOpen = React.useCallback(
    (open: boolean) => {
      if (onToggleSettingsSheet) {
        onToggleSettingsSheet(open);
      } else {
        setInternalMenuOpen(open);
      }
    },
    [onToggleSettingsSheet]
  );

  const handleTimerPopoverToggle = React.useCallback(
    (open: boolean) => {
      setTimerPopoverOpen(open);
      if (open) {
        setMenuOpen(false);
      }
    },
    [setMenuOpen]
  );

  // Sync light/dark theme class on documentElement
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', isDarkTheme);
    try {
      window.localStorage.setItem('gagaswara_theme', isDarkTheme ? 'dark' : 'light');
    } catch {}
  }, [isDarkTheme]);

  // Track mobile vs desktop viewport for adaptive Popover vs Bottom Sheet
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

  // Reset swipe drag offset whenever menu closes
  useEffect(() => {
    if (!isMenuOpen) {
      setSheetDragY(0);
      setIsDraggingSheet(false);
      dragStartYRef.current = null;
    }
  }, [isMenuOpen]);

  // Lock background scroll while Mobile Bottom Sheet is open
  useEffect(() => {
    if (!isMenuOpen || !isMobileViewport || typeof document === 'undefined') return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isMenuOpen, isMobileViewport]);

  // Close menu on outside click (desktop popover) or Escape (restoring trigger focus on Escape)
  useEffect(() => {
    if (!isMenuOpen) return;

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (isMobileViewport) return;
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };

    if (!isMobileViewport) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      if (!isMobileViewport) {
        document.removeEventListener('mousedown', handleClickOutside);
        document.removeEventListener('touchstart', handleClickOutside);
      }
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen, isMobileViewport, setMenuOpen]);

  const handleMenuAction = (action: () => void) => {
    setMenuOpen(false);
    action();
  };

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
      setMenuOpen(false);
    } else {
      setSheetDragY(0);
    }
  };

  const activeModeLabel =
    activeMode === 'creator'
      ? 'Sebagai Konten Kreator'
      : activeMode === 'affiliate'
      ? 'Sebagai Affiliator'
      : 'Pilih Mode Kreatif';

  const totalHistoryCount =
    affiliateHistoryCount !== undefined || creatorHistoryCount !== undefined
      ? (affiliateHistoryCount ?? 0) + (creatorHistoryCount ?? 0)
      : historyCount;

  const apiKeyStatusText =
    apiKeyCount > 0
      ? `Aktif · ${apiKeyCount} Kunci`
      : hasApiKey
      ? 'Aktif'
      : 'Belum Diatur';

  const accountMenuContent = (
    <>
      {/* 1. Header Identitas (1 baris): Status login + Masuk / Keluar di kanan */}
      <div className="px-3 py-2 rounded-xl bg-slate-50/90 dark:bg-zinc-900/70">
        <div className="flex items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Profil Pengguna'}
                referrerPolicy="no-referrer"
                className={`w-8 h-8 rounded-full object-cover shrink-0 ring-2 ${
                  isCloudSynced
                    ? 'ring-emerald-500/45 dark:ring-emerald-400/40'
                    : 'ring-slate-200 dark:ring-zinc-700'
                }`}
              />
            ) : user?.displayName || user?.email ? (
              <div className="w-8 h-8 rounded-full bg-[#0F1E45] dark:bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                {(user.displayName || user.email || 'G').trim().charAt(0).toUpperCase()}
              </div>
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#EEF2FF] dark:bg-indigo-950/60 text-[#4F46E5] dark:text-indigo-300 flex items-center justify-center shrink-0">
                <User className="w-4 h-4 stroke-[1.9]" />
              </div>
            )}
            <div className="min-w-0 flex-1 flex items-center gap-1.5">
              {user && isCloudSynced && (
                <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span className="text-[13px] font-bold text-[#0F1E45] dark:text-white truncate">
                {user?.displayName || user?.email || (user ? 'Pengguna Google' : 'Mode Lokal')}
              </span>
            </div>
          </div>

          {user && onLogout ? (
            <button
              type="button"
              role="menuitem"
              data-testid="account-menu-logout"
              onClick={() => handleMenuAction(onLogout)}
              className="interactive-btn shrink-0 h-8 px-2.5 rounded-lg text-[11.5px] font-bold text-rose-600 dark:text-rose-400 bg-rose-50/90 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/65 inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Keluar</span>
            </button>
          ) : (
            !user &&
            onSignInGoogle && (
              <button
                type="button"
                data-testid="account-menu-google-login"
                onClick={() => handleMenuAction(onSignInGoogle)}
                className="interactive-btn shrink-0 h-8 px-3 rounded-lg text-[11.5px] font-bold text-white bg-[#0F1E45] hover:bg-[#172B5E] dark:bg-white dark:text-slate-950 dark:hover:bg-zinc-100 inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span>Masuk</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* 2. Ruang Kerja (3 baris rata tanpa sub-tombol bercabang) */}
      <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-zinc-800/80">
        <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 dark:text-zinc-500">
          Ruang Kerja
        </div>
        <div className="space-y-0.5">
          {onSwitchModeDirect && activeMode && (
            <button
              type="button"
              role="menuitem"
              data-testid="account-menu-switch-mode"
              onClick={() =>
                handleMenuAction(() =>
                  onSwitchModeDirect(activeMode === 'affiliate' ? 'creator' : 'affiliate')
                )
              }
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13px] font-medium text-[#0F1E45] dark:text-zinc-100 hover:bg-slate-100/85 dark:hover:bg-zinc-800/70 active:bg-slate-100 dark:active:bg-zinc-800 transition-colors cursor-pointer min-h-[40px] sm:min-h-[38px] focus:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-zinc-800"
            >
              <span className="flex items-center gap-3 min-w-0">
                <ArrowLeftRight className="w-4 h-4 text-slate-500 dark:text-zinc-400 shrink-0" />
                <span className="truncate whitespace-nowrap">
                  Pindah ke {activeMode === 'affiliate' ? 'Konten Kreator' : 'Affiliator'}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 dark:text-zinc-500 shrink-0" />
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            data-testid="account-menu-history"
            onClick={() => handleMenuAction(onOpenHistory)}
            className="lg:hidden w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[#0F1E45] dark:text-zinc-100 hover:bg-slate-100/85 dark:hover:bg-zinc-800/70 active:bg-slate-100 dark:active:bg-zinc-800 transition-colors cursor-pointer min-h-[40px] sm:min-h-[38px] focus:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-zinc-800"
          >
            <span className="flex items-center gap-3 min-w-0">
              <History className="w-4 h-4 text-slate-500 dark:text-zinc-400 shrink-0" />
              <span className="truncate whitespace-nowrap">Pusat Projek</span>
            </span>
            <span className="flex items-center gap-1.5 shrink-0">
              {totalHistoryCount > 0 && (
                <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                  {totalHistoryCount}
                </span>
              )}
              <ChevronRight className="w-4 h-4 text-slate-400 dark:text-zinc-500 shrink-0" />
            </span>
          </button>

          {onOpenFocusFlowSettings && (
            <button
              type="button"
              role="menuitem"
              data-testid="account-menu-focus-timer"
              onClick={() => handleMenuAction(() => onOpenFocusFlowSettings('schedule'))}
              className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[#0F1E45] dark:text-zinc-100 hover:bg-slate-100/85 dark:hover:bg-zinc-800/70 active:bg-slate-100 dark:active:bg-zinc-800 transition-colors cursor-pointer min-h-[40px] sm:min-h-[38px] focus:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-zinc-800"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Clock className="w-4 h-4 text-slate-500 dark:text-zinc-400 shrink-0" />
                <span className="truncate whitespace-nowrap">Focus Timer &amp; Jadwal</span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 dark:text-zinc-500 shrink-0" />
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            data-testid="account-menu-apikey"
            onClick={() => handleMenuAction(onOpenApiKey)}
            className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-[13px] font-medium text-[#0F1E45] dark:text-zinc-100 hover:bg-slate-100/85 dark:hover:bg-zinc-800/70 active:bg-slate-100 dark:active:bg-zinc-800 transition-colors cursor-pointer min-h-[40px] sm:min-h-[38px] focus:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-zinc-800"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Key className="w-4 h-4 text-slate-500 dark:text-zinc-400 shrink-0" />
              <span className="truncate whitespace-nowrap">API Key</span>
            </span>
            <span
              className={`text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums ${
                hasApiKey || apiKeyCount > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {apiKeyStatusText}
            </span>
          </button>

          {onOpenFreshReset && (
            <button
              type="button"
              role="menuitem"
              data-testid="account-menu-fresh-reset"
              onClick={() => handleMenuAction(onOpenFreshReset)}
              className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50/85 dark:hover:bg-rose-950/35 active:bg-rose-50 dark:active:bg-rose-950/45 transition-colors cursor-pointer min-h-[40px] sm:min-h-[38px] focus:outline-none focus-visible:bg-rose-50 dark:focus-visible:bg-rose-950/35"
            >
              <span className="flex items-center gap-3 min-w-0">
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span className="truncate whitespace-nowrap">Mulai Fresh / Reset Total</span>
              </span>
              <ChevronRight className="w-4 h-4 text-rose-400 dark:text-rose-500 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* 3. Preferensi: Hanya tombol ganti tema Terang / Gelap */}
      <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-zinc-800/80">
        <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 dark:text-zinc-500">
          Preferensi
        </div>
        <button
          type="button"
          role="menuitem"
          data-testid="settings-theme-btn"
          onClick={() => setIsDarkTheme((prev) => !prev)}
          className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-[13px] font-medium text-[#0F1E45] dark:text-zinc-100 hover:bg-slate-100/85 dark:hover:bg-zinc-800/70 active:bg-slate-100 dark:active:bg-zinc-800 transition-colors cursor-pointer min-h-[40px] sm:min-h-[38px] focus:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-zinc-800"
        >
          <span className="flex items-center gap-3 min-w-0">
            {isDarkTheme ? (
              <Moon className="w-4 h-4 text-indigo-400 shrink-0" />
            ) : (
              <Sun className="w-4 h-4 text-amber-500 shrink-0" />
            )}
            <span className="truncate whitespace-nowrap">Tema Tampilan</span>
          </span>
          <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400 shrink-0">
            {isDarkTheme ? 'Gelap' : 'Terang'}
          </span>
        </button>
      </div>
    </>
  );

  return (
    <header
      id="global-app-header"
      data-testid="global-app-header"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
      className={`${
        isEmbeddedInStickyTop
          ? 'relative'
          : `sticky top-0 ${isMenuOpen || timerPopoverOpen ? 'z-[60]' : 'z-30'}`
      } bg-white/92 dark:bg-[#0D1322]/92 backdrop-blur-md border-b border-slate-200/70 dark:border-zinc-800/80 shadow-[0_2px_16px_-6px_rgba(15,30,69,0.1)] transition-colors`}
    >
      {/* Focused Top-Right Layered Silk Wave Ornament (distinct in scale & direction from broader Page Background waves) */}
      <div
        data-testid="global-header-wave"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden select-none"
      >
        <svg
          className="absolute inset-y-0 right-0 w-[78%] sm:w-[58%] h-full"
          viewBox="0 0 480 80"
          preserveAspectRatio="none"
          fill="none"
        >
          <defs>
            <linearGradient id="gwHeaderWave1" x1="130" y1="0" x2="480" y2="75" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#EFF6FF" stopOpacity="0" />
              <stop offset="50%" stopColor="#C7DCFF" stopOpacity="0.46" />
              <stop offset="100%" stopColor="#DDD6FE" stopOpacity="0.62" />
            </linearGradient>
            <linearGradient id="gwHeaderWave2" x1="190" y1="0" x2="480" y2="55" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F5F3FF" stopOpacity="0" />
              <stop offset="52%" stopColor="#C4B5FD" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#93C5FD" stopOpacity="0.48" />
            </linearGradient>
            <linearGradient id="gwHeaderRibbon" x1="145" y1="74" x2="480" y2="6" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#DBEAFE" stopOpacity="0" />
              <stop offset="62%" stopColor="#A5B4FC" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#C4B5FD" stopOpacity="0.52" />
            </linearGradient>
          </defs>
          <path
            d="M135 0C220 44 322 14 480 60V0H135Z"
            fill="url(#gwHeaderWave1)"
            className="dark:opacity-35"
          />
          <path
            d="M225 0C290 48 386 22 480 42V0H225Z"
            fill="url(#gwHeaderWave2)"
            className="dark:opacity-35"
          />
          <path
            d="M165 78C252 40 352 56 480 12V32C362 72 262 56 165 78Z"
            fill="url(#gwHeaderRibbon)"
            className="dark:opacity-30"
          />
        </svg>
      </div>

      <div className="relative z-10 max-w-6xl mx-auto px-3.5 sm:px-5 lg:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand & Active Mode Label with Clickable KataKlip Logo */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 select-none">
          {onOpenModeSelector ? (
            <button
              type="button"
              data-testid="header-logo-home-btn"
              onClick={onOpenModeSelector}
              title="Kembali ke pemilihan jalur kerja"
              aria-label="Kembali ke halaman pilih jalur kerja"
              className="relative shrink-0 rounded-xl cursor-pointer transition-transform hover:opacity-90 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
            >
              <img
                src="/logo.png?v=4"
                alt="KataKlip"
                className="w-9 h-9 sm:w-10 sm:h-10 object-contain rounded-xl shadow-xs"
              />
            </button>
          ) : (
            <div className="relative shrink-0">
              <img
                src="/logo.png?v=4"
                alt="KataKlip"
                className="w-9 h-9 sm:w-10 sm:h-10 object-contain rounded-xl shadow-xs"
              />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-[15px] sm:text-lg font-extrabold text-[#0F1E45] dark:text-white tracking-tight leading-none truncate">
              KataKlip
            </h1>
            <p
              data-testid="header-active-mode-badge"
              className={`text-[11px] sm:text-xs leading-tight mt-0.5 font-semibold tracking-tight truncate ${
                activeMode === 'creator'
                  ? 'text-[#7C3AED] dark:text-violet-300'
                  : activeMode === 'affiliate'
                  ? 'text-[#0284C7] dark:text-sky-300'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              {activeModeLabel}
            </p>
          </div>
        </div>

        {/* Right Nav: Header Focus Timer (hanya tampil saat sesi aktif) + Account Icon */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0" ref={dropdownRef}>
          {focusSession &&
            onOpenFocusFlowSettings &&
            focusSession.phase !== 'idle' &&
            focusSession.phase !== 'completed' && (
            <HeaderFocusTimer
              session={focusSession}
              tasks={focusTasks}
              onSelectTaskId={onSelectFocusTaskId}
              todayDoneCount={todayFocusDoneCount}
              todayTotalCount={todayFocusTotalCount}
              audioPrefs={focusAudioPrefs}
              onUpdateAudioPrefs={onUpdateFocusAudioPrefs}
              activeProcessLabel={activeProcessLabel}
              onOpenSettings={onOpenFocusFlowSettings}
              onPopoverToggle={handleTimerPopoverToggle}
              closeSignal={timerCloseSignal}
            />
          )}
          <div className="relative">
            <button
              ref={triggerRef}
              type="button"
              onClick={() => {
                const nextOpen = !isMenuOpen;
                if (nextOpen) {
                  setTimerCloseSignal((c) => c + 1);
                }
                setMenuOpen(nextOpen);
              }}
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
              className={`interactive-btn inline-flex items-center gap-1.5 h-9 pl-1.5 pr-2.5 rounded-full cursor-pointer border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
                isMenuOpen
                  ? 'bg-blue-50/90 dark:bg-blue-950/60 border-blue-400/70 shadow-xs'
                  : 'bg-white/95 dark:bg-zinc-900/80 hover:bg-slate-50 dark:hover:bg-zinc-800 border-slate-200/90 dark:border-zinc-700/80 shadow-2xs'
              }`}
              title="Menu Akun & Pengaturan Studio"
              aria-label="Menu Akun & Pengaturan Studio"
            >
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'User'}
                  referrerPolicy="no-referrer"
                  className={`w-6.5 h-6.5 rounded-full object-cover shrink-0 ring-1 ${
                    isCloudSynced
                      ? 'ring-emerald-500/60 dark:ring-emerald-400/50'
                      : 'ring-indigo-300/60 dark:ring-indigo-500/40'
                  }`}
                />
              ) : user?.displayName || user?.email ? (
                <div className="w-6.5 h-6.5 rounded-full bg-[#0F1E45] dark:bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  {(user.displayName || user.email || 'G').trim().charAt(0).toUpperCase()}
                </div>
              ) : (
                <div className="w-6.5 h-6.5 rounded-full bg-[#EEF2FF] dark:bg-indigo-950/60 text-[#4F46E5] dark:text-indigo-300 flex items-center justify-center shrink-0">
                  <User className="w-3.5 h-3.5 stroke-[2]" />
                </div>
              )}
              <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200 max-w-[90px] sm:max-w-[120px] truncate whitespace-nowrap hidden sm:inline">
                {user?.displayName || (user ? 'Akun Google' : 'Akun')}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 transition-transform duration-150 ${
                  isMenuOpen ? 'rotate-180 text-blue-600 dark:text-blue-400' : ''
                }`}
              />
            </button>

            {/* Desktop / Tablet Popover Menu (>= 640px) */}
            {isMenuOpen && !isMobileViewport && (
              <div
                role="menu"
                aria-label="Menu Akun Pengguna"
                className="absolute right-0 mt-2 w-[336px] max-w-[calc(100vw-1.5rem)] bg-white dark:bg-[#141A29] rounded-2xl shadow-[0_14px_38px_-10px_rgba(15,30,69,0.2)] dark:shadow-[0_16px_42px_-10px_rgba(0,0,0,0.65)] border border-slate-200/85 dark:border-zinc-800 p-2 z-50 animate-in fade-in zoom-in-95 duration-150 max-h-[82dvh] overflow-y-auto"
              >
                {accountMenuContent}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Native-Feel Bottom Sheet (< 640px) rendered via Portal */}
      {isMenuOpen &&
        isMobileViewport &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menu Akun Pengguna"
            data-testid="account-menu-mobile-backdrop"
            className="fixed inset-0 z-[75] flex items-end justify-center bg-slate-950/45 animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setMenuOpen(false);
              }
            }}
          >
            <div
              role="menu"
              aria-label="Menu Akun Pengguna"
              data-testid="account-menu-mobile-sheet"
              style={{
                transform: sheetDragY > 0 ? `translateY(${sheetDragY}px)` : undefined,
                transition: isDraggingSheet ? 'none' : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
              className="w-full max-w-md bg-white dark:bg-[#141A29] rounded-t-3xl border-t border-slate-200/85 dark:border-zinc-800 shadow-[0_-12px_40px_-10px_rgba(15,30,69,0.28)] dark:shadow-[0_-16px_44px_-8px_rgba(0,0,0,0.72)] max-h-[86dvh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-150"
            >
              {/* Ergonomic Swipe-Down Handle Zone */}
              <div
                onTouchStart={handleSheetTouchStart}
                onTouchMove={handleSheetTouchMove}
                onTouchEnd={handleSheetTouchEnd}
                onTouchCancel={handleSheetTouchEnd}
                className="pt-2.5 pb-1.5 flex items-center justify-center shrink-0 touch-none cursor-grab active:cursor-grabbing"
                aria-hidden="true"
              >
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
              </div>

              <div
                style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
                className="px-3 pt-0.5 overflow-y-auto overscroll-contain"
              >
                {accountMenuContent}
              </div>
            </div>
          </div>,
          document.body
        )}
    </header>
  );
};

export const Header = React.memo(HeaderComponent);

