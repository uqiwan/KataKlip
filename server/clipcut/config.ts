import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ColorLookPreset,
  CtaAnimasi,
  CtaGayaVisual,
  CtaSfxPreset,
  CtaWarnaTema,
  CustomEditPreset,
  EditStylePreset,
  FontGaya,
  FootageMode,
  KonfigurasiData,
  RenderQualityPreset,
  RitmeEditing,
  SubtitleUkuranPreset,
  TransisiGaya,
} from "./types.ts";

export const FOLDER_UTAMA = process.cwd();
export const CLIPCUT_ASSETS_DIR = (process.env.CLIPCUT_ASSETS_DIR || "").trim()
  ? path.resolve((process.env.CLIPCUT_ASSETS_DIR || "").trim())
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "assets");
export const FOLDER_MEDIA_DEFAULT = path.join(os.homedir(), "Documents", "AffiliateMedia");
export const FOLDER_WORKSPACE_FALLBACK = path.join(FOLDER_UTAMA, "clipcut_workspace");
export const FOLDER_OUTPUT_FALLBACK = path.join(FOLDER_UTAMA, "clipcut_output");
export const FOLDER_SFX_DEFAULT = fs.existsSync(CLIPCUT_ASSETS_DIR)
  ? CLIPCUT_ASSETS_DIR
  : path.join(FOLDER_MEDIA_DEFAULT, "media", "SFX");
export const FOLDER_BGM_DEFAULT = path.join(FOLDER_MEDIA_DEFAULT, "media", "BGM");

export const EKSTENSI_AUDIO = new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"]);
export const EKSTENSI_VIDEO = new Set([".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"]);
export const EKSTENSI_VIDEO_MASUK = new Set([
  ".mp4",
  ".mov",
  ".mkv",
  ".avi",
  ".webm",
  ".m4v",
  ".3gp",
  ".3g2",
  ".ts",
  ".mts",
  ".m2ts",
  ".flv",
  ".wmv",
  ".mpeg",
  ".mpg",
  ".ogv",
  ".vob",
]);
export const EKSTENSI_SKRIP = new Set([".txt", ".srt", ".md", ".vtt"]);

export const VERSI_SKEMA_RENCANA = 2;

function folderDapatDitulis(dirPath: string): boolean {
  try {
    if (!dirPath || !fs.existsSync(dirPath)) return false;
    const st = fs.statSync(dirPath);
    if (!st.isDirectory()) return false;
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolusiWorkspaceDefault(): string {
  const envWs = (process.env.EDITOR_WORKSPACE || "").trim();
  if (envWs) return path.resolve(envWs);
  const affiliateWs = path.join(FOLDER_MEDIA_DEFAULT, "02 Workspace Proyek");
  if (folderDapatDitulis(affiliateWs)) return affiliateWs;
  fs.mkdirSync(FOLDER_WORKSPACE_FALLBACK, { recursive: true });
  return FOLDER_WORKSPACE_FALLBACK;
}

export function resolusiOutputDefault(): string {
  const envOut = (process.env.EDITOR_OUTPUT_DIR || "").trim();
  if (envOut) return path.resolve(envOut);
  const affiliateOut = path.join(FOLDER_MEDIA_DEFAULT, "03 Siap Upload");
  if (folderDapatDitulis(affiliateOut)) return affiliateOut;
  fs.mkdirSync(FOLDER_OUTPUT_FALLBACK, { recursive: true });
  return FOLDER_OUTPUT_FALLBACK;
}

export const PRESET_KATEGORI_PRODUK: Record<
  string,
  { kategori_produk: string; daftar_bukti: string[] }
> = {
  umum: {
    kategori_produk: "Umum",
    daftar_bukti: ["tampilan_keseluruhan", "detail_produk", "bahan", "ajakan_pembelian", "brand_kemasan"],
  },
  fashion: {
    kategori_produk: "Fashion & Pakaian",
    daftar_bukti: [
      "tampilan_keseluruhan",
      "dikenakan_model",
      "bahan",
      "jahitan",
      "ukuran",
      "lebar_pinggang",
      "brand_kemasan",
    ],
  },
  skincare: {
    kategori_produk: "Skincare & Kecantikan",
    daftar_bukti: [
      "brand_kemasan",
      "detail_produk",
      "bahan",
      "dikenakan_model",
      "tampilan_keseluruhan",
      "ajakan_pembelian",
    ],
  },
  elektronik: {
    kategori_produk: "Elektronik & Gadget",
    daftar_bukti: [
      "tampilan_keseluruhan",
      "detail_produk",
      "brand_kemasan",
      "dikenakan_model",
      "ajakan_pembelian",
    ],
  },
  rumah_tangga: {
    kategori_produk: "Rumah Tangga",
    daftar_bukti: [
      "tampilan_keseluruhan",
      "detail_produk",
      "bahan",
      "ukuran",
      "brand_kemasan",
      "ajakan_pembelian",
    ],
  },
};

export const BOBOT_FASE_PACING: Record<"opening" | "body" | "closing", Record<string, number>> = {
  opening: {
    daya_tarik: 0.34,
    gerakan: 0.28,
    kejelasan: 0.18,
    narasi: 0.1,
    bukti: 0.06,
    informasi: 0.04,
    penalti_ulang: 0.45,
  },
  body: {
    bukti: 0.28,
    kejelasan: 0.24,
    narasi: 0.18,
    daya_tarik: 0.14,
    informasi: 0.1,
    gerakan: 0.06,
    penalti_ulang: 0.45,
  },
  closing: {
    kejelasan: 0.34,
    bukti: 0.26,
    daya_tarik: 0.2,
    narasi: 0.1,
    informasi: 0.06,
    gerakan: 0.04,
    penalti_ulang: 0.45,
  },
};

export const BOBOT_KRITERIA_PERAN: Record<string, Record<string, number>> = {
  Hook: BOBOT_FASE_PACING.opening,
  Masalah: {
    narasi: 0.26,
    kejelasan: 0.2,
    daya_tarik: 0.18,
    gerakan: 0.14,
    informasi: 0.12,
    bukti: 0.1,
    penalti_ulang: 0.45,
  },
  Solusi: BOBOT_FASE_PACING.body,
  Bukti: BOBOT_FASE_PACING.body,
  Keinginan: {
    daya_tarik: 0.24,
    kejelasan: 0.22,
    narasi: 0.2,
    bukti: 0.16,
    gerakan: 0.1,
    informasi: 0.08,
    penalti_ulang: 0.45,
  },
  CTA: BOBOT_FASE_PACING.closing,
};

/**
 * Memori yang benar-benar tersedia untuk pekerjaan baru, dalam GiB
 * (pembagi 1024^3, sama dengan gerbang lama berbasis os.freemem()).
 *
 * Di macOS os.freemem() hanya menghitung halaman "free" murni, padahal
 * halaman inactive + speculative dapat dipakai ulang seketika oleh proses
 * baru. Akibatnya gerbang konkurensi lama hampir selalu menganggap Mac
 * kehabisan memori dan membatasi worker ke 1. Di darwin nilai ini dihitung
 * dari `vm_stat`: (Pages free + Pages inactive + Pages speculative) x
 * ukuran halaman. Hasil di-cache 30 detik agar gerbang yang dipanggil
 * berulang tidak men-spawn vm_stat terus-menerus.
 *
 * Helper tinggal di config.ts (modul tingkat rendah) dan diekspor ulang
 * dari ffmpeg.ts; menaruhnya di ffmpeg.ts lalu mengimpornya dari sini akan
 * membuat siklus impor config <-> ffmpeg.
 *
 * Kill-switch: KATAKLIP_MEM_GATE_LAMA=1 memakai os.freemem() mentah
 * persis seperti perilaku lama. Platform non-darwin dan kegagalan vm_stat
 * juga jatuh ke os.freemem().
 */
export function parseVmStatMemoriGb(teks: string, pageSize?: number): number {
  const dariHeader = /page size of (\d+) bytes/i.exec(String(teks || ""));
  const ukuranHalaman =
    pageSize && Number.isFinite(pageSize) && pageSize > 0
      ? pageSize
      : dariHeader
        ? Number(dariHeader[1])
        : 0;
  if (!ukuranHalaman) return 0;
  let totalHalaman = 0;
  let ketemu = false;
  for (const label of ["Pages free", "Pages inactive", "Pages speculative"]) {
    const m = new RegExp(`${label}:\\s*([0-9]+)\\.?`).exec(String(teks || ""));
    if (m) {
      ketemu = true;
      totalHalaman += Number(m[1]);
    }
  }
  if (!ketemu || totalHalaman <= 0) return 0;
  return (totalHalaman * ukuranHalaman) / (1024 * 1024 * 1024);
}

let cacheMemoriTersedia: { padaMs: number; gb: number } | null = null;

/** Kosongkan cache memoriTersediaGb (untuk test / setelah perubahan env). */
export function clearMemoriTersediaCache(): void {
  cacheMemoriTersedia = null;
}

export function memoriTersediaGb(
  env: Record<string, string | undefined> = process.env
): number {
  const bebasMentahGb = os.freemem() / (1024 * 1024 * 1024);
  if (String(env.KATAKLIP_MEM_GATE_LAMA || "").trim() === "1") {
    return bebasMentahGb;
  }
  if (process.platform !== "darwin") return bebasMentahGb;
  const sekarang = Date.now();
  if (cacheMemoriTersedia && sekarang - cacheMemoriTersedia.padaMs < 30_000) {
    return cacheMemoriTersedia.gb;
  }
  let gb = 0;
  try {
    const teks = execFileSync("vm_stat", [], {
      encoding: "utf8",
      timeout: 2000,
      maxBuffer: 256 * 1024,
    });
    gb = parseVmStatMemoriGb(teks);
  } catch {
    gb = 0;
  }
  if (!Number.isFinite(gb) || gb <= 0) {
    // vm_stat gagal/tidak terbaca: perilaku lama, tanpa meng-cache kegagalan
    // lama-lama agar percobaan berikutnya bisa berhasil.
    return bebasMentahGb;
  }
  const totalGb = os.totalmem() / (1024 * 1024 * 1024);
  if (totalGb > 0) gb = Math.min(gb, totalGb);
  // Halaman free adalah subset dari hitungan vm_stat; jangan pernah
  // melaporkan lebih kecil dari freemem mentah.
  gb = Math.max(gb, bebasMentahGb);
  cacheMemoriTersedia = { padaMs: sekarang, gb };
  return gb;
}

export function buatKonfigurasiDefault(overrides?: Record<string, any> | null): KonfigurasiData {
  const bgmFolder = fs.existsSync(FOLDER_BGM_DEFAULT)
    ? FOLDER_BGM_DEFAULT
    : path.join(FOLDER_UTAMA, "bgm");

  const cfg: KonfigurasiData = {
    lebar: 720,
    tinggi: 1280,
    fps: 30,
    durasi_normal: 2.2,
    durasi_maks: 2.8,
    durasi_padat: 2.5,
    ambang_padat: 3.0,
    durasi_min: 1.5,
    rentang_slot_min: 1.2,
    rentang_slot_maks: 2.8,
    durasi_hook_min: 1.0,
    durasi_hook_maks: 3.0,
    jeda_klausa_min: 0.22,
    bahasa: "id",
    terjemahkan: true,
    // 0.3 (bukan 0.9): sfx pembuka tidak boleh masking voice over.
    volume_sfx_awal: 0.3,
    volume_sfx_transisi: 0.5,
    sfx_maju: 0.08,
    zoom_maks: 0.12,
    zoom_hook: 0.18,
    step_sampel: 0.5,
    margin_transisi: 0.5,
    batas_adegan_panjang: 5.0,
    slowmo_maks: 1.12, // G19: slow-mo tak-terlihat; slot pendek dipecah, bukan diperlambat jauh
    bobot_produk: 0.45,
    bobot_kualitas: 0.25,
    bobot_narasi: 0.3,
    penalti_rata: 0.15,
    ambang_produk_rel: 0.6,
    ambang_penalti_embedding: 0.85,
    penalti_closeup_berturut: 0.25,
    penalti_bidikan_berturut: 0.35,
    penalti_hook_closeup_lambat: 0.22,
    ambang_gerak_hook_min: 0.4,
    penalti_hook_statis: 0.35,
    bonus_hook_atraktif: 0.12,
    ambang_bukti_terpenuhi: 0.42,
    jumlah_kandidat_alternatif: 5,
    hook_text_aktif: true,
    hook_text_durasi_maks: 3.0,
    hook_text_kata_maks: 8,
    hook_warna_tekanan: "kuning",
    hook_ketik_durasi: 0.55,
    hook_ketik_interval_sfx: 0.055,
    hook_animasi_mode: "instant_pop",
    hook_gaya_teks: "box_kontras",
    hook_visual_pop: true,
    hook_speed_boost: 1.12,
    strategi_hook: "auto",
    cta_aktif: true,
    cta_durasi_min: 2.5,
    cta_text_default: "Cek produknya di tautan sekarang!",
    cta_ikon_y_bawah: Math.round(1280 * 0.77),
    strategi_cta: "auto",
    cta_alasan_aktif: true,
    cta_alasan_default: "",
    cta_jenis: "produk",
    cta_gaya_visual: "floating_pill",
    cta_posisi: "auto",
    cta_warna_tema: "neutral_contrast",
    cta_ikon: "auto",
    cta_animasi: "shimmer_pop",
    cta_sfx_preset: "whoosh_click",
    subtitle_aktif: false,
    subtitle_margin_bawah: 430,
    subtitle_ukuran_font: 58,
    subtitle_maks_kata_baris: 4,
    font_overlay: "",
    bgm_aktif: true,
    bgm_folder: bgmFolder,
    bgm_volume: 0.22,
    bgm_fade_in: 0.15,
    bgm_fade_out: 1.2,
    target_lufs: -14.0,
    sfx_padat_interval: 2,
    sfx_padat_skala_volume: 0.55,
    volume_sfx_ketik: 0.24,
    volume_sfx_ting: 0.36,
    mode_bingkai: "crop",
    hdr_ke_sdr: true,
    zoom_halus: true,
    skala_supersample_zoom: 1.25,
    mode_slowmo: "duplikat",
    jumlah_worker_render:
      memoriTersediaGb() < 2.2 || (os.cpus()?.length || 1) <= 2
        ? 1
        : Math.min(3, Math.max(1, Math.floor((os.cpus()?.length || 2) / 2))),
    cache_potongan: true,
    ambang_adegan: 27.0,
    algoritma: "baru",
    gunakan_cache: true,
    workspace_proyek: null,
    folder_output: null,
    path_kata_kunci: fs.existsSync(path.join(CLIPCUT_ASSETS_DIR, "kata_kunci.json"))
      ? path.join(CLIPCUT_ASSETS_DIR, "kata_kunci.json")
      : path.join(FOLDER_UTAMA, "kata_kunci.json"),
    akselerasi_hardware: "auto",
    whisper_lokal: false,
    whisper_model: "small",
    trim_hening_vo: false,
    vo_mastering: true,
    loudnorm_two_pass: true,
    hook_micro_cuts: false,
    hook_animasi_ketik: true,
    warna_konsisten: true,
    beat_sync_bgm: true,
    bgm_auto_energy_start: true,
    platform_target: "universal",
    retention_micro_cuts: false,
    retention_progress_bar: true,
    retention_proof_callout: true,
    anti_frozen_outro: true,
    pacing_speed_lift: 1.05,
    subtitle_highlight_bukti: true,
    ritme_editing: "standar",
    sfx_aktif: true,
    subtitle_posisi: "standar",
    font_gaya: "tebal_modern",
    watermark_text: "",
    watermark_posisi: "kanan_atas",
    watermark_opasitas: 0.45,
    render_quality_preset: "cepat_720p",
    output_naming_format: "product_title",
    gaya_edit: "custom",
    profil_warna: "natural_crisp",
    transisi_gaya: "none",
    motion_preset: "dynamic",
    efek_vignette: false,
    promo_badge_text: "",
    variasi_anti_duplikat: false,
    anti_duplikat_seed: "",
    auto_trim_edge_blur: true,
    seamless_loop: false,
    efek_layout_bukti: "normal",
    efek_spotlight_bukti: false,
    custom_preset_id: "",
    ffmpeg_threads: 0,
    storytelling_mode: true,
    prosody_sync: true,
    j_l_cut_aktif: true,
    diegetic_audio_aktif: true,
    diegetic_audio_volume: 0.18,
    bgm_dynamic_envelope: true,
    director_critique_aktif: true,
    temporal_video_ai: true,
    // Gelombang 16: perencana baru satu-satunya; field dipertahankan
    // sebagai catatan rencana, selalu "baru".
    mesin_perencana: "baru",
  };

  if (overrides) {
    terapkanOverride(cfg, overrides);
  }
  return cfg;
}

export function ukuranFontDariPreset(preset?: SubtitleUkuranPreset | number | null): number {
  if (typeof preset === "number" && Number.isFinite(preset)) {
    return Math.max(36, Math.min(80, Math.round(preset)));
  }
  if (preset === "kecil") return 46;
  if (preset === "besar") return 68;
  return 58;
}

export function terapkanPresetRitme(cfg: KonfigurasiData, ritme?: RitmeEditing | string | null): void {
  const mode = String(ritme || cfg.ritme_editing || "standar").toLowerCase();
  if (mode === "santai") {
    cfg.ritme_editing = "santai";
    cfg.durasi_normal = 3.2;
    cfg.durasi_maks = 4.5;
    cfg.durasi_padat = 3.4;
    cfg.rentang_slot_min = 1.8;
    cfg.rentang_slot_maks = 5.4;
    cfg.batas_adegan_panjang = 6.0;
    cfg.retention_micro_cuts = false;
  } else if (mode === "cepat") {
    cfg.ritme_editing = "cepat";
    cfg.durasi_normal = 1.85;
    cfg.durasi_maks = 2.8;
    cfg.durasi_padat = 2.1;
    cfg.rentang_slot_min = 1.0;
    cfg.rentang_slot_maks = 3.4;
    cfg.batas_adegan_panjang = 3.8;
    cfg.retention_micro_cuts = false;
  } else {
    cfg.ritme_editing = "standar";
    cfg.durasi_normal = 2.5;
    cfg.durasi_maks = 3.8;
    cfg.durasi_padat = 2.8;
    cfg.rentang_slot_min = 1.4;
    cfg.rentang_slot_maks = 4.6;
    cfg.batas_adegan_panjang = 5.0;
    cfg.retention_micro_cuts = false;
  }
}

export function terapkanPresetKualitas(
  cfg: KonfigurasiData,
  quality?: RenderQualityPreset | string | null
): void {
  const q = String(quality || cfg.render_quality_preset || "cepat_720p").toLowerCase();
  if (q === "cepat_720p") {
    cfg.render_quality_preset = "cepat_720p";
    cfg.lebar = 720;
    cfg.tinggi = 1280;
    cfg.cta_ikon_y_bawah = Math.round(1280 * 0.77);
  } else if (q === "tinggi_1080p") {
    cfg.render_quality_preset = "tinggi_1080p";
    cfg.lebar = 1080;
    cfg.tinggi = 1920;
    cfg.cta_ikon_y_bawah = 1480;
  } else {
    cfg.render_quality_preset = "standar_1080p";
    cfg.lebar = 1080;
    cfg.tinggi = 1920;
    cfg.cta_ikon_y_bawah = 1480;
  }
}

export function terapkanOverride(
  cfg: KonfigurasiData,
  overrides?: Record<string, any> | null
): string[] {
  if (!overrides) return [];
  const tidakDikenal: string[] = [];
  for (const [k, v] of Object.entries(overrides)) {
    const kn = k.toLowerCase();
    if (kn in cfg && v !== undefined && v !== null) {
      if (kn === "transisi_gaya") {
        const tv = String(v || "").toLowerCase();
        cfg.transisi_gaya =
          tv === "quick_fade" || tv === "soft_dissolve"
            ? "quick_fade"
            : tv === "whip_slide"
              ? "whip_slide"
              : tv === "micro_flash" || tv === "key_flash"
                ? "micro_flash"
                : "none";
      } else if (kn === "motion_preset") {
        const mv = String(v || "").toLowerCase();
        if (
          mv === "none" ||
          mv === "dynamic" ||
          mv === "smooth" ||
          mv === "cinematic" ||
          mv === "energetic" ||
          mv === "minimal"
        ) {
          cfg.motion_preset = mv;
        }
      } else if (kn === "mesin_perencana") {
        // Klien/proyek lama yang meminta "lama" dinormalisasi ke baru.
        cfg.mesin_perencana = "baru";
      } else if (kn === "retention_micro_cuts") {
        cfg.retention_micro_cuts = false;
      } else {
        (cfg as any)[kn] = v;
      }
    } else {
      tidakDikenal.push(k);
    }
  }
  return tidakDikenal;
}

export function snapWaktu(t: number, fps: number): number {
  return Math.round(t * fps) / fps;
}

export function snapWaktuAtas(t: number, fps: number): number {
  if (t <= 0) return 0;
  return Number((Math.ceil((t - 1e-6) * fps) / fps).toFixed(6));
}

export interface PresetGayaEditDef {
  id: Exclude<EditStylePreset, "custom">;
  nama: string;
  deskripsi: string;
  ritme_editing: RitmeEditing;
  pacing_speed_lift: number;
  zoom_maks: number;
  zoom_hook: number;
  profil_warna: ColorLookPreset;
  transisi_gaya: TransisiGaya;
  efek_vignette: boolean;
  hook_gaya_teks: "box_kontras" | "outline";
  hook_animasi_mode: "instant_pop" | "ketik_cepat" | "statis";
  hook_warna_tekanan: "kuning" | "merah";
  subtitle_ukuran: SubtitleUkuranPreset;
  font_gaya: FontGaya;
  cta_gaya_visual: CtaGayaVisual;
  cta_warna_tema: CtaWarnaTema;
  cta_animasi: CtaAnimasi;
  cta_sfx_preset: CtaSfxPreset;
  progress_bar_aktif: boolean;
  proof_callout_aktif: boolean;
  bgm_aktif: boolean;
  bgm_volume: number;
  sfx_aktif: boolean;
  vo_mastering: boolean;
}

export const PRESET_GAYA_EDIT: Record<Exclude<EditStylePreset, "custom">, PresetGayaEditDef> = {
  flash_promo: {
    id: "flash_promo",
    nama: "Flash Promo",
    deskripsi: "Cepat, warna kontras cerah, hard cut presisi & CTA agresif untuk hard-sell / diskon.",
    ritme_editing: "cepat",
    pacing_speed_lift: 1.1,
    zoom_maks: 0.14,
    zoom_hook: 0.2,
    profil_warna: "vivid_promo",
    transisi_gaya: "none",
    efek_vignette: true,
    hook_gaya_teks: "box_kontras",
    hook_animasi_mode: "instant_pop",
    hook_warna_tekanan: "kuning",
    subtitle_ukuran: "besar",
    font_gaya: "tebal_modern",
    cta_gaya_visual: "floating_pill",
    cta_warna_tema: "coral_amber",
    cta_animasi: "shimmer_pop",
    cta_sfx_preset: "promo_sparkle",
    progress_bar_aktif: true,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.24,
    sfx_aktif: true,
    vo_mastering: true,
  },
  review_jujur: {
    id: "review_jujur",
    nama: "Review Jujur",
    deskripsi: "Ritme natural, nuansa hangat bersahabat, hard cut rapi & kartu CTA elegan.",
    ritme_editing: "standar",
    pacing_speed_lift: 1.03,
    zoom_maks: 0.1,
    zoom_hook: 0.16,
    profil_warna: "warm_cozy",
    transisi_gaya: "none",
    efek_vignette: false,
    hook_gaya_teks: "box_kontras",
    hook_animasi_mode: "instant_pop",
    hook_warna_tekanan: "kuning",
    subtitle_ukuran: "sedang",
    font_gaya: "rounded",
    cta_gaya_visual: "dual_card",
    cta_warna_tema: "neutral_contrast",
    cta_animasi: "tap_pulse",
    cta_sfx_preset: "whoosh_click",
    progress_bar_aktif: true,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.2,
    sfx_aktif: true,
    vo_mastering: true,
  },
  problem_solusi: {
    id: "problem_solusi",
    nama: "Problem → Solusi",
    deskripsi: "Hook ketik cepat aksen merah, hard cut fokus solusi & spotlight CTA terpercaya.",
    ritme_editing: "standar",
    pacing_speed_lift: 1.05,
    zoom_maks: 0.12,
    zoom_hook: 0.18,
    profil_warna: "natural_crisp",
    transisi_gaya: "none",
    efek_vignette: true,
    hook_gaya_teks: "box_kontras",
    hook_animasi_mode: "ketik_cepat",
    hook_warna_tekanan: "merah",
    subtitle_ukuran: "sedang",
    font_gaya: "tebal_modern",
    cta_gaya_visual: "center_spotlight",
    cta_warna_tema: "emerald_trust",
    cta_animasi: "slide_arrow",
    cta_sfx_preset: "whoosh_click",
    progress_bar_aktif: true,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.22,
    sfx_aktif: true,
    vo_mastering: true,
  },
  ugc_natural: {
    id: "ugc_natural",
    nama: "UGC Natural",
    deskripsi: "Organik seperti video kreator asli, hard cut bersih tanpa transisi mencolok.",
    ritme_editing: "standar",
    pacing_speed_lift: 1.0,
    zoom_maks: 0.08,
    zoom_hook: 0.12,
    profil_warna: "natural_crisp",
    transisi_gaya: "none",
    efek_vignette: false,
    hook_gaya_teks: "outline",
    hook_animasi_mode: "statis",
    hook_warna_tekanan: "kuning",
    subtitle_ukuran: "sedang",
    font_gaya: "rounded",
    cta_gaya_visual: "pill_minimal",
    cta_warna_tema: "dark_glass",
    cta_animasi: "statis",
    cta_sfx_preset: "ting_pop",
    progress_bar_aktif: false,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.16,
    sfx_aktif: true,
    vo_mastering: true,
  },
  estetik_premium: {
    id: "estetik_premium",
    nama: "Estetik Premium",
    deskripsi: "Potongan tenang antar kalimat, warna bersih terang & glass banner mewah.",
    ritme_editing: "santai",
    pacing_speed_lift: 1.0,
    zoom_maks: 0.09,
    zoom_hook: 0.14,
    profil_warna: "clean_bright",
    transisi_gaya: "none",
    efek_vignette: true,
    hook_gaya_teks: "outline",
    hook_animasi_mode: "instant_pop",
    hook_warna_tekanan: "kuning",
    subtitle_ukuran: "kecil",
    font_gaya: "minimalis",
    cta_gaya_visual: "glass_banner",
    cta_warna_tema: "dark_glass",
    cta_animasi: "halo_pulse",
    cta_sfx_preset: "ting_pop",
    progress_bar_aktif: false,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.22,
    sfx_aktif: true,
    vo_mastering: true,
  },
};

export function terapkanPresetGayaEdit(
  cfg: KonfigurasiData,
  gaya?: EditStylePreset | string | null
): void {
  const key = String(gaya || "").toLowerCase() as EditStylePreset;
  if (!key || key === "custom" || !(key in PRESET_GAYA_EDIT)) {
    if (key === "custom") cfg.gaya_edit = "custom";
    return;
  }
  const p = PRESET_GAYA_EDIT[key as Exclude<EditStylePreset, "custom">];
  cfg.gaya_edit = p.id;
  cfg.ritme_editing = p.ritme_editing;
  terapkanPresetRitme(cfg, p.ritme_editing);
  cfg.pacing_speed_lift = p.pacing_speed_lift;
  cfg.zoom_maks = p.zoom_maks;
  cfg.zoom_hook = p.zoom_hook;
  cfg.profil_warna = p.profil_warna;
  cfg.transisi_gaya = p.transisi_gaya;
  cfg.efek_vignette = p.efek_vignette;
  cfg.hook_gaya_teks = p.hook_gaya_teks;
  cfg.hook_animasi_mode = p.hook_animasi_mode;
  cfg.hook_warna_tekanan = p.hook_warna_tekanan;
  cfg.subtitle_ukuran_font = ukuranFontDariPreset(p.subtitle_ukuran);
  cfg.font_gaya = p.font_gaya;
  cfg.cta_gaya_visual = p.cta_gaya_visual;
  cfg.cta_warna_tema = p.cta_warna_tema;
  cfg.cta_animasi = p.cta_animasi;
  cfg.cta_sfx_preset = p.cta_sfx_preset;
  cfg.retention_progress_bar = p.progress_bar_aktif;
  cfg.retention_proof_callout = p.proof_callout_aktif;
  cfg.bgm_aktif = p.bgm_aktif;
  cfg.bgm_volume = p.bgm_volume;
  cfg.sfx_aktif = p.sfx_aktif;
  cfg.vo_mastering = p.vo_mastering;
}

export function terapkanCustomPresetGayaEdit(
  cfg: KonfigurasiData,
  customPreset?: CustomEditPreset | null
): void {
  if (!customPreset || !customPreset.settings) return;
  const s = customPreset.settings;
  cfg.custom_preset_id = customPreset.id;
  cfg.gaya_edit = "custom";
  if (s.ritme_editing) {
    cfg.ritme_editing = s.ritme_editing;
    terapkanPresetRitme(cfg, s.ritme_editing);
  }
  if (typeof s.pacing_speed_lift === "number") cfg.pacing_speed_lift = s.pacing_speed_lift;
  if (s.profil_warna) cfg.profil_warna = s.profil_warna;
  if (s.transisi_gaya) {
    const tv = String(s.transisi_gaya).toLowerCase();
    cfg.transisi_gaya =
      tv === "quick_fade" || tv === "soft_dissolve"
        ? "quick_fade"
        : tv === "whip_slide"
          ? "whip_slide"
          : tv === "micro_flash" || tv === "key_flash"
            ? "micro_flash"
            : "none";
  }
  if (s.motion_preset) cfg.motion_preset = s.motion_preset;
  if (typeof s.efek_vignette === "boolean") cfg.efek_vignette = s.efek_vignette;
  if (s.efek_layout_bukti) cfg.efek_layout_bukti = s.efek_layout_bukti;
  if (typeof s.efek_spotlight_bukti === "boolean") cfg.efek_spotlight_bukti = s.efek_spotlight_bukti;
  if (typeof s.seamless_loop === "boolean") cfg.seamless_loop = s.seamless_loop;
  if (typeof s.auto_trim_edge_blur === "boolean") cfg.auto_trim_edge_blur = s.auto_trim_edge_blur;
  if (typeof s.subtitle_highlight_bukti === "boolean") cfg.subtitle_highlight_bukti = s.subtitle_highlight_bukti;
  if (s.hook_gaya_teks) cfg.hook_gaya_teks = s.hook_gaya_teks;
  if (s.hook_animasi_mode) cfg.hook_animasi_mode = s.hook_animasi_mode;
  if (s.hook_warna_tekanan) cfg.hook_warna_tekanan = s.hook_warna_tekanan;
  if (s.subtitle_ukuran) cfg.subtitle_ukuran_font = ukuranFontDariPreset(s.subtitle_ukuran);
  if (s.subtitle_posisi) cfg.subtitle_posisi = s.subtitle_posisi;
  if (s.font_gaya) cfg.font_gaya = s.font_gaya;
  if (s.cta_gaya_visual) cfg.cta_gaya_visual = s.cta_gaya_visual;
  if (s.cta_warna_tema) cfg.cta_warna_tema = s.cta_warna_tema;
  if (s.cta_animasi) cfg.cta_animasi = s.cta_animasi;
  if (s.cta_sfx_preset) cfg.cta_sfx_preset = s.cta_sfx_preset;
  if (typeof s.progress_bar_aktif === "boolean") cfg.retention_progress_bar = s.progress_bar_aktif;
  if (typeof s.proof_callout_aktif === "boolean") cfg.retention_proof_callout = s.proof_callout_aktif;
  if (typeof s.bgm_aktif === "boolean") cfg.bgm_aktif = s.bgm_aktif;
  if (typeof s.bgm_volume === "number") cfg.bgm_volume = s.bgm_volume;
  if (typeof s.sfx_aktif === "boolean") cfg.sfx_aktif = s.sfx_aktif;
  if (typeof s.vo_mastering === "boolean") cfg.vo_mastering = s.vo_mastering;
}

export function rekomendasikanPresetGayaEdit(input: {
  preset?: string | null;
  voDurasi?: number | null;
  namaProduk?: string | null;
}): {
  preset_id: Exclude<EditStylePreset, "custom">;
  nama: string;
  alasan: string;
} {
  const kat = String(input.preset || "umum").trim().toLowerCase();
  const dur = typeof input.voDurasi === "number" && Number.isFinite(input.voDurasi) ? input.voDurasi : null;
  const produkLower = String(input.namaProduk || "").toLowerCase();

  let chosen: Exclude<EditStylePreset, "custom"> = "review_jujur";
  let alasan = "Cocok untuk review jujur dengan ritme seimbang dan CTA jelas.";

  if (dur !== null && dur > 0 && dur <= 16) {
    chosen = "flash_promo";
    alasan = `VO singkat (${dur.toFixed(1)}s) paling efektif memakai potongan cepat, hook kontras tinggi, dan CTA flash.`;
  } else if (kat === "skincare" || /serum|cream|toner|lip|parfum|hijab|gamis|dress|estetik/.test(produkLower)) {
    if (kat === "skincare" && dur !== null && dur >= 28) {
      chosen = "problem_solusi";
      alasan = "Skincare dengan durasi penjelas panjang optimal memakai alur Problem → Solusi agar bukti terlihat meyakinkan.";
    } else {
      chosen = "estetik_premium";
      alasan = "Kategori kecantikan/estetik menonjol dengan warna clean bright dan potongan hard cut bersih.";
    }
  } else if (kat === "elektronik" || kat === "rumah_tangga") {
    chosen = "problem_solusi";
    alasan = "Produk fungsional/gadget paling kuat memakai Problem → Solusi untuk menonjolkan fitur & bukti pemakaian.";
  } else if (kat === "fashion") {
    if (dur !== null && dur <= 22) {
      chosen = "flash_promo";
      alasan = "Fashion berdurasi ringkas cocok dengan ritme cepat dan warna vivid agar detail bahan langsung mencuri perhatian.";
    } else {
      chosen = "review_jujur";
      alasan = "Fashion dengan review bahan & fitting paling nyaman ditonton dengan tone hangat dan dual-card CTA.";
    }
  } else if (dur !== null && dur >= 32) {
    chosen = "ugc_natural";
    alasan = `VO panjang (${dur.toFixed(1)}s) terasa paling organik dan tidak melelahkan dengan gaya UGC Natural.`;
  }

  return {
    preset_id: chosen,
    nama: PRESET_GAYA_EDIT[chosen].nama,
    alasan,
  };
}

export function inferRecommendedFootageMode(
  categoryOrProduct?: string | null
): FootageMode {
  const text = String(categoryOrProduct || "").trim().toLowerCase();
  if (!text) return "multi_demo_detail";

  const multiHeavyPattern =
    /(?:^|[^a-z0-9])(fashion|pakaian|baju|celana|jeans|kemeja|kaos|hoodie|jaket|gamis|dress|rok|sepatu|sandal|tas|outfit|outer|blazer|setelan|rumah_tangga|rumah tangga|furnitur|furniture|kursi|meja|lemari|rak|sofa|kasur|sprei|karpet|kulkas|mesin cuci|vacuum|vacum|pel|mop|alat olahraga|treadmill|sepeda|stroller|tenda|koper)(?:$|[^a-z0-9])/;
  if (multiHeavyPattern.test(text)) {
    return "multi_demo_detail";
  }

  const singleHandheldPattern =
    /(?:^|[^a-z0-9])(buku|novel|komik|skincare|beauty|kecantikan|kosmetik|serum|toner|cream|moisturizer|sunscreen|lip|parfum|masker|sabun|power\s?bank|charger|kabel|adaptor|earphone|headset|tws|case|casing|aksesoris hp|mouse|keyboard|flashdisk|ssd|jam tangan|kacamata|tumbler|botol|suplemen|vitamin|makanan|minuman|snack|kopi|teh|kuliner|elektronik)(?:$|[^a-z0-9])/;
  if (singleHandheldPattern.test(text)) {
    return "single_per_video";
  }

  return "multi_demo_detail";
}


