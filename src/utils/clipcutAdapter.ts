/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { GenerationConfig, ProductBrief, ScriptItem } from '../types';
import type { CreatorBrief, CreatorProject, CreatorScriptSettings, CreatorScriptVersion } from '../types/creator';
import type {
  CtaJenis,
  EditStylePreset,
  FootageMode,
  GagaswaraBlueprintSegment,
  GagaswaraScriptBlueprint,
  GagaswaraToClipCutPayload,
  PlatformTarget,
  RitmeEditing,
} from '../types/clipcut';
import { formatConsistentScriptTitle } from '../../shared/scriptNaming';
import {
  inferStructuredSegmentSpec,
  type BlueprintSrtMethod,
} from '../../shared/clipcutBlueprintSync';
import { getScriptStructureMeta } from './scriptStructures';

export interface MappedClipCutCampaignSettings {
  platform_target: PlatformTarget;
  ritme_editing: RitmeEditing;
  gaya_edit: EditStylePreset;
  cta_jenis: CtaJenis;
  preset: string;
  footage_mode?: FootageMode;
}

export function inferRecommendedFootageMode(
  categoryOrProduct?: string | null
): FootageMode {
  const text = String(categoryOrProduct || '').trim().toLowerCase();
  if (!text) return 'multi_demo_detail';

  const multiHeavyPattern =
    /(?:^|[^a-z0-9])(fashion|pakaian|baju|celana|jeans|kemeja|kaos|hoodie|jaket|gamis|dress|rok|sepatu|sandal|tas|outfit|outer|blazer|setelan|rumah_tangga|rumah tangga|furnitur|furniture|kursi|meja|lemari|rak|sofa|kasur|sprei|karpet|kulkas|mesin cuci|vacuum|vacum|pel|mop|alat olahraga|treadmill|sepeda|stroller|tenda|koper)(?:$|[^a-z0-9])/;
  if (multiHeavyPattern.test(text)) {
    return 'multi_demo_detail';
  }

  const singleHandheldPattern =
    /(?:^|[^a-z0-9])(buku|novel|komik|skincare|beauty|kecantikan|kosmetik|serum|toner|cream|moisturizer|sunscreen|lip|parfum|masker|sabun|power\s?bank|charger|kabel|adaptor|earphone|headset|tws|case|casing|aksesoris hp|mouse|keyboard|flashdisk|ssd|jam tangan|kacamata|tumbler|botol|suplemen|vitamin|makanan|minuman|snack|kopi|teh|kuliner|elektronik)(?:$|[^a-z0-9])/;
  if (singleHandheldPattern.test(text)) {
    return 'single_per_video';
  }

  return 'multi_demo_detail';
}

export function cleanSpokenParagraph(raw: string): string {
  let cleaned = String(raw || '').trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith('“') && cleaned.endsWith('”'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/[*_`~#>]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function cleanSpokenMultilineText(raw: string): string {
  const normalized = String(raw || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';
  const paragraphs = normalized
    .split(/\n\s*\n+/)
    .map((para) =>
      para
        .split(/\n+/)
        .map((line) => cleanSpokenParagraph(line))
        .filter(Boolean)
        .join(' ')
    )
    .filter(Boolean);
  return paragraphs.join('\n\n').trim();
}

/**
 * Canonical narration extractor shared by ScriptCard inline VO,
 * batch VO+SRT generator, and single-script ClipCut exporter so
 * paragraph boundaries (\n\n) and cache hashes stay 100% identical.
 */
export function extractCanonicalNarrationText(
  script: Pick<ScriptItem, 'title' | 'voiceoverOnly' | 'segments'>
): string {
  const segList = Array.isArray(script.segments) ? script.segments : [];
  const fromSegments = segList
    .map((s) => cleanSpokenParagraph(s.spokenDialogue || ''))
    .filter(Boolean)
    .join('\n\n')
    .trim();
  if (fromSegments) return fromSegments;
  const fromVoiceover = cleanSpokenMultilineText(script.voiceoverOnly || '');
  if (fromVoiceover) return fromVoiceover;
  return cleanSpokenParagraph(script.title || '');
}

function mapCategoryToClipCutPreset(rawCategory?: string | null): string {
  const cat = String(rawCategory || '').trim().toLowerCase();
  if (!cat) return 'umum';
  if (/(skincare|beauty|kecantikan|kosmetik|serum|makeup|perawatan)/.test(cat)) return 'skincare';
  if (/(fashion|pakaian|baju|hijab|sepatu|tas|outfit|aksesoris)/.test(cat)) return 'fashion';
  if (/(elektronik|gadget|hp|laptop|audio|kamera|tekno|tech)/.test(cat)) return 'elektronik';
  if (/(rumah|dapur|home|perabot|furnitur|kebersihan)/.test(cat)) return 'rumah_tangga';
  if (/(makanan|minuman|kuliner|food|snack|kopi|f&b)/.test(cat)) return 'makanan';
  return 'umum';
}

function mapPlatformString(rawPlatform?: string | null): PlatformTarget {
  const p = String(rawPlatform || '').trim().toLowerCase();
  if (!p) return 'universal';
  if (p.includes('tiktok')) return 'tiktok';
  if (p.includes('shopee')) return 'shopee';
  if (p.includes('reel') || p.includes('instagram') || p === 'ig') return 'reels';
  if (p.includes('short') || p.includes('youtube') || p === 'yt') return 'shorts';
  return 'universal';
}

export function mapAffiliateConfigToClipCutSettings(
  config?: Partial<GenerationConfig> | null,
  brief?: Partial<ProductBrief> | null
): MappedClipCutCampaignSettings {
  const platform_target = mapPlatformString(brief?.platform);

  const dur = Number(config?.durationSeconds ?? 30);
  const ritme_editing: RitmeEditing = dur <= 20 ? 'cepat' : dur >= 60 ? 'santai' : 'standar';

  const style = String(config?.style || '').toLowerCase();
  let gaya_edit: EditStylePreset = 'review_jujur';
  if (style.includes('ugc') || style.includes('pov') || style.includes('unboxing') || style.includes('humor')) {
    gaya_edit = 'ugc_natural';
  } else if (style.includes('edukatif') || style.includes('tutorial') || style.includes('komparasi')) {
    gaya_edit = 'problem_solusi';
  } else if (style.includes('persuasif') || style.includes('promo')) {
    gaya_edit = 'flash_promo';
  } else if (style.includes('soft') || style.includes('story') || style.includes('review')) {
    gaya_edit = 'review_jujur';
  }

  const cta = String(config?.ctaType || '').toLowerCase();
  let cta_jenis: CtaJenis = 'produk';
  if (cta.includes('keranjang')) {
    cta_jenis = 'keranjang';
  } else if (cta.includes('price') || cta.includes('scarcity') || cta.includes('deadline')) {
    cta_jenis = 'promo';
  } else if (cta.includes('soft') || cta.includes('simpan')) {
    cta_jenis = 'komentar';
  }

  return {
    platform_target,
    ritme_editing,
    gaya_edit,
    cta_jenis,
    preset: mapCategoryToClipCutPreset(brief?.category),
    footage_mode: inferRecommendedFootageMode(
      [brief?.category, brief?.name].filter(Boolean).join(' ')
    ),
  };
}

export function mapCreatorSettingsToClipCutSettings(
  settings?: Partial<CreatorScriptSettings> | null,
  brief?: Partial<CreatorBrief> | null
): MappedClipCutCampaignSettings {
  const platform_target = mapPlatformString(settings?.foundation?.platform);

  const wpmPreset = settings?.foundation?.wpmPreset;
  const dur = Number(settings?.foundation?.durationPreset || settings?.foundation?.customDurationSeconds || 30);
  const ritme_editing: RitmeEditing =
    wpmPreset === 'fast' || dur <= 20
      ? 'cepat'
      : wpmPreset === 'slow' || dur >= 90
      ? 'santai'
      : 'standar';

  const format = String(settings?.foundation?.format || '').toLowerCase();
  const tones = Array.isArray(settings?.voiceAndCharacter?.tones)
    ? settings!.voiceAndCharacter!.tones.map((t) => String(t).toLowerCase())
    : [];
  let gaya_edit: EditStylePreset = 'review_jujur';
  if (format.includes('tutorial') || format.includes('dokumenter') || format.includes('komparasi') || format.includes('perbandingan')) {
    gaya_edit = 'problem_solusi';
  } else if (format.includes('promo') || format.includes('iklan')) {
    gaya_edit = 'flash_promo';
  } else if (format.includes('story') || format.includes('cerita') || format.includes('review')) {
    gaya_edit = 'review_jujur';
  } else if (tones.includes('profesional') || tones.includes('reflektif')) {
    gaya_edit = 'estetik_premium';
  } else if (tones.includes('santai') || tones.includes('humoris')) {
    gaya_edit = 'ugc_natural';
  }

  const ctaRaw = String(settings?.hookAndRetention?.ctaType || '').toLowerCase();
  let cta_jenis: CtaJenis = 'follow';
  if (ctaRaw.includes('komentar') || ctaRaw.includes('share') || ctaRaw.includes('simpan')) {
    cta_jenis = 'komentar';
  } else if (ctaRaw.includes('produk')) {
    cta_jenis = 'produk';
  } else if (ctaRaw.includes('tautan')) {
    cta_jenis = 'keranjang';
  } else if (ctaRaw.includes('follow') || ctaRaw.includes('subscribe')) {
    cta_jenis = 'follow';
  }

  return {
    platform_target,
    ritme_editing,
    gaya_edit,
    cta_jenis,
    preset: mapCategoryToClipCutPreset(brief?.categoryAndNiche?.category),
    footage_mode: inferRecommendedFootageMode(
      [brief?.categoryAndNiche?.category, brief?.topicAndCore?.workingTitle].filter(Boolean).join(' ')
    ),
  };
}

function normalizeDaftarBuktiFromBrief(productBrief?: Partial<ProductBrief> | null): string[] {
  if (!productBrief) return [];
  const raw = [
    ...(Array.isArray(productBrief.features) ? productBrief.features : []),
    ...(Array.isArray(productBrief.benefits) ? productBrief.benefits : []),
    ...(Array.isArray(productBrief.verifiedFacts) ? productBrief.verifiedFacts : []),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

export function buildGagaswaraBlueprintFromScriptItem(params: {
  script: ScriptItem;
  scriptOrder?: number;
  sourceOrigin: 'gagaswara_affiliate' | 'gagaswara_creator' | 'manual';
  productName?: string;
  productCategory?: string;
  daftarBukti?: string[];
  structureId?: string;
  structureName?: string;
  hookOverlay?: string;
  ctaText?: string;
  cueSegmentMap?: number[];
  targetDurationSec?: number;
  srtMethod?: BlueprintSrtMethod;
  voSettingsSnapshot?: {
    wpm_preset?: string;
    speed_multiplier?: number;
    voice_name?: string;
    tone?: string;
  };
}): GagaswaraScriptBlueprint {
  const { script } = params;
  const segList = Array.isArray(script.segments) ? script.segments : [];
  const totalTargetDur =
    params.targetDurationSec || script.estimatedDurationSeconds || undefined;
  const segments: GagaswaraBlueprintSegment[] = segList.map((s, idx) => {
    const spec = inferStructuredSegmentSpec({
      segmentName: s.segmentName,
      visualDirection: s.visualDirection,
      spokenDialogue: s.spokenDialogue,
      overlayText: s.overlayText,
      audioNote: s.strategyNote,
      timeRange: s.timeRange,
      index: idx,
      total: segList.length,
      totalTargetDurationSec: totalTargetDur ?? null,
    });
    return {
      segment_index: idx,
      segment_name: String(s.segmentName || `Segmen ${idx + 1}`).trim(),
      ...(s.timeRange ? { time_range: String(s.timeRange).trim() } : {}),
      spoken_dialogue: cleanSpokenParagraph(s.spokenDialogue || ''),
      visual_direction: String(s.visualDirection || '').trim(),
      ...(s.overlayText?.trim() ? { overlay_text: s.overlayText.trim() } : {}),
      ...(s.strategyNote?.trim() ? { audio_note: s.strategyNote.trim() } : {}),
      ...spec,
    };
  });

  const ctaSegment =
    segList.find((s) => String(s.segmentName || '').toUpperCase().includes('CTA')) ||
    segList[segList.length - 1];

  const resolvedHook =
    params.hookOverlay?.trim() ||
    script.hookOverlayText?.trim() ||
    segList[0]?.overlayText?.trim() ||
    script.title ||
    '';

  const resolvedCta =
    params.ctaText?.trim() ||
    ctaSegment?.overlayText?.trim() ||
    cleanSpokenParagraph(ctaSegment?.spokenDialogue || '').slice(0, 120) ||
    '';

  const resolvedStructureId = params.structureId || script.scriptStructure || undefined;
  const resolvedStructureName =
    params.structureName ||
    (script.scriptStructure ? getScriptStructureMeta(script.scriptStructure).name : undefined) ||
    script.angle ||
    undefined;

  const resolvedCaption = script.socialCaption?.trim() || undefined;
  const resolvedHashtags = resolvedCaption
    ? Array.from(new Set(resolvedCaption.match(/#[a-zA-Z0-9_]+/g) || [])).slice(0, 12)
    : undefined;
  const resolvedAngle = script.angle?.trim() || undefined;

  return {
    version: 1,
    source_origin: params.sourceOrigin,
    ...(script.id ? { script_id: script.id } : {}),
    ...(params.scriptOrder ? { script_order: params.scriptOrder } : {}),
    script_title: formatConsistentScriptTitle({
      order: params.scriptOrder || 1,
      rawTitle: script.title || 'Skrip KataKlip',
    }),
    ...(resolvedStructureId ? { structure_id: resolvedStructureId } : {}),
    ...(resolvedStructureName ? { structure_name: resolvedStructureName } : {}),
    ...(params.productName?.trim() ? { product_name: params.productName.trim() } : {}),
    ...(params.productCategory?.trim() ? { product_category: params.productCategory.trim() } : {}),
    ...(params.daftarBukti?.length ? { daftar_bukti: params.daftarBukti } : {}),
    ...(resolvedHook ? { hook_overlay: resolvedHook.slice(0, 280) } : {}),
    ...(resolvedCta ? { cta_text: resolvedCta.slice(0, 280) } : {}),
    ...(resolvedCaption ? { social_caption: resolvedCaption.slice(0, 4000) } : {}),
    ...(resolvedHashtags?.length ? { hashtags: resolvedHashtags } : {}),
    ...(resolvedAngle ? { angle: resolvedAngle.slice(0, 240) } : {}),
    ...(script.hookType?.trim() ? { hook_type: script.hookType.trim().slice(0, 120) } : {}),
    ...(script.persona?.trim() ? { persona: script.persona.trim().slice(0, 160) } : {}),
    ...(script.differentiator?.trim()
      ? { differentiator: script.differentiator.trim().slice(0, 240) }
      : {}),
    ...(Array.isArray(script.triggers) && script.triggers.length
      ? { triggers: script.triggers.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) }
      : {}),
    ...(params.targetDurationSec ? { target_duration_sec: params.targetDurationSec } : {}),
    ...(script.estimatedDurationSeconds > 0
      ? { estimated_duration_sec: script.estimatedDurationSeconds }
      : {}),
    ...(params.srtMethod ? { srt_method: params.srtMethod } : {}),
    ...(params.voSettingsSnapshot ? { vo_settings_snapshot: params.voSettingsSnapshot } : {}),
    segments,
    ...(Array.isArray(params.cueSegmentMap) && params.cueSegmentMap.length > 0
      ? { cue_segment_map: params.cueSegmentMap }
      : {}),
  };
}

export function buildGagaswaraBlueprintFromAffiliateScript(params: {
  script: ScriptItem;
  scriptOrder?: number;
  productBrief: ProductBrief;
  cueSegmentMap?: number[];
  targetDurationSec?: number;
  srtMethod?: BlueprintSrtMethod;
}): GagaswaraScriptBlueprint {
  const { script, scriptOrder, productBrief, cueSegmentMap, targetDurationSec, srtMethod } = params;
  return buildGagaswaraBlueprintFromScriptItem({
    script,
    scriptOrder,
    sourceOrigin: 'gagaswara_affiliate',
    productName: productBrief.name || script.title,
    productCategory: productBrief.category || '',
    daftarBukti: normalizeDaftarBuktiFromBrief(productBrief),
    cueSegmentMap,
    targetDurationSec,
    srtMethod,
  });
}

export function buildGagaswaraBlueprintFromCreatorScript(params: {
  version: CreatorScriptVersion;
  scriptOrder?: number;
  project?: CreatorProject | null;
  cueSegmentMap?: number[];
  srtMethod?: BlueprintSrtMethod;
}): GagaswaraScriptBlueprint {
  const { version, scriptOrder, project, cueSegmentMap, srtMethod } = params;
  const segList = Array.isArray(version.segments) ? version.segments : [];
  const productOrTopic =
    project?.brief?.topicAndCore?.workingTitle ||
    project?.brief?.topicAndCore?.mainTopic ||
    project?.projectName ||
    version.title;
  const hookOverlay =
    version.hookOverlayText?.trim() || segList[0]?.overlayText?.trim() || version.title;
  const ctaText =
    version.cta?.trim() ||
    segList[segList.length - 1]?.overlayText?.trim() ||
    'Follow & simpan video ini!';
  const structureName =
    project?.scriptSettings?.hookAndRetention?.structure ||
    project?.brief?.topicAndCore?.angle ||
    undefined;
  const targetDurationSec = Number(
    project?.scriptSettings?.foundation?.durationPreset ||
      project?.scriptSettings?.foundation?.customDurationSeconds ||
      version.estimatedDurationSeconds ||
      0
  ) || undefined;

  const segments: GagaswaraBlueprintSegment[] = segList.map((s, idx) => {
    const spec = inferStructuredSegmentSpec({
      segmentName: s.segmentName,
      visualDirection: s.visualNote,
      spokenDialogue: s.narration,
      overlayText: s.overlayText,
      audioNote: s.audioNote,
      timeRange: s.timeRange,
      index: idx,
      total: segList.length,
      totalTargetDurationSec: targetDurationSec ?? null,
    });
    return {
      segment_index: idx,
      segment_name: String(s.segmentName || `Segmen ${idx + 1}`).trim(),
      ...(s.timeRange ? { time_range: String(s.timeRange).trim() } : {}),
      spoken_dialogue: cleanSpokenParagraph(s.narration || ''),
      visual_direction: String(s.visualNote || '').trim(),
      ...(s.overlayText?.trim() ? { overlay_text: s.overlayText.trim() } : {}),
      ...(s.audioNote?.trim() ? { audio_note: s.audioNote.trim() } : {}),
      ...spec,
    };
  });

  const creatorCaption =
    version.socialCaption?.trim() ||
    (version.seoMetadata
      ? [
          version.seoMetadata.videoTitle?.trim(),
          version.seoMetadata.videoDescription?.trim(),
          Array.isArray(version.seoMetadata.hashtags) && version.seoMetadata.hashtags.length > 0
            ? version.seoMetadata.hashtags.join(' ')
            : '',
        ]
          .filter(Boolean)
          .join('\n\n')
      : '');
  const creatorHashtags = Array.from(
    new Set([
      ...(Array.isArray(version.seoMetadata?.hashtags) ? version.seoMetadata!.hashtags : []),
      ...(creatorCaption.match(/#[a-zA-Z0-9_]+/g) || []),
    ])
  ).slice(0, 12);
  const creatorAngle = project?.brief?.topicAndCore?.angle?.trim() || undefined;
  const creatorPersona = project?.scriptSettings?.voiceAndCharacter?.tones?.join(', ') || undefined;

  return {
    version: 1,
    source_origin: 'gagaswara_creator',
    ...(version.id ? { script_id: version.id } : {}),
    ...(scriptOrder ? { script_order: scriptOrder } : {}),
    script_title: formatConsistentScriptTitle({
      order: scriptOrder || version.versionNumber || 1,
      rawTitle: version.title || 'Skrip Kreator',
    }),
    ...(structureName ? { structure_name: structureName } : {}),
    ...(productOrTopic ? { product_name: productOrTopic } : {}),
    ...(project?.brief?.categoryAndNiche?.category
      ? { product_category: project.brief.categoryAndNiche.category }
      : {}),
    ...(Array.isArray(project?.brief?.keyPoints?.points) && project.brief.keyPoints.points.length
      ? { daftar_bukti: project.brief.keyPoints.points.slice(0, 12) }
      : {}),
    ...(hookOverlay ? { hook_overlay: hookOverlay.slice(0, 280) } : {}),
    ...(ctaText ? { cta_text: ctaText.slice(0, 280) } : {}),
    ...(creatorCaption ? { social_caption: creatorCaption.slice(0, 4000) } : {}),
    ...(creatorHashtags.length ? { hashtags: creatorHashtags } : {}),
    ...(creatorAngle ? { angle: creatorAngle.slice(0, 240) } : {}),
    ...(creatorPersona ? { persona: creatorPersona.slice(0, 160) } : {}),
    ...(targetDurationSec ? { target_duration_sec: targetDurationSec } : {}),
    ...(version.estimatedDurationSeconds > 0
      ? { estimated_duration_sec: version.estimatedDurationSeconds }
      : {}),
    ...(srtMethod ? { srt_method: srtMethod } : {}),
    segments,
    ...(Array.isArray(cueSegmentMap) && cueSegmentMap.length > 0
      ? { cue_segment_map: cueSegmentMap }
      : {}),
  };
}

export function buildClipCutPayloadFromAffiliateScript(params: {
  script: ScriptItem;
  scriptOrder?: number;
  productBrief: ProductBrief;
  config?: Partial<GenerationConfig> | null;
  audioBase64?: string;
  audioExt?: 'wav' | 'mp3' | 'm4a';
  srtText?: string;
  cueSegmentMap?: number[];
  gagaswaraProjectId?: string;
  productId?: string;
  projectId?: string;
  projectName?: string;
  waveId?: string;
  waveNumber?: number;
  waveCode?: string;
  angleTag?: string;
  campaignId?: string;
  createVideoUnit?: boolean;
}): GagaswaraToClipCutPayload {
  const {
    script,
    scriptOrder,
    productBrief,
    config,
    audioBase64,
    audioExt,
    srtText,
    cueSegmentMap,
    gagaswaraProjectId,
    productId,
    projectId,
    projectName,
    waveId,
    waveNumber,
    waveCode,
    angleTag,
    campaignId,
    createVideoUnit,
  } = params;

  const spokenText = extractCanonicalNarrationText(script);

  const ctaSegment =
    script.segments.find((s) => String(s.segmentName || '').toUpperCase().includes('CTA')) ||
    script.segments[script.segments.length - 1];

  const ctaOverlay =
    ctaSegment?.overlayText?.trim() ||
    ctaSegment?.spokenDialogue?.trim().slice(0, 80) ||
    'Cek keranjang sekarang!';

  const hookOverlay =
    script.hookOverlayText?.trim() ||
    script.segments[0]?.overlayText?.trim() ||
    script.title;

  const daftarBukti = normalizeDaftarBuktiFromBrief(productBrief);
  const blueprint = buildGagaswaraBlueprintFromAffiliateScript({
    script,
    scriptOrder,
    productBrief,
    cueSegmentMap,
    targetDurationSec: Number(config?.durationSeconds || script.estimatedDurationSeconds || 0) || undefined,
  });
  const mappedSettings = mapAffiliateConfigToClipCutSettings(config, productBrief);

  return {
    campaign_id: campaignId,
    ...(productId ? { product_id: productId } : {}),
    ...(projectId ? { project_id: projectId } : {}),
    ...(projectName ? { project_name: projectName } : {}),
    ...(waveId ? { wave_id: waveId } : {}),
    ...(typeof waveNumber === 'number' && waveNumber > 0 ? { wave_number: waveNumber } : {}),
    ...(waveCode ? { wave_code: waveCode } : {}),
    ...(angleTag || script.angle ? { angle_tag: angleTag || script.angle } : {}),
    gagaswara_project_id: gagaswaraProjectId,
    source_origin: 'gagaswara_affiliate',
    campaign_title: productBrief.name ? `${productBrief.name}` : script.title,
    product_name: productBrief.name || script.title,
    ...(productBrief.category ? { product_category: productBrief.category } : {}),
    ...(daftarBukti.length ? { daftar_bukti: daftarBukti } : {}),
    ...mappedSettings,
    ...(blueprint.structure_id ? { structure_id: blueprint.structure_id } : {}),
    ...(blueprint.structure_name ? { structure_name: blueprint.structure_name } : {}),
    ...(scriptOrder ? { script_order: scriptOrder } : {}),
    script_title: formatConsistentScriptTitle({
      order: scriptOrder || 1,
      rawTitle: script.title || 'Skrip Affiliate',
    }),
    script_text: spokenText,
    srt_text: srtText,
    audio_base64: audioBase64,
    audio_ext: audioExt,
    hook_overlay: hookOverlay.slice(0, 280),
    cta_text: ctaOverlay.slice(0, 280),
    gagaswara_blueprint: blueprint,
    create_video_unit: Boolean(createVideoUnit && audioBase64),
  };
}

export function buildClipCutPayloadFromCreatorScript(params: {
  version: CreatorScriptVersion;
  scriptOrder?: number;
  project?: CreatorProject | null;
  audioBase64?: string;
  audioExt?: 'wav' | 'mp3' | 'm4a';
  srtText?: string;
  cueSegmentMap?: number[];
  gagaswaraProjectId?: string;
  productId?: string;
  projectId?: string;
  projectName?: string;
  waveId?: string;
  waveNumber?: number;
  waveCode?: string;
  angleTag?: string;
  campaignId?: string;
  createVideoUnit?: boolean;
}): GagaswaraToClipCutPayload {
  const {
    version,
    scriptOrder,
    project,
    audioBase64,
    audioExt,
    srtText,
    cueSegmentMap,
    gagaswaraProjectId,
    productId,
    projectId,
    projectName,
    waveId,
    waveNumber,
    waveCode,
    angleTag,
    campaignId,
    createVideoUnit,
  } = params;

  const segList = Array.isArray(version.segments) ? version.segments : [];
  const spokenFromSegments = segList
    .map((s) => cleanSpokenParagraph(s.narration || ''))
    .filter(Boolean)
    .join('\n\n')
    .trim();
  const spokenText =
    spokenFromSegments || cleanSpokenMultilineText(version.narration || '') || cleanSpokenParagraph(version.title);

  const productOrTopic =
    project?.brief?.topicAndCore?.workingTitle ||
    project?.brief?.topicAndCore?.mainTopic ||
    project?.projectName ||
    version.title;

  const hookOverlay =
    version.hookOverlayText?.trim() ||
    version.segments[0]?.overlayText?.trim() ||
    version.title;

  const ctaText =
    version.cta?.trim() ||
    version.segments[version.segments.length - 1]?.overlayText?.trim() ||
    'Follow & simpan video ini!';

  const resolvedOrder = scriptOrder || version.versionNumber || 1;
  const blueprint = buildGagaswaraBlueprintFromCreatorScript({
    version,
    scriptOrder: resolvedOrder,
    project,
    cueSegmentMap,
  });
  const mappedSettings = mapCreatorSettingsToClipCutSettings(
    project?.scriptSettings,
    project?.brief
  );

  return {
    campaign_id: campaignId,
    ...(productId ? { product_id: productId } : {}),
    ...(projectId ? { project_id: projectId } : {}),
    ...(projectName ? { project_name: projectName } : {}),
    ...(waveId ? { wave_id: waveId } : {}),
    ...(typeof waveNumber === 'number' && waveNumber > 0 ? { wave_number: waveNumber } : {}),
    ...(waveCode ? { wave_code: waveCode } : {}),
    ...(angleTag || blueprint.angle ? { angle_tag: angleTag || blueprint.angle } : {}),
    gagaswara_project_id: gagaswaraProjectId,
    source_origin: 'gagaswara_creator',
    campaign_title: productOrTopic,
    product_name: productOrTopic,
    ...(blueprint.product_category ? { product_category: blueprint.product_category } : {}),
    ...(blueprint.daftar_bukti?.length ? { daftar_bukti: blueprint.daftar_bukti } : {}),
    ...mappedSettings,
    ...(blueprint.structure_name ? { structure_name: blueprint.structure_name } : {}),
    script_order: resolvedOrder,
    script_title: formatConsistentScriptTitle({
      order: resolvedOrder,
      rawTitle: version.title || 'Skrip Kreator',
    }),
    script_text: spokenText,
    srt_text: srtText,
    audio_base64: audioBase64,
    audio_ext: audioExt,
    hook_overlay: hookOverlay.slice(0, 280),
    cta_text: ctaText.slice(0, 280),
    gagaswara_blueprint: blueprint,
    create_video_unit: Boolean(createVideoUnit && audioBase64),
  };
}

export function buildClipCutPayloadFromRawText(params: {
  title: string;
  text: string;
  productName?: string;
  productCategory?: string;
  daftarBukti?: string[];
  audioBase64?: string;
  audioExt?: 'wav' | 'mp3' | 'm4a';
  srtText?: string;
  gagaswaraProjectId?: string;
  sourceOrigin?: 'gagaswara_affiliate' | 'gagaswara_creator' | 'manual';
  platformTarget?: PlatformTarget;
  ritmeEditing?: RitmeEditing;
  gayaEdit?: EditStylePreset;
  ctaJenis?: CtaJenis;
  preset?: string;
  campaignId?: string;
  createVideoUnit?: boolean;
}): GagaswaraToClipCutPayload {
  return {
    campaign_id: params.campaignId,
    gagaswara_project_id: params.gagaswaraProjectId,
    source_origin: params.sourceOrigin || 'gagaswara_affiliate',
    campaign_title: params.productName || params.title || 'Proyek KataKlip',
    product_name: params.productName || params.title || 'Produk Affiliate',
    ...(params.productCategory ? { product_category: params.productCategory } : {}),
    ...(params.daftarBukti?.length ? { daftar_bukti: params.daftarBukti } : {}),
    ...(params.platformTarget ? { platform_target: params.platformTarget } : {}),
    ...(params.ritmeEditing ? { ritme_editing: params.ritmeEditing } : {}),
    ...(params.gayaEdit ? { gaya_edit: params.gayaEdit } : {}),
    ...(params.ctaJenis ? { cta_jenis: params.ctaJenis } : {}),
    ...(params.preset ? { preset: params.preset } : {}),
    script_title: params.title || 'Skrip Voice Over',
    script_text: cleanSpokenMultilineText(params.text) || cleanSpokenParagraph(params.title),
    srt_text: params.srtText,
    audio_base64: params.audioBase64,
    audio_ext: params.audioExt,
    create_video_unit: Boolean(params.createVideoUnit && params.audioBase64),
  };
}
