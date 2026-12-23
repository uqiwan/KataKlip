/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Gelombang 7 — "human edit": maksud klausa, kontrak bukti visual,
 * jangkar kata penunjuk, dan antisipasi J/L-cut.
 *
 * Modul murni deterministik: tanpa fs/ffmpeg/DOM/jaringan, dipakai server
 * dan planner lokal agar keduanya menilai klausa dengan cara yang sama.
 * Prinsip editor yang ditegakkan:
 * - Setiap klausa voice over punya MAKSUD (menunjukkan / membuktikan /
 *   merasakan / membandingkan / mengajak / masalah / solusi), dan tiap
 *   maksud punya kontrak bukti: visual seperti apa yang benar-benar
 *   membuktikan ucapan itu. Produk diam tidak membuktikan klaim bahan;
 *   rasa nyaman tidak terbukti tanpa pemakaian; perbandingan tidak
 *   terbukti tanpa dua keadaan.
 * - Kata penunjuk ("ini", "lihat", "bahannya", sifat yang disebut)
 *   adalah jangkar waktu: puncak aksi visual idealnya mendarat tepat
 *   saat kata itu diucapkan, bukan sekadar di dalam slot yang sama.
 * - Cut antar-slot boleh diantisipasi (J-cut: visual berikutnya masuk
 *   lebih awal; L-cut: visual kini ditahan) dalam rentang sempit
 *   0,12–0,35 dtk, tetapi tidak pernah menyeberangi jeda napas kuat
 *   dan tidak pernah menarik ekor/kosong masuk frame.
 *
 * Kill-switch dibaca pemanggil, bukan modul ini (pola yang sama dengan
 * clipcutBreathSlots): pemanggil yang memutuskan fitur ini aktif atau
 * tidak; modul hanya menghitung.
 */

export type MaksudKlausa =
  | 'menunjukkan'
  | 'membuktikan'
  | 'merasakan'
  | 'membandingkan'
  | 'mengajak'
  | 'masalah'
  | 'solusi';

export interface KontrakBuktiKlausa {
  /** Wajib ada interaksi tangan / uji fisik terhadap produk. */
  wajibInteraksi: boolean;
  /** Produk wajib terlihat jelas (cukup besar & terbaca) di frame. */
  wajibProdukJelas: boolean;
  /** Wajib ada model/orang yang memakai atau menggunakan produk. */
  wajibPemakaian: boolean;
  /** Wajib dua keadaan terbaca (sebelum–sesudah / A vs B). */
  wajibDuaKeadaan: boolean;
  /** Wajib kontras keadaan terbaca (masalah vs lega, lama vs baru). */
  wajibKontras: boolean;
  /** Penjelasan kontrak dalam Bahasa Indonesia untuk QC/saran shot. */
  deskripsi: string;
}

export interface HasilKlasifikasiMaksud {
  maksud: MaksudKlausa;
  /** 0..1 — dari kekuatan sinyal pemenang dan margin atas pesaing terdekat. */
  keyakinan: number;
  /** Frasa/sinyal yang memicu maksud pemenang (dari klausa/panduan/pilar). */
  sinyal: string[];
  kontrakBukti: KontrakBuktiKlausa;
}

export interface InputKlasifikasiMaksud {
  teksKlausa?: string | null;
  teks?: string | null;
  /** Panduan visual tahap 4 slot ini (bobot lebih rendah dari klausa). */
  panduanVisual?: string | null;
  visualDirection?: string | null;
  /** Kelas adegan slot bila diketahui (mis. detail/demo/hero). */
  sceneClass?: string | null;
  /** Pilar/anchor slot (hook/solusi_produk/detail_produk/cta/penutup/...). */
  pilar?: string | null;
  anchorType?: string | null;
}

const KONTRAK: Record<MaksudKlausa, KontrakBuktiKlausa> = {
  menunjukkan: {
    wajibInteraksi: false,
    wajibProdukJelas: true,
    wajibPemakaian: false,
    wajibDuaKeadaan: false,
    wajibKontras: false,
    deskripsi:
      'Produk yang diperkenalkan wajib terlihat jelas dan terbaca (merek/warna/bentuk); tanpa produk jelas, perkenalan tidak terbukti.',
  },
  membuktikan: {
    wajibInteraksi: true,
    wajibProdukJelas: true,
    wajibPemakaian: false,
    wajibDuaKeadaan: false,
    wajibKontras: false,
    deskripsi:
      'Klaim sifat/bahan wajib dibuktikan interaksi atau uji fisik (tarik, usap, tekan, semprot) atau detail dekat yang terbaca; produk diam tidak membuktikan apa-apa.',
  },
  merasakan: {
    wajibInteraksi: false,
    wajibProdukJelas: true,
    wajibPemakaian: true,
    wajibDuaKeadaan: false,
    wajibKontras: false,
    deskripsi:
      'Klaim rasa wajib ditunjukkan lewat pemakaian nyata oleh model/orang; produk tergeletak tidak membuktikan kenyamanan.',
  },
  membandingkan: {
    wajibInteraksi: false,
    wajibProdukJelas: true,
    wajibPemakaian: false,
    wajibDuaKeadaan: true,
    wajibKontras: true,
    deskripsi:
      'Perbandingan wajib memperlihatkan dua keadaan yang kontrasnya terbaca (sebelum–sesudah / produk lama vs produk ini); satu keadaan saja hanya sebagian.',
  },
  mengajak: {
    wajibInteraksi: false,
    wajibProdukJelas: true,
    wajibPemakaian: false,
    wajibDuaKeadaan: false,
    wajibKontras: false,
    deskripsi:
      'Ajakan beli wajib menutup dengan produk hero yang jelas dalam keadaan terbaiknya; penonton harus tahu persis apa yang dibeli.',
  },
  masalah: {
    wajibInteraksi: false,
    wajibProdukJelas: false,
    wajibPemakaian: false,
    wajibDuaKeadaan: false,
    wajibKontras: true,
    deskripsi:
      'Keluhan wajib terbaca sebagai keadaan bermasalah yang kontras dengan kelegaan sesudahnya; visual generik tanpa kontras tidak membuktikan masalahnya.',
  },
  solusi: {
    wajibInteraksi: false,
    wajibProdukJelas: true,
    wajibPemakaian: false,
    wajibDuaKeadaan: false,
    wajibKontras: true,
    deskripsi:
      'Solusi wajib memperlihatkan produknya jelas dan idealnya kontras terbaca terhadap masalah sebelumnya; tanpa kontras pun produk yang jelas+dipakai/diinteraksikan masih lolos sebagian.',
  },
};

/** Kontrak bukti visual untuk satu maksud klausa. */
export function kontrakBuktiUntukMaksud(maksud: MaksudKlausa): KontrakBuktiKlausa {
  return { ...KONTRAK[maksud] };
}

// ─── Klasifikasi maksud ────────────────────────────────────────────────

function normalisasiTeks(raw: string): string {
  return ` ${String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
}

interface PolaMaksud {
  re: RegExp;
  bobot: number;
  label: string;
}

const pola = (sumber: string, bobot: number, label: string): PolaMaksud => ({
  re: new RegExp(`\\b(?:${sumber})\\b`),
  bobot,
  label,
});

/**
 * Leksikon pola per maksud. Bobot: frasa penanda eksplisit (cek
 * keranjang, solusinya, ini dia) > kata sifat/klaim > kata lemah
 * (ini, lebih, stok). Kata keluhan (ribet/panas/gatal/nerawang) TIDAK
 * di sini: ditangani pemindaian negasi khusus di bawah, karena
 * "tidak nerawang" adalah bukti, bukan masalah.
 */
const POLA_MAKSUD: Record<MaksudKlausa, PolaMaksud[]> = {
  menunjukkan: [
    pola('ini dia', 2.4, 'ini dia'),
    pola('kenalin|kenalkan|perkenalkan|kenalan', 2.4, 'kenalin/kenalkan'),
    pola('namanya', 2.0, 'namanya'),
    pola('merek|merk|brand', 1.8, 'merek'),
    pola('nametag|name tag|labelnya', 1.6, 'nametag/label'),
    pola('unboxing|unbox', 1.8, 'unboxing'),
    pola('lihat|liat|perhatikan|tuh lihat', 1.6, 'lihat'),
    pola('warnanya|pilihan warna', 1.2, 'warnanya'),
    pola('tampilannya|modelnya|bentuknya', 1.2, 'tampilan/modelnya'),
    pola('nih|tuh', 0.9, 'nih/tuh'),
    pola('ini', 0.6, 'ini'),
  ],
  membuktikan: [
    pola('buktinya|terbukti|bukti', 2.2, 'bukti/terbukti'),
    pola('diuji|uji|dites|tes langsung', 2.0, 'uji/tes'),
    pola('jahitan(?:nya)?|jahitannya', 1.8, 'jahitan'),
    pola('ditarik|tarik|melar|elastis|stretch', 1.8, 'tarik/melar'),
    pola('bahan(?:nya)?|material(?:nya)?|kain(?:nya)?', 1.6, 'bahan'),
    pola('kuat|kokoh', 1.6, 'kuat'),
    pola('adem|sejuk', 1.6, 'adem'),
    pola('tekstur(?:nya)?|serat(?:nya)?|anyaman', 1.6, 'tekstur/serat'),
    pola('tahan air|waterproof|anti air', 1.8, 'tahan/anti air'),
    pola('anti [a-z]+', 1.6, 'anti …'),
    pola('tidak mudah|nggak mudah|gak mudah', 1.6, 'tidak mudah'),
    pola('awet|tahan lama', 1.4, 'awet/tahan lama'),
    pola('tebal', 1.2, 'tebal'),
    pola('kualitas(?:nya)?', 1.2, 'kualitas'),
    pola('halus', 1.1, 'halus'),
    pola('rapi', 0.9, 'rapi'),
    pola('lembut', 0.7, 'lembut (sifat bahan)'),
    pola('premium', 0.8, 'premium'),
  ],
  merasakan: [
    pola('lembut di kulit|halus di kulit', 2.4, 'lembut di kulit'),
    pola('ringan dipakai|enak dipakai|nyaman dipakai|adem dipakai|adem di badan', 2.2, 'dipakai terasa …'),
    pola('nyaman|kenyamanan', 2.0, 'nyaman'),
    pola('seharian|sepanjang hari', 1.8, 'seharian'),
    pola('betah', 1.6, 'betah'),
    pola('lembut', 1.6, 'lembut'),
    pola('ringan', 1.2, 'ringan'),
    pola('enak', 1.0, 'enak'),
    pola('di kulit', 1.2, 'di kulit'),
    pola('dipakai|memakai|pakainya', 0.8, 'dipakai'),
  ],
  membandingkan: [
    pola('daripada', 2.4, 'daripada'),
    pola('dibanding(?:kan)?', 2.2, 'dibandingkan'),
    pola('dulu [^.]{0,60} sekarang|sebelumnya [^.]{0,60} sekarang|biasanya [^.]{0,60} sekarang', 2.4, 'dulu/sebelumnya … sekarang'),
    pola('bedanya|perbedaannya', 1.8, 'bedanya'),
    pola('jauh lebih', 1.6, 'jauh lebih'),
    pola('biasanya', 1.4, 'biasanya'),
    pola('sebelumnya', 1.4, 'sebelumnya'),
    pola('vs|versus', 2.0, 'vs'),
    pola('lebih', 0.7, 'lebih'),
  ],
  mengajak: [
    pola('keranjang kuning', 3.0, 'keranjang kuning'),
    pola('cek keranjang|klik keranjang', 3.0, 'cek keranjang'),
    pola('checkout|check out', 2.6, 'checkout'),
    pola('stok(?:nya)? (?:terbatas|menipis|tinggal sedikit)|stok terbatas', 2.6, 'stok terbatas'),
    pola('jangan sampai kehabisan|kehabisan', 2.6, 'jangan sampai kehabisan'),
    pola('buruan|gercep', 2.4, 'buruan/gercep'),
    pola('langsung (?:order|beli|checkout|klik|cek)', 2.4, 'langsung order/beli'),
    pola('klik', 2.2, 'klik'),
    pola('order sekarang|beli sekarang|amankan', 2.2, 'order/beli sekarang'),
    pola('link di bio|link bio', 2.2, 'link di bio'),
    pola('gratis ongkir', 1.6, 'gratis ongkir'),
    pola('promo|diskon', 1.4, 'promo/diskon'),
    pola('stok(?:nya)?', 1.2, 'stok'),
    pola('keranjang', 1.6, 'keranjang'),
  ],
  masalah: [
    pola('masalahnya|keluhannya', 2.5, 'masalahnya/keluhannya'),
    pola('capek|lelah banget', 1.4, 'capek'),
    pola('sering (?:rusak|lecek|kusut|gatal|panas)', 1.8, 'sering … (keluhan berulang)'),
  ],
  solusi: [
    // Gelombang 12: kalimat reveal bermerek arufi adalah maksud
    // solusi (produk sebagai solusi diperkenalkan), bukan sekadar
    // menunjukkan/detail: "akhirnya nemu solusi dari Riliza",
    // "untungnya ada produk ini dari Riliza", "nah ini solusinya
    // celana jumbo dari Riliza", "spill celana formal dari Riliza",
    // "kenalin celana formal dari Riliza".
    pola('akhirnya (?:nemu|ketemu|dapat|dapet|menemukan) [^.]{0,60} dari', 3.4, 'akhirnya nemu … dari merek'),
    pola('untungnya (?:ada )?[^.]{0,60} dari|untung ada [^.]{0,60} dari', 3.4, 'untungnya ada … dari merek'),
    pola('spill [^.]{0,80} dari', 3.4, 'spill … dari merek'),
    pola('kenalin [^.]{0,80} dari|kenalkan [^.]{0,80} dari|perkenalkan [^.]{0,80} dari', 3.4, 'kenalin … dari merek'),
    pola('produk ini dari|produknya dari', 3.2, 'produk ini dari merek'),
    pola('solusi(?:nya)? [^.]{0,80} dari', 3.2, 'solusinya … dari merek'),
    pola('produk sebagai solusi', 3.0, 'produk sebagai solusi'),
    pola('kemasan plastik [^.]{0,60} (?:dipegang|hangtag|utuh|terbaca)|hangtag [^.]{0,60} (?:kemasan|plastik|dipegang|terbaca)', 2.8, 'kemasan plastik/hangtag dipegang'),
    pola('untungnya|untung ada', 2.6, 'untungnya'),
    pola('solusinya|ini solusinya', 2.6, 'solusinya'),
    pola('jawabannya', 2.4, 'jawabannya'),
    pola('langsung beres|langsung rapi|langsung lega', 2.0, 'langsung beres'),
    pola('tinggal pakai|tinggal oles|tinggal klik', 1.8, 'tinggal pakai'),
    pola('akhirnya (?:nemu|ketemu|dapat)', 2.2, 'akhirnya nemu'),
    pola('tidak perlu|nggak perlu|gak perlu', 1.6, 'tidak perlu …'),
    pola('praktis', 1.4, 'praktis'),
    pola('beres|lega', 1.2, 'beres/lega'),
  ],
};

/**
 * Kata keluhan: maksudnya tergantung konteks. Tanpa negasi = masalah;
 * dengan negasi di depannya ("tidak nerawang", "nggak panas") = klaim
 * bukti; dengan "tanpa/bebas" ("tanpa ribet", "bebas gatal") = solusi.
 */
const KATA_KELUHAN: Record<string, number> = {
  ribet: 1.8,
  susah: 1.6,
  panas: 1.6,
  gatal: 1.8,
  nerawang: 1.8,
  sesak: 1.8,
  gerah: 1.8,
  lecek: 1.6,
  kusut: 1.4,
  kusam: 1.4,
  melorot: 1.6,
  ketat: 1.2,
  mengelupas: 1.6,
  berjerawat: 1.6,
  rusak: 1.4,
  bocor: 1.6,
  luntur: 1.6,
};

const NEGASI_BUKTI = new Set(['tidak', 'nggak', 'gak', 'ga', 'tak', 'bukan', 'anti', 'jangan']);
const NEGASI_SOLUSI = new Set(['tanpa', 'bebas']);

interface AkumulasiSinyal {
  skor: Record<MaksudKlausa, number>;
  sinyal: Record<MaksudKlausa, string[]>;
}

function akumulasiBaru(): AkumulasiSinyal {
  return {
    skor: {
      menunjukkan: 0, membuktikan: 0, merasakan: 0, membandingkan: 0,
      mengajak: 0, masalah: 0, solusi: 0,
    },
    sinyal: {
      menunjukkan: [], membuktikan: [], merasakan: [], membandingkan: [],
      mengajak: [], masalah: [], solusi: [],
    },
  };
}

function tambahSinyal(
  acc: AkumulasiSinyal,
  maksud: MaksudKlausa,
  bobot: number,
  label: string
): void {
  acc.skor[maksud] += bobot;
  if (!acc.sinyal[maksud].includes(label)) acc.sinyal[maksud].push(label);
}

/** Pindai satu teks (klausa/panduan) ke akumulator dengan faktor bobot. */
function pindaiTeks(acc: AkumulasiSinyal, teks: string, faktor: number, awalan: string): void {
  const blob = normalisasiTeks(teks);
  if (!blob.trim()) return;
  for (const maksud of Object.keys(POLA_MAKSUD) as MaksudKlausa[]) {
    for (const p of POLA_MAKSUD[maksud]) {
      if (p.re.test(blob)) tambahSinyal(acc, maksud, p.bobot * faktor, `${awalan}${p.label}`);
    }
  }
  // Keluhan + konteks negasi (jendela 3 kata sebelum kata keluhan).
  const kata = blob.trim().split(' ');
  // Rangka perbandingan "dulu/sebelumnya/biasanya … sekarang": keluhan
  // di sisi sebelum adalah keadaan lama yang dibandingkan, bukan
  // masalah yang sedang dialami — ia memperkuat membandingkan.
  const idxSekarang = kata.indexOf('sekarang');
  const adaRangkaBanding =
    idxSekarang > 0 &&
    kata.slice(0, idxSekarang).some((k) => ['dulu', 'sebelumnya', 'biasanya'].includes(k));
  kata.forEach((w, i) => {
    const bobotKeluhan = KATA_KELUHAN[w];
    if (!bobotKeluhan) return;
    const sebelum = kata.slice(Math.max(0, i - 3), i);
    const negSolusi = sebelum.find((k) => NEGASI_SOLUSI.has(k));
    const negBukti = sebelum.find((k) => NEGASI_BUKTI.has(k));
    if (negSolusi) {
      tambahSinyal(acc, 'solusi', 2.0 * faktor, `${awalan}${negSolusi} ${w}`);
    } else if (negBukti) {
      tambahSinyal(acc, 'membuktikan', 2.0 * faktor, `${awalan}${negBukti} ${w}`);
    } else if (adaRangkaBanding && i < idxSekarang) {
      tambahSinyal(acc, 'membandingkan', bobotKeluhan * 0.7 * faktor, `${awalan}keadaan sebelum: ${w}`);
    } else {
      tambahSinyal(acc, 'masalah', bobotKeluhan * faktor, `${awalan}${w} (keluhan)`);
    }
  });
}

/** Bonus kecil dari pilar/anchor/sceneClass: penentu seri, bukan penimpa klausa. */
function bonusPilar(acc: AkumulasiSinyal, input: InputKlasifikasiMaksud): void {
  const gabung = [input.pilar, input.anchorType, input.sceneClass]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (!gabung) return;
  const peta: Array<[RegExp, MaksudKlausa, string]> = [
    [/\bcta\b|penutup|closing/, 'mengajak', 'pilar penutup/CTA'],
    [/detail|macro|close/, 'membuktikan', 'pilar detail'],
    [/solusi|reveal|curiosity|unboxing/, 'solusi', 'pilar solusi/reveal'],
    [/hook|pembuka|opening/, 'menunjukkan', 'pilar hook'],
    [/masalah|pain|problem/, 'masalah', 'pilar masalah'],
    [/demo|pemakaian|in[_ ]?use|try/, 'merasakan', 'kelas demo/pemakaian'],
    [/banding|compare|before[_ ]?after/, 'membandingkan', 'kelas perbandingan'],
  ];
  for (const [re, maksud, label] of peta) {
    if (re.test(gabung)) tambahSinyal(acc, maksud, 0.8, label);
  }
}

/**
 * Urutan prioritas bila skor seri (dalam toleransi 0,15): penanda
 * eksplisit yang mengubah fungsi kalimat menang atas klaim sifat.
 * "Cek keranjang, bahannya adem" adalah ajakan; "lebih adem daripada
 * biasanya" adalah perbandingan; "solusinya bahannya adem" adalah
 * solusi yang memperkenalkan produk.
 */
const PRIORITAS_SERI: MaksudKlausa[] = [
  'mengajak',
  'membandingkan',
  'masalah',
  'solusi',
  'membuktikan',
  'merasakan',
  'menunjukkan',
];

/**
 * Klasifikasi maksud satu klausa Bahasa Indonesia.
 * Input string = teks klausa saja; input objek boleh menyertakan
 * panduan visual (bobot 0,45×) dan sceneClass/pilar (bonus seri 0,8).
 * Tanpa sinyal apa pun: 'menunjukkan' keyakinan rendah (default editor:
 * tunjukkan produknya), sinyal kosong agar QC tahu ini tebakan.
 */
export function klasifikasiMaksudKlausa(
  input: string | InputKlasifikasiMaksud,
  opsi?: InputKlasifikasiMaksud
): HasilKlasifikasiMaksud {
  const obj: InputKlasifikasiMaksud =
    typeof input === 'string' ? { ...(opsi || {}), teksKlausa: input } : { ...(opsi || {}), ...input };
  const acc = akumulasiBaru();
  pindaiTeks(acc, String(obj.teksKlausa ?? obj.teks ?? ''), 1, '');
  const panduan = obj.panduanVisual ?? obj.visualDirection;
  if (panduan) pindaiTeks(acc, String(panduan), 0.45, 'panduan: ');
  bonusPilar(acc, obj);

  const terurut = (Object.keys(acc.skor) as MaksudKlausa[]).sort(
    (a, b) =>
      acc.skor[b] - acc.skor[a] ||
      PRIORITAS_SERI.indexOf(a) - PRIORITAS_SERI.indexOf(b)
  );
  let pemenang = terurut[0];
  const skorTeratas = acc.skor[pemenang];
  // Seri nyaris: prioritas fungsi kalimat menentukan.
  if (skorTeratas > 0) {
    const nyaris = terurut.filter((m) => skorTeratas - acc.skor[m] <= 0.15);
    pemenang = [...nyaris].sort(
      (a, b) => PRIORITAS_SERI.indexOf(a) - PRIORITAS_SERI.indexOf(b)
    )[0];
  }
  const pesaing = Math.max(
    0,
    ...terurut.filter((m) => m !== pemenang).map((m) => acc.skor[m])
  );

  if (skorTeratas <= 0) {
    return {
      maksud: 'menunjukkan',
      keyakinan: 0.3,
      sinyal: [],
      kontrakBukti: kontrakBuktiUntukMaksud('menunjukkan'),
    };
  }
  const keyakinan = Math.max(
    0.3,
    Math.min(0.97, 0.3 + 0.12 * acc.skor[pemenang] + 0.08 * (acc.skor[pemenang] - pesaing))
  );
  return {
    maksud: pemenang,
    keyakinan: Number(keyakinan.toFixed(3)),
    sinyal: acc.sinyal[pemenang],
    kontrakBukti: kontrakBuktiUntukMaksud(pemenang),
  };
}

// ─── Skor bukti adegan terhadap maksud ─────────────────────────────────

export interface FiturBuktiAdegan {
  adaInteraksiTangan?: boolean | null;
  adaUjiBahan?: boolean | null;
  produkJelas?: boolean | null;
  /** Skala produk relatif frame 0..1; >=0,18 dianggap jelas, >=0,35 besar. */
  skalaProduk?: number | null;
  adaModelMemakai?: boolean | null;
  adaDuaKeadaan?: boolean | null;
  kontrasTerbaca?: boolean | null;
  detailDekat?: boolean | null;
  gerakanBermakna?: boolean | null;
}

export interface HasilSkorBukti {
  /** 0..1 */
  skor: number;
  lolos: boolean;
  alasan: string[];
  kekurangan: string[];
}

/**
 * Nilai apakah satu adegan benar-benar membuktikan maksud klausa.
 *
 * Gerbang keras (lolos=false walau komponen lain bagus, skor dibatasi):
 * - membuktikan: tanpa interaksi tangan / uji bahan / detail dekat
 *   sama sekali -> tidak lolos (produk diam, cap 0,35). Detail dekat
 *   saja tanpa gerakan/produk jelas juga belum cukup (skor < 0,55).
 * - menunjukkan & mengajak: tanpa produk jelas -> tidak lolos (cap 0,3).
 * - merasakan: tanpa model memakai -> tidak lolos (cap 0,35).
 * - membandingkan: tanpa dua keadaan -> tidak lolos; kontras yang
 *   terbaca dari satu keadaan memberi skor sebagian (cap 0,5) karena
 *   besaran perbandingannya terasa, tetapi dua keadaan tetap wajib
 *   untuk lolos penuh.
 * - masalah: tanpa kontras terbaca -> tidak lolos (cap 0,45, sebagian):
 *   keluhan yang tidak terbaca kontrasnya adalah visual generik.
 * - solusi: asimetri sadar — tanpa kontras masih bisa lolos sebagian
 *   (cap 0,62) bila produk jelas dan dipakai/diinteraksikan, karena
 *   produk solusinya sendiri sudah terbukti; kontras menaikkan skor
 *   ke penuh. Tanpa produk jelas tetap tidak lolos.
 * Fitur yang tidak diketahui (undefined/null) dihitung belum terbukti.
 */
export function skorBuktiAdegan(
  maksud: MaksudKlausa,
  fitur: FiturBuktiAdegan
): HasilSkorBukti {
  const f = fitur || {};
  const skala = typeof f.skalaProduk === 'number' && Number.isFinite(f.skalaProduk)
    ? Math.max(0, Math.min(1, f.skalaProduk))
    : null;
  const produkJelas = f.produkJelas === true || (f.produkJelas == null && skala != null && skala >= 0.18);
  const skalaBesar = skala != null && skala >= 0.35;
  const interaksi = f.adaInteraksiTangan === true;
  const uji = f.adaUjiBahan === true;
  const detail = f.detailDekat === true;
  const memakai = f.adaModelMemakai === true;
  const duaKeadaan = f.adaDuaKeadaan === true;
  const kontras = f.kontrasTerbaca === true;
  const gerakan = f.gerakanBermakna === true;

  const alasan: string[] = [];
  const kekurangan: string[] = [];
  let skor = 0;
  let gerbangLolos = true;
  let cap = 1;

  const catatProduk = (bobot: number) => {
    if (produkJelas) {
      skor += bobot;
      alasan.push(skalaBesar ? 'produk jelas dan besar di frame' : 'produk terlihat jelas');
    } else {
      kekurangan.push('produk belum terlihat jelas (skala/ketajaman kurang)');
    }
  };
  const catatGerakan = (bobot: number) => {
    if (gerakan) {
      skor += bobot;
      alasan.push('ada gerakan bermakna');
    }
  };

  switch (maksud) {
    case 'membuktikan': {
      if (uji) {
        skor += 0.45;
        alasan.push('ada uji bahan fisik');
      } else if (interaksi) {
        skor += 0.4;
        alasan.push('ada interaksi tangan terhadap produk');
      } else {
        kekurangan.push('interaksi tangan/uji bahan belum ada');
      }
      if (detail) {
        skor += 0.25;
        alasan.push('detail dekat terbaca');
      } else {
        kekurangan.push('detail dekat belum ada');
      }
      catatProduk(0.2);
      catatGerakan(0.1);
      if (!interaksi && !uji && !detail) {
        gerbangLolos = false;
        cap = 0.35;
        kekurangan.push('produk diam tidak membuktikan klaim sifat/bahan');
      }
      if (!produkJelas) gerbangLolos = false;
      break;
    }
    case 'menunjukkan':
    case 'mengajak': {
      catatProduk(0.55);
      if (skalaBesar) {
        skor += 0.2;
        alasan.push('skala produk besar (hero)');
      } else if (produkJelas) {
        skor += 0.08;
      }
      catatGerakan(0.15);
      if (interaksi) {
        skor += 0.1;
        alasan.push('produk dipegang/ditunjukkan tangan');
      }
      if (!produkJelas) {
        gerbangLolos = false;
        cap = 0.3;
        kekurangan.push(
          maksud === 'mengajak'
            ? 'ajakan tanpa produk hero yang jelas tidak meyakinkan'
            : 'perkenalan tanpa produk jelas tidak terbukti'
        );
      }
      break;
    }
    case 'merasakan': {
      if (memakai) {
        skor += 0.5;
        alasan.push('model memakai/menggunakan produk');
      } else {
        kekurangan.push('pemakaian oleh model belum ada');
        gerbangLolos = false;
        cap = 0.35;
      }
      catatGerakan(0.2);
      catatProduk(0.2);
      if (interaksi) {
        skor += 0.1;
        alasan.push('ada interaksi yang menunjukkan rasa (usap/sentuh)');
      }
      break;
    }
    case 'membandingkan': {
      if (duaKeadaan) {
        skor += 0.5;
        alasan.push('dua keadaan terlihat');
      } else {
        kekurangan.push('dua keadaan (sebelum–sesudah/A vs B) belum ada');
        gerbangLolos = false;
        cap = kontras ? 0.5 : 0.3;
        if (kontras) alasan.push('kontras terbaca sebagian dari satu keadaan');
      }
      if (kontras) {
        skor += 0.3;
        alasan.push('kontras antar-keadaan terbaca');
      } else {
        kekurangan.push('kontras antar-keadaan belum terbaca');
      }
      catatProduk(0.2);
      break;
    }
    case 'masalah': {
      if (kontras) {
        skor += 0.45;
        alasan.push('keadaan bermasalah kontras terbaca');
      } else {
        kekurangan.push('kontras keadaan bermasalah belum terbaca');
        gerbangLolos = false;
        cap = 0.45;
      }
      if (memakai) {
        skor += 0.25;
        alasan.push('model mengalami keadaan bermasalah');
      } else if (interaksi) {
        skor += 0.2;
        alasan.push('interaksi menunjukkan sumber masalah');
      } else {
        kekurangan.push('belum ada model/interaksi yang mengalami masalahnya');
      }
      catatProduk(0.2);
      catatGerakan(0.1);
      if (!memakai && !interaksi && !produkJelas) gerbangLolos = false;
      break;
    }
    case 'solusi': {
      catatProduk(0.4);
      if (memakai) {
        skor += 0.25;
        alasan.push('solusi dipakai model');
      } else if (interaksi) {
        skor += 0.2;
        alasan.push('solusi diinteraksikan/dibuka');
      } else {
        kekurangan.push('pemakaian/interaksi produk solusi belum ada');
      }
      if (kontras) {
        skor += 0.25;
        alasan.push('kontras terhadap masalah terbaca');
      } else {
        kekurangan.push('kontras terhadap masalah belum terbaca (lolos sebagian saja)');
        cap = 0.62;
      }
      catatGerakan(0.1);
      if (!produkJelas) {
        gerbangLolos = false;
        cap = Math.min(cap, 0.35);
      }
      if (!memakai && !interaksi) gerbangLolos = false;
      break;
    }
  }

  skor = Math.max(0, Math.min(cap, skor));
  return {
    skor: Number(skor.toFixed(3)),
    lolos: gerbangLolos && skor >= 0.55,
    alasan,
    kekurangan,
  };
}

// ─── Kata penunjuk & jangkar waktu ─────────────────────────────────────

export type JenisJangkarKata = 'penunjuk' | 'bukti' | 'sifat';

export interface KataTimingJangkar {
  kata?: string;
  word?: string;
  text?: string;
  mulai?: number;
  akhir?: number;
  start?: number;
  end?: number;
}

export interface JangkarKata {
  kata: string;
  /** Detik kata mulai diucapkan — titik puncak aksi idealnya mendarat. */
  detik: number;
  jenis: JenisJangkarKata;
}

/**
 * Daftar kata jangkar per jenis. Bentuk berposesif -nya dicocokkan
 * lewat stem (bahannya -> bahan, jahitannya -> jahitan).
 */
export const DAFTAR_KATA_JANGKAR: Record<JenisJangkarKata, string[]> = {
  penunjuk: ['ini', 'itu', 'nih', 'tuh', 'lihat', 'liat', 'perhatikan', 'cek'],
  bukti: [
    'bahan', 'jahitan', 'bukti', 'buktinya', 'terbukti', 'tekstur',
    'serat', 'kancing', 'resleting', 'kerah', 'saku', 'sol', 'label',
    'merek', 'logo', 'kemasan', 'tarik', 'ditarik', 'uji',
  ],
  sifat: [
    'adem', 'nyaman', 'lembut', 'halus', 'kuat', 'ringan', 'elastis',
    'melar', 'rapi', 'tebal', 'awet', 'sejuk', 'praktis', 'nerawang',
  ],
};

function stemJangkar(raw: string): string {
  const w = String(raw || '')
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (w.length > 5 && w.endsWith('nya')) return w.slice(0, -3);
  return w;
}

const PETA_JANGKAR = new Map<string, JenisJangkarKata>();
for (const jenis of Object.keys(DAFTAR_KATA_JANGKAR) as JenisJangkarKata[]) {
  for (const kata of DAFTAR_KATA_JANGKAR[jenis]) {
    if (!PETA_JANGKAR.has(kata)) PETA_JANGKAR.set(kata, jenis);
  }
}

/**
 * Deteksi kata penunjuk/bukti/sifat dalam timing kata satu klausa.
 * Jangkar.detik = detik kata mulai diucapkan. Urutan mengikuti timing.
 */
export function deteksiJangkarKata(
  kataTimings: KataTimingJangkar[] | null | undefined
): JangkarKata[] {
  if (!Array.isArray(kataTimings)) return [];
  const hasil: JangkarKata[] = [];
  for (const k of kataTimings) {
    const mentah = String(k?.kata ?? k?.word ?? k?.text ?? '');
    const mulai = Number(k?.mulai ?? k?.start);
    if (!mentah || !Number.isFinite(mulai)) continue;
    const stem = stemJangkar(mentah);
    const jenis = PETA_JANGKAR.get(stem) || PETA_JANGKAR.get(stemJangkar(mentah).replace(/nya$/, ''));
    if (!jenis) continue;
    hasil.push({
      kata: mentah.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase(),
      detik: Number(mulai.toFixed(3)),
      jenis,
    });
  }
  return hasil;
}

export interface InputSejajarkanPuncak {
  /** Awal jendela sumber saat ini (detik, garis waktu sumber). */
  mulaiJendela: number;
  /** Panjang jendela (detik), tidak berubah oleh penyelarasan. */
  panjang: number;
  /** Offset puncak aksi di dalam jendela (detik dari mulaiJendela). */
  puncakDiJendela: number;
  /** Detik jangkar kata pada garis waktu tujuan (VO). */
  jangkarDetik: number;
  /** Batas awal sah jendela (mis. awal shot). */
  batasAwal: number;
  /** Batas akhir sah jendela (mis. akhir shot). */
  batasAkhir: number;
  /** Detik ekor adegan mulai; jendela tidak boleh masuk ekor. */
  ekorMulai?: number | null;
}

export interface HasilSejajarkanPuncak {
  mulai: number;
  /** Pergeseran dari mulaiJendela (positif = jendela mundur lebih akhir). */
  geser: number;
  /** true bila puncak benar-benar mendarat di jangkar (toleransi 0,02 dtk). */
  tercapai: boolean;
}

/**
 * Geser jendela agar puncak aksi mendarat tepat di jangkar kata.
 * Mulai ideal = jangkarDetik - puncakDiJendela, dibatasi rentang sah
 * [batasAwal, min(batasAkhir, ekorMulai) - panjang]. Bila rentang sah
 * mustahil (jendela lebih panjang dari ruang sebelum ekor/batas),
 * larangan masuk ekor didahulukan: mulai diletakkan di ujung sah
 * terakhir sebelum ekor dan tercapai=false agar pemanggil tahu.
 */
export function sejajarkanPuncakKeJangkar(
  input: InputSejajarkanPuncak
): HasilSejajarkanPuncak {
  const { mulaiJendela, panjang, puncakDiJendela, jangkarDetik } = input;
  const sah =
    [mulaiJendela, panjang, puncakDiJendela, jangkarDetik, input.batasAwal, input.batasAkhir]
      .every((n) => typeof n === 'number' && Number.isFinite(n)) && panjang > 0;
  if (!sah) return { mulai: mulaiJendela, geser: 0, tercapai: false };

  const ideal = jangkarDetik - puncakDiJendela;
  const lo = input.batasAwal;
  const akhirSah = Math.min(
    input.batasAkhir,
    typeof input.ekorMulai === 'number' && Number.isFinite(input.ekorMulai)
      ? input.ekorMulai
      : Infinity
  );
  const hi = akhirSah - panjang;
  const mulai = hi >= lo ? Math.min(hi, Math.max(lo, ideal)) : hi;
  return {
    mulai: Number(mulai.toFixed(3)),
    geser: Number((mulai - mulaiJendela).toFixed(3)),
    tercapai: Math.abs(mulai - ideal) <= 0.02,
  };
}

// ─── Antisipasi J/L-cut ────────────────────────────────────────────────

export interface InputAntisipasi {
  /** Detik batas antar-slot pada garis waktu VO. */
  batasDetik: number;
  maksudBerikut: MaksudKlausa;
  maksudKini?: MaksudKlausa | null;
  /**
   * Jeda napas di batas: boolean (true = jeda >= ambang napas, dianggap
   * kuat) atau durasi jeda dalam detik (>=0,28 kuat; 0,18–0,28 melemahkan
   * antisipasi; <0,18 diabaikan).
   */
  jedaNapasDiBatas?: boolean | number | null;
  /** true bila jendela antisipasi akan memasukkan ekor/kosong/transisi. */
  adaEkorAtauKosongDiAntisipasi?: boolean | null;
  /** Ritme potong cepat: antisipasi dipersempit (×0,7, lantai 0,12). */
  ritmeCepat?: boolean | null;
}

export interface HasilAntisipasi {
  jenis: 'J' | 'L' | 'lurus';
  /**
   * Offset cut visual terhadap batasDetik. J negatif (visual berikutnya
   * masuk lebih awal, suara menyusul), L positif (visual kini ditahan,
   * suara berikutnya masuk duluan), lurus 0. Magnitudo 0,12–0,35.
   */
  offsetDetik: number;
}

const ANTISIPASI_MIN = 0.12;
const ANTISIPASI_MAX = 0.35;

/**
 * Rencanakan antisipasi cut di batas dua klausa.
 * - J-cut (visual masuk lebih awal) untuk maksud berikut yang harus
 *   SEGERA terlihat: menunjukkan, membuktikan, mengajak (dan solusi
 *   dari bukan-masalah, membandingkan kecil agar dua keadaan siap).
 * - L-cut (visual kini ditahan, suara berikut masuk duluan) untuk
 *   merasakan (rasa jangan dipotong kasar), transisi masalah->solusi
 *   (suara lega masuk saat visual masalah masih terasa), dan berikut
 *   masalah (keluhan terdengar sebelum visualnya berganti).
 * - Lurus (0) bila jeda napas kuat di batas (napas adalah tanda baca;
 *   jangan dilangkahi), bila antisipasi memasukkan ekor/kosong, atau
 *   batas terlalu dekat awal video untuk J-cut.
 */
export function rencanakanAntisipasi(input: InputAntisipasi): HasilAntisipasi {
  const lurus: HasilAntisipasi = { jenis: 'lurus', offsetDetik: 0 };
  if (!input || !Number.isFinite(input.batasDetik)) return lurus;
  if (input.adaEkorAtauKosongDiAntisipasi) return lurus;

  const jeda = input.jedaNapasDiBatas;
  let faktorJeda = 1;
  if (jeda === true) return lurus;
  if (typeof jeda === 'number' && Number.isFinite(jeda)) {
    if (jeda >= 0.28) return lurus;
    if (jeda >= 0.18) faktorJeda = 0.65;
  }

  const berikut = input.maksudBerikut;
  const kini = input.maksudKini ?? null;
  let jenis: 'J' | 'L';
  let magnitudo: number;
  if (kini === 'masalah' && berikut === 'solusi') {
    jenis = 'L';
    magnitudo = 0.28;
  } else if (berikut === 'merasakan') {
    jenis = 'L';
    magnitudo = 0.25;
  } else if (berikut === 'masalah') {
    jenis = 'L';
    magnitudo = 0.18;
  } else if (kini === 'merasakan' && berikut !== 'mengajak') {
    // Tahan rasa sesaat sebelum pindah, kecuali ajakan yang harus sigap.
    jenis = 'L';
    magnitudo = 0.2;
  } else if (berikut === 'mengajak') {
    jenis = 'J';
    magnitudo = 0.25;
  } else if (berikut === 'menunjukkan') {
    jenis = 'J';
    magnitudo = 0.22;
  } else if (berikut === 'membuktikan') {
    jenis = 'J';
    magnitudo = 0.18;
  } else if (berikut === 'solusi') {
    jenis = 'J';
    magnitudo = 0.18;
  } else {
    // membandingkan: dua keadaan disiapkan sedikit lebih awal.
    jenis = 'J';
    magnitudo = 0.16;
  }

  if (input.ritmeCepat) magnitudo *= 0.7;
  magnitudo *= faktorJeda;
  magnitudo = Math.max(ANTISIPASI_MIN, Math.min(ANTISIPASI_MAX, magnitudo));
  magnitudo = Number(magnitudo.toFixed(3));

  // J-cut tidak boleh menarik visual ke sebelum awal video.
  if (jenis === 'J' && input.batasDetik - magnitudo < 0) {
    if (input.batasDetik < ANTISIPASI_MIN) return lurus;
    magnitudo = Number(Math.max(ANTISIPASI_MIN, input.batasDetik).toFixed(3));
  }
  return { jenis, offsetDetik: jenis === 'J' ? -magnitudo : magnitudo };
}

// ─── Saran shot ────────────────────────────────────────────────────────

/**
 * Saran shot spesifik Bahasa Indonesia bila bukti untuk klausa ini
 * belum ada di footage. Menyebut aksi/bagian yang disebut klausa
 * (bahan, jahitan, nerawang, merek, ...) agar bisa langsung direkam.
 */
export function saranShotUntukKlausa(
  maksud: MaksudKlausa,
  teksKlausa?: string | null
): string {
  const teks = normalisasiTeks(String(teksKlausa || ''));
  const ada = (re: RegExp) => re.test(teks);

  switch (maksud) {
    case 'membuktikan': {
      if (ada(/\bnerawang\b/))
        return 'Rekam tangan mengangkat bahan menghadap cahaya lalu merentangkannya, supaya tidak nerawang terbukti di kamera saat kata itu diucapkan.';
      if (ada(/\bjahitan/))
        return 'Rekam close-up jahitan sambil jari menyusuri garis jahitannya perlahan, detailnya harus terbaca jelas.';
      if (ada(/\b(?:tarik|melar|elastis|kuat)\b/))
        return 'Rekam dua tangan menarik bahan/produk sampai melar lalu melepasnya kembali ke bentuk semula.';
      if (ada(/\banti\b|\btahan air\b|\bwaterproof\b/))
        return 'Rekam uji langsung sifat anti/tahan airnya: semprot atau teteskan air ke permukaan produk dalam close-up.';
      if (ada(/\badem\b|\bsejuk\b/))
        return 'Rekam bahan dikibaskan/diangkat menghadap cahaya agar tipis-ringan dan aliran udaranya terbaca, atau model memakainya tanpa gerah.';
      if (ada(/\bbahan/))
        return 'Rekam close-up tangan mengusap dan meremas bahannya agar tekstur dan jatuhnya bahan terbaca.';
      return 'Rekam uji fisik klaimnya dalam close-up: tangan menyentuh, menarik, atau menekan bagian produk yang disebut klausa.';
    }
    case 'menunjukkan': {
      if (ada(/\bmerek|merk|nametag|label|logo\b/))
        return 'Rekam produk dipegang menghadap kamera dengan merek/nametag terbaca jelas, tahan sebentar saat namanya disebut.';
      if (ada(/\bwarna/))
        return 'Rekam produk utuh dalam cahaya terang agar warnanya terbaca apa adanya, bila perlu deretkan pilihan warnanya.';
      if (ada(/\bunboxing\b/))
        return 'Rekam unboxing: kemasan tersegel dibuka dan produk dikeluarkan menghadap kamera.';
      return 'Rekam produk utuh dipegang/ditampilkan menghadap kamera, cukup besar di frame dan terbaca bentuknya.';
    }
    case 'merasakan': {
      if (ada(/\bkulit\b/))
        return 'Rekam model mengusap produk ke kulitnya lalu tersenyum lega, close-up di titik sentuhnya.';
      if (ada(/\bseharian\b|\bsepanjang hari\b/))
        return 'Rekam model memakai produk sambil beraktivitas santai dan tetap nyaman, bukan pose diam.';
      if (ada(/\bringan\b/))
        return 'Rekam model memakai produk sambil bergerak ringan (berjalan/berputar) agar ringannya terbaca.';
      return 'Rekam model benar-benar memakai/menggunakan produk dengan ekspresi nyaman, produknya tetap terlihat jelas.';
    }
    case 'membandingkan':
      return 'Rekam dua keadaan berurutan dengan framing sama: keadaan lama/bermasalah dulu, lalu keadaan dengan produk ini, agar kontrasnya terbaca tanpa penjelasan.';
    case 'mengajak':
      return 'Rekam produk hero dalam keadaan terbaiknya dipegang menghadap kamera (atau deretan variannya), tahan stabil untuk penutup ajakan beli.';
    case 'masalah': {
      if (ada(/\bpanas|gerah|gatal\b/))
        return 'Rekam model tampak gerah/gatal memakai produk lama (mengipas, menggaruk, menarik-narik bahan) agar keluhannya terbaca.';
      if (ada(/\bribet|susah\b/))
        return 'Rekam tangan/model kerepotan dengan cara lama yang ribet, gerakannya sengaja terlihat susah.';
      if (ada(/\bnerawang\b/))
        return 'Rekam bahan lama diangkat menghadap cahaya sampai tembus pandang terbaca jelas.';
      return 'Rekam keadaan bermasalahnya secara terbaca (ekspresi/gerakan model atau close-up sumber masalah), kontras dengan kelegaan sesudahnya.';
    }
    case 'solusi':
      return 'Rekam produk solusi langsung dipakai/diinteraksikan model dengan ekspresi lega, idealnya framing mirip shot masalahnya agar kontras terbaca.';
  }
}

/** Metadata adegan longgar dari vision/frame metrics (server & lokal). */
export interface MetadataAdeganBukti {
  visibleActions?: string[] | null;
  visible_actions?: string[] | null;
  visualSummary?: string | null;
  visual_summary?: string | null;
  eventLabel?: string | null;
  event_label?: string | null;
  hasProductVisible?: boolean | null;
  has_product_visible?: boolean | null;
  isProductInUse?: boolean | null;
  is_product_in_use?: boolean | null;
  humanPresence?: string | null;
  human_presence?: string | null;
  macroDetailQuality?: number | null;
  macro_detail_quality?: number | null;
  shotType?: string | null;
  jenis_bidikan?: string | null;
  motionScore?: number | null;
  gerak?: number | null;
  hasMeaningfulActivity?: boolean | null;
  has_meaningful_activity?: boolean | null;
  hasColorVariants?: boolean | null;
  has_color_variants?: boolean | null;
  polarity?: string | null;
  roiBox?: { w?: number; h?: number } | null;
  roi_box?: { w?: number; h?: number } | null;
  brandVisibilityScore?: number | null;
  brand_visibility_score?: number | null;
}

const RE_INTERAKSI = /\b(tangan|jari|memegang|pegang|menarik|tarik|mengusap|usap|menekan|tekan|meremas|remas|membuka|mengoles|menyemprot|semprot|mencoba|memakai|mengenakan|mengangkat|menunjukkan|hand|hands|finger|holding|pulling|stretching|rubbing|pressing|applying|wearing|trying)\b/i;
const RE_UJI = /\b(menarik|tarik|meregang|regang|mengusap|usap|menekan|tekan|meremas|remas|menyemprot|semprot|menetes|uji|tes|stretch|pull|rub|press|squeeze|spray|test)\b/i;
const RE_DUA_KEADAAN = /\b(sebelum|sesudah|sebelum[- ]sesudah|before|after|perbandingan|dibandingkan|dua varian|deretan varian|warna lain|ukuran lain)\b/i;

/** Turunkan fitur bukti dari metadata yang sudah ada (tanpa analisis baru). */
export function fiturBuktiDariMetadata(meta: MetadataAdeganBukti | null | undefined): FiturBuktiAdegan {
  const m = meta || {};
  const aksi = [...(m.visibleActions || []), ...(m.visible_actions || [])].join(' ');
  const teks = `${aksi} ${m.visualSummary || m.visual_summary || ''} ${m.eventLabel || m.event_label || ''}`;
  const human = String(m.humanPresence || m.human_presence || '').toLowerCase();
  const adaTangan = human.includes('hands') || human.includes('finger') || RE_INTERAKSI.test(teks);
  const macro = m.macroDetailQuality ?? m.macro_detail_quality;
  const shot = String(m.shotType || m.jenis_bidikan || '').toLowerCase();
  const roi = m.roiBox || m.roi_box;
  const skala = roi && typeof roi.w === 'number' && typeof roi.h === 'number'
    ? Math.max(0, Math.min(1, Math.sqrt(Math.abs(roi.w * roi.h))))
    : null;
  const brand = m.brandVisibilityScore ?? m.brand_visibility_score;
  const produkJelas =
    (m.hasProductVisible ?? m.has_product_visible) === true ||
    (typeof brand === 'number' && brand >= 0.45) ||
    (skala != null && skala >= 0.18);
  const memakai =
    (m.isProductInUse ?? m.is_product_in_use) === true ||
    ((human === 'half_body' || human === 'full_body') && produkJelas);
  const gerak = m.motionScore ?? m.gerak;
  return {
    adaInteraksiTangan: adaTangan,
    adaUjiBahan: RE_UJI.test(teks),
    produkJelas,
    skalaProduk: skala,
    adaModelMemakai: memakai,
    adaDuaKeadaan: RE_DUA_KEADAAN.test(teks) || (m.hasColorVariants ?? m.has_color_variants) === true,
    kontrasTerbaca:
      m.polarity === 'problem' || m.polarity === 'payoff' || RE_DUA_KEADAAN.test(teks),
    detailDekat: (typeof macro === 'number' && macro >= 0.5) || shot.includes('close') || shot.includes('macro') || shot.includes('detail'),
    gerakanBermakna:
      (m.hasMeaningfulActivity ?? m.has_meaningful_activity) === true ||
      (typeof gerak === 'number' && gerak >= 0.18),
  };
}
