/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Unified Pro Editorial Brain shared across Local Mode (Web / Capacitor Android)
 * and Server Mode (Express / FFmpeg).
 *
 * Covers:
 * 1. Hard Empty / Idle / No-Product / Camera-Setup Moment Gate
 * 2. True Footage Shortage Evaluator (eliminates false "Stok footage lebih pendek" warnings on sliced long footage)
 * 3. Unified Global Beam Search Selection (collision-free slicing, dHash dedup, hero reservation, Demo/Detail balance, shot continuity)
 * 4. Unified Pro Vision & Director Critique Prompt Builders
 */

import {
  cekKesinambunganKemasan,
  cocokkanMerekTerbaca,
  isKeadaanPengenalan,
  isSlotPengenalanProduk,
  prioritasKeadaanPengenalan,
  revealAwalAktif,
  saranShotPengenalanProduk,
  tandaiPeranPengenalanSlot,
  type PeranPengenalanSlot,
} from './clipcutProductIntro.ts';
import {
  antiUlangAktif,
  bentrok as bentrokJendela,
  pesanKekuranganAdeganUnik,
  type JendelaSumber,
  type KekuranganAdeganUnik,
} from './clipcutAntiUlangAdegan.ts';

export type { KekuranganAdeganUnik };

export type { PeranPengenalanSlot };

export const CURRENT_EDITORIAL_VISION_VERSION = 9;

/**
 * ─── Gelombang 4: representasi varian warna produk ───
 *
 * Vision wajib melaporkan `warna_dominan_produk` + `varian_label` per
 * sub-event (lihat buildUnifiedLocalVisionPrompt). Helper murni di bawah
 * menormalisasi warna bebas menjadi kunci varian kanonis, mengekstrak warna
 * yang disebut narasi/panduan visual, dan menilai konsistensi varian antar
 * slot. Planner/server/lokal cukup meneruskan `variantKey` (atau
 * warnaDominanProduk/varianLabel mentah) ke kandidat kontrak/beam dan teks
 * slot ke meta beam; gate + beam di file ini yang menegakkannya.
 */


/**
 * Gelombang 8: normalisasi hasil cekKesinambunganKemasan (delta skor beam +
 * flag kontradiksi eksplisit) agar beam toleran terhadap bentuk return
 * {delta,kontradiksi,alasan} maupun angka delta langsung.
 */
export function normalisasiKesinambunganKemasan(hasil: unknown): {
  delta: number;
  kontradiksi: boolean;
  alasan: string | null;
} {
  if (typeof hasil === 'number' && Number.isFinite(hasil)) {
    return { delta: Math.max(-1.8, Math.min(0.3, hasil)), kontradiksi: hasil <= -1, alasan: null };
  }
  const o = (hasil || {}) as Record<string, unknown>;
  const alasan = typeof o.alasan === 'string' && o.alasan ? o.alasan : null;
  // Bentuk clipcutProductIntro: {lolos, alasan, perbedaan[]}.
  if (typeof o.lolos === 'boolean') {
    if (!o.lolos) return { delta: -1.5, kontradiksi: true, alasan };
    const konsisten = /konsisten|selaras/.test(String(alasan || ''));
    return { delta: konsisten ? 0.06 : 0, kontradiksi: false, alasan };
  }
  const rawDelta = Number(o.delta ?? o.skor ?? o.penalti ?? 0);
  const delta = Number.isFinite(rawDelta) ? Math.max(-1.8, Math.min(0.3, rawDelta)) : 0;
  const kontradiksi = Boolean(
    o.kontradiksi ?? o.hardContradiction ?? o.bertentangan ?? o.gagal ?? false
  );
  return {
    delta: kontradiksi ? Math.min(delta, -1.4) : delta,
    kontradiksi,
    alasan,
  };
}

/** Skor pengenalan 0..1 dari skala 0..1 atau 0..100. */
export function normalisasiSkorPengenalan(skor?: number | null): number | null {
  if (typeof skor !== 'number' || !Number.isFinite(skor)) return null;
  return Math.max(0, Math.min(1, skor > 1 ? skor / 100 : skor));
}

/** Alias warna (Indonesia + Inggris) -> kunci kanonis. Urutan: frasa panjang dulu. */
const WARNA_ALIAS: Array<[string, string]> = [
  ['abu-abu', 'abu'],
  ['abu abu', 'abu'],
  ['biru dongker', 'navy'],
  ['biru tua', 'navy'],
  ['biru muda', 'biru_muda'],
  ['merah muda', 'pink'],
  ['merah marun', 'marun'],
  ['hijau tosca', 'toska'],
  ['hijau toska', 'toska'],
  ['cokelat muda', 'krem'],
  ['coklat muda', 'krem'],
  ['broken white', 'putih'],
  ['off white', 'putih'],
  ['dusty pink', 'pink'],
  ['sage green', 'hijau'],
  ['navy', 'navy'],
  ['dongker', 'navy'],
  ['marun', 'marun'],
  ['maroon', 'marun'],
  ['toska', 'toska'],
  ['tosca', 'toska'],
  ['teal', 'toska'],
  ['abu', 'abu'],
  ['grey', 'abu'],
  ['gray', 'abu'],
  ['charcoal', 'abu'],
  ['silver', 'silver'],
  ['perak', 'silver'],
  ['hitam', 'hitam'],
  ['black', 'hitam'],
  ['putih', 'putih'],
  ['white', 'putih'],
  ['merah', 'merah'],
  ['red', 'merah'],
  ['pink', 'pink'],
  ['biru', 'biru'],
  ['blue', 'biru'],
  ['hijau', 'hijau'],
  ['green', 'hijau'],
  ['sage', 'hijau'],
  ['olive', 'hijau'],
  ['kuning', 'kuning'],
  ['yellow', 'kuning'],
  ['emas', 'emas'],
  ['gold', 'emas'],
  ['cokelat', 'cokelat'],
  ['coklat', 'cokelat'],
  ['brown', 'cokelat'],
  ['krem', 'krem'],
  ['cream', 'krem'],
  ['beige', 'krem'],
  ['khaki', 'khaki'],
  ['ungu', 'ungu'],
  ['purple', 'ungu'],
  ['oranye', 'oranye'],
  ['orange', 'oranye'],
  ['jingga', 'oranye'],
];

/** Keluarga warna: penyebutan generik cocok dengan turunan spesifiknya. */
const WARNA_KELUARGA: Record<string, string> = {
  navy: 'biru',
  biru_muda: 'biru',
  marun: 'merah',
  pink: 'merah',
  toska: 'hijau',
  krem: 'cokelat',
  silver: 'abu',
  emas: 'kuning',
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Warna yang disebut eksplisit dalam teks (narasi VO / panduan visual),
 * sebagai kunci kanonis unik urut kemunculan. Mis. "warna abu-abu ini"
 * -> ["abu"], "pilihan navy dan hitam" -> ["navy", "hitam"].
 */
export function ekstrakWarnaDisebut(
  teks?: string | string[] | null
): string[] {
  const blob = (Array.isArray(teks) ? teks.join(' ') : String(teks || ''))
    .toLowerCase()
    .replace(/[_/]+/g, ' ');
  if (!blob.trim()) return [];
  const found: Array<{ key: string; idx: number }> = [];
  const claimed: Array<[number, number]> = [];
  for (const [alias, key] of WARNA_ALIAS) {
    const re = new RegExp(`\\b${escapeRegExp(alias)}\\b`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(blob)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      // Frasa panjang yang sudah diklaim (abu-abu, biru dongker) tidak
      // boleh dihitung ulang sebagai warna generik di dalamnya.
      if (claimed.some(([a, b]) => start >= a && end <= b)) continue;
      claimed.push([start, end]);
      found.push({ key, idx: start });
    }
  }
  found.sort((a, b) => a.idx - b.idx);
  return Array.from(new Set(found.map((f) => f.key)));
}

/**
 * Normalisasi label warna/varian bebas dari vision menjadi kunci varian.
 * Label dikenal -> kunci kanonis; label tak dikenal tetap dipertahankan
 * sebagai slug (varian_label bebas, mis. "mocha" -> "mocha") agar
 * konsistensi antar slot tetap bisa dilacak. Kosong/multi -> null.
 */
export function normalisasiWarnaProduk(
  raw?: string | null
): string | null {
  const text = String(raw || '').trim().toLowerCase();
  if (!text || text === '-' || text === 'null' || text === 'tidak_ada') return null;
  if (/^(multi|beragam|aneka|semua|pilihan)\b/.test(text)) return null;
  const disebut = ekstrakWarnaDisebut(text);
  if (disebut.length === 1) return disebut[0];
  if (disebut.length > 1) return null; // showcase beberapa warna, bukan satu varian
  const slug = text
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return slug || null;
}

/** Dua kunci varian dianggap cocok bila sama atau satu keluarga generik. */
export function warnaVarianCocok(
  a?: string | null,
  b?: string | null
): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return WARNA_KELUARGA[a] === b || WARNA_KELUARGA[b] === a;
}

/**
 * Kunci varian satu kandidat/sub-event dari field vision mentah.
 * Showcase multi-varian (hasColorVariants tanpa warna dominan tunggal)
 * mengembalikan null: ia tidak menetapkan varian dominan video.
 */
export function buatVariantKey(params: {
  variantKey?: string | null;
  warnaDominanProduk?: string | null;
  warna_dominan_produk?: string | null;
  varianLabel?: string | null;
  varian_label?: string | null;
  hasColorVariants?: boolean | null;
}): string | null {
  const langsung = normalisasiWarnaProduk(params.variantKey);
  if (langsung) return langsung;
  const dominan = normalisasiWarnaProduk(
    params.warnaDominanProduk ?? params.warna_dominan_produk
  );
  if (dominan) return dominan;
  return normalisasiWarnaProduk(params.varianLabel ?? params.varian_label);
}

/** Sub-event vision (skema v8): warna/varian + keadaan produk + merek terbaca. */
export interface EditorialVisionSubEvent {
  warna_dominan_produk?: string | null;
  varian_label?: string | null;
  has_color_variants?: boolean | null;
  /** Gelombang 8: keadaan produk eksplisit (7 golongan, lihat prompt vision). */
  keadaan_produk?: string | null;
  keadaan_produk_keyakinan?: number | null;
  /** Teks merek persis yang terbaca di frame ("" bila tidak terbaca). */
  merek_terbaca?: string | null;
  visible_text_ocr?: string[] | null;
  brand_focus_box?: { x: number; y: number; w: number; h: number } | null;
  [key: string]: unknown;
}

const VARIAN_LAIN_RE =
  /\b(pilihan\s+(?:warna|varian)|beberapa\s+(?:warna|varian)|aneka\s+warna|macam\s+warna|warna\s+lain|varian\s+lain|ganti\s+warna|semua\s+warna|tersedia\s+(?:dalam|warna|varian)|color\s+options?|other\s+colou?rs?|showcase\s+(?:warna|varian)|deretan\s+(?:warna|varian))\b/i;

/**
 * True bila teks slot secara eksplisit mengizinkan varian/warna lain tampil
 * (menyebut >=2 warna, atau frasa pilihan/beberapa warna/varian lain).
 * Penyebutan satu warna spesifik BUKAN izin varian lain.
 */
export function teksMengizinkanVarianLain(
  teks?: string | string[] | null
): boolean {
  const blob = Array.isArray(teks) ? teks.join(' ') : String(teks || '');
  if (!blob.trim()) return false;
  if (ekstrakWarnaDisebut(blob).length >= 2) return true;
  return VARIAN_LAIN_RE.test(blob);
}

export interface PenaltiVarianResult {
  /** Delta skor beam/kandidat (negatif = penalti keras, 0 = netral, kecil positif = konsisten). */
  delta: number;
  /** True bila warna kandidat bertentangan dengan warna yang disebut narasi/panduan. */
  hardContradiction: boolean;
  alasan: string | null;
  /** Varian dominan mapan setelah slot ini (untuk BeamState / slot berikutnya). */
  varianMapanBerikutnya: string | null;
  warnaDisebut: string[];
  variantKeyKandidat: string | null;
}

/**
 * Penilaian konsistensi varian satu kandidat terhadap (a) warna yang
 * disebut narasi/panduan slot dan (b) varian dominan yang sudah mapan dari
 * slot sebelumnya. Murni; dipakai beam di file ini dan bisa dipakai
 * planner/server untuk skor kandidat per slot.
 *
 * Aturan:
 * - Narasi/panduan menyebut warna tertentu + kandidat warna lain yang
 *   diketahui -> hardContradiction (kecuali showcase varian di CTA).
 * - Varian mapan ada + kandidat varian berbeda -> penalti keras, kecuali
 *   slot CTA showcase (hasColorVariants) atau teks menyebut varian/warna
 *   lain.
 * - Kandidat tanpa warna diketahui tidak dihukum dan tidak mengubah
 *   varian mapan (ketidakpastian ditangani QC/verifier, bukan gate).
 */
export function penaltiVarianKonsistensi(params: {
  varianMapan?: string | null;
  variantKeyKandidat?: string | null;
  warnaDominanProduk?: string | null;
  varianLabel?: string | null;
  hasColorVariants?: boolean | null;
  /** Anchor slot: HOOK | SOLUSI_PRODUK | DETAIL_PRODUK | CTA | PENDUKUNG. */
  anchorType?: string | null;
  pillar?: string | null;
  /** Narasi VO + panduan visual slot (satu string atau daftar). */
  teksSlot?: string | string[] | null;
  warnaDisebut?: string[] | null;
  izinkanVarianLain?: boolean | null;
}): PenaltiVarianResult {
  const variantKeyKandidat = buatVariantKey({
    variantKey: params.variantKeyKandidat,
    warnaDominanProduk: params.warnaDominanProduk,
    varianLabel: params.varianLabel,
    hasColorVariants: params.hasColorVariants,
  });
  const warnaDisebut =
    params.warnaDisebut && params.warnaDisebut.length > 0
      ? Array.from(
          new Set(
            params.warnaDisebut
              .map((w) => normalisasiWarnaProduk(w))
              .filter(Boolean) as string[]
          )
        )
      : ekstrakWarnaDisebut(params.teksSlot);
  const varianMapan = normalisasiWarnaProduk(params.varianMapan);
  const isCta =
    String(params.anchorType || '').toUpperCase() === 'CTA' ||
    String(params.pillar || '').toLowerCase() === 'penutup';
  const showcaseCta = isCta && Boolean(params.hasColorVariants);
  const izinkanLain =
    Boolean(params.izinkanVarianLain) ||
    teksMengizinkanVarianLain(params.teksSlot);

  // (a) Warna disebut eksplisit: kandidat warna lain adalah kontradiksi keras.
  if (
    warnaDisebut.length > 0 &&
    variantKeyKandidat &&
    !showcaseCta &&
    !warnaDisebut.some((w) => warnaVarianCocok(w, variantKeyKandidat))
  ) {
    return {
      delta: -1.8,
      hardContradiction: true,
      alasan: `Warna produk kandidat (${variantKeyKandidat}) bertentangan dengan warna yang disebut narasi/panduan (${warnaDisebut.join(', ')}).`,
      varianMapanBerikutnya: varianMapan,
      warnaDisebut,
      variantKeyKandidat,
    };
  }

  if (!variantKeyKandidat || showcaseCta) {
    return {
      delta: 0,
      hardContradiction: false,
      alasan: showcaseCta
        ? 'Showcase varian di CTA diizinkan tanpa mengganti varian dominan.'
        : null,
      varianMapanBerikutnya: varianMapan,
      warnaDisebut,
      variantKeyKandidat,
    };
  }

  // Warna disebut dan cocok: tetapkan sebagai varian mapan.
  if (warnaDisebut.some((w) => warnaVarianCocok(w, variantKeyKandidat))) {
    return {
      delta: 0.08,
      hardContradiction: false,
      alasan: `Warna kandidat (${variantKeyKandidat}) sesuai warna yang disebut narasi/panduan.`,
      varianMapanBerikutnya: variantKeyKandidat,
      warnaDisebut,
      variantKeyKandidat,
    };
  }

  // (b) Konsistensi terhadap varian mapan dari slot sebelumnya.
  if (varianMapan && !warnaVarianCocok(varianMapan, variantKeyKandidat)) {
    if (izinkanLain) {
      return {
        delta: 0,
        hardContradiction: false,
        alasan: 'Narasi/panduan menyebut varian/warna lain; peralihan varian diizinkan.',
        varianMapanBerikutnya: variantKeyKandidat,
        warnaDisebut,
        variantKeyKandidat,
      };
    }
    return {
      delta: -1.4,
      hardContradiction: false,
      alasan: `Varian kandidat (${variantKeyKandidat}) beralih dari varian dominan yang sudah mapan (${varianMapan}) tanpa disebut narasi/panduan.`,
      varianMapanBerikutnya: varianMapan,
      warnaDisebut,
      variantKeyKandidat,
    };
  }

  return {
    delta: varianMapan ? 0.06 : 0,
    hardContradiction: false,
    alasan: varianMapan
      ? `Varian kandidat konsisten dengan varian dominan (${varianMapan}).`
      : null,
    varianMapanBerikutnya: variantKeyKandidat,
    warnaDisebut,
    variantKeyKandidat,
  };
}

/**
 * ─── Gelombang 4: panduan visual + teks VO benar-benar dinilai ───
 *
 * Token benda/bagian dan aksi yang disebut panduan visual tahap 4 dan
 * narasi VO diturunkan menjadi required parts/actions turunan. Kandidat
 * yang anti-match-nya menyebut isi slot, atau aksinya bertentangan dengan
 * aksi yang disebut, adalah kontradiksi keras — ketajaman tidak menolong.
 */

const BAGIAN_LEKSIKON: Record<string, string[]> = {
  jahitan: ['jahitan', 'jahit'],
  kerah: ['kerah'],
  kancing: ['kancing'],
  resleting: ['resleting', 'ritsleting', 'zipper'],
  saku: ['saku', 'kantong'],
  lengan: ['lengan'],
  manset: ['manset'],
  kelim: ['kelim', 'hem'],
  tekstur: ['tekstur', 'texture'],
  bahan: ['bahan', 'material', 'kain', 'fabric'],
  motif: ['motif', 'pola', 'corak'],
  bordir: ['bordir', 'bordiran', 'sulam'],
  sablon: ['sablon', 'printing'],
  label: ['label', 'nametag', 'name tag'],
  merek: ['merek', 'merk', 'logo', 'brand'],
  kemasan: ['kemasan', 'packaging', 'kotak', 'box'],
  segel: ['segel', 'seal'],
  botol: ['botol'],
  pipet: ['pipet', 'dropper'],
  pompa: ['pompa', 'pump'],
  sol: ['sol', 'outsole'],
  tali: ['tali', 'strap'],
  gesper: ['gesper', 'buckle'],
  tumit: ['tumit'],
  alas: ['alas', 'insole'],
  pegangan: ['pegangan', 'handle', 'gagang'],
  tombol: ['tombol', 'button'],
  layar: ['layar', 'screen', 'display'],
  baterai: ['baterai', 'battery'],
  kabel: ['kabel'],
  permukaan: ['permukaan'],
  serat: ['serat'],
  anyaman: ['anyaman', 'rajutan', 'rajut'],
  bantalan: ['bantalan', 'busa', 'foam'],
  lapisan: ['lapisan', 'layer'],
  komponen: ['komponen'],
  ukuran: ['ukuran', 'size'],
};

const AKSI_LEKSIKON: Record<string, string[]> = {
  membuka: ['membuka', 'buka', 'unboxing', 'unbox', 'dibuka'],
  menutup: ['menutup', 'ditutup'],
  memakai: ['memakai', 'pakai', 'dipakai', 'menggunakan', 'digunakan', 'mengenakan', 'try on'],
  melepas: ['melepas', 'melepaskan', 'lepas', 'dilepas'],
  mengoles: ['mengoles', 'mengoleskan', 'oleskan', 'oles', 'dioles'],
  menyemprot: ['menyemprot', 'semprot', 'spray'],
  menetes: ['menetes', 'meneteskan', 'tetes'],
  meregangkan: ['meregangkan', 'meregang', 'regang', 'menarik', 'tarik', 'ditarik', 'stretch'],
  menekan: ['menekan', 'tekan', 'ditekan', 'memencet', 'pencet'],
  menggosok: ['menggosok', 'gosok', 'mengusap', 'usap'],
  mencuci: ['mencuci', 'cuci', 'dicuci'],
  membilas: ['membilas', 'bilas'],
  memasang: ['memasang', 'memasangkan', 'pasang', 'dipasang'],
  mengancingkan: ['mengancingkan', 'kancingkan'],
  melipat: ['melipat', 'lipat'],
  menuang: ['menuang', 'tuang'],
  mengaduk: ['mengaduk', 'aduk'],
  memeras: ['memeras', 'peras'],
  menyikat: ['menyikat', 'sikat'],
  mengelap: ['mengelap', 'lap', 'menyeka', 'seka'],
  mengeringkan: ['mengeringkan', 'keringkan'],
  membasahi: ['membasahi', 'basahi'],
  berjalan: ['berjalan', 'melangkah'],
  berputar: ['berputar', 'memutar', 'putar'],
  mengangkat: ['mengangkat', 'angkat'],
  memegang: ['memegang', 'pegang'],
  menggantung: ['menggantung', 'gantung'],
  mengemas: ['mengemas', 'packing', 'membungkus', 'bungkus'],
  mengikat: ['mengikat', 'ikat'],
  menjahit: ['menjahit'],
  mengukur: ['mengukur', 'ukur'],
  memotong: ['memotong', 'potong'],
  menempel: ['menempel', 'tempel', 'merekatkan', 'rekat'],
  mengocok: ['mengocok', 'kocok', 'menggoyang', 'goyang'],
};

/** Pasangan aksi yang saling bertentangan bila slot menyebut salah satunya. */
const AKSI_BERTENTANGAN: Record<string, string[]> = {
  membuka: ['menutup', 'mengemas'],
  menutup: ['membuka'],
  memasang: ['melepas'],
  memakai: ['melepas'],
  mengancingkan: ['melepas'],
  mengemas: ['membuka'],
  menempel: ['melepas'],
  mengikat: ['melepas'],
  mengeringkan: ['membasahi'],
  membasahi: ['mengeringkan'],
};

function normalisasiTeksToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ')
    .trim();
}

function teksMengandungAlias(blobNorm: string, alias: string): boolean {
  if (!blobNorm) return false;
  // Izinkan sufiks posesif -nya (jahitannya, bahannya, pipetnya).
  const re = new RegExp(`\\b${escapeRegExp(alias)}(?:nya)?\\b`);
  return re.test(blobNorm);
}

function ekstrakDariLeksikon(
  teks: string,
  leksikon: Record<string, string[]>
): string[] {
  const blob = normalisasiTeksToken(teks);
  if (!blob) return [];
  const out: string[] = [];
  for (const [kanonis, aliases] of Object.entries(leksikon)) {
    if (aliases.some((a) => teksMengandungAlias(blob, a))) out.push(kanonis);
  }
  return out;
}

export interface SyaratTurunanPanduanNarasi {
  /** Explicit required_parts + bagian turunan panduan/VO (unik). */
  requiredParts: string[];
  /** Explicit required_actions + aksi turunan panduan/VO (unik). */
  requiredActions: string[];
  bagianTurunan: string[];
  aksiTurunan: string[];
  warnaDisebut: string[];
}

/**
 * Menurunkan required parts/actions dari panduan visual tahap 4 + teks VO
 * (dan required_visual_proof bila ada), digabung dengan syarat eksplisit
 * kontrak. Murni; planner bisa memakainya untuk mengisi kontrak, dan
 * evaluateContractVisualMatch/evaluateSlotHardRequirements memakainya
 * langsung sehingga panduan/VO tidak lagi hanya disimpan.
 */
export function turunkanSyaratDariPanduanDanNarasi(params: {
  visualDirection?: string | null;
  narrationText?: string | null;
  requiredVisualProof?: string | null;
  required_parts?: string[] | null;
  required_actions?: string[] | null;
}): SyaratTurunanPanduanNarasi {
  const teks = [
    params.visualDirection || '',
    params.narrationText || '',
    params.requiredVisualProof || '',
  ].join(' ');
  const eksplisitParts = (params.required_parts || [])
    .map((p) => normalisasiTeksToken(p))
    .filter((p) => p.length >= 2);
  const eksplisitActions = (params.required_actions || [])
    .map((a) => normalisasiTeksToken(a))
    .filter((a) => a.length >= 2);
  // Bagian/aksi eksplisit yang sudah tercakup leksikon tidak diduplikasi
  // sebagai turunan (mis. required 'tarik' vs turunan 'meregangkan').
  const eksplisitPartKanonis = new Set(
    eksplisitParts.flatMap((p) => ekstrakDariLeksikon(p, BAGIAN_LEKSIKON))
  );
  const eksplisitActionKanonis = new Set(
    eksplisitActions.flatMap((a) => ekstrakDariLeksikon(a, AKSI_LEKSIKON))
  );
  const bagianTurunan = ekstrakDariLeksikon(teks, BAGIAN_LEKSIKON).filter(
    (b) =>
      !eksplisitPartKanonis.has(b) &&
      !eksplisitParts.some((p) => p.split(' ').includes(b))
  );
  const aksiTurunan = ekstrakDariLeksikon(teks, AKSI_LEKSIKON).filter(
    (a) =>
      !eksplisitActionKanonis.has(a) &&
      !eksplisitActions.some((x) => x.split(' ').includes(a))
  );
  return {
    requiredParts: Array.from(new Set([...eksplisitParts, ...bagianTurunan])),
    requiredActions: Array.from(
      new Set([...eksplisitActions, ...aksiTurunan])
    ),
    bagianTurunan,
    aksiTurunan,
    warnaDisebut: ekstrakWarnaDisebut(teks),
  };
}

const TOKEN_STOPWORD = new Set([
  'yang', 'dan', 'ini', 'itu', 'dengan', 'untuk', 'dari', 'pada', 'produk',
  'klip', 'visual', 'close', 'shot', 'model', 'terlihat', 'tampak', 'saat',
  'ketika', 'atau', 'lebih', 'sangat', 'banget', 'bikin', 'buat', 'jadi',
  'ada', 'tidak', 'bukan', 'jangan', 'sekarang', 'langsung', 'dalam',
  'menampilkan', 'menunjukkan', 'memperlihatkan', 'detail', 'demo', 'hook',
  'cta', 'broll', 'medium', 'wide', 'action', 'up', 'ke', 'di', 'nya',
]);

function stemTokenSederhana(token: string): string {
  let t = token;
  t = t.replace(/(nya|lah|kah)$/, '');
  t = t.replace(/^(meng|meny|men|mem|me|di|ber|ter|pe)/, '');
  t = t.replace(/(kan|an|i)$/, '');
  return t.length >= 3 ? t : token;
}

function tokenKontenTeks(teks: string): Set<string> {
  const out = new Set<string>();
  for (const tok of normalisasiTeksToken(teks).split(' ')) {
    if (tok.length < 4 || TOKEN_STOPWORD.has(tok)) continue;
    out.add(tok);
    out.add(stemTokenSederhana(tok));
  }
  return out;
}

export interface KontradiksiPanduanNarasi {
  hardContradiction: boolean;
  codes: string[];
  alasan: string[];
  warnaDisebut: string[];
  variantKeyKandidat: string | null;
  bagianTurunan: string[];
  aksiTurunan: string[];
  antiMatchHits: string[];
  aksiBertentangan: string[];
}

/**
 * Deteksi kontradiksi keras kandidat terhadap panduan visual + narasi VO:
 * warna disebut vs warna kandidat, anti_match_tags yang menyebut isi slot,
 * dan aksi kandidat yang berlawanan dengan aksi yang disebut slot.
 * Murni; dipakai gate syarat keras dan evaluasi kontrak di file ini, dan
 * bisa dipakai planner untuk mengisi hardContradiction kandidat beam.
 */
export function deteksiKontradiksiPanduanNarasi(
  slot: {
    visualDirection?: string | null;
    narrationText?: string | null;
    requiredVisualProof?: string | null;
    required_parts?: string[] | null;
    required_actions?: string[] | null;
    anchorType?: string | null;
    pillar?: string | null;
  },
  cand: {
    variantKey?: string | null;
    warnaDominanProduk?: string | null;
    varianLabel?: string | null;
    hasColorVariants?: boolean | null;
    antiMatchTags?: string[] | null;
    anti_match_tags?: string[] | null;
    visibleParts?: string[] | null;
    visibleObjects?: string[] | null;
    visibleActions?: string[] | null;
    visualTags?: string[] | null;
    eventLabel?: string | null;
    visualSummary?: string | null;
  }
): KontradiksiPanduanNarasi {
  const turunan = turunkanSyaratDariPanduanDanNarasi(slot);
  const teksSlot = [
    slot.visualDirection || '',
    slot.narrationText || '',
    slot.requiredVisualProof || '',
  ].join(' ');
  const codes: string[] = [];
  const alasan: string[] = [];

  const varian = penaltiVarianKonsistensi({
    variantKeyKandidat: cand.variantKey,
    warnaDominanProduk: cand.warnaDominanProduk,
    varianLabel: cand.varianLabel,
    hasColorVariants: cand.hasColorVariants,
    anchorType: slot.anchorType,
    pillar: slot.pillar,
    teksSlot,
    warnaDisebut: turunan.warnaDisebut,
  });
  if (varian.hardContradiction) {
    codes.push('warna_varian_bertentangan');
    if (varian.alasan) alasan.push(varian.alasan);
  }

  // Anti-match: tag konteks yang salah dipasangkan dengan klip ini. Bila
  // tag itu menyebut isi narasi/panduan slot, pasangan ini kontradiksi.
  const slotTokens = tokenKontenTeks(teksSlot);
  for (const b of turunan.requiredParts) slotTokens.add(b);
  for (const a of turunan.requiredActions) slotTokens.add(a);
  for (const w of turunan.warnaDisebut) slotTokens.add(w);
  const antiTags = [...(cand.antiMatchTags || []), ...(cand.anti_match_tags || [])];
  const antiMatchHits: string[] = [];
  for (const rawTag of antiTags) {
    const tagTokens = normalisasiTeksToken(String(rawTag || ''))
      .split(' ')
      .filter((t) => t.length >= 4 && !TOKEN_STOPWORD.has(t));
    if (tagTokens.length === 0) continue;
    const semuaCocok = tagTokens.every(
      (t) => slotTokens.has(t) || slotTokens.has(stemTokenSederhana(t))
    );
    if (semuaCocok) antiMatchHits.push(String(rawTag).trim());
  }
  if (antiMatchHits.length > 0) {
    codes.push('anti_match_bertentangan');
    alasan.push(
      `Klip ditandai anti-match untuk konteks "${antiMatchHits[0]}" yang justru dibahas narasi/panduan slot ini.`
    );
  }

  // Aksi bertentangan: slot menyebut aksi X, kandidat melakukan lawan X
  // (dan tidak melakukan X).
  const teksKandidat = [
    ...(cand.visibleActions || []),
    ...(cand.visualTags || []),
    cand.eventLabel || '',
    cand.visualSummary || '',
  ].join(' ');
  const aksiKandidat = new Set(ekstrakDariLeksikon(teksKandidat, AKSI_LEKSIKON));
  const aksiSlotKanonis = new Set([
    ...turunan.aksiTurunan,
    ...turunan.requiredActions.flatMap((a) =>
      ekstrakDariLeksikon(a, AKSI_LEKSIKON)
    ),
  ]);
  const aksiBertentangan: string[] = [];
  for (const aksi of aksiSlotKanonis) {
    if (aksiKandidat.has(aksi)) continue;
    for (const lawan of AKSI_BERTENTANGAN[aksi] || []) {
      if (aksiKandidat.has(lawan)) {
        aksiBertentangan.push(`${lawan}≠${aksi}`);
      }
    }
  }
  if (aksiBertentangan.length > 0) {
    codes.push('aksi_bertentangan');
    alasan.push(
      `Aksi klip bertentangan dengan aksi yang disebut narasi/panduan (${aksiBertentangan.join(', ')}).`
    );
  }

  return {
    hardContradiction: codes.length > 0,
    codes,
    alasan,
    warnaDisebut: turunan.warnaDisebut,
    variantKeyKandidat: varian.variantKeyKandidat,
    bagianTurunan: turunan.bagianTurunan,
    aksiTurunan: turunan.aksiTurunan,
    antiMatchHits,
    aksiBertentangan,
  };
}

export type EmptyMomentType =
  | 'empty_background'
  | 'empty_transition'
  | 'camera_setup_walk'
  | 'idle_waiting'
  | 'blur_black_blocked'
  | 'none';

export type ActivityTemporalPhase =
  | 'entry_approach'
  | 'active_process'
  | 'climax_peak'
  | 'exit_winddown'
  | 'unknown';

export type UnboxingStage =
  | 'sealed_package'
  | 'opening_process'
  | 'product_reveal'
  | 'full_unboxing_sequence'
  | 'none';

export interface MomentUsabilityInput {
  usable?: boolean | null;
  manual_usable_override?: boolean | null;
  bucket?: string | null;
  is_black?: boolean | null;
  is_blurry?: boolean | null;
  is_frozen?: boolean | null;
  freeze_ratio?: number | null;
  motion_score?: number | null;
  sharpness_score?: number | null;
  sharpness_center?: number | null;
  edge_density?: number | null;
  macro_detail_quality?: number | null;
  avg_luma?: number | null;
  empty_moment_type?: EmptyMomentType | string | null;
  has_product_visible?: boolean | null;
  has_meaningful_activity?: boolean | null;
  human_presence?: string | null;
  is_packaging_hero?: boolean | null;
  brand_visibility_score?: number | null;
  visible_text_ocr?: string[] | null;
  event_label?: string | null;
  visual_summary?: string | null;
  unusable_reason?: string | null;
  activity_phase?: ActivityTemporalPhase | string | null;
  /** Affiliate compliance mode: strictly rejects confirmed has_product_visible === false */
  require_product_visible?: boolean | null;
  affiliate_mode?: boolean | null;
}

export interface MomentUsabilityVerdict {
  usable: boolean;
  reason: string | null;
  emptyType: EmptyMomentType;
  /** True when AI Vision has not yet confirmed product visibility (e.g. offline mode) */
  productUnverified?: boolean;
}

const EMPTY_SCENE_TEXT_RE =
  /\b(kamar\s*kosong|ruangan\s*kosong|latar\s*kosong|background\s*kosong|meja\s*kosong|tembok\s*kosong|dinding\s*kosong|kursi\s*kosong|tidak\s*ada\s*(aktivitas|orang|produk|objek|kegiatan|subjek)|tanpa\s*(aktivitas|produk|orang|subjek|isi)|belum\s*ada\s*(orang|aktivitas|produk)|menyalakan\s*kamera|mematikan\s*kamera|nyalakan\s*kamera|matikan\s*kamera|pencet\s*(?:tombol\s*)?rekam|menaruh\s*tripod|mengatur\s*tripod|jalan\s*(?:mendekat|menjauh)(?:i)?\s*kamera|keluar\s*frame|masuk\s*frame\s*kosong|frame\s*kosong|layar\s*kosong|blank\s*screen|blur\s*parah|gelap\s*total|menutup\s*lensa|lantai\s*kosong|transisi\s*kosong|panning\s*kosong|whip\s*pan|kamera\s*bergeser|menggeser\s*kamera|ganti\s*posisi|ganti\s*angle|berjalan\s*antar|menyiapkan\s*produk|tangan\s*lewat|menata\s*kamera|jeda\s*kosong|layar\s*transisi|out\s*of\s*focus|kabur\s*bergerak)\b/i;

const EXIT_WINDDOWN_TEXT_RE =
  /\b(meninggalkan\s*frame|keluar\s*dari\s*frame|berjalan\s*pergi|jalan\s*menjauh|membalikkan\s*badan\s*pergi|mengakhiri\s*aktivitas|selesai\s*rekam|hendak\s*mematikan\s*kamera|mau\s*matikan\s*kamera|menutup\s*rekaman|meletakkan\s*kembali\s*produk|menaruh\s*kembali\s*produk|membereskan\s*barang|mengemasi\s*alat)\b/i;

export function normalizeActivityTemporalPhase(raw: unknown): ActivityTemporalPhase {
  const s = String(raw || '').trim().toLowerCase();
  if (
    s === 'entry_approach' ||
    s === 'active_process' ||
    s === 'climax_peak' ||
    s === 'exit_winddown'
  ) {
    return s;
  }
  return 'unknown';
}

export function normalizeUnboxingStage(raw: unknown): UnboxingStage {
  const s = String(raw || '').trim().toLowerCase();
  if (
    s === 'sealed_package' ||
    s === 'opening_process' ||
    s === 'product_reveal' ||
    s === 'full_unboxing_sequence'
  ) {
    return s;
  }
  return 'none';
}

export function normalizeEmptyMomentType(raw: unknown): EmptyMomentType {
  const s = String(raw || '').trim().toLowerCase();
  if (
    s === 'empty_background' ||
    s === 'empty_transition' ||
    s === 'camera_setup_walk' ||
    s === 'idle_waiting' ||
    s === 'blur_black_blocked'
  ) {
    return s;
  }
  return 'none';
}

/**
 * Evaluates whether a video clip or sub-moment is strictly fit for broadcast.
 * Rejects empty rooms/backgrounds, idle waiting, camera setup walks, blurred/black/frozen clips,
 * and frames confirmed to have neither product visibility nor meaningful human/product activity.
 */
export function evaluateVisualMomentUsability(input: MomentUsabilityInput): MomentUsabilityVerdict {
  if (input.manual_usable_override === true && !input.is_black) {
    return { usable: true, reason: null, emptyType: 'none' };
  }

  const explicitEmpty = normalizeEmptyMomentType(input.empty_moment_type);
  const textBlob = [input.unusable_reason, input.event_label, input.visual_summary]
    .filter(Boolean)
    .join(' ');
  const hasBrandEvidence =
    Boolean(input.is_packaging_hero) ||
    Number(input.brand_visibility_score || 0) >= 0.45 ||
    (Array.isArray(input.visible_text_ocr) && input.visible_text_ocr.length > 0);
  const hasCrispMacroDetail =
    (typeof input.macro_detail_quality === 'number' &&
      input.macro_detail_quality >= 0.45 &&
      input.has_product_visible !== false) ||
    (input.has_product_visible === true &&
      ((typeof input.sharpness_center === 'number' && input.sharpness_center >= 0.28) ||
        (typeof input.sharpness_score === 'number' && input.sharpness_score >= 0.34))) ||
    (input.bucket === 'detail' &&
      input.has_product_visible !== false &&
      typeof input.sharpness_score === 'number' &&
      input.sharpness_score >= 0.28 &&
      typeof input.edge_density === 'number' &&
      input.edge_density >= 0.11);

  const strictAffiliateProduct =
    Boolean(input.require_product_visible) || Boolean(input.affiliate_mode);
  const productUnverified = input.has_product_visible == null && !hasBrandEvidence;

  if (input.usable === false) {
    return {
      usable: false,
      reason: String(input.unusable_reason || 'Momen tidak layak tayang (tertandai unusable)').trim(),
      emptyType: explicitEmpty !== 'none' ? explicitEmpty : 'empty_background',
    };
  }

  if (explicitEmpty !== 'none') {
    const labelMap: Record<Exclude<EmptyMomentType, 'none'>, string> = {
      empty_background: 'Latar kosong tanpa produk atau aktivitas',
      empty_transition: 'Momen transisi kosong / pergeseran kamera tanpa subjek',
      camera_setup_walk: 'Gerakan menyalakan/mematikan kamera atau mengatur tripod',
      idle_waiting: 'Momen diam/menunggu tanpa aktivitas berarti',
      blur_black_blocked: 'Gambar blur parah, gelap, atau lensa tertutup',
    };
    return {
      usable: false,
      reason: String(input.unusable_reason || labelMap[explicitEmpty]).trim(),
      emptyType: explicitEmpty,
    };
  }

  if (input.is_black) {
    return { usable: false, reason: 'Frame terlalu gelap atau overexposed putih', emptyType: 'blur_black_blocked' };
  }
  if (input.is_blurry && !hasCrispMacroDetail) {
    return { usable: false, reason: 'Gambar blur parah / tidak fokus', emptyType: 'blur_black_blocked' };
  }
  if (
    (input.is_frozen || (typeof input.freeze_ratio === 'number' && input.freeze_ratio >= 0.88)) &&
    !hasCrispMacroDetail &&
    !hasBrandEvidence &&
    input.has_product_visible !== true
  ) {
    return { usable: false, reason: 'Video statis/membeku hampir tanpa aktivitas produk', emptyType: 'idle_waiting' };
  }

  if (
    typeof input.avg_luma === 'number' &&
    (input.avg_luma < 0.075 || input.avg_luma > 0.96)
  ) {
    return { usable: false, reason: 'Pencahayaan gelap total atau putih berlebih', emptyType: 'blur_black_blocked' };
  }

  // Affiliate compliance hard gate: confirmed no-product frames are rejected even if someone moves/walks
  if (strictAffiliateProduct && input.has_product_visible === false && !hasBrandEvidence) {
    const isTrans = /transisi|panning|whip|bergeser|ganti\s*posisi|ganti\s*angle|tangan\s*lewat|jeda\s*kosong/i.test(
      textBlob
    );
    const isCamWalk = /kamera|rekam|tripod|frame/i.test(textBlob);
    return {
      usable: false,
      reason: isTrans
        ? 'Transisi kosong tanpa produk terlihat (berisiko pelanggaran affiliate)'
        : 'Produk tidak terlihat di frame (berisiko pelanggaran affiliate)',
      emptyType: isTrans ? 'empty_transition' : isCamWalk ? 'camera_setup_walk' : 'empty_background',
    };
  }

  // Confirmed no product & no meaningful activity
  if (
    input.has_product_visible === false &&
    input.has_meaningful_activity === false &&
    !hasBrandEvidence
  ) {
    const isTrans = /transisi|panning|whip|bergeser|ganti\s*posisi|ganti\s*angle|tangan\s*lewat|jeda\s*kosong/i.test(
      textBlob
    );
    const isCamWalk = /kamera|rekam|tripod|frame/i.test(textBlob);
    return {
      usable: false,
      reason: isTrans
        ? 'Momen transisi kosong / pergeseran kamera tanpa subjek'
        : 'Tidak menampakkan produk maupun aktivitas berarti',
      emptyType: isTrans ? 'empty_transition' : isCamWalk ? 'camera_setup_walk' : 'empty_background',
    };
  }

  // Confirmed no person AND explicitly confirmed no product
  if (
    input.human_presence === 'none' &&
    input.has_product_visible === false &&
    !hasBrandEvidence
  ) {
    return {
      usable: false,
      reason: 'Tanpa model dan tanpa produk terlihat di frame',
      emptyType: 'empty_background',
    };
  }

  const explicitPhase = normalizeActivityTemporalPhase(input.activity_phase);
  if (explicitPhase === 'exit_winddown') {
    return {
      usable: false,
      reason: String(
        input.unusable_reason || 'Model meninggalkan frame / mengakhiri aktivitas untuk mematikan kamera'
      ).trim(),
      emptyType: 'camera_setup_walk',
    };
  }
  if (textBlob && EXIT_WINDDOWN_TEXT_RE.test(textBlob)) {
    return {
      usable: false,
      reason: textBlob.slice(0, 100),
      emptyType: 'camera_setup_walk',
    };
  }

  if (textBlob && EMPTY_SCENE_TEXT_RE.test(textBlob) && !hasBrandEvidence) {
    const isCamWalk = /kamera|rekam|tripod|frame/i.test(textBlob);
    const isTrans = /transisi|panning|whip|bergeser|ganti\s*posisi|ganti\s*angle|tangan\s*lewat|jeda\s*kosong/i.test(
      textBlob
    );
    return {
      usable: false,
      reason: textBlob.slice(0, 100),
      emptyType: isTrans ? 'empty_transition' : isCamWalk ? 'camera_setup_walk' : 'empty_background',
    };
  }

  if (
    typeof input.motion_score === 'number' &&
    typeof input.sharpness_score === 'number' &&
    input.motion_score <= 0.03 &&
    input.sharpness_score <= 0.16 &&
    !hasCrispMacroDetail &&
    !hasBrandEvidence
  ) {
    return {
      usable: false,
      reason: 'Adegan blur dan tidak ada aktivitas',
      emptyType: 'blur_black_blocked',
    };
  }

  return {
    usable: true,
    reason: null,
    emptyType: 'none',
    ...(productUnverified ? { productUnverified: true } : {}),
  };
}

/**
 * Computes true footage shortage status.
 * NEVER triggers a shortage warning merely because one long source file (> durAudio)
 * was sliced into multiple clean non-overlapping temporal segments across slots!
 */
export function evaluateTrueFootageShortage(params: {
  totalUniqueSourceDuration: number;
  durAudio: number;
  overlapReuseCount?: number;
  hasExplicitShortageFlag?: boolean;
  slots?: Array<{
    video_id?: number | string;
    sumber_mulai?: number;
    sumber_durasi?: number;
    durasi?: number;
    pakai_ulang_slot?: boolean;
  }>;
  videoDurationsById?: Map<number, number>;
}): boolean {
  const { totalUniqueSourceDuration, durAudio, overlapReuseCount = 0, slots = [], videoDurationsById } = params;
  if (durAudio <= 0.5) return false;

  // Compute actual overlapping source timestamp collisions between non-adjacent or adjacent slots
  let detectedOverlapCount = overlapReuseCount;
  if (slots.length > 1) {
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i];
        const b = slots[j];
        if (Number(a.video_id) !== Number(b.video_id)) continue;
        const aStart = Number(a.sumber_mulai || 0);
        const aDur = Math.max(0.25, Number(a.sumber_durasi || a.durasi || 0.6));
        const bStart = Number(b.sumber_mulai || 0);
        const bDur = Math.max(0.25, Number(b.sumber_durasi || b.durasi || 0.6));
        const ov = Math.max(0, Math.min(aStart + aDur, bStart + bDur) - Math.max(aStart, bStart));
        const srcDur = videoDurationsById?.get(Number(a.video_id)) ?? 99;
        // Gelombang 10: overlap > 0,12 dtk adalah adegan berulang,
        // berapa pun total durasi stoknya.
        if (ov > 0.12 || srcDur < 2.6) {
          detectedOverlapCount++;
        }
      }
    }
  }

  // Gelombang 10: overlap adegan TIDAK ditelan durasi total yang
  // cukup — stok panjang yang jendelanya tumpang tindih tetap
  // kekurangan adegan unik dan wajib terflag.
  if (detectedOverlapCount > 0 || slots.some((s) => Boolean(s.pakai_ulang_slot))) {
    return true;
  }
  // If total unique footage >= VO audio (even from 1 or 2 long videos) and there are NO timestamp overlaps,
  // stock is sufficient! Do NOT show false "Stok footage lebih pendek dari durasi VO".
  if (totalUniqueSourceDuration > 0 && totalUniqueSourceDuration + 0.15 >= durAudio) {
    return false;
  }
  if (totalUniqueSourceDuration > 0 && totalUniqueSourceDuration + 0.35 < durAudio) {
    if (params.hasExplicitShortageFlag) return true;
  }

  return false;
}

export function dHashHammingDistanceHex(a?: string | null, b?: string | null): number | null {
  if (!a || !b || a.length < 8 || b.length < 8 || a.length !== b.length) return null;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    const na = parseInt(a[i], 16);
    const nb = parseInt(b[i], 16);
    if (Number.isNaN(na) || Number.isNaN(nb)) return null;
    let x = na ^ nb;
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

export interface UnifiedBeamCandidate {
  unitId: number;
  videoId: number;
  binKey: string;
  startSec: number;
  durationSec: number;
  score: number;
  shotType: string;
  role?: string | null;
  dhash?: string | null;
  lumaAvg?: number | null;
  warmthScore?: number | null;
  motionDirection?: string | null;
  proofScore?: number | null;
  isUnusable?: boolean;
  isActionPeak?: boolean;
  /** Structural story-arc metadata for core pillar prioritization */
  unitPillar?: 'hook' | 'solusi_produk' | 'penjelasan_produk' | 'penutup' | string | null;
  pillarFitScore?: number | null;
  isBrandHero?: boolean;
  isMacroDetail?: boolean;
  isClosingHero?: boolean;
  /** 4-part Panduan Visual & chronological ordering metadata */
  unboxingStage?: UnboxingStage | string | null;
  hasProductVisible?: boolean | null;
  hasVerifiedVision?: boolean;
  isScrollStopper?: boolean;
  isUnboxingReveal?: boolean;
  isProductInUse?: boolean;
  hasColorVariants?: boolean;
  /** Kunci varian/warna dominan kandidat (lihat buatVariantKey). */
  variantKey?: string | null;
  /** Warna dominan produk mentah dari vision (warna_dominan_produk). */
  warnaDominanProduk?: string | null;
  /** Label varian bebas dari vision (varian_label). */
  varianLabel?: string | null;
  isPackingHero?: boolean;
  unmatchedVisualGap?: boolean;
  hardContradiction?: boolean;
  /** Polaritas semantik event: problem | process | payoff | neutral. */
  polarity?: string | null;
  /**
   * Syarat keras kontrak semantik slot anchor (Hook/Solusi/Detail/CTA).
   * false = kandidat gagal syarat keras; pada slot anchor ketat kandidat seperti
   * ini tidak boleh menang hanya karena tajam/bergerak selama ada kandidat lolos.
   */
  hardGatePass?: boolean;
  hardGateFailures?: string[];
  /** Gelombang 6: jendela terlarang (ekor/transisi/kosong) — tidak pernah menang. */
  sceneForbidden?: boolean;
  sceneForbiddenReasons?: string[];
  /** Skor bukti visual adegan 0..1 (puncak aktivitas/skala/ketajaman). */
  evidenceScore?: number | null;
  peakInsideWindow?: boolean | null;
  tailRatio?: number | null;
  /** Gelombang 7: skor bukti adegan terhadap maksud klausa slot (0..1). */
  buktiMaksudSkor?: number | null;
  /** false = gagal gerbang bukti maksud (mis. membuktikan tanpa interaksi). */
  buktiMaksudLolos?: boolean | null;
  /** Gelombang 8: keadaan produk kandidat (7 golongan) + keyakinan vision. */
  keadaanProduk?: string | null;
  keadaanKeyakinan?: number | null;
  /** Teks merek persis yang terbaca pada kandidat. */
  merekTerbaca?: string | null;
  /** Hasil nilaiPengenalanProduk untuk slot ini (null = belum dinilai). */
  pengenalanLolos?: boolean | null;
  pengenalanSkor?: number | null;
  pengenalanGagal?: string[] | null;
  /** cocok | beda | tidak_terbaca | tidak_disebut terhadap merek disebut. */
  merekStatus?: string | null;
  /** Gelombang 10: rangkaian unboxing lengkap (kemasan utuh -> merek). */
  rangkaianLengkap?: boolean | null;
  /** Gelombang 11: kemasan masih utuh/terbungkus (plastik pakaian/box elektronik). */
  kemasanUtuh?: boolean | null;
  /** Gelombang 11: flag vision kemasan ditonjolkan (is_packaging_hero). */
  isPackagingHero?: boolean | null;
  /** Identitas adegan/event untuk anti-ulang (disjoint tetap sama). */
  sceneKey?: string | null;
  /** Kunci file sumber (duplikat file = kunci sama). */
  kunciSumber?: string | null;
  holdGroupId?: string | null;
  /** Gelombang 13: label bukti visual kandidat (id kamus kata kunci). */
  labelBuktiVisual?: string[] | null;
  /** Status bukti terhadap kata kunci utama slot ini. */
  kataKunciStatus?: 'terbukti' | 'pendukung' | 'belum_ada' | null;
  kataKunciSkor?: number | null;
  kataKunciTingkat?: number | null;
}

export interface UnifiedBeamSlotMeta {
  isPriorityHeroSlot: boolean;
  isOpeningMicroCut?: boolean;
  isSegmentSwitch?: boolean;
  preferDetail?: boolean;
  preferDemo?: boolean;
  /** Story-arc pillar & priority flag (true = Hook / Pengenalan Brand / Detail Close-up / Closing) */
  pillar?: 'hook' | 'solusi_produk' | 'penjelasan_produk' | 'penutup' | string | null;
  isCorePillar?: boolean;
  /** Optional Panduan Visual segment index for chronological same-video ordering */
  segmentIndex?: number | null;
  allowBackwardJump?: boolean;
  allowProductAbsent?: boolean;
  /** Intent ilustrasi klausa slot (pain_state/demonstration/payoff_state/...). */
  clauseIntent?: string | null;
  /** Anchor struktur slot: HOOK | SOLUSI_PRODUK | DETAIL_PRODUK | CTA | PENDUKUNG. */
  anchorType?: FourAnchorType | string | null;
  /** true bila syarat keras anchor wajib ditegakkan sebagai gate (bukan bonus kecil). */
  hardGateStrict?: boolean;
  /** Teks narasi VO slot: warna yang disebut menjadi syarat keras varian. */
  narrationText?: string | null;
  /** Panduan visual tahap 4 slot: warna/varian yang disebut dinilai beam. */
  visualDirection?: string | null;
  /** Warna disebut slot (bila planner sudah mengekstraknya). */
  warnaDisebut?: string[] | null;
  /** true bila slot eksplisit mengizinkan peralihan varian. */
  izinkanVarianLain?: boolean | null;
  /** Gelombang 7: maksud klausa (menunjukkan/membuktikan/dst). */
  maksudKlausa?: string | null;
  /** Gelombang 8: slot pengenalan produk (solusi/unboxing/merek). Bila tidak
   * diisi, beam menurunkannya dari pilar/anchor/maksud/teks/panduan. */
  slotPengenalanProduk?: boolean | null;
  /** Merek yang disebut VO/panduan/brief untuk slot ini. */
  merekDisebut?: string | null;
  /** false = kill-switch gerbang pengenalan (KATAKLIP_PRODUCT_INTRO=0). */
  productIntroAktif?: boolean | null;
  /** Indeks slot (untuk isSlotPengenalanProduk). */
  slotIndex?: number | null;
  /** Gelombang 10: peran reveal slot (utama/lanjutan/bukan). Bila tidak
   * diisi, beam menurunkannya dari segmen/nama/subtype/pilar/sub. */
  pengenalanPeran?: PeranPengenalanSlot | null;
  segmenNama?: string | null;
  segmenSubtype?: string | null;
  pengenalanSubIndeks?: number | null;
  /** Callback/loop eksplisit panduan: pengulangan diizinkan. */
  callbackEksplisit?: boolean | null;
  /** Gelombang 13: kata kunci utama slot (keras = gerbang bukti). */
  kataKunciUtamaId?: string | null;
  kataKunciLabel?: string | null;
  kataKunciKekuatan?: 'keras' | 'lunak' | null;
  kataKunciSaran?: string | null;
}

export interface UnifiedBeamSelection<T extends UnifiedBeamCandidate> {
  chosenPerSlot: Array<{
    candidate: T;
    candidateIndex: number;
    overlapReuse: boolean;
    sliceCountForUnit: number;
    usedUnusableFallback?: boolean;
  }>;
  overlapReuseCount: number;
  nonOverlappingSliceReuseCount: number;
  unusableFallbackSlots?: number[];
  /** Slot pengenalan tanpa satu pun kandidat lolos (fallback terflag QC). */
  pengenalanFallbackSlots?: number[];
  /** Gelombang 10: peran reveal per slot hasil penandaan. */
  pengenalanPeranPerSlot?: PeranPengenalanSlot[];
  /** Slot utama reveal yang tidak lolos penuh tier 3 (terbungkus/full bermerek) -> flag QC. */
  revealUtamaFallbackSlots?: number[];
  /** Slot yang pool-nya dilebarkan turun gate demi adegan berbeda. */
  poolGateFallbackSlots?: number[];
  /** Slot terpilih yang adegannya berulang (kekurangan adegan unik). */
  adeganBerulangSlots?: number[];
  /** Gelombang 13: slot kata kunci keras tanpa bukti penuh terpilih. */
  kataKunciGapSlots?: number[];
}

function unboxingStageOrderRank(raw?: UnboxingStage | string | null): number {
  const s = normalizeUnboxingStage(raw);
  if (s === 'sealed_package') return 1;
  if (s === 'opening_process') return 2;
  if (s === 'full_unboxing_sequence') return 2.5;
  if (s === 'product_reveal') return 3;
  return 0;
}

/**
 * Gelombang 12: tier kandidat slot utama reveal (kalimat merek).
 * 3 = PENUH: terbungkus/sealed utuh + merek cocok (shot persis:
 *     plastik bening, teks merek besar, hangtag, tangan memegang baru
 *     mau dibuka) setara full unboxing sequence + merek cocok.
 * 2 = baru_dibuka/merek_ditunjukkan (nametag) + merek cocok,
 *     terbungkus/sealed tanpa merek terbaca, atau full sequence
 *     tanpa merek terbaca (tidak mengalahkan terbungkus bermerek).
 * 1 = lolos pengenalan lain (dikeluarkan, baru dibuka/merek
 *     ditunjukkan tanpa merek cocok, reveal generik).
 * 0 = bukan pengenalan (dipakai model/detail/lainnya/merek beda).
 * Kandidat tier >= 2 dicadangkan untuk slot utama: hook/slot sebelum
 * utama tidak boleh menghabiskannya.
 */
export type TierRevealUtama = 3 | 2 | 1 | 0;

export function tierRevealUtamaKandidat(
  cand: Pick<
    UnifiedBeamCandidate,
    | 'keadaanProduk'
    | 'merekStatus'
    | 'merekTerbaca'
    | 'rangkaianLengkap'
    | 'unboxingStage'
    | 'isProductInUse'
    | 'isBrandHero'
    | 'isPackagingHero'
    | 'kemasanUtuh'
    | 'pengenalanLolos'
    | 'isUnboxingReveal'
  >,
  merekDisebut?: string | null
): TierRevealUtama {
  if (cand.merekStatus === 'beda') return 0;
  const stage = normalizeUnboxingStage(cand.unboxingStage);
  const full =
    Boolean(cand.rangkaianLengkap) || stage === 'full_unboxing_sequence';
  // Merek cocok: status eksplisit, atau teks terbaca yang cocok
  // dengan merek disebut utama (status per slot hook bisa basi
  // "tidak_disebut" padahal merekTerbaca-nya persis merek utama).
  const merekTerbacaTeks = String(cand.merekTerbaca || '').trim();
  const merekCocok =
    cand.merekStatus === 'cocok' ||
    Boolean(
      merekDisebut &&
        merekTerbacaTeks &&
        cocokkanMerekTerbaca([merekTerbacaTeks], merekDisebut).status ===
          'cocok'
    );
  const merekTerbacaAda =
    merekCocok || Boolean(merekTerbacaTeks) || Boolean(cand.isBrandHero);
  if (full) {
    return merekCocok || !merekDisebut ? 3 : 2;
  }
  if (cand.isProductInUse) return 0;
  if (cand.keadaanProduk === 'dipakai_model') return 0;
  const terbungkus =
    cand.keadaanProduk === 'terbungkus' ||
    stage === 'sealed_package' ||
    cand.kemasanUtuh === true;
  if (terbungkus) {
    if (merekCocok || (!merekDisebut && merekTerbacaAda)) return 3;
    return 2;
  }
  if (cand.keadaanProduk === 'detail_bahan') return 0;
  const baruDibuka =
    cand.keadaanProduk === 'baru_dibuka' || stage === 'opening_process';
  const merekDitunjukkan = cand.keadaanProduk === 'merek_ditunjukkan';
  if ((baruDibuka || merekDitunjukkan) && merekCocok) return 2;
  const dikeluarkan =
    cand.keadaanProduk === 'dikeluarkan' ||
    stage === 'product_reveal' ||
    cand.isUnboxingReveal === true;
  if (
    baruDibuka ||
    merekDitunjukkan ||
    dikeluarkan ||
    cand.pengenalanLolos === true
  ) {
    return 1;
  }
  return 0;
}

/**
 * Shared Global Beam Search used by Local & Server editorial planners.
 * Optimizes across the entire VO timeline simultaneously instead of greedy per-slot selection:
 * - Strictly filters unusable / no-product candidates (never silently falls back without flagging)
 * - Enforces 4-part Panduan Visual progression (Hook -> Solusi/Unboxing -> Detail/Fitur -> CTA/Terbaik)
 * - Enforces chronological forward ordering for same-video slices & unboxing stage monotonicity
 * - Enforces non-overlapping window slicing across long videos (`safetyBufferSec = 0.42`)
 * - Reserves Hero/Scroll-Stopper moments for priority narrative slots
 * - Maintains shot scale contrast, Demo/Detail balance, exposure/motion continuity & dHash dedup
 */
export function runUnifiedEditorialBeamSearch<T extends UnifiedBeamCandidate>(params: {
  slots: UnifiedBeamSlotMeta[];
  scoredMatrix: T[][];
  videoCount: number;
  heroUnitIds?: Set<number>;
  hasDetailAndDemo?: boolean;
  enforceRoleQuota?: boolean;
  strictNoReuse?: boolean;
  strictAffiliateGate?: boolean;
  enforceChronological?: boolean;
  safetyBufferSec?: number;
  beamWidth?: number;
  topBranch?: number;
  /** Unit terlarang per indeks slot (re-pick verifier). */
  bannedUnitsPerSlot?: Map<number, Set<number>> | Record<number, number[]>;
  /** false = kill-switch KATAKLIP_REVEAL_AWAL=0. */
  revealAwal?: boolean;
  /** false = kill-switch KATAKLIP_ANTI_ULANG=0. */
  antiUlang?: boolean;
}): UnifiedBeamSelection<T> {
  const {
    slots,
    scoredMatrix,
    videoCount,
    heroUnitIds = new Set<number>(),
    hasDetailAndDemo = false,
    enforceRoleQuota = false,
    strictNoReuse = false,
    strictAffiliateGate = true,
    enforceChronological = true,
    safetyBufferSec = 0.42,
    beamWidth = 10,
    topBranch = 8,
  } = params;

  const revealAktif = params.revealAwal ?? revealAwalAktif();
  const antiUlang = params.antiUlang ?? antiUlangAktif();
  // Gelombang 10: peran reveal per slot dari identitas segmen, bukan
  // indeks global. Slot pertama segmen reveal = utama.
  const hasilPeran = revealAktif
    ? tandaiPeranPengenalanSlot(
        slots.map((m, i) => ({
          segmen_indeks: m.segmentIndex ?? null,
          segmen_nama: m.segmenNama ?? null,
          segmen_subtype: m.segmenSubtype ?? null,
          pillar: m.pillar ?? null,
          anchorType: m.anchorType ?? null,
          sub_indeks: m.pengenalanSubIndeks ?? i,
          indeks: m.slotIndex ?? i,
          maksud: m.maksudKlausa ?? null,
          teks: m.narrationText ?? null,
          visualDirection: m.visualDirection ?? null,
        }))
      )
    : [];
  // Gelombang 12: kalimat reveal bermerek kelas-satu menentukan
  // utama walau peran dari planner basi (segmen nama lain/detail).
  const indeksKuatBeam = hasilPeran.findIndex((h) => h.teksRevealKuat);
  const peranPerSlot: PeranPengenalanSlot[] = revealAktif
    ? hasilPeran.map((h, i) => {
        if (indeksKuatBeam >= 0) {
          if (i === indeksKuatBeam) return 'pengenalan_utama';
          if (h.teksRevealKuat) return 'pengenalan_lanjutan';
          const peranPlanner = slots[i].pengenalanPeran ?? h.peran;
          return peranPlanner === 'pengenalan_utama'
            ? 'pengenalan_lanjutan'
            : peranPlanner;
        }
        return slots[i].pengenalanPeran ?? h.peran;
      })
    : slots.map((m) => m.pengenalanPeran ?? 'bukan_pengenalan');
  const merekRevealUtama =
    indeksKuatBeam >= 0 ? hasilPeran[indeksKuatBeam].merekReveal : null;
  const kandidatFull = (c: T): boolean =>
    Boolean(c.rangkaianLengkap) ||
    normalizeUnboxingStage(c.unboxingStage) === 'full_unboxing_sequence';
  const unitFullUnik = new Set<number>();
  for (const baris of scoredMatrix) {
    for (const c of baris || []) if (kandidatFull(c)) unitFullUnik.add(c.unitId);
  }
  const adaSurplusFull = unitFullUnik.size > 1;
  // Gelombang 12 reservasi tier >= 2: merek acuan adalah merek slot
  // utama (slot hook sering tidak membawa merekDisebut sendiri).
  const indeksUtamaBeam = peranPerSlot.indexOf('pengenalan_utama');
  const merekUtamaBeam =
    (indeksUtamaBeam >= 0 ? slots[indeksUtamaBeam].merekDisebut : null) ??
    merekRevealUtama;
  const unitTierReservasiUnik = new Set<number>();
  for (const baris of scoredMatrix) {
    for (const c of baris || []) {
      if (tierRevealUtamaKandidat(c, merekUtamaBeam) >= 2) {
        unitTierReservasiUnik.add(c.unitId);
      }
    }
  }
  const adaSurplusTierReservasi = unitTierReservasiUnik.size > 1;
  // Gelombang 13: tingkat bukti kata kunci kandidat + reservasi bukti
  // langka. Unit satu-satunya pembukti kata kunci keras slot berikut
  // tidak boleh dihabiskan slot lain yang tidak membutuhkannya.
  const tingkatKataKunci = (c: T): number =>
    c.kataKunciStatus === 'terbukti'
      ? 2
      : c.kataKunciStatus === 'pendukung'
        ? 1
        : c.kataKunciStatus === 'belum_ada'
          ? 0
          : typeof c.kataKunciTingkat === 'number'
            ? Math.max(0, Math.min(2, Math.round(c.kataKunciTingkat)))
            : 0;
  const buktiKerasPerSlot: Array<Set<number>> = slots.map((m, j) => {
    const set = new Set<number>();
    if (m.kataKunciKekuatan !== 'keras') return set;
    for (const c of scoredMatrix[j] || []) {
      if (!c.isUnusable && !c.sceneForbidden && tingkatKataKunci(c) >= 2) {
        set.add(c.unitId);
      }
    }
    return set;
  });
  const nSlots = slots.length;
  if (nSlots === 0) {
    return {
      chosenPerSlot: [],
      overlapReuseCount: 0,
      nonOverlappingSliceReuseCount: 0,
      unusableFallbackSlots: [],
      pengenalanFallbackSlots: [],
      pengenalanPeranPerSlot: [],
      revealUtamaFallbackSlots: [],
      poolGateFallbackSlots: [],
      adeganBerulangSlots: [],
      kataKunciGapSlots: [],
    };
  }

  const targetRoleFloor = enforceRoleQuota ? Math.max(1, Math.floor(nSlots * 0.4)) : 0;
  const softRoleCap = enforceRoleQuota ? Math.max(1, Math.ceil(nSlots * 0.58)) : nSlots;

  interface PlacedInterval {
    videoId: number;
    startSec: number;
    endSec: number;
    unitId: number;
    dhash?: string | null;
    sceneKey?: string | null;
    kunciSumber?: string | null;
    holdGroupId?: string | null;
  }

  interface BeamState {
    score: number;
    indices: number[];
    usedUnits: Map<number, number>;
    usedIntervals: PlacedInterval[];
    lastEndByVideo: Map<number, number>;
    lastSegmentIndex: number | null;
    maxUnboxingRank: number;
    lastShot: string | null;
    lastVideoId: number | null;
    lastRole: string | null;
    demoUsed: number;
    detailUsed: number;
    lastLuma: number | null;
    lastWarmth: number | null;
    lastMotionDir: string | null;
    recentVideos: number[];
    recentBins: string[];
    /** Varian/warna dominan yang sudah mapan dari slot sebelumnya. */
    varianMapan: string | null;
    maxAnchorRank: number;
    /** Gelombang 8: meta kemasan/produk slot pengenalan terpilih. */
    kemasanPengenalan: Record<string, unknown> | null;
    /** Gelombang 10: jumlah branch emergency/bentrok di beam ini. */
    bentrokCount: number;
    /** Slot utama reveal sudah terpenuhi penuh tier 3 (terbungkus/full bermerek). */
    utamaFullTerpenuhi: boolean;
    utamaTerpenuhi: boolean;
  }

  let beams: BeamState[] = [
    {
      score: 0,
      indices: [],
      usedUnits: new Map(),
      usedIntervals: [],
      lastEndByVideo: new Map(),
      lastSegmentIndex: null,
      maxUnboxingRank: 0,
      lastShot: null,
      lastVideoId: null,
      lastRole: null,
      demoUsed: 0,
      detailUsed: 0,
      lastLuma: null,
      lastWarmth: null,
      lastMotionDir: null,
      recentVideos: [],
      recentBins: [],
      varianMapan: null,
      maxAnchorRank: -1,
      kemasanPengenalan: null,
      bentrokCount: 0,
      utamaFullTerpenuhi: false,
      utamaTerpenuhi: false,
    },
  ];

  const checkCollision = (
    cand: T,
    beam: BeamState
  ): { collides: boolean; overlapAmount: number; nearTimeDist: number; adjacentDup: boolean } => {
    const useCnt = beam.usedUnits.get(cand.unitId) || 0;
    const candEnd = cand.startSec + cand.durationSec;
    // Unit panjang yang diiris disjoint bukan adegan berulang;
    // identitas adegan dijaga sceneKey/full sequence + jendela.
    let collides = !antiUlang && useCnt > 0 && !cand.holdGroupId;
    let overlapAmount = 0;
    let adjacentDup = false;
    let minTimeDist = Infinity;
    const lastIdx = beam.usedIntervals.length - 1;

    for (let k = 0; k < beam.usedIntervals.length; k++) {
      const prev = beam.usedIntervals[k];
      if (antiUlang) {
        const jCand: JendelaSumber = {
          videoId: cand.videoId, kunciSumber: cand.kunciSumber ?? null,
          mulai: cand.startSec, durasi: cand.durationSec,
          unitId: cand.unitId, sceneKey: cand.sceneKey ?? null,
          dhash: cand.dhash ?? null, holdGroupId: cand.holdGroupId ?? null,
        };
        const jPrev: JendelaSumber = {
          videoId: prev.videoId, kunciSumber: prev.kunciSumber ?? null,
          mulai: prev.startSec, durasi: prev.endSec - prev.startSec,
          unitId: prev.unitId, sceneKey: prev.sceneKey ?? null,
          dhash: prev.dhash ?? null, holdGroupId: prev.holdGroupId ?? null,
        };
        const hasilBentrok = bentrokJendela(jCand, jPrev, {
          bufferCelahDetik: safetyBufferSec,
        });
        if (hasilBentrok.bentrok) {
          collides = true;
          if (k === lastIdx) adjacentDup = true;
        }
        overlapAmount += hasilBentrok.overlapDetik;
        if (Number.isFinite(hasilBentrok.celahDetik) && hasilBentrok.celahDetik >= 0) {
          if (hasilBentrok.celahDetik < minTimeDist) minTimeDist = hasilBentrok.celahDetik;
        }
        continue;
      }
      if (cand.videoId === prev.videoId) {
        const rawOv = Math.max(0, Math.min(candEnd, prev.endSec) - Math.max(cand.startSec, prev.startSec));
        overlapAmount += rawOv;
        const ovBuf =
          Math.min(candEnd + safetyBufferSec, prev.endSec) -
          Math.max(cand.startSec - safetyBufferSec, prev.startSec);
        if (ovBuf > 0.02) {
          collides = true;
          if (k === lastIdx) adjacentDup = true;
        }
        const dist =
          cand.startSec >= prev.endSec
            ? cand.startSec - prev.endSec
            : prev.startSec >= candEnd
              ? prev.startSec - candEnd
              : 0;
        if (dist < minTimeDist) minTimeDist = dist;
      }
      if (cand.dhash && prev.dhash) {
        const hd = dHashHammingDistanceHex(cand.dhash, prev.dhash);
        if (hd !== null && hd <= 8) {
          collides = true;
          if (k === lastIdx) adjacentDup = true;
        }
      }
    }
    return { collides, overlapAmount, nearTimeDist: minTimeDist, adjacentDup };
  };

  const unusableFallbackSlots: number[] = [];
  const pengenalanFallbackSlots: number[] = [];
  const poolGateFallbackSlots: number[] = [];

  for (let i = 0; i < nSlots; i++) {
    const rawCands = scoredMatrix[i] || [];
    if (rawCands.length === 0) continue;
    const slotMeta = slots[i];
    const usableCands = rawCands.filter((c) => {
      if (c.isUnusable || c.sceneForbidden) return false;
      if (
        strictAffiliateGate &&
        !slotMeta.allowProductAbsent &&
        c.hasProductVisible === false &&
        !c.isBrandHero
      ) {
        return false;
      }
      return true;
    });
    const nonUnusableOnly = usableCands.length > 0 ? usableCands : rawCands.filter((c) => !c.isUnusable && !c.sceneForbidden);
    // Hard-gate strict 4-anchor slots: exclude contract-failing / contradictory clips
    // whenever ANY matching candidate exists in the unified Scene Library.
    const contractValidOnly =
      slotMeta.isCorePillar || slotMeta.isPriorityHeroSlot
        ? nonUnusableOnly.filter((c) => !c.hardContradiction && !c.unmatchedVisualGap)
        : nonUnusableOnly.filter((c) => !c.hardContradiction);
    // Syarat keras anchor (Gelombang 2): gate menentukan, bukan bonus kecil.
    // Kandidat gagal syarat keras disingkirkan selama ada kandidat lolos —
    // ketajaman/gerakan tidak bisa mengalahkan kegagalan kontrak anchor.
    const hardGateStrict = Boolean(slotMeta.hardGateStrict);
    const hardGatePassing = hardGateStrict
      ? nonUnusableOnly.filter((c) => c.hardGatePass !== false && !c.hardContradiction)
      : [];
    // Gelombang 7: gerbang bukti maksud — kandidat gagal bukti maksud
    // (mis. klausa membuktikan dijawab produk diam) disingkirkan selama
    // ada kandidat yang lolos bukti maksud.
    const buktiLolosPool = nonUnusableOnly.filter(
      (c) => c.buktiMaksudLolos !== false && !c.hardContradiction
    );
    const adaBuktiLolos = nonUnusableOnly.some((c) => c.buktiMaksudLolos === true);
    const poolSetelahBukti =
      adaBuktiLolos && buktiLolosPool.length > 0 ? buktiLolosPool : nonUnusableOnly;
    const hardGatePassingBukti = hardGatePassing.filter(
      (c) => !adaBuktiLolos || c.buktiMaksudLolos !== false
    );
    const contractValidBukti = contractValidOnly.filter(
      (c) => !adaBuktiLolos || c.buktiMaksudLolos !== false
    );
    // Gelombang 8: gerbang pengenalan produk. Slot solusi/pengenalan tidak
    // boleh dijawab produk dipakai model/detail/lainnya/merek-beda selama
    // ada kandidat lolos pengenalan (terbungkus/dibuka/reveal/kemasan
    // bermerek + merek cocok). Panduan visual eksplisit lain dihormati
    // lewat isSlotPengenalanProduk; kill-switch productIntroAktif=false.
    const peranSlot = peranPerSlot[i];
    const slotPengenalanLama =
      slotMeta.productIntroAktif !== false &&
      (slotMeta.slotPengenalanProduk ??
        isSlotPengenalanProduk({
          pillar: slotMeta.pillar,
          anchorType: slotMeta.anchorType,
          maksud: slotMeta.maksudKlausa,
          indeks: slotMeta.slotIndex ?? i,
          teks: slotMeta.narrationText,
          visualDirection: slotMeta.visualDirection,
          segmen_subtype: slotMeta.segmenSubtype,
          segmen_nama: slotMeta.segmenNama,
        }));
    // Gelombang 10: gerbang keras pengenalan hanya slot utama reveal.
    // Lanjutan boleh detail curiosity/close-up/demo awal sesuai klausa.
    const slotPengenalan = revealAktif
      ? slotMeta.productIntroAktif !== false && peranSlot === 'pengenalan_utama'
      : slotPengenalanLama;
    const slotLanjutan =
      revealAktif &&
      slotMeta.productIntroAktif !== false &&
      peranSlot === 'pengenalan_lanjutan';
    // Metadata lama (cache sebelum Gelombang 8) tanpa nilai pengenalan:
    // flag unboxing/reveal/keadaan pengenalan tetap bukti lolos, selama
    // bukan merek beda dan bukan produk dipakai/detail eksplisit.
    const lolosPengenalanLegacy = (c: T) =>
      c.pengenalanLolos == null &&
      c.merekStatus !== 'beda' &&
      !c.isProductInUse &&
      (Boolean(c.keadaanProduk && isKeadaanPengenalan(c.keadaanProduk as never)) ||
        normalizeUnboxingStage(c.unboxingStage) !== 'none' ||
        Boolean(c.isUnboxingReveal));
    const pengenalanLolosPool = slotPengenalan
      ? nonUnusableOnly.filter(
          (c) =>
            (c.pengenalanLolos === true || lolosPengenalanLegacy(c)) &&
            !c.hardContradiction &&
            // Gelombang 11: label lolos basi tidak menyelamatkan
            // produk yang sudah dipakai (kecuali full sequence) atau
            // merek terbaca beda.
            c.merekStatus !== 'beda' &&
            !(c.isProductInUse && !kandidatFull(c))
        )
      : [];
    const adaPengenalanLolos = pengenalanLolosPool.length > 0;
    if (slotPengenalan && !adaPengenalanLolos) {
      // Fallback hanya bila nol kandidat lolos, dan wajib terflag QC —
      // jangan diam-diam lolos seolah shot unboxing/merek tersedia.
      pengenalanFallbackSlots.push(i);
    }
    let allMatrixCands = adaPengenalanLolos
      ? pengenalanLolosPool
      : hardGatePassingBukti.length > 0
        ? hardGatePassingBukti
        : contractValidBukti.length > 0
          ? contractValidBukti
          : poolSetelahBukti.length > 0
            ? poolSetelahBukti
            : hardGatePassing.length > 0
              ? hardGatePassing
        : contractValidOnly.length > 0
          ? contractValidOnly
          : nonUnusableOnly.length > 0
            ? nonUnusableOnly
            : rawCands;
    // Gelombang 12 gerbang bertingkat slot utama: tier 3 penuh
    // (terbungkus bermerek / full bermerek) > tier 2 (nametag/baru
    // dibuka bermerek, sealed tanpa merek, full tanpa merek) >
    // tier 1 lolos lain. Pool dibatasi tier tertinggi yang ada agar
    // shot persis terbungkus bermerek tidak kalah skor demo/detail.
    const merekSlotUtama = slotMeta.merekDisebut ?? merekUtamaBeam;
    if (revealAktif && peranSlot === 'pengenalan_utama' && adaPengenalanLolos) {
      const tierTerbaik = Math.max(
        ...pengenalanLolosPool.map((c) =>
          tierRevealUtamaKandidat(c, merekSlotUtama)
        )
      );
      if (tierTerbaik > 0) {
        allMatrixCands = pengenalanLolosPool.filter(
          (c) => tierRevealUtamaKandidat(c, merekSlotUtama) === tierTerbaik
        );
      }
    }
    // Reservasi Gelombang 12: kandidat tier >= 2 dicadangkan untuk
    // slot utama. Hook/slot sebelum utama tidak boleh menghabiskannya
    // selama ada kandidat lain; slot lanjutan hanya dibatasi bila
    // tidak ada surplus tier >= 2 (satu-satunya shot reveal).
    const indeksUtama = indeksUtamaBeam;
    if (
      revealAktif &&
      indeksUtama >= 0 &&
      peranSlot !== 'pengenalan_utama' &&
      slotMeta.productIntroAktif !== false &&
      (i < indeksUtama || (slotLanjutan && !adaSurplusTierReservasi))
    ) {
      const tanpaReservasi = allMatrixCands.filter(
        (c) => tierRevealUtamaKandidat(c, merekUtamaBeam) < 2
      );
      if (tanpaReservasi.length > 0) allMatrixCands = tanpaReservasi;
    }
    // Gelombang 13 gerbang kata kunci keras: pool dibatasi adegan
    // pembukti (terbukti) selama tersedia; tanpa terbukti, pendukung
    // terdekat; tanpa keduanya semua kandidat + flag gap jujur.
    // Kata kunci lunak tidak membatasi pool (bonus skor saja).
    const kataKeras = slotMeta.kataKunciKekuatan === 'keras';
    if (kataKeras) {
      const terbuktiPool = nonUnusableOnly.filter(
        (c) => tingkatKataKunci(c) >= 2 && !c.hardContradiction
      );
      const pendukungPool = nonUnusableOnly.filter(
        (c) => tingkatKataKunci(c) >= 1 && !c.hardContradiction
      );
      if (terbuktiPool.length > 0) {
        // Irisan dengan pool gerbang lain bila tidak mengosongkan;
        // bukti kata kunci keras menang atas gerbang lunak lain.
        const irisan = allMatrixCands.filter((c) => tingkatKataKunci(c) >= 2);
        allMatrixCands = irisan.length > 0 ? irisan : terbuktiPool;
      } else if (pendukungPool.length > 0) {
        const irisan = allMatrixCands.filter((c) => tingkatKataKunci(c) >= 1);
        allMatrixCands = irisan.length > 0 ? irisan : pendukungPool;
      }
      // Reservasi bukti langka slot keras berikutnya.
      const unitReservasiKata = new Set<number>();
      for (let j = i + 1; j < nSlots; j++) {
        if (slots[j].kataKunciKekuatan !== 'keras') continue;
        if (slots[j].kataKunciUtamaId && slots[j].kataKunciUtamaId === slotMeta.kataKunciUtamaId) continue;
        if (buktiKerasPerSlot[j].size === 1) {
          for (const u of buktiKerasPerSlot[j]) unitReservasiKata.add(u);
        }
      }
      if (unitReservasiKata.size > 0) {
        const tanpa = allMatrixCands.filter((c) => !unitReservasiKata.has(c.unitId));
        if (tanpa.length > 0) allMatrixCands = tanpa;
      }
    } else {
      // Slot bukan keras tidak menghabiskan satu-satunya pembukti
      // kata kunci keras slot berikutnya selama ada kandidat lain.
      const unitReservasiKata = new Set<number>();
      for (let j = i + 1; j < nSlots; j++) {
        if (slots[j].kataKunciKekuatan !== 'keras') continue;
        if (buktiKerasPerSlot[j].size === 1) {
          for (const u of buktiKerasPerSlot[j]) unitReservasiKata.add(u);
        }
      }
      if (unitReservasiKata.size > 0) {
        const tanpa = allMatrixCands.filter((c) => !unitReservasiKata.has(c.unitId));
        if (tanpa.length > 0) allMatrixCands = tanpa;
      }
    }
    // Honest shortage policy: NEVER silently hide a missing-class or contradictory slot.
    // Flag it in unusableFallbackSlots whenever no contract-valid candidate exists.
    // Slot anchor ketat tanpa satu pun kandidat lolos syarat keras dinyatakan gap,
    // bukan dipaksa diam-diam seolah valid.
    if (
      nonUnusableOnly.length === 0 ||
      (slotPengenalan && !adaPengenalanLolos) ||
      (hardGateStrict && hardGatePassing.length === 0) ||
      (contractValidOnly.length === 0 && (slotMeta.isCorePillar || slotMeta.isPriorityHeroSlot))
    ) {
      unusableFallbackSlots.push(i);
    }

    let futureHeroSlots = 0;
    for (let j = i + 1; j < nSlots; j++) {
      if (slots[j].isPriorityHeroSlot) futureHeroSlots++;
    }
    // Polaritas yang dibutuhkan slot berikutnya: jangan rebut satu-satunya
    // event demo/payoff/masalah untuk slot yang intent-nya berbeda.
    const intentPolarity = (intent?: string | null): string | null =>
      intent === 'pain_state'
        ? 'problem'
        : intent === 'demonstration' || intent === 'macro_proof'
          ? 'process'
          : intent === 'payoff_state'
            ? 'payoff'
            : null;
    const currentPolarity = intentPolarity(slotMeta.clauseIntent);
    const futureNeededPolarities = new Set(
      slots.slice(i + 1).map((m) => intentPolarity(m.clauseIntent)).filter(Boolean) as string[]
    );

    const bannedRaw =
      params.bannedUnitsPerSlot instanceof Map
        ? params.bannedUnitsPerSlot.get(i)
        : params.bannedUnitsPerSlot?.[i];
    const bannedUnits = new Set<number>(
      bannedRaw instanceof Set ? [...bannedRaw] : bannedRaw || []
    );
    const anchorRank =
      slotMeta.anchorType === 'HOOK' ? 0
      : slotMeta.anchorType === 'SOLUSI_PRODUK' ? 1
      : slotMeta.anchorType === 'DETAIL_PRODUK' ? 2
      : slotMeta.anchorType === 'CTA' ? 3 : -1;
    const nextBeams: BeamState[] = [];
    for (const beam of beams) {
      const cleanAll: Array<{ cand: T; candIdx: number }> = [];
      for (let cIdx = 0; cIdx < allMatrixCands.length; cIdx++) {
        const cand = allMatrixCands[cIdx];
        if (bannedUnits.has(cand.unitId)) continue;
        const col = checkCollision(cand, beam);
        if (!col.collides) cleanAll.push({ cand, candIdx: rawCands.indexOf(cand) });
      }
      const cleanEntries: Array<{ cand: T; candIdx: number }> = [];
      const perVideo = new Map<number, number>();
      const perShot = new Map<string, number>();
      const multiVideo = new Set(cleanAll.map((e) => e.cand.videoId)).size > 1;
      const multiShot = new Set(cleanAll.map((e) => e.cand.shotType)).size > 1;
      for (const e of cleanAll) {
        if (cleanEntries.length >= topBranch) break;
        const v = perVideo.get(e.cand.videoId) || 0;
        const sh = perShot.get(e.cand.shotType) || 0;
        if ((multiVideo && v >= 2) || (multiShot && sh >= 4)) continue;
        cleanEntries.push(e);
        perVideo.set(e.cand.videoId, v + 1);
        perShot.set(e.cand.shotType, sh + 1);
      }
      for (const e of cleanAll) {
        if (cleanEntries.length >= topBranch) break;
        if (!cleanEntries.includes(e)) cleanEntries.push(e);
      }

      // Gelombang 10: pool bersih kosong -> lebarkan pool turunkan
      // gate satu tingkat SEBELUM memakai ulang adegan. Shot
      // kedua-terbaik yang berbeda + flag fallback lebih baik
      // daripada adegan berulang.
      let branchPool: Array<{ cand: T; candIdx: number; emergency: boolean; overlapAmount: number; poolGate: boolean }> =
        cleanEntries.length > 0
          ? cleanEntries.map((e) => ({ ...e, emergency: false, overlapAmount: 0, poolGate: false }))
          : [];
      if (branchPool.length === 0 && antiUlang && !slotMeta.callbackEksplisit) {
        const lebarPool = [...nonUnusableOnly, ...rawCands.filter((c) => !c.isUnusable && !c.sceneForbidden)]
          .filter((cand, idx, arr) => arr.indexOf(cand) === idx && !bannedUnits.has(cand.unitId));
        const bersihSemua = lebarPool.filter(
          (cand) => !checkCollision(cand, beam).collides
        );
        // Gelombang 13: pelebaran anti-ulang tetap menghormati tingkat
        // bukti kata kunci keras tertinggi yang bersih tersedia.
        const bersihTingkat =
          slotMeta.kataKunciKekuatan === 'keras' && bersihSemua.length > 0
            ? bersihSemua.filter(
                (cand) =>
                  tingkatKataKunci(cand) ===
                  Math.max(...bersihSemua.map((c) => tingkatKataKunci(c)))
              )
            : bersihSemua;
        const bersihLebar = bersihTingkat
          .sort((a, b) => b.score - a.score)
          .slice(0, topBranch);
        if (bersihLebar.length > 0) {
          if (!poolGateFallbackSlots.includes(i)) poolGateFallbackSlots.push(i);
          branchPool = bersihLebar.map((cand) => ({
            cand, candIdx: rawCands.indexOf(cand), emergency: false, overlapAmount: 0, poolGate: true,
          }));
        }
      }
      if (branchPool.length === 0) {
        branchPool = allMatrixCands
          .filter((cand) => !bannedUnits.has(cand.unitId))
          .map((cand) => {
            const col = checkCollision(cand, beam);
            return { cand, candIdx: rawCands.indexOf(cand), col };
          })
          .sort((a, b) => {
            if (a.col.adjacentDup !== b.col.adjacentDup) return a.col.adjacentDup ? 1 : -1;
            if (Math.abs(a.col.overlapAmount - b.col.overlapAmount) > 0.12) {
              return a.col.overlapAmount - b.col.overlapAmount;
            }
            const aUse = beam.usedUnits.get(a.cand.unitId) || 0;
            const bUse = beam.usedUnits.get(b.cand.unitId) || 0;
            if (aUse !== bUse) return aUse - bUse;
            return b.cand.score - a.cand.score;
          })
          .slice(0, Math.min(topBranch, allMatrixCands.length))
          .map((e) => ({
            cand: e.cand,
            candIdx: e.candIdx,
            emergency: true,
            overlapAmount: e.col.overlapAmount,
            poolGate: false,
          }));
      }

      for (const { cand, candIdx, emergency, overlapAmount, poolGate } of branchPool) {
        const useCnt = beam.usedUnits.get(cand.unitId) || 0;
        let adj = cand.score;
        const candEnd = cand.startSec + cand.durationSec;

        if (strictAffiliateGate && cand.isUnusable) {
          adj -= 2.5;
        }
        if (strictAffiliateGate && !slotMeta.allowProductAbsent && cand.hasProductVisible === false && !cand.isBrandHero) {
          adj -= 1.6;
        }
        if (cand.hardContradiction) {
          adj -= 1.8;
        } else if (cand.unmatchedVisualGap && (slotMeta.isCorePillar || slotMeta.isPriorityHeroSlot)) {
          adj -= 0.85;
        }
        // Penalti menentukan untuk kegagalan syarat keras anchor: jauh di atas
        // bonus tajam/bergerak/kontinuitas mana pun di beam ini.
        if (slotMeta.hardGateStrict && cand.hardGatePass === false) {
          adj -= 1.35;
        }
        // Gelombang 6: bukti visual + puncak di dalam jendela menentukan;
        // ekor sesudah puncak dan adegan terlarang tidak boleh menang.
        if (cand.sceneForbidden) adj -= 3;
        if (typeof cand.evidenceScore === 'number') adj += cand.evidenceScore * 0.3;
        if (cand.peakInsideWindow === true) adj += slotMeta.pillar === 'hook' ? 0.22 : 0.12;
        if (cand.peakInsideWindow === false) adj -= 0.18;
        if (typeof cand.tailRatio === 'number' && cand.tailRatio > 0.25) adj -= cand.tailRatio * 0.5;
        // Gelombang 7: bukti maksud klausa menentukan, bukan hiasan skor.
        if (typeof cand.buktiMaksudSkor === 'number') adj += cand.buktiMaksudSkor * 0.35;
        if (cand.buktiMaksudLolos === false) adj -= 0.9;
        // Gelombang 13: bukti kata kunci menentukan di beam juga
        // (keras terbukti bonus besar, belum_ada penalti besar;
        // lunak hanya bonus kecil, tidak pernah menggugurkan).
        if (slotMeta.kataKunciKekuatan === 'keras') {
          const tingkat = tingkatKataKunci(cand);
          if (tingkat >= 2) adj += 0.65 + Math.max(0, Math.min(1, cand.kataKunciSkor ?? 0.85)) * 0.35;
          else if (tingkat === 1) adj += 0.12;
          else adj -= 0.95;
        } else if (slotMeta.kataKunciKekuatan === 'lunak') {
          const tingkat = tingkatKataKunci(cand);
          if (tingkat >= 2) adj += 0.22;
          else if (tingkat === 1) adj += 0.08;
        }
        // Reservasi lunak bukti langka (<=2 pembukti) slot keras berikut.
        if (
          !(slotMeta.kataKunciKekuatan === 'keras') &&
          useCnt === 0
        ) {
          for (let j = i + 1; j < nSlots; j++) {
            if (slots[j].kataKunciKekuatan !== 'keras') continue;
            if (
              buktiKerasPerSlot[j].size > 0 &&
              buktiKerasPerSlot[j].size <= 2 &&
              buktiKerasPerSlot[j].has(cand.unitId)
            ) {
              adj -= 0.85;
              break;
            }
          }
        }
        // Konsistensi varian warna: warna disebut narasi/panduan adalah
        // syarat keras; peralihan varian setelah mapan kena penalti keras
        // (kecuali showcase CTA / teks menyebut varian lain). Ketajaman
        // kandidat tidak boleh menukar warna produk di tengah video.
        const varianEval = penaltiVarianKonsistensi({
          varianMapan: beam.varianMapan,
          variantKeyKandidat: cand.variantKey,
          warnaDominanProduk: cand.warnaDominanProduk,
          varianLabel: cand.varianLabel,
          hasColorVariants: cand.hasColorVariants,
          anchorType: slotMeta.anchorType,
          pillar: slotMeta.pillar,
          teksSlot: [slotMeta.narrationText || '', slotMeta.visualDirection || ''],
          warnaDisebut: slotMeta.warnaDisebut,
          izinkanVarianLain: slotMeta.izinkanVarianLain,
        });
        adj += varianEval.delta;

        // Gelombang 8: prioritas keadaan + merek cocok adalah skor kuat di
        // slot pengenalan; merek beda adalah kontradiksi, bukan sekadar
        // kalah tajam. Di luar slot pengenalan, merek beda tetap dihukum
        // ringan agar produk salah merek tidak menyusup.
        const skorPengenalan = normalisasiSkorPengenalan(cand.pengenalanSkor);
        if (slotPengenalan) {
          if (skorPengenalan != null) adj += skorPengenalan * 1.0;
          if (cand.pengenalanLolos === true) adj += 0.5;
          else if (cand.pengenalanLolos === false) adj -= 1.1;
          if (cand.keadaanProduk && isKeadaanPengenalan(cand.keadaanProduk as never)) {
            adj +=
              (prioritasKeadaanPengenalan(cand.keadaanProduk as never) / 4) *
              0.22 *
              Math.max(0.3, Math.min(1, cand.keadaanKeyakinan ?? 0.7));
          }
          if (cand.merekStatus === 'cocok') adj += 0.8;
          else if (cand.merekStatus === 'beda') adj -= 1.6;
          else if (cand.merekStatus === 'tidak_terbaca' && slotMeta.merekDisebut) adj -= 0.5;
        } else if (cand.merekStatus === 'beda' && slotMeta.productIntroAktif !== false) {
          adj -= 0.6;
        }
        // Gelombang 12: bonus tier >= 2 HANYA slot utama; kandidat
        // reservasi (terbungkus bermerek/full/nametag bermerek/sealed)
        // di bukan-utama dihukum besar selama utama belum terpenuhi
        // penuh, terutama hook/slot sebelum utama.
        const tierCand =
          revealAktif && slotMeta.productIntroAktif !== false
            ? tierRevealUtamaKandidat(cand, merekUtamaBeam)
            : 0;
        if (tierCand >= 2) {
          if (peranSlot === 'pengenalan_utama') {
            adj += tierCand === 3 ? 1.7 : 1.05;
          } else if (
            !beam.utamaFullTerpenuhi &&
            (i < indeksUtamaBeam ||
              (peranSlot === 'pengenalan_lanjutan' &&
                !adaSurplusTierReservasi) ||
              (kandidatFull(cand) && !adaSurplusFull))
          ) {
            adj -= 2.6;
          } else if (peranSlot === 'pengenalan_lanjutan') {
            adj -= 0.7;
          } else {
            adj -= 0.45;
          }
        }
        if (slotLanjutan) {
          // Lanjutan menyesuaikan klausa: pengenalan tetap dihargai,
          // detail/demo awal tidak dihukum seperti slot utama.
          if (skorPengenalan != null) adj += skorPengenalan * 0.35;
          if (cand.merekStatus === 'beda') adj -= 1.2;
        }
        if (poolGate) adj -= 0.35;
        // Kesinambungan kemasan slot pengenalan -> slot berikut: warna/
        // varian yang eksplisit beda dari kemasan yang diperkenalkan kena
        // penalti/kontradiksi (di atas konsistensi varian mapan biasa).
        if (
          beam.kemasanPengenalan &&
          slotMeta.productIntroAktif !== false &&
          (cand.warnaDominanProduk || cand.varianLabel || cand.variantKey || cand.keadaanProduk)
        ) {
          const kesinambungan = normalisasiKesinambunganKemasan(
            cekKesinambunganKemasan(beam.kemasanPengenalan as never, {
              keadaan_produk: cand.keadaanProduk || null,
              merek_terbaca: cand.merekTerbaca || null,
              warna_dominan_produk: cand.warnaDominanProduk || null,
              varian_label: cand.varianLabel || null,
              variantKey: cand.variantKey || null,
              has_color_variants: cand.hasColorVariants || false,
            } as never)
          );
          adj += kesinambungan.delta;
        }

        if (emergency) {
          const col = checkCollision(cand, beam);
          // Penalti emergency jauh di atas bonus pengenalan mana pun:
          // beam emergency tidak boleh menang atas beam bersih.
          const ovPen = antiUlang
            ? strictNoReuse ? 3.2 : 2.4
            : overlapAmount > 0.08 ? (strictNoReuse ? 0.95 : 0.65) : 0.15;
          adj -= ovPen * Math.max(1, useCnt);
          if (col.adjacentDup) adj -= 0.72;
          if (Number.isFinite(col.nearTimeDist) && col.nearTimeDist > 0) {
            adj += Math.min(0.18, col.nearTimeDist * 0.03);
          }
        }

        if (
          cand.polarity &&
          cand.polarity !== 'neutral' &&
          futureNeededPolarities.has(cand.polarity) &&
          currentPolarity !== cand.polarity &&
          useCnt === 0
        ) {
          adj -= 0.85;
        }

        if (heroUnitIds.has(cand.unitId) && useCnt === 0) {
          if (slotMeta.isPriorityHeroSlot) {
            adj += 0.16;
          } else if (futureHeroSlots > 0 && (cand.proofScore ?? 60) < 74) {
            adj -= 0.24;
          }
        }

        // 4-Part Panduan Visual Story-Arc Prioritization:
        // 1. Hook -> Scroll-stopper
        // 2. Solusi produk -> First reveal / unboxing / sealed package + brand label
        // 3. Penjelasan produk -> Close-up / macro detail / features & benefits
        // 4. Penutup / CTA -> Product worn/used comfortably or color/size variants
        if (slotMeta.pillar === 'hook') {
          if (cand.isScrollStopper || cand.unitPillar === 'hook') adj += 0.16;
        } else if (slotMeta.pillar === 'solusi_produk') {
          const unboxRankCur = unboxingStageOrderRank(cand.unboxingStage);
          if ((unboxRankCur > 0 || cand.isUnboxingReveal) && peranSlot !== 'bukan_pengenalan') adj += 0.18;
          if (cand.isBrandHero && peranSlot === 'pengenalan_utama') adj += 0.16;
        } else if (slotMeta.pillar === 'penjelasan_produk') {
          if (cand.isMacroDetail || (slotMeta.preferDetail && cand.shotType === 'close-up')) {
            adj += 0.16;
          }
        } else if (slotMeta.pillar === 'penutup') {
          if (cand.hasColorVariants) adj += 0.2;
          if (cand.isProductInUse || cand.isClosingHero || cand.isPackingHero) adj += 0.16;
        }

        // Story-arc pillar protection: reserve brand-hero / closing-hero / macro-detail assets for their core slots
        if (slotMeta.isCorePillar && typeof cand.pillarFitScore === 'number') {
          adj += cand.pillarFitScore * 0.24;
        } else if (!slotMeta.isCorePillar && futureHeroSlots > 0 && useCnt === 0) {
          if (cand.isBrandHero || cand.isClosingHero) {
            adj -= 0.14;
          }
        }

        // Chronological Monotonicity & Unboxing Stage Sequence Enforcement
        const curUnboxRank = unboxingStageOrderRank(cand.unboxingStage);
        if (enforceChronological && curUnboxRank > 0 && beam.maxUnboxingRank > 0) {
          if (curUnboxRank >= beam.maxUnboxingRank) {
            adj += 0.14;
          } else if (curUnboxRank < beam.maxUnboxingRank - 0.1) {
            // Penalize showing sealed_package AFTER opening_process/product_reveal!
            adj -= 0.42;
          }
        }

        const prevEndSameVid = beam.lastEndByVideo.get(cand.videoId);
        const sameSegmentAsPrev =
          slotMeta.segmentIndex != null &&
          beam.lastSegmentIndex != null &&
          slotMeta.segmentIndex === beam.lastSegmentIndex;
        const isProcessOrUnboxingPillar =
          slotMeta.pillar === 'solusi_produk' || slotMeta.pillar === 'penjelasan_produk';
        let isChronologicalSameVideoContinuation = false;

        if (enforceChronological && prevEndSameVid != null && !slotMeta.allowBackwardJump) {
          if (cand.startSec >= prevEndSameVid - 0.15) {
            isChronologicalSameVideoContinuation = true;
            // Smooth forward chronological storytelling inside same source clip
            adj += isProcessOrUnboxingPillar || sameSegmentAsPrev ? 0.14 : 0.06;
          } else if (cand.startSec < prevEndSameVid - 0.65) {
            // Backward jump in time on the same video clip
            if (isProcessOrUnboxingPillar || sameSegmentAsPrev) {
              adj -= 0.28;
            } else if (slotMeta.pillar !== 'penutup') {
              adj -= 0.12;
            }
          }
        }

        const isStrictDetailRun =
          slotMeta.pillar === 'penjelasan_produk' && Boolean(slotMeta.preferDetail);
        const isCoreNarrationSlot = Boolean(slotMeta.isCorePillar);

        if (beam.lastShot && beam.lastShot === cand.shotType) {
          const sameShotPen = isStrictDetailRun
            ? 0.04
            : cand.shotType === 'close-up'
              ? 0.1
              : 0.07;
          adj -= sameShotPen;
        } else if (beam.lastShot && beam.lastShot !== cand.shotType) {
          const tightVsWide =
            (beam.lastShot === 'close-up' && cand.shotType !== 'close-up') ||
            (beam.lastShot !== 'close-up' && cand.shotType === 'close-up');
          adj += (slotMeta.isOpeningMicroCut ? 0.18 : 0.07) + (tightVsWide ? 0.07 : 0);
        }

        if (beam.lastLuma != null && cand.lumaAvg != null && Math.abs(beam.lastLuma - cand.lumaAvg) > 0.3) {
          adj -= 0.11;
        }
        if (beam.lastWarmth != null && cand.warmthScore != null && Math.abs(beam.lastWarmth - cand.warmthScore) > 0.48) {
          adj -= 0.08;
        }
        if (beam.lastMotionDir && cand.motionDirection) {
          if (
            (beam.lastMotionDir === 'left' && cand.motionDirection === 'right') ||
            (beam.lastMotionDir === 'right' && cand.motionDirection === 'left') ||
            (beam.lastMotionDir === 'push_in' && cand.motionDirection === 'pull_out')
          ) {
            adj -= 0.1;
          } else if (
            beam.lastMotionDir === cand.motionDirection &&
            beam.lastMotionDir !== 'static' &&
            beam.lastMotionDir !== 'erratic'
          ) {
            adj += 0.04;
          }
        }

        // Video rotation penalty must never break strong narration/chronological single-take sequences
        let sameVideoPen = isCoreNarrationSlot
          ? slotMeta.isOpeningMicroCut
            ? 0.34
            : 0.1
          : slotMeta.isOpeningMicroCut
            ? 0.56
            : 0.2;
        if (isChronologicalSameVideoContinuation && (isProcessOrUnboxingPillar || sameSegmentAsPrev)) {
          sameVideoPen *= 0.25;
        }
        if (beam.lastVideoId !== null && beam.lastVideoId === cand.videoId && videoCount > 1) {
          adj -= sameVideoPen;
        } else if (videoCount > 2 && beam.recentVideos.slice(-2).includes(cand.videoId)) {
          adj -= isCoreNarrationSlot ? 0.06 : 0.12;
        }
        if (beam.recentBins.slice(-3).includes(cand.binKey)) {
          adj -= isCoreNarrationSlot ? 0.07 : 0.13;
        }
        if (hasDetailAndDemo && beam.lastRole && cand.role && beam.lastRole === cand.role) {
          const alignsWithSlotMode =
            (slotMeta.preferDetail && cand.role === 'detail') ||
            (slotMeta.preferDemo && cand.role === 'demo');
          if (!alignsWithSlotMode) {
            adj -= slotMeta.isOpeningMicroCut ? 0.38 : 0.14;
          } else if (!isCoreNarrationSlot) {
            adj -= 0.04;
          }
        }
        if (enforceRoleQuota) {
          const boost = isCoreNarrationSlot ? 0.08 : 0.18;
          const pen = isCoreNarrationSlot ? 0.08 : 0.16;
          if (cand.role === 'demo') {
            if (beam.demoUsed < targetRoleFloor) adj += beam.detailUsed > beam.demoUsed ? boost : boost * 0.75;
            else if (beam.demoUsed >= softRoleCap) adj -= pen;
          } else if (cand.role === 'detail') {
            if (beam.detailUsed < targetRoleFloor) adj += beam.demoUsed > beam.detailUsed ? boost : boost * 0.75;
            else if (beam.detailUsed >= softRoleCap) adj -= pen;
          }
        }
        if (slotMeta.isSegmentSwitch && beam.lastVideoId !== null && beam.lastVideoId !== cand.videoId) {
          adj += 0.08;
        }

        if (anchorRank >= 0 && beam.maxAnchorRank > anchorRank) {
          adj -= 0.3 * (beam.maxAnchorRank - anchorRank);
        }
        const nextUsed = new Map(beam.usedUnits);
        nextUsed.set(cand.unitId, useCnt + 1);
        const nextLastEndByVideo = new Map(beam.lastEndByVideo);
        const prevVidEnd = nextLastEndByVideo.get(cand.videoId) ?? 0;
        nextLastEndByVideo.set(cand.videoId, Math.max(prevVidEnd, candEnd));

        nextBeams.push({
          score: beam.score + adj,
          indices: [...beam.indices, candIdx],
          usedUnits: nextUsed,
          usedIntervals: [
            ...beam.usedIntervals,
            {
              videoId: cand.videoId,
              startSec: cand.startSec,
              endSec: candEnd,
              unitId: cand.unitId,
              dhash: cand.dhash,
              sceneKey: cand.sceneKey ?? null,
              kunciSumber: cand.kunciSumber ?? null,
              holdGroupId: cand.holdGroupId ?? null,
            },
          ],
          lastEndByVideo: nextLastEndByVideo,
          lastSegmentIndex: slotMeta.segmentIndex ?? beam.lastSegmentIndex,
          maxUnboxingRank: Math.max(beam.maxUnboxingRank, curUnboxRank),
          lastShot: cand.shotType,
          lastVideoId: cand.videoId,
          lastRole: cand.role || null,
          demoUsed: beam.demoUsed + (cand.role === 'demo' ? 1 : 0),
          detailUsed: beam.detailUsed + (cand.role === 'detail' ? 1 : 0),
          lastLuma: cand.lumaAvg ?? null,
          lastWarmth: cand.warmthScore ?? null,
          lastMotionDir: cand.motionDirection ?? null,
          recentVideos: [...beam.recentVideos, cand.videoId].slice(-3),
          recentBins: [...beam.recentBins, cand.binKey].slice(-3),
          varianMapan: varianEval.varianMapanBerikutnya,
          maxAnchorRank: Math.max(beam.maxAnchorRank, anchorRank),
          bentrokCount: beam.bentrokCount + (emergency ? 1 : 0),
          // Utama terpenuhi PENUH = tier 3 (terbungkus bermerek atau
          // full bermerek), bukan hanya full sequence.
          utamaFullTerpenuhi:
            beam.utamaFullTerpenuhi ||
            (peranSlot === 'pengenalan_utama' &&
              tierRevealUtamaKandidat(cand, merekUtamaBeam) === 3),
          utamaTerpenuhi:
            beam.utamaTerpenuhi ||
            (peranSlot === 'pengenalan_utama' && cand.pengenalanLolos === true),
          kemasanPengenalan: slotPengenalan
            ? {
                keadaan_produk: cand.keadaanProduk || null,
                merek_terbaca: cand.merekTerbaca || null,
                warna_dominan_produk: cand.warnaDominanProduk || null,
                varian_label: cand.varianLabel || null,
                variantKey: cand.variantKey || null,
                has_color_variants: cand.hasColorVariants || false,
              }
            : beam.kemasanPengenalan,
        });
      }
    }

    // Gelombang 10 emergency global: ada beam bersih -> branch
    // emergency beam lain dibuang, berapa pun skornya. strictNoReuse
    // adalah larangan keras branch bertabrakan selama ada yang bersih.
    let kandidatBeam = nextBeams;
    if (antiUlang && kandidatBeam.length > 0) {
      const minBentrok = Math.min(...kandidatBeam.map((b) => b.bentrokCount));
      if (minBentrok === 0) {
        kandidatBeam = kandidatBeam.filter((b) => b.bentrokCount === 0);
      } else if (strictNoReuse) {
        kandidatBeam = kandidatBeam.filter((b) => b.bentrokCount === minBentrok);
      }
    }
    kandidatBeam.sort((a, b) => b.score - a.score);
    beams = kandidatBeam.slice(0, beamWidth);
  }

  const bestBeam = beams[0];
  const seenUnit = new Map<number, number>();
  const placedByVideo = new Map<number, Array<[number, number]>>();
  const fallbackSet = new Set(unusableFallbackSlots);
  let overlapReuseCount = 0;
  let nonOverlappingSliceReuseCount = 0;

  const chosenPerSlot = slots.map((_, i) => {
    const rawCands = scoredMatrix[i] || [];
    const candIdx = Math.max(0, Math.min(rawCands.length - 1, bestBeam?.indices[i] ?? 0));
    const candidate = rawCands[candIdx];
    const sliceCountForUnit = (seenUnit.get(candidate.unitId) || 0) + 1;
    seenUnit.set(candidate.unitId, sliceCountForUnit);

    const existingIntervals = placedByVideo.get(candidate.videoId) || [];
    const ovSec = existingIntervals.reduce(
      (acc, [ra, rb]) =>
        acc +
        Math.max(
          0,
          Math.min(candidate.startSec + candidate.durationSec, rb) -
            Math.max(candidate.startSec, ra)
        ),
      0
    );
    const overlapReuse = ovSec > 0.12;
    if (overlapReuse) {
      overlapReuseCount++;
    } else if (existingIntervals.length > 0) {
      nonOverlappingSliceReuseCount++;
    }
    placedByVideo.set(candidate.videoId, [
      ...existingIntervals,
      [candidate.startSec, candidate.startSec + candidate.durationSec],
    ]);

    return {
      candidate,
      candidateIndex: candIdx,
      overlapReuse,
      sliceCountForUnit,
      ...(fallbackSet.has(i) || candidate.isUnusable ? { usedUnusableFallback: true } : {}),
    };
  });

  const adeganBerulangSlots = chosenPerSlot
    .map((c, i) => (c.overlapReuse ? i : -1))
    .filter((i) => i >= 0);
  const revealUtamaFallbackSlots = revealAktif
    ? peranPerSlot
        .map((peran, i) => {
          if (peran !== 'pengenalan_utama') return -1;
          const cand = chosenPerSlot[i]?.candidate;
          if (!cand) return i;
          const lolosPenuh =
            tierRevealUtamaKandidat(cand, merekUtamaBeam) === 3 &&
            cand.pengenalanLolos !== false;
          return lolosPenuh ? -1 : i;
        })
        .filter((i) => i >= 0)
    : [];
  const kataKunciGapSlots = slots
    .map((m, i) => {
      if (m.kataKunciKekuatan !== 'keras') return -1;
      const cand = chosenPerSlot[i]?.candidate;
      return !cand || tingkatKataKunci(cand) < 2 ? i : -1;
    })
    .filter((i) => i >= 0);
  return {
    chosenPerSlot,
    overlapReuseCount,
    nonOverlappingSliceReuseCount,
    unusableFallbackSlots,
    pengenalanFallbackSlots,
    pengenalanPeranPerSlot: peranPerSlot,
    revealUtamaFallbackSlots,
    poolGateFallbackSlots,
    adeganBerulangSlots,
    kataKunciGapSlots,
  };
}

/**
 * Shared Pro Vision prompt for Local Contact-Sheet / Video inspection so Local Mode
 * reaches editorial parity with Server Mode (strict rejection of empty/idle/no-product moments).
 */
export function buildUnifiedLocalVisionPrompt(params: {
  productName?: string | null;
  filename: string;
  durationSec: number;
  briefContext?: string | null;
  tileMappingText?: string | null;
}): string {
  const { productName, filename, durationSec, briefContext, tileMappingText } = params;
  const contextLine = briefContext ? `\nKonteks Brief & Hook/Bukti Kampanye: ${briefContext.slice(0, 240)}` : '';
  const mapLine = tileMappingText
    ? `\nGambar contact sheet adaptif ini menyusun momen klip "${filename}" (durasi ${durationSec.toFixed(1)}s) secara kronologis.\nPemetaan waktu tiap kotak: ${tileMappingText}`
    : `\nBerikut frame kronologis dari klip "${filename}" (durasi ${durationSec.toFixed(1)}s).`;

  return `Kamu adalah Kepala Sutradara & Analis Visual Affiliate profesional untuk produk "${productName || 'produk affiliate'}".${contextLine}${mapLine}

Evaluasi visual klip dan SETIAP rentang waktu kronologisnya secara ketat agar ZERO adegan kosong / tanpa produk / tanpa aktivitas masuk ke video hasil edit:
1. Tingkat klip keseluruhan:
- media_role: "detail" (close-up produk/kemasan/tekstur/tangan), "demo" (orang memakai/memperagakan produk, before/after, talking head), atau "hybrid" (keduanya).
- shot_type: "close-up" | "medium" | "wide" | "action".
- visual_summary: deskripsi padat akurat Bahasa Indonesia maks 12 kata tentang apa yang terjadi.
- has_product_visible: boolean true jika produk/kemasan/bahan tampak nyata di klip, false jika tidak ada produk.
- has_meaningful_activity: boolean true jika ada demonstrasi, pemakaian, ekspresi, peragaan, atau sorotan produk bermakna; false jika hanya ruangan kosong/meja kosong/diam menunggu/orang berjalan ke kamera.
- empty_moment_type: TEPAT SATU dari "none" | "empty_background" | "empty_transition" | "camera_setup_walk" | "idle_waiting" | "blur_black_blocked".
- usable: WAJIB false jika seluruh klip berupa kamar/ruangan/meja kosong, momen transisi kosong / whip-pan / geser kamera tanpa subjek, tidak ada produk DAN tidak ada aktivitas, blur parah, gelap total, lantai, atau orang sekadar berjalan menyalakan/mematikan kamera / menaruh tripod.
- unusable_reason: alasan singkat jika usable=false (kosongkan "" jika usable=true).
- is_scroll_stopper: boolean true jika klip punya visual penarik perhatian kuat (ekspresi kaget/keluhan, gerakan cepat kontras, before-after mencolok, model masuk frame langsung beraksi, atau close-up dramatis) yang mampu menghentikan scroll pada 1.5 detik pertama (Hook).
- scroll_stop_score: angka 0.0-1.0 seberapa kuat 1.5 detik pertama momen ini menghentikan scroll audiens (0.8-1.0 untuk aksi/ekspresi/kontras sangat kuat).
- scroll_stop_reason: alasan singkat 3-7 kata jika is_scroll_stopper=true (kosongkan "" jika false).
- visible_text_ocr: daftar 0-8 teks merek, nama produk, varian, label kemasan, atau name tag yang benar-benar terbaca jelas.
- brand_visibility_score: angka 0.0-1.0 seberapa fokus & terbaca kemasan/label/merek (>=0.7 jika tampak jelas).
- is_packaging_hero: boolean true jika menampakkan kemasan produk utuh, label, atau merek yang cocok untuk segmen SOLUSI / kenalin produk.
- brand_focus_box: {x,y,w,h} rasio 0..1 kotak posisi label/kemasan/merek utama jika terlihat jelas, atau null.
- warna_dominan_produk: warna dominan produk yang BENAR-BENAR terlihat di klip (mis. "abu-abu", "navy", "hitam", "krem"), atau "" jika produk tidak terlihat / beberapa warna tampil setara. Jangan menebak dari nama produk atau brief.
- varian_label: label varian bebas yang terbaca/terlihat jelas (mis. "abu muda", "navy", "ukuran L"), atau "" jika tidak diketahui.
- keadaan_produk: TEPAT SATU dari 7 golongan keadaan produk yang BENAR-BENAR terlihat: "terbungkus" (produk masih di dalam kemasan/segel/plastik, belum dibuka) | "dikeluarkan" (produk sedang/baru dikeluarkan dari kotak/kemasan, belum dipakai) | "baru_dibuka" (tangan/model sedang/baru membuka kemasan/segel) | "merek_ditunjukkan" (merek/nametag/label ditunjuk/didekatkan sampai terbaca jelas, belum dipakai) | "dipakai_model" (produk sudah dipakai/dikenakan/digunakan model) | "detail_bahan" (close-up bagian/tekstur/jahitan/fitur produk, bukan pengenalan utuh) | "lainnya" (tidak masuk golongan di atas / produk tidak terlihat). Jangan menebak dari nama produk; nilai dari frame.
- keadaan_produk_keyakinan: angka 0.0-1.0 keyakinan golongan keadaan_produk.
- merek_terbaca: teks merek PERSIS seperti terbaca di kemasan/label/nametag (mis. "Lumina"), atau "" jika merek tidak terbaca jelas. Jangan mengisi dari brief/nama produk bila tidak terbaca.
- label_bukti_visual: array id snake_case bukti visual yang BENAR-BENAR terlihat di klip ini, hanya dari yang terbukti frame, mis. "detail_bahan" (kain/bahan jarak dekat diraba/ditunjukkan), "detail_jahitan" (jahitan/stitching jarak dekat), "detail_tekstur", "kemasan_utuh_bermerek" (produk masih terbungkus utuh dengan teks merek terbaca), "kemasan_ditunjukkan", "unboxing_dibuka", "model_kaki_jenjang" (model memakai celana, kaki penuh terlihat), "model_memakai_celana", "karet_pinggang", "kantong_ditunjukkan", "resleting_ditunjukkan", "kancing_ditunjukkan", "tali_serut", "pilihan_warna", "gestur_keranjang" (tangan menunjuk kiri bawah/keranjang), "warna_<warna>" (mis. "warna_navy"). Kosongkan [] bila tidak ada yang benar-benar terlihat; JANGAN menebak dari nama produk/brief, dan jangan isi label hanya karena ada close-up/model/kain tanpa bukti spesifiknya.
- brand_focus_box WAJIB kotak bbox merek/label itu sendiri (bukan seluruh produk/model) bila merek terlihat, atau null.

2. Daftar sub_events kronologis (2-6 event terpisah sesuai contact sheet):
Setiap objek di array sub_events wajib berisi:
- start_frac, end_frac (0.0-1.0)
- apex_start_frac, apex_end_frac (0.0-1.0 rentang bersih momen puncak gerakan/ekspresi/produk terbaik, WAJIB bebas dari momen transisi kosong, geser kamera, atau tepi setup)
- event_label (deskripsi konkret 3-7 kata bahasa Indonesia)
- content_category ("detail_produk" | "demo_pemakaian" | "masalah" | "hasil" | "kemasan" | "broll")
- shot_type ("close-up" | "medium" | "wide" | "action")
- human_presence ("none" | "hands_or_fingers_only" | "half_body" | "full_body")
- polarity ("problem" | "process" | "payoff" | "neutral")
- affiliate_pillar ("hook" | "solusi_produk" | "penjelasan_produk" | "penutup")
  * hook: visual kuat, dinamis/unik/kontras yang menghentikan scroll.
  * solusi_produk: momen unboxing/pembukaan produk (produk masih terbungkus -> proses dibuka -> produk & identitas merek/label terlihat pertama kali).
  * penjelasan_produk: close-up detail bagian penting (tekstur, bahan, jahitan, komponen) atau demo fungsi nyata.
  * penutup: closing yang menampilkan produk saat sedang digunakan ATAU pilihan warna/varian yang tersedia.
- activity_phase ("entry_approach" | "active_process" | "climax_peak" | "exit_winddown"):
  * entry_approach: model masuk ke frame, mendekati kamera, mengambil produk, atau bersiap menunjukkannya ke audiens (PRIORITAS).
  * active_process: demonstrasi, pemakaian, unboxing, atau penjelasan aktif berlangsung.
  * climax_peak: puncak aksi/reaksi/reveal paling kuat.
  * exit_winddown: model meninggalkan frame, berjalan menjauh, menaruh produk karena selesai, atau hendak mematikan kamera (WAJIB usable=false!).
- unboxing_stage ("sealed_package" | "opening_process" | "product_reveal" | "full_unboxing_sequence" | "none"):
  * sealed_package: produk masih terbungkus/tersegel di kotak/kemasan.
  * opening_process: proses tangan/model sedang membuka kemasan/segel.
  * product_reveal: produk pertama kali dikeluarkan/terlihat utuh beserta merek/labelnya.
  * full_unboxing_sequence: rangkaian lengkap dari terbungkus -> dibuka -> produk & merek terlihat.
  * none: bukan adegan unboxing.
- fit_roles (array mis. ["opening", "before_problem", "demo_pemakaian", "produk_hero", "after_result", "closing"])
- has_product_visible (boolean)
- has_meaningful_activity (boolean)
- empty_moment_type ("none" | "empty_background" | "empty_transition" | "camera_setup_walk" | "idle_waiting" | "blur_black_blocked")
- usable (WAJIB false untuk exit_winddown / model meninggalkan frame / mau matikan kamera / segmen transisi kosong / geser kamera / tanpa produk & tanpa aktivitas / blur / gelap!)
- unusable_reason (string)
- is_scroll_stopper, is_packaging_hero, is_unboxing_reveal, is_packing_hero, is_product_in_use, has_color_variants (boolean; has_color_variants HANYA true jika >=2 warna/varian produk terlihat bersamaan dalam event ini, bukan karena produk punya varian lain di luar frame)
- warna_dominan_produk (string warna dominan produk yang terlihat dalam event ini, mis. "abu-abu" / "navy" / "hitam"; "" jika produk tidak terlihat atau beberapa warna tampil setara; jangan menebak dari nama produk)
- varian_label (string label varian bebas yang terbaca/terlihat, mis. "abu muda" / "navy" / "ukuran L"; "" jika tidak diketahui)
- keadaan_produk (TEPAT SATU: "terbungkus" | "dikeluarkan" | "baru_dibuka" | "merek_ditunjukkan" | "dipakai_model" | "detail_bahan" | "lainnya" — nilai keadaan produk pada event ini saja; produk yang sudah dipakai model WAJIB "dipakai_model" meskipun mereknya terbaca, dan close-up bagian produk WAJIB "detail_bahan")
- keadaan_produk_keyakinan (0..1)
- merek_terbaca (string teks merek persis yang terbaca pada event ini, "" jika tidak terbaca; jangan menebak dari brief)
- label_bukti_visual (array id snake_case bukti yang BENAR-BENAR terlihat pada event ini saja, mis. ["detail_jahitan"], ["detail_bahan"], ["kemasan_utuh_bermerek"], ["model_kaki_jenjang"], ["karet_pinggang"], ["kantong_ditunjukkan"], ["warna_navy"], ["gestur_keranjang"]; [] bila tidak ada bukti spesifik — label klip tidak boleh diwariskan ke event yang tidak memperlihatkannya)
- brand_visibility_score (0..1), macro_detail_quality (0..1), scroll_stop_score (0..1)
- visible_parts (daftar 0-6 bagian spesifik produk yang tampak jelas, mis. ["jahitan", "kerah", "kancing", "tekstur_kain", "pipet", "label_merek", "pilihan_warna"])
- visible_text_ocr, visible_actions, visible_objects, visual_tags, anti_match_tags (array string)
- brand_focus_box ({x,y,w,h} | null: bbox merek/label/nametag itu sendiri bila terlihat, bukan seluruh produk/model)
- quality_score (1-100)

ATURAN KHUSUS DETAIL PRODUK & TEKSTUR (WAJIB DIPATUHI):
- Jika klip berupa close-up/makro produk fisik, permukaan bahan, motif, pola, jahitan, serat kain, ubin/keramik/tile/granit, komponen produk, atau kemasan yang TAJAM dan fokus (meskipun kamera hampir diam/panning pelan, TANPA orang, dan TANPA teks/label merek): WAJIB klasifikasikan sebagai media_role: "detail", content_category: "detail_produk", has_product_visible: true, has_meaningful_activity: true, empty_moment_type: "none", usable: true! Jangan pernah menandainya sebagai empty_background atau idle_waiting.
- "demo" dipakai jika terlihat orang/tangan aktif memakai, memasang, mengibas, mengoles, atau memperagakan fungsi/penggunaan produk secara nyata.

ATURAN MUTLAK: Hanya tandai usable=false untuk adegan benar-benar kosong tanpa produk (dinding/meja kosong), blur parah, gelap total, atau orang baru berjalan menyalakan/mematikan kamera. Kembalikan JSON valid.`;
}

export interface SubjectBoxLike {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AlignedSlotClipOffsetInput {
  unitStart: number;
  unitEnd: number;
  slotDuration: number;
  isOpeningHook: boolean;
  prosodySyncEnabled?: boolean;
  vocalStressRel?: number | null;
  isActionPeak?: boolean;
  apexStart?: number | null;
  apexEnd?: number | null;
  apexPeakT?: number | null;
  preRollStart?: number | null;
  peakMotionOffset?: number | null;
  peakSharpnessOffset?: number | null;
  gerakAwal?: number | null;
  preferActionOrDemo?: boolean;
}

export interface AlignedSlotClipOffsetResult {
  startOffset: number;
  apexSyncOffsetMs?: number;
}

/**
 * Shared Action-Apex <-> Vocal-Stress Alignment used by both Server & Local planners.
 * Synchronizes a clip's visual peak moment (`apex_peak_t` or `apex_start..apex_end`)
 * to land squarely on the narrator's emphasized word (`vocalStressRel`) while keeping
 * Opening Hook 0.15s pre-roll and classic pre-roll fallbacks intact.
 */
export function computeAlignedSlotClipOffset(
  input: AlignedSlotClipOffsetInput
): AlignedSlotClipOffsetResult {
  const unitStart = Number(input.unitStart || 0);
  const unitEnd = Math.max(unitStart + 0.25, Number(input.unitEnd || unitStart + 1));
  const unitDur = Math.max(0.25, unitEnd - unitStart);
  const butuh = Math.max(0.25, Number(input.slotDuration || 1));
  const prosodySync = input.prosodySyncEnabled !== false;
  const vocalStressRel =
    prosodySync &&
    typeof input.vocalStressRel === 'number' &&
    Number.isFinite(input.vocalStressRel) &&
    input.vocalStressRel > 0 &&
    input.vocalStressRel < butuh
      ? input.vocalStressRel
      : null;

  let startOffset = unitStart;
  let apexSyncOffsetMs: number | undefined;
  const maxSafeStart = Math.max(
    unitStart,
    unitEnd - Math.max(0.7, Math.min(butuh, unitDur * 0.78))
  );

  if (input.isOpeningHook) {
    const hookApex =
      input.apexStart != null
        ? input.apexStart
        : input.peakMotionOffset != null && input.peakMotionOffset > unitStart + 0.15
          ? input.peakMotionOffset
          : null;
    if (hookApex != null) {
      const preRoll015 = Math.max(unitStart, hookApex - 0.15);
      startOffset = Math.min(preRoll015, maxSafeStart);
    } else if (input.gerakAwal != null && input.gerakAwal < 0.25 && unitDur >= butuh + 0.45) {
      startOffset = Math.min(unitStart + 0.35, maxSafeStart);
    }
    startOffset = Number(
      Math.max(unitStart, Math.min(startOffset, unitEnd - Math.min(butuh, 0.25))).toFixed(4)
    );
    return { startOffset };
  }

  if (input.isActionPeak || (input.apexStart != null && input.apexEnd != null)) {
    const apexA = input.apexStart ?? input.peakMotionOffset ?? unitStart;
    const apexB = Math.max(apexA + 0.35, input.apexEnd ?? Math.min(unitEnd, apexA + 0.9));
    const apexDur = Math.max(0.25, apexB - apexA);
    const apexMoment = input.apexPeakT ?? Number(((apexA + apexB) * 0.5).toFixed(3));
    const preRoll =
      input.preRollStart != null ? input.preRollStart : Math.max(unitStart, apexA - 0.15);

    let choseStressAlign = false;
    if (vocalStressRel != null) {
      const latestAllowed = Math.max(unitStart, unitEnd - Math.min(butuh, unitDur));
      const desiredStart = Math.max(unitStart, Math.min(latestAllowed, apexMoment - vocalStressRel));
      const coversApex = desiredStart + butuh >= apexB - 0.14 && desiredStart <= apexA + 0.16;
      if (coversApex) {
        startOffset = desiredStart;
        choseStressAlign = true;
      }
    }

    if (!choseStressAlign) {
      if (preRoll >= unitStart && preRoll + butuh >= apexB - 0.08) {
        startOffset = Math.min(preRoll, maxSafeStart);
      } else if (butuh >= apexDur) {
        const leadMargin = Math.max(0.15, (butuh - apexDur) * 0.4);
        const centeredStart = apexA - leadMargin;
        const latestAllowed = Math.max(unitStart, unitEnd - Math.min(butuh, unitDur));
        startOffset = Math.max(unitStart, Math.min(latestAllowed, centeredStart));
      } else {
        const latestAllowed = Math.max(unitStart, unitEnd - Math.min(butuh, unitDur));
        startOffset = Math.max(unitStart, Math.min(latestAllowed, apexA - 0.15));
      }
    }

    startOffset = Number(
      Math.max(unitStart, Math.min(startOffset, unitEnd - Math.min(butuh, 0.25))).toFixed(4)
    );
    if (vocalStressRel != null) {
      apexSyncOffsetMs = Math.round(((startOffset + vocalStressRel) - apexMoment) * 1000);
    }
    return { startOffset, apexSyncOffsetMs };
  }

  if (input.preferActionOrDemo) {
    if (input.preRollStart != null && input.preRollStart > unitStart) {
      startOffset = Math.min(input.preRollStart, maxSafeStart);
    } else if (input.peakMotionOffset != null && input.peakMotionOffset > unitStart) {
      startOffset = Math.min(Math.max(unitStart, input.peakMotionOffset - 0.15), maxSafeStart);
    }
  } else if (input.peakSharpnessOffset != null && input.peakSharpnessOffset > unitStart) {
    startOffset = Math.min(input.peakSharpnessOffset, maxSafeStart);
  }

  return { startOffset: Number(startOffset.toFixed(4)) };
}

export function resolvePreferredUnitFocus(params: {
  brandFocusBox?: SubjectBoxLike | null;
  roiBox?: SubjectBoxLike | null;
  focusX?: number | null;
  focusY?: number | null;
}): {
  effectiveRoiBox?: SubjectBoxLike;
  focusX: number;
  focusY: number;
} {
  const { brandFocusBox, roiBox, focusX, focusY } = params;
  const effectiveRoiBox = brandFocusBox || roiBox || undefined;
  const anchorBox = brandFocusBox || (focusX == null || focusY == null ? roiBox : undefined);
  const resolvedX = anchorBox
    ? Number(Math.max(0.15, Math.min(0.85, anchorBox.x + anchorBox.w * 0.5)).toFixed(3))
    : Number(Math.max(0.1, Math.min(0.9, focusX ?? 0.5)).toFixed(3));
  const resolvedY = anchorBox
    ? Number(Math.max(0.15, Math.min(0.85, anchorBox.y + anchorBox.h * 0.5)).toFixed(3))
    : Number(Math.max(0.1, Math.min(0.9, focusY ?? 0.5)).toFixed(3));
  return {
    ...(effectiveRoiBox ? { effectiveRoiBox } : {}),
    focusX: resolvedX,
    focusY: resolvedY,
  };
}

const STRESS_STOPWORDS = new Set([
  'yang', 'dan', 'ini', 'itu', 'dengan', 'untuk', 'kalau', 'kalo', 'karena', 'jadi', 'bikin',
  'buat', 'dari', 'atau', 'juga', 'lagi', 'aja', 'udah', 'sudah', 'banget', 'saja', 'bisa',
  'pada', 'akan', 'nya', 'nih', 'tuh', 'loh', 'sih', 'dong', 'deh',
]);

const STRESS_ACTION_PROOF_RE =
  /\b(oles|semprot|tarik|tetes|usap|gosok|cuci|pakai|lihat|liat|buktikan|bukti|hasil|hasilnya|langsung|instan|ampuh|cerah|glowing|lembut|kencang|halus|bersih|promo|diskon|gratis|checkout|keranjang|klik|cek|stop|jangan|solusi|solusinya|kenalin|kemasan|botol|merek|label|varian|tekstur)\b/i;

export function extractVocalStressTimeFromTextAndTimings(params: {
  text: string;
  slotStart: number;
  slotEnd: number;
  wordTimings?: Array<{ kata: string; mulai: number; akhir: number }>;
  prosody200ms?: Array<{ t: number; rms: number; zcr?: number }>;
  productName?: string | null;
}): { vocalStressTime: number; vocalStressWord: string | null } {
  const start = Number(params.slotStart || 0);
  const end = Math.max(start + 0.25, Number(params.slotEnd || start + 1));
  const dur = end - start;
  const fallbackT = Number((start + dur * 0.42).toFixed(3));
  const words = (params.wordTimings && params.wordTimings.length > 0)
    ? params.wordTimings
    : String(params.text || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((w, idx, arr) => {
          const step = dur / Math.max(1, arr.length);
          return {
            kata: w,
            mulai: start + idx * step,
            akhir: start + (idx + 1) * step,
          };
        });

  if (words.length === 0) {
    return { vocalStressTime: fallbackT, vocalStressWord: null };
  }

  const brandTokens = new Set(
    String(params.productName || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3)
  );
  const winProsody = (params.prosody200ms || []).filter((p) => p.t >= start && p.t <= end);
  const avgRms = winProsody.length
    ? winProsody.reduce((a, b) => a + b.rms, 0) / winProsody.length
    : 0;

  let bestScore = -Infinity;
  let bestTime = fallbackT;
  let bestWord: string | null = null;

  for (let i = 0; i < words.length; i++) {
    const kw = words[i];
    const mid = (Number(kw.mulai) + Number(kw.akhir)) * 0.5;
    if (!Number.isFinite(mid) || mid <= start + 0.06 || mid >= end - 0.06) continue;
    const raw = String(kw.kata || '').trim();
    const clean = raw.toLowerCase().replace(/[^a-z0-9%]/g, '');
    if (!clean) continue;

    let score = 0;
    if (STRESS_ACTION_PROOF_RE.test(clean)) score += 3.2;
    if (brandTokens.has(clean)) score += 2.8;
    if (/[!?]/.test(raw)) score += 1.6;
    if (/\d/.test(clean)) score += 1.8;
    if (!STRESS_STOPWORDS.has(clean)) {
      score += Math.min(1.5, clean.length * 0.16);
    } else {
      score -= 1.4;
    }

    if (winProsody.length > 0 && avgRms > 0) {
      let nearestRms = avgRms;
      let nearestDist = Infinity;
      for (const p of winProsody) {
        const d = Math.abs(p.t - mid);
        if (d < nearestDist) {
          nearestDist = d;
          nearestRms = p.rms;
        }
      }
      score += Math.max(-0.8, Math.min(2.4, (nearestRms / avgRms - 1) * 3.0));
    }

    // Slight preference for middle clause cadence (avoid extreme very first/last 80ms)
    const relPos = (mid - start) / Math.max(0.2, dur);
    if (relPos >= 0.2 && relPos <= 0.78) score += 0.4;

    if (score > bestScore) {
      bestScore = score;
      bestTime = Number(Math.max(start + 0.08, Math.min(end - 0.08, mid)).toFixed(3));
      bestWord = raw.replace(/[.,!?;:"'()]+$/g, '') || clean;
    }
  }

  return { vocalStressTime: bestTime, vocalStressWord: bestWord };
}

export interface NarrationVisualModalityInput {
  spokenText: string;
  visualCue?: string | null;
  spokenTokens?: Iterable<string>;
  humanPresence?: 'none' | 'hands_or_fingers_only' | 'half_body' | 'full_body' | string | null;
  shotType?: string | null;
  contentCategory?: string | null;
  hasTalkingHead?: boolean | null;
  macroDetailQuality?: number | null;
  isPackagingHero?: boolean | null;
  visibleActions?: string[] | null;
  visibleObjects?: string[] | null;
  visualTags?: string[] | null;
  eventLabel?: string | null;
  visualSummary?: string | null;
}

export interface NarrationVisualModalityResult {
  deltaNorm: number;
  reason: string | null;
  matchedTokens: string[];
}

const MODALITY_FACE_SKIN_RE =
  /\b(wajah|muka|pipi|bibir|mata|alis|jerawat|flek|komedo|kusam|bruntusan|ekspresi|senyum|kaget|talking|ngomong)\b/i;
const MODALITY_WEARABLE_FIT_RE =
  /\b(dipakai|dikenakan|fitting|ootd|nyaman\s+dipakai|jatuh\s+kain|potongan|cutting|ukuran|size|pinggang|lengan|bahu|jalan|dipake)\b/i;
const MODALITY_HANDS_ACTION_RE =
  /\b(oles|semprot|tuang|tetes|tekan|pump|usap|gosok|pakai|pegang|buka|unboxing|coba|aplikasi|swatch|shake|kocok|cuci|bilas)\b/i;
const MODALITY_MACRO_TEXTURE_RE =
  /\b(tekstur|serat|jahitan|benang|pori|kandungan|komposisi|ingredients|formula|cair|kental|meresap|glossy|matte|makro|detail\s+halus|close\s*-?up)\b/i;
const MODALITY_PACKAGING_RE =
  /\b(kemasan|botol|jar|tube|box|kotak|dus|label|merek|brand|varian|segel|bpom|halal|netto|nametag)\b/i;

const ACTION_OBJECT_STOPWORDS = new Set([
  'yang', 'dan', 'atau', 'dengan', 'untuk', 'pada', 'dari', 'ini', 'itu', 'ada', 'bisa',
  'sudah', 'akan', 'lagi', 'sangat', 'banget', 'lebih', 'produk', 'klip', 'video', 'foto',
]);

function extractCleanTokens(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !ACTION_OBJECT_STOPWORDS.has(t));
}

/**
 * Shared Body-Zone / Modality & Action-Object Alignment Evaluator (Server + Local + Android).
 * Checks whether the candidate clip's human presence, shot scale, macro detail, and
 * observed visible_actions/visible_objects align with or contradict the spoken narration.
 */
export function evaluateNarrationVisualModalityMatch(
  input: NarrationVisualModalityInput
): NarrationVisualModalityResult {
  const spoken = String(input.spokenText || '').trim();
  const cue = String(input.visualCue || '').trim();
  const contextText = `${spoken} ${cue}`.trim();
  if (!contextText) {
    return { deltaNorm: 0, reason: null, matchedTokens: [] };
  }

  let delta = 0;
  const reasons: string[] = [];
  const hp = String(input.humanPresence || '').toLowerCase();
  const shot = String(input.shotType || '').toLowerCase();
  const cat = String(input.contentCategory || '').toLowerCase();
  const macroQ = Number(input.macroDetailQuality ?? 0);
  const hasPersonBody = hp === 'half_body' || hp === 'full_body' || Boolean(input.hasTalkingHead);
  const hasHands = hp === 'hands_or_fingers_only' || hasPersonBody;
  const isCloseShot = shot.includes('close') || shot.includes('macro') || cat === 'detail_produk' || macroQ >= 0.56;
  const isWideShot = shot.includes('wide') || hp === 'full_body';

  // 1. Face / Skin / Expression narration vs human presence
  if (MODALITY_FACE_SKIN_RE.test(contextText)) {
    if (hp === 'none') {
      delta -= 0.12;
      reasons.push('Narasi wajah/ekspresi kurang cocok dengan klip tanpa orang');
    } else if (hasPersonBody) {
      delta += 0.1;
      reasons.push('Wajah/ekspresi narator selaras');
    }
  }

  // 2. Wearable / Body Fit / OOTD narration vs body framing
  if (MODALITY_WEARABLE_FIT_RE.test(contextText)) {
    if (hp === 'none' || hp === 'hands_or_fingers_only') {
      delta -= 0.14;
      reasons.push('Narasi pemakaian di badan butuh shot tubuh');
    } else if (hp === 'full_body' || hp === 'half_body') {
      delta += 0.12;
      reasons.push('Framing tubuh selaras dengan narasi fitting/pemakaian');
    }
  }

  // 3. Tactile hands-on application narration vs hands/demo presence
  if (MODALITY_HANDS_ACTION_RE.test(contextText)) {
    if (hp === 'none' && cat !== 'demo_pemakaian' && !shot.includes('action')) {
      delta -= 0.08;
    } else if (hasHands || cat === 'demo_pemakaian' || shot.includes('action')) {
      delta += 0.09;
      reasons.push('Aksi tangan/demo selaras');
    }
  }

  // 4. Macro texture / ingredient narration vs wide vs close-up
  if (MODALITY_MACRO_TEXTURE_RE.test(contextText)) {
    if (isCloseShot) {
      delta += 0.12;
      reasons.push('Shot close-up/makro menonjolkan detail tekstur');
    } else if (isWideShot && macroQ < 0.35) {
      delta -= 0.11;
      reasons.push('Narasi tekstur/detail kurang kuat pada shot lebar');
    }
  }

  // 5. Packaging / brand readability cue
  if (MODALITY_PACKAGING_RE.test(contextText)) {
    if (input.isPackagingHero || cat === 'kemasan') {
      delta += 0.1;
    }
  }

  // 6. Direct visible_actions & visible_objects overlap with narration concept tokens
  const clauseTokSet = new Set<string>(
    input.spokenTokens ? Array.from(input.spokenTokens).map((t) => String(t).toLowerCase()) : extractCleanTokens(contextText)
  );
  if (clauseTokSet.size === 0) {
    extractCleanTokens(contextText).forEach((t) => clauseTokSet.add(t));
  }

  const structuredVisualTokens = new Set<string>([
    ...extractCleanTokens((input.visibleActions || []).join(' ')),
    ...extractCleanTokens((input.visibleObjects || []).join(' ')),
    ...extractCleanTokens((input.visualTags || []).join(' ')),
    ...extractCleanTokens(input.eventLabel || ''),
    ...extractCleanTokens(input.visualSummary || ''),
  ]);

  const matchedTokens: string[] = [];
  if (clauseTokSet.size > 0 && structuredVisualTokens.size > 0) {
    structuredVisualTokens.forEach((vTok) => {
      if (clauseTokSet.has(vTok)) {
        matchedTokens.push(vTok);
      }
    });
    if (matchedTokens.length > 0) {
      delta += Math.min(0.14, 0.05 + (matchedTokens.length - 1) * 0.035);
      reasons.push(`Objek/aksi cocok (${matchedTokens.slice(0, 3).join(', ')})`);
    }
  }

  const clamped = Number(Math.max(-0.24, Math.min(0.26, delta)).toFixed(4));
  return {
    deltaNorm: clamped,
    reason: reasons.length > 0 ? reasons[0] : null,
    matchedTokens: matchedTokens.slice(0, 6),
  };
}

/**
 * Snaps an editorial cut boundary to the nearest BGM beat within `maxShiftSec`
 * without violating minimum slot duration or cutting inside spoken speech when silence windows exist.
 */
export function snapCutTimeToBgmBeats(params: {
  cutTime: number;
  minTime: number;
  maxTime: number;
  beatsBgm: number[];
  silences?: Array<{ start: number; end: number }>;
  maxShiftSec?: number;
}): { time: number; snapped: boolean; beatTime?: number } {
  const { cutTime, minTime, maxTime, beatsBgm, silences = [], maxShiftSec = 0.22 } = params;
  if (!Array.isArray(beatsBgm) || beatsBgm.length === 0 || maxTime <= minTime) {
    return { time: Number(cutTime.toFixed(3)), snapped: false };
  }

  const currentInSilence = silences.find(
    (s) => s.end > s.start + 0.06 && cutTime >= s.start - 0.05 && cutTime <= s.end + 0.05
  );

  let bestBeat: number | null = null;
  let bestScore = Infinity;

  for (const rawBeat of beatsBgm) {
    const b = Number(rawBeat);
    if (!Number.isFinite(b) || b < minTime || b > maxTime) continue;
    const dist = Math.abs(b - cutTime);
    if (dist > maxShiftSec) continue;

    // If current boundary sits neatly inside a pause valley, do not push beat out of the valley unless beat is within 0.09s
    if (currentInSilence) {
      const stillInPause = b >= currentInSilence.start - 0.03 && b <= currentInSilence.end + 0.03;
      if (!stillInPause && dist > 0.09) continue;
    }

    const insideAnySilence = silences.some(
      (s) => s.end > s.start + 0.06 && b >= s.start - 0.02 && b <= s.end + 0.02
    );
    const weighted = dist - (insideAnySilence ? 0.04 : 0);
    if (weighted < bestScore) {
      bestScore = weighted;
      bestBeat = b;
    }
  }

  if (bestBeat === null) {
    return { time: Number(cutTime.toFixed(3)), snapped: false };
  }
  return {
    time: Number(bestBeat.toFixed(3)),
    snapped: true,
    beatTime: Number(bestBeat.toFixed(3)),
  };
}

export interface ApexOrJCutSfxTiming {
  timeSec: number;
  mode: 'apex_locked' | 'j_cut_anticipation';
}

/**
 * Aligns transition/accent SFX to a slot's visual action peak (`apex_peak_t`) when present near entry,
 * or applies an 80-120ms pre-reveal J-Cut anticipation so cuts feel crisp and intentional.
 */
export function resolveApexOrJCutSfxTiming(params: {
  cutTime: number;
  slotDur: number;
  sumberMulai?: number;
  sumberDurasi?: number;
  faktorSlowmo?: number;
  apexPeakT?: number | null;
  apexStart?: number | null;
  transitionIn?: string | null;
  contrastRole?: string | null;
  isOpeningCut?: boolean;
  sfxAdvanceSec?: number;
}): ApexOrJCutSfxTiming {
  const cutTime = Math.max(0, Number(params.cutTime) || 0);
  const slotDur = Math.max(0.25, Number(params.slotDur) || 1);
  const sStart = Math.max(0, Number(params.sumberMulai || 0));
  const slowmo = Math.max(1, Number(params.faktorSlowmo || 1));

  let peakOutRel: number | null = null;
  const rawPeak = params.apexPeakT ?? params.apexStart;
  if (typeof rawPeak === 'number' && Number.isFinite(rawPeak)) {
    const srcRel =
      rawPeak >= sStart - 0.05 &&
      (params.sumberDurasi == null || rawPeak <= sStart + Number(params.sumberDurasi) + 0.1)
        ? rawPeak - sStart
        : rawPeak;
    if (srcRel >= 0) {
      peakOutRel = srcRel * slowmo;
    }
  }

  if (
    !params.isOpeningCut &&
    peakOutRel !== null &&
    peakOutRel >= 0.07 &&
    peakOutRel <= Math.min(0.62, slotDur * 0.55)
  ) {
    const lead = Math.min(0.03, Math.max(0, Number(params.sfxAdvanceSec ?? 0.02)));
    return {
      timeSec: Number(Math.max(0, cutTime + peakOutRel - lead).toFixed(3)),
      mode: 'apex_locked',
    };
  }

  const isHeavyCut =
    params.isOpeningCut ||
    params.transitionIn === 'j_cut' ||
    params.contrastRole === 'climax_payoff' ||
    params.contrastRole === 'reversal';
  const anticipation = isHeavyCut ? 0.11 : 0.095; // 95-110ms pre-reveal J-Cut anticipation
  return {
    timeSec: Number(Math.max(0, cutTime - anticipation).toFixed(3)),
    mode: 'j_cut_anticipation',
  };
}

export interface TimelineInterval {
  start: number;
  end: number;
}

/**
 * Extracts VO speech silence/pause valleys (>= minGapSec) from word timestamps & inter-slot gaps.
 */
export function extractVoSilenceWindowsFromSlots(
  slots: Array<{
    mulai?: number;
    akhir?: number;
    kata?: Array<{ kata?: string; mulai?: number; akhir?: number }>;
  }>,
  totalDurationSec: number,
  minGapSec = 0.11
): TimelineInterval[] {
  const speechSpans: TimelineInterval[] = [];
  for (const s of slots) {
    const sStart = Math.max(0, Number(s.mulai) || 0);
    const sEnd = Math.max(sStart, Number(s.akhir) || sStart);
    if (Array.isArray(s.kata) && s.kata.length > 0) {
      for (const w of s.kata) {
        const ws = Number(w.mulai);
        const we = Number(w.akhir);
        if (Number.isFinite(ws) && Number.isFinite(we) && we > ws + 0.01) {
          speechSpans.push({ start: Math.max(0, ws), end: Math.min(totalDurationSec, we) });
        }
      }
    } else if (sEnd > sStart + 0.05) {
      // Reserve small trailing breath window at the end of a non-tokenized slot
      speechSpans.push({ start: sStart, end: Math.max(sStart + 0.05, sEnd - 0.12) });
    }
  }
  if (!speechSpans.length) {
    return totalDurationSec > minGapSec ? [{ start: 0, end: totalDurationSec }] : [];
  }

  speechSpans.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: TimelineInterval[] = [speechSpans[0]];
  for (let i = 1; i < speechSpans.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = speechSpans[i];
    if (cur.start <= prev.end + 0.04) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      merged.push({ ...cur });
    }
  }

  const silences: TimelineInterval[] = [];
  if (merged[0].start >= minGapSec) {
    silences.push({ start: 0, end: Number(merged[0].start.toFixed(3)) });
  }
  for (let i = 1; i < merged.length; i++) {
    const gapStart = merged[i - 1].end;
    const gapEnd = merged[i].start;
    if (gapEnd - gapStart >= minGapSec) {
      silences.push({
        start: Number(gapStart.toFixed(3)),
        end: Number(gapEnd.toFixed(3)),
      });
    }
  }
  const tailStart = merged[merged.length - 1].end;
  if (totalDurationSec - tailStart >= minGapSec) {
    silences.push({
      start: Number(tailStart.toFixed(3)),
      end: Number(totalDurationSec.toFixed(3)),
    });
  }
  return silences;
}

export interface SelectiveDiegeticWindow {
  start: number;
  end: number;
  gain: number;
  kind: 'asmr_apex' | 'ambient_duck';
}

/**
 * Computes Selective Diegetic ASMR gain windows inside a slot:
 * elevates clean tactile audio (-16..-12 dB => 0.16..0.25) strictly during `apex_start..apex_end`
 * when VO pauses/breathes, and ducks ambient noise everywhere else.
 */
export function computeSelectiveDiegeticWindows(params: {
  slotOutStart: number;
  slotOutEnd: number;
  sumberMulai?: number;
  sumberDurasi?: number;
  faktorSlowmo?: number;
  apexStart?: number | null;
  apexEnd?: number | null;
  apexPeakT?: number | null;
  apexTerdeteksi?: boolean;
  baseDiegeticGain?: number;
  voSilences?: TimelineInterval[];
  hasVo?: boolean;
}): SelectiveDiegeticWindow[] {
  const outStart = Math.max(0, Number(params.slotOutStart) || 0);
  const outEnd = Math.max(outStart, Number(params.slotOutEnd) || outStart);
  const outDur = outEnd - outStart;
  if (outDur < 0.18) return [];

  const slowmo = Math.max(1, Number(params.faktorSlowmo || 1));
  const sStart = Math.max(0, Number(params.sumberMulai || 0));

  let apexOutA: number | null = null;
  let apexOutB: number | null = null;

  if (
    typeof params.apexStart === 'number' &&
    typeof params.apexEnd === 'number' &&
    Number.isFinite(params.apexStart) &&
    Number.isFinite(params.apexEnd) &&
    params.apexEnd > params.apexStart + 0.05
  ) {
    const relA =
      params.apexStart >= sStart - 0.05 &&
      (params.sumberDurasi == null || params.apexStart <= sStart + Number(params.sumberDurasi) + 0.2)
        ? params.apexStart - sStart
        : params.apexStart;
    const relB =
      params.apexEnd >= sStart - 0.05 &&
      (params.sumberDurasi == null || params.apexEnd <= sStart + Number(params.sumberDurasi) + 0.4)
        ? params.apexEnd - sStart
        : params.apexEnd;
    apexOutA = Math.max(outStart, outStart + Math.max(0, relA) * slowmo);
    apexOutB = Math.min(outEnd, outStart + Math.max(0.15, relB) * slowmo);
  } else if (typeof params.apexPeakT === 'number' && Number.isFinite(params.apexPeakT)) {
    const relPeak =
      params.apexPeakT >= sStart - 0.05 ? params.apexPeakT - sStart : params.apexPeakT;
    const center = outStart + Math.max(0.15, relPeak * slowmo);
    apexOutA = Math.max(outStart, center - 0.28);
    apexOutB = Math.min(outEnd, center + 0.42);
  } else if (params.apexTerdeteksi) {
    apexOutA = outStart + outDur * 0.2;
    apexOutB = outStart + outDur * 0.72;
  }

  // Clamp or discard tiny/invalid apex range
  const hasApexWindow = apexOutA !== null && apexOutB !== null && apexOutB - apexOutA >= 0.14;
  const asmrGain = Number(
    Math.max(0.16, Math.min(0.25, Number(params.baseDiegeticGain || 0.21))).toFixed(3)
  );
  const ambientUnderVoGain = params.hasVo === false ? 0.09 : 0.032;

  if (!hasApexWindow || apexOutA === null || apexOutB === null) {
    return [
      {
        start: Number(outStart.toFixed(3)),
        end: Number(outEnd.toFixed(3)),
        gain: ambientUnderVoGain,
        kind: 'ambient_duck',
      },
    ];
  }

  const silences = params.voSilences || [];
  const asmrBoosts: SelectiveDiegeticWindow[] = [];

  if (params.hasVo === false || silences.length === 0) {
    asmrBoosts.push({
      start: Number(apexOutA.toFixed(3)),
      end: Number(apexOutB.toFixed(3)),
      gain: asmrGain,
      kind: 'asmr_apex',
    });
  } else {
    for (const sil of silences) {
      const ovA = Math.max(apexOutA, sil.start);
      const ovB = Math.min(apexOutB, sil.end);
      if (ovB - ovA >= 0.09) {
        asmrBoosts.push({
          start: Number(ovA.toFixed(3)),
          end: Number(ovB.toFixed(3)),
          gain: asmrGain,
          kind: 'asmr_apex',
        });
      }
    }
    // Even if VO is speaking continuously across the apex peak, preserve a gentle micro tactile swell
    if (asmrBoosts.length === 0) {
      asmrBoosts.push({
        start: Number(apexOutA.toFixed(3)),
        end: Number(apexOutB.toFixed(3)),
        gain: Number((asmrGain * 0.62).toFixed(3)), // ~0.12 - 0.15 (-18 dB)
        kind: 'asmr_apex',
      });
    }
  }

  return asmrBoosts;
}

export interface ManualSwapFeedbackRule {
  id: string;
  proyek_key?: string;
  created_at: string;
  peran_alur: string | null;
  clause_keywords: string[];
  rejected_video_id?: number;
  rejected_video_file?: string;
  rejected_event_label?: string;
  preferred_video_id?: number;
  preferred_video_file?: string;
  preferred_tags?: string[];
  preferred_shot_type?: string | null;
  weight?: number;
}

export function extractFeedbackKeywords(text?: string | null): string[] {
  return extractCleanTokens(text || '').slice(0, 8);
}

export function scoreCandidateWithManualFeedback(params: {
  rules: ManualSwapFeedbackRule[];
  clauseText?: string | null;
  peranAlur?: string | null;
  candidateVideoId?: number | null;
  candidateVideoFile?: string | null;
  candidateText?: string | null;
  candidateTags?: string[];
  candidateShotType?: string | null;
}): { delta: number; reason: string | null } {
  const { rules } = params;
  if (!Array.isArray(rules) || rules.length === 0) return { delta: 0, reason: null };

  const clauseTokSet = new Set(extractCleanTokens(params.clauseText || ''));
  const candFileLower = String(params.candidateVideoFile || '').toLowerCase();
  const candRoleLower = String(params.peranAlur || '').toLowerCase();
  const candTokSet = new Set([
    ...extractCleanTokens(params.candidateText || ''),
    ...(params.candidateTags || []).map((t) => String(t).toLowerCase().trim()).filter(Boolean),
  ]);

  let delta = 0;
  let bestReason: string | null = null;

  for (const rule of rules.slice(-40)) {
    const ruleRole = String(rule.peran_alur || '').toLowerCase();
    const roleMatch = !ruleRole || !candRoleLower || ruleRole === candRoleLower;
    let kwOverlap = 0;
    for (const kw of rule.clause_keywords || []) {
      if (clauseTokSet.has(kw)) kwOverlap++;
    }
    if (!roleMatch && kwOverlap === 0) continue;
    if (kwOverlap === 0 && (rule.clause_keywords || []).length >= 2) continue;

    const strength = Math.min(1.4, Math.max(0.5, Number(rule.weight ?? 1))) *
      (kwOverlap >= 2 ? 1.15 : kwOverlap === 1 ? 0.9 : 0.65);

    const prefFileLower = String(rule.preferred_video_file || '').toLowerCase();
    const rejFileLower = String(rule.rejected_video_file || '').toLowerCase();

    const matchesPrefFile =
      (prefFileLower && candFileLower && prefFileLower === candFileLower) ||
      (rule.preferred_video_id != null &&
        params.candidateVideoId != null &&
        Number(rule.preferred_video_id) === Number(params.candidateVideoId));
    const matchesRejFile =
      (rejFileLower && candFileLower && rejFileLower === candFileLower) ||
      (rule.rejected_video_id != null &&
        params.candidateVideoId != null &&
        Number(rule.rejected_video_id) === Number(params.candidateVideoId));

    if (matchesPrefFile) {
      delta += 0.13 * strength;
      bestReason = bestReason || `Preferensi swap user (${rule.preferred_video_file || 'klip'})`;
    } else if (matchesRejFile) {
      delta -= 0.12 * strength;
      bestReason = bestReason || `Hindari klip yang pernah diganti user`;
    }

    if (Array.isArray(rule.preferred_tags) && rule.preferred_tags.length > 0 && candTokSet.size > 0) {
      let tagHits = 0;
      for (const pt of rule.preferred_tags) {
        if (candTokSet.has(String(pt).toLowerCase())) tagHits++;
      }
      if (tagHits > 0) {
        delta += Math.min(0.08, tagHits * 0.035) * strength;
      }
    }

    if (
      rule.preferred_shot_type &&
      params.candidateShotType &&
      String(rule.preferred_shot_type).toLowerCase() === String(params.candidateShotType).toLowerCase()
    ) {
      delta += 0.03 * strength;
    }
  }

  return {
    delta: Number(Math.max(-0.18, Math.min(0.22, delta)).toFixed(4)),
    reason: bestReason,
  };
}

export interface PillarVisualAlignmentInput {
  slotPillar: 'hook' | 'solusi_produk' | 'penjelasan_produk' | 'penutup' | string;
  prefersMode?: 'detail' | 'demo' | 'any' | string;
  unitPillar?: string | null;
  shotType?: string | null;
  role?: string | null;
  contentCategory?: string | null;
  isScrollStopper?: boolean;
  isActionPeak?: boolean;
  isPackagingHero?: boolean;
  isUnboxingReveal?: boolean;
  isPackingHero?: boolean;
  isProductInUse?: boolean;
  hasColorVariants?: boolean;
  brandVisibilityScore?: number | null;
  macroDetailQuality?: number | null;
  motionScore?: number | null;
  sharpnessScore?: number | null;
  textBlob?: string | null;
  activityPhase?: ActivityTemporalPhase | string | null;
  unboxingStage?: UnboxingStage | string | null;
  /** Kelas adegan kanonis dari vision: HOOK | PRODUK_SOLUSI | DETAIL | CTA | BUANG. */
  sceneClass?: string | null;
}

export interface PillarVisualAlignmentResult {
  /** Normalized alignment delta in [-0.45, +0.55] */
  score: number;
  isStrongMatch: boolean;
  reason: string;
  missingRequirementHint?: string | null;
}

const COLOR_VARIANT_TEXT_RE =
  /\b(warna|color|colour|varian|variant|ukuran|size|pilihan|shade|swatch|koleksi|seri|model\s+lain|beberapa\s+(?:warna|ukuran|varian))\b/i;

/**
 * Shared 4-stage story-arc visual alignment evaluator.
 * Enforces priority visual accuracy for:
 * 1. Hook (scroll-stopper / dynamic action / contrast)
 * 2. Product Intro & Brand Identity (packaging hero / readable brand / unboxing reveal)
 * 3. Product Detail Explanation (sharp macro/close-up of key parts or clear function demo)
 * 4. Closing (product in active use OR available color/variant showcase / hero ready-to-buy)
 */
export function evaluatePillarVisualAlignment(
  input: PillarVisualAlignmentInput
): PillarVisualAlignmentResult {
  const pillar = String(input.slotPillar || 'penjelasan_produk');
  const shot = String(input.shotType || '').toLowerCase();
  const role = String(input.role || '').toLowerCase();
  const cat = String(input.contentCategory || '').toLowerCase();
  const brandVis = Number(input.brandVisibilityScore ?? 0);
  const macroQ = Number(input.macroDetailQuality ?? 0);
  const motion = Number(input.motionScore ?? 0.35);
  const sharp = Number(input.sharpnessScore ?? 0.45);
  const blob = String(input.textBlob || '');
  const hasVariantText = Boolean(input.hasColorVariants) || COLOR_VARIANT_TEXT_RE.test(blob);
  const isInUse =
    Boolean(input.isProductInUse) ||
    cat === 'demo_pemakaian' ||
    role === 'demo' ||
    /\b(dipakai|digunakan|memakai|menggunakan|pemakaian|demo|try\s*on)\b/i.test(blob);
  const actPhase = normalizeActivityTemporalPhase(input.activityPhase);
  const unboxStage = normalizeUnboxingStage(input.unboxingStage);

  let score = 0;
  let reason = '';
  let missingRequirementHint: string | null = null;

  if (actPhase === 'exit_winddown') {
    return {
      score: -0.45,
      isStrongMatch: false,
      reason: 'Kontradiksi: model meninggalkan frame / mengakhiri rekaman',
      missingRequirementHint: 'Butuh rekaman model masuk frame / aktif memegang produk, bukan berjalan pergi.',
    };
  }

  if (pillar === 'hook') {
    if (input.isScrollStopper || input.unitPillar === 'hook') {
      score += 0.3;
      reason = 'Hook scroll-stopper kuat';
    }
    if (actPhase === 'entry_approach') {
      score += 0.14;
      reason = reason || 'Model masuk frame / bersiap menunjukkan produk';
    }
    if (input.isActionPeak || motion >= 0.48) score += 0.14;
    if (shot === 'action' || role === 'demo') score += 0.08;
    if (!input.isScrollStopper && !input.isActionPeak && actPhase !== 'entry_approach' && motion < 0.2 && macroQ < 0.45) {
      score -= 0.24;
      reason = reason || 'Hook terlalu statis';
      missingRequirementHint = 'Butuh klip hook yang dinamis (model masuk frame, gerakan kontras, atau scroll-stopper).';
    }
  } else if (pillar === 'solusi_produk') {
    const hasUnboxingSeq =
      unboxStage === 'full_unboxing_sequence' ||
      unboxStage === 'opening_process' ||
      unboxStage === 'product_reveal' ||
      unboxStage === 'sealed_package' ||
      Boolean(input.isUnboxingReveal);

    if (unboxStage === 'full_unboxing_sequence') {
      score += 0.36;
      reason = 'Rangkaian unboxing lengkap (terbungkus → dibuka → merek terlihat)';
    } else if (unboxStage === 'opening_process' || unboxStage === 'product_reveal') {
      score += 0.28;
      reason = 'Momen membuka kemasan & reveal produk pertama kali';
    } else if (unboxStage === 'sealed_package' || input.isUnboxingReveal) {
      score += 0.22;
      reason = 'Momen kemasan / unboxing reveal produk';
    }

    if (input.isPackagingHero || brandVis >= 0.65) {
      score += 0.26;
      reason = reason ? `${reason} + identitas merek jelas` : 'Identitas merek & kemasan terlihat jelas';
    } else if (brandVis >= 0.4) {
      score += 0.14;
      reason = reason || 'Merek/kemasan cukup terlihat';
    }

    if (!hasUnboxingSeq && !input.isPackagingHero && brandVis < 0.35) {
      score -= 0.26;
      missingRequirementHint =
        'Belum ada rekaman momen unboxing (terbungkus → dibuka → merek terlihat) atau kemasan bermerek yang jelas untuk segmen Solusi.';
    }
  } else if (pillar === 'penjelasan_produk') {
    const wantsDetail = input.prefersMode !== 'demo';
    if (wantsDetail) {
      if (shot === 'close-up' || cat === 'detail_produk' || role === 'detail') {
        score += 0.28;
        reason = 'Close-up detail bagian penting produk';
      } else if (role === 'demo' && !input.isProductInUse) {
        score -= 0.14;
        missingRequirementHint = 'Butuh close-up tajam bagian penting / tekstur produk untuk segmen penjelasan detail.';
      }
      if (macroQ >= 0.52) score += 0.18;
      if (sharp >= 0.5) score += 0.06;
    } else {
      if (isInUse) {
        score += 0.28;
        reason = 'Demonstrasi fungsi produk secara nyata';
      } else if (role === 'detail') {
        score -= 0.12;
      }
      if (actPhase === 'entry_approach' || actPhase === 'active_process') score += 0.06;
      if (input.isActionPeak) score += 0.1;
    }
  } else if (pillar === 'penutup') {
    if (hasVariantText) {
      score += 0.34;
      reason = 'Menampilkan pilihan warna/varian produk';
    }
    if (isInUse) {
      score += 0.28;
      reason = reason ? `${reason} & produk saat digunakan` : 'Menampilkan produk saat digunakan';
    }
    if (input.isPackingHero || input.unitPillar === 'penutup') {
      score += 0.2;
      reason = reason || 'Closing hero shot siap beli';
    }
    if (input.isPackagingHero && !hasVariantText && !isInUse) {
      score += 0.14;
    }
    if (cat === 'masalah') {
      score -= 0.32;
      reason = 'Kontradiksi: adegan masalah pada closing';
      missingRequirementHint = 'Butuh rekaman produk saat digunakan atau pilihan warna untuk Closing, hindari klip masalah.';
    } else if (!hasVariantText && !isInUse && !input.isPackingHero && !input.isPackagingHero) {
      missingRequirementHint = 'Butuh rekaman produk saat dipakai atau showcase pilihan warna untuk memperkuat Closing.';
    }
  }

  // Sinyal eksplisit scene_class vision terhadap pilar slot anchor.
  const sceneClass = String(input.sceneClass || '').trim().toUpperCase();
  if (sceneClass) {
    const expectedSceneClass =
      pillar === 'hook'
        ? 'HOOK'
        : pillar === 'solusi_produk'
          ? 'PRODUK_SOLUSI'
          : pillar === 'penutup'
            ? 'CTA'
            : pillar === 'penjelasan_produk' && input.prefersMode !== 'demo'
              ? 'DETAIL'
              : null;
    if (sceneClass === 'BUANG') {
      score -= 0.45;
      reason = 'Kelas adegan BUANG tidak layak untuk slot ini';
    } else if (expectedSceneClass && sceneClass === expectedSceneClass) {
      score += 0.18;
      reason = reason ? `${reason} + kelas adegan ${sceneClass} selaras` : `Kelas adegan ${sceneClass} selaras dengan struktur slot`;
    } else if (expectedSceneClass) {
      score -= 0.12;
      reason = reason || `Kelas adegan ${sceneClass} belum selaras dengan struktur slot (${expectedSceneClass})`;
    }
  }

  const clamped = Number(Math.max(-0.45, Math.min(0.55, score)).toFixed(4));
  return {
    score: clamped,
    isStrongMatch: clamped >= 0.24,
    reason: reason || `Selaras pilar ${pillar}`,
    missingRequirementHint,
  };
}

export interface VisualRequirementContract {
  pillar: 'hook' | 'solusi_produk' | 'penjelasan_produk' | 'penutup' | string;
  strictness: 'strict' | 'flexible';
  required_visual_proof?: string | null;
  required_parts?: string[];
  required_actions?: string[];
  preferred_shot_scale?: 'close-up' | 'medium' | 'wide' | 'action' | 'any' | string;
  unboxing_stage_needed?: UnboxingStage | string;
  hook_scroll_stop_criteria?: string[];
  require_brand_visible?: boolean;
  forbidden_visuals?: string[];
  /** Intent klausa narasi slot (mis. pain_state) untuk menilai polaritas visual. */
  clauseIntent?: string | null;
  /** Anchor struktur slot (HOOK/SOLUSI_PRODUK/DETAIL_PRODUK/CTA/PENDUKUNG). */
  anchorType?: FourAnchorType | string | null;
  /** Nama segmen asli tahap 4, dipertahankan di samping pilar kanonis. */
  originalSegmentName?: string | null;
  /** Subtype struktur asli (problem/demo/benefit/before/after/dll). */
  segmentSubtype?: string | null;
  /** Nama struktur skrip asli tahap 4 (mis. "Before-After-Bridge"). */
  structureName?: string | null;
  /** Panduan visual tahap 4 untuk segmen ini. */
  visualDirection?: string | null;
  /** Teks narasi VO slot ini. */
  narrationText?: string | null;
  /** Gelombang 8: slot pengenalan produk (diturunkan bila tidak diisi). */
  slotPengenalanProduk?: boolean | null;
  merekDisebut?: string | null;
  /** false = kill-switch gerbang pengenalan. */
  productIntroAktif?: boolean | null;
  maksudKlausa?: string | null;
}

export interface ContractMatchCandidate {
  shotType?: string | null;
  role?: string | null;
  contentCategory?: string | null;
  activityPhase?: ActivityTemporalPhase | string | null;
  unboxingStage?: UnboxingStage | string | null;
  isScrollStopper?: boolean;
  scrollStopScore?: number | null;
  isActionPeak?: boolean;
  isPackagingHero?: boolean;
  isUnboxingReveal?: boolean;
  isPackingHero?: boolean;
  isProductInUse?: boolean;
  hasColorVariants?: boolean;
  brandVisibilityScore?: number | null;
  macroDetailQuality?: number | null;
  motionScore?: number | null;
  sharpnessScore?: number | null;
  visibleParts?: string[] | null;
  visibleObjects?: string[] | null;
  visibleActions?: string[] | null;
  visualTags?: string[] | null;
  eventLabel?: string | null;
  visualSummary?: string | null;
  polarity?: string | null;
  /** Bukti tambahan untuk syarat keras anchor. */
  emptyMomentType?: EmptyMomentType | string | null;
  hasProductVisible?: boolean | null;
  hasMeaningfulActivity?: boolean | null;
  visibleTextOcr?: string[] | null;
  sceneClass?: string | null;
  unitPillar?: string | null;
  freezeRatio?: number | null;
  humanPresence?: string | null;
  /** Kunci varian/warna dominan kandidat (lihat buatVariantKey). */
  variantKey?: string | null;
  /** Warna dominan produk mentah dari vision (warna_dominan_produk). */
  warnaDominanProduk?: string | null;
  /** Label varian bebas dari vision (varian_label). */
  varianLabel?: string | null;
  /** Tag konteks yang salah dipasangkan dengan klip ini (anti_match_tags). */
  antiMatchTags?: string[] | null;
  anti_match_tags?: string[] | null;
  /** Gelombang 8: keadaan produk + hasil nilai pengenalan kandidat. */
  keadaanProduk?: string | null;
  keadaanKeyakinan?: number | null;
  merekTerbaca?: string | null;
  pengenalanLolos?: boolean | null;
  pengenalanSkor?: number | null;
  pengenalanGagal?: string[] | null;
  merekStatus?: string | null;
}

export interface ContractMatchResult {
  /** Normalized delta in [-0.55, +0.65] */
  score: number;
  meetsContract: boolean;
  matchedParts: string[];
  matchedActions: string[];
  reason: string;
  gapHint: string | null;
  /** Hasil syarat keras anchor (gate menentukan untuk slot anchor ketat). */
  hardGate: HardGateResult;
  /**
   * True bila kandidat bertentangan keras dengan panduan/VO (warna disebut
   * vs warna kandidat, anti-match, aksi berlawanan). Planner meneruskan
   * ini ke hardContradiction kandidat beam.
   */
  hardContradiction?: boolean;
  /** Kunci varian kandidat untuk diteruskan ke kandidat beam. */
  variantKey?: string | null;
  /** Warna yang disebut narasi/panduan slot. */
  warnaDisebut?: string[];
  /** Bagian/aksi turunan dari panduan visual + teks VO yang dinilai. */
  bagianTurunan?: string[];
  aksiTurunan?: string[];
}

function normalizeContractToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ')
    .trim();
}

function candidateCorpus(cand: ContractMatchCandidate): string {
  return [
    ...(cand.visibleParts || []),
    ...(cand.visibleObjects || []),
    ...(cand.visibleActions || []),
    ...(cand.visualTags || []),
    cand.eventLabel || '',
    cand.visualSummary || '',
    cand.warnaDominanProduk || '',
    cand.varianLabel || '',
  ]
    .map(normalizeContractToken)
    .filter(Boolean)
    .join(' ');
}

/**
 * Bagian wajib (eksplisit + turunan panduan/VO) yang terbukti pada
 * kandidat: lewat korpus teks vision, alias leksikon, atau flag vision
 * (merek/label terbaca, kemasan hero, pilihan warna).
 */
function matchRequiredParts(
  required: string[],
  cand: ContractMatchCandidate,
  corpus: string
): string[] {
  const brandReadable =
    Boolean(cand.isPackagingHero) ||
    Number(cand.brandVisibilityScore ?? 0) >= 0.45 ||
    (Array.isArray(cand.visibleTextOcr) && cand.visibleTextOcr.length > 0);
  const out: string[] = [];
  for (const raw of required) {
    const part = normalizeContractToken(raw);
    if (part.length < 2) continue;
    const words = part.split(' ').filter((w) => w.length >= 3);
    const aliases = BAGIAN_LEKSIKON[part] || [];
    const flagHit =
      ((part === 'merek' || part === 'label') && brandReadable) ||
      (part === 'kemasan' && Boolean(cand.isPackagingHero)) ||
      (part === 'ukuran' && Boolean(cand.hasColorVariants));
    if (
      flagHit ||
      corpus.includes(part) ||
      aliases.some((a) => teksMengandungAlias(corpus, a)) ||
      (words.length > 0 && words.every((w) => corpus.includes(w)))
    ) {
      out.push(part);
    }
  }
  return out;
}

/**
 * Aksi wajib (eksplisit + turunan panduan/VO) yang terbukti pada kandidat:
 * lewat korpus teks vision, alias leksikon aksi, atau flag vision
 * (produk dipakai, unboxing/reveal, packing hero).
 */
function matchRequiredActions(
  required: string[],
  cand: ContractMatchCandidate,
  corpus: string
): string[] {
  const unboxStage = normalizeUnboxingStage(cand.unboxingStage);
  const out: string[] = [];
  for (const raw of required) {
    const act = normalizeContractToken(raw);
    if (act.length < 2) continue;
    const kanonis = ekstrakDariLeksikon(act, AKSI_LEKSIKON);
    const flagHit = kanonis.some(
      (k) =>
        (k === 'memakai' && Boolean(cand.isProductInUse)) ||
        (k === 'membuka' &&
          (unboxStage !== 'none' || Boolean(cand.isUnboxingReveal))) ||
        (k === 'mengemas' && Boolean(cand.isPackingHero))
    );
    const words = act.split(' ').filter((w) => w.length >= 3);
    if (
      flagHit ||
      corpus.includes(act) ||
      kanonis.some((k) =>
        (AKSI_LEKSIKON[k] || []).some((a) => teksMengandungAlias(corpus, a))
      ) ||
      (words.length > 0 && words.some((w) => corpus.includes(w)))
    ) {
      out.push(act);
    }
  }
  return out;
}

/**
 * Evaluates a candidate against a Narrative VisualRequirementContract.
 * Enforces:
 * - Hook: scroll-stopper power (dynamic action, entry_approach, high scrollStopScore, contrast)
 * - Solusi Produk: unboxing reveal sequence & brand identity
 * - Penjelasan Produk: exact part/feature match (e.g. jahitan, kerah, tekstur) + close-up scale
 * - Penutup: product in use, best look, or color/variant showcase
 * - Honest Gap: reports `meetsContract=false` + `gapHint` if strict requirements are unmet
 */
export function evaluateContractVisualMatch(
  contract: VisualRequirementContract,
  cand: ContractMatchCandidate
): ContractMatchResult {
  const pillar = String(contract.pillar || 'penjelasan_produk');
  const hardGate = evaluateSlotHardRequirements(contract, cand);
  const strict = hardGate.strict;
  const actPhase = normalizeActivityTemporalPhase(cand.activityPhase);
  const unboxStage = normalizeUnboxingStage(cand.unboxingStage);
  const shot = String(cand.shotType || '').toLowerCase();
  const cat = String(cand.contentCategory || '').toLowerCase();
  const role = String(cand.role || '').toLowerCase();
  const motion = Number(cand.motionScore ?? 0.35);
  const brandVis = Number(cand.brandVisibilityScore ?? 0);
  const macroQ = Number(cand.macroDetailQuality ?? 0);
  const stopScore = Number(cand.scrollStopScore ?? (cand.isScrollStopper ? 0.82 : 0));

  // Panduan visual tahap 4 + teks VO dinilai, bukan hanya disimpan: token
  // benda/aksi darinya menjadi required parts/actions turunan, dan warna
  // yang disebut menjadi syarat varian.
  const turunan = turunkanSyaratDariPanduanDanNarasi({
    visualDirection: contract.visualDirection,
    narrationText: contract.narrationText,
    requiredVisualProof: contract.required_visual_proof,
    required_parts: contract.required_parts,
    required_actions: contract.required_actions,
  });
  const kontradiksi = deteksiKontradiksiPanduanNarasi(
    {
      visualDirection: contract.visualDirection,
      narrationText: contract.narrationText,
      requiredVisualProof: contract.required_visual_proof,
      required_parts: contract.required_parts,
      required_actions: contract.required_actions,
      anchorType: contract.anchorType,
      pillar,
    },
    cand
  );
  const hasilEkstra = {
    hardContradiction: kontradiksi.hardContradiction,
    variantKey: kontradiksi.variantKeyKandidat,
    warnaDisebut: kontradiksi.warnaDisebut,
    bagianTurunan: turunan.bagianTurunan,
    aksiTurunan: turunan.aksiTurunan,
  };

  if (actPhase === 'exit_winddown') {
    return {
      score: -0.55,
      meetsContract: false,
      matchedParts: [],
      matchedActions: [],
      reason: 'Ditolak: model meninggalkan frame / mengakhiri aktivitas',
      gapHint: 'Butuh rekaman model masuk frame / aktif berinteraksi, bukan berjalan pergi.',
      hardGate,
      ...hasilEkstra,
    };
  }

  const candCorpus = candidateCorpus(cand);
  const reqParts = turunan.requiredParts;
  const reqActions = turunan.requiredActions;
  const matchedParts = matchRequiredParts(reqParts, cand, candCorpus);
  const matchedActionList = matchRequiredActions(reqActions, cand, candCorpus);
  const matchedActions = matchedActionList.length;

  // Kontradiksi keras panduan/VO (warna lain, anti-match, aksi berlawanan):
  // kalah berapa pun tajam/bergeraknya kandidat.
  if (kontradiksi.hardContradiction) {
    return {
      score: -0.55,
      meetsContract: false,
      matchedParts,
      matchedActions: matchedActionList,
      hardGate,
      ...hasilEkstra,
      reason: kontradiksi.alasan[0] || 'Visual bertentangan dengan narasi/panduan visual.',
      gapHint:
        kontradiksi.alasan.join(' ') ||
        'Butuh klip yang benar-benar memperlihatkan isi narasi dan panduan visual slot ini.',
    };
  }

  // Forbidden visual check
  const forbiddenHits = (contract.forbidden_visuals || [])
    .map(normalizeContractToken)
    .filter((f) => f.length >= 3 && (candCorpus.includes(f) || cat.includes(f)));
  if (forbiddenHits.length > 0) {
    return {
      score: -0.45,
      meetsContract: false,
      matchedParts,
      matchedActions: matchedActionList,
      hardGate,
      ...hasilEkstra,
      hardContradiction: true,
      reason: `Kontradiksi kontrak (${forbiddenHits[0]})`,
      gapHint: contract.required_visual_proof
        ? `Visual terpilih bertentangan; butuh: ${contract.required_visual_proof}`
        : `Hindari visual ${forbiddenHits[0]} pada bagian ini.`,
    };
  }

  let score = 0;
  let reason = '';
  let gapHint: string | null = null;

  if (pillar === 'hook') {
    const hasStopPower =
      Boolean(cand.isScrollStopper) ||
      stopScore >= 0.65 ||
      Boolean(cand.isActionPeak) ||
      actPhase === 'entry_approach' ||
      (contract.clauseIntent === 'pain_state' && cand.polarity === 'problem');
    if (cand.isScrollStopper || stopScore >= 0.7) {
      score += 0.36;
      reason = 'Hook scroll-stopper kuat menghentikan scroll';
    } else if (stopScore >= 0.45) {
      score += 0.18;
    }
    if (actPhase === 'entry_approach') {
      score += 0.16;
      reason = reason || 'Model masuk frame langsung beraksi';
    }
    if (cand.isActionPeak || motion >= 0.5) score += 0.14;
    if (shot === 'action' || shot === 'close-up') score += 0.06;
    // Hook masalah nyata: visual problem yang selaras narasi pain adalah
    // penghenti scroll yang sah, bukan kegagalan kontrak.
    if (contract.clauseIntent === 'pain_state' && cand.polarity === 'problem') {
      score += 0.3;
      reason = 'Hook masalah nyata selaras narasi';
    } else if (contract.clauseIntent === 'pain_state' && (cand.polarity === 'process' || cand.polarity === 'payoff')) {
      score -= 0.18;
    }

    if (!hasStopPower && motion < 0.28) {
      score -= 0.34;
      gapHint =
        'Belum ada klip Hook scroll-stopper (gerakan cepat kontras, ekspresi kuat, atau model masuk frame beraksi) untuk menghentikan scroll.';
    }
  } else if (pillar === 'solusi_produk') {
    const wantsUnbox =
      contract.unboxing_stage_needed &&
      contract.unboxing_stage_needed !== 'none';
    if (unboxStage === 'full_unboxing_sequence') {
      score += 0.38;
      reason = 'Rangkaian unboxing lengkap (terbungkus → dibuka → merek terlihat)';
    } else if (unboxStage === 'opening_process' || unboxStage === 'product_reveal') {
      score += 0.28;
      reason = 'Momen membuka kemasan & reveal produk';
    } else if (unboxStage === 'sealed_package' || cand.isUnboxingReveal) {
      score += 0.2;
      reason = 'Kemasan tersegel / unboxing reveal';
    } else if (wantsUnbox) {
      score -= 0.18;
    }

    if (contract.require_brand_visible) {
      if (cand.isPackagingHero || brandVis >= 0.65) {
        score += 0.26;
        reason = reason ? `${reason} + merek terbaca jelas` : 'Identitas merek terlihat jelas';
      } else if (brandVis >= 0.4) {
        score += 0.12;
      } else {
        score -= 0.22;
      }
    }

    // Gelombang 8: nilai pengenalan menentukan di slot solusi.
    if (contract.productIntroAktif !== false && cand.pengenalanLolos != null) {
      const skorPeng = normalisasiSkorPengenalan(cand.pengenalanSkor);
      if (skorPeng != null) score += (skorPeng - 0.5) * 0.5;
      if (cand.pengenalanLolos) {
        score += 0.22;
        reason = reason || `Pengenalan produk lolos (${cand.keadaanProduk || 'terbungkus/dibuka/merek'})`;
      } else {
        score -= 0.35;
        gapHint =
          (cand.pengenalanGagal || []).filter(Boolean).join(' ') ||
          saranShotPengenalanProduk(contract.merekDisebut || null);
      }
      if (cand.merekStatus === 'cocok') score += 0.14;
      else if (cand.merekStatus === 'beda') score -= 0.4;
    } else if (
      contract.productIntroAktif !== false &&
      cand.keadaanProduk &&
      !isKeadaanPengenalan(cand.keadaanProduk as never)
    ) {
      score -= 0.3;
      gapHint =
        gapHint ||
        `Keadaan "${cand.keadaanProduk}" bukan pengenalan produk. ${saranShotPengenalanProduk(contract.merekDisebut || null)}`;
    }

    if (strict && unboxStage === 'none' && !cand.isUnboxingReveal && !cand.isPackagingHero && brandVis < 0.4) {
      gapHint =
        gapHint ||
        contract.required_visual_proof ||
        'Belum ada rekaman unboxing (terbungkus → dibuka → merek terlihat) yang jelas untuk segmen Solusi.';
    }
  } else if (pillar === 'penjelasan_produk') {
    const hasDetailScaleOrMacro =
      shot === 'close-up' ||
      cat === 'detail_produk' ||
      macroQ >= 0.45 ||
      role === 'detail';
    const hasSupportingDemoFeature =
      (role === 'demo' || Boolean(cand.isProductInUse)) &&
      (matchedParts.length > 0 || matchedActions > 0 || macroQ >= 0.4 || Boolean(cand.isActionPeak));

    const bagianGenerik = new Set(['bahan', 'permukaan', 'komponen']);
    const reqSpesifik = reqParts.filter((part) => !bagianGenerik.has(part));
    const matchedSpesifik = matchedParts.filter((part) =>
      reqSpesifik.includes(part)
    );
    if (reqParts.length > 0) {
      if (matchedSpesifik.length > 0 || (reqSpesifik.length === 0 && matchedParts.length > 0)) {
        const cov = Math.min(1, matchedParts.length / Math.max(1, reqParts.length));
        score += Number((0.28 + 0.18 * cov).toFixed(3));
        reason = `Menampilkan bagian spesifik: ${matchedParts.join(', ')}`;
      } else {
        score -= strict ? 0.24 : 0.1;
        gapHint = `Belum ada close-up bagian "${reqParts.join(', ')}" yang dibahas narasi.`;
      }
    } else if (hasDetailScaleOrMacro) {
      score += 0.24;
      reason = 'Close-up detail bagian penting produk';
    } else if (hasSupportingDemoFeature) {
      score += 0.18;
      reason = 'Demo mendukung fitur/detail yang dijelaskan';
    } else if (strict) {
      score -= 0.22;
      gapHint = 'Butuh close-up tekstur/jahitan/material atau demo yang jelas mendukung fitur produk.';
    }

    if (reqActions.length > 0 && matchedActions > 0) {
      score += 0.14;
    } else if (reqActions.length > 0 && strict) {
      score -= 0.1;
      gapHint =
        gapHint ||
        `Aksi pembuktian yang disebut narasi/panduan (${reqActions.join(', ')}) belum terbukti pada klip ini.`;
    }
    if (contract.preferred_shot_scale && contract.preferred_shot_scale !== 'any') {
      if (shot === contract.preferred_shot_scale) {
        score += 0.16;
      } else if (
        contract.preferred_shot_scale === 'close-up' &&
        role !== 'detail' &&
        macroQ < 0.45 &&
        !hasSupportingDemoFeature
      ) {
        score -= 0.14;
        gapHint = gapHint || 'Butuh shot close-up tajam pada bagian produk yang dijelaskan.';
      }
    }
    if (macroQ >= 0.55 && (contract.preferred_shot_scale === 'close-up' || reqParts.length > 0)) {
      score += 0.1;
    }
  } else if (pillar === 'penutup') {
    const hasVariantOrSize =
      Boolean(cand.hasColorVariants) ||
      COLOR_VARIANT_TEXT_RE.test(candCorpus) ||
      /\b(ukuran|size|s\s*-\s*xxl|varian)\b/i.test(candCorpus);
    const inUse = Boolean(cand.isProductInUse) || cat === 'demo_pemakaian' || role === 'demo';
    if (hasVariantOrSize) {
      score += 0.32;
      reason = 'Menampilkan pilihan warna/ukuran produk';
    }
    if (inUse) {
      score += 0.26;
      reason = reason ? `${reason} & produk digunakan` : 'Produk saat digunakan dalam kondisi terbaik';
    }
    if (cand.isPackingHero) {
      score += 0.2;
      reason = reason || 'Produk siap dikemas / hero shot CTA';
    } else if (cand.isPackagingHero) {
      score += 0.12;
    }
    if (cat === 'masalah') {
      score -= 0.38;
      gapHint = 'Kontradiksi: adegan masalah tidak boleh dipakai pada CTA.';
    } else if (!hasVariantOrSize && !inUse && !cand.isPackingHero && !cand.isPackagingHero) {
      score -= 0.24;
      gapHint = 'Butuh rekaman produk saat dipakai, siap dikemas, atau pilihan warna/ukuran untuk CTA.';
    }
  }

  // Kecocokan turunan panduan/VO di luar pilar detail (detail sudah
  // menilainya lewat required parts/actions di atas): bagian/aksi yang
  // disebut narasi/panduan dan terbukti memberi bonus; bila tidak satu pun
  // terbukti, kandidat dihukum dan gap dinyatakan — panduan/VO tidak lagi
  // sekadar disimpan di kontrak.
  if (pillar !== 'penjelasan_produk') {
    const turunanTotal = turunan.bagianTurunan.length + turunan.aksiTurunan.length;
    const turunanCocok =
      turunan.bagianTurunan.filter((b) => matchedParts.includes(b)).length +
      turunan.aksiTurunan.filter((a) => matchedActionList.includes(a)).length;
    if (turunanTotal > 0 && turunanCocok > 0) {
      score += Math.min(0.16, 0.08 * turunanCocok);
      reason = reason || 'Memperlihatkan bagian/aksi yang disebut narasi/panduan visual';
    } else if (turunanTotal > 0 && strict) {
      score -= 0.18;
      gapHint =
        gapHint ||
        `Bagian/aksi yang disebut narasi/panduan (${[...turunan.bagianTurunan, ...turunan.aksiTurunan].join(', ')}) belum terbukti pada klip ini.`;
    }
  }
  // Warna disebut dan cocok: bukti keselarasan varian yang eksplisit.
  if (
    turunan.warnaDisebut.length > 0 &&
    kontradiksi.variantKeyKandidat &&
    turunan.warnaDisebut.some((w) =>
      warnaVarianCocok(w, kontradiksi.variantKeyKandidat)
    )
  ) {
    score += 0.1;
    reason = reason || `Warna produk sesuai narasi/panduan (${kontradiksi.variantKeyKandidat})`;
  }

  // Syarat keras anchor adalah gate menentukan: kegagalan menekan skor ke
  // wilayah negatif dan membatalkan meetsContract, berapa pun tajam/bergeraknya.
  if (strict && !hardGate.pass) {
    score = Math.min(score, 0.05) - 0.3;
    gapHint =
      hardGate.failures.map((f) => f.pesan).join(' ') ||
      gapHint ||
      'Visual belum memenuhi syarat keras struktur slot ini.';
    reason = hardGate.failures[0]?.pesan || reason;
  }
  const clamped = Number(Math.max(-0.55, Math.min(0.65, score)).toFixed(4));
  const meetsContract =
    !strict || (hardGate.pass && clamped >= 0.12 && gapHint === null);
  return {
    score: clamped,
    meetsContract,
    matchedParts,
    matchedActions: matchedActionList,
    hardGate,
    ...hasilEkstra,
    reason: reason || `Evaluasi kontrak ${pillar}`,
    gapHint: meetsContract ? null : gapHint,
  };
}

export type FourAnchorType =
  | 'HOOK'
  | 'SOLUSI_PRODUK'
  | 'DETAIL_PRODUK'
  | 'CTA'
  | 'PENDUKUNG';

export function resolveFourAnchorType(params: {
  slotIdx: number;
  totalSlots: number;
  pillar?: string | null;
  peranAlur?: string | null;
  segmenNama?: string | null;
  fasePacing?: string | null;
  teks?: string | null;
}): FourAnchorType {
  const pillar = String(params.pillar || '').toLowerCase();
  const roleBlob = `${params.peranAlur || ''} ${params.segmenNama || ''}`.toLowerCase();
  const teksLow = String(params.teks || '').toLowerCase();
  const fase = String(params.fasePacing || '').toLowerCase();

  if (params.slotIdx === 0 || pillar === 'hook' || fase === 'opening' || /\b(hook|pembuka)\b/.test(roleBlob)) {
    return 'HOOK';
  }
  if (
    params.slotIdx === params.totalSlots - 1 ||
    pillar === 'penutup' ||
    fase === 'closing' ||
    /\b(cta|closing|penutup|ajakan)\b/.test(roleBlob)
  ) {
    return 'CTA';
  }
  if (pillar === 'solusi_produk' || /\b(solusi|perkenalan|unbox|merek|brand)\b/.test(roleBlob)) {
    return 'SOLUSI_PRODUK';
  }
  if (
    pillar === 'penjelasan_produk' ||
    /\b(detail|bukti|keunggulan|fitur|spesifikasi)\b/.test(roleBlob) ||
    /\b(tekstur|jahitan|bahan|material|fitur|spesifikasi|kerah|kancing|resleting|ukuran|komposisi)\b/.test(teksLow)
  ) {
    return 'DETAIL_PRODUK';
  }
  return 'PENDUKUNG';
}

export function buildSuggestedShotForAnchor(anchorType: FourAnchorType): string {
  switch (anchorType) {
    case 'HOOK':
      return 'Rekam 2-3 detik pembuka yang kontras/dinamis (gerak cepat, ekspresi jelas, atau masalah nyata) agar penonton berhenti scroll.';
    case 'SOLUSI_PRODUK':
      return 'Rekam momen produk baru dibuka/unboxing dengan logo atau merek terlihat jelas dan terang.';
    case 'DETAIL_PRODUK':
      return 'Rekam close-up makro yang tajam (jarak dekat tekstur, jahitan, bahan, atau fitur utama) dengan cahaya cukup.';
    case 'CTA':
      return 'Rekam produk dalam kondisi terbaik (dipakai model, tampilan lengkap, atau pilihan warna/ukuran berjejer).';
    default:
      return 'Rekam shot tambahan yang relevan dengan kalimat narasi pada bagian ini.';
  }
}

export interface FourAnchorsAuditSummary {
  skor: number;
  semua_anchor_valid: boolean;
  ringkasan: Record<'HOOK' | 'SOLUSI_PRODUK' | 'DETAIL_PRODUK' | 'CTA', 'valid' | 'perlu_perbaikan' | 'tidak_ada'>;
  slot_bermasalah: number[];
  pesan: string[];
}

export function buildFourAnchorsAuditSummary(
  slots: Array<{
    indeks?: number;
    anchor_type?: FourAnchorType;
    anchor_status?: 'valid' | 'perlu_perbaikan' | 'fleksibel';
    unmatched_visual_gap?: boolean;
    gap_hint?: string | null;
  }>
): FourAnchorsAuditSummary {
  const keys: Array<'HOOK' | 'SOLUSI_PRODUK' | 'DETAIL_PRODUK' | 'CTA'> = [
    'HOOK',
    'SOLUSI_PRODUK',
    'DETAIL_PRODUK',
    'CTA',
  ];
  const ringkasan: FourAnchorsAuditSummary['ringkasan'] = {
    HOOK: 'tidak_ada',
    SOLUSI_PRODUK: 'tidak_ada',
    DETAIL_PRODUK: 'tidak_ada',
    CTA: 'tidak_ada',
  };
  const slotBermasalah: number[] = [];
  const pesanSet = new Set<string>();

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const at = s.anchor_type;
    if (!at || at === 'PENDUKUNG') continue;
    const isBad = s.anchor_status === 'perlu_perbaikan' || Boolean(s.unmatched_visual_gap);
    if (isBad) {
      ringkasan[at] = 'perlu_perbaikan';
      slotBermasalah.push(s.indeks ?? i);
      if (s.gap_hint) pesanSet.add(`[${at}] ${s.gap_hint}`);
    } else if (ringkasan[at] === 'tidak_ada') {
      ringkasan[at] = 'valid';
    }
  }

  const present = keys.filter((k) => ringkasan[k] !== 'tidak_ada');
  const validCount = present.filter((k) => ringkasan[k] === 'valid').length;
  const skor = present.length > 0 ? Math.round((validCount / present.length) * 100) : 100;
  return {
    skor,
    semua_anchor_valid: slotBermasalah.length === 0,
    ringkasan,
    slot_bermasalah: slotBermasalah,
    pesan: Array.from(pesanSet),
  };
}


/**
 * ─── Gelombang 2: Kontrak Semantik per Slot + QC Coverage Pra-Render ───
 *
 * Satu core bersama server+lokal:
 * 1. Struktur asli tahap 4 (nama segmen/subtype/nama struktur) dipertahankan
 *    di samping pilar kanonis dalam kontrak slot.
 * 2. Syarat keras slot anchor ditegakkan sebagai GATE: kandidat yang gagal
 *    tidak boleh menang hanya karena tajam/bergerak selama ada kandidat lolos;
 *    bila tidak ada yang lolos, slot dinyatakan gap (bukan dipaksa diam-diam).
 * 3. Skor keselarasan terpisah per komponen dan bisa diaudit per slot.
 * 4. QC coverage pra-render per segmen yang tidak memblokir diam-diam.
 */

export interface HardGateFailure {
  code: string;
  pesan: string;
  shot_disarankan: string;
}

export interface HardGateResult {
  pass: boolean;
  /** true bila slot ini anchor ketat sehingga kegagalan bersifat menentukan. */
  strict: boolean;
  anchor: FourAnchorType;
  failures: HardGateFailure[];
  satisfied: string[];
  /** True bila kegagalan berupa kontradiksi panduan/VO (warna/anti-match/aksi). */
  hardContradiction?: boolean;
  warnaDisebut?: string[];
  variantKey?: string | null;
  bagianTurunan?: string[];
  aksiTurunan?: string[];
}

export function resolveContractAnchor(
  contract: VisualRequirementContract
): FourAnchorType {
  const raw = String(contract.anchorType || '').trim().toUpperCase();
  if (
    raw === 'HOOK' ||
    raw === 'SOLUSI_PRODUK' ||
    raw === 'DETAIL_PRODUK' ||
    raw === 'CTA' ||
    raw === 'PENDUKUNG'
  ) {
    return raw as FourAnchorType;
  }
  const pillar = String(contract.pillar || '').toLowerCase();
  if (pillar === 'hook') return 'HOOK';
  if (pillar === 'solusi_produk') return 'SOLUSI_PRODUK';
  if (pillar === 'penutup') return 'CTA';
  if (pillar === 'penjelasan_produk') return 'DETAIL_PRODUK';
  return 'PENDUKUNG';
}

/**
 * Membangun kontrak semantik satu slot dari pilar kanonis + struktur asli
 * tahap 4 + panduan visual + narasi. Kontrak dari AI (visual_contract beat)
 * digabung, tetapi identitas struktur asli dan keketatan anchor tidak ditimpa.
 */
export function buildSlotSemanticContract(params: {
  slotIdx: number;
  totalSlots: number;
  pillar: string;
  peranAlur?: string | null;
  segmenNama?: string | null;
  segmentSubtype?: string | null;
  structureName?: string | null;
  fasePacing?: string | null;
  teks?: string | null;
  visualDirection?: string | null;
  requiredParts?: string[];
  requiredActions?: string[];
  preferredShotScale?: string | null;
  clauseIntent?: string | null;
  requireBrandVisible?: boolean | null;
  aiContract?: VisualRequirementContract | null;
  slotPengenalanProduk?: boolean | null;
  merekDisebut?: string | null;
  productIntroAktif?: boolean | null;
  maksudKlausa?: string | null;
}): VisualRequirementContract {
  const ai = params.aiContract || null;
  const anchorType = resolveFourAnchorType({
    slotIdx: params.slotIdx,
    totalSlots: params.totalSlots,
    pillar: params.pillar,
    peranAlur: params.peranAlur,
    segmenNama: params.segmenNama,
    fasePacing: params.fasePacing,
    teks: params.teks,
  });
  const subtype = String(
    params.segmentSubtype || ai?.segmentSubtype || ''
  ).trim().toLowerCase() || null;
  const detailLikeSubtype =
    !subtype || subtype === 'detail' || subtype === 'lainnya' || subtype === 'benefit';
  const requiredParts =
    params.requiredParts && params.requiredParts.length > 0
      ? params.requiredParts
      : ai?.required_parts || [];
  const requiredActions =
    params.requiredActions && params.requiredActions.length > 0
      ? params.requiredActions
      : ai?.required_actions || [];
  const forbidden = Array.from(
    new Set([...(ai?.forbidden_visuals || []), 'exit_winddown', 'empty_transition'])
  );
  return {
    pillar: params.pillar,
    strictness: anchorType !== 'PENDUKUNG' ? 'strict' : ai?.strictness || 'flexible',
    required_visual_proof: ai?.required_visual_proof || null,
    required_parts: requiredParts,
    required_actions: requiredActions,
    preferred_shot_scale:
      params.preferredShotScale ||
      ai?.preferred_shot_scale ||
      (anchorType === 'DETAIL_PRODUK' && detailLikeSubtype ? 'close-up' : 'any'),
    unboxing_stage_needed:
      ai?.unboxing_stage_needed ||
      (anchorType === 'SOLUSI_PRODUK' ? 'full_unboxing_sequence' : 'none'),
    hook_scroll_stop_criteria: ai?.hook_scroll_stop_criteria || [],
    require_brand_visible:
      anchorType === 'SOLUSI_PRODUK'
        ? true
        : params.requireBrandVisible ?? ai?.require_brand_visible ?? false,
    forbidden_visuals: forbidden,
    clauseIntent: params.clauseIntent ?? ai?.clauseIntent ?? null,
    anchorType,
    originalSegmentName:
      String(params.segmenNama || ai?.originalSegmentName || '').trim() || null,
    segmentSubtype: subtype,
    structureName:
      String(params.structureName || ai?.structureName || '').trim() || null,
    visualDirection:
      String(params.visualDirection || ai?.visualDirection || '').trim() || null,
    narrationText: String(params.teks || ai?.narrationText || '').trim() || null,
    slotPengenalanProduk: params.slotPengenalanProduk ?? ai?.slotPengenalanProduk ?? null,
    merekDisebut: params.merekDisebut ?? ai?.merekDisebut ?? null,
    productIntroAktif: params.productIntroAktif ?? ai?.productIntroAktif ?? null,
    maksudKlausa: params.maksudKlausa ?? ai?.maksudKlausa ?? null,
  };
}

/** Brief visual eksplisit per klausa/sub-slot (Gelombang 5). */
export interface ClauseVisualBrief {
  teksKlausa: string;
  /** Gelombang 7: maksud klausa + kontrak buktinya (ringkas). */
  maksudKlausa?: string | null;
  kontrakBukti?: string | null;
  anchorType: string;
  clauseIntent: string | null;
  emosi: string;
  objekWajib: string[];
  aksiWajib: string[];
  warnaWajib: string[];
  skalaShot: string;
  wajibTerlihat: string[];
  dilarang: string[];
  kataKunci: string[];
  ringkasan: string;
}

export function buildClauseVisualBrief(params: {
  teksKlausa?: string | null;
  visualDirection?: string | null;
  contract?: VisualRequirementContract | null;
  clauseIntent?: string | null;
  maksudKlausa?: string | null;
  kontrakBukti?: string | null;
  merekDisebut?: string | null;
  slotPengenalanProduk?: boolean | null;
}): ClauseVisualBrief {
  const contract = params.contract || null;
  const teks = String(params.teksKlausa || contract?.narrationText || '').trim();
  const turunan = turunkanSyaratDariPanduanDanNarasi({
    visualDirection: params.visualDirection || contract?.visualDirection,
    narrationText: teks,
    requiredVisualProof: contract?.required_visual_proof,
    required_parts: contract?.required_parts,
    required_actions: contract?.required_actions,
  });
  const anchorType = String(contract?.anchorType || 'PENDUKUNG');
  const intent = params.clauseIntent || contract?.clauseIntent || null;
  const emosi =
    intent === 'pain_state' || anchorType === 'HOOK' ? 'pain'
    : anchorType === 'SOLUSI_PRODUK' ? 'solusi'
    : anchorType === 'DETAIL_PRODUK' || intent === 'macro_proof' ? 'bukti'
    : anchorType === 'CTA' ? 'cta'
    : intent === 'payoff_state' ? 'payoff' : 'netral';
  const skalaShot = anchorType === 'DETAIL_PRODUK' ? 'close-up' : String(contract?.preferred_shot_scale || 'any');
  const merekBrief = params.merekDisebut || contract?.merekDisebut || null;
  const slotPengenalanBrief =
    contract?.productIntroAktif !== false &&
    (params.slotPengenalanProduk ??
      contract?.slotPengenalanProduk ??
      (anchorType === 'SOLUSI_PRODUK'
        ? isSlotPengenalanProduk({
            pillar: contract?.pillar,
            anchorType,
            maksud: params.maksudKlausa || contract?.maksudKlausa,
            teks,
            visualDirection: params.visualDirection || contract?.visualDirection,
            segmen_subtype: contract?.segmentSubtype,
            segmen_nama: contract?.originalSegmentName,
          })
        : false));
  const wajibTerlihat = Array.from(new Set([
    ...turunan.requiredParts, ...turunan.requiredActions, ...turunan.warnaDisebut,
    ...(contract?.require_brand_visible ? ['merek terbaca'] : []),
    ...(slotPengenalanBrief
      ? [
          'produk terbungkus/dikeluarkan/baru dibuka/merek ditunjukkan',
          merekBrief ? `merek ${merekBrief} terbaca` : 'merek/nametag terbaca',
        ]
      : []),
  ]));
  const dilarang = Array.from(new Set([
    ...(contract?.forbidden_visuals || []),
    ...(turunan.warnaDisebut.length > 0 ? ['varian warna lain dari yang disebut'] : []),
    ...(anchorType === 'CTA' ? ['adegan masalah'] : []),
    ...(slotPengenalanBrief
      ? ['produk sudah dipakai model', 'detail bahan jarak dekat', 'merek lain dari yang disebut']
      : []),
  ]));
  const kataKunci = Array.from(new Set([
    ...turunan.requiredParts, ...turunan.requiredActions, ...turunan.warnaDisebut,
  ])).slice(0, 6);
  const ringkasan = [anchorType, skalaShot !== 'any' ? skalaShot : null,
    wajibTerlihat.length > 0 ? `wajib: ${wajibTerlihat.join(', ')}` : null].filter(Boolean).join(' · ');
  return {
    teksKlausa: teks, maksudKlausa: params.maksudKlausa || null,
    kontrakBukti: params.kontrakBukti || null,
    anchorType, clauseIntent: intent, emosi,
    objekWajib: turunan.requiredParts, aksiWajib: turunan.requiredActions,
    warnaWajib: turunan.warnaDisebut, skalaShot, wajibTerlihat, dilarang, kataKunci, ringkasan,
  };
}

/** Shot spesifik yang perlu direkam untuk kontrak ini (pesan QC/gap). */
export function buildSuggestedShotForContract(
  contract: VisualRequirementContract,
  failures?: HardGateFailure[]
): string {
  if (failures && failures.length > 0) {
    return failures.map((f) => f.shot_disarankan).join(' ');
  }
  const anchor = resolveContractAnchor(contract);
  const parts = (contract.required_parts || []).filter(Boolean);
  const actions = (contract.required_actions || []).filter(Boolean);
  const partText = parts.length > 0 ? ` ${parts.join(', ')}` : '';
  const actionText = actions.length > 0 ? ` sambil ${actions.join(', ')}` : '';
  switch (anchor) {
    case 'HOOK':
      return 'Rekam 2-3 detik pembuka penghenti scroll: gerakan cepat kontras, ekspresi kuat, masalah nyata, atau model masuk frame langsung beraksi (tanpa frame kosong/transisi).';
    case 'SOLUSI_PRODUK':
      return saranShotPengenalanProduk(contract.merekDisebut || null);
    case 'DETAIL_PRODUK':
      return `Rekam close-up/macro jarak dekat${partText || ' bagian spesifik produk'}${actionText} sebagai aksi pembuktian bahan/jahitan/kekuatan (≥2,5 detik, cahaya cukup).`;
    case 'CTA':
      return 'Rekam produk dalam keadaan terbaik: sedang dipakai/digunakan dengan nyaman, tampilan lengkap, atau deretan varian warna/ukuran (bukan adegan masalah).';
    default:
      return buildSuggestedShotForAnchor(anchor);
  }
}

/**
 * Syarat keras slot anchor. Mengembalikan kegagalan eksplisit per syarat;
 * pemanggil (beam/planner) wajib memperlakukannya sebagai gate menentukan
 * untuk slot ketat, dan menyatakan gap bila tak ada kandidat yang lolos.
 */
export function evaluateSlotHardRequirements(
  contract: VisualRequirementContract,
  cand: ContractMatchCandidate
): HardGateResult {
  const anchor = resolveContractAnchor(contract);
  const strict = anchor !== 'PENDUKUNG' || contract.strictness === 'strict';
  const subtype = String(contract.segmentSubtype || '').trim().toLowerCase();
  const actPhase = normalizeActivityTemporalPhase(cand.activityPhase);
  const unboxStage = normalizeUnboxingStage(cand.unboxingStage);
  const shot = String(cand.shotType || '').toLowerCase();
  const cat = String(cand.contentCategory || '').toLowerCase();
  const role = String(cand.role || '').toLowerCase();
  const motion = Number(cand.motionScore ?? 0.35);
  const brandVis = Number(cand.brandVisibilityScore ?? 0);
  const macroQ = Number(cand.macroDetailQuality ?? 0);
  const stopScore = Number(cand.scrollStopScore ?? (cand.isScrollStopper ? 0.82 : 0));
  const sceneClass = String(cand.sceneClass || '').trim().toUpperCase();
  const corpus = candidateCorpus(cand);
  // Panduan visual + teks VO menurunkan required parts/actions tambahan;
  // gate menilai keduanya, bukan hanya syarat eksplisit kontrak.
  const turunan = turunkanSyaratDariPanduanDanNarasi({
    visualDirection: contract.visualDirection,
    narrationText: contract.narrationText,
    requiredVisualProof: contract.required_visual_proof,
    required_parts: contract.required_parts,
    required_actions: contract.required_actions,
  });
  const kontradiksi = deteksiKontradiksiPanduanNarasi(
    {
      visualDirection: contract.visualDirection,
      narrationText: contract.narrationText,
      requiredVisualProof: contract.required_visual_proof,
      required_parts: contract.required_parts,
      required_actions: contract.required_actions,
      anchorType: anchor,
      pillar: contract.pillar,
    },
    cand
  );
  const matchedParts = matchRequiredParts(turunan.requiredParts, cand, corpus);
  const matchedActions = matchRequiredActions(turunan.requiredActions, cand, corpus);
  const brandReadable =
    Boolean(cand.isPackagingHero) ||
    brandVis >= 0.45 ||
    (Array.isArray(cand.visibleTextOcr) && cand.visibleTextOcr.length > 0) ||
    /\b(label|merek|brand|logo|nametag|name tag)\b/.test(corpus);
  const inUse =
    Boolean(cand.isProductInUse) || cat === 'demo_pemakaian';
  const problemEvidence = cand.polarity === 'problem' || cat === 'masalah';
  const payoffEvidence =
    cand.polarity === 'payoff' || cat === 'hasil' || inUse || Boolean(cand.hasColorVariants);
  const processEvidence =
    cand.polarity === 'process' ||
    inUse ||
    Boolean(cand.isActionPeak) ||
    (Array.isArray(cand.visibleActions) && cand.visibleActions.length > 0) ||
    (role === 'demo' && motion >= 0.3);

  const failures: HardGateFailure[] = [];
  const satisfied: string[] = [];
  const fail = (code: string, pesan: string, shot?: string) =>
    failures.push({
      code,
      pesan,
      shot_disarankan: shot || buildSuggestedShotForContract(contract),
    });

  // Kontradiksi keras panduan/VO: warna disebut vs warna kandidat,
  // anti-match yang menyebut isi slot, aksi berlawanan. Berlaku semua
  // anchor (termasuk PENDUKUNG): klip yang bertentangan dengan narasi
  // tidak boleh lolos hanya karena tajam.
  kontradiksi.codes.forEach((code, i) => {
    fail(code, kontradiksi.alasan[i] || 'Visual bertentangan dengan narasi/panduan visual.');
  });
  if (
    turunan.warnaDisebut.length > 0 &&
    kontradiksi.variantKeyKandidat &&
    turunan.warnaDisebut.some((w) =>
      warnaVarianCocok(w, kontradiksi.variantKeyKandidat)
    )
  ) {
    satisfied.push(`warna sesuai narasi/panduan (${kontradiksi.variantKeyKandidat})`);
  }

  // Syarat universal: tanpa frame kosong/transisi/setup kamera.
  const emptyType = normalizeEmptyMomentType(cand.emptyMomentType);
  const textBlob = `${cand.eventLabel || ''} ${cand.visualSummary || ''}`;
  const emptyTextHit =
    EMPTY_SCENE_TEXT_RE.test(textBlob) &&
    !(cand.hasProductVisible === true && cand.hasMeaningfulActivity === true) &&
    !brandReadable;
  if (actPhase === 'exit_winddown') {
    fail('exit_winddown', 'Model meninggalkan frame / mengakhiri rekaman, bukan adegan yang membuktikan narasi.');
  } else if (emptyType !== 'none') {
    fail('frame_kosong', 'Frame kosong/transisi/setup kamera tanpa subjek yang membuktikan narasi.');
  } else if (sceneClass === 'BUANG') {
    fail('kelas_buang', 'Kelas adegan BUANG tidak layak tayang untuk slot ini.');
  } else if (emptyTextHit) {
    fail('frame_kosong', 'Adegan terindikasi kosong/transisi tanpa produk atau aktivitas berarti.');
  } else {
    satisfied.push('tanpa frame kosong/transisi');
  }

  if (anchor === 'HOOK') {
    const problemHook =
      problemEvidence &&
      (subtype === 'problem' ||
        subtype === 'before' ||
        contract.clauseIntent === 'pain_state');
    const stopEvidence =
      Boolean(cand.isScrollStopper) ||
      stopScore >= 0.6 ||
      Boolean(cand.isActionPeak) ||
      actPhase === 'entry_approach' ||
      problemHook ||
      (motion >= 0.55 && cand.hasMeaningfulActivity !== false) ||
      (sceneClass === 'HOOK' && motion >= 0.35);
    if (stopEvidence) {
      satisfied.push(
        problemHook && !cand.isScrollStopper
          ? 'hook masalah nyata penghenti scroll'
          : 'hook penghenti scroll'
      );
    } else {
      fail(
        'hook_tanpa_scroll_stopper',
        'Belum ada klip Hook scroll-stopper yang terbukti menghentikan scroll (aksi puncak/model masuk frame beraksi/masalah nyata).'
      );
    }
  } else if (anchor === 'SOLUSI_PRODUK') {
    // Gelombang 8: akar meleset G7 — "pemakaian pertama" (inUse) dulu
    // dihitung reveal dan OCR apa pun dihitung merek terbaca, sehingga
    // produk dipakai model lolos gate solusi. Slot pengenalan kini
    // menuntut keadaan terbungkus/dikeluarkan/baru_dibuka/
    // merek_ditunjukkan dan merek yang cocok dengan yang disebut.
    // Panduan visual eksplisit lain (dipakai/detail/CTA) dihormati
    // lewat isSlotPengenalanProduk; kill-switch productIntroAktif=false
    // mengembalikan perilaku lama. Metadata lama tanpa keadaan/nilai
    // pengenalan tetap dinilai dari flag unboxing/kemasan (kompatibel
    // cache lama), tetapi inUse saja tidak lagi cukup.
    const slotPengenalan =
      contract.productIntroAktif !== false &&
      (contract.slotPengenalanProduk ??
        isSlotPengenalanProduk({
          pillar: contract.pillar,
          anchorType: anchor,
          maksud: contract.maksudKlausa,
          teks: contract.narrationText,
          visualDirection: contract.visualDirection,
          segmen_subtype: contract.segmentSubtype,
          segmen_nama: contract.originalSegmentName,
        }));
    const saranPengenalan = saranShotPengenalanProduk(
      contract.merekDisebut || null
    );
    if (!slotPengenalan) {
      const revealEvidence =
        unboxStage !== 'none' ||
        Boolean(cand.isUnboxingReveal) ||
        Boolean(cand.isPackagingHero) ||
        cat === 'kemasan' ||
        inUse;
      if (revealEvidence) {
        satisfied.push(
          unboxStage !== 'none' || cand.isUnboxingReveal
            ? 'unboxing/reveal produk'
            : inUse
              ? 'pemakaian pertama produk'
              : 'reveal kemasan produk'
        );
      } else {
        fail(
          'solusi_tanpa_reveal',
          'Segmen Solusi belum menampilkan unboxing/reveal/pemakaian pertama produk.'
        );
      }
      if (brandReadable) {
        satisfied.push('merek/nametag terbaca');
      } else {
        fail(
          'solusi_merek_tidak_terbaca',
          'Merek/nametag produk belum terbaca pada segmen Solusi.'
        );
      }
    } else if (cand.pengenalanLolos === true) {
      satisfied.push(
        `pengenalan produk lolos (${cand.keadaanProduk || 'keadaan pengenalan'})`
      );
      if (cand.merekStatus === 'cocok') satisfied.push('merek terbaca cocok dengan yang disebut');
      else if (cand.merekStatus === 'tidak_terbaca')
        satisfied.push('keadaan pengenalan kuat (merek belum terbaca)');
    } else if (cand.pengenalanLolos === false) {
      const pesanGagal =
        (cand.pengenalanGagal || []).filter(Boolean).join(' ') ||
        'Kandidat gagal gerbang pengenalan produk (keadaan/merek).';
      fail(
        cand.merekStatus === 'beda'
          ? 'pengenalan_merek_beda'
          : 'pengenalan_keadaan_salah',
        pesanGagal,
        saranPengenalan
      );
    } else if (cand.merekStatus === 'beda') {
      fail(
        'pengenalan_merek_beda',
        `Merek terbaca${cand.merekTerbaca ? ` "${cand.merekTerbaca}"` : ''} berbeda dari merek yang disebut${contract.merekDisebut ? ` "${contract.merekDisebut}"` : ''}.`,
        saranPengenalan
      );
    } else if (
      cand.keadaanProduk &&
      !isKeadaanPengenalan(cand.keadaanProduk as never)
    ) {
      fail(
        'pengenalan_keadaan_salah',
        `Keadaan produk "${cand.keadaanProduk}" bukan pengenalan: slot solusi harus terbungkus/dikeluarkan/baru dibuka/merek ditunjukkan, bukan dipakai model/detail bahan.`,
        saranPengenalan
      );
    } else {
      // Cache lama: tanpa keadaan/nilai eksplisit, flag unboxing/kemasan
      // tetap bukti pengenalan; produk dipakai saja tidak cukup.
      const revealEvidence =
        unboxStage !== 'none' ||
        Boolean(cand.isUnboxingReveal) ||
        Boolean(cand.isPackagingHero) ||
        cat === 'kemasan';
      if (revealEvidence && !inUse) {
        satisfied.push('unboxing/reveal/kemasan produk (metadata lama)');
      } else if (revealEvidence && unboxStage !== 'none') {
        satisfied.push('rangkaian unboxing (jendela berhenti sebelum dipakai)');
      } else {
        fail(
          'pengenalan_keadaan_salah',
          inUse
            ? 'Produk sudah dipakai model; slot pengenalan harus kemasan utuh/dikeluarkan/baru dibuka/merek ditunjukkan.'
            : 'Belum ada bukti produk terbungkus/dikeluarkan/baru dibuka/merek ditunjukkan untuk slot pengenalan.',
          saranPengenalan
        );
      }
      if (cand.merekStatus === 'cocok' || brandReadable) {
        satisfied.push('merek/nametag terbaca');
      } else if (revealEvidence) {
        // Keadaan kuat tanpa merek terbaca: dicatat, bukan gagal keras
        // (selaras nilaiPengenalanProduk); QC tetap melihat statusnya.
        satisfied.push('keadaan pengenalan kuat (merek belum terbaca)');
      } else {
        fail(
          'solusi_merek_tidak_terbaca',
          'Merek/nametag produk belum terbaca pada slot pengenalan.',
          saranPengenalan
        );
      }
    }
  } else if (anchor === 'DETAIL_PRODUK') {
    if (subtype === 'problem' || subtype === 'before') {
      if (problemEvidence) satisfied.push('kondisi masalah/before terlihat');
      else
        fail(
          'problem_tanpa_bukti_masalah',
          'Segmen masalah/before belum menampilkan kondisi masalah yang dibahas narasi.'
        );
    } else if (subtype === 'demo' || subtype === 'tutorial') {
      if (processEvidence && !problemEvidence) satisfied.push('proses demo/pemakaian terlihat');
      else
        fail(
          'demo_tanpa_proses',
          'Segmen demo/tutorial belum menampilkan proses pemakaian/aksi nyata produk.'
        );
    } else if (subtype === 'after') {
      if (payoffEvidence && !problemEvidence) satisfied.push('hasil/after terlihat');
      else
        fail('after_tanpa_hasil', 'Segmen after belum menampilkan hasil akhir/keadaan terbaik produk.');
    } else if (subtype === 'benefit') {
      const benefitEvidence =
        payoffEvidence || shot === 'close-up' || macroQ >= 0.45 || matchedParts.length > 0;
      if (benefitEvidence && !problemEvidence) satisfied.push('bukti manfaat terlihat');
      else
        fail(
          'benefit_tanpa_bukti',
          'Segmen benefit/manfaat belum menampilkan bukti hasil, pemakaian, atau detail pendukung klaim.'
        );
    } else if (subtype === 'testimoni') {
      const humanEvidence =
        (cand.humanPresence != null && cand.humanPresence !== 'none') ||
        inUse ||
        role === 'demo';
      if (humanEvidence) satisfied.push('model/pengguna terlihat');
      else
        fail('testimoni_tanpa_model', 'Segmen testimoni belum menampilkan model/pengguna produk.');
    } else {
      const closeEvidence =
        shot === 'close-up' ||
        macroQ >= 0.45 ||
        cat === 'detail_produk' ||
        (role === 'detail' && macroQ >= 0.35);
      if (closeEvidence) satisfied.push('close-up/macro jarak dekat');
      else
        fail(
          'detail_bukan_closeup',
          'Segmen Detail belum berupa close-up/macro jarak dekat bagian produk.'
        );
      const requiredParts = turunan.requiredParts;
      // Bagian generik (bahan/permukaan/komponen) tidak boleh menutupi
      // hilangnya bagian spesifik yang disebut narasi/panduan (jahitan).
      const bagianGenerik = new Set(['bahan', 'permukaan', 'komponen']);
      const requiredSpesifik = requiredParts.filter(
        (part) => !bagianGenerik.has(part)
      );
      const partsUntukGate =
        requiredSpesifik.length > 0 ? requiredSpesifik : requiredParts;
      const matchedUntukGate = matchedParts.filter((part) =>
        partsUntukGate.includes(part)
      );
      if (partsUntukGate.length > 0) {
        if (matchedUntukGate.length > 0)
          satisfied.push(`bagian spesifik terlihat: ${matchedUntukGate.join(', ')}`);
        else
          fail(
            'detail_bagian_tidak_terlihat',
            `Bagian spesifik "${partsUntukGate.join(', ')}" yang dibahas narasi belum terlihat.`
          );
      } else if (
        (Array.isArray(cand.visibleParts) && cand.visibleParts.length > 0) ||
        cat === 'detail_produk' ||
        macroQ >= 0.55 ||
        matchedActions.length > 0
      ) {
        satisfied.push('bagian spesifik produk terlihat');
      } else {
        fail(
          'detail_bagian_tidak_terlihat',
          'Bagian spesifik produk yang dibahas belum teridentifikasi pada close-up ini.'
        );
      }
      const proofEvidence =
        matchedActions.length > 0 ||
        (Array.isArray(cand.visibleActions) && cand.visibleActions.length > 0) ||
        Boolean(cand.isActionPeak) ||
        (inUse && motion >= 0.3) ||
        macroQ >= 0.6 ||
        matchedParts.length > 0;
      if (proofEvidence) satisfied.push('aksi/bukti pembuktian terlihat');
      else
        fail(
          'detail_tanpa_aksi_pembuktian',
          'Close-up belum disertai aksi pembuktian (tarik/oles/tekan/uji) atau makro kuat bahan/jahitan/kekuatan.'
        );
    }
  } else if (anchor === 'CTA') {
    if (problemEvidence) {
      fail('cta_adegan_masalah', 'CTA memakai adegan masalah; penutup wajib keadaan terbaik/dipakai/varian.');
    } else {
      const bestEvidence =
        Boolean(cand.hasColorVariants) ||
        inUse ||
        Boolean(cand.isPackingHero) ||
        Boolean(cand.isPackagingHero) ||
        cat === 'hasil' ||
        sceneClass === 'CTA' ||
        String(cand.unitPillar || '').toLowerCase() === 'penutup';
      if (bestEvidence) {
        satisfied.push(
          cand.hasColorVariants
            ? 'varian produk terlihat'
            : inUse
              ? 'produk dipakai dalam keadaan terbaik'
              : 'produk keadaan terbaik/hero penutup'
        );
      } else {
        fail(
          'cta_bukan_keadaan_terbaik',
          'CTA belum menampilkan produk keadaan terbaik, sedang dipakai, atau varian warna/ukuran.'
        );
      }
    }
  }

  return {
    pass: failures.length === 0,
    strict,
    anchor,
    failures,
    satisfied,
    hardContradiction: kontradiksi.hardContradiction,
    warnaDisebut: turunan.warnaDisebut,
    variantKey: kontradiksi.variantKeyKandidat,
    bagianTurunan: turunan.bagianTurunan,
    aksiTurunan: turunan.aksiTurunan,
  };
}

export interface SlotAlignmentAudit {
  /** Skor total 0..1 (rata-rata tertimbang komponen + penalti). */
  total: number;
  komponen: {
    panduan_visual: number | null;
    narasi: number | null;
    struktur: number | null;
    coverage_bagian_aksi: number | null;
    kontrak_khusus: number | null;
    timing: number | null;
    kualitas: number | null;
    kontinuitas: number | null;
  };
  /** Penalti terpisah, selalu <= 0. */
  penalti: number;
  syarat_keras: {
    anchor: FourAnchorType;
    ketat: boolean;
    lolos: boolean;
    kegagalan: string[];
    terpenuhi: string[];
  };
  bagian_cocok: string[];
  aksi_cocok: string[];
  alasan_pilihan: string[];
  struktur_asli: {
    nama_segmen: string | null;
    subtype: string | null;
    nama_struktur: string | null;
  };
  pilar_kanonis: string;
}

const ALIGNMENT_WEIGHTS: Record<keyof SlotAlignmentAudit['komponen'], number> = {
  panduan_visual: 0.18,
  narasi: 0.18,
  struktur: 0.16,
  coverage_bagian_aksi: 0.16,
  kontrak_khusus: 0.14,
  timing: 0.06,
  kualitas: 0.12,
  kontinuitas: 0.08,
};

function clamp01(v: number | null | undefined): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Number(Math.max(0, Math.min(1, v)).toFixed(4));
}

function alignmentTotal(
  komponen: SlotAlignmentAudit['komponen'],
  penalti: number
): number {
  let weighted = 0;
  let weightSum = 0;
  (Object.keys(ALIGNMENT_WEIGHTS) as Array<keyof typeof ALIGNMENT_WEIGHTS>).forEach(
    (key) => {
      const value = komponen[key];
      if (value == null) return;
      weighted += value * ALIGNMENT_WEIGHTS[key];
      weightSum += ALIGNMENT_WEIGHTS[key];
    }
  );
  const base = weightSum > 0 ? weighted / weightSum : 0;
  return Number(Math.max(0, Math.min(1, base + penalti)).toFixed(4));
}

/**
 * Skor keselarasan terpisah & bisa diaudit per slot. Komponen yang tidak
 * punya bukti (mis. tanpa panduan visual tahap 4) bernilai null, bukan 0,
 * agar audit tidak menghukum slot atas data yang memang tidak ada.
 */
export function buildSlotAlignmentAudit(params: {
  contract: VisualRequirementContract;
  contractEval: ContractMatchResult;
  /** Skor evaluatePillarVisualAlignment [-0.45..0.55]. */
  pillarScore?: number | null;
  /** Kecocokan panduan visual tahap 4, 0..1 (null bila tak ada panduan). */
  panduanVisualScore?: number | null;
  /** Kecocokan narasi VO (embedding/token), 0..1. */
  narrationScore?: number | null;
  /** Coverage bagian/aksi 0..1; dihitung dari kontrak bila tidak diberikan. */
  coverageScore?: number | null;
  /** Ketepatan timing apex vs stres vokal, 0..1. */
  timingScore?: number | null;
  /** Kualitas teknis (tajam/makro/gerak), 0..1. */
  qualityScore?: number | null;
  continuityScore?: number | null;
  /** Penalti tambahan ternormalisasi 0..0.6 (kontradiksi, anti-match, dll). */
  penaltyNorm?: number | null;
  extraReasons?: string[];
}): SlotAlignmentAudit {
  const { contract, contractEval } = params;
  const gate = contractEval.hardGate;
  const requiredCount =
    (contract.required_parts || []).length +
    (contract.required_actions || []).length;
  const matchedCount =
    contractEval.matchedParts.length + contractEval.matchedActions.length;
  const coverage =
    params.coverageScore != null
      ? clamp01(params.coverageScore)
      : requiredCount > 0
        ? clamp01(matchedCount / requiredCount)
        : null;
  const komponen: SlotAlignmentAudit['komponen'] = {
    panduan_visual: contract.visualDirection
      ? clamp01(params.panduanVisualScore)
      : null,
    narasi: clamp01(params.narrationScore),
    struktur:
      params.pillarScore != null
        ? clamp01((params.pillarScore + 0.45) / 1.0)
        : gate.strict
          ? gate.pass
            ? 0.75
            : 0.25
          : null,
    coverage_bagian_aksi: coverage,
    kontrak_khusus: clamp01((contractEval.score + 0.55) / 1.2),
    timing: clamp01(params.timingScore),
    kualitas: clamp01(params.qualityScore),
    kontinuitas: clamp01(params.continuityScore),
  };
  const penalti = Number(
    Math.max(
      -0.6,
      -Math.abs(Number(params.penaltyNorm || 0)) -
        (gate.strict && !gate.pass ? 0.3 : 0)
    ).toFixed(4)
  );
  const alasan = Array.from(
    new Set(
      [
        ...gate.satisfied.map((s) => `Syarat keras terpenuhi: ${s}`),
        contractEval.matchedParts.length > 0
          ? `Bagian cocok: ${contractEval.matchedParts.join(', ')}`
          : null,
        contractEval.matchedActions.length > 0
          ? `Aksi cocok: ${contractEval.matchedActions.join(', ')}`
          : null,
        contractEval.reason || null,
        ...(params.extraReasons || []),
        ...gate.failures.map((f) => `Syarat keras gagal: ${f.pesan}`),
      ].filter(Boolean) as string[]
    )
  ).slice(0, 8);
  return {
    total: alignmentTotal(komponen, penalti),
    komponen,
    penalti,
    syarat_keras: {
      anchor: gate.anchor,
      ketat: gate.strict,
      lolos: gate.pass,
      kegagalan: gate.failures.map((f) => f.code),
      terpenuhi: gate.satisfied,
    },
    bagian_cocok: contractEval.matchedParts,
    aksi_cocok: contractEval.matchedActions,
    alasan_pilihan: alasan,
    struktur_asli: {
      nama_segmen: contract.originalSegmentName || null,
      subtype: contract.segmentSubtype || null,
      nama_struktur: contract.structureName || null,
    },
    pilar_kanonis: String(contract.pillar || ''),
  };
}

/** Skor kontinuitas sederhana antar slot terpilih (0..1). */
export function computeContinuityScore(
  prev: {
    videoId?: number | string | null;
    shotType?: string | null;
    lumaAvg?: number | null;
    warmthScore?: number | null;
  } | null,
  curr: {
    videoId?: number | string | null;
    shotType?: string | null;
    lumaAvg?: number | null;
    warmthScore?: number | null;
  }
): number | null {
  if (!prev) return null;
  let score = 0.78;
  if (prev.videoId != null && curr.videoId != null) {
    score += prev.videoId === curr.videoId ? 0.06 : 0.02;
  }
  if (prev.shotType && curr.shotType) {
    score += prev.shotType === curr.shotType ? -0.08 : 0.08;
  }
  if (prev.lumaAvg != null && curr.lumaAvg != null) {
    const diff = Math.abs(prev.lumaAvg - curr.lumaAvg);
    if (diff > 0.3) score -= 0.2;
    else if (diff > 0.18) score -= 0.08;
  }
  if (prev.warmthScore != null && curr.warmthScore != null) {
    if (Math.abs(prev.warmthScore - curr.warmthScore) > 0.48) score -= 0.12;
  }
  return clamp01(score);
}

/** Mengisi komponen kontinuitas setelah urutan slot final diketahui. */
export function applyContinuityToAlignmentAudit(
  audit: SlotAlignmentAudit,
  continuityScore: number | null
): SlotAlignmentAudit {
  if (continuityScore == null) return audit;
  const komponen = { ...audit.komponen, kontinuitas: clamp01(continuityScore) };
  return { ...audit, komponen, total: alignmentTotal(komponen, audit.penalti) };
}

export type CoverageQcStatus =
  | 'lolos'
  | 'peringatan'
  | 'perlu_swap'
  | 'perlu_footage';

export interface CoverageQcCandidateInput {
  /** Kunci unik event/unit; kandidat berbeda dihitung dari kunci ini. */
  key: string;
  durationSec: number;
  hardGatePass?: boolean | null;
  usable?: boolean | null;
}

export interface CoverageQcSlotInput {
  slotIndex: number;
  /** Kunci segmen tahap 4; slot tanpa segmen dikelompokkan per slot. */
  segmentKey?: string | number | null;
  segmentLabel?: string | null;
  anchor?: FourAnchorType | string | null;
  segmentSubtype?: string | null;
  requiredDurationSec: number;
  chosenKey?: string | null;
  chosenGatePass?: boolean | null;
  candidates: CoverageQcCandidateInput[];
  suggestedShot?: string | null;
  /**
   * Skor keselarasan klip terpilih 0..1 (nilai >1 dianggap persen).
   * Di bawah 0,62 segmen minimal peringatan: QC tidak boleh bilang lolos
   * untuk pilihan yang tak yakin.
   */
  chosenAlignment?: number | null;
  /** Status verifier vision slot terpilih: cocok|ragu|tidak_cocok|tidak_dinilai|dilewati. */
  verifierStatus?: string | null;
  verifierSkor?: number | null;
  teksKlausa?: string | null;
  briefRingkasan?: string | null;
  klipTerpilihLabel?: string | null;
  bagianCocok?: string[] | null;
  bagianHilang?: string[] | null;
  verifierAlasan?: string | null;
  repickHasil?: string | null;
  /** Judge Gelombang 6 per klausa (dihitung judgeClauseVisual). */
  judgeSkor?: number | null;
  judgeGatePass?: boolean | null;
  judgeFailures?: string[] | null;
  judgeAnswers?: Record<string, string> | null;
  /** Gelombang 7: maksud klausa + status bukti + saran shot spesifik. */
  maksudKlausa?: string | null;
  buktiAda?: boolean | null;
  saranShot?: string | null;
  semuaKandidatTerlarang?: boolean | null;
  /** Gelombang 8: status pengenalan produk slot terpilih. */
  slotPengenalanProduk?: boolean | null;
  pengenalanLolos?: boolean | null;
  pengenalanKeadaan?: string | null;
  pengenalanMerekStatus?: string | null;
  pengenalanAlasan?: string | null;
  pengenalanSaran?: string | null;
  /** Ada kandidat lolos pengenalan di matriks slot ini. */
  adaKandidatPengenalanLolos?: boolean | null;
  /** Gelombang 10: peran reveal, rangkaian lengkap, adegan berulang. */
  pengenalanPeran?: PeranPengenalanSlot | string | null;
  rangkaianLengkap?: boolean | null;
  adaFullBermerek?: boolean | null;
  adeganBerulangDengan?: number[] | null;
  kekuranganSebab?: string | null;
  /** Gelombang 13: kata kunci utama slot + status bukti terpilih. */
  kataKunciId?: string | null;
  kataKunciLabel?: string | null;
  kataKunciKekuatan?: 'keras' | 'lunak' | null;
  kataKunciStatus?: 'terbukti' | 'pendukung' | 'belum_ada' | null;
  kataKunciSaran?: string | null;
  adaKandidatKataKunciTerbukti?: boolean | null;
}

export interface CoverageQcKlausa {
  slot_index: number;
  teks_klausa: string | null;
  brief: string | null;
  klip_terpilih: string | null;
  alignment: number | null;
  bagian_cocok: string[];
  bagian_hilang: string[];
  verifier_status: string | null;
  verifier_alasan: string | null;
  repick_hasil: string | null;
  judge_skor: number | null;
  judge_gate_pass: boolean | null;
  judge_failures: string[];
  judge_answers: Record<string, string> | null;
  maksud_klausa: string | null;
  bukti_ada: boolean | null;
  saran_shot: string | null;
  semua_kandidat_terlarang: boolean;
  keadaan_produk: string | null;
  merek_status: string | null;
  pengenalan_lolos: boolean | null;
  pengenalan_alasan: string | null;
  /** Gelombang 13: kata kunci klausa + status bukti + saran shot. */
  kata_kunci: string | null;
  kata_kunci_label: string | null;
  kata_kunci_kekuatan: string | null;
  kata_kunci_status: string | null;
  kata_kunci_saran: string | null;
}

/** Ambang alignment terpilih di bawahnya QC wajib memberi peringatan. */
export const AMBANG_ALIGNMENT_QC = 0.62;

export interface CoverageQcSegment {
  segment_key: string;
  label: string;
  anchor: string | null;
  subtype: string | null;
  slot_indices: number[];
  status: CoverageQcStatus;
  kebutuhan_durasi_detik: number;
  kandidat_layak_berbeda: number;
  durasi_layak_detik: number;
  slot_terpilih_gagal_syarat: number[];
  /** Slot terpilih dengan alignment < 0,62 (tak yakin). */
  slot_alignment_rendah?: number[];
  /** Slot terpilih yang verifier-nya ragu/tidak_cocok. */
  slot_verifier_ragu?: number[];
  /** Slot pengenalan terpilih gagal keadaan/merek. */
  slot_pengenalan_gagal?: number[];
  /** Gelombang 10: status segmen reveal sebagai kesatuan. */
  reveal_utama_slot?: number | null;
  reveal_lanjutan_slot?: number[];
  slot_adegan_berulang?: number[];
  /** Gelombang 13: slot kata kunci keras belum terbukti penuh. */
  slot_kata_kunci_belum_ada?: number[];
  alignment_terendah?: number | null;
  pesan: string;
  shot_disarankan: string | null;
}

export interface CoverageQcReport {
  status: CoverageQcStatus;
  skor: number;
  /** QC tidak pernah memblokir diam-diam: pengguna boleh lanjut dengan peringatan. */
  memblokir_render: false;
  dapat_dilanjutkan: true;
  ringkasan: string;
  segmen: CoverageQcSegment[];
  slot_bermasalah: number[];
  pesan: string[];
  klausa?: CoverageQcKlausa[];
  /** Gelombang 10: kekurangan adegan unik + pesan satu baris kreator. */
  kekurangan_adegan_unik?: KekuranganAdeganUnik;
  pesan_satu_baris?: string | null;
}

/**
 * QC coverage sebelum render: per segmen, apakah ada kandidat layak yang
 * berbeda (lolos syarat keras) dengan durasi cukup untuk kebutuhan slot.
 * Status: lolos / peringatan / perlu_swap (ada kandidat layak lain) /
 * perlu_footage (tidak ada kandidat layak atau durasi layak jauh kurang).
 */
export function evaluateCoverageQc(
  slots: CoverageQcSlotInput[]
): CoverageQcReport {
  const groups = new Map<string, CoverageQcSlotInput[]>();
  for (const slot of slots) {
    const key =
      slot.segmentKey != null
        ? `segmen:${slot.segmentKey}`
        : `slot:${slot.slotIndex}`;
    const arr = groups.get(key) || [];
    arr.push(slot);
    groups.set(key, arr);
  }

  const segmen: CoverageQcSegment[] = [];
  for (const [key, group] of groups) {
    const first = group[0];
    const label =
      first.segmentLabel ||
      (first.anchor ? String(first.anchor) : `Slot ${first.slotIndex + 1}`);
    const required = group.reduce(
      (acc, s) => acc + Math.max(0, Number(s.requiredDurationSec || 0)),
      0
    );
    const eligibleByKey = new Map<string, number>();
    for (const slot of group) {
      for (const cand of slot.candidates || []) {
        if (cand.usable === false || cand.hardGatePass === false) continue;
        const dur = Math.max(0, Number(cand.durationSec || 0));
        eligibleByKey.set(
          cand.key,
          Math.max(eligibleByKey.get(cand.key) || 0, dur)
        );
      }
    }
    const eligibleDistinct = eligibleByKey.size;
    const eligibleDur = Array.from(eligibleByKey.values()).reduce(
      (a, b) => a + b,
      0
    );
    const failedChosen = group
      .filter((s) => s.chosenGatePass === false)
      .map((s) => s.slotIndex);
    const suggestedShot =
      group.map((s) => s.suggestedShot).find(Boolean) || null;
    // Ketidakpastian pilihan terpilih: alignment rendah atau verifier
    // ragu/tidak_cocok tidak boleh tampil sebagai lolos.
    const alignmentOf = (s: CoverageQcSlotInput): number | null => {
      const raw = s.chosenAlignment;
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
      return raw > 1 ? raw / 100 : raw;
    };
    const lowAlignment = group.filter((s) => {
      const a = alignmentOf(s);
      return a != null && a < AMBANG_ALIGNMENT_QC;
    });
    const veryLowAlignment = lowAlignment.filter(
      (s) => (alignmentOf(s) ?? 1) < 0.45
    );
    const verifierDoubt = group.filter((s) =>
      ['ragu', 'tidak_cocok'].includes(
        String(s.verifierStatus || '').trim().toLowerCase()
      )
    );
    const verifierMismatch = verifierDoubt.filter(
      (s) => String(s.verifierStatus || '').trim().toLowerCase() === 'tidak_cocok'
    );
    const judgeGagal = group.filter((s) => s.judgeGatePass === false);
    const buktiBelumAda = group.filter(
      (s) => s.buktiAda === false || s.semuaKandidatTerlarang === true
    );
    const pengenalanGagal = group.filter(
      (s) => s.slotPengenalanProduk && s.pengenalanLolos === false
    );
    const pengenalanTanpaKandidat = pengenalanGagal.filter(
      (s) => s.adaKandidatPengenalanLolos === false
    );
    // Gelombang 13: kata kunci keras belum terbukti = flag jujur.
    const kataKunciBelum = group.filter(
      (s) =>
        s.kataKunciKekuatan === 'keras' &&
        s.kataKunciStatus != null &&
        s.kataKunciStatus !== 'terbukti'
    );
    const kataKunciTanpaKandidat = kataKunciBelum.filter(
      (s) => s.adaKandidatKataKunciTerbukti === false
    );
    const kataKunciAdaKandidat = kataKunciBelum.filter(
      (s) => s.adaKandidatKataKunciTerbukti === true
    );
    // Gelombang 10: segmen reveal dinilai sebagai kesatuan utama +
    // lanjutan; adegan berulang adalah dimensi keunikan tersendiri.
    const revealUtama = group.find((s) => s.pengenalanPeran === 'pengenalan_utama');
    const revealLanjutan = group.filter((s) => s.pengenalanPeran === 'pengenalan_lanjutan');
    const utamaBukanPengenalan = Boolean(
      revealUtama && revealUtama.pengenalanLolos === false
    );
    const fullDiLanjutan = revealLanjutan.filter((s) => s.rangkaianLengkap);
    const adeganBerulang = group.filter(
      (s) => Array.isArray(s.adeganBerulangDengan) && s.adeganBerulangDengan.length > 0
    );
    const alignments = group
      .map(alignmentOf)
      .filter((a): a is number => a != null);
    const alignmentTerendah =
      alignments.length > 0 ? Math.min(...alignments) : null;
    const uncertaintyText = [
      ...lowAlignment.map(
        (s) =>
          `slot ${s.slotIndex + 1} alignment keselarasan rendah (${(alignmentOf(s) ?? 0).toFixed(2).replace('.', ',')} < 0,62)`
      ),
      ...verifierDoubt.map(
        (s) =>
          `slot ${s.slotIndex + 1} verifier ${String(s.verifierStatus).replace('_', ' ')}${typeof s.verifierSkor === 'number' ? ` (skor ${Math.round(s.verifierSkor)})` : ''}`
      ),
      ...judgeGagal.map(
        (s) => `slot ${s.slotIndex + 1} judge gagal gerbang keras${s.judgeFailures?.length ? ` (${s.judgeFailures.join(', ')})` : ''}`
      ),
      ...buktiBelumAda.map(
        (s) => `slot ${s.slotIndex + 1} bukti maksud klausa belum ada${s.maksudKlausa ? ` (${s.maksudKlausa})` : ''}`
      ),
      ...kataKunciBelum.map(
        (s) =>
          `slot ${s.slotIndex + 1} kata kunci "${s.kataKunciLabel || s.kataKunciId}" ${s.kataKunciStatus === 'pendukung' ? 'baru pendukung terdekat, bukti penuhnya belum ada' : 'belum ada visual pembuktinya'}${s.kataKunciSaran ? ` — saran: ${s.kataKunciSaran}` : ''}`
      ),
      ...pengenalanGagal.map(
        (s) =>
          `slot ${s.slotIndex + 1} pengenalan produk gagal${s.pengenalanKeadaan ? ` (keadaan ${s.pengenalanKeadaan})` : ''}${s.pengenalanMerekStatus ? `, merek ${s.pengenalanMerekStatus.replace('_', ' ')}` : ''}${s.pengenalanAlasan ? `: ${s.pengenalanAlasan}` : ''}`
      ),
    ].join('; ');

    let status: CoverageQcStatus;
    let pesan: string;
    const coverageText = `kandidat layak berbeda ${eligibleDistinct}, durasi layak ${eligibleDur.toFixed(1)} dtk dari kebutuhan ${required.toFixed(1)} dtk`;
    if (eligibleDistinct === 0) {
      status = 'perlu_footage';
      pesan = `${label}: tidak ada kandidat yang lolos syarat keras (${coverageText}). Perlu footage baru.${uncertaintyText ? ` Pilihan saat ini juga tak yakin: ${uncertaintyText}.` : ''}`;
    } else if (required > 0 && eligibleDur < required * 0.5) {
      status = 'perlu_footage';
      pesan = `${label}: durasi kandidat layak jauh kurang (${coverageText}). Perlu footage tambahan.${uncertaintyText ? ` Pilihan saat ini juga tak yakin: ${uncertaintyText}.` : ''}`;
    } else if (buktiBelumAda.length > 0 && eligibleDistinct === 0) {
      status = 'perlu_footage';
      pesan = `${label}: bukti maksud klausa belum ada — ${uncertaintyText}. Perlu footage pembuktian baru (${coverageText}).`;
    } else if (adeganBerulang.length > 0) {
      status = 'perlu_footage';
      pesan = `${label}: adegan yang sama masih dipakai di bagian ${adeganBerulang.map((s) => s.slotIndex + 1).join(', ')} — tambah footage adegan lain agar tiap bagian berbeda (${coverageText}).`;
    } else if (utamaBukanPengenalan && revealUtama?.adaKandidatPengenalanLolos === false) {
      status = 'perlu_footage';
      pesan = `${label}: awal reveal belum memperlihatkan kemasan utuh/unboxing/merek — ${uncertaintyText}. ${revealUtama.pengenalanSaran || saranShotPengenalanProduk(null)} (${coverageText}).`;
    } else if (fullDiLanjutan.length > 0 && group.some((s) => s.adaFullBermerek)) {
      status = 'perlu_swap';
      pesan = `${label}: rangkaian unboxing lengkap tampil di slot lanjutan reveal, bukan di awalnya — pindahkan ke slot pertama reveal (${coverageText}).`;
    } else if (pengenalanTanpaKandidat.length > 0) {
      status = 'perlu_footage';
      pesan = `${label}: belum ada shot unboxing/merek untuk slot pengenalan — ${uncertaintyText}. ${pengenalanTanpaKandidat.map((x) => x.pengenalanSaran).find(Boolean) || saranShotPengenalanProduk(null)} (${coverageText}).`;
    } else if (kataKunciTanpaKandidat.some((x) => x.kataKunciStatus === 'belum_ada')) {
      status = 'perlu_footage';
      pesan = `${label}: kata kunci keras belum ada visual pembuktinya — ${uncertaintyText}. Render tetap bisa jalan; rekam shot pembukti yang disarankan (${coverageText}).`;
    } else if (kataKunciAdaKandidat.length > 0) {
      status = 'perlu_swap';
      pesan = `${label}: kata kunci keras belum terbukti pada klip terpilih padahal ada kandidat pembukti — ${uncertaintyText}. Tukar ke kandidat pembukti (${coverageText}).`;
    } else if (kataKunciBelum.length > 0) {
      status = 'peringatan';
      pesan = `${label}: kata kunci keras baru pendukung terdekat — ${uncertaintyText}. Render bisa lanjut, tetapi bukti penuhnya belum ada (${coverageText}).`;
    } else if (pengenalanGagal.length > 0) {
      status = 'perlu_swap';
      pesan = `${label}: slot pengenalan belum menampilkan produk terbungkus/dikeluarkan/baru dibuka/merek ditunjukkan — ${uncertaintyText}. Tukar ke kandidat pengenalan yang lolos atau rekam shot unboxing/merek (${coverageText}).`;
    } else if (judgeGagal.length > 0 || buktiBelumAda.length > 0) {
      status = 'perlu_swap';
      pesan = `${label}: judge/bukti maksud belum lolos — ${uncertaintyText}. Tukar klip atau rekam shot pembuktian (${coverageText}).`;
    } else if (failedChosen.length > 0) {
      status = 'perlu_swap';
      pesan = `${label}: slot ${failedChosen.map((i) => i + 1).join(', ')} terpilih belum lolos syarat keras, tetapi ada kandidat layak lain (${coverageText}). Tukar klip slot tersebut.${uncertaintyText ? ` Selain itu ${uncertaintyText}.` : ''}`;
    } else if (verifierMismatch.length > 0 || veryLowAlignment.length > 0) {
      status = 'perlu_swap';
      pesan = `${label}: pilihan klip tak yakin — ${uncertaintyText}. Periksa/tukar klip slot tersebut (${coverageText}).`;
    } else if (lowAlignment.length > 0 || verifierDoubt.length > 0) {
      status = 'peringatan';
      pesan = `${label}: pilihan klip tak yakin — ${uncertaintyText}. Render bisa lanjut, tetapi pertimbangkan menukar klip slot tersebut (${coverageText}).`;
    } else if (
      (required > 0 && eligibleDur < required * 0.85) ||
      (eligibleDistinct < group.length && eligibleDur < required * 1.1)
    ) {
      status = 'peringatan';
      pesan = `${label}: coverage tipis (${coverageText}); render bisa lanjut, tetapi variasi/durasi cadangan terbatas.`;
    } else {
      status = 'lolos';
      pesan = `${label}: coverage cukup (${coverageText}).`;
    }

    segmen.push({
      segment_key: key,
      label,
      anchor: first.anchor ? String(first.anchor) : null,
      subtype: first.segmentSubtype || null,
      slot_indices: group.map((s) => s.slotIndex),
      status,
      kebutuhan_durasi_detik: Number(required.toFixed(3)),
      kandidat_layak_berbeda: eligibleDistinct,
      durasi_layak_detik: Number(eligibleDur.toFixed(3)),
      slot_terpilih_gagal_syarat: failedChosen,
      slot_alignment_rendah: lowAlignment.map((s) => s.slotIndex),
      slot_verifier_ragu: Array.from(new Set([
        ...verifierDoubt.map((s) => s.slotIndex),
        ...judgeGagal.map((s) => s.slotIndex),
        ...buktiBelumAda.map((s) => s.slotIndex),
      ])),
      slot_pengenalan_gagal: pengenalanGagal.map((s) => s.slotIndex),
      reveal_utama_slot: revealUtama ? revealUtama.slotIndex : null,
      reveal_lanjutan_slot: revealLanjutan.map((s) => s.slotIndex),
      slot_adegan_berulang: adeganBerulang.map((s) => s.slotIndex),
      slot_kata_kunci_belum_ada: kataKunciBelum.map((s) => s.slotIndex),
      alignment_terendah:
        alignmentTerendah == null
          ? null
          : Number(alignmentTerendah.toFixed(4)),
      pesan,
      shot_disarankan:
        status === 'perlu_footage' || status === 'perlu_swap'
          ? kataKunciBelum.map((x) => x.kataKunciSaran).find(Boolean) ||
            pengenalanGagal.map((x) => x.pengenalanSaran).find(Boolean) ||
            suggestedShot
          : null,
    });
  }

  const rank: Record<CoverageQcStatus, number> = {
    lolos: 0,
    peringatan: 1,
    perlu_swap: 2,
    perlu_footage: 3,
  };
  const statusScore: Record<CoverageQcStatus, number> = {
    lolos: 100,
    peringatan: 75,
    perlu_swap: 45,
    perlu_footage: 15,
  };
  const worst = segmen.reduce<CoverageQcStatus>(
    (acc, s) => (rank[s.status] > rank[acc] ? s.status : acc),
    'lolos'
  );
  const totalDur = segmen.reduce((a, s) => a + s.kebutuhan_durasi_detik, 0);
  const skor =
    segmen.length === 0
      ? 100
      : Math.round(
          totalDur > 0
            ? segmen.reduce(
                (a, s) => a + statusScore[s.status] * s.kebutuhan_durasi_detik,
                0
              ) / totalDur
            : segmen.reduce((a, s) => a + statusScore[s.status], 0) /
                segmen.length
        );
  const slotBermasalah = Array.from(
    new Set([
      ...segmen
        .filter((s) => s.status === 'perlu_swap' || s.status === 'perlu_footage')
        .flatMap((s) => {
          const spesifik = [
            ...s.slot_terpilih_gagal_syarat,
            ...(s.slot_alignment_rendah || []),
            ...(s.slot_verifier_ragu || []),
            ...(s.slot_pengenalan_gagal || []),
            ...(s.slot_adegan_berulang || []),
            ...(s.slot_kata_kunci_belum_ada || []),
          ];
          return spesifik.length > 0 ? spesifik : s.slot_indices;
        }),
      // Segmen peringatan karena tak yakin: slotnya tetap ditandai.
      ...segmen
        .filter((s) => s.status === 'peringatan')
        .flatMap((s) => [
          ...(s.slot_alignment_rendah || []),
          ...(s.slot_verifier_ragu || []),
          ...(s.slot_kata_kunci_belum_ada || []),
        ]),
    ])
  ).sort((a, b) => a - b);
  const pasanganBerulang = new Map<string, { slotA: number; slotB: number; overlapDetik: number; sebab: 'stok_habis' | 'pool_gate' | 'terkunci' | 'post_qc'; pesan: string }>();
  for (const s of slots) {
    for (const lawan of s.adeganBerulangDengan || []) {
      const a = Math.min(s.slotIndex, lawan);
      const b = Math.max(s.slotIndex, lawan);
      const sebabRaw = String(s.kekuranganSebab || 'stok_habis');
      pasanganBerulang.set(`${a}:${b}`, {
        slotA: a, slotB: b, overlapDetik: 0,
        sebab: (['stok_habis', 'pool_gate', 'terkunci', 'post_qc'].includes(sebabRaw) ? sebabRaw : 'stok_habis') as never,
        pesan: 'adegan yang sama dipakai dua bagian',
      });
    }
  }
  const kekuranganAdeganUnik: KekuranganAdeganUnik = {
    ada: pasanganBerulang.size > 0,
    pasangan: [...pasanganBerulang.values()],
    saran: pasanganBerulang.size > 0
      ? 'Tambahkan footage adegan lain agar tiap bagian video memakai adegan berbeda.'
      : null,
  };
  const pesanSatuBaris = pesanKekuranganAdeganUnik(kekuranganAdeganUnik);
  const pesan = [
    ...segmen
      .filter((s) => s.status !== 'lolos')
      .map((s) =>
        s.shot_disarankan ? `${s.pesan} ${s.shot_disarankan}` : s.pesan
      ),
    ...(pesanSatuBaris ? [pesanSatuBaris] : []),
  ];
  return {
    status: worst,
    skor,
    memblokir_render: false,
    dapat_dilanjutkan: true,
    ringkasan:
      worst === 'lolos'
        ? 'QC coverage lolos: semua segmen punya kandidat layak berbeda dengan durasi cukup.'
        : `QC coverage: ${worst.replace('_', ' ')} pada ${segmen.filter((s) => s.status !== 'lolos').length} segmen. Render tidak diblokir; pengguna dapat lanjut dengan peringatan atau merekam/menukar klip yang disarankan.`,
    segmen,
    slot_bermasalah: slotBermasalah,
    pesan,
    kekurangan_adegan_unik: kekuranganAdeganUnik,
    pesan_satu_baris: pesanSatuBaris,
    klausa: slots.map((s) => ({
      slot_index: s.slotIndex,
      teks_klausa: s.teksKlausa || null,
      brief: s.briefRingkasan || null,
      klip_terpilih: s.klipTerpilihLabel || s.chosenKey || null,
      alignment: typeof s.chosenAlignment === 'number'
        ? (s.chosenAlignment > 1 ? s.chosenAlignment / 100 : s.chosenAlignment) : null,
      bagian_cocok: s.bagianCocok || [],
      bagian_hilang: s.bagianHilang || [],
      verifier_status: s.verifierStatus || null,
      verifier_alasan: s.verifierAlasan || null,
      repick_hasil: s.repickHasil || null,
      judge_skor: typeof s.judgeSkor === 'number' ? s.judgeSkor : null,
      judge_gate_pass: typeof s.judgeGatePass === 'boolean' ? s.judgeGatePass : null,
      judge_failures: s.judgeFailures || [],
      judge_answers: s.judgeAnswers || null,
      maksud_klausa: s.maksudKlausa || null,
      bukti_ada: typeof s.buktiAda === 'boolean' ? s.buktiAda : null,
      saran_shot: s.saranShot || s.suggestedShot || null,
      semua_kandidat_terlarang: s.semuaKandidatTerlarang === true,
      keadaan_produk: s.pengenalanKeadaan || null,
      merek_status: s.pengenalanMerekStatus || null,
      pengenalan_lolos:
        typeof s.pengenalanLolos === 'boolean' ? s.pengenalanLolos : null,
      pengenalan_alasan: s.pengenalanAlasan || null,
      kata_kunci: s.kataKunciId || null,
      kata_kunci_label: s.kataKunciLabel || null,
      kata_kunci_kekuatan: s.kataKunciKekuatan || null,
      kata_kunci_status: s.kataKunciStatus || null,
      kata_kunci_saran:
        s.kataKunciStatus && s.kataKunciStatus !== 'terbukti'
          ? s.kataKunciSaran || null
          : null,
    })),
  };
}

export function buildUnifiedContractPromptGuidance(): string {
  return (
    `Sertakan field "visual_contract" pada SETIAP beat cerita agar editor tahu persis apa yang wajib terlihat:\n` +
    `- pillar: "hook" | "solusi_produk" | "penjelasan_produk" | "penutup"\n` +
    `- strictness: "strict" untuk 4 pilar utama (Hook, Pengenalan Produk/Unboxing, Detail Bagian Penting, Closing), "flexible" untuk transisi pendukung\n` +
    `- required_visual_proof: kalimat singkat 4-10 kata apa yang WAJIB dilihat audiens\n` +
    `- required_parts: array 0-4 nama bagian/fitur fisik yang disebut narasi (mis. ["jahitan", "kerah"] atau ["tekstur", "pipet"])\n` +
    `- required_actions: array 0-3 aksi nyata yang wajib tampak (mis. ["membuka_segel", "mengoles"])\n` +
    `- preferred_shot_scale: "close-up" | "medium" | "wide" | "action" | "any"\n` +
    `- unboxing_stage_needed: "full_unboxing_sequence" | "opening_process" | "product_reveal" | "none"\n` +
    `- require_brand_visible: boolean true jika identitas merek/kemasan wajib terbaca\n` +
    `- hook_scroll_stop_criteria: array 0-3 kriteria scroll-stopper jika pillar="hook" (mis. ["gerakan_dinamis_cepat", "kontras_masalah", "entry_approach"])\n` +
    `- forbidden_visuals: array 0-3 hal yang dilarang pada beat ini (selalu hindari "exit_winddown", "empty_transition").`
  );
}





