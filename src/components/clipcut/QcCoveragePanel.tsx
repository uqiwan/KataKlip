/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Panel QC coverage pra-render + skor keselarasan per slot.
 * Ringkasan status selalu terlihat; rincian segmen & per slot ada di
 * lipatan detail agar tidak ramai. QC bersifat informasi saja dan tidak
 * pernah memblokir render.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { Rencana } from '../../types/clipcut';
import {
  buildSlotAlignmentRows,
  summarizeQcCoverage,
  type QcCoverageTone,
} from './qcCoverageView';

const TONE_BADGE: Record<QcCoverageTone, string> = {
  ok: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35',
  warn: 'bg-amber-500/20 text-amber-200 border-amber-400/35',
  swap: 'bg-orange-500/20 text-orange-200 border-orange-400/35',
  footage: 'bg-rose-500/20 text-rose-200 border-rose-400/35',
};

const TONE_TEXT: Record<QcCoverageTone, string> = {
  ok: 'text-emerald-300',
  warn: 'text-amber-300',
  swap: 'text-orange-300',
  footage: 'text-rose-300',
};

function ToneIcon({ tone }: { tone: QcCoverageTone }) {
  if (tone === 'ok') return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
  if (tone === 'swap') return <RefreshCw className="w-3.5 h-3.5 shrink-0" />;
  if (tone === 'footage') return <Camera className="w-3.5 h-3.5 shrink-0" />;
  return <AlertTriangle className="w-3.5 h-3.5 shrink-0" />;
}

interface QcCoveragePanelProps {
  rencana: Rencana | null | undefined;
  /** Buka lipatan detail sejak awal (mis. ada segmen perlu footage). */
  defaultExpanded?: boolean;
  /** Ketuk baris slot untuk memilih slot tersebut di editor. */
  onSelectSlot?: (slotIdx: number) => void;
  selectedSlotIdx?: number | null;
}

export const QcCoveragePanel: React.FC<QcCoveragePanelProps> = ({
  rencana,
  defaultExpanded = false,
  onSelectSlot,
  selectedSlotIdx = null,
}) => {
  const summary = useMemo(
    () => summarizeQcCoverage(rencana?.ringkasan?.qc_coverage_pra_render),
    [rencana?.ringkasan?.qc_coverage_pra_render]
  );
  const slotRows = useMemo(
    () => buildSlotAlignmentRows(rencana?.slot),
    [rencana?.slot]
  );
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!summary && slotRows.length === 0) return null;

  const countsText = summary
    ? [
        summary.counts.lolos > 0 ? `${summary.counts.lolos} lolos` : null,
        summary.counts.peringatan > 0 ? `${summary.counts.peringatan} peringatan` : null,
        summary.counts.perlu_swap > 0
          ? `${summary.counts.perlu_swap} perlu tukar klip`
          : null,
        summary.counts.perlu_footage > 0
          ? `${summary.counts.perlu_footage} perlu footage`
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div
      data-testid="clipcut-qc-coverage-panel"
      className="rounded-xl bg-white/5 border border-white/10 text-[11px] overflow-hidden"
    >
      <button
        type="button"
        data-testid="clipcut-qc-coverage-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-white/5 transition-colors"
      >
        <span className="flex items-center gap-1.5 min-w-0 font-bold text-white">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
          <span className="truncate">QC Coverage Pra-Render</span>
          {summary && (
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-extrabold shrink-0 ${TONE_BADGE[summary.tone]}`}
            >
              <ToneIcon tone={summary.tone} />
              {summary.statusLabel}
              {summary.skor != null ? ` · ${summary.skor}%` : ''}
            </span>
          )}
        </span>
        {expanded ? (
          <ChevronUp className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        )}
      </button>

      <div className="px-3 pb-2.5 space-y-1">
        {summary ? (
          <>
            <p className="text-zinc-300 leading-relaxed">{summary.ringkasan}</p>
            {countsText && (
              <p className="text-zinc-400 tabular-nums">
                {summary.totalSegmen} segmen: {countsText}
              </p>
            )}
          </>
        ) : (
          <p className="text-zinc-300 leading-relaxed">
            Skor keselarasan visual per slot tersedia; ringkasan coverage belum ada
            pada rencana ini.
          </p>
        )}
        <p className="text-zinc-500">QC tidak memblokir render — Anda tetap bisa lanjut.</p>
      </div>

      {expanded && (
        <div className="border-t border-white/10 px-3 py-2.5 space-y-3 max-h-[46dvh] overflow-y-auto overscroll-contain">
          {summary && summary.segmenBermasalah.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-bold text-zinc-200">Segmen yang perlu perhatian</div>
              {summary.segmenBermasalah.map((seg) => (
                <div
                  key={seg.key}
                  className="rounded-lg bg-black/25 border border-white/10 px-2.5 py-2 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white truncate">
                      {seg.label}
                      {seg.slotLabel ? (
                        <span className="font-medium text-zinc-400"> · {seg.slotLabel}</span>
                      ) : null}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-extrabold shrink-0 ${TONE_TEXT[seg.tone]}`}
                    >
                      <ToneIcon tone={seg.tone} />
                      {seg.statusLabel}
                    </span>
                  </div>
                  {seg.pesan && <p className="text-zinc-300 leading-relaxed">{seg.pesan}</p>}
                  {seg.shotDisarankan && (
                    <p className="text-amber-200/90 leading-relaxed">
                      <span className="font-bold">Shot disarankan:</span> {seg.shotDisarankan}
                    </p>
                  )}
                  {(seg.kandidatLayak != null || seg.kebutuhanDetik != null) && (
                    <p className="text-zinc-500 tabular-nums">
                      Kandidat layak berbeda: {seg.kandidatLayak ?? '—'}
                      {seg.durasiLayakDetik != null && seg.kebutuhanDetik != null
                        ? ` · durasi layak ${seg.durasiLayakDetik.toFixed(1)} dtk dari kebutuhan ${seg.kebutuhanDetik.toFixed(1)} dtk`
                        : ''}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {summary && summary.segmenBermasalah.length === 0 && (
            <p className="text-emerald-200">
              Semua segmen lolos: kandidat layak berbeda tersedia dengan durasi cukup.
            </p>
          )}

          {slotRows.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-bold text-zinc-200">Skor keselarasan per slot</div>
              <div className="divide-y divide-white/5 rounded-lg bg-black/25 border border-white/10">
                {slotRows.map((row) => {
                  const isSelected = selectedSlotIdx === row.index;
                  const content = (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="font-bold text-white shrink-0">{row.slotLabel}</span>
                          <span className="text-zinc-400 truncate">{row.struktur}</span>
                        </span>
                        {row.alasan && (
                          <span className="block text-zinc-400 leading-snug mt-0.5">
                            {row.alasan}
                          </span>
                        )}
                        {row.komponen.length > 0 && (
                          <span className="block text-zinc-500 tabular-nums mt-0.5">
                            {row.komponen
                              .map((k) => `${k.label} ${k.percent}%`)
                              .join(' · ')}
                          </span>
                        )}
                      </span>
                      <span
                        className={`font-extrabold tabular-nums shrink-0 ${
                          row.score.gagalSyarat
                            ? 'text-rose-300'
                            : row.score.percent != null && row.score.percent < 55
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                        }`}
                      >
                        {row.score.label}
                      </span>
                    </>
                  );
                  const rowClass = `w-full px-2.5 py-2 flex items-start justify-between gap-2 text-left ${
                    isSelected ? 'bg-sky-500/15' : ''
                  }`;
                  return onSelectSlot ? (
                    <button
                      key={row.index}
                      type="button"
                      data-testid={`clipcut-qc-slot-row-${row.index}`}
                      onClick={() => onSelectSlot(row.index)}
                      className={`${rowClass} cursor-pointer hover:bg-white/5 transition-colors`}
                    >
                      {content}
                    </button>
                  ) : (
                    <div key={row.index} className={rowClass}>
                      {content}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
