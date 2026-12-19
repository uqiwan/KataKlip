/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  MoreVertical,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sunrise,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FocusDisciplinePreferences,
  FocusHabitSummary,
  FocusKanbanStatus,
  FocusMorningIntensity,
  FocusScheduleTask,
  FocusTaskCategory,
  LinkableScriptOption,
} from '../../types/focusFlow';
import {
  FOCUS_CATEGORY_META,
  MORNING_BLUEPRINT_PRESETS,
  addMinutesToTimeStr,
  computeTimeDurationMinutes,
  formatDurationId,
  formatIndoDateLabel,
  formatTimeBlock,
  generateMorningBlueprintBlocks,
  getLocalDateKey,
  getScheduleDateStrip,
  parseTimeBlock,
  sanitizeFirestoreDocId,
  shiftDateKey,
  suggestDefaultTimeRange,
} from '../../utils/focusFlowHelpers';

interface FocusScheduleKanbanTabProps {
  tasks: FocusScheduleTask[];
  habits: FocusHabitSummary[];
  currentStreak: number;
  linkableScripts: LinkableScriptOption[];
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
  disciplinePrefs?: FocusDisciplinePreferences;
  onUpdateDisciplinePrefs?: (patch: Partial<FocusDisciplinePreferences>) => void;
  onApplyMorningBlueprint?: (
    dateKey: string,
    startTime: string,
    intensity: FocusMorningIntensity
  ) => void;
}

type StatusFilter = 'all' | FocusKanbanStatus;

const STATUS_TABS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'done', label: 'Done' },
];

const QUICK_DURATION_PRESETS = [
  { minutes: 30, label: '30 menit' },
  { minutes: 60, label: '1 jam' },
  { minutes: 120, label: '2 jam' },
  { minutes: 180, label: '3 jam' },
];

const STATUS_LABEL_STYLE: Record<
  FocusKanbanStatus,
  { label: string; textClass: string; cardClass: string }
> = {
  todo: {
    label: 'To Do',
    textClass: 'text-slate-500 dark:text-zinc-400',
    cardClass:
      'bg-white dark:bg-[#141A29] border-slate-200/90 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700',
  },
  in_progress: {
    label: 'Sedang Berjalan',
    textClass: 'text-[#1677FF] dark:text-sky-400',
    cardClass:
      'bg-blue-50/35 dark:bg-sky-950/20 border-blue-200/90 dark:border-sky-800/70',
  },
  done: {
    label: 'Selesai',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    cardClass:
      'bg-emerald-50/35 dark:bg-emerald-950/15 border-emerald-200/90 dark:border-emerald-800/60',
  },
};

export const FocusScheduleKanbanTab: React.FC<FocusScheduleKanbanTabProps> = ({
  tasks,
  habits,
  currentStreak,
  linkableScripts,
  onAddTask,
  onUpdateTask,
  onMoveKanban,
  onDeleteTask,
  onLaunchVaultForTask,
  disciplinePrefs,
  onUpdateDisciplinePrefs,
  onApplyMorningBlueprint,
}) => {
  const todayKey = useMemo(() => getLocalDateKey(), []);
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [openMenuTaskId, setOpenMenuTaskId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  // Add / Edit Form Drawer inside Schedule View
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [activityTitle, setActivityTitle] = useState<string>('');
  const [linkedScriptId, setLinkedScriptId] = useState<string>('');
  const [category, setCategory] = useState<FocusTaskCategory>('produksi_batch');
  const [formDate, setFormDate] = useState<string>(todayKey);
  const [startTime, setStartTime] = useState<string>('09:00');
  const [endTime, setEndTime] = useState<string>('10:00');

  // Morning Blueprint Generator Drawer
  const [isBlueprintOpen, setIsBlueprintOpen] = useState<boolean>(false);
  const [blueprintStart, setBlueprintStart] = useState<string>(
    disciplinePrefs?.defaultMorningStartTime || '08:00'
  );
  const [blueprintIntensity, setBlueprintIntensity] = useState<FocusMorningIntensity>(
    disciplinePrefs?.defaultMorningIntensity || 'standar'
  );

  const blueprintPreview = useMemo(
    () => generateMorningBlueprintBlocks(blueprintStart, blueprintIntensity),
    [blueprintStart, blueprintIntensity]
  );

  useEffect(() => {
    if (!openMenuTaskId) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuTaskId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [openMenuTaskId]);

  const habitByDate = useMemo(() => {
    const map = new Map<string, FocusHabitSummary>();
    habits.forEach((h) => map.set(h.dateKey, h));
    return map;
  }, [habits]);

  const datesWithTasks = useMemo(() => {
    const set = new Set<string>();
    tasks.forEach((t) => {
      if (t.scheduled_date) set.add(t.scheduled_date);
    });
    return set;
  }, [tasks]);

  const dateStrip = useMemo(
    () => getScheduleDateStrip(selectedDate, todayKey),
    [selectedDate, todayKey]
  );

  const todayTasks = useMemo(
    () => tasks.filter((t) => t.scheduled_date === todayKey),
    [tasks, todayKey]
  );

  const todayDoneCount = useMemo(
    () => todayTasks.filter((t) => t.kanban_status === 'done').length,
    [todayTasks]
  );

  const todayHabit = habitByDate.get(todayKey);

  const todayProgressPct = useMemo(() => {
    if (todayTasks.length === 0) return 0;
    return Math.round((todayDoneCount / todayTasks.length) * 100);
  }, [todayDoneCount, todayTasks.length]);

  const dayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.scheduled_date === selectedDate)
        .sort((a, b) => a.time_block.localeCompare(b.time_block)),
    [tasks, selectedDate]
  );

  const counts = useMemo(() => {
    return {
      all: dayTasks.length,
      todo: dayTasks.filter((t) => t.kanban_status === 'todo').length,
      in_progress: dayTasks.filter((t) => t.kanban_status === 'in_progress').length,
      done: dayTasks.filter((t) => t.kanban_status === 'done').length,
    };
  }, [dayTasks]);

  const filteredTasks = useMemo(() => {
    if (statusFilter === 'all') return dayTasks;
    return dayTasks.filter((t) => t.kanban_status === statusFilter);
  }, [dayTasks, statusFilter]);

  const computedDurationMinutes = useMemo(
    () => computeTimeDurationMinutes(startTime, endTime),
    [startTime, endTime]
  );
  const isTimeValid = computedDurationMinutes > 0;

  const openAddForm = () => {
    const suggested = suggestDefaultTimeRange(tasks, selectedDate);
    setEditingTaskId(null);
    setActivityTitle('');
    setLinkedScriptId('');
    setCategory('produksi_batch');
    setFormDate(selectedDate);
    setStartTime(suggested.start);
    setEndTime(suggested.end);
    setIsFormOpen(true);
  };

  const openEditForm = (task: FocusScheduleTask) => {
    const parsed = parseTimeBlock(task.time_block);
    const matchedScript = linkableScripts.find((s) => s.content_id === task.content_id);
    setEditingTaskId(task.schedule_id);
    setActivityTitle(task.product_title);
    setLinkedScriptId(matchedScript ? matchedScript.content_id : '');
    setCategory(task.task_category || 'produksi_batch');
    setFormDate(task.scheduled_date || selectedDate);
    setStartTime(parsed?.start || '09:00');
    setEndTime(parsed?.end || '10:00');
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingTaskId(null);
  };

  const handleScriptChange = (nextScriptId: string) => {
    setLinkedScriptId(nextScriptId);
    if (!activityTitle.trim() && nextScriptId) {
      const found = linkableScripts.find((s) => s.content_id === nextScriptId);
      if (found) {
        setActivityTitle(found.product_title || found.script_title);
      }
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTimeValid) return;

    const matchedScript = linkableScripts.find((s) => s.content_id === linkedScriptId);
    const title = (activityTitle.trim() || matchedScript?.product_title || '').trim();
    if (!title) return;

    const timeBlock = formatTimeBlock(startTime, endTime);
    const clampedDuration = Math.min(240, Math.max(1, computedDurationMinutes));

    if (editingTaskId) {
      onUpdateTask(editingTaskId, {
        ...(matchedScript
          ? {
              content_id: matchedScript.content_id,
              content_mode: matchedScript.content_mode,
            }
          : {}),
        product_title: title,
        task_category: category,
        scheduled_date: formDate,
        time_block: timeBlock,
        focus_duration_minutes: clampedDuration,
      });
    } else {
      const contentId = matchedScript
        ? matchedScript.content_id
        : sanitizeFirestoreDocId(`manual_${title}`, 'man');

      onAddTask({
        content_id: contentId,
        content_mode: matchedScript?.content_mode || 'affiliate',
        product_title: title,
        task_category: category,
        scheduled_date: formDate,
        time_block: timeBlock,
        focus_duration_minutes: clampedDuration,
      });
    }

    setSelectedDate(formDate);
    closeForm();
  };

  return (
    <div className="space-y-3.5" ref={menuContainerRef}>
      {/* 1. Header & Date Navigation */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base sm:text-lg font-extrabold text-[#0F1E45] dark:text-white tracking-tight">
            Jadwal Harian
          </h3>
          <span
            data-testid="focusflow-streak-count"
            className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400 tabular-nums shrink-0 whitespace-nowrap"
          >
            <Flame className="w-3.5 h-3.5 shrink-0" />
            <span>{currentStreak} hari beruntun</span>
          </span>
        </div>

        {/* Date Prev / Label / Next Bar */}
        <div className="flex items-center justify-between gap-2 bg-slate-50/90 dark:bg-zinc-900/60 border border-slate-200/75 dark:border-zinc-800 rounded-xl px-2 py-1.5">
          <button
            type="button"
            onClick={() => setSelectedDate(shiftDateKey(selectedDate, -1))}
            aria-label="Hari sebelumnya"
            className="w-9 h-9 rounded-lg hover:bg-white dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="min-w-0 flex items-center gap-2 justify-center flex-wrap text-center">
            <span className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white truncate">
              {selectedDate === todayKey
                ? `Hari Ini · ${formatIndoDateLabel(selectedDate)}`
                : formatIndoDateLabel(selectedDate)}
            </span>
            {selectedDate !== todayKey && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayKey)}
                className="text-[11px] font-bold text-[#1677FF] dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                Ke Hari Ini
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSelectedDate(shiftDateKey(selectedDate, 1))}
            aria-label="Hari berikutnya"
            className="w-9 h-9 rounded-lg hover:bg-white dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Horizontal 7-Day Quick Scroller */}
        <div
          role="group"
          aria-label="Pilih tanggal jadwal"
          className="grid grid-cols-7 gap-1"
        >
          {dateStrip.map((item) => {
            const isSelected = item.dateKey === selectedDate;
            const hasTasks = datesWithTasks.has(item.dateKey);
            return (
              <button
                key={item.dateKey}
                type="button"
                onClick={() => setSelectedDate(item.dateKey)}
                className={`min-h-[48px] py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#1677FF] text-white shadow-xs'
                    : item.isToday
                    ? 'bg-blue-50/80 dark:bg-sky-950/40 text-[#1677FF] dark:text-sky-300 hover:bg-blue-100/70'
                    : 'bg-white dark:bg-zinc-900/60 border border-slate-200/70 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800'
                }`}
              >
                <span className="text-[10px] font-semibold opacity-80 leading-none">
                  {item.dayShort}
                </span>
                <span className="text-xs font-extrabold tabular-nums leading-tight">
                  {item.dayNum}
                </span>
                <span
                  className={`w-1 h-1 rounded-full ${
                    hasTasks
                      ? isSelected
                        ? 'bg-white'
                        : 'bg-[#1677FF] dark:bg-sky-400'
                      : 'bg-transparent'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Ringkasan Konsistensi Hari Ini (Proportional Progress Bar) */}
      <div className="px-3.5 py-2.5 rounded-xl bg-slate-50/90 dark:bg-zinc-900/60 border border-slate-200/75 dark:border-zinc-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white">
            Konsistensi Hari Ini
          </span>
          <span className="text-xs sm:text-sm font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
            {todayTasks.length === 0
              ? 'Belum ada jadwal'
              : `${todayDoneCount}/${todayTasks.length} (${todayProgressPct}%)`}
          </span>
        </div>

        <div
          role="progressbar"
          aria-valuenow={todayDoneCount}
          aria-valuemin={0}
          aria-valuemax={Math.max(1, todayTasks.length)}
          aria-label={`Konsistensi hari ini ${todayDoneCount} dari ${todayTasks.length} jadwal`}
          className="h-2 w-full rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden"
        >
          <div
            style={{ width: `${todayProgressPct}%` }}
            className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500 transition-[width] duration-300"
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400">
          <span>Pertahankan konsistensi harianmu.</span>
          {(todayHabit?.completed_focus_minutes || 0) > 0 && (
            <span className="tabular-nums font-medium shrink-0">
              {todayHabit?.completed_focus_minutes} mnt fokus
            </span>
          )}
        </div>
      </div>

      {/* 3. Tombol Utama Tambah Jadwal & Template Jadwal Pagi */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="focusflow-open-add-btn"
          onClick={() => {
            setIsBlueprintOpen(false);
            openAddForm();
          }}
          className="w-full h-11 sm:h-10 rounded-xl bg-[#1677FF] hover:bg-[#1262D6] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Tambah Jadwal</span>
        </button>

        <button
          type="button"
          data-testid="focusflow-morning-blueprint-btn"
          onClick={() => {
            setIsFormOpen(false);
            setIsBlueprintOpen((prev) => !prev);
          }}
          className="w-full h-11 sm:h-10 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 border border-amber-200/90 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Sunrise className="w-4 h-4 shrink-0" />
          <span>Jadwal Pagi Otomatis</span>
        </button>
      </div>

      {/* Panel Preview Jadwal Pagi Terstruktur */}
      {isBlueprintOpen && (
        <div
          data-testid="focusflow-morning-blueprint-panel"
          className="bg-white dark:bg-[#141A29] border border-amber-200 dark:border-amber-800/70 rounded-2xl p-4 space-y-3 shadow-sm animate-in fade-in duration-150"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-[#0F1E45] dark:text-white inline-flex items-center gap-1.5">
                <Sunrise className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Bagi Jadwal Pagi Terstruktur</span>
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Otomatis membuat 4 blok affiliate lengkap dengan jeda istirahat singkat.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsBlueprintOpen(false)}
              aria-label="Tutup panel jadwal pagi"
              className="w-8 h-8 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-bold text-slate-600 dark:text-zinc-300">
              Mulai jam:
            </label>
            <input
              type="time"
              value={blueprintStart}
              onChange={(e) => setBlueprintStart(e.target.value || '08:00')}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-xs font-bold tabular-nums text-slate-800 dark:text-white"
            />
            {(['07:00', '08:00', '09:00'] as const).map((presetTime) => (
              <button
                key={presetTime}
                type="button"
                onClick={() => setBlueprintStart(presetTime)}
                className={`h-8 px-2.5 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer transition-colors ${
                  blueprintStart === presetTime
                    ? 'bg-[#0F1E45] dark:bg-sky-500 text-white'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-200'
                }`}
              >
                {presetTime}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(['ringan', 'standar', 'intensif'] as const).map((id) => {
              const preset = MORNING_BLUEPRINT_PRESETS[id];
              const active = blueprintIntensity === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setBlueprintIntensity(id)}
                  className={`py-2 px-2 rounded-xl text-left border cursor-pointer transition-all ${
                    active
                      ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200'
                      : 'bg-slate-50/70 dark:bg-zinc-900/70 border-slate-200/80 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:border-slate-300'
                  }`}
                >
                  <span className="block text-[11px] font-extrabold leading-tight">
                    {preset.label.split(' ')[0]}
                  </span>
                  <span className="block text-[10px] opacity-80 mt-0.5 tabular-nums">
                    {preset.totalMinutesLabel}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 bg-slate-50/85 dark:bg-zinc-900/60 rounded-xl p-2.5">
            {blueprintPreview.map((block, idx) => {
              const meta = FOCUS_CATEGORY_META[block.task_category];
              return (
                <div
                  key={block.task_category}
                  className="flex items-start justify-between gap-2 text-xs py-1 border-b last:border-b-0 border-slate-200/60 dark:border-zinc-800/70"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-[#0F1E45] dark:text-white block leading-snug">
                      {idx + 1}. {block.product_title}
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-zinc-400">
                      {meta.shortLabel} · {block.focus_duration_minutes} mnt
                      {block.break_after_minutes > 0
                        ? ` → jeda ${block.break_after_minutes} mnt`
                        : ''}
                    </span>
                  </div>
                  <span className="text-[11px] font-bold font-mono tabular-nums text-[#1677FF] dark:text-sky-400 shrink-0">
                    {block.time_block}
                  </span>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="focusflow-apply-blueprint-btn"
            onClick={() => {
              onUpdateDisciplinePrefs?.({
                defaultMorningStartTime: blueprintStart,
                defaultMorningIntensity: blueprintIntensity,
              });
              if (onApplyMorningBlueprint) {
                onApplyMorningBlueprint(selectedDate, blueprintStart, blueprintIntensity);
              } else {
                blueprintPreview.forEach((block) => {
                  onAddTask({
                    content_id: sanitizeFirestoreDocId(
                      `morning_${selectedDate}_${block.task_category}`,
                      'morn'
                    ),
                    content_mode: 'affiliate',
                    product_title: block.product_title,
                    task_category: block.task_category,
                    scheduled_date: selectedDate,
                    time_block: block.time_block,
                    focus_duration_minutes: block.focus_duration_minutes,
                  });
                });
              }
              setIsBlueprintOpen(false);
            }}
            className="w-full h-10 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold cursor-pointer shadow-xs transition-colors"
          >
            Terapkan 4 Blok ke {selectedDate === todayKey ? 'Hari Ini' : formatIndoDateLabel(selectedDate)}
          </button>
        </div>
      )}

      {/* Form Tambah / Edit Jadwal */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmitForm}
          data-testid="focusflow-schedule-form"
          className="bg-white dark:bg-[#141A29] border border-blue-200 dark:border-sky-800/70 rounded-2xl p-4 space-y-3.5 shadow-sm animate-in fade-in duration-150"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-[#0F1E45] dark:text-white">
              {editingTaskId ? 'Edit Jadwal' : 'Tambah Jadwal Baru'}
            </h4>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Tutup form jadwal"
              className="w-9 h-9 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Nama Aktivitas */}
            <div className="sm:col-span-2 space-y-1">
              <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                Nama Aktivitas
              </label>
              <input
                type="text"
                value={activityTitle}
                onChange={(e) => setActivityTitle(e.target.value)}
                placeholder="Misal: Riset ide konten, rekam 3 video, edit video..."
                required={!linkedScriptId}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/50 dark:bg-zinc-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1677FF]"
              />
            </div>

            {/* Tautan Skrip Opsional */}
            {linkableScripts.length > 0 && (
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                  Tautkan Skrip (Opsional)
                </label>
                <select
                  value={linkedScriptId}
                  onChange={(e) => handleScriptChange(e.target.value)}
                  aria-label="Tautkan skrip KataKlip"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/50 dark:bg-zinc-900 text-xs font-medium text-slate-800 dark:text-zinc-100"
                >
                  <option value="">Aktivitas bebas (tanpa tautan skrip)</option>
                  {linkableScripts.map((opt) => (
                    <option key={opt.content_id} value={opt.content_id}>
                      [{opt.content_mode === 'creator' ? 'Kreator' : 'Affiliator'}] {opt.product_title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Tanggal */}
            <div className={linkableScripts.length > 0 ? 'space-y-1' : 'sm:col-span-2 space-y-1'}>
              <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                Tanggal
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value || todayKey)}
                  aria-label="Tanggal aktivitas"
                  className="w-full h-10 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/50 dark:bg-zinc-900 text-xs font-semibold text-slate-800 dark:text-zinc-100 tabular-nums"
                />
              </div>
            </div>

            {/* Waktu Mulai & Waktu Selesai */}
            <div className="sm:col-span-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                  Waktu Aktivitas
                </span>
                <span
                  data-testid="focusflow-duration-preview"
                  className={`text-xs font-bold tabular-nums ${
                    isTimeValid
                      ? 'text-[#1677FF] dark:text-sky-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {isTimeValid
                    ? `Durasi: ${formatDurationId(computedDurationMinutes)}`
                    : 'Waktu selesai harus lebih lambat dari mulai'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                    Waktu Mulai
                  </label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    aria-label="Waktu mulai"
                    required
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/50 dark:bg-zinc-900 text-xs sm:text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                    Waktu Selesai
                  </label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    aria-label="Waktu selesai"
                    required
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/50 dark:bg-zinc-900 text-xs sm:text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-0.5">
                <span className="block text-[11px] text-slate-400 dark:text-zinc-500">
                  Durasi cepat:
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {QUICK_DURATION_PRESETS.map((preset) => {
                    const active = computedDurationMinutes === preset.minutes;
                    return (
                      <button
                        key={preset.minutes}
                        type="button"
                        onClick={() => setEndTime(addMinutesToTimeStr(startTime, preset.minutes))}
                        className={`h-9 px-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center ${
                          active
                            ? 'bg-[#1677FF] text-white border-[#1677FF]'
                            : 'bg-slate-50 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-slate-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Kategori */}
            <div className="sm:col-span-2 space-y-1.5">
              <span className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                Kategori
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(Object.keys(FOCUS_CATEGORY_META) as FocusTaskCategory[]).map((catKey) => {
                  const meta = FOCUS_CATEGORY_META[catKey];
                  const active = category === catKey;
                  return (
                    <button
                      key={catKey}
                      type="button"
                      onClick={() => setCategory(catKey)}
                      className={`h-9 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer truncate ${
                        active
                          ? 'bg-[#0F1E45] text-white border-[#0F1E45] dark:bg-[#1677FF] dark:border-[#1677FF]'
                          : 'bg-slate-50 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-800 hover:border-slate-300'
                      }`}
                    >
                      {meta.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
            <button
              type="button"
              onClick={closeForm}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              data-testid="focusflow-add-block-btn"
              disabled={!isTimeValid || (!activityTitle.trim() && !linkedScriptId)}
              className="h-10 px-4 rounded-xl bg-[#1677FF] hover:bg-[#1262D6] disabled:opacity-45 text-white text-xs font-bold cursor-pointer shadow-xs transition-colors"
            >
              {editingTaskId ? 'Simpan Perubahan' : 'Simpan Jadwal'}
            </button>
          </div>
        </form>
      )}

      {/* 4. Filter Status */}
      <div
        role="tablist"
        aria-label="Filter status jadwal"
        className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/90 border border-slate-200/75 dark:border-zinc-800"
      >
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.id;
          const count = counts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`focusflow-filter-${tab.id}`}
              onClick={() => setStatusFilter(tab.id)}
              className={`h-9 sm:h-8 px-1 sm:px-2.5 rounded-lg text-[10px] min-[400px]:text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-0.5 sm:gap-1 cursor-pointer transition-all whitespace-nowrap min-w-0 ${
                active
                  ? 'bg-white dark:bg-[#141A29] text-[#1677FF] dark:text-sky-300 shadow-xs border border-slate-200/80 dark:border-zinc-700'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white border border-transparent'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] font-extrabold tabular-nums ${
                  active ? 'text-[#1677FF] dark:text-sky-300' : 'text-slate-400 dark:text-zinc-500'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* 5. Daftar Aktivitas (Touch-Friendly >= 40px Actions & Clean Unboxed Metadata) */}
      {filteredTasks.length === 0 ? (
        <div className="bg-white dark:bg-[#141A29] border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl py-10 px-4 text-center space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-zinc-800/80 text-slate-400 dark:text-zinc-500 mx-auto flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
          <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-zinc-200">
            {dayTasks.length === 0
              ? 'Belum ada aktivitas terjadwal pada tanggal ini.'
              : `Tidak ada aktivitas dengan status "${
                  STATUS_TABS.find((t) => t.id === statusFilter)?.label || ''
                }".`}
          </p>
          {dayTasks.length === 0 && !isFormOpen && (
            <button
              type="button"
              onClick={openAddForm}
              className="mt-1 h-9 px-4 rounded-xl bg-blue-50 dark:bg-sky-950/50 hover:bg-blue-100 text-[#1677FF] dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Jadwal Pertama</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5" data-testid="focusflow-schedule-list">
          {filteredTasks.map((task) => {
            const catMeta = FOCUS_CATEGORY_META[task.task_category] || FOCUS_CATEGORY_META.produksi_batch;
            const statusMeta = STATUS_LABEL_STYLE[task.kanban_status] || STATUS_LABEL_STYLE.todo;
            const parsedTime = parseTimeBlock(task.time_block);
            const durationText =
              parsedTime && parsedTime.durationMinutes > 0
                ? formatDurationId(parsedTime.durationMinutes)
                : task.focus_duration_minutes
                ? formatDurationId(task.focus_duration_minutes)
                : null;
            const isDone = task.kanban_status === 'done';
            const isMenuOpen = openMenuTaskId === task.schedule_id;

            return (
              <article
                key={task.schedule_id}
                data-testid={`focusflow-task-card-${task.schedule_id}`}
                className={`relative rounded-xl border p-3 sm:p-3.5 transition-colors flex items-start gap-3 ${statusMeta.cardClass}`}
              >
                {/* Left: 40x40 Touch-Friendly Completion Toggle */}
                <button
                  type="button"
                  onClick={() =>
                    onMoveKanban(task.schedule_id, isDone ? 'todo' : 'done')
                  }
                  title={isDone ? 'Tandai belum selesai' : 'Tandai selesai'}
                  aria-label="Selesai"
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    isDone
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-400 dark:text-zinc-500 hover:border-emerald-400 hover:text-emerald-600'
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                </button>

                {/* Middle: Title + Clean Unboxed Metadata */}
                <div className="min-w-0 flex-1 space-y-1">
                  <h4
                    className={`text-sm font-bold leading-snug break-words ${
                      isDone
                        ? 'text-slate-500 dark:text-zinc-400 line-through'
                        : 'text-[#0F1E45] dark:text-white'
                    }`}
                  >
                    {task.product_title}
                  </h4>

                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-zinc-200">
                      <Clock className="w-3.5 h-3.5 text-[#1677FF] shrink-0" />
                      <span>{task.time_block}</span>
                    </span>
                    {durationText && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{durationText}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{catMeta.shortLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-bold ${statusMeta.textClass}`}>
                      {statusMeta.label}
                    </span>
                  </div>
                </div>

                {/* Right: Primary Play CTA (>=40px) + Overflow Menu (>=40px) */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onLaunchVaultForTask(task.schedule_id)}
                    title="Mulai sesi fokus untuk aktivitas ini"
                    aria-label="Mulai"
                    className="h-10 px-2.5 sm:px-3 rounded-xl bg-blue-50 dark:bg-sky-950/50 text-[#1677FF] dark:text-sky-300 hover:bg-[#1677FF] hover:text-white inline-flex items-center justify-center gap-1 text-xs font-bold cursor-pointer transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                    <span className="hidden min-[400px]:inline">Mulai</span>
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenMenuTaskId((prev) =>
                          prev === task.schedule_id ? null : task.schedule_id
                        )
                      }
                      aria-expanded={isMenuOpen}
                      aria-label="Opsi jadwal lainnya"
                      title="Opsi jadwal lainnya"
                      className="w-10 h-10 rounded-xl border border-slate-200/90 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-500 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {isMenuOpen && (
                      <div
                        role="menu"
                        className="absolute right-0 top-full mt-1.5 w-44 bg-white dark:bg-[#1A2234] rounded-xl shadow-lg border border-slate-200 dark:border-zinc-700 p-1 z-30 animate-in fade-in zoom-in-95 duration-100"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuTaskId(null);
                            openEditForm(task);
                          }}
                          className="w-full h-10 px-2.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>Edit Jadwal</span>
                        </button>

                        {task.kanban_status === 'in_progress' && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuTaskId(null);
                              onMoveKanban(task.schedule_id, 'todo');
                            }}
                            className="w-full h-10 px-2.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>Kembalikan ke To Do</span>
                          </button>
                        )}

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuTaskId(null);
                            onDeleteTask(task.schedule_id);
                          }}
                          className="w-full h-10 px-2.5 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Hapus Jadwal</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
