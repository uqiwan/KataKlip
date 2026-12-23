/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  BestMomentSegment,
  BrandKitSettings,
  CampaignConfig,
  CustomEditPreset,
  GagaswaraScriptBlueprint,
  LedgerEntry,
  ProjectTemplate,
  QueueState,
  Rencana,
  SessionState,
  StudioSettings,
  ValidasiResult,
  VideoUnitSummary,
} from '../types/clipcut';
import type { AffiliateStoryPillar } from '../types/clipcut';
import type {
  ActivityTemporalPhase,
  EmptyMomentType,
  UnboxingStage,
} from '../../shared/clipcutEditorialBrain';

export interface LocalVisualEvent {
  start_frac: number;
  end_frac: number;
  apex_start_frac?: number;
  apex_end_frac?: number;
  event_label: string;
  shot_type: string;
  polarity: 'problem' | 'process' | 'payoff' | 'neutral';
  motion_score: number;
  sharpness_score?: number;
  dhash?: string;
  visible_text_ocr?: string[];
  is_packaging_hero?: boolean;
  brand_visibility_score?: number;
  brand_focus_box?: { x: number; y: number; w: number; h: number } | null;
  is_scroll_stopper?: boolean;
  scroll_stop_score?: number;
  scroll_stop_reason?: string;
  visible_parts?: string[];
  content_category?: string;
  fit_roles?: string[];
  visible_actions?: string[];
  visible_objects?: string[];
  anti_match_tags?: string[];
  usable?: boolean;
  has_product_visible?: boolean;
  has_meaningful_activity?: boolean;
  empty_moment_type?: EmptyMomentType;
  unusable_reason?: string;
  quality_score?: number;
  avg_luma?: number;
  warmth_score?: number;
  luma_histogram?: number[];
  /** G19 penanda piksel lokal: ketajaman tengah + densitas tepi. */
  center_sharpness?: number;
  edge_density?: number;
  motion_curve?: Array<{ t: number; motion: number }>;
  has_clean_diegetic_audio?: boolean;
  is_black?: boolean;
  is_blurry?: boolean;
  is_frozen?: boolean;
  freeze_ratio?: number;
  macro_detail_quality?: number;
  affiliate_pillar?: AffiliateStoryPillar;
  is_unboxing_reveal?: boolean;
  is_packing_hero?: boolean;
  is_product_in_use?: boolean;
  has_color_variants?: boolean;
  activity_phase?: ActivityTemporalPhase;
  unboxing_stage?: UnboxingStage;
  scene_peak?: boolean;
  visual_tags?: string[];
  human_presence?: 'none' | 'hands_or_fingers_only' | 'half_body' | 'full_body' | string;
  emotion_mood?: string;
  has_talking_head?: boolean;
  /** Keadaan produk event ini saja (Gelombang 11, dari vision). */
  keadaan_produk?: string;
  keadaan_produk_keyakinan?: number;
  merek_terbaca?: string;
  warna_dominan_produk?: string;
  varian_label?: string;
  /** Label bukti visual event ini (Gelombang 13, dari vision). */
  label_bukti_visual?: string[];
}

export interface LocalLedgerRecord extends LedgerEntry {
  campaign_id: string;
  media_key?: string;
  thumb_key?: string;
  script_text?: string;
  srt_text?: string;
  blueprint?: GagaswaraScriptBlueprint;
  visual_summary?: string;
  shot_type?: string;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  is_packaging_hero?: boolean;
  is_scroll_stopper?: boolean;
  scroll_stop_score?: number;
  scroll_stop_reason?: string;
  visible_parts?: string[];
  is_unboxing_reveal?: boolean;
  is_packing_hero?: boolean;
  is_product_in_use?: boolean;
  unboxing_stage?: UnboxingStage;
  macro_detail_quality?: number;
  affiliate_pillar?: AffiliateStoryPillar;
  is_frozen?: boolean;
  freeze_ratio?: number;
  brand_focus_box?: { x: number; y: number; w: number; h: number } | null;
  content_category?: string;
  fit_roles?: string[];
  visible_actions?: string[];
  visible_objects?: string[];
  anti_match_tags?: string[];
  usable?: boolean;
  has_product_visible?: boolean;
  has_meaningful_activity?: boolean;
  empty_moment_type?: EmptyMomentType;
  unusable_reason?: string | null;
  quality_score?: number;
  motion_score?: number;
  sharpness_score?: number;
  visual_dhash?: string;
  avg_luma?: number;
  warmth_score?: number;
  luma_histogram?: number[];
  motion_curve?: Array<{ t: number; motion: number }>;
  has_clean_diegetic_audio?: boolean;
  visual_events?: LocalVisualEvent[];
  best_moments?: BestMomentSegment[];
  ai_vision_done?: boolean;
  vision_schema_version?: number;
  /** Stempel field vision lokal (keadaan/merek/warna/varian per event). */
  vision_local_version?: number;
  keadaan_produk?: string;
  keadaan_produk_keyakinan?: number;
  merek_terbaca?: string;
  warna_dominan_produk?: string;
  varian_label?: string;
  /** Label bukti visual tingkat klip (Gelombang 13, dari vision). */
  label_bukti_visual?: string[];
  human_presence?: 'none' | 'hands_or_fingers_only' | 'half_body' | 'full_body' | string;
  emotion_mood?: string;
  visual_tags?: string[];
  has_talking_head?: boolean;
}

export interface LocalVideoRecord extends VideoUnitSummary {
  vo_entry_id?: string | null;
  detail_entry_ids: string[];
  demo_entry_ids: string[];
  umum_entry_ids: string[];
  script_text?: string;
  srt_text?: string;
  blueprint?: GagaswaraScriptBlueprint;
  preview_media_key?: string;
  final_media_key?: string;
  cover_media_key?: string;
}

export interface LocalRencanaRecord {
  proyek_key: string;
  campaign_id: string;
  video_id: string;
  rencana: Rencana;
  validasi: ValidasiResult | null;
  updated_at: string;
}

/**
 * Versi lokal Gelombang 13 (konstanta src sendiri). Rencana lama tanpa
 * stempel versi ini wajib dibangun ulang sekali agar kata kunci terucap
 * (bahan/jahitan/merek/kaki jenjang) + label bukti visual per event
 * benar-benar terpakai, bukan rencana basi yang dikembalikan apa
 * adanya. Hash input
 * di bawah membuat generate ulang proyek yang sama membangun ulang
 * bila footage/skrip/SRT/blueprint/versi vision berubah.
 */
export const LOCAL_PLANNER_VERSION = 19; // G19: tanpa putar-mundur, plastik kosong terlarang, slot pendek dipecah
export const LOCAL_VISION_FIELD_VERSION = 3;

export interface StempelVersiRencanaLokal {
  planner_local_version?: number | null;
  vision_local_version?: number | null;
  vision_schema_version?: number | null;
  planner_input_hash?: string | null;
}

/**
 * Hash input rencana lokal (FNV-1a 32-bit, deterministik): identitas +
 * peran + stempel vision tiap footage, skrip/SRT, blueprint (segmen +
 * cue map), dan nama produk. Generate ulang dengan input berubah tidak
 * boleh mengembalikan rencana lama versi sama.
 */
export function hashInputRencanaLokal(input: {
  footage?: Array<Record<string, any>> | null;
  scriptText?: string | null;
  srtText?: string | null;
  blueprint?: Record<string, any> | null;
  namaProduk?: string | null;
  versiVisionBersama?: number | null;
  /** Diabaikan (selalu baru); rencana mesin lama hash-nya beda. */
  mesinPerencana?: 'lama' | 'baru' | null;
}): string {
  const footage = (input.footage || [])
    .map((e) =>
      [
        e.id || e.media_key || e.filename || '',
        e.sha256 || e.source_sha256 || '',
        e.bucket || e.media_role || e.role || '',
        e.durasi ?? '',
        e.ai_vision_done ? 1 : 0,
        e.vision_schema_version ?? '',
        e.vision_local_version ?? '',
        Array.isArray(e.visual_events) ? e.visual_events.length : 0,
      ].join(':')
    )
    .join('|');
  const bp = input.blueprint || null;
  const bpTeks = bp
    ? JSON.stringify({
        segments: (bp.segments || []).map((sg: any) => [
          sg.segment_name || sg.original_segment_name || '',
          sg.segment_subtype || '',
          sg.spoken_dialogue || '',
          sg.visual_direction || '',
          sg.pillar || '',
        ]),
        cue_segment_map: bp.cue_segment_map || [],
      })
    : '';
  const bahan = [
    `planner:${LOCAL_PLANNER_VERSION}`,
    `visionLokal:${LOCAL_VISION_FIELD_VERSION}`,
    `visionBersama:${input.versiVisionBersama ?? ''}`,
    `produk:${input.namaProduk || ''}`,
    `mesin:baru`,
    `footage:${footage}`,
    `skrip:${input.scriptText || ''}`,
    `srt:${input.srtText || ''}`,
    `blueprint:${bpTeks}`,
  ].join('\n');
  let h = 0x811c9dc5;
  for (let i = 0; i < bahan.length; i++) {
    h ^= bahan.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `g19-${(h >>> 0).toString(16).padStart(8, '0')}-${bahan.length}`;
}

/** True bila rencana tersimpan basi terhadap versi planner/vision lokal. */
export function rencanaLokalPerluDibangunUlang(
  rencana: { ringkasan?: Record<string, any> | null } | null | undefined,
  versiVisionBersamaSaatIni?: number | null,
  hashInputSaatIni?: string | null
): boolean {
  const r = (rencana?.ringkasan || {}) as StempelVersiRencanaLokal;
  if (Number(r.planner_local_version || 0) < LOCAL_PLANNER_VERSION) return true;
  if (Number(r.vision_local_version || 0) < LOCAL_VISION_FIELD_VERSION) return true;
  if (
    typeof versiVisionBersamaSaatIni === 'number' &&
    Number(r.vision_schema_version || 0) < versiVisionBersamaSaatIni
  ) {
    return true;
  }
  // Hash input diberikan pemanggil: rencana tanpa hash (lama) atau
  // hash beda (footage/skrip/SRT/vision berubah) wajib dibangun ulang
  // walau nomor versi planner-nya sama.
  if (hashInputSaatIni && r.planner_input_hash !== hashInputSaatIni) {
    return true;
  }
  return false;
}

/** Stempel versi yang ditulis ke ringkasan rencana hasil bangun lokal. */
export function stempelVersiRencanaLokal(
  versiVisionBersamaSaatIni?: number | null,
  hashInput?: string | null
): Required<StempelVersiRencanaLokal> {
  return {
    planner_local_version: LOCAL_PLANNER_VERSION,
    vision_local_version: LOCAL_VISION_FIELD_VERSION,
    vision_schema_version: Number(versiVisionBersamaSaatIni || 0),
    planner_input_hash: hashInput || null,
  };
}

/**
 * Entry perlu vision (ulang) bila belum pernah, event kosong, versi
 * vision bersama tertinggal, atau field keadaan lokal belum tersimpan.
 */
export function entryPerluVisionLokal(
  entry:
    | {
        ai_vision_done?: boolean;
        visual_events?: unknown[] | null;
        vision_schema_version?: number | null;
        vision_local_version?: number | null;
        media_key?: string | null;
      }
    | null
    | undefined,
  versiVisionBersamaSaatIni: number
): boolean {
  if (!entry || !entry.media_key) return false;
  return (
    !entry.ai_vision_done ||
    !entry.visual_events?.length ||
    Number(entry.vision_schema_version || 0) < versiVisionBersamaSaatIni ||
    Number(entry.vision_local_version || 0) < LOCAL_VISION_FIELD_VERSION
  );
}

const KEADAAN_PRODUK_VISION_LOKAL = new Set([
  'terbungkus',
  'dikeluarkan',
  'baru_dibuka',
  'merek_ditunjukkan',
  'dipakai_model',
  'detail_bahan',
  'lainnya',
]);

/**
 * Gelombang 12: label keadaan Inggris dari vision tidak boleh gugur.
 * Petakan alias Inggris (sealed_package, brand_shown, in_use, dst.)
 * ke keadaan lokal; nilai tak dikenal tetap dibuang, bukan ditebak.
 */
const ALIAS_KEADAAN_INGGRIS_LOKAL: Record<string, string> = {
  sealed: 'terbungkus',
  sealed_package: 'terbungkus',
  unopened: 'terbungkus',
  in_packaging: 'terbungkus',
  packaged: 'terbungkus',
  packaging_hero: 'terbungkus',
  still_wrapped: 'terbungkus',
  wrapped: 'terbungkus',
  opening: 'baru_dibuka',
  opening_process: 'baru_dibuka',
  just_opened: 'baru_dibuka',
  being_opened: 'baru_dibuka',
  unboxing: 'baru_dibuka',
  full_unboxing_sequence: 'baru_dibuka',
  taken_out: 'dikeluarkan',
  removed_from_packaging: 'dikeluarkan',
  product_reveal: 'dikeluarkan',
  reveal: 'dikeluarkan',
  unboxed: 'dikeluarkan',
  brand_shown: 'merek_ditunjukkan',
  brand_reveal: 'merek_ditunjukkan',
  showing_brand: 'merek_ditunjukkan',
  nametag: 'merek_ditunjukkan',
  name_tag: 'merek_ditunjukkan',
  label_shown: 'merek_ditunjukkan',
  in_use: 'dipakai_model',
  worn: 'dipakai_model',
  wearing: 'dipakai_model',
  on_model: 'dipakai_model',
  try_on: 'dipakai_model',
  being_used: 'dipakai_model',
  fabric_detail: 'detail_bahan',
  material_detail: 'detail_bahan',
  macro_detail: 'detail_bahan',
  other: 'lainnya',
  unknown: 'lainnya',
};

export function normalisasiKeadaanVisionLokal(
  raw: unknown
): string | undefined {
  const t = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (!t) return undefined;
  if (KEADAAN_PRODUK_VISION_LOKAL.has(t)) return t;
  return ALIAS_KEADAAN_INGGRIS_LOKAL[t];
}

export interface FieldKeadaanVisionLokal {
  keadaan_produk?: string;
  keadaan_produk_keyakinan?: number;
  merek_terbaca?: string;
  warna_dominan_produk?: string;
  varian_label?: string;
  label_bukti_visual?: string[];
}

/**
 * Normalisasi label bukti visual dari vision (Gelombang 13): hanya
 * id snake_case bersih yang dipertahankan, dedupe, maks 8. Label
 * bebas/ngawur dibuang, bukan ditebak menjadi bukti.
 */
export function normalisasiLabelBuktiVisualLokal(
  raw: unknown
): string[] | undefined {
  const daftar = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[;,]/)
      : [];
  const bersih = Array.from(
    new Set(
      daftar
        .map((x) =>
          String(x ?? '')
            .trim()
            .toLowerCase()
            .replace(/[\s-]+/g, '_')
        )
        .filter((x) => /^[a-z][a-z0-9_]{2,60}$/.test(x))
    )
  ).slice(0, 8);
  return bersih.length > 0 ? bersih : undefined;
}

/**
 * Petakan field keadaan produk dari respons vision (klip maupun
 * sub_event) ke bentuk tersimpan lokal. Nilai tak dikenal/kosong
 * dibuang, bukan ditebak.
 */
export function petakanFieldKeadaanVisionLokal(
  raw: Record<string, any> | null | undefined
): FieldKeadaanVisionLokal {
  if (!raw || typeof raw !== 'object') return {};
  const out: FieldKeadaanVisionLokal = {};
  const keadaan = normalisasiKeadaanVisionLokal(
    raw.keadaan_produk ?? raw.keadaanProduk ?? raw.product_state
  );
  if (keadaan) out.keadaan_produk = keadaan;
  const keyakinan = Number(
    raw.keadaan_produk_keyakinan ?? raw.keadaanProdukKeyakinan
  );
  if (out.keadaan_produk && Number.isFinite(keyakinan)) {
    out.keadaan_produk_keyakinan = Math.max(
      0,
      Math.min(1, Number(keyakinan.toFixed(2)))
    );
  }
  const teks = (v: unknown, maks: number) => {
    const s = typeof v === 'string' ? v.trim().slice(0, maks) : '';
    return s || undefined;
  };
  const merek = teks(raw.merek_terbaca ?? raw.merekTerbaca, 60);
  if (merek) out.merek_terbaca = merek;
  const warna = teks(raw.warna_dominan_produk ?? raw.warnaDominanProduk, 40);
  if (warna) out.warna_dominan_produk = warna;
  const varian = teks(raw.varian_label ?? raw.varianLabel, 60);
  if (varian) out.varian_label = varian;
  const labelBukti = normalisasiLabelBuktiVisualLokal(
    raw.label_bukti_visual ?? raw.labelBuktiVisual
  );
  if (labelBukti) out.label_bukti_visual = labelBukti;
  return out;
}

/**
 * Gelombang 12: parser vision smart import. Field reveal tidak boleh
 * dibuang parser: unboxing_stage/is_unboxing_reveal/is_product_in_use/
 * human_presence/visible_parts dipertahankan per klip dan per
 * sub_event, dan is_packaging_hero false eksplisit tidak ditimpa
 * skor merek.
 */
const ALIAS_UNBOXING_STAGE_LOKAL: Record<string, string> = {
  sealed: 'sealed_package',
  sealed_package: 'sealed_package',
  unopened: 'sealed_package',
  opening: 'opening_process',
  opening_process: 'opening_process',
  product_reveal: 'product_reveal',
  reveal: 'product_reveal',
  full_unboxing: 'full_unboxing_sequence',
  full_unboxing_sequence: 'full_unboxing_sequence',
  none: 'none',
};

export function normalisasiUnboxingStageLokal(
  raw: unknown
): string | undefined {
  const t = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return t ? ALIAS_UNBOXING_STAGE_LOKAL[t] : undefined;
}

export interface FieldVisionSmartLokal {
  is_packaging_hero?: boolean;
  human_presence?: string;
  visible_parts?: string[];
  unboxing_stage?: string;
  is_unboxing_reveal?: boolean;
  is_product_in_use?: boolean;
  has_color_variants?: boolean;
}

export function petakanFieldVisionSmartLokal(
  raw: Record<string, any> | null | undefined,
  brandVisibilityScore?: number | null
): FieldVisionSmartLokal {
  if (!raw || typeof raw !== 'object') return {};
  const out: FieldVisionSmartLokal = {};
  if (typeof raw.is_packaging_hero === 'boolean') {
    out.is_packaging_hero = raw.is_packaging_hero;
  } else if (Number(brandVisibilityScore ?? raw.brand_visibility_score ?? 0) >= 0.72) {
    out.is_packaging_hero = true;
  }
  if (raw.human_presence) {
    out.human_presence = String(raw.human_presence).trim();
  }
  if (Array.isArray(raw.visible_parts)) {
    out.visible_parts = raw.visible_parts
      .map((x: unknown) => String(x).trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 6);
  }
  const stage = normalisasiUnboxingStageLokal(
    raw.unboxing_stage ?? raw.unboxingStage
  );
  if (stage && stage !== 'none') out.unboxing_stage = stage;
  if (typeof raw.is_unboxing_reveal === 'boolean') {
    out.is_unboxing_reveal = raw.is_unboxing_reveal;
  }
  if (typeof raw.is_product_in_use === 'boolean') {
    out.is_product_in_use = raw.is_product_in_use;
  }
  if (typeof raw.has_color_variants === 'boolean') {
    out.has_color_variants = raw.has_color_variants;
  }
  return out;
}

export interface LocalMediaRecord {
  key: string;
  blob: Blob;
  mime: string;
  name: string;
  updated_at: number;
}

export interface LocalMetaState {
  session: SessionState;
  templates: ProjectTemplate[];
  custom_presets: CustomEditPreset[];
  studio_settings: StudioSettings;
}

export interface ProyekMediaBinding {
  voKey?: string;
  previewKey?: string;
  finalKey?: string;
  coverKey?: string;
  versionKeys?: Record<number, string>;
  sourceVideoKeys: Record<number, string>;
  thumbKeys: Record<string, string>;
}

const DB_NAME = 'gagaswara_clipcut_local_v1';
const DB_VERSION = 1;

const STORE_KV = 'kv';
const STORE_CAMPAIGNS = 'campaigns';
const STORE_LEDGER = 'ledger';
const STORE_VIDEOS = 'videos';
const STORE_RENCANA = 'rencana';
const STORE_MEDIA = 'media';

// Synchronous URL & blob caches so JSX <video src>, <audio src>, <img src>, and downloads work immediately
const objectUrlCache = new Map<string, string>();
const blobHotCache = new Map<string, Blob>();
const proyekBindingCache = new Map<string, ProyekMediaBinding>();
const videoCoverThumbByKey = new Map<string, string>();
const virtualZipResolvers = new Map<string, () => Promise<{ blob: Blob; filename: string }>>();

// In-memory fallback stores when IndexedDB is unavailable
const memKv = new Map<string, any>();
const memCampaigns = new Map<string, CampaignConfig>();
const memLedger = new Map<string, LocalLedgerRecord>();
const memVideos = new Map<string, LocalVideoRecord>();
const memRencana = new Map<string, LocalRencanaRecord>();
const memMedia = new Map<string, LocalMediaRecord>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openClipcutDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV);
        if (!db.objectStoreNames.contains(STORE_CAMPAIGNS)) {
          db.createObjectStore(STORE_CAMPAIGNS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_LEDGER)) {
          const store = db.createObjectStore(STORE_LEDGER, { keyPath: 'id' });
          store.createIndex('by_campaign', 'campaign_id', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_VIDEOS)) {
          const store = db.createObjectStore(STORE_VIDEOS, { keyPath: 'id' });
          store.createIndex('by_campaign', 'campaign_id', { unique: false });
          store.createIndex('by_proyek', 'proyek_key', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_RENCANA)) {
          db.createObjectStore(STORE_RENCANA, { keyPath: 'proyek_key' });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          db.createObjectStore(STORE_MEDIA, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openClipcutDb();
  if (!db) {
    if (storeName === STORE_KV) return memKv.get(key);
    if (storeName === STORE_CAMPAIGNS) return memCampaigns.get(key) as any;
    if (storeName === STORE_LEDGER) return memLedger.get(key) as any;
    if (storeName === STORE_VIDEOS) return memVideos.get(key) as any;
    if (storeName === STORE_RENCANA) return memRencana.get(key) as any;
    if (storeName === STORE_MEDIA) return memMedia.get(key) as any;
    return undefined;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openClipcutDb();
  if (!db) {
    if (storeName === STORE_CAMPAIGNS) return Array.from(memCampaigns.values()) as any;
    if (storeName === STORE_LEDGER) return Array.from(memLedger.values()) as any;
    if (storeName === STORE_VIDEOS) return Array.from(memVideos.values()) as any;
    if (storeName === STORE_RENCANA) return Array.from(memRencana.values()) as any;
    return [];
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbGetAllByIndex<T>(
  storeName: string,
  indexName: string,
  keyValue: string
): Promise<T[]> {
  const db = await openClipcutDb();
  if (!db) {
    const field = indexName === 'by_campaign' ? 'campaign_id' : indexName === 'by_proyek' ? 'proyek_key' : '';
    const source =
      storeName === STORE_LEDGER
        ? Array.from(memLedger.values())
        : storeName === STORE_VIDEOS
          ? Array.from(memVideos.values())
          : [];
    if (!field) return [];
    return (source as unknown as Array<Record<string, unknown>>).filter(
      (item) => item[field] === keyValue
    ) as T[];
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      if (!store.indexNames.contains(indexName)) {
        const fallbackReq = store.getAll();
        fallbackReq.onsuccess = () => resolve((fallbackReq.result as T[]) || []);
        fallbackReq.onerror = () => resolve([]);
        return;
      }
      const req = store.index(indexName).getAll(keyValue);
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbPut<T>(storeName: string, value: T, explicitKey?: string): Promise<void> {
  const db = await openClipcutDb();
  if (!db) {
    if (storeName === STORE_KV && explicitKey) memKv.set(explicitKey, value);
    else if (storeName === STORE_CAMPAIGNS) memCampaigns.set((value as any).id, value as any);
    else if (storeName === STORE_LEDGER) memLedger.set((value as any).id, value as any);
    else if (storeName === STORE_VIDEOS) memVideos.set((value as any).id, value as any);
    else if (storeName === STORE_RENCANA) memRencana.set((value as any).proyek_key, value as any);
    else if (storeName === STORE_MEDIA) memMedia.set((value as any).key, value as any);
    return;
  }
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      if (explicitKey !== undefined) {
        store.put(value, explicitKey);
      } else {
        store.put(value);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Gagal menulis ke penyimpanan lokal perangkat.'));
    } catch (err) {
      reject(err);
    }
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openClipcutDb();
  if (!db) {
    if (storeName === STORE_KV) memKv.delete(key);
    else if (storeName === STORE_CAMPAIGNS) memCampaigns.delete(key);
    else if (storeName === STORE_LEDGER) memLedger.delete(key);
    else if (storeName === STORE_VIDEOS) memVideos.delete(key);
    else if (storeName === STORE_RENCANA) memRencana.delete(key);
    else if (storeName === STORE_MEDIA) memMedia.delete(key);
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function defaultLocalBrandKit(): BrandKitSettings {
  return {
    enabled: false,
    auto_apply_new_campaign: true,
    platform_target: 'universal',
    mode_bingkai: 'crop',
    gaya_edit: 'ugc_natural',
    profil_warna: 'natural_crisp',
    transisi_gaya: 'none',
    motion_preset: 'dynamic',
    efek_vignette: false,
    hook_gaya_teks: 'box_kontras',
    hook_warna_tekanan: 'kuning',
    hook_animasi_mode: 'instant_pop',
    cta_text_default: 'Cek produknya di tautan sekarang!',
    cta_gaya_visual: 'floating_pill',
    cta_warna_tema: 'neutral_contrast',
    cta_animasi: 'shimmer_pop',
    subtitle_ukuran: 'sedang',
    subtitle_posisi: 'standar',
    font_gaya: 'tebal_modern',
    watermark_text: '',
    watermark_posisi: 'kanan_atas',
    bgm_aktif: true,
    bgm_volume: 0.22,
    sfx_aktif: true,
    vo_mastering: true,
  };
}

export function defaultMetaState(): LocalMetaState {
  const now = new Date().toISOString();
  const defBk = defaultLocalBrandKit();
  return {
    session: {
      last_campaign_id: null,
      last_video_id: null,
      last_proyek_key: null,
      output_dir: 'Downloads/KataKlip',
      studio_settings: {
        output_naming_format: 'order_title',
        render_quality_preset: 'cepat_720p',
        jumlah_worker_render: 1,
        brand_kit: defBk,
      },
      updated_at: now,
    },
    templates: [],
    custom_presets: [],
    studio_settings: {
      output_naming_format: 'order_title',
      render_quality_preset: 'cepat_720p',
      jumlah_worker_render: 1,
      brand_kit: defBk,
    },
  };
}

export async function getLocalMetaState(): Promise<LocalMetaState> {
  const saved = await idbGet<LocalMetaState>(STORE_KV, 'meta');
  if (!saved) {
    const def = defaultMetaState();
    await idbPut(STORE_KV, def, 'meta').catch(() => {});
    return def;
  }
  const def = defaultMetaState();
  return {
    ...def,
    ...saved,
    session: {
      ...def.session,
      ...(saved.session || {}),
    },
    studio_settings: {
      ...def.studio_settings,
      ...(saved.studio_settings || {}),
      brand_kit: {
        ...defaultLocalBrandKit(),
        ...(saved.studio_settings?.brand_kit || {}),
      },
    },
  };
}

export async function saveLocalMetaState(meta: LocalMetaState): Promise<void> {
  await idbPut(STORE_KV, meta, 'meta');
}

export async function getLocalQueueState(): Promise<QueueState> {
  const saved = await idbGet<QueueState>(STORE_KV, 'queue');
  if (saved && Array.isArray(saved.jobs)) {
    return saved;
  }
  return {
    status: 'idle',
    pause_after_current: false,
    anti_sleep: false,
    active_job_id: null,
    jobs: [],
    updated_at: new Date().toISOString(),
  };
}

export async function saveLocalQueueState(queue: QueueState): Promise<void> {
  await idbPut(STORE_KV, queue, 'queue');
}

export async function recoverInterruptedLocalQueueState(): Promise<QueueState> {
  const q = await getLocalQueueState();
  let changed = false;
  for (const job of q.jobs) {
    if (job.status === 'running') {
      job.status = 'queued';
      job.progress_pct = 0;
      job.step = 'Siap dilanjutkan setelah aplikasi tertutup';
      changed = true;
    }
  }
  if (q.status === 'running') {
    q.status = q.jobs.some((j) => j.status === 'queued') ? 'paused' : 'idle';
    q.active_job_id = null;
    q.pause_after_current = false;
    changed = true;
  }
  if (changed) {
    q.updated_at = new Date().toISOString();
    await saveLocalQueueState(q);
  }
  return q;
}

export async function checkLocalStorageHeadroom(minFreeBytes = 40 * 1024 * 1024): Promise<{
  ok: boolean;
  availableBytes: number | null;
}> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        const available = Math.max(0, est.quota - est.usage);
        if (available < minFreeBytes) {
          await pruneCachedMediaBlobs('', 16);
          const estAfter = await navigator.storage.estimate();
          const availAfter =
            typeof estAfter.quota === 'number' && typeof estAfter.usage === 'number'
              ? Math.max(0, estAfter.quota - estAfter.usage)
              : available;
          return { ok: availAfter >= minFreeBytes, availableBytes: availAfter };
        }
        return { ok: true, availableBytes: available };
      }
    }
  } catch {
    // ignore unsupported estimate API
  }
  return { ok: true, availableBytes: null };
}

export async function listLocalCampaigns(): Promise<CampaignConfig[]> {
  const all = await idbGetAll<CampaignConfig>(STORE_CAMPAIGNS);
  return all.sort((a, b) => (a.order || 0) - (b.order || 0));
}

export async function getLocalCampaign(id: string): Promise<CampaignConfig | undefined> {
  return idbGet<CampaignConfig>(STORE_CAMPAIGNS, id);
}

export async function saveLocalCampaign(campaign: CampaignConfig): Promise<void> {
  await idbPut(STORE_CAMPAIGNS, campaign);
}

export async function deleteLocalCampaign(id: string): Promise<void> {
  await idbDelete(STORE_CAMPAIGNS, id);
}

export async function listLocalLedgerByCampaign(campaignId: string): Promise<LocalLedgerRecord[]> {
  const rows = await idbGetAllByIndex<LocalLedgerRecord>(STORE_LEDGER, 'by_campaign', campaignId);
  return rows
    .filter((item) => item.campaign_id === campaignId)
    .sort((a, b) => (a.added_at || '').localeCompare(b.added_at || ''));
}

export async function getLocalLedgerEntry(id: string): Promise<LocalLedgerRecord | undefined> {
  return idbGet<LocalLedgerRecord>(STORE_LEDGER, id);
}

export async function saveLocalLedgerEntry(entry: LocalLedgerRecord): Promise<void> {
  await idbPut(STORE_LEDGER, entry);
}

export async function deleteLocalLedgerEntry(id: string): Promise<void> {
  await idbDelete(STORE_LEDGER, id);
}

export async function listLocalVideosByCampaign(campaignId: string): Promise<LocalVideoRecord[]> {
  const rows = await idbGetAllByIndex<LocalVideoRecord>(STORE_VIDEOS, 'by_campaign', campaignId);
  return rows
    .filter((v) => v.campaign_id === campaignId)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
}

export async function getLocalVideoById(id: string): Promise<LocalVideoRecord | undefined> {
  return idbGet<LocalVideoRecord>(STORE_VIDEOS, id);
}

export function parseProyekKeyParts(
  proyekKey: string
): { campaignId: string; videoId: string } | null {
  const key = String(proyekKey || '').trim();
  if (!key) return null;
  const colonMatch = key.match(/^c:([^:]+):(.+)$/);
  if (colonMatch) {
    return { campaignId: colonMatch[1], videoId: colonMatch[2] };
  }
  const sepIdx = key.lastIndexOf('__');
  if (sepIdx > 0 && sepIdx < key.length - 2) {
    return {
      campaignId: key.slice(0, sepIdx),
      videoId: key.slice(sepIdx + 2),
    };
  }
  return null;
}

export function getProyekKeyAliases(proyekKey: string): string[] {
  const key = String(proyekKey || '').trim();
  if (!key) return [];
  const aliases = new Set<string>([key]);
  const parts = parseProyekKeyParts(key);
  if (parts) {
    aliases.add(`${parts.campaignId}__${parts.videoId}`);
    aliases.add(`c:${parts.campaignId}:${parts.videoId}`);
  }
  return Array.from(aliases);
}

export async function getLocalVideoByProyekKey(proyekKey: string): Promise<LocalVideoRecord | undefined> {
  const aliases = getProyekKeyAliases(proyekKey);
  for (const alias of aliases) {
    const hits = await idbGetAllByIndex<LocalVideoRecord>(STORE_VIDEOS, 'by_proyek', alias);
    if (hits.length > 0) return hits[0];
  }
  const parts = parseProyekKeyParts(proyekKey);
  if (parts) {
    const campVideos = await listLocalVideosByCampaign(parts.campaignId);
    const byParts = campVideos.find((v) => v.id === parts.videoId);
    if (byParts) return byParts;
  }
  return idbGet<LocalVideoRecord>(STORE_VIDEOS, proyekKey);
}

export async function saveLocalVideo(video: LocalVideoRecord): Promise<void> {
  await idbPut(STORE_VIDEOS, video);
}

export async function deleteLocalVideo(id: string): Promise<void> {
  await idbDelete(STORE_VIDEOS, id);
}

export async function getLocalRencanaRecord(
  proyekKey: string
): Promise<LocalRencanaRecord | undefined> {
  for (const alias of getProyekKeyAliases(proyekKey)) {
    const found = await idbGet<LocalRencanaRecord>(STORE_RENCANA, alias);
    if (found) return found;
  }
  return undefined;
}

export async function saveLocalRencanaRecord(rec: LocalRencanaRecord): Promise<void> {
  await idbPut(STORE_RENCANA, rec);
}

export async function deleteLocalRencanaRecord(proyekKey: string): Promise<void> {
  await Promise.all(getProyekKeyAliases(proyekKey).map((alias) => idbDelete(STORE_RENCANA, alias)));
}

const MAX_BLOB_HOT_CACHE_ITEMS = 20;
const MAX_BLOB_HOT_CACHE_BYTES = 180 * 1024 * 1024;

function setBoundedBlobHotCache(key: string, blob: Blob): void {
  if (blobHotCache.has(key)) {
    blobHotCache.delete(key);
  }
  blobHotCache.set(key, blob);

  let totalBytes = 0;
  for (const b of blobHotCache.values()) {
    totalBytes += b.size || 0;
  }
  for (const [oldKey, oldBlob] of blobHotCache.entries()) {
    if (blobHotCache.size <= MAX_BLOB_HOT_CACHE_ITEMS && totalBytes <= MAX_BLOB_HOT_CACHE_BYTES) {
      break;
    }
    if (oldKey === key) continue;
    blobHotCache.delete(oldKey);
    totalBytes -= oldBlob.size || 0;
  }
}

export function registerMediaObjectUrl(key: string, blob: Blob): string {
  setBoundedBlobHotCache(key, blob);
  const existing = objectUrlCache.get(key);
  if (existing) {
    return existing;
  }
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(blob);
    objectUrlCache.set(key, url);
    return url;
  }
  return '';
}

export function replaceMediaObjectUrl(key: string, blob: Blob): string {
  setBoundedBlobHotCache(key, blob);
  const existing = objectUrlCache.get(key);
  if (existing && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // ignore
    }
    objectUrlCache.delete(key);
  }
  return registerMediaObjectUrl(key, blob);
}

export function revokeMediaObjectUrl(key: string): void {
  blobHotCache.delete(key);
  const existing = objectUrlCache.get(key);
  if (existing && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // ignore
    }
  }
  objectUrlCache.delete(key);
}

async function pruneCachedMediaBlobs(excludeKey: string, maxEvict = 8): Promise<number> {
  const db = await openClipcutDb();
  if (!db) return 0;
  try {
    const all = await idbGetAll<LocalMediaRecord>(STORE_MEDIA);
    // Only evict regenerable caches (thumbnails and preview renders), never user source footage/VO/final exports
    const evictable = all
      .filter(
        (m) =>
          m.key !== excludeKey &&
          (m.key.startsWith('thumb_') || m.key.startsWith('preview_'))
      )
      .sort((a, b) => (a.updated_at || 0) - (b.updated_at || 0))
      .slice(0, maxEvict);
    for (const item of evictable) {
      revokeMediaObjectUrl(item.key);
      await idbDelete(STORE_MEDIA, item.key);
    }
    return evictable.length;
  } catch {
    return 0;
  }
}

export async function saveLocalMediaBlob(
  key: string,
  blob: Blob,
  name: string,
  mime?: string
): Promise<string> {
  const rec: LocalMediaRecord = {
    key,
    blob,
    mime: mime || blob.type || 'application/octet-stream',
    name,
    updated_at: Date.now(),
  };
  try {
    await idbPut(STORE_MEDIA, rec);
  } catch (err: any) {
    const errName = String(err?.name || '');
    const errMsg = String(err?.message || '').toLowerCase();
    if (errName === 'QuotaExceededError' || errMsg.includes('quota')) {
      const pruned = await pruneCachedMediaBlobs(key, 12);
      if (pruned > 0) {
        await idbPut(STORE_MEDIA, rec);
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }
  return replaceMediaObjectUrl(key, blob);
}

export async function getLocalMediaBlob(key: string): Promise<Blob | null> {
  const hot = blobHotCache.get(key);
  if (hot) return hot;
  const rec = await idbGet<LocalMediaRecord>(STORE_MEDIA, key);
  if (!rec?.blob) return null;
  registerMediaObjectUrl(key, rec.blob);
  return rec.blob;
}

export async function deleteLocalMediaBlob(key: string): Promise<void> {
  revokeMediaObjectUrl(key);
  await idbDelete(STORE_MEDIA, key);
}

export async function listLocalMediaSizes(): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  const db = await openClipcutDb();
  if (!db) {
    for (const [k, rec] of memMedia.entries()) {
      sizes.set(k, rec?.blob?.size || 0);
    }
    return sizes;
  }
  try {
    const all = await idbGetAll<LocalMediaRecord>(STORE_MEDIA);
    for (const rec of all) {
      if (rec?.key) {
        sizes.set(rec.key, rec.blob?.size || 0);
      }
    }
  } catch {
    // ignore
  }
  return sizes;
}

export async function hydrateMediaObjectUrl(key?: string | null): Promise<string> {
  if (!key) return '';
  const existing = objectUrlCache.get(key);
  if (existing) return existing;
  const blob = await getLocalMediaBlob(key);
  if (!blob) return '';
  return registerMediaObjectUrl(key, blob);
}

export function getCachedObjectUrlByMediaKey(key?: string | null): string {
  if (!key) return '';
  return objectUrlCache.get(key) || '';
}

export function getCachedBlobByUrl(url: string): Blob | null {
  for (const [key, cachedUrl] of objectUrlCache.entries()) {
    if (cachedUrl === url) {
      return blobHotCache.get(key) || null;
    }
  }
  return null;
}

export function setProyekMediaBinding(proyekKey: string, binding: ProyekMediaBinding): void {
  for (const alias of getProyekKeyAliases(proyekKey)) {
    proyekBindingCache.set(alias, binding);
  }
}

export function getProyekMediaBinding(proyekKey: string): ProyekMediaBinding | undefined {
  for (const alias of getProyekKeyAliases(proyekKey)) {
    const found = proyekBindingCache.get(alias);
    if (found) return found;
  }
  return undefined;
}

export function setVideoCoverThumbKey(videoId: string, thumbKey: string): void {
  videoCoverThumbByKey.set(videoId, thumbKey);
}

export function getVideoCoverThumbUrl(proyekKey: string, videoUnitId?: string): string {
  const binding = getProyekMediaBinding(proyekKey);
  if (binding?.coverKey) {
    const url = objectUrlCache.get(binding.coverKey);
    if (url) return url;
  }
  if (binding) {
    const firstThumbKey = Object.values(binding.thumbKeys)[0];
    if (firstThumbKey) {
      const url = objectUrlCache.get(firstThumbKey);
      if (url) return url;
    }
  }
  if (videoUnitId) {
    const tk = videoCoverThumbByKey.get(videoUnitId);
    if (tk) {
      return objectUrlCache.get(tk) || '';
    }
  }
  return '';
}

export function registerVirtualZipDownload(
  virtualUrl: string,
  resolver: () => Promise<{ blob: Blob; filename: string }>
): void {
  virtualZipResolvers.set(virtualUrl, resolver);
}

export function getVirtualZipDownloadResolver(
  virtualUrl: string
): (() => Promise<{ blob: Blob; filename: string }>) | undefined {
  return virtualZipResolvers.get(virtualUrl);
}

export function getLocalClipcutStreamUrlSync(
  proyekKey: string,
  jenis: 'preview' | 'final' | 'source' | 'vo' | 'file',
  opts?: { videoId?: number; file?: string; version?: number }
): string {
  const binding = getProyekMediaBinding(proyekKey);
  if (!binding) return '';

  if (jenis === 'vo') {
    return getCachedObjectUrlByMediaKey(binding.voKey);
  }
  if (jenis === 'preview') {
    return (
      getCachedObjectUrlByMediaKey(binding.previewKey) ||
      getCachedObjectUrlByMediaKey(binding.finalKey)
    );
  }
  if (jenis === 'final') {
    if (opts?.version != null && binding.versionKeys?.[Number(opts.version)]) {
      const verUrl = getCachedObjectUrlByMediaKey(binding.versionKeys[Number(opts.version)]);
      if (verUrl) return verUrl;
    }
    return (
      getCachedObjectUrlByMediaKey(binding.finalKey) ||
      getCachedObjectUrlByMediaKey(binding.previewKey)
    );
  }
  if (jenis === 'source' && opts?.videoId !== undefined) {
    const key = binding.sourceVideoKeys[Number(opts.videoId)];
    return getCachedObjectUrlByMediaKey(key);
  }
  if (jenis === 'file' && opts?.file) {
    const key = binding.thumbKeys[`file:${opts.file}`];
    return getCachedObjectUrlByMediaKey(key);
  }
  return '';
}

export function getLocalClipcutThumbUrlSync(
  proyekKey: string,
  videoId?: number,
  t?: number
): string {
  const binding = getProyekMediaBinding(proyekKey);
  if (!binding) return '';
  if (videoId !== undefined && t !== undefined) {
    const exactKey = binding.thumbKeys[`${videoId}:${t.toFixed(2)}`];
    if (exactKey) {
      const url = getCachedObjectUrlByMediaKey(exactKey);
      if (url) return url;
    }
    const baseKey = binding.thumbKeys[`${videoId}:cover`];
    if (baseKey) {
      const url = getCachedObjectUrlByMediaKey(baseKey);
      if (url) return url;
    }
  }
  if (binding.coverKey) {
    const url = getCachedObjectUrlByMediaKey(binding.coverKey);
    if (url) return url;
  }
  const anyThumb = Object.values(binding.thumbKeys)[0];
  return anyThumb ? getCachedObjectUrlByMediaKey(anyThumb) : '';
}

export async function clearAllLocalClipcutData(): Promise<void> {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const url of objectUrlCache.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
  }
  objectUrlCache.clear();
  blobHotCache.clear();
  proyekBindingCache.clear();
  videoCoverThumbByKey.clear();
  virtualZipResolvers.clear();
  memKv.clear();
  memCampaigns.clear();
  memLedger.clear();
  memVideos.clear();
  memRencana.clear();
  memMedia.clear();

  const db = await openClipcutDb();
  if (!db) return;

  const storeNames = [
    STORE_KV,
    STORE_CAMPAIGNS,
    STORE_LEDGER,
    STORE_VIDEOS,
    STORE_RENCANA,
    STORE_MEDIA,
  ];
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeNames, 'readwrite');
      for (const name of storeNames) {
        if (db.objectStoreNames.contains(name)) {
          tx.objectStore(name).clear();
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

