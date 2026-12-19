/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AffiliateStoryPillar,
  AlignSrtCue,
  BestMomentSegment,
  Rencana,
  ValidasiResult,
} from '../types/clipcut';
import type { AudioSpeechAnalysis } from './clipcutLocalMedia';
import type { LocalLedgerRecord } from '../services/clipcutLocalDb';
import { classifyAffiliateStoryPillar } from './clipcutProEditorRules';
import { evaluateVisualMomentUsability } from '../../shared/clipcutEditorialBrain';

export type NarrativeIntentCategory =
  | 'hook_masalah'
  | 'pengenalan_produk'
  | 'cara_pakai_demo'
  | 'tekstur_detail'
  | 'bukti_hasil'
  | 'testimoni_reaksi'
  | 'penutup_cta';

export interface NarrativeRoleClassification {
  category: NarrativeIntentCategory;
  preferredMode: 'demo' | 'detail' | 'hybrid';
  reasonLabel: string;
}

/**
 * Splits narration text into complete sentences while protecting numeric abbreviations
 * such as "Rp. 50.000", "No. 1", "1.5%", "3.5x", etc.
 */
export function splitIntoNarrationSentences(rawText: string): string[] {
  const cleaned = String(rawText || '')
    .replace(/\[\d+\s+[^\]]+\]\s*/g, ' ')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const protectedText = cleaned
    .replace(/\b(Rp|No|Dr|Jl|Mrs|Mr|Ms|St|Kg|Gr|Ml)\./gi, '$1__DOT__')
    .replace(/(\d)\.(\d)/g, '$1__DOT__$2');

  return protectedText
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.replace(/__DOT__/g, '.').trim())
    .filter((part) => part.length > 0);
}

/**
 * Re-aligns SRT cues to measured acoustic speech intervals / silence boundaries
 * while keeping total timeline span faithful to the untouched Step 4 Voice Over duration.
 */
export function realignCuesToSpeechIntervals(
  cues: AlignSrtCue[],
  speechAnalysis: AudioSpeechAnalysis | null | undefined,
  voDuration: number
): AlignSrtCue[] {
  if (!Array.isArray(cues) || cues.length === 0) return [];
  const totalDur = Math.max(0.5, Number(voDuration) || cues[cues.length - 1]?.end || 1);
  const intervals = (speechAnalysis?.intervals || [])
    .filter((iv) => iv.end > iv.start + 0.05)
    .sort((a, b) => a.start - b.start);
  const silences = (speechAnalysis?.silences || [])
    .filter((s) => s.end > s.start + 0.06)
    .sort((a, b) => a.start - b.start);

  const out: AlignSrtCue[] = cues.map((c, idx) => ({
    index: idx + 1,
    start: Math.max(0, Number(c.start) || 0),
    end: Math.max(0.2, Number(c.end) || 0.5),
    text: String(c.text || '').trim(),
    ...(c.segment_index !== undefined ? { segment_index: c.segment_index } : {}),
  }));

  if (out.length === 1) {
    out[0].start = 0;
    out[0].end = Number(totalDur.toFixed(3));
    return out;
  }

  // Detect whether incoming timestamps are suspiciously uniform/linear
  const durs = out.map((c) => Math.max(0.1, c.end - c.start));
  const avgDur = durs.reduce((a, b) => a + b, 0) / durs.length;
  const variance = durs.reduce((acc, d) => acc + Math.abs(d - avgDur), 0) / durs.length;
  const looksUniform = variance < 0.09 && intervals.length >= 2;

  if (looksUniform && intervals.length > 0) {
    const activeStart = Math.max(0, Math.min(totalDur * 0.2, intervals[0].start - 0.05));
    const activeEnd = Math.min(totalDur, Math.max(activeStart + 0.6, intervals[intervals.length - 1].end + 0.1));
    const weights = out.map((c) => Math.max(2, c.text.split(/\s+/).filter(Boolean).length));
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    let cursor = activeStart;
    for (let i = 0; i < out.length; i++) {
      const span = (weights[i] / totalW) * Math.max(0.5, activeEnd - activeStart);
      out[i].start = Number(cursor.toFixed(3));
      cursor = Math.min(activeEnd, cursor + span);
      out[i].end = Number((i === out.length - 1 ? totalDur : cursor).toFixed(3));
    }
    out[0].start = 0;
  }

  // Snap internal boundaries onto nearby silence gaps so cuts breathe cleanly with VO pauses
  if (silences.length > 0) {
    for (let i = 0; i < out.length - 1; i++) {
      const curCut = out[i].end;
      const minBound = out[i].start + 0.45;
      const maxBound = out[i + 1].end - 0.45;
      if (maxBound <= minBound) continue;
      let bestMid: number | null = null;
      let bestDist = 0.42;
      for (const sil of silences) {
        const mid = Math.max(sil.start + 0.02, sil.end - 0.03);
        const dist = Math.abs(mid - curCut);
        if (dist < bestDist && mid >= minBound && mid <= maxBound) {
          bestDist = dist;
          bestMid = Number(mid.toFixed(3));
        }
      }
      if (bestMid !== null) {
        out[i].end = bestMid;
        out[i + 1].start = bestMid;
      }
    }
  }

  // Enforce monotonic non-overlapping coverage across untouched VO duration
  out[0].start = 0;
  for (let i = 0; i < out.length - 1; i++) {
    if (out[i].end <= out[i].start + 0.25) {
      out[i].end = Number((out[i].start + 0.25).toFixed(3));
    }
    out[i + 1].start = out[i].end;
  }
  out[out.length - 1].end = Number(Math.max(out[out.length - 1].start + 0.3, totalDur).toFixed(3));
  return out;
}

/**
 * Classifies a narration sentence into a semantic role and decides whether Demo, Detail, or Hybrid footage best proves it.
 */
export function classifyNarrativeRoleDetailed(
  sentence: string,
  roleHint?: string | null,
  visualHint?: string | null
): NarrativeRoleClassification {
  const combined = `${roleHint || ''} ${visualHint || ''} ${sentence || ''}`.toLowerCase();
  const textLower = String(sentence || '').toLowerCase();
  const roleLower = String(roleHint || '').toLowerCase();

  if (
    roleLower === 'cta' ||
    /\b(checkout|keranjang|klik|tap|pencet|tautan|link|order|beli|buruan|follow|simpan|komen)\b/.test(
      textLower
    )
  ) {
    return {
      category: 'penutup_cta',
      preferredMode: 'detail',
      reasonLabel: 'Penutup & Ajakan Aksi (tampilkan kemasan/produk jelas agar siap checkout)',
    };
  }

  if (
    /\b(cara\s*pakai|tinggal\s*(oles|semprot|tuang|pakai|pasang|buka|tekan|tarik)|aplikasi|step|langkah|gunakan|dipakai|kenakan|coba|uji|tes|digosok|usap|celup)\b/.test(
      combined
    )
  ) {
    return {
      category: 'cara_pakai_demo',
      preferredMode: 'demo',
      reasonLabel: 'Demo Pemakaian Nyata (menunjukkan aksi & penggunaan produk secara langsung)',
    };
  }

  if (
    /\b(tekstur|serat|bahan|kain|jahitan|karet|nozzle|botol|kemasan|merek|brand|label|detail|close\s*up|close-up|makro|warna|motif|formula|kandungan|tile|keramik|ubin|granit|marmer|corak|pola|permukaan|finishing|glossy|matte|doff)\b/.test(
      combined
    )
  ) {
    return {
      category: 'tekstur_detail',
      preferredMode: 'detail',
      reasonLabel: 'Sorotan Detail Produk (memperjelas tekstur, label kemasan, atau kualitas bahan)',
    };
  }

  if (
    /\b(bukti|hasil|setelah|after|jadi\s+(rapi|bersih|cerah|glowing|nyaman|halus|adem)|terbukti|beneran|nyata|tanpa\s+(kusut|bocor|lengket))\b/.test(
      combined
    )
  ) {
    return {
      category: 'bukti_hasil',
      preferredMode: 'hybrid',
      reasonLabel: 'Bukti Hasil Nyata (visual pembuktian manfaat agar klaim terasa kredibel)',
    };
  }

  if (
    roleLower === 'hook' ||
    /\b(pernah\s+(nggak|gak|ngerasain)|sering|masalah|capek|ribet|susah|kusut|kusam|bocor|pecah|stop|jangan)\b/.test(
      combined
    )
  ) {
    return {
      category: 'hook_masalah',
      preferredMode: 'demo',
      reasonLabel: 'Hook & Konteks Masalah (visual aksi dinamis untuk menghentikan scroll)',
    };
  }

  if (
    roleLower === 'solusi' ||
    /\b(solusi|kenalin|perkenalkan|rekomendasi|ini\s+dia|akhirnya|pakai\s+ini)\b/.test(combined)
  ) {
    return {
      category: 'pengenalan_produk',
      preferredMode: 'detail',
      reasonLabel: 'Pengenalan Produk (fokus visual hero produk & kemasan terbaca)',
    };
  }

  if (/\b(jujur|menurutku|suka\s+banget|rekomend|worth|puas|review)\b/.test(textLower)) {
    return {
      category: 'testimoni_reaksi',
      preferredMode: 'hybrid',
      reasonLabel: 'Reaksi & Pengalaman Nyata (visual pemakaian atau reaksi yang natural)',
    };
  }

  return {
    category: 'pengenalan_produk',
    preferredMode: 'hybrid',
    reasonLabel: 'Ilustrasi Narasi Utama (visual paling relevan & tajam)',
  };
}

/**
 * Selects the cleanest, sharpest, non-black/non-frozen temporal window from a clip's `best_moments` or `visual_events`
 * while avoiding already-used intervals on the same clip.
 */
export function pickBestMomentOffsetForClip(params: {
  entry?: LocalLedgerRecord | null;
  vidDur: number;
  clipSpan: number;
  preferredMode?: 'demo' | 'detail' | 'hybrid';
  affiliatePillar?: AffiliateStoryPillar;
  usedRanges?: Array<[number, number]>;
}): { offset: number; score: number; moment?: BestMomentSegment | null } {
  const { entry, vidDur, clipSpan, preferredMode = 'hybrid', affiliatePillar, usedRanges = [] } = params;
  const maxStart = Math.max(0, vidDur - clipSpan);
  const collides = (cand: number): boolean =>
    usedRanges.some(([ra, rb]) => !(cand + clipSpan <= ra - 0.35 || cand >= rb + 0.35));

  const badEvents = (entry?.visual_events || []).filter(
    (ev) => !evaluateVisualMomentUsability(ev).usable
  );
  const overlapsBadEvent = (startSec: number, spanSec: number): boolean =>
    badEvents.some((ev) => {
      const ea = ev.start_frac * vidDur;
      const eb = ev.end_frac * vidDur;
      return startSec < eb - 0.08 && startSec + spanSec > ea + 0.08;
    });

  const moments = (entry?.best_moments || []).filter(
    (m) => !m.is_black && !m.is_blurry && !m.is_frozen && !overlapsBadEvent(m.start_sec, clipSpan)
  );
  if (moments.length > 0) {
    const scored = moments
      .map((m) => {
        const rawStart = Math.max(0, Math.min(maxStart, m.start_sec));
        let sc = m.score;
        if (preferredMode !== 'hybrid' && m.recommended_mode === preferredMode) sc += 18;
        if (affiliatePillar && m.affiliate_pillar === affiliatePillar) sc += 18;
        if (m.is_scene_peak) sc += 10;
        if (collides(rawStart)) sc -= 35;
        return { m, rawStart, sc };
      })
      .sort((a, b) => b.sc - a.sc);
    const top = scored[0];
    if (top) {
      return {
        offset: Number(top.rawStart.toFixed(3)),
        score: top.sc,
        moment: top.m,
      };
    }
  }

  const usableEvents = (entry?.visual_events || []).filter(
    (ev) => evaluateVisualMomentUsability(ev).usable
  );
  if (usableEvents.length > 0) {
    const sortedEv = usableEvents
      .map((ev) => {
        const start = Math.max(0, Math.min(maxStart, (ev.apex_start_frac ?? ev.start_frac) * vidDur));
        let sc = (ev.sharpness_score ?? 0.5) * 60 + (ev.motion_score ?? 0.3) * 30;
        if (ev.scene_peak) sc += 12;
        if (ev.has_product_visible) sc += 16;
        if (affiliatePillar === 'hook' && ev.is_scroll_stopper) sc += 25;
        if (affiliatePillar === 'solusi_produk' && (ev.is_packaging_hero || ev.is_unboxing_reveal)) sc += 25;
        if (affiliatePillar === 'penjelasan_produk' && (ev.macro_detail_quality ?? 0) >= 0.65) sc += 20;
        if (affiliatePillar === 'penutup' && (ev.is_packing_hero || ev.is_packaging_hero)) sc += 22;
        if (collides(start)) sc -= 35;
        return { start, sc };
      })
      .sort((a, b) => b.sc - a.sc);
    if (sortedEv[0]) {
      return { offset: Number(sortedEv[0].start.toFixed(3)), score: sortedEv[0].sc, moment: null };
    }
  }

  return {
    offset: 0,
    score: badEvents.length > 0 && usableEvents.length === 0 ? 5 : 50,
    moment: null,
  };
}

export interface QualityAuditRunResult {
  rencana: Rencana;
  validasiPatch: {
    bebas_blur_hitam: number;
    kecocokan_demo_detail: number;
    keutuhan_kalimat: number;
    kejelasan_4_pilar: number;
    ringkasan_audit: string[];
  };
  extraIssues: NonNullable<ValidasiResult['qc_audit']>['isu_terdeteksi'];
  fixedCount: number;
  fixesApplied: string[];
}

function isEntryUsableForAudit(entry?: LocalLedgerRecord | null): boolean {
  if (!entry) return true;
  if (entry.manual_usable_override === true) return true;
  if (entry.usable === false) return false;
  const dur = Math.max(0.5, Number(entry.durasi || 6));
  const events = Array.isArray(entry.visual_events) ? entry.visual_events : [];
  const badEvents = events.filter((ev) => !evaluateVisualMomentUsability({ ...ev, bucket: entry.bucket }).usable);
  const hasGoodMoment =
    Array.isArray(entry.best_moments) &&
    entry.best_moments.some(
      (m) =>
        !m.is_black &&
        !m.is_blurry &&
        (!m.is_frozen || Number(m.sharpness ?? 0) >= 0.32) &&
        !badEvents.some((ev) => m.start_sec < ev.end_frac * dur - 0.08 && m.end_sec > ev.start_frac * dur + 0.08)
    );
  if (hasGoodMoment) return true;
  if (events.length > 0) {
    return events.some((ev) => evaluateVisualMomentUsability({ ...ev, bucket: entry.bucket }).usable);
  }
  return evaluateVisualMomentUsability({
    ...entry,
    bucket: entry.bucket,
    manual_usable_override: entry.manual_usable_override,
  }).usable;
}

/**
 * Runs a comprehensive automated pre-render Quality Audit on a local Rencana:
 * 1) Untouched Step 4 VO timeline sync (0 -> voDuration, zero timeline gaps)
 * 2) Blur / black / freeze / out-of-bounds detection & Best Moment re-anchoring
 * 3) 4-Pillar affiliate narrative coherence & Demo vs Detail role distribution
 * 4) Respects multi-sentence visual holds (`hold_with_prev`) without forcing false re-cuts
 */
export function auditAndAutoFixLocalRencana(params: {
  rencana: Rencana;
  sourceEntries: LocalLedgerRecord[];
  voDuration?: number | null;
  applyFix?: boolean;
}): QualityAuditRunResult {
  const applyFix = params.applyFix !== false;
  const rencana: Rencana = JSON.parse(JSON.stringify(params.rencana));
  const slots = rencana.slot || [];
  const fixesApplied: string[] = [];
  const extraIssues: NonNullable<ValidasiResult['qc_audit']>['isu_terdeteksi'] = [];

  if (slots.length === 0) {
    return {
      rencana,
      validasiPatch: {
        bebas_blur_hitam: 100,
        kecocokan_demo_detail: 100,
        keutuhan_kalimat: 100,
        kejelasan_4_pilar: 100,
        ringkasan_audit: ['Timeline belum memiliki slot visual.'],
      },
      extraIssues: [],
      fixedCount: 0,
      fixesApplied: [],
    };
  }

  const entryByVideoId = new Map<number, LocalLedgerRecord>();
  const videoById = new Map((rencana.video_sumber || []).map((v) => [Number(v.id), v] as const));
  (rencana.video_sumber || []).forEach((v) => {
    const match = params.sourceEntries.find(
      (e) => (e.media_key || e.id) === v.path || e.filename === v.file
    );
    if (match) entryByVideoId.set(Number(v.id), match);
  });

  // 1. Untouched Step 4 VO Sync Check & Gapless Timeline Repair
  const targetVoDur = Math.max(
    0.5,
    Number(params.voDuration || rencana.durasi_audio || 0) ||
      slots.reduce((acc, s) => acc + Math.max(0, Number(s.durasi) || 0), 0)
  );
  rencana.durasi_audio = Number(targetVoDur.toFixed(3));
  const currentTotal = slots.reduce((acc, s) => acc + Math.max(0.25, Number(s.durasi) || 0), 0);
  const drift = Math.abs(currentTotal - targetVoDur);

  if (drift > 0.2) {
    if (applyFix) {
      const scale = targetVoDur / Math.max(0.5, currentTotal);
      let cursor = 0;
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const rawDur = Math.max(0.55, Number(s.durasi || 1) * scale);
        s.mulai = Number(cursor.toFixed(3));
        const end = i === slots.length - 1 ? targetVoDur : Math.min(targetVoDur, cursor + rawDur);
        s.akhir = Number(Math.max(s.mulai + 0.3, end).toFixed(3));
        s.durasi = Number((s.akhir - s.mulai).toFixed(3));
        cursor = s.akhir;
      }
      fixesApplied.push(
        `Sinkronisasi timeline disesuaikan tepat ke durasi VO utuh (${targetVoDur.toFixed(2)} dtk).`
      );
    } else {
      extraIssues.push({
        kode: 'VO_TIMELINE_DRIFT',
        tingkat: 'kritis',
        pesan: `Total slot (${currentTotal.toFixed(2)}s) selisih ${drift.toFixed(2)}s dari durasi VO (${targetVoDur.toFixed(2)}s).`,
      });
    }
  } else if (applyFix) {
    let cursor = 0;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const dur = Math.max(0.4, Number(s.durasi) || 0.8);
      s.mulai = Number(cursor.toFixed(3));
      s.akhir = Number((i === slots.length - 1 ? targetVoDur : cursor + dur).toFixed(3));
      s.durasi = Number((s.akhir - s.mulai).toFixed(3));
      cursor = s.akhir;
    }
  }

  // Track used source ranges per clip to avoid visual repetition
  const usedRanges = new Map<number, Array<[number, number]>>();
  let blurBlackHits = 0;
  let demoDetailMismatches = 0;
  let incompleteSentenceHits = 0;
  let pillarMismatchHits = 0;

  const usableVideoSources = (rencana.video_sumber || []).filter((v) =>
    isEntryUsableForAudit(entryByVideoId.get(Number(v.id)))
  );
  const hasDemoPool = usableVideoSources.some((v) => v.role === 'demo');
  const hasDetailPool = usableVideoSources.some((v) => v.role === 'detail');

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const slotText = String(s.teks_asli || s.teks_terjemahan || '').trim();

    // Ensure 4-pillar story tagging
    const pillarClass = classifyAffiliateStoryPillar({
      text: slotText,
      roleOrSegment: s.segmen_nama || s.peran_alur,
      fasePacing: s.fase_pacing,
      isFirstSlot: i === 0,
      isLastSlot: i === slots.length - 1,
      productName: rencana.produk?.nama_produk,
      indexRatio: slots.length > 1 ? i / (slots.length - 1) : 0,
    });
    if (!s.affiliate_pillar) {
      s.affiliate_pillar = pillarClass.pillar;
    }

    // Check sentence completeness (broken sentence cuts mid-clause)
    const endsSentence = /[.!?]["']?$/.test(slotText);
    const isComplete = s.sentence_complete !== undefined ? s.sentence_complete : (endsSentence || slotText.split(/\s+/).filter(Boolean).length >= 3);
    if (s.sentence_complete === undefined) {
      s.sentence_complete = isComplete;
    }
    if (!endsSentence && i < slots.length - 1 && !slots[i + 1]?.hold_with_prev) {
      incompleteSentenceHits++;
      extraIssues.push({
        kode: 'INCOMPLETE_SENTENCE_CUT',
        tingkat: 'info',
        slot_idx: i,
        pesan: `Adegan #${i + 1} memotong sebelum tanda akhir kalimat: "${slotText.slice(0, 48)}..."`,
      });
    }

    let vid = videoById.get(Number(s.video_id));
    let entry = entryByVideoId.get(Number(s.video_id));

    // If assigned clip itself was marked unusable and a usable alternative exists, swap immediately
    if (!isEntryUsableForAudit(entry) && applyFix && !s.terkunci && usableVideoSources.length > 0) {
      const replacement = usableVideoSources[0];
      const nextEntry = entryByVideoId.get(Number(replacement.id));
      const best = pickBestMomentOffsetForClip({
        entry: nextEntry,
        vidDur: replacement.durasi,
        clipSpan: Math.min(replacement.durasi, Math.max(0.5, s.durasi)),
        affiliatePillar: s.affiliate_pillar,
        usedRanges: usedRanges.get(replacement.id) || [],
      });
      s.video_id = replacement.id;
      s.video_file = replacement.file;
      s.video_path = replacement.path;
      if (replacement.role === 'demo' || replacement.role === 'detail' || replacement.role === 'umum') {
        s.kategori_media = replacement.role;
      }
      s.sumber_mulai = best.offset;
      s.sumber_durasi = Number(Math.min(replacement.durasi, Math.max(0.45, s.durasi)).toFixed(3));
      fixesApplied.push(`Adegan #${i + 1} dipindahkan dari klip tidak layak (${vid?.file}) ke ${replacement.file}.`);
      vid = replacement;
      entry = nextEntry;
    }

    const vidDur = Math.max(0.4, Number(vid?.durasi || entry?.durasi || 6));
    const clipSpan = Math.min(vidDur, Math.max(0.45, Number(s.sumber_durasi || s.durasi || 1)));

    // 2. Blur / Black / Freeze / Empty-Scene / Out-of-bounds check
    const sStart = Number(s.sumber_mulai || 0);
    const sEnd = sStart + clipSpan;
    const overlappingBadEvent = (entry?.visual_events || []).find((ev) => {
      const evStart = ev.start_frac * vidDur;
      const evEnd = ev.end_frac * vidDur;
      const intersects = sStart < evEnd && sEnd > evStart;
      return intersects && !evaluateVisualMomentUsability(ev).usable;
    });
    const outOfBounds = sStart < 0 || sEnd > vidDur + 0.08;
    const freezeRisk =
      Boolean(!s.boomerang && !s.hold_with_prev && s.durasi > Math.max(0.4, clipSpan) * 1.35 + 0.05 && vidDur <= 24);

    if (overlappingBadEvent || outOfBounds) {
      if (applyFix && !s.terkunci) {
        const pickedBest = pickBestMomentOffsetForClip({
          entry,
          vidDur,
          clipSpan,
          affiliatePillar: s.affiliate_pillar,
          usedRanges: usedRanges.get(Number(s.video_id)) || [],
        });
        s.sumber_mulai = pickedBest.offset;
        s.sumber_durasi = Number(Math.min(clipSpan, Math.max(0.35, vidDur - pickedBest.offset)).toFixed(3));
        fixesApplied.push(
          `Adegan #${i + 1} dipindahkan ke momen paling tajam & terang (${pickedBest.offset.toFixed(1)}s di ${s.video_file}).`
        );
      } else {
        blurBlackHits++;
        extraIssues.push({
          kode: outOfBounds ? 'SOURCE_OOB' : overlappingBadEvent?.is_frozen ? 'FRAME_FREEZE_RISK' : 'FRAME_BLUR_BLACK',
          tingkat: 'kritis',
          slot_idx: i,
          pesan: outOfBounds
            ? `Adegan #${i + 1} melewati batas durasi ${s.video_file}.`
            : overlappingBadEvent?.is_frozen
              ? `Adegan #${i + 1} berada di segmen beku/statis ${s.video_file}.`
              : `Adegan #${i + 1} berada di bagian klip ${s.video_file} yang gelap atau blur.`,
        });
      }
    }

    if (freezeRisk && applyFix && !s.terkunci) {
      const availSpan = Math.max(clipSpan, vidDur - Math.max(0, Number(s.sumber_mulai || 0)));
      const minNeeded = s.durasi / 1.35;
      if (availSpan >= minNeeded) {
        s.sumber_durasi = Number(Math.min(availSpan, s.durasi).toFixed(3));
        s.faktor_slowmo = Number(Math.min(1.35, Math.max(1.0, s.durasi / Math.max(0.3, s.sumber_durasi))).toFixed(3));
        fixesApplied.push(`Adegan #${i + 1} rentang sumber diperpanjang bersih agar bebas freeze tanpa boomerang.`);
      } else if (vidDur >= minNeeded) {
        const pulledStart = Math.max(0, vidDur - minNeeded);
        s.sumber_mulai = Number(pulledStart.toFixed(3));
        s.sumber_durasi = Number(Math.min(vidDur - pulledStart, s.durasi).toFixed(3));
        s.faktor_slowmo = Number(Math.min(1.35, Math.max(1.0, s.durasi / Math.max(0.3, s.sumber_durasi))).toFixed(3));
        fixesApplied.push(`Adegan #${i + 1} ditarik ke awal klip agar durasi cukup tanpa freeze.`);
      } else {
        s.sumber_mulai = 0;
        s.sumber_durasi = Number(Math.max(0.3, vidDur).toFixed(3));
        s.boomerang = true;
        fixesApplied.push(`Adegan #${i + 1} diaktifkan boomerang halus agar bebas freeze pada klip pendek.`);
      }
    } else if (freezeRisk) {
      extraIssues.push({
        kode: 'FRAME_FREEZE_RISK',
        tingkat: 'kritis',
        slot_idx: i,
        pesan: `Adegan #${i + 1} berisiko diam/freeze (${s.durasi.toFixed(1)}s vs klip ${clipSpan.toFixed(1)}s).`,
      });
    }

    // 3. Narrative Demo vs Detail + 4-Pillar Story check (respecting scroll-stoppers, packaging heroes, & multi-sentence holds)
    const roleClass = classifyNarrativeRoleDetailed(
      s.teks_asli || s.teks_terjemahan || '',
      s.peran_alur,
      s.arahan_visual
    );
    const currentMode = s.kategori_media === 'demo' ? 'demo' : s.kategori_media === 'detail' ? 'detail' : 'hybrid';
    const isScrollStopperProtected =
      (i === 0 || s.affiliate_pillar === 'hook') &&
      Boolean(
        entry?.is_scroll_stopper ||
          entry?.visual_events?.some((ev) => ev.is_scroll_stopper) ||
          (entry?.motion_score ?? 0) >= 0.72
      );
    const isPackagingHeroProtected =
      (s.affiliate_pillar === 'solusi_produk' || s.affiliate_pillar === 'penutup') &&
      Boolean(entry?.is_packaging_hero || s.is_packaging_hero || (entry?.brand_visibility_score ?? 0) >= 0.65);

    const isStrongMismatch =
      !s.hold_with_prev &&
      !isScrollStopperProtected &&
      !isPackagingHeroProtected &&
      ((roleClass.preferredMode === 'demo' && currentMode === 'detail' && hasDemoPool) ||
        (roleClass.preferredMode === 'detail' && currentMode === 'demo' && hasDetailPool));

    if (isStrongMismatch) {
      const candidateAlt = (s.kandidat_alternatif || []).find((c) => {
        const altEntry = entryByVideoId.get(Number(c.video_id));
        if (!isEntryUsableForAudit(altEntry)) return false;
        if ((i === 0 || s.affiliate_pillar === 'hook') && (altEntry?.motion_score ?? 0.5) < 0.3 && !altEntry?.is_scroll_stopper) {
          return false;
        }
        return (
          (roleClass.preferredMode === 'demo' ? c.kategori_media === 'demo' : c.kategori_media === 'detail') &&
          Number(c.video_id) !== Number(s.video_id)
        );
      });
      const fallbackPoolVid =
        candidateAlt ||
        usableVideoSources.find((v) => {
          if (v.role !== roleClass.preferredMode || v.id === s.video_id || usedRanges.has(v.id)) {
            return false;
          }
          const vEntry = entryByVideoId.get(Number(v.id));
          if ((i === 0 || s.affiliate_pillar === 'hook') && (vEntry?.motion_score ?? 0.5) < 0.3 && !vEntry?.is_scroll_stopper) {
            return false;
          }
          return true;
        });
      if (applyFix && !s.terkunci && fallbackPoolVid) {
        const nextVidId = 'video_id' in fallbackPoolVid ? fallbackPoolVid.video_id : fallbackPoolVid.id;
        const nextVid = videoById.get(Number(nextVidId));
        const nextEntry = entryByVideoId.get(Number(nextVidId));
        if (nextVid && isEntryUsableForAudit(nextEntry)) {
          const nextSpan = Math.min(nextVid.durasi, Math.max(0.5, s.durasi));
          const best = pickBestMomentOffsetForClip({
            entry: nextEntry,
            vidDur: nextVid.durasi,
            clipSpan: nextSpan,
            preferredMode: roleClass.preferredMode,
            affiliatePillar: s.affiliate_pillar,
            usedRanges: usedRanges.get(nextVid.id) || [],
          });
          s.video_id = nextVid.id;
          s.video_file = nextVid.file;
          s.video_path = nextVid.path;
          s.kategori_media = roleClass.preferredMode;
          s.sumber_mulai = best.offset;
          s.sumber_durasi = Number(nextSpan.toFixed(3));
          s.alasan = `${roleClass.reasonLabel} · ${nextVid.file}`;
          fixesApplied.push(
            `Adegan #${i + 1} diselaraskan ke klip ${roleClass.preferredMode.toUpperCase()} (${nextVid.file}) sesuai kalimat narasi.`
          );
        } else {
          demoDetailMismatches++;
        }
      } else {
        demoDetailMismatches++;
        extraIssues.push({
          kode: 'DEMO_DETAIL_FIT',
          tingkat: hasDemoPool && hasDetailPool ? 'peringatan' : 'info',
          slot_idx: i,
          pesan: `Adegan #${i + 1} lebih cocok memakai footage ${roleClass.preferredMode.toUpperCase()}: ${roleClass.reasonLabel}`,
        });
      }
    }

    // Evaluate 4-pillar visual alignment score penalty
    if (s.affiliate_pillar === 'hook' && !entry?.is_scroll_stopper && (entry?.motion_score ?? 0.4) < 0.22) {
      pillarMismatchHits++;
    } else if (
      s.affiliate_pillar === 'solusi_produk' &&
      !entry?.is_packaging_hero &&
      (entry?.brand_visibility_score ?? 0) < 0.35 &&
      entryByVideoId.size > 0 &&
      usableVideoSources.some((v) => Boolean(entryByVideoId.get(Number(v.id))?.is_packaging_hero))
    ) {
      pillarMismatchHits++;
    }

    // Re-anchor suboptimal ~0s offsets when entry has a strictly better clean Best Moment/sub-event
    if (
      applyFix &&
      !s.terkunci &&
      !s.hold_with_prev &&
      Number(s.sumber_mulai || 0) < 0.08 &&
      ((entry?.best_moments?.length || 0) > 0 || (entry?.visual_events?.length || 0) > 0)
    ) {
      const pickedBetter = pickBestMomentOffsetForClip({
        entry,
        vidDur,
        clipSpan,
        preferredMode: roleClass.preferredMode,
        affiliatePillar: s.affiliate_pillar,
        usedRanges: usedRanges.get(Number(s.video_id)) || [],
      });
      const existingR = usedRanges.get(Number(s.video_id)) || [];
      const collidesBetter = existingR.some(
        ([ra, rb]) => !(pickedBetter.offset + clipSpan <= ra - 0.35 || pickedBetter.offset >= rb + 0.35)
      );
      if (pickedBetter.offset >= 0.45 && !collidesBetter && pickedBetter.score >= 58) {
        s.sumber_mulai = pickedBetter.offset;
        s.sumber_durasi = Number(Math.min(clipSpan, Math.max(0.35, vidDur - pickedBetter.offset)).toFixed(3));
      }
    }

    if (!s.alasan || s.alasan.trim().length < 6) {
      s.alasan = `${roleClass.reasonLabel} · ${s.video_file}`;
    }

    // 4. Continuity: keep continuous holds unbroken; add framing contrast only on intentional new cuts
    if (i > 0 && Number(slots[i - 1].video_id) === Number(s.video_id)) {
      if (s.hold_with_prev) {
        s.variasi_ulang = 'normal';
        s.kekuatan_zoom = 0;
      } else if (applyFix && !s.terkunci && (!s.variasi_ulang || s.variasi_ulang === 'normal')) {
        s.variasi_ulang = 'subklip_geser';
        s.kekuatan_zoom = Math.max(0.04, Number(s.kekuatan_zoom || 0.03));
        fixesApplied.push(`Adegan #${i + 1} diberi sub-klip berbeda agar potongan tetap segar.`);
      }
    }

    const curRanges = usedRanges.get(Number(s.video_id)) || [];
    curRanges.push([Number(s.sumber_mulai || 0), Number(s.sumber_mulai || 0) + Number(s.sumber_durasi || s.durasi || 0.6)]);
    usedRanges.set(Number(s.video_id), curRanges);
  }

  if (rencana.overlay) {
    rencana.overlay.durasi_video_total = Number(targetVoDur.toFixed(3));
    if (rencana.overlay.cta_akhir > targetVoDur || Math.abs(rencana.overlay.cta_akhir - targetVoDur) > 0.25) {
      const ctaDur = Math.max(1.8, Math.min(3.6, targetVoDur * 0.22));
      rencana.overlay.cta_akhir = Number(targetVoDur.toFixed(2));
      rencana.overlay.cta_mulai = Number(Math.max(0, targetVoDur - ctaDur).toFixed(2));
    }
  }

  const existingAutoLogs = Array.isArray(rencana.ringkasan?.qc_perbaikan_otomatis)
    ? rencana.ringkasan!.qc_perbaikan_otomatis.map((x: unknown) => String(x))
    : [];
  rencana.ringkasan = {
    ...(rencana.ringkasan || {}),
    jumlah_slot: slots.length,
    durasi_total: Number(targetVoDur.toFixed(3)),
    qc_perbaikan_otomatis: Array.from(new Set([...existingAutoLogs, ...fixesApplied])).slice(0, 12),
  };

  const blurScore = Math.max(0, Math.min(100, 100 - blurBlackHits * 25));
  const demoDetailScore = Math.max(0, Math.min(100, 100 - demoDetailMismatches * 18));
  const sentenceScore = Math.max(0, Math.min(100, 100 - incompleteSentenceHits * 15));
  const pillarScore = Math.max(0, Math.min(100, 100 - pillarMismatchHits * 20));
  const summaryLines = [
    `Sinkronisasi VO utuh: ${slots.length} adegan mencakup ${targetVoDur.toFixed(2)} detik tanpa pemotongan suara (skor kalimat ${sentenceScore}/100).`,
    `Kebersihan frame: skor ${blurScore}/100 (${blurBlackHits === 0 ? 'bebas frame hitam/blur/freeze' : `${blurBlackHits} adegan perlu cek`}).`,
    `Struktur 4 pilar & Demo/Detail: pilar ${pillarScore}/100 · Demo/Detail ${demoDetailScore}/100.`,
  ];

  return {
    rencana,
    validasiPatch: {
      bebas_blur_hitam: blurScore,
      kecocokan_demo_detail: demoDetailScore,
      keutuhan_kalimat: sentenceScore,
      kejelasan_4_pilar: pillarScore,
      ringkasan_audit: summaryLines,
    },
    extraIssues,
    fixedCount: fixesApplied.length,
    fixesApplied,
  };
}
