/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CtaPosisi,
  HookPosisi,
  KandidatItem,
  MotionPresetId,
  Rencana,
  SlotRencana,
  SubtitlePosisi,
  TransisiGaya,
  WatermarkPosisi,
} from '../types/clipcut';
import { computeVisualCutBoundaries } from './clipcutProEditorRules';
import {
  computeSlotColorContinuityAdjustments,
  mapSlotTimeWithSpeedRamp,
  resolveSlotSpeedRampProfile,
} from '../../shared/clipcutCameraMotion';

export interface ActiveSlotPosition {
  slot: SlotRencana;
  slotIdx: number;
  localOffset: number;
  sourceTime: number;
  playbackRate: number;
  isAtSourceTail: boolean;
  maxSourceTime: number;
  boomerangReverse?: boolean;
}

export interface LiveOverlaySettings {
  hookAktif: boolean;
  hookText: string;
  hookWarna: 'kuning' | 'merah';
  hookGaya: 'box_kontras' | 'outline';
  hookPosisi?: HookPosisi;
  hookPosX?: number | null;
  hookPosY?: number | null;
  hookScale?: number | null;
  promoBadgeText: string;
  ctaAktif: boolean;
  ctaText: string;
  ctaAlasan: string;
  ctaAlasanAktif: boolean;
  ctaWarna: string;
  ctaPosisi?: CtaPosisi;
  ctaPosX?: number | null;
  ctaPosY?: number | null;
  ctaScale?: number | null;
  subAktif: boolean;
  subPosisi: SubtitlePosisi | 'tengah' | 'atas';
  subPosX?: number | null;
  subPosY?: number | null;
  subFontSize: number;
  watermarkText: string;
  watermarkPosisi: WatermarkPosisi | 'kiri_bawah' | 'kanan_bawah';
  progressBar: boolean;
  motionPreset?: MotionPresetId;
  transisiGaya?: TransisiGaya;
}

export interface LiveOverlayFrame {
  progressPct: number;
  showHook: boolean;
  hookText: string;
  showCta: boolean;
  ctaText: string;
  ctaAlasan: string;
  subtitleText: string;
  promoBadgeText: string;
  watermarkText: string;
}

export function clampNormalizedCoord(val: number | null | undefined, min = 0.08, max = 0.92, fallback = 0.5): number {
  if (val == null || !Number.isFinite(Number(val))) return fallback;
  return Math.max(min, Math.min(max, Number(Number(val).toFixed(4))));
}

export function resolveOverlayNormalizedPosition(
  kind: 'hook' | 'subtitle' | 'cta',
  settings: Partial<LiveOverlaySettings>
): { x: number; y: number; scale: number } {
  if (kind === 'hook') {
    const legacyY =
      settings.hookPosisi === 'tengah' ? 0.44 : settings.hookPosisi === 'bawah' ? 0.72 : 0.145;
    const rawScale = Number(settings.hookScale);
    return {
      x: clampNormalizedCoord(settings.hookPosX, 0.12, 0.88, 0.5),
      y: clampNormalizedCoord(settings.hookPosY, 0.08, 0.88, legacyY),
      scale: Number.isFinite(rawScale) ? Math.max(0.55, Math.min(2.0, Number(rawScale.toFixed(3)))) : 1,
    };
  }
  if (kind === 'subtitle') {
    let legacyY = 0.72;
    if (settings.subPosisi === 'atas') legacyY = 0.28;
    else if (settings.subPosisi === 'tengah') legacyY = 0.54;
    else if (settings.subPosisi === 'agak_atas') legacyY = 0.64;
    else if (settings.subPosisi === 'bawah') legacyY = 0.78;
    const rawFontSize = Number(settings.subFontSize);
    const subScale =
      Number.isFinite(rawFontSize) && rawFontSize > 0
        ? Number(Math.max(0.62, Math.min(1.63, rawFontSize / 54)).toFixed(3))
        : 1;
    return {
      x: clampNormalizedCoord(settings.subPosX, 0.12, 0.88, 0.5),
      y: clampNormalizedCoord(settings.subPosY, 0.1, 0.9, legacyY),
      scale: subScale,
    };
  }
  const legacyCtaY =
    settings.ctaPosisi === 'atas' ? 0.16 : settings.ctaPosisi === 'tengah' ? 0.5 : 0.75;
  const rawScale = Number(settings.ctaScale);
  return {
    x: clampNormalizedCoord(settings.ctaPosX, 0.12, 0.88, 0.5),
    y: clampNormalizedCoord(settings.ctaPosY, 0.1, 0.88, legacyCtaY),
    scale: Number.isFinite(rawScale) ? Math.max(0.55, Math.min(1.9, Number(rawScale.toFixed(3)))) : 1,
  };
}

/**
 * Formats seconds into compact editor timecode, e.g. `0:04.2`.
 */
export function formatTimecode(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00.0';
  const m = Math.floor(sec / 60);
  const rem = sec - m * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${m}:${String(whole).padStart(2, '0')}.${tenths}`;
}

/**
 * Computes total playable timeline duration from slots & audio duration.
 */
export function getTimelineTotalDuration(rencana: Rencana | null | undefined): number {
  if (!rencana) return 0;
  const slots = rencana.slot || [];
  if (slots.length === 0) return Math.max(0, Number(rencana.durasi_audio) || 0);
  const lastAkhir = Number(slots[slots.length - 1]?.akhir || 0);
  const sumDur = slots.reduce((acc, s) => acc + Math.max(0.25, Number(s.durasi) || 0), 0);
  const audioDur = Number(rencana.durasi_audio) || 0;
  return Math.max(0.25, lastAkhir || sumDur || audioDur);
}

/**
 * Mirrors `rehitungTimelineSlot` from server/clipcut/edl.ts for optimistic client updates.
 */
export function recomputeSlotTimings(
  slots: SlotRencana[],
  durasiAudio?: number,
  slowmoMaks = 1.35
): SlotRencana[] {
  if (!slots.length) return [];
  const capSlowmo = Math.min(1.35, Math.max(1.0, Number(slowmoMaks) || 1.35));
  const cloned = slots.map((s) => ({ ...s }));
  const sumExisting = cloned.reduce((acc, s) => acc + Math.max(0.25, Number(s.durasi) || 0), 0);
  const targetTotal =
    typeof durasiAudio === 'number' && Number.isFinite(durasiAudio) && durasiAudio > 0
      ? durasiAudio
      : sumExisting;

  let t = 0;
  cloned.forEach((s, i) => {
    s.indeks = i;
    let mulaiBaru: number;
    let akhirBaru: number;
    if (i === cloned.length - 1) {
      mulaiBaru = Number(t.toFixed(6));
      akhirBaru = Number(Math.max(mulaiBaru + 0.25, targetTotal).toFixed(6));
    } else {
      const dur = Math.max(0.25, Number(s.durasi) || 0.25);
      mulaiBaru = Number(t.toFixed(6));
      akhirBaru = Number((t + dur).toFixed(6));
    }
    s.mulai = mulaiBaru;
    s.akhir = akhirBaru;
    s.durasi = Number((akhirBaru - mulaiBaru).toFixed(6));
    const srcDur = Math.max(0.1, Number(s.sumber_durasi || s.durasi));
    s.faktor_slowmo = Number(Math.min(capSlowmo, Math.max(1.0, s.durasi / srcDur)).toFixed(6));
    t = akhirBaru;
  });
  return cloned;
}

/**
 * Gets known source video duration from `rencana.video_sumber`, falling back cleanly.
 */
export function getSourceVideoDuration(rencana: Rencana | null | undefined, videoId: number): number {
  const found = (rencana?.video_sumber || []).find((v) => Number(v.id) === Number(videoId));
  if (found && Number.isFinite(found.durasi) && found.durasi > 0) {
    return Number(found.durasi);
  }
  return 999;
}

/**
 * Optimistically applies a clip swap candidate to `rencana` so the live player updates immediately.
 */
export function applyOptimisticSwap(
  rencana: Rencana,
  slotIdx: number,
  kandidat: KandidatItem
): Rencana {
  const slots = rencana.slot || [];
  if (slotIdx < 0 || slotIdx >= slots.length) return rencana;

  const sourceVid = (rencana.video_sumber || []).find(
    (v) => Number(v.id) === Number(kandidat.video_id)
  );
  const sourceDur = getSourceVideoDuration(rencana, kandidat.video_id);
  const slotDur = Math.max(0.4, Number(slots[slotIdx].durasi) || 2);
  let start = Math.max(0, Math.min(Number(kandidat.sumber_mulai) || 0, Math.max(0, sourceDur - 0.35)));
  const minNeededSrc = slotDur / 1.35;
  let srcClipDur = Math.max(
    0.35,
    Math.min(
      Math.max(Number(kandidat.sumber_durasi) || slotDur, Math.min(slotDur, minNeededSrc)),
      Math.max(0.35, sourceDur - start)
    )
  );
  if (sourceDur < 990 && srcClipDur < minNeededSrc && start > 0 && sourceDur >= minNeededSrc) {
    start = Math.max(0, Number((sourceDur - minNeededSrc).toFixed(3)));
    srcClipDur = Math.max(0.35, Math.min(slotDur, sourceDur - start));
  }
  const needsBoomerang = sourceDur < 990 && srcClipDur * 1.35 < slotDur - 0.04 && srcClipDur >= 0.3;

  const nextSlots = slots.map((s, idx) => {
    if (idx === slotIdx) {
      const { manual_zoom: _mz, manual_pan_x: _mx, manual_pan_y: _my, ...rest } = s;
      return {
        ...rest,
        video_id: Number(kandidat.video_id),
        video_file: kandidat.video_file,
        ...(sourceVid?.path ? { video_path: sourceVid.path } : {}),
        ...(sourceVid?.role ? { kategori_media: sourceVid.role } : {}),
        sumber_mulai: Number(start.toFixed(6)),
        sumber_durasi: Number(srcClipDur.toFixed(6)),
        boomerang: needsBoomerang,
        hold_with_prev: false,
        visual_hold_group_id: null,
        alasan: kandidat.alasan || s.alasan,
      };
    }
    if (idx === slotIdx + 1 && s.hold_with_prev) {
      return { ...s, hold_with_prev: false, visual_hold_group_id: null };
    }
    return { ...s };
  });

  const recomputedSlots = recomputeSlotTimings(nextSlots, rencana.durasi_audio, 1.35);
  const contAdj = computeSlotColorContinuityAdjustments(recomputedSlots);
  const adjustedSlots = recomputedSlots.map((s, idx) => ({
    ...s,
    color_continuity_luma_delta: contAdj[idx]?.lumaDelta ?? 0,
    color_continuity_warmth_delta: contAdj[idx]?.warmthDelta ?? 0,
  }));

  return {
    ...rencana,
    slot: adjustedSlots,
  };
}

/**
 * Optimistically trims a slot's `sumber_mulai` (left edge) or `durasi` (right edge)
 * using the same clamping rules as `ubahMulaiDanDurasiSlot` in `server/clipcut/edl.ts`.
 */
export function applyOptimisticTrim(
  rencana: Rencana,
  slotIdx: number,
  edge: 'left' | 'right',
  deltaSec: number,
  opts?: { boomerang?: boolean | null }
): {
  nextRencana: Rencana;
  sumberMulai: number;
  durasi: number;
} {
  const slots = rencana.slot || [];
  const target = slots[slotIdx];
  if (!target) {
    return { nextRencana: rencana, sumberMulai: 0, durasi: 1 };
  }

  const durVid = getSourceVideoDuration(rencana, target.video_id);
  const nextSlots = slots.map((s) => ({ ...s }));
  const s = nextSlots[slotIdx];
  if (typeof opts?.boomerang === 'boolean') {
    s.boomerang = opts.boomerang;
  }
  const slowmoMaks = 1.35;

  if (edge === 'left') {
    const newStart = Math.max(
      0,
      Math.min(Number(s.sumber_mulai) + deltaSec, Math.max(0, durVid - 0.35))
    );
    s.sumber_mulai = Number(newStart.toFixed(3));
    return {
      nextRencana: {
        ...rencana,
        slot: recomputeSlotTimings(nextSlots, rencana.durasi_audio, slowmoMaks),
      },
      sumberMulai: s.sumber_mulai,
      durasi: s.durasi,
    };
  }

  // Right edge: adjust slot duration against neighbor slot (matching edl.ts min 0.6s)
  if (nextSlots.length > 1) {
    const neighborIdx = slotIdx + 1 < nextSlots.length ? slotIdx + 1 : slotIdx - 1;
    const neighbor = nextSlots[neighborIdx];
    const combined = Number(s.durasi) + Number(neighbor.durasi);
    const durMin = 0.6;
    const durBaru = Math.max(durMin, Math.min(Number(s.durasi) + deltaSec, combined - durMin));
    s.durasi = Number(durBaru.toFixed(3));
    neighbor.durasi = Number((combined - durBaru).toFixed(3));
    const effSrcNeed = durBaru / slowmoMaks;
    if (
      !s.boomerang &&
      durVid < 990 &&
      effSrcNeed > durVid - Number(s.sumber_mulai) &&
      Number(s.sumber_mulai) > 0
    ) {
      s.sumber_mulai = Number(Math.max(0, durVid - effSrcNeed).toFixed(3));
    }
    s.sumber_durasi = Number(
      Math.min(durBaru, Math.max(0.3, durVid - Number(s.sumber_mulai))).toFixed(3)
    );
  } else {
    const maxPlayable = durVid < 990 ? durVid * slowmoMaks : 999;
    const durBaru = Math.max(
      0.6,
      Math.min(
        Number(s.durasi) + deltaSec,
        s.boomerang ? Math.max(durVid, Number(s.durasi) + deltaSec) : maxPlayable
      )
    );
    s.durasi = Number(durBaru.toFixed(3));
    const effSrcNeed = durBaru / slowmoMaks;
    if (
      !s.boomerang &&
      durVid < 990 &&
      effSrcNeed > durVid - Number(s.sumber_mulai) &&
      Number(s.sumber_mulai) > 0
    ) {
      s.sumber_mulai = Number(Math.max(0, durVid - effSrcNeed).toFixed(3));
    }
    s.sumber_durasi = Number(
      Math.min(durBaru, Math.max(0.3, durVid - Number(s.sumber_mulai))).toFixed(3)
    );
  }

  return {
    nextRencana: {
      ...rencana,
      slot: recomputeSlotTimings(nextSlots, rencana.durasi_audio, slowmoMaks),
    },
    sumberMulai: s.sumber_mulai,
    durasi: s.durasi,
  };
}

/**
 * Optimistically reorders a slot from `fromIdx` to `toIdx`.
 */
export function applyOptimisticReorder(
  rencana: Rencana,
  fromIdx: number,
  toIdx: number
): Rencana {
  const slots = [...(rencana.slot || [])];
  if (
    fromIdx < 0 ||
    fromIdx >= slots.length ||
    toIdx < 0 ||
    toIdx >= slots.length ||
    fromIdx === toIdx
  ) {
    return rencana;
  }
  const [moved] = slots.splice(fromIdx, 1);
  slots.splice(toIdx, 0, moved);
  return {
    ...rencana,
    slot: recomputeSlotTimings(slots, rencana.durasi_audio),
  };
}

/**
 * Optimistically toggles `terkunci` on a slot.
 */
export function applyOptimisticLock(
  rencana: Rencana,
  slotIdx: number,
  terkunci: boolean
): Rencana {
  const slots = rencana.slot || [];
  if (slotIdx < 0 || slotIdx >= slots.length) return rencana;
  const nextSlots = slots.map((s, i) => (i === slotIdx ? { ...s, terkunci } : s));
  return { ...rencana, slot: nextSlots };
}

export function clampManualFraming(
  zoom?: number | null,
  panX?: number | null,
  panY?: number | null
): { zoom: number; panX: number; panY: number } {
  const rawZoom = Number(zoom);
  const safeZoom = Number.isFinite(rawZoom)
    ? Math.max(0.4, Math.min(2.5, Number(rawZoom.toFixed(3))))
    : 1.0;
  const rawX = Number(panX);
  const rawY = Number(panY);
  const safeX = Number.isFinite(rawX)
    ? Math.max(-0.4, Math.min(1.4, Number(rawX.toFixed(4))))
    : 0.5;
  const safeY = Number.isFinite(rawY)
    ? Math.max(-0.4, Math.min(1.4, Number(rawY.toFixed(4))))
    : 0.5;
  return { zoom: safeZoom, panX: safeX, panY: safeY };
}

/**
 * Optimistically updates manual zoom and X/Y pan focal coordinates on a slot.
 * Allows shrinking (<1.0x) and free XY repositioning even at 1.0x; clears only when reset near (1.0, 0.5, 0.5).
 */
export function applyOptimisticFraming(
  rencana: Rencana,
  slotIdx: number,
  manualZoom: number,
  manualPanX: number,
  manualPanY: number
): Rencana {
  const slots = rencana.slot || [];
  if (slotIdx < 0 || slotIdx >= slots.length) return rencana;
  const clamped = clampManualFraming(manualZoom, manualPanX, manualPanY);
  const isNeutral =
    Math.abs(clamped.zoom - 1.0) <= 0.015 &&
    Math.abs(clamped.panX - 0.5) <= 0.01 &&
    Math.abs(clamped.panY - 0.5) <= 0.01;
  const nextSlots = slots.map((s, i) => {
    if (i !== slotIdx) return s;
    if (isNeutral) {
      const { manual_zoom: _z, manual_pan_x: _x, manual_pan_y: _y, ...rest } = s;
      return rest as SlotRencana;
    }
    return {
      ...s,
      manual_zoom: clamped.zoom,
      manual_pan_x: clamped.panX,
      manual_pan_y: clamped.panY,
    };
  });
  return { ...rencana, slot: nextSlots };
}

/**
 * Optimistically deletes a slot and merges its duration & narration into its neighbor (matching `hapusSlot`).
 */
export function applyOptimisticDelete(rencana: Rencana, slotIdx: number): Rencana {
  const slots = [...(rencana.slot || [])];
  if (slots.length <= 1 || slotIdx < 0 || slotIdx >= slots.length) {
    return rencana;
  }
  const [removed] = slots.splice(slotIdx, 1);
  const targetIdx = slotIdx > 0 ? slotIdx - 1 : 0;
  const target = { ...slots[targetIdx] };
  target.durasi = Number((Number(target.durasi) + Number(removed.durasi)).toFixed(6));
  const teksA = String(target.teks_asli || '').trim();
  const teksB = String(removed.teks_asli || '').trim();
  target.teks_asli = slotIdx > 0 ? `${teksA} ${teksB}`.trim() : `${teksB} ${teksA}`.trim();
  const buktiSet = new Set([...(target.label_bukti || []), ...(removed.label_bukti || [])]);
  target.label_bukti = Array.from(buktiSet);
  slots[targetIdx] = target;

  return {
    ...rencana,
    slot: recomputeSlotTimings(slots, rencana.durasi_audio),
  };
}

/**
 * Optimistically splits one slot into two contiguous halves around `splitAtLocalSec`
 * (matching `pisahSlot` in `server/clipcut/edl.ts`).
 */
export function applyOptimisticSplit(
  rencana: Rencana,
  slotIdx: number,
  splitAtLocalSec?: number | null
): {
  nextRencana: Rencana;
  splitOk: boolean;
  reason?: string;
} {
  const slots = [...(rencana.slot || [])];
  if (slotIdx < 0 || slotIdx >= slots.length) {
    return { nextRencana: rencana, splitOk: false, reason: 'Indeks adegan tidak valid.' };
  }
  const s = slots[slotIdx];
  const dur = Number(s.durasi) || 0;
  if (dur < 0.8) {
    return {
      nextRencana: rencana,
      splitOk: false,
      reason: 'Adegan terlalu pendek untuk dipisah (min. 0.8 dtk).',
    };
  }

  const rawLocal =
    typeof splitAtLocalSec === 'number' && Number.isFinite(splitAtLocalSec)
      ? splitAtLocalSec
      : dur * 0.5;
  const splitLocal = Math.max(0.4, Math.min(dur - 0.4, rawLocal));
  const durA = Number(splitLocal.toFixed(6));
  const durB = Number((dur - durA).toFixed(6));
  const ratio = durA / dur;
  const globalSplit = Number(s.mulai || 0) + durA;

  let kataA = Array.isArray(s.kata) ? s.kata.map((k) => ({ ...k })) : [];
  let kataB: typeof kataA = [];
  let teksA = String(s.teks_asli || '').trim();
  let teksB = '';

  if (kataA.length >= 2) {
    const splitWordIdx = kataA.findIndex(
      (kw) => (Number(kw.mulai) + Number(kw.akhir)) * 0.5 >= globalSplit
    );
    const cutIdx =
      splitWordIdx <= 0 ? Math.max(1, Math.round(kataA.length * ratio)) : splitWordIdx;
    const clampedCut = Math.max(1, Math.min(kataA.length - 1, cutIdx));
    kataB = kataA.slice(clampedCut);
    kataA = kataA.slice(0, clampedCut);
    teksA = kataA.map((k) => k.kata).join(' ').trim();
    teksB = kataB.map((k) => k.kata).join(' ').trim();
  } else if (teksA) {
    const words = teksA.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      const cutIdx = Math.max(1, Math.min(words.length - 1, Math.round(words.length * ratio)));
      teksA = words.slice(0, cutIdx).join(' ');
      teksB = words.slice(cutIdx).join(' ');
    } else {
      teksB = teksA;
    }
    kataA = [];
    kataB = [];
  }

  const durVid = getSourceVideoDuration(rencana, s.video_id);
  const slowmo = Math.max(1.0, Number(s.faktor_slowmo) || 1.0);
  const srcMulaiA = Number(s.sumber_mulai || 0);
  const srcDurA = Number(
    Math.min(durA / slowmo, Math.max(0.3, durVid - srcMulaiA)).toFixed(6)
  );
  const rawSrcMulaiB = srcMulaiA + durA / slowmo;
  const srcMulaiB = Number(
    Math.max(0, Math.min(rawSrcMulaiB, Math.max(0, durVid - 0.35))).toFixed(6)
  );
  const srcDurB = Number(
    Math.min(durB / slowmo, Math.max(0.3, durVid - srcMulaiB)).toFixed(6)
  );

  const slotA: SlotRencana = {
    ...s,
    durasi: durA,
    akhir: Number((Number(s.mulai || 0) + durA).toFixed(6)),
    teks_asli: teksA || null,
    kata: kataA,
    sumber_durasi: Math.max(0.3, srcDurA),
  };

  const slotB: SlotRencana = {
    ...s,
    indeks: slotIdx + 1,
    mulai: Number((Number(s.mulai || 0) + durA).toFixed(6)),
    akhir: Number((Number(s.mulai || 0) + dur).toFixed(6)),
    durasi: durB,
    teks_asli: teksB || teksA || null,
    kata: kataB,
    sumber_mulai: srcMulaiB,
    sumber_durasi: Math.max(0.3, srcDurB),
    terkunci: false,
    alasan: `Hasil pisah adegan #${slotIdx + 1}`,
    kandidat_alternatif: Array.isArray(s.kandidat_alternatif)
      ? [...s.kandidat_alternatif]
      : [],
    label_bukti: Array.isArray(s.label_bukti) ? [...s.label_bukti] : [],
  };

  slots.splice(slotIdx, 1, slotA, slotB);
  return {
    nextRencana: {
      ...rencana,
      slot: recomputeSlotTimings(slots, rencana.durasi_audio),
    },
    splitOk: true,
  };
}

export interface VoNarrationMarker {
  id: string;
  start: number;
  end: number;
  text: string;
  emphasis: 'cta' | 'product' | 'normal';
}

function classifyMarkerEmphasis(text: string): 'cta' | 'product' | 'normal' {
  const lower = text.toLowerCase();
  if (
    /\b(keranjang|checkout|cek|klik|link|beli|order|pesan|promo|diskon|gratis|buruan|sekarang|mumpung)\b/.test(
      lower
    )
  ) {
    return 'cta';
  }
  if (
    /\b(produk|serum|bahan|kandungan|hasil|bukti|glowing|hemat|awet|asli|resmi|bpom|halal)\b/.test(
      lower
    ) ||
    /\d+\s*%/.test(lower)
  ) {
    return 'product';
  }
  return 'normal';
}

function parseSrtTimestamp(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  const sec = Number(m[3]);
  const ms = Number(m[4].padEnd(3, '0'));
  return Number((h * 3600 + min * 60 + sec + ms / 1000).toFixed(3));
}

/**
 * Extracts timestamped narration phrase markers for the Voice Over track
 * from SRT script timestamps when available, or aligned slot words/sentences.
 */
export function extractVoNarrationMarkers(
  rencana: Rencana | null | undefined,
  skripTeks?: string | null
): VoNarrationMarker[] {
  const markers: VoNarrationMarker[] = [];
  const rawSrt = String(skripTeks || '').trim();

  // 1. Prefer explicit SRT timecodes if script contains SRT cues
  if (rawSrt.includes('-->')) {
    const blocks = rawSrt.replace(/\r\n/g, '\n').split(/\n\s*\n/);
    blocks.forEach((blk, idx) => {
      const lines = blk
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const arrowIdx = lines.findIndex((l) => l.includes('-->'));
      if (arrowIdx < 0) return;
      const [startRaw, endRaw] = lines[arrowIdx].split('-->').map((p) => p.trim().split(/\s+/)[0]);
      const start = parseSrtTimestamp(startRaw || '');
      const end = parseSrtTimestamp(endRaw || '');
      const text = lines
        .slice(arrowIdx + 1)
        .join(' ')
        .replace(/<[^>]+>/g, '')
        .trim();
      if (start !== null && end !== null && end > start && text) {
        markers.push({
          id: `srt-${idx}`,
          start,
          end,
          text,
          emphasis: classifyMarkerEmphasis(text),
        });
      }
    });
    if (markers.length > 0) return markers;
  }

  // 2. Fall back to aligned word timings (`slot.kata`) or slot narration text
  const slots = rencana?.slot || [];
  for (let sIdx = 0; sIdx < slots.length; sIdx++) {
    const s = slots[sIdx];
    const kata = Array.isArray(s.kata) ? s.kata : [];
    if (kata.length > 0) {
      let chunkWords: typeof kata = [];
      const flushChunk = (chunkIdx: number) => {
        if (!chunkWords.length) return;
        const text = chunkWords.map((k) => k.kata).join(' ').trim();
        const start = Math.max(Number(s.mulai) || 0, Number(chunkWords[0].mulai) || 0);
        const end = Math.min(
          Number(s.akhir) || start + 0.3,
          Math.max(start + 0.25, Number(chunkWords[chunkWords.length - 1].akhir) || start + 0.3)
        );
        if (text) {
          markers.push({
            id: `kw-${sIdx}-${chunkIdx}`,
            start: Number(start.toFixed(3)),
            end: Number(end.toFixed(3)),
            text,
            emphasis: classifyMarkerEmphasis(text),
          });
        }
        chunkWords = [];
      };

      let chunkIdx = 0;
      for (const kw of kata) {
        chunkWords.push(kw);
        const endsPhrase = /[.,!?;:]$/.test(String(kw.kata || '').trim());
        if (chunkWords.length >= 4 || endsPhrase) {
          flushChunk(chunkIdx++);
        }
      }
      flushChunk(chunkIdx);
      continue;
    }

    const txt = String(s.teks_asli || '').trim();
    if (!txt) continue;
    const clauses = txt
      .split(/(?<=[.,!?;:])\s+/)
      .map((c) => c.trim())
      .filter(Boolean);
    const items = clauses.length > 0 ? clauses : [txt];
    const totalWords = Math.max(
      1,
      items.reduce((acc, c) => acc + c.split(/\s+/).filter(Boolean).length, 0)
    );
    const slotStart = Number(s.mulai) || 0;
    const slotDur = Math.max(0.3, Number(s.durasi) || 0.3);
    let cursor = slotStart;
    items.forEach((phrase, cIdx) => {
      const wCount = Math.max(1, phrase.split(/\s+/).filter(Boolean).length);
      const frac = wCount / totalWords;
      const segDur = Math.max(0.25, slotDur * frac);
      const end = cIdx === items.length - 1 ? slotStart + slotDur : Math.min(slotStart + slotDur, cursor + segDur);
      markers.push({
        id: `slot-${sIdx}-${cIdx}`,
        start: Number(cursor.toFixed(3)),
        end: Number(end.toFixed(3)),
        text: phrase,
        emphasis: classifyMarkerEmphasis(phrase),
      });
      cursor = end;
    });
  }

  return markers;
}

/**
 * Applies subtle magnetic snapping during edge trimming when a cut point approaches
 * Voice Over narration boundaries or pauses.
 */
export function computeMagneticTrimSnap(params: {
  rencana: Rencana;
  slotIdx: number;
  edge: 'left' | 'right';
  rawDeltaSec: number;
  pxPerSec: number;
  markers: VoNarrationMarker[];
  snapPx?: number;
}): {
  deltaSec: number;
  snappedToSec: number | null;
  snapLabel: string | null;
} {
  const { rencana, slotIdx, edge, rawDeltaSec, pxPerSec, markers, snapPx = 10 } = params;
  const slots = rencana.slot || [];
  const slot = slots[slotIdx];
  if (!slot) {
    return { deltaSec: rawDeltaSec, snappedToSec: null, snapLabel: null };
  }

  const snapWindowSec = Math.max(0.08, Math.min(0.24, snapPx / Math.max(24, pxPerSec)));

  if (edge === 'left') {
    const rawStart = Number(slot.sumber_mulai || 0) + rawDeltaSec;
    if (Math.abs(rawStart) <= snapWindowSec) {
      return {
        deltaSec: -Number(slot.sumber_mulai || 0),
        snappedToSec: 0,
        snapLabel: 'Awal klip (0.0s)',
      };
    }
    return { deltaSec: rawDeltaSec, snappedToSec: null, snapLabel: null };
  }

  // Right edge: compare proposed cut timeline timestamp `mulai + durasi + rawDeltaSec` against VO markers
  const rawEnd = Number(slot.mulai || 0) + Number(slot.durasi || 0) + rawDeltaSec;
  let bestTarget: { sec: number; label: string; dist: number } | null = null;

  for (const m of markers) {
    const snippet = m.text.split(/\s+/).slice(0, 3).join(' ');
    const dStart = Math.abs(rawEnd - m.start);
    if (dStart <= snapWindowSec && (!bestTarget || dStart < bestTarget.dist)) {
      bestTarget = { sec: m.start, label: `Awal: "${snippet}"`, dist: dStart };
    }
    const dEnd = Math.abs(rawEnd - m.end);
    if (dEnd <= snapWindowSec && (!bestTarget || dEnd < bestTarget.dist)) {
      bestTarget = { sec: m.end, label: `Jeda: "${snippet}"`, dist: dEnd };
    }
  }

  if (!bestTarget) {
    return { deltaSec: rawDeltaSec, snappedToSec: null, snapLabel: null };
  }

  const snappedDur = bestTarget.sec - Number(slot.mulai || 0);
  const snappedDelta = snappedDur - Number(slot.durasi || 0);
  return {
    deltaSec: snappedDelta,
    snappedToSec: Number(bestTarget.sec.toFixed(3)),
    snapLabel: bestTarget.label,
  };
}

/**
 * Maps a global timeline time `t` (seconds) to the active slot and corresponding source clip frame time.
 */
export function findSlotAtTime(
  slots: SlotRencana[],
  globalTime: number,
  opts?: { useVisualBoundaries?: boolean }
): ActiveSlotPosition | null {
  if (!slots.length) return null;
  const t = Math.max(0, Number.isFinite(globalTime) ? globalTime : 0);
  const visualBounds = opts?.useVisualBoundaries ? computeVisualCutBoundaries(slots) : null;

  let foundIdx = slots.findIndex((s, i) => {
    const start = visualBounds ? visualBounds[i].visualStart : Number(s.mulai) || 0;
    const end = visualBounds
      ? visualBounds[i].visualEnd
      : Number(s.akhir) || start + (Number(s.durasi) || 0);
    if (i === slots.length - 1) return t >= start - 0.001;
    return t >= start - 0.001 && t < end;
  });

  if (foundIdx < 0) {
    const lastEnd = visualBounds
      ? visualBounds[slots.length - 1].visualEnd
      : Number(slots[slots.length - 1].akhir) || 0;
    foundIdx = t >= lastEnd ? slots.length - 1 : 0;
  }

  const slot = slots[foundIdx];
  const slotStart = visualBounds ? visualBounds[foundIdx].visualStart : Number(slot.mulai) || 0;
  const slotDur = visualBounds
    ? Math.max(0.25, visualBounds[foundIdx].visualDur)
    : Math.max(0.25, Number(slot.durasi) || 0.25);
  const localOffset = Math.max(0, Math.min(slotDur, t - slotStart));
  const slowmo = Math.max(1.0, Math.min(1.35, Number(slot.faktor_slowmo) || 1));
  const srcStart = Math.max(0, Number(slot.sumber_mulai) || 0);
  const srcDur = Math.max(0.25, Number(slot.sumber_durasi || slot.durasi) || slotDur);

  const rampProfile = resolveSlotSpeedRampProfile({
    slotDur,
    srcDur,
    sumberMulai: srcStart,
    faktorSlowmo: slowmo,
    boomerang: Boolean(slot.boomerang),
    holdWithPrev: Boolean(slot.hold_with_prev),
    speedRampAktif: slot.speed_ramp_aktif,
    variasiUlang: slot.variasi_ulang,
    peranAlur: slot.peran_alur,
    jenisBidikan: slot.jenis_bidikan,
    apexTerdeteksi: slot.apex_terdeteksi,
    apexStart: slot.apex_start,
    apexEnd: slot.apex_end,
    apexPeakT: slot.apex_peak_t,
  });

  let rawSrcOffset = localOffset / slowmo;
  let dynamicRate = 1 / slowmo;
  if (rampProfile.enabled) {
    const mapped = mapSlotTimeWithSpeedRamp(rampProfile, localOffset);
    rawSrcOffset = mapped.srcOffset;
    dynamicRate = mapped.playbackRate;
  }

  const maxSrcOffset = Math.max(0, srcDur - 0.04);
  let clampedSrcOffset: number;
  let isAtSourceTail = false;
  let boomerangReverse = false;

  if (slot.boomerang && maxSrcOffset > 0.08 && rawSrcOffset > maxSrcOffset) {
    // Ping-pong halus saat boomerang diaktifkan dan sumber klip lebih pendek dari durasi slot
    const cycle = maxSrcOffset * 2;
    const phase = rawSrcOffset % cycle;
    if (phase <= maxSrcOffset) {
      clampedSrcOffset = phase;
      boomerangReverse = false;
    } else {
      clampedSrcOffset = Math.max(0, cycle - phase);
      boomerangReverse = true;
    }
    isAtSourceTail = false;
  } else {
    isAtSourceTail = maxSrcOffset > 0.08 && rawSrcOffset >= maxSrcOffset;
    clampedSrcOffset = Math.max(0, Math.min(maxSrcOffset, rawSrcOffset));
  }

  const sourceTime = srcStart + clampedSrcOffset;
  const maxSourceTime = srcStart + maxSrcOffset;
  const playbackRate = Math.max(0.5, Math.min(1.55, Number(dynamicRate.toFixed(3))));

  return {
    slot,
    slotIdx: foundIdx,
    localOffset,
    sourceTime,
    playbackRate,
    isAtSourceTail,
    maxSourceTime,
    boomerangReverse,
  };
}

export interface VisualHoldSpanInfo {
  groupFirstIdx: number;
  groupLastIdx: number;
  groupStart: number;
  groupEnd: number;
  groupDuration: number;
  progress01: number;
}

/**
 * Resolves the continuous EditorialShot span across held consecutive sentences (`hold_with_prev`)
 * so local/worker renderers keep smooth zoom/pan/grade progression without resetting on sentence boundaries.
 */
export function resolveVisualHoldSpan(
  slots: SlotRencana[],
  slotIdx: number,
  globalTime: number
): VisualHoldSpanInfo {
  if (!slots.length || slotIdx < 0 || slotIdx >= slots.length) {
    return {
      groupFirstIdx: 0,
      groupLastIdx: 0,
      groupStart: 0,
      groupEnd: 0.5,
      groupDuration: 0.5,
      progress01: 0,
    };
  }

  let firstIdx = slotIdx;
  const gid = slots[slotIdx]?.visual_hold_group_id || null;
  while (firstIdx > 0) {
    const cur = slots[firstIdx];
    const prev = slots[firstIdx - 1];
    if (!cur?.hold_with_prev) break;
    if (gid && prev?.visual_hold_group_id && prev.visual_hold_group_id !== gid) break;
    if (Number(prev?.video_id) !== Number(cur.video_id)) break;
    firstIdx--;
  }

  let lastIdx = slotIdx;
  while (lastIdx + 1 < slots.length) {
    const cur = slots[lastIdx];
    const next = slots[lastIdx + 1];
    if (!next?.hold_with_prev) break;
    if (gid && next?.visual_hold_group_id && next.visual_hold_group_id !== gid) break;
    if (Number(next?.video_id) !== Number(cur.video_id)) break;
    lastIdx++;
  }

  const groupStart = Number(slots[firstIdx]?.mulai || 0);
  let groupEnd = Number(slots[lastIdx]?.akhir || 0);
  if (!(groupEnd > groupStart)) {
    let sumDur = 0;
    for (let k = firstIdx; k <= lastIdx; k++) {
      sumDur += Math.max(0.25, Number(slots[k]?.durasi || 0.5));
    }
    groupEnd = groupStart + sumDur;
  }
  const groupDuration = Math.max(0.25, groupEnd - groupStart);
  const progress01 = Math.max(0, Math.min(1, (globalTime - groupStart) / groupDuration));

  return {
    groupFirstIdx: firstIdx,
    groupLastIdx: lastIdx,
    groupStart,
    groupEnd,
    groupDuration,
    progress01,
  };
}

/**
 * Resolves live overlay elements (hook, subtitle, CTA, progress, badge, watermark) at `globalTime`.
 */
export function resolveLiveOverlaysAtTime(
  rencana: Rencana | null | undefined,
  globalTime: number,
  settings: LiveOverlaySettings
): LiveOverlayFrame {
  const slots = rencana?.slot || [];
  const total = Math.max(0.5, getTimelineTotalDuration(rencana));
  const clampedTime = Math.max(0, Math.min(total, globalTime));
  const progressPct = Math.max(0, Math.min(100, (clampedTime / total) * 100));

  const ov = rencana?.overlay;
  const hookStart = Number(ov?.hook_mulai ?? 0);
  const hookEnd = Number(ov?.hook_akhir ?? Math.min(2.8, total * 0.35));
  const showHook =
    settings.hookAktif &&
    Boolean(settings.hookText.trim()) &&
    clampedTime >= hookStart &&
    clampedTime <= Math.max(hookStart + 0.5, hookEnd);

  const ctaStart = Number(ov?.cta_mulai ?? Math.max(0, total - 3.2));
  const ctaEnd = Number(ov?.cta_akhir ?? total);
  const showCta =
    settings.ctaAktif &&
    Boolean(settings.ctaText.trim()) &&
    clampedTime >= ctaStart &&
    clampedTime <= ctaEnd + 0.1;

  let subtitleText = '';
  if (settings.subAktif && slots.length > 0) {
    const active = findSlotAtTime(slots, clampedTime);
    if (active) {
      const raw = String(active.slot.teks_asli || '').trim();
      if (raw) {
        // Chunk long slot narration into readable 5-6 word phrases synced across slot duration
        const words = raw.split(/\s+/).filter(Boolean);
        if (words.length <= 6) {
          subtitleText = words.join(' ');
        } else {
          const chunks: string[] = [];
          for (let i = 0; i < words.length; i += 5) {
            chunks.push(words.slice(i, i + 5).join(' '));
          }
          const frac = Math.min(0.999, active.localOffset / Math.max(0.25, active.slot.durasi));
          const chunkIdx = Math.min(chunks.length - 1, Math.floor(frac * chunks.length));
          subtitleText = chunks[chunkIdx] || raw;
        }
      }
    }
  }

  return {
    progressPct,
    showHook,
    hookText: settings.hookText.trim(),
    showCta,
    ctaText: settings.ctaText.trim(),
    ctaAlasan: settings.ctaAlasanAktif ? settings.ctaAlasan.trim() : '',
    subtitleText,
    promoBadgeText: settings.promoBadgeText.trim(),
    watermarkText: settings.watermarkText.trim(),
  };
}

const STRICT_VIDEO_EXTENSIONS = new Set(['.mp4', '.mov']);
const STRICT_VIDEO_MIMES = new Set(['video/mp4', 'video/quicktime']);

/**
 * Strictly validates that a file is a real .mp4 or .mov video file.
 * Checks explicit extension before MIME fallback so non-video files never slip through.
 */
export function isVideoMp4OrMovFile(file: {
  name: string;
  size?: number;
  type?: string;
}): boolean {
  const name = (file.name || '').trim();
  if (!name || name.startsWith('.') || name.startsWith('._')) return false;
  if (typeof file.size === 'number' && file.size < 1024) return false;
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx >= 0) {
    const ext = name.slice(dotIdx).toLowerCase();
    return STRICT_VIDEO_EXTENSIONS.has(ext);
  }
  const mime = (file.type || '').toLowerCase();
  return STRICT_VIDEO_MIMES.has(mime);
}

/**
 * Separates a FileList / File[] into valid .mp4/.mov videos vs ignored non-video files.
 */
export function partitionVideoMp4MovFiles(rawList: FileList | File[] | null | undefined): {
  accepted: File[];
  ignoredCount: number;
} {
  if (!rawList) return { accepted: [], ignoredCount: 0 };
  const arr = Array.from(rawList);
  const accepted: File[] = [];
  let ignoredCount = 0;
  for (const f of arr) {
    if (isVideoMp4OrMovFile(f)) {
      accepted.push(f);
    } else {
      ignoredCount += 1;
    }
  }
  return { accepted, ignoredCount };
}

export type TimelineHeightPreset = 'compact' | 'normal' | 'expanded';

export interface TimelineTrackMetrics {
  scale: number;
  preset: TimelineHeightPreset;
  rulerHeightPx: number;
  sectionTrackHeightPx: number;
  filmstripHeightPx: number;
  cardHeightPx: number;
  voTrackHeightPx: number;
  voTwoLine: boolean;
}

export const TIMELINE_HEIGHT_STORAGE_KEY = 'kataklip_editor_timeline_height_scale_v1';
export const MIN_TIMELINE_HEIGHT_SCALE = 0.78;
export const MAX_TIMELINE_HEIGHT_SCALE = 1.6;

export function clampTimelineHeightScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Number(
    Math.max(MIN_TIMELINE_HEIGHT_SCALE, Math.min(MAX_TIMELINE_HEIGHT_SCALE, scale)).toFixed(2)
  );
}

export function getTimelineHeightPreset(scale: number): TimelineHeightPreset {
  const s = clampTimelineHeightScale(scale);
  if (s < 0.92) return 'compact';
  if (s <= 1.2) return 'normal';
  return 'expanded';
}

export function nextTimelineHeightPresetScale(currentScale: number): number {
  const preset = getTimelineHeightPreset(currentScale);
  if (preset === 'compact') return 1;
  if (preset === 'normal') return 1.44;
  return 0.82;
}

export function computeTimelineTrackMetrics(rawScale: number): TimelineTrackMetrics {
  const scale = clampTimelineHeightScale(rawScale);
  const preset = getTimelineHeightPreset(scale);
  const rulerHeightPx = Math.round(Math.max(14, Math.min(20, 16 + (scale - 1) * 4)));
  const sectionTrackHeightPx = Math.round(Math.max(14, Math.min(22, 16 + (scale - 1) * 9)));
  const cardHeightPx =
    scale <= 1
      ? Math.round(Math.max(40, 68 - (1 - scale) * 133.34))
      : Math.round(Math.min(100, 68 + (scale - 1) * 50));
  const filmstripHeightPx = cardHeightPx + 4;
  const voTrackHeightPx =
    scale <= 1
      ? Math.round(Math.max(20, 34 - (1 - scale) * 66.67))
      : Math.round(Math.min(52, 34 + (scale - 1) * 27.28));
  return {
    scale,
    preset,
    rulerHeightPx,
    sectionTrackHeightPx,
    filmstripHeightPx,
    cardHeightPx,
    voTrackHeightPx,
    voTwoLine: preset === 'expanded' || voTrackHeightPx >= 40,
  };
}

export type TimelineSlotTapOutcome =
  | { action: 'pause'; selectSlotIdx: number }
  | { action: 'resume'; selectSlotIdx: number }
  | { action: 'seek-and-play'; selectSlotIdx: number; stopAtSlotEnd: false };

/**
 * Decides how a single tap on a Track 1 timeline card should affect playback:
 * - While playing: always pause in place (never jump back or loop-restart).
 * - While paused inside the already-selected slot: resume playback from current playhead.
 * - While paused on another/unselected slot (or at the slot tail): seek to slot start and play continuously.
 */
export function resolveTimelineSlotTapAction(params: {
  isPlaying: boolean;
  tappedSlotIdx: number;
  selectedSlotIdx: number | null;
  currentTime: number;
  slotStart: number;
  slotEnd: number;
}): TimelineSlotTapOutcome {
  const idx = Math.max(0, Math.floor(params.tappedSlotIdx));
  if (params.isPlaying) {
    return { action: 'pause', selectSlotIdx: idx };
  }
  const slotEnd = Math.max(params.slotStart + 0.15, params.slotEnd);
  const isInsideSelectedSlot =
    params.selectedSlotIdx === idx &&
    params.currentTime >= params.slotStart - 0.04 &&
    params.currentTime < slotEnd - 0.12;
  if (isInsideSelectedSlot) {
    return { action: 'resume', selectSlotIdx: idx };
  }
  return { action: 'seek-and-play', selectSlotIdx: idx, stopAtSlotEnd: false };
}

