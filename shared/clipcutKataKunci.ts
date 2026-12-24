/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Gelombang 13 bagian A — kamus kata kunci visual–audio terstruktur,
 * ekstraksi kata kunci per klausa, label bukti heuristik dari metadata
 * adegan lama, dan penilaian bukti kandidat.
 *
 * Sumber kamus: dokumen strategi yang disetujui arufi
 * (KataKlip-daftar-kata-kunci-visual-audio.md, 22 Desember 2026):
 * celana 67 entri penuh, pakaian umum 8, elektronik 12, skincare 10,
 * sepatu/tas 8, dapur 8, Hook/emosi 10. Contoh patokan arufi menjadi
 * kontrak: VO menyebut bahan → detail bahan; jahitan → detail jahitan;
 * merek (mis. Riliza) → kemasan utuh bermerek terbaca di reveal;
 * kaki jenjang → model memakai celana, kaki penuh terlihat.
 *
 * Modul murni deterministik: tanpa fs/ffmpeg/DOM/jaringan. Kill-switch
 * dibaca pemanggil, bukan modul ini (pola clipcutHumanEdit /
 * clipcutProductIntro). Semua fungsi aman terhadap null/undefined.
 *
 * Aturan yang ditegakkan di sini:
 * - Kata kunci keras hanya terbukti oleh label bukti yang benar;
 *   kata kunci lunak hanya mengarahkan (pendukung), tidak menggugurkan.
 * - Urutan kekuatan satu slot: merek > keras terakhir > keras pertama
 *   > lunak. Multi kata kunci keras dipecah menjadi sub-slot berurutan
 *   mengikuti urutan ucapan bila durasinya cukup.
 * - Jangkar detik = detik kata kunci diucapkan (word timing bila ada,
 *   interpolasi proporsional terhadap rentang slot bila tidak).
 * - Kata kunci masalah dikunci di segmen masalah/Hook, merek dikunci
 *   di reveal, CTA dikunci di penutup.
 * - Label bukti heuristik konservatif: kata ambigu tunggal (detail,
 *   close-up, model, kain) tidak pernah menjadi label bukti sendiri.
 */

export type KategoriKataKunci =
  | 'celana'
  | 'pakaian_umum'
  | 'elektronik'
  | 'skincare'
  | 'sepatu_tas'
  | 'dapur'
  | 'hook';

export type KekuatanKataKunci = 'keras' | 'lunak';

export type KunciSegmenKataKunci = 'masalah' | 'reveal' | 'cta' | 'hook';

export type SegmenKataKunci =
  | 'hook'
  | 'masalah'
  | 'reveal'
  | 'detail'
  | 'benefit'
  | 'cta'
  | 'lainnya';

export interface EntriKataKunci {
  /** Id label bukti (snake_case), mis. detail_jahitan. */
  id: string;
  kategori: KategoriKataKunci;
  /** Kelompok dalam kategori, mis. 'konstruksi', 'merek_kemasan'. */
  kelompok: string;
  /** Nama tampil untuk storyboard/QC. */
  label: string;
  /** Kata kunci + sinonim ucapan Indonesia (bentuk terbaca). */
  sinonim: string[];
  /** Pola regex (sumber, tanpa flag) untuk mencocokkan ucapan VO. */
  pola: string[];
  kekuatan: KekuatanKataKunci;
  /** Adegan yang membuktikan kata kunci ini. */
  visualWajib: string;
  /** Adegan yang tidak boleh mengisi slot ini selama bukti ada. */
  visualTerlarang: string[];
  /** Saran shot yang direkam bila buktinya belum ada di footage. */
  saranShot: string;
  /** Makin besar makin kuat; merek dinamis tertinggi (100). */
  prioritas: number;
  /** Entri dinamis: diisi nama merek / nama warna dari brief & ucapan. */
  dinamis: 'merek' | 'warna' | null;
  /** Segmen tempat kata kunci ini dikunci, bila ada. */
  kunciSegmen: KunciSegmenKataKunci | null;
  /** Kata kunci masalah: hanya boleh tampil di segmen masalah/Hook. */
  masalah: boolean;
  /**
   * Label bukti adegan yang membuktikan entri ini secara penuh.
   * Selalu memuat id entri; bisa memuat label setara (mis. solusi
   * terbukti oleh kemasan_utuh_bermerek).
   */
  labelBukti: string[];
  /** Label bukti pendukung terdekat (fallback jujur, bukan terbukti). */
  labelPendukung: string[];
  /**
   * True bila negasi sebelum kata kunci membalik maknanya
   * ("nggak gampang kusut" bukan masalah kusut, "nggak adem" bukan adem).
   */
  sensitifNegasi: boolean;
}

interface OpsiEntri {
  prioritas?: number;
  dinamis?: 'merek' | 'warna';
  kunciSegmen?: KunciSegmenKataKunci;
  masalah?: boolean;
  labelBukti?: string[];
  labelPendukung?: string[];
  sensitifNegasi?: boolean;
}

/**
 * Baris kamus ringkas:
 * [id, label, sinonimCsv, kekuatan, pola, visualWajib,
 *  visualTerlarangCsvTitikKoma, saranShot, opsi?]
 */
type BarisKamus = [
  string,
  string,
  string,
  KekuatanKataKunci,
  string[],
  string,
  string,
  string,
  OpsiEntri?,
];

function kelompokEntri(
  kategori: KategoriKataKunci,
  kelompok: string,
  baris: BarisKamus[]
): EntriKataKunci[] {
  return baris.map(
    ([
      id,
      label,
      sinonim,
      kekuatan,
      pola,
      visualWajib,
      visualTerlarang,
      saranShot,
      opsi,
    ]) => ({
      id,
      kategori,
      kelompok,
      label,
      sinonim: sinonim.split(',').map((s) => s.trim()).filter(Boolean),
      pola,
      kekuatan,
      visualWajib,
      visualTerlarang: visualTerlarang
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean),
      saranShot,
      prioritas:
        opsi?.prioritas ??
        (opsi?.dinamis === 'merek' ? 100 : kekuatan === 'keras' ? 80 : 40),
      dinamis: opsi?.dinamis ?? null,
      kunciSegmen:
        opsi?.kunciSegmen ??
        (kelompok === 'masalah'
          ? 'masalah'
          : kategori === 'hook'
            ? 'hook'
            : null),
      masalah: opsi?.masalah ?? kelompok === 'masalah',
      labelBukti: [id, ...(opsi?.labelBukti ?? [])],
      labelPendukung: opsi?.labelPendukung ?? [],
      sensitifNegasi: opsi?.sensitifNegasi ?? kelompok === 'masalah',
    })
  );
}

/** Pola ucapan solusi/spill untuk entri merek kategori non-celana. */
const POLA_SOLUSI_SPILL = [
  String.raw`\bsolusi(?:nya)?\b`,
  String.raw`\bakhirnya\s+(?:nemu|ketemu|dapat|dapet)\b`,
  String.raw`\buntungnya\s+ada\b`,
  String.raw`\bspill\b`,
  String.raw`\bkenalin\b`,
  String.raw`\bini\s+dia\b`,
];

const POLA_SEBUT_MEREK = [
  String.raw`\bmerek(?:nya)?\b`,
  String.raw`\bbrand(?:nya)?\b`,
];

const PENDUKUNG_MEREK = [
  'kemasan_ditunjukkan',
  'original_berlabel',
  'merek_terbaca',
  'unboxing_dibuka',
];

/* ------------------------------------------------------------------ */
/* Kamus utama: celana / pakaian formal — 67 entri penuh              */
/* ------------------------------------------------------------------ */

const CELANA_MEREK_KEMASAN = kelompokEntri('celana', 'merek_kemasan', [
  [
    'kemasan_utuh_bermerek',
    'Kemasan utuh bermerek',
    'nama merek,dari <merek>,punya <merek>,brand <merek>',
    'keras',
    POLA_SEBUT_MEREK,
    'Kemasan utuh beridentitas merek terbaca: celana terlipat dalam plastik bening bertuliskan merek besar + hangtag, tangan memegang kemasan, baru pertama mau dibuka',
    'Produk sudah dipakai model; kemasan tanpa tulisan merek terbaca; merek lain',
    'Rekam celana terlipat dalam plastik bening bertuliskan merek besar + hangtag, dipegang tangan, baru mau dibuka',
    {
      dinamis: 'merek',
      kunciSegmen: 'reveal',
      labelPendukung: PENDUKUNG_MEREK,
    },
  ],
  [
    'solusi_kemasan_bermerek',
    'Solusi / akhirnya nemu',
    'solusi,akhirnya nemu,untungnya ada,akhirnya ketemu',
    'keras',
    [
      String.raw`\bsolusi(?:nya)?\b`,
      String.raw`\bakhirnya\s+(?:nemu|ketemu|dapat|dapet)\b`,
      String.raw`\buntungnya\s+ada\b`,
      String.raw`\bnemu\s+solusi\b`,
    ],
    'Kemasan utuh bermerek di slot pertama reveal, sama seperti nama merek',
    'Adegan demo pemakaian',
    'Rekam kemasan utuh bermerek terbaca, baru pertama mau dibuka',
    {
      prioritas: 95,
      kunciSegmen: 'reveal',
      labelBukti: ['kemasan_utuh_bermerek'],
      labelPendukung: PENDUKUNG_MEREK,
    },
  ],
  [
    'spill_produk_bermerek',
    'Spill / kenalin / ini dia',
    'spill,kenalin,ini dia,perkenalkan',
    'keras',
    [
      String.raw`\bspill\b`,
      String.raw`\bkenalin\b`,
      String.raw`\bini\s+dia\b`,
      String.raw`\bperkenalkan\b`,
    ],
    'Kemasan utuh bermerek atau produk pertama ditunjukkan masih terbungkus',
    'Produk sudah dipakai tanpa identitas',
    'Rekam produk masih terbungkus bermerek pertama kali ditunjukkan ke kamera',
    {
      prioritas: 92,
      kunciSegmen: 'reveal',
      labelBukti: ['kemasan_utuh_bermerek'],
      labelPendukung: PENDUKUNG_MEREK,
    },
  ],
  [
    'kemasan_ditunjukkan',
    'Kemasan / bungkus',
    'kemasan,bungkus,plastiknya,packaging',
    'keras',
    [
      String.raw`\bkemasan(?:nya)?\b`,
      String.raw`\bbungkus(?:nya)?\b`,
      String.raw`\bpackaging(?:nya)?\b`,
      String.raw`\bplastiknya\b`,
    ],
    'Close-up kemasan utuh, label/hangtag terlihat',
    'Produk polos tanpa kemasan',
    'Rekam close-up kemasan utuh dengan label/hangtag terlihat',
    { labelPendukung: ['kemasan_utuh_bermerek', 'original_berlabel'] },
  ],
  [
    'unboxing_dibuka',
    'Unboxing / buka kemasan',
    'unboxing,buka kemasan,keluarin',
    'keras',
    [
      String.raw`\bunboxing\b`,
      String.raw`\bunbox\b`,
      String.raw`\bbuka\s+kemasan(?:nya)?\b`,
      String.raw`\bkeluarin\s+dari\b`,
      String.raw`\bdikeluarkan\s+dari\s+kemasan\b`,
    ],
    'Tangan membuka kemasan, produk pertama dikeluarkan, berhenti sebelum dipakai',
    'Produk sudah terpasang di badan',
    'Rekam tangan membuka kemasan dan mengeluarkan celana pertama kali',
    { labelPendukung: ['kemasan_utuh_bermerek', 'kemasan_ditunjukkan'] },
  ],
  [
    'original_berlabel',
    'Original / ori / branded',
    'original,ori,asli,branded',
    'keras',
    [
      String.raw`\boriginal\b`,
      String.raw`\bori\b`,
      String.raw`\bbranded\b`,
      String.raw`\bproduk\s+asli\b`,
      String.raw`\bdijamin\s+asli\b`,
    ],
    'Tulisan merek/label keaslian pada kemasan atau hangtag terbaca',
    'Produk polos tanpa identitas',
    'Rekam label/hangtag keaslian didekatkan sampai terbaca',
    { labelPendukung: ['kemasan_utuh_bermerek', 'merek_terbaca'] },
  ],
]);

const CELANA_BAHAN = kelompokEntri('celana', 'bahan', [
  [
    'detail_bahan',
    'Detail bahan / kain',
    'bahan,kain,material',
    'keras',
    [
      String.raw`\bbahan(?:nya)?\b`,
      String.raw`\bkain(?:nya)?\b`,
      String.raw`\bmaterial(?:nya)?\b`,
    ],
    'Close-up permukaan kain, tangan meraba/mengusap kain jarak dekat',
    'Model jauh tanpa detail kain',
    'Rekam close-up kain diraba/di-usap tangan jarak dekat',
    {
      prioritas: 85,
      labelPendukung: ['detail_tekstur', 'nama_bahan', 'kain_halus'],
    },
  ],
  [
    'nama_bahan',
    'Nama bahan',
    'katun,drill,twill,semi wool,linen,denim,scuba,crinkle',
    'keras',
    [
      String.raw`\b(?:semi\s*wool|katun|drill|twill|linen|denim|scuba|crinkle|polyester|rayon|viscose|wool|kanvas|canvas|flanel|corduroy|chino|oxford|poplin|jersey|spandek|spandex)(?:nya)?\b`,
    ],
    'Detail tekstur kain jarak dekat, serat/anyaman terlihat',
    'Kemasan tertutup; model jauh',
    'Rekam detail tekstur kain jarak dekat sampai serat/anyaman terlihat',
    { labelBukti: ['detail_bahan'], labelPendukung: ['detail_tekstur'] },
  ],
  [
    'detail_tekstur',
    'Tekstur / serat / anyaman',
    'tekstur,serat,anyaman',
    'keras',
    [
      String.raw`\btekstur(?:nya)?\b`,
      String.raw`\bserat(?:nya)?\b`,
      String.raw`\banyaman(?:nya)?\b`,
      String.raw`\btexture\b`,
    ],
    'Makro tekstur kain, cahaya menyapu permukaan',
    'Adegan pemakaian jauh',
    'Rekam makro tekstur kain dengan cahaya menyapu permukaan',
    { labelPendukung: ['detail_bahan', 'nama_bahan'] },
  ],
  [
    'kain_tebal',
    'Tebal / tidak tipis',
    'tebal,tidak tipis,nggak tipis',
    'keras',
    [
      String.raw`\btebal\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+tipis\b`,
    ],
    'Kain dipegang/diangkat menunjukkan ketebalan, tidak tembus cahaya',
    'Kain melayang tipis',
    'Rekam kain dipegang/diangkat menunjukkan ketebalan, tidak tembus cahaya',
    { sensitifNegasi: true, labelPendukung: ['detail_bahan', 'tidak_nerawang'] },
  ],
  [
    'kain_halus',
    'Halus / lembut di kulit',
    'halus,lembut',
    'lunak',
    [String.raw`\bhalus\b`, String.raw`\blembut\b`],
    'Tangan mengusap kain pelan jarak dekat',
    'Adegan kasar/berkerut',
    'Rekam tangan mengusap kain pelan jarak dekat',
    { sensitifNegasi: true, labelPendukung: ['detail_bahan', 'detail_tekstur'] },
  ],
  [
    'kain_jatuh_flowy',
    'Jatuh / flowy / lemas',
    'jatuhnya bagus,flowy,lemas,drape',
    'lunak',
    [
      String.raw`\bflowy\b`,
      String.raw`\bdrape\b`,
      String.raw`\bjatuh(?:nya)?\s+(?:bagus|flowy|lemas|di\s+badan)\b`,
      String.raw`\bkain(?:nya)?\s+jatuh\b`,
    ],
    'Kain/celana bergerak jatuh mengikuti gerak, kibasan lembut',
    'Kain kaku diam',
    'Rekam celana dikibas lembut menunjukkan jatuhnya kain',
    { labelPendukung: ['adem_sejuk', 'model_memakai_celana'] },
  ],
  [
    'tidak_nerawang',
    'Tidak nerawang / tidak tembus pandang',
    'tidak nerawang,nggak nerawang,tidak tembus pandang,anti nerawang',
    'keras',
    [
      String.raw`\b(?:tidak|nggak|ngga|gak|ga|anti)\s+nerawang\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+tembus\s+(?:pandang|cahaya)\b`,
      String.raw`\bopaque\b`,
    ],
    'Kain direntangkan ke cahaya / dipakai tanpa tembus',
    'Kain tembus cahaya',
    'Rekam kain direntangkan ke arah cahaya, tidak tembus',
    { labelPendukung: ['kain_tebal', 'detail_bahan'] },
  ],
]);

const CELANA_KONSTRUKSI = kelompokEntri('celana', 'konstruksi', [
  [
    'detail_jahitan',
    'Detail jahitan',
    'jahitan,jahitannya,stitching',
    'keras',
    [String.raw`\bjahitan(?:nya)?\b`, String.raw`\bstitching\b`],
    'Close-up garis jahitan, jari menelusuri jahitan',
    'Model jauh; kemasan tertutup',
    'Rekam close-up jahitan ditelusuri jari',
    {
      prioritas: 85,
      labelPendukung: ['detail_bahan', 'ban_pinggang', 'karet_pinggang'],
    },
  ],
  [
    'karet_pinggang',
    'Karet pinggang / elastic',
    'karet pinggang,pinggang karet,full karet,elastic',
    'keras',
    [
      String.raw`\bpinggang(?:nya)?\s+(?:full\s+)?karet\b`,
      String.raw`\bkaret\s+pinggang\b`,
      String.raw`\bfull\s+karet\b`,
      String.raw`\bpinggang(?:nya)?\s+elastis\b`,
      String.raw`\belastic\s+waistband\b`,
      String.raw`\bkaret(?:nya)?\b`,
    ],
    'Tangan menarik karet pinggang menunjukkan elastisitas',
    'Pinggang tertutup baju',
    'Rekam tangan menarik karet pinggang menunjukkan elastisitas',
    { labelPendukung: ['ban_pinggang', 'kain_melar'] },
  ],
  [
    'ban_pinggang',
    'Ban pinggang / waistband',
    'ban pinggang,waistband',
    'keras',
    [String.raw`\bban\s+pinggang\b`, String.raw`\bwaistband\b`],
    'Close-up ban pinggang, kancing/kait terlihat',
    'Bagian kaki celana',
    'Rekam close-up ban pinggang dengan kancing/kait terlihat',
    { labelPendukung: ['karet_pinggang', 'kancing_ditunjukkan'] },
  ],
  [
    'kantong_ditunjukkan',
    'Kantong / saku',
    'kantong,saku,pocket',
    'keras',
    [
      String.raw`\bkantong(?:nya)?\b`,
      String.raw`\bsaku(?:nya)?\b`,
      String.raw`\bpocket\b`,
    ],
    'Tangan masuk kantong, kantong dibuka/ditunjukkan dalamnya',
    'Kantong tidak terlihat',
    'Rekam tangan masuk kantong dan menunjukkan dalamnya',
    { labelPendukung: ['detail_jahitan'] },
  ],
  [
    'resleting_ditunjukkan',
    'Resleting / sleting',
    'resleting,zipper,sleting',
    'keras',
    [
      String.raw`\bresleting(?:nya)?\b`,
      String.raw`\bsleting(?:nya)?\b`,
      String.raw`\britsleting(?:nya)?\b`,
      String.raw`\bzipper(?:nya)?\b`,
    ],
    'Resleting dibuka-tutup jarak dekat',
    'Resleting tidak terlihat',
    'Rekam resleting dibuka-tutup jarak dekat',
    { labelPendukung: ['kancing_ditunjukkan', 'ban_pinggang'] },
  ],
  [
    'kancing_ditunjukkan',
    'Kancing / kait',
    'kancing,kait,pengait',
    'keras',
    [String.raw`\bkancing(?:nya)?\b`, String.raw`\bpengait(?:nya)?\b`],
    'Close-up kancing dikancingkan/dilepas',
    'Kancing tertutup',
    'Rekam close-up kancing dikancingkan/dilepas',
    { labelPendukung: ['ban_pinggang', 'resleting_ditunjukkan'] },
  ],
  [
    'keliman_ujung',
    'Keliman / ujung celana',
    'keliman,ujung celana,hem',
    'keras',
    [
      String.raw`\bkeliman(?:nya)?\b`,
      String.raw`\bujung\s+celana\b`,
      String.raw`\bhem\b`,
    ],
    'Close-up ujung bawah celana, lipatan kelim',
    'Bagian pinggang',
    'Rekam close-up ujung bawah celana dan lipatan kelimnya',
    { labelPendukung: ['panjang_semata_kaki', 'detail_jahitan'] },
  ],
  [
    'tali_serut',
    'Tali serut / drawstring',
    'tali serut,drawstring,serutnya',
    'keras',
    [
      String.raw`\btali\s+serut(?:nya)?\b`,
      String.raw`\bdrawstring\b`,
      String.raw`\bserutnya\b`,
    ],
    'Tali ditarik/diikat di pinggang',
    'Tanpa tali terlihat',
    'Rekam tali serut ditarik/diikat di pinggang',
    { labelPendukung: ['karet_pinggang', 'ban_pinggang'] },
  ],
  [
    'lipatan_garis_tengah',
    'Lipatan / pleats / garis tengah',
    'lipatan,pleats,garis tengah,crease',
    'keras',
    [
      String.raw`\blipatan(?:nya)?\b`,
      String.raw`\bpleats\b`,
      String.raw`\bgaris\s+tengah(?:nya)?\b`,
      String.raw`\bcrease\b`,
    ],
    'Garis lipatan tengah celana terlihat saat dipakai/digantung',
    'Celana berkerut tanpa garis',
    'Rekam garis lipatan tengah celana saat dipakai/digantung',
    { labelPendukung: ['model_memakai_celana', 'slim_fit'] },
  ],
]);

const CELANA_POTONGAN_FIT = kelompokEntri('celana', 'potongan_fit', [
  [
    'slim_fit',
    'Slim fit / pensil',
    'slim fit,slim,pensil',
    'keras',
    [
      String.raw`\bslim\s*fit\b`,
      String.raw`\bslim\b`,
      String.raw`\bpotongan\s+pensil\b`,
    ],
    'Model memakai, siluet kaki ramping terlihat penuh',
    'Celana dilipat/kemasan',
    'Rekam model memakai celana, siluet kaki ramping terlihat penuh',
    { labelPendukung: ['model_kaki_jenjang', 'model_memakai_celana'] },
  ],
  [
    'regular_fit',
    'Regular fit / standar',
    'regular fit,regular,potongan standar',
    'keras',
    [
      String.raw`\bregular\s*fit\b`,
      String.raw`\bregular\b`,
      String.raw`\bpotongan\s+standar\b`,
    ],
    'Model memakai, potongan lurus standar',
    'Close-up kain saja',
    'Rekam model memakai celana potongan lurus standar',
    { labelPendukung: ['model_memakai_celana', 'model_kaki_jenjang'] },
  ],
  [
    'ukuran_jumbo',
    'Jumbo / big size / ukuran besar',
    'jumbo,big size,oversize,ukuran besar,plus size',
    'keras',
    [
      String.raw`\bjumbo\b`,
      String.raw`\bbig\s*size\b`,
      String.raw`\boversize\b`,
      String.raw`\bukuran\s+besar\b`,
      String.raw`\bplus\s*size\b`,
    ],
    'Model berbadan besar memakai dengan longgar, atau celana direntangkan menunjukkan lebar',
    'Model kurus celana ketat',
    'Rekam model berbadan besar memakai celana jumbo dengan longgar',
    { labelPendukung: ['ukuran_label', 'longgar_leluasa'] },
  ],
  [
    'model_kaki_jenjang',
    'Kaki jenjang / terlihat panjang',
    'kaki jenjang,jenjang,kaki terlihat panjang',
    'keras',
    [
      String.raw`\bjenjang\b`,
      String.raw`\bkaki(?:nya)?\s+(?:terlihat|kelihatan|tampak)\s+panjang\b`,
    ],
    'Model memakai celana, kaki penuh terlihat, pose berdiri/jalan',
    'Close-up pinggang/kain; kemasan',
    'Rekam model memakai celana, kaki penuh terlihat saat berdiri/jalan',
    {
      prioritas: 85,
      labelPendukung: ['model_memakai_celana', 'slim_fit', 'jalan_santai'],
    },
  ],
  [
    'panjang_semata_kaki',
    'Panjang pas / semata kaki / nggak ngatung',
    'semata kaki,nggak ngatung,panjangnya pas,tidak kependekan',
    'keras',
    [
      String.raw`\bsemata\s+kaki\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+ngatung\b`,
      String.raw`\bpanjang(?:nya)?\s+pas\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+kependekan\b`,
    ],
    'Ujung celana di mata kaki saat dipakai',
    'Ujung celana terpotong frame',
    'Rekam ujung celana tepat di mata kaki saat dipakai',
    { labelPendukung: ['keliman_ujung', 'model_kaki_jenjang'] },
  ],
  [
    'anti_begah',
    'Anti begah / perut buncit',
    'anti begah,perut buncit,pinggang longgar',
    'lunak',
    [
      String.raw`\banti\s+begah\b`,
      String.raw`\bperut\s+buncit\b`,
      String.raw`\bbegah\b`,
    ],
    'Model duduk/bergerak, pinggang tidak menekan perut',
    'Pinggang ketat menekan',
    'Rekam model duduk/bergerak, pinggang tidak menekan perut',
    { labelPendukung: ['karet_pinggang', 'duduk_nyaman', 'longgar_leluasa'] },
  ],
  [
    'longgar_leluasa',
    'Tidak ketat / longgar / leluasa',
    'tidak ketat,longgar,leluasa',
    'lunak',
    [
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+ketat\b`,
      String.raw`\blonggar\b`,
      String.raw`\bleluasa\b`,
    ],
    'Gerak bebas: duduk, jongkok, melangkah lebar',
    'Gerak terbatas/kaku',
    'Rekam model duduk/jongkok/melangkah lebar dengan leluasa',
    { labelPendukung: ['gerak_aktif', 'duduk_nyaman', 'anti_begah'] },
  ],
  [
    'fit_pas_badan',
    'Fit di badan / ngepas',
    'fit di badan,fitnya pas,ngepas,pas di badan',
    'lunak',
    [
      String.raw`\bfit\s+di\s+badan\b`,
      String.raw`\bfit(?:nya)?\s+pas\b`,
      String.raw`\bngepas\b`,
      String.raw`\bpas\s+di\s+badan\b`,
    ],
    'Siluet pas saat dipakai, putar badan',
    'Celana kegedean/kekecilan',
    'Rekam siluet celana pas di badan saat model berputar',
    { labelPendukung: ['model_memakai_celana', 'slim_fit'] },
  ],
  [
    'high_waist',
    'High waist / pinggang tinggi',
    'high waist,pinggang tinggi',
    'keras',
    [String.raw`\bhigh\s*waist\b`, String.raw`\bpinggang\s+tinggi\b`],
    'Pinggang celana di atas pusar terlihat',
    'Pinggang tertutup atasan panjang',
    'Rekam pinggang celana di atas pusar, tidak tertutup atasan',
    { labelPendukung: ['ban_pinggang', 'model_memakai_celana'] },
  ],
]);

const CELANA_KENYAMANAN = kelompokEntri('celana', 'kenyamanan', [
  [
    'adem_sejuk',
    'Adem / sejuk / nggak panas',
    'adem,sejuk,nggak panas',
    'lunak',
    [
      String.raw`\badem\b`,
      String.raw`\bsejuk\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+panas\b`,
    ],
    'Kain berkibar/dikibas, model santai di luar ruangan',
    'Model berkeringat/kepanasan',
    'Rekam kain dikibas ringan / model santai di luar ruangan',
    { sensitifNegasi: true, labelPendukung: ['kain_jatuh_flowy', 'tidak_gerah'] },
  ],
  [
    'kain_melar',
    'Melar / stretch / elastis',
    'melar,stretch,elastis',
    'keras',
    [String.raw`\bmelar\b`, String.raw`\bstretch\b`, String.raw`\belastis\b`],
    'Kain ditarik tangan menunjukkan melar lalu kembali',
    'Kain kaku tidak bergerak',
    'Rekam kain ditarik tangan menunjukkan melar lalu kembali',
    { sensitifNegasi: true, labelPendukung: ['karet_pinggang', 'detail_bahan'] },
  ],
  [
    'ringan_enteng',
    'Ringan / enteng',
    'ringan,enteng',
    'lunak',
    [String.raw`\bringan\b`, String.raw`\benteng\b`],
    'Celana diangkat satu tangan/dikibaskan ringan',
    'Terlihat berat/kaku',
    'Rekam celana diangkat satu tangan/dikibaskan ringan',
    { sensitifNegasi: true, labelPendukung: ['kain_jatuh_flowy'] },
  ],
  [
    'anti_kusut',
    'Anti kusut / ironless',
    'anti kusut,nggak gampang kusut,ironless,nggak perlu setrika',
    'keras',
    [
      String.raw`\banti\s+kusut\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+(?:gampang\s+|mudah\s+)?kusut\b`,
      String.raw`\bironless\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+perlu\s+setrika\b`,
      String.raw`\btanpa\s+setrika\b`,
    ],
    'Kain diremas lalu dilepas kembali mulus; atau dipakai tanpa kerut',
    'Celana kusut berkerut',
    'Rekam kain diremas lalu dilepas, kembali mulus tanpa kerut',
    { labelPendukung: ['detail_bahan', 'model_memakai_celana'] },
  ],
  [
    'nyaman_dipakai',
    'Nyaman / enak dipakai',
    'nyaman,enak dipakai',
    'lunak',
    [String.raw`\bnyaman\b`, String.raw`\benak\s+dipakai\b`],
    'Model bergerak santai, duduk-berdiri mulus',
    'Ekspresi tidak nyaman',
    'Rekam model bergerak santai, duduk-berdiri mulus',
    { sensitifNegasi: true, labelPendukung: ['duduk_nyaman', 'gerak_aktif'] },
  ],
  [
    'tidak_gerah',
    'Tidak gerah / breathable',
    'tidak gerah,nggak gerah,breathable,menyerap keringat',
    'lunak',
    [
      String.raw`\b(?:tidak|nggak|ngga|gak|ga|anti)\s+gerah\b`,
      String.raw`\bbreathable\b`,
      String.raw`\bmenyerap\s+keringat\b`,
    ],
    'Aktivitas luar ruangan tetap santai',
    'Adegan kepanasan',
    'Rekam model beraktivitas di luar ruangan tetap santai',
    { labelPendukung: ['adem_sejuk', 'jalan_santai'] },
  ],
  [
    'awet_tahan_lama',
    'Awet / tahan lama',
    'awet,tahan lama,nggak gampang rusak',
    'lunak',
    [
      String.raw`\bawet\b`,
      String.raw`\btahan\s+lama\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+(?:gampang\s+|mudah\s+)?rusak\b`,
    ],
    'Jahitan/kain ditarik kuat, detail konstruksi kokoh',
    'Adegan kerusakan',
    'Rekam jahitan/kain ditarik kuat menunjukkan konstruksi kokoh',
    { sensitifNegasi: true, labelPendukung: ['detail_jahitan', 'detail_bahan'] },
  ],
  [
    'tidak_luntur',
    'Tidak luntur / warna awet',
    'tidak luntur,nggak gampang luntur,warna awet',
    'lunak',
    [
      String.raw`\b(?:tidak|nggak|ngga|gak|ga|anti)\s+(?:gampang\s+|mudah\s+)?luntur\b`,
      String.raw`\bwarna(?:nya)?\s+awet\b`,
    ],
    'Warna pekat jarak dekat, kain dicuci/dibilas bila ada',
    'Warna pudar',
    'Rekam warna kain pekat jarak dekat',
    { labelPendukung: ['detail_bahan'] },
  ],
]);

const CELANA_WARNA_VARIAN = kelompokEntri('celana', 'warna_varian', [
  [
    'warna_disebut',
    'Nama warna yang disebut',
    'hitam,navy,abu,krem,cokelat,putih,maroon,army',
    'keras',
    [],
    'Produk warna yang disebut, terlihat jelas dominan',
    'Warna lain yang bertentangan',
    'Rekam produk warna yang disebut, terlihat jelas dominan',
    { dinamis: 'warna', prioritas: 85 },
  ],
  [
    'pilihan_warna',
    'Pilihan warna / banyak warna',
    'pilihan warna,banyak warna,varian warna',
    'keras',
    [
      String.raw`\bpilihan\s+warna(?:nya)?\b`,
      String.raw`\bbanyak\s+warna\b`,
      String.raw`\bvarian\s+warna\b`,
      String.raw`\bberbagai\s+warna\b`,
      String.raw`\bwarna\s+lainnya\b`,
    ],
    'Beberapa warna dijejerkan/dipegang bergantian',
    'Satu warna saja tanpa konteks pilihan',
    'Rekam beberapa warna celana dijejerkan/dipegang bergantian',
    { labelPendukung: ['warna_disebut'] },
  ],
  [
    'ukuran_label',
    'Ukuran / size',
    'ukuran,size,nomor celana',
    'keras',
    [
      String.raw`\bukuran(?:nya)?\b`,
      String.raw`\bsize(?:nya)?\b`,
      String.raw`\bnomor\s+celana\b`,
      String.raw`\b[1-9]xl\b`,
    ],
    'Label ukuran terbaca atau rentang ukuran ditunjukkan',
    'Tanpa label/petunjuk ukuran',
    'Rekam label ukuran didekatkan sampai terbaca',
    { labelPendukung: ['ukuran_jumbo', 'kemasan_ditunjukkan'] },
  ],
  [
    'pilihan_model',
    'Pilihan model / varian',
    'pilihan model,varian model,dua varian',
    'lunak',
    [
      String.raw`\bpilihan\s+model(?:nya)?\b`,
      String.raw`\bvarian\s+model\b`,
      String.raw`\bmodel\s+lainnya\b`,
      String.raw`\bdua\s+varian\b`,
    ],
    'Dua model/varian dibandingkan berdampingan',
    'Satu model saja',
    'Rekam dua model/varian berdampingan untuk dibandingkan',
    { labelPendukung: ['pilihan_warna'] },
  ],
  [
    'warna_netral',
    'Warna netral / gampang dipadukan',
    'warna netral,gampang dipadukan,mix and match',
    'lunak',
    [
      String.raw`\bwarna(?:nya)?\s+netral\b`,
      String.raw`\b(?:gampang|mudah)\s+dipadukan\b`,
      String.raw`\bmix\s+and\s+match\b`,
    ],
    'Dipadukan dengan atasan berbeda / dipakai formal-santai',
    '—',
    'Rekam celana dipadukan dengan atasan berbeda',
    { labelPendukung: ['warna_disebut', 'model_memakai_celana'] },
  ],
]);

const CELANA_PEMAKAIAN = kelompokEntri('celana', 'pemakaian', [
  [
    'suasana_kantor_formal',
    'Kantor / formal / kerja',
    'kantor,ngantor,formal,buat kerja',
    'keras',
    [
      String.raw`\bkantor(?:nya)?\b`,
      String.raw`\bngantor\b`,
      String.raw`\bformal\b`,
      String.raw`\bbuat\s+kerja\b`,
      String.raw`\bkerja\s+formal\b`,
    ],
    'Model berpakaian rapi formal, suasana kantor/rapi',
    'Suasana santai rumah',
    'Rekam model berpakaian rapi formal, suasana kantor/rapi',
    { labelPendukung: ['model_memakai_celana', 'model_kaki_jenjang'] },
  ],
  [
    'jalan_santai',
    'Jalan / jalan-jalan / hangout',
    'jalan-jalan,hangout,berjalan,buat jalan',
    'keras',
    [
      String.raw`\bjalan-jalan\b`,
      String.raw`\bhangout\b`,
      String.raw`\bberjalan\b`,
      String.raw`\bbuat\s+jalan\b`,
    ],
    'Model berjalan santai di luar',
    'Diam di tempat',
    'Rekam model berjalan santai di luar ruangan',
    { labelPendukung: ['model_kaki_jenjang', 'gerak_aktif'] },
  ],
  [
    'duduk_nyaman',
    'Duduk lama',
    'duduk,duduk lama',
    'keras',
    [String.raw`\bduduk\b`],
    'Model duduk, celana tetap rapi/tidak menekan',
    'Berdiri saja',
    'Rekam model duduk, celana tetap rapi dan tidak menekan',
    { labelPendukung: ['anti_begah', 'nyaman_dipakai'] },
  ],
  [
    'berdiri_presentasi',
    'Berdiri / presentasi',
    'berdiri,presentasi',
    'lunak',
    [String.raw`\bberdiri\b`, String.raw`\bpresentasi\b`],
    'Model berdiri tegap full body',
    'Duduk',
    'Rekam model berdiri tegap full body',
    { labelPendukung: ['model_kaki_jenjang', 'model_memakai_celana'] },
  ],
  [
    'gerak_aktif',
    'Gerak / aktivitas / mobilitas',
    'bebas gerak,aktivitas,mobilitas,melangkah',
    'lunak',
    [
      String.raw`\bbebas\s+gerak\b`,
      String.raw`\bgerak\s+bebas\b`,
      String.raw`\baktivitas\b`,
      String.raw`\bmobilitas\b`,
      String.raw`\bmelangkah\b`,
      String.raw`\bnaik\s+tangga\b`,
    ],
    'Melangkah, naik tangga, bergerak aktif',
    'Statis',
    'Rekam model melangkah/naik tangga, bergerak aktif',
    { labelPendukung: ['jalan_santai', 'longgar_leluasa'] },
  ],
  [
    'acara_resmi',
    'Acara / kondangan / resmi',
    'kondangan,acara resmi,buat acara',
    'lunak',
    [
      String.raw`\bkondangan\b`,
      String.raw`\bacara\s+resmi\b`,
      String.raw`\bbuat\s+acara\b`,
    ],
    'Penampilan resmi lengkap',
    'Penampilan rumahan',
    'Rekam penampilan resmi lengkap memakai celana',
    { labelPendukung: ['suasana_kantor_formal', 'model_memakai_celana'] },
  ],
  [
    'dipakai_seharian',
    'Seharian / pagi sampai malam',
    'seharian,dari pagi sampai malam',
    'lunak',
    [
      String.raw`\bseharian\b`,
      String.raw`\bdari\s+pagi\s+sampai\s+malam\b`,
    ],
    'Rangkaian aktivitas berganti / cahaya berubah',
    'Satu pose diam',
    'Rekam rangkaian aktivitas berganti memakai celana yang sama',
    { labelPendukung: ['gerak_aktif', 'nyaman_dipakai'] },
  ],
  [
    'try_on_dipakai',
    'Dipakai / try on / cobain',
    'try on,cobain pakai,kita pakai',
    'keras',
    [
      String.raw`\btry\s*on\b`,
      String.raw`\bcobain\s+pakai\b`,
      String.raw`\bcoba\s+pakai\b`,
      String.raw`\bkita\s+pakai\b`,
      String.raw`\bdipakai\s+pertama\b`,
    ],
    'Proses memakai pertama: kaki masuk, ditarik, dirapikan',
    'Sudah terpasang tanpa proses',
    'Rekam proses memakai pertama: kaki masuk, celana ditarik dan dirapikan',
    { labelPendukung: ['model_memakai_celana', 'unboxing_dibuka'] },
  ],
]);

const CELANA_MASALAH = kelompokEntri('celana', 'masalah', [
  [
    'masalah_sempit_ketat',
    'Sempit / sesak / ketat (masalah)',
    'sempit,sesak,ketat',
    'keras',
    [String.raw`\bsempit\b`, String.raw`\bsesak\b`, String.raw`\bketat\b`],
    'Celana lama ketat, susah dikancingkan, ekspresi tidak nyaman',
    'Celana solusi yang longgar',
    'Rekam celana lama ketat, susah dikancingkan, ekspresi tidak nyaman',
  ],
  [
    'masalah_panas_gerah',
    'Panas / gerah (masalah)',
    'panas,gerah',
    'lunak',
    [String.raw`\bpanas\b`, String.raw`\bgerah\b`],
    'Kipas-kipas, keringat, ekspresi kepanasan',
    'Adegan adem santai',
    'Rekam ekspresi kepanasan / kipas-kipas karena celana lama',
  ],
  [
    'masalah_kusut',
    'Kusut / lecek (masalah)',
    'kusut,lecek,berkerut',
    'keras',
    [String.raw`\bkusut\b`, String.raw`\blecek\b`, String.raw`\bberkerut\b`],
    'Celana kusut berkerut ditunjukkan',
    'Celana mulus rapi',
    'Rekam celana lama kusut berkerut ditunjukkan ke kamera',
  ],
  [
    'masalah_cepat_rusak',
    'Cepat rusak / jahitan lepas / sobek (masalah)',
    'cepat rusak,jahitan lepas,sobek,gampang rusak',
    'keras',
    [
      String.raw`\bcepat\s+rusak\b`,
      String.raw`\bjahitan(?:nya)?\s+lepas\b`,
      String.raw`\bsobek\b`,
      String.raw`\b(?:gampang|mudah)\s+rusak\b`,
    ],
    'Jahitan lepas/sobek pada celana lama',
    'Konstruksi kokoh',
    'Rekam jahitan lepas/sobek pada celana lama',
  ],
  [
    'masalah_nerawang',
    'Nerawang / tembus (masalah)',
    'nerawang,tembus pandang,tembus cahaya',
    'keras',
    [
      String.raw`\bnerawang\b`,
      String.raw`\btembus\s+(?:pandang|cahaya)\b`,
    ],
    'Kain tembus cahaya',
    'Kain tebal',
    'Rekam kain celana lama tembus cahaya',
  ],
  [
    'masalah_ngatung',
    'Ngatung / kependekan (masalah)',
    'ngatung,kependekan,terlalu pendek',
    'keras',
    [
      String.raw`\bngatung\b`,
      String.raw`\bkependekan\b`,
      String.raw`\bterlalu\s+pendek\b`,
    ],
    'Ujung celana di atas mata kaki',
    'Panjang pas',
    'Rekam ujung celana lama di atas mata kaki (ngatung)',
  ],
  [
    'masalah_mahal',
    'Mahal (masalah)',
    'mahal,kemahalan,harga nggak masuk akal',
    'lunak',
    [
      String.raw`\bmahal\b`,
      String.raw`\bkemahalan\b`,
      String.raw`\bharga(?:nya)?\s+(?:tidak|nggak|ngga|gak|ga)\s+masuk\s+akal\b`,
    ],
    'Ekspresi kaget lihat harga / dompet kosong (bila ada)',
    'Adegan promo',
    'Rekam ekspresi kaget melihat harga celana lama',
  ],
]);

const CELANA_HARGA_CTA = kelompokEntri('celana', 'harga_cta', [
  [
    'harga_murah',
    'Murah / ramah kantong',
    'murah,ramah kantong,harga bersahabat,terjangkau',
    'lunak',
    [
      String.raw`\bmurah\b`,
      String.raw`\bramah\s+kantong\b`,
      String.raw`\bharga(?:nya)?\s+bersahabat\b`,
      String.raw`\bterjangkau\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+mahal\b`,
    ],
    'Produk keadaan terbaik + gestur ke keranjang; teks harga bila ada di footage',
    'Adegan masalah',
    'Rekam produk keadaan terbaik + gestur ke keranjang',
    { sensitifNegasi: true, labelPendukung: ['gestur_keranjang', 'diskon_promo'] },
  ],
  [
    'diskon_promo',
    'Diskon / promo / flash sale',
    'diskon,promo,potongan harga,flash sale',
    'lunak',
    [
      String.raw`\bdiskon(?:nya)?\b`,
      String.raw`\bpromo(?:nya)?\b`,
      String.raw`\bpotongan\s+harga\b`,
      String.raw`\bflash\s*sale\b`,
    ],
    'Produk terbaik + gestur keranjang, suasana urgensi',
    'Adegan santai tanpa arah CTA',
    'Rekam produk terbaik + gestur keranjang, suasana urgensi',
    { labelPendukung: ['gestur_keranjang', 'harga_murah'] },
  ],
  [
    'gestur_keranjang',
    'Keranjang kuning / kiri bawah',
    'keranjang kuning,keranjang kiri bawah,kiri bawah',
    'keras',
    [
      String.raw`\bkeranjang\s+kuning(?:\s+di)?(?:\s+kiri\s+bawah)?\b`,
      String.raw`\bkeranjang\s+kiri\s+bawah\b`,
      String.raw`\bkiri\s+bawah\b`,
      String.raw`\bkeranjang(?:nya)?\b`,
    ],
    'Tangan menunjuk/mengarahkan ke kiri bawah layar, produk terlihat',
    'Menunjuk arah lain',
    'Rekam tangan menunjuk ke kiri bawah layar, produk terlihat',
    { prioritas: 90, kunciSegmen: 'cta', labelPendukung: ['checkout_ambil'] },
  ],
  [
    'checkout_ambil',
    'Checkout / beli / order',
    'checkout,order,langsung beli,ambil sekarang',
    'keras',
    [
      String.raw`\bcheckout\b`,
      String.raw`\bcheck\s*out\b`,
      String.raw`\border\b`,
      String.raw`\blangsung\s+beli\b`,
      String.raw`\bambil\s+sekarang\b`,
      String.raw`\bsegera\s+ambil\b`,
    ],
    'Gestur klik/ambil, produk dipegang siap dikemas',
    'Adegan masalah/detail kain',
    'Rekam gestur klik/ambil, produk dipegang siap dikemas',
    { prioritas: 85, kunciSegmen: 'cta', labelPendukung: ['gestur_keranjang'] },
  ],
  [
    'stok_terbatas',
    'Stok terbatas / buruan',
    'stok terbatas,buruan,kehabisan',
    'lunak',
    [
      String.raw`\bstok(?:nya)?\s+terbatas\b`,
      String.raw`\bburuan\b`,
      String.raw`\bkehabisan\b`,
      String.raw`\bstok(?:nya)?\s+menipis\b`,
    ],
    'Produk ditunjukkan, gestur cepat/urgensi',
    'Adegan lambat santai',
    'Rekam produk ditunjukkan dengan gestur cepat/urgensi',
    { kunciSegmen: 'cta', labelPendukung: ['gestur_keranjang'] },
  ],
  [
    'gratis_ongkir_cod',
    'Gratis ongkir / COD',
    'gratis ongkir,cod,bayar di tempat',
    'lunak',
    [
      String.raw`\bgratis\s+ongkir\b`,
      String.raw`\bfree\s+ongkir\b`,
      String.raw`\bcod\b`,
      String.raw`\bbayar\s+di\s+tempat\b`,
    ],
    'Kemasan siap kirim / paket',
    '—',
    'Rekam kemasan siap kirim / paket',
    { kunciSegmen: 'cta', labelPendukung: ['kemasan_ditunjukkan'] },
  ],
  [
    'garansi_tukar',
    'Garansi / tukar ukuran',
    'garansi,tukar ukuran,bisa tukar',
    'lunak',
    [
      String.raw`\bgaransi(?:nya)?\b`,
      String.raw`\btukar\s+ukuran\b`,
      String.raw`\bbisa\s+tukar\b`,
      String.raw`\bretur\b`,
    ],
    'Kemasan/label, produk dipegang meyakinkan',
    '—',
    'Rekam kemasan/label, produk dipegang meyakinkan',
    { labelPendukung: ['kemasan_ditunjukkan', 'original_berlabel'] },
  ],
  [
    'link_bio_komen',
    'Link di bio / komen / DM',
    'link di bio,komen,dm',
    'keras',
    [
      String.raw`\blink(?:-nya|nya)?\s+di\s+bio\b`,
      String.raw`\blink\s+bio\b`,
      String.raw`\bkomen\b`,
      String.raw`\bdm\b`,
    ],
    'Gestur menunjuk bawah/komentar',
    'Menunjuk keranjang (beda tujuan)',
    'Rekam gestur menunjuk bawah/komentar',
    { kunciSegmen: 'cta', labelPendukung: ['gestur_keranjang'] },
  ],
]);

/* ------------------------------------------------------------------ */
/* Kamus ringkas kategori lain (46 entri) + Hook/emosi (10 entri)     */
/* ------------------------------------------------------------------ */

const PAKAIAN_UMUM = kelompokEntri('pakaian_umum', 'umum', [
  [
    'kemasan_utuh_bermerek',
    'Merek / kemasan plastik berlabel',
    'nama merek,kemasan plastik berlabel',
    'keras',
    [...POLA_SEBUT_MEREK, ...POLA_SOLUSI_SPILL],
    'Kemasan utuh bermerek: pakaian terlipat dalam plastik berlabel merek terbaca, baru mau dibuka',
    'Produk sudah dipakai model; kemasan tanpa tulisan merek terbaca',
    'Rekam pakaian terlipat dalam plastik berlabel merek terbaca, baru mau dibuka',
    { dinamis: 'merek', kunciSegmen: 'reveal', labelPendukung: PENDUKUNG_MEREK },
  ],
  [
    'detail_bahan',
    'Bahan / tekstur',
    'bahan,kain,tekstur',
    'keras',
    [
      String.raw`\bbahan(?:nya)?\b`,
      String.raw`\bkain(?:nya)?\b`,
      String.raw`\btekstur(?:nya)?\b`,
    ],
    'Close-up kain diraba/di-usap jarak dekat',
    'Model jauh tanpa detail kain',
    'Rekam close-up kain diraba jarak dekat',
    { prioritas: 85, labelPendukung: ['detail_tekstur', 'motif_corak'] },
  ],
  [
    'motif_corak',
    'Motif / corak / printing',
    'motif,corak,printing',
    'keras',
    [
      String.raw`\bmotif(?:nya)?\b`,
      String.raw`\bcorak(?:nya)?\b`,
      String.raw`\bprinting(?:nya)?\b`,
    ],
    'Motif terlihat jelas jarak dekat',
    'Motif tidak terlihat/terpotong',
    'Rekam motif pakaian jarak dekat, terlihat jelas',
    { labelPendukung: ['detail_bahan'] },
  ],
  [
    'detail_lengan_krah',
    'Lengan / krah / kancing depan',
    'lengan,krah,kerah,kancing depan',
    'keras',
    [
      String.raw`\blengan(?:nya)?\b`,
      String.raw`\bk(?:e)?rah(?:nya)?\b`,
      String.raw`\bkancing\s+depan\b`,
    ],
    'Detail bagian yang disebut (lengan/krah/kancing depan) jarak dekat',
    'Bagian lain yang tidak disebut',
    'Rekam detail lengan/krah/kancing depan jarak dekat',
    { labelPendukung: ['detail_bahan', 'detail_jahitan'] },
  ],
  [
    'kain_jatuh_tidak_nerawang',
    'Jatuh / flowy, tidak nerawang',
    'jatuhnya bagus,flowy,tidak nerawang',
    'keras',
    [
      String.raw`\bflowy\b`,
      String.raw`\bjatuh(?:nya)?\s+(?:bagus|flowy|lemas|di\s+badan)\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga|anti)\s+nerawang\b`,
    ],
    'Kibasan kain menunjukkan jatuhnya / kain direntangkan ke cahaya tidak tembus',
    'Kain kaku atau tembus cahaya',
    'Rekam kibasan kain / kain direntangkan ke cahaya, tidak nerawang',
    { labelBukti: ['kain_jatuh_flowy', 'tidak_nerawang'], labelPendukung: ['detail_bahan'] },
  ],
  [
    'syari_menutup_dada',
    "Syar'i / menutup dada",
    "syar'i,menutup dada,hijab panjang",
    'keras',
    [
      String.raw`\bsyar'?i\b`,
      String.raw`\bmenutup\s+dada\b`,
      String.raw`\bmenutupi\s+dada\b`,
    ],
    'Model memakai, cakupan dada terlihat jelas',
    'Cakupan tidak terlihat',
    "Rekam model memakai hijab/gamis, cakupan dada terlihat",
    { labelPendukung: ['model_memakai_celana'] },
  ],
  [
    'adem_sejuk',
    'Adem / tidak gerah',
    'adem,sejuk,tidak gerah',
    'lunak',
    [
      String.raw`\badem\b`,
      String.raw`\bsejuk\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga|anti)\s+gerah\b`,
    ],
    'Kain berkibar/dikibas, model santai',
    'Model berkeringat/kepanasan',
    'Rekam kain dikibas ringan, model santai',
    { sensitifNegasi: true, labelPendukung: ['kain_jatuh_flowy', 'tidak_gerah'] },
  ],
  [
    'warna_disebut',
    'Warna / varian yang disebut',
    'hitam,navy,abu,krem,cokelat,putih,maroon,army',
    'keras',
    [
      String.raw`\bpilihan\s+warna(?:nya)?\b`,
      String.raw`\bbanyak\s+warna\b`,
      String.raw`\bvarian\s+warna\b`,
    ],
    'Warna yang disebut terlihat jelas dominan / beberapa warna dijejerkan',
    'Warna lain yang bertentangan',
    'Rekam produk warna yang disebut, terlihat jelas dominan',
    { dinamis: 'warna', prioritas: 85, labelPendukung: ['pilihan_warna'] },
  ],
]);

const ELEKTRONIK = kelompokEntri('elektronik', 'umum', [
  [
    'kemasan_box_bermerek',
    'Merek / box / kotak utuh',
    'nama merek,box,kotak,segel',
    'keras',
    [...POLA_SEBUT_MEREK, ...POLA_SOLUSI_SPILL],
    'Box/kotak utuh bermerek terbaca, segel utuh, baru mau dibuka',
    'Unit sudah dipakai tanpa box; box tanpa merek terbaca',
    'Rekam box utuh bermerek terbaca, segel utuh, baru mau dibuka',
    {
      dinamis: 'merek',
      kunciSegmen: 'reveal',
      labelBukti: ['kemasan_utuh_bermerek'],
      labelPendukung: PENDUKUNG_MEREK,
    },
  ],
  [
    'unboxing_buka_segel',
    'Unboxing / buka segel',
    'unboxing,buka segel',
    'keras',
    [
      String.raw`\bunboxing\b`,
      String.raw`\bunbox\b`,
      String.raw`\bbuka\s+segel(?:nya)?\b`,
    ],
    'Segel dibuka, unit pertama dikeluarkan dari box',
    'Unit sudah terpasang/dipakai lama',
    'Rekam segel box dibuka, unit pertama dikeluarkan',
    { labelBukti: ['unboxing_dibuka'], labelPendukung: ['kemasan_box_bermerek'] },
  ],
  [
    'layar_display',
    'Layar / display / refresh rate',
    'layar,display,refresh rate',
    'keras',
    [
      String.raw`\blayar(?:nya)?\b`,
      String.raw`\bdisplay(?:nya)?\b`,
      String.raw`\brefresh\s*rate\b`,
    ],
    'Layar menyala, scroll mulus jarak dekat',
    'Layar mati / unit dari jauh',
    'Rekam layar menyala, scroll mulus jarak dekat',
    { labelPendukung: ['chipset_performa'] },
  ],
  [
    'kamera_hasil',
    'Kamera / foto / video',
    'kamera,foto,video,hasil jepretan',
    'keras',
    [
      String.raw`\bkamera(?:nya)?\b`,
      String.raw`\bhasil\s+(?:foto|jepretan|video)\b`,
      String.raw`\bjepretan(?:nya)?\b`,
    ],
    'Hasil jepretan ditunjukkan / lensa close-up',
    'Unit tanpa hasil kamera',
    'Rekam hasil jepretan ditunjukkan / lensa close-up',
    { labelPendukung: ['layar_display'] },
  ],
  [
    'baterai_cas',
    'Baterai / cas cepat',
    'baterai,cas cepat,fast charging',
    'keras',
    [
      String.raw`\bbaterai(?:nya)?\b`,
      String.raw`\bcas\s+cepat\b`,
      String.raw`\bfast\s*charging\b`,
      String.raw`\bcharging\b`,
    ],
    'Ikon baterai/pengisian, kabel cas tercolok',
    'Unit tanpa indikator baterai',
    'Rekam ikon pengisian baterai, kabel cas tercolok',
    { labelPendukung: ['layar_display'] },
  ],
  [
    'speaker_suara',
    'Speaker / suara',
    'speaker,suara,audio',
    'lunak',
    [String.raw`\bspeaker(?:nya)?\b`, String.raw`\bsuara(?:nya)?\b`],
    'Speaker close-up, gelombang/volume ditunjukkan',
    'Unit diam tanpa konteks suara',
    'Rekam speaker close-up saat memutar suara',
    { labelPendukung: ['layar_display'] },
  ],
  [
    'chipset_performa',
    'Chipset / performa / gaming',
    'chipset,performa,gaming,prosesor',
    'lunak',
    [
      String.raw`\bchipset(?:nya)?\b`,
      String.raw`\bperforma(?:nya)?\b`,
      String.raw`\bgaming\b`,
      String.raw`\bprosesor(?:nya)?\b`,
    ],
    'Gameplay mulus di layar',
    'Layar diam/menu',
    'Rekam gameplay mulus di layar',
    { labelPendukung: ['layar_display'] },
  ],
  [
    'memori_penyimpanan',
    'Memori / RAM / penyimpanan',
    'memori,ram,penyimpanan,storage',
    'keras',
    [
      String.raw`\bmemori(?:nya)?\b`,
      String.raw`\bram\b`,
      String.raw`\bpenyimpanan(?:nya)?\b`,
      String.raw`\bstorage\b`,
    ],
    'Layar pengaturan/spesifikasi memori ditunjukkan',
    'Unit tanpa layar spesifikasi',
    'Rekam layar pengaturan/spesifikasi memori',
    { labelPendukung: ['layar_display'] },
  ],
  [
    'desain_tipis_ringan',
    'Desain / tipis / ringan',
    'desain,tipis,ringan',
    'lunak',
    [
      String.raw`\bdesain(?:nya)?\b`,
      String.raw`\btipis\b`,
      String.raw`\bringan\b`,
    ],
    'Unit dipegang diputar, profil samping terlihat',
    'Unit diam dari depan saja',
    'Rekam unit dipegang diputar, profil samping terlihat',
    { sensitifNegasi: true },
  ],
  [
    'tahan_air',
    'Tahan air / IP rating',
    'tahan air,ip rating,anti air',
    'keras',
    [
      String.raw`\btahan\s+air\b`,
      String.raw`\bip\s*rating\b`,
      String.raw`\banti\s+air\b`,
      String.raw`\bwaterproof\b`,
    ],
    'Unit kena cipratan air (bila footage ada)',
    'Unit kering tanpa bukti',
    'Rekam unit kena cipratan air',
  ],
  [
    'garansi_resmi',
    'Garansi resmi',
    'garansi resmi,garansi',
    'lunak',
    [String.raw`\bgaransi\s+resmi\b`, String.raw`\bgaransi(?:nya)?\b`],
    'Kartu garansi/box berlabel resmi terbaca',
    'Unit polos tanpa label',
    'Rekam kartu garansi/box berlabel resmi terbaca',
    { labelBukti: ['garansi_tukar'], labelPendukung: ['kemasan_box_bermerek'] },
  ],
  [
    'harga_promo_keranjang',
    'Harga / promo / keranjang',
    'harga,promo,diskon,keranjang kuning',
    'keras',
    [
      String.raw`\bkeranjang\s+kuning(?:\s+di)?(?:\s+kiri\s+bawah)?\b`,
      String.raw`\bkiri\s+bawah\b`,
      String.raw`\bdiskon(?:nya)?\b`,
      String.raw`\bpromo(?:nya)?\b`,
      String.raw`\bcheckout\b`,
    ],
    'Unit keadaan terbaik + gestur keranjang kiri bawah',
    'Adegan masalah/detail tanpa arah CTA',
    'Rekam unit keadaan terbaik + gestur ke keranjang kiri bawah',
    {
      prioritas: 90,
      kunciSegmen: 'cta',
      labelBukti: ['gestur_keranjang'],
      labelPendukung: ['diskon_promo', 'checkout_ambil'],
    },
  ],
]);

const SKINCARE = kelompokEntri('skincare', 'umum', [
  [
    'kemasan_botol_bermerek',
    'Merek / kemasan botol',
    'nama merek,botol,kemasan',
    'keras',
    [...POLA_SEBUT_MEREK, ...POLA_SOLUSI_SPILL],
    'Botol/kotak bermerek terbaca dipegang, baru pertama ditunjukkan',
    'Produk tanpa identitas merek',
    'Rekam botol/kotak bermerek terbaca dipegang ke kamera',
    {
      dinamis: 'merek',
      kunciSegmen: 'reveal',
      labelBukti: ['kemasan_utuh_bermerek'],
      labelPendukung: PENDUKUNG_MEREK,
    },
  ],
  [
    'tekstur_skincare',
    'Tekstur / konsistensi',
    'tekstur,konsistensi',
    'keras',
    [String.raw`\btekstur(?:nya)?\b`, String.raw`\bkonsistensi(?:nya)?\b`],
    'Produk dituang/dioles menunjukkan tekstur jarak dekat',
    'Botol tertutup dari jauh',
    'Rekam produk dituang/dioles menunjukkan tekstur',
    { labelPendukung: ['aplikasi_cara_pakai'] },
  ],
  [
    'aplikasi_cara_pakai',
    'Aplikasi / cara pakai',
    'cara pakai,dioles,dipakai',
    'keras',
    [
      String.raw`\bcara\s+pakai(?:nya)?\b`,
      String.raw`\bdioles(?:kan)?\b`,
      String.raw`\bcara\s+menggunakan\b`,
    ],
    'Dioles ke kulit langkah demi langkah',
    'Produk diam tanpa pemakaian',
    'Rekam produk dioles ke kulit langkah demi langkah',
    { labelPendukung: ['tekstur_skincare'] },
  ],
  [
    'meresap_tidak_lengket',
    'Meresap / tidak lengket',
    'meresap,tidak lengket,cepat meresap',
    'lunak',
    [
      String.raw`\bmeresap\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+lengket\b`,
    ],
    'Kulit sesudah oles, ditepuk tidak lengket',
    'Kulit berminyak/lengket',
    'Rekam kulit sesudah oles ditepuk, tidak lengket',
    { labelPendukung: ['aplikasi_cara_pakai'] },
  ],
  [
    'kulit_cerah_glowing',
    'Cerah / glowing',
    'cerah,glowing,bersinar',
    'lunak',
    [String.raw`\bcerah\b`, String.raw`\bglowing\b`, String.raw`\bbersinar\b`],
    'Wajah/kulit sesudah pemakaian bercahaya',
    'Kulit kusam',
    'Rekam wajah/kulit sesudah pemakaian bercahaya',
    { sensitifNegasi: true, labelPendukung: ['sebelum_sesudah'] },
  ],
  [
    'sebelum_sesudah',
    'Sebelum–sesudah / before after',
    'sebelum sesudah,before after,before-after',
    'keras',
    [
      String.raw`\bbefore\s*-?\s*after\b`,
      String.raw`\bsebelum\s+dan\s+sesudah\b`,
      String.raw`\bsebelum\s*-?\s*sesudah\b`,
    ],
    'Dua keadaan dibandingkan berurutan',
    'Satu keadaan saja',
    'Rekam dua keadaan kulit dibandingkan berurutan',
    { labelPendukung: ['kulit_cerah_glowing'] },
  ],
  [
    'masalah_kulit',
    'Jerawat / flek / kusam (masalah)',
    'jerawat,flek,kusam,bruntusan',
    'keras',
    [
      String.raw`\bjerawat(?:an)?\b`,
      String.raw`\bflek\b`,
      String.raw`\bkusam\b`,
      String.raw`\bbruntusan\b`,
    ],
    'Kondisi kulit bermasalah, hanya di segmen masalah',
    'Kulit mulus hasil akhir',
    'Rekam kondisi kulit bermasalah untuk segmen masalah',
    { masalah: true, kunciSegmen: 'masalah' },
  ],
  [
    'kandungan_aktif',
    'Kandungan aktif',
    'niacinamide,retinol,vitamin c,kandungan',
    'keras',
    [
      String.raw`\bniacinamide\b`,
      String.raw`\bretinol\b`,
      String.raw`\bvitamin\s*c\b`,
      String.raw`\bkandungan(?:nya)?\b`,
      String.raw`\bhyaluronic\b`,
      String.raw`\bceramide\b`,
    ],
    'Label kandungan terbaca / tetesan serum jarak dekat',
    'Botol tanpa label terbaca',
    'Rekam label kandungan terbaca / tetesan serum',
    { labelPendukung: ['tekstur_skincare', 'kemasan_botol_bermerek'] },
  ],
  [
    'bpom_aman_halal',
    'BPOM / aman / halal',
    'bpom,halal,aman',
    'keras',
    [String.raw`\bbpom\b`, String.raw`\bhalal\b`, String.raw`\bsudah\s+bpom\b`],
    'Label BPOM/halal pada kemasan terbaca',
    'Kemasan tanpa label terbaca',
    'Rekam label BPOM/halal pada kemasan terbaca',
    { labelPendukung: ['kemasan_botol_bermerek', 'original_berlabel'] },
  ],
  [
    'wangi_aroma',
    'Wangi / aroma',
    'wangi,aroma,harum',
    'lunak',
    [String.raw`\bwangi(?:nya)?\b`, String.raw`\baroma(?:nya)?\b`, String.raw`\bharum\b`],
    'Produk dicium, ekspresi menikmati',
    'Produk diam tanpa reaksi',
    'Rekam produk dicium, ekspresi menikmati aromanya',
    { sensitifNegasi: true },
  ],
]);

const SEPATU_TAS = kelompokEntri('sepatu_tas', 'umum', [
  [
    'kemasan_box_dustbag_bermerek',
    'Merek / box sepatu / dust bag tas',
    'nama merek,box,dust bag',
    'keras',
    [...POLA_SEBUT_MEREK, ...POLA_SOLUSI_SPILL],
    'Box/dust bag bermerek terbaca, produk pertama dikeluarkan',
    'Produk sudah dipakai tanpa identitas',
    'Rekam box/dust bag bermerek, produk pertama dikeluarkan',
    {
      dinamis: 'merek',
      kunciSegmen: 'reveal',
      labelBukti: ['kemasan_utuh_bermerek', 'kemasan_box_bermerek'],
      labelPendukung: PENDUKUNG_MEREK,
    },
  ],
  [
    'sol_empuk',
    'Sol / alas / empuk',
    'sol,alas,empuk',
    'keras',
    [String.raw`\bsol(?:nya)?\b`, String.raw`\balas(?:nya)?\b`, String.raw`\bempuk\b`],
    'Sol ditekan/ditekuk, close-up alas',
    'Sepatu dari atas saja',
    'Rekam sol ditekan/ditekuk, close-up alas',
  ],
  [
    'jahitan_lem_rapi',
    'Jahitan / lem / rapi',
    'jahitan,lem,rapi',
    'keras',
    [String.raw`\bjahitan(?:nya)?\b`, String.raw`\blem(?:nya)?\b`],
    'Close-up sambungan jahitan/lem',
    'Produk dari jauh',
    'Rekam close-up sambungan jahitan/lem',
    { labelBukti: ['detail_jahitan'] },
  ],
  [
    'dipakai_jalan_nyaman',
    'Dipakai jalan / nyaman',
    'dipakai jalan,nyaman,langkah ringan',
    'lunak',
    [
      String.raw`\bdipakai\s+jalan\b`,
      String.raw`\bnyaman\b`,
      String.raw`\blangkah(?:nya)?\s+ringan\b`,
    ],
    'Kaki berjalan, langkah ringan',
    'Produk diam',
    'Rekam kaki berjalan memakai sepatu, langkah ringan',
    { sensitifNegasi: true, labelBukti: ['jalan_santai', 'nyaman_dipakai'] },
  ],
  [
    'muat_kompartemen',
    'Muat banyak / kompartemen',
    'muat banyak,kompartemen,muat',
    'keras',
    [
      String.raw`\bmuat\s+banyak\b`,
      String.raw`\bkompartemen(?:nya)?\b`,
      String.raw`\bmuat\b`,
    ],
    'Barang dimasukkan satu per satu ke tas',
    'Tas kosong tertutup',
    'Rekam barang dimasukkan satu per satu ke tas',
  ],
  [
    'resleting_tali_strap',
    'Resleting / tali / strap',
    'resleting,sleting,tali,strap',
    'keras',
    [
      String.raw`\bresleting(?:nya)?\b`,
      String.raw`\bsleting(?:nya)?\b`,
      String.raw`\bstrap(?:nya)?\b`,
      String.raw`\btali(?:nya)?\b`,
    ],
    'Detail resleting/tali dibuka-tutup/ditarik jarak dekat',
    'Detail tidak terlihat',
    'Rekam resleting/strap dibuka-tutup/ditarik jarak dekat',
    { labelBukti: ['resleting_ditunjukkan'] },
  ],
  [
    'anti_air',
    'Anti air / waterproof',
    'anti air,waterproof,tahan air',
    'keras',
    [
      String.raw`\banti\s+air\b`,
      String.raw`\bwaterproof\b`,
      String.raw`\btahan\s+air\b`,
    ],
    'Air dituang mengalir di permukaan produk',
    'Produk kering tanpa bukti',
    'Rekam air dituang mengalir di permukaan produk',
    { labelBukti: ['tahan_air'] },
  ],
  [
    'warna_ukuran_disebut',
    'Warna / varian ukuran yang disebut',
    'warna,ukuran,size',
    'keras',
    [
      String.raw`\bukuran(?:nya)?\b`,
      String.raw`\bsize(?:nya)?\b`,
      String.raw`\bpilihan\s+warna(?:nya)?\b`,
    ],
    'Warna/ukuran yang disebut terlihat jelas',
    'Warna/ukuran lain yang bertentangan',
    'Rekam produk warna/ukuran yang disebut, terlihat jelas',
    { dinamis: 'warna', prioritas: 85, labelPendukung: ['ukuran_label', 'pilihan_warna'] },
  ],
]);

const DAPUR = kelompokEntri('dapur', 'umum', [
  [
    'kemasan_utuh_bermerek',
    'Merek / kemasan utuh',
    'nama merek,kemasan',
    'keras',
    [...POLA_SEBUT_MEREK, ...POLA_SOLUSI_SPILL],
    'Kemasan bermerek utuh terbaca, baru pertama ditunjukkan',
    'Alat sudah dipakai tanpa identitas',
    'Rekam kemasan bermerek utuh terbaca',
    { dinamis: 'merek', kunciSegmen: 'reveal', labelPendukung: PENDUKUNG_MEREK },
  ],
  [
    'fungsi_utama_alat',
    'Fungsi utama alat',
    'memotong,memblender,menyapu,menggoreng,merebus',
    'keras',
    [
      String.raw`\bmemotong\b`,
      String.raw`\bmemblender\b`,
      String.raw`\bmenyapu\b`,
      String.raw`\bmenggoreng\b`,
      String.raw`\bmerebus\b`,
      String.raw`\bmengiris\b`,
      String.raw`\bmemasak\b`,
    ],
    'Alat bekerja pada tugas utamanya',
    'Alat diam tanpa bekerja',
    'Rekam alat bekerja pada tugas utamanya',
  ],
  [
    'cepat_praktis',
    'Cepat / praktis / hemat waktu',
    'cepat,praktis,hemat waktu',
    'lunak',
    [
      String.raw`\bcepat\b`,
      String.raw`\bpraktis\b`,
      String.raw`\bhemat\s+waktu\b`,
    ],
    'Proses selesai dalam hitungan detik ditunjukkan',
    'Proses lambat/tidak selesai',
    'Rekam proses selesai dalam hitungan detik',
    { sensitifNegasi: true, labelPendukung: ['fungsi_utama_alat'] },
  ],
  [
    'mudah_dibersihkan',
    'Mudah dibersihkan',
    'mudah dibersihkan,gampang dicuci,tinggal bilas',
    'keras',
    [
      String.raw`\bmudah\s+dibersihkan\b`,
      String.raw`\bgampang\s+dicuci\b`,
      String.raw`\btinggal\s+bilas\b`,
      String.raw`\bmudah\s+dicuci\b`,
    ],
    'Dibilas/dilap langsung bersih',
    'Alat kotor dibiarkan',
    'Rekam alat dibilas/dilap langsung bersih',
  ],
  [
    'kapasitas_besar',
    'Kapasitas besar / muat banyak',
    'kapasitas besar,muat banyak,kapasitas',
    'keras',
    [
      String.raw`\bkapasitas(?:nya)?\s+besar\b`,
      String.raw`\bmuat\s+banyak\b`,
      String.raw`\bkapasitas(?:nya)?\b`,
    ],
    'Diisi penuh ditunjukkan',
    'Alat kosong',
    'Rekam alat diisi penuh menunjukkan kapasitas',
    { labelBukti: ['muat_kompartemen'] },
  ],
  [
    'aman_dipegang',
    'Aman / tidak panas dipegang',
    'aman,tidak panas dipegang,anti panas',
    'lunak',
    [
      String.raw`\baman\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+panas\s+dipegang\b`,
      String.raw`\banti\s+panas\b`,
    ],
    'Tangan memegang saat alat bekerja',
    'Alat tidak disentuh saat bekerja',
    'Rekam tangan memegang alat saat bekerja',
    { sensitifNegasi: true, labelPendukung: ['fungsi_utama_alat'] },
  ],
  [
    'hemat_listrik',
    'Hemat listrik',
    'hemat listrik,daya kecil,watt kecil',
    'lunak',
    [
      String.raw`\bhemat\s+listrik\b`,
      String.raw`\bdaya(?:nya)?\s+kecil\b`,
      String.raw`\bwatt(?:nya)?\s+kecil\b`,
    ],
    'Label daya / pemakaian ditunjukkan',
    'Tanpa label daya',
    'Rekam label daya alat terbaca',
  ],
  [
    'sebelum_sesudah_bersih',
    'Sebelum–sesudah kotor ke bersih',
    'sebelum sesudah,kotor jadi bersih',
    'keras',
    [
      String.raw`\bbefore\s*-?\s*after\b`,
      String.raw`\bsebelum\s*-?\s*sesudah\b`,
      String.raw`\bkotor\s+jadi\s+bersih\b`,
    ],
    'Dua keadaan (kotor → bersih) dibandingkan berurutan',
    'Satu keadaan saja',
    'Rekam keadaan kotor lalu bersih dibandingkan berurutan',
    { labelBukti: ['sebelum_sesudah'] },
  ],
]);

const HOOK_EMOSI = kelompokEntri('hook', 'emosi_retensi', [
  [
    'hook_jangan_skip',
    'Jangan skip / stop scroll',
    'jangan skip,stop scroll,tunggu dulu',
    'lunak',
    [
      String.raw`\bjangan\s+(?:di-?)?skip\b`,
      String.raw`\bstop\s+scroll\b`,
      String.raw`\btunggu\s+dulu\b`,
      String.raw`\bjangan\s+scroll\b`,
    ],
    'Momen paling mengejutkan/kuat dari footage, gerakan menuju puncak',
    'Adegan kosong/buram/ekor',
    'Pakai momen terkuat footage di 1–2 detik pertama',
  ],
  [
    'hook_ternyata_kaget',
    'Ternyata / nggak nyangka / kaget',
    'ternyata,nggak nyangka,kaget',
    'lunak',
    [
      String.raw`\bternyata\b`,
      String.raw`\b(?:tidak|nggak|ngga|gak|ga)\s+nyangka\b`,
      String.raw`\bkaget\b`,
    ],
    'Ekspresi kaget / hasil tak terduga ditunjukkan',
    'Adegan datar tanpa reaksi',
    'Rekam ekspresi kaget / hasil tak terduga',
  ],
  [
    'hook_penasaran_rahasia',
    'Penasaran / rahasia / trik',
    'penasaran,rahasia,trik',
    'lunak',
    [String.raw`\bpenasaran\b`, String.raw`\brahasia(?:nya)?\b`, String.raw`\btrik(?:nya)?\b`],
    'Detail misterius setengah terlihat, belum dibuka penuh',
    'Reveal penuh dibocorkan di Hook',
    'Rekam detail setengah terlihat, belum dibuka penuh',
  ],
  [
    'hook_masalah_umum',
    'Masalah umum yang relatable',
    'masalahnya,sering ngalamin,capek sama',
    'lunak',
    [
      String.raw`\bmasalahnya\b`,
      String.raw`\bsering\s+ngalamin\b`,
      String.raw`\bpernah\s+ngalamin\b`,
      String.raw`\bcapek\s+sama\b`,
    ],
    'Situasi masalah yang relatable (lihat kata kunci masalah)',
    'Adegan solusi di Hook masalah',
    'Rekam situasi masalah yang relatable',
  ],
  [
    'hook_identitas',
    'Identitas target audiens',
    'buat kamu yang,cowok kantoran,wajib tahu',
    'lunak',
    [
      String.raw`\bbuat\s+(?:kamu|kalian)\s+yang\b`,
      String.raw`\b(?:cowok|cewek|pria|wanita)\s+kantoran\b`,
      String.raw`\bwajib\s+tahu\b`,
      String.raw`\bkhusus\s+buat\b`,
      String.raw`\bbuat\s+yang\b`,
    ],
    'Model sesuai target audiens tampil percaya diri',
    'Model tidak sesuai target',
    'Rekam model sesuai target audiens tampil percaya diri',
  ],
  [
    'hook_janji_hasil',
    'Janji hasil / payoff teaser',
    'auto rapi,hasil akhirnya,payoff',
    'lunak',
    [
      String.raw`\bauto\s+\w+\b`,
      String.raw`\bhasil\s+akhirnya\b`,
      String.raw`\bpayoff\b`,
    ],
    'Hasil akhir terbaik sekilas (payoff teaser), bukan kemasan reveal',
    'Kemasan reveal dipakai di Hook',
    'Pakai adegan hasil akhir terbaik sekilas sebagai teaser',
  ],
  [
    'hook_perbandingan',
    'Perbandingan eksplisit',
    'dibandingkan,versus,yang mahal vs yang ini',
    'keras',
    [
      String.raw`\bdibandingkan\b`,
      String.raw`\bversus\b`,
      String.raw`\bvs\b`,
      String.raw`\bperbandingan\b`,
      String.raw`\blebih\s+bagus\s+dari\b`,
    ],
    'Dua produk/keadaan berdampingan dibandingkan',
    'Satu produk saja',
    'Rekam dua produk/keadaan berdampingan',
    { labelBukti: ['sebelum_sesudah'] },
  ],
  [
    'hook_angka',
    'Angka / hitungan',
    '3 alasan,2 detik,tiga cara',
    'lunak',
    [
      String.raw`\b\d+\s*(?:alasan|detik|cara|tips|keunggulan)\b`,
      String.raw`\b(?:dua|tiga|empat|lima)\s+(?:alasan|cara|tips|keunggulan)\b`,
    ],
    'Gerakan menghitung / momen cepat berurutan sinkron hitungan VO',
    'Adegan diam tanpa hitungan',
    'Rekam gerakan menghitung sinkron dengan VO',
  ],
  [
    'hook_transisi',
    'Transisi penanda cut',
    'nah,yang paling penting,selanjutnya',
    'lunak',
    [
      String.raw`(?:^|[,.\s])nah\b`,
      String.raw`\byang\s+paling\s+penting\b`,
      String.raw`\bselanjutnya\b`,
    ],
    'Pergantian sudut/skala yang tegas, bukan adegan kosong',
    'Adegan kosong/buram',
    'Gunakan pergantian sudut/skala tegas sebagai penanda cut',
  ],
  [
    'hook_penutup_retensi',
    'Penutup retensi',
    'yang terakhir paling penting,tonton sampai habis',
    'lunak',
    [
      String.raw`\byang\s+terakhir\b`,
      String.raw`\btonton\s+sampai\s+habis\b`,
      String.raw`\bsampai\s+akhir\b`,
      String.raw`\bjangan\s+sampai\s+ketinggalan\b`,
    ],
    'Momen terbaik disimpan untuk akhir, diantisipasi',
    'Shot terbaik habis di tengah',
    'Simpan momen terbaik untuk akhir video',
  ],
]);

/** Seluruh kamus terstruktur (123 entri sesuai dokumen). */
export const DAFTAR_ENTRI_KATA_KUNCI: EntriKataKunci[] = [
  ...CELANA_MEREK_KEMASAN,
  ...CELANA_BAHAN,
  ...CELANA_KONSTRUKSI,
  ...CELANA_POTONGAN_FIT,
  ...CELANA_KENYAMANAN,
  ...CELANA_WARNA_VARIAN,
  ...CELANA_PEMAKAIAN,
  ...CELANA_MASALAH,
  ...CELANA_HARGA_CTA,
  ...PAKAIAN_UMUM,
  ...ELEKTRONIK,
  ...SKINCARE,
  ...SEPATU_TAS,
  ...DAPUR,
  ...HOOK_EMOSI,
];

export function kamusKataKunciPerKategori(
  kategori: KategoriKataKunci
): EntriKataKunci[] {
  return DAFTAR_ENTRI_KATA_KUNCI.filter((e) => e.kategori === kategori);
}

export function hitungEntriPerKategori(): Record<KategoriKataKunci, number> {
  const hasil: Record<KategoriKataKunci, number> = {
    celana: 0,
    pakaian_umum: 0,
    elektronik: 0,
    skincare: 0,
    sepatu_tas: 0,
    dapur: 0,
    hook: 0,
  };
  for (const entri of DAFTAR_ENTRI_KATA_KUNCI) hasil[entri.kategori] += 1;
  return hasil;
}

export function cariEntriKataKunci(
  id: string | null | undefined,
  kategori?: KategoriKataKunci | null
): EntriKataKunci | null {
  if (!id) return null;
  const kandidat = DAFTAR_ENTRI_KATA_KUNCI.filter((e) => e.id === id);
  if (kandidat.length === 0) return null;
  if (kategori) {
    return kandidat.find((e) => e.kategori === kategori) ?? kandidat[0];
  }
  return kandidat[0];
}

/** Normalisasi kategori bebas dari brief menjadi kategori kamus. */
export function normalisasiKategoriKataKunci(
  raw: string | null | undefined
): KategoriKataKunci {
  const teks = (raw ?? '').toLowerCase();
  if (
    /handphone|smartphone|elektronik|gadget|\bhp\b|ponsel|laptop|tablet/.test(
      teks
    )
  ) {
    return 'elektronik';
  }
  if (/skincare|kecantikan|serum|kosmetik|makeup|make-up|sunscreen/.test(teks)) {
    return 'skincare';
  }
  if (/sepatu|sneakers|sandal|\btas\b|ransel|dompet/.test(teks)) {
    return 'sepatu_tas';
  }
  if (/dapur|rumah tangga|peralatan masak|blender|panci|wajan/.test(teks)) {
    return 'dapur';
  }
  if (/celana|chino|jeans|kulot/.test(teks)) return 'celana';
  if (
    /pakaian|baju|dress|hijab|gamis|atasan|kemeja|kaos|rok|blouse|tunik/.test(
      teks
    )
  ) {
    return 'pakaian_umum';
  }
  if (/hook|emosi/.test(teks)) return 'hook';
  return 'celana';
}

/** Normalisasi nama segmen skrip aplikasi menjadi segmen kata kunci. */
export function normalisasiSegmenKataKunci(
  raw: string | null | undefined
): SegmenKataKunci | null {
  if (!raw) return null;
  const teks = raw.toLowerCase().replace(/[_-]+/g, ' ');
  if (/\bcta\b|checkout|penutup|closing/.test(teks)) return 'cta';
  if (/reveal|solusi|pengenalan|product intro|unboxing/.test(teks)) {
    return 'reveal';
  }
  if (/problem|masalah|agitate|before/.test(teks)) return 'masalah';
  if (/hook/.test(teks)) return 'hook';
  if (/feature|detail|demonstration|demo|bridge/.test(teks)) return 'detail';
  if (/benefit|payoff|desire|after|summary/.test(teks)) return 'benefit';
  return 'lainnya';
}

/**
 * Daftar warna dinamis: nama kanonis → alias ucapan.
 * Label buktinya `warna_<kanonis>` (mis. warna_navy).
 */
export const DAFTAR_WARNA: Record<string, string[]> = {
  hitam: ['hitam', 'black'],
  navy: ['navy', 'biru navy', 'dongker', 'biru dongker'],
  abu: ['abu-abu', 'abu', 'grey', 'gray'],
  krem: ['krem', 'cream'],
  cokelat: ['cokelat', 'coklat', 'brown'],
  putih: ['putih', 'white'],
  maroon: ['maroon', 'marun'],
  army: ['army', 'hijau army'],
  biru: ['biru', 'blue'],
  merah: ['merah', 'red'],
  hijau: ['hijau', 'green'],
  kuning: ['kuning', 'yellow'],
  pink: ['pink', 'merah muda'],
  ungu: ['ungu', 'purple', 'lilac'],
  oranye: ['oranye', 'orange'],
  beige: ['beige'],
  khaki: ['khaki'],
  olive: ['olive'],
  sage: ['sage'],
  mocca: ['mocca', 'moka', 'mocha'],
  burgundy: ['burgundy'],
  terracotta: ['terracotta', 'terakota'],
};

/* ------------------------------------------------------------------ */
/* Ekstraksi kata kunci per klausa                                    */
/* ------------------------------------------------------------------ */

export interface KataTimingKataKunci {
  kata: string;
  mulai: number;
  selesai: number;
}

export interface RentangSlotKataKunci {
  mulai: number;
  selesai: number;
}

export interface InputEkstraksiKataKunci {
  /** Teks klausa voice over. */
  teks: string;
  /** Timing per kata dari transkrip/SRT, urut sesuai ucapan. */
  kataTiming?: KataTimingKataKunci[] | null;
  /** Rentang slot klausa; dipakai interpolasi proporsional jangkar. */
  rentangSlot?: RentangSlotKataKunci | [number, number] | null;
  /** Kategori produk dari brief (bebas; dinormalisasi). Default celana. */
  kategori?: string | null;
  /** Nama merek dari brief; bila kosong dicari pola "dari <Merek>". */
  merek?: string | null;
  /** Panduan visual tahap 4; kata kuncinya ditambahkan sebagai penguat. */
  panduanVisual?: string | null;
  /** Nama segmen skrip (mis. "PRODUCT REVEAL + CURIOSITY"). */
  segmen?: string | null;
  /** Paksa sertakan/tidak kamus Hook; default mengikuti segmen. */
  sertakanHook?: boolean;
}

export interface KataKunciTerdeteksi {
  /** Id label bukti entri kamus. */
  id: string;
  kategori: KategoriKataKunci;
  kelompok: string;
  label: string;
  kekuatan: KekuatanKataKunci;
  prioritas: number;
  /** Potongan teks yang cocok, apa adanya. */
  teksCocok: string;
  /** Posisi karakter awal kecocokan dalam teks sumbernya. */
  posisiMulai: number;
  posisiSelesai: number;
  /** Fraksi posisi dalam klausa 0..1. */
  fraksiPosisi: number;
  /**
   * Detik kata kunci diucapkan. Null bila tidak ada timing/rentang
   * (atau sumber panduan, yang tidak diucapkan).
   */
  detikJangkar: number | null;
  sumber: 'vo' | 'panduan';
  /** True bila kata kunci VO yang sama juga disebut panduan visual. */
  diperkuatPanduan: boolean;
  dinamis: 'merek' | 'warna' | null;
  /** Nama merek terdeteksi (entri dinamis merek). */
  merek: string | null;
  /** Warna kanonis terdeteksi (entri dinamis warna). */
  warna: string | null;
  kunciSegmen: KunciSegmenKataKunci | null;
  masalah: boolean;
  labelBukti: string[];
  labelPendukung: string[];
  visualWajib: string;
  visualTerlarang: string[];
  saranShot: string;
}

const NEGATOR = new Set([
  'tidak',
  'nggak',
  'ngga',
  'gak',
  'ga',
  'bukan',
  'tanpa',
  'anti',
]);

/**
 * Kata sesudah pola merek yang bukan nama merek produk (G22 R3).
 * Transkrip nyata huruf kecil semua, jadi daftar ini yang membedakan
 * "solusi dari riliza" (merek) dari "dari masalah / punya kantong /
 * dari size 39" (kata umum yang dulu bisa mengunci merek yang salah
 * dan membuat reveal meleset). Isinya kata benda/kerja/sifat umum
 * bahasa affiliate, bukan nama produk.
 */
const BUKAN_MEREK = new Set([
  'indonesia', 'jakarta', 'shopee', 'tiktok', 'tokopedia', 'lazada',
  'whatsapp', 'instagram', 'youtube', 'google', 'saya', 'kamu', 'kami',
  'kita', 'mereka', 'sini', 'sana', 'luar', 'dalam', 'atas', 'bawah',
  'size', 'ukuran', 'celana', 'produk', 'ini', 'itu', 'yang', 'harga',
  'bahan', 'warna', 'toko', 'keranjang', 'bawahnya', 'sekarang',
  'kemarin', 'dulu', 'awal', 'akhir', 'depan', 'belakang', 'pinggang',
  'kain', 'wool', 'formal', 'jumbo', 'slimfit', 'masalah', 'kantong',
  'saku', 'solusi', 'kemasan', 'plastik', 'bungkus', 'box', 'kotak',
  'brand', 'merek', 'nama', 'namanya', 'sebelah', 'samping', 'lain',
  'lainnya', 'sendiri', 'banget', 'sekali', 'juga', 'aja', 'saja',
  'dong', 'deh', 'nih', 'tuh', 'kan', 'kok', 'sih', 'ya', 'yuk',
  'buat', 'untuk', 'dengan', 'tanpa', 'karena', 'tapi', 'tetapi',
  'namun', 'kalau', 'jika', 'saat', 'ketika', 'udah', 'sudah', 'belum',
  'masih', 'lagi', 'terus', 'langsung', 'coba', 'cobain', 'cek',
  'lihat', 'liat', 'tampil', 'rapi', 'nyaman', 'adem', 'gerah',
  'sesak', 'sempit', 'longgar', 'tebal', 'tipis', 'halus', 'lembut',
  'kuat', 'awet', 'murah', 'mahal', 'promo', 'diskon', 'gratis',
  'ongkir', 'kualitas', 'premium', 'original', 'ori', 'asli',
  'terbaik', 'bagus', 'keren', 'cantik', 'ganteng', 'viral', 'laris',
  'baru', 'lama', 'beda', 'sama', 'mirip', 'seperti', 'kayak',
  'model', 'orang', 'badan', 'tubuh', 'kaki', 'paha', 'perut',
  'jahitan', 'pengait', 'kancing', 'resleting', 'karet', 'tali',
  'hitam', 'putih', 'navy', 'abu', 'coklat', 'krem', 'biru', 'merah',
  'hijau', 'kuning', 'pink', 'ungu', 'oranye', 'khaki', 'beige',
  'pakaian', 'baju', 'kaos', 'kemeja', 'rok', 'dress', 'sepatu',
  'tas', 'handphone', 'hp', 'skincare', 'serum', 'sunscreen',
  'dapur', 'rumah', 'tangga', 'anak', 'pria', 'wanita', 'cowok',
  'cewek', 'laki', 'perempuan', 'dewasa', 'remaja', 'kerja',
  'kantor', 'acara', 'kondangan', 'harian', 'seharian', 'duduk',
  'jongkok', 'bergerak', 'berjalan', 'lari', 'olahraga',
  'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh',
  'delapan', 'sembilan', 'sepuluh', 'semua', 'banyak', 'sedikit',
  'beberapa', 'setiap', 'tiap', 'para', 'sang', 'si', 'satu-satunya',
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'your',
  'you', 'best', 'new', 'original', 'premium', 'quality',
]);

/**
 * Pola ucapan pengenalan merek, dari yang terkuat (G22 R3):
 * "dari/brand/merek/punya/namanya/bernama X" adalah pengenalan
 * eksplisit; "solusi/spill/kenalin/ini dia/untungnya ada X" dan
 * "ini X" hanya diterima bila X bukan kata umum (daftar di atas)
 * dan — untuk pola terlemah "ini/ada" — X berkapital atau cocok
 * kandidat merek terbaca kemasan. Kandidat dikumpulkan dari
 * SELURUH teks lalu dipilih yang terkuat/terbanyak, bukan yang
 * pertama: "punya kantong sempit? ini solusinya dari riliza"
 * tidak lagi mengunci merek ke "kantong".
 */
const POLA_MEREK_KUAT =
  /\b(?:dari|brand(?:nya)?|merek(?:nya)?|punya|namanya|bernama|keluaran|buatan|produksi)\s+([A-Za-z][\p{L}\p{N}]{2,30})(?:\s+([A-Z][\p{L}\p{N}]{2,30}))?\b/gu;
const POLA_MEREK_SEDANG =
  /\b(?:solusi(?:nya)?|spill|kenalin|perkenalkan|ini\s+dia|untungnya\s+ada|akhirnya\s+(?:nemu|ketemu|dapat|dapet)|nemu\s+solusi|produk\s+ini\s+dari)\s+(?:dari\s+|brand\s+|merek\s+)?([A-Za-z][\p{L}\p{N}]{2,30})(?:\s+([A-Z][\p{L}\p{N}]{2,30}))?\b/gu;
const POLA_MEREK_LEMAH =
  /\b(?:ini|itu|ada)\s+([A-Z][\p{L}\p{N}]{2,30})(?:\s+([A-Z][\p{L}\p{N}]{2,30}))?\b/gu;

function kandidatMerekSah(kandidat: string): boolean {
  const rendah = kandidat.toLowerCase();
  if (rendah.length < 3) return false;
  if (/^\d+$/.test(rendah)) return false;
  return !BUKAN_MEREK.has(rendah);
}

/**
 * Deteksi merek terpusat satu-satunya (G22 R3): dipakai perencana
 * bersama untuk server DAN lokal dari seluruh klausa VO sekaligus,
 * sehingga proyek yang sama tidak berbeda hasil hanya karena jalur
 * (dulu server hanya dari nama produk, lokal dari seluruh naskah).
 * Urutan bukti: merek brief eksplisit > kandidat merek terbaca
 * kemasan (OCR) yang benar-benar diucapkan di VO > pola ucapan
 * pengenalan terkuat. Varian ejaan transkrip satu huruf dari merek
 * terbaca ("rilisa" untuk RILIZA) diterima bila muncul di konteks
 * pengenalan, karena jangkarnya tetap kata yang diucapkan itu.
 */
/** Jarak sunting Levenshtein antara dua string yang sudah dinormalisasi. */
export function jarakEditKata(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[n];
}

function lipatHurufGanda(s: string): string {
  return s.replace(/([a-z])\1+/g, '$1');
}

function tokenMerekNormal(teks: string | null | undefined): string[] {
  return String(teks || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Pencocokan merek fuzzy lintas ejaan transkrip VO dan OCR kemasan:
 * - "Riliza" <-> "RILIZA OFFICIAL" (token cocok)
 * - "Rilisa" <-> "RILIZA" (jarak sunting 1)
 * - "Relliza" <-> "RILIZA" (lipat huruf ganda "reliza" vs "riliza", jarak 1)
 * - "Rilana" <-> "RILIZA" tetap false (jarak 2, tidak mirip huruf ganda)
 */
export function apakahMerekCocokFuzzy(
  merekA: string | null | undefined,
  merekB: string | null | undefined
): boolean {
  const tokA = tokenMerekNormal(merekA);
  const tokB = tokenMerekNormal(merekB);
  if (!tokA.length || !tokB.length) return false;
  const gabA = tokA.join('');
  const gabB = tokB.join('');
  if (gabA === gabB) return true;
  if (
    Math.min(gabA.length, gabB.length) >= 4 &&
    (gabA.includes(gabB) || gabB.includes(gabA))
  ) {
    return true;
  }
  const cocokSatuToken = (a: string, b: string): boolean => {
    if (!a || !b) return false;
    if (a === b) return true;
    const minLen = Math.min(a.length, b.length);
    if (minLen <= 3) return false;
    if (jarakEditKata(a, b) <= 1) return true;
    if (minLen >= 5) {
      const ca = lipatHurufGanda(a);
      const cb = lipatHurufGanda(b);
      if (ca === cb) return true;
      if (Math.min(ca.length, cb.length) >= 5 && jarakEditKata(ca, cb) <= 1) {
        return true;
      }
    }
    return false;
  };
  for (const a of tokA) {
    for (const b of tokB) {
      if (cocokSatuToken(a, b)) return true;
    }
  }
  return false;
}

export function deteksiMerekTerpusat(params: {
  teksList: string[];
  merekBrief?: string | null;
  /** Merek terbaca pada kemasan dari inventaris (OCR vision). */
  merekTerbacaList?: Array<string | null | undefined>;
}): string | null {
  const brief = params.merekBrief?.trim();
  if (brief) return brief;
  const teksGabungan = (params.teksList ?? []).filter(Boolean).join(' \n ');
  if (!teksGabungan.trim()) return null;

  // 1) Merek terbaca kemasan yang diucapkan: bukti terkuat sesudah
  // brief, karena visual dan ucapan menunjuk nama yang sama.
  const terbaca = [
    ...new Set(
      (params.merekTerbacaList ?? [])
        .map((m) => String(m || '').trim())
        .filter((m) => m.length >= 3 && kandidatMerekSah(m.split(/\s+/)[0]))
    ),
  ];
  for (const merek of terbaca) {
    const pola = new RegExp(
      String.raw`\b${escapeRegExp(merek)}(?:nya)?\b`,
      'i'
    );
    if (pola.test(teksGabungan)) return merek;
  }

  // 2) Pola ucapan pengenalan: kumpulkan semua kandidat, nilai
  // kekuatan pola + pengulangan, pilih tertinggi (seri: paling awal).
  interface Kandidat { nama: string; skor: number; posisi: number }
  const kandidat = new Map<string, Kandidat>();
  const kumpulkan = (pola: RegExp, bobot: number) => {
    pola.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pola.exec(teksGabungan)) !== null) {
      const satu = m[1];
      if (!satu || !kandidatMerekSah(satu)) continue;
      // Merek dua kata hanya bila kata kedua berkapital dan sah;
      // selain itu satu kata (transkrip huruf kecil ambigu).
      const nama =
        m[2] && kandidatMerekSah(m[2]) ? `${satu} ${m[2]}` : satu;
      const kunci = nama.toLowerCase();
      const ada = kandidat.get(kunci);
      if (ada) ada.skor += bobot;
      else kandidat.set(kunci, { nama, skor: bobot, posisi: m.index });
    }
  };
  kumpulkan(POLA_MEREK_KUAT, 3);
  kumpulkan(POLA_MEREK_SEDANG, 2);
  kumpulkan(POLA_MEREK_LEMAH, 1);
  const terurut = [...kandidat.values()].sort(
    (a, b) => b.skor - a.skor || a.posisi - b.posisi
  );
  if (terurut.length > 0) return terurut[0].nama;

  // 3) Varian ejaan transkrip dari merek terbaca: gunakan jarak
  // sunting Levenshtein + lipat huruf ganda (mis. "Relliza"/"rilisa"
  // untuk RILIZA) di dekat kata pengenalan.
  for (const merek of terbaca) {
    const target = merek.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (target.length < 5) continue;
    for (const cocok of teksGabungan.matchAll(
      /\b(?:dari|solusi(?:nya)?|spill|kenalin|namanya|brand|merek)\s+([A-Za-z][\p{L}\p{N}]{3,30})\b/gu
    )) {
      if (apakahMerekCocokFuzzy(cocok[1], merek)) return cocok[1];
    }
  }
  return null;
}

/**
 * Teks/panduan reveal-kuat (G22 R2/R4): pengenalan produk sebagai
 * solusi yang wajib membuka kemasan bermerek — "solusi dari X",
 * spill/kenalin, atau panduan tahap 4 yang meminta kemasan utuh
 * bermerek. Klausa seperti ini bukan Hook walau segmennya kosong,
 * dan tuntutan kemasannya menaikkan peran slot jadi reveal.
 */
export function adalahTeksRevealKuat(
  teks: string | null | undefined,
  panduanVisual?: string | null
): boolean {
  const t = String(teks || '');
  if (
    /\b(?:solusi(?:nya)?\s+(?:dari|buat|untuk)|akhirnya\s+(?:nemu|ketemu|dapat|dapet)|untungnya\s+ada|spill|kenalin|perkenalkan|ini\s+dia)\b/i.test(t)
  ) {
    return true;
  }
  const p = String(panduanVisual || '');
  return /(?:kemasan|bungkus|box|kotak|packaging)[^.]{0,48}(?:utuh|bermerek|merek|terbungkus|sealed|baru\s+(?:mau\s+)?dibuka)|(?:terbungkus|sealed|unboxing)[^.]{0,48}(?:kemasan|merek|brand)/i.test(p);
}

function escapeRegExp(teks: string): string {
  return teks.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalisasiRentang(
  rentang: InputEkstraksiKataKunci['rentangSlot']
): RentangSlotKataKunci | null {
  if (!rentang) return null;
  const mulai = Array.isArray(rentang) ? rentang[0] : rentang.mulai;
  const selesai = Array.isArray(rentang) ? rentang[1] : rentang.selesai;
  if (!Number.isFinite(mulai) || !Number.isFinite(selesai)) return null;
  if (selesai <= mulai) return null;
  return { mulai, selesai };
}

interface KecocokanMentah {
  entri: EntriKataKunci;
  teksCocok: string;
  posisiMulai: number;
  posisiSelesai: number;
  merek: string | null;
  warna: string | null;
}

function didahuluiNegator(teks: string, posisiMulai: number): boolean {
  const sebelum = teks.slice(Math.max(0, posisiMulai - 32), posisiMulai);
  const kata = sebelum
    .toLowerCase()
    .split(/[^a-z']+/)
    .filter(Boolean);
  // Dua kata terakhir: "nggak gampang kusut", "tidak pernah adem".
  return kata.slice(-2).some((k) => NEGATOR.has(k));
}

function kumpulkanKecocokan(
  teks: string,
  entriList: EntriKataKunci[],
  merekDiketahui: string | null
): { cocok: KecocokanMentah[]; merekTerdeteksi: string | null } {
  const hasil: KecocokanMentah[] = [];
  let merekTerdeteksi: string | null = merekDiketahui;

  // Merek dinamis (G22 R3): satu deteksi terpusat yang sama untuk
  // semua jalur; perencana memasok merek dari seluruh klausa +
  // merek terbaca kemasan, di sini cadangan satu teks klausa.
  if (!merekTerdeteksi) {
    merekTerdeteksi = deteksiMerekTerpusat({ teksList: [teks] });
  }

  for (const entri of entriList) {
    for (const pola of entri.pola) {
      const regex = new RegExp(pola, 'gi');
      let m: RegExpExecArray | null;
      while ((m = regex.exec(teks)) !== null) {
        if (m[0].length === 0) {
          regex.lastIndex += 1;
          continue;
        }
        hasil.push({
          entri,
          teksCocok: m[0],
          posisiMulai: m.index,
          posisiSelesai: m.index + m[0].length,
          merek: entri.dinamis === 'merek' ? merekTerdeteksi : null,
          warna: null,
        });
      }
    }

    if (entri.dinamis === 'merek' && merekTerdeteksi) {
      const regex = new RegExp(
        String.raw`\b${escapeRegExp(merekTerdeteksi)}(?:nya)?\b`,
        'gi'
      );
      let m: RegExpExecArray | null;
      while ((m = regex.exec(teks)) !== null) {
        hasil.push({
          entri,
          teksCocok: m[0],
          posisiMulai: m.index,
          posisiSelesai: m.index + m[0].length,
          merek: merekTerdeteksi,
          warna: null,
        });
      }
    }

    if (entri.dinamis === 'warna') {
      for (const [kanonis, aliasList] of Object.entries(DAFTAR_WARNA)) {
        for (const alias of aliasList) {
          const regex = new RegExp(
            String.raw`\b${escapeRegExp(alias).replace(/-/g, String.raw`[-\s]`)}(?:nya)?\b`,
            'gi'
          );
          let m: RegExpExecArray | null;
          while ((m = regex.exec(teks)) !== null) {
            hasil.push({
              entri,
              teksCocok: m[0],
              posisiMulai: m.index,
              posisiSelesai: m.index + m[0].length,
              merek: null,
              warna: kanonis,
            });
          }
        }
      }
    }
  }

  // Saring negasi: "nggak gampang kusut" bukan masalah kusut,
  // "nggak adem" bukan adem. Pola yang sendirinya memuat negator
  // (anti_kusut, tidak_nerawang, ...) mulai tepat di negatornya,
  // jadi kata sebelum kecocokan bukan negator dan tetap lolos.
  const tersaring = hasil.filter((k) => {
    if (!k.entri.sensitifNegasi) return true;
    return !didahuluiNegator(teks, k.posisiMulai);
  });

  // Selesaikan tumpang tindih: rentang terpanjang menang, lalu
  // prioritas tertinggi ("ramah kantong" mengalahkan "kantong",
  // "anti kusut" mengalahkan "kusut", "ukuran jumbo" > "ukuran").
  const terurut = [...tersaring].sort((a, b) => {
    const panjangA = a.posisiSelesai - a.posisiMulai;
    const panjangB = b.posisiSelesai - b.posisiMulai;
    if (panjangB !== panjangA) return panjangB - panjangA;
    if (b.entri.prioritas !== a.entri.prioritas) {
      return b.entri.prioritas - a.entri.prioritas;
    }
    return a.posisiMulai - b.posisiMulai;
  });
  const diterima: KecocokanMentah[] = [];
  for (const k of terurut) {
    const tumpang = diterima.some(
      (d) => k.posisiMulai < d.posisiSelesai && d.posisiMulai < k.posisiSelesai
    );
    if (!tumpang) diterima.push(k);
  }

  // Satu entri satu deteksi per klausa (kemunculan pertama), kecuali
  // warna berbeda yang masing-masing adalah kata kunci sendiri.
  diterima.sort((a, b) => a.posisiMulai - b.posisiMulai);
  const terlihat = new Set<string>();
  const unik: KecocokanMentah[] = [];
  for (const k of diterima) {
    const kunci = `${k.entri.id}|${k.warna ?? ''}`;
    if (terlihat.has(kunci)) continue;
    terlihat.add(kunci);
    unik.push(k);
  }
  return { cocok: unik, merekTerdeteksi };
}

function jangkarDariTiming(
  teks: string,
  posisiMulai: number,
  kataTiming: KataTimingKataKunci[] | null | undefined,
  rentang: RentangSlotKataKunci | null
): number | null {
  const fraksi = teks.length > 0 ? posisiMulai / teks.length : 0;
  if (kataTiming && kataTiming.length > 0) {
    // Petakan kata dalam teks ke timing menurut urutan ucapannya.
    const kataTeks: { mulai: number; selesai: number }[] = [];
    const regexKata = /[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu;
    let m: RegExpExecArray | null;
    while ((m = regexKata.exec(teks)) !== null) {
      kataTeks.push({ mulai: m.index, selesai: m.index + m[0].length });
    }
    if (kataTeks.length === kataTiming.length) {
      let indeks = kataTeks.findIndex(
        (k) => posisiMulai >= k.mulai && posisiMulai < k.selesai
      );
      if (indeks < 0) {
        indeks = kataTeks.findIndex((k) => k.mulai >= posisiMulai);
      }
      if (indeks < 0) indeks = kataTeks.length - 1;
      const timing = kataTiming[indeks];
      const kata = kataTeks[indeks];
      const fraksiKata =
        kata.selesai > kata.mulai
          ? Math.min(
              1,
              Math.max(0, (posisiMulai - kata.mulai) / (kata.selesai - kata.mulai))
            )
          : 0;
      return timing.mulai + fraksiKata * (timing.selesai - timing.mulai);
    }
    // Jumlah kata tidak sama: interpolasi proporsional atas rentang
    // timing keseluruhan.
    const mulai = kataTiming[0].mulai;
    const selesai = kataTiming[kataTiming.length - 1].selesai;
    if (selesai > mulai) return mulai + fraksi * (selesai - mulai);
  }
  if (rentang) {
    return rentang.mulai + fraksi * (rentang.selesai - rentang.mulai);
  }
  return null;
}

function keTerdeteksi(
  k: KecocokanMentah,
  teks: string,
  sumber: 'vo' | 'panduan',
  kataTiming: KataTimingKataKunci[] | null | undefined,
  rentang: RentangSlotKataKunci | null
): KataKunciTerdeteksi {
  const { entri } = k;
  const labelBukti = k.warna
    ? [`warna_${k.warna}`, ...entri.labelBukti]
    : [...entri.labelBukti];
  return {
    id: entri.id,
    kategori: entri.kategori,
    kelompok: entri.kelompok,
    label: k.warna
      ? `${entri.label}: ${k.warna}`
      : k.merek && entri.dinamis === 'merek'
        ? `${entri.label}: ${k.merek}`
        : entri.label,
    kekuatan: entri.kekuatan,
    prioritas: entri.prioritas,
    teksCocok: k.teksCocok,
    posisiMulai: k.posisiMulai,
    posisiSelesai: k.posisiSelesai,
    fraksiPosisi: teks.length > 0 ? k.posisiMulai / teks.length : 0,
    detikJangkar:
      sumber === 'vo'
        ? jangkarDariTiming(teks, k.posisiMulai, kataTiming, rentang)
        : null,
    sumber,
    diperkuatPanduan: false,
    dinamis: entri.dinamis,
    merek: k.merek,
    warna: k.warna,
    kunciSegmen: entri.kunciSegmen,
    masalah: entri.masalah,
    labelBukti,
    labelPendukung: [...entri.labelPendukung],
    visualWajib: entri.visualWajib,
    visualTerlarang: [...entri.visualTerlarang],
    saranShot: entri.saranShot,
  };
}

/**
 * Ekstrak kata kunci satu klausa VO (+ panduan visual opsional).
 * Hasil VO urut posisi ucapan; kata kunci khusus panduan menyusul
 * sesudahnya. Bila panduan menyebut kata kunci yang sama dengan VO,
 * deteksi VO ditandai diperkuatPanduan (VO tetap yang menang).
 */
export function ekstrakKataKunci(
  input: InputEkstraksiKataKunci
): KataKunciTerdeteksi[] {
  const teks = input?.teks ?? '';
  if (!teks.trim() && !input?.panduanVisual?.trim()) return [];
  const kategori = normalisasiKategoriKataKunci(input.kategori);
  const segmen = normalisasiSegmenKataKunci(input.segmen);
  const sertakanHook =
    input.sertakanHook ??
    (kategori === 'hook' || segmen === 'hook' || segmen === 'masalah');
  const entriList = [
    ...kamusKataKunciPerKategori(kategori),
    ...(sertakanHook && kategori !== 'hook'
      ? kamusKataKunciPerKategori('hook')
      : []),
  ];
  const rentang = normalisasiRentang(input.rentangSlot);
  const merekBrief = input.merek?.trim() ? input.merek.trim() : null;

  const { cocok, merekTerdeteksi } = kumpulkanKecocokan(
    teks,
    entriList,
    merekBrief
  );
  const hasilVo = cocok.map((k) =>
    keTerdeteksi(k, teks, 'vo', input.kataTiming, rentang)
  );

  const panduan = input.panduanVisual?.trim();
  if (!panduan) return hasilVo;
  const { cocok: cocokPanduan } = kumpulkanKecocokan(
    panduan,
    entriList,
    merekTerdeteksi
  );
  const hasilPanduan: KataKunciTerdeteksi[] = [];
  for (const k of cocokPanduan) {
    const samaVo = hasilVo.find(
      (v) => v.id === k.entri.id && v.warna === k.warna
    );
    if (samaVo) {
      samaVo.diperkuatPanduan = true;
    } else {
      hasilPanduan.push(keTerdeteksi(k, panduan, 'panduan', null, null));
    }
  }
  return [...hasilVo, ...hasilPanduan];
}

/** True bila deteksi adalah kata kunci merek dinamis (tertinggi). */
export function isKataKunciMerek(k: KataKunciTerdeteksi): boolean {
  return k.dinamis === 'merek';
}

/**
 * Urutkan kata kunci menurut kekuatan satu slot (terkuat dulu):
 * merek > keras terakhir > keras pertama > lunak.
 * Kata kunci VO didahulukan atas khusus panduan pada tingkat sama.
 */
export function urutKekuatanKataKunci(
  daftar: KataKunciTerdeteksi[]
): KataKunciTerdeteksi[] {
  const tingkat = (k: KataKunciTerdeteksi): number =>
    isKataKunciMerek(k) ? 0 : k.kekuatan === 'keras' ? 1 : 2;
  return [...(daftar ?? [])].sort((a, b) => {
    if (tingkat(a) !== tingkat(b)) return tingkat(a) - tingkat(b);
    const sumberA = a.sumber === 'vo' ? 0 : 1;
    const sumberB = b.sumber === 'vo' ? 0 : 1;
    if (sumberA !== sumberB) return sumberA - sumberB;
    // Keras terakhir menang atas keras pertama; lunak terkuat/terakhir.
    if (tingkat(a) === 1 && a.posisiMulai !== b.posisiMulai) {
      return b.posisiMulai - a.posisiMulai;
    }
    if (b.prioritas !== a.prioritas) return b.prioritas - a.prioritas;
    return b.posisiMulai - a.posisiMulai;
  });
}

/**
 * Kata kunci utama satu slot bila tidak bisa dipecah:
 * merek > keras terakhir > keras pertama > lunak.
 * Kata kunci VO menang atas khusus panduan (panduan hanya penguat).
 */
export function pilihKataKunciUtama(
  daftar: KataKunciTerdeteksi[]
): KataKunciTerdeteksi | null {
  const bersih = (daftar ?? []).filter(Boolean);
  if (bersih.length === 0) return null;
  const vo = bersih.filter((k) => k.sumber === 'vo');
  return urutKekuatanKataKunci(vo.length > 0 ? vo : bersih)[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* Pecah sub-slot multi kata kunci keras                              */
/* ------------------------------------------------------------------ */

export interface InputPecahSubSlot {
  kataKunci: KataKunciTerdeteksi[];
  rentangSlot: RentangSlotKataKunci | [number, number];
  /** Durasi minimum sub-slot (detik). Default 0,6. */
  durasiMinimum?: number;
}

export interface SubSlotKataKunci {
  mulai: number;
  selesai: number;
  durasi: number;
  /** Kata kunci penentu visual sub-slot ini (terkuat bila tergabung). */
  kataKunciUtama: KataKunciTerdeteksi | null;
  /** Seluruh kata kunci keras di sub-slot ini, urut ucapan. */
  kataKunci: KataKunciTerdeteksi[];
  /** Kata kunci lunak pendukung terdekat. */
  kataKunciPendukung: KataKunciTerdeteksi[];
}

/**
 * Bagi rentang slot menjadi sub-rentang berurutan per kata kunci
 * keras VO, mengikuti urutan ucapan. Batas antar-sub-slot adalah
 * titik tengah antar-jangkar kata kunci. Sub-rentang yang lebih
 * pendek dari durasiMinimum digabung ke tetangganya, dimulai dari
 * kata kunci terlemah menurut urutan kekuatan (merek tidak pernah
 * digabung lebih dulu). Tanpa kata kunci keras: satu sub-slot utuh.
 */
export function pecahSubSlotKataKunci(
  input: InputPecahSubSlot
): SubSlotKataKunci[] {
  const rentang = normalisasiRentang(input?.rentangSlot);
  if (!rentang) return [];
  const durasiMinimum = Math.max(0, input.durasiMinimum ?? 0.6);
  const daftar = (input.kataKunci ?? []).filter(Boolean);
  const kerasVo = daftar
    .filter((k) => k.sumber === 'vo' && k.kekuatan === 'keras')
    .sort((a, b) => a.posisiMulai - b.posisiMulai);
  const lunakVo = daftar.filter(
    (k) => k.sumber === 'vo' && k.kekuatan === 'lunak'
  );

  const jangkar = (k: KataKunciTerdeteksi): number => {
    if (
      k.detikJangkar !== null &&
      k.detikJangkar >= rentang.mulai &&
      k.detikJangkar <= rentang.selesai
    ) {
      return k.detikJangkar;
    }
    return (
      rentang.mulai + k.fraksiPosisi * (rentang.selesai - rentang.mulai)
    );
  };

  interface Bagian {
    mulai: number;
    selesai: number;
    kataKunci: KataKunciTerdeteksi[];
  }
  let bagian: Bagian[];
  if (kerasVo.length === 0) {
    bagian = [{ mulai: rentang.mulai, selesai: rentang.selesai, kataKunci: [] }];
  } else {
    bagian = kerasVo.map((k, i) => {
      const mulai =
        i === 0
          ? rentang.mulai
          : (jangkar(kerasVo[i - 1]) + jangkar(k)) / 2;
      const selesai =
        i === kerasVo.length - 1
          ? rentang.selesai
          : (jangkar(k) + jangkar(kerasVo[i + 1])) / 2;
      return { mulai, selesai, kataKunci: [k] };
    });
  }

  // Gabung sub-rentang terlalu pendek: yang terlemah (menurut urutan
  // kekuatan) dilebur ke tetangga sebelumnya, atau berikutnya bila
  // ia yang pertama. Berhenti bila tinggal satu bagian.
  const kekuatanBagian = (b: Bagian): number => {
    const utama = pilihKataKunciUtama(b.kataKunci);
    if (!utama) return -1;
    return (isKataKunciMerek(utama) ? 1000 : 0) + utama.prioritas;
  };
  while (bagian.length > 1) {
    const pendek = bagian
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => b.selesai - b.mulai < durasiMinimum);
    if (pendek.length === 0) break;
    pendek.sort((x, y) => kekuatanBagian(x.b) - kekuatanBagian(y.b));
    const { i } = pendek[0];
    const target = i > 0 ? i - 1 : 1;
    const [dilebur] = bagian.splice(i, 1);
    const tujuan = bagian[target > i ? target - 1 : target];
    tujuan.mulai = Math.min(tujuan.mulai, dilebur.mulai);
    tujuan.selesai = Math.max(tujuan.selesai, dilebur.selesai);
    tujuan.kataKunci = [...tujuan.kataKunci, ...dilebur.kataKunci].sort(
      (a, b) => a.posisiMulai - b.posisiMulai
    );
  }

  return bagian.map((b) => {
    const pendukung = lunakVo.filter((k) => {
      const j = jangkar(k);
      return j >= b.mulai && j < b.selesai;
    });
    // Lunak tepat di akhir slot masuk sub-slot terakhir.
    if (b.selesai === rentang.selesai) {
      for (const k of lunakVo) {
        if (jangkar(k) >= b.selesai && !pendukung.includes(k)) {
          pendukung.push(k);
        }
      }
    }
    return {
      mulai: b.mulai,
      selesai: b.selesai,
      durasi: b.selesai - b.mulai,
      kataKunciUtama:
        pilihKataKunciUtama(b.kataKunci) ??
        pilihKataKunciUtama(pendukung) ??
        pilihKataKunciUtama(daftar),
      kataKunci: b.kataKunci,
      kataKunciPendukung: pendukung,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Label bukti heuristik dari metadata adegan lama                    */
/* ------------------------------------------------------------------ */

export interface InputLabelBukti {
  /** Blob teks bebas (deskripsi/tags/objects digabung pemanggil). */
  teks?: string | null;
  deskripsi?: string | null;
  visual_summary?: string | null;
  visualSummary?: string | null;
  event_label?: string | null;
  eventLabel?: string | null;
  content_category?: string | null;
  contentCategory?: string | null;
  tags?: string[] | string | null;
  visual_tags?: string[] | string | null;
  visualTags?: string[] | string | null;
  objects?: string[] | string | null;
  visible_objects?: string[] | string | null;
  visibleObjects?: string[] | string | null;
  visible_actions?: string[] | string | null;
  visibleActions?: string[] | string | null;
  visible_parts?: string[] | string | null;
  visibleParts?: string[] | string | null;
  /** Keadaan produk hasil klasifikasi (clipcutProductIntro). */
  keadaanProduk?: string | null;
  keadaan_produk?: string | null;
  product_state?: string | null;
  /** Teks merek yang terbaca (OCR). */
  merekTerbaca?: string[] | string | null;
  visible_text_ocr?: string[] | string | null;
  visibleTextOcr?: string[] | string | null;
  /** Nama merek yang dicari (dari brief/narasi). */
  merek?: string | null;
  /** Warna dominan produk dari metadata vision. */
  warnaDominan?: string | null;
  warna_dominan_produk?: string | null;
  warnaDominanProduk?: string | null;
  kategori?: string | null;
  [key: string]: unknown;
}

export interface LabelBuktiAdegan {
  /** Id label bukti, mis. detail_jahitan, warna_navy. */
  label: string;
  /** 0..1 */
  keyakinan: number;
  alasan: string;
}

function gabungTeks(nilai: unknown): string {
  if (!nilai) return '';
  if (Array.isArray(nilai)) return nilai.map(gabungTeks).join(' ');
  return String(nilai);
}

interface AturanLabel {
  label: string;
  keyakinan: number;
  alasan: string;
  /** Semua pola harus cocok. */
  semua?: RegExp[];
  /** Minimal satu pola cocok. */
  salahSatu?: RegExp[];
  /** Tidak boleh ada pola ini (negasi/konteks masalah). */
  tanpa?: RegExp[];
}

const MODEL_PAKAI =
  /model|wearing|memakai|dipakai|try[-\s]?on|full[-\s]?body|seluruh badan/;

const ATURAN_LABEL: AturanLabel[] = [
  {
    label: 'detail_jahitan',
    keyakinan: 0.9,
    alasan: 'Jahitan/stitching/seam disebut eksplisit',
    salahSatu: [/stitching/, /\bseam\b/, /jahitan/, /stitched/],
    tanpa: [/jahitan (?:lepas|sobek|rusak)/, /torn seam/, /ripped seam/],
  },
  {
    label: 'jahitan_lem_rapi',
    keyakinan: 0.85,
    alasan: 'Sambungan jahitan/lem disebut eksplisit',
    salahSatu: [/glued seam/, /lem sambungan/, /jahitan lem/],
  },
  {
    label: 'detail_tekstur',
    keyakinan: 0.9,
    alasan: 'Tekstur/serat/anyaman kain disebut eksplisit',
    salahSatu: [
      /fabric texture/,
      /tekstur kain/,
      /serat kain/,
      /anyaman/,
      /weave pattern/,
      /woven texture/,
    ],
  },
  {
    label: 'detail_bahan',
    keyakinan: 0.85,
    alasan: 'Kain/bahan jarak dekat atau diraba tangan',
    salahSatu: [
      /(?:close[-\s]?up|macro|makro|detail|jarak dekat)[^.]{0,40}(?:fabric|kain|bahan|material)/,
      /(?:fabric|kain|bahan|material)[^.]{0,40}(?:close[-\s]?up|macro|makro|detail|jarak dekat)/,
      /(?:hand|tangan|finger|jari)[^.]{0,40}(?:touching|rubbing|stroking|meraba|mengusap|menyentuh)[^.]{0,30}(?:fabric|kain|bahan)/,
      /(?:meraba|mengusap|menyentuh) (?:kain|bahan)/,
      /fabric texture/,
      /tekstur kain/,
    ],
  },
  {
    label: 'karet_pinggang',
    keyakinan: 0.9,
    alasan: 'Karet pinggang/elastic waistband ditarik atau ditunjukkan',
    salahSatu: [
      /elastic waistband/,
      /karet pinggang/,
      /pinggang karet/,
      /(?:waistband|pinggang)[^.]{0,30}(?:pulled|stretched|ditarik|melar)/,
      /(?:pulled|stretched|ditarik)[^.]{0,30}(?:waistband|pinggang)/,
    ],
  },
  {
    label: 'ban_pinggang',
    keyakinan: 0.8,
    alasan: 'Ban pinggang/waistband ditunjukkan',
    salahSatu: [/waistband/, /ban pinggang/],
  },
  {
    label: 'kantong_ditunjukkan',
    keyakinan: 0.85,
    alasan: 'Kantong/saku ditunjukkan atau tangan masuk kantong',
    salahSatu: [
      /(?:hand|tangan)[^.]{0,30}(?:in|into|masuk)[^.]{0,20}(?:pocket|kantong|saku)/,
      /(?:pocket|kantong|saku)[^.]{0,30}(?:shown|opened|deep|ditunjukkan|dibuka|dalam|close[-\s]?up)/,
      /tangan masuk (?:kantong|saku)/,
    ],
  },
  {
    label: 'resleting_ditunjukkan',
    keyakinan: 0.85,
    alasan: 'Resleting/zipper dibuka-tutup atau jarak dekat',
    salahSatu: [
      /(?:zipper|resleting|sleting)[^.]{0,30}(?:open|close|pulled|dibuka|ditutup|close[-\s]?up|detail)/,
      /(?:open|close|dibuka|ditutup)[^.]{0,30}(?:zipper|resleting|sleting)/,
    ],
  },
  {
    label: 'kancing_ditunjukkan',
    keyakinan: 0.85,
    alasan: 'Kancing/button dikancingkan atau jarak dekat',
    salahSatu: [
      /(?:button|kancing)[^.]{0,30}(?:fasten|close[-\s]?up|dikancing|dilepas|detail)/,
      /(?:fastening|mengancingkan|dikancingkan)/,
    ],
  },
  {
    label: 'keliman_ujung',
    keyakinan: 0.85,
    alasan: 'Keliman/hem/ujung celana jarak dekat',
    salahSatu: [
      /(?:hem|keliman)[^.]{0,30}(?:close[-\s]?up|detail|shown|terlihat)/,
      /ujung celana[^.]{0,30}(?:close[-\s]?up|detail|terlihat)/,
    ],
  },
  {
    label: 'tali_serut',
    keyakinan: 0.85,
    alasan: 'Tali serut/drawstring ditarik/diikat',
    salahSatu: [
      /(?:drawstring|tali serut)[^.]{0,30}(?:pulled|tied|ditarik|diikat|close[-\s]?up)/,
      /(?:pulling|tying|menarik|mengikat)[^.]{0,30}(?:drawstring|tali serut)/,
    ],
  },
  {
    label: 'lipatan_garis_tengah',
    keyakinan: 0.85,
    alasan: 'Lipatan/pleats/garis tengah terlihat',
    salahSatu: [/pleats/, /crease line/, /garis tengah/, /lipatan tengah/],
  },
  {
    label: 'model_kaki_jenjang',
    keyakinan: 0.9,
    alasan: 'Model full body / kaki penuh / kaki jenjang terlihat',
    salahSatu: [
      /long legs/,
      /kaki jenjang/,
      /kaki (?:terlihat|tampak) panjang/,
      /full[-\s]?body[^.]{0,40}(?:legs|kaki|pants|celana|wearing|memakai)/,
      /(?:model|wearing|memakai)[^.]{0,40}full[-\s]?body/,
      /kaki (?:penuh )?terlihat penuh/,
    ],
  },
  {
    label: 'model_memakai_celana',
    keyakinan: 0.75,
    alasan: 'Model memakai produk',
    salahSatu: [
      /model (?:wearing|memakai)/,
      /wearing (?:the )?(?:pants|trousers|celana)/,
      /memakai celana/,
      /dipakai model/,
    ],
  },
  {
    label: 'slim_fit',
    keyakinan: 0.85,
    alasan: 'Potongan slim fit / siluet ramping',
    salahSatu: [/slim[-\s]?fit/, /siluet ramping/, /skinny fit/],
  },
  {
    label: 'regular_fit',
    keyakinan: 0.85,
    alasan: 'Potongan regular fit',
    salahSatu: [/regular[-\s]?fit/, /potongan standar/],
  },
  {
    label: 'ukuran_jumbo',
    keyakinan: 0.85,
    alasan: 'Ukuran jumbo/big size ditunjukkan',
    salahSatu: [
      /jumbo/,
      /big[-\s]?size/,
      /plus[-\s]?size/,
      /oversize/,
      /ukuran besar/,
    ],
  },
  {
    label: 'high_waist',
    keyakinan: 0.85,
    alasan: 'High waist / pinggang tinggi terlihat',
    salahSatu: [/high[-\s]?waist/, /pinggang tinggi/],
  },
  {
    label: 'panjang_semata_kaki',
    keyakinan: 0.85,
    alasan: 'Ujung celana di mata kaki',
    salahSatu: [
      /ankle[-\s]?length/,
      /semata kaki/,
      /ujung celana di mata kaki/,
      /hem at (?:the )?ankle/,
    ],
  },
  {
    label: 'kain_melar',
    keyakinan: 0.85,
    alasan: 'Kain ditarik menunjukkan melar/stretch',
    salahSatu: [
      /(?:fabric|kain|bahan)[^.]{0,30}(?:stretched|pulled|ditarik|melar)/,
      /stretch fabric/,
      /kain melar/,
      /bahan melar/,
    ],
    tanpa: [/waistband/, /karet pinggang/],
  },
  {
    label: 'anti_kusut',
    keyakinan: 0.85,
    alasan: 'Anti kusut / wrinkle-free / diremas kembali mulus',
    salahSatu: [
      /wrinkle[-\s]?free/,
      /anti kusut/,
      /tidak kusut/,
      /nggak (?:gampang )?kusut/,
      /(?:diremas|crumpled|squeezed)[^.]{0,40}(?:mulus|smooth|kembali|released)/,
    ],
  },
  {
    label: 'masalah_kusut',
    keyakinan: 0.85,
    alasan: 'Celana kusut/berkerut ditunjukkan',
    salahSatu: [/wrinkled/, /\bkusut\b/, /lecek/, /berkerut/, /creased pants/],
    tanpa: [
      /wrinkle[-\s]?free/,
      /anti kusut/,
      /tidak kusut/,
      /nggak (?:gampang )?kusut/,
      /tidak mudah kusut/,
    ],
  },
  {
    label: 'tidak_nerawang',
    keyakinan: 0.85,
    alasan: 'Kain tidak nerawang / opaque',
    salahSatu: [
      /opaque/,
      /tidak nerawang/,
      /nggak nerawang/,
      /not see[-\s]?through/,
      /tidak tembus pandang/,
    ],
  },
  {
    label: 'masalah_nerawang',
    keyakinan: 0.85,
    alasan: 'Kain nerawang/tembus cahaya',
    salahSatu: [/see[-\s]?through/, /\bnerawang\b/, /tembus cahaya/],
    tanpa: [/tidak nerawang/, /nggak nerawang/, /not see[-\s]?through/, /opaque/],
  },
  {
    label: 'masalah_ngatung',
    keyakinan: 0.85,
    alasan: 'Ujung celana di atas mata kaki / ngatung',
    salahSatu: [
      /\bngatung\b/,
      /kependekan/,
      /above (?:the )?ankle/,
      /di atas mata kaki/,
      /too short/,
    ],
  },
  {
    label: 'masalah_sempit_ketat',
    keyakinan: 0.85,
    alasan: 'Celana ketat/sempit, susah dikancingkan',
    salahSatu: [
      /too tight/,
      /celana (?:lama )?ketat/,
      /susah dikancing/,
      /cannot button/,
      /\bsempit\b/,
    ],
  },
  {
    label: 'masalah_cepat_rusak',
    keyakinan: 0.85,
    alasan: 'Jahitan lepas/sobek/rusak pada produk lama',
    salahSatu: [
      /jahitan (?:lepas|sobek|rusak)/,
      /torn/,
      /\bsobek\b/,
      /ripped/,
      /damaged pants/,
    ],
  },
  {
    label: 'masalah_panas_gerah',
    keyakinan: 0.8,
    alasan: 'Kepanasan/berkeringat/kipas-kipas',
    salahSatu: [/sweating/, /berkeringat/, /kipas[-\s]?kipas/, /kepanasan/, /fanning (?:him|her)self/],
  },
  {
    label: 'adem_sejuk',
    keyakinan: 0.75,
    alasan: 'Kain berkibar/dikibas, model santai',
    salahSatu: [
      /fabric (?:flowing|fluttering|blowing)/,
      /kain (?:berkibar|dikibas|tertiup)/,
      /dikibas/,
      /breeze/,
    ],
  },
  {
    label: 'duduk_nyaman',
    keyakinan: 0.8,
    alasan: 'Model duduk',
    semua: [/sitting|duduk/, MODEL_PAKAI],
  },
  {
    label: 'jalan_santai',
    keyakinan: 0.8,
    alasan: 'Model berjalan',
    salahSatu: [
      /walking (?:outdoors|outside|street|casually)/,
      /berjalan santai/,
      /jalan[-\s]?jalan/,
      /model walking/,
    ],
  },
  {
    label: 'suasana_kantor_formal',
    keyakinan: 0.8,
    alasan: 'Suasana kantor / pakaian formal rapi',
    salahSatu: [
      /office (?:setting|background|outfit)/,
      /suasana kantor/,
      /formal outfit/,
      /pakaian formal/,
      /berpakaian rapi formal/,
    ],
  },
  {
    label: 'try_on_dipakai',
    keyakinan: 0.85,
    alasan: 'Proses memakai pertama / try on',
    salahSatu: [
      /trying on/,
      /try[-\s]?on/,
      /mencoba memakai/,
      /kaki masuk celana/,
      /putting on (?:the )?(?:pants|celana)/,
    ],
  },
  {
    label: 'gestur_keranjang',
    keyakinan: 0.9,
    alasan: 'Gestur menunjuk kiri bawah / keranjang',
    salahSatu: [
      /pointing (?:to )?(?:the )?(?:bottom[-\s]?left|lower[-\s]?left|cart|basket)/,
      /menunjuk (?:ke )?(?:kiri bawah|keranjang)/,
      /gestur (?:ke )?keranjang/,
      /tangan menunjuk kiri bawah/,
    ],
  },
  {
    label: 'pilihan_warna',
    keyakinan: 0.85,
    alasan: 'Beberapa warna/varian dijejerkan',
    salahSatu: [
      /multiple colors/,
      /color variants/,
      /beberapa warna/,
      /varian warna/,
      /warna dijejerkan/,
      /row of (?:pants|products) in different colors/,
    ],
  },
  {
    label: 'ukuran_label',
    keyakinan: 0.85,
    alasan: 'Label ukuran terbaca/jarak dekat',
    salahSatu: [
      /size label/,
      /label ukuran/,
      /ukuran (?:terbaca|terlihat)/,
    ],
  },
  {
    label: 'unboxing_dibuka',
    keyakinan: 0.9,
    alasan: 'Unboxing / membuka kemasan / mengeluarkan produk',
    salahSatu: [
      /unboxing/,
      /opening (?:the )?(?:package|packaging|box|plastic)/,
      /membuka kemasan/,
      /buka segel/,
      /removing (?:the )?(?:pants|product|item) from (?:the )?(?:package|packaging|plastic|box)/,
      /mengeluarkan (?:celana|produk) dari kemasan/,
    ],
  },
  {
    label: 'motif_corak',
    keyakinan: 0.85,
    alasan: 'Motif/corak terlihat jelas',
    salahSatu: [/motif/, /corak/, /patterned fabric/, /floral pattern/, /printed pattern/],
  },
  {
    label: 'syari_menutup_dada',
    keyakinan: 0.85,
    alasan: "Hijab/gamis menutup dada",
    salahSatu: [/menutup(?:i)? dada/, /covers (?:the )?chest/, /syar'?i/],
  },
  {
    label: 'layar_display',
    keyakinan: 0.85,
    alasan: 'Layar menyala / scroll jarak dekat',
    salahSatu: [
      /screen (?:on|display|scrolling)/,
      /layar menyala/,
      /scrolling (?:on|the) (?:phone|screen)/,
      /display close[-\s]?up/,
    ],
  },
  {
    label: 'kamera_hasil',
    keyakinan: 0.85,
    alasan: 'Hasil jepretan / lensa kamera',
    salahSatu: [/camera lens/, /lensa kamera/, /photo result/, /hasil jepretan/, /sample photo/],
  },
  {
    label: 'baterai_cas',
    keyakinan: 0.85,
    alasan: 'Pengisian baterai / kabel cas',
    salahSatu: [/charging/, /battery icon/, /kabel cas/, /mengisi daya/, /fast charging/],
  },
  {
    label: 'sol_empuk',
    keyakinan: 0.85,
    alasan: 'Sol/alas ditekan/ditekuk',
    salahSatu: [
      /(?:sole|sol|alas)[^.]{0,30}(?:pressed|bent|ditekan|ditekuk|close[-\s]?up)/,
      /empuk/,
    ],
  },
  {
    label: 'muat_kompartemen',
    keyakinan: 0.85,
    alasan: 'Barang dimasukkan / kompartemen tas',
    salahSatu: [/compartment/, /kompartemen/, /putting items into (?:the )?bag/, /memasukkan barang ke tas/],
  },
  {
    label: 'anti_air',
    keyakinan: 0.85,
    alasan: 'Air dituang mengalir di permukaan',
    salahSatu: [
      /water (?:poured|pouring|repellent|beading)/,
      /air dituang/,
      /waterproof test/,
    ],
  },
  {
    label: 'tekstur_skincare',
    keyakinan: 0.85,
    alasan: 'Tekstur produk dituang/dioles',
    salahSatu: [
      /(?:serum|cream|gel|tekstur)[^.]{0,30}(?:texture|dituang|dioles|drop|tetesan)/,
      /texture shot/,
    ],
  },
  {
    label: 'aplikasi_cara_pakai',
    keyakinan: 0.85,
    alasan: 'Produk dioles ke kulit',
    salahSatu: [/applying (?:serum|cream|to (?:the )?skin)/, /dioles ke (?:kulit|wajah)/, /mengoleskan/],
  },
  {
    label: 'sebelum_sesudah',
    keyakinan: 0.85,
    alasan: 'Perbandingan sebelum–sesudah',
    salahSatu: [/before[-\s]?after/, /sebelum[-\s]?sesudah/, /side by side comparison/],
  },
  {
    label: 'kandungan_aktif',
    keyakinan: 0.8,
    alasan: 'Label kandungan terbaca',
    salahSatu: [/niacinamide/, /retinol/, /vitamin c/, /ingredients label/, /label kandungan/],
  },
  {
    label: 'bpom_aman_halal',
    keyakinan: 0.85,
    alasan: 'Label BPOM/halal terbaca',
    salahSatu: [/\bbpom\b/, /halal (?:label|logo|certified)/, /label halal/],
  },
  {
    label: 'fungsi_utama_alat',
    keyakinan: 0.8,
    alasan: 'Alat bekerja pada tugas utamanya',
    salahSatu: [
      /(?:blender|chopper|vacuum|mop|alat)[^.]{0,30}(?:working|in use|bekerja|digunakan)/,
      /memotong (?:sayur|bahan)/,
      /menyapu lantai/,
    ],
  },
  {
    label: 'mudah_dibersihkan',
    keyakinan: 0.85,
    alasan: 'Alat dibilas/dilap langsung bersih',
    salahSatu: [/rinsing/, /dibilas/, /wiped clean/, /dilap bersih/, /easy to clean/],
  },
];

/**
 * Turunkan label bukti dari metadata adegan lama (blob teks
 * deskripsi/tags/objects Indonesia+Inggris, keadaan produk, merek
 * terbaca). Konservatif: kata ambigu tunggal tidak menghasilkan
 * label. Hasil urut keyakinan menurun, satu label satu entri.
 */
export function labelBuktiDariMetadata(
  input: string | InputLabelBukti | null | undefined
): LabelBuktiAdegan[] {
  if (!input) return [];
  const obj: InputLabelBukti =
    typeof input === 'string' ? { teks: input } : input;
  const blobMentah = [
    obj.teks,
    obj.deskripsi,
    obj.visual_summary,
    obj.visualSummary,
    obj.event_label,
    obj.eventLabel,
    obj.content_category,
    obj.contentCategory,
    obj.tags,
    obj.visual_tags,
    obj.visualTags,
    obj.objects,
    obj.visible_objects,
    obj.visibleObjects,
    obj.visible_actions,
    obj.visibleActions,
    obj.visible_parts,
    obj.visibleParts,
  ]
    .map(gabungTeks)
    .join(' ');
  const blob = blobMentah.toLowerCase().replace(/[_]+/g, ' ');
  const keadaan = (
    obj.keadaanProduk ??
    obj.keadaan_produk ??
    obj.product_state ??
    ''
  )
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
  const merekTerbaca = gabungTeks(
    obj.merekTerbaca ?? obj.visible_text_ocr ?? obj.visibleTextOcr
  ).trim();
  const merekDicari = obj.merek?.trim() ?? '';
  const merekCocok =
    merekTerbaca.length > 0 &&
    (!merekDicari ||
      merekTerbaca.toLowerCase().includes(merekDicari.toLowerCase()));
  const warnaDominan = (
    obj.warnaDominan ??
    obj.warna_dominan_produk ??
    obj.warnaDominanProduk ??
    ''
  )
    .toLowerCase()
    .trim();

  const hasil = new Map<string, LabelBuktiAdegan>();
  const tambah = (label: string, keyakinan: number, alasan: string) => {
    const lama = hasil.get(label);
    if (!lama || keyakinan > lama.keyakinan) {
      hasil.set(label, { label, keyakinan, alasan });
    }
  };

  for (const aturan of ATURAN_LABEL) {
    if (aturan.tanpa?.some((p) => p.test(blob))) continue;
    if (aturan.semua && !aturan.semua.every((p) => p.test(blob))) continue;
    if (aturan.salahSatu && !aturan.salahSatu.some((p) => p.test(blob))) {
      continue;
    }
    tambah(aturan.label, aturan.keyakinan, aturan.alasan);
  }

  // Kemasan: butuh konteks kemasan + identitas merek terbaca agar
  // menjadi kemasan_utuh_bermerek; kemasan saja hanya pendukung.
  const adaKemasan =
    /kemasan|bungkus|packaging|package|plastic packaging|sealed|segel|terbungkus|folded in (?:clear )?plastic|dalam plastik|plastik bening/.test(
      blob
    ) || keadaan.includes('terbungkus');
  const adaBox = /\bbox\b|kotak|dust bag/.test(blob);
  const identitasTerbaca =
    merekCocok ||
    /bermerek|brand (?:name|logo|visible|readable)|logo (?:visible|readable|terbaca)|merek (?:terbaca|terlihat)|hangtag|label merek|readable (?:brand|text|logo)|visible brand/.test(
      blob
    ) ||
    (merekDicari.length > 0 &&
      blob.includes(merekDicari.toLowerCase()) &&
      adaKemasan);
  if (adaKemasan || adaBox) {
    tambah('kemasan_ditunjukkan', 0.8, 'Kemasan/box produk ditunjukkan');
    if (identitasTerbaca) {
      tambah(
        'kemasan_utuh_bermerek',
        merekCocok ? 0.95 : 0.88,
        'Kemasan utuh dengan merek terbaca'
      );
      if (adaBox) {
        tambah('kemasan_box_bermerek', 0.9, 'Box/kotak bermerek terbaca');
        tambah(
          'kemasan_box_dustbag_bermerek',
          0.85,
          'Box/dust bag bermerek terbaca'
        );
      }
    }
  }
  if (merekCocok) {
    tambah('merek_terbaca', 0.9, `Merek terbaca: ${merekTerbaca}`);
    if (/hangtag|label|tag/.test(blob)) {
      tambah('original_berlabel', 0.85, 'Hangtag/label merek terbaca');
    }
  }
  if (keadaan.includes('terbungkus') && identitasTerbaca) {
    tambah(
      'kemasan_utuh_bermerek',
      0.92,
      'Keadaan terbungkus + merek terbaca'
    );
  }
  if (keadaan.includes('dipakai') || keadaan.includes('in use')) {
    tambah('model_memakai_celana', 0.7, 'Keadaan produk dipakai model');
  }
  if (keadaan.includes('detail bahan') || keadaan.includes('detail_bahan')) {
    tambah('detail_bahan', 0.8, 'Keadaan produk detail bahan');
  }
  if (
    keadaan.includes('baru dibuka') ||
    keadaan.includes('dikeluarkan') ||
    keadaan.includes('unboxing')
  ) {
    tambah('unboxing_dibuka', 0.8, 'Keadaan produk baru dibuka/dikeluarkan');
  }
  if (keadaan.includes('merek ditunjukkan')) {
    tambah('merek_terbaca', 0.85, 'Keadaan produk merek ditunjukkan');
    tambah('original_berlabel', 0.8, 'Merek ditunjukkan lewat label');
  }

  // Warna: dari field warna dominan, atau nama warna + konteks produk.
  const konteksProduk =
    /pants|trousers|celana|fabric|kain|bahan|product|produk|wearing|memakai|folded|terlipat|shirt|baju|dress|shoes|sepatu|bag|tas/.test(
      blob
    );
  for (const [kanonis, aliasList] of Object.entries(DAFTAR_WARNA)) {
    if (
      warnaDominan &&
      aliasList.some((a) => warnaDominan.includes(a))
    ) {
      tambah(`warna_${kanonis}`, 0.9, `Warna dominan produk: ${kanonis}`);
      continue;
    }
    if (!konteksProduk) continue;
    const cocokWarna = aliasList.some((alias) =>
      new RegExp(
        String.raw`\b${escapeRegExp(alias).replace(/-/g, String.raw`[-\s]`)}\b`
      ).test(blob)
    );
    if (cocokWarna) {
      tambah(`warna_${kanonis}`, 0.8, `Warna ${kanonis} pada produk`);
    }
  }

  return [...hasil.values()].sort((a, b) => b.keyakinan - a.keyakinan);
}

/* ------------------------------------------------------------------ */
/* Skor / status bukti kandidat                                       */
/* ------------------------------------------------------------------ */

export type StatusBuktiKataKunci = 'terbukti' | 'pendukung' | 'belum_ada';

export interface InputNilaiBukti {
  /** Kata kunci slot: hasil ekstraksi, entri kamus, atau id entri. */
  kataKunci: KataKunciTerdeteksi | EntriKataKunci | string;
  kategori?: string | null;
  /** Label bukti adegan kandidat (string atau hasil heuristik). */
  labelBuktiAdegan: (string | LabelBuktiAdegan)[];
  /** Segmen slot (nama skrip bebas); untuk kunci segmen. */
  segmen?: string | null;
}

export interface HasilNilaiBukti {
  status: StatusBuktiKataKunci;
  /** 0..1 */
  skor: number;
  alasan: string;
  /** Label kandidat yang cocok (terbukti/pendukung). */
  labelCocok: string[];
  /** True bila kata kunci dikunci di segmen lain (masalah/merek/CTA). */
  terlarangSegmen: boolean;
  /** Saran shot bila belum terbukti. */
  saranShot: string;
}

const SEGMEN_DIIZINKAN: Record<KunciSegmenKataKunci, SegmenKataKunci[]> = {
  masalah: ['masalah', 'hook'],
  reveal: ['reveal'],
  cta: ['cta'],
  hook: ['hook', 'masalah'],
};

/**
 * Nilai satu kandidat adegan terhadap kata kunci slotnya:
 * terbukti (label bukti cocok), pendukung (label terdekat sekelompok
 * / pendukung terdaftar), atau belum_ada. Kata kunci masalah dikunci
 * segmen masalah/Hook, merek dikunci reveal, CTA dikunci penutup:
 * di segmen lain hasilnya terlarangSegmen dengan skor 0. Warna yang
 * bertentangan dengan ucapan adalah kontradiksi (belum_ada, skor 0).
 */
export function nilaiKandidatBuktiKataKunci(
  input: InputNilaiBukti
): HasilNilaiBukti {
  const kategori = input.kategori
    ? normalisasiKategoriKataKunci(input.kategori)
    : null;
  let id: string;
  let labelBukti: string[];
  let labelPendukung: string[];
  let kekuatan: KekuatanKataKunci;
  let kunciSegmen: KunciSegmenKataKunci | null;
  let kelompok: string | null;
  let kategoriEntri: KategoriKataKunci | null;
  let saranShot: string;
  let warnaDisebut: string | null = null;

  if (typeof input.kataKunci === 'string') {
    const entri = cariEntriKataKunci(input.kataKunci, kategori);
    id = input.kataKunci;
    labelBukti = entri ? [...entri.labelBukti] : [id];
    labelPendukung = entri ? [...entri.labelPendukung] : [];
    kekuatan = entri?.kekuatan ?? 'keras';
    kunciSegmen = entri?.kunciSegmen ?? null;
    kelompok = entri?.kelompok ?? null;
    kategoriEntri = entri?.kategori ?? kategori;
    saranShot = entri?.saranShot ?? '';
    if (id.startsWith('warna_') && id !== 'warna_disebut') {
      warnaDisebut = id.slice('warna_'.length);
    }
  } else {
    const k = input.kataKunci;
    id = k.id;
    labelBukti = [...k.labelBukti];
    labelPendukung = [...k.labelPendukung];
    kekuatan = k.kekuatan;
    kunciSegmen = k.kunciSegmen;
    kelompok = k.kelompok;
    kategoriEntri = k.kategori;
    saranShot = k.saranShot;
    if ('warna' in k && k.warna) warnaDisebut = k.warna;
  }

  const labelKandidat = new Map<string, number>();
  for (const l of input.labelBuktiAdegan ?? []) {
    if (typeof l === 'string') {
      if (l) labelKandidat.set(l, Math.max(labelKandidat.get(l) ?? 0, 1));
    } else if (l?.label) {
      labelKandidat.set(
        l.label,
        Math.max(labelKandidat.get(l.label) ?? 0, l.keyakinan ?? 1)
      );
    }
  }

  const segmen = normalisasiSegmenKataKunci(input.segmen);
  if (kunciSegmen && segmen && segmen !== 'lainnya') {
    if (!SEGMEN_DIIZINKAN[kunciSegmen].includes(segmen)) {
      return {
        status: 'belum_ada',
        skor: 0,
        alasan: `Kata kunci ${id} dikunci di segmen ${kunciSegmen}, bukan ${segmen}`,
        labelCocok: [],
        terlarangSegmen: true,
        saranShot,
      };
    }
  }

  // Kontradiksi warna: ucapan menyebut satu warna, adegan warna lain.
  if (warnaDisebut) {
    const warnaKandidat = [...labelKandidat.keys()]
      .filter((l) => l.startsWith('warna_') && l !== 'warna_disebut')
      .map((l) => l.slice('warna_'.length));
    if (
      warnaKandidat.length > 0 &&
      !warnaKandidat.includes(warnaDisebut)
    ) {
      return {
        status: 'belum_ada',
        skor: 0,
        alasan: `Warna adegan (${warnaKandidat.join(', ')}) bertentangan dengan ucapan (${warnaDisebut})`,
        labelCocok: [],
        terlarangSegmen: false,
        saranShot,
      };
    }
  }

  const cocokTerbukti = labelBukti.filter((l) => labelKandidat.has(l));
  if (cocokTerbukti.length > 0) {
    const keyakinan = Math.max(
      ...cocokTerbukti.map((l) => labelKandidat.get(l) ?? 1)
    );
    return {
      status: 'terbukti',
      skor: (kekuatan === 'keras' ? 1 : 0.85) * keyakinan,
      alasan: `Label bukti cocok: ${cocokTerbukti.join(', ')}`,
      labelCocok: cocokTerbukti,
      terlarangSegmen: false,
      saranShot: '',
    };
  }

  const cocokPendukung = labelPendukung.filter((l) => labelKandidat.has(l));
  // Pendukung sekelompok: label kandidat milik entri lain dalam
  // kelompok + kategori yang sama (fallback terdekat yang jujur).
  if (kelompok && kategoriEntri) {
    for (const label of labelKandidat.keys()) {
      if (cocokPendukung.includes(label)) continue;
      const sekelompok = DAFTAR_ENTRI_KATA_KUNCI.some(
        (e) =>
          e.kategori === kategoriEntri &&
          e.kelompok === kelompok &&
          e.id !== id &&
          e.labelBukti.includes(label)
      );
      if (sekelompok) cocokPendukung.push(label);
    }
  }
  if (cocokPendukung.length > 0) {
    const keyakinan = Math.max(
      ...cocokPendukung.map((l) => labelKandidat.get(l) ?? 1)
    );
    return {
      status: 'pendukung',
      skor: 0.45 * keyakinan,
      alasan: `Baru pendukung terdekat: ${cocokPendukung.join(', ')}; bukti ${id} belum ada`,
      labelCocok: cocokPendukung,
      terlarangSegmen: false,
      saranShot,
    };
  }

  return {
    status: 'belum_ada',
    skor: 0,
    alasan: `Kata kunci ${id} belum ada visualnya`,
    labelCocok: [],
    terlarangSegmen: false,
    saranShot,
  };
}
