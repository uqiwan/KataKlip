/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Anti-ulang adegan dalam satu video (Gelombang 10).
 *
 * Koreksi arufi: satu video dari awal sampai akhir harus memakai adegan
 * berbeda-beda walau footage sumbernya hanya 1-2 file. Tidak boleh ada
 * jendela sumber tumpang tindih antar-slot (toleransi sangat kecil),
 * termasuk hasil cutaway/reroll/rescue/swap/re-pick/audit lokal/repair.
 * Yang dijaga bukan hanya jendela waktu: event unboxing panjang yang
 * diiris disjoint tetap terlihat adegan yang sama, jadi identitas
 * adegan (sceneKey) dan kemiripan frame (dhash) ikut dijaga.
 *
 * Modul murni: tanpa fs/ffmpeg/DOM/jaringan, deterministik. Dipakai
 * beam, mutasi pasca-beam, gerbang final sebelum simpan/render, repair
 * post-render, dan QC kekurangan adegan unik — server maupun lokal.
 *
 * Kill-switch: KATAKLIP_ANTI_ULANG=0 mengembalikan perilaku lama
 * (penalti saja); pembacaan env aman di browser (tanpa process).
 */

/** Overlap jendela sumber di atas ini (detik) = bentrok. */
export const TOLERANSI_OVERLAP_DETIK = 0.12;
/** Celah minimum antar-jendela sumber yang sama (detik). */
export const BUFFER_CELAH_DETIK = 0.42;
/** Jarak Hamming dhash <= ini = frame nyaris sama = bentrok. */
export const AMBANG_DHASH_BENTROK = 8;

export function antiUlangAktif(env?: Record<string, string | undefined>): boolean {
  const sumber =
    env ??
    (typeof process !== 'undefined' && process?.env ? process.env : undefined);
  return String(sumber?.KATAKLIP_ANTI_ULANG ?? '').trim() !== '0';
}

export interface JendelaSumber {
  /** Id video sumber (angka/string; duplikat file = kunciSumber sama). */
  videoId?: number | string | null;
  /**
   * Kunci identitas file sumber (hash isi/path kanonis). Dua videoId
   * berbeda dengan kunciSumber sama adalah file duplikat: jendelanya
   * tetap tidak boleh tumpang tindih.
   */
  kunciSumber?: string | null;
  /** Awal jendela di sumber (detik). */
  mulai: number;
  /** Durasi jendela sumber (detik). */
  durasi: number;
  unitId?: number | string | null;
  /** Identitas adegan/event; sama = adegan sama walau jendela disjoint. */
  sceneKey?: string | null;
  dhash?: string | null;
  /** Slot terkunci manual: tidak digeser/diganti gerbang final. */
  terkunci?: boolean;
  /** Grup hold contiguous: jendela bersebelahan tanpa overlap boleh. */
  holdGroupId?: string | null;
  /** Indeks slot pemilik jendela (untuk laporan pasangan). */
  slotIndeks?: number | null;
  /** Callback/loop eksplisit panduan untuk slot ini. */
  callbackEksplisit?: boolean;
}

export type SebabBentrok =
  | 'overlap_jendela'
  | 'celah_terlalu_rapat'
  | 'adegan_sama'
  | 'frame_mirip'
  | 'unit_sama';

export interface HasilBentrok {
  bentrok: boolean;
  sebab: SebabBentrok | null;
  overlapDetik: number;
  /** Celah antar-jendela (detik); negatif bila overlap. */
  celahDetik: number;
  jarakDhash: number | null;
  pesan: string;
}

function kunciEfektif(j: JendelaSumber): string | null {
  const k = String(j.kunciSumber ?? '').trim();
  // Hanya hash isi yang masuk akal yang membuktikan duplikat file.
  // Placeholder pendek (mis. sha_test pada metadata lama/fixture)
  // tidak boleh membuat semua video berbeda dianggap file yang sama.
  const hash = k.replace(/^sha256:/i, '');
  if (/^[a-f0-9]{32,}$/i.test(hash)) return `kunci:${hash.toLowerCase()}`;
  if (j.videoId != null && String(j.videoId).trim() !== '') {
    return `video:${String(j.videoId)}`;
  }
  return null;
}

export function akhirJendela(j: JendelaSumber): number {
  return Number(j.mulai || 0) + Math.max(0, Number(j.durasi || 0));
}

/** Overlap detik dua jendela; 0 bila sumber berbeda/disjoint. */
export function overlapDetik(a: JendelaSumber, b: JendelaSumber): number {
  const ka = kunciEfektif(a);
  const kb = kunciEfektif(b);
  if (!ka || ka !== kb) return 0;
  const ov =
    Math.min(akhirJendela(a), akhirJendela(b)) -
    Math.max(Number(a.mulai || 0), Number(b.mulai || 0));
  return Number(Math.max(0, ov).toFixed(3));
}

/** Celah detik antar-jendela sumber sama; Infinity bila sumber beda. */
export function celahDetik(a: JendelaSumber, b: JendelaSumber): number {
  const ka = kunciEfektif(a);
  const kb = kunciEfektif(b);
  if (!ka || ka !== kb) return Infinity;
  if (akhirJendela(a) <= Number(b.mulai || 0)) {
    return Number((Number(b.mulai || 0) - akhirJendela(a)).toFixed(3));
  }
  if (akhirJendela(b) <= Number(a.mulai || 0)) {
    return Number((Number(a.mulai || 0) - akhirJendela(b)).toFixed(3));
  }
  return Number((-overlapDetik(a, b)).toFixed(3));
}

export function jarakDhash(
  a?: string | null,
  b?: string | null
): number | null {
  if (!a || !b || a.length < 8 || b.length < 8 || a.length !== b.length) {
    return null;
  }
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    const na = parseInt(a[i], 16);
    const nb = parseInt(b[i], 16);
    if (Number.isNaN(na) || Number.isNaN(nb)) return null;
    let x = na ^ nb;
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

export interface OpsiBentrok {
  toleransiOverlapDetik?: number;
  bufferCelahDetik?: number;
  ambangDhash?: number;
  /** Callback/loop eksplisit dari panduan: bentrok diizinkan. */
  izinkanCallback?: boolean;
}

/**
 * Apakah dua jendela bentrok (adegan berulang)?
 * - overlap > 0,12 dtk pada sumber sama (termasuk file duplikat);
 * - celah < 0,42 dtk antar-jendela sumber sama (terlalu rapat = masih
 *   terlihat adegan yang sama), kecuali hold contiguous satu grup
 *   dengan overlap 0;
 * - sceneKey sama (event sama diiris disjoint tetap adegan sama),
 *   kecuali hold satu grup tanpa overlap;
 * - dhash Hamming <= 8 (frame nyaris identik).
 */
export function bentrok(
  a: JendelaSumber,
  b: JendelaSumber,
  opsi: OpsiBentrok = {}
): HasilBentrok {
  const toleransi = opsi.toleransiOverlapDetik ?? TOLERANSI_OVERLAP_DETIK;
  const buffer = opsi.bufferCelahDetik ?? BUFFER_CELAH_DETIK;
  const ambangDhash = opsi.ambangDhash ?? AMBANG_DHASH_BENTROK;
  const ov = overlapDetik(a, b);
  const celah = celahDetik(a, b);
  const hd = jarakDhash(a.dhash, b.dhash);
  const dasar = { overlapDetik: ov, celahDetik: celah, jarakDhash: hd };
  if (opsi.izinkanCallback || a.callbackEksplisit || b.callbackEksplisit) {
    return { ...dasar, bentrok: false, sebab: null, pesan: 'callback/loop eksplisit panduan diizinkan' };
  }
  const holdSama =
    Boolean(a.holdGroupId) && a.holdGroupId === b.holdGroupId && ov <= toleransi;
  if (ov > toleransi) {
    return {
      ...dasar,
      bentrok: true,
      sebab: 'overlap_jendela',
      pesan: `jendela sumber tumpang tindih ${ov.toFixed(2)} detik`,
    };
  }
  if (
    a.sceneKey &&
    b.sceneKey &&
    a.sceneKey === b.sceneKey &&
    !holdSama
  ) {
    return {
      ...dasar,
      bentrok: true,
      sebab: 'adegan_sama',
      pesan: 'adegan/event yang sama dipakai dua slot walau jendelanya tidak tumpang tindih',
    };
  }
  const sumberSama = kunciEfektif(a) != null && kunciEfektif(a) === kunciEfektif(b);
  // Dhash metadata event yang sama tidak boleh melarang irisan
  // disjoint berjarak cukup dari satu footage panjang; dhash tetap
  // menangkap frame sama pada file berbeda/duplikat atau jendela rapat.
  if (hd != null && hd <= ambangDhash && !holdSama && !(sumberSama && celah >= buffer)) {
    return {
      ...dasar,
      bentrok: true,
      sebab: 'frame_mirip',
      pesan: `frame nyaris sama (jarak dhash ${hd})`,
    };
  }
  if (
    Number.isFinite(celah) &&
    celah >= 0 &&
    celah < buffer &&
    !holdSama &&
    kunciEfektif(a) != null &&
    kunciEfektif(a) === kunciEfektif(b)
  ) {
    return {
      ...dasar,
      bentrok: true,
      sebab: 'celah_terlalu_rapat',
      pesan: `celah antar-jendela sumber hanya ${celah.toFixed(2)} detik (minimum ${buffer} detik)`,
    };
  }
  return { ...dasar, bentrok: false, sebab: null, pesan: 'jendela bebas' };
}

/** Bentrok kandidat terhadap daftar jendela terpakai (selain slot sendiri). */
export function bentrokDenganTerpakai(
  kandidat: JendelaSumber,
  terpakai: JendelaSumber[],
  opsi: OpsiBentrok = {}
): { hasil: HasilBentrok; lawan: JendelaSumber } | null {
  for (const lawan of terpakai) {
    if (
      kandidat.slotIndeks != null &&
      lawan.slotIndeks != null &&
      kandidat.slotIndeks === lawan.slotIndeks
    ) {
      continue;
    }
    const hasil = bentrok(kandidat, lawan, opsi);
    if (hasil.bentrok) return { hasil, lawan };
  }
  return null;
}

export interface PasanganBentrok {
  slotA: number;
  slotB: number;
  sebab: SebabBentrok;
  overlapDetik: number;
  pesan: string;
  terkunciA: boolean;
  terkunciB: boolean;
}

/** Audit semua pasangan jendela final. */
export function auditJendelaFinal(
  jendela: JendelaSumber[],
  opsi: OpsiBentrok = {}
): PasanganBentrok[] {
  const pasangan: PasanganBentrok[] = [];
  for (let i = 0; i < jendela.length; i++) {
    for (let j = i + 1; j < jendela.length; j++) {
      const hasil = bentrok(jendela[i], jendela[j], opsi);
      if (!hasil.bentrok || !hasil.sebab) continue;
      pasangan.push({
        slotA: jendela[i].slotIndeks ?? i,
        slotB: jendela[j].slotIndeks ?? j,
        sebab: hasil.sebab,
        overlapDetik: hasil.overlapDetik,
        pesan: hasil.pesan,
        terkunciA: Boolean(jendela[i].terkunci),
        terkunciB: Boolean(jendela[j].terkunci),
      });
    }
  }
  return pasangan;
}

/** Flag pakai ulang per slot, dihitung ulang dari jendela final. */
export function hitungFlagPakaiUlang(
  jendela: JendelaSumber[],
  opsi: OpsiBentrok = {}
): Array<{ slotIndeks: number; pakaiUlang: boolean; berulangDengan: number[] }> {
  const peta = new Map<number, Set<number>>();
  for (const p of auditJendelaFinal(jendela, opsi)) {
    if (!peta.has(p.slotA)) peta.set(p.slotA, new Set());
    if (!peta.has(p.slotB)) peta.set(p.slotB, new Set());
    peta.get(p.slotA)!.add(p.slotB);
    peta.get(p.slotB)!.add(p.slotA);
  }
  return jendela.map((j, i) => {
    const idx = j.slotIndeks ?? i;
    const lawan = [...(peta.get(idx) ?? [])].sort((x, y) => x - y);
    return { slotIndeks: idx, pakaiUlang: lawan.length > 0, berulangDengan: lawan };
  });
}

export interface RentangEventLayak {
  mulai: number;
  akhir: number;
  sceneKey?: string | null;
  dhash?: string | null;
}

/**
 * Cari awal jendela bebas di dalam rentang event yang layak saja
 * (bukan geser buta ke offset sembarang): jendela [mulai, mulai+durasi]
 * harus muat di rentang event dan tidak bentrok dengan jendela
 * terpakai. Kandidat awal dicoba dari awal event, sesudah tiap jendela
 * terpakai + buffer, dan sebelum tiap jendela terpakai - buffer -
 * durasi; yang terdekat ke `mulaiDiinginkan` menang.
 */
export function cariJendelaBebas(params: {
  videoId?: number | string | null;
  kunciSumber?: string | null;
  rentangEvent: RentangEventLayak;
  durasi: number;
  terpakai: JendelaSumber[];
  mulaiDiinginkan?: number | null;
  slotIndeks?: number | null;
  holdGroupId?: string | null;
  opsi?: OpsiBentrok;
}): { mulai: number; durasi: number } | null {
  const { rentangEvent, durasi, terpakai } = params;
  if (!(durasi > 0) || rentangEvent.akhir - rentangEvent.mulai < durasi - 1e-9) {
    return null;
  }
  const buffer = params.opsi?.bufferCelahDetik ?? BUFFER_CELAH_DETIK;
  const lo = rentangEvent.mulai;
  const hi = rentangEvent.akhir - durasi;
  const kandidatAwal = new Set<number>([lo, hi]);
  if (params.mulaiDiinginkan != null && Number.isFinite(params.mulaiDiinginkan)) {
    kandidatAwal.add(Math.max(lo, Math.min(hi, params.mulaiDiinginkan)));
  }
  const kunci = kunciEfektif({
    videoId: params.videoId,
    kunciSumber: params.kunciSumber,
    mulai: lo,
    durasi,
  });
  for (const t of terpakai) {
    if (kunciEfektif(t) !== kunci) continue;
    kandidatAwal.add(akhirJendela(t) + buffer);
    kandidatAwal.add(Number(t.mulai || 0) - buffer - durasi);
  }
  const target = params.mulaiDiinginkan ?? lo;
  const terurut = [...kandidatAwal]
    .filter((m) => m >= lo - 1e-9 && m <= hi + 1e-9)
    .map((m) => Number(Math.max(lo, Math.min(hi, m)).toFixed(3)))
    .sort((x, y) => Math.abs(x - target) - Math.abs(y - target));
  for (const mulai of terurut) {
    const jendela: JendelaSumber = {
      videoId: params.videoId,
      kunciSumber: params.kunciSumber,
      mulai,
      durasi,
      sceneKey: rentangEvent.sceneKey ?? null,
      dhash: rentangEvent.dhash ?? null,
      slotIndeks: params.slotIndeks ?? null,
      holdGroupId: params.holdGroupId ?? null,
    };
    if (!bentrokDenganTerpakai(jendela, terpakai, params.opsi)) {
      return { mulai, durasi };
    }
  }
  return null;
}

export interface KandidatPengganti<T = unknown> {
  jendela: JendelaSumber;
  /** Skor semantik kandidat (makin tinggi makin baik). */
  skor: number;
  data?: T;
}

/**
 * Pilih pengganti bebas terbaik secara semantik dari daftar kandidat:
 * kandidat bentrok dibuang selama ada yang bebas; null bila semua
 * bentrok (pemanggil wajib menflag kekurangan, bukan diam-diam ulang).
 */
export function pilihPenggantiBebas<T>(
  kandidat: Array<KandidatPengganti<T>>,
  terpakai: JendelaSumber[],
  opsi: OpsiBentrok = {}
): KandidatPengganti<T> | null {
  const bebas = kandidat.filter(
    (k) => !bentrokDenganTerpakai(k.jendela, terpakai, opsi)
  );
  if (!bebas.length) return null;
  return bebas.reduce((best, k) => (k.skor > best.skor ? k : best));
}

export type SebabKekuranganAdegan =
  | 'stok_habis'
  | 'pool_gate'
  | 'terkunci'
  | 'post_qc';

export interface KekuranganAdeganUnik {
  ada: boolean;
  pasangan: Array<{
    slotA: number;
    slotB: number;
    overlapDetik: number;
    sebab: SebabKekuranganAdegan;
    pesan: string;
  }>;
  saran: string | null;
}

export const SARAN_KEKURANGAN_ADEGAN_UNIK =
  'Tambahkan footage adegan lain (shot berbeda dari produk yang sama) agar tiap bagian video memakai adegan berbeda; atau longgarkan kunci slot yang berulang.';

/** Bentuk QC kekurangan adegan unik dari pasangan bentrok final. */
export function bentukKekuranganAdeganUnik(
  pasangan: PasanganBentrok[],
  sebabPerPasangan?: Map<string, SebabKekuranganAdegan>
): KekuranganAdeganUnik {
  if (!pasangan.length) return { ada: false, pasangan: [], saran: null };
  return {
    ada: true,
    pasangan: pasangan.map((p) => ({
      slotA: p.slotA,
      slotB: p.slotB,
      overlapDetik: p.overlapDetik,
      sebab:
        sebabPerPasangan?.get(`${p.slotA}:${p.slotB}`) ??
        (p.terkunciA || p.terkunciB ? 'terkunci' : 'stok_habis'),
      pesan: p.pesan,
    })),
    saran: SARAN_KEKURANGAN_ADEGAN_UNIK,
  };
}

/** Pesan satu baris bahasa kreator (gaya G9) untuk QC kekurangan. */
export function pesanKekuranganAdeganUnik(
  kekurangan: KekuranganAdeganUnik
): string | null {
  if (!kekurangan.ada || !kekurangan.pasangan.length) return null;
  const p = kekurangan.pasangan[0];
  const sebabTeks =
    p.sebab === 'terkunci'
      ? 'karena slot terkunci'
      : p.sebab === 'pool_gate'
        ? 'karena pilihan adegan lain tersaring gerbang kualitas'
        : p.sebab === 'post_qc'
          ? 'setelah perbaikan QC'
          : 'karena stok adegan berbeda habis';
  return `Bagian ${p.slotA + 1} dan ${p.slotB + 1} masih memakai adegan yang sama ${sebabTeks} — tambah footage adegan lain agar tiap bagian berbeda.`;
}

/**
 * Slot generik untuk gerbang final: cukup field jendela + kandidat
 * alternatif + kemampuan menerapkan pengganti/geseran oleh pemanggil.
 */
export interface SlotAntiUlang {
  indeks: number;
  jendela: JendelaSumber;
  terkunci?: boolean;
  /** Slot krusial (hook/reveal utama/detail/CTA) dipertahankan unik. */
  krusial?: boolean;
  /** Kandidat alternatif semantik untuk slot ini. */
  alternatif?: Array<KandidatPengganti<unknown>>;
  /** Rentang event layak slot ini untuk geser jendela (bukan buta). */
  rentangEvent?: RentangEventLayak | null;
  callbackEksplisit?: boolean;
  sebabKekurangan?: SebabKekuranganAdegan;
}

export interface HasilTegakkanAntiUlang {
  /** Jendela final per indeks slot sesudah penegakan. */
  jendelaFinal: Map<number, JendelaSumber>;
  /** Slot yang diganti kandidatnya (data kandidat terpilih). */
  diganti: Map<number, KandidatPengganti<unknown>>;
  /** Slot yang digeser jendelanya di dalam rentang event layak. */
  digeser: Map<number, { mulai: number; durasi: number }>;
  pasanganSisa: PasanganBentrok[];
  kekurangan: KekuranganAdeganUnik;
  flagPakaiUlang: ReturnType<typeof hitungFlagPakaiUlang>;
}

/**
 * Gerbang final anti-ulang (idempoten): audit jendela final, lalu
 * untuk tiap bentrok ganti slot tak-terkunci (yang tidak krusial lebih
 * dulu) dengan kandidat bebas terbaik semantik, atau geser jendelanya
 * di dalam rentang event layak. Slot terkunci tidak digeser dan
 * terflag. Mustahil -> kekurangan adegan unik terflag, bukan diam.
 * Menjalankannya dua kali pada hasil pertama tidak mengubah apa pun.
 */
export function tegakkanAntiUlang(
  slots: SlotAntiUlang[],
  opsi: OpsiBentrok & { aktif?: boolean } = {}
): HasilTegakkanAntiUlang {
  const jendelaFinal = new Map<number, JendelaSumber>();
  for (const s of slots) {
    jendelaFinal.set(s.indeks, { ...s.jendela, slotIndeks: s.indeks, terkunci: Boolean(s.terkunci ?? s.jendela.terkunci), callbackEksplisit: Boolean(s.callbackEksplisit ?? s.jendela.callbackEksplisit) });
  }
  const diganti = new Map<number, KandidatPengganti<unknown>>();
  const digeser = new Map<number, { mulai: number; durasi: number }>();
  const sebab = new Map<string, SebabKekuranganAdegan>();

  if (opsi.aktif !== false) {
    // Iterasi terbatas: tiap putaran menyelesaikan minimal satu bentrok
    // atau berhenti; idempoten karena hasil bersih tidak berubah lagi.
    for (let putaran = 0; putaran < slots.length * 2 + 2; putaran++) {
      const daftar = slots.map((s) => jendelaFinal.get(s.indeks)!);
      const pasangan = auditJendelaFinal(daftar, opsi);
      if (!pasangan.length) break;
      let maju = false;
      for (const p of pasangan) {
        const slotA = slots.find((s) => s.indeks === p.slotA)!;
        const slotB = slots.find((s) => s.indeks === p.slotB)!;
        // Korban: tak-terkunci; utamakan bukan krusial, lalu slot belakangan.
        const korban = [slotB, slotA]
          .filter((s) => !s.terkunci && !jendelaFinal.get(s.indeks)?.terkunci)
          .sort((x, y) => Number(Boolean(x.krusial)) - Number(Boolean(y.krusial)))[0];
        if (!korban) {
          sebab.set(`${p.slotA}:${p.slotB}`, 'terkunci');
          continue;
        }
        const terpakaiLain = slots
          .filter((s) => s.indeks !== korban.indeks)
          .map((s) => jendelaFinal.get(s.indeks)!);
        const pengganti = korban.alternatif?.length
          ? pilihPenggantiBebas(
              korban.alternatif.map((a) => ({
                ...a,
                jendela: { ...a.jendela, slotIndeks: korban.indeks },
              })),
              terpakaiLain,
              opsi
            )
          : null;
        if (pengganti) {
          jendelaFinal.set(korban.indeks, {
            ...pengganti.jendela,
            slotIndeks: korban.indeks,
          });
          diganti.set(korban.indeks, pengganti);
          maju = true;
          break;
        }
        if (korban.rentangEvent) {
          const kini = jendelaFinal.get(korban.indeks)!;
          const bebas = cariJendelaBebas({
            videoId: kini.videoId,
            kunciSumber: kini.kunciSumber,
            rentangEvent: korban.rentangEvent,
            durasi: kini.durasi,
            terpakai: terpakaiLain,
            mulaiDiinginkan: kini.mulai,
            slotIndeks: korban.indeks,
            holdGroupId: kini.holdGroupId,
            opsi,
          });
          if (bebas && Math.abs(bebas.mulai - kini.mulai) > 1e-9) {
            jendelaFinal.set(korban.indeks, { ...kini, mulai: bebas.mulai, durasi: bebas.durasi });
            digeser.set(korban.indeks, bebas);
            maju = true;
            break;
          }
        }
        sebab.set(
          `${p.slotA}:${p.slotB}`,
          korban.sebabKekurangan ?? slotA.sebabKekurangan ?? slotB.sebabKekurangan ?? (korban.alternatif?.length ? 'pool_gate' : 'stok_habis')
        );
      }
      if (!maju) break;
    }
  }

  const daftarFinal = slots.map((s) => jendelaFinal.get(s.indeks)!);
  const pasanganSisa = auditJendelaFinal(daftarFinal, opsi);
  return {
    jendelaFinal,
    diganti,
    digeser,
    pasanganSisa,
    kekurangan: bentukKekuranganAdeganUnik(pasanganSisa, sebab),
    flagPakaiUlang: hitungFlagPakaiUlang(daftarFinal, opsi),
  };
}
