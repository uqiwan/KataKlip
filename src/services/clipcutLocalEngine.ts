/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { formatConsistentScriptTitle, cleanConceptTitle, buildDownloadVideoStem, buildProjectZipFilename } from '../../shared/scriptNaming';
import {
  adaptCtaForPlatform,
  buatMarkdownRingkasanBatch,
  buatMarkdownUploadItem,
  buatPaketCaptionUpload,
  labelPlatform,
  type MinimalRencanaForExport,
} from '../../shared/clipcutExportMeta';
import {
  assignCameraMotionToSlots,
  computeSlotColorContinuityAdjustments,
} from '../../shared/clipcutCameraMotion';
import type {
  AlignSrtResponse,
  AssetBucket,
  AssetStatus,
  AutoPairPreview,
  BestMomentSegment,
  BgmMood,
  BrandKitSettings,
  CampaignConfig,
  CampaignDetailResponse,
  CampaignSummary,
  ClipcutSourceOrigin,
  CustomEditPreset,
  DirectoryListResponse,
  EditStylePreset,
  EmotionMood,
  ExportPackageMetadata,
  FootageMode,
  ForcedFootageBucket,
  GagaswaraBatchImportPayload,
  GagaswaraBatchImportResponse,
  GagaswaraToClipCutPayload,
  GagaswaraToClipCutResponse,
  KandidatItem,
  MediaRole,
  MultiPlatformExportResult,
  NarrativeGenre,
  OutputNamingFormat,
  PlatformTarget,
  PresetRecommendation,
  ProjectTemplate,
  ProjectWithVideosItem,
  ProjectsWithVideosResponse,
  QueueJob,
  QueueMode,
  QueueState,
  RecentClipCutVideoItem,
  RelatedOldClipItem,
  RelatedOldClipsResponse,
  Rencana,
  RencanaResponse,
  RenderQualityPreset,
  SessionState,
  SmartClassifiedItem,
  SmartCommitDecision,
  SmartCommitResult,
  SmartImportJobSummary,
  StudioSettingsInfo,
  TransitionHint,
  ValidasiResult,
  VideoUnitStatus,
  VideoUnitSummary,
  VisualContrastRole,
} from '../types/clipcut';
import { androidBackground } from '../utils/androidBackground';
import {
  analyzeAudioSpeechIntervals,
  type AudioSpeechAnalysis,
  computeBestMomentsFromEvents,
  computeBlobSha256,
  detectLocalBgmBeatsFromBlob,
  extractAdaptiveTimestampedContactSheet,
  extractMultiSegmentVideoInsights,
  extractVideoFrameAtTime,
  extractVideoFrameBase64List,
  probeAudioDuration,
  probeVideoFile,
  renderLocalPackageCoverImage,
} from '../utils/clipcutLocalMedia';
import {
  AUDIO_ANALYSIS_MODELS,
  CANDIDATE_MODELS,
  VISION_DIRECTOR_MODELS,
  cleanSingleKey,
  extractTextFromGeminiParts,
  isGeminiInvalidKeyError,
  isGeminiQuotaError,
  safeHeaderValue,
} from '../utils/apiKeys';
import {
  buildUnifiedContractPromptGuidance,
  buildUnifiedLocalVisionPrompt,
  computeAlignedSlotClipOffset,
  CURRENT_EDITORIAL_VISION_VERSION,
  evaluateVisualMomentUsability,
  normalizeActivityTemporalPhase,
  normalizeEmptyMomentType,
  normalizeUnboxingStage,
  resolvePreferredUnitFocus,
  type VisualRequirementContract,
} from '../../shared/clipcutEditorialBrain';
import { resolveDirectApiKeys } from './directVoiceOverService';
import { recordSwapLearning } from './swapLearningStore';
import {
  bolehPenyesuaianDirekturLokal,
  buildLocalAutoPairPreview,
  buildLocalRencanaForVideo,
  classifyBgmMoodLocal,
  classifyLocalSmartFile,
  extractBrandProperTokens,
  formatScriptCode,
  generateLocalKandidatRanked,
  merekDisebutLokal,
  metaKeadaanLokal,
  nilaiPengenalanLokal,
  parseSrtCues,
  recordLocalManualSwapFeedback,
  kandidatBebasAntiUlangLokal,
  repairLocalRencanaQC,
  slugAman,
  tandaiPeranSlotLokal,
  statusKataKunciDariMetadataLokal,
  tegakkanAntiUlangRencanaLokal,
  terapkanKataKunciLokal,
  terapkanPengenalanProdukLokal,
  summarizeLocalCampaign,
  validateLocalRencana,
} from '../utils/clipcutLocalPlanner';
import {
  inspectLocalRenderedBlobQuality,
  renderClipcutVideoLocally,
  repairLocalImpactedSlotsForPostQc,
} from '../utils/clipcutLocalRenderer';
import { buildEditingTelemetry } from '../utils/clipcutProEditorRules';
import { inferRecommendedFootageMode } from '../utils/clipcutAdapter';
import { recomputeSlotTimings } from '../utils/clipcutTimelineHelpers';
import {
  auditAndAutoFixLocalRencana,
  realignCuesToSpeechIntervals,
} from '../utils/clipcutQualityAudit';
import {
  buildAudioEnergyAlignedSrt,
  buildFallbackSrtWithSegmentMapFromScript,
  formatSrtTimestampClient,
} from '../utils/srtClientFallback';
import {
  checkLocalStorageHeadroom,
  clearAllLocalClipcutData,
  defaultLocalBrandKit,
  deleteLocalCampaign,
  deleteLocalLedgerEntry,
  deleteLocalMediaBlob,
  deleteLocalRencanaRecord,
  deleteLocalVideo,
  getCachedObjectUrlByMediaKey,
  getLocalCampaign,
  getLocalLedgerEntry,
  getLocalMediaBlob,
  getLocalMetaState,
  getLocalQueueState,
  getLocalRencanaRecord,
  getLocalVideoById,
  getLocalVideoByProyekKey,
  getProyekKeyAliases,
  getProyekMediaBinding,
  hydrateMediaObjectUrl,
  listLocalCampaigns,
  listLocalLedgerByCampaign,
  listLocalMediaSizes,
  listLocalVideosByCampaign,
  recoverInterruptedLocalQueueState,
  registerVirtualZipDownload,
  saveLocalCampaign,
  saveLocalLedgerEntry,
  saveLocalMediaBlob,
  saveLocalMetaState,
  saveLocalQueueState,
  saveLocalRencanaRecord,
  saveLocalVideo,
  entryPerluVisionLokal,
  hashInputRencanaLokal,
  LOCAL_VISION_FIELD_VERSION,
  petakanFieldKeadaanVisionLokal,
  petakanFieldVisionSmartLokal,
  rencanaLokalPerluDibangunUlang,
  setProyekMediaBinding,
  setVideoCoverThumbKey,
  type LocalLedgerRecord,
  type LocalRencanaRecord,
  type LocalVideoRecord,
  type LocalVisualEvent,
} from './clipcutLocalDb';

/**
 * Addendum prompt vision lokal (Gelombang 11): kemasan plastik pakaian
 * berlabel dan box elektronik yang masih utuh adalah "terbungkus",
 * bukan detail/dipakai — momen inilah yang wajib jadi awal reveal.
 */
const ADDENDUM_PROMPT_VISION_LOKAL = `
CATATAN LOKAL WAJIB (keadaan_produk per klip DAN per sub_event):
- Pakaian/celana terlipat di dalam kemasan plastik bening/transparan yang masih utuh tersegel, dengan teks merek BESAR terbaca pada plastik (mis. tulisan merek memenuhi bungkus) dan/atau hangtag merek, tangan memegang kemasan utuh itu baru mau dibuka = keadaan_produk "terbungkus", unboxing_stage "sealed_package", is_packaging_hero true, is_unboxing_reveal true, is_product_in_use false, human_presence "hands_or_fingers_only" bila hanya tangan, visible_parts memuat "kemasan plastik", "hangtag", "tangan" sesuai yang terlihat, merek_terbaca persis teks besar pada plastik. Ini shot reveal utama: jangan labeli sebagai nametag/merek_ditunjukkan, dikeluarkan, detail_bahan, atau dipakai_model selama produk masih di dalam plastik utuh.
- Box/dus elektronik (mis. kotak HP/gadget/accessories) yang masih utuh/tertutup dengan merek pada box = keadaan_produk "terbungkus", unboxing_stage "sealed_package", is_packaging_hero true.
- Tangan mulai membuka plastik/box itu = "baru_dibuka" (unboxing_stage "opening_process"); produk dikeluarkan dari plastik/box = "dikeluarkan" (unboxing_stage "product_reveal"); label/nametag/hangtag pada produk yang sudah keluar kemasan didekatkan sampai terbaca = "merek_ditunjukkan".
- Produk yang sudah dipakai/dikenakan model = "dipakai_model", is_product_in_use true, meskipun mereknya terbaca; jangan labeli kemasan utuh sebagai detail_bahan/dipakai_model.
- Isi merek_terbaca persis dari teks pada kemasan/box bila terbaca, warna_dominan_produk dan varian_label dari yang terlihat pada event itu saja. Setiap sub_event wajib membawa unboxing_stage, is_unboxing_reveal, is_product_in_use, human_presence, dan visible_parts untuk event tersebut.
- label_bukti_visual (Gelombang 13) per klip DAN per sub_event: array id snake_case HANYA bukti yang benar-benar terlihat pada klip/event itu, mis. "detail_bahan" (tangan meraba/tekstur kain jarak dekat), "detail_jahitan" (jahitan/stitching jarak dekat), "detail_tekstur", "kemasan_utuh_bermerek" (kemasan utuh + teks merek terbaca), "kemasan_ditunjukkan", "unboxing_dibuka", "model_kaki_jenjang" (model memakai celana, kaki penuh terlihat), "model_memakai_celana", "karet_pinggang", "kantong_ditunjukkan", "resleting_ditunjukkan", "kancing_ditunjukkan", "tali_serut", "pilihan_warna", "gestur_keranjang", "warna_<warna>" mis. "warna_navy". Kosongkan [] bila tidak ada bukti spesifik; jangan menebak dari nama produk/brief; close-up/model/kain saja tidak cukup; label klip tidak boleh diwariskan ke sub_event yang tidak memperlihatkannya.`;

type QueueListener = (state: QueueState) => void;
const queueListeners = new Set<QueueListener>();

interface LocalSmartBatchSession {
  summary: SmartImportJobSummary;
  files: Map<
    string,
    {
      file: File;
      thumbKey?: string;
      mediaKey?: string;
      visual_summary?: string;
      shot_type?: string;
      visible_text_ocr?: string[];
      brand_visibility_score?: number;
      is_packaging_hero?: boolean;
      is_scroll_stopper?: boolean;
      scroll_stop_reason?: string;
      brand_focus_box?: { x: number; y: number; w: number; h: number } | null;
      visual_dhash?: string;
      avg_luma?: number;
      visual_events?: LocalVisualEvent[];
      best_moments?: BestMomentSegment[];
      ai_vision_done?: boolean;
      vision_local_version?: number;
      keadaan_produk?: string;
      keadaan_produk_keyakinan?: number;
      merek_terbaca?: string;
      warna_dominan_produk?: string;
      varian_label?: string;
      human_presence?: string;
      visible_parts?: string[];
      unboxing_stage?: string;
      is_unboxing_reveal?: boolean;
      is_product_in_use?: boolean;
      label_bukti_visual?: string[];
    }
  >;
}
const smartBatchSessions = new Map<string, LocalSmartBatchSession>();
const analisisProgressMap = new Map<string, { active: boolean; step: string; pct: number }>();

let isQueueWorkerActive = false;

const lazyThumbQueue: Array<() => Promise<void>> = [];
let lazyThumbRunning = false;

function enqueueLazyThumbTask(task: () => Promise<void>): void {
  lazyThumbQueue.push(task);
  if (lazyThumbRunning) return;
  lazyThumbRunning = true;
  void (async () => {
    try {
      while (lazyThumbQueue.length > 0) {
        const batch = lazyThumbQueue.splice(0, 2);
        await new Promise((r) => setTimeout(r, 30));
        await Promise.all(batch.map((fn) => fn().catch(() => {})));
      }
    } finally {
      lazyThumbRunning = false;
    }
  })();
}

function isLocalEntryConsumed(e: LocalLedgerRecord): boolean {
  return e.status === 'consumed' || Number(e.usage_render_count || 0) >= 1;
}

async function detachLocalEntryFromDraftVideo(
  campaignId: string,
  entry: LocalLedgerRecord
): Promise<void> {
  if (!entry.assigned_video_id) return;
  const v = await getLocalVideoById(entry.assigned_video_id);
  if (!v || v.campaign_id !== campaignId || v.has_output) return;
  if (entry.bucket === 'vo') {
    if (v.vo_entry_id === entry.id || v.vo_file === entry.filename) {
      v.vo_entry_id = null;
      v.vo_file = null;
      v.vo_durasi = null;
      v.has_vo = false;
    }
  } else if (entry.bucket === 'detail') {
    v.detail_entry_ids = (v.detail_entry_ids || []).filter((id) => id !== entry.id);
    v.detail_files = (v.detail_files || []).filter((f) => f !== entry.filename);
    v.has_detail = v.detail_entry_ids.length > 0;
  } else if (entry.bucket === 'demo') {
    v.demo_entry_ids = (v.demo_entry_ids || []).filter((id) => id !== entry.id);
    v.demo_files = (v.demo_files || []).filter((f) => f !== entry.filename);
    v.has_demo = v.demo_entry_ids.length > 0;
  } else if (entry.bucket === 'umum') {
    v.umum_entry_ids = (v.umum_entry_ids || []).filter((id) => id !== entry.id);
    v.umum_files = (v.umum_files || []).filter((f) => f !== entry.filename);
  }
  const remCount =
    (v.detail_entry_ids?.length || 0) +
    (v.demo_entry_ids?.length || 0) +
    (v.umum_entry_ids?.length || 0);
  if (remCount === 0 && v.status !== 'selesai') {
    v.status = 'menunggu_bahan';
  }
  v.updated_at = nowIso();
  await saveLocalVideo(v);
  await deleteLocalRencanaRecord(v.proyek_key).catch(() => {});
}

async function reconcileLocalOrphanedAssets(
  campaignId: string,
  ledger: LocalLedgerRecord[],
  videos: LocalVideoRecord[]
): Promise<boolean> {
  let dirty = false;
  const videoById = new Map(videos.map((v) => [v.id, v]));
  const renderedEntryToVideo = new Map<string, LocalVideoRecord>();
  for (const v of videos) {
    if (v.has_output || v.status === 'selesai') {
      const ids = [
        v.vo_entry_id,
        ...(v.detail_entry_ids || []),
        ...(v.demo_entry_ids || []),
        ...(v.umum_entry_ids || []),
      ].filter((id): id is string => Boolean(id));
      for (const id of ids) {
        if (!renderedEntryToVideo.has(id)) renderedEntryToVideo.set(id, v);
      }
    }
  }

  const qState = await getLocalQueueState().catch(() => null);
  const activeVideoIds = new Set(
    (qState?.jobs || [])
      .filter((j) => j.campaign_id === campaignId && (j.status === 'queued' || j.status === 'running'))
      .map((j) => j.video_id)
  );

  for (const e of ledger) {
    const renderedVid = renderedEntryToVideo.get(e.id);
    if (renderedVid && e.status !== 'consumed' && !renderedVid.shared_entry_ids?.includes(e.id)) {
      e.status = 'consumed';
      e.usage_render_count = Math.max(1, Number(e.usage_render_count || 0));
      e.last_rendered_video_id = renderedVid.id;
      e.consumed_at = e.consumed_at || renderedVid.rendered_at || nowIso();
      await saveLocalLedgerEntry(e);
      dirty = true;
      continue;
    }

    if (e.status !== 'reserved' || isLocalEntryConsumed(e)) continue;
    const assignedVid = e.assigned_video_id ? videoById.get(e.assigned_video_id) : undefined;
    const stillReferenced = assignedVid
      ? assignedVid.vo_entry_id === e.id ||
        (assignedVid.detail_entry_ids || []).includes(e.id) ||
        (assignedVid.demo_entry_ids || []).includes(e.id) ||
        (assignedVid.umum_entry_ids || []).includes(e.id)
      : false;
    const isActivelyQueued = e.assigned_video_id ? activeVideoIds.has(e.assigned_video_id) : false;

    if (!assignedVid || (!stillReferenced && !isActivelyQueued)) {
      e.status = 'available';
      e.assigned_video_id = null;
      e.reserved_at = null;
      await saveLocalLedgerEntry(e);
      dirty = true;
    }
  }
  return dirty;
}

async function blobToBase64Raw(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      resolve(s.includes(',') ? s.split(',')[1] : s);
    };
    reader.onerror = () => reject(reader.error || new Error('Gagal membaca blob lokal.'));
    reader.readAsDataURL(blob);
  });
}

function computeWordSimilarity(a: string, b: string): number {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);
  const wa = new Set(norm(a));
  const wb = new Set(norm(b));
  if (wa.size === 0 || wb.size === 0) return 0;
  let inter = 0;
  wa.forEach((w) => {
    if (wb.has(w)) inter++;
  });
  const union = wa.size + wb.size - inter;
  return union > 0 ? Number((inter / union).toFixed(2)) : 0;
}

const localEmbeddingCache = new Map<string, number[]>();

function cosineSimilarityVec(a?: number[] | null, b?: number[] | null): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? Math.max(0, Math.min(1, dot / denom)) : 0;
}

async function runConcurrentTasks<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, idx: number) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let nextIdx = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (nextIdx < items.length) {
        const cur = nextIdx++;
        await worker(items[cur], cur);
      }
    })
  );
}

async function callGeminiDirectJson(params: {
  models: readonly string[];
  parts: Array<Record<string, any>>;
  timeoutMs?: number;
  thinkingLevel?: 'LOW' | 'MINIMAL';
  temperature?: number;
}): Promise<any> {
  const keys = resolveDirectApiKeys();
  if (!keys.length) {
    throw new Error('API Key Google AI Studio belum diatur.');
  }
  let lastErr: any;
  for (const rawKey of keys) {
    const cleanKey = cleanSingleKey(rawKey);
    const isOAuth = cleanKey.startsWith('ya29.');
    for (const model of params.models) {
      const endpoint = isOAuth
        ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
        : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (isOAuth) {
        headers['Authorization'] = `Bearer ${safeHeaderValue(cleanKey)}`;
      }

      const attemptRequest = async (withThinking: boolean) => {
        const ctrl = new AbortController();
        const timer = window.setTimeout(() => ctrl.abort(), params.timeoutMs || 45000);
        try {
          const isGemini4 = model.includes('4-') || model.startsWith('gemini-4');
          const isGemini3 = model.includes('3.') || model.includes('gemini-3');
          const isLatestAlias = model.endsWith('-latest');
          const genCfg: Record<string, any> = { responseMimeType: 'application/json' };
          if (!isGemini4 && typeof params.temperature === 'number') {
            genCfg.temperature = params.temperature;
          }
          if (withThinking && params.thinkingLevel && (isGemini4 || (isGemini3 && !isLatestAlias))) {
            genCfg.thinkingConfig = { thinkingLevel: params.thinkingLevel };
          }
          const res = await fetch(endpoint, {
            method: 'POST',
            headers,
            signal: ctrl.signal,
            body: JSON.stringify({
              contents: [{ parts: params.parts }],
              generationConfig: genCfg,
            }),
          });
          if (!res.ok) {
            const errJson = await res.json().catch(() => null);
            const msg = errJson?.error?.message || `HTTP ${res.status}`;
            const err: any = new Error(msg);
            err.status = res.status;
            throw err;
          }
          const json = await res.json();
          const rawText = extractTextFromGeminiParts(json?.candidates?.[0]?.content?.parts) || '{}';
          const cleaned = rawText
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/```$/i, '')
            .trim();
          return JSON.parse(cleaned);
        } finally {
          window.clearTimeout(timer);
        }
      };

      try {
        return await attemptRequest(Boolean(params.thinkingLevel));
      } catch (err: any) {
        const msgLow = String(err?.message || '').toLowerCase();
        if (
          params.thinkingLevel &&
          err?.status === 400 &&
          (msgLow.includes('thinking') || msgLow.includes('unknown name'))
        ) {
          try {
            return await attemptRequest(false);
          } catch (retryErr: any) {
            lastErr = retryErr;
            if (isGeminiInvalidKeyError(retryErr)) break;
            continue;
          }
        }
        lastErr = err;
        if (isGeminiInvalidKeyError(err)) break;
        if (isGeminiQuotaError(err)) continue;
      }
    }
  }
  throw lastErr || new Error('Gagal memanggil Gemini API.');
}

async function computeLocalEmbeddingsWithGemini(texts: string[]): Promise<number[][] | null> {
  const keys = resolveDirectApiKeys();
  if (!keys.length || texts.length === 0) return null;

  const normalized = texts.map((t) => String(t || '').trim().slice(0, 600) || 'klip produk');
  const results: Array<number[] | null> = normalized.map((t) => localEmbeddingCache.get(t) ?? null);
  const missingIndices: number[] = [];
  for (let i = 0; i < normalized.length; i++) {
    if (!results[i]) missingIndices.push(i);
  }
  if (missingIndices.length === 0) {
    return results as number[][];
  }

  for (let offset = 0; offset < missingIndices.length; offset += 48) {
    const batchIdx = missingIndices.slice(offset, offset + 48);
    let batchSuccess = false;
    for (const rawKey of keys) {
      const cleanKey = cleanSingleKey(rawKey);
      const isOAuth = cleanKey.startsWith('ya29.');
      const endpoint = isOAuth
        ? 'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents'
        : `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents?key=${encodeURIComponent(cleanKey)}`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (isOAuth) headers['Authorization'] = `Bearer ${safeHeaderValue(cleanKey)}`;

      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 14000);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          signal: ctrl.signal,
          body: JSON.stringify({
            requests: batchIdx.map((idx) => ({
              model: 'models/gemini-embedding-2',
              content: { parts: [{ text: normalized[idx] }] },
            })),
          }),
        });
        if (!res.ok) continue;
        const json = await res.json();
        const embeddings = Array.isArray(json?.embeddings) ? json.embeddings : [];
        if (embeddings.length === batchIdx.length) {
          for (let j = 0; j < batchIdx.length; j++) {
            const vals = Array.isArray(embeddings[j]?.values) ? embeddings[j].values : null;
            if (!vals || vals.length === 0) continue;
            const origIdx = batchIdx[j];
            results[origIdx] = vals;
            if (localEmbeddingCache.size >= 600) {
              const firstKey = localEmbeddingCache.keys().next().value;
              if (firstKey !== undefined) localEmbeddingCache.delete(firstKey);
            }
            localEmbeddingCache.set(normalized[origIdx], vals);
          }
          batchSuccess = true;
          break;
        }
      } catch {
        // graceful fallback
      } finally {
        window.clearTimeout(timer);
      }
    }
    if (!batchSuccess) return null;
  }

  return results.every((r) => Array.isArray(r) && r.length > 0) ? (results as number[][]) : null;
}

interface LocalStoryBeatRow {
  slot_idx: number;
  target_mood?: EmotionMood;
  target_energy?: number;
  visual_metaphor?: string;
  contrast_role?: VisualContrastRole;
  transition_hint?: TransitionHint;
  visual_contract?: VisualRequirementContract;
}

const localStoryBeatCache = new Map<
  string,
  { genre: NarrativeGenre | null; beats: LocalStoryBeatRow[]; source: 'segments' | 'cues' }
>();

const VALID_STORY_MOODS = new Set<EmotionMood>([
  'hangat', 'tegang', 'intim', 'energik', 'antusias', 'penasaran', 'reflektif', 'triumphant', 'netral',
]);
const VALID_STORY_CONTRAST = new Set<VisualContrastRole>([
  'setup', 'escalation', 'reversal', 'climax_payoff', 'resolution',
]);
const VALID_STORY_TRANSITIONS = new Set<TransitionHint>([
  'hard_cut', 'j_cut', 'l_cut', 'beat_drop',
]);
const VALID_STORY_GENRES = new Set<NarrativeGenre>([
  'affiliate_persuasion', 'creator_storytelling', 'education_explainer', 'cinematic_vlog',
]);

async function generateLocalStoryBeatSheetWithGemini(params: {
  cues: Array<{ text: string; start?: number; end?: number }>;
  segments: Array<{ segment_name?: string; spoken_dialogue?: string; visual_direction?: string }>;
  productName?: string | null;
  productCategory?: string | null;
  angle?: string | null;
}): Promise<{ genre: NarrativeGenre | null; beats: LocalStoryBeatRow[]; source: 'segments' | 'cues' }> {
  const { cues, segments, productName, productCategory, angle } = params;
  const source: 'segments' | 'cues' = segments.length > 0 ? 'segments' : 'cues';
  const outline =
    source === 'segments'
      ? segments.slice(0, 16).map((s, idx) => ({
          slot_idx: idx,
          peran: String(s.segment_name || '').slice(0, 40),
          narasi: String(s.spoken_dialogue || '').slice(0, 160),
          arahan: String(s.visual_direction || '').slice(0, 100),
        }))
      : cues.slice(0, 16).map((c, idx) => ({
          slot_idx: idx,
          peran: idx === 0 ? 'hook' : idx === cues.length - 1 ? 'cta' : 'body',
          narasi: String(c.text || '').slice(0, 160),
          arahan: '',
        }));

  if (resolveDirectApiKeys().length === 0 || outline.length === 0) {
    return { genre: null, beats: [], source };
  }

  const cacheKey = `${productName || ''}|${productCategory || ''}|${angle || ''}|${source}|${JSON.stringify(outline)}`;
  const cached = localStoryBeatCache.get(cacheKey);
  if (cached) return cached;

  try {
    const prompt =
      `Kamu adalah Sutradara Film & Story Editor lintas-genre (Affiliate, Storytelling, Edukasi, Vlog).\n` +
      `Produk/Topik: "${productName || 'konten'}" | Kategori: "${productCategory || 'umum'}" | Angle: "${angle || '-'}".\n` +
      `Daftar segmen narasi:\n${JSON.stringify(outline)}\n\n` +
      `Kembalikan JSON valid berisi:\n` +
      `{\n` +
      `  "genre": "affiliate_persuasion" | "creator_storytelling" | "education_explainer" | "cinematic_vlog",\n` +
      `  "beats": [\n` +
      `    {\n` +
      `      "slot_idx": 0,\n` +
      `      "target_mood": "hangat" | "tegang" | "intim" | "energik" | "antusias" | "penasaran" | "reflektif" | "triumphant" | "netral",\n` +
      `      "target_energy": 8,\n` +
      `      "visual_metaphor": "terjemahan visual konkret 5-10 kata Bahasa Indonesia yang membuktikan makna kalimat ini",\n` +
      `      "contrast_role": "setup" | "escalation" | "reversal" | "climax_payoff" | "resolution",\n` +
      `      "transition_hint": "hard_cut" | "j_cut" | "l_cut" | "beat_drop",\n` +
      `      "visual_contract": { "pillar": "...", "strictness": "strict" | "flexible", "required_visual_proof": "...", "required_parts": [], "required_actions": [], "preferred_shot_scale": "close-up" | "medium" | "wide" | "action" | "any", "unboxing_stage_needed": "full_unboxing_sequence" | "opening_process" | "product_reveal" | "none", "require_brand_visible": false, "hook_scroll_stop_criteria": [], "forbidden_visuals": [] }\n` +
      `    }\n` +
      `  ]\n` +
      `}\n\n${buildUnifiedContractPromptGuidance()}`;

    const parsed = await callGeminiDirectJson({
      models: VISION_DIRECTOR_MODELS,
      parts: [{ text: prompt }],
      timeoutMs: 16000,
      thinkingLevel: 'LOW',
      temperature: 0.2,
    });

    const rawGenre = String(parsed?.genre || '').trim() as NarrativeGenre;
    const genre: NarrativeGenre | null = VALID_STORY_GENRES.has(rawGenre) ? rawGenre : null;
    const beats: LocalStoryBeatRow[] = Array.isArray(parsed?.beats)
      ? parsed.beats
          .map((row: any): LocalStoryBeatRow | null => {
            const slot_idx = Number(row?.slot_idx);
            if (!Number.isFinite(slot_idx) || slot_idx < 0) return null;
            const mood = String(row?.target_mood || '').trim() as EmotionMood;
            const contrast = String(row?.contrast_role || '').trim() as VisualContrastRole;
            const trans = String(row?.transition_hint || '').trim() as TransitionHint;
            const energy = Number(row?.target_energy);
            const metaphor = String(row?.visual_metaphor || '').trim().slice(0, 140);
            const rawVc = row?.visual_contract;
            const visual_contract: VisualRequirementContract | undefined =
              rawVc && typeof rawVc === 'object'
                ? {
                    pillar: String(rawVc.pillar || 'penjelasan_produk').trim(),
                    strictness: rawVc.strictness === 'strict' ? 'strict' : 'flexible',
                    ...(rawVc.required_visual_proof ? { required_visual_proof: String(rawVc.required_visual_proof).trim().slice(0, 120) } : {}),
                    ...(Array.isArray(rawVc.required_parts) ? { required_parts: rawVc.required_parts.map((x: unknown) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 5) } : {}),
                    ...(Array.isArray(rawVc.required_actions) ? { required_actions: rawVc.required_actions.map((x: unknown) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 4) } : {}),
                    ...(rawVc.preferred_shot_scale ? { preferred_shot_scale: String(rawVc.preferred_shot_scale).trim().toLowerCase() } : {}),
                    ...(rawVc.unboxing_stage_needed ? { unboxing_stage_needed: String(rawVc.unboxing_stage_needed).trim().toLowerCase() } : {}),
                    ...(typeof rawVc.require_brand_visible === 'boolean' ? { require_brand_visible: rawVc.require_brand_visible } : {}),
                    ...(Array.isArray(rawVc.hook_scroll_stop_criteria) ? { hook_scroll_stop_criteria: rawVc.hook_scroll_stop_criteria.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 3) } : {}),
                    ...(Array.isArray(rawVc.forbidden_visuals) ? { forbidden_visuals: rawVc.forbidden_visuals.map((x: unknown) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 4) } : {}),
                  }
                : undefined;
            return {
              slot_idx: Math.round(slot_idx),
              ...(VALID_STORY_MOODS.has(mood) ? { target_mood: mood } : {}),
              ...(Number.isFinite(energy) ? { target_energy: Math.max(1, Math.min(10, Math.round(energy))) } : {}),
              ...(metaphor ? { visual_metaphor: metaphor } : {}),
              ...(VALID_STORY_CONTRAST.has(contrast) ? { contrast_role: contrast } : {}),
              ...(VALID_STORY_TRANSITIONS.has(trans) ? { transition_hint: trans } : {}),
              ...(visual_contract ? { visual_contract } : {}),
            };
          })
          .filter((x: LocalStoryBeatRow | null): x is LocalStoryBeatRow => Boolean(x))
      : [];

    const out = { genre, beats, source };
    if (localStoryBeatCache.size >= 40) {
      const firstKey = localStoryBeatCache.keys().next().value;
      if (firstKey !== undefined) localStoryBeatCache.delete(firstKey);
    }
    localStoryBeatCache.set(cacheKey, out);
    return out;
  } catch {
    return { genre: null, beats: [], source };
  }
}

async function computeLocalSemanticMatrices(params: {
  cues: Array<{ text: string }>;
  segments: Array<{ spoken_dialogue?: string; visual_direction?: string; segment_name?: string }>;
  cueSegmentMap?: number[];
  sourceEntries: LocalLedgerRecord[];
  storyBeats?: LocalStoryBeatRow[];
  storyBeatsSource?: 'segments' | 'cues';
}): Promise<{
  cueSim: number[][] | null;
  segSim: number[][] | null;
  cueSimByKey: Array<Record<string, number>> | null;
  segSimByKey: Array<Record<string, number>> | null;
}> {
  const { cues, segments, sourceEntries, storyBeats = [], storyBeatsSource = 'segments', cueSegmentMap = [] } = params;
  if (resolveDirectApiKeys().length === 0 || sourceEntries.length === 0) {
    return { cueSim: null, segSim: null, cueSimByKey: null, segSimByKey: null };
  }

  const targetKeys: string[] = [];
  const targetTexts: string[] = [];
  const clipLevelIndices: number[] = [];

  for (const e of sourceEntries) {
    const rawEvents = Array.isArray(e.visual_events) ? e.visual_events : [];
    const usableEventTexts: string[] = [];
    const usableEventIndices: number[] = [];
    rawEvents.forEach((ev, evIdx) => {
      if (usableEventIndices.length >= 6) return;
      if (!evaluateVisualMomentUsability({ ...ev, bucket: e.bucket }).usable) return;
      const evText = [
        ev.event_label,
        ...(ev.visible_parts || []),
        ...(ev.visible_actions || []),
        ...(ev.visible_objects || []),
        ...(ev.visual_tags || []),
        ...(ev.visible_text_ocr || []),
        ev.content_category,
        ev.shot_type,
        e.media_role,
      ]
        .filter(Boolean)
        .join(' | ');
      if (evText.trim()) {
        usableEventIndices.push(evIdx);
        usableEventTexts.push(evText);
      }
    });

    const clipSummary = [
      e.filename,
      e.media_role,
      e.visual_summary,
      usableEventTexts.slice(0, 3).join('; '),
      (e.visible_text_ocr || []).join(' '),
    ]
      .filter(Boolean)
      .join(' | ');

    clipLevelIndices.push(targetTexts.length);
    targetKeys.push(`${e.id}::clip`);
    targetTexts.push(clipSummary);

    for (let k = 0; k < usableEventIndices.length; k++) {
      targetKeys.push(`${e.id}::ev:${usableEventIndices[k]}`);
      targetTexts.push(usableEventTexts[k]);
    }
  }

  const storyByIdx = new Map<number, LocalStoryBeatRow>(storyBeats.map((b) => [b.slot_idx, b]));
  // Panduan visual tahap 4 harus ikut ke query embedding per cue SRT,
  // bukan hanya per segmen, agar keselarasan tidak hilang di jalur lokal.
  const resolveCueSegment = (idx: number) => {
    if (segments.length === 0) return undefined;
    let segIdx: number;
    // Cue map basi (panjang beda) diabaikan, bukan diinterpolasi.
    if (cueSegmentMap.length === cues.length && cueSegmentMap[idx] != null) {
      segIdx = Number(cueSegmentMap[idx]);
    } else {
      segIdx = Math.floor((idx / Math.max(1, cues.length)) * segments.length);
    }
    return segments[Math.max(0, Math.min(segments.length - 1, segIdx))];
  };
  const cueTexts = cues.slice(0, 36).map((c, idx) => {
    const sb = storyBeatsSource === 'cues' ? storyByIdx.get(idx) : undefined;
    const vc = sb?.visual_contract;
    const seg = resolveCueSegment(idx);
    return [
      vc?.required_visual_proof,
      ...(vc?.required_parts || []),
      ...(vc?.required_actions || []),
      seg?.visual_direction,
      seg?.segment_name,
      sb?.visual_metaphor,
      c.text,
      sb?.target_mood,
    ]
      .filter(Boolean)
      .join(' | ');
  });
  const segTexts = segments
    .slice(0, 16)
    .map((s, idx) => {
      const sb = storyBeatsSource === 'segments' ? storyByIdx.get(idx) : undefined;
      const vc = sb?.visual_contract;
      return [
        vc?.required_visual_proof,
        ...(vc?.required_parts || []),
        ...(vc?.required_actions || []),
        s.visual_direction,
        sb?.visual_metaphor,
        s.spoken_dialogue,
        sb?.target_mood,
      ]
        .filter(Boolean)
        .join(' | ');
    });
  const combined = [...targetTexts, ...cueTexts, ...segTexts];
  if (combined.length > 180) {
    return { cueSim: null, segSim: null, cueSimByKey: null, segSimByKey: null };
  }

  const vecs = await computeLocalEmbeddingsWithGemini(combined);
  if (!vecs) return { cueSim: null, segSim: null, cueSimByKey: null, segSimByKey: null };

  const targetVecs = vecs.slice(0, targetTexts.length);
  const cueVecs = vecs.slice(targetTexts.length, targetTexts.length + cueTexts.length);
  const segVecs = vecs.slice(targetTexts.length + cueTexts.length);

  const buildRowMap = (qVec: number[]): Record<string, number> => {
    const row: Record<string, number> = {};
    for (let j = 0; j < targetVecs.length; j++) {
      row[targetKeys[j]] = cosineSimilarityVec(qVec, targetVecs[j]);
    }
    return row;
  };

  const cueSim =
    cueVecs.length > 0
      ? cueVecs.map((cv) => clipLevelIndices.map((idx) => cosineSimilarityVec(cv, targetVecs[idx])))
      : null;
  const segSim =
    segVecs.length > 0
      ? segVecs.map((gv) => clipLevelIndices.map((idx) => cosineSimilarityVec(gv, targetVecs[idx])))
      : null;
  const cueSimByKey = cueVecs.length > 0 ? cueVecs.map(buildRowMap) : null;
  const segSimByKey = segVecs.length > 0 ? segVecs.map(buildRowMap) : null;

  return { cueSim, segSim, cueSimByKey, segSimByKey };
}

function normalizeFocusBox(rawBox: any): { x: number; y: number; w: number; h: number } | null {
  if (!rawBox || typeof rawBox !== 'object') return null;
  const rx = Number(rawBox.x);
  const ry = Number(rawBox.y);
  const rw = Number(rawBox.w);
  const rh = Number(rawBox.h);
  if (!Number.isFinite(rw) || !Number.isFinite(rh) || rw <= 0.04 || rh <= 0.04) return null;
  const x = Math.max(0.01, Math.min(0.92, Number.isFinite(rx) ? rx : 0.1));
  const y = Math.max(0.01, Math.min(0.92, Number.isFinite(ry) ? ry : 0.1));
  const w = Math.max(0.06, Math.min(1 - x, rw));
  const h = Math.max(0.06, Math.min(1 - y, rh));
  return {
    x: Number(x.toFixed(3)),
    y: Number(y.toFixed(3)),
    w: Number(w.toFixed(3)),
    h: Number(h.toFixed(3)),
  };
}

let browserProxyEncodeTail: Promise<void> = Promise.resolve();

async function createBrowserTemporalProxyBlob(blob: Blob, durSec: number): Promise<Blob | null> {
  const prev = browserProxyEncodeTail;
  let release!: () => void;
  browserProxyEncodeTail = new Promise<void>((res) => {
    release = res;
  });
  await prev;
  try {
    return await createBrowserTemporalProxyBlobInner(blob, durSec);
  } finally {
    release();
  }
}

async function createBrowserTemporalProxyBlobInner(blob: Blob, durSec: number): Promise<Blob | null> {
  if (
    typeof document === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof URL === 'undefined' ||
    durSec <= 0.5 ||
    durSec > 90
  ) {
    return null;
  }
  const mimeCandidates = [
    'video/webm;codecs=vp8',
    'video/webm;codecs=vp9',
    'video/webm',
    'video/mp4',
  ];
  const chosenMime = mimeCandidates.find((m) => {
    try {
      return MediaRecorder.isTypeSupported(m);
    } catch {
      return false;
    }
  });
  if (!chosenMime) return null;

  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('proxy_meta_timeout')), 6000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error('proxy_meta_err'));
      };
    });

    const vw = video.videoWidth || 360;
    const vh = video.videoHeight || 640;
    const scale = Math.min(1, 360 / Math.max(1, Math.min(vw, vh)));
    const cw = Math.max(120, Math.round((vw * scale) / 2) * 2);
    const ch = Math.max(120, Math.round((vh * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const stream = canvas.captureStream(8);
    const recorder = new MediaRecorder(stream, {
      mimeType: chosenMime,
      videoBitsPerSecond: 380_000,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const rate = durSec > 35 ? 2.0 : 1.5;
    video.playbackRate = rate;

    const donePromise = new Promise<Blob | null>((resolve) => {
      const maxWaitMs = Math.min(30_000, Math.round((durSec / rate) * 1000) + 4500);
      const timer = setTimeout(() => {
        try {
          if (recorder.state === 'recording') recorder.stop();
        } catch {
          // ignore
        }
      }, maxWaitMs);
      recorder.onstop = () => {
        clearTimeout(timer);
        const out = new Blob(chunks, { type: chosenMime.split(';')[0] });
        resolve(out.size > 4096 && out.size <= 11_500_000 ? out : null);
      };
    });

    let rafId = 0;
    const drawFrame = () => {
      if (video.paused || video.ended) return;
      ctx.drawImage(video, 0, 0, cw, ch);
      rafId = requestAnimationFrame(drawFrame);
    };

    recorder.start(400);
    await video.play();
    drawFrame();

    video.onended = () => {
      cancelAnimationFrame(rafId);
      try {
        if (recorder.state === 'recording') recorder.stop();
      } catch {
        // ignore
      }
    };

    const outBlob = await donePromise;
    cancelAnimationFrame(rafId);
    canvas.width = 0;
    canvas.height = 0;
    return outBlob;
  } catch {
    return null;
  } finally {
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore
    }
    URL.revokeObjectURL(url);
  }
}

async function analyzeLedgerEntryWithGeminiVision(params: {
  entry: LocalLedgerRecord;
  blob: Blob;
  productName?: string | null;
  briefContext?: string | null;
  durationHint?: number | null;
}): Promise<Partial<LocalLedgerRecord>> {
  const { entry, blob, productName, briefContext, durationHint } = params;
  const patch: Partial<LocalLedgerRecord> = {};
  const dur = Number(durationHint ?? entry.durasi ?? 4);
  let localEvents = entry.visual_events || [];

  if (localEvents.length === 0) {
    try {
      const subInsights = await extractMultiSegmentVideoInsights(blob, dur);
      if (subInsights.length > 0) {
        localEvents = subInsights;
        patch.visual_events = subInsights;
        patch.best_moments = computeBestMomentsFromEvents(subInsights, dur);
        const lumaVals = subInsights
          .map((ev) => ev.avg_luma)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (lumaVals.length > 0) {
          patch.avg_luma = Number((lumaVals.reduce((a, b) => a + b, 0) / lumaVals.length).toFixed(3));
        }
        const warmthVals = subInsights
          .map((ev) => ev.warmth_score)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (warmthVals.length > 0) {
          patch.warmth_score = Number((warmthVals.reduce((a, b) => a + b, 0) / warmthVals.length).toFixed(3));
        }
        const histEv = subInsights.find((ev) => Array.isArray(ev.luma_histogram) && ev.luma_histogram.length > 0);
        if (histEv?.luma_histogram) patch.luma_histogram = histEv.luma_histogram;
        const mcEv = subInsights.find((ev) => Array.isArray(ev.motion_curve) && ev.motion_curve.length > 0);
        if (mcEv?.motion_curve) patch.motion_curve = mcEv.motion_curve;
        patch.visual_summary = subInsights
          .slice(0, 3)
          .map((ev) => ev.event_label)
          .filter(Boolean)
          .join(' · ');
        const ocrTokens = Array.from(
          new Set(subInsights.flatMap((ev) => ev.visible_text_ocr || []).filter(Boolean))
        ).slice(0, 12);
        if (ocrTokens.length > 0) patch.visible_text_ocr = ocrTokens;
        if (subInsights.some((ev) => ev.is_packaging_hero)) patch.is_packaging_hero = true;
        if (subInsights.some((ev) => ev.is_scroll_stopper)) {
          patch.is_scroll_stopper = true;
          const stopEv = subInsights.find((ev) => ev.is_scroll_stopper && ev.scroll_stop_reason);
          if (stopEv?.scroll_stop_reason) patch.scroll_stop_reason = stopEv.scroll_stop_reason;
        }
        const focusEv = subInsights.find((ev) => ev.brand_focus_box);
        if (focusEv?.brand_focus_box) patch.brand_focus_box = focusEv.brand_focus_box;
        const maxBrandVis = subInsights.reduce(
          (acc, ev) => Math.max(acc, Number(ev.brand_visibility_score || 0)),
          0
        );
        if (maxBrandVis > 0) patch.brand_visibility_score = maxBrandVis;
        const sharpnessVals = subInsights
          .map((ev) => ev.sharpness_score)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (sharpnessVals.length > 0) {
          patch.sharpness_score = Number(
            (sharpnessVals.reduce((a, b) => a + b, 0) / sharpnessVals.length).toFixed(3)
          );
        }
        const freezeVals = subInsights
          .map((ev) => ev.freeze_ratio)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (freezeVals.length > 0) {
          patch.freeze_ratio = Number(
            (freezeVals.reduce((a, b) => a + b, 0) / freezeVals.length).toFixed(3)
          );
        }
        const macroVals = subInsights
          .map((ev) => ev.macro_detail_quality)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (macroVals.length > 0) {
          patch.macro_detail_quality = Number(Math.max(...macroVals).toFixed(3));
        }
        if (subInsights.every((ev) => !evaluateVisualMomentUsability({ ...ev, bucket: entry.bucket, manual_usable_override: entry.manual_usable_override }).usable)) {
          patch.usable = false;
          patch.unusable_reason = 'Seluruh segmen gelap, blur, atau kosong tanpa produk';
        }
      }
    } catch {
      // ignore local fallback failure
    }
  }

  if (resolveDirectApiKeys().length === 0) {
    return patch;
  }

  try {
    const parts: Array<Record<string, any>> = [];
    let usedNativeVideo = false;
    let contactSheet: Awaited<ReturnType<typeof extractAdaptiveTimestampedContactSheet>> = null;

    // Native Temporal Video pass on MacBook/Web when connected to Gemini API (<=45s & <=11.5MB)
    const videoMime =
      blob.type && blob.type.startsWith('video/')
        ? blob.type.split(';')[0]
        : /\.mov$/i.test(entry.filename)
          ? 'video/quicktime'
          : /\.webm$/i.test(entry.filename)
            ? 'video/webm'
            : 'video/mp4';
    if (dur <= 45 && blob.size > 4096 && blob.size <= 11_500_000) {
      try {
        const videoB64 = await blobToBase64Raw(blob);
        if (videoB64 && videoB64.length > 100) {
          parts.push({ inlineData: { mimeType: videoMime, data: videoB64 } });
          usedNativeVideo = true;
        }
      } catch {
        usedNativeVideo = false;
      }
    } else if (dur <= 90 && blob.size > 4096) {
      // Lightweight 360p WebM temporal proxy for large/long clips in browser
      try {
        const proxyBlob = await createBrowserTemporalProxyBlob(blob, dur);
        if (proxyBlob) {
          const proxyB64 = await blobToBase64Raw(proxyBlob);
          if (proxyB64 && proxyB64.length > 100) {
            parts.push({ inlineData: { mimeType: proxyBlob.type || 'video/webm', data: proxyB64 } });
            usedNativeVideo = true;
          }
        }
      } catch {
        usedNativeVideo = false;
      }
    }

    if (!usedNativeVideo) {
      contactSheet = await extractAdaptiveTimestampedContactSheet(
        blob,
        dur,
        dur >= 20 ? 20 : dur >= 14 ? 14 : dur >= 6 ? 10 : 6
      );
      if (contactSheet?.imageBase64) {
        parts.push({ inlineData: { mimeType: 'image/jpeg', data: contactSheet.imageBase64 } });
      } else {
        const sampleFracs = dur >= 2.8 ? [0.12, 0.36, 0.62, 0.86] : [0.18, 0.5, 0.82];
        const frames = await extractVideoFrameBase64List(blob, dur, sampleFracs);
        if (frames.length === 0) return patch;
        for (const b64 of frames) {
          parts.push({ inlineData: { mimeType: 'image/jpeg', data: b64 } });
        }
      }
    }

    parts.push({
      text: buildUnifiedLocalVisionPrompt({
        productName,
        filename: entry.filename,
        durationSec: dur,
        briefContext,
        tileMappingText: usedNativeVideo ? null : contactSheet?.tileMappingText || null,
      }) + ADDENDUM_PROMPT_VISION_LOKAL,
    });

    let parsed: any = null;
    try {
      parsed = await callGeminiDirectJson({
        models: VISION_DIRECTOR_MODELS,
        parts,
        timeoutMs: usedNativeVideo ? 45000 : 32000,
        thinkingLevel: 'LOW',
        temperature: 0.15,
      });
    } catch (nativeErr) {
      if (!usedNativeVideo) throw nativeErr;
      // Seamless fallback to adaptive contact sheet if browser codec/size rejected by API
      const fbSheet = await extractAdaptiveTimestampedContactSheet(
        blob,
        dur,
        dur >= 20 ? 20 : dur >= 14 ? 14 : dur >= 6 ? 10 : 6
      );
      const fbParts: Array<Record<string, any>> = [];
      if (fbSheet?.imageBase64) {
        fbParts.push({ inlineData: { mimeType: 'image/jpeg', data: fbSheet.imageBase64 } });
      } else {
        const frames = await extractVideoFrameBase64List(blob, dur, [0.12, 0.36, 0.62, 0.86]);
        if (frames.length === 0) return patch;
        for (const b64 of frames) fbParts.push({ inlineData: { mimeType: 'image/jpeg', data: b64 } });
      }
      fbParts.push({
        text: buildUnifiedLocalVisionPrompt({
          productName,
          filename: entry.filename,
          durationSec: dur,
          briefContext,
          tileMappingText: fbSheet?.tileMappingText || null,
        }) + ADDENDUM_PROMPT_VISION_LOKAL,
      });
      parsed = await callGeminiDirectJson({
        models: VISION_DIRECTOR_MODELS,
        parts: fbParts,
        timeoutMs: 32000,
        thinkingLevel: 'LOW',
        temperature: 0.15,
      });
    }

    const summaryTxt = String(parsed?.visual_summary || '').trim();
    const shotTxt = String(parsed?.shot_type || '').trim();
    if (summaryTxt) patch.visual_summary = summaryTxt.slice(0, 120);
    if (shotTxt) patch.shot_type = shotTxt;
    if (parsed?.human_presence) patch.human_presence = String(parsed.human_presence).trim();
    if (parsed?.emotion_mood) patch.emotion_mood = String(parsed.emotion_mood).trim();
    if (typeof parsed?.has_talking_head === 'boolean') patch.has_talking_head = parsed.has_talking_head;
    if (Array.isArray(parsed?.visual_tags)) {
      patch.visual_tags = parsed.visual_tags.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 8);
    }
    const isExplicitUserRole = entry.bucket === 'detail' || entry.bucket === 'demo';
    if (
      !isExplicitUserRole &&
      (parsed?.media_role === 'detail' || parsed?.media_role === 'demo' || parsed?.media_role === 'hybrid')
    ) {
      patch.media_role = parsed.media_role as MediaRole;
    } else if (isExplicitUserRole) {
      patch.media_role = entry.bucket as MediaRole;
    }
    if (typeof parsed?.is_scroll_stopper === 'boolean') {
      patch.is_scroll_stopper = parsed.is_scroll_stopper;
    }
    if (parsed?.scroll_stop_reason) {
      patch.scroll_stop_reason = String(parsed.scroll_stop_reason).trim().slice(0, 80);
    }
    if (typeof parsed?.has_product_visible === 'boolean') {
      patch.has_product_visible = parsed.has_product_visible;
    }
    if (typeof parsed?.has_meaningful_activity === 'boolean') {
      patch.has_meaningful_activity = parsed.has_meaningful_activity;
    }
    const topEmptyType = normalizeEmptyMomentType(parsed?.empty_moment_type);
    if (topEmptyType !== 'none') {
      patch.empty_moment_type = topEmptyType;
    }

    const ocrArr = Array.isArray(parsed?.visible_text_ocr)
      ? parsed.visible_text_ocr.map((x: unknown) => String(x || '').trim()).filter((x: string) => x.length >= 2).slice(0, 10)
      : [];
    if (ocrArr.length > 0) {
      patch.visible_text_ocr = Array.from(new Set([...ocrArr, ...(entry.visible_text_ocr || [])])).slice(0, 12);
    }
    if (parsed?.brand_visibility_score !== undefined) {
      const bScore = Number(parsed.brand_visibility_score);
      if (Number.isFinite(bScore)) {
        patch.brand_visibility_score = Math.max(0, Math.min(1, Number(bScore.toFixed(2))));
      }
    }
    if (typeof parsed?.is_packaging_hero === 'boolean') {
      // Hero false eksplisit tidak ditimpa skor merek.
      patch.is_packaging_hero = parsed.is_packaging_hero;
    } else if ((patch.brand_visibility_score ?? 0) >= 0.72) {
      patch.is_packaging_hero = true;
    }
    const topFocusBox = normalizeFocusBox(parsed?.brand_focus_box);
    if (topFocusBox) patch.brand_focus_box = topFocusBox;
    // Gelombang 11: field keadaan produk tingkat klip ikut tersimpan.
    Object.assign(patch, petakanFieldKeadaanVisionLokal(parsed));

    if (Array.isArray(parsed?.sub_events) && parsed.sub_events.length > 0) {
      const mergedSubEvents: LocalVisualEvent[] = parsed.sub_events.slice(0, 6).map((se: any, seIdx: number) => {
        const sf = Math.max(0, Math.min(0.95, Number(se?.start_frac) || seIdx * 0.2));
        const ef = Math.max(sf + 0.05, Math.min(1, Number(se?.end_frac) || (seIdx + 1) * 0.2));
        const polRaw = String(se?.polarity || 'neutral').toLowerCase();
        const polarity: LocalVisualEvent['polarity'] =
          polRaw === 'problem' || polRaw === 'process' || polRaw === 'payoff' ? polRaw : 'neutral';
        const fallbackPixel = localEvents[Math.min(seIdx, Math.max(0, localEvents.length - 1))];
        const evOcr = Array.isArray(se?.visible_text_ocr)
          ? se.visible_text_ocr.map((x: unknown) => String(x || '').trim()).filter((x: string) => x.length >= 2).slice(0, 8)
          : undefined;
        const evFocus = normalizeFocusBox(se?.brand_focus_box);
        const evBrandVis = Number(se?.brand_visibility_score);
        const evMacroQ = Number(se?.macro_detail_quality);
        const rawApexStart = Number(se?.apex_start_frac);
        const rawApexEnd = Number(se?.apex_end_frac);
        const apexStartFrac = Number.isFinite(rawApexStart)
          ? Math.max(sf, Math.min(ef - 0.04, rawApexStart))
          : fallbackPixel?.apex_start_frac;
        const apexEndFrac = Number.isFinite(rawApexEnd)
          ? Math.min(ef, Math.max((apexStartFrac ?? sf) + 0.05, rawApexEnd))
          : fallbackPixel?.apex_end_frac;
        const evEmptyType = normalizeEmptyMomentType(se?.empty_moment_type);
        const evActivityPhase = normalizeActivityTemporalPhase(se?.activity_phase);
        const evUnboxingStage = normalizeUnboxingStage(se?.unboxing_stage);
        const rawEv: LocalVisualEvent = {
          start_frac: Number(sf.toFixed(2)),
          end_frac: Number(ef.toFixed(2)),
          ...(apexStartFrac !== undefined ? { apex_start_frac: Number(apexStartFrac.toFixed(2)) } : {}),
          ...(apexEndFrac !== undefined ? { apex_end_frac: Number(apexEndFrac.toFixed(2)) } : {}),
          event_label: String(se?.event_label || summaryTxt || entry.filename).trim().slice(0, 100),
          shot_type: String(se?.shot_type || shotTxt || 'medium').trim(),
          polarity,
          motion_score: fallbackPixel?.motion_score ?? (se?.shot_type === 'action' ? 0.68 : 0.36),
          ...(fallbackPixel?.sharpness_score !== undefined ? { sharpness_score: fallbackPixel.sharpness_score } : {}),
          ...(fallbackPixel?.avg_luma !== undefined ? { avg_luma: fallbackPixel.avg_luma } : {}),
          ...(fallbackPixel?.warmth_score !== undefined ? { warmth_score: fallbackPixel.warmth_score } : {}),
          ...(Array.isArray(fallbackPixel?.luma_histogram) ? { luma_histogram: fallbackPixel.luma_histogram } : {}),
          ...(fallbackPixel?.is_black !== undefined ? { is_black: fallbackPixel.is_black } : {}),
          ...(fallbackPixel?.is_blurry !== undefined ? { is_blurry: fallbackPixel.is_blurry } : {}),
          ...(fallbackPixel?.is_frozen !== undefined ? { is_frozen: fallbackPixel.is_frozen } : {}),
          ...(fallbackPixel?.freeze_ratio !== undefined ? { freeze_ratio: fallbackPixel.freeze_ratio } : {}),
          ...(fallbackPixel?.dhash ? { dhash: fallbackPixel.dhash } : {}),
          ...(se?.content_category ? { content_category: String(se.content_category).trim() } : {}),
          ...(se?.human_presence ? { human_presence: String(se.human_presence).trim() } : {}),
          ...(se?.affiliate_pillar ? { affiliate_pillar: se.affiliate_pillar } : {}),
          ...(Array.isArray(se?.fit_roles) ? { fit_roles: se.fit_roles.map((r: unknown) => String(r).trim()).filter(Boolean).slice(0, 5) } : {}),
          ...(typeof se?.is_scroll_stopper === 'boolean' ? { is_scroll_stopper: se.is_scroll_stopper } : {}),
          ...(Number.isFinite(Number(se?.scroll_stop_score)) ? { scroll_stop_score: Math.max(0, Math.min(1, Number(se.scroll_stop_score))) } : {}),
          ...(Array.isArray(se?.visible_parts) ? { visible_parts: se.visible_parts.map((p: unknown) => String(p).trim().toLowerCase()).filter(Boolean).slice(0, 6) } : {}),
          ...(typeof se?.is_packaging_hero === 'boolean' ? { is_packaging_hero: se.is_packaging_hero } : {}),
          ...(typeof se?.is_unboxing_reveal === 'boolean' ? { is_unboxing_reveal: se.is_unboxing_reveal } : {}),
          ...(typeof se?.is_packing_hero === 'boolean' ? { is_packing_hero: se.is_packing_hero } : {}),
          ...(typeof se?.is_product_in_use === 'boolean' ? { is_product_in_use: se.is_product_in_use } : {}),
          ...(typeof se?.has_color_variants === 'boolean' ? { has_color_variants: se.has_color_variants } : {}),
          ...(evActivityPhase !== 'unknown' ? { activity_phase: evActivityPhase } : {}),
          ...(evUnboxingStage !== 'none' ? { unboxing_stage: evUnboxingStage } : {}),
          ...(Number.isFinite(evBrandVis) ? { brand_visibility_score: Math.max(0, Math.min(1, Number(evBrandVis.toFixed(2)))) } : {}),
          ...(Number.isFinite(evMacroQ) ? { macro_detail_quality: Math.max(0, Math.min(1, Number(evMacroQ.toFixed(2)))) } : {}),
          ...(evOcr?.length ? { visible_text_ocr: evOcr } : {}),
          ...(evFocus ? { brand_focus_box: evFocus } : {}),
          ...(Array.isArray(se?.visible_actions) ? { visible_actions: se.visible_actions.map((a: unknown) => String(a).trim()).filter(Boolean).slice(0, 5) } : {}),
          ...(Array.isArray(se?.visible_objects) ? { visible_objects: se.visible_objects.map((a: unknown) => String(a).trim()).filter(Boolean).slice(0, 6) } : {}),
          ...(Array.isArray(se?.visual_tags) ? { visual_tags: se.visual_tags.map((a: unknown) => String(a).trim()).filter(Boolean).slice(0, 6) } : {}),
          ...(Array.isArray(se?.anti_match_tags) ? { anti_match_tags: se.anti_match_tags.map((a: unknown) => String(a).trim()).filter(Boolean).slice(0, 4) } : {}),
          ...(typeof se?.has_product_visible === 'boolean' ? { has_product_visible: se.has_product_visible } : {}),
          ...(typeof se?.has_meaningful_activity === 'boolean' ? { has_meaningful_activity: se.has_meaningful_activity } : {}),
          ...(evEmptyType !== 'none' ? { empty_moment_type: evEmptyType } : {}),
          ...(typeof se?.usable === 'boolean' ? { usable: se.usable } : {}),
          // Gelombang 11: keadaan/merek/warna/varian per event tersimpan,
          // tidak lagi dibuang saat pemetaan sub_events.
          ...petakanFieldKeadaanVisionLokal(se),
          ...(se?.unusable_reason ? { unusable_reason: String(se.unusable_reason).trim().slice(0, 100) } : {}),
          ...(Number.isFinite(Number(se?.quality_score)) ? { quality_score: Math.max(1, Math.min(100, Math.round(Number(se.quality_score)))) } : {}),
        };
        const evVerdict = evaluateVisualMomentUsability({
          ...rawEv,
          bucket: entry.bucket,
          manual_usable_override: entry.manual_usable_override,
          macro_detail_quality: rawEv.macro_detail_quality ?? patch.macro_detail_quality ?? entry.macro_detail_quality,
          sharpness_score: rawEv.sharpness_score ?? patch.sharpness_score ?? entry.sharpness_score,
        });
        if (!evVerdict.usable) {
          rawEv.usable = false;
          rawEv.empty_moment_type = evVerdict.emptyType;
          rawEv.unusable_reason = evVerdict.reason || rawEv.unusable_reason;
        }
        return rawEv;
      });
      if (mergedSubEvents.length > 0) {
        patch.visual_events = mergedSubEvents;
        patch.best_moments = computeBestMomentsFromEvents(mergedSubEvents, dur);
        if (!patch.is_scroll_stopper && mergedSubEvents.some((e) => e.usable !== false && e.is_scroll_stopper)) {
          patch.is_scroll_stopper = true;
        }
        if (
          patch.is_packaging_hero !== false &&
          !patch.is_packaging_hero &&
          mergedSubEvents.some((e) => e.usable !== false && e.is_packaging_hero)
        ) {
          patch.is_packaging_hero = true;
        }
        if (!patch.brand_focus_box) {
          const evWithBox = mergedSubEvents.find((e) => e.usable !== false && e.brand_focus_box);
          if (evWithBox?.brand_focus_box) patch.brand_focus_box = evWithBox.brand_focus_box;
        }
      }
    }

    const clipVerdict = evaluateVisualMomentUsability({
      usable: typeof parsed?.usable === 'boolean' ? parsed.usable : entry.usable,
      manual_usable_override: entry.manual_usable_override,
      bucket: entry.bucket,
      empty_moment_type: patch.empty_moment_type ?? topEmptyType,
      has_product_visible: patch.has_product_visible,
      has_meaningful_activity: patch.has_meaningful_activity,
      is_frozen: patch.is_frozen ?? entry.is_frozen,
      freeze_ratio: patch.freeze_ratio ?? entry.freeze_ratio,
      sharpness_score: patch.sharpness_score ?? entry.sharpness_score,
      macro_detail_quality: patch.macro_detail_quality ?? entry.macro_detail_quality,
      avg_luma: patch.avg_luma ?? entry.avg_luma,
      is_packaging_hero: patch.is_packaging_hero,
      brand_visibility_score: patch.brand_visibility_score,
      visible_text_ocr: patch.visible_text_ocr,
      visual_summary: patch.visual_summary,
      unusable_reason: typeof parsed?.unusable_reason === 'string' ? parsed.unusable_reason : undefined,
    });
    const evsToCheck = patch.visual_events || localEvents;
    const allEvsBad =
      evsToCheck.length > 0 &&
      evsToCheck.every(
        (e) =>
          !evaluateVisualMomentUsability({
            ...e,
            bucket: entry.bucket,
            manual_usable_override: entry.manual_usable_override,
          }).usable
      );
    if (!clipVerdict.usable || allEvsBad) {
      patch.usable = false;
      patch.empty_moment_type = clipVerdict.emptyType !== 'none' ? clipVerdict.emptyType : 'empty_background';
      patch.unusable_reason =
        clipVerdict.reason ||
        String(parsed?.unusable_reason || 'Momen kosong/tanpa produk/tanpa aktivitas');
    } else {
      patch.usable = true;
    }

    // Vision gagal/kosong tidak distempel done permanen: tanpa hasil
    // nyata (ringkasan/sub_event/keadaan), entry tetap perlu vision
    // pada generate berikutnya.
    const adaHasilVision = Boolean(
      summaryTxt ||
        shotTxt ||
        (Array.isArray(parsed?.sub_events) && parsed.sub_events.length > 0) ||
        parsed?.keadaan_produk ||
        parsed?.product_state
    );
    if (adaHasilVision) {
      patch.ai_vision_done = true;
      patch.vision_schema_version = CURRENT_EDITORIAL_VISION_VERSION;
      patch.vision_local_version = LOCAL_VISION_FIELD_VERSION;
    } else {
      patch.ai_vision_done = false;
    }
  } catch {
    // Graceful fallback: keep local sub-event pixel/OCR metrics
  }
  return patch;
}

async function buildTimelineContactStripBase64(
  rencana: Rencana,
  entryById: Map<number, LocalLedgerRecord>
): Promise<{ base64: string; tileMappingText: string } | null> {
  if (typeof document === 'undefined' || !rencana.slot?.length) return null;
  const slots = rencana.slot.slice(0, 16);
  const cols = Math.min(4, Math.max(1, slots.length));
  const rows = Math.ceil(slots.length / cols);
  const tileW = 180;
  const tileH = 260;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = cols * tileW;
    canvas.height = rows * tileH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let drawn = 0;
    const mappings: string[] = [];
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const entry = entryById.get(Number(slot.video_id));
      const mediaKey = slot.video_path || entry?.media_key;
      if (!mediaKey) continue;
      const blob = await getLocalMediaBlob(mediaKey).catch(() => null);
      if (!blob) continue;
      const midT = Math.max(0.05, Number(slot.sumber_mulai || 0) + Number(slot.sumber_durasi || slot.durasi || 1.2) * 0.5);
      const thumbBlob = await extractVideoFrameAtTime(blob, midT).catch(() => null);
      if (!thumbBlob) continue;
      try {
        const bmp = await createImageBitmap(thumbBlob);
        const col = i % cols;
        const row = Math.floor(i / cols);
        const dx = col * tileW;
        const dy = row * tileH;
        ctx.drawImage(bmp, dx, dy, tileW, tileH);
        bmp.close?.();
        ctx.fillStyle = 'rgba(0,0,0,0.78)';
        ctx.fillRect(dx + 4, dy + 4, 62, 22);
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText(`#${i}`, dx + 10, dy + 20);
        mappings.push(`#${i} (${slot.segmen_nama || slot.peran_alur || 'adegan'}): "${String(slot.teks_asli || '').slice(0, 36)}"`);
        drawn++;
      } catch {
        // skip tile
      }
    }
    if (drawn === 0) {
      canvas.width = 0;
      canvas.height = 0;
      return null;
    }
    const url = canvas.toDataURL('image/jpeg', 0.78);
    canvas.width = 0;
    canvas.height = 0;
    const base64 = url.includes(',') ? url.split(',')[1] : '';
    if (!base64) return null;
    return {
      base64,
      tileMappingText: mappings.join('; '),
    };
  } catch {
    return null;
  }
}

async function buildAlternativesContactStripBase64(
  altsPerSlot: Array<{ slotIdx: number; cand: KandidatItem | null }>,
  entryById: Map<number, LocalLedgerRecord>
): Promise<{ base64: string; tileMappingText: string } | null> {
  const valid = altsPerSlot.filter((x): x is { slotIdx: number; cand: KandidatItem } => Boolean(x.cand)).slice(0, 12);
  if (typeof document === 'undefined' || valid.length === 0) return null;
  const cols = Math.min(4, valid.length);
  const rows = Math.ceil(valid.length / cols);
  const tileW = 160;
  const tileH = 220;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = cols * tileW;
    canvas.height = rows * tileH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let drawn = 0;
    const mappings: string[] = [];
    for (let i = 0; i < valid.length; i++) {
      const { slotIdx, cand } = valid[i];
      const entry = entryById.get(Number(cand.video_id));
      const mediaKey = cand.video_path || entry?.media_key;
      if (!mediaKey) continue;
      const blob = await getLocalMediaBlob(mediaKey).catch(() => null);
      if (!blob) continue;
      const midT = Math.max(0.05, Number(cand.sumber_mulai || 0) + Number(cand.sumber_durasi || 1.2) * 0.5);
      const thumbBlob = await extractVideoFrameAtTime(blob, midT).catch(() => null);
      if (!thumbBlob) continue;
      try {
        const bmp = await createImageBitmap(thumbBlob);
        const col = i % cols;
        const row = Math.floor(i / cols);
        const dx = col * tileW;
        const dy = row * tileH;
        ctx.drawImage(bmp, dx, dy, tileW, tileH);
        bmp.close?.();
        ctx.fillStyle = 'rgba(0,0,0,0.78)';
        ctx.fillRect(dx + 4, dy + 4, 118, 22);
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(`ALT #${slotIdx}:v${cand.video_id}`, dx + 8, dy + 19);
        mappings.push(`ALT slot #${slotIdx} -> video_id=${cand.video_id} @ ${Number(cand.sumber_mulai || 0).toFixed(1)}s`);
        drawn++;
      } catch {
        // skip
      }
    }
    if (drawn === 0) {
      canvas.width = 0;
      canvas.height = 0;
      return null;
    }
    const url = canvas.toDataURL('image/jpeg', 0.76);
    canvas.width = 0;
    canvas.height = 0;
    const base64 = url.includes(',') ? url.split(',')[1] : '';
    return base64 ? { base64, tileMappingText: mappings.join('; ') } : null;
  } catch {
    return null;
  }
}

async function runGeminiDirectorQAForRencana(params: {
  rencana: Rencana;
  campaign: CampaignConfig;
  sourceEntries: LocalLedgerRecord[];
}): Promise<void> {
  const { rencana, campaign, sourceEntries } = params;
  if (resolveDirectApiKeys().length === 0 || !rencana.slot || rencana.slot.length < 2) {
    return;
  }

  const entryById = new Map<number, LocalLedgerRecord>();
  const videoMap = new Map((rencana.video_sumber || []).map((v) => [Number(v.id), v] as const));
  for (const vs of rencana.video_sumber || []) {
    const match = sourceEntries.find((e) => e.media_key === vs.path || e.id === vs.path || e.filename === vs.file);
    if (match) entryById.set(Number(vs.id), match);
  }

  const candidateLookup = new Map<number, KandidatItem[]>();
  const timelineSummary = rencana.slot.map((slot, idx) => {
    const ranked = generateLocalKandidatRanked(rencana, idx, sourceEntries);
    const alts = ranked.alternatif.slice(0, 4);
    candidateLookup.set(idx, [...alts, ...ranked.semua_kandidat.slice(0, 8)]);
    const curEntry = entryById.get(Number(slot.video_id));
    return {
      slot_idx: idx,
      anchor: slot.anchor_type || 'PENDUKUNG',
      anchor_status: slot.anchor_status || 'fleksibel',
      peran: slot.segmen_nama || slot.peran_alur || 'body',
      emosi: slot.emotion_tone || 'netral',
      transition_in: slot.transition_in || 'hard_cut',
      narasi: String(slot.teks_asli || '').slice(0, 140),
      kata_kunci: (slot as any).kata_kunci_utama
        ? {
            teks: (slot as any).kata_kunci_utama.teks,
            kekuatan: (slot as any).kata_kunci_utama.kekuatan,
            status_bukti: (slot as any).kata_kunci_status || null,
            visual_wajib: (slot as any).kata_kunci_utama.visual_wajib,
          }
        : null,
      ...(slot.unmatched_visual_gap ? { unmatched_visual_gap: true, gap_hint: slot.gap_hint || null } : {}),
      visual_terpilih: {
        video_id: slot.video_id,
        file: slot.video_file,
        sumber_mulai: slot.sumber_mulai,
        deskripsi: slot.isi_utama || curEntry?.visual_summary || slot.video_file,
        has_product_visible: curEntry?.has_product_visible ?? true,
        has_meaningful_activity: curEntry?.has_meaningful_activity ?? true,
        empty_moment_type: curEntry?.empty_moment_type || 'none',
        is_scroll_stopper: Boolean(curEntry?.is_scroll_stopper),
        is_packaging_hero: Boolean(slot.is_packaging_hero || curEntry?.is_packaging_hero),
        brand_score: slot.brand_visibility_score ?? curEntry?.brand_visibility_score ?? 0,
        ocr: (slot.visible_text_ocr || curEntry?.visible_text_ocr || []).slice(0, 5),
      },
      alternatif: alts.map((c) => {
        const altEntry = entryById.get(Number(c.video_id));
        return {
          video_id: c.video_id,
          sumber_mulai: c.sumber_mulai,
          deskripsi: c.isi_utama || altEntry?.visual_summary || c.video_file,
          kategori: c.kategori_media || 'umum',
          is_scroll_stopper: Boolean(altEntry?.is_scroll_stopper),
          is_packaging_hero: Boolean((c as any).is_packaging_hero || altEntry?.is_packaging_hero),
          brand_score: (c as any).brand_visibility_score ?? altEntry?.brand_visibility_score ?? 0,
          ocr: ((c as any).visible_text_ocr || altEntry?.visible_text_ocr || []).slice(0, 5),
          kata_kunci_status: (c as any).kata_kunci_status || null,
        };
      }),
    };
  });

  try {
    const topAltsForStrip = (rencana.slot || []).map((slot, idx) => {
      const list = candidateLookup.get(idx) || [];
      const alt =
        list.find(
          (c) =>
            Number(c.video_id) !== Number(slot.video_id) ||
            Math.abs(Number(c.sumber_mulai || 0) - Number(slot.sumber_mulai || 0)) > 1.0
        ) || null;
      return { slotIdx: idx, cand: alt };
    });
    const [contactStrip, altStrip] = await Promise.all([
      buildTimelineContactStripBase64(rencana, entryById).catch(() => null),
      buildAlternativesContactStripBase64(topAltsForStrip, entryById).catch(() => null),
    ]);
    const parts: Array<Record<string, any>> = [];
    if (contactStrip?.base64) {
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: contactStrip.base64 } });
    }
    if (altStrip?.base64) {
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: altStrip.base64 } });
    }
    parts.push({
      text: `Kamu adalah Kepala Sutradara / Senior Video Editor Affiliate untuk produk "${campaign.nama_produk || campaign.title}".
Lakukan audit visual + editorial ketat terhadap timeline berikut${contactStrip ? ` (gambar ke-1 menampilkan frame aktual slot terpilih: ${contactStrip.tileMappingText})` : ''}${altStrip ? ` (gambar ke-2 menampilkan frame visual kandidat ALTERNATIF: ${altStrip.tileMappingText})` : ''}:
${JSON.stringify(timelineSummary)}

ATURAN WAJIB AUDIT FOUR CRITICAL VISUAL ANCHORS (STANDAR EDITOR PROFESIONAL):
1. ANTI-MOMEN KOSONG & EXIT-WINDDOWN (PRIORITAS #1): Periksa gambar & metadata tiap slot! Jika terlihat ruangan kosong, meja kosong, lantai, blur, transisi kosong, atau model meninggalkan frame / mau mematikan kamera, WAJIB GANTI dari daftar "alternatif" yang menampakkan produk atau aktivitas nyata!
2. ANCHOR HOOK (anchor="HOOK"): Visual WAJIB bersifat "scroll-stopper" (aksi menarik perhatian, gerakan mengejutkan, model masuk frame beraksi, atau momen paling kuat) dan selaras dengan hook pembuka. Jika visual_terpilih pasif padahal ada alternatif scroll-stopper, GANTI!
3. ANCHOR SOLUSI_PRODUK (anchor="SOLUSI_PRODUK"): Visual WAJIB menampilkan produk dalam kemasan, proses unboxing, pertama kali diperlihatkan, serta merek/label/identitas produk yang jelas.
4. ANCHOR DETAIL_PRODUK (anchor="DETAIL_PRODUK"): Visual WAJIB menampilkan close-up bagian penting produk (tekstur, jahitan, material, spesifikasi, fitur) — boleh dari footage detail maupun demo jika visualnya benar-benar mendukung informasi yang dibahas.
5. ANCHOR CTA (anchor="CTA"): Visual WAJIB menampilkan produk dalam kondisi terbaik (dipakai model, pemakaian paling menarik, siap dikemas, atau pilihan warna & ukuran yang tersedia).
6. SLOT PENDUKUNG (anchor="PENDUKUNG"): Boleh lebih fleksibel selama relevan dan menjaga kesinambungan cerita. (Wajib isi "video_id" & "sumber_mulai" PERSIS dari daftar alternatif bila mengganti klip).
7. KATA KUNCI (kata_kunci.kekuatan="keras"): visual wajib membuktikan kata yang diucapkan (bahan→detail bahan, jahitan→detail jahitan, merek→kemasan utuh bermerek, kaki jenjang→model kaki terlihat). JANGAN ganti slot berstatus_bukti "terbukti" dengan alternatif kata_kunci_status bukan "terbukti".

Kembalikan JSON valid:
{"director_critique_score": 88, "adjustments": [{"slot_idx": 0, "video_id": 2, "sumber_mulai": 1.2, "transition_in": "hard_cut", "alasan": "Alasan singkat"}]}`,
    });

    const parsed = await callGeminiDirectJson({
      models: VISION_DIRECTOR_MODELS,
      timeoutMs: 28000,
      thinkingLevel: 'LOW',
      temperature: 0.15,
      parts,
    });

    const adjustments = Array.isArray(parsed?.adjustments) ? parsed.adjustments : [];
    let changed = false;
    for (const adj of adjustments.slice(0, 6)) {
      const sIdx = Number(adj?.slot_idx);
      if (!Number.isFinite(sIdx)) continue;
      const slot = rencana.slot[sIdx];
      if (!slot || slot.terkunci) continue;

      const rawTrans = String(adj?.transition_in || '').trim() as TransitionHint;
      if (sIdx > 0 && VALID_STORY_TRANSITIONS.has(rawTrans) && rawTrans !== slot.transition_in) {
        slot.transition_in = rawTrans;
        if (rawTrans === 'j_cut') {
          slot.j_cut_lead_sec = 0.2;
          slot.visual_lead_sec = 0.15;
          delete slot.l_cut_tail_sec;
        } else if (rawTrans === 'l_cut') {
          slot.l_cut_tail_sec = 0.2;
          delete slot.j_cut_lead_sec;
        } else {
          delete slot.j_cut_lead_sec;
          delete slot.l_cut_tail_sec;
        }
        changed = true;
      }

      const candVid = Number(adj?.video_id);
      const candStart = Number(adj?.sumber_mulai);
      if (!Number.isFinite(candVid) || !Number.isFinite(candStart)) continue;
      const validList = candidateLookup.get(sIdx) || [];
      const matchedCand = validList.find(
        (c) => Number(c.video_id) === candVid && Math.abs(Number(c.sumber_mulai) - candStart) <= 0.65
      );
      const src = videoMap.get(candVid);
      if (!matchedCand || !src) continue;

      const altEntry = entryById.get(candVid);
      if (altEntry && !evaluateVisualMomentUsability(altEntry).usable) continue;

      const srcDur = Math.max(0.5, Number(src.durasi || 4));
      const slotDur = Math.max(0.5, Number(slot.durasi || 2));
      const clipSpan = Math.min(srcDur, slotDur);
      const maxStart = Math.max(0, srcDur - clipSpan);
      const approxFrac = Math.max(0, Math.min(1, Number(matchedCand.sumber_mulai) / srcDur));
      const matchedEv = altEntry?.visual_events?.find(
        (ev) => approxFrac >= ev.start_frac - 0.12 && approxFrac <= ev.end_frac + 0.12
      );

      let alignedStart = Number(matchedCand.sumber_mulai);
      let alignedSyncOffset: number | undefined;
      if (matchedEv) {
        const unitStart = Math.max(0, matchedEv.start_frac * srcDur);
        const unitEnd = Math.min(srcDur, Math.max(unitStart + 0.6, matchedEv.end_frac * srcDur));
        const apexStart =
          typeof matchedEv.apex_start_frac === 'number'
            ? Math.max(unitStart, Math.min(unitEnd - 0.25, matchedEv.apex_start_frac * srcDur))
            : null;
        const apexEnd =
          typeof matchedEv.apex_end_frac === 'number'
            ? Math.min(unitEnd, Math.max((apexStart ?? unitStart) + 0.3, matchedEv.apex_end_frac * srcDur))
            : apexStart != null
              ? Math.min(unitEnd, apexStart + 0.9)
              : null;
        const vocalStressRel =
          typeof slot.vocal_stress_time === 'number' && Number.isFinite(slot.vocal_stress_time)
            ? Math.max(0.08, Math.min(slotDur - 0.08, slot.vocal_stress_time - Number(slot.mulai || 0)))
            : null;
        const resAligned = computeAlignedSlotClipOffset({
          unitStart,
          unitEnd,
          slotDuration: clipSpan,
          isOpeningHook: sIdx === 0 || slot.peran_alur === 'hook',
          prosodySyncEnabled: true,
          vocalStressRel,
          isActionPeak: Boolean(matchedEv.scene_peak || matchedEv.is_scroll_stopper || apexStart != null),
          apexStart,
          apexEnd,
          apexPeakT: apexStart != null && apexEnd != null ? (apexStart + apexEnd) * 0.5 : null,
          gerakAwal: matchedEv.motion_score ?? altEntry?.motion_score ?? null,
          preferActionOrDemo: src.role === 'demo',
        });
        alignedStart = resAligned.startOffset;
        alignedSyncOffset = resAligned.apexSyncOffsetMs;
      }

      const safeStart = Math.max(0, Math.min(maxStart, alignedStart));
      const safeDur = Math.max(0.5, Math.min(slotDur, Math.max(0.5, srcDur - safeStart)));
      const calonDirektur = {
        ...slot,
        video_id: src.id,
        sumber_mulai: Number(safeStart.toFixed(3)),
        sumber_durasi: Number(safeDur.toFixed(3)),
        unit: (matchedCand as any).unit ?? null,
        sceneKey: (matchedCand as any).sceneKey || null,
        rangkaian_lengkap: Boolean((matchedCand as any).rangkaian_lengkap),
        source_sha256: (matchedCand as any).source_sha256 || (altEntry as any)?.source_sha256 || (altEntry as any)?.sha256 || null,
        visual_dhash: (matchedCand as any).visual_dhash || matchedEv?.dhash || altEntry?.visual_dhash || null,
        event_mulai: (matchedCand as any).event_mulai ?? (matchedEv ? matchedEv.start_frac * srcDur : null),
        event_akhir: (matchedCand as any).event_akhir ?? (matchedEv ? matchedEv.end_frac * srcDur : null),
      };
      if (!kandidatBebasAntiUlangLokal(calonDirektur, sIdx, rencana.slot as any[])) continue;

      // Gelombang 11: Director QA tidak boleh menurunkan slot utama
      // (full unboxing detail -> demo produk mau dipakai) dan slot
      // lain tidak boleh mengambil full sequence sebelum utama penuh.
      {
        const peranSlot = tandaiPeranSlotLokal(rencana.slot as any[])[sIdx];
        const merekDisebut = merekDisebutLokal(
          slot.teks_asli,
          slot.arahan_visual,
          extractBrandProperTokens(campaign.nama_produk || campaign.title)
        );
        const entrySebelum = entryById.get(Number(slot.video_id));
        const srcSebelum = videoMap.get(Number(slot.video_id));
        const durSebelum = Math.max(0.5, Number(srcSebelum?.durasi || entrySebelum?.durasi || 6));
        const fracSebelum =
          (Number(slot.sumber_mulai || 0) + Number(slot.sumber_durasi || slot.durasi || 1) / 2) /
          durSebelum;
        const evSebelum = entrySebelum?.visual_events?.find(
          (ev) => fracSebelum >= ev.start_frac - 0.05 && fracSebelum <= ev.end_frac + 0.05
        );
        const nilaiSebelum = nilaiPengenalanLokal({
          entry: entrySebelum,
          ev: evSebelum,
          merekDisebut,
          panduanVisual: slot.arahan_visual || null,
          teksKlausa: slot.teks_asli || null,
        });
        const nilaiKandidat = nilaiPengenalanLokal({
          entry: altEntry,
          ev: matchedEv,
          merekDisebut,
          panduanVisual: slot.arahan_visual || null,
          teksKlausa: slot.teks_asli || null,
        });
        const utamaSlot = (rencana.slot as any[]).find(
          (sl) => sl?.pengenalan_peran === 'pengenalan_utama'
        );
        const statusKkSebelum = statusKataKunciDariMetadataLokal({
          teks: slot.teks_asli || '',
          panduan: slot.arahan_visual || null,
          segmen: slot.segmen_nama || slot.peran_alur || null,
          merek: merekDisebut,
          kategori: campaign.nama_produk || campaign.title,
          entry: entrySebelum,
          ev: evSebelum,
        });
        const statusKkKandidat = statusKataKunciDariMetadataLokal({
          teks: slot.teks_asli || '',
          panduan: slot.arahan_visual || null,
          segmen: slot.segmen_nama || slot.peran_alur || null,
          merek: merekDisebut,
          kategori: campaign.nama_produk || campaign.title,
          entry: altEntry,
          ev: matchedEv,
        });
        if (
          !bolehPenyesuaianDirekturLokal({
            peran: peranSlot,
            nilaiSebelum,
            nilaiKandidat,
            utamaTerpenuhi: Boolean(
              utamaSlot?.rangkaian_lengkap ||
                Number(utamaSlot?.pengenalan_tier || 0) >= 3
            ),
            kataKunciKekuatan:
              statusKkSebelum.utama?.kekuatan ||
              (slot as any).kata_kunci_utama?.kekuatan ||
              null,
            kataKunciStatusSebelum:
              statusKkSebelum.nilai.status || (slot as any).kata_kunci_status || null,
            kataKunciStatusKandidat:
              statusKkKandidat.nilai.status ||
              (matchedCand as any).kata_kunci_status ||
              null,
          })
        ) {
          continue;
        }
      }

      slot.video_id = src.id;
      slot.video_file = src.file;
      slot.video_path = src.path;
      slot.sumber_mulai = Number(safeStart.toFixed(3));
      slot.sumber_durasi = Number(safeDur.toFixed(3));
      slot.jenis_bidikan = matchedCand.jenis_bidikan || slot.jenis_bidikan;
      slot.kategori_media = matchedCand.kategori_media || slot.kategori_media;
      Object.assign(slot, {
        unit: calonDirektur.unit,
        sceneKey: calonDirektur.sceneKey,
        rangkaian_lengkap: calonDirektur.rangkaian_lengkap,
        source_sha256: calonDirektur.source_sha256 || undefined,
        visual_dhash: calonDirektur.visual_dhash,
        event_mulai: calonDirektur.event_mulai,
        event_akhir: calonDirektur.event_akhir,
        hold_with_prev: false,
        visual_hold_group_id: null,
      });
      slot.isi_utama = matchedCand.isi_utama || altEntry?.visual_summary || slot.isi_utama;
      slot.alasan = `QA Sutradara AI: ${String(adj?.alasan || matchedCand.alasan || src.file).slice(0, 90)}`;
      slot.catatan_bukti = slot.alasan;
      slot.skor_bukti_klaim = Math.max(Number(slot.skor_bukti_klaim || 70), 86);
      slot.status_bukti = 'kuat';
      if (slot.anchor_type && slot.anchor_type !== 'PENDUKUNG') {
        slot.anchor_status = 'valid';
      }
      delete slot.unmatched_visual_gap;
      delete slot.gap_hint;
      if (alignedSyncOffset != null) {
        slot.apex_sync_offset_ms = alignedSyncOffset;
        slot.apex_terdeteksi = true;
      }

      const focusInfo = resolvePreferredUnitFocus({
        brandFocusBox: matchedEv?.brand_focus_box || altEntry?.brand_focus_box || null,
      });
      slot.focus_x = focusInfo.focusX;
      slot.focus_y = focusInfo.focusY;
      if (focusInfo.effectiveRoiBox) {
        slot.roi_box = focusInfo.effectiveRoiBox;
        slot.brand_focus_box = focusInfo.effectiveRoiBox;
      } else {
        delete slot.roi_box;
        delete slot.brand_focus_box;
      }

      const metaQa = metaKeadaanLokal(altEntry, matchedEv);
      const ocrList = Array.isArray(metaQa.visible_text_ocr) ? metaQa.visible_text_ocr : [];
      const pkgHero = Boolean(metaQa.is_packaging_hero);
      const brandVis = Number(metaQa.brand_visibility_score ?? 0);
      if (ocrList.length > 0) slot.visible_text_ocr = ocrList;
      else delete (slot as any).visible_text_ocr;
      slot.is_packaging_hero = pkgHero;
      if ((matchedCand as any).kata_kunci_status !== undefined) {
        (slot as any).kata_kunci_status = (matchedCand as any).kata_kunci_status;
      }
      if ((matchedCand as any).label_bukti_visual) {
        (slot as any).label_bukti_visual = (matchedCand as any).label_bukti_visual;
      }
      if (brandVis > 0) slot.brand_visibility_score = brandVis;
      else delete (slot as any).brand_visibility_score;
      changed = true;
    }

    if (changed) {
      // Gelombang 11: sesudah Director QA, pass pengenalan + anti-ulang
      // dijalankan ulang agar metadata/flag reveal sesuai klip final
      // dan utama yang terlanjur turun di-upgrade kembali bila bisa.
      tegakkanAntiUlangRencanaLokal(rencana);
      const hintsQa = terapkanPengenalanProdukLokal({
        slots: rencana.slot,
        sourceEntries,
        videoSumber: (rencana.video_sumber || []).map((v) => ({
          id: Number(v.id),
          file: v.file,
          path: v.path,
          durasi: Number(v.durasi || 6),
          role: v.role || 'umum',
        })),
        namaProduk: campaign.nama_produk || campaign.title,
      });
      if (hintsQa.length > 0) {
        rencana.ringkasan = {
          ...(rencana.ringkasan || {}),
          missing_clip_hints: Array.from(
            new Set([
              ...((rencana.ringkasan?.missing_clip_hints as string[]) || []),
              ...hintsQa,
            ])
          ),
        };
      }
      rencana.slot.forEach((s, idx) => {
        s.kandidat_alternatif = generateLocalKandidatRanked(rencana, idx, sourceEntries).alternatif;
      });
      repairLocalRencanaQC(rencana);
      tegakkanAntiUlangRencanaLokal(rencana);
      // Repair/anti-ulang sesudah QA tidak boleh meninggalkan flag
      // reveal basi: segarkan metadata pengenalan sekali lagi.
      terapkanPengenalanProdukLokal({
        slots: rencana.slot,
        sourceEntries,
        videoSumber: (rencana.video_sumber || []).map((v) => ({
          id: Number(v.id),
          file: v.file,
          path: v.path,
          durasi: Number(v.durasi || 6),
          role: v.role || 'umum',
        })),
        namaProduk: campaign.nama_produk || campaign.title,
      });
      tegakkanAntiUlangRencanaLokal(rencana);
      // Kata kunci sesudah Director: status/flag jujur + tukar ke
      // pembukti bebas bila Director menurunkan bukti keras.
      const hintsKkQa = terapkanKataKunciLokal({
        slots: rencana.slot,
        sourceEntries,
        videoSumber: (rencana.video_sumber || []).map((v) => ({
          id: Number(v.id),
          file: v.file,
          path: v.path,
          durasi: Number(v.durasi || 6),
          role: v.role || 'umum',
        })),
        namaProduk: campaign.nama_produk || campaign.title,
        kategori: campaign.nama_produk || campaign.title,
      });
      tegakkanAntiUlangRencanaLokal(rencana);
      if (hintsKkQa.length > 0) {
        rencana.ringkasan = {
          ...(rencana.ringkasan || {}),
          missing_clip_hints: Array.from(
            new Set([
              ...((rencana.ringkasan?.missing_clip_hints as string[]) || []),
              ...hintsKkQa,
            ])
          ),
        };
      }
      rencana.slot.forEach((s, idx) => {
        s.kandidat_alternatif = generateLocalKandidatRanked(rencana, idx, sourceEntries).alternatif;
      });
    }
    rencana.ringkasan = rencana.ringkasan || {};
    (rencana.ringkasan as any).director_qa_done = true;
    const critScore = Number(parsed?.director_critique_score);
    if (Number.isFinite(critScore)) {
      (rencana.ringkasan as any).director_critique_score = Math.max(1, Math.min(100, Math.round(critScore)));
    }
  } catch {
    // Graceful fallback: keep deterministic planner output
  }
}

function emitQueueUpdate(state: QueueState) {
  queueListeners.forEach((cb) => {
    try {
      cb(state);
    } catch {
      // ignore listener error
    }
  });
}

let recoveredQueueOnce = false;

async function ensureRecoveredLocalQueueState(): Promise<QueueState> {
  if (!recoveredQueueOnce && !isQueueWorkerActive) {
    recoveredQueueOnce = true;
    return recoverInterruptedLocalQueueState();
  }
  return getLocalQueueState();
}

export function subscribeLocalQueue(listener: QueueListener): () => void {
  queueListeners.add(listener);
  void ensureRecoveredLocalQueueState().then((q) => listener(q));
  return () => {
    queueListeners.delete(listener);
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

async function resolveLocalRencanaRecord(proyekKey: string): Promise<LocalRencanaRecord | undefined> {
  const direct = await getLocalRencanaRecord(proyekKey);
  if (direct) return direct;
  const video = await getLocalVideoByProyekKey(proyekKey);
  if (!video) return undefined;
  return getLocalRencanaRecord(video.proyek_key);
}

function buildDefaultCampaignConfig(
  partial: Partial<CampaignConfig> & { title: string },
  order: number
): CampaignConfig {
  const now = nowIso();
  return {
    id: partial.id || makeId('camp'),
    title: partial.title,
    nama_produk: partial.nama_produk || partial.title,
    preset: partial.preset || 'ugc_natural',
    platform_target: partial.platform_target || 'tiktok',
    mode_bingkai: partial.mode_bingkai || 'crop',
    hook_text_default: partial.hook_text_default || '',
    hook_warna_tekanan: partial.hook_warna_tekanan || 'kuning',
    cta_text_default: partial.cta_text_default || 'Cek produknya di keranjang sekarang!',
    cta_jenis: partial.cta_jenis || 'keranjang',
    cta_alasan_default: partial.cta_alasan_default || '',
    variasi_strategi_cta: partial.variasi_strategi_cta ?? true,
    cta_gaya_visual: partial.cta_gaya_visual || 'floating_pill',
    cta_posisi: partial.cta_posisi || 'bawah',
    cta_warna_tema: partial.cta_warna_tema || 'coral_amber',
    cta_ikon: partial.cta_ikon || 'cart',
    cta_animasi: partial.cta_animasi || 'shimmer_pop',
    cta_sfx_preset: partial.cta_sfx_preset || 'whoosh_click',
    subtitle_aktif: partial.subtitle_aktif ?? false,
    pairing_policy:
      partial.pairing_policy === 'strict_unique' || partial.pairing_policy === 'share_pool'
        ? partial.pairing_policy
        : partial.larang_pakai_ulang_ketat
          ? 'strict_unique'
          : 'strict_unique',
    larang_pakai_ulang_ketat:
      partial.pairing_policy !== undefined
        ? partial.pairing_policy === 'strict_unique'
        : partial.larang_pakai_ulang_ketat ?? false,
    variasi_strategi_hook: partial.variasi_strategi_hook ?? true,
    hook_gaya_teks: partial.hook_gaya_teks || 'box_kontras',
    hook_animasi_mode: partial.hook_animasi_mode || 'instant_pop',
    progress_bar_aktif: partial.progress_bar_aktif ?? true,
    proof_callout_aktif: partial.proof_callout_aktif ?? false,
    ritme_editing: partial.ritme_editing || 'standar',
    bgm_aktif: partial.bgm_aktif ?? true,
    bgm_volume: partial.bgm_volume ?? 0.14,
    sfx_aktif: partial.sfx_aktif ?? false,
    trim_hening_vo: false,
    bisukan_audio_footage: partial.bisukan_audio_footage ?? true,
    subtitle_ukuran: partial.subtitle_ukuran || 'sedang',
    subtitle_posisi: partial.subtitle_posisi || 'standar',
    font_gaya: partial.font_gaya || 'tebal_modern',
    watermark_text: partial.watermark_text || '',
    watermark_posisi: partial.watermark_posisi || 'kanan_atas',
    gaya_edit: partial.gaya_edit || 'ugc_natural',
    profil_warna: partial.profil_warna || 'natural_crisp',
    transisi_gaya: partial.transisi_gaya || 'none',
    motion_preset: partial.motion_preset || 'dynamic',
    efek_vignette: partial.efek_vignette ?? false,
    vo_mastering: partial.vo_mastering ?? true,
    promo_badge_text: partial.promo_badge_text || '',
    variasi_anti_duplikat: partial.variasi_anti_duplikat ?? true,
    subtitle_highlight_bukti: partial.subtitle_highlight_bukti ?? true,
    seamless_loop: partial.seamless_loop ?? false,
    efek_layout_bukti: partial.efek_layout_bukti || 'normal',
    efek_spotlight_bukti: partial.efek_spotlight_bukti ?? false,
    footage_mode: partial.footage_mode || 'single_per_video',
    gagaswara_project_id: partial.gagaswara_project_id,
    ...(partial.product_id ? { product_id: partial.product_id } : {}),
    source_origin: partial.source_origin || 'manual',
    order,
    archived: false,
    created_at: now,
    updated_at: now,
  };
}

function base64ToBlob(base64: string, mime: string): Blob {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function hydrateVideoMediaUrls(video: LocalVideoRecord, ledger: LocalLedgerRecord[]) {
  const byId = new Map(ledger.map((l) => [l.id, l]));
  const binding = getProyekMediaBinding(video.proyek_key) || {
    sourceVideoKeys: {},
    thumbKeys: {},
  };

  if (video.vo_entry_id) {
    const vo = byId.get(video.vo_entry_id);
    if (vo?.media_key) {
      binding.voKey = vo.media_key;
      await hydrateMediaObjectUrl(vo.media_key);
    }
  }
  if (video.preview_media_key) {
    binding.previewKey = video.preview_media_key;
    await hydrateMediaObjectUrl(video.preview_media_key);
  }
  if (video.final_media_key) {
    binding.finalKey = video.final_media_key;
    await hydrateMediaObjectUrl(video.final_media_key);
  }
  if (Array.isArray(video.output_versions) && video.output_versions.length > 0) {
    binding.versionKeys = binding.versionKeys || {};
    for (const ver of video.output_versions) {
      if (ver.output_path) {
        binding.versionKeys[Number(ver.version)] = ver.output_path;
        await hydrateMediaObjectUrl(ver.output_path);
      }
    }
  }
  if (video.cover_media_key) {
    binding.coverKey = video.cover_media_key;
    await hydrateMediaObjectUrl(video.cover_media_key);
  }

  const footageIds = [
    ...(video.detail_entry_ids || []),
    ...(video.demo_entry_ids || []),
    ...(video.umum_entry_ids || []),
  ];

  let idx = 1;
  for (const eid of footageIds) {
    const entry = byId.get(eid);
    if (entry?.media_key) {
      binding.sourceVideoKeys[idx] = entry.media_key;
      binding.thumbKeys[`file:${entry.filename}`] = entry.media_key;
      await hydrateMediaObjectUrl(entry.media_key);
      if (entry.thumb_key) {
        binding.thumbKeys[`${idx}:cover`] = entry.thumb_key;
        setVideoCoverThumbKey(video.id, entry.thumb_key);
        await hydrateMediaObjectUrl(entry.thumb_key);
        if (!binding.coverKey) binding.coverKey = entry.thumb_key;
      }
      idx++;
    }
  }

  // Also hydrate rencana source video paths & match indicator summary
  const renRec = await getLocalRencanaRecord(video.proyek_key);
  if (renRec) {
    const skorAudit = renRec.validasi?.bukti_audit?.skor;
    if (typeof skorAudit === 'number' && Number.isFinite(skorAudit)) {
      video.kecocokan_skor = Math.round(skorAudit);
    }
    const hint =
      (Array.isArray(renRec.rencana?.ringkasan?.missing_clip_hints) &&
        renRec.rencana.ringkasan.missing_clip_hints[0]) ||
      renRec.validasi?.bukti_audit?.catatan?.[0] ||
      null;
    video.kecocokan_catatan = hint ? String(hint) : null;
  }
  if (renRec?.rencana?.video_sumber) {
    for (const vs of renRec.rencana.video_sumber) {
      if (vs.path) {
        binding.sourceVideoKeys[Number(vs.id)] = vs.path;
        await hydrateMediaObjectUrl(vs.path);
        const matchingLedger = ledger.find((l) => l.media_key === vs.path || l.id === vs.path);
        if (matchingLedger?.thumb_key) {
          binding.thumbKeys[`${vs.id}:cover`] = matchingLedger.thumb_key;
          await hydrateMediaObjectUrl(matchingLedger.thumb_key);
          if (!binding.coverKey) binding.coverKey = matchingLedger.thumb_key;
        }
      }
    }
  }

  setProyekMediaBinding(video.proyek_key, binding);
}

async function computeSummaryForCampaign(campaign: CampaignConfig): Promise<CampaignSummary> {
  const [ledger, videos] = await Promise.all([
    listLocalLedgerByCampaign(campaign.id),
    listLocalVideosByCampaign(campaign.id),
  ]);
  return summarizeLocalCampaign(campaign, ledger, videos);
}

async function ensureRencanaForLocalVideo(
  campaign: CampaignConfig,
  video: LocalVideoRecord,
  ledger: LocalLedgerRecord[],
  rerollOpts?: {
    seed: string;
    priorSignatures: Array<{
      slotIdx: number;
      videoId: number;
      sumberMulai: number;
      arahZoom?: 'in' | 'out';
    }>;
  } | null,
  mesinPerencanaDiminta?: 'lama' | 'baru' | null
): Promise<{ rencana: Rencana; validasi: ValidasiResult }> {
  const byId = new Map(ledger.map((l) => [l.id, l]));
  const voEntry = video.vo_entry_id ? byId.get(video.vo_entry_id) || null : null;
  let sourceEntries = [
    ...(video.detail_entry_ids || []),
    ...(video.demo_entry_ids || []),
    ...(video.umum_entry_ids || []),
  ]
    .map((id) => byId.get(id))
    .filter((e): e is LocalLedgerRecord => Boolean(e));
  // Gelombang 12: rencana lama hanya dipakai ulang bila versi DAN
  // hash input (footage+skrip/SRT+blueprint+versi vision) sama, dan
  // tidak ada footage yang masih perlu vision. Generate berulang
  // proyek sama sesudah footage/skrip berubah membangun ulang.
  const existingAwal = await getLocalRencanaRecord(video.proyek_key);
  const mesinTersimpan =
    (existingAwal?.rencana?.pengaturan as any)?.mesin_perencana ||
    (existingAwal?.rencana?.ringkasan as any)?.mesin_perencana;
  const mesinPerencana: 'lama' | 'baru' =
    mesinPerencanaDiminta === 'baru' || mesinPerencanaDiminta === 'lama'
      ? mesinPerencanaDiminta
      : mesinTersimpan === 'baru'
        ? 'baru'
        : 'lama';
  const mesinBaru = mesinPerencana === 'baru';
  const hashInputSaatIni = hashInputRencanaLokal({
    footage: sourceEntries as any[],
    scriptText: video.script_text || voEntry?.script_text || '',
    srtText: video.srt_text || voEntry?.srt_text || '',
    blueprint: (video.blueprint || voEntry?.blueprint || null) as any,
    namaProduk: campaign.nama_produk || campaign.title,
    versiVisionBersama: CURRENT_EDITORIAL_VISION_VERSION,
    mesinPerencana,
  });
  const adaPerluVision =
    resolveDirectApiKeys().length > 0 &&
    sourceEntries.some((e) =>
      entryPerluVisionLokal(e, CURRENT_EDITORIAL_VISION_VERSION)
    );
  const existing = existingAwal;
  if (
    existing?.rencana &&
    !rerollOpts &&
    !adaPerluVision &&
    !rencanaLokalPerluDibangunUlang(
      existing.rencana,
      CURRENT_EDITORIAL_VISION_VERSION,
      hashInputSaatIni
    )
  ) {
    await hydrateVideoMediaUrls(video, ledger);
    return {
      rencana: existing.rencana,
      validasi: existing.validasi || validateLocalRencana(existing.rencana),
    };
  }
  // Rencana lama tanpa stempel versi/hash (atau input berubah)
  // dibangun ulang di bawah, termasuk vision bila perlu, bukan
  // dikembalikan apa adanya.
  let voDuration = Number(voEntry?.durasi || 0);
  const voBlob = voEntry?.media_key ? await getLocalMediaBlob(voEntry.media_key).catch(() => null) : null;
  if (voBlob && voEntry && voDuration <= 0) {
    voDuration = await probeAudioDuration(voBlob);
    if (voDuration > 0) {
      voEntry.durasi = voDuration;
      await saveLocalLedgerEntry(voEntry);
    }
  }

  const srtStr = video.srt_text || voEntry?.srt_text || '';
  const parsedCuesForEmb = parseSrtCues(srtStr);
  const segsForEmb = video.blueprint?.segments || voEntry?.blueprint?.segments || [];
  const bgmEntries = ledger.filter((e) => e.bucket === 'bgm');
  const bgmFiles = bgmEntries.map((e) => e.filename);

  const hasGeminiKey = resolveDirectApiKeys().length > 0;
  // Reroll ikut vision bila field keadaan tertinggal (tidak lagi
  // dipaksa kosong), agar variasi baru memakai metadata terbaru.
  const needVision = hasGeminiKey
    ? sourceEntries.filter((e) =>
        entryPerluVisionLokal(e, CURRENT_EDITORIAL_VISION_VERSION)
      )
    : [];

  const defaultStoryBeatSheet: {
    genre: NarrativeGenre | null;
    beats: LocalStoryBeatRow[];
    source: 'segments' | 'cues';
  } = {
    genre: null,
    beats: [],
    source: segsForEmb.length > 0 ? 'segments' : 'cues',
  };

  // Run independent pre-render analyses concurrently (VO speech prosody + Vision AI + BGM beats + Narrative beat sheet)
  const [audioAnalysis, _, bgmBeats, storyBeatSheet] = await Promise.all([
    voBlob ? analyzeAudioSpeechIntervals(voBlob).catch(() => null) : Promise.resolve(null),
    needVision.length > 0
      ? (async () => {
          const briefCtx = [
            campaign.hook_text_default,
            ...(video.blueprint?.daftar_bukti || []).slice(0, 3),
            video.script_text ? video.script_text.slice(0, 160) : '',
          ]
            .filter(Boolean)
            .join(' | ');
          await runConcurrentTasks(needVision, 3, async (entry) => {
            try {
              const blob = entry.media_key ? await getLocalMediaBlob(entry.media_key) : null;
              if (!blob) return;
              const patch = await analyzeLedgerEntryWithGeminiVision({
                entry,
                blob,
                productName: campaign.nama_produk || campaign.title,
                briefContext: briefCtx || undefined,
                durationHint: entry.durasi,
              });
              if (Object.keys(patch).length > 0) {
                await saveLocalLedgerEntry({ ...entry, ...patch });
              }
            } catch {
              // non-blocking per clip
            }
          });
        })()
      : Promise.resolve(),
    campaign.bgm_aktif !== false && bgmEntries.length > 0 && bgmEntries[0]?.media_key
      ? getLocalMediaBlob(bgmEntries[0].media_key)
          .then((bgmBlob) =>
            bgmBlob
              ? detectLocalBgmBeatsFromBlob(bgmBlob, bgmEntries[0].media_key).catch(() => null)
              : null
          )
          .catch(() => null)
      : Promise.resolve(null),
    hasGeminiKey && !mesinBaru && !rerollOpts && (parsedCuesForEmb.length > 0 || segsForEmb.length > 0)
      ? generateLocalStoryBeatSheetWithGemini({
          cues: parsedCuesForEmb,
          segments: segsForEmb,
          productName: campaign.nama_produk || campaign.title,
          productCategory: video.blueprint?.product_category || campaign.preset,
          angle: video.blueprint?.angle || null,
        }).catch(() => defaultStoryBeatSheet)
      : Promise.resolve(defaultStoryBeatSheet),
  ]);

  if (needVision.length > 0) {
    const freshLedger = await listLocalLedgerByCampaign(campaign.id);
    const freshById = new Map(freshLedger.map((l) => [l.id, l]));
    sourceEntries = [
      ...(video.detail_entry_ids || []),
      ...(video.demo_entry_ids || []),
      ...(video.umum_entry_ids || []),
    ]
      .map((id) => freshById.get(id))
      .filter((e): e is LocalLedgerRecord => Boolean(e));
  }

  let cueSemanticSimMatrix: number[][] | null = null;
  let segmentSemanticSimMatrix: number[][] | null = null;
  let cueSemanticSimByKey: Array<Record<string, number>> | null = null;
  let segmentSemanticSimByKey: Array<Record<string, number>> | null = null;
  if (hasGeminiKey && !mesinBaru && sourceEntries.length >= 1) {
    const semMatrices = await computeLocalSemanticMatrices({
      cues: parsedCuesForEmb,
      segments: segsForEmb,
      sourceEntries,
      storyBeats: storyBeatSheet.beats,
      storyBeatsSource: storyBeatSheet.source,
      cueSegmentMap: video.blueprint?.cue_segment_map || voEntry?.blueprint?.cue_segment_map || [],
    }).catch(() => ({ cueSim: null, segSim: null, cueSimByKey: null, segSimByKey: null }));
    cueSemanticSimMatrix = semMatrices.cueSim;
    segmentSemanticSimMatrix = semMatrices.segSim;
    cueSemanticSimByKey = semMatrices.cueSimByKey;
    segmentSemanticSimByKey = semMatrices.segSimByKey;
  }

  const built = buildLocalRencanaForVideo({
    campaign,
    video,
    voEntry,
    voDuration: voDuration > 0 ? voDuration : 15,
    scriptText: video.script_text || voEntry?.script_text || '',
    srtText: srtStr,
    blueprint: video.blueprint || voEntry?.blueprint,
    sourceEntries,
    bgmFiles,
    audioAnalysis,
    rerollOptions: rerollOpts || null,
    cueSemanticSimMatrix,
    segmentSemanticSimMatrix,
    cueSemanticSimByKey,
    segmentSemanticSimByKey,
    bgmBeats,
    storyBeats: storyBeatSheet.beats,
    narrativeGenre: storyBeatSheet.genre,
    mesinPerencana,
  });

  if (
    hasGeminiKey &&
    !mesinBaru &&
    !rerollOpts &&
    built.rencana.slot.length >= 2 &&
    !(built.rencana.ringkasan as any)?.director_qa_done
  ) {
    // Always run AI Director QA when online with Gemini API key so AI has primary editorial authority
    await runGeminiDirectorQAForRencana({
      rencana: built.rencana,
      campaign,
      sourceEntries,
    });
    built.validasi = validateLocalRencana(built.rencana);
  }

  await saveLocalRencanaRecord({
    proyek_key: video.proyek_key,
    campaign_id: campaign.id,
    video_id: video.id,
    rencana: built.rencana,
    validasi: built.validasi,
    updated_at: nowIso(),
  });

  video.has_rencana = true;
  video.slot_count = built.rencana.slot.length;
  video.vo_durasi = built.rencana.durasi_audio;
  const auditSkor = built.validasi?.bukti_audit?.skor;
  if (typeof auditSkor === 'number' && Number.isFinite(auditSkor)) {
    video.kecocokan_skor = Math.round(auditSkor);
  }
  const missingHint =
    (Array.isArray(built.rencana?.ringkasan?.missing_clip_hints) &&
      built.rencana.ringkasan.missing_clip_hints[0]) ||
    built.validasi?.bukti_audit?.catatan?.[0] ||
    null;
  video.kecocokan_catatan = missingHint ? String(missingHint) : null;
  if (video.status === 'siap_proses' || video.status === 'menunggu_bahan') {
    video.status = sourceEntries.length > 0 ? 'draft_timeline' : 'menunggu_bahan';
  }
  video.updated_at = nowIso();
  await saveLocalVideo(video);
  await hydrateVideoMediaUrls(video, ledger);

  return built;
}

async function renderProjectLocally(
  proyekKey: string,
  mode: 'preview' | 'final',
  onProgress?: (pct: number, stepText: string) => void,
  qualityOverride?: RenderQualityPreset | null,
  versionMeta?: { seed?: string | null; summary?: string | null } | null,
  mesinPerencana?: 'lama' | 'baru' | null
): Promise<{ ok: boolean; output_path: string; blob: Blob }> {
  const headroom = await checkLocalStorageHeadroom();
  const availableMb =
    headroom.availableBytes !== null ? Math.round(headroom.availableBytes / (1024 * 1024)) : null;
  if (!headroom.ok && availableMb !== null && availableMb < 15) {
    throw new Error(
      `Penyimpanan perangkat tersisa ${availableMb} MB. Kosongkan sedikit ruang sebelum merender video.`
    );
  }

  const video = await getLocalVideoByProyekKey(proyekKey);
  if (!video) {
    throw new Error('Proyek video tidak ditemukan di penyimpanan lokal.');
  }
  const canonicalKey = video.proyek_key;
  const campaign = await getLocalCampaign(video.campaign_id);
  if (!campaign) {
    throw new Error('Campaign proyek tidak ditemukan.');
  }
  const ledger = await listLocalLedgerByCampaign(campaign.id);
  const { rencana, validasi } = await ensureRencanaForLocalVideo(campaign, video, ledger, null, mesinPerencana);
  const meta = await getLocalMetaState();

  // Archive existing final output as v1 before overwriting when no version history exists yet
  if (mode === 'final' && (!Array.isArray(video.output_versions) || video.output_versions.length === 0)) {
    const prevKey = video.final_media_key;
    if (prevKey) {
      const prevBlob = await getLocalMediaBlob(prevKey);
      if (prevBlob) {
        const v1MediaKey = `render_final_${video.id}_v1`;
        const v1Name = video.output_file || `${slugAman(video.title, 'video')}_v1.mp4`;
        await saveLocalMediaBlob(v1MediaKey, prevBlob, v1Name, prevBlob.type);
        const v1SnapKey = `${canonicalKey}::v1`;
        await saveLocalRencanaRecord({
          proyek_key: v1SnapKey,
          campaign_id: campaign.id,
          video_id: video.id,
          rencana,
          validasi,
          updated_at: video.rendered_at || video.updated_at || nowIso(),
        });
        video.output_versions = [
          {
            version: 1,
            output_file: v1Name,
            output_path: v1MediaKey,
            rencana_snapshot_file: v1SnapKey,
            created_at: video.rendered_at || video.updated_at || nowIso(),
            reroll_seed: null,
            summary: rencana.slot?.[0]?.video_file ? `Opening: ${rencana.slot[0].video_file}` : 'Versi awal',
            slot_count: rencana.slot?.length || 0,
          },
        ];
        video.active_version = 1;
      }
    }
  }

  // Gather VO blob
  let voBlob: Blob | null = null;
  if (video.vo_entry_id) {
    const voEntry = ledger.find((l) => l.id === video.vo_entry_id);
    if (voEntry?.media_key) {
      voBlob = await getLocalMediaBlob(voEntry.media_key);
    }
  }

  // Gather BGM blob if active
  let bgmBlob: Blob | null = null;
  const bgmName = rencana.overlay?.bgm_file;
  if (bgmName && rencana.pengaturan?.bgm_aktif !== false) {
    const bgmEntry = ledger.find((l) => l.bucket === 'bgm' && l.filename === bgmName);
    if (bgmEntry?.media_key) {
      bgmBlob = await getLocalMediaBlob(bgmEntry.media_key);
    }
  }

  // Gather source video blobs
  const sourceVideoBlobs = new Map<number, Blob>();
  for (const vs of rencana.video_sumber || []) {
    if (vs.path) {
      const b = await getLocalMediaBlob(vs.path);
      if (b) sourceVideoBlobs.set(Number(vs.id), b);
    }
  }

  const ledgerById = new Map(ledger.map((l) => [l.id, l]));
  const preRenderSources = [
    ...(video.detail_entry_ids || []),
    ...(video.demo_entry_ids || []),
    ...(video.umum_entry_ids || []),
  ]
    .map((id) => ledgerById.get(id))
    .filter((e): e is LocalLedgerRecord => Boolean(e));

  const preRenderAudit = auditAndAutoFixLocalRencana({
    rencana,
    sourceEntries: preRenderSources,
    voDuration: video.vo_durasi || rencana.durasi_audio,
    applyFix: true,
  });
  const effectiveRencana = preRenderAudit.rencana;
  tegakkanAntiUlangRencanaLokal(effectiveRencana);
  const effectiveValidasi = validateLocalRencana(
    effectiveRencana,
    preRenderAudit.validasiPatch,
    preRenderAudit.extraIssues
  );

  let res = await renderClipcutVideoLocally({
    rencana: effectiveRencana,
    mode,
    qualityPreset: qualityOverride || meta.studio_settings.render_quality_preset,
    voBlob,
    bgmBlob,
    sourceVideoBlobs,
    srtText: video.srt_text,
    onProgress,
  });

  let postQcReport: ValidasiResult['post_render_qc'] | undefined;
  if (mode === 'final') {
    const allRepairedSlots: number[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        onProgress?.(98, 'Memeriksa kualitas hasil render (Post-Render QC)...');
        const qc = await inspectLocalRenderedBlobQuality({
          blob: res.blob,
          rencana: effectiveRencana,
          expectedDurationSec:
            res.durationSec || effectiveRencana.durasi_video_total || effectiveRencana.durasi_audio,
          audioDurationSec: video.vo_durasi || effectiveRencana.durasi_audio,
          dualFootageRequired: effectiveValidasi.dual_footage_validation?.wajib_dua_kategori,
          dualFootageValid: effectiveValidasi.dual_footage_validation?.status === 'valid',
        });
        postQcReport = qc;
        const freezeDurationSec = (qc.freeze_segments || []).reduce(
          (acc, seg) => acc + Math.max(0, Number(seg.end || 0) - Number(seg.start || 0)),
          0
        );
        const hasMaterialDefects =
          (qc.black_segments?.length || 0) > 0 || freezeDurationSec >= 0.45;
        if (!hasMaterialDefects || attempt === 1) break;
        const repaired = repairLocalImpactedSlotsForPostQc(effectiveRencana, qc);
        if (repaired.length === 0) break;
        allRepairedSlots.push(...repaired);
        tegakkanAntiUlangRencanaLokal(effectiveRencana, { sebabKekurangan: 'post_qc' });
        effectiveRencana.slot = recomputeSlotTimings(
          effectiveRencana.slot,
          effectiveRencana.durasi_audio
        );
        onProgress?.(96, `Auto-QC memperbaiki ${repaired.length} slot & merender ulang...`);
        res = await renderClipcutVideoLocally({
          rencana: effectiveRencana,
          mode,
          qualityPreset: qualityOverride || meta.studio_settings.render_quality_preset,
          voBlob,
          bgmBlob,
          sourceVideoBlobs,
          srtText: video.srt_text,
          onProgress,
        });
      } catch {
        break;
      }
    }
    if (postQcReport && allRepairedSlots.length > 0) {
      postQcReport.repaired_slots = Array.from(new Set(allRepairedSlots)).sort((a, b) => a - b);
      postQcReport.catatan = [
        ...(postQcReport.catatan || []),
        `Auto-repair lokal memperbaiki ${postQcReport.repaired_slots.length} slot sebelum ekspor akhir.`,
      ];
    }
  }

  const existingVersions = Array.isArray(video.output_versions) ? [...video.output_versions] : [];
  const nextVer =
    mode === 'final'
      ? existingVersions.reduce((m, item) => Math.max(m, Number(item.version || 0)), 0) + 1
      : 0;
  const mediaKey = mode === 'final' ? `render_final_${video.id}_v${nextVer}` : `render_${mode}_${video.id}`;
  const outFilename =
    mode === 'final'
      ? `${slugAman(video.title, 'video')}_v${nextVer}.${res.ext}`
      : `${slugAman(video.title, 'video')}_${mode}.${res.ext}`;
  const outUrl = await saveLocalMediaBlob(mediaKey, res.blob, outFilename, res.blob.type);

  const binding = getProyekMediaBinding(canonicalKey) || { sourceVideoKeys: {}, thumbKeys: {} };

  if (mode === 'preview') {
    video.preview_media_key = mediaKey;
    binding.previewKey = mediaKey;
  } else {
    const telemetry = buildEditingTelemetry(effectiveRencana.slot, effectiveRencana.video_sumber);
    effectiveRencana.ringkasan = {
      ...(effectiveRencana.ringkasan || { total_slot: effectiveRencana.slot.length, dipakai_ulang: 0 }),
      editing_telemetry: telemetry,
      ...(postQcReport ? { post_render_qc: postQcReport } : {}),
    };
    if (postQcReport) {
      effectiveValidasi.post_render_qc = postQcReport;
    }

    const snapKey = `${canonicalKey}::v${nextVer}`;
    const updatedTimestamp = nowIso();
    await saveLocalRencanaRecord({
      proyek_key: snapKey,
      campaign_id: campaign.id,
      video_id: video.id,
      rencana: effectiveRencana,
      validasi: effectiveValidasi,
      updated_at: updatedTimestamp,
    });
    await saveLocalRencanaRecord({
      proyek_key: canonicalKey,
      campaign_id: campaign.id,
      video_id: video.id,
      rencana: effectiveRencana,
      validasi: effectiveValidasi,
      updated_at: updatedTimestamp,
    });
    existingVersions.push({
      version: nextVer,
      output_file: outFilename,
      output_path: mediaKey,
      rencana_snapshot_file: snapKey,
      created_at: nowIso(),
      reroll_seed: versionMeta?.seed || null,
      summary:
        versionMeta?.summary ||
        (effectiveRencana.slot?.[0]?.video_file ? `Opening: ${effectiveRencana.slot[0].video_file}` : `Render v${nextVer}`),
      slot_count: effectiveRencana.slot?.length || 0,
    });
    while (existingVersions.length > 5) {
      const evicted = existingVersions.shift();
      if (evicted?.output_path) {
        await deleteLocalMediaBlob(evicted.output_path).catch(() => {});
      }
      if (evicted?.rencana_snapshot_file) {
        await deleteLocalRencanaRecord(evicted.rencana_snapshot_file).catch(() => {});
      }
    }
    video.output_versions = existingVersions;
    video.active_version = nextVer;
    video.final_media_key = mediaKey;
    video.has_output = true;
    video.output_file = outFilename;
    video.output_path = outFilename;
    video.rendered_at = nowIso();
    video.status = 'selesai';

    binding.finalKey = mediaKey;
    binding.versionKeys = binding.versionKeys || {};
    for (const ver of existingVersions) {
      if (ver.output_path) binding.versionKeys[Number(ver.version)] = ver.output_path;
    }

    // Render verified: increment usage_render_count and mark consumed ONLY now
    const usedIds = Array.from(
      new Set(
        [
          video.vo_entry_id,
          ...(video.detail_entry_ids || []),
          ...(video.demo_entry_ids || []),
          ...(video.umum_entry_ids || []),
        ].filter((id): id is string => Boolean(id))
      )
    );
    if (usedIds.length > 0) {
      const ledgerNow = await listLocalLedgerByCampaign(campaign.id);
      const sharedSet = new Set(video.shared_entry_ids || []);
      const tsDone = nowIso();
      for (const entry of ledgerNow) {
        if (!usedIds.includes(entry.id)) continue;
        entry.usage_render_count = Number(entry.usage_render_count || 0) + 1;
        entry.last_rendered_video_id = video.id;
        entry.consumed_at = entry.consumed_at || tsDone;
        const isStrictUnique =
          campaign.pairing_policy === 'strict_unique' ||
          (campaign.pairing_policy === undefined && campaign.larang_pakai_ulang_ketat === true);
        if (!sharedSet.has(entry.id) && isStrictUnique) {
          entry.status = 'consumed';
          entry.assigned_video_id = entry.assigned_video_id || video.id;
        }
        await saveLocalLedgerEntry(entry);
      }
    }
  }
  video.updated_at = nowIso();
  await saveLocalVideo(video);

  setProyekMediaBinding(canonicalKey, binding);
  if (proyekKey !== canonicalKey) {
    setProyekMediaBinding(proyekKey, binding);
  }

  return { ok: true, output_path: outUrl || outFilename, blob: res.blob };
}

let activeWakeLockSentinel: any = null;

async function syncWakeLockState(enabled: boolean): Promise<void> {
  try {
    (window as any).AndroidFloatingBridge?.setKeepScreenOn?.(enabled);
  } catch {}
  try {
    if (enabled) {
      if (!activeWakeLockSentinel && typeof navigator !== 'undefined' && (navigator as any).wakeLock?.request) {
        activeWakeLockSentinel = await (navigator as any).wakeLock.request('screen');
      }
    } else if (activeWakeLockSentinel) {
      await activeWakeLockSentinel.release().catch(() => {});
      activeWakeLockSentinel = null;
    }
  } catch {
    // Wake Lock unsupported or rejected in background tab
  }
}

async function processLocalQueueLoop(): Promise<void> {
  if (isQueueWorkerActive) return;
  isQueueWorkerActive = true;
  let bgRenderId = '';
  try {
    while (true) {
      const q = await getLocalQueueState();
      if (q.status !== 'running') break;
      // Always keep screen/WebView awake during active local rendering on Android/Web
      void syncWakeLockState(true);

      const nextJob = q.jobs.find((j) => j.status === 'queued');
      if (!nextJob) {
        q.status = 'idle';
        q.active_job_id = null;
        q.updated_at = nowIso();
        await saveLocalQueueState(q);
        emitQueueUpdate(q);
        break;
      }

      const jobLabel = nextJob.video_title || 'Video KataKlip';
      if (!bgRenderId) {
        bgRenderId = androidBackground.beginWork(
          'render',
          `Merender: ${jobLabel}`,
          2,
          'Menyiapkan antrean render...'
        );
      } else {
        androidBackground.updateWork(bgRenderId, 2, 'Menyiapkan antrean render...', `Merender: ${jobLabel}`);
      }

      const startedAt = Date.now();
      const isHdOverride =
        nextJob.quality_override === 'standar_1080p' ||
        nextJob.quality_override === 'tinggi_1080p';
      nextJob.status = 'running';
      nextJob.started_at = nowIso();
      nextJob.step = isHdOverride ? 'Memulai render HD (1080p)...' : 'Memulai render lokal...';
      nextJob.progress_pct = 3;
      q.active_job_id = nextJob.id;
      q.updated_at = nowIso();
      await saveLocalQueueState(q);
      emitQueueUpdate(q);
      androidBackground.updateWork(bgRenderId, nextJob.progress_pct, nextJob.step, `Merender: ${jobLabel}`);

      try {
        let video = await getLocalVideoByProyekKey(nextJob.proyek_key);
        const campaign = video ? await getLocalCampaign(video.campaign_id) : undefined;
        let rerollSeedForVersion: string | null = null;
        let rerollSummaryForVersion: string | null = null;
        if (video && campaign) {
          const hasGeminiKey = resolveDirectApiKeys().length > 0;
          if (hasGeminiKey && video.vo_entry_id && parseSrtCues(video.srt_text).length < 2) {
            const syncStep = 'Menyinkronkan narasi VO dengan Gemini Audio...';
            nextJob.step = syncStep;
            nextJob.progress_pct = 4;
            emitQueueUpdate({ ...q });
            androidBackground.updateWork(bgRenderId, 4, syncStep, `Merender: ${jobLabel}`);
            try {
              await clipcutLocalEngine.transkripVo(video.proyek_key);
              const refreshedVid = await getLocalVideoByProyekKey(video.proyek_key);
              if (refreshedVid) video = refreshedVid;
            } catch {
              // Fallback to local energy/script alignment
            }
          }
          nextJob.step =
            nextJob.mode === 'reroll_auto'
              ? 'Menyusun ulang variasi klip & ritme baru...'
              : 'Menyiapkan timeline & media lokal...';
          nextJob.progress_pct = 7;
          q.updated_at = nowIso();
          emitQueueUpdate({ ...q });
          androidBackground.updateWork(bgRenderId, 7, nextJob.step, `Merender: ${jobLabel}`);
          let ledger = await listLocalLedgerByCampaign(campaign.id);
          const byIdQ = new Map(ledger.map((l) => [l.id, l]));
          const srcEntriesQ = [
            ...(video.detail_entry_ids || []),
            ...(video.demo_entry_ids || []),
            ...(video.umum_entry_ids || []),
          ]
            .map((id) => byIdQ.get(id))
            .filter((e): e is LocalLedgerRecord => Boolean(e));

          const needVisionQ = hasGeminiKey
            ? srcEntriesQ.filter((e) =>
                entryPerluVisionLokal(e, CURRENT_EDITORIAL_VISION_VERSION)
              )
            : [];
          if (needVisionQ.length > 0) {
            const videoScriptPreview = video.script_text ? video.script_text.slice(0, 180) : '';
            let doneCountQ = 0;
            await runConcurrentTasks(needVisionQ, 2, async (entry) => {
              doneCountQ++;
              const stepTxt = `Menganalisis visual & merek klip ${doneCountQ}/${needVisionQ.length}...`;
              nextJob.step = stepTxt;
              nextJob.progress_pct = 5;
              emitQueueUpdate({ ...q });
              androidBackground.updateWork(bgRenderId, 5, stepTxt, `Merender: ${jobLabel}`);
              try {
                const blob = entry.media_key ? await getLocalMediaBlob(entry.media_key) : null;
                if (!blob) return;
                const patch = await analyzeLedgerEntryWithGeminiVision({
                  entry,
                  blob,
                  productName: campaign.nama_produk || campaign.title,
                  briefContext: [
                    campaign.hook_text_default,
                    videoScriptPreview,
                  ]
                    .filter(Boolean)
                    .join(' | ') || undefined,
                  durationHint: entry.durasi,
                });
                if (Object.keys(patch).length > 0) {
                  await saveLocalLedgerEntry({ ...entry, ...patch });
                }
              } catch {
                // non-blocking
              }
            });
            ledger = await listLocalLedgerByCampaign(campaign.id);
          }

          if (nextJob.mode === 'reroll_auto') {
            const prevRencana = await getLocalRencanaRecord(video.proyek_key);
            const priorSignatures = (prevRencana?.rencana?.slot || []).map((sl, idx) => ({
              slotIdx: idx,
              videoId: Number(sl.video_id),
              sumberMulai: Number(sl.sumber_mulai || 0),
              arahZoom:
                sl.arah_zoom === 'in' || sl.arah_zoom === 'out' ? sl.arah_zoom : undefined,
            }));
            rerollSeedForVersion = `reroll_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            const rebuilt = await ensureRencanaForLocalVideo(
              campaign,
              video,
              ledger,
              { seed: rerollSeedForVersion, priorSignatures },
              nextJob.mesin_perencana || null
            );
            rerollSummaryForVersion = rebuilt.rencana?.slot?.[0]?.video_file
              ? `Variasi · Opening ${rebuilt.rencana.slot[0].video_file}`
              : 'Render ulang variasi';
          } else {
            // Rebuild only when vision enrichment just updated ledger entries
            const existingRec = await getLocalRencanaRecord(video.proyek_key);
            if (needVisionQ.length > 0 && existingRec) {
              await deleteLocalRencanaRecord(video.proyek_key);
            }
            const ensured = await ensureRencanaForLocalVideo(campaign, video, ledger, null, nextJob.mesin_perencana || null);
            const preAuditScore = Number(ensured.validasi?.qc_audit?.skor ?? 0);
            const isFastPreset = nextJob.quality_override === 'cepat_720p';
            const remainingQueuedCount = q.jobs.filter((j) => j.status === 'queued').length;
            const isMultiBatchRun = remainingQueuedCount > 0;
            const shouldRunDirectorQa =
              nextJob.mesin_perencana !== 'baru' &&
              hasGeminiKey &&
              ensured.rencana.slot.length >= 2 &&
              !(ensured.rencana.ringkasan as any)?.director_qa_done &&
              (!isFastPreset || preAuditScore < 76) &&
              preAuditScore < (isMultiBatchRun ? 78 : 84);
            if (shouldRunDirectorQa) {
              nextJob.step = 'Audit Sutradara AI untuk Hook, Solusi & VO...';
              nextJob.progress_pct = 9;
              emitQueueUpdate({ ...q });
              androidBackground.updateWork(bgRenderId, 9, nextJob.step, `Merender: ${jobLabel}`);
              const refreshedMap = new Map(ledger.map((l) => [l.id, l]));
              const refreshedSrcs = [
                ...(video.detail_entry_ids || []),
                ...(video.demo_entry_ids || []),
                ...(video.umum_entry_ids || []),
              ]
                .map((id) => refreshedMap.get(id))
                .filter((e): e is LocalLedgerRecord => Boolean(e));
              await Promise.race([
                runGeminiDirectorQAForRencana({
                  rencana: ensured.rencana,
                  campaign,
                  sourceEntries: refreshedSrcs,
                }),
                new Promise<void>((resolve) =>
                  setTimeout(resolve, isMultiBatchRun ? 7_500 : 12_000)
                ),
              ]).catch(() => undefined);
              await saveLocalRencanaRecord({
                proyek_key: video.proyek_key,
                campaign_id: campaign.id,
                video_id: video.id,
                rencana: ensured.rencana,
                validasi: validateLocalRencana(ensured.rencana),
                updated_at: nowIso(),
              });
            }
          }
        }

        if (nextJob.mode === 'auto_draft') {
          nextJob.progress_pct = 100;
          nextJob.step = 'Draft timeline selesai';
          nextJob.status = 'completed';
          nextJob.finished_at = nowIso();
          nextJob.duration_sec = Number(((Date.now() - startedAt) / 1000).toFixed(1));
        } else {
          let lastEmitAt = 0;
          let lastEmitPct = nextJob.progress_pct;
          let lastActivityAt = Date.now();
          let stallTimer: number | undefined;

          const stallGuard = new Promise<never>((_, reject) => {
            stallTimer = window.setInterval(() => {
              if (Date.now() - lastActivityAt > 90_000) {
                reject(
                  new Error(
                    'Render lokal tidak merespons selama 90 detik. Silakan coba ulangi atau aktifkan kualitas Cepat 720p.'
                  )
                );
              }
            }, 5_000);
          });

          try {
            const renderRes = await Promise.race([
              renderProjectLocally(
                nextJob.proyek_key,
                'final',
                (pct, stepText) => {
                  lastActivityAt = Date.now();
                  const boundedPct = Math.max(lastEmitPct, Math.min(99, Math.round(pct)));
                  nextJob.progress_pct = boundedPct;
                  nextJob.step = stepText;
                  androidBackground.updateWork(bgRenderId, boundedPct, stepText, `Merender: ${jobLabel}`);
                  const now = Date.now();
                  if (now - lastEmitAt >= 250 || boundedPct - lastEmitPct >= 2) {
                    lastEmitAt = now;
                    lastEmitPct = boundedPct;
                    q.updated_at = nowIso();
                    emitQueueUpdate({ ...q });
                  }
                },
                nextJob.quality_override,
                rerollSeedForVersion
                  ? { seed: rerollSeedForVersion, summary: rerollSummaryForVersion }
                  : null,
                nextJob.mesin_perencana || null
              ),
              stallGuard,
            ]);

            nextJob.status = 'completed';
            nextJob.progress_pct = 100;
            nextJob.step = 'Selesai (Lokal)';
            nextJob.output_file = renderRes.output_path;
            nextJob.finished_at = nowIso();
            nextJob.duration_sec = Number(((Date.now() - startedAt) / 1000).toFixed(1));
            androidBackground.updateWork(bgRenderId, 100, 'Selesai (Lokal)', `Selesai: ${jobLabel}`);
          } finally {
            if (stallTimer !== undefined) window.clearInterval(stallTimer);
          }
        }
      } catch (err: any) {
        nextJob.status = 'failed';
        nextJob.error = err?.message || 'Gagal merender video di perangkat.';
        nextJob.step = 'Gagal';
        nextJob.finished_at = nowIso();
      }

      const latest = await getLocalQueueState();
      const targetIdx = latest.jobs.findIndex((j) => j.id === nextJob.id);
      if (targetIdx >= 0) latest.jobs[targetIdx] = nextJob;
      latest.active_job_id = null;
      if (latest.pause_after_current) {
        latest.status = 'paused';
        latest.pause_after_current = false;
      }
      latest.updated_at = nowIso();
      await saveLocalQueueState(latest);
      emitQueueUpdate(latest);

      if (latest.status !== 'running') break;
      // Yield briefly between jobs so browser GC can release Canvas/WebCodecs buffers cleanly on large batches
      await new Promise<void>((r) => window.setTimeout(r, 80));
    }
  } finally {
    if (bgRenderId) {
      androidBackground.endWork(bgRenderId);
    }
    isQueueWorkerActive = false;
    const latestQ = await getLocalQueueState().catch(() => null);
    if (!latestQ?.anti_sleep) {
      void syncWakeLockState(false);
    }
  }
}

export const clipcutLocalEngine = {
  // Campaigns & Hub
  async listCampaigns() {
    const [rawCampaigns, meta] = await Promise.all([listLocalCampaigns(), getLocalMetaState()]);
    const visible = rawCampaigns.filter((c) => !c.archived);
    const campaigns = await Promise.all(visible.map((c) => computeSummaryForCampaign(c)));
    return {
      campaigns,
      session: meta.session,
      templates: meta.templates,
      studio_settings: meta.studio_settings,
      workspace: 'Penyimpanan Lokal Perangkat (IndexedDB)',
      output_dir: 'Downloads/KataKlip',
    };
  },

  async listProjectsWithVideos(): Promise<ProjectsWithVideosResponse> {
    const [rawCampaigns, mediaSizes] = await Promise.all([
      listLocalCampaigns(),
      listLocalMediaSizes(),
    ]);
    const visible = rawCampaigns.filter((c) => !c.archived);
    const projects: ProjectWithVideosItem[] = [];
    let totalVideos = 0;
    let readyVideos = 0;
    let totalStorageBytes = 0;
    let emptyDraftCount = 0;

    for (const c of visible) {
      const [videos, ledger] = await Promise.all([
        listLocalVideosByCampaign(c.id),
        listLocalLedgerByCampaign(c.id),
      ]);
      for (const v of videos) {
        await hydrateVideoMediaUrls(v, ledger);
      }
      const summary = summarizeLocalCampaign(c, ledger, videos);
      const sourceOrigin: ClipcutSourceOrigin =
        c.source_origin === 'gagaswara_creator' ||
        String(c.gagaswara_project_id || '').startsWith('creator:')
          ? 'gagaswara_creator'
          : c.source_origin === 'gagaswara_affiliate' ||
              String(c.gagaswara_project_id || '').startsWith('aff:')
            ? 'gagaswara_affiliate'
            : 'manual';

      const countedMediaKeys = new Set<string>();
      let campBytes = 0;
      const addMediaKeySize = (key?: string | null) => {
        if (!key || countedMediaKeys.has(key)) return;
        countedMediaKeys.add(key);
        campBytes += mediaSizes.get(key) || 0;
      };

      for (const e of ledger) {
        addMediaKeySize(e.media_key);
        addMediaKeySize(e.thumb_key);
      }
      for (const v of videos) {
        addMediaKeySize(v.preview_media_key);
        addMediaKeySize(v.final_media_key);
        addMediaKeySize(v.cover_media_key);
        if (Array.isArray(v.output_versions)) {
          for (const ver of v.output_versions) {
            addMediaKeySize(ver.media_key);
            if (ver.output_path && ver.output_path.startsWith('render_')) {
              addMediaKeySize(ver.output_path);
            }
          }
        }
      }

      let latestMs = Date.parse(c.updated_at || c.created_at || '') || 0;
      for (const v of videos) {
        const vt = Date.parse(v.rendered_at || v.updated_at || '') || 0;
        if (vt > latestMs) latestMs = vt;
      }

      const hasAnyOutput = videos.some((v) => v.has_output);
      if (videos.length === 0 || (!hasAnyOutput && summary.stok.total_terpakai === 0)) {
        emptyDraftCount++;
      }
      totalVideos += videos.length;
      readyVideos += videos.filter((v) => v.has_output || v.status === 'selesai').length;
      totalStorageBytes += campBytes;

      projects.push({
        campaign: summary,
        videos,
        source_origin: sourceOrigin,
        ...(c.gagaswara_project_id ? { gagaswara_project_id: c.gagaswara_project_id } : {}),
        storage_bytes: campBytes,
        latest_activity_at: latestMs ? new Date(latestMs).toISOString() : c.updated_at || c.created_at,
      });
    }

    projects.sort((a, b) => {
      const ta = Date.parse(a.latest_activity_at || '') || 0;
      const tb = Date.parse(b.latest_activity_at || '') || 0;
      return tb - ta;
    });

    return {
      projects,
      total_videos: totalVideos,
      ready_videos: readyVideos,
      total_storage_bytes: totalStorageBytes,
      empty_draft_count: emptyDraftCount,
    };
  },

  async cleanupEmptyDraftProjects(
    excludeCampaignIds: string[] = []
  ): Promise<{ deleted_campaign_ids: string[]; deleted_count: number }> {
    const excludeSet = new Set(excludeCampaignIds.map((x) => String(x || '').trim()).filter(Boolean));
    const { projects } = await this.listProjectsWithVideos();
    const deletedIds: string[] = [];
    for (const item of projects) {
      if (excludeSet.has(item.campaign.id)) continue;
      const hasAnyOutput = item.videos.some((v) => v.has_output);
      if (item.videos.length === 0 || (!hasAnyOutput && item.campaign.stok.total_terpakai === 0)) {
        await this.deleteCampaign(item.campaign.id, 'delete');
        deletedIds.push(item.campaign.id);
      }
    }
    return {
      deleted_campaign_ids: deletedIds,
      deleted_count: deletedIds.length,
    };
  },

  async getRecentVideos(limit = 12): Promise<{ videos: RecentClipCutVideoItem[] }> {
    const rawCampaigns = await listLocalCampaigns();
    const visible = rawCampaigns.filter((c) => !c.archived);
    const collected: RecentClipCutVideoItem[] = [];
    for (const c of visible) {
      const [vids, ledger] = await Promise.all([
        listLocalVideosByCampaign(c.id),
        listLocalLedgerByCampaign(c.id),
      ]);
      const resolvedOrigin: 'gagaswara_affiliate' | 'gagaswara_creator' | 'manual' =
        c.source_origin === 'gagaswara_creator' ||
        String(c.gagaswara_project_id || '').startsWith('creator:')
          ? 'gagaswara_creator'
          : c.source_origin === 'gagaswara_affiliate' ||
              String(c.gagaswara_project_id || '').startsWith('aff:')
            ? 'gagaswara_affiliate'
            : 'manual';
      for (const v of vids) {
        if (!v.has_output && !v.has_rencana) continue;
        await hydrateVideoMediaUrls(v, ledger);
        const voEntry = v.vo_entry_id ? ledger.find((e) => e.id === v.vo_entry_id) : undefined;
        collected.push({
          campaign_id: c.id,
          campaign_title: c.title,
          nama_produk: c.nama_produk,
          video_id: v.id,
          proyek_key: v.proyek_key,
          title: v.title,
          status: v.status,
          has_output: Boolean(v.has_output),
          has_rencana: Boolean(v.has_rencana),
          vo_durasi: voEntry?.durasi ?? null,
          rendered_at: v.rendered_at || null,
          updated_at: v.updated_at,
          source_origin: resolvedOrigin,
        });
      }
    }
    collected.sort((a, b) => {
      if (a.has_output !== b.has_output) return a.has_output ? -1 : 1;
      const ta = Date.parse(a.rendered_at || a.updated_at || '') || 0;
      const tb = Date.parse(b.rendered_at || b.updated_at || '') || 0;
      return tb - ta;
    });
    return { videos: collected.slice(0, Math.max(1, Math.min(30, limit))) };
  },

  async getCampaignDetail(id: string): Promise<CampaignDetailResponse> {
    const campaign = await getLocalCampaign(id);
    if (!campaign) {
      throw new Error('Campaign tidak ditemukan di penyimpanan lokal.');
    }
    const [ledger, videos] = await Promise.all([
      listLocalLedgerByCampaign(id),
      listLocalVideosByCampaign(id),
    ]);
    await reconcileLocalOrphanedAssets(id, ledger, videos);

    for (const v of videos) {
      await hydrateVideoMediaUrls(v, ledger);
    }

    // Register virtual ZIP download-all handler
    const zipUrl = `localclipcut://zip/campaign/${encodeURIComponent(id)}`;
    registerVirtualZipDownload(zipUrl, () => buildLocalOutputsZipBlob(id));

    // Register virtual full-project backup ZIP handler
    const backupZipUrl = `localclipcut://zip/backup/${encodeURIComponent(id)}`;
    registerVirtualZipDownload(backupZipUrl, async () => {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const [latestCamp, latestLedger, latestVideos] = await Promise.all([
        getLocalCampaign(id),
        listLocalLedgerByCampaign(id),
        listLocalVideosByCampaign(id),
      ]);
      zip.file('_project.json', JSON.stringify(latestCamp || campaign, null, 2));
      zip.file('_ledger.json', JSON.stringify({ campaign_id: id, entries: latestLedger }, null, 2));
      for (const entry of latestLedger) {
        if (entry.media_key) {
          const blob = await getLocalMediaBlob(entry.media_key);
          if (blob) {
            zip.file(`_bank_bahan/${entry.bucket}/${entry.filename}`, blob);
          }
        }
        if (entry.script_text) {
          zip.file(`_bank_bahan/vo/${entry.script_file || `${slugAman(entry.filename, 'skrip')}.txt`}`, entry.script_text);
        }
      }
      for (const v of latestVideos) {
        const renRec = await getLocalRencanaRecord(v.proyek_key);
        if (renRec?.rencana) {
          zip.file(`videos/${v.id}/rencana.json`, JSON.stringify(renRec.rencana, null, 2));
        }
        if (v.script_text) {
          zip.file(`videos/${v.id}/skrip.txt`, v.script_text);
        }
        if (v.srt_text) {
          zip.file(`videos/${v.id}/skrip.srt`, v.srt_text);
        }
        const vidKey = v.final_media_key || v.preview_media_key;
        if (vidKey) {
          const vb = await getLocalMediaBlob(vidKey);
          if (vb) {
            const ext = vb.type.includes('webm') ? 'webm' : 'mp4';
            zip.file(`renders/${slugAman(v.title, 'video')}.${ext}`, vb);
          }
        }
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const dateStamp = new Date().toISOString().slice(0, 10);
      return {
        blob: zipBlob,
        filename: `${slugAman(campaign.nama_produk || campaign.title, 'project')}_backup_${dateStamp}.zip`,
      };
    });

    const summary = summarizeLocalCampaign(campaign, ledger, videos);
    const bgmEntries = ledger.filter((e) => e.bucket === 'bgm');
    const bgmFiles = bgmEntries.map((e) => e.filename);
    const bgmItems = bgmEntries.map((e) => {
      const manual = campaign.bgm_moods?.[e.filename];
      return {
        filename: e.filename,
        mood: manual || classifyBgmMoodLocal(e.filename),
        manual: Boolean(manual),
      };
    });
    const autoPairPreview = buildLocalAutoPairPreview(campaign, ledger, videos);
    const localBlueprints = [
      ...ledger.filter((e) => e.bucket === 'vo' && e.blueprint).map((e) => e.blueprint!),
      ...videos.filter((v) => v.blueprint).map((v) => v.blueprint!),
    ];
    const primaryLocalBp = localBlueprints[0] || null;
    const stage4BlueprintSummary =
      primaryLocalBp && Array.isArray(primaryLocalBp.segments) && primaryLocalBp.segments.length > 0
        ? {
            script_count: localBlueprints.length,
            structure_name: primaryLocalBp.structure_name || null,
            hook_overlay: primaryLocalBp.hook_overlay || null,
            cta_text: primaryLocalBp.cta_text || null,
            daftar_bukti: Array.isArray(primaryLocalBp.daftar_bukti)
              ? primaryLocalBp.daftar_bukti.slice(0, 6)
              : [],
            segments: primaryLocalBp.segments.slice(0, 12).map((seg) => ({
              name: String(seg.segment_name || 'Segmen'),
              visual_direction: seg.visual_direction || undefined,
              required_shot_type: seg.required_shot_type || undefined,
              required_unboxing_stage: seg.required_unboxing_stage || undefined,
              target_emotion: seg.target_emotion || undefined,
              target_energy: seg.target_energy || undefined,
              overlay_text: seg.overlay_text || undefined,
              audio_note: seg.audio_note || undefined,
              must_show_product:
                typeof seg.must_show_product === 'boolean' ? seg.must_show_product : undefined,
            })),
          }
        : null;

    return {
      campaign: summary,
      ledger,
      videos,
      bgm_files: bgmFiles,
      bgm_items: bgmItems,
      auto_pair_preview: autoPairPreview,
      stage4_blueprint_summary: stage4BlueprintSummary,
    };
  },

  async createCampaign(payload: Partial<CampaignConfig> & { title: string }): Promise<CampaignSummary> {
    const [existing, meta] = await Promise.all([listLocalCampaigns(), getLocalMetaState()]);
    const bkRaw = meta.studio_settings?.brand_kit;
    const bk = bkRaw?.enabled && bkRaw?.auto_apply_new_campaign ? bkRaw : undefined;
    const mergedPayload: Partial<CampaignConfig> & { title: string } = bk
      ? {
          platform_target: bk.platform_target,
          mode_bingkai: bk.mode_bingkai,
          gaya_edit: bk.gaya_edit,
          profil_warna: bk.profil_warna,
          transisi_gaya: bk.transisi_gaya,
          motion_preset: bk.motion_preset || 'dynamic',
          efek_vignette: bk.efek_vignette,
          hook_gaya_teks: bk.hook_gaya_teks,
          hook_warna_tekanan: bk.hook_warna_tekanan,
          hook_animasi_mode: bk.hook_animasi_mode,
          cta_text_default: bk.cta_text_default,
          cta_gaya_visual: bk.cta_gaya_visual,
          cta_warna_tema: bk.cta_warna_tema,
          cta_animasi: bk.cta_animasi,
          subtitle_ukuran: bk.subtitle_ukuran,
          subtitle_posisi: bk.subtitle_posisi,
          font_gaya: bk.font_gaya,
          watermark_text: bk.watermark_text,
          watermark_posisi: bk.watermark_posisi,
          bgm_aktif: bk.bgm_aktif,
          bgm_volume: bk.bgm_volume,
          sfx_aktif: bk.sfx_aktif,
          vo_mastering: bk.vo_mastering,
          ...payload,
        }
      : payload;
    const camp = buildDefaultCampaignConfig(mergedPayload, existing.length + 1);
    await saveLocalCampaign(camp);
    return computeSummaryForCampaign(camp);
  },

  async updateCampaign(id: string, payload: Partial<CampaignConfig>): Promise<CampaignSummary> {
    const existing = await getLocalCampaign(id);
    if (!existing) throw new Error('Campaign tidak ditemukan.');
    const updated: CampaignConfig = {
      ...existing,
      ...payload,
      transisi_gaya: payload.transisi_gaya ?? existing.transisi_gaya ?? 'none',
      motion_preset: payload.motion_preset ?? existing.motion_preset ?? 'dynamic',
      trim_hening_vo: false,
      id: existing.id,
      updated_at: nowIso(),
    };
    await saveLocalCampaign(updated);
    return computeSummaryForCampaign(updated);
  },

  async reapplyCampaignSettings(
    campaignId: string,
    mode: 'unrendered' | 'rerender_all',
    autoStart = true
  ) {
    const campaign = await getLocalCampaign(campaignId);
    if (!campaign) throw new Error('Campaign tidak ditemukan.');
    const [ledger, videos] = await Promise.all([
      listLocalLedgerByCampaign(campaignId),
      listLocalVideosByCampaign(campaignId),
    ]);
    let updatedCount = 0;
    const targetVideoIds: string[] = [];

    for (const v of videos) {
      if (mode === 'unrendered') {
        if (v.has_output) continue;
        updatedCount++;
        const existingRec = await getLocalRencanaRecord(v.proyek_key);
        if (existingRec || v.has_rencana) {
          await deleteLocalRencanaRecord(v.proyek_key);
          await ensureRencanaForLocalVideo(campaign, v, ledger);
        }
      } else {
        if (v.status === 'menunggu_bahan') continue;
        updatedCount++;
        targetVideoIds.push(v.id);
        const existingRec = await getLocalRencanaRecord(v.proyek_key);
        if (existingRec?.rencana) {
          const r = existingRec.rencana;
          r.pengaturan = {
            ...(r.pengaturan || {}),
            platform_target: campaign.platform_target,
            mode_bingkai: campaign.mode_bingkai,
            gaya_edit: campaign.gaya_edit,
            profil_warna: campaign.profil_warna,
            transisi_gaya: campaign.transisi_gaya || 'none',
            motion_preset: campaign.motion_preset || 'dynamic',
            efek_vignette: campaign.efek_vignette,
            vo_mastering: campaign.vo_mastering,
            promo_badge_text: campaign.promo_badge_text,
            hook_warna_tekanan: campaign.hook_warna_tekanan,
            hook_gaya_teks: campaign.hook_gaya_teks,
            hook_animasi_mode: campaign.hook_animasi_mode,
            cta_jenis: campaign.cta_jenis,
            cta_gaya_visual: campaign.cta_gaya_visual,
            cta_posisi: campaign.cta_posisi,
            cta_warna_tema: campaign.cta_warna_tema,
            cta_ikon: campaign.cta_ikon,
            cta_animasi: campaign.cta_animasi,
            cta_sfx_preset: campaign.cta_sfx_preset,
            subtitle_aktif: campaign.subtitle_aktif,
            subtitle_posisi: campaign.subtitle_posisi,
            font_gaya: campaign.font_gaya,
            watermark_text: campaign.watermark_text,
            watermark_posisi: campaign.watermark_posisi,
            retention_progress_bar: campaign.progress_bar_aktif,
            retention_proof_callout: campaign.proof_callout_aktif,
            ritme_editing: campaign.ritme_editing,
            pacing_speed_lift: campaign.pacing_speed_lift,
            bgm_aktif: campaign.bgm_aktif,
            bgm_volume: campaign.bgm_volume,
            sfx_aktif: campaign.sfx_aktif,
          };
          r.produk = {
            ...r.produk,
            nama_produk: campaign.nama_produk || r.produk.nama_produk,
            hook_text: v.hook_text_override || campaign.hook_text_default || r.produk.hook_text,
            cta_text: campaign.cta_text_default || r.produk.cta_text,
          };
          if (r.overlay) {
            const ov = r.overlay as Record<string, any>;
            ov.hook_text = r.produk.hook_text;
            ov.cta_text = r.produk.cta_text;
            ov.watermark_text = campaign.watermark_text;
            ov.watermark_posisi = campaign.watermark_posisi;
            ov.promo_badge_text = campaign.promo_badge_text;
            ov.subtitle_aktif = campaign.subtitle_aktif;
            ov.subtitle_posisi = campaign.subtitle_posisi;
            ov.font_gaya = campaign.font_gaya;
            ov.hook_gaya_teks = campaign.hook_gaya_teks;
            ov.hook_warna_tekanan = campaign.hook_warna_tekanan;
            ov.hook_animasi_mode = campaign.hook_animasi_mode;
            ov.cta_gaya_visual = campaign.cta_gaya_visual;
            ov.cta_warna_tema = campaign.cta_warna_tema;
            ov.cta_animasi = campaign.cta_animasi;
            ov.bgm_aktif = campaign.bgm_aktif;
            ov.bgm_volume = campaign.bgm_volume;
            ov.sfx_aktif = campaign.sfx_aktif;
            ov.profil_warna = campaign.profil_warna;
            ov.transisi_gaya = campaign.transisi_gaya || 'none';
            ov.motion_preset = campaign.motion_preset || 'dynamic';
            ov.efek_vignette = campaign.efek_vignette;
            ov.vo_mastering = campaign.vo_mastering;
            ov.gaya_edit = campaign.gaya_edit;
          }
          if (Array.isArray(r.slot)) {
            r.slot = assignCameraMotionToSlots(
              r.slot,
              campaign.motion_preset || 'dynamic',
              campaign.id || v.proyek_key
            );
          }
          await saveLocalRencanaRecord({
            ...existingRec,
            rencana: r,
            updated_at: nowIso(),
          });
        }
      }
    }

    let enqueuedCount = 0;
    let queueState: QueueState | null = null;
    if (mode === 'rerender_all' && targetVideoIds.length > 0) {
      const enq = await this.enqueueCampaign(campaignId, 'full_auto', targetVideoIds, autoStart, false);
      enqueuedCount = enq.added.length;
      queueState = enq.state;
    }

    return {
      ok: true,
      mode,
      updated_count: updatedCount,
      target_video_ids: targetVideoIds,
      enqueued_count: enqueuedCount,
      queue_state: queueState,
    };
  },

  async deleteCampaign(id: string, mode: 'archive' | 'delete' = 'archive'): Promise<{ ok: boolean }> {
    const existing = await getLocalCampaign(id);
    if (!existing) return { ok: true };
    if (mode === 'archive') {
      existing.archived = true;
      existing.updated_at = nowIso();
      await saveLocalCampaign(existing);
      return { ok: true };
    }
    const q = await getLocalQueueState();
    const filteredJobs = q.jobs.filter((j) => !(j.campaign_id === id && j.status !== 'running'));
    if (filteredJobs.length !== q.jobs.length) {
      q.jobs = filteredJobs;
      if (!q.jobs.some((j) => j.status === 'queued') && !q.active_job_id) {
        q.status = 'idle';
      }
      q.updated_at = nowIso();
      await saveLocalQueueState(q);
      emitQueueUpdate(q);
    }

    const [ledger, videos] = await Promise.all([
      listLocalLedgerByCampaign(id),
      listLocalVideosByCampaign(id),
    ]);
    for (const e of ledger) {
      if (e.media_key) await deleteLocalMediaBlob(e.media_key);
      if (e.thumb_key) await deleteLocalMediaBlob(e.thumb_key);
      await deleteLocalLedgerEntry(e.id);
    }
    for (const v of videos) {
      if (v.preview_media_key) await deleteLocalMediaBlob(v.preview_media_key);
      if (v.final_media_key) await deleteLocalMediaBlob(v.final_media_key);
      if (v.cover_media_key) await deleteLocalMediaBlob(v.cover_media_key);
      if (Array.isArray(v.output_versions)) {
        for (const ver of v.output_versions) {
          if (ver.media_key) await deleteLocalMediaBlob(ver.media_key);
          if (ver.output_path && ver.output_path.startsWith('render_')) {
            await deleteLocalMediaBlob(ver.output_path);
          }
          if (ver.rencana_snapshot_file) {
            await deleteLocalRencanaRecord(ver.rencana_snapshot_file);
          }
        }
      }
      await deleteLocalRencanaRecord(v.proyek_key);
      await deleteLocalVideo(v.id);
    }
    await deleteLocalCampaign(id);
    return { ok: true };
  },

  async bulkDeleteCampaigns(
    campaignIds: string[],
    mode: 'archive' | 'delete' = 'delete'
  ): Promise<{
    ok: boolean;
    deleted_ids: string[];
    skipped_running_ids: string[];
    not_found_ids: string[];
  }> {
    const seen = new Set<string>();
    const uniqueIds: string[] = [];
    for (const raw of campaignIds || []) {
      const cid = String(raw || '').trim();
      if (!cid || seen.has(cid)) continue;
      seen.add(cid);
      uniqueIds.push(cid);
    }

    const q = await getLocalQueueState();
    const runningIds = new Set(
      q.jobs
        .filter((j) => j.status === 'running' || (q.active_job_id && j.id === q.active_job_id))
        .map((j) => String(j.campaign_id || '').trim())
        .filter(Boolean)
    );

    const deleted_ids: string[] = [];
    const skipped_running_ids: string[] = [];
    const not_found_ids: string[] = [];

    for (const cid of uniqueIds) {
      if (runningIds.has(cid)) {
        skipped_running_ids.push(cid);
        continue;
      }
      const existing = await getLocalCampaign(cid);
      if (!existing) {
        not_found_ids.push(cid);
        continue;
      }
      await this.deleteCampaign(cid, mode);
      deleted_ids.push(cid);
    }

    return {
      ok: true,
      deleted_ids,
      skipped_running_ids,
      not_found_ids,
    };
  },

  async resetWorkspace(): Promise<{ ok: boolean; deleted_campaigns: number }> {
    const q = await getLocalQueueState();
    const hasRunning =
      q.jobs.some((j) => j.status === 'running') || Boolean(q.active_job_id);
    if (hasRunning) {
      throw new Error(
        'Masih ada proses render lokal yang berjalan. Tunggu atau hentikan antrean terlebih dahulu.'
      );
    }
    const existingCampaigns = await listLocalCampaigns();
    smartBatchSessions.clear();
    analisisProgressMap.clear();
    await clearAllLocalClipcutData();
    const idleQueue: QueueState = {
      status: 'idle',
      active_job_id: null,
      pause_after_current: false,
      anti_sleep: false,
      jobs: [],
      updated_at: nowIso(),
    };
    await saveLocalQueueState(idleQueue);
    emitQueueUpdate(idleQueue);
    return {
      ok: true,
      deleted_campaigns: existingCampaigns.length,
    };
  },

  // SRT Alignment (Local with RMS audio-energy pause detection)
  async alignSrt(payload: {
    audio_base64: string;
    audio_ext?: 'wav' | 'mp3' | 'm4a';
    script_text: string;
    segments?: Array<{
      spokenDialogue?: string;
      roleLabel?: string;
      visualDirection?: string;
      overlayText?: string;
      timeRange?: string;
    }>;
    max_words_per_cue?: number;
  }): Promise<AlignSrtResponse> {
    const mime =
      payload.audio_ext === 'mp3'
        ? 'audio/mpeg'
        : payload.audio_ext === 'm4a'
        ? 'audio/mp4'
        : 'audio/wav';
    const blob = base64ToBlob(payload.audio_base64, mime);
    const [dur, energy] = await Promise.all([
      probeAudioDuration(blob),
      analyzeAudioSpeechIntervals(blob),
    ]);
    const safeDur =
      (energy?.duration && energy.duration > 0 ? energy.duration : dur) ||
      Math.max(4, payload.script_text.split(/\s+/).length / 2.6);
    const { srtText, cueSegmentMap } = buildAudioEnergyAlignedSrt({
      scriptText: payload.script_text,
      durationSec: safeDur,
      intervals: energy?.intervals,
      silences: energy?.silences,
      segments: payload.segments,
      maxWordsPerCue: payload.max_words_per_cue || 5,
    });
    const parsed = parseSrtCues(srtText).map((c, idx) => ({
      ...c,
      ...(cueSegmentMap[idx] !== undefined ? { segment_index: cueSegmentMap[idx] } : {}),
    }));
    return {
      ok: true,
      srt_text: srtText,
      duration_sec: safeDur,
      cues: parsed,
      method: 'ffmpeg_silence_align',
    };
  },

  // Gagaswara Handoff (Single & Batch)
  async importFromGagaswara(payload: GagaswaraToClipCutPayload): Promise<GagaswaraToClipCutResponse> {
    const allCampaigns = await listLocalCampaigns();
    let target = payload.campaign_id
      ? allCampaigns.find((c) => c.id === payload.campaign_id)
      : undefined;

    if (!target && payload.gagaswara_project_id) {
      target = allCampaigns.find(
        (c) => !c.archived && c.gagaswara_project_id === payload.gagaswara_project_id
      );
    }

    const inferredMode = inferRecommendedFootageMode(
      [payload.product_category, payload.product_name, payload.preset].filter(Boolean).join(' ')
    );

    if (!target) {
      target = buildDefaultCampaignConfig(
        {
          title:
            payload.campaign_title ||
            payload.product_name ||
            `KataKlip - ${payload.script_title.slice(0, 40)}`,
          nama_produk: payload.product_name || payload.campaign_title || 'Produk KataKlip',
          hook_text_default: payload.hook_overlay || '',
          cta_text_default: payload.cta_text || 'Cek produknya di keranjang sekarang!',
          platform_target: payload.platform_target || 'tiktok',
          ritme_editing: payload.ritme_editing || 'standar',
          gaya_edit: payload.gaya_edit || 'ugc_natural',
          cta_jenis: payload.cta_jenis || 'keranjang',
          preset: payload.preset || 'ugc_natural',
          footage_mode: inferredMode,
          gagaswara_project_id: payload.gagaswara_project_id,
          ...(payload.product_id ? { product_id: payload.product_id } : {}),
          ...(payload.project_id ? { project_id: payload.project_id } : {}),
          ...(payload.project_name ? { project_name: payload.project_name } : {}),
          ...(payload.wave_id ? { wave_id: payload.wave_id } : {}),
          ...(payload.wave_number ? { wave_number: payload.wave_number } : {}),
          ...(payload.wave_code ? { wave_code: payload.wave_code } : {}),
          source_origin: payload.source_origin || 'gagaswara_affiliate',
        },
        allCampaigns.length + 1
      );
    } else {
      target = {
        ...target,
        ...(payload.campaign_title ? { title: payload.campaign_title } : {}),
        ...(payload.product_name ? { nama_produk: payload.product_name } : {}),
        ...(payload.hook_overlay ? { hook_text_default: payload.hook_overlay } : {}),
        ...(payload.cta_text ? { cta_text_default: payload.cta_text } : {}),
        ...(payload.platform_target ? { platform_target: payload.platform_target } : {}),
        ...(payload.ritme_editing ? { ritme_editing: payload.ritme_editing } : {}),
        ...(payload.gaya_edit ? { gaya_edit: payload.gaya_edit } : {}),
        ...(payload.cta_jenis ? { cta_jenis: payload.cta_jenis } : {}),
        ...(payload.preset ? { preset: payload.preset } : {}),
        ...(payload.gagaswara_project_id
          ? { gagaswara_project_id: payload.gagaswara_project_id }
          : {}),
        ...(payload.product_id ? { product_id: payload.product_id } : {}),
        ...(payload.project_id ? { project_id: payload.project_id } : {}),
        ...(payload.project_name ? { project_name: payload.project_name } : {}),
        ...(payload.wave_id ? { wave_id: payload.wave_id } : {}),
        ...(payload.wave_number ? { wave_number: payload.wave_number } : {}),
        ...(payload.wave_code ? { wave_code: payload.wave_code } : {}),
        ...(payload.source_origin ? { source_origin: payload.source_origin } : {}),
        updated_at: nowIso(),
      };
    }
    await saveLocalCampaign(target);

    const singleOrder = payload.script_order || payload.gagaswara_blueprint?.script_order || 1;
    const singleCode = formatScriptCode(singleOrder);
    const cleanTitle = cleanConceptTitle(payload.script_title);
    const consistentTitle = formatConsistentScriptTitle({
      order: singleOrder,
      rawTitle: payload.script_title,
    });
    const stem = `${singleCode}_${slugAman(cleanTitle, 'skrip').slice(0, 32)}_${Date.now().toString(36).slice(-4)}`;
    const hasSrt = Boolean(payload.srt_text && payload.srt_text.trim());
    const scriptFilename = hasSrt ? `${stem}.srt` : `${stem}.txt`;

    let voEntry: LocalLedgerRecord | null = null;
    if (payload.audio_base64 && payload.audio_base64.trim()) {
      const ext = payload.audio_ext || 'wav';
      const mime = ext === 'mp3' ? 'audio/mpeg' : ext === 'm4a' ? 'audio/mp4' : 'audio/wav';
      const audioBlob = base64ToBlob(payload.audio_base64, mime);
      const sha = await computeBlobSha256(audioBlob);
      const dur = await probeAudioDuration(audioBlob);
      const mediaKey = makeId('media_vo');
      const voFilename = `${stem}.${ext}`;
      await saveLocalMediaBlob(mediaKey, audioBlob, voFilename, mime);

      voEntry = {
        id: makeId('led'),
        campaign_id: target.id,
        sha256: sha,
        filename: voFilename,
        bucket: 'vo',
        status: 'available',
        durasi: dur > 0 ? dur : null,
        size_bytes: audioBlob.size,
        script_file: scriptFilename,
        media_key: mediaKey,
        script_text: payload.script_text,
        srt_text: payload.srt_text,
        blueprint: payload.gagaswara_blueprint,
        added_at: nowIso(),
      };
      await saveLocalLedgerEntry(voEntry);
    }

    let videoUnit: LocalVideoRecord | null = null;
    if (payload.create_video_unit && voEntry) {
      const existingVideos = await listLocalVideosByCampaign(target.id);
      const vidId = makeId('vid');
      const proyekKey = `${target.id}__${vidId}`;
      videoUnit = {
        id: vidId,
        campaign_id: target.id,
        proyek_key: proyekKey,
        title: consistentTitle,
        order: existingVideos.length + 1,
        vo_file: voEntry.filename,
        skrip_file: scriptFilename,
        vo_entry_id: voEntry.id,
        detail_files: [],
        demo_files: [],
        umum_files: [],
        detail_entry_ids: [],
        demo_entry_ids: [],
        umum_entry_ids: [],
        script_text: payload.script_text,
        srt_text: payload.srt_text,
        blueprint: payload.gagaswara_blueprint,
        notes: payload.hook_overlay ? `Hook Overlay: ${payload.hook_overlay}` : '',
        status: 'menunggu_bahan',
        has_vo: true,
        has_detail: false,
        has_demo: false,
        has_rencana: false,
        has_output: false,
        is_consumed: false,
        vo_durasi: voEntry.durasi,
        footage_durasi_total: 0,
        peringatan: [],
        slot_count: 0,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      await saveLocalVideo(videoUnit);
    }

    const meta = await getLocalMetaState();
    meta.session.last_campaign_id = target.id;
    meta.session.updated_at = nowIso();
    await saveLocalMetaState(meta);

    const summary = await computeSummaryForCampaign(target);
    return {
      ok: true,
      campaign_id: target.id,
      campaign_title: summary.title,
      campaign_summary: summary,
      script_filename: scriptFilename,
      has_srt: hasSrt,
      vo_entry: voEntry,
      video_unit: videoUnit,
    };
  },

  async importBatchFromGagaswara(
    payload: GagaswaraBatchImportPayload
  ): Promise<GagaswaraBatchImportResponse> {
    const allCampaigns = await listLocalCampaigns();
    let target = payload.campaign_id
      ? allCampaigns.find((c) => c.id === payload.campaign_id)
      : undefined;

    if (!target && payload.gagaswara_project_id) {
      target = allCampaigns.find(
        (c) => !c.archived && c.gagaswara_project_id === payload.gagaswara_project_id
      );
    }

    const createdCampaign = !target;
    const inferredMode =
      payload.footage_mode ||
      inferRecommendedFootageMode(
        [payload.product_category, payload.product_name, payload.preset].filter(Boolean).join(' ')
      );

    if (!target) {
      target = buildDefaultCampaignConfig(
        {
          title: payload.campaign_title || payload.product_name || 'Proyek KataKlip',
          nama_produk: payload.product_name || payload.campaign_title || 'Produk KataKlip',
          hook_text_default: payload.hook_overlay || '',
          cta_text_default: payload.cta_text || 'Cek produknya sekarang!',
          platform_target: payload.platform_target || 'tiktok',
          ritme_editing: payload.ritme_editing || 'standar',
          gaya_edit: payload.gaya_edit || 'ugc_natural',
          cta_jenis: payload.cta_jenis || 'keranjang',
          preset: payload.preset || 'ugc_natural',
          footage_mode: inferredMode,
          gagaswara_project_id: payload.gagaswara_project_id,
          ...(payload.product_id ? { product_id: payload.product_id } : {}),
          ...(payload.project_id ? { project_id: payload.project_id } : {}),
          ...(payload.project_name ? { project_name: payload.project_name } : {}),
          ...(payload.wave_id ? { wave_id: payload.wave_id } : {}),
          ...(payload.wave_number ? { wave_number: payload.wave_number } : {}),
          ...(payload.wave_code ? { wave_code: payload.wave_code } : {}),
          source_origin: payload.source_origin || 'gagaswara_affiliate',
        },
        allCampaigns.length + 1
      );
    } else {
      target = {
        ...target,
        ...(payload.campaign_title ? { title: payload.campaign_title } : {}),
        ...(payload.product_name ? { nama_produk: payload.product_name } : {}),
        ...(payload.hook_overlay ? { hook_text_default: payload.hook_overlay } : {}),
        ...(payload.cta_text ? { cta_text_default: payload.cta_text } : {}),
        ...(payload.platform_target ? { platform_target: payload.platform_target } : {}),
        ...(payload.ritme_editing ? { ritme_editing: payload.ritme_editing } : {}),
        ...(payload.gaya_edit ? { gaya_edit: payload.gaya_edit } : {}),
        ...(payload.cta_jenis ? { cta_jenis: payload.cta_jenis } : {}),
        ...(payload.preset ? { preset: payload.preset } : {}),
        ...(payload.footage_mode ? { footage_mode: payload.footage_mode } : {}),
        ...(payload.gagaswara_project_id
          ? { gagaswara_project_id: payload.gagaswara_project_id }
          : {}),
        ...(payload.product_id ? { product_id: payload.product_id } : {}),
        ...(payload.project_id ? { project_id: payload.project_id } : {}),
        ...(payload.project_name ? { project_name: payload.project_name } : {}),
        ...(payload.wave_id ? { wave_id: payload.wave_id } : {}),
        ...(payload.wave_number ? { wave_number: payload.wave_number } : {}),
        ...(payload.wave_code ? { wave_code: payload.wave_code } : {}),
        updated_at: nowIso(),
      };
    }
    await saveLocalCampaign(target);

    if (payload.replace_unconsumed) {
      const existingLedger = await listLocalLedgerByCampaign(target.id);
      for (const e of existingLedger) {
        if (e.bucket === 'vo' && e.status === 'available') {
          if (e.media_key) await deleteLocalMediaBlob(e.media_key);
          await deleteLocalLedgerEntry(e.id);
        }
      }
    }

    const existingLedgerNow = await listLocalLedgerByCampaign(target.id);
    const makeVoDedupeKey = (sha: string, orderHint: number, titleHint: string) =>
      `${sha}__${orderHint}__${slugAman(titleHint, 'skrip').slice(0, 24)}`;
    const existingVoKeys = new Set(
      existingLedgerNow
        .filter((e) => e.bucket === 'vo')
        .map((e) =>
          makeVoDedupeKey(
            e.sha256,
            e.blueprint?.script_order || 0,
            e.blueprint?.script_title || e.filename
          )
        )
    );

    const outItems: GagaswaraBatchImportResponse['items'] = [];

    for (let i = 0; i < payload.items.length; i++) {
      const item = payload.items[i];
      const order = item.script_order || i + 1;
      const code = formatScriptCode(order);
      const cleanTitle = cleanConceptTitle(item.script_title);
      const stem = `${code}_${slugAman(cleanTitle, 'skrip').slice(0, 32)}_${Date.now().toString(36).slice(-4)}`;
      const hasSrt = Boolean(item.srt_text && item.srt_text.trim());
      const scriptFilename = hasSrt ? `${stem}.srt` : `${stem}.txt`;

      let voFilename: string | null = null;
      let voEntryId: string | null = null;
      let skippedDuplicate = false;

      if (item.audio_base64 && item.audio_base64.trim()) {
        const ext = item.audio_ext || 'wav';
        const mime = ext === 'mp3' ? 'audio/mpeg' : ext === 'm4a' ? 'audio/mp4' : 'audio/wav';
        const audioBlob = base64ToBlob(item.audio_base64, mime);
        const sha = await computeBlobSha256(audioBlob);
        const dedupeKey = makeVoDedupeKey(sha, order, cleanTitle);
        if (existingVoKeys.has(dedupeKey)) {
          skippedDuplicate = true;
          const dup = existingLedgerNow.find(
            (e) =>
              e.bucket === 'vo' &&
              makeVoDedupeKey(
                e.sha256,
                e.blueprint?.script_order || 0,
                e.blueprint?.script_title || e.filename
              ) === dedupeKey
          );
          voEntryId = dup?.id || null;
          voFilename = dup?.filename || null;
        } else {
          existingVoKeys.add(dedupeKey);
          const dur = await probeAudioDuration(audioBlob);
          const mediaKey = makeId('media_vo');
          voFilename = `${stem}.${ext}`;
          await saveLocalMediaBlob(mediaKey, audioBlob, voFilename, mime);
          const voEntry: LocalLedgerRecord = {
            id: makeId('led'),
            campaign_id: target.id,
            sha256: sha,
            filename: voFilename,
            bucket: 'vo',
            status: 'available',
            durasi: dur > 0 ? dur : null,
            size_bytes: audioBlob.size,
            script_file: scriptFilename,
            media_key: mediaKey,
            script_text: item.script_text,
            srt_text: item.srt_text,
            blueprint: item.gagaswara_blueprint,
            added_at: nowIso(),
          };
          await saveLocalLedgerEntry(voEntry);
          voEntryId = voEntry.id;
        }
      } else {
        // Store script-only VO slot so user can still pair footage & inspect script
        const placeholderKey = makeId('led');
        const voEntry: LocalLedgerRecord = {
          id: placeholderKey,
          campaign_id: target.id,
          sha256: `script_${slugAman(item.script_id || item.script_title)}_${order}`,
          filename: scriptFilename,
          bucket: 'vo',
          status: 'available',
          durasi: Math.max(8, Math.round((item.script_text.split(/\s+/).length / 2.6) * 10) / 10),
          size_bytes: item.script_text.length,
          script_file: scriptFilename,
          script_text: item.script_text,
          srt_text: item.srt_text,
          blueprint: item.gagaswara_blueprint,
          added_at: nowIso(),
        };
        await saveLocalLedgerEntry(voEntry);
        voEntryId = voEntry.id;
        voFilename = scriptFilename;
      }

      outItems.push({
        script_title: formatConsistentScriptTitle({ order, rawTitle: item.script_title }),
        script_filename: scriptFilename,
        has_srt: hasSrt,
        vo_filename: voFilename,
        vo_entry_id: voEntryId,
        skipped_duplicate: skippedDuplicate,
      });
    }

    const meta = await getLocalMetaState();
    meta.session.last_campaign_id = target.id;
    meta.session.updated_at = nowIso();
    await saveLocalMetaState(meta);

    const summary = await computeSummaryForCampaign(target);
    return {
      ok: true,
      campaign_id: target.id,
      campaign_title: summary.title,
      campaign_summary: summary,
      created_campaign: createdCampaign,
      imported_count: outItems.length,
      items: outItems,
    };
  },

  // Templates & Session
  async saveTemplate(name: string, payload: { campaign_id?: string; settings?: Partial<CampaignConfig> }): Promise<ProjectTemplate> {
    const meta = await getLocalMetaState();
    let settings = payload.settings || {};
    if (payload.campaign_id) {
      const c = await getLocalCampaign(payload.campaign_id);
      if (c) settings = c;
    }
    const tpl: ProjectTemplate = {
      id: makeId('tpl'),
      name,
      created_at: nowIso(),
      updated_at: nowIso(),
      settings,
    };
    meta.templates.push(tpl);
    await saveLocalMetaState(meta);
    return tpl;
  },

  async deleteTemplate(id: string) {
    const meta = await getLocalMetaState();
    meta.templates = meta.templates.filter((t) => t.id !== id);
    await saveLocalMetaState(meta);
    return { ok: true };
  },

  async listCustomPresets() {
    const meta = await getLocalMetaState();
    return { presets: meta.custom_presets };
  },

  async saveCustomPreset(payload: {
    id?: string;
    name: string;
    deskripsi?: string;
    settings: Partial<CampaignConfig>;
  }): Promise<CustomEditPreset> {
    const meta = await getLocalMetaState();
    const existingIdx = payload.id ? meta.custom_presets.findIndex((p) => p.id === payload.id) : -1;
    const preset: CustomEditPreset = {
      id: payload.id || makeId('preset'),
      name: payload.name,
      deskripsi: payload.deskripsi,
      created_at: existingIdx >= 0 ? meta.custom_presets[existingIdx].created_at : nowIso(),
      updated_at: nowIso(),
      settings: payload.settings,
    };
    if (existingIdx >= 0) meta.custom_presets[existingIdx] = preset;
    else meta.custom_presets.push(preset);
    await saveLocalMetaState(meta);
    return preset;
  },

  async deleteCustomPreset(id: string) {
    const meta = await getLocalMetaState();
    meta.custom_presets = meta.custom_presets.filter((p) => p.id !== id);
    await saveLocalMetaState(meta);
    return { ok: true };
  },

  async recommendPreset(params: {
    preset?: string | null;
    nama_produk?: string | null;
    vo_durasi?: number | null;
  }): Promise<PresetRecommendation> {
    const text = `${params.preset || ''} ${params.nama_produk || ''}`.toLowerCase();
    if (/promo|diskon|flash|murah|sale/.test(text)) {
      return { preset_id: 'flash_promo', nama: 'Flash Promo Cepat', alasan: 'Cocok untuk penawaran promo & diskon cepat.' };
    }
    if (/serum|skincare|parfum|estetik|tas|hijab/.test(text)) {
      return { preset_id: 'estetik_premium', nama: 'Estetik Premium', alasan: 'Menonjolkan detail visual produk lebih elegan.' };
    }
    if (/masalah|solusi|sakit|noda|anti/.test(text)) {
      return { preset_id: 'problem_solusi', nama: 'Problem & Solusi', alasan: 'Fokus menyorot masalah lalu demo solusi produk.' };
    }
    return { preset_id: 'ugc_natural', nama: 'UGC Natural TikTok', alasan: 'Gaya organik paling natural untuk review affiliate.' };
  },

  async saveSession(payload: {
    last_campaign_id?: string | null;
    last_video_id?: string | null;
    last_proyek_key?: string | null;
  }): Promise<SessionState> {
    const meta = await getLocalMetaState();
    meta.session = {
      ...meta.session,
      ...payload,
      updated_at: nowIso(),
    };
    await saveLocalMetaState(meta);
    return meta.session;
  },

  // Bank Bahan (Local File Picker / Gallery)
  async uploadBankAsset(
    campaignId: string,
    bucket: AssetBucket,
    file: File,
    skipDuplicate: boolean,
    onProgress?: (pct: number) => void,
    mediaRole?: MediaRole,
    allowReuse = false
  ) {
    onProgress?.(15);
    const sha = await computeBlobSha256(file);
    const existing = await listLocalLedgerByCampaign(campaignId);
    const dup = existing.find((e) => e.sha256 === sha || e.sha256_raw === sha);
    if (dup && !allowReuse) {
      const consumed = isLocalEntryConsumed(dup);
      if (!consumed) {
        const prevStatus = dup.status;
        if (dup.status === 'reserved') {
          await detachLocalEntryFromDraftVideo(campaignId, dup);
          dup.bucket = bucket;
          if (bucket === 'detail' || bucket === 'demo') dup.media_role = bucket;
          else if (mediaRole) dup.media_role = mediaRole;
          dup.status = 'available';
          dup.assigned_video_id = null;
          dup.reserved_at = null;
          dup.sha256_raw = dup.sha256_raw || sha;
          await saveLocalLedgerEntry(dup);
          onProgress?.(100);
          return {
            ok: true,
            filename: dup.filename,
            skipped_duplicate: false,
            reused_existing: true,
            restored_from_status: prevStatus,
            entry: dup,
            script_attached_to: null,
          };
        }
        if (dup.status === 'available' && dup.bucket !== bucket) {
          dup.bucket = bucket;
          if (bucket === 'detail' || bucket === 'demo') dup.media_role = bucket;
          else if (mediaRole) dup.media_role = mediaRole;
          dup.sha256_raw = dup.sha256_raw || sha;
          await saveLocalLedgerEntry(dup);
          onProgress?.(100);
          return {
            ok: true,
            filename: dup.filename,
            skipped_duplicate: false,
            reused_existing: true,
            restored_from_status: prevStatus,
            entry: dup,
            script_attached_to: null,
          };
        }
        if (skipDuplicate) {
          onProgress?.(100);
          return {
            ok: true,
            filename: dup.filename,
            skipped_duplicate: true,
            duplicate_of: dup.filename,
            duplicate_status: dup.status,
            duplicate_bucket: dup.bucket,
            can_reuse: true,
            script_attached_to: null,
          };
        }
      } else {
        if (skipDuplicate) {
          onProgress?.(100);
          return {
            ok: true,
            filename: dup.filename,
            skipped_duplicate: true,
            duplicate_of: dup.filename,
            duplicate_status: 'consumed' as AssetStatus,
            duplicate_bucket: dup.bucket,
            can_reuse: true,
            script_attached_to: null,
          };
        }
        throw new Error(
          `Duplikasi ditolak: '${file.name}' sudah pernah dipakai render final pada video '${dup.last_rendered_video_id || dup.assigned_video_id || '-'}'.`
        );
      }
    }

    onProgress?.(45);
    const lower = file.name.toLowerCase();
    const isText = /\.(txt|srt)$/i.test(lower);
    let durasi: number | null = null;
    let thumbKey: string | undefined;

    let shouldCaptureLazyThumb = false;
    if (bucket === 'vo' || bucket === 'bgm') {
      if (!isText) {
        durasi = await probeAudioDuration(file);
      }
    } else if (!isText) {
      const probed = await probeVideoFile(file, false);
      durasi = probed.duration;
      shouldCaptureLazyThumb = true;
    }

    onProgress?.(80);
    const mediaKey = makeId(`media_${bucket}`);
    await saveLocalMediaBlob(mediaKey, file, file.name, file.type || 'application/octet-stream');

    const entry: LocalLedgerRecord = {
      id: makeId('led'),
      campaign_id: campaignId,
      sha256: sha,
      sha256_raw: sha,
      filename: file.name,
      bucket,
      media_role:
        mediaRole ||
        (bucket === 'detail' ? 'detail' : bucket === 'demo' ? 'demo' : bucket === 'umum' ? 'umum' : undefined),
      status: 'available',
      durasi,
      size_bytes: file.size,
      media_key: mediaKey,
      thumb_key: thumbKey,
      ...(isText ? { script_text: await file.text() } : {}),
      added_at: nowIso(),
      usage_render_count: 0,
      last_rendered_video_id: null,
    };
    await saveLocalLedgerEntry(entry);

    const isVideoAsset = bucket === 'demo' || bucket === 'detail' || bucket === 'umum';
    if (shouldCaptureLazyThumb || isVideoAsset) {
      enqueueLazyThumbTask(async () => {
        try {
          const patch: Partial<LocalLedgerRecord> = {};
          if (shouldCaptureLazyThumb) {
            const lazyProbed = await probeVideoFile(file, true);
            if (lazyProbed.thumbBlob) {
              const lazyThumbKey = makeId('thumb');
              await saveLocalMediaBlob(lazyThumbKey, lazyProbed.thumbBlob, `${file.name}.jpg`, 'image/jpeg');
              patch.thumb_key = lazyThumbKey;
            }
            if (lazyProbed.visualDhash) {
              patch.visual_dhash = lazyProbed.visualDhash;
            }
          }
          if (isVideoAsset) {
            const latestEntry = (await getLocalLedgerEntry(entry.id)) || entry;
            const campaign = await getLocalCampaign(campaignId).catch(() => undefined);
            const briefCtx = [campaign?.hook_text_default, campaign?.cta_alasan_default]
              .filter(Boolean)
              .join(' | ');
            const visionPatch = await analyzeLedgerEntryWithGeminiVision({
              entry: latestEntry,
              blob: file,
              productName: campaign?.nama_produk || campaign?.title,
              briefContext: briefCtx || undefined,
              durationHint: durasi,
            });
            Object.assign(patch, visionPatch);
          }
          if (Object.keys(patch).length > 0) {
            const latestEntry = await getLocalLedgerEntry(entry.id);
            await saveLocalLedgerEntry({ ...(latestEntry || entry), ...patch });
          }
        } catch {
          // ignore background thumbnail / sub-event error
        }
      });
    }

    onProgress?.(100);
    return {
      ok: true,
      filename: file.name,
      skipped_duplicate: false,
      script_attached_to: null,
      entry,
    };
  },

  async releaseBankAsset(campaignId: string, entryId: string, force = false) {
    const entry = await getLocalLedgerEntry(entryId);
    if (!entry || entry.campaign_id !== campaignId) {
      throw new Error('Bahan tidak ditemukan di Stok Bahan.');
    }
    if (isLocalEntryConsumed(entry) && !force) {
      throw new Error(
        `Bahan '${entry.filename}' sudah pernah dipakai render final (${entry.usage_render_count || 1}x).`
      );
    }
    await detachLocalEntryFromDraftVideo(campaignId, entry);
    entry.status = 'available';
    entry.assigned_video_id = null;
    entry.reserved_at = null;
    if (!entry.usage_render_count) entry.consumed_at = null;
    await saveLocalLedgerEntry(entry);
    return { ok: true, entry };
  },

  async setBankAssetUsable(campaignId: string, entryId: string, usable: boolean) {
    const entry = await getLocalLedgerEntry(entryId);
    if (!entry || entry.campaign_id !== campaignId) {
      throw new Error('Bahan tidak ditemukan di Stok Bahan.');
    }
    entry.manual_usable_override = usable;
    entry.usable = usable;
    entry.unusable_reason = usable ? null : entry.unusable_reason || 'Ditandai manual tidak layak pakai';
    await saveLocalLedgerEntry(entry);
    return { ok: true, entry };
  },

  async deleteBankAsset(campaignId: string, entryId: string) {
    const entry = await getLocalLedgerEntry(entryId);
    if (entry && entry.campaign_id === campaignId) {
      if (isLocalEntryConsumed(entry)) {
        throw new Error(`Bahan '${entry.filename}' sudah selesai dirender permanen dan tidak dapat dihapus.`);
      }
      if (entry.status === 'reserved') {
        await detachLocalEntryFromDraftVideo(campaignId, entry);
      }
      if (entry.media_key) await deleteLocalMediaBlob(entry.media_key);
      if (entry.thumb_key) await deleteLocalMediaBlob(entry.thumb_key);
      await deleteLocalLedgerEntry(entryId);
    }
    return { ok: true };
  },

  async listRelatedOldClips(campaignId: string): Promise<RelatedOldClipsResponse> {
    const curCamp = await getLocalCampaign(campaignId);
    if (!curCamp) {
      return { clips: [], product_name: '' };
    }
    const normProd = (s?: string | null) =>
      String(s || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const curPid = String(curCamp.product_id || '').trim();
    const curKey = normProd(curCamp.nama_produk || curCamp.title);
    const curLedger = await listLocalLedgerByCampaign(campaignId);
    const curShas = new Set(curLedger.map((e) => e.sha256).filter(Boolean));
    const allCampaigns = await listLocalCampaigns();
    const clips: RelatedOldClipItem[] = [];

    for (const camp of allCampaigns) {
      if (camp.archived || camp.id === campaignId) continue;
      const otherPid = String(camp.product_id || '').trim();
      const otherKey = normProd(camp.nama_produk || camp.title);
      const matches =
        curPid && otherPid
          ? curPid === otherPid
          : Boolean(curKey && otherKey && curKey === otherKey);
      if (!matches) continue;

      const otherLedger = await listLocalLedgerByCampaign(camp.id);
      const seenShas = new Set<string>();
      for (const entry of otherLedger) {
        if (entry.bucket !== 'detail' && entry.bucket !== 'demo' && entry.bucket !== 'umum') {
          continue;
        }
        if (!entry.media_key) continue;
        if (entry.sha256 && seenShas.has(entry.sha256)) continue;
        if (entry.sha256) seenShas.add(entry.sha256);

        let thumbUrl = '';
        if (entry.thumb_key) {
          thumbUrl =
            getCachedObjectUrlByMediaKey(entry.thumb_key) ||
            (await hydrateMediaObjectUrl(entry.thumb_key));
        }

        clips.push({
          source_campaign_id: camp.id,
          source_campaign_title: camp.title,
          source_created_at: camp.created_at,
          entry_id: entry.id,
          filename: entry.filename,
          bucket: entry.bucket,
          ...(entry.media_role ? { media_role: entry.media_role } : {}),
          durasi: entry.durasi ?? null,
          size_bytes: entry.size_bytes,
          ...(thumbUrl ? { thumb_url: thumbUrl } : {}),
          already_in_campaign: Boolean(entry.sha256 && curShas.has(entry.sha256)),
        });
      }
    }

    const bucketRank: Record<string, number> = { detail: 0, demo: 1, umum: 2 };
    clips.sort((a, b) => {
      const rb = (bucketRank[a.bucket] ?? 9) - (bucketRank[b.bucket] ?? 9);
      if (rb !== 0) return rb;
      return (Date.parse(b.source_created_at || '') || 0) - (Date.parse(a.source_created_at || '') || 0);
    });

    return {
      clips,
      product_name: curCamp.nama_produk || curCamp.title,
    };
  },

  async importOldClipsToCampaign(
    campaignId: string,
    items: Array<{
      source_campaign_id: string;
      entry_id: string;
      target_bucket?: 'detail' | 'demo' | 'umum';
    }>
  ): Promise<{ ok: boolean; imported_count: number; skipped_duplicates: number }> {
    const targetLedger = await listLocalLedgerByCampaign(campaignId);
    const existingShas = new Set(targetLedger.map((e) => e.sha256).filter(Boolean));
    let importedCount = 0;
    let skippedDuplicates = 0;

    for (const item of items) {
      if (!item?.source_campaign_id || !item?.entry_id || item.source_campaign_id === campaignId) {
        continue;
      }
      const srcEntry = await getLocalLedgerEntry(item.entry_id);
      if (
        !srcEntry ||
        srcEntry.campaign_id !== item.source_campaign_id ||
        !srcEntry.media_key ||
        (srcEntry.bucket !== 'detail' && srcEntry.bucket !== 'demo' && srcEntry.bucket !== 'umum')
      ) {
        continue;
      }
      if (srcEntry.sha256 && existingShas.has(srcEntry.sha256)) {
        skippedDuplicates++;
        continue;
      }

      if (srcEntry.sha256) existingShas.add(srcEntry.sha256);
      const targetBucket = item.target_bucket || srcEntry.bucket;

      // Zero-copy reference: reuse existing media_key, thumb_key, and cached visual analysis metadata
      const linked: LocalLedgerRecord = {
        ...srcEntry,
        id: makeId('led'),
        campaign_id: campaignId,
        bucket: targetBucket,
        status: 'available',
        assigned_video_id: null,
        reserved_at: null,
        consumed_at: null,
        added_at: nowIso(),
        source_campaign_id: srcEntry.source_campaign_id || item.source_campaign_id,
        shared_product_asset_id: srcEntry.shared_product_asset_id || srcEntry.id,
        media_key: srcEntry.media_key,
        ...(srcEntry.thumb_key ? { thumb_key: srcEntry.thumb_key } : {}),
      };
      await saveLocalLedgerEntry(linked);
      importedCount++;
    }

    return { ok: true, imported_count: importedCount, skipped_duplicates: skippedDuplicates };
  },

  async moveBankAssetBucket(
    campaignId: string,
    entryId: string,
    bucket: Extract<AssetBucket, 'detail' | 'demo' | 'umum'>,
    mediaRole?: MediaRole
  ) {
    const entry = await getLocalLedgerEntry(entryId);
    if (entry && entry.campaign_id === campaignId) {
      if (isLocalEntryConsumed(entry)) {
        throw new Error(`Bahan '${entry.filename}' sudah selesai dirender permanen.`);
      }
      if (entry.status === 'reserved') {
        await detachLocalEntryFromDraftVideo(campaignId, entry);
        entry.status = 'available';
        entry.assigned_video_id = null;
        entry.reserved_at = null;
      }
      entry.bucket = bucket;
      entry.media_role = mediaRole || bucket;
      await saveLocalLedgerEntry(entry);
    }
    return { ok: true, entry };
  },

  async setBgmMood(campaignId: string, filename: string, mood: BgmMood) {
    const camp = await getLocalCampaign(campaignId);
    if (!camp) throw new Error('Campaign tidak ditemukan.');
    const bgmMoods = { ...(camp.bgm_moods || {}), [filename]: mood };
    camp.bgm_moods = bgmMoods;
    camp.updated_at = nowIso();
    await saveLocalCampaign(camp);
    return { ok: true, bgm_moods: bgmMoods };
  },

  // Smart Auto-Intake (Client-Side + Gemini Vision)
  async getSmartCapabilities() {
    return { ai_vision_available: resolveDirectApiKeys().length > 0 };
  },

  async uploadSmartFile(
    campaignId: string,
    batchId: string,
    file: File,
    relPath: string,
    _skipDuplicate: boolean,
    useAiVision: boolean,
    onProgress?: (pct: number) => void,
    forcedBucket?: ForcedFootageBucket | null,
    videoOnly = false
  ) {
    onProgress?.(20);
    const hasAiKey = resolveDirectApiKeys().length > 0;
    let sess = smartBatchSessions.get(batchId);
    if (!sess) {
      const now = nowIso();
      sess = {
        summary: {
          batch_id: batchId,
          campaign_id: campaignId,
          source_mode: 'upload',
          source_label: 'Galeri Perangkat',
          status: 'scanning',
          total_files: 0,
          processed_files: 0,
          ai_vision_requested: Boolean(useAiVision),
          ai_vision_available: hasAiKey,
          ai_warning: null,
          error: null,
          items: [],
          created_at: now,
          updated_at: now,
        },
        files: new Map(),
      };
      smartBatchSessions.set(batchId, sess);
    } else if (useAiVision) {
      sess.summary.ai_vision_requested = true;
      sess.summary.ai_vision_available = hasAiKey;
    }

    const existing = await listLocalLedgerByCampaign(campaignId);
    const existingShas = new Set(
      existing
        .filter((e) => isLocalEntryConsumed(e) || e.status === 'available')
        .flatMap((e) => [e.sha256, e.sha256_raw].filter((s): s is string => Boolean(s)))
    );
    const existingVoNames = existing.filter((e) => e.bucket === 'vo').map((e) => e.filename);

    const item = await classifyLocalSmartFile({
      file,
      relPath,
      forcedBucket,
      videoOnly,
      existingShas,
      existingVoNames,
    });

    let thumbKey: string | undefined;
    let visualDhash: string | undefined;
    if (item.media_kind === 'video') {
      const probed = await probeVideoFile(file, true);
      item.durasi = probed.duration;
      visualDhash = probed.visualDhash;
      if (probed.thumbBlob) {
        thumbKey = makeId('smart_thumb');
        await saveLocalMediaBlob(thumbKey, probed.thumbBlob, `${file.name}.jpg`, 'image/jpeg');
      }
    } else if (item.media_kind === 'audio') {
      item.durasi = await probeAudioDuration(file);
    }

    sess.files.set(item.item_id, { file, thumbKey, visual_dhash: visualDhash });
    sess.summary.items.push(item);
    sess.summary.total_files = sess.summary.items.length;
    sess.summary.processed_files = sess.summary.items.length;
    sess.summary.updated_at = nowIso();
    onProgress?.(100);

    return { ok: true, batch_id: batchId, item };
  },

  async finalizeSmartUpload(
    _campaignId: string,
    batchId: string,
    useAiVision?: boolean
  ): Promise<SmartImportJobSummary> {
    const sess = smartBatchSessions.get(batchId);
    if (!sess) throw new Error('Sesi smart upload tidak ditemukan.');

    const wantVision = Boolean(useAiVision ?? sess.summary.ai_vision_requested);
    const hasKey = resolveDirectApiKeys().length > 0;
    sess.summary.ai_vision_requested = wantVision;
    sess.summary.ai_vision_available = hasKey;

    // Always extract temporal sub-event motion/sharpness/dHash markers locally (works offline too)
    for (const item of sess.summary.items) {
      if (item.media_kind !== 'video' || item.duplicate_of) continue;
      const entry = sess.files.get(item.item_id);
      if (!entry || entry.visual_events?.length) continue;
      try {
        const subInsights = await extractMultiSegmentVideoInsights(
          entry.file,
          item.durasi
        );
        if (subInsights.length > 0) {
          entry.visual_events = subInsights;
          entry.best_moments = computeBestMomentsFromEvents(subInsights, item.durasi);
          const lumaVals = subInsights
            .map((ev) => ev.avg_luma)
            .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
          if (lumaVals.length > 0) {
            entry.avg_luma = Number((lumaVals.reduce((a, b) => a + b, 0) / lumaVals.length).toFixed(3));
          }
          const ocrTokens = Array.from(
            new Set(subInsights.flatMap((ev) => ev.visible_text_ocr || []).filter(Boolean))
          ).slice(0, 12);
          if (ocrTokens.length > 0 && !(entry.visible_text_ocr?.length)) {
            entry.visible_text_ocr = ocrTokens;
          }
          if (subInsights.some((ev) => ev.is_scroll_stopper) && !entry.is_scroll_stopper) {
            entry.is_scroll_stopper = true;
            const firstReason = subInsights.find((ev) => ev.scroll_stop_reason)?.scroll_stop_reason;
            if (firstReason && !entry.scroll_stop_reason) entry.scroll_stop_reason = firstReason;
          }
          if (subInsights.some((ev) => ev.is_packaging_hero) && !entry.is_packaging_hero) {
            entry.is_packaging_hero = true;
          }
          const maxBrandVis = subInsights.reduce(
            (acc, ev) => Math.max(acc, Number(ev.brand_visibility_score || 0)),
            0
          );
          if (maxBrandVis > 0 && (entry.brand_visibility_score ?? 0) < maxBrandVis) {
            entry.brand_visibility_score = maxBrandVis;
          }
          const firstBox = subInsights.find((ev) => ev.brand_focus_box)?.brand_focus_box;
          if (firstBox && !entry.brand_focus_box) {
            entry.brand_focus_box = firstBox;
          }
        }
      } catch {
        // non-blocking
      }
    }

    if (wantVision && !hasKey) {
      sess.summary.ai_warning =
        'API Key Gemini belum diatur — klasifikasi memakai analisis nama file & sub-segmen lokal.';
    } else if (wantVision && hasKey) {
      const camp = await getLocalCampaign(sess.summary.campaign_id).catch(() => undefined);
      const productCtx = camp?.nama_produk || camp?.title || '';
      const briefLine = [
        camp?.hook_text_default ? `Hook default: ${camp.hook_text_default}` : '',
        camp?.cta_text_default ? `CTA: ${camp.cta_text_default}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      // Forced bucket tetap dianalisis vision (bucket pengguna tidak
      // ditimpa di bawah); tanpa ini footage detail pilihan pengguna
      // tidak pernah punya label kemasan utuh bermerek.
      const candidates = sess.summary.items
        .filter((it) => it.media_kind === 'video' && !it.duplicate_of)
        .slice(0, 24);

      for (const item of candidates) {
        const entry = sess.files.get(item.item_id);
        if (!entry) continue;
        try {
          const sampleFracs = Number(item.durasi || 0) >= 2.8 ? [0.12, 0.36, 0.62, 0.86] : [0.18, 0.5, 0.82];
          const frames = await extractVideoFrameBase64List(entry.file, item.durasi, sampleFracs);
          if (frames.length === 0) continue;

          const parts: Array<Record<string, any>> = frames.map((b64) => ({
            inlineData: { mimeType: 'image/jpeg', data: b64 },
          }));
          parts.push({
            text: `Analisis ${frames.length} frame temporal berurutan video "${item.original_name}" untuk produk "${productCtx || 'affiliate'}".${briefLine ? `\nKonteks Brief: ${briefLine}` : ''}
Tentukan:
- media_role: "detail" (close-up produk fisik, permukaan bahan, tekstur kain/serat/ubin/keramik/tile/granit, motif, finishing, label, kemasan — MESKIPUN tanpa orang, tanpa tangan, dan tanpa teks!), "demo" (orang/tangan aktif memakai/mengaplikasikan/memperagakan produk, before-after, tutorial), atau "hybrid" (mencakup keduanya dengan jelas).
- shot_type: "close-up" | "medium" | "wide" | "action".
- visual_summary: deskripsi singkat Bahasa Indonesia maks 12 kata.
- is_scroll_stopper: boolean true jika klip punya visual pembuka kuat (ekspresi/masalah/aksi kontras) yang mampu membuat penonton berhenti scroll di 1.5 detik pertama (Hook).
- scroll_stop_reason: alasan singkat jika is_scroll_stopper=true.
- visible_text_ocr: array teks/merek/label kemasan/name tag yang terbaca jelas di frame.
- brand_visibility_score: angka 0-1 seberapa jelas label merek / kemasan produk terlihat fokus.
- is_packaging_hero: boolean true jika menampilkan kemasan/botol/name tag merek utuh & jelas.
- brand_focus_box: kotak koordinat ternormalisasi {x,y,w,h} (0..1) di sekitar kemasan/label/merek jika terlihat, atau null.
- sub_events: array maks 4 kejadian temporal berurutan [{"start_frac":0.0,"end_frac":0.33,"apex_start_frac":0.08,"apex_end_frac":0.28,"event_label":"...","content_category":"detail_produk|demo_pemakaian|masalah|hasil|kemasan|broll","shot_type":"close-up|medium|action|wide","polarity":"problem|process|payoff|neutral","fit_roles":["opening","before_problem","demo_pemakaian","produk_hero","after_result","closing"],"is_scroll_stopper":false,"is_packaging_hero":false,"brand_visibility_score":0.0,"visible_text_ocr":[],"brand_focus_box":null,"visible_actions":[],"anti_match_tags":[],"usable":true,"quality_score":80,"unboxing_stage":"sealed_package","is_unboxing_reveal":true,"is_product_in_use":false,"human_presence":"hands_or_fingers_only","visible_parts":["kemasan plastik","hangtag","tangan"],"keadaan_produk":"terbungkus","keadaan_produk_keyakinan":0.9,"merek_terbaca":"","warna_dominan_produk":"","varian_label":"","label_bukti_visual":[]}].
- keadaan_produk: "terbungkus"|"dikeluarkan"|"baru_dibuka"|"merek_ditunjukkan"|"dipakai_model"|"detail_bahan"|"lainnya"; keadaan_produk_keyakinan: 0-1; merek_terbaca: teks merek persis terbaca atau ""; warna_dominan_produk: warna terlihat atau ""; varian_label: label varian terlihat atau "". Juga wajib: unboxing_stage (sealed_package|opening_process|product_reveal|full_unboxing_sequence|none), is_unboxing_reveal/is_product_in_use boolean, human_presence (none|hands_or_fingers_only|half_body|full_body), visible_parts array bagian terlihat. Setiap sub_event juga wajib membawa semua field itu untuk event tersebut.
- label_bukti_visual: array id snake_case bukti visual yang benar-benar terlihat per klip dan per sub_event (detail_bahan, detail_jahitan, kemasan_utuh_bermerek, model_kaki_jenjang, karet_pinggang, kantong_ditunjukkan, resleting_ditunjukkan, pilihan_warna, warna_<warna>, dst); kosongkan [] bila tidak ada bukti spesifik, jangan menebak.
- confidence: angka 0.5-0.98.
Kembalikan JSON valid.` + ADDENDUM_PROMPT_VISION_LOKAL,
          });

          const parsed = await callGeminiDirectJson({
            models: CANDIDATE_MODELS,
            parts,
            timeoutMs: 26000,
          });
          const roleRaw = String(parsed?.media_role || '').toLowerCase();
          const roleValid =
            roleRaw === 'detail' || roleRaw === 'demo' || roleRaw === 'hybrid';
          const adaHasilSmart = Boolean(
            parsed &&
              (parsed.visual_summary ||
                (Array.isArray(parsed.sub_events) && parsed.sub_events.length > 0) ||
                parsed.keadaan_produk ||
                parsed.product_state ||
                roleValid)
          );
          if (adaHasilSmart) {
            if (roleValid && !item.forced_bucket) {
              item.media_role = roleRaw as MediaRole;
              item.detected_bucket = roleRaw === 'detail' ? 'detail' : 'demo';
            }
            item.ai_used = true;
            item.confidence = Math.max(0.55, Math.min(0.99, Number(parsed?.confidence || 0.88)));
            const summaryTxt = String(parsed?.visual_summary || '').trim();
            const shotTxt = String(parsed?.shot_type || '').trim();
            if (summaryTxt) {
              entry.visual_summary = summaryTxt;
              item.reasons = [`AI Vision (${roleRaw}): ${summaryTxt}`];
            } else {
              item.reasons = [`AI Vision menganalisis klip (${item.media_role || roleRaw || 'smart'})`];
            }
            if (shotTxt) entry.shot_type = shotTxt;
            if (typeof parsed?.is_scroll_stopper === 'boolean') {
              entry.is_scroll_stopper = parsed.is_scroll_stopper;
            }
            if (parsed?.scroll_stop_reason) {
              entry.scroll_stop_reason = String(parsed.scroll_stop_reason).trim().slice(0, 80);
            }
            if (Array.isArray(parsed?.visible_text_ocr)) {
              entry.visible_text_ocr = parsed.visible_text_ocr
                .map((x: unknown) => String(x || '').trim())
                .filter((x: string) => x.length >= 2)
                .slice(0, 10);
            }
            if (parsed?.brand_visibility_score !== undefined) {
              const bScore = Number(parsed.brand_visibility_score);
              if (Number.isFinite(bScore)) {
                entry.brand_visibility_score = Math.max(0, Math.min(1, Number(bScore.toFixed(2))));
              }
            }
            Object.assign(
              entry,
              petakanFieldVisionSmartLokal(parsed, entry.brand_visibility_score)
            );
            const smartFocusBox = normalizeFocusBox(parsed?.brand_focus_box);
            if (smartFocusBox) entry.brand_focus_box = smartFocusBox;
            Object.assign(entry, petakanFieldKeadaanVisionLokal(parsed));
            // Stempel done hanya bila ada hasil vision nyata; gagal/
            // kosong tetap perlu analisis saat generate.
            if (summaryTxt || parsed?.sub_events?.length || parsed?.keadaan_produk) {
              entry.ai_vision_done = true;
              entry.vision_local_version = LOCAL_VISION_FIELD_VERSION;
            } else {
              entry.ai_vision_done = false;
            }

            if (Array.isArray(parsed?.sub_events) && parsed.sub_events.length > 0) {
              const localPrev = entry.visual_events || [];
              const mergedSubEvents: LocalVisualEvent[] = parsed.sub_events
                .slice(0, 4)
                .map((se: any, seIdx: number) => {
                  const sf = Math.max(0, Math.min(0.95, Number(se?.start_frac) || seIdx * 0.25));
                  const ef = Math.max(sf + 0.05, Math.min(1, Number(se?.end_frac) || (seIdx + 1) * 0.25));
                  const polRaw = String(se?.polarity || 'neutral').toLowerCase();
                  const polarity: LocalVisualEvent['polarity'] =
                    polRaw === 'problem' || polRaw === 'process' || polRaw === 'payoff'
                      ? polRaw
                      : 'neutral';
                  const fallbackPixel = localPrev[Math.min(seIdx, Math.max(0, localPrev.length - 1))];
                  const evOcr = Array.isArray(se?.visible_text_ocr)
                    ? se.visible_text_ocr.map((x: unknown) => String(x || '').trim()).filter((x: string) => x.length >= 2).slice(0, 8)
                    : undefined;
                  const evFocus = normalizeFocusBox(se?.brand_focus_box);
                  const evBrandVis = Number(se?.brand_visibility_score);
                  const rawApexS = Number(se?.apex_start_frac);
                  const rawApexE = Number(se?.apex_end_frac);
                  const apexS = Number.isFinite(rawApexS)
                    ? Math.max(sf, Math.min(ef - 0.04, rawApexS))
                    : fallbackPixel?.apex_start_frac;
                  const apexE = Number.isFinite(rawApexE)
                    ? Math.min(ef, Math.max((apexS ?? sf) + 0.05, rawApexE))
                    : fallbackPixel?.apex_end_frac;
                  return {
                    start_frac: Number(sf.toFixed(2)),
                    end_frac: Number(ef.toFixed(2)),
                    ...(apexS !== undefined ? { apex_start_frac: Number(apexS.toFixed(2)) } : {}),
                    ...(apexE !== undefined ? { apex_end_frac: Number(apexE.toFixed(2)) } : {}),
                    event_label: String(se?.event_label || summaryTxt || item.original_name).trim(),
                    shot_type: String(se?.shot_type || shotTxt || 'medium').trim(),
                    polarity,
                    motion_score: fallbackPixel?.motion_score ?? (se?.shot_type === 'action' ? 0.65 : 0.38),
                    ...(fallbackPixel?.sharpness_score !== undefined ? { sharpness_score: fallbackPixel.sharpness_score } : {}),
                    ...(fallbackPixel?.dhash ? { dhash: fallbackPixel.dhash } : {}),
                    ...(se?.content_category ? { content_category: String(se.content_category).trim() } : {}),
                    ...(Array.isArray(se?.fit_roles) ? { fit_roles: se.fit_roles.map((r: unknown) => String(r).trim()).filter(Boolean).slice(0, 5) } : {}),
                    ...(typeof se?.is_scroll_stopper === 'boolean' ? { is_scroll_stopper: se.is_scroll_stopper } : {}),
          ...(Number.isFinite(Number(se?.scroll_stop_score)) ? { scroll_stop_score: Math.max(0, Math.min(1, Number(se.scroll_stop_score))) } : {}),
          ...(Array.isArray(se?.visible_parts) ? { visible_parts: se.visible_parts.map((p: unknown) => String(p).trim().toLowerCase()).filter(Boolean).slice(0, 6) } : {}),
                    ...petakanFieldVisionSmartLokal(se),
                    ...(Number.isFinite(evBrandVis) ? { brand_visibility_score: Math.max(0, Math.min(1, Number(evBrandVis.toFixed(2)))) } : {}),
                    ...(evOcr?.length ? { visible_text_ocr: evOcr } : {}),
                    ...(evFocus ? { brand_focus_box: evFocus } : {}),
                    ...(Array.isArray(se?.visible_actions) ? { visible_actions: se.visible_actions.map((a: unknown) => String(a).trim()).filter(Boolean).slice(0, 5) } : {}),
                    ...(Array.isArray(se?.anti_match_tags) ? { anti_match_tags: se.anti_match_tags.map((a: unknown) => String(a).trim()).filter(Boolean).slice(0, 4) } : {}),
                    ...petakanFieldKeadaanVisionLokal(se),
                    ...(typeof se?.usable === 'boolean' ? { usable: se.usable } : {}),
                  };
                });
              if (mergedSubEvents.length > 0) {
                entry.visual_events = mergedSubEvents;
              }
            }
          }
        } catch (err: any) {
          sess.summary.ai_warning =
            sess.summary.ai_warning ||
            err?.message ||
            'Sebagian klip diklasifikasikan dengan heuristik nama file.';
        }
      }
    }

    sess.summary.status = 'ready';
    sess.summary.updated_at = nowIso();
    return sess.summary;
  },

  async getSmartJob(_campaignId: string, batchId: string): Promise<SmartImportJobSummary> {
    const sess = smartBatchSessions.get(batchId);
    if (!sess) throw new Error('Sesi smart import tidak ditemukan.');
    return sess.summary;
  },

  async discardSmartJob(_campaignId: string, batchId: string) {
    const sess = smartBatchSessions.get(batchId);
    if (sess) {
      for (const f of sess.files.values()) {
        if (f.thumbKey) await deleteLocalMediaBlob(f.thumbKey);
      }
      smartBatchSessions.delete(batchId);
    }
    return { ok: true };
  },

  async commitSmartImport(
    campaignId: string,
    payload: { batch_id: string; skip_duplicate: boolean; decisions: SmartCommitDecision[] }
  ): Promise<SmartCommitResult> {
    const sess = smartBatchSessions.get(payload.batch_id);
    if (!sess) throw new Error('Sesi smart import tidak ditemukan.');

    const byBucket: Record<AssetBucket | 'script', number> = {
      vo: 0,
      detail: 0,
      demo: 0,
      umum: 0,
      bgm: 0,
      script: 0,
    };
    let committed = 0;
    let skippedDup = 0;

    const existing = await listLocalLedgerByCampaign(campaignId);
    const existingBySha = new Map<string, LocalLedgerRecord>();
    for (const e of existing) {
      if (e.sha256) existingBySha.set(e.sha256, e);
      if (e.sha256_raw) existingBySha.set(e.sha256_raw, e);
    }

    for (const dec of payload.decisions) {
      if (dec.final_bucket === 'ignore') continue;
      const item = sess.summary.items.find((i) => i.item_id === dec.item_id);
      const fileEntry = sess.files.get(dec.item_id);
      if (!item || !fileEntry) continue;

      const bucket: AssetBucket = dec.final_bucket === 'script' ? 'vo' : dec.final_bucket;
      const dup = existingBySha.get(item.sha256);
      if (dup) {
        if (!isLocalEntryConsumed(dup)) {
          if (dup.status === 'reserved') {
            await detachLocalEntryFromDraftVideo(campaignId, dup);
            dup.status = 'available';
            dup.assigned_video_id = null;
            dup.reserved_at = null;
          }
          if (dup.bucket !== bucket) {
            dup.bucket = bucket;
            dup.media_role = dec.media_role || (bucket === 'detail' || bucket === 'demo' ? bucket : dup.media_role);
            await saveLocalLedgerEntry(dup);
            byBucket[dec.final_bucket]++;
            committed++;
            continue;
          }
        }
        if (payload.skip_duplicate) {
          skippedDup++;
          continue;
        }
      }

      const mediaKey = makeId(`media_${bucket}`);
      await saveLocalMediaBlob(
        mediaKey,
        fileEntry.file,
        fileEntry.file.name,
        fileEntry.file.type || 'application/octet-stream'
      );

      const rec: LocalLedgerRecord = {
        id: makeId('led'),
        campaign_id: campaignId,
        sha256: item.sha256,
        sha256_raw: item.sha256,
        filename: item.original_name,
        bucket,
        media_role: dec.media_role || item.media_role,
        status: 'available',
        durasi: item.durasi,
        size_bytes: item.size_bytes,
        media_key: mediaKey,
        thumb_key: fileEntry.thumbKey,
        visual_summary: fileEntry.visual_summary,
        shot_type: fileEntry.shot_type,
        visible_text_ocr: fileEntry.visible_text_ocr,
        brand_visibility_score: fileEntry.brand_visibility_score,
        is_packaging_hero: fileEntry.is_packaging_hero,
        is_scroll_stopper: fileEntry.is_scroll_stopper,
        scroll_stop_reason: fileEntry.scroll_stop_reason,
        brand_focus_box: fileEntry.brand_focus_box,
        visual_dhash: fileEntry.visual_dhash,
        avg_luma: fileEntry.avg_luma,
        visual_events: fileEntry.visual_events,
        best_moments: fileEntry.best_moments,
        ai_vision_done: fileEntry.ai_vision_done,
        vision_local_version: fileEntry.vision_local_version,
        keadaan_produk: fileEntry.keadaan_produk,
        keadaan_produk_keyakinan: fileEntry.keadaan_produk_keyakinan,
        merek_terbaca: fileEntry.merek_terbaca,
        warna_dominan_produk: fileEntry.warna_dominan_produk,
        varian_label: fileEntry.varian_label,
        human_presence: fileEntry.human_presence,
        visible_parts: fileEntry.visible_parts,
        unboxing_stage: fileEntry.unboxing_stage as any,
        is_unboxing_reveal: fileEntry.is_unboxing_reveal,
        is_product_in_use: fileEntry.is_product_in_use,
        label_bukti_visual: fileEntry.label_bukti_visual,
        added_at: nowIso(),
        usage_render_count: 0,
        last_rendered_video_id: null,
      };
      await saveLocalLedgerEntry(rec);
      existingBySha.set(item.sha256, rec);
      byBucket[dec.final_bucket]++;
      committed++;
    }

    smartBatchSessions.delete(payload.batch_id);
    return {
      ok: true,
      committed_count: committed,
      skipped_duplicates: skippedDup,
      scripts_linked: byBucket.script,
      learned_hints_count: 0,
      by_bucket: byBucket,
    };
  },

  smartPreviewUrl(_campaignId: string, batchId: string, itemId: string, _kind: 'thumb' | 'audio'): string {
    const sess = smartBatchSessions.get(batchId);
    const f = sess?.files.get(itemId);
    if (f?.thumbKey) return getCachedObjectUrlByMediaKey(f.thumbKey);
    return '';
  },

  // Auto-Pair & Videos
  async previewAutoPair(
    campaignId: string,
    params: {
      min_detail?: number;
      min_demo?: number;
      rasio_durasi_min?: number;
      wajib_detail_dan_demo?: boolean;
      maks_video?: number | null;
      footage_mode?: FootageMode;
      allow_preflight_override?: boolean;
    }
  ): Promise<AutoPairPreview> {
    const [campaign, ledger, videos] = await Promise.all([
      getLocalCampaign(campaignId),
      listLocalLedgerByCampaign(campaignId),
      listLocalVideosByCampaign(campaignId),
    ]);
    if (!campaign) throw new Error('Campaign tidak ditemukan.');
    return buildLocalAutoPairPreview(campaign, ledger, videos, params);
  },

  async runAutoPair(
    campaignId: string,
    params: {
      min_detail?: number;
      min_demo?: number;
      rasio_durasi_min?: number;
      wajib_detail_dan_demo?: boolean;
      maks_video?: number | null;
      footage_mode?: FootageMode;
      allow_preflight_override?: boolean;
    }
  ): Promise<{ created: VideoUnitSummary[]; preview: AutoPairPreview }> {
    const [campaign, ledger, existingVideos] = await Promise.all([
      getLocalCampaign(campaignId),
      listLocalLedgerByCampaign(campaignId),
      listLocalVideosByCampaign(campaignId),
    ]);
    if (!campaign) throw new Error('Campaign tidak ditemukan.');

    const preview = buildLocalAutoPairPreview(campaign, ledger, existingVideos, params);
    if (
      !params?.allow_preflight_override &&
      preview.preflight_gate?.status === 'blocked' &&
      preview.ringkasan.vo_tersedia > 0
    ) {
      throw new Error(
        preview.preflight_gate.blocking_issues[0] ||
          'Mode 2 kategori footage wajib memiliki minimal 1 klip Demo dan 1 klip Detail yang layak pakai.'
      );
    }
    const created: VideoUnitSummary[] = [];

    for (let i = 0; i < preview.siap_dibuat.length; i++) {
      const plan = preview.siap_dibuat[i];
      const existing = plan.existing_video_id
        ? existingVideos.find((v) => v.id === plan.existing_video_id)
        : undefined;

      const vidId = existing?.id || makeId('vid');
      const proyekKey = existing?.proyek_key || `${campaignId}__${vidId}`;
      const voRec = plan.vo as LocalLedgerRecord;
      const title =
        existing?.title ||
        formatConsistentScriptTitle({
          order: existingVideos.length + created.length + 1,
          rawTitle: stripOrderAndExt(plan.vo.filename),
        });

      const videoRec: LocalVideoRecord = {
        id: vidId,
        campaign_id: campaignId,
        proyek_key: proyekKey,
        title,
        order: existing?.order || existingVideos.length + created.length + 1,
        vo_file: plan.vo.filename,
        skrip_file: plan.skrip_file,
        vo_entry_id: plan.vo.id,
        detail_files: plan.detail.map((d) => d.filename),
        demo_files: plan.demo.map((d) => d.filename),
        umum_files: plan.umum.map((u) => u.filename),
        detail_entry_ids: plan.detail.map((d) => d.id),
        demo_entry_ids: plan.demo.map((d) => d.id),
        umum_entry_ids: plan.umum.map((u) => u.id),
        script_text: existing?.script_text || voRec.script_text,
        srt_text: existing?.srt_text || voRec.srt_text,
        blueprint: existing?.blueprint || voRec.blueprint,
        footage_mode: plan.mode_used,
        pairing_strategy: plan.pairing_strategy,
        segment_slice_index: plan.segment_slice_index,
        segment_slice_total: plan.segment_slice_total,
        shared_entry_ids: plan.shared_entry_ids,
        virtual_punch_in_detail: plan.virtual_punch_in_detail,
        created_at: existing?.created_at || nowIso(),
        updated_at: nowIso(),
        status: 'draft_timeline',
        has_vo: true,
        has_detail: plan.detail.length > 0,
        has_demo: plan.demo.length > 0,
        has_rencana: true,
        has_output: Boolean(existing?.has_output),
        is_consumed: false,
        vo_durasi: plan.target_durasi,
        footage_durasi_total: plan.total_durasi_footage,
        peringatan: [],
        slot_count: 0,
      };

      await saveLocalVideo(videoRec);
      // Reserve non-shared assets cleanly (can still be released/re-uploaded while usage_render_count === 0)
      const sharedSet = new Set(plan.shared_entry_ids || []);
      const reserveIds = [
        plan.vo.id,
        ...plan.detail.map((d) => d.id),
        ...plan.demo.map((d) => d.id),
        ...plan.umum.map((u) => u.id),
      ].filter((id) => Boolean(id) && !sharedSet.has(id));
      const tsRes = nowIso();
      for (const rId of reserveIds) {
        const rec = ledger.find((l) => l.id === rId);
        if (rec && rec.status === 'available') {
          rec.status = 'reserved';
          rec.assigned_video_id = vidId;
          rec.reserved_at = tsRes;
          await saveLocalLedgerEntry(rec);
        }
      }
      // Force rebuild timeline so newly paired footage populates slots immediately
      await deleteLocalRencanaRecord(proyekKey);
      const { rencana } = await ensureRencanaForLocalVideo(campaign, videoRec, ledger);
      videoRec.slot_count = rencana.slot.length;
      await saveLocalVideo(videoRec);
      created.push(videoRec);
    }

    return { created, preview };
  },

  async createManualVideo(
    campaignId: string,
    payload: {
      title?: string | null;
      vo_entry_id?: string | null;
      detail_entry_ids: string[];
      demo_entry_ids: string[];
      umum_entry_ids: string[];
      notes?: string;
    }
  ): Promise<VideoUnitSummary> {
    const [campaign, ledger, existingVideos] = await Promise.all([
      getLocalCampaign(campaignId),
      listLocalLedgerByCampaign(campaignId),
      listLocalVideosByCampaign(campaignId),
    ]);
    if (!campaign) throw new Error('Campaign tidak ditemukan.');

    const byId = new Map(ledger.map((l) => [l.id, l]));
    const vo = payload.vo_entry_id ? byId.get(payload.vo_entry_id) : undefined;
    const details = payload.detail_entry_ids.map((id) => byId.get(id)).filter((x): x is LocalLedgerRecord => Boolean(x));
    const demos = payload.demo_entry_ids.map((id) => byId.get(id)).filter((x): x is LocalLedgerRecord => Boolean(x));
    const umums = payload.umum_entry_ids.map((id) => byId.get(id)).filter((x): x is LocalLedgerRecord => Boolean(x));

    const vidId = makeId('vid');
    const proyekKey = `${campaignId}__${vidId}`;
    const order = existingVideos.length + 1;
    const videoRec: LocalVideoRecord = {
      id: vidId,
      campaign_id: campaignId,
      proyek_key: proyekKey,
      title: payload.title || formatConsistentScriptTitle({ order, rawTitle: vo?.filename || `Video ${order}` }),
      order,
      vo_file: vo?.filename || null,
      skrip_file: vo?.script_file || null,
      vo_entry_id: vo?.id || null,
      detail_files: details.map((d) => d.filename),
      demo_files: demos.map((d) => d.filename),
      umum_files: umums.map((u) => u.filename),
      detail_entry_ids: details.map((d) => d.id),
      demo_entry_ids: demos.map((d) => d.id),
      umum_entry_ids: umums.map((u) => u.id),
      script_text: vo?.script_text,
      srt_text: vo?.srt_text,
      blueprint: vo?.blueprint,
      notes: payload.notes,
      status: details.length + demos.length + umums.length > 0 ? 'draft_timeline' : 'menunggu_bahan',
      has_vo: Boolean(vo),
      has_detail: details.length > 0,
      has_demo: demos.length > 0,
      has_rencana: false,
      has_output: false,
      is_consumed: false,
      vo_durasi: vo?.durasi || null,
      footage_durasi_total: [...details, ...demos, ...umums].reduce((a, b) => a + (b.durasi || 0), 0),
      peringatan: [],
      slot_count: 0,
      created_at: nowIso(),
      updated_at: nowIso(),
    };

    await saveLocalVideo(videoRec);
    await ensureRencanaForLocalVideo(campaign, videoRec, ledger);
    return videoRec;
  },

  async updateVideoMeta(
    _campaignId: string,
    videoId: string,
    patch: {
      title?: string;
      marked_ready?: boolean;
      strategi_hook?: string;
      strategi_cta?: string;
      gaya_edit?: EditStylePreset;
      hook_text_override?: string | null;
    }
  ): Promise<VideoUnitSummary> {
    const v = await getLocalVideoById(videoId);
    if (!v) throw new Error('Video unit tidak ditemukan.');
    Object.assign(v, patch);
    if (patch.marked_ready !== undefined) {
      v.status = patch.marked_ready ? (v.has_output ? 'selesai' : 'siap_ekspor') : 'draft_timeline';
    }
    v.updated_at = nowIso();
    await saveLocalVideo(v);
    return v;
  },

  async createHookVariants(
    campaignId: string,
    videoId: string,
    payload: {
      count?: number;
      variants?: Array<{
        title?: string;
        hook_text_override?: string | null;
        strategi_hook?: string;
        gaya_edit?: EditStylePreset;
      }>;
    }
  ) {
    const base = await getLocalVideoById(videoId);
    const campaign = await getLocalCampaign(campaignId);
    if (!base || !campaign) throw new Error('Video dasar tidak ditemukan.');
    const existing = await listLocalVideosByCampaign(campaignId);
    const ledger = await listLocalLedgerByCampaign(campaignId);
    const list: Array<{
      title?: string;
      hook_text_override?: string | null;
      strategi_hook?: string;
      gaya_edit?: EditStylePreset;
    }> = payload.variants?.length
      ? payload.variants
      : Array.from({ length: Math.max(1, payload.count || 2) }).map((_, i) => ({
          title: `${base.title} (Hook V${i + 2})`,
        }));

    const created: VideoUnitSummary[] = [];
    for (let i = 0; i < list.length; i++) {
      const varSpec = list[i];
      const newId = makeId('vid');
      const proyekKey = `${campaignId}__${newId}`;
      const clone: LocalVideoRecord = {
        ...base,
        id: newId,
        proyek_key: proyekKey,
        title: varSpec.title || `${base.title} (V${i + 2})`,
        order: existing.length + created.length + 1,
        hook_text_override: varSpec.hook_text_override ?? base.hook_text_override,
        strategi_hook: varSpec.strategi_hook ?? base.strategi_hook,
        gaya_edit: varSpec.gaya_edit ?? base.gaya_edit,
        variant_of: base.id,
        is_variant: true,
        has_output: false,
        output_file: null,
        output_path: null,
        final_media_key: undefined,
        preview_media_key: undefined,
        status: 'draft_timeline',
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      await saveLocalVideo(clone);
      await ensureRencanaForLocalVideo(campaign, clone, ledger);
      created.push(clone);
    }
    return { ok: true, created };
  },

  async reorderVideos(campaignId: string, videoIds: string[]) {
    const videos = await listLocalVideosByCampaign(campaignId);
    const map = new Map(videos.map((v) => [v.id, v]));
    const updated: LocalVideoRecord[] = [];
    videoIds.forEach((id, idx) => {
      const v = map.get(id);
      if (v) {
        v.order = idx + 1;
        updated.push(v);
        map.delete(id);
      }
    });
    for (const rest of map.values()) {
      rest.order = updated.length + 1;
      updated.push(rest);
    }
    await Promise.all(updated.map((v) => saveLocalVideo(v)));
    return { videos: updated };
  },

  async deleteOrReleaseVideo(campaignId: string, videoId: string) {
    const v = await getLocalVideoById(videoId);
    if (!v) return { ok: true, released_to_bank: 0, permanently_consumed: false };

    const q = await getLocalQueueState();
    const filteredJobs = q.jobs.filter(
      (j) => !(j.campaign_id === (v.campaign_id || campaignId) && j.video_id === videoId && j.status !== 'running')
    );
    if (filteredJobs.length !== q.jobs.length) {
      q.jobs = filteredJobs;
      if (!q.jobs.some((j) => j.status === 'queued') && !q.active_job_id) {
        q.status = 'idle';
      }
      q.updated_at = nowIso();
      await saveLocalQueueState(q);
      emitQueueUpdate(q);
    }

    if (v.preview_media_key) await deleteLocalMediaBlob(v.preview_media_key);
    if (v.final_media_key) await deleteLocalMediaBlob(v.final_media_key);
    if (v.cover_media_key) await deleteLocalMediaBlob(v.cover_media_key);
    if (Array.isArray(v.output_versions)) {
      for (const ver of v.output_versions) {
        if (ver.media_key) await deleteLocalMediaBlob(ver.media_key);
        if (ver.output_path && ver.output_path.startsWith('render_')) {
          await deleteLocalMediaBlob(ver.output_path);
        }
        if (ver.rencana_snapshot_file) {
          await deleteLocalRencanaRecord(ver.rencana_snapshot_file);
        }
      }
    }

    let released = 0;
    let hasConsumed = false;
    if (!v.is_variant && !v.variant_of) {
      const ledger = await listLocalLedgerByCampaign(v.campaign_id || campaignId);
      const assigned = ledger.filter((e) => e.assigned_video_id === videoId);
      hasConsumed = assigned.some((e) => e.status === 'consumed');
      for (const entry of assigned) {
        if (hasConsumed) {
          entry.status = 'consumed';
          entry.consumed_at = entry.consumed_at || nowIso();
          await saveLocalLedgerEntry(entry);
        } else {
          entry.status = 'available';
          entry.assigned_video_id = null;
          entry.reserved_at = null;
          await saveLocalLedgerEntry(entry);
          released++;
        }
      }
    }

    await deleteLocalRencanaRecord(v.proyek_key);
    await deleteLocalVideo(videoId);
    return { ok: true, released_to_bank: released, permanently_consumed: hasConsumed };
  },

  async getVideoNeighbors(campaignId: string, videoId: string) {
    const videos = await listLocalVideosByCampaign(campaignId);
    const idx = videos.findIndex((v) => v.id === videoId);
    const current = videos[Math.max(0, idx)];
    if (!current) throw new Error('Video tidak ditemukan.');
    return {
      current,
      prev: idx > 0 ? videos[idx - 1] : null,
      next: idx >= 0 && idx < videos.length - 1 ? videos[idx + 1] : null,
      next_unready: videos.find((v, i) => i !== idx && !v.marked_ready && v.status !== 'selesai') || null,
      index: Math.max(0, idx),
      total: videos.length,
    };
  },

  // Timeline Editor & Rencana
  async getRencana(proyekKey: string): Promise<RencanaResponse> {
    const video = await getLocalVideoByProyekKey(proyekKey);
    if (!video) throw new Error('Proyek video tidak ditemukan di penyimpanan lokal.');
    const canonicalKey = video.proyek_key;
    const campaign = await getLocalCampaign(video.campaign_id);
    if (!campaign) throw new Error('Campaign tidak ditemukan.');
    const ledger = await listLocalLedgerByCampaign(campaign.id);

    const { rencana, validasi } = await ensureRencanaForLocalVideo(campaign, video, ledger);

    // Asynchronously extract slot frame thumbnails if not cached yet
    const binding = getProyekMediaBinding(canonicalKey);
    if (binding) {
      void (async () => {
        for (const slot of rencana.slot.slice(0, 12)) {
          const tKey = `${slot.video_id}:${slot.sumber_mulai.toFixed(2)}`;
          if (binding.thumbKeys[tKey]) continue;
          const mediaKey = binding.sourceVideoKeys[Number(slot.video_id)];
          if (!mediaKey) continue;
          const blob = await getLocalMediaBlob(mediaKey);
          if (!blob) continue;
          const frameBlob = await extractVideoFrameAtTime(blob, slot.sumber_mulai);
          if (frameBlob) {
            const storedThumbKey = makeId('slot_thumb');
            await saveLocalMediaBlob(storedThumbKey, frameBlob, `${tKey}.jpg`, 'image/jpeg');
            binding.thumbKeys[tKey] = storedThumbKey;
          }
        }
      })();
    }

    const voEntry = video.vo_entry_id ? ledger.find((l) => l.id === video.vo_entry_id) : undefined;
    const mediaVideos = (rencana.video_sumber || []).map((vs) => ({
      file: vs.file,
      durasi: vs.durasi,
    }));

    return {
      proyek: canonicalKey,
      has_rencana: true,
      has_output: Boolean(video.has_output),
      output_file: video.output_file || null,
      media: {
        audio: voEntry ? [{ file: voEntry.filename, durasi: voEntry.durasi }] : [],
        video: mediaVideos,
        skrip: {
          file: video.skrip_file || null,
          teks: video.script_text || voEntry?.script_text || null,
        },
      },
      rencana,
      validasi,
    };
  },

  async uploadEditorMedia(
    proyekKey: string,
    jenis: 'audio' | 'video' | 'skrip',
    file: File,
    bucket?: 'detail' | 'demo' | 'umum',
    onProgress?: (pct: number) => void
  ) {
    const video = await getLocalVideoByProyekKey(proyekKey);
    if (!video) throw new Error('Proyek video tidak ditemukan.');
    const canonicalKey = video.proyek_key;
    const campaign = await getLocalCampaign(video.campaign_id);
    if (!campaign) throw new Error('Campaign tidak ditemukan.');

    const targetBucket: AssetBucket = jenis === 'audio' ? 'vo' : bucket || 'demo';
    await this.uploadBankAsset(campaign.id, targetBucket, file, false, onProgress, targetBucket === 'vo' ? undefined : targetBucket);

    const ledger = await listLocalLedgerByCampaign(campaign.id);
    const newest = ledger[ledger.length - 1];
    if (newest) {
      if (jenis === 'audio') {
        video.vo_entry_id = newest.id;
        video.vo_file = newest.filename;
        video.vo_durasi = newest.durasi;
        video.has_vo = true;
      } else if (jenis === 'video') {
        if (targetBucket === 'detail') {
          video.detail_entry_ids.push(newest.id);
          video.detail_files.push(newest.filename);
          video.has_detail = true;
        } else if (targetBucket === 'demo') {
          video.demo_entry_ids.push(newest.id);
          video.demo_files.push(newest.filename);
          video.has_demo = true;
        } else {
          video.umum_entry_ids.push(newest.id);
          video.umum_files.push(newest.filename);
        }
        video.footage_durasi_total = Number(
          ((video.footage_durasi_total || 0) + Number(newest.durasi || 0)).toFixed(2)
        );
        if (video.status === 'menunggu_bahan' || video.status === 'siap_proses') {
          video.status = 'draft_timeline';
        }
      } else if (jenis === 'skrip') {
        video.script_text = newest.script_text || (await file.text());
      }
      await saveLocalVideo(video);
      await deleteLocalRencanaRecord(canonicalKey);
      await ensureRencanaForLocalVideo(campaign, video, ledger);
    }

    return { ok: true, file: file.name, ukuran: file.size };
  },

  async deleteEditorMedia(proyekKey: string, nama: string) {
    const video = await getLocalVideoByProyekKey(proyekKey);
    if (!video) throw new Error('Proyek video tidak ditemukan.');
    const campaign = await getLocalCampaign(video.campaign_id);
    if (!campaign) throw new Error('Campaign tidak ditemukan.');

    const target = String(nama || '').trim();
    const targetLower = target.toLowerCase();

    if (video.vo_file && video.vo_file.toLowerCase() === targetLower) {
      video.vo_entry_id = null;
      video.vo_file = null;
      video.vo_durasi = null;
      video.has_vo = false;
    } else {
      const filterPairs = (files: string[], ids: string[]) => {
        const nextFiles: string[] = [];
        const nextIds: string[] = [];
        for (let i = 0; i < files.length; i++) {
          if (files[i].toLowerCase() !== targetLower) {
            nextFiles.push(files[i]);
            if (ids[i]) nextIds.push(ids[i]);
          }
        }
        return { nextFiles, nextIds };
      };
      const dRes = filterPairs(video.detail_files || [], video.detail_entry_ids || []);
      const dmRes = filterPairs(video.demo_files || [], video.demo_entry_ids || []);
      const uRes = filterPairs(video.umum_files || [], video.umum_entry_ids || []);

      video.detail_files = dRes.nextFiles;
      video.detail_entry_ids = dRes.nextIds;
      video.demo_files = dmRes.nextFiles;
      video.demo_entry_ids = dmRes.nextIds;
      video.umum_files = uRes.nextFiles;
      video.umum_entry_ids = uRes.nextIds;
    }

    video.has_detail = video.detail_files.length > 0;
    video.has_demo = video.demo_files.length > 0;
    const totalClips = video.detail_entry_ids.length + video.demo_entry_ids.length + video.umum_entry_ids.length;
    const ledger = await listLocalLedgerByCampaign(campaign.id);
    const byId = new Map(ledger.map((l) => [l.id, l]));
    const sumDur = [...video.detail_entry_ids, ...video.demo_entry_ids, ...video.umum_entry_ids]
      .map((id) => Number(byId.get(id)?.durasi || 0))
      .reduce((a, b) => a + b, 0);
    video.footage_durasi_total = Number(sumDur.toFixed(2));
    if (totalClips === 0) {
      video.status = 'menunggu_bahan';
    }
    video.updated_at = nowIso();
    await saveLocalVideo(video);
    await deleteLocalRencanaRecord(video.proyek_key);
    await ensureRencanaForLocalVideo(campaign, video, ledger);
    return { ok: true };
  },

  async saveSkrip(proyekKey: string, teks: string) {
    const video = await getLocalVideoByProyekKey(proyekKey);
    if (video) {
      video.script_text = teks;
      video.updated_at = nowIso();
      await saveLocalVideo(video);
    }
    return { ok: true };
  },

  async transkripVo(proyekKey: string) {
    const video = await getLocalVideoByProyekKey(proyekKey);
    if (!video) throw new Error('Proyek video tidak ditemukan.');
    const campaign = await getLocalCampaign(video.campaign_id);
    const ledger = campaign ? await listLocalLedgerByCampaign(campaign.id) : [];
    const voEntry = video.vo_entry_id ? ledger.find((l) => l.id === video.vo_entry_id) || null : null;
    const voBlob = voEntry?.media_key ? await getLocalMediaBlob(voEntry.media_key) : null;

    const existingScript = String(video.script_text || voEntry?.script_text || '').trim();
    const existingCues = parseSrtCues(video.srt_text || voEntry?.srt_text);

    if (voBlob && resolveDirectApiKeys().length > 0) {
      try {
        const audioB64 = await blobToBase64Raw(voBlob);
        const cleanMime = (voBlob.type || 'audio/wav').split(';')[0].trim() || 'audio/wav';
        const parsed = await callGeminiDirectJson({
          models: AUDIO_ANALYSIS_MODELS,
          timeoutMs: 50000,
          parts: [
            { inlineData: { mimeType: cleanMime, data: audioB64 } },
            {
              text: `Transkripsikan rekaman Voice Over Bahasa Indonesia ini kata per kata secara akurat untuk video vertikal affiliate.
Pecah menjadi segmen kalimat pendek (3-7 kata per segmen) dengan estimasi timestamp mulai & akhir dalam detik.
Kembalikan JSON valid:
{
  "teks_transkrip": "seluruh naskah transkrip lengkap...",
  "segmen": [
    {"mulai": 0.0, "akhir": 1.8, "teks": "Kalimat pendek pertama", "peran_alur": "hook"}
  ]
}`,
            },
          ],
        });

        const transcript = String(parsed?.teks_transkrip || '').trim();
        const segRaw: Array<{ mulai?: number; akhir?: number; teks?: string; peran_alur?: string }> =
          Array.isArray(parsed?.segmen) ? parsed.segmen : [];

        if (transcript) {
          const audioDur = Number(video.vo_durasi || (await probeAudioDuration(voBlob)) || 15);
          let segmen = segRaw
            .filter((s) => String(s?.teks || '').trim())
            .map((s) => ({
              mulai: Math.max(0, Number(s.mulai || 0)),
              akhir: Math.max(0.3, Number(s.akhir || 0)),
              teks: String(s.teks || '').trim(),
              peran_alur: s.peran_alur ? String(s.peran_alur) : undefined,
            }));

          let srtText = '';
          const energy = await analyzeAudioSpeechIntervals(voBlob).catch(() => null);
          if (segmen.length > 0 && segmen.every((s) => s.akhir > s.mulai)) {
            const alignedCues = realignCuesToSpeechIntervals(
              segmen.map((s, idx) => ({
                index: idx + 1,
                start: s.mulai,
                end: s.akhir,
                text: s.teks,
              })),
              energy,
              energy?.duration || audioDur
            );
            segmen = alignedCues.map((c, idx) => ({
              mulai: c.start,
              akhir: c.end,
              teks: c.text,
              peran_alur: segmen[idx]?.peran_alur,
            }));
            srtText =
              segmen
                .map(
                  (s, i) =>
                    `${i + 1}\n${formatSrtTimestampClient(s.mulai)} --> ${formatSrtTimestampClient(s.akhir)}\n${s.teks}`
                )
                .join('\n\n') + '\n';
          } else {
            const built = buildAudioEnergyAlignedSrt({
              scriptText: transcript,
              durationSec: energy?.duration || audioDur,
              intervals: energy?.intervals,
              silences: energy?.silences,
              maxWordsPerCue: 6,
            });
            srtText = built.srtText;
            segmen = parseSrtCues(srtText).map((c) => ({
              mulai: c.start,
              akhir: c.end,
              teks: c.text,
              peran_alur: undefined,
            }));
          }

          video.srt_text = srtText;
          if (!existingScript) video.script_text = transcript;
          video.updated_at = nowIso();
          await saveLocalVideo(video);
          if (campaign) {
            await deleteLocalRencanaRecord(video.proyek_key);
            await ensureRencanaForLocalVideo(campaign, video, ledger);
          }

          const sim = existingScript ? computeWordSimilarity(existingScript, transcript) : 1;
          return {
            ok: true,
            teks_transkrip: transcript,
            sumber: 'gemini_audio',
            status: existingScript && sim < 0.55 ? 'berbeda' : 'sinkron',
            kemiripan_skrip: sim,
            peringatan:
              existingScript && sim < 0.55
                ? 'Teks VO agak berbeda dengan naskah tersimpan. Periksa dan simpan jika ingin memperbarui.'
                : null,
            segmen,
          };
        }
      } catch (err: any) {
        // Fallback below if Gemini transcription fails
        const energy = await analyzeAudioSpeechIntervals(voBlob).catch(() => null);
        if (existingScript && energy?.intervals?.length) {
          const built = buildAudioEnergyAlignedSrt({
            scriptText: existingScript,
            durationSec: energy.duration,
            intervals: energy.intervals,
            silences: energy.silences,
            maxWordsPerCue: 6,
          });
          video.srt_text = built.srtText;
          await saveLocalVideo(video);
          const cues = parseSrtCues(built.srtText);
          return {
            ok: true,
            teks_transkrip: existingScript,
            sumber: 'energi_audio_lokal',
            status: 'sinkron',
            kemiripan_skrip: 1,
            peringatan: err?.message || 'Transkrip Gemini gagal, disinkronkan via jeda audio lokal.',
            segmen: cues.map((c) => ({ mulai: c.start, akhir: c.end, teks: c.text })),
          };
        }
      }
    }

    if (voBlob && existingScript) {
      const energy = await analyzeAudioSpeechIntervals(voBlob).catch(() => null);
      if (energy?.intervals?.length) {
        const built = buildAudioEnergyAlignedSrt({
          scriptText: existingScript,
          durationSec: energy.duration,
          intervals: energy.intervals,
          silences: energy.silences,
          maxWordsPerCue: 6,
        });
        video.srt_text = built.srtText;
        await saveLocalVideo(video);
        const cues = parseSrtCues(built.srtText);
        return {
          ok: true,
          teks_transkrip: existingScript,
          sumber: 'energi_audio_lokal',
          status: 'sinkron',
          kemiripan_skrip: 1,
          peringatan:
            resolveDirectApiKeys().length === 0
              ? 'API Key Gemini belum diatur — sinkronisasi memakai deteksi jeda audio lokal.'
              : null,
          segmen: cues.map((c) => ({ mulai: c.start, akhir: c.end, teks: c.text })),
        };
      }
    }

    return {
      ok: true,
      teks_transkrip: existingScript,
      sumber: 'perangkat_lokal',
      status: existingScript ? 'sinkron' : 'kosong',
      kemiripan_skrip: existingScript ? 1 : 0,
      peringatan:
        !voBlob
          ? 'File audio VO belum ditemukan pada proyek ini.'
          : resolveDirectApiKeys().length === 0
            ? 'Atur API Key Gemini di Setelan Akun untuk transkripsi otomatis dari suara VO.'
            : null,
      segmen: existingCues.map((c) => ({ mulai: c.start, akhir: c.end, teks: c.text })),
    };
  },

  async runAnalisis(proyekKey: string, eksporOtomatis: boolean, mesinPerencana?: 'lama' | 'baru') {
    const started = Date.now();
    const setProg = (active: boolean, step: string, pct: number, canonical?: string) => {
      const payload = { active, step, pct };
      for (const alias of getProyekKeyAliases(proyekKey)) {
        analisisProgressMap.set(alias, payload);
      }
      if (canonical && canonical !== proyekKey) {
        for (const alias of getProyekKeyAliases(canonical)) {
          analisisProgressMap.set(alias, payload);
        }
      }
    };

    setProg(true, 'Memeriksa VO & sinkronisasi subtitle...', 12);
    let video = await getLocalVideoByProyekKey(proyekKey);
    if (!video) throw new Error('Proyek video tidak ditemukan.');
    const canonicalKey = video.proyek_key;
    const campaign = await getLocalCampaign(video.campaign_id);
    if (!campaign) throw new Error('Campaign tidak ditemukan.');

    const hasGeminiKey = resolveDirectApiKeys().length > 0;
    const existingSrtCues = parseSrtCues(video.srt_text);
    if (hasGeminiKey && video.vo_entry_id && existingSrtCues.length < 2) {
      setProg(true, 'Menyinkronkan narasi VO dengan Gemini Audio...', 18, canonicalKey);
      try {
        await this.transkripVo(canonicalKey);
        const refreshedVid = await getLocalVideoByProyekKey(canonicalKey);
        if (refreshedVid) video = refreshedVid;
      } catch {
        // Fallback to local energy/script sync if transcription fails
      }
    }

    let ledger = await listLocalLedgerByCampaign(campaign.id);
    const byId = new Map(ledger.map((l) => [l.id, l]));
    const sourceEntries = [
      ...(video.detail_entry_ids || []),
      ...(video.demo_entry_ids || []),
      ...(video.umum_entry_ids || []),
    ]
      .map((id) => byId.get(id))
      .filter((e): e is LocalLedgerRecord => Boolean(e));

    // Ensure every clip (including <= 4s hook/detail clips) has rich AI vision + OCR metadata before planning
    const entriesNeedVision = sourceEntries.filter((e) =>
      entryPerluVisionLokal(e, CURRENT_EDITORIAL_VISION_VERSION)
    );
    if (entriesNeedVision.length > 0 && hasGeminiKey) {
      let visionDone = 0;
      const briefCtxParts = [
        campaign.hook_text_default,
        ...(video.blueprint?.daftar_bukti || []).slice(0, 3),
      ].filter(Boolean);
      await runConcurrentTasks(entriesNeedVision, 2, async (entry) => {
        visionDone++;
        const pct = Math.min(54, 24 + Math.round((visionDone / entriesNeedVision.length) * 28));
        setProg(
          true,
          `Menganalisis visual & merek klip ${visionDone}/${entriesNeedVision.length}...`,
          pct,
          canonicalKey
        );
        try {
          const blob = entry.media_key ? await getLocalMediaBlob(entry.media_key) : null;
          if (!blob) return;
          const patch = await analyzeLedgerEntryWithGeminiVision({
            entry,
            blob,
            productName: campaign.nama_produk || campaign.title,
            briefContext: briefCtxParts.join(' | ') || undefined,
            durationHint: entry.durasi,
          });
          if (Object.keys(patch).length > 0) {
            await saveLocalLedgerEntry({ ...entry, ...patch });
          }
        } catch {
          // non-blocking per clip
        }
      });
      ledger = await listLocalLedgerByCampaign(campaign.id);
    }

    setProg(true, 'Menyusun timeline & memilih Hook/Solusi...', 60, canonicalKey);
    await deleteLocalRencanaRecord(canonicalKey);
    const built = await ensureRencanaForLocalVideo(campaign, video, ledger, null, mesinPerencana || 'lama');

    if (
      mesinPerencana !== 'baru' &&
      hasGeminiKey &&
      built.rencana.slot.length >= 2 &&
      !(built.rencana.ringkasan as any)?.director_qa_done
    ) {
      setProg(true, 'Audit Sutradara AI untuk Hook, Solusi & akurasi VO...', 74, canonicalKey);
      const refreshedById = new Map(ledger.map((l) => [l.id, l]));
      const refreshedSources = [
        ...(video.detail_entry_ids || []),
        ...(video.demo_entry_ids || []),
        ...(video.umum_entry_ids || []),
      ]
        .map((id) => refreshedById.get(id))
        .filter((e): e is LocalLedgerRecord => Boolean(e));

      await runGeminiDirectorQAForRencana({
        rencana: built.rencana,
        campaign,
        sourceEntries: refreshedSources,
      });
      const updatedValidasi = validateLocalRencana(built.rencana);
      await saveLocalRencanaRecord({
        proyek_key: video.proyek_key,
        campaign_id: campaign.id,
        video_id: video.id,
        rencana: built.rencana,
        validasi: updatedValidasi,
        updated_at: nowIso(),
      });
      video.kecocokan_skor = updatedValidasi.bukti_audit?.skor ?? null;
      video.kecocokan_catatan =
        (Array.isArray(built.rencana.ringkasan?.missing_clip_hints) &&
          built.rencana.ringkasan.missing_clip_hints[0]) ||
        updatedValidasi.bukti_audit?.catatan?.[0] ||
        null;
      await saveLocalVideo(video);
    }

    let outFile: string | null = null;
    if (eksporOtomatis) {
      setProg(true, 'Merender video MP4 lokal...', 80, canonicalKey);
      const res = await renderProjectLocally(
        canonicalKey,
        'final',
        (pct, step) => {
          setProg(true, step, pct, canonicalKey);
        },
        null,
        null,
        mesinPerencana || 'lama'
      );
      outFile = res.output_path;
    }

    setProg(false, 'Selesai', 100, canonicalKey);
    return {
      ok: true,
      waktu_detik: Number(((Date.now() - started) / 1000).toFixed(2)),
      output_file: outFile,
    };
  },

  async getAnalisisProgress(proyekKey: string) {
    for (const alias of getProyekKeyAliases(proyekKey)) {
      const found = analisisProgressMap.get(alias);
      if (found) return found;
    }
    return { active: false, step: '', pct: 0 };
  },

  async getKandidat(proyekKey: string, slotIdx: number): Promise<{ alternatif: KandidatItem[]; semua_kandidat: KandidatItem[] }> {
    const rec = await resolveLocalRencanaRecord(proyekKey);
    if (!rec) return { alternatif: [], semua_kandidat: [] };
    const ledger = rec.campaign_id ? await listLocalLedgerByCampaign(rec.campaign_id) : [];
    return generateLocalKandidatRanked(rec.rencana, slotIdx, ledger);
  },

  async gantiKlipSlot(payload: {
    proyek: string;
    slot_indeks: number;
    video_id: number;
    sumber_mulai: number;
    sumber_durasi?: number | null;
    alasan?: string | null;
    clause_text?: string | null;
    peran_alur?: string | null;
    rejected_video_id?: number | null;
    rejected_video_file?: string | null;
    rejected_event_label?: string | null;
    preferred_video_file?: string | null;
    preferred_tags?: string[];
    preferred_shot_type?: string | null;
    // Deskriptor pola pembelajaran swap (opsional; UI lama tanpa field ini
    // tetap tercatat dari struktur slot + tag/shot/file pilihan).
    preferred_parts?: string[];
    preferred_actions?: string[];
    rejected_parts?: string[];
    rejected_actions?: string[];
    rejected_tags?: string[];
    rejected_shot_type?: string | null;
  }) {
    const rec = await resolveLocalRencanaRecord(payload.proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    const slot = rec.rencana.slot[payload.slot_indeks];
    if (!slot) throw new Error('Slot tidak ditemukan.');
    const src = rec.rencana.video_sumber.find((v) => Number(v.id) === Number(payload.video_id));

    const prevVideoId = slot.video_id;
    const prevVideoFile = slot.video_file;
    const prevEventLabel = slot.event_label || slot.isi_utama || null;

    const sourceDur = src && Number.isFinite(src.durasi) && src.durasi > 0 ? Number(src.durasi) : 999;
    const slotDur = Math.max(0.4, Number(slot.durasi) || 2);
    let start = Math.max(0, Math.min(Number(payload.sumber_mulai) || 0, Math.max(0, sourceDur - 0.35)));
    const minNeededSrc = slotDur / 1.35;
    let srcDur = Math.max(
      0.35,
      Math.min(
        Math.max(Number(payload.sumber_durasi) || slotDur, Math.min(slotDur, minNeededSrc)),
        Math.max(0.35, sourceDur - start)
      )
    );
    if (sourceDur < 990 && srcDur < minNeededSrc && start > 0 && sourceDur >= minNeededSrc) {
      start = Math.max(0, Number((sourceDur - minNeededSrc).toFixed(3)));
      srcDur = Math.max(0.35, Math.min(slotDur, sourceDur - start));
    }

    slot.video_id = payload.video_id;
    slot.video_file = src?.file || slot.video_file;
    slot.video_path = src?.path || slot.video_path;
    if (src?.role) slot.kategori_media = src.role;
    slot.sumber_mulai = Number(start.toFixed(6));
    slot.sumber_durasi = Number(srcDur.toFixed(6));
    slot.boomerang = sourceDur < 990 && srcDur * 1.35 < slotDur - 0.04 && srcDur >= 0.3;
    slot.hold_with_prev = false;
    slot.visual_hold_group_id = null;
    delete slot.manual_zoom;
    delete slot.manual_pan_x;
    delete slot.manual_pan_y;
    const nextSlot = rec.rencana.slot[payload.slot_indeks + 1];
    if (nextSlot && nextSlot.hold_with_prev) {
      nextSlot.hold_with_prev = false;
      nextSlot.visual_hold_group_id = null;
    }
    if (payload.alasan) slot.alasan = payload.alasan;
    if (payload.preferred_shot_type) slot.jenis_bidikan = payload.preferred_shot_type;

    // Pembelajaran swap berpola struktur/bagian/aksi (aditif terhadap
    // manual_feedback lama; bias kecil ter-cap, gate tetap menang).
    recordSwapLearning({
      pattern: {
        anchor: slot.anchor_type || null,
        segmentName: slot.segmen_nama || slot.struktur_asli?.nama_segmen || null,
        segmentSubtype: slot.segmen_subtype || slot.struktur_asli?.subtype || null,
        structureName: slot.struktur_asli?.nama_struktur || null,
        peranAlur: payload.peran_alur ?? slot.peran_alur ?? null,
      },
      preferred: {
        // Fallback bagian/aksi = yang dituntut slot ini (audit keselarasan),
        // agar pola tetap membawa konteks bagian/aksi walau UI belum
        // mengirim deskriptor kandidat pilihan.
        parts: payload.preferred_parts || slot.skor_keselarasan?.bagian_cocok || [],
        actions: payload.preferred_actions || slot.skor_keselarasan?.aksi_cocok || [],
        tags: payload.preferred_tags || [],
        shotType: payload.preferred_shot_type ?? slot.jenis_bidikan ?? null,
        videoFile: payload.preferred_video_file ?? src?.file ?? slot.video_file,
      },
      rejected: {
        parts: payload.rejected_parts || [],
        actions: payload.rejected_actions || [],
        tags: [
          ...(payload.rejected_tags || []),
          ...(payload.rejected_event_label || prevEventLabel
            ? [String(payload.rejected_event_label || prevEventLabel)]
            : []),
        ],
        shotType: payload.rejected_shot_type ?? null,
        videoFile: payload.rejected_video_file ?? prevVideoFile,
      },
    });

    recordLocalManualSwapFeedback({
      proyek_key: payload.proyek,
      peran_alur: payload.peran_alur ?? slot.peran_alur ?? null,
      clause_text: payload.clause_text ?? slot.teks_asli ?? null,
      rejected_video_id: payload.rejected_video_id ?? prevVideoId,
      rejected_video_file: payload.rejected_video_file ?? prevVideoFile,
      rejected_event_label: payload.rejected_event_label ?? prevEventLabel,
      preferred_video_id: payload.video_id,
      preferred_video_file: payload.preferred_video_file ?? src?.file ?? slot.video_file,
      preferred_tags: payload.preferred_tags,
      preferred_shot_type: payload.preferred_shot_type ?? slot.jenis_bidikan ?? null,
    });

    rec.rencana.slot = recomputeSlotTimings(rec.rencana.slot, rec.rencana.durasi_audio, 1.35);
    {
      const manualSlot: any = rec.rencana.slot[payload.slot_indeks];
      const kunciAsli = manualSlot?.terkunci;
      if (manualSlot) manualSlot.terkunci = true;
      tegakkanAntiUlangRencanaLokal(rec.rencana);
      if (manualSlot) manualSlot.terkunci = kunciAsli;
    }
    const contAdj = computeSlotColorContinuityAdjustments(rec.rencana.slot);
    rec.rencana.slot.forEach((s, idx) => {
      s.color_continuity_luma_delta = contAdj[idx]?.lumaDelta ?? 0;
      s.color_continuity_warmth_delta = contAdj[idx]?.warmthDelta ?? 0;
    });
    rec.validasi = validateLocalRencana(rec.rencana);
    rec.updated_at = nowIso();
    await saveLocalRencanaRecord(rec);
    return { ok: true };
  },

  async ubahWaktuSlot(payload: {
    proyek: string;
    slot_indeks: number;
    sumber_mulai?: number | null;
    durasi?: number | null;
    peran_alur?: string | null;
    boomerang?: boolean | null;
  }) {
    const rec = await resolveLocalRencanaRecord(payload.proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    const slot = rec.rencana.slot[payload.slot_indeks];
    if (!slot) throw new Error('Slot tidak ditemukan.');
    const src = (rec.rencana.video_sumber || []).find((v) => Number(v.id) === Number(slot.video_id));
    const durVid = src && Number.isFinite(src.durasi) && src.durasi > 0 ? Number(src.durasi) : 999;
    const slowmoMaks = 1.35;
    if (typeof payload.boomerang === 'boolean') {
      slot.boomerang = payload.boomerang;
    }
    if (typeof payload.sumber_mulai === 'number') {
      slot.sumber_mulai = Math.max(0, Math.min(payload.sumber_mulai, Math.max(0, durVid - 0.3)));
    }
    if (typeof payload.durasi === 'number') {
      const durBaru = Math.max(0.25, payload.durasi);
      slot.durasi = durBaru;
      const effSrcNeed = durBaru / slowmoMaks;
      if (
        typeof payload.sumber_mulai !== 'number' &&
        !slot.boomerang &&
        durVid < 990 &&
        effSrcNeed > durVid - Number(slot.sumber_mulai || 0) &&
        Number(slot.sumber_mulai || 0) > 0
      ) {
        slot.sumber_mulai = Number(Math.max(0, durVid - effSrcNeed).toFixed(6));
      }
      slot.sumber_durasi = Number(
        Math.min(durBaru, Math.max(0.3, durVid - Number(slot.sumber_mulai || 0))).toFixed(6)
      );
      if (
        typeof payload.boomerang !== 'boolean' &&
        durVid < 990 &&
        slot.sumber_durasi * slowmoMaks < durBaru - 0.04
      ) {
        slot.boomerang = true;
      }
    }
    if (payload.peran_alur !== undefined) slot.peran_alur = payload.peran_alur;
    rec.rencana.slot = recomputeSlotTimings(rec.rencana.slot, rec.rencana.durasi_audio, slowmoMaks);
    {
      const manualSlot: any = rec.rencana.slot[payload.slot_indeks];
      const kunciAsli = manualSlot?.terkunci;
      if (manualSlot) manualSlot.terkunci = true;
      tegakkanAntiUlangRencanaLokal(rec.rencana);
      if (manualSlot) manualSlot.terkunci = kunciAsli;
    }
    rec.validasi = validateLocalRencana(rec.rencana);
    rec.updated_at = nowIso();
    await saveLocalRencanaRecord(rec);
    return { ok: true };
  },

  async pindahSlot(proyek: string, dariIndeks: number, keIndeks: number) {
    const rec = await resolveLocalRencanaRecord(proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    const arr = [...rec.rencana.slot];
    if (dariIndeks < 0 || dariIndeks >= arr.length || keIndeks < 0 || keIndeks >= arr.length) {
      return { ok: true };
    }
    const [moved] = arr.splice(dariIndeks, 1);
    arr.splice(keIndeks, 0, moved);
    rec.rencana.slot = recomputeSlotTimings(arr, rec.rencana.durasi_audio);
    rec.validasi = validateLocalRencana(rec.rencana);
    await saveLocalRencanaRecord(rec);
    return { ok: true };
  },

  async hapusSlot(proyek: string, slotIndeks: number) {
    const rec = await resolveLocalRencanaRecord(proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    if (rec.rencana.slot.length <= 1) {
      throw new Error('Minimal harus tersisa 1 slot klip pada timeline.');
    }
    rec.rencana.slot.splice(slotIndeks, 1);
    rec.rencana.slot = recomputeSlotTimings(rec.rencana.slot, rec.rencana.durasi_audio);
    rec.validasi = validateLocalRencana(rec.rencana);
    await saveLocalRencanaRecord(rec);
    return { ok: true };
  },

  async kunciSlot(proyek: string, slotIndeks: number, terkunci: boolean) {
    const rec = await resolveLocalRencanaRecord(proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    if (rec.rencana.slot[slotIndeks]) {
      rec.rencana.slot[slotIndeks].terkunci = terkunci;
      await saveLocalRencanaRecord(rec);
    }
    return { ok: true };
  },

  async ubahFramingSlot(payload: {
    proyek: string;
    slot_indeks: number;
    manual_zoom: number;
    manual_pan_x: number;
    manual_pan_y: number;
  }) {
    const rec = await resolveLocalRencanaRecord(payload.proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    const target = rec.rencana.slot[payload.slot_indeks];
    if (!target) throw new Error(`Indeks slot tidak valid: ${payload.slot_indeks}`);
    const safeZoom = Math.max(0.4, Math.min(2.5, Number(payload.manual_zoom) || 1.0));
    const safePanX = Math.max(-0.4, Math.min(1.4, Number(payload.manual_pan_x ?? 0.5)));
    const safePanY = Math.max(-0.4, Math.min(1.4, Number(payload.manual_pan_y ?? 0.5)));
    const isNeutral =
      Math.abs(safeZoom - 1.0) <= 0.015 &&
      Math.abs(safePanX - 0.5) <= 0.01 &&
      Math.abs(safePanY - 0.5) <= 0.01;
    if (isNeutral) {
      delete target.manual_zoom;
      delete target.manual_pan_x;
      delete target.manual_pan_y;
    } else {
      target.manual_zoom = Number(safeZoom.toFixed(3));
      target.manual_pan_x = Number(safePanX.toFixed(4));
      target.manual_pan_y = Number(safePanY.toFixed(4));
    }
    rec.validasi = validateLocalRencana(rec.rencana);
    await saveLocalRencanaRecord(rec);
    return { ok: true, validasi: rec.validasi };
  },

  async pisahSlot(proyek: string, slotIndeks: number, titikDetikLokal?: number | null) {
    const rec = await resolveLocalRencanaRecord(proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    const target = rec.rencana.slot[slotIndeks];
    if (!target || target.durasi < 0.7) {
      throw new Error('Durasi slot terlalu pendek untuk dipecah.');
    }
    const splitAt = Math.min(target.durasi - 0.3, Math.max(0.3, titikDetikLokal || target.durasi / 2));
    const first = { ...target, durasi: splitAt, sumber_durasi: Math.min(target.sumber_durasi, splitAt) };
    const gidPisah = `hold_pisah_${slotIndeks}_${Date.now()}`;
    const firstHold = { ...target, durasi: splitAt, sumber_durasi: Math.min(target.sumber_durasi, splitAt), visual_hold_group_id: gidPisah, hold_with_prev: false };
    const second = {
      ...target,
      durasi: target.durasi - splitAt,
      sumber_mulai: target.sumber_mulai + splitAt,
      sumber_durasi: Math.max(0.3, target.sumber_durasi - splitAt),
      visual_hold_group_id: gidPisah,
      hold_with_prev: true,
    };
    rec.rencana.slot.splice(slotIndeks, 1, firstHold, second);
    rec.rencana.slot = recomputeSlotTimings(rec.rencana.slot, rec.rencana.durasi_audio);
    tegakkanAntiUlangRencanaLokal(rec.rencana);
    rec.validasi = validateLocalRencana(rec.rencana);
    await saveLocalRencanaRecord(rec);
    return { ok: true, rencana: rec.rencana, validasi: rec.validasi };
  },

  async restoreRencana(
    proyek: string,
    snapshot: { slot: any[]; produk?: Record<string, any>; pengaturan?: Record<string, any>; overlay?: Record<string, any> }
  ) {
    const rec = await resolveLocalRencanaRecord(proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    rec.rencana.slot = recomputeSlotTimings(snapshot.slot, rec.rencana.durasi_audio);
    if (snapshot.produk) rec.rencana.produk = { ...rec.rencana.produk, ...snapshot.produk };
    if (snapshot.pengaturan) rec.rencana.pengaturan = { ...rec.rencana.pengaturan, ...snapshot.pengaturan };
    if (snapshot.overlay) rec.rencana.overlay = { ...rec.rencana.overlay, ...snapshot.overlay } as any;
    tegakkanAntiUlangRencanaLokal(rec.rencana);
    rec.validasi = validateLocalRencana(rec.rencana);
    await saveLocalRencanaRecord(rec);
    return { ok: true, rencana: rec.rencana, validasi: rec.validasi };
  },

  async auditAndAutoFixQuality(proyek: string, autoFix = true) {
    const rec = await resolveLocalRencanaRecord(proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    const video = await getLocalVideoByProyekKey(rec.proyek_key).catch(() => undefined);
    const ledger = rec.campaign_id ? await listLocalLedgerByCampaign(rec.campaign_id) : [];
    const byId = new Map(ledger.map((l) => [l.id, l]));
    const sourceEntries = video
      ? [...(video.detail_entry_ids || []), ...(video.demo_entry_ids || []), ...(video.umum_entry_ids || [])]
          .map((id) => byId.get(id))
          .filter((e): e is LocalLedgerRecord => Boolean(e))
      : ledger.filter((e) => e.bucket === 'detail' || e.bucket === 'demo' || e.bucket === 'umum');
    const audited = auditAndAutoFixLocalRencana({
      rencana: rec.rencana,
      sourceEntries,
      voDuration: video?.vo_durasi || rec.rencana.durasi_audio,
      applyFix: autoFix,
    });
    tegakkanAntiUlangRencanaLokal(audited.rencana);
    const nextValidasi = validateLocalRencana(
      audited.rencana,
      audited.validasiPatch,
      audited.extraIssues
    );
    rec.rencana = audited.rencana;
    rec.validasi = nextValidasi;
    rec.updated_at = nowIso();
    await saveLocalRencanaRecord(rec);
    return {
      ok: true,
      rencana: audited.rencana,
      validasi: nextValidasi,
      fixed_count: audited.fixedCount,
      fixes_applied: audited.fixesApplied,
    };
  },

  async simpanOverlay(payload: Record<string, any>) {
    const proyek = String(payload.proyek || '');
    const rec = await resolveLocalRencanaRecord(proyek);
    if (!rec) throw new Error('Rencana proyek tidak ditemukan.');
    const patch = { ...payload };
    if ('bgm_file' in patch) {
      patch.bgm_file = patch.bgm_file ? String(patch.bgm_file).trim() : null;
    }
    const prevMotion =
      rec.rencana.overlay?.motion_preset || rec.rencana.pengaturan?.motion_preset || 'dynamic';
    rec.rencana.overlay = { ...(rec.rencana.overlay || ({} as any)), ...patch };
    rec.rencana.pengaturan = { ...(rec.rencana.pengaturan || {}), ...patch };
    if (patch.motion_preset && patch.motion_preset !== prevMotion && Array.isArray(rec.rencana.slot)) {
      const updatedSlots = assignCameraMotionToSlots(
        rec.rencana.slot,
        String(patch.motion_preset),
        rec.campaign_id || rec.proyek_key
      );
      rec.rencana.slot = rec.rencana.slot.map((s, idx) => (s.terkunci ? s : updatedSlots[idx]));
    }
    rec.validasi = validateLocalRencana(rec.rencana);
    rec.updated_at = nowIso();
    await saveLocalRencanaRecord(rec);
    return { ok: true };
  },

  async renderPreview(proyekKey: string) {
    const res = await renderProjectLocally(proyekKey, 'preview');
    return { ok: true, output_path: res.output_path };
  },

  async renderFinal(proyekKey: string) {
    const res = await renderProjectLocally(proyekKey, 'final');
    return { ok: true, output_path: res.output_path };
  },

  // Export Packages (Client-Side ZIP via JSZip)
  async exportPackage(
    campaignId: string,
    videoId: string,
    platformTarget?: PlatformTarget
  ): Promise<ExportPackageMetadata> {
    const [campaign, video, ledger] = await Promise.all([
      getLocalCampaign(campaignId),
      getLocalVideoById(videoId),
      listLocalLedgerByCampaign(campaignId),
    ]);
    if (!campaign || !video) throw new Error('Data video/campaign tidak ditemukan.');

    const { rencana } = await ensureRencanaForLocalVideo(campaign, video, ledger);
    const target = platformTarget || (campaign.platform_target as PlatformTarget) || 'tiktok';
    const meta = buatPaketCaptionUpload(rencana, target);

    // Generate cover thumbnail blob
    let bgThumbBlob: Blob | null = null;
    const firstMediaId = video.detail_entry_ids[0] || video.demo_entry_ids[0] || video.umum_entry_ids[0];
    const firstEntry = firstMediaId ? ledger.find((l) => l.id === firstMediaId) : undefined;
    if (firstEntry?.thumb_key) {
      bgThumbBlob = await getLocalMediaBlob(firstEntry.thumb_key);
    }
    const coverBlob = await renderLocalPackageCoverImage({
      titleHook: meta.title_hook,
      productName: campaign.nama_produk || campaign.title,
      backgroundBlob: bgThumbBlob,
    });
    const coverKey = `cover_${video.id}_${target}`;
    const coverUrl = await saveLocalMediaBlob(coverKey, coverBlob, `${slugAman(video.title)}_cover.jpg`, 'image/jpeg');
    video.cover_media_key = coverKey;
    await saveLocalVideo(video);

    const binding = getProyekMediaBinding(video.proyek_key) || { sourceVideoKeys: {}, thumbKeys: {} };
    binding.coverKey = coverKey;
    setProyekMediaBinding(video.proyek_key, binding);

    const generatedAt = nowIso();
    const metadataJson = JSON.stringify(
      {
        campaign_id: campaignId,
        video_id: videoId,
        video_title: video.title,
        platform_target: target,
        platform_label: labelPlatform(target),
        title_hook: meta.title_hook,
        caption: meta.caption,
        hashtags: meta.hashtags,
        cta_text: meta.cta_text,
        generated_at: generatedAt,
      },
      null,
      2
    );

    const dlUrl = `localclipcut://zip/package/${encodeURIComponent(campaignId)}/${encodeURIComponent(videoId)}/${encodeURIComponent(target)}`;
    registerVirtualZipDownload(dlUrl, async () => {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      zip.file('caption.txt', meta.caption_txt);
      zip.file(
        `${slugAman(video.title)}_${target}.md`,
        buatMarkdownUploadItem({
          rencana,
          videoFilename: `${slugAman(video.title)}_${target}.mp4`,
          videoTitle: video.title,
          orderNumber: video.order,
          platformOverride: target,
        })
      );
      zip.file('metadata.json', metadataJson);
      if (video.srt_text) zip.file(`${slugAman(video.title)}.srt`, video.srt_text);
      zip.file('cover.jpg', coverBlob);
      const vidKey = video.final_media_key || video.preview_media_key;
      if (vidKey) {
        const vb = await getLocalMediaBlob(vidKey);
        if (vb) {
          const ext = vb.type.includes('webm') ? 'webm' : 'mp4';
          zip.file(`${slugAman(video.title)}_${target}.${ext}`, vb);
        }
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      return {
        blob: zipBlob,
        filename: `${slugAman(video.title)}_paket_${target}.zip`,
      };
    });

    return {
      campaign_id: campaignId,
      video_id: videoId,
      video_title: video.title,
      platform_target: target,
      title_hook: meta.title_hook,
      caption: meta.caption,
      hashtags: meta.hashtags,
      caption_txt: meta.caption_txt,
      cta_text: meta.cta_text,
      cover_file: `${slugAman(video.title)}_cover.jpg`,
      cover_url: coverUrl,
      video_file: video.output_file || null,
      generated_at: generatedAt,
    };
  },

  async exportMultiPlatform(
    campaignId: string,
    videoId: string,
    platforms: Array<Exclude<PlatformTarget, 'universal'>>
  ): Promise<MultiPlatformExportResult> {
    const [video, campaign, ledger, metaState] = await Promise.all([
      getLocalVideoById(videoId),
      getLocalCampaign(campaignId),
      listLocalLedgerByCampaign(campaignId),
      getLocalMetaState(),
    ]);
    if (!video || !campaign) throw new Error('Data video tidak ditemukan.');

    const { rencana } = await ensureRencanaForLocalVideo(campaign, video, ledger);
    const basePlatform = (rencana.pengaturan?.platform_target || campaign.platform_target || 'universal') as PlatformTarget;
    const baseCta = String(rencana.overlay?.cta_text || campaign.cta_text_default || '');

    // Gather shared media assets once so each platform variant can render cleanly when CTA/position differs
    let voBlob: Blob | null = null;
    if (video.vo_entry_id) {
      const voEntry = ledger.find((l) => l.id === video.vo_entry_id);
      if (voEntry?.media_key) voBlob = await getLocalMediaBlob(voEntry.media_key);
    }
    let bgmBlob: Blob | null = null;
    const bgmName = rencana.overlay?.bgm_file;
    if (bgmName && rencana.pengaturan?.bgm_aktif !== false) {
      const bgmEntry = ledger.find((l) => l.bucket === 'bgm' && l.filename === bgmName);
      if (bgmEntry?.media_key) bgmBlob = await getLocalMediaBlob(bgmEntry.media_key);
    }
    const sourceVideoBlobs = new Map<number, Blob>();
    for (const vs of rencana.video_sumber || []) {
      if (vs.path) {
        const b = await getLocalMediaBlob(vs.path);
        if (b) sourceVideoBlobs.set(Number(vs.id), b);
      }
    }

    let bgThumbBlob: Blob | null = null;
    const firstMediaId = video.detail_entry_ids[0] || video.demo_entry_ids[0] || video.umum_entry_ids[0];
    const firstEntry = firstMediaId ? ledger.find((l) => l.id === firstMediaId) : undefined;
    if (firstEntry?.thumb_key) {
      bgThumbBlob = await getLocalMediaBlob(firstEntry.thumb_key);
    }
    const coverBlob = await renderLocalPackageCoverImage({
      titleHook: video.hook_text_override || campaign.hook_text_default || video.title,
      productName: campaign.nama_produk || campaign.title,
      backgroundBlob: bgThumbBlob,
    });

    const baseVidKey = video.final_media_key || video.preview_media_key || null;
    const canRenderLocally = sourceVideoBlobs.size > 0 && (rencana.slot || []).length > 0;
    const platformMediaKeys = new Map<string, { mediaKey: string; filename: string }>();
    const items: MultiPlatformExportResult['items'] = [];
    const safeTitle = slugAman(video.title);

    for (const p of platforms) {
      const paket = buatPaketCaptionUpload(rencana, p);
      const adapted = adaptCtaForPlatform({
        ctaText: baseCta,
        ctaJenis: rencana.overlay?.cta_jenis || campaign.cta_jenis,
        platform: p,
      });

      const matchesBase =
        Boolean(baseVidKey) &&
        p === basePlatform &&
        adapted.ctaText.trim() === baseCta.trim();

      let mediaKeyToUse = baseVidKey;
      let durasiTotal = Number(rencana.overlay?.durasi_video_total || rencana.durasi_audio || video.vo_durasi || 15);
      let outFilename = `${safeTitle}_${p}.mp4`;

      if (!matchesBase && canRenderLocally) {
        const clonedRencana: Rencana = {
          ...rencana,
          pengaturan: {
            ...(rencana.pengaturan || {}),
            platform_target: p,
          },
          overlay: rencana.overlay
            ? {
                ...rencana.overlay,
                cta_text: adapted.ctaText,
                cta_jenis: adapted.ctaJenis,
              }
            : undefined,
        };
        const rendered = await renderClipcutVideoLocally({
          rencana: clonedRencana,
          mode: 'final',
          qualityPreset: metaState.studio_settings.render_quality_preset,
          voBlob,
          bgmBlob,
          sourceVideoBlobs,
          srtText: video.srt_text,
        });
        outFilename = `${safeTitle}_${p}.${rendered.ext}`;
        const pKey = `multi_${video.id}_${p}`;
        await saveLocalMediaBlob(
          pKey,
          rendered.blob,
          outFilename,
          rendered.ext === 'webm' ? 'video/webm' : 'video/mp4'
        );
        mediaKeyToUse = pKey;
        durasiTotal = rendered.durationSec;
      } else if (baseVidKey) {
        const existingBlob = await getLocalMediaBlob(baseVidKey);
        if (existingBlob?.type?.includes('webm')) {
          outFilename = `${safeTitle}_${p}.webm`;
        }
      }

      if (mediaKeyToUse) {
        platformMediaKeys.set(p, { mediaKey: mediaKeyToUse, filename: outFilename });
      }

      items.push({
        platform: p,
        platform_label: labelPlatform(p),
        video_file: outFilename,
        cover_file: `${safeTitle}_cover.jpg`,
        caption_file: `caption_${p}.txt`,
        cta_text: paket.cta_text,
        title_hook: paket.title_hook,
        caption: paket.caption,
        hashtags: paket.hashtags,
        durasi_total: Number(durasiTotal.toFixed(2)),
      });
    }

    const dlUrl = `localclipcut://zip/multi/${encodeURIComponent(campaignId)}/${encodeURIComponent(videoId)}`;
    registerVirtualZipDownload(dlUrl, async () => {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      for (const item of items) {
        const paket = buatPaketCaptionUpload(rencana, item.platform);
        zip.file(`${item.platform}/${item.caption_file}`, paket.caption_txt);
        zip.file(
          `${item.platform}/${safeTitle}_${item.platform}.md`,
          buatMarkdownUploadItem({
            rencana,
            videoFilename: item.video_file,
            videoTitle: video.title,
            orderNumber: video.order,
            platformOverride: item.platform,
          })
        );
        zip.file(`${item.platform}/${item.cover_file || 'cover.jpg'}`, coverBlob);
        const mediaRef = platformMediaKeys.get(item.platform);
        if (mediaRef) {
          const vb = await getLocalMediaBlob(mediaRef.mediaKey);
          if (vb) {
            zip.file(`${item.platform}/${mediaRef.filename}`, vb);
          }
        }
      }
      if (video.srt_text) zip.file(`${safeTitle}.srt`, video.srt_text);
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      return {
        blob: zipBlob,
        filename: `${safeTitle}_multiplatform.zip`,
      };
    });

    return {
      campaign_id: campaignId,
      video_id: videoId,
      video_title: video.title,
      exported_at: nowIso(),
      items,
      zip_download_url: dlUrl,
    };
  },

  async switchVideoVersion(
    campaignId: string,
    videoId: string,
    version: number
  ): Promise<VideoUnitSummary> {
    const [video, ledger] = await Promise.all([
      getLocalVideoById(videoId),
      listLocalLedgerByCampaign(campaignId),
    ]);
    if (!video || video.campaign_id !== campaignId) {
      throw new Error('Video tidak ditemukan.');
    }
    const versions = Array.isArray(video.output_versions) ? video.output_versions : [];
    const targetVer = versions.find((v) => Number(v.version) === Number(version));
    if (!targetVer || !targetVer.output_path) {
      throw new Error(`Versi v${version} tidak ditemukan.`);
    }
    if (targetVer.rencana_snapshot_file) {
      const snap = await getLocalRencanaRecord(targetVer.rencana_snapshot_file);
      if (snap?.rencana) {
        await saveLocalRencanaRecord({
          proyek_key: video.proyek_key,
          campaign_id: campaignId,
          video_id: videoId,
          rencana: snap.rencana,
          validasi: snap.validasi,
          updated_at: nowIso(),
        });
      }
    }
    video.active_version = Number(version);
    video.final_media_key = targetVer.output_path;
    video.output_file = targetVer.output_file || video.output_file;
    video.updated_at = nowIso();
    await saveLocalVideo(video);
    await hydrateVideoMediaUrls(video, ledger);
    return video;
  },

  // Queue
  async getQueue(): Promise<QueueState> {
    return ensureRecoveredLocalQueueState();
  },

  async enqueueCampaign(
    campaignId: string,
    mode: QueueMode,
    videoIds?: string[] | null,
    autoStart = true,
    prioritize = false,
    qualityOverride?: RenderQualityPreset | null,
    allowPreflightOverride = false,
    mesinPerencana?: 'lama' | 'baru'
  ) {
    const [campaign, videos, ledger, q] = await Promise.all([
      getLocalCampaign(campaignId),
      listLocalVideosByCampaign(campaignId),
      listLocalLedgerByCampaign(campaignId),
      getLocalQueueState(),
    ]);
    if (!campaign) throw new Error('Campaign tidak ditemukan.');

    const selected = videoIds?.length
      ? videos.filter((v) => videoIds.includes(v.id))
      : mode === 'reroll_auto'
        ? videos.filter((v) => v.status !== 'menunggu_bahan')
        : videos.filter((v) => v.status !== 'selesai');

    if (mode !== 'auto_draft' && !allowPreflightOverride) {
      const blockedVid = selected.find((v) => {
        const vMode = v.footage_mode || campaign.footage_mode || 'multi_demo_detail';
        return (
          vMode === 'multi_demo_detail' &&
          v.umum_files.length === 0 &&
          (v.demo_files.length === 0 || v.detail_files.length === 0)
        );
      });
      if (blockedVid) {
        const missingCat = blockedVid.demo_files.length === 0 ? 'Demo' : 'Detail';
        throw new Error(
          `Pre-Flight Gate: "${blockedVid.title}" menggunakan mode Demo + Detail tetapi belum memiliki klip ${missingCat}. Tambahkan klip ${missingCat} atau ubah ke Mode 1 Klip / Video.`
        );
      }

      const isStrictUnique =
        campaign.pairing_policy === 'strict_unique' ||
        (campaign.pairing_policy === undefined && campaign.larang_pakai_ulang_ketat === true);
      if (isStrictUnique && selected.length > 0) {
        const unrenderedNonVariant = videos.filter((v) => !v.is_variant && !v.has_output);
        const availVoCount = ledger.filter(
          (e) => e.bucket === 'vo' && e.status === 'available'
        ).length;
        const pendingScripts = unrenderedNonVariant.length + availVoCount;
        const isRenderingUnrendered = selected.some((v) => !v.has_output);

        const hasOwnFootageAttached = (v: VideoUnitSummary) => {
          const vMode = v.footage_mode || campaign.footage_mode || 'multi_demo_detail';
          if (vMode === 'single_per_video') {
            return v.umum_files.length + v.demo_files.length + v.detail_files.length > 0;
          }
          return v.umum_files.length > 0 || (v.demo_files.length > 0 && v.detail_files.length > 0);
        };
        const isReRenderOrAllSelectedReady =
          mode === 'reroll_auto' ||
          mode === 'render_only' ||
          Boolean(videoIds && videoIds.length > 0 && selected.every((v) => v.has_output || hasOwnFootageAttached(v)));

        if (isRenderingUnrendered && pendingScripts >= 1 && !isReRenderOrAllSelectedReady) {
          const unrenderedIds = new Set(unrenderedNonVariant.map((v) => v.id));
          const seenSha = new Set<string>();
          const activeFootage = ledger.filter((e) => {
            if (e.bucket === 'vo' || e.bucket === 'bgm') return false;
            const isAvail =
              e.status === 'available' ||
              (e.status === 'reserved' &&
                (!e.assigned_video_id || unrenderedIds.has(e.assigned_video_id)));
            if (!isAvail) return false;
            const sha = String(e.sha256 || '').trim();
            if (sha) {
              if (seenSha.has(sha)) return false;
              seenSha.add(sha);
            }
            return true;
          });

          if (
            activeFootage.length > 0 ||
            unrenderedNonVariant.some((v) => v.status === 'menunggu_bahan')
          ) {
            const demoStock = activeFootage.filter((e) => e.bucket === 'demo').length;
            const detailStock = activeFootage.filter((e) => e.bucket === 'detail').length;
            const umumStock = activeFootage.filter((e) => e.bucket === 'umum').length;
            const totalStock = demoStock + detailStock + umumStock;
            const campMode = campaign.footage_mode || 'multi_demo_detail';

            if (campMode === 'single_per_video' && totalStock < pendingScripts) {
              throw new Error(
                `Syarat minimal footage belum terpenuhi: Ada ${pendingScripts} skrip aktif, tetapi baru tersedia ${totalStock} footage (mode 1 Klip/Video wajib minimal ${pendingScripts} footage).`
              );
            }
            if (
              campMode === 'multi_demo_detail' &&
              umumStock === 0 &&
              (demoStock < pendingScripts || detailStock < pendingScripts)
            ) {
              throw new Error(
                `Syarat minimal footage belum terpenuhi: Untuk ${pendingScripts} skrip pada mode Demo + Detail, wajib minimal ${pendingScripts} Klip Demo (tersedia ${demoStock}) dan ${pendingScripts} Klip Detail (tersedia ${detailStock}).`
              );
            }
          }
        }
      }
    }

    const added: QueueJob[] = [];
    const skipped: string[] = [];

    for (const v of selected) {
      const existingQueued = q.jobs.find(
        (j) => j.proyek_key === v.proyek_key && (j.status === 'queued' || j.status === 'running')
      );
      if (existingQueued) {
        if (qualityOverride && existingQueued.status === 'queued') {
          existingQueued.quality_override = qualityOverride;
        }
        if (mesinPerencana && existingQueued.status === 'queued') {
          existingQueued.mesin_perencana = mesinPerencana;
        }
        skipped.push(v.proyek_key);
        continue;
      }
      const job: QueueJob = {
        id: makeId('job'),
        campaign_id: campaignId,
        campaign_title: campaign.title,
        video_id: v.id,
        video_title: v.title,
        proyek_key: v.proyek_key,
        mode,
        quality_override: qualityOverride ?? null,
        mesin_perencana: mesinPerencana || 'lama',
        status: 'queued',
        step:
          qualityOverride === 'standar_1080p' || qualityOverride === 'tinggi_1080p'
            ? 'Menunggu antrean Render HD...'
            : 'Menunggu antrean lokal...',
        progress_pct: 0,
        order: q.jobs.length + added.length + 1,
        output_file: null,
        error: null,
        created_at: nowIso(),
        started_at: null,
        finished_at: null,
        duration_sec: null,
      };
      added.push(job);
    }

    if (prioritize) q.jobs = [...added, ...q.jobs];
    else q.jobs = [...q.jobs, ...added];
    if (autoStart && added.length > 0) {
      q.status = 'running';
    }
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    if (q.status === 'running') void processLocalQueueLoop();
    return { added, skipped_duplicates: skipped, state: q };
  },

  async enqueueSingle(
    proyekKey: string,
    mode: QueueMode,
    meta?: Partial<{
      campaign_id: string;
      campaign_title: string;
      video_id: string;
      video_title: string;
      prioritize: boolean;
      quality_override: RenderQualityPreset | null;
      mesin_perencana: 'lama' | 'baru';
    }>
  ) {
    const [video, q] = await Promise.all([
      getLocalVideoByProyekKey(proyekKey),
      getLocalQueueState(),
    ]);
    const canonicalKey = video?.proyek_key || proyekKey;
    const aliases = new Set(getProyekKeyAliases(canonicalKey));
    const cid = meta?.campaign_id || video?.campaign_id || '';
    const campaign = cid ? await getLocalCampaign(cid) : undefined;
    const dup = q.jobs.some(
      (j) => aliases.has(j.proyek_key) && (j.status === 'queued' || j.status === 'running')
    );
    if (dup) {
      return { added: [], skipped_duplicates: [canonicalKey], state: q };
    }
    const job: QueueJob = {
      id: makeId('job'),
      campaign_id: cid,
      campaign_title: meta?.campaign_title || campaign?.title || 'Proyek Lokal',
      video_id: meta?.video_id || video?.id || canonicalKey,
      video_title: meta?.video_title || video?.title || 'Video',
      proyek_key: canonicalKey,
      mode,
      quality_override: meta?.quality_override ?? null,
      mesin_perencana: meta?.mesin_perencana || 'lama',
      status: 'queued',
      step:
        meta?.quality_override === 'standar_1080p' || meta?.quality_override === 'tinggi_1080p'
          ? 'Menunggu antrean Render HD...'
          : 'Menunggu antrean lokal...',
      progress_pct: 0,
      order: q.jobs.length + 1,
      output_file: null,
      error: null,
      created_at: nowIso(),
      started_at: null,
      finished_at: null,
      duration_sec: null,
    };
    if (meta?.prioritize) q.jobs.unshift(job);
    else q.jobs.push(job);
    q.status = 'running';
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    void processLocalQueueLoop();
    return { added: [job], skipped_duplicates: [], state: q };
  },

  async startQueue() {
    const q = await getLocalQueueState();
    q.status = 'running';
    q.pause_after_current = false;
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    void processLocalQueueLoop();
    return q;
  },

  async pauseQueue() {
    const q = await getLocalQueueState();
    q.status = 'paused';
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    return q;
  },

  async retryQueue() {
    const q = await getLocalQueueState();
    q.jobs.forEach((j) => {
      if (j.status === 'failed' || j.status === 'skipped') {
        j.status = 'queued';
        j.error = null;
        j.progress_pct = 0;
        j.step = 'Siap diulang';
        j.finished_at = null;
      }
    });
    q.status = 'running';
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    void processLocalQueueLoop();
    return q;
  },

  async retryQueueJob(jobId: string) {
    const q = await getLocalQueueState();
    const job = q.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error('Tugas antrean tidak ditemukan.');
    if (job.status === 'running') throw new Error('Tugas sedang berjalan.');
    job.status = 'queued';
    job.error = null;
    job.progress_pct = 0;
    job.step = 'Siap diulang';
    job.started_at = null;
    job.finished_at = null;
    job.duration_sec = null;
    q.status = 'running';
    q.pause_after_current = false;
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    void processLocalQueueLoop();
    return q;
  },

  async clearQueue() {
    const q = await getLocalQueueState();
    q.jobs = q.jobs.filter((j) => j.status === 'queued' || j.status === 'running');
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    return q;
  },

  async setAntiSleep(enabled: boolean) {
    const q = await getLocalQueueState();
    q.anti_sleep = enabled;
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    void syncWakeLockState(enabled);
    return q;
  },

  async moveQueueJob(jobId: string, direction: 'up' | 'down' | 'top') {
    const q = await getLocalQueueState();
    const idx = q.jobs.findIndex((j) => j.id === jobId);
    if (idx >= 0) {
      const [job] = q.jobs.splice(idx, 1);
      if (direction === 'top') q.jobs.unshift(job);
      else if (direction === 'up') q.jobs.splice(Math.max(0, idx - 1), 0, job);
      else q.jobs.splice(Math.min(q.jobs.length, idx + 1), 0, job);
    }
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    return q;
  },

  async deleteQueueJob(jobId: string) {
    const q = await getLocalQueueState();
    q.jobs = q.jobs.filter((j) => j.id !== jobId);
    q.updated_at = nowIso();
    await saveLocalQueueState(q);
    emitQueueUpdate(q);
    return q;
  },

  // Studio Settings
  async getStudioSettings(): Promise<StudioSettingsInfo> {
    const meta = await getLocalMetaState();
    return {
      output_dir: 'Downloads/KataKlip',
      default_output_dir: 'Downloads/KataKlip',
      workspace_dir: 'Penyimpanan Lokal Perangkat',
      is_custom: false,
      is_macos: false,
      home_dir: 'Downloads',
      capabilities: {
        local_fs_picker: false,
        open_local_folder: false,
        headless: true,
      },
      studio_settings: meta.studio_settings,
      presets: [{ label: 'Downloads Perangkat', path: 'Downloads/KataKlip' }],
    };
  },

  async saveStudioSettings(payload: {
    output_dir?: string;
    reset_dir?: boolean;
    output_naming_format?: OutputNamingFormat;
    render_quality_preset?: RenderQualityPreset;
    jumlah_worker_render?: number;
    brand_kit?: Partial<BrandKitSettings>;
  }) {
    const meta = await getLocalMetaState();
    meta.studio_settings = {
      output_naming_format: payload.output_naming_format || meta.studio_settings.output_naming_format,
      render_quality_preset: payload.render_quality_preset || meta.studio_settings.render_quality_preset,
      jumlah_worker_render: payload.jumlah_worker_render || 1,
      brand_kit: {
        ...defaultLocalBrandKit(),
        ...(meta.studio_settings.brand_kit || {}),
        ...(payload.brand_kit || {}),
      },
    };
    await saveLocalMetaState(meta);
    return { ok: true, output_dir: 'Downloads/KataKlip', is_custom: false };
  },

  async listDirectories(): Promise<DirectoryListResponse> {
    return {
      current_path: 'Downloads/KataKlip',
      parent_path: null,
      can_go_up: false,
      directories: [],
      shortcuts: [{ label: 'Downloads/KataKlip', path: 'Downloads/KataKlip' }],
    };
  },

  async browseNativeDir() {
    return { cancelled: true, unsupported_native: true, path: null };
  },

  exportPackageCoverUrl(
    _campaignId: string,
    videoId: string,
    platformTarget: PlatformTarget = 'universal'
  ): string {
    return getCachedObjectUrlByMediaKey(`cover_${videoId}_${platformTarget}`);
  },

  exportPackageDownloadUrl(
    campaignId: string,
    videoId: string,
    platformTarget: PlatformTarget = 'universal'
  ): string {
    return `localclipcut://zip/package/${encodeURIComponent(campaignId)}/${encodeURIComponent(videoId)}/${encodeURIComponent(platformTarget)}`;
  },

  exportMultiPlatformDownloadUrl(campaignId: string, videoId: string): string {
    return `localclipcut://zip/multi/${encodeURIComponent(campaignId)}/${encodeURIComponent(videoId)}`;
  },

  campaignDownloadAllUrl(campaignId: string): string {
    return `localclipcut://zip/campaign/${encodeURIComponent(campaignId)}`;
  },

  async prepareCampaignOutputsZipDownload(
    campaignId: string,
    selectedVideoIds?: string[]
  ): Promise<{ url: string; filename: string }> {
    const camp = await getLocalCampaign(campaignId);
    if (!camp) throw new Error('Proyek tidak ditemukan.');
    const baseZip = buildProjectZipFilename(camp.nama_produk || camp.title || campaignId, campaignId);
    const hasFilter = Array.isArray(selectedVideoIds) && selectedVideoIds.length > 0;
    const filename = hasFilter
      ? `${baseZip.replace(/\.zip$/i, '')}_Terpilih_${selectedVideoIds.length}.zip`
      : baseZip;
    const url = hasFilter
      ? `localclipcut://zip/campaign-sel/${encodeURIComponent(campaignId)}/${Date.now()}`
      : `localclipcut://zip/campaign/${encodeURIComponent(campaignId)}`;
    registerVirtualZipDownload(url, () => buildLocalOutputsZipBlob(campaignId, selectedVideoIds));
    return { url, filename };
  },

  campaignBackupZipUrl(campaignId: string): string {
    return `localclipcut://zip/backup/${encodeURIComponent(campaignId)}`;
  },

  async openOutputDir() {
    return {
      ok: true,
      headless: true,
      path: 'Downloads/KataKlip',
      message: 'File video hasil render disimpan ke folder Downloads perangkat.',
    };
  },
};

async function buildLocalOutputsZipBlob(
  campaignId: string,
  selectedVideoIds?: string[]
): Promise<{ blob: Blob; filename: string }> {
  const campaign = await getLocalCampaign(campaignId);
  if (!campaign) {
    throw new Error('Proyek tidak ditemukan.');
  }
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  let added = 0;
  const usedStems = new Set<string>();
  const latestVideos = await listLocalVideosByCampaign(campaignId);
  const wantedSet =
    Array.isArray(selectedVideoIds) && selectedVideoIds.length > 0
      ? new Set(selectedVideoIds)
      : null;
  const targetVideos = wantedSet
    ? latestVideos.filter((v) => wantedSet.has(v.id))
    : latestVideos;

  const summaryItems: Array<{
    orderNumber: number;
    videoFilename: string;
    mdFilename: string;
    rencana: MinimalRencanaForExport;
    videoTitle?: string;
  }> = [];

  for (const v of targetVideos) {
    const key = v.final_media_key || v.preview_media_key;
    if (!key) continue;
    const blob = await getLocalMediaBlob(key);
    if (!blob) continue;
    const ext = blob.type.includes('webm') ? 'webm' : 'mp4';
    const baseStem = buildDownloadVideoStem({
      projectName: campaign.nama_produk || campaign.title || campaignId,
      order: v.order || added + 1,
      rawTitle: v.title || v.id,
      fallbackId: v.id,
    });
    let stem = baseStem;
    let suffix = 2;
    while (usedStems.has(stem.toLowerCase())) {
      stem = `${baseStem}_${suffix}`;
      suffix++;
    }
    usedStems.add(stem.toLowerCase());

    const videoFilename = `${stem}.${ext}`;
    const mdFilename = `${stem}.md`;
    zip.file(videoFilename, blob);

    const renRec = await getLocalRencanaRecord(v.proyek_key);
    const rencanaForMd: MinimalRencanaForExport = renRec?.rencana || {
      proyek: v.proyek_key,
      judul_skrip: v.title,
      durasi_audio: v.vo_durasi,
      produk: {
        nama_produk: v.blueprint?.product_name || campaign.nama_produk || campaign.title,
        preset: campaign.preset || 'umum',
        kategori_produk: v.blueprint?.product_category || null,
        hook_text: v.hook_text_override || v.blueprint?.hook_overlay || campaign.hook_text_default || null,
        cta_text: v.blueprint?.cta_text || campaign.cta_text_default || null,
        social_caption: v.blueprint?.social_caption || null,
        hashtags: v.blueprint?.hashtags || null,
        angle: v.blueprint?.angle || null,
        comment_starters: v.blueprint?.comment_starters || null,
      },
      pengaturan: {
        platform_target: campaign.platform_target || 'universal',
        promo_badge_text: campaign.promo_badge_text || '',
      },
    };
    zip.file(
      mdFilename,
      buatMarkdownUploadItem({
        rencana: rencanaForMd,
        videoFilename,
        videoTitle: v.title,
        orderNumber: v.order || added + 1,
        platformOverride: campaign.platform_target || 'universal',
      })
    );
    summaryItems.push({
      orderNumber: v.order || added + 1,
      videoFilename,
      mdFilename,
      rencana: rencanaForMd,
      videoTitle: v.title,
    });
    added++;
  }
  if (added === 0) {
    throw new Error(
      wantedSet
        ? 'Video terpilih belum selesai dirender untuk diunduh.'
        : 'Belum ada video yang selesai dirender untuk diunduh sebagai ZIP.'
    );
  }
  if (summaryItems.length > 0) {
    zip.file(
      '00_RINGKASAN_UPLOAD_SEMUA.md',
      buatMarkdownRingkasanBatch({
        campaignTitle: campaign.title || campaignId,
        productName: campaign.nama_produk || campaign.title,
        platformTarget: campaign.platform_target || 'universal',
        items: summaryItems,
      })
    );
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const baseZip = buildProjectZipFilename(campaign.nama_produk || campaign.title || campaignId, campaignId);
  const filename = wantedSet
    ? `${baseZip.replace(/\.zip$/i, '')}_Terpilih_${added}.zip`
    : baseZip;
  return {
    blob: zipBlob,
    filename,
  };
}

function stripOrderAndExt(filename: string): string {
  return String(filename || '')
    .replace(/^S\d+_/i, '')
    .replace(/\.[^.]+$/, '')
    .replace(/_[a-z0-9]{4}$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
}
