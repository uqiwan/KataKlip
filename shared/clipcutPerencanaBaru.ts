/**
 * Perencana generasi baru ClipCut (Gelombang 14, Opsi B strangler).
 *
 * Satu otak murni yang kelak dipakai server dan lokal persis sama.
 * Masukan hanya dua sumber kebenaran:
 *   1. klausa voice over (SRT + timing kata) -> tuntutan bukti kata kunci
 *      dari kamus Gelombang 13 (clipcutKataKunci), dan
 *   2. inventaris adegan terstruktur per footage (label bukti, keadaan
 *      produk, puncak, penanda terlarang kosong/ekor/buram).
 * Keluaran: rencana slot deterministik + status bukti per kata kunci +
 * flag jujur. Tidak ada mutasi pasca-pemilihan: keputusan diambil sekali
 * dalam alokasi global berfase, lalu diverifikasi; pelanggaran menjadi
 * flag, bukan tambalan diam-diam.
 *
 * Prinsip yang ditegakkan kode ini (kriteria dataset emas):
 * - Gerbang keras dulu, skor kemudian. Kata kunci keras hanya diisi
 *   adegan pembuktinya selama tersedia; celah footage = pendukung
 *   terbaik + flag, tidak pernah klaim terbukti palsu.
 * - Jangkar detik kata: puncak adegan diarahkan mendarat saat kata
 *   kunci diucapkan (kemasan utuh saat nama merek disebut).
 * - Anti-ulang mutlak: satu adegan inventaris dipakai paling banyak
 *   sekali, termasuk mode satu footage; jendela tidak tumpang tindih.
 * - Adegan terlarang (kosong/ekor/buram) tidak pernah terpilih.
 * - Hook: adegan menarik bergantian cepat (target acuan 1-2,5 dtk),
 *   kemasan reveal tidak dibocorkan di hook.
 * - Tempo kalimat (Gelombang 15 + 20): batas potongan isi
 *   mengikuti jeda napas, kalimat, dan frasa voice over dari
 *   sumbernya (SRT/transkrip/timing kata), BUKAN durasi minimum
 *   detik yang kaku dan BUKAN panjang segmen footage. Angka detik
 *   di bawah hanya acuan ukur kewajaran hasil. Di luar Hook satu
 *   kalimat/satu napas adalah satu potongan: fragmen kalimat yang
 *   sama digabung, kalimat multi-info hanya dipecah di batas
 *   frasa infonya bila satu adegan tidak membuktikan semua info
 *   itu sekaligus, dan pecahan terpaksa karena footage bersih
 *   putus hanya boleh di batas frasa/kalimat VO — bukan di titik
 *   habisnya jendela sumber di tengah frasa (fragmen 1-1,5 dtk
 *   keluhan arufi atas G19). Kalimat pendek satu napas utuh tetap
 *   boleh pendek mengikuti VO-nya.
 * - Reveal + curiosity (Gelombang 20): rangkaian kalimat reveal
 *   adalah SATU adegan unboxing berkesinambungan panjang —
 *   kemasan berisi pertama tampil, kreator membuka, produk tampak
 *   terlipat/hangtag — selama kalimat reveal+curiosity, dengan
 *   jendela sumber yang berjalan maju kronologis melewati batas
 *   segmen inventaris (kemasan -> membuka -> terlipat) sampai
 *   sebelum kosong/plastik kosong. Bukan kemasan pendek lalu
 *   potongan membuka/terlipat terpisah.
 * - Deterministik: masukan sama, keluaran sama persis.
 * - Variasi terkendali berbenih (Gelombang 17): benih/indeks +
 *   tanda pilihan variasi sebelumnya masuk perencanaan. Kandidat
 *   alternatif hanya dari kelas setara-pakem (tingkat bukti, jumlah
 *   kata kunci keras terbukti/pendukung, dan bukti persis momen
 *   kunci tidak turun dari pilihan terbaik; skor dalam delta peran),
 *   pilihan sebelumnya per slot dihindari sejauh pembukti setara
 *   tersedia, dan bila adegan terpaksa sama jendelanya digeser di
 *   dalam rentang bersih. Gerbang keras tidak pernah dilanggar demi
 *   beda: alternatif yang tidak ada diflag jujur, bukan dipaksa.
 *
 * Sejak Gelombang 16 modul ini satu-satunya perencana server+lokal.
 */

import {
  adalahTeksRevealKuat,
  apakahMerekCocokFuzzy,
  deteksiMerekTerpusat,
  ekstrakKataKunci,
  nilaiKandidatBuktiKataKunci,
  type KataKunciTerdeteksi,
  type KataTimingKataKunci,
  type StatusBuktiKataKunci,
} from './clipcutKataKunci.ts';

/**
 * Acuan ukur tempo (Gelombang 15) — BUKAN gerbang durasi kaku.
 * Penentu batas potongan adalah struktur kalimat/jeda napas/frasa
 * VO; angka ini hanya sinyal kewajaran pendamping dan alat ukur
 * hasil sebelum/sesudah. Hook memang cepat menghentikan scroll;
 * isi mengikuti napas kalimatnya, jadi potongan isi di bawah acuan
 * tetap sah bila memang satu kalimat/frasa utuh (mis. slot merek
 * satu kalimat, atau frasa jahitan sebelum frasa pengait mulai).
 */
const TEMPO_HOOK_TARGET_MIN_DTK = 1;
const TEMPO_HOOK_TARGET_MAKS_DTK = 2.5;
const TEMPO_ACUAN_POTONGAN_ISI_DTK = 2.2;

export type SumberFootageBaru = 'demo' | 'detail' | 'tunggal';
export type PenandaTerlarang = 'kosong' | 'ekor' | 'buram';

/** Satu adegan dalam inventaris footage (hasil analisis vision nanti). */
export interface AdeganInventaris {
  id: string;
  footageId: string;
  /** Nama file footage asal (opsional) untuk pencocokan anti-ulang lintas video batch. */
  footageFile?: string | null;
  sumber: SumberFootageBaru;
  /** Rentang adegan di footage asal (detik). */
  mulai: number;
  selesai: number;
  /** Detik momen puncak di dalam adegan. */
  puncak: number;
  /** Label bukti kata kunci yang benar-benar terlihat di adegan ini. */
  labelBukti: string[];
  keadaanProduk?: string;
  merekTerbaca?: string | null;
  /** Adegan kosong/ekor/buram: tidak pernah boleh terpilih. */
  terlarang?: PenandaTerlarang[];
  /** Daya tarik penghenti scroll 0..10 (untuk hook). */
  skorMenarik?: number;
  /** Kualitas visual 0..10 (penentu di antara kandidat setara). */
  skorKualitas?: number;
  deskripsi?: string;
}

/**
 * Tuntutan bukti eksplisit dari storyboard/panduan yang tidak tertangkap
 * kamus (mis. "jongkok" belum ada entrinya). Tetap satu kontrak: label
 * bukti yang membuktikan, label pendukung terdekat, kata jangkarnya.
 */
export interface TuntutanEksplisit {
  id: string;
  label: string;
  kekuatan: 'keras' | 'lunak';
  labelBukti: string[];
  labelPendukung?: string[];
  /** Kata/frasa di klausa tempat jangkar detik dihitung. */
  kataJangkar?: string;
  saranShot?: string;
  /** Id kata kunci kamus yang digantikan tuntutan ini (anti duplikat). */
  menggantikan?: string[];
}

export interface KlausaBaru {
  id: string;
  teks: string;
  mulai: number;
  selesai: number;
  kataTiming?: KataTimingKataKunci[] | null;
  /** Segmen skrip bebas, mis. "HOOK", "PRODUCT REVEAL + CURIOSITY". */
  segmen?: string | null;
  panduanVisual?: string | null;
  tuntutanEksplisit?: TuntutanEksplisit[];
}

export interface InputPerencanaBaru {
  klausa: KlausaBaru[];
  inventaris: AdeganInventaris[];
  kategori?: string | null;
  merek?: string | null;
  /**
   * G22: mode pasangan demo+detail menurut PILIHAN pengguna
   * (footage_mode multi_demo_detail / kedua peran sumber ada di
   * inventaris mentah), bukan dari adegan yang kebetulan layak.
   * Bila true tetapi satu sisi seluruhnya gugur label/terlarang,
   * itu pelanggaran terlihat — bukan diam-diam jadi mode tunggal.
   * Kosong = diturunkan dari inventaris mentah (kedua sumber ada,
   * layak atau tidak).
   */
  modePasangan?: boolean | null;
  /** Variasi terkendali berbenih (Gelombang 17); kosong = kanonis. */
  variasi?: OpsiVariasiPerencana | null;
}

/**
 * Tanda satu slot pilihan variasi sebelumnya (dari rencana versi
 * terdahulu server/lokal). Adegan/jendela inilah yang dihindari
 * variasi berikutnya sejauh pembukti setara-pakem tersedia.
 */
export interface TandaVariasiSebelumnya {
  klausaId?: string | null;
  peran?: string | null;
  /** Detik mulai slot di timeline VO (penanda slot yang sama). */
  mulaiTimeline?: number | null;
  adeganId?: string | null;
  footageId?: string | null;
  /** Nama file footage asal (basename) untuk anti-ulang lintas video batch. */
  videoFile?: string | null;
  /** Jendela footage asal yang dipakai variasi sebelumnya. */
  jendelaMulai?: number | null;
  jendelaSelesai?: number | null;
}

export interface OpsiVariasiPerencana {
  /** Benih variasi (mis. reroll_seed antrean); sama = hasil sama. */
  benih?: string | number | null;
  /** Indeks variasi (2 = varian kedua, dst.) untuk state UI/versi. */
  indeks?: number | null;
  /** Pilihan semua variasi sebelumnya yang harus dihindari per slot. */
  sebelumnya?: TandaVariasiSebelumnya[];
  /** Mode batch lintas video: hindari jendela yang sudah dipakai video lain walau timing skrip berbeda. */
  lintasVideo?: boolean;
}

export interface InfoVariasiSlot {
  berbedaAdegan: boolean | null;
  berbedaJendela: boolean | null;
  /** Ada kandidat pembukti setara selain pilihan sebelumnya. */
  alternatifTersedia: boolean;
  catatan: string;
}

export interface RingkasanVariasi {
  aktif: boolean;
  benih: string | null;
  indeks: number;
  slotDibandingkan: number;
  adeganBerbeda: number;
  jendelaBerbeda: number;
  persenAdeganBerbeda: number | null;
  persenJendelaBerbeda: number | null;
  /** Indeks slot yang adegan+jendelanya terpaksa sama (flag jujur). */
  slotTanpaAlternatif: number[];
  catatan: string[];
}

export interface StatusKataKunciSlot {
  id: string;
  label: string;
  kekuatan: 'keras' | 'lunak';
  status: StatusBuktiKataKunci;
  detikJangkar: number | null;
  saranShot: string;
}

export interface SlotRencanaBaru {
  klausaId: string;
  /** Rentang slot di timeline video hasil (detik VO). */
  mulai: number;
  selesai: number;
  peran: 'hook' | 'reveal_merek' | 'reveal_lanjutan' | 'isi';
  adeganId: string | null;
  footageId: string | null;
  sumber: SumberFootageBaru | null;
  /** Jendela yang dipakai dari footage asal. */
  jendelaMulai: number | null;
  jendelaSelesai: number | null;
  /** Detik puncak adegan mendarat di timeline hasil. */
  puncakDiTimeline: number | null;
  kataKunci: StatusKataKunciSlot[];
  /**
   * G22 invariant tempo: alasan batas awal slot ini terjelaskan —
   * 'awal' | 'hook' | 'kalimat' | 'frasa-info' | 'segmen' |
   * 'pecahan-frasa' | 'pecahan-terpaksa-terflag'. Batas non-Hook
   * tanpa alasan sah adalah pelanggaran verifikasi akhir.
   */
  alasanBatasMulai: string;
  /** Flag jujur: celah footage, durasi kurang, belum ada visualnya. */
  flag: string[];
  /** Perbandingan terhadap variasi sebelumnya (Gelombang 17). */
  variasi: InfoVariasiSlot;
}

export interface RingkasanSumberFootage {
  /** Inventaris memuat kedua sumber demo+detail (mode pasangan). */
  pasangan: boolean;
  /** Kedua sumber benar-benar tampil (atau bukan mode pasangan). */
  seimbang: boolean;
  demo: { slot: number; durasi: number };
  detail: { slot: number; durasi: number };
  tunggal: { slot: number; durasi: number };
}

export interface HasilPerencanaBaru {
  slot: SlotRencanaBaru[];
  /** G22 R3: merek hasil deteksi terpusat (brief/OCR kemasan/VO). */
  merekTerdeteksi: string | null;
  /** G21 pakem 8: hitungan slot/durasi per sumber untuk QC. */
  ringkasanSumber: RingkasanSumberFootage;
  /** Ringkasan variasi berbenih vs pilihan sebelumnya (G17). */
  variasi: RingkasanVariasi;
  /** Pelanggaran hasil verifikasi akhir (seharusnya selalu kosong). */
  pelanggaran: string[];
  ringkasan: {
    slotTotal: number;
    kerasTerbukti: number;
    kerasPendukung: number;
    kerasBelumAda: number;
    flagTotal: number;
  };
}

/* ------------------------------------------------------------------ */
/* Kontrak klausa: kata kunci kamus + tuntutan eksplisit              */
/* ------------------------------------------------------------------ */

interface Tuntutan {
  id: string;
  label: string;
  kekuatan: 'keras' | 'lunak';
  prioritas: number;
  detikJangkar: number | null;
  /** Posisi karakter kata jangkar dalam teks klausa asalnya. */
  posisiJangkar: number | null;
  labelBukti: string[];
  labelPendukung: string[];
  saranShot: string;
  /** Deteksi kamus asli bila ada (untuk penilaian label pendukung). */
  deteksi: KataKunciTerdeteksi | null;
  dinamisMerek: boolean;
  /** G22 R4: tuntutan lahir dari panduan visual tahap 4. */
  dariPanduan?: boolean;
}

/** Id tuntutan yang membuktikan kemasan utuh bermerek (reveal). */
const ID_TUNTUTAN_KEMASAN = new Set([
  'kemasan_utuh_bermerek',
  'solusi_kemasan_bermerek',
  'spill_produk_bermerek',
  'kemasan_box_bermerek',
  'kemasan_botol_bermerek',
  'kemasan_box_dustbag_bermerek',
]);

function adaTuntutanKemasan(tuntutan: Tuntutan[]): boolean {
  return tuntutan.some(
    (t) => t.dinamisMerek || ID_TUNTUTAN_KEMASAN.has(t.id)
  );
}

function jangkarDariKata(
  klausa: KlausaBaru,
  kata: string | undefined
): { detik: number; posisi: number } | null {
  if (!kata) return null;
  const teks = klausa.teks.toLowerCase();
  const pos = teks.indexOf(kata.toLowerCase());
  if (pos < 0) return null;
  const durasi = Math.max(0.01, klausa.selesai - klausa.mulai);
  return {
    detik: klausa.mulai + (pos / Math.max(1, klausa.teks.length)) * durasi,
    posisi: pos,
  };
}

/**
 * Detik satu posisi karakter dalam teks klausa: timing kata sumber
 * (SRT/transkrip) bila jumlah katanya selaras dengan teks, selain
 * itu interpolasi proporsional yang sama dengan jangkar kata kunci.
 * Inilah cara batas frasa/kalimat diterjemahkan ke detik — dari
 * struktur VO-nya, bukan dari target durasi.
 */
function detikDariPosisi(klausa: KlausaBaru, posisi: number): number {
  const timing = klausa.kataTiming ?? [];
  if (timing.length > 0) {
    const token = [...klausa.teks.matchAll(/\S+/g)];
    if (Math.abs(token.length - timing.length) <= 2) {
      const indeks = token.findIndex(
        (t) => (t.index ?? 0) + t[0].length > posisi
      );
      const kata = timing[indeks >= 0 ? indeks : timing.length - 1];
      if (kata) {
        return Math.min(Math.max(kata.mulai, klausa.mulai), klausa.selesai);
      }
    }
  }
  const durasi = Math.max(0.01, klausa.selesai - klausa.mulai);
  const fraksi = Math.min(
    Math.max(posisi / Math.max(1, klausa.teks.length), 0),
    1
  );
  return klausa.mulai + fraksi * durasi;
}

function tuntutanKlausa(
  klausa: KlausaBaru,
  kategori: string | null,
  merek: string | null
): Tuntutan[] {
  const terdeteksi = ekstrakKataKunci({
    teks: klausa.teks,
    kataTiming: klausa.kataTiming ?? null,
    rentangSlot: { mulai: klausa.mulai, selesai: klausa.selesai },
    kategori,
    merek,
    panduanVisual: klausa.panduanVisual ?? null,
    segmen: klausa.segmen ?? null,
  }).filter(
    (k) =>
      k.sumber === 'vo' ||
      // G22 R4: panduan visual tahap 4 adalah kehendak kreator;
      // tuntutan kemasan/reveal darinya menciptakan tuntutan nyata
      // walau redaksi VO tidak memicu kata kunci yang sama. Panduan
      // lain tetap hanya penguat (tidak mengubah tempo/bukti isi).
      // Nama merek dari panduan visual saja hanya menjadi tuntutan
      // reveal bila klausanya memang reveal — bukan BENEFIT/CTA yang
      // menyebut merek produk di arahan visualnya.
      (ID_TUNTUTAN_KEMASAN.has(k.id) && k.dinamis !== 'merek') ||
      (k.dinamis === 'merek' &&
        (adalahReveal(klausa) ||
          adalahTeksRevealKuat(klausa.teks, klausa.panduanVisual))) ||
      (k.id === 'kemasan_ditunjukkan' &&
        adalahTeksRevealKuat(null, klausa.panduanVisual))
  );
  const digantikan = new Set(
    (klausa.tuntutanEksplisit ?? []).flatMap((t) => t.menggantikan ?? [])
  );
  const hasil: Tuntutan[] = terdeteksi
    .filter((k) => !digantikan.has(k.id))
    .map((k) => ({
    // Panduan "kemasan utuh bermerek" terdeteksi sebagai
    // kemasan_ditunjukkan oleh kamus; kontraknya adalah reveal
    // kemasan berisi bermerek, bukan sekadar kemasan ditunjukkan.
    id:
      k.sumber === 'panduan' && k.id === 'kemasan_ditunjukkan'
        ? 'solusi_kemasan_bermerek'
        : k.id,
    label: k.label,
    kekuatan: k.kekuatan,
    prioritas: k.prioritas,
    detikJangkar: k.detikJangkar,
    posisiJangkar: k.posisiMulai,
    labelBukti:
      k.sumber === 'panduan' && k.id === 'kemasan_ditunjukkan'
        ? ['kemasan_utuh_bermerek']
        : [...k.labelBukti],
    labelPendukung: [...k.labelPendukung],
    saranShot: k.saranShot,
    deteksi: k,
      dinamisMerek: k.dinamis === 'merek',
      dariPanduan: k.sumber === 'panduan',
    }));
  for (const t of klausa.tuntutanEksplisit ?? []) {
    if (hasil.some((h) => h.id === t.id)) continue;
    const jangkar = jangkarDariKata(klausa, t.kataJangkar);
    hasil.push({
      id: t.id,
      label: t.label,
      kekuatan: t.kekuatan,
      prioritas: t.kekuatan === 'keras' ? 85 : 40,
      detikJangkar: jangkar?.detik ?? null,
      posisiJangkar: jangkar?.posisi ?? null,
      labelBukti: [...t.labelBukti],
      labelPendukung: [...(t.labelPendukung ?? [])],
      saranShot: t.saranShot ?? '',
      deteksi: null,
      dinamisMerek: false,
    });
  }
  return hasil.sort(
    (a, b) => (a.detikJangkar ?? 0) - (b.detikJangkar ?? 0) || a.id.localeCompare(b.id)
  );
}

/** Nilai satu adegan terhadap satu tuntutan: terbukti/pendukung/belum. */
function nilaiTuntutan(
  tuntutan: Tuntutan,
  adegan: AdeganInventaris,
  kategori: string | null,
  segmen: string | null
): StatusBuktiKataKunci {
  if (tuntutan.deteksi) {
    return nilaiKandidatBuktiKataKunci({
      kataKunci: tuntutan.deteksi,
      kategori,
      labelBuktiAdegan: adegan.labelBukti,
      segmen,
    }).status;
  }
  if (tuntutan.labelBukti.some((l) => adegan.labelBukti.includes(l))) {
    return 'terbukti';
  }
  if (tuntutan.labelPendukung.some((l) => adegan.labelBukti.includes(l))) {
    return 'pendukung';
  }
  return 'belum_ada';
}

const TINGKAT: Record<StatusBuktiKataKunci, number> = {
  terbukti: 2,
  pendukung: 1,
  belum_ada: 0,
};

/* ------------------------------------------------------------------ */
/* Pembentukan slot                                                    */
/* ------------------------------------------------------------------ */

interface SlotKerja {
  klausa: KlausaBaru;
  mulai: number;
  selesai: number;
  peran: SlotRencanaBaru['peran'];
  tuntutan: Tuntutan[];
  /** Fase alokasi: kecil dialokasikan lebih dulu (reservasi pembukti). */
  fase: number;
  adegan: AdeganInventaris | null;
  /** G17: ada kandidat setara-pakem selain pilihan sebelumnya. */
  variasiAlternatifTersedia?: boolean;
  /** G19: jendela footage final yang terkunci saat alokasi. */
  jendela?: { mulai: number; selesai: number } | null;
  /** G19: potongan lanjutan hasil pecah slot (cutaway pembukti lain). */
  lanjutanPecahan?: boolean;
  flagTambahan?: string[];
  /** G19: lanjutan pecahan di footage sama mulai sesudah jendela sebelumnya. */
  jendelaSetelah?: { footageId: string; detik: number };
  /** G20: kalimat asal klausa gabungan (batas frasa/kalimat VO). */
  potonganAsal?: PotonganAsalKlausa[];
  /** G22: alasan batas awal slot (invariant tempo terverifikasi). */
  alasanBatasMulai?: string;
}

/**
 * G19: slow-mo maksimum yang nyaris tidak terlihat. Slot yang
 * lebih panjang dari jendela bersih x faktor ini TIDAK diisi
 * putar-mundur/beku: slot dipecah ke adegan pembukti/cutaway
 * berbeda mengikuti frasa VO (cara editor manusia).
 */
export const FAKTOR_SLOWMO_TAK_TERLIHAT = 1.12;

function segmenNormal(segmen: string | null | undefined): string {
  return (segmen ?? '').toLowerCase();
}

function adalahHook(
  klausa: KlausaBaru,
  indeks: number,
  tuntutan?: Tuntutan[]
): boolean {
  const s = segmenNormal(klausa.segmen);
  if (s.includes('hook')) return true;
  if (indeks !== 0 || s) return false;
  // G22 R2: klausa pertama tanpa segmen yang isinya pengenalan
  // produk sebagai solusi ("Akhirnya nemu solusi dari Riliza…")
  // adalah reveal, bukan Hook — kemasan bermerek dilarang di Hook,
  // jadi salah klasifikasi ini menghilangkan reveal tanpa flag.
  if (tuntutan && adaTuntutanKemasan(tuntutan)) return false;
  if (adalahTeksRevealKuat(klausa.teks, klausa.panduanVisual)) return false;
  return true;
}

/** Teks berakhir kalimat utuh (. ? !), bukan fragmen menggantung. */
function berakhirKalimatUtuh(teks: string): boolean {
  const t = teks.trim();
  if (/\.\.["'\u201d\u2019)\]]*$/.test(t)) return false;
  return /[.!?]["'\u201d\u2019)\]]*$/.test(t);
}

/** Fragmen bukan frasa utuh: menggantung koma/kata gantung. */
function adalahFragmen(teks: string): boolean {
  const t = teks.trim();
  if (berakhirKalimatUtuh(t)) return false;
  if (/[,;:]\s*$/.test(t)) return true;
  const kata = t.toLowerCase().split(/\s+/).filter(Boolean);
  const terakhir = (kata[kata.length - 1] || '').replace(/[^a-z-]/g, '');
  return [
    'yang', 'dan', 'atau', 'untuk', 'dengan', 'karena', 'tapi',
    'tetapi', 'namun', 'di', 'ke', 'dari', 'pada', 'dalam', 'buat',
    'sama', 'seperti', 'oleh', 'tentang', 'agar', 'supaya', 'kalau',
    'jika', 'bila', 'saat', 'ketika', 'sebab', 'serta', 'sebagai',
    'tanpa', 'terutama', 'lalu', 'kemudian',
  ].includes(terakhir);
}

function adalahReveal(klausa: KlausaBaru): boolean {
  const s = segmenNormal(klausa.segmen);
  return s.includes('reveal') || s.includes('solusi') || s.includes('curiosity');
}

/**
 * Reveal eksplisit untuk penggabungan rangkaian unboxing G20:
 * segmen/peran memang product reveal + curiosity. Nama segmen
 * generik "Solusi" saja tidak cukup — blueprint fallback satu
 * segmen "Solusi" bisa memuat kalimat masalah, reveal, dan CTA
 * sekaligus dan tidak boleh ditelan jadi satu potongan.
 */
function adalahRevealEksplisit(klausa: KlausaBaru): boolean {
  const s = segmenNormal(klausa.segmen);
  return s.includes('reveal') || s.includes('curiosity');
}

interface PotonganAsalKlausa {
  teks: string;
  mulai: number;
  selesai: number;
}

/** Klausa sesudah penggabungan tempo napas (bisa >1 kalimat asal). */
interface KlausaEfektif {
  klausa: KlausaBaru;
  tuntutan: Tuntutan[];
  indeks: number;
  gabungan: boolean;
  potonganAsal: PotonganAsalKlausa[];
}

/**
 * Kalimat jembatan/penasaran atau fragmen lanjutan: isinya mengantar
 * kalimat berikutnya, bukan info visual baru yang berdiri sendiri.
 */
function adalahJembatan(teks: string): boolean {
  const t = teks.trim();
  return (
    /\?\s*$/.test(t) ||
    /\b(penasaran|kenapa|mengapa|gimana|bagaimana|kok bisa|apa bedanya)\b/i.test(t) ||
    (!/[.!?]\s*$/.test(t) &&
      /^\s*(dan|lalu|kemudian|terus|plus|apalagi)\b/i.test(t))
  );
}

/**
 * Gabung klausa ke klausa sebelumnya beralasan jeda napas/kalimat/isi,
 * bukan semata durasi.
 *
 * G20 reveal berkesinambungan: rangkaian kalimat product reveal +
 * curiosity yang berurutan (kalimat merek "solusi dari Riliza",
 * kalimat size, kalimat penasaran) adalah satu tarikan unboxing
 * yang sama, jadi semuanya bergabung menjadi satu klausa efektif
 * satu potongan panjang — kemasan berisi -> membuka -> produk
 * tampak — walau kalimat di dalamnya punya tuntutan keras sendiri
 * (size/jumbo): momennya dilayani urutan unboxing yang berjalan,
 * bukan potongan scene baru tiap kalimat. Gabungan berhenti di
 * batas segmen besar berikutnya (feature/CTA).
 *
 * Di luar reveal: kalimat jembatan/fragmen satu tarikan isi segmen
 * yang sama bergabung dengan kalimat sebelumnya, dan tidak ada
 * info keras berpembukti yang akan kehilangan momen visualnya.
 * Kalimat pendek berisi jahitan berpembukti tetap potongannya
 * sendiri mengikuti kalimatnya.
 */
function gabungKlausaTempo(
  klausaList: KlausaBaru[],
  tuntutanPerKlausa: Tuntutan[][],
  inventarisLayak: AdeganInventaris[],
  kategori: string | null
): KlausaEfektif[] {
  const efektif: KlausaEfektif[] = [];
  const kerasBerpembukti = (klausa: KlausaBaru, tuntutan: Tuntutan[]): boolean =>
    tuntutan.some(
      (t) =>
        t.kekuatan === 'keras' &&
        inventarisLayak.some(
          (a) =>
            nilaiTuntutan(t, a, kategori, klausa.segmen ?? null) ===
            'terbukti'
        )
    );
  const gabungkanKe = (
    tujuan: KlausaEfektif,
    klausa: KlausaBaru,
    tuntutan: Tuntutan[]
  ): void => {
    const timingTujuan = tujuan.klausa.kataTiming ?? [];
    const timingKini = klausa.kataTiming ?? [];
    tujuan.klausa = {
      ...tujuan.klausa,
      teks: `${tujuan.klausa.teks.trim()} ${klausa.teks.trim()}`,
      selesai: klausa.selesai,
      kataTiming:
        timingTujuan.length > 0 && timingKini.length > 0
          ? [...timingTujuan, ...timingKini]
          : null,
      tuntutanEksplisit: [
        ...(tujuan.klausa.tuntutanEksplisit ?? []),
        ...(klausa.tuntutanEksplisit ?? []),
      ],
    };
    const terlihat = new Set<string>();
    tujuan.tuntutan = [...tujuan.tuntutan, ...tuntutan].filter((t) => {
      if (terlihat.has(t.id)) return false;
      terlihat.add(t.id);
      return true;
    });
    tujuan.gabungan = true;
    tujuan.potonganAsal.push({
      teks: klausa.teks,
      mulai: klausa.mulai,
      selesai: klausa.selesai,
    });
  };
  klausaList.forEach((klausa, i) => {
    const tuntutan = tuntutanPerKlausa[i];
    const prev = efektif[efektif.length - 1];
    // G22 tempo: segmen kosong/asing berarti tidak diketahui, bukan
    // batas — segmen kosong tidak boleh menggagalkan penggabungan
    // fragmen/jembatan (dulu segmenSama menuntut persis sama dan
    // tidak kosong, fragmen 1-1,5 dtk lolos sebagai potongan).
    const segmenPrev = segmenNormal(prev?.klausa.segmen);
    const segmenKini = segmenNormal(klausa.segmen);
    const segmenKompatibel =
      !segmenPrev || !segmenKini || segmenPrev === segmenKini;
    const adaKerasBerpembukti = kerasBerpembukti(klausa, tuntutan);
    // Rangkaian reveal berurutan: klausa reveal bergabung ke
    // klausa reveal/merek sebelumnya menjadi satu unboxing panjang.
    // G22: segmen generik "Solusi" dan tuntutan kemasan ikut
    // rangkaian selama kalimat sebelumnya reveal-kuat dan segmen
    // berikutnya bukan segmen besar lain (feature/CTA/benefit).
    const segmenBesarLain = /(feature|cta|benefit|detail produk|penutup)/.test(
      segmenKini
    );
    const prevRevealKuat =
      prev !== undefined &&
      (adalahRevealEksplisit(prev.klausa) ||
        adaTuntutanKemasan(prev.tuntutan));
    const kiniLanjutanUnboxing =
      /\b(?:unboxing|dibuka|membuka|buka|kemasan|plastik|bungkus|luar kemasan|keluar dari kemasan|tampak utuh|baru dibuka)\b/i.test(
        klausa.teks
      );
    const kiniReveal =
      adalahReveal(klausa) ||
      adaTuntutanKemasan(tuntutan) ||
      adalahJembatan(klausa.teks) ||
      kiniLanjutanUnboxing;
    const rangkaianReveal =
      prev !== undefined &&
      prevRevealKuat &&
      kiniReveal &&
      !segmenBesarLain &&
      (adalahRevealEksplisit(klausa) ||
        adaTuntutanKemasan(tuntutan) ||
        kiniLanjutanUnboxing ||
        adalahReveal(prev.klausa) ||
        adaTuntutanKemasan(prev.tuntutan));
    // Fragmen satu kalimat: klausa sebelumnya belum berakhir
    // kalimat (koma/kata gantung) berarti klausa ini lanjutannya,
    // apa pun jeda napasnya — satu kalimat satu visual.
    const fragmenSatuKalimat =
      prev !== undefined &&
      !berakhirKalimatUtuh(prev.klausa.teks) &&
      segmenKompatibel &&
      !adaTuntutanKemasan(tuntutan);
    const bisaGabung =
      prev !== undefined &&
      !adalahHook(klausa, i, tuntutan) &&
      !adalahHook(prev.klausa, prev.indeks, prev.tuntutan) &&
      (rangkaianReveal ||
        fragmenSatuKalimat ||
        (!adaTuntutanKemasan(tuntutan) &&
          !adaTuntutanKemasan(prev.tuntutan) &&
          segmenKompatibel &&
          !adaKerasBerpembukti &&
          (adalahJembatan(klausa.teks) ||
            adalahFragmen(klausa.teks) ||
            klausa.selesai - klausa.mulai <
              TEMPO_ACUAN_POTONGAN_ISI_DTK)));
    if (bisaGabung && prev) {
      gabungkanKe(prev, klausa, tuntutan);
    } else {
      efektif.push({
        klausa,
        tuntutan,
        indeks: i,
        gabungan: false,
        potonganAsal: [
          { teks: klausa.teks, mulai: klausa.mulai, selesai: klausa.selesai },
        ],
      });
    }
  });
  // G22 tempo gabung ke depan: fragmen/jembatan pendek yang tidak
  // bisa bergabung ke belakang (sebelumnya Hook / segmen berubah)
  // menyatu ke kalimat berikutnya, bukan berdiri sebagai potongan
  // 1-1,5 dtk sendiri di luar Hook. Kalimat utuh berpembukti keras
  // dan klausa merek/kemasan tidak pernah ditelan ke depan.
  for (let i = efektif.length - 2; i >= 0; i--) {
    const kini = efektif[i];
    const berikut = efektif[i + 1];
    if (adalahHook(kini.klausa, kini.indeks, kini.tuntutan)) continue;
    if (adalahHook(berikut.klausa, berikut.indeks, berikut.tuntutan)) continue;
    if (adaTuntutanKemasan(kini.tuntutan)) continue;
    const segmenKini = segmenNormal(kini.klausa.segmen);
    const segmenBerikut = segmenNormal(berikut.klausa.segmen);
    if (segmenKini && segmenBerikut && segmenKini !== segmenBerikut) continue;
    const durasi = kini.klausa.selesai - kini.klausa.mulai;
    const fragmenAtauJembatan =
      adalahFragmen(kini.klausa.teks) ||
      (adalahJembatan(kini.klausa.teks) &&
        durasi < TEMPO_ACUAN_POTONGAN_ISI_DTK);
    if (!fragmenAtauJembatan) continue;
    if (kerasBerpembukti(kini.klausa, kini.tuntutan)) continue;
    // Gabung ke depan: klausa berikutnya menelan fragmen ini di
    // awalnya; identitas/segmen kalimat utuh berikutnya menang,
    // rentang dan potongan asal tetap urut timeline.
    const gabungan: KlausaEfektif = {
      klausa: {
        ...berikut.klausa,
        id: kini.klausa.id,
        teks: `${kini.klausa.teks.trim()} ${berikut.klausa.teks.trim()}`,
        mulai: kini.klausa.mulai,
        selesai: berikut.klausa.selesai,
        kataTiming:
          (kini.klausa.kataTiming ?? []).length > 0 &&
          (berikut.klausa.kataTiming ?? []).length > 0
            ? [...(kini.klausa.kataTiming ?? []), ...(berikut.klausa.kataTiming ?? [])]
            : null,
        segmen: berikut.klausa.segmen ?? kini.klausa.segmen,
        panduanVisual:
          berikut.klausa.panduanVisual ?? kini.klausa.panduanVisual,
        tuntutanEksplisit: [
          ...(kini.klausa.tuntutanEksplisit ?? []),
          ...(berikut.klausa.tuntutanEksplisit ?? []),
        ],
      },
      tuntutan: [...kini.tuntutan, ...berikut.tuntutan].filter(
        (t, idx, arr) => arr.findIndex((x) => x.id === t.id) === idx
      ),
      indeks: kini.indeks,
      gabungan: true,
      potonganAsal: [...kini.potonganAsal, ...berikut.potonganAsal],
    };
    efektif.splice(i, 2, gabungan);
  }
  return efektif;
}

/** Detik posisi karakter teks gabungan, dipetakan ke klausa asalnya. */
function detikDariPosisiGabungan(
  klausa: KlausaBaru,
  potonganAsal: PotonganAsalKlausa[],
  posisi: number
): number {
  if ((klausa.kataTiming ?? []).length > 0) {
    return detikDariPosisi(klausa, posisi);
  }
  let offset = 0;
  for (const asal of potonganAsal) {
    if (posisi <= offset + asal.teks.length) {
      return detikDariPosisi(
        {
          id: klausa.id,
          teks: asal.teks,
          mulai: asal.mulai,
          selesai: asal.selesai,
        },
        Math.min(Math.max(posisi - offset, 0), asal.teks.length)
      );
    }
    offset += asal.teks.length + 1;
  }
  return klausa.selesai;
}

/**
 * G20: detik batas frasa/kalimat VO di dalam klausa — awal frasa
 * sesudah koma/titik koma, awal kalimat berikutnya, dan awal
 * kalimat asal klausa gabungan. Diterjemahkan dari timing kata /
 * timing kalimat asalnya, bukan dari target durasi. Inilah satu-
 * satunya tempat pecahan terpaksa (footage bersih putus) boleh
 * beralih scene di luar Hook, agar tiap potongan adalah frasa/
 * kalimat utuh yang sempat dipahami penonton.
 */
function batasFrasaKalimat(
  klausa: KlausaBaru,
  potonganAsal?: PotonganAsalKlausa[]
): number[] {
  const asal = potonganAsal ?? [
    { teks: klausa.teks, mulai: klausa.mulai, selesai: klausa.selesai },
  ];
  const kandidat: number[] = [];
  for (const cocok of klausa.teks.matchAll(/[,;:]/g)) {
    let pos = (cocok.index ?? 0) + 1;
    while (klausa.teks[pos] === ' ') pos++;
    kandidat.push(detikDariPosisiGabungan(klausa, asal, pos));
  }
  for (const cocok of klausa.teks.matchAll(/[.!?](?=\s+\S)/g)) {
    let pos = (cocok.index ?? 0) + 1;
    while (klausa.teks[pos] === ' ') pos++;
    kandidat.push(detikDariPosisiGabungan(klausa, asal, pos));
  }
  for (const potong of asal.slice(1)) kandidat.push(potong.mulai);
  return [...new Set(kandidat.map((b) => Math.round(b * 1000) / 1000))]
    .filter((b) => b > klausa.mulai + 0.05 && b < klausa.selesai - 0.05)
    .sort((a, b) => a - b);
}

const AWAL_FRASA_INFO =
  /\b(terutama|lalu|kemudian|selanjutnya|plus|juga|dan|serta|tapi|namun|sedangkan|sementara|apalagi|bahkan)\b/gi;

/**
 * Batas sub-slot menuju kelompok info berikutnya: saat frasa info
 * itu mulai diucapkan, bukan penyeimbangan detik. Frasa dikenali
 * dari koma/frasa pengantar sebelum kata jangkarnya ("..., terutama
 * di bagian pengait" beralih di "terutama", sebelum kata "pengait"
 * sendiri terucap); tanpa frasa pengantar, batasnya kata jangkar
 * info berikutnya. Hasilnya boleh di bawah acuan multi-info bila
 * frasanya memang begitu — mengikuti VO, bukan pelanggaran.
 */
function batasFrasaBerikutnya(
  klausa: KlausaBaru,
  kelompokPrev: Tuntutan[],
  kelompokBerikut: Tuntutan[],
  batasSebelumnya: number,
  gabungan: boolean
): number {
  const jangkarBerikut = kelompokBerikut
    .filter((t) => t.detikJangkar !== null)
    .sort((a, b) => (a.detikJangkar ?? 0) - (b.detikJangkar ?? 0))[0];
  const jangkarPrev = kelompokPrev
    .map((t) => t.detikJangkar)
    .filter((x): x is number => x !== null);
  const titikTengahJangkar =
    jangkarBerikut?.detikJangkar != null && jangkarPrev.length > 0
      ? (Math.max(...jangkarPrev) + jangkarBerikut.detikJangkar) / 2
      : (batasSebelumnya + klausa.selesai) / 2;
  // Posisi karakter tuntutan gabungan merujuk klausa asalnya masing-
  // masing, jadi untuk gabungan batasnya detik jangkar frasa berikut.
  if (gabungan || jangkarBerikut?.posisiJangkar == null) {
    return Math.min(
      Math.max(jangkarBerikut?.detikJangkar ?? titikTengahJangkar, batasSebelumnya + 0.05),
      klausa.selesai - 0.05
    );
  }
  const posisiJangkar = jangkarBerikut.posisiJangkar;
  const posisiPrev = Math.max(
    0,
    ...kelompokPrev.map((t) => t.posisiJangkar ?? 0)
  );
  const awalJendela = Math.max(posisiPrev, posisiJangkar - 48);
  const sebelumJangkar = klausa.teks.slice(awalJendela, posisiJangkar);
  let posisiFrasa = posisiJangkar;
  const komaTerakhir = Math.max(
    sebelumJangkar.lastIndexOf(','),
    sebelumJangkar.lastIndexOf(';'),
    sebelumJangkar.lastIndexOf(':')
  );
  if (komaTerakhir >= 0) {
    posisiFrasa = awalJendela + komaTerakhir + 1;
    while (klausa.teks[posisiFrasa] === ' ') posisiFrasa++;
  } else {
    const pengantar = [...sebelumJangkar.matchAll(AWAL_FRASA_INFO)];
    const terakhir = pengantar[pengantar.length - 1];
    if (terakhir && posisiJangkar - (awalJendela + (terakhir.index ?? 0)) <= 48) {
      posisiFrasa = awalJendela + (terakhir.index ?? 0);
    }
  }
  if (posisiFrasa <= posisiPrev) posisiFrasa = posisiJangkar;
  const detikFrasa = detikDariPosisi(klausa, posisiFrasa);
  const batasBawah = Math.max(batasSebelumnya + 0.05, ...jangkarPrev);
  const batasAtas = Math.min(
    klausa.selesai - 0.05,
    jangkarBerikut.detikJangkar ?? klausa.selesai - 0.05
  );
  if (batasAtas <= batasBawah) return titikTengahJangkar;
  return Math.min(Math.max(detikFrasa, batasBawah), batasAtas);
}

/**
 * Pecah klausa menjadi slot. Aturan pecah mengikuti kalimat/frasa VO:
 * - Hook: jendela 2-3 detik bergantian.
 * - Kata kunci keras yang masing-masing punya pembukti tersedia:
 *   sub-slot berurutan per kata kunci (jahitan lalu pengait).
 * - Kata kunci keras tanpa pembukti (celah footage) digabung dalam
 *   satu slot pendukung bersama tetangganya yang juga celah, supaya
 *   satu adegan pendukung jujur melayani keduanya dan keduanya
 *   terflag (bahan + anti kusut; slimfit + kaki jenjang; CTA).
 * - Merek selalu slotnya sendiri dan tidak pernah digabung.
 */
function bentukSlot(
  klausa: KlausaBaru,
  indeks: number,
  tuntutan: Tuntutan[],
  inventarisLayak: AdeganInventaris[],
  kategori: string | null,
  opsi: {
    jumlahHook?: number;
    gabungan?: boolean;
    potonganAsal?: PotonganAsalKlausa[];
  } = {}
): SlotKerja[] {
  const jumlahHook = opsi.jumlahHook ?? 2;
  const durasi = klausa.selesai - klausa.mulai;
  if (adalahHook(klausa, indeks, tuntutan)) {
    // Hook pengecualian tempo: potongan cepat target acuan
    // 1-2,5 dtk menghentikan scroll, dibatasi anggaran adegan.
    const jumlah =
      durasi <= TEMPO_HOOK_TARGET_MIN_DTK
        ? 1
        : Math.max(
            1,
            Math.min(3, jumlahHook, Math.round(durasi / TEMPO_HOOK_TARGET_MAKS_DTK))
          );
    const batasHook: number[] = [klausa.mulai];
    const kandidatBatas = [
      ...(opsi.potonganAsal ?? []).map((p) => p.mulai),
      ...(klausa.kataTiming ?? []).map((k) => k.mulai),
    ].filter((t) => Number.isFinite(t) && t > klausa.mulai + 0.5 && t < klausa.selesai - 0.5);
    for (let i = 1; i < jumlah; i++) {
      const target = klausa.mulai + (durasi * i) / jumlah;
      const batasMin = batasHook[i - 1] + 0.7;
      const batasMaks = klausa.selesai - 0.7 * (jumlah - i);
      let pilih = Math.max(batasMin, Math.min(batasMaks, target));
      let jarakTerbaik = 0.65;
      for (const t of kandidatBatas) {
        if (t < batasMin || t > batasMaks) continue;
        const d = Math.abs(t - target);
        if (d < jarakTerbaik) {
          jarakTerbaik = d;
          pilih = t;
        }
      }
      batasHook.push(pilih);
    }
    batasHook.push(klausa.selesai);
    const slot: SlotKerja[] = [];
    for (let i = 0; i < jumlah; i++) {
      slot.push({
        klausa,
        mulai: batasHook[i],
        selesai: batasHook[i + 1],
        peran: 'hook',
        tuntutan,
        fase: 4,
        adegan: null,
        alasanBatasMulai: i === 0 ? 'awal' : 'hook',
      });
    }
    return slot;
  }

  // "Formal" di hook/reveal adalah penjelas produk, bukan tuntutan
  // suasana kantor: turunkan jadi lunak agar tidak memicu flag bising
  // dan tidak mencuri adegan dari urutan unboxing.
  const tuntutanEfektif = tuntutan.map((t) =>
    (adalahReveal(klausa) || adalahHook(klausa, indeks, tuntutan)) &&
    t.id === 'suasana_kantor_formal'
      ? { ...t, kekuatan: 'lunak' as const }
      : t
  );
  const keras = tuntutanEfektif.filter((t) => t.kekuatan === 'keras');
  const lunak = tuntutanEfektif.filter((t) => t.kekuatan === 'lunak');
  const merek = keras.find((t) => t.dinamisMerek);
  // G22 R2/R4: tuntutan kemasan (solusi/spill/panduan tahap 4)
  // menaikkan peran jadi reveal walau nama segmen asing/kosong;
  // tanpa ini slot jadi 'isi' dan adegan kemasan justru dilarang.
  const tuntutanKemasan = keras.some((t) => ID_TUNTUTAN_KEMASAN.has(t.id));
  const reveal = adalahReveal(klausa) || Boolean(merek) || tuntutanKemasan;

  if (merek) {
    // G20: klausa merek yang sudah bergabung dengan rangkaian
    // reveal+curiosity berikutnya adalah satu slot unboxing
    // berkesinambungan panjang (kemasan berisi -> membuka ->
    // produk tampak), bukan slot kemasan pendek yang lalu berganti
    // potongan membuka/terlipat tiap kalimat.
    return [
      {
        klausa,
        mulai: klausa.mulai,
        selesai: klausa.selesai,
        peran: 'reveal_merek',
        tuntutan: [merek, ...keras.filter((t) => t !== merek), ...lunak],
        fase: 0,
        adegan: null,
        potonganAsal: opsi.potonganAsal,
        alasanBatasMulai: 'kalimat',
      },
    ];
  }

  if (reveal) {
    // Reveal tanpa nama merek terdeteksi tetap satu gerakan
    // unboxing berlanjut mengikuti kalimat/rangkaian revealnya,
    // bukan adu kata kunci dan bukan dua potongan penyeimbang detik.
    return [
      {
        klausa,
        mulai: klausa.mulai,
        selesai: klausa.selesai,
        peran: 'reveal_lanjutan',
        tuntutan: [...keras, ...lunak],
        // Tuntutan kemasan eksplisit adalah reveal pertama:
        // dialokasikan seawal slot merek agar kemasannya tidak
        // dicuri reservasi/slot lain lebih dulu (G22 R6).
        fase: tuntutanKemasan ? 0 : 1,
        adegan: null,
        potonganAsal: opsi.potonganAsal,
        alasanBatasMulai: 'kalimat',
      },
    ];
  }

  if (keras.length === 0) {
    return [
      {
        klausa,
        mulai: klausa.mulai,
        selesai: klausa.selesai,
        peran: reveal ? 'reveal_lanjutan' : 'isi',
        tuntutan: lunak,
        fase: reveal ? 1 : 5,
        adegan: null,
        potonganAsal: opsi.potonganAsal,
        alasanBatasMulai: 'kalimat',
      },
    ];
  }

  const adaPembukti = (t: Tuntutan): boolean =>
    inventarisLayak.some(
      (a) => nilaiTuntutan(t, a, kategori, klausa.segmen ?? null) === 'terbukti'
    );

  // Kelompokkan keras berurutan: yang berpembukti berdiri sendiri,
  // yang celah footage bergabung dengan celah berikutnya.
  const kelompok: Tuntutan[][] = [];
  // G20 tempo kalimat: satu adegan yang membuktikan semua info
  // keras satu kalimat sekaligus (uji kucek = bahan + nama bahan +
  // tebal + anti kusut; close-up furing/pengait = jahitan +
  // pengait pinggang; model fit = slimfit + kaki jenjang) adalah
  // SATU visual sepanjang kalimat itu, bukan sub-slot berurutan
  // 1-1,5 dtk yang saling menghabiskan pembukti dan membuat
  // penonton belum paham visual sudah berganti. Ini berlaku juga
  // untuk tuntutan eksplisit storyboard (pengait): pemecahan
  // frasa hanya bila tidak ada satu adegan yang membuktikan
  // semua info berpembukti kalimat itu.
  const satuAdeganMembuktikanSemua = (g: Tuntutan[]): boolean =>
    inventarisLayak.some((a) =>
      // Info celah footage di tengah kalimat (nama bahan/tebal pada
      // kalimat bahan) tidak memecah potongan: satu adegan kucek yang
      // membuktikan semua info berpembukti kalimat itu (bahan +
      // anti kusut) adalah satu visual kalimat utuh, info celahnya
      // menempel dan tetap terflag jujur di slot yang sama.
      g.every(
        (t) =>
          !adaPembukti(t) ||
          nilaiTuntutan(t, a, kategori, klausa.segmen ?? null) === 'terbukti'
      )
    );
  // G22 T4: dua kata kunci keras dalam SATU frasa (tanpa koma/
  // pengantar frasa/kalimat baru di antara jangkarnya, mis.
  // "jahitan kantongnya rapi") adalah satu info visual kalimat
  // itu, bukan dua potongan 1-1,5 dtk. Pemecahan hanya di batas
  // frasa-informasi nyata ("jahitan rapi, terutama pengaitnya").
  const satuFrasa = (a: Tuntutan, b: Tuntutan): boolean => {
    if (a.posisiJangkar == null || b.posisiJangkar == null) {
      if (a.detikJangkar == null || b.detikJangkar == null) return false;
      const batas = batasFrasaKalimat(klausa, opsi.potonganAsal);
      return !batas.some(
        (x) => x > Math.min(a.detikJangkar!, b.detikJangkar!) + 0.05 &&
          x < Math.max(a.detikJangkar!, b.detikJangkar!) - 0.05
      );
    }
    const awal = Math.min(a.posisiJangkar, b.posisiJangkar);
    const akhir = Math.max(a.posisiJangkar, b.posisiJangkar);
    const antara = klausa.teks.slice(awal, akhir);
    if (/[,;:!?]/.test(antara)) return false;
    if (/\b(terutama|lalu|kemudian|selanjutnya|plus|apalagi|bahkan|sedangkan|sementara|dan|serta|tapi|namun)\b/i.test(antara)) {
      return false;
    }
    return true;
  };
  for (const t of keras) {
    const terakhir = kelompok[kelompok.length - 1];
    if (
      terakhir &&
      terakhir.some((x) => satuFrasa(x, t))
    ) {
      terakhir.push(t);
    } else if (terakhir && satuAdeganMembuktikanSemua([...terakhir, t])) {
      terakhir.push(t);
    } else if (terakhir && !adaPembukti(t)) {
      // Kata kunci celah footage dilayani adegan pendukung yang sama
      // dengan kelompok sebelumnya (slimfit terbukti + kaki jenjang
      // pendukung dalam satu visual menjuntai), bukan slot terpisah
      // yang mencuri adegan lain.
      terakhir.push(t);
    } else {
      kelompok.push([t]);
    }
  }

  // Kelompok celah footage tidak berdiri sebagai potongan sendiri
  // bila kalimat yang sama punya info keras berpembukti: ia menempel
  // ke kelompok berpembukti terdekat (sebelumnya, atau berikutnya
  // bila ia di awal kalimat) dan tetap terflag jujur di slot itu.
  // Satu kalimat CTA "variasi ukuran dan warna di keranjang" dengan
  // hanya warna berpembukti adalah satu potongan kalimat, bukan
  // potongan ukuran pendukung lalu potongan warna. Bila tidak ada
  // kelompok berpembukti sama sekali, kelompok celah yang ada tetap
  // dilayani adegan pendukung terbaiknya.
  if (kelompok.some((g) => g.some((t) => adaPembukti(t)))) {
    const hasil: Tuntutan[][] = [];
    let tertunda: Tuntutan[] = [];
    const urutJangkar = (g: Tuntutan[]): Tuntutan[] =>
      [...g].sort(
        (a, b) => (a.detikJangkar ?? 0) - (b.detikJangkar ?? 0) || a.id.localeCompare(b.id)
      );
    for (const g of kelompok) {
      if (g.some((t) => adaPembukti(t))) {
        hasil.push(urutJangkar([...tertunda, ...g]));
        tertunda = [];
      } else if (hasil.length > 0) {
        hasil[hasil.length - 1] = urutJangkar([...hasil[hasil.length - 1], ...g]);
      } else {
        tertunda.push(...g);
      }
    }
    kelompok.splice(0, kelompok.length, ...hasil);
  }

  // Batas sub-slot multi-info mengikuti frasa info berikutnya mulai
  // diucapkan (jahitan -> "terutama di bagian pengait"), bukan
  // penyeimbangan detik; bahan multi kata kunci satu adegan kucek
  // sudah menjadi satu kelompok di atas dan tetap satu potongan.
  const batas: number[] = [klausa.mulai];
  for (let i = 1; i < kelompok.length; i++) {
    batas.push(
      batasFrasaBerikutnya(
        klausa,
        kelompok[i - 1],
        kelompok[i],
        batas[i - 1],
        Boolean(opsi.gabungan)
      )
    );
  }
  batas.push(klausa.selesai);
  return kelompok.map((g, i) => {
    const berpembukti = g.some((t) => adaPembukti(t));
    return {
      klausa,
      mulai: batas[i],
      selesai: batas[i + 1],
      peran: reveal ? ('reveal_lanjutan' as const) : ('isi' as const),
      tuntutan: [...g, ...(i === 0 ? lunak : [])],
      fase: reveal ? 1 : berpembukti ? 2 : 3,
      adegan: null,
      potonganAsal: opsi.potonganAsal,
      alasanBatasMulai: i === 0 ? 'kalimat' : 'frasa-info',
    };
  });
}

/* ------------------------------------------------------------------ */
/* Pemilihan adegan per slot (gerbang keras, lalu skor sederhana)      */
/* ------------------------------------------------------------------ */

const LABEL_KEMASAN_UTUH = 'kemasan_utuh_bermerek';
const LABEL_UNBOXING = ['unboxing_dibuka', 'kemasan_ditunjukkan'];
/** Label bukti persis momen kunci (reservasi + batas kesinambungan). */
const LABEL_BUKTI_PERSIS = [
  'uji_kucek',
  'detail_jahitan',
  'pengait_pinggang',
  'model_kaki_jenjang',
  'jongkok_dipakai',
  'pilihan_warna',
];

/** Tuntutan yang perannya footage detail jarak dekat (pakem 8). */
const TUNTUTAN_PERAN_DETAIL = new Set([
  'detail_bahan', 'anti_kusut', 'nama_bahan', 'kain_tebal', 'kain_halus',
  'kain_melar', 'detail_tekstur', 'detail_jahitan', 'pengait_pinggang',
  'kancing_ditunjukkan', 'resleting_ditunjukkan', 'kantong_ditunjukkan',
  'pilihan_warna', 'warna_disebut', 'ukuran_label', 'kemasan_utuh_bermerek',
  'solusi_kemasan_bermerek',
]);
/** Tuntutan yang perannya footage demo bermodel (pakem 8). */
const TUNTUTAN_PERAN_DEMO = new Set([
  'jongkok_dipakai', 'model_kaki_jenjang', 'duduk_nyaman', 'gerak_aktif',
  'dipakai_seharian', 'nyaman_dipakai',
]);

/**
 * Peran sumber satu slot menurut pakem 8: demo untuk Hook/
 * presentasi/model/jongkok/kaki jenjang/CTA bermodel, detail untuk
 * reveal kemasan/bahan/jahitan/pengait/close-up. Null = bebas
 * (bukti kata kunci yang menentukan, mis. ukuran jumbo generik).
 */
export function peranSumberSlot(slot: {
  peran: SlotRencanaBaru['peran'];
  tuntutan: Array<{ id: string; kekuatan: string }>;
}): 'demo' | 'detail' | null {
  if (slot.peran === 'hook') return 'demo';
  if (slot.peran === 'reveal_merek' || slot.peran === 'reveal_lanjutan') {
    return 'detail';
  }
  const keras = slot.tuntutan.filter((t) => t.kekuatan === 'keras');
  if (keras.some((t) => TUNTUTAN_PERAN_DEMO.has(t.id))) return 'demo';
  if (keras.some((t) => TUNTUTAN_PERAN_DETAIL.has(t.id))) return 'detail';
  // Slot lunak/CTA tanpa tuntutan keras berperan: produk keadaan
  // terbaik bermodel dari demo, bukan close-up detail acak.
  if (keras.length === 0) return 'demo';
  return null;
}

/**
 * Peran sumber efektif satu slot dengan konteks inventaris:
 * peran statis pakem 8, kecuali CTA — CTA adalah produk keadaan
 * terbaik bermodel (demo) selama pilihan warna tidak terbukti di
 * detail; close-up pengait detail bukan CTA hanya karena kata
 * "warna" diucapkan tanpa pembuktinya di footage.
 */
function peranSumberEfektif(
  slot: SlotKerja,
  layak: AdeganInventaris[],
  kategori: string | null
): 'demo' | 'detail' | null {
  const segmen = segmenNormal(slot.klausa.segmen);
  if (segmen.includes('cta') && slot.peran === 'isi') {
    const warnaTerbuktiDetail = layak.some(
      (a) =>
        a.sumber === 'detail' && a.labelBukti.includes('pilihan_warna')
    );
    return warnaTerbuktiDetail ? 'detail' : 'demo';
  }
  void kategori;
  return peranSumberSlot(slot);
}

interface InfoKelanjutanUnboxing {
  adaPembukaan: boolean;
  adaProdukTampak: boolean;
  durasiMaju: number;
}

interface OpsiSkorReveal {
  revealPertama?: boolean;
  merekTerdeteksi?: string | null;
  infoUnboxing?: InfoKelanjutanUnboxing | null;
}

/**
 * Nilai kesinambungan unboxing satu kandidat reveal dari mulai kemasan
 * sampai produk tampak jelas di luar kemasan dalam satu take bersih
 * berkesinambungan pada footage yang sama.
 */
function infoKelanjutanUnboxing(
  adegan: AdeganInventaris,
  inventaris: AdeganInventaris[],
  hindari: RentangHindari[] = []
): InfoKelanjutanUnboxing {
  const rentang = rentangBerkesinambungan(adegan, inventaris, hindari);
  const durasiMaju = Math.max(0, rentang.selesai - adegan.mulai);
  const sefootage = inventaris.filter(
    (lain) =>
      lain.footageId === adegan.footageId &&
      (lain.terlarang ?? []).length === 0 &&
      lain.selesai > adegan.mulai + 0.05 &&
      lain.mulai < rentang.selesai - 0.05
  );
  const adaPembukaan =
    adegan.labelBukti.includes('unboxing_dibuka') ||
    adegan.keadaanProduk === 'sedang_dibuka' ||
    adegan.keadaanProduk === 'baru_dibuka' ||
    sefootage.some(
      (lain) =>
        lain.mulai >= adegan.mulai - 0.05 &&
        (lain.labelBukti.includes('unboxing_dibuka') ||
          lain.keadaanProduk === 'sedang_dibuka' ||
          lain.keadaanProduk === 'baru_dibuka')
    );
  const adaProdukTampak =
    (adegan.labelBukti.includes('unboxing_dibuka') &&
      adegan.labelBukti.includes('kemasan_ditunjukkan') &&
      adegan.selesai - adegan.mulai >= 3.5) ||
    sefootage.some(
      (lain) =>
        lain.id !== adegan.id &&
        lain.selesai > adegan.selesai - 0.25 &&
        (lain.labelBukti.includes('kemasan_ditunjukkan') ||
          lain.labelBukti.includes('produk_terlihat') ||
          lain.labelBukti.includes('produk_utuh') ||
          lain.labelBukti.includes('detail_tekstur') ||
          lain.keadaanProduk === 'dikeluarkan' ||
          lain.keadaanProduk === 'terlipat' ||
          lain.keadaanProduk === 'detail')
    );
  return { adaPembukaan, adaProdukTampak, durasiMaju };
}

function skorKandidat(
  slot: SlotKerja,
  adegan: AdeganInventaris,
  kategori: string | null,
  panjangBersih?: number,
  pasangan = false,
  peranSumber: 'demo' | 'detail' | null = null,
  opsiReveal?: OpsiSkorReveal
): { tingkat: number; skor: number } {
  const keras = slot.tuntutan.filter((t) => t.kekuatan === 'keras');
  const penentu = keras.length > 0 ? keras : slot.tuntutan;
  let tingkat = 0;
  if (penentu.length > 0) {
    // Tingkat slot = tingkat terlemah tuntutan penentunya yang
    // relevan: satu slot pendukung bersama dinilai dari yang terbaik
    // yang bisa dibuktikan adegan ini untuk kelompoknya.
    tingkat = Math.max(
      ...penentu.map(
        (t) =>
          TINGKAT[nilaiTuntutan(t, adegan, kategori, slot.klausa.segmen ?? null)]
      )
    );
  }
  // Hook dinilai dari daya tarik penghenti scroll, bukan kata kunci.
  let skor = slot.peran === 'hook' ? 0 : tingkat * 100;
  if (slot.peran !== 'hook') {
    // Slot gabungan dinilai dari SEMUA tuntutannya: adegan yang
    // membuktikan slimfit+kaki jenjang mengalahkan yang hanya
    // membuktikan slimfit; adegan jongkok persis mengalahkan
    // sekadar dipakai berdiri.
    for (const t of penentu) {
      skor +=
        TINGKAT[nilaiTuntutan(t, adegan, kategori, slot.klausa.segmen ?? null)] *
        25;
      // Label bukti pertama adalah bukti persisnya (jongkok_dipakai),
      // label berikutnya hanya setara (model_memakai_celana berdiri).
      if (t.labelBukti[0] && adegan.labelBukti.includes(t.labelBukti[0])) {
        skor += 15;
      }
    }
    // Pakem 4: slot multi-klaim keras (mis. bahan tebal + jahitan rapi)
    // memprioritaskan adegan yang membuktikan SELURUH klaim keras sekaligus
    // dibanding adegan yang hanya membuktikan sebagian.
    if (keras.length > 1) {
      const statusKerasSemua = keras.map((t) =>
        nilaiTuntutan(t, adegan, kategori, slot.klausa.segmen ?? null)
      );
      const jmlTerbukti = statusKerasSemua.filter((s) => s === 'terbukti').length;
      const jmlBelum = statusKerasSemua.filter((s) => s === 'belum_ada').length;
      if (jmlTerbukti === keras.length) {
        skor += 60;
      } else if (jmlBelum > 0) {
        skor -= jmlBelum * 20;
      }
    }
    // Gelombang 16A: bukti persis momen kunci mengalahkan detail
    // biasa setara terbukti — uji kucek di atas elusan/tekstur untuk
    // slot bahan, pilihan warna di atas detail biasa untuk CTA
    // variasi warna, gestur keranjang untuk slot keranjang.
    const idTuntutan = penentu.map((t) => t.id);
    if (
      adegan.labelBukti.includes('uji_kucek') &&
      idTuntutan.some((id) => TUNTUTAN_BAHAN.includes(id))
    ) {
      skor += 60;
    }
    if (
      adegan.labelBukti.includes('pilihan_warna') &&
      idTuntutan.some((id) =>
        ['pilihan_warna', 'warna_disebut', 'gestur_keranjang'].includes(id)
      )
    ) {
      skor += 60;
    }
    if (
      adegan.labelBukti.includes('gestur_keranjang') &&
      idTuntutan.includes('gestur_keranjang')
    ) {
      skor += 40;
    }
  }
  skor += (adegan.skorKualitas ?? 5) * 2;
  const adalahRevealPertamaSkor =
    slot.peran === 'reveal_merek' || Boolean(opsiReveal?.revealPertama);
  if (adalahRevealPertamaSkor) {
    // G19: momen merek adalah gerbang terpenting sesudah hook.
    // Kemasan utuh BERISI produk mengalahkan adegan panjang yang
    // membuktikan kata kunci generik lain di kalimat yang sama
    // (demo bentang jumbo 8 dtk mengalahkan kemasan 2 dtk hanya
    // karena bonus durasi); slot panjangnya dipecah ke unboxing
    // berikutnya, bukan diganti presentasi demo.
    if (adegan.labelBukti.includes(LABEL_KEMASAN_UTUH)) skor += 300;
    else if (adegan.labelBukti.includes('kemasan_ditunjukkan')) skor += 60;
    else skor -= 120;
    if (
      opsiReveal?.merekTerdeteksi &&
      apakahMerekCocokFuzzy(adegan.merekTerbaca, opsiReveal.merekTerdeteksi)
    ) {
      skor += 120;
    }
    const info = opsiReveal?.infoUnboxing;
    if (info) {
      const durSlotReveal = slot.selesai - slot.mulai;
      if (info.adaPembukaan) skor += 50;
      if (info.adaProdukTampak) skor += 40;
      if (info.durasiMaju * FAKTOR_SLOWMO_TAK_TERLIHAT >= durSlotReveal) {
        skor += 25;
      }
    }
  }
  if (slot.peran === 'hook') {
    skor += (adegan.skorMenarik ?? 0) * 10;
    // Hook adalah presentasi model/produk utuh penghenti scroll dari
    // footage demo; close-up detail (kantong+HP) tidak boleh mencuri
    // jendela hook kedua hanya karena skor menariknya setara.
    if (adegan.sumber === 'demo') skor += 30;
    // Presentasi dijembreng/dipegang adalah bahasa hook arufi;
    // adegan dipakai/jongkok disimpan untuk klausa buktinya.
    if (adegan.keadaanProduk === 'dipegang_model') skor += 25;
  }
  if (slot.peran === 'reveal_lanjutan' && !opsiReveal?.revealPertama) {
    // Urutan unboxing sesudah merek adalah urutan waktu footage:
    // membuka dulu, produk utuh kemudian. Tingkat kata kunci generik
    // tidak boleh membalik urutan itu. G19: panjang bersih yang
    // cukup untuk slot ikut menentukan — adegan unboxing pendek/
    // berekor plastik kosong tidak lagi menang hanya karena mulai
    // lebih awal lalu diteruskan masuk ekor kosongnya.
    const durSlotReveal = slot.selesai - slot.mulai;
    // G20: yang dihitung panjang berkesinambungan unboxingnya
    // (kemasan -> membuka -> terlipat satu take), bukan panjang
    // segmen inventarisnya saja.
    const bersihReveal = panjangBersih ?? adegan.selesai - adegan.mulai;
    // Kronologi unboxing tetap utama (membuka sebelum terlipat);
    // panjang berkesinambungan hanya penentu di antara yang mulai
    // berdekatan.
    skor =
      -adegan.mulai * 12 +
      (adegan.skorKualitas ?? 5) +
      (bersihReveal >= durSlotReveal
        ? 12
        : bersihReveal * FAKTOR_SLOWMO_TAK_TERLIHAT >= durSlotReveal
          ? 6
          : -Math.min(20, (durSlotReveal - bersihReveal) * 6));
  }
  if (
    slot.peran !== 'hook' &&
    slot.peran !== 'reveal_merek' &&
    slot.peran !== 'reveal_lanjutan' &&
    adegan.keadaanProduk !== 'dipakai_model' &&
    (adegan.skorMenarik ?? 0) >= 8 &&
    // G20: adegan yang membuktikan SEMUA info keras kalimat ini
    // (close-up furing/pengait untuk jahitan+pengait, kucek untuk
    // bahan) bukan pencuri hook — ia pembukti momen kuncinya,
    // penalti menarik tidak boleh menjatuhkannya ke adegan yang
    // hanya membuktikan sebagian info.
    !(
      keras.length > 0 &&
      keras.every(
        (t) =>
          nilaiTuntutan(t, adegan, kategori, slot.klausa.segmen ?? null) ===
          'terbukti'
      )
    )
  ) {
    // Adegan paling menarik dicadangkan untuk hook penghenti scroll,
    // bukan dicuri slot pendukung (CTA mengambil bentang hook).
    skor -= 50;
  }
  if (slot.peran === 'isi' && keras.length === 0) {
    // Slot lunak: produk utuh/model lebih baik dari close-up acak.
    if (
      adegan.labelBukti.some((l) =>
        ['ukuran_jumbo', 'slim_fit', 'model_memakai_celana', 'model_kaki_jenjang'].includes(l)
      )
    ) {
      skor += 30;
    }
    if (adegan.keadaanProduk === 'dipakai_model') skor += 40;
  }
  // Preferensi kuat adegan yang durasinya cukup untuk slot isi:
  // adegan 2 dtk tidak dipilih untuk slot kalimat 4,9 dtk bila ada
  // kandidat setara yang lebih panjang. Ayunan durasi maksimum 56
  // poin, jauh di bawah gerbang bukti keras (tingkat x 100 plus
  // nilai per tuntutan), jadi pembukti pendek tetap mengalahkan
  // pendukung panjang. Reveal lanjutan dikecualikan: urutan
  // unboxing kronologisnya yang menang, bukan durasi adegan.
  const durasiSlot = slot.selesai - slot.mulai;
  // G18+G20: yang bisa dirender satu potongan adalah rentang
  // bersih berkesinambungan, bukan panjang unit induk campuran
  // (182-199,83 tampak 17,8 dtk padahal bersihnya hanya
  // 182-190,9 sebelum meja kosong) dan bukan panjang segmen
  // inventaris terpendek (kemasan 2,1 dtk yang take unboxingnya
  // berlanjut bersih jauh sesudahnya).
  const durasiAdegan = panjangBersih ?? adegan.selesai - adegan.mulai;
  const panjangSegmen = adegan.selesai - adegan.mulai;
  if (slot.peran === 'hook') {
    // Segmen presentasi yang sendiri muat untuk potongan hook
    // mengalahkan segmen pendek yang hanya muat lewat
    // kesinambungan ke aksi berikutnya.
    if (panjangSegmen >= durasiSlot) skor += 5;
    else if (durasiAdegan >= durasiSlot) skor += 2;
    else if (durasiAdegan * FAKTOR_SLOWMO_TAK_TERLIHAT < durasiSlot) {
      skor -= Math.min(40, (durasiSlot - durasiAdegan) * 15);
    }
  } else if (slot.peran !== 'reveal_lanjutan' || opsiReveal?.revealPertama) {
    // Panjang berkesinambungan masuk skor/gerbang dengan bobot
    // nyata: pembukti yang take bersihnya cukup untuk kalimat
    // mengalahkan pembukti yang putus oleh kosong; pembukti
    // pendek unik tetap bisa menang atas pendukung panjang
    // (penalti dibatasi di bawah selisih tingkat bukti) karena
    // pecahan terpaksa nanti hanya di batas frasa/kalimat VO,
    // bukan diputar mundur.
    if (panjangSegmen >= durasiSlot && durasiAdegan >= durasiSlot) {
      skor += 45;
    } else if (durasiAdegan >= durasiSlot) {
      // Muat lewat kesinambungan kronologis: hampir sebaik segmen
      // yang sendiri muat, jauh di atas yang putus oleh kosong.
      skor += 38;
    } else if (durasiAdegan * FAKTOR_SLOWMO_TAK_TERLIHAT >= durasiSlot) {
      skor += 20;
    } else {
      // Pembukti persis langka (kucek) tidak kalah hanya karena
      // pendek: bukan diganti elus/hanger panjang.
      const batasPenalti = adegan.labelBukti.includes('uji_kucek') ? 20 : 70;
      skor -= Math.min(batasPenalti, 15 + (durasiSlot - durasiAdegan) * 25);
    }
  }
  // G21 pakem 8: peran sumber adalah gerbang skor di mode
  // pasangan. Bonus/penalti 90 di bawah selisih tingkat bukti
  // keras (100 + 25/tuntutan) sehingga pembukti kata kunci dari
  // sumber lain tetap menang, tetapi di antara kandidat setara
  // bukti peran demo/detail mengalahkan bonus durasi adegan detail
  // panjang yang di G20 menelan hampir semua slot (demo hilang).
  if (pasangan && (adegan.sumber === 'demo' || adegan.sumber === 'detail')) {
    if (peranSumber) skor += adegan.sumber === peranSumber ? 90 : -90;
  }
  return { tingkat, skor };
}

/* ------------------------------------------------------------------ */
/* Jendela bersih: tidak masuk kosong/ekor/buram (Gelombang 16A)       */
/* ------------------------------------------------------------------ */

/**
 * Sub-rentang bersih satu adegan: rentangnya dikurangi rentang
 * adegan terlarang (kosong/ekor/buram) di footage yang sama. Unit
 * induk panjang yang ekornya meja kosong tetap bisa dipakai, tetapi
 * jendela finalnya tidak pernah diperpanjang masuk segmen kosong.
 */
export interface RentangHindari {
  footageId: string;
  mulai: number;
  selesai: number;
}

export function rentangBersihAdegan(
  adegan: AdeganInventaris,
  inventaris: AdeganInventaris[],
  hindari: RentangHindari[] = []
): Array<{ mulai: number; selesai: number }> {
  let rentang = [{ mulai: adegan.mulai, selesai: adegan.selesai }];
  const pengurang: Array<{ mulai: number; selesai: number }> = [
    ...inventaris
      .filter(
        (lain) =>
          lain.id !== adegan.id &&
          lain.footageId === adegan.footageId &&
          (lain.terlarang ?? []).length > 0
      )
      .map((lain) => ({ mulai: lain.mulai, selesai: lain.selesai })),
    // G19: jendela yang sudah dipakai slot lain di footage sama
    // ikut dikurangi. Anti-ulang adalah anti-jendela-tumpang-tindih,
    // bukan anti-rentang-unit: anak kucek di dalam induk unboxing
    // panjang tetap bisa dipilih selama jendelanya tidak menimpa
    // jendela induk yang sudah terpakai (dulu kucek terbuang dan
    // slot bahan jatuh ke demo hanger).
    ...hindari
      .filter((h) => h.footageId === adegan.footageId)
      .map((h) => ({ mulai: h.mulai, selesai: h.selesai })),
  ];
  for (const lain of pengurang) {
    const berikut: Array<{ mulai: number; selesai: number }> = [];
    for (const r of rentang) {
      if (lain.selesai <= r.mulai || lain.mulai >= r.selesai) {
        berikut.push(r);
        continue;
      }
      if (lain.mulai > r.mulai) berikut.push({ mulai: r.mulai, selesai: lain.mulai });
      if (lain.selesai < r.selesai) berikut.push({ mulai: lain.selesai, selesai: r.selesai });
    }
    rentang = berikut;
  }
  return rentang.filter((r) => r.selesai - r.mulai > 0.01);
}

/** Panjang sub-rentang bersih terpanjang satu adegan (G18). */
export function panjangBersihTerpanjang(
  adegan: AdeganInventaris,
  inventaris: AdeganInventaris[],
  hindari: RentangHindari[] = []
): number {
  return rentangBersihAdegan(adegan, inventaris, hindari).reduce(
    (maks, r) => Math.max(maks, r.selesai - r.mulai),
    0
  );
}

/**
 * G20 rentang berkesinambungan satu adegan: rentang footage bersih
 * yang berjalan maju kronologis melewati batas segmen inventaris
 * di sekitar adegan ini (kemasan berisi -> membuka -> terlipat
 * adalah satu take unboxing yang sama, bukan tiga scene), sampai
 * sebelum segmen terlarang (kosong/plastik kosong/ekor/buram),
 * sebelum jendela slot lain yang sudah terpakai, dan sebelum
 * segmen bukti keras persis lain (kucek/jahitan/pengait/kaki
 * jenjang/jongkok/pilihan warna) yang dicadangkan untuk kalimat
 * yang mengucapkannya. Inilah yang membuat satu kalimat VO bisa
 * dilayani satu potongan panjang mengikuti kalimatnya, bukan
 * fragmen sepanjang segmen inventaris terpendek.
 */
export function rentangBerkesinambungan(
  adegan: AdeganInventaris,
  inventaris: AdeganInventaris[],
  hindari: RentangHindari[] = []
): { mulai: number; selesai: number } {
  const sefootage = inventaris.filter((a) => a.footageId === adegan.footageId);
  // Puncak bukti sudah tampil di jendela slot lain: adegan ini
  // tidak punya kesinambungan baru untuk ditawarkan (anti-ulang).
  if (
    hindari.some(
      (h) =>
        h.footageId === adegan.footageId &&
        adegan.puncak > h.mulai + 0.12 &&
        adegan.puncak < h.selesai - 0.12
    )
  ) {
    return { mulai: adegan.puncak, selesai: adegan.puncak };
  }
  // Gabungkan interval adegan non-terlarang yang bersambungan
  // (celah kecil <= 0,5 dtk dianggap batas frame/rounding) agar
  // jendela berkesinambungan tidak pernah meluber masuk ke celah
  // tidak terindeks (mis. frame transisi/ganti baju/kosong yang
  // tidak masuk inventaris).
  const intervalLayak = sefootage
    .filter((a) => (a.terlarang ?? []).length === 0 && a.selesai > a.mulai)
    .map((a) => ({ mulai: a.mulai, selesai: a.selesai }))
    .sort((a, b) => a.mulai - b.mulai || a.selesai - b.selesai);
  const cakupanBersambung: Array<{ mulai: number; selesai: number }> = [];
  for (const iv of intervalLayak) {
    const akhirList = cakupanBersambung[cakupanBersambung.length - 1];
    if (akhirList && iv.mulai <= akhirList.selesai + 0.5) {
      akhirList.selesai = Math.max(akhirList.selesai, iv.selesai);
    } else {
      cakupanBersambung.push({ mulai: iv.mulai, selesai: iv.selesai });
    }
  }
  const pengurang: Array<{ mulai: number; selesai: number }> = [
    ...sefootage
      .filter((a) => a.id !== adegan.id && (a.terlarang ?? []).length > 0)
      .map((a) => ({ mulai: a.mulai, selesai: a.selesai })),
    ...hindari
      .filter((h) => h.footageId === adegan.footageId)
      .map((h) => ({ mulai: h.mulai, selesai: h.selesai })),
  ];
  // Interval bersih tercakup yang memuat puncak bukti adegan ini.
  let rentang =
    cakupanBersambung.length > 0
      ? cakupanBersambung
      : [{ mulai: adegan.mulai, selesai: adegan.selesai }];
  for (const lain of pengurang) {
    const berikut: Array<{ mulai: number; selesai: number }> = [];
    for (const r of rentang) {
      if (lain.selesai <= r.mulai || lain.mulai >= r.selesai) {
        berikut.push(r);
        continue;
      }
      if (lain.mulai > r.mulai) berikut.push({ mulai: r.mulai, selesai: lain.mulai });
      if (lain.selesai < r.selesai) berikut.push({ mulai: lain.selesai, selesai: r.selesai });
    }
    rentang = berikut;
  }
  const memuatPuncak = rentang.filter(
    (r) => adegan.puncak >= r.mulai - 0.001 && adegan.puncak <= r.selesai + 0.001
  );
  const memuatAdegan = rentang.filter(
    (r) => r.selesai > adegan.mulai + 0.001 && r.mulai < adegan.selesai - 0.001
  );
  const terpilih =
    (memuatPuncak.length ? memuatPuncak : memuatAdegan.length ? memuatAdegan : rentang).sort(
      (a, b) => b.selesai - b.mulai - (a.selesai - a.mulai)
    )[0] ?? { mulai: adegan.mulai, selesai: adegan.selesai };
  let awal = terpilih.mulai;
  let akhir = terpilih.selesai;
  // Batas segmen bukti keras persis lain: kesinambungan berhenti
  // sebelum aksi bukti kalimat lain dimulai (reveal unboxing tidak
  // menerus masuk kucek; slot bahan tidak menerus masuk pengait),
  // kecuali adegan ini sendiri pembawa label persis yang sama.
  for (const lain of sefootage) {
    if (lain.id === adegan.id || (lain.terlarang ?? []).length > 0) continue;
    const labelPersisLain = lain.labelBukti.filter((l) =>
      LABEL_BUKTI_PERSIS.includes(l)
    );
    if (!labelPersisLain.length) continue;
    if (labelPersisLain.every((l) => adegan.labelBukti.includes(l))) continue;
    if (lain.mulai >= adegan.selesai - 0.12 && lain.mulai < akhir) {
      akhir = Math.max(adegan.mulai, lain.mulai);
    } else if (
      lain.mulai > adegan.mulai + 0.12 &&
      lain.selesai < adegan.selesai - 0.12 &&
      lain.mulai < akhir
    ) {
      // Segmen bukti keras anak di dalam unit induk panjang:
      // jendela induk berhenti sebelum aksi anak itu.
      akhir = Math.max(adegan.mulai, lain.mulai);
    }
    if (lain.selesai <= adegan.mulai + 0.12 && lain.selesai > awal) {
      awal = Math.min(adegan.selesai, lain.selesai);
    }
  }
  if (akhir < awal) akhir = awal;
  return { mulai: awal, selesai: akhir };
}

/** Panjang rentang berkesinambungan (yang benar-benar bisa dirender satu potongan). */
export function panjangBerkesinambungan(
  adegan: AdeganInventaris,
  inventaris: AdeganInventaris[],
  hindari: RentangHindari[] = []
): number {
  const r = rentangBerkesinambungan(adegan, inventaris, hindari);
  return Math.max(0, r.selesai - r.mulai);
}

/**
 * Jendela final sepanjang `panjang` sedekat mungkin ke
 * `mulaiDiinginkan`, utuh di dalam satu rentang bersih. Bila tidak
 * ada rentang bersih yang muat, jendela dipersingkat ke rentang
 * bersih yang memuat puncak bukti (slotnya dipecah perencana ke
 * cutaway berikutnya, bukan perpanjangan masuk kosong/ekor dan
 * bukan putar-mundur).
 */
export function hitungJendelaBersih(params: {
  adegan: AdeganInventaris;
  inventaris: AdeganInventaris[];
  panjang: number;
  mulaiDiinginkan: number;
  /** G19: jendela slot lain yang tidak boleh ditimpa. */
  hindari?: RentangHindari[];
  /** G19: detik puncak bukti; jendela dipersingkat tetap memuatnya. */
  puncak?: number | null;
  /** G19: utamakan rentang bersih sesudah detik ini (urutan maju). */
  setelah?: number | null;
}): { mulai: number; selesai: number; dipersingkat: boolean } {
  const { adegan, inventaris } = params;
  const panjang = Math.max(0.01, params.panjang);
  const bersih = rentangBersihAdegan(adegan, inventaris, params.hindari ?? []);
  if (bersih.length === 0) {
    const mulai = Math.min(
      Math.max(params.mulaiDiinginkan, adegan.mulai),
      Math.max(adegan.mulai, adegan.selesai - panjang)
    );
    return { mulai, selesai: mulai + panjang, dipersingkat: false };
  }
  let muat = bersih.filter((r) => r.selesai - r.mulai >= panjang - 0.001);
  if (params.setelah != null) {
    const sesudah = muat
      .filter(
        (r) =>
          r.selesai - Math.max(r.mulai, params.setelah!) >= panjang - 0.001
      )
      .sort((a, b) => a.mulai - b.mulai);
    if (sesudah.length) {
      // Aksi berikutnya paling awal sesudah jendela sebelumnya,
      // bukan rentang jauh yang kebetulan dekat puncak lama.
      const r = sesudah[0];
      const mulai = Math.max(r.mulai, params.setelah!);
      return { mulai, selesai: mulai + panjang, dipersingkat: false };
    }
  }
  if (muat.length > 0) {
    let terbaik: { mulai: number; geser: number } | null = null;
    for (const r of muat) {
      const mulai = Math.min(
        Math.max(params.mulaiDiinginkan, r.mulai),
        r.selesai - panjang
      );
      const geser = Math.abs(mulai - params.mulaiDiinginkan);
      if (!terbaik || geser < terbaik.geser) terbaik = { mulai, geser };
    }
    return {
      mulai: terbaik!.mulai,
      selesai: terbaik!.mulai + panjang,
      dipersingkat: false,
    };
  }
  // Dipersingkat: utamakan rentang bersih yang memuat puncak bukti
  // (momen kata kunci tetap tampil), lalu yang terpanjang, lalu
  // yang terdekat ke mulai diinginkan. Jendela diambil dari awal
  // aksi menuju puncak, bukan ekor rentang.
  const puncak = params.puncak ?? null;
  const terpilih = [...bersih].sort((a, b) => {
    const memuatPuncak = (r: { mulai: number; selesai: number }) =>
      puncak !== null && puncak >= r.mulai && puncak <= r.selesai ? 0 : 1;
    return (
      memuatPuncak(a) - memuatPuncak(b) ||
      b.selesai - b.mulai - (a.selesai - a.mulai) ||
      Math.abs(a.mulai - params.mulaiDiinginkan) -
        Math.abs(b.mulai - params.mulaiDiinginkan)
    );
  })[0];
  return {
    mulai: terpilih.mulai,
    selesai: terpilih.selesai,
    dipersingkat: true,
  };
}

/** Tuntutan bahan/detail yang dibuktikan uji kucek. */
const TUNTUTAN_BAHAN = [
  'detail_bahan',
  'anti_kusut',
  'nama_bahan',
  'kain_tebal',
  'detail_tekstur',
  'kain_halus',
  'kain_melar',
];

interface KonteksReservasi {
  adaTuntutanWarna: boolean;
  adaTuntutanBahan: boolean;
  /** G19 audit: label bukti persis yang dibutuhkan slot keras lain. */
  labelKerasDibutuhkan?: Set<string>;
}

function layakUntukSlot(
  slot: SlotKerja,
  adegan: AdeganInventaris,
  reservasi: KonteksReservasi = { adaTuntutanWarna: false, adaTuntutanBahan: false },
  opsi: { revealPertama?: boolean } = {}
): boolean {
  // G22 R6: reservasi label lain (pilihan warna/uji kucek/bukti
  // persis) tidak boleh mengeluarkan satu-satunya kemasan utuh
  // dari pool reveal pertama hanya karena unit kemasan nyata
  // berlabel kaya sekaligus. Reveal pertama adalah gerbang
  // terpenting sesudah Hook; label tumpang tindihnya tetap bisa
  // melayani slot lain lewat adegan lain/flag jujur.
  const lewatiReservasi =
    Boolean(opsi.revealPertama) &&
    adegan.labelBukti.includes(LABEL_KEMASAN_UTUH);
  if ((adegan.terlarang ?? []).length > 0) return false;
  // Kemasan reveal tidak dibocorkan di hook dan tidak dipakai ulang
  // di luar slot merek.
  // G21: kemasan utuh dicadangkan untuk reveal. Slot reveal tanpa
  // nama merek terdeteksi (transkrip huruf kecil / merek brief
  // kosong) tetap slot reveal pertama dan wajib boleh memakai
  // kemasan utuh — larangan lama hanya untuk reveal_merek membuat
  // reveal kemasan hilang terganti unboxing/visual lain (regresi
  // G20). Alokasi berfase memastikan slot merek mengambilnya dulu
  // bila ada; anti-ulang mencegah pemakaian kedua.
  if (
    adegan.labelBukti.includes(LABEL_KEMASAN_UTUH) &&
    slot.peran !== 'reveal_merek' &&
    slot.peran !== 'reveal_lanjutan'
  ) {
    return false;
  }
  // Gelombang 16A: pembukti langka momen kunci dicadangkan untuk
  // slot yang mengucapkannya. Adegan pilihan warna tidak dicuri
  // hook/slot lunak sebelum CTA variasi warna; adegan uji kucek
  // tidak dicuri slot lain sebelum slot bahan/detail. Reservasi
  // hanya berlaku bila tuntutannya memang ada di skrip ini, jadi
  // footage tetap bisa dipakai pendukung bila tidak diucapkan.
  const idTuntutan = slot.tuntutan.map((t) => t.id);
  if (
    !lewatiReservasi &&
    reservasi.adaTuntutanWarna &&
    adegan.labelBukti.includes('pilihan_warna') &&
    !idTuntutan.some((id) =>
      ['pilihan_warna', 'warna_disebut', 'gestur_keranjang'].includes(id)
    )
  ) {
    return false;
  }
  if (
    !lewatiReservasi &&
    reservasi.adaTuntutanBahan &&
    adegan.labelBukti.includes('uji_kucek') &&
    !idTuntutan.some((id) => TUNTUTAN_BAHAN.includes(id))
  ) {
    return false;
  }
  // G19 audit frame-g19: bukti keras persis (jahitan, pengait,
  // kaki jenjang, jongkok, kucek, warna) tidak dicuri slot lunak/
  // hook/tampil generik sebelum slot yang mengucapkannya. Adegan
  // pengait yang juga berlabel jahitan tetap boleh untuk slot
  // jahitan (label pertamanya dibutuhkan slot itu).
  if (!lewatiReservasi && reservasi.labelKerasDibutuhkan?.size) {
    const labelSlotIni = new Set(
      slot.tuntutan
        .filter((t) => t.kekuatan === 'keras')
        .flatMap((t) => t.labelBukti)
    );
    const labelPersisAdegan = adegan.labelBukti.filter((l) =>
      LABEL_BUKTI_PERSIS.includes(l)
    );
    if (
      labelSlotIni.size === 0 &&
      labelPersisAdegan.some((l) =>
        reservasi.labelKerasDibutuhkan!.has(l)
      )
    ) {
      return false;
    }
  }
  // G19: slot bahan tidak diisi presentasi demo jarak jauh
  // (hanger/dipegang/dipakai model) walau label heuristiknya
  // detail_bahan. Bahan dibuktikan detail dekat kain/kucek;
  // presentasi utuh hanya pendukung terakhir bila tidak ada
  // detail sama sekali — dan itu pun bukan lewat gerbang ini
  // selama reservasi bahan aktif dan adegan detail tersedia
  // di inventaris (diperiksa pemanggil lewat pool; di sini
  // gerbangnya tegas untuk keadaan presentasi demo).
  if (
    idTuntutan.some((id) => TUNTUTAN_BAHAN.includes(id)) &&
    adegan.sumber === 'demo' &&
    (adegan.keadaanProduk === 'dipegang_model' ||
      adegan.keadaanProduk === 'dipakai_model') &&
    !adegan.labelBukti.includes('uji_kucek')
  ) {
    return false;
  }
  return true;
}


/* ------------------------------------------------------------------ */
/* Variasi terkendali berbenih (Gelombang 17)                          */
/* ------------------------------------------------------------------ */

interface KonteksVariasi {
  aktif: boolean;
  benih: string;
  indeks: number;
  sebelumnya: TandaVariasiSebelumnya[];
  lintasVideo: boolean;
}

function normalisasiVariasi(
  opsi: OpsiVariasiPerencana | null | undefined
): KonteksVariasi {
  const benih = opsi?.benih != null ? String(opsi.benih) : '';
  const indeks = Math.max(0, Math.floor(Number(opsi?.indeks || 0)));
  const sebelumnya = (opsi?.sebelumnya ?? []).filter(
    (t) => t && (t.adeganId || t.footageId || t.videoFile)
  );
  const lintasVideo = Boolean(opsi?.lintasVideo);
  return {
    // Tanpa benih/indeks/tanda sebelumnya hasil kanonis persis
    // seperti sebelum G17 (regresi varian pertama tidak berubah).
    aktif: benih !== '' || indeks > 0 || sebelumnya.length > 0,
    benih: benih || (indeks > 0 ? `variasi-${indeks}` : ''),
    indeks,
    sebelumnya,
    lintasVideo,
  };
}

/** Hash deterministik 0..1 dari benih variasi (FNV-1a). */
function hashVariasi(teks: string): number {
  let h = 2166136261;
  for (let i = 0; i < teks.length; i++) {
    h ^= teks.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/**
 * Tanda variasi dari satu slot rencana server/lokal yang sudah jadi.
 * Membaca metadata perencana_baru bila ada (adegan_id/footage_id/
 * peran persis inventaris), selain itu video_id + jendela sumber.
 * Dipakai antrean server+lokal mengumpulkan pilihan versi terdahulu.
 */
export function tandaVariasiDariSlotRencana(
  slot: Record<string, any>
): TandaVariasiSebelumnya {
  const pb = (slot?.perencana_baru ?? {}) as Record<string, any>;
  const mulai = Number(slot?.sumber_mulai);
  const durasi = Number(slot?.sumber_durasi);
  const videoFile =
    typeof slot?.video_file === 'string' && slot.video_file.trim()
      ? slot.video_file.trim()
      : null;
  return {
    peran: pb.peran ?? null,
    mulaiTimeline:
      slot?.mulai != null && Number.isFinite(Number(slot.mulai))
        ? Number(slot.mulai)
        : null,
    adeganId: pb.adegan_id ?? null,
    footageId:
      pb.footage_id ??
      (slot?.video_id != null ? `v${slot.video_id}` : null),
    ...(videoFile ? { videoFile } : {}),
    jendelaMulai: Number.isFinite(mulai) ? mulai : null,
    jendelaSelesai:
      Number.isFinite(mulai) && Number.isFinite(durasi)
        ? mulai + durasi
        : null,
  };
}

function tandaCocokSlot(
  tanda: TandaVariasiSebelumnya,
  slot: { klausaId: string; peran: string; mulai: number }
): boolean {
  if (tanda.peran && tanda.peran !== slot.peran) return false;
  if (tanda.klausaId && tanda.klausaId !== slot.klausaId) return false;
  if (tanda.mulaiTimeline != null) {
    // Struktur slot tempo napas deterministik antar-variasi, jadi
    // detik mulai timeline + peran menandai slot yang sama — juga
    // membedakan sub-slot satu klausa (dua potongan hook).
    return Math.abs(tanda.mulaiTimeline - slot.mulai) < 0.6;
  }
  return Boolean(tanda.peran || tanda.klausaId);
}

/** Adegan ini adalah pilihan tanda sebelumnya (id sama, atau
 *  jendela sebelumnya utuh di dalam adegan ini di footage sama —
 *  baik cocok lewat footageId maupun nama file lintas video batch). */
function adeganAdalahTanda(
  adegan: AdeganInventaris,
  tanda: TandaVariasiSebelumnya
): boolean {
  if (tanda.adeganId && tanda.adeganId === adegan.id && (!tanda.videoFile || !adegan.footageFile || tanda.videoFile.toLowerCase() === adegan.footageFile.toLowerCase())) {
    return true;
  }
  const sameFootage =
    (tanda.videoFile &&
      adegan.footageFile &&
      tanda.videoFile.toLowerCase() === adegan.footageFile.toLowerCase()) ||
    (!tanda.videoFile && tanda.footageId === adegan.footageId) ||
    (tanda.footageId === adegan.footageId && !adegan.footageFile);
  if (
    sameFootage &&
    tanda.jendelaMulai != null &&
    tanda.jendelaSelesai != null &&
    tanda.jendelaSelesai > tanda.jendelaMulai
  ) {
    const tumpang =
      Math.min(adegan.selesai, tanda.jendelaSelesai) -
      Math.max(adegan.mulai, tanda.jendelaMulai);
    return tumpang >= 0.6 * (tanda.jendelaSelesai - tanda.jendelaMulai);
  }
  return false;
}

interface KandidatVariasi {
  adegan: AdeganInventaris;
  tingkat: number;
  skor: number;
  terbuktiKeras: number;
  pendukungKeras: number;
  statusKeras: StatusBuktiKataKunci[];
  /** G22: rentang bersih berkesinambungan yang bisa dirender. */
  panjangBersih?: number;
}

/**
 * Kelas setara-pakem: kandidat yang boleh menggantikan pilihan
 * terbaik demi variasi TANPA menurunkan bukti. Tingkat slot, jumlah
 * kata kunci keras terbukti lalu pendukung, bukti persis momen
 * kunci (kucek/pilihan warna/gestur/kemasan utuh) dan label bukti
 * pertama tuntutan keras yang terbukti tidak boleh turun; skor
 * keseluruhan hanya boleh di bawah terbaik sejauh delta peran
 * (kualitas/durasi/durasi adegan tetap wajar). Reveal lanjutan
 * deltanya dalam detik urutan unboxing (skornya kronologis),
 * sehingga rangkaian membuka -> produk utuh tidak diloncat jauh.
 */
function kelasSetaraPakem(
  slot: SlotKerja,
  kandidat: KandidatVariasi[],
  kategori: string | null
): KandidatVariasi[] {
  if (kandidat.length === 0) return kandidat;
  const terbaik = kandidat[0];
  const keras = slot.tuntutan.filter((t) => t.kekuatan === 'keras');
  const idTuntutan = keras.map((t) => t.id);
  const labelPersisWajib: string[] = [];
  if (
    terbaik.adegan.labelBukti.includes('uji_kucek') &&
    idTuntutan.some((id) => TUNTUTAN_BAHAN.includes(id))
  ) {
    labelPersisWajib.push('uji_kucek');
  }
  if (
    terbaik.adegan.labelBukti.includes('pilihan_warna') &&
    idTuntutan.some((id) =>
      ['pilihan_warna', 'warna_disebut', 'gestur_keranjang'].includes(id)
    )
  ) {
    labelPersisWajib.push('pilihan_warna');
  }
  if (
    terbaik.adegan.labelBukti.includes('gestur_keranjang') &&
    idTuntutan.includes('gestur_keranjang')
  ) {
    labelPersisWajib.push('gestur_keranjang');
  }
  if (
    slot.peran === 'reveal_merek' ||
    (slot.peran === 'reveal_lanjutan' &&
      terbaik.adegan.labelBukti.includes(LABEL_KEMASAN_UTUH))
  ) {
    labelPersisWajib.push(LABEL_KEMASAN_UTUH);
  }
  const labelPertamaWajib = keras
    .filter(
      (t, i) =>
        terbaik.statusKeras[i] === 'terbukti' &&
        t.labelBukti[0] &&
        terbaik.adegan.labelBukti.includes(t.labelBukti[0])
    )
    .map((t) => t.labelBukti[0]);
  const deltaSkor =
    slot.peran === 'hook'
      ? 40
      : slot.peran === 'reveal_merek'
        ? 35
        : slot.peran === 'reveal_lanjutan'
          ? 80
          : keras.length === 0
            ? // Slot lunak/pendukung: urutan pendukung memang yang
              // divariasikan; tingkat pendukungnya tetap dijaga,
              // delta lebih longgar dari slot kata kunci keras.
              70
            : 45;
  void kategori;
  return kandidat.filter((k) => {
    if (k.tingkat !== terbaik.tingkat) return false;
    // Hook pakemnya presentasi menarik penghenti scroll (dijaga
    // skorMenarik/sumber di bawah), bukan hitungan kata kunci
    // masalah yang kebetulan terbukti di satu adegan hook.
    if (slot.peran !== 'hook') {
      if (k.terbuktiKeras < terbaik.terbuktiKeras) return false;
      if (
        k.terbuktiKeras === terbaik.terbuktiKeras &&
        k.pendukungKeras < terbaik.pendukungKeras
      ) {
        return false;
      }
    }
    if (k.skor < terbaik.skor - deltaSkor) return false;
    // G22 T6: yang dibandingkan RENTANG BERSIH berkesinambungan,
    // bukan panjang segmen inventaris — segmen induk panjang yang
    // bersihnya dipotong kosong tidak lebih baik dari segmen
    // pendek yang bersih penuh, dan reveal lanjutan tidak lagi
    // dikecualikan dari pengaman panjang (Variasi 2 berpotongan
    // pendek padahal V1 tidak).
    const durasiSlot = slot.selesai - slot.mulai;
    const bersihTerbaik =
      terbaik.panjangBersih ??
      terbaik.adegan.selesai - terbaik.adegan.mulai;
    const bersihKandidat =
      k.panjangBersih ?? k.adegan.selesai - k.adegan.mulai;
    if (
      bersihTerbaik >= durasiSlot / FAKTOR_SLOWMO_TAK_TERLIHAT &&
      bersihKandidat < durasiSlot / FAKTOR_SLOWMO_TAK_TERLIHAT &&
      bersihKandidat < bersihTerbaik - 0.05
    ) {
      return false;
    }
    if (!labelPersisWajib.every((l) => k.adegan.labelBukti.includes(l))) {
      return false;
    }
    if (
      slot.peran !== 'hook' &&
      !labelPertamaWajib.every((l) => k.adegan.labelBukti.includes(l))
    ) {
      return false;
    }
    if (slot.peran === 'hook') {
      // Bahasa hook arufi tetap: presentasi demo menarik penghenti
      // scroll, bukan close-up detail yang kebetulan setara skor.
      if (
        (terbaik.adegan.skorMenarik ?? 0) >= 6 &&
        (k.adegan.skorMenarik ?? 0) <
          Math.max(6, (terbaik.adegan.skorMenarik ?? 0) - 2)
      ) {
        return false;
      }
      if (terbaik.adegan.sumber === 'demo' && k.adegan.sumber === 'detail') {
        return false;
      }
    }
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* Perencana utama                                                     */
/* ------------------------------------------------------------------ */

export function rencanakanBaru(input: InputPerencanaBaru): HasilPerencanaBaru {
  const kategori = input.kategori ?? 'celana';
  const variasi = normalisasiVariasi(input.variasi);
  const inventaris = [...(input.inventaris ?? [])].sort(
    (a, b) => a.footageId.localeCompare(b.footageId) || a.mulai - b.mulai || a.id.localeCompare(b.id)
  );
  // Layak = bukan terlarang dan masih punya rentang bersih yang
  // bisa dirender (unit induk yang seluruhnya tertutup segmen
  // kosong anaknya tidak layak walau labelnya positif).
  const layak = inventaris.filter(
    (a) =>
      (a.terlarang ?? []).length === 0 &&
      rentangBersihAdegan(a, inventaris).some(
        (r) => r.selesai - r.mulai >= Math.min(0.3, a.selesai - a.mulai)
      )
  );

  const klausaList = input.klausa ?? [];
  // G22 R3: merek dideteksi SEKALI terpusat dari seluruh klausa VO
  // + merek terbaca kemasan inventaris, sama untuk server/lokal.
  // Dulu tiap klausa mencari pola sempit sendiri dan jalur server
  // hanya mengandalkan nama produk, sehingga "namanya Riliza" /
  // "ini Riliza" / transkrip huruf kecil kehilangan gerbang reveal.
  const merekTerdeteksi = deteksiMerekTerpusat({
    teksList: klausaList.map((k) => k.teks),
    merekBrief: input.merek ?? null,
    merekTerbacaList: inventaris.map((a) => a.merekTerbaca),
  });
  const tuntutanPerKlausa = klausaList.map((klausa) =>
    tuntutanKlausa(klausa, kategori, merekTerdeteksi)
  );
  // Tempo napas dulu: kalimat jembatan satu tarikan isi bergabung
  // dengan kalimat sebelumnya sebelum slot dibentuk.
  const efektif = gabungKlausaTempo(
    klausaList,
    tuntutanPerKlausa,
    layak,
    kategori
  );
  // Anggaran hook: potongan cepat bergantian, tetapi tidak sampai
  // membuat slot isi kehabisan adegan (mode satu footage sempit).
  const slotNonHook = efektif.reduce(
    (n, e) =>
      n +
      (adalahHook(e.klausa, e.indeks, e.tuntutan)
        ? 0
        : bentukSlot(e.klausa, e.indeks, e.tuntutan, layak, kategori, {
            gabungan: e.gabungan,
            potonganAsal: e.potonganAsal,
          }).length),
    0
  );
  const adeganUntukHook = layak.filter(
    (a) => !a.labelBukti.includes(LABEL_KEMASAN_UTUH)
  ).length;
  const jumlahHook = Math.max(
    1,
    Math.min(2, adeganUntukHook - slotNonHook + 1)
  );
  const slotKerja: SlotKerja[] = [];
  efektif.forEach((e) => {
    slotKerja.push(
      ...bentukSlot(e.klausa, e.indeks, e.tuntutan, layak, kategori, {
        jumlahHook,
        gabungan: e.gabungan,
        potonganAsal: e.potonganAsal,
      })
    );
  });

  // Alokasi global berfase: merek -> reveal lanjutan -> keras
  // berpembukti -> keras celah (pendukung) -> hook -> lunak.
  // Di dalam fase: urutan klausa. Pembukti langka dicadangkan untuk
  // slot yang membutuhkannya sebelum slot lain sempat mencurinya.
  const terpakai = new Set<string>();
  // G19: anti-ulang berbasis JENDELA final, bukan rentang unit.
  // Unit induk panjang (unboxing 3,5-40) yang jendelanya hanya
  // 5-11,7 tidak lagi memblokir anak kucek 28-36 di dalam
  // rentangnya; yang dilarang adalah jendela yang menimpa jendela
  // terpakai >0,12 dtk (adegan yang sama tampil dua kali).
  const jendelaTerpakai: RentangHindari[] = [];
  const hitungJendelaSlot = (
    slot: SlotKerja,
    adegan: AdeganInventaris
  ): { mulai: number; selesai: number } => {
    const durasiSlot = slot.selesai - slot.mulai;
    const jangkarUtama =
      slot.tuntutan.find((t) => t.dinamisMerek)?.detikJangkar ??
      slot.tuntutan.find(
        (t) =>
          t.kekuatan === 'keras' &&
          nilaiTuntutan(t, adegan, kategori, slot.klausa.segmen ?? null) ===
            'terbukti'
      )?.detikJangkar ??
      slot.tuntutan.find((t) => t.kekuatan === 'keras')?.detikJangkar ??
      null;
    const offsetPuncak =
      jangkarUtama !== null
        ? Math.min(Math.max(jangkarUtama - slot.mulai, 0), durasiSlot)
        : durasiSlot / 2;
    // G20: jendela satu potongan mengikuti kalimatnya. Bila segmen
    // adegan sendiri muat, jendela tetap di dalam segmen itu
    // (puncak bukti mendarat saat kata kunci diucapkan). Bila
    // kalimat lebih panjang dari segmennya, jendela menerus maju
    // kronologis dalam rentang berkesinambungan footage yang sama
    // (unboxing kemasan -> membuka -> terlipat; kucek -> bentang
    // lanjutan) sampai sebelum kosong/bukti keras lain, bukan
    // dipecah jadi fragmen cutaway dan bukan putar-mundur/beku.
    const rentang = rentangBerkesinambungan(
      adegan,
      inventaris,
      jendelaTerpakai
    );
    const panjangRentang = rentang.selesai - rentang.mulai;
    if (panjangRentang < durasiSlot - 0.001) {
      // Footage bersih berkesinambungan memang lebih pendek dari
      // kalimat: jendela = seluruh rentang bersih itu; pecahan
      // lanjutan di batas frasa/kalimat VO ditangani di bawah.
      return { mulai: rentang.mulai, selesai: rentang.selesai };
    }
    let mulaiDiinginkan: number;
    if (slot.peran === 'reveal_merek' || slot.peran === 'reveal_lanjutan') {
      // Reveal mulai dari pertama produk dalam kemasan
      // diperlihatkan, lalu tahapan membukanya berjalan satisfying
      // sampai produk tampak. Bila nama merek baru diucapkan
      // sesudah segmen kemasan berakhir, mulai digeser lebih awal
      // dalam rentang bersih agar saat merek diucapkan kemasan
      // berisi masih tampil.
      mulaiDiinginkan = adegan.mulai;
      if (
        jangkarUtama !== null &&
        mulaiDiinginkan + offsetPuncak > adegan.selesai
      ) {
        mulaiDiinginkan = Math.max(
          rentang.mulai,
          adegan.selesai - offsetPuncak
        );
      }
      // G22 R8 invariant jendela reveal: puncak kemasan wajib di
      // dalam jendela, kemasan berisi tampil saat merek diucapkan,
      // dan puncak tidak mendarat jauh sesudah jangkar merek.
      // Mulai dari kemasan pertama diperlihatkan tetap utama
      // (puncak boleh mendahului jangkar selama kemasan masih
      // tampil saat merek diucapkan — menggeser mulai maju justru
      // memotong awal kemasan); hanya bila puncak lewat jauh
      // sesudah jangkar, mulai digeser lebih awal di rentang bersih.
      if (
        jangkarUtama !== null &&
        slot.peran === 'reveal_merek' &&
        adegan.selesai - adegan.mulai <= 4.0
      ) {
        const puncakTimeline =
          slot.mulai + (adegan.puncak - mulaiDiinginkan);
        if (puncakTimeline > jangkarUtama + 0.6) {
          mulaiDiinginkan = Math.max(
            rentang.mulai,
            adegan.puncak - (jangkarUtama + 0.6 - slot.mulai)
          );
        }
      }
    } else if (adegan.selesai - adegan.mulai >= durasiSlot) {
      mulaiDiinginkan = Math.min(
        Math.max(adegan.puncak - offsetPuncak, adegan.mulai),
        adegan.selesai - durasiSlot
      );
    } else {
      // Segmen pendek, kalimat panjang: puncak bukti tetap
      // mendarat di jangkarnya, jendela menerus kronologis.
      mulaiDiinginkan = adegan.puncak - offsetPuncak;
    }
    if (
      slot.jendelaSetelah?.footageId === adegan.footageId &&
      mulaiDiinginkan < slot.jendelaSetelah.detik
    ) {
      mulaiDiinginkan = slot.jendelaSetelah.detik;
    }
    const mulai = Math.min(
      Math.max(mulaiDiinginkan, rentang.mulai),
      rentang.selesai - durasiSlot
    );
    return { mulai, selesai: mulai + durasiSlot };
  };
  const reservasi: KonteksReservasi = {
    adaTuntutanWarna: slotKerja.some((s) =>
      s.tuntutan.some((t) => t.id === 'pilihan_warna')
    ),
    adaTuntutanBahan: slotKerja.some((s) =>
      s.tuntutan.some((t) => TUNTUTAN_BAHAN.includes(t.id))
    ),
    labelKerasDibutuhkan: new Set(
      slotKerja.flatMap((s) =>
        s.tuntutan
          .filter((t) => t.kekuatan === 'keras')
          .flatMap((t) => t.labelBukti)
      )
    ),
  };
  // Di dalam satu fase, slot berpembukti paling langka dialokasikan
  // dulu: pengait pinggang (satu pembukti) tidak boleh dicuri slot
  // jahitan generik yang pembuktinya banyak, walau jahitan diucapkan
  // lebih dulu. Urutan klausa tetap penentu di antara yang setara.
  const jumlahPembukti = (slot: SlotKerja): number => {
    const keras = slot.tuntutan.filter((t) => t.kekuatan === 'keras');
    if (!keras.length) return Number.POSITIVE_INFINITY;
    return layak.filter(
      (a) =>
        layakUntukSlot(slot, a, reservasi) &&
        keras.some(
          (t) =>
            nilaiTuntutan(t, a, kategori, slot.klausa.segmen ?? null) ===
            'terbukti'
        )
    ).length;
  };
  const pembuktiPerSlot = new Map(slotKerja.map((s) => [s, jumlahPembukti(s)]));
  const prioritasSlot = (slot: SlotKerja): number =>
    Math.max(0, ...slot.tuntutan.map((t) => t.prioritas || 0));
  const urutAlokasi = [...slotKerja].sort(
    (a, b) =>
      a.fase - b.fase ||
      // Reveal lanjutan dialokasikan kronologis agar urutan
      // unboxing membuka -> produk utuh tidak terbalik oleh
      // kelangkaan pembukti potongan kedua.
      (a.fase === 1 ? a.mulai - b.mulai : 0) ||
      (pembuktiPerSlot.get(a) ?? 0) - (pembuktiPerSlot.get(b) ?? 0) ||
      // Setara langka: tuntutan berprioritas lebih tinggi dulu
      // (kaki jenjang 85 mengalahkan slim fit 80 memperebutkan
      // satu-satunya shot model kaki penuh).
      prioritasSlot(b) - prioritasSlot(a) ||
      a.mulai - b.mulai
  );
  // G22 pakem 8: mode pasangan ditentukan pilihan pengguna /
  // inventaris mentah kedua sumber, BUKAN adegan yang kebetulan
  // layak. Dulu satu sisi yang seluruhnya gugur label/terlarang
  // membuat mesin diam-diam menganggap ini bukan pasangan:
  // gerbang keseimbangan mati tanpa pelanggaran, padahal input
  // pengguna lengkap. Sekarang sumber hilang = pelanggaran
  // terlihat dengan sebabnya (verifikasi akhir).
  const pasangan =
    input.modePasangan ??
    (inventaris.some((a) => a.sumber === 'demo') &&
      inventaris.some((a) => a.sumber === 'detail'));
  const adaSlotRevealMerek = slotKerja.some(
    (x) => x.peran === 'reveal_merek'
  );
  const mulaiRevealPertama = Math.min(
    ...slotKerja
      .filter((x) => x.peran === 'reveal_merek' || x.peran === 'reveal_lanjutan')
      .map((x) => x.mulai),
    Number.POSITIVE_INFINITY
  );
  for (const slot of urutAlokasi) {
    // G22 R1: slot reveal pertama ditentukan SEBELUM pool
    // dipersempit. Bug urutan lama: reveal_lanjutan dulu
    // dipersempit ke label unboxing (tanpa kemasan_utuh_bermerek),
    // baru gerbang reveal pertama mencari kemasan di pool yang
    // sudah tidak memuatnya — kemasan berlabel murni terbuang.
    const slotRevealPertama =
      slot.peran === 'reveal_merek' ||
      (slot.peran === 'reveal_lanjutan' &&
        !adaSlotRevealMerek &&
        Math.abs(slot.mulai - mulaiRevealPertama) < 0.001);
    // Anti-ulang nyata (G19): id sama tidak dipakai ulang di
    // alokasi utama, dan kandidat wajib masih punya rentang bersih
    // yang tidak menimpa jendela terpakai. Rentang unit yang
    // tumpang tindih (induk vs anak carve) boleh, selama jendela
    // finalnya berbeda adegan.
    let pool = layak.filter(
      (a) =>
        layakUntukSlot(slot, a, reservasi, {
          revealPertama: slotRevealPertama,
        }) &&
        panjangBerkesinambungan(a, inventaris, jendelaTerpakai) >= 0.35
    );
    const poolBelumTerpakai = pool.filter((a) => !terpakai.has(a.id));
    // Reveal lanjutan boleh melanjutkan unit unboxing yang sama
    // dengan jendela berbeda hanya bila tidak ada adegan unboxing
    // belum-terpakai berikutnya; kalau ada, urutan maju ke adegan
    // itu (membuka -> terlipat), bukan mengulang unit membuka.
    const adaUnboxingBaru = poolBelumTerpakai.some(
      (a) =>
        a.labelBukti.includes('unboxing_dibuka') ||
        a.labelBukti.includes('kemasan_ditunjukkan')
    );
    const adaPembuktiKerasBaru = poolBelumTerpakai.some((a) =>
      slot.tuntutan
        .filter((t) => t.kekuatan === 'keras')
        .some((t) => t.labelBukti.some((l) => a.labelBukti.includes(l)))
    );
    pool =
      slot.peran === 'reveal_lanjutan' &&
      !adaUnboxingBaru &&
      !adaPembuktiKerasBaru
        ? pool
        : poolBelumTerpakai;
    // G21+G22 gerbang keras reveal (pakem 4): slot reveal pertama
    // — slot merek, atau slot reveal lanjutan pertama bila nama
    // merek tidak terdeteksi — wajib diisi kemasan utuh berisi
    // bermerek selama shot itu ada di footage mana pun. Gerbang
    // ini berjalan SEBELUM penyempitan unboxing reveal lanjutan
    // (R1). Berjenjang: kemasan berisi merek cocok > kemasan
    // berisi (merek terbaca beda/tidak terbaca, terflag) >
    // unboxing > pendukung generik (terflag di verifikasi akhir).
    // Produk yang sudah dipakai model bukan kemasan berisi walau
    // labelnya kemasan.
    if (slotRevealPertama) {
      const kemasanBerisi = pool.filter(
        (a) =>
          a.labelBukti.includes(LABEL_KEMASAN_UTUH) &&
          a.keadaanProduk !== 'dipakai_model'
      );
      if (kemasanBerisi.length > 0) {
        const cocokMerek = merekTerdeteksi
          ? kemasanBerisi.filter((a) =>
              apakahMerekCocokFuzzy(a.merekTerbaca, merekTerdeteksi)
            )
          : [];
        pool = cocokMerek.length > 0 ? cocokMerek : kemasanBerisi;
        if (
          merekTerdeteksi &&
          cocokMerek.length === 0 &&
          kemasanBerisi.some((a) => a.merekTerbaca)
        ) {
          slot.flagTambahan = [
            ...(slot.flagTambahan ?? []),
            `Merek terbaca pada kemasan (${kemasanBerisi
              .map((a) => a.merekTerbaca)
              .filter(Boolean)
              .join(', ')}) tidak cocok dengan merek yang diucapkan (${merekTerdeteksi}); periksa footage kemasan bermerek ${merekTerdeteksi}.`,
          ];
        }
      } else {
        const unboxing = pool.filter((a) =>
          a.labelBukti.some((l) => LABEL_UNBOXING.includes(l))
        );
        if (unboxing.length > 0) pool = unboxing;
      }
    } else if (slot.peran === 'reveal_lanjutan') {
      // Gerbang urutan unboxing sesudah reveal pertama: selama
      // adegan membuka/produk utuh tersedia, bukti generik (demo
      // bentang jumbo) tidak boleh menyela rangkaian reveal.
      // Kemasan utuh murni tidak diulang, TETAPI adegan unboxing_dibuka
      // yang kebetulan juga berlabel kemasan_utuh_bermerek tetap sah
      // untuk meneruskan momen membuka sampai produk tampak jelas.
      const unboxing = pool.filter(
        (a) =>
          a.labelBukti.some((l) => LABEL_UNBOXING.includes(l)) &&
          (!a.labelBukti.includes(LABEL_KEMASAN_UTUH) ||
            a.labelBukti.includes('unboxing_dibuka'))
      );
      if (unboxing.length > 0) pool = unboxing;
    }
    // G21 gerbang Hook mode pasangan (pakem 3+8): Hook adalah
    // peran demo presentasi/model. Close-up detail tidak mencuri
    // Hook hanya karena skor menarik vision-nya lebih tinggi,
    // selama demo punya adegan layak bukan kemasan reveal.
    if (slot.peran === 'hook' && pasangan) {
      const demoHook = pool.filter((a) => a.sumber === 'demo');
      if (demoHook.length > 0) pool = demoHook;
    }
    // G22+Audit: di mode pasangan, slot isi celah/pendukung (fase 3,
    // tanpa kata kunci terbukti) tidak boleh menguras habis footage
    // demo hingga Hook yang belum terisi terpaksa jatuh ke detail.
    if (pasangan && slot.peran === 'isi' && slot.fase === 3) {
      const hookSlotsBelum = slotKerja.filter(
        (s) => s.peran === 'hook' && !s.adegan
      );
      if (hookSlotsBelum.length > 0) {
        const durHookButuh = hookSlotsBelum.reduce(
          (acc, s) => acc + (s.selesai - s.mulai),
          0
        );
        const demoSisa = pool.filter((a) => a.sumber === 'demo');
        const detailSisa = pool.filter((a) => a.sumber === 'detail');
        const durDemoSisa = demoSisa.reduce(
          (acc, a) => acc + panjangBerkesinambungan(a, inventaris, jendelaTerpakai),
          0
        );
        // Cek juga kecukupan durasi bersih agar satu slot isi panjang
        // (4-7 dtk) yang merentang melintasi beberapa unit pendek tidak
        // menguras demo hingga Hook jatuh ke detail.
        if (
          detailSisa.length > 0 &&
          (demoSisa.length <= hookSlotsBelum.length ||
            durDemoSisa - (slot.selesai - slot.mulai) < durHookButuh)
        ) {
          pool = detailSisa;
        }
      }
    }
    // G22 pakem 8: peran sumber reveal/isi adalah gerbang, bukan
    // skor ±90 yang bisa dikalahkan label kaya sumber salah.
    // Selama sumber berperan punya kandidat dengan tingkat bukti
    // setara terbaik pool (terbukti/pendukung sama), pool
    // dipersempit ke sumber itu. Bukti kata kunci yang benar-benar
    // hanya ada di sumber lain tetap menang (celah peran diflag
    // lewat keseimbangan), jadi gerbang ini tidak mengorbankan
    // kata kunci keras demi peran.
    if (pasangan && slot.peran !== 'hook' && !slotRevealPertama) {
      const peranSumber = peranSumberEfektif(slot, layak, kategori);
      if (peranSumber) {
        const tingkatPool = pool.map((a) =>
          skorKandidat(
            slot,
            a,
            kategori,
            panjangBerkesinambungan(a, inventaris, jendelaTerpakai),
            pasangan,
            peranSumber,
            slotRevealPertama
              ? {
                  revealPertama: true,
                  merekTerdeteksi,
                  infoUnboxing: infoKelanjutanUnboxing(
                    a,
                    inventaris,
                    jendelaTerpakai
                  ),
                }
              : undefined
          ).tingkat
        );
        const tingkatTerbaik = Math.max(0, ...tingkatPool);
        const sumberBenar = pool.filter(
          (a, idx) =>
            a.sumber === peranSumber && tingkatPool[idx] >= tingkatTerbaik
        );
        if (sumberBenar.length > 0) pool = sumberBenar;
      }
    }
    const kerasSlot = slot.tuntutan.filter((t) => t.kekuatan === 'keras');
    const kandidat: KandidatVariasi[] = pool
      .map((a) => {
        const statusKeras = kerasSlot.map((t) =>
          nilaiTuntutan(t, a, kategori, slot.klausa.segmen ?? null)
        );
        const panjangBersih = panjangBerkesinambungan(
          a,
          inventaris,
          jendelaTerpakai
        );
        return {
          adegan: a,
          ...skorKandidat(
            slot,
            a,
            kategori,
            panjangBersih,
            pasangan,
            peranSumberEfektif(slot, layak, kategori),
            slotRevealPertama
              ? {
                  revealPertama: true,
                  merekTerdeteksi,
                  infoUnboxing: infoKelanjutanUnboxing(
                    a,
                    inventaris,
                    jendelaTerpakai
                  ),
                }
              : undefined
          ),
          terbuktiKeras: statusKeras.filter((x) => x === 'terbukti').length,
          pendukungKeras: statusKeras.filter((x) => x === 'pendukung').length,
          statusKeras,
          panjangBersih,
        };
      })
      .sort(
        (x, y) =>
          y.skor - x.skor ||
          x.adegan.mulai - y.adegan.mulai ||
          x.adegan.id.localeCompare(y.adegan.id)
      );
    let terpilih = kandidat[0]?.adegan ?? null;
    slot.variasiAlternatifTersedia = false;
    if (variasi.aktif && kandidat.length > 0) {
      // Variasi hanya memilih di dalam kelas setara-pakem: bukti
      // kata kunci tidak pernah turun demi beda. Di dalam kelas,
      // pilihan variasi sebelumnya untuk slot ini dihindari,
      // pilihan sebelumnya di slot lain dikenai penalti ringan
      // (susunan keseluruhan ikut berubah), dan benih memberi
      // jitter deterministik kecil di antara kandidat setara.
      const kelas = kelasSetaraPakem(slot, kandidat, kategori);
      const tandaSlot = variasi.aktif
        ? variasi.sebelumnya.filter((t) =>
            tandaCocokSlot(t, {
              klausaId: slot.klausa.id,
              peran: slot.peran,
              mulai: slot.mulai,
            })
          )
        : [];
      const adalahPilihanSlotSebelumnya = (a: AdeganInventaris): boolean =>
        tandaSlot.some((t) => adeganAdalahTanda(a, t));
      const adalahPilihanSebelumnya = (a: AdeganInventaris): boolean =>
        variasi.sebelumnya.some((t) => adeganAdalahTanda(a, t));
      slot.variasiAlternatifTersedia = kelas.some((k) =>
        variasi.lintasVideo
          ? !adalahPilihanSebelumnya(k.adegan)
          : !adalahPilihanSlotSebelumnya(k.adegan)
      );
      const skorVariasi = (k: KandidatVariasi): number =>
        k.skor +
        hashVariasi(
          `${variasi.benih}:${variasi.indeks}:${slot.klausa.id}:${slot.peran}:${slot.mulai.toFixed(2)}:${k.adegan.id}`
        ) *
          10 -
        (adalahPilihanSlotSebelumnya(k.adegan) ? 1000 : 0) -
        (adalahPilihanSebelumnya(k.adegan)
          ? variasi.lintasVideo
            ? 1000
            : 250
          : 0);
      const terurut = [...kelas].sort(
        (x, y) =>
          skorVariasi(y) - skorVariasi(x) ||
          x.adegan.mulai - y.adegan.mulai ||
          x.adegan.id.localeCompare(y.adegan.id)
      );
      terpilih = terurut[0]?.adegan ?? terpilih;
    }
    slot.adegan = terpilih;
    if (terpilih) {
      terpakai.add(terpilih.id);
      slot.jendela = hitungJendelaSlot(slot, terpilih);
      jendelaTerpakai.push({
        footageId: terpilih.footageId,
        mulai: slot.jendela.mulai,
        selesai: slot.jendela.selesai,
      });
    }
  }

  // G20 pemecahan terpaksa: hanya bila rentang bersih
  // berkesinambungan benar-benar putus (kosong/plastik kosong/
  // bukti keras lain) sebelum kalimat VO selesai. Batasnya batas
  // frasa/kalimat VO yang masih terisi footage maju potongan
  // pertama — bukan titik habisnya jendela sumber di tengah frasa
  // seperti G19 (fragmen 1-1,5 dtk). Lanjutan adalah frasa/
  // kalimat utuh berikutnya dengan adegan pembukti/cutaway
  // berbeda (reveal: urutan unboxing kronologis berikutnya;
  // isi: pembukti/pendukung label sama; hook: presentasi menarik
  // lain). Tidak pernah putar-mundur, beku, atau masuk kosong.
  const batasPecahanTempo = (
    slot: SlotKerja,
    durJendela: number
  ): { batas: number; tengahFrasa: boolean } | null => {
    const cover = slot.mulai + durJendela * FAKTOR_SLOWMO_TAK_TERLIHAT;
    const frasa = batasFrasaKalimat(slot.klausa, slot.potonganAsal).filter(
      (b) => b > slot.mulai + 0.05 && b < slot.selesai - 0.05
    );
    // G22 R8 + Pakem 2: potongan kemasan reveal tidak boleh berakhir
    // sebelum nama merek diucapkan ATAU sebelum momen puncak reveal
    // (produk terlihat jelas di dalam jendela bersih).
    const jangkarMerek =
      slot.peran === 'reveal_merek'
        ? slot.tuntutan.find((t) => t.dinamisMerek)?.detikJangkar ?? null
        : null;
    const puncakRevealMin =
      slot.peran === 'reveal_merek' && slot.adegan && slot.jendela
        ? slot.mulai + Math.max(0, slot.adegan.puncak - slot.jendela.mulai)
        : null;
    const batasMinimalReveal =
      jangkarMerek !== null || puncakRevealMin !== null
        ? Math.max(
            jangkarMerek !== null ? jangkarMerek + 0.05 : slot.mulai,
            puncakRevealMin !== null && puncakRevealMin + 0.2 <= cover + 0.05
              ? puncakRevealMin + 0.2
              : slot.mulai
          )
        : null;
    const seimbang = (kandidat: number[]): number | null => {
      const layak = kandidat.filter(
        (b) =>
          b > slot.mulai + 0.3 &&
          b < slot.selesai - 0.3 &&
          b <= cover + 0.05 &&
          (batasMinimalReveal === null || b >= batasMinimalReveal)
      );
      if (!layak.length) return null;
      // Potongan pertama selama mungkin terisi footage, tetapi
      // sisa lanjutan jangan fragmen ekor kalimat: di antara batas
      // yang terisi, pilih yang potongan terpendeknya paling panjang.
      return layak.sort((a, b) => {
        const minA = Math.min(a - slot.mulai, slot.selesai - a);
        const minB = Math.min(b - slot.mulai, slot.selesai - b);
        return minB - minA || b - a;
      })[0];
    };
    const batasFrasa = seimbang(frasa);
    if (batasFrasa !== null) {
      // Batas frasa yang menyisakan potongan kilasan (kalimat
      // jembatan pendek "Hasilnya?" saja) bukan tempo kalimat:
      // kedua sisi harus sama-sama sempat dipahami. Bila tidak,
      // jatuh ke batas kata seimbang di bawah.
      const terpendek = Math.min(
        batasFrasa - slot.mulai,
        slot.selesai - batasFrasa
      );
      const acuanSeimbang =
        Math.min(cover - slot.mulai, (slot.selesai - slot.mulai) / 2) / 2;
      if (terpendek >= acuanSeimbang) {
        return { batas: batasFrasa, tengahFrasa: false };
      }
    }
    // G22 T5: frasa pertama saja lebih panjang dari footage
    // bersih yang tersedia: beralih di batas kata terakhir yang
    // masih terisi HANYA sebagai pemecahan terpaksa tengah frasa
    // yang terflag kekurangan footage secara eksplisit — bukan
    // tempo yang dipilih mesin dan bukan lolos diam-diam.
    const kata: number[] = [];
    const timing = slot.klausa.kataTiming ?? [];
    if (timing.length) {
      for (const k of timing) kata.push(k.mulai);
    } else {
      for (const cocok of slot.klausa.teks.matchAll(/\S+/g)) {
        kata.push(
          detikDariPosisiGabungan(
            slot.klausa,
            slot.potonganAsal ?? [
              {
                teks: slot.klausa.teks,
                mulai: slot.klausa.mulai,
                selesai: slot.klausa.selesai,
              },
            ],
            cocok.index ?? 0
          )
        );
      }
    }
    const batasKata = seimbang(kata);
    return batasKata === null
      ? null
      : { batas: batasKata, tengahFrasa: true };
  };
  const alokasikanLanjutan = (slot: SlotKerja): boolean => {
    let pool = layak.filter(
      (a) =>
        layakUntukSlot(slot, a, reservasi) &&
        panjangBerkesinambungan(a, inventaris, jendelaTerpakai) >= 0.35
    );
    // Adegan yang belum pernah dipakai didahulukan; unit yang sama
    // dengan jendela berbeda hanya cadangan terakhir (unboxing
    // panjang yang berlanjut ke aksi berikutnya di unit sama).
    const belumTerpakai = pool.filter((a) => !terpakai.has(a.id));
    // Untuk reveal, unit unboxing yang sama dengan jendela
    // berbeda (terlipat sesudah membuka) mengalahkan presentasi
    // demo generik yang belum terpakai.
    const revealButuhUnboxingTerpakai =
      (slot.peran === 'reveal_merek' || slot.peran === 'reveal_lanjutan') &&
      !belumTerpakai.some(
        (a) =>
          a.labelBukti.some((l) => LABEL_UNBOXING.includes(l)) &&
          (!a.labelBukti.includes(LABEL_KEMASAN_UTUH) ||
            a.labelBukti.includes('unboxing_dibuka'))
      );
    if (belumTerpakai.length && !revealButuhUnboxingTerpakai) {
      pool = belumTerpakai;
    }
    if (slot.peran === 'hook') {
      const menarik = pool.filter((a) => (a.skorMenarik ?? 0) >= 5);
      if (menarik.length) pool = menarik;
    }
    if (slot.peran === 'reveal_merek' || slot.peran === 'reveal_lanjutan') {
      const unboxing = pool.filter(
        (a) =>
          a.labelBukti.some((l) => LABEL_UNBOXING.includes(l)) &&
          (!a.labelBukti.includes(LABEL_KEMASAN_UTUH) ||
            a.labelBukti.includes('unboxing_dibuka'))
      );
      if (unboxing.length) pool = unboxing;
    }
    if (!pool.length) return false;
    const kerasSlot = slot.tuntutan.filter((t) => t.kekuatan === 'keras');
    const terurut = pool
      .map((a) => {
        const dasar = skorKandidat(
          slot,
          a,
          kategori,
          panjangBerkesinambungan(a, inventaris, jendelaTerpakai),
          pasangan,
          peranSumberEfektif(slot, layak, kategori)
        );
        let skor = dasar.skor;
        // Lanjutan reveal mengikuti urutan unboxing sesudah
        // jendela sebelumnya di footage yang sama (satu take mulus
        // kemasan -> buka -> produk utuh).
        if (slot.peran === 'reveal_merek' || slot.peran === 'reveal_lanjutan') {
          skor += a.sumber === 'detail' ? 40 : 0;
          skor -= Math.max(0, a.mulai - 12) * 0.5;
          if (slot.jendelaSetelah && a.footageId === slot.jendelaSetelah.footageId) {
            const detikTunggu = slot.jendelaSetelah.detik;
            if (
              a.selesai > detikTunggu + 0.35 &&
              Math.abs(a.mulai - detikTunggu) <= 1.8
            ) {
              skor += 80;
            } else if (a.mulai >= detikTunggu - 0.15) {
              skor += 40;
            }
          }
        }
        void kerasSlot;
        return { adegan: a, skor };
      })
      .sort(
        (x, y) =>
          y.skor - x.skor ||
          x.adegan.mulai - y.adegan.mulai ||
          x.adegan.id.localeCompare(y.adegan.id)
      );
    const terpilih = terurut[0].adegan;
    slot.adegan = terpilih;
    terpakai.add(terpilih.id);
    slot.jendela = hitungJendelaSlot(slot, terpilih);
    jendelaTerpakai.push({
      footageId: terpilih.footageId,
      mulai: slot.jendela.mulai,
      selesai: slot.jendela.selesai,
    });
    return true;
  };
  {
    const antrePecah = [...slotKerja].sort((a, b) => a.mulai - b.mulai);
    for (const awal of antrePecah) {
      let kini: SlotKerja = awal;
      for (let potongan = 0; potongan < 3; potongan++) {
        if (!kini.adegan || !kini.jendela) break;
        const durSlot = kini.selesai - kini.mulai;
        const durJendela = kini.jendela.selesai - kini.jendela.mulai;
        if (durJendela * FAKTOR_SLOWMO_TAK_TERLIHAT >= durSlot - 0.05) break;
        // Batas potongan = batas frasa/kalimat VO (lihat
        // batasPecahanTempo), bukan habisnya jendela sumber.
        const hasilBatas = batasPecahanTempo(kini, durJendela);
        const batas = hasilBatas?.batas ?? null;
        if (batas === null || hasilBatas === null) {
          kini.flagTambahan = [
            ...(kini.flagTambahan ?? []),
            'Adegan bersih berkesinambungan lebih pendek dari kalimat dan tidak ada batas frasa yang terisi footage; rekam adegan tambahan untuk kalimat ini.',
          ];
          break;
        }
        const lanjutan: SlotKerja = {
          klausa: kini.klausa,
          mulai: batas,
          selesai: kini.selesai,
          peran: kini.peran === 'reveal_merek' ? 'reveal_lanjutan' : kini.peran,
          // Tuntutan yang jangkarnya sesudah batas ikut lanjutan;
          // tuntutan merek tetap di potongan pertama (kemasan utuh
          // saat merek diucapkan, bukan diulang di lanjutan).
          tuntutan: kini.tuntutan.filter(
            (t) =>
              !t.dinamisMerek &&
              (t.detikJangkar === null || t.detikJangkar >= batas - 0.3)
          ),
          fase: kini.fase,
          adegan: null,
          lanjutanPecahan: true,
          potonganAsal: kini.potonganAsal,
          alasanBatasMulai: hasilBatas.tengahFrasa
            ? 'pecahan-terpaksa-terflag'
            : 'pecahan-frasa',
          jendelaSetelah: {
            footageId: kini.adegan.footageId,
            detik: kini.jendela.mulai + (batas - kini.mulai),
          },
        };
        if (!alokasikanLanjutan(lanjutan)) {
          kini.flagTambahan = [
            ...(kini.flagTambahan ?? []),
            'Adegan bersih berkesinambungan lebih pendek dari kalimat dan tidak ada lanjutan pembukti lain; rekam adegan tambahan untuk kalimat ini.',
          ];
          break;
        }
        if (hasilBatas.tengahFrasa) {
          kini.flagTambahan = [
            ...(kini.flagTambahan ?? []),
            'Pemecahan terpaksa di tengah frasa karena rentang bersih footage lebih pendek dari kalimat; rekam adegan bersih yang lebih panjang untuk kalimat ini.',
          ];
        }
        kini.selesai = batas;
        // Jendela potongan pertama dipersingkat mengikuti batas
        // frasa baru (tetap di dalam rentang bersih yang sama),
        // dan catatan jendela terpakai ikut dipersingkat agar
        // lanjutan kronologis tidak terblokir sisa jendela lama.
        const durBaru = kini.selesai - kini.mulai;
        if (kini.jendela.selesai - kini.jendela.mulai > durBaru) {
          const mulaiLama = kini.jendela.mulai;
          kini.jendela = {
            mulai: mulaiLama,
            selesai: mulaiLama + durBaru,
          };
          const catatan = jendelaTerpakai.find(
            (h) =>
              h.footageId === kini.adegan!.footageId &&
              Math.abs(h.mulai - mulaiLama) < 0.001
          );
          if (catatan) catatan.selesai = kini.jendela.selesai;
        }
        slotKerja.push(lanjutan);
        kini = lanjutan;
      }
    }
  }

  // Susun keluaran urut timeline + status bukti + flag jujur.
  const slotKerjaUrut = [...slotKerja].sort((a, b) => a.mulai - b.mulai);
  const slot: SlotRencanaBaru[] = slotKerjaUrut.map((s) => {
      const durasiSlot = s.selesai - s.mulai;
      const flag: string[] = [...(s.flagTambahan ?? [])];
      let jendelaMulai: number | null = null;
      let jendelaSelesai: number | null = null;
      let puncakDiTimeline: number | null = null;
      if (s.adegan) {
        // G19: jendela terkunci sejak alokasi (anti-ulang jendela
        // + pemecahan slot sudah memperhitungkannya); keluaran
        // tidak menghitung ulang jendela yang bisa menimpa slot
        // lain atau masuk segmen kosong.
        const jendela = s.jendela ?? hitungJendelaSlot(s, s.adegan);
        jendelaMulai = jendela.mulai;
        jendelaSelesai = jendela.selesai;
        puncakDiTimeline = s.mulai + (s.adegan.puncak - jendelaMulai);
        const durJendela = jendelaSelesai - jendelaMulai;
        if (durJendela * FAKTOR_SLOWMO_TAK_TERLIHAT < durasiSlot - 0.05) {
          flag.push(
            `Jendela bersih adegan ${s.adegan.id} (${durJendela.toFixed(1)} dtk) lebih pendek dari slot (${durasiSlot.toFixed(1)} dtk); cutaway tambahan diperlukan, bukan putar-mundur.`
          );
        }
      } else {
        flag.push('Tidak ada adegan layak tersisa untuk slot ini');
      }
      const kataKunci: StatusKataKunciSlot[] = s.tuntutan.map((t) => {
        const status = s.adegan
          ? nilaiTuntutan(t, s.adegan, kategori, s.klausa.segmen ?? null)
          : 'belum_ada';
        if (t.kekuatan === 'keras' && status !== 'terbukti' && s.peran !== 'hook') {
          flag.push(
            status === 'pendukung'
              ? `Kata kunci "${t.label}" baru pendukung, belum terbukti. ${t.saranShot}`.trim()
              : `Kata kunci "${t.label}" belum ada visualnya. ${t.saranShot}`.trim()
          );
        }
        return {
          id: t.id,
          label: t.label,
          kekuatan: t.kekuatan,
          status,
          detikJangkar: t.detikJangkar,
          saranShot: status === 'terbukti' ? '' : t.saranShot,
        };
      });
      return {
        klausaId: s.klausa.id,
        mulai: s.mulai,
        selesai: s.selesai,
        peran: s.peran,
        adeganId: s.adegan?.id ?? null,
        footageId: s.adegan?.footageId ?? null,
        sumber: s.adegan?.sumber ?? null,
        jendelaMulai,
        jendelaSelesai,
        puncakDiTimeline,
        kataKunci,
        alasanBatasMulai: s.alasanBatasMulai ?? 'kalimat',
        flag,
        variasi: {
          berbedaAdegan: null,
          berbedaJendela: null,
          alternatifTersedia: Boolean(s.variasiAlternatifTersedia),
          catatan: '',
        },
      };
  });


  // Gelombang 17: bila adegan terpaksa sama dengan variasi
  // sebelumnya (pembukti setara tidak ada/habis), jendelanya
  // digeser di dalam rentang bersih adegan yang sama — puncak
  // bukti tetap di dalam jendela dan timeline slot, jendela tidak
  // masuk kosong/ekor dan tidak menimpa slot lain. Bila geser pun
  // tidak bisa (adegan sependek slot, mis. satu-satunya kemasan
  // utuh bermerek), kesamaan itu diflag jujur, bukan dilanggar
  // dengan adegan yang tidak membuktikan.
  const catatanVariasi: string[] = [];
  const slotTanpaAlternatif: number[] = [];
  let slotDibandingkan = 0;
  let adeganBerbeda = 0;
  let jendelaBerbeda = 0;
  slot.forEach((s, i) => {
    const kerja = slotKerjaUrut[i];
    const tandaSlot = variasi.aktif
      ? variasi.lintasVideo
        ? variasi.sebelumnya.filter(
            (t) =>
              kerja?.adegan && adeganAdalahTanda(kerja.adegan, t)
          )
        : variasi.sebelumnya.filter((t) =>
            tandaCocokSlot(t, {
              klausaId: s.klausaId,
              peran: s.peran,
              mulai: s.mulai,
            })
          )
      : [];
    const adegan = kerja?.adegan ?? null;
    const samaAdegan = Boolean(
      adegan && tandaSlot.some((t) => adeganAdalahTanda(adegan, t))
    );
    if (
      variasi.aktif &&
      samaAdegan &&
      adegan &&
      s.jendelaMulai !== null &&
      s.jendelaSelesai !== null
    ) {
      const awalJendela = s.jendelaMulai;
      const panjang = s.jendelaSelesai - s.jendelaMulai;
      const arah =
        hashVariasi(
          `${variasi.benih}:${variasi.indeks}:jendela:${s.klausaId}:${s.peran}:${s.mulai.toFixed(2)}`
        ) < 0.5
          ? -1
          : 1;
      const offsets = [0.6, 0.5, 0.75, 0.45, 0.9, 1.1, 1.4].flatMap((o) => [
        arah * o,
        -arah * o,
      ]);
      // G20: geser jendela variasi tetap di dalam rentang bersih
      // berkesinambungan (jendela reveal/isi boleh melewati batas
      // segmen inventaris), tidak menimpa jendela slot lain.
      const hindariLain: RentangHindari[] = slot
        .filter((lain, j) => j !== i && lain.footageId && lain.jendelaMulai !== null && lain.jendelaSelesai !== null)
        .map((lain) => ({
          footageId: lain.footageId!,
          mulai: lain.jendelaMulai!,
          selesai: lain.jendelaSelesai!,
        }));
      const rentangGeser = rentangBerkesinambungan(
        adegan,
        inventaris,
        hindariLain
      );
      const bersih = [rentangGeser];
      const jangkarMerek =
        kerja.tuntutan.find((t) => t.dinamisMerek)?.detikJangkar ?? null;
      const marginPuncak = Math.min(0.3, panjang * 0.2);
      for (const offset of offsets) {
        const mulaiBaru = awalJendela + offset;
        const selesaiBaru = mulaiBaru + panjang;
        if (
          !bersih.some(
            (r) => mulaiBaru >= r.mulai - 0.001 && selesaiBaru <= r.selesai + 0.001
          )
        ) {
          continue;
        }
        if (
          adegan.puncak < mulaiBaru + marginPuncak ||
          adegan.puncak > selesaiBaru - marginPuncak
        ) {
          continue;
        }
        const puncakTimeline = s.mulai + (adegan.puncak - mulaiBaru);
        if (puncakTimeline < s.mulai || puncakTimeline > s.selesai) continue;
        // Reveal merek pakem mutlak: puncak kemasan tetap mendarat
        // saat nama merek diucapkan, geser tidak boleh menjauhkan.
        if (
          jangkarMerek !== null &&
          Math.abs(puncakTimeline - jangkarMerek) > 0.6
        ) {
          continue;
        }
        if (
          tandaSlot.some(
            (t) =>
              t.footageId === s.footageId &&
              t.jendelaMulai != null &&
              Math.abs(mulaiBaru - t.jendelaMulai) < 0.4
          )
        ) {
          continue;
        }
        const menimpaSlotLain = slot.some(
          (lain, j) =>
            j !== i &&
            lain.footageId === s.footageId &&
            lain.jendelaMulai !== null &&
            lain.jendelaSelesai !== null &&
            Math.min(lain.jendelaSelesai, selesaiBaru) -
              Math.max(lain.jendelaMulai, mulaiBaru) >
              0.12
        );
        if (menimpaSlotLain) continue;
        s.jendelaMulai = mulaiBaru;
        s.jendelaSelesai = selesaiBaru;
        s.puncakDiTimeline = puncakTimeline;
        break;
      }
    }
    if (tandaSlot.length === 0) {
      if (variasi.aktif && variasi.lintasVideo && variasi.sebelumnya.length > 0 && kerja?.adegan) {
        slotDibandingkan++;
        adeganBerbeda++;
        jendelaBerbeda++;
        s.variasi = {
          berbedaAdegan: true,
          berbedaJendela: true,
          alternatifTersedia: Boolean(kerja?.variasiAlternatifTersedia),
          catatan: 'Adegan unik lintas video (tidak mengulang jendela sibling).',
        };
        return;
      }
      s.variasi = {
        berbedaAdegan: null,
        berbedaJendela: null,
        alternatifTersedia: Boolean(kerja?.variasiAlternatifTersedia),
        catatan: variasi.aktif
          ? 'Tidak ada tanda variasi sebelumnya untuk slot ini; benih memilih di antara kandidat setara-pakem.'
          : 'Variasi tidak aktif (rencana kanonis).',
      };
      return;
    }
    slotDibandingkan++;
    const bedaAdegan = !samaAdegan;
    const bedaJendela =
      bedaAdegan ||
      tandaSlot.every(
        (t) =>
          t.footageId !== s.footageId ||
          t.jendelaMulai == null ||
          s.jendelaMulai === null ||
          Math.abs(s.jendelaMulai - t.jendelaMulai) >= 0.4
      );
    if (bedaAdegan) adeganBerbeda++;
    if (bedaJendela) jendelaBerbeda++;
    let catatan: string;
    if (bedaAdegan) {
      catatan = 'Adegan pembukti alternatif setara-pakem dipilih.';
    } else if (bedaJendela) {
      catatan =
        'Adegan sama terpaksa dipertahankan (alternatif setara tidak ada/habis); jendela digeser di rentang bersih.';
      catatanVariasi.push(`Slot ${i} (${s.peran}): ${catatan}`);
    } else {
      catatan =
        'Alternatif pembukti setara tidak tersedia dan jendela tidak bisa digeser; adegan sama dipertahankan agar kata kunci tetap terbukti.';
      slotTanpaAlternatif.push(i);
      catatanVariasi.push(`Slot ${i} (${s.peran}): ${catatan}`);
      s.flag.push(`Variasi: ${catatan}`);
    }
    s.variasi = {
      berbedaAdegan: bedaAdegan,
      berbedaJendela: bedaJendela,
      alternatifTersedia: Boolean(kerja?.variasiAlternatifTersedia),
      catatan,
    };
  });
  const ringkasanVariasi: RingkasanVariasi = {
    aktif: variasi.aktif,
    benih: variasi.aktif ? variasi.benih : null,
    indeks: variasi.indeks,
    slotDibandingkan,
    adeganBerbeda,
    jendelaBerbeda,
    persenAdeganBerbeda:
      slotDibandingkan > 0
        ? Math.round((adeganBerbeda / slotDibandingkan) * 1000) / 10
        : null,
    persenJendelaBerbeda:
      slotDibandingkan > 0
        ? Math.round((jendelaBerbeda / slotDibandingkan) * 1000) / 10
        : null,
    slotTanpaAlternatif,
    catatan: catatanVariasi,
  };

  // Verifikasi akhir: pelanggaran menjadi flag laporan, bukan tambalan.
  const pelanggaran: string[] = [];
  // G19: anti-ulang dinilai dari jendela footage yang tampil,
  // bukan id unit: satu unit unboxing panjang boleh melayani dua
  // potongan berurutan dengan jendela berbeda (aksi berbeda),
  // tetapi jendela yang menimpa jendela lain adalah pengulangan
  // adegan yang sama (diperiksa di bawah).
  void 0;
  for (let i = 0; i < slot.length; i++) {
    for (let j = i + 1; j < slot.length; j++) {
      const a = slot[i];
      const b = slot[j];
      if (
        a.footageId &&
        a.footageId === b.footageId &&
        a.jendelaMulai !== null &&
        b.jendelaMulai !== null &&
        a.jendelaSelesai !== null &&
        b.jendelaSelesai !== null &&
        Math.min(a.jendelaSelesai, b.jendelaSelesai) -
          Math.max(a.jendelaMulai, b.jendelaMulai) >
          0.12
      ) {
        pelanggaran.push(
          `Jendela tumpang tindih: ${a.adeganId} dan ${b.adeganId} di ${a.footageId}`
        );
      }
    }
  }
  const inventarisById = new Map(inventaris.map((a) => [a.id, a]));
  for (const s of slot) {
    const adegan = s.adeganId ? inventarisById.get(s.adeganId) : null;
    if (adegan && (adegan.terlarang ?? []).length > 0) {
      pelanggaran.push(
        `Adegan terlarang terpilih: ${adegan.id} (${(adegan.terlarang ?? []).join(', ')})`
      );
    }
    // Jendela final tidak boleh masuk rentang terlarang mana pun di
    // footage yang sama, termasuk segmen kosong anak di dalam induk.
    if (s.footageId && s.jendelaMulai !== null && s.jendelaSelesai !== null) {
      for (const lain of inventaris) {
        if (
          lain.footageId !== s.footageId ||
          (lain.terlarang ?? []).length === 0 ||
          lain.id === s.adeganId
        ) {
          continue;
        }
        const tumpang =
          Math.min(lain.selesai, s.jendelaSelesai) -
          Math.max(lain.mulai, s.jendelaMulai);
        if (tumpang > 0.12) {
          pelanggaran.push(
            `Jendela masuk segmen terlarang: ${s.adeganId} menimpa ${lain.id} (${(lain.terlarang ?? []).join(', ')})`
          );
        }
      }
    }
  }

  // G21+G22 verifikasi invariant hasil akhir (pakem 4+6+8):
  // keseimbangan sumber, reveal kemasan, dan tempo kalimat adalah
  // invariant hasil, bukan harapan skor. Pelanggaran wajib
  // terlihat di QC dengan sebab yang dibedakan — bukan lolos
  // diam-diam, dan celah footage yang nyata diflag jujur.
  const ringkasanSumber: RingkasanSumberFootage = {
    pasangan,
    seimbang: true,
    demo: { slot: 0, durasi: 0 },
    detail: { slot: 0, durasi: 0 },
    tunggal: { slot: 0, durasi: 0 },
  };
  for (const s of slot) {
    if (!s.sumber) continue;
    ringkasanSumber[s.sumber].slot += 1;
    ringkasanSumber[s.sumber].durasi += s.selesai - s.mulai;
  }
  if (pasangan) {
    const totalDurasiPlan = slot.reduce(
      (sum, s) => sum + Math.max(0, s.selesai - s.mulai),
      0
    );
    for (const sumber of ['demo', 'detail'] as const) {
      if (ringkasanSumber[sumber].slot === 0) {
        ringkasanSumber.seimbang = false;
        const adaDiInventaris = inventaris.some((a) => a.sumber === sumber);
        const adaLayak = layak.some((a) => a.sumber === sumber);
        pelanggaran.push(
          !adaDiInventaris
            ? `Mode pasangan demo+detail dipilih tetapi footage ${sumber} tidak ada di inventaris; lengkapi pasangan demo+detail (pakem keseimbangan sumber).`
            : !adaLayak
              ? `Mode pasangan demo+detail tetapi seluruh adegan ${sumber} gugur label/terlarang sehingga sumber ${sumber} tidak bisa tampil; periksa analisis footage ${sumber} (pakem keseimbangan sumber).`
              : `Mode pasangan demo+detail tetapi sumber ${sumber} tidak tampil sama sekali padahal adegan layaknya tersedia (pakem keseimbangan sumber).`
        );
      } else if (
        slot.length >= 6 &&
        totalDurasiPlan > 0 &&
        ringkasanSumber[sumber].slot === 1 &&
        ringkasanSumber[sumber].durasi / totalDurasiPlan < 0.12
      ) {
        const adaLainLayak = layak.some(
          (a) =>
            a.sumber === sumber &&
            !slot.some((s) => s.adeganId === a.id)
        );
        if (adaLainLayak) {
          ringkasanSumber.seimbang = false;
          const pct = Math.round(
            (ringkasanSumber[sumber].durasi / totalDurasiPlan) * 100
          );
          pelanggaran.push(
            `Mode pasangan demo+detail timpang berat: sumber ${sumber} hanya ${ringkasanSumber[sumber].slot} slot (${pct}% durasi) padahal adegan layak ${sumber} lain masih tersedia (pakem keseimbangan sumber).`
          );
        }
      }
    }
  }
  const revealPertama = slot.find(
    (x) => x.peran === 'reveal_merek' || x.peran === 'reveal_lanjutan'
  );
  // Slot reveal tidak lahir padahal VO/panduan menuntut kemasan:
  // kegagalan klasifikasi yang dulu tidak terlihat sama sekali.
  const adaTuntutanKemasanKlausa = tuntutanPerKlausa.some((daftar) =>
    adaTuntutanKemasan(daftar)
  );
  if (!revealPertama && adaTuntutanKemasanKlausa) {
    pelanggaran.push(
      'Voice over/panduan menuntut reveal kemasan bermerek tetapi tidak ada slot reveal yang lahir (pakem reveal).'
    );
  }
  if (revealPertama) {
    const adeganReveal = revealPertama.adeganId
      ? inventarisById.get(revealPertama.adeganId)
      : null;
    const kemasanTampil = Boolean(
      adeganReveal?.labelBukti.includes(LABEL_KEMASAN_UTUH) &&
        adeganReveal?.keadaanProduk !== 'dipakai_model'
    );
    const kemasanLayak = layak.filter(
      (a) =>
        a.labelBukti.includes(LABEL_KEMASAN_UTUH) &&
        a.keadaanProduk !== 'dipakai_model'
    );
    const kemasanDiInventaris = inventaris.some((a) =>
      a.labelBukti.includes(LABEL_KEMASAN_UTUH)
    );
    if (!kemasanTampil && kemasanLayak.length > 0) {
      pelanggaran.push(
        'Reveal tidak menampilkan kemasan utuh berisi bermerek padahal shot-nya ada dan layak di footage (pakem reveal).'
      );
    } else if (!kemasanTampil && kemasanDiInventaris) {
      pelanggaran.push(
        'Shot kemasan utuh bermerek ada di footage tetapi seluruhnya gugur label/terlarang (kosong/ekor/buram/produk sudah dipakai) sehingga reveal tidak bisa menampilkannya; periksa analisis adegan kemasan (pakem reveal).'
      );
      revealPertama.flag.push(
        'Shot kemasan utuh bermerek terdeteksi tetapi gugur label/terlarang; reveal memakai pendukung terbaik. Periksa adegan kemasan berisi bermerek di footage.'
      );
    } else if (!kemasanTampil) {
      // Celah footage jujur: pendukung terbaik + flag eksplisit +
      // saran shot, tidak pernah diklaim terbukti.
      revealPertama.flag.push(
        'Shot kemasan utuh berisi bermerek tidak ada di footage; reveal memakai pendukung terbaik. Rekam produk masih terbungkus rapi dengan tulisan merek terbaca, baru pertama kali mau dibuka.'
      );
    }
    if (kemasanTampil && adeganReveal) {
      // Invariant jendela: puncak kemasan di dalam jendela final,
      // kemasan tampil saat merek diucapkan, merek terbaca cocok.
      const jangkarMerek =
        revealPertama.kataKunci.find((k) => k.detikJangkar !== null)
          ?.detikJangkar ?? null;
      if (
        revealPertama.puncakDiTimeline === null ||
        revealPertama.puncakDiTimeline < revealPertama.mulai - 0.05 ||
        revealPertama.puncakDiTimeline > revealPertama.selesai + 0.05
      ) {
        pelanggaran.push(
          'Jendela reveal tidak memuat puncak kemasan utuh bermerek (pakem reveal).'
        );
      } else if (
        jangkarMerek !== null &&
        revealPertama.peran === 'reveal_merek' &&
        revealPertama.puncakDiTimeline > jangkarMerek + 0.85
      ) {
        pelanggaran.push(
          `Puncak kemasan reveal mendarat jauh sesudah nama merek diucapkan (puncak ${revealPertama.puncakDiTimeline.toFixed(2)} dtk, merek ${jangkarMerek.toFixed(2)} dtk; pakem reveal).`
        );
      }
      if (
        merekTerdeteksi &&
        adeganReveal.merekTerbaca &&
        !apakahMerekCocokFuzzy(adeganReveal.merekTerbaca, merekTerdeteksi)
      ) {
        pelanggaran.push(
          `Merek terbaca pada kemasan reveal (${adeganReveal.merekTerbaca}) tidak cocok dengan merek yang diucapkan (${merekTerdeteksi}) (pakem reveal).`
        );
      }
    }
  }
  // Invariant tempo kalimat/frasa (G22 T1-T6): setiap batas
  // non-Hook terjelaskan sebagai akhir kalimat, batas frasa-info,
  // segmen eksplisit, atau pemecahan terpaksa yang terflag.
  // Batas tanpa alasan sah = potongan pendek tengah kalimat yang
  // dulu lolos dengan pelanggaran kosong.
  const ALASAN_BATAS_SAH = new Set([
    'awal',
    'hook',
    'kalimat',
    'frasa-info',
    'segmen',
    'pecahan-frasa',
    'pecahan-terpaksa-terflag',
  ]);
  for (let i = 1; i < slot.length; i++) {
    const sebelum = slot[i - 1];
    const kini = slot[i];
    if (sebelum.peran === 'hook' && kini.peran === 'hook') continue;
    if (!ALASAN_BATAS_SAH.has(kini.alasanBatasMulai)) {
      pelanggaran.push(
        `Batas tempo non-Hook pada ${kini.mulai.toFixed(2)} dtk tidak terjelaskan sebagai akhir kalimat/frasa-info/segmen/pemecahan terflag (alasan: ${kini.alasanBatasMulai}; pakem tempo).`
      );
    }
    if (
      kini.alasanBatasMulai === 'pecahan-terpaksa-terflag' &&
      !sebelum.flag.some((f) => /tengah frasa/i.test(f))
    ) {
      pelanggaran.push(
        `Pemecahan tengah frasa pada ${kini.mulai.toFixed(2)} dtk tanpa flag kekurangan footage (pakem tempo).`
      );
    }
  }
  // Pakem 5: jaga urutan Hook -> reveal -> isi/detail -> CTA (tidak ada hook muncul setelah isi/reveal).
  let sudahKeluarHook = false;
  for (let i = 0; i < slot.length; i++) {
    const peran = slot[i].peran;
    if (peran !== 'hook') {
      sudahKeluarHook = true;
    } else if (sudahKeluarHook) {
      pelanggaran.push(
        `Urutan adegan tidak sesuai: slot hook muncul pada ${slot[i].mulai.toFixed(2)} dtk sesudah segmen non-hook (pakem urutan adegan).`
      );
    }
  }

  let kerasTerbukti = 0;
  let kerasPendukung = 0;
  let kerasBelumAda = 0;
  for (const s of slot) {
    if (s.peran === 'hook') continue;
    for (const k of s.kataKunci) {
      if (k.kekuatan !== 'keras') continue;
      if (k.status === 'terbukti') kerasTerbukti++;
      else if (k.status === 'pendukung') kerasPendukung++;
      else kerasBelumAda++;
    }
  }

  return {
    slot,
    merekTerdeteksi,
    ringkasanSumber,
    variasi: ringkasanVariasi,
    pelanggaran,
    ringkasan: {
      slotTotal: slot.length,
      kerasTerbukti,
      kerasPendukung,
      kerasBelumAda,
      flagTotal: slot.reduce((n, s) => n + s.flag.length, 0),
    },
  };
}
