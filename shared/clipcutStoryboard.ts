/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Storyboard per klausa (Gelombang 7): menerjemahkan data QC per klausa
 * yang sudah ada (judge Gelombang 6, verifier, coverage) menjadi baris
 * storyboard urut klausa yang mudah dibaca manusia: klausa ini maksudnya
 * apa, bukti visualnya ada / sebagian / belum ada, dan shot apa yang
 * perlu direkam bila buktinya belum ada.
 *
 * Modul murni tanpa dependensi: input menerima bentuk QC yang ada
 * (`CoverageQcKlausa` snake_case dari EditorialBrain) maupun alias
 * camelCase, semuanya opsional dan defensif terhadap data lama/rusak.
 * `maksud` adalah string opsional (mis. dari analisis maksud klausa);
 * modul ini tidak bergantung pada modul maksud mana pun.
 *
 * Storyboard bersifat informasi QC saja: tidak pernah memblokir render.
 *
 * Gelombang 8: baris slot pengenalan produk membawa keadaan produk
 * (terbungkus/dikeluarkan/baru dibuka/merek ditunjukkan/dipakai
 * model/detail/lainnya) dan status merek (cocok/beda/tidak
 * terbaca/belum ada shot). Merek beda, keadaan bukan pengenalan, atau
 * belum ada shot unboxing/merek = bukti belum ada + saran rekam
 * eksplisit, bukan lolos diam-diam.
 */

import {
  isKeadaanPengenalan,
  isSlotPengenalanProduk,
  saranShotPengenalanProduk,
  type KeadaanProduk,
} from './clipcutProductIntro.ts';

export type StatusMerekStoryboard =
  | 'cocok'
  | 'beda'
  | 'tidak_terbaca'
  | 'belum_ada_shot';

export const LABEL_KEADAAN_PRODUK: Record<string, string> = {
  terbungkus: 'Terbungkus',
  dikeluarkan: 'Dikeluarkan dari kemasan',
  baru_dibuka: 'Baru dibuka',
  merek_ditunjukkan: 'Merek ditunjukkan',
  dipakai_model: 'Sudah dipakai model',
  detail_bahan: 'Detail bahan',
  lainnya: 'Lainnya',
};

export const LABEL_STATUS_MEREK: Record<StatusMerekStoryboard, string> = {
  cocok: 'Merek cocok',
  beda: 'Merek beda',
  tidak_terbaca: 'Merek tidak terbaca',
  belum_ada_shot: 'Belum ada shot unboxing/merek',
};

export interface PengenalanProdukStoryboard {
  /** Gelombang 10: peran reveal slot ini. */
  peran?: string;
  rangkaianLengkap?: boolean;
  keadaan?: KeadaanProduk | string;
  keadaanLabel?: string;
  statusMerek: StatusMerekStoryboard;
  statusMerekLabel: string;
  merekDisebut?: string;
  /** Label ringkas siap tampil, mis. "Pengenalan: Terbungkus · Merek cocok". */
  label: string;
  saranShot?: string;
}

export type StatusBuktiKataKunciStoryboard =
  | 'terbukti'
  | 'pendukung'
  | 'belum_ada';

export const LABEL_STATUS_KATA_KUNCI: Record<
  StatusBuktiKataKunciStoryboard,
  string
> = {
  terbukti: 'terbukti',
  pendukung: 'baru pendukung',
  belum_ada: 'belum ada visualnya',
};

/** Kata kunci terucap satu klausa + status buktinya (Gelombang 13). */
export interface KataKunciStoryboard {
  id?: string;
  /** Kata/frasa yang diucapkan, mis. "jahitannya". */
  teks: string;
  label?: string;
  kekuatan: 'keras' | 'lunak';
  status: StatusBuktiKataKunciStoryboard;
  /** Label siap tampil, mis. "Kata kunci “jahitan” → terbukti". */
  labelSiap: string;
  saranShot?: string;
  jangkarDetik?: number;
}

export type StatusBuktiStoryboard =
  | 'ada'
  | 'sebagian'
  | 'belum_ada'
  | 'tidak_diketahui';

export const LABEL_STATUS_BUKTI: Record<StatusBuktiStoryboard, string> = {
  ada: 'Bukti ada',
  sebagian: 'Bukti sebagian',
  belum_ada: 'Belum ada bukti',
  tidak_diketahui: 'Belum dinilai',
};

/**
 * Satu klausa QC sebagai input storyboard. Semua field opsional; nama
 * snake_case mengikuti `CoverageQcKlausa`, alias camelCase untuk pemanggil
 * lain. Field yang tidak dikenal diabaikan.
 */
export interface KlausaQcStoryboardInput {
  /** Teks klausa voice over. */
  teks?: string | null;
  teks_klausa?: string | null;
  teksKlausa?: string | null;
  /** Indeks slot/klausa (0-based); urutan baris mengikuti nilai ini. */
  indeks?: number | null;
  slot?: number | null;
  slot_index?: number | null;
  slotIndex?: number | null;
  /** Skor judge per klausa: 0..1, atau persen 0..100 (data campuran). */
  skorJudge?: number | null;
  judge_skor?: number | null;
  judgeSkor?: number | null;
  /** Gerbang keras judge lolos/tidak. */
  judgeGatePass?: boolean | null;
  judge_gate_pass?: boolean | null;
  /** Status QC/verifier: lolos|cocok|peringatan|ragu|perlu_swap|perlu_footage|tidak_cocok|... */
  status?: string | null;
  verifier_status?: string | null;
  verifierStatus?: string | null;
  /** Alasan QC (teks bebas dan/atau daftar kegagalan judge). */
  alasan?: string | string[] | null;
  judge_failures?: string[] | null;
  judgeFailures?: string[] | null;
  verifier_alasan?: string | null;
  bagian_cocok?: string[] | null;
  bagianCocok?: string[] | null;
  bagian_hilang?: string[] | null;
  bagianHilang?: string[] | null;
  /** Maksud klausa (string bebas, mis. "membuktikan jahitan kuat"). */
  maksud?: string | null;
  maksudKlausa?: string | null;
  maksud_klausa?: string | null;
  intent?: string | null;
  clauseIntent?: string | null;
  clause_intent?: string | null;
  /** Bukti visual klausa ini diketahui ada/tidak. */
  buktiAda?: boolean | null;
  bukti_ada?: boolean | null;
  /** Saran shot yang sudah ada (dari QC/gap); dipertahankan apa adanya. */
  saranShot?: string | null;
  saran_shot?: string | null;
  shot_disarankan?: string | null;
  suggestedShot?: string | null;
  suggested_shot_to_record?: string | null;
  /** Identitas adegan/klip terpilih untuk label storyboard. */
  adeganLabel?: string | null;
  klip_terpilih?: string | null;
  klipTerpilih?: string | null;
  scene_id?: string | null;
  thumbnail?: string | null;
  thumbnailUrl?: string | null;
  /** Skor keselarasan terpilih 0..1 / persen, bila judge tidak ada. */
  alignment?: number | null;
  /** Semua kandidat klausa ini terlarang/tidak layak pakai. */
  semuaKandidatTerlarang?: boolean | null;
  kandidatTerlarang?: boolean | null;
  /** Brief visual klausa (konteks tambahan, bukan maksud). */
  brief?: string | null;
  /** Konteks slot untuk deteksi pengenalan produk (Gelombang 8). */
  pillar?: string | null;
  affiliate_pillar?: string | null;
  anchorType?: string | null;
  anchor_type?: string | null;
  panduanVisual?: string | null;
  visualDirection?: string | null;
  visual_direction?: string | null;
  arahan_visual?: string | null;
  /** Gelombang 11: subtype reveal_curiosity tidak diveto panduan. */
  segmen_subtype?: string | null;
  segment_subtype?: string | null;
  subtype?: string | null;
  segmen_nama?: string | null;
  segment_name?: string | null;
  /** Metadata pengenalan produk slot terpilih (planner lokal/server). */
  slotPengenalan?: boolean | null;
  slot_pengenalan?: boolean | null;
  slot_pengenalan_produk?: boolean | null;
  pengenalan_lolos?: boolean | null;
  keadaanProduk?: string | null;
  keadaan_produk?: string | null;
  statusMerek?: string | null;
  status_merek?: string | null;
  merek_status?: string | null;
  merekDisebut?: string | null;
  merek_disebut?: string | null;
  belumAdaShotPengenalan?: boolean | null;
  belum_ada_shot_pengenalan?: boolean | null;
  pengenalan_peran?: string | null;
  pengenalanPeran?: string | null;
  rangkaian_lengkap?: boolean | null;
  rangkaianLengkap?: boolean | null;
  ada_full_bermerek?: boolean | null;
  adaFullBermerek?: boolean | null;
  adegan_berulang_dengan?: number[] | null;
  pengenalanProduk?: {
    slot_pengenalan?: boolean | null;
    slotPengenalan?: boolean | null;
    lolos?: boolean | null;
    keadaan?: string | null;
    keadaan_produk?: string | null;
    status_merek?: string | null;
    statusMerek?: string | null;
    merek_disebut?: string | null;
    merekDisebut?: string | null;
    saran_shot?: string | null;
    saranShot?: string | null;
  } | null;
  pengenalan_produk?: KlausaQcStoryboardInput['pengenalanProduk'];
  /** Gelombang 13: kata kunci terucap (slot lokal/server/QC, opsional). */
  kata_kunci?: unknown;
  kataKunci?: unknown;
  kata_kunci_utama?: unknown;
  kataKunciUtama?: unknown;
  kata_kunci_status?: string | null;
  kataKunciStatus?: string | null;
  status_bukti_kata_kunci?: string | null;
  kata_kunci_flag?: string | null;
  kata_kunci_saran_shot?: string | null;
  kataKunciSaranShot?: string | null;
  kata_kunci_jangkar_detik?: number | null;
  /** Bentuk datar QC bersama: id/teks/kekuatan/saran kata kunci. */
  kata_kunci_label?: string | null;
  kata_kunci_kekuatan?: string | null;
  kata_kunci_saran?: string | null;
}

export interface BarisStoryboard {
  /** Indeks klausa/slot 0-based (urutan tampil = urutan klausa). */
  indeks: number;
  teks: string;
  maksud?: string;
  statusBukti: StatusBuktiStoryboard;
  /** Skor judge ternormalisasi persen 0..100, bila ada. */
  skorJudge?: number;
  adeganLabel?: string;
  thumbnail?: string;
  /** Saran shot; selalu terisi bila statusBukti 'belum_ada'. */
  saranShot?: string;
  /** True bila baris perlu perhatian (bukti belum penuh/belum dinilai). */
  perluPerhatian: boolean;
  /** Keadaan + status merek, hanya untuk slot pengenalan produk. */
  pengenalanProduk?: PengenalanProdukStoryboard;
  /** Kata kunci terucap klausa ini + status buktinya (Gelombang 13). */
  kataKunci?: KataKunciStoryboard;
}

export interface RingkasanStoryboard {
  total: number;
  ada: number;
  sebagian: number;
  belumAda: number;
  tidakDiketahui: number;
  /** Semua klausa punya bukti penuh (dan minimal satu klausa). */
  siapRender: boolean;
  /** Slot pengenalan bermasalah (beda/belum ada shot/bukan pengenalan). */
  pengenalanBermasalah?: number;
  /** Kata kunci keras yang belum ada visualnya (Gelombang 13). */
  kataKunciBelumAda?: number;
  /** Satu baris peringatan kata kunci keras belum terbukti, bila ada. */
  kataKunciPeringatan?: string;
  /** Gelombang 10: status segmen reveal sebagai kesatuan. */
  segmenReveal?: {
    utamaIndeks: number | null;
    lanjutanIndeks: number[];
    status: 'lolos' | 'gagal' | 'tidak_ada';
    pesan: string;
  };
}

export interface Storyboard {
  baris: BarisStoryboard[];
  ringkasan: RingkasanStoryboard;
}

/** Ambang skor judge/alignment (persen) untuk status bukti. */
export const AMBANG_BUKTI_ADA = 70;
export const AMBANG_BUKTI_SEBAGIAN = 45;

function teksBersih(...values: Array<string | null | undefined>): string | null {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

function daftarTeks(...values: Array<string[] | string | null | undefined>): string[] {
  const out: string[] = [];
  for (const v of values) {
    if (Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === 'string' && item.trim()) out.push(item.trim());
      }
    } else if (typeof v === 'string' && v.trim()) {
      out.push(v.trim());
    }
  }
  return out;
}

/** Normalisasi skor 0..1 / persen menjadi persen 0..100, atau null. */
function persenDariSkor(raw: number | null | undefined): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  if (raw < 0) return 0;
  return Math.round(Math.max(0, Math.min(100, raw <= 1 ? raw * 100 : raw)));
}

const POLA_MAKSUD_BUKTI =
  /bukti|membuktikan|menunjukkan|memperlihatkan|menampilkan|demonstr|macro_proof|proof|detail|close[-_ ]?up/i;
const POLA_TEKS_BUKTI =
  /membuktikan|buktinya|terbukti|lihat sendiri|menunjukkan|memperlihatkan|tuh kan|kelihatan kan/i;

/** Klausa yang menjanjikan pembuktian visual ke penonton. */
export function klausaMenjanjikanBukti(
  maksud: string | null | undefined,
  teks: string | null | undefined
): boolean {
  return POLA_MAKSUD_BUKTI.test(maksud || '') || POLA_TEKS_BUKTI.test(teks || '');
}

const POLA_KANDIDAT_TERLARANG = /kosong|buram|transisi|terlarang|ekor penutup|exit_winddown|empty_transition/i;
// "tidak ada frame kosong" / "bukan transisi" adalah kabar baik, bukan
// kandidat terlarang: negasi tepat sebelum kata kunci membatalkannya.
const POLA_NEGASI_TERLARANG =
  /(tidak ada|bukan|tanpa|bebas dari|nggak ada|gak ada)\s+(\S+\s+){0,2}?(kosong|buram|transisi|terlarang)/i;

function alasanMenyebutKandidatTerlarang(alasan: string[]): boolean {
  return alasan.some(
    (a) => POLA_KANDIDAT_TERLARANG.test(a) && !POLA_NEGASI_TERLARANG.test(a)
  );
}

function potongTeks(teks: string, maks = 80): string {
  const bersih = teks.replace(/\s+/g, ' ').trim();
  return bersih.length <= maks ? bersih : `${bersih.slice(0, maks - 1).trimEnd()}…`;
}

/**
 * Saran shot generik tetapi spesifik klausa: template mengikuti maksud,
 * dan selalu menyebut isi klausa agar bisa langsung direkam.
 */
export function saranShotUntukKlausa(
  maksud: string | null | undefined,
  teks: string | null | undefined
): string {
  const m = (maksud || '').toLowerCase();
  const kutipan = teks && teks.trim() ? ` untuk klausa “${potongTeks(teks)}”` : '';
  if (/unboxing|solusi|reveal|merek|brand|nametag/.test(m)) {
    return `Rekam unboxing/reveal atau pemakaian pertama produk dengan merek/nametag terbaca jelas${kutipan} (≥2,5 detik, terang, tanpa frame kosong).`;
  }
  if (/hook|masalah|pain|scroll/.test(m)) {
    return `Rekam pembuka penghenti scroll: masalah nyata atau gerakan kontras yang langsung terlihat${kutipan} (2–3 detik, model/produk langsung beraksi).`;
  }
  if (/cta|payoff|penutup|keadaan terbaik|hasil akhir|mengajak|ajakan/.test(m)) {
    return `Rekam produk dalam keadaan terbaik sedang dipakai/digunakan dengan nyaman, tampilan lengkap${kutipan} (bukan adegan masalah).`;
  }
  if (/membandingkan|perbandingan|sebelum.*sesudah|versus/.test(m)) {
    return `Rekam perbandingan yang terlihat jelas dalam satu rangkaian${kutipan}: keadaan sebelum lalu sesudah (atau dua varian berdampingan), sudut dan cahaya sama (≥2,5 detik).`;
  }
  if (/memperkenalkan|pengenalan|produk sebagai solusi/.test(m)) {
    return `Rekam reveal produk sebagai solusi dengan merek/nametag terbaca jelas${kutipan} (≥2,5 detik, terang, tanpa frame kosong).`;
  }
  if (klausaMenjanjikanBukti(maksud, teks)) {
    const fokus = maksud && maksud.trim() ? ` (${potongTeks(maksud, 60)})` : '';
    return `Rekam close-up jarak dekat yang benar-benar membuktikan klausa ini${fokus}${kutipan}: bagian produk yang disebut terlihat jelas sambil diuji/ditunjukkan aksinya (≥2,5 detik, cahaya cukup, tidak buram).`;
  }
  if (/demonstr|menunjukkan|memakai|menggunakan|cara/.test(m)) {
    return `Rekam model benar-benar melakukan aksi yang disebut narasi${kutipan}, produk terlihat jelas sepanjang aksi (≥2,5 detik).`;
  }
  const fokus = maksud && maksud.trim() ? ` sesuai maksud “${potongTeks(maksud, 60)}”` : '';
  return `Rekam shot yang memperlihatkan isi klausa ini${fokus}${kutipan}: produk/model beraksi jelas, bukan frame kosong/transisi (≥2,5 detik).`;
}

const STATUS_BELUM_ADA = new Set([
  'perlu_footage',
  'tidak_cocok',
  'gagal',
  'gagal_syarat',
  'belum_ada',
  'footage_kurang',
  'tidak_ada_bukti',
]);
const STATUS_SEBAGIAN = new Set([
  'peringatan',
  'ragu',
  'perlu_swap',
  'sebagian',
  'perlu_cek',
]);
const STATUS_ADA = new Set(['lolos', 'cocok', 'ada', 'kuat', 'cukup', 'siap']);
const STATUS_TIDAK_DIKETAHUI = new Set([
  'tidak_dinilai',
  'dilewati',
  'tidak_diketahui',
  '',
]);

function statusBuktiKlausa(params: {
  maksud: string | null;
  teks: string;
  buktiAda: boolean | null;
  judgeGatePass: boolean | null;
  skorJudgePersen: number | null;
  alignmentPersen: number | null;
  status: string;
  alasan: string[];
  bagianCocok: string[];
  bagianHilang: string[];
  semuaKandidatTerlarang: boolean;
}): StatusBuktiStoryboard {
  const {
    maksud,
    teks,
    buktiAda,
    judgeGatePass,
    skorJudgePersen,
    alignmentPersen,
    status,
    alasan,
    bagianCocok,
    bagianHilang,
    semuaKandidatTerlarang,
  } = params;

  // Semua kandidat terlarang (kosong/buram/transisi/terlarang): tidak ada
  // bukti yang bisa dipakai, apa pun skor lainnya.
  if (semuaKandidatTerlarang || alasanMenyebutKandidatTerlarang(alasan)) {
    return 'belum_ada';
  }
  if (buktiAda === false) return 'belum_ada';
  if (STATUS_BELUM_ADA.has(status)) return 'belum_ada';
  // Judge gagal gerbang keras: visual terpilih melanggar syarat klausa.
  if (judgeGatePass === false) return 'belum_ada';

  const menjanjikanBukti = klausaMenjanjikanBukti(maksud, teks);
  const adaPenilaian =
    buktiAda === true ||
    judgeGatePass === true ||
    skorJudgePersen != null ||
    alignmentPersen != null ||
    STATUS_ADA.has(status) ||
    STATUS_SEBAGIAN.has(status) ||
    bagianCocok.length > 0 ||
    bagianHilang.length > 0;
  // Klausa membuktikan/menunjukkan tanpa bukti tercatat sama sekali:
  // janji pembuktian ke penonton belum punya shot pembuktinya.
  if (menjanjikanBukti && !adaPenilaian) return 'belum_ada';

  if (skorJudgePersen != null) {
    if (skorJudgePersen < AMBANG_BUKTI_SEBAGIAN) return 'belum_ada';
    if (skorJudgePersen < AMBANG_BUKTI_ADA) return 'sebagian';
    // Skor tinggi tetapi ada bagian yang hilang: bukti belum penuh.
    return bagianHilang.length > 0 ? 'sebagian' : 'ada';
  }
  if (bagianHilang.length > 0) return 'sebagian';
  if (STATUS_SEBAGIAN.has(status)) return 'sebagian';
  if (buktiAda === true || judgeGatePass === true || STATUS_ADA.has(status)) {
    return 'ada';
  }
  if (bagianCocok.length > 0) return 'ada';
  if (alignmentPersen != null) {
    if (alignmentPersen < AMBANG_BUKTI_SEBAGIAN) return 'belum_ada';
    if (alignmentPersen < AMBANG_BUKTI_ADA) return 'sebagian';
    return 'ada';
  }
  if (STATUS_TIDAK_DIKETAHUI.has(status)) return 'tidak_diketahui';
  return 'tidak_diketahui';
}

function normalisasiStatusMerek(
  raw: string | null | undefined
): StatusMerekStoryboard | null {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (s === 'cocok' || s === 'beda' || s === 'tidak_terbaca') return s;
  if (
    s === 'belum_ada_shot' ||
    s === 'belum_ada' ||
    s === 'tidak_ada_shot' ||
    s === 'belum_ada_shot_unboxing_merek'
  ) {
    return 'belum_ada_shot';
  }
  return null;
}

/**
 * Baca metadata pengenalan produk satu klausa/slot. Null bila slot ini
 * bukan slot pengenalan. Status merek belum_ada_shot dan keadaan
 * bukan pengenalan adalah kegagalan eksplisit; merek tidak terbaca
 * pada keadaan pengenalan yang sah adalah bukti sebagian.
 */
function pengenalanDariKlausa(
  k: KlausaQcStoryboardInput,
  indeks: number,
  maksud: string | null,
  teks: string
): PengenalanProdukStoryboard | null {
  const nested = k.pengenalanProduk || k.pengenalan_produk || null;
  const eksplisit =
    k.slotPengenalan ?? k.slot_pengenalan ?? k.slot_pengenalan_produk ??
    nested?.slotPengenalan ?? nested?.slot_pengenalan;
  const keadaanRaw = teksBersih(
    k.keadaanProduk,
    k.keadaan_produk,
    nested?.keadaan,
    nested?.keadaan_produk
  );
  const statusRaw = normalisasiStatusMerek(
    teksBersih(k.statusMerek, k.status_merek, k.merek_status, nested?.statusMerek, nested?.status_merek)
  );
  const belumAda =
    k.belumAdaShotPengenalan === true ||
    k.belum_ada_shot_pengenalan === true ||
    statusRaw === 'belum_ada_shot';
  // Tanpa metadata keadaan/status sama sekali (rencana lama) tidak
  // ada status pengenalan yang bisa ditampilkan dengan jujur.
  const adaMetadata =
    eksplisit != null || belumAda || nested != null ||
    keadaanRaw != null || statusRaw != null;
  const adalahSlotPengenalan =
    adaMetadata &&
    eksplisit !== false &&
    (eksplisit === true ||
      belumAda ||
      nested != null ||
      isSlotPengenalanProduk({
        pillar: k.pillar ?? k.affiliate_pillar,
        anchorType: k.anchorType ?? k.anchor_type,
        maksud,
        indeks,
        teks,
        visualDirection:
          k.visualDirection ?? k.visual_direction ?? k.panduanVisual ??
          k.arahan_visual ?? k.brief,
        segmen_subtype: k.segmen_subtype ?? k.segment_subtype ?? k.subtype,
        segmen_nama: k.segmen_nama ?? k.segment_name,
      }));
  if (!adalahSlotPengenalan) return null;

  const merekDisebut =
    teksBersih(k.merekDisebut, k.merek_disebut, nested?.merekDisebut, nested?.merek_disebut) ||
    undefined;
  const keadaan = keadaanRaw
    ? keadaanRaw.toLowerCase().replace(/[\s-]+/g, '_')
    : undefined;
  const keadaanSah =
    keadaan != null && isKeadaanPengenalan(keadaan as KeadaanProduk);
  const statusMerek: StatusMerekStoryboard = belumAda
    ? 'belum_ada_shot'
    : statusRaw || 'tidak_terbaca';
  const bermasalah =
    statusMerek === 'belum_ada_shot' ||
    statusMerek === 'beda' ||
    (keadaan != null && !keadaanSah) ||
    nested?.lolos === false ||
    k.pengenalan_lolos === false;
  const saranShot = bermasalah
    ? teksBersih(nested?.saranShot, nested?.saran_shot) ||
      saranShotPengenalanProduk(merekDisebut)
    : undefined;
  const keadaanLabel = keadaan
    ? LABEL_KEADAAN_PRODUK[keadaan] || keadaan.replace(/_/g, ' ')
    : undefined;
  const peran = teksBersih(k.pengenalan_peran, k.pengenalanPeran) || undefined;
  const rangkaianLengkap = k.rangkaian_lengkap === true || k.rangkaianLengkap === true;
  const awalan =
    peran === 'pengenalan_utama'
      ? 'Reveal awal'
      : peran === 'pengenalan_lanjutan'
        ? 'Reveal lanjutan'
        : 'Pengenalan';
  const label =
    statusMerek === 'belum_ada_shot'
      ? `${awalan}: ${LABEL_STATUS_MEREK.belum_ada_shot}`
      : `${awalan}: ${keadaanLabel ? `${keadaanLabel} · ` : ''}${LABEL_STATUS_MEREK[statusMerek]}${rangkaianLengkap ? ' · rangkaian unboxing lengkap' : ''}`;
  return {
    ...(peran ? { peran } : {}),
    ...(rangkaianLengkap ? { rangkaianLengkap: true } : {}),
    ...(keadaan ? { keadaan, keadaanLabel } : {}),
    statusMerek,
    statusMerekLabel: LABEL_STATUS_MEREK[statusMerek],
    ...(merekDisebut ? { merekDisebut } : {}),
    label,
    ...(saranShot ? { saranShot } : {}),
  };
}

function normalisasiStatusKataKunci(
  raw: unknown
): StatusBuktiKataKunciStoryboard | null {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (s === 'terbukti' || s === 'ada' || s === 'lolos' || s === 'kuat') {
    return 'terbukti';
  }
  if (s === 'pendukung' || s === 'sebagian' || s === 'cukup') {
    return 'pendukung';
  }
  if (
    s === 'belum_ada' ||
    s === 'belum_ada_visual' ||
    s === 'tidak_ada' ||
    s === 'perlu_footage'
  ) {
    return 'belum_ada';
  }
  return null;
}

/**
 * Baca kata kunci utama klausa dari bentuk slot/QC yang beragam
 * (objek kata_kunci_utama, daftar kata_kunci, atau field datar).
 * Null bila klausa tidak membawa kata kunci: baris lama tidak berubah.
 */
function kataKunciDariKlausa(
  k: KlausaQcStoryboardInput
): KataKunciStoryboard | null {
  const objekDari = (v: unknown): Record<string, unknown> | null =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  const daftar = Array.isArray(k.kata_kunci)
    ? k.kata_kunci
    : Array.isArray(k.kataKunci)
      ? k.kataKunci
      : [];
  const utama =
    objekDari(k.kata_kunci_utama) ||
    objekDari(k.kataKunciUtama) ||
    objekDari(daftar[0]);
  const statusDatar = normalisasiStatusKataKunci(
    k.kata_kunci_status ?? k.kataKunciStatus ?? k.status_bukti_kata_kunci
  );
  if (!utama && !statusDatar) return null;
  const str = (v: unknown) =>
    typeof v === 'string' && v.trim() ? v.trim() : null;
  const teks =
    str(utama?.teks) ||
    str(utama?.teksCocok) ||
    str(k.kata_kunci_label) ||
    str(utama?.label) ||
    str(utama?.id)?.replace(/_/g, ' ') ||
    (typeof k.kata_kunci === 'string'
      ? k.kata_kunci.replace(/_/g, ' ')
      : null) ||
    'kata kunci';
  const kekuatan =
    String(utama?.kekuatan || k.kata_kunci_kekuatan || '').toLowerCase() ===
    'lunak'
      ? 'lunak'
      : 'keras';
  const status =
    statusDatar ||
    normalisasiStatusKataKunci(utama?.status) ||
    (typeof k.kata_kunci_flag === 'string' &&
    k.kata_kunci_flag.includes('belum_ada')
      ? 'belum_ada'
      : typeof k.kata_kunci_flag === 'string' &&
          k.kata_kunci_flag.includes('pendukung')
        ? 'pendukung'
        : 'belum_ada');
  const saranShot =
    str(k.kata_kunci_saran_shot) ||
    str(k.kata_kunci_saran) ||
    str(k.kataKunciSaranShot) ||
    str(utama?.saran_shot) ||
    str(utama?.saranShot) ||
    undefined;
  const jangkarRaw =
    typeof k.kata_kunci_jangkar_detik === 'number'
      ? k.kata_kunci_jangkar_detik
      : typeof utama?.detik_jangkar === 'number'
        ? (utama.detik_jangkar as number)
        : typeof utama?.detikJangkar === 'number'
          ? (utama.detikJangkar as number)
          : null;
  return {
    ...(str(utama?.id) ? { id: str(utama?.id) as string } : {}),
    teks,
    ...(str(utama?.label) ? { label: str(utama?.label) as string } : {}),
    kekuatan,
    status,
    labelSiap: `Kata kunci “${teks}” → ${LABEL_STATUS_KATA_KUNCI[status]}`,
    ...(status !== 'terbukti' && saranShot ? { saranShot } : {}),
    ...(jangkarRaw != null && Number.isFinite(jangkarRaw)
      ? { jangkarDetik: jangkarRaw }
      : {}),
  };
}

/**
 * Bangun storyboard dari QC per klausa. Baris terurut mengikuti indeks
 * klausa/slot (stabil untuk indeks sama/kosong). Input kosong/rusak
 * menghasilkan storyboard kosong, bukan error.
 */
export function bangunStoryboard(
  klausaQC: readonly KlausaQcStoryboardInput[] | null | undefined
): Storyboard {
  const daftar = Array.isArray(klausaQC) ? klausaQC : [];
  const baris: BarisStoryboard[] = daftar
    .map((raw, posisi) => {
      const k = (raw || {}) as KlausaQcStoryboardInput;
      const indeksMentah = [k.indeks, k.slot_index, k.slotIndex, k.slot].find(
        (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0
      );
      const indeks = indeksMentah != null ? Math.floor(indeksMentah) : posisi;
      const teks =
        teksBersih(k.teks, k.teks_klausa, k.teksKlausa) ||
        '(teks klausa tidak tersedia)';
      const maksud = teksBersih(
        k.maksud,
        k.maksudKlausa,
        k.maksud_klausa,
        k.intent,
        k.clauseIntent,
        k.clause_intent
      );
      const skorJudgePersen = persenDariSkor(
        k.skorJudge ?? k.judge_skor ?? k.judgeSkor
      );
      const judgeGatePass =
        typeof k.judgeGatePass === 'boolean'
          ? k.judgeGatePass
          : typeof k.judge_gate_pass === 'boolean'
            ? k.judge_gate_pass
            : null;
      const buktiAda =
        typeof k.buktiAda === 'boolean'
          ? k.buktiAda
          : typeof k.bukti_ada === 'boolean'
            ? k.bukti_ada
            : null;
      const status = (
        teksBersih(k.status, k.verifier_status, k.verifierStatus) || ''
      )
        .toLowerCase()
        .replace(/[\s-]+/g, '_');
      const alasan = daftarTeks(
        k.alasan,
        k.judge_failures,
        k.judgeFailures,
        k.verifier_alasan
      );
      const bagianCocok = daftarTeks(k.bagian_cocok, k.bagianCocok);
      const bagianHilang = daftarTeks(k.bagian_hilang, k.bagianHilang);

      let statusBukti = statusBuktiKlausa({
        maksud,
        teks,
        buktiAda,
        judgeGatePass,
        skorJudgePersen,
        alignmentPersen: persenDariSkor(k.alignment),
        status,
        alasan,
        bagianCocok,
        bagianHilang,
        semuaKandidatTerlarang:
          k.semuaKandidatTerlarang === true || k.kandidatTerlarang === true,
      });

      // Pengenalan produk (Gelombang 8): belum ada shot / merek beda /
      // keadaan bukan pengenalan mengalahkan skor lain; merek tidak
      // terbaca pada keadaan sah menurunkan bukti penuh jadi sebagian.
      const pengenalan = pengenalanDariKlausa(k, indeks, maksud, teks);
      if (pengenalan?.saranShot) {
        statusBukti = 'belum_ada';
      } else if (
        pengenalan &&
        pengenalan.statusMerek === 'tidak_terbaca' &&
        statusBukti === 'ada'
      ) {
        statusBukti = 'sebagian';
      }

      // Kata kunci keras (Gelombang 13): belum ada visualnya adalah
      // bukti belum ada; baru pendukung adalah bukti sebagian. Kata
      // kunci lunak hanya mengarahkan, tidak menurunkan status.
      const kataKunci = kataKunciDariKlausa(k);
      if (kataKunci?.kekuatan === 'keras') {
        if (kataKunci.status === 'belum_ada') {
          statusBukti = 'belum_ada';
        } else if (
          kataKunci.status === 'pendukung' &&
          statusBukti === 'ada'
        ) {
          statusBukti = 'sebagian';
        } else if (
          kataKunci.status === 'terbukti' &&
          statusBukti === 'tidak_diketahui'
        ) {
          statusBukti = 'ada';
        }
      }

      const saranAda = teksBersih(
        k.saranShot,
        k.saran_shot,
        k.shot_disarankan,
        k.suggestedShot,
        k.suggested_shot_to_record
      );
      const saranShot =
        pengenalan?.saranShot ||
        (kataKunci?.kekuatan === 'keras' &&
        kataKunci.status === 'belum_ada'
          ? kataKunci.saranShot
          : null) ||
        saranAda ||
        (statusBukti === 'belum_ada'
          ? saranShotUntukKlausa(maksud, teks)
          : null);
      const adeganLabel = teksBersih(
        k.adeganLabel,
        k.klip_terpilih,
        k.klipTerpilih,
        k.scene_id
      );
      const thumbnail = teksBersih(k.thumbnail, k.thumbnailUrl);

      const row: BarisStoryboard = {
        indeks,
        teks,
        statusBukti,
        perluPerhatian: statusBukti !== 'ada',
      };
      if (maksud) row.maksud = maksud;
      if (skorJudgePersen != null) row.skorJudge = skorJudgePersen;
      if (adeganLabel) row.adeganLabel = adeganLabel;
      if (thumbnail) row.thumbnail = thumbnail;
      if (saranShot) row.saranShot = saranShot;
      if (pengenalan) row.pengenalanProduk = pengenalan;
      if (kataKunci) row.kataKunci = kataKunci;
      return { row, posisi };
    })
    .sort((a, b) => a.row.indeks - b.row.indeks || a.posisi - b.posisi)
    .map(({ row }) => row);

  const ringkasan: RingkasanStoryboard = {
    total: baris.length,
    ada: baris.filter((b) => b.statusBukti === 'ada').length,
    sebagian: baris.filter((b) => b.statusBukti === 'sebagian').length,
    belumAda: baris.filter((b) => b.statusBukti === 'belum_ada').length,
    tidakDiketahui: baris.filter((b) => b.statusBukti === 'tidak_diketahui')
      .length,
    siapRender: false,
  };
  ringkasan.siapRender =
    ringkasan.total > 0 &&
    ringkasan.belumAda === 0 &&
    ringkasan.sebagian === 0 &&
    ringkasan.tidakDiketahui === 0;
  const kataKunciBelum = baris.filter(
    (b) =>
      b.kataKunci?.kekuatan === 'keras' &&
      b.kataKunci.status === 'belum_ada'
  );
  if (kataKunciBelum.length > 0) {
    ringkasan.kataKunciBelumAda = kataKunciBelum.length;
    const pertama = kataKunciBelum[0].kataKunci as KataKunciStoryboard;
    ringkasan.kataKunciPeringatan =
      kataKunciBelum.length === 1
        ? `Kata kunci “${pertama.teks}” belum ada visualnya` +
          (pertama.saranShot ? ` — ${pertama.saranShot}` : '')
        : `${kataKunciBelum.length} kata kunci belum ada visualnya: ` +
          kataKunciBelum
            .map((b) => `“${b.kataKunci?.teks}”`)
            .join(', ');
    ringkasan.siapRender = false;
  }
  const pengenalanBermasalah = baris.filter(
    (b) => b.pengenalanProduk?.saranShot
  ).length;
  if (pengenalanBermasalah > 0) {
    ringkasan.pengenalanBermasalah = pengenalanBermasalah;
  }
  // Gelombang 10: segmen reveal dinilai sebagai kesatuan.
  const utama = baris.find((b) => b.pengenalanProduk?.peran === 'pengenalan_utama');
  const lanjutan = baris.filter((b) => b.pengenalanProduk?.peran === 'pengenalan_lanjutan');
  const adaFullBermerek = daftar.some(
    (k) => k?.ada_full_bermerek === true || k?.adaFullBermerek === true
  );
  const fullDiLanjutan = lanjutan.some((b) => b.pengenalanProduk?.rangkaianLengkap);
  if (utama || lanjutan.length) {
    const utamaGagal = Boolean(utama?.pengenalanProduk?.saranShot);
    const gagal = utamaGagal || (fullDiLanjutan && adaFullBermerek && !utama?.pengenalanProduk?.rangkaianLengkap);
    ringkasan.segmenReveal = {
      utamaIndeks: utama ? utama.indeks : null,
      lanjutanIndeks: lanjutan.map((b) => b.indeks),
      status: gagal ? 'gagal' : 'lolos',
      pesan: utamaGagal
        ? 'Awal reveal belum memperlihatkan kemasan utuh/unboxing/merek terbaca.'
        : fullDiLanjutan && adaFullBermerek && !utama?.pengenalanProduk?.rangkaianLengkap
          ? 'Rangkaian unboxing lengkap tampil di lanjutan reveal, bukan di awalnya.'
          : 'Reveal awal dan lanjutannya selaras.',
    };
    if (gagal) ringkasan.siapRender = false;
  }
  return { baris, ringkasan };
}
