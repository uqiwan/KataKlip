/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CoverageQcReport,
  FourAnchorsAuditSummary,
  FourAnchorType,
  SlotAlignmentAudit,
} from '../../shared/clipcutEditorialBrain';
import type { SlotVerifierReport } from '../../shared/slotVerifier';

export type FootageMode = 'single_per_video' | 'multi_demo_detail';
export type AssetBucket = 'vo' | 'detail' | 'demo' | 'umum' | 'bgm';
export type MediaRole = 'detail' | 'demo' | 'umum' | 'hybrid';
export type ForcedFootageBucket = 'detail' | 'demo' | 'umum' | 'hybrid';
export type AssetStatus = 'available' | 'reserved' | 'consumed';

export type PlatformTarget = 'universal' | 'tiktok' | 'shopee' | 'reels' | 'shorts';
export type ModeBingkai = 'crop' | 'blur';
export type HookWarna = 'kuning' | 'merah';
export type HookGaya = 'box_kontras' | 'outline';
export type HookAnimasi = 'instant_pop' | 'ketik_cepat' | 'statis';
export type CtaJenis = 'produk' | 'promo' | 'follow' | 'komentar' | 'keranjang';
export type CtaGaya =
  | 'floating_pill'
  | 'dual_card'
  | 'center_spotlight'
  | 'glass_banner'
  | 'promo_ribbon'
  | 'cursor_tap'
  | 'pill_minimal';
export type CtaPosisi = 'auto' | 'atas' | 'tengah' | 'bawah';
export type CtaWarnaTema =
  | 'neutral_contrast'
  | 'dark_glass'
  | 'emerald_trust'
  | 'coral_amber'
  | 'gold_accent';
export type CtaIkon =
  | 'auto'
  | 'bag'
  | 'link'
  | 'tag'
  | 'tap'
  | 'follow'
  | 'comment'
  | 'cart'
  | 'none';
export type CtaAnimasi = 'shimmer_pop' | 'tap_pulse' | 'slide_arrow' | 'halo_pulse' | 'statis';
export type CtaSfxPreset = 'whoosh_click' | 'ting_pop' | 'promo_sparkle' | 'silent';
export type RitmeEditing = 'santai' | 'standar' | 'cepat';
export type EditStylePreset =
  | 'custom'
  | 'flash_promo'
  | 'review_jujur'
  | 'problem_solusi'
  | 'ugc_natural'
  | 'estetik_premium';
export type ColorLookPreset = 'natural_crisp' | 'clean_bright' | 'warm_cozy' | 'vivid_promo';
export type TransisiGaya = 'none' | 'quick_fade' | 'whip_slide' | 'micro_flash';
export type MotionPresetId = 'none' | 'dynamic' | 'smooth' | 'cinematic' | 'energetic' | 'minimal';
export type CameraMotionType =
  | 'static'
  | 'zoom_in'
  | 'zoom_out'
  | 'pan_left'
  | 'pan_right'
  | 'pan_up'
  | 'pan_down'
  | 'punch_in'
  | 'punch_out';
export type SubtitleUkuranPreset = 'kecil' | 'sedang' | 'besar';
export type SubtitlePosisi = 'bawah' | 'standar' | 'agak_atas' | 'tengah' | 'atas';
export type HookPosisi = 'atas' | 'tengah' | 'bawah';
export type FontGaya = 'tebal_modern' | 'rounded' | 'minimalis';
export type WatermarkPosisi = 'kiri_atas' | 'kanan_atas' | 'bawah_kanan';
export type OutputNamingFormat = 'id' | 'order_title' | 'product_title' | 'date_product' | 'hierarchy';
export type RenderQualityPreset = 'cepat_720p' | 'standar_1080p' | 'tinggi_1080p';
export type BgmMood = 'enerjik' | 'santai' | 'estetik';
export type EfekLayoutBukti = 'normal' | 'pip_bukti' | 'split_before_after';
export type AffiliateStoryPillar =
  | 'hook'
  | 'solusi_produk'
  | 'penjelasan_produk'
  | 'penutup';
export type NarrativeGenre =
  | 'affiliate_persuasion'
  | 'creator_storytelling'
  | 'education_explainer'
  | 'cinematic_vlog';
export type EmotionMood =
  | 'hangat'
  | 'tegang'
  | 'intim'
  | 'energik'
  | 'antusias'
  | 'penasaran'
  | 'reflektif'
  | 'triumphant'
  | 'netral';
export type VisualContrastRole =
  | 'setup'
  | 'escalation'
  | 'reversal'
  | 'climax_payoff'
  | 'resolution';
export type TransitionHint =
  | 'hard_cut'
  | 'j_cut'
  | 'l_cut'
  | 'beat_drop';

export type QueueMode = 'full_auto' | 'auto_draft' | 'render_only' | 'reroll_auto';
export type QueueJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'skipped';

export type VideoUnitStatus =
  | 'menunggu_bahan'
  | 'siap_proses'
  | 'draft_timeline'
  | 'perlu_perhatian'
  | 'siap_ekspor'
  | 'selesai'
  | 'perlu_ekspor_ulang';

export interface LedgerEntry {
  id: string;
  sha256: string;
  sha256_raw?: string;
  filename: string;
  bucket: AssetBucket;
  media_role?: MediaRole;
  // Gelombang 4: identitas sumber seragam + pasangan dekat/jauh.
  source_group_id?: string;
  distance_role?: 'single' | 'near' | 'far';
  pair_id?: string;
  status: AssetStatus;
  durasi: number | null;
  size_bytes: number;
  script_file?: string | null;
  blueprint_file?: string | null;
  assigned_video_id?: string | null;
  added_at: string;
  reserved_at?: string | null;
  consumed_at?: string | null;
  usage_render_count?: number;
  last_rendered_video_id?: string | null;
  manual_usable_override?: boolean;
  usable?: boolean;
  unusable_reason?: string | null;
  black_ratio?: number;
  freeze_ratio?: number;
  sharpness_score?: number;
  sharpness_center?: number;
  edge_density?: number;
  motion_score?: number;
  macro_detail_quality?: number;
  source_asset_path?: string;
  source_campaign_id?: string;
  shared_product_asset_id?: string;
  visual_summary?: string;
  shot_type?: string;
  ai_vision_done?: boolean;
}

export interface VideoOutputVersion {
  version: number;
  label?: string;
  output_file: string;
  output_path?: string;
  rencana_file?: string;
  rencana_snapshot_file?: string | null;
  media_key?: string;
  created_at: string;
  seed?: string;
  reroll_seed?: string | null;
  summary?: string;
  slot_count?: number;
}

export interface VideoUnitSummary {
  id: string;
  title: string;
  order: number;
  vo_file: string | null;
  skrip_file: string | null;
  detail_files: string[];
  demo_files: string[];
  umum_files: string[];
  footage_mode?: FootageMode;
  pairing_strategy?:
    | 'balanced_demo_detail'
    | 'single_shot'
    | 'shared_master_slice'
    | 'demo_punch_in_fallback';
  segment_slice_index?: number;
  segment_slice_total?: number;
  shared_entry_ids?: string[];
  virtual_punch_in_detail?: boolean;
  marked_ready?: boolean;
  created_at: string;
  updated_at: string;
  rendered_at?: string | null;
  output_file?: string | null;
  output_path?: string | null;
  output_versions?: VideoOutputVersion[];
  active_version?: number | null;
  notes?: string;
  strategi_hook?: string;
  strategi_cta?: string;
  gaya_edit?: EditStylePreset;
  variant_of?: string | null;
  is_variant?: boolean;
  hook_text_override?: string | null;
  campaign_id: string;
  proyek_key: string;
  status: VideoUnitStatus;
  has_vo: boolean;
  has_detail: boolean;
  has_demo: boolean;
  has_rencana: boolean;
  has_srt?: boolean;
  has_output: boolean;
  is_consumed: boolean;
  vo_durasi: number | null;
  footage_durasi_total: number;
  peringatan: string[];
  slot_count: number;
  kecocokan_skor?: number | null;
  kecocokan_catatan?: string | null;
}

export interface RecentClipCutVideoItem {
  campaign_id: string;
  campaign_title: string;
  nama_produk?: string;
  video_id: string;
  proyek_key: string;
  title: string;
  status: VideoUnitStatus;
  has_output: boolean;
  has_rencana: boolean;
  vo_durasi: number | null;
  rendered_at?: string | null;
  updated_at: string;
  source_origin?: 'gagaswara_affiliate' | 'gagaswara_creator' | 'manual';
}

export interface CampaignConfig {
  id: string;
  title: string;
  nama_produk: string;
  preset: string;
  platform_target: PlatformTarget;
  mode_bingkai: ModeBingkai;
  hook_text_default: string;
  hook_warna_tekanan: HookWarna;
  cta_text_default: string;
  cta_jenis: CtaJenis;
  cta_alasan_default?: string;
  variasi_strategi_cta?: boolean;
  cta_gaya_visual?: CtaGaya;
  cta_posisi?: CtaPosisi;
  cta_warna_tema?: CtaWarnaTema;
  cta_ikon?: CtaIkon;
  cta_animasi?: CtaAnimasi;
  cta_sfx_preset?: CtaSfxPreset;
  subtitle_aktif: boolean;
  larang_pakai_ulang_ketat: boolean;
  pairing_policy?: 'share_pool' | 'strict_unique';
  footage_category?: 'single_source' | 'paired_near_far';
  variasi_strategi_hook?: boolean;
  hook_gaya_teks?: HookGaya;
  hook_animasi_mode?: HookAnimasi;
  progress_bar_aktif?: boolean;
  proof_callout_aktif?: boolean;
  ritme_editing?: RitmeEditing;
  pacing_speed_lift?: number;
  bgm_aktif?: boolean;
  bgm_volume?: number;
  sfx_aktif?: boolean;
  trim_hening_vo?: boolean;
  bisukan_audio_footage?: boolean;
  subtitle_ukuran?: SubtitleUkuranPreset;
  subtitle_posisi?: SubtitlePosisi;
  font_gaya?: FontGaya;
  watermark_text?: string;
  watermark_posisi?: WatermarkPosisi;
  autopair_wajib_detail_demo?: boolean;
  autopair_min_detail?: number;
  autopair_min_demo?: number;
  autopair_rasio_durasi?: number;
  gaya_edit?: EditStylePreset;
  profil_warna?: ColorLookPreset;
  transisi_gaya?: TransisiGaya;
  motion_preset?: MotionPresetId;
  efek_vignette?: boolean;
  vo_mastering?: boolean;
  promo_badge_text?: string;
  variasi_anti_duplikat?: boolean;
  auto_trim_edge_blur?: boolean;
  subtitle_highlight_bukti?: boolean;
  seamless_loop?: boolean;
  efek_layout_bukti?: EfekLayoutBukti;
  efek_spotlight_bukti?: boolean;
  custom_preset_id?: string;
  bgm_moods?: Record<string, BgmMood>;
  footage_mode?: FootageMode;
  product_id?: string;
  project_id?: string;
  project_name?: string;
  wave_id?: string;
  wave_number?: number;
  wave_code?: string;
  gagaswara_project_id?: string;
  source_origin?: 'gagaswara_affiliate' | 'gagaswara_creator' | 'manual';
  order: number;
  archived?: boolean;
  created_at: string;
  updated_at: string;
}

export interface CampaignSummary extends CampaignConfig {
  stok: {
    vo_tersedia: number;
    detail_tersedia: number;
    demo_tersedia: number;
    umum_tersedia: number;
    hybrid_tersedia?: number;
    bgm_tersedia: number;
    total_terpakai: number;
    durasi_detail_tersedia: number;
    durasi_demo_tersedia: number;
    durasi_umum_tersedia?: number;
  };
  progres: {
    total_video: number;
    selesai: number;
    siap_ekspor: number;
    draft: number;
    siap_proses: number;
    menunggu_bahan: number;
    perlu_perhatian: number;
  };
}

export interface BrandKitSettings {
  enabled: boolean;
  auto_apply_new_campaign: boolean;
  platform_target: PlatformTarget;
  mode_bingkai: 'crop' | 'blur';
  gaya_edit: EditStylePreset;
  profil_warna: ColorLookPreset;
  transisi_gaya: TransisiGaya;
  motion_preset?: MotionPresetId;
  efek_vignette: boolean;
  hook_gaya_teks: 'box_kontras' | 'outline';
  hook_warna_tekanan: 'kuning' | 'merah';
  hook_animasi_mode: 'instant_pop' | 'ketik_cepat' | 'statis';
  cta_text_default: string;
  cta_gaya_visual: CtaGaya;
  cta_warna_tema: CtaWarnaTema;
  cta_animasi: CtaAnimasi;
  subtitle_ukuran: SubtitleUkuranPreset;
  subtitle_posisi: SubtitlePosisi;
  font_gaya: FontGaya;
  watermark_text: string;
  watermark_posisi: WatermarkPosisi;
  bgm_aktif: boolean;
  bgm_volume: number;
  sfx_aktif: boolean;
  vo_mastering: boolean;
}

export interface StudioSettings {
  output_naming_format: OutputNamingFormat;
  render_quality_preset: RenderQualityPreset;
  jumlah_worker_render: number;
  brand_kit?: BrandKitSettings;
}

export interface StudioSettingsInfo {
  output_dir: string;
  default_output_dir: string;
  workspace_dir: string;
  is_custom: boolean;
  is_macos: boolean;
  home_dir: string;
  capabilities?: {
    local_fs_picker: boolean;
    open_local_folder: boolean;
    headless: boolean;
  };
  studio_settings: StudioSettings;
  presets: Array<{ label: string; path: string }>;
}

export interface DirectoryListResponse {
  current_path: string;
  parent_path: string | null;
  can_go_up: boolean;
  directories: Array<{ name: string; path: string }>;
  shortcuts: Array<{ label: string; path: string }>;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  settings: Partial<CampaignConfig>;
}

export interface SessionState {
  last_campaign_id: string | null;
  last_video_id: string | null;
  last_proyek_key: string | null;
  output_dir?: string | null;
  studio_settings?: StudioSettings;
  updated_at: string;
}

export interface AutoPairPlanItem {
  vo: LedgerEntry;
  skrip_file: string | null;
  detail: LedgerEntry[];
  demo: LedgerEntry[];
  umum: LedgerEntry[];
  total_durasi_footage: number;
  target_durasi: number;
  mode_used?: FootageMode;
  pairing_strategy?:
    | 'balanced_demo_detail'
    | 'single_shot'
    | 'shared_master_slice'
    | 'demo_punch_in_fallback';
  shared_entry_ids?: string[];
  segment_slice_index?: number;
  segment_slice_total?: number;
  virtual_punch_in_detail?: boolean;
  existing_video_id?: string;
  existing_video_title?: string;
  note?: string;
}

export interface PreflightGateInfo {
  status: 'ready' | 'warning' | 'blocked';
  can_proceed: boolean;
  blocking_issues: string[];
  warnings: string[];
  recommended_actions: Array<
    'upload_footage' | 'upload_detail' | 'upload_demo' | 'switch_single_per_video' | 'replace_blurry_clips'
  >;
}

export interface AutoPairPreview {
  footage_mode?: FootageMode;
  siap_dibuat: AutoPairPlanItem[];
  sisa_vo_kurang: Array<{
    vo: LedgerEntry;
    alasan: string;
    kurang_detail: number;
    kurang_demo: number;
    kurang_footage: number;
    kurang_durasi_detik: number;
  }>;
  ringkasan: {
    vo_tersedia: number;
    footage_tersedia: number;
    akan_dibuat: number;
    vo_menunggu_bahan: number;
    required_scripts?: number;
    butuh_detail_tambahan: number;
    butuh_demo_tambahan: number;
    butuh_footage_tambahan: number;
    butuh_durasi_tambahan: number;
    detail_tersedia?: number;
    demo_tersedia?: number;
    umum_tersedia?: number;
    hybrid_tersedia?: number;
    unique_videos_available?: number;
    shared_reuse_count?: number;
    virtual_punch_in_count?: number;
  };
  dual_footage_warnings?: string[];
  dual_footage_valid?: boolean;
  preflight_gate?: PreflightGateInfo;
}

export interface Stage4BlueprintSummary {
  script_count: number;
  structure_name?: string | null;
  hook_overlay?: string | null;
  cta_text?: string | null;
  daftar_bukti?: string[];
  segments: Array<{
    name: string;
    visual_direction?: string;
    required_shot_type?: string;
    required_unboxing_stage?: string;
    target_emotion?: string;
    target_energy?: string;
    overlay_text?: string;
    audio_note?: string;
    must_show_product?: boolean;
  }>;
}

export interface CampaignDetailResponse {
  campaign: CampaignSummary;
  ledger: LedgerEntry[];
  videos: VideoUnitSummary[];
  bgm_files: string[];
  bgm_items?: Array<{ filename: string; mood: BgmMood; manual: boolean }>;
  auto_pair_preview: AutoPairPreview;
  stage4_blueprint_summary?: Stage4BlueprintSummary | null;
}

export interface QueueJob {
  id: string;
  campaign_id: string;
  campaign_title: string;
  video_id: string;
  video_title: string;
  proyek_key: string;
  mode: QueueMode;
  quality_override?: RenderQualityPreset | null;
  mesin_perencana?: 'lama' | 'baru';
  status: QueueJobStatus;
  step: string;
  progress_pct: number;
  order: number;
  output_file: string | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  duration_sec: number | null;
  project_id?: string;
  project_name?: string;
  product_id?: string;
  product_name?: string;
  wave_id?: string;
  wave_number?: number;
  wave_code?: string;
  script_id?: string;
  script_code?: string;
  angle_tag?: string;
}

export interface QueueState {
  status: 'idle' | 'running' | 'paused';
  pause_after_current: boolean;
  anti_sleep: boolean;
  active_job_id: string | null;
  jobs: QueueJob[];
  updated_at: string;
}

export interface SubjectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BestMomentSegment {
  start_sec: number;
  end_sec: number;
  start_frac: number;
  end_frac: number;
  score: number;
  sharpness: number;
  motion: number;
  avg_luma: number;
  is_black?: boolean;
  is_blurry?: boolean;
  is_frozen?: boolean;
  is_scene_peak?: boolean;
  recommended_mode: 'demo' | 'detail' | 'hybrid';
  affiliate_pillar?: AffiliateStoryPillar;
  label: string;
}

export type StatusBuktiKataKunciSlot = 'terbukti' | 'pendukung' | 'belum_ada';

/** Kata kunci terucap satu slot (Gelombang 13, dari kamus bersama). */
export interface KataKunciSlot {
  id: string;
  label: string;
  /** Potongan ucapan yang cocok, apa adanya. */
  teks: string;
  kekuatan: 'keras' | 'lunak';
  /** Detik kata kunci diucapkan (lokal: estimasi timing kata). */
  detik_jangkar: number | null;
  sumber: 'vo' | 'panduan';
  visual_wajib: string;
  saran_shot: string;
  status?: StatusBuktiKataKunciSlot | null;
}

export interface SlotRencana {
  indeks: number;
  mulai: number;
  akhir: number;
  durasi: number;
  teks_asli: string | null;
  teks_terjemahan: string;
  padat: boolean;
  kata?: Array<{ kata: string; mulai: number; akhir: number }>;
  video_id: number;
  video_file: string;
  video_path: string;
  sumber_mulai: number;
  sumber_durasi: number;
  faktor_slowmo: number;
  arah_zoom: 'in' | 'out';
  kekuatan_zoom: number;
  jenis_bidikan: string | null;
  isi_utama: string | null;
  peran_alur: string | null;
  segmen_nama?: string | null;
  segmen_indeks?: number | null;
  arahan_visual?: string | null;
  overlay_segmen?: string | null;
  fase_pacing?: FasePacing | null;
  alasan: string;
  label_bukti: string[];
  kandidat_alternatif?: KandidatItem[];
  terkunci: boolean;
  variasi_ulang?: 'normal' | 'zoom_ketat' | 'speed_115' | 'subklip_geser' | 'punch_in_detail';
  kategori_media?: string;
  skor_bukti_klaim?: number;
  status_bukti?: 'kuat' | 'cukup' | 'perlu_cek';
  catatan_bukti?: string;
  apex_terdeteksi?: boolean;
  event_label?: string;
  roi_box?: SubjectBox;
  focus_x?: number;
  focus_y?: number;
  emotion_tone?: EmotionMood | string;
  energy_score?: number;
  vocal_stress_time?: number | null;
  vocal_stress_word?: string | null;
  dramatic_pause_after?: boolean;
  pace_feel?: 'cepat' | 'normal' | 'lambat_reflektif';
  visual_metaphor?: string | null;
  narrative_genre?: NarrativeGenre;
  contrast_role?: VisualContrastRole;
  transition_in?: TransitionHint;
  j_cut_lead_sec?: number;
  l_cut_tail_sec?: number;
  visual_lead_sec?: number;
  apex_sync_offset_ms?: number | null;
  manual_zoom?: number;
  manual_pan_x?: number;
  manual_pan_y?: number;
  camera_motion?: CameraMotionType;
  motion_speed?: number;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  is_packaging_hero?: boolean;
  brand_focus_box?: SubjectBox | null;
  affiliate_pillar?: AffiliateStoryPillar;
  visual_hold_group_id?: string | null;
  hold_with_prev?: boolean;
  sentence_complete?: boolean;
  luma_avg?: number;
  warmth_score?: number;
  apex_start?: number;
  apex_end?: number;
  apex_peak_t?: number;
  diegetic_audio_aktif?: boolean;
  diegetic_gain?: number;
  color_continuity_luma_delta?: number;
  color_continuity_warmth_delta?: number;
  speed_ramp_aktif?: boolean;
  anchor_type?: FourAnchorType;
  anchor_status?: 'valid' | 'perlu_perbaikan' | 'fleksibel';
  unmatched_visual_gap?: boolean;
  gap_hint?: string | null;
  stt_confidence_high?: boolean;
  required_shot_type?: 'wide' | 'medium' | 'close-up' | 'action';
  required_unboxing_stage?: 'none' | 'sealed_package' | 'opening_process' | 'product_reveal' | 'full_unboxing_sequence';
  must_show_product?: boolean;
  target_duration_sec?: number | null;
  audio_note?: string | null;
  footage_kurang?: boolean;
  missing_reason?: string | null;
  suggested_shot_to_record?: string | null;
  scene_id?: string | null;
  scene_class?: 'HOOK' | 'PRODUK_SOLUSI' | 'DETAIL' | 'CTA' | 'BUANG';
  source_sha256?: string;
  verifier_verdict?: 'COCOK' | 'RAGU' | 'SALAH';
  verifier_score?: number;
  verifier_reason?: string | null;
  availability_status?: 'tersedia' | 'footage_kurang';
  /** Struktur asli tahap 4 di samping pilar kanonis (affiliate_pillar). */
  segmen_subtype?: string | null;
  struktur_asli?: {
    nama_segmen: string | null;
    subtype: string | null;
    nama_struktur: string | null;
  };
  /** Skor keselarasan terpisah per komponen + alasan pilihan (audit). */
  skor_keselarasan?: SlotAlignmentAudit;
  qc_verifier_status?: string;
  qc_verifier_skor?: number | null;
  qc_verifier_alasan?: string;
  syarat_keras?: SlotAlignmentAudit['syarat_keras'];
  /** Brief visual eksplisit per klausa (Gelombang 5). */
  brief_klausa?: { ringkasan?: string; wajibTerlihat?: string[] } | null;
  repick_hasil?: string | null;
  alasan_potong?: string | null;
  breath_before_sec?: number | null;
  sub_indeks?: number | null;
  pengenalan_peran?: 'pengenalan_utama' | 'pengenalan_lanjutan' | 'bukan_pengenalan';
  pengenalan_tingkat?: 'penuh' | 'pengenalan' | 'fallback_qc' | 'gagal' | 'tidak_berlaku';
  /** Keadaan/merek adegan terpilih perencana baru (Gelombang 16). */
  keadaan_produk?: string;
  merek_terbaca?: string;
  slot_pengenalan_produk?: boolean;
  merek_disebut?: string;
  merek_status?: string;
  pengenalan_lolos?: boolean;
  reveal_qc_flag?: string | null;
  rangkaian_lengkap?: boolean;
  adegan_berulang_dengan?: number[];
  pakai_ulang_slot?: boolean;
  unit?: number | string | null;
  sceneKey?: string | null;
  visual_dhash?: string | null;
  dhash?: string | null;
  callback_eksplisit?: boolean;
  event_mulai?: number | null;
  event_akhir?: number | null;
  /** Gelombang 13: kata kunci terucap slot ini + kata kunci utama. */
  kata_kunci?: KataKunciSlot[];
  kata_kunci_utama?: KataKunciSlot | null;
  /** Detik jangkar kata kunci utama; lokal selalu estimasi timing. */
  kata_kunci_jangkar_detik?: number | null;
  kata_kunci_jangkar_estimasi?: boolean;
  kata_kunci_status?: StatusBuktiKataKunciSlot | null;
  /** Flag jujur mis. kata_kunci_belum_ada_visual:detail_jahitan. */
  kata_kunci_flag?: string | null;
  kata_kunci_saran_shot?: string | null;
  /** Label bukti visual adegan terpilih (vision/heuristik metadata). */
  label_bukti_visual?: string[];
  /** Gelombang 14: jendela mesin baru terkunci, tidak diperpanjang. */
  jendela_terkunci?: boolean;
  mesin_perencana?: 'lama' | 'baru';
  perencana_baru?: {
    peran: string;
    adegan_id: string | null;
    footage_id: string | null;
    sumber: string | null;
    puncak_di_timeline: number | null;
    /** G22 invariant tempo: alasan batas awal slot. */
    alasan_batas_mulai?: string;
    kata_kunci: unknown[];
    flag: string[];
    /** G17: perbandingan slot vs variasi sebelumnya. */
    variasi?: {
      berbedaAdegan: boolean | null;
      berbedaJendela: boolean | null;
      alternatifTersedia: boolean;
      catatan: string;
    };
  };
}

export interface OverlayInfo {
  hook_aktif: boolean;
  hook_text: string;
  hook_warna_tekanan: HookWarna;
  hook_mulai: number;
  hook_akhir: number;
  hook_animasi_mode?: HookAnimasi;
  hook_gaya_teks?: HookGaya;
  hook_posisi?: HookPosisi;
  hook_pos_x?: number;
  hook_pos_y?: number;
  hook_scale?: number;
  strategi_hook?: string;
  cta_aktif: boolean;
  cta_text: string;
  cta_jenis: CtaJenis;
  cta_posisi?: CtaPosisi;
  cta_pos_x?: number;
  cta_pos_y?: number;
  cta_scale?: number;
  cta_mulai: number;
  cta_akhir: number;
  cta_alasan_aktif?: boolean;
  cta_alasan_text?: string;
  cta_instruksi_text?: string;
  strategi_cta?: string;
  cta_gaya_visual?: CtaGaya;
  cta_warna_tema?: CtaWarnaTema;
  cta_ikon?: CtaIkon;
  cta_animasi?: CtaAnimasi;
  cta_sfx_preset?: CtaSfxPreset;
  cta_tap_timing?: number;
  outro_detik: number;
  durasi_video_total: number;
  subtitle_aktif: boolean;
  bgm_file?: string | null;
  progress_bar_aktif?: boolean;
  proof_callout_aktif?: boolean;
  proof_callouts?: Array<{ mulai: number; akhir: number; teks: string; peran: string }>;
  subtitle_ukuran_font?: number;
  subtitle_posisi?: SubtitlePosisi;
  subtitle_pos_x?: number;
  subtitle_pos_y?: number;
  font_gaya?: FontGaya;
  watermark_text?: string;
  watermark_posisi?: WatermarkPosisi;
  watermark_opasitas?: number;
  gaya_edit?: EditStylePreset;
  profil_warna?: ColorLookPreset;
  transisi_gaya?: TransisiGaya;
  motion_preset?: MotionPresetId;
  efek_vignette?: boolean;
  vo_mastering?: boolean;
  promo_badge_text?: string;
  variasi_anti_duplikat?: boolean;
  seamless_loop?: boolean;
  subtitle_highlight_bukti?: boolean;
  efek_layout_bukti?: EfekLayoutBukti;
  efek_spotlight_bukti?: boolean;
  auto_trim_edge_blur?: boolean;
  narrative_genre?: NarrativeGenre;
  overlay_truncation_warnings?: string[];
}

export interface Rencana {
  proyek: string;
  audio: string;
  durasi_audio: number;
  durasi_video_total?: number;
  produk: {
    nama_produk: string | null;
    kategori_produk: string | null;
    daftar_bukti: string[];
    hook_text: string | null;
    cta_text: string | null;
    cta_alasan?: string | null;
    preset: string | null;
    strategi_hook?: string | null;
    strategi_cta?: string | null;
    social_caption?: string | null;
    hashtags?: string[] | null;
    angle?: string | null;
    comment_starters?: string[] | null;
  };
  pengaturan: Record<string, any>;
  video_sumber: Array<{ id: number; file: string; path: string; durasi: number; role?: string }>;
  slot: SlotRencana[];
  overlay?: OverlayInfo;
  ringkasan?: Record<string, any> & {
    /** QC coverage pra-render (server & lokal); tidak memblokir render. */
    qc_coverage_pra_render?: CoverageQcReport;
    /** Verifier vision selektif per slot; tidak memblokir render. */
    qc_verifier_slot?: SlotVerifierReport;
    kekurangan_adegan_unik?: {
      ada: boolean;
      pasangan: Array<{ slotA: number; slotB: number; overlapDetik: number; sebab: 'stok_habis' | 'pool_gate' | 'terkunci' | 'post_qc'; pesan: string }>;
      saran: string | null;
    };
    kekurangan_adegan_unik_pesan?: string | null;
  };
  struktur_sumber?: 'gagaswara' | 'manual';
  struktur_id?: string | null;
  struktur_nama?: string | null;
}

export interface ValidasiResult {
  sinkron: boolean;
  selisih_detik: number;
  durasi_slot_total: number;
  durasi_audio: number;
  outro_detik: number;
  durasi_video_total: number;
  peringatan_alur: string[];
  hook_audit?: { skor: number; status: string; catatan: string[]; strategi: string };
  retensi_audit?: {
    skor: number;
    status: string;
    rata_durasi_cut: number;
    maks_durasi_cut: number;
    catatan: string[];
  };
  cta_audit?: { skor: number; status: string; catatan: string[] };
  bukti_audit?: {
    skor: number;
    status: 'kuat' | 'cukup' | 'lemah';
    jumlah_klaim_kuat: number;
    jumlah_perlu_cek: number;
    catatan: string[];
  };
  qc_audit?: {
    skor: number;
    status: 'siap_tayang' | 'layak_dengan_catatan' | 'perlu_perbaikan';
    lulus_otomasi: boolean;
    dimensi: {
      kesesuaian_visual: number;
      alur_ritme: number;
      anti_pengulangan: number;
      sinkron_audio: number;
      bebas_blur_hitam?: number;
      kecocokan_demo_detail?: number;
      keutuhan_kalimat?: number;
      kejelasan_4_pilar?: number;
    };
    isu_terdeteksi: Array<{
      kode: string;
      tingkat: 'info' | 'peringatan' | 'kritis';
      slot_idx?: number;
      pesan: string;
    }>;
    perbaikan_otomatis: string[];
    ringkasan_audit?: string[];
  };
  four_anchors_audit?: FourAnchorsAuditSummary;
  dual_footage_validation?: {
    wajib_dua_kategori: boolean;
    demo_tersedia: number;
    detail_tersedia: number;
    demo_terpakai: number;
    detail_terpakai: number;
    demo_layak: number;
    detail_layak: number;
    status: 'valid' | 'peringatan' | 'butuh_penyesuaian';
    pesan: string[];
  };
  post_render_qc?: {
    lulus: boolean;
    skor: number;
    durasi_video: number;
    durasi_audio: number;
    selisih_av_detik: number;
    freeze_segments: Array<{ start: number; end: number; duration: number }>;
    black_segments: Array<{ start: number; end: number; duration: number }>;
    avg_sharpness?: number;
    min_frame_luma?: number;
    demo_terpakai: number;
    detail_terpakai: number;
    kalimat_terjaga: boolean;
    repaired_slots?: number[];
    catatan: string[];
  };
  transkrip_status?: string;
  transkrip_sumber?: string;
  transkrip_peringatan?: string | null;
  transkrip_kemiripan_skrip?: number | null;
  storytelling_audit?: {
    skor: number;
    genre: NarrativeGenre;
    koherensi_emosi: number;
    sinkron_stres_vokal: number;
    ritme_dramatis: number;
    catatan: string[];
  };
}

export interface RencanaResponse {
  proyek: string;
  has_rencana: boolean;
  has_output: boolean;
  output_file: string | null;
  media: {
    audio: Array<{ file: string; durasi: number | null }>;
    video: Array<{ file: string; durasi: number | null }>;
    skrip: { file: string | null; teks: string | null };
  };
  rencana: Rencana | null;
  validasi: ValidasiResult | null;
  rencana_usang_error?: string;
}

export interface KandidatItem {
  video_id: number;
  video_file: string;
  video_path?: string;
  sumber_mulai: number;
  sumber_durasi: number;
  jenis_bidikan?: string;
  isi_utama?: string;
  kategori_media?: MediaRole;
  asal?: string;
  alasan: string;
  skor?: Record<string, number>;
  skor_kecocokan?: number;
  dipakai_skrip_lain?: string | null;
  skor_bukti_klaim?: number;
  status_bukti?: 'kuat' | 'cukup' | 'perlu_cek';
  apex_terdeteksi?: boolean;
  event_label?: string;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  is_packaging_hero?: boolean;
  brand_focus_box?: SubjectBox | null;
  syarat_keras_lolos?: boolean;
  skor_keselarasan_total?: number;
  unit?: number | string | null;
  scene_id?: string | null;
  sceneKey?: string | null;
  source_sha256?: string | null;
  visual_dhash?: string | null;
  dhash?: string | null;
  rangkaian_lengkap?: boolean;
  pengenalan_peran?: 'pengenalan_utama' | 'pengenalan_lanjutan' | 'bukan_pengenalan';
  pengenalan_tingkat?: 'penuh' | 'pengenalan' | 'fallback_qc' | 'gagal' | 'tidak_berlaku';
  reveal_qc_flag?: string | null;
  event_mulai?: number | null;
  event_akhir?: number | null;
  bentrok_adegan?: boolean;
  is_unusable?: boolean;
  scene_forbidden?: boolean;
  /** Gelombang 13: status bukti kata kunci utama slot untuk kandidat ini. */
  kata_kunci_id?: string | null;
  kata_kunci_status?: StatusBuktiKataKunciSlot | null;
  label_bukti_visual?: string[];
}

export type SmartMediaKind = 'audio' | 'video' | 'script' | 'unsupported';
export type SmartBucketTarget = AssetBucket | 'script' | 'ignore';

export interface SmartClassifiedItem {
  item_id: string;
  original_name: string;
  relative_path: string;
  media_kind: SmartMediaKind;
  detected_bucket: SmartBucketTarget;
  media_role?: MediaRole;
  forced_bucket?: ForcedFootageBucket | null;
  confidence: number;
  needs_review: boolean;
  reasons: string[];
  durasi: number | null;
  size_bytes: number;
  sha256: string;
  duplicate_of: string | null;
  preview_thumb_ready: boolean;
  preview_audio_ready: boolean;
  script_excerpt?: string | null;
  paired_vo_item_id?: string | null;
  paired_vo_existing_filename?: string | null;
  ai_used?: boolean;
  ai_warning?: string | null;
}

export interface SmartImportJobSummary {
  batch_id: string;
  campaign_id: string;
  source_mode: 'local_scan' | 'upload';
  source_label: string;
  status: 'scanning' | 'ready' | 'committing' | 'committed' | 'failed';
  total_files: number;
  processed_files: number;
  ai_vision_requested: boolean;
  ai_vision_available: boolean;
  ai_warning: string | null;
  error: string | null;
  items: SmartClassifiedItem[];
  created_at: string;
  updated_at: string;
}

export interface SmartCommitDecision {
  item_id: string;
  final_bucket: SmartBucketTarget;
  media_role?: MediaRole;
  paired_vo_item_id?: string | null;
  paired_vo_existing_filename?: string | null;
}

export interface SmartCommitResult {
  ok: boolean;
  committed_count: number;
  skipped_duplicates: number;
  scripts_linked: number;
  learned_hints_count: number;
  by_bucket: Record<AssetBucket | 'script', number>;
}

export interface CustomEditPreset {
  id: string;
  name: string;
  deskripsi?: string;
  created_at: string;
  updated_at: string;
  settings: Partial<CampaignConfig>;
}

export interface PresetRecommendation {
  preset_id: Exclude<EditStylePreset, 'custom'>;
  nama: string;
  alasan: string;
}

export interface ExportPackageMetadata {
  campaign_id: string;
  video_id: string;
  video_title: string;
  platform_target: PlatformTarget;
  title_hook: string;
  caption: string;
  hashtags: string[];
  caption_txt: string;
  cta_text: string;
  cover_file: string | null;
  cover_url: string | null;
  video_file: string | null;
  generated_at: string;
}

export interface MultiPlatformExportItem {
  platform: Exclude<PlatformTarget, 'universal'>;
  platform_label: string;
  video_file: string;
  cover_file: string | null;
  caption_file: string;
  cta_text: string;
  title_hook: string;
  caption: string;
  hashtags: string[];
  durasi_total: number;
}

export interface MultiPlatformExportResult {
  campaign_id: string;
  video_id: string;
  video_title: string;
  exported_at: string;
  items: MultiPlatformExportItem[];
  zip_download_url: string;
}

export type FasePacing = 'opening' | 'body' | 'closing';

export interface GagaswaraBlueprintSegment {
  segment_index: number;
  segment_name: string;
  /** Nama segmen asli tahap 4 + subtype, di samping pilar kanonis. */
  original_segment_name?: string | null;
  segment_subtype?: string;
  time_range?: string;
  spoken_dialogue: string;
  visual_direction: string;
  overlay_text?: string;
  audio_note?: string;
  pillar?: 'hook' | 'solusi_produk' | 'penjelasan_produk' | 'penutup';
  required_shot_type?: 'wide' | 'medium' | 'close-up' | 'action';
  required_unboxing_stage?: 'none' | 'sealed_package' | 'opening_process' | 'product_reveal' | 'full_unboxing_sequence';
  must_show_product?: boolean;
  target_emotion?: string;
  target_energy?: 'low' | 'medium' | 'high';
  target_duration_sec?: number | null;
  target_duration_ratio?: number | null;
}

export interface GagaswaraScriptBlueprint {
  version: 1;
  source_origin: 'gagaswara_affiliate' | 'gagaswara_creator' | 'manual';
  script_id?: string;
  script_order?: number;
  script_title: string;
  structure_id?: string;
  structure_name?: string;
  product_name?: string;
  product_category?: string;
  daftar_bukti?: string[];
  hook_overlay?: string;
  cta_text?: string;
  social_caption?: string;
  hashtags?: string[];
  angle?: string;
  comment_starters?: string[];
  hook_type?: string;
  persona?: string;
  differentiator?: string;
  triggers?: string[];
  target_duration_sec?: number;
  estimated_duration_sec?: number;
  srt_method?: 'gemini_audio_align' | 'ffmpeg_silence_align' | 'client_fallback' | 'unknown';
  vo_settings_snapshot?: {
    wpm_preset?: string;
    speed_multiplier?: number;
    voice_name?: string;
    tone?: string;
  };
  segments: GagaswaraBlueprintSegment[];
  cue_segment_map?: number[];
}

export interface GagaswaraToClipCutPayload {
  campaign_id?: string;
  product_id?: string;
  project_id?: string;
  project_name?: string;
  wave_id?: string;
  wave_number?: number;
  wave_code?: string;
  angle_tag?: string;
  gagaswara_project_id?: string;
  source_origin?: 'gagaswara_affiliate' | 'gagaswara_creator' | 'manual';
  campaign_title?: string;
  product_name?: string;
  product_category?: string;
  daftar_bukti?: string[];
  platform_target?: PlatformTarget;
  ritme_editing?: RitmeEditing;
  gaya_edit?: EditStylePreset;
  cta_jenis?: CtaJenis;
  preset?: string;
  structure_id?: string;
  structure_name?: string;
  script_order?: number;
  script_title: string;
  script_text: string;
  srt_text?: string;
  srt_method?: 'gemini_audio_align' | 'ffmpeg_silence_align' | 'client_fallback' | 'unknown';
  audio_base64?: string;
  audio_ext?: 'wav' | 'mp3' | 'm4a';
  hook_overlay?: string;
  cta_text?: string;
  gagaswara_blueprint?: GagaswaraScriptBlueprint;
  create_video_unit?: boolean;
}

export interface GagaswaraToClipCutResponse {
  ok: boolean;
  campaign_id: string;
  campaign_title: string;
  campaign_summary?: CampaignSummary;
  script_filename: string;
  has_srt?: boolean;
  vo_entry: LedgerEntry | null;
  video_unit: VideoUnitSummary | null;
}

export interface AlignSrtCue {
  index: number;
  start: number;
  end: number;
  text: string;
  segment_index?: number;
  segment_name?: string;
}

export interface AlignSrtResponse {
  ok: boolean;
  srt_text: string;
  duration_sec: number;
  cues: AlignSrtCue[];
  method: 'gemini_audio_align' | 'ffmpeg_silence_align';
  warning?: string | null;
}

export interface GagaswaraBatchImportItemPayload {
  script_id?: string;
  script_order?: number;
  script_title: string;
  script_text: string;
  srt_text?: string;
  srt_method?: 'gemini_audio_align' | 'ffmpeg_silence_align' | 'client_fallback' | 'unknown';
  audio_base64?: string;
  audio_ext?: 'wav' | 'mp3' | 'm4a';
  hook_overlay?: string;
  cta_text?: string;
  structure_id?: string;
  structure_name?: string;
  gagaswara_blueprint?: GagaswaraScriptBlueprint;
}

export interface GagaswaraBatchImportPayload {
  campaign_id?: string;
  product_id?: string;
  project_id?: string;
  project_name?: string;
  wave_id?: string;
  wave_number?: number;
  wave_code?: string;
  gagaswara_project_id?: string;
  source_origin?: 'gagaswara_affiliate' | 'gagaswara_creator' | 'manual';
  campaign_title?: string;
  product_name?: string;
  product_category?: string;
  daftar_bukti?: string[];
  platform_target?: PlatformTarget;
  ritme_editing?: RitmeEditing;
  gaya_edit?: EditStylePreset;
  cta_jenis?: CtaJenis;
  preset?: string;
  footage_mode?: FootageMode;
  hook_overlay?: string;
  cta_text?: string;
  replace_unconsumed?: boolean;
  items: GagaswaraBatchImportItemPayload[];
}

export interface GagaswaraBatchImportResponse {
  ok: boolean;
  campaign_id: string;
  campaign_title: string;
  campaign_summary?: CampaignSummary;
  created_campaign: boolean;
  imported_count: number;
  items: Array<{
    script_title: string;
    script_filename: string;
    has_srt: boolean;
    vo_filename: string | null;
    vo_entry_id: string | null;
    skipped_duplicate: boolean;
  }>;
}

export type ClipcutSourceOrigin = 'gagaswara_affiliate' | 'gagaswara_creator' | 'manual';

export interface ProjectWithVideosItem {
  campaign: CampaignSummary;
  videos: VideoUnitSummary[];
  source_origin: ClipcutSourceOrigin;
  gagaswara_project_id?: string;
  storage_bytes?: number | null;
  latest_activity_at: string;
}

export interface ProjectsWithVideosResponse {
  projects: ProjectWithVideosItem[];
  total_videos: number;
  ready_videos: number;
  total_storage_bytes?: number | null;
  empty_draft_count: number;
}

export interface RelatedOldClipItem {
  source_campaign_id: string;
  source_campaign_title: string;
  source_created_at: string;
  entry_id: string;
  filename: string;
  bucket: 'detail' | 'demo' | 'umum';
  media_role?: MediaRole;
  durasi: number | null;
  size_bytes: number;
  thumb_url?: string;
  already_in_campaign?: boolean;
}

export interface RelatedOldClipsResponse {
  clips: RelatedOldClipItem[];
  product_name: string;
}


