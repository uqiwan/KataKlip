/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Allocator footage murni dan deterministik.
 *
 * Prinsip kerasnya:
 * - Satu unit footage hanya dipakai satu skrip; tidak ada pemakaian ulang.
 * - Kategori berpasangan hanya mengalokasikan pasangan near + far yang utuh.
 * - Satu video tidak mencampur sourceGroupId yang berbeda.
 * - Surplus dibagikan merata (selisih jumlah unit antarskrip paling banyak 1);
 *   unit yang tidak muat karena batas grup menjadi leftover.
 * - Tanpa Date/random: urutan input yang diacak menghasilkan alokasi yang sama.
 *
 * Gelombang 8 (cadangan shot perkenalan): bila sumber membawa metadata
 * keadaan produk, unit beradegan perkenalan (terbungkus/dikeluarkan/
 * baru dibuka/merek ditunjukkan, merek tidak berbeda) dicadangkan
 * sebagai unit minimum tiap skrip lebih dulu — tidak habis sebagai
 * surplus satu video sementara video lain tidak kebagian. Pasangan
 * dinilai dari kedua sisi: jauh (far) yang mengeluarkan produk dan
 * dekat (near) detail kemasan/merek sama-sama menguatkan cadangan.
 * Tanpa metadata keadaan sama sekali, perilaku lama persis (status
 * pengenalan "tidak_diketahui", tanpa peringatan baru).
 *
 * Gelombang 11: pemasangan near/far mempertimbangkan intro —
 * surplus near/far berunboxing menggantikan sisi non-intro yang
 * menang nama file, dan hybrid/umum berintro dipasangkan dengan
 * surplus se-grup atau menggantikan sisi non-intro pasangan
 * se-grup, bukan yatim diam-diam. Yatim berintro selalu terflag
 * eksplisit sebagai shot pengenalan yang tidak terpasang.
 */

import {
  nilaiPengenalanProduk,
  saranShotPengenalanProduk,
  type MetadataKeadaanProduk,
} from './clipcutProductIntro.ts';

export type FootageCategory = 'single_source' | 'paired_near_far';
export type DistanceRole = 'single' | 'near' | 'far';

export interface AllocatorSource {
  id: string;
  filename?: string;
  bucket?: string;
  mediaRole?: string;
  distanceRole?: DistanceRole;
  pairId?: string;
  sourceGroupId?: string;
  durationSec?: number;
  semanticText?: string;
  /**
   * Metadata keadaan produk (Gelombang 8, semua opsional): field
   * keadaan eksplisit, flag vision lama, OCR merek, atau daftar event
   * visual. Sumber tanpa metadata ini tidak dinilai pengenalannya.
   */
  keadaanProduk?: string | null;
  keadaan_produk?: string | null;
  productState?: string | null;
  unboxingStage?: string | null;
  unboxing_stage?: string | null;
  isUnboxingReveal?: boolean | null;
  is_unboxing_reveal?: boolean | null;
  isPackagingHero?: boolean | null;
  is_packaging_hero?: boolean | null;
  isProductInUse?: boolean | null;
  is_product_in_use?: boolean | null;
  contentCategory?: string | null;
  content_category?: string | null;
  visibleTextOcr?: string[] | null;
  visible_text_ocr?: string[] | null;
  brandVisibilityScore?: number | null;
  brand_visibility_score?: number | null;
  visualSummary?: string | null;
  visual_summary?: string | null;
  /** Gelombang 11: kategori produk untuk kemasan khas kategori. */
  kategoriProduk?: string | null;
  kategori_produk?: string | null;
  productCategory?: string | null;
  /** Event visual per adegan; satu event pengenalan cukup mencadangkan sumber. */
  visualEvents?: MetadataKeadaanProduk[] | null;
  visual_events?: MetadataKeadaanProduk[] | null;
  /** Metadata keadaan mentah (bentuk MetadataKeadaanProduk apa adanya). */
  metadataKeadaan?: MetadataKeadaanProduk | null;
  /** Penanda eksplisit pemanggil: sumber ini shot perkenalan. */
  isProductIntroShot?: boolean | null;
}

export interface AllocatorScript {
  id: string;
  semanticText?: string;
  targetDurationSec?: number;
  /** Merek yang disebut skrip; shot bermerek beda tidak dicadangkan. */
  merekDisebut?: string | null;
  /** Gelombang 11: kategori/brief/panduan untuk kemasan khas kategori. */
  kategoriProduk?: string | null;
  brief?: string | null;
  panduanVisual?: string | null;
  /** Default true bila metadata keadaan tersedia; false = tanpa cadangan. */
  butuhPengenalanProduk?: boolean;
}

export type StatusPengenalanAlokasi =
  | 'ada'
  | 'belum_ada_shot'
  | 'tidak_diketahui';

export interface FootageAllocationPlan {
  scriptId: string;
  kind: 'single' | 'pair';
  sourceIds: string[];
  singleIds: string[];
  nearIds: string[];
  farIds: string[];
  sourceGroupIds: string[];
  score: number;
  /** Sumber beradegan perkenalan yang dicadangkan untuk video ini. */
  introSourceIds?: string[];
  /** True bila video ini kebagian shot perkenalan. */
  hasProductIntroShot?: boolean;
  /**
   * 'ada' | 'belum_ada_shot' (metadata ada tetapi tidak kebagian) |
   * 'tidak_diketahui' (tidak ada metadata keadaan sama sekali).
   */
  productIntroStatus?: StatusPengenalanAlokasi;
}

export interface FootageAllocationResult {
  plans: FootageAllocationPlan[];
  shortage: {
    scriptIds: string[];
    neededUnits: number;
    availableUnits: number;
    message: string;
  } | null;
  leftoverSourceIds: string[];
  orphanSourceIds: string[];
  warnings: string[];
}

const DEFAULT_GROUP_ID = 'default';

/** Unit alokasi internal: satu sumber single, atau satu pasangan near + far. */
interface AllocationUnit {
  kind: 'single' | 'pair';
  sources: AllocatorSource[];
  singleIds: string[];
  nearIds: string[];
  farIds: string[];
  groupId: string;
  durationSec: number;
  /** Kunci tie-break stabil: nama file (near lebih dulu untuk pasangan). */
  sortName: string;
  /** Kunci tie-break stabil berikutnya: id sumber. */
  sortId: string;
  /** Ada metadata keadaan pada salah satu sumber unit ini. */
  punyaMetadataKeadaan: boolean;
}

function compareText(a: string, b: string): number {
  // Perbandingan code-unit sederhana agar tidak bergantung locale mesin.
  return a < b ? -1 : a > b ? 1 : 0;
}

function groupIdOf(source: AllocatorSource): string {
  const groupId = String(source.sourceGroupId || '').trim();
  return groupId || DEFAULT_GROUP_ID;
}

function durationOf(source: AllocatorSource): number {
  const duration = Number(source.durationSec);
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function sortNameOf(source: AllocatorSource): string {
  return String(source.filename || source.id || '').trim().toLowerCase();
}

function compareSources(a: AllocatorSource, b: AllocatorSource): number {
  return compareText(sortNameOf(a), sortNameOf(b)) || compareText(a.id, b.id);
}

function roleFromLabel(raw: string | undefined): DistanceRole | null {
  const label = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (!label) return null;
  if (label === 'detail' || label === 'near' || label === 'closeup' || label === 'close' || label === 'dekat') {
    return 'near';
  }
  if (label === 'demo' || label === 'far' || label === 'wide' || label === 'jauh') {
    return 'far';
  }
  if (
    label === 'umum' ||
    label === 'hybrid' ||
    label === 'single' ||
    label === 'general' ||
    label === 'utama'
  ) {
    return 'single';
  }
  return null;
}

/**
 * Menentukan peran jarak sumber. distanceRole eksplisit selalu menang;
 * selain itu mediaRole (lebih spesifik) lalu bucket: detail -> near,
 * demo -> far, umum/hybrid -> single. Nilai tak dikenal dianggap single.
 */
export function inferDistanceRole(source: AllocatorSource): DistanceRole {
  if (source.distanceRole === 'single' || source.distanceRole === 'near' || source.distanceRole === 'far') {
    return source.distanceRole;
  }
  return roleFromLabel(source.mediaRole) ?? roleFromLabel(source.bucket) ?? 'single';
}

function tokenize(raw: string | undefined): Set<string> {
  const normalized = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!normalized) return new Set();
  return new Set(normalized.split(/\s+/).filter(Boolean));
}

function filenameTokens(filename: string | undefined): Set<string> {
  // Buang folder dan ekstensi agar token seperti "mp4" tidak ikut dinilai.
  const base = String(filename || '').split(/[\\/]/).pop() || '';
  const stem = base.replace(/\.[a-z0-9]+$/i, '');
  return tokenize(stem);
}

function countOverlap(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const token of a) {
    if (b.has(token)) count += 1;
  }
  return count;
}

function roundScore(score: number): number {
  return Math.round(score * 10000) / 10000;
}

/**
 * Skor kecocokan skrip-sumber yang deterministik: tumpang tindih token
 * semanticText (bobot 10/token) dan nama file (bobot 6/token), ditambah
 * bonus kecukupan durasi maksimal 4 (proporsional terhadap target, sehingga
 * tidak pernah mengalahkan satu token semantik pun).
 */
export function scoreScriptSource(script: AllocatorScript, source: AllocatorSource): number {
  const scriptTokens = tokenize(script.semanticText);
  const semanticOverlap = countOverlap(scriptTokens, tokenize(source.semanticText));
  const filenameOverlap = countOverlap(scriptTokens, filenameTokens(source.filename));

  let durationBonus = 0;
  const target = Number(script.targetDurationSec);
  const duration = durationOf(source);
  if (Number.isFinite(target) && target > 0 && duration > 0) {
    durationBonus = 4 * Math.min(1, duration / target);
  }

  return roundScore(semanticOverlap * 10 + filenameOverlap * 6 + durationBonus);
}

/** Metadata keadaan satu sumber sebagai daftar kandidat meta (event + klip). */
function metaKeadaanSumber(source: AllocatorSource): MetadataKeadaanProduk[] {
  const metas: MetadataKeadaanProduk[] = [];
  const events = source.visualEvents || source.visual_events;
  if (Array.isArray(events)) {
    for (const ev of events) {
      if (ev && typeof ev === 'object') metas.push(ev);
    }
  }
  if (source.metadataKeadaan && typeof source.metadataKeadaan === 'object') {
    metas.push(source.metadataKeadaan);
  }
  const metaKlip: MetadataKeadaanProduk = {
    keadaan_produk: source.keadaan_produk ?? source.keadaanProduk ?? source.productState,
    unboxing_stage: source.unboxing_stage ?? source.unboxingStage,
    is_unboxing_reveal: source.is_unboxing_reveal ?? source.isUnboxingReveal,
    is_packaging_hero: source.is_packaging_hero ?? source.isPackagingHero,
    is_product_in_use: source.is_product_in_use ?? source.isProductInUse,
    content_category: source.content_category ?? source.contentCategory,
    visible_text_ocr: source.visible_text_ocr ?? source.visibleTextOcr,
    brand_visibility_score:
      source.brand_visibility_score ?? source.brandVisibilityScore,
    visual_summary: source.visual_summary ?? source.visualSummary,
    kategori_produk:
      source.kategori_produk ?? source.kategoriProduk ?? source.productCategory,
  };
  if (Object.values(metaKlip).some((v) => v != null && v !== '')) {
    metas.push(metaKlip);
  }
  // Gelombang 11: sumber hybrid/detail yang hanya dideskripsikan
  // semanticText ("kemasan plastik celana terlipat label merek")
  // tetap bisa dikenali shot pengenalannya.
  if (
    metas.length === 0 &&
    source.semanticText?.trim() &&
    /\b(unboxing|kemasan|terbungkus|tersegel|plastik|box|kotak|merek|label|segel|dikeluarkan|dibuka)\b/i.test(
      source.semanticText
    )
  ) {
    metas.push({ visual_summary: source.semanticText });
  }
  return metas;
}

function sumberPunyaMetadataKeadaan(source: AllocatorSource): boolean {
  return (
    source.isProductIntroShot != null || metaKeadaanSumber(source).length > 0
  );
}

/**
 * Nilai cadangan pengenalan satu sumber untuk satu skrip: 0 bila bukan
 * adegan perkenalan / merek terbaca beda; selain itu skor
 * nilaiPengenalanProduk terbaik dari event/klipnya (merek cocok
 * tertinggi). Penanda eksplisit isProductIntroShot bernilai setara
 * keadaan merek ditunjukkan.
 */
function nilaiIntroSumber(
  script: AllocatorScript,
  source: AllocatorSource
): number {
  if (script.butuhPengenalanProduk === false) return 0;
  if (source.isProductIntroShot === true) return 90;
  if (source.isProductIntroShot === false) return 0;
  let terbaik = 0;
  for (const meta of metaKeadaanSumber(source)) {
    const nilai = nilaiPengenalanProduk({
      meta,
      merekDisebut: script.merekDisebut || null,
      kategoriProduk: script.kategoriProduk || null,
      brief: script.brief || null,
      panduanVisual: script.panduanVisual || script.semanticText || null,
    });
    if (nilai.lolos) terbaik = Math.max(terbaik, nilai.skor);
  }
  return terbaik;
}

/**
 * Nilai intro terbaik lintas skrip untuk keputusan pemasangan:
 * shot yang bermerek cocok untuk salah satu skrip tidak boleh yatim
 * hanya karena kalah urutan nama file. Tanpa skrip, nilai generik.
 */
function nilaiIntroMaks(
  scripts: AllocatorScript[],
  source: AllocatorSource
): number {
  if (!scripts.length) return nilaiIntroSumber({ id: '' }, source);
  return Math.max(...scripts.map((script) => nilaiIntroSumber(script, source)));
}

/**
 * Nilai cadangan unit: single = nilai sumbernya. Pasangan = sisi
 * terbaik ditambah bonus sisi lain yang juga perkenalan, dengan bobot
 * peran: far mengeluarkan produk adalah pengenalan utama slot kedua,
 * near detail kemasan/merek menguatkannya (dan sebaliknya near
 * kemasan/merek tetap cadangan sah bila far bukan perkenalan).
 */
function nilaiIntroUnit(
  script: AllocatorScript,
  unit: AllocationUnit
): { nilai: number; introSourceIds: string[] } {
  if (unit.kind === 'single') {
    const nilai = nilaiIntroSumber(script, unit.sources[0]);
    return { nilai, introSourceIds: nilai > 0 ? [unit.sources[0].id] : [] };
  }
  const [near, far] = unit.sources;
  const nilaiNear = nilaiIntroSumber(script, near);
  const nilaiFar = nilaiIntroSumber(script, far);
  const introSourceIds = [
    ...(nilaiNear > 0 ? [near.id] : []),
    ...(nilaiFar > 0 ? [far.id] : []),
  ];
  if (introSourceIds.length === 0) return { nilai: 0, introSourceIds };
  const utama = Math.max(nilaiFar, nilaiNear * 0.92);
  const penguat = Math.min(nilaiFar, nilaiNear) * 0.25;
  return { nilai: utama + penguat, introSourceIds };
}

function makeUnit(kind: 'single' | 'pair', sources: AllocatorSource[]): AllocationUnit {
  return {
    kind,
    sources,
    singleIds: kind === 'single' ? sources.map((s) => s.id) : [],
    nearIds: kind === 'pair' ? [sources[0].id] : [],
    farIds: kind === 'pair' ? [sources[1].id] : [],
    groupId: groupIdOf(sources[0]),
    durationSec: sources.reduce((total, s) => total + durationOf(s), 0),
    sortName: sources.map(sortNameOf).join('\u0000'),
    sortId: sources.map((s) => s.id).join('\u0000'),
    punyaMetadataKeadaan: sources.some(sumberPunyaMetadataKeadaan),
  };
}

function compareUnits(a: AllocationUnit, b: AllocationUnit): number {
  return compareText(a.sortName, b.sortName) || compareText(a.sortId, b.sortId);
}

/**
 * Membentuk unit pasangan dari daftar near dan far yang sudah sekelompok
 * (pairId sama, atau sama-sama tanpa pairId dalam grup yang sama).
 *
 * Gelombang 11: subset yang dipasangkan dipilih mempertimbangkan
 * intro — surplus near/far beradegan unboxing/merek menggantikan
 * near/far non-intro yang menang urutan nama file, bukan jadi yatim.
 * Pasangan terpilih tetap disejajarkan urut nama file -> id.
 */
function pairUp(
  nearSources: AllocatorSource[],
  farSources: AllocatorSource[],
  units: AllocationUnit[],
  orphans: AllocatorSource[],
  introNilai: (source: AllocatorSource) => number
): void {
  const pairCount = Math.min(nearSources.length, farSources.length);
  const pilih = (sources: AllocatorSource[]): AllocatorSource[] =>
    [...sources]
      .sort(
        (a, b) => introNilai(b) - introNilai(a) || compareSources(a, b)
      )
      .slice(0, pairCount)
      .sort(compareSources);
  const near = pilih(nearSources);
  const far = pilih(farSources);
  const terpilih = new Set([...near, ...far]);
  for (let i = 0; i < pairCount; i += 1) {
    units.push(makeUnit('pair', [near[i], far[i]]));
  }
  orphans.push(
    ...nearSources.filter((source) => !terpilih.has(source)),
    ...farSources.filter((source) => !terpilih.has(source))
  );
}

function labelSumber(source: AllocatorSource): string {
  return source.filename ? `${source.id} (${source.filename})` : source.id;
}

function buildUnits(
  sources: AllocatorSource[],
  category: FootageCategory,
  scripts: AllocatorScript[] = []
): {
  units: AllocationUnit[];
  orphans: AllocatorSource[];
  orphanReasons: Map<string, string>;
  introNilaiById: Map<string, number>;
} {
  const introCache = new Map<string, number>();
  const introNilai = (source: AllocatorSource): number => {
    let hit = introCache.get(source.id);
    if (hit == null) {
      hit = nilaiIntroMaks(scripts, source);
      introCache.set(source.id, hit);
    }
    return hit;
  };
  if (category === 'single_source') {
    // Di kategori ini sumber apa pun diperlakukan sebagai single.
    return {
      units: sources.map((source) => makeUnit('single', [source])),
      orphans: [],
      orphanReasons: new Map(),
      introNilaiById: introCache,
    };
  }

  const units: AllocationUnit[] = [];
  let orphans: AllocatorSource[] = [];
  const orphanReasons = new Map<string, string>();

  // Pasangan bernama: hanya near/far dengan pairId sama DAN grup sama.
  // Pasangan tanpa pairId: hanya dipasangkan sesama tanpa pairId se-grup.
  const named = new Map<string, { near: AllocatorSource[]; far: AllocatorSource[] }>();
  const unnamed = new Map<string, { near: AllocatorSource[]; far: AllocatorSource[] }>();

  for (const source of sources) {
    const role = inferDistanceRole(source);
    if (role === 'single') {
      // Sumber single/hybrid awalnya yatim; yang berintro diselamatkan
      // di bawah bila bisa dipasangkan se-grup.
      orphans.push(source);
      continue;
    }
    const pairId = String(source.pairId || '').trim();
    const buckets = pairId ? named : unnamed;
    const key = pairId ? `${groupIdOf(source)}\u0000${pairId}` : groupIdOf(source);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { near: [], far: [] };
      buckets.set(key, bucket);
    }
    bucket[role].push(source);
  }

  for (const bucket of named.values()) {
    pairUp(bucket.near, bucket.far, units, orphans, introNilai);
  }
  for (const bucket of unnamed.values()) {
    pairUp(bucket.near, bucket.far, units, orphans, introNilai);
  }

  // Gelombang 11: hybrid/umum beradegan unboxing/merek tidak boleh
  // yatim diam-diam di mode pasangan. Ia dipasangkan dengan surplus
  // far/near se-grup (sebagai near detail kemasan lebih dulu), atau
  // menggantikan sisi non-intro pasangan se-grup; sisi yang tergeser
  // menjadi yatim terflag. Tanpa jalan itu, yatimnya eksplisit.
  const hybridIntro = orphans
    .filter(
      (source) =>
        inferDistanceRole(source) === 'single' && introNilai(source) > 0
    )
    .sort((a, b) => introNilai(b) - introNilai(a) || compareSources(a, b));
  for (const hybrid of hybridIntro) {
    if (!orphans.includes(hybrid)) continue;
    const groupId = groupIdOf(hybrid);
    const pairIdHybrid = String(hybrid.pairId || '').trim();
    const cocokPairId = (source: AllocatorSource): boolean => {
      const pairId = String(source.pairId || '').trim();
      return !pairIdHybrid || !pairId || pairId === pairIdHybrid;
    };

    const pasanganYatim = orphans
      .filter(
        (source) =>
          source !== hybrid &&
          inferDistanceRole(source) !== 'single' &&
          groupIdOf(source) === groupId &&
          cocokPairId(source)
      )
      .sort((a, b) => {
        const peran = (s: AllocatorSource) =>
          inferDistanceRole(s) === 'far' ? 0 : 1;
        const pairIdPersis = (s: AllocatorSource) =>
          pairIdHybrid && String(s.pairId || '').trim() === pairIdHybrid
            ? 0
            : 1;
        return (
          peran(a) - peran(b) ||
          pairIdPersis(a) - pairIdPersis(b) ||
          introNilai(b) - introNilai(a) ||
          compareSources(a, b)
        );
      })[0];
    if (pasanganYatim) {
      const sourcesPasangan =
        inferDistanceRole(pasanganYatim) === 'far'
          ? [hybrid, pasanganYatim]
          : [pasanganYatim, hybrid];
      units.push(makeUnit('pair', sourcesPasangan));
      orphans = orphans.filter(
        (source) => source !== hybrid && source !== pasanganYatim
      );
      continue;
    }

    // Gantikan sisi non-intro: near lebih dulu (hybrid sebagai detail
    // kemasan/merek), utamakan pasangan yang belum punya intro sama
    // sekali agar cadangan menyebar, bukan menumpuk.
    const tingkatGanti: Array<(unit: AllocationUnit) => number> = [
      (unit) =>
        introNilai(unit.sources[0]) === 0 && introNilai(unit.sources[1]) === 0
          ? 0
          : -1,
      (unit) => (introNilai(unit.sources[0]) === 0 ? 0 : -1),
      (unit) =>
        introNilai(unit.sources[1]) === 0 && introNilai(unit.sources[0]) === 0
          ? 1
          : -1,
      (unit) => (introNilai(unit.sources[1]) === 0 ? 1 : -1),
    ];
    let terganti = false;
    for (const tingkat of tingkatGanti) {
      const kandidat = units
        .map((unit, index) => ({ unit, index, sisi: tingkat(unit) }))
        .filter(
          ({ unit, sisi }) =>
            sisi >= 0 &&
            unit.groupId === groupId &&
            unit.sources.every(cocokPairId)
        )
        .sort(
          (a, b) =>
            compareUnits(a.unit, b.unit) || a.index - b.index
        )[0];
      if (!kandidat) continue;
      const displaced = kandidat.unit.sources[kandidat.sisi];
      const sourcesBaru = [...kandidat.unit.sources];
      sourcesBaru[kandidat.sisi] = hybrid;
      units[kandidat.index] = makeUnit('pair', sourcesBaru);
      orphans = orphans.filter((source) => source !== hybrid);
      orphans.push(displaced);
      orphanReasons.set(
        displaced.id,
        `Footage ${inferDistanceRole(displaced)} ${labelSumber(displaced)} ` +
          `digantikan footage hybrid beradegan unboxing/merek ${labelSumber(hybrid)} ` +
          `agar shot pengenalan tidak yatim, sehingga tidak dialokasikan.`
      );
      terganti = true;
      break;
    }
    if (!terganti) {
      orphanReasons.set(
        hybrid.id,
        `Footage hybrid ${labelSumber(hybrid)} beradegan unboxing/merek ` +
          `tetapi tidak ada pasangan near/far se-grup yang bisa dipasangkan ` +
          `atau digantikan, sehingga shot pengenalan tidak dialokasikan. ` +
          `Tambah footage demo/detail se-grup atau pakai kategori single_source.`
      );
    }
  }

  return { units, orphans, orphanReasons, introNilaiById: introCache };
}

function orphanWarning(source: AllocatorSource, introNilai = 0): string {
  const role = inferDistanceRole(source);
  const label = labelSumber(source);
  if (introNilai > 0) {
    const pasangan =
      role === 'single' ? 'near/far' : role === 'near' ? 'far' : 'near';
    return (
      `Footage ${role} ${label} beradegan unboxing/merek tetapi tidak ` +
      `memiliki pasangan ${pasangan} yang utuh se-grup sehingga shot ` +
      `pengenalan tidak dialokasikan.`
    );
  }
  if (role === 'single') {
    return `Footage ${label} berperan single sehingga tidak bisa membentuk pasangan near/far dan tidak dialokasikan.`;
  }
  const pasangan = role === 'near' ? 'far' : 'near';
  return `Footage ${role} ${label} tidak memiliki pasangan ${pasangan} yang utuh sehingga tidak dialokasikan.`;
}

export function allocateFootage(input: {
  scripts: AllocatorScript[];
  sources: AllocatorSource[];
  category: FootageCategory;
}): FootageAllocationResult {
  const scripts = input.scripts || [];
  const category = input.category;

  // Duplikat id sumber: kemunculan pertama menang, sisanya diabaikan.
  const seenIds = new Set<string>();
  const duplicateIds: string[] = [];
  const uniqueSources: AllocatorSource[] = [];
  const warnings: string[] = [];
  for (const source of input.sources || []) {
    const id = String(source?.id || '').trim();
    if (!id) {
      warnings.push('Sumber footage tanpa id diabaikan.');
      continue;
    }
    if (seenIds.has(id)) {
      duplicateIds.push(id);
      continue;
    }
    seenIds.add(id);
    uniqueSources.push(source);
  }
  duplicateIds.sort(compareText);
  for (const id of duplicateIds) {
    warnings.push(`Sumber footage duplikat diabaikan: ${id}.`);
  }

  const { units, orphans, orphanReasons, introNilaiById } = buildUnits(
    uniqueSources,
    category,
    scripts
  );
  const sortedOrphans = [...orphans].sort(compareSources);
  for (const orphan of sortedOrphans) {
    warnings.push(
      orphanReasons.get(orphan.id) ??
        orphanWarning(orphan, introNilaiById.get(orphan.id) ?? 0)
    );
  }
  const orphanSourceIds = sortedOrphans.map((s) => s.id);

  if (scripts.length === 0) {
    const leftover = [...units].sort(compareUnits).flatMap((unit) => unit.sources.map((s) => s.id));
    return { plans: [], shortage: null, leftoverSourceIds: leftover, orphanSourceIds, warnings };
  }

  // Bila unit kurang, skrip awal (urutan input) yang mendapat jatah minimum.
  const eligibleCount = Math.min(scripts.length, units.length);
  const eligibleScripts = scripts.slice(0, eligibleCount);
  const shortageScripts = scripts.slice(eligibleCount);

  const unitScore = (script: AllocatorScript, unit: AllocationUnit): number =>
    unit.sources.reduce((total, source) => total + scoreScriptSource(script, source), 0);

  // Cadangan perkenalan hanya aktif bila ada metadata keadaan; tanpa
  // itu alokasi persis perilaku lama.
  const metadataKeadaanAda =
    units.some((unit) => unit.punyaMetadataKeadaan) ||
    orphans.some(sumberPunyaMetadataKeadaan);
  const introNilaiCache = new Map<string, { nilai: number; introSourceIds: string[] }>();
  const introUnit = (scriptIndex: number, unit: AllocationUnit) => {
    const key = `${scriptIndex}\u0000${unit.sortId}`;
    let hit = introNilaiCache.get(key);
    if (!hit) {
      hit = metadataKeadaanAda
        ? nilaiIntroUnit(eligibleScripts[scriptIndex], unit)
        : { nilai: 0, introSourceIds: [] };
      introNilaiCache.set(key, hit);
    }
    return hit;
  };

  // Jatah minimum: greedy global atas semua pasangan (skrip, unit).
  // Unit perkenalan adalah tier di atas skor semantik: selama unit
  // perkenalan cukup untuk semua skrip, tiap skrip kebagian satu
  // sebagai unit minimumnya (tidak habis di video lain); di dalam
  // tier, nilai pengenalan (merek cocok tertinggi) lalu skor semantik.
  interface Candidate {
    scriptIndex: number;
    unit: AllocationUnit;
    score: number;
    introNilai: number;
  }
  const candidates: Candidate[] = [];
  eligibleScripts.forEach((script, scriptIndex) => {
    for (const unit of units) {
      candidates.push({
        scriptIndex,
        unit,
        score: unitScore(script, unit),
        introNilai: introUnit(scriptIndex, unit).nilai,
      });
    }
  });
  candidates.sort(
    (a, b) =>
      Number(b.introNilai > 0) - Number(a.introNilai > 0) ||
      b.introNilai - a.introNilai ||
      b.score - a.score ||
      compareUnits(a.unit, b.unit) ||
      compareText(eligibleScripts[a.scriptIndex].id, eligibleScripts[b.scriptIndex].id) ||
      a.scriptIndex - b.scriptIndex
  );

  const assignedUnits: AllocationUnit[][] = eligibleScripts.map(() => []);
  const assignedScores: number[] = eligibleScripts.map(() => 0);
  const assignedIntroIds: string[][] = eligibleScripts.map(() => []);
  const usedUnits = new Set<AllocationUnit>();
  const catatUnit = (scriptIndex: number, unit: AllocationUnit, score: number) => {
    assignedUnits[scriptIndex].push(unit);
    assignedScores[scriptIndex] += score;
    assignedIntroIds[scriptIndex].push(...introUnit(scriptIndex, unit).introSourceIds);
    usedUnits.add(unit);
  };

  for (const candidate of candidates) {
    if (assignedUnits[candidate.scriptIndex].length > 0) continue;
    if (usedUnits.has(candidate.unit)) continue;
    catatUnit(candidate.scriptIndex, candidate.unit, candidate.score);
  }

  // Surplus: round-robin ke skrip berunit terkecil lalu berdurasi total
  // terkecil. Batas per skrip ceil(unit/skrip) menjaga selisih <= 1;
  // surplus hanya dari grup yang sama dengan unit pertama skrip itu.
  if (eligibleCount > 0 && units.length > eligibleCount) {
    const capPerScript = Math.ceil(units.length / eligibleCount);
    for (;;) {
      let bestScriptIndex = -1;
      let bestUnit: AllocationUnit | null = null;
      let bestUnitScore = 0;

      const scriptOrder = eligibleScripts
        .map((script, index) => ({
          index,
          id: script.id,
          count: assignedUnits[index].length,
          duration: assignedUnits[index].reduce((total, unit) => total + unit.durationSec, 0),
        }))
        .filter((entry) => entry.count > 0 && entry.count < capPerScript)
        .sort(
          (a, b) =>
            a.count - b.count || a.duration - b.duration || compareText(a.id, b.id) || a.index - b.index
        );

      for (const entry of scriptOrder) {
        const groupId = assignedUnits[entry.index][0].groupId;
        const script = eligibleScripts[entry.index];
        let chosen: AllocationUnit | null = null;
        let chosenScore = 0;
        let chosenSemantik = 0;
        // Anti-timbun cadangan: skrip yang belum kebagian perkenalan
        // didahulukan menerima unit perkenalan surplus; skrip yang
        // sudah punya tidak mengambil unit perkenalan lain selama ada
        // skrip lain yang belum kebagian (mis. terkunci grup minimum).
        const adaSkripTanpaIntro = eligibleScripts.some(
          (s, idx) =>
            s.butuhPengenalanProduk !== false &&
            assignedIntroIds[idx].length === 0
        );
        for (const unit of units) {
          if (usedUnits.has(unit) || unit.groupId !== groupId) continue;
          const semantik = unitScore(script, unit);
          const introNilai = introUnit(entry.index, unit).nilai;
          let score = semantik;
          if (introNilai > 0 && assignedIntroIds[entry.index].length === 0) {
            score += 100000 + introNilai * 100;
          } else if (
            introNilai > 0 &&
            assignedIntroIds[entry.index].length > 0 &&
            adaSkripTanpaIntro
          ) {
            score -= 100000;
          }
          if (
            !chosen ||
            score > chosenScore ||
            (score === chosenScore && compareUnits(unit, chosen) < 0)
          ) {
            chosen = unit;
            chosenScore = score;
            chosenSemantik = semantik;
          }
        }
        if (chosen) {
          bestScriptIndex = entry.index;
          bestUnit = chosen;
          bestUnitScore = chosenSemantik;
          break;
        }
      }

      if (!bestUnit || bestScriptIndex < 0) break;
      catatUnit(bestScriptIndex, bestUnit, bestUnitScore);
    }
  }

  const plans: FootageAllocationPlan[] = eligibleScripts.map((script, index) => {
    const scriptUnits = assignedUnits[index];
    return {
      scriptId: script.id,
      kind: category === 'paired_near_far' ? 'pair' : 'single',
      sourceIds: scriptUnits.flatMap((unit) => unit.sources.map((s) => s.id)),
      singleIds: scriptUnits.flatMap((unit) => unit.singleIds),
      nearIds: scriptUnits.flatMap((unit) => unit.nearIds),
      farIds: scriptUnits.flatMap((unit) => unit.farIds),
      sourceGroupIds: [...new Set(scriptUnits.map((unit) => unit.groupId))],
      score: roundScore(assignedScores[index]),
      introSourceIds: [...new Set(assignedIntroIds[index])],
      hasProductIntroShot: assignedIntroIds[index].length > 0,
      productIntroStatus: !metadataKeadaanAda
        ? 'tidak_diketahui'
        : assignedIntroIds[index].length > 0
          ? 'ada'
          : 'belum_ada_shot',
    };
  });

  // Belum ada shot perkenalan harus eksplisit, bukan lolos diam-diam.
  if (metadataKeadaanAda) {
    eligibleScripts.forEach((script, index) => {
      if (
        script.butuhPengenalanProduk !== false &&
        assignedIntroIds[index].length === 0
      ) {
        warnings.push(
          `Skrip ${script.id} belum ada shot unboxing/merek untuk slot pengenalan produk. ` +
            saranShotPengenalanProduk(script.merekDisebut)
        );
      }
    });
  }

  const leftoverSourceIds = units
    .filter((unit) => !usedUnits.has(unit))
    .sort(compareUnits)
    .flatMap((unit) => unit.sources.map((s) => s.id));

  let shortage: FootageAllocationResult['shortage'] = null;
  if (shortageScripts.length > 0) {
    const missing = scripts.length - units.length;
    const unitLabel = category === 'paired_near_far' ? 'pasangan footage' : 'footage';
    shortage = {
      scriptIds: shortageScripts.map((script) => script.id),
      neededUnits: scripts.length,
      availableUnits: units.length,
      message:
        `Kurang ${missing} ${unitLabel} untuk ${scripts.length} skrip ` +
        `(tersedia ${units.length}). Tambah footage atau kurangi skrip; ` +
        `footage tidak dipakai ulang.`,
    };
  }

  return { plans, shortage, leftoverSourceIds, orphanSourceIds, warnings };
}
