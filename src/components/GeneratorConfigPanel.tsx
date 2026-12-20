/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Check,
  Lock,
  Sparkles,
  Sliders,
  Clock,
  User as UserIcon,
  MessageCircle,
  HeartHandshake,
  TrendingUp,
  BookOpen,
  GraduationCap,
  Smile,
  Compass,
  PackageCheck,
  Scale,
  Target,
  Flame,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
  ArrowRightLeft,
  ZoomIn,
  PackageOpen,
  ListOrdered,
  Sun,
  SplitSquareVertical,
  ShoppingBag,
  Eye,
  Bookmark,
  Tag,
  AlertCircle,
  Calendar,
  Users,
  UserMinus,
  Feather,
  Megaphone,
  Timer,
  Hash,
  LayoutGrid,
  Rocket,
  X,
  PlusCircle,
  Layers,
  Wand2,
  ArrowRight,
  Loader2,
  Search,
} from 'lucide-react';
import {
  GenerationConfig,
  ScriptDuration,
  DeliveryStyle,
  AudiencePersona,
  ProductBrief,
  HookType,
  DemoMethod,
  CtaType,
  SellingIntensity,
  PronounType,
  ScriptStructureId,
} from '../types';
import { CONTENT_ANGLES } from '../utils/constants';
import { SCRIPT_STRUCTURES, resolveScriptStructureId } from '../utils/scriptStructures';
import { DropdownSelect, DropdownOption } from './DropdownSelect';
import { GLOBAL_THEME_SURFACES } from '../utils/globalDesignTokens';
import {
  AdvancedConfigGroupTab,
  SCRIPT_DIRECTIVE_CHIPS,
  appendScriptInstruction,
} from '../utils/affiliateConfigHelpers';

interface GeneratorConfigPanelProps {
  config: GenerationConfig;
  onChange: (updatedConfig: GenerationConfig) => void;
  onGenerate: () => void;
  isGenerating: boolean;
  disabled?: boolean;
  productBrief: ProductBrief;
  hasApiKey: boolean;
  onRequireAuthOrKey: () => void;
}

/* ===================================================================== */
/* Preset Cepat Affiliator (1-Klik Setelan Optimal)                      */
/* ===================================================================== */
interface AffiliateQuickPreset {
  id: string;
  title: string;
  subtitle: string;
  patch: Partial<GenerationConfig>;
}

export const AFFILIATE_QUICK_PRESETS: AffiliateQuickPreset[] = [
  {
    id: 'aff-preset-review-fyp',
    title: 'Review',
    subtitle: '30 dtk · Natural',
    patch: {
      durationSeconds: 30,
      style: 'UGC review/demo',
      scriptStructure: 'three_reasons_proof',
      sellingIntensity: 'Balanced',
      hookType: 'Outcome-first',
      demoMethod: 'Close-up / macro',
      ctaType: 'Cek detail / pilihan variasi',
    },
  },
  {
    id: 'aff-preset-hardsell-promo',
    title: 'Promo',
    subtitle: '30 dtk · CTA tegas',
    patch: {
      durationSeconds: 30,
      style: 'Persuasif langsung tetapi etis',
      scriptStructure: 'pas_aida_compact',
      sellingIntensity: 'Direct',
      hookType: 'Bold claim berbukti',
      demoMethod: 'Before-after dengan bukti nyata',
      ctaType: 'Direct instruction (keranjang kiri bawah)',
    },
  },
  {
    id: 'aff-preset-storytelling',
    title: 'Storytelling',
    subtitle: '60 dtk · Soft sell',
    patch: {
      durationSeconds: 60,
      style: 'Storytelling/pengalaman',
      scriptStructure: 'before_after_bridge_demo',
      sellingIntensity: 'Soft',
      hookType: 'Pain-point callout',
      demoMethod: 'Day-in-the-life rutinitas',
      ctaType: 'Soft CTA (simpan video ini)',
    },
  },
  {
    id: 'aff-preset-komparasi',
    title: 'Komparasi',
    subtitle: '60 dtk · Hemat',
    patch: {
      durationSeconds: 60,
      style: 'Komparasi/value',
      scriptStructure: 'curiosity_product_reveal',
      sellingIntensity: 'Balanced',
      hookType: 'Question/information gap',
      demoMethod: 'Real-time / side-by-side',
      ctaType: 'Price / value CTA',
    },
  },
];

/* ===================================================================== */
/* 1. Definisi Gaya Narasi Lengkap                                       */
/* ===================================================================== */
export interface StyleMeta {
  value: DeliveryStyle;
  labelId: string;
  badge: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  colorBg: string;
  colorText: string;
  colorBorder: string;
  colorActiveBg: string;
}

export const STYLE_OPTIONS: StyleMeta[] = [
  {
    value: 'Natural conversational',
    labelId: 'Santai & Mengalir Alami',
    badge: 'Paling Disukai',
    desc: 'Ngobrol akrab seperti cerita ke teman dekat, tanpa kesan memaksa menjual.',
    icon: MessageCircle,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
  {
    value: 'Soft selling',
    labelId: 'Edukasi & Soft Selling Ramah',
    badge: 'Ramah Pembeli',
    desc: 'Fokus berbagi tips bermanfaat dan solusi masalah secara tulus.',
    icon: HeartHandshake,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
  {
    value: 'Persuasif langsung tetapi etis',
    labelId: 'Persuasif Langsung & Tegas',
    badge: 'Tinggi Konversi',
    desc: 'Langsung ke penawaran promo dan ajakan checkout yang meyakinkan.',
    icon: TrendingUp,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
  {
    value: 'Storytelling/pengalaman',
    labelId: 'Kisah Pribadi & Storytelling',
    badge: 'Sentuhan Emosi',
    desc: 'Bercerita masalah nyata yang pernah dialami hingga menemukan solusi produk.',
    icon: BookOpen,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
  {
    value: 'UGC review/demo',
    labelId: 'Review Jujur Kreator (UGC)',
    badge: 'Format Populer',
    desc: 'Gaya kreator unboxing paket dan mencoba produk apa adanya secara autentik.',
    icon: Sparkles,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
  {
    value: 'Edukatif/tutorial',
    labelId: 'Tutorial & Langkah Praktis',
    badge: 'Banyak Disimpan',
    desc: 'Menjelaskan cara pakai step-by-step yang mudah ditiru penonton.',
    icon: GraduationCap,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
  {
    value: 'Humor ringan/relatable',
    labelId: 'Humor Ringan & Keseharian',
    badge: 'Menghibur',
    desc: 'Menyelipkan komedi ringan atau situasi kocak seputar masalah produk.',
    icon: Smile,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
  {
    value: 'POV/rutinitas',
    labelId: 'POV Rutinitas Keseharian',
    badge: 'Gaya Hidup',
    desc: 'Sudut pandang kegiatan harian (anak kost, pekerja kantor, keluarga).',
    icon: Compass,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
  {
    value: 'Unboxing/first impression',
    labelId: 'Buka Paket & Kesan Pertama',
    badge: 'Visual Menarik',
    desc: 'Fokus pada sensasi unboxing, packing rapi, dan sentuhan material pertama.',
    icon: PackageCheck,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
  {
    value: 'Komparasi/value',
    labelId: 'Bandingkan Nilai & Hemat (Value)',
    badge: 'Bukti Hemat',
    desc: 'Menghitung hematnya belanja produk ini dibanding alternatif lain.',
    icon: Scale,
    colorBg: 'bg-blue-50 dark:bg-blue-950/50',
    colorText: 'text-blue-600 dark:text-blue-400',
    colorBorder: 'border-slate-200 dark:border-zinc-800',
    colorActiveBg: 'bg-blue-600 text-white',
  },
];

/* ===================================================================== */
/* 2. Target Durasi Video                                                */
/* ===================================================================== */
export const DURATION_DROPDOWN_OPTIONS: DropdownOption<ScriptDuration>[] = [
  {
    value: 15,
    label: '15 Detik',
    sublabel: '~30–40 kata · Hook super cepat untuk TikTok/Reels/Shorts',
    badge: 'Super Singkat',
    icon: Timer,
  },
  {
    value: 30,
    label: '30 Detik',
    sublabel: '~65–80 kata · Standar ideal TikTok, Reels & Shorts',
    badge: 'Paling Populer',
    icon: Clock,
  },
  {
    value: 60,
    label: '60 Detik',
    sublabel: '~130–160 kata · Pembahasan edukasi, manfaat & demo',
    badge: 'Lengkap',
    icon: Clock,
  },
  {
    value: 90,
    label: '90 Detik',
    sublabel: '~200–240 kata · Storytelling & pembuktian review autentik',
    badge: 'Cerita & Bukti',
    icon: Timer,
  },
  {
    value: 120,
    label: '120 Detik',
    sublabel: '~280–320 kata · Ulasan mendalam & tutorial langkah demi langkah',
    badge: 'Mendalam',
    icon: Clock,
  },
];

/* ===================================================================== */
/* 3. Jumlah Variasi Skrip                                               */
/* ===================================================================== */
export const SCRIPT_COUNT_DROPDOWN_OPTIONS: DropdownOption<number>[] = [
  {
    value: 1,
    label: '1 Variasi Skrip',
    sublabel: '1 konsep skrip fokus siap rekam & produksi cepat',
    icon: Hash,
  },
  {
    value: 5,
    label: '5 Variasi Skrip',
    sublabel: '5 konsep variatif dengan hook & sudut pandang berbeda',
    badge: 'Rekomendasi',
    icon: ListOrdered,
  },
  {
    value: 10,
    label: '10 Variasi Skrip',
    sublabel: '10 konsep variatif untuk stok video harian',
    badge: 'Stok Konten',
    icon: Hash,
  },
  {
    value: 20,
    label: '20 Variasi Skrip',
    sublabel: '20 konsep untuk kampanye affiliate berskala besar',
    icon: LayoutGrid,
  },
  {
    value: 30,
    label: '30 Variasi Skrip',
    sublabel: '30 konsep lengkap untuk kalender konten sebulan penuh',
    badge: 'Maksimal',
    icon: Rocket,
  },
];

/* ===================================================================== */
/* 4. Target Audiens / Persona                                           */
/* ===================================================================== */
export const PERSONA_DROPDOWN_OPTIONS: DropdownOption<string>[] = [
  {
    value: 'Auto',
    label: 'Otomatis Sesuai Produk',
    sublabel: 'AI menganalisis profil dan demografi pembeli paling ideal',
    badge: 'Rekomendasi AI',
    icon: Sparkles,
  },
  {
    value: 'Mahasiswa/anak kost',
    label: 'Mahasiswa & Anak Kost',
    sublabel: 'Bahasa santai, ramah anggaran, praktis, dan anti-ribet',
    icon: GraduationCap,
  },
  {
    value: 'Pekerja kantor/Gen-Z',
    label: 'Pekerja Kantor & Gen-Z',
    sublabel: 'Relatable dengan dunia kerja, tren viral, dan efisiensi waktu',
    icon: UserIcon,
  },
  {
    value: 'Orang tua/rumah tangga',
    label: 'Keluarga & Rumah Tangga',
    sublabel: 'Kebutuhan harian rumah tangga, keamanan, dan manfaat keluarga',
    icon: Users,
  },
  {
    value: 'Profesional',
    label: 'Profesional Bisnis',
    sublabel: 'Fakta akurat, kredibilitas tinggi, dan solusi produktivitas',
    icon: Target,
  },
  {
    value: 'Pengguna pemula',
    label: 'Pemula & Pengguna Baru',
    sublabel: 'Penjelasan ramah, panduan mudah, tanpa istilah teknis rumit',
    icon: Smile,
  },
  {
    value: 'Custom',
    label: '+ Kustom Mandiri',
    sublabel: 'Tuliskan target audiens spesifik Anda sendiri',
    icon: PlusCircle,
  },
];

const STRUCTURE_ICON_MAP: Record<
  ScriptStructureId,
  React.ComponentType<{ className?: string }>
> = {
  fashion_transformation_demo: Wand2,
  pas_aida_compact: Target,
  curiosity_product_reveal: HelpCircle,
  three_reasons_proof: ListOrdered,
  before_after_bridge_demo: SplitSquareVertical,
};

export const SCRIPT_STRUCTURE_DROPDOWN_OPTIONS: DropdownOption<ScriptStructureId>[] =
  SCRIPT_STRUCTURES.map((st) => ({
    value: st.id,
    label: st.name,
    sublabel: st.shortFlowSummary,
    badge: st.badge,
    icon: STRUCTURE_ICON_MAP[st.id],
  }));

export const INTENSITY_DROPDOWN_OPTIONS: DropdownOption<SellingIntensity>[] = [
  {
    value: 'Soft',
    label: 'Halus',
    sublabel: 'Fokus edukasi & rekomendasi tulus',
    badge: 'Edukasi',
    icon: Feather,
  },
  {
    value: 'Balanced',
    label: 'Seimbang',
    sublabel: 'Proporsional manfaat & ajakan beli',
    badge: 'Standar Ideal',
    icon: Scale,
  },
  {
    value: 'Direct',
    label: 'Tegas',
    sublabel: 'Tonjolkan promo & ajakan checkout',
    badge: 'Tinggi Konversi',
    icon: Megaphone,
  },
];

export const HOOK_DROPDOWN_OPTIONS: DropdownOption<HookType>[] = [
  {
    value: 'Auto',
    label: 'Otomatis (Paling Relevan)',
    sublabel: 'AI memilih hook pembuka 3 detik yang paling pas untuk produk',
    badge: 'Rekomendasi',
    icon: Sparkles,
  },
  {
    value: 'Bold claim berbukti',
    label: 'Klaim Berani & Berbukti',
    sublabel: 'Klaim hasil menonjol yang terbukti untuk menarik atensi instan',
    badge: 'Perhatian Tinggi',
    icon: Flame,
  },
  {
    value: 'Pain-point callout',
    label: 'Sorot Keluhan Audiens',
    sublabel: 'Menyentuh masalah dan keresahan utama yang dialami penonton',
    icon: Target,
  },
  {
    value: 'Outcome-first',
    label: 'Hasil Akhir di Awal Video',
    sublabel: 'Langsung memperlihatkan kondisi akhir sebelum menjelaskan produk',
    icon: CheckCircle2,
  },
  {
    value: 'Question/information gap',
    label: 'Pertanyaan Rasa Ingin Tahu',
    sublabel: 'Membuka dengan teka-teki yang memancing penonton bertahan sampai akhir',
    icon: HelpCircle,
  },
  {
    value: 'Myth-busting',
    label: 'Bongkar Mitos & Salah Kaprah',
    sublabel: 'Membongkar pemahaman keliru di pasar dan menawarkan solusi nyata',
    icon: Lightbulb,
  },
];

export const DEMO_DROPDOWN_OPTIONS: DropdownOption<DemoMethod>[] = [
  {
    value: 'Auto',
    label: 'Otomatis Sesuai Produk',
    sublabel: 'AI memilih teknik demonstrasi visual yang paling meyakinkan',
    badge: 'Rekomendasi',
    icon: Sparkles,
  },
  {
    value: 'Real-time / side-by-side',
    label: 'Perbandingan Berdampingan',
    sublabel: 'Visual komparasi langsung dua produk atau kondisi secara simultan',
    icon: ArrowRightLeft,
  },
  {
    value: 'Close-up / macro',
    label: 'Sorot Detail Jarak Dekat',
    sublabel: 'Sorot tekstur, jahitan, material, atau keaslian produk dari dekat',
    icon: ZoomIn,
  },
  {
    value: 'Unboxing & first touch',
    label: 'Buka Kotak & Sentuhan Pertama',
    sublabel: 'Momen membuka paket pesanan dan memperlihatkan kelengkapannya',
    icon: PackageOpen,
  },
  {
    value: 'Mini tutorial langkah demi langkah',
    label: 'Tutorial Langkah demi Langkah',
    sublabel: 'Cara pemakaian singkat yang mudah ditiru oleh penonton',
    icon: ListOrdered,
  },
  {
    value: 'Day-in-the-life rutinitas',
    label: 'Dipakai di Keseharian',
    sublabel: 'Memperlihatkan produk dalam aktivitas rutinitas sehari-hari',
    icon: Sun,
  },
  {
    value: 'Proof / test aman',
    label: 'Uji Bukti & Ketahanan Nyata',
    sublabel: 'Tes ketahanan, uji air, uji gesek, atau sertifikasi keamanan',
    icon: ShieldCheck,
  },
  {
    value: 'Before-after dengan bukti nyata',
    label: 'Perubahan Sebelum vs Sesudah',
    sublabel: 'Transisi nyata perbedaan sebelum dan setelah memakai produk',
    icon: SplitSquareVertical,
  },
];

export const CTA_DROPDOWN_OPTIONS: DropdownOption<CtaType>[] = [
  {
    value: 'Auto',
    label: 'Otomatis Sesuai Gaya Skrip',
    sublabel: 'AI menyesuaikan ajakan bertindak dengan intensitas dan gaya narasi',
    badge: 'Rekomendasi',
    icon: Sparkles,
  },
  {
    value: 'Direct instruction (keranjang kiri bawah)',
    label: 'Arahkan ke Keranjang Kiri Bawah',
    sublabel: 'Instruksi langsung menekan ikon keranjang di sudut kiri bawah layar untuk checkout',
    badge: 'Multi-Platform',
    icon: ShoppingBag,
  },
  {
    value: 'Cek detail / pilihan variasi',
    label: 'Ajak Cek Etalase & Pilihan Variasi',
    sublabel: 'Mendorong penonton mengecek varian warna, ukuran, atau etalase',
    icon: Eye,
  },
  {
    value: 'Soft CTA (simpan video ini)',
    label: 'Simpan & Bagikan Video',
    sublabel: 'Ajakan menyimpan video atau membagikannya ke teman yang membutuhkan',
    icon: Bookmark,
  },
  {
    value: 'Price / value CTA',
    label: 'Sorot Nilai Hemat & Promo',
    sublabel: 'Menekankan promo potongan harga atau hemat ongkir hari ini',
    icon: Tag,
  },
  {
    value: 'Scarcity (hanya jika stok valid)',
    label: 'Informasikan Stok Terbatas',
    sublabel: 'Menekankan sisa stok yang menipis secara etis dan faktual',
    icon: AlertCircle,
  },
  {
    value: 'Deadline (hanya jika batas waktu valid)',
    label: 'Informasikan Batas Waktu Promo',
    sublabel: 'Mengingatkan batas waktu flash sale atau voucher diskon',
    icon: Calendar,
  },
];

export const PRONOUN_DROPDOWN_OPTIONS: DropdownOption<PronounType>[] = [
  {
    value: 'aku/saya',
    label: 'Aku / Saya',
    sublabel: 'Gaya personal dan cerita akrab',
    badge: 'Personal',
    icon: UserIcon,
  },
  {
    value: 'kamu',
    label: 'Kamu / Kalian',
    sublabel: 'Menyapa penonton langsung',
    badge: 'Interaktif',
    icon: Users,
  },
  {
    value: 'netral',
    label: 'Netral',
    sublabel: 'Fokus produk tanpa kata ganti',
    badge: 'Objektif',
    icon: UserMinus,
  },
];

interface MinimalSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  id?: string;
  label?: string;
}

const MinimalSwitch: React.FC<MinimalSwitchProps> = ({
  checked,
  onChange,
  id,
  label,
}) => {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex items-center h-7 w-12 shrink-0 cursor-pointer rounded-full p-0.5 transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        checked ? 'bg-emerald-600' : 'bg-slate-200 dark:bg-zinc-700'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-xs transform transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
};

const GeneratorConfigPanelComponent: React.FC<GeneratorConfigPanelProps> = ({
  config,
  onChange,
  onGenerate,
  isGenerating,
  disabled,
  productBrief,
  hasApiKey,
  onRequireAuthOrKey,
}) => {
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [advancedTab, setAdvancedTab] = useState<AdvancedConfigGroupTab>('flow');
  const [showAngleLibrary, setShowAngleLibrary] = useState<boolean>(false);
  const [showAllAngles, setShowAllAngles] = useState<boolean>(false);
  const [angleQuery, setAngleQuery] = useState<string>('');
  const [isStyleSheetOpen, setIsStyleSheetOpen] = useState<boolean>(false);
  // Field ahli tertutup bawaan; isi tersimpan tetap dipertahankan.
  const [showExtraInstructions, setShowExtraInstructions] = useState<boolean>(false);

  const isAuthLocked = !hasApiKey;

  const standardPersonaValues = PERSONA_DROPDOWN_OPTIONS.map((p) => p.value);
  const isCustomSelected =
    config.audiencePersona === 'Custom' ||
    (!standardPersonaValues.includes(config.audiencePersona as AudiencePersona) &&
      Boolean(config.audiencePersona));

  const [customPersonaValue, setCustomPersonaValue] = useState<string>(
    isCustomSelected && config.audiencePersona !== 'Custom' ? config.audiencePersona : ''
  );

  useEffect(() => {
    if (isCustomSelected && config.audiencePersona !== 'Custom') {
      setCustomPersonaValue(config.audiencePersona);
    }
  }, [config.audiencePersona, isCustomSelected]);

  const handleDurationSelect = (dur: ScriptDuration) => {
    onChange({ ...config, durationSeconds: dur });
  };

  const handleScriptCountChange = (val: number) => {
    const clamped = Math.max(1, Math.min(30, val));
    onChange({ ...config, scriptCount: clamped });
  };

  const toggleAngle = (angleLabel: string) => {
    const current = config.selectedAngles || [];
    const exists = current.includes(angleLabel);
    const updated = exists ? current.filter((a) => a !== angleLabel) : [...current, angleLabel];
    onChange({
      ...config,
      angleMode: updated.length > 0 ? 'manual' : 'auto',
      selectedAngles: updated,
    });
  };

  const currentStyleMeta =
    STYLE_OPTIONS.find((s) => s.value === config.style) || STYLE_OPTIONS[0];

  const currentDurationMeta =
    DURATION_DROPDOWN_OPTIONS.find((d) => d.value === config.durationSeconds) ||
    DURATION_DROPDOWN_OPTIONS[2];

  const DURATION_WORD_RANGES: Record<number, [number, number]> = {
    15: [30, 40],
    30: [65, 80],
    60: [130, 160],
    90: [200, 240],
    120: [280, 320],
  };
  const [estimatedWordsMin, estimatedWordsMax] = DURATION_WORD_RANGES[
    config.durationSeconds
  ] ?? [
    Math.round(config.durationSeconds * 2.2),
    Math.round(config.durationSeconds * 2.65),
  ];

  const currentCountMeta =
    SCRIPT_COUNT_DROPDOWN_OPTIONS.find((c) => c.value === config.scriptCount) ||
    SCRIPT_COUNT_DROPDOWN_OPTIONS[0];

  const resolvedStructureId = resolveScriptStructureId(config.scriptStructure);
  const currentStructureMeta =
    SCRIPT_STRUCTURES.find((s) => s.id === resolvedStructureId) || SCRIPT_STRUCTURES[0];

  const currentPersonaOptions = useMemo(() => {
    return PERSONA_DROPDOWN_OPTIONS.map((opt) => {
      if (opt.value === 'Custom') {
        return {
          ...opt,
          label: customPersonaValue ? `Kustom: ${customPersonaValue}` : '+ Kustom Mandiri',
          sublabel: customPersonaValue
            ? 'Target audiens spesifik pilihan Anda'
            : 'Tuliskan target audiens spesifik Anda sendiri',
        };
      }
      return opt;
    });
  }, [customPersonaValue]);

  const filteredAngles = useMemo(() => {
    const q = angleQuery.trim().toLowerCase();
    if (!q) {
      return showAllAngles ? CONTENT_ANGLES : CONTENT_ANGLES.slice(0, 6);
    }
    return CONTENT_ANGLES.filter(
      (ang) =>
        ang.label.toLowerCase().includes(q) ||
        ang.description.toLowerCase().includes(q) ||
        ang.recommendedFor.toLowerCase().includes(q)
    );
  }, [angleQuery, showAllAngles]);

  return (
    <div className="w-full max-w-4xl mx-auto flex-1 flex flex-col gap-3.5">
      <div className="space-y-2.5 sm:space-y-3.5">
        {/* 1. Preset Cepat (Page 5-Style Navigation Strip Above Main Card) */}
        <div
          role="group"
          aria-label="Preset Cepat"
          className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 select-none w-full"
        >
          {AFFILIATE_QUICK_PRESETS.map((preset) => {
            const isActive =
              config.durationSeconds === preset.patch.durationSeconds &&
              config.style === preset.patch.style &&
              resolveScriptStructureId(config.scriptStructure) ===
                preset.patch.scriptStructure;

            return (
              <button
                key={preset.id}
                type="button"
                data-testid={preset.id}
                disabled={disabled}
                onClick={() => onChange({ ...config, ...preset.patch })}
                className={`interactive-btn min-h-[44px] px-1 sm:px-3 py-1.5 rounded-lg flex flex-col items-center justify-center text-center min-w-0 cursor-pointer transition-all disabled:opacity-60 ${
                  isActive
                    ? 'bg-white dark:bg-[#141A29] text-[#0F1E45] dark:text-white shadow-xs ring-1 ring-blue-300/80 dark:ring-sky-700/80'
                    : 'text-slate-700 dark:text-zinc-200 hover:bg-white/70 dark:hover:bg-zinc-800/70'
                }`}
              >
                <span className="text-[11px] sm:text-xs font-bold leading-tight tracking-tight whitespace-nowrap">
                  {preset.title}
                </span>
                <span
                  className={`text-[9px] sm:text-[10px] leading-[1.15] mt-0.5 font-medium text-center ${
                    isActive
                      ? 'text-blue-600/90 dark:text-sky-400/90'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  {preset.subtitle}
                </span>
              </button>
            );
          })}
        </div>

        <div className="w-full space-y-3.5">
          {/* KARTU UTAMA: Durasi + Variasi + Gaya + Arahan Isi Skrip */}
          <section
            aria-label="Pengaturan utama skrip"
            className={`${GLOBAL_THEME_SURFACES.card} p-4 sm:p-6 divide-y divide-slate-100 dark:divide-zinc-800/90`}
          >
            {/* 2. Durasi Video & Jumlah Variasi (1-Tap Segmented Buttons) */}
            <div className="pb-4 space-y-4">
              {/* Durasi Video */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white">
                    Durasi Video
                  </label>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-sky-400 tabular-nums">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{config.durationSeconds} dtk · ~{estimatedWordsMin}–{estimatedWordsMax} kata</span>
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Pilih durasi video"
                  className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/90 border border-slate-200/75 dark:border-zinc-800 select-none"
                >
                  {DURATION_DROPDOWN_OPTIONS.map((opt) => {
                    const active = config.durationSeconds === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleDurationSelect(opt.value)}
                        className={`interactive-btn h-10 rounded-lg text-xs font-bold tabular-nums cursor-pointer transition-all whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-[#1E293B] text-blue-600 dark:text-sky-300 shadow-xs'
                            : 'text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-zinc-200'
                        }`}
                      >
                        {opt.value} dtk
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Jumlah Variasi Skrip */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white">
                    Jumlah Variasi Skrip
                  </label>
                  <span className="text-[11px] font-semibold text-blue-600 dark:text-sky-400 tabular-nums">
                    {config.scriptCount} skrip
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Pilih jumlah variasi skrip"
                  className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/90 border border-slate-200/75 dark:border-zinc-800 select-none"
                >
                  {SCRIPT_COUNT_DROPDOWN_OPTIONS.map((opt) => {
                    const active = config.scriptCount === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleScriptCountChange(opt.value)}
                        className={`interactive-btn h-10 rounded-lg text-xs font-bold tabular-nums cursor-pointer transition-all whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-[#1E293B] text-blue-600 dark:text-sky-300 shadow-xs'
                            : 'text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-zinc-200'
                        }`}
                      >
                        {opt.value}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 3. Gaya Narasi (Clean Interactive Row) */}
            <div className="py-4 space-y-2">
              <span className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white block">
                Gaya Narasi
              </span>
              <button
                type="button"
                onClick={() => setIsStyleSheetOpen(true)}
                className="w-full text-left py-2.5 px-3.5 rounded-xl border border-slate-200/90 dark:border-zinc-800 hover:border-blue-400 dark:hover:border-sky-500 bg-white dark:bg-zinc-900/50 flex items-center justify-between gap-3 cursor-pointer transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white truncate">
                    {currentStyleMeta.labelId}
                  </div>
                </div>
                <span className="text-xs font-bold text-blue-600 dark:text-sky-400 inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
                  <span>Ubah</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </span>
              </button>
            </div>

            {/* 4. Arahan Isi Skrip (Opsional) — Terlipat Ringkas Secara Default */}
            <div className="pt-3.5 space-y-2.5">
              <button
                type="button"
                data-testid="affiliate-toggle-extra-instructions"
                aria-expanded={showExtraInstructions}
                onClick={() => setShowExtraInstructions((prev) => !prev)}
                className="w-full py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <span className="inline-flex items-center gap-2 min-w-0 text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white">
                  <PlusCircle className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
                  <span className="truncate">Arahan Isi Skrip (Opsional)</span>
                </span>
                <span className="text-[11px] font-semibold text-blue-600 dark:text-sky-400 inline-flex items-center gap-1 shrink-0">
                  <span>{showExtraInstructions ? 'Tutup' : config.extraInstructions?.trim() ? 'Edit' : 'Tambahkan'}</span>
                  {showExtraInstructions ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>

              {showExtraInstructions && (
                <div className="space-y-2 animate-in fade-in duration-150">
                  <textarea
                    id="affiliate-extra-instructions"
                    rows={2}
                    value={config.extraInstructions || ''}
                    onChange={(e) => onChange({ ...config, extraInstructions: e.target.value })}
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="Contoh: Tekankan warna hitam matte, sebutkan gratis ongkir hari ini..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/95 dark:border-zinc-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-xs sm:text-sm text-[#0F1E45] dark:text-white focus:outline-none transition-colors resize-none placeholder:text-slate-400"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SCRIPT_DIRECTIVE_CHIPS.map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          onChange({
                            ...config,
                            extraInstructions: appendScriptInstruction(
                              config.extraInstructions || '',
                              chip.instruction
                            ),
                          })
                        }
                        className={`interactive-btn h-7 px-2.5 rounded-lg ${GLOBAL_THEME_SURFACES.mutedBtn} text-[11px] font-semibold cursor-pointer`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* ACCORDION DETAIL LANJUTAN: Dikelompokkan dalam 3 Sub-Tab Alur Skrip */}
          <div className={`${GLOBAL_THEME_SURFACES.card} overflow-hidden`}>
            <button
              type="button"
              data-testid="affiliate-advanced-accordion-btn"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50/70 dark:hover:bg-zinc-900/50 transition-colors cursor-pointer select-none"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                    showAdvanced
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  <Sliders className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white">
                    Atur detail
                  </div>
                </div>
              </div>
              <span className="text-slate-400 dark:text-zinc-500 shrink-0">
                {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>

            {showAdvanced && (
              <div className="p-4 sm:p-5 border-t border-slate-100 dark:border-zinc-800 space-y-4 animate-in fade-in duration-150">
                {/* 3-Tab Sub-Group Switcher */}
                <div
                  role="tablist"
                  aria-label="Kelompok detail lanjutan"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/90 border border-slate-200/75 dark:border-zinc-800 select-none"
                >
                  {(
                    [
                      { id: 'flow', label: 'Pembuka & Alur' },
                      { id: 'delivery', label: 'Pembawaan' },
                      { id: 'offer', label: 'Penawaran & CTA' },
                    ] as const
                  ).map((tab) => {
                    const active = advancedTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        role="tab"
                        aria-selected={active}
                        type="button"
                        onClick={() => setAdvancedTab(tab.id)}
                        className={`interactive-btn py-2 px-1.5 min-h-[40px] rounded-lg text-[11px] sm:text-xs font-bold cursor-pointer transition-all truncate ${
                          active
                            ? 'bg-white dark:bg-[#1E293B] text-blue-600 dark:text-sky-300 shadow-xs'
                            : 'text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-zinc-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* GROUP 1: Pembuka & Alur */}
                {advancedTab === 'flow' && (
                  <div className="space-y-4">
                    <DropdownSelect<ScriptStructureId>
                      id="select-script-structure"
                      label="Struktur Alur Skrip"
                      icon={Layers}
                      accentMode="affiliate"
                      value={resolvedStructureId}
                      options={SCRIPT_STRUCTURE_DROPDOWN_OPTIONS}
                      onChange={(val) => onChange({ ...config, scriptStructure: val })}
                      disabled={disabled}
                    />

                    <DropdownSelect<HookType>
                      id="select-hook-type"
                      label="Tipe Hook Pembuka (3 Detik Pertama)"
                      icon={Flame}
                      accentMode="affiliate"
                      value={config.hookType}
                      options={HOOK_DROPDOWN_OPTIONS}
                      onChange={(val) => onChange({ ...config, hookType: val })}
                      disabled={disabled}
                    />

                    {/* Sudut Pandang (Angle) dengan Filter Ringkas */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white flex items-center gap-1.5">
                          <Target className="w-4 h-4 text-slate-500 dark:text-zinc-400 shrink-0" />
                          <span>Sudut Pandang (Angle)</span>
                        </label>
                        {config.selectedAngles.length > 0 && (
                          <span className="text-[11px] font-semibold text-blue-600 dark:text-sky-400 tabular-nums">
                            {config.selectedAngles.length} dipilih
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowAngleLibrary(!showAngleLibrary)}
                        className="w-full py-2.5 px-3.5 rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white truncate">
                            {config.selectedAngles.length > 0
                              ? `${config.selectedAngles.length} Angle Dipilih`
                              : 'Otomatis Sesuai Produk'}
                          </div>
                          {config.selectedAngles.length > 0 && (
                            <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                              {config.selectedAngles.slice(0, 2).join(', ') +
                                (config.selectedAngles.length > 2 ? '...' : '')}
                            </p>
                          )}
                        </div>
                        <span className="text-xs font-bold text-blue-600 dark:text-sky-400 inline-flex items-center gap-1 shrink-0">
                          <span>{showAngleLibrary ? 'Tutup' : 'Pilih'}</span>
                          {showAngleLibrary ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </span>
                      </button>

                      {showAngleLibrary && (
                        <div className="space-y-2.5 pt-1">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={angleQuery}
                              onChange={(e) => setAngleQuery(e.target.value)}
                              onKeyDown={(e) => e.stopPropagation()}
                              placeholder="Cari angle (misal: unboxing, komparasi, viral)..."
                              className="w-full h-9 pl-8 pr-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs text-[#0F1E45] dark:text-white focus:outline-none focus:border-blue-500"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto">
                            {filteredAngles.map((ang) => {
                              const isSelected =
                                config.selectedAngles.includes(ang.label) ||
                                config.selectedAngles.includes(ang.name);

                              return (
                                <button
                                  key={ang.id}
                                  type="button"
                                  onClick={() => toggleAngle(ang.label)}
                                  className={`text-left p-2.5 rounded-xl text-xs flex items-start justify-between cursor-pointer border transition-colors ${
                                    isSelected
                                      ? 'bg-blue-600 text-white font-semibold border-blue-600'
                                      : 'bg-white dark:bg-zinc-900/60 text-[#0F1E45] dark:text-white hover:border-slate-300 border-slate-200 dark:border-zinc-800'
                                  }`}
                                >
                                  <div className="min-w-0 pr-1">
                                    <div className="font-bold">{ang.label}</div>
                                    <div
                                      className={`text-[11px] leading-snug mt-0.5 ${
                                        isSelected
                                          ? 'text-blue-100'
                                          : 'text-slate-500 dark:text-zinc-400'
                                      }`}
                                    >
                                      {ang.description}
                                    </div>
                                  </div>
                                  {isSelected && <Check className="w-4 h-4 shrink-0 mt-0.5 ml-1" />}
                                </button>
                              );
                            })}
                          </div>

                          {!angleQuery.trim() && (
                            <button
                              type="button"
                              onClick={() => setShowAllAngles((prev) => !prev)}
                              className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
                            >
                              {showAllAngles
                                ? 'Tampilkan 6 angle utama saja'
                                : `Lihat semua ${CONTENT_ANGLES.length} angle`}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* GROUP 2: Pembawaan & Audiens */}
                {advancedTab === 'delivery' && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <DropdownSelect<string>
                        id="select-target-persona"
                        label="Target Audiens"
                        icon={UserIcon}
                        accentMode="affiliate"
                        value={isCustomSelected ? 'Custom' : config.audiencePersona}
                        options={currentPersonaOptions}
                        onChange={(val) => {
                          if (val === 'Custom') {
                            onChange({ ...config, audiencePersona: customPersonaValue || 'Custom' });
                          } else {
                            onChange({ ...config, audiencePersona: val as AudiencePersona });
                          }
                        }}
                        disabled={disabled}
                      />

                      {isCustomSelected && (
                        <input
                          type="text"
                          value={customPersonaValue}
                          onChange={(e) => {
                            setCustomPersonaValue(e.target.value);
                            onChange({ ...config, audiencePersona: e.target.value || 'Custom' });
                          }}
                          onKeyDown={(e) => e.stopPropagation()}
                          placeholder="Tuliskan target audiens spesifik (contoh: Ibu muda, reseller pemula)..."
                          className="w-full h-10 px-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-xs sm:text-sm text-[#0F1E45] dark:text-white focus:outline-none"
                        />
                      )}
                    </div>

                    {/* Panggilan Kata Ganti (1-Tap Segmented Control) */}
                    <div className="space-y-1.5">
                      <label className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white block">
                        Panggilan Kata Ganti
                      </label>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/90 border border-slate-200/75 dark:border-zinc-800">
                        {PRONOUN_DROPDOWN_OPTIONS.map((opt) => {
                          const active = config.pronouns === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={disabled}
                              onClick={() => onChange({ ...config, pronouns: opt.value })}
                              className={`interactive-btn h-9 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all truncate ${
                                active
                                  ? 'bg-white dark:bg-[#1E293B] text-blue-600 dark:text-sky-300 shadow-xs'
                                  : 'text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-zinc-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <DropdownSelect<DemoMethod>
                      id="select-demo-method"
                      label="Metode Demo Visual"
                      icon={Eye}
                      accentMode="affiliate"
                      value={config.demoMethod}
                      options={DEMO_DROPDOWN_OPTIONS}
                      onChange={(val) => onChange({ ...config, demoMethod: val })}
                      disabled={disabled}
                    />
                  </div>
                )}

                {/* GROUP 3: Penawaran & CTA */}
                {advancedTab === 'offer' && (
                  <div className="space-y-4">
                    {/* Intensitas Promosi (1-Tap Segmented Control) */}
                    <div className="space-y-1.5">
                      <label className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white block">
                        Intensitas Promosi
                      </label>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900/90 border border-slate-200/75 dark:border-zinc-800">
                        {INTENSITY_DROPDOWN_OPTIONS.map((opt) => {
                          const active = config.sellingIntensity === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={disabled}
                              onClick={() => onChange({ ...config, sellingIntensity: opt.value })}
                              className={`interactive-btn h-9 px-2 rounded-lg text-xs font-bold cursor-pointer transition-all truncate ${
                                active
                                  ? 'bg-white dark:bg-[#1E293B] text-blue-600 dark:text-sky-300 shadow-xs'
                                  : 'text-slate-600 dark:text-zinc-400 hover:text-[#0F1E45] dark:hover:text-zinc-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <DropdownSelect<CtaType>
                      id="select-cta-type"
                      label="Ajakan Bertindak (CTA)"
                      icon={ShoppingBag}
                      accentMode="affiliate"
                      value={config.ctaType}
                      options={CTA_DROPDOWN_OPTIONS}
                      onChange={(val) => onChange({ ...config, ctaType: val })}
                      disabled={disabled}
                    />

                    {/* Switches without Nested Gray Card */}
                    <div className="divide-y divide-slate-100 dark:divide-zinc-800/90 border-t border-slate-100 dark:border-zinc-800/90 pt-1">
                      <div className="py-3 flex items-center justify-between gap-3">
                        <div className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white">
                          Perbandingan Harga Coret
                        </div>
                        <MinimalSwitch
                          checked={Boolean(config.priceAnchoringEnabled)}
                          onChange={(checked) =>
                            onChange({ ...config, priceAnchoringEnabled: checked })
                          }
                          label="Sorot Perbandingan Harga"
                        />
                      </div>

                      <div className="pt-3 flex items-center justify-between gap-3">
                        <div className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white">
                          Batas Waktu &amp; Kuota Promo
                        </div>
                        <MinimalSwitch
                          checked={Boolean(config.urgencyEnabled)}
                          onChange={(checked) => onChange({ ...config, urgencyEnabled: checked })}
                          label="Urgensi & Batas Promo"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {isAuthLocked && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-2xl text-xs flex items-start gap-3">
              <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1 space-y-1.5">
                <div className="font-bold text-[#0F1E45] dark:text-white">
                  API Key Google AI Studio Belum Diatur
                </div>
                <p className="text-slate-600 dark:text-zinc-400 leading-relaxed text-[11px]">
                  Masukkan API Key Google AI Studio Anda terlebih dahulu untuk memulai pembuatan skrip.
                </p>
                <button
                  type="button"
                  onClick={onRequireAuthOrKey}
                  className="interactive-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 cursor-pointer"
                >
                  <Lock className="w-3 h-3" />
                  <span>Atur API Key</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Uniform Sticky Bottom Action Bar: Selalu Terlihat di Atas Navigasi Langkah */}
      <div className={GLOBAL_THEME_SURFACES.stickyBottomBar}>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-[#0F1E45] dark:text-white truncate tabular-nums">
            {currentCountMeta.value} Skrip · {currentDurationMeta.value} dtk
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
            {currentStyleMeta.labelId}
          </div>
        </div>

        <button
          type="button"
          data-testid="affiliate-generate-script-btn"
          disabled={isGenerating || disabled}
          onClick={isAuthLocked ? onRequireAuthOrKey : onGenerate}
          className="interactive-press min-h-[42px] px-4 sm:px-6 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:bg-slate-100 disabled:text-slate-400 disabled:border disabled:border-slate-200 dark:disabled:bg-zinc-800/90 dark:disabled:text-zinc-500 dark:disabled:border-zinc-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Menyusun Skrip...</span>
            </>
          ) : isAuthLocked ? (
            <>
              <Lock className="w-4 h-4 shrink-0" />
              <span>Atur API Key</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Buat Skrip Sekarang</span>
              <ArrowRight className="w-4 h-4 shrink-0 hidden sm:inline" />
            </>
          )}
        </button>
      </div>

      {/* PANEL MELAYANG: DAFTAR PILIHAN GAYA NARASI (Minimalis Tanpa Banyak Badge) */}
      {isStyleSheetOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pilih Gaya Narasi"
            className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center p-3.5 sm:p-6 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsStyleSheetOpen(false);
              }
            }}
          >
            <div className="w-full sm:max-w-xl bg-white dark:bg-[#141A29] rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-zinc-800 shadow-2xl flex flex-col max-h-[85dvh] overflow-hidden animate-in zoom-in-95 duration-200 text-[#0F1E45] dark:text-white">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between shrink-0">
                <h3 className="text-sm sm:text-base font-bold text-[#0F1E45] dark:text-white">
                  Pilih Gaya Narasi
                </h3>
                <button
                  type="button"
                  onClick={() => setIsStyleSheetOpen(false)}
                  className="interactive-btn w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer"
                  aria-label="Tutup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 overflow-y-auto flex-1 px-2">
                {STYLE_OPTIONS.map((st) => {
                  const isSelected = config.style === st.value;
                  const IconComp = st.icon;
                  return (
                    <button
                      key={st.value}
                      type="button"
                      onClick={() => {
                        onChange({ ...config, style: st.value });
                        setIsStyleSheetOpen(false);
                      }}
                      className={`w-full text-left px-3 py-3 rounded-xl flex items-start gap-3 cursor-pointer transition-colors my-0.5 ${
                        isSelected
                          ? 'bg-blue-50/80 dark:bg-blue-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-zinc-900/50'
                      }`}
                    >
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          isSelected
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                        }`}
                      >
                        <IconComp className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs sm:text-sm font-bold text-[#0F1E45] dark:text-white truncate">
                            <span>{st.labelId}</span>
                            <span className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                              {' '}
                              · {st.badge}
                            </span>
                          </div>
                          {isSelected && (
                            <Check className="w-4 h-4 text-blue-600 dark:text-sky-400 stroke-[3] shrink-0" />
                          )}
                        </div>
                        <p className="text-xs mt-0.5 leading-relaxed text-slate-500 dark:text-zinc-400">
                          {st.desc}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="px-5 py-3 border-t border-slate-100 dark:border-zinc-800 bg-white dark:bg-[#141A29] flex items-center justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => setIsStyleSheetOpen(false)}
                  className={`interactive-btn px-4 py-2 rounded-xl text-xs font-semibold ${GLOBAL_THEME_SURFACES.secondaryBtn} cursor-pointer`}
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export const GeneratorConfigPanel = React.memo(GeneratorConfigPanelComponent);
