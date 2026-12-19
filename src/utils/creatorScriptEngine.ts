/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CreatorBrief,
  CreatorEngineId,
  CreatorScriptOutlineSegment,
  CreatorScriptSegment,
  CreatorScriptSettings,
  CreatorScriptValidation,
  CreatorScriptVersion,
  CreatorSeoMetadata,
} from '../types/creator.ts';
import {
  calculateCreatorWordTargets,
  createCreatorId,
  formatDurationLabel,
  stripCreatorNonSpokenMarkup,
  type CreatorWordTargets,
} from './creatorHelpers.ts';
import { cleanJsonString, parseJsonObjectSafe } from './scriptHelpers.ts';
import { isGeminiInvalidKeyError, isGeminiProxyDisabledError, isGeminiQuotaError } from './apiKeys.ts';
import { countWords } from './wordCount.ts';

export const CREATOR_ENGINE_ID: CreatorEngineId = 'creator-script-engine';

/**
 * Creator Script Engine prefers reasoning & long-form coherent models first,
 * completely decoupled from Affiliate Engine's ultra-short fast-lite default.
 */
export const CREATOR_ENGINE_MODELS: readonly string[] = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
];

export interface CreatorAiExecRequest {
  systemInstruction: string;
  prompt: string;
  preferredModel?: string;
  timeoutMs: number;
  maxOutputTokens: number;
  temperature?: number;
  thinkingLevel?: 'LOW' | 'MEDIUM';
  responseMimeType?: string;
  signal?: AbortSignal;
}

export type CreatorAiExecutor = (req: CreatorAiExecRequest) => Promise<string>;

export const CREATOR_OUTLINE_SYSTEM_PROMPT = `Kamu adalah Arsitek Struktur Konten & Editorial Video Panjang khusus Konten Kreator (YouTube, Podcast, Dokumenter, Edukasi, Storytelling, Review, Tutorial).
Ini adalah MESIN B — CREATOR SCRIPT ENGINE. Tugasmu BUKAN menulis skrip affiliate pendek dan BUKAN membuat beberapa variasi konsep.
Tugasmu adalah merancang SATU kerangka pembahasan (Content Outline) yang utuh, mendalam, logis, dan terukur anggarannya untuk SATU skrip final berdurasi target tertentu.

ATURAN PERANCANGAN OUTLINE:
1. Seluruh segmen membentuk SATU alur pemikiran yang berkesinambungan dari pembuka hingga kesimpulan/payoff dan CTA.
2. DILARANG membuat variasi alternatif (seperti "Konsep 1 / Konsep 2", "Versi A / Versi B", atau beberapa hook terpisah). Hanya SATU skrip final utuh.
3. Sesuaikan jumlah segmen dan kedalaman poin dengan durasi target dan topik:
   - Video pendek (15–90 detik): langsung ke inti, padat, tajam.
   - Video menengah–panjang (3–20+ menit): kembangkan konteks masalah, alasan mengapa penting, poin inti yang dipecah mendalam, contoh konkret, analisis sebab-akibat, pergeseran sudut pandang, kesimpulan matang, dan payoff.
4. Tetapkan target kata yang realistis untuk setiap segmen sehingga total target kata segmen tepat memenuhi anggaran kata durasi target.
5. Jangan pernah mengarang fakta, angka, atau pengalaman pribadi kreator jika tidak ada pada brief/sumber.
6. Kembalikan HANYA JSON valid sesuai skema yang diminta.`;

export const CREATOR_SCRIPT_WRITER_SYSTEM_PROMPT = `Kamu adalah Penulis Skrip Video & Narasi Profesional khusus Konten Kreator (MESIN B — CREATOR SCRIPT ENGINE).
Kamu menulis SATU skrip final yang utuh, mendalam, mengalir secara lisan, dan berkualitas tinggi — BUKAN kumpulan skrip pendek, BUKAN skrip iklan affiliate yang terburu-buru, dan BUKAN ringkasan poin.

ATURAN PENULISAN MUTLAK:
1. HANYA SATU SKRIP FINAL UTUH: DILARANG membagi output menjadi beberapa versi, beberapa variasi konsep, atau beberapa opsi hook alternatif.
2. PENuhi ANGGARAN KATA & KEDALAMAN PER SEGMEN:
   - Jangan meringkas materi menjadi 1-2 kalimat per segmen pada video durasi panjang!
   - Kembangkan setiap poin menggunakan penjelasan menyeluruh, contoh nyata/analogi yang relevan, analisis sebab-akibat, serta implikasi praktis bagi penonton agar target kata tercapai secara substantif dan bermutu.
   - DILARANG mengulang kalimat yang sama atau mengisi dengan basa-basi kosong (fluff). Setiap paragraf harus memberi nilai informasi atau alur cerita baru.
3. TRANSISI NATURAL ANTAR-SEGMEN:
   - Jika melanjutkan dari segmen/batch sebelumnya, sambung kalimat pembuka segmen baru dengan transisi lisan yang halus dan logis dari penutup sebelumnya.
4. BAHASA LISAN MURNI DI FIELD "narration":
   - Tulis dengan gaya tutur alami saat dibacakan di kamera/mikrofon sesuai persona, POV, dan tone kreator.
   - Field "narration" HARUS 100% narasi lisan bersih siap Teleprompter & Voice Over. DILARANG menulis tag [B-ROLL], [VISUAL], [SFX], [BGM], judul segmen, atau catatan editor ke dalam field "narration". Letakkan arahan visual/overlay/audio HANYA di field masing-masing ("visualNote", "overlayText", "audioNote").
5. KEPATUHAN BRIEF & KEJUJURAN FAKTA:
   - Pertahankan akurasi fakta/angka dari brief; jangan mengarang pengalaman pribadi palsu atau klaim tanpa dasar.
   - CTA harus selaras dengan tujuan konten (edukasi/storytelling/komunitas/dll), bukan CTA hard-selling yang dipaksakan.
6. Output HARUS berupa JSON valid tanpa teks pengantar di luar JSON.`;

export const CREATOR_EXPANSION_SYSTEM_PROMPT = `Kamu adalah Editor Naskah Senior khusus Konten Kreator Berdurasi Panjang.
Tugasmu adalah memperdalam segmen-segmen narasi tertentu yang masih terlalu singkat agar mencapai target kedalaman dan target jumlah kata tanpa mengubah topik, alur utama, maupun gaya suara kreator.

ATURAN KETAT EKSPANSI:
1. Perdalam substansi dengan: contoh konkret yang relevan, penjabaran sebab-akibat langkah demi langkah, klarifikasi kesalahan umum penonton, dan transisi antar-gagasan yang lebih kaya.
2. DILARANG mengulang kalimat yang sudah ada di segmen lain atau menambah basa-basi kosong seperti "jadi begitulah teman-teman yang luar biasa sekali".
3. Pertahankan field "narration" 100% bersih sebagai bahasa lisan murni tanpa tag visual/kurung siku.
4. Kembalikan JSON valid berisi segmen-segmen yang diperdalam beserta target kata yang terpenuhi.`;

export const CREATOR_REFINE_SYSTEM_PROMPT = `Kamu adalah Editor Penyempurna Skrip Konten Kreator (MESIN B — CREATOR SCRIPT ENGINE).
Tugasmu menyempurnakan SATU skrip final yang sudah ada sesuai instruksi revisi pengguna sambil menjaga keutuhan alur, fakta dari brief, kesesuaian durasi/jumlah kata target, serta kebersihan narasi lisan untuk Teleprompter dan Voice Over.
Kembalikan HANYA JSON valid.`;

export const CREATOR_SHORT_COMBINED_SYSTEM_PROMPT = `Kamu adalah Arsitek Struktur Konten sekaligus Penulis Naskah Profesional khusus Konten Kreator Video Pendek (<= 90 detik: TikTok, Reels, Shorts).
Ini adalah MESIN B — CREATOR SCRIPT ENGINE. Tugasmu merancang kerangka dan sekaligus menulis SATU skrip final utuh yang tajam, padat, mengalir lisan, dan tepat memenuhi target kata dalam satu respons JSON valid.

ATURAN MUTLAK:
1. HANYA SATU SKRIP FINAL UTUH: DILARANG membuat beberapa versi, konsep alternatif, atau hook ganda.
2. BAHASA LISAN MURNI DI FIELD "narration":
   - Field "narration" HARUS 100% narasi lisan bersih siap Teleprompter & Voice Over. DILARANG menulis tag [B-ROLL], [VISUAL], [SFX], [BGM], atau judul segmen di dalam "narration".
   - Letakkan catatan visual/overlay/audio di field masing-masing ("visualNote", "overlayText", "audioNote", "expressionOrMovement").
3. KEPATUHAN BRIEF & ANGGARAN KATA:
   - Penuhi target kata setiap segmen secara akurat agar pas dengan durasi target dan tidak terburu-buru.
   - Jangan mengarang fakta atau klaim di luar brief/sumber.
4. Kembalikan HANYA JSON valid sesuai skema tanpa teks di luar JSON.`;

/**
 * Determines adaptive segment count based on duration & requested segment count.
 */
export function computeAdaptiveSegmentCount(
  targetDurationSeconds: number,
  requestedSegmentCount = 4
): number {
  const safeReq = Math.max(2, Math.min(14, Math.round(requestedSegmentCount || 4)));
  if (targetDurationSeconds <= 35) return Math.min(4, Math.max(3, safeReq));
  if (targetDurationSeconds <= 95) return Math.min(5, Math.max(3, safeReq));
  if (targetDurationSeconds <= 180) return Math.max(5, Math.min(7, safeReq >= 5 ? safeReq : 5));
  if (targetDurationSeconds <= 360) return Math.max(6, Math.min(8, safeReq >= 6 ? safeReq : 6));
  if (targetDurationSeconds <= 660) return Math.max(7, Math.min(10, safeReq >= 7 ? safeReq : 8));
  return Math.max(9, Math.min(12, safeReq >= 9 ? safeReq : 10));
}

/**
 * Allocates target words across segment count summing strictly to totalTargetWords.
 */
export function allocateWordBudgetsForCount(
  totalTargetWords: number,
  segmentCount: number
): number[] {
  const count = Math.max(2, segmentCount);
  const total = Math.max(20, Math.round(totalTargetWords));

  // Hook ~8-10%, Intro/Context ~10-12%, Closing/Payoff/CTA ~12-14%, Body gets remainder evenly
  const hookWords = Math.max(12, Math.min(Math.round(total * 0.08), 95));
  const closingWords = Math.max(15, Math.min(Math.round(total * 0.12), 160));

  if (count === 2) {
    return [total - closingWords, closingWords];
  }
  if (count === 3) {
    const mid = Math.max(10, total - hookWords - closingWords);
    return [hookWords, mid, closingWords];
  }

  const introWords = Math.max(15, Math.min(Math.round(total * 0.11), 150));
  const bodyCount = count - 3;
  const remainingForBody = Math.max(bodyCount * 15, total - hookWords - introWords - closingWords);
  const baseBody = Math.floor(remainingForBody / bodyCount);
  let remainder = remainingForBody - baseBody * bodyCount;

  const budgets: number[] = [hookWords, introWords];
  for (let i = 0; i < bodyCount; i++) {
    budgets.push(baseBody + (remainder > 0 ? 1 : 0));
    if (remainder > 0) remainder--;
  }
  budgets.push(closingWords);

  // Normalize exact sum
  const sum = budgets.reduce((a, b) => a + b, 0);
  if (sum !== total && budgets.length >= 3) {
    const bodyIdx = Math.floor(budgets.length / 2);
    budgets[bodyIdx] = Math.max(10, budgets[bodyIdx] + (total - sum));
  }
  return budgets;
}

/**
 * Rebalances parsed AI outline segments so their word targets sum accurately to wordTargets.estimatedWords.
 */
export function rebalanceOutlineSegments(
  rawSegments: any[],
  wordTargets: CreatorWordTargets,
  fallbackCount: number
): CreatorScriptOutlineSegment[] {
  const cleanRaw = Array.isArray(rawSegments)
    ? rawSegments.filter((s) => s && (s.segmentName || s.objective || s.narration))
    : [];

  if (cleanRaw.length === 0) {
    const budgets = allocateWordBudgetsForCount(wordTargets.estimatedWords, fallbackCount);
    return budgets.map((tw, idx) => ({
      segmentNumber: idx + 1,
      segmentName:
        idx === 0
          ? 'HOOK PEMBUKA'
          : idx === 1
          ? 'KONTEKS & MENGAPA PENTING'
          : idx === budgets.length - 1
          ? 'KESIMPULAN, PAYOFF & CTA'
          : `PEMBAHASAN INTI ${idx - 1}`,
      objective:
        idx === 0
          ? 'Menarik perhatian audiens dengan premis utama konten'
          : idx === budgets.length - 1
          ? 'Merangkum inti pembahasan, memberi payoff memuaskan, dan CTA selaras'
          : 'Mengupas subtopik secara mendalam dengan contoh konkret & analisis jelas',
      keyIdeas: [],
      targetWords: tw,
      estimatedSeconds: Math.max(4, Math.round((tw / wordTargets.wpm) * 60)),
    }));
  }

  const totalTarget = Math.max(20, wordTargets.estimatedWords);
  const rawWeights = cleanRaw.map((s) => {
    const w = Number(s.targetWords);
    return Number.isFinite(w) && w > 0 ? w : 100;
  });
  const weightSum = rawWeights.reduce((a, b) => a + b, 0) || cleanRaw.length * 100;

  const scaled = rawWeights.map((w) => Math.max(12, Math.round((w / weightSum) * totalTarget)));
  const scaledSum = scaled.reduce((a, b) => a + b, 0);
  const diff = totalTarget - scaledSum;
  if (diff !== 0) {
    // Adjust largest segment (typically a body segment) cleanly
    let maxIdx = 0;
    for (let i = 1; i < scaled.length; i++) {
      if (scaled[i] > scaled[maxIdx]) maxIdx = i;
    }
    scaled[maxIdx] = Math.max(15, scaled[maxIdx] + diff);
  }

  return cleanRaw.map((s, idx) => {
    const tw = scaled[idx];
    return {
      segmentNumber: idx + 1,
      segmentName: String(s.segmentName || `SEGMEN ${idx + 1}`).trim().toUpperCase(),
      objective: String(s.objective || '').trim() || 'Mengembangkan alur narasi segmen secara utuh',
      keyIdeas: Array.isArray(s.keyIdeas) ? s.keyIdeas.map(String).filter(Boolean) : [],
      targetWords: tw,
      estimatedSeconds: Math.max(4, Math.round((tw / wordTargets.wpm) * 60)),
    };
  });
}

/**
 * Groups outline segments into sequential writing batches so long scripts (3–20+ min)
 * never exceed per-call output quality/token thresholds and never collapse into short summaries.
 */
export function groupOutlineIntoWritingBatches(
  outline: CreatorScriptOutlineSegment[],
  maxTargetWordsPerBatch = 520
): CreatorScriptOutlineSegment[][] {
  if (outline.length === 0) return [];
  const totalWords = outline.reduce((acc, seg) => acc + seg.targetWords, 0);
  if (totalWords <= maxTargetWordsPerBatch + 80 || outline.length <= 4 && totalWords <= 600) {
    return [outline];
  }

  const batches: CreatorScriptOutlineSegment[][] = [];
  let currentBatch: CreatorScriptOutlineSegment[] = [];
  let currentWords = 0;

  for (const seg of outline) {
    if (
      currentBatch.length > 0 &&
      (currentWords + seg.targetWords > maxTargetWordsPerBatch || currentBatch.length >= 3)
    ) {
      batches.push(currentBatch);
      currentBatch = [];
      currentWords = 0;
    }
    currentBatch.push(seg);
    currentWords += seg.targetWords;
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  return batches;
}

/**
 * Detects accidental multi-variation output markers (e.g., Affiliate pattern leaked into Creator script).
 */
export function detectMultiVariationLeak(narration: string): boolean {
  if (!narration) return false;
  const patterns = [
    /(?:^|\n)\s*(?:#+\s*)?(?:KONSEP|VERSI|SKRIP|VARIASI|OPSI)\s*[#:]?\s*2\b/i,
    /(?:^|\n)\s*(?:HOOK\s*A|HOOK\s*B|HOOK\s*ALTERNATIF)\s*:/i,
  ];
  return patterns.some((re) => re.test(narration));
}

/**
 * Validates Creator script output against target duration, WPM, pure word count,
 * structural completeness, single-script rule, and brief alignment.
 */
export function validateCreatorScriptOutput(params: {
  title: string;
  narration: string;
  segments: CreatorScriptSegment[];
  outline?: CreatorScriptOutlineSegment[];
  brief: CreatorBrief;
  wordTargets: CreatorWordTargets;
  expandedSegments?: boolean;
}): CreatorScriptValidation {
  const cleanNarration = stripCreatorNonSpokenMarkup(params.narration);
  const actualWords = countWords(cleanNarration);
  const estimatedDurationSeconds = Math.max(
    1,
    Math.round((actualWords / Math.max(1, params.wordTargets.wpm)) * 60)
  );
  const { estimatedWords: targetWords, minWords, maxWords, targetDurationSeconds, wpm } =
    params.wordTargets;

  const hasOpeningHook =
    params.segments.length > 0
      ? countWords(stripCreatorNonSpokenMarkup(params.segments[0]?.narration || '')) >= 8
      : actualWords >= 15;

  const lastSeg = params.segments[params.segments.length - 1];
  const hasClosingPayoff =
    params.segments.length > 1
      ? countWords(stripCreatorNonSpokenMarkup(lastSeg?.narration || '')) >= 10
      : actualWords >= 20;

  const singleScriptVerified = !detectMultiVariationLeak(params.narration);

  const topicWords = `${params.brief.topicAndCore.mainTopic} ${params.brief.topicAndCore.workingTitle} ${params.brief.categoryAndNiche.category}`
    .toLowerCase()
    .split(/[^a-z0-9\u00C0-\u024F]+/)
    .filter((w) => w.length >= 4);
  const lowerNarration = `${params.title} ${cleanNarration}`.toLowerCase();
  const briefAlignmentVerified =
    topicWords.length === 0 ||
    topicWords.some((kw) => lowerNarration.includes(kw));

  const issues: string[] = [];
  if (!singleScriptVerified) {
    issues.push('Terdeteksi indikasi lebih dari satu variasi skrip di dalam narasi.');
  }
  if (!hasOpeningHook) {
    issues.push('Hook pembuka terlalu singkat atau belum terbentuk utuh.');
  }
  if (!hasClosingPayoff) {
    issues.push('Bagian penutup / kesimpulan belum terbentuk memadai.');
  }
  if (!briefAlignmentVerified) {
    issues.push('Pembahasan kurang menyinggung kata kunci topik utama pada brief.');
  }

  let status: CreatorScriptValidation['status'] = 'on_target';
  let statusLabel = 'Sesuai Target';

  const nearLower = Math.round(targetWords * 0.8);
  const nearUpper = Math.round(targetWords * 1.22);

  if (actualWords < minWords) {
    if (actualWords >= nearLower) {
      status = 'near_target';
      statusLabel = 'Mendekati Target';
    } else {
      status = 'below_target';
      statusLabel = 'Di Bawah Target';
      issues.push(
        `Jumlah kata (${actualWords} kata) masih di bawah rentang target (${minWords}–${maxWords} kata).`
      );
    }
  } else if (actualWords > maxWords) {
    if (actualWords <= nearUpper) {
      status = 'near_target';
      statusLabel = 'Mendekati Target';
    } else {
      status = 'above_target';
      statusLabel = 'Melebihi Target';
      issues.push(
        `Jumlah kata (${actualWords} kata) melampaui rentang target (${minWords}–${maxWords} kata).`
      );
    }
  }

  return {
    engineId: CREATOR_ENGINE_ID,
    targetDurationSeconds,
    targetWpm: wpm,
    targetWords,
    minWords,
    maxWords,
    actualWords,
    estimatedDurationSeconds,
    status,
    statusLabel,
    hasOpeningHook,
    hasClosingPayoff,
    singleScriptVerified,
    briefAlignmentVerified,
    expandedSegments: Boolean(params.expandedSegments),
    issues,
  };
}

export function formatCreatorBriefForScriptPrompt(brief: CreatorBrief): string {
  const combinedNeeds = [...(brief.targetAudience.needs || []), ...(brief.targetAudience.motivations || [])]
    .filter(Boolean)
    .join(', ');
  const warningsBlock = [
    ...(brief.inputSummary.conflictWarnings || []).map((w) => `Konflik Data: ${w}`),
    ...(brief.inputSummary.lowRelevanceWarnings || []).map((w) => `Sumber Kurang Relevan: ${w}`),
    ...(brief.inputSummary.limitationNotes || []).map((w) => `Keterbatasan: ${w}`),
  ];

  return `=== 1. BRIEF TERVERIFIKASI ===
Ringkasan Sumber: ${brief.inputSummary.combinedSummary || '-'}
${warningsBlock.length > 0 ? `Peringatan & Keterbatasan Bahan:\n- ${warningsBlock.join('\n- ')}\n` : ''}Topik Utama: ${brief.topicAndCore.mainTopic || '-'}
Working Title: ${brief.topicAndCore.workingTitle || '-'}
Subtopik: ${(brief.topicAndCore.subTopics || []).join(', ') || '-'}
Pemahaman Konten: ${brief.topicAndCore.appUnderstandingSummary || '-'}
Core Message: ${brief.topicAndCore.coreMessage || '-'}
Angle: ${brief.topicAndCore.angle || '-'}
Value Proposition: ${brief.topicAndCore.valueProposition || '-'}
Tujuan Konten (Aksi/Hasil dari Audiens): ${brief.topicAndCore.contentGoal || '-'}
Kategori & Jenis: ${brief.categoryAndNiche.category || '-'} / ${brief.categoryAndNiche.subNiche || '-'} (${brief.categoryAndNiche.contentType})
Poin Kunci: ${(brief.keyPoints.points || []).join(' | ') || '-'}
Urutan Pembahasan: ${(brief.keyPoints.discussionOrder || []).join(' -> ') || '-'}
Fakta & Angka Sumber: ${(brief.keyPoints.factsAndNumbers || []).join(' | ') || '-'}
Contoh / Ilustrasi Pendukung: ${(brief.keyPoints.supportingExamples || []).join(' | ') || '-'}
Kutipan Asli: ${(brief.keyPoints.relevantQuotes || []).join(' | ') || '-'}
Referensi Sumber: ${(brief.keyPoints.sourceReferences || []).join(', ') || '-'}
Kedalaman Pembahasan: ${brief.keyPoints.depthLevel}
Poin Perlu Dikembangkan: ${(brief.keyPoints.pointsToExpand || []).join(', ') || '-'}
Poin Sebaiknya Dihilangkan: ${(brief.keyPoints.pointsToOmit || []).join(', ') || '-'}
Klaim Belum Terverifikasi: ${(brief.keyPoints.unverifiedMarkers || []).join(', ') || '-'}

Target Audiens (${brief.targetAudience.audienceOrigin}):
- Usia: ${brief.targetAudience.ageRange || 'Belum diketahui'}, Gender: ${brief.targetAudience.gender || 'Belum diketahui'}, Lokasi: ${brief.targetAudience.location || 'Belum diketahui'}
- Tingkat Pengetahuan: ${brief.targetAudience.knowledgeLevel || 'Belum diketahui'}
- Kondisi / Situasi Audiens: ${brief.targetAudience.audienceSituation || '-'}
- Hasil yang Diharapkan Audiens: ${brief.targetAudience.expectedOutcome || '-'}
- Masalah Utama: ${(brief.targetAudience.mainProblems || []).join(', ') || '-'}
- Kebutuhan & Motivasi: ${combinedNeeds || '-'}
- Kebiasaan Konsumsi Konten: ${brief.targetAudience.consumptionHabits || '-'}${
    brief.targetAudience.assumptionNotes
      ? `\n- Catatan Asumsi & Batasan Audiens: ${brief.targetAudience.assumptionNotes}`
      : ''
  }`;
}

function isFatalCreatorPipelineError(err: any): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err.name === 'AbortError') return true;
  if (err.isMissingKey || err.isQuotaExhausted) return true;
  if (err.status === 401 || err.status === 403 || err.status === 429) return true;
  return isGeminiQuotaError(err) || isGeminiInvalidKeyError(err) || isGeminiProxyDisabledError(err);
}

function buildBriefAndSettingsSummary(
  brief: CreatorBrief,
  settings: CreatorScriptSettings,
  wordTargets: CreatorWordTargets,
  combinedContext: string,
  contextLimit = 6000
): string {
  const f = settings.foundation;
  const h = settings.hookAndRetention;
  const v = settings.voiceAndCharacter;
  const p = settings.productionSupport;
  const rawContext = (combinedContext || '').trim();
  const contextSnippet =
    rawContext.length > contextLimit
      ? `${rawContext.slice(0, contextLimit)}...`
      : rawContext;

  return `${formatCreatorBriefForScriptPrompt(brief)}

=== 2. BAHAN REFERENSI TAMBAHAN ===
${contextSnippet || '-'}

=== 3. FONDASI DURASI & TARGET KATA (WAJIB DIPENUHI) ===
- Platform: ${f.platform} | Format: ${f.format} | Orientasi: ${f.orientation}
- Tujuan Utama: ${f.primaryGoal} | Sekunder: ${f.secondaryGoals.join(', ') || '-'}
- Aksi Penonton Diharapkan: ${f.expectedViewerAction}${
    f.targetAudience?.trim() ? `\n- Target Audiens Spesifik (Atur Skrip): ${f.targetAudience.trim()}` : ''
  }${
    f.audienceCharacteristics?.trim()
      ? `\n- Karakteristik Audiens (Atur Skrip): ${f.audienceCharacteristics.trim()}`
      : ''
  }
- Target Durasi: ${formatDurationLabel(wordTargets.targetDurationSeconds)} (${wordTargets.targetDurationSeconds} detik)
- Kecepatan Bicara: ${wordTargets.wpm} WPM
- TARGET KATA NARASI UTUH: ${wordTargets.estimatedWords} kata (rentang validasi: ${wordTargets.minWords}–${wordTargets.maxWords} kata)

=== 4. KERANGKA, HOOK & RETENSI ===
- Jenis Hook: ${h.hookType} (~${h.hookDurationSeconds}d, Intensitas: ${h.hookIntensity}, Gaya: ${h.openingStyle})
- Open Loop: ${h.useOpenLoop ? 'Ya' : 'Tidak'} | Curiosity Gap: ${h.useCuriosityGap ? 'Ya' : 'Tidak'}
- Strategi Retensi: Pola="${h.discussionPattern}", Pemicu="${h.retentionTriggers}", Pertanyaan Tengah="${h.midVideoQuestion || '-'}", Transisi="${h.segmentTransitionStyle}", Payoff="${h.payoffPlacement}"
- Struktur Utama: ${h.structure} (Kesimpulan: ${h.conclusionPlacement}${h.discussionOrderNote ? `, Catatan urutan: ${h.discussionOrderNote}` : ''})
- CTA Selaras: Jenis="${h.ctaType === 'CTA custom' ? h.customCtaText : h.ctaType}", Posisi="${h.ctaPosition}", Gaya="${h.ctaStyle}", Ketegasan="${h.ctaFirmness}"

=== 5. SUARA & KARAKTER KREATOR ===
- Tone: ${v.tones.join(', ')} | Formalitas: ${v.formality} | Nada: ${v.speechTone}
- Bahasa & Dialek: ${v.language} (${v.dialect}), Gaul: ${v.slangUsage}, Istilah Teknis: ${v.technicalTerms}, Humor: ${v.humorLevel}, Panjang Kalimat: ${v.sentenceLength}
- Persona: "${v.creatorPersona}", Nama: "${v.creatorName || '-'}", Pembawa Narasi: "${v.narratorMode}", Sudut Pandang: "${v.pov}", Karakter Suara: "${v.voiceCharacter}"
- Kosakata/Frasa Khas: ${v.signatureVocabulary || '-'} / ${v.signaturePhrases || '-'}
${v.sampleOldScript ? `- Referensi Gaya Skrip Lama:\n${v.sampleOldScript.slice(0, 1200)}` : ''}
- Kata Dilarang: ${v.avoidWords || '-'} | Kata Wajib: ${v.requiredWords || '-'}
- Batasan Klaim & Instruksi Khusus: ${v.claimRestrictions || '-'} | ${v.specialInstructions || '-'}

=== 6. PRODUKSI, SPONSOR & SEO ===
- Mode Output: ${p.outputMode}
- Elemen Produksi: ${[
    p.includeBRoll ? 'B-roll' : null,
    p.includeOverlayText ? 'Overlay teks' : null,
    p.includeVisualCues ? 'Petunjuk visual' : null,
    p.includeSfx ? 'SFX' : null,
    p.includeBgm ? 'BGM' : null,
    p.includeExpressionCues ? 'Ekspresi' : null,
    p.includeMovementCues ? 'Gerakan' : null,
  ]
    .filter(Boolean)
    .join(', ') || 'Narasi bersih'}
${
  p.sponsorEnabled
    ? `- Sponsor: Brand="${p.brandName}", Produk="${p.productInfo}", Wajib="${p.mandatoryMessage}", Boleh="${p.allowedClaims}", Dilarang="${p.forbiddenClaims}", Porsi=${p.promoPortion}, Gaya=${p.promoDeliveryStyle}`
    : '- Sponsor: Tidak ada'
}
- SEO Diminta: ${p.seoEnabled ? `Ya (Keyword: "${p.targetPrimaryKeyword || 'otomatis'}")` : 'Tidak'}
- Sitasi & Akurasi: Gaya="${p.citationStyle}", Tandai belum terverifikasi=${p.markUnverifiedClaims ? 'Ya' : 'Tidak'}`;
}

function buildFallbackOutlineFromBrief(
  brief: CreatorBrief,
  wordTargets: CreatorWordTargets,
  segmentCount: number
): {
  title: string;
  outline: CreatorScriptOutlineSegment[];
  cta: string;
  references: string[];
  accuracyNotes: CreatorScriptVersion['accuracyNotes'];
} {
  const budgets = allocateWordBudgetsForCount(wordTargets.estimatedWords, segmentCount);
  const points = brief.keyPoints.points.length
    ? brief.keyPoints.points
    : [brief.topicAndCore.coreMessage || brief.topicAndCore.mainTopic || 'Pembahasan utama'];

  const outline: CreatorScriptOutlineSegment[] = budgets.map((tw, idx) => {
    if (idx === 0) {
      return {
        segmentNumber: 1,
        segmentName: 'HOOK PEMBUKA',
        objective: `Menarik perhatian penonton ke inti topik "${brief.topicAndCore.mainTopic}"`,
        keyIdeas: [brief.topicAndCore.angle || brief.topicAndCore.coreMessage].filter(Boolean),
        targetWords: tw,
        estimatedSeconds: Math.max(4, Math.round((tw / wordTargets.wpm) * 60)),
      };
    }
    if (idx === 1) {
      return {
        segmentNumber: 2,
        segmentName: 'KONTEKS & MASALAH UTAMA',
        objective: 'Menjelaskan konteks situasi saat ini dan mengapa topik ini penting bagi audiens',
        keyIdeas: brief.targetAudience.mainProblems.slice(0, 3),
        targetWords: tw,
        estimatedSeconds: Math.max(4, Math.round((tw / wordTargets.wpm) * 60)),
      };
    }
    if (idx === budgets.length - 1) {
      return {
        segmentNumber: idx + 1,
        segmentName: 'KESIMPULAN, PAYOFF & CTA',
        objective: 'Merangkum insight utama, memberi kesimpulan memuaskan, dan ajakan selaras konten',
        keyIdeas: [brief.topicAndCore.valueProposition || brief.topicAndCore.coreMessage].filter(Boolean),
        targetWords: tw,
        estimatedSeconds: Math.max(4, Math.round((tw / wordTargets.wpm) * 60)),
      };
    }
    const bodyIdx = idx - 2;
    const assignedPoint = points[bodyIdx % points.length];
    return {
      segmentNumber: idx + 1,
      segmentName: `PEMBAHASAN ${bodyIdx + 1}: ${assignedPoint.slice(0, 42).toUpperCase()}`,
      objective: `Mengupas mendalam "${assignedPoint}" dengan contoh konkret & analisis sebab-akibat`,
      keyIdeas: [assignedPoint],
      targetWords: tw,
      estimatedSeconds: Math.max(5, Math.round((tw / wordTargets.wpm) * 60)),
    };
  });

  return {
    title: brief.topicAndCore.workingTitle || brief.topicAndCore.mainTopic || 'Skrip Konten Kreator',
    outline,
    cta: brief.topicAndCore.valueProposition || '',
    references: brief.keyPoints.sourceReferences || [],
    accuracyNotes: {
      sourceFacts: brief.keyPoints.factsAndNumbers || [],
      interpretationsOrOpinions: [],
      unverifiedClaims: brief.keyPoints.unverifiedMarkers || [],
      limitations: brief.inputSummary.limitationNotes || [],
    },
  };
}

function formatTimeRangeForCumulative(startSec: number, endSec: number): string {
  const fmt = (s: number) => {
    if (s < 60) return `${s}d`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };
  return `${fmt(startSec)} – ${fmt(endSec)}`;
}

/**
 * Full 5-Stage Creator Script Engine Pipeline:
 * 1. Foundation & Word Math
 * 2. Content Outline Planning
 * 3. Sequential Cohesive Segment Batch Generation
 * 4. Pure Spoken Word & Structural Validation
 * 5. Targeted Deep Expansion Loop if under-developed
 * Always outputs EXACTLY ONE cohesive final CreatorScriptVersion.
 */
export async function runCreatorScriptEnginePipeline(
  executeAi: CreatorAiExecutor,
  params: {
    brief: CreatorBrief;
    settings: CreatorScriptSettings;
    combinedContext: string;
    versionNumber: number;
    regenerateNote?: string;
    preferredModel?: string;
    signal?: AbortSignal;
  }
): Promise<CreatorScriptVersion> {
  const throwIfAborted = () => {
    if (params.signal?.aborted) {
      const abortErr = new Error('Pembuatan skrip dibatalkan oleh pengguna.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
  };
  throwIfAborted();
  const { brief, settings } = params;
  const wordTargets = calculateCreatorWordTargets(settings.foundation);
  const p = settings.productionSupport;
  const adaptiveSegmentCount = computeAdaptiveSegmentCount(
    wordTargets.targetDurationSeconds,
    settings.hookAndRetention.segmentCount
  );

  const outlineContextSummary = buildBriefAndSettingsSummary(
    brief,
    settings,
    wordTargets,
    params.combinedContext,
    6000
  );
  const batchContextSummary = buildBriefAndSettingsSummary(
    brief,
    settings,
    wordTargets,
    params.combinedContext,
    1800
  );

  const fallbackPlan = buildFallbackOutlineFromBrief(brief, wordTargets, adaptiveSegmentCount);
  const isShortFormFastPath = wordTargets.targetDurationSeconds <= 90;

  let outlineData: any = null;
  let shortCombinedSegments: CreatorScriptSegment[] | null = null;

  if (isShortFormFastPath) {
    const shortSegSpecs = fallbackPlan.outline
      .map(
        (s) =>
          `- Segmen ${s.segmentNumber} "${s.segmentName}" [TARGET KETAT: ~${s.targetWords} kata narasi murni]\n` +
          `  Tujuan: ${s.objective}\n` +
          `  Poin & Gagasan: ${s.keyIdeas.join('; ') || brief.topicAndCore.coreMessage}`
      )
      .join('\n');

    const shortCombinedPrompt = `Rancang sekaligus tulis SATU skrip final utuh berdurasi ${formatDurationLabel(
      wordTargets.targetDurationSeconds
    )} dengan total anggaran ~${wordTargets.estimatedWords} kata (${wordTargets.wpm} WPM).
${params.regenerateNote ? `Catatan penyegaran sudut pandang (tetap 1 skrip final utuh): ${params.regenerateNote}\n` : ''}
${outlineContextSummary}

Tulis tepat ${fallbackPlan.outline.length} segmen berurutan yang menyatu menjadi SATU alur narasi utuh sesuai struktur "${settings.hookAndRetention.structure}":
${shortSegSpecs}

Kembalikan JSON VALID:
{
  "title": "Judul konten final yang kuat dan relevan",
  "segments": [
    {
      "segmentNumber": 1,
      "segmentName": "${fallbackPlan.outline[0]?.segmentName || 'HOOK PEMBUKA'}",
      "objective": "Tujuan naratif segmen ini",
      "keyIdeas": ["gagasan utama"],
      "targetWords": ${fallbackPlan.outline[0]?.targetWords || Math.round(wordTargets.estimatedWords / adaptiveSegmentCount)},
      "narration": "Teks narasi lisan murni siap Teleprompter/VO tanpa tag visual...",
      "visualNote": "${p.outputMode === 'narration_only' ? '' : 'Saran B-roll / framing kamera'}",
      "overlayText": "${p.includeOverlayText && p.outputMode !== 'narration_only' ? 'Teks layar singkat' : ''}",
      "audioNote": "${(p.includeSfx || p.includeBgm) && p.outputMode !== 'narration_only' ? 'Catatan audio/musik' : ''}",
      "expressionOrMovement": "${(p.includeExpressionCues || p.includeMovementCues) && p.outputMode !== 'narration_only' ? 'Catatan ekspresi/gestur' : ''}"
    }
  ],
  "cta": "Ajakan penutup yang selaras dengan tujuan konten",
  "references": ["Daftar sumber/referensi faktual"],
  "accuracyNotes": {
    "sourceFacts": ["Fakta langsung dari brief/sumber"],
    "interpretationsOrOpinions": ["Interpretasi/analisis kreator"],
    "unverifiedClaims": ["Klaim perlu cek ulang jika ada"],
    "limitations": ["Catatan keterbatasan bahan jika ada"]
  }${
    p.seoEnabled
      ? `,
  "seoMetadata": {
    "primaryKeyword": "...",
    "secondaryKeywords": ["..."],
    "videoTitle": "...",
    "videoDescription": "...",
    "hashtags": ["#..."],
    "searchPhrases": ["..."],
    "keywordPlacementTips": ["..."],
    "trendDisclaimer": "Rekomendasi SEO disusun berdasarkan pengetahuan umum konten dan struktur pencarian, bukan data tren real-time."
  }`
      : ''
  }
}`;

    try {
      const rawCombined = await executeAi({
        systemInstruction: CREATOR_SHORT_COMBINED_SYSTEM_PROMPT,
        prompt: shortCombinedPrompt,
        preferredModel: params.preferredModel,
        timeoutMs: 75000,
        maxOutputTokens: 4096,
        temperature: 0.65,
        thinkingLevel: 'LOW',
        responseMimeType: 'application/json',
        signal: params.signal,
      });
      const parsedCombined = parseJsonObjectSafe(cleanJsonString(rawCombined));
      if (parsedCombined && Object.keys(parsedCombined).length > 0) {
        outlineData = parsedCombined;
        const parsedSegs: any[] = Array.isArray(parsedCombined.segments)
          ? parsedCombined.segments
          : [];
        const hasWrittenNarration =
          parsedSegs.length > 0 &&
          parsedSegs.every(
            (ps) => stripCreatorNonSpokenMarkup(String(ps?.narration || '')).trim().length > 0
          );
        if (hasWrittenNarration) {
          shortCombinedSegments = fallbackPlan.outline.map((targetSeg, i) => {
            const matched =
              parsedSegs.find((ps) => Number(ps?.segmentNumber) === targetSeg.segmentNumber) ||
              parsedSegs[i];
            const cleanSegNarration = stripCreatorNonSpokenMarkup(
              String(matched?.narration || '')
            );
            return {
              segmentNumber: targetSeg.segmentNumber,
              segmentName: String(matched?.segmentName || targetSeg.segmentName).toUpperCase(),
              timeRange: '',
              narration: cleanSegNarration,
              visualNote:
                p.outputMode === 'narration_only' ? '' : String(matched?.visualNote || '').trim(),
              overlayText:
                p.outputMode === 'narration_only' ? '' : String(matched?.overlayText || '').trim(),
              audioNote:
                p.outputMode === 'narration_only' ? '' : String(matched?.audioNote || '').trim(),
              expressionOrMovement:
                p.outputMode === 'narration_only'
                  ? ''
                  : String(matched?.expressionOrMovement || '').trim(),
            };
          });
        }
      }
    } catch (err) {
      throwIfAborted();
      if (isFatalCreatorPipelineError(err)) {
        throw err;
      }
      outlineData = null;
      shortCombinedSegments = null;
    }
  } else {
    // STAGE 2: CONTENT OUTLINE (KERANGKA PEMBAHASAN) untuk durasi menengah/panjang
    const outlinePrompt = `Rancanglah KERANGKA PEMBAHASAN (OUTLINE) untuk SATU skrip final utuh berdurasi ${formatDurationLabel(
      wordTargets.targetDurationSeconds
    )} dengan total anggaran ~${wordTargets.estimatedWords} kata (${wordTargets.wpm} WPM).
${params.regenerateNote ? `Catatan penyegaran sudut pandang (tetap 1 skrip final utuh): ${params.regenerateNote}\n` : ''}
${outlineContextSummary}

Bagi kerangka menjadi tepat ${adaptiveSegmentCount} segmen berurutan yang mengalir logis sesuai struktur "${settings.hookAndRetention.structure}" dan topik konten (adaptif: bukan template kaku, fokus pada kedalaman pembahasan nyata).
Pastikan total "targetWords" seluruh segmen mendekati ${wordTargets.estimatedWords} kata!

Kembalikan JSON VALID:
{
  "title": "Judul konten final yang kuat dan relevan",
  "segments": [
    {
      "segmentNumber": 1,
      "segmentName": "Nama segmen spesifik (mis. HOOK PEMBUKA / AKAR MASALAH / STUDI KASUS / PAYOFF & PENUTUP)",
      "objective": "Tujuan naratif segmen ini dan bagaimana menyambung ke segmen berikutnya",
      "keyIdeas": ["poin gagasan konkret 1", "poin gagasan konkret 2", "contoh/bukti yang dibahas"],
      "targetWords": ${Math.round(wordTargets.estimatedWords / adaptiveSegmentCount)}
    }
  ],
  "cta": "Ajakan penutup yang selaras dengan tujuan konten",
  "references": ["Daftar sumber/referensi faktual"],
  "accuracyNotes": {
    "sourceFacts": ["Fakta langsung dari brief/sumber"],
    "interpretationsOrOpinions": ["Interpretasi/analisis kreator"],
    "unverifiedClaims": ["Klaim perlu cek ulang jika ada"],
    "limitations": ["Catatan keterbatasan bahan jika ada"]
  }${
    p.seoEnabled
      ? `,
  "seoMetadata": {
    "primaryKeyword": "...",
    "secondaryKeywords": ["..."],
    "videoTitle": "...",
    "videoDescription": "...",
    "hashtags": ["#..."],
    "searchPhrases": ["..."],
    "keywordPlacementTips": ["..."],
    "trendDisclaimer": "Rekomendasi SEO disusun berdasarkan pengetahuan umum konten dan struktur pencarian, bukan data tren real-time."
  }`
      : ''
  }
}`;

    try {
      const rawOutline = await executeAi({
        systemInstruction: CREATOR_OUTLINE_SYSTEM_PROMPT,
        prompt: outlinePrompt,
        preferredModel: params.preferredModel,
        timeoutMs: 65000,
        maxOutputTokens: 4096,
        temperature: 0.55,
        thinkingLevel: 'LOW',
        responseMimeType: 'application/json',
        signal: params.signal,
      });
      const parsedOutline = parseJsonObjectSafe(cleanJsonString(rawOutline));
      outlineData = parsedOutline && Object.keys(parsedOutline).length > 0 ? parsedOutline : null;
    } catch (err) {
      throwIfAborted();
      if (isFatalCreatorPipelineError(err)) {
        throw err;
      }
      // Fallback cleanly to deterministic outline from brief if transient AI outline call drops
      outlineData = null;
    }
  }
  throwIfAborted();

  const title = String(outlineData?.title || fallbackPlan.title).trim();
  const outline = outlineData?.segments
    ? rebalanceOutlineSegments(outlineData.segments, wordTargets, adaptiveSegmentCount)
    : fallbackPlan.outline;

  const cta = String(outlineData?.cta || fallbackPlan.cta || '').trim();
  const references: string[] = Array.isArray(outlineData?.references)
    ? outlineData.references.map(String).filter(Boolean)
    : fallbackPlan.references;
  const accuracyNotes: CreatorScriptVersion['accuracyNotes'] = {
    sourceFacts: Array.isArray(outlineData?.accuracyNotes?.sourceFacts)
      ? outlineData.accuracyNotes.sourceFacts.map(String)
      : fallbackPlan.accuracyNotes.sourceFacts,
    interpretationsOrOpinions: Array.isArray(outlineData?.accuracyNotes?.interpretationsOrOpinions)
      ? outlineData.accuracyNotes.interpretationsOrOpinions.map(String)
      : [],
    unverifiedClaims: Array.isArray(outlineData?.accuracyNotes?.unverifiedClaims)
      ? outlineData.accuracyNotes.unverifiedClaims.map(String)
      : fallbackPlan.accuracyNotes.unverifiedClaims,
    limitations: Array.isArray(outlineData?.accuracyNotes?.limitations)
      ? outlineData.accuracyNotes.limitations.map(String)
      : fallbackPlan.accuracyNotes.limitations,
  };

  let seoMetadata: CreatorSeoMetadata | undefined;
  if (p.seoEnabled && outlineData?.seoMetadata) {
    seoMetadata = {
      primaryKeyword: String(outlineData.seoMetadata.primaryKeyword || ''),
      secondaryKeywords: Array.isArray(outlineData.seoMetadata.secondaryKeywords)
        ? outlineData.seoMetadata.secondaryKeywords.map(String)
        : [],
      videoTitle: String(outlineData.seoMetadata.videoTitle || title),
      videoDescription: String(outlineData.seoMetadata.videoDescription || ''),
      hashtags: Array.isArray(outlineData.seoMetadata.hashtags)
        ? outlineData.seoMetadata.hashtags.map(String)
        : [],
      searchPhrases: Array.isArray(outlineData.seoMetadata.searchPhrases)
        ? outlineData.seoMetadata.searchPhrases.map(String)
        : [],
      keywordPlacementTips: Array.isArray(outlineData.seoMetadata.keywordPlacementTips)
        ? outlineData.seoMetadata.keywordPlacementTips.map(String)
        : [],
      trendDisclaimer: String(
        outlineData.seoMetadata.trendDisclaimer ||
          'Rekomendasi SEO disusun berdasarkan pengetahuan umum konten dan struktur pencarian, bukan data tren real-time.'
      ),
    };
  }

  // STAGE 3: SEQUENTIAL COHESIVE SCRIPT WRITING IN BATCHES (skipped if short-form combined path succeeded)
  const writtenSegmentsMap = new Map<number, CreatorScriptSegment>();
  if (shortCombinedSegments && shortCombinedSegments.length > 0) {
    for (const seg of shortCombinedSegments) {
      writtenSegmentsMap.set(seg.segmentNumber, seg);
    }
  } else {
    const batches = groupOutlineIntoWritingBatches(outline);
    const fullOutlinePreview = outline
      .map(
        (s) =>
          `${s.segmentNumber}. ${s.segmentName} (~${s.targetWords} kata): ${s.objective}`
      )
      .join('\n');

    let previousTailNarration = '';

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      throwIfAborted();
      const batch = batches[bIdx];
      const batchTargetWords = batch.reduce((sum, s) => sum + s.targetWords, 0);
      const batchSpecs = batch
        .map(
          (s) =>
            `- Segmen ${s.segmentNumber} "${s.segmentName}" [TARGET KETAT: ~${s.targetWords} kata narasi murni]\n` +
            `  Tujuan: ${s.objective}\n` +
            `  Poin & Contoh untuk Dikupas: ${s.keyIdeas.join('; ') || brief.topicAndCore.coreMessage}`
        )
        .join('\n');

      const batchPrompt = `Tulis bagian ${bIdx + 1} dari ${batches.length} untuk SATU skrip final utuh berjudul "${title}".
${params.regenerateNote ? `Arah penyegaran: ${params.regenerateNote}\n` : ''}
${batchContextSummary}

PETA ALUR LENGKAP SKRIP (untuk menjaga kohesi keseluruhan, JANGAN menulis segmen di luar batch ini):
${fullOutlinePreview}

${
  previousTailNarration
    ? `PENUTUP NARASI SEGMEN SEBELUMNYA (lanjutkan dengan transisi lisan yang halus, JANGAN mengulang kalimat ini):\n"""\n${previousTailNarration}\n"""\n`
    : 'INI ADALAH BAGIAN PEMBUKA SKRIP. Awali langsung dengan hook yang kuat dan relevan!'
}

SEGMEN YANG WAJIB DITULIS SEKARANG (Batch ${bIdx + 1}/${batches.length} — Total target batch ini: ~${batchTargetWords} kata narasi lisan):
${batchSpecs}

INSTRUKSI PENULISAN MENDALAM:
- Penuhi jumlah kata per segmen secara substantif: uraikan alasan, sebab-akibat, contoh konkret, dan implikasi praktis agar penonton benar-benar paham.
- Field "narration" HANYA berisi teks lisan siap baca di Teleprompter / Voice Over (TANPA tag [B-ROLL], [VISUAL], [SFX], atau judul segmen).
- Kembalikan JSON VALID:
{
  "segments": [
    {
      "segmentNumber": ${batch[0].segmentNumber},
      "segmentName": "${batch[0].segmentName}",
      "narration": "Teks narasi lisan panjang & mendalam sesuai targetWords segmen ini...",
      "visualNote": "${p.outputMode === 'narration_only' ? '' : 'Saran B-roll / framing kamera'}",
      "overlayText": "${p.includeOverlayText && p.outputMode !== 'narration_only' ? 'Teks layar singkat' : ''}",
      "audioNote": "${(p.includeSfx || p.includeBgm) && p.outputMode !== 'narration_only' ? 'Catatan audio/musik' : ''}",
      "expressionOrMovement": "${(p.includeExpressionCues || p.includeMovementCues) && p.outputMode !== 'narration_only' ? 'Catatan ekspresi/gestur' : ''}"
    }
  ]
}`;

      const rawBatch = await executeAi({
        systemInstruction: CREATOR_SCRIPT_WRITER_SYSTEM_PROMPT,
        prompt: batchPrompt,
        preferredModel: params.preferredModel,
        timeoutMs: 95000,
        maxOutputTokens: 8192,
        temperature: 0.7,
        thinkingLevel: 'MEDIUM',
        responseMimeType: 'application/json',
        signal: params.signal,
      });

      const parsedBatch = parseJsonObjectSafe(cleanJsonString(rawBatch));
      const parsedSegs: any[] = Array.isArray(parsedBatch?.segments) ? parsedBatch.segments : [];

      for (let i = 0; i < batch.length; i++) {
        const targetSeg = batch[i];
        const matched =
          parsedSegs.find((ps) => Number(ps?.segmentNumber) === targetSeg.segmentNumber) ||
          parsedSegs[i];
        const cleanSegNarration = stripCreatorNonSpokenMarkup(String(matched?.narration || ''));

        const segObj: CreatorScriptSegment = {
          segmentNumber: targetSeg.segmentNumber,
          segmentName: String(matched?.segmentName || targetSeg.segmentName).toUpperCase(),
          timeRange: '',
          narration: cleanSegNarration,
          visualNote: p.outputMode === 'narration_only' ? '' : String(matched?.visualNote || '').trim(),
          overlayText: p.outputMode === 'narration_only' ? '' : String(matched?.overlayText || '').trim(),
          audioNote: p.outputMode === 'narration_only' ? '' : String(matched?.audioNote || '').trim(),
          expressionOrMovement:
            p.outputMode === 'narration_only'
              ? ''
              : String(matched?.expressionOrMovement || '').trim(),
        };
        writtenSegmentsMap.set(targetSeg.segmentNumber, segObj);
      }

      const lastWrittenInBatch = batch
        .map((b) => writtenSegmentsMap.get(b.segmentNumber)?.narration || '')
        .filter(Boolean)
        .join(' ');
      const tailWords = lastWrittenInBatch.split(/\s+/).filter(Boolean);
      previousTailNarration = tailWords.slice(-140).join(' ');
    }
  }

  let segments: CreatorScriptSegment[] = outline.map(
    (o) =>
      writtenSegmentsMap.get(o.segmentNumber) || {
        segmentNumber: o.segmentNumber,
        segmentName: o.segmentName,
        timeRange: '',
        narration: '',
        visualNote: '',
        overlayText: '',
        audioNote: '',
      }
  );

  // STAGE 4 & 5: VALIDATION + TARGETED EXPANSION LOOP (up to 2 passes if below target)
  let expandedSegments = false;
  for (let pass = 0; pass < 2; pass++) {
    throwIfAborted();
    const currentNarration = segments
      .map((s) => stripCreatorNonSpokenMarkup(s.narration))
      .filter(Boolean)
      .join('\n\n');
    const preCheck = validateCreatorScriptOutput({
      title,
      narration: currentNarration,
      segments,
      outline,
      brief,
      wordTargets,
      expandedSegments,
    });

    if (
      preCheck.actualWords >= wordTargets.minWords &&
      preCheck.singleScriptVerified &&
      preCheck.hasOpeningHook &&
      preCheck.hasClosingPayoff
    ) {
      break;
    }

    const deficitWords = Math.max(0, wordTargets.estimatedWords - preCheck.actualWords);
    if (deficitWords < 25 && preCheck.singleScriptVerified) {
      break;
    }

    // Identify thinnest segments by ratio (actual / targetWords)
    const deficits = outline
      .map((o, idx) => {
        const segWords = countWords(segments[idx]?.narration || '');
        const shortfall = Math.max(0, o.targetWords - segWords);
        return {
          idx,
          outlineSeg: o,
          currentSeg: segments[idx],
          segWords,
          shortfall,
          ratio: o.targetWords > 0 ? segWords / o.targetWords : 1,
        };
      })
      .sort((a, b) => a.ratio - b.ratio || b.shortfall - a.shortfall)
      .slice(0, Math.min(4, segments.length));

    const expansionSpecs = deficits
      .map((d) => {
        const neededWords = Math.max(
          d.outlineSeg.targetWords,
          d.segWords + Math.ceil(deficitWords / Math.max(1, deficits.length))
        );
        return (
          `- Segmen ${d.outlineSeg.segmentNumber} "${d.outlineSeg.segmentName}":\n` +
          `  Panjang saat ini: ${d.segWords} kata -> TARGET BARU WAJIB: ~${neededWords} kata.\n` +
          `  Tujuan segmen: ${d.outlineSeg.objective}\n` +
          `  Teks saat ini (perdalam isinya tanpa mengulang kalimat yang sama):\n  """\n  ${d.currentSeg.narration || '(kosong - tulis lengkap)'}\n  """`
        );
      })
      .join('\n\n');

    const expandPrompt = `Skrip "${title}" saat ini baru berjumlah ${preCheck.actualWords} kata, sedangkan target durasi ${formatDurationLabel(
      wordTargets.targetDurationSeconds
    )} (${wordTargets.wpm} WPM) membutuhkan ~${wordTargets.estimatedWords} kata (minimal ${wordTargets.minWords} kata).

${!preCheck.singleScriptVerified ? 'PERINGATAN: Hilangkan seluruh pemecahan versi/variasi ganda; jadikan 1 narasi tunggal!\n' : ''}
Perdalam segmen-segmen di bawah ini agar substansinya jauh lebih kaya (tambahkan penjelasan sebab-akibat, studi kasus/contoh konkret, klarifikasi praktis, dan alur tutur lisan yang mengalir — DILARANG mengulang kata atau membuat basa-basi kosong):

${expansionSpecs}

Kembalikan JSON VALID:
{
  "segments": [
    {
      "segmentNumber": 1,
      "narration": "Versi narasi segmen yang sudah diperdalam secara penuh dan bersih tanpa tag visual..."
    }
  ]
}`;

    try {
      const rawExpanded = await executeAi({
        systemInstruction: CREATOR_EXPANSION_SYSTEM_PROMPT,
        prompt: expandPrompt,
        preferredModel: params.preferredModel,
        timeoutMs: 85000,
        maxOutputTokens: 8192,
        temperature: 0.65,
        thinkingLevel: 'MEDIUM',
        responseMimeType: 'application/json',
        signal: params.signal,
      });
      const parsedExpanded = parseJsonObjectSafe(cleanJsonString(rawExpanded));
      const expSegs: any[] = Array.isArray(parsedExpanded?.segments)
        ? parsedExpanded.segments
        : [];
      if (expSegs.length > 0) {
        let changed = false;
        for (const es of expSegs) {
          const num = Number(es?.segmentNumber);
          const idx = segments.findIndex((s) => s.segmentNumber === num);
          const nextText = stripCreatorNonSpokenMarkup(String(es?.narration || ''));
          if (idx >= 0 && countWords(nextText) > countWords(segments[idx].narration)) {
            segments[idx] = { ...segments[idx], narration: nextText };
            changed = true;
          }
        }
        if (changed) {
          expandedSegments = true;
        } else {
          break;
        }
      } else {
        break;
      }
    } catch (err) {
      throwIfAborted();
      if (isFatalCreatorPipelineError(err)) {
        throw err;
      }
      break;
    }
  }

  // Compute cumulative accurate time ranges for every segment
  let cursorSec = 0;
  segments = segments.map((seg) => {
    const wc = countWords(stripCreatorNonSpokenMarkup(seg.narration));
    const segDur = Math.max(3, Math.round((wc / Math.max(1, wordTargets.wpm)) * 60));
    const start = cursorSec;
    const end = cursorSec + segDur;
    cursorSec = end;
    return {
      ...seg,
      narration: stripCreatorNonSpokenMarkup(seg.narration),
      timeRange: formatTimeRangeForCumulative(start, end),
    };
  });

  const combinedNarration = segments
    .map((s) => s.narration)
    .filter(Boolean)
    .join('\n\n');

  if (!combinedNarration.trim()) {
    throw new Error('Mesin Konten Kreator tidak menghasilkan narasi yang valid. Silakan coba lagi.');
  }

  const validation = validateCreatorScriptOutput({
    title,
    narration: combinedNarration,
    segments,
    outline,
    brief,
    wordTargets,
    expandedSegments,
  });

  return {
    id: createCreatorId('cscript'),
    engineId: CREATOR_ENGINE_ID,
    versionNumber: params.versionNumber,
    title,
    narration: combinedNarration,
    segments,
    outline,
    validation,
    targetDurationSeconds: wordTargets.targetDurationSeconds,
    targetWpm: wordTargets.wpm,
    targetWords: wordTargets.estimatedWords,
    cta,
    references,
    accuracyNotes,
    seoMetadata,
    outputMode: p.outputMode,
    wordCount: validation.actualWords,
    estimatedDurationSeconds: validation.estimatedDurationSeconds,
    createdAt: Date.now(),
  };
}

/**
 * Refines an existing CreatorScriptVersion while preserving single-script cohesion,
 * target duration/WPM metrics, and pure spoken narration.
 */
export async function runCreatorScriptRefinePipeline(
  executeAi: CreatorAiExecutor,
  params: {
    version: CreatorScriptVersion;
    brief: CreatorBrief;
    settings: CreatorScriptSettings;
    instruction: string;
    preferredModel?: string;
    signal?: AbortSignal;
  }
): Promise<CreatorScriptVersion> {
  const wordTargets = calculateCreatorWordTargets(params.settings.foundation);
  const prompt = `Revisi SATU skrip final konten kreator berikut sesuai instruksi: "${params.instruction}".
Jaga fakta dari brief ("${params.brief.topicAndCore.mainTopic}"${
    params.brief.topicAndCore.contentGoal
      ? `, Tujuan konten: "${params.brief.topicAndCore.contentGoal}"`
      : ''
  }), pertahankan keutuhan 1 skrip final (BUKAN multi-variasi), pertahankan panjang narasi mendekati target ${wordTargets.estimatedWords} kata (${formatDurationLabel(
    wordTargets.targetDurationSeconds
  )}, ${wordTargets.wpm} WPM), dan pastikan field "narration" 100% bahasa lisan bersih tanpa tag visual.

SKRIP SAAT INI:
Judul: ${params.version.title}
Segmen:
${JSON.stringify(params.version.segments)}

Kembalikan JSON VALID:
{
  "title": "...",
  "segments": [
    {
      "segmentNumber": 1,
      "segmentName": "...",
      "narration": "narasi bersih siap teleprompter",
      "visualNote": "...",
      "overlayText": "...",
      "audioNote": "..."
    }
  ],
  "cta": "..."
}`;

  const raw = await executeAi({
    systemInstruction: CREATOR_REFINE_SYSTEM_PROMPT,
    prompt,
    preferredModel: params.preferredModel,
    timeoutMs: 85000,
    maxOutputTokens: 8192,
    temperature: 0.65,
    thinkingLevel: 'LOW',
    responseMimeType: 'application/json',
    signal: params.signal,
  });

  const parsed = parseJsonObjectSafe(cleanJsonString(raw));
  if (!parsed || Object.keys(parsed).length === 0) {
    throw new Error('Gagal menyempurnakan skrip konten kreator.');
  }

  let cursorSec = 0;
  const nextSegments: CreatorScriptSegment[] = (
    Array.isArray(parsed.segments) && parsed.segments.length > 0
      ? parsed.segments
      : params.version.segments
  ).map((seg: any, idx: number) => {
    const cleanNarr = stripCreatorNonSpokenMarkup(String(seg?.narration || ''));
    const wc = countWords(cleanNarr);
    const dur = Math.max(3, Math.round((wc / Math.max(1, wordTargets.wpm)) * 60));
    const start = cursorSec;
    const end = cursorSec + dur;
    cursorSec = end;
    return {
      segmentNumber: Number(seg?.segmentNumber) || idx + 1,
      segmentName: String(seg?.segmentName || `SEGMEN ${idx + 1}`).toUpperCase(),
      timeRange: formatTimeRangeForCumulative(start, end),
      narration: cleanNarr,
      visualNote: String(seg?.visualNote || params.version.segments[idx]?.visualNote || '').trim(),
      overlayText: String(seg?.overlayText || params.version.segments[idx]?.overlayText || '').trim(),
      audioNote: String(seg?.audioNote || params.version.segments[idx]?.audioNote || '').trim(),
    };
  });

  const nextNarration = nextSegments
    .map((s) => s.narration)
    .filter(Boolean)
    .join('\n\n');
  const nextTitle = String(parsed.title || params.version.title).trim();

  const validation = validateCreatorScriptOutput({
    title: nextTitle,
    narration: nextNarration,
    segments: nextSegments,
    outline: params.version.outline,
    brief: params.brief,
    wordTargets,
    expandedSegments: params.version.validation?.expandedSegments,
  });

  return {
    ...params.version,
    engineId: CREATOR_ENGINE_ID,
    title: nextTitle,
    segments: nextSegments,
    narration: nextNarration,
    cta: String(parsed.cta || params.version.cta || '').trim(),
    targetDurationSeconds: wordTargets.targetDurationSeconds,
    targetWpm: wordTargets.wpm,
    targetWords: wordTargets.estimatedWords,
    wordCount: validation.actualWords,
    estimatedDurationSeconds: validation.estimatedDurationSeconds,
    validation,
  };
}
