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
} from './clipcutPerencanaBaru';
import type { LabelBuktiAdegan } from './clipcutKataKunci';

export type MesinPerencana = 'lama' | 'baru';

/** Saklar mesin: hanya 'baru' eksplisit yang mengaktifkan mesin baru. */
export function normalisasiMesinPerencana(
  nilai: unknown
): MesinPerencana {
  return nilai === 'baru' ? 'baru' : 'lama';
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
  return seg.includes('hook') || peran === 'hook' || (indeks === 0 && !seg && !peran);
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
      gabung =
        segmenSama(slotTerakhir, slot) &&
        !berakhirKalimat(teksKini) &&
        // Jeda napas menonjol = batas klausa, kecuali tengah frasa.
        (menggantung ||
          jedaNapasSebelum(slotTerakhir, slot) <
            AMBANG_JEDA_NAPAS_MENONJOL_DTK) &&
        // Pengaman terakhir kalimat sangat panjang tanpa jeda:
        // potong di batas frasa pertama yang tidak menggantung.
        (menggantung ||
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
    const segmen =
      pertama.segmen ||
      (adalahSlotHook(pertama, g.indeks[0]) ? 'HOOK' : pertama.peran || null);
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
 * deduplikasi unit tumpang tindih (induk + anak carve) agar
 * anti-ulang prototipe nyata — dua unit yang rentangnya menimpa
 * >0,12 detik di footage sama tidak boleh sama-sama masuk, karena
 * jendela pilihannya bisa saling menimpa walau id-nya berbeda.
 * Yang dipertahankan: unit layak (bukan terlarang) berlabel bukti
 * terkaya, lalu kualitas tertinggi, lalu rentang terpendek (anak
 * carve lebih spesifik dari induknya).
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
    if (stage === 'opening_process' || stage === 'opening') {
      label.add('unboxing_dibuka');
    }
    if (
      stage === 'product_reveal' ||
      stage === 'full_unboxing_sequence' ||
      stage === 'full_sequence' ||
      stage === 'reveal'
    ) {
      label.add('kemasan_ditunjukkan');
    }
    if (
      (stage === 'sealed_package' || unit.isPackagingHero === true) &&
      unit.merekTerbaca
    ) {
      label.add('kemasan_utuh_bermerek');
      label.add('merek_terbaca');
    }
    if (unit.hasColorVariants === true) label.add('pilihan_warna');
    if (/\bpengait\b|waistband hook|hook.{0,20}waist/.test(blob)) {
      label.add('pengait_pinggang');
    }
    const keadaanProduk = normalisasiKeadaan(unit, label);
    const puncakMentah =
      unit.puncak != null && Number.isFinite(Number(unit.puncak))
        ? Number(unit.puncak)
        : (mulai + selesai) / 2;
    adegan.push({
      id: unit.id,
      footageId: unit.footageId,
      sumber: unit.sumber,
      mulai,
      selesai,
      puncak: Math.min(Math.max(puncakMentah, mulai), selesai),
      labelBukti: [...label],
      ...(keadaanProduk ? { keadaanProduk } : {}),
      merekTerbaca: unit.merekTerbaca || null,
      ...((unit.terlarang || []).length
        ? { terlarang: [...new Set(unit.terlarang)] }
        : {}),
      skorMenarik: unit.skorMenarik ?? 4,
      skorKualitas: unit.skorKualitas ?? 5,
      ...(unit.deskripsi ? { deskripsi: unit.deskripsi } : {}),
    });
  }

  const prioritas = (a: AdeganInventaris): number =>
    ((a.terlarang || []).length ? 0 : 1000) +
    a.labelBukti.length * 10 +
    (a.keadaanProduk ? 5 : 0) +
    (a.skorKualitas ?? 5) -
    (a.selesai - a.mulai) * 0.1;
  const urut = [...adegan].sort(
    (x, y) => prioritas(y) - prioritas(x) || x.mulai - y.mulai || x.id.localeCompare(y.id)
  );
  const diterima: AdeganInventaris[] = [];
  for (const calon of urut) {
    const bentrok = diterima.some(
      (lain) =>
        lain.footageId === calon.footageId &&
        Math.min(lain.selesai, calon.selesai) -
          Math.max(lain.mulai, calon.mulai) >
          0.12
    );
    if (!bentrok) diterima.push(calon);
  }
  return diterima.sort(
    (x, y) =>
      x.footageId.localeCompare(y.footageId) ||
      x.mulai - y.mulai ||
      x.id.localeCompare(y.id)
  );
}
