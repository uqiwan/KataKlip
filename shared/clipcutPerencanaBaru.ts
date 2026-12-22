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
 * - Hook: adegan menarik bergantian 2-3 detik, kemasan reveal tidak
 *   dibocorkan di hook.
 * - Reveal lanjutan sesudah merek: urutan unboxing (membuka ->
 *   produk utuh) didahulukan dari bukti generik kata kunci segmen itu.
 * - Deterministik: masukan sama, keluaran sama persis.
 *
 * Modul ini belum terhubung ke UI/render; mesin lama tidak diubah.
 */

import {
  ekstrakKataKunci,
  nilaiKandidatBuktiKataKunci,
  type KataKunciTerdeteksi,
  type KataTimingKataKunci,
  type StatusBuktiKataKunci,
} from './clipcutKataKunci';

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
): number | null {
  if (!kata) return null;
  const teks = klausa.teks.toLowerCase();
  const pos = teks.indexOf(kata.toLowerCase());
  if (pos < 0) return null;
  const durasi = Math.max(0.01, klausa.selesai - klausa.mulai);
  return klausa.mulai + (pos / Math.max(1, klausa.teks.length)) * durasi;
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
    labelBukti: [...k.labelBukti],
    labelPendukung: [...k.labelPendukung],
    saranShot: k.saranShot,
    deteksi: k,
      dinamisMerek: k.dinamis === 'merek',
    }));
  for (const t of klausa.tuntutanEksplisit ?? []) {
    if (hasil.some((h) => h.id === t.id)) continue;
    hasil.push({
      id: t.id,
      label: t.label,
      kekuatan: t.kekuatan,
      prioritas: t.kekuatan === 'keras' ? 85 : 40,
      detikJangkar: jangkarDariKata(klausa, t.kataJangkar),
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

/**
 * Pecah klausa menjadi slot. Aturan pecah yang disengaja sederhana:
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
  jumlahHook = 2
): SlotKerja[] {
  const durasi = klausa.selesai - klausa.mulai;
  if (adalahHook(klausa, indeks)) {
    const jumlah = Math.max(1, Math.min(3, jumlahHook, Math.round(durasi / 2.5)));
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

  if (reveal && keras.length > 0) {
    // Segmen reveal lanjutan adalah satu gerakan unboxing berlanjut,
    // bukan adu kata kunci: satu slot utuh, urutan unboxing menang.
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
      g.every(
        (t) => nilaiTuntutan(t, a, kategori, klausa.segmen ?? null) === 'terbukti'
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

  // Batas sub-slot: titik tengah antar-jangkar kelompok.
  const jangkarKelompok = kelompok.map((g) => {
    const j = g
      .map((t) => t.detikJangkar)
      .filter((x): x is number => x !== null);
    return j.length > 0 ? Math.min(...j) : klausa.mulai;
  });
  return kelompok.map((g, i) => {
    const mulai =
      i === 0
        ? klausa.mulai
        : (jangkarKelompok[i - 1] + jangkarKelompok[i]) / 2;
    const selesai =
      i === kelompok.length - 1
        ? klausa.selesai
        : (jangkarKelompok[i] + jangkarKelompok[i + 1]) / 2;
    const berpembukti = g.some((t) => adaPembukti(t));
    return {
      klausa,
      mulai,
      selesai,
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
  // Sedikit preferensi adegan yang cukup panjang untuk slotnya.
  const durasiSlot = slot.selesai - slot.mulai;
  if (adegan.selesai - adegan.mulai >= durasiSlot) skor += 5;
  return { tingkat, skor };
}

function layakUntukSlot(slot: SlotKerja, adegan: AdeganInventaris): boolean {
  if ((adegan.terlarang ?? []).length > 0) return false;
  // Kemasan reveal tidak dibocorkan di hook dan tidak dipakai ulang
  // di luar slot merek.
  if (
    adegan.labelBukti.includes(LABEL_KEMASAN_UTUH) &&
    slot.peran !== 'reveal_merek'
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
  const layak = inventaris.filter((a) => (a.terlarang ?? []).length === 0);

  const klausaList = input.klausa ?? [];
  const tuntutanPerKlausa = klausaList.map((klausa) =>
    tuntutanKlausa(klausa, kategori, input.merek ?? null)
  );
  // Anggaran hook: jendela bergantian 2-3 dtk, tetapi tidak sampai
  // membuat slot isi kehabisan adegan (mode satu footage sempit).
  const slotNonHook = klausaList.reduce(
    (n, klausa, i) =>
      n +
      (adalahHook(klausa, i)
        ? 0
        : bentukSlot(klausa, i, tuntutanPerKlausa[i], layak, kategori).length),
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
  klausaList.forEach((klausa, i) => {
    slotKerja.push(
      ...bentukSlot(klausa, i, tuntutanPerKlausa[i], layak, kategori, jumlahHook)
    );
  });

  // Alokasi global berfase: merek -> reveal lanjutan -> keras
  // berpembukti -> keras celah (pendukung) -> hook -> lunak.
  // Di dalam fase: urutan klausa. Pembukti langka dicadangkan untuk
  // slot yang membutuhkannya sebelum slot lain sempat mencurinya.
  const terpakai = new Set<string>();
  // Di dalam satu fase, slot berpembukti paling langka dialokasikan
  // dulu: pengait pinggang (satu pembukti) tidak boleh dicuri slot
  // jahitan generik yang pembuktinya banyak, walau jahitan diucapkan
  // lebih dulu. Urutan klausa tetap penentu di antara yang setara.
  const jumlahPembukti = (slot: SlotKerja): number => {
    const keras = slot.tuntutan.filter((t) => t.kekuatan === 'keras');
    if (!keras.length) return Number.POSITIVE_INFINITY;
    return layak.filter(
      (a) =>
        layakUntukSlot(slot, a) &&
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
      (pembuktiPerSlot.get(a) ?? 0) - (pembuktiPerSlot.get(b) ?? 0) ||
      // Setara langka: tuntutan berprioritas lebih tinggi dulu
      // (kaki jenjang 85 mengalahkan slim fit 80 memperebutkan
      // satu-satunya shot model kaki penuh).
      prioritasSlot(b) - prioritasSlot(a) ||
      a.mulai - b.mulai
  );
  for (const slot of urutAlokasi) {
    let pool = layak.filter(
      (a) => !terpakai.has(a.id) && layakUntukSlot(slot, a)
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
    if (terpilih) terpakai.add(terpilih.id);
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
        const durasiAdegan = s.adegan.selesai - s.adegan.mulai;
        const panjang = Math.min(durasiSlot, durasiAdegan);
        const jangkarUtama =
          s.tuntutan.find((t) => t.dinamisMerek)?.detikJangkar ??
          s.tuntutan.find((t) => t.kekuatan === 'keras')?.detikJangkar ??
          null;
        const offsetPuncak =
          jangkarUtama !== null
            ? Math.min(Math.max(jangkarUtama - s.mulai, 0), durasiSlot)
            : durasiSlot / 2;
        jendelaMulai = Math.min(
          Math.max(s.adegan.puncak - offsetPuncak, s.adegan.mulai),
          s.adegan.selesai - panjang
        );
        jendelaSelesai = jendelaMulai + panjang;
        puncakDiTimeline = s.mulai + (s.adegan.puncak - jendelaMulai);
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
