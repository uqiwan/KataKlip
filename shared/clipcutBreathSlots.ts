/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pemecah slot visual per jeda napas & informasi baru (Gelombang 5, irisan B).
 *
 * Modul murni: tanpa fs/ffmpeg/DOM, deterministik, dipakai server
 * (server/clipcut/narration.ts) dan planner lokal
 * (src/utils/clipcutLocalPlanner.ts) agar kedua jalur memotong di titik
 * yang sama.
 *
 * Prinsip editor yang ditegakkan:
 * - Satu shot tidak menyeberangi jeda napas akustik (>= ambangJeda) di
 *   interiornya: cut diletakkan di titik aman di dalam jeda.
 * - Satu klausa yang membawa dua informasi (objek/atribut/angka/intent
 *   baru sesudah koma/kata hubung/batas kalimat) menjadi dua sub-slot,
 *   supaya visual bisa mengikuti informasi yang sedang diucapkan.
 * - Shot monoton > maxHold tanpa jeda/informasi baru dipecah cutaway di
 *   gap kata/jeda mikro terdekat titik tengah, kecuali hold eksplisit.
 * - Pecahan yang terlalu pendek (< minChild) atau teks yang menggantung
 *   (berakhir kata hubung/preposisi) tidak dipotong; jeda yang tetap
 *   menyeberangi slot ditandai `breath_crossed` untuk QC.
 *
 * Kill-switch dibaca pemanggil, bukan modul ini: server memakai env
 * KATAKLIP_BREATH_CUTS=0, lokal memakai opts.enabled (default true).
 */

export type AlasanPotongNapas =
  | 'jeda_napas'
  | 'informasi_baru'
  | 'cutaway_panjang'
  | 'awal';

export interface JedaAkustik {
  start: number;
  end: number;
}

export interface KataTimingNapas {
  kata?: string;
  word?: string;
  text?: string;
  mulai?: number;
  akhir?: number;
  start?: number;
  end?: number;
}

export interface OpsiPecahSlotNapas {
  /** Ambang jeda napas akustik (detik). Default 0.22 (cfg.jeda_klausa_min). */
  ambangJeda?: number;
  ambang_jeda?: number;
  /** Durasi minimum tiap pecahan hasil potong (detik). Default 0.9. */
  minChild?: number;
  min_child?: number;
  /** Batas shot monoton sebelum cutaway (detik). Default 4.0. */
  maxHold?: number;
  max_hold?: number;
  /**
   * Timing kata opsional (seluruh rentang). Bila kosong, timing per-unit
   * (unit.kata / unit.kataTimings / unit.wordTimings) dipakai; bila itu pun
   * tidak ada, timing diestimasi proporsional karakter di dalam unit.
   */
  kataTimings?: KataTimingNapas[];
  kata_timings?: KataTimingNapas[];
  wordTimings?: KataTimingNapas[];
  /** Default true. false = unit dikembalikan apa adanya (perilaku lama). */
  enabled?: boolean;
  aktif?: boolean;
}

export interface MetadataSlotNapas {
  parent_indeks: number;
  sub_indeks: number;
  /** Durasi jeda napas tepat sebelum slot ini mulai (detik, 0 bila tidak ada). */
  breath_before_sec: number;
  alasan_potong: AlasanPotongNapas;
  /** true bila slot ini tetap menyeberangi jeda napas >= ambang (tidak aman dipotong). */
  breath_crossed: boolean;
}

export type SlotHasilPecahNapas<T extends Record<string, any>> = T &
  MetadataSlotNapas & { mulai: number; akhir: number; teks: string };

const AMBANG_JEDA_DEFAULT = 0.22;
const MIN_CHILD_DEFAULT = 0.9;
const MAX_HOLD_DEFAULT = 4.0;

/**
 * Kata yang membuat teks sebelum jeda menggantung: memotong sesudah kata
 * ini memisahkan frasa dari pelengkapnya. "ini" sengaja TIDAK masuk:
 * "...celana ini" adalah akhir frasa yang utuh dan aman dipotong.
 */
const KATA_GANTUNG = new Set([
  'yang', 'dan', 'atau', 'untuk', 'dengan', 'karena', 'tapi', 'tetapi',
  'namun', 'di', 'ke', 'dari', 'pada', 'dalam', 'buat', 'sama', 'seperti',
  'oleh', 'tentang', 'agar', 'supaya', 'kalau', 'jika', 'bila', 'saat',
  'ketika', 'sebab', 'padahal', 'sedangkan', 'serta', 'lalu', 'kemudian',
  'sehingga', 'jadi', 'sebagai', 'secara', 'selama', 'sebelum', 'sesudah',
  'setelah', 'tanpa', 'sangat', 'lebih', 'paling', 'terlalu', 'agak',
  'tidak', 'nggak', 'gak', 'ga', 'tak', 'bukan', 'jangan', 'belum',
  'sudah', 'udah', 'telah', 'akan', 'bakal', 'mau', 'bisa', 'dapat',
  'harus', 'wajib', 'perlu', 'masih', 'hanya', 'cuma', 'bahkan', 'para',
  'sang', 'si', 'setiap', 'tiap', 'semua', 'bikin', 'membuat', 'punya',
  'ada', 'lagi', 'juga', 'plus', 'apalagi',
]);

/** Kata hubung informatif: sisi sesudahnya berpotensi membawa informasi baru. */
const KATA_HUBUNG_INFORMATIF = new Set([
  'dan', 'tapi', 'tetapi', 'namun', 'karena', 'jadi', 'sehingga', 'plus',
  'juga', 'apalagi', 'lalu', 'kemudian', 'sedangkan', 'padahal', 'makanya',
  'akhirnya', 'hasilnya', 'buktinya', 'solusinya', 'kuncinya',
]);

/** Kata fungsi yang tidak dihitung sebagai informasi visual baru. */
const KATA_FUNGSI = new Set([
  'yang', 'dan', 'atau', 'untuk', 'dengan', 'karena', 'tapi', 'tetapi',
  'namun', 'di', 'ke', 'dari', 'pada', 'dalam', 'ini', 'itu', 'nya',
  'aku', 'kamu', 'dia', 'kita', 'kami', 'mereka', 'saya', 'anda',
  'ada', 'adalah', 'jadi', 'juga', 'plus', 'apalagi', 'lalu', 'kemudian',
  'sehingga', 'sedangkan', 'padahal', 'makanya', 'banget', 'sangat',
  'lebih', 'paling', 'terlalu', 'agak', 'tidak', 'nggak', 'gak', 'ga',
  'tak', 'bukan', 'jangan', 'belum', 'sudah', 'udah', 'telah', 'akan',
  'bakal', 'mau', 'bisa', 'dapat', 'harus', 'wajib', 'perlu', 'masih',
  'hanya', 'cuma', 'bahkan', 'para', 'sang', 'si', 'setiap', 'tiap',
  'semua', 'sebagai', 'secara', 'selama', 'sebelum', 'sesudah', 'setelah',
  'tanpa', 'buat', 'sama', 'seperti', 'oleh', 'tentang', 'agar', 'supaya',
  'kalau', 'jika', 'bila', 'saat', 'ketika', 'sebab', 'lagi', 'aja',
  'saja', 'kok', 'sih', 'dong', 'deh', 'nih', 'tuh', 'ya', 'kan',
  'udah', 'nggak', 'enggak', 'biar', 'biarpun', 'meski', 'walaupun',
  'satu', 'dua', 'tiga', 'pertama', 'kedua', 'ketiga',
]);

/**
 * Leksikon atribut/objek/intent yang bila muncul pertama kali di sisi
 * kanan, sisi itu dianggap membawa informasi visual baru walau hanya
 * satu token baru.
 */
const LEKSIKON_INFORMASI = new Set([
  // atribut & bagian produk
  'warna', 'ukuran', 'size', 'bahan', 'tekstur', 'serat', 'jahitan',
  'karet', 'pinggang', 'kerah', 'kancing', 'resleting', 'saku', 'lengan',
  'tali', 'sol', 'label', 'logo', 'kemasan', 'botol', 'tutup', 'pipet',
  'merek', 'brand', 'nametag', 'motif', 'permukaan', 'finishing', 'kain',
  'katun', 'kulit', 'rambut', 'wajah', 'badan', 'kaki', 'tangan',
  // sifat yang bisa ditunjukkan visual
  'adem', 'halus', 'lembut', 'elastis', 'melar', 'ringan', 'awet',
  'tahan', 'anti', 'waterproof', 'glowing', 'cerah', 'bersih', 'rapi',
  'nyaman', 'sesak', 'longgar', 'ketat', 'tebal', 'tipis', 'kuat',
  'lembab', 'kering', 'kusam', 'berminyak', 'sensitif', 'wangi',
  // angka/penawaran & intent CTA
  'harga', 'diskon', 'promo', 'stok', 'gratis', 'ongkir', 'garansi',
  'checkout', 'keranjang', 'beli', 'order', 'klik', 'cek', 'buruan',
  'sekarang', 'terbatas', 'murah', 'hemat',
  // aksi demo
  'tarik', 'coba', 'pakai', 'oles', 'buka', 'unboxing', 'lihat',
  'tunjuk', 'semprot', 'usap', 'gosok', 'cuci', 'jemur', 'lipat',
]);

function bulat3(n: number): number {
  return Number(n.toFixed(3));
}

function normalisasiKata(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/** Stem sederhana: buang sufiks posesif -nya/-lah/-kah agar "jahitannya" ~ "jahitan". */
function stemKata(raw: string): string {
  const w = normalisasiKata(raw);
  if (w.length > 5 && w.endsWith('nya')) return w.slice(0, -3);
  if (w.length > 5 && (w.endsWith('lah') || w.endsWith('kah'))) return w.slice(0, -3);
  return w;
}

function kataMenggantung(kataTerakhir: string): boolean {
  const trimmed = String(kataTerakhir || '').trim();
  if (!trimmed) return false;
  // Tanda akhir kalimat/koma eksplisit berarti frasa memang berhenti di situ.
  if (/[.!?,;:—]$/.test(trimmed)) return false;
  return KATA_GANTUNG.has(normalisasiKata(trimmed));
}

function tokenKonten(kata: string[]): Set<string> {
  const out = new Set<string>();
  for (const k of kata) {
    const stem = stemKata(k);
    if (!stem || stem.length < 3) continue;
    if (KATA_FUNGSI.has(stem) || KATA_FUNGSI.has(normalisasiKata(k))) continue;
    out.add(stem);
  }
  return out;
}

function adaAngka(kata: string[]): boolean {
  return kata.some((k) => /\d/.test(k));
}

/**
 * Apakah sisi kanan membawa informasi baru dibanding sisi kiri?
 * Heuristik leksikon sederhana: token konten baru, angka baru, atau
 * atribut/intent yang baru muncul.
 */
function membawaInformasiBaru(kiri: string[], kanan: string[]): boolean {
  const kontenKiri = tokenKonten(kiri);
  const kontenKanan = tokenKonten(kanan);
  const baru = [...kontenKanan].filter((t) => !kontenKiri.has(t));
  if (adaAngka(kanan) && !adaAngka(kiri)) return true;
  if (baru.some((t) => LEKSIKON_INFORMASI.has(t))) return true;
  // Dua token konten baru = objek/atribut baru, bukan sekadar penguat.
  return baru.length >= 2;
}

/**
 * Apakah ada jeda napas akustik >= ambang tepat di batas waktu `t`?
 * Dipakai guard anti-merge: batas slot boleh meleset sedikit dari jeda
 * hasil deteksi, jadi jeda yang menyentuh jendela ±0.15 dtk dari `t`
 * dihitung sebagai jeda di batas.
 */
export function adaJedaNapasDiBatas(
  silences: JedaAkustik[] | null | undefined,
  t: number,
  ambang = AMBANG_JEDA_DEFAULT
): boolean {
  if (!Array.isArray(silences) || !Number.isFinite(t)) return false;
  const amb = Number.isFinite(ambang) && ambang > 0 ? ambang : AMBANG_JEDA_DEFAULT;
  return silences.some(
    (s) =>
      s &&
      Number.isFinite(s.start) &&
      Number.isFinite(s.end) &&
      s.end - s.start >= amb &&
      t >= s.start - 0.15 &&
      t <= s.end + 0.15
  );
}

/** Durasi jeda napas >= ambang yang menyentuh batas `t` (0 bila tidak ada). */
function durasiJedaDiBatas(
  silences: JedaAkustik[],
  t: number,
  ambang: number
): number {
  let best = 0;
  for (const s of silences) {
    if (s.end - s.start < ambang) continue;
    if (t >= s.start - 0.15 && t <= s.end + 0.15) {
      best = Math.max(best, s.end - s.start);
    }
  }
  return bulat3(best);
}

/** Titik potong aman di dalam jeda: tengah jeda, dibatasi start+0.02..end-0.03. */
function titikAmanJeda(s: JedaAkustik): number {
  const lo = s.start + 0.02;
  const hi = s.end - 0.03;
  const mid = (s.start + s.end) / 2;
  if (hi <= lo) return bulat3(mid);
  return bulat3(Math.min(hi, Math.max(lo, mid)));
}

interface SegmenKerja {
  mulai: number;
  akhir: number;
  /** Indeks kata [awalKata, akhirKata) di dalam unit induk. */
  awalKata: number;
  akhirKata: number;
  alasan: AlasanPotongNapas;
  breathBefore: number;
}

interface KonteksUnit {
  mulai: number;
  akhir: number;
  teks: string;
  kata: string[];
  /** Rentang waktu tiap kata (nyata bila timing selaras, else estimasi). */
  rentangKata: Array<{ mulai: number; akhir: number }>;
  timingNyata: boolean;
  holdEksplisit: boolean;
}

function ambilTimingUnit(
  unit: Record<string, any>,
  kata: string[],
  mulai: number,
  akhir: number,
  timingGlobal: KataTimingNapas[] | undefined
): { rentang: Array<{ mulai: number; akhir: number }>; nyata: boolean } {
  const kandidat: KataTimingNapas[][] = [];
  for (const sumber of [unit.kata, unit.kataTimings, unit.kata_timings, unit.wordTimings]) {
    if (Array.isArray(sumber) && sumber.length) kandidat.push(sumber);
  }
  if (Array.isArray(timingGlobal) && timingGlobal.length) {
    kandidat.push(
      timingGlobal.filter((w) => {
        const a = Number(w.mulai ?? w.start);
        const b = Number(w.akhir ?? w.end);
        return Number.isFinite(a) && Number.isFinite(b) && b > mulai - 0.05 && a < akhir + 0.05;
      })
    );
    kandidat.push(timingGlobal);
  }
  for (const daftar of kandidat) {
    if (daftar.length !== kata.length || kata.length === 0) continue;
    const rentang = daftar.map((w) => ({
      mulai: Number(w.mulai ?? w.start),
      akhir: Number(w.akhir ?? w.end),
    }));
    if (rentang.every((r) => Number.isFinite(r.mulai) && Number.isFinite(r.akhir) && r.akhir >= r.mulai)) {
      return { rentang, nyata: true };
    }
  }
  // Estimasi proporsional karakter (termasuk spasi pemisah).
  const bobot = kata.map((k) => Math.max(1, k.length + 1));
  const total = bobot.reduce((a, b) => a + b, 0) || 1;
  const dur = Math.max(0, akhir - mulai);
  let acc = 0;
  const rentang = kata.map((_, i) => {
    const a = mulai + (acc / total) * dur;
    acc += bobot[i];
    const b = mulai + (acc / total) * dur;
    return { mulai: a, akhir: b };
  });
  return { rentang, nyata: false };
}

/** Waktu batas antar-kata pada indeks potong `idx` (sebelum kata idx). */
function waktuBatasKata(ctx: KonteksUnit, idx: number): number {
  const prev = ctx.rentangKata[idx - 1];
  const next = ctx.rentangKata[idx];
  if (!prev || !next) return ctx.mulai;
  if (ctx.timingNyata) return (prev.akhir + next.mulai) / 2;
  return prev.akhir;
}

/** Gap antar-kata pada indeks potong `idx` (0 bila timing estimasi). */
function gapKata(ctx: KonteksUnit, idx: number): number {
  if (!ctx.timingNyata) return 0;
  const prev = ctx.rentangKata[idx - 1];
  const next = ctx.rentangKata[idx];
  if (!prev || !next) return 0;
  return Math.max(0, next.mulai - prev.akhir);
}

interface KandidatPotong {
  waktu: number;
  idxKata: number;
  alasan: Exclude<AlasanPotongNapas, 'awal'>;
  breathBefore: number;
}

function cariPotongJeda(
  ctx: KonteksUnit,
  seg: SegmenKerja,
  silences: JedaAkustik[],
  ambang: number,
  minChild: number
): KandidatPotong | null {
  const jedaInterior = silences
    .filter((s) => s.end - s.start >= ambang)
    .filter((s) => {
      const t = titikAmanJeda(s);
      return t > seg.mulai && t < seg.akhir;
    })
    .sort((a, b) => a.start - b.start);

  for (const s of jedaInterior) {
    const t = titikAmanJeda(s);
    if (t - seg.mulai < minChild || seg.akhir - t < minChild) continue;
    // Indeks kata: batas kata terdekat titik tengah jeda.
    let idx = seg.awalKata;
    if (ctx.kata.length > 0) {
      const mid = (s.start + s.end) / 2;
      let bestDist = Infinity;
      idx = -1;
      for (let i = seg.awalKata + 1; i < seg.akhirKata; i++) {
        const batas = waktuBatasKata(ctx, i);
        // Kata sebelum jeda harus sudah selesai sebelum jeda berakhir,
        // kata sesudahnya tidak mulai jauh sebelum jeda mulai.
        if (ctx.timingNyata) {
          const prev = ctx.rentangKata[i - 1];
          const next = ctx.rentangKata[i];
          if (prev.akhir > s.end + 0.05 || next.mulai < s.start - 0.05) continue;
        }
        const dist = Math.abs(batas - mid);
        if (dist < bestDist) {
          bestDist = dist;
          idx = i;
        }
      }
      if (idx < 0) continue;
      if (kataMenggantung(ctx.kata[idx - 1])) continue;
    }
    return { waktu: t, idxKata: idx, alasan: 'jeda_napas', breathBefore: bulat3(s.end - s.start) };
  }
  return null;
}

function cariPotongInformasi(
  ctx: KonteksUnit,
  seg: SegmenKerja,
  silences: JedaAkustik[],
  minChild: number
): KandidatPotong | null {
  if (seg.akhirKata - seg.awalKata < 4) return null;
  const tengah = (seg.mulai + seg.akhir) / 2;

  interface Calon {
    idx: number;
    tingkat: number; // 3 batas kalimat, 2 koma+hubung, 1 koma/hubung
    waktu: number;
  }
  const calon: Calon[] = [];

  for (let i = seg.awalKata + 1; i < seg.akhirKata; i++) {
    const kiriKata = ctx.kata.slice(seg.awalKata, i);
    const kananKata = ctx.kata.slice(i, seg.akhirKata);
    if (kiriKata.length < 2 || kananKata.length < 2) continue;
    const kataSebelum = ctx.kata[i - 1];
    const kataSesudah = normalisasiKata(ctx.kata[i]);
    const batasKalimat = /[.!?]["']?$/.test(kataSebelum.trim());
    const koma = /[,;:—]["']?$/.test(kataSebelum.trim());
    const hubung = KATA_HUBUNG_INFORMATIF.has(kataSesudah);
    if (!batasKalimat && !koma && !hubung) continue;
    if (!batasKalimat && kataMenggantung(kataSebelum)) continue;
    // Klausa pendek (< ~2.6 dtk) tetap satu shot walau memuat dua sifat:
    // memotongnya menghasilkan sub-slot gugup yang tidak sempat dibaca
    // visual. Batas kalimat dikecualikan karena kalimat baru memang
    // informasi baru; jeda napas akustik juga tetap memotong (jalur jeda).
    if (!batasKalimat && seg.akhir - seg.mulai < 2 * minChild + 0.8) continue;
    // Sisi kanan (tanpa kata hubung pembuka) harus membawa informasi baru.
    const kananInti = hubung ? kananKata.slice(1) : kananKata;
    if (kananInti.length < 1) continue;
    if (!membawaInformasiBaru(kiriKata, kananInti)) continue;

    let waktu = waktuBatasKata(ctx, i);
    // Geser cut ke silence/gap kata terdekat bila ada di sekitar batas.
    let breath = gapKata(ctx, i);
    let bestSil: JedaAkustik | null = null;
    let bestDist = 0.35;
    for (const s of silences) {
      if (s.end - s.start < 0.05) continue;
      const mid = (s.start + s.end) / 2;
      const dist = Math.abs(mid - waktu);
      if (dist < bestDist) {
        bestDist = dist;
        bestSil = s;
      }
    }
    if (bestSil) {
      const tSil = titikAmanJeda(bestSil);
      if (tSil - seg.mulai >= minChild && seg.akhir - tSil >= minChild) {
        waktu = tSil;
        breath = Math.max(breath, bestSil.end - bestSil.start);
      }
    }
    waktu = bulat3(waktu);
    if (waktu - seg.mulai < minChild || seg.akhir - waktu < minChild) continue;
    calon.push({
      idx: i,
      tingkat: batasKalimat ? 3 : koma && hubung ? 2 : 1,
      waktu,
    });
    // breath disimpan lewat peta samping agar Calon tetap ramping
    (calon[calon.length - 1] as any).breath = bulat3(breath);
  }

  if (!calon.length) return null;
  calon.sort((a, b) => {
    if (b.tingkat !== a.tingkat) return b.tingkat - a.tingkat;
    return Math.abs(a.waktu - tengah) - Math.abs(b.waktu - tengah);
  });
  const pilih = calon[0];
  return {
    waktu: pilih.waktu,
    idxKata: pilih.idx,
    alasan: 'informasi_baru',
    breathBefore: Number((pilih as any).breath || 0),
  };
}

function cariPotongCutaway(
  ctx: KonteksUnit,
  seg: SegmenKerja,
  silences: JedaAkustik[],
  minChild: number
): KandidatPotong | null {
  const tengah = (seg.mulai + seg.akhir) / 2;
  let best: KandidatPotong | null = null;
  let bestScore = Infinity;

  // Kandidat jeda mikro (di bawah ambang napas pun boleh untuk cutaway).
  for (const s of silences) {
    if (s.end - s.start < 0.05) continue;
    const t = titikAmanJeda(s);
    if (t - seg.mulai < minChild || seg.akhir - t < minChild) continue;
    // Indeks kata terdekat titik potong.
    let idx = seg.awalKata;
    if (ctx.kata.length > 0) {
      let bestDist = Infinity;
      idx = -1;
      for (let i = seg.awalKata + 1; i < seg.akhirKata; i++) {
        const dist = Math.abs(waktuBatasKata(ctx, i) - t);
        if (dist < bestDist) {
          bestDist = dist;
          idx = i;
        }
      }
      if (idx < 0) continue;
      if (kataMenggantung(ctx.kata[idx - 1])) continue;
    }
    const score = Math.abs(t - tengah) - Math.min(0.15, (s.end - s.start) * 0.5);
    if (score < bestScore) {
      bestScore = score;
      best = { waktu: t, idxKata: idx, alasan: 'cutaway_panjang', breathBefore: bulat3(s.end - s.start) };
    }
  }

  // Kandidat gap antar-kata.
  for (let i = seg.awalKata + 1; i < seg.akhirKata; i++) {
    if (kataMenggantung(ctx.kata[i - 1])) continue;
    const waktu = bulat3(waktuBatasKata(ctx, i));
    if (waktu - seg.mulai < minChild || seg.akhir - waktu < minChild) continue;
    const score = Math.abs(waktu - tengah) - Math.min(0.12, gapKata(ctx, i) * 0.5);
    if (score < bestScore) {
      bestScore = score;
      best = { waktu, idxKata: i, alasan: 'cutaway_panjang', breathBefore: bulat3(gapKata(ctx, i)) };
    }
  }

  if (best) return best;
  // Tanpa kata/gap yang aman: potong tepat di tengah bila kedua sisi cukup.
  if (tengah - seg.mulai >= minChild && seg.akhir - tengah >= minChild) {
    const idx =
      ctx.kata.length > 0
        ? Math.max(seg.awalKata + 1, Math.min(seg.akhirKata - 1, Math.round((seg.awalKata + seg.akhirKata) / 2)))
        : seg.awalKata;
    if (ctx.kata.length === 0 || (idx > seg.awalKata && idx < seg.akhirKata)) {
      return { waktu: bulat3(tengah), idxKata: idx, alasan: 'cutaway_panjang', breathBefore: 0 };
    }
  }
  return null;
}

function pecahSegmen(
  ctx: KonteksUnit,
  seg: SegmenKerja,
  silences: JedaAkustik[],
  ambang: number,
  minChild: number,
  maxHold: number,
  kedalaman: number
): SegmenKerja[] {
  if (kedalaman > 12 || seg.akhir - seg.mulai < 2 * minChild) return [seg];

  const potong =
    cariPotongJeda(ctx, seg, silences, ambang, minChild) ||
    cariPotongInformasi(ctx, seg, silences, minChild) ||
    (seg.akhir - seg.mulai > maxHold && !ctx.holdEksplisit
      ? cariPotongCutaway(ctx, seg, silences, minChild)
      : null);

  if (!potong) return [seg];
  if (potong.waktu <= seg.mulai || potong.waktu >= seg.akhir) return [seg];
  if (ctx.kata.length > 0 && (potong.idxKata <= seg.awalKata || potong.idxKata >= seg.akhirKata)) {
    return [seg];
  }

  const kiri: SegmenKerja = {
    mulai: seg.mulai,
    akhir: potong.waktu,
    awalKata: seg.awalKata,
    akhirKata: potong.idxKata,
    alasan: seg.alasan,
    breathBefore: seg.breathBefore,
  };
  const kanan: SegmenKerja = {
    mulai: potong.waktu,
    akhir: seg.akhir,
    awalKata: potong.idxKata,
    akhirKata: seg.akhirKata,
    alasan: potong.alasan,
    breathBefore: potong.breathBefore,
  };
  return [
    ...pecahSegmen(ctx, kiri, silences, ambang, minChild, maxHold, kedalaman + 1),
    ...pecahSegmen(ctx, kanan, silences, ambang, minChild, maxHold, kedalaman + 1),
  ];
}

/**
 * Pecah unit slot/klausa pra-merge menjadi sub-slot per jeda napas dan
 * informasi baru. Metadata unit diteruskan ke tiap pecahan; total durasi
 * dan urutan monotonic terjaga (tanpa celah/overlap): pecahan pertama
 * mulai tepat di unit.mulai, pecahan terakhir berakhir tepat di
 * unit.akhir, dan batas antar-pecahan dipakai bersama.
 */
export function pecahSlotPerJedaDanInformasi<T extends Record<string, any>>(
  units: T[],
  silences: JedaAkustik[] | null | undefined,
  opts: OpsiPecahSlotNapas = {}
): Array<SlotHasilPecahNapas<T>> {
  const enabled = opts.enabled ?? opts.aktif ?? true;
  if (!enabled) return (units || []).map((u) => ({ ...u })) as Array<SlotHasilPecahNapas<T>>;
  if (!Array.isArray(units) || units.length === 0) return [];

  const ambangRaw = opts.ambangJeda ?? opts.ambang_jeda ?? AMBANG_JEDA_DEFAULT;
  const ambang = Number.isFinite(ambangRaw) && ambangRaw > 0 ? ambangRaw : AMBANG_JEDA_DEFAULT;
  const minChildRaw = opts.minChild ?? opts.min_child ?? MIN_CHILD_DEFAULT;
  const minChild = Number.isFinite(minChildRaw) && minChildRaw > 0 ? minChildRaw : MIN_CHILD_DEFAULT;
  const maxHoldRaw = opts.maxHold ?? opts.max_hold ?? MAX_HOLD_DEFAULT;
  const maxHold = Number.isFinite(maxHoldRaw) && maxHoldRaw > 0 ? maxHoldRaw : MAX_HOLD_DEFAULT;
  const timingGlobal = opts.kataTimings ?? opts.kata_timings ?? opts.wordTimings;

  const jedaBersih = (Array.isArray(silences) ? silences : [])
    .filter((s) => s && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .map((s) => ({ start: Number(s.start), end: Number(s.end) }))
    .sort((a, b) => a.start - b.start);

  const hasil: Array<SlotHasilPecahNapas<T>> = [];

  units.forEach((unit, parentIndeks) => {
    const mulai = Number(unit.mulai ?? unit.start ?? 0);
    const akhir = Number(unit.akhir ?? unit.end ?? mulai);
    const teks = String(unit.teks ?? unit.teks_asli ?? unit.text ?? '');
    const kata = teks.split(/\s+/).filter(Boolean);
    const { rentang, nyata } = ambilTimingUnit(unit, kata, mulai, akhir, timingGlobal);
    const ctx: KonteksUnit = {
      mulai,
      akhir,
      teks,
      kata,
      rentangKata: rentang,
      timingNyata: nyata,
      holdEksplisit: Boolean(
        unit.hold_eksplisit ?? unit.holdEksplisit ?? unit.explicit_hold ?? unit.hold ?? false
      ),
    };

    const segmenAwal: SegmenKerja = {
      mulai,
      akhir,
      awalKata: 0,
      akhirKata: kata.length,
      alasan: 'awal',
      breathBefore: durasiJedaDiBatas(jedaBersih, mulai, ambang),
    };
    const segmen =
      akhir > mulai
        ? pecahSegmen(ctx, segmenAwal, jedaBersih, ambang, minChild, maxHold, 0)
        : [segmenAwal];

    segmen.forEach((seg, subIndeks) => {
      const teksSub =
        segmen.length === 1 ? teks : kata.slice(seg.awalKata, seg.akhirKata).join(' ');
      const breathCrossed = jedaBersih.some((s) => {
        if (s.end - s.start < ambang) return false;
        const mid = (s.start + s.end) / 2;
        if (mid <= seg.mulai + 0.08 || mid >= seg.akhir - 0.08) return false;
        // Jeda yang memuat batas slot berarti cut sudah di dalam jeda itu.
        if (seg.mulai > s.start && seg.mulai < s.end) return false;
        if (seg.akhir > s.start && seg.akhir < s.end) return false;
        return true;
      });

      const anak: Record<string, any> = {
        ...unit,
        mulai: seg.mulai,
        akhir: seg.akhir,
        teks: teksSub,
        parent_indeks: parentIndeks,
        sub_indeks: subIndeks,
        breath_before_sec: bulat3(seg.breathBefore || 0),
        alasan_potong: seg.alasan,
        breath_crossed: breathCrossed,
      };
      if ('start' in unit) anak.start = seg.mulai;
      if ('end' in unit) anak.end = seg.akhir;
      if ('text' in unit) anak.text = teksSub;
      if ('teks_asli' in unit) anak.teks_asli = teksSub;
      if ('teks_terjemahan' in unit) anak.teks_terjemahan = teksSub;
      // Iris timing kata induk bila selaras dengan kata unit.
      for (const field of ['kata', 'kataTimings', 'kata_timings', 'wordTimings'] as const) {
        const daftar = unit[field];
        if (Array.isArray(daftar) && daftar.length === kata.length && kata.length > 0) {
          anak[field] = daftar.slice(seg.awalKata, seg.akhirKata);
        }
      }
      hasil.push(anak as SlotHasilPecahNapas<T>);
    });
  });

  return hasil;
}
