/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { GenerationConfig } from '../types/index.ts';
import { SCRIPT_STRUCTURES, resolveScriptStructureId } from './scriptStructures.ts';

export type AdvancedConfigGroupTab = 'flow' | 'delivery' | 'offer';

export interface ScriptDirectiveChip {
  id: string;
  label: string;
  instruction: string;
}

export const SCRIPT_DIRECTIVE_CHIPS: readonly ScriptDirectiveChip[] = [
  {
    id: 'focus-promo',
    label: '+ Fokus promo hari ini',
    instruction: 'Fokus tonjolkan promo potongan harga dan nilai hemat hari ini.',
  },
  {
    id: 'casual-tone',
    label: '+ Bahasa santai & akrab',
    instruction: 'Gunakan bahasa ngobrol sehari-hari yang santai, akrab, dan tidak kaku.',
  },
  {
    id: 'best-variant',
    label: '+ Sorot varian terlaris',
    instruction: 'Sebutkan keunggulan varian paling diminati dan cocok untuk pemakaian rutin.',
  },
] as const;

export function appendScriptInstruction(current: string, addition: string): string {
  const trimmed = current.trim();
  const cleanAddition = addition.trim();
  if (!cleanAddition) return current;
  if (!trimmed) return cleanAddition;
  if (trimmed.toLowerCase().includes(cleanAddition.toLowerCase())) {
    return current;
  }
  return `${current.replace(/\s+$/, '')} ${cleanAddition}`;
}

export interface LiveOutlineStep {
  indexLabel: string;
  timeRange: string;
  title: string;
  detail: string;
}

function formatSegmentLabel(segmentName: string): string {
  const upper = segmentName.toUpperCase();
  if (upper.includes('HOOK')) return 'Hook Pembuka';
  if (upper.includes('REVEAL')) return 'Kenalkan Produk';
  if (upper.includes('DEMO') || upper.includes('PROOF') || upper.includes('SOLUTION')) {
    return 'Demo & Bukti';
  }
  if (upper.includes('BENEFIT') || upper.includes('PAYOFF') || upper.includes('BRIDGE')) {
    return 'Manfaat & Hasil';
  }
  if (upper.includes('CTA')) return 'Penutup & CTA';
  return segmentName;
}

export function buildLiveScriptOutlinePreview(config: GenerationConfig): LiveOutlineStep[] {
  const structureId = resolveScriptStructureId(config.scriptStructure);
  const structure =
    SCRIPT_STRUCTURES.find((s) => s.id === structureId) || SCRIPT_STRUCTURES[0];
  const totalSec = Math.max(15, config.durationSeconds || 60);

  let cursor = 0;
  return structure.segments.map((seg, idx) => {
    const isLast = idx === structure.segments.length - 1;
    const segDuration = isLast
      ? Math.max(2, totalSec - cursor)
      : Math.max(2, Math.round(totalSec * seg.ratio));
    const startSec = cursor;
    const endSec = isLast ? totalSec : Math.min(totalSec, startSec + segDuration);
    cursor = endSec;

    const title = formatSegmentLabel(seg.segmentName);
    let detail = seg.overlayHint;

    if (idx === 0 && config.hookType && config.hookType !== 'Auto') {
      detail = `Hook: ${config.hookType}`;
    } else if (
      (title === 'Demo & Bukti' || seg.segmentName.includes('DEMO')) &&
      config.demoMethod &&
      config.demoMethod !== 'Auto'
    ) {
      detail = `Visual: ${config.demoMethod}`;
    } else if (isLast && config.ctaType && config.ctaType !== 'Auto') {
      detail = config.ctaType;
    }

    return {
      indexLabel: String(idx + 1).padStart(2, '0'),
      timeRange: `${startSec}–${endSec} dtk`,
      title,
      detail,
    };
  });
}
