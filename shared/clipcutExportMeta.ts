/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type SharedPlatformTarget = 'universal' | 'tiktok' | 'shopee' | 'reels' | 'shorts';
export type SharedCtaJenis = 'produk' | 'promo' | 'follow' | 'komentar' | 'keranjang';

export interface MinimalRencanaForExport {
  proyek?: string;
  judul_skrip?: string | null;
  durasi_audio?: number | null;
  produk?: {
    nama_produk?: string | null;
    preset?: string | null;
    kategori_produk?: string | null;
    hook_text?: string | null;
    cta_text?: string | null;
    social_caption?: string | null;
    hashtags?: string[] | null;
    angle?: string | null;
    comment_starters?: string[] | null;
  };
  pengaturan?: Record<string, any>;
  overlay?: {
    hook_text?: string | null;
    cta_text?: string | null;
    cta_jenis?: SharedCtaJenis | string | null;
    promo_badge_text?: string | null;
    durasi_video_total?: number | null;
  };
  slot?: Array<{
    fase_pacing?: string | null;
    peran_alur?: string | null;
    teks_asli?: string | null;
  }>;
}

const PLATFORM_LABELS: Record<Exclude<SharedPlatformTarget, 'universal'>, string> = {
  tiktok: 'TikTok',
  shopee: 'Shopee Video',
  reels: 'Instagram Reels',
  shorts: 'YouTube Shorts',
};

export function labelPlatform(platform: SharedPlatformTarget): string {
  if (platform === 'universal') return 'Universal';
  return PLATFORM_LABELS[platform] || platform;
}

export function adaptCtaForPlatform(params: {
  ctaText: string;
  ctaJenis?: SharedCtaJenis | string | null;
  platform: SharedPlatformTarget;
}): { ctaText: string; ctaJenis: SharedCtaJenis } {
  const { ctaText, ctaJenis, platform } = params;
  const rawText = String(ctaText || '').trim();
  const baseJenis = (ctaJenis as SharedCtaJenis) || 'produk';

  if (platform === 'reels') {
    const hasKeranjang = /keranjang|kranjang|kuning/i.test(rawText) || baseJenis === 'keranjang';
    const rewritten = hasKeranjang
      ? rawText
          .replace(/di\s+keranjang(\s+kiri|\s+bawah|\s+kuning)?/gi, 'di tautan bio atau komentar')
          .replace(/keranjang(\s+kiri|\s+bawah|\s+kuning)?/gi, 'tautan bio')
          .trim() || 'Cek produknya di tautan bio atau kolom komentar!'
      : rawText || 'Cek produknya di tautan bio atau kolom komentar!';
    return {
      ctaText: rewritten,
      ctaJenis: baseJenis === 'keranjang' ? 'produk' : baseJenis,
    };
  }

  if (platform === 'shorts') {
    const hasKeranjang = /keranjang|kranjang|kuning/i.test(rawText) || baseJenis === 'keranjang';
    const rewritten = hasKeranjang
      ? rawText
          .replace(/di\s+keranjang(\s+kiri|\s+bawah|\s+kuning)?/gi, 'di link deskripsi atau komentar pin')
          .replace(/keranjang(\s+kiri|\s+bawah|\s+kuning)?/gi, 'link deskripsi')
          .trim() || 'Cek produknya di link komentar pin!'
      : rawText || 'Cek produknya di link komentar pin!';
    return {
      ctaText: rewritten,
      ctaJenis: baseJenis === 'keranjang' ? 'produk' : baseJenis,
    };
  }

  if (platform === 'tiktok' || platform === 'shopee') {
    if (!rawText) {
      return {
        ctaText: 'Cek produknya di keranjang kiri sekarang!',
        ctaJenis: 'keranjang',
      };
    }
    return { ctaText: rawText, ctaJenis: baseJenis };
  }

  return {
    ctaText: rawText || 'Cek produknya di tautan sekarang!',
    ctaJenis: baseJenis,
  };
}

function slugHashtag(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

function sanitizeCodeBlockValue(raw: string): string {
  return String(raw || '')
    .replace(/```/g, "'''")
    .trim();
}

function extractInlineHashtags(text: string): string[] {
  const matches = String(text || '').match(/#[a-zA-Z0-9_]+/g) || [];
  return matches.map((tag) => `#${slugHashtag(tag)}`).filter((t) => t.length > 2);
}

function stripTrailingHashtagBlock(text: string): string {
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  while (lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (!last || /^(#[a-zA-Z0-9_]+\s*)+$/.test(last)) {
      lines.pop();
    } else {
      break;
    }
  }
  return lines.join('\n').trim();
}

function truncateCleanly(text: string, maxLen: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  if (lastSpace >= Math.floor(maxLen * 0.55)) {
    return sliced.slice(0, lastSpace).trim();
  }
  return sliced.trim();
}

export function buatKomentarPancinganIndonesia(
  rencana: MinimalRencanaForExport,
  platformOverride?: SharedPlatformTarget | null
): string[] {
  const provided = Array.isArray(rencana.produk?.comment_starters)
    ? rencana.produk!.comment_starters!.map((c) => String(c || '').trim()).filter(Boolean)
    : [];
  if (provided.length >= 4) {
    return provided.slice(0, 4);
  }

  const platform: SharedPlatformTarget =
    platformOverride || (rencana.pengaturan?.platform_target as SharedPlatformTarget) || 'universal';
  const namaProduk = String(rencana.produk?.nama_produk || rencana.proyek || 'produk ini').trim();
  const angleText = String(rencana.produk?.angle || '').trim();
  const promoBadge = String(rencana.overlay?.promo_badge_text || rencana.pengaturan?.promo_badge_text || '').trim();

  const tempatCek =
    platform === 'tiktok' || platform === 'shopee'
      ? 'keranjang kiri bawah'
      : platform === 'reels'
        ? 'tautan bio'
        : platform === 'shorts'
          ? 'link komentar pin'
          : 'tautan produk';

  const k1 = angleText
    ? `Jujur baru ngeh ternyata ngaruh banget ya buat ${angleText.toLowerCase()}! Kalian tim yang udah pernah nyobain ${namaProduk} atau baru mau checkout nih? Drop pengalaman kalian di bawah dong!`
    : `Jujur awal lihat kirain biasa aja, eh pas dipakai beneran ngebantu banget! Kalian tim yang udah punya ${namaProduk} atau masih maju-mundur mau coba nih? Komen di bawah ya!`;

  const k2 = `Kalau disuruh pilih untuk kebutuhan harian kamu, paling kepakai fitur atau varian yang mana nih dari ${namaProduk}? Tulis di komentar ya biar yang lain bisa baca review jujurnya juga!`;

  const k3 = `Ada yang pengen aku spill tes pemakaian lebih detail atau perbandingan varian ${namaProduk}? Komen request kalian di bawah ya, nanti aku buatin video lanjutannya!`;

  const k4 = promoBadge
    ? `Mumpung lagi ada ${promoBadge}, yang penasaran detail harga & pilihan variannya langsung cek ${tempatCek} sebelum stoknya tipis ya! Mau tanya-tanya dulu juga boleh banget komen di sini.`
    : `Yang mau tanya soal ukuran, cara pakai, atau stok terbarunya langsung tulis di komentar ya, nanti aku bantu jawab satu-satu! Detail lengkapnya udah aku sematin di ${tempatCek}.`;

  const seen = new Set<string>();
  const merged: string[] = [];
  for (const item of [...provided, k1, k2, k3, k4]) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(clean);
    if (merged.length >= 4) break;
  }
  return merged;
}

export function buatPaketCaptionUpload(
  rencana: MinimalRencanaForExport,
  platformOverride?: SharedPlatformTarget | null
): {
  platform_target: SharedPlatformTarget;
  title_hook: string;
  title_short: string;
  caption_body: string;
  caption: string;
  hashtags: string[];
  caption_txt: string;
  cta_text: string;
  hook_overlay: string;
  comment_starters: string[];
} {
  const platform: SharedPlatformTarget =
    platformOverride || (rencana.pengaturan?.platform_target as SharedPlatformTarget) || 'universal';
  const namaProduk = String(rencana.produk?.nama_produk || rencana.proyek || 'Produk Pilihan').trim();
  const presetKategori = String(rencana.produk?.preset || rencana.produk?.kategori_produk || 'umum')
    .trim()
    .toLowerCase();
  const hookRaw = String(rencana.overlay?.hook_text || rencana.produk?.hook_text || '').trim();
  const ctaRaw = String(rencana.overlay?.cta_text || rencana.produk?.cta_text || '').trim();
  const promoBadge = String(rencana.overlay?.promo_badge_text || rencana.pengaturan?.promo_badge_text || '').trim();
  const customCaptionRaw = String(rencana.produk?.social_caption || '').trim();

  const { ctaText } = adaptCtaForPlatform({
    ctaText: ctaRaw,
    ctaJenis: rencana.overlay?.cta_jenis,
    platform,
  });

  const titleHook = hookRaw
    ? truncateCleanly(hookRaw, 80)
    : `${namaProduk} — Review Singkat & Bukti Pakai`;
  const titleShort = hookRaw
    ? truncateCleanly(hookRaw, 50)
    : truncateCleanly(`Review ${namaProduk}`, 50);

  const poinUtama = (rencana.slot || [])
    .filter(
      (s) =>
        s.fase_pacing === 'body' ||
        s.peran_alur === 'Solusi' ||
        s.peran_alur === 'Bukti' ||
        s.peran_alur === 'Keinginan'
    )
    .map((s) => String(s.teks_asli || '').replace(/\s+/g, ' ').trim())
    .filter((t) => t.length >= 8)
    .slice(0, 2);

  const lines: string[] = [];
  if (hookRaw) {
    lines.push(hookRaw);
  }
  const prodLine = promoBadge ? `${namaProduk} [${promoBadge}]` : namaProduk;
  lines.push(prodLine);
  if (poinUtama.length) {
    lines.push(poinUtama.join(' ').slice(0, 180));
  }
  lines.push(ctaText);

  const tagSet = new Set<string>();
  const tambahTag = (t: string) => {
    const clean = slugHashtag(t);
    if (clean.length >= 3 && clean.length <= 28) {
      tagSet.add(`#${clean}`);
    }
  };

  if (Array.isArray(rencana.produk?.hashtags)) {
    rencana.produk!.hashtags!.forEach(tambahTag);
  }
  extractInlineHashtags(customCaptionRaw).forEach(tambahTag);

  for (const word of namaProduk.split(/\s+/).slice(0, 3)) {
    if (word.length >= 3) tambahTag(word);
  }
  tambahTag(namaProduk);

  if (presetKategori.includes('fashion')) {
    ['outfitrekomendasi', 'fashionfinds', 'racunoutfit', 'ootd'].forEach(tambahTag);
  } else if (presetKategori.includes('skincare') || presetKategori.includes('kecantikan')) {
    ['skincarereview', 'racunskincare', 'beautytips', 'glowup'].forEach(tambahTag);
  } else if (presetKategori.includes('elektronik') || presetKategori.includes('gadget')) {
    ['gadgetreview', 'racungadget', 'teknologi', 'barangunik'].forEach(tambahTag);
  } else if (presetKategori.includes('rumah')) {
    ['perlengkapanrumah', 'homedecor', 'racunbelanja', 'barangbermanfaat'].forEach(tambahTag);
  } else {
    ['rekomendasiproduk', 'reviewjujur', 'racunbelanja', 'belanjadirumah'].forEach(tambahTag);
  }

  if (platform === 'tiktok') ['tiktokaffiliate', 'fyp'].forEach(tambahTag);
  else if (platform === 'shopee') ['shopeevideo', 'racunshopee'].forEach(tambahTag);
  else if (platform === 'reels') ['reelsindonesia', 'rekomendasi'].forEach(tambahTag);
  else if (platform === 'shorts') ['youtubeshorts', 'shorts'].forEach(tambahTag);
  else ['affiliateindonesia', 'reviewproduk'].forEach(tambahTag);

  const hashtags = Array.from(tagSet).slice(0, 10);
  const generatedBody = lines.join('\n\n').trim();
  const customBody = stripTrailingHashtagBlock(customCaptionRaw);
  const captionBody = customBody || generatedBody;
  const caption = customCaptionRaw
    ? /#[a-zA-Z0-9_]+/.test(customCaptionRaw)
      ? customCaptionRaw
      : `${customBody}\n\n${hashtags.join(' ')}`.trim()
    : `${generatedBody}\n\n${hashtags.join(' ')}`.trim();

  const captionTxt =
    `Platform: ${labelPlatform(platform)}\n` +
    `Judul Hook: ${titleHook}\n\n` +
    `${caption}\n`;

  const commentStarters = buatKomentarPancinganIndonesia(rencana, platform);

  return {
    platform_target: platform,
    title_hook: titleHook,
    title_short: titleShort,
    caption_body: captionBody,
    caption,
    hashtags,
    caption_txt: captionTxt,
    cta_text: ctaText,
    hook_overlay: hookRaw || titleHook,
    comment_starters: commentStarters,
  };
}

export function buatMarkdownUploadItem(params: {
  rencana: MinimalRencanaForExport;
  videoFilename?: string;
  videoTitle?: string;
  orderNumber?: number;
  platformOverride?: SharedPlatformTarget | null;
}): string {
  const { rencana, videoFilename, videoTitle, orderNumber, platformOverride } = params;
  const paket = buatPaketCaptionUpload(rencana, platformOverride);
  const orderLabel =
    typeof orderNumber === 'number' && Number.isFinite(orderNumber)
      ? `Video ${String(orderNumber).padStart(2, '0')}`
      : 'Video';
  const displayTitle = String(
    videoTitle || rencana.judul_skrip || rencana.produk?.nama_produk || rencana.proyek || 'Video Upload'
  ).trim();
  const durasiSec = Number(rencana.overlay?.durasi_video_total || rencana.durasi_audio || 0);
  const durasiLabel = durasiSec > 0 ? `${Math.round(durasiSec)} detik` : '-';
  const angleLabel = String(rencana.produk?.angle || '').trim();
  const hashtagLine = paket.hashtags.join(' ');
  const fullCaptionBlock = `${paket.caption_body}\n\n${hashtagLine}`.trim();

  const sections: string[] = [
    `# Panduan Upload — ${orderLabel}: ${displayTitle}`,
    '',
    '> **1-Klik Salin:** Arahkan kursor atau ketuk tombol **Copy** di pojok kanan atas setiap kotak kode di bawah — setiap bagian berdiri sendiri sehingga tidak perlu memblok teks manual.',
    '',
    `- **File Video:** \`${videoFilename || '-'}\``,
    `- **Platform Target:** ${labelPlatform(paket.platform_target)}`,
    `- **Durasi:** ${durasiLabel}`,
    ...(angleLabel ? [`- **Angle / Konsep:** ${angleLabel}`] : []),
    '',
    '## 1. Judul Utama Video',
    '',
    '```text',
    sanitizeCodeBlockValue(paket.title_hook),
    '```',
    '',
    '## 2. Alternatif Judul Singkat',
    '',
    '```text',
    sanitizeCodeBlockValue(paket.title_short),
    '```',
    '',
    '## 3. Hook Cover / Teks Sampul',
    '',
    '```text',
    sanitizeCodeBlockValue(paket.hook_overlay),
    '```',
    '',
    '## 4. Caption Siap Tempel (Dengan Hashtag)',
    '',
    '```text',
    sanitizeCodeBlockValue(fullCaptionBlock),
    '```',
    '',
    '## 5. Isi Caption Saja (Tanpa Hashtag)',
    '',
    '```text',
    sanitizeCodeBlockValue(paket.caption_body),
    '```',
    '',
    '## 6. Metatag & Hashtag',
    '',
    '```text',
    sanitizeCodeBlockValue(hashtagLine),
    '```',
    '',
    '## 7. Teks CTA / Ajakan Aksi',
    '',
    '```text',
    sanitizeCodeBlockValue(paket.cta_text),
    '```',
    '',
    '## 8. Komentar Pancingan Interaksi (Bahasa Indonesia)',
    '',
    '### Komentar 1 — Pancing Pengalaman & Curhat Relatable',
    '',
    '```text',
    sanitizeCodeBlockValue(paket.comment_starters[0] || ''),
    '```',
    '',
    '### Komentar 2 — Pancing Pilih Varian / Kondisi Audiens',
    '',
    '```text',
    sanitizeCodeBlockValue(paket.comment_starters[1] || ''),
    '```',
    '',
    '### Komentar 3 — Pancing Diskusi Bukti & Request Video',
    '',
    '```text',
    sanitizeCodeBlockValue(paket.comment_starters[2] || ''),
    '```',
    '',
    '### Komentar 4 — Komentar Pin (Info Produk, Promo & CTA)',
    '',
    '```text',
    sanitizeCodeBlockValue(paket.comment_starters[3] || ''),
    '```',
    '',
  ];

  return sections.join('\n');
}

export function buatMarkdownRingkasanBatch(params: {
  campaignTitle: string;
  productName?: string;
  platformTarget?: SharedPlatformTarget | null;
  items: Array<{
    orderNumber: number;
    videoFilename: string;
    mdFilename: string;
    rencana: MinimalRencanaForExport;
    videoTitle?: string;
  }>;
}): string {
  const { campaignTitle, productName, platformTarget, items } = params;
  const headerLines: string[] = [
    `# Ringkasan Upload Batch — ${campaignTitle}`,
    '',
    `- **Produk / Topik:** ${productName || campaignTitle}`,
    `- **Total Video:** ${items.length} video`,
    `- **Platform Target:** ${labelPlatform(platformTarget || 'universal')}`,
    '',
    '> **1-Klik Salin:** Setiap item (Judul, Hook Cover, Caption, Hashtag, CTA, dan Komentar Pancingan) memakai kotak kode terpisah dengan tombol **Copy** di pojok kanan.',
    '',
    '| No | File Video | Panduan Lengkap (.md) | Judul Singkat |',
    '|---:|---|---|---|',
  ];

  for (const item of items) {
    const paket = buatPaketCaptionUpload(item.rencana, platformTarget);
    const safeTitle = paket.title_short.replace(/\|/g, '/');
    headerLines.push(
      `| ${item.orderNumber} | \`${item.videoFilename}\` | \`${item.mdFilename}\` | ${safeTitle} |`
    );
  }

  const bodyLines: string[] = [...headerLines, ''];

  for (const item of items) {
    const paket = buatPaketCaptionUpload(item.rencana, platformTarget);
    const orderLabel = String(item.orderNumber).padStart(2, '0');
    const displayTitle = String(item.videoTitle || paket.title_hook).trim();
    const hashtagLine = paket.hashtags.join(' ');
    const fullCaptionBlock = `${paket.caption_body}\n\n${hashtagLine}`.trim();

    bodyLines.push(
      '---',
      '',
      `## Video ${orderLabel} — ${displayTitle}`,
      '',
      `File Video: \`${item.videoFilename}\` · File Panduan: \`${item.mdFilename}\``,
      '',
      '### Judul Utama Video',
      '',
      '```text',
      sanitizeCodeBlockValue(paket.title_hook),
      '```',
      '',
      '### Alternatif Judul Singkat',
      '',
      '```text',
      sanitizeCodeBlockValue(paket.title_short),
      '```',
      '',
      '### Hook Cover / Teks Sampul',
      '',
      '```text',
      sanitizeCodeBlockValue(paket.hook_overlay),
      '```',
      '',
      '### Caption Siap Tempel (Dengan Hashtag)',
      '',
      '```text',
      sanitizeCodeBlockValue(fullCaptionBlock),
      '```',
      '',
      '### Metatag & Hashtag',
      '',
      '```text',
      sanitizeCodeBlockValue(hashtagLine),
      '```',
      '',
      '### Teks CTA',
      '',
      '```text',
      sanitizeCodeBlockValue(paket.cta_text),
      '```',
      '',
      '### Komentar Pancingan 1 — Pengalaman & Diskusi',
      '',
      '```text',
      sanitizeCodeBlockValue(paket.comment_starters[0] || ''),
      '```',
      '',
      '### Komentar Pancingan 2 — Pin Info Produk & CTA',
      '',
      '```text',
      sanitizeCodeBlockValue(paket.comment_starters[3] || paket.comment_starters[1] || ''),
      '```',
      ''
    );
  }

  return bodyLines.join('\n');
}
