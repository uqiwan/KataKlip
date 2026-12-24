/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { formatConsistentScriptTitle } from '../../shared/scriptNaming';
import { clipcutApi } from '../services/clipcutApi';
import { blobToBase64, generateVoiceOver } from '../services/voiceOverService';
import type { ScriptItem } from '../types';
import type {
  CampaignSummary,
  CtaJenis,
  EditStylePreset,
  FootageMode,
  GagaswaraBatchImportItemPayload,
  GagaswaraBatchImportResponse,
  PlatformTarget,
  RitmeEditing,
} from '../types/clipcut';
import type { PersonalVoiceProfile, VoiceOverSettings } from '../types/voiceOver';
import {
  buildGagaswaraBlueprintFromScriptItem,
  cleanSpokenMultilineText,
  cleanSpokenParagraph,
  extractCanonicalNarrationText,
  inferRecommendedFootageMode,
} from './clipcutAdapter';
import {
  buildVoiceOverCacheKey,
  buildVoiceOverSettingsSignature,
  type CachedSrtMethod,
  estimateWavBlobDurationSeconds,
  hashVoiceOverText,
  loadCachedVoiceOver,
  normalizeVoiceOverSourceText,
  saveCachedVoiceOver,
  saveCachedVoiceOverSrt,
  shouldUseCachedSrt,
  shouldUseCachedVoiceOver,
} from './voiceOverCache';
import {
  concatenateWavUint8Arrays,
  splitVoiceOverTextIntoChunks,
  VO_DEFAULT_CHUNK_MAX_CHARS,
} from './voiceOverLongText';
import {
  type ClipCutSegmentInput,
  formatSrtTimestampClient,
  splitSubtitlePhrasesClient,
  buildFallbackSrtWithSegmentMapFromScript,
  buildFallbackSrtFromScript,
} from './srtClientFallback';

export {
  type ClipCutSegmentInput,
  formatSrtTimestampClient,
  splitSubtitlePhrasesClient,
  buildFallbackSrtWithSegmentMapFromScript,
  buildFallbackSrtFromScript,
};

export type BatchVoItemState = 'waiting' | 'generating' | 'aligning' | 'ready' | 'failed';

export interface BatchVoItemStatus {
  index: number;
  scriptId: string;
  title: string;
  status: BatchVoItemState;
  usedCache?: boolean;
  error?: string;
}

export class BatchVoiceOverPartialError extends Error {
  readonly readyCount: number;
  readonly total: number;
  readonly failedItems: BatchVoItemStatus[];
  readonly itemsStatus: BatchVoItemStatus[];
  readonly isMissingKey: boolean;

  constructor(params: {
    readyCount: number;
    total: number;
    failedItems: BatchVoItemStatus[];
    itemsStatus: BatchVoItemStatus[];
    isMissingKey?: boolean;
  }) {
    const failedCount = params.failedItems.length;
    const summary =
      params.readyCount > 0
        ? `${params.readyCount} dari ${params.total} voice over siap. ${failedCount} skrip gagal dibuat — ulangi yang gagal untuk melanjutkan.`
        : `${failedCount} dari ${params.total} voice over gagal dibuat. Periksa koneksi atau teks skrip lalu coba lagi.`;
    super(summary);
    this.name = 'BatchVoiceOverPartialError';
    this.readyCount = params.readyCount;
    this.total = params.total;
    this.failedItems = params.failedItems;
    this.itemsStatus = params.itemsStatus;
    this.isMissingKey = Boolean(params.isMissingKey);
  }
}

export function validateBatchSpokenText(spokenText: string): string | null {
  const cleaned = String(spokenText || '').trim();
  if (!cleaned) {
    return 'Teks narasi skrip kosong.';
  }
  return null;
}

export function assertBatchVoiceOverParity(
  expectedTotal: number,
  preparedItems: Array<Partial<GagaswaraBatchImportItemPayload> | undefined | null>
): void {
  if (!Array.isArray(preparedItems) || preparedItems.length !== expectedTotal) {
    throw new Error(
      `Jumlah voice over (${preparedItems?.length ?? 0}) tidak sama dengan jumlah skrip (${expectedTotal}).`
    );
  }
  for (let i = 0; i < expectedTotal; i++) {
    const item = preparedItems[i];
    if (!item || !String(item.audio_base64 || '').trim()) {
      throw new Error(
        `Voice over untuk skrip ke-${i + 1} belum siap. Semua skrip wajib memiliki voice over sebelum lanjut.`
      );
    }
  }
}

export interface BatchClipCutProgress {
  phase: 'generating_vo' | 'aligning_srt' | 'uploading_clipcut' | 'done';
  completed: number;
  total: number;
  currentTitle: string;
  usedCacheCount: number;
  percent?: number;
  detailText?: string;
  readyCount?: number;
  failedCount?: number;
  itemsStatus?: BatchVoItemStatus[];
}

export interface Step5SyncResult {
  response: GagaswaraBatchImportResponse;
  cachedVoCount: number;
  totalScripts: number;
  recommendedStep: 'express' | 'videos' | 'editor';
  fingerprint: string;
}

/**
 * Smart routing rule for Step 5 (`Edit Video`):
 * Never trap the user inside an empty Timeline Editor when the project has 0 footage.
 */
export function resolveSmartClipCutStep(
  summary?: CampaignSummary | null,
  options?: { hasVideoUnit?: boolean }
): 'express' | 'videos' | 'editor' {
  if (!summary) return 'express';
  const footageCount =
    (summary.stok?.detail_tersedia || 0) +
    (summary.stok?.demo_tersedia || 0) +
    (summary.stok?.umum_tersedia || 0);
  if (options?.hasVideoUnit && footageCount > 0) {
    return 'editor';
  }
  if ((summary.progres?.total_video || 0) > 0 && (footageCount > 0 || (summary.progres?.selesai || 0) > 0)) {
    return 'videos';
  }
  return 'express';
}

export function buildGagaswaraSyncFingerprint(params: {
  gagaswaraProjectId: string;
  campaignTitle: string;
  scripts: ScriptItem[];
  voiceOverSettings?: VoiceOverSettings | null;
  platformTarget?: PlatformTarget;
  ritmeEditing?: RitmeEditing;
  gayaEdit?: EditStylePreset;
  ctaJenis?: CtaJenis;
}): string {
  const settingsSig = params.voiceOverSettings
    ? buildVoiceOverSettingsSignature(params.voiceOverSettings)
    : 'default';
  const scriptSig = params.scripts
    .map((s) => {
      const spoken = extractCanonicalNarrationText(s);
      const vis = (s.segments || [])
        .map((seg) => `${seg.segmentName}|${seg.visualDirection}|${seg.overlayText || ''}`)
        .join('~');
      return `${s.id}::${s.title}::${hashVoiceOverText(spoken)}::${hashVoiceOverText(vis)}`;
    })
    .join(';');
  return hashVoiceOverText(
    [
      params.gagaswaraProjectId,
      params.campaignTitle,
      params.platformTarget || '',
      params.ritmeEditing || '',
      params.gayaEdit || '',
      params.ctaJenis || '',
      settingsSig,
      scriptSig,
    ].join('|')
  );
}

export function extractSpokenScriptForVoiceOver(script: ScriptItem): {
  spokenText: string;
  hookOverlay: string;
  ctaText: string;
  structureId?: string;
  segments: ClipCutSegmentInput[];
} {
  const segList = Array.isArray(script.segments) ? script.segments : [];
  const spokenText = extractCanonicalNarrationText(script);

  const ctaSegment =
    segList.find((s) => String(s.segmentName || '').toUpperCase().includes('CTA')) ||
    segList[segList.length - 1];
  const ctaText =
    ctaSegment?.overlayText?.trim() ||
    cleanSpokenParagraph(ctaSegment?.spokenDialogue || '').slice(0, 80) ||
    'Cek produknya di keranjang sekarang!';

  const hookOverlay =
    script.hookOverlayText?.trim() ||
    segList[0]?.overlayText?.trim() ||
    script.title ||
    '';

  return {
    spokenText,
    hookOverlay: hookOverlay.slice(0, 280),
    ctaText: ctaText.slice(0, 280),
    ...(script.scriptStructure ? { structureId: script.scriptStructure } : {}),
    segments: segList.map((s) => ({
      spokenDialogue: s.spokenDialogue,
      roleLabel: s.segmentName,
      visualDirection: s.visualDirection,
      overlayText: s.overlayText,
      timeRange: s.timeRange,
    })),
  };
}


export async function generateSrtForSingleScript(params: {
  audioBlob?: Blob | null;
  audioBase64?: string;
  audioExt?: 'wav' | 'mp3' | 'm4a';
  scriptText: string;
  segments?: ClipCutSegmentInput[];
  cacheKey?: string;
  settingsSignature?: string;
  cacheSourceText?: string;
  forceRealign?: boolean;
  signal?: AbortSignal;
}): Promise<{
  srtText: string;
  cueSegmentMap: number[];
  method: CachedSrtMethod;
  usedSrtCache?: boolean;
}> {
  const cleanText = cleanSpokenMultilineText(params.scriptText);
  if (!cleanText) return { srtText: '', cueSegmentMap: [], method: 'client_fallback' };

  const sourceTextForCache = params.cacheSourceText || params.scriptText || cleanText;

  if (params.cacheKey && !params.forceRealign) {
    try {
      const cached = await loadCachedVoiceOver(params.cacheKey);
      if (
        shouldUseCachedSrt(cached, sourceTextForCache, params.settingsSignature, {
          allowClientFallback: false,
        }) &&
        cached?.srtText
      ) {
        return {
          srtText: cached.srtText,
          cueSegmentMap: Array.isArray(cached.cueSegmentMap) ? cached.cueSegmentMap : [],
          method: cached.srtMethod || 'ffmpeg_silence_align',
          usedSrtCache: true,
        };
      }
    } catch {
      // Proceed to align if cache check fails
    }
  }

  let audioBase64 = params.audioBase64 || '';
  const audioExt = params.audioExt || 'wav';

  if (!audioBase64 && params.audioBlob) {
    audioBase64 = await blobToBase64(params.audioBlob);
  }

  if (audioBase64) {
    try {
      const aligned = await clipcutApi.alignSrt(
        {
          audio_base64: audioBase64,
          audio_ext: audioExt,
          script_text: cleanText,
          segments: params.segments,
          max_words_per_cue: 7,
        },
        { signal: params.signal }
      );
      if (aligned?.srt_text?.trim()) {
        const cueSegmentMap = Array.isArray(aligned.cues)
          ? aligned.cues
              .map((c) => c.segment_index)
              .filter((idx): idx is number => typeof idx === 'number' && Number.isInteger(idx))
          : [];
        const method: CachedSrtMethod = aligned.method || 'ffmpeg_silence_align';
        if (params.cacheKey) {
          await saveCachedVoiceOverSrt({
            cacheKey: params.cacheKey,
            sourceText: sourceTextForCache,
            settingsSignature: params.settingsSignature,
            srtText: aligned.srt_text,
            cueSegmentMap,
            srtMethod: method,
          }).catch(() => {});
        }
        return {
          srtText: aligned.srt_text,
          cueSegmentMap,
          method,
          usedSrtCache: false,
        };
      }
    } catch (err: any) {
      if (params.signal?.aborted) {
        throw err;
      }
      // Fall back locally if align endpoint fails or times out
    }
  }

  const estimatedDur = params.audioBlob
    ? await estimateWavBlobDurationSeconds(params.audioBlob)
    : 0;
  const fallback = buildFallbackSrtWithSegmentMapFromScript(cleanText, estimatedDur, params.segments, 7);
  if (params.cacheKey && fallback.srtText) {
    await saveCachedVoiceOverSrt({
      cacheKey: params.cacheKey,
      sourceText: sourceTextForCache,
      settingsSignature: params.settingsSignature,
      srtText: fallback.srtText,
      cueSegmentMap: fallback.cueSegmentMap,
      srtMethod: 'client_fallback',
    }).catch(() => {});
  }
  return {
    srtText: fallback.srtText,
    cueSegmentMap: fallback.cueSegmentMap,
    method: 'client_fallback',
    usedSrtCache: false,
  };
}

/**
 * Inspects IndexedDB VO cache for all scripts without triggering Gemini TTS,
 * returning counts and prepared payloads (with audio/SRT attached when cached).
 */
export async function collectCachedVoiceOversForScripts(params: {
  scripts: ScriptItem[];
  sourceOrigin: 'gagaswara_affiliate' | 'gagaswara_creator';
  productName: string;
  productCategory?: string;
  daftarBukti?: string[];
  voiceOverSettings: VoiceOverSettings;
}): Promise<{
  cachedCount: number;
  cachedSrtCount: number;
  totalScripts: number;
  items: GagaswaraBatchImportItemPayload[];
}> {
  const settingsSignature = buildVoiceOverSettingsSignature(params.voiceOverSettings);
  const items: GagaswaraBatchImportItemPayload[] = [];
  let cachedCount = 0;
  let cachedSrtCount = 0;

  for (let i = 0; i < params.scripts.length; i++) {
    const script = params.scripts[i];
    const { spokenText, hookOverlay, ctaText, segments } = extractSpokenScriptForVoiceOver(script);
    const scriptTitle = (script.title || `Skrip ${i + 1}`).trim();

    const cacheKey = buildVoiceOverCacheKey({
      scriptId: script.id,
      scriptNumber: i + 1,
      productName: params.productName,
      sourceText: spokenText,
    });

    const cached = await loadCachedVoiceOver(cacheKey);
    let audioBase64: string | undefined;
    let audioExt: 'wav' | 'mp3' | 'm4a' | undefined;
    let srtText: string | undefined;
    let cueSegmentMap: number[] | undefined;
    let srtMethod: CachedSrtMethod | undefined;

    if (shouldUseCachedVoiceOver(cached, spokenText, settingsSignature) && cached) {
      cachedCount++;
      audioBase64 = await blobToBase64(cached.audioBlob);
      const mime = (cached.audioBlob.type || '').toLowerCase();
      audioExt = mime.includes('mpeg') || mime.includes('mp3') ? 'mp3' : 'wav';
      if (
        shouldUseCachedSrt(cached, spokenText, settingsSignature, {
          allowClientFallback: true,
        }) &&
        cached.srtText
      ) {
        cachedSrtCount++;
        srtText = cached.srtText;
        srtMethod = cached.srtMethod || 'ffmpeg_silence_align';
        cueSegmentMap =
          Array.isArray(cached.cueSegmentMap) && cached.cueSegmentMap.length > 0
            ? cached.cueSegmentMap
            : undefined;
      } else {
        const dur = await estimateWavBlobDurationSeconds(cached.audioBlob);
        const fallback = buildFallbackSrtWithSegmentMapFromScript(spokenText, dur, segments, 7);
        srtText = fallback.srtText || undefined;
        srtMethod = 'client_fallback';
        cueSegmentMap = fallback.cueSegmentMap.length ? fallback.cueSegmentMap : undefined;
      }
    }

    const blueprint = buildGagaswaraBlueprintFromScriptItem({
      script,
      scriptOrder: i + 1,
      sourceOrigin: params.sourceOrigin,
      productName: params.productName,
      productCategory: params.productCategory,
      daftarBukti: params.daftarBukti,
      hookOverlay,
      ctaText,
      cueSegmentMap,
      srtMethod,
    });

    items.push({
      script_id: script.id,
      script_order: i + 1,
      script_title: formatConsistentScriptTitle({
        order: i + 1,
        rawTitle: scriptTitle,
      }),
      script_text: spokenText,
      ...(srtText ? { srt_text: srtText } : {}),
      ...(srtMethod ? { srt_method: srtMethod } : {}),
      ...(audioBase64 ? { audio_base64: audioBase64, audio_ext: audioExt } : {}),
      hook_overlay: hookOverlay,
      cta_text: ctaText,
      ...(blueprint.structure_id ? { structure_id: blueprint.structure_id } : {}),
      ...(blueprint.structure_name ? { structure_name: blueprint.structure_name } : {}),
      gagaswara_blueprint: blueprint,
    });
  }

  return {
    cachedCount,
    cachedSrtCount,
    totalScripts: params.scripts.length,
    items,
  };
}

/**
 * Handshake sync when entering Step 5 (`Edit Video`).
 * Syncs campaign metadata, Gagaswara blueprints, and any already-cached VO+SRT
 * without forcing Gemini TTS calls upfront.
 */
export async function syncGagaswaraScriptsToClipCut(params: {
  gagaswaraProjectId: string;
  productId?: string;
  projectId?: string;
  projectName?: string;
  waveId?: string;
  waveNumber?: number;
  waveCode?: string;
  sourceOrigin: 'gagaswara_affiliate' | 'gagaswara_creator';
  campaignTitle: string;
  productName: string;
  productCategory?: string;
  daftarBukti?: string[];
  platformTarget?: PlatformTarget;
  ritmeEditing?: RitmeEditing;
  gayaEdit?: EditStylePreset;
  ctaJenis?: CtaJenis;
  preset?: string;
  footageMode?: FootageMode;
  scripts: ScriptItem[];
  voiceOverSettings: VoiceOverSettings;
  replaceUnconsumed?: boolean;
}): Promise<Step5SyncResult> {
  if (!params.scripts.length) {
    throw new Error('Belum ada skrip yang siap disinkronkan ke editor video.');
  }

  const collected = await collectCachedVoiceOversForScripts({
    scripts: params.scripts,
    sourceOrigin: params.sourceOrigin,
    productName: params.productName,
    productCategory: params.productCategory,
    daftarBukti: params.daftarBukti,
    voiceOverSettings: params.voiceOverSettings,
  });

  const recommendedFootageMode =
    params.footageMode ||
    inferRecommendedFootageMode([params.productCategory, params.productName, params.preset].filter(Boolean).join(' '));

  const response = await importPreparedItemsInChunks({
    basePayload: {
      gagaswara_project_id: params.gagaswaraProjectId,
      ...(params.productId ? { product_id: params.productId } : {}),
      ...(params.projectId ? { project_id: params.projectId } : {}),
      ...(params.projectName ? { project_name: params.projectName } : {}),
      ...(params.waveId ? { wave_id: params.waveId } : {}),
      ...(typeof params.waveNumber === 'number' && params.waveNumber > 0 ? { wave_number: params.waveNumber } : {}),
      ...(params.waveCode ? { wave_code: params.waveCode } : {}),
      source_origin: params.sourceOrigin,
      campaign_title: params.campaignTitle,
      product_name: params.productName,
      ...(params.productCategory ? { product_category: params.productCategory } : {}),
      ...(params.daftarBukti?.length ? { daftar_bukti: params.daftarBukti } : {}),
      ...(params.platformTarget ? { platform_target: params.platformTarget } : {}),
      ...(params.ritmeEditing ? { ritme_editing: params.ritmeEditing } : {}),
      ...(params.gayaEdit ? { gaya_edit: params.gayaEdit } : {}),
      ...(params.ctaJenis ? { cta_jenis: params.ctaJenis } : {}),
      ...(params.preset ? { preset: params.preset } : {}),
      footage_mode: recommendedFootageMode,
      hook_overlay: collected.items[0]?.hook_overlay || '',
      cta_text: collected.items[0]?.cta_text || '',
    },
    items: collected.items,
    replaceUnconsumed: params.replaceUnconsumed ?? true,
  });

  return {
    response,
    cachedVoCount: collected.cachedCount,
    totalScripts: collected.totalScripts,
    recommendedStep: resolveSmartClipCutStep(response.campaign_summary),
    fingerprint: buildGagaswaraSyncFingerprint({
      gagaswaraProjectId: params.gagaswaraProjectId,
      campaignTitle: params.campaignTitle,
      scripts: params.scripts,
      voiceOverSettings: params.voiceOverSettings,
      platformTarget: params.platformTarget,
      ritmeEditing: params.ritmeEditing,
      gayaEdit: params.gayaEdit,
      ctaJenis: params.ctaJenis,
    }),
  };
}

const MAX_IMPORT_BATCH_PAYLOAD_BYTES = 9_500_000;
const MAX_IMPORT_BATCH_ITEMS = 4;

function estimateBatchItemBytes(item: GagaswaraBatchImportItemPayload): number {
  return (
    (item.audio_base64?.length || 0) +
    (item.srt_text?.length || 0) +
    (item.script_text?.length || 0) +
    12_288
  );
}

function splitPreparedItemsIntoSafeBatches(
  items: GagaswaraBatchImportItemPayload[]
): GagaswaraBatchImportItemPayload[][] {
  if (items.length <= 1) return items.length ? [items] : [];
  const batches: GagaswaraBatchImportItemPayload[][] = [];
  let current: GagaswaraBatchImportItemPayload[] = [];
  let currentBytes = 0;

  for (const item of items) {
    const itemBytes = estimateBatchItemBytes(item);
    const wouldExceedBytes = current.length > 0 && currentBytes + itemBytes > MAX_IMPORT_BATCH_PAYLOAD_BYTES;
    const wouldExceedCount = current.length >= MAX_IMPORT_BATCH_ITEMS;
    if (wouldExceedBytes || wouldExceedCount) {
      batches.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(item);
    currentBytes += itemBytes;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

async function importPreparedItemsInChunks(params: {
  basePayload: {
    gagaswara_project_id: string;
    product_id?: string;
    project_id?: string;
    project_name?: string;
    wave_id?: string;
    wave_number?: number;
    wave_code?: string;
    source_origin: 'gagaswara_affiliate' | 'gagaswara_creator';
    campaign_title: string;
    product_name: string;
    product_category?: string;
    daftar_bukti?: string[];
    platform_target?: PlatformTarget;
    ritme_editing?: RitmeEditing;
    gaya_edit?: EditStylePreset;
    cta_jenis?: CtaJenis;
    preset?: string;
    footage_mode: FootageMode;
    hook_overlay: string;
    cta_text: string;
  };
  items: GagaswaraBatchImportItemPayload[];
  replaceUnconsumed: boolean;
  onChunkUploaded?: (chunkIndex: number, totalChunks: number) => void;
}): Promise<GagaswaraBatchImportResponse> {
  const normalizedItems = params.items.map((item, idx) => ({
    ...item,
    script_order: item.script_order && item.script_order > 0 ? item.script_order : idx + 1,
    ...(item.gagaswara_blueprint
      ? {
          gagaswara_blueprint: {
            ...item.gagaswara_blueprint,
            script_order:
              item.gagaswara_blueprint.script_order && item.gagaswara_blueprint.script_order > 0
                ? item.gagaswara_blueprint.script_order
                : item.script_order && item.script_order > 0
                  ? item.script_order
                  : idx + 1,
          },
        }
      : {}),
  }));
  const batches = splitPreparedItemsIntoSafeBatches(normalizedItems);
  let campaignId: string | undefined;
  let createdCampaign = false;
  let mergedResponse: GagaswaraBatchImportResponse | null = null;
  const allImportedItems: GagaswaraBatchImportResponse['items'] = [];
  let totalImportedCount = 0;

  for (let b = 0; b < batches.length; b++) {
    const chunk = batches[b];
    const res = await clipcutApi.importBatchFromGagaswara({
      ...params.basePayload,
      ...(campaignId ? { campaign_id: campaignId } : {}),
      replace_unconsumed: b === 0 ? params.replaceUnconsumed : false,
      items: chunk,
    });
    if (!campaignId && res.campaign_id) {
      campaignId = res.campaign_id;
    }
    createdCampaign = createdCampaign || Boolean(res.created_campaign);
    totalImportedCount += res.imported_count || chunk.length;
    if (Array.isArray(res.items)) {
      allImportedItems.push(...res.items);
    }
    mergedResponse = {
      ...res,
      created_campaign: createdCampaign,
      imported_count: totalImportedCount,
      items: allImportedItems,
    };
    params.onChunkUploaded?.(b + 1, batches.length);
  }

  if (!mergedResponse) {
    throw new Error('Tidak ada item skrip untuk dikirim ke Edit Video.');
  }
  return mergedResponse;
}

async function generateVoiceOverBlobWithLongSupport(params: {
  spokenText: string;
  voiceOverSettings: VoiceOverSettings;
  personalVoiceProfiles: PersonalVoiceProfile[];
  apiKey?: string;
  signal?: AbortSignal;
}) {
  const personalProfile =
    params.voiceOverSettings.voiceMode === 'personal'
      ? params.personalVoiceProfiles.find(
          (p) => p.id === params.voiceOverSettings.selectedPersonalProfileId
        ) || null
      : null;

  const chunks = splitVoiceOverTextIntoChunks(params.spokenText, VO_DEFAULT_CHUNK_MAX_CHARS);
  const safeChunks = chunks.length > 0 ? chunks : [params.spokenText];

  if (safeChunks.length === 1) {
    const res = await generateVoiceOver({
      text: safeChunks[0],
      voiceMode: params.voiceOverSettings.voiceMode,
      presetVoice: params.voiceOverSettings.selectedPresetVoice,
      personalProfile,
      style: params.voiceOverSettings.style,
      pace: params.voiceOverSettings.pace,
      accent: params.voiceOverSettings.accent,
      pronunciationRules: params.voiceOverSettings.pronunciationRules,
      apiKey: params.apiKey,
      signal: params.signal,
    });
    if (res.audioUrl) URL.revokeObjectURL(res.audioUrl);
    return {
      audioBlob: res.audioBlob,
      voiceUsed: res.voiceUsed,
      modelUsed: res.modelUsed,
      replicationMode: res.replicationMode,
    };
  }

  const wavBuffers: Uint8Array[] = new Array(safeChunks.length);
  let lastMeta: {
    voiceUsed: any;
    modelUsed: string;
    replicationMode: 'preset' | 'audio_analysis_voice_design';
  } = {
    voiceUsed: params.voiceOverSettings.selectedPresetVoice,
    modelUsed: 'gemini-tts',
    replicationMode: 'preset',
  };

  let nextChunkIdx = 0;
  const workerCount = Math.min(2, safeChunks.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = nextChunkIdx++;
        if (idx >= safeChunks.length) break;
        const chunkText = safeChunks[idx];
        const res = await generateVoiceOver({
          text: chunkText,
          voiceMode: params.voiceOverSettings.voiceMode,
          presetVoice: params.voiceOverSettings.selectedPresetVoice,
          personalProfile,
          style: params.voiceOverSettings.style,
          pace: params.voiceOverSettings.pace,
          accent: params.voiceOverSettings.accent,
          pronunciationRules: params.voiceOverSettings.pronunciationRules,
          apiKey: params.apiKey,
          signal: params.signal,
        });
        if (res.audioUrl) URL.revokeObjectURL(res.audioUrl);
        const arrBuf = await res.audioBlob.arrayBuffer();
        wavBuffers[idx] = new Uint8Array(arrBuf);
        lastMeta = {
          voiceUsed: res.voiceUsed,
          modelUsed: res.modelUsed,
          replicationMode: res.replicationMode,
        };
      }
    })
  );

  const mergedWav = concatenateWavUint8Arrays(wavBuffers, 120);
  const mergedBuffer = new ArrayBuffer(mergedWav.byteLength);
  new Uint8Array(mergedBuffer).set(mergedWav);
  return {
    audioBlob: new Blob([mergedBuffer], { type: 'audio/wav' }),
    ...lastMeta,
  };
}

export async function hasFreshCachedVoiceOverForScript(params: {
  script: ScriptItem;
  scriptIndex?: number;
  productName: string;
  voiceOverSettings: VoiceOverSettings;
}): Promise<{
  cachedBlob: Blob | null;
  cachedSrtText: string | null;
  cachedCueSegmentMap: number[] | null;
  cachedSrtMethod: CachedSrtMethod | null;
  spokenText: string;
  cacheKey: string;
  settingsSignature: string;
}> {
  const { spokenText } = extractSpokenScriptForVoiceOver(params.script);
  const settingsSignature = buildVoiceOverSettingsSignature(params.voiceOverSettings);
  const cacheKey = buildVoiceOverCacheKey({
    scriptId: params.script.id,
    scriptNumber: (params.scriptIndex ?? 0) + 1,
    productName: params.productName,
    sourceText: spokenText,
  });
  if (!spokenText) {
    return {
      cachedBlob: null,
      cachedSrtText: null,
      cachedCueSegmentMap: null,
      cachedSrtMethod: null,
      spokenText,
      cacheKey,
      settingsSignature,
    };
  }
  const cached = await loadCachedVoiceOver(cacheKey);
  if (shouldUseCachedVoiceOver(cached, spokenText, settingsSignature) && cached) {
    const hasAlignedSrt =
      shouldUseCachedSrt(cached, spokenText, settingsSignature, {
        allowClientFallback: false,
      }) && Boolean(cached.srtText);
    return {
      cachedBlob: cached.audioBlob,
      cachedSrtText: hasAlignedSrt ? cached.srtText || null : null,
      cachedCueSegmentMap:
        hasAlignedSrt && Array.isArray(cached.cueSegmentMap) ? cached.cueSegmentMap : null,
      cachedSrtMethod: hasAlignedSrt ? cached.srtMethod || 'ffmpeg_silence_align' : null,
      spokenText,
      cacheKey,
      settingsSignature,
    };
  }
  return {
    cachedBlob: null,
    cachedSrtText: null,
    cachedCueSegmentMap: null,
    cachedSrtMethod: null,
    spokenText,
    cacheKey,
    settingsSignature,
  };
}

export async function ensureVoiceOverBlobForScript(params: {
  script: ScriptItem;
  scriptIndex?: number;
  productName: string;
  voiceOverSettings: VoiceOverSettings;
  personalVoiceProfiles: PersonalVoiceProfile[];
  apiKey?: string;
  hasApiKey?: boolean;
  signal?: AbortSignal;
}): Promise<{
  audioBlob: Blob | null;
  usedCache: boolean;
  spokenText: string;
}> {
  const { cachedBlob, spokenText, cacheKey, settingsSignature } =
    await hasFreshCachedVoiceOverForScript({
      script: params.script,
      scriptIndex: params.scriptIndex,
      productName: params.productName,
      voiceOverSettings: params.voiceOverSettings,
    });

  if (!spokenText) {
    return { audioBlob: null, usedCache: false, spokenText: '' };
  }

  if (cachedBlob) {
    return { audioBlob: cachedBlob, usedCache: true, spokenText };
  }

  if (params.signal?.aborted) {
    const abortErr = new Error('Proses pembuatan Voice Over dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  if (!params.hasApiKey && !params.apiKey?.trim()) {
    const missingErr: any = new Error(
      'Masukkan API Key Gemini terlebih dahulu untuk membuat Voice Over otomatis.'
    );
    missingErr.isMissingKey = true;
    throw missingErr;
  }

  const generated = await generateVoiceOverBlobWithLongSupport({
    spokenText,
    voiceOverSettings: params.voiceOverSettings,
    personalVoiceProfiles: params.personalVoiceProfiles,
    apiKey: params.apiKey,
    signal: params.signal,
  });

  const now = Date.now();
  await saveCachedVoiceOver({
    cacheKey,
    sourceTextHash: hashVoiceOverText(spokenText),
    settingsSignature,
    voText: normalizeVoiceOverSourceText(spokenText),
    audioBlob: generated.audioBlob,
    voiceUsed: generated.voiceUsed,
    modelUsed: generated.modelUsed,
    replicationMode: generated.replicationMode,
    createdAt: now,
    updatedAt: now,
  });

  return { audioBlob: generated.audioBlob, usedCache: false, spokenText };
}

interface PreparedBatchVoSrtResult {
  preparedItems: GagaswaraBatchImportItemPayload[];
  itemsStatus: BatchVoItemStatus[];
  usedCacheCount: number;
  srtReadyCount: number;
  readyCount: number;
  total: number;
}

async function prepareBatchVoiceOverAndSrtItems(params: {
  scripts: ScriptItem[];
  sourceOrigin: 'gagaswara_affiliate' | 'gagaswara_creator';
  productName: string;
  productCategory?: string;
  daftarBukti?: string[];
  waveId?: string;
  voiceOverSettings: VoiceOverSettings;
  personalVoiceProfiles: PersonalVoiceProfile[];
  apiKey?: string;
  forceRegenerate?: boolean;
  includeAudioBase64?: boolean;
  includeBlueprint?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: BatchClipCutProgress) => void;
}): Promise<PreparedBatchVoSrtResult> {
  const total = params.scripts.length;
  if (total === 0) {
    throw new Error('Belum ada skrip yang siap dibuatkan Voice Over.');
  }

  const includeAudioBase64 = params.includeAudioBase64 !== false;
  const includeBlueprint = params.includeBlueprint !== false;
  const settingsSignature = buildVoiceOverSettingsSignature(params.voiceOverSettings);
  const preparedItems: Array<GagaswaraBatchImportItemPayload | undefined> = new Array(total);
  const scriptFractions = new Array<number>(total).fill(0);
  const itemsStatus: BatchVoItemStatus[] = params.scripts.map((s, idx) => ({
    index: idx,
    scriptId: String(s.id || `script-${idx + 1}`),
    title: (s.title || `Skrip ${idx + 1}`).trim(),
    status: 'waiting',
  }));

  let usedCacheCount = 0;
  let srtReadyCount = 0;
  let readyCount = 0;
  let failedCount = 0;
  let sawMissingKeyError = false;

  const isUserAbort = (err: unknown): boolean =>
    Boolean(params.signal?.aborted) ||
    (err instanceof Error && err.name === 'AbortError');

  const maxPrepPercent = includeBlueprint ? 86 : 96;
  const computePrepPercent = (): number => {
    const sum = scriptFractions.reduce((acc, v) => acc + v, 0);
    return Math.max(6, Math.min(maxPrepPercent, Math.round((sum / Math.max(1, total)) * maxPrepPercent)));
  };

  const emitPrepProgress = (
    phase: 'generating_vo' | 'aligning_srt',
    title: string,
    detailText: string
  ) => {
    params.onProgress?.({
      phase,
      completed: readyCount + failedCount,
      total,
      currentTitle: title,
      usedCacheCount,
      percent: computePrepPercent(),
      detailText,
      readyCount,
      failedCount,
      itemsStatus: itemsStatus.map((item) => ({ ...item })),
    });
  };

  let nextScriptIdx = 0;
  const workerCount = Math.min(2, total);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const i = nextScriptIdx++;
        if (i >= total) break;
        if (params.signal?.aborted) {
          const abortErr = new Error('Proses pembuatan VO & SRT massal dibatalkan.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        const script = params.scripts[i];
        const { spokenText, hookOverlay, ctaText, segments } = extractSpokenScriptForVoiceOver(script);
        const scriptTitle = (script.title || `Skrip ${i + 1}`).trim();

        const textValidationError = validateBatchSpokenText(spokenText);
        if (textValidationError) {
          itemsStatus[i] = {
            ...itemsStatus[i],
            status: 'failed',
            error: textValidationError,
          };
          scriptFractions[i] = 1;
          failedCount++;
          emitPrepProgress(
            'generating_vo',
            scriptTitle,
            `Gagal (${i + 1}/${total}): ${textValidationError}`
          );
          continue;
        }

        itemsStatus[i] = {
          ...itemsStatus[i],
          status: 'generating',
          error: undefined,
        };
        scriptFractions[i] = Math.max(scriptFractions[i], 0.08);
        emitPrepProgress(
          'generating_vo',
          scriptTitle,
          total > 1
            ? `Membuat Voice Over AI (${i + 1}/${total}): ${scriptTitle}`
            : `Membuat Voice Over AI: ${scriptTitle}`
        );

        let voTicker: ReturnType<typeof setInterval> | null = null;
        let srtTicker: ReturnType<typeof setInterval> | null = null;

        try {
          const cacheKey = buildVoiceOverCacheKey({
            scriptId: script.id,
            scriptNumber: i + 1,
            productName: params.productName,
            sourceText: spokenText,
          });

          let audioBlob: Blob | null = null;
          const cached = params.forceRegenerate ? null : await loadCachedVoiceOver(cacheKey);
          const hasFreshVo =
            !params.forceRegenerate &&
            shouldUseCachedVoiceOver(cached, spokenText, settingsSignature) &&
            Boolean(cached);

          if (hasFreshVo && cached) {
            audioBlob = cached.audioBlob;
            usedCacheCount++;
            itemsStatus[i] = { ...itemsStatus[i], usedCache: true };
          } else {
            voTicker = setInterval(() => {
              if (scriptFractions[i] < 0.48) {
                scriptFractions[i] = Math.min(0.48, scriptFractions[i] + 0.05);
                emitPrepProgress(
                  'generating_vo',
                  scriptTitle,
                  total > 1
                    ? `Menghasilkan audio VO (${i + 1}/${total}): ${scriptTitle}`
                    : `Menghasilkan audio Voice Over: ${scriptTitle}`
                );
              }
            }, 1200);
            try {
              const generated = await generateVoiceOverBlobWithLongSupport({
                spokenText,
                voiceOverSettings: params.voiceOverSettings,
                personalVoiceProfiles: params.personalVoiceProfiles,
                apiKey: params.apiKey,
                signal: params.signal,
              });
              audioBlob = generated.audioBlob;
              const now = Date.now();
              await saveCachedVoiceOver({
                cacheKey,
                sourceTextHash: hashVoiceOverText(spokenText),
                settingsSignature,
                voText: normalizeVoiceOverSourceText(spokenText),
                audioBlob,
                voiceUsed: generated.voiceUsed,
                modelUsed: generated.modelUsed,
                replicationMode: generated.replicationMode,
                isManualUnique: false,
                ...(params.waveId ? { waveId: params.waveId } : {}),
                createdAt: now,
                updatedAt: now,
              });
            } finally {
              if (voTicker) {
                clearInterval(voTicker);
                voTicker = null;
              }
            }
          }

          if (params.signal?.aborted) {
            const abortErr = new Error('Proses pembuatan VO & SRT massal dibatalkan.');
            abortErr.name = 'AbortError';
            throw abortErr;
          }

          if (!audioBlob || audioBlob.size === 0) {
            throw new Error('Audio voice over kosong atau gagal dibuat.');
          }

          itemsStatus[i] = { ...itemsStatus[i], status: 'aligning' };
          scriptFractions[i] = Math.max(scriptFractions[i], 0.56);

          const hasFreshSrt =
            hasFreshVo &&
            shouldUseCachedSrt(cached, spokenText, settingsSignature, {
              allowClientFallback: !includeBlueprint,
            }) &&
            Boolean(cached?.srtText);

          if (!hasFreshSrt) {
            emitPrepProgress(
              'aligning_srt',
              scriptTitle,
              total > 1
                ? `Menyelaraskan subtitle .srt (${i + 1}/${total}): ${scriptTitle}`
                : `Menyelaraskan subtitle .srt: ${scriptTitle}`
            );
            srtTicker = setInterval(() => {
              if (scriptFractions[i] < 0.84) {
                scriptFractions[i] = Math.min(0.84, scriptFractions[i] + 0.04);
                emitPrepProgress(
                  'aligning_srt',
                  scriptTitle,
                  total > 1
                    ? `Menyelaraskan waktu kata .srt (${i + 1}/${total}): ${scriptTitle}`
                    : `Menyelaraskan waktu kata .srt: ${scriptTitle}`
                );
              }
            }, 1100);
          }

          let srtText = '';
          let srtMethod: CachedSrtMethod = 'ffmpeg_silence_align';
          let cueSegmentMap: number[] = [];
          let audioBase64 = '';
          let audioExt: 'wav' | 'mp3' | 'm4a' = 'wav';

          try {
            const mime = (audioBlob.type || '').toLowerCase();
            audioExt = mime.includes('mpeg') || mime.includes('mp3') ? 'mp3' : 'wav';
            if (includeAudioBase64 || !hasFreshSrt) {
              audioBase64 = await blobToBase64(audioBlob);
            }

            const srtRes =
              hasFreshSrt && cached?.srtText
                ? {
                    srtText: cached.srtText,
                    cueSegmentMap: Array.isArray(cached.cueSegmentMap) ? cached.cueSegmentMap : [],
                    method: (cached.srtMethod || 'ffmpeg_silence_align') as CachedSrtMethod,
                  }
                : await generateSrtForSingleScript({
                    audioBlob,
                    audioBase64,
                    audioExt,
                    scriptText: spokenText,
                    segments,
                    cacheKey,
                    settingsSignature,
                    cacheSourceText: spokenText,
                    forceRealign: params.forceRegenerate,
                    signal: params.signal,
                  });
            srtText = srtRes.srtText;
            srtMethod = srtRes.method;
            cueSegmentMap = srtRes.cueSegmentMap;
          } finally {
            if (srtTicker) {
              clearInterval(srtTicker);
              srtTicker = null;
            }
          }

          if (includeAudioBase64 && !String(audioBase64 || '').trim()) {
            throw new Error('Data audio voice over tidak valid.');
          }
          if (srtText.trim()) {
            srtReadyCount++;
          }

          const blueprint = includeBlueprint
            ? buildGagaswaraBlueprintFromScriptItem({
                script,
                scriptOrder: i + 1,
                sourceOrigin: params.sourceOrigin,
                productName: params.productName,
                productCategory: params.productCategory,
                daftarBukti: params.daftarBukti,
                hookOverlay,
                ctaText,
                cueSegmentMap: cueSegmentMap.length > 0 ? cueSegmentMap : undefined,
                srtMethod,
              })
            : undefined;

          preparedItems[i] = {
            script_id: script.id,
            script_order: i + 1,
            script_title: formatConsistentScriptTitle({
              order: i + 1,
              rawTitle: scriptTitle,
            }),
            script_text: spokenText,
            srt_text: srtText,
            srt_method: srtMethod,
            audio_base64: audioBase64,
            audio_ext: audioExt,
            hook_overlay: hookOverlay,
            cta_text: ctaText,
            ...(blueprint?.structure_id ? { structure_id: blueprint.structure_id } : {}),
            ...(blueprint?.structure_name ? { structure_name: blueprint.structure_name } : {}),
            ...(blueprint ? { gagaswara_blueprint: blueprint } : {}),
          };

          itemsStatus[i] = { ...itemsStatus[i], status: 'ready', error: undefined };
          scriptFractions[i] = 1;
          readyCount++;
          emitPrepProgress(
            'aligning_srt',
            scriptTitle,
            total > 1
              ? `${readyCount} dari ${total} voice over siap`
              : includeBlueprint
                ? `Audio VO & SRT siap dikirim ke Studio`
                : `Audio VO & SRT siap diunduh`
          );
        } catch (err: any) {
          if (voTicker) {
            clearInterval(voTicker);
            voTicker = null;
          }
          if (srtTicker) {
            clearInterval(srtTicker);
            srtTicker = null;
          }
          if (isUserAbort(err)) {
            throw err;
          }
          if (err?.isMissingKey) {
            sawMissingKeyError = true;
          }
          const errorMessage = String(err?.message || 'Gagal membuat voice over untuk skrip ini.').trim();
          itemsStatus[i] = {
            ...itemsStatus[i],
            status: 'failed',
            error: errorMessage,
          };
          scriptFractions[i] = 1;
          failedCount++;
          emitPrepProgress(
            'generating_vo',
            scriptTitle,
            `Gagal (${scriptTitle}): ${errorMessage}`
          );
        }
      }
    })
  );

  const failedItems = itemsStatus.filter((item) => item.status === 'failed');
  if (failedItems.length > 0) {
    throw new BatchVoiceOverPartialError({
      readyCount,
      total,
      failedItems,
      itemsStatus: itemsStatus.map((item) => ({ ...item })),
      isMissingKey: sawMissingKeyError,
    });
  }

  if (includeAudioBase64) {
    assertBatchVoiceOverParity(total, preparedItems);
  }

  return {
    preparedItems: preparedItems as GagaswaraBatchImportItemPayload[],
    itemsStatus: itemsStatus.map((item) => ({ ...item })),
    usedCacheCount,
    srtReadyCount,
    readyCount,
    total,
  };
}

export async function runBatchVoiceOverAndSrtOnly(params: {
  sourceOrigin: 'gagaswara_affiliate' | 'gagaswara_creator';
  productName: string;
  waveId?: string;
  scripts: ScriptItem[];
  voiceOverSettings: VoiceOverSettings;
  personalVoiceProfiles: PersonalVoiceProfile[];
  apiKey?: string;
  forceRegenerate?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: BatchClipCutProgress) => void;
}): Promise<{
  total: number;
  readyCount: number;
  usedCacheCount: number;
  srtReadyCount: number;
  itemsStatus: BatchVoItemStatus[];
}> {
  const result = await prepareBatchVoiceOverAndSrtItems({
    scripts: params.scripts,
    sourceOrigin: params.sourceOrigin,
    productName: params.productName,
    waveId: params.waveId,
    voiceOverSettings: params.voiceOverSettings,
    personalVoiceProfiles: params.personalVoiceProfiles,
    apiKey: params.apiKey,
    forceRegenerate: params.forceRegenerate,
    includeAudioBase64: false,
    includeBlueprint: false,
    signal: params.signal,
    onProgress: params.onProgress,
  });

  params.onProgress?.({
    phase: 'done',
    completed: result.total,
    total: result.total,
    currentTitle: params.productName,
    usedCacheCount: result.usedCacheCount,
    percent: 100,
    detailText: `${result.total} dari ${result.total} voice over & SRT siap diunduh!`,
    readyCount: result.total,
    failedCount: 0,
    itemsStatus: result.itemsStatus,
  });

  return {
    total: result.total,
    readyCount: result.readyCount,
    usedCacheCount: result.usedCacheCount,
    srtReadyCount: result.srtReadyCount,
    itemsStatus: result.itemsStatus,
  };
}

export async function runBatchVoiceOverAndSrtForClipCut(params: {
  gagaswaraProjectId: string;
  productId?: string;
  projectId?: string;
  projectName?: string;
  waveId?: string;
  waveNumber?: number;
  waveCode?: string;
  sourceOrigin: 'gagaswara_affiliate' | 'gagaswara_creator';
  campaignTitle: string;
  productName: string;
  productCategory?: string;
  daftarBukti?: string[];
  platformTarget?: PlatformTarget;
  ritmeEditing?: RitmeEditing;
  gayaEdit?: EditStylePreset;
  ctaJenis?: CtaJenis;
  preset?: string;
  footageMode?: FootageMode;
  scripts: ScriptItem[];
  voiceOverSettings: VoiceOverSettings;
  personalVoiceProfiles: PersonalVoiceProfile[];
  apiKey?: string;
  replaceUnconsumed?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: BatchClipCutProgress) => void;
}): Promise<GagaswaraBatchImportResponse> {
  const {
    preparedItems: verifiedItems,
    itemsStatus,
    usedCacheCount,
    total,
  } = await prepareBatchVoiceOverAndSrtItems({
    scripts: params.scripts,
    sourceOrigin: params.sourceOrigin,
    productName: params.productName,
    productCategory: params.productCategory,
    daftarBukti: params.daftarBukti,
    waveId: params.waveId,
    voiceOverSettings: params.voiceOverSettings,
    personalVoiceProfiles: params.personalVoiceProfiles,
    apiKey: params.apiKey,
    includeAudioBase64: true,
    includeBlueprint: true,
    signal: params.signal,
    onProgress: params.onProgress,
  });

  params.onProgress?.({
    phase: 'uploading_clipcut',
    completed: total,
    total,
    currentTitle: params.campaignTitle,
    usedCacheCount,
    percent: 88,
    detailText: `Semua ${total} voice over siap — mengirim ke Edit Video...`,
    readyCount: total,
    failedCount: 0,
    itemsStatus: itemsStatus.map((item) => ({ ...item })),
  });

  const recommendedFootageMode =
    params.footageMode ||
    inferRecommendedFootageMode([params.productCategory, params.productName, params.preset].filter(Boolean).join(' '));

  const imported = await importPreparedItemsInChunks({
    basePayload: {
      gagaswara_project_id: params.gagaswaraProjectId,
      ...(params.productId ? { product_id: params.productId } : {}),
      ...(params.projectId ? { project_id: params.projectId } : {}),
      ...(params.projectName ? { project_name: params.projectName } : {}),
      ...(params.waveId ? { wave_id: params.waveId } : {}),
      ...(typeof params.waveNumber === 'number' && params.waveNumber > 0 ? { wave_number: params.waveNumber } : {}),
      ...(params.waveCode ? { wave_code: params.waveCode } : {}),
      source_origin: params.sourceOrigin,
      campaign_title: params.campaignTitle,
      product_name: params.productName,
      ...(params.productCategory ? { product_category: params.productCategory } : {}),
      ...(params.daftarBukti?.length ? { daftar_bukti: params.daftarBukti } : {}),
      ...(params.platformTarget ? { platform_target: params.platformTarget } : {}),
      ...(params.ritmeEditing ? { ritme_editing: params.ritmeEditing } : {}),
      ...(params.gayaEdit ? { gaya_edit: params.gayaEdit } : {}),
      ...(params.ctaJenis ? { cta_jenis: params.ctaJenis } : {}),
      ...(params.preset ? { preset: params.preset } : {}),
      footage_mode: recommendedFootageMode,
      hook_overlay: verifiedItems[0]?.hook_overlay || '',
      cta_text: verifiedItems[0]?.cta_text || '',
    },
    items: verifiedItems,
    replaceUnconsumed: params.replaceUnconsumed ?? true,
    onChunkUploaded: (chunkIdx, totalChunks) => {
      const uploadPct = Math.min(98, 88 + Math.round((chunkIdx / Math.max(1, totalChunks)) * 10));
      params.onProgress?.({
        phase: 'uploading_clipcut',
        completed: total,
        total,
        currentTitle: params.campaignTitle,
        usedCacheCount,
        percent: uploadPct,
        detailText:
          totalChunks > 1
            ? `Menyinkronkan paket VO + SRT (${chunkIdx}/${totalChunks})...`
            : 'Menyinkronkan paket VO + SRT ke Edit Video 9:16...',
        readyCount: total,
        failedCount: 0,
        itemsStatus: itemsStatus.map((item) => ({ ...item })),
      });
    },
  });

  params.onProgress?.({
    phase: 'done',
    completed: total,
    total,
    currentTitle: imported.campaign_title,
    usedCacheCount,
    percent: 100,
    detailText: `${total} dari ${total} voice over siap!`,
    readyCount: total,
    failedCount: 0,
    itemsStatus: itemsStatus.map((item) => ({ ...item })),
  });

  return imported;
}
