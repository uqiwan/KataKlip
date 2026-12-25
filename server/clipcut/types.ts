import type {
  FourAnchorsAuditSummary,
  FourAnchorType,
  SlotAlignmentAudit,
  VisualRequirementContract,
} from "../../shared/clipcutEditorialBrain.ts";

export type PeranAlur = string;
export type FasePacing = "opening" | "body" | "closing";
export type AffiliateStoryPillar =
  | "hook"
  | "solusi_produk"
  | "penjelasan_produk"
  | "penutup";
export type NarrativeGenre =
  | "affiliate_persuasion"
  | "creator_storytelling"
  | "education_explainer"
  | "cinematic_vlog";
export type EmotionMood =
  | "hangat"
  | "tegang"
  | "intim"
  | "energik"
  | "antusias"
  | "penasaran"
  | "reflektif"
  | "triumphant"
  | "netral";
export type VisualContrastRole =
  | "setup"
  | "escalation"
  | "reversal"
  | "climax_payoff"
  | "resolution";
export type TransitionHint =
  | "hard_cut"
  | "j_cut"
  | "l_cut"
  | "beat_drop";
export type MotionDirection =
  | "static"
  | "left"
  | "right"
  | "push_in"
  | "pull_out"
  | "vertical"
  | "erratic";

export interface StoryBeatBrief {
  slot_idx?: number;
  narrative_genre?: NarrativeGenre;
  target_mood?: EmotionMood;
  target_energy?: number;
  visual_metaphor?: string;
  contrast_role?: VisualContrastRole;
  transition_hint?: TransitionHint;
  hold_bias?: number;
  lighting_preference?: "terang" | "hangat" | "dramatis" | "netral";
  visual_contract?: VisualRequirementContract;
}

export interface ProsodySegmentSummary {
  mulai: number;
  akhir: number;
  rms_energy: number;
  pitch_brightness: number;
  vocal_stress_time: number;
  energy_score: number;
  pace_feel: "cepat" | "normal" | "lambat_reflektif";
  has_dramatic_pause_after: boolean;
}

export interface BgmStructureSummary {
  bpm: number;
  beats: number[];
  downbeats: number[];
  energy_curve: Array<{
    mulai: number;
    akhir: number;
    level: number;
    phase: "intro" | "build" | "peak" | "calm";
  }>;
}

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
  pillar?: "hook" | "solusi_produk" | "penjelasan_produk" | "penutup";
  required_shot_type?: "wide" | "medium" | "close-up" | "action";
  required_unboxing_stage?: "none" | "sealed_package" | "opening_process" | "product_reveal" | "full_unboxing_sequence";
  must_show_product?: boolean;
  target_emotion?: string;
  target_energy?: "low" | "medium" | "high";
  target_duration_sec?: number | null;
  target_duration_ratio?: number | null;
}

export interface GagaswaraScriptBlueprint {
  version: 1;
  source_origin: "gagaswara_affiliate" | "gagaswara_creator" | "manual";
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
  srt_method?: "gemini_audio_align" | "ffmpeg_silence_align" | "client_fallback" | "unknown";
  vo_settings_snapshot?: {
    wpm_preset?: string;
    speed_multiplier?: number;
    voice_name?: string;
    tone?: string;
  };
  segments: GagaswaraBlueprintSegment[];
  cue_segment_map?: number[];
}

export type StrategiHook =
  | "auto"
  | "pain_callout"
  | "larangan"
  | "bukti_ekstrem"
  | "curiosity_gap"
  | "before_after"
  | "value_anchor";

export type StrategiCta =
  | "auto"
  | "urgensi_promo"
  | "manfaat_langsung"
  | "jaminan_kualitas"
  | "sosial_follow";

export type PlatformTarget = "universal" | "tiktok" | "shopee" | "reels" | "shorts";
export type CtaJenis = "produk" | "promo" | "follow" | "komentar" | "keranjang";
export type CtaGayaVisual =
  | "floating_pill"
  | "dual_card"
  | "center_spotlight"
  | "glass_banner"
  | "promo_ribbon"
  | "cursor_tap"
  | "pill_minimal";
export type CtaPosisi = "auto" | "atas" | "tengah" | "bawah";
export type CtaWarnaTema =
  | "neutral_contrast"
  | "dark_glass"
  | "emerald_trust"
  | "coral_amber"
  | "gold_accent";
export type CtaIkon = "auto" | "bag" | "link" | "tag" | "tap" | "follow" | "comment" | "cart" | "none";
export type CtaAnimasi = "shimmer_pop" | "tap_pulse" | "slide_arrow" | "halo_pulse" | "statis";
export type CtaSfxPreset = "whoosh_click" | "ting_pop" | "promo_sparkle" | "silent";

export type RitmeEditing = "santai" | "standar" | "cepat";
export type EditStylePreset =
  | "custom"
  | "flash_promo"
  | "review_jujur"
  | "problem_solusi"
  | "ugc_natural"
  | "estetik_premium";
export type ColorLookPreset = "natural_crisp" | "clean_bright" | "warm_cozy" | "vivid_promo";
export type TransisiGaya = "none" | "quick_fade" | "whip_slide" | "micro_flash";
export type MotionPresetId = "none" | "dynamic" | "smooth" | "cinematic" | "energetic" | "minimal";
export type CameraMotionType =
  | "static"
  | "zoom_in"
  | "zoom_out"
  | "pan_left"
  | "pan_right"
  | "pan_up"
  | "pan_down"
  | "punch_in"
  | "punch_out";
export type SubtitleUkuranPreset = "kecil" | "sedang" | "besar";
export type SubtitlePosisi = "bawah" | "standar" | "agak_atas" | "tengah" | "atas";
export type HookPosisi = "atas" | "tengah" | "bawah";
export type FontGaya = "tebal_modern" | "rounded" | "minimalis";
export type WatermarkPosisi = "kiri_atas" | "kanan_atas" | "bawah_kanan";
export type OutputNamingFormat = "id" | "order_title" | "product_title" | "date_product" | "hierarchy";
export type RenderQualityPreset = "cepat_720p" | "standar_1080p" | "tinggi_1080p";
export type BgmMood = "enerjik" | "santai" | "estetik";
export type EfekLayoutBukti = "normal" | "pip_bukti" | "split_before_after";

export interface WordTiming {
  kata: string;
  mulai: number;
  akhir: number;
}

export interface RawWord {
  word: string;
  start: number;
  end: number;
}

export interface KonfigurasiData {
  lebar: number;
  tinggi: number;
  fps: number;
  durasi_normal: number;
  durasi_maks: number;
  durasi_padat: number;
  ambang_padat: number;
  durasi_min: number;
  rentang_slot_min: number;
  rentang_slot_maks: number;
  durasi_hook_min: number;
  durasi_hook_maks: number;
  jeda_klausa_min: number;
  bahasa: string;
  terjemahkan: boolean;
  volume_sfx_awal: number;
  volume_sfx_transisi: number;
  sfx_maju: number;
  zoom_maks: number;
  zoom_hook: number;
  step_sampel: number;
  margin_transisi: number;
  batas_adegan_panjang: number;
  slowmo_maks: number;
  bobot_produk: number;
  bobot_kualitas: number;
  bobot_narasi: number;
  penalti_rata: number;
  ambang_produk_rel: number;
  ambang_penalti_embedding: number;
  penalti_closeup_berturut: number;
  penalti_bidikan_berturut: number;
  penalti_hook_closeup_lambat: number;
  ambang_gerak_hook_min: number;
  penalti_hook_statis: number;
  bonus_hook_atraktif: number;
  ambang_bukti_terpenuhi: number;
  jumlah_kandidat_alternatif: number;
  hook_text_aktif: boolean;
  hook_text_durasi_maks: number;
  hook_text_kata_maks: number;
  hook_warna_tekanan: "kuning" | "merah";
  hook_ketik_durasi: number;
  hook_ketik_interval_sfx: number;
  hook_animasi_mode: "instant_pop" | "ketik_cepat" | "statis";
  hook_gaya_teks: "box_kontras" | "outline";
  hook_posisi?: HookPosisi;
  hook_visual_pop: boolean;
  hook_speed_boost: number;
  strategi_hook: StrategiHook;
  cta_aktif: boolean;
  cta_durasi_min: number;
  cta_text_default: string;
  cta_ikon_y_bawah: number;
  strategi_cta: StrategiCta;
  cta_alasan_aktif: boolean;
  cta_alasan_default: string;
  cta_jenis?: CtaJenis;
  cta_gaya_visual: CtaGayaVisual;
  cta_posisi: CtaPosisi;
  cta_warna_tema: CtaWarnaTema;
  cta_ikon: CtaIkon;
  cta_animasi: CtaAnimasi;
  cta_sfx_preset: CtaSfxPreset;
  subtitle_aktif: boolean;
  subtitle_margin_bawah: number;
  subtitle_ukuran_font: number;
  subtitle_maks_kata_baris: number;
  font_overlay: string;
  bgm_aktif: boolean;
  bgm_folder: string;
  bgm_volume: number;
  bgm_fade_in: number;
  bgm_fade_out: number;
  target_lufs: number;
  sfx_padat_interval: number;
  sfx_padat_skala_volume: number;
  volume_sfx_ketik: number;
  volume_sfx_ting: number;
  mode_bingkai: "crop" | "blur";
  hdr_ke_sdr: boolean;
  zoom_halus: boolean;
  skala_supersample_zoom: number;
  mode_slowmo: "duplikat" | "interpolasi" | "hold";
  jumlah_worker_render: number;
  cache_potongan: boolean;
  ambang_adegan: number;
  algoritma: string;
  gunakan_cache: boolean;
  workspace_proyek: string | null;
  folder_output: string | null;
  path_kata_kunci: string;
  akselerasi_hardware: "auto" | "videotoolbox" | "cpu";
  whisper_lokal: boolean;
  whisper_model: string;
  trim_hening_vo: boolean;
  vo_mastering: boolean;
  loudnorm_two_pass: boolean;
  hook_micro_cuts: boolean;
  hook_animasi_ketik: boolean;
  warna_konsisten: boolean;
  beat_sync_bgm: boolean;
  bgm_auto_energy_start: boolean;
  platform_target: PlatformTarget;
  retention_micro_cuts: boolean;
  retention_progress_bar: boolean;
  retention_proof_callout: boolean;
  anti_frozen_outro: boolean;
  pacing_speed_lift: number;
  subtitle_highlight_bukti: boolean;
  ritme_editing: RitmeEditing;
  sfx_aktif: boolean;
  subtitle_posisi: SubtitlePosisi;
  font_gaya: FontGaya;
  watermark_text: string;
  watermark_posisi: WatermarkPosisi;
  watermark_opasitas: number;
  render_quality_preset: RenderQualityPreset;
  output_naming_format: OutputNamingFormat;
  gaya_edit: EditStylePreset;
  profil_warna: ColorLookPreset;
  transisi_gaya: TransisiGaya;
  motion_preset?: MotionPresetId;
  efek_vignette: boolean;
  promo_badge_text: string;
  variasi_anti_duplikat: boolean;
  anti_duplikat_seed?: string;
  reroll_seed?: string;
  /** Indeks variasi berikutnya (2 = varian kedua); state UI/versi. */
  variasi_indeks?: number;
  lintas_video_batch?: boolean;
  prior_slot_signatures?: Array<{
    slot_idx: number;
    video_id: number;
    sumber_mulai: number;
    arah_zoom?: "in" | "out";
    /** Tanda variasi G17 dari slot rencana versi sebelumnya. */
    peran?: string | null;
    mulai_timeline?: number | null;
    adegan_id?: string | null;
    footage_id?: string | null;
    video_file?: string | null;
    jendela_mulai?: number | null;
    jendela_selesai?: number | null;
  }>;
  auto_trim_edge_blur: boolean;
  seamless_loop: boolean;
  efek_layout_bukti: EfekLayoutBukti;
  efek_spotlight_bukti: boolean;
  custom_preset_id?: string;
  ffmpeg_threads?: number;
  storytelling_mode?: boolean;
  prosody_sync?: boolean;
  j_l_cut_aktif?: boolean;
  diegetic_audio_aktif?: boolean;
  diegetic_audio_volume?: number;
  bgm_dynamic_envelope?: boolean;
  director_critique_aktif?: boolean;
  temporal_video_ai?: boolean;
  bisukan_audio_footage?: boolean;
  /** Gelombang 16: perencana baru satu-satunya; selalu 'baru',
   * nilai 'lama' dari klien/proyek lama dinormalisasi. */
  mesin_perencana?: "lama" | "baru";
}

export interface InfoProyek {
  folder: string;
  nama: string;
  nama_produk: string | null;
  kategori_produk: string | null;
  daftar_bukti: string[];
  hook_text: string | null;
  cta_text: string | null;
  cta_alasan?: string | null;
  bahasa: string | null;
  pengaturan: Record<string, any>;
  sumber_config: string | null;
  preset: string | null;
  hook_varian: string[];
  strategi_hook?: StrategiHook | null;
  strategi_cta?: StrategiCta | null;
  media_roles?: Record<string, MediaRole>;
  larang_pakai_ulang_ketat?: boolean;
  pairing_policy?: PairingPolicy;
  social_caption?: string | null;
  hashtags?: string[] | null;
  angle?: string | null;
  comment_starters?: string[] | null;
  gagaswara_blueprint?: GagaswaraScriptBlueprint | null;
}

export type PairingPolicy = "share_pool" | "strict_unique";
export type FootageMode = "single_per_video" | "multi_demo_detail";
export type MediaRole = "detail" | "demo" | "umum" | "hybrid";
export type AssetBucket = "vo" | "detail" | "demo" | "umum" | "bgm";
export type AssetStatus = "available" | "reserved" | "consumed";

export interface VideoSumber {
  id: number;
  file: string;
  path: string;
  durasi: number;
  role?: MediaRole;
}

export interface SubjectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BlueprintIntent {
  aksi_bukti: string[];
  objek_fokus: string[];
  shot_grammar:
    | "macro_closeup"
    | "hand_interaction"
    | "body_fit"
    | "wide_context"
    | "dynamic_action"
    | "neutral";
  wajib_visual_jelas: boolean;
}

/** Gelombang 13: kata kunci visual-audio ringkas per slot (kamus bersama). */
export interface KataKunciSlotRingkas {
  id: string;
  kategori: string;
  kelompok: string;
  label: string;
  kekuatan: "keras" | "lunak";
  prioritas: number;
  teks_cocok: string;
  /** Alias bentuk klien lokal. */
  teks: string;
  detik_jangkar: number | null;
  sumber: "vo" | "panduan";
  diperkuat_panduan?: boolean;
  dinamis?: "merek" | "warna" | null;
  merek?: string | null;
  warna?: string | null;
  kunci_segmen?: string | null;
  masalah?: boolean;
  label_bukti: string[];
  label_pendukung: string[];
  visual_wajib: string;
  saran_shot: string;
}
export type StatusBuktiKataKunciSlot = "terbukti" | "pendukung" | "belum_ada";

export interface PeakVisualEvent {
  event_id: number;
  apex_start: number;
  apex_end: number;
  pre_roll_start: number;
  is_action_peak: boolean;
  event_label: string;
  content_category: "detail_produk" | "demo_pemakaian" | "masalah" | "hasil" | "kemasan" | "broll";
  shot_type: "close-up" | "medium" | "wide" | "action";
  human_presence: "none" | "hands_or_fingers_only" | "half_body" | "full_body";
  subject_box?: SubjectBox;
  fit_roles: string[];
  visual_tags: string[];
  usable: boolean;
  quality_score: number;
  unusable_reason?: string | null;
  apex_peak_t?: number;
  emotion_mood?: EmotionMood | string;
  facial_expression?: string;
  lighting_mood?: string;
  camera_motion?: string;
  motion_direction?: MotionDirection;
  has_talking_head?: boolean;
  has_embedded_text?: boolean;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  is_packaging_hero?: boolean;
  brand_focus_box?: SubjectBox | null;
  /** Gelombang 8: keadaan produk eksplisit dari vision (7 golongan pengenalan). */
  keadaan_produk?: string | null;
  keadaan_produk_keyakinan?: number | null;
  /** Teks merek persis yang terbaca (bukan tebakan dari brief). */
  merek_terbaca?: string | null;
  warna_dominan_produk?: string | null;
  varian_label?: string | null;
  polarity?: "problem" | "process" | "payoff" | "neutral";
  visible_actions?: string[];
  visible_objects?: string[];
  anti_match_tags?: string[];
  affiliate_pillar?: AffiliateStoryPillar;
  is_scroll_stopper?: boolean;
  scroll_stop_score?: number;
  scroll_stop_reason?: string;
  visible_parts?: string[];
  is_unboxing_reveal?: boolean;
  is_packing_hero?: boolean;
  is_product_in_use?: boolean;
  has_color_variants?: boolean;
  activity_phase?: "entry_approach" | "active_process" | "climax_peak" | "exit_winddown" | "unknown";
  unboxing_stage?: "sealed_package" | "opening_process" | "product_reveal" | "full_unboxing_sequence" | "none";
  macro_detail_quality?: number;
  has_product_visible?: boolean;
  has_meaningful_activity?: boolean;
  empty_moment_type?: "empty_background" | "empty_transition" | "camera_setup_walk" | "idle_waiting" | "blur_black_blocked" | "none";
  scene_class?: "HOOK" | "PRODUK_SOLUSI" | "DETAIL" | "CTA" | "BUANG";
  secondary_classes?: Array<"HOOK" | "PRODUK_SOLUSI" | "DETAIL" | "CTA">;
  discard_reason?: string | null;
  product_visibility?: "clear" | "partial" | "none";
  brand_visibility?: "clear" | "partial" | "none";
  variant_cue?: {
    has_color_variants?: boolean;
    has_size_cue?: boolean;
    visible_colors?: string[];
  };
  source_sha256?: string;
  confidence?: number;
  /** Gelombang 12: detik kemasan utuh bermerek pertama jelas terlihat/
   * dipegang (sebelum mulai dibuka), dari vision; null bila tidak ada.
   * Unitisasi melahirkan jendela awal terbungkus dari momen ini agar
   * apex membuka/detail event panjang tidak menelannya. */
  kemasan_utuh_mulai?: number | null;
  kemasan_utuh_akhir?: number | null;
  kategori_produk?: string | null;
  /** Gelombang 13: label bukti visual eksplisit vision (id kamus kata kunci). */
  label_bukti_visual?: string[];
}

export interface KandidatAlternatif {
  video_id: number;
  video_file: string;
  video_path: string;
  sumber_mulai: number;
  sumber_durasi: number;
  faktor_slowmo?: number;
  frame_tengah?: number;
  jenis_bidikan?: string;
  isi_utama?: string;
  kategori_bukti?: string[];
  skor?: Record<string, number>;
  alasan: string;
  asal?: string;
  focus_x?: number;
  focus_y?: number;
  kecemerlangan?: number;
  kategori_media?: MediaRole;
  dipakai_skrip_lain?: string | null;
  skor_bukti_klaim?: number;
  status_bukti?: "kuat" | "cukup" | "perlu_cek";
  apex_terdeteksi?: boolean;
  event_label?: string;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  is_packaging_hero?: boolean;
  brand_focus_box?: SubjectBox | null;
  /** Gelombang 8: keadaan produk eksplisit dari vision (7 golongan pengenalan). */
  keadaan_produk?: string | null;
  keadaan_produk_keyakinan?: number | null;
  /** Teks merek persis yang terbaca (bukan tebakan dari brief). */
  merek_terbaca?: string | null;
  warna_dominan_produk?: string | null;
  varian_label?: string | null;
  affiliate_pillar?: AffiliateStoryPillar;
  visual_hold_group_id?: string | null;
  hold_with_prev?: boolean;
  sentence_complete?: boolean;
  has_product_visible?: boolean | null;
  scene_class?: "HOOK" | "PRODUK_SOLUSI" | "DETAIL" | "CTA" | "BUANG";
  source_sha256?: string;
  syarat_keras_lolos?: boolean;
  skor_keselarasan_total?: number;
  /** Gelombang 11: status pengenalan alternatif agar mutasi pasca-beam/QC
   * tidak menurunkan tingkat kontrak slot pengenalan_utama. */
  pengenalan_lolos?: boolean | null;
  pengenalan_skor?: number | null;
  pengenalan_peran?: string | null;
  rangkaian_lengkap?: boolean;
  merek_status?: string | null;
  merek_disebut?: string | null;
  slot_pengenalan_produk?: boolean;
  /** Gelombang 12: bukti + tier reveal alternatif (guard tier-aware). */
  pengenalan_tier?: number;
  unboxing_stage?: string | null;
  is_unboxing_reveal?: boolean;
  is_product_in_use?: boolean;
  visible_objects?: string[];
  visible_parts?: string[];
  visible_actions?: string[];
  visual_tags?: string[];
  fit_roles?: string[];
  kategori_produk?: string | null;
  jendela_awal_terbungkus?: boolean;
  awal_terbungkus?: number;
  /** Gelombang 13: label bukti + status bukti kata kunci alternatif. */
  label_bukti_visual?: string[];
  kata_kunci_id?: string | null;
  kata_kunci_kekuatan?: "keras" | "lunak" | null;
  kata_kunci_status?: StatusBuktiKataKunciSlot | null;
  kata_kunci_tingkat?: number;
  kata_kunci_skor?: number;
  kata_kunci_alasan?: string | null;
  kata_kunci_saran?: string | null;
}

export interface SlotOverlay {
  hook_text: string | null;
  cta_text: string | null;
  subtitle: string | null;
}

export interface SlotRencana {
  indeks: number;
  mulai: number;
  akhir: number;
  durasi: number;
  teks_asli: string | null;
  teks_terjemahan: string;
  padat: boolean;
  kepadatan_kata: number | null;
  kata: WordTiming[];
  video_id: number;
  video_file: string;
  video_path: string;
  sumber_mulai: number;
  sumber_durasi: number;
  faktor_slowmo: number;
  arah_zoom: "in" | "out";
  kekuatan_zoom: number;
  level: number;
  unit: number;
  bin: number;
  frame_tengah: number | null;
  jenis_bidikan: string | null;
  isi_utama: string | null;
  kategori_bukti_klip: string[];
  skor: Record<string, number>;
  alasan: string;
  peran_alur: string | null;
  metode_peran: string | null;
  segmen_nama?: string | null;
  segmen_indeks?: number | null;
  arahan_visual?: string | null;
  overlay_segmen?: string | null;
  fase_pacing?: FasePacing | null;
  label_bukti: string[];
  kandidat_alternatif: KandidatAlternatif[];
  overlay: SlotOverlay;
  terkunci: boolean;
  pakai_ulang_slot?: boolean;
  focus_x?: number;
  focus_y?: number;
  kecemerlangan?: number;
  variasi_ulang?: "normal" | "zoom_ketat" | "speed_115" | "subklip_geser" | "punch_in_detail";
  kategori_media?: MediaRole;
  skor_bukti_klaim?: number;
  status_bukti?: "kuat" | "cukup" | "perlu_cek";
  catatan_bukti?: string;
  apex_terdeteksi?: boolean;
  event_label?: string;
  roi_box?: SubjectBox;
  emotion_tone?: EmotionMood | string;
  energy_score?: number;
  vocal_stress_time?: number | null;
  vocal_stress_word?: string | null;
  dramatic_pause_after?: boolean;
  pace_feel?: "cepat" | "normal" | "lambat_reflektif";
  visual_metaphor?: string | null;
  narrative_genre?: NarrativeGenre;
  contrast_role?: VisualContrastRole;
  transition_in?: TransitionHint;
  j_cut_lead_sec?: number;
  l_cut_tail_sec?: number;
  visual_lead_sec?: number;
  diegetic_audio_aktif?: boolean;
  diegetic_gain?: number;
  apex_sync_offset_ms?: number | null;
  luma_avg?: number;
  warmth_score?: number;
  motion_direction?: MotionDirection;
  manual_zoom?: number;
  manual_pan_x?: number;
  manual_pan_y?: number;
  camera_motion?: CameraMotionType;
  motion_speed?: number;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  is_packaging_hero?: boolean;
  brand_focus_box?: SubjectBox | null;
  /** Gelombang 8: keadaan produk eksplisit dari vision (7 golongan pengenalan). */
  keadaan_produk?: string | null;
  keadaan_produk_keyakinan?: number | null;
  /** Teks merek persis yang terbaca (bukan tebakan dari brief). */
  merek_terbaca?: string | null;
  warna_dominan_produk?: string | null;
  varian_label?: string | null;
  affiliate_pillar?: AffiliateStoryPillar;
  visual_hold_group_id?: string | null;
  hold_with_prev?: boolean;
  sentence_complete?: boolean;
  apex_start?: number;
  visual_contract?: VisualRequirementContract;
  anchor_type?: FourAnchorType;
  anchor_status?: "valid" | "perlu_perbaikan" | "fleksibel";
  unmatched_visual_gap?: boolean;
  gap_hint?: string | null;
  apex_end?: number;
  apex_peak_t?: number;
  color_continuity_luma_delta?: number;
  color_continuity_warmth_delta?: number;
  speed_ramp_aktif?: boolean;
  has_product_visible?: boolean | null;
  unusable_fallback?: boolean;
  stt_confidence_high?: boolean;
  required_shot_type?: "wide" | "medium" | "close-up" | "action";
  required_unboxing_stage?: "none" | "sealed_package" | "opening_process" | "product_reveal" | "full_unboxing_sequence";
  must_show_product?: boolean;
  target_duration_sec?: number | null;
  audio_note?: string | null;
  footage_kurang?: boolean;
  missing_reason?: string | null;
  suggested_shot_to_record?: string | null;
  scene_id?: string | null;
  scene_class?: "HOOK" | "PRODUK_SOLUSI" | "DETAIL" | "CTA" | "BUANG";
  source_sha256?: string;
  verifier_verdict?: "COCOK" | "RAGU" | "SALAH";
  verifier_score?: number;
  verifier_reason?: string | null;
  availability_status?: "tersedia" | "footage_kurang";
  /** Struktur asli tahap 4 di samping pilar kanonis (affiliate_pillar). */
  segmen_subtype?: string | null;
  struktur_asli?: {
    nama_segmen: string | null;
    subtype: string | null;
    nama_struktur: string | null;
  };
  /** Skor keselarasan terpisah per komponen + alasan pilihan (audit). */
  skor_keselarasan?: SlotAlignmentAudit;
  syarat_keras?: SlotAlignmentAudit["syarat_keras"];
  brief_klausa?: { ringkasan?: string; wajibTerlihat?: string[] } | null;
  repick_hasil?: string | null;
  alasan_potong?: string | null;
  breath_before_sec?: number | null;
  qc_verifier_status?: string;
  qc_verifier_skor?: number | null;
  qc_verifier_alasan?: string;
  /** Gelombang 8: metadata slot pengenalan produk (storyboard/QC). */
  slot_pengenalan_produk?: boolean;
  merek_disebut?: string | null;
  merek_status?: "cocok" | "beda" | "tidak_terbaca" | "tidak_disebut" | string | null;
  pengenalan_lolos?: boolean | null;
  pengenalan_skor?: number | null;
  pengenalan_alasan?: string | null;
  pengenalan_fallback?: boolean;
  /** Gelombang 10: peran reveal + QC anti-ulang/reveal awal. */
  pengenalan_peran?: string | null;
  pengenalan_tingkat?: string | null;
  reveal_qc_flag?: string | null;
  adegan_berulang_dengan?: number[];
  rangkaian_lengkap?: boolean;
  /** Gelombang 12: bukti + tier reveal slot (guard mutasi/QC). */
  pengenalan_tier?: number;
  unboxing_stage?: string | null;
  is_unboxing_reveal?: boolean;
  is_product_in_use?: boolean;
  visible_objects?: string[];
  visible_parts?: string[];
  visible_actions?: string[];
  visual_tags?: string[];
  fit_roles?: string[];
  kategori_produk?: string | null;
  jendela_awal_terbungkus?: boolean;
  awal_terbungkus?: number;
  jangkar_kata?: string | null;
  jangkar_merek?: string | null;
  jangkar_tercapai?: boolean;
  /** Gelombang 13: kata kunci slot + bukti visual terpilih. */
  kata_kunci?: KataKunciSlotRingkas[];
  kata_kunci_utama?: KataKunciSlotRingkas | null;
  kata_kunci_jangkar_detik?: number | null;
  kata_kunci_flag?: string | null;
  kata_kunci_id?: string | null;
  kata_kunci_kekuatan?: "keras" | "lunak" | null;
  kata_kunci_status?: StatusBuktiKataKunciSlot | null;
  kata_kunci_tingkat?: number;
  kata_kunci_skor?: number;
  kata_kunci_alasan?: string | null;
  kata_kunci_saran?: string | null;
  /** Alias bentuk klien lokal. */
  kata_kunci_saran_shot?: string | null;
  label_bukti_visual?: string[];
  /** Gelombang 14: jendela mesin baru terkunci (tidak diperpanjang QC). */
  jendela_terkunci?: boolean;
  mesin_perencana?: "lama" | "baru";
  perencana_baru?: Record<string, any>;
}

export interface OverlayInfo {
  hook_aktif: boolean;
  hook_text: string;
  hook_sumber: string;
  hook_kata_penekanan: string[];
  hook_warna_tekanan: "kuning" | "merah";
  hook_mulai: number;
  hook_akhir: number;
  hook_ketik_timings: number[];
  hook_animasi_mode?: "instant_pop" | "ketik_cepat" | "statis";
  hook_gaya_teks?: "box_kontras" | "outline";
  hook_posisi?: HookPosisi;
  hook_pos_x?: number;
  hook_pos_y?: number;
  hook_scale?: number;
  strategi_hook?: StrategiHook;
  cta_aktif: boolean;
  cta_text: string;
  cta_sumber: string;
  cta_jenis: CtaJenis;
  cta_posisi_kiri: boolean;
  cta_posisi?: CtaPosisi;
  cta_pos_x?: number;
  cta_pos_y?: number;
  cta_scale?: number;
  cta_mulai: number;
  cta_akhir: number;
  cta_alasan_aktif?: boolean;
  cta_alasan_text?: string;
  cta_instruksi_text?: string;
  strategi_cta?: StrategiCta;
  cta_gaya_visual?: CtaGayaVisual;
  cta_warna_tema?: CtaWarnaTema;
  cta_ikon?: CtaIkon;
  cta_animasi?: CtaAnimasi;
  cta_sfx_preset?: CtaSfxPreset;
  cta_tap_timing?: number;
  outro_detik: number;
  durasi_video_total: number;
  subtitle_aktif: boolean;
  bgm_file?: string | null;
  bgm_start_offset?: number;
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
  narrative_genre?: NarrativeGenre;
  bgm_structure?: BgmStructureSummary | null;
  story_risers?: number[];
  overlay_truncation_warnings?: string[];
}

export interface Rencana {
  versi_skema: number;
  /** Gelombang 12: versi logika pemilihan klip pembuat rencana ini.
   * Tidak ada/lebih tua dari kini -> render_only wajib replanning. */
  versi_logika_pemilihan?: number;
  proyek: string;
  dibuat_pada: string;
  algoritma: string;
  audio: string;
  durasi_audio: number;
  produk: {
    nama_produk: string | null;
    kategori_produk: string | null;
    daftar_bukti: string[];
    hook_text: string | null;
    cta_text: string | null;
    cta_alasan?: string | null;
    preset: string | null;
    hook_varian: string[];
    strategi_hook?: StrategiHook | null;
    strategi_cta?: StrategiCta | null;
    social_caption?: string | null;
    hashtags?: string[] | null;
    angle?: string | null;
    comment_starters?: string[] | null;
  };
  pengaturan: Record<string, any>;
  ringkasan: Record<string, any>;
  video_sumber: VideoSumber[];
  slot: SlotRencana[];
  overlay?: OverlayInfo;
  struktur_sumber?: "gagaswara" | "manual";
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
  hook_audit?: {
    skor: number;
    status: "kuat" | "cukup" | "lemah";
    catatan: string[];
    strategi: StrategiHook;
  };
  retensi_audit?: {
    skor: number;
    status: "sangat_tinggi" | "tinggi" | "cukup" | "rendah";
    rata_durasi_cut: number;
    maks_durasi_cut: number;
    catatan: string[];
  };
  cta_audit?: {
    skor: number;
    status: "kuat" | "cukup" | "lemah";
    alasan_terdeteksi: boolean;
    instruksi_jelas: boolean;
    selaras_platform: boolean;
    catatan: string[];
  };
  bukti_audit?: {
    skor: number;
    status: "kuat" | "cukup" | "lemah";
    jumlah_klaim_kuat: number;
    jumlah_perlu_cek: number;
    catatan: string[];
  };
  qc_audit?: {
    skor: number;
    status: "siap_tayang" | "layak_dengan_catatan" | "perlu_perbaikan";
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
      tingkat: "info" | "peringatan" | "kritis";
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
    status: "valid" | "peringatan" | "butuh_penyesuaian";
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
    /** G18: segmen meja/latar terang kosong terukur dari piksel output. */
    blank_segments?: Array<{ start: number; end: number; duration: number }>;
    avg_sharpness?: number;
    min_frame_luma?: number;
    demo_terpakai: number;
    detail_terpakai: number;
    kalimat_terjaga: boolean;
    no_product_slots?: number[];
    unusable_fallback_slots?: number[];
    mid_word_cut_slots?: number[];
    edge_defect_slots?: number[];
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

export interface InfoVideo {
  lebar: number;
  tinggi: number;
  fps?: number;
  color_transfer: string;
  color_primaries: string;
  color_space: string;
  color_range: string;
  pix_fmt: string;
  bit_depth: number;
  is_hdr: boolean;
}

export interface LoudnessInfo {
  integrated_lufs: number | null;
  lra_lu: number | null;
  true_peak_dbfs: number | null;
  threshold?: number | null;
  target_offset?: number | null;
}

export interface VisualUnitAnalysis {
  unit: number;
  video: number;
  a: number;
  b: number;
  durasi: number;
  gerak: number;
  kecemerlangan: number;
  kontras_ketajaman: number;
  focus_x: number;
  focus_y: number;
  jenis_bidikan: string;
  gerak_awal?: number;
  peak_motion_offset?: number;
  peak_sharpness_offset?: number;
  sharpness_center?: number;
  shake_ratio?: number;
  is_unusable?: boolean;
  tags_visual?: string[];
  visual_summary?: string;
  content_category?: string;
  visual_tags?: string[];
  fit_roles?: string[];
  vision_score?: number;
  is_action_peak?: boolean;
  apex_start?: number;
  visual_contract?: VisualRequirementContract;
  anchor_type?: FourAnchorType;
  anchor_status?: "valid" | "perlu_perbaikan" | "fleksibel";
  unmatched_visual_gap?: boolean;
  gap_hint?: string | null;
  apex_end?: number;
  pre_roll_start?: number;
  roi_box?: SubjectBox;
  event_label?: string;
  motion_envelope_score?: number;
  visual_dhash?: string;
  apex_peak_t?: number;
  emotion_mood?: EmotionMood | string;
  facial_expression?: string;
  lighting_mood?: string;
  camera_motion?: string;
  motion_direction?: MotionDirection;
  has_talking_head?: boolean;
  has_embedded_text?: boolean;
  luma_avg?: number;
  warmth_score?: number;
  sharpness_stability?: number;
  take_cluster_id?: string;
  has_clean_diegetic_audio?: boolean;
  diegetic_audio_rms?: number;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  is_packaging_hero?: boolean;
  brand_focus_box?: SubjectBox | null;
  /** Gelombang 8: keadaan produk eksplisit dari vision (7 golongan pengenalan). */
  keadaan_produk?: string | null;
  keadaan_produk_keyakinan?: number | null;
  /** Teks merek persis yang terbaca (bukan tebakan dari brief). */
  merek_terbaca?: string | null;
  warna_dominan_produk?: string | null;
  varian_label?: string | null;
  polarity?: "problem" | "process" | "payoff" | "neutral";
  visible_actions?: string[];
  visible_objects?: string[];
  anti_match_tags?: string[];
  affiliate_pillar?: AffiliateStoryPillar;
  is_scroll_stopper?: boolean;
  scroll_stop_score?: number;
  scroll_stop_reason?: string;
  visible_parts?: string[];
  is_unboxing_reveal?: boolean;
  is_packing_hero?: boolean;
  is_product_in_use?: boolean;
  has_color_variants?: boolean;
  activity_phase?: "entry_approach" | "active_process" | "climax_peak" | "exit_winddown" | "unknown";
  unboxing_stage?: "sealed_package" | "opening_process" | "product_reveal" | "full_unboxing_sequence" | "none";
  macro_detail_quality?: number;
  freeze_ratio?: number;
  edge_density?: number;
  clipped_exposure_ratio?: number;
  sharpness_p75?: number;
  has_product_visible?: boolean;
  has_meaningful_activity?: boolean;
  empty_moment_type?: "empty_background" | "empty_transition" | "camera_setup_walk" | "idle_waiting" | "blur_black_blocked" | "none";
  unusable_reason?: string;
  human_presence?: "none" | "hands_or_fingers_only" | "half_body" | "full_body";
  scene_class?: "HOOK" | "PRODUK_SOLUSI" | "DETAIL" | "CTA" | "BUANG";
  discard_reason?: string | null;
  source_sha256?: string;
  /** Gelombang 12: kategori produk proyek untuk kemasan khas kategori. */
  kategori_produk?: string | null;
  /** Gelombang 12: unit jendela awal terbungkus hasil unitisasi event
   * panjang (momen kemasan utuh di awal event membuka/detail). */
  jendela_awal_terbungkus?: boolean;
  awal_terbungkus?: number;
  kemasan_utuh_mulai?: number | null;
  kemasan_utuh_akhir?: number | null;
  // Gelombang 6: struktur adegan (segmentasi shot + kurva aktivitas).
  scene_forbidden?: boolean;
  scene_forbidden_reasons?: string[];
  evidence_score?: number;
  peak_inside_window?: boolean;
  tail_ratio?: number;
  scene_peak_sec?: number | null;
  scene_trimmed_end?: number;
  /** G18: awal jendela sesudah potong kosong/terlarang di depan. */
  scene_trimmed_start?: number;
  /** Gelombang 13: label bukti visual eksplisit vision unit. */
  label_bukti_visual?: string[];
}

export interface FrameVisualMetric {
  t: number;
  luma: number;
  motion: number;
  sharpness: number;
  centerSharpness: number;
  outerSharpness: number;
  laplacianSharpness?: number;
  edgeDensity?: number;
  clippedFrac?: number;
  shake: number;
  staticFraction?: number;
  fx: number;
  fy: number;
  fxDelta?: number;
  fyDelta?: number;
  warmth?: number;
  roiMinX?: number;
  roiMinY?: number;
  roiMaxX?: number;
  roiMaxY?: number;
  dhash?: string;
}

export interface FfmpegCapabilities {
  hasVideoToolbox: boolean;
  hasNvenc?: boolean;
  hasVaapi?: boolean;
  hasZscale: boolean;
  hasTonemap: boolean;
  hasColorspace: boolean;
  hasLibrsvg: boolean;
  hasAfftdn: boolean;
  hasSignalstats: boolean;
}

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
  /** Gelombang 12: metadata intro/pengenalan footage agar allocator
   * tidak buta intro (ditulis pipeline sesudah vision, diteruskan ke
   * allocator; footage berintro tidak yatim diam-diam). */
  keadaan_produk?: string | null;
  unboxing_stage?: string | null;
  is_unboxing_reveal?: boolean;
  is_packaging_hero?: boolean;
  is_product_in_use?: boolean;
  content_category?: string | null;
  visible_text_ocr?: string[];
  brand_visibility_score?: number;
  merek_terbaca?: string | null;
  visible_objects?: string[];
  visible_parts?: string[];
  visible_actions?: string[];
  visual_tags?: string[];
  fit_roles?: string[];
  scene_class?: string | null;
  kategori_produk?: string | null;
  event_label?: string | null;
  visual_events?: Array<Record<string, unknown>>;
  is_product_intro_shot?: boolean;
}

export interface ProjectLedger {
  campaign_id: string;
  entries: LedgerEntry[];
}

export type VideoUnitStatus =
  | "menunggu_bahan"
  | "siap_proses"
  | "draft_timeline"
  | "perlu_perhatian"
  | "siap_ekspor"
  | "selesai"
  | "perlu_ekspor_ulang";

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

export interface VideoUnitMeta {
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
    | "balanced_demo_detail"
    | "single_shot"
    | "shared_master_slice"
    | "demo_punch_in_fallback";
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
  strategi_hook?: StrategiHook;
  strategi_cta?: StrategiCta;
  gaya_edit?: EditStylePreset;
  variant_of?: string | null;
  is_variant?: boolean;
  hook_text_override?: string | null;
  anti_duplikat_seed?: string | null;
}

export interface VideoUnitSummary extends VideoUnitMeta {
  campaign_id: string;
  proyek_key: string;
  status: VideoUnitStatus;
  has_vo: boolean;
  has_detail: boolean;
  has_demo: boolean;
  has_rencana: boolean;
  has_output: boolean;
  is_consumed: boolean;
  vo_durasi: number | null;
  footage_durasi_total: number;
  peringatan: string[];
  slot_count: number;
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
  source_origin?: "gagaswara_affiliate" | "gagaswara_creator" | "manual";
}

export interface CampaignConfig {
  id: string;
  title: string;
  nama_produk: string;
  preset: string;
  platform_target: PlatformTarget;
  mode_bingkai: "crop" | "blur";
  hook_text_default: string;
  hook_warna_tekanan: "kuning" | "merah";
  cta_text_default: string;
  cta_jenis: CtaJenis;
  cta_alasan_default?: string;
  variasi_strategi_cta?: boolean;
  cta_gaya_visual?: CtaGayaVisual;
  cta_posisi?: CtaPosisi;
  cta_warna_tema?: CtaWarnaTema;
  cta_ikon?: CtaIkon;
  cta_animasi?: CtaAnimasi;
  cta_sfx_preset?: CtaSfxPreset;
  subtitle_aktif: boolean;
  larang_pakai_ulang_ketat: boolean;
  pairing_policy?: PairingPolicy;
  variasi_strategi_hook?: boolean;
  hook_gaya_teks?: "box_kontras" | "outline";
  hook_animasi_mode?: "instant_pop" | "ketik_cepat" | "statis";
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
  smart_classifier_hints?: SmartClassifierHints;
  product_id?: string;
  project_id?: string;
  project_name?: string;
  wave_id?: string;
  wave_number?: number;
  wave_code?: string;
  gagaswara_project_id?: string;
  source_origin?: "gagaswara_affiliate" | "gagaswara_creator" | "manual";
  order: number;
  archived?: boolean;
  created_at: string;
  updated_at: string;
}

export interface SmartClassifierHints {
  folder_tokens?: Record<string, AssetBucket>;
  prefix_tokens?: Record<string, AssetBucket>;
  sha256_overrides?: Record<string, AssetBucket>;
}

export type SmartMediaKind = "audio" | "video" | "script" | "unsupported";
export type SmartBucketTarget = AssetBucket | "script" | "ignore";

export type ForcedFootageBucket = "detail" | "demo" | "umum" | "hybrid";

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
  source_mode: "local_scan" | "upload";
  source_label: string;
  status: "scanning" | "ready" | "committing" | "committed" | "failed";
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

export interface BrandKitSettings {
  enabled: boolean;
  auto_apply_new_campaign: boolean;
  platform_target: PlatformTarget;
  mode_bingkai: "crop" | "blur";
  gaya_edit: EditStylePreset;
  profil_warna: ColorLookPreset;
  transisi_gaya: TransisiGaya;
  motion_preset?: MotionPresetId;
  efek_vignette: boolean;
  hook_gaya_teks: "box_kontras" | "outline";
  hook_warna_tekanan: "kuning" | "merah";
  hook_animasi_mode: "instant_pop" | "ketik_cepat" | "statis";
  cta_text_default: string;
  cta_gaya_visual: CtaGayaVisual;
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

export interface ProjectTemplate {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  settings: Partial<CampaignConfig>;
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

export type QueueMode = "full_auto" | "auto_draft" | "render_only" | "reroll_auto";
export type QueueJobStatus = "queued" | "running" | "completed" | "failed" | "skipped";

export interface QueueJob {
  id: string;
  campaign_id: string;
  campaign_title: string;
  video_id: string;
  video_title: string;
  proyek_key: string;
  mode: QueueMode;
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
  quality_override?: RenderQualityPreset | null;
  /** Gelombang 14: mesin perencana pilihan saat enqueue (default lama). */
  mesin_perencana?: "lama" | "baru";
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
  status: "idle" | "running" | "paused";
  pause_after_current: boolean;
  anti_sleep: boolean;
  active_job_id: string | null;
  jobs: QueueJob[];
  updated_at: string;
}

export interface CustomEditPreset {
  id: string;
  name: string;
  deskripsi?: string;
  created_at: string;
  updated_at: string;
  settings: Partial<CampaignConfig> & {
    ritme_editing?: RitmeEditing;
    profil_warna?: ColorLookPreset;
    transisi_gaya?: TransisiGaya;
    motion_preset?: MotionPresetId;
    efek_vignette?: boolean;
    efek_layout_bukti?: EfekLayoutBukti;
    efek_spotlight_bukti?: boolean;
    seamless_loop?: boolean;
    auto_trim_edge_blur?: boolean;
    subtitle_highlight_bukti?: boolean;
    hook_gaya_teks?: "box_kontras" | "outline";
    hook_animasi_mode?: "instant_pop" | "ketik_cepat" | "statis";
    hook_warna_tekanan?: "kuning" | "merah";
    subtitle_ukuran?: SubtitleUkuranPreset;
    subtitle_posisi?: SubtitlePosisi;
    font_gaya?: FontGaya;
    cta_gaya_visual?: CtaGayaVisual;
    cta_warna_tema?: CtaWarnaTema;
    cta_animasi?: CtaAnimasi;
    cta_sfx_preset?: CtaSfxPreset;
    progress_bar_aktif?: boolean;
    proof_callout_aktif?: boolean;
    bgm_aktif?: boolean;
    bgm_volume?: number;
    sfx_aktif?: boolean;
    vo_mastering?: boolean;
    pacing_speed_lift?: number;
  };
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
  platform: Exclude<PlatformTarget, "universal">;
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

export type ClipcutSourceOrigin = "gagaswara_affiliate" | "gagaswara_creator" | "manual";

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
  bucket: "detail" | "demo" | "umum";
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
