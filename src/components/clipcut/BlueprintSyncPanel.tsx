/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Layers,
  Music,
  XCircle,
} from 'lucide-react';
import type {
  BlueprintSyncAudit,
  PanduanVisualPreflightReport,
} from '../../../shared/clipcutBlueprintSync';
import type { SlotRencana, Stage4BlueprintSummary } from '../../types/clipcut';

interface BlueprintSyncPanelProps {
  preflight?: PanduanVisualPreflightReport | null;
  audit?: BlueprintSyncAudit | null;
  slots?: SlotRencana[];
  stage4Summary?: Stage4BlueprintSummary | null;
  defaultExpanded?: boolean;
  compact?: boolean;
  title?: string;
}

export const BlueprintSyncPanel: React.FC<BlueprintSyncPanelProps> = ({
  preflight,
  audit,
  slots,
  stage4Summary,
  defaultExpanded = false,
  compact = false,
  title = 'Panduan visual',
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!preflight && !audit && !(slots && slots.length > 0) && !stage4Summary) {
    return null;
  }

  const readyScore = preflight?.score ?? null;
  const warningCount =
    (audit?.warnings?.length ?? 0) +
    (preflight && !preflight.ready ? preflight.missingWarnings.length : 0);
  const hasCriticalWarning = Boolean(
    (audit && (!audit.has_blueprint || !audit.audio_confidence_high || audit.duration_alignment.status === 'mismatch')) ||
      (preflight && preflight.score < 50)
  );
  const badgeColor =
    readyScore != null
      ? preflight?.ready && !hasCriticalWarning
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
        : hasCriticalWarning
          ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
          : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
      : hasCriticalWarning
        ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';

  // G9: laporan sinkronisasi tanpa tindakan pengguna tidak ditampilkan;
  // prosesnya tetap berjalan di belakang layar. Detail dibuka eksplisit.
  if (!defaultExpanded && warningCount === 0 && !hasCriticalWarning) return null;
  const statusText =
    readyScore != null
      ? `${readyScore}% Siap`
      : audit?.has_blueprint
        ? warningCount > 0
          ? `${warningCount} Catatan`
          : 'Selaras'
        : 'Mode Manual';

  return (
    <div
      data-testid="blueprint-sync-panel"
      className={`rounded-xl border border-zinc-800/90 bg-zinc-900/75 text-zinc-100 overflow-hidden ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-zinc-800/50 transition-colors ${
          compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span className="font-bold truncate text-zinc-100">{title}</span>
          <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${badgeColor}`}>
            {statusText}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 text-zinc-400">
          {warningCount > 0 && !expanded && (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
          )}
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </div>
      </button>

      {expanded && (
        <div className={`border-t border-zinc-800/80 space-y-2.5 ${compact ? 'p-2.5' : 'p-3'}`}>
          {audit?.duration_alignment?.hasTarget && audit.duration_alignment.message && (
            <div
              className={`rounded-lg border px-2.5 py-2 flex items-start gap-2 ${
                audit.duration_alignment.status === 'aligned'
                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                  : audit.duration_alignment.status === 'slightly_off'
                    ? 'border-indigo-500/25 bg-indigo-500/10 text-indigo-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-semibold leading-snug">{audit.duration_alignment.message}</p>
                {audit.duration_alignment.recommendedTempoFactor &&
                  audit.duration_alignment.status !== 'aligned' && (
                    <p className="text-[10px] opacity-85">
                      Saran tempo VO: {audit.duration_alignment.recommendedTempoFactor}x
                    </p>
                  )}
              </div>
            </div>
          )}

          {audit?.vibe_recommendation && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 px-2.5 py-1.5 flex items-start gap-2 text-zinc-300">
              <Music className="w-3.5 h-3.5 mt-0.5 text-indigo-400 shrink-0" />
              <span className="leading-snug text-[11px]">
                <strong className="text-zinc-100">Nuansa Audio:</strong>{' '}
                BGM <span className="uppercase font-semibold text-indigo-300">{audit.vibe_recommendation.bgmMood}</span>
                {' · '}SFX <span className="uppercase font-semibold text-indigo-300">{audit.vibe_recommendation.sfxIntensity}</span>
                {' — '}
                {audit.vibe_recommendation.reason}
              </span>
            </div>
          )}

          {audit && audit.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 space-y-1">
              {audit.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5 text-amber-200 text-[11px] leading-snug">
                  <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0 text-amber-400" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {preflight && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                <span>Kesiapan 4 Bagian Panduan Visual</span>
                <span className="tabular-nums">{preflight.totalUsableClips} Klip Produk</span>
              </div>
              <div className={`grid gap-1.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
                {preflight.items.map((item) => {
                  const Icon =
                    item.status === 'ready'
                      ? CheckCircle2
                      : item.status === 'warning'
                        ? AlertTriangle
                        : XCircle;
                  const tone =
                    item.status === 'ready'
                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-200'
                      : item.status === 'warning'
                        ? 'border-amber-500/25 bg-amber-500/10 text-amber-200'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-200';
                  return (
                    <div key={item.pillar} className={`rounded-lg border px-2 py-1.5 space-y-0.5 ${tone}`}>
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 font-bold text-[11px]">
                          <Icon className="w-3 h-3 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        <span className="text-[10px] font-bold tabular-nums opacity-85">
                          {item.matchedCount} klip
                        </span>
                      </div>
                      <p className="text-[10px] opacity-80 leading-snug">
                        {item.suggestion || (item.sampleFiles.length > 0 ? item.sampleFiles.join(', ') : item.requirement)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {stage4Summary && stage4Summary.segments.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                <span>
                  Panduan Visual Tahap 4
                  {stage4Summary.structure_name ? ` · ${stage4Summary.structure_name}` : ''}
                </span>
                <span className="tabular-nums">{stage4Summary.segments.length} segmen</span>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                {stage4Summary.segments.map((seg, idx) => (
                  <div
                    key={`${seg.name}-${idx}`}
                    className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2 py-1.5 space-y-0.5 text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-indigo-300 truncate">
                        #{idx + 1} · {seg.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {seg.required_shot_type && (
                          <span className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[9px] font-bold">
                            {seg.required_shot_type}
                          </span>
                        )}
                        {seg.target_energy && (
                          <span className="px-1 py-0.5 rounded bg-indigo-500/20 text-indigo-200 text-[9px] font-bold uppercase">
                            {seg.target_energy}
                          </span>
                        )}
                      </div>
                    </div>
                    {seg.visual_direction && (
                      <p className="text-zinc-300 leading-snug">{seg.visual_direction}</p>
                    )}
                    {seg.overlay_text && (
                      <p className="text-amber-300/90 truncate" title={seg.overlay_text}>
                        Overlay: “{seg.overlay_text}”
                      </p>
                    )}
                    {seg.audio_note && (
                      <p className="text-zinc-400 truncate" title={seg.audio_note}>
                        Audio: {seg.audio_note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {slots && slots.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Peta Sinkronisasi Adegan ({slots.length} Slot)
              </div>
              <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                {slots.map((slot, idx) => (
                  <div
                    key={`${slot.indeks}-${idx}`}
                    className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2 py-1.5 space-y-0.5 text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-indigo-300 truncate">
                        #{idx + 1} · {slot.segmen_nama || slot.peran_alur || 'Adegan'}
                      </span>
                      <span className="text-zinc-400 tabular-nums shrink-0">
                        {Number(slot.durasi || 0).toFixed(1)}s
                        {typeof slot.target_duration_sec === 'number'
                          ? ` / ${slot.target_duration_sec.toFixed(1)}s`
                          : ''}
                      </span>
                    </div>
                    {slot.arahan_visual && (
                      <p className="text-zinc-400 truncate" title={slot.arahan_visual}>
                        Arahan: {slot.arahan_visual}
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2 text-zinc-200">
                      <span className="truncate font-medium" title={slot.video_file}>
                        Klip: {slot.video_file}
                      </span>
                      {slot.required_shot_type && (
                        <span className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[9px] font-bold shrink-0">
                          {slot.required_shot_type}
                        </span>
                      )}
                    </div>
                    {slot.overlay_segmen && (
                      <p className="text-amber-300/90 truncate" title={slot.overlay_segmen}>
                        Teks: “{slot.overlay_segmen}”
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
