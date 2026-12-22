/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Verifier vision per slot (Gelombang 3, keselarasan lanjutan).
 *
 * Menilai frame AWAL/TENGAH/AKHIR klip terpilih tiap slot terhadap narasi,
 * panduan visual tahap 4, dan struktur slot. Hasilnya metadata QC saja
 * (status + alasan per slot): verifier ini TIDAK memblokir render, tidak
 * menukar klip, dan tidak mengubah pilihan planner.
 *
 * Modul murni + terinjeksi: pemanggil vision dan penyedia frame disuntikkan
 * oleh jalur server (`server/clipcut/services/slot_verifier.ts`), sehingga
 * inti ini bisa diuji tanpa API key, tanpa ffmpeg, dan tanpa jaringan.
 *
 * Aturan panggilan (Gelombang 4, verifier selektif):
 * - Mode `off` (kill-switch KATAKLIP_SLOT_VERIFIER=0) => semua slot
 *   `dilewati`, penyedia frame dan pemanggil vision tidak disentuh sama
 *   sekali (nol panggilan).
 * - Mode `selective` (default server): hanya slot ragu yang dinilai —
 *   alignment terpilih < 0,62, margin peringkat 1-2 < 0,08, conceptHits=0,
 *   atau varian beralih/tak dikenal — dengan cap jumlah slot. Slot yakin
 *   `dilewati` tanpa ekstraksi frame/panggilan vision.
 * - Mode `all`: semua slot dinilai (perilaku lama).
 * - Cache dicek sebelum API key: cache hit tidak menambah panggilan Gemini
 *   dan tetap terbaca tanpa API key.
 * - Tanpa API key, cache miss pada slot terpilih => `tidak_dinilai`
 *   tanpa panggilan jaringan (bukan error, tidak memblokir render).
 * - Kegagalan/timeout pemanggil => `tidak_dinilai` untuk slot itu saja;
 *   hasil gagal tidak di-cache agar bisa dicoba lagi pada run berikutnya.
 */

export type SlotVerifierStatus =
  | 'cocok'
  | 'ragu'
  | 'tidak_cocok'
  | 'tidak_dinilai'
  | 'dilewati';

export type SlotFramePosition = 'awal' | 'tengah' | 'akhir';

export interface SlotVerifierFrameRef {
  position: SlotFramePosition;
  /** Hash isi frame bila penyedia sudah punya; bila tidak, identitas sumber dipakai. */
  hash?: string | null;
  videoId?: number | string | null;
  videoFile?: string | null;
  sourceSha256?: string | null;
  timestampSec?: number | null;
}

export interface SlotVerifierSlotInput {
  slotIndex: number;
  narration: string;
  /** Panduan visual tahap 4 untuk slot ini. */
  visualDirection?: string | null;
  structure: {
    anchor?: string | null;
    segmentName?: string | null;
    segmentSubtype?: string | null;
    structureName?: string | null;
    peranAlur?: string | null;
  };
  requiredParts?: string[];
  requiredActions?: string[];
  frames: SlotVerifierFrameRef[];
  /**
   * Sinyal keraguan untuk mode selektif (diisi planner/server). Field yang
   * tidak diisi (undefined) tidak dianggap ragu; `variantKey: null`
   * eksplisit berarti varian tak dikenal kecuali `variantKnown: true`
   * (produk memang tanpa varian / warna tidak relevan).
   */
  chosenAlignment?: number | null;
  alignmentMargin?: number | null;
  conceptHits?: number | null;
  variantKey?: string | null;
  variantLabel?: string | null;
  warnaDominanProduk?: string | null;
  variantKnown?: boolean | null;
  establishedVariantKey?: string | null;
  variantSwitched?: boolean | null;
  neighborVariantKeys?: Array<string | null> | null;
  /** Konteks varian slot tetangga untuk prompt (diisi otomatis bila kosong). */
  neighborVariants?: Array<{
    slotIndex: number;
    variantKey?: string | null;
    label?: string | null;
  }> | null;
  /** Gelombang 13: kata kunci utama slot yang wajib dibuktikan visual. */
  kataKunci?: {
    id?: string | null;
    label?: string | null;
    kekuatan?: 'keras' | 'lunak' | null;
    visualWajib?: string | null;
    saranShot?: string | null;
    status?: string | null;
  } | null;
}

export type SlotVerifierMode = 'off' | 'selective' | 'all';

export const SLOT_VERIFIER_ALIGNMENT_THRESHOLD = 0.62;
export const SLOT_VERIFIER_MARGIN_THRESHOLD = 0.08;
export const SLOT_VERIFIER_DEFAULT_MAX = 4;

export interface SlotVerifierDoubtSignal {
  slotIndex: number;
  chosenAlignment?: number | null;
  alignmentMargin?: number | null;
  conceptHits?: number | null;
  variantKey?: string | null;
  variantKnown?: boolean | null;
  establishedVariantKey?: string | null;
  variantSwitched?: boolean | null;
  neighborVariantKeys?: Array<string | null> | null;
}

export interface SlotVerifierDoubtAssessment {
  slotIndex: number;
  ragu: boolean;
  /** Kode alasan: alignment_rendah|margin_tipis|concept_hits_nol|varian_beralih|varian_tak_dikenal. */
  alasan: string[];
  /** Prioritas penilaian; lebih besar = lebih ragu (untuk cap). */
  prioritas: number;
}

function normalizeVariantKey(raw: unknown): string | null {
  const v = String(raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return v || null;
}

/**
 * Menilai apakah satu slot cukup ragu untuk diverifikasi vision.
 * Murni; sinyal yang tidak diisi tidak menghukum slot.
 */
export function nilaiKeraguanSlotVerifier(
  signal: SlotVerifierDoubtSignal
): SlotVerifierDoubtAssessment {
  const alasan: string[] = [];
  let prioritas = 0;
  const alignment =
    typeof signal.chosenAlignment === 'number' &&
    Number.isFinite(signal.chosenAlignment)
      ? signal.chosenAlignment > 1
        ? signal.chosenAlignment / 100
        : signal.chosenAlignment
      : null;
  if (alignment != null && alignment < SLOT_VERIFIER_ALIGNMENT_THRESHOLD) {
    alasan.push('alignment_rendah');
    prioritas += 2 + (SLOT_VERIFIER_ALIGNMENT_THRESHOLD - alignment) * 4;
  }
  if (
    typeof signal.alignmentMargin === 'number' &&
    Number.isFinite(signal.alignmentMargin) &&
    signal.alignmentMargin < SLOT_VERIFIER_MARGIN_THRESHOLD
  ) {
    alasan.push('margin_tipis');
    prioritas += 1 + (SLOT_VERIFIER_MARGIN_THRESHOLD - signal.alignmentMargin) * 6;
  }
  if (signal.conceptHits === 0) {
    alasan.push('concept_hits_nol');
    prioritas += 1.5;
  }
  const variantKey = normalizeVariantKey(signal.variantKey);
  const established = normalizeVariantKey(signal.establishedVariantKey);
  const neighborKeys = (signal.neighborVariantKeys || [])
    .map(normalizeVariantKey)
    .filter(Boolean) as string[];
  const switched =
    signal.variantSwitched === true ||
    (signal.variantSwitched !== false &&
      Boolean(variantKey) &&
      ((Boolean(established) && established !== variantKey) ||
        neighborKeys.some((k) => k !== variantKey)));
  if (switched) {
    alasan.push('varian_beralih');
    prioritas += 1.25;
  }
  const variantUnknown =
    signal.variantKnown === false ||
    (signal.variantKnown !== true &&
      'variantKey' in signal &&
      signal.variantKey != null &&
      !variantKey) ||
    (signal.variantKnown !== true &&
      'variantKey' in signal &&
      signal.variantKey === null);
  if (variantUnknown) {
    alasan.push('varian_tak_dikenal');
    prioritas += 0.75;
  }
  return {
    slotIndex: signal.slotIndex,
    ragu: alasan.length > 0,
    alasan,
    prioritas: Number(prioritas.toFixed(4)),
  };
}

/**
 * Memilih slot ragu untuk diverifikasi, terurut paling ragu dulu,
 * dibatasi cap (default 4). Slot yakin tidak pernah terpilih.
 */
export function pilihSlotVerifierRagu(
  signals: SlotVerifierDoubtSignal[],
  cap: number = SLOT_VERIFIER_DEFAULT_MAX
): {
  terpilih: SlotVerifierDoubtAssessment[];
  dilewatiYakin: SlotVerifierDoubtAssessment[];
  cap: number;
} {
  const batas = Math.max(0, Math.floor(Number.isFinite(cap) ? cap : SLOT_VERIFIER_DEFAULT_MAX));
  const assessed = (signals || []).map(nilaiKeraguanSlotVerifier);
  const ragu = assessed
    .filter((a) => a.ragu)
    .sort((a, b) => b.prioritas - a.prioritas || a.slotIndex - b.slotIndex);
  return {
    terpilih: ragu.slice(0, batas),
    dilewatiYakin: assessed.filter((a) => !a.ragu),
    cap: batas,
  };
}

export interface SlotVerifierFrameImage {
  /** Posisi yang terwakili gambar ini (strip gabungan: ketiganya). */
  positions: SlotFramePosition[];
  mimeType: string;
  dataBase64: string;
}

export interface SlotVerifierVerdict {
  status: Extract<SlotVerifierStatus, 'cocok' | 'ragu' | 'tidak_cocok'>;
  /** 0..100 */
  skor: number;
  alasan: string;
  masalah: string | null;
  catatanFrame: Partial<Record<SlotFramePosition, string>>;
}

export interface SlotVerifierSlotResult {
  slot_index: number;
  status: SlotVerifierStatus;
  skor: number | null;
  alasan: string;
  masalah: string | null;
  catatan_frame: Partial<Record<SlotFramePosition, string>>;
  sumber: 'cache' | 'vision' | 'dilewati' | 'gagal';
  cache_key: string;
  /** Alasan slot dipilih verifier selektif (kosong untuk slot yakin). */
  alasan_keraguan?: string[];
}

export interface SlotVerifierReport {
  status: SlotVerifierStatus;
  /** QC verifier tidak pernah memblokir render. */
  memblokir_render: false;
  dapat_dilanjutkan: true;
  aktif: boolean;
  ringkasan: string;
  slot: SlotVerifierSlotResult[];
  slot_bermasalah: number[];
  pesan: string[];
  statistik: {
    total: number;
    dari_cache: number;
    panggilan_vision: number;
    dilewati: number;
    gagal: number;
  };
  mode?: SlotVerifierMode;
  /** Indeks slot yang dipilih untuk dinilai (mode selektif: slot ragu saja). */
  slot_dipilih?: number[];
  /** Indeks slot yakin yang dilewati mode selektif. */
  slot_dilewati_yakin?: number[];
}

export interface SlotVerifierCache {
  get(key: string): SlotVerifierSlotResult | null | undefined;
  set(key: string, result: SlotVerifierSlotResult): void;
}

export type SlotVerifierVisionCaller = (params: {
  slot: SlotVerifierSlotInput;
  prompt: string;
  frames: SlotVerifierFrameImage[];
}) => Promise<unknown>;

export type SlotVerifierFrameProvider = (
  slot: SlotVerifierSlotInput
) => Promise<SlotVerifierFrameImage[] | null>;

const VERIFIER_CACHE_VERSION = 'slot_verifier_v2_kata_kunci';

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonical(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
    .join(',')}}`;
}

/** Hash stabil cyrb53 dua seed (cukup untuk kunci cache, bukan keamanan). */
function stableHash(text: string): string {
  const run = (seed: number): number => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 =
      Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
      Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 =
      Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
      Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  };
  return `${run(0).toString(16)}${run(0x9e3779b9).toString(16)}`;
}

function frameIdentity(ref: SlotVerifierFrameRef): string {
  if (ref.hash) return `hash:${ref.hash}`;
  const ts =
    typeof ref.timestampSec === 'number' && Number.isFinite(ref.timestampSec)
      ? ref.timestampSec.toFixed(2)
      : '?';
  return [
    ref.sourceSha256 || '',
    ref.videoFile || '',
    ref.videoId ?? '',
    ts,
  ].join(':');
}

/**
 * Kunci cache per slot: hash dari narasi + panduan visual + struktur +
 * bagian/aksi wajib + identitas ketiga frame. Berubah salah satu saja
 * (termasuk frame terpilih) => kunci baru => penilaian ulang.
 * `salt` dipakai pemanggil untuk memisahkan model/versi prompt.
 */
export function buildSlotVerifierCacheKey(
  slot: SlotVerifierSlotInput,
  salt?: string | null
): string {
  const payload = {
    v: VERIFIER_CACHE_VERSION,
    salt: salt || '',
    narration: String(slot.narration || '').trim(),
    visualDirection: String(slot.visualDirection || '').trim(),
    structure: {
      anchor: slot.structure?.anchor || null,
      segmentName: slot.structure?.segmentName || null,
      segmentSubtype: slot.structure?.segmentSubtype || null,
      structureName: slot.structure?.structureName || null,
      peranAlur: slot.structure?.peranAlur || null,
    },
    kataKunci: slot.kataKunci
      ? {
          id: slot.kataKunci.id || null,
          kekuatan: slot.kataKunci.kekuatan || null,
          visualWajib: slot.kataKunci.visualWajib || null,
        }
      : null,
    requiredParts: [...(slot.requiredParts || [])].sort(),
    requiredActions: [...(slot.requiredActions || [])].sort(),
    variantKey: normalizeVariantKey(
      slot.variantKey || slot.warnaDominanProduk || slot.variantLabel
    ),
    neighborVariants: [...(slot.neighborVariants || [])]
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map(
        (n) =>
          `${n.slotIndex}=${normalizeVariantKey(n.variantKey || n.label) || '?'}`
      ),
    frames: [...(slot.frames || [])]
      .sort((a, b) => a.position.localeCompare(b.position))
      .map((f) => `${f.position}=${frameIdentity(f)}`),
  };
  return `${VERIFIER_CACHE_VERSION}_${stableHash(canonical(payload))}`;
}

/** Prompt penilaian satu slot; frame terlampir awal-tengah-akhir. */
export function buildSlotVerifierPrompt(slot: SlotVerifierSlotInput): string {
  const s = slot.structure || {};
  const struktur = [
    s.anchor ? `anchor=${s.anchor}` : null,
    s.segmentName ? `segmen="${s.segmentName}"` : null,
    s.segmentSubtype ? `subtype=${s.segmentSubtype}` : null,
    s.structureName ? `struktur="${s.structureName}"` : null,
    s.peranAlur ? `peran="${s.peranAlur}"` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const parts = (slot.requiredParts || []).filter(Boolean);
  const actions = (slot.requiredActions || []).filter(Boolean);
  const variantLabel =
    slot.variantLabel || slot.warnaDominanProduk || slot.variantKey || null;
  const tetangga = (slot.neighborVariants || [])
    .filter((n) => n && (n.variantKey || n.label))
    .map((n) => `slot ${n.slotIndex + 1}=${n.label || n.variantKey}`)
    .join(', ');
  return (
    `Kamu adalah pemeriksa QC visual video affiliate. Gambar terlampir adalah frame AWAL, TENGAH, dan AKHIR (berurutan) dari klip yang terpilih untuk satu slot.\n` +
    `Narasi voice over slot ini: "${String(slot.narration || '').trim()}"\n` +
    (slot.visualDirection
      ? `Panduan visual tahap 4: "${String(slot.visualDirection).trim()}"\n`
      : '') +
    (struktur ? `Struktur slot: ${struktur}.\n` : '') +
    (slot.kataKunci?.id
      ? `Kata kunci slot ini: "${slot.kataKunci.label || slot.kataKunci.id}" (${slot.kataKunci.kekuatan || 'lunak'})${slot.kataKunci.visualWajib ? ` — visual yang wajib membuktikannya: ${slot.kataKunci.visualWajib}` : ''}. ${slot.kataKunci.kekuatan === 'keras' ? 'Kata kunci keras: nilai tidak_cocok bila frame tidak benar-benar memperlihatkan bukti itu (mis. bahan wajib detail bahan, jahitan wajib detail jahitan, merek wajib kemasan bermerek terbaca, kaki jenjang wajib model berkaki penuh terlihat).' : 'Kata kunci lunak: cukup arahkan penilaian, bukan penentu tunggal.'}\n`
      : '') +
    (parts.length ? `Bagian produk yang wajib tampak: ${parts.join(', ')}.\n` : '') +
    (actions.length ? `Aksi yang wajib tampak: ${actions.join(', ')}.\n` : '') +
    (variantLabel
      ? `Varian/warna dominan produk yang diharapkan pada slot ini: ${variantLabel}. Periksa warna dominan produk pada frame benar-benar varian tersebut.\n`
      : '') +
    (tetangga
      ? `Konteks varian slot tetangga: ${tetangga}. Laporkan sebagai masalah bila warna dominan produk pada frame beralih dari varian tetangga/dominan tanpa disebut narasi atau panduan visual (showcase pilihan warna di CTA adalah pengecualian).\n`
      : '') +
    `Nilai apakah ketiga frame benar-benar memperlihatkan isi narasi dan panduan visual di atas, sesuai peran struktur slot (Hook penghenti scroll; produk sebagai solusi/unboxing/merek terbaca; detail produk jarak dekat; CTA produk dalam keadaan terbaik). ` +
    `Periksa juga frame kosong/transisi, blur/gelap, produk tidak tampak, atau adegan yang bertentangan dengan narasi.\n` +
    `Jawab HANYA JSON: {"status":"cocok"|"ragu"|"tidak_cocok","skor":0-100,"alasan":"1 kalimat konkret bahasa Indonesia","masalah":"ringkasan masalah atau string kosong","catatan_frame":{"awal":"...","tengah":"...","akhir":"..."}}`
  );
}

function normalizeStatus(raw: unknown): SlotVerifierVerdict['status'] | null {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (s === 'cocok' || s === 'match' || s === 'sesuai' || s === 'pass') return 'cocok';
  if (s === 'ragu' || s === 'uncertain' || s === 'kurang' || s === 'minor') return 'ragu';
  if (
    s === 'tidak_cocok' ||
    s === 'salah' ||
    s === 'mismatch' ||
    s === 'tidak_sesuai' ||
    s === 'fail'
  ) {
    return 'tidak_cocok';
  }
  return null;
}

/**
 * Parser toleran untuk jawaban vision: menerima objek, string JSON, atau
 * string JSON di dalam pagar kode / teks lain. Mengembalikan null bila
 * tidak ada status maupun skor yang bisa dipercaya.
 */
export function parseSlotVerifierResponse(raw: unknown): SlotVerifierVerdict | null {
  let obj: Record<string, unknown> | null = null;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  } else if (typeof raw === 'string') {
    const text = raw.trim();
    const candidates = [text];
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) candidates.push(fenced[1].trim());
    const braced = text.match(/\{[\s\S]*\}/);
    if (braced) candidates.push(braced[0]);
    for (const cand of candidates) {
      try {
        const parsed = JSON.parse(cand);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          obj = parsed as Record<string, unknown>;
          break;
        }
      } catch {
        // coba kandidat berikutnya
      }
    }
  }
  if (!obj) return null;

  const scoreRaw = Number(obj.skor ?? obj.score ?? obj.match_score ?? obj.nilai);
  const hasScore = Number.isFinite(scoreRaw);
  let status = normalizeStatus(obj.status ?? obj.verdict ?? obj.hasil);
  if (!status && hasScore) {
    status = scoreRaw >= 75 ? 'cocok' : scoreRaw >= 55 ? 'ragu' : 'tidak_cocok';
  }
  if (!status) return null;
  const skor = hasScore
    ? Math.max(0, Math.min(100, Math.round(scoreRaw)))
    : status === 'cocok'
      ? 85
      : status === 'ragu'
        ? 62
        : 35;
  const alasan = String(obj.alasan ?? obj.reason ?? obj.penjelasan ?? '')
    .trim()
    .slice(0, 240);
  const masalahRaw = String(obj.masalah ?? obj.issue ?? obj.problem ?? '')
    .trim()
    .slice(0, 200);
  const catatanRaw =
    obj.catatan_frame && typeof obj.catatan_frame === 'object'
      ? (obj.catatan_frame as Record<string, unknown>)
      : obj.frame_notes && typeof obj.frame_notes === 'object'
        ? (obj.frame_notes as Record<string, unknown>)
        : {};
  const catatanFrame: Partial<Record<SlotFramePosition, string>> = {};
  for (const pos of ['awal', 'tengah', 'akhir'] as SlotFramePosition[]) {
    const note = String(catatanRaw[pos] ?? '').trim().slice(0, 160);
    if (note) catatanFrame[pos] = note;
  }
  return {
    status,
    skor,
    alasan:
      alasan ||
      (status === 'cocok'
        ? 'Frame selaras dengan narasi dan panduan visual.'
        : 'Frame belum sepenuhnya selaras dengan narasi/panduan visual.'),
    masalah: masalahRaw || (status === 'cocok' ? null : alasan || null),
    catatanFrame,
  };
}

/** Cache in-memory sederhana (server memakai cache file; test memakai ini). */
export function createMemorySlotVerifierCache(): SlotVerifierCache & {
  size: () => number;
} {
  const map = new Map<string, SlotVerifierSlotResult>();
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, result) => {
      map.set(key, result);
    },
    size: () => map.size,
  };
}

function skippedResult(
  slot: SlotVerifierSlotInput,
  cacheKey: string,
  alasan: string
): SlotVerifierSlotResult {
  return {
    slot_index: slot.slotIndex,
    status: 'dilewati',
    skor: null,
    alasan,
    masalah: null,
    catatan_frame: {},
    sumber: 'dilewati',
    cache_key: cacheKey,
  };
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`timeout ${Math.round(timeoutMs / 1000)} dtk`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Menjalankan verifier untuk semua slot. Tidak pernah throw: setiap
 * kegagalan menjadi status per slot dan laporan tetap kembali, sehingga
 * pemanggil (pipeline render) tidak pernah terblokir oleh verifier.
 */
export async function verifySlotsWithVision(params: {
  slots: SlotVerifierSlotInput[];
  /** Kompatibilitas lama: true = mode all, false = off (bila mode kosong). */
  enabled: boolean;
  /** Mode verifier; server mengisinya dari env (default selektif). */
  mode?: SlotVerifierMode;
  /** Cap slot ragu pada mode selektif (default 4). */
  maxSlots?: number;
  /** Sinyal keraguan per slotIndex, menimpa/melengkapi sinyal di slot. */
  selectionSignals?: SlotVerifierDoubtSignal[];
  hasApiKey: boolean | (() => boolean);
  cache?: SlotVerifierCache | null;
  cacheSalt?: string | null;
  frameProvider: SlotVerifierFrameProvider;
  callVision: SlotVerifierVisionCaller;
  concurrency?: number;
  timeoutMs?: number;
}): Promise<SlotVerifierReport> {
  const mode: SlotVerifierMode =
    params.mode || (params.enabled ? 'all' : 'off');
  const rawSlots = params.slots || [];
  // Konteks varian tetangga untuk prompt: diisi dari slot sebelum/sesudah
  // bila pemanggil belum mengisinya.
  const slots: SlotVerifierSlotInput[] = rawSlots.map((slot, i) => {
    if (slot.neighborVariants && slot.neighborVariants.length > 0) return slot;
    const tetangga = [rawSlots[i - 1], rawSlots[i + 1]]
      .filter(Boolean)
      .filter((n) => n.variantKey || n.variantLabel || n.warnaDominanProduk)
      .map((n) => ({
        slotIndex: n.slotIndex,
        variantKey: n.variantKey ?? null,
        label: n.variantLabel || n.warnaDominanProduk || n.variantKey || null,
      }));
    return tetangga.length > 0 ? { ...slot, neighborVariants: tetangga } : slot;
  });
  const results: SlotVerifierSlotResult[] = new Array(slots.length);
  let visionCalls = 0;

  const keyOf = (slot: SlotVerifierSlotInput) =>
    buildSlotVerifierCacheKey(slot, params.cacheSalt);

  if (mode === 'off') {
    slots.forEach((slot, i) => {
      results[i] = skippedResult(
        slot,
        keyOf(slot),
        'Verifier vision per slot nonaktif (KATAKLIP_SLOT_VERIFIER=0).'
      );
    });
    return buildReport(results, false, 0, {
      mode,
      slotDipilih: [],
      slotDilewatiYakin: [],
    });
  }

  // Pemilihan slot ragu (mode selektif). Varian mapan diturunkan dari slot
  // sebelumnya bila pemanggil tidak mengisinya, agar peralihan varian
  // terdeteksi hanya dari variantKey per slot.
  const signalByIndex = new Map(
    (params.selectionSignals || []).map((s) => [s.slotIndex, s])
  );
  let varianMapanSebelumnya: string | null = null;
  const signals: SlotVerifierDoubtSignal[] = slots.map((slot) => {
    const override = signalByIndex.get(slot.slotIndex) || ({} as SlotVerifierDoubtSignal);
    const signal: SlotVerifierDoubtSignal = {
      slotIndex: slot.slotIndex,
      chosenAlignment: override.chosenAlignment ?? slot.chosenAlignment,
      alignmentMargin: override.alignmentMargin ?? slot.alignmentMargin,
      conceptHits: override.conceptHits ?? slot.conceptHits,
      variantKnown: override.variantKnown ?? slot.variantKnown,
      variantSwitched: override.variantSwitched ?? slot.variantSwitched,
      neighborVariantKeys:
        override.neighborVariantKeys ??
        slot.neighborVariantKeys ??
        (slot.neighborVariants || []).map((n) => n.variantKey ?? n.label ?? null),
      establishedVariantKey:
        override.establishedVariantKey ??
        slot.establishedVariantKey ??
        varianMapanSebelumnya,
    };
    // Pertahankan beda undefined (tak ada sinyal) vs null (tak dikenal).
    if ('variantKey' in override) signal.variantKey = override.variantKey;
    else if ('variantKey' in slot) signal.variantKey = slot.variantKey;
    else if (slot.warnaDominanProduk || slot.variantLabel) {
      signal.variantKey = slot.warnaDominanProduk || slot.variantLabel;
    }
    const ownKey = normalizeVariantKey(signal.variantKey);
    if (ownKey && !varianMapanSebelumnya) varianMapanSebelumnya = ownKey;
    return signal;
  });
  // Gelombang 7: mode all menilai semua slot, tetapi cap biaya tetap
  // berlaku (maxSlots): slot ragu diprioritaskan, sisanya urut slot.
  const capAll =
    mode === 'all' && typeof params.maxSlots === 'number' && Number.isFinite(params.maxSlots)
      ? Math.max(0, Math.floor(params.maxSlots))
      : null;
  const pemilihan =
    mode === 'selective'
      ? pilihSlotVerifierRagu(
          signals,
          params.maxSlots ?? SLOT_VERIFIER_DEFAULT_MAX
        )
      : capAll != null && slots.length > capAll
        ? (() => {
            const ragu = pilihSlotVerifierRagu(signals, capAll);
            const terpilih = [...ragu.terpilih];
            const sudah = new Set(terpilih.map((a) => a.slotIndex));
            for (const slot of slots) {
              if (terpilih.length >= capAll) break;
              if (!sudah.has(slot.slotIndex)) {
                terpilih.push({ slotIndex: slot.slotIndex, alasan: ['rerank semua slot (Gelombang 7)'] } as any);
                sudah.add(slot.slotIndex);
              }
            }
            return { terpilih, dilewatiYakin: [] as any[] };
          })()
        : null;
  const terpilihSet = new Set(
    pemilihan
      ? pemilihan.terpilih.map((a) => a.slotIndex)
      : slots.map((s) => s.slotIndex)
  );
  const alasanByIndex = new Map(
    (pemilihan?.terpilih || []).map((a) => [a.slotIndex, a.alasan])
  );
  const slotDipilih = slots
    .filter((s) => terpilihSet.has(s.slotIndex))
    .map((s) => s.slotIndex);
  const slotDilewatiYakin = pemilihan
    ? pemilihan.dilewatiYakin.map((a) => a.slotIndex)
    : [];

  const hasKey =
    typeof params.hasApiKey === 'function'
      ? Boolean(params.hasApiKey())
      : Boolean(params.hasApiKey);
  const timeoutMs = params.timeoutMs ?? 25_000;

  const runSlot = async (slot: SlotVerifierSlotInput, idx: number) => {
    const cacheKey = keyOf(slot);
    const alasanKeraguan = alasanByIndex.get(slot.slotIndex) || [];
    try {
      const cached = params.cache?.get(cacheKey);
      if (cached && cached.status !== 'dilewati' && cached.status !== 'tidak_dinilai') {
        results[idx] = {
          ...cached,
          slot_index: slot.slotIndex,
          sumber: 'cache',
          alasan_keraguan: alasanKeraguan,
        };
        return;
      }
    } catch {
      // cache rusak tidak boleh menggagalkan verifier
    }
    if (!terpilihSet.has(slot.slotIndex)) {
      // Slot yakin (atau ragu di luar cap): tidak diekstrak framenya dan
      // tidak dipanggil vision-nya.
      const diLuarCap =
        mode === 'selective' &&
        nilaiKeraguanSlotVerifier(signals[idx]).ragu;
      results[idx] = {
        ...skippedResult(
          slot,
          cacheKey,
          diLuarCap
            ? 'Slot ragu tetapi di luar cap verifier selektif; tidak dinilai pada run ini.'
            : 'Slot cukup yakin (alignment/margin/concept/varian) sehingga tidak dipilih verifier selektif.'
        ),
        alasan_keraguan: diLuarCap
          ? nilaiKeraguanSlotVerifier(signals[idx]).alasan
          : [],
      };
      return;
    }
    if (!hasKey) {
      // Tanpa API key: tetap tidak_dinilai, nol panggilan jaringan/frame.
      results[idx] = {
        slot_index: slot.slotIndex,
        status: 'tidak_dinilai',
        skor: null,
        alasan:
          'API key Gemini tidak tersedia; slot ragu tidak dinilai tanpa panggilan jaringan.',
        masalah: null,
        catatan_frame: {},
        sumber: 'dilewati',
        cache_key: cacheKey,
        alasan_keraguan: alasanKeraguan,
      };
      return;
    }
    try {
      const frames = await withTimeout(
        Promise.resolve(params.frameProvider(slot)),
        timeoutMs
      );
      if (!frames || frames.length === 0) {
        results[idx] = {
          slot_index: slot.slotIndex,
          status: 'tidak_dinilai',
          skor: null,
          alasan: 'Frame awal/tengah/akhir slot tidak bisa diekstrak.',
          masalah: 'Ekstraksi frame gagal.',
          catatan_frame: {},
          sumber: 'gagal',
          cache_key: cacheKey,
          alasan_keraguan: alasanKeraguan,
        };
        return;
      }
      visionCalls++;
      const raw = await withTimeout(
        Promise.resolve(
          params.callVision({
            slot,
            prompt: buildSlotVerifierPrompt(slot),
            frames,
          })
        ),
        timeoutMs
      );
      const verdict = parseSlotVerifierResponse(raw);
      if (!verdict) {
        results[idx] = {
          slot_index: slot.slotIndex,
          status: 'tidak_dinilai',
          skor: null,
          alasan: 'Jawaban verifier tidak bisa dibaca sebagai penilaian slot.',
          masalah: 'Format jawaban vision tidak valid.',
          catatan_frame: {},
          sumber: 'gagal',
          cache_key: cacheKey,
          alasan_keraguan: alasanKeraguan,
        };
        return;
      }
      const result: SlotVerifierSlotResult = {
        slot_index: slot.slotIndex,
        status: verdict.status,
        skor: verdict.skor,
        alasan: verdict.alasan,
        masalah: verdict.masalah,
        catatan_frame: verdict.catatanFrame,
        sumber: 'vision',
        cache_key: cacheKey,
        alasan_keraguan: alasanKeraguan,
      };
      results[idx] = result;
      try {
        params.cache?.set(cacheKey, result);
      } catch {
        // gagal menulis cache tidak menggagalkan penilaian
      }
    } catch (err) {
      results[idx] = {
        slot_index: slot.slotIndex,
        status: 'tidak_dinilai',
        skor: null,
        alasan: `Verifier gagal menilai slot ini (${String(
          (err as Error)?.message || err || 'error'
        ).slice(0, 120)}); render tidak diblokir.`,
        masalah: 'Panggilan verifier gagal/timeout.',
        catatan_frame: {},
        sumber: 'gagal',
        cache_key: cacheKey,
        alasan_keraguan: alasanKeraguan,
      };
    }
  };

  const concurrency = Math.max(1, Math.min(4, params.concurrency ?? 3));
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, slots.length)) },
    async () => {
      while (cursor < slots.length) {
        const idx = cursor++;
        await runSlot(slots[idx], idx);
      }
    }
  );
  await Promise.all(workers);
  return buildReport(results, true, visionCalls, {
    mode,
    slotDipilih,
    slotDilewatiYakin,
  });
}

function buildReport(
  slotResults: SlotVerifierSlotResult[],
  aktif: boolean,
  visionCalls: number,
  extra?: {
    mode: SlotVerifierMode;
    slotDipilih: number[];
    slotDilewatiYakin: number[];
  }
): SlotVerifierReport {
  const rank: Record<SlotVerifierStatus, number> = {
    dilewati: 0,
    cocok: 1,
    tidak_dinilai: 2,
    ragu: 3,
    tidak_cocok: 4,
  };
  const assessed = slotResults.filter(
    (r) => r.status === 'cocok' || r.status === 'ragu' || r.status === 'tidak_cocok'
  );
  let status: SlotVerifierStatus;
  if (slotResults.length === 0 || slotResults.every((r) => r.status === 'dilewati')) {
    status = 'dilewati';
  } else if (assessed.length === 0) {
    status = 'tidak_dinilai';
  } else {
    status = assessed.reduce<SlotVerifierStatus>(
      (acc, r) => (rank[r.status] > rank[acc] ? r.status : acc),
      'cocok'
    );
    // Sebagian slot gagal dinilai: jangan klaim cocok penuh.
    if (
      status === 'cocok' &&
      slotResults.some((r) => r.status === 'tidak_dinilai')
    ) {
      status = 'tidak_dinilai';
    }
  }
  const bermasalah = slotResults
    .filter((r) => r.status === 'tidak_cocok' || r.status === 'ragu')
    .map((r) => r.slot_index)
    .sort((a, b) => a - b);
  const pesan = slotResults
    .filter((r) => r.status === 'tidak_cocok' || r.status === 'ragu')
    .map(
      (r) =>
        `Slot ${r.slot_index + 1} (${r.status.replace('_', ' ')}${r.skor != null ? `, skor ${r.skor}` : ''}): ${r.masalah || r.alasan}`
    );
  const mode = extra?.mode || (aktif ? 'all' : 'off');
  const ringkasan = !aktif
    ? 'Verifier vision per slot nonaktif (KATAKLIP_SLOT_VERIFIER=0); QC coverage pra-render tetap berjalan dan render tidak diblokir.'
    : mode === 'selective' && (extra?.slotDipilih.length || 0) === 0
      ? 'Verifier selektif: semua slot cukup yakin sehingga tidak ada slot yang perlu dinilai vision; render tidak diblokir.'
      : status === 'tidak_dinilai' && assessed.length === 0
        ? 'Verifier vision: slot terpilih tidak dinilai (API key tidak tersedia/gagal dan tidak ada hasil cache) tanpa panggilan tambahan; render tidak diblokir.'
        : status === 'dilewati'
          ? 'Verifier vision dilewati; render tidak diblokir.'
          : status === 'cocok'
            ? `Verifier vision${mode === 'selective' ? ' selektif' : ''}: semua ${assessed.length} slot yang dinilai cocok dengan narasi/panduan visual${mode === 'selective' ? ` (${extra?.slotDilewatiYakin.length || 0} slot yakin dilewati)` : ''}.`
            : `Verifier vision${mode === 'selective' ? ' selektif' : ''}: status ${status.replace('_', ' ')} (${bermasalah.length} slot perlu perhatian dari ${slotResults.length} slot). Render tidak diblokir; pertimbangkan menukar klip slot tersebut.`;
  return {
    status,
    memblokir_render: false,
    dapat_dilanjutkan: true,
    aktif,
    ringkasan,
    slot: slotResults,
    slot_bermasalah: bermasalah,
    pesan,
    statistik: {
      total: slotResults.length,
      dari_cache: slotResults.filter((r) => r.sumber === 'cache').length,
      panggilan_vision: visionCalls,
      dilewati: slotResults.filter((r) => r.status === 'dilewati').length,
      gagal: slotResults.filter((r) => r.sumber === 'gagal').length,
    },
    mode,
    slot_dipilih: extra?.slotDipilih || [],
    slot_dilewati_yakin: extra?.slotDilewatiYakin || [],
  };
}
