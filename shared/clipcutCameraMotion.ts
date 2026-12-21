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

/**
 * Pita skala target satu slot (Gelombang 5, anti-monoton):
 * - `lebar`: skala target 1.00–1.04 (amplitudo `kekuatan_zoom` 0.02–0.04)
 * - `ketat`: skala target 1.12–1.20 (amplitudo 0.12–0.17)
 * - `netral`: amplitudo preset biasa di antara kedua pita
 * - `statis`: static beat / preset none (skala 1.00, tanpa gerak)
 * Pita dikodekan ke `kekuatan_zoom` yang sudah ada (tanpa pass/filter baru)
 * dan dicerminkan ke metadata `pita_skala`/`skala_target` pada slot.
 */
export type PitaSkalaMotion = 'lebar' | 'ketat' | 'netral' | 'statis';

export interface AssignCameraMotionOptions {
  /**
   * Variasi anti-monoton Gelombang 5 (anti-ulang motion, kontras pita
   * skala, static beat). Default: aktif kecuali env
   * `KATAKLIP_RETENTION_FX=0` (juga false/off/no) mematikan.
   */
  retentionFx?: boolean;
  /** Override jenis_bidikan per indeks slot bila slot tidak membawanya. */
  jenisBidikanPerSlot?: ReadonlyArray<string | null | undefined>;
  /** Override identitas video per indeks slot bila slot tidak membawanya. */
  videoIdPerSlot?: ReadonlyArray<string | number | null | undefined>;
  /** Skala awal/target yang sudah diketahui pemanggil per indeks slot. */
  skalaPerSlot?: ReadonlyArray<number | null | undefined>;
}

/**
 * Kill-switch env variasi retensi Gelombang 5. Aman di browser (tanpa
 * `process` = aktif). `KATAKLIP_RETENTION_FX=0` mengembalikan perilaku
 * planner lama dan mematikan SFX kata kunci baru di server.
 */
export function retentionFxDinonaktifkanDariEnv(
  env?: Record<string, string | undefined>
): boolean {
  const raw = env
    ? env.KATAKLIP_RETENTION_FX
    : (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
        ?.KATAKLIP_RETENTION_FX;
  return ['0', 'false', 'off', 'no'].includes(String(raw || '').trim().toLowerCase());
}

/** Amplitudo deterministik di dalam pita skala (lebar 0.02–0.04, ketat 0.12–0.17). */
function amplitudoPitaSkala(pita: 'lebar' | 'ketat', hash: number): number {
  return pita === 'lebar' ? 0.02 + (hash % 3) * 0.01 : 0.12 + (hash % 6) * 0.01;
}

function pitaDariKekuatan(kekuatan: number): PitaSkalaMotion {
  if (kekuatan <= 0) return 'statis';
  if (kekuatan <= 0.045) return 'lebar';
  if (kekuatan >= 0.115) return 'ketat';
  return 'netral';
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
  /** Jenis bidikan slot (close-up/detail memaksa pita ketat di assign). */
  jenisBidikan?: string | null;
  /** Pita skala target dari planner assign; dikodekan ke kekuatan_zoom. */
  pitaSkala?: 'lebar' | 'ketat' | null;
  /** Static beat terencana (hanya dynamic/energetic, bukan sesudah static). */
  staticBeat?: boolean;
  /** false = perilaku lama (kill-switch KATAKLIP_RETENTION_FX=0). */
  retentionFx?: boolean;
}): {
  camera_motion: CameraMotionType;
  arah_zoom: 'in' | 'out';
  kekuatan_zoom: number;
  motion_speed: number;
  pita_skala: PitaSkalaMotion;
  skala_target: number;
} {
  const presetId = String(params.motionPreset || 'dynamic').toLowerCase() as MotionPresetId;
  const meta = getMotionPresetMeta(presetId);
  const retentionFx = params.retentionFx !== false;

  if (presetId === 'none') {
    return {
      camera_motion: 'static',
      arah_zoom: 'in',
      kekuatan_zoom: 0,
      motion_speed: 1,
      pita_skala: 'statis',
      skala_target: 1,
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

  // Anti-monoton: motion sama tidak boleh berurutan di cabang mana pun
  // (hook/CTA/bukti/generik). Alternatif diambil deterministik dari pool
  // cabang yang sama agar maksud editorial cabang tetap terjaga.
  const hindariSamaDenganPrev = (
    chosen: CameraMotionType,
    pool: CameraMotionType[]
  ): CameraMotionType => {
    if (!retentionFx || !params.prevMotion || chosen !== params.prevMotion) return chosen;
    for (let k = 0; k < pool.length; k++) {
      const cand = pool[(hash + k) % pool.length];
      if (cand !== params.prevMotion) return cand;
    }
    return chosen;
  };

  let chosen: CameraMotionType;
  if (
    retentionFx &&
    params.staticBeat &&
    (presetId === 'dynamic' || presetId === 'energetic') &&
    params.prevMotion !== 'static' &&
    !isHook &&
    !isCta
  ) {
    chosen = 'static';
  } else if (isHook) {
    const hookPool: CameraMotionType[] =
      presetId === 'energetic' || presetId === 'dynamic'
        ? ['punch_in', 'zoom_in', 'pan_left']
        : presetId === 'cinematic'
          ? ['zoom_out', 'pan_left', 'zoom_in']
          : ['zoom_in', 'pan_right', 'zoom_out'];
    chosen = hindariSamaDenganPrev(hookPool[0], hookPool);
  } else if (isCta) {
    const ctaPool: CameraMotionType[] =
      presetId === 'energetic'
        ? ['punch_out', 'zoom_in', 'pan_right']
        : ['zoom_in', 'pan_left', 'zoom_out'];
    chosen = hindariSamaDenganPrev(ctaPool[0], ctaPool);
  } else if (isBukti && dur >= 1.5) {
    const buktiPool: CameraMotionType[] =
      presetId === 'energetic'
        ? ['punch_in', 'zoom_in', 'pan_up']
        : presetId === 'cinematic'
          ? ['pan_left', 'pan_right', 'zoom_in']
          : ['zoom_in', 'pan_left', 'pan_right'];
    chosen = hindariSamaDenganPrev(buktiPool[hash % buktiPool.length], buktiPool);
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
      chosen = retentionFx
        ? hindariSamaDenganPrev(chosen, cycle)
        : cycle[(params.slotIdx + 1) % cycle.length];
    }
  }

  // Minimal preset keeps very short clips static unless >= 1.6s; tetapi dua
  // static berurutan tetap dilarang saat retentionFx aktif.
  if (presetId === 'minimal' && dur < 1.35 && !isHook) {
    chosen = retentionFx && params.prevMotion === 'static' ? 'zoom_in' : 'static';
  }

  const arah_zoom: 'in' | 'out' =
    chosen === 'zoom_out' || chosen === 'punch_out' ? 'out' : 'in';

  const kekuatan_zoom =
    chosen === 'static'
      ? 0
      : retentionFx && params.pitaSkala
        ? amplitudoPitaSkala(params.pitaSkala, hash)
        : zoomAmp;

  return {
    camera_motion: chosen,
    arah_zoom,
    kekuatan_zoom,
    motion_speed: meta.speedScale,
    pita_skala: chosen === 'static' ? 'statis' : (params.pitaSkala ?? pitaDariKekuatan(kekuatan_zoom)),
    // Skala puncak/target slot: akhir frame untuk zoom/punch-in & pan,
    // awal frame untuk zoom/punch-out.
    skala_target: Number((1 + kekuatan_zoom).toFixed(4)),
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
    jenis_bidikan?: string | null;
    video_id?: string | number | null;
    video_file?: string | null;
    scene_class?: string | null;
    required_shot_type?: string | null;
    variasi_ulang?: string | null;
    contrast_role?: string | null;
    hold_with_prev?: boolean;
    terkunci?: boolean;
    pita_skala?: PitaSkalaMotion;
    skala_target?: number;
  },
>(
  slots: T[],
  preset?: MotionPresetId | string | null,
  seed = 'kataklip',
  options?: AssignCameraMotionOptions
): T[] {
  const presetId = String(preset || 'dynamic').toLowerCase() as MotionPresetId;
  const retentionFx = options?.retentionFx ?? !retentionFxDinonaktifkanDariEnv();

  // Perilaku lama persis (kill-switch env / opsi) dan preset none.
  if (!retentionFx || presetId === 'none') {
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
        retentionFx: false,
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

  const bidikanDari = (slot: T, idx: number): string =>
    String(options?.jenisBidikanPerSlot?.[idx] ?? slot.jenis_bidikan ?? '')
      .trim()
      .toLowerCase();
  const videoDari = (slot: T, idx: number): string => {
    const v = options?.videoIdPerSlot?.[idx] ?? slot.video_id ?? slot.video_file ?? null;
    return v == null ? '' : String(v);
  };
  // Slot berurutan dianggap satu run monoton bila bidikan+video sama.
  // Metadata kosong di kedua sisi dianggap sama (risiko monoton), tetapi
  // nilai yang diketahui berbeda selalu memutus run.
  const samaRunDenganPrev = (idx: number): boolean => {
    if (idx <= 0) return false;
    const bCur = bidikanDari(slots[idx], idx);
    const bPrev = bidikanDari(slots[idx - 1], idx - 1);
    const vCur = videoDari(slots[idx], idx);
    const vPrev = videoDari(slots[idx - 1], idx - 1);
    const bidikanSama = bCur === bPrev;
    const videoSama = vCur === vPrev;
    return bidikanSama && videoSama;
  };
  const adalahDetail = (slot: T, idx: number): boolean =>
    slot.scene_class === 'DETAIL' ||
    slot.required_shot_type === 'close-up' ||
    slot.variasi_ulang === 'punch_in_detail' ||
    /close|detail|macro/.test(bidikanDari(slot, idx)) ||
    /detail/i.test(String(slot.peran_alur || ''));
  const adalahCtaAtauClimax = (slot: T): boolean =>
    slot.fase_pacing === 'closing' ||
    slot.contrast_role === 'climax_payoff' ||
    /cta|penutup|climax|klimaks|payoff|reversal/i.test(String(slot.peran_alur || ''));

  // Static beat tiap 3–4 shot bergerak (interval deterministik dari seed)
  // atau tepat sebelum CTA/climax, khusus dynamic/energetic.
  const intervalBeat = 3 + (deterministicHash(seed, 7919) % 2);
  const hasil: T[] = [];
  let prevMotion: CameraMotionType | null = null;
  let prevPita: PitaSkalaMotion | null = null;
  let prevPicked: ReturnType<typeof pickSlotCameraMotion> | null = null;
  let shotBergerakSejakStatic = 0;

  slots.forEach((slot, idx) => {
    // Slot terkunci manual: hormati motion-nya dan jadikan acuan anti-ulang
    // slot berikutnya (pemanggil lama menimpanya kembali setelah assign).
    if (slot.terkunci && slot.camera_motion) {
      prevMotion = slot.camera_motion;
      prevPita = slot.pita_skala ?? pitaDariKekuatan(Number(slot.kekuatan_zoom || 0));
      prevPicked = null;
      shotBergerakSejakStatic =
        slot.camera_motion === 'static' ? 0 : shotBergerakSejakStatic + 1;
      hasil.push({ ...slot });
      return;
    }
    // Kelanjutan shot yang sama (visual hold): motion+skala tidak berubah
    // di tengah shot; ini satu-satunya pengecualian larangan motion sama.
    if (slot.hold_with_prev && prevPicked) {
      hasil.push({
        ...slot,
        camera_motion: prevPicked.camera_motion,
        arah_zoom: prevPicked.arah_zoom,
        kekuatan_zoom: prevPicked.kekuatan_zoom,
        motion_speed: prevPicked.motion_speed,
        pita_skala: prevPicked.pita_skala,
        skala_target: prevPicked.skala_target,
      });
      return;
    }

    const isHook =
      idx === 0 || slot.fase_pacing === 'opening' || /hook/i.test(String(slot.peran_alur || ''));
    const isDetail = adalahDetail(slot, idx);
    const berikutnya = slots[idx + 1];
    const staticBeat = Boolean(
      (presetId === 'dynamic' || presetId === 'energetic') &&
        idx > 0 &&
        prevMotion !== 'static' &&
        !isHook &&
        !isDetail &&
        !adalahCtaAtauClimax(slot) &&
        Number(slot.durasi || 2) >= 0.9 &&
        (shotBergerakSejakStatic >= intervalBeat ||
          (berikutnya != null &&
            adalahCtaAtauClimax(berikutnya) &&
            shotBergerakSejakStatic >= 2))
    );

    // Kontras pita skala dalam run bidikan+video sama: bergantian
    // lebar↔ketat. Hook dan Detail selalu ketat (Detail close-up tetap
    // close-up, tidak pernah dilebarkan oleh alternasi).
    let pitaSkala: 'lebar' | 'ketat' | null = null;
    if (!staticBeat) {
      if (isDetail) {
        pitaSkala = 'ketat';
      } else if (samaRunDenganPrev(idx) || (idx + 1 < slots.length && samaRunDenganPrev(idx + 1))) {
        if (!samaRunDenganPrev(idx)) {
          const skalaAwal = options?.skalaPerSlot?.[idx] ?? slot.skala_target ?? null;
          pitaSkala = isHook
            ? 'ketat'
            : skalaAwal != null && skalaAwal >= 1.12
              ? 'ketat'
              : 'lebar';
        } else {
          pitaSkala = prevPita === 'ketat' ? 'lebar' : 'ketat';
        }
      }
    }

    const picked = pickSlotCameraMotion({
      slotIdx: slot.indeks ?? idx,
      peranAlur: slot.peran_alur,
      fasePacing: slot.fase_pacing,
      slotDurasi: slot.durasi,
      motionPreset: preset,
      seed,
      prevMotion,
      jenisBidikan: bidikanDari(slot, idx) || null,
      pitaSkala,
      staticBeat,
      retentionFx: true,
    });
    prevMotion = picked.camera_motion;
    prevPita = picked.pita_skala;
    prevPicked = picked;
    shotBergerakSejakStatic =
      picked.camera_motion === 'static' ? 0 : shotBergerakSejakStatic + 1;
    hasil.push({
      ...slot,
      camera_motion: picked.camera_motion,
      arah_zoom: picked.arah_zoom,
      kekuatan_zoom: picked.kekuatan_zoom,
      motion_speed: picked.motion_speed,
      pita_skala: picked.pita_skala,
      skala_target: picked.skala_target,
    });
  });
  return hasil;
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

  // Kill-switch: motion_preset=none mengalahkan ROI punch-in, punch detail,
  // dan camera_motion tersimpan apa pun — framing asli tanpa gerak tambahan.
  if (presetId === 'none') {
    return { zoomScale: 1, panOffsetX: 0, panOffsetY: 0 };
  }

  const meta = getMotionPresetMeta(presetId);
  // Static eksplisit (static beat) juga tidak di-override ROI punch biasa;
  // hanya punch_in_detail eksplisit yang tetap mendorong masuk.
  const wantRoiPushIn = Boolean(
    params.isPunchInDetail ||
      (params.requiresRoiPunchIn &&
        params.hasBrandOrRoiBox &&
        params.cameraMotion !== 'static')
  );
  let motion: CameraMotionType =
    (params.cameraMotion as CameraMotionType) ||
    (params.isPunchInDetail
      ? 'punch_in'
      : params.arahZoom === 'out'
        ? 'zoom_out'
        : 'zoom_in');

  if (motion === 'static' && !wantRoiPushIn) {
    return { zoomScale: 1, panOffsetX: 0, panOffsetY: 0 };
  }

  const speed = Math.max(0.5, Math.min(1.5, Number(params.motionSpeed || meta.speedScale || 1)));
  const rawStrength = Number(params.kekuatanZoom ?? meta.zoomRange[1] ?? 0.06);
  const strength = Math.max(0.02, Math.min(0.18, rawStrength));
  // Amplitudo pita skala planner (lebar <=0.045 / ketat >=0.115) dihormati
  // persis sebagai skala target; amplitudo netral lama memakai rumus lama
  // (pan minimum 1.075, punch memakai punchAmp preset).
  const pitaAmp =
    params.kekuatanZoom != null &&
    Number.isFinite(params.kekuatanZoom) &&
    params.kekuatanZoom > 0 &&
    (params.kekuatanZoom <= 0.045 || params.kekuatanZoom >= 0.115)
      ? Math.max(0.01, Math.min(0.2, params.kekuatanZoom))
      : null;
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
      zoomScale = 1 + (pitaAmp ?? strength) * eased;
      break;
    case 'zoom_out':
      zoomScale = 1 + (pitaAmp ?? strength) * (1 - eased);
      break;
    case 'punch_in': {
      const snapDur = Math.min(0.32, Math.max(0.16, slotDur * 0.28)) / speed;
      const snapP = easeOutCubic(Math.min(1, localSec / Math.max(0.08, snapDur)));
      zoomScale =
        pitaAmp != null
          ? 1 + pitaAmp * snapP + Math.min(0.01, pitaAmp * 0.08) * p
          : 1 + punchAmp * snapP + 0.025 * p;
      break;
    }
    case 'punch_out': {
      const snapDur = Math.min(0.34, Math.max(0.18, slotDur * 0.3)) / speed;
      const snapP = easeOutCubic(Math.min(1, localSec / Math.max(0.08, snapDur)));
      zoomScale =
        pitaAmp != null
          ? 1 + pitaAmp * (1 - snapP)
          : 1 + punchAmp * (1 - snapP) + 0.015 * (1 - p);
      break;
    }
    case 'pan_left':
      zoomScale = pitaAmp != null ? 1 + pitaAmp : Math.max(1.075, 1 + strength * 0.75);
      panOffsetX = panAmp * (1 - 2 * eased);
      break;
    case 'pan_right':
      zoomScale = pitaAmp != null ? 1 + pitaAmp : Math.max(1.075, 1 + strength * 0.75);
      panOffsetX = panAmp * (-1 + 2 * eased);
      break;
    case 'pan_up':
      zoomScale = pitaAmp != null ? 1 + pitaAmp : Math.max(1.075, 1 + strength * 0.75);
      panOffsetY = panAmp * 0.85 * (1 - 2 * eased);
      break;
    case 'pan_down':
      zoomScale = pitaAmp != null ? 1 + pitaAmp : Math.max(1.075, 1 + strength * 0.75);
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
  } else if (wantRoiPushIn) {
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

