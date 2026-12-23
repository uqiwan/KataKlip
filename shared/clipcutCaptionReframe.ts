/**
 * Gelombang 6 — caption grouping berbasis gap + safe-zone dan planner
 * reframing per shot mengikuti produk. Konsep dipinjam dari riset
 * clipper (grouping maks 4 kata berbasis gap, crop per shot tanpa
 * interpolasi melewati cut, smoothing + dead zone, blur-fill) tetapi
 * kode ditulis ulang. Satu definisi gaya dipakai preview dan render.
 */

export interface CaptionWord {
  text: string;
  startSec: number;
  endSec: number;
  slotIdx?: number;
}

export interface CaptionGroup {
  text: string;
  words: CaptionWord[];
  startSec: number;
  endSec: number;
}

/** Satu-satunya definisi gaya caption: preview dan render membaca ini. */
export const CAPTION_STYLE = {
  maxWordsPerGroup: 4,
  gapBreakSec: 0.4,
  /** Safe-zone vertikal 9:16: caption di atas area UI bawah platform. */
  safeZoneBottomRatio: 0.16,
  safeZoneTopRatio: 0.08,
  safeZoneSideRatio: 0.06,
  fontSizeRatio: 0.042,
  highlightColor: '#FFD84D',
  textColor: '#FFFFFF',
  outlineColor: '#000000',
} as const;

/**
 * Kelompokkan kata caption: maks 4 kata, putus pada gap >=0,4 dtk
 * (jeda napas) atau tanda akhir kalimat. Tidak mengubah timing kata,
 * jadi karaoke yang ada tetap sinkron.
 */
export function groupCaptionWords(
  words: CaptionWord[],
  opts: { maxWords?: number; gapBreakSec?: number; maxChars?: number } = {}
): CaptionGroup[] {
  const maxWords = opts.maxWords ?? CAPTION_STYLE.maxWordsPerGroup;
  const gapBreak = opts.gapBreakSec ?? CAPTION_STYLE.gapBreakSec;
  const maxChars = opts.maxChars ?? 30;
  const clean = words
    .filter((w) => w.text.trim() && Number.isFinite(w.startSec) && Number.isFinite(w.endSec))
    .sort((a, b) => a.startSec - b.startSec);
  const groups: CaptionGroup[] = [];
  let cur: CaptionWord[] = [];
  const flush = () => {
    if (!cur.length) return;
    groups.push({
      text: cur.map((w) => w.text.trim()).join(' '),
      words: cur,
      startSec: cur[0].startSec,
      endSec: cur[cur.length - 1].endSec,
    });
    cur = [];
  };
  for (const w of clean) {
    const prev = cur[cur.length - 1];
    if (prev) {
      const gap = w.startSec - prev.endSec;
      const chars = cur.map((x) => x.text.trim()).join(' ').length + 1 + w.text.trim().length;
      if (cur.length >= maxWords || chars > maxChars || gap >= gapBreak || (w.slotIdx != null && prev.slotIdx != null && w.slotIdx !== prev.slotIdx) || /[.!?…]$/.test(prev.text.trim())) flush();
    }
    cur.push(w);
  }
  flush();
  return groups;
}

/** Posisi Y caption (rasio tinggi) di dalam safe-zone. */
export function captionSafeZoneY(): number {
  return 1 - CAPTION_STYLE.safeZoneBottomRatio - CAPTION_STYLE.fontSizeRatio * 1.6;
}

export interface SubjectBox {
  x: number; // pusat 0..1
  y: number;
  w: number; // lebar relatif 0..1
  h: number;
}

export interface ReframeShotInput {
  startSec: number;
  endSec: number;
  sourceWidth: number;
  sourceHeight: number;
  /** Kotak subjek/produk per sampel waktu di dalam shot. */
  subjectSamples?: Array<{ t: number; box: SubjectBox }>;
}

export interface ReframePlan {
  needed: boolean;
  mode: 'none' | 'crop_track' | 'blur_fill';
  /** Crop ternormalisasi terhadap sumber; null bila blur-fill/none. */
  crop: { x: number; y: number; w: number; h: number } | null;
  focusX: number;
  focusY: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Rencana reframing SATU shot ke 9:16. Dipanggil per shot sehingga crop
 * tidak pernah interpolasi melewati cut. Smoothing One Euro sederhana +
 * dead zone pada sampel subjek; subjek terlalu menyebar → blur-fill.
 * Footage sudah vertikal → needed=false (nol biaya).
 */
export function planShotReframe(input: ReframeShotInput): ReframePlan {
  const { sourceWidth: W, sourceHeight: H } = input;
  if (!W || !H || H >= W) {
    return { needed: false, mode: 'none', crop: null, focusX: 0.5, focusY: 0.5 };
  }
  const targetRatio = 9 / 16;
  const cropW = clamp((H * targetRatio) / W, 0.05, 1);
  const samples = (input.subjectSamples || []).filter(
    (s) => s.t >= input.startSec && s.t <= input.endSec
  );
  if (!samples.length) {
    return {
      needed: true,
      mode: 'crop_track',
      crop: { x: (1 - cropW) / 2, y: 0, w: cropW, h: 1 },
      focusX: 0.5,
      focusY: 0.5,
    };
  }
  const maxSubjectW = Math.max(...samples.map((s) => s.box.w));
  if (maxSubjectW > cropW * 1.15) {
    // Subjek menyebar lebih lebar dari crop vertikal: jangan potong paksa.
    return { needed: true, mode: 'blur_fill', crop: null, focusX: 0.5, focusY: 0.5 };
  }
  // One Euro-ish smoothing + dead zone 0,03 pada pusat subjek.
  let fx = samples[0].box.x + samples[0].box.w / 2;
  let fy = samples[0].box.y + samples[0].box.h / 2;
  for (let i = 1; i < samples.length; i++) {
    const dx = samples[i].box.x + samples[i].box.w / 2 - fx;
    const dy = samples[i].box.y + samples[i].box.h / 2 - fy;
    if (Math.abs(dx) > 0.03) fx += dx * 0.35;
    if (Math.abs(dy) > 0.03) fy += dy * 0.35;
  }
  fx = clamp(fx, cropW / 2, 1 - cropW / 2);
  fy = clamp(fy, 0.2, 0.8);
  return {
    needed: true,
    mode: 'crop_track',
    crop: { x: fx - cropW / 2, y: 0, w: cropW, h: 1 },
    focusX: fx,
    focusY: fy,
  };
}
