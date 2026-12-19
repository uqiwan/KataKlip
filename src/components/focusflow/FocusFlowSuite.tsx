/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  CalendarClock,
  Cloud,
  Flame,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  FocusAnalyticsIntegration,
  FocusAudioPreferences,
  FocusFlowTabId,
  FocusHabitSummary,
  FocusKanbanStatus,
  FocusMorningIntensity,
  FocusPlatformConnector,
  FocusScheduleTask,
  FocusTaskCategory,
  LinkableScriptOption,
} from '../../types/focusFlow';
import type { FocusSessionController } from '../../hooks/useFocusSessionController';
import { FocusScheduleKanbanTab } from './FocusScheduleKanbanTab';
import { FocusVaultTab } from './FocusVaultTab';
import { FocusAnalyticsTab } from './FocusAnalyticsTab';
import { fetchApiWithFallback } from '../../utils/api';

interface FocusFlowSuiteProps {
  isOpen: boolean;
  activeTab: FocusFlowTabId;
  onChangeTab: (tab: FocusFlowTabId) => void;
  onCloseSuite: () => void;
  tasks: FocusScheduleTask[];
  habits: FocusHabitSummary[];
  currentStreak: number;
  connectors: FocusPlatformConnector[];
  connectorTokens: Record<string, string>;
  audioPrefs: FocusAudioPreferences;
  activeVaultTaskId: string | null;
  onSelectVaultTaskId: (id: string | null) => void;
  session: FocusSessionController;
  linkableScripts: LinkableScriptOption[];
  isCloudSynced: boolean;
  onAddTask: (input: {
    content_id: string;
    content_mode: 'affiliate' | 'creator';
    product_title: string;
    task_category: FocusTaskCategory;
    scheduled_date: string;
    time_block: string;
    focus_duration_minutes?: number;
  }) => void;
  onUpdateTask: (
    scheduleId: string,
    patch: {
      content_id?: string;
      content_mode?: 'affiliate' | 'creator';
      product_title: string;
      task_category: FocusTaskCategory;
      scheduled_date: string;
      time_block: string;
      focus_duration_minutes?: number;
    }
  ) => void;
  onMoveKanban: (scheduleId: string, status: FocusKanbanStatus) => void;
  onDeleteTask: (scheduleId: string) => void;
  onLaunchVaultForTask: (scheduleId: string) => void;
  onUpdateAudioPrefs: (prefs: FocusAudioPreferences) => void;
  onSaveConnector: (connector: FocusPlatformConnector, rawToken?: string) => void;
  onApplySyncedAnalytics: (scheduleId: string, analytics: FocusAnalyticsIntegration) => void;
  onShowToast: (text: string, type?: 'success' | 'error' | 'info') => void;
  onApplyMorningBlueprint?: (
    dateKey: string,
    startTime: string,
    intensity: FocusMorningIntensity
  ) => void;
}

const TABS: Array<{
  id: FocusFlowTabId;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'schedule',
    label: 'Jadwal',
    subtitle: 'Atur blok waktu produksi konten & pantau progres harian.',
    icon: CalendarClock,
  },
  {
    id: 'vault',
    label: 'Kontrol',
    subtitle: 'Atur durasi kustom, pengingat hening, layar penuh, & audio.',
    icon: SlidersHorizontal,
  },
  {
    id: 'analytics',
    label: 'Evaluasi',
    subtitle: 'Pantau tren performa konten & kampanye terbaik Anda.',
    icon: BarChart3,
  },
];

export const FocusFlowSuite: React.FC<FocusFlowSuiteProps> = ({
  isOpen,
  activeTab,
  onChangeTab,
  onCloseSuite,
  tasks,
  habits,
  currentStreak,
  connectors,
  connectorTokens,
  audioPrefs,
  activeVaultTaskId,
  onSelectVaultTaskId,
  session,
  linkableScripts,
  isCloudSynced,
  onAddTask,
  onUpdateTask,
  onMoveKanban,
  onDeleteTask,
  onLaunchVaultForTask,
  onUpdateAudioPrefs,
  onSaveConnector,
  onApplySyncedAnalytics,
  onShowToast,
  onApplyMorningBlueprint,
}) => {
  const activeTabMeta = TABS.find((t) => t.id === activeTab) || TABS[0];
  const [sheetDragY, setSheetDragY] = useState<number>(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState<boolean>(false);
  const dragStartYRef = useRef<number | null>(null);

  // Periodic background auto-sync for connectors with autoSyncEnabled (runs quietly even when modal is closed)
  useEffect(() => {
    const enabledAuto = connectors.filter(
      (c) =>
        c.autoSyncEnabled &&
        (c.targetId || c.webhookUrl) &&
        (connectorTokens[c.platform] || c.webhookUrl)
    );
    if (enabledAuto.length === 0 || tasks.length === 0) return;

    const timer = window.setInterval(() => {
      const targetTask = tasks[0];
      if (!targetTask) return;
      enabledAuto.forEach(async (conn) => {
        try {
          const res = await fetchApiWithFallback('/api/focusflow/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              platform: conn.platform,
              accessToken: connectorTokens[conn.platform] || '',
              targetId: conn.targetId || '',
              accountHandle: conn.accountHandle || '',
              webhookUrl: conn.webhookUrl || '',
              scheduleId: targetTask.schedule_id,
              contentId: targetTask.content_id,
              productTitle: targetTask.product_title,
              targetPlatform: conn.platform === 'webhook' ? 'tiktok' : conn.platform,
            }),
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data?.analytics) {
            onApplySyncedAnalytics(targetTask.schedule_id, data.analytics);
          }
        } catch {
          // silent background sync
        }
      });
    }, 5 * 60 * 1000);

    return () => window.clearInterval(timer);
  }, [connectors, connectorTokens, tasks, onApplySyncedAnalytics]);

  // Lock background page scroll while modal/sheet is open
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  // Reset swipe drag offset whenever closed
  useEffect(() => {
    if (!isOpen) {
      setSheetDragY(0);
      setIsDraggingSheet(false);
      dragStartYRef.current = null;
    }
  }, [isOpen]);

  // Close floating dialog on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseSuite();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCloseSuite]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    dragStartYRef.current = e.touches[0].clientY;
    setIsDraggingSheet(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const deltaY = e.touches[0].clientY - dragStartYRef.current;
    if (deltaY > 0) {
      setSheetDragY(Math.min(deltaY, 240));
    } else {
      setSheetDragY(0);
    }
  };

  const handleTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    dragStartYRef.current = null;
    setIsDraggingSheet(false);
    if (sheetDragY > 72) {
      onCloseSuite();
    } else {
      setSheetDragY(0);
    }
  };

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pusat Fokus FlowFocus"
      data-testid="focusflow-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCloseSuite();
        }
      }}
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-5 bg-slate-950/55 dark:bg-black/75 backdrop-blur-[2px] animate-in fade-in duration-150"
    >
      <div
        data-testid="focusflow-suite-root"
        style={{
          transform: sheetDragY > 0 ? `translateY(${sheetDragY}px)` : undefined,
          transition: isDraggingSheet
            ? 'none'
            : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="w-full max-w-3xl max-h-[92dvh] sm:max-h-[88dvh] flex flex-col bg-white dark:bg-[#141A29] rounded-t-3xl sm:rounded-2xl shadow-2xl border-t sm:border border-slate-200/90 dark:border-zinc-700/80 overflow-hidden animate-in slide-in-from-bottom-4 sm:slide-in-from-bottom-0 sm:zoom-in-95 duration-150"
      >
        {/* Mobile Swipe Handle */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className="sm:hidden pt-2.5 pb-1 flex items-center justify-center shrink-0 bg-slate-50/70 dark:bg-[#0F1524] touch-none cursor-grab active:cursor-grabbing"
          aria-hidden="true"
        >
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Floating Modal Header */}
        <div className="px-4 py-2.5 sm:px-5 sm:py-3.5 border-b border-slate-200/80 dark:border-zinc-800 space-y-2.5 shrink-0 bg-slate-50/70 dark:bg-[#0F1524]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-extrabold text-[#0F1E45] dark:text-white tracking-tight">
                  FlowFocus
                </h2>
                <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1 tabular-nums">
                  <Flame className="w-3 h-3 shrink-0" />
                  {currentStreak} hari beruntun
                </span>
                <span className="text-slate-300 dark:text-zinc-700" aria-hidden="true">
                  ·
                </span>
                <span className="text-[11px] text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1">
                  <Cloud
                    className={`w-3 h-3 shrink-0 ${
                      isCloudSynced ? 'text-emerald-500' : 'text-slate-400'
                    }`}
                  />
                  {isCloudSynced ? 'Cloud Sync' : 'Lokal'}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-snug">
                {activeTabMeta.subtitle}
              </p>
            </div>

            <button
              type="button"
              data-testid="focusflow-close-panel-btn"
              onClick={onCloseSuite}
              className="h-9 sm:h-8 px-3 sm:px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-bold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="Tutup jendela FlowFocus dan kembali ke KataKlip"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tutup</span>
            </button>
          </div>

          {/* Segmented Tab Switcher inside Floating Window */}
          <div
            role="tablist"
            aria-label="Menu FlowFocus"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-zinc-900/90 border border-slate-200/80 dark:border-zinc-800"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`focusflow-tab-${tab.id}`}
                  onClick={() => onChangeTab(tab.id)}
                  className={`h-9 sm:h-8 px-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-[#141A29] text-[#1677FF] dark:text-sky-300 shadow-xs border border-slate-200/80 dark:border-zinc-700'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Modal Content with Safe Bottom Inset */}
        <div
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
          className="flex-1 overflow-y-auto overscroll-contain p-3.5 sm:p-5"
        >
          {activeTab === 'schedule' && (
            <FocusScheduleKanbanTab
              tasks={tasks}
              habits={habits}
              currentStreak={currentStreak}
              linkableScripts={linkableScripts}
              onAddTask={onAddTask}
              onUpdateTask={onUpdateTask}
              onMoveKanban={onMoveKanban}
              onDeleteTask={onDeleteTask}
              onLaunchVaultForTask={onLaunchVaultForTask}
              disciplinePrefs={session.disciplinePrefs}
              onUpdateDisciplinePrefs={session.updateDisciplinePrefs}
              onApplyMorningBlueprint={onApplyMorningBlueprint}
            />
          )}

          {activeTab === 'vault' && (
            <FocusVaultTab
              tasks={tasks}
              activeTaskId={activeVaultTaskId}
              onSelectTaskId={onSelectVaultTaskId}
              session={session}
              audioPrefs={audioPrefs}
              onUpdateAudioPrefs={onUpdateAudioPrefs}
            />
          )}

          {activeTab === 'analytics' && (
            <FocusAnalyticsTab
              tasks={tasks}
              connectors={connectors}
              connectorTokens={connectorTokens}
              onSaveConnector={onSaveConnector}
              onApplySyncedAnalytics={onApplySyncedAnalytics}
              onShowToast={onShowToast}
            />
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
