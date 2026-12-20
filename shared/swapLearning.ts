/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pembelajaran swap manual (Gelombang 3, keselarasan lanjutan).
 *
 * Modul murni bersama server + lokal: mencatat pilihan swap pengguna sebagai
 * pola (struktur slot -> deskriptor klip yang dipilih/ditolak), lalu memberi
 * bias skor KECIL dan terbatas (cap) pada penilaian berikutnya untuk pola
 * struktur/bagian/aksi yang sama.
 *
 * Invarian keamanan:
 * - Bias tidak pernah mengalahkan syarat keras: kandidat yang gagal gate
 *   ketat selalu menerima bias 0 (bias hanya membedakan kandidat yang
 *   lolos gate), dan `rankCandidatesWithSwapBias` menaruh kandidat lolos
 *   gate di depan selama ada yang lolos.
 * - State kosong / nonaktif => bias tepat 0 (perilaku lama persis).
 * - Cap total kecil (`SWAP_BIAS_CAP`) dengan saturasi melandai, sehingga
 *   swap berulang tidak bisa mendominasi skor keselarasan.
 *
 * Persistensi bukan urusan modul ini: server menyimpan state di
 * `_cache/swap_learning.json`, lokal di localStorage lewat
 * `src/services/swapLearningStore.ts`.
 */

/** Cap absolut bias swap pada skala skor ternormalisasi (~0..1,5). */
export const SWAP_BIAS_CAP = 0.04;
/** Jumlah event maksimum yang dipertahankan (terbaru menang). */
export const SWAP_LEARNING_MAX_EVENTS = 120;

export interface SwapPattern {
  /** Anchor struktur: HOOK | SOLUSI_PRODUK | DETAIL_PRODUK | CTA | PENDUKUNG. */
  anchor?: string | null;
  /** Nama segmen tahap 4 asli, mis. "Detail bahan". */
  segmentName?: string | null;
  /** Subtype segmen tahap 4, mis. "detail" | "unboxing" | "benefit". */
  segmentSubtype?: string | null;
  /** Nama struktur skrip tahap 4. */
  structureName?: string | null;
  /** Peran alur slot (fallback bila struktur tahap 4 tidak ada). */
  peranAlur?: string | null;
}

export interface SwapClipDescriptor {
  /** Bagian produk yang tampak/dibutuhkan, mis. ["jahitan", "kerah"]. */
  parts?: string[];
  /** Aksi yang tampak, mis. ["membuka_segel", "mengoles"]. */
  actions?: string[];
  /** Tag visual bebas dari analisis vision / kandidat alternatif. */
  tags?: string[];
  shotType?: string | null;
  videoFile?: string | null;
}

export interface SwapLearningEvent {
  id: string;
  created_at: string;
  pattern: SwapPattern;
  preferred: SwapClipDescriptor;
  rejected?: SwapClipDescriptor | null;
}

export interface SwapLearningState {
  version: 1;
  enabled: boolean;
  events: SwapLearningEvent[];
}

export interface SwapBiasQuery {
  pattern: SwapPattern;
  candidate: SwapClipDescriptor;
  /** Hasil syarat keras kontrak slot untuk kandidat ini (null = tidak dinilai). */
  hardGatePass?: boolean | null;
  /** true bila slot anchor ketat sehingga gate bersifat menentukan. */
  strict?: boolean;
}

export function emptySwapLearningState(enabled = true): SwapLearningState {
  return { version: 1, enabled, events: [] };
}

function normKey(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normList(raw?: string[] | null): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const key = normKey(String(item || ''));
    if (key.length >= 2 && !out.includes(key)) out.push(key);
    if (out.length >= 12) break;
  }
  return out;
}

function sanitizePattern(raw: unknown): SwapPattern {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = (v: unknown): string | null => {
    const s = String(v ?? '').trim();
    return s ? s.slice(0, 120) : null;
  };
  return {
    anchor: pick(p.anchor),
    segmentName: pick(p.segmentName),
    segmentSubtype: pick(p.segmentSubtype),
    structureName: pick(p.structureName),
    peranAlur: pick(p.peranAlur),
  };
}

function sanitizeDescriptor(raw: unknown): SwapClipDescriptor {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const shot = String(d.shotType ?? '').trim();
  const file = String(d.videoFile ?? '').trim();
  return {
    parts: normList(d.parts as string[]),
    actions: normList(d.actions as string[]),
    tags: normList(d.tags as string[]),
    shotType: shot ? shot.slice(0, 40) : null,
    videoFile: file ? file.slice(0, 200) : null,
  };
}

function patternHasIdentity(pattern: SwapPattern): boolean {
  return Boolean(
    normKey(pattern.anchor) ||
      normKey(pattern.segmentName) ||
      normKey(pattern.segmentSubtype) ||
      normKey(pattern.structureName) ||
      normKey(pattern.peranAlur)
  );
}

function descriptorHasSignal(d: SwapClipDescriptor): boolean {
  return Boolean(
    (d.parts && d.parts.length > 0) ||
      (d.actions && d.actions.length > 0) ||
      (d.tags && d.tags.length > 0) ||
      normKey(d.shotType) ||
      normKey(d.videoFile)
  );
}

/** Sanitasi state dari JSON persisten apa pun; input rusak => state kosong. */
export function sanitizeSwapLearningState(raw: unknown): SwapLearningState {
  if (!raw || typeof raw !== 'object') return emptySwapLearningState();
  const obj = raw as Record<string, unknown>;
  const events: SwapLearningEvent[] = [];
  if (Array.isArray(obj.events)) {
    for (const item of obj.events) {
      if (!item || typeof item !== 'object') continue;
      const e = item as Record<string, unknown>;
      const pattern = sanitizePattern(e.pattern);
      const preferred = sanitizeDescriptor(e.preferred);
      if (!patternHasIdentity(pattern) || !descriptorHasSignal(preferred)) continue;
      const rejected = e.rejected ? sanitizeDescriptor(e.rejected) : null;
      events.push({
        id: String(e.id || `swap_${events.length}`).slice(0, 80),
        created_at: String(e.created_at || '').slice(0, 40),
        pattern,
        preferred,
        rejected: rejected && descriptorHasSignal(rejected) ? rejected : null,
      });
    }
  }
  return {
    version: 1,
    enabled: obj.enabled !== false,
    events: events.slice(-SWAP_LEARNING_MAX_EVENTS),
  };
}

/**
 * Mencatat satu swap manual. Mengembalikan state BARU (input tidak diubah).
 * Swap tanpa identitas pola atau tanpa sinyal klip pilihan diabaikan
 * (state dikembalikan apa adanya) agar tidak belajar dari data kosong.
 * Swap identik yang diulang menyegarkan event lama, bukan menumpuk duplikat.
 */
export function recordSwapLearningEvent(
  state: SwapLearningState,
  input: {
    pattern: SwapPattern;
    preferred: SwapClipDescriptor;
    rejected?: SwapClipDescriptor | null;
    now?: Date;
    id?: string;
  }
): SwapLearningState {
  const pattern = sanitizePattern(input.pattern);
  const preferred = sanitizeDescriptor(input.preferred);
  if (!patternHasIdentity(pattern) || !descriptorHasSignal(preferred)) {
    return state;
  }
  const rejectedRaw = input.rejected ? sanitizeDescriptor(input.rejected) : null;
  const rejected =
    rejectedRaw && descriptorHasSignal(rejectedRaw) ? rejectedRaw : null;
  const signature = JSON.stringify([pattern, preferred, rejected]);
  const now = input.now || new Date();
  const event: SwapLearningEvent = {
    id:
      input.id ||
      `swap_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    created_at: now.toISOString(),
    pattern,
    preferred,
    rejected,
  };
  const kept = state.events.filter(
    (e) => JSON.stringify([e.pattern, e.preferred, e.rejected ?? null]) !== signature
  );
  return {
    version: 1,
    enabled: state.enabled,
    events: [...kept, event].slice(-SWAP_LEARNING_MAX_EVENTS),
  };
}

/** Mengosongkan pembelajaran; status aktif/nonaktif dipertahankan. */
export function resetSwapLearning(state: SwapLearningState): SwapLearningState {
  return { version: 1, enabled: state.enabled, events: [] };
}

export function setSwapLearningEnabled(
  state: SwapLearningState,
  enabled: boolean
): SwapLearningState {
  return { version: 1, enabled, events: [...state.events] };
}

/**
 * Kekuatan kecocokan pola struktur event vs slot yang sedang dinilai (0..1).
 * Anchor yang berbeda berarti pola struktur berbeda => 0. Tanpa anchor,
 * kecocokan nama segmen/subtype/peran yang menentukan.
 */
function patternMatchStrength(event: SwapPattern, query: SwapPattern): number {
  const eAnchor = normKey(event.anchor);
  const qAnchor = normKey(query.anchor);
  if (eAnchor && qAnchor && eAnchor !== qAnchor) return 0;

  let strength = 0;
  if (eAnchor && qAnchor) strength += 0.5;
  const pairs: Array<[string, string, number]> = [
    [normKey(event.segmentName), normKey(query.segmentName), 0.25],
    [normKey(event.segmentSubtype), normKey(query.segmentSubtype), 0.2],
    [normKey(event.structureName), normKey(query.structureName), 0.15],
    [normKey(event.peranAlur), normKey(query.peranAlur), 0.2],
  ];
  let anyPairMatch = false;
  for (const [e, q, w] of pairs) {
    if (e && q && e === q) {
      strength += w;
      anyPairMatch = true;
    }
  }
  if (strength === 0) return 0;
  // Anchor sama saja tanpa satu pun penanda segmen/peran: sinyal lemah,
  // tetap dihitung tetapi tidak penuh.
  if (eAnchor && qAnchor && !anyPairMatch) strength = Math.min(strength, 0.35);
  return Math.min(1, strength);
}

/** Kecocokan deskriptor kandidat vs deskriptor tersimpan (-1..1 ternormalisasi per kategori). */
function descriptorMatchScore(
  stored: SwapClipDescriptor,
  candidate: SwapClipDescriptor
): number {
  const candParts = new Set(normList(candidate.parts));
  const candActions = new Set(normList(candidate.actions));
  const candTags = new Set([
    ...normList(candidate.tags),
    ...candParts,
    ...candActions,
  ]);
  let score = 0;
  const hits = (storedList: string[] | undefined, candSet: Set<string>) =>
    (storedList || []).filter((t) => candSet.has(t)).length;

  // Bagian & aksi adalah sinyal pola terkuat; tag lebih lemah.
  score += Math.min(0.45, hits(stored.parts, candParts) * 0.3);
  score += Math.min(0.45, hits(stored.actions, candActions) * 0.3);
  score += Math.min(0.3, hits(stored.tags, candTags) * 0.15);
  if (
    normKey(stored.shotType) &&
    normKey(stored.shotType) === normKey(candidate.shotType)
  ) {
    score += 0.15;
  }
  if (
    normKey(stored.videoFile) &&
    normKey(stored.videoFile) === normKey(candidate.videoFile)
  ) {
    score += 0.35;
  }
  return Math.min(1, score);
}

/**
 * Bias skor untuk satu kandidat. Selalu dalam [-SWAP_BIAS_CAP, SWAP_BIAS_CAP],
 * tepat 0 bila nonaktif/kosong/tidak ada pola cocok, dan tepat 0 untuk
 * kandidat yang gagal syarat keras pada slot ketat.
 */
export function computeSwapBias(
  state: SwapLearningState | null | undefined,
  query: SwapBiasQuery
): number {
  if (!state || state.enabled === false || state.events.length === 0) return 0;
  if (query.strict && query.hardGatePass === false) return 0;

  let raw = 0;
  for (const event of state.events) {
    const strength = patternMatchStrength(event.pattern, query.pattern);
    if (strength <= 0) continue;
    const pref = descriptorMatchScore(event.preferred, query.candidate);
    const rej = event.rejected
      ? descriptorMatchScore(event.rejected, query.candidate)
      : 0;
    if (pref === 0 && rej === 0) continue;
    // Satu swap penuh bernilai ~0,018 sebelum saturasi: perlu beberapa swap
    // searah untuk mendekati cap, satu swap tidak membalik urutan yang jelas.
    raw += strength * (pref - rej) * 0.018;
  }
  if (raw === 0) return 0;
  const saturated =
    Math.sign(raw) * SWAP_BIAS_CAP * (1 - Math.exp(-Math.abs(raw) / SWAP_BIAS_CAP));
  return Number(saturated.toFixed(5));
}

export interface SwapRankableCandidate {
  score: number;
  hardGatePass?: boolean | null;
  bias?: number;
}

/**
 * Urutan kandidat dengan bias swap: pada slot ketat, kandidat lolos syarat
 * keras selalu di depan kandidat gagal selama ada yang lolos — bias sebesar
 * apa pun tidak bisa mengangkat kandidat gagal melewati yang lolos.
 * Stabil untuk skor+bias yang sama (urutan asal dipertahankan).
 */
export function rankCandidatesWithSwapBias<T extends SwapRankableCandidate>(
  candidates: T[],
  options?: { strict?: boolean }
): T[] {
  const strict = Boolean(options?.strict);
  const anyPassing = candidates.some((c) => c.hardGatePass !== false);
  return candidates
    .map((cand, idx) => ({ cand, idx }))
    .sort((a, b) => {
      if (strict && anyPassing) {
        const aFail = a.cand.hardGatePass === false ? 1 : 0;
        const bFail = b.cand.hardGatePass === false ? 1 : 0;
        if (aFail !== bFail) return aFail - bFail;
      }
      const aScore = a.cand.score + (a.cand.bias || 0);
      const bScore = b.cand.score + (b.cand.bias || 0);
      if (bScore !== aScore) return bScore - aScore;
      return a.idx - b.idx;
    })
    .map((x) => x.cand);
}
