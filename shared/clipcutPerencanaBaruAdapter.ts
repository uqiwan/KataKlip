/**
 * Adapter bersama perencana generasi baru (Gelombang 14).
 *
 * Satu kontrak untuk server dan lokal: unit visual mentah (hasil vision
 * masing-masing jalur) diterjemahkan ke inventaris adegan prototipe
 * (clipcutPerencanaBaru), dan slot narasi diterjemahkan ke klausa.
 * Server dan lokal hanya berbeda cara mengambil unit mentahnya;
 * penyaringan label, sintesis keadaan, penanda terlarang, dan
 * deduplikasi tumpang tindih terjadi di sini persis sama.
 */

import type {
  AdeganInventaris,
  KlausaBaru,
  PenandaTerlarang,
  SumberFootageBaru,
  TuntutanEksplisit,
} from './clipcutPerencanaBaru.ts';
import {
  adalahTeksRevealKuat,
  type LabelBuktiAdegan,
} from './clipcutKataKunci.ts';

export type MesinPerencana = 'baru';

/**
 * Gelombang 16: perencana baru satu-satunya. Nilai apa pun dari
 * klien/proyek lama ('lama', kosong, aneh) dinormalisasi ke 'baru'
 * agar tidak ada jalur yang bisa memilih mesin lama lagi.
 */
export function normalisasiMesinPerencana(
  _nilai?: unknown
): MesinPerencana {
  return 'baru';
}

/**
 * Ambang keyakinan label bukti heuristik. Label di bawah 0,8 adalah
 * tebakan lemah (mis. model_memakai_celana 0,75 dari teks generik,
 * keadaan dipakai 0,7) dan tidak boleh menjadi "terbukti" palsu di
 * perencana baru; label vision eksplisit (0,95 server / 1 lokal) dan
 * heuristik tegas (>=0,8) lolos. Keadaan terstruktur vision tetap
 * disintesis terpisah di bawah, jadi bukti dipakai yang tegas tidak
 * hilang hanya karena label heuristiknya lemah.
 */
export const AMBANG_KEYAKINAN_LABEL_BUKTI = 0.8;

export function saringLabelBukti(
  label: Array<string | LabelBuktiAdegan> | null | undefined
): string[] {
  const hasil = new Set<string>();
  for (const l of label || []) {
    if (typeof l === 'string') {
      if (l) hasil.add(l);
    } else if (l && l.label && Number(l.keyakinan) >= AMBANG_KEYAKINAN_LABEL_BUKTI) {
      hasil.add(l.label);
    }
  }
  return [...hasil];
}

/**
 * Skor menarik 0..10 dari scroll_stop_score vision. Skala prompt
 * vision server/lokal adalah 0,0-1,0 (gemini_client + editorial
 * brain); nilai >1 diperlakukan skala 0-10, >10 skala 0-100.
 * Tanpa skor: is_scroll_stopper tegas = 8, selain itu 4 (netral
 * rendah agar tidak mengalahkan adegan yang benar-benar dinilai).
 */
export function normalisasiSkorMenarik(
  scrollStopScore?: number | null,
  isScrollStopper?: boolean | null
): number {
  const v = Number(scrollStopScore);
  if (Number.isFinite(v) && scrollStopScore != null) {
    const skala10 = v <= 1 ? v * 10 : v <= 10 ? v : v / 10;
    return Math.max(0, Math.min(10, skala10));
  }
  return isScrollStopper ? 8 : 4;
}

/** Skor kualitas 0..10 dari vision_score skala 0-100 (server). */
export function normalisasiSkorKualitas(
  visionScore?: number | null
): number {
  const v = Number(visionScore);
  if (!Number.isFinite(v) || visionScore == null) return 5;
  const skala10 = v > 10 ? v / 10 : v;
  return Math.max(0, Math.min(10, skala10));
}

/**
 * Tuntutan eksplisit dari teks klausa untuk kata yang belum tertangkap
 * kamus Gelombang 13 persis seperti storyboard proyek 01: jongkok,
 * pengait pinggang, dan "variasi ... warna" sebagai pilihan warna.
 */
export function tuntutanEksplisitDariTeks(
  teks: string
): TuntutanEksplisit[] {
  const t = String(teks || '');
  const hasil: TuntutanEksplisit[] = [];
  if (/\bjongkok\b/i.test(t)) {
    hasil.push({
      id: 'jongkok_dipakai',
      label: 'Jongkok / dipakai bergerak',
      kekuatan: 'keras',
      labelBukti: ['jongkok_dipakai', 'model_memakai_celana'],
      labelPendukung: ['gerak_aktif'],
      kataJangkar: 'jongkok',
      saranShot: 'Rekam model memakai celana lalu jongkok/bergerak aktif',
    });
  }
  if (/\bpengait\b/i.test(t)) {
    hasil.push({
      id: 'pengait_pinggang',
      label: 'Pengait pinggang',
      kekuatan: 'keras',
      labelBukti: ['pengait_pinggang', 'kancing_ditunjukkan'],
      labelPendukung: ['ban_pinggang', 'resleting_ditunjukkan'],
      kataJangkar: 'pengait',
      saranShot: 'Rekam close-up pengait pinggang dibuka-ditutup',
      menggantikan: ['kancing_ditunjukkan', 'ban_pinggang'],
    });
  }
  if (
    /\bvariasi\b[^.]{0,40}\bwarna\b/i.test(t) ||
    /\bwarna\b[^.]{0,40}\bvariasi\b/i.test(t)
  ) {
    hasil.push({
      id: 'pilihan_warna',
      label: 'Pilihan warna',
      kekuatan: 'keras',
      labelBukti: ['pilihan_warna'],
      labelPendukung: ['warna_disebut', 'kemasan_ditunjukkan'],
      kataJangkar: 'warna',
      saranShot: 'Rekam beberapa warna celana dijejerkan/dipegang bergantian',
      menggantikan: ['warna_disebut'],
    });
  }
  return hasil;
}

/**
 * G21: peran sumber dari penamaan footage arufi (demo/detail
 * dinamai sesuai jenisnya) bila peran terstruktur hilang — mis.
 * media_roles terindeks nama file lama sedangkan file proyek
 * berganti nama saat disalin, sehingga kedua sumber jatuh ke
 * 'tunggal' dan keseimbangan demo+detail tidak bisa ditegakkan.
 * Token eksplisit saja; tanpa token tidak menebak.
 */
export function inferSumberDariNama(
  namaAtauToken: string | string[] | null | undefined
): SumberFootageBaru | null {
  const token = (
    Array.isArray(namaAtauToken)
      ? namaAtauToken
      : String(namaAtauToken || '')
          .toLowerCase()
          .split(/[^a-z0-9]+/)
  )
    .map((t) => String(t).toLowerCase())
    .filter(Boolean);
  const adaDemo = token.some((t) => t === 'demo' || t === 'far');
  const adaDetail = token.some((t) => t === 'detail' || t === 'near');
  if (adaDemo && !adaDetail) return 'demo';
  if (adaDetail && !adaDemo) return 'detail';
  return null;
}

/* ------------------------------------------------------------------ */
/* Klausa dari slot narasi                                             */
/* ------------------------------------------------------------------ */

export interface SlotMentahKlausa {
  teks: string;
  mulai: number;
  akhir: number;
  kata?: Array<{ kata: string; mulai: number; akhir: number }> | null;
  segmen?: string | null;
  peran?: string | null;
  panduanVisual?: string | null;
}

export interface KlausaTerpetakan {
  klausa: KlausaBaru;
  /** Indeks slot induk (sebelum penggabungan hook) pembentuk klausa. */
  indeksSlotInduk: number[];
}

function adalahSlotHook(slot: SlotMentahKlausa, indeks: number): boolean {
  const seg = String(slot.segmen || '').toLowerCase();
  const peran = String(slot.peran || '').toLowerCase();
  if (seg.includes('hook') || peran === 'hook') return true;
  if (indeks !== 0 || seg || peran) return false;
  // G22 R2: slot pertama tanpa segmen yang isinya pengenalan
  // produk sebagai solusi adalah reveal, bukan Hook; melabelinya
  // HOOK di sini membuat perencana melarang kemasan bermerek.
  return !adalahTeksRevealKuat(slot.teks, slot.panduanVisual);
}

/**
 * Prinsip tempo isi (klarifikasi arufi Gelombang 15): batas potongan
 * mengikuti jeda napas dan kalimat/isi voice over dari sumbernya
 * (SRT/transkrip/timing kata), BUKAN angka detik. Detik hanya alat
 * ukur hasil; tidak ada durasi minimum/maksimum klausa yang kaku.
 * Kalimat pendek satu tarikan napas utuh tetap klausa sendiri walau
 * ±1 detik, dan kalimat panjang satu napas tidak dipotong hanya
 * karena melewati angka tertentu.
 *
 * Celah waktu antar-slot/kata dari sumber adalah penanda jeda napas.
 * Ambang di bawah hanya membedakan jeda napas menonjol (setara jeda
 * antar-kalimat, di atas jeda_klausa_min 0,22 dtk untuk jeda napas
 * biasa) dari jeda mikro di dalam satu tarikan napas: jeda mikro
 * tidak memecah kalimat, jeda menonjol adalah batas klausa.
 */
const AMBANG_JEDA_NAPAS_MENONJOL_DTK = 0.35;

/**
 * Pengaman terakhir saja: kalimat sangat panjang tanpa akhir kalimat
 * dan tanpa jeda napas menonjol. Melewati angka ini klausa dipotong
 * di batas frasa/slot pertama yang tidak menggantung sesudahnya —
 * bukan tepat di angka ini, dan angka ini tidak pernah memotong
 * kalimat yang masih wajar satu tarikan napas.
 */
const PENGAMAN_KALIMAT_SANGAT_PANJANG_DTK = 9;

/**
 * Kata yang membuat akhir teks menggantung: jeda sesudah kata ini
 * adalah jeda di tengah frasa, bukan batas klausa (mis. "solusi
 * dari" + jeda + "Riliza" tetap satu klausa).
 */
const KATA_GANTUNG = new Set([
  'yang', 'dan', 'atau', 'untuk', 'dengan', 'karena', 'tapi', 'tetapi',
  'namun', 'di', 'ke', 'dari', 'pada', 'dalam', 'buat', 'sama', 'seperti',
  'oleh', 'tentang', 'agar', 'supaya', 'kalau', 'jika', 'bila', 'saat',
  'ketika', 'sebab', 'serta', 'sebagai', 'tanpa',
]);

/**
 * Dua slot satu segmen bila segmen dan peran yang sama-sama terisi
 * tidak berubah; field kosong berarti tidak diketahui, bukan batas.
 */
function segmenSama(a: SlotMentahKlausa, b: SlotMentahKlausa): boolean {
  const norm = (v?: string | null) => String(v || '').trim().toLowerCase();
  const segA = norm(a.segmen);
  const segB = norm(b.segmen);
  const peranA = norm(a.peran);
  const peranB = norm(b.peran);
  return (!segA || !segB || segA === segB) && (!peranA || !peranB || peranA === peranB);
}

function teksGabungan(slots: SlotMentahKlausa[]): string {
  return slots
    .map((s) => String(s.teks || '').trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * Teks berakhir tanda akhir kalimat (. ? !), boleh diikuti tanda
 * kutip/kurung penutup. Elipsis ("...") adalah jeda menggantung,
 * bukan akhir kalimat.
 */
function berakhirKalimat(teks: string): boolean {
  const t = String(teks || '').trim();
  if (/\.\.["'\u201d\u2019)\]]*$/.test(t)) return false;
  return /[.!?]["'\u201d\u2019)\]]*$/.test(t);
}

function berakhirMenggantung(teks: string): boolean {
  const kata = String(teks || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const terakhir = (kata[kata.length - 1] || '').replace(/[^a-z\u00e0-\u00ff-]/g, '');
  return KATA_GANTUNG.has(terakhir);
}

/**
 * Jeda napas nyata sebelum slot berikutnya, dari celah waktu
 * sumbernya: celah antar-slot, atau celah antar-kata (kata terakhir
 * slot sebelumnya ke kata pertama slot berikutnya) bila timing kata
 * tersedia — celah kata menangkap jeda yang tertutup batas slot
 * yang rapat.
 */
function jedaNapasSebelum(
  sebelum: SlotMentahKlausa,
  slot: SlotMentahKlausa
): number {
  let jeda = Number(slot.mulai || 0) - Number(sebelum.akhir || 0);
  const kataSebelum = sebelum.kata || [];
  const kataSlot = slot.kata || [];
  if (kataSebelum.length && kataSlot.length) {
    const celahKata =
      Number(kataSlot[0].mulai) -
      Number(kataSebelum[kataSebelum.length - 1].akhir);
    if (Number.isFinite(celahKata)) jeda = Math.max(jeda, celahKata);
  }
  return Math.max(0, jeda);
}

interface KelompokKlausa {
  slots: SlotMentahKlausa[];
  indeks: number[];
  hook: boolean;
}

function durasiKelompok(g: KelompokKlausa): number {
  const mulai = Number(g.slots[0].mulai || 0);
  const akhir = Number(g.slots[g.slots.length - 1].akhir || mulai);
  return Math.max(0, akhir - mulai);
}

/**
 * Slot narasi -> klausa prototipe (Gelombang 15: tempo jeda napas).
 *
 * Hook boleh cepat: sub-slot hook berurutan digabung jadi satu
 * klausa (prototipe sendiri yang membaginya 2-3 detik bergantian).
 *
 * Isi mengikuti kalimat/jeda napas voice over, bukan slot ±1 detik
 * mesin lama dan bukan angka detik: fragmen slot dalam satu
 * kalimat/satu tarikan napas digabung menjadi satu klausa. Batas
 * klausa hanya di (a) akhir kalimat (. ? !), (b) jeda napas nyata
 * yang menonjol pada celah antar-slot/kata dari sumbernya, atau
 * (c) perubahan isi/segmen — penggabungan tidak pernah melewati
 * batas Hook→isi atau segmen besar (reveal→feature→CTA), dan jeda
 * sesudah kata gantung ("solusi dari" + jeda + "Riliza") adalah
 * jeda tengah frasa, bukan batas. Kalimat merek ("Aku baru nemu
 * solusi dari Riliza.") berakhir di titiknya dan tidak menelan
 * kalimat berikutnya; kalimat pendek satu napas utuh tetap klausa
 * sendiri walau ±1 detik. Satu-satunya peran angka detik adalah
 * pengaman kalimat sangat panjang tanpa jeda (lihat
 * PENGAMAN_KALIMAT_SANGAT_PANJANG_DTK).
 *
 * Selesai klausa diperpanjang sampai awal klausa berikutnya /
 * durasi audio agar timeline hasil tidak berlubang di jeda
 * antar-klausa. Deterministik: hanya bergantung urutan slot masuk.
 */
export function bangunKlausaBaru(
  slots: SlotMentahKlausa[],
  durAudio?: number | null
): KlausaTerpetakan[] {
  const kelompok: KelompokKlausa[] = [];
  slots.forEach((slot, i) => {
    const hook = adalahSlotHook(slot, i);
    const terakhir = kelompok[kelompok.length - 1];
    let gabung = false;
    if (terakhir && hook && terakhir.hook) {
      gabung = true;
    } else if (terakhir && !hook && !terakhir.hook) {
      const slotTerakhir = terakhir.slots[terakhir.slots.length - 1];
      const teksKini = teksGabungan(terakhir.slots);
      const menggantung = berakhirMenggantung(teksKini);
      // G22 T2: fragmen berakhir koma/titik koma atau kata
      // gantung adalah tengah kalimat — jeda koma alami 0,35-0,6
      // dtk tidak menguncinya jadi klausa pendek sendiri. Fragmen
      // tanpa koma digabung selama jedanya masih jeda dalam
      // kalimat; jeda sangat panjang tanpa tanda kalimat tetap
      // batas (transkrip tanpa tanda baca).
      const fragmenKoma = /[,;:]\s*$/.test(teksKini.trim());
      gabung =
        segmenSama(slotTerakhir, slot) &&
        !berakhirKalimat(teksKini) &&
        (menggantung ||
          fragmenKoma ||
          jedaNapasSebelum(slotTerakhir, slot) <
            AMBANG_JEDA_NAPAS_MENONJOL_DTK) &&
        // Pengaman terakhir kalimat sangat panjang tanpa jeda:
        // potong di batas frasa pertama yang tidak menggantung.
        (menggantung ||
          fragmenKoma ||
          durasiKelompok(terakhir) < PENGAMAN_KALIMAT_SANGAT_PANJANG_DTK);
    }
    if (gabung && terakhir) {
      terakhir.slots.push(slot);
      terakhir.indeks.push(i);
    } else {
      kelompok.push({ slots: [slot], indeks: [i], hook });
    }
  });

  return kelompok.map((g, gi) => {
    const pertama = g.slots[0];
    const terakhirSlot = g.slots[g.slots.length - 1];
    const berikut = kelompok[gi + 1]?.slots[0];
    const mulai = Number(pertama.mulai || 0);
    let selesai = Number(terakhirSlot.akhir || mulai);
    if (berikut && Number(berikut.mulai) > selesai) {
      selesai = Number(berikut.mulai);
    }
    if (!berikut && durAudio && Number(durAudio) > selesai) {
      selesai = Number(durAudio);
    }
    if (selesai <= mulai) selesai = mulai + 0.5;
    const teks = g.slots
      .map((s) => String(s.teks || '').trim())
      .filter(Boolean)
      .join(' ');
    const kataTiming = g.slots.flatMap((s) =>
      (s.kata || []).map((k) => ({
        kata: String(k.kata || ''),
        mulai: Number(k.mulai),
        selesai: Number(k.akhir),
      }))
    );
    // Segmen + peran digabung: peran reveal_curiosity/hook tetap
    // terbaca perencana walau nama segmennya generik ("Solusi").
    const segmenMentah = String(pertama.segmen || '').trim();
    const peranMentah = String(pertama.peran || '').trim();
    const segmen =
      (peranMentah &&
      !segmenMentah.toLowerCase().includes(peranMentah.toLowerCase())
        ? [segmenMentah, peranMentah].filter(Boolean).join(' ')
        : segmenMentah || peranMentah) ||
      (adalahSlotHook(pertama, g.indeks[0]) ? 'HOOK' : null);
    return {
      klausa: {
        id: `slot-${g.indeks[0]}`,
        teks,
        mulai,
        selesai,
        kataTiming: kataTiming.length ? kataTiming : null,
        segmen,
        panduanVisual: pertama.panduanVisual || null,
        tuntutanEksplisit: tuntutanEksplisitDariTeks(teks),
      },
      indeksSlotInduk: g.indeks,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Inventaris adegan dari unit visual mentah                           */
/* ------------------------------------------------------------------ */

export interface UnitMentahInventaris {
  id: string;
  footageId: string;
  /** Nama file footage asal (basename) untuk anti-ulang lintas video batch. */
  footageFile?: string | null;
  sumber: SumberFootageBaru;
  mulai: number;
  selesai: number;
  puncak?: number | null;
  labelBukti: Array<string | LabelBuktiAdegan>;
  keadaanProduk?: string | null;
  merekTerbaca?: string | null;
  unboxingStage?: string | null;
  isProductInUse?: boolean | null;
  isPackagingHero?: boolean | null;
  /** G19: produk benar-benar terlihat di unit ini (bukan hanya kemasan kosong). */
  hasProductVisible?: boolean | null;
  hasMeaningfulActivity?: boolean | null;
  hasColorVariants?: boolean | null;
  humanPresence?: string | null;
  /** Penanda terlarang yang sudah diputuskan jalur pemanggil. */
  terlarang?: PenandaTerlarang[];
  skorMenarik?: number;
  skorKualitas?: number;
  deskripsi?: string;
  /** Blob teks bukti (event_label, aksi, objek, tag) untuk sintesis. */
  teksBukti?: string;
}

/* ------------------------------------------------------------------ */
/* Sintesis label + penanda terlarang dari teks bukti (Gelombang 16A)  */
/*                                                                     */
/* Uji nyata arufi: footage detail penuh adegan kucek/remas tetapi    */
/* slot bahan tidak menampilkannya, gambar kosong masih lolos, dan    */
/* CTA kosong bukan pilihan warna. Akarnya di metadata vision yang    */
/* tidak sempurna: heuristik kamus hanya mengenali "diremas ...       */
/* mulus" dan "multiple colors", sedangkan deskripsi nyata berbunyi  */
/* "hand crumpling and squeezing the fabric, wrinkle test", "tangan   */
/* mengucek kain", "black, grey and navy pants shown one after        */
/* another", dan meja kosong berlabel netral/positif ("empty white    */
/* table, only RILIZA plastic packaging") bahkan berlabel kemasan     */
/* utuh bermerek dari heuristik. Sintesis di adapter bersama ini      */
/* berlaku persis sama untuk server dan lokal.                        */
/* ------------------------------------------------------------------ */

/**
 * Aksi uji kucek/remas kain. Kata kerja aksi saja; keadaan kusut
 * ("wrinkled pants", "celana berkerut") adalah masalah, bukan bukti
 * anti kusut, jadi tidak ikut. Negasi eksplisit membatalkan.
 */
const POLA_UJI_KUCEK =
  /\b(?:kucek|mengucek|dikucek|remas|meremas|diremas|pelintir|memelintir|dipelin\w*|crumpl\w*|scrunch\w*|squeez\w*|bunch\w*\s+up)\b|wrinkle[-\s]?test|(?:tes|uji)\s+(?:anti\s+)?kusut|uji\s+kucek|(?:menggosok|digosok|rubbing|rubbed|rub)\b[^.]{0,32}\b(?:kain|fabric|bahan|celana|pants)\b|\b(?:kain|fabric)\b[^.]{0,32}\b(?:digosok|rubbed|crumpled|squeezed)\b/;
const POLA_NEGASI_KUCEK =
  /\b(?:tidak|nggak|ngga|gak|no|not|without|tanpa)\b[^.]{0,24}\b(?:kucek|mengucek|dikucek|remas|meremas|diremas|crumpl\w*|squeez\w*)\b/;

const KELOMPOK_WARNA: Array<[string, RegExp]> = [
  ['hitam', /\b(?:hitam|black)\b/],
  ['putih', /\b(?:putih|white)\b/],
  ['abu', /\b(?:abu|grey|gray)\b/],
  ['navy', /\bnavy\b/],
  ['coklat', /\b(?:coklat|brown)\b/],
  ['krem', /\b(?:krem|cream|beige)\b/],
  ['hijau', /\b(?:hijau|green|olive)\b/],
  ['biru', /\b(?:biru|blue)\b/],
  ['merah', /\b(?:merah|red|marun|maroon)\b/],
  ['pink', /\bpink\b/],
  ['kuning', /\b(?:kuning|yellow)\b/],
  ['ungu', /\b(?:ungu|purple)\b/],
  ['oranye', /\b(?:oranye|orange)\b/],
  ['khaki', /\bkhaki\b/],
];

const POLA_PILIHAN_WARNA =
  /pilihan warna|varian(?:t)? warna|variasi warna|beberapa warna|warna\s+(?:bergantian|berjejer|dije\w+|lainnya|berurutan)|colou?r\s+(?:variants?|options?|choices?|variations?)|(?:multiple|several|different|various|three|two|3|2)\s+colou?rs?\b|colou?rs?\s+(?:shown|displayed|in a row|side by side)/;
const POLA_WARNA_BERGANTIAN =
  /bergantian|berjejer|berurutan|one after another|in turn|side by side|shown in sequence|berganti/;

const POLA_GESTUR_KERANJANG =
  /(?:menunjuk|pointing|gestur|tangan)[^.]{0,32}(?:kiri bawah|keranjang|bottom[-\s]?left|lower[-\s]?left|cart|basket)|pointing\s+(?:down|below)|menunjuk\s+ke\s+bawah/;

/** Label bukti yang disintesis dari blob teks bukti unit. */
export function sintesisLabelDariTeks(
  blob: string,
  labelAwal: Set<string>
): void {
  if (POLA_UJI_KUCEK.test(blob) && !POLA_NEGASI_KUCEK.test(blob)) {
    // Kucek adalah bukti persis bahan + anti kusut sekaligus; label
    // uji_kucek menandai kekhasannya agar slot bahan/detail
    // mengutamakannya di atas elusan/tekstur biasa dan agar unit
    // anaknya tidak ditelan unit induk saat deduplikasi.
    labelAwal.add('uji_kucek');
    labelAwal.add('anti_kusut');
    labelAwal.add('detail_bahan');
  }
  const warnaLabel = [...labelAwal].filter(
    (l) => l.startsWith('warna_') && l !== 'warna_disebut'
  );
  const warnaTeks = KELOMPOK_WARNA.filter(([, pola]) => pola.test(blob));
  if (
    POLA_PILIHAN_WARNA.test(blob) ||
    warnaLabel.length >= 2 ||
    warnaTeks.length >= 3 ||
    (warnaTeks.length >= 2 && POLA_WARNA_BERGANTIAN.test(blob))
  ) {
    labelAwal.add('pilihan_warna');
  }
  if (POLA_GESTUR_KERANJANG.test(blob)) {
    labelAwal.add('gestur_keranjang');
  }
}

const POLA_KOSONG =
  /meja kosong|empty (?:\w+ ){0,2}(?:table|room|frame|background|surface)\b|table (?:is )?empty|ruangan kosong|frame kosong|layar kosong|blank (?:table|background|frame)|(?:meja|ruangan|frame|layar|background|table|room)[^.]{0,16}\bkosong\b|\bkosong\b[^.]{0,16}(?:meja|ruangan|frame)|tidak ada (?:produk|model|aktivitas|orang|apa-apa)|no (?:product|person|model|activity)(?: visible)?\b|produk (?:tidak terlihat|keluar frame|dikeluarkan dari frame)|product (?:not visible|moved out of frame|removed from frame|out of frame)|mostly empty|hanya\b[^.]{0,24}\b(?:plastik|kemasan)\b|only\b[^.]{0,24}\b(?:plastic|packaging)\b|background only|nothing (?:visible|in frame)|kosong melompong/;
const POLA_EKOR =
  /model keluar frame|keluar dari frame|walks? out of frame|leav(?:es|ing) the frame|exit(?:s|ing)? (?:the )?frame|meninggalkan frame|wind[-\s]?down/;
/**
 * Aksi produk nyata di unit yang sama: unit campuran (produk lalu
 * ekor kosong dalam satu ringkasan panjang) tidak dimatikan utuh;
 * segmen kosongnya dijaga unit anak terlarang + jendela bersih
 * perencana. Unit kosong dominan tidak punya aksi ini.
 */
const POLA_AKSI_PRODUK =
  /\b(?:memegang|membentang\w*|mengucek|meremas|mengelus|stroking|crumpling|squeezing|holding|showing|presenting|dipakai|jongkok|membuka|unboxing|menunjukkan|displaying|wearing|squatting|dijembreng|dibentangkan|dikucek|diremas|memakai|berjalan|walking)\b/;

/**
 * Penanda terlarang dari teks bukti. Field terstruktur vision sering
 * netral pada adegan kosong ("clean bright shot" meja kosong), jadi
 * teksnya sendiri yang menjadi gerbang keras inventaris. Buram
 * berlaku tanpa syarat (selain blur latar/bokeh); kosong/ekor hanya
 * bila dominan, bukan ekor ringkasan unit campuran.
 */
/**
 * G18: meja/latar kosong berlabel netral/positif tanpa kata
 * "empty/kosong" ("white table surface with RILIZA packaging in
 * the corner, clean bright product shot") lolos gerbang G16 dan
 * tampil 19,0-22,7 dtk di output nyata. Pola ini hanya berlaku
 * bila tidak ada produk/model/tangan yang menjadi subjek: kemasan
 * di pojok/latar saja bukan produk yang ditampilkan.
 */
const POLA_MEJA_LATAR_SAJA =
  /(?:white|plain|clean|bright|empty|blank)\s+(?:table|surface|background|backdrop|wall)\b|(?:table|surface)\s+(?:top|surface)\b|meja\s+(?:putih|bersih|terang)\b|permukaan\s+meja|latar\s+(?:putih|bersih|terang|polos)\b|background\s+(?:putih|bersih|polos)\b|(?:packaging|plastic|kemasan|plastik)[^.]{0,32}\b(?:in the corner|in the background|at the edge|di pojok|di latar|di sudut|di tepi)\b|\b(?:in the corner|di pojok)\b[^.]{0,32}(?:packaging|plastic|kemasan|plastik)\b|no hands?\b|tanpa tangan\b/;
const POLA_SUBJEK_PRODUK =
  /\b(?:celana|pants|trousers|produk|product|model|tangan|hand|hands|orang|person|kain|fabric|pinggang|waistband|kantong|pocket|jahitan|stitching)\b/;

/**
 * G19: plastik/kemasan KOSONG tanpa produk. Merek RILIZA yang
 * terbaca pada plastik kosong bukan reveal: reveal sah hanya
 * kemasan utuh yang BERISI produk. Pola ini mengalahkan label
 * kemasan/unboxing/merek dan kata aksi ringkasan unit panjang
 * ("unboxing sequence ... only empty plastic packaging left").
 */
const POLA_PLASTIK_KOSONG =
  /(?:plastik|kemasan|plastic|packaging|bungkus)\s+(?:kosong|empty)|empty\s+(?:plastic|packaging)|hanya\b[^.]{0,32}\b(?:plastik|kemasan|plastic|packaging)\b|only\b[^.]{0,32}\b(?:plastic|packaging)\b|(?:plastik|kemasan|plastic|packaging)\b[^.]{0,32}\b(?:di pojok|di latar|di sudut|in the corner|in the background|at the edge|tersisa|left behind|remaining)\b|tanpa produk|no product|produk (?:tidak terlihat|sudah dikeluarkan|sudah diambil)|product (?:not visible|already removed|removed from frame)/;
const POLA_PRODUK_DI_FRAME =
  /(?:celana|pants|trousers|produk|product|item|barang|baju|kemeja)\b[^.]{0,36}\b(?:terlihat|visible|di dalam kemasan|inside the packaging|masih terbungkus|still sealed|terlipat|folded|dibentang|dikucek|diremas|dipakai|worn|di luar kemasan|out of (?:the )?(?:packaging|package|plastic|bag)|ditunjukkan|diperlihatkan|tampak utuh|revealed|unboxed|unwrapped|pulled out|taken out)\b|(?:memegang|membentangkan|mengucek|meremas|mengeluarkan|menunjukkan|memperlihatkan|holding|showing|presenting|wearing|jongkok|squatting|revealing|unwrapping|unboxing|pulling out|taking out|displaying)\b[^.]{0,36}\b(?:celana|pants|trousers|produk|product|kain|fabric|item|barang|baju|kemeja)\b/;

export function adalahPlastikKosong(blob: string): boolean {
  const tanpaNegasi = blob.replace(
    /no product visible|tidak ada produk|produk tidak terlihat|produk sudah dikeluarkan|produk sudah diambil|product already removed|product removed from frame|no product|tanpa produk/g,
    ''
  );
  return POLA_PLASTIK_KOSONG.test(blob) && !POLA_PRODUK_DI_FRAME.test(tanpaNegasi);
}

export function penandaTerlarangDariTeks(blob: string): PenandaTerlarang[] {
  const terlarang = new Set<PenandaTerlarang>();
  const tanpaBlurLatar = blob.replace(
    /background blur|blurred background|bokeh/g,
    ''
  );
  if (
    /\b(?:blurry|blurred|out of focus|buram|tidak fokus)\b|gambar goyang|shaky camera/.test(
      tanpaBlurLatar
    )
  ) {
    terlarang.add('buram');
  }
  // G19: plastik kosong / meja kosong eksplisit tanpa produk di
  // frame adalah kosong walau ringkasan unit panjang menyebut kata
  // aksi ("unboxing", "holding") dari bagian lain unit itu.
  if (adalahPlastikKosong(blob)) terlarang.add('kosong');
  if (!POLA_AKSI_PRODUK.test(blob) || adalahPlastikKosong(blob)) {
    if (POLA_KOSONG.test(blob)) terlarang.add('kosong');
    if (POLA_EKOR.test(blob)) terlarang.add('ekor');
    // Meja/latar saja + kemasan di pojok/latar, tanpa subjek produk.
    // Frasa label generik "product shot" bukan subjek produk.
    const blobTanpaLabelGenerik = blob
      .replace(/product shot/g, '')
      .replace(
        /\b(?:no|tanpa|tidak ada)\s+(?:hands?|tangan|product|produk|person|orang|model)\b/g,
        ''
      );
    if (
      POLA_MEJA_LATAR_SAJA.test(blob) &&
      !POLA_SUBJEK_PRODUK.test(blobTanpaLabelGenerik)
    ) {
      terlarang.add('kosong');
    }
  }
  return [...terlarang];
}

function normalisasiKeadaan(
  unit: UnitMentahInventaris,
  label: Set<string>
): string | undefined {
  const keadaan = String(unit.keadaanProduk || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const blob = String(unit.teksBukti || '').toLowerCase();
  const dipakai =
    unit.isProductInUse === true ||
    keadaan === 'dipakai_model' ||
    keadaan === 'dipakai' ||
    keadaan === 'in_use' ||
    /\bjongkok\b|\bsquat/.test(blob);
  if (dipakai) {
    label.add('model_memakai_celana');
    if (/\bjongkok\b|\bsquat/.test(blob)) label.add('jongkok_dipakai');
    return 'dipakai_model';
  }
  if (keadaan && keadaan !== 'lainnya') return keadaan;
  // Sintesis dipegang_model: bukti memegang/membentangkan produk oleh
  // model (bahasa hook arufi). Close-up detail tangan memegang pengait
  // bukan presentasi model, jadi footage detail dikecualikan kecuali
  // badan model terlihat.
  const buktiMemegang =
    /\b(memegang|dipegang|membentangkan|dibentangkan|dijembreng|holding|held|presentasi|presenting)\b/.test(
      blob
    );
  if (
    buktiMemegang &&
    (unit.sumber !== 'detail' || unit.humanPresence === 'full_body')
  ) {
    return 'dipegang_model';
  }
  return keadaan || undefined;
}

/**
 * Unit mentah -> inventaris prototipe: saring label lemah, sintesis
 * label unboxing/keadaan dari field terstruktur vision, lalu
 * deduplikasi unit tumpang tindih (induk + anak carve).
 *
 * Gelombang 16A: deduplikasi lama membuang unit anak yang rentangnya
 * menimpa induk >0,12 detik, sehingga anak kucek di dalam induk
 * panjang berlabel generik kaya hilang sebelum perencana melihatnya,
 * dan segmen kosong/ekor anak ikut hilang sehingga jendela induk
 * bisa masuk kosong. Sekarang yang dibuang hanya unit yang tidak
 * menambah apa-apa: unit terlarang selalu dipertahankan (penanda
 * rentang kosong/ekor/buram untuk jendela bersih), dan unit layak
 * dipertahankan bila ia membawa label bukti khas yang tidak dimiliki
 * unit tumpang tindih yang sudah diterima. Anti-ulang jendela
 * tumpang tindih ditegakkan perencana saat alokasi, bukan dengan
 * menelan unit anak di sini.
 */
export function bangunInventarisBaru(
  units: UnitMentahInventaris[]
): AdeganInventaris[] {
  const adegan: AdeganInventaris[] = [];
  for (const unit of units) {
    const mulai = Number(unit.mulai || 0);
    const selesai = Number(unit.selesai || 0);
    if (!(selesai - mulai >= 0.3)) continue;
    const label = new Set(saringLabelBukti(unit.labelBukti));
    const blob = String(unit.teksBukti || '').toLowerCase();
    // Keadaan "detail_bahan" saja tidak membuktikan bahan bila fokus
    // adegan jahitan/pengait/pinggang/kantong tanpa kain/tekstur/
    // kucek/elus: label itu gugur agar slot bahan tidak diisi
    // close-up pinggang. Bukti kain eksplisit tetap dipertahankan.
    if (
      label.has('detail_bahan') &&
      /(jahitan|pengait|pinggang|kantong|resleting)/.test(blob) &&
      !/(bahan|kain|tekstur|kucek|elus|wool|material|fabric|serat)/.test(blob)
    ) {
      label.delete('detail_bahan');
    }
    const stage = String(unit.unboxingStage || '').toLowerCase();
    const isFullSequence =
      stage === 'full_unboxing_sequence' || stage === 'full_sequence';
    if (stage === 'opening_process' || stage === 'opening' || isFullSequence) {
      label.add('unboxing_dibuka');
    }
    if (stage === 'product_reveal' || isFullSequence || stage === 'reveal') {
      label.add('kemasan_ditunjukkan');
    }
    // G21+G22 R5: label kemasan utuh berisi bermerek lahir dari
    // KEADAAN terstruktur + merek cocok, bukan redaksi persis
    // vision. Bentuk kemasan per kategori adalah petunjuknya:
    // pakaian terlipat dalam plastik berlabel merek, elektronik
    // dalam box/kotak utuh. Syaratnya kemasan/terbungkus DAN
    // (merek/logo/label terbaca ATAU keadaan tersegel/hero dengan
    // produk terlihat); hangtag saja dan produk sudah dipakai
    // bukan kemasan utuh. Gerbang plastik kosong di bawah tetap
    // mencabut label ini bila produknya tidak di dalam kemasan.
    const keadaanMentahKemasan = String(unit.keadaanProduk || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    const keadaanTerbungkus = [
      'terbungkus',
      'masih_terbungkus',
      'sealed',
      'sealed_package',
      'in_packaging',
      'dalam_kemasan',
      'kemasan_utuh',
      'packaging_hero',
      'unopened',
      'belum_dibuka',
    ].includes(keadaanMentahKemasan);
    const stageTersegel = [
      'sealed_package',
      'sealed',
      'packaging_hero',
      'unopened',
      'before_opening',
    ].includes(stage);
    const adaKemasanTeks =
      /\b(?:kemasan|plastik|bungkus|packaging|plastic|package|box|kotak|dus|kardus)\b/.test(blob) ||
      /\b(?:terbungkus|sealed|unopened|wrapped|still in)\b/.test(blob);
    const adaMerekTeks =
      /\b(?:merek|bermerek|brand|logo|label|berlabel|bertuliskan|printed|hangtag)\b/.test(blob) ||
      Boolean(unit.merekTerbaca);
    const polaKemasanUtuhTeks =
      // Kemasan + identitas merek dalam satu deskripsi, urutan bebas.
      (adaKemasanTeks &&
        adaMerekTeks &&
        /(?:terlipat|folded|di dalam|inside|dalam|in)\b[^.]{0,48}\b(?:plastik|kemasan|plastic|packaging|box|kotak)\b|(?:plastik|kemasan|plastic|packaging|box|kotak)\b[^.]{0,48}\b(?:berlabel|bertuliskan|printed|logo|merek|brand|label)\b|(?:berlabel|bertuliskan)\b[^.]{0,32}\b(?:merek|brand|logo)\b|(?:masih|still)\s+(?:terbungkus|sealed|in\b)|terbungkus\s+(?:rapi|utuh)|kemasan\s+(?:utuh|bermerek|berlabel)|sealed\s+(?:package|packaging|box|plastic)|unopened\s+(?:package|packaging|box)|wrapped\s+(?:product|in)\b[^.]{0,48}\b(?:packaging|plastic|logo|brand)\b/.test(blob)) ||
      /kemasan utuh|sealed package|unopened (?:package|packaging|box)/.test(blob);
    const produkDipakai =
      unit.isProductInUse === true ||
      keadaanMentahKemasan === 'dipakai_model' ||
      keadaanMentahKemasan === 'dipakai' ||
      keadaanMentahKemasan === 'in_use';
    if (
      !produkDipakai &&
      (((stageTersegel ||
        keadaanTerbungkus ||
        isFullSequence ||
        unit.isPackagingHero === true) &&
        (unit.merekTerbaca ||
          polaKemasanUtuhTeks ||
          adaMerekTeks ||
          (unit.isPackagingHero === true &&
            unit.hasProductVisible === true) ||
          (keadaanTerbungkus && unit.hasProductVisible === true))) ||
        polaKemasanUtuhTeks)
    ) {
      label.add('kemasan_utuh_bermerek');
      if (unit.merekTerbaca || adaMerekTeks) label.add('merek_terbaca');
    }
    if (unit.hasColorVariants === true) label.add('pilihan_warna');
    if (/\bpengait\b|waistband hook|hook.{0,20}waist/.test(blob)) {
      label.add('pengait_pinggang');
    }
    // Gelombang 16A: kucek/pilihan warna/gestur dari teks bukti, dan
    // gerbang keras kosong/ekor/buram dari teks yang sama — label
    // positif heuristik pada meja kosong tidak boleh meloloskannya.
    sintesisLabelDariTeks(blob, label);
    // G19 gerbang plastik kosong: merek terbaca + is_packaging_hero
    // pada plastik KOSONG (produk sudah dikeluarkan, plastik di
    // pojok meja) dulu menjadi kemasan_utuh_bermerek dan tampil
    // saat VO solusi/size. Kemasan utuh sah hanya bila produk di
    // dalamnya terlihat; plastik kosong kehilangan semua label
    // reveal/unboxing/merek dan menjadi penanda kosong terlarang.
    const plastikKosong =
      adalahPlastikKosong(blob) || unit.hasProductVisible === false;
    if (plastikKosong) {
      label.delete('kemasan_utuh_bermerek');
      label.delete('kemasan_ditunjukkan');
      label.delete('unboxing_dibuka');
      label.delete('merek_terbaca');
    }
    // G19 gerbang bahan: presentasi demo di hanger/dipegang model
    // jarak jauh bukan bukti bahan walau heuristik memberi label
    // detail_bahan. Bukti bahan hanya dari detail dekat/kucek/elus
    // kain; tanpa itu label bahan gugur agar slot bahan memilih
    // kucek yang tersedia, bukan hanger.
    const keadaanMentah = String(unit.keadaanProduk || '').toLowerCase();
    if (
      unit.sumber === 'demo' &&
      !label.has('uji_kucek') &&
      !/(kucek|remas|crumpl|squeez|elus|stroking|tekstur|texture)/.test(blob) &&
      (keadaanMentah.includes('dipegang') ||
        keadaanMentah.includes('dipakai') ||
        /hanger|gantungan|presentasi|presenting|holding/.test(blob))
    ) {
      label.delete('detail_bahan');
      label.delete('anti_kusut');
      label.delete('detail_tekstur');
    }
    const terlarang = [
      ...new Set([
        ...(unit.terlarang || []),
        ...penandaTerlarangDariTeks(blob),
        ...(plastikKosong ? (['kosong'] as PenandaTerlarang[]) : []),
      ]),
    ];
    const keadaanProduk = normalisasiKeadaan(unit, label);
    const puncakMentah =
      unit.puncak != null && Number.isFinite(Number(unit.puncak))
        ? Number(unit.puncak)
        : isFullSequence
          ? mulai + Math.min(1.5, (selesai - mulai) * 0.25)
          : (mulai + selesai) / 2;
    adegan.push({
      id: unit.id,
      footageId: unit.footageId,
      ...(unit.footageFile ? { footageFile: unit.footageFile } : {}),
      sumber: unit.sumber,
      mulai,
      selesai,
      puncak: Math.min(Math.max(puncakMentah, mulai), selesai),
      labelBukti: [...label],
      ...(keadaanProduk ? { keadaanProduk } : {}),
      merekTerbaca: plastikKosong ? null : unit.merekTerbaca || null,
      ...(terlarang.length ? { terlarang } : {}),
      skorMenarik: unit.skorMenarik ?? 4,
      skorKualitas: unit.skorKualitas ?? 5,
      ...(unit.deskripsi ? { deskripsi: unit.deskripsi } : {}),
    });
  }

  // Label khas langka: pembukti persis momen kunci. Unit pembawanya
  // diproses lebih dulu dan tidak ditelan induk generik.
  const LABEL_KHAS = [
    'uji_kucek',
    'pilihan_warna',
    'kemasan_utuh_bermerek',
    'pengait_pinggang',
    'jongkok_dipakai',
    'gestur_keranjang',
  ];
  const prioritas = (a: AdeganInventaris): number =>
    ((a.terlarang || []).length ? 0 : 1000) +
    a.labelBukti.filter((l) => LABEL_KHAS.includes(l)).length * 50 +
    a.labelBukti.length * 10 +
    (a.keadaanProduk ? 5 : 0) +
    (a.skorKualitas ?? 5) +
    // Jangkauan induk dipertahankan lebih dulu; anak khas tetap
    // menang lewat bonus label khas dan label barunya.
    Math.min(a.selesai - a.mulai, 20) * 0.1;
  const urut = [...adegan].sort(
    (x, y) => prioritas(y) - prioritas(x) || x.mulai - y.mulai || x.id.localeCompare(y.id)
  );
  const tumpangTindih = (a: AdeganInventaris, b: AdeganInventaris): boolean =>
    a.footageId === b.footageId &&
    Math.min(a.selesai, b.selesai) - Math.max(a.mulai, b.mulai) > 0.12;
  const diterima: AdeganInventaris[] = [];
  for (const calon of urut) {
    const bentrok = diterima.filter((lain) => tumpangTindih(lain, calon));
    if (bentrok.length === 0) {
      diterima.push(calon);
      continue;
    }
    // Segmen terlarang adalah penanda rentang kosong/ekor/buram:
    // selalu masuk (kecuali duplikat rentang persis) agar jendela
    // unit induk tidak diperpanjang masuk ke dalamnya.
    if ((calon.terlarang || []).length > 0) {
      const duplikatPersis = bentrok.some(
        (lain) =>
          (lain.terlarang || []).length > 0 &&
          Math.abs(lain.mulai - calon.mulai) <= 0.12 &&
          Math.abs(lain.selesai - calon.selesai) <= 0.12
      );
      if (!duplikatPersis) diterima.push(calon);
      continue;
    }
    // Unit layak tumpang tindih hanya masuk bila membawa label bukti
    // yang belum dimiliki unit bentroknya (anak kucek di dalam induk
    // elus, anak pilihan warna di dalam induk terlipat, induk
    // berlabel jahitan di sekitar anak kucek, dst), atau jangkauan
    // rentangnya belum tertutup unit bentroknya. Unit yang rentang
    // DAN labelnya tertutup penuh gabungan unit tumpang tindih lain
    // (induk unboxing 0-12 di atas anak kemasan+membuka+terlipat)
    // tetap dibuang. Anti-ulang tumpang tindih ditegakkan perencana
    // saat alokasi.
    const layakBentrokSemua = adegan.filter(
      (lain) =>
        lain.id !== calon.id &&
        !(lain.terlarang || []).length &&
        tumpangTindih(lain, calon)
    );
    const labelSemuaBentrok = new Set(
      layakBentrokSemua.flatMap((lain) => lain.labelBukti)
    );
    // Label warna tunggal insidental bukan bukti khas pembeda;
    // pilihan warna sudah disintesis jadi labelnya sendiri.
    const labelPembeda = calon.labelBukti.filter(
      (l) => !(l.startsWith('warna_') && l !== 'warna_disebut')
    );
    const labelTertutup = labelPembeda.every((l) =>
      labelSemuaBentrok.has(l)
    );
    const rentangTertutup = ((): boolean => {
      const potongan = layakBentrokSemua
        .map((lain) => ({
          mulai: Math.max(lain.mulai, calon.mulai),
          selesai: Math.min(lain.selesai, calon.selesai),
        }))
        .filter((r) => r.selesai > r.mulai)
        .sort((a, b) => a.mulai - b.mulai);
      let tertutupSampai = calon.mulai;
      for (const r of potongan) {
        if (r.mulai > tertutupSampai + 0.12) return false;
        tertutupSampai = Math.max(tertutupSampai, r.selesai);
      }
      return tertutupSampai >= calon.selesai - 0.12;
    })();
    if (labelTertutup && rentangTertutup) continue;
    // Label segmen terlarang bukan pengganti bukti unit layak.
    const labelBentrok = new Set(
      bentrok
        .filter((lain) => !(lain.terlarang || []).length)
        .flatMap((lain) => lain.labelBukti)
    );
    const punyaLabelBaru = labelPembeda.some((l) => !labelBentrok.has(l));
    if (punyaLabelBaru || !rentangTertutup) diterima.push(calon);
  }
  return diterima.sort(
    (x, y) =>
      x.footageId.localeCompare(y.footageId) ||
      x.mulai - y.mulai ||
      x.id.localeCompare(y.id)
  );
}

/**
 * G22 R7 fallback berjenjang satu-satunya untuk server+lokal bila
 * pool perencana kosong: reveal wajib kemasan berisi > unboxing >
 * merek terbaca, bukan kandidat generik berkualitas tertinggi;
 * slot lain mengutamakan label bukti yang dicari lalu kualitas.
 * Adegan terlarang tidak pernah jadi fallback. Hasilnya tetap
 * terflag jujur oleh pemanggil.
 */
export function pilihFallbackInventaris(
  inventaris: AdeganInventaris[],
  opsi: {
    peran: string;
    labelDicari?: string[];
    /** Id adegan yang boleh dipakai (unit asal tersedia). */
    bolehDipakai?: (adegan: AdeganInventaris) => boolean;
  }
): AdeganInventaris | null {
  const labelDicari = new Set(opsi.labelDicari ?? []);
  const peringkat = (a: AdeganInventaris): number => {
    let skor = (a.skorKualitas ?? 5) * 2;
    skor += a.labelBukti.filter((l) => labelDicari.has(l)).length * 25;
    if (opsi.peran === 'reveal_merek' || opsi.peran === 'reveal_lanjutan') {
      if (
        a.labelBukti.includes('kemasan_utuh_bermerek') &&
        a.keadaanProduk !== 'dipakai_model'
      ) {
        skor += 300;
      } else if (a.labelBukti.includes('unboxing_dibuka')) {
        skor += 200;
      } else if (a.labelBukti.includes('kemasan_ditunjukkan')) {
        skor += 150;
      } else if (a.labelBukti.includes('merek_terbaca')) {
        skor += 100;
      }
      if (a.sumber === 'detail') skor += 20;
    }
    if (opsi.peran === 'hook') {
      skor += (a.skorMenarik ?? 0) * 10;
      if (a.sumber === 'demo') skor += 30;
      if (a.labelBukti.includes('kemasan_utuh_bermerek')) skor -= 300;
    }
    return skor;
  };
  return (
    inventaris
      .filter(
        (a) =>
          !(a.terlarang || []).length &&
          (!opsi.bolehDipakai || opsi.bolehDipakai(a))
      )
      .sort(
        (x, y) =>
          peringkat(y) - peringkat(x) ||
          x.mulai - y.mulai ||
          x.id.localeCompare(y.id)
      )[0] || null
  );
}
