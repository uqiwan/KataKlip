/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pengenalan produk sebagai solusi (Gelombang 8, pekerja A).
 *
 * Slot kedua sesudah Hook adalah momen produk solusi diperkenalkan:
 * produk masih terbungkus, dikeluarkan, baru dibuka, atau mereknya
 * ditunjukkan (nametag/label didekatkan sampai terbaca) — BUKAN produk
 * yang sudah dipakai model, dan bukan detail bahan jarak dekat (itu
 * slot berikutnya).
 *
 * Modul murni: tanpa fs/ffmpeg/DOM/jaringan, deterministik. Dipakai
 * planner server maupun lokal untuk:
 * - mengklasifikasikan keadaan produk dari metadata vision yang sudah
 *   ada (unboxing_stage, is_unboxing_reveal, is_packaging_hero,
 *   is_product_in_use, content_category, visible_text_ocr,
 *   brand_visibility_score, event_label, visual_summary,
 *   visible_actions, visible_parts, warna_dominan_produk,
 *   varian_label, beserta varian camelCase-nya), termasuk field
 *   eksplisit baru keadaan_produk/product_state/produk_keadaan;
 * - menilai kandidat footage untuk slot pengenalan, termasuk kecocokan
 *   merek yang disebut narasi/brief dengan merek yang terbaca (OCR);
 * - mengenali slot pengenalan dari pillar/anchor/maksud/panduan;
 * - membentuk jendela unboxing mikro yang mulai di awal rangkaian dan
 *   berhenti sesudah reveal, sebelum produk mulai dipakai;
 * - memeriksa kesinambungan warna/varian kemasan ke shot berikutnya.
 *
 * Metadata lama tanpa label keadaan tetap jalan lewat flag + heuristik
 * teks Indonesia/Inggris. Semua fungsi aman terhadap null/undefined.
 */

export type KeadaanProduk =
  | 'terbungkus'
  | 'dikeluarkan'
  | 'baru_dibuka'
  | 'merek_ditunjukkan'
  | 'dipakai_model'
  | 'detail_bahan'
  | 'lainnya';

export type SumberKlasifikasiKeadaan =
  | 'metadata'
  | 'heuristik'
  | 'tidak_diketahui';

export interface HasilKlasifikasiKeadaan {
  keadaan: KeadaanProduk;
  /** 0..1 */
  keyakinan: number;
  sumber: SumberKlasifikasiKeadaan;
  alasan: string;
}

/**
 * Metadata vision satu kandidat/event. Semua field opsional; snake_case
 * dan camelCase sama-sama diterima karena server dan planner lokal
 * menulis bentuk yang berbeda.
 */
export interface MetadataKeadaanProduk {
  // Field eksplisit keadaan (baru, Gelombang 8).
  keadaan_produk?: string | null;
  keadaanProduk?: string | null;
  product_state?: string | null;
  productState?: string | null;
  produk_keadaan?: string | null;
  produkKeadaan?: string | null;
  // Metadata vision lama.
  unboxing_stage?: string | null;
  unboxingStage?: string | null;
  is_unboxing_reveal?: boolean | null;
  isUnboxingReveal?: boolean | null;
  is_packaging_hero?: boolean | null;
  isPackagingHero?: boolean | null;
  is_product_in_use?: boolean | null;
  isProductInUse?: boolean | null;
  content_category?: string | null;
  contentCategory?: string | null;
  visible_text_ocr?: string[] | string | null;
  visibleTextOcr?: string[] | string | null;
  ocr?: string[] | string | null;
  brand_visibility_score?: number | null;
  brandVisibilityScore?: number | null;
  event_label?: string | null;
  eventLabel?: string | null;
  visual_summary?: string | null;
  visualSummary?: string | null;
  visible_actions?: string[] | string | null;
  visibleActions?: string[] | string | null;
  visible_parts?: string[] | string | null;
  visibleParts?: string[] | string | null;
  // Gelombang 12: label vision Inggris sering hanya ada di field ini
  // (visible_objects/visual_tags), bukan di ringkasan/aksi/bagian.
  visible_objects?: string[] | string | null;
  visibleObjects?: string[] | string | null;
  visual_tags?: string[] | string | null;
  visualTags?: string[] | string | null;
  human_presence?: string | null;
  humanPresence?: string | null;
  affiliate_pillar?: string | null;
  affiliatePillar?: string | null;
  scene_class?: string | null;
  sceneClass?: string | null;
  warna_dominan_produk?: string | null;
  warnaDominanProduk?: string | null;
  varian_label?: string | null;
  varianLabel?: string | null;
  has_color_variants?: boolean | null;
  hasColorVariants?: boolean | null;
  macro_detail_quality?: number | null;
  macroDetailQuality?: number | null;
  // Gelombang 11: kategori produk (bukan kategori konten) untuk
  // mengenali kemasan khas kategori — pakaian dalam plastik
  // transparan terlipat berlabel, handphone/elektronik dalam box.
  kategori_produk?: string | null;
  kategoriProduk?: string | null;
  product_category?: string | null;
  productCategory?: string | null;
  kategori?: string | null;
  brief?: string | null;
  panduan_visual?: string | null;
  panduanVisual?: string | null;
  [key: string]: unknown;
}

/** Konteks kategori dari brief/panduan/klausa bila metadata tidak memuatnya. */
export interface OpsiKlasifikasiKeadaan {
  kategoriProduk?: string | null;
  kategori_produk?: string | null;
  brief?: string | null;
  panduanVisual?: string | null;
  panduan_visual?: string | null;
  teksKlausa?: string | null;
}

export type StatusMerekTerbaca = 'cocok' | 'beda' | 'tidak_terbaca';

export interface HasilCocokMerek {
  status: StatusMerekTerbaca;
  /** Skor kemiripan merek terbaca terhadap merek disebut, 0..1. */
  skor: number;
  /** Teks OCR apa adanya (trim, tanpa entri kosong). */
  teksTerbaca: string[];
}

export interface OpsiCocokMerek {
  /**
   * Seberapa fokus/terbaca merek di frame (0..1, dari
   * brand_visibility_score). Bila tinggi (>= 0.7), token proper yang
   * jelas bukan merek disebut dihitung sebagai merek beda; tanpa
   * konteks ini OCR asing diperlakukan konservatif (tidak_terbaca)
   * agar teks kemasan lain tidak menjadi kontradiksi palsu.
   */
  brandVisibilityScore?: number | null;
  brand_visibility_score?: number | null;
  skorVisibilitasMerek?: number | null;
}

export interface NilaiPengenalanProduk {
  lolos: boolean;
  /** 0..100; makin tinggi makin layak jadi slot pengenalan. */
  skor: number;
  keadaan: KeadaanProduk;
  /** 0..1, dari klasifikasi keadaan. */
  keyakinan: number;
  /** true bila metadata menunjukkan rangkaian unboxing lengkap. */
  rangkaianLengkap: boolean;
  merek: HasilCocokMerek & { disebut: string | null };
  /** Penjelasan positif + catatan (mis. merek belum terbaca). */
  alasan: string[];
  /** Alasan gagal keras; kosong bila lolos. */
  gagal: string[];
}

export interface InputSlotPengenalan {
  pillar?: string | null;
  affiliate_pillar?: string | null;
  anchorType?: string | null;
  anchor_type?: string | null;
  maksud?: string | null;
  intent?: string | null;
  indeks?: number | null;
  index?: number | null;
  teks?: string | null;
  text?: string | null;
  /** Teks VO slot (varian nama dari planner/beam). */
  narrationText?: string | null;
  narasi?: string | null;
  spokenDialogue?: string | null;
  dialogue?: string | null;
  visualDirection?: string | null;
  visual_direction?: string | null;
  panduanVisual?: string | null;
  arahan_visual?: string | null;
  // Gelombang 11: identitas segmen; subtype reveal_curiosity tidak
  // boleh diveto panduan walau nama segmen ternormalisasi tanpa
  // kata reveal.
  segmen_subtype?: string | null;
  segment_subtype?: string | null;
  subtype?: string | null;
  segmen_nama?: string | null;
  segment_name?: string | null;
  nama_segmen?: string | null;
  struktur_asli?: {
    nama_segmen?: string | null;
    subtype?: string | null;
  } | null;
  [key: string]: unknown;
}

export interface InputJendelaUnboxingMikro {
  /** Awal jendela sumber yang tersedia (detik). */
  mulai: number;
  /** Akhir jendela sumber yang tersedia (detik). */
  akhir: number;
  /** Awal rangkaian unboxing bila diketahui (kemasan masih utuh). */
  awalRangkaian?: number | null;
  /** Momen puncak reveal (produk/merek pertama terlihat utuh). */
  puncak?: number | null;
  /** Momen produk mulai dipakai model; jendela berhenti sebelum ini. */
  mulaiDipakai?: number | null;
  /** Durasi target jendela (detik), mis. durasi klausa pengenalan. */
  durasiTarget?: number | null;
}

export interface JendelaUnboxingMikro {
  mulai: number;
  akhir: number;
  alasan: string;
}

export interface HasilKesinambunganKemasan {
  lolos: boolean;
  alasan: string;
  /** Perbedaan eksplisit yang ditemukan (kosong bila lolos). */
  perbedaan: string[];
}

// ---------------------------------------------------------------------------
// Util normalisasi
// ---------------------------------------------------------------------------

function bulat3(n: number): number {
  return Number(n.toFixed(3));
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/** Huruf kecil, tanpa aksen, pemisah _/- menjadi spasi, spasi diringkas. */
function normalisasiTeks(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Kunci perbandingan nama: huruf kecil tanpa aksen/spasi/tanda baca. */
export function normalisasiNamaMerek(raw: unknown): string {
  return normalisasiTeks(raw).replace(/[^a-z0-9]+/g, '');
}

function daftarTeks(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((t) => {
        if (t && typeof t === 'object') {
          const o = t as Record<string, unknown>;
          return String(o.label ?? o.name ?? o.text ?? o.value ?? o.title ?? '').trim();
        }
        return String(t ?? '').trim();
      })
      .filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[\n;|]+/)
      .map((t) => t.trim())
      .filter(Boolean);
  }
  return [];
}

function ambilString(meta: MetadataKeadaanProduk, ...kunci: string[]): string {
  for (const k of kunci) {
    const v = meta[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function ambilBoolean(
  meta: MetadataKeadaanProduk,
  ...kunci: string[]
): boolean | null {
  for (const k of kunci) {
    const v = meta[k];
    if (typeof v === 'boolean') return v;
  }
  return null;
}

function ambilAngka(
  meta: MetadataKeadaanProduk,
  ...kunci: string[]
): number | null {
  for (const k of kunci) {
    const v = meta[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) {
      return Number(v);
    }
  }
  return null;
}

function skorVisibilitasMerek(meta: MetadataKeadaanProduk): number | null {
  const v = ambilAngka(
    meta,
    'brand_visibility_score',
    'brandVisibilityScore',
    'skor_visibilitas_merek',
    'skorVisibilitasMerek'
  );
  return v == null ? null : clamp01(v);
}

function ocrDariMeta(meta: MetadataKeadaanProduk): string[] {
  for (const k of ['visible_text_ocr', 'visibleTextOcr', 'ocr', 'teks_terbaca', 'teksTerbaca']) {
    const daftar = daftarTeks(meta[k]);
    if (daftar.length) return daftar;
  }
  return [];
}

/**
 * Blob teks deskriptif untuk heuristik (label, ringkasan, aksi, bagian).
 * Gelombang 12: visible_objects/visual_tags/human_presence/
 * affiliate_pillar/scene_class ikut dibaca bila ada di meta — label
 * Inggris "clear plastic packaging / folded pants / hangtag / held by
 * hand" sering hanya muncul di field itu dan dulu gugur jadi detail.
 */
function blobDeskriptif(meta: MetadataKeadaanProduk): string {
  const bagian = [
    ambilString(meta, 'event_label', 'eventLabel'),
    ambilString(meta, 'visual_summary', 'visualSummary'),
    ...daftarTeks(meta.visible_actions ?? meta.visibleActions),
    ...daftarTeks(meta.visible_parts ?? meta.visibleParts),
    ...daftarTeks(meta.visible_objects ?? meta.visibleObjects),
    ...daftarTeks(meta.visual_tags ?? meta.visualTags),
    ambilString(meta, 'human_presence', 'humanPresence'),
    ambilString(meta, 'affiliate_pillar', 'affiliatePillar'),
    ambilString(meta, 'scene_class', 'sceneClass'),
  ];
  return normalisasiTeks(bagian.join(' '));
}

// ---------------------------------------------------------------------------
// Klasifikasi keadaan produk
// ---------------------------------------------------------------------------

const PRIORITAS_PENGENALAN: Record<KeadaanProduk, number> = {
  terbungkus: 1,
  dikeluarkan: 2,
  baru_dibuka: 3,
  merek_ditunjukkan: 4,
  dipakai_model: 0,
  detail_bahan: 0,
  lainnya: 0,
};

/** Keadaan yang sah untuk slot pengenalan produk sesudah Hook. */
export function isKeadaanPengenalan(keadaan: KeadaanProduk): boolean {
  return PRIORITAS_PENGENALAN[keadaan] > 0;
}

/**
 * Nilai urutan keadaan pengenalan: terbungkus (1) < dikeluarkan (2) <
 * baru_dibuka (3) < merek_ditunjukkan (4); keadaan lain 0. Rangkaian
 * unboxing lengkap dinilai lebih tinggi lagi di nilaiPengenalanProduk
 * karena ia memperlihatkan seluruh perjalanan kemasan utuh -> merek.
 */
export function prioritasKeadaanPengenalan(keadaan: KeadaanProduk): number {
  return PRIORITAS_PENGENALAN[keadaan] ?? 0;
}

/** true bila metadata menunjukkan rangkaian unboxing lengkap. */
export function isRangkaianUnboxingLengkap(
  meta: MetadataKeadaanProduk | null | undefined
): boolean {
  if (!meta || typeof meta !== 'object') return false;
  const stage = normalisasiTeks(
    ambilString(meta, 'unboxing_stage', 'unboxingStage')
  );
  if (stage === 'full unboxing sequence' || stage === 'full sequence') {
    return true;
  }
  const eksplisit = normalisasiTeks(
    ambilString(
      meta,
      'keadaan_produk',
      'keadaanProduk',
      'product_state',
      'productState',
      'produk_keadaan',
      'produkKeadaan'
    )
  );
  if (/\b(full|complete|lengkap)\b.*\b(unboxing|rangkaian|sequence)\b/.test(eksplisit)) {
    return true;
  }
  const blob = blobDeskriptif(meta);
  return /\b(rangkaian lengkap|full unboxing|complete unboxing|dari terbungkus sampai|kemasan utuh.*(dibuka|merek)|sealed.*(opened|reveal).*brand)\b/.test(
    blob
  );
}

/** Petakan nilai keadaan eksplisit (Indonesia/Inggris) ke KeadaanProduk. */
function petakanNilaiKeadaan(raw: string): KeadaanProduk | null {
  const t = normalisasiTeks(raw);
  if (!t) return null;
  if (
    /\b(dipakai|worn|in use|being used|try on|demo pemakaian|sedang dipakai|model memakai|on model)\b/.test(t)
  ) {
    return 'dipakai_model';
  }
  if (
    /\b(detail bahan|detail produk|macro|makro|close ?up bahan|tekstur|jahitan|fabric detail|material detail)\b/.test(t)
  ) {
    return 'detail_bahan';
  }
  if (
    /\b(merek ditunjukkan|brand shown|brand reveal|nametag|name tag|label merek|logo merek|menunjukkan merek|showing (the )?brand|brand hero)\b/.test(t)
  ) {
    return 'merek_ditunjukkan';
  }
  if (
    /\b(baru dibuka|sedang dibuka|membuka kemasan|opening|unboxing|just opened|being opened|opening process|full unboxing)\b/.test(t)
  ) {
    return 'baru_dibuka';
  }
  if (
    /\b(dikeluarkan|taken out|removed from|product reveal|reveal|keluar dari (kotak|kemasan)|unboxed)\b/.test(t)
  ) {
    return 'dikeluarkan';
  }
  if (
    /\b(terbungkus|tersegel|sealed|unopened|kemasan utuh|kemasan plastik|plastik transparan|plastik bening|box utuh|kotak utuh|terlipat di dalam|masih dalam kemasan|in packaging|packaged|packaging hero|clear plastic packaging|transparent plastic packaging|plastic packaging|sealed plastic|folded in (plastic|packaging)|still in packaging|packaging with hangtag|hangtag on packaging)\b/.test(t)
  ) {
    return 'terbungkus';
  }
  if (t === 'lainnya' || t === 'other' || t === 'none' || t === 'tidak ada') {
    return 'lainnya';
  }
  // Nilai persis nama keadaan itu sendiri.
  const persis = t.replace(/ /g, '_') as KeadaanProduk;
  if (persis in PRIORITAS_PENGENALAN) return persis;
  return null;
}

const RE_DIPAKAI_HEURISTIK =
  /\b(model|perempuan|wanita|pria|orang|cewek|cowok|ia|dia|she|he|woman|man|girl)\b[^.]{0,40}\b(memakai|mengenakan|menggunakan|wearing|wears|using)\b|\b(sedang|lagi|tengah|sudah)\s+(dipakai|memakai|mengenakan|digunakan|menggunakan)\b|\bdipakai\s+(model|di badan|di wajah|di kulit|langsung|seharian)\b|\b(worn by|being worn|try on|trying on|demo pemakaian|product in use|in use by)\b|\b(mengoleskan|mengoles|applying|applies)\b[^.]{0,30}\b(wajah|kulit|face|skin|bibir|lengan)\b|\b(memakai|mengenakan)\s+(produk|celana|kulot|baju|dress|sepatu|tas|hijab|jaket|rok|atasan|bawahan|kaos|kemeja|gamis|tunik)\b|\bmenggunakan\s+(produk|handphone|smartphone|ponsel|hp|serum|skincare)\b/;
const RE_MEREK_DITUNJUK_HEURISTIK =
  /\b(menunjuk|menunjukkan|mendekatkan|mengarahkan|memperlihatkan|pointing( at| to)?|showing|holds? up|bringing closer)\b[^.]{0,40}\b(merek|brand|label|nametag|name tag|logo)\b|\b(nametag|name tag|label merek|logo merek|brand label|merek)\b[^.]{0,40}\b(terbaca|jelas|dekat kamera|ditunjuk|didekatkan|fokus|readable|clear|close to (the )?camera)\b|\b(merek|brand)\b[^.]{0,20}\b(ditunjukkan|ditunjuk|terbaca jelas|shown)\b/;
const RE_DIKELUARKAN_HEURISTIK =
  /\b(mengeluarkan|dikeluarkan|mengambil keluar|taken out|taking out|removed from|removing from|pull(s|ing)? (it )?out of)\b[^.]{0,40}\b(kotak|kemasan|box|package|packaging|dus|kardus)?\b|\b(taking|takes|pulling|pulls|removing|removes|lifting|lifts)\b[^.]{0,30}\bout of\b|\bproduk\b[^.]{0,30}\b(dikeluarkan|keluar dari (kotak|kemasan))\b|\bproduct reveal\b|\breveal produk\b/;
const RE_BARU_DIBUKA_HEURISTIK =
  /\b(membuka|dibuka|merobek|menyobek|membongkar|unboxing|opening|tearing|ripping)\b[^.]{0,40}\b(kemasan|kotak|segel|plastik|box|package|seal|dus|kardus|paket)\b|\bbaru (saja )?dibuka\b|\bjust opened\b|\bproses membuka\b|\bunboxing\b/;
const RE_TERBUNGKUS_HEURISTIK =
  /\b(masih terbungkus|masih tersegel|terbungkus rapi|kemasan utuh|kemasan masih utuh|sealed package|sealed packaging|sealed plastic|still sealed|unopened|produk dalam (kotak|kemasan)|di dalam kemasan|kemasan produk utuh|packaging hero|kotak produk utuh|clear plastic packaging|transparent plastic packaging|plastic packaging|still in packaging|folded (pants|trousers|garment|clothes|product) in (plastic|packaging|a bag)|packaging with (a )?hangtag)\b/;
const RE_DETAIL_HEURISTIK =
  /\b(macro|makro|detail bahan|close ?up)\b[^.]{0,40}\b(jahitan|tekstur|serat|bahan|kain|stitching|fabric|texture)?\b|\b(jahitan|tekstur kain|serat kain|stitching|fabric texture)\b[^.]{0,30}\b(dekat|jelas|rapi|detail|close)\b|\bdetail (jahitan|tekstur|bahan|kain)\b/;

// Gelombang 11: "mau/siap dipakai" adalah awal demo, bukan unboxing.
// Produk yang baru mau/siap dipakai (tanpa kemasan utuh yang masih
// terlihat) tidak boleh lolos slot pengenalan hanya karena stage-nya
// bernama product_reveal.
// Aksi menunjuk/mendekatkan merek adalah merek_ditunjukkan; merek
// yang sekadar terbaca pada kemasan utuh tetap terbungkus (status
// merek dinilai terpisah, dan tier beam terbungkus-bermerek).
const RE_AKSI_MENUNJUK_MEREK =
  /\b(menunjuk|menunjukkan|mendekatkan|mengarahkan|pointing( at| to)?|holds? up|bringing closer)\b[^.]{0,40}\b(merek|brand|label|nametag|name tag|logo)\b|\b(nametag|name tag|label merek|logo merek)\b[^.]{0,40}\b(ditunjuk|didekatkan|dekat kamera|close to (the )?camera)\b/;
const RE_MAU_DIPAKAI_HEURISTIK =
  /\b(mau|akan|siap|hendak|ingin|pengen|pingin|berencana)\s+(untuk\s+)?(dipakai|memakai|mengenakan|pakai|digunakan|menggunakan)\b|\bsiap\s+pakai\b|\b(about to|ready to|going to|will)\s+(wear|use)\b/;

// Kemasan khas kategori (arufi): pakaian/celana datang dalam kemasan
// plastik transparan, produk terlipat di dalam, label/merek pada
// plastik; handphone/elektronik datang dalam box/kotak. Itu sinyal
// terbungkus/awal unboxing — produk polos terlipat tanpa plastik
// atau handphone polos tanpa box BUKAN sinyal ini.
const RE_KATA_PAKAIAN =
  /\b(celana|kulot|pakaian|baju|dress|hijab|jaket|rok|atasan|bawahan|kaos|kemeja|legging|gamis|tunik|blus|blouse|shirt|pants|trousers|clothing|clothes|garment|apparel|fashion)\b/;
const RE_KATA_ELEKTRONIK =
  /\b(handphone|smartphone|ponsel|elektronik|gadget|tablet|laptop|earphone|earbuds|headphone|smartwatch|kamera|charger|powerbank|speaker|iphone|android|hp)\b/;
const RE_PLASTIK_TRANSPARAN =
  /\b(kemasan|bungkus|plastik)\b[^.]{0,30}\b(transparan|bening)\b|\b(transparan|bening)\b[^.]{0,30}\b(kemasan|bungkus|plastik)\b|\b(clear|transparent)\s+plastic\b|\bplastic\s+(packaging|bag|wrap|wrapper)\b|\bpackaging\s+plastic\b/;
const RE_TERLIPAT_DALAM_KEMASAN =
  /\b(terlipat|dilipat|lipatan)\b[^.]{0,40}\b(di dalam|dalam)\b[^.]{0,24}\b(plastik|kemasan|bungkus)\b|\b(di dalam|dalam)\b[^.]{0,24}\b(plastik|kemasan|bungkus)\b[^.]{0,40}\b(terlipat|dilipat|lipatan)\b|\bfolded\b[^.]{0,40}\b(in|inside)\b[^.]{0,24}\b(plastic|packaging|bag|wrapper)\b|\b(in|inside)\b[^.]{0,24}\b(plastic|packaging|bag)\b[^.]{0,40}\bfolded\b|\bfolded\s+(pants|trousers|garment|clothes|clothing|product)\b/;
const RE_LABEL_PADA_KEMASAN =
  /\b(label|merek|logo|brand|nametag|name tag|hangtag|hang tag)\b[^.]{0,36}\b(pada|di|on|attached to|attached)\b[^.]{0,24}\b(plastik|kemasan|bungkus|box|kotak|dus|kardus|plastic|packaging|bag)\b|\b(plastik|kemasan|bungkus|box|kotak|plastic|packaging|bag)\b[^.]{0,36}\b(label|merek|logo|brand|hangtag|hang tag|nametag|name tag)\b/;
// Gelombang 12: kemasan dipegang tangan (held by hand / tangan
// memegang kemasan plastik ber-hangtag) adalah shot reveal persis.
const RE_KEMASAN_DIPEGANG =
  /\b(held by hand|held in hand|hand holding|hands holding|holding)\b[^.]{0,40}\b(plastic|packaging|package|bag|hangtag|product|pants|trousers)\b|\b(plastic|packaging|package|bag)\b[^.]{0,40}\b(held by hand|held in hand|in hand)\b|\b(dipegang|memegang|tangan memegang)\b[^.]{0,40}\b(kemasan|plastik|bungkus|hangtag|produk|celana)\b|\b(kemasan|plastik|bungkus)\b[^.]{0,40}\b(dipegang|di tangan)\b/;
const RE_HANGTAG_KEMASAN =
  /\b(hangtag|hang tag)\b[^.]{0,48}\b(plastic|packaging|package|bag|sealed|unopened|folded|held|kemasan|plastik|terbungkus|tersegel|terlipat|dipegang)\b|\b(plastic|packaging|package|bag|sealed|unopened|folded|held|kemasan|plastik|terbungkus|tersegel|terlipat|dipegang)\b[^.]{0,48}\b(hangtag|hang tag)\b/;
const RE_BOX_ELEKTRONIK =
  /\b(box|kotak|dus|kardus)\b[^.]{0,40}\b(handphone|smartphone|ponsel|elektronik|gadget|tablet|laptop|earphone|earbuds|headphone|smartwatch|kamera|charger|powerbank|speaker|iphone|android|hp)\b|\b(handphone|smartphone|ponsel|elektronik|gadget|tablet|laptop|earphone|earbuds|headphone|smartwatch|kamera|charger|powerbank|speaker|iphone|android|hp)\b[^.]{0,40}\b(box|kotak|dus|kardus)\b/;
const RE_KEMASAN_UTUH_KUAT =
  /\b(masih terbungkus|masih tersegel|terbungkus rapi|kemasan utuh|kemasan masih utuh|kemasan produk utuh|kotak produk utuh|box utuh|kotak utuh|sealed package|sealed box|sealed packaging|sealed plastic|still sealed|unopened|kemasan bermerek|box bermerek|kotak bermerek|kemasan plastik|bungkus plastik|segel kemasan|segel box|segel kotak|masih di dalam (kemasan|plastik|box|kotak)|produk dalam (kotak|kemasan|box|plastik)|di dalam kemasan|packaging hero|clear plastic packaging|transparent plastic packaging|plastic packaging|still in packaging|packaging with (a )?hangtag)\b/;
const RE_KEMASAN_SUBJEK =
  /\b(close ?up|detail|sorot|menyorot|memperlihatkan|menunjukkan|menunjuk|dipegang|memegang|ditunjukkan|terlihat jelas|held|holding|hangtag|hang tag)\b[^.]{0,36}\b(kemasan|plastik|box|kotak|bungkus|plastic|packaging|package|bag)\b|\b(kemasan|plastik|box|kotak|bungkus|plastic|packaging|package|bag)\b[^.]{0,36}\b(close ?up|detail|terbaca|merek|label|logo|utuh|transparan|bening|segel|tersegel|bermerek|produk|hangtag|hang tag|held|sealed|unopened|folded|clear|transparent)\b/;

/** Buang klausa negasi pakai ("belum/sebelum/jangan dipakai") sebelum uji dipakai. */
function tanpaNegasiPakai(blob: string): string {
  return blob.replace(
    /\b(belum|sebelum|jangan|tanpa)\b[^.,;]{0,48}?\b(dipakai|memakai|mengenakan|pakai|digunakan)\b/g,
    ' '
  );
}

interface BuktiKemasanUtuh {
  /** Ada sinyal kemasan sebagai subjek (cukup untuk mengalahkan detail_produk). */
  ada: boolean;
  /** Kemasan utuh/terbungkus khas kategori (cukup mengalahkan demo/hero generik). */
  kuat: boolean;
  /** Merek/label pada kemasan terbaca (OCR/visibilitas/teks). */
  merekTerbaca: boolean;
  alasan: string;
}

function buktiKemasanUtuh(params: {
  blob: string;
  kategoriTeks: string;
  ocr: string[];
  brandScore: number | null;
}): BuktiKemasanUtuh {
  const { blob, kategoriTeks, ocr, brandScore } = params;
  const pakaian =
    RE_KATA_PAKAIAN.test(kategoriTeks) || RE_KATA_PAKAIAN.test(blob);
  const elektronik =
    RE_KATA_ELEKTRONIK.test(kategoriTeks) || RE_KATA_ELEKTRONIK.test(blob);
  const plastikTransparan = RE_PLASTIK_TRANSPARAN.test(blob);
  const terlipatDalam = RE_TERLIPAT_DALAM_KEMASAN.test(blob);
  const labelPadaKemasan = RE_LABEL_PADA_KEMASAN.test(blob);
  const boxElektronik =
    RE_BOX_ELEKTRONIK.test(blob) ||
    (elektronik &&
      /\b(box|kotak|dus|kardus)\b/.test(blob) &&
      /\b(utuh|segel|tersegel|merek|logo|baru|dipegang|memegang|ditunjukkan|menunjukkan|di atas meja|kemasan)\b/.test(
        blob
      ));
  const kemasanDipegang = RE_KEMASAN_DIPEGANG.test(blob);
  const hangtagKemasan = RE_HANGTAG_KEMASAN.test(blob);
  // human_presence hands_or_fingers_only + kemasan/plastik/hangtag di
  // blob = tangan memegang kemasan, walau label aksinya tidak ada.
  const tanganMemegangKemasan =
    kemasanDipegang ||
    (/\b(hands or fingers only|hands only|fingers only)\b/.test(blob) &&
      /\b(plastic|packaging|package|bag|hangtag|kemasan|plastik|bungkus)\b/.test(blob));
  const plastikPakaian =
    (plastikTransparan &&
      (pakaian ||
        terlipatDalam ||
        labelPadaKemasan ||
        hangtagKemasan ||
        tanganMemegangKemasan ||
        /\b(produk|product|terlipat|dilipat|folded)\b/.test(blob))) ||
    terlipatDalam ||
    hangtagKemasan ||
    (tanganMemegangKemasan &&
      /\b(plastic|packaging|kemasan|plastik|hangtag)\b/.test(blob)) ||
    (pakaian &&
      /\b(di dalam|dalam|in|inside)\b[^.]{0,24}\b(plastik|kemasan|bungkus|plastic|packaging|bag)\b/.test(blob));
  const kuat =
    RE_KEMASAN_UTUH_KUAT.test(blob) ||
    RE_TERBUNGKUS_HEURISTIK.test(blob) ||
    plastikPakaian ||
    boxElektronik ||
    labelPadaKemasan;
  const ada =
    kuat ||
    RE_KEMASAN_SUBJEK.test(blob) ||
    hangtagKemasan ||
    tanganMemegangKemasan ||
    (ocr.length > 0 &&
      /\b(kemasan|plastik|box|kotak|bungkus|plastic|packaging|hangtag)\b/.test(blob));
  const merekTerbaca =
    (ocr.length > 0 && ((brandScore ?? 0) >= 0.6 || labelPadaKemasan || kuat)) ||
    /\b(merek|label|logo|brand|hangtag|hang tag)\b[^.]{0,36}\b(terbaca|jelas|terlihat|readable|clear|visible)\b/.test(blob) ||
    (labelPadaKemasan && ocr.length > 0);
  const alasan = hangtagKemasan || tanganMemegangKemasan
    ? 'kemasan plastik utuh ber-hangtag dipegang tangan, baru mau dibuka'
    : plastikPakaian
      ? 'kemasan plastik transparan pakaian: produk terlipat di dalam dengan label/merek pada plastik'
      : boxElektronik
        ? 'box/kotak handphone/elektronik masih utuh sebagai awal unboxing'
        : labelPadaKemasan
          ? 'label/merek pada kemasan/plastik/box terlihat'
          : 'kemasan utuh/terbungkus terlihat';
  return { ada, kuat, merekTerbaca, alasan };
}

/**
 * Klasifikasikan keadaan produk satu kandidat dari metadata vision.
 *
 * Gelombang 11 — urutan bukti pada konflik (paling kuat dulu):
 * full unboxing sequence -> is_product_in_use / teks sudah dipakai
 * (mengalahkan stage/keadaan/hero, kecuali full sequence) ->
 * mau/siap dipakai tanpa kemasan utuh -> kemasan utuh khas kategori
 * (plastik transparan pakaian terlipat berlabel; box elektronik;
 * mengalahkan detail_produk/demo generik) -> field keadaan eksplisit
 * -> unboxing_stage -> flag vision (hero tidak mengalahkan
 * demo_pemakaian tanpa bukti kemasan) -> kategori konten ->
 * heuristik teks.
 */
export function klasifikasiKeadaanProduk(
  meta: MetadataKeadaanProduk | null | undefined,
  opsi: OpsiKlasifikasiKeadaan = {}
): HasilKlasifikasiKeadaan {
  if (!meta || typeof meta !== 'object') {
    return {
      keadaan: 'lainnya',
      keyakinan: 0,
      sumber: 'tidak_diketahui',
      alasan: 'metadata kosong, keadaan produk tidak diketahui',
    };
  }

  const inUse = ambilBoolean(meta, 'is_product_in_use', 'isProductInUse');
  const packagingHero = ambilBoolean(
    meta,
    'is_packaging_hero',
    'isPackagingHero'
  );
  const unboxingReveal = ambilBoolean(
    meta,
    'is_unboxing_reveal',
    'isUnboxingReveal'
  );
  const brandScore = skorVisibilitasMerek(meta);
  const ocr = ocrDariMeta(meta);
  const kategori = normalisasiTeks(
    ambilString(meta, 'content_category', 'contentCategory')
  );
  const blob = blobDeskriptif(meta);
  const eksplisitRaw = ambilString(
    meta,
    'keadaan_produk',
    'keadaanProduk',
    'product_state',
    'productState',
    'produk_keadaan',
    'produkKeadaan'
  );
  const keadaanEksplisit = eksplisitRaw
    ? petakanNilaiKeadaan(eksplisitRaw)
    : null;
  const stage = normalisasiTeks(
    ambilString(meta, 'unboxing_stage', 'unboxingStage')
  );
  const kategoriTeks = normalisasiTeks(
    [
      ambilString(
        meta,
        'kategori_produk',
        'kategoriProduk',
        'product_category',
        'productCategory',
        'kategori'
      ),
      ambilString(meta, 'brief', 'panduan_visual', 'panduanVisual'),
      opsi.kategoriProduk ?? opsi.kategori_produk ?? '',
      opsi.brief ?? '',
      opsi.panduanVisual ?? opsi.panduan_visual ?? '',
      opsi.teksKlausa ?? '',
    ].join(' ')
  );
  const buktiKemasan = buktiKemasanUtuh({
    blob,
    kategoriTeks,
    ocr,
    brandScore,
  });
  const blobTanpaNegasi = tanpaNegasiPakai(blob);
  const dipakaiAktual = RE_DIPAKAI_HEURISTIK.test(blobTanpaNegasi);
  const mauDipakai = RE_MAU_DIPAKAI_HEURISTIK.test(blobTanpaNegasi);
  // "Baru mau dibuka / about to open" masih terbungkus utuh (shot
  // reveal persis), bukan proses membuka yang sudah berjalan.
  const mauDibukaSaja =
    /\b(mau dibuka|hendak dibuka|siap dibuka|belum dibuka|about to (be )?open|ready to open|not yet opened)\b/.test(
      blob
    ) && !/\b(sedang membuka|currently opening|is opening)\b/.test(blob);
  const membukaKemasan = !mauDibukaSaja && RE_BARU_DIBUKA_HEURISTIK.test(blob);
  const mengeluarkanProduk = RE_DIKELUARKAN_HEURISTIK.test(blob);
  const kategoriDemo =
    /\b(demo pemakaian|try on|in use|pemakaian|wearing)\b/.test(kategori);
  const sceneClass = normalisasiTeks(
    ambilString(meta, 'scene_class', 'sceneClass')
  );
  const kategoriDetail =
    /\b(detail produk|detail bahan|macro|makro|tekstur)\b/.test(kategori) ||
    kategori === 'detail' ||
    /\b(detail|macro|makro|close up)\b/.test(sceneClass);
  const fullSequenceKuat =
    stage === 'full unboxing sequence' ||
    stage === 'full sequence' ||
    /\b(full|complete|lengkap)\b.*\b(unboxing|rangkaian|sequence)\b/.test(
      normalisasiTeks(eksplisitRaw)
    ) ||
    /\b(full unboxing|complete unboxing|rangkaian lengkap|full sequence|dari terbungkus sampai (dibuka|merek|terlihat))\b/.test(
      blob
    );

  // 0) Rangkaian lengkap: satu-satunya pengecualian in_use — jendela
  // mikro berhenti sesudah reveal, sebelum produk dipakai.
  if (fullSequenceKuat) {
    return {
      keadaan: 'baru_dibuka',
      keyakinan: 0.95,
      sumber: 'metadata',
      alasan:
        'full unboxing sequence: rangkaian lengkap terbungkus -> dibuka -> merek terlihat',
    };
  }

  // 1) Sudah dipakai menang atas stage/keadaan/hero. Stage
  // product_reveal + is_product_in_use adalah demo yang dikeluarkan,
  // bukan unboxing; teks "model memakai" membatalkan label terbungkus.
  if (inUse === true) {
    return {
      keadaan: 'dipakai_model',
      keyakinan: 0.94,
      sumber: 'metadata',
      alasan:
        'is_product_in_use true mengalahkan unboxing_stage/keadaan/is_packaging_hero: produk sudah dipakai',
    };
  }
  if (dipakaiAktual) {
    return {
      keadaan: 'dipakai_model',
      keyakinan: 0.86,
      sumber: 'heuristik',
      alasan:
        'teks visual menunjukkan produk sudah dipakai, mengalahkan stage/keadaan pengenalan',
    };
  }

  // 2) Mau/siap dipakai tanpa kemasan utuh yang masih terlihat dan
  // tanpa proses membuka: awal demo, bukan pengenalan. Kemasan utuh
  // yang siap di-unboxing (sealed/opening/terbungkus) tetap lolos.
  if (
    mauDipakai &&
    !buktiKemasan.kuat &&
    !membukaKemasan &&
    stage !== 'sealed package' &&
    stage !== 'opening process' &&
    keadaanEksplisit !== 'terbungkus' &&
    keadaanEksplisit !== 'baru_dibuka'
  ) {
    return {
      keadaan: 'dipakai_model',
      keyakinan: 0.82,
      sumber: 'heuristik',
      alasan:
        'produk mau/siap dipakai tanpa kemasan utuh/unboxing: awal demo pemakaian, bukan pengenalan',
    };
  }

  // 3) Kemasan utuh khas kategori mengalahkan label detail/demo/
  // reveal yang menelannya (close-up kemasan plastik celana
  // bermerek di footage detail adalah shot pengenalan). Proses
  // membuka/mengeluarkan yang eksplisit tetap dinilai sebagai aksi
  // unboxing di bawah, bukan kemasan diam.
  if (
    (buktiKemasan.kuat ||
      (buktiKemasan.ada &&
        (kategoriDetail ||
          keadaanEksplisit === 'detail_bahan' ||
          keadaanEksplisit === 'lainnya'))) &&
    !membukaKemasan &&
    !mengeluarkanProduk &&
    stage !== 'opening process' &&
    keadaanEksplisit !== 'baru_dibuka' &&
    keadaanEksplisit !== 'dipakai_model'
  ) {
    return {
      keadaan: RE_AKSI_MENUNJUK_MEREK.test(blob)
        ? 'merek_ditunjukkan'
        : 'terbungkus',
      keyakinan: buktiKemasan.merekTerbaca ? 0.9 : 0.88,
      sumber: 'heuristik',
      alasan: buktiKemasan.merekTerbaca
        ? `${buktiKemasan.alasan}; merek terbaca pada kemasan`
        : buktiKemasan.alasan,
    };
  }

  // 4) Field keadaan eksplisit.
  if (eksplisitRaw) {
    const keadaan = keadaanEksplisit;
    if (keadaan && keadaan !== 'lainnya') {
      return {
        keadaan,
        keyakinan: 0.97,
        sumber: 'metadata',
        alasan: `keadaan eksplisit "${eksplisitRaw}"`,
      };
    }
    if (keadaan === 'lainnya') {
      return {
        keadaan: 'lainnya',
        keyakinan: 0.6,
        sumber: 'metadata',
        alasan: `keadaan eksplisit "${eksplisitRaw}" bukan pengenalan produk`,
      };
    }
  }

  // 5) unboxing_stage spesifik (full sequence sudah ditangani di 0).
  if (stage === 'sealed package') {
    return {
      keadaan: 'terbungkus',
      keyakinan: 0.95,
      sumber: 'metadata',
      alasan: 'unboxing_stage sealed_package: produk masih terbungkus/tersegel',
    };
  }
  if (stage === 'opening process') {
    return {
      keadaan: 'baru_dibuka',
      keyakinan: 0.93,
      sumber: 'metadata',
      alasan: 'unboxing_stage opening_process: kemasan sedang dibuka',
    };
  }
  if (stage === 'product reveal') {
    return {
      keadaan: 'dikeluarkan',
      keyakinan: 0.93,
      sumber: 'metadata',
      alasan: 'unboxing_stage product_reveal: produk baru dikeluarkan/terlihat utuh',
    };
  }
  // 6) Flag vision. Hero generik tidak mengalahkan demo_pemakaian
  // tanpa bukti kemasan utuh (bukti kuat sudah menang di langkah 3).
  if (unboxingReveal === true) {
    return {
      keadaan: 'dikeluarkan',
      keyakinan: 0.88,
      sumber: 'metadata',
      alasan: 'is_unboxing_reveal true: produk baru dikeluarkan dari kemasan',
    };
  }
  if (kategoriDemo && !buktiKemasan.kuat) {
    return {
      keadaan: 'dipakai_model',
      keyakinan: 0.85,
      sumber: 'metadata',
      alasan: packagingHero
        ? `content_category "${kategori}" mengalahkan is_packaging_hero generik tanpa bukti kemasan utuh: produk didemo/dipakai`
        : `content_category "${kategori}": produk sedang dipakai/didemo`,
    };
  }
  if (packagingHero === true) {
    if ((brandScore ?? 0) >= 0.7 || ocr.length > 0) {
      return {
        keadaan: 'merek_ditunjukkan',
        keyakinan: 0.85,
        sumber: 'metadata',
        alasan:
          'is_packaging_hero dengan merek/label terbaca: merek ditunjukkan ke kamera',
      };
    }
    return {
      keadaan: 'terbungkus',
      keyakinan: 0.8,
      sumber: 'metadata',
      alasan: 'is_packaging_hero: kemasan produk utuh ditonjolkan',
    };
  }
  if ((brandScore ?? 0) >= 0.8 && ocr.length > 0) {
    return {
      keadaan: 'merek_ditunjukkan',
      keyakinan: 0.8,
      sumber: 'metadata',
      alasan: 'brand_visibility_score tinggi dan teks merek terbaca (OCR)',
    };
  }

  // 7) Kategori konten yang tegas.
  if (kategoriDemo) {
    return {
      keadaan: 'dipakai_model',
      keyakinan: 0.85,
      sumber: 'metadata',
      alasan: `content_category "${kategori}": produk sedang dipakai/didemo`,
    };
  }
  if (kategoriDetail) {
    // Detail kemasan/plastik/box/merek terbaca adalah pengenalan,
    // bukan detail bahan — footage detail sering memuat close-up
    // kemasan utuh bermerek. Detail bahan murni tetap detail.
    if (buktiKemasan.ada && !membukaKemasan && !mengeluarkanProduk) {
      return {
        keadaan: RE_AKSI_MENUNJUK_MEREK.test(blob)
          ? 'merek_ditunjukkan'
          : 'terbungkus',
        keyakinan: 0.84,
        sumber: 'heuristik',
        alasan: `content_category "${kategori}" tetapi ${buktiKemasan.alasan}`,
      };
    }
    if (
      buktiKemasan.merekTerbaca &&
      !/\b(jahitan|tekstur|serat|bahan|kain)\b/.test(blob)
    ) {
      return {
        keadaan: 'merek_ditunjukkan',
        keyakinan: 0.8,
        sumber: 'heuristik',
        alasan: `content_category "${kategori}" tetapi merek terbaca jelas di frame`,
      };
    }
    if (!membukaKemasan && !mengeluarkanProduk) {
      return {
        keadaan: 'detail_bahan',
        keyakinan: 0.85,
        sumber: 'metadata',
        alasan: `content_category "${kategori}": detail jarak dekat, bukan pengenalan`,
      };
    }
  }
  if (/\bunboxing\b/.test(kategori)) {
    return {
      keadaan: 'baru_dibuka',
      keyakinan: 0.85,
      sumber: 'metadata',
      alasan: `content_category "${kategori}": proses membuka kemasan`,
    };
  }
  if (/\b(packaging|kemasan|brand|merek)\b/.test(kategori)) {
    const merek = (brandScore ?? 0) >= 0.7 || ocr.length > 0;
    return {
      keadaan: merek ? 'merek_ditunjukkan' : 'terbungkus',
      keyakinan: 0.75,
      sumber: 'metadata',
      alasan: merek
        ? `content_category "${kategori}" dengan merek terbaca`
        : `content_category "${kategori}": kemasan utuh ditonjolkan`,
    };
  }

  // 8) Heuristik teks deskriptif (Indonesia/Inggris). Sudah/mau
  // dipakai dan kemasan utuh kuat sudah ditangani di langkah 1-3.
  if (blob) {
    if (RE_MEREK_DITUNJUK_HEURISTIK.test(blob)) {
      return {
        keadaan: 'merek_ditunjukkan',
        keyakinan: 0.78,
        sumber: 'heuristik',
        alasan: 'teks visual menunjukkan merek/nametag ditunjuk atau didekatkan sampai terbaca',
      };
    }
    const bagian = daftarTeks(meta.visible_parts ?? meta.visibleParts).map(
      normalisasiTeks
    );
    if (
      bagian.some((b) => /\b(label merek|nametag|name tag|logo merek|hangtag|hang tag)\b/.test(b)) &&
      (brandScore ?? 0) >= 0.6
    ) {
      return {
        keadaan: 'merek_ditunjukkan',
        keyakinan: 0.72,
        sumber: 'heuristik',
        alasan: 'visible_parts memuat label merek/nametag dengan visibilitas merek cukup',
      };
    }
    if (RE_DIKELUARKAN_HEURISTIK.test(blob)) {
      return {
        keadaan: 'dikeluarkan',
        keyakinan: 0.75,
        sumber: 'heuristik',
        alasan: 'teks visual menunjukkan produk dikeluarkan dari kemasan',
      };
    }
    if (RE_BARU_DIBUKA_HEURISTIK.test(blob)) {
      return {
        keadaan: 'baru_dibuka',
        keyakinan: 0.75,
        sumber: 'heuristik',
        alasan: 'teks visual menunjukkan kemasan sedang/baru dibuka',
      };
    }
    if (buktiKemasan.ada || RE_TERBUNGKUS_HEURISTIK.test(blob)) {
      return {
        keadaan: RE_AKSI_MENUNJUK_MEREK.test(blob)
          ? 'merek_ditunjukkan'
          : 'terbungkus',
        keyakinan: 0.74,
        sumber: 'heuristik',
        alasan: `teks visual menunjukkan ${buktiKemasan.alasan}`,
      };
    }
    if (mauDipakai) {
      return {
        keadaan: 'dipakai_model',
        keyakinan: 0.74,
        sumber: 'heuristik',
        alasan: 'teks visual menunjukkan produk mau/siap dipakai, bukan unboxing',
      };
    }
    if (RE_DETAIL_HEURISTIK.test(blob)) {
      return {
        keadaan: 'detail_bahan',
        keyakinan: 0.72,
        sumber: 'heuristik',
        alasan: 'teks visual menunjukkan detail bahan/jahitan jarak dekat tanpa unboxing',
      };
    }
    const macro = ambilAngka(meta, 'macro_detail_quality', 'macroDetailQuality');
    if (
      macro != null &&
      macro >= 0.7 &&
      bagian.some((b) => /\b(jahitan|tekstur|serat|bahan|kain)\b/.test(b))
    ) {
      return {
        keadaan: 'detail_bahan',
        keyakinan: 0.68,
        sumber: 'heuristik',
        alasan: 'macro_detail_quality tinggi pada bagian bahan/jahitan, tanpa tanda unboxing',
      };
    }
  }

  if (kategori && /\b(hook|problem|masalah|testimoni|cta|closing|before|after|hasil)\b/.test(kategori)) {
    return {
      keadaan: 'lainnya',
      keyakinan: 0.6,
      sumber: 'metadata',
      alasan: `content_category "${kategori}" bukan pengenalan produk`,
    };
  }

  return {
    keadaan: 'lainnya',
    keyakinan: blob || kategori ? 0.3 : 0.1,
    sumber: 'tidak_diketahui',
    alasan: 'tidak ada bukti keadaan pengenalan produk pada metadata',
  };
}

// ---------------------------------------------------------------------------
// Ekstraksi merek disebut
// ---------------------------------------------------------------------------

/** Kata umum yang tidak boleh tertangkap sebagai nama merek. */
const KATA_UMUM_BUKAN_MEREK = new Set([
  // kata fungsi & pengisi
  'yang', 'dan', 'atau', 'untuk', 'dengan', 'karena', 'tapi', 'tetapi',
  'dari', 'ke', 'di', 'pada', 'buat', 'sama', 'jadi', 'kalau', 'kalo',
  'ini', 'itu', 'nya', 'aku', 'kamu', 'dia', 'kita', 'kami', 'saya',
  'dong', 'kak', 'nih', 'tuh', 'ya', 'kan', 'sih', 'deh', 'aja', 'saja',
  'banget', 'sangat', 'lebih', 'paling', 'udah', 'sudah', 'belum',
  'akan', 'mau', 'bisa', 'harus', 'lagi', 'juga', 'dulu', 'sekarang',
  'kemarin', 'besok', 'nanti', 'sini', 'sana', 'situ', 'mana', 'apa',
  'siapa', 'kenapa', 'gimana', 'bagaimana', 'berapa', 'kapan',
  // kata benda umum seputar produk/jualan
  'produk', 'produknya', 'kemasan', 'kotak', 'bahan', 'katun', 'kulit',
  'toko', 'shopee', 'tiktok', 'tokopedia', 'lazada', 'keranjang',
  'harga', 'ukuran', 'warna', 'varian', 'stok', 'promo', 'diskon',
  'gratis', 'ongkir', 'serum', 'skincare', 'celana', 'baju', 'dress',
  'sepatu', 'tas', 'hijab', 'jaket', 'rok', 'atasan', 'bawahan',
  'kain', 'karet', 'jahitan', 'label', 'merek', 'merk', 'brand',
  'solusi', 'solusinya', 'hasil', 'hasilnya', 'awal', 'akhir', 'luar',
  'dalam', 'atas', 'bawah', 'samping', 'depan', 'belakang', 'tempat',
  'rumah', 'pasar', 'mall', 'online', 'offline', 'luar', 'negeri',
  'lokal', 'impor', 'original', 'asli', 'premium', 'murah', 'mahal',
  'bagus', 'enak', 'nyaman', 'adem', 'halus', 'lembut', 'awet',
  'semua', 'setiap', 'banyak', 'sedikit', 'satu', 'dua', 'tiga',
  'formal', 'jumbo', 'sebelah', 'ada', 'nih', 'dong', 'kak', 'banget',
  'the', 'a', 'an', 'this', 'that', 'from', 'with', 'for', 'and',
]);

function bersihkanKandidatMerek(raw: string): string | null {
  let kandidat = String(raw || '')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}&.'-]+$/gu, '')
    .trim();
  if (!kandidat) return null;
  // "Rilizanya" -> "Riliza" (posesif -nya), hanya untuk token tunggal.
  if (!/\s/.test(kandidat) && /nya$/i.test(kandidat) && kandidat.length > 6) {
    kandidat = kandidat.slice(0, -3);
  }
  const token = kandidat.split(/\s+/).filter(Boolean);
  if (!token.length || token.length > 3) return null;
  for (const t of token) {
    const kunci = normalisasiNamaMerek(t);
    if (kunci.length < 2) return null;
    if (/^\d+$/.test(kunci)) return null;
    if (KATA_UMUM_BUKAN_MEREK.has(normalisasiTeks(t))) return null;
  }
  if (normalisasiNamaMerek(kandidat).length < 3) return null;
  // Rapikan kapitalisasi token tunggal huruf kecil semua: "riliza" -> "Riliza".
  if (token.length === 1 && kandidat === kandidat.toLowerCase()) {
    kandidat = kandidat.charAt(0).toUpperCase() + kandidat.slice(1);
  }
  return kandidat;
}

function merekDariPetunjuk(
  petunjuk: unknown
): string | null {
  if (!petunjuk) return null;
  if (typeof petunjuk === 'string') return bersihkanKandidatMerek(petunjuk);
  if (Array.isArray(petunjuk)) {
    for (const p of petunjuk) {
      const m = merekDariPetunjuk(p);
      if (m) return m;
    }
    return null;
  }
  if (typeof petunjuk === 'object') {
    const obj = petunjuk as Record<string, unknown>;
    for (const k of ['merek', 'brand', 'namaMerek', 'nama_merek', 'brandName', 'brand_name']) {
      const m = merekDariPetunjuk(obj[k]);
      if (m) return m;
    }
  }
  return null;
}

const TOKEN_MEREK = String.raw`[\p{L}][\p{L}\p{N}&.'-]*`;
const RANGKAIAN_MEREK_KAPITAL = String.raw`[A-Z][\p{L}\p{N}&.'-]*(?:\s+(?:[A-Z][\p{L}\p{N}&.'-]*|&)){0,2}`;

/**
 * Gelombang 12 — pemicu reveal kelas-satu dari isi narasi arufi:
 * "akhirnya nemu solusi dari Riliza", "untungnya ada produk ini dari
 * Riliza", "nah ini solusinya celana jumbo dari Riliza", "spill celana
 * formal dari Riliza". Pola pemicu + "dari <merek>" (kapital maupun
 * huruf kecil) adalah sinyal reveal terkuat: saat nama merek
 * diucapkan, visual wajib kemasan utuh bermerek baru mau dibuka.
 */
const PEMICU_REVEAL_KUAT = String.raw`(?:solusi(?:nya)?|produk\s+ini|produknya|spill|untungnya|untung\s+ada|akhirnya\s+(?:nemu|ketemu|dapat|dapet|menemukan)|kenalin|kenalkan|perkenalkan)`;
const RE_REVEAL_KUAT_DARI_MEREK = new RegExp(
  String.raw`\b${PEMICU_REVEAL_KUAT}\b[^.!?]{0,80}?\bdari\s+(?:(?:merek|merk|brand)(?:nya)?\s+)?(${RANGKAIAN_MEREK_KAPITAL}|${TOKEN_MEREK})`,
  'iu'
);

export interface SinyalRevealKuatTeks {
  /** true bila teks memuat pemicu reveal + dari <merek terekstrak>. */
  kuat: boolean;
  /** Merek sesudah "dari" (kapitalisasi dirapikan), null bila tidak kuat. */
  merek: string | null;
}

/**
 * Sinyal teks reveal kuat kelas-satu. Kata umum sesudah "dari"
 * (bahan/toko/kemarin/...) bukan merek, jadi tidak kuat.
 */
export function sinyalRevealKuatDariTeks(
  teks: string | null | undefined
): SinyalRevealKuatTeks {
  const t = String(teks || '').trim();
  if (!t) return { kuat: false, merek: null };
  const m = RE_REVEAL_KUAT_DARI_MEREK.exec(t);
  if (!m) return { kuat: false, merek: null };
  let kandidat = m[1].trim();
  const token = kandidat.split(/\s+/);
  while (
    token.length > 1 &&
    KATA_UMUM_BUKAN_MEREK.has(normalisasiTeks(token[token.length - 1]))
  ) {
    token.pop();
  }
  kandidat = token.join(' ');
  const merek = bersihkanKandidatMerek(kandidat);
  return merek ? { kuat: true, merek } : { kuat: false, merek: null };
}

/** true bila teks VO adalah kalimat reveal bermerek kelas-satu. */
export function isTeksRevealKuat(teks: string | null | undefined): boolean {
  return sinyalRevealKuatDariTeks(teks).kuat;
}

/**
 * Tangkap merek yang disebut dalam teks klausa/brief, mis.
 * "solusinya celana dari Riliza", "produk ini dari Riliza",
 * "merek Riliza", "spill mereknya dong, Riliza".
 *
 * Petunjuk dari brief (string/array/objek merek) selalu menang.
 * Pola dibuat seaman mungkin: kata umum (bahan, toko, kemarin, ...)
 * tidak tertangkap sebagai merek.
 */
export function ekstrakMerekDisebut(
  teks: string | null | undefined,
  petunjuk?: string | string[] | Record<string, unknown> | null
): string | null {
  const dariPetunjuk = merekDariPetunjuk(petunjuk);
  if (dariPetunjuk) return dariPetunjuk;

  const t = String(teks || '').trim();
  if (!t) return null;

  const pola: RegExp[] = [
    // Gelombang 12: pemicu reveal + dari X, X boleh huruf kecil
    // ("spill celana formal dari riliza", "untungnya ada produk ini
    // dari riliza", "kenalin celana jumbo dari riliza").
    RE_REVEAL_KUAT_DARI_MEREK,
    // merek/brand/merk(-nya) X
    new RegExp(
      String.raw`\b(?:merek|merk|brand)(?:nya|-nya)?\s+(?:adalah\s+|yaitu\s+|itu\s+)?(${RANGKAIAN_MEREK_KAPITAL}|${TOKEN_MEREK})`,
      'iu'
    ),
    // spill (mereknya|produknya|dong|kak)* X
    new RegExp(
      String.raw`\bspill\b(?:\s+(?:mereknya|merknya|brandnya|produknya|dong|kak|nih|ya|dulu)){0,3}[\s,:]+(${RANGKAIAN_MEREK_KAPITAL}|${TOKEN_MEREK})`,
      'iu'
    ),
    // produk ... dari X (X boleh huruf kecil, konteks produk cukup kuat)
    new RegExp(
      String.raw`\bproduk\b[^.!?]{0,48}?\bdari\s+(${RANGKAIAN_MEREK_KAPITAL}|${TOKEN_MEREK})`,
      'iu'
    ),
    // solusi(nya) ... dari X
    new RegExp(
      String.raw`\bsolusi(?:nya)?\b[^.!?]{0,48}?\bdari\s+(${RANGKAIAN_MEREK_KAPITAL}|${TOKEN_MEREK})`,
      'iu'
    ),
    // "Kenalin Riliza" di awal kalimat (huruf pertama kapital karena
    // awal kalimat, bukan karena kata kerjanya nama merek).
    new RegExp(
      String.raw`^\s*(?:[Kk]enalin|[Pp]erkenalkan|[Nn]amanya)\s+(?:produk\s+)?(${RANGKAIAN_MEREK_KAPITAL}|${TOKEN_MEREK})`,
      'u'
    ),
    // namanya X / kenalin X (kapital)
    new RegExp(
      String.raw`\b(?:namanya|kenalin|perkenalkan)\s+(?:produk\s+)?(${RANGKAIAN_MEREK_KAPITAL})`,
      'u'
    ),
    // kenalin X huruf kecil ("kenalin riliza nih"); kata umum sesudah
    // kenalin (celana/produk/...) ditolak bersihkanKandidatMerek.
    new RegExp(
      String.raw`\b(?:kenalin|kenalkan|perkenalkan)\s+(?:produk\s+)?(${TOKEN_MEREK})`,
      'iu'
    ),
    // dari X (kapital; pola paling lemah, terakhir)
    new RegExp(String.raw`\bdari\s+(${RANGKAIAN_MEREK_KAPITAL})`, 'u'),
  ];

  for (const re of pola) {
    const m = re.exec(t);
    if (!m) continue;
    // Rangkaian kapital bisa menyeret kata kapital berikutnya yang
    // sebenarnya awal klausa baru; pangkas token umum di ekor.
    let kandidat = m[1].trim();
    const token = kandidat.split(/\s+/);
    while (
      token.length > 1 &&
      KATA_UMUM_BUKAN_MEREK.has(normalisasiTeks(token[token.length - 1]))
    ) {
      token.pop();
    }
    kandidat = token.join(' ');
    const bersih = bersihkanKandidatMerek(kandidat);
    if (bersih) return bersih;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Pencocokan merek terbaca (OCR)
// ---------------------------------------------------------------------------

/** Token OCR generik kemasan: bukan nama merek, bukan kontradiksi. */
const TOKEN_OCR_GENERIK = new Set([
  'ukuran', 'size', 'netto', 'net', 'ml', 'gram', 'gr', 'kg', 'liter',
  'bpom', 'halal', 'mui', 'warna', 'shade', 'varian', 'variant',
  'serum', 'cream', 'krim', 'toner', 'cleanser', 'sunscreen', 'spf',
  'pa', 'exp', 'expired', 'ingredients', 'komposisi', 'cara', 'pakai',
  'pemakaian', 'original', 'premium', 'quality', 'best', 'seller',
  'free', 'ongkir', 'katun', 'cotton', 'polyester', 'rayon', 'linen',
  'xl', 'xxl', 'xxxl', 'l', 'm', 's', 'all', 'allsize', 'fit',
  'hitam', 'putih', 'navy', 'mocha', 'krem', 'abu', 'biru', 'merah',
  'hijau', 'kuning', 'pink', 'coklat', 'cokelat', 'ungu', 'oranye',
  'orange', 'beige', 'black', 'white', 'blue', 'red', 'green',
  'yellow', 'brown', 'grey', 'gray', 'purple', 'gold', 'silver',
  'official', 'store', 'shop', 'indonesia', 'made', 'in', 'product',
  'produk', 'new', 'baru', 'promo', 'diskon', 'garansi', 'aman',
  'alami', 'natural', 'herbal', 'vitamin', 'collagen', 'kolagen',
  'niacinamide', 'retinol', 'ceramide', 'hyaluronic', 'acid',
  // Gelombang 12: kata hangtag generik pakaian — "comfort fit",
  // "slim fit", "premium branded", "original branded" bukan merek
  // lain dan tidak boleh menjadi kontradiksi merek beda palsu.
  'comfort', 'comfortable', 'slim', 'branded', 'fashion', 'style',
  'stylish', 'casual', 'formal', 'jumbo', 'big', 'regular', 'stretch',
  'elastic', 'men', 'women', 'mens', 'womens', 'pants', 'trousers',
  'celana', 'clothing', 'clothes', 'garment', 'apparel', 'collection',
  'arrival', 'exclusive', 'authentic', 'genuine', 'guaranteed',
  'warranty', 'quality', 'high', 'super', 'extra', 'soft', 'smooth',
  'breathable', 'durable', 'elegant', 'modern', 'classic', 'trendy',
]);

function jarakEdit(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[n];
}

function lipatHurufGandaIntro(s: string): string {
  return s.replace(/([a-z])\1+/g, '$1');
}

function kemiripanToken(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maks = Math.max(a.length, b.length);
  let sim = 1 - jarakEdit(a, b) / maks;
  if (Math.min(a.length, b.length) >= 5) {
    const ca = lipatHurufGandaIntro(a);
    const cb = lipatHurufGandaIntro(b);
    if (ca === cb) return 0.92;
    const maksLipat = Math.max(ca.length, cb.length);
    if (maksLipat >= 5) {
      sim = Math.max(sim, 1 - jarakEdit(ca, cb) / maksLipat);
    }
  }
  return sim;
}

/** Ambang cocok fuzzy menurut panjang nama merek. */
function ambangCocok(panjangMerek: number): number {
  if (panjangMerek <= 3) return 1; // merek sangat pendek: harus persis
  if (panjangMerek === 4) return 0.75;
  return 0.8;
}

/**
 * Cocokkan merek yang disebut dengan teks yang terbaca di frame (OCR).
 *
 * Konservatif terhadap kontradiksi palsu: token generik kemasan
 * (ukuran, netto, BPOM, halal, warna, kandungan, ...) diabaikan, dan
 * OCR asing tanpa konteks visibilitas merek tinggi menghasilkan
 * tidak_terbaca, bukan beda. Status beda hanya bila:
 * - ada token proper (kapital/semua kapital, >= 4 huruf, bukan
 *   generik) dan brand_visibility_score tinggi (>= 0.7) — merek yang
 *   menonjol di frame jelas bukan merek yang disebut; atau
 * - ada token yang mirip nama merek (awalan sama, kemiripan sedang)
 *   tetapi jelas berbeda, mis. "Rilana" vs "Riliza".
 *
 * Fuzzy: normalisasi aksen/spasi dan edit distance terbatas, mis.
 * OCR "Rilisa" cocok dengan merek "Riliza".
 */
export function cocokkanMerekTerbaca(
  ocr: string[] | string | null | undefined,
  merek: string | null | undefined,
  opsi: OpsiCocokMerek = {}
): HasilCocokMerek {
  const teksTerbaca = daftarTeks(ocr ?? []);
  const merekBersih = merek ? bersihkanKandidatMerek(String(merek)) : null;
  if (!merekBersih || teksTerbaca.length === 0) {
    return { status: 'tidak_terbaca', skor: 0, teksTerbaca };
  }

  const kunciMerek = normalisasiNamaMerek(merekBersih);
  const tokenMerek = normalisasiTeks(merekBersih)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  interface TokenOcr {
    asli: string;
    kunci: string;
    proper: boolean;
  }
  const tokenOcr: TokenOcr[] = [];
  for (const entri of teksTerbaca) {
    for (const mentah of entri.split(/[^^\p{L}\p{N}&.'-]+/u)) {
      const asli = mentah.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      if (!asli) continue;
      const kunci = normalisasiNamaMerek(asli);
      if (!kunci || /^\d+$/.test(kunci)) continue;
      const proper =
        /^[A-Z]/.test(asli) || (asli.length >= 3 && asli === asli.toUpperCase());
      tokenOcr.push({ asli, kunci, proper });
    }
  }
  if (!tokenOcr.length) {
    return { status: 'tidak_terbaca', skor: 0, teksTerbaca };
  }

  // Merek menyatu di dalam satu token OCR / gabungan token ("RILIZA
  // OFFICIAL", "RILI ZA"): cocok kuat.
  const gabungan = tokenOcr.map((t) => t.kunci).join('');
  if (kunciMerek.length >= 3 && gabungan.includes(kunciMerek)) {
    const persis = tokenOcr.some((t) => t.kunci === kunciMerek);
    return { status: 'cocok', skor: persis ? 1 : 0.95, teksTerbaca };
  }

  // Kemiripan terbaik per token merek (mendukung merek multi-kata).
  let skorTerbaik = 0;
  const skorPerTokenMerek = tokenMerek.map((tm) => {
    let best = 0;
    for (const to of tokenOcr) {
      best = Math.max(best, kemiripanToken(tm, to.kunci));
    }
    skorTerbaik = Math.max(skorTerbaik, best);
    return best;
  });
  const skorRata =
    skorPerTokenMerek.reduce((a, b) => a + b, 0) /
    Math.max(1, skorPerTokenMerek.length);
  const skorCocok = tokenMerek.length > 1 ? skorRata : skorTerbaik;
  if (skorCocok >= ambangCocok(kunciMerek.length)) {
    return { status: 'cocok', skor: bulat3(clamp01(skorCocok)), teksTerbaca };
  }

  // Belum cocok: tentukan beda vs tidak_terbaca secara konservatif.
  const visibilitas =
    opsi.brandVisibilityScore ??
    opsi.brand_visibility_score ??
    opsi.skorVisibilitasMerek ??
    null;
  const kandidatBeda = tokenOcr.filter(
    (t) =>
      t.proper &&
      t.kunci.length >= 4 &&
      !TOKEN_OCR_GENERIK.has(t.kunci) &&
      !KATA_UMUM_BUKAN_MEREK.has(t.kunci)
  );
  const miripTapiBeda = kandidatBeda.some((t) => {
    const sim = kemiripanToken(kunciMerek, t.kunci);
    return (
      sim >= 0.45 &&
      sim < ambangCocok(kunciMerek.length) &&
      t.kunci.charAt(0) === kunciMerek.charAt(0)
    );
  });
  if (miripTapiBeda || (visibilitas != null && visibilitas >= 0.7 && kandidatBeda.length > 0)) {
    return { status: 'beda', skor: bulat3(clamp01(skorTerbaik)), teksTerbaca };
  }
  return { status: 'tidak_terbaca', skor: 0, teksTerbaca };
}

// ---------------------------------------------------------------------------
// Penilaian kandidat untuk slot pengenalan
// ---------------------------------------------------------------------------

/**
 * Gelombang 12: terbungkus utuh bermerek adalah shot reveal persis
 * (kemasan plastik bening, teks merek besar, hangtag, tangan memegang
 * baru mau dibuka), jadi skor dasarnya tertinggi di antara keadaan
 * tunggal — dulu terendah (62) sehingga kalah nametag/detail.
 */
const SKOR_DASAR_KEADAAN: Record<KeadaanProduk, number> = {
  terbungkus: 80,
  dikeluarkan: 62,
  baru_dibuka: 68,
  merek_ditunjukkan: 72,
  dipakai_model: 10,
  detail_bahan: 14,
  lainnya: 6,
};

const LABEL_KEADAAN: Record<KeadaanProduk, string> = {
  terbungkus: 'produk masih terbungkus/kemasan utuh',
  dikeluarkan: 'produk baru dikeluarkan dari kemasan',
  baru_dibuka: 'kemasan baru/sedang dibuka',
  merek_ditunjukkan: 'merek/nametag ditunjukkan sampai terbaca',
  dipakai_model: 'produk sudah dipakai model',
  detail_bahan: 'detail bahan jarak dekat',
  lainnya: 'keadaan produk lain/tidak diketahui',
};

/**
 * Nilai satu kandidat footage untuk slot pengenalan produk.
 *
 * - dipakai_model/detail_bahan/lainnya: gagal (itu slot lain).
 * - Merek terbaca berbeda dari merek disebut: gagal keras.
 * - Tanpa OCR merek: tidak gagal bila keadaannya kuat, tetapi skor
 *   turun dan dicatat; merek cocok memberi skor tertinggi.
 * - Rangkaian unboxing lengkap mendapat bonus di atas keadaan tunggal.
 */
export function nilaiPengenalanProduk(input: {
  meta: MetadataKeadaanProduk | null | undefined;
  merekDisebut?: string | null;
  panduanVisual?: string | null;
  teksKlausa?: string | null;
  /** Gelombang 11: kategori/brief untuk kemasan khas kategori. */
  kategoriProduk?: string | null;
  brief?: string | null;
}): NilaiPengenalanProduk {
  const meta = input?.meta ?? {};
  const klasifikasi = klasifikasiKeadaanProduk(meta, {
    kategoriProduk: input?.kategoriProduk ?? null,
    brief: input?.brief ?? null,
    panduanVisual: input?.panduanVisual ?? null,
    teksKlausa: input?.teksKlausa ?? null,
  });
  const { keadaan, keyakinan } = klasifikasi;
  const rangkaianLengkap = isRangkaianUnboxingLengkap(meta);
  const merekDisebut =
    (input?.merekDisebut && bersihkanKandidatMerek(input.merekDisebut)) ||
    ekstrakMerekDisebut(input?.teksKlausa) ||
    ekstrakMerekDisebut(input?.panduanVisual) ||
    null;

  const ocr = ocrDariMeta(meta);
  const merekHasil = cocokkanMerekTerbaca(ocr, merekDisebut, {
    brandVisibilityScore: skorVisibilitasMerek(meta),
  });

  const alasan: string[] = [
    `${LABEL_KEADAAN[keadaan]} (${klasifikasi.alasan})`,
  ];
  const gagal: string[] = [];

  let skor = SKOR_DASAR_KEADAAN[keadaan] + (keyakinan - 0.8) * 20;
  if (rangkaianLengkap && isKeadaanPengenalan(keadaan)) {
    skor += 12;
    alasan.push('rangkaian unboxing lengkap: terbungkus -> dibuka -> merek terlihat');
  }

  if (!isKeadaanPengenalan(keadaan)) {
    gagal.push(
      keadaan === 'dipakai_model'
        ? 'produk sudah dipakai model; slot pengenalan harus kemasan utuh/dikeluarkan/baru dibuka/merek ditunjukkan'
        : keadaan === 'detail_bahan'
          ? 'detail bahan adalah slot sesudah pengenalan, bukan pengenalan produk'
          : 'tidak ada bukti produk terbungkus/dikeluarkan/baru dibuka/merek ditunjukkan'
    );
  } else if (keyakinan < 0.5) {
    gagal.push('bukti keadaan pengenalan terlalu lemah');
  }

  const brandScore = skorVisibilitasMerek(meta);
  if (merekDisebut) {
    if (merekHasil.status === 'cocok') {
      skor += merekHasil.skor >= 0.99 ? 14 : 10;
      // Gelombang 12: teks merek besar/menonjol (brand_visibility
      // tinggi) menambah skor — shot persis RILIZA besar di plastik
      // bening mengalahkan merek kecil yang sekadar terbaca.
      if (brandScore != null && brandScore >= 0.6) {
        skor += Math.round((brandScore - 0.5) * 10);
        alasan.push(
          `teks merek besar dan menonjol terbaca (brand_visibility ${brandScore.toFixed(2)})`
        );
      }
      alasan.push(
        `merek terbaca cocok dengan merek disebut "${merekDisebut}" (${merekHasil.teksTerbaca.join(', ')})`
      );
    } else if (merekHasil.status === 'beda') {
      gagal.push(
        `merek terbaca (${merekHasil.teksTerbaca.join(', ')}) berbeda dari merek disebut "${merekDisebut}"`
      );
      skor = Math.min(skor, 15);
    } else {
      skor -= 8;
      alasan.push(
        `merek "${merekDisebut}" belum terbaca di frame; keadaan pengenalan tetap dinilai dari kemasan`
      );
    }
  } else if (ocr.length > 0) {
    alasan.push(`teks terbaca di kemasan: ${merekHasil.teksTerbaca.join(', ')}`);
  }

  const panduan = normalisasiTeks(input?.panduanVisual);
  if (
    panduan &&
    isKeadaanPengenalan(keadaan) &&
    /\b(unboxing|kemasan|terbungkus|dibuka|dikeluarkan|merek|nametag|hangtag|label|produk sebagai solusi)\b/.test(panduan)
  ) {
    skor += 4;
    alasan.push('selaras dengan panduan visual pengenalan produk');
  }

  skor = Math.round(Math.min(100, Math.max(0, skor)));
  const lolos = gagal.length === 0 && isKeadaanPengenalan(keadaan);

  return {
    lolos,
    skor,
    keadaan,
    keyakinan,
    rangkaianLengkap,
    merek: { disebut: merekDisebut, ...merekHasil },
    alasan,
    gagal,
  };
}

// ---------------------------------------------------------------------------
// Deteksi slot pengenalan
// ---------------------------------------------------------------------------

const RE_PANDUAN_PENGENALAN =
  /\b(unboxing|kemasan utuh|kemasan plastik|masih terbungkus|terbungkus|baru dibuka|sedang dibuka|membuka kemasan|dikeluarkan dari|mengeluarkan produk|tunjukkan merek|menunjukkan merek|merek ditunjukkan|nametag|name tag|hangtag|hang tag|label merek|spill merek|kenalin produk|pengenalan produk|reveal produk|product reveal|reveal curiosity|product solution|produk sebagai solusi|solution|sealed package|clear plastic packaging|plastic packaging|opening (the )?(package|box)|show(ing)? (the )?brand|brand reveal)\b/;
/**
 * Gelombang 12: panduan tahap 4 yang meminta produk sebagai solusi /
 * hangtag / kemasan plastik dipegang adalah pengenalan, walau panduan
 * yang sama juga menyebut detail/demo campuran sesudahnya.
 */
const RE_PANDUAN_PENGENALAN_KUAT =
  /\bproduk sebagai solusi\b|\b(hangtag|hang tag)\b[^.!?]{0,60}\b(kemasan|plastik|plastic|packaging|dipegang|memegang|terbaca|merek|utuh|terbungkus)\b|\b(kemasan|plastik|plastic|packaging)\b[^.!?]{0,60}\b(hangtag|hang tag)\b|\bkemasan plastik\b[^.!?]{0,60}\b(dipegang|memegang|tangan|utuh|terbaca|merek|bening|transparan)\b|\b(dipegang|memegang|tangan memegang)\b[^.!?]{0,60}\b(kemasan plastik|kemasan utuh|plastik bening|plastik transparan|clear plastic|hangtag)\b|\bclear plastic packaging\b[^.!?]{0,60}\b(held|hand|hangtag|folded|brand)\b/;

function teksVoSlot(input: InputSlotPengenalan): string {
  return String(
    input.teks ??
      input.text ??
      input.narrationText ??
      input.narasi ??
      input.spokenDialogue ??
      input.dialogue ??
      ''
  );
}
const RE_PANDUAN_BUKAN_PENGENALAN =
  /\b(dipakai model|model memakai|model mengenakan|sedang dipakai|demo pemakaian|try on|wearing|worn by|detail bahan|detail jahitan|macro|makro|close ?up (bahan|jahitan|tekstur)|tekstur kain|jahitan rapat|cta|checkout|keranjang|klik (link|keranjang)|testimoni|review jujur|before after|sebelum sesudah|hasil pemakaian|call to action)\b/;
const RE_PANDUAN_NEGASI_PAKAI =
  /\b(jangan|belum|tanpa|sebelum)\b[^.!?]{0,40}\b(dipakai|memakai|mengenakan|demo)\b/;

/**
 * Apakah slot ini adalah slot pengenalan produk (slot kedua sesudah
 * Hook: produk solusi diperkenalkan dalam keadaan terbungkus/
 * dikeluarkan/baru dibuka/merek ditunjukkan)?
 *
 * Panduan visual eksplisit menang: panduan yang meminta dipakai
 * model/detail/CTA/testimoni menghasilkan false; panduan unboxing/
 * kemasan/merek menghasilkan true. Tanpa panduan tegas, pillar/
 * anchor/maksud solusi dan posisi sesudah hook yang menentukan.
 * Pengecualian Gelombang 11: subtype segmen reveal_curiosity adalah
 * identitas struktur tahap 3 dan tidak diveto panduan — nama segmen
 * ternormalisasi bisa kehilangan kata reveal ("Bagian 2"), panduan
 * campuran detail/demo awal tidak membatalkan slot reveal-nya.
 */
export function isSlotPengenalanProduk(
  input: InputSlotPengenalan | null | undefined
): boolean {
  if (!input || typeof input !== 'object') return false;

  // Gelombang 12 kelas-satu: kalimat reveal bermerek dari isi VO
  // ("spill celana formal dari riliza") adalah slot pengenalan,
  // lepas indeks global dan tidak diveto panduan campuran/subtype
  // detail/demo/hook.
  if (isTeksRevealKuat(teksVoSlot(input))) return true;

  const subtypeSegmen = normalisasiTeks(
    input.segmen_subtype ??
      input.segment_subtype ??
      input.subtype ??
      input.struktur_asli?.subtype ??
      ''
  ).replace(/ /g, '_');
  if (subtypeSegmen === 'reveal_curiosity') return true;

  const panduan = normalisasiTeks(
    input.visualDirection ??
      input.visual_direction ??
      input.panduanVisual ??
      input.arahan_visual ??
      ''
  );
  if (panduan) {
    // Gelombang 10+12: panduan campuran "Reveal produk..., sorot
    // detail bahan" dan panduan produk sebagai solusi/hangtag/
    // kemasan plastik dipegang adalah pengenalan; penanda detail/
    // demo campuran tidak memveto reveal.
    if (
      (/\b(reveal produk|product reveal|reveal curiosity)\b/.test(panduan) ||
        RE_PANDUAN_PENGENALAN_KUAT.test(panduan)) &&
      !/\b(hasil dipakai|hasil pemakaian|dipakai model|model memakai|sedang dipakai|cta|checkout)\b/.test(panduan)
    ) {
      return true;
    }
    const idxIntro = panduan.search(RE_PANDUAN_PENGENALAN);
    const idxBukan = panduan.search(RE_PANDUAN_BUKAN_PENGENALAN);
    if (idxIntro >= 0 && RE_PANDUAN_NEGASI_PAKAI.test(panduan)) return true;
    if (idxIntro >= 0 && idxBukan >= 0) {
      // Rangkaian "kemasan dibuka lalu ..." tetap pengenalan; panduan
      // yang membuka dengan dipakai/detail bukan pengenalan.
      return idxIntro < idxBukan;
    }
    if (idxBukan >= 0) return false;
    if (idxIntro >= 0) return true;
  }

  const pillar = normalisasiTeks(input.pillar ?? input.affiliate_pillar ?? '');
  const anchor = normalisasiTeks(input.anchorType ?? input.anchor_type ?? '');
  const maksud = normalisasiTeks(input.maksud ?? input.intent ?? '');
  const indeksRaw = input.indeks ?? input.index;
  const indeks =
    typeof indeksRaw === 'number' && Number.isFinite(indeksRaw)
      ? indeksRaw
      : null;
  const teks = teksVoSlot(input);

  const penandaSolusi = [pillar, anchor, maksud].some((v) =>
    /\b(solusi|solution|pengenalan|product intro|kenalin|unboxing|brand reveal)\b/.test(v)
  );
  if (penandaSolusi) {
    // Pillar solusi pada slot hook (indeks 0) tetap hook, bukan intro.
    if (indeks === 0 && /\bhook\b/.test(`${pillar} ${anchor} ${maksud}`)) {
      return false;
    }
    return true;
  }
  if (
    [pillar, anchor, maksud].some((v) =>
      /\b(hook|problem|masalah|detail|demo|cta|testimoni|closing|hasil)\b/.test(v)
    )
  ) {
    return false;
  }

  const maksudMenunjukkan = /\b(menunjukkan|menunjuk|memperkenalkan|showing|introducing)\b/.test(
    maksud
  );
  if (maksudMenunjukkan && (indeks === 1 || ekstrakMerekDisebut(teks))) {
    return true;
  }

  // Posisi slot kedua sesudah hook + teks solusi/pengenalan.
  if (indeks === 1) {
    const t = normalisasiTeks(teks);
    if (
      /\b(solusi|solusinya|ini dia|kenalin|perkenalkan|produknya|mereknya|akhirnya nemu|akhirnya ketemu)\b/.test(t) ||
      ekstrakMerekDisebut(teks)
    ) {
      return true;
    }
  }
  if (indeks == null && teks) {
    const t = normalisasiTeks(teks);
    if (
      /\b(solusinya|kenalin produk|perkenalkan produk)\b/.test(t) &&
      ekstrakMerekDisebut(teks)
    ) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Jendela unboxing mikro
// ---------------------------------------------------------------------------

/**
 * Bentuk jendela unboxing mikro dari rentang sumber: mulai di awal
 * rangkaian (kemasan masih utuh) bila diketahui — jangan mulai di
 * tengah robekan — dan berhenti sesaat sesudah puncak reveal, sebelum
 * produk mulai dipakai dan sebelum akhir sumber. Semua nilai di-clamp
 * ke rentang sumber yang valid.
 */
export function bentukJendelaUnboxingMikro(
  input: InputJendelaUnboxingMikro
): JendelaUnboxingMikro {
  const mulaiSumber = Number(input?.mulai);
  const akhirSumber = Number(input?.akhir);
  if (!Number.isFinite(mulaiSumber) || !Number.isFinite(akhirSumber)) {
    return { mulai: 0, akhir: 0, alasan: 'rentang sumber tidak valid' };
  }
  const lo = Math.min(mulaiSumber, akhirSumber);
  const hi = Math.max(mulaiSumber, akhirSumber);
  if (hi <= lo) {
    return {
      mulai: bulat3(lo),
      akhir: bulat3(lo),
      alasan: 'rentang sumber kosong, tidak ada jendela unboxing',
    };
  }

  const catatan: string[] = [];
  let mulai = lo;
  const awalRangkaian = input.awalRangkaian;
  if (awalRangkaian != null && Number.isFinite(awalRangkaian)) {
    if (awalRangkaian >= lo && awalRangkaian < hi) {
      mulai = awalRangkaian;
      catatan.push('mulai di awal rangkaian saat kemasan masih utuh');
    } else if (awalRangkaian < lo) {
      catatan.push('awal rangkaian sebelum rentang sumber, mulai di awal sumber');
    }
  }

  // Batas keras akhir: sebelum produk mulai dipakai.
  let batasAkhir = hi;
  const mulaiDipakai = input.mulaiDipakai;
  if (mulaiDipakai != null && Number.isFinite(mulaiDipakai)) {
    if (mulaiDipakai <= mulai) {
      return {
        mulai: bulat3(mulai),
        akhir: bulat3(mulai),
        alasan: 'produk sudah mulai dipakai sebelum rangkaian pengenalan, jendela kosong',
      };
    }
    if (mulaiDipakai < batasAkhir) {
      batasAkhir = mulaiDipakai;
      catatan.push('berhenti sebelum produk mulai dipakai model');
    }
  }

  const puncak = input.puncak;
  const puncakValid =
    puncak != null && Number.isFinite(puncak) && puncak >= mulai && puncak <= hi
      ? puncak
      : null;
  const durasiTarget =
    input.durasiTarget != null &&
    Number.isFinite(input.durasiTarget) &&
    input.durasiTarget > 0
      ? input.durasiTarget
      : null;

  let akhir: number;
  if (puncakValid != null) {
    // Tahan sesaat sesudah reveal agar merek sempat terbaca.
    akhir = puncakValid + 0.35;
    if (durasiTarget != null) {
      akhir = Math.max(akhir, mulai + durasiTarget);
    }
    catatan.push('berhenti sesaat sesudah puncak reveal');
  } else if (durasiTarget != null) {
    akhir = mulai + durasiTarget;
    catatan.push('durasi mengikuti target klausa pengenalan');
  } else {
    akhir = mulai + 2.2;
    catatan.push('ambil awal rangkaian secukupnya untuk kemasan -> reveal');
  }
  // Jendela jangan terlalu kedip bila ruang masih tersedia.
  akhir = Math.max(akhir, Math.min(batasAkhir, mulai + 1.0));
  akhir = Math.min(akhir, batasAkhir);
  if (akhir < mulai) akhir = mulai;

  return {
    mulai: bulat3(mulai),
    akhir: bulat3(akhir),
    alasan: catatan.join('; '),
  };
}

// ---------------------------------------------------------------------------
// Kesinambungan kemasan & saran shot
// ---------------------------------------------------------------------------

const SINONIM_WARNA: Record<string, string> = {
  'abu abu': 'abu',
  'abu-abu': 'abu',
  grey: 'abu',
  gray: 'abu',
  'biru dongker': 'navy',
  dongker: 'navy',
  cream: 'krem',
  beige: 'krem',
  cokelat: 'coklat',
  brown: 'coklat',
  black: 'hitam',
  white: 'putih',
  blue: 'biru',
  red: 'merah',
  green: 'hijau',
  yellow: 'kuning',
  purple: 'ungu',
  orange: 'oranye',
};

const WARNA_DIKENAL = new Set([
  'hitam', 'putih', 'navy', 'biru', 'merah', 'hijau', 'kuning', 'pink',
  'coklat', 'mocha', 'krem', 'abu', 'ungu', 'oranye', 'gold', 'silver',
  'maroon', 'olive', 'sage', 'lilac', 'mint', 'peach', 'nude', 'khaki',
  'denim', 'tosca', 'turquoise', 'fuchsia', 'magenta', 'cyan',
]);

function normalisasiWarna(raw: string): string | null {
  let t = normalisasiTeks(raw);
  if (!t || t === 'tidak ada' || t === 'null' || /^(multi|beragam|aneka|semua|pilihan)\b/.test(t)) {
    return null;
  }
  t = t.replace(/^(warna|varian)\s+/, '');
  if (SINONIM_WARNA[t]) return SINONIM_WARNA[t];
  // Frasa seperti "abu muda"/"biru muda" dipertahankan utuh; sinonim
  // di dalam frasa tetap disamakan ("abu-abu muda" -> "abu muda").
  for (const [alias, kanonis] of Object.entries(SINONIM_WARNA)) {
    t = t.replace(new RegExp(`\\b${alias.replace(/-/g, '[- ]')}\\b`, 'g'), kanonis);
  }
  return t || null;
}

function warnaDariMeta(meta: MetadataKeadaanProduk): string | null {
  const raw = ambilString(
    meta,
    'warna_dominan_produk',
    'warnaDominanProduk',
    'warna_produk',
    'warnaProduk'
  );
  return raw ? normalisasiWarna(raw) : null;
}

function varianDariMeta(meta: MetadataKeadaanProduk): string | null {
  const raw = ambilString(meta, 'varian_label', 'varianLabel', 'varian');
  return raw ? normalisasiWarna(raw) : null;
}

function ukuranDariVarian(varian: string | null): string | null {
  if (!varian) return null;
  const m = /\b(?:ukuran|size)\s*(xxxl|xxl|xl|l|m|s)\b/.exec(varian) ||
    /^(xxxl|xxl|xl|l|m|s)$/.exec(varian);
  return m ? m[1] : null;
}

/** true bila `generik` adalah keluarga warna dari `spesifik` (abu ~ abu muda). */
function keluargaWarna(generik: string, spesifik: string): boolean {
  if (!WARNA_DIKENAL.has(generik)) return false;
  return spesifik.startsWith(`${generik} `);
}

/**
 * Periksa kesinambungan warna/varian antara shot pengenalan (kemasan)
 * dan shot berikutnya. Warna/varian eksplisit yang berbeda = gagal
 * (kemasan yang diperkenalkan bukan produk yang kemudian tampil);
 * tidak diketahui di salah satu sisi = lolos dengan catatan.
 */
export function cekKesinambunganKemasan(
  metaIntro: MetadataKeadaanProduk | null | undefined,
  metaBerikut: MetadataKeadaanProduk | null | undefined
): HasilKesinambunganKemasan {
  const intro = metaIntro ?? {};
  const berikut = metaBerikut ?? {};
  const perbedaan: string[] = [];
  const catatan: string[] = [];

  const showcase =
    ambilBoolean(intro, 'has_color_variants', 'hasColorVariants') === true ||
    ambilBoolean(berikut, 'has_color_variants', 'hasColorVariants') === true;
  if (showcase) {
    return {
      lolos: true,
      alasan: 'showcase beberapa warna/varian, kesinambungan warna tunggal tidak dituntut',
      perbedaan: [],
    };
  }

  const warnaIntro = warnaDariMeta(intro);
  const warnaBerikut = warnaDariMeta(berikut);
  if (warnaIntro && warnaBerikut) {
    if (warnaIntro === warnaBerikut) {
      catatan.push(`warna konsisten (${warnaIntro})`);
    } else if (
      keluargaWarna(warnaIntro, warnaBerikut) ||
      keluargaWarna(warnaBerikut, warnaIntro)
    ) {
      catatan.push(
        `warna sekeluarga (${warnaIntro} ~ ${warnaBerikut}), bukan kontradiksi`
      );
    } else {
      perbedaan.push(
        `warna kemasan pengenalan "${warnaIntro}" berbeda dari shot berikut "${warnaBerikut}"`
      );
    }
  } else {
    catatan.push('warna tidak diketahui di salah satu shot, tidak dihitung kontradiksi');
  }

  const varianIntro = varianDariMeta(intro);
  const varianBerikut = varianDariMeta(berikut);
  const ukuranIntro = ukuranDariVarian(varianIntro);
  const ukuranBerikut = ukuranDariVarian(varianBerikut);
  if (ukuranIntro && ukuranBerikut && ukuranIntro !== ukuranBerikut) {
    perbedaan.push(
      `ukuran varian pengenalan "${ukuranIntro.toUpperCase()}" berbeda dari shot berikut "${ukuranBerikut.toUpperCase()}"`
    );
  } else if (varianIntro && varianBerikut && varianIntro !== varianBerikut) {
    const salingMemuat =
      varianIntro.includes(varianBerikut) || varianBerikut.includes(varianIntro);
    const sekeluarga =
      keluargaWarna(varianIntro, varianBerikut) ||
      keluargaWarna(varianBerikut, varianIntro);
    // Varian yang hanya memuat ukuran tidak dibandingkan sebagai warna.
    const hanyaUkuran = (v: string) =>
      /^(ukuran|size)?\s*(xxxl|xxl|xl|l|m|s)$/.test(v);
    if (!salingMemuat && !sekeluarga && !hanyaUkuran(varianIntro) && !hanyaUkuran(varianBerikut)) {
      perbedaan.push(
        `varian pengenalan "${varianIntro}" berbeda dari shot berikut "${varianBerikut}"`
      );
    } else {
      catatan.push(`varian selaras (${varianIntro} ~ ${varianBerikut})`);
    }
  } else if (!varianIntro || !varianBerikut) {
    catatan.push('varian tidak diketahui di salah satu shot, tidak dihitung kontradiksi');
  }

  if (perbedaan.length) {
    return { lolos: false, alasan: perbedaan.join('; '), perbedaan };
  }
  return { lolos: true, alasan: catatan.join('; '), perbedaan: [] };
}

/**
 * Saran shot pengenalan produk yang spesifik untuk disampaikan ke
 * pengguna bila footage pengenalan belum ada.
 */
export function saranShotPengenalanProduk(merek?: string | null): string {
  const nama = merek ? bersihkanKandidatMerek(merek) : null;
  const sebut = nama ? ` ${nama}` : '';
  const merekSebut = nama ? `merek/nametag ${nama}` : 'merek/nametag produk';
  return (
    `Rekam satu shot berurutan tanpa potong: mulai dari kemasan utuh${sebut} yang masih terbungkus, ` +
    `keluarkan atau buka produknya perlahan di depan kamera, lalu dekatkan ${merekSebut} ` +
    `sampai terbaca jelas dan tahan sebentar; berhenti tepat sesudah merek terbaca, ` +
    `sebelum produk dipakai model.`
  );
}

/**
 * Durasi minimum wajar slot pengenalan: cukup lama untuk kemasan ->
 * merek terbaca, dibatasi durasi klausa itu sendiri (min(2.2, klausa)).
 */
export function durasiMinimumPengenalan(durasiKlausa: number): number {
  if (!Number.isFinite(durasiKlausa) || durasiKlausa <= 0) return 0;
  return bulat3(Math.min(2.2, durasiKlausa));
}

// ---------------------------------------------------------------------------
// Gelombang 10: peran slot reveal (utama vs lanjutan)
// ---------------------------------------------------------------------------

/**
 * Koreksi arufi: momen produk mau unboxing — masih kemasan utuh, teks
 * merek pada bungkus terlihat — wajib di AWAL bagian product
 * reveal+curiosity: slot pertama bagian itu, bukan tengah/akhir.
 * Reveal bisa multi-slot; slot tengah/akhir menyesuaikan narasi
 * (detail curiosity/close-up/demo awal). Adegan unboxing itu tidak
 * boleh dipakai lagi di bagian lain (dijaga clipcutAntiUlangAdegan).
 */

export type PeranPengenalanSlot =
  | 'pengenalan_utama'
  | 'pengenalan_lanjutan'
  | 'bukan_pengenalan';

/** Kill-switch KATAKLIP_REVEAL_AWAL=0: perilaku G8 (semua slot segmen sama keras). */
export function revealAwalAktif(
  env?: Record<string, string | undefined>
): boolean {
  const sumber =
    env ??
    (typeof process !== 'undefined' && process?.env ? process.env : undefined);
  return String(sumber?.KATAKLIP_REVEAL_AWAL ?? '').trim() !== '0';
}

export interface InputPeranSlotPengenalan extends InputSlotPengenalan {
  segmen_indeks?: number | null;
  segmentIndex?: number | null;
  segment_index?: number | null;
  segmen_nama?: string | null;
  segmentName?: string | null;
  segment_name?: string | null;
  nama_segmen?: string | null;
  segmen_subtype?: string | null;
  segment_subtype?: string | null;
  subtype?: string | null;
  sub_indeks?: number | null;
  subIndex?: number | null;
  sub_index?: number | null;
  peran_alur?: string | null;
  struktur_asli?: {
    nama_segmen?: string | null;
    subtype?: string | null;
  } | null;
}

export interface HasilPeranSlotPengenalan {
  peran: PeranPengenalanSlot;
  /** Kunci segmen pemilik slot (indeks segmen atau nama), null bila tak diketahui. */
  segmenKunci: string | null;
  segmenIndeks: number | null;
  subIndeks: number;
  /** Nama segmen sendiri menyebut reveal (panduan campuran tidak memveto). */
  namaSegmenReveal: boolean;
  /** Gelombang 12: teks VO slot ini kalimat reveal bermerek kelas-satu. */
  teksRevealKuat: boolean;
  /** Merek dari kalimat reveal kelas-satu, null bila tidak kuat. */
  merekReveal: string | null;
  alasan: string;
}

const RE_NAMA_SEGMEN_REVEAL =
  /\b(product reveal|reveal produk|reveal curiosity|reveal|curiosity|product solution|solution|solusi produk|pengenalan produk|kenalin produk|unboxing|spill merek)\b/;
const RE_SUBTYPE_REVEAL =
  /^(reveal_curiosity|reveal|solusi|unboxing|pengenalan)$/;
const RE_SUBTYPE_BUKAN_REVEAL =
  /^(hook|problem|before|after|demo|tutorial|detail|benefit|testimoni|perbandingan|objection|promo|cta|penutup|transisi)$/;
const RE_PANDUAN_EKSPLISIT_LAIN =
  /\b(hasil dipakai|hasil pemakaian|dipakai model|model memakai|model mengenakan|sedang dipakai|demo pemakaian|try on|detail bahan|detail jahitan|macro|makro|cta|checkout|keranjang|testimoni|before after|sebelum sesudah)\b/;

function teksSlotPeran(slot: InputPeranSlotPengenalan): {
  nama: string;
  subtype: string;
  pillar: string;
  anchor: string;
  panduan: string;
} {
  return {
    nama: normalisasiTeks(
      slot.segmen_nama ??
        slot.segmentName ??
        slot.segment_name ??
        slot.nama_segmen ??
        slot.struktur_asli?.nama_segmen ??
        slot.peran_alur ??
        ''
    ),
    subtype: normalisasiTeks(
      slot.segmen_subtype ??
        slot.segment_subtype ??
        slot.subtype ??
        slot.struktur_asli?.subtype ??
        ''
    ).replace(/ /g, '_'),
    pillar: normalisasiTeks(slot.pillar ?? slot.affiliate_pillar ?? ''),
    anchor: normalisasiTeks(slot.anchorType ?? slot.anchor_type ?? ''),
    panduan: normalisasiTeks(
      slot.visualDirection ??
        slot.visual_direction ??
        slot.panduanVisual ??
        slot.arahan_visual ??
        ''
    ),
  };
}

/**
 * Tandai peran pengenalan tiap slot berdasarkan isi teks VO +
 * segmen_indeks + nama/subtype/pilar — BUKAN indeks global dan bukan
 * sub_indeks (hook bisa 2 micro-slot, sub_indeks bisa campur; urutan
 * array adalah urutan tayang).
 *
 * - Gelombang 12: slot dengan kalimat reveal bermerek kelas-satu
 *   ("akhirnya nemu solusi dari Riliza" dst) = pengenalan_utama,
 *   menggeser utama segmen bila klausa merek bukan pertama; slot
 *   reveal lain = lanjutan. Tidak diveto segmen nama lain, subtype
 *   detail/demo, atau panduan campuran.
 * - Tanpa kalimat kuat: slot pertama segmen reveal/solusi/pengenalan
 *   = pengenalan_utama, wajib keadaan pengenalan bermerek.
 * - Slot berikutnya segmen yang sama = pengenalan_lanjutan: boleh
 *   detail curiosity/close-up/demo awal sesuai klausa, tetapi tidak
 *   menghabiskan satu-satunya full sequence.
 * - Di luar segmen = bukan_pengenalan: full sequence dicadangkan
 *   selama utama belum terpenuhi (ditegakkan beam/reservasi).
 * - Panduan tahap 4 eksplisit meminta lain (hasil dipakai/detail/CTA)
 *   dihormati, kecuali nama segmennya sendiri reveal — panduan
 *   campuran reveal+detail tidak memveto slot utama.
 */
export function tandaiPeranPengenalanSlot(
  slots: Array<InputPeranSlotPengenalan | null | undefined>,
  opsi: { aktif?: boolean } = {}
): HasilPeranSlotPengenalan[] {
  const daftar = Array.isArray(slots) ? slots : [];
  const hasil: HasilPeranSlotPengenalan[] = daftar.map((slot, i) => {
    const s = slot ?? {};
    const segIdxRaw = s.segmen_indeks ?? s.segmentIndex ?? s.segment_index;
    const segmenIndeks =
      typeof segIdxRaw === 'number' && Number.isFinite(segIdxRaw)
        ? segIdxRaw
        : null;
    const subRaw = s.sub_indeks ?? s.subIndex ?? s.sub_index;
    const sinyalKuat = sinyalRevealKuatDariTeks(teksVoSlot(s));
    return {
      peran: 'bukan_pengenalan' as PeranPengenalanSlot,
      segmenKunci: segmenIndeks != null ? `seg:${segmenIndeks}` : null,
      segmenIndeks,
      subIndeks:
        typeof subRaw === 'number' && Number.isFinite(subRaw) ? subRaw : i,
      namaSegmenReveal: false,
      teksRevealKuat: sinyalKuat.kuat,
      merekReveal: sinyalKuat.merek,
      alasan: 'bukan segmen reveal/solusi/pengenalan',
    };
  });
  if (opsi.aktif === false || !daftar.length) return hasil;

  // Kelompokkan per segmen; tanpa segmen_indeks, kelompokkan run
  // berurutan dengan nama/subtype/pilar yang sama.
  interface Kelompok {
    kunci: string;
    anggota: number[];
    reveal: boolean;
    namaReveal: boolean;
    alasan: string;
  }
  const kelompok: Kelompok[] = [];
  const perKunci = new Map<string, Kelompok>();
  daftar.forEach((slot, i) => {
    const s = slot ?? {};
    const t = teksSlotPeran(s);
    let kunci = hasil[i].segmenKunci;
    if (!kunci) {
      const identitas = `${t.nama}|${t.subtype}|${t.pillar}|${t.anchor}`;
      const terakhir = kelompok[kelompok.length - 1];
      kunci =
        terakhir && terakhir.kunci === `run:${identitas}` && identitas !== '|||'
          ? terakhir.kunci
          : `run:${identitas}:${i}`;
      if (identitas === '|||') kunci = `run:tanpa-identitas:${i}`;
      hasil[i].segmenKunci = kunci;
    }
    let grup = perKunci.get(kunci);
    if (!grup) {
      grup = { kunci, anggota: [], reveal: false, namaReveal: false, alasan: '' };
      perKunci.set(kunci, grup);
      kelompok.push(grup);
    }
    grup.anggota.push(i);
  });

  for (const grup of kelompok) {
    const slotGrup = grup.anggota.map((i) => daftar[i] ?? {});
    const teksGrup = slotGrup.map(teksSlotPeran);
    const namaReveal = teksGrup.some((t) => RE_NAMA_SEGMEN_REVEAL.test(t.nama));
    const subtypeReveal = teksGrup.some((t) => RE_SUBTYPE_REVEAL.test(t.subtype));
    const subtypeBukan = teksGrup.some((t) => RE_SUBTYPE_BUKAN_REVEAL.test(t.subtype));
    const pilarSolusi = teksGrup.some(
      (t) => t.pillar === 'solusi produk' || t.anchor === 'solusi produk'
    );
    // AFTER+PRODUCT REVEAL: subtype after/before menang atas kata
    // reveal di nama — visual hasil dipakai tidak dipaksa unboxing.
    const afterBefore = teksGrup.some((t) => /^(after|before)$/.test(t.subtype));
    const panduanLainEksplisit = teksGrup.every(
      (t) => t.panduan && RE_PANDUAN_EKSPLISIT_LAIN.test(t.panduan)
    );
    const panduanAdaIntro = teksGrup.some((t) => RE_PANDUAN_PENGENALAN.test(t.panduan));
    const panduanKuat = teksGrup.some((t) =>
      RE_PANDUAN_PENGENALAN_KUAT.test(t.panduan)
    );
    grup.namaReveal = namaReveal && !afterBefore;
    const namaRevealKuat = teksGrup.some((t) =>
      /\b(product reveal|reveal produk|reveal curiosity|reveal|curiosity|unboxing|pengenalan produk|kenalin produk|spill merek)\b/.test(t.nama)
    );
    // Gelombang 11: subtype reveal_curiosity adalah identitas
    // struktur; panduan campuran (detail/demo awal) tidak memvetonya
    // walau nama segmen ternormalisasi kehilangan kata reveal.
    const subtypeRevealCuriosity = teksGrup.some(
      (t) => t.subtype === 'reveal_curiosity'
    );
    if (afterBefore && !subtypeRevealCuriosity) {
      grup.reveal = false;
      grup.alasan = 'segmen before/after: hasil dipakai, bukan unboxing';
    } else if (
      panduanLainEksplisit &&
      !panduanAdaIntro &&
      !namaRevealKuat &&
      !subtypeRevealCuriosity
    ) {
      // Panduan tahap 4 eksplisit (model memakai/hasil/detail/CTA)
      // dihormati walau subtype/pilar bernama solusi; nama segmen
      // reveal dan subtype reveal_curiosity tidak diveto panduan.
      grup.reveal = false;
      grup.alasan = 'panduan tahap 4 eksplisit meminta visual lain';
    } else if (namaReveal || subtypeReveal) {
      // Nama/subtype reveal sendiri: panduan campuran tidak memveto.
      grup.reveal = true;
      grup.alasan = subtypeRevealCuriosity
        ? 'subtype segmen reveal_curiosity (tidak diveto panduan)'
        : namaReveal
          ? 'nama segmen reveal/solusi/pengenalan'
          : 'subtype segmen reveal/solusi/unboxing';
    } else if (panduanKuat) {
      // Gelombang 12: panduan produk sebagai solusi/hangtag/kemasan
      // plastik dipegang adalah pengenalan walau subtype detail/demo.
      grup.reveal = true;
      grup.alasan =
        'panduan produk sebagai solusi/hangtag/kemasan plastik dipegang';
    } else if (subtypeBukan) {
      grup.reveal = false;
      grup.alasan = 'subtype segmen bukan reveal';
    } else if (pilarSolusi) {
      if (panduanLainEksplisit && !panduanAdaIntro) {
        grup.reveal = false;
        grup.alasan = 'panduan tahap 4 eksplisit meminta visual lain';
      } else {
        grup.reveal = true;
        grup.alasan = 'pilar/anchor solusi produk';
      }
    }
  }

  const grupReveal = kelompok.filter((g) => g.reveal);
  // Gelombang 12 kelas-satu: kalimat reveal bermerek di teks VO
  // menentukan slot utama, menggeser utama segmen bila klausa merek
  // bukan slot pertama segmennya, dan tidak diveto nama segmen lain/
  // subtype detail/demo/panduan campuran/indeks global. Urutan grup
  // dan anggota memakai urutan array (urutan tayang), BUKAN
  // sub_indeks yang bisa campur dari planner.
  const indeksKuat = hasil
    .map((h, i) => (h.teksRevealKuat ? i : -1))
    .filter((i) => i >= 0);
  if (indeksKuat.length) {
    const utamaIdx = indeksKuat[0];
    const grupUtama = kelompok.find((g) => g.anggota.includes(utamaIdx));
    const tandaiLanjutan = (slotIdx: number, alasan: string) => {
      if (slotIdx === utamaIdx) return;
      if (hasil[slotIdx].peran === 'pengenalan_lanjutan') return;
      hasil[slotIdx].peran = 'pengenalan_lanjutan';
      hasil[slotIdx].alasan = alasan;
    };
    // Anggota segmen reveal (termasuk utama segmen yang tergeser)
    // adalah lanjutan; slot sesudah utama dalam grup yang sama juga
    // lanjutan (detail curiosity/demo awal sesudah reveal bermerek).
    for (const grup of grupReveal) {
      for (const slotIdx of grup.anggota) {
        hasil[slotIdx].namaSegmenReveal = grup.namaReveal;
        tandaiLanjutan(
          slotIdx,
          `slot lanjutan segmen reveal (${grup.alasan}): utama digeser ke kalimat reveal bermerek`
        );
      }
    }
    if (grupUtama) {
      hasil[utamaIdx].namaSegmenReveal = grupUtama.namaReveal;
      for (const slotIdx of grupUtama.anggota) {
        if (slotIdx > utamaIdx) {
          tandaiLanjutan(
            slotIdx,
            'slot lanjutan sesudah kalimat reveal bermerek dalam segmen yang sama: menyesuaikan narasi'
          );
        }
      }
    }
    for (const slotIdx of indeksKuat.slice(1)) {
      tandaiLanjutan(
        slotIdx,
        'kalimat reveal bermerek berikutnya: lanjutan, shot kemasan utuh bermerek tidak diulang sebagai utama'
      );
    }
    hasil[utamaIdx].peran = 'pengenalan_utama';
    hasil[utamaIdx].alasan =
      `kalimat reveal bermerek kelas-satu dari "${hasil[utamaIdx].merekReveal}": ` +
      'kemasan utuh bermerek baru mau dibuka wajib tampil saat merek diucapkan';
    return hasil;
  }

  if (!grupReveal.length) {
    // Tanpa identitas segmen sama sekali: fallback deteksi per slot G8,
    // slot pengenalan pertama = utama, berikutnya = lanjutan.
    let utamaSudah = false;
    daftar.forEach((slot, i) => {
      if (!isSlotPengenalanProduk(slot as InputSlotPengenalan)) return;
      hasil[i].peran = utamaSudah ? 'pengenalan_lanjutan' : 'pengenalan_utama';
      hasil[i].alasan = utamaSudah
        ? 'slot pengenalan berikutnya (tanpa identitas segmen)'
        : 'slot pengenalan pertama (tanpa identitas segmen)';
      utamaSudah = true;
    });
    return hasil;
  }

  // Hanya segmen reveal paling awal yang memegang slot utama; segmen
  // reveal berikutnya adalah lanjutan (full sequence tidak diulang).
  // Urutan anggota = urutan array, bukan sub_indeks campur.
  grupReveal.forEach((grup, grupIdx) => {
    grup.anggota.forEach((slotIdx, urutan) => {
      const utama = grupIdx === 0 && urutan === 0;
      hasil[slotIdx].peran = utama
        ? 'pengenalan_utama'
        : 'pengenalan_lanjutan';
      hasil[slotIdx].namaSegmenReveal = grup.namaReveal;
      hasil[slotIdx].alasan = utama
        ? `slot pertama segmen reveal (${grup.alasan}): kemasan utuh -> unboxing -> merek terbaca wajib di sini`
        : `slot lanjutan segmen reveal (${grup.alasan}): menyesuaikan narasi, tidak menghabiskan full sequence`;
    });
  });
  return hasil;
}

export type TingkatKontrakPengenalan =
  | 'penuh'
  | 'pengenalan'
  | 'fallback_qc'
  | 'gagal'
  | 'tidak_berlaku';

export interface HasilKontrakPeranPengenalan {
  peran: PeranPengenalanSlot;
  tingkat: TingkatKontrakPengenalan;
  /** Lolos penuh: terbungkus utuh + merek cocok, atau full sequence + merek cocok. */
  lolosPenuh: boolean;
  /** Lolos keadaan pengenalan (boleh tetap terflag QC). */
  lolos: boolean;
  flagQc: string | null;
  pesan: string;
}

/**
 * Kontrak bertingkat per peran. Lolos penuh = terbungkus utuh +
 * merek cocok (Gelombang 12, shot persis saat merek diucapkan) atau
 * full unboxing sequence + merek cocok. Terbungkus tanpa OCR merek
 * bukan penuh. Bila shot penuh tersedia, utama wajib memakainya;
 * bila tidak ada, fallback QC terflag — bukan lolos diam.
 */
export function nilaiKontrakPeranPengenalan(params: {
  peran: PeranPengenalanSlot;
  nilai: NilaiPengenalanProduk | null | undefined;
  /**
   * Ada kandidat lolos penuh di stok: full unboxing sequence + merek
   * cocok ATAU terbungkus utuh + merek cocok (Gelombang 12).
   */
  adaFullBermerek?: boolean;
  /** Alias eksplisit adaFullBermerek (terbungkus bermerek ikut penuh). */
  adaPenuhBermerek?: boolean;
  /** Ada kandidat full unboxing sequence (merek apa pun terbaca/tidak). */
  adaFullSequence?: boolean;
}): HasilKontrakPeranPengenalan {
  const { peran, nilai } = params;
  if (peran === 'bukan_pengenalan') {
    return {
      peran,
      tingkat: 'tidak_berlaku',
      lolosPenuh: false,
      lolos: true,
      flagQc: null,
      pesan: 'slot di luar segmen reveal',
    };
  }
  if (!nilai || !nilai.lolos) {
    return {
      peran,
      tingkat: peran === 'pengenalan_utama' ? 'fallback_qc' : 'gagal',
      lolosPenuh: false,
      lolos: false,
      flagQc:
        peran === 'pengenalan_utama'
          ? 'reveal_awal_belum_terpenuhi'
          : 'pengenalan_lanjutan_belum_terpenuhi',
      pesan:
        peran === 'pengenalan_utama'
          ? 'Awal bagian reveal belum memperlihatkan kemasan utuh/unboxing/merek — tambah shot unboxing bermerek.'
          : 'Slot lanjutan reveal belum selaras narasi pengenalan.',
    };
  }
  if (peran === 'pengenalan_lanjutan') {
    return {
      peran,
      tingkat: 'pengenalan',
      lolosPenuh: false,
      lolos: true,
      flagQc: nilai.rangkaianLengkap ? 'full_sequence_di_lanjutan' : null,
      pesan: nilai.rangkaianLengkap
        ? 'Rangkaian unboxing lengkap tampil di slot lanjutan reveal, bukan di awalnya.'
        : 'Slot lanjutan reveal selaras (detail curiosity/close-up/demo awal).',
    };
  }
  // pengenalan_utama
  const merekCocok = nilai.merek.status === 'cocok' || !nilai.merek.disebut;
  // Gelombang 12: terbungkus utuh + merek cocok adalah lolos PENUH,
  // setara full unboxing sequence + merek cocok — itulah shot persis
  // saat merek diucapkan (plastik bening, teks merek besar, hangtag,
  // tangan memegang baru mau dibuka).
  const terbungkusBermerekPenuh =
    nilai.keadaan === 'terbungkus' &&
    (nilai.merek.status === 'cocok' ||
      (!nilai.merek.disebut && nilai.merek.teksTerbaca.length > 0));
  if (terbungkusBermerekPenuh) {
    return {
      peran,
      tingkat: 'penuh',
      lolosPenuh: true,
      lolos: true,
      flagQc: null,
      pesan:
        'Reveal bermerek: produk masih terbungkus utuh dan teks merek pada kemasan terbaca cocok.',
    };
  }
  if (nilai.rangkaianLengkap && nilai.merek.status === 'cocok') {
    return {
      peran,
      tingkat: 'penuh',
      lolosPenuh: true,
      lolos: true,
      flagQc: null,
      pesan: 'Awal reveal: kemasan utuh dibuka dan merek terbaca cocok.',
    };
  }
  if (nilai.rangkaianLengkap && !nilai.merek.disebut) {
    return {
      peran,
      tingkat: 'penuh',
      lolosPenuh: true,
      lolos: true,
      flagQc: null,
      pesan: 'Awal reveal: rangkaian unboxing lengkap tampil.',
    };
  }
  if (params.adaFullBermerek || params.adaPenuhBermerek) {
    return {
      peran,
      tingkat: 'fallback_qc',
      lolosPenuh: false,
      lolos: true,
      flagQc: 'reveal_awal_tanpa_full_bermerek',
      pesan:
        'Ada shot kemasan utuh bermerek/unboxing lengkap bermerek, tetapi reveal belum memakainya — pindahkan ke slot kalimat merek.',
    };
  }
  if (params.adaFullSequence && !nilai.rangkaianLengkap) {
    return {
      peran,
      tingkat: 'fallback_qc',
      lolosPenuh: false,
      lolos: true,
      flagQc: 'reveal_awal_tanpa_full_sequence',
      pesan:
        'Ada rangkaian unboxing lengkap, tetapi awal reveal belum memakainya.',
    };
  }
  return {
    peran,
    tingkat: 'fallback_qc',
    lolosPenuh: false,
    lolos: true,
    flagQc: merekCocok
      ? 'reveal_awal_tanpa_full_sequence'
      : 'reveal_awal_merek_belum_terbaca',
    pesan: merekCocok
      ? 'Awal reveal sudah pengenalan produk, tetapi belum rangkaian unboxing lengkap bermerek — tambah shot kemasan utuh dibuka sampai merek terbaca.'
      : 'Awal reveal sudah kemasan/unboxing, tetapi merek pada bungkus belum terbaca — tambah shot merek terbaca.',
  };
}

export interface HasilJendelaRevealUtama {
  puncakTerlihat: boolean;
  kemasanUtuhTerlihat: boolean;
  /** Awal jendela hasil geser agar puncak terlihat, null bila mustahil. */
  mulaiGeser: number | null;
  penalti: number;
  flagQc: string | null;
  pesan: string;
}

/**
 * Nilai jendela tayang final slot utama sesudah batas durasi: puncak
 * reveal + merek harus benar-benar terlihat di dalam jendela, bukan
 * hanya lolos metadata. Bila puncak di luar jendela, geser awal
 * mendekati puncak sambil kemasan utuh tetap terlihat sesaat; bila
 * mustahil, penalti + flag QC.
 */
export function nilaiJendelaRevealUtama(params: {
  mulai: number;
  durasi: number;
  /** Momen puncak reveal/merek terbaca di sumber. */
  puncak?: number | null;
  /** Awal rangkaian (kemasan masih utuh) di sumber. */
  awalRangkaian?: number | null;
  rentangMulai?: number | null;
  rentangAkhir?: number | null;
}): HasilJendelaRevealUtama {
  const mulai = Number(params.mulai);
  const durasi = Math.max(0, Number(params.durasi));
  const akhir = mulai + durasi;
  const puncak =
    params.puncak != null && Number.isFinite(params.puncak)
      ? params.puncak
      : null;
  const awalRangkaian =
    params.awalRangkaian != null && Number.isFinite(params.awalRangkaian)
      ? params.awalRangkaian
      : null;
  if (puncak == null || !(durasi > 0)) {
    return {
      puncakTerlihat: false,
      kemasanUtuhTerlihat: false,
      mulaiGeser: null,
      penalti: 0.4,
      flagQc: 'puncak_reveal_tidak_diketahui',
      pesan: 'Momen puncak reveal/merek tidak diketahui untuk jendela awal reveal.',
    };
  }
  const puncakDi = (m: number) => puncak >= m && puncak <= m + durasi;
  const kemasanDi = (m: number) =>
    awalRangkaian == null || (awalRangkaian >= m - 0.05 && awalRangkaian < puncak);
  if (puncakDi(mulai)) {
    return {
      puncakTerlihat: true,
      kemasanUtuhTerlihat: kemasanDi(mulai),
      mulaiGeser: null,
      penalti: kemasanDi(mulai) ? 0 : 0.25,
      flagQc: kemasanDi(mulai) ? null : 'kemasan_utuh_tidak_terlihat',
      pesan: kemasanDi(mulai)
        ? 'Puncak reveal dan kemasan utuh terlihat di jendela awal reveal.'
        : 'Puncak reveal terlihat, tetapi kemasan utuh di awal rangkaian tidak sempat terlihat.',
    };
  }
  // Geser: puncak mendarat menjelang akhir jendela (tahan merek
  // sesaat), awal sedekat mungkin ke awal rangkaian.
  const tahanSesudahPuncak = Math.min(0.35, durasi * 0.3);
  let diinginkan = puncak - (durasi - tahanSesudahPuncak);
  if (awalRangkaian != null) {
    // Kemasan utuh terlihat sesaat: awal tidak jauh sesudah awal
    // rangkaian, selama puncak tetap di dalam jendela.
    diinginkan = Math.min(diinginkan, awalRangkaian + 0.3);
    diinginkan = Math.max(diinginkan, puncak - durasi);
  }
  const lo = params.rentangMulai ?? -Infinity;
  const hi = (params.rentangAkhir ?? Infinity) - durasi;
  const geser = Math.max(lo, Math.min(hi, diinginkan));
  if (Number.isFinite(geser) && puncakDi(geser)) {
    return {
      puncakTerlihat: false,
      kemasanUtuhTerlihat: kemasanDi(geser),
      mulaiGeser: bulat3(geser),
      penalti: 0.15,
      flagQc: null,
      pesan: 'Jendela awal reveal digeser agar puncak reveal/merek terlihat.',
    };
  }
  return {
    puncakTerlihat: false,
    kemasanUtuhTerlihat: false,
    mulaiGeser: null,
    penalti: 1.2,
    flagQc: 'puncak_reveal_di_luar_jendela',
    pesan:
      'Puncak reveal/merek berada di luar jendela tayang awal reveal — metadata lolos tidak menutupi reveal yang tidak terlihat.',
  };
}
