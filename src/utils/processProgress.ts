/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ProcessMode = 'affiliate' | 'creator' | 'editor';
export type ProcessStage =
  | 'brief'
  | 'script'
  | 'script_refine'
  | 'vo_single'
  | 'vo_batch'
  | 'voice_clone'
  | 'step5_sync'
  | 'upload_footage'
  | 'smart_import'
  | 'auto_pair'
  | 'timeline_ai'
  | 'render_preview'
  | 'render_final'
  | 'export_package'
  | 'download_prepare';

export interface ProcessTip {
  label: string;
  title: string;
  body: string;
}

export interface ProcessCopyBundle {
  title: string;
  stageBadge: string;
  steps: [string, string, string, string];
  pipeline: [string, string, string];
  microCaptions: [string, string, string, string];
  tips: ProcessTip[];
}

export function estimateProcessDurationMs(params: {
  mode: ProcessMode;
  stage: ProcessStage;
  scriptCount?: number;
  durationSeconds?: number;
  sourceCount?: number;
}): number {
  const sourceFactor = Math.max(0, (params.sourceCount || 1) - 1) * 1500;
  if (params.stage === 'brief') {
    const base = params.mode === 'creator' ? 13000 : 10500;
    return Math.min(45000, base + sourceFactor);
  }
  if (params.stage === 'script') {
    if (params.mode === 'creator') {
      const safeSec = Math.max(15, Number(params.durationSeconds) || 60);
      return Math.min(90000, Math.max(12000, 9000 + safeSec * 65));
    }
    const safeCount = Math.max(1, Number(params.scriptCount) || 5);
    return Math.min(60000, Math.max(11000, 5000 + safeCount * 2800));
  }
  if (params.stage === 'script_refine') {
    return 9500;
  }
  if (params.stage === 'vo_single') {
    const safeSec = Math.max(10, Number(params.durationSeconds) || 25);
    return Math.min(45000, Math.max(7000, 3500 + safeSec * 200));
  }
  if (params.stage === 'vo_batch') {
    const safeCount = Math.max(1, Number(params.scriptCount) || 1);
    return Math.min(180000, Math.max(8000, safeCount * 7500));
  }
  if (params.stage === 'voice_clone') {
    return 14000;
  }
  if (params.stage === 'step5_sync') {
    const safeCount = Math.max(1, Number(params.scriptCount) || 1);
    return Math.min(30000, Math.max(5000, 3000 + safeCount * 1500));
  }
  if (params.stage === 'upload_footage') {
    const files = Math.max(1, Number(params.sourceCount) || 2);
    return Math.min(90000, Math.max(6000, 3000 + files * 2200));
  }
  if (params.stage === 'smart_import') {
    const files = Math.max(1, Number(params.sourceCount) || 4);
    return Math.min(90000, Math.max(8000, 3500 + files * 1800));
  }
  if (params.stage === 'auto_pair') {
    const safeCount = Math.max(1, Number(params.scriptCount) || 2);
    return Math.min(60000, Math.max(6000, 3000 + safeCount * 2200));
  }
  if (params.stage === 'timeline_ai') {
    const safeSec = Math.max(15, Number(params.durationSeconds) || 30);
    return Math.min(120000, Math.max(12000, 7000 + safeSec * 350));
  }
  if (params.stage === 'render_preview') {
    return 18000;
  }
  if (params.stage === 'render_final') {
    const safeSec = Math.max(15, Number(params.durationSeconds) || 35);
    return Math.min(180000, Math.max(18000, 9000 + safeSec * 650));
  }
  if (params.stage === 'download_prepare') {
    return 8000;
  }
  // export_package
  const formatCount = Math.max(1, Number(params.scriptCount) || 1);
  return Math.min(180000, Math.max(12000, 6000 + formatCount * 14000));
}

export function computeMonotonicProcessProgress(params: {
  elapsedMs: number;
  estimatedTotalMs: number;
  prevPercent: number;
  isFinishing: boolean;
  completedUnits?: number;
  totalUnits?: number;
  externalPercent?: number;
}): { percent: number; stageIndex: number; remainingSeconds: number } {
  const estimatedTotalMs = Math.max(4000, params.estimatedTotalMs || 12000);
  if (params.isFinishing) {
    return { percent: 100, stageIndex: 3, remainingSeconds: 0 };
  }

  const boundedPrev = Math.max(0, Math.min(99, Math.floor(params.prevPercent || 0)));

  if (typeof params.externalPercent === 'number' && Number.isFinite(params.externalPercent)) {
    const ext = Math.max(0, Math.min(99, Math.floor(params.externalPercent)));
    const percent = Math.max(boundedPrev, ext);
    const stageIndex = percent >= 75 ? 3 : percent >= 50 ? 2 : percent >= 25 ? 1 : 0;
    const elapsed = Math.max(0, params.elapsedMs);
    const remainingSeconds =
      percent >= 95
        ? 1
        : percent >= 10 && elapsed > 1200
        ? Math.max(1, Math.min(240, Math.ceil(((elapsed / percent) * (100 - percent)) / 1000)))
        : Math.max(1, Math.ceil((estimatedTotalMs - elapsed) / 1000));
    return { percent, stageIndex, remainingSeconds };
  }

  const elapsed = Math.max(0, params.elapsedMs);
  let timePercent = 0;

  if (elapsed < estimatedTotalMs * 0.85) {
    const ratio = elapsed / (estimatedTotalMs * 0.85);
    timePercent = Math.floor(Math.pow(ratio, 0.92) * 85);
  } else if (elapsed < estimatedTotalMs * 1.4) {
    const overtime = elapsed - estimatedTotalMs * 0.85;
    const ratio = Math.min(1, overtime / (estimatedTotalMs * 0.55));
    timePercent = Math.floor(85 + ratio * 10);
  } else {
    const creep = Math.min(3, Math.floor((elapsed - estimatedTotalMs * 1.4) / 1600));
    timePercent = Math.min(98, 95 + creep);
  }

  let unitFloor = 0;
  if (
    typeof params.totalUnits === 'number' &&
    params.totalUnits > 0 &&
    typeof params.completedUnits === 'number' &&
    params.completedUnits > 0
  ) {
    unitFloor = Math.min(96, Math.floor((params.completedUnits / params.totalUnits) * 92));
  }

  const percent = Math.min(98, Math.max(boundedPrev, timePercent, unitFloor));
  const stageIndex = percent >= 75 ? 3 : percent >= 50 ? 2 : percent >= 25 ? 1 : 0;

  const remainingSeconds =
    percent >= 94
      ? 1
      : Math.max(1, Math.ceil((estimatedTotalMs - elapsed) / 1000));

  return { percent, stageIndex, remainingSeconds };
}

export function getProcessCopy(mode: ProcessMode, stage: ProcessStage): ProcessCopyBundle {
  if (stage === 'script_refine') {
    return {
      title: 'Memoles Skrip & Pelengkap',
      stageBadge: 'Poles AI',
      pipeline: ['Naskah Awal', 'Racik Ulang', 'Hasil Tajam'],
      steps: [
        'Membaca struktur kalimat & sudut pesan saat ini',
        'Menyesuaikan gaya bahasa, hook & daya pikat',
        'Menjaga akurasi fakta produk dan batas klaim',
        'Memperbarui tampilan kartu naskah',
      ],
      microCaptions: [
        'Meninjau alur kalimat yang perlu dipertajam...',
        'Mengolah variasi pilihan kata yang lebih natural...',
        'Menjaga panjang naskah sesuai target durasi...',
        'Menyimpan perubahan ke naskah aktif...',
      ],
      tips: [
        {
          label: 'Hook Kuat',
          title: 'Teks Overlay Menahan Scroll Pertama',
          body: 'Padukan teks layar 3–6 kata dengan kalimat pembuka singkat agar penonton langsung berhenti di 2 detik awal.',
        },
        {
          label: 'Caption SEO',
          title: 'Kata Kunci Membantu Distribusi',
          body: 'Caption yang relevan dengan masalah pembeli membantu video muncul lebih sering di pencarian platform.',
        },
      ],
    };
  }

  if (stage === 'vo_single') {
    return {
      title: 'Menghasilkan Audio Voice Over',
      stageBadge: 'Studio Suara',
      pipeline: ['Teks Narasi', 'Sintesis Suara', 'Audio Siap'],
      steps: [
        'Membersihkan tanda baca & aturan pelafalan',
        'Mensintesis karakter suara & intonasi bicara',
        'Menyelaraskan durasi & file subtitle .srt',
        'Menyiapkan pemutar & unduhan audio',
      ],
      microCaptions: [
        'Mengatur intonasi & jeda antar kalimat...',
        'Merender rekaman suara beresolusi jernih...',
        'Menyiapkan file .wav / .mp3 siap simpan...',
        'Menyelaraskan audio ke kartu skrip...',
      ],
      tips: [
        {
          label: 'Atur Tempo',
          title: 'Bisa Langsung Masuk Edit Video',
          body: 'Audio yang sudah dibuat otomatis tersimpan di cache sehingga tidak perlu dibuat ulang saat pindah ke Edit Video.',
        },
        {
          label: 'Pelafalan',
          title: 'Gunakan Kamus Pelafalan Untuk Nama Brand',
          body: 'Tambahkan ejaan khusus di Pengaturan Suara agar istilah asing atau nama merek dibaca natural.',
        },
      ],
    };
  }

  if (stage === 'voice_clone') {
    return {
      title: 'Menganalisis Karakter Suara',
      stageBadge: 'Kloning Suara',
      pipeline: ['Sampel Suara', 'Profil Vokal', 'Siap Pakai'],
      steps: [
        'Memeriksa kejernihan audio sampel referensi',
        'Menganalisis warna suara, tempo & intonasi khas',
        'Menyusun profil vokal personal untuk TTS',
        'Menyimpan karakter suara ke daftar profil',
      ],
      microCaptions: [
        'Memindai frekuensi vokal dan ritme bicara...',
        'Menangkap ciri khas penekanan nada...',
        'Menguji kecocokan profil ke mesin suara...',
        'Menyimpan profil suara personal Anda...',
      ],
      tips: [
        {
          label: 'Sampel Jernih',
          title: 'Rekam 10–25 Detik Tanpa Musik Latar',
          body: 'Suara bicara natural tanpa gema ruangan menghasilkan tiruan karakter suara yang jauh lebih konsisten.',
        },
      ],
    };
  }

  if (stage === 'step5_sync') {
    return {
      title: 'Menyiapkan Ruang Edit Video',
      stageBadge: 'Sinkronisasi',
      pipeline: ['Skrip & VO', 'Kemas Blueprint', 'Studio Video'],
      steps: [
        'Mengumpulkan naskah, hook & blueprint segmen',
        'Memeriksa cache audio VO & subtitle .srt',
        'Menyiapkan proyek Edit Video 9:16 otomatis',
        'Membuka ruang kerja pasangan footage',
      ],
      microCaptions: [
        'Membawa seluruh skrip ke ruang Edit Video...',
        'Memetakan segmen visual dan overlay...',
        'Memastikan audio yang ada ikut terbawa rapi...',
        'Menyiapkan tampilan proyek video...',
      ],
      tips: [
        {
          label: 'Konsisten',
          title: 'Nama Skrip Otomatis Terbawa Rapi',
          body: 'Kode skrip (S01, S02, ...) dipertahankan hingga hasil render dan file unduhan MP4 agar mudah dilacak.',
        },
      ],
    };
  }

  if (stage === 'upload_footage') {
    return {
      title: 'Mengunggah & Memvalidasi Bahan',
      stageBadge: 'Bank Bahan',
      pipeline: ['Pilih File', 'Cek Codec', 'Siap Render'],
      steps: [
        'Mengunggah berkas video atau audio ke server',
        'Memeriksa codec, dimensi & kelayakan stream',
        'Menormalisasi format agar bebas gagal render',
        'Memperbarui daftar stok bahan proyek',
      ],
      microCaptions: [
        'Mengirim file dengan pengecekan integritas SHA-256...',
        'Memastikan video kompatibel penuh dengan H.264 MP4...',
        'Menghilangkan suara bawaan klip bila diaktifkan...',
        'Memperbarui stok footage di proyek Anda...',
      ],
      tips: [
        {
          label: 'Anti Gagal',
          title: 'Normalisasi Otomatis Saat Unggah',
          body: 'Video HEVC/HDR atau format unik otomatis disesuaikan ke MP4 standar supaya proses render tidak macet.',
        },
      ],
    };
  }

  if (stage === 'download_prepare') {
    return {
      title: 'Memverifikasi & Mengunduh Video',
      stageBadge: 'Unduhan Valid',
      pipeline: ['Berkas Server', 'Validasi Biner', 'Simpan File'],
      steps: [
        'Memeriksa ketersediaan file asli di server',
        'Memvalidasi tipe biner MP4 / ZIP (bukan HTML)',
        'Mengunduh berkas utuh dengan progress real-time',
        'Menyimpan file bernama rapi ke perangkat Anda',
      ],
      microCaptions: [
        'Memastikan server mengirim file media valid...',
        'Mengecek header biner video/arsip...',
        'Mengalirkan file ke browser Anda...',
        'Menyelesaikan penyimpanan ke folder unduhan...',
      ],
      tips: [
        {
          label: 'Terjamin MP4',
          title: 'Bebas File Nyasar HTML / Cookie',
          body: 'Setiap unduhan memverifikasi signature file terlebih dahulu sebelum disimpan ke perangkat Anda.',
        },
      ],
    };
  }

  if (stage === 'vo_batch') {
    return {
      title: 'Menghasilkan Voice Over & Subtitle',
      stageBadge: 'Audio & SRT',
      pipeline: ['Naskah Skrip', 'Sintesis Suara', 'VO + SRT Siap'],
      steps: [
        'Menyiapkan jeda baca & pelafalan kata',
        'Merekam audio Voice Over berkarakter',
        'Menyelaraskan timestamp subtitle .srt',
        'Menyimpan bahan audio ke Editor Video',
      ],
      microCaptions: [
        'Membaca intonasi & tempo tiap kalimat...',
        'Menjaga kejernihan audio bebas noise...',
        'Mengunci presisi waktu kata demi kata...',
        'Menyinkronkan berkas ke ruang edit video...',
      ],
      tips: [
        {
          label: 'Audio Bersih',
          title: 'Subtitle .SRT Otomatis Tersinkron',
          body: 'Setiap kalimat Voice Over langsung dipetakan ke timestamp tepat sehingga klip footage otomatis mengikuti alur bicara.',
        },
        {
          label: 'Ritme Natural',
          title: 'Jeda Nafas Dijaga Tetap Rapi',
          body: 'Pemotongan jeda hening dilakukan halus agar suara terdengar padat namun tidak terburu-buru.',
        },
        {
          label: 'Siap Edit',
          title: 'Bisa Langsung Masuk Edit Manual',
          body: 'Begitu selesai, audio dan subtitle langsung masuk ke proyek video tanpa perlu ekspor manual.',
        },
      ],
    };
  }

  if (stage === 'smart_import') {
    return {
      title: 'Memindai & Memilah Bahan Media',
      stageBadge: 'Smart Scan',
      pipeline: ['File Unggahan', 'Analisis Visual', 'Bank Bahan'],
      steps: [
        'Memeriksa format video, audio & integritas stream',
        'Menganalisis isi bidikan Detail vs Demo',
        'Memeriksa duplikat file & memetakan durasi',
        'Menyiapkan pratinjau klasifikasi cerdas',
      ],
      microCaptions: [
        'Memastikan seluruh file video valid diputar...',
        'Mengenali bidikan close-up & demonstrasi...',
        'Menyusun rekomendasi slot klip yang pas...',
        'Menyiapkan ringkasan klasifikasi media...',
      ],
      tips: [
        {
          label: 'Detail vs Demo',
          title: 'Kombinasi Bidikan Meningkatkan Retensi',
          body: 'Padukan klip close-up tekstur (Detail) dengan klip pemakaian nyata (Demo) agar alur visual terasa hidup.',
        },
        {
          label: 'Anti Duplikat',
          title: 'Deteksi File Identik Otomatis',
          body: 'Sistem memeriksa sidik jari file agar video hasil render tidak mengulang footage yang sama persis.',
        },
        {
          label: 'Siap Cepat',
          title: 'Klasifikasi Bisa Diubah Kapan Saja',
          body: 'Anda tetap dapat mengoreksi peran tiap klip sebelum dikunci ke dalam bank bahan proyek.',
        },
      ],
    };
  }

  if (stage === 'auto_pair') {
    return {
      title: 'Memasangkan VO & Footage Otomatis',
      stageBadge: 'Auto Pairing',
      pipeline: ['Bank Bahan', 'Cocokkan Durasi', 'Siap Render'],
      steps: [
        'Menginventarisir VO & stok klip tersedia',
        'Memasangkan klip Detail & Demo sesuai durasi VO',
        'Menyusun antrean & prioritas render video',
        'Menyiapkan daftar video siap proses',
      ],
      microCaptions: [
        'Menghitung kebutuhan panjang klip tiap skrip...',
        'Menyeimbangkan variasi bidikan antar video...',
        'Memeriksa ketersediaan audio & resolusi...',
        'Membuat unit video siap antrean...',
      ],
      tips: [
        {
          label: 'Panjang Ideal',
          title: 'Cadangan Footage 1.2x Durasi VO',
          body: 'Stok klip sedikit lebih panjang dari durasi audio memberi ruang sistem memilih potongan paling tajam.',
        },
        {
          label: 'Variasi Adegan',
          title: 'Setiap Video Tetap Unik',
          body: 'Sistem mendistribusikan klip secara merata agar hasil antarsatu skrip dan skrip lainnya tetap berbeda.',
        },
        {
          label: 'Fleksibel',
          title: 'Semua Masih Bisa Diedit Manual',
          body: 'Setelah terpasang, Anda dapat langsung membuka Edit Manual untuk menukar atau memangkas klip.',
        },
      ],
    };
  }

  if (stage === 'timeline_ai') {
    return {
      title: 'Menyusun Ulang Timeline & Adegan',
      stageBadge: 'Analisis Timeline',
      pipeline: ['VO & Klip', 'Deteksi Adegan', 'Timeline Siap'],
      steps: [
        'Membaca transkrip VO & jeda antar kalimat',
        'Memetakan transisi adegan pada klip sumber',
        'Menyelaraskan teks dengan visual paling relevan',
        'Mengunci komposisi timeline & audit hook',
      ],
      microCaptions: [
        'Memecah naskah ke slot adegan berirama...',
        'Mencari momen visual paling bersih bebas blur...',
        'Menghitung keselarasan durasi klip & suara...',
        'Menyimpan rancangan timeline siap preview...',
      ],
      tips: [
        {
          label: 'Klik Tunggal',
          title: 'Klik Adegan Untuk Preview Cepat',
          body: 'Klik satu kartu adegan di timeline untuk langsung melompat ke momen tersebut pada pemutar pratinjau.',
        },
        {
          label: 'Klik Ganda',
          title: 'Klik 2x Untuk Langsung Ganti Klip',
          body: 'Jika ada adegan yang kurang cocok, klik dua kali kartu adegannya untuk langsung memilih klip pengganti.',
        },
        {
          label: 'Kunci Slot',
          title: 'Amankan Adegan Favorit Anda',
          body: 'Gunakan tombol Kunci pada slot yang sudah pas agar tidak berubah saat analisis ulang dijalankan.',
        },
      ],
    };
  }

  if (stage === 'render_preview') {
    return {
      title: 'Merender Pratinjau Cepat',
      stageBadge: 'Preview Cepat',
      pipeline: ['Timeline Manual', 'Proses FFmpeg', 'Preview Siap'],
      steps: [
        'Memverifikasi potongan klip & timing subtitle',
        'Menggabungkan segmen klip 9:16 ringkas',
        'Memasang overlay hook, CTA & audio VO',
        'Menyiapkan file MP4 untuk pratinjau instan',
      ],
      microCaptions: [
        'Memeriksa posisi potong tiap adegan...',
        'Menjalankan komposisi visual resolusi cepat...',
        'Menyelaraskan suara & tampilan teks layar...',
        'Memverifikasi pemutar pratinjau siap diputar...',
      ],
      tips: [
        {
          label: 'Uji Cepat',
          title: 'Cek Hook & Ritme Sebelum Final',
          body: 'Preview Cepat merender dalam resolusi ringan agar Anda dapat memeriksa transisi & timing teks dalam hitungan detik.',
        },
        {
          label: 'Sinkronisasi',
          title: 'Playhead Terhubung Ke Timeline',
          body: 'Saat video diputar, kartu adegan yang sedang aktif akan ikut tersorot otomatis.',
        },
        {
          label: 'Hemat Waktu',
          title: 'Kunci Perubahan Sebelum Render Final',
          body: 'Pastikan teks hook, subtitle, dan pilihan klip sudah pas sebelum merender kualitas penuh 1080p.',
        },
      ],
    };
  }

  if (stage === 'render_final') {
    return {
      title: 'Merender Video Final MP4',
      stageBadge: 'Render Final',
      pipeline: ['Komposisi 9:16', 'Encoding H.264', 'Video MP4 Siap'],
      steps: [
        'Memvalidasi jalur audio VO, BGM & semua klip sumber',
        'Merender ulang tiap adegan dengan penyesuaian warna',
        'Membakar subtitle, hook, CTA & mastering loudness',
        'Memastikan file .mp4 valid & siap diunduh',
      ],
      microCaptions: [
        'Memeriksa ketersediaan audio & klip sumber...',
        'Menyatukan potongan adegan presisi frame-by-frame...',
        'Menyeimbangkan kejernihan suara VO (-14 LUFS)...',
        'Memverifikasi header MP4 agar bebas error saat diunduh...',
      ],
      tips: [
        {
          label: 'Anti Gagal',
          title: 'Pemulihan Jalur & Filter Otomatis',
          body: 'Jika ada filter berat atau codec sumber yang unik, mesin render otomatis beralih ke mode aman agar video tetap selesai.',
        },
        {
          label: 'Kualitas MP4',
          title: 'Audio Standar Platform Sosial',
          body: 'Loudness VO diseimbangkan otomatis agar terdengar jelas dan lantang di TikTok, Reels, Shorts, maupun Shopee.',
        },
        {
          label: 'Unduh Aman',
          title: 'Verifikasi File Video Asli',
          body: 'Setiap unduhan memeriksa integritas file MP4 terlebih dahulu sebelum masuk ke folder perangkat Anda.',
        },
      ],
    };
  }

  if (stage === 'export_package') {
    return {
      title: 'Menyiapkan Paket Ekspor & ZIP',
      stageBadge: 'Ekspor Paket',
      pipeline: ['Video Final', 'Adaptasi Format', 'Paket Siap'],
      steps: [
        'Menyusun variasi safe-zone tiap platform target',
        'Membuat gambar sampul (cover) & teks caption',
        'Mengemas file video, cover, dan metadata',
        'Memverifikasi arsip ZIP & MP4 siap unduh',
      ],
      microCaptions: [
        'Menyesuaikan tata letak hook & CTA...',
        'Merender cover thumbnail beresolusi tajam...',
        'Menyatukan seluruh materi ke dalam paket...',
        'Memastikan integritas berkas siap diunduh...',
      ],
      tips: [
        {
          label: 'Multi-Platform',
          title: 'Safe Zone Otomatis Menyesuaikan',
          body: 'Posisi teks otomatis bergeser agar tidak tertutup ikon keranjang TikTok, Reels, atau Shopee.',
        },
        {
          label: 'Siap Posting',
          title: 'Lengkap Dengan Caption & Hashtag',
          body: 'File caption siap salin dan cover video langsung disertakan dalam paket ekspor Anda.',
        },
        {
          label: 'Validasi ZIP',
          title: 'Unduhan Terverifikasi Biner Asli',
          body: 'Sistem memastikan paket ZIP yang terunduh utuh dan bebas dari halaman HTML pengalihan.',
        },
      ],
    };
  }

  if (mode === 'affiliate' && stage === 'brief') {
    return {
      title: 'Meracik Brief Produk',
      stageBadge: 'Meracik Brief',
      pipeline: ['Sumber Input', 'Analisis Fakta', 'Product Brief'],
      steps: [
        'Memindai detail & sumber input produk',
        'Menyaring fitur & masalah audiens',
        'Memeriksa akurasi & keamanan klaim',
        'Menyusun ringkasan brief siap pakai',
      ],
      microCaptions: [
        'Membaca karakter produk secara menyeluruh...',
        'Mengidentifikasi nilai jual paling relevan...',
        'Menjaga akurasi fakta & batasan klaim...',
        'Merapikan struktur brief produk...',
      ],
      tips: [
        {
          label: 'Hook 3 Detik',
          title: 'Fokus Pada Satu Masalah Nyata',
          body: 'Penonton lebih cepat berhenti saat kalimat pembuka langsung menyentuh keluhan yang sering mereka alami.',
        },
        {
          label: 'Klaim Aman',
          title: 'Bukti Visual Lebih Kuat Dari Hiperbola',
          body: 'Tunjukkan tekstur, ukuran, atau cara kerja produk secara langsung agar kepercayaan calon pembeli langsung terbentuk.',
        },
        {
          label: 'Safe Zone 9:16',
          title: 'Sisakan Ruang Untuk Tombol Platform',
          body: 'Pastikan area kanan dan bagian bawah layar tetap lega agar teks penting tidak tertutup ikon like atau keranjang.',
        },
      ],
    };
  }

  if (mode === 'affiliate' && stage === 'script') {
    return {
      title: 'Menyusun Skrip Video',
      stageBadge: 'Menghasilkan Skrip',
      pipeline: ['Brief Produk', 'Racik Angle', 'Skrip Siap'],
      steps: [
        'Merancang hook pembuka pemicu minat',
        'Menulis dialog lisan yang natural',
        'Menyelaraskan visual B-roll & durasi',
        'Menuntaskan angle & ajakan CTA',
      ],
      microCaptions: [
        'Membangun scroll-stopper di detik pertama...',
        'Menyesuaikan ritme bicara agar terdengar natural...',
        'Memadukan narasi suara & arahan kamera...',
        'Menyelesaikan sentuhan akhir skrip...',
      ],
      tips: [
        {
          label: 'Tempo Bicara',
          title: 'Ritme Santai Lebih Persuasif',
          body: 'Kecepatan baca sekitar 120–140 kata per menit membuat intonasi terdengar akrab seperti rekomendasi teman.',
        },
        {
          label: 'Demonstrasi',
          title: 'Perlihatkan Produk Sedini Mungkin',
          body: 'Memunculkan produk dalam 2 detik pertama membantu penonton langsung memahami konteks tanpa perlu menebak.',
        },
        {
          label: 'Teleprompter',
          title: 'Gunakan Mode Melayang Saat Rekam',
          body: 'Aktifkan Teleprompter agar kontak mata tetap mengarah ke kamera sambil membaca poin penting dengan lancar.',
        },
      ],
    };
  }

  if (mode === 'creator' && stage === 'brief') {
    return {
      title: 'Meracik Brief Konten',
      stageBadge: 'Meracik Brief',
      pipeline: ['Bahan Riset', 'Sintesis Topik', 'Brief Konten'],
      steps: [
        'Mengumpulkan inti gagasan bahan riset',
        'Memetakan sudut pandang unik audiens',
        'Memisahkan fakta terverifikasi & opini',
        'Menyusun kerangka brief siap tulis',
      ],
      microCaptions: [
        'Menyatukan konteks dari seluruh bahan sumber...',
        'Mencari sudut bahasan yang paling memikat...',
        'Menjaga akurasi data dan poin penting...',
        'Membentuk kerangka brief kreator...',
      ],
      tips: [
        {
          label: 'Sudut Pandang',
          title: 'Satu Topik, Satu Fokus Utama',
          body: 'Video yang fokus membahas satu gagasan utama jauh lebih mudah diingat dan dibagikan ulang oleh penonton.',
        },
        {
          label: 'Retensi Awal',
          title: 'Buka Dengan Ketegangan Atau Pertanyaan',
          body: 'Berikan alasan jelas di 5 detik pertama mengapa penonton perlu menyimak pembahasan hingga akhir.',
        },
        {
          label: 'Riset Akurat',
          title: 'Bedakan Fakta Dan Opini',
          body: 'Menyampaikan konteks sumber dengan jujur membangun kredibilitas jangka panjang bagi channel Anda.',
        },
      ],
    };
  }

  return {
    title: 'Menyusun Skrip Kreator',
    stageBadge: 'Menghasilkan Skrip',
    pipeline: ['Setelan Gaya', 'Alur Narasi', 'Skrip Final'],
    steps: [
      'Menyusun alur pembuka, isi, & penutup',
      'Menulis narasi lisan sesuai gaya suara',
      'Menjaga transisi & retensi penonton',
      'Validasi target kata & catatan visual',
    ],
    microCaptions: [
      'Merancang struktur segmen pembuka hingga penutup...',
      'Mengolah diksi agar enak diucapkan di depan kamera...',
      'Menyeimbangkan kedalaman materi dan tempo video...',
      'Memfinalisasi naskah & catatan produksi...',
    ],
    tips: [
      {
        label: 'Pola Naskah',
        title: 'Variasikan Panjang Kalimat',
        body: 'Memadukan kalimat singkat dan penjelasan padat menjaga perhatian penonton tetap hidup di sepanjang video.',
      },
      {
        label: 'Voice Over',
        title: 'Uji Coba Suara Sebelum Rekam',
        body: 'Anda dapat langsung memutar pratinjau Voice Over atau menyalin naskah ke Teleprompter setelah selesai.',
      },
      {
        label: 'Produksi Rapi',
        title: 'Manfaatkan Catatan Visual',
        body: 'Sisipkan B-roll atau teks layar di pergantian segmen agar penonton tidak jenuh melihat satu frame statis.',
      },
    ],
  };
}
