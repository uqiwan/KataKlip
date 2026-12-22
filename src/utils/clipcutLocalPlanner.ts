/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LocalLedgerRecord, LocalVideoRecord } from '../services/clipcutLocalDb';
import {
  hashInputRencanaLokal,
  normalisasiKeadaanVisionLokal,
  normalisasiLabelBuktiVisualLokal,
  stempelVersiRencanaLokal,
} from '../services/clipcutLocalDb';
import {
  assignCameraMotionToSlots,
  computeSlotColorContinuityAdjustments,
} from '../../shared/clipcutCameraMotion';
import {
  deriveSegmentSubtype,
  detectOverlayTruncation,
  evaluateDurationAlignment,
  evaluatePanduanVisualPreflight,
  extractAudioVibeFromNotes,
  type BlueprintSyncAudit,
  type PreflightMediaClip,
} from '../../shared/clipcutBlueprintSync';
import type {
  AffiliateStoryPillar,
  AlignSrtCue,
  AssetBucket,
  AutoPairPlanItem,
  AutoPairPreview,
  BgmMood,
  CampaignConfig,
  CampaignSummary,
  EmotionMood,
  FootageMode,
  ForcedFootageBucket,
  GagaswaraScriptBlueprint,
  KandidatItem,
  KataKunciSlot,
  MediaRole,
  NarrativeGenre,
  OverlayInfo,
  Rencana,
  SlotRencana,
  SmartClassifiedItem,
  TransitionHint,
  ValidasiResult,
  VideoUnitStatus,
  VideoUnitSummary,
  VisualContrastRole,
} from '../types/clipcut';
import {
  type AudioSpeechAnalysis,
  computeBlobSha256,
  computeLocalWindowProsody,
} from './clipcutLocalMedia';
import {
  assignVisualHoldGroups,
  buildAcousticWordTimings,
  buildEditingTelemetry,
  classifyAffiliateStoryPillar,
  classifyClauseIllustration,
  computeDynamicPacingBudget,
  computeIllustrationContradictionPenalty,
  evaluateDualFootageRequirements,
  expandSharedSemanticTokens,
  findBestNaturalCutPoint,
  isDanglingTailWord,
  splitIntoVisualIdeaSentences,
} from './clipcutProEditorRules';
import { inferRecommendedFootageMode } from './clipcutAdapter';
import { allocateFootage, type FootageCategory } from '../../shared/clipcutFootageAllocator';
import {
  adaJedaNapasDiBatas,
  pecahSlotPerJedaDanInformasi,
} from '../../shared/clipcutBreathSlots';
import { recomputeSlotTimings } from './clipcutTimelineHelpers';
import { bangunSlotMesinBaruLokal } from './clipcutPerencanaBaruLokal';
import { normalisasiMesinPerencana } from '../../shared/clipcutPerencanaBaruAdapter';
import {
  auditAndAutoFixLocalRencana,
  classifyNarrativeRoleDetailed,
  pickBestMomentOffsetForClip,
  realignCuesToSpeechIntervals,
} from './clipcutQualityAudit';
import {
  applyContinuityToAlignmentAudit,
  buildFourAnchorsAuditSummary,
  buildSlotAlignmentAudit,
  buildSlotSemanticContract,
  buildSuggestedShotForAnchor,
  buildSuggestedShotForContract,
  computeContinuityScore,
  evaluateCoverageQc,
  computeAlignedSlotClipOffset,
  CURRENT_EDITORIAL_VISION_VERSION,
  evaluateContractVisualMatch,
  evaluateNarrationVisualModalityMatch,
  evaluatePillarVisualAlignment,
  evaluateTrueFootageShortage,
  evaluateVisualMomentUsability,
  extractFeedbackKeywords,
  extractVocalStressTimeFromTextAndTimings,
  resolveFourAnchorType,
  resolvePreferredUnitFocus,
  runUnifiedEditorialBeamSearch,
  scoreCandidateWithManualFeedback,
  snapCutTimeToBgmBeats,
  type CoverageQcCandidateInput,
  type CoverageQcSlotInput,
  type FourAnchorType,
  type ManualSwapFeedbackRule,
  type SlotAlignmentAudit,
  type UnifiedBeamCandidate,
  type UnifiedBeamSlotMeta,
  type VisualRequirementContract,
} from '../../shared/clipcutEditorialBrain';
import { computeSwapBias } from '../../shared/swapLearning';
import { judgeClauseVisual } from '../../shared/clipcutSceneStructure';
import {
  klasifikasiMaksudKlausa,
  skorBuktiAdegan,
  fiturBuktiDariMetadata,
  saranShotUntukKlausa,
} from '../../shared/clipcutHumanEdit';
import { loadSwapLearningState } from '../services/swapLearningStore';
import {
  bentukJendelaUnboxingMikro,
  cekKesinambunganKemasan,
  ekstrakMerekDisebut,
  isSlotPengenalanProduk,
  klasifikasiKeadaanProduk,
  nilaiJendelaRevealUtama,
  nilaiKontrakPeranPengenalan,
  nilaiPengenalanProduk,
  revealAwalAktif,
  saranShotPengenalanProduk,
  tandaiPeranPengenalanSlot,
  type MetadataKeadaanProduk,
  type NilaiPengenalanProduk,
  type PeranPengenalanSlot,
} from '../../shared/clipcutProductIntro';
import {
  antiUlangAktif,
  auditJendelaFinal,
  bentrokDenganTerpakai,
  bentukKekuranganAdeganUnik,
  cariJendelaBebas,
  hitungFlagPakaiUlang,
  pesanKekuranganAdeganUnik,
  tegakkanAntiUlang,
  type JendelaSumber,
  type KekuranganAdeganUnik,
} from '../../shared/clipcutAntiUlangAdegan';
import {
  ekstrakKataKunci,
  labelBuktiDariMetadata,
  nilaiKandidatBuktiKataKunci,
  normalisasiSegmenKataKunci,
  pecahSubSlotKataKunci,
  pilihKataKunciUtama,
  type KataKunciTerdeteksi,
  type LabelBuktiAdegan,
  type StatusBuktiKataKunci,
} from '../../shared/clipcutKataKunci';

const MANUAL_FEEDBACK_STORAGE_KEY = 'clipcut_manual_feedback_v1';

export function loadLocalManualSwapFeedback(): ManualSwapFeedbackRule[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(MANUAL_FEEDBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordLocalManualSwapFeedback(input: {
  proyek_key?: string;
  peran_alur?: string | null;
  clause_text?: string | null;
  rejected_video_id?: number | null;
  rejected_video_file?: string | null;
  rejected_event_label?: string | null;
  preferred_video_id?: number | null;
  preferred_video_file?: string | null;
  preferred_tags?: string[];
  preferred_shot_type?: string | null;
}): void {
  if (typeof localStorage === 'undefined') return;
  const kws = extractFeedbackKeywords(input.clause_text);
  if (kws.length === 0 && !input.peran_alur) return;
  const existing = loadLocalManualSwapFeedback();
  const nextRule: ManualSwapFeedbackRule = {
    id: `mfb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    proyek_key: input.proyek_key,
    created_at: new Date().toISOString(),
    peran_alur: input.peran_alur || null,
    clause_keywords: kws,
    rejected_video_id: input.rejected_video_id ?? undefined,
    rejected_video_file: input.rejected_video_file ?? undefined,
    rejected_event_label: input.rejected_event_label ?? undefined,
    preferred_video_id: input.preferred_video_id ?? undefined,
    preferred_video_file: input.preferred_video_file ?? undefined,
    preferred_tags: Array.isArray(input.preferred_tags) ? input.preferred_tags.slice(0, 8) : undefined,
    preferred_shot_type: input.preferred_shot_type ?? null,
    weight: 1.0,
  };
  try {
    localStorage.setItem(MANUAL_FEEDBACK_STORAGE_KEY, JSON.stringify([...existing, nextRule].slice(-60)));
  } catch {
    // ignore storage quota errors
  }
}

export function slugAman(str: string, fallback = 'item'): string {
  const cleaned = String(str || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  return cleaned || fallback;
}

export function formatScriptCode(order: number): string {
  const n = Math.max(1, Math.floor(Number(order) || 1));
  return `S${String(n).padStart(2, '0')}`;
}

export function stripExtension(filename: string): string {
  return String(filename || '').replace(/\.[^.]+$/, '');
}

export function parseSrtTimestampSec(ts: string): number {
  const m = String(ts || '').trim().match(/^(\d+):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return 0;
  const h = Number(m[1]) || 0;
  const min = Number(m[2]) || 0;
  const s = Number(m[3]) || 0;
  const ms = Number(m[4].padEnd(3, '0')) || 0;
  return h * 3600 + min * 60 + s + ms / 1000;
}

export function parseSrtCues(srtText?: string | null): AlignSrtCue[] {
  if (!srtText || !srtText.trim()) return [];
  const blocks = srtText.replace(/\r\n/g, '\n').trim().split(/\n\s*\n+/);
  const cues: AlignSrtCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx < 0) continue;
    const [rawStart, rawEnd] = lines[timeLineIdx].split('-->').map((s) => s.trim());
    const start = parseSrtTimestampSec(rawStart);
    const end = Math.max(start + 0.15, parseSrtTimestampSec(rawEnd));
    const text = lines.slice(timeLineIdx + 1).join(' ').trim();
    if (!text) continue;
    cues.push({
      index: cues.length + 1,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      text,
    });
  }
  return cues;
}

export function classifyBgmMoodLocal(filename: string): BgmMood {
  const lower = filename.toLowerCase();
  if (/energi|upbeat|promo|flash|beat|fast|hype|happy/.test(lower)) return 'enerjik';
  if (/estetik|aesthetic|lofi|piano|dream|luxury|soft|minimal/.test(lower)) return 'estetik';
  return 'santai';
}

export function summarizeLocalCampaign(
  campaign: CampaignConfig,
  ledger: LocalLedgerRecord[],
  videos: LocalVideoRecord[]
): CampaignSummary {
  const isAvailableFootage = (e: LocalLedgerRecord) =>
    e.status === 'available' || (!campaign.larang_pakai_ulang_ketat && e.status !== 'consumed');

  const voAvail = ledger.filter((e) => e.bucket === 'vo' && e.status === 'available');
  const detailAvail = ledger.filter((e) => e.bucket === 'detail' && isAvailableFootage(e));
  const demoAvail = ledger.filter((e) => e.bucket === 'demo' && isAvailableFootage(e));
  const umumAvail = ledger.filter((e) => e.bucket === 'umum' && isAvailableFootage(e));
  const hybridAvail = ledger.filter(
    (e) =>
      (e.bucket === 'detail' || e.bucket === 'demo' || e.bucket === 'umum') &&
      e.media_role === 'hybrid' &&
      isAvailableFootage(e)
  );
  const bgmAvail = ledger.filter((e) => e.bucket === 'bgm');
  const consumedCount = ledger.filter((e) => e.status === 'consumed').length;

  const sumDur = (arr: LocalLedgerRecord[]) =>
    Number(arr.reduce((acc, x) => acc + Math.max(0, Number(x.durasi || 0)), 0).toFixed(2));

  const countStatus = (st: VideoUnitStatus) => videos.filter((v) => v.status === st).length;

  return {
    ...campaign,
    stok: {
      vo_tersedia: voAvail.length,
      detail_tersedia: detailAvail.length,
      demo_tersedia: demoAvail.length,
      umum_tersedia: umumAvail.length,
      hybrid_tersedia: hybridAvail.length,
      bgm_tersedia: bgmAvail.length,
      total_terpakai: consumedCount,
      durasi_detail_tersedia: sumDur(detailAvail),
      durasi_demo_tersedia: sumDur(demoAvail),
      durasi_umum_tersedia: sumDur(umumAvail),
    },
    progres: {
      total_video: videos.length,
      selesai: countStatus('selesai'),
      siap_ekspor: countStatus('siap_ekspor'),
      draft: countStatus('draft_timeline'),
      siap_proses: countStatus('siap_proses'),
      menunggu_bahan: countStatus('menunggu_bahan'),
      perlu_perhatian: countStatus('perlu_perhatian') + countStatus('perlu_ekspor_ulang'),
    },
  };
}

export function buildLocalAutoPairPreview(
  campaign: CampaignConfig,
  ledger: LocalLedgerRecord[],
  videos: LocalVideoRecord[],
  params?: {
    min_detail?: number;
    min_demo?: number;
    rasio_durasi_min?: number;
    wajib_detail_dan_demo?: boolean;
    maks_video?: number | null;
    footage_mode?: FootageMode;
  }
): AutoPairPreview {
  const modeUsed: FootageMode =
    params?.footage_mode ||
    campaign.footage_mode ||
    inferRecommendedFootageMode([campaign.nama_produk, campaign.preset, campaign.title].join(' '));

  const existingByVoId = new Map<string, LocalVideoRecord>();
  for (const v of videos) {
    if (v.vo_entry_id) existingByVoId.set(v.vo_entry_id, v);
  }

  // Only pair VOs that either have no video unit yet or whose video unit has no footage yet
  const voPool = ledger.filter((e) => {
    if (e.bucket !== 'vo' || e.status === 'consumed') return false;
    const existing = existingByVoId.get(e.id);
    if (!existing) return true;
    return (
      existing.detail_files.length === 0 &&
      existing.demo_files.length === 0 &&
      existing.umum_files.length === 0
    );
  });

  const detailPool = ledger.filter((e) => e.bucket === 'detail' && e.status === 'available');
  const demoPool = ledger.filter((e) => e.bucket === 'demo' && e.status === 'available');
  const umumPool = ledger.filter((e) => e.bucket === 'umum' && e.status === 'available');
  const allFootage = [...demoPool, ...detailPool, ...umumPool];

  const siapDibuat: AutoPairPlanItem[] = [];
  const sisaVoKurang: AutoPairPreview['sisa_vo_kurang'] = [];

  if (allFootage.length === 0) {
    for (const vo of voPool) {
      const targetDur = Math.max(4, Number(vo.durasi || 15));
      sisaVoKurang.push({
        vo,
        alasan: 'Tambahkan minimal 1 klip video (.mp4/.mov) ke Bank Bahan.',
        kurang_detail: 1,
        kurang_demo: modeUsed === 'multi_demo_detail' ? 1 : 0,
        kurang_footage: 1,
        kurang_durasi_detik: targetDur,
      });
    }
    return {
      footage_mode: modeUsed,
      siap_dibuat: [],
      sisa_vo_kurang: sisaVoKurang,
      ringkasan: {
        vo_tersedia: voPool.length,
        footage_tersedia: 0,
        akan_dibuat: 0,
        vo_menunggu_bahan: voPool.length,
        butuh_detail_tambahan: voPool.length,
        butuh_demo_tambahan: modeUsed === 'multi_demo_detail' ? voPool.length : 0,
        butuh_footage_tambahan: voPool.length,
        butuh_durasi_tambahan: Number(
          voPool.reduce((acc, v) => acc + Math.max(4, Number(v.durasi || 15)), 0).toFixed(1)
        ),
        detail_tersedia: 0,
        demo_tersedia: 0,
        umum_tersedia: 0,
        hybrid_tersedia: 0,
        unique_videos_available: 0,
      },
      dual_footage_warnings: [],
      dual_footage_valid: true,
      preflight_gate: {
        status: voPool.length > 0 ? 'blocked' : 'ready',
        can_proceed: false,
        blocking_issues:
          voPool.length > 0
            ? [
                modeUsed === 'multi_demo_detail'
                  ? 'Mode 2 kategori footage wajib memiliki minimal 1 klip Demo dan 1 klip Detail.'
                  : 'Tambahkan minimal 1 klip video (.mp4/.mov) ke Bank Bahan.',
              ]
            : [],
        warnings: [],
        recommended_actions:
          voPool.length > 0
            ? modeUsed === 'multi_demo_detail'
              ? ['upload_demo', 'upload_detail', 'switch_single_per_video']
              : ['upload_footage']
            : [],
      },
    };
  }

  const isLedgerUsable = (e: LocalLedgerRecord): boolean => {
    const anyE = e as any;
    if (anyE.manual_usable_override === true) return true;
    if (e.usable === false) return false;
    if (typeof anyE.black_ratio === 'number' && anyE.black_ratio >= 0.72) return false;
    const hasCrispDetailTexture =
      (typeof anyE.macro_detail_quality === 'number' && anyE.macro_detail_quality >= 0.35) ||
      (typeof anyE.sharpness_center === 'number' && anyE.sharpness_center >= 0.22) ||
      (typeof anyE.edge_density === 'number' && anyE.edge_density >= 0.08) ||
      (e.bucket === 'detail' &&
        typeof anyE.sharpness_score === 'number' &&
        anyE.sharpness_score >= 0.16);
    if (
      typeof anyE.freeze_ratio === 'number' &&
      anyE.freeze_ratio >= 0.92 &&
      !hasCrispDetailTexture
    ) {
      return false;
    }
    if (
      typeof anyE.sharpness_score === 'number' &&
      anyE.sharpness_score < 0.08 &&
      !hasCrispDetailTexture
    ) {
      return false;
    }
    return true;
  };
  const usableDetailPool = detailPool.filter(isLedgerUsable);
  const usableDemoPool = demoPool.filter(isLedgerUsable);
  const usableUmumPool = umumPool.filter(isLedgerUsable);
  const hasHybridAvail = usableUmumPool.some((e) => e.media_role === 'hybrid');
  const allowPreflightOverride = Boolean((params as any)?.allow_preflight_override);
  const wajibKeduanya =
    modeUsed === 'multi_demo_detail' &&
    !hasHybridAvail &&
    !allowPreflightOverride &&
    params?.wajib_detail_dan_demo !== false;
  const strictUniquePerScript =
    campaign.pairing_policy === 'strict_unique' ||
    (campaign.pairing_policy === undefined && campaign.larang_pakai_ulang_ketat === true);

  const maxVideos =
    typeof params?.maks_video === 'number' && params.maks_video > 0
      ? Math.min(voPool.length, params.maks_video)
      : voPool.length;

  // Gelombang 4: alokasi terkunci per skrip. Satu video hanya memakai sumber
  // seragam miliknya; footage tidak pernah dipakai ulang antar-video dan
  // kekurangan dilaporkan apa adanya (tidak ada share_pool/modulo lagi).
  const allowPartial = Boolean((params as any)?.allow_partial);
  const kategoriFootage: FootageCategory =
    modeUsed === 'multi_demo_detail' && (usableDetailPool.length > 0 || usableDemoPool.length > 0)
      ? 'paired_near_far'
      : 'single_source';
  const usableAll = [...usableDetailPool, ...usableDemoPool, ...usableUmumPool];
  const entryById = new Map(usableAll.map((e) => [e.id, e]));
  const semanticOfEntry = (e: LocalLedgerRecord): string =>
    [
      (e as any).visual_summary,
      (e as any).content_category,
      ...(((e as any).visible_actions as string[] | undefined) || []),
      ...(((e as any).visible_objects as string[] | undefined) || []),
      ...(((e as any).fit_roles as string[] | undefined) || []),
    ]
      .filter(Boolean)
      .join(' ');
  const merekKampanye = merekDisebutLokal(
    campaign.nama_produk || campaign.title,
    null,
    extractBrandProperTokens(campaign.nama_produk || campaign.title)
  );
  const allocation = allocateFootage({
    category: kategoriFootage,
    scripts: voPool.map((vo) => ({
      id: vo.id,
      semanticText: [vo.filename, vo.script_file, campaign.nama_produk].filter(Boolean).join(' '),
      targetDurationSec: Math.max(4, Number(vo.durasi || 15)),
      // Cadangan shot perkenalan per video (Gelombang 8).
      merekDisebut: merekKampanye,
      butuhPengenalanProduk: true,
    })),
    sources: usableAll.map((e) => ({
      id: e.id,
      filename: e.filename,
      bucket: e.bucket,
      mediaRole: e.media_role,
      distanceRole: (e as any).distance_role,
      pairId: (e as any).pair_id,
      sourceGroupId: (e as any).source_group_id,
      durationSec: Number(e.durasi || 0) || undefined,
      semanticText: semanticOfEntry(e),
      keadaan_produk: (e as any).keadaan_produk ?? (e as any).product_state,
      is_unboxing_reveal: e.is_unboxing_reveal,
      is_packaging_hero: e.is_packaging_hero,
      is_product_in_use: (e as any).is_product_in_use,
      content_category: e.content_category,
      visible_text_ocr: e.visible_text_ocr,
      brand_visibility_score: e.brand_visibility_score,
      visual_summary: e.visual_summary,
      visualEvents: (e.visual_events || []).map((ev) =>
        metaKeadaanLokal(e, ev)
      ),
    })),
  });
  let sharedReuseCount = 0;
  let needDetailTotal = 0;
  let needDemoTotal = 0;
  const planByVoId = new Map(allocation.plans.map((pl) => [pl.scriptId, pl]));
  for (let i = 0; i < maxVideos; i++) {
    const vo = voPool[i];
    const targetDur = Math.max(4, Number(vo.durasi || 15));
    const existing = existingByVoId.get(vo.id);
    const plan = planByVoId.get(vo.id);
    if (!plan) {
      const kurangDetail = kategoriFootage === 'paired_near_far' ? 1 : 0;
      const kurangDemo = kategoriFootage === 'paired_near_far' ? 1 : 0;
      needDetailTotal += kurangDetail;
      needDemoTotal += kurangDemo;
      sisaVoKurang.push({
        vo,
        alasan:
          allocation.shortage?.message ||
          'Footage unik tidak cukup; footage tidak dipakai ulang antar-video.',
        kurang_detail: kurangDetail,
        kurang_demo: kurangDemo,
        kurang_footage: kategoriFootage === 'paired_near_far' ? 2 : 1,
        kurang_durasi_detik: targetDur,
      });
      continue;
    }
    const pick = (ids: string[]) =>
      ids.map((id) => entryById.get(id)).filter((e): e is LocalLedgerRecord => Boolean(e));
    const chosenDetail = pick(plan.nearIds);
    const chosenDemo = pick(plan.farIds);
    const chosenUmum = pick(plan.singleIds);
    const totalFootageDur = [...chosenDetail, ...chosenDemo, ...chosenUmum].reduce(
      (acc, f) => acc + Math.max(1, Number(f.durasi || 4)),
      0
    );
    siapDibuat.push({
      vo,
      skrip_file: vo.script_file || null,
      detail: chosenDetail,
      demo: chosenDemo,
      umum: chosenUmum,
      total_durasi_footage: Number(totalFootageDur.toFixed(2)),
      target_durasi: Number(targetDur.toFixed(2)),
      mode_used: modeUsed,
      pairing_strategy: plan.kind === 'pair' ? 'balanced_demo_detail' : 'single_shot',
      shared_entry_ids: undefined,
      segment_slice_index: undefined,
      segment_slice_total: undefined,
      virtual_punch_in_detail: false,
      existing_video_id: existing?.id,
      existing_video_title: existing?.title,
      note:
        [
          plan.productIntroStatus === 'belum_ada_shot'
            ? `Belum ada shot unboxing/merek untuk slot pengenalan produk video ini. ${saranShotPengenalanProduk(merekKampanye)}`
            : null,
          allocation.warnings.filter(
            (w) => !w.includes('belum ada shot unboxing/merek')
          ).length > 0
            ? allocation.warnings
                .filter((w) => !w.includes('belum ada shot unboxing/merek'))
                .join(' ')
            : null,
        ]
          .filter(Boolean)
          .join(' ') || undefined,
    } as AutoPairPlanItem);
  }
  void allowPartial;

  // Compute exact per-entry usage across all plans so only truly shared clips are marked.
  const entryUseCount = new Map<string, number>();
  for (const it of siapDibuat) {
    const uniqueIds = new Set([...it.detail, ...it.demo, ...it.umum].map((e) => e.id));
    for (const id of uniqueIds) {
      entryUseCount.set(id, (entryUseCount.get(id) || 0) + 1);
    }
  }
  sharedReuseCount = 0;
  for (const it of siapDibuat) {
    const sharedIds = Array.from(
      new Set([...it.detail, ...it.demo, ...it.umum].map((e) => e.id))
    ).filter((id) => (entryUseCount.get(id) || 0) >= 2);
    if (sharedIds.length > 0) {
      it.shared_entry_ids = sharedIds;
      sharedReuseCount++;
    }
  }

  const hasPendingPairingTarget = maxVideos > 0;
  const dualRequiredCheck =
    hasPendingPairingTarget && modeUsed === 'multi_demo_detail' && !hasHybridAvail;
  const dualCheck = evaluateDualFootageRequirements({
    dualFootageRequired: dualRequiredCheck,
    sources: [...demoPool, ...detailPool].map((e) => ({
      id: e.id,
      nama: e.filename,
      role: e.bucket,
      usable: isLedgerUsable(e),
    })),
    slots: siapDibuat.flatMap((it, idx) => [
      ...it.demo.map((d) => ({ indeks: idx * 2, video_id: d.id, kategori_media: 'demo', durasi: Number(d.durasi || 4) })),
      ...it.detail.map((d) => ({ indeks: idx * 2 + 1, video_id: d.id, kategori_media: 'detail', durasi: Number(d.durasi || 4) })),
    ]),
  });

  const recommendedActions: NonNullable<AutoPairPreview['preflight_gate']>['recommended_actions'] = [];
  if (dualRequiredCheck && demoPool.length === 0) recommendedActions.push('upload_demo');
  if (dualRequiredCheck && detailPool.length === 0) recommendedActions.push('upload_detail');
  if (
    dualRequiredCheck &&
    ((demoPool.length > 0 && usableDemoPool.length === 0) ||
      (detailPool.length > 0 && usableDetailPool.length === 0))
  ) {
    recommendedActions.push('replace_blurry_clips');
  }
  if (dualRequiredCheck && (!dualCheck.valid || sisaVoKurang.some((s) => s.kurang_detail > 0 || s.kurang_demo > 0))) {
    recommendedActions.push('switch_single_per_video');
  }

  const usableSingleTotal = usableUmumPool.length + usableDetailPool.length + usableDemoPool.length;
  const quotaBlockingReasons: string[] = [];
  if (maxVideos > 0 && !allowPreflightOverride) {
    if (modeUsed === 'single_per_video') {
      if (usableSingleTotal < maxVideos) {
        const missingSingle = maxVideos - usableSingleTotal;
        quotaBlockingReasons.push(
          `Mode 1 Klip/Video butuh minimal ${maxVideos} footage untuk ${maxVideos} skrip (baru tersedia ${usableSingleTotal}, kurang ${missingSingle} footage).`
        );
        recommendedActions.push('upload_footage');
      }
    } else if (dualRequiredCheck) {
      if (usableDemoPool.length < maxVideos) {
        const missingDemo = maxVideos - usableDemoPool.length;
        quotaBlockingReasons.push(
          `Kurang ${missingDemo} Klip Demo untuk ${maxVideos} skrip (tersedia ${usableDemoPool.length}/${maxVideos}).`
        );
        recommendedActions.push('upload_demo');
      }
      if (usableDetailPool.length < maxVideos) {
        const missingDetail = maxVideos - usableDetailPool.length;
        quotaBlockingReasons.push(
          `Kurang ${missingDetail} Klip Detail untuk ${maxVideos} skrip (tersedia ${usableDetailPool.length}/${maxVideos}).`
        );
        recommendedActions.push('upload_detail');
      }
    } else if (usableSingleTotal < maxVideos) {
      const missingAny = maxVideos - usableSingleTotal;
      quotaBlockingReasons.push(
        `Dibutuhkan minimal ${maxVideos} footage untuk ${maxVideos} skrip (baru tersedia ${usableSingleTotal}, kurang ${missingAny} footage).`
      );
      recommendedActions.push('upload_footage');
    }
  }

  const gateBlocked =
    (sisaVoKurang.length > 0 && !Boolean((params as any)?.allow_partial)) ||
    quotaBlockingReasons.length > 0 ||
    (dualRequiredCheck &&
      !allowPreflightOverride &&
      (usableDemoPool.length === 0 || usableDetailPool.length === 0));

  return {
    footage_mode: modeUsed,
    siap_dibuat: siapDibuat,
    sisa_vo_kurang: sisaVoKurang,
    ringkasan: {
      vo_tersedia: voPool.length,
      footage_tersedia: allFootage.length,
      akan_dibuat: siapDibuat.length,
      vo_menunggu_bahan: sisaVoKurang.length,
      required_scripts: maxVideos,
      butuh_detail_tambahan: needDetailTotal,
      butuh_demo_tambahan: needDemoTotal,
      butuh_footage_tambahan: needDetailTotal + needDemoTotal,
      butuh_durasi_tambahan: 0,
      detail_tersedia: usableDetailPool.length,
      demo_tersedia: usableDemoPool.length,
      umum_tersedia: umumPool.length,
      hybrid_tersedia: allFootage.filter((e) => e.media_role === 'hybrid').length,
      unique_videos_available: usableSingleTotal,
      shared_reuse_count: sharedReuseCount,
      virtual_punch_in_count: 0,
    },
    dual_footage_warnings: dualCheck.warnings,
    dual_footage_valid: dualCheck.valid,
    preflight_gate: {
      status: gateBlocked
        ? 'blocked'
        : !dualCheck.valid || sisaVoKurang.length > 0 || dualCheck.warnings.length > 0
          ? 'warning'
          : 'ready',
      can_proceed: !gateBlocked && siapDibuat.length > 0,
      blocking_issues: gateBlocked
        ? Array.from(new Set([...quotaBlockingReasons, ...dualCheck.blocking_reasons]))
        : [],
      warnings: dualCheck.warnings,
      recommended_actions: Array.from(new Set(recommendedActions)),
    },
  };
}

/**
 * Gelombang 12: teks VO reveal/solusi kuat (tanpa blueprint). Klausa
 * awal yang memperkenalkan produk/merek sebagai jawaban masalah —
 * "akhirnya nemu celana Riliza", "makanya aku pakai Riliza ini",
 * "kenalin ...", "ini dia ...", kemasan/unboxing disebut — adalah
 * reveal, bukan demo/masalah hasil inferensi posisi. Tanpa ini pillar
 * demo/masalah memveto slot utama dan kemasan utuh bermerek kalah.
 */
export function teksRevealKuatLokal(
  spokenText?: string | null,
  idx?: number,
  total?: number
): boolean {
  const teks = String(spokenText || '').trim();
  if (!teks) return false;
  // Reveal berada di awal-pertengahan, bukan CTA/demo penutup.
  if (typeof idx === 'number' && idx <= 0) return false;
  if (
    typeof idx === 'number' &&
    typeof total === 'number' &&
    total >= 4 &&
    idx >= total - 1
  ) {
    return false;
  }
  const low = teks.toLowerCase();
  if (
    /\b(kenalin|kenalkan|perkenalkan|ini dia|solusinya|jawabannya|unboxing|kemasannya|masih terbungkus|baru datang|paketnya datang)\b/.test(
      low
    )
  ) {
    return true;
  }
  if (
    /\b(akhirnya|makanya|sekarang|terus|jadinya)\b[^.!?]{0,60}\b(nemu|ketemu|dapat|pakai|pake|coba|ganti|beralih|pilih)\b/.test(
      low
    ) &&
    /\b(ini|itu|dia|merek|brand)\b/.test(low)
  ) {
    return true;
  }
  // Kata proper (merek) di tengah kalimat + kata perkenalan/pemakaian
  // pertama: "aku pakai celana Riliza ini".
  const adaMerekProper = /(?:^|\s)(?:[a-z]+\s+){1,6}[A-Z][a-z]{2,}\b/.test(
    teks.replace(/^[A-Z][a-z]+\s+/, 'x ')
  );
  if (
    adaMerekProper &&
    /\b(pakai|pake|coba|ganti|beralih|nemu|ketemu|pilih|rekomendasi|ini)\b/.test(low)
  ) {
    return true;
  }
  return false;
}

export function inferRoleFromIndex(
  idx: number,
  total: number,
  segName?: string,
  spokenText?: string
): string {
  const upper = String(segName || '').toUpperCase();
  if (upper) {
    if (upper.includes('HOOK') || upper.includes('PEMBUKA') || upper.includes('TEASER')) return 'hook';
    if (upper.includes('CTA') || upper.includes('PENUTUP') || upper.includes('AJAKAN')) return 'cta';
    if (upper.includes('BUKTI') || upper.includes('HASIL') || upper.includes('PROOF') || upper.includes('KEUNGGULAN')) return 'bukti';
    if (upper.includes('DEMO') || upper.includes('CARA') || upper.includes('SOLUSI') || upper.includes('TRANSFORMASI')) return 'demo';
    if (upper.includes('MASALAH') || upper.includes('BEFORE') || upper.includes('PROBLEM')) return 'masalah';
  }
  if (idx === 0) return 'hook';
  if (idx >= total - 1) return 'cta';
  // Teks reveal kuat menang atas tebakan demo/masalah/bukti posisi.
  if (teksRevealKuatLokal(spokenText, idx, total)) return 'solusi';
  const textLower = String(spokenText || '').toLowerCase();
  if (/\b(cek|klik|tap|keranjang|checkout|order|beli|tautan|link|mumpung|promo)\b/.test(textLower) && idx >= total - 2) {
    return 'cta';
  }
  if (/\b(sering|susah|ribet|gerah|kusam|kusut|bocor|capek|nyesel|masalah|kesel|pengap)\b/.test(textLower) && idx <= Math.ceil(total * 0.45)) {
    return 'masalah';
  }
  if (/\b(lihat|terbukti|jahitan|bahan|serat|tekstur|melar|tahan|awet|hasil|halus|glowing)\b/.test(textLower)) {
    return 'bukti';
  }
  if (/\b(pakai|tinggal|caranya|coba|oles|semprot|tarik|ganti|solusi|dilengkapi)\b/.test(textLower)) {
    return 'demo';
  }
  return idx <= 1 ? 'masalah' : 'demo';
}

function inferLocalNarrativeGenre(
  textAll: string,
  campaign: CampaignConfig,
  blueprint?: GagaswaraScriptBlueprint
): NarrativeGenre {
  const low = `${textAll} ${campaign.preset || ''} ${blueprint?.structure_name || ''}`.toLowerCase();
  if (
    /\b(checkout|keranjang|diskon|promo|order|affiliate|harga)\b/.test(low) ||
    Boolean(campaign.nama_produk && !/^(proyek|untitled|video|umum)$/i.test(campaign.nama_produk.trim()))
  ) {
    return 'affiliate_persuasion';
  }
  if (/\b(tutorial|langkah|tips|penjelasan|fakta|edukasi|belajar|kenapa)\b/.test(low)) {
    return 'education_explainer';
  }
  if (/\b(vlog|perjalanan|liburan|alam|pagi\s+ini|travel|kopi)\b/.test(low)) {
    return 'cinematic_vlog';
  }
  return 'creator_storytelling';
}

function inferLocalSlotMood(
  text: string,
  role: string,
  idx: number
): {
  emotion_tone: EmotionMood;
  energy_score: number;
  contrast_role: VisualContrastRole;
  transition_in: TransitionHint;
} {
  const low = String(text || '').toLowerCase();
  if (role === 'masalah' || /\b(capek|nyesel|kesal|bingung|susah|bocor|gagal)\b/.test(low)) {
    return { emotion_tone: 'tegang', energy_score: 6, contrast_role: 'setup', transition_in: idx === 0 ? 'hard_cut' : 'j_cut' };
  }
  if (/\b(ingat|dulu|pernah|jujur|pelan|sendiri|tenang|sepi)\b/.test(low)) {
    return { emotion_tone: 'intim', energy_score: 4, contrast_role: 'resolution', transition_in: idx === 0 ? 'hard_cut' : 'l_cut' };
  }
  if (/\b(bukti|ternyata|akhirnya|nyaman|lega|puas|hasil)\b/.test(low) || role === 'bukti') {
    return { emotion_tone: 'hangat', energy_score: 7, contrast_role: 'climax_payoff', transition_in: idx === 0 ? 'hard_cut' : 'beat_drop' };
  }
  if (role === 'hook' || text.includes('?') || text.includes('!')) {
    return { emotion_tone: 'antusias', energy_score: 8, contrast_role: 'setup', transition_in: idx === 0 ? 'hard_cut' : 'j_cut' };
  }
  return { emotion_tone: 'netral', energy_score: 6, contrast_role: 'escalation', transition_in: idx === 0 ? 'hard_cut' : 'hard_cut' };
}

function tokenizeLocalText(text?: string | null): string[] {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
}

function calcLocalIntervalIoU(a1: number, b1: number, a2: number, b2: number): number {
  const ov = Math.max(0, Math.min(b1, b2) - Math.max(a1, a2));
  if (ov <= 0) return 0;
  const un = Math.max(0.1, Math.max(b1, b2) - Math.min(a1, a2));
  return ov / un;
}

function buildLocalWordTimings(
  text: string,
  a: number,
  b: number,
  silences?: Array<{ start: number; end: number }>,
  speechIntervals?: Array<{ start: number; end: number }>
): Array<{ kata: string; mulai: number; akhir: number }> {
  return buildAcousticWordTimings({
    text,
    start: a,
    end: b,
    silences,
    speechIntervals,
  });
}

const GENERIC_PRODUCT_CATEGORIES = new Set([
  'produk', 'promo', 'video', 'viral', 'paket', 'untuk', 'yang', 'dengan', 'original', 'ori', 'asli',
  'serum', 'krim', 'cream', 'sabun', 'toner', 'lotion', 'bedak', 'lipstik', 'parfum', 'gel', 'minyak',
  'oil', 'masker', 'scrub', 'shampoo', 'conditioner', 'vitamin', 'suplemen', 'kapsul', 'teh', 'kopi',
  'madu', 'baju', 'kaos', 'kemeja', 'celana', 'jaket', 'dress', 'hijab', 'jilbab', 'sepatu', 'sandal',
  'tas', 'dompet', 'jam', 'kacamata', 'botol', 'gelas', 'panci', 'wajan', 'lampu', 'kipas', 'kabel',
  'charger', 'case', 'casing', 'stiker', 'alat', 'mesin', 'mini', 'pro', 'max', 'plus', 'new', 'murah',
  'bagus', 'terbaru', 'fyp', 'skincare', 'bodycare', 'haircare', 'makeup', 'kosmetik', 'herbal',
]);

function normalizeLocalProductTokens(namaProduk?: string | null): Set<string> {
  const stopWords = new Set(['produk', 'promo', 'video', 'viral', 'paket', 'untuk', 'yang', 'dengan', 'original']);
  const tokens = String(namaProduk || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));
  return new Set(tokens);
}

export function extractBrandProperTokens(namaProduk?: string | null): Set<string> {
  const tokens = String(namaProduk || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !GENERIC_PRODUCT_CATEGORIES.has(t));
  return new Set(tokens);
}

function localDHashHamming(a?: string | null, b?: string | null): number | null {
  if (!a || !b || a.length !== b.length || a.length < 8) return null;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    const xor = (parseInt(a[i], 16) || 0) ^ (parseInt(b[i], 16) || 0);
    dist += ((xor >> 3) & 1) + ((xor >> 2) & 1) + ((xor >> 1) & 1) + (xor & 1);
  }
  return dist;
}

function countDistinctLocalVisualAngles(entries: LocalLedgerRecord[]): number {
  const uniqueIds = new Set<string>();
  const uniqueRoles = new Set<string>();
  const hashes: string[] = [];
  for (const e of entries) {
    uniqueIds.add(e.id);
    if (e.media_role) uniqueRoles.add(e.media_role);
    if (e.visual_dhash && !hashes.some((h) => {
      const d = localDHashHamming(h, e.visual_dhash);
      return d !== null && d <= 8;
    })) {
      hashes.push(e.visual_dhash);
    }
  }
  if (uniqueIds.size <= 1) {
    return Number(entries[0]?.durasi || 0) >= 6 ? 2 : 1;
  }
  return Math.max(hashes.length, uniqueIds.size >= 2 && uniqueRoles.size >= 2 ? 2 : uniqueIds.size);
}

function localRerollHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface LocalRerollOptions {
  seed: string;
  priorSignatures: Array<{
    slotIdx: number;
    videoId: number;
    sumberMulai: number;
    arahZoom?: 'in' | 'out';
  }>;
}

interface ExpandedLocalUnit {
  unitId: number;
  src: {
    id: number;
    file: string;
    path: string;
    durasi: number;
    role: string;
  };
  sIdx: number;
  entry?: LocalLedgerRecord;
  startSec: number;
  endSec: number;
  subEvent: NonNullable<LocalLedgerRecord['visual_events']>[number] | null;
  subEventIdx: number | null;
  simKey: string;
  clipSimKey: string;
  apexStartSec: number | null;
  apexEndSec: number | null;
  apexPeakSec: number | null;
  peakMotionOffset: number | null;
  isActionPeak: boolean;
  shotType: string;
  dhash: string | null;
  isUnusable: boolean;
  sceneForbidden: boolean;
  sceneForbiddenReasons: string[];
  evidenceScore: number;
  peakInsideWindow: boolean;
  tailRatio: number;
  isScrollStopper: boolean;
  isPackagingHero: boolean;
  brandVis: number;
  ocrList: string[];
  conceptSet: Set<string>;
}

/**
 * ─── Pengenalan produk lokal (Gelombang 8) ───
 * Konsisten dengan server lewat modul bersama clipcutProductIntro:
 * metadata event lama diturunkan keadaan produknya, slot pengenalan
 * menolak dipakai_model/detail/lainnya/merek-beda selama ada kandidat
 * lolos, unit perkenalan dicadangkan untuk slot pengenalan video ini,
 * dan ketiadaan shot ditandai eksplisit (bukan lolos diam-diam).
 */

type LocalVisualEvent = NonNullable<LocalLedgerRecord['visual_events']>[number];

/**
 * Gabung metadata entry + event; field event yang terisi menang.
 * Gelombang 11: metadata tingkat klip (hero/OCR/brandVis/unboxing/
 * visual_summary) TIDAK diwariskan ke event yang sudah dipakai model
 * atau yang keadaan eksplisitnya bukan pengenalan — warisan itu yang
 * menciptakan "merek_ditunjukkan" palsu untuk adegan produk mau/sudah
 * dipakai, padahal kemasan utuh bermerek ada di event footage lain.
 */
export function metaKeadaanLokal(
  entry: LocalLedgerRecord | undefined | null,
  ev: LocalVisualEvent | undefined | null
): MetadataKeadaanProduk {
  const e: any = entry || {};
  const v: any = ev || {};
  const adaEvent = Boolean(ev);
  // Label Inggris (sealed_package/in_use/brand_shown) dinormalisasi
  // dulu agar tidak gugur atau salah kelas.
  const keadaanEvent =
    normalisasiKeadaanVisionLokal(
      v.keadaan_produk ?? v.keadaanProduk ?? v.product_state
    ) || '';
  const teksEvent = [
    v.event_label,
    ...(Array.isArray(v.visible_actions) ? v.visible_actions : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const eventDipakai =
    adaEvent &&
    (v.is_product_in_use === true ||
      keadaanEvent === 'dipakai_model' ||
      /demo_pemakaian|try_on/.test(String(v.content_category || '')) ||
      /\b(mau dipakai|siap dipakai|sedang dipakai|dipakai model|model (sedang )?(memakai|mengenakan)|memakai produk|mengenakan produk|try on|produk sudah dipakai|worn by|wearing|product in use|in use|on model|model wearing)\b/.test(
        teksEvent
      ));
  const eventBukanPengenalan =
    adaEvent &&
    (eventDipakai ||
      keadaanEvent === 'detail_bahan' ||
      keadaanEvent === 'lainnya');
  // Warisan entry hanya untuk event tanpa keadaan tegas (metadata lama).
  const warisi = !eventBukanPengenalan;
  const pick = (key: string) =>
    v[key] != null && v[key] !== '' ? v[key] : warisi ? e[key] : undefined;
  const ocrEvent = [
    ...(Array.isArray(v.visible_text_ocr) ? v.visible_text_ocr : []),
    ...(v.merek_terbaca ? [String(v.merek_terbaca)] : []),
  ];
  const ocrEntry = warisi
    ? [
        ...(Array.isArray(e.visible_text_ocr) ? e.visible_text_ocr : []),
        ...(e.merek_terbaca ? [String(e.merek_terbaca)] : []),
      ]
    : [];
  const ocr = Array.from(new Set([...ocrEvent, ...ocrEntry]));
  // Hero false eksplisit pada event tidak ditimpa skor merek entry.
  const heroEventEksplisitFalse = adaEvent && v.is_packaging_hero === false;
  const brandVis = heroEventEksplisitFalse
    ? Number(v.brand_visibility_score ?? 0)
    : Math.max(
        Number(v.brand_visibility_score ?? 0),
        warisi ? Number(e.brand_visibility_score ?? 0) : 0
      );
  return {
    keadaan_produk: eventDipakai
      ? 'dipakai_model'
      : normalisasiKeadaanVisionLokal(
          pick('keadaan_produk') ?? pick('keadaanProduk') ?? pick('product_state')
        ) ??
        pick('keadaan_produk') ??
        pick('keadaanProduk') ??
        pick('product_state'),
    keadaan_produk_keyakinan:
      v.keadaan_produk_keyakinan ?? (warisi ? e.keadaan_produk_keyakinan : undefined),
    unboxing_stage: pick('unboxing_stage'),
    is_unboxing_reveal: pick('is_unboxing_reveal'),
    is_packaging_hero: pick('is_packaging_hero'),
    is_product_in_use: eventDipakai
      ? true
      : v.is_product_in_use ?? (warisi ? e.is_product_in_use : undefined),
    content_category: pick('content_category'),
    visible_text_ocr: ocr,
    brand_visibility_score: brandVis || undefined,
    event_label: v.event_label || undefined,
    // Ringkasan klip tidak boleh menimpa keadaan event tertentu.
    visual_summary: adaEvent ? undefined : e.visual_summary || undefined,
    visible_actions:
      v.visible_actions || (warisi ? e.visible_actions : undefined),
    visible_parts: v.visible_parts || (warisi ? e.visible_parts : undefined),
    human_presence: pick('human_presence'),
    visible_objects: v.visible_objects || (warisi ? e.visible_objects : undefined),
    visual_tags: v.visual_tags || (warisi ? e.visual_tags : undefined),
    warna_dominan_produk:
      pick('warna_dominan_produk') ?? pick('warnaDominanProduk'),
    varian_label: pick('varian_label') ?? pick('varianLabel'),
    has_color_variants:
      v.has_color_variants ?? (warisi ? e.has_color_variants : undefined),
    macro_detail_quality: pick('macro_detail_quality'),
  };
}

/**
 * Tier pengenalan slot utama halus (Gelombang 12, selaras tier shared):
 * 3 = terbungkus bermerek cocok / full unboxing bermerek cocok
 *     (kemasan plastik bening utuh teks merek besar + hangtag),
 * 2 = baru dibuka bermerek cocok / nametag bermerek cocok /
 *     terbungkus tanpa merek
 *     terbaca / full tanpa merek terbaca,
 * 1 = lolos pengenalan lain (dikeluarkan, nametag tanpa merek cocok),
 * 0 = gagal (dipakai model/detail/merek beda/bukti lemah).
 * Tier kasar lama menyamakan sealed bermerek dengan nametag demo,
 * lalu saring role demo membuang detail sealed dari pool utama.
 */
export function tierPengenalanLokal(
  nilai: NilaiPengenalanProduk | null | undefined
): number {
  if (!nilai || !nilai.lolos || nilai.merek.status === 'beda') return 0;
  const bermerek =
    nilai.merek.status === 'cocok' ||
    (!nilai.merek.disebut && nilai.merek.teksTerbaca.length > 0);
  if ((nilai.keadaan === 'terbungkus' || nilai.rangkaianLengkap) && bermerek) {
    return 3;
  }
  if (
    nilai.keadaan === 'terbungkus' ||
    nilai.rangkaianLengkap ||
    ((nilai.keadaan === 'baru_dibuka' ||
      nilai.keadaan === 'merek_ditunjukkan') &&
      bermerek)
  ) {
    return 2;
  }
  return 1;
}

/**
 * Sub-rank keadaan di dalam tier yang sama: kemasan utuh terbungkus
 * mengalahkan full/baru dibuka, yang mengalahkan nametag, yang
 * mengalahkan dikeluarkan. Dipakai pass akhir/pool/cadangan/Director
 * agar tier sama pun sealed bermerek tidak kalah nametag demo.
 */
export function subRankKeadaanPengenalanLokal(
  nilai: NilaiPengenalanProduk | null | undefined
): number {
  if (!nilai || !nilai.lolos) return 0;
  const bermerek =
    nilai.merek.status === 'cocok' ||
    (!nilai.merek.disebut && nilai.merek.teksTerbaca.length > 0);
  if (nilai.keadaan === 'terbungkus') return bermerek ? 50 : 40;
  if (nilai.rangkaianLengkap) return bermerek ? 45 : 35;
  if (nilai.keadaan === 'baru_dibuka') return 30;
  if (nilai.keadaan === 'merek_ditunjukkan') return bermerek ? 20 : 15;
  if (nilai.keadaan === 'dikeluarkan') return 10;
  return 0;
}

/** >0 bila a lebih baik dari b untuk slot utama (tier, lalu keadaan). */
export function bandingkanNilaiPengenalanLokal(
  a: NilaiPengenalanProduk | null | undefined,
  b: NilaiPengenalanProduk | null | undefined
): number {
  return (
    tierPengenalanLokal(a) - tierPengenalanLokal(b) ||
    subRankKeadaanPengenalanLokal(a) - subRankKeadaanPengenalanLokal(b)
  );
}

export interface KandidatPoolUtamaLokal {
  role?: string | null;
  isUnusable?: boolean;
  nilaiPengenalan: NilaiPengenalanProduk;
}

/**
 * Saring pool slot pengenalan utama: tier terbaik dulu, lalu jarak
 * pasangan (roleJarak) di dalam tier itu. Tanpa kandidat lolos,
 * kembalikan pool jarak semula (perilaku lama + flag QC di pass akhir).
 */
export function saringPoolUtamaPengenalanLokal<T extends KandidatPoolUtamaLokal>(
  slotCands: T[],
  poolJarak: T[],
  roleJarak: string
): T[] {
  const lolos = slotCands.filter(
    (c) => c.nilaiPengenalan.lolos && !c.isUnusable
  );
  if (lolos.length === 0) {
    // Pool jarak yang seluruhnya tak layak tidak boleh mengunci
    // kandidat layak dari jarak lain untuk slot utama.
    if (
      poolJarak.length > 0 &&
      poolJarak.every((c) => c.isUnusable) &&
      slotCands.some((c) => !c.isUnusable)
    ) {
      return slotCands.filter((c) => !c.isUnusable);
    }
    return poolJarak;
  }
  // Terbaik = tier + sub-rank keadaan; jarak pasangan hanya memilih
  // di dalam kelompok terbaik itu, tidak membuang sealed detail
  // tier tertinggi demi nametag demo.
  const terbaik = lolos.reduce((acc, c) =>
    bandingkanNilaiPengenalanLokal(c.nilaiPengenalan, acc.nilaiPengenalan) > 0
      ? c
      : acc
  );
  const tierPool = lolos.filter(
    (c) =>
      bandingkanNilaiPengenalanLokal(c.nilaiPengenalan, terbaik.nilaiPengenalan) ===
      0
  );
  const jarakPool = tierPool.filter((c) => c.role === roleJarak);
  return jarakPool.length > 0 ? jarakPool : tierPool;
}

/**
 * Gerbang penyesuaian Director QA (Gelombang 11): slot utama tidak
 * boleh diturunkan tier-nya (mis. full detail -> demo dipakai),
 * slot lain tidak boleh mengambil full sequence selama utama belum
 * terpenuhi. Anti-ulang tetap dicek terpisah oleh pemanggil.
 */
export function bolehPenyesuaianDirekturLokal(params: {
  peran?: string | null;
  nilaiSebelum?: NilaiPengenalanProduk | null;
  nilaiKandidat?: NilaiPengenalanProduk | null;
  utamaTerpenuhi?: boolean;
  /** Gelombang 13: bukti kata kunci keras tidak boleh diturunkan. */
  kataKunciKekuatan?: 'keras' | 'lunak' | null;
  kataKunciStatusSebelum?: StatusBuktiKataKunci | null;
  kataKunciStatusKandidat?: StatusBuktiKataKunci | null;
}): boolean {
  const { peran, nilaiSebelum, nilaiKandidat } = params;
  if (params.kataKunciKekuatan === 'keras') {
    const rank = (st?: StatusBuktiKataKunci | null) =>
      st === 'terbukti' ? 2 : st === 'pendukung' ? 1 : 0;
    if (
      rank(params.kataKunciStatusKandidat) <
      rank(params.kataKunciStatusSebelum)
    ) {
      return false;
    }
  }
  if (!nilaiKandidat) return peran !== 'pengenalan_utama';
  if (peran === 'pengenalan_utama') {
    // Tidak boleh turun tier maupun keadaan (sealed bermerek ->
    // nametag/dikeluarkan tier sama pun ditolak).
    return bandingkanNilaiPengenalanLokal(nilaiKandidat, nilaiSebelum) >= 0;
  }
  if (
    (nilaiKandidat.rangkaianLengkap ||
      tierPengenalanLokal(nilaiKandidat) >= 3) &&
    params.utamaTerpenuhi === false
  ) {
    return false;
  }
  return true;
}


/**
 * ─── Kata kunci visual–audio lokal (Gelombang 13) ───
 * Kata kunci terucap menentukan visual slot: bahan -> detail bahan,
 * jahitan -> detail jahitan, merek -> kemasan utuh bermerek, kaki
 * jenjang -> model kaki terlihat. Keras hanya terbukti oleh label
 * bukti yang benar (pool dibatasi pembukti, kedua sisi pasangan);
 * lunak hanya bonus. Jangkar detik kata lokal adalah estimasi timing
 * kata (buildLocalWordTimings), ditandai jujur sebagai estimasi.
 */

export function ekstrakKataKunciSlotLokal(params: {
  teks: string;
  kataTimings?: Array<{ kata: string; mulai: number; akhir: number }> | null;
  mulai: number;
  akhir: number;
  kategori?: string | null;
  merek?: string | null;
  panduan?: string | null;
  segmen?: string | null;
}): KataKunciTerdeteksi[] {
  return ekstrakKataKunci({
    teks: params.teks || '',
    kataTiming: (params.kataTimings || []).map((k) => ({
      kata: k.kata,
      mulai: k.mulai,
      selesai: k.akhir,
    })),
    rentangSlot: { mulai: params.mulai, selesai: params.akhir },
    kategori: params.kategori || null,
    merek: params.merek || null,
    panduanVisual: params.panduan || null,
    segmen: params.segmen || null,
  });
}

export function kataKunciKeSlotLokal(
  k: KataKunciTerdeteksi,
  status?: StatusBuktiKataKunci | null
): KataKunciSlot {
  return {
    id: k.id,
    label: k.label,
    teks: k.teksCocok,
    kekuatan: k.kekuatan,
    detik_jangkar:
      k.detikJangkar != null ? Number(k.detikJangkar.toFixed(3)) : null,
    sumber: k.sumber,
    visual_wajib: k.visualWajib,
    saran_shot: k.saranShot,
    ...(status ? { status } : {}),
  };
}

/** Field kata kunci siap ditempel ke slot rencana lokal. */
export function fieldKataKunciSlotLokal(params: {
  kataKunci: KataKunciTerdeteksi[];
  utama: KataKunciTerdeteksi | null;
  status: StatusBuktiKataKunci | null;
  labelBuktiVisual?: string[] | null;
  statusPerKataKunci?: Map<string, StatusBuktiKataKunci> | null;
}): Partial<SlotRencana> {
  const { kataKunci, utama, status } = params;
  if (!utama) {
    return {
      kata_kunci: [],
      kata_kunci_utama: null,
      kata_kunci_jangkar_detik: null,
      kata_kunci_jangkar_estimasi: false,
      kata_kunci_status: null,
      kata_kunci_flag: null,
      kata_kunci_saran_shot: null,
      ...(params.labelBuktiVisual?.length
        ? { label_bukti_visual: params.labelBuktiVisual }
        : {}),
    };
  }
  const flag =
    utama.kekuatan === 'keras' && status === 'belum_ada'
      ? `kata_kunci_belum_ada_visual:${utama.id}`
      : utama.kekuatan === 'keras' && status === 'pendukung'
        ? `kata_kunci_baru_pendukung:${utama.id}`
        : null;
  return {
    kata_kunci: kataKunci.map((k) =>
      kataKunciKeSlotLokal(
        k,
        params.statusPerKataKunci?.get(k.id) ??
          (k.id === utama.id ? status : null)
      )
    ),
    kata_kunci_utama: kataKunciKeSlotLokal(utama, status),
    kata_kunci_jangkar_detik:
      utama.detikJangkar != null
        ? Number(utama.detikJangkar.toFixed(3))
        : null,
    // Timing kata lokal selalu estimasi akustik/proporsional.
    kata_kunci_jangkar_estimasi: utama.detikJangkar != null,
    kata_kunci_status: status,
    kata_kunci_flag: flag,
    kata_kunci_saran_shot:
      utama.kekuatan === 'keras' && status !== 'terbukti'
        ? utama.saranShot
        : null,
    ...(params.labelBuktiVisual?.length
      ? { label_bukti_visual: params.labelBuktiVisual }
      : {}),
  };
}

/**
 * Label bukti satu unit lokal: label vision eksplisit event ini
 * (label_bukti_visual) + heuristik metadata lama. Label tingkat klip
 * tidak diwariskan ke event tertentu (pelajaran Gelombang 11).
 */
export function labelBuktiUnitLokal(params: {
  entry?: LocalLedgerRecord | null;
  ev?: LocalVisualEvent | null;
  merek?: string | null;
  kategori?: string | null;
}): LabelBuktiAdegan[] {
  const { entry, ev } = params;
  const meta = metaKeadaanLokal(entry, ev);
  const eksplisit = normalisasiLabelBuktiVisualLokal(
    ev ? (ev as any).label_bukti_visual : (entry as any)?.label_bukti_visual
  );
  const heuristik = labelBuktiDariMetadata({
    deskripsi: ev
      ? `${ev.shot_type || ''} ${ev.human_presence || ''} ${ev.event_label || ''}`
      : entry?.visual_summary || '',
    visual_summary: ev ? undefined : entry?.visual_summary,
    event_label: ev?.event_label,
    content_category: ev?.content_category || entry?.content_category,
    visual_tags: meta.visual_tags,
    visible_objects: meta.visible_objects,
    visible_actions: meta.visible_actions,
    visible_parts: meta.visible_parts,
    keadaanProduk: meta.keadaan_produk,
    merekTerbaca: meta.visible_text_ocr,
    merek: params.merek || null,
    warnaDominan: meta.warna_dominan_produk,
    kategori: params.kategori || null,
  });
  const hasil = new Map<string, LabelBuktiAdegan>();
  for (const l of heuristik) hasil.set(l.label, l);
  for (const label of eksplisit || []) {
    hasil.set(label, {
      label,
      keyakinan: 1,
      alasan: 'Label bukti visual dari vision event ini',
    });
  }
  return [...hasil.values()].sort((a, b) => b.keyakinan - a.keyakinan);
}

export interface NilaiKataKunciLokal {
  status: StatusBuktiKataKunci | null;
  skor: number;
  /** Delta skor skala beam lokal (kandidat swap memakai skala lebih kecil). */
  delta: number;
  alasan: string;
  saranShot: string;
  labelCocok: string[];
}

/**
 * Nilai kandidat terhadap kata kunci slot: keras terbukti bonus besar,
 * pendukung bonus kecil, belum ada penalti (flag jujur di pass akhir);
 * lunak hanya bonus, tidak pernah menghukum. Hook tetap general:
 * delta dibatasi agar scroll-stopper tidak dikalahkan kata kunci.
 */
export function nilaiKataKunciKandidatLokal(params: {
  kataKunci: KataKunciTerdeteksi[];
  utama?: KataKunciTerdeteksi | null;
  labelBukti: LabelBuktiAdegan[];
  segmen?: string | null;
  hook?: boolean;
}): NilaiKataKunciLokal {
  const utama =
    params.utama ?? pilihKataKunciUtama(params.kataKunci || []);
  if (!utama) {
    return {
      status: null,
      skor: 0,
      delta: 0,
      alasan: '',
      saranShot: '',
      labelCocok: [],
    };
  }
  const nilaiUtama = nilaiKandidatBuktiKataKunci({
    kataKunci: utama,
    labelBuktiAdegan: params.labelBukti,
    segmen: params.segmen || null,
  });
  let delta: number;
  if (utama.kekuatan === 'keras') {
    delta =
      nilaiUtama.status === 'terbukti'
        ? 420 * Math.max(0.75, nilaiUtama.skor)
        : nilaiUtama.status === 'pendukung'
          ? 90
          : nilaiUtama.terlarangSegmen
            ? -420
            : -260;
  } else {
    delta =
      nilaiUtama.status === 'terbukti'
        ? 70
        : nilaiUtama.status === 'pendukung'
          ? 35
          : 0;
  }
  // Kata kunci lain di sub-slot yang sama (hasil gabung pecahan):
  // keras lain terbukti ikut menguatkan, lunak terbukti bonus kecil.
  let bonusLain = 0;
  for (const k of params.kataKunci || []) {
    if (k.id === utama.id && k.teksCocok === utama.teksCocok) continue;
    const n = nilaiKandidatBuktiKataKunci({
      kataKunci: k,
      labelBuktiAdegan: params.labelBukti,
      segmen: params.segmen || null,
    });
    if (n.status !== 'terbukti') continue;
    bonusLain += k.kekuatan === 'keras' ? 140 : 25;
  }
  delta += Math.min(280, bonusLain);
  if (params.hook) delta = Math.max(-40, Math.min(80, delta));
  return {
    status: nilaiUtama.status,
    skor: nilaiUtama.skor,
    delta: Math.round(delta),
    alasan: nilaiUtama.alasan,
    saranShot: nilaiUtama.saranShot || utama.saranShot,
    labelCocok: nilaiUtama.labelCocok,
  };
}

/** Status kata kunci slot dari metadata entry/event terpilih. */
export function statusKataKunciDariMetadataLokal(params: {
  teks?: string | null;
  panduan?: string | null;
  segmen?: string | null;
  kategori?: string | null;
  merek?: string | null;
  entry?: LocalLedgerRecord | null;
  ev?: LocalVisualEvent | null;
  kataTimings?: Array<{ kata: string; mulai: number; akhir: number }> | null;
  mulai?: number;
  akhir?: number;
}): {
  kataKunci: KataKunciTerdeteksi[];
  utama: KataKunciTerdeteksi | null;
  nilai: NilaiKataKunciLokal;
  labelBukti: LabelBuktiAdegan[];
} {
  const kataKunci = ekstrakKataKunciSlotLokal({
    teks: params.teks || '',
    kataTimings: params.kataTimings,
    mulai: params.mulai ?? 0,
    akhir: params.akhir ?? (params.mulai ?? 0) + 1,
    kategori: params.kategori,
    merek: params.merek,
    panduan: params.panduan,
    segmen: params.segmen,
  });
  const utama = pilihKataKunciUtama(kataKunci);
  const labelBukti = labelBuktiUnitLokal({
    entry: params.entry,
    ev: params.ev,
    merek: params.merek || utama?.merek || null,
    kategori: params.kategori,
  });
  const nilai = nilaiKataKunciKandidatLokal({
    kataKunci,
    utama,
    labelBukti,
    segmen: params.segmen,
  });
  return { kataKunci, utama, nilai, labelBukti };
}

export interface KandidatPoolKataKunciLokal {
  role?: string | null;
  isUnusable?: boolean;
  dicadangkanPengenalan?: boolean;
  kataKunciStatus?: StatusBuktiKataKunci | null;
}

/**
 * Saring pool kata kunci keras: pembukti (terbukti) dari kedua sisi
 * pasangan demo/detail; jarak pasangan hanya memilih di antara
 * pembukti. Tanpa pembukti, pendukung terdekat; tanpa keduanya pool
 * awal dipertahankan dan flag jujur dipasang pass akhir. Unit
 * cadangan reveal tidak dicuri slot lain.
 */
export function saringPoolKataKunciLokal<T extends KandidatPoolKataKunciLokal>(
  semua: T[],
  poolAwal: T[],
  roleJarak: string | null,
  opts: { keras?: boolean; batasiKePoolAwal?: boolean } = {}
): T[] {
  if (!opts.keras) return poolAwal;
  const sumber = opts.batasiKePoolAwal ? poolAwal : semua;
  for (const status of ['terbukti', 'pendukung'] as const) {
    const cocok = sumber.filter(
      (c) =>
        !c.isUnusable &&
        !c.dicadangkanPengenalan &&
        c.kataKunciStatus === status
    );
    if (cocok.length > 0) {
      const jarak = roleJarak
        ? cocok.filter((c) => c.role === roleJarak)
        : [];
      return jarak.length > 0 ? jarak : cocok;
    }
  }
  return poolAwal;
}

export interface SubSlotPecahKataKunciLokal {
  mulai: number;
  akhir: number;
  teks: string;
  kataKunci: KataKunciTerdeteksi[];
  utama: KataKunciTerdeteksi | null;
}

/**
 * Rencana pecah multi kata kunci keras satu klausa menjadi sub-slot
 * berurutan mengikuti urutan ucapan. Null bila tidak perlu pecah
 * (satu/tanpa keras, atau Hook yang tetap general).
 */
export function rencanaPecahKataKunciLokal(params: {
  teks: string;
  mulai: number;
  akhir: number;
  kataTimings?: Array<{ kata: string; mulai: number; akhir: number }> | null;
  kategori?: string | null;
  merek?: string | null;
  panduan?: string | null;
  segmen?: string | null;
}): SubSlotPecahKataKunciLokal[] | null {
  if (normalisasiSegmenKataKunci(params.segmen) === 'hook') return null;
  const kataKunci = ekstrakKataKunciSlotLokal(params);
  const kerasVo = kataKunci.filter(
    (k) => k.sumber === 'vo' && k.kekuatan === 'keras'
  );
  if (kerasVo.length < 2) return null;
  const sub = pecahSubSlotKataKunci({
    kataKunci,
    rentangSlot: { mulai: params.mulai, selesai: params.akhir },
    durasiMinimum: 0.35,
  });
  if (sub.length < 2) return null;
  // Jangkar kata pertama di awal klausa membuat sub pertama sangat
  // pendek; geser batas agar tiap sub-slot minimal 0,6 detik selama
  // total rentang mencukupi (visual tidak berkedip).
  const MIN_SUB = 0.6;
  if (params.akhir - params.mulai >= MIN_SUB * sub.length) {
    for (let i = 0; i < sub.length - 1; i++) {
      if (sub[i].selesai - sub[i].mulai < MIN_SUB) {
        const geser = sub[i].mulai + MIN_SUB;
        sub[i].selesai = geser;
        sub[i].durasi = geser - sub[i].mulai;
        sub[i + 1].mulai = geser;
        sub[i + 1].durasi = sub[i + 1].selesai - geser;
      }
    }
    for (let i = sub.length - 1; i > 0; i--) {
      if (sub[i].selesai - sub[i].mulai < MIN_SUB) {
        const geser = sub[i].selesai - MIN_SUB;
        sub[i].mulai = geser;
        sub[i].durasi = MIN_SUB;
        sub[i - 1].selesai = geser;
        sub[i - 1].durasi = geser - sub[i - 1].mulai;
      }
    }
  }
  const kata = (params.teks || '').trim().split(/\s+/).filter(Boolean);
  const timings = params.kataTimings || [];
  const teksPerSub: string[] = sub.map(() => '');
  if (kata.length > 0 && timings.length === kata.length) {
    kata.forEach((w, wi) => {
      const t = timings[wi].mulai;
      let idx = sub.findIndex((x) => t >= x.mulai && t < x.selesai);
      if (idx < 0) idx = t < sub[0].mulai ? 0 : sub.length - 1;
      teksPerSub[idx] = teksPerSub[idx] ? `${teksPerSub[idx]} ${w}` : w;
    });
  } else if (kata.length > 0) {
    // Proporsional terhadap posisi karakter kata kunci berikutnya.
    let awalKata = 0;
    sub.forEach((x, xi) => {
      const fraksiAkhir =
        (x.selesai - params.mulai) /
        Math.max(0.01, params.akhir - params.mulai);
      const akhirKata =
        xi === sub.length - 1
          ? kata.length
          : Math.max(
              awalKata + 1,
              Math.min(kata.length - (sub.length - xi - 1), Math.round(fraksiAkhir * kata.length))
            );
      teksPerSub[xi] = kata.slice(awalKata, akhirKata).join(' ');
      awalKata = akhirKata;
    });
  }
  if (teksPerSub.some((t) => !t.trim())) return null;
  return sub.map((x, xi) => ({
    mulai: Number(x.mulai.toFixed(3)),
    akhir: Number(x.selesai.toFixed(3)),
    teks: teksPerSub[xi],
    kataKunci: [...x.kataKunci, ...x.kataKunciPendukung],
    utama: x.kataKunciUtama,
  }));
}

/** Merek disebut dari klausa/panduan, cadangan token merek nama produk. */
export function merekDisebutLokal(
  teks: string | null | undefined,
  panduan: string | null | undefined,
  properBrandTokens: Set<string>
): string | null {
  const gabungan = `${teks || ''} ${panduan || ''}`.toLowerCase();
  const tokenKampanye = Array.from(properBrandTokens).find(
    (tok) => tok.length >= 3 && gabungan.includes(tok)
  );
  const bersihkan = (raw: string | null): string | null => {
    if (!raw) return null;
    // "merek Glowvita terbaca" tertangkap dua kata; kata ekor umum
    // bukan bagian nama merek. Token merek kampanye di dalamnya menang.
    if (
      tokenKampanye &&
      raw.toLowerCase().includes(tokenKampanye)
    ) {
      return tokenKampanye.charAt(0).toUpperCase() + tokenKampanye.slice(1);
    }
    const kata = raw
      .split(/\s+/)
      .filter(
        (k) =>
          !/^(terbaca|jelas|terlihat|ditunjukkan|ditunjuk|ini|itu|nya)$/i.test(k)
      );
    return kata.length ? kata.join(' ') : null;
  };
  const dariKlausa = bersihkan(ekstrakMerekDisebut(teks));
  if (dariKlausa) return dariKlausa;
  if (tokenKampanye) {
    return tokenKampanye.charAt(0).toUpperCase() + tokenKampanye.slice(1);
  }
  return bersihkan(ekstrakMerekDisebut(panduan));
}

export function nilaiPengenalanLokal(params: {
  entry?: LocalLedgerRecord | null;
  ev?: LocalVisualEvent | null;
  merekDisebut?: string | null;
  panduanVisual?: string | null;
  teksKlausa?: string | null;
}): NilaiPengenalanProduk {
  return nilaiPengenalanProduk({
    meta: metaKeadaanLokal(params.entry, params.ev),
    merekDisebut: params.merekDisebut || null,
    panduanVisual: params.panduanVisual || null,
    teksKlausa: params.teksKlausa || null,
  });
}

interface CadanganPengenalanLokal {
  /** unitId yang dicadangkan khusus slot utama reveal. */
  unitIds: Set<number>;
  /** Meta unit cadangan terbaik (untuk kesinambungan warna slot berikut). */
  metaTerbaik: MetadataKeadaanProduk | null;
  /** Ada kandidat lolos pengenalan di pool video ini. */
  adaKandidatLolos: boolean;
  adaFullBermerek: boolean;
  adaFullSequence: boolean;
}

/**
 * Cadangkan unit perkenalan terbaik sejumlah slot pengenalan video
 * ini. Unit lain dari klip yang sama yang tumpang-tindih jendela
 * cadangan ikut dicadangkan agar adegan yang sama tidak habis slot
 * lain lewat irisan generik. Surplus unit perkenalan di luar N bebas
 * dipakai slot lain.
 */
function siapkanCadanganPengenalan(params: {
  units: ExpandedLocalUnit[];
  jumlahSlotPengenalan: number;
  merekDisebut: string | null;
}): CadanganPengenalanLokal {
  const { units, jumlahSlotPengenalan, merekDisebut } = params;
  if (jumlahSlotPengenalan <= 0) {
    return {
      unitIds: new Set(),
      metaTerbaik: null,
      adaKandidatLolos: false,
      adaFullBermerek: false,
      adaFullSequence: false,
    };
  }
  const dinilai = units
    .filter((u) => !u.isUnusable)
    .map((u) => ({
      unit: u,
      nilai: nilaiPengenalanLokal({
        entry: u.entry,
        ev: u.subEvent,
        merekDisebut,
      }),
    }))
    .filter((x) => x.nilai.lolos)
    .sort((a, b) => {
      // Tier halus + keadaan: sealed bermerek cadangan utama,
      // mengalahkan nametag/dikeluarkan demo.
      return (
        bandingkanNilaiPengenalanLokal(b.nilai, a.nilai) ||
        b.nilai.skor - a.nilai.skor ||
        a.unit.unitId - b.unit.unitId
      );
    });
  // Berbasis peran: hanya unit terbaik khusus slot utama reveal;
  // surplus tidak dicadangkan kelompok, tetapi beam menghukum full
  // di bukan-utama selama utama belum terpenuhi.
  const terpilih = dinilai.slice(0, revealAwalAktif() ? 1 : jumlahSlotPengenalan);
  const unitIds = new Set<number>();
  for (const { unit } of terpilih) {
    unitIds.add(unit.unitId);
    for (const lain of units) {
      if (lain.src.id !== unit.src.id || lain.unitId === unit.unitId) continue;
      const ov =
        Math.min(lain.endSec, unit.endSec) - Math.max(lain.startSec, unit.startSec);
      if (ov > 0.12) unitIds.add(lain.unitId);
    }
  }
  return {
    unitIds,
    metaTerbaik: terpilih[0]
      ? metaKeadaanLokal(terpilih[0].unit.entry, terpilih[0].unit.subEvent)
      : null,
    adaKandidatLolos: dinilai.length > 0,
    // Tier 3 (terbungkus/full bermerek) adalah stok terbaik reveal.
    adaFullBermerek: dinilai.some((x) => tierPengenalanLokal(x.nilai) >= 3),
    adaFullSequence: dinilai.some(
      (x) => x.nilai.rangkaianLengkap || tierPengenalanLokal(x.nilai) >= 2
    ),
  };
}

/** Peran reveal slot lokal dari identitas segmen + sub_indeks. */
export function tandaiPeranSlotLokal(
  slots: Array<Record<string, any>>
): PeranPengenalanSlot[] {
  // Gelombang 12: sub_indeks dihitung ulang urut di dalam segmennya.
  // Nilai tersimpan lama campur (indeks global / reset per group jeda
  // napas) membuat slot reveal kedua terurut sebelum yang pertama.
  const hitungSub = new Map<string, number>();
  const subPerSlot = slots.map((s, i) => {
    const kunci =
      typeof s.segmen_indeks === 'number'
        ? `seg:${s.segmen_indeks}`
        : `run:${s.segmen_nama || s.struktur_asli?.nama_segmen || ''}:${
            s.segmen_subtype || s.struktur_asli?.subtype || ''
          }:${i}`;
    const sub = hitungSub.get(kunci) || 0;
    hitungSub.set(kunci, sub + 1);
    return sub;
  });
  const namaGenerik = (nama: unknown): boolean =>
    !nama ||
    /^(hook|demo|masalah|bukti|cta|segmen\s*\d+|body|pendukung)$/i.test(
      String(nama).trim()
    );
  const peran = tandaiPeranPengenalanSlot(
    slots.map((s, i) => {
      const teks = String(s.teks_asli || s.teks || '');
      const namaSegmen =
        s.segmen_nama || s.struktur_asli?.nama_segmen || null;
      // Tanpa identitas segmen blueprint, teks VO reveal kuat tidak
      // boleh diveto pillar demo/masalah hasil inferRole/classify:
      // teruskan teksnya dan tandai pillar solusi hasil inferensi
      // teks itu sendiri. Nama segmen eksplisit blueprint dihormati.
      const panduanEksplisitLain =
        /\b(model memakai|model mengenakan|sedang dipakai|dipakai model|demo pemakaian|detail bahan|detail jahitan|cta|checkout|keranjang)\b/i.test(
          String(s.arahan_visual || s.visual_direction || s.visual || '')
        );
      const revealDariTeks =
        namaGenerik(namaSegmen) &&
        !panduanEksplisitLain &&
        teksRevealKuatLokal(teks, i, slots.length);
      return {
        segmen_indeks:
          typeof s.segmen_indeks === 'number' ? s.segmen_indeks : null,
        segmen_nama: revealDariTeks
          ? 'PRODUCT REVEAL + CURIOSITY'
          : namaSegmen || s.peran_alur || null,
        segmen_subtype: revealDariTeks
          ? 'reveal_curiosity'
          : s.segmen_subtype || s.struktur_asli?.subtype || null,
        pillar: revealDariTeks
          ? 'solusi_produk'
          : s.affiliate_pillar || null,
        anchorType: s.anchor_type || null,
        sub_indeks: subPerSlot[i],
        indeks: i,
        maksud: s.maksud_klausa || null,
        teks,
        visualDirection: String(
          s.arahan_visual || s.visual_direction || s.visual || ''
        ),
      };
    }),
    { aktif: revealAwalAktif() }
  );
  slots.forEach((s, i) => {
    s.pengenalan_peran = peran[i].peran;
    s.sub_indeks = subPerSlot[i];
  });
  return peran.map((h) => h.peran);
}

function kunciSumberLokal(obj: any): string | null {
  return obj?.source_sha256 || obj?.sha256 || obj?.sourceSha256 || null;
}

function sceneKeyLokal(obj: any): string | null {
  if (obj?.sceneKey) return String(obj.sceneKey);
  if (typeof obj?.scene_id === 'string' && obj.scene_id.startsWith('unboxing:')) return obj.scene_id;
  if (obj?.rangkaian_lengkap || obj?.rangkaianLengkap) {
    const vid = obj?.video_id ?? obj?.videoId ?? 'tanpa-video';
    const unit = obj?.unit ?? obj?.unitId;
    if (unit != null && String(unit) !== '' && String(unit) !== 'undefined') {
      return `unboxing:${vid}:${unit}`;
    }
    const evMulai = Number(obj?.event_mulai ?? obj?.eventMulai);
    if (Number.isFinite(evMulai)) return `unboxing:${vid}:ev${evMulai.toFixed(2)}`;
    // Tanpa identitas unit/event, konservatif: satu rangkaian penuh per
    // file tidak boleh dipakai slot lain walau irisannya disjoint.
    return `unboxing:${vid}:full`;
  }
  return null;
}

function callbackEksplisitLokal(obj: any): boolean {
  if (obj?.callback_eksplisit || obj?.callbackEksplisit) return true;
  const panduan = String(obj?.arahan_visual || obj?.visual_direction || obj?.visualDirection || '');
  return /\b(callback|loop(?:ing)?|kembali ke (?:adegan|shot) (?:awal|pembuka)|ulang(?:i)? adegan (?:awal|pembuka))\b/i.test(panduan);
}

export function jendelaSumberSlotLokal(slot: any, idx: number): JendelaSumber {
  return {
    videoId: slot?.video_id ?? slot?.videoId ?? null,
    kunciSumber: kunciSumberLokal(slot),
    mulai: Number(slot?.sumber_mulai ?? slot?.startSec ?? slot?.start_sec ?? 0),
    durasi: Number(slot?.sumber_durasi ?? slot?.durationSec ?? slot?.durasi ?? 0),
    unitId: slot?.unit ?? slot?.unitId ?? null,
    sceneKey: sceneKeyLokal(slot),
    dhash: slot?.visual_dhash || slot?.dhash || null,
    slotIndeks: idx,
    terkunci: Boolean(slot?.terkunci),
    holdGroupId: slot?.visual_hold_group_id || slot?.holdGroupId || null,
    callbackEksplisit: callbackEksplisitLokal(slot),
  };
}

function utamaRevealLokal(slots: any[]): { indeks: number; terpenuhi: boolean; sceneKey: string | null } {
  const indeks = slots.findIndex((sl) => sl?.pengenalan_peran === 'pengenalan_utama');
  if (indeks < 0) return { indeks: -1, terpenuhi: false, sceneKey: null };
  const utama = slots[indeks];
  return {
    indeks,
    // Tier 3 sealed bermerek sama terpenuhinya dengan full sequence.
    terpenuhi: Boolean(
      utama?.rangkaian_lengkap ||
        Number(utama?.pengenalan_tier || 0) >= 3 ||
        (utama?.keadaan_produk === 'terbungkus' &&
          (utama?.status_merek === 'cocok' || utama?.merek_status === 'cocok'))
    ),
    sceneKey: sceneKeyLokal(utama),
  };
}

/** Guard mutasi lokal: kandidat bebas dari semua slot lain. */
export function kandidatBebasAntiUlangLokal(
  cand: any,
  idx: number,
  slots: any[]
): boolean {
  if (!antiUlangAktif()) return true;
  const peran = slots[idx]?.pengenalan_peran;
  const candFull = Boolean(cand?.rangkaian_lengkap || cand?.rangkaianLengkap);
  const candTier3 = Number(cand?.pengenalan_tier || 0) >= 3;
  if ((candFull || candTier3) && peran && peran !== 'pengenalan_utama') {
    const utama = utamaRevealLokal(slots);
    // Surplus full hanya bebas sesudah utama terpenuhi dan adegannya
    // berbeda dari rangkaian utama.
    if (utama.indeks >= 0 && (!utama.terpenuhi || sceneKeyLokal(cand) === utama.sceneKey)) {
      return false;
    }
  }
  const terpakai = slots
    .map((lain, j) => (j === idx || !lain ? null : jendelaSumberSlotLokal(lain, j)))
    .filter(Boolean) as JendelaSumber[];
  return !bentrokDenganTerpakai(jendelaSumberSlotLokal(cand, idx), terpakai);
}

function rentangEventSlotLokal(slot: any): { mulai: number; akhir: number; sceneKey?: string | null; dhash?: string | null } | null {
  const mulai = Number(slot?.event_mulai ?? slot?.eventMulai);
  const akhir = Number(slot?.event_akhir ?? slot?.eventAkhir);
  if (!Number.isFinite(mulai) || !Number.isFinite(akhir) || akhir <= mulai) return null;
  return {
    mulai,
    akhir,
    sceneKey: sceneKeyLokal(slot),
    dhash: slot?.visual_dhash || slot?.dhash || null,
  };
}

function terapkanPenggantiAntiUlangLokal(slot: any, cand: any): void {
  slot.video_id = Number(cand.video_id ?? cand.videoId);
  if (cand.video_file) slot.video_file = cand.video_file;
  if (cand.video_path) slot.video_path = cand.video_path;
  slot.sumber_mulai = Number(cand.sumber_mulai ?? cand.startSec ?? 0);
  slot.sumber_durasi = Number(cand.sumber_durasi ?? cand.durationSec ?? slot.durasi ?? 1);
  if (cand.kategori_media) slot.kategori_media = cand.kategori_media;
  if (cand.jenis_bidikan) slot.jenis_bidikan = cand.jenis_bidikan;
  if (cand.isi_utama) slot.isi_utama = cand.isi_utama;
  if (cand.event_label) slot.event_label = cand.event_label;
  if (cand.visible_text_ocr) slot.visible_text_ocr = cand.visible_text_ocr;
  if (cand.brand_visibility_score != null) slot.brand_visibility_score = cand.brand_visibility_score;
  if (cand.is_packaging_hero != null) slot.is_packaging_hero = cand.is_packaging_hero;
  if (cand.brand_focus_box) slot.brand_focus_box = cand.brand_focus_box;
  if (cand.roi_box) slot.roi_box = cand.roi_box;
  slot.unit = cand.unit ?? cand.unitId ?? null;
  slot.rangkaian_lengkap = Boolean(cand.rangkaian_lengkap || cand.rangkaianLengkap);
  slot.sceneKey = sceneKeyLokal(cand);
  slot.source_sha256 = kunciSumberLokal(cand) || undefined;
  slot.visual_dhash = cand.visual_dhash || cand.dhash || null;
  slot.dhash = cand.dhash || cand.visual_dhash || null;
  slot.event_mulai = cand.event_mulai ?? cand.eventMulai ?? null;
  slot.event_akhir = cand.event_akhir ?? cand.eventAkhir ?? null;
  if (cand.kata_kunci_status !== undefined) slot.kata_kunci_status = cand.kata_kunci_status;
  if (cand.label_bukti_visual) slot.label_bukti_visual = cand.label_bukti_visual;
  if (cand.pengenalan_tingkat) slot.pengenalan_tingkat = cand.pengenalan_tingkat;
  if (cand.reveal_qc_flag !== undefined) slot.reveal_qc_flag = cand.reveal_qc_flag;
  slot.hold_with_prev = false;
  slot.visual_hold_group_id = null;
  slot.scene_id = `v${slot.video_id}_${Number(slot.sumber_mulai).toFixed(1)}_${(Number(slot.sumber_mulai) + Number(slot.sumber_durasi)).toFixed(1)}`;
  slot.alasan = `${cand.alasan || cand.video_file || 'Kandidat bebas'} · anti-ulang: diganti kandidat bebas`;
}

/** Urutkan/flag kandidat alternatif terhadap semua slot final. */
export function saringKandidatAlternatifLokal(rencana: Rencana): void {
  const slots = rencana.slot || [];
  slots.forEach((slot: any, idx) => {
    if (!Array.isArray(slot.kandidat_alternatif)) return;
    const dinilai = slot.kandidat_alternatif.map((cand: any) => {
      const bebas = kandidatBebasAntiUlangLokal(cand, idx, slots);
      cand.bentrok_adegan = !bebas;
      return { cand, bebas, skor: Number(cand.skor_bukti_klaim ?? cand.skor_kecocokan ?? cand.skor ?? 0) };
    });
    const rankKataKunci = (cand: any) =>
      (slot as any).kata_kunci_utama?.kekuatan === 'keras'
        ? cand.kata_kunci_status === 'terbukti'
          ? 2
          : cand.kata_kunci_status === 'pendukung'
            ? 1
            : 0
        : 0;
    dinilai.sort(
      (a: any, b: any) =>
        Number(b.bebas) - Number(a.bebas) ||
        rankKataKunci(b.cand) - rankKataKunci(a.cand) ||
        ((slot as any).pengenalan_peran === 'pengenalan_utama'
          ? Number(b.cand.pengenalan_tier || 0) -
            Number(a.cand.pengenalan_tier || 0)
          : 0) ||
        b.skor - a.skor
    );
    slot.kandidat_alternatif = dinilai.map((x: any) => x.cand);
  });
}

/**
 * Gerbang final anti-ulang lokal (idempoten) sebelum simpan/render:
 * ganti slot bentrok dengan kandidat alternatif bebas terbaik,
 * geser hanya rentang event layak, mustahil -> flag kekurangan.
 */
export function tegakkanAntiUlangRencanaLokal(
  rencana: Rencana,
  opsi: { sebabKekurangan?: 'stok_habis' | 'pool_gate' | 'terkunci' | 'post_qc' } = {}
): KekuranganAdeganUnik {
  const slots = rencana.slot || [];
  if (!slots.length) return { ada: false, pasangan: [], saran: null };
  if (slots.some((sl: any) => !sl.pengenalan_peran)) {
    tandaiPeranSlotLokal(slots as any[]);
  }
  if (!antiUlangAktif()) {
    slots.forEach((sl: any) => {
      sl.pakai_ulang_slot = false;
      sl.adegan_berulang_dengan = [];
    });
    rencana.ringkasan = {
      ...(rencana.ringkasan || {}),
      kekurangan_adegan_unik: { ada: false, pasangan: [], saran: null },
    };
    delete (rencana.ringkasan as any).kekurangan_adegan_unik_pesan;
    return { ada: false, pasangan: [], saran: null };
  }
  const utama = utamaRevealLokal(slots as any[]);
  const hasil = tegakkanAntiUlang(
    slots.map((sl: any, idx) => ({
      indeks: idx,
      jendela: jendelaSumberSlotLokal(sl, idx),
      terkunci: Boolean(sl.terkunci),
      krusial:
        idx === 0 ||
        sl.pengenalan_peran === 'pengenalan_utama' ||
        sl.anchor_type === 'DETAIL_PRODUK' ||
        sl.anchor_type === 'CTA',
      alternatif: (Array.isArray(sl.kandidat_alternatif) ? sl.kandidat_alternatif : [])
        .filter((cand: any) => {
          if (cand.is_unusable || cand.scene_forbidden) return false;
          // Bukti kata kunci keras terpilih tidak diturunkan gerbang
          // anti-ulang: pengganti wajib sama-sama terbukti.
          if (
            sl.kata_kunci_utama?.kekuatan === 'keras' &&
            sl.kata_kunci_status === 'terbukti' &&
            cand.kata_kunci_status !== 'terbukti'
          ) {
            return false;
          }
          if (/momen kosong|tidak layak|unusable|tanpa aktivitas/i.test(String(cand.alasan || ''))) return false;
          const candFull = Boolean(cand.rangkaian_lengkap || cand.rangkaianLengkap);
          if (sl.pengenalan_peran === 'pengenalan_utama') {
            // Gerbang anti-ulang tidak boleh menurunkan utama penuh
            // ke alternatif bukan-full / tidak lolos pengenalan.
            if (sl.rangkaian_lengkap && !candFull) return false;
            if (sl.pengenalan_lolos && cand.pengenalan_lolos === false) return false;
            if (
              typeof sl.pengenalan_tier === 'number' &&
              typeof cand.pengenalan_tier === 'number' &&
              cand.pengenalan_tier < sl.pengenalan_tier
            ) {
              return false;
            }
            return true;
          }
          if (!candFull && Number(cand.pengenalan_tier || 0) < 3) return true;
          return utama.indeks < 0 || (utama.terpenuhi && sceneKeyLokal(cand) !== utama.sceneKey);
        })
        .map((cand: any) => ({
          jendela: jendelaSumberSlotLokal(
            {
              ...cand,
              sumber_durasi: Math.max(0.3, Number(cand.sumber_durasi || sl.durasi || 0.8)),
            },
            idx
          ),
          skor: Number(cand.skor_bukti_klaim ?? cand.skor_kecocokan ?? cand.skor ?? 50),
          data: cand,
        })),
      rentangEvent: rentangEventSlotLokal(sl),
      callbackEksplisit: callbackEksplisitLokal(sl),
      sebabKekurangan: opsi.sebabKekurangan || sl.sebab_kekurangan || undefined,
    })),
    { aktif: true }
  );
  for (const [idx, pengganti] of hasil.diganti) {
    terapkanPenggantiAntiUlangLokal(slots[idx] as any, pengganti.data);
  }
  for (const [idx, geser] of hasil.digeser) {
    const sl: any = slots[idx];
    if (sl.terkunci) continue;
    sl.sumber_mulai = Number(geser.mulai.toFixed(3));
    sl.sumber_durasi = Number(geser.durasi.toFixed(3));
    sl.scene_id = `v${sl.video_id}_${sl.sumber_mulai.toFixed(1)}_${(sl.sumber_mulai + sl.sumber_durasi).toFixed(1)}`;
  }
  const pesan = pesanKekuranganAdeganUnik(hasil.kekurangan);
  for (const flag of hasil.flagPakaiUlang) {
    const sl: any = slots[flag.slotIndeks];
    if (!sl) continue;
    sl.pakai_ulang_slot = flag.pakaiUlang;
    sl.adegan_berulang_dengan = flag.berulangDengan;
    if (flag.pakaiUlang) {
      sl.footage_kurang = true;
      if (!sl.missing_reason || /adegan yang sama/i.test(String(sl.missing_reason))) {
        sl.missing_reason = pesan || undefined;
      }
      sl.suggested_shot_to_record =
        sl.suggested_shot_to_record || hasil.kekurangan.saran || undefined;
    } else if (/adegan yang sama/i.test(String(sl.missing_reason || ''))) {
      delete sl.missing_reason;
      if (!sl.unmatched_visual_gap) delete sl.footage_kurang;
    }
  }
  rencana.ringkasan = {
    ...(rencana.ringkasan || {}),
    kekurangan_adegan_unik: hasil.kekurangan,
  };
  if (pesan) {
    (rencana.ringkasan as any).kekurangan_adegan_unik_pesan = pesan;
  } else {
    delete (rencana.ringkasan as any).kekurangan_adegan_unik_pesan;
  }
  saringKandidatAlternatifLokal(rencana);
  return hasil.kekurangan;
}

/** Audit anti-ulang final lokal tanpa mutasi (untuk validate/QC). */
export function auditAntiUlangLokal(rencana: Rencana): KekuranganAdeganUnik {
  const slots = rencana.slot || [];
  if (!antiUlangAktif() || !slots.length) return { ada: false, pasangan: [], saran: null };
  const pasangan = auditJendelaFinal(slots.map((sl: any, idx) => jendelaSumberSlotLokal(sl, idx)));
  return bentukKekuranganAdeganUnik(pasangan);
}

function buildExpandedLocalUnits(params: {
  videoSumber: Array<{ id: number; file: string; path: string; durasi: number; role: string }>;
  entryByVideoId: Map<number, LocalLedgerRecord>;
  targetUnitSpanSec: number;
}): ExpandedLocalUnit[] {
  const { videoSumber, entryByVideoId, targetUnitSpanSec } = params;
  const units: ExpandedLocalUnit[] = [];
  let nextUnitId = 1;

  for (let sIdx = 0; sIdx < videoSumber.length; sIdx++) {
    const src = videoSumber[sIdx];
    const entry = entryByVideoId.get(src.id);
    const clipSimKey = `${entry?.id || src.path}::clip`;
    const entryVerdict = entry
      ? evaluateVisualMomentUsability({
          usable: entry.usable,
          manual_usable_override: entry.manual_usable_override,
          bucket: entry.bucket,
          empty_moment_type: entry.empty_moment_type,
          has_product_visible: entry.has_product_visible,
          has_meaningful_activity: entry.has_meaningful_activity,
          is_frozen: entry.is_frozen,
          freeze_ratio: entry.freeze_ratio,
          motion_score: entry.motion_score,
          sharpness_score: entry.sharpness_score,
          sharpness_center: entry.sharpness_center,
          edge_density: entry.edge_density,
          macro_detail_quality: entry.macro_detail_quality,
          avg_luma: entry.avg_luma,
          is_packaging_hero: entry.is_packaging_hero,
          brand_visibility_score: entry.brand_visibility_score,
          visible_text_ocr: entry.visible_text_ocr,
          visual_summary: entry.visual_summary,
          unusable_reason: entry.unusable_reason,
          require_product_visible: true,
          affiliate_mode: true,
        })
      : { usable: true, reason: null, emptyType: 'none' as const };

    const rawEvents = Array.isArray(entry?.visual_events) ? entry!.visual_events : [];
    const usableEventsIndexed = rawEvents
      .map((ev, evIdx) => ({ ev, evIdx }))
      .filter(({ ev }) =>
        evaluateVisualMomentUsability({
          ...ev,
          bucket: entry?.bucket,
          manual_usable_override: entry?.manual_usable_override,
          require_product_visible: true,
          affiliate_mode: true,
        }).usable
      );
    const badEvents = rawEvents.filter(
      (ev) =>
        !evaluateVisualMomentUsability({
          ...ev,
          bucket: entry?.bucket,
          manual_usable_override: entry?.manual_usable_override,
          require_product_visible: true,
          affiliate_mode: true,
        }).usable
    );
    const clipLevelUnusable =
      entry?.usable === false ||
      (rawEvents.length > 0 ? usableEventsIndexed.length === 0 : !entryVerdict.usable);

    const addedWindows: Array<[number, number]> = [];
    const pushUnit = (
      startSec: number,
      endSec: number,
      subEvent: NonNullable<LocalLedgerRecord['visual_events']>[number] | null,
      isUnusable: boolean,
      subEventIdx: number | null = null
    ) => {
      const safeStart = Number(Math.max(0, Math.min(Math.max(0, src.durasi - 0.5), startSec)).toFixed(3));
      const safeEnd = Number(Math.min(src.durasi, Math.max(safeStart + 0.5, endSec)).toFixed(3));
      const ocrList = Array.from(
        new Set([...(subEvent?.visible_text_ocr || []), ...(entry?.visible_text_ocr || [])])
      );
      const conceptSet = expandSharedSemanticTokens([
        ...tokenizeLocalText(src.file),
        ...tokenizeLocalText(entry?.visual_summary),
        ...tokenizeLocalText(subEvent?.event_label),
        ...tokenizeLocalText((subEvent?.visible_actions || []).join(' ')),
        ...tokenizeLocalText((subEvent?.visible_objects || []).join(' ')),
        ...tokenizeLocalText((subEvent?.visual_tags || []).join(' ')),
      ]);
      const isStopper = Boolean(subEvent ? subEvent.is_scroll_stopper : entry?.is_scroll_stopper);
      const isPkgHero = Boolean(subEvent ? subEvent.is_packaging_hero : entry?.is_packaging_hero);
      const brandVis = Number(subEvent?.brand_visibility_score ?? entry?.brand_visibility_score ?? 0);

      let apexStartSec: number | null = null;
      let apexEndSec: number | null = null;
      let apexPeakSec: number | null = null;
      let peakMotionOffset: number | null = null;

      if (subEvent) {
        if (typeof subEvent.apex_start_frac === 'number' && Number.isFinite(subEvent.apex_start_frac)) {
          apexStartSec = Number(
            Math.max(safeStart, Math.min(safeEnd - 0.25, subEvent.apex_start_frac * src.durasi)).toFixed(3)
          );
        }
        if (typeof subEvent.apex_end_frac === 'number' && Number.isFinite(subEvent.apex_end_frac)) {
          const baseStart = apexStartSec ?? safeStart;
          apexEndSec = Number(
            Math.max(baseStart + 0.3, Math.min(safeEnd, subEvent.apex_end_frac * src.durasi)).toFixed(3)
          );
        } else if (apexStartSec != null) {
          apexEndSec = Number(Math.min(safeEnd, apexStartSec + 0.9).toFixed(3));
        }
        if (apexStartSec != null && apexEndSec != null) {
          apexPeakSec = Number(((apexStartSec + apexEndSec) * 0.5).toFixed(3));
        }
      }

      if (apexStartSec == null && Array.isArray(entry?.best_moments) && entry!.best_moments.length > 0) {
        const overlappingMoment = entry!.best_moments.find(
          (m) => m.end_sec > safeStart + 0.2 && m.start_sec < safeEnd - 0.2
        );
        if (overlappingMoment) {
          peakMotionOffset = Number(
            Math.max(safeStart, Math.min(safeEnd - 0.25, overlappingMoment.start_sec)).toFixed(3)
          );
        }
      }

      const isActionPeak = Boolean(
        subEvent &&
          (subEvent.scene_peak ||
            subEvent.is_scroll_stopper ||
            (apexStartSec != null && apexEndSec != null) ||
            (subEvent.motion_score ?? 0) >= 0.62)
      );

      // Gelombang 6: struktur adegan lokal dari metadata event yang ada.
      const evAny: any = subEvent || entry || {};
      const spanUnit = Math.max(0.5, safeEnd - safeStart);
      const tailSec = apexEndSec != null ? Math.max(0, safeEnd - (apexEndSec + 0.35)) : 0;
      const tailRatio = Math.min(1, tailSec / spanUnit);
      const emptyType = String(evAny.empty_moment_type || 'none');
      const phase = String(evAny.activity_phase || '');
      const noInfo =
        evAny.has_product_visible === false &&
        evAny.has_meaningful_activity === false &&
        (!evAny.human_presence || evAny.human_presence === 'none');
      const sceneForbiddenReasons: string[] = [];
      if (emptyType !== 'none') sceneForbiddenReasons.push(`momen kosong/transisi (${emptyType})`);
      if (phase === 'exit_winddown') sceneForbiddenReasons.push('ekor aksi: model selesai/keluar frame/mematikan kamera');
      if (noInfo) sceneForbiddenReasons.push('tanpa produk/model/aktivitas bermakna');
      if ((evAny.sharpness_score ?? 1) < 0.09) sceneForbiddenReasons.push('buram transisi (ketajaman runtuh)');
      const sceneForbidden = isUnusable || sceneForbiddenReasons.length > 0;
      const evidenceScore = Math.max(0, Math.min(1,
        0.35 * Math.min(1, Number(evAny.motion_score ?? 0.3)) +
        0.25 * Math.min(1, Number(evAny.sharpness_score ?? 0.5)) +
        0.2 * (evAny.has_product_visible ? 1 : 0.3) +
        0.2 * (isActionPeak ? 1 : 0.4) - tailRatio * 0.25));
      const peakInsideWindow = apexPeakSec != null
        ? apexPeakSec >= safeStart && apexPeakSec <= safeEnd
        : isActionPeak;

      units.push({
        unitId: nextUnitId++,
        src,
        sIdx,
        entry,
        startSec: safeStart,
        endSec: safeEnd,
        subEvent,
        subEventIdx,
        simKey: subEventIdx != null && entry ? `${entry.id}::ev:${subEventIdx}` : clipSimKey,
        clipSimKey,
        apexStartSec,
        apexEndSec,
        apexPeakSec,
        peakMotionOffset,
        isActionPeak,
        shotType:
          subEvent?.shot_type ||
          entry?.shot_type ||
          (src.role === 'detail' ? 'close-up' : 'medium'),
        dhash: subEvent?.dhash || entry?.visual_dhash || null,
        isUnusable: isUnusable || sceneForbidden,
        sceneForbidden,
        sceneForbiddenReasons,
        evidenceScore,
        peakInsideWindow,
        tailRatio,
        isScrollStopper: isStopper,
        isPackagingHero: isPkgHero,
        brandVis,
        ocrList,
        conceptSet,
      });
      addedWindows.push([safeStart, safeEnd]);
    };

    for (const { ev, evIdx } of usableEventsIndexed) {
      let evStart = Math.max(0, ev.start_frac * src.durasi);
      let evEnd = Math.min(src.durasi, Math.max(evStart + 0.6, ev.end_frac * src.durasi));
      // Tighten long event windows to their clean apex range to avoid empty transition edges
      if (
        evEnd - evStart > 2.4 &&
        typeof ev.apex_start_frac === 'number' &&
        typeof ev.apex_end_frac === 'number' &&
        Number.isFinite(ev.apex_start_frac) &&
        Number.isFinite(ev.apex_end_frac)
      ) {
        const axStart = Math.max(evStart, ev.apex_start_frac * src.durasi - 0.15);
        const axEnd = Math.min(evEnd, ev.apex_end_frac * src.durasi + 0.25);
        if (axEnd - axStart >= 1.1) {
          evStart = axStart;
          evEnd = axEnd;
        }
      }
      pushUnit(evStart, evEnd, ev, clipLevelUnusable, evIdx);
    }

    // Sub-slice long source files into non-overlapping usable windows (skipping bad/empty segments)
    const sliceSpan = Math.max(1.8, Math.min(4.2, targetUnitSpanSec));
    if (src.durasi >= 4.0) {
      const step = Math.max(1.8, sliceSpan);
      const maxStart = Math.max(0, src.durasi - 1.0);
      for (let t = 0; t <= maxStart; t += step) {
        const wEnd = Math.min(src.durasi, t + step);
        if (wEnd - t < 0.75) continue;
        const tFrac = t / Math.max(0.5, src.durasi);
        const wEndFrac = wEnd / Math.max(0.5, src.durasi);
        const midFrac = (tFrac + wEndFrac) * 0.5;
        const sliceFracLen = Math.max(0.02, wEndFrac - tFrac);
        const touchesBad = badEvents.some((ev) => {
          const ov = Math.min(wEndFrac, ev.end_frac) - Math.max(tFrac, ev.start_frac);
          return ov > sliceFracLen * 0.14 || (midFrac >= ev.start_frac - 0.03 && midFrac <= ev.end_frac + 0.03);
        });
        if (touchesBad) continue;
        // Irisan generik yang cukup banyak menumpang event terlabel tidak boleh
        // bersaing dengan unit event itu sendiri: label generiknya mengencerkan
        // keselarasan dan jendelanya mulai sebelum aksi yang dimaksud.
        const alreadyCovered = addedWindows.some(
          ([a, b]) => Math.min(b, wEnd) - Math.max(a, t) > Math.min(wEnd - t, b - a) * 0.3
        );
        if (alreadyCovered) continue;
        const nearMatch = usableEventsIndexed.find(
          ({ ev }) => midFrac >= ev.start_frac - 0.06 && midFrac <= ev.end_frac + 0.06
        );
        // Bila klip sudah punya label event, irisan generik di luar
        // event layak adalah wilayah tak dikenal/kosong: jangan
        // jadikan kandidat bersih yang mengalahkan momen puncak.
        if (rawEvents.length > 0) {
          const overlapEventLayak = usableEventsIndexed.reduce((acc, { ev }) => {
            const a = ev.start_frac * src.durasi;
            const b = ev.end_frac * src.durasi;
            return acc + Math.max(0, Math.min(wEnd, b) - Math.max(t, a));
          }, 0);
          if (!nearMatch || overlapEventLayak < (wEnd - t) * 0.7) continue;
        }
        pushUnit(t, wEnd, nearMatch?.ev || null, clipLevelUnusable, nearMatch?.evIdx ?? null);
      }
    }

    if (addedWindows.length === 0) {
      const firstUsable = usableEventsIndexed[0];
      const fallbackEv = firstUsable?.ev || rawEvents[0] || null;
      const fallbackIdx = firstUsable ? firstUsable.evIdx : rawEvents.length > 0 ? 0 : null;
      pushUnit(0, src.durasi, fallbackEv, clipLevelUnusable, fallbackIdx);
    }
  }

  return units;
}

interface KandidatPengenalanPool {
  entry: LocalLedgerRecord;
  ev: LocalVisualEvent | null;
  mulai: number;
  akhir: number;
  nilai: NilaiPengenalanProduk;
}

/**
 * Pass akhir pengenalan produk pada slot final (sesudah beam +
 * repair + audit, sebelum QC coverage):
 * - metadata keadaan/merek tiap slot dari klip terpilih;
 * - slot pengenalan yang terpilih bukan lolos ditukar ke kandidat
 *   lolos terbaik yang belum dipakai (atau bertukar dengan slot lain
 *   yang memakan cadangan itu);
 * - nol kandidat lolos => flag eksplisit belum ada shot
 *   unboxing/merek + saran rekam (footage_kurang, bukan lolos diam);
 * - jendela mikro: awal rangkaian -> reveal, berhenti sebelum dipakai;
 * - kesinambungan warna/varian kemasan ke slot berikut (tukar slot
 *   berikut ke warna selaras bila tersedia, selain itu ditandai).
 * Mengembalikan hint untuk missing_clip_hints.
 */
export function terapkanPengenalanProdukLokal(params: {
  slots: SlotRencana[];
  sourceEntries: LocalLedgerRecord[];
  videoSumber: Array<{ id: number; file: string; path: string; durasi: number; role: string }>;
  namaProduk?: string | null;
}): string[] {
  const { slots, sourceEntries, videoSumber } = params;
  const hints: string[] = [];
  if (!slots.length || !sourceEntries.length) return hints;
  const properBrandTokens = extractBrandProperTokens(params.namaProduk);
  const entryByVideoId = new Map<number, LocalLedgerRecord>();
  const sumberByEntryId = new Map<string, (typeof videoSumber)[number]>();
  for (const v of videoSumber) {
    const match = sourceEntries.find(
      (e) => (e.media_key || e.id) === v.path || e.filename === v.file
    );
    if (match) {
      entryByVideoId.set(Number(v.id), match);
      sumberByEntryId.set(match.id, v);
    }
  }

  const eventTerpilih = (
    entry: LocalLedgerRecord | undefined,
    mulai: number,
    durasi: number
  ): LocalVisualEvent | null => {
    if (!entry?.visual_events?.length) return null;
    const vidDur = Math.max(0.5, Number(entry.durasi || 6));
    let terbaik: LocalVisualEvent | null = null;
    let ovTerbaik = 0;
    for (const ev of entry.visual_events) {
      const ov =
        Math.min(mulai + durasi, ev.end_frac * vidDur) -
        Math.max(mulai, ev.start_frac * vidDur);
      if (ov > ovTerbaik) {
        ovTerbaik = ov;
        terbaik = ev;
      }
    }
    return terbaik;
  };

  const poolPengenalan = (
    merekDisebut: string | null,
    panduan: string | null,
    teks: string | null
  ): KandidatPengenalanPool[] => {
    const pool: KandidatPengenalanPool[] = [];
    for (const entry of sourceEntries) {
      if (entry.usable === false) continue;
      const vidDur = Math.max(0.5, Number(entry.durasi || 6));
      const events = entry.visual_events?.length ? entry.visual_events : [null];
      for (const ev of events) {
        if (ev && ev.usable === false) continue;
        const nilai = nilaiPengenalanLokal({
          entry,
          ev,
          merekDisebut,
          panduanVisual: panduan,
          teksKlausa: teks,
        });
        if (!nilai.lolos) continue;
        pool.push({
          entry,
          ev,
          mulai: ev ? ev.start_frac * vidDur : 0,
          akhir: ev ? ev.end_frac * vidDur : vidDur,
          nilai,
        });
      }
    }
    return pool.sort(
      (a, b) =>
        bandingkanNilaiPengenalanLokal(b.nilai, a.nilai) ||
        b.nilai.skor - a.nilai.skor
    );
  };

  const pasangKlip = (
    slot: SlotRencana,
    entry: LocalLedgerRecord,
    ev: LocalVisualEvent | null,
    mulai: number,
    akhir: number,
    meta?: { rangkaianLengkap?: boolean; pengenalanTingkat?: any; revealQcFlag?: string | null }
  ) => {
    const sumber = sumberByEntryId.get(entry.id);
    if (sumber) {
      slot.video_id = sumber.id;
      slot.video_file = sumber.file;
      slot.video_path = sumber.path;
      slot.kategori_media = sumber.role;
    } else {
      slot.video_file = entry.filename;
      slot.video_path = entry.media_key || entry.id;
    }
    const span = Math.max(0.5, Math.min(slot.durasi, akhir - mulai));
    slot.sumber_mulai = Number(Math.max(0, mulai).toFixed(3));
    slot.sumber_durasi = Number(span.toFixed(3));
    slot.faktor_slowmo = Number(
      Math.min(1.35, Math.max(1, slot.durasi / Math.max(0.3, span))).toFixed(3)
    );
    if (ev?.event_label) {
      slot.event_label = ev.event_label;
      slot.isi_utama = ev.event_label;
    }
    // Meta event-scoped: hero/OCR entry tidak diwariskan ke event dipakai.
    const metaPasang = metaKeadaanLokal(entry, ev);
    const ocr = Array.isArray(metaPasang.visible_text_ocr)
      ? metaPasang.visible_text_ocr
      : [];
    if (ocr.length) slot.visible_text_ocr = ocr;
    else delete (slot as any).visible_text_ocr;
    const brandVis = Number(metaPasang.brand_visibility_score ?? 0);
    if (brandVis > 0) slot.brand_visibility_score = Number(brandVis.toFixed(3));
    else delete (slot as any).brand_visibility_score;
    slot.is_packaging_hero = Boolean(metaPasang.is_packaging_hero);
    slot.scene_id = `v${slot.video_id}_${slot.sumber_mulai.toFixed(1)}_${(slot.sumber_mulai + slot.sumber_durasi).toFixed(1)}`;
    const vidDurMeta = Math.max(0.5, Number(entry.durasi || akhir || 6));
    Object.assign(slot, {
      unit: ev ? `${entry.id}:ev${(ev.start_frac * vidDurMeta).toFixed(2)}` : `${entry.id}:clip`,
      source_sha256: (entry as any).source_sha256 || (entry as any).sha256 || undefined,
      visual_dhash: ev?.dhash || entry.visual_dhash || null,
      dhash: ev?.dhash || entry.visual_dhash || null,
      event_mulai: Number(mulai.toFixed(3)),
      event_akhir: Number(akhir.toFixed(3)),
      rangkaian_lengkap: Boolean(meta?.rangkaianLengkap),
      sceneKey: meta?.rangkaianLengkap
        ? `unboxing:${slot.video_id}:${ev ? `${entry.id}:ev${(ev.start_frac * vidDurMeta).toFixed(2)}` : `${entry.id}:clip`}`
        : null,
      ...(meta?.pengenalanTingkat ? { pengenalan_tingkat: meta.pengenalanTingkat } : {}),
      ...(meta && 'revealQcFlag' in meta ? { reveal_qc_flag: meta.revealQcFlag ?? null } : {}),
    });
  };

  const peranPerSlot = tandaiPeranSlotLokal(slots as any[]);
  let indeksPengenalan = -1;
  slots.forEach((slot, i) => {
    const teks = slot.teks_asli || '';
    const panduan = slot.arahan_visual || null;
    const maksud =
      (slot as any).maksud_klausa ||
      klasifikasiMaksudKlausa({
        teksKlausa: teks,
        panduanVisual: panduan || '',
        pilar: slot.affiliate_pillar,
      }).maksud;
    const peranSlot = peranPerSlot[i];
    const slotPengenalan = revealAwalAktif()
      ? peranSlot === 'pengenalan_utama'
      : isSlotPengenalanProduk({
          pillar: slot.affiliate_pillar,
          anchorType: slot.anchor_type,
          maksud,
          indeks: i,
          teks,
          visualDirection: panduan,
        });
    let entry = entryByVideoId.get(Number(slot.video_id));
    let ev = eventTerpilih(entry, slot.sumber_mulai, slot.sumber_durasi);
    const merekDisebut = merekDisebutLokal(teks, panduan, properBrandTokens);
    let nilai = nilaiPengenalanLokal({
      entry,
      ev,
      merekDisebut,
      panduanVisual: panduan,
      teksKlausa: teks,
    });

    if (!slotPengenalan) {
      Object.assign(slot, {
        keadaan_produk: nilai.keadaan,
        keadaan_produk_keyakinan: nilai.keyakinan,
        pengenalan_peran: peranSlot,
        rangkaian_lengkap: nilai.rangkaianLengkap,
        sceneKey: nilai.rangkaianLengkap
          ? (slot as any).sceneKey || `unboxing:${slot.video_id}:${(slot as any).unit || 'full'}`
          : (slot as any).sceneKey || null,
        ...(peranSlot === 'pengenalan_lanjutan'
          ? {
              slot_pengenalan_produk: false,
              pengenalan_lolos: nilai.lolos,
              pengenalan_skor: nilai.skor,
              merek_status: nilai.merek.status,
              merek_disebut: merekDisebut,
            }
          : {}),
      });
      return;
    }
    if (indeksPengenalan < 0) indeksPengenalan = i;

    const pool = poolPengenalan(merekDisebut, panduan, teks);
    let poolBentrok = false;
    // Gelombang 11: bukan hanya menyelamatkan yang tidak lolos —
    // lolos lemah (mis. demo mau dipakai) wajib di-upgrade ke
    // kandidat tier lebih baik (full unboxing bermerek di detail)
    // selama bebas anti-ulang / bisa bertukar dengan pemakainya.
    // Upgrade bila tier pool lebih tinggi ATAU tier sama tetapi
    // keadaan terbungkus (bermerek) mengalahkan nametag/dikeluarkan.
    const poolTerbaik = pool[0] || null;
    if (
      poolTerbaik &&
      bandingkanNilaiPengenalanLokal(poolTerbaik.nilai, nilai) > 0
    ) {
      const kandidatObjek = (k: KandidatPengenalanPool) => ({
        video_id: sumberByEntryId.get(k.entry.id)?.id ?? slot.video_id,
        video_file: sumberByEntryId.get(k.entry.id)?.file || k.entry.filename,
        video_path: sumberByEntryId.get(k.entry.id)?.path || k.entry.media_key || k.entry.id,
        sumber_mulai: k.mulai,
        sumber_durasi: Math.min(slot.durasi, Math.max(0.5, k.akhir - k.mulai)),
        rangkaian_lengkap: k.nilai.rangkaianLengkap,
        unit: k.ev ? `${k.entry.id}:ev${k.mulai.toFixed(2)}` : `${k.entry.id}:clip`,
        sceneKey: k.nilai.rangkaianLengkap
          ? `unboxing:${sumberByEntryId.get(k.entry.id)?.id ?? slot.video_id}:${k.ev ? `${k.entry.id}:ev${k.mulai.toFixed(2)}` : `${k.entry.id}:clip`}`
          : null,
        source_sha256: (k.entry as any).source_sha256 || (k.entry as any).sha256 || null,
        visual_dhash: k.ev?.dhash || k.entry.visual_dhash || null,
        event_mulai: k.mulai,
        event_akhir: k.akhir,
      });
      const poolTierTerbaik = pool.filter(
        (k) =>
          bandingkanNilaiPengenalanLokal(k.nilai, poolTerbaik.nilai) === 0
      );
      const bebas = poolTierTerbaik.find((k) =>
        kandidatBebasAntiUlangLokal(kandidatObjek(k), i, slots as any[])
      );
      if (bebas) {
        pasangKlip(slot, bebas.entry, bebas.ev, bebas.mulai, bebas.akhir, {
          rangkaianLengkap: bebas.nilai.rangkaianLengkap,
        });
        entry = entryByVideoId.get(Number(slot.video_id)) || bebas.entry;
        ev = bebas.ev;
        nilai = bebas.nilai;
      } else {
        // Bertukar hanya bila hasil kedua slot bebas dari semua slot
        // lain; selain itu jangan diam-diam memakai ulang adegan.
        let tertukar = false;
        for (const k of poolTierTerbaik) {
          const pemakai = slots.findIndex(
            (sl, j) =>
              j !== i &&
              entryByVideoId.get(Number(sl.video_id))?.id === k.entry.id &&
              Math.min(sl.sumber_mulai + sl.sumber_durasi, k.akhir) -
                Math.max(sl.sumber_mulai, k.mulai) >
                0.12
          );
          if (pemakai < 0 || slots[pemakai].terkunci || !entry) continue;
          const slotLain = slots[pemakai];
          const klipLamaObjek = {
            ...slot,
            pengenalan_peran: (slotLain as any).pengenalan_peran,
          };
          const simulasi = slots.map((sl, j) => {
            if (j === i) return { ...slot, ...kandidatObjek(k) };
            if (j === pemakai) return { ...slotLain, ...klipLamaObjek, pengenalan_peran: (slotLain as any).pengenalan_peran };
            return sl;
          });
          const utamaAman = kandidatBebasAntiUlangLokal(simulasi[i], i, simulasi as any[]);
          const lainAman = kandidatBebasAntiUlangLokal(simulasi[pemakai], pemakai, simulasi as any[]);
          if (!utamaAman || !lainAman) continue;
          const klipLama = {
            entry,
            ev,
            mulai: slot.sumber_mulai,
            akhir: slot.sumber_mulai + slot.sumber_durasi,
            rangkaianLengkap: nilai.rangkaianLengkap,
          };
          pasangKlip(slot, k.entry, k.ev, k.mulai, k.akhir, {
            rangkaianLengkap: k.nilai.rangkaianLengkap,
          });
          pasangKlip(slotLain, klipLama.entry, klipLama.ev, klipLama.mulai, klipLama.akhir, {
            rangkaianLengkap: klipLama.rangkaianLengkap,
          });
          entry = entryByVideoId.get(Number(slot.video_id)) || k.entry;
          ev = k.ev;
          nilai = k.nilai;
          tertukar = true;
          break;
        }
        if (!tertukar) {
          // Tier terbaik bentrok semua: upgrade bebas terbaik yang
          // masih di atas tier terpilih tetap lebih baik daripada diam.
          const bebasUpgrade = pool.find(
            (k) =>
              bandingkanNilaiPengenalanLokal(k.nilai, nilai) > 0 &&
              kandidatBebasAntiUlangLokal(kandidatObjek(k), i, slots as any[])
          );
          if (bebasUpgrade) {
            pasangKlip(slot, bebasUpgrade.entry, bebasUpgrade.ev, bebasUpgrade.mulai, bebasUpgrade.akhir, {
              rangkaianLengkap: bebasUpgrade.nilai.rangkaianLengkap,
            });
            entry = entryByVideoId.get(Number(slot.video_id)) || bebasUpgrade.entry;
            ev = bebasUpgrade.ev;
            nilai = bebasUpgrade.nilai;
          }
          poolBentrok = true;
        }
      }
    }

    // Jendela mikro + puncak reveal: metadata lolos tidak boleh
    // menutupi puncak/merek yang tidak terlihat di jendela final.
    let flagJendelaReveal: string | null = null;
    let pesanJendelaReveal: string | null = null;
    if (nilai.lolos && entry) {
      const vidDur = Math.max(0.5, Number(entry.durasi || 6));
      const evMulai = ev ? ev.start_frac * vidDur : slot.sumber_mulai;
      const evAkhir = ev ? ev.end_frac * vidDur : slot.sumber_mulai + slot.sumber_durasi;
      const dipakaiBerikut = (entry.visual_events || [])
        .filter(
          (e2) =>
            e2.start_frac * vidDur >= evMulai &&
            (e2.is_product_in_use ||
              klasifikasiKeadaanProduk(metaKeadaanLokal(entry, e2)).keadaan ===
                'dipakai_model')
        )
        .map((e2) => e2.start_frac * vidDur)
        .sort((a, b) => a - b)[0];
      const puncak =
        ev?.apex_start_frac != null && ev?.apex_end_frac != null
          ? ((ev.apex_start_frac + ev.apex_end_frac) / 2) * vidDur
          : (slot as any).apex_peak_t ?? null;
      const jendela = bentukJendelaUnboxingMikro({
        mulai: evMulai,
        akhir: Math.max(evAkhir, dipakaiBerikut ?? evAkhir),
        awalRangkaian: evMulai,
        puncak,
        mulaiDipakai: dipakaiBerikut ?? null,
        durasiTarget: slot.durasi,
      });
      if (jendela.akhir > jendela.mulai) {
        const span = Math.max(
          0.5,
          Math.min(slot.durasi, jendela.akhir - jendela.mulai)
        );
        const nilaiJendela = nilaiJendelaRevealUtama({
          mulai: jendela.mulai,
          durasi: span,
          puncak,
          awalRangkaian: evMulai,
          rentangMulai: evMulai,
          rentangAkhir: Math.max(evAkhir, dipakaiBerikut ?? evAkhir),
        });
        const calonMulai = nilaiJendela.mulaiGeser ?? jendela.mulai;
        const calon = {
          ...slot,
          sumber_mulai: Number(calonMulai.toFixed(3)),
          sumber_durasi: Number(span.toFixed(3)),
          rangkaian_lengkap: nilai.rangkaianLengkap,
        };
        if (kandidatBebasAntiUlangLokal(calon, i, slots as any[])) {
          slot.sumber_mulai = calon.sumber_mulai;
          slot.sumber_durasi = calon.sumber_durasi;
          slot.faktor_slowmo = Number(
            Math.min(1.35, Math.max(1, slot.durasi / Math.max(0.3, span))).toFixed(3)
          );
          slot.scene_id = `v${slot.video_id}_${slot.sumber_mulai.toFixed(1)}_${(slot.sumber_mulai + slot.sumber_durasi).toFixed(1)}`;
          if (nilaiJendela.mulaiGeser == null && nilaiJendela.flagQc) {
            flagJendelaReveal = nilaiJendela.flagQc;
            pesanJendelaReveal = nilaiJendela.pesan;
          }
        } else {
          flagJendelaReveal = 'jendela_reveal_bentrok_adegan_lain';
          pesanJendelaReveal =
            'Jendela awal reveal tidak digeser karena akan memakai adegan slot lain — tambah footage adegan lain.';
        }
      }
    }

    const belumAdaShot = pool.length === 0;
    const statusMerek = belumAdaShot
      ? 'belum_ada_shot'
      : nilai.merek.status;
    const saran = saranShotPengenalanProduk(merekDisebut);
    const kontrakMentah = nilaiKontrakPeranPengenalan({
      peran: 'pengenalan_utama',
      nilai,
      adaFullBermerek: pool.some((k) => tierPengenalanLokal(k.nilai) >= 3),
      adaFullSequence: pool.some(
        (k) => k.nilai.rangkaianLengkap || tierPengenalanLokal(k.nilai) >= 2
      ),
    });
    // Tier 3 (kemasan utuh terbungkus bermerek / full bermerek)
    // adalah lolos penuh reveal Gelombang 12, bukan fallback QC.
    const kontrakUtama =
      tierPengenalanLokal(nilai) >= 3
        ? {
            ...kontrakMentah,
            tingkat: 'penuh' as const,
            lolosPenuh: true,
            lolos: true,
            flagQc: null,
            pesan:
              'Awal reveal: kemasan utuh bermerek terbaca (terbungkus/full unboxing).',
          }
        : kontrakMentah;
    Object.assign(slot, {
      keadaan_produk: nilai.keadaan,
      keadaan_produk_keyakinan: nilai.keyakinan,
      pengenalan_peran: 'pengenalan_utama',
      pengenalan_tingkat: kontrakUtama.tingkat,
      reveal_qc_flag: flagJendelaReveal || (poolBentrok ? 'shot_pengenalan_dipakai_slot_lain' : kontrakUtama.flagQc),
      rangkaian_lengkap: nilai.rangkaianLengkap,
      status_merek: statusMerek,
      // Alias nama field server agar QC/storyboard satu bahasa.
      merek_status: statusMerek,
      merek_disebut: merekDisebut,
      merek_terbaca: nilai.merek.teksTerbaca,
      slot_pengenalan: true,
      slot_pengenalan_produk: true,
      pengenalan_lolos: nilai.lolos && !belumAdaShot,
      pengenalan_tier: tierPengenalanLokal(nilai),
      reveal_sumber_role:
        videoSumber.find((v) => Number(v.id) === Number(slot.video_id))?.role ||
        slot.kategori_media ||
        null,
      pengenalan_skor: nilai.skor,
      pengenalan_alasan: nilai.alasan.join(' '),
      pengenalan_gagal: nilai.gagal,
      belum_ada_shot_pengenalan: belumAdaShot,
      pengenalan_produk: {
        slot_pengenalan: true,
        lolos: nilai.lolos && !belumAdaShot,
        keadaan: nilai.keadaan,
        keyakinan: nilai.keyakinan,
        skor: nilai.skor,
        rangkaian_lengkap: nilai.rangkaianLengkap,
        status_merek: statusMerek,
        merek_disebut: merekDisebut,
        merek_terbaca: nilai.merek.teksTerbaca,
        alasan: nilai.alasan,
        gagal: nilai.gagal,
        ...(belumAdaShot || !nilai.lolos ? { saran_shot: saran } : {}),
      },
    });
    if (belumAdaShot || !nilai.lolos || !kontrakUtama.lolosPenuh || flagJendelaReveal || poolBentrok) {
      const pesan = belumAdaShot
        ? `Belum ada shot unboxing/merek untuk slot pengenalan produk. ${saran}`
        : !nilai.lolos
          ? `Shot pengenalan produk belum memenuhi syarat (${nilai.gagal.join('; ') || nilai.keadaan}). ${saran}`
          : `${kontrakUtama.pesan} ${saran}`;
      slot.footage_kurang = true;
      slot.unmatched_visual_gap = true;
      slot.anchor_status = 'perlu_perbaikan';
      slot.missing_reason = pesan;
      slot.gap_hint = pesan;
      slot.suggested_shot_to_record = saran;
      slot.status_bukti = 'perlu_cek';
      hints.push(pesan);
    } else if (
      /pengenalan|unboxing|reveal|kemasan utuh/i.test(
        String(slot.missing_reason || slot.gap_hint || '')
      )
    ) {
      // Upgrade tier berhasil: flag kekurangan reveal lama dibersihkan.
      delete (slot as any).footage_kurang;
      delete (slot as any).unmatched_visual_gap;
      delete (slot as any).missing_reason;
      delete (slot as any).gap_hint;
      delete (slot as any).suggested_shot_to_record;
    }
  });

  // Kesinambungan kemasan -> produk berikut (warna/varian).
  if (indeksPengenalan >= 0 && indeksPengenalan + 1 < slots.length) {
    const slotIntro = slots[indeksPengenalan];
    const slotBerikut = slots[indeksPengenalan + 1];
    const entryIntro = entryByVideoId.get(Number(slotIntro.video_id));
    const metaIntro = metaKeadaanLokal(
      entryIntro,
      eventTerpilih(entryIntro, slotIntro.sumber_mulai, slotIntro.sumber_durasi)
    );
    const metaBerikutDari = (s: SlotRencana) => {
      const e = entryByVideoId.get(Number(s.video_id));
      return metaKeadaanLokal(e, eventTerpilih(e, s.sumber_mulai, s.sumber_durasi));
    };
    let hasil = cekKesinambunganKemasan(metaIntro, metaBerikutDari(slotBerikut));
    if (!hasil.lolos) {
      // Tukar slot berikut ke klip/event berwarna selaras yang bebas,
      // menghormati jarak pasangan (detail untuk DETAIL, demo selainnya).
      const peranWajib =
        slotBerikut.anchor_type === 'DETAIL_PRODUK' ? 'detail' : 'demo';
      const adaPasangan =
        videoSumber.some((v) => v.role === 'demo') &&
        videoSumber.some((v) => v.role === 'detail');
      let diganti = false;
      for (const entry of sourceEntries) {
        if (diganti || entry.usable === false) continue;
        const sumber = sumberByEntryId.get(entry.id);
        if (adaPasangan && sumber && sumber.role !== peranWajib) continue;
        const vidDur = Math.max(0.5, Number(entry.durasi || 6));
        const events = entry.visual_events?.length ? entry.visual_events : [null];
        for (const ev of events) {
          if (ev && ev.usable === false) continue;
          const mulai = ev ? ev.start_frac * vidDur : 0;
          const akhir = ev ? ev.end_frac * vidDur : vidDur;
          const nilaiBerikut = nilaiPengenalanLokal({ entry, ev });
          const sumberBerikut = sumberByEntryId.get(entry.id);
          const calonBerikut = {
            ...slotBerikut,
            video_id: sumberBerikut?.id ?? slotBerikut.video_id,
            sumber_mulai: mulai,
            sumber_durasi: Math.min(slotBerikut.durasi, Math.max(0.5, akhir - mulai)),
            rangkaian_lengkap: nilaiBerikut.rangkaianLengkap,
            unit: ev ? `${entry.id}:ev${mulai.toFixed(2)}` : `${entry.id}:clip`,
            sceneKey: nilaiBerikut.rangkaianLengkap
              ? `unboxing:${sumberBerikut?.id ?? slotBerikut.video_id}:${ev ? `${entry.id}:ev${mulai.toFixed(2)}` : `${entry.id}:clip`}`
              : null,
            source_sha256: (entry as any).source_sha256 || (entry as any).sha256 || null,
            visual_dhash: ev?.dhash || entry.visual_dhash || null,
            event_mulai: mulai,
            event_akhir: akhir,
          };
          if (!kandidatBebasAntiUlangLokal(calonBerikut, indeksPengenalan + 1, slots as any[])) continue;
          if (
            cekKesinambunganKemasan(metaIntro, metaKeadaanLokal(entry, ev)).lolos
          ) {
            pasangKlip(slotBerikut, entry, ev, mulai, akhir, {
              rangkaianLengkap: nilaiBerikut.rangkaianLengkap,
            });
            Object.assign(slotBerikut, {
              keadaan_produk: klasifikasiKeadaanProduk(
                metaKeadaanLokal(entry, ev)
              ).keadaan,
            });
            diganti = true;
            break;
          }
        }
      }
      hasil = cekKesinambunganKemasan(metaIntro, metaBerikutDari(slotBerikut));
      if (!hasil.lolos) {
        const pesan = `Kesinambungan kemasan ke shot berikut bermasalah: ${hasil.alasan}. Rekam/pilih produk warna/varian yang sama dengan kemasan pengenalan.`;
        slotBerikut.gap_hint = pesan;
        slotBerikut.catatan_bukti = pesan;
        hints.push(pesan);
      }
    }
    Object.assign(slotBerikut, {
      kesinambungan_kemasan: {
        lolos: hasil.lolos,
        alasan: hasil.alasan,
        perbedaan: hasil.perbedaan,
      },
    });
  }

  return hints;
}


/**
 * Pass akhir kata kunci lokal (Gelombang 13), sesudah pass pengenalan:
 * - status bukti kata kunci utama dari adegan terpilih (jujur:
 *   terbukti/pendukung/belum ada + flag + saran shot);
 * - kata kunci keras belum terbukti ditukar ke kandidat pembukti bebas
 *   anti-ulang dari kedua sisi pasangan bila ada (slot utama reveal
 *   tetap milik pass pengenalan, tidak dilawan di sini);
 * - jendela digeser agar puncak adegan mendarat di detik jangkar kata
 *   kunci (estimasi lokal) bila aman anti-ekor/anti-ulang.
 */
export function terapkanKataKunciLokal(params: {
  slots: SlotRencana[];
  sourceEntries: LocalLedgerRecord[];
  videoSumber: Array<{ id: number; file: string; path: string; durasi: number; role: string }>;
  namaProduk?: string | null;
  kategori?: string | null;
}): string[] {
  const { slots, sourceEntries, videoSumber } = params;
  const hints: string[] = [];
  if (!slots.length) return hints;
  const properBrandTokens = extractBrandProperTokens(params.namaProduk);
  const kategori =
    params.kategori || params.namaProduk || null;
  const entryByVideoId = new Map<number, LocalLedgerRecord>();
  const sumberByEntryId = new Map<string, (typeof videoSumber)[number]>();
  for (const v of videoSumber) {
    const match = sourceEntries.find(
      (e) => (e.media_key || e.id) === v.path || e.filename === v.file
    );
    if (match) {
      entryByVideoId.set(Number(v.id), match);
      sumberByEntryId.set(match.id, v);
    }
  }
  const eventTerpilih = (
    entry: LocalLedgerRecord | undefined,
    mulai: number,
    durasi: number
  ): LocalVisualEvent | null => {
    if (!entry?.visual_events?.length) return null;
    const vidDur = Math.max(0.5, Number(entry.durasi || 6));
    let terbaik: LocalVisualEvent | null = null;
    let ovTerbaik = 0;
    for (const ev of entry.visual_events) {
      const ov =
        Math.min(mulai + durasi, ev.end_frac * vidDur) -
        Math.max(mulai, ev.start_frac * vidDur);
      if (ov > ovTerbaik) {
        ovTerbaik = ov;
        terbaik = ev;
      }
    }
    return terbaik;
  };

  slots.forEach((slot, idx) => {
    const teks = slot.teks_asli || '';
    const panduan = slot.arahan_visual || null;
    const segmen = slot.segmen_nama || slot.peran_alur || null;
    const merek = merekDisebutLokal(teks, panduan, properBrandTokens);
    const kataKunci = ekstrakKataKunciSlotLokal({
      teks,
      kataTimings: slot.kata || null,
      mulai: Number(slot.mulai || 0),
      akhir: Number(slot.akhir || slot.mulai + slot.durasi || 1),
      kategori,
      merek,
      panduan,
      segmen,
    });
    const utama = pilihKataKunciUtama(kataKunci);
    let entry = entryByVideoId.get(Number(slot.video_id));
    let ev = eventTerpilih(entry, slot.sumber_mulai, slot.sumber_durasi);
    let labelBukti = labelBuktiUnitLokal({
      entry,
      ev,
      merek: merek || utama?.merek || null,
      kategori,
    });
    let nilai = nilaiKataKunciKandidatLokal({
      kataKunci,
      utama,
      labelBukti,
      segmen,
    });

    // Tukar ke pembukti bebas bila kata kunci keras belum terbukti.
    if (
      utama?.kekuatan === 'keras' &&
      nilai.status !== 'terbukti' &&
      !slot.terkunci &&
      (slot as any).pengenalan_peran !== 'pengenalan_utama' &&
      sourceEntries.length > 0
    ) {
      interface CalonBukti {
        entry: LocalLedgerRecord;
        ev: LocalVisualEvent | null;
        mulai: number;
        akhir: number;
        nilai: NilaiKataKunciLokal;
        labelBukti: LabelBuktiAdegan[];
        role: string;
      }
      const calon: CalonBukti[] = [];
      for (const e of sourceEntries) {
        if (e.usable === false) continue;
        const vidDur = Math.max(0.5, Number(e.durasi || 6));
        const events = e.visual_events?.length ? e.visual_events : [null];
        for (const candEv of events) {
          if (candEv && candEv.usable === false) continue;
          if (
            candEv &&
            ((candEv.empty_moment_type &&
              candEv.empty_moment_type !== 'none') ||
              candEv.activity_phase === 'exit_winddown')
          ) {
            continue;
          }
          const mulai = candEv ? candEv.start_frac * vidDur : 0;
          const akhir = candEv ? candEv.end_frac * vidDur : vidDur;
          if (akhir - mulai < 0.4) continue;
          const label = labelBuktiUnitLokal({
            entry: e,
            ev: candEv,
            merek: merek || utama.merek || null,
            kategori,
          });
          const n = nilaiKataKunciKandidatLokal({
            kataKunci,
            utama,
            labelBukti: label,
            segmen,
          });
          if (n.status !== 'terbukti') continue;
          calon.push({
            entry: e,
            ev: candEv,
            mulai,
            akhir,
            nilai: n,
            labelBukti: label,
            role:
              sumberByEntryId.get(e.id)?.role ||
              e.media_role ||
              e.bucket ||
              'umum',
          });
        }
      }
      calon.sort(
        (a, b) =>
          Number(b.role === slot.kategori_media) -
            Number(a.role === slot.kategori_media) ||
          b.nilai.skor - a.nilai.skor ||
          a.mulai - b.mulai
      );
      for (const c of calon) {
        const sumber = sumberByEntryId.get(c.entry.id);
        const span = Math.max(
          0.5,
          Math.min(slot.durasi, c.akhir - c.mulai)
        );
        const nilaiPeng = nilaiPengenalanLokal({
          entry: c.entry,
          ev: c.ev,
          merekDisebut: merek,
          panduanVisual: panduan,
          teksKlausa: teks,
        });
        const objek = {
          ...slot,
          video_id: sumber?.id ?? slot.video_id,
          sumber_mulai: Number(c.mulai.toFixed(3)),
          sumber_durasi: Number(span.toFixed(3)),
          unit: c.ev
            ? `${c.entry.id}:ev${c.mulai.toFixed(2)}`
            : `${c.entry.id}:clip`,
          rangkaian_lengkap: nilaiPeng.rangkaianLengkap,
          pengenalan_tier: tierPengenalanLokal(nilaiPeng),
          sceneKey: nilaiPeng.rangkaianLengkap
            ? `unboxing:${sumber?.id ?? slot.video_id}:${c.ev ? `${c.entry.id}:ev${c.mulai.toFixed(2)}` : `${c.entry.id}:clip`}`
            : null,
          source_sha256:
            (c.entry as any).source_sha256 || (c.entry as any).sha256 || null,
          visual_dhash: c.ev?.dhash || c.entry.visual_dhash || null,
          event_mulai: c.mulai,
          event_akhir: c.akhir,
        };
        if (!kandidatBebasAntiUlangLokal(objek, idx, slots as any[])) {
          // Pembukti dicuri slot lain yang bukan pembukti keras
          // (mis. CTA memakai event bahan): relokasi slot donor ke
          // adegan bebas lain, jangan korbankan kata kunci keras.
          const jendelaObjek = jendelaSumberSlotLokal(objek, idx);
          const penghalang = slots
            .map((lain, j) => ({ lain, j }))
            .filter(
              ({ lain, j }) =>
                j !== idx &&
                bentrokDenganTerpakai(jendelaObjek, [
                  jendelaSumberSlotLokal(lain, j),
                ])
            );
          const bolehRelokasi =
            penghalang.length > 0 &&
            penghalang.every(
              ({ lain }) =>
                !lain.terkunci &&
                (lain as any).pengenalan_peran !== 'pengenalan_utama' &&
                !(
                  (lain as any).kata_kunci_utama?.kekuatan === 'keras' &&
                  (lain as any).kata_kunci_status === 'terbukti'
                )
            );
          let relokasiBerhasil = false;
          if (bolehRelokasi) {
            const trial = slots.map((sl, j) =>
              j === idx ? (objek as any) : sl
            );
            relokasiBerhasil = true;
            for (const { lain: donor, j: donorIdx } of penghalang) {
              let pindah: any = null;
              const calonDonor: any[] = [];
              for (const e of sourceEntries) {
                if (e.usable === false) continue;
                const vidDurD = Math.max(0.5, Number(e.durasi || 6));
                const evs = e.visual_events?.length ? e.visual_events : [null];
                for (const dev of evs) {
                  if (dev && dev.usable === false) continue;
                  if (
                    dev &&
                    ((dev.empty_moment_type &&
                      dev.empty_moment_type !== 'none') ||
                      dev.activity_phase === 'exit_winddown')
                  ) {
                    continue;
                  }
                  const mD = dev ? dev.start_frac * vidDurD : 0;
                  const aD = dev ? dev.end_frac * vidDurD : vidDurD;
                  const spanD = Math.max(
                    0.5,
                    Math.min(donor.durasi, aD - mD)
                  );
                  if (aD - mD < 0.4) continue;
                  const sumberD = sumberByEntryId.get(e.id);
                  calonDonor.push({
                    entry: e,
                    ev: dev,
                    sumber: sumberD,
                    role:
                      sumberD?.role || e.media_role || e.bucket || 'umum',
                    objek: {
                      ...donor,
                      video_id: sumberD?.id ?? donor.video_id,
                      sumber_mulai: Number(mD.toFixed(3)),
                      sumber_durasi: Number(spanD.toFixed(3)),
                      unit: dev
                        ? `${e.id}:ev${mD.toFixed(2)}`
                        : `${e.id}:clip`,
                      sceneKey: null,
                      rangkaian_lengkap: false,
                      pengenalan_tier: 0,
                      source_sha256:
                        (e as any).source_sha256 || (e as any).sha256 || null,
                      visual_dhash: dev?.dhash || e.visual_dhash || null,
                      event_mulai: mD,
                      event_akhir: aD,
                    },
                  });
                }
              }
              calonDonor.sort(
                (a, b) =>
                  Number(b.role === donor.kategori_media) -
                  Number(a.role === donor.kategori_media)
              );
              for (const cd of calonDonor) {
                if (
                  kandidatBebasAntiUlangLokal(cd.objek, donorIdx, trial as any[])
                ) {
                  pindah = cd;
                  break;
                }
              }
              if (!pindah) {
                relokasiBerhasil = false;
                break;
              }
              if (pindah.sumber) {
                donor.video_id = pindah.sumber.id;
                donor.video_file = pindah.sumber.file;
                donor.video_path = pindah.sumber.path;
                donor.kategori_media = pindah.sumber.role;
              } else {
                donor.video_file = pindah.entry.filename;
                donor.video_path =
                  pindah.entry.media_key || pindah.entry.id;
              }
              donor.sumber_mulai = pindah.objek.sumber_mulai;
              donor.sumber_durasi = pindah.objek.sumber_durasi;
              if (pindah.ev?.event_label) {
                donor.event_label = pindah.ev.event_label;
                donor.isi_utama = pindah.ev.event_label;
              }
              Object.assign(donor, {
                unit: pindah.objek.unit,
                sceneKey: null,
                rangkaian_lengkap: false,
                source_sha256: pindah.objek.source_sha256 || undefined,
                visual_dhash: pindah.objek.visual_dhash,
                dhash: pindah.objek.visual_dhash,
                event_mulai: pindah.objek.event_mulai,
                event_akhir: pindah.objek.event_akhir,
                hold_with_prev: false,
                visual_hold_group_id: null,
              });
              donor.scene_id = `v${donor.video_id}_${donor.sumber_mulai.toFixed(1)}_${(donor.sumber_mulai + donor.sumber_durasi).toFixed(1)}`;
              trial[donorIdx] = donor as any;
            }
          }
          if (
            !relokasiBerhasil ||
            !kandidatBebasAntiUlangLokal(objek, idx, slots as any[])
          ) {
            continue;
          }
        }
        if (sumber) {
          slot.video_id = sumber.id;
          slot.video_file = sumber.file;
          slot.video_path = sumber.path;
          slot.kategori_media = sumber.role;
        } else {
          slot.video_file = c.entry.filename;
          slot.video_path = c.entry.media_key || c.entry.id;
        }
        slot.sumber_mulai = objek.sumber_mulai;
        slot.sumber_durasi = objek.sumber_durasi;
        slot.faktor_slowmo = Number(
          Math.min(1.35, Math.max(1, slot.durasi / Math.max(0.3, span))).toFixed(3)
        );
        if (c.ev?.event_label) {
          slot.event_label = c.ev.event_label;
          slot.isi_utama = c.ev.event_label;
          if (c.ev.shot_type) slot.jenis_bidikan = c.ev.shot_type;
        }
        const metaPasang = metaKeadaanLokal(c.entry, c.ev);
        const ocr = Array.isArray(metaPasang.visible_text_ocr)
          ? metaPasang.visible_text_ocr
          : [];
        if (ocr.length) slot.visible_text_ocr = ocr;
        else delete (slot as any).visible_text_ocr;
        slot.is_packaging_hero = Boolean(metaPasang.is_packaging_hero);
        Object.assign(slot, {
          unit: objek.unit,
          sceneKey: objek.sceneKey,
          rangkaian_lengkap: objek.rangkaian_lengkap,
          source_sha256: objek.source_sha256 || undefined,
          visual_dhash: objek.visual_dhash,
          dhash: objek.visual_dhash,
          event_mulai: c.mulai,
          event_akhir: c.akhir,
          keadaan_produk: nilaiPeng.keadaan,
          hold_with_prev: false,
          visual_hold_group_id: null,
        });
        slot.scene_id = `v${slot.video_id}_${slot.sumber_mulai.toFixed(1)}_${(slot.sumber_mulai + slot.sumber_durasi).toFixed(1)}`;
        slot.alasan = `Kata kunci “${utama.teksCocok}” terbukti: ${c.ev?.event_label || c.entry.filename}`;
        entry = c.entry;
        ev = c.ev;
        labelBukti = c.labelBukti;
        nilai = c.nilai;
        break;
      }
    }

    // Jangkar: puncak adegan mendarat di detik kata kunci diucapkan
    // (estimasi lokal), hanya geser di dalam event dan bebas bentrok.
    if (
      utama?.kekuatan === 'keras' &&
      utama.detikJangkar != null &&
      (nilai.status === 'terbukti' || nilai.status === 'pendukung') &&
      !slot.terkunci &&
      (slot as any).pengenalan_peran !== 'pengenalan_utama' &&
      entry &&
      ev &&
      ev.apex_start_frac != null &&
      ev.apex_end_frac != null
    ) {
      const vidDur = Math.max(0.5, Number(entry.durasi || 6));
      const evMulai = ev.start_frac * vidDur;
      const evAkhir = ev.end_frac * vidDur;
      const puncak = ((ev.apex_start_frac + ev.apex_end_frac) / 2) * vidDur;
      const span = Math.max(0.3, Number(slot.sumber_durasi || slot.durasi));
      const jangkarRel = Math.max(
        0,
        Math.min(slot.durasi, utama.detikJangkar - Number(slot.mulai || 0))
      );
      const diinginkan = Math.max(
        evMulai,
        Math.min(evAkhir - span, puncak - jangkarRel)
      );
      // Anti-ekor: jendela tidak melewati akhir event.
      if (
        diinginkan + span <= evAkhir + 0.01 &&
        Math.abs(diinginkan - slot.sumber_mulai) > 0.04 &&
        kandidatBebasAntiUlangLokal(
          { ...slot, sumber_mulai: Number(diinginkan.toFixed(3)) },
          idx,
          slots as any[]
        )
      ) {
        slot.sumber_mulai = Number(diinginkan.toFixed(3));
        slot.apex_sync_offset_ms = Math.round(
          (slot.sumber_mulai + jangkarRel - puncak) * 1000
        );
        slot.apex_terdeteksi = true;
        slot.scene_id = `v${slot.video_id}_${slot.sumber_mulai.toFixed(1)}_${(slot.sumber_mulai + slot.sumber_durasi).toFixed(1)}`;
      }
    }

    const statusPer = new Map<string, StatusBuktiKataKunci>();
    for (const k of kataKunci) {
      statusPer.set(
        k.id,
        nilaiKandidatBuktiKataKunci({
          kataKunci: k,
          labelBuktiAdegan: labelBukti,
          segmen,
        }).status
      );
    }
    Object.assign(
      slot,
      fieldKataKunciSlotLokal({
        kataKunci,
        utama,
        status: nilai.status,
        labelBuktiVisual: labelBukti.map((l) => l.label),
        statusPerKataKunci: statusPer,
      })
    );
    if (kataKunci.length > 0) {
      slot.label_bukti = Array.from(
        new Set([
          ...kataKunci.map((k) => k.id),
          ...(slot.label_bukti || []),
        ])
      ).slice(0, 4);
    }

    if (!utama || utama.kekuatan !== 'keras') return;
    const pesanBelum = `Belum ada visual yang membuktikan kata kunci “${utama.teksCocok}” (${utama.label.toLowerCase()}). ${utama.saranShot}`;
    if (nilai.status === 'belum_ada') {
      slot.footage_kurang = true;
      slot.unmatched_visual_gap = true;
      // Jangan timpa alasan reveal yang sudah ada; gabungkan.
      const alasanLama = String(slot.missing_reason || '').trim();
      slot.missing_reason =
        alasanLama && !/kata kunci/i.test(alasanLama)
          ? `${alasanLama} ${pesanBelum}`
          : pesanBelum;
      slot.gap_hint = slot.missing_reason;
      if (!slot.suggested_shot_to_record) {
        slot.suggested_shot_to_record = utama.saranShot;
      }
      slot.status_bukti = 'perlu_cek';
      hints.push(pesanBelum);
    } else if (nilai.status === 'pendukung') {
      slot.catatan_bukti = `Visual baru pendukung untuk kata kunci “${utama.teksCocok}”; bukti ${utama.label.toLowerCase()} belum terlihat. ${utama.saranShot}`;
      if (/kata kunci/i.test(String(slot.missing_reason || ''))) {
        delete (slot as any).footage_kurang;
        delete (slot as any).unmatched_visual_gap;
        delete (slot as any).missing_reason;
        delete (slot as any).gap_hint;
      }
      if (slot.status_bukti === 'kuat') slot.status_bukti = 'cukup';
    } else if (nilai.status === 'terbukti') {
      slot.status_bukti = 'kuat';
      if (/kata kunci/i.test(String(slot.missing_reason || ''))) {
        delete (slot as any).footage_kurang;
        delete (slot as any).unmatched_visual_gap;
        delete (slot as any).missing_reason;
        delete (slot as any).gap_hint;
        if (slot.suggested_shot_to_record === utama.saranShot) {
          delete (slot as any).suggested_shot_to_record;
        }
      }
    }
  });
  return Array.from(new Set(hints));
}

export function buildLocalRencanaForVideo(params: {
  campaign: CampaignConfig;
  video: LocalVideoRecord;
  voEntry: LocalLedgerRecord | null;
  voDuration: number;
  scriptText: string;
  srtText?: string;
  blueprint?: GagaswaraScriptBlueprint;
  sourceEntries: LocalLedgerRecord[];
  bgmFiles: string[];
  audioAnalysis?: AudioSpeechAnalysis | null;
  rerollOptions?: LocalRerollOptions | null;
  cueSemanticSimMatrix?: number[][] | null;
  segmentSemanticSimMatrix?: number[][] | null;
  cueSemanticSimByKey?: Array<Record<string, number>> | null;
  segmentSemanticSimByKey?: Array<Record<string, number>> | null;
  bgmBeats?: { beats: number[]; bpm: number | null } | null;
  storyBeats?: Array<{
    slot_idx: number;
    target_mood?: EmotionMood;
    target_energy?: number;
    visual_metaphor?: string;
    contrast_role?: VisualContrastRole;
    transition_hint?: TransitionHint;
    visual_contract?: VisualRequirementContract;
  }> | null;
  narrativeGenre?: NarrativeGenre | null;
  /**
   * Pemotongan slot per jeda napas/informasi (Gelombang 5 irisan B).
   * Default true; false = grouping/merge perilaku lama persis.
   */
  breathCutsEnabled?: boolean;
  /** Saklar mesin perencana Gelombang 14; default lama. */
  mesinPerencana?: 'lama' | 'baru';
}): { rencana: Rencana; validasi: ValidasiResult } {
  const {
    campaign,
    video,
    voEntry,
    scriptText,
    srtText,
    blueprint,
    sourceEntries,
    bgmFiles,
    audioAnalysis = null,
    rerollOptions = null,
    cueSemanticSimMatrix = null,
    segmentSemanticSimMatrix = null,
    cueSemanticSimByKey = null,
    segmentSemanticSimByKey = null,
    bgmBeats = null,
    storyBeats = null,
    narrativeGenre: overrideNarrativeGenre = null,
    breathCutsEnabled = true,
  } = params;
  const mesinPerencana = normalisasiMesinPerencana(params.mesinPerencana);
  const mesinBaru = mesinPerencana === 'baru';
  const rerollPriorMap = new Map<
    number,
    { videoId: number; sumberMulai: number; arahZoom?: 'in' | 'out' }
  >();
  if (rerollOptions?.priorSignatures?.length) {
    for (const sig of rerollOptions.priorSignatures) {
      rerollPriorMap.set(Number(sig.slotIdx), {
        videoId: Number(sig.videoId),
        sumberMulai: Number(sig.sumberMulai || 0),
        arahZoom: sig.arahZoom,
      });
    }
  }
  const durAudio = Math.max(3, Number(params.voDuration || voEntry?.durasi || 15));
  const rawCues = parseSrtCues(srtText);
  const audioConfidenceHigh = blueprint?.srt_method !== 'client_fallback';
  const cues =
    rawCues.length > 0
      ? realignCuesToSpeechIntervals(rawCues, audioAnalysis, durAudio)
      : rawCues;

  const entryByVideoId = new Map<number, LocalLedgerRecord>();
  const videoSumber = sourceEntries.map((entry, idx) => {
    const id = idx + 1;
    entryByVideoId.set(id, entry);
    return {
      id,
      file: entry.filename,
      path: entry.media_key || entry.id,
      durasi: Math.max(1.5, Number(entry.durasi || 6)),
      role: entry.media_role || (entry.bucket === 'detail' ? 'detail' : entry.bucket === 'demo' ? 'demo' : 'umum'),
    };
  });

  const productBrandTokens = normalizeLocalProductTokens(campaign.nama_produk || campaign.title);
  const properBrandTokens = extractBrandProperTokens(campaign.nama_produk || campaign.title);
  const manualFeedbackRules = loadLocalManualSwapFeedback();
  // Pembelajaran swap berpola struktur/bagian/aksi; kosong/nonaktif = bias 0.
  const swapLearningState = loadSwapLearningState();
  const totalUniqueSourceDuration = videoSumber.reduce((acc, v) => acc + Math.max(0, Number(v.durasi || 0)), 0);
  let footageShortageReuse = false;
  // Pool kandidat per segmen tahap 4 untuk QC coverage pra-render final.
  const qcPoolBySegmentLocal = new Map<string, CoverageQcCandidateInput[]>();

  const slots: SlotRencana[] = [];

  if (videoSumber.length > 0 && cues.length > 0) {
    // Role-aware Visual Continuity Merging:
    // - Hook stays snappy (dynamic 1.0-1.6s beats)
    // - Demo/Solusi/Bukti hold comfortably across related cues (2.6-5.0s) so video stays calm & legible
    const maxAudioEnd = Math.max(durAudio, cues[cues.length - 1].end);
    const segs = blueprint?.segments || [];
    // Cue map basi (panjang beda dari cue SRT saat ini) diabaikan,
    // bukan diinterpolasi — interpolasi menggeser reveal ke segmen
    // demo/masalah yang salah.
    const cueSegMapMentah = blueprint?.cue_segment_map || [];
    const cueSegMap =
      cueSegMapMentah.length === cues.length ? cueSegMapMentah : [];
    const ritme = campaign.ritme_editing || 'standar';
    const hasPackagingAssets = sourceEntries.some(
      (e) =>
        e.usable !== false &&
        (e.is_packaging_hero || (e.brand_visibility_score ?? 0) >= 0.6 || (e.visible_text_ocr?.length ?? 0) > 0)
    );
    const silences = audioAnalysis?.silences || [];

    interface GroupedScene {
      start: number;
      end: number;
      texts: string[];
      cues: AlignSrtCue[];
      segIdx: number;
      role: string;
      emotionTone: EmotionMood;
      energyScore: number;
      dramaticPauseAfter: boolean;
      contrastRole: VisualContrastRole;
      transitionIn: TransitionHint;
      isHookSubSlot?: boolean;
      // Metadata splitter jeda napas/informasi (Gelombang 5 irisan B).
      parent_indeks?: number;
      sub_indeks?: number;
      breath_before_sec?: number;
      alasan_potong?: string;
      breath_crossed?: boolean;
    }

    const groups: GroupedScene[] = [];
    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i];
      const segIdx =
        segs.length > 0
          ? cueSegMap.length === cues.length && cueSegMap[i] != null
            ? Math.max(0, Math.min(segs.length - 1, Number(cueSegMap[i])))
            : Math.min(
                  segs.length - 1,
                  Math.floor((i / cues.length) * segs.length)
                )
          : -1;
      const seg = segIdx >= 0 ? segs[segIdx] : undefined;
      const cueRole = inferRoleFromIndex(i, cues.length, seg?.segment_name, cue.text);
      const cueMood = inferLocalSlotMood(cue.text, cueRole, i);
      const bpEnergyVal =
        seg?.target_energy === 'high' ? 8.5 : seg?.target_energy === 'low' ? 3.5 : seg?.target_energy === 'medium' ? 6 : null;
      const cueWordCount = cue.text.trim().split(/\s+/).filter(Boolean).length;
      const cueProsody = computeLocalWindowProsody(audioAnalysis, cue.start, cue.end, { wordCount: cueWordCount });
      const baseMoodEnergy = bpEnergyVal != null ? (cueMood.energy_score + bpEnergyVal) * 0.5 : cueMood.energy_score;
      const cueEnergy = cueProsody ? Math.round((baseMoodEnergy + cueProsody.energyScore) * 0.5) : Math.round(baseMoodEnergy);
      const cuePauseAfter = Boolean(cueProsody?.dramaticPauseAfter);

      const current = groups[groups.length - 1];
      if (!current) {
        groups.push({
          start: cue.start,
          end: cue.end,
          texts: [cue.text],
          cues: [cue],
          segIdx,
          role: cueRole,
          emotionTone: cueMood.emotion_tone,
          energyScore: cueEnergy,
          dramaticPauseAfter: cuePauseAfter,
          contrastRole: cueMood.contrast_role,
          transitionIn: cueMood.transition_in,
        });
        continue;
      }

      const currentDur = current.end - current.start;
      const combinedDur = cue.end - current.start;
      const prevText = current.texts[current.texts.length - 1] || '';
      const prevTrimmed = prevText.trim();
      const prevWords = prevTrimmed.split(/\s+/).filter(Boolean);
      const prevLastWord = prevWords[prevWords.length - 1] || '';
      const endsSentence = /[.!?]["']?$/.test(prevTrimmed);
      const endsCommaPause = /[,;:—]["']?$/.test(prevTrimmed);
      const hasSilenceAtBoundary = silences.some(
        (s) => s.end > s.start + 0.075 && current.end >= s.start - 0.14 && current.end <= s.end + 0.14
      );
      const danglingTail = !endsSentence && !endsCommaPause && isDanglingTailWord(prevLastWord);
      // Guard anti-menyeberang jeda napas: jeda akustik >= 0.22 dtk di batas
      // mengalahkan keepWholeSentence/minHold, kecuali salah satu sisi
      // < 0.9 dtk atau teks menggantung (jeda ragu di tengah frasa).
      const breathBlocksMerge =
        breathCutsEnabled &&
        !danglingTail &&
        currentDur >= 0.9 &&
        cue.end - cue.start >= 0.9 &&
        (adaJedaNapasDiBatas(silences, current.end, 0.22) ||
          adaJedaNapasDiBatas(silences, cue.start, 0.22));

      const segChanged = segIdx >= 0 && current.segIdx >= 0 && segIdx !== current.segIdx;
      const roleChanged =
        cueRole !== current.role &&
        !(
          (cueRole === 'demo' || cueRole === 'bukti') &&
          (current.role === 'demo' || current.role === 'bukti') &&
          currentDur < 2.2
        );

      const curSeg = current.segIdx >= 0 ? segs[current.segIdx] : undefined;
      const budget = computeDynamicPacingBudget({
        roleOrSegment: curSeg?.segment_name || current.role,
        fasePacing: current.role === 'hook' ? 'opening' : current.role === 'cta' ? 'closing' : 'body',
        ritme,
        text: current.texts.join(' '),
        durationSec: currentDur,
        energyScore: current.energyScore,
        emotionTone: current.emotionTone,
        dramaticPauseAfter: current.dramaticPauseAfter,
        hasOcrOrPackaging: hasPackagingAssets && (current.role === 'demo' || current.role === 'bukti'),
        isDetailTexture: current.role === 'bukti',
      });

      const isHookMerge =
        current.role === 'hook' &&
        ((currentDur < Math.max(1.25, budget.minHold) || cue.end - cue.start < 0.9) || danglingTail || (!endsSentence && combinedDur <= 3.6)) &&
        combinedDur <= Math.max(3.6, budget.maxHold + 1.1);

      // Keep complete VisualIdeaBlock sentences intact BEFORE heuristic cue-role boundaries split mid-sentence.
      const keepWholeSentence =
        !endsSentence &&
        !segChanged &&
        (!endsCommaPause || combinedDur <= 6.2) &&
        combinedDur <= Math.max(6.8, budget.maxHold + 2.0);

      const shouldMerge =
        !breathBlocksMerge &&
        (isHookMerge ||
          (danglingTail && combinedDur <= budget.maxHold + 1.5) ||
          keepWholeSentence ||
          (!segChanged &&
            !roleChanged &&
            current.role !== 'hook' &&
            combinedDur <= budget.maxHold &&
            (currentDur < budget.minHold ||
              (!endsSentence && !hasSilenceAtBoundary) ||
              cue.end - cue.start < 1.15)));

      if (!shouldMerge) {
        groups.push({
          start: cue.start,
          end: cue.end,
          texts: [cue.text],
          cues: [cue],
          segIdx,
          role: cueRole,
          emotionTone: cueMood.emotion_tone,
          energyScore: cueEnergy,
          dramaticPauseAfter: cuePauseAfter,
          contrastRole: cueMood.contrast_role,
          transitionIn: cueMood.transition_in,
        });
      } else {
        current.end = Math.max(current.end, cue.end);
        current.texts.push(cue.text);
        current.cues.push(cue);
        current.energyScore = Math.round((current.energyScore + cueEnergy) * 0.5);
        current.dramaticPauseAfter = cuePauseAfter;
        const mergedJoined = current.texts.join(' ');
        const segForCur = current.segIdx >= 0 ? segs[current.segIdx] : undefined;
        current.role = inferRoleFromIndex(groups.length - 1, Math.max(groups.length + 1, 3), segForCur?.segment_name, mergedJoined);
      }
    }

    // Refine intermediate group boundaries to snap into genuine acoustic silence gaps within ±0.45s
    if (silences.length > 0 && groups.length > 1) {
      for (let gIdx = 0; gIdx < groups.length - 1; gIdx++) {
        const gA = groups[gIdx];
        const gB = groups[gIdx + 1];
        const curCut = gA.end;
        let bestSil: { start: number; end: number } | null = null;
        let bestDist = 0.45;
        for (const s of silences) {
          const mid = (s.start + s.end) * 0.5;
          const d = Math.abs(mid - curCut);
          if (d < bestDist && mid > gA.start + 0.95 && mid < gB.end - 0.95) {
            bestDist = d;
            bestSil = s;
          }
        }
        if (bestSil) {
          const preSpeechCut = Number(
            Math.max(bestSil.start + 0.02, bestSil.end - 0.04).toFixed(3)
          );
          gA.end = preSpeechCut;
          gB.start = preSpeechCut;
        }
      }
    }

    // Action-First Hook Gate: split opening Hook ONLY when >=2 distinct angles exist AND a natural pause/syntax cut exists
    const distinctAngleCount = countDistinctLocalVisualAngles(sourceEntries);
    if (groups.length >= 2 && ritme !== 'santai' && distinctAngleCount >= 2) {
      const g0 = groups[0];
      const dur0 = g0.end - g0.start;
      const joined0 = g0.texts.join(' ').trim();
      const words0 = joined0.split(/\s+/).filter(Boolean);
      const hookBudget = computeDynamicPacingBudget({
        roleOrSegment: 'hook',
        fasePacing: 'opening',
        ritme,
        text: joined0,
        durationSec: dur0,
        energyScore: g0.energyScore,
        emotionTone: g0.emotionTone,
      });
      if (g0.role === 'hook' && dur0 >= Math.max(2.55, hookBudget.targetHold + 0.85) && words0.length >= 6) {
        const g0Timings = buildLocalWordTimings(joined0, g0.start, g0.end, audioAnalysis?.silences, audioAnalysis?.intervals);
        const cutCand = findBestNaturalCutPoint({
          words: words0,
          kataTimings: g0Timings,
          silences,
          segStart: g0.start,
          segEnd: g0.end,
          targetTime: g0.start + dur0 * 0.5,
          minTime: g0.start + 0.9,
          maxTime: g0.end - 0.9,
        });
        if (cutCand && cutCand.wordSplitIdx > 0 && cutCand.wordSplitIdx < words0.length) {
          const midT = cutCand.splitTime;
          const t1 = words0.slice(0, cutCand.wordSplitIdx).join(' ');
          const t2 = words0.slice(cutCand.wordSplitIdx).join(' ');
          const m1 = inferLocalSlotMood(t1, 'hook', 0);
          const m2 = inferLocalSlotMood(t2, 'hook', 1);
          groups.splice(
            0,
            1,
            {
              start: g0.start,
              end: midT,
              texts: [t1],
              cues: [{ index: 1, start: g0.start, end: midT, text: t1 }],
              segIdx: g0.segIdx,
              role: 'hook',
              emotionTone: m1.emotion_tone,
              energyScore: g0.energyScore,
              dramaticPauseAfter: false,
              contrastRole: m1.contrast_role,
              transitionIn: 'hard_cut',
              isHookSubSlot: true,
            },
            {
              start: midT,
              end: g0.end,
              texts: [t2],
              cues: [{ index: 2, start: midT, end: g0.end, text: t2 }],
              segIdx: g0.segIdx,
              role: 'hook',
              emotionTone: m2.emotion_tone,
              energyScore: g0.energyScore,
              dramaticPauseAfter: g0.dramaticPauseAfter,
              contrastRole: m2.contrast_role,
              transitionIn: 'hard_cut',
              isHookSubSlot: true,
            }
          );
        }
      }
    }

    // Merge tiny trailing/intermediate non-hook micro-scenes (< 0.95s) into neighbor
    for (let idx = groups.length - 1; idx >= 0; idx--) {
      if (groups.length <= 2) break;
      const g = groups[idx];
      if (g.role === 'hook' || g.end - g.start >= 0.95) continue;
      const prev = idx > 0 ? groups[idx - 1] : null;
      const prevBudget = prev
        ? computeDynamicPacingBudget({
            roleOrSegment: prev.role,
            ritme,
            text: prev.texts.join(' '),
            energyScore: prev.energyScore,
            emotionTone: prev.emotionTone,
          })
        : null;
      if (
        prev &&
        prev.role !== 'hook' &&
        (prev.segIdx < 0 || g.segIdx < 0 || prev.segIdx === g.segIdx) &&
        prevBudget &&
        g.end - prev.start <= prevBudget.maxHold + 1.0 &&
        // Jangan satukan lagi melewati jeda napas bila kedua sisi >= 0.9 dtk.
        !(
          breathCutsEnabled &&
          prev.end - prev.start >= 0.9 &&
          g.end - g.start >= 0.9 &&
          adaJedaNapasDiBatas(silences, prev.end, 0.22)
        )
      ) {
        prev.end = g.end;
        prev.texts.push(...g.texts);
        prev.cues.push(...g.cues);
        groups.splice(idx, 1);
      }
    }

    // Pecah group per jeda napas & informasi baru sebelum beam search
    // (Gelombang 5 irisan B): group yang menyeberangi jeda interior,
    // memuat dua informasi, atau monoton > 4 dtk menjadi sub-slot yang
    // mewarisi segmen/role induk. Timing kata dibangun ulang per sub-slot
    // dari cue tunggal di bawah (buildLocalWordTimings per cue).
    if (breathCutsEnabled && groups.length > 0) {
      const units = groups.map((g) => ({
        mulai: g.start,
        akhir: g.end,
        teks: g.texts.join(' ').trim(),
        grp: g,
      }));
      const pecahan = pecahSlotPerJedaDanInformasi(units, silences, {
        ambangJeda: 0.22,
        minChild: 0.9,
        maxHold: 4.0,
        enabled: breathCutsEnabled,
      });
      const jumlahPerParent = new Map<number, number>();
      pecahan.forEach((p) => {
        jumlahPerParent.set(p.parent_indeks, (jumlahPerParent.get(p.parent_indeks) || 0) + 1);
      });
      const groupsBaru: GroupedScene[] = pecahan.map((p) => {
        const induk = p.grp as GroupedScene;
        const terakhir =
          p.sub_indeks === (jumlahPerParent.get(p.parent_indeks) || 1) - 1;
        return {
          start: p.mulai,
          end: p.akhir,
          texts: [p.teks],
          // Indeks cue asal dipertahankan agar cueSemanticSimByKey tetap
          // memetakan sub-slot ke embedding cue induknya.
          cues: [{ index: induk.cues[0]?.index ?? p.parent_indeks + 1, start: p.mulai, end: p.akhir, text: p.teks }],
          segIdx: induk.segIdx,
          role: induk.role,
          emotionTone: induk.emotionTone,
          energyScore: induk.energyScore,
          dramaticPauseAfter: terakhir ? induk.dramaticPauseAfter : false,
          contrastRole: induk.contrastRole,
          transitionIn: p.sub_indeks > 0 ? 'hard_cut' : induk.transitionIn,
          isHookSubSlot: induk.isHookSubSlot,
          parent_indeks: p.parent_indeks,
          sub_indeks: p.sub_indeks,
          breath_before_sec: p.breath_before_sec,
          alasan_potong: p.alasan_potong,
          breath_crossed: p.breath_crossed,
        };
      });
      groups.splice(0, groups.length, ...groupsBaru);
    }

    // Snap intermediate group boundaries to BGM beats (±0.22s) when BGM beats are present & active
    if (
      campaign.bgm_aktif !== false &&
      bgmBeats?.beats?.length &&
      groups.length > 1
    ) {
      for (let gIdx = 0; gIdx < groups.length - 1; gIdx++) {
        const gA = groups[gIdx];
        const gB = groups[gIdx + 1];
        const snapped = snapCutTimeToBgmBeats({
          cutTime: gA.end,
          minTime: gA.start + 0.95,
          maxTime: gB.end - 0.95,
          beatsBgm: bgmBeats.beats,
          silences,
          maxShiftSec: 0.22,
        });
        if (snapped.snapped) {
          gA.end = snapped.time;
          gB.start = snapped.time;
        }
      }
    }

    // Pecah multi kata kunci keras (Gelombang 13) sebelum penandaan
    // peran reveal: "bahannya adem, jahitannya rapi" menjadi dua
    // sub-slot berurutan, masing-masing dibuktikan visualnya sendiri.
    // Hook tetap general (tidak dipecah).
    {
      const kategoriKk =
        blueprint?.product_category || campaign.nama_produk || campaign.title;
      const groupsPecah: GroupedScene[] = [];
      groups.forEach((grp, gi) => {
        const segGrp = grp.segIdx >= 0 ? segs[grp.segIdx] : undefined;
        const teksGrp = grp.texts.join(' ').trim();
        const timingsGrp = grp.cues.flatMap((c) =>
          buildLocalWordTimings(c.text, c.start, c.end, audioAnalysis?.silences, audioAnalysis?.intervals)
        );
        const pecah =
          grp.role === 'hook' || gi === 0
            ? null
            : rencanaPecahKataKunciLokal({
                teks: teksGrp,
                mulai: grp.start,
                akhir: grp.end,
                kataTimings: timingsGrp,
                kategori: kategoriKk,
                merek: merekDisebutLokal(teksGrp, segGrp?.visual_direction, properBrandTokens),
                panduan: segGrp?.visual_direction || null,
                segmen: segGrp?.segment_name || grp.role,
              });
        if (!pecah) {
          groupsPecah.push(grp);
          return;
        }
        pecah.forEach((sub, si) => {
          groupsPecah.push({
            ...grp,
            start: sub.mulai,
            end: sub.akhir,
            texts: [sub.teks],
            cues: [
              {
                index: grp.cues[0]?.index ?? gi + 1,
                start: sub.mulai,
                end: sub.akhir,
                text: sub.teks,
              },
            ],
            parent_indeks: grp.parent_indeks ?? gi,
            sub_indeks: si,
            alasan_potong: 'kata_kunci_keras',
            transitionIn: si > 0 ? 'hard_cut' : grp.transitionIn,
            dramaticPauseAfter:
              si === pecah.length - 1 ? grp.dramaticPauseAfter : false,
          });
        });
      });
      groups.splice(0, groups.length, ...groupsPecah);
    }

    const SAFETY_BUFFER_SEC = 0.42;
    const avgSlotSpan = Math.max(1.8, durAudio / Math.max(2, groups.length));
    const expandedUnits = buildExpandedLocalUnits({
      videoSumber,
      entryByVideoId,
      targetUnitSpanSec: avgSlotSpan,
    });
    const usableHeroIds = new Set(
      expandedUnits
        .filter((u) => !u.isUnusable && (u.isScrollStopper || u.isPackagingHero))
        .map((u) => u.unitId)
    );
    const usableRoleSet = new Set(
      expandedUnits.filter((u) => !u.isUnusable).map((u) => u.src.role)
    );
    const hasBothDemoAndDetail =
      usableRoleSet.has('demo') && usableRoleSet.has('detail');

    // Slot pengenalan produk + cadangan unitnya (Gelombang 8): panduan
    // eksplisit lain (dipakai model/detail/CTA) dihormati modul A.
    // Sub-indeks urut di dalam segmen blueprint (bukan indeks global
    // / reset jeda napas); tanpa blueprint tiap group segmen sendiri.
    const hitungSubGroup = new Map<string, number>();
    const subPerGroup = groups.map((grp, i) => {
      const kunci = grp.segIdx >= 0 ? `seg:${grp.segIdx}` : `grp:${i}`;
      const sub = hitungSubGroup.get(kunci) || 0;
      hitungSubGroup.set(kunci, sub + 1);
      return sub;
    });
    const peranPerGroup = tandaiPeranPengenalanSlot(
      groups.map((grp, i) => {
        const seg = grp.segIdx >= 0 ? segs[grp.segIdx] : undefined;
        const teksGrp = grp.texts.join(' ').trim();
        // Tanpa blueprint: pillar/nama demo-masalah hasil inferRole
        // tidak diteruskan sebagai identitas segmen (memveto reveal);
        // teks VO diteruskan, reveal kuat jadi solusi dari teksnya.
        const revealTeks =
          !seg && teksRevealKuatLokal(teksGrp, i, groups.length);
        return {
          segmen_indeks: grp.segIdx >= 0 ? grp.segIdx : null,
          segmen_nama:
            seg?.original_segment_name ||
            seg?.segment_name ||
            (revealTeks ? 'PRODUCT REVEAL + CURIOSITY' : null),
          segmen_subtype:
            seg?.segment_subtype ||
            (revealTeks ? 'reveal_curiosity' : null),
          pillar: seg?.pillar || (revealTeks ? 'solusi_produk' : null),
          sub_indeks: subPerGroup[i],
          indeks: i,
          teks: teksGrp,
          visualDirection: seg?.visual_direction || null,
        };
      }),
      { aktif: revealAwalAktif() }
    ).map((h) => h.peran);
    const slotPengenalanFlags = peranPerGroup.map(
      (peran) => peran === 'pengenalan_utama'
    );
    const indeksPengenalanPertama = slotPengenalanFlags.indexOf(true);
    const merekPengenalan =
      indeksPengenalanPertama >= 0
        ? merekDisebutLokal(
            groups[indeksPengenalanPertama].texts.join(' '),
            segs[groups[indeksPengenalanPertama].segIdx]?.visual_direction,
            properBrandTokens
          )
        : null;
    const cadanganPengenalan = siapkanCadanganPengenalan({
      units: expandedUnits,
      jumlahSlotPengenalan: slotPengenalanFlags.filter(Boolean).length,
      merekDisebut: merekPengenalan,
    });

    interface BeamSlotCand extends UnifiedBeamCandidate {
      unit: ExpandedLocalUnit;
      rawScore: number;
      conceptHits: number;
      contradictionReason: string | null;
      modalityDeltaNorm: number;
      modalityReason: string | null;
      storyMetaphor: string | null;
      isHookBeat: boolean;
      isSolusiBeat: boolean;
      slotPillar: AffiliateStoryPillar;
      narrativeClass: ReturnType<typeof classifyNarrativeRoleDetailed>;
      clauseProfile: ReturnType<typeof classifyClauseIllustration>;
      joinedText: string;
      endSec: number;
      slotDur: number;
      clipSpan: number;
      grp: GroupedScene;
      seg: any;
      kataTimings: Array<{ kata: string; mulai: number; akhir: number }>;
      vocalStressTime: number;
      vocalStressWord: string | null;
      apexSyncOffsetMs?: number;
      anchorType: FourAnchorType;
      anchorStatus: 'valid' | 'perlu_perbaikan' | 'fleksibel';
      unmatchedVisualGap?: boolean;
      contractGapHint?: string | null;
      contractReason?: string | null;
      alignmentAudit: SlotAlignmentAudit;
      segmenSubtype: string;
      suggestedShot: string;
      slotPengenalan: boolean;
      nilaiPengenalan: NilaiPengenalanProduk;
      dicadangkanPengenalan: boolean;
      kataKunci: KataKunciTerdeteksi[];
      kataKunciUtama: KataKunciTerdeteksi | null;
      kataKunciStatus: StatusBuktiKataKunci | null;
      kataKunciSkor: number;
      labelBuktiVisual: string[];
    }

    const slotMetaList: UnifiedBeamSlotMeta[] = [];
    const scoredMatrix: BeamSlotCand[][] = [];

    groups.forEach((grp, i) => {
      const seg = grp.segIdx >= 0 ? segs[grp.segIdx] : undefined;
      const endSec = i === groups.length - 1 ? Number(Math.max(grp.end, maxAudioEnd).toFixed(3)) : grp.end;
      const slotDur = Math.max(0.6, endSec - grp.start);
      const role = grp.role;
      const joinedText = grp.texts.join(' ').trim();
      const joinedLower = joinedText.toLowerCase();
      const kataTimings = grp.cues.flatMap((c) =>
        buildLocalWordTimings(c.text, c.start, c.end, audioAnalysis?.silences, audioAnalysis?.intervals)
      );
      const vocalStress = extractVocalStressTimeFromTextAndTimings({
        text: joinedText,
        slotStart: grp.start,
        slotEnd: endSec,
        wordTimings: kataTimings,
        prosody200ms: audioAnalysis?.prosody200ms,
        productName: campaign.nama_produk || campaign.title,
      });
      const vocalStressRel = Math.max(
        0.08,
        Math.min(slotDur - 0.08, vocalStress.vocalStressTime - grp.start)
      );
      const clauseProfile = classifyClauseIllustration(
        joinedText,
        seg?.segment_name || role,
        seg?.visual_direction || ''
      );
      const mentionsBrandToken = Array.from(properBrandTokens).some((tok) => joinedLower.includes(tok));
      const isHookBeat = role === 'hook' || i === 0;
      const explicitSolusiCue =
        /\b(solusi|solusinya|kenalin|perkenalkan|rekomendasi|kemasan|merek|brand|nametag|name\s*tag|produk_hero)\b/i.test(
          `${seg?.segment_name || ''} ${seg?.visual_direction || ''}`
        ) ||
        /\b(solusi|solusinya|kenalin|pakai aja|cukup pakai|varian|kemasan|botol|merek|brand|label|name\s*tag|nametag)\b/i.test(
          joinedLower
        ) ||
        clauseProfile.requiresReadableBrand;
      const isSolusiBeat =
        !isHookBeat &&
        (explicitSolusiCue ||
          role === 'solusi' ||
          (mentionsBrandToken && clauseProfile.intent !== 'demonstration'));
      const faseInit = role === 'hook' ? 'opening' : role === 'cta' ? 'closing' : 'body';
      const pillarInfo = classifyAffiliateStoryPillar({
        text: joinedText,
        roleOrSegment: seg?.segment_name || role,
        fasePacing: faseInit,
        isFirstSlot: i === 0,
        isLastSlot: i === groups.length - 1,
        productName: campaign.nama_produk || campaign.title,
        indexRatio: i / Math.max(1, groups.length - 1),
      });
      const slotPillar: AffiliateStoryPillar = seg?.pillar || pillarInfo.pillar;
      const narrativeClass = classifyNarrativeRoleDetailed(
        joinedText,
        seg?.segment_name || role,
        seg?.visual_direction || ''
      );
      const preferDetail =
        seg?.required_shot_type === 'close-up' ||
        (slotPillar === 'penjelasan_produk'
          ? pillarInfo.prefersMode === 'detail'
          : narrativeClass.preferredMode === 'detail' ||
            (narrativeClass.preferredMode === 'hybrid' && (isHookBeat || role === 'bukti' || role === 'cta' || isSolusiBeat)));
      const sbTargetIdx =
        grp.segIdx >= 0 && segs.length > 0
          ? grp.segIdx
          : Math.max(0, Number(grp.cues[0]?.index || i + 1) - 1);
      const sbRow =
        storyBeats?.find((b) => b.slot_idx === i) ||
        storyBeats?.find((b) => b.slot_idx === sbTargetIdx);
      if (sbRow) {
        if (sbRow.target_mood) grp.emotionTone = sbRow.target_mood;
        if (typeof sbRow.target_energy === 'number' && Number.isFinite(sbRow.target_energy)) {
          grp.energyScore = Math.max(1, Math.min(10, Math.round(sbRow.target_energy)));
        }
        if (sbRow.contrast_role) grp.contrastRole = sbRow.contrast_role;
        if (sbRow.transition_hint && i > 0) grp.transitionIn = sbRow.transition_hint;
      } else if (seg?.target_emotion) {
        grp.emotionTone = seg.target_emotion as EmotionMood;
      }
      const storyMetaphor = sbRow?.visual_metaphor?.trim() || null;
      const slotTokens = tokenizeLocalText(`${joinedText} ${seg?.visual_direction || ''} ${storyMetaphor || ''}`);
      const slotConceptSet = expandSharedSemanticTokens([
        ...slotTokens,
        ...clauseProfile.metaphorProxyTokens,
        ...(blueprint?.daftar_bukti || []).flatMap((b) => tokenizeLocalText(b)),
      ]);

      const isCorePillar =
        isHookBeat ||
        isSolusiBeat ||
        slotPillar === 'solusi_produk' ||
        slotPillar === 'penutup' ||
        (slotPillar === 'penjelasan_produk' && (preferDetail || role === 'bukti'));

      const segmenSubtype =
        seg?.segment_subtype ||
        deriveSegmentSubtype({
          segmentName: seg?.original_segment_name || seg?.segment_name || role,
          visualDirection: seg?.visual_direction,
          spokenDialogue: seg?.spoken_dialogue || joinedText,
        });
      const groupAnchor = resolveFourAnchorType({
        slotIdx: i,
        totalSlots: groups.length,
        pillar: slotPillar,
        peranAlur: role,
        segmenNama: seg?.segment_name || role,
        fasePacing: faseInit,
        teks: joinedText,
      });
      const merekDisebutSlotAwal = merekDisebutLokal(
        joinedText,
        seg?.visual_direction,
        properBrandTokens
      );
      const kategoriKataKunciSlot =
        blueprint?.product_category || campaign.nama_produk || campaign.title;
      const kataKunciSlot = ekstrakKataKunciSlotLokal({
        teks: joinedText,
        kataTimings,
        mulai: grp.start,
        akhir: endSec,
        kategori: kategoriKataKunciSlot,
        merek: merekDisebutSlotAwal,
        panduan: seg?.visual_direction || null,
        segmen: seg?.segment_name || role,
      });
      const kataKunciUtamaSlot = pilihKataKunciUtama(kataKunciSlot);
      slotMetaList.push({
        anchorType: groupAnchor,
        hardGateStrict: groupAnchor !== 'PENDUKUNG',
        isPriorityHeroSlot: isHookBeat || isSolusiBeat || slotPillar === 'solusi_produk' || slotPillar === 'penutup',
        isOpeningMicroCut: i === 0 || Boolean(grp.isHookSubSlot),
        isSegmentSwitch: i > 0 && grp.segIdx >= 0 && groups[i - 1]?.segIdx !== grp.segIdx,
        preferDetail,
        preferDemo: !preferDetail,
        pillar: slotPillar,
        isCorePillar,
        segmentIndex: grp.segIdx >= 0 ? grp.segIdx : null,
        allowProductAbsent:
          seg?.must_show_product === false ||
          /\b(masalah|problem|pain)\b/i.test(String(role || '')),
        clauseIntent: clauseProfile.intent,
        narrationText: joinedText,
        visualDirection: seg?.visual_direction || null,
        pengenalanPeran: peranPerGroup[i],
        segmenNama: seg?.original_segment_name || seg?.segment_name || role,
        segmenSubtype: segmenSubtype,
        pengenalanSubIndeks: subPerGroup[i],
        slotPengenalanProduk: peranPerGroup[i] === 'pengenalan_utama',
        merekDisebut: merekDisebutSlotAwal,
        slotIndex: i,
      });
      // Field kata kunci untuk gerbang beam bersama (toleran: meta
      // lama tanpa field ini tetap sah).
      Object.assign(slotMetaList[slotMetaList.length - 1], {
        kataKunci: kataKunciSlot.map((k) => k.id),
        kataKunciUtama: kataKunciUtamaSlot?.id || null,
        kataKunciUtamaId: kataKunciUtamaSlot?.id || null,
        kataKunciLabel: kataKunciUtamaSlot?.teksCocok || null,
        kataKunciKekuatan: kataKunciUtamaSlot?.kekuatan || null,
        kataKunciSaran: kataKunciUtamaSlot?.saranShot || null,
        kataKunciJangkarDetik: kataKunciUtamaSlot?.detikJangkar ?? null,
        kataKunciLabelBukti: kataKunciUtamaSlot?.labelBukti || [],
      });

      const maksudKlausaSlot = klasifikasiMaksudKlausa({
        teksKlausa: joinedText,
        panduanVisual: seg?.visual_direction || '',
        pilar: slotPillar,
      }).maksud;
      const slotPengenalan = slotPengenalanFlags[i];
      const merekDisebutSlot = merekDisebutSlotAwal;
      // Jangkar kata kunci keras menggantikan stres vokal sebagai
      // titik mendarat puncak adegan (estimasi timing lokal).
      const jangkarRelSlot =
        kataKunciUtamaSlot?.kekuatan === 'keras' &&
        kataKunciUtamaSlot.detikJangkar != null &&
        !isHookBeat &&
        !slotPengenalan
          ? Math.max(
              0.08,
              Math.min(
                slotDur - 0.08,
                kataKunciUtamaSlot.detikJangkar - grp.start
              )
            )
          : null;

      const slotCands: BeamSlotCand[] = expandedUnits.map((unit) => {
        const src = unit.src;
        const entry = unit.entry;
        const subEv = unit.subEvent;
        const nilaiPengenalan = nilaiPengenalanLokal({
          entry,
          ev: subEv,
          merekDisebut: merekDisebutSlot,
          panduanVisual: seg?.visual_direction || null,
          teksKlausa: joinedText,
        });
        const dicadangkanPengenalan = cadanganPengenalan.unitIds.has(unit.unitId);
        const labelBuktiKandidat = labelBuktiUnitLokal({
          entry,
          ev: subEv,
          merek: merekDisebutSlot || kataKunciUtamaSlot?.merek || null,
          kategori: kategoriKataKunciSlot,
        });
        const nilaiKataKunci = nilaiKataKunciKandidatLokal({
          kataKunci: kataKunciSlot,
          utama: kataKunciUtamaSlot,
          labelBukti: labelBuktiKandidat,
          segmen: seg?.segment_name || role,
          hook: isHookBeat,
        });
        // Jendela mikro pengenalan: mulai di awal rangkaian event,
        // berhenti di akhir event (sebelum dipakai) sebatas metadata.
        const jendelaMikro =
          slotPengenalan && nilaiPengenalan.lolos
            ? bentukJendelaUnboxingMikro({
                mulai: unit.startSec,
                akhir: unit.endSec,
                awalRangkaian: unit.startSec,
                puncak: unit.apexPeakSec,
                durasiTarget: slotDur,
              })
            : null;
        const clipSpan = jendelaMikro
          ? Math.max(
              0.5,
              Math.min(
                Math.min(src.durasi, Math.max(0.6, slotDur)),
                Math.max(0.5, jendelaMikro.akhir - jendelaMikro.mulai)
              )
            )
          : Math.min(src.durasi, Math.max(0.6, slotDur));
        const maxVidStart = Math.max(0, src.durasi - clipSpan);
        const alignedOffset = computeAlignedSlotClipOffset({
          unitStart: unit.startSec,
          unitEnd: unit.endSec,
          slotDuration: clipSpan,
          isOpeningHook: i === 0 || role === 'hook',
          prosodySyncEnabled: true,
          vocalStressRel: jangkarRelSlot ?? vocalStressRel,
          isActionPeak: unit.isActionPeak,
          apexStart: unit.apexStartSec,
          apexEnd: unit.apexEndSec,
          apexPeakT: unit.apexPeakSec,
          peakMotionOffset: unit.peakMotionOffset,
          gerakAwal: subEv?.motion_score ?? entry?.motion_score ?? null,
          preferActionOrDemo: clauseProfile.requiresMotionAction || src.role === 'demo',
        });
        const startOffset = jendelaMikro
          ? Number(
              Math.max(0, Math.min(maxVidStart, jendelaMikro.mulai)).toFixed(3)
            )
          : Number(
              Math.max(0, Math.min(maxVidStart, alignedOffset.startOffset)).toFixed(3)
            );
        const apexSyncOffsetMs = alignedOffset.apexSyncOffsetMs;

        let sc = unit.isUnusable ? -950 : 200;
        // Kata kunci: keras hanya pembukti, lunak hanya bonus.
        if (!unit.isUnusable) sc += nilaiKataKunci.delta;
        // Pengenalan produk: kandidat lolos (terbungkus/dikeluarkan/
        // baru dibuka/merek, merek cocok tertinggi) menang; kandidat
        // gagal ditolak di filter akhir selama ada yang lolos. Unit
        // cadangan tidak boleh habis slot lain. Slot sesudah
        // pengenalan menjaga kesinambungan warna/varian kemasan.
        if (slotPengenalan) {
          sc += nilaiPengenalan.lolos
            ? 260 +
              nilaiPengenalan.skor * 2 +
              tierPengenalanLokal(nilaiPengenalan) * 120 +
              subRankKeadaanPengenalanLokal(nilaiPengenalan) * 2
            : -320;
        } else if (dicadangkanPengenalan) {
          sc -= 420;
        } else if (
          (nilaiPengenalan.rangkaianLengkap ||
            tierPengenalanLokal(nilaiPengenalan) >= 3) &&
          revealAwalAktif()
        ) {
          sc -= peranPerGroup[i] === 'pengenalan_lanjutan' ? 380 : 320;
        }
        if (
          indeksPengenalanPertama >= 0 &&
          i === indeksPengenalanPertama + 1 &&
          cadanganPengenalan.metaTerbaik &&
          !cekKesinambunganKemasan(
            cadanganPengenalan.metaTerbaik,
            metaKeadaanLokal(entry, subEv)
          ).lolos
        ) {
          sc -= 220;
        }
        if (apexSyncOffsetMs != null && Math.abs(apexSyncOffsetMs) <= 180) {
          sc += 14;
        }
        let conceptHits = 0;
        unit.conceptSet.forEach((tok) => {
          if (slotConceptSet.has(tok)) conceptHits++;
        });
        sc += Math.min(54, conceptHits * 13);

        // Gemini Embeddings cosine similarity when online (per-sub-event exact lookup with clip fallback)
        if (
          (Array.isArray(cueSemanticSimByKey) && cueSemanticSimByKey.length > 0) ||
          (Array.isArray(cueSemanticSimMatrix) && cueSemanticSimMatrix.length > 0 && unit.sIdx >= 0)
        ) {
          let simSum = 0;
          let simCnt = 0;
          for (const cue of grp.cues) {
            const cIdx = Math.max(0, Number(cue.index) - 1);
            const rowByKey = cueSemanticSimByKey?.[cIdx];
            const keyVal =
              rowByKey?.[unit.simKey] ??
              rowByKey?.[unit.clipSimKey] ??
              cueSemanticSimMatrix?.[cIdx]?.[unit.sIdx];
            if (typeof keyVal === 'number' && Number.isFinite(keyVal)) {
              simSum += keyVal;
              simCnt++;
            }
          }
          if (simCnt > 0) {
            const avgSim = simSum / simCnt;
            sc += Math.round((avgSim - 0.35) * 140);
          }
        }

        if (subEv) {
          if ((subEv.sharpness_score ?? 0) >= 0.48) sc += 18;
          if (subEv.scene_peak) sc += 14;
          if (Array.isArray(subEv.anti_match_tags) && subEv.anti_match_tags.length > 0) {
            const antiTokens = new Set(subEv.anti_match_tags.flatMap((t) => tokenizeLocalText(t)));
            let antiHits = 0;
            slotTokens.forEach((t) => {
              if (antiTokens.has(t)) antiHits++;
            });
            if (antiHits > 0) sc -= antiHits * 55;
          }
          // Kontradiksi polaritas adalah sinyal semantik kuat: narasi demo tidak
          // boleh dijawab visual "sebelum pakai", CTA tidak boleh adegan masalah.
          if (clauseProfile.intent === 'demonstration' && subEv.polarity === 'problem') sc -= 72;
          else if (clauseProfile.intent === 'payoff_state' && subEv.polarity === 'problem') sc -= 72;
          else if (clauseProfile.intent === 'pain_state' && (subEv.polarity === 'process' || subEv.polarity === 'payoff')) sc -= 110;
          else if (clauseProfile.intent === 'macro_proof' && subEv.polarity === 'problem') sc -= 42;
          if (clauseProfile.intent === 'pain_state' && subEv.polarity === 'problem') sc += 38;
          else if (clauseProfile.intent === 'payoff_state' && subEv.polarity === 'payoff') sc += 32;
          else if (clauseProfile.intent === 'demonstration' && subEv.polarity === 'process') sc += 32;
          else if (clauseProfile.intent === 'demonstration' && subEv.polarity === 'payoff' && !clauseProfile.requiresReadableBrand && !isSolusiBeat) sc -= 12;
          else if (clauseProfile.requiresMotionAction && subEv.motion_score >= 0.45) sc += 18;
          else if (
            clauseProfile.intent === 'macro_proof' &&
            (String(subEv.shot_type || '').includes('close') ||
              subEv.content_category === 'detail_produk' ||
              (subEv.macro_detail_quality ?? 0) >= 0.45)
          ) {
            sc += 34;
          }
        }
        if (clauseProfile.intent === 'macro_proof' && src.role === 'detail') {
          sc += 36;
        }
        if (clauseProfile.intent === 'demonstration' && src.role === 'demo') {
          sc += 28;
        }

        const unitFitRoles = new Set([
          ...((entry?.fit_roles || []).map((r) => String(r).toLowerCase())),
          ...((subEv?.fit_roles || []).map((r) => String(r).toLowerCase())),
        ]);

        const unitCategory =
          subEv?.content_category ||
          (unit.isPackagingHero ? 'kemasan' : src.role === 'detail' ? 'detail_produk' : src.role === 'demo' ? 'demo_pemakaian' : 'broll');
        const pillarAlign = evaluatePillarVisualAlignment({
          slotPillar,
          prefersMode: pillarInfo.prefersMode,
          unitPillar: subEv?.affiliate_pillar,
          shotType: unit.shotType,
          role: src.role,
          contentCategory: unitCategory,
          isScrollStopper: unit.isScrollStopper,
          isActionPeak: unit.isActionPeak,
          isPackagingHero: unit.isPackagingHero,
          isUnboxingReveal: Boolean(subEv?.is_unboxing_reveal || entry?.is_unboxing_reveal),
          isPackingHero: Boolean(subEv?.is_packing_hero || entry?.is_packing_hero),
          isProductInUse: Boolean(subEv?.is_product_in_use),
          hasColorVariants: Boolean(subEv?.has_color_variants),
          brandVisibilityScore: unit.brandVis,
          macroDetailQuality: subEv?.macro_detail_quality ?? entry?.macro_detail_quality,
          motionScore: subEv?.motion_score ?? entry?.motion_score,
          sharpnessScore: subEv?.sharpness_score ?? entry?.sharpness_score,
          textBlob: `${subEv?.event_label || ''} ${entry?.visual_summary || ''} ${src.file}`,
          activityPhase: subEv?.activity_phase || null,
          unboxingStage: subEv?.unboxing_stage || null,
          sceneClass: (subEv as any)?.scene_class || (entry as any)?.scene_class || null,
        });
        sc += Math.round(pillarAlign.score * 115);

        const anchorType = groupAnchor;

        const slotContract: VisualRequirementContract = buildSlotSemanticContract({
          slotIdx: i,
          totalSlots: groups.length,
          pillar: slotPillar,
          peranAlur: role,
          segmenNama: seg?.segment_name || role,
          segmentSubtype: segmenSubtype,
          structureName: blueprint?.structure_name || null,
          fasePacing: faseInit,
          teks: joinedText,
          visualDirection: seg?.visual_direction || storyMetaphor || '',
          requiredParts: slotTokens.filter((t) =>
            /jahitan|kerah|kancing|resleting|saku|tekstur|serat|bahan|pipet|tutup|label|logo|warna|ukuran|size|lengan|tali|sol/.test(
              t
            )
          ),
          preferredShotScale:
            preferDetail || anchorType === 'DETAIL_PRODUK' ? 'close-up' : null,
          clauseIntent: clauseProfile.intent,
          requireBrandVisible: slotPillar === 'solusi_produk' || isSolusiBeat,
          aiContract: sbRow?.visual_contract || null,
        });
        const contractEval = evaluateContractVisualMatch(slotContract, {
          polarity: subEv?.polarity || null,
          shotType: unit.shotType,
          role: src.role,
          contentCategory: unitCategory,
          activityPhase: subEv?.activity_phase || null,
          unboxingStage: subEv?.unboxing_stage || null,
          isScrollStopper: unit.isScrollStopper,
          scrollStopScore: subEv?.scroll_stop_score ?? null,
          isActionPeak: unit.isActionPeak,
          isPackagingHero: unit.isPackagingHero,
          isUnboxingReveal: Boolean(subEv?.is_unboxing_reveal || entry?.is_unboxing_reveal),
          isPackingHero: Boolean(subEv?.is_packing_hero || entry?.is_packing_hero),
          isProductInUse: Boolean(subEv?.is_product_in_use),
          hasColorVariants: Boolean(subEv?.has_color_variants),
          variantKey: (subEv as any)?.variant_key || (entry as any)?.variant_key || null,
          warnaDominanProduk: (subEv as any)?.warna_dominan_produk || null,
          varianLabel: (subEv as any)?.varian_label || null,
          brandVisibilityScore: unit.brandVis,
          macroDetailQuality: subEv?.macro_detail_quality ?? entry?.macro_detail_quality,
          motionScore: subEv?.motion_score ?? entry?.motion_score,
          sharpnessScore: subEv?.sharpness_score ?? entry?.sharpness_score,
          visibleParts: subEv?.visible_parts,
          visibleObjects: subEv?.visible_objects || entry?.visible_objects,
          visibleActions: subEv?.visible_actions || entry?.visible_actions,
          visualTags: [...(subEv?.visual_tags || []), ...(entry?.visual_tags || [])],
          eventLabel: subEv?.event_label,
          visualSummary: entry?.visual_summary,
          emptyMomentType: subEv?.empty_moment_type || entry?.empty_moment_type || null,
          hasProductVisible: subEv?.has_product_visible ?? entry?.has_product_visible ?? null,
          hasMeaningfulActivity:
            subEv?.has_meaningful_activity ?? entry?.has_meaningful_activity ?? null,
          visibleTextOcr: unit.ocrList,
          sceneClass: (subEv as any)?.scene_class || (entry as any)?.scene_class || null,
          unitPillar: subEv?.affiliate_pillar || null,
          humanPresence: subEv?.human_presence || entry?.human_presence || null,
        });
        sc += Math.round(contractEval.score * 125);
        // Gate menentukan: kegagalan syarat keras anchor tidak bisa ditebus
        // bonus tajam/bergerak/OCR di jalur lokal ini.
        if (contractEval.hardGate.strict && !contractEval.hardGate.pass) {
          sc -= 150;
        }
        const alignmentAudit = buildSlotAlignmentAudit({
          contract: slotContract,
          contractEval,
          pillarScore: pillarAlign.score,
          panduanVisualScore: seg?.visual_direction
            ? Math.min(1, conceptHits / 4)
            : null,
          narrationScore: Math.min(1, conceptHits / 5),
          timingScore:
            apexSyncOffsetMs != null
              ? Math.max(0, 1 - Math.abs(apexSyncOffsetMs) / 600)
              : unit.isActionPeak
                ? 0.7
                : null,
          qualityScore: Math.max(
            0,
            Math.min(
              1,
              0.5 * (subEv?.sharpness_score ?? entry?.sharpness_score ?? 0.45) +
                0.3 *
                  (subEv?.macro_detail_quality ??
                    entry?.macro_detail_quality ??
                    subEv?.sharpness_score ??
                    0.45) +
                0.2 * Math.min(1, (subEv?.motion_score ?? entry?.motion_score ?? 0.35) / 0.6)
            )
          ),
          extraReasons: [pillarAlign.reason],
        });

        if (seg?.required_shot_type && unit.shotType === seg.required_shot_type) {
          sc += 28;
        }
        if (
          seg?.required_unboxing_stage &&
          seg.required_unboxing_stage !== 'none' &&
          subEv?.unboxing_stage &&
          subEv.unboxing_stage !== 'none'
        ) {
          if (
            subEv.unboxing_stage === seg.required_unboxing_stage ||
            subEv.unboxing_stage === 'full_unboxing_sequence'
          ) {
            sc += 36;
          } else {
            sc += 14;
          }
        }

        if (slotPillar === 'hook' || isHookBeat) {
          if (unit.isScrollStopper || subEv?.affiliate_pillar === 'hook') sc += 48;
          if (unitFitRoles.has('hook') || unitFitRoles.has('opening') || unitFitRoles.has('before_problem')) sc += 26;
          if (subEv?.polarity === 'problem' && clauseProfile.intent === 'pain_state') sc += 28;
          const effMotion = subEv?.motion_score ?? entry?.motion_score ?? 0.3;
          if (effMotion >= 0.45 || src.role === 'demo') sc += 18;
          if (!unit.isScrollStopper && effMotion < 0.24 && subEv?.polarity !== 'problem') sc -= 36;
        } else if (slotPillar === 'solusi_produk' || isSolusiBeat) {
          if (subEv?.is_unboxing_reveal || entry?.is_unboxing_reveal || subEv?.affiliate_pillar === 'solusi_produk') sc += 38;
          if (unit.isPackagingHero) sc += 42;
        } else if (slotPillar === 'penjelasan_produk') {
          const macroQ = Math.max(subEv?.macro_detail_quality ?? 0, entry?.macro_detail_quality ?? 0);
          if (pillarInfo.prefersMode === 'detail' && macroQ >= 0.58) sc += 24;
        } else if (slotPillar === 'penutup') {
          if (subEv?.is_packing_hero || entry?.is_packing_hero || subEv?.affiliate_pillar === 'penutup') sc += 34;
          if (unit.isPackagingHero) sc += 20;
        } else {
          // Soft upload-bucket prior: extracted scenes act as one unified Scene Library
          if (narrativeClass.preferredMode === 'detail') {
            if (src.role === 'detail') sc += 10;
          } else if (narrativeClass.preferredMode === 'demo') {
            if (src.role === 'demo') sc += 10;
          } else if (preferDetail && src.role === 'detail') sc += 6;
          else if (!preferDetail && src.role === 'demo') sc += 6;
          else if (src.role === 'hybrid') sc += 5;
        }

        // Timestamp slice rotation when multiple scripts share master footage
        const sliceIdxLocal = video.segment_slice_index;
        const sliceTotLocal = video.segment_slice_total;
        if (sliceTotLocal && sliceTotLocal > 1 && sliceIdxLocal != null) {
          const durVSlice = Math.max(0.5, src.durasi || 1);
          const normIdx = ((sliceIdxLocal % sliceTotLocal) + sliceTotLocal) % sliceTotLocal;
          const unitMidRatio = Math.min(0.999, Math.max(0, (unit.startSec + (unit.endSec - unit.startSec) * 0.5) / durVSlice));
          const targetStart = normIdx / sliceTotLocal;
          const targetEnd = (normIdx + 1) / sliceTotLocal;
          if (unitMidRatio >= targetStart && unitMidRatio <= targetEnd) {
            sc += 34;
          } else {
            const dist = unitMidRatio < targetStart ? targetStart - unitMidRatio : unitMidRatio - targetEnd;
            sc -= Math.min(26, 10 + dist * 32);
          }
        }

        // Cross-Script Hook Ledger: discourage reusing the exact same opening Hook moment across sibling scripts
        if (i === 0 && typeof window !== 'undefined' && window.localStorage) {
          try {
            const rawLedger = window.localStorage.getItem(`clipcut_hook_ledger_${campaign.id}`);
            if (rawLedger) {
              const entries = JSON.parse(rawLedger) as Array<{
                video_id: string;
                video_file: string;
                start_sec: number;
                end_sec: number;
              }>;
              const hit = entries.some((h) => {
                if (h.video_id === video.id) return false;
                if (h.video_file !== src.file) return false;
                const ov = Math.min(unit.endSec, h.end_sec) - Math.max(unit.startSec, h.start_sec);
                return ov > 0.35 || Math.abs(unit.startSec - h.start_sec) < 0.8;
              });
              if (hit) sc -= 46;
            }
          } catch {
            // ignore storage parse failure
          }
        }

        if (src.durasi >= slotDur) sc += 12;

        const ocrJoined = unit.ocrList.join(' ').toLowerCase();
        let brandHits = 0;
        if (ocrJoined) {
          productBrandTokens.forEach((tok) => {
            if (ocrJoined.includes(tok)) brandHits++;
          });
        }
        const wantsBrandOrPackaging =
          clauseProfile.requiresReadableBrand ||
          isSolusiBeat ||
          mentionsBrandToken ||
          role === 'cta' ||
          role === 'bukti' ||
          /kemasan|botol|merek|brand|label|varian|paket|name\s*tag|nametag/i.test(joinedLower);

        if (ocrJoined && wantsBrandOrPackaging) {
          let dialogueHits = 0;
          slotTokens.forEach((tok) => {
            if (ocrJoined.includes(tok)) dialogueHits++;
          });
          sc += Math.min(64, brandHits * 30 + dialogueHits * 12);
        }
        if (wantsBrandOrPackaging && !isHookBeat) {
          if (unit.isPackagingHero) sc += 72;
          if (unit.brandVis > 0) sc += Math.round(unit.brandVis * 56);
          if (brandHits > 0) sc += Math.min(84, brandHits * 42);
          if (hasPackagingAssets && !unit.isPackagingHero && unit.brandVis < 0.35 && brandHits === 0) {
            sc -= 55;
          }
        }

        const unitTags = Array.from(new Set([...(subEv?.visual_tags || []), ...(entry?.visual_tags || [])]));
        const antiMatchTags = Array.from(new Set([...(subEv?.anti_match_tags || []), ...(entry?.anti_match_tags || [])]));
        const unitMood = subEv?.emotion_mood || entry?.emotion_mood || null;
        const contradiction = computeIllustrationContradictionPenalty({
          clauseProfile,
          unitCategory,
          unitPolarity: subEv?.polarity || null,
          unitSummary: subEv?.event_label || entry?.visual_summary || src.file,
          unitTags,
          antiMatchTags,
          clauseTokens: slotTokens,
          unitMood,
          motionLevel: subEv?.motion_score ?? 0.45,
        });
        if (contradiction.hardReject) {
          sc -= Math.max(85, Math.round(contradiction.penaltyNorm * 165));
        } else if (contradiction.penaltyNorm > 0) {
          sc -= Math.round(contradiction.penaltyNorm * 145);
        }

        const modalityMatch = evaluateNarrationVisualModalityMatch({
          spokenText: joinedText,
          visualCue: seg?.visual_direction || storyMetaphor || '',
          spokenTokens: slotTokens,
          humanPresence: subEv?.human_presence || entry?.human_presence,
          shotType: unit.shotType,
          contentCategory: unitCategory,
          hasTalkingHead: subEv?.has_talking_head ?? entry?.has_talking_head,
          macroDetailQuality: subEv?.macro_detail_quality ?? entry?.macro_detail_quality,
          isPackagingHero: unit.isPackagingHero,
          visibleActions: subEv?.visible_actions || entry?.visible_actions,
          visibleObjects: subEv?.visible_objects || entry?.visible_objects,
          visualTags: unitTags,
          eventLabel: subEv?.event_label,
          visualSummary: entry?.visual_summary,
        });
        if (modalityMatch.deltaNorm !== 0) {
          sc += Math.round(modalityMatch.deltaNorm * 145);
        }

        if (manualFeedbackRules.length > 0) {
          const fbRes = scoreCandidateWithManualFeedback({
            rules: manualFeedbackRules,
            clauseText: joinedText,
            peranAlur: role,
            candidateVideoId: src.id,
            candidateVideoFile: src.file,
            candidateText: `${subEv?.event_label || ''} ${entry?.visual_summary || ''}`,
            candidateTags: unitTags,
            candidateShotType: unit.shotType,
          });
          if (fbRes.delta !== 0) {
            sc += Math.round(fbRes.delta * 140);
          }
        }
        if (swapLearningState.enabled && swapLearningState.events.length > 0) {
          const swapBias = computeSwapBias(swapLearningState, {
            pattern: {
              anchor: slotContract.anchorType || null,
              segmentName: slotContract.originalSegmentName || null,
              segmentSubtype: slotContract.segmentSubtype || null,
              structureName: slotContract.structureName || null,
              peranAlur: role,
            },
            candidate: {
              parts: subEv?.visible_parts || [],
              actions: subEv?.visible_actions || [],
              tags: unitTags,
              shotType: unit.shotType,
              videoFile: src.file,
            },
            hardGatePass: contractEval.hardGate.pass,
            strict: contractEval.hardGate.strict,
          });
          if (swapBias !== 0) sc += Math.round(swapBias * 140);
        }

        if (rerollOptions?.seed) {
          const priorSig = rerollPriorMap.get(i);
          const hVal = localRerollHash(`${rerollOptions.seed}:${i}:${src.id}:${unit.unitId}:${src.file}`);
          const jitter = ((hVal % 37) - 18) * (i === 0 ? 1.5 : 1.0);
          sc += jitter;
          if (priorSig && src.id === priorSig.videoId) {
            sc -= i === 0 ? (videoSumber.length > 1 ? 65 : 22) : videoSumber.length > 1 ? 38 : 14;
          }
        }

        return {
          unitId: unit.unitId,
          videoId: src.id,
          binKey: `${src.id}_b${Math.floor(startOffset / 3)}`,
          startSec: startOffset,
          durationSec: clipSpan,
          score: Number((sc / 100).toFixed(4)),
          shotType: unit.shotType,
          role: src.role || 'umum',
          dhash: unit.dhash,
          lumaAvg: subEv?.avg_luma ?? entry?.avg_luma ?? null,
          proofScore: Math.max(25, Math.min(98, Math.round(60 + conceptHits * 8))),
          isUnusable: unit.isUnusable,
          sceneForbidden: unit.sceneForbidden,
          sceneForbiddenReasons: unit.sceneForbiddenReasons,
          evidenceScore: unit.evidenceScore,
          peakInsideWindow: unit.peakInsideWindow,
          tailRatio: unit.tailRatio,
          ...(() => {
            const bukti = skorBuktiAdegan(maksudKlausaSlot, fiturBuktiDariMetadata({ ...(entry as any), ...(subEv as any), shotType: unit.shotType }));
            return { maksudKlausa: maksudKlausaSlot, buktiMaksudSkor: bukti.skor, buktiMaksudLolos: bukti.lolos };
          })(),
          isActionPeak: unit.isActionPeak,
          unitPillar: subEv?.affiliate_pillar || null,
          unboxingStage: subEv?.unboxing_stage || null,
          hasProductVisible: subEv?.has_product_visible ?? entry?.has_product_visible ?? null,
          hasVerifiedVision: Boolean((subEv?.event_label || entry?.visual_summary) && (subEv?.has_product_visible ?? entry?.has_product_visible) != null),
          isScrollStopper: Boolean(subEv?.is_scroll_stopper || entry?.is_scroll_stopper),
          isUnboxingReveal: Boolean(subEv?.is_unboxing_reveal || entry?.is_unboxing_reveal),
          isProductInUse: Boolean(subEv?.is_product_in_use),
          hasColorVariants: Boolean(subEv?.has_color_variants),
          variantKey: (subEv as any)?.variant_key || (entry as any)?.variant_key || null,
          warnaDominanProduk:
            (subEv as any)?.warna_dominan_produk ||
            (entry as any)?.warna_dominan_produk ||
            null,
          varianLabel:
            (subEv as any)?.varian_label || (entry as any)?.varian_label || null,
          isPackingHero: Boolean(subEv?.is_packing_hero || entry?.is_packing_hero),
          keadaanProduk: nilaiPengenalan.keadaan,
          keadaanKeyakinan: nilaiPengenalan.keyakinan,
          merekTerbaca: nilaiPengenalan.merek.teksTerbaca.join(' ') || null,
          pengenalanLolos: nilaiPengenalan.lolos,
          pengenalanSkor: nilaiPengenalan.skor,
          pengenalanGagal: nilaiPengenalan.gagal,
          merekStatus: merekDisebutSlot ? nilaiPengenalan.merek.status : 'tidak_disebut',
          rangkaianLengkap: nilaiPengenalan.rangkaianLengkap,
          sceneKey: nilaiPengenalan.rangkaianLengkap
            ? `unboxing:${src.id}:${unit.unitId}`
            : null,
          kunciSumber: (entry as any)?.source_sha256 || (entry as any)?.sha256 || null,
          pillarFitScore: pillarAlign.score,
          isPackagingHero:
            metaKeadaanLokal(entry, subEv).is_packaging_hero ?? null,
          kemasanUtuh: nilaiPengenalan.keadaan === 'terbungkus',
          isBrandHero:
            metaKeadaanLokal(entry, subEv).is_packaging_hero === false
              ? false
              : unit.isPackagingHero || unit.brandVis >= 0.6,
          isMacroDetail: (subEv?.macro_detail_quality ?? entry?.macro_detail_quality ?? 0) >= 0.55 || unit.shotType === 'close-up',
          isClosingHero: Boolean(subEv?.is_packing_hero || entry?.is_packing_hero || subEv?.is_product_in_use || subEv?.has_color_variants),
          unit,
          rawScore: sc,
          conceptHits,
          contradictionReason: contradiction.reason,
          modalityDeltaNorm: modalityMatch.deltaNorm,
          modalityReason: modalityMatch.reason,
          storyMetaphor,
          isHookBeat,
          isSolusiBeat,
          slotPillar,
          narrativeClass,
          clauseProfile,
          joinedText,
          endSec,
          slotDur,
          clipSpan,
          grp,
          seg,
          kataTimings,
          vocalStressTime: vocalStress.vocalStressTime,
          vocalStressWord: vocalStress.vocalStressWord,
          apexSyncOffsetMs,
          anchorType,
          anchorStatus:
            anchorType === 'PENDUKUNG'
              ? 'fleksibel'
              : contractEval.meetsContract
                ? 'valid'
                : 'perlu_perbaikan',
          unmatchedVisualGap: !contractEval.meetsContract,
          hardContradiction: Boolean(contradiction.hardReject || contractEval.hardContradiction),
          hardGatePass: contractEval.hardGate.pass,
          hardGateFailures: contractEval.hardGate.failures.map((f) => f.code),
          polarity: subEv?.polarity || null,
          contractGapHint: contractEval.gapHint || pillarAlign.missingRequirementHint || null,
          contractReason: contractEval.reason || null,
          alignmentAudit,
          segmenSubtype,
          suggestedShot: buildSuggestedShotForContract(
            slotContract,
            contractEval.hardGate.failures
          ),
          slotPengenalan,
          nilaiPengenalan,
          dicadangkanPengenalan,
          kataKunci: kataKunciSlot,
          kataKunciUtama: kataKunciUtamaSlot,
          kataKunciStatus: nilaiKataKunci.status,
          kataKunciSkor: nilaiKataKunci.skor,
          labelBuktiVisual: labelBuktiKandidat.map((l) => l.label),
        };
      });

      // Pasangan dekat+jauh: Detail hanya dari dekat, slot lain hanya jauh.
      const jarakCands = hasBothDemoAndDetail
        ? slotCands.filter(
            (c) => c.role === (c.anchorType === 'DETAIL_PRODUK' ? 'detail' : 'demo')
          )
        : slotCands;
      let finalCands = jarakCands.length > 0 ? jarakCands : slotCands;
      if (slotPengenalan) {
        // Gelombang 11: tier dulu, jarak kemudian. Demo lolos lemah
        // tidak lagi mengunci detail full unboxing bermerek keluar
        // pool utama; jarak pasangan hanya memilih di dalam tier sama.
        finalCands = saringPoolUtamaPengenalanLokal(
          slotCands,
          finalCands,
          slotCands[0]?.anchorType === 'DETAIL_PRODUK' ? 'detail' : 'demo'
        );
      } else if (cadanganPengenalan.unitIds.size > 0) {
        // Cadangan perkenalan tidak habis slot lain selama ada alternatif.
        const tanpaCadangan = finalCands.filter(
          (c) => !c.dicadangkanPengenalan
        );
        if (tanpaCadangan.length > 0) finalCands = tanpaCadangan;
      }
      // Pool kata kunci keras: pembukti kedua sisi pasangan (bahan di
      // detail menang walau slot demo, dan sebaliknya); slot utama
      // reveal dibatasi pool tier pengenalan agar tier tidak turun.
      if (kataKunciUtamaSlot?.kekuatan === 'keras' && !isHookBeat) {
        finalCands = saringPoolKataKunciLokal(
          slotCands,
          finalCands,
          slotCands[0]?.anchorType === 'DETAIL_PRODUK' ? 'detail' : 'demo',
          { keras: true, batasiKePoolAwal: slotPengenalan }
        );
      }
      finalCands.sort((a, b) => b.rawScore - a.rawScore);
      scoredMatrix.push(finalCands);
    });

    groups.forEach((grp, i) => {
      const key = grp.segIdx >= 0 ? `segmen:${grp.segIdx}` : `slot:${i}`;
      qcPoolBySegmentLocal.set(
        key,
        (scoredMatrix[i] || []).map((c) => ({
          key: `unit:${c.unitId}`,
          durationSec: Math.max(0, c.unit.endSec - c.unit.startSec),
          hardGatePass: c.hardGatePass ?? null,
          usable: !c.isUnusable,
          ...({
            kataKunciStatus: c.kataKunciStatus,
            kata_kunci_status: c.kataKunciStatus,
          } as any),
        }))
      );
    });

    const beamSelection = runUnifiedEditorialBeamSearch({
      slots: slotMetaList,
      scoredMatrix,
      videoCount: videoSumber.length,
      heroUnitIds: usableHeroIds,
      hasDetailAndDemo: hasBothDemoAndDetail,
      enforceRoleQuota: false, // Gelombang 4: filter jarak keras, bukan kuota campur
      strictNoReuse: Boolean(campaign.larang_pakai_ulang_ketat),
      strictAffiliateGate: true,
      enforceChronological: true,
      safetyBufferSec: SAFETY_BUFFER_SEC,
      beamWidth: 10,
      topBranch: 8,
    });

    const slotTerpilihSementara: any[] = [];
    const kandidatObjekBeam = (cand: any, mulai: number, span: number) => ({
      video_id: cand.unit.src.id,
      sumber_mulai: mulai,
      sumber_durasi: span,
      unit: cand.unit.unitId,
      rangkaian_lengkap: Boolean(cand.rangkaianLengkap || cand.nilaiPengenalan?.rangkaianLengkap),
      sceneKey: cand.sceneKey || null,
      source_sha256: cand.kunciSumber || null,
      visual_dhash: cand.dhash || cand.unit.dhash || null,
      event_mulai: cand.unit.startSec,
      event_akhir: cand.unit.endSec,
      pengenalan_peran: peranPerGroup[slotTerpilihSementara.length],
    });
    const bebasTerhadapTerpilih = (cand: any, mulai: number, span: number, idx: number) => {
      if (!antiUlangAktif()) return true;
      const obj = { ...kandidatObjekBeam(cand, mulai, span), pengenalan_peran: peranPerGroup[idx] };
      // Slot masa depan belum diketahui; beam sudah menjaga kolisi
      // global, di sini jendela final dicek terhadap slot terpilih.
      return kandidatBebasAntiUlangLokal(obj, idx, [...slotTerpilihSementara, obj] as any[]);
    };
    const cariOffsetBebasBeam = (cand: any, span: number, idx: number, diinginkan: number) => {
      const bebas = cariJendelaBebas({
        videoId: cand.unit.src.id,
        kunciSumber: cand.kunciSumber || null,
        rentangEvent: {
          mulai: cand.unit.startSec,
          akhir: cand.unit.endSec,
          sceneKey: cand.sceneKey || null,
          dhash: cand.dhash || cand.unit.dhash || null,
        },
        durasi: span,
        terpakai: slotTerpilihSementara.map((sl, j) => jendelaSumberSlotLokal(sl, j)),
        mulaiDiinginkan: diinginkan,
        slotIndeks: idx,
      });
      return bebas && bebasTerhadapTerpilih(cand, bebas.mulai, span, idx) ? bebas.mulai : null;
    };

    beamSelection.chosenPerSlot.forEach((choice, i) => {
      let picked = choice.candidate;
      let unit = picked.unit;
      let src = unit.src;
      let entry = unit.entry;
      const grp = picked.grp;
      const seg = picked.seg;
      const endSec = picked.endSec;
      const slotDur = picked.slotDur;
      const clipSpan = picked.clipSpan;
      const role = grp.role;
      const joinedText = picked.joinedText;
      const isHookBeat = picked.isHookBeat;
      const isSolusiBeat = picked.isSolusiBeat;
      const slotPillar = picked.slotPillar;
      const narrativeClass = picked.narrativeClass;
      const clauseProfile = picked.clauseProfile;

      let srcTotal = src.durasi;
      let maxStart = Math.max(0, srcTotal - clipSpan);
      let sumberMulai = Math.max(0, Math.min(maxStart, picked.startSec));
      let usedEmergencyFallback = false;

      if (!bebasTerhadapTerpilih(picked, sumberMulai, clipSpan, i)) {
        const altInUnit = cariOffsetBebasBeam(picked, clipSpan, i, sumberMulai);
        if (altInUnit !== null) {
          sumberMulai = altInUnit;
        } else {
          let switched = false;
          const altPool = [...(scoredMatrix[i] || [])].sort(
            (a, b) =>
              Number(b.hardGatePass !== false) - Number(a.hardGatePass !== false) ||
              b.rawScore - a.rawScore
          );
          for (const alt of altPool) {
            if (alt.unitId === picked.unitId || alt.isUnusable) continue;
            const altWindow = cariOffsetBebasBeam(alt, clipSpan, i, alt.startSec);
            if (altWindow === null) continue;
            picked = alt;
            unit = alt.unit;
            src = alt.unit.src;
            entry = alt.unit.entry;
            srcTotal = src.durasi;
            maxStart = Math.max(0, srcTotal - clipSpan);
            sumberMulai = altWindow;
            switched = true;
            break;
          }
          if (!switched) {
            // Tidak ada jendela bebas: pertahankan event semantik dan
            // flag kekurangan; gerbang final akan mencoba alternatif
            // terhadap semua slot atau menflag, bukan geser buta.
            usedEmergencyFallback = true;
          }
        }
      }

      const priorSig = rerollOptions?.seed ? rerollPriorMap.get(i) : undefined;
      if (
        priorSig &&
        src.id === priorSig.videoId &&
        Math.abs(sumberMulai - priorSig.sumberMulai) < 1.1 &&
        maxStart >= 0.8
      ) {
        // Reroll hanya di dalam rentang event layak yang sama.
        const bebasReroll = cariOffsetBebasBeam(
          picked,
          clipSpan,
          i,
          unit.startSec + Math.max(0, unit.endSec - unit.startSec - clipSpan) * 0.65
        );
        if (bebasReroll !== null && Math.abs(bebasReroll - priorSig.sumberMulai) >= 0.45) {
          sumberMulai = bebasReroll;
        }
      }

      const fase = role === 'hook' ? 'opening' : role === 'cta' ? 'closing' : 'body';
      const kataTimings = picked.kataTimings;
      const moodMeta = {
        emotion_tone: grp.emotionTone,
        energy_score: grp.energyScore,
        contrast_role: grp.contrastRole,
        transition_in: grp.transitionIn,
      };
      const paceFeel: 'cepat' | 'normal' | 'lambat_reflektif' =
        grp.energyScore >= 8 || role === 'hook'
          ? 'cepat'
          : grp.energyScore <= 4 || grp.dramaticPauseAfter || grp.emotionTone === 'intim'
            ? 'lambat_reflektif'
            : 'normal';

      const gentleRatio = slotDur / Math.max(0.3, clipSpan);
      const visualLeadSec =
        audioConfidenceHigh &&
        i > 0 &&
        (moodMeta.transition_in === 'j_cut' ||
          moodMeta.contrast_role === 'climax_payoff' ||
          moodMeta.contrast_role === 'reversal')
          ? 0.15
          : 0;

      const focusInfo = resolvePreferredUnitFocus({
        brandFocusBox: unit.subEvent?.brand_focus_box || entry?.brand_focus_box || null,
      });
      const resolvedFocusBox = focusInfo.effectiveRoiBox || null;
      const resolvedOcr = unit.ocrList;
      const resolvedBrandVis = unit.brandVis;
      const resolvedPkgHero = unit.isPackagingHero;
      const ocrJoinedFinal = resolvedOcr.join(' ').toLowerCase();
      let brandOcrMatched = false;
      if (ocrJoinedFinal) {
        productBrandTokens.forEach((tok) => {
          if (ocrJoinedFinal.includes(tok)) brandOcrMatched = true;
        });
      }
      const polarityBonus =
        (clauseProfile.intent === 'demonstration' && unit.subEvent?.polarity === 'process') ||
        (clauseProfile.intent === 'payoff_state' && unit.subEvent?.polarity === 'payoff') ||
        (clauseProfile.intent === 'pain_state' && unit.subEvent?.polarity === 'problem')
          ? 12
          : 0;
      const rawBuktiScore =
        60 +
        Math.min(18, picked.conceptHits * 8) +
        (unit.subEvent ? 8 : 0) +
        (resolvedPkgHero && (isSolusiBeat || clauseProfile.requiresReadableBrand) ? 14 : 0) +
        (brandOcrMatched ? 12 : 0) +
        (isHookBeat && unit.isScrollStopper ? 12 : 0) +
        Math.round(picked.modalityDeltaNorm * 32) +
        polarityBonus -
        (picked.contradictionReason ? 26 : 0);
      const buktiScore = Math.max(25, Math.min(98, Math.round(rawBuktiScore)));
      const statusBukti: 'kuat' | 'cukup' | 'perlu_cek' =
        buktiScore >= 74 ? 'kuat' : buktiScore >= 54 ? 'cukup' : 'perlu_cek';

      slots.push({
        indeks: i,
        mulai: grp.start,
        akhir: endSec,
        durasi: Number(slotDur.toFixed(3)),
        teks_asli: joinedText,
        teks_terjemahan: joinedText,
        padat: joinedText.split(/\s+/).length >= 12,
        kata: kataTimings,
        video_id: src.id,
        video_file: src.file,
        video_path: src.path,
        sumber_mulai: sumberMulai,
        sumber_durasi: Number(clipSpan.toFixed(3)),
        faktor_slowmo: Number(Math.min(1.35, Math.max(1, gentleRatio)).toFixed(3)),
        arah_zoom: (() => {
          const priorZoom = rerollPriorMap.get(i)?.arahZoom;
          if (rerollOptions?.seed && priorZoom) {
            return priorZoom === 'in' ? 'out' : 'in';
          }
          if (rerollOptions?.seed) {
            return i % 2 === 0 ? 'out' : 'in';
          }
          return i % 2 === 0 ? 'in' : 'out';
        })(),
        kekuatan_zoom: i === 0 ? 0.04 : usedEmergencyFallback ? 0.042 : 0.022,
        jenis_bidikan:
          unit.subEvent?.shot_type || (src.role === 'detail' ? 'close-up' : 'medium'),
        isi_utama:
          unit.subEvent?.event_label || entry?.visual_summary || seg?.visual_direction || null,
        event_label: unit.subEvent?.event_label || entry?.visual_summary || undefined,
        peran_alur: role,
        segmen_nama: seg?.segment_name || null,
        segmen_indeks: grp.segIdx >= 0 ? grp.segIdx : null,
        arahan_visual: seg?.visual_direction || null,
        overlay_segmen: seg?.overlay_text || null,
        fase_pacing: fase,
        alasan: resolvedPkgHero && isSolusiBeat
          ? `Kemasan/Brand fokus (${src.file}) — ${narrativeClass.reasonLabel}`
          : isHookBeat && unit.isScrollStopper
            ? `Hook Scroll-Stopper (${unit.subEvent?.scroll_stop_reason || entry?.scroll_stop_reason || src.file})`
            : unit.subEvent?.event_label
              ? `${unit.subEvent.event_label} · ${narrativeClass.reasonLabel}`
              : `${narrativeClass.reasonLabel} · ${src.file}`,
        label_bukti: Array.from(
          new Set([
            ...(picked.kataKunci || []).map((k) => k.id),
            ...(blueprint?.daftar_bukti?.slice(0, 2) || []),
          ])
        ).slice(0, 4),
        ...fieldKataKunciSlotLokal({
          kataKunci: picked.kataKunci || [],
          utama: picked.kataKunciUtama || null,
          status: picked.kataKunciStatus || null,
          labelBuktiVisual: picked.labelBuktiVisual || [],
        }),
        terkunci: false,
        kategori_media: src.role || 'umum',
        emotion_tone: moodMeta.emotion_tone,
        energy_score: moodMeta.energy_score,
        dramatic_pause_after: grp.dramaticPauseAfter,
        pace_feel: paceFeel,
        contrast_role: moodMeta.contrast_role,
        transition_in: moodMeta.transition_in,
        ...(picked.storyMetaphor ? { visual_metaphor: picked.storyMetaphor } : {}),
        ...(moodMeta.transition_in === 'j_cut' ? { j_cut_lead_sec: 0.2 } : {}),
        ...(moodMeta.transition_in === 'l_cut' ? { l_cut_tail_sec: 0.2 } : {}),
        ...(visualLeadSec > 0 ? { visual_lead_sec: visualLeadSec } : {}),
        skor_bukti_klaim: buktiScore,
        status_bukti: statusBukti,
        catatan_bukti:
          picked.contradictionReason ||
          (picked.modalityDeltaNorm < -0.06 && picked.modalityReason ? picked.modalityReason : null) ||
          (statusBukti === 'kuat'
            ? `Visual selaras: ${unit.subEvent?.event_label || entry?.visual_summary || src.file}`
            : `Ilustrasi adegan (${role})`),
        ...(resolvedFocusBox
          ? { roi_box: resolvedFocusBox, brand_focus_box: resolvedFocusBox, focus_x: focusInfo.focusX, focus_y: focusInfo.focusY }
          : { focus_x: focusInfo.focusX, focus_y: focusInfo.focusY }),
        ...(unit.isActionPeak ? { apex_terdeteksi: true } : {}),
        ...(unit.apexStartSec != null ? { apex_start: unit.apexStartSec } : {}),
        ...(unit.apexEndSec != null ? { apex_end: unit.apexEndSec } : {}),
        ...(unit.apexPeakSec != null ? { apex_peak_t: unit.apexPeakSec } : {}),
        ...(typeof (unit.subEvent?.avg_luma ?? entry?.avg_luma) === 'number'
          ? { luma_avg: Number((unit.subEvent?.avg_luma ?? entry?.avg_luma)!.toFixed(3)) }
          : {}),
        ...(typeof (unit.subEvent?.warmth_score ?? entry?.warmth_score) === 'number'
          ? { warmth_score: Number((unit.subEvent?.warmth_score ?? entry?.warmth_score)!.toFixed(3)) }
          : {}),
        ...((unit.subEvent?.has_clean_diegetic_audio ?? entry?.has_clean_diegetic_audio)
          ? { diegetic_audio_aktif: true }
          : {}),
        vocal_stress_time: picked.vocalStressTime,
        ...(picked.vocalStressWord ? { vocal_stress_word: picked.vocalStressWord } : {}),
        ...(picked.apexSyncOffsetMs != null ? { apex_sync_offset_ms: picked.apexSyncOffsetMs } : {}),
        ...(resolvedOcr.length ? { visible_text_ocr: resolvedOcr } : {}),
        ...(resolvedBrandVis > 0 ? { brand_visibility_score: Number(resolvedBrandVis.toFixed(3)) } : {}),
        ...(resolvedPkgHero ? { is_packaging_hero: true } : {}),
        affiliate_pillar: slotPillar,
        anchor_type: picked.anchorType,
        anchor_status: picked.anchorStatus,
        segmen_subtype: picked.segmenSubtype,
        struktur_asli: picked.alignmentAudit.struktur_asli,
        skor_keselarasan: picked.alignmentAudit,
        syarat_keras: picked.alignmentAudit.syarat_keras,
        stt_confidence_high: audioConfidenceHigh,
        ...(seg?.required_shot_type ? { required_shot_type: seg.required_shot_type } : {}),
        ...(seg?.required_unboxing_stage ? { required_unboxing_stage: seg.required_unboxing_stage } : {}),
        ...(typeof seg?.must_show_product === 'boolean' ? { must_show_product: seg.must_show_product } : {}),
        ...(typeof seg?.target_duration_sec === 'number' ? { target_duration_sec: seg.target_duration_sec } : {}),
        ...(seg?.audio_note ? { audio_note: seg.audio_note } : {}),
        sentence_complete: !isDanglingTailWord(joinedText.trim().split(/\s+/).pop() || ''),
        sub_indeks: subPerGroup[i],
        pengenalan_peran: peranPerGroup[i],
        rangkaian_lengkap: Boolean(picked.rangkaianLengkap || picked.nilaiPengenalan?.rangkaianLengkap),
        unit: unit.unitId,
        sceneKey: picked.sceneKey || null,
        source_sha256: picked.kunciSumber || undefined,
        visual_dhash: picked.dhash || unit.dhash || null,
        dhash: picked.dhash || unit.dhash || null,
        event_mulai: unit.startSec,
        event_akhir: unit.endSec,
        ...(usedEmergencyFallback ? { pakai_ulang_slot: true } : {}),
        ...(choice.overlapReuse ? { pakai_ulang_slot: true } : {}),
        ...(picked.unmatchedVisualGap ? { unmatched_visual_gap: true } : {}),
        ...(picked.contractGapHint ? { gap_hint: picked.contractGapHint } : {}),
        scene_id: `v${src.id}_${sumberMulai.toFixed(1)}_${(sumberMulai + clipSpan).toFixed(1)}`,
        ...((picked.hardContradiction || (picked.unmatchedVisualGap && picked.anchorType !== 'PENDUKUNG'))
          ? {
              footage_kurang: true,
              missing_reason:
                picked.contradictionReason ||
                (picked as any).contractReason ||
                `Visual belum memenuhi syarat struktur ${picked.anchorType}`,
              suggested_shot_to_record:
                picked.suggestedShot ||
                picked.contractGapHint ||
                buildSuggestedShotForAnchor(picked.anchorType),
            }
          : {}),
        ...(picked.kataKunciUtama?.kekuatan === 'keras' &&
        picked.kataKunciStatus === 'belum_ada'
          ? {
              footage_kurang: true,
              unmatched_visual_gap: true,
              missing_reason: `Belum ada visual yang membuktikan kata kunci “${picked.kataKunciUtama.teksCocok}” (${picked.kataKunciUtama.label.toLowerCase()}). ${picked.kataKunciUtama.saranShot}`,
              gap_hint: `Belum ada visual yang membuktikan kata kunci “${picked.kataKunciUtama.teksCocok}”. ${picked.kataKunciUtama.saranShot}`,
              suggested_shot_to_record: picked.kataKunciUtama.saranShot,
              status_bukti: 'perlu_cek' as const,
            }
          : {}),
      });
      slotTerpilihSementara.push(slots[slots.length - 1]);
    });

    // Metadata splitter jeda napas diteruskan ke slot rencana untuk QC
    // (SlotRencana belum punya field-nya; Object.assign menghindari ubah tipe).
    slots.forEach((s, i) => {
      const grp = groups[i];
      if (grp && grp.alasan_potong) {
        Object.assign(s, {
          parent_indeks: grp.parent_indeks ?? i,
          sub_indeks: grp.sub_indeks ?? 0,
          breath_before_sec: grp.breath_before_sec ?? 0,
          alasan_potong: grp.alasan_potong,
          breath_crossed: Boolean(grp.breath_crossed),
        });
      }
    });

    // Persist chosen Hook moment to campaign Cross-Script Hook Ledger
    if (slots[0] && typeof window !== 'undefined' && window.localStorage) {
      try {
        const key = `clipcut_hook_ledger_${campaign.id}`;
        const existing = JSON.parse(window.localStorage.getItem(key) || '[]') as Array<{
          video_id: string;
          video_file: string;
          start_sec: number;
          end_sec: number;
        }>;
        const filtered = Array.isArray(existing)
          ? existing.filter((e) => e.video_id !== video.id)
          : [];
        filtered.push({
          video_id: video.id,
          video_file: slots[0].video_file,
          start_sec: Number(slots[0].sumber_mulai || 0),
          end_sec: Number((slots[0].sumber_mulai || 0) + (slots[0].sumber_durasi || 2)),
        });
        window.localStorage.setItem(key, JSON.stringify(filtered.slice(-80)));
      } catch {
        // ignore storage quota errors
      }
    }

    footageShortageReuse = evaluateTrueFootageShortage({
      totalUniqueSourceDuration,
      durAudio,
      overlapReuseCount: beamSelection.overlapReuseCount,
      slots,
      videoDurationsById: new Map(videoSumber.map((v) => [Number(v.id), Number(v.durasi || 0)])),
    });

    // Post-selection Hook Anti-Repeat Gate: merge opening sub-slots if they share the exact same angle/video without contrast
    if (slots.length >= 2 && groups[0]?.isHookSubSlot && groups[1]?.isHookSubSlot) {
      const s0 = slots[0];
      const s1 = slots[1];
      const sameVideo = Number(s0.video_id) === Number(s1.video_id);
      const e0 = entryByVideoId.get(s0.video_id);
      const e1 = entryByVideoId.get(s1.video_id);
      const dDist = localDHashHamming(e0?.visual_dhash, e1?.visual_dhash);
      const sameVisual = dDist !== null && dDist <= 8;
      const closeTime = sameVideo && Math.abs((s0.sumber_mulai || 0) - (s1.sumber_mulai || 0)) < 1.8;
      const weakContrast = sameVideo && (s0.kategori_media === s1.kategori_media);
      const mergedSpanCalon = Number(
        Math.min(
          Math.max(0.5, (videoSumber.find((v) => v.id === s0.video_id)?.durasi || 6) - s0.sumber_mulai),
          Number(((s1.akhir || s0.akhir) - s0.mulai).toFixed(3))
        ).toFixed(3)
      );
      const mergeAman = kandidatBebasAntiUlangLokal(
        { ...s0, sumber_durasi: mergedSpanCalon },
        0,
        [s0, ...slots.slice(2)] as any[]
      );
      if ((sameVisual || closeTime || weakContrast) && mergeAman) {
        const mergedText = [s0.teks_asli, s1.teks_asli].filter(Boolean).join(' ').trim();
        const mergedDur = Number(((s1.akhir || s0.akhir) - s0.mulai).toFixed(3));
        const vidDur = videoSumber.find((v) => v.id === s0.video_id)?.durasi || 6;
        s0.akhir = s1.akhir;
        s0.durasi = mergedDur;
        s0.teks_asli = mergedText;
        s0.teks_terjemahan = mergedText;
        s0.kata = [...(s0.kata || []), ...(s1.kata || [])];
        s0.sumber_durasi = Number(Math.min(Math.max(0.5, vidDur - s0.sumber_mulai), mergedDur).toFixed(3));
        slots.splice(1, 1);
      }
    }
  } else if (videoSumber.length > 0) {
    // Silence- & Pacing-Driven Fallback when SRT is unavailable (browser offline / Android)
    const silences = audioAnalysis?.silences || [];
    const ritme = campaign.ritme_editing || 'standar';
    const rawSegs = blueprint?.segments?.length
      ? blueprint.segments.map((s) => ({
          name: s.original_segment_name || s.segment_name,
          text: s.spoken_dialogue,
          visual: s.visual_direction,
          overlay: s.overlay_text,
          subtype: s.segment_subtype || null,
          pillar: s.pillar || null,
        }))
      : splitIntoVisualIdeaSentences(scriptText || 'Narasi video produk')
          .slice(0, 12)
          .map((line, idx, arr) => ({
            name: idx === 0 ? 'HOOK' : idx === arr.length - 1 ? 'CTA' : `SEGMEN ${idx + 1}`,
            text: line,
            visual: '',
            overlay: '',
            subtype: null as string | null,
            pillar: null as string | null,
          }));

    interface FbSeg {
      name: string;
      text: string;
      visual: string;
      overlay: string | undefined;
      subtype: string | null;
      pillar: string | null;
      origIdx?: number;
      origTotal?: number;
      parent_indeks?: number;
      sub_indeks?: number;
      breath_before_sec?: number;
      alasan_potong?: string;
      breath_crossed?: boolean;
    }
    const safeSegsAwal: FbSeg[] = rawSegs.length
      ? rawSegs
      : [{ name: 'HOOK', text: scriptText || 'Produk pilihan', visual: '', overlay: '', subtype: null as string | null, pillar: null as string | null }];
    const weights = safeSegsAwal.map((s, idx) => {
      const role = inferRoleFromIndex(idx, safeSegsAwal.length, s.name, s.text);
      const budget = computeDynamicPacingBudget({
        roleOrSegment: s.name || role,
        fasePacing: role === 'hook' ? 'opening' : role === 'cta' ? 'closing' : 'body',
        ritme,
        text: s.text,
      });
      return Math.max(4, s.text.length) * (budget.targetHold / 2.2);
    });
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    const rawBounds: number[] = [0];
    let accW = 0;
    for (let i = 0; i < safeSegsAwal.length - 1; i++) {
      accW += weights[i];
      const idealT = (accW / totalW) * durAudio;
      const minLeft = rawBounds[rawBounds.length - 1] + 0.95;
      const maxRight = durAudio - (safeSegsAwal.length - 1 - i) * 0.95;
      let chosenT = Math.max(minLeft, Math.min(maxRight, idealT));
      let bestSilDist = 0.75;
      for (const sil of silences) {
        if (sil.end - sil.start < 0.075) continue;
        const mid = Number(Math.max(sil.start + 0.02, sil.end - 0.04).toFixed(3));
        const d = Math.abs(mid - idealT);
        if (d < bestSilDist && mid >= minLeft && mid <= maxRight) {
          bestSilDist = d;
          chosenT = mid;
        }
      }
      if (campaign.bgm_aktif !== false && bgmBeats?.beats?.length) {
        const beatSnap = snapCutTimeToBgmBeats({
          cutTime: chosenT,
          minTime: minLeft,
          maxTime: maxRight,
          beatsBgm: bgmBeats.beats,
          silences,
          maxShiftSec: 0.22,
        });
        if (beatSnap.snapped) chosenT = beatSnap.time;
      }
      rawBounds.push(Number(chosenT.toFixed(3)));
    }
    rawBounds.push(Number(durAudio.toFixed(3)));

    // Pecah segmen fallback per jeda napas/kalimat/klausa sebelum beam
    // (Gelombang 5 irisan B), termasuk blueprint 1 segmen yang sebelumnya
    // menjadi satu slot sepanjang VO. Sub-segmen mewarisi nama/visual/
    // pillar induk; origIdx menjaga pemetaan semantik/story-beat ke
    // segmen blueprint asal. Splitter menjamin pecahan >= 0.9 dtk.
    let safeSegs: FbSeg[] = safeSegsAwal.map((s, i) => ({
      ...s,
      origIdx: i,
      origTotal: safeSegsAwal.length,
    }));
    let fbBounds: number[] = rawBounds;
    if (breathCutsEnabled) {
      const pecahanFb = pecahSlotPerJedaDanInformasi(
        safeSegsAwal.map((s, i) => ({
          mulai: rawBounds[i],
          akhir: rawBounds[i + 1],
          teks: s.text,
          seg: s,
        })),
        silences,
        { ambangJeda: 0.22, minChild: 0.9, maxHold: 4.0, enabled: breathCutsEnabled }
      );
      if (pecahanFb.length > 0) {
        safeSegs = pecahanFb.map((p) => ({
          ...(p.seg as FbSeg),
          text: p.teks,
          origIdx: p.parent_indeks,
          origTotal: safeSegsAwal.length,
          parent_indeks: p.parent_indeks,
          sub_indeks: p.sub_indeks,
          breath_before_sec: p.breath_before_sec,
          alasan_potong: p.alasan_potong,
          breath_crossed: p.breath_crossed,
        }));
        fbBounds = [
          ...pecahanFb.map((p) => p.mulai),
          pecahanFb[pecahanFb.length - 1].akhir,
        ];
      }
    }

    // Pecah multi kata kunci keras (Gelombang 13) sebelum penandaan
    // peran; Hook tetap general.
    {
      const kategoriKkFb =
        blueprint?.product_category || campaign.nama_produk || campaign.title;
      const segsPecah: typeof safeSegs = [];
      const boundsPecah: number[] = [];
      safeSegs.forEach((seg, i) => {
        const mulai = fbBounds[i];
        const akhir = fbBounds[i + 1];
        const timings = buildLocalWordTimings(
          seg.text,
          mulai,
          akhir,
          audioAnalysis?.silences,
          audioAnalysis?.intervals
        );
        const pecah =
          i === 0 || /hook/i.test(seg.name || '')
            ? null
            : rencanaPecahKataKunciLokal({
                teks: seg.text,
                mulai,
                akhir,
                kataTimings: timings,
                kategori: kategoriKkFb,
                merek: merekDisebutLokal(seg.text, seg.visual, properBrandTokens),
                panduan: seg.visual || null,
                segmen: seg.name,
              });
        if (!pecah) {
          segsPecah.push(seg);
          boundsPecah.push(mulai);
          return;
        }
        pecah.forEach((sub, si) => {
          segsPecah.push({
            ...seg,
            text: sub.teks,
            parent_indeks: seg.parent_indeks ?? seg.origIdx ?? i,
            sub_indeks: si,
            alasan_potong: 'kata_kunci_keras',
          });
          boundsPecah.push(sub.mulai);
        });
      });
      boundsPecah.push(fbBounds[fbBounds.length - 1]);
      safeSegs = segsPecah;
      fbBounds = boundsPecah;
    }

    const SAFETY_FB = 0.42;
    const avgFbSpan = Math.max(1.8, durAudio / Math.max(2, safeSegs.length));
    const expandedFbUnits = buildExpandedLocalUnits({
      videoSumber,
      entryByVideoId,
      targetUnitSpanSec: avgFbSpan,
    });
    const fbHeroIds = new Set(
      expandedFbUnits
        .filter((u) => !u.isUnusable && (u.isScrollStopper || u.isPackagingHero))
        .map((u) => u.unitId)
    );
    const fbRoleSet = new Set(expandedFbUnits.filter((u) => !u.isUnusable).map((u) => u.src.role));
    const fbDualAvailable = fbRoleSet.has('demo') && fbRoleSet.has('detail');
    const hasPackagingAssetsFb = expandedFbUnits.some(
      (u) => !u.isUnusable && (u.isPackagingHero || u.brandVis >= 0.45)
    );
    const hitungSubFb = new Map<string, number>();
    const subPerFb = safeSegs.map((seg, i) => {
      const kunci = `seg:${seg.origIdx ?? i}`;
      const sub = hitungSubFb.get(kunci) || 0;
      hitungSubFb.set(kunci, sub + 1);
      return sub;
    });
    const fbPeranPerSeg = tandaiPeranPengenalanSlot(
      safeSegs.map((seg, i) => {
        const namaGenerikFb =
          !seg.name ||
          /^(hook|demo|masalah|bukti|cta|segmen\s*\d+)$/i.test(
            String(seg.name).trim()
          );
        const revealTeksFb =
          namaGenerikFb &&
          !seg.pillar &&
          teksRevealKuatLokal(seg.text, i, safeSegs.length);
        return {
          segmen_indeks: seg.origIdx ?? i,
          segmen_nama: revealTeksFb
            ? 'PRODUCT REVEAL + CURIOSITY'
            : seg.name,
          segmen_subtype:
            seg.subtype || (revealTeksFb ? 'reveal_curiosity' : null),
          pillar:
            seg.pillar || (revealTeksFb ? 'solusi_produk' : null),
          sub_indeks: subPerFb[i],
          indeks: i,
          teks: seg.text,
          visualDirection: seg.visual || null,
        };
      }),
      { aktif: revealAwalAktif() }
    ).map((h) => h.peran);
    const fbSlotPengenalanFlags = fbPeranPerSeg.map(
      (peran) => peran === 'pengenalan_utama'
    );
    const fbIndeksPengenalan = fbSlotPengenalanFlags.indexOf(true);
    const fbCadanganPengenalan = siapkanCadanganPengenalan({
      units: expandedFbUnits,
      jumlahSlotPengenalan: fbSlotPengenalanFlags.filter(Boolean).length,
      merekDisebut:
        fbIndeksPengenalan >= 0
          ? merekDisebutLokal(
              safeSegs[fbIndeksPengenalan].text,
              safeSegs[fbIndeksPengenalan].visual,
              properBrandTokens
            )
          : null,
    });

    interface FbBeamCand extends UnifiedBeamCandidate {
      unit: ExpandedLocalUnit;
      rawScore: number;
      isHookFb: boolean;
      isSolusiFb: boolean;
      segStart: number;
      segEnd: number;
      span: number;
      clipSpan: number;
      slotRole: string;
      fase: 'opening' | 'body' | 'closing';
      seg: {
        name: string;
        text: string;
        visual: string;
        overlay: string | undefined;
        origIdx?: number;
        parent_indeks?: number;
        sub_indeks?: number;
        breath_before_sec?: number;
        alasan_potong?: string;
        breath_crossed?: boolean;
      };
      segWordCount: number;
      segProsody: ReturnType<typeof computeLocalWindowProsody>;
      moodMeta: ReturnType<typeof inferLocalSlotMood>;
      finalEnergy: number;
      kataTimings: Array<{ kata: string; mulai: number; akhir: number }>;
      vocalStressTime: number;
      vocalStressWord: string | null;
      apexSyncOffsetMs?: number;
      anchorType: FourAnchorType;
      anchorStatus: 'valid' | 'perlu_perbaikan' | 'fleksibel';
      unmatchedVisualGap?: boolean;
      contractGapHint?: string | null;
      alignmentAudit: SlotAlignmentAudit;
      segmenSubtype: string;
      suggestedShot: string;
      slotPillarFb: string;
      slotPengenalan: boolean;
      nilaiPengenalan: NilaiPengenalanProduk;
      dicadangkanPengenalan: boolean;
      kataKunci: KataKunciTerdeteksi[];
      kataKunciUtama: KataKunciTerdeteksi | null;
      kataKunciStatus: StatusBuktiKataKunci | null;
      kataKunciSkor: number;
      labelBuktiVisual: string[];
    }

    const fbSlotMeta: UnifiedBeamSlotMeta[] = [];
    const fbScoredMatrix: FbBeamCand[][] = [];

    safeSegs.forEach((seg, i) => {
      const segStart = fbBounds[i];
      const segEnd = fbBounds[i + 1];
      const span = Math.max(0.8, segEnd - segStart);
      const origIdx = seg.origIdx ?? i;
      // Blueprint 1 segmen yang dipecah: role mengikuti posisi pecahan,
      // bukan nama segmen induk untuk semua pecahan.
      const dariSatuSegmen = seg.origTotal === 1 && safeSegs.length > 1;
      const role = dariSatuSegmen
        ? i === 0
          ? 'hook'
          : i === safeSegs.length - 1
            ? 'cta'
            : inferRoleFromIndex(i, safeSegs.length, '', seg.text)
        : inferRoleFromIndex(i, safeSegs.length, seg.name, seg.text);
      const fase: 'opening' | 'body' | 'closing' = role === 'hook' ? 'opening' : role === 'cta' ? 'closing' : 'body';
      const segTextLower = String(seg.text || '').toLowerCase();
      const clauseProfile = classifyClauseIllustration(seg.text, seg.name, seg.visual);
      const mentionsBrandFb = Array.from(properBrandTokens).some((tok) => segTextLower.includes(tok));
      const isHookFb = role === 'hook' || i === 0;
      const explicitSolusiFb =
        /\b(solusi|solusinya|kenalin|perkenalkan|rekomendasi|kemasan|merek|brand|nametag|name\s*tag|produk_hero)\b/i.test(
          `${seg.name || ''} ${seg.visual || ''}`
        ) ||
        /\b(solusi|solusinya|kenalin|pakai aja|cukup pakai|varian|kemasan|botol|merek|brand|label|name\s*tag|nametag)\b/i.test(
          segTextLower
        ) ||
        clauseProfile.requiresReadableBrand;
      const isSolusiFb =
        !isHookFb &&
        (explicitSolusiFb ||
          role === 'solusi' ||
          (mentionsBrandFb && clauseProfile.intent !== 'demonstration'));

      const sbRowFb = storyBeats?.find((b) => b.slot_idx === origIdx);
      const storyMetaphorFb = sbRowFb?.visual_metaphor?.trim() || null;
      const slotTokens = tokenizeLocalText(`${seg.text} ${seg.visual || ''} ${storyMetaphorFb || ''}`);
      const slotConceptSet = expandSharedSemanticTokens([
        ...slotTokens,
        ...clauseProfile.metaphorProxyTokens,
        ...(blueprint?.daftar_bukti || []).flatMap((b) => tokenizeLocalText(b)),
      ]);
      const segWordCount = seg.text.trim().split(/\s+/).filter(Boolean).length;
      const segProsody = computeLocalWindowProsody(audioAnalysis, segStart, segEnd, { wordCount: segWordCount });
      const moodMeta = inferLocalSlotMood(seg.text, role, i);
      if (sbRowFb) {
        if (sbRowFb.target_mood) moodMeta.emotion_tone = sbRowFb.target_mood;
        if (sbRowFb.contrast_role) moodMeta.contrast_role = sbRowFb.contrast_role;
        if (sbRowFb.transition_hint && i > 0) moodMeta.transition_in = sbRowFb.transition_hint;
      }
      const rawEnergyFb = segProsody ? Math.round((moodMeta.energy_score + segProsody.energyScore) * 0.5) : moodMeta.energy_score;
      const finalEnergy =
        sbRowFb && typeof sbRowFb.target_energy === 'number' && Number.isFinite(sbRowFb.target_energy)
          ? Math.max(1, Math.min(10, Math.round(sbRowFb.target_energy)))
          : rawEnergyFb;
      const fbKataTimings = buildLocalWordTimings(seg.text, segStart, segEnd, audioAnalysis?.silences, audioAnalysis?.intervals);
      const fbStress = extractVocalStressTimeFromTextAndTimings({
        text: seg.text,
        slotStart: segStart,
        slotEnd: segEnd,
        wordTimings: fbKataTimings,
        prosody200ms: audioAnalysis?.prosody200ms,
        productName: campaign.nama_produk || campaign.title,
      });
      const fbStressRel = Math.max(0.08, Math.min(span - 0.08, fbStress.vocalStressTime - segStart));

      const slotPillarFb =
        (dariSatuSegmen && i > 0 ? null : seg.pillar) ||
        (isHookFb ? 'hook' : isSolusiFb ? 'solusi_produk' : role === 'cta' ? 'penutup' : 'penjelasan_produk');
      const segmenSubtypeFb =
        seg.subtype ||
        deriveSegmentSubtype({
          segmentName: seg.name,
          visualDirection: seg.visual,
          spokenDialogue: seg.text,
        });
      const fbAnchor = resolveFourAnchorType({
        slotIdx: i,
        totalSlots: safeSegs.length,
        pillar: slotPillarFb,
        peranAlur: role,
        segmenNama: seg.name,
        fasePacing: fase,
        teks: seg.text,
      });
      const fbMerekAwal = merekDisebutLokal(seg.text, seg.visual, properBrandTokens);
      const fbKategoriKataKunci =
        blueprint?.product_category || campaign.nama_produk || campaign.title;
      const fbKataKunci = ekstrakKataKunciSlotLokal({
        teks: seg.text,
        kataTimings: fbKataTimings,
        mulai: segStart,
        akhir: segEnd,
        kategori: fbKategoriKataKunci,
        merek: fbMerekAwal,
        panduan: seg.visual || null,
        segmen: seg.name,
      });
      const fbKataKunciUtama = pilihKataKunciUtama(fbKataKunci);
      fbSlotMeta.push({
        anchorType: fbAnchor,
        hardGateStrict: fbAnchor !== 'PENDUKUNG',
        isPriorityHeroSlot: isHookFb || isSolusiFb || role === 'cta',
        isOpeningMicroCut: isHookFb,
        isSegmentSwitch: true,
        preferDetail: isSolusiFb || role === 'bukti' || role === 'cta',
        preferDemo: !isSolusiFb && role === 'demo',
        pillar: slotPillarFb,
        isCorePillar: fbAnchor !== 'PENDUKUNG',
        segmentIndex: origIdx,
        allowProductAbsent: false,
        clauseIntent: clauseProfile.intent,
        narrationText: seg.text,
        visualDirection: seg.visual || null,
        pengenalanPeran: fbPeranPerSeg[i],
        segmenNama: seg.name,
        segmenSubtype: segmenSubtypeFb,
        pengenalanSubIndeks: subPerFb[i],
        slotPengenalanProduk: fbPeranPerSeg[i] === 'pengenalan_utama',
        merekDisebut: fbMerekAwal,
        slotIndex: i,
      });
      Object.assign(fbSlotMeta[fbSlotMeta.length - 1], {
        kataKunci: fbKataKunci.map((k) => k.id),
        kataKunciUtama: fbKataKunciUtama?.id || null,
        kataKunciUtamaId: fbKataKunciUtama?.id || null,
        kataKunciLabel: fbKataKunciUtama?.teksCocok || null,
        kataKunciKekuatan: fbKataKunciUtama?.kekuatan || null,
        kataKunciSaran: fbKataKunciUtama?.saranShot || null,
        kataKunciJangkarDetik: fbKataKunciUtama?.detikJangkar ?? null,
        kataKunciLabelBukti: fbKataKunciUtama?.labelBukti || [],
      });

      const fbSlotPengenalan = fbSlotPengenalanFlags[i];
      const fbMerekDisebut = fbMerekAwal;
      const fbJangkarRel =
        fbKataKunciUtama?.kekuatan === 'keras' &&
        fbKataKunciUtama.detikJangkar != null &&
        !isHookFb &&
        !fbSlotPengenalan
          ? Math.max(
              0.08,
              Math.min(span - 0.08, fbKataKunciUtama.detikJangkar - segStart)
            )
          : null;

      const fbCands: FbBeamCand[] = expandedFbUnits.map((unit) => {
        const src = unit.src;
        const entry = unit.entry;
        const ev = unit.subEvent;
        const nilaiPengenalan = nilaiPengenalanLokal({
          entry,
          ev,
          merekDisebut: fbMerekDisebut,
          panduanVisual: seg.visual || null,
          teksKlausa: seg.text,
        });
        const dicadangkanPengenalan =
          fbCadanganPengenalan.unitIds.has(unit.unitId);
        const fbLabelBukti = labelBuktiUnitLokal({
          entry,
          ev,
          merek: fbMerekDisebut || fbKataKunciUtama?.merek || null,
          kategori: fbKategoriKataKunci,
        });
        const fbNilaiKataKunci = nilaiKataKunciKandidatLokal({
          kataKunci: fbKataKunci,
          utama: fbKataKunciUtama,
          labelBukti: fbLabelBukti,
          segmen: seg.name,
          hook: isHookFb,
        });
        const jendelaMikroFb =
          fbSlotPengenalan && nilaiPengenalan.lolos
            ? bentukJendelaUnboxingMikro({
                mulai: unit.startSec,
                akhir: unit.endSec,
                awalRangkaian: unit.startSec,
                puncak: unit.apexPeakSec,
                durasiTarget: span,
              })
            : null;
        const clipSpan = jendelaMikroFb
          ? Math.max(
              0.5,
              Math.min(
                Math.min(src.durasi, Math.max(0.5, span)),
                Math.max(0.5, jendelaMikroFb.akhir - jendelaMikroFb.mulai)
              )
            )
          : Math.min(src.durasi, Math.max(0.5, span));
        const maxStart = Math.max(0, src.durasi - clipSpan);
        const fbAligned = computeAlignedSlotClipOffset({
          unitStart: unit.startSec,
          unitEnd: unit.endSec,
          slotDuration: clipSpan,
          isOpeningHook: isHookFb,
          prosodySyncEnabled: true,
          vocalStressRel: fbJangkarRel ?? fbStressRel,
          isActionPeak: unit.isActionPeak,
          apexStart: unit.apexStartSec,
          apexEnd: unit.apexEndSec,
          apexPeakT: unit.apexPeakSec,
          peakMotionOffset: unit.peakMotionOffset,
          gerakAwal: ev?.motion_score ?? entry?.motion_score ?? null,
          preferActionOrDemo: clauseProfile.requiresMotionAction || src.role === 'demo',
        });
        const startOffset = jendelaMikroFb
          ? Number(Math.max(0, Math.min(maxStart, jendelaMikroFb.mulai)).toFixed(3))
          : Number(Math.max(0, Math.min(maxStart, fbAligned.startOffset)).toFixed(3));

        let hits = 0;
        unit.conceptSet.forEach((t) => {
          if (slotConceptSet.has(t)) hits++;
        });

        let sc = unit.isUnusable ? -900 : 120 + hits * 12;
        if (!unit.isUnusable) sc += fbNilaiKataKunci.delta;
        if (fbSlotPengenalan) {
          sc += nilaiPengenalan.lolos
            ? 260 +
              nilaiPengenalan.skor * 2 +
              tierPengenalanLokal(nilaiPengenalan) * 120 +
              subRankKeadaanPengenalanLokal(nilaiPengenalan) * 2
            : -320;
        } else if (dicadangkanPengenalan) {
          sc -= 420;
        } else if (
          (nilaiPengenalan.rangkaianLengkap ||
            tierPengenalanLokal(nilaiPengenalan) >= 3) &&
          revealAwalAktif()
        ) {
          sc -= fbPeranPerSeg[i] === 'pengenalan_lanjutan' ? 380 : 320;
        }
        if (
          fbIndeksPengenalan >= 0 &&
          i === fbIndeksPengenalan + 1 &&
          fbCadanganPengenalan.metaTerbaik &&
          !cekKesinambunganKemasan(
            fbCadanganPengenalan.metaTerbaik,
            metaKeadaanLokal(entry, ev)
          ).lolos
        ) {
          sc -= 220;
        }
        if (fbAligned.apexSyncOffsetMs != null && Math.abs(fbAligned.apexSyncOffsetMs) <= 180) {
          sc += 14;
        }

        const fbRowByKey = segmentSemanticSimByKey?.[origIdx];
        const semSim =
          fbRowByKey?.[unit.simKey] ??
          fbRowByKey?.[unit.clipSimKey] ??
          (Array.isArray(segmentSemanticSimMatrix) && unit.sIdx >= 0 ? segmentSemanticSimMatrix[origIdx]?.[unit.sIdx] : undefined);
        if (typeof semSim === 'number' && Number.isFinite(semSim)) {
          sc += Math.round((semSim - 0.35) * 140);
        }

        const fbCategory =
          ev?.content_category ||
          (unit.isPackagingHero ? 'kemasan' : src.role === 'detail' ? 'detail_produk' : src.role === 'demo' ? 'demo_pemakaian' : 'broll');
        const fbTags = Array.from(new Set([...(ev?.visual_tags || []), ...(entry?.visual_tags || [])]));
        const fbAntiTags = Array.from(new Set([...(ev?.anti_match_tags || []), ...(entry?.anti_match_tags || [])]));
        const fbMood = ev?.emotion_mood || entry?.emotion_mood || null;
        if (ev || fbAntiTags.length > 0 || fbTags.length > 0) {
          const evContra = computeIllustrationContradictionPenalty({
            clauseProfile,
            unitCategory: fbCategory,
            unitPolarity: ev?.polarity || null,
            unitSummary: ev?.event_label || entry?.visual_summary || src.file,
            unitTags: fbTags,
            antiMatchTags: fbAntiTags,
            clauseTokens: slotTokens,
            unitMood: fbMood,
            motionLevel: ev?.motion_score ?? entry?.motion_score ?? 0.45,
          });
          sc += -evContra.penaltyNorm * 125 + (ev && ev.polarity === clauseProfile.polarity ? 26 : 0);
        }
        const fbModality = evaluateNarrationVisualModalityMatch({
          spokenText: seg.text,
          visualCue: seg.visual || storyMetaphorFb || '',
          spokenTokens: slotTokens,
          humanPresence: ev?.human_presence || entry?.human_presence,
          shotType: unit.shotType,
          contentCategory: fbCategory,
          hasTalkingHead: ev?.has_talking_head ?? entry?.has_talking_head,
          macroDetailQuality: ev?.macro_detail_quality ?? entry?.macro_detail_quality,
          isPackagingHero: unit.isPackagingHero,
          visibleActions: ev?.visible_actions || entry?.visible_actions,
          visibleObjects: ev?.visible_objects || entry?.visible_objects,
          visualTags: fbTags,
          eventLabel: ev?.event_label,
          visualSummary: entry?.visual_summary,
        });
        if (fbModality.deltaNorm !== 0) {
          sc += Math.round(fbModality.deltaNorm * 135);
        }

        // Kontrak semantik + syarat keras yang sama dengan jalur SRT/server.
        const fbContract: VisualRequirementContract = buildSlotSemanticContract({
          slotIdx: i,
          totalSlots: safeSegs.length,
          pillar: slotPillarFb,
          peranAlur: role,
          segmenNama: seg.name,
          segmentSubtype: segmenSubtypeFb,
          structureName: blueprint?.structure_name || null,
          fasePacing: fase,
          teks: seg.text,
          visualDirection: seg.visual || storyMetaphorFb || '',
          requiredParts: slotTokens.filter((t) =>
            /jahitan|kerah|kancing|resleting|saku|tekstur|serat|bahan|pipet|tutup|label|logo|warna|ukuran|size|lengan|tali|sol/.test(
              t
            )
          ),
          preferredShotScale: fbAnchor === 'DETAIL_PRODUK' ? 'close-up' : null,
          clauseIntent: clauseProfile.intent,
          requireBrandVisible: slotPillarFb === 'solusi_produk' || isSolusiFb,
          aiContract: sbRowFb?.visual_contract || null,
        });
        const fbContractEval = evaluateContractVisualMatch(fbContract, {
          polarity: ev?.polarity || null,
          shotType: unit.shotType,
          role: src.role,
          contentCategory: fbCategory,
          activityPhase: ev?.activity_phase || null,
          unboxingStage: ev?.unboxing_stage || null,
          isScrollStopper: unit.isScrollStopper,
          scrollStopScore: ev?.scroll_stop_score ?? null,
          isActionPeak: unit.isActionPeak,
          isPackagingHero: unit.isPackagingHero,
          isUnboxingReveal: Boolean(ev?.is_unboxing_reveal || entry?.is_unboxing_reveal),
          isPackingHero: Boolean(ev?.is_packing_hero || entry?.is_packing_hero),
          isProductInUse: Boolean(ev?.is_product_in_use),
          hasColorVariants: Boolean(ev?.has_color_variants),
          brandVisibilityScore: unit.brandVis,
          macroDetailQuality: ev?.macro_detail_quality ?? entry?.macro_detail_quality,
          motionScore: ev?.motion_score ?? entry?.motion_score,
          sharpnessScore: ev?.sharpness_score ?? entry?.sharpness_score,
          visibleParts: ev?.visible_parts,
          visibleObjects: ev?.visible_objects || entry?.visible_objects,
          visibleActions: ev?.visible_actions || entry?.visible_actions,
          visualTags: fbTags,
          eventLabel: ev?.event_label,
          visualSummary: entry?.visual_summary,
          emptyMomentType: ev?.empty_moment_type || entry?.empty_moment_type || null,
          hasProductVisible: ev?.has_product_visible ?? entry?.has_product_visible ?? null,
          hasMeaningfulActivity:
            ev?.has_meaningful_activity ?? entry?.has_meaningful_activity ?? null,
          visibleTextOcr: unit.ocrList,
          sceneClass: (ev as any)?.scene_class || (entry as any)?.scene_class || null,
          unitPillar: ev?.affiliate_pillar || null,
          humanPresence: ev?.human_presence || entry?.human_presence || null,
        });
        sc += Math.round(fbContractEval.score * 125);
        if (fbContractEval.hardGate.strict && !fbContractEval.hardGate.pass) {
          sc -= 150;
        }
        const fbAlignmentAudit = buildSlotAlignmentAudit({
          contract: fbContract,
          contractEval: fbContractEval,
          panduanVisualScore: seg.visual ? Math.min(1, hits / 4) : null,
          narrationScore: Math.min(1, hits / 5),
          timingScore:
            fbAligned.apexSyncOffsetMs != null
              ? Math.max(0, 1 - Math.abs(fbAligned.apexSyncOffsetMs) / 600)
              : unit.isActionPeak
                ? 0.7
                : null,
          qualityScore: Math.max(
            0,
            Math.min(
              1,
              0.5 * (ev?.sharpness_score ?? entry?.sharpness_score ?? 0.45) +
                0.3 *
                  (ev?.macro_detail_quality ??
                    entry?.macro_detail_quality ??
                    ev?.sharpness_score ??
                    0.45) +
                0.2 * Math.min(1, (ev?.motion_score ?? entry?.motion_score ?? 0.35) / 0.6)
            )
          ),
        });

        if (manualFeedbackRules.length > 0) {
          const fbManual = scoreCandidateWithManualFeedback({
            rules: manualFeedbackRules,
            clauseText: seg.text,
            peranAlur: role,
            candidateVideoId: src.id,
            candidateVideoFile: src.file,
            candidateText: `${ev?.event_label || ''} ${entry?.visual_summary || ''}`,
            candidateTags: fbTags,
            candidateShotType: unit.shotType,
          });
          if (fbManual.delta !== 0) {
            sc += Math.round(fbManual.delta * 135);
          }
        }
        if (swapLearningState.enabled && swapLearningState.events.length > 0) {
          const swapBias = computeSwapBias(swapLearningState, {
            pattern: {
              anchor: fbContract.anchorType || null,
              segmentName: fbContract.originalSegmentName || null,
              segmentSubtype: fbContract.segmentSubtype || null,
              structureName: fbContract.structureName || null,
              peranAlur: role,
            },
            candidate: {
              parts: ev?.visible_parts || entry?.visible_parts || [],
              actions: ev?.visible_actions || entry?.visible_actions || [],
              tags: fbTags,
              shotType: unit.shotType,
              videoFile: src.file,
            },
            hardGatePass: fbContractEval.hardGate.pass,
            strict: fbContractEval.hardGate.strict,
          });
          if (swapBias !== 0) sc += Math.round(swapBias * 135);
        }

        if (isHookFb) {
          if (unit.isScrollStopper) sc += 84;
          if (entry?.fit_roles?.some((r) => /opening|hook|before_problem/i.test(r))) sc += 24;
          const fbMotion = ev?.motion_score ?? entry?.motion_score ?? 0.3;
          if (fbMotion >= 0.45) sc += 20;
          if (!unit.isScrollStopper && fbMotion < 0.24 && ev?.polarity !== 'problem') sc -= 42;
        }
        const fbOcrJoined = unit.ocrList.join(' ').toLowerCase();
        const fbBrandHits = Array.from(productBrandTokens).filter((tok) => fbOcrJoined.includes(tok)).length;
        if (!isHookFb && (isSolusiFb || clauseProfile.requiresReadableBrand || mentionsBrandFb || role === 'cta' || role === 'bukti')) {
          if (unit.isPackagingHero) sc += 68;
          if (unit.brandVis > 0) sc += Math.round(unit.brandVis * 52);
          if (fbBrandHits > 0) sc += Math.min(80, fbBrandHits * 38);
          if (hasPackagingAssetsFb && !unit.isPackagingHero && unit.brandVis < 0.35 && fbBrandHits === 0) sc -= 52;
        }
        if (role === 'demo' && src.role === 'demo') sc += 18;
        if ((role === 'bukti' || role === 'cta') && src.role === 'detail') sc += 18;

        return {
          unitId: unit.unitId,
          videoId: src.id,
          binKey: `${src.id}_b${Math.floor(startOffset / 3)}`,
          startSec: startOffset,
          durationSec: clipSpan,
          score: Number((sc / 100).toFixed(4)),
          shotType: unit.shotType,
          role: src.role || 'umum',
          dhash: unit.dhash,
          lumaAvg: ev?.avg_luma ?? entry?.avg_luma ?? null,
          proofScore: Math.max(25, Math.min(98, Math.round(60 + hits * 8))),
          isUnusable: unit.isUnusable,
          sceneForbidden: unit.sceneForbidden,
          sceneForbiddenReasons: unit.sceneForbiddenReasons,
          evidenceScore: unit.evidenceScore,
          peakInsideWindow: unit.peakInsideWindow,
          tailRatio: unit.tailRatio,
          ...(() => {
            const maksud = klasifikasiMaksudKlausa({ teksKlausa: seg?.text || seg?.name || '', panduanVisual: seg?.visual || '', pilar: seg?.pillar }).maksud;
            const bukti = skorBuktiAdegan(maksud, fiturBuktiDariMetadata({ ...(entry as any), ...(ev as any), shotType: unit.shotType }));
            return { maksudKlausa: maksud, buktiMaksudSkor: bukti.skor, buktiMaksudLolos: bukti.lolos };
          })(),
          isActionPeak: unit.isActionPeak,
          unitPillar: ev?.affiliate_pillar || null,
          unboxingStage: ev?.unboxing_stage || null,
          hasProductVisible: ev?.has_product_visible ?? entry?.has_product_visible ?? null,
          hasVerifiedVision: Boolean((ev?.event_label || entry?.visual_summary) && (ev?.has_product_visible ?? entry?.has_product_visible) != null),
          isScrollStopper: Boolean(ev?.is_scroll_stopper || entry?.is_scroll_stopper),
          isUnboxingReveal: Boolean(ev?.is_unboxing_reveal || entry?.is_unboxing_reveal),
          isProductInUse: Boolean(ev?.is_product_in_use),
          hasColorVariants: Boolean(ev?.has_color_variants),
          variantKey: (ev as any)?.variant_key || (entry as any)?.variant_key || null,
          warnaDominanProduk:
            (ev as any)?.warna_dominan_produk ||
            (entry as any)?.warna_dominan_produk ||
            null,
          varianLabel:
            (ev as any)?.varian_label || (entry as any)?.varian_label || null,
          isPackingHero: Boolean(ev?.is_packing_hero || entry?.is_packing_hero),
          keadaanProduk: nilaiPengenalan.keadaan,
          keadaanKeyakinan: nilaiPengenalan.keyakinan,
          merekTerbaca: nilaiPengenalan.merek.teksTerbaca.join(' ') || null,
          pengenalanLolos: nilaiPengenalan.lolos,
          pengenalanSkor: nilaiPengenalan.skor,
          pengenalanGagal: nilaiPengenalan.gagal,
          merekStatus: fbMerekDisebut ? nilaiPengenalan.merek.status : 'tidak_disebut',
          rangkaianLengkap: nilaiPengenalan.rangkaianLengkap,
          sceneKey: nilaiPengenalan.rangkaianLengkap
            ? `unboxing:${src.id}:${unit.unitId}`
            : null,
          kunciSumber: (entry as any)?.source_sha256 || (entry as any)?.sha256 || null,
          isPackagingHero:
            metaKeadaanLokal(entry, ev).is_packaging_hero ?? null,
          kemasanUtuh: nilaiPengenalan.keadaan === 'terbungkus',
          isBrandHero:
            metaKeadaanLokal(entry, ev).is_packaging_hero === false
              ? false
              : unit.isPackagingHero || unit.brandVis >= 0.6,
          isMacroDetail: (ev?.macro_detail_quality ?? entry?.macro_detail_quality ?? 0) >= 0.55 || unit.shotType === 'close-up',
          isClosingHero: Boolean(ev?.is_packing_hero || entry?.is_packing_hero || ev?.is_product_in_use || ev?.has_color_variants),
          unit,
          rawScore: sc,
          isHookFb,
          isSolusiFb,
          segStart,
          segEnd,
          span,
          clipSpan,
          slotRole: role,
          fase,
          seg,
          segWordCount,
          segProsody,
          moodMeta,
          finalEnergy,
          kataTimings: fbKataTimings,
          vocalStressTime: fbStress.vocalStressTime,
          vocalStressWord: fbStress.vocalStressWord,
          apexSyncOffsetMs: fbAligned.apexSyncOffsetMs,
          hardGatePass: fbContractEval.hardGate.pass,
          hardGateFailures: fbContractEval.hardGate.failures.map((f) => f.code),
          unmatchedVisualGap: !fbContractEval.meetsContract,
          anchorType: fbAnchor,
          anchorStatus:
            fbAnchor === 'PENDUKUNG'
              ? 'fleksibel'
              : fbContractEval.meetsContract
                ? 'valid'
                : 'perlu_perbaikan',
          contractGapHint: fbContractEval.gapHint,
          alignmentAudit: fbAlignmentAudit,
          segmenSubtype: segmenSubtypeFb,
          suggestedShot: buildSuggestedShotForContract(
            fbContract,
            fbContractEval.hardGate.failures
          ),
          slotPillarFb,
          slotPengenalan: fbSlotPengenalan,
          nilaiPengenalan,
          dicadangkanPengenalan,
          kataKunci: fbKataKunci,
          kataKunciUtama: fbKataKunciUtama,
          kataKunciStatus: fbNilaiKataKunci.status,
          kataKunciSkor: fbNilaiKataKunci.skor,
          labelBuktiVisual: fbLabelBukti.map((l) => l.label),
        } as FbBeamCand;
      });

      // Filter keras pengenalan/cadangan, sama seperti jalur SRT.
      let fbFinalCands = fbCands;
      if (fbSlotPengenalan) {
        // Gelombang 11 jalur fallback: tier dulu, jarak kemudian
        // (sama seperti jalur SRT).
        const poolJarakFb = fbDualAvailable
          ? fbCands.filter((c) => c.role === 'demo')
          : fbCands;
        fbFinalCands = saringPoolUtamaPengenalanLokal(
          fbCands,
          poolJarakFb.length > 0 ? poolJarakFb : fbCands,
          'demo'
        );
      } else if (fbCadanganPengenalan.unitIds.size > 0) {
        const tanpaCadangan = fbCands.filter(
          (c) => !c.dicadangkanPengenalan
        );
        if (tanpaCadangan.length > 0) fbFinalCands = tanpaCadangan;
      }
      if (fbKataKunciUtama?.kekuatan === 'keras' && !isHookFb) {
        fbFinalCands = saringPoolKataKunciLokal(
          fbCands,
          fbFinalCands,
          fbAnchor === 'DETAIL_PRODUK' ? 'detail' : 'demo',
          { keras: true, batasiKePoolAwal: fbSlotPengenalan }
        );
      }
      fbFinalCands.sort((a, b) => b.rawScore - a.rawScore);
      fbScoredMatrix.push(fbFinalCands);
    });

    fbScoredMatrix.forEach((cands, i) => {
      qcPoolBySegmentLocal.set(
        `segmen:${safeSegs[i]?.origIdx ?? i}`,
        cands.map((c) => ({
          key: `unit:${c.unitId}`,
          durationSec: Math.max(0, c.unit.endSec - c.unit.startSec),
          hardGatePass: c.hardGatePass ?? null,
          usable: !c.isUnusable,
          ...({
            kataKunciStatus: c.kataKunciStatus,
            kata_kunci_status: c.kataKunciStatus,
          } as any),
        }))
      );
    });

    const fbBeamSelection = runUnifiedEditorialBeamSearch({
      slots: fbSlotMeta,
      scoredMatrix: fbScoredMatrix,
      videoCount: videoSumber.length,
      heroUnitIds: fbHeroIds,
      hasDetailAndDemo: fbDualAvailable,
      enforceRoleQuota: false,
      strictNoReuse: Boolean(campaign.larang_pakai_ulang_ketat),
      strictAffiliateGate: true,
      enforceChronological: true,
      safetyBufferSec: SAFETY_FB,
      beamWidth: 10,
      topBranch: 8,
    });

    const slotTerpilihFb: any[] = [];
    fbBeamSelection.chosenPerSlot.forEach((choice, i) => {
      let chosen = choice.candidate;
      let unit = chosen.unit;
      let src = unit.src;
      let entry = unit.entry;
      let srcTotal = src.durasi;
      const clipSpan = chosen.clipSpan;
      let maxStart = Math.max(0, srcTotal - clipSpan);
      let sumberMulai = Math.max(0, Math.min(maxStart, chosen.startSec));
      const objekFb = (cand: any, mulai: number) => ({
        video_id: cand.unit.src.id,
        sumber_mulai: mulai,
        sumber_durasi: clipSpan,
        unit: cand.unit.unitId,
        rangkaian_lengkap: Boolean(cand.rangkaianLengkap || cand.nilaiPengenalan?.rangkaianLengkap),
        sceneKey: cand.sceneKey || null,
        source_sha256: cand.kunciSumber || null,
        visual_dhash: cand.dhash || cand.unit.dhash || null,
        event_mulai: cand.unit.startSec,
        event_akhir: cand.unit.endSec,
        pengenalan_peran: fbPeranPerSeg[i],
      });
      const bebasFb = (cand: any, mulai: number) =>
        !antiUlangAktif() ||
        kandidatBebasAntiUlangLokal(objekFb(cand, mulai), i, [...slotTerpilihFb, objekFb(cand, mulai)] as any[]);
      const offsetBebasFb = (cand: any, diinginkan: number) => {
        const bebas = cariJendelaBebas({
          videoId: cand.unit.src.id,
          kunciSumber: cand.kunciSumber || null,
          rentangEvent: {
            mulai: cand.unit.startSec,
            akhir: cand.unit.endSec,
            sceneKey: cand.sceneKey || null,
            dhash: cand.dhash || cand.unit.dhash || null,
          },
          durasi: clipSpan,
          terpakai: slotTerpilihFb.map((sl, j) => jendelaSumberSlotLokal(sl, j)),
          mulaiDiinginkan: diinginkan,
          slotIndeks: i,
        });
        return bebas && bebasFb(cand, bebas.mulai) ? bebas.mulai : null;
      };
      if (!bebasFb(chosen, sumberMulai)) {
        const altInUnit = offsetBebasFb(chosen, sumberMulai);
        if (altInUnit !== null) {
          sumberMulai = altInUnit;
        } else {
          for (const alt of [...(fbScoredMatrix[i] || [])].sort((a, b) => b.rawScore - a.rawScore)) {
            if (alt.unitId === chosen.unitId || alt.isUnusable) continue;
            const altWindow = offsetBebasFb(alt, alt.startSec);
            if (altWindow === null) continue;
            chosen = alt;
            unit = alt.unit;
            src = alt.unit.src;
            entry = alt.unit.entry;
            srcTotal = src.durasi;
            maxStart = Math.max(0, srcTotal - clipSpan);
            sumberMulai = altWindow;
            break;
          }
          // Tanpa alternatif bebas: pertahankan event + flag lewat
          // gerbang final, bukan pindai file/modulo buta.
        }
      }

      const gentleRatio = chosen.span / Math.max(0.3, clipSpan);
      const visualLeadSec =
        i > 0 &&
        (chosen.moodMeta.transition_in === 'j_cut' ||
          chosen.moodMeta.contrast_role === 'climax_payoff' ||
          chosen.moodMeta.contrast_role === 'reversal')
          ? 0.15
          : 0;

      const fbFocusInfo = resolvePreferredUnitFocus({
        brandFocusBox: unit.subEvent?.brand_focus_box || entry?.brand_focus_box || null,
      });
      const fbFocusBox = fbFocusInfo.effectiveRoiBox || null;
      const fbOcr = unit.ocrList;
      const fbBrandVis = unit.brandVis;
      const fbPkgHero = unit.isPackagingHero;

      slots.push({
        indeks: i,
        mulai: Number(chosen.segStart.toFixed(3)),
        akhir: Number(chosen.segEnd.toFixed(3)),
        durasi: Number(chosen.span.toFixed(3)),
        teks_asli: chosen.seg.text,
        teks_terjemahan: chosen.seg.text,
        padat: chosen.segWordCount >= 10,
        kata: chosen.kataTimings,
        video_id: src.id,
        video_file: src.file,
        video_path: src.path,
        sumber_mulai: sumberMulai,
        sumber_durasi: Number(clipSpan.toFixed(3)),
        faktor_slowmo: Number(Math.min(1.35, Math.max(1, gentleRatio)).toFixed(3)),
        arah_zoom: i % 2 === 0 ? 'in' : 'out',
        kekuatan_zoom: i === 0 ? 0.04 : 0.022,
        jenis_bidikan: unit.subEvent?.shot_type || (src.role === 'detail' ? 'close_up' : 'medium'),
        isi_utama: unit.subEvent?.event_label || entry?.visual_summary || chosen.seg.visual || null,
        event_label: unit.subEvent?.event_label || entry?.visual_summary || undefined,
        peran_alur: chosen.slotRole,
        segmen_nama: chosen.seg.name,
        segmen_indeks: chosen.seg.origIdx ?? i,
        arahan_visual: chosen.seg.visual || null,
        overlay_segmen: chosen.seg.overlay || null,
        fase_pacing: chosen.fase,
        alasan: fbPkgHero && chosen.isSolusiFb
          ? `Kemasan/Brand fokus (${src.file})`
          : chosen.isHookFb && unit.isScrollStopper
            ? `Hook Scroll-Stopper (${src.file})`
            : unit.subEvent?.event_label || chosen.seg.visual || `Segmen ${chosen.seg.name}`,
        label_bukti: Array.from(
          new Set([
            ...(chosen.kataKunci || []).map((k) => k.id),
            ...(blueprint?.daftar_bukti?.slice(0, 2) || []),
          ])
        ).slice(0, 4),
        ...fieldKataKunciSlotLokal({
          kataKunci: chosen.kataKunci || [],
          utama: chosen.kataKunciUtama || null,
          status: chosen.kataKunciStatus || null,
          labelBuktiVisual: chosen.labelBuktiVisual || [],
        }),
        terkunci: false,
        kategori_media: src.role || 'umum',
        emotion_tone: chosen.moodMeta.emotion_tone,
        energy_score: chosen.finalEnergy,
        dramatic_pause_after: Boolean(chosen.segProsody?.dramaticPauseAfter),
        contrast_role: chosen.moodMeta.contrast_role,
        transition_in: chosen.moodMeta.transition_in,
        ...(storyBeats?.find((b) => b.slot_idx === (chosen.seg.origIdx ?? i))?.visual_metaphor
          ? { visual_metaphor: storyBeats.find((b) => b.slot_idx === (chosen.seg.origIdx ?? i))!.visual_metaphor }
          : {}),
        ...(chosen.moodMeta.transition_in === 'j_cut' ? { j_cut_lead_sec: 0.2 } : {}),
        ...(chosen.moodMeta.transition_in === 'l_cut' ? { l_cut_tail_sec: 0.2 } : {}),
        ...(visualLeadSec > 0 ? { visual_lead_sec: visualLeadSec } : {}),
        ...(fbPkgHero ? { is_packaging_hero: true } : {}),
        ...(fbOcr.length ? { visible_text_ocr: fbOcr } : {}),
        ...(fbBrandVis > 0 ? { brand_visibility_score: Number(fbBrandVis.toFixed(3)) } : {}),
        ...(fbFocusBox
          ? { roi_box: fbFocusBox, brand_focus_box: fbFocusBox, focus_x: fbFocusInfo.focusX, focus_y: fbFocusInfo.focusY }
          : { focus_x: fbFocusInfo.focusX, focus_y: fbFocusInfo.focusY }),
        ...(unit.isActionPeak ? { apex_terdeteksi: true } : {}),
        ...(unit.apexStartSec != null ? { apex_start: unit.apexStartSec } : {}),
        ...(unit.apexEndSec != null ? { apex_end: unit.apexEndSec } : {}),
        ...(unit.apexPeakSec != null ? { apex_peak_t: unit.apexPeakSec } : {}),
        ...(typeof (unit.subEvent?.avg_luma ?? entry?.avg_luma) === 'number'
          ? { luma_avg: Number((unit.subEvent?.avg_luma ?? entry?.avg_luma)!.toFixed(3)) }
          : {}),
        ...(typeof (unit.subEvent?.warmth_score ?? entry?.warmth_score) === 'number'
          ? { warmth_score: Number((unit.subEvent?.warmth_score ?? entry?.warmth_score)!.toFixed(3)) }
          : {}),
        ...((unit.subEvent?.has_clean_diegetic_audio ?? entry?.has_clean_diegetic_audio)
          ? { diegetic_audio_aktif: true }
          : {}),
        vocal_stress_time: chosen.vocalStressTime,
        ...(chosen.vocalStressWord ? { vocal_stress_word: chosen.vocalStressWord } : {}),
        ...(chosen.apexSyncOffsetMs != null ? { apex_sync_offset_ms: chosen.apexSyncOffsetMs } : {}),
        affiliate_pillar: chosen.slotPillarFb as AffiliateStoryPillar,
        anchor_type: chosen.anchorType,
        anchor_status: chosen.anchorStatus,
        segmen_subtype: chosen.segmenSubtype,
        struktur_asli: chosen.alignmentAudit.struktur_asli,
        skor_keselarasan: chosen.alignmentAudit,
        syarat_keras: chosen.alignmentAudit.syarat_keras,
        sentence_complete: !isDanglingTailWord(chosen.seg.text.trim().split(/\s+/).pop() || ''),
        sub_indeks: subPerFb[i],
        pengenalan_peran: fbPeranPerSeg[i],
        rangkaian_lengkap: Boolean(chosen.rangkaianLengkap || chosen.nilaiPengenalan?.rangkaianLengkap),
        unit: unit.unitId,
        sceneKey: chosen.sceneKey || null,
        source_sha256: chosen.kunciSumber || undefined,
        visual_dhash: chosen.dhash || unit.dhash || null,
        dhash: chosen.dhash || unit.dhash || null,
        event_mulai: unit.startSec,
        event_akhir: unit.endSec,
        ...(choice.overlapReuse ? { pakai_ulang_slot: true } : {}),
        ...(chosen.unmatchedVisualGap ? { unmatched_visual_gap: true } : {}),
        ...(chosen.contractGapHint ? { gap_hint: chosen.contractGapHint } : {}),
        ...((chosen.unmatchedVisualGap && chosen.anchorType !== 'PENDUKUNG')
          ? {
              footage_kurang: true,
              missing_reason:
                chosen.contractGapHint ||
                `Visual belum memenuhi syarat struktur ${chosen.anchorType}`,
              suggested_shot_to_record:
                chosen.suggestedShot || buildSuggestedShotForAnchor(chosen.anchorType),
            }
          : {}),
        ...(chosen.kataKunciUtama?.kekuatan === 'keras' &&
        chosen.kataKunciStatus === 'belum_ada'
          ? {
              footage_kurang: true,
              unmatched_visual_gap: true,
              missing_reason: `Belum ada visual yang membuktikan kata kunci “${chosen.kataKunciUtama.teksCocok}” (${chosen.kataKunciUtama.label.toLowerCase()}). ${chosen.kataKunciUtama.saranShot}`,
              gap_hint: `Belum ada visual yang membuktikan kata kunci “${chosen.kataKunciUtama.teksCocok}”. ${chosen.kataKunciUtama.saranShot}`,
              suggested_shot_to_record: chosen.kataKunciUtama.saranShot,
              status_bukti: 'perlu_cek' as const,
            }
          : {}),
      });
      slotTerpilihFb.push(slots[slots.length - 1]);
    });

    // Metadata splitter jeda napas diteruskan ke slot rencana untuk QC.
    slots.forEach((s, i) => {
      const seg = safeSegs[i];
      if (seg && seg.alasan_potong) {
        Object.assign(s, {
          parent_indeks: seg.parent_indeks ?? seg.origIdx ?? i,
          sub_indeks: seg.sub_indeks ?? 0,
          breath_before_sec: seg.breath_before_sec ?? 0,
          alasan_potong: seg.alasan_potong,
          breath_crossed: Boolean(seg.breath_crossed),
        });
      }
    });

    footageShortageReuse = evaluateTrueFootageShortage({
      totalUniqueSourceDuration,
      durAudio,
      overlapReuseCount: fbBeamSelection.overlapReuseCount,
      slots,
      videoDurationsById: new Map(videoSumber.map((v) => [Number(v.id), Number(v.durasi || 0)])),
    });
  }

  // Pillar 3 1-Pass Post-Visual-Match Feedback Loop:
  // If any non-hook slot (< 2.3s) carries packaging hero, >=2 OCR tokens, or dense macro detail,
  // gently borrow up to needed time from its adjacent compatible slot (keeping neighbor >= 0.95s)
  // and snapping the shifted boundary to a nearby silence gap when available.
  if (slots.length >= 2) {
    const silences = audioAnalysis?.silences || [];
    for (let i = 1; i < slots.length; i++) {
      const s = slots[i];
      if (!s || s.peran_alur === 'hook' || s.fase_pacing === 'opening') continue;
      const curDur = Number(s.akhir) - Number(s.mulai);
      const hasComplexOcr = Array.isArray(s.visible_text_ocr) && s.visible_text_ocr.length >= 2;
      const isComplexVisual =
        Boolean(s.is_packaging_hero) ||
        hasComplexOcr ||
        (String(s.jenis_bidikan || '').includes('close') && Boolean(s.padat));
      if (!isComplexVisual || curDur >= 2.3) continue;

      const needed = 2.3 - curDur;
      const next = i + 1 < slots.length ? slots[i + 1] : null;
      if (next && Number(next.akhir) - Number(next.mulai) >= 0.95 + needed) {
        let newCut = Number(s.akhir) + needed;
        let bestSilDist = 0.35;
        for (const sil of silences) {
          const mid = (sil.start + sil.end) * 0.5;
          if (Math.abs(mid - newCut) < bestSilDist && mid - Number(s.mulai) >= 2.15 && Number(next.akhir) - mid >= 0.95) {
            bestSilDist = Math.abs(mid - newCut);
            newCut = mid;
          }
        }
        s.akhir = Number(newCut.toFixed(3));
        s.durasi = Number((s.akhir - Number(s.mulai)).toFixed(3));
        next.mulai = s.akhir;
        next.durasi = Number((Number(next.akhir) - next.mulai).toFixed(3));
        const vidDur = videoSumber.find((v) => v.id === s.video_id)?.durasi || s.durasi;
        const maxAvail = Math.max(Number(s.sumber_durasi || 0.5), vidDur - Number(s.sumber_mulai || 0));
        const calonSpan = Number(Math.min(maxAvail, s.durasi).toFixed(3));
        if (
          calonSpan <= Number(s.sumber_durasi || 0) ||
          kandidatBebasAntiUlangLokal({ ...s, sumber_durasi: calonSpan }, i, slots as any[])
        ) {
          s.sumber_durasi = calonSpan;
        }
      }
    }
  }

  let normalizedSlots = slots.length > 0 ? recomputeSlotTimings(slots, durAudio, 1.35) : [];
  let ringkasanMesinBaruLokal: Record<string, any> | null = null;
  if (mesinBaru && normalizedSlots.length > 0 && sourceEntries.length > 0) {
    // Mesin baru: slot lama hanya templat segmentasi klausa (teks,
    // timing, segmen tahap 4); pemilihan adegan sekali oleh
    // prototipe bersama dari inventaris event lokal.
    const adaptasi = bangunSlotMesinBaruLokal({
      slotTemplat: normalizedSlots,
      sourceEntries,
      videoSumber,
      durAudio,
      merek:
        merekDisebutLokal(scriptText, null, extractBrandProperTokens(campaign.nama_produk || campaign.title || '')) ||
        null,
      kategori: blueprint?.product_category || campaign.nama_produk || campaign.title || null,
      labelBuktiUnit: labelBuktiUnitLokal,
      metaKeadaan: metaKeadaanLokal as any,
    });
    normalizedSlots = adaptasi.slots;
    ringkasanMesinBaruLokal = adaptasi.ringkasanMesinBaru;
  }
  const narrativeGenre =
    overrideNarrativeGenre ||
    inferLocalNarrativeGenre(
      normalizedSlots.map((s) => s.teks_asli || '').join(' ') || scriptText,
      campaign,
      blueprint
    );
  const vidDurLookup = new Map<number, number>(videoSumber.map((v) => [Number(v.id), Number(v.durasi || 0)]));
  for (let i = 0; !mesinBaru && i < normalizedSlots.length; i++) {
    const s = normalizedSlots[i];
    s.narrative_genre = narrativeGenre;
    const fullVidDur = vidDurLookup.get(Number(s.video_id)) || 0;
    const slotDur = Math.max(0.3, Number(s.durasi) || 1.5);
    const minNeededSrc = slotDur / 1.35;
    if (fullVidDur > 0.3) {
      let sm = Math.max(0, Number(s.sumber_mulai || 0));
      let sd = Math.max(0.3, Math.min(Number(s.sumber_durasi || slotDur), fullVidDur - sm));
      if (sd < minNeededSrc) {
        if (fullVidDur >= minNeededSrc) {
          const calonSm = Math.max(0, Math.min(sm, fullVidDur - minNeededSrc));
          const calonSd = Math.min(slotDur, fullVidDur - calonSm);
          const rentang = rentangEventSlotLokal(s);
          const bebas = antiUlangAktif()
            ? cariJendelaBebas({
                videoId: s.video_id,
                kunciSumber: (s as any).source_sha256 || null,
                rentangEvent: rentang || { mulai: calonSm, akhir: calonSm + calonSd, sceneKey: (s as any).sceneKey || null, dhash: (s as any).visual_dhash || null },
                durasi: Math.min(calonSd, rentang ? rentang.akhir - rentang.mulai : calonSd),
                terpakai: normalizedSlots.map((lain, j) => (j === i ? null : jendelaSumberSlotLokal(lain, j))).filter(Boolean) as JendelaSumber[],
                mulaiDiinginkan: calonSm,
                slotIndeks: i,
              })
            : { mulai: calonSm, durasi: calonSd };
          if (bebas) {
            sm = bebas.mulai;
            sd = bebas.durasi;
          } else {
            s.boomerang = true;
          }
        } else {
          // Option A: If slotDur > 1.8s and another Bank Bahan clip is available, split into 2 consecutive sub-clips
          // Anti-freeze tidak memecah slot pembukti kata kunci keras
          // ke footage lain (bukti hilang); boomerang lebih aman.
          const altSrc =
            !s.terkunci &&
            slotDur > 1.8 &&
            !(
              s.kata_kunci_utama?.kekuatan === 'keras' &&
              s.kata_kunci_status === 'terbukti'
            )
              ? videoSumber.find((v) => Number(v.id) !== Number(s.video_id) && Number(v.durasi || 0) >= 0.6)
              : undefined;
          const rentangA = rentangEventSlotLokal(s);
          const bebasA = altSrc && antiUlangAktif()
            ? cariJendelaBebas({
                videoId: s.video_id,
                kunciSumber: (s as any).source_sha256 || null,
                rentangEvent: rentangA || { mulai: sm, akhir: sm + Math.max(0.3, Math.min(slotDur * 0.5, fullVidDur - sm)), sceneKey: (s as any).sceneKey || null, dhash: (s as any).visual_dhash || null },
                durasi: Math.max(0.3, Math.min(slotDur * 0.5, fullVidDur)),
                terpakai: normalizedSlots.map((lain, j) => (j === i ? null : jendelaSumberSlotLokal(lain, j))).filter(Boolean) as JendelaSumber[],
                mulaiDiinginkan: sm,
                slotIndeks: i,
              })
            : altSrc ? { mulai: sm, durasi: Math.max(0.3, Math.min(slotDur * 0.5, fullVidDur - sm)) } : null;
          const bebasB = altSrc && antiUlangAktif()
            ? cariJendelaBebas({
                videoId: altSrc.id,
                rentangEvent: { mulai: 0, akhir: Number(altSrc.durasi || 0) },
                durasi: Math.max(0.3, Math.min(slotDur * 0.5, Number(altSrc.durasi || 0))),
                terpakai: [
                  ...normalizedSlots.map((lain, j) => (j === i ? null : jendelaSumberSlotLokal(lain, j))).filter(Boolean) as JendelaSumber[],
                  ...(bebasA ? [{ videoId: s.video_id, kunciSumber: (s as any).source_sha256 || null, mulai: bebasA.mulai, durasi: bebasA.durasi, sceneKey: (s as any).sceneKey || null, slotIndeks: i } as JendelaSumber] : []),
                ],
                mulaiDiinginkan: 0,
                slotIndeks: i + 1,
              })
            : altSrc ? { mulai: 0, durasi: Math.max(0.3, Math.min(slotDur * 0.5, Number(altSrc.durasi || 0))) } : null;
          if (altSrc && bebasA && bebasB) {
            const halfA = Number((slotDur * 0.5).toFixed(3));
            const halfB = Number((slotDur - halfA).toFixed(3));
            const words = String(s.teks_asli || '').trim().split(/\s+/).filter(Boolean);
            const cutIdx = words.length >= 2 ? Math.max(1, Math.floor(words.length * 0.5)) : 0;
            const srcDurA = Math.max(0.3, Math.min(halfA, bebasA.durasi));
            const altDur = Math.max(0.3, Number(altSrc.durasi || halfB));
            const srcDurB = Math.max(0.3, Math.min(halfB, bebasB.durasi));
            const slotA: SlotRencana = {
              ...s,
              akhir: Number((Number(s.mulai || 0) + halfA).toFixed(3)),
              durasi: halfA,
              teks_asli: cutIdx > 0 ? words.slice(0, cutIdx).join(' ') : s.teks_asli,
              sumber_mulai: Number(bebasA.mulai.toFixed(3)),
              sumber_durasi: Number(srcDurA.toFixed(3)),
              faktor_slowmo: Number(Math.min(1.35, Math.max(1.0, halfA / srcDurA)).toFixed(3)),
              boomerang: srcDurA * 1.35 < halfA - 0.04,
              hold_with_prev: false,
              visual_hold_group_id: null,
            };
            const slotB: SlotRencana = {
              ...s,
              indeks: i + 1,
              mulai: slotA.akhir,
              akhir: Number((Number(s.mulai || 0) + slotDur).toFixed(3)),
              durasi: halfB,
              teks_asli: cutIdx > 0 ? words.slice(cutIdx).join(' ') : s.teks_asli,
              video_id: Number(altSrc.id),
              video_file: altSrc.file,
              video_path: altSrc.path,
              ...(altSrc.role ? { kategori_media: altSrc.role } : {}),
              sumber_mulai: Number(bebasB.mulai.toFixed(3)),
              sumber_durasi: Number(srcDurB.toFixed(3)),
              unit: null,
              sceneKey: null,
              rangkaian_lengkap: false,
              event_mulai: null,
              event_akhir: null,
              faktor_slowmo: Number(Math.min(1.35, Math.max(1.0, halfB / srcDurB)).toFixed(3)),
              boomerang: srcDurB * 1.35 < halfB - 0.04,
              hold_with_prev: false,
              visual_hold_group_id: null,
              alasan: `Sub-klip lanjutan anti-freeze (${altSrc.file})`,
            };
            normalizedSlots.splice(i, 1, slotA, slotB);
            i++;
            continue;
          }
          sd = Math.max(0.3, fullVidDur - sm);
          s.boomerang = true;
        }
      }
      s.sumber_mulai = Number(sm.toFixed(3));
      s.sumber_durasi = Number(sd.toFixed(3));
      s.faktor_slowmo = Number(Math.min(1.35, Math.max(1.0, slotDur / Math.max(0.25, sd))).toFixed(3));
      if (sd * 1.35 < slotDur - 0.04 && sd >= 0.3) {
        s.boomerang = true;
      }
    }
  }
  if (!mesinBaru) {
    normalizedSlots = recomputeSlotTimings(normalizedSlots, durAudio, 1.35);
  }
  normalizedSlots = assignCameraMotionToSlots(
    normalizedSlots,
    campaign.motion_preset || 'dynamic',
    campaign.id || video.proyek_key
  );

  const hookText = (video.hook_text_override || blueprint?.hook_overlay || campaign.hook_text_default || '').trim();
  const ctaText = (blueprint?.cta_text || campaign.cta_text_default || 'Cek produknya sekarang!').trim();
  const ctaWindow = Math.min(3.6, Math.max(1.8, durAudio * 0.2));
  const motionPreset = campaign.motion_preset || 'dynamic';

  const overlay: OverlayInfo = {
    hook_aktif: Boolean(hookText),
    hook_text: hookText,
    hook_warna_tekanan: campaign.hook_warna_tekanan || 'kuning',
    hook_mulai: 0,
    hook_akhir: Math.min(3.5, Math.max(1.5, durAudio * 0.28)),
    hook_animasi_mode: campaign.hook_animasi_mode || 'instant_pop',
    hook_gaya_teks: campaign.hook_gaya_teks || 'box_kontras',
    hook_posisi: 'atas',
    strategi_hook: video.strategi_hook || 'Direct Value Hook',
    cta_aktif: Boolean(ctaText),
    cta_text: ctaText,
    cta_jenis: campaign.cta_jenis || 'keranjang',
    cta_posisi: campaign.cta_posisi || 'bawah',
    cta_mulai: Math.max(0, Number((durAudio - ctaWindow).toFixed(2))),
    cta_akhir: Number(durAudio.toFixed(2)),
    cta_alasan_aktif: Boolean(campaign.cta_alasan_default),
    cta_alasan_text: campaign.cta_alasan_default || '',
    cta_gaya_visual: campaign.cta_gaya_visual || 'floating_pill',
    cta_warna_tema: campaign.cta_warna_tema || 'coral_amber',
    cta_ikon: campaign.cta_ikon || 'cart',
    cta_animasi: campaign.cta_animasi || 'shimmer_pop',
    cta_sfx_preset: campaign.cta_sfx_preset || 'whoosh_click',
    outro_detik: 0,
    durasi_video_total: Number(durAudio.toFixed(3)),
    subtitle_aktif: Boolean(campaign.subtitle_aktif),
    bgm_file: bgmFiles[0] || null,
    progress_bar_aktif: campaign.progress_bar_aktif !== false,
    proof_callout_aktif: Boolean(campaign.proof_callout_aktif),
    subtitle_ukuran_font:
      campaign.subtitle_ukuran === 'kecil' ? 48 : campaign.subtitle_ukuran === 'besar' ? 68 : 58,
    subtitle_posisi: campaign.subtitle_posisi || 'standar',
    font_gaya: campaign.font_gaya || 'tebal_modern',
    watermark_text: campaign.watermark_text || '',
    watermark_posisi: campaign.watermark_posisi || 'kanan_atas',
    gaya_edit: video.gaya_edit || campaign.gaya_edit || 'ugc_natural',
    profil_warna: campaign.profil_warna || 'natural_crisp',
    transisi_gaya: campaign.transisi_gaya || 'none',
    motion_preset: motionPreset,
    efek_vignette: Boolean(campaign.efek_vignette),
    vo_mastering: campaign.vo_mastering !== false,
    promo_badge_text: campaign.promo_badge_text || '',
    variasi_anti_duplikat: Boolean(campaign.variasi_anti_duplikat),
    seamless_loop: Boolean(campaign.seamless_loop),
    subtitle_highlight_bukti: campaign.subtitle_highlight_bukti !== false,
    efek_layout_bukti: campaign.efek_layout_bukti || 'normal',
    efek_spotlight_bukti: Boolean(campaign.efek_spotlight_bukti),
    narrative_genre: narrativeGenre,
  };

  const missingClipHints: string[] = [];
  const hasAnyHookScrollStopper = sourceEntries.some(
    (e) =>
      e.usable !== false &&
      (e.is_scroll_stopper || e.visual_events?.some((ev) => ev.usable !== false && (ev.is_scroll_stopper || ev.polarity === 'problem')))
  );
  if (!hasAnyHookScrollStopper && normalizedSlots.length > 0) {
    missingClipHints.push('Belum ada klip Hook scroll-stopper kuat — tambahkan klip aksi/ekspresi pembuka.');
  }
  const hasAnyPackagingHero = sourceEntries.some(
    (e) =>
      e.usable !== false &&
      (e.is_packaging_hero || (e.brand_visibility_score ?? 0) >= 0.55 || (e.visible_text_ocr?.length ?? 0) >= 2)
  );
  if (!hasAnyPackagingHero && normalizedSlots.length > 1) {
    missingClipHints.push('Belum ada klip kemasan/merek terbaca jelas untuk segmen Solusi.');
  }

  // Mandatory Dual-Footage Guarantee Pass (Local Mode):
  // If both usable Demo and usable Detail exist in videoSumber, BOTH MUST appear on normalizedSlots.
  const demoSrcListLoc = videoSumber.filter((v) => v.role === 'demo');
  const detailSrcListLoc = videoSumber.filter((v) => v.role === 'detail');
  const isSrcUsableForDual = (v: (typeof videoSumber)[number]) => {
    const e = entryByVideoId.get(v.id);
    if (!e) return true;
    if (!evaluateVisualMomentUsability({ ...e, require_product_visible: true, affiliate_mode: true }).usable) return false;
    if (e.visual_events && e.visual_events.length > 0 && e.visual_events.every((ev) => !evaluateVisualMomentUsability({ ...ev, require_product_visible: true, affiliate_mode: true }).usable)) {
      return false;
    }
    return true;
  };
  const usableDemoSrcs = demoSrcListLoc.filter(isSrcUsableForDual);
  const usableDetailSrcs = detailSrcListLoc.filter(isSrcUsableForDual);
  if (!mesinBaru && normalizedSlots.length >= 2 && usableDemoSrcs.length > 0 && usableDetailSrcs.length > 0) {
    const ensureLocalRole = (missingRole: 'demo' | 'detail', pool: typeof videoSumber) => {
      if (normalizedSlots.some((s) => s.kategori_media === missingRole)) return;
      const slotPriority = (s: SlotRencana, idx: number): number => {
        const sEntry = entryByVideoId.get(Number(s.video_id));
        const isHeroProtected = Boolean(
          s.is_packaging_hero ||
            sEntry?.is_packaging_hero ||
            (s.brand_visibility_score ?? 0) >= 0.6 ||
            sEntry?.is_scroll_stopper ||
            (idx === 0 && normalizedSlots.length > 2)
        );
        let p = isHeroProtected ? -100 : 0;
        if (
          s.kata_kunci_utama?.kekuatan === 'keras' &&
          s.kata_kunci_status === 'terbukti'
        ) {
          p -= 100;
        }
        if (missingRole === 'detail' && s.affiliate_pillar === 'penjelasan_produk') p += 30;
        else if (missingRole === 'demo' && s.affiliate_pillar === 'penutup') p += 30;
        else if (missingRole === 'demo' && s.affiliate_pillar === 'solusi_produk') p += 15;
        else if (missingRole === 'detail' && s.affiliate_pillar === 'penutup') p += 15;
        p -= Number(s.skor_bukti_klaim || 50) * 0.1;
        return p;
      };
      const targetCandidates = normalizedSlots
        .map((s, idx) => ({ s, idx, p: slotPriority(s, idx) }))
        .filter(({ s, idx }) => !s.terkunci && (idx > 0 || normalizedSlots.length <= 2))
        .sort((a, b) => b.p - a.p);
      for (const { s: targetSlot, idx: targetIdx } of targetCandidates) {
        for (const chosenSrc of pool) {
          const chosenEntry = entryByVideoId.get(chosenSrc.id);
          const span = Math.min(chosenSrc.durasi, Math.max(0.5, Number(targetSlot.durasi || 1.5)));
          const usedRanges = normalizedSlots
            .filter((lain, j) => j !== targetIdx && Number(lain.video_id) === Number(chosenSrc.id))
            .map((lain) => [Number(lain.sumber_mulai || 0), Number(lain.sumber_mulai || 0) + Number(lain.sumber_durasi || lain.durasi || 0)] as [number, number]);
          const { offset: bestOff } = pickBestMomentOffsetForClip({
            entry: chosenEntry,
            vidDur: chosenSrc.durasi,
            clipSpan: span,
            preferredMode: missingRole,
            affiliatePillar: targetSlot.affiliate_pillar,
            usedRanges,
          });
          const calon = {
            ...targetSlot,
            video_id: chosenSrc.id,
            sumber_mulai: Number(bestOff.toFixed(3)),
            sumber_durasi: Number(span.toFixed(3)),
            unit: null,
            sceneKey: null,
            rangkaian_lengkap: false,
            source_sha256: (chosenEntry as any)?.source_sha256 || (chosenEntry as any)?.sha256 || null,
            visual_dhash: chosenEntry?.visual_dhash || null,
            event_mulai: null,
            event_akhir: null,
          };
          if (!kandidatBebasAntiUlangLokal(calon, targetIdx, normalizedSlots as any[])) continue;
          targetSlot.video_id = chosenSrc.id;
          targetSlot.video_file = chosenSrc.file;
          targetSlot.video_path = chosenSrc.path;
          targetSlot.kategori_media = missingRole;
          targetSlot.sumber_mulai = calon.sumber_mulai;
          targetSlot.sumber_durasi = calon.sumber_durasi;
          Object.assign(targetSlot, {
            unit: null,
            sceneKey: null,
            rangkaian_lengkap: false,
            source_sha256: calon.source_sha256 || undefined,
            visual_dhash: calon.visual_dhash,
            event_mulai: null,
            event_akhir: null,
          });
          targetSlot.variasi_ulang = 'normal';
          targetSlot.alasan = `Distribusi Wajib ${missingRole === 'detail' ? 'Detail' : 'Demo'}: ${chosenSrc.file}`;
          return;
        }
      }
    };
    ensureLocalRole('demo', usableDemoSrcs);
    ensureLocalRole('detail', usableDetailSrcs);
  }

  // Multi-sentence continuous visual hold pass (keeps relevant Demo/Detail rolling across consecutive same-pillar sentences)
  if (!mesinBaru && normalizedSlots.length >= 2) {
    const durByVidId = new Map<number, number>(videoSumber.map((v) => [Number(v.id), Number(v.durasi || 0)]));
    assignVisualHoldGroups(normalizedSlots, {
      sourceDurationsByVideoId: durByVidId,
      productName: campaign.nama_produk || campaign.title,
    });
  }

  const effectiveMode =
    video.footage_mode || campaign.footage_mode || 'multi_demo_detail';
  const hasHybridLocal = videoSumber.some((v) => v.role === 'hybrid');
  const isStrictDualLocal =
    (effectiveMode === 'multi_demo_detail' && !hasHybridLocal) ||
    (demoSrcListLoc.length > 0 && detailSrcListLoc.length > 0);

  const rencana: Rencana = {
    proyek: video.proyek_key,
    audio: voEntry?.filename || 'voiceover.wav',
    durasi_audio: Number(durAudio.toFixed(3)),
    produk: {
      nama_produk: campaign.nama_produk || campaign.title,
      kategori_produk: blueprint?.product_category || null,
      daftar_bukti: blueprint?.daftar_bukti || [],
      hook_text: hookText || null,
      cta_text: ctaText || null,
      cta_alasan: campaign.cta_alasan_default || null,
      preset: campaign.preset || 'ugc_natural',
      strategi_hook: video.strategi_hook || null,
      strategi_cta: video.strategi_cta || null,
      social_caption: blueprint?.social_caption || null,
      hashtags: Array.isArray(blueprint?.hashtags) ? blueprint!.hashtags : [],
      angle: blueprint?.angle || null,
      comment_starters: Array.isArray(blueprint?.comment_starters)
        ? blueprint!.comment_starters
        : null,
    },
    pengaturan: {
      platform_target: campaign.platform_target || 'tiktok',
      mode_bingkai: campaign.mode_bingkai || 'crop',
      footage_mode: effectiveMode,
      subtitle_aktif: overlay.subtitle_aktif,
      bgm_aktif: campaign.bgm_aktif !== false,
      bgm_volume: campaign.bgm_volume ?? 0.14,
      bisukan_audio_footage: campaign.bisukan_audio_footage !== false,
      slowmo_maks: 1.35,
      gaya_edit: overlay.gaya_edit,
      profil_warna: overlay.profil_warna,
      transisi_gaya: overlay.transisi_gaya,
      motion_preset: overlay.motion_preset,
      efek_vignette: overlay.efek_vignette,
      mesin_perencana: mesinPerencana,
    },
    video_sumber: videoSumber,
    slot: normalizedSlots,
    overlay,
    ringkasan: {
      ...stempelVersiRencanaLokal(
        CURRENT_EDITORIAL_VISION_VERSION,
        hashInputRencanaLokal({
          footage: sourceEntries as any[],
          scriptText,
          srtText: srtText || '',
          blueprint: (blueprint as any) || null,
          namaProduk: campaign.nama_produk || campaign.title,
          versiVisionBersama: CURRENT_EDITORIAL_VISION_VERSION,
          mesinPerencana,
        })
      ),
      mesin_perencana: mesinPerencana,
      ...(ringkasanMesinBaruLokal ? { perencana_baru: ringkasanMesinBaruLokal } : {}),
      jumlah_slot: normalizedSlots.length,
      durasi_total: Number(durAudio.toFixed(3)),
      wajib_dua_kategori: isStrictDualLocal,
      demo_tersedia: demoSrcListLoc.length,
      detail_tersedia: detailSrcListLoc.length,
      demo_layak: usableDemoSrcs.length,
      detail_layak: usableDetailSrcs.length,
      ...(bgmBeats?.beats?.length
        ? {
            beat_sync_aktif: true,
            bgm_beats_count: bgmBeats.beats.length,
            ...(bgmBeats.bpm ? { bgm_bpm: bgmBeats.bpm } : {}),
          }
        : {}),
      ...(() => {
        const gapHints = Array.from(
          new Set(
            normalizedSlots
              .filter((s) => s.unmatched_visual_gap && s.gap_hint)
              .map((s) => String(s.gap_hint))
          )
        );
        const allHints = Array.from(new Set([...missingClipHints, ...gapHints]));
        return allHints.length > 0 ? { missing_clip_hints: allHints } : {};
      })(),
      ...(evaluateTrueFootageShortage({
        totalUniqueSourceDuration,
        durAudio,
        hasExplicitShortageFlag: footageShortageReuse,
        slots: normalizedSlots,
        videoDurationsById: new Map(videoSumber.map((v) => [Number(v.id), Number(v.durasi || 0)])),
      })
        ? { footage_lebih_pendek_dari_vo: true }
        : {}),
    },
    struktur_sumber: blueprint ? 'gagaswara' : 'manual',
    struktur_id: blueprint?.structure_id || null,
    struktur_nama: blueprint?.structure_name || null,
  };

  // Alternatif dibuat sesudah repair/audit/pass pengenalan agar tidak
  // basi; repair awal tetap berjalan untuk menormalkan rencana.
  if (!mesinBaru) repairLocalRencanaQC(rencana);
  const audited = auditAndAutoFixLocalRencana({
    rencana,
    sourceEntries,
    voDuration: durAudio,
    applyFix: !mesinBaru,
  });

  const contAdj = computeSlotColorContinuityAdjustments(audited.rencana.slot);
  audited.rencana.slot.forEach((s, idx) => {
    s.color_continuity_luma_delta = contAdj[idx]?.lumaDelta ?? 0;
    s.color_continuity_warmth_delta = contAdj[idx]?.warmthDelta ?? 0;
  });

  const hasBpLocal = Boolean(blueprint && Array.isArray(blueprint.segments) && blueprint.segments.length > 0);
  const vibeRecLocal = extractAudioVibeFromNotes({
    audioNotes: blueprint?.segments?.map((sg) => sg.audio_note) || [],
    hookType: blueprint?.hook_type || null,
    persona: blueprint?.persona || null,
    angle: blueprint?.angle || null,
    gayaEdit: campaign.gaya_edit || null,
    ritmeEditing: campaign.ritme_editing || null,
  });
  const durationAlignmentLocal = evaluateDurationAlignment(
    blueprint?.target_duration_sec || blueprint?.estimated_duration_sec || null,
    durAudio
  );
  const overlayTruncWarningsLocal: string[] = [];
  if (blueprint?.hook_overlay) {
    const hCheck = detectOverlayTruncation(blueprint.hook_overlay, 7);
    if (hCheck.truncated && hCheck.warning) overlayTruncWarningsLocal.push(hCheck.warning);
  }
  if (blueprint?.cta_text) {
    const cCheck = detectOverlayTruncation(blueprint.cta_text, 8);
    if (cCheck.truncated && cCheck.warning) overlayTruncWarningsLocal.push(cCheck.warning);
  }
  if (hasBpLocal) {
    for (const seg of blueprint!.segments) {
      if (seg.overlay_text) {
        const sCheck = detectOverlayTruncation(seg.overlay_text, 7);
        if (sCheck.truncated && sCheck.warning && !overlayTruncWarningsLocal.includes(sCheck.warning)) {
          overlayTruncWarningsLocal.push(sCheck.warning);
        }
      }
    }
  }
  if (overlayTruncWarningsLocal.length > 0 && audited.rencana.overlay) {
    audited.rencana.overlay.overlay_truncation_warnings = overlayTruncWarningsLocal;
  }
  const preflightClipsLocal: PreflightMediaClip[] = sourceEntries.map((entry) => {
    const events = Array.isArray(entry.visual_events) ? entry.visual_events : [];
    const maxBrand = Math.max(
      Number(entry.brand_visibility_score ?? 0),
      ...events.map((ev) => Number(ev?.brand_visibility_score ?? 0))
    );
    const maxMacro = Math.max(
      Number(entry.macro_detail_quality ?? 0),
      ...events.map((ev) => Number(ev?.macro_detail_quality ?? 0))
    );
    const maxMotion = Math.max(
      Number(entry.motion_score ?? 0),
      ...events.map((ev) => Number(ev?.motion_score ?? 0))
    );
    const unboxingStage =
      events.find((ev) => ev?.unboxing_stage && ev.unboxing_stage !== 'none')?.unboxing_stage || 'none';
    return {
      file: entry.filename,
      role: entry.media_role || (entry.bucket === 'detail' ? 'detail' : entry.bucket === 'demo' ? 'demo' : 'umum'),
      usable: entry.usable !== false,
      has_product_visible:
        events.length > 0
          ? events.some((ev) => ev?.has_product_visible !== false)
          : entry.has_product_visible !== false,
      shot_type: events.some((ev) => ev?.shot_type === 'close-up')
        ? 'close-up'
        : entry.bucket === 'detail'
          ? 'close-up'
          : null,
      visual_summary: `${entry.visual_summary || ''} ${events.map((ev) => ev?.event_label || '').join(' ')}`.trim(),
      is_scroll_stopper: Boolean(entry.is_scroll_stopper || events.some((ev) => ev?.is_scroll_stopper)),
      is_packaging_hero: Boolean(entry.is_packaging_hero || events.some((ev) => ev?.is_packaging_hero)),
      is_unboxing_reveal: Boolean(entry.is_unboxing_reveal || events.some((ev) => ev?.is_unboxing_reveal)),
      is_packing_hero: Boolean(entry.is_packing_hero || events.some((ev) => ev?.is_packing_hero)),
      is_product_in_use: Boolean(events.some((ev) => ev?.is_product_in_use)),
      has_color_variants: Boolean(events.some((ev) => ev?.has_color_variants)),
      brand_visibility_score: maxBrand,
      macro_detail_quality: maxMacro,
      unboxing_stage: unboxingStage,
      affiliate_pillar: events[0]?.affiliate_pillar || null,
      motion_score: maxMotion,
    };
  });
  const panduanVisualPreflightLocal = evaluatePanduanVisualPreflight({
    clips: preflightClipsLocal,
    blueprintSegments: blueprint?.segments || null,
  });
  const syncWarningsLocal: string[] = [];
  if (!hasBpLocal) {
    syncWarningsLocal.push(
      'Blueprint Tahap 4 tidak ditemukan; ClipCut memakai analisis naskah otomatis tanpa panduan visual terstruktur.'
    );
  }
  if (!audioConfidenceHigh) {
    syncWarningsLocal.push(
      'Timing suara memakai estimasi lokal browser (client fallback); J/L-cut dinonaktifkan agar potongan tetap aman di jeda suara.'
    );
  }
  if (durationAlignmentLocal.status === 'mismatch' && durationAlignmentLocal.message) {
    syncWarningsLocal.push(durationAlignmentLocal.message);
  }
  for (const w of overlayTruncWarningsLocal) syncWarningsLocal.push(w);
  const blueprintSyncAuditLocal: BlueprintSyncAudit = {
    has_blueprint: hasBpLocal,
    srt_method: blueprint?.srt_method || 'unknown',
    audio_confidence_high: audioConfidenceHigh,
    duration_alignment: durationAlignmentLocal,
    overlay_truncation_warnings: overlayTruncWarningsLocal,
    segment_count: blueprint?.segments?.length || 0,
    mapped_slot_count: audited.rencana.slot.filter((s) => s.segmen_indeks != null).length,
    vibe_recommendation: vibeRecLocal,
    warnings: syncWarningsLocal,
  };

  // Pengenalan produk (Gelombang 8) pada slot final: metadata
  // keadaan/merek, flag belum ada shot, jendela mikro, kesinambungan
  // warna. Hint-nya masuk missing_clip_hints ringkasan di bawah.
  const pengenalanHintsLocal = mesinBaru ? [] : terapkanPengenalanProdukLokal({
    slots: audited.rencana.slot,
    sourceEntries,
    videoSumber,
    namaProduk: campaign.nama_produk || campaign.title,
  });
  if (pengenalanHintsLocal.length > 0) {
    audited.rencana.ringkasan = {
      ...(audited.rencana.ringkasan || {}),
      missing_clip_hints: Array.from(
        new Set([
          ...((audited.rencana.ringkasan?.missing_clip_hints as string[]) || []),
          ...pengenalanHintsLocal,
        ])
      ),
    };
  }

  // Kata kunci (Gelombang 13) sesudah pengenalan: status jujur,
  // tukar ke pembukti bebas, jangkar detik kata (estimasi lokal).
  const kataKunciHintsLocal = mesinBaru ? [] : terapkanKataKunciLokal({
    slots: audited.rencana.slot,
    sourceEntries,
    videoSumber,
    namaProduk: campaign.nama_produk || campaign.title,
    kategori: blueprint?.product_category || campaign.nama_produk || campaign.title,
  });
  if (kataKunciHintsLocal.length > 0) {
    audited.rencana.ringkasan = {
      ...(audited.rencana.ringkasan || {}),
      missing_clip_hints: Array.from(
        new Set([
          ...((audited.rencana.ringkasan?.missing_clip_hints as string[]) || []),
          ...kataKunciHintsLocal,
        ])
      ),
    };
  }

  // Kandidat alternatif dari slot final, lalu gerbang final sesudah
  // pass pengenalan (idempoten) dan saring ulang alternatifnya.
  audited.rencana.slot.forEach((slot, idx) => {
    slot.kandidat_alternatif = generateLocalKandidatRanked(
      audited.rencana,
      idx,
      sourceEntries
    ).alternatif;
  });
  if (mesinBaru) {
    const auditUlang = auditAntiUlangLokal(audited.rencana);
    if (auditUlang.ada && audited.rencana.ringkasan) {
      audited.rencana.ringkasan.kekurangan_adegan_unik = auditUlang;
      for (const pas of auditUlang.pasangan) {
        for (const idx of [pas.slotA, pas.slotB]) {
          const sl: any = audited.rencana.slot[idx];
          if (!sl) continue;
          sl.pakai_ulang_slot = true;
          sl.adegan_berulang_dengan = Array.from(
            new Set([...(sl.adegan_berulang_dengan || []), idx === pas.slotA ? pas.slotB : pas.slotA])
          );
        }
      }
    }
  } else {
    tegakkanAntiUlangRencanaLokal(audited.rencana);
  }
  saringKandidatAlternatifLokal(audited.rencana);
  // Flag kekurangan durasi dihitung ulang dari jendela final sesudah
  // gerbang: irisan bersih satu footage panjang bukan kekurangan.
  if (audited.rencana.ringkasan) {
    const shortageFinal = evaluateTrueFootageShortage({
      totalUniqueSourceDuration,
      durAudio,
      slots: audited.rencana.slot,
      videoDurationsById: new Map(videoSumber.map((v) => [Number(v.id), Number(v.durasi || 0)])),
    });
    if (shortageFinal) audited.rencana.ringkasan.footage_lebih_pendek_dari_vo = true;
    else delete audited.rencana.ringkasan.footage_lebih_pendek_dari_vo;
  }

  // Kontinuitas audit diisi setelah urutan slot final (termasuk auto-repair).
  audited.rencana.slot.forEach((slot, idx) => {
    if (slot.skor_keselarasan && idx > 0) {
      const prev = audited.rencana.slot[idx - 1];
      slot.skor_keselarasan = applyContinuityToAlignmentAudit(
        slot.skor_keselarasan,
        computeContinuityScore(
          {
            videoId: prev.video_id,
            shotType: prev.jenis_bidikan,
            lumaAvg: prev.luma_avg,
          },
          {
            videoId: slot.video_id,
            shotType: slot.jenis_bidikan,
            lumaAvg: slot.luma_avg,
          }
        )
      );
      slot.syarat_keras = slot.skor_keselarasan.syarat_keras;
    }
  });
  // QC coverage pra-render (tidak memblokir): per segmen tahap 4.
  const adaFullBermerekLokal = audited.rencana.slot.some(
    (slot: any) =>
      Number(slot.pengenalan_tier || 0) >= 3 ||
      (slot.rangkaian_lengkap && (slot.merek_status === 'cocok' || slot.status_merek === 'cocok' || !slot.merek_disebut))
  ) || sourceEntries.some((entry: any) =>
    (entry.visual_events || [null]).some((ev: any) => {
      const nilai = nilaiPengenalanLokal({ entry, ev });
      return tierPengenalanLokal(nilai) >= 3;
    })
  );
  const kekuranganQcLokal = (audited.rencana.ringkasan as any)?.kekurangan_adegan_unik;
  const qcCoveragePraRenderLocal = evaluateCoverageQc(
    audited.rencana.slot.map((slot, idx): CoverageQcSlotInput => {
      const segmentKey = slot.segmen_indeks ?? null;
      const poolKey =
        segmentKey != null ? `segmen:${segmentKey}` : `slot:${idx}`;
      const pengenalanSlot = (slot as any).pengenalan_produk || null;
      const pengenalanGagal =
        Boolean(pengenalanSlot) && pengenalanSlot.lolos !== true;
      return {
        slotIndex: idx,
        segmentKey,
        segmentLabel:
          slot.segmen_nama || slot.peran_alur || slot.anchor_type || `Slot ${idx + 1}`,
        anchor: slot.anchor_type || null,
        segmentSubtype: slot.segmen_subtype || null,
        requiredDurationSec: Math.max(0, Number(slot.durasi || 0)),
        chosenGatePass: pengenalanGagal
          ? false
          : (slot.syarat_keras?.lolos ??
            (slot.unmatched_visual_gap ? false : null)),
        chosenAlignment:
          typeof (slot as any).skor_keselarasan?.total === 'number'
            ? (slot as any).skor_keselarasan.total
            : null,
        candidates: qcPoolBySegmentLocal.get(poolKey) || [],
        suggestedShot: slot.suggested_shot_to_record || null,
        teksKlausa: (slot as any).teks_asli || null,
        briefRingkasan: (slot as any).brief_klausa?.ringkasan || null,
        ...(() => {
          const judge = judgeClauseVisual({
            productVisible: (slot as any).has_product_visible ?? null,
            actionMatchesClause: slot.syarat_keras?.lolos ?? null,
            variantCorrect: null,
            isTailOrTransitionOrEmpty: (slot as any).scene_forbidden ? true : null,
            peakInsideWindow: (slot as any).peak_inside_window ?? null,
            evidenceScore: (slot as any).evidence_score ?? null,
            maksudKlausa: (slot as any).maksud_klausa || klasifikasiMaksudKlausa({ teksKlausa: (slot as any).teks_asli || '' }).maksud,
            buktiMaksudSkor: (slot as any).bukti_maksud_skor ?? null,
            buktiMaksudLolos: (slot as any).bukti_maksud_lolos ?? null,
          });
          return {
            judgeSkor: judge.score,
            judgeGatePass: judge.hardGatePass,
            judgeFailures: judge.failures,
            judgeAnswers: judge.answers,
            maksudKlausa: (slot as any).maksud_klausa || klasifikasiMaksudKlausa({ teksKlausa: (slot as any).teks_asli || '' }).maksud,
            buktiAda: pengenalanGagal
              ? false
              : typeof (slot as any).bukti_maksud_lolos === 'boolean'
                ? (slot as any).bukti_maksud_lolos
                : null,
            saranShot: slot.suggested_shot_to_record || saranShotUntukKlausa(
              klasifikasiMaksudKlausa({ teksKlausa: (slot as any).teks_asli || '' }).maksud,
              (slot as any).teks_asli || ''
            ),
            semuaKandidatTerlarang: Boolean((slot as any).scene_forbidden),
            slotPengenalanProduk: Boolean(pengenalanSlot),
            pengenalanLolos: pengenalanSlot ? pengenalanSlot.lolos === true : null,
            pengenalanKeadaan: pengenalanSlot?.keadaan || null,
            pengenalanMerekStatus: pengenalanSlot?.status_merek || null,
            pengenalanAlasan: pengenalanGagal
              ? slot.missing_reason ||
                (pengenalanSlot.gagal || []).join('; ') ||
                null
              : (pengenalanSlot?.alasan || []).join('; ') || null,
            pengenalanSaran: pengenalanSlot?.saran_shot || null,
            adaKandidatPengenalanLolos: pengenalanSlot
              ? !(slot as any).belum_ada_shot_pengenalan
              : null,
            pengenalanPeran: (slot as any).pengenalan_peran || null,
            rangkaianLengkap: Boolean((slot as any).rangkaian_lengkap),
            adaFullBermerek: adaFullBermerekLokal,
            adeganBerulangDengan: (slot as any).adegan_berulang_dengan || [],
            kekuranganSebab:
              kekuranganQcLokal?.pasangan?.find((x: any) => x.slotA === idx || x.slotB === idx)?.sebab || null,
            // Field kata kunci toleran untuk QC bersama.
            ...({
              kataKunci: (slot as any).kata_kunci || [],
              kata_kunci: (slot as any).kata_kunci || [],
              kataKunciUtama: (slot as any).kata_kunci_utama || null,
              kata_kunci_utama: (slot as any).kata_kunci_utama || null,
              kataKunciStatus: (slot as any).kata_kunci_status || null,
              kata_kunci_status: (slot as any).kata_kunci_status || null,
              kataKunciFlag: (slot as any).kata_kunci_flag || null,
              kata_kunci_flag: (slot as any).kata_kunci_flag || null,
              kataKunciSaranShot: (slot as any).kata_kunci_saran_shot || null,
              kata_kunci_saran_shot: (slot as any).kata_kunci_saran_shot || null,
              kataKunciJangkarDetik: (slot as any).kata_kunci_jangkar_detik ?? null,
              kata_kunci_jangkar_detik: (slot as any).kata_kunci_jangkar_detik ?? null,
              kataKunciId: (slot as any).kata_kunci_utama?.id || null,
              kataKunciLabel: (slot as any).kata_kunci_utama?.teks || null,
              kataKunciKekuatan: (slot as any).kata_kunci_utama?.kekuatan || null,
              kataKunciSaran: (slot as any).kata_kunci_saran_shot || null,
            } as any),
          };
        })(),
      };
    })
  );

  audited.rencana.ringkasan = {
    ...(audited.rencana.ringkasan || {}),
    stt_confidence_high: audioConfidenceHigh,
    blueprint_sync_audit: blueprintSyncAuditLocal,
    panduan_visual_preflight: panduanVisualPreflightLocal,
    qc_coverage_pra_render: qcCoveragePraRenderLocal,
    ...(qcCoveragePraRenderLocal.pesan.length > 0
      ? {
          missing_clip_hints: Array.from(
            new Set([
              ...((audited.rencana.ringkasan?.missing_clip_hints as string[]) || []),
              ...qcCoveragePraRenderLocal.pesan,
            ])
          ),
        }
      : {}),
    editing_telemetry: buildEditingTelemetry(
      audited.rencana.slot,
      audited.rencana.video_sumber
    ),
    kekurangan_adegan_unik: kekuranganQcLokal || { ada: false, pasangan: [], saran: null },
    ...((audited.rencana.ringkasan as any)?.kekurangan_adegan_unik_pesan
      ? { kekurangan_adegan_unik_pesan: (audited.rencana.ringkasan as any).kekurangan_adegan_unik_pesan }
      : {}),
  };

  const validasi = validateLocalRencana(audited.rencana, audited.validasiPatch, audited.extraIssues);
  return { rencana: audited.rencana, validasi };
}

function localIntervalOverlap(a1: number, d1: number, a2: number, d2: number): number {
  return Math.max(0, Math.min(a1 + d1, a2 + d2) - Math.max(a1, a2));
}

export function repairLocalRencanaQC(rencana: Rencana): string[] {
  const slots = rencana.slot || [];
  if (!slots.length) return [];
  const videoList = rencana.video_sumber || [];
  const videoMap = new Map(videoList.map((v) => [Number(v.id), v] as const));
  const log: string[] = [];

  const collides = (skipIdx: number, vidId: number, start: number, dur: number, candMeta: any = {}): boolean => {
    if (!antiUlangAktif()) {
      const safeBuf = 0.5;
      for (let k = 0; k < slots.length; k++) {
        if (k === skipIdx || Number(slots[k].video_id) !== Number(vidId)) continue;
        const kStart = Number(slots[k].sumber_mulai || 0);
        const kEnd = kStart + Math.max(0.3, Number(slots[k].sumber_durasi || slots[k].durasi || 0.8));
        const cEnd = start + Math.max(0.3, dur);
        if (!(cEnd <= kStart - safeBuf || start >= kEnd + safeBuf)) return true;
      }
      return false;
    }
    return !kandidatBebasAntiUlangLokal(
      { ...slots[skipIdx], ...candMeta, video_id: vidId, sumber_mulai: start, sumber_durasi: dur },
      skipIdx,
      slots as any[]
    );
  };

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s.terkunci) continue;
    const vid = videoMap.get(Number(s.video_id));
    if (!vid) continue;
    const vidDur = Math.max(0.35, Number(vid.durasi || 0));
    if (s.sumber_mulai < 0 || s.sumber_mulai + s.sumber_durasi > vidDur + 0.05) {
      const m = Math.max(0, Math.min(Number(s.sumber_mulai || 0), Math.max(0, vidDur - 0.35)));
      const d = Math.max(0.3, Math.min(Number(s.sumber_durasi || s.durasi), Math.max(0.3, vidDur - m)));
      if (!collides(i, s.video_id, m, d)) {
        s.sumber_mulai = Number(m.toFixed(3));
        s.sumber_durasi = Number(d.toFixed(3));
        log.push(`Adegan #${i + 1} dirapikan ke batas durasi ${vid.file}.`);
      } else {
        // Jangan geser buta menimpa slot lain; gerbang final menflag.
        s.sumber_durasi = Number(Math.max(0.3, Math.min(Number(s.sumber_durasi || s.durasi), Math.max(0.3, vidDur - Math.max(0, Number(s.sumber_mulai || 0))))).toFixed(3));
        s.boomerang = true;
      }
    }
    const slotDur = Math.max(0.3, Number(s.durasi || 1.0));
    const minSrc = slotDur / 1.35;
    const curStart = Math.max(0, Number(s.sumber_mulai || 0));
    const curSpan = Math.max(0.3, Number(s.sumber_durasi || slotDur));
    if (!s.boomerang && !s.hold_with_prev && curSpan < minSrc - 0.04 && vidDur < 990) {
      if (vidDur - curStart >= minSrc) {
        const exp = Math.min(slotDur, vidDur - curStart);
        if (!collides(i, s.video_id, curStart, exp)) {
        s.sumber_durasi = Number(exp.toFixed(3));
        s.faktor_slowmo = Number(Math.min(1.35, Math.max(1.0, slotDur / exp)).toFixed(3));
        log.push(`Adegan #${i + 1} diperpanjang sumbernya agar bebas freeze.`);
        }
      } else if (vidDur >= minSrc) {
        const bebas = antiUlangAktif()
          ? cariJendelaBebas({
              videoId: s.video_id,
              rentangEvent: rentangEventSlotLokal(s) || { mulai: curStart, akhir: curStart + curSpan, sceneKey: (s as any).sceneKey || null, dhash: (s as any).visual_dhash || null },
              durasi: Math.min(slotDur, minSrc),
              terpakai: slots.map((lain, k) => (k === i ? null : jendelaSumberSlotLokal(lain, k))).filter(Boolean) as JendelaSumber[],
              mulaiDiinginkan: Math.max(0, vidDur - minSrc),
              slotIndeks: i,
            })
          : null;
        const sh = bebas ? bebas.mulai : curStart;
        const exp = Math.min(slotDur, vidDur - sh);
        if (!bebas && antiUlangAktif()) s.boomerang = true;
        s.sumber_mulai = Number(sh.toFixed(3));
        s.sumber_durasi = Number(exp.toFixed(3));
        s.faktor_slowmo = Number(Math.min(1.35, Math.max(1.0, slotDur / exp)).toFixed(3));
        log.push(`Adegan #${i + 1} digeser awal sumbernya agar klip tidak berhenti di ujung.`);
      } else {
        const bebas = antiUlangAktif()
          ? cariJendelaBebas({
              videoId: s.video_id,
              rentangEvent: rentangEventSlotLokal(s) || { mulai: curStart, akhir: curStart + curSpan, sceneKey: (s as any).sceneKey || null, dhash: (s as any).visual_dhash || null },
              durasi: Math.max(0.3, Math.min(vidDur, slotDur)),
              terpakai: slots.map((lain, k) => (k === i ? null : jendelaSumberSlotLokal(lain, k))).filter(Boolean) as JendelaSumber[],
              mulaiDiinginkan: curStart,
              slotIndeks: i,
            })
          : null;
        if (bebas) s.sumber_mulai = Number(bebas.mulai.toFixed(3));
        const calonDur = Number(Math.max(0.3, Math.min(vidDur, vidDur - Number(s.sumber_mulai || 0))).toFixed(3));
        if (!collides(i, s.video_id, Number(s.sumber_mulai || 0), calonDur)) {
          s.sumber_durasi = calonDur;
        }
        s.boomerang = true;
        log.push(`Adegan #${i + 1} diaktifkan boomerang halus agar bebas freeze pada klip pendek.`);
      }
    }
  }

  // Gerbang anti-ulang: kandidat alternatif bebas terbaik, tanpa
  // geser offset buta keluar event; mustahil -> flag kekurangan.
  {
    const kekurangan = tegakkanAntiUlangRencanaLokal(rencana);
    if (kekurangan.ada) {
      log.push(
        pesanKekuranganAdeganUnik(kekurangan) ||
          'Kekurangan adegan unik: tambah footage adegan lain.'
      );
    }
  }

  for (let i = 1; i < slots.length; i++) {
    const prev = slots[i - 1];
    const cur = slots[i];
    if (cur.hold_with_prev) continue;
    if (
      Number(prev.video_id) === Number(cur.video_id) &&
      (prev.jenis_bidikan || 'medium') === (cur.jenis_bidikan || 'medium')
    ) {
      const idx = !cur.terkunci ? i : !prev.terkunci ? i - 1 : -1;
      if (idx >= 0 && (!slots[idx].variasi_ulang || slots[idx].variasi_ulang === 'normal')) {
        slots[idx].variasi_ulang = 'subklip_geser';
        slots[idx].kekuatan_zoom = Math.max(0.045, Number(slots[idx].kekuatan_zoom || 0.03));
        log.push(`Adegan #${idx + 1} diberi variasi sub-klip agar transisi tidak identik.`);
      }
    }
  }

  // Dual-Footage Balance Auto-Repair: ensure both Demo and Detail are used when both sources exist
  const demoVids = videoList.filter((v) => v.role === 'demo');
  const detailVids = videoList.filter((v) => v.role === 'detail');
  if (demoVids.length > 0 && detailVids.length > 0 && slots.length >= 2) {
    const ensureRole = (missingRole: 'demo' | 'detail', pool: typeof videoList) => {
      if (slots.some((s) => (s.kategori_media || videoMap.get(Number(s.video_id))?.role) === missingRole)) {
        return;
      }
      const candidates = slots
        .map((s, idx) => ({
          s,
          idx,
          prio:
            (s.is_packaging_hero || (s.brand_visibility_score ?? 0) >= 0.6 ? -100 : 0) +
            ((s as any).kata_kunci_utama?.kekuatan === 'keras' &&
            (s as any).kata_kunci_status === 'terbukti'
              ? -100
              : 0) +
            (missingRole === 'demo' && s.affiliate_pillar === 'penutup' ? 30 : 0) +
            (missingRole === 'detail' && s.affiliate_pillar === 'penjelasan_produk' ? 30 : 0),
        }))
        .filter(
          ({ s, idx }) =>
            !s.terkunci &&
            (s as any).pengenalan_peran !== 'pengenalan_utama' &&
            (idx > 0 || slots.length <= 2)
        )
        .sort((a, b) => b.prio - a.prio);
      for (const { s, idx } of candidates) {
        const alt = (s.kandidat_alternatif || []).find(
          (c) =>
            (c.kategori_media === missingRole || videoMap.get(Number(c.video_id))?.role === missingRole) &&
            // Repair dual tidak menurunkan bukti kata kunci keras.
            !(
              (s as any).kata_kunci_utama?.kekuatan === 'keras' &&
              (s as any).kata_kunci_status === 'terbukti' &&
              (c as any).kata_kunci_status !== 'terbukti'
            ) &&
            !collides(idx, c.video_id, c.sumber_mulai, c.sumber_durasi, c)
        );
        if (alt) {
          const src = videoMap.get(Number(alt.video_id));
          s.video_id = alt.video_id;
          s.video_file = alt.video_file;
          if (src) s.video_path = src.path;
          s.sumber_mulai = alt.sumber_mulai;
          s.sumber_durasi = alt.sumber_durasi;
          s.kategori_media = missingRole;
          Object.assign(s, {
            unit: (alt as any).unit ?? null,
            sceneKey: (alt as any).sceneKey || null,
            rangkaian_lengkap: Boolean((alt as any).rangkaian_lengkap),
            source_sha256: (alt as any).source_sha256 || undefined,
            visual_dhash: (alt as any).visual_dhash || (alt as any).dhash || null,
            event_mulai: (alt as any).event_mulai ?? null,
            event_akhir: (alt as any).event_akhir ?? null,
            kata_kunci_status: (alt as any).kata_kunci_status ?? (s as any).kata_kunci_status ?? null,
            label_bukti_visual: (alt as any).label_bukti_visual ?? (s as any).label_bukti_visual,
          });
          s.variasi_ulang = 'normal';
          s.alasan = `Auto-QC Wajib ${missingRole === 'detail' ? 'Detail' : 'Demo'}: ${alt.video_file}`;
          log.push(`Adegan #${idx + 1} diarahkan ke klip ${missingRole} (${alt.video_file}).`);
          return;
        }
      }
    };
    ensureRole('demo', demoVids);
    ensureRole('detail', detailVids);
  }

  // Mutasi dual sesudah gerbang pertama tidak boleh membatalkannya.
  {
    const kekuranganAkhir = tegakkanAntiUlangRencanaLokal(rencana);
    if (kekuranganAkhir.ada) {
      const pesan = pesanKekuranganAdeganUnik(kekuranganAkhir);
      if (pesan && !log.includes(pesan)) log.push(pesan);
    }
  }

  rencana.ringkasan = rencana.ringkasan || {};
  rencana.ringkasan.qc_perbaikan_otomatis = log;
  return log;
}

export function validateLocalRencana(
  rencana: Rencana,
  extraAuditPatch?: {
    bebas_blur_hitam?: number;
    kecocokan_demo_detail?: number;
    ringkasan_audit?: string[];
  },
  extraAuditIssues?: NonNullable<ValidasiResult['qc_audit']>['isu_terdeteksi']
): ValidasiResult {
  const slots = rencana.slot || [];
  const totalSlotDur = Number(
    slots.reduce((acc, s) => acc + Math.max(0, Number(s.durasi) || 0), 0).toFixed(3)
  );
  const durAudio = Number(rencana.durasi_audio || totalSlotDur || 0);
  const diff = Number(Math.abs(totalSlotDur - durAudio).toFixed(3));
  const avgCut = slots.length ? Number((totalSlotDur / slots.length).toFixed(2)) : 0;
  const maxCut = slots.length
    ? Number(Math.max(...slots.map((s) => Number(s.durasi) || 0)).toFixed(2))
    : 0;
  const sinkron = diff <= 0.35 && slots.length > 0;

  const hookSkor = rencana.overlay?.hook_aktif ? 88 : 65;
  const retSkor = avgCut <= 3.5 ? 86 : 72;
  const ctaSkor = rencana.overlay?.cta_aktif ? 86 : 68;

  const vidMap = new Map((rencana.video_sumber || []).map((v) => [Number(v.id), v] as const));
  const singleShort =
    (rencana.video_sumber || []).length === 1 &&
    Number(rencana.video_sumber?.[0]?.durasi || 99) < 2.6;

  let overlapCount = 0;
  let oobCount = 0;
  let samePairs = 0;
  const isuTerdeteksi: NonNullable<ValidasiResult['qc_audit']>['isu_terdeteksi'] = [];

  if (!sinkron) {
    isuTerdeteksi.push({
      kode: 'SYNC_MISMATCH',
      tingkat: 'kritis',
      pesan: `Durasi slot (${totalSlotDur.toFixed(2)}s) selisih ${diff.toFixed(2)}s dengan audio.`,
    });
  }

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (
      i > 0 &&
      !s.hold_with_prev &&
      Number(s.video_id) === Number(slots[i - 1].video_id) &&
      s.jenis_bidikan === slots[i - 1].jenis_bidikan
    ) {
      samePairs++;
    }
    const vid = vidMap.get(Number(s.video_id));
    if (vid && Number(vid.durasi || 0) > 0) {
      if (Number(s.sumber_mulai || 0) < -0.02 || Number(s.sumber_mulai || 0) + Number(s.sumber_durasi || s.durasi || 0) > Number(vid.durasi) + 0.12) {
        oobCount++;
        if (isuTerdeteksi.length < 6) {
          isuTerdeteksi.push({
            kode: 'SOURCE_OOB',
            tingkat: 'kritis',
            slot_idx: i,
            pesan: `Adegan #${i + 1} melewati batas durasi klip ${s.video_file}.`,
          });
        }
      }
      if (
        !s.boomerang &&
        !s.hold_with_prev &&
        Number(s.durasi || 0) > Math.max(0.3, Number(s.sumber_durasi || s.durasi || 0)) * 1.35 + 0.08 &&
        isuTerdeteksi.length < 8
      ) {
        isuTerdeteksi.push({
          kode: 'FRAME_FREEZE_RISK',
          tingkat: 'kritis',
          slot_idx: i,
          pesan: `Adegan #${i + 1} berisiko diam/freeze (${Number(s.durasi).toFixed(1)}s vs sumber ${Number(s.sumber_durasi).toFixed(1)}s).`,
        });
      }
    }
  }
  // Audit final semua pasangan: overlap/celah/scene/dhash/duplikat file.
  if (!singleShort) {
    const kekurangan = auditAntiUlangLokal(rencana);
    overlapCount = kekurangan.pasangan.length;
    for (const pasangan of kekurangan.pasangan) {
      if (isuTerdeteksi.length >= 6) break;
      const sebab =
        pasangan.sebab === 'terkunci'
          ? 'karena slot terkunci'
          : pasangan.sebab === 'pool_gate'
            ? 'karena pilihan adegan lain tersaring gerbang kualitas'
            : pasangan.sebab === 'post_qc'
              ? 'setelah perbaikan QC'
              : 'karena stok adegan berbeda habis';
      isuTerdeteksi.push({
        kode: 'OVERLAP_KLIP',
        tingkat: 'peringatan',
        slot_idx: pasangan.slotB,
        pesan: `Bagian ${pasangan.slotA + 1} dan ${pasangan.slotB + 1} masih memakai adegan yang sama (${pasangan.overlapDetik.toFixed(2)} detik tumpang tindih) ${sebab} — tambah footage adegan lain agar tiap bagian berbeda.`,
      });
    }
    if (kekurangan.ada) {
      rencana.ringkasan = {
        ...(rencana.ringkasan || {}),
        kekurangan_adegan_unik: kekurangan,
        kekurangan_adegan_unik_pesan: pesanKekuranganAdeganUnik(kekurangan) || undefined,
      };
    }
  }

  const slotBuktiScores = slots.map((s) =>
    typeof s.skor_bukti_klaim === 'number'
      ? Math.max(0, Math.min(100, Math.round(s.skor_bukti_klaim)))
      : s.kategori_media === 'detail' || s.kategori_media === 'demo'
        ? 80
        : 68
  );
  const buktiSkor = slotBuktiScores.length
    ? Math.round(slotBuktiScores.reduce((a, b) => a + b, 0) / slotBuktiScores.length)
    : 65;
  const jumlahKuat = slotBuktiScores.filter((v) => v >= 74).length;
  const jumlahPerluCek = slotBuktiScores.filter((v) => v < 54).length;

  if (Array.isArray(extraAuditIssues) && extraAuditIssues.length > 0) {
    for (const iss of extraAuditIssues) {
      if (isuTerdeteksi.length < 10 && !isuTerdeteksi.some((x) => x.kode === iss.kode && x.slot_idx === iss.slot_idx)) {
        isuTerdeteksi.push(iss);
      }
    }
  }

  const videoSrcList = rencana.video_sumber || [];
  const demoSrcList = videoSrcList.filter((v) => v.role === 'demo');
  const detailSrcList = videoSrcList.filter((v) => v.role === 'detail');
  const hasHybridSrc = videoSrcList.some((v) => v.role === 'hybrid');
  const ringLoc = (rencana.ringkasan || {}) as Record<string, any>;
  const dualRequired = Boolean(
    ringLoc.wajib_dua_kategori ||
      (demoSrcList.length > 0 && detailSrcList.length > 0) ||
      (rencana.pengaturan?.footage_mode === 'multi_demo_detail' && !hasHybridSrc)
  );
  const demoLayakLoc =
    typeof ringLoc.demo_layak === 'number' ? Number(ringLoc.demo_layak) : demoSrcList.length;
  const detailLayakLoc =
    typeof ringLoc.detail_layak === 'number' ? Number(ringLoc.detail_layak) : detailSrcList.length;
  const dualReport = evaluateDualFootageRequirements({
    dualFootageRequired: dualRequired,
    sources: videoSrcList.map((v) => ({
      id: v.id,
      nama: v.file,
      role: v.role || null,
      usable: v.role === 'demo' ? demoLayakLoc > 0 : v.role === 'detail' ? detailLayakLoc > 0 : true,
    })),
    slots: slots.map((s) => ({
      indeks: s.indeks,
      video_id: s.video_id,
      kategori_media: s.kategori_media || videoSrcList.find((v) => v.id === s.video_id)?.role || null,
      variasi_ulang: s.variasi_ulang || null,
      durasi: s.durasi,
    })),
  });

  const completeSentenceCount = slots.filter((s) => s.sentence_complete !== false).length;
  const qcKeutuhanKalimat = slots.length
    ? Math.max(40, Math.min(100, Math.round((completeSentenceCount / slots.length) * 100)))
    : 100;
  const uniquePillars = new Set(slots.map((s) => s.affiliate_pillar).filter(Boolean));
  const qc4Pilar =
    slots.length >= 4
      ? Math.min(100, 56 + uniquePillars.size * 11)
      : slots.length > 0
        ? Math.min(100, 65 + uniquePillars.size * 12)
        : 70;

  const qcVisual = Math.max(0, Math.min(100, buktiSkor));
  const qcRitme = Math.max(0, Math.min(100, Math.round(hookSkor * 0.3 + retSkor * 0.45 + ctaSkor * 0.25)));
  const qcAntiUlang = Math.max(0, Math.min(100, 100 - overlapCount * 22 - samePairs * 10));
  const qcAudioSync = Math.max(0, Math.min(100, (sinkron ? 100 : Math.max(25, Math.round(90 - diff * 35))) - oobCount * 15));
  const qcBlurBlack = extraAuditPatch?.bebas_blur_hitam ?? (dualReport.status === 'unusable_category' ? 55 : 100);
  const qcDemoDetail =
    extraAuditPatch?.kecocokan_demo_detail ??
    (dualRequired ? (dualReport.valid ? 96 : dualReport.status === 'warning' ? 72 : 42) : Math.max(70, qcVisual));
  const qcSkor = Math.max(
    0,
    Math.min(100, Math.round(qcVisual * 0.24 + qcRitme * 0.18 + qcAntiUlang * 0.18 + qcAudioSync * 0.2 + qcBlurBlack * 0.1 + qcDemoDetail * 0.1))
  );
  const lulusOtomasi = Boolean(
    sinkron &&
      overlapCount === 0 &&
      oobCount === 0 &&
      qcSkor >= 72 &&
      (!dualRequired || dualReport.valid)
  );
  const qcStatus: 'siap_tayang' | 'layak_dengan_catatan' | 'perlu_perbaikan' =
    lulusOtomasi && qcSkor >= 80
      ? 'siap_tayang'
      : qcSkor >= 62 && oobCount === 0
        ? 'layak_dengan_catatan'
        : 'perlu_perbaikan';
  const perbaikanOtomatis: string[] = Array.isArray(rencana.ringkasan?.qc_perbaikan_otomatis)
    ? rencana.ringkasan!.qc_perbaikan_otomatis.map((x: unknown) => String(x))
    : [];

  const totalUniqueDur = (rencana.video_sumber || []).reduce(
    (acc, v) => acc + Math.max(0, Number(v.durasi || 0)),
    0
  );
  const hasShortageWarning = evaluateTrueFootageShortage({
    totalUniqueSourceDuration: totalUniqueDur,
    durAudio,
    overlapReuseCount: overlapCount,
    hasExplicitShortageFlag: Boolean(rencana.ringkasan?.footage_lebih_pendek_dari_vo),
    slots,
    videoDurationsById: new Map(
      (rencana.video_sumber || []).map((v) => [Number(v.id), Number(v.durasi || 0)])
    ),
  });
  const warnings: string[] = [];
  if (slots.length === 0) warnings.push('Belum ada slot klip di timeline.');
  if (hasShortageWarning) warnings.push('Stok footage lebih pendek dari durasi VO');
  if (!dualReport.valid) {
    for (const msg of dualReport.warnings) {
      if (!warnings.includes(msg)) warnings.push(msg);
      if (isuTerdeteksi.length < 10) {
        const isCritical =
          dualRequired &&
          (dualReport.status === 'missing_category' ||
            dualReport.status === 'unusable_category' ||
            dualReport.status === 'unbalanced_timeline');
        isuTerdeteksi.push({
          kode:
            dualReport.status === 'missing_category'
              ? 'DUAL_FOOTAGE_MISSING'
              : dualReport.status === 'unusable_category'
                ? 'DUAL_FOOTAGE_UNUSABLE'
                : 'DUAL_FOOTAGE_IMBALANCED',
          tingkat: isCritical ? 'kritis' : 'peringatan',
          pesan: msg,
        });
      }
    }
  }

  return {
    sinkron,
    selisih_detik: diff,
    durasi_slot_total: totalSlotDur,
    durasi_audio: durAudio,
    outro_detik: 0,
    durasi_video_total: durAudio,
    peringatan_alur: warnings,
    hook_audit: {
      skor: hookSkor,
      status: rencana.overlay?.hook_aktif ? 'kuat' : 'perlu_cek',
      catatan: rencana.overlay?.hook_aktif
        ? ['Hook pembuka siap tampil di detik awal.']
        : ['Tambahkan teks hook agar 3 detik pertama lebih menarik.'],
      strategi: rencana.produk?.strategi_hook || 'Hook Langsung',
    },
    retensi_audit: {
      skor: retSkor,
      status: avgCut <= 3.5 ? 'kuat' : 'cukup',
      rata_durasi_cut: avgCut,
      maks_durasi_cut: maxCut,
      catatan: [`Rata-rata perpindahan klip setiap ${avgCut} dtk.`],
    },
    cta_audit: {
      skor: ctaSkor,
      status: rencana.overlay?.cta_aktif ? 'kuat' : 'perlu_cek',
      catatan: rencana.overlay?.cta_aktif
        ? ['CTA penutup aktif di akhir video.']
        : ['Aktifkan CTA penutup untuk mendorong klik keranjang.'],
    },
    bukti_audit: {
      skor: buktiSkor,
      status: buktiSkor >= 74 ? 'kuat' : buktiSkor >= 55 ? 'cukup' : 'lemah',
      jumlah_klaim_kuat: jumlahKuat,
      jumlah_perlu_cek: jumlahPerluCek,
      catatan: jumlahPerluCek > 0 ? [`${jumlahPerluCek} adegan perlu dicek kesesuaian visualnya.`] : [],
    },
    qc_audit: {
      skor: qcSkor,
      status: qcStatus,
      lulus_otomasi: lulusOtomasi,
      dimensi: {
        kesesuaian_visual: qcVisual,
        alur_ritme: qcRitme,
        anti_pengulangan: qcAntiUlang,
        sinkron_audio: qcAudioSync,
        bebas_blur_hitam: qcBlurBlack,
        kecocokan_demo_detail: qcDemoDetail,
        keutuhan_kalimat: qcKeutuhanKalimat,
        kejelasan_4_pilar: qc4Pilar,
      },
      isu_terdeteksi: isuTerdeteksi,
      perbaikan_otomatis: perbaikanOtomatis,
      ...(extraAuditPatch?.ringkasan_audit ? { ringkasan_audit: extraAuditPatch.ringkasan_audit } : {}),
    },
    dual_footage_validation: {
      wajib_dua_kategori: dualReport.required,
      demo_tersedia: demoSrcList.length,
      detail_tersedia: detailSrcList.length,
      demo_terpakai: dualReport.used_demo_slots,
      detail_terpakai: dualReport.used_detail_slots,
      demo_layak: dualReport.usable_demo_count,
      detail_layak: dualReport.usable_detail_count,
      status: dualReport.valid
        ? 'valid'
        : dualReport.status === 'warning'
          ? 'peringatan'
          : 'butuh_penyesuaian',
      pesan: dualReport.warnings,
    },
    ...(ringLoc.post_render_qc ? { post_render_qc: ringLoc.post_render_qc } : {}),
    four_anchors_audit: buildFourAnchorsAuditSummary(slots),
    storytelling_audit: {
      skor: Math.round((buktiSkor + (sinkron ? 88 : 65) + retSkor) / 3),
      genre: rencana.overlay?.narrative_genre || slots[0]?.narrative_genre || 'affiliate_persuasion',
      koherensi_emosi: buktiSkor,
      sinkron_stres_vokal: sinkron ? 86 : 62,
      ritme_dramatis: retSkor,
      catatan: [],
    },
    transkrip_status: 'sinkron_lokal',
    transkrip_sumber: 'perangkat_lokal',
  };
}

export function generateLocalKandidatRanked(
  rencana: Rencana,
  slotIdx: number,
  sourceEntries?: LocalLedgerRecord[]
): { alternatif: KandidatItem[]; semua_kandidat: KandidatItem[] } {
  const slots = rencana.slot || [];
  const slot = slots[slotIdx];
  const targetDur = Math.max(0.8, Number(slot?.durasi || 2.2));
  const slotRole = String(slot?.segmen_nama || slot?.peran_alur || '').toLowerCase();
  const slotTextLower = String(slot?.teks_asli || '').toLowerCase();
  const prevSlot = slotIdx > 0 ? slots[slotIdx - 1] : null;
  const nextSlot = slotIdx + 1 < slots.length ? slots[slotIdx + 1] : null;
  const productBrandTokens = normalizeLocalProductTokens(rencana.produk?.nama_produk);
  const swapLearningState = loadSwapLearningState();

  const properBrandTokens = extractBrandProperTokens(rencana.produk?.nama_produk);
  const slotClause = classifyClauseIllustration(slotTextLower, slotRole, slot?.arahan_visual || '');

  const isHookSlot = slotIdx === 0 || slotRole.includes('hook') || slot?.fase_pacing === 'opening';
  const explicitSolusiSlot =
    /\b(solusi|solusinya|kenalin|perkenalkan|rekomendasi|kemasan|merek|brand|nametag|name\s*tag|produk_hero)\b/i.test(
      `${slotRole} ${slot?.arahan_visual || ''}`
    ) ||
    /\b(solusi|solusinya|kenalin|pakai aja|cukup pakai|varian|kemasan|botol|merek|brand|label|name\s*tag|nametag)\b/i.test(
      slotTextLower
    ) ||
    slotClause.requiresReadableBrand;
  const isSolusiSlot =
    !isHookSlot &&
    (explicitSolusiSlot ||
      slotRole === 'solusi' ||
      (Array.from(properBrandTokens).some((tok) => slotTextLower.includes(tok)) &&
        slotClause.intent !== 'demonstration'));
  const preferDetail =
    isHookSlot ||
    isSolusiSlot ||
    /\b(bukti|detail|cta|kemasan|bahan|hasil)\b/.test(slotRole) ||
    slot?.fase_pacing === 'closing';
  const preferDemo = /\b(demo|cara|pakai|masalah|transformasi)\b/.test(slotRole) && !isSolusiSlot;

  const peranKandidat = (slot as any)?.pengenalan_peran || tandaiPeranSlotLokal(slots as any[])[slotIdx];
  const slotPengenalanKandidat =
    peranKandidat === 'pengenalan_utama' ||
    (!peranKandidat && Boolean((slot as any)?.slot_pengenalan)) ||
    (!peranKandidat && isSlotPengenalanProduk({
      pillar: slot?.affiliate_pillar,
      anchorType: slot?.anchor_type,
      maksud: (slot as any)?.maksud_klausa || null,
      indeks: slotIdx,
      teks: slot?.teks_asli || '',
      visualDirection: slot?.arahan_visual || null,
    }));
  const merekDisebutKandidat = merekDisebutLokal(
    slot?.teks_asli,
    slot?.arahan_visual,
    properBrandTokens
  );
  const kataKunciKandidat = ekstrakKataKunciSlotLokal({
    teks: slot?.teks_asli || '',
    kataTimings: slot?.kata || null,
    mulai: Number(slot?.mulai || 0),
    akhir: Number(slot?.akhir || (slot?.mulai || 0) + (slot?.durasi || 1)),
    kategori: rencana.produk?.kategori_produk || rencana.produk?.nama_produk || null,
    merek: merekDisebutKandidat,
    panduan: slot?.arahan_visual || null,
    segmen: slot?.segmen_nama || slot?.peran_alur || null,
  });
  const kataKunciUtamaKandidat = pilihKataKunciUtama(kataKunciKandidat);
  const rankKataKunciKandidat = (status: unknown) =>
    kataKunciUtamaKandidat?.kekuatan === 'keras'
      ? status === 'terbukti'
        ? 2
        : status === 'pendukung'
          ? 1
          : 0
      : 0;

  const entryBySrcPath = new Map<string, LocalLedgerRecord>();
  const entryByFilename = new Map<string, LocalLedgerRecord>();
  for (const e of sourceEntries || []) {
    if (e.media_key) entryBySrcPath.set(e.media_key, e);
    entryBySrcPath.set(e.id, e);
    if (e.filename) entryByFilename.set(e.filename.toLowerCase(), e);
  }

  const clauseProfile = classifyClauseIllustration(
    String(slot?.teks_asli || ''),
    slotRole,
    String(slot?.arahan_visual || '')
  );
  const slotTokens = expandSharedSemanticTokens([
    ...tokenizeLocalText(slot?.teks_asli),
    ...tokenizeLocalText(slot?.arahan_visual),
    ...clauseProfile.metaphorProxyTokens,
    ...(slot?.label_bukti || []).flatMap((lb) => tokenizeLocalText(lb)),
  ]);

  const overlapSec = (a1: number, d1: number, a2: number, d2: number) =>
    Math.max(0, Math.min(a1 + d1, a2 + d2) - Math.max(a1, a2));

  // Kontrak semantik slot ini: kandidat swap dinilai syarat keras yang sama
  // dengan planner, agar modal swap tidak menawarkan klip gagal gate di atas
  // klip yang lolos hanya karena tajam/bergerak.
  const slotContractRanked = buildSlotSemanticContract({
    slotIdx,
    totalSlots: Math.max(1, slots.length),
    pillar:
      slot?.affiliate_pillar ||
      (isHookSlot ? 'hook' : isSolusiSlot ? 'solusi_produk' : 'penjelasan_produk'),
    peranAlur: slot?.peran_alur,
    segmenNama: slot?.segmen_nama || slotRole,
    segmentSubtype: slot?.segmen_subtype || null,
    structureName: slot?.struktur_asli?.nama_struktur || rencana.struktur_nama || null,
    fasePacing: slot?.fase_pacing,
    teks: slot?.teks_asli || '',
    visualDirection: slot?.arahan_visual || '',
    requiredParts: slot?.label_bukti || [],
    clauseIntent: clauseProfile.intent,
    requireBrandVisible: isSolusiSlot,
  });

  const scored: Array<{ score: number; tier: number; subRank: number; item: KandidatItem }> = [];

  const usableEntryCheck = (entry?: LocalLedgerRecord) =>
    !entry ||
    evaluateVisualMomentUsability({
      usable: entry.usable,
      empty_moment_type: entry.empty_moment_type,
      has_product_visible: entry.has_product_visible,
      has_meaningful_activity: entry.has_meaningful_activity,
      is_frozen: entry.is_frozen,
      freeze_ratio: entry.freeze_ratio,
      motion_score: entry.motion_score,
      sharpness_score: entry.sharpness_score,
      avg_luma: entry.avg_luma,
      is_packaging_hero: entry.is_packaging_hero,
      brand_visibility_score: entry.brand_visibility_score,
      visible_text_ocr: entry.visible_text_ocr,
      visual_summary: entry.visual_summary,
      unusable_reason: entry.unusable_reason,
      require_product_visible: true,
      affiliate_mode: true,
    }).usable;

  const hasAnyUsableSource = (rencana.video_sumber || []).some((src) => {
    const e = entryBySrcPath.get(src.path) || entryByFilename.get(src.file.toLowerCase());
    return usableEntryCheck(e);
  });

  for (const src of rencana.video_sumber || []) {
    const srcDur = Math.max(1.5, Number(src.durasi || 6));
    const step = Math.max(1.0, Math.min(2.2, srcDur / 4));
    const role = (src.role || 'umum').toLowerCase();
    const entry = entryBySrcPath.get(src.path) || entryByFilename.get(src.file.toLowerCase());
    const clipIsUnusable = hasAnyUsableSource && !usableEntryCheck(entry);
    const fileTokens = expandSharedSemanticTokens([
      ...tokenizeLocalText(src.file),
      ...tokenizeLocalText(entry?.visual_summary),
    ]);
    let tokenHits = 0;
    fileTokens.forEach((t) => {
      if (slotTokens.has(t)) tokenHits++;
    });

    const unitCat = role === 'detail' ? 'detail_produk' : role === 'demo' ? 'demo_pemakaian' : 'broll';
    const contra = computeIllustrationContradictionPenalty({
      clauseProfile,
      unitCategory: unitCat,
      unitSummary: entry?.visual_summary || src.file,
      motionLevel: role === 'demo' ? 0.5 : 0.35,
    });

    for (let t = 0; t < Math.max(0.5, srcDur - 0.5); t += step) {
      const clipDur = Math.min(targetDur, Math.max(0.6, srcDur - t));
      const startFixed = Number(t.toFixed(2));

      // Exclude current active position
      if (slot && Number(slot.video_id) === Number(src.id) && Math.abs(slot.sumber_mulai - startFixed) < 0.5) {
        continue;
      }

      const midFrac = (t + clipDur * 0.5) / Math.max(0.5, srcDur);
      const matchedEv = entry?.visual_events?.find(
        (ev) => midFrac >= ev.start_frac - 0.05 && midFrac <= ev.end_frac + 0.05
      );
      const matchedVerdict = matchedEv
        ? evaluateVisualMomentUsability({ ...matchedEv, require_product_visible: true, affiliate_mode: true })
        : null;
      const isBadCand = clipIsUnusable || Boolean(matchedVerdict && !matchedVerdict.usable) || Boolean(entry?.visual_events?.length && !matchedEv);
      const nilaiPengenalanKandidat = nilaiPengenalanLokal({
        entry,
        ev: matchedEv,
        merekDisebut: merekDisebutKandidat,
        panduanVisual: slot?.arahan_visual || null,
        teksKlausa: slot?.teks_asli || null,
      });
      const labelBuktiKandidatAlt = labelBuktiUnitLokal({
        entry,
        ev: matchedEv,
        merek: merekDisebutKandidat || kataKunciUtamaKandidat?.merek || null,
        kategori: rencana.produk?.kategori_produk || rencana.produk?.nama_produk || null,
      });
      const nilaiKataKunciAlt = nilaiKataKunciKandidatLokal({
        kataKunci: kataKunciKandidat,
        utama: kataKunciUtamaKandidat,
        labelBukti: labelBuktiKandidatAlt,
        segmen: slot?.segmen_nama || slot?.peran_alur || null,
        hook: isHookSlot,
      });
      // Jendela mikro kandidat pengenalan mulai di awal rangkaian event.
      const startKandidat =
        slotPengenalanKandidat && nilaiPengenalanKandidat.lolos && matchedEv
          ? Number((matchedEv.start_frac * srcDur).toFixed(2))
          : startFixed;

      let score = isBadCand ? -500 : 52;
      if (!isBadCand) score += Math.round(nilaiKataKunciAlt.delta * 0.6);
      if (!isBadCand && slotPengenalanKandidat) {
        score += nilaiPengenalanKandidat.lolos
          ? 260 +
            nilaiPengenalanKandidat.skor * 2 +
            tierPengenalanLokal(nilaiPengenalanKandidat) * 120 +
            subRankKeadaanPengenalanLokal(nilaiPengenalanKandidat) * 2
          : -320;
      } else if (
        !isBadCand &&
        (nilaiPengenalanKandidat.rangkaianLengkap ||
          tierPengenalanLokal(nilaiPengenalanKandidat) >= 3) &&
        revealAwalAktif()
      ) {
        score -= peranKandidat === 'pengenalan_lanjutan' ? 900 : 800;
      }
      if (!isBadCand) {
        if (preferDetail && role === 'detail') score += 22;
        else if (preferDemo && (role === 'demo' || role === 'hybrid')) score += 24;
        else if (!preferDetail && (role === 'demo' || role === 'hybrid')) score += 18;
        else if (role === 'hybrid') score += 16;
      }

      if (!isBadCand && isHookSlot && (matchedEv?.is_scroll_stopper || entry?.is_scroll_stopper)) score += 48;
      const metaKandidat = metaKeadaanLokal(entry, matchedEv);
      const candPkgHero = Boolean(metaKandidat.is_packaging_hero);
      const candBrandVis = Number(metaKandidat.brand_visibility_score ?? 0);
      const candOcr = Array.isArray(metaKandidat.visible_text_ocr)
        ? metaKandidat.visible_text_ocr
        : [];
      const candOcrLow = candOcr.join(' ').toLowerCase();
      const candBrandHits = Array.from(productBrandTokens).filter((tok) => candOcrLow.includes(tok)).length;

      if (!isBadCand) {
        if (isSolusiSlot || clauseProfile.requiresReadableBrand) {
          if (candPkgHero) score += 48;
          if (metaKandidat.is_unboxing_reveal) score += 32;
          if (candBrandVis > 0) score += Math.round(candBrandVis * 36);
          if (candBrandHits > 0) score += Math.min(54, candBrandHits * 27);
        } else if (slot?.affiliate_pillar === 'penutup') {
          if (matchedEv?.is_packing_hero || entry?.is_packing_hero) score += 42;
          if (candPkgHero) score += 24;
        } else if (slot?.affiliate_pillar === 'penjelasan_produk' && preferDetail) {
          if ((matchedEv?.macro_detail_quality ?? entry?.macro_detail_quality ?? 0) >= 0.58) score += 28;
        }

        if (matchedEv) {
          const evTokens = expandSharedSemanticTokens(tokenizeLocalText(`${matchedEv.event_label} ${matchedEv.shot_type}`));
          let evHits = 0;
          evTokens.forEach((tok) => {
            if (slotTokens.has(tok)) evHits++;
          });
          score += Math.min(24, evHits * 8);
          if (matchedEv.polarity === clauseProfile.polarity) score += 18;
        }

        // Stage 4 structured guidance alignment (shot type, kinetic energy, product visibility)
        const reqShotLocal = String(slot?.required_shot_type || '').toLowerCase();
        const candShotLocal = String(matchedEv?.shot_type || entry?.shot_type || '').toLowerCase();
        if (reqShotLocal && candShotLocal) {
          const shotHit =
            candShotLocal.includes(reqShotLocal) ||
            (reqShotLocal.includes('close') && /close|macro|detail/.test(candShotLocal)) ||
            (reqShotLocal.includes('medium') && /medium|mid|waist/.test(candShotLocal)) ||
            (reqShotLocal.includes('wide') && /wide|full|establish/.test(candShotLocal)) ||
            (reqShotLocal.includes('action') && /action|dynamic|motion/.test(candShotLocal));
          if (shotHit) score += 16;
        }
        const candMotion = Number(matchedEv?.motion_score ?? entry?.motion_score ?? (role === 'demo' ? 0.55 : 0.35));
        const stage4EnergyLocal = String((slot as any)?.target_energy || '').toLowerCase();
        if (stage4EnergyLocal === 'high' && candMotion >= 0.45) score += 12;
        else if (stage4EnergyLocal === 'low' && candMotion <= 0.42) score += 10;
        else if (stage4EnergyLocal === 'medium' && candMotion >= 0.22 && candMotion <= 0.68) score += 8;
        if (slot?.must_show_product === true) {
          const prodVis = matchedEv?.has_product_visible ?? entry?.has_product_visible;
          if (prodVis === true) score += 14;
          else if (prodVis === false) score -= 28;
        }

        if (tokenHits > 0) score += Math.min(20, tokenHits * 7);
        if (contra.penaltyNorm > 0) score -= Math.round(contra.penaltyNorm * 35);
      }

      const candManualRules = loadLocalManualSwapFeedback();
      if (!isBadCand && candManualRules.length > 0) {
        const fbCand = scoreCandidateWithManualFeedback({
          rules: candManualRules,
          clauseText: slot?.teks_asli || '',
          peranAlur: slot?.peran_alur || slotRole,
          candidateVideoId: src.id,
          candidateVideoFile: src.file,
          candidateText: `${matchedEv?.event_label || ''} ${entry?.visual_summary || ''}`,
          candidateTags: Array.from(new Set([...(matchedEv?.visual_tags || []), ...(entry?.visual_tags || [])])),
          candidateShotType: matchedEv?.shot_type || entry?.shot_type || null,
        });
        if (fbCand.delta !== 0) {
          score += Math.round(fbCand.delta * 60);
        }
      }

      const calonKandidatObjek = {
        video_id: src.id,
        sumber_mulai: startKandidat,
        sumber_durasi: clipDur,
        unit: matchedEv ? `${entry?.id || src.path}:ev${(matchedEv.start_frac * srcDur).toFixed(2)}` : `${entry?.id || src.path}:clip`,
        rangkaian_lengkap: nilaiPengenalanKandidat.rangkaianLengkap,
        sceneKey: nilaiPengenalanKandidat.rangkaianLengkap
          ? `unboxing:${src.id}:${matchedEv ? `${entry?.id || src.path}:ev${(matchedEv.start_frac * srcDur).toFixed(2)}` : `${entry?.id || src.path}:clip`}`
          : null,
        source_sha256: (entry as any)?.source_sha256 || (entry as any)?.sha256 || null,
        visual_dhash: matchedEv?.dhash || entry?.visual_dhash || null,
        event_mulai: matchedEv ? matchedEv.start_frac * srcDur : null,
        event_akhir: matchedEv ? matchedEv.end_frac * srcDur : null,
        pengenalan_peran: peranKandidat,
      };
      const kandidatBebas = kandidatBebasAntiUlangLokal(calonKandidatObjek, slotIdx, slots as any[]);
      if (!kandidatBebas && antiUlangAktif()) score -= 1200;

      if (!isBadCand) {
        if (t > 0.3 && t < srcDur * 0.78) score += 8;
        if (slot && Number(slot.video_id) !== Number(src.id)) score += 6;
      }

      const shotType =
        matchedEv?.shot_type || (role === 'detail' ? 'close-up' : t > srcDur * 0.45 ? 'action' : 'medium');
      const summaryDesc = matchedEv?.event_label || entry?.visual_summary || `${src.file} (${t.toFixed(1)}s - ${(t + clipDur).toFixed(1)}s)`;
      const angleLabel =
        isBadCand
          ? 'Tidak layak / kosong'
          : candPkgHero
            ? 'Kemasan/Brand fokus'
            : matchedEv?.is_scroll_stopper
              ? 'Hook scroll-stopper'
              : slot && Number(slot.video_id) !== Number(src.id)
                ? 'Video lain'
                : shotType === 'close-up'
                  ? 'Sudut detail'
                  : 'Momen alternatif';

      const gateEvalRanked = evaluateContractVisualMatch(slotContractRanked, {
        polarity: matchedEv?.polarity || null,
        shotType,
        role,
        contentCategory: matchedEv?.content_category || unitCat,
        activityPhase: matchedEv?.activity_phase || null,
        unboxingStage: matchedEv?.unboxing_stage || null,
        isScrollStopper: Boolean(matchedEv?.is_scroll_stopper || entry?.is_scroll_stopper),
        scrollStopScore: matchedEv?.scroll_stop_score ?? null,
        isPackagingHero: candPkgHero,
        isUnboxingReveal: Boolean(metaKandidat.is_unboxing_reveal),
        isPackingHero: Boolean(matchedEv?.is_packing_hero || entry?.is_packing_hero),
        isProductInUse: Boolean(matchedEv?.is_product_in_use),
        hasColorVariants: Boolean(matchedEv?.has_color_variants),
        brandVisibilityScore: candBrandVis,
        macroDetailQuality: matchedEv?.macro_detail_quality ?? entry?.macro_detail_quality,
        motionScore: matchedEv?.motion_score ?? entry?.motion_score,
        sharpnessScore: matchedEv?.sharpness_score ?? entry?.sharpness_score,
        visibleParts: matchedEv?.visible_parts,
        visibleActions: matchedEv?.visible_actions || entry?.visible_actions,
        visualTags: [...(matchedEv?.visual_tags || []), ...(entry?.visual_tags || [])],
        eventLabel: matchedEv?.event_label,
        visualSummary: entry?.visual_summary,
        emptyMomentType: matchedEv?.empty_moment_type || entry?.empty_moment_type || null,
        hasProductVisible: matchedEv?.has_product_visible ?? entry?.has_product_visible ?? null,
        hasMeaningfulActivity:
          matchedEv?.has_meaningful_activity ?? entry?.has_meaningful_activity ?? null,
        visibleTextOcr: candOcr,
        sceneClass: (matchedEv as any)?.scene_class || (entry as any)?.scene_class || null,
        unitPillar: matchedEv?.affiliate_pillar || null,
        humanPresence: matchedEv?.human_presence || entry?.human_presence || null,
      });
      if (!isBadCand && gateEvalRanked.hardGate.strict && !gateEvalRanked.hardGate.pass) {
        score -= 160;
      } else if (!isBadCand && gateEvalRanked.hardGate.pass) {
        score += Math.round(gateEvalRanked.score * 40);
      }
      // Bias swap kecil hanya di antara kandidat lolos gate (gagal gate = 0,
      // jauh di bawah penalti gate -160 di atas).
      if (!isBadCand && swapLearningState.enabled && swapLearningState.events.length > 0) {
        const swapBias = computeSwapBias(swapLearningState, {
          pattern: {
            anchor: slotContractRanked.anchorType || null,
            segmentName: slotContractRanked.originalSegmentName || null,
            segmentSubtype: slotContractRanked.segmentSubtype || null,
            structureName: slotContractRanked.structureName || null,
            peranAlur: slot?.peran_alur || slotRole,
          },
          candidate: {
            parts: matchedEv?.visible_parts || entry?.visible_parts || [],
            actions: matchedEv?.visible_actions || entry?.visible_actions || [],
            tags: [...(matchedEv?.visual_tags || []), ...(entry?.visual_tags || [])],
            shotType,
            videoFile: src.file,
          },
          hardGatePass: gateEvalRanked.hardGate.pass,
          strict: gateEvalRanked.hardGate.strict,
        });
        if (swapBias !== 0) score += Math.round(swapBias * 60);
      }

      scored.push({
        score,
        tier: tierPengenalanLokal(nilaiPengenalanKandidat),
        subRank: subRankKeadaanPengenalanLokal(nilaiPengenalanKandidat),
        item: {
          video_id: src.id,
          video_file: src.file,
          sumber_mulai: startKandidat,
          sumber_durasi: Number(clipDur.toFixed(2)),
          jenis_bidikan: shotType,
          isi_utama: summaryDesc,
          kategori_media: (src.role as MediaRole) || 'umum',
          asal: 'perangkat_lokal',
          skor_kecocokan: isBadCand ? 5 : Math.max(25, Math.min(98, Math.round(score))),
          alasan:
            isBadCand
              ? `${matchedVerdict?.reason || entry?.unusable_reason || 'Momen kosong / tanpa aktivitas'} — ${src.file}`
              : candPkgHero && isSolusiSlot
                ? `Kemasan & merek jelas (${candOcr.slice(0, 2).join(' ') || src.file})`
                : preferDetail && role === 'detail'
                  ? `Cocok untuk ${slotRole || 'sorotan'} · ${angleLabel} (${shotType}) dtk ${t.toFixed(1)}`
                  : `${angleLabel} · ${summaryDesc}`,
          ...(candOcr.length ? { visible_text_ocr: candOcr } : {}),
          ...(candPkgHero ? { is_packaging_hero: true } : {}),
          ...(candBrandVis > 0 ? { brand_visibility_score: Number(candBrandVis.toFixed(3)) } : {}),
          unit: calonKandidatObjek.unit,
          sceneKey: calonKandidatObjek.sceneKey,
          source_sha256: calonKandidatObjek.source_sha256,
          visual_dhash: calonKandidatObjek.visual_dhash,
          dhash: calonKandidatObjek.visual_dhash,
          rangkaian_lengkap: nilaiPengenalanKandidat.rangkaianLengkap,
          pengenalan_peran: peranKandidat,
          event_mulai: calonKandidatObjek.event_mulai,
          event_akhir: calonKandidatObjek.event_akhir,
          bentrok_adegan: !kandidatBebas,
          is_unusable: isBadCand,
          scene_forbidden: isBadCand,
          video_path: src.path,
          syarat_keras_lolos: gateEvalRanked.hardGate.pass,
          kata_kunci_id: kataKunciUtamaKandidat?.id || null,
          kata_kunci_status: nilaiKataKunciAlt.status,
          label_bukti_visual: labelBuktiKandidatAlt.map((l) => l.label),
          ...({
            keadaan_produk: nilaiPengenalanKandidat.keadaan,
            status_merek: nilaiPengenalanKandidat.merek.status,
            pengenalan_lolos: nilaiPengenalanKandidat.lolos,
            pengenalan_tier: tierPengenalanLokal(nilaiPengenalanKandidat),
            rangkaian_lengkap: nilaiPengenalanKandidat.rangkaianLengkap,
          } as any),
          skor_keselarasan_total: buildSlotAlignmentAudit({
            contract: slotContractRanked,
            contractEval: gateEvalRanked,
          }).total,
        } as KandidatItem,
      });
    }
  }

  // Gelombang 11: untuk slot utama tier adalah gerbang keras urutan,
  // bukan sekadar penalti skor — kandidat demo dipakai tidak boleh
  // mengalahkan full detail hanya karena skor generiknya tinggi.
  // Jendela berulang dari event yang sama didedupe (skor terbaik).
  const dedupeKandidat = new Map<string, (typeof scored)[number]>();
  for (const x of scored) {
    const kunci = `${x.item.video_id}:${Number(x.item.sumber_mulai).toFixed(2)}:${(x.item as any).unit || ''}`;
    const lama = dedupeKandidat.get(kunci);
    if (!lama || x.score > lama.score) dedupeKandidat.set(kunci, x);
  }
  const scoredUnik = Array.from(dedupeKandidat.values());
  scoredUnik.sort(
    (a, b) =>
      Number(!(b.item as any).bentrok_adegan) - Number(!(a.item as any).bentrok_adegan) ||
      (slotPengenalanKandidat ? b.tier - a.tier || b.subRank - a.subRank : 0) ||
      rankKataKunciKandidat(b.item.kata_kunci_status) -
        rankKataKunciKandidat(a.item.kata_kunci_status) ||
      b.score - a.score
  );
  const semua_kandidat = scoredUnik.slice(0, 24).map((x) => x.item);

  // MMR Top-5 Curated Selection for Swap Modal (exclude unusable/empty moments when clean alternatives exist)
  const layakScored = scoredUnik.filter((x) => !(x.item as any).is_unusable && !(x.item as any).scene_forbidden);
  const bebasScored = layakScored.filter((x) => !(x.item as any).bentrok_adegan);
  const cleanScored = (bebasScored.length ? bebasScored : layakScored).filter((x) => x.score > -200);
  let altSource = cleanScored.length > 0 ? cleanScored : layakScored.length > 0 ? layakScored : scoredUnik;
  if (slotPengenalanKandidat && altSource.length > 0) {
    // Alternatif utama hanya dari tier terbaik yang tersedia bebas.
    const tierAltTerbaik = Math.max(...altSource.map((x) => x.tier));
    if (tierAltTerbaik > 0) {
      const subAltTerbaik = Math.max(
        ...altSource.filter((x) => x.tier === tierAltTerbaik).map((x) => x.subRank)
      );
      altSource = altSource.filter(
        (x) => x.tier === tierAltTerbaik && x.subRank === subAltTerbaik
      );
    }
  }
  if (kataKunciUtamaKandidat?.kekuatan === 'keras' && altSource.length > 0) {
    // Alternatif curated hanya pembukti bila ada yang bebas.
    const pembuktiAlt = altSource.filter(
      (x) => x.item.kata_kunci_status === 'terbukti'
    );
    if (pembuktiAlt.length > 0) altSource = pembuktiAlt;
  }
  const targetAlt = Math.min(5, altSource.length);
  const remaining = [...altSource];
  const alternatif: KandidatItem[] = [];

  while (alternatif.length < targetAlt && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const relNorm =
        cand.score / 100 +
        (slotPengenalanKandidat ? cand.tier * 10 : 0) +
        rankKataKunciKandidat(cand.item.kata_kunci_status) * 3;
      let maxSim = 0;
      for (const picked of alternatif) {
        let sim = 0;
        if (picked.video_id === cand.item.video_id) {
          sim += 0.45;
          const dt = Math.abs(picked.sumber_mulai - cand.item.sumber_mulai);
          if (dt < 1.2) sim += 0.45;
          else if (dt < 2.5) sim += 0.25;
        }
        if (picked.jenis_bidikan === cand.item.jenis_bidikan) sim += 0.15;
        if (sim > maxSim) maxSim = sim;
      }
      const mmr = 0.72 * relNorm - 0.28 * maxSim;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    if (chosen) {
      alternatif.push(chosen.item);
    }
  }

  return { alternatif, semua_kandidat };
}

export function generateLocalKandidat(rencana: Rencana, slotIdx: number): KandidatItem[] {
  return generateLocalKandidatRanked(rencana, slotIdx).semua_kandidat;
}

export async function classifyLocalSmartFile(params: {
  file: File;
  relPath: string;
  forcedBucket?: ForcedFootageBucket | null;
  videoOnly?: boolean;
  existingShas: Set<string>;
  existingVoNames: string[];
}): Promise<SmartClassifiedItem> {
  const { file, relPath, forcedBucket, videoOnly, existingShas } = params;
  const lower = file.name.toLowerCase();
  const isVideo = /\.(mp4|mov|m4v|webm)$/i.test(lower) || file.type.startsWith('video/');
  const isAudio = /\.(mp3|wav|m4a|aac|ogg)$/i.test(lower) || file.type.startsWith('audio/');
  const isScript = /\.(txt|srt)$/i.test(lower);

  const sha = await computeBlobSha256(file);
  const isDuplicate = existingShas.has(sha);

  let detectedBucket: SmartClassifiedItem['detected_bucket'] = 'ignore';
  let mediaKind: SmartClassifiedItem['media_kind'] = 'unsupported';
  let mediaRole: MediaRole | undefined;
  const reasons: string[] = [];

  if (isVideo) {
    mediaKind = 'video';
    if (forcedBucket) {
      detectedBucket = forcedBucket === 'hybrid' ? 'demo' : forcedBucket;
      mediaRole = forcedBucket;
      reasons.push(`Bucket ditetapkan pengguna (${forcedBucket})`);
    } else if (/detail|close|macro|tekstur|pack|kemasan|unbox|broll|tile|keramik|ubin|granit|marmer|motif|permukaan|finishing|serat|bahan|jahitan/.test(lower)) {
      detectedBucket = 'detail';
      mediaRole = 'detail';
      reasons.push('Nama file mengandung kata kunci detail produk / tekstur');
    } else if (/demo|pakai|cara|test|coba|review|before|after|aplikasi/.test(lower)) {
      detectedBucket = 'demo';
      mediaRole = 'demo';
      reasons.push('Nama file mengandung kata kunci demo pemakaian');
    } else {
      detectedBucket = 'demo';
      mediaRole = 'hybrid';
      reasons.push('Video diklasifikasikan otomatis sebagai klip demo/hybrid');
    }
  } else if (isAudio && !videoOnly) {
    mediaKind = 'audio';
    if (/bgm|music|musik|backsound|instrumental|lofi|beat/.test(lower)) {
      detectedBucket = 'bgm';
      reasons.push('Terdeteksi sebagai musik latar (BGM)');
    } else {
      detectedBucket = 'vo';
      reasons.push('Terdeteksi sebagai rekaman Voice Over');
    }
  } else if (isScript && !videoOnly) {
    mediaKind = 'script';
    detectedBucket = 'script';
    reasons.push('File teks/subtitle (.txt/.srt)');
  }

  return {
    item_id: `smart_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    original_name: file.name,
    relative_path: relPath || file.name,
    media_kind: mediaKind,
    detected_bucket: detectedBucket,
    media_role: mediaRole,
    forced_bucket: forcedBucket || null,
    confidence: mediaKind === 'unsupported' ? 0 : 0.85,
    needs_review: false,
    reasons,
    durasi: null,
    size_bytes: file.size,
    sha256: sha,
    duplicate_of: isDuplicate ? file.name : null,
    preview_thumb_ready: isVideo,
    preview_audio_ready: isAudio,
  };
}
