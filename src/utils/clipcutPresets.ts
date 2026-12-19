/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ColorLookPreset,
  CtaAnimasi,
  CtaGaya,
  CtaSfxPreset,
  CtaWarnaTema,
  EditStylePreset,
  EfekLayoutBukti,
  FontGaya,
  HookAnimasi,
  HookGaya,
  HookWarna,
  MotionPresetId,
  PresetRecommendation,
  RitmeEditing,
  SubtitleUkuranPreset,
  TransisiGaya,
} from '../types/clipcut';
import { MOTION_PRESETS, type MotionPresetMeta } from '../../shared/clipcutCameraMotion';

export { MOTION_PRESETS, type MotionPresetMeta };

export interface EditStylePresetUiDef {
  id: Exclude<EditStylePreset, 'custom'>;
  nama: string;
  badge: string;
  deskripsi: string;
  ritme_editing: RitmeEditing;
  pacing_speed_lift: number;
  profil_warna: ColorLookPreset;
  transisi_gaya: TransisiGaya;
  efek_vignette: boolean;
  hook_gaya_teks: HookGaya;
  hook_animasi_mode: HookAnimasi;
  hook_warna_tekanan: HookWarna;
  subtitle_ukuran: SubtitleUkuranPreset;
  subtitle_ukuran_font: number;
  font_gaya: FontGaya;
  cta_gaya_visual: CtaGaya;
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

export const EDIT_STYLE_PRESETS: EditStylePresetUiDef[] = [
  {
    id: 'flash_promo',
    nama: 'Flash Promo',
    badge: 'Hard-Sell',
    deskripsi: 'Cepat, warna kontras cerah, hard cut presisi & CTA agresif.',
    ritme_editing: 'cepat',
    pacing_speed_lift: 1.1,
    profil_warna: 'vivid_promo',
    transisi_gaya: 'none',
    efek_vignette: true,
    hook_gaya_teks: 'box_kontras',
    hook_animasi_mode: 'instant_pop',
    hook_warna_tekanan: 'kuning',
    subtitle_ukuran: 'besar',
    subtitle_ukuran_font: 68,
    font_gaya: 'tebal_modern',
    cta_gaya_visual: 'floating_pill',
    cta_warna_tema: 'coral_amber',
    cta_animasi: 'shimmer_pop',
    cta_sfx_preset: 'promo_sparkle',
    progress_bar_aktif: true,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.24,
    sfx_aktif: true,
    vo_mastering: true,
  },
  {
    id: 'review_jujur',
    nama: 'Review Jujur',
    badge: 'Soft-Sell',
    deskripsi: 'Ritme natural, nuansa hangat, hard cut bersih & kartu CTA elegan.',
    ritme_editing: 'standar',
    pacing_speed_lift: 1.03,
    profil_warna: 'warm_cozy',
    transisi_gaya: 'none',
    efek_vignette: false,
    hook_gaya_teks: 'box_kontras',
    hook_animasi_mode: 'instant_pop',
    hook_warna_tekanan: 'kuning',
    subtitle_ukuran: 'sedang',
    subtitle_ukuran_font: 58,
    font_gaya: 'rounded',
    cta_gaya_visual: 'dual_card',
    cta_warna_tema: 'neutral_contrast',
    cta_animasi: 'tap_pulse',
    cta_sfx_preset: 'whoosh_click',
    progress_bar_aktif: true,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.2,
    sfx_aktif: true,
    vo_mastering: true,
  },
  {
    id: 'problem_solusi',
    nama: 'Problem → Solusi',
    badge: 'Edukatif',
    deskripsi: 'Hook ketik cepat merah, hard cut fokus solusi & spotlight CTA.',
    ritme_editing: 'standar',
    pacing_speed_lift: 1.05,
    profil_warna: 'natural_crisp',
    transisi_gaya: 'none',
    efek_vignette: true,
    hook_gaya_teks: 'box_kontras',
    hook_animasi_mode: 'ketik_cepat',
    hook_warna_tekanan: 'merah',
    subtitle_ukuran: 'sedang',
    subtitle_ukuran_font: 58,
    font_gaya: 'tebal_modern',
    cta_gaya_visual: 'center_spotlight',
    cta_warna_tema: 'emerald_trust',
    cta_animasi: 'slide_arrow',
    cta_sfx_preset: 'whoosh_click',
    progress_bar_aktif: true,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.22,
    sfx_aktif: true,
    vo_mastering: true,
  },
  {
    id: 'ugc_natural',
    nama: 'UGC Natural',
    badge: 'Organik',
    deskripsi: 'Seperti video kreator asli, hard cut langsung tanpa efek blur.',
    ritme_editing: 'standar',
    pacing_speed_lift: 1.0,
    profil_warna: 'natural_crisp',
    transisi_gaya: 'none',
    efek_vignette: false,
    hook_gaya_teks: 'outline',
    hook_animasi_mode: 'statis',
    hook_warna_tekanan: 'kuning',
    subtitle_ukuran: 'sedang',
    subtitle_ukuran_font: 54,
    font_gaya: 'rounded',
    cta_gaya_visual: 'pill_minimal',
    cta_warna_tema: 'dark_glass',
    cta_animasi: 'statis',
    cta_sfx_preset: 'ting_pop',
    progress_bar_aktif: false,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.16,
    sfx_aktif: true,
    vo_mastering: true,
  },
  {
    id: 'estetik_premium',
    nama: 'Estetik Premium',
    badge: 'Elegan',
    deskripsi: 'Potongan tenang berbasis kalimat, warna bersih terang & glass CTA.',
    ritme_editing: 'santai',
    pacing_speed_lift: 1.0,
    profil_warna: 'clean_bright',
    transisi_gaya: 'none',
    efek_vignette: true,
    hook_gaya_teks: 'outline',
    hook_animasi_mode: 'instant_pop',
    hook_warna_tekanan: 'kuning',
    subtitle_ukuran: 'kecil',
    subtitle_ukuran_font: 48,
    font_gaya: 'minimalis',
    cta_gaya_visual: 'glass_banner',
    cta_warna_tema: 'dark_glass',
    cta_animasi: 'halo_pulse',
    cta_sfx_preset: 'ting_pop',
    progress_bar_aktif: false,
    proof_callout_aktif: true,
    bgm_aktif: true,
    bgm_volume: 0.22,
    sfx_aktif: true,
    vo_mastering: true,
  },
];

export const COLOR_LOOK_OPTIONS: Array<{ value: ColorLookPreset; label: string; hint: string }> = [
  { value: 'natural_crisp', label: 'Natural Crisp', hint: 'Warna asli jernih & seimbang' },
  { value: 'clean_bright', label: 'Clean Bright', hint: 'Cerah bersih cocok untuk skincare/estetik' },
  { value: 'warm_cozy', label: 'Warm Cozy', hint: 'Hangat lembut cocok untuk review jujur' },
  { value: 'vivid_promo', label: 'Vivid Promo', hint: 'Tajam & kontras tinggi untuk hard-sell' },
];

export const TRANSISI_GAYA_OPTIONS: Array<{ value: TransisiGaya; label: string }> = [
  { value: 'none', label: 'Hard Cut Langsung (Bersih)' },
  { value: 'quick_fade', label: 'Fade Cepat (Halus 0.15s)' },
  { value: 'whip_slide', label: 'Whip Slide Ringan' },
  { value: 'micro_flash', label: 'Micro Flash (Energetic)' },
];

export const MOTION_PRESET_OPTIONS: Array<{
  value: MotionPresetId;
  label: string;
  badge: string;
  hint: string;
}> = MOTION_PRESETS.map((m) => ({
  value: m.id,
  label: m.nama,
  badge: m.badge,
  hint: m.deskripsi,
}));

export const EFEK_LAYOUT_BUKTI_OPTIONS: Array<{
  value: EfekLayoutBukti;
  label: string;
  hint: string;
}> = [
  { value: 'normal', label: 'Normal Penuh', hint: 'Satu klip penuh 9:16' },
  { value: 'pip_bukti', label: 'PiP Bukti (Inset)', hint: 'Tambahkan klip sudut atas saat Bukti' },
  {
    value: 'split_before_after',
    label: 'Split Before–After',
    hint: 'Layar terbagi atas-bawah saat Bukti',
  },
];

export function recommendEditStylePreset(input: {
  preset?: string | null;
  voDurasi?: number | null;
  namaProduk?: string | null;
}): PresetRecommendation {
  const kat = String(input.preset || 'umum').trim().toLowerCase();
  const dur =
    typeof input.voDurasi === 'number' && Number.isFinite(input.voDurasi) ? input.voDurasi : null;
  const produkLower = String(input.namaProduk || '').toLowerCase();

  let chosen: Exclude<EditStylePreset, 'custom'> = 'review_jujur';
  let alasan = 'Cocok untuk review jujur dengan ritme seimbang dan CTA jelas.';

  if (dur !== null && dur > 0 && dur <= 16) {
    chosen = 'flash_promo';
    alasan = `VO singkat (${dur.toFixed(1)}s) paling efektif memakai potongan cepat, hook kontras tinggi, dan CTA flash.`;
  } else if (
    kat === 'skincare' ||
    /serum|cream|toner|lip|parfum|hijab|gamis|dress|estetik/.test(produkLower)
  ) {
    if (kat === 'skincare' && dur !== null && dur >= 28) {
      chosen = 'problem_solusi';
      alasan =
        'Skincare dengan durasi penjelas panjang optimal memakai alur Problem → Solusi agar bukti terlihat meyakinkan.';
    } else {
      chosen = 'estetik_premium';
      alasan = 'Kategori kecantikan/estetik menonjol dengan warna clean bright dan potongan hard cut bersih.';
    }
  } else if (kat === 'elektronik' || kat === 'rumah' || kat === 'rumah_tangga') {
    chosen = 'problem_solusi';
    alasan =
      'Produk fungsional/gadget paling kuat memakai Problem → Solusi untuk menonjolkan fitur & bukti pemakaian.';
  } else if (kat === 'fashion') {
    if (dur !== null && dur <= 22) {
      chosen = 'flash_promo';
      alasan =
        'Fashion berdurasi ringkas cocok dengan ritme cepat dan warna vivid agar detail bahan langsung mencuri perhatian.';
    } else {
      chosen = 'review_jujur';
      alasan =
        'Fashion dengan review bahan & fitting paling nyaman ditonton dengan tone hangat dan dual-card CTA.';
    }
  } else if (dur !== null && dur >= 32) {
    chosen = 'ugc_natural';
    alasan = `VO panjang (${dur.toFixed(1)}s) terasa paling organik dan tidak melelahkan dengan gaya UGC Natural.`;
  }

  const def = EDIT_STYLE_PRESETS.find((p) => p.id === chosen) || EDIT_STYLE_PRESETS[0];
  return {
    preset_id: chosen,
    nama: def.nama,
    alasan,
  };
}
