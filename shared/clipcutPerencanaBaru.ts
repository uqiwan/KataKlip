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
 * - Tempo napas (Gelombang 15): batas potongan isi mengikuti jeda
 *   napas, kalimat, dan frasa voice over dari sumbernya
 *   (SRT/transkrip/timing kata), BUKAN durasi minimum detik yang
 *   kaku. Angka detik di bawah hanya acuan ukur kewajaran hasil:
 *   kalimat tanya jembatan dalam rangkaian reveal yang sama boleh
 *   bergabung dengan kalimat sebelumnya, sub-slot multi-info
 *   beralih saat frasa info berikutnya mulai diucapkan, dan
 *   potongan sekitar 1 dtk yang memang satu kalimat/frasa utuh
 *   adalah sah mengikuti VO, bukan pelanggaran.
 * - Reveal lanjutan sesudah merek: urutan unboxing (membuka ->
 *   produk utuh) didahulukan dari bukti generik kata kunci segmen itu.
 * - Deterministik: masukan sama, keluaran sama persis.
 *
 * Sejak Gelombang 16 modul ini satu-satunya perencana server+lokal.
 */

import {
  ekstrakKataKunci,
  nilaiKandidatBuktiKataKunci,
  type KataKunciTerdeteksi,
  type KataTimingKataKunci,
  type StatusBuktiKataKunci,
} from './clipcutKataKunci';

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
const TEMPO_ACUAN_MULTI_INFO_DTK = 1.4;
const TEMPO_ACUAN_REVEAL_GABUNGAN_DTK = 5.2;

export type SumberFootageBaru = 'demo' | 'detail' | 'tunggal';
export type PenandaTerlarang = 'kosong' | 'ekor' | 'buram';

/** Satu adegan dalam inventaris footage (hasil analisis vision nanti). */
export interface AdeganInventaris {
  id: string;
  footageId: string;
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
  /** Flag jujur: celah footage, durasi kurang, belum ada visualnya. */
  flag: string[];
}

export interface HasilPerencanaBaru {
  slot: SlotRencanaBaru[];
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
  }).filter((k) => k.sumber === 'vo');
  const digantikan = new Set(
    (klausa.tuntutanEksplisit ?? []).flatMap((t) => t.menggantikan ?? [])
  );
  const hasil: Tuntutan[] = terdeteksi
    .filter((k) => !digantikan.has(k.id))
    .map((k) => ({
    id: k.id,
    label: k.label,
    kekuatan: k.kekuatan,
    prioritas: k.prioritas,
    detikJangkar: k.detikJangkar,
    posisiJangkar: k.posisiMulai,
    labelBukti: [...k.labelBukti],
    labelPendukung: [...k.labelPendukung],
    saranShot: k.saranShot,
    deteksi: k,
      dinamisMerek: k.dinamis === 'merek',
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
}

function segmenNormal(segmen: string | null | undefined): string {
  return (segmen ?? '').toLowerCase();
}

function adalahHook(klausa: KlausaBaru, indeks: number): boolean {
  const s = segmenNormal(klausa.segmen);
  return s.includes('hook') || (indeks === 0 && !s);
}

function adalahReveal(klausa: KlausaBaru): boolean {
  const s = segmenNormal(klausa.segmen);
  return s.includes('reveal') || s.includes('solusi') || s.includes('curiosity');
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
 * bukan semata durasi: segmen sama (atau sama-sama reveal), kalimat
 * jembatan/fragmen atau ketukan pendek satu tarikan isi segmen itu,
 * dan tidak ada info keras berpembukti yang akan kehilangan momen
 * visualnya. Slot merek tidak pernah menjadi tujuan gabungan dan
 * klausa bermerek tidak pernah digabung. Contoh dataset: "Penasaran
 * nggak kenapa ini beda?" adalah kalimat tanya jembatan dalam
 * rangkaian reveal yang sama tanpa tuntutan keras, jadi ia satu
 * tarikan isi dengan kalimat jumbo-size sebelumnya; sebaliknya
 * kalimat pendek berisi jahitan berpembukti tetap potongannya
 * sendiri mengikuti kalimatnya.
 */
function gabungKlausaTempo(
  klausaList: KlausaBaru[],
  tuntutanPerKlausa: Tuntutan[][],
  inventarisLayak: AdeganInventaris[],
  kategori: string | null
): KlausaEfektif[] {
  const efektif: KlausaEfektif[] = [];
  klausaList.forEach((klausa, i) => {
    const tuntutan = tuntutanPerKlausa[i];
    const prev = efektif[efektif.length - 1];
    const segmenSama =
      segmenNormal(klausa.segmen) !== '' &&
      segmenNormal(klausa.segmen) === segmenNormal(prev?.klausa.segmen);
    const adaKerasBerpembukti = tuntutan.some(
      (t) =>
        t.kekuatan === 'keras' &&
        inventarisLayak.some(
          (a) =>
            nilaiTuntutan(t, a, kategori, klausa.segmen ?? null) ===
            'terbukti'
        )
    );
    const bisaGabung =
      prev !== undefined &&
      !adalahHook(klausa, i) &&
      !adalahHook(prev.klausa, prev.indeks) &&
      !tuntutan.some((t) => t.dinamisMerek) &&
      !prev.tuntutan.some((t) => t.dinamisMerek) &&
      (segmenSama || (adalahReveal(klausa) && adalahReveal(prev.klausa))) &&
      !adaKerasBerpembukti &&
      (adalahJembatan(klausa.teks) ||
        klausa.selesai - klausa.mulai < TEMPO_ACUAN_POTONGAN_ISI_DTK);
    if (bisaGabung && prev) {
      const timingPrev = prev.klausa.kataTiming ?? [];
      const timingKini = klausa.kataTiming ?? [];
      prev.klausa = {
        ...prev.klausa,
        teks: `${prev.klausa.teks.trim()} ${klausa.teks.trim()}`,
        selesai: klausa.selesai,
        kataTiming:
          timingPrev.length > 0 && timingKini.length > 0
            ? [...timingPrev, ...timingKini]
            : null,
        tuntutanEksplisit: [
          ...(prev.klausa.tuntutanEksplisit ?? []),
          ...(klausa.tuntutanEksplisit ?? []),
        ],
      };
      const terlihat = new Set<string>();
      prev.tuntutan = [...prev.tuntutan, ...tuntutan].filter((t) => {
        if (terlihat.has(t.id)) return false;
        terlihat.add(t.id);
        return true;
      });
      prev.gabungan = true;
      prev.potonganAsal.push({
        teks: klausa.teks,
        mulai: klausa.mulai,
        selesai: klausa.selesai,
      });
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
 * Batas dua potongan reveal gabungan: batas frasa/kalimat VO yang
 * paling seimbang untuk urutan unboxing (membuka, lalu produk utuh).
 * Kandidatnya koma/frasa dan awal kalimat berikutnya dari teks
 * sumber; acuan detik hanya penalti kewajaran agar satu sisi tidak
 * menjadi ketukan sesaat, bukan penentu batasnya. Tanpa kandidat
 * frasa, titik tengah dipakai sebagai transisi aksi unboxing.
 */
function batasRevealGabungan(
  klausa: KlausaBaru,
  potonganAsal: PotonganAsalKlausa[]
): number {
  const tengah = (klausa.mulai + klausa.selesai) / 2;
  const kandidat: number[] = [];
  for (const cocok of klausa.teks.matchAll(/[,;:]/g)) {
    let pos = (cocok.index ?? 0) + 1;
    while (klausa.teks[pos] === ' ') pos++;
    kandidat.push(detikDariPosisiGabungan(klausa, potonganAsal, pos));
  }
  for (const cocok of klausa.teks.matchAll(/[.!?](?=\s+\S)/g)) {
    let pos = (cocok.index ?? 0) + 1;
    while (klausa.teks[pos] === ' ') pos++;
    kandidat.push(detikDariPosisiGabungan(klausa, potonganAsal, pos));
  }
  const layak = kandidat.filter(
    (b) => b > klausa.mulai + 0.3 && b < klausa.selesai - 0.3
  );
  if (layak.length === 0) return tengah;
  const nilai = (b: number): number => {
    const kiri = b - klausa.mulai;
    const kanan = klausa.selesai - b;
    const penalti =
      Math.max(0, TEMPO_ACUAN_POTONGAN_ISI_DTK - kiri) * 2 +
      Math.max(0, TEMPO_ACUAN_POTONGAN_ISI_DTK - kanan) * 2 +
      Math.max(0, TEMPO_ACUAN_MULTI_INFO_DTK - Math.min(kiri, kanan));
    return Math.abs(b - tengah) + penalti;
  };
  return layak.sort((a, b) => nilai(a) - nilai(b) || a - b)[0];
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
  if (adalahHook(klausa, indeks)) {
    // Hook pengecualian tempo: potongan cepat target acuan
    // 1-2,5 dtk menghentikan scroll, dibatasi anggaran adegan.
    const jumlah =
      durasi <= TEMPO_HOOK_TARGET_MIN_DTK
        ? 1
        : Math.max(
            1,
            Math.min(3, jumlahHook, Math.round(durasi / TEMPO_HOOK_TARGET_MAKS_DTK))
          );
    const slot: SlotKerja[] = [];
    for (let i = 0; i < jumlah; i++) {
      slot.push({
        klausa,
        mulai: klausa.mulai + (durasi * i) / jumlah,
        selesai: klausa.mulai + (durasi * (i + 1)) / jumlah,
        peran: 'hook',
        tuntutan,
        fase: 4,
        adegan: null,
      });
    }
    return slot;
  }

  // "Formal" di hook/reveal adalah penjelas produk, bukan tuntutan
  // suasana kantor: turunkan jadi lunak agar tidak memicu flag bising
  // dan tidak mencuri adegan dari urutan unboxing.
  const tuntutanEfektif = tuntutan.map((t) =>
    (adalahReveal(klausa) || adalahHook(klausa, indeks)) &&
    t.id === 'suasana_kantor_formal'
      ? { ...t, kekuatan: 'lunak' as const }
      : t
  );
  const keras = tuntutanEfektif.filter((t) => t.kekuatan === 'keras');
  const lunak = tuntutanEfektif.filter((t) => t.kekuatan === 'lunak');
  const merek = keras.find((t) => t.dinamisMerek);
  const reveal = adalahReveal(klausa) || Boolean(merek);

  if (merek) {
    return [
      {
        klausa,
        mulai: klausa.mulai,
        selesai: klausa.selesai,
        peran: 'reveal_merek',
        tuntutan: [merek, ...keras.filter((t) => t !== merek), ...lunak],
        fase: 0,
        adegan: null,
      },
    ];
  }

  if (reveal) {
    // Segmen reveal lanjutan adalah gerakan unboxing berlanjut,
    // bukan adu kata kunci. Bila ia hasil gabungan 2-3 kalimat
    // reveal yang panjang dan adegan unboxingnya tersedia, ia
    // menjadi urutan dua potongan (membuka, lalu produk utuh)
    // dengan batas di frasa/kalimat VO; tuntutan mengikuti detik
    // jangkarnya sehingga tidak ada flag keras duplikat di
    // potongan kedua. Selain itu satu slot utuh mengikuti
    // kalimatnya, urutan unboxing menang.
    const adeganUnboxing = inventarisLayak.filter((a) =>
      a.labelBukti.some((l) => LABEL_UNBOXING.includes(l))
    ).length;
    if (
      opsi.gabungan &&
      durasi > TEMPO_ACUAN_REVEAL_GABUNGAN_DTK &&
      adeganUnboxing >= 2
    ) {
      const batas = batasRevealGabungan(
        klausa,
        opsi.potonganAsal ?? [
          { teks: klausa.teks, mulai: klausa.mulai, selesai: klausa.selesai },
        ]
      );
      const semua = [...keras, ...lunak];
      return [
        {
          klausa,
          mulai: klausa.mulai,
          selesai: batas,
          peran: 'reveal_lanjutan' as const,
          tuntutan: semua.filter(
            (t) => t.detikJangkar === null || t.detikJangkar < batas
          ),
          fase: 1,
          adegan: null,
        },
        {
          klausa,
          mulai: batas,
          selesai: klausa.selesai,
          peran: 'reveal_lanjutan' as const,
          tuntutan: semua.filter(
            (t) => t.detikJangkar !== null && t.detikJangkar >= batas
          ),
          fase: 1,
          adegan: null,
        },
      ];
    }
    if (keras.length > 0) {
      return [
        {
          klausa,
          mulai: klausa.mulai,
          selesai: klausa.selesai,
          peran: 'reveal_lanjutan',
          tuntutan: [...keras, ...lunak],
          fase: 1,
          adegan: null,
        },
      ];
    }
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
  // Satu adegan yang membuktikan beberapa kata kunci kamus sekaligus
  // (uji kucek = bahan + nama bahan + tebal + anti kusut; model fit =
  // slimfit + kaki jenjang) adalah SATU visual, bukan sub-slot
  // berurutan yang saling menghabiskan pembukti sampai kata terakhir
  // jatuh ke pendukung. Tuntutan eksplisit storyboard (pengait)
  // tetap berdiri sendiri agar urutan detailnya terjaga.
  const satuAdeganMembuktikanSemua = (g: Tuntutan[]): boolean =>
    g.every((t) => t.deteksi) &&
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
  for (const t of keras) {
    const terakhir = kelompok[kelompok.length - 1];
    if (terakhir && satuAdeganMembuktikanSemua([...terakhir, t])) {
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
    };
  });
}

/* ------------------------------------------------------------------ */
/* Pemilihan adegan per slot (gerbang keras, lalu skor sederhana)      */
/* ------------------------------------------------------------------ */

const LABEL_KEMASAN_UTUH = 'kemasan_utuh_bermerek';
const LABEL_UNBOXING = ['unboxing_dibuka', 'kemasan_ditunjukkan'];

function skorKandidat(
  slot: SlotKerja,
  adegan: AdeganInventaris,
  kategori: string | null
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
  if (slot.peran === 'reveal_lanjutan') {
    // Urutan unboxing sesudah merek adalah urutan waktu footage:
    // membuka dulu, produk utuh kemudian. Tingkat kata kunci generik
    // tidak boleh membalik urutan itu.
    skor = -adegan.mulai * 10 + (adegan.skorKualitas ?? 5);
  }
  if (
    slot.peran !== 'hook' &&
    slot.peran !== 'reveal_merek' &&
    slot.peran !== 'reveal_lanjutan' &&
    adegan.keadaanProduk !== 'dipakai_model' &&
    (adegan.skorMenarik ?? 0) >= 8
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
  const durasiAdegan = adegan.selesai - adegan.mulai;
  if (slot.peran === 'hook') {
    if (durasiAdegan >= durasiSlot) skor += 5;
  } else if (slot.peran !== 'reveal_lanjutan') {
    if (durasiAdegan >= durasiSlot) {
      skor += 20;
    } else {
      skor -= Math.min(36, (durasiSlot - durasiAdegan) * 10);
    }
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
export function rentangBersihAdegan(
  adegan: AdeganInventaris,
  inventaris: AdeganInventaris[]
): Array<{ mulai: number; selesai: number }> {
  let rentang = [{ mulai: adegan.mulai, selesai: adegan.selesai }];
  for (const lain of inventaris) {
    if (
      lain.id === adegan.id ||
      lain.footageId !== adegan.footageId ||
      (lain.terlarang ?? []).length === 0
    ) {
      continue;
    }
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

/**
 * Jendela final sepanjang `panjang` sedekat mungkin ke
 * `mulaiDiinginkan`, utuh di dalam satu rentang bersih. Bila tidak
 * ada rentang bersih yang muat, jendela dipersingkat ke rentang
 * bersih terpanjang (slow-mo/boomerang render yang mengisi durasi,
 * bukan perpanjangan masuk kosong/ekor).
 */
export function hitungJendelaBersih(params: {
  adegan: AdeganInventaris;
  inventaris: AdeganInventaris[];
  panjang: number;
  mulaiDiinginkan: number;
}): { mulai: number; selesai: number; dipersingkat: boolean } {
  const { adegan, inventaris } = params;
  const panjang = Math.max(0.01, params.panjang);
  const bersih = rentangBersihAdegan(adegan, inventaris);
  if (bersih.length === 0) {
    const mulai = Math.min(
      Math.max(params.mulaiDiinginkan, adegan.mulai),
      Math.max(adegan.mulai, adegan.selesai - panjang)
    );
    return { mulai, selesai: mulai + panjang, dipersingkat: false };
  }
  const muat = bersih.filter((r) => r.selesai - r.mulai >= panjang - 0.001);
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
  const terpanjang = [...bersih].sort(
    (a, b) => b.selesai - b.mulai - (a.selesai - a.mulai) || a.mulai - b.mulai
  )[0];
  return {
    mulai: terpanjang.mulai,
    selesai: terpanjang.selesai,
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
}

function layakUntukSlot(
  slot: SlotKerja,
  adegan: AdeganInventaris,
  reservasi: KonteksReservasi = { adaTuntutanWarna: false, adaTuntutanBahan: false }
): boolean {
  if ((adegan.terlarang ?? []).length > 0) return false;
  // Kemasan reveal tidak dibocorkan di hook dan tidak dipakai ulang
  // di luar slot merek.
  if (
    adegan.labelBukti.includes(LABEL_KEMASAN_UTUH) &&
    slot.peran !== 'reveal_merek'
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
    reservasi.adaTuntutanWarna &&
    adegan.labelBukti.includes('pilihan_warna') &&
    !idTuntutan.some((id) =>
      ['pilihan_warna', 'warna_disebut', 'gestur_keranjang'].includes(id)
    )
  ) {
    return false;
  }
  if (
    reservasi.adaTuntutanBahan &&
    adegan.labelBukti.includes('uji_kucek') &&
    !idTuntutan.some((id) => TUNTUTAN_BAHAN.includes(id))
  ) {
    return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Perencana utama                                                     */
/* ------------------------------------------------------------------ */

export function rencanakanBaru(input: InputPerencanaBaru): HasilPerencanaBaru {
  const kategori = input.kategori ?? 'celana';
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
  const tuntutanPerKlausa = klausaList.map((klausa) =>
    tuntutanKlausa(klausa, kategori, input.merek ?? null)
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
      (adalahHook(e.klausa, e.indeks)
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
  const rentangTerpakai: AdeganInventaris[] = [];
  const reservasi: KonteksReservasi = {
    adaTuntutanWarna: slotKerja.some((s) =>
      s.tuntutan.some((t) => t.id === 'pilihan_warna')
    ),
    adaTuntutanBahan: slotKerja.some((s) =>
      s.tuntutan.some((t) => TUNTUTAN_BAHAN.includes(t.id))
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
  for (const slot of urutAlokasi) {
    // Anti-ulang nyata: bukan hanya id yang sama — adegan yang
    // rentangnya menimpa adegan terpakai di footage sama (induk vs
    // anak carve) juga tidak boleh terpilih, karena jendelanya bisa
    // menampilkan adegan yang sama dua kali.
    let pool = layak.filter(
      (a) =>
        !terpakai.has(a.id) &&
        layakUntukSlot(slot, a, reservasi) &&
        !rentangTerpakai.some(
          (lain) =>
            lain.footageId === a.footageId &&
            Math.min(lain.selesai, a.selesai) -
              Math.max(lain.mulai, a.mulai) >
              0.12
        )
    );
    if (slot.peran === 'reveal_lanjutan') {
      // Gerbang urutan unboxing: selama adegan membuka/produk utuh
      // tersedia, bukti generik (demo bentang jumbo) tidak boleh
      // menyela rangkaian reveal arufi.
      const unboxing = pool.filter((a) =>
        a.labelBukti.some((l) => LABEL_UNBOXING.includes(l))
      );
      if (unboxing.length > 0) pool = unboxing;
    }
    const kandidat = pool
      .map((a) => ({ adegan: a, ...skorKandidat(slot, a, kategori) }))
      .sort(
        (x, y) =>
          y.skor - x.skor ||
          x.adegan.mulai - y.adegan.mulai ||
          x.adegan.id.localeCompare(y.adegan.id)
      );
    const terpilih = kandidat[0]?.adegan ?? null;
    slot.adegan = terpilih;
    if (terpilih) {
      terpakai.add(terpilih.id);
      rentangTerpakai.push(terpilih);
    }
  }

  // Susun keluaran urut timeline + status bukti + flag jujur.
  const slot: SlotRencanaBaru[] = [...slotKerja]
    .sort((a, b) => a.mulai - b.mulai)
    .map((s) => {
      const durasiSlot = s.selesai - s.mulai;
      const flag: string[] = [];
      let jendelaMulai: number | null = null;
      let jendelaSelesai: number | null = null;
      let puncakDiTimeline: number | null = null;
      if (s.adegan) {
        const adeganTerpilih = s.adegan;
        const durasiAdegan = adeganTerpilih.selesai - adeganTerpilih.mulai;
        const panjang = Math.min(durasiSlot, durasiAdegan);
        const jangkarUtama =
          s.tuntutan.find((t) => t.dinamisMerek)?.detikJangkar ??
          s.tuntutan.find(
            (t) =>
              t.kekuatan === 'keras' &&
              nilaiTuntutan(t, adeganTerpilih, kategori, s.klausa.segmen ?? null) ===
                'terbukti'
          )?.detikJangkar ??
          s.tuntutan.find((t) => t.kekuatan === 'keras')?.detikJangkar ??
          null;
        const offsetPuncak =
          jangkarUtama !== null
            ? Math.min(Math.max(jangkarUtama - s.mulai, 0), durasiSlot)
            : durasiSlot / 2;
        const mulaiDiinginkan = Math.min(
          Math.max(s.adegan.puncak - offsetPuncak, s.adegan.mulai),
          s.adegan.selesai - panjang
        );
        // Jendela final tidak diperpanjang masuk segmen
        // kosong/ekor/buram di dalam rentang adegan induk.
        const jendela = hitungJendelaBersih({
          adegan: adeganTerpilih,
          inventaris,
          panjang,
          mulaiDiinginkan,
        });
        jendelaMulai = jendela.mulai;
        jendelaSelesai = jendela.selesai;
        puncakDiTimeline = s.mulai + (s.adegan.puncak - jendelaMulai);
        if (jendela.dipersingkat) {
          flag.push(
            `Jendela adegan ${s.adegan.id} dipersingkat menghindari segmen kosong/ekor (${(jendelaSelesai - jendelaMulai).toFixed(1)} dtk)`
          );
        }
        if (durasiAdegan < durasiSlot - 0.05) {
          flag.push(
            `Adegan ${s.adegan.id} lebih pendek dari slot (${durasiAdegan.toFixed(1)} dtk < ${durasiSlot.toFixed(1)} dtk)`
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
        flag,
      };
    });

  // Verifikasi akhir: pelanggaran menjadi flag laporan, bukan tambalan.
  const pelanggaran: string[] = [];
  const terlihat = new Map<string, number>();
  for (const s of slot) {
    if (s.adeganId) terlihat.set(s.adeganId, (terlihat.get(s.adeganId) ?? 0) + 1);
  }
  for (const [id, n] of terlihat) {
    if (n > 1) pelanggaran.push(`Anti-ulang dilanggar: adegan ${id} dipakai ${n} kali`);
  }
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
