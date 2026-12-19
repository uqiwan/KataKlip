/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type MotionPresetId =
  | 'none'
  | 'dynamic'
  | 'smooth'
  | 'cinematic'
  | 'energetic'
  | 'minimal';

export type CameraMotionType =
  | 'static'
  | 'zoom_in'
  | 'zoom_out'
  | 'pan_left'
  | 'pan_right'
  | 'pan_up'
  | 'pan_down'
  | 'punch_in'
  | 'punch_out';

export type TransisiGayaMotion = 'none' | 'quick_fade' | 'whip_slide' | 'micro_flash';

export interface MotionPresetMeta {
  id: MotionPresetId;
  nama: string;
  badge: string;
  deskripsi: string;
  defaultTransisi: TransisiGayaMotion;
  zoomRange: [number, number];
  panAmp: number;
  punchAmp: number;
  speedScale: number;
}

export const MOTION_PRESETS: MotionPresetMeta[] = [
  {
    id: 'dynamic',
    nama: 'Dynamic',
    badge: 'Serbaguna',
    deskripsi: 'Kombinasi Punch In pembuka, Pan kiri/kanan & Zoom variatif + whip slide ringan.',
    defaultTransisi: 'whip_slide',
    zoomRange: [0.06, 0.11],
    panAmp: 0.24,
    punchAmp: 0.13,
    speedScale: 1.08,
  },
  {
    id: 'smooth',
    nama: 'Smooth',
    badge: 'Halus',
    deskripsi: 'Zoom & pan mengalir lembut (ease-in-out) dengan transisi fade singkat tipis.',
    defaultTransisi: 'quick_fade',
    zoomRange: [0.045, 0.08],
    panAmp: 0.18,
    punchAmp: 0.07,
    speedScale: 0.88,
  },
  {
    id: 'cinematic',
    nama: 'Cinematic',
    badge: 'Estetik',
    deskripsi: 'Drift horizontal/vertikal stabil & zoom-out reveal elegan tanpa hentakan.',
    defaultTransisi: 'quick_fade',
    zoomRange: [0.04, 0.07],
    panAmp: 0.22,
    punchAmp: 0.05,
    speedScale: 0.82,
  },
  {
    id: 'energetic',
    nama: 'Energetic',
    badge: 'Hard-Sell',
    deskripsi: 'Punch In/Out cepat di awal adegan + perpindahan arah aktif & micro flash.',
    defaultTransisi: 'micro_flash',
    zoomRange: [0.08, 0.13],
    panAmp: 0.26,
    punchAmp: 0.16,
    speedScale: 1.22,
  },
  {
    id: 'minimal',
    nama: 'Minimal',
    badge: 'Organik',
    deskripsi: 'Gerak mikro sangat halus agar frame tetap hidup dengan hard cut bersih.',
    defaultTransisi: 'none',
    zoomRange: [0.025, 0.04],
    panAmp: 0.1,
    punchAmp: 0.04,
    speedScale: 0.72,
  },
  {
    id: 'none',
    nama: 'Statis (Tanpa Gerak)',
    badge: 'Asli',
    deskripsi: 'Tampilkan framing asli tanpa animasi kamera tambahan.',
    defaultTransisi: 'none',
    zoomRange: [0, 0],
    panAmp: 0,
    punchAmp: 0,
    speedScale: 1.0,
  },
];

export function getMotionPresetMeta(preset?: MotionPresetId | string | null): MotionPresetMeta {
  const clean = String(preset || 'dynamic').toLowerCase() as MotionPresetId;
  return MOTION_PRESETS.find((p) => p.id === clean) || MOTION_PRESETS[0];
}

function deterministicHash(seed: string, idx: number): number {
  let h = 2166136261 ^ idx;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

const DYNAMIC_CYCLE: CameraMotionType[] = [
  'zoom_in',
  'pan_left',
  'zoom_out',
  'pan_right',
  'punch_in',
  'pan_up',
];
const SMOOTH_CYCLE: CameraMotionType[] = [
  'zoom_in',
  'pan_right',
  'zoom_out',
  'pan_left',
];
const CINEMATIC_CYCLE: CameraMotionType[] = [
  'zoom_out',
  'pan_left',
  'pan_right',
  'zoom_in',
  'pan_down',
];
const ENERGETIC_CYCLE: CameraMotionType[] = [
  'punch_in',
  'punch_out',
  'pan_left',
  'punch_in',
  'pan_right',
  'zoom_in',
];
const MINIMAL_CYCLE: CameraMotionType[] = ['zoom_in', 'zoom_out', 'pan_left', 'pan_right'];

export function pickSlotCameraMotion(params: {
  slotIdx: number;
  peranAlur?: string | null;
  fasePacing?: string | null;
  slotDurasi?: number;
  motionPreset?: MotionPresetId | string | null;
  seed?: string;
  prevMotion?: CameraMotionType | null;
}): {
  camera_motion: CameraMotionType;
  arah_zoom: 'in' | 'out';
  kekuatan_zoom: number;
  motion_speed: number;
} {
  const presetId = String(params.motionPreset || 'dynamic').toLowerCase() as MotionPresetId;
  const meta = getMotionPresetMeta(presetId);

  if (presetId === 'none') {
    return {
      camera_motion: 'static',
      arah_zoom: 'in',
      kekuatan_zoom: 0,
      motion_speed: 1,
    };
  }

  const dur = Math.max(0.3, Number(params.slotDurasi || 2.0));
  const isHook =
    params.slotIdx === 0 ||
    params.fasePacing === 'opening' ||
    /hook/i.test(String(params.peranAlur || ''));
  const isCta =
    params.fasePacing === 'closing' || /cta|penutup/i.test(String(params.peranAlur || ''));
  const isBukti = /bukti|proof|detail|hasil/i.test(String(params.peranAlur || ''));

  const hash = deterministicHash(String(params.seed || 'kataklip'), params.slotIdx);
  const [minZ, maxZ] = meta.zoomRange;
  const zoomAmp = Number((minZ + ((hash % 100) / 100) * (maxZ - minZ)).toFixed(4));

  let chosen: CameraMotionType;
  if (isHook) {
    if (presetId === 'energetic' || presetId === 'dynamic') chosen = 'punch_in';
    else if (presetId === 'cinematic') chosen = 'zoom_out';
    else chosen = 'zoom_in';
  } else if (isCta) {
    chosen = presetId === 'energetic' ? 'punch_out' : 'zoom_in';
  } else if (isBukti && dur >= 1.5) {
    const buktiPool: CameraMotionType[] =
      presetId === 'energetic'
        ? ['punch_in', 'zoom_in', 'pan_up']
        : presetId === 'cinematic'
          ? ['pan_left', 'pan_right', 'zoom_in']
          : ['zoom_in', 'pan_left', 'pan_right'];
    chosen = buktiPool[hash % buktiPool.length];
  } else {
    const cycle =
      presetId === 'smooth'
        ? SMOOTH_CYCLE
        : presetId === 'cinematic'
          ? CINEMATIC_CYCLE
          : presetId === 'energetic'
            ? ENERGETIC_CYCLE
            : presetId === 'minimal'
              ? MINIMAL_CYCLE
              : DYNAMIC_CYCLE;
    chosen = cycle[(params.slotIdx + (hash % cycle.length)) % cycle.length];
    if (params.prevMotion && chosen === params.prevMotion) {
      chosen = cycle[(params.slotIdx + 1) % cycle.length];
    }
  }

  // Minimal preset keeps very short clips static unless >= 1.6s
  if (presetId === 'minimal' && dur < 1.35 && !isHook) {
    chosen = 'static';
  }

  const arah_zoom: 'in' | 'out' =
    chosen === 'zoom_out' || chosen === 'punch_out' ? 'out' : 'in';

  return {
    camera_motion: chosen,
    arah_zoom,
    kekuatan_zoom: chosen === 'static' ? 0 : zoomAmp,
    motion_speed: meta.speedScale,
  };
}

export function assignCameraMotionToSlots<
  T extends {
    indeks?: number;
    peran_alur?: string | null;
    fase_pacing?: string | null;
    durasi?: number;
    camera_motion?: CameraMotionType;
    arah_zoom?: 'in' | 'out';
    kekuatan_zoom?: number;
    motion_speed?: number;
  },
>(slots: T[], preset?: MotionPresetId | string | null, seed = 'kataklip'): T[] {
  let prevMotion: CameraMotionType | null = null;
  return slots.map((slot, idx) => {
    const picked = pickSlotCameraMotion({
      slotIdx: slot.indeks ?? idx,
      peranAlur: slot.peran_alur,
      fasePacing: slot.fase_pacing,
      slotDurasi: slot.durasi,
      motionPreset: preset,
      seed,
      prevMotion,
    });
    prevMotion = picked.camera_motion;
    return {
      ...slot,
      camera_motion: picked.camera_motion,
      arah_zoom: picked.arah_zoom,
      kekuatan_zoom: picked.kekuatan_zoom,
      motion_speed: picked.motion_speed,
    };
  });
}

function easeOutCubic(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutQuad(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

export interface CameraTransformResult {
  zoomScale: number;
  /** Normalized focal offset added to focusX (roughly [-0.28, +0.28]). */
  panOffsetX: number;
  /** Normalized focal offset added to focusY (roughly [-0.24, +0.24]). */
  panOffsetY: number;
}

export function resolveSlotCameraTransform(params: {
  cameraMotion?: CameraMotionType | string | null;
  motionPreset?: MotionPresetId | string | null;
  motionSpeed?: number | null;
  arahZoom?: 'in' | 'out' | string | null;
  kekuatanZoom?: number | null;
  progress01: number;
  localSec: number;
  slotDuration: number;
  isPunchInDetail?: boolean;
  hasManualFraming?: boolean;
  hasBrandOrRoiBox?: boolean;
  requiresRoiPunchIn?: boolean;
}): CameraTransformResult {
  const p = Math.max(0, Math.min(1, Number.isFinite(params.progress01) ? params.progress01 : 0));
  const localSec = Math.max(0, Number.isFinite(params.localSec) ? params.localSec : 0);
  const slotDur = Math.max(0.25, Number.isFinite(params.slotDuration) ? params.slotDuration : 1);
  const presetId = String(params.motionPreset || 'dynamic').toLowerCase() as MotionPresetId;

  if (params.hasManualFraming) {
    return {
      zoomScale: 1,
      panOffsetX: 0,
      panOffsetY: 0,
    };
  }

  const meta = getMotionPresetMeta(presetId);
  const wantRoiPushIn = Boolean(
    params.isPunchInDetail || (params.requiresRoiPunchIn && params.hasBrandOrRoiBox)
  );
  let motion: CameraMotionType =
    (params.cameraMotion as CameraMotionType) ||
    (params.isPunchInDetail
      ? 'punch_in'
      : params.arahZoom === 'out'
        ? 'zoom_out'
        : 'zoom_in');

  if (presetId === 'none' && !params.cameraMotion && !wantRoiPushIn) {
    motion = 'static';
  }

  if (motion === 'static' && !wantRoiPushIn) {
    return { zoomScale: 1, panOffsetX: 0, panOffsetY: 0 };
  }

  const speed = Math.max(0.5, Math.min(1.5, Number(params.motionSpeed || meta.speedScale || 1)));
  const rawStrength = Number(params.kekuatanZoom ?? meta.zoomRange[1] ?? 0.06);
  const strength = Math.max(0.02, Math.min(0.18, rawStrength));
  const panAmp = Math.max(0.06, Math.min(0.32, meta.panAmp || 0.2));
  const punchAmp = Math.max(0.06, Math.min(0.22, meta.punchAmp || 0.12));

  const eased =
    presetId === 'smooth' || presetId === 'cinematic' ? easeInOutQuad(p) : p;

  let zoomScale = 1;
  let panOffsetX = 0;
  let panOffsetY = 0;

  switch (motion) {
    case 'static':
      zoomScale = 1;
      break;
    case 'zoom_in':
      zoomScale = 1 + strength * eased;
      break;
    case 'zoom_out':
      zoomScale = 1 + strength * (1 - eased);
      break;
    case 'punch_in': {
      const snapDur = Math.min(0.32, Math.max(0.16, slotDur * 0.28)) / speed;
      const snapP = easeOutCubic(Math.min(1, localSec / Math.max(0.08, snapDur)));
      zoomScale = 1 + punchAmp * snapP + 0.025 * p;
      break;
    }
    case 'punch_out': {
      const snapDur = Math.min(0.34, Math.max(0.18, slotDur * 0.3)) / speed;
      const snapP = easeOutCubic(Math.min(1, localSec / Math.max(0.08, snapDur)));
      zoomScale = 1 + punchAmp * (1 - snapP) + 0.015 * (1 - p);
      break;
    }
    case 'pan_left':
      zoomScale = Math.max(1.075, 1 + strength * 0.75);
      panOffsetX = panAmp * (1 - 2 * eased);
      break;
    case 'pan_right':
      zoomScale = Math.max(1.075, 1 + strength * 0.75);
      panOffsetX = panAmp * (-1 + 2 * eased);
      break;
    case 'pan_up':
      zoomScale = Math.max(1.075, 1 + strength * 0.75);
      panOffsetY = panAmp * 0.85 * (1 - 2 * eased);
      break;
    case 'pan_down':
      zoomScale = Math.max(1.075, 1 + strength * 0.75);
      panOffsetY = panAmp * 0.85 * (-1 + 2 * eased);
      break;
    default:
      zoomScale = 1 + strength * eased;
      break;
  }

  // Dynamic ROI Punch-In: smooth +12%..+22% push toward label/brand/macro focal region
  if (params.isPunchInDetail) {
    const pushCurve = easeOutCubic(Math.min(1, p * 1.45));
    const roiTargetZoom = 1.08 + 0.14 * pushCurve; // +8% -> +22%
    zoomScale = Math.max(zoomScale, roiTargetZoom);
  } else if (params.requiresRoiPunchIn && params.hasBrandOrRoiBox) {
    const pushCurve = easeInOutQuad(Math.min(1, p * 1.3));
    const roiTargetZoom = 1.02 + 0.14 * pushCurve; // +2% -> +16%
    zoomScale = Math.max(zoomScale, roiTargetZoom);
    // Dampen wide directional pans so the ROI stays dead-center inside the frame
    panOffsetX *= 0.35;
    panOffsetY *= 0.35;
  }

  return {
    zoomScale: Number(Math.min(1.32, zoomScale).toFixed(4)),
    panOffsetX: Number(panOffsetX.toFixed(4)),
    panOffsetY: Number(panOffsetY.toFixed(4)),
  };
}

export interface SlotTransitionEffect {
  active: boolean;
  type: TransisiGayaMotion;
  /** Progress 0..1 inside the transition window */
  progress01: number;
  /** Current slot alpha (0..1) */
  fgAlpha: number;
  /** Horizontal pixel slide offset for whip_slide */
  slideOffsetPx: number;
  /** Extra white flash opacity (0..0.38) for micro_flash */
  flashOpacity: number;
}

export function resolveSlotTransitionEffect(params: {
  transisiGaya?: TransisiGayaMotion | string | null;
  slotIdx: number;
  localSec: number;
  width: number;
  holdWithPrev?: boolean;
}): SlotTransitionEffect {
  const type = String(params.transisiGaya || 'none') as TransisiGayaMotion;
  if (type === 'none' || params.slotIdx <= 0 || params.holdWithPrev) {
    return {
      active: false,
      type: 'none',
      progress01: 1,
      fgAlpha: 1,
      slideOffsetPx: 0,
      flashOpacity: 0,
    };
  }

  const transDur =
    type === 'micro_flash' ? 0.11 : type === 'whip_slide' ? 0.14 : 0.16;
  if (params.localSec < 0 || params.localSec >= transDur) {
    return {
      active: false,
      type,
      progress01: 1,
      fgAlpha: 1,
      slideOffsetPx: 0,
      flashOpacity: 0,
    };
  }

  const p = Math.max(0, Math.min(1, params.localSec / transDur));
  const eased = easeOutCubic(p);

  if (type === 'quick_fade') {
    return {
      active: true,
      type,
      progress01: p,
      fgAlpha: Math.min(1, Math.max(0.15, eased)),
      slideOffsetPx: 0,
      flashOpacity: 0,
    };
  }

  if (type === 'whip_slide') {
    const dir = params.slotIdx % 2 === 0 ? 1 : -1;
    return {
      active: true,
      type,
      progress01: p,
      fgAlpha: 1,
      slideOffsetPx: Math.round((1 - eased) * params.width * 0.22 * dir),
      flashOpacity: 0,
    };
  }

  // micro_flash
  return {
    active: true,
    type,
    progress01: p,
    fgAlpha: 1,
    slideOffsetPx: 0,
    flashOpacity: Number((0.36 * (1 - p)).toFixed(3)),
  };
}

export interface SlotSpeedRampProfile {
  enabled: boolean;
  /** Normalized source fraction where apex showcase starts (0..1) */
  b1: number;
  /** Normalized source fraction where apex showcase ends (0..1) */
  b2: number;
  /** Normalized output fraction corresponding to b1 (0..1) */
  a1: number;
  /** Normalized output fraction corresponding to b2 (0..1) */
  a2: number;
  /** Relative speeds before normalization */
  w1: number;
  w2: number;
  w3: number;
  /** Normalization factor W = d1 + d2 + d3 */
  normWeight: number;
  slotDur: number;
  srcDur: number;
}

export function resolveSlotSpeedRampProfile(params: {
  slotDur: number;
  srcDur: number;
  sumberMulai?: number;
  faktorSlowmo?: number;
  boomerang?: boolean;
  holdWithPrev?: boolean;
  speedRampAktif?: boolean | null;
  variasiUlang?: string | null;
  peranAlur?: string | null;
  jenisBidikan?: string | null;
  apexTerdeteksi?: boolean;
  apexStart?: number | null;
  apexEnd?: number | null;
  apexPeakT?: number | null;
}): SlotSpeedRampProfile {
  const slotDur = Math.max(0.25, Number(params.slotDur) || 1);
  const srcDur = Math.max(0.25, Number(params.srcDur) || slotDur);
  const slowmo = Math.max(1.0, Number(params.faktorSlowmo) || 1);
  const off: SlotSpeedRampProfile = {
    enabled: false,
    b1: 0.28,
    b2: 0.68,
    a1: 0.28,
    a2: 0.68,
    w1: 1,
    w2: 1,
    w3: 1,
    normWeight: 1,
    slotDur,
    srcDur,
  };

  if (
    params.speedRampAktif === false ||
    params.boomerang ||
    params.holdWithPrev ||
    params.variasiUlang === 'speed_115' ||
    slotDur < 1.45 ||
    srcDur < 1.05 ||
    slowmo > 1.18 ||
    srcDur + 0.05 < slotDur / slowmo
  ) {
    return off;
  }

  const hasExplicitApex =
    Boolean(params.apexTerdeteksi) ||
    params.apexStart != null ||
    params.apexPeakT != null;
  const isHeroActionSlot =
    params.speedRampAktif === true ||
    hasExplicitApex ||
    params.variasiUlang === 'punch_in_detail';

  if (!isHeroActionSlot) return off;

  const sStart = Math.max(0, Number(params.sumberMulai || 0));
  let b1 = 0.26;
  let b2 = 0.68;

  if (
    typeof params.apexStart === 'number' &&
    typeof params.apexEnd === 'number' &&
    Number.isFinite(params.apexStart) &&
    Number.isFinite(params.apexEnd) &&
    params.apexEnd > params.apexStart + 0.08
  ) {
    const relA = (params.apexStart - sStart) / srcDur;
    const relB = (params.apexEnd - sStart) / srcDur;
    if (relB > 0.12 && relA < 0.88) {
      b1 = Math.max(0.14, Math.min(0.65, relA));
      b2 = Math.max(b1 + 0.16, Math.min(0.88, relB));
    }
  } else if (typeof params.apexPeakT === 'number' && Number.isFinite(params.apexPeakT)) {
    const rawRel =
      params.apexPeakT >= sStart - 0.05 && params.apexPeakT <= sStart + srcDur + 0.05
        ? (params.apexPeakT - sStart) / srcDur
        : params.apexPeakT >= 0 && params.apexPeakT <= srcDur
          ? params.apexPeakT / srcDur
          : 0.45;
    const center = Math.max(0.28, Math.min(0.72, rawRel));
    b1 = Math.max(0.14, center - 0.18);
    b2 = Math.min(0.88, center + 0.2);
  }

  const w1 = 1.24;
  const w2 = 0.82;
  const w3 = 1.16;
  const d1 = b1 / w1;
  const d2 = (b2 - b1) / w2;
  const d3 = (1 - b2) / w3;
  const W = d1 + d2 + d3;

  return {
    enabled: true,
    b1: Number(b1.toFixed(4)),
    b2: Number(b2.toFixed(4)),
    a1: Number((d1 / W).toFixed(4)),
    a2: Number(((d1 + d2) / W).toFixed(4)),
    w1,
    w2,
    w3,
    normWeight: Number(W.toFixed(5)),
    slotDur,
    srcDur,
  };
}

/**
 * Inverse analytical integral map: given local timeline offset `localSec` within `[0, slotDur]`,
 * returns exact source offset within `[0, srcDur]` and instantaneous playbackRate (src/out).
 * Guarantees `f(0) = 0` and `f(slotDur) = srcDur` identically (zero A/V drift).
 */
export function mapSlotTimeWithSpeedRamp(
  profile: SlotSpeedRampProfile,
  localSec: number
): { srcOffset: number; playbackRate: number } {
  const clampedOut = Math.max(0, Math.min(profile.slotDur, localSec));
  if (!profile.enabled) {
    const baseRate = profile.srcDur / Math.max(0.1, profile.slotDur);
    return {
      srcOffset: clampedOut * baseRate,
      playbackRate: Math.max(0.5, Math.min(1.55, Number(baseRate.toFixed(3)))),
    };
  }

  const u = clampedOut / Math.max(0.1, profile.slotDur);
  const { a1, a2, b1, b2, w1, w2, w3, normWeight, srcDur, slotDur } = profile;
  const baseScale = srcDur / Math.max(0.1, slotDur);
  let srcFrac: number;
  let relRate: number;

  if (u <= a1) {
    srcFrac = a1 > 1e-6 ? (u / a1) * b1 : 0;
    relRate = w1 * normWeight;
  } else if (u <= a2) {
    const segLen = Math.max(1e-6, a2 - a1);
    srcFrac = b1 + ((u - a1) / segLen) * (b2 - b1);
    relRate = w2 * normWeight;
  } else {
    const segLen = Math.max(1e-6, 1 - a2);
    srcFrac = b2 + ((u - a2) / segLen) * (1 - b2);
    relRate = w3 * normWeight;
  }

  return {
    srcOffset: Math.max(0, Math.min(srcDur, srcFrac * srcDur)),
    playbackRate: Math.max(0.5, Math.min(1.55, Number((relRate * baseScale).toFixed(3)))),
  };
}

/**
 * Generates an FFmpeg `setpts` filter expression for a strictly monotonic 3-phase speed ramp
 * mapping input source duration `[0, srcDur]` -> exact output duration `[0, slotDur]`.
 */
export function buildFfmpegPiecewiseSpeedRampPtsExpr(
  profile: SlotSpeedRampProfile
): string | null {
  if (!profile.enabled) return null;
  const { b1, b2, a1, a2, w1, w2, w3, normWeight, slotDur, srcDur } = profile;
  const s1 = Number((b1 * srcDur).toFixed(4));
  const s2 = Number((b2 * srcDur).toFixed(4));
  const out1 = Number((a1 * slotDur).toFixed(4));
  const out2 = Number((a2 * slotDur).toFixed(4));
  const slope1 = Number(((slotDur / Math.max(0.05, srcDur)) / (w1 * normWeight)).toFixed(5));
  const slope2 = Number(((slotDur / Math.max(0.05, srcDur)) / (w2 * normWeight)).toFixed(5));
  const slope3 = Number(((slotDur / Math.max(0.05, srcDur)) / (w3 * normWeight)).toFixed(5));

  const tIn = '(PTS-STARTPTS)*TB';
  return (
    `setpts='(if(lt(${tIn}\\,${s1})\\,${tIn}*${slope1}\\,` +
    `if(lt(${tIn}\\,${s2})\\,${out1}+(${tIn}-${s1})*${slope2}\\,` +
    `${out2}+(${tIn}-${s2})*${slope3})))/TB'`
  );
}

export interface SlotColorContinuityAdjustment {
  lumaDelta: number;
  warmthDelta: number;
}

/**
 * Smooths harsh exposure (`luma_avg`) and temperature (`warmth_score`) jumps across adjacent shots.
 */
export function computeSlotColorContinuityAdjustments<
  T extends {
    luma_avg?: number | null;
    warmth_score?: number | null;
    hold_with_prev?: boolean;
  },
>(slots: T[]): SlotColorContinuityAdjustment[] {
  if (!Array.isArray(slots) || slots.length === 0) return [];
  return slots.map((cur, idx) => {
    const ownLuma =
      typeof cur.luma_avg === 'number' && Number.isFinite(cur.luma_avg) ? cur.luma_avg : null;
    const ownWarmth =
      typeof cur.warmth_score === 'number' && Number.isFinite(cur.warmth_score)
        ? cur.warmth_score
        : null;

    const prev = idx > 0 && !cur.hold_with_prev ? slots[idx - 1] : null;
    const next = idx + 1 < slots.length && !slots[idx + 1]?.hold_with_prev ? slots[idx + 1] : null;

    let lumaDelta = 0;
    if (ownLuma !== null) {
      const nLumas: number[] = [];
      if (prev && typeof prev.luma_avg === 'number' && Number.isFinite(prev.luma_avg)) {
        nLumas.push(prev.luma_avg);
      }
      if (next && typeof next.luma_avg === 'number' && Number.isFinite(next.luma_avg)) {
        nLumas.push(next.luma_avg);
      }
      if (nLumas.length > 0) {
        const neighborMean = nLumas.reduce((a, b) => a + b, 0) / nLumas.length;
        const target = Math.max(0.34, Math.min(0.72, ownLuma * 0.58 + neighborMean * 0.42));
        const raw = (target - ownLuma) * 0.65;
        if (Math.abs(raw) >= 0.008) {
          lumaDelta = Number(Math.max(-0.075, Math.min(0.075, raw)).toFixed(3));
        }
      }
    }

    let warmthDelta = 0;
    if (ownWarmth !== null) {
      const nWarmths: number[] = [];
      if (prev && typeof prev.warmth_score === 'number' && Number.isFinite(prev.warmth_score)) {
        nWarmths.push(prev.warmth_score);
      }
      if (next && typeof next.warmth_score === 'number' && Number.isFinite(next.warmth_score)) {
        nWarmths.push(next.warmth_score);
      }
      if (nWarmths.length > 0) {
        const neighborMean = nWarmths.reduce((a, b) => a + b, 0) / nWarmths.length;
        const target = ownWarmth * 0.62 + neighborMean * 0.38;
        const raw = (target - ownWarmth) * 0.65;
        if (Math.abs(raw) >= 0.008) {
          warmthDelta = Number(Math.max(-0.06, Math.min(0.06, raw)).toFixed(3));
        }
      }
    }

    return { lumaDelta, warmthDelta };
  });
}

export function buildCanvasColorFilterString(params: {
  colorLook?: string;
  isHook?: boolean;
  hookVisualPop?: boolean;
  isFast720p?: boolean;
  lumaDelta?: number;
  warmthDelta?: number;
}): string {
  const {
    colorLook,
    isHook = false,
    hookVisualPop = false,
    isFast720p = false,
    lumaDelta = 0,
    warmthDelta = 0,
  } = params;
  const hasContShift = Math.abs(lumaDelta) >= 0.01 || Math.abs(warmthDelta) >= 0.012;
  if (
    isFast720p &&
    (!colorLook || colorLook === 'natural_crisp') &&
    !(isHook && hookVisualPop) &&
    !hasContShift
  ) {
    return '';
  }

  let contrast = 1.03;
  let sat = 1.05;
  let bright = 1.01 + lumaDelta;
  if (colorLook === 'clean_bright') {
    contrast = 1.03;
    sat = 1.04;
    bright = 1.06 + lumaDelta;
  } else if (colorLook === 'warm_cozy') {
    contrast = 1.05;
    sat = 1.08;
    bright = 1.02 + lumaDelta;
  } else if (colorLook === 'vivid_promo') {
    contrast = 1.1;
    sat = 1.16;
    bright = 1.02 + lumaDelta;
  }
  if (isHook && hookVisualPop) {
    contrast = Math.max(contrast, 1.08);
    sat = Math.max(sat, 1.1);
  }
  bright = Math.max(0.86, Math.min(1.16, bright));

  let extra = '';
  if (warmthDelta >= 0.012) {
    const sepiaAmt = Math.min(0.14, warmthDelta * 2.1);
    extra = ` sepia(${sepiaAmt.toFixed(2)})`;
  } else if (warmthDelta <= -0.012) {
    const hueDeg = Math.max(-7, warmthDelta * 110);
    extra = ` hue-rotate(${hueDeg.toFixed(1)}deg)`;
  }

  return `contrast(${contrast.toFixed(2)}) saturate(${sat.toFixed(2)}) brightness(${bright.toFixed(2)})${extra}`;
}

