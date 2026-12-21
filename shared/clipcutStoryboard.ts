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
 */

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
}

export interface RingkasanStoryboard {
  total: number;
  ada: number;
  sebagian: number;
  belumAda: number;
  tidakDiketahui: number;
  /** Semua klausa punya bukti penuh (dan minimal satu klausa). */
  siapRender: boolean;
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

      const statusBukti = statusBuktiKlausa({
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

      const saranAda = teksBersih(
        k.saranShot,
        k.saran_shot,
        k.shot_disarankan,
        k.suggestedShot,
        k.suggested_shot_to_record
      );
      const saranShot =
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
  return { baris, ringkasan };
}
