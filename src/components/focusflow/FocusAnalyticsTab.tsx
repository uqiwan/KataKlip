/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Eye,
  EyeOff,
  Film,
  Instagram,
  Loader2,
  MousePointerClick,
  PlugZap,
  RefreshCw,
  TrendingUp,
  Video,
  Webhook,
  X,
} from 'lucide-react';
import type {
  FocusAnalyticsIntegration,
  FocusConnectorId,
  FocusPlatformConnector,
  FocusPlatformId,
  FocusScheduleTask,
} from '../../types/focusFlow';
import {
  type EvaluasiPeriod,
  FOCUS_CATEGORY_META,
  buildViewsLineSeries,
  computeEvaluasiStats,
  evaluateCampaignPerformance,
  formatCompactMetricNumber,
  toPrdIntegrationJson,
} from '../../utils/focusFlowHelpers';
import { fetchApiWithFallback } from '../../utils/api';

interface FocusAnalyticsTabProps {
  tasks: FocusScheduleTask[];
  connectors: FocusPlatformConnector[];
  connectorTokens: Record<string, string>;
  onSaveConnector: (connector: FocusPlatformConnector, rawToken?: string) => void;
  onApplySyncedAnalytics: (scheduleId: string, analytics: FocusAnalyticsIntegration) => void;
  onShowToast: (text: string, type?: 'success' | 'error' | 'info') => void;
}

type IntegrationAccordionKey = 'zero_code' | FocusConnectorId;

const PERIOD_OPTIONS: Array<{ id: EvaluasiPeriod; label: string }> = [
  { id: '7d', label: '7 Hari' },
  { id: '30d', label: '30 Hari' },
  { id: 'all', label: 'Semua' },
];

const CONNECTOR_LABELS: Record<
  FocusConnectorId,
  { name: string; idLabel: string; tokenLabel: string }
> = {
  tiktok: {
    name: 'TikTok',
    idLabel: 'Video ID TikTok',
    tokenLabel: 'Access Token TikTok Display API',
  },
  instagram: {
    name: 'Instagram',
    idLabel: 'Media ID Reels / Post',
    tokenLabel: 'Instagram Graph Access Token',
  },
  youtube: {
    name: 'YouTube',
    idLabel: 'Video ID atau URL Shorts',
    tokenLabel: 'YouTube Data API v3 Key / Token',
  },
  webhook: {
    name: 'Make.com / Zapier',
    idLabel: 'Campaign / Target ID (opsional)',
    tokenLabel: 'Bearer Secret (opsional)',
  },
};

const PLATFORM_DISPLAY: Record<FocusPlatformId, string> = {
  tiktok: 'TikTok',
  instagram: 'Instagram',
  youtube: 'YouTube',
};

export const FocusAnalyticsTab: React.FC<FocusAnalyticsTabProps> = ({
  tasks,
  connectors,
  connectorTokens,
  onSaveConnector,
  onApplySyncedAnalytics,
  onShowToast,
}) => {
  const [period, setPeriod] = useState<EvaluasiPeriod>('7d');
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>(
    tasks[0]?.schedule_id || ''
  );
  const [syncingPlatform, setSyncingPlatform] = useState<FocusConnectorId | null>(null);
  const [pullingWebhooks, setPullingWebhooks] = useState<boolean>(false);
  const [visibleTokens, setVisibleTokens] = useState<Record<string, boolean>>({});
  const [jsonTask, setJsonTask] = useState<FocusScheduleTask | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState<boolean>(false);
  const [isIntegrationsExpanded, setIsIntegrationsExpanded] = useState<boolean>(false);
  const [openAccordion, setOpenAccordion] = useState<IntegrationAccordionKey | null>(null);
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);

  // Sync default selectedScheduleId automatically when Cloud Sync populates tasks
  useEffect(() => {
    if (tasks.length === 0) {
      if (selectedScheduleId !== '') setSelectedScheduleId('');
      return;
    }
    const stillExists = tasks.some((t) => t.schedule_id === selectedScheduleId);
    if (!selectedScheduleId || !stillExists) {
      setSelectedScheduleId(tasks[0].schedule_id);
    }
  }, [tasks, selectedScheduleId]);

  const webhookChannelToken = useMemo(() => {
    const STORAGE_KEY = 'gagaswara_ff_webhook_channel_v1';
    try {
      const existing = localStorage.getItem(STORAGE_KEY) || '';
      if (/^[A-Za-z0-9_-]{16,64}$/.test(existing)) {
        return existing;
      }
      const bytes = new Uint8Array(16);
      if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
        window.crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < bytes.length; i++) {
          bytes[i] = Math.floor(Math.random() * 256);
        }
      }
      const generated = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(STORAGE_KEY, generated);
      return generated;
    } catch {
      return `ffch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    }
  }, []);

  const inboundWebhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/focusflow/webhook?channel=${encodeURIComponent(webhookChannelToken)}`
      : `/api/focusflow/webhook?channel=${encodeURIComponent(webhookChannelToken)}`;

  const stats = useMemo(
    () => computeEvaluasiStats(tasks, period),
    [tasks, period]
  );

  const lineSeries = useMemo(
    () => buildViewsLineSeries(tasks, period),
    [tasks, period]
  );

  const totalPlatformViews =
    stats.byPlatform.tiktok + stats.byPlatform.instagram + stats.byPlatform.youtube;

  const maxPlatformViews = Math.max(
    1,
    stats.byPlatform.tiktok,
    stats.byPlatform.instagram,
    stats.byPlatform.youtube
  );

  const connectedPlatformsCount = useMemo(
    () => connectors.filter((c) => Boolean(c.enabled || c.lastSynced || c.hasToken)).length,
    [connectors]
  );

  const evaluatedTasks = useMemo(() => {
    return [...tasks]
      .map((task) => ({
        task,
        evalResult: evaluateCampaignPerformance(task),
      }))
      .sort((a, b) => {
        const scoreA = a.evalResult?.score ?? -1;
        const scoreB = b.evalResult?.score ?? -1;
        if (scoreB !== scoreA) return scoreB - scoreA;
        const viewsA = a.task.analytics_integration?.metrics.views ?? -1;
        const viewsB = b.task.analytics_integration?.metrics.views ?? -1;
        return viewsB - viewsA;
      });
  }, [tasks]);

  const toggleAccordion = (key: IntegrationAccordionKey) => {
    setOpenAccordion((prev) => (prev === key ? null : key));
  };

  const handleSyncConnector = async (connector: FocusPlatformConnector) => {
    const targetTask =
      tasks.find((t) => t.schedule_id === selectedScheduleId) || tasks[0];
    if (!targetTask) {
      onShowToast('Buat minimal 1 jadwal blok skrip di Tab Jadwal untuk menautkan metrik.', 'info');
      return;
    }

    const token = connectorTokens[connector.platform] || '';
    setSyncingPlatform(connector.platform);
    try {
      const res = await fetchApiWithFallback('/api/focusflow/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: connector.platform,
          accessToken: token,
          targetId: connector.targetId || '',
          accountHandle: connector.accountHandle || '',
          webhookUrl: connector.webhookUrl || '',
          scheduleId: targetTask.schedule_id,
          contentId: targetTask.content_id,
          productTitle: targetTask.product_title,
          targetPlatform:
            connector.platform === 'webhook' ? 'tiktok' : connector.platform,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Gagal sinkronisasi API.');
      }
      if (data?.analytics) {
        onApplySyncedAnalytics(targetTask.schedule_id, data.analytics);
        onSaveConnector(
          {
            ...connector,
            enabled: true,
            lastSynced: data.analytics.last_synced,
            lastStatus: 'Sinkron berhasil',
            updatedAt: new Date().toISOString(),
          },
          token
        );
        onShowToast(data.message || 'Metrik berhasil disinkronkan!', 'success');
      }
    } catch (err: any) {
      onSaveConnector(
        {
          ...connector,
          lastStatus: (err?.message || 'Gagal sinkron').slice(0, 120),
          updatedAt: new Date().toISOString(),
        },
        token
      );
      onShowToast(err?.message || 'Gagal menyinkronkan API.', 'error');
    } finally {
      setSyncingPlatform(null);
    }
  };

  const handlePullInboundWebhooks = async () => {
    setPullingWebhooks(true);
    try {
      const res = await fetchApiWithFallback(
        `/api/focusflow/webhook-events?channel=${encodeURIComponent(webhookChannelToken)}`,
        {
          method: 'GET',
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Gagal mengambil event webhook.');
      }
      const events = Array.isArray(data?.events) ? data.events : [];
      if (events.length === 0) {
        onShowToast('Belum ada payload masuk dari webhook Make.com / Zapier.', 'info');
        return;
      }

      let applied = 0;
      for (const ev of events) {
        const match = tasks.find(
          (t) =>
            (ev.schedule_id && t.schedule_id === ev.schedule_id) ||
            (ev.content_id && t.content_id === ev.content_id)
        );
        if (match && ev.analytics_integration) {
          onApplySyncedAnalytics(match.schedule_id, ev.analytics_integration);
          applied++;
        }
      }

      if (applied > 0) {
        onShowToast(`${applied} metrik dari webhook otomasi diterapkan!`, 'success');
      } else {
        onShowToast(
          `${events.length} event webhook ditemukan, pastikan schedule_id atau content_id cocok.`,
          'info'
        );
      }
    } catch {
      onShowToast('Gagal mengambil event webhook.', 'error');
    } finally {
      setPullingWebhooks(false);
    }
  };

  const handleCopyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(inboundWebhookUrl);
      setCopiedWebhook(true);
      window.setTimeout(() => setCopiedWebhook(false), 1800);
      onShowToast('URL Inbound Webhook disalin!', 'success');
    } catch {
      onShowToast('Salin URL secara manual dari kolom.', 'info');
    }
  };

  // Line Chart SVG geometry
  const chartGeometry = useMemo(() => {
    if (lineSeries.length === 0) return null;
    const width = 360;
    const height = 165;
    const padLeft = 40;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxViews = Math.max(10, ...lineSeries.map((p) => p.views));
    const step = lineSeries.length > 1 ? plotW / (lineSeries.length - 1) : 0;

    const coords = lineSeries.map((pt, idx) => {
      const x =
        lineSeries.length === 1 ? padLeft + plotW / 2 : padLeft + idx * step;
      const ratio = pt.views / maxViews;
      const y = padTop + plotH - ratio * plotH;
      return { ...pt, x, y };
    });

    const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const areaPath =
      coords.length > 1
        ? `M ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
          coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ') +
          ` L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    const yTicks = [0, 0.33, 0.66, 1].map((r) => ({
      value: Math.round(maxViews * r),
      y: padTop + plotH - r * plotH,
    }));

    let xLabelIndices: number[] = [];
    if (coords.length <= 7) {
      xLabelIndices = coords.map((_, i) => i);
    } else {
      const targetCount = 5;
      const stride = Math.max(1, Math.floor((coords.length - 1) / (targetCount - 1)));
      const set = new Set<number>([0, coords.length - 1]);
      for (let i = stride; i < coords.length - 1; i += stride) {
        set.add(i);
      }
      xLabelIndices = Array.from(set).sort((a, b) => a - b);
    }

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      plotW,
      plotH,
      coords,
      polylinePoints,
      areaPath,
      yTicks,
      xLabelIndices,
    };
  }, [lineSeries]);

  const activePoint =
    hoveredPointIdx !== null && chartGeometry?.coords[hoveredPointIdx]
      ? chartGeometry.coords[hoveredPointIdx]
      : null;

  const renderDeltaBadge = (
    val: number | null,
    suffix: string,
    hasPositiveMeaning = true
  ) => {
    if (val === null) return null;
    if (val === 0) {
      return (
        <p className="text-[11px] font-medium text-slate-400 dark:text-zinc-500 mt-1">
          Sama seperti periode lalu
        </p>
      );
    }
    const isUp = val > 0;
    const colorClass =
      isUp && hasPositiveMeaning
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-rose-600 dark:text-rose-400';
    return (
      <p className={`text-[11px] font-semibold mt-1 tabular-nums ${colorClass}`}>
        {isUp ? '↑' : '↓'} {Math.abs(val).toString().replace('.', ',')}
        {suffix} dari periode lalu
      </p>
    );
  };

  const renderPlatformIcon = (platform: FocusConnectorId) => {
    switch (platform) {
      case 'tiktok':
        return <Film className="w-4 h-4 text-[#1677FF]" />;
      case 'instagram':
        return <Instagram className="w-4 h-4 text-rose-500" />;
      case 'youtube':
        return <Video className="w-4 h-4 text-amber-500" />;
      case 'webhook':
        return <Webhook className="w-4 h-4 text-violet-600 dark:text-violet-400" />;
    }
  };

  const cardSurface =
    'bg-white dark:bg-[#141A29] rounded-2xl shadow-[0_4px_20px_-8px_rgba(15,30,69,0.08)] border border-slate-100 dark:border-zinc-800/80';

  const selectedTaskForJson =
    tasks.find((t) => t.schedule_id === selectedScheduleId) || tasks[0] || null;

  return (
    <div className="space-y-4 pb-1">
      {/* 1. Ringkasan Performa */}
      <section className={`${cardSurface} p-4 space-y-3.5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white tracking-tight">
              Evaluasi Performa
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Periode evaluasi
            </p>
          </div>

          <div
            role="group"
            aria-label="Pilih periode evaluasi"
            className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-zinc-900"
          >
            {PERIOD_OPTIONS.map((opt) => {
              const active = period === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPeriod(opt.id);
                    setHoveredPointIdx(null);
                  }}
                  className={`h-8 sm:h-7 px-3 sm:px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#141A29] text-[#1677FF] dark:text-sky-300 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          {/* Total Views */}
          <div className="rounded-xl bg-slate-50/80 dark:bg-zinc-900/65 p-3 sm:p-3.5">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-zinc-400">
                Total Views
              </span>
              <Eye className="w-3.5 h-3.5 text-[#1677FF] shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#0F1E45] dark:text-white tabular-nums mt-1 leading-tight">
              {stats.totalViews.toLocaleString('id-ID')}
            </div>
            {renderDeltaBadge(stats.viewsDeltaPct, '%')}
          </div>

          {/* Average Engagement */}
          <div className="rounded-xl bg-slate-50/80 dark:bg-zinc-900/65 p-3 sm:p-3.5">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-zinc-400">
                Average Engagement
              </span>
              <Activity className="w-3.5 h-3.5 text-[#1677FF] shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#0F1E45] dark:text-white tabular-nums mt-1 leading-tight">
              {stats.avgEr.toFixed(1).replace('.', ',')}%
            </div>
            {renderDeltaBadge(stats.erDeltaPoints, '%')}
          </div>

          {/* Konversi Klik */}
          <div className="rounded-xl bg-slate-50/80 dark:bg-zinc-900/65 p-3 sm:p-3.5">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-zinc-400">
                Konversi Klik
              </span>
              <MousePointerClick className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#0F1E45] dark:text-white tabular-nums mt-1 leading-tight">
              {stats.totalClicks.toLocaleString('id-ID')}
            </div>
            {renderDeltaBadge(stats.clicksDeltaPct, '%')}
          </div>

          {/* Sesi Selesai */}
          <div className="rounded-xl bg-slate-50/80 dark:bg-zinc-900/65 p-3 sm:p-3.5">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-zinc-400">
                Sesi Selesai
              </span>
              <Award className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[#0F1E45] dark:text-white tabular-nums mt-1 leading-tight">
              {stats.completedFocusCount}
            </div>
            {stats.sessionsDelta !== null && stats.sessionsDelta !== 0 && (
              <p
                className={`text-[11px] font-semibold mt-1 tabular-nums ${
                  stats.sessionsDelta > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {stats.sessionsDelta > 0 ? '↑' : '↓'} {Math.abs(stats.sessionsDelta)} sesi dari periode lalu
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 2. Grafik Performa Konten (Line Chart) */}
      <section className={`${cardSurface} p-4 space-y-3`}>
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white tracking-tight">
            Tren Performa Konten
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Perkembangan views berdasarkan waktu
          </p>
        </div>

        {!chartGeometry ? (
          <div className="rounded-xl bg-slate-50/80 dark:bg-zinc-900/60 py-8 px-4 text-center space-y-1.5">
            <TrendingUp className="w-6 h-6 text-slate-300 dark:text-zinc-600 mx-auto" />
            <p className="text-xs font-bold text-slate-600 dark:text-zinc-300">
              Belum ada data views tersinkronisasi pada periode ini.
            </p>
            <p className="text-[11px] text-slate-400 dark:text-zinc-500 max-w-sm mx-auto">
              Buka Integrasi Lanjutan di bawah untuk menghubungkan akun media sosial Anda.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {activePoint ? (
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#1677FF] dark:text-sky-300 tabular-nums">
                <span>{activePoint.label}</span>
                <span aria-hidden="true">·</span>
                <span>{activePoint.views.toLocaleString('id-ID')} views</span>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                Ketuk titik pada grafik untuk melihat rincian views per tanggal.
              </p>
            )}

            <div className="w-full">
              <svg
                viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
                className="w-full h-auto overflow-visible select-none"
                role="img"
                aria-label="Grafik garis perkembangan views konten"
              >
                <defs>
                  <linearGradient id="focusViewsLineArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1677FF" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#1677FF" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {chartGeometry.yTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={chartGeometry.padLeft}
                      x2={chartGeometry.width - chartGeometry.padRight}
                      y1={tick.y}
                      y2={tick.y}
                      stroke="#E2E8F0"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                      className="dark:stroke-zinc-800"
                    />
                    <text
                      x={chartGeometry.padLeft - 6}
                      y={tick.y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 dark:fill-zinc-500 text-[9px] font-medium tabular-nums"
                    >
                      {formatCompactMetricNumber(tick.value)}
                    </text>
                  </g>
                ))}

                {chartGeometry.areaPath && (
                  <path
                    d={chartGeometry.areaPath}
                    fill="url(#focusViewsLineArea)"
                  />
                )}

                {chartGeometry.coords.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#1677FF"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={chartGeometry.polylinePoints}
                  />
                )}

                {/* Larger 14px tap hitbox on mobile/touch */}
                {chartGeometry.coords.map((pt, idx) => {
                  const isActive = hoveredPointIdx === idx;
                  return (
                    <g
                      key={pt.dateKey}
                      onMouseEnter={() => setHoveredPointIdx(idx)}
                      onMouseLeave={() => setHoveredPointIdx(null)}
                      onClick={() =>
                        setHoveredPointIdx((prev) => (prev === idx ? null : idx))
                      }
                      className="cursor-pointer"
                    >
                      <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isActive ? '5' : '3.4'}
                        fill={isActive ? '#10B981' : '#1677FF'}
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                    </g>
                  );
                })}

                {chartGeometry.xLabelIndices.map((idx) => {
                  const pt = chartGeometry.coords[idx];
                  if (!pt) return null;
                  return (
                    <text
                      key={`xl-${pt.dateKey}`}
                      x={pt.x}
                      y={chartGeometry.height - 6}
                      textAnchor="middle"
                      className="fill-slate-400 dark:fill-zinc-500 text-[9px] font-medium"
                    >
                      {pt.shortLabel}
                    </text>
                  );
                })}
              </svg>
            </div>
          </div>
        )}
      </section>

      {/* 3. Distribusi Views Platform (Bar Chart) */}
      <section className={`${cardSurface} p-4 space-y-3`}>
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white tracking-tight">
            Distribusi Views Platform
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Perbandingan performa TikTok, Instagram, dan YouTube
          </p>
        </div>

        {totalPlatformViews === 0 ? (
          <div className="rounded-xl bg-slate-50/80 dark:bg-zinc-900/60 py-8 px-4 text-center space-y-1.5">
            <BarChart3 className="w-6 h-6 text-slate-300 dark:text-zinc-600 mx-auto" />
            <p className="text-xs font-bold text-slate-600 dark:text-zinc-300">
              Belum ada data views platform untuk dibandingkan.
            </p>
            <p className="text-[11px] text-slate-400 dark:text-zinc-500 max-w-sm mx-auto">
              Data perbandingan TikTok, Instagram, dan YouTube akan muncul otomatis setelah Anda menyinkronkan konten.
            </p>
          </div>
        ) : (
          <div className="pt-2">
            <div className="relative h-44 flex items-end justify-around gap-4 px-3 sm:px-6 pt-6 pb-2 border-b border-slate-100 dark:border-zinc-800">
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-6 bottom-2 flex flex-col justify-between pointer-events-none"
              >
                {[0, 1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="w-full border-t border-dashed border-slate-200/80 dark:border-zinc-800"
                  />
                ))}
              </div>

              {(['tiktok', 'instagram', 'youtube'] as FocusPlatformId[]).map((plat) => {
                const val = stats.byPlatform[plat];
                const heightPct =
                  val > 0 ? Math.max(8, Math.round((val / maxPlatformViews) * 100)) : 0;

                return (
                  <div
                    key={plat}
                    className="relative z-10 flex-1 max-w-[84px] h-full flex flex-col items-center justify-end gap-1.5"
                  >
                    <span className="text-[11px] font-bold tabular-nums text-[#0F1E45] dark:text-white">
                      {val.toLocaleString('id-ID')}
                    </span>
                    <div className="w-full flex-1 flex items-end justify-center">
                      <div
                        style={{ height: `${heightPct}%` }}
                        title={`${PLATFORM_DISPLAY[plat]}: ${val.toLocaleString('id-ID')} views`}
                        className={`w-12 sm:w-14 rounded-t-xl transition-all duration-500 ${
                          val > 0
                            ? 'bg-[#3B82F6] hover:bg-[#1677FF]'
                            : 'bg-slate-200 dark:bg-zinc-800 h-1.5 rounded-full'
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-around gap-4 px-3 sm:px-6 pt-2">
              {(['tiktok', 'instagram', 'youtube'] as FocusPlatformId[]).map((plat) => (
                <div
                  key={plat}
                  className="flex-1 max-w-[84px] text-center text-xs font-semibold text-slate-600 dark:text-zinc-300"
                >
                  {PLATFORM_DISPLAY[plat]}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 4. Evaluasi Winning Campaign (Clean Creator View) */}
      <section className={`${cardSurface} p-4 space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white tracking-tight">
              Evaluasi Winning Campaign
            </h3>
          </div>
          <span className="text-[11px] font-bold text-slate-400 dark:text-zinc-500 tabular-nums">
            {evaluatedTasks.length} konten
          </span>
        </div>

        {evaluatedTasks.length === 0 ? (
          <div className="rounded-xl bg-slate-50/80 dark:bg-zinc-900/60 py-7 px-4 text-center space-y-1">
            <p className="text-xs font-bold text-slate-600 dark:text-zinc-300">
              Belum ada konten terjadwal untuk dievaluasi.
            </p>
            <p className="text-[11px] text-slate-400 dark:text-zinc-500">
              Tambahkan jadwal produksi di tab Jadwal lalu sinkronkan performanya.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {evaluatedTasks.map(({ task, evalResult }) => {
              const catMeta =
                FOCUS_CATEGORY_META[task.task_category] ||
                FOCUS_CATEGORY_META.produksi_batch;
              const analytics = task.analytics_integration;

              return (
                <div
                  key={task.schedule_id}
                  className="rounded-xl bg-slate-50/75 dark:bg-zinc-900/60 border border-slate-200/70 dark:border-zinc-800 p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-[#0F1E45] dark:text-white leading-snug break-words">
                        {task.product_title}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                        <span>
                          {analytics
                            ? `${PLATFORM_DISPLAY[analytics.platform]} · ${catMeta.shortLabel}`
                            : catMeta.shortLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        {evalResult ? (
                          <span
                            title={evalResult.reason}
                            className={`font-bold ${
                              evalResult.recommendation === 'maintain'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : evalResult.recommendation === 'stop'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {evalResult.recommendation === 'maintain'
                              ? 'Performa terbaik · Pertahankan'
                              : evalResult.label}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-zinc-500 font-medium">
                            Menunggu sinkronisasi
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  {analytics ? (
                    <div className="pt-2 border-t border-slate-200/60 dark:border-zinc-800 grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="block text-[10px] text-slate-400 dark:text-zinc-500">
                          Total Views
                        </span>
                        <span className="font-bold tabular-nums text-[#0F1E45] dark:text-white">
                          {analytics.metrics.views.toLocaleString('id-ID')}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-400 dark:text-zinc-500">
                          Engagement
                        </span>
                        <span className="font-bold tabular-nums text-[#0F1E45] dark:text-white">
                          {analytics.metrics.engagement_rate
                            .toFixed(1)
                            .replace('.', ',')}
                          %
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-slate-400 dark:text-zinc-500">
                          Konversi Klik
                        </span>
                        <span className="font-bold tabular-nums text-[#0F1E45] dark:text-white">
                          {analytics.metrics.conversion_clicks.toLocaleString('id-ID')}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                      Belum disinkronkan ke API platform.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Integrasi Lanjutan & Webhook (Collapsible Drawer, Default Collapsed) */}
      <section className={`${cardSurface} overflow-hidden`}>
        <button
          type="button"
          onClick={() => setIsIntegrationsExpanded((prev) => !prev)}
          aria-expanded={isIntegrationsExpanded}
          className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-zinc-900/40 cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-zinc-800 text-[#1677FF] flex items-center justify-center shrink-0">
              <PlugZap className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-extrabold text-[#0F1E45] dark:text-white tracking-tight">
                Integrasi Lanjutan & Webhook (Opsional)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                {connectedPlatformsCount > 0
                  ? `${connectedPlatformsCount} platform terhubung · Token API, Webhook & Skema JSON`
                  : 'Koneksi TikTok/IG/YouTube API, Webhook Make/Zapier & Skema JSON'}
              </p>
            </div>
          </div>

          <ChevronDown
            className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
              isIntegrationsExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        {isIntegrationsExpanded && (
          <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100 dark:border-zinc-800 animate-in fade-in duration-150">
            <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 border border-slate-100 dark:border-zinc-800 rounded-xl overflow-hidden bg-slate-50/40 dark:bg-zinc-900/30">
              {/* Target Konten Sinkronisasi */}
              <div>
                <button
                  type="button"
                  onClick={() => toggleAccordion('zero_code')}
                  aria-expanded={openAccordion === 'zero_code'}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-zinc-900/60 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PlugZap className="w-4 h-4 text-[#1677FF] shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white truncate">
                      Target Blok Konten
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                      {stats.syncedCount > 0 ? `${stats.syncedCount} tersinkron` : 'Pilih target'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                        openAccordion === 'zero_code' ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                </button>

                {openAccordion === 'zero_code' && (
                  <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 bg-white dark:bg-[#141A29] border-t border-slate-100 dark:border-zinc-800">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-300">
                        Target Blok Jadwal untuk Sinkronisasi
                      </label>
                      <select
                        value={selectedScheduleId}
                        onChange={(e) => setSelectedScheduleId(e.target.value)}
                        aria-label="Target blok skrip untuk sinkronisasi"
                        className="w-full h-10 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900 text-xs font-semibold text-slate-800 dark:text-zinc-100"
                      >
                        {tasks.length === 0 ? (
                          <option value="">Belum ada jadwal</option>
                        ) : (
                          tasks.map((t) => (
                            <option key={t.schedule_id} value={t.schedule_id}>
                              {t.product_title} ({t.time_block})
                            </option>
                          ))
                        )}
                      </select>
                    </div>

                    {selectedTaskForJson && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                          Pratinjau payload struktur JSON untuk integrasi eksternal
                        </span>
                        <button
                          type="button"
                          onClick={() => setJsonTask(selectedTaskForJson)}
                          className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-blue-50 text-xs font-bold text-slate-600 dark:text-zinc-300 hover:text-[#1677FF] inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                        >
                          <Code2 className="w-3.5 h-3.5" />
                          <span>Lihat JSON</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* TikTok, Instagram, YouTube, Make.com / Zapier */}
              {connectors.map((conn) => {
                const meta = CONNECTOR_LABELS[conn.platform];
                const tokenVal = connectorTokens[conn.platform] || '';
                const showTok = Boolean(visibleTokens[conn.platform]);
                const isBusy = syncingPlatform === conn.platform;
                const isOpen = openAccordion === conn.platform;
                const isConnected = Boolean(
                  conn.enabled || conn.lastSynced || conn.hasToken
                );

                return (
                  <div key={conn.platform}>
                    <button
                      type="button"
                      onClick={() => toggleAccordion(conn.platform)}
                      aria-expanded={isOpen}
                      className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-zinc-900/60 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {renderPlatformIcon(conn.platform)}
                        <span className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white truncate">
                          {meta.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[11px] font-bold ${
                            isConnected
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-zinc-500'
                          }`}
                        >
                          {isConnected ? 'Terhubung' : 'Belum terhubung'}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </div>
                    </button>

                    {isOpen && (
                      <div className="px-3.5 pb-3.5 pt-2.5 space-y-2.5 bg-white dark:bg-[#141A29] border-t border-slate-100 dark:border-zinc-800">
                        {conn.platform === 'webhook' && (
                          <div className="p-2.5 rounded-xl bg-violet-50/60 dark:bg-violet-950/25 border border-violet-200/70 dark:border-violet-800/50 space-y-2">
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold text-violet-900 dark:text-violet-200">
                                Inbound Webhook URL
                              </div>
                              <div className="text-[11px] font-mono text-slate-600 dark:text-zinc-300 truncate mt-0.5">
                                {inboundWebhookUrl}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleCopyWebhookUrl()}
                                className="px-3 h-8 rounded-lg bg-white dark:bg-zinc-900 border border-violet-300 dark:border-violet-700 text-[11px] font-bold text-violet-700 dark:text-violet-300 inline-flex items-center gap-1 cursor-pointer"
                              >
                                {copiedWebhook ? (
                                  <Check className="w-3 h-3" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>Salin URL</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handlePullInboundWebhooks()}
                                disabled={pullingWebhooks}
                                className="px-3 h-8 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`w-3 h-3 ${
                                    pullingWebhooks ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>Tarik Update</span>
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={conn.accountHandle || ''}
                            onChange={(e) =>
                              onSaveConnector(
                                {
                                  ...conn,
                                  accountHandle: e.target.value,
                                  updatedAt: new Date().toISOString(),
                                },
                                tokenVal
                              )
                            }
                            placeholder="@akun"
                            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900 text-xs text-slate-800 dark:text-zinc-100"
                          />
                          <input
                            type="text"
                            value={conn.targetId || ''}
                            onChange={(e) =>
                              onSaveConnector(
                                {
                                  ...conn,
                                  targetId: e.target.value,
                                  updatedAt: new Date().toISOString(),
                                },
                                tokenVal
                              )
                            }
                            placeholder={meta.idLabel}
                            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900 text-xs text-slate-800 dark:text-zinc-100"
                          />
                        </div>

                        {conn.platform === 'webhook' && (
                          <input
                            type="url"
                            value={conn.webhookUrl || ''}
                            onChange={(e) =>
                              onSaveConnector(
                                {
                                  ...conn,
                                  webhookUrl: e.target.value,
                                  updatedAt: new Date().toISOString(),
                                },
                                tokenVal
                              )
                            }
                            placeholder="Outbound Webhook URL (https://hook.eu1.make.com/...)"
                            className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900 text-xs text-slate-800 dark:text-zinc-100"
                          />
                        )}

                        <div className="relative">
                          <input
                            type={showTok ? 'text' : 'password'}
                            value={tokenVal}
                            onChange={(e) =>
                              onSaveConnector(
                                {
                                  ...conn,
                                  hasToken: Boolean(e.target.value.trim()),
                                  tokenHint: e.target.value.trim()
                                    ? `••••${e.target.value.trim().slice(-4)}`
                                    : '',
                                  updatedAt: new Date().toISOString(),
                                },
                                e.target.value
                              )
                            }
                            placeholder={meta.tokenLabel}
                            className="w-full h-10 pl-3 pr-10 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900 text-xs text-slate-800 dark:text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setVisibleTokens((prev) => ({
                                ...prev,
                                [conn.platform]: !prev[conn.platform],
                              }))
                            }
                            aria-label="Tampilkan atau sembunyikan token"
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {showTok ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-zinc-300 cursor-pointer min-h-[36px]">
                            <input
                              type="checkbox"
                              checked={Boolean(conn.autoSyncEnabled)}
                              onChange={(e) =>
                                onSaveConnector(
                                  {
                                    ...conn,
                                    autoSyncEnabled: e.target.checked,
                                    updatedAt: new Date().toISOString(),
                                  },
                                  tokenVal
                                )
                              }
                              className="accent-[#1677FF] rounded w-4 h-4"
                            />
                            <span>Auto-Sync</span>
                          </label>

                          <button
                            type="button"
                            data-testid={`focusflow-sync-${conn.platform}-btn`}
                            onClick={() => void handleSyncConnector(conn)}
                            disabled={isBusy}
                            className="h-9 px-3.5 rounded-xl bg-[#1677FF] hover:bg-[#1262D6] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                            <span>Sinkronkan</span>
                          </button>
                        </div>

                        {conn.lastStatus && (
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                            {conn.lastStatus}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* PRD Section 6 JSON Inspector Modal */}
      {jsonTask && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setJsonTask(null);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-bold text-[#0F1E45] dark:text-white">
                Skema JSON Integrasi FlowFocus
              </span>
              <button
                type="button"
                onClick={() => setJsonTask(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-4 text-[11px] font-mono bg-slate-950 text-emerald-300 overflow-x-auto max-h-80">
              {JSON.stringify(toPrdIntegrationJson(jsonTask), null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
