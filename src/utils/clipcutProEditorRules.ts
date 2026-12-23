/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared Pro-Editor Rules for KataKlip across Server (MacBook), Web Lokal, and Android APK.
 * Covers:
 * 1. Natural Pause & Syntactic Phrase Guard (Tier 1-4 cut hierarchy + DP word alignment)
 * 2. Clause-to-Visual Illustration Intent & Negative Contradiction Matrix + Semantic Concept Groups
 * 3. Dynamic Cognitive Pacing Budget (Emotion x Concept Density x Visual Complexity + Rhythm Wave)
 */

import {
  antiUlangAktif,
  bentrokDenganTerpakai,
  type JendelaSumber,
} from '../../shared/clipcutAntiUlangAdegan';

export interface ProWordTiming {
  kata: string;
  mulai: number;
  akhir: number;
}

export interface ProSilenceInterval {
  start: number;
  end: number;
  strength?: number;
}

export interface ProCutCandidateResult {
  splitTime: number;
  wordSplitIdx: number;
  tier: 1 | 2 | 3 | 4;
  score: number;
  reason: string;
}

/**
 * Indonesian prepositions, conjunctions, negations, articles, and auxiliaries
 * that MUST NOT leave a dangling incomplete phrase at the end of a visual shot.
 */
export const SYNTACTIC_DANGLING_TAIL_WORDS = new Set([
  'yang', 'di', 'ke', 'dari', 'untuk', 'buat', 'dengan', 'sama', 'pada', 'dalam',
  'seperti', 'oleh', 'tentang', 'agar', 'supaya', 'kalau', 'jika', 'bila', 'saat',
  'ketika', 'waktu', 'karena', 'sebab', 'padahal', 'sedangkan', 'tapi', 'tetapi',
  'namun', 'dan', 'atau', 'serta', 'lalu', 'kemudian', 'sehingga', 'makanya',
  'jadi', 'sangat', 'lebih', 'paling', 'terlalu', 'agak', 'tidak', 'nggak',
  'gak', 'ga', 'tak', 'bukan', 'jangan', 'belum', 'sudah', 'udah', 'telah',
  'akan', 'bakal', 'mau', 'bisa', 'dapat', 'harus', 'wajib', 'perlu', 'masih',
  'hanya', 'cuma', 'bahkan', 'para', 'sang', 'si', 'setiap', 'tiap', 'semua',
  'sebagai', 'secara', 'selama', 'sebelum', 'sesudah', 'setelah', 'tanpa',
  'bikin', 'membuat', 'punya', 'ada', 'lagi',
]);

/**
 * Words that naturally open a new clause or rhetorical turn in Indonesian narration.
 */
export const CLAUSE_STARTER_WORDS = new Set([
  'tapi', 'tetapi', 'namun', 'padahal', 'karena', 'soalnya', 'sebab', 'jadi',
  'makanya', 'sehingga', 'sedangkan', 'apalagi', 'bahkan', 'akhirnya',
  'hasilnya', 'buktinya', 'kuncinya', 'rahasianya', 'solusinya', 'caranya',
  'untungnya', 'sayangnya', 'makin', 'ternyata', 'sekarang', 'coba', 'lihat',
  'cek', 'dan', 'lalu', 'kemudian',
]);

function normalizeToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

export function isDanglingTailWord(word: string): boolean {
  const trimmed = String(word || '').trim();
  if (!trimmed) return false;
  // Sentence-ending or explicit pause punctuation overrides tail prohibition
  if (/[.!?,;:—]$/.test(trimmed)) return false;
  return SYNTACTIC_DANGLING_TAIL_WORDS.has(normalizeToken(trimmed));
}

export function isClauseStarterWord(word: string): boolean {
  const clean = normalizeToken(word);
  return clean.length > 0 && CLAUSE_STARTER_WORDS.has(clean);
}

/**
 * Dynamic Programming word-level forced alignment between STT acoustic word timings
 * and manual script words. Preserves real acoustic timestamps when the script matches
 * the Voice Over instead of wiping them out with linear character interpolation.
 */
export function alignScriptWordsToSttTimings(
  scriptText: string,
  sttWords: ProWordTiming[] | undefined,
  segStart: number,
  segEnd: number
): ProWordTiming[] | undefined {
  const scriptWords = String(scriptText || '').split(/\s+/).filter(Boolean);
  if (!scriptWords.length || !Array.isArray(sttWords) || sttWords.length === 0) {
    return undefined;
  }

  const N = scriptWords.length;
  const M = sttWords.length;

  // Fast path for exact length match
  if (N === M) {
    return scriptWords.map((sw, i) => ({
      kata: sw,
      mulai: Number(Math.max(segStart, sttWords[i].mulai).toFixed(3)),
      akhir: Number(Math.min(segEnd, Math.max(sttWords[i].mulai + 0.04, sttWords[i].akhir)).toFixed(3)),
    }));
  }

  // Needleman-Wunsch alignment for minor mismatches / contractions
  const normScript = scriptWords.map(normalizeToken);
  const normStt = sttWords.map((w) => normalizeToken(w.kata));

  const dp: number[][] = Array.from({ length: N + 1 }, () => new Array(M + 1).fill(-Infinity));
  const move: number[][] = Array.from({ length: N + 1 }, () => new Array(M + 1).fill(0)); // 1: diag, 2: up (skip script), 3: left (skip stt)
  dp[0][0] = 0;
  for (let i = 1; i <= N; i++) {
    dp[i][0] = dp[i - 1][0] - 1.2;
    move[i][0] = 2;
  }
  for (let j = 1; j <= M; j++) {
    dp[0][j] = dp[0][j - 1] - 0.8;
    move[0][j] = 3;
  }

  const wordSim = (a: string, b: string): number => {
    if (!a || !b) return -0.5;
    if (a === b) return 3.0;
    if (a.includes(b) || b.includes(a)) return 1.8;
    if (a.slice(0, 3) === b.slice(0, 3) && a.length >= 3 && b.length >= 3) return 1.0;
    return -1.4;
  };

  for (let i = 1; i <= N; i++) {
    for (let j = 1; j <= M; j++) {
      const sDiag = dp[i - 1][j - 1] + wordSim(normScript[i - 1], normStt[j - 1]);
      const sUp = dp[i - 1][j] - 1.1;
      const sLeft = dp[i][j - 1] - 0.8;
      if (sDiag >= sUp && sDiag >= sLeft) {
        dp[i][j] = sDiag;
        move[i][j] = 1;
      } else if (sUp >= sLeft) {
        dp[i][j] = sUp;
        move[i][j] = 2;
      } else {
        dp[i][j] = sLeft;
        move[i][j] = 3;
      }
    }
  }

  // Backtrack mapping each script index i -> matched stt index j (or -1)
  const matchedIdx = new Array<number>(N).fill(-1);
  let i = N;
  let j = M;
  while (i > 0 || j > 0) {
    const m = move[i]?.[j] || 0;
    if (m === 1 && i > 0 && j > 0) {
      matchedIdx[i - 1] = j - 1;
      i--;
      j--;
    } else if (m === 2 && i > 0) {
      i--;
    } else if (j > 0) {
      j--;
    } else {
      break;
    }
  }

  const out: Array<ProWordTiming | null> = scriptWords.map((sw, idx) => {
    const sj = matchedIdx[idx];
    if (sj >= 0 && sttWords[sj]) {
      const m = Number(Math.max(segStart, sttWords[sj].mulai).toFixed(3));
      const a = Number(Math.min(segEnd, Math.max(m + 0.04, sttWords[sj].akhir)).toFixed(3));
      return { kata: sw, mulai: m, akhir: a };
    }
    return null;
  });

  // Fill any unaligned script words by interpolating between neighboring anchored timings
  let k = 0;
  while (k < N) {
    if (out[k] !== null) {
      k++;
      continue;
    }
    const startRun = k;
    while (k < N && out[k] === null) k++;
    const endRun = k - 1;
    const prevEnd = startRun > 0 && out[startRun - 1] ? out[startRun - 1]!.akhir : segStart;
    const nextStart = k < N && out[k] ? out[k]!.mulai : segEnd;
    const span = Math.max(0.06, nextStart - prevEnd);
    const runWords = scriptWords.slice(startRun, endRun + 1);
    const weights = runWords.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length));
    const totalW = weights.reduce((acc, v) => acc + v, 0) || 1;
    let cur = prevEnd;
    for (let r = 0; r < runWords.length; r++) {
      const wd = r === runWords.length - 1 ? nextStart - cur : (weights[r] / totalW) * span;
      const m = Number(cur.toFixed(3));
      const a = Number(Math.min(segEnd, Math.max(m + 0.04, cur + wd)).toFixed(3));
      out[startRun + r] = { kata: runWords[r], mulai: m, akhir: a };
      cur = a;
    }
  }

  return out.filter((x): x is ProWordTiming => Boolean(x));
}

/**
 * Distributes spoken words across active acoustic speech windows within [start, end],
 * skipping detected silence/breath intervals and giving natural punctuation pause weight.
 * Shared by both Server (narration.ts) and Local/Android (clipcutLocalPlanner.ts).
 */
export function buildAcousticWordTimings(params: {
  text: string;
  start: number;
  end: number;
  silences?: ProSilenceInterval[];
  speechIntervals?: Array<{ start: number; end: number }>;
}): ProWordTiming[] {
  const { text, start, end, silences = [], speechIntervals = [] } = params;
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];

  const a = Number.isFinite(start) ? start : 0;
  const b = Math.max(a + 0.08, Number.isFinite(end) ? end : a + 0.5);
  const totalDur = b - a;

  // Build active speech intervals inside [a, b]
  let active: Array<{ start: number; end: number }> = [];
  if (Array.isArray(speechIntervals) && speechIntervals.length > 0) {
    for (const iv of speechIntervals) {
      const s = Math.max(a, Number(iv.start));
      const e = Math.min(b, Number(iv.end));
      if (e - s >= 0.04) active.push({ start: s, end: e });
    }
  } else if (Array.isArray(silences) && silences.length > 0) {
    const clippedSilences = silences
      .map((s) => ({
        start: Math.max(a, Number(s.start)),
        end: Math.min(b, Number(s.end)),
      }))
      .filter((s) => s.end - s.start >= 0.065)
      .sort((x, y) => x.start - y.start);

    let cursor = a;
    for (const sil of clippedSilences) {
      if (sil.start - cursor >= 0.04) {
        active.push({ start: cursor, end: sil.start });
      }
      cursor = Math.max(cursor, sil.end);
    }
    if (b - cursor >= 0.04) {
      active.push({ start: cursor, end: b });
    }
  }

  const activeSum = active.reduce((acc, iv) => acc + (iv.end - iv.start), 0);
  if (!active.length || activeSum < Math.min(0.35, totalDur * 0.25)) {
    active = [{ start: a, end: b }];
  }

  const totalSpeech = active.reduce((acc, iv) => acc + (iv.end - iv.start), 0) || totalDur;
  const cumSpeech: Array<{ vStart: number; vEnd: number; aStart: number; aEnd: number }> = [];
  let vAcc = 0;
  for (const iv of active) {
    const len = iv.end - iv.start;
    cumSpeech.push({ vStart: vAcc, vEnd: vAcc + len, aStart: iv.start, aEnd: iv.end });
    vAcc += len;
  }

  const mapV = (v: number): number => {
    const clamped = Math.max(0, Math.min(totalSpeech, v));
    for (const seg of cumSpeech) {
      if (clamped <= seg.vEnd + 1e-6) {
        return seg.aStart + (clamped - seg.vStart);
      }
    }
    return cumSpeech[cumSpeech.length - 1].aEnd;
  };

  const weights = words.map((w) => {
    const chars = Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length);
    const trimmed = w.trim();
    const punctBonus = /[.!?]["']?$/.test(trimmed) ? 2.4 : /[,;:—]["']?$/.test(trimmed) ? 1.3 : 0;
    return chars + punctBonus;
  });
  const totalW = weights.reduce((acc, v) => acc + v, 0) || 1;

  let vCursor = 0;
  let prevEnd = a;
  return words.map((w, idx) => {
    const vStart = vCursor;
    const vEnd = idx === words.length - 1 ? totalSpeech : Math.min(totalSpeech, vCursor + (weights[idx] / totalW) * totalSpeech);
    vCursor = vEnd;

    const rawStart = Math.max(prevEnd, mapV(vStart));
    const maxStart = Math.max(a, b - (words.length - idx) * 0.04);
    const mulai = Number(Math.min(maxStart, rawStart).toFixed(3));
    const rawEnd = idx === words.length - 1 ? Math.max(mulai + 0.04, mapV(totalSpeech)) : mapV(vEnd);
    const akhir = Number(Math.min(b, Math.max(mulai + 0.04, rawEnd)).toFixed(3));
    prevEnd = akhir;
    return { kata: w, mulai, akhir };
  });
}

/**
 * Evaluates every possible word boundary using the 5-Tier Pro-Editor Cut Hierarchy:
 * - Tier 1: Sentence boundary (.!?) + breath pause
 * - Tier 2: Clause punctuation (,;:—) + pause gap
 * - Tier 3: Conjunction / syntactic clause starter + acoustic energy valley
 * - Tier 4: Inter-word breath pause (>= 75ms) or silence interval passing Syntactic Guard
 * - Blocked: Mid-word cut or dangling preposition/conjunction/modifier tail
 */
export function findBestNaturalCutPoint(params: {
  words: string[];
  kataTimings?: ProWordTiming[];
  silences?: ProSilenceInterval[];
  segStart: number;
  segEnd: number;
  targetTime: number;
  minTime: number;
  maxTime: number;
  fps?: number;
  beatsBgm?: number[];
}): ProCutCandidateResult | null {
  const {
    words,
    kataTimings,
    silences = [],
    segStart,
    segEnd,
    targetTime,
    minTime,
    maxTime,
    fps = 30,
    beatsBgm = [],
  } = params;

  if (!words || words.length < 2) return null;
  if (maxTime <= minTime + 0.02) return null;

  const dur = Math.max(0.2, segEnd - segStart);
  const timings: ProWordTiming[] =
    Array.isArray(kataTimings) && kataTimings.length === words.length
      ? kataTimings
      : (() => {
          const weights = words.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length));
          const totalW = weights.reduce((a, b) => a + b, 0) || 1;
          let cur = segStart;
          return words.map((w, idx) => {
            const wd = idx === words.length - 1 ? segEnd - cur : (weights[idx] / totalW) * dur;
            const m = cur;
            const a = Math.min(segEnd, cur + Math.max(0.04, wd));
            cur = a;
            return { kata: w, mulai: m, akhir: a };
          });
        })();

  const candidates: ProCutCandidateResult[] = [];
  const safeFps = Math.max(1, Number(fps) || 30);

  for (let i = 1; i < words.length; i++) {
    const prevWord = words[i - 1] || '';
    const nextWord = words[i] || '';
    const prevEnd = Number(timings[i - 1]?.akhir ?? segStart);
    const nextStart = Number(timings[i]?.mulai ?? prevEnd);
    const wordGap = Math.max(0, nextStart - prevEnd);
    const rawMid = (prevEnd + nextStart) * 0.5;

    // Look for overlapping or adjacent real acoustic silence interval within ±0.26s
    let matchedSilence: ProSilenceInterval | null = null;
    for (const sil of silences) {
      const silMid = (sil.start + sil.end) * 0.5;
      const overlapsGap = !(sil.end < prevEnd - 0.12 || sil.start > nextStart + 0.12);
      if (overlapsGap || Math.abs(silMid - rawMid) <= 0.26) {
        if (
          !matchedSilence ||
          sil.end - sil.start > matchedSilence.end - matchedSilence.start
        ) {
          matchedSilence = sil;
        }
      }
    }

    // Prefer placing visual cut slightly before next word begins (pre-speech breath lead 30-45ms)
    // or near silence end while respecting pause midpoint
    let cutTime = rawMid;
    if (matchedSilence) {
      const silLen = matchedSilence.end - matchedSilence.start;
      cutTime =
        silLen >= 0.12
          ? Math.max(matchedSilence.start + 0.03, matchedSilence.end - 0.045)
          : (matchedSilence.start + matchedSilence.end) * 0.5;
    } else if (wordGap >= 0.075) {
      cutTime = Math.max(prevEnd + 0.02, nextStart - 0.035);
    }

    // Subordinate beat-sync refinement: max <= 0.12s and STRICTLY inside a genuine pause gap
    if (beatsBgm.length > 0 && (matchedSilence || wordGap >= 0.075)) {
      const pauseMin = matchedSilence ? matchedSilence.start : prevEnd;
      const pauseMax = matchedSilence ? matchedSilence.end : nextStart;
      const safeMin = pauseMin + 0.015;
      const safeMax = pauseMax - 0.015;
      if (safeMax > safeMin) {
        for (const b of beatsBgm) {
          if (b >= safeMin && b <= safeMax && Math.abs(b - cutTime) <= 0.12) {
            cutTime = b;
            break;
          }
        }
      }
    }

    const snapped = Number((Math.round(cutTime * safeFps) / safeFps).toFixed(4));
    if (snapped < minTime || snapped > maxTime) continue;

    // Check mid-word collision risk
    const cutsMidWord =
      snapped < prevEnd - 0.035 || snapped > nextStart + 0.035;
    if (cutsMidWord) continue;

    const endsSentence = /[.!?]["']?$/.test(prevWord.trim());
    const endsCommaPause = /[,;:—]["']?$/.test(prevWord.trim());
    const startsClause = isClauseStarterWord(nextWord);
    const dangling = isDanglingTailWord(prevWord);
    const silDur = matchedSilence ? Math.max(0, matchedSilence.end - matchedSilence.start) : 0;
    const effectivePauseDur = Math.max(silDur, wordGap);
    const hasAcousticPause = Boolean(matchedSilence) || wordGap >= 0.075;
    const leftDur = snapped - segStart;
    const rightDur = segEnd - snapped;

    // Syntactic Phrase Guard: block dangling prepositions/conjunctions unless followed by punctuation
    if (dangling && !endsSentence && !endsCommaPause) {
      continue;
    }

    let tier: 1 | 2 | 3 | 4 = 4;
    let baseScore = 0;
    let reason = 'breath_gap';

    if (endsSentence) {
      tier = 1;
      baseScore = 100 + (effectivePauseDur >= 0.18 ? 22 : hasAcousticPause ? 12 : 0);
      reason = 'sentence_end';
    } else if (endsCommaPause && leftDur >= 1.1 && rightDur >= 1.1) {
      tier = 2;
      baseScore = 76 + (effectivePauseDur >= 0.11 ? 16 : hasAcousticPause ? 8 : 0);
      reason = 'punctuation_pause';
    } else if (startsClause) {
      tier = 3;
      baseScore = 56 + (hasAcousticPause ? 16 : 0);
      reason = 'clause_starter';
    } else if (hasAcousticPause) {
      tier = 4;
      const gapBonus = Math.min(20, effectivePauseDur * 70);
      baseScore = 32 + gapBonus;
      reason = 'acoustic_breath_gap';
    } else {
      // No punctuation, no clause starter, no acoustic pause -> avoid cutting inside continuous breath!
      continue;
    }

    // Penalize excessive distance from ideal balanced target, without overriding Tier 1/2 superiority
    const dist = Math.abs(snapped - targetTime);
    const distPenalty = dist * 16;
    // Slight preference for balanced left/right word balance (avoid 1-word orphans)
    const orphanPenalty = i === 1 || i === words.length - 1 ? 14 : 0;

    candidates.push({
      splitTime: snapped,
      wordSplitIdx: i,
      tier,
      score: Number((baseScore - distPenalty - orphanPenalty).toFixed(2)),
      reason,
    });
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

// ============================================================================
// PILAR 2: CLAUSE-TO-VISUAL ILLUSTRATION & NEGATIVE CONTRADICTION MATRIX
// ============================================================================

export type IllustrationIntentKind =
  | 'macro_proof'
  | 'demonstration'
  | 'pain_state'
  | 'payoff_state'
  | 'metaphor_concrete'
  | 'trust_anchor';

export type VisualPolarity = 'problem' | 'process' | 'payoff' | 'neutral';

export interface ClauseIllustrationProfile {
  intent: IllustrationIntentKind;
  polarity: VisualPolarity;
  metaphorProxyTokens: string[];
  requiresReadableBrand: boolean;
  requiresMotionAction: boolean;
}

export const SHARED_SEMANTIC_CONCEPTS: string[][] = [
  ['kusam', 'cerah', 'glowing', 'bersinar', 'bright', 'bening', 'fresh', 'mencerahkan'],
  ['melar', 'elastis', 'stretch', 'lentur', 'karet', 'tarik', 'fleksibel', 'nyaman'],
  ['adem', 'sejuk', 'katun', 'nyaman', 'ringan', 'breathable', 'dingin'],
  ['jahitan', 'benang', 'rapi', 'kuat', 'kokoh', 'awet', 'tebal', 'rapat', 'finishing'],
  ['halus', 'lembut', 'serat', 'tekstur', 'kain', 'bahan', 'soft', 'meresap', 'creamy'],
  ['bocor', 'rembes', 'tumpah', 'waterproof', 'anti', 'kering', 'tahan'],
  ['gerah', 'panas', 'pengap', 'keringat', 'sesak', 'sumuk'],
  ['oles', 'mengoles', 'dioles', 'oleskan', 'usap', 'mengusap', 'aplikasi', 'pakai', 'memakai', 'dipakai', 'gunakan', 'menggunakan', 'kenakan', 'tempel'],
  ['semprot', 'menyemprot', 'disemprot', 'spray', 'tetes', 'menetes', 'tuang', 'menuang', 'pompa', 'pump', 'tekan'],
  ['wajah', 'muka', 'kulit', 'pipi', 'pori', 'dagu', 'dahi'],
  ['pinggang', 'karet', 'perut', 'pinggul'],
  ['baju', 'kaos', 'atasan', 'kemeja', 'gamis', 'outfit', 'tunik', 'blouse'],
  ['celana', 'bawahan', 'rok', 'legging', 'kulot', 'chino', 'jeans'],
  ['jerawat', 'komedo', 'bruntusan', 'noda', 'flek', 'bekas', 'mulus', 'kemerahan'],
  ['lembab', 'hidrasi', 'melembabkan', 'kering', 'dehidrasi', 'glow', 'kenyal'],
  ['kemasan', 'mengemas', 'botol', 'box', 'packaging', 'unbox', 'wadah', 'tube', 'jar', 'kotak', 'sachet'],
  ['merek', 'brand', 'label', 'logo', 'nametag', 'bpom', 'halal', 'varian', 'asli'],
  ['promo', 'diskon', 'keranjang', 'checkout', 'order', 'beli', 'hemat', 'harga', 'murah', 'seribuan'],
];

const SHARED_TOKEN_MAP = new Map<string, string[]>();
SHARED_SEMANTIC_CONCEPTS.forEach((grp, idx) => {
  const cid = `__sc_${idx}`;
  for (const tok of grp) {
    const arr = SHARED_TOKEN_MAP.get(tok) || [];
    if (!arr.includes(cid)) arr.push(cid);
    SHARED_TOKEN_MAP.set(tok, arr);
  }
});

export function stemIndonesianToken(t: string): string[] {
  const variants = [t];
  const noPrefix = t.replace(/^(?:meng|meny|mem|men|me|di|ber|ter|pe)/, '');
  if (noPrefix.length >= 3 && noPrefix !== t) {
    variants.push(noPrefix);
    const noSuffix = noPrefix.replace(/(?:kan|nya|in|an)$/, '');
    if (noSuffix.length >= 3 && noSuffix !== noPrefix) variants.push(noSuffix);
  }
  const suffixOnly = t.replace(/(?:kan|nya|in|an)$/, '');
  if (suffixOnly.length >= 3 && suffixOnly !== t) variants.push(suffixOnly);
  return variants;
}

export function expandSharedSemanticTokens(tokens: string[]): Set<string> {
  const out = new Set<string>();
  for (const raw of tokens) {
    const t = String(raw || '').trim().toLowerCase();
    if (t.length < 3) continue;
    for (const variant of stemIndonesianToken(t)) {
      out.add(variant);
      const cids = SHARED_TOKEN_MAP.get(variant);
      if (cids) {
        for (const c of cids) out.add(c);
      }
    }
  }
  return out;
}

export function classifyClauseIllustration(
  spokenText: string,
  roleOrSegment?: string,
  visualCue?: string
): ClauseIllustrationProfile {
  const textLow = String(spokenText || '').toLowerCase();
  const roleLow = String(roleOrSegment || '').toLowerCase();
  const cueLow = String(visualCue || '').toLowerCase();
  const combined = `${textLow} ${roleLow} ${cueLow}`;

  const metaphorProxyTokens: string[] = [];
  if (/\b(hemat|murah|seribu|seribuan|harga|worth\s*it|ekonomis|irit)\b/.test(textLow)) {
    metaphorProxyTokens.push('kemasan', 'isi', 'botol', 'ukuran', 'pakai');
  }
  if (/\b(awet|tahan\s+lama|seharian|full\s+day|anti\s+luntur)\b/.test(textLow)) {
    metaphorProxyTokens.push('hasil', 'mulus', 'wajah', 'aplikasi', 'detail');
  }
  if (/\b(viral|laris|banyak\s+yang\s+cari|best\s*seller|rebutan)\b/.test(textLow)) {
    metaphorProxyTokens.push('kemasan', 'tangan', 'ambil', 'produk');
  }
  if (/\b(nggak\s+lengket|cepat\s+meresap|ringan|watery)\b/.test(textLow)) {
    metaphorProxyTokens.push('tekstur', 'oles', 'tangan', 'kulit', 'halus');
  }

  const isPain =
    /\b(masalah|keluhan|before|problem)\b/.test(roleLow) ||
    /\b(sering|kusam|jerawat|komedo|bruntusan|gerah|panas|bocor|rembes|ribet|kusut|lengket|mengelupas|pecah|susah|capek|nyesel|gagal|bau|kotor|berantakan)\b/.test(
      textLow
    );

  const isPayoff =
    /\b(hasil|after|payoff|keinginan|solusi)\b/.test(roleLow) ||
    /\b(cerah|glowing|mulus|halus|rapi|adem|nyaman|lega|puas|terbukti|beda\s+jauh|auto\s+rapi|kinclong|wangi|bersih)\b/.test(
      textLow
    );

  const isTrustOrBrand =
    /\b(cta|closing|solusi|kenalin|rekomendasi|brand|merek)\b/.test(roleLow) ||
    /\b(bpom|halal|resmi|original|garansi|merek|brand|label|kemasan|checkout|keranjang|klik|beli|order)\b/.test(
      combined
    );

  const isMacro =
    /\b(tekstur|serat|jahitan|benang|pori|label|komposisi|kandungan|isi|detail|macro|close[- ]?up|tile|keramik|ubin|granit|marmer|motif|corak|pola|permukaan|finishing|glossy|matte|doff|lapisan)\b/.test(
      combined
    );

  const isDemo =
    /\b(demo|cara|pakai|oles|usap|semprot|tuang|tetes|pasang|cuci|lap|coba|uji|aplikasi|tarik|melar)\b/.test(
      combined
    );

  let intent: IllustrationIntentKind = 'demonstration';
  let polarity: VisualPolarity = 'neutral';

  if (isPain && !isPayoff) {
    intent = 'pain_state';
    polarity = 'problem';
  } else if (isPayoff && !isPain) {
    intent = 'payoff_state';
    polarity = 'payoff';
  } else if (isMacro) {
    intent = 'macro_proof';
    polarity = 'process';
  } else if (isDemo) {
    intent = 'demonstration';
    polarity = 'process';
  } else if (isTrustOrBrand) {
    intent = 'trust_anchor';
    polarity = isPayoff ? 'payoff' : 'neutral';
  } else if (metaphorProxyTokens.length > 0) {
    intent = 'metaphor_concrete';
    polarity = 'process';
  }

  return {
    intent,
    polarity,
    metaphorProxyTokens,
    requiresReadableBrand: isTrustOrBrand || /\b(kemasan|botol|box|merek|label)\b/.test(combined),
    requiresMotionAction: isDemo || intent === 'pain_state',
  };
}

/**
 * Computes negative contradiction penalty (normalized 0..0.38) when a visual unit's
 * category/polarity/mood directly contradicts what the narrator is currently saying.
 */
export function computeIllustrationContradictionPenalty(params: {
  clauseProfile: ClauseIllustrationProfile;
  unitCategory?: string | null;
  unitPolarity?: VisualPolarity | null;
  unitSummary?: string | null;
  unitTags?: string[];
  antiMatchTags?: string[];
  clauseTokens?: string[];
  unitMood?: string | null;
  motionLevel?: number;
}): { penaltyNorm: number; reason: string | null; hardReject?: boolean } {
  const {
    clauseProfile,
    unitCategory,
    unitPolarity,
    unitSummary = '',
    unitTags = [],
    antiMatchTags = [],
    clauseTokens = [],
    unitMood = '',
    motionLevel = 0.5,
  } = params;

  const visText = `${unitSummary || ''} ${unitTags.join(' ')}`.toLowerCase();
  const inferredVisPolarity: VisualPolarity =
    unitPolarity ||
    (unitCategory === 'masalah' || /\b(masalah|kusam|berantakan|kotor|sebelum|before|kusut)\b/.test(visText)
      ? 'problem'
      : unitCategory === 'hasil' || /\b(hasil|glowing|cerah|senyum|puas|rapi|bersih|after)\b/.test(visText)
        ? 'payoff'
        : unitCategory === 'demo_pemakaian' || /\b(oles|pakai|semprot|tuang|aplikasi|demo|tangan)\b/.test(visText)
          ? 'process'
          : 'neutral');

  // Direct anti-match tag collision against active spoken clause concepts
  if (antiMatchTags.length > 0 && clauseTokens.length > 0) {
    const clauseConceptSet = expandSharedSemanticTokens(clauseTokens);
    const antiRaw = antiMatchTags.flatMap((t) => String(t || '').toLowerCase().split(/[\s,_-]+/)).filter((w) => w.length >= 3);
    const antiExpanded = expandSharedSemanticTokens(antiRaw);
    let antiHits = 0;
    antiExpanded.forEach((tok) => {
      if (clauseConceptSet.has(tok)) antiHits++;
    });
    if (antiHits > 0) {
      return {
        penaltyNorm: 0.42,
        reason: `Kontradiksi anti-match tag visual: klip justru menghindari konsep yang sedang dibahas`,
        hardReject: true,
      };
    }
  }

  // Narrator describes a PAIN / PROBLEM while visual explicitly shows a HAPPY PAYOFF / GLOWING AFTER
  if (
    clauseProfile.polarity === 'problem' &&
    (inferredVisPolarity === 'payoff' || unitMood === 'hangat' || unitMood === 'triumphant')
  ) {
    return {
      penaltyNorm: 0.36,
      reason: 'Kontradiksi: narasi masalah tetapi visual menampilkan hasil akhir/senyum puas',
      hardReject: true,
    };
  }

  // Narrator describes PAYOFF / CLEAN RESULT while visual shows MESSY PROBLEM STATE
  if (clauseProfile.polarity === 'payoff' && inferredVisPolarity === 'problem') {
    return {
      penaltyNorm: 0.38,
      reason: 'Kontradiksi: narasi hasil akhir tetapi visual menampilkan kondisi masalah/before',
      hardReject: true,
    };
  }

  // Narrator describes concrete action ("oles / semprot / tarik") while visual is completely static b-roll
  if (
    clauseProfile.requiresMotionAction &&
    (unitCategory === 'broll' || motionLevel < 0.16)
  ) {
    return {
      penaltyNorm: 0.16,
      reason: 'Kurang gerak aksi saat narasi menjelaskan tindakan pemakaian',
      hardReject: false,
    };
  }

  return { penaltyNorm: 0, reason: null, hardReject: false };
}

export interface VisualCutBoundary {
  visualStart: number;
  visualEnd: number;
  visualDur: number;
}

/**
 * Decouples visual cut times from VO audio boundaries for True J-Cut / L-Cut
 * and 120-200ms Illustration Anticipation (visual arrives slightly before spoken clause)
 * while preserving exact contiguous coverage [0, totalDur].
 */
export function computeVisualCutBoundaries(
  slots: Array<{
    mulai: number;
    akhir: number;
    durasi?: number;
    transition_in?: string;
    j_cut_lead_sec?: number;
    l_cut_tail_sec?: number;
    visual_lead_sec?: number;
    stt_confidence_high?: boolean;
    terkunci?: boolean;
  }>,
  totalDurOverride?: number,
  options?: { allowJlCut?: boolean }
): VisualCutBoundary[] {
  if (!slots.length) return [];
  const totalDur = Math.max(
    0.25,
    Number(totalDurOverride || slots[slots.length - 1]?.akhir || 0)
  );
  const boundaries: number[] = [0];
  const minVisualSlot = 0.72;
  const globalAllowJlCut = options?.allowJlCut !== false;

  for (let i = 0; i < slots.length - 1; i++) {
    const sA = slots[i];
    const sB = slots[i + 1];
    const voBoundary = Number(sA.akhir || (Number(sA.mulai) + Number(sA.durasi || 0.5)));
    let shift = 0;

    // Only apply J-Cut / L-Cut anticipation shifts when upstream word timing confidence is high
    const pairHighConf =
      globalAllowJlCut &&
      sA.stt_confidence_high !== false &&
      sB.stt_confidence_high !== false;

    if (!sA.terkunci && !sB.terkunci && pairHighConf) {
      const leadB = Number(sB.visual_lead_sec ?? 0);
      const jLead = sB.transition_in === 'j_cut' ? Number(sB.j_cut_lead_sec ?? 0.16) : 0;
      const lTail = sA.transition_in === 'l_cut' ? Number(sA.l_cut_tail_sec ?? 0.18) : 0;

      if (leadB > 0.02 || jLead > 0.02) {
        // Negative shift: next visual enters early (J-cut / Illustration Anticipation 120-180ms)
        shift = -Math.min(0.2, Math.max(leadB, jLead));
      } else if (lTail > 0.02) {
        // Positive shift: current visual holds past VO end into next slot (L-cut)
        shift = Math.min(0.22, lTail);
      }
    }

    const prevBound = boundaries[boundaries.length - 1];
    const nextEnd = i + 1 === slots.length - 1 ? totalDur : Number(sB.akhir || totalDur);
    const minAllowed = prevBound + minVisualSlot;
    const maxAllowed = nextEnd - minVisualSlot;

    let cutT = voBoundary + shift;
    if (maxAllowed > minAllowed) {
      cutT = Math.max(minAllowed, Math.min(maxAllowed, cutT));
    } else {
      cutT = voBoundary;
    }
    boundaries.push(Number(cutT.toFixed(4)));
  }
  boundaries.push(Number(totalDur.toFixed(4)));

  return slots.map((_, idx) => {
    const vs = boundaries[idx];
    const ve = Math.max(vs + 0.1, boundaries[idx + 1]);
    return {
      visualStart: vs,
      visualEnd: ve,
      visualDur: Number((ve - vs).toFixed(4)),
    };
  });
}

// ============================================================================
// PILAR 3: DYNAMIC COGNITIVE PACING BUDGET (EMOTION x CONCEPT DENSITY x VISUAL)
// ============================================================================

export type PacingRoleBucket = 'hook' | 'masalah' | 'demo' | 'bukti' | 'cta';

export interface DynamicPacingBudget {
  bucket: PacingRoleBucket;
  minHold: number;
  targetHold: number;
  maxHold: number;
  twoSplitThreshold: number;
  threeSplitThreshold: number;
  minChildDur: number;
  conceptDensity: number;
  allowSplit: boolean;
}

export function countConceptDensity(text: string): number {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  let score = 0;
  // Numbers, percentages, prices, measurements (e.g. "5%", "10x", "20ml", "30rb")
  const numericHits = clean.match(/\b\d+(?:[.,]\d+)?\s*(?:%|x|kali|ml|gr|gram|jam|hari|menit|detik|rb|ribu|jt|k)?\b/gi);
  if (numericHits) score += Math.min(3, numericHits.length) * 0.9;
  // Active ingredients, technical specs, certifications
  const techHits = clean.match(
    /\b(niacinamide|ceramide|retinol|hyaluronic|salicylic|vitamin|spf|pa\+\+|uv|bpom|halal|katun|combed|waterproof|stainless|garansi|original|ekstrak|kandungan|komposisi|formula|teknologi)\b/gi
  );
  if (techHits) score += Math.min(3, techHits.length) * 0.85;
  // Causal/explanatory connectives indicating multi-step reasoning
  const causalHits = clean.match(/\b(karena|sehingga|makanya|artinya|berfungsi|membantu|mengurangi|melindungi)\b/gi);
  if (causalHits) score += Math.min(2, causalHits.length) * 0.7;
  // Unique meaningful words count baseline
  const contentWords = clean
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !SYNTACTIC_DANGLING_TAIL_WORDS.has(w));
  const uniqueContent = new Set(contentWords).size;
  score += Math.min(2.5, uniqueContent * 0.22);
  return Number(score.toFixed(2));
}

export function computeDynamicPacingBudget(params: {
  roleOrSegment?: string | null;
  fasePacing?: string | null;
  shotGrammar?: string | null;
  ritme?: string | null;
  text?: string | null;
  durationSec?: number | null;
  energyScore?: number | null;
  emotionTone?: string | null;
  dramaticPauseAfter?: boolean;
  hasOcrOrPackaging?: boolean;
  isDetailTexture?: boolean;
}): DynamicPacingBudget {
  const roleLow = String(params.roleOrSegment || '').toLowerCase();
  const fase = String(params.fasePacing || 'body').toLowerCase();
  const grammar = String(params.shotGrammar || '').toLowerCase();
  const ritme = String(params.ritme || 'standar').toLowerCase();
  const energy = typeof params.energyScore === 'number' && Number.isFinite(params.energyScore) ? params.energyScore : 6;
  const emotion = String(params.emotionTone || 'netral').toLowerCase();
  const text = String(params.text || '');

  let bucket: PacingRoleBucket = 'bukti';
  if (fase === 'opening' || /\b(hook|pembuka|teaser|before)\b/.test(roleLow)) {
    bucket = 'hook';
  } else if (fase === 'closing' || /\b(cta|closing|penutup|ajakan)\b/.test(roleLow)) {
    bucket = 'cta';
  } else if (/\b(masalah|problem|keluhan|pemicu)\b/.test(roleLow)) {
    bucket = 'masalah';
  } else if (
    /\b(demo|solusi|cara|pakai|pemakaian|transformasi|uji|fitur|keunggulan)\b/.test(roleLow) ||
    grammar === 'hand_interaction' ||
    grammar === 'body_fit'
  ) {
    bucket = 'demo';
  }

  // 1. Base durations per story-arc role (relaxed maxHold so continuous single-idea narration holds cleanly)
  const baseByBucket: Record<PacingRoleBucket, { min: number; target: number; max: number }> = {
    hook: {
      min: 1.1,
      target: ritme === 'cepat' ? 1.55 : ritme === 'santai' ? 2.2 : 1.85,
      max: ritme === 'cepat' ? 2.4 : ritme === 'santai' ? 3.2 : 2.8,
    },
    masalah: {
      min: 1.5,
      target: ritme === 'cepat' ? 2.2 : ritme === 'santai' ? 3.3 : 2.75,
      max: ritme === 'cepat' ? 3.4 : ritme === 'santai' ? 4.8 : 4.1,
    },
    demo: {
      min: ritme === 'cepat' ? 2.2 : 2.7,
      target: ritme === 'cepat' ? 3.2 : ritme === 'santai' ? 4.8 : 3.9,
      max: ritme === 'cepat' ? 4.8 : ritme === 'santai' ? 6.8 : 5.8,
    },
    bukti: {
      min: ritme === 'cepat' ? 1.9 : 2.3,
      target: ritme === 'cepat' ? 2.8 : ritme === 'santai' ? 4.2 : 3.5,
      max: ritme === 'cepat' ? 4.2 : ritme === 'santai' ? 6.2 : 5.2,
    },
    cta: {
      min: 2.0,
      target: ritme === 'cepat' ? 2.6 : ritme === 'santai' ? 3.9 : 3.2,
      max: ritme === 'cepat' ? 3.9 : ritme === 'santai' ? 5.6 : 4.8,
    },
  };
  const base = baseByBucket[bucket];

  // 2. Emotion & Energy Multiplier
  let emotionMult = 1.0;
  const isCalmBeat =
    energy <= 4 || emotion === 'intim' || emotion === 'reflektif' || Boolean(params.dramaticPauseAfter);
  if (isCalmBeat) {
    emotionMult = bucket === 'hook' ? 1.22 : 1.34;
  } else if (energy >= 8 || emotion === 'antusias' || emotion === 'energik') {
    emotionMult = bucket === 'demo' ? 0.88 : 0.78;
  } else if (emotion === 'tegang') {
    emotionMult = 0.85;
  } else if (emotion === 'hangat' || emotion === 'triumphant') {
    emotionMult = 1.15;
  }

  // 3. Cognitive / Concept Density Multiplier
  const conceptDensity = countConceptDensity(text);
  let cognitiveMult = 1.0;
  if (conceptDensity >= 3.2) {
    cognitiveMult = 1.26; // Dense technical claim / numbers -> hold longer for comprehension
  } else if (conceptDensity >= 2.0) {
    cognitiveMult = 1.12;
  } else if (conceptDensity <= 1.0 && energy >= 7) {
    cognitiveMult = 0.85; // Simple emotional punchline -> tighter cut
  }

  // 4. Visual Complexity Multiplier (packaging OCR / micro texture needs eye reading time)
  const visualMinFloor =
    params.hasOcrOrPackaging || params.isDetailTexture
      ? bucket === 'hook'
        ? 1.15
        : 2.3
      : 0;

  const combinedMult = Math.max(0.72, Math.min(1.55, emotionMult * cognitiveMult));
  const minHold = Number(
    Math.max(visualMinFloor, Math.min(base.max, base.min * Math.max(0.88, combinedMult * 0.9))).toFixed(2)
  );
  const targetHold = Number(Math.max(minHold + 0.15, base.target * combinedMult).toFixed(2));
  const maxHold = Number(Math.max(targetHold + 0.4, base.max * combinedMult).toFixed(2));

  const minChildDur = Number(Math.max(1.05, Math.min(2.4, minHold * 0.85)).toFixed(2));
  const twoSplitThreshold = Number(Math.max(minChildDur * 2 + 0.2, maxHold * 0.96).toFixed(2));
  const threeSplitThreshold = Number(Math.max(minChildDur * 3 + 0.35, maxHold * 1.48).toFixed(2));

  const allowSplit =
    bucket !== 'hook' &&
    typeof params.durationSec === 'number' &&
    params.durationSec >= twoSplitThreshold;

  return {
    bucket,
    minHold,
    targetHold,
    maxHold,
    twoSplitThreshold,
    threeSplitThreshold,
    minChildDur,
    conceptDensity,
    allowSplit,
  };
}

// ============================================================================
// PILAR 4: SENTENCE-BASED SYNC, 4-PILLAR AFFILIATE STORY, HOLD & DUAL-FOOTAGE
// ============================================================================

export type ProAffiliatePillar =
  | 'hook'
  | 'solusi_produk'
  | 'penjelasan_produk'
  | 'penutup';

export interface ProAffiliatePillarResult {
  pillar: ProAffiliatePillar;
  reason: string;
  prefersMode: 'demo' | 'detail' | 'any';
}

const ABBR_DOT_RE = /\b(Rp|No|Dr|Jl|Mrs|Mr|Ms|St|Kg|Gr|Ml|Tbk|Pt|Cv|Vol)\./gi;

/**
 * Breaks narration script into complete visual-idea sentences rather than
 * fixed time intervals or short 10-word comma cuts.
 * Protects Indonesian abbreviations (Rp., No., Dr., Jl.) and decimal numbers (1.5%).
 * Only splits ultra-long sentences (>= 18 words) on strong rhetorical conjunctions.
 */
export function splitIntoVisualIdeaSentences(scriptText: string): string[] {
  const cleaned = String(scriptText || '')
    .replace(/\[\d+\s+[^\]]+\]\s*/g, '')
    .replace(/\[[^\]]+\]\s*/g, '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const protectedText = cleaned
    .replace(ABBR_DOT_RE, '$1__DOT__')
    .replace(/(\d)\.(\d)/g, '$1__DOT__$2');

  const rawSentences = protectedText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/__DOT__/g, '.').trim())
    .filter(Boolean);

  const STRONG_CLAUSE_PIVOTS = new Set([
    'tapi',
    'tetapi',
    'namun',
    'sedangkan',
    'padahal',
    'sementara',
    'makanya',
    'untungnya',
    'sehingga',
    'apalagi',
    'sekarang',
  ]);

  const result: string[] = [];
  for (const sent of rawSentences) {
    const words = sent.split(/\s+/).filter(Boolean);
    if (words.length <= 17) {
      result.push(sent);
      continue;
    }
    let buf: string[] = [];
    for (let i = 0; i < words.length; i++) {
      buf.push(words[i]);
      const rem = words.length - 1 - i;
      const isStrongPunct = /[;:—]$/.test(words[i]) && buf.length >= 6 && rem >= 4;
      const isLongComma = /,$/ .test(words[i]) && buf.length >= 8 && rem >= 5;
      const nextWord = i + 1 < words.length ? normalizeToken(words[i + 1]) : '';
      const isPivot = buf.length >= 7 && rem >= 5 && STRONG_CLAUSE_PIVOTS.has(nextWord);
      if (isStrongPunct || isLongComma || isPivot) {
        result.push(buf.join(' '));
        buf = [];
      }
    }
    if (buf.length > 0) {
      if (buf.length <= 3 && result.length > 0) {
        result[result.length - 1] = `${result[result.length - 1]} ${buf.join(' ')}`;
      } else {
        result.push(buf.join(' '));
      }
    }
  }
  return result.filter(Boolean);
}

/**
 * Classifies a narration segment into one of the 4 Affiliate Story Pillars:
 * 1. hook              -> Scroll-stopper / dynamic curiosity opener
 * 2. solusi_produk     -> Product reveal, unboxing, packaging & brand identity
 * 3. penjelasan_produk -> Informative proof: texture, stitching, material, parts, usage demo
 * 4. penutup           -> Hero closing shot, pleasant motion, packing / ready-to-buy CTA
 */
export function classifyAffiliateStoryPillar(params: {
  text?: string | null;
  roleOrSegment?: string | null;
  fasePacing?: string | null;
  isFirstSlot?: boolean;
  isLastSlot?: boolean;
  productName?: string | null;
  indexRatio?: number;
}): ProAffiliatePillarResult {
  const textLow = String(params.text || '').toLowerCase();
  const roleLow = String(params.roleOrSegment || '').toLowerCase();
  const fase = String(params.fasePacing || '').toLowerCase();
  const ratio = typeof params.indexRatio === 'number' ? params.indexRatio : 0.5;
  const prodWords = String(params.productName || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !['produk', 'umum', 'promo', 'original'].includes(w));
  const mentionsProd = prodWords.some((w) => textLow.includes(w));

  const isExplicitHook =
    params.isFirstSlot ||
    fase === 'opening' ||
    /\b(hook|pembuka|teaser|before|stop\s*scroll|panduan\s*1)\b/.test(roleLow);
  if (isExplicitHook) {
    return {
      pillar: 'hook',
      reason: 'Hook: prioritaskan visual kuat, bergerak, unik/memicu rasa penasaran (scroll-stopper)',
      prefersMode: 'any',
    };
  }

  const isClosingRole =
    params.isLastSlot ||
    fase === 'closing' ||
    /\b(cta|call\s*to\s*action|closing|penutup|ajakan|panduan\s*4)\b/.test(roleLow) ||
    (/\b(keranjang|checkout|klik\s+tautan|beli\s+sekarang|buruan\s+order|langsung\s+pesan|siap\s+kirim|packing|pengemasan|di\s+tautan|pilihan\s+warna|varian\s+warna|pilihan\s+ukuran|tersedia\s+ukuran|tersedia\s+warna|pilih\s+warna|stok\s+terbatas)\b/.test(
      textLow
    ) &&
      ratio >= 0.56);
  if (isClosingRole) {
    const prefersVariantOrDetail = /\b(warna|varian|ukuran|size|shade|koleksi|motif|pilihan)\b/.test(textLow);
    return {
      pillar: 'penutup',
      reason: prefersVariantOrDetail
        ? 'CTA / Penutup: tampilkan pilihan warna, ukuran, atau varian terbaik yang tersedia'
        : 'CTA / Penutup: tampilkan produk/model dalam keadaan terbaik saat dipakai dengan nyaman',
      prefersMode: prefersVariantOrDetail ? 'any' : 'demo',
    };
  }

  const isExplainProof =
    /\b(bukti|detail|detail\s+produk|fitur|manfaat|keunggulan|spesifikasi|uji|test|panduan\s*3)\b/.test(roleLow) ||
    /\b(tekstur|jahitan|serat|benang|bahan|material|kuat|kokoh|awet|tebal|halus|lembut|lentur|melar|elastis|anti\s+\w+|tahan\s+air|waterproof|komposisi|kandungan|bagian|ukuran|kancing|resleting|saku|karet|oles|semprot|meresap|saat\s+dipakai|pas\s+dipakai|tile|keramik|ubin|granit|marmer|motif|corak|pola|permukaan|finishing|glossy|matte|doff|desain|detailnya|lapisan|ujung|sudut|tali|strap|sol|lengan|kerah|fitur|manfaat)\b/.test(
      textLow
    );

  const isSolutionReveal =
    /\b(solusi|produk\s+sebagai\s+solusi|perkenalan|reveal|unboxing|produk|brand|merek|panduan\s*2)\b/.test(roleLow) ||
    /\b(kenalin|kenalkan|perkenalkan|jawabannya|solusinya|hadir|sekarang\s+ada|pakai\s+ini|ganti\s+ke|buka\s+kemasan|mau\s+dibuka|terbungkus|tersegel|unbox|unboxing|kemasan|kotak|box|merek|brand|label|identitas|asli|resmi|bpom|halal|pertama\s+kali|ini\s+dia|namanya)\b/.test(
      textLow
    ) ||
    (mentionsProd && ratio <= 0.48 && !isExplainProof);

  if (isSolutionReveal && !isExplainProof) {
    return {
      pillar: 'solusi_produk',
      reason: 'Produk sebagai solusi: tampilkan pertama kali produk terbungkus/dibuka beserta label & identitas merek',
      prefersMode: 'demo',
    };
  }

  if (isExplainProof) {
    const prefersDemoFunc =
      /\b(oles|semprot|meresap|saat\s+dipakai|pas\s+dipakai|cara\s+pakai|dipakai|digunakan|menggunakan|memakai|uji|test|nyaman\s+dipakai|gerakan|melar|lentur|ngecas|cas|mengisi\s+daya|muat\s+di|sekaligus|nyala|berfungsi)\b/.test(
        textLow
      ) &&
      !/\b(tekstur|jahitan|serat|benang|bahan|material|detail|macro|close\s*up|pori|kancing|resleting|kerah|motif|corak|permukaan|finishing|bagian)\b/.test(
        textLow
      );
    return {
      pillar: 'penjelasan_produk',
      reason: prefersDemoFunc
        ? 'Detail & manfaat (fungsi): tampilkan produk sedang digunakan/diuji secara nyata dan informatif'
        : 'Detail & fitur produk: sorot close-up jarak dekat bagian penting, tekstur bahan, jahitan, dan material',
      prefersMode: prefersDemoFunc ? 'demo' : 'detail',
    };
  }

  if (ratio <= 0.42 && (/\b(masalah|solusi|rekomendasi|wajib\s+punya|kenapa|pilih)\b/.test(`${roleLow} ${textLow}`) || mentionsProd)) {
    return {
      pillar: 'solusi_produk',
      reason: 'Produk sebagai solusi: perkenalkan produk & identitas merek sebagai jawaban masalah audiens',
      prefersMode: 'demo',
    };
  }

  return {
    pillar: 'penjelasan_produk',
    reason: 'Detail produk: tunjukkan visual informatif jarak dekat / pemakaian produk sesuai narasi',
    prefersMode: 'detail',
  };
}

/**
 * Idea-Unit Editing evaluator: returns true when two consecutive narration clauses
 * convey the same visual subject/claim so the editor should HOLD the current shot
 * instead of needlessly switching to a new clip mid-message.
 */
export function shouldMergeSameVisualIdea(
  prev: {
    teks?: string | null;
    pillar?: string | null;
    objek_fokus?: string[];
    aksi_bukti?: string[];
    label_bukti?: string[];
    kata_visual?: string[];
    shot_grammar?: string | null;
  },
  curr: {
    teks?: string | null;
    pillar?: string | null;
    objek_fokus?: string[];
    aksi_bukti?: string[];
    label_bukti?: string[];
    kata_visual?: string[];
    shot_grammar?: string | null;
  }
): boolean {
  const prevPillar = String(prev.pillar || '').toLowerCase();
  const currPillar = String(curr.pillar || '').toLowerCase();
  if (prevPillar && currPillar && prevPillar !== currPillar) {
    return false;
  }

  const prevEntities = expandSharedSemanticTokens([
    ...(prev.objek_fokus || []),
    ...(prev.aksi_bukti || []),
    ...(prev.label_bukti || []),
  ]);
  const currEntities = expandSharedSemanticTokens([
    ...(curr.objek_fokus || []),
    ...(curr.aksi_bukti || []),
    ...(curr.label_bukti || []),
  ]);

  let entityOverlap = 0;
  currEntities.forEach((tok) => {
    if (prevEntities.has(tok)) entityOverlap++;
  });
  if (entityOverlap >= 1 && currEntities.size <= 3) return true;
  if (entityOverlap >= 2) return true;

  // Check if next clause is a demonstrative continuation ("ini", "dia", "jadinya", "makanya", "bikin")
  const currTextLow = String(curr.teks || '').trim().toLowerCase();
  const isContinuation = /^(jadi|jadinya|nah\s+ini|bikin|membuat|dan\s+|plus|apalagi|bahkan|soalnya|karena|rasanya|enak\s+banget|nyaman\s+banget)\b/.test(
    currTextLow
  );
  if (isContinuation && (prevPillar === currPillar || !currPillar)) {
    return true;
  }

  const prevVis = expandSharedSemanticTokens(prev.kata_visual || []);
  const currVis = expandSharedSemanticTokens(curr.kata_visual || []);
  if (prevVis.size > 0 && currVis.size > 0) {
    let hit = 0;
    currVis.forEach((t) => {
      if (prevVis.has(t)) hit++;
    });
    const minSz = Math.min(prevVis.size, currVis.size);
    if (minSz > 0 && hit / minSz >= 0.45) {
      return true;
    }
  }

  if (
    prev.shot_grammar &&
    prev.shot_grammar !== 'neutral' &&
    prev.shot_grammar === curr.shot_grammar &&
    currEntities.size === 0
  ) {
    return true;
  }

  return false;
}

export interface DualFootageCandidateInput {
  id: number | string;
  nama?: string;
  role?: 'demo' | 'detail' | string | null;
  usable?: boolean;
  sharpness?: number | null;
  blackRatio?: number | null;
  freezeRatio?: number | null;
  reason?: string | null;
}

export interface DualFootageSlotInput {
  indeks?: number;
  video_id?: number | string;
  kategori_media?: string | null;
  variasi_ulang?: string | null;
  durasi?: number;
}

export interface DualFootageValidationReport {
  required: boolean;
  valid: boolean;
  status: 'ok' | 'warning' | 'missing_category' | 'unusable_category' | 'unbalanced_timeline';
  usable_demo_count: number;
  usable_detail_count: number;
  used_demo_slots: number;
  used_detail_slots: number;
  demo_duration_sec: number;
  detail_duration_sec: number;
  spoofed_punch_in_count: number;
  warnings: string[];
  blocking_reasons: string[];
  recommended_action: string | null;
}

/**
 * Validates strict Dual-Footage (`demo` + `detail`) requirements BEFORE & AFTER planning:
 * - No silent ignoring or fake punch-in substitution when dual-footage mode is active.
 * - Flags missing category, all-blur/dark/unusable footage in a category, or timeline imbalance.
 */
export function evaluateDualFootageRequirements(params: {
  dualFootageRequired: boolean;
  sources: DualFootageCandidateInput[];
  slots?: DualFootageSlotInput[];
}): DualFootageValidationReport {
  const { dualFootageRequired, sources, slots = [] } = params;
  const demoSources = sources.filter((s) => String(s.role || '').toLowerCase() === 'demo');
  const detailSources = sources.filter((s) => String(s.role || '').toLowerCase() === 'detail');

  const isSourceUsable = (s: DualFootageCandidateInput): boolean => {
    if (s.usable === false) return false;
    if (typeof s.blackRatio === 'number' && s.blackRatio >= 0.72) return false;
    if (typeof s.freezeRatio === 'number' && s.freezeRatio >= 0.92) return false;
    if (typeof s.sharpness === 'number' && s.sharpness < 0.08) return false;
    return true;
  };

  const usableDemo = demoSources.filter(isSourceUsable);
  const usableDetail = detailSources.filter(isSourceUsable);

  const srcRoleById = new Map<string, string>();
  for (const s of sources) {
    srcRoleById.set(String(s.id), String(s.role || '').toLowerCase());
  }

  let usedDemoSlots = 0;
  let usedDetailSlots = 0;
  let demoDuration = 0;
  let detailDuration = 0;
  let spoofedPunchInCount = 0;

  for (const sl of slots) {
    const varStr = String(sl.variasi_ulang || '').toLowerCase();
    if (varStr.includes('punch_in_detail') || varStr.includes('virtual_punch_in')) {
      spoofedPunchInCount++;
    }
    const role = String(sl.kategori_media || srcRoleById.get(String(sl.video_id ?? '')) || '').toLowerCase();
    const dur = Math.max(0, Number(sl.durasi) || 0);
    if (role === 'demo') {
      usedDemoSlots++;
      demoDuration += dur;
    } else if (role === 'detail') {
      usedDetailSlots++;
      detailDuration += dur;
    }
  }

  const warnings: string[] = [];
  const blockingReasons: string[] = [];
  let status: DualFootageValidationReport['status'] = 'ok';
  let recommendedAction: string | null = null;

  if (dualFootageRequired) {
    if (demoSources.length === 0 || detailSources.length === 0) {
      status = 'missing_category';
      if (demoSources.length === 0) {
        const msg =
          'Mode 2 kategori footage wajib memiliki video Demonstrasi Produk. Silakan unggah minimal 1 klip Demo.';
        warnings.push(msg);
        blockingReasons.push(msg);
      }
      if (detailSources.length === 0) {
        const msg =
          'Mode 2 kategori footage wajib memiliki video Detail Produk. Silakan unggah minimal 1 klip Detail (close-up tekstur/bahan/bagian).';
        warnings.push(msg);
        blockingReasons.push(msg);
      }
      recommendedAction = 'Tambahkan stok video pada kategori yang kosong atau ubah ke Mode 1 Klip / Video.';
    } else if (usableDemo.length === 0 || usableDetail.length === 0) {
      status = 'unusable_category';
      if (usableDemo.length === 0) {
        const msg =
          'Semua footage Demonstrasi terlalu blur, gelap, atau freeze sehingga tidak layak pakai. Mohon ganti video Demo.';
        warnings.push(msg);
        blockingReasons.push(msg);
      }
      if (usableDetail.length === 0) {
        const msg =
          'Semua footage Detail terlalu blur, gelap, atau freeze sehingga tidak layak pakai. Mohon ganti atau tambah video Detail yang tajam.';
        warnings.push(msg);
        blockingReasons.push(msg);
      }
      recommendedAction = 'Unggah ulang footage yang tajam & terang pada kategori bermasalah atau ubah ke Mode 1 Klip / Video.';
    } else if (slots.length >= 2 && (usedDemoSlots === 0 || usedDetailSlots === 0)) {
      status = 'unbalanced_timeline';
      if (usedDemoSlots === 0) {
        const msg =
          'Timeline belum memakai kategori Demonstrasi Produk sama sekali padahal skema 2 footage aktif.';
        warnings.push(msg);
        blockingReasons.push(msg);
      }
      if (usedDetailSlots === 0) {
        const msg =
          'Timeline belum memakai kategori Detail Produk sama sekali padahal skema 2 footage aktif.';
        warnings.push(msg);
        blockingReasons.push(msg);
      }
      recommendedAction = 'Sesuaikan/regenerasi penempatan agar Demo dan Detail tampil bergantian sesuai narasi.';
    } else if (spoofedPunchInCount > 0) {
      status = 'warning';
      warnings.push(
        `Terdeteksi ${spoofedPunchInCount} slot masih memakai zoom virtual sebagai pengganti video Detail asli.`
      );
      recommendedAction = 'Ganti slot zoom virtual dengan klip Detail produk asli.';
    } else if (slots.length >= 5) {
      const demoRatio = usedDemoSlots / slots.length;
      const detailRatio = usedDetailSlots / slots.length;
      if (demoRatio < 0.2 || detailRatio < 0.2) {
        status = 'warning';
        warnings.push(
          `Komposisi Demo (${usedDemoSlots} slot) dan Detail (${usedDetailSlots} slot) masih timpang.`
        );
      }
    }
  }

  return {
    required: dualFootageRequired,
    valid: !dualFootageRequired || status === 'ok',
    status,
    usable_demo_count: usableDemo.length,
    usable_detail_count: usableDetail.length,
    used_demo_slots: usedDemoSlots,
    used_detail_slots: usedDetailSlots,
    demo_duration_sec: Number(demoDuration.toFixed(2)),
    detail_duration_sec: Number(detailDuration.toFixed(2)),
    spoofed_punch_in_count: spoofedPunchInCount,
    warnings,
    blocking_reasons: blockingReasons,
    recommended_action: recommendedAction,
  };
}

export interface VisualHoldSlotLike {
  video_id: number;
  video_file?: string;
  video_path?: string;
  kategori_media?: string;
  jenis_bidikan?: string | null;
  durasi: number;
  sumber_mulai: number;
  sumber_durasi?: number;
  faktor_slowmo?: number;
  terkunci?: boolean;
  affiliate_pillar?: ProAffiliatePillar | string;
  peran_alur?: string | null;
  fase_pacing?: string | null;
  segmen_nama?: string | null;
  variasi_ulang?: string;
  kekuatan_zoom?: number;
  arah_zoom?: 'in' | 'out';
  focus_x?: number;
  focus_y?: number;
  roi_box?: any;
  brand_focus_box?: any;
  visual_hold_group_id?: string | null;
  hold_with_prev?: boolean;
  alasan?: string;
  teks_asli?: string | null;
  source_sha256?: string | null;
  visual_dhash?: string | null;
  dhash?: string | null;
  sceneKey?: string | null;
  rangkaian_lengkap?: boolean;
  pengenalan_tier?: number | null;
  pengenalan_peran?: string | null;
  unit?: number | string | null;
  callback_eksplisit?: boolean;
  event_mulai?: number | null;
  event_akhir?: number | null;
}

/**
 * Links consecutive same-pillar narrative sentences onto one continuous source shot
 * when the underlying clip still has clean remaining frames and switching isn't needed
 * (avoiding unnecessary mid-thought re-cuts while respecting Dual-Footage Demo+Detail balance).
 */
export function assignVisualHoldGroups<T extends VisualHoldSlotLike>(
  slots: T[],
  options?: {
    sourceDurationsByVideoId?: Map<number, number>;
    maxHoldSec?: number;
    maxSlotsPerHold?: number;
    productName?: string | null;
  }
): { slots: T[]; holdGroupCount: number } {
  if (!Array.isArray(slots) || slots.length < 2) {
    return { slots, holdGroupCount: 0 };
  }

  const maxHoldSec = Math.max(3.5, Number(options?.maxHoldSec ?? 7.5));
  const maxSlotsPerHold = Math.max(2, Number(options?.maxSlotsPerHold ?? 3));
  const durMap = options?.sourceDurationsByVideoId;

  // Track timeline category counts so a hold never wipes out the sole demo or detail slot
  let demoCount = slots.filter((s) => s.kategori_media === 'demo').length;
  let detailCount = slots.filter((s) => s.kategori_media === 'detail').length;

  let groupRunCount = 1;
  let groupStartTime = Number(slots[0].durasi || 0);
  let activeGroupId: string | null = null;
  const createdGroups = new Set<string>();

  slots[0].hold_with_prev = false;
  slots[0].visual_hold_group_id = null;

  for (let i = 1; i < slots.length; i++) {
    const prev = slots[i - 1];
    const cur = slots[i];
    cur.hold_with_prev = false;
    cur.visual_hold_group_id = null;

    if (prev.terkunci || cur.terkunci) {
      groupRunCount = 1;
      groupStartTime = Number(cur.durasi || 0);
      activeGroupId = null;
      continue;
    }

    const prevPillar = prev.affiliate_pillar;
    const curPillar = cur.affiliate_pillar;
    const curDur = Math.max(0.3, Number(cur.durasi || 0.8));
    const prevRole = prev.kategori_media || 'umum';
    const curRole = cur.kategori_media || 'umum';
    const isHoldablePillar =
      prevPillar === curPillar &&
      (prevPillar === 'penjelasan_produk' ||
        prevPillar === 'solusi_produk' ||
        (prevPillar === 'bukti_visual' &&
          prevRole === curRole &&
          (Number(prev.durasi || 0) < 2.2 || curDur < 2.2)));

    if (!isHoldablePillar || groupRunCount >= maxSlotsPerHold) {
      groupRunCount = 1;
      groupStartTime = Number(cur.durasi || 0);
      activeGroupId = null;
      continue;
    }

    if (groupStartTime + curDur > maxHoldSec) {
      groupRunCount = 1;
      groupStartTime = curDur;
      activeGroupId = null;
      continue;
    }

    const sameClip = Number(prev.video_id) === Number(cur.video_id);
    const curStory = classifyAffiliateStoryPillar({
      text: cur.teks_asli || '',
      roleOrSegment: cur.segmen_nama || cur.peran_alur,
      fasePacing: cur.fase_pacing,
      productName: options?.productName,
    });
    const roleCompatible =
      sameClip ||
      prevRole === curRole ||
      curStory.prefersMode === 'any' ||
      curStory.prefersMode === prevRole ||
      prevRole === 'hybrid' ||
      prevRole === 'umum';

    // Protect dual-footage balance: never overwrite the only demo or only detail slot on timeline
    const wouldEraseSoleRole =
      !sameClip &&
      ((curRole === 'demo' && prevRole !== 'demo' && demoCount <= 1) ||
        (curRole === 'detail' && prevRole !== 'detail' && detailCount <= 1));

    const prevVidDur = durMap?.get(Number(prev.video_id));
    const prevSlowmo = Math.max(1, Math.min(1.12, Number(prev.faktor_slowmo || 1)));
    const prevSrcStart = Number(prev.sumber_mulai || 0);
    const prevSrcSpan = Math.max(0.3, Number(prev.sumber_durasi || (Number(prev.durasi || 0.8) / prevSlowmo)));
    const prevSrcEnd = prevSrcStart + prevSrcSpan;
    const neededSrcForCur = curDur / prevSlowmo;

    const hasRemainingFrames =
      typeof prevVidDur === 'number' && Number.isFinite(prevVidDur)
        ? prevVidDur - prevSrcEnd >= neededSrcForCur - 0.02
        : false;

    const gidCalon = activeGroupId || `hold_${i - 1}`;
    const jendelaHold = (slot: VisualHoldSlotLike, idx: number, mulai: number, durasi: number, gid: string | null): JendelaSumber => ({
      videoId: slot.video_id,
      kunciSumber: slot.source_sha256 || null,
      mulai,
      durasi,
      unitId: slot.unit ?? null,
      sceneKey:
        slot.sceneKey ||
        (slot.rangkaian_lengkap ? `unboxing:${slot.video_id}:${slot.unit || 'full'}` : null),
      dhash: slot.visual_dhash || slot.dhash || null,
      slotIndeks: idx,
      terkunci: Boolean(slot.terkunci),
      holdGroupId: gid,
      callbackEksplisit: Boolean(slot.callback_eksplisit),
    });
    const curCalon: VisualHoldSlotLike = {
      ...cur,
      video_id: prev.video_id,
      video_file: prev.video_file,
      video_path: prev.video_path,
      kategori_media: prev.kategori_media,
      source_sha256: prev.source_sha256,
      visual_dhash: prev.visual_dhash,
      dhash: prev.dhash,
      sceneKey: prev.sceneKey,
      rangkaian_lengkap: prev.rangkaian_lengkap,
      unit: prev.unit,
      sumber_mulai: prevSrcEnd,
      sumber_durasi: neededSrcForCur,
    };
    // Kemasan utuh bermerek tier 3 hanya slot pertama reveal;
    // hold tidak boleh memanjangkannya ke slot berikutnya.
    const fullDiBukanUtama =
      (Boolean(prev.rangkaian_lengkap) ||
        Number(prev.pengenalan_tier || 0) >= 3) &&
      cur.pengenalan_peran &&
      cur.pengenalan_peran !== 'pengenalan_utama';
    const holdBebas =
      !antiUlangAktif() ||
      (!fullDiBukanUtama &&
        !bentrokDenganTerpakai(
          jendelaHold(curCalon, i, prevSrcEnd, neededSrcForCur, gidCalon),
          slots
            .map((lain, j) => {
              if (j === i) return null;
              if (j === i - 1) {
                return jendelaHold(prev, j, prevSrcStart, prevSrcSpan, gidCalon);
              }
              return jendelaHold(lain, j, Number(lain.sumber_mulai || 0), Math.max(0.3, Number(lain.sumber_durasi || lain.durasi || 0.8)), lain.visual_hold_group_id || null);
            })
            .filter(Boolean) as JendelaSumber[]
        ));
    const canChain =
      roleCompatible &&
      !wouldEraseSoleRole &&
      hasRemainingFrames &&
      holdBebas &&
      (sameClip || prevSrcSpan + neededSrcForCur <= (prevVidDur ?? 0) * 0.94);

    if (!canChain) {
      groupRunCount = 1;
      groupStartTime = curDur;
      activeGroupId = null;
      continue;
    }

    // Update role counts if merging across categories
    if (!sameClip && prevRole !== curRole) {
      if (curRole === 'demo') demoCount--;
      if (curRole === 'detail') detailCount--;
      if (prevRole === 'demo') demoCount++;
      if (prevRole === 'detail') detailCount++;
    }

    const gid: string = activeGroupId || `hold_${i - 1}`;
    activeGroupId = gid;
    createdGroups.add(gid);

    const unifiedZoom = Math.min(0.035, Math.max(0, Number(prev.kekuatan_zoom ?? 0.02) || 0.02));
    prev.visual_hold_group_id = gid;
    prev.variasi_ulang = 'normal';
    delete (prev as unknown as Record<string, unknown>).boomerang;
    prev.kekuatan_zoom = unifiedZoom;

    cur.visual_hold_group_id = gid;
    cur.hold_with_prev = true;
    cur.video_id = prev.video_id;
    if (prev.video_file) cur.video_file = prev.video_file;
    if (prev.video_path) cur.video_path = prev.video_path;
    if (prev.kategori_media) cur.kategori_media = prev.kategori_media;
    if (prev.jenis_bidikan) cur.jenis_bidikan = prev.jenis_bidikan;
    if (prev.roi_box) cur.roi_box = prev.roi_box;
    if (prev.brand_focus_box) cur.brand_focus_box = prev.brand_focus_box;
    if (prev.focus_x != null) cur.focus_x = prev.focus_x;
    if (prev.focus_y != null) cur.focus_y = prev.focus_y;
    if (prev.arah_zoom) cur.arah_zoom = prev.arah_zoom;
    if ((prev as any).kecemerlangan != null) (cur as any).kecemerlangan = (prev as any).kecemerlangan;
    if ((prev as any).luma_avg != null) (cur as any).luma_avg = (prev as any).luma_avg;
    cur.source_sha256 = prev.source_sha256;
    cur.visual_dhash = prev.visual_dhash;
    cur.dhash = prev.dhash;
    cur.sceneKey = prev.sceneKey;
    cur.rangkaian_lengkap = prev.rangkaian_lengkap;
    cur.unit = prev.unit;
    cur.event_mulai = prev.event_mulai;
    cur.event_akhir = prev.event_akhir;
    cur.kekuatan_zoom = unifiedZoom;
    cur.variasi_ulang = 'normal';
    delete (cur as unknown as Record<string, unknown>).boomerang;
    cur.faktor_slowmo = Number(prevSlowmo.toFixed(6));
    cur.sumber_mulai = Number(prevSrcEnd.toFixed(6));
    const maxAvail = Math.max(0.3, Number(prevVidDur ?? prevSrcEnd + neededSrcForCur) - prevSrcEnd);
    cur.sumber_durasi = Number(Math.min(maxAvail, neededSrcForCur).toFixed(6));

    groupRunCount++;
    groupStartTime += curDur;
  }

  return { slots, holdGroupCount: createdGroups.size };
}

export interface EditingTelemetry {
  total_slots: number;
  editorial_shot_count: number;
  cut_count: number;
  held_sentence_count: number;
  avg_shot_duration: number;
  pillar_breakdown: Record<string, number>;
  dual_footage_summary: {
    demo_slots: number;
    detail_slots: number;
    hybrid_slots: number;
  };
}

/**
 * Computes concise editorial telemetry (shot count, hard-cut count, multi-sentence holds,
 * 4-pillar distribution, and demo/detail balance) for both server and local timelines.
 */
export function buildEditingTelemetry(
  slots: Array<{
    durasi?: number;
    hold_with_prev?: boolean;
    affiliate_pillar?: string;
    kategori_media?: string;
    video_id?: number;
  }>,
  videoSumber?: Array<{ id?: number; role?: string }>
): EditingTelemetry {
  const safeSlots = Array.isArray(slots) ? slots : [];
  const roleByVidId = new Map<number, string>();
  (videoSumber || []).forEach((v) => {
    if (v?.id != null && v.role) roleByVidId.set(Number(v.id), String(v.role));
  });

  let editorialShotCount = 0;
  let heldSentenceCount = 0;
  let totalDur = 0;
  const pillarBreakdown: Record<string, number> = {};
  let demoSlots = 0;
  let detailSlots = 0;
  let hybridSlots = 0;

  safeSlots.forEach((s, idx) => {
    if (idx > 0 && s.hold_with_prev) {
      heldSentenceCount++;
    } else {
      editorialShotCount++;
    }
    totalDur += Math.max(0.2, Number(s.durasi || 0));
    const pillar = String(s.affiliate_pillar || 'lainnya');
    pillarBreakdown[pillar] = (pillarBreakdown[pillar] || 0) + 1;
    const role = String(s.kategori_media || roleByVidId.get(Number(s.video_id)) || 'umum').toLowerCase();
    if (role === 'demo') demoSlots++;
    else if (role === 'detail') detailSlots++;
    else hybridSlots++;
  });

  return {
    total_slots: safeSlots.length,
    editorial_shot_count: editorialShotCount,
    cut_count: Math.max(0, editorialShotCount - 1),
    held_sentence_count: heldSentenceCount,
    avg_shot_duration: Number((totalDur / Math.max(1, editorialShotCount)).toFixed(2)),
    pillar_breakdown: pillarBreakdown,
    dual_footage_summary: {
      demo_slots: demoSlots,
      detail_slots: detailSlots,
      hybrid_slots: hybridSlots,
    },
  };
}


