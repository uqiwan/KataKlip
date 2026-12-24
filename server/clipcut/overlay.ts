import crypto from "node:crypto";
import fs from "node:fs";
import { snapWaktuAtas } from "./config.ts";
import { ffmpegHasFilter } from "./ffmpeg.ts";
import { detectOverlayTruncation } from "../../shared/clipcutBlueprintSync.ts";
import { groupCaptionWords } from "../../shared/clipcutCaptionReframe.ts";
import type { RenderedCtaAssets } from "./cta_renderer.ts";
import type {
  CtaJenis,
  FontGaya,
  InfoProyek,
  KonfigurasiData,
  OverlayInfo,
  PlatformTarget,
  SlotRencana,
  StrategiCta,
  StrategiHook,
  SubtitlePosisi,
  WatermarkPosisi,
} from "./types.ts";

const KATA_TUGAS_HOOK = new Set([
  "YANG", "BUAT", "UNTUK", "DARI", "DAN", "TAPI", "KALAU", "KALO", "ATAU",
  "DI", "KE", "INI", "ITU", "NGGAK", "NGGA", "GA", "GAK", "TIDAK",
  "SIH", "YA", "DONG", "DEH", "NIH", "TUH", "BIAR", "AGAR", "SAAT", "PAS",
  "LAGI", "MAU", "BISA", "SUDAH", "UDAH", "MASIH", "KARENA", "SOALNYA",
]);

const KATA_PRIORITAS_PENEKANAN = new Set([
  "SESAK", "SEMPIT", "ROBIK", "ROBEK", "JUMBO", "KUSUT", "PANAS", "LECEK",
  "MAHAL", "GAGAL", "SALAH", "AWET", "KUAT", "NYAMAN", "SOLUSI", "HEMAT",
  "DISKON", "PROMO", "MURAH", "WAJIB", "JANGAN", "ANTI", "SUPER", "TERBAIK",
  "MELAR", "TEBAL", "ADEM", "RAPUH", "LONGGAR", "MEWAH", "ORIGINAL",
]);

export function cariFontTebal(fontKustom = "", fontGaya: FontGaya = "tebal_modern"): string | null {
  const kandidatRounded = [
    fontKustom,
    "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf",
    "/Library/Fonts/Arial Rounded Bold.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
  ];
  const kandidatMinimal = [
    fontKustom,
    "/System/Library/Fonts/HelveticaNeue.ttc",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/Library/Fonts/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
  ];
  const kandidatModern = [
    fontKustom,
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/Library/Fonts/Arial Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
  ];
  const pool =
    fontGaya === "rounded"
      ? kandidatRounded
      : fontGaya === "minimalis"
        ? kandidatMinimal
        : kandidatModern;
  for (const k of pool.filter(Boolean)) {
    if (fs.existsSync(k)) return k;
  }
  return null;
}

export function namaFontAss(fontGaya: FontGaya = "tebal_modern"): string {
  if (fontGaya === "rounded") {
    if (
      fs.existsSync("/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf") ||
      fs.existsSync("/Library/Fonts/Arial Rounded Bold.ttf")
    ) {
      return "Arial Rounded MT Bold";
    }
  }
  if (fontGaya === "minimalis") {
    if (fs.existsSync("/System/Library/Fonts/HelveticaNeue.ttc")) return "Helvetica Neue";
    if (fs.existsSync("/System/Library/Fonts/Supplemental/Arial.ttf")) return "Arial";
    return "DejaVu Sans";
  }
  if (fs.existsSync("/System/Library/Fonts/Supplemental/Arial Bold.ttf")) {
    return "Arial";
  }
  return "DejaVu Sans";
}

export function hitungSafeZonePlatform(cfg: KonfigurasiData): {
  hookY: number;
  proofY: number;
  subMarginBawah: number;
  subMarginKanan: number;
  ctaYKeranjang: number;
  ctaYFollow: number;
  ctaReasonMarginBawah: number;
} {
  const sy = cfg.tinggi / 1920;
  const sx = cfg.lebar / 1080;
  const p = cfg.platform_target || "tiktok";
  const posSub: SubtitlePosisi = cfg.subtitle_posisi || "standar";
  const offsetSubY = posSub === "bawah" ? -85 : posSub === "agak_atas" ? 95 : 0;
  const resolveSubMargin = (baseSubPx: number, minPx: number) => {
    if (posSub === "atas") return Math.round(cfg.tinggi * 0.72);
    if (posSub === "tengah") return Math.round(cfg.tinggi * 0.46);
    return Math.max(minPx, Math.round((baseSubPx + offsetSubY) * sy));
  };
  const resolveHookY = (defaultTopPx: number) => {
    if (cfg.hook_posisi === "tengah") return Math.round(cfg.tinggi * 0.44);
    if (cfg.hook_posisi === "bawah") return Math.round(cfg.tinggi * 0.68);
    return Math.max(36, Math.round(defaultTopPx * sy));
  };

  if (p === "universal") {
    const hookY = resolveHookY(235);
    const baseSub = Math.max(460, cfg.subtitle_margin_bawah || 480);
    const subMarginBawah = resolveSubMargin(baseSub, 120);
    return {
      hookY,
      proofY: hookY + Math.round(30 * sy),
      subMarginBawah,
      subMarginKanan: Math.max(60, Math.round(165 * sx)),
      ctaYKeranjang: Math.round(cfg.tinggi * 0.74),
      ctaYFollow: Math.round(cfg.tinggi * 0.48),
      ctaReasonMarginBawah: subMarginBawah + Math.round(108 * sy),
    };
  }

  if (p === "reels" || p === "shorts") {
    const hookY = resolveHookY(230);
    const baseSub = Math.max(360, cfg.subtitle_margin_bawah || 480);
    const subMarginBawah = resolveSubMargin(Math.max(480, baseSub), 120);
    return {
      hookY,
      proofY: hookY + Math.round(32 * sy),
      subMarginBawah,
      subMarginKanan: Math.max(60, Math.round(165 * sx)),
      ctaYKeranjang: Math.round(cfg.tinggi * 0.74),
      ctaYFollow: Math.round(cfg.tinggi * 0.48),
      ctaReasonMarginBawah: subMarginBawah + Math.round(108 * sy),
    };
  }

  // TikTok & Shopee Video
  const hookY = resolveHookY(215);
  const subMarginBawah = resolveSubMargin(Math.max(cfg.subtitle_margin_bawah || 445, 445), 110);
  return {
    hookY,
    proofY: hookY + Math.round(26 * sy),
    subMarginBawah,
    subMarginKanan: Math.max(60, Math.round(160 * sx)),
    ctaYKeranjang: Math.round(cfg.tinggi * 0.76),
    ctaYFollow: Math.round(cfg.tinggi * 0.50),
    ctaReasonMarginBawah: subMarginBawah + Math.round(108 * sy),
  };
}

const KATA_AKHIR_TERLARANG_HOOK = new Set([
  "DAN", "ATAU", "TAPI", "TETAPI", "NAMUN", "YANG", "DENGAN", "UNTUK", "BUAT",
  "DI", "KE", "DARI", "KARENA", "SEHINGGA", "SAAT", "PAS", "KALAU", "KALO",
  "AGAR", "BIAR", "KURANG", "SANGAT", "TERLALU", "CUKUP", "LEBIH", "PALING",
  "MAKIN", "TETAP", "TIDAK", "NGGAK", "NGGA", "GA", "GAK", "BANGET",
]);

function rapikanKalimatMaksKata(teks: string, maksKata: number): string {
  const kata = teks.trim().split(/\s+/).filter(Boolean).slice(0, maksKata);
  while (kata.length > 2) {
    const lastClean = kata[kata.length - 1].replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (!KATA_AKHIR_TERLARANG_HOOK.has(lastClean)) break;
    kata.pop();
  }
  if (!kata.length) return "";
  return kata.join(" ").replace(/^[ ,.;:-]+|[ ,.;:-]+$/g, "").toUpperCase();
}

export function pilihKataPenekanan(
  teksKapital: string,
  infoProyek?: Partial<InfoProyek> | null
): string[] {
  const kataProduk = new Set<string>();
  const namaProduk = String(infoProyek?.nama_produk || "").toUpperCase();
  for (const kp of namaProduk.match(/[A-Z0-9]+/g) || []) {
    if (kp.length >= 3 && !KATA_TUGAS_HOOK.has(kp)) {
      kataProduk.add(kp);
    }
  }

  const kandidat: Array<[number, number, string]> = [];
  const tokens = teksKapital.split(/\s+/).filter(Boolean);
  tokens.forEach((tok, idx) => {
    const bersih = tok.toUpperCase().replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, "");
    if (!bersih || KATA_TUGAS_HOOK.has(bersih)) return;
    let skor = 0;
    if (KATA_PRIORITAS_PENEKANAN.has(bersih)) skor += 10;
    if (kataProduk.has(bersih)) skor += 8;
    if (tok.endsWith("?") || tok.endsWith("!")) skor += 5;
    if (idx >= tokens.length - 2) skor += 2;
    if (bersih.length >= 5) skor += 2;
    kandidat.push([skor, bersih.length, bersih]);
  });

  if (!kandidat.length) return [];
  kandidat.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const hasil: string[] = [];
  for (const [, , kata] of kandidat) {
    if (!hasil.includes(kata)) hasil.push(kata);
    if (hasil.length >= 2) break;
  }
  return hasil;
}

function bersihkanPengisiKalimat(teks: string): string {
  const orig = teks.trim();
  const cleaned = orig
    .replace(
      /^(halo|hai|hi|guys|teman-teman|bestie|sobat|kali ini|jadi|nah|oke|yuk|kalau kamu|buat kamu yang|sering banget|pernah gak sih|pernah nggak sih|pernah gak|pernah nggak|sering gak|sering nggak|tau nggak sih|tahu nggak sih)\b[\s,:-]*/i,
      ""
    )
    .replace(/^(cari|masih|sering|tapi|kalau|memang|beneran)\b[\s,:-]*/i, "")
    .replace(/^(banget|sekali|sangat)\b[\s,:-]*/i, "")
    .trim();
  const cleanWords = cleaned.split(/\s+/).filter(Boolean);
  return cleanWords.length >= 2 ? cleaned : orig;
}

function kataProdukUtama(infoProyek?: Partial<InfoProyek> | null): string {
  const raw = String(infoProyek?.nama_produk || "").trim();
  if (!raw) return "PRODUK INI";
  const words = raw
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z0-9-]/g, ""))
    .filter((w) => w.length >= 3 && !KATA_TUGAS_HOOK.has(w.toUpperCase()));
  return words.slice(0, 2).join(" ").toUpperCase() || "PRODUK INI";
}

export function buatHookText(
  infoProyek: Partial<InfoProyek> | null | undefined,
  slots: Array<Record<string, any>>,
  cfg: KonfigurasiData
): { hookText: string; sumber: string; strategi: StrategiHook } {
  const strategi: StrategiHook = infoProyek?.strategi_hook || cfg.strategi_hook || "auto";
  const manual = infoProyek?.hook_text;
  if (typeof manual === "string" && manual.trim()) {
    return {
      hookText: rapikanKalimatMaksKata(manual, cfg.hook_text_kata_maks),
      sumber: "manual",
      strategi,
    };
  }

  const openingSegOverlay = slots
    .find(
      (s) =>
        (s.fase_pacing === "opening" || s.peran_alur === "Hook" || s === slots[0]) &&
        String(s.overlay_segmen || "").trim()
    )
    ?.overlay_segmen;
  if (typeof openingSegOverlay === "string" && openingSegOverlay.trim()) {
    return {
      hookText: rapikanKalimatMaksKata(openingSegOverlay, cfg.hook_text_kata_maks),
      sumber: "gagaswara_segmen",
      strategi,
    };
  }

  const produkSingkat = kataProdukUtama(infoProyek);
  const hookSlotTeks = slots
    .filter(
      (s, idx) =>
        (s.fase_pacing === "opening" || s.peran_alur === "Hook" || (!s.fase_pacing && idx === 0)) &&
        String(s.teks_asli || "").trim()
    )
    .map((s) => String(s.teks_asli).trim())
    .join(" ");
  const masalahTeks = slots
    .filter(
      (s) =>
        (s.peran_alur === "Masalah" ||
          (s.fase_pacing === "opening" &&
            /masalah|before|pain|problem|risiko/i.test(String(s.peran_alur || "")))) &&
        String(s.teks_asli || "").trim()
    )
    .map((s) => String(s.teks_asli).trim())
    .join(" ");
  const buktiTeks = slots
    .filter(
      (s) =>
        (s.peran_alur === "Bukti" ||
          (s.fase_pacing === "body" &&
            /bukti|proof|demo|hasil|test/i.test(String(s.peran_alur || "")))) &&
        String(s.teks_asli || "").trim()
    )
    .map((s) => String(s.teks_asli).trim())
    .join(" ");
  const keinginanTeks = slots
    .filter(
      (s) =>
        (s.peran_alur === "Keinginan" ||
          (s.fase_pacing === "body" &&
            /keinginan|after|hasil|transform|benefit/i.test(String(s.peran_alur || "")))) &&
        String(s.teks_asli || "").trim()
    )
    .map((s) => String(s.teks_asli).trim())
    .join(" ");

  if (strategi === "larangan") {
    const base = masalahTeks
      ? `STOP PAKAI YANG ${bersihkanPengisiKalimat(masalahTeks)}`
      : `JANGAN BELI ${produkSingkat} SEBELUM CEK INI!`;
    let out = rapikanKalimatMaksKata(base, Math.min(cfg.hook_text_kata_maks, 7));
    if (!out.endsWith("!")) out += "!";
    return { hookText: out, sumber: "strategi_larangan", strategi };
  }

  if (strategi === "bukti_ekstrem") {
    const base = buktiTeks
      ? `LIHAT BUKTI ${bersihkanPengisiKalimat(buktiTeks)}`
      : `TES KETAHANAN ${produkSingkat} BIKIN KAGET!`;
    let out = rapikanKalimatMaksKata(base, Math.min(cfg.hook_text_kata_maks, 7));
    if (!out.endsWith("!") && !out.endsWith("?")) out += "!";
    return { hookText: out, sumber: "strategi_bukti_ekstrem", strategi };
  }

  if (strategi === "curiosity_gap") {
    const base = `PANTESAN ${produkSingkat} SELALU LUDES...`;
    return {
      hookText: rapikanKalimatMaksKata(base, Math.min(cfg.hook_text_kata_maks, 6)),
      sumber: "strategi_curiosity_gap",
      strategi,
    };
  }

  if (strategi === "before_after") {
    const base = keinginanTeks
      ? `AUTO ${bersihkanPengisiKalimat(keinginanTeks)}`
      : `BEDA NYATA PAKAI ${produkSingkat}!`;
    let out = rapikanKalimatMaksKata(base, Math.min(cfg.hook_text_kata_maks, 6));
    if (!out.endsWith("!")) out += "!";
    return { hookText: out, sumber: "strategi_before_after", strategi };
  }

  if (strategi === "value_anchor") {
    const base = `KUALITAS PREMIUM ${produkSingkat} HARGA HEMAT?!`;
    return {
      hookText: rapikanKalimatMaksKata(base, Math.min(cfg.hook_text_kata_maks, 7)),
      sumber: "strategi_value_anchor",
      strategi,
    };
  }

  if (masalahTeks) {
    const gabung = bersihkanPengisiKalimat(masalahTeks);
    let teksAuto = rapikanKalimatMaksKata(gabung, Math.min(cfg.hook_text_kata_maks, 7));
    if (teksAuto) {
      if (!teksAuto.endsWith("?") && !teksAuto.endsWith("!")) teksAuto += "?";
      return {
        hookText: teksAuto,
        sumber: strategi === "pain_callout" ? "strategi_pain_callout" : "otomatis_masalah",
        strategi,
      };
    }
  }

  if (hookSlotTeks) {
    const bersih = bersihkanPengisiKalimat(hookSlotTeks);
    return {
      hookText: rapikanKalimatMaksKata(bersih || hookSlotTeks, Math.min(cfg.hook_text_kata_maks, 7)),
      sumber: strategi === "pain_callout" ? "strategi_pain_callout" : "otomatis_hook",
      strategi,
    };
  }
  return { hookText: "WAJIB CEK PRODUK INI!", sumber: "default", strategi };
}

export function buatCtaText(
  infoProyek: Partial<InfoProyek> | null | undefined,
  slots: Array<Record<string, any>>,
  cfg: KonfigurasiData
): { ctaText: string; sumber: string } {
  const manual = infoProyek?.cta_text;
  if (typeof manual === "string" && manual.trim()) {
    return { ctaText: manual.trim().split(/\s+/).slice(0, 8).join(" "), sumber: "manual" };
  }

  const closingSegOverlay = slots
    .find(
      (s) =>
        (s.fase_pacing === "closing" || s.peran_alur === "CTA") &&
        String(s.overlay_segmen || "").trim()
    )
    ?.overlay_segmen;
  if (typeof closingSegOverlay === "string" && closingSegOverlay.trim()) {
    return {
      ctaText: closingSegOverlay.trim().split(/\s+/).slice(0, 8).join(" "),
      sumber: "gagaswara_segmen",
    };
  }

  const ctaTeks = slots
    .filter(
      (s) =>
        (s.fase_pacing === "closing" || s.peran_alur === "CTA") &&
        String(s.teks_asli || "").trim()
    )
    .map((s) => String(s.teks_asli).trim());
  if (ctaTeks.length) {
    const gabung = ctaTeks.join(" ");
    const low = gabung.toLowerCase();
    if (/\b(follow|ikuti|ikutan|subscribe|subrek)\b/.test(low)) {
      return { ctaText: gabung, sumber: "otomatis_follow" };
    }
    return { ctaText: gabung, sumber: "otomatis_cta" };
  }

  const genre = String(slots[0]?.narrative_genre || "");
  if (genre === "creator_storytelling" || genre === "education_explainer" || genre === "cinematic_vlog") {
    return {
      ctaText: "Follow & simpan biar gak ketinggalan kelanjutannya",
      sumber: "default_story",
    };
  }
  return { ctaText: cfg.cta_text_default, sumber: "default" };
}

export function deteksiJenisCta(
  infoProyek: Partial<InfoProyek> | null | undefined,
  slots: Array<Record<string, any>>,
  ctaText = "",
  platformTarget: PlatformTarget = "universal",
  explicitJenis?: CtaJenis | null
): { jenis: CtaJenis; posisiKiri: boolean } {
  const teksCtaVo = slots
    .filter((s) => s.fase_pacing === "closing" || s.peran_alur === "CTA")
    .map((s) => String(s.teks_asli || ""))
    .join(" ");
  const gabung = [String(infoProyek?.cta_text || ""), ctaText, teksCtaVo]
    .join(" ")
    .toLowerCase();

  if (
    explicitJenis === "produk" ||
    explicitJenis === "promo" ||
    explicitJenis === "follow" ||
    explicitJenis === "komentar" ||
    explicitJenis === "keranjang"
  ) {
    return {
      jenis: explicitJenis,
      posisiKiri: explicitJenis === "keranjang" && (gabung.includes("kiri") || !gabung.includes("tengah")),
    };
  }

  if (/\b(komen|komentar|comment|ketik)\b/.test(gabung)) {
    return { jenis: "komentar", posisiKiri: false };
  }
  if (/\b(follow|ikuti|ikutan|subscribe|subrek|akun|profil)\b/.test(gabung)) {
    return { jenis: "follow", posisiKiri: false };
  }
  if (/\b(promo|diskon|flash|voucher|gratis|ongkir|terbatas)\b/.test(gabung)) {
    return { jenis: "promo", posisiKiri: false };
  }
  if (
    (platformTarget === "tiktok" || platformTarget === "shopee") &&
    gabung.includes("keranjang")
  ) {
    return { jenis: "keranjang", posisiKiri: gabung.includes("kiri") || !gabung.includes("tengah") };
  }
  return { jenis: "produk", posisiKiri: false };
}

function ekstrakFrasaAlasanCta(teks: string): string {
  const raw = teks.trim();
  if (!raw) return "";
  const m = raw.match(/\b(mumpung|selagi|biar|supaya|sebelum|promo|diskon|gratis|stok|hemat|garansi)\b[\s\S]*/i);
  if (m && m[0]) {
    return rapikanKalimatMaksKata(bersihkanPengisiKalimat(m[0]), 6);
  }
  return "";
}

export function buatPaketCta(
  infoProyek: Partial<InfoProyek> | null | undefined,
  slots: Array<Record<string, any>>,
  cfg: KonfigurasiData,
  ctaText: string,
  ctaJenis: CtaJenis,
  ctaPosisiKiri: boolean
): {
  strategiCta: StrategiCta;
  ctaAlasan: string;
  ctaInstruksi: string;
} {
  const teksCtaVo = slots
    .filter(
      (s) =>
        (s.fase_pacing === "closing" || s.peran_alur === "CTA") &&
        String(s.teks_asli || "").trim()
    )
    .map((s) => String(s.teks_asli).trim())
    .join(" ");
  const teksKeinginanVo = slots
    .filter(
      (s) =>
        (s.peran_alur === "Keinginan" ||
          (s.fase_pacing === "body" &&
            /keinginan|after|hasil|manfaat|nyaman|transform/i.test(String(s.peran_alur || "")))) &&
        String(s.teks_asli || "").trim()
    )
    .map((s) => String(s.teks_asli).trim())
    .join(" ");
  const gabunganCta = [String(infoProyek?.cta_text || ""), ctaText, teksCtaVo].join(" ").toLowerCase();
  const isUniversal = (cfg.platform_target || "universal") === "universal";

  let strategi: StrategiCta =
    (infoProyek?.strategi_cta as StrategiCta | null | undefined) ||
    (cfg.strategi_cta as StrategiCta | undefined) ||
    "auto";

  if (strategi === "auto") {
    if (ctaJenis === "follow") {
      strategi = "sosial_follow";
    } else if (
      ctaJenis === "promo" ||
      /\b(promo|diskon|stok|terbatas|habis|gratis|ongkir|hemat|mumpung|selagi|buruan)\b/.test(gabunganCta)
    ) {
      strategi = "urgensi_promo";
    } else if (teksKeinginanVo) {
      strategi = "manfaat_langsung";
    } else {
      strategi = "jaminan_kualitas";
    }
  }

  let ctaInstruksi: string;
  if (ctaJenis === "follow") {
    if (/\b(simpan|save)\b/.test(gabunganCta)) {
      ctaInstruksi = "SIMPAN & FOLLOW AKUN";
    } else {
      ctaInstruksi = "FOLLOW UNTUK REKOMENDASI";
    }
  } else if (ctaJenis === "komentar") {
    ctaInstruksi = "KOMEN UNTUK INFO PRODUK";
  } else if (ctaJenis === "promo") {
    ctaInstruksi = "AMBIL PROMONYA SEKARANG";
  } else if (ctaJenis === "keranjang" && !isUniversal) {
    if (/\b(ukuran|size|varian|warna)\b/.test(gabunganCta)) {
      ctaInstruksi = ctaPosisiKiri ? "PILIH DI KERANJANG KIRI" : "PILIH VARIAN DI KERANJANG";
    } else if (/\b(tap|pencet|klik)\b/.test(gabunganCta)) {
      ctaInstruksi = ctaPosisiKiri ? "TAP KERANJANG KIRI BAWAH" : "TAP KERANJANG SEKARANG";
    } else {
      ctaInstruksi = ctaPosisiKiri ? "CEK KERANJANG KIRI BAWAH" : "CEK KERANJANG SEKARANG";
    }
  } else if (/\b(ukuran|size|varian|warna)\b/.test(gabunganCta)) {
    ctaInstruksi = "PILIH VARIAN DI TAUTAN";
  } else if (/\b(tap|pencet|klik)\b/.test(gabunganCta)) {
    ctaInstruksi = "TAP TAUTAN PRODUK SEKARANG";
  } else {
    ctaInstruksi = "CEK PRODUK DI TAUTAN INI";
  }

  const manualAlasan = String(infoProyek?.cta_alasan || cfg.cta_alasan_default || "").trim();
  let ctaAlasan = manualAlasan ? rapikanKalimatMaksKata(manualAlasan, 6) : "";

  if (!ctaAlasan) {
    ctaAlasan = ekstrakFrasaAlasanCta(ctaText) || ekstrakFrasaAlasanCta(teksCtaVo);
  }
  if (!ctaAlasan && strategi === "manfaat_langsung" && teksKeinginanVo) {
    ctaAlasan = rapikanKalimatMaksKata(bersihkanPengisiKalimat(teksKeinginanVo), 6);
  }
  if (!ctaAlasan && strategi === "jaminan_kualitas") {
    const buktiKlip = slots.flatMap((s) => s.label_bukti || []).find((lb) => LABEL_BUKTI_CALLOUT[lb]);
    if (buktiKlip) {
      ctaAlasan = `${LABEL_BUKTI_CALLOUT[buktiKlip]} · SIAP PAKAI`;
    }
  }
  if (!ctaAlasan) {
    if (strategi === "urgensi_promo") {
      ctaAlasan = "MUMPUNG PROMO & STOK TERSEDIA";
    } else if (strategi === "sosial_follow") {
      ctaAlasan = "BIAR GAK KELEWAT REKOMENDASI";
    } else if (ctaJenis === "komentar") {
      ctaAlasan = "TULIS KATA KUNCI DI KOMENTAR";
    } else if (strategi === "jaminan_kualitas") {
      ctaAlasan = "KUALITAS TERUJI · BISA PILIH VARIAN";
    } else {
      ctaAlasan = "BIAR LEBIH NYAMAN SETIAP HARI";
    }
  }

  return {
    strategiCta: strategi,
    ctaAlasan,
    ctaInstruksi,
  };
}

function timingsSfxKetik(karTimings: number[], minInterval: number): number[] {
  const hasil: number[] = [];
  let terakhir = -999;
  for (const t of karTimings) {
    if (t - terakhir >= minInterval) {
      hasil.push(Number(t.toFixed(4)));
      terakhir = t;
    }
  }
  return hasil;
}

const LABEL_BUKTI_CALLOUT: Record<string, string> = {
  bahan: "BAHAN PREMIUM",
  jahitan: "JAHITAN RAPI",
  detail_produk: "DETAIL PRODUK",
  brand_kemasan: "ORIGINAL PACK",
  dikenakan_model: "ON-BODY FIT",
  tampilan_keseluruhan: "FULL LOOK",
  ukuran: "PAS DI BADAN",
  lebar_pinggang: "PINGGANG NYAMAN",
};

function buatProofCallouts(
  slots: Array<Record<string, any>>,
  hookAkhir: number,
  ctaMulai: number,
  promoBadgeText?: string | null,
  hookText?: string | null,
  ctaText?: string | null
): Array<{ mulai: number; akhir: number; teks: string; peran: string }> {
  const callouts: Array<{ mulai: number; akhir: number; teks: string; peran: string }> = [];
  const usedTexts = new Set<string>();
  if (hookText) usedTexts.add(hookText.trim().toUpperCase());
  if (ctaText) usedTexts.add(ctaText.trim().toUpperCase());
  let lastStart = -99;

  const isBodyOrMid = (s: Record<string, any>) =>
    s.fase_pacing === "body" ||
    ["Solusi", "Bukti", "Keinginan"].includes(String(s.peran_alur || ""));

  const customBadge = String(promoBadgeText || "")
    .replace(/[\r\n\t\0<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 28)
    .toUpperCase();

  if (customBadge) {
    const midCandidates = slots.filter(isBodyOrMid);
    const orderedCandidates = [
      ...midCandidates.filter(
        (s) => s.peran_alur === "Bukti" || /bukti|proof|hasil|before|after/i.test(String(s.peran_alur || ""))
      ),
      ...midCandidates.filter((s) => s.peran_alur === "Solusi"),
      ...midCandidates,
    ];
    const seen = new Set<Record<string, any>>();
    for (const s of orderedCandidates) {
      if (seen.has(s)) continue;
      seen.add(s);
      const sStart = Math.max(Number(s.mulai || 0), hookAkhir + 0.15);
      const sEnd = Math.min(Number(s.akhir || 0), ctaMulai - 0.12);
      if (sEnd - sStart >= 1.0) {
        const durBadge = Math.min(2.0, sEnd - sStart);
        callouts.push({
          mulai: Number(sStart.toFixed(3)),
          akhir: Number((sStart + durBadge).toFixed(3)),
          teks: customBadge,
          peran: String(s.segmen_nama || s.peran_alur || "Bukti"),
        });
        usedTexts.add(customBadge);
        lastStart = sStart;
        break;
      }
    }
    if (callouts.length === 0 && ctaMulai - hookAkhir > 1.6) {
      const midStart = Number(((hookAkhir + ctaMulai) * 0.5 - 0.9).toFixed(3));
      const clampedStart = Math.max(hookAkhir + 0.2, midStart);
      const durBadge = Math.min(1.85, Math.max(1.0, ctaMulai - clampedStart - 0.15));
      callouts.push({
        mulai: clampedStart,
        akhir: Number((clampedStart + durBadge).toFixed(3)),
        teks: customBadge,
        peran: "Bukti",
      });
      usedTexts.add(customBadge);
      lastStart = clampedStart;
    }
  }

  for (const s of slots) {
    if (!isBodyOrMid(s)) continue;
    const peran = String(s.segmen_nama || s.peran_alur || "Isi");
    const sStart = Math.max(Number(s.mulai || 0), hookAkhir + 0.15);
    const sEnd = Math.min(Number(s.akhir || 0), ctaMulai - 0.12);
    if (sEnd - sStart < 1.1) continue;
    if (Math.abs(sStart - lastStart) < 2.2 || callouts.some((c) => Math.abs(sStart - c.mulai) < 2.2)) {
      continue;
    }

    const rawTeks = String(s.teks_asli || "").trim();
    let badgeText = "";

    // Priority 1: Gagaswara segment overlay_text
    const gagaswaraOv = String(s.overlay_segmen || "")
      .replace(/[\r\n\t\0<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase();
    if (gagaswaraOv && !usedTexts.has(gagaswaraOv)) {
      badgeText = gagaswaraOv.slice(0, 26);
    }

    // Priority 2: Numeric proof inside spoken line
    if (!badgeText) {
      const numMatch = rawTeks.match(/\b\d+(?:[.,]\d+)?\s*(?:%|ribu|rb|jam|hari|kali|gram|ml|cm|kg|persen)?\b/i);
      if (numMatch) {
        const idx = rawTeks.indexOf(numMatch[0]);
        const frag = rawTeks
          .slice(Math.max(0, idx), Math.min(rawTeks.length, idx + 24))
          .split(/\s+/)
          .slice(0, 3)
          .join(" ")
          .replace(/[^A-Za-z0-9 %.-]/g, "")
          .trim()
          .toUpperCase();
        if (frag.length >= 3) badgeText = frag;
      }
    }

    // Priority 3: Visual proof tags
    if (!badgeText) {
      for (const lb of s.label_bukti || []) {
        const mapped = LABEL_BUKTI_CALLOUT[String(lb)];
        if (mapped && !usedTexts.has(mapped)) {
          badgeText = mapped;
          break;
        }
      }
    }

    // Priority 4: Priority keywords
    if (!badgeText) {
      const words = rawTeks
        .split(/\s+/)
        .map((w) => w.replace(/[^A-Za-z0-9]/g, "").toUpperCase())
        .filter((w) => w.length >= 4 && !KATA_TUGAS_HOOK.has(w));
      const prio = words.find((w) => KATA_PRIORITAS_PENEKANAN.has(w));
      if (prio) {
        badgeText = peran === "Bukti" ? `BUKTI: ${prio}` : peran === "Solusi" ? `SOLUSI: ${prio}` : prio;
      } else if (peran === "Bukti") {
        badgeText = "TERBUKTI NYATA";
      } else if (peran === "Solusi") {
        badgeText = "SOLUSI PRAKTIS";
      }
    }

    if (!badgeText || usedTexts.has(badgeText)) continue;
    usedTexts.add(badgeText);
    const durBadge = Math.min(1.85, sEnd - sStart);
    callouts.push({
      mulai: Number(sStart.toFixed(3)),
      akhir: Number((sStart + durBadge).toFixed(3)),
      teks: badgeText.slice(0, 24),
      peran,
    });
    lastStart = sStart;
    if (callouts.length >= 4) break;
  }

  callouts.sort((a, b) => a.mulai - b.mulai);
  return callouts;
}

export function hitungRencanaOverlay(
  infoProyek: Partial<InfoProyek> | null | undefined,
  slots: Array<Record<string, any>>,
  durAudio: number,
  cfg: KonfigurasiData,
  options?: { ctaManual?: boolean }
): OverlayInfo {
  const { hookText: rawHook, sumber: hookSumber, strategi } = buatHookText(infoProyek, slots, cfg);
  const hookText = rawHook.toUpperCase();
  const kataPenekanan = pilihKataPenekanan(hookText, infoProyek);
  const { ctaText, sumber: ctaSumber } = buatCtaText(infoProyek, slots, cfg);
  const explicitCtaJenis = options?.ctaManual
    ? cfg.cta_jenis
    : cfg.cta_jenis && cfg.cta_jenis !== "produk"
      ? cfg.cta_jenis
      : undefined;
  const { jenis: ctaJenis, posisiKiri: ctaPosisiKiri } = deteksiJenisCta(
    infoProyek,
    slots,
    ctaText,
    cfg.platform_target,
    explicitCtaJenis
  );

  const ctaSlots = slots.filter((s) => s.fase_pacing === "closing" || s.peran_alur === "CTA");
  let ctaMulai: number;
  if (ctaSlots.length) {
    ctaMulai = Number(ctaSlots[0].mulai);
  } else if (slots.length) {
    ctaMulai = Number(slots[slots.length - 1].mulai);
  } else {
    ctaMulai = Math.max(0, durAudio - cfg.cta_durasi_min);
  }

  if (
    cfg.anti_frozen_outro &&
    cfg.cta_aktif &&
    durAudio - ctaMulai < cfg.cta_durasi_min &&
    durAudio >= cfg.cta_durasi_min + cfg.durasi_hook_maks + 0.5
  ) {
    ctaMulai = Math.max(cfg.durasi_hook_maks + 0.5, durAudio - cfg.cta_durasi_min);
  }

  const hookMulai = 0;
  const openingSlots = slots.filter((s) => s.fase_pacing === "opening" || s.peran_alur === "Hook");
  const solusiSlots = slots.filter((s) => s.peran_alur === "Solusi");
  const masalahSlots = slots.filter((s) => s.peran_alur === "Masalah");
  let batasSolusi = Math.min(cfg.hook_text_durasi_maks, durAudio);
  if (solusiSlots.length) {
    batasSolusi = Number(solusiSlots[0].mulai);
  } else if (masalahSlots.length) {
    batasSolusi = Number(masalahSlots[masalahSlots.length - 1].akhir);
  } else if (openingSlots.length) {
    batasSolusi = Number(openingSlots[openingSlots.length - 1].akhir);
  }

  const lantaiHook = Math.min(cfg.hook_text_durasi_maks, durAudio);
  let hookAkhirVal = Math.max(batasSolusi, lantaiHook);
  if (ctaMulai > 1.0) hookAkhirVal = Math.min(hookAkhirVal, ctaMulai);
  const hookAkhir = Number(Math.min(hookAkhirVal, durAudio).toFixed(6));

  const hookAnimasiMode = cfg.hook_animasi_mode || "instant_pop";
  const hookGayaTeks = cfg.hook_gaya_teks || "box_kontras";

  let ketikTimings: number[];
  if (hookAnimasiMode === "instant_pop") {
    ketikTimings = [Number(Math.min(0.22, Math.max(0.08, (hookAkhir - hookMulai) * 0.2)).toFixed(4))];
  } else if (hookAnimasiMode === "statis") {
    ketikTimings = [];
  } else {
    const karNonSpasi = hookText.replace(/\s+/g, "").split("");
    const durKetikEfektif = Math.min(
      cfg.hook_ketik_durasi,
      Math.max(0.3, (hookAkhir - hookMulai) * 0.42)
    );
    const karTimings: number[] = [];
    if (karNonSpasi.length) {
      const step = durKetikEfektif / karNonSpasi.length;
      for (let idx = 0; idx < karNonSpasi.length; idx++) {
        karTimings.push(hookMulai + idx * step);
      }
    }
    ketikTimings = timingsSfxKetik(karTimings, cfg.hook_ketik_interval_sfx);
  }

  const seamlessLoop = Boolean(cfg.seamless_loop);
  const durSisa = durAudio - ctaMulai;
  let outroDetik = 0;
  if (!seamlessLoop && cfg.cta_aktif && durSisa < cfg.cta_durasi_min) {
    const needed = Math.max(0, snapWaktuAtas(cfg.cta_durasi_min - durSisa, cfg.fps));
    outroDetik = cfg.anti_frozen_outro ? Math.min(0.5, needed) : needed;
  }
  const durTotalVideo = snapWaktuAtas(durAudio + outroDetik, cfg.fps);
  const ctaAkhir = durTotalVideo;
  const promoBadgeRaw = String(cfg.promo_badge_text || "").trim();
  const proofCallouts =
    cfg.retention_proof_callout || promoBadgeRaw.length > 0
      ? buatProofCallouts(slots, hookAkhir, ctaMulai, promoBadgeRaw, hookText, ctaText)
      : [];
  const { strategiCta, ctaAlasan, ctaInstruksi } = buatPaketCta(
    infoProyek,
    slots,
    cfg,
    ctaText,
    ctaJenis,
    ctaPosisiKiri
  );

  let ctaPosisiFinal = cfg.cta_posisi || "auto";
  let ctaAnimasiFinal = cfg.cta_animasi || "shimmer_pop";
  if (cfg.variasi_anti_duplikat && !options?.ctaManual && cfg.anti_duplikat_seed) {
    const digest = crypto.createHash("sha256").update(String(cfg.anti_duplikat_seed)).digest();
    if (ctaPosisiFinal === "auto" && ctaJenis !== "keranjang" && digest[0] % 3 === 1) {
      ctaPosisiFinal = "tengah";
    }
    const animPool = ["shimmer_pop", "tap_pulse", "slide_arrow", "halo_pulse"] as const;
    if (ctaAnimasiFinal === "shimmer_pop" && digest[1] % 2 === 1) {
      ctaAnimasiFinal = animPool[digest[1] % animPool.length];
    }
  }

  // Sync secondary CTA click/tap SFX with spoken action word if present
  let ctaTapTiming = Number(Math.min(ctaAkhir - 0.15, ctaMulai + 0.38).toFixed(3));
  for (const s of ctaSlots) {
    for (const w of s.kata || []) {
      const cleanW = String(w?.kata || "").toLowerCase().replace(/[^a-z]/g, "");
      if (
        ["cek", "klik", "tap", "pencet", "ambil", "pilih", "komen", "follow", "checkout"].includes(
          cleanW
        ) &&
        Number(w.mulai) >= ctaMulai
      ) {
        ctaTapTiming = Number(Math.min(ctaAkhir - 0.1, Number(w.mulai) + 0.04).toFixed(3));
        break;
      }
    }
  }

  return {
    hook_aktif: Boolean(cfg.hook_text_aktif),
    hook_text: hookText,
    hook_sumber: hookSumber,
    hook_kata_penekanan: kataPenekanan,
    hook_warna_tekanan: cfg.hook_warna_tekanan || "kuning",
    hook_mulai: hookMulai,
    hook_akhir: hookAkhir,
    hook_ketik_timings: ketikTimings,
    hook_animasi_mode: hookAnimasiMode,
    hook_gaya_teks: hookGayaTeks,
    hook_posisi: cfg.hook_posisi || "atas",
    strategi_hook: strategi,
    cta_aktif: Boolean(cfg.cta_aktif),
    cta_text: ctaText,
    cta_sumber: ctaSumber,
    cta_jenis: ctaJenis,
    cta_posisi_kiri: ctaPosisiKiri,
    cta_posisi: ctaPosisiFinal,
    cta_mulai: Number(ctaMulai.toFixed(6)),
    cta_akhir: Number(ctaAkhir.toFixed(6)),
    cta_alasan_aktif: cfg.cta_alasan_aktif !== false,
    cta_alasan_text: ctaAlasan,
    cta_instruksi_text: ctaInstruksi,
    strategi_cta: strategiCta,
    cta_gaya_visual: cfg.cta_gaya_visual || "floating_pill",
    cta_warna_tema: cfg.cta_warna_tema || "neutral_contrast",
    cta_ikon: cfg.cta_ikon || "auto",
    cta_animasi: ctaAnimasiFinal,
    cta_sfx_preset: cfg.cta_sfx_preset || "whoosh_click",
    cta_tap_timing: ctaTapTiming,
    outro_detik: Number(outroDetik.toFixed(6)),
    durasi_video_total: Number(durTotalVideo.toFixed(6)),
    subtitle_aktif: Boolean(cfg.subtitle_aktif),
    progress_bar_aktif: Boolean(cfg.retention_progress_bar),
    proof_callout_aktif: Boolean(cfg.retention_proof_callout || promoBadgeRaw.length > 0),
    proof_callouts: proofCallouts,
    subtitle_ukuran_font: Number(cfg.subtitle_ukuran_font || 58),
    subtitle_posisi: cfg.subtitle_posisi || "standar",
    font_gaya: cfg.font_gaya || "tebal_modern",
    watermark_text: String(cfg.watermark_text || "").trim(),
    watermark_posisi: cfg.watermark_posisi || "kanan_atas",
    watermark_opasitas: Number(cfg.watermark_opasitas ?? 0.45),
    gaya_edit: cfg.gaya_edit || "custom",
    profil_warna: cfg.profil_warna || "natural_crisp",
    transisi_gaya: cfg.transisi_gaya || "none",
    motion_preset: cfg.motion_preset || "dynamic",
    efek_vignette: Boolean(cfg.efek_vignette),
    vo_mastering: Boolean(cfg.vo_mastering),
    promo_badge_text: promoBadgeRaw,
    variasi_anti_duplikat: Boolean(cfg.variasi_anti_duplikat),
    seamless_loop: seamlessLoop,
    subtitle_highlight_bukti: cfg.subtitle_highlight_bukti !== false,
    efek_layout_bukti: cfg.efek_layout_bukti || "normal",
    efek_spotlight_bukti: Boolean(cfg.efek_spotlight_bukti),
    ...(() => {
      const truncWarnings: string[] = [];
      const rawHookCandidate =
        (typeof infoProyek?.hook_text === "string" && infoProyek.hook_text.trim()) ||
        (typeof infoProyek?.gagaswara_blueprint?.hook_overlay === "string" &&
          infoProyek.gagaswara_blueprint.hook_overlay.trim()) ||
        "";
      if (rawHookCandidate) {
        const hCheck = detectOverlayTruncation(rawHookCandidate, cfg.hook_text_kata_maks || 7);
        if (hCheck.truncated && hCheck.warning) truncWarnings.push(hCheck.warning);
      }
      const rawCtaCandidate =
        (typeof infoProyek?.cta_text === "string" && infoProyek.cta_text.trim()) ||
        (typeof infoProyek?.gagaswara_blueprint?.cta_text === "string" &&
          infoProyek.gagaswara_blueprint.cta_text.trim()) ||
        "";
      if (rawCtaCandidate) {
        const cCheck = detectOverlayTruncation(rawCtaCandidate, 8);
        if (cCheck.truncated && cCheck.warning) truncWarnings.push(cCheck.warning);
      }
      return truncWarnings.length > 0 ? { overlay_truncation_warnings: truncWarnings } : {};
    })(),
  };
}

function formatWaktuAss(detik: number): string {
  const d = Math.max(0, detik);
  let cs = Math.round(d * 100);
  const jam = Math.floor(cs / 360000);
  cs %= 360000;
  const menit = Math.floor(cs / 6000);
  cs %= 6000;
  const dtk = Math.floor(cs / 100);
  cs %= 100;
  return `${jam}:${String(menit).padStart(2, "0")}:${String(dtk).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAssText(teks: string): string {
  return teks.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}");
}

function bungkusDuaBaris(teks: string): [string, string | null] {
  const words = teks.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (words.length <= 3) return [words.join(" "), null];
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
}

export function bangunFileAss(
  slots: SlotRencana[],
  cfg: KonfigurasiData,
  outAssPath: string,
  overlayInfo?: OverlayInfo | null,
  skipAssCtaReason = true,
  extraKeywords?: string[]
): string | null {
  const safe = hitungSafeZonePlatform(cfg);
  const includeSub = Boolean(overlayInfo ? overlayInfo.subtitle_aktif : cfg.subtitle_aktif);
  const hasDrawtext = ffmpegHasFilter("drawtext");
  const includeHook = Boolean(
    overlayInfo &&
      overlayInfo.hook_aktif &&
      overlayInfo.hook_text &&
      (cfg.hook_animasi_ketik || !hasDrawtext)
  );
  const proofList = overlayInfo?.proof_callout_aktif ? overlayInfo.proof_callouts || [] : [];
  const includeProof = proofList.length > 0;
  const includeCtaAssFallback = Boolean(
    !hasDrawtext && !skipAssCtaReason && overlayInfo && overlayInfo.cta_aktif
  );
  const wmFallbackRaw = !hasDrawtext && overlayInfo
    ? String(overlayInfo.watermark_text ?? cfg.watermark_text ?? "")
        .replace(/[\r\n\t\0<>]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 32)
    : "";
  const includeCtaReason = Boolean(
    !skipAssCtaReason &&
      overlayInfo &&
      overlayInfo.cta_aktif &&
      overlayInfo.cta_alasan_aktif !== false &&
      overlayInfo.cta_alasan_text &&
      (overlayInfo.cta_gaya_visual || cfg.cta_gaya_visual) !== "pill_minimal"
  );

  const kataAll: Array<{ kata: string; mulai: number; akhir: number; slotIdx: number }> = [];
  if (includeSub) {
    slots.forEach((s, slotIdx) => {
      // Avoid duplicating Hook headline text in bottom subtitle during the Hook opening
      if ((s.fase_pacing === "opening" || s.peran_alur === "Hook") && overlayInfo?.hook_aktif) return;
      if (s.kata && s.kata.length) {
        for (const w of s.kata) {
          const t = String(w.kata || "").trim();
          if (!t) continue;
          kataAll.push({
            kata: t,
            mulai: Number(w.mulai),
            akhir: Math.max(Number(w.akhir), Number(w.mulai) + 0.05),
            slotIdx,
          });
        }
      } else {
        const teks = String(s.teks_asli || s.teks_terjemahan || "").trim();
        const tokens = teks.split(/\s+/).filter(Boolean);
        if (!tokens.length) return;
        const lebar = Math.max(s.akhir - s.mulai, 0.1) / tokens.length;
        tokens.forEach((tok, idx) => {
          kataAll.push({
            kata: tok,
            mulai: s.mulai + idx * lebar,
            akhir: s.mulai + (idx + 1) * lebar,
            slotIdx,
          });
        });
      }
    });
  }

  if (!kataAll.length && !includeHook && !includeProof && !includeCtaReason && !includeCtaAssFallback && !wmFallbackRaw) return null;

  const rawHookScale =
    overlayInfo?.hook_scale != null && Number.isFinite(Number(overlayInfo.hook_scale))
      ? Math.max(0.55, Math.min(2.0, Number(overlayInfo.hook_scale)))
      : 1;
  const hookFontSize = Math.max(18, Math.round(54 * (cfg.lebar / 1080) * rawHookScale));
  const hookBoxFontSize = Math.max(18, Math.round(50 * (cfg.lebar / 1080) * rawHookScale));
  const hookBoxPad = Math.max(6, Math.round(14 * (cfg.lebar / 1080) * rawHookScale));
  const hookBotY = safe.hookY + Math.round(hookBoxFontSize * 1.48);
  const customHookPosActive =
    overlayInfo?.hook_pos_x != null || overlayInfo?.hook_pos_y != null;
  const hookCenterX = Math.round(
    Math.max(0.12, Math.min(0.88, Number(overlayInfo?.hook_pos_x ?? 0.5))) * cfg.lebar
  );
  const hookCenterY = Math.round(
    Math.max(
      0.08,
      Math.min(0.88, Number(overlayInfo?.hook_pos_y ?? (safe.hookY / Math.max(1, cfg.tinggi))))
    ) * cfg.tinggi
  );
  const hookLineOffset = Math.round(hookBoxFontSize * 0.72);
  const customSubPosActive =
    overlayInfo?.subtitle_pos_x != null || overlayInfo?.subtitle_pos_y != null;
  const subCenterX = Math.round(
    Math.max(0.12, Math.min(0.88, Number(overlayInfo?.subtitle_pos_x ?? 0.5))) * cfg.lebar
  );
  const subCenterY = Math.round(
    Math.max(
      0.1,
      Math.min(
        0.9,
        Number(
          overlayInfo?.subtitle_pos_y ??
            (1 - safe.subMarginBawah / Math.max(1, cfg.tinggi))
        )
      )
    ) * cfg.tinggi
  );

  const proofFontSize = Math.max(15, Math.round(32 * (cfg.lebar / 1080)));
  const proofPad = Math.max(5, Math.round(11 * (cfg.lebar / 1080)));
  const ctaReasonFontSize = Math.max(15, Math.round(34 * (cfg.lebar / 1080)));
  const ctaReasonPad = Math.max(6, Math.round(12 * (cfg.lebar / 1080)));
  const subFontBase = Number(overlayInfo?.subtitle_ukuran_font ?? cfg.subtitle_ukuran_font ?? 58);
  const subFontSize = Math.max(18, Math.round(subFontBase * (cfg.lebar / 1080)));
  const fontGaya: FontGaya = overlayInfo?.font_gaya || cfg.font_gaya || "tebal_modern";
  const fontName = namaFontAss(fontGaya);
  const isBoldAss = fontGaya === "minimalis" ? 0 : -1;
  const subSpacing = fontGaya === "minimalis" ? 1 : 0;

  const header =
    `[Script Info]\nScriptType: v4.00+\nPlayResX: ${cfg.lebar}\nPlayResY: ${cfg.tinggi}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n` +
    `[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n` +
    `Style: Sub,${fontName},${subFontSize},&H00FFFFFF,&H0000D7FF,&H00000000,&H96000000,${isBoldAss},0,0,0,100,100,${subSpacing},0,1,5,2,2,${Math.round(80 * (cfg.lebar / 1080))},${safe.subMarginKanan},${safe.subMarginBawah},1\n` +
    `Style: Hook,${fontName},${hookFontSize},&H00FFFFFF,&H0000E6FF,&H00000000,&HB0000000,-1,0,0,0,100,100,0,0,1,5,3,8,60,60,${safe.hookY},1\n` +
    `Style: HookBoxTop,${fontName},${hookBoxFontSize},&H00FFFFFF,&H00FFFFFF,&H24000000,&H24000000,-1,0,0,0,100,100,0,0,3,${hookBoxPad},0,8,54,54,${safe.hookY},1\n` +
    `Style: HookBoxBotYellow,${fontName},${hookBoxFontSize},&H00000000,&H00000000,&H0800E6FF,&H0800E6FF,-1,0,0,0,100,100,0,0,3,${hookBoxPad},0,8,54,54,${hookBotY},1\n` +
    `Style: HookBoxBotRed,${fontName},${hookBoxFontSize},&H00FFFFFF,&H00FFFFFF,&H083C23EF,&H083C23EF,-1,0,0,0,100,100,0,0,3,${hookBoxPad},0,8,54,54,${hookBotY},1\n` +
    `Style: ProofPill,${fontName},${proofFontSize},&H0000E6FF,&H0000E6FF,&H1E14100B,&H1E14100B,-1,0,0,0,100,100,0,0,3,${proofPad},0,8,54,54,${safe.proofY},1\n` +
    `Style: CtaReason,${fontName},${ctaReasonFontSize},&H0000E6FF,&H0000E6FF,&H1814100B,&H1814100B,-1,0,0,0,100,100,0,0,3,${ctaReasonPad},0,2,54,${safe.subMarginKanan},${safe.ctaReasonMarginBawah},1\n` +
    `Style: CtaAssPill,${fontName},${Math.max(18, Math.round(33 * (cfg.lebar / 1080)))},&H00000000,&H00000000,&H0CFFFFFF,&H0CFFFFFF,-1,0,0,0,100,100,0,0,3,${Math.max(8, Math.round(14 * (cfg.lebar / 1080)))},0,5,40,40,0,1\n` +
    `Style: CtaAssPillGold,${fontName},${Math.max(18, Math.round(33 * (cfg.lebar / 1080)))},&H00000000,&H00000000,&H0A15CCFA,&H0A15CCFA,-1,0,0,0,100,100,0,0,3,${Math.max(8, Math.round(14 * (cfg.lebar / 1080)))},0,5,40,40,0,1\n` +
    `Style: WmAss,${fontName},${Math.max(12, Math.round(25 * (cfg.lebar / 1080)))},&H8CFFFFFF,&H8CFFFFFF,&H99000000,&H99000000,-1,0,0,0,100,100,0,0,1,1,1,9,36,36,92,1\n\n` +
    `[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;

  const events: string[] = [];

  if (includeHook && overlayInfo) {
    const [b1, b2] = bungkusDuaBaris(overlayInfo.hook_text);
    const hMulai = Number(overlayInfo.hook_mulai || 0);
    const hAkhir = Math.max(hMulai + 0.5, Number(overlayInfo.hook_akhir || cfg.hook_text_durasi_maks));
    const hookAnimMode = cfg.hook_animasi_ketik
      ? overlayInfo.hook_animasi_mode || cfg.hook_animasi_mode || "instant_pop"
      : "statis";
    const hookGaya = overlayInfo.hook_gaya_teks || cfg.hook_gaya_teks || "box_kontras";
    const hookPosCombined = customHookPosActive
      ? `{\\an5\\pos(${hookCenterX},${hookCenterY})}`
      : "";
    const hookPosTop = customHookPosActive
      ? `{\\an5\\pos(${hookCenterX},${b2 ? Math.max(30, hookCenterY - hookLineOffset) : hookCenterY})}`
      : "";
    const hookPosBot = customHookPosActive
      ? `{\\an5\\pos(${hookCenterX},${Math.min(cfg.tinggi - 30, hookCenterY + hookLineOffset)})}`
      : "";

    if (hookAnimMode === "instant_pop" || hookAnimMode === "statis") {
      const popTagTop =
        hookAnimMode === "instant_pop" ? "{\\fscx115\\fscy115\\t(0,85,\\fscx100\\fscy100)}" : "";
      const popTagBot =
        hookAnimMode === "instant_pop" ? "{\\fscx122\\fscy122\\t(0,95,\\fscx100\\fscy100)}" : "";
      const botStart = hookAnimMode === "instant_pop" ? Math.min(hAkhir - 0.3, hMulai + 0.22) : hMulai;

      if (hookGaya === "box_kontras") {
        if (b1) {
          events.push(
            `Dialogue: 2,${formatWaktuAss(hMulai)},${formatWaktuAss(hAkhir)},HookBoxTop,,0,0,0,,${hookPosTop}${popTagTop}${escapeAssText(b1)}`
          );
        }
        if (b2) {
          const botStyle =
            overlayInfo.hook_warna_tekanan === "merah" ? "HookBoxBotRed" : "HookBoxBotYellow";
          events.push(
            `Dialogue: 2,${formatWaktuAss(botStart)},${formatWaktuAss(hAkhir)},${botStyle},,0,0,0,,${hookPosBot}${popTagBot}${escapeAssText(b2)}`
          );
        }
      } else {
        const accentBgr =
          overlayInfo.hook_warna_tekanan === "merah" ? "&H003232FF&" : "&H0000E6FF&";
        if (b1) {
          events.push(
            `Dialogue: 1,${formatWaktuAss(hMulai)},${formatWaktuAss(hAkhir)},Hook,,0,0,0,,${hookPosCombined}${popTagTop}${escapeAssText(b1)}`
          );
        }
        if (b2) {
          const line1Hold = b1 ? `${escapeAssText(b1)}\\N` : "";
          events.push(
            `Dialogue: 2,${formatWaktuAss(botStart)},${formatWaktuAss(hAkhir)},Hook,,0,0,0,,${hookPosCombined}${line1Hold}{\\c${accentBgr}}${popTagBot}${escapeAssText(b2)}`
          );
        }
      }
    } else {
      // Progressive fast typing mode ("ketik_cepat")
      const allWords = [
        ...b1.split(/\s+/).filter(Boolean).map((w) => ({ w, line: 1 })),
        ...(b2 ? b2.split(/\s+/).filter(Boolean).map((w) => ({ w, line: 2 })) : []),
      ];
      const accentBgr =
        overlayInfo.hook_warna_tekanan === "merah" ? "&H003232FF&" : "&H0000E6FF&";
      const penekananSet = new Set((overlayInfo.hook_kata_penekanan || []).map((k) => k.toUpperCase()));

      const renderWordTag = (item: { w: string; line: number }, isNew: boolean) => {
        const clean = item.w.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, "");
        const isAccent = item.line === 2 || penekananSet.has(clean);
        const col = isAccent ? accentBgr : "&H00FFFFFF&";
        const esc = escapeAssText(item.w);
        if (isNew) {
          return `{\\c${col}\\fscx114\\fscy114\\t(0,80,\\fscx100\\fscy100)}${esc}{\\c&H00FFFFFF&}`;
        }
        return `{\\c${col}}${esc}{\\c&H00FFFFFF&}`;
      };

      if (allWords.length) {
        const ketikDur = Math.min(cfg.hook_ketik_durasi, (hAkhir - hMulai) * 0.45);
        const stepDur = ketikDur / allWords.length;

        allWords.forEach((_, stepIdx) => {
          const tStart = hMulai + stepIdx * stepDur;
          const tEnd = stepIdx === allWords.length - 1 ? hAkhir : hMulai + (stepIdx + 1) * stepDur;
          if (tEnd <= tStart) return;
          const vis = allWords.slice(0, stepIdx + 1).map((item, gIdx) => ({
            ...item,
            isNew: gIdx === stepIdx,
          }));
          const l1 = vis
            .filter((x) => x.line === 1)
            .map((x) => renderWordTag(x, x.isNew))
            .join(" ");
          const l2 = vis
            .filter((x) => x.line === 2)
            .map((x) => renderWordTag(x, x.isNew))
            .join(" ");
          const textAss = l2 ? `${l1}\\N${l2}` : l1;
          events.push(
            `Dialogue: 1,${formatWaktuAss(tStart)},${formatWaktuAss(tEnd)},Hook,,0,0,0,,${hookPosCombined}${textAss}`
          );
        });
      }
    }
  }

  if (includeProof) {
    for (const pc of proofList) {
      events.push(
        `Dialogue: 2,${formatWaktuAss(pc.mulai)},${formatWaktuAss(pc.akhir)},ProofPill,,0,0,0,,{\\fscx110\\fscy110\\t(0,90,\\fscx100\\fscy100)}${escapeAssText(pc.teks)}`
      );
    }
  }

  if (includeCtaReason && overlayInfo?.cta_alasan_text) {
    const cMulai = Math.max(0, Number(overlayInfo.cta_mulai || 0));
    const cAkhir = Math.max(cMulai + 0.5, Number(overlayInfo.cta_akhir || cMulai + 1.5));
    events.push(
      `Dialogue: 2,${formatWaktuAss(cMulai)},${formatWaktuAss(cAkhir)},CtaReason,,0,0,0,,{\\fscx86\\fscy86\\t(0,130,\\fscx105\\fscy105)\\t(130,220,\\fscx100\\fscy100)}${escapeAssText(overlayInfo.cta_alasan_text)}`
    );
  }

  // Word-by-word karaoke subtitle with automatic proof/number/CTA action highlighting
  const PROOF_SUB_WORDS = new Set([
    "BAHAN", "JAHIT", "JAHITAN", "ADEM", "TEBAL", "AWET", "KUAT", "NYAMAN",
    "ORIGINAL", "GARANSI", "PROMO", "DISKON", "GRATIS", "HEMAT", "ANTI",
    "BUKTI", "TERBUKTI", "MELAR", "HALUS", "PREMIUM", "SUPER", "MURAH", "RAPI",
    "CEK", "KLIK", "TAP", "PENCET", "PILIH", "CHECKOUT", "FOLLOW", "IKUTI",
    "SIMPAN", "KERANJANG", "KRANJANG", "STOK", "TERBATAS", "ONGKIR", "BURUAN",
    "SEKARANG", "MUMPUNG", "SELAGI",
  ]);
  const extraKeywordSet = new Set<string>();
  const tambahKeywordTokens = (raw: string | null | undefined) => {
    if (!raw) return;
    for (const part of String(raw).split(/[\s,_/|+.-]+/)) {
      const clean = part.toUpperCase().replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, "");
      if (clean.length >= 3 && !KATA_TUGAS_HOOK.has(clean)) {
        extraKeywordSet.add(clean);
      }
    }
  };
  (extraKeywords || []).forEach((kw) => tambahKeywordTokens(kw));
  tambahKeywordTokens(overlayInfo?.promo_badge_text);
  for (const pc of proofList) tambahKeywordTokens(pc.teks);

  const highlightAktif =
    overlayInfo?.subtitle_highlight_bukti !== undefined
      ? Boolean(overlayInfo.subtitle_highlight_bukti)
      : cfg.subtitle_highlight_bukti !== false;

  const isProofWord = (tok: string): boolean => {
    if (!highlightAktif) return false;
    const clean = tok.toUpperCase().replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, "");
    if (!clean) return false;
    return (
      /\d/.test(clean) ||
      PROOF_SUB_WORDS.has(clean) ||
      KATA_PRIORITAS_PENEKANAN.has(clean) ||
      extraKeywordSet.has(clean)
    );
  };

  if (kataAll.length) {
    // Gelombang 6: grouping bersama preview=render — maks kata, putus di
    // jeda napas >=0,4 dtk, akhir kalimat, batas slot, dan batas karakter
    // agar tidak overflow safe-zone.
    const maksKata = Math.max(2, cfg.subtitle_maks_kata_baris);
    const barisGrup = groupCaptionWords(
      kataAll.map((w) => ({ text: w.kata, startSec: w.mulai, endSec: w.akhir, slotIdx: w.slotIdx })),
      { maxWords: maksKata, gapBreakSec: 0.4, maxChars: 22 }
    ).map((g) => g.words.map((w) => ({ kata: w.text, mulai: w.startSec, akhir: w.endSec })));

    const findSlotForTime = (tMid: number): SlotRencana | undefined =>
      slots.find((s) => tMid >= Number(s.mulai) - 0.02 && tMid <= Number(s.akhir) + 0.02);

    const resolveDynamicSubMarginV = (tStart: number, tEnd: number): number => {
      const slot = findSlotForTime((tStart + tEnd) * 0.5);
      const box = slot?.brand_focus_box;
      if (!box) return 0;
      const boxBottom = Math.min(1, Math.max(0, box.y + box.h));
      const boxTop = Math.min(1, Math.max(0, box.y));
      // Default bottom subtitle sits near y: 0.64..0.88 depending on platform MarginV
      const subBotRatio = safe.subMarginBawah / Math.max(1, cfg.tinggi);
      const defaultSubTopNorm = Math.max(0.52, 1.0 - subBotRatio - 0.12);
      const defaultSubBotNorm = Math.min(0.95, 1.0 - subBotRatio + 0.02);
      const overlapsBottomSub = boxBottom > defaultSubTopNorm && boxTop < defaultSubBotNorm;
      if (!overlapsBottomSub) return 0;

      // Lift subtitle cleanly ABOVE the brand label / name tag while staying clear of top Hook area
      const aboveMarginV = Math.round((1.0 - boxTop + 0.035) * cfg.tinggi);
      const maxSafeAbove = Math.round(cfg.tinggi * 0.68);
      if (aboveMarginV > safe.subMarginBawah && aboveMarginV <= maxSafeAbove) {
        return aboveMarginV;
      }
      // Otherwise drop below label if label is high-middle and bottom strip is clear
      if (boxBottom < 0.8) {
        return Math.max(
          Math.round(cfg.tinggi * 0.05),
          Math.round((1.0 - boxBottom - 0.09) * cfg.tinggi)
        );
      }
      return 0;
    };

    barisGrup.forEach((grup, gIdx) => {
      const nextGrupStart = gIdx + 1 < barisGrup.length ? barisGrup[gIdx + 1][0].mulai : null;
      grup.forEach((w, k) => {
        const tStart = w.mulai;
        let tEnd =
          k + 1 < grup.length
            ? Math.max(w.akhir, grup[k + 1].mulai)
            : nextGrupStart !== null && nextGrupStart - w.akhir < 0.25
              ? Math.max(w.akhir, nextGrupStart)
              : w.akhir + 0.08;
        if (tEnd <= tStart) tEnd = tStart + 0.05;

        const potongan = grup.map((item, j) => {
          const esc = escapeAssText(item.kata);
          const proof = isProofWord(item.kata);
          if (j === k) {
            const sc = proof ? 114 : 108;
            return `{\\c&H0000D7FF&\\fscx${sc}\\fscy${sc}}${esc}{\\c&H00FFFFFF&\\fscx100\\fscy100}`;
          }
          return proof ? `{\\c&H0000E6FF&}${esc}{\\c&H00FFFFFF&}` : esc;
        });
        const dynMarginV = customSubPosActive ? 0 : resolveDynamicSubMarginV(tStart, tEnd);
        const subPosTag = customSubPosActive ? `{\\an5\\pos(${subCenterX},${subCenterY})}` : "";
        events.push(
          `Dialogue: 0,${formatWaktuAss(tStart)},${formatWaktuAss(tEnd)},Sub,,0,0,${dynMarginV},,${subPosTag}${potongan.join(" ")}`
        );
      });
    });
  }

  if (includeCtaAssFallback && overlayInfo) {
    const cStart = Math.max(0, Number(overlayInfo.cta_mulai || 0));
    const cEnd = Math.max(cStart + 0.5, Number(overlayInfo.cta_akhir || cStart + 2));
    const instruksi =
      overlayInfo.cta_instruksi_text ||
      (overlayInfo.cta_jenis === "follow" ? "FOLLOW UNTUK REKOMENDASI" : "CEK PRODUK DI TAUTAN INI");
    const labelCta = `${instruksi} >`;
    const posCta = overlayInfo.cta_posisi || cfg.cta_posisi || "auto";
    const skala = cfg.lebar / 1080;
    const yTarget =
      overlayInfo.cta_pos_y != null && Number.isFinite(Number(overlayInfo.cta_pos_y))
        ? Math.round(Math.max(0.1, Math.min(0.88, Number(overlayInfo.cta_pos_y))) * cfg.tinggi)
        : posCta === "atas"
          ? Math.round(255 * (cfg.tinggi / 1920))
          : posCta === "tengah"
            ? Math.round(cfg.tinggi * 0.47)
            : overlayInfo.cta_jenis === "follow"
              ? safe.ctaYFollow
              : safe.ctaYKeranjang;
    const xTarget =
      overlayInfo.cta_pos_x != null && Number.isFinite(Number(overlayInfo.cta_pos_x))
        ? Math.round(Math.max(0.12, Math.min(0.88, Number(overlayInfo.cta_pos_x))) * cfg.lebar)
        : overlayInfo.cta_posisi_kiri
          ? Math.round(240 * skala)
          : Math.round(cfg.lebar / 2);
    const styleName = overlayInfo.cta_warna_tema === "gold_accent" ? "CtaAssPillGold" : "CtaAssPill";
    events.push(
      `Dialogue: 3,${formatWaktuAss(cStart)},${formatWaktuAss(cEnd)},${styleName},,0,0,0,,{\\an5\\pos(${xTarget},${yTarget})\\fscx108\\fscy108\\t(0,110,\\fscx100\\fscy100)}${escapeAssText(labelCta)}`
    );
  }
  if (wmFallbackRaw && overlayInfo) {
    const durTot = Math.max(1, Number(overlayInfo.durasi_video_total || 60));
    const wmPos: WatermarkPosisi = overlayInfo.watermark_posisi || cfg.watermark_posisi || "kanan_atas";
    const align = wmPos === "kiri_atas" ? 7 : wmPos === "bawah_kanan" ? 3 : 9;
    const mV = wmPos === "bawah_kanan" ? Math.round(320 * (cfg.lebar / 1080)) : Math.round(92 * (cfg.lebar / 1080));
    events.push(
      `Dialogue: 1,${formatWaktuAss(0)},${formatWaktuAss(durTot)},WmAss,,36,36,${mV},,{\\an${align}}${escapeAssText(wmFallbackRaw)}`
    );
  }

  fs.writeFileSync(outAssPath, header + events.join("\n") + "\n", "utf8");
  return outAssPath;
}

function escapeDrawtext(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}

export function bangunFilterOverlayVideo(params: {
  overlayInfo: OverlayInfo;
  assFilename: string | null;
  cfg: KonfigurasiData;
  ctaAssets?: RenderedCtaAssets | null;
  ctaCardInpIdx?: number | null;
  ctaShimmerInpIdx?: number | null;
  ctaCursorInpIdx?: number | null;
}): { filterChain: string; outputLabel: string } {
  const {
    overlayInfo,
    assFilename,
    cfg,
    ctaAssets = null,
    ctaCardInpIdx = null,
    ctaShimmerInpIdx = null,
    ctaCursorInpIdx = null,
  } = params;
  const safe = hitungSafeZonePlatform(cfg);
  const bagian: string[] = [];
  let cur = "[0:v]";
  const skala = cfg.lebar / 1080;
  const fontGaya: FontGaya = overlayInfo.font_gaya || cfg.font_gaya || "tebal_modern";
  const fontPath = cariFontTebal(cfg.font_overlay, fontGaya);
  const fontArg = fontPath ? `fontfile='${escapeDrawtext(fontPath)}':` : "";

  const hasDrawtext = ffmpegHasFilter("drawtext");
  const wmRaw = String(overlayInfo.watermark_text ?? cfg.watermark_text ?? "")
    .replace(/[\r\n\t\0<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 32);
  const hasProofAss = Boolean(
    overlayInfo.proof_callout_aktif && (overlayInfo.proof_callouts || []).length > 0
  );
  const hasCtaReasonAss = Boolean(
    !ctaAssets &&
      overlayInfo.cta_aktif &&
      overlayInfo.cta_alasan_aktif !== false &&
      overlayInfo.cta_alasan_text &&
      (overlayInfo.cta_gaya_visual || cfg.cta_gaya_visual) !== "pill_minimal"
  );
  const hasCtaAssFallback = Boolean(!hasDrawtext && !ctaAssets && overlayInfo.cta_aktif);
  const hasWmAssFallback = Boolean(!hasDrawtext && wmRaw);
  const hookViaAss = Boolean(
    assFilename &&
      overlayInfo.hook_aktif &&
      overlayInfo.hook_text &&
      (cfg.hook_animasi_ketik || !hasDrawtext)
  );
  const needAss = Boolean(
    assFilename &&
      (overlayInfo.subtitle_aktif ||
        hasProofAss ||
        hasCtaReasonAss ||
        hasCtaAssFallback ||
        hasWmAssFallback ||
        hookViaAss)
  );

  if (needAss && assFilename) {
    const amanAss = assFilename.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
    const nxt = "[v_sub]";
    bagian.push(`${cur}ass='${amanAss}'${nxt}`);
    cur = nxt;
  }
  if (hasDrawtext && !hookViaAss && overlayInfo.hook_aktif && overlayInfo.hook_text) {
    // Fallback static drawtext if ASS Hook animation disabled
    const [b1, b2] = bungkusDuaBaris(overlayInfo.hook_text);
    const hMulai = Number(overlayInfo.hook_mulai || 0).toFixed(3);
    const hAkhir = Number(overlayInfo.hook_akhir || cfg.hook_text_durasi_maks).toFixed(3);
    const hScale =
      overlayInfo.hook_scale != null && Number.isFinite(Number(overlayInfo.hook_scale))
        ? Math.max(0.55, Math.min(2.0, Number(overlayInfo.hook_scale)))
        : 1;
    const fontSize = Math.max(18, Math.round(54 * skala * hScale));
    const borderW = Math.max(2, Math.round(5 * skala * hScale));
    const y1 =
      overlayInfo.hook_pos_y != null && Number.isFinite(Number(overlayInfo.hook_pos_y))
        ? Math.round(
            Math.max(0.08, Math.min(0.88, Number(overlayInfo.hook_pos_y))) * cfg.tinggi -
              (b2 ? fontSize * 1.1 : fontSize * 0.5)
          )
        : safe.hookY;
    const xExprHook =
      overlayInfo.hook_pos_x != null && Number.isFinite(Number(overlayInfo.hook_pos_x))
        ? `max(12,min(w-text_w-12,w*${Math.max(0.12, Math.min(0.88, Number(overlayInfo.hook_pos_x))).toFixed(4)}-text_w/2))`
        : `(w-text_w)/2`;
    const accentColor =
      overlayInfo.hook_warna_tekanan === "merah" ? "#FF3232" : "#FFE600";

    const nxt1 = "[v_hk1]";
    bagian.push(
      `${cur}drawtext=${fontArg}text='${escapeDrawtext(b1)}':` +
        `fontsize=${fontSize}:fontcolor=white:borderw=${borderW}:bordercolor=black:` +
        `shadowcolor=black@0.75:shadowx=3:shadowy=4:` +
        `x=${xExprHook}:y=${y1}:enable='between(t,${hMulai},${hAkhir})'${nxt1}`
    );
    cur = nxt1;

    if (b2) {
      const y2 = y1 + Math.round(fontSize * 1.26);
      const nxt2 = "[v_hk2]";
      bagian.push(
        `${cur}drawtext=${fontArg}text='${escapeDrawtext(b2)}':` +
          `fontsize=${fontSize}:fontcolor=${accentColor}:borderw=${borderW}:bordercolor=black:` +
          `shadowcolor=black@0.75:shadowx=3:shadowy=4:` +
          `x=${xExprHook}:y=${y2}:enable='between(t,${hMulai},${hAkhir})'${nxt2}`
      );
      cur = nxt2;
    }
  }

  if (overlayInfo.cta_aktif) {
    const cMulai = Math.max(0, Number(overlayInfo.cta_mulai || 0)).toFixed(3);
    const cAkhir = Math.max(Number(cMulai) + 0.5, Number(overlayInfo.cta_akhir || 0)).toFixed(3);

    if (ctaAssets && ctaCardInpIdx != null) {
      if (ctaAssets.dimBackdrop) {
        const nxtDim = "[v_cta_dim]";
        bagian.push(
          `${cur}drawbox=x=0:y=0:w=iw:h=ih:color=black@0.38:t=fill:enable='between(t,${cMulai},${cAkhir})'${nxtDim}`
        );
        cur = nxtDim;
      }

      const animasi = overlayInfo.cta_animasi || cfg.cta_animasi || "shimmer_pop";
      const dt = `max(0\\,t-${cMulai})`;
      let cardLabel = `[${ctaCardInpIdx}:v]`;

      if (animasi === "shimmer_pop" && ctaShimmerInpIdx != null) {
        const shimW = Math.max(48, Math.round(220 * skala));
        const sweepDist = ctaAssets.width + shimW;
        bagian.push(
          `[${ctaCardInpIdx}:v]format=rgba,split[cta_cb][cta_ca];` +
            `[cta_ca]alphaextract[cta_mask];` +
            `[cta_cb][${ctaShimmerInpIdx}:v]overlay=x='-${shimW}+${sweepDist}*min(1\\,mod(${dt}\\,1.25)/0.55)':y=0[cta_shim];` +
            `[cta_shim][cta_mask]alphamerge,fade=t=in:st=${cMulai}:d=0.18:alpha=1[cta_card_ready]`
        );
        cardLabel = "[cta_card_ready]";
      } else if (animasi !== "statis") {
        bagian.push(
          `[${ctaCardInpIdx}:v]format=rgba,fade=t=in:st=${cMulai}:d=0.18:alpha=1[cta_card_ready]`
        );
        cardLabel = "[cta_card_ready]";
      }

      const yBase = ctaAssets.y;
      let yExpr = `${yBase}`;
      const xExpr = `${ctaAssets.x}`;
      if (animasi === "shimmer_pop") {
        const drop = Math.round(26 * skala);
        const bob = Math.round(4 * skala);
        yExpr = `${yBase}-${drop}*exp(-11*${dt})*cos(16*${dt})+${bob}*sin(2.4*PI*${dt})`;
      } else if (animasi === "tap_pulse") {
        const press = Math.round(6 * skala);
        yExpr = `${yBase}+${press}*pow(max(0\\,sin(2.4*PI*${dt}))\\,4)`;
      } else if (animasi === "slide_arrow") {
        const slideDist = Math.round(36 * skala);
        const bob = Math.round(5 * skala);
        yExpr = `${yBase}+${slideDist}*max(0\\,1-${dt}/0.24)+${bob}*sin(2.6*PI*${dt})`;
      } else if (animasi === "halo_pulse") {
        const bob = Math.round(6 * skala);
        yExpr = `${yBase}+${bob}*sin(2.5*PI*${dt})`;
      }

      const nxtCta = "[v_cta]";
      bagian.push(
        `${cur}${cardLabel}overlay=x='${xExpr}':y='${yExpr}':enable='between(t,${cMulai},${cAkhir})':eof_action=pass${nxtCta}`
      );
      cur = nxtCta;

      if (ctaCursorInpIdx != null) {
        const curSize = Math.max(36, Math.round(92 * skala));
        const curX = ctaAssets.x + ctaAssets.width - Math.round(curSize * 1.15);
        const curY = yBase + ctaAssets.height - Math.round(curSize * 0.72);
        const tapLift = Math.round(14 * skala);
        const nxtCur = "[v_cta_cur]";
        bagian.push(
          `[${ctaCursorInpIdx}:v]format=rgba,fade=t=in:st=${cMulai}:d=0.22:alpha=1[cta_cur_ready];` +
            `${cur}[cta_cur_ready]overlay=x='${curX}+${Math.round(5 * skala)}*sin(2.4*PI*${dt})':` +
            `y='${curY}-${tapLift}*abs(sin(2.4*PI*${dt}))':enable='between(t,${cMulai},${cAkhir})':eof_action=pass${nxtCur}`
        );
        cur = nxtCur;
      }
    } else if (hasDrawtext) {
      // Fallback drawtext CTA when SVG rasterization is unavailable and drawtext exists
      const instruksi =
        overlayInfo.cta_instruksi_text ||
        (overlayInfo.cta_jenis === "follow" ? "FOLLOW UNTUK REKOMENDASI" : "CEK PRODUK DI TAUTAN INI");
      const labelCta = `${instruksi} >`;
      const cScale =
        overlayInfo.cta_scale != null && Number.isFinite(Number(overlayInfo.cta_scale))
          ? Math.max(0.55, Math.min(1.9, Number(overlayInfo.cta_scale)))
          : 1;
      const fontSize = Math.max(14, Math.round(33 * skala * cScale));
      const padBox = Math.max(6, Math.round(14 * skala * cScale));
      const posCta = overlayInfo.cta_posisi || cfg.cta_posisi || "auto";
      const yTarget =
        overlayInfo.cta_pos_y != null && Number.isFinite(Number(overlayInfo.cta_pos_y))
          ? Math.round(Math.max(0.1, Math.min(0.88, Number(overlayInfo.cta_pos_y))) * cfg.tinggi - fontSize * 0.6)
          : posCta === "atas"
            ? Math.round(255 * (cfg.tinggi / 1920))
            : posCta === "tengah"
              ? Math.round(cfg.tinggi * 0.47)
              : overlayInfo.cta_jenis === "follow"
                ? safe.ctaYFollow
                : safe.ctaYKeranjang;
      const xExpr =
        overlayInfo.cta_pos_x != null && Number.isFinite(Number(overlayInfo.cta_pos_x))
          ? `max(12,min(w-text_w-12,w*${Math.max(0.12, Math.min(0.88, Number(overlayInfo.cta_pos_x))).toFixed(4)}-text_w/2))`
          : overlayInfo.cta_posisi_kiri
            ? `${Math.round(38 * skala)}`
            : `(w-text_w)/2`;
      const boxColor = overlayInfo.cta_warna_tema === "gold_accent" ? "#FACC15@0.96" : "#FFFFFF@0.95";
      const textColor = "black";

      const nxtCta = "[v_cta]";
      bagian.push(
        `${cur}drawtext=${fontArg}text='${escapeDrawtext(labelCta)}':` +
          `fontsize=${fontSize}:fontcolor=${textColor}:` +
          `box=1:boxcolor=${boxColor}:boxborderw=${padBox}:` +
          `shadowcolor=black@0.45:shadowx=2:shadowy=3:` +
          `x=${xExpr}:y=${yTarget}+7*sin(2.5*PI*t):enable='between(t,${cMulai},${cAkhir})'${nxtCta}`
      );
      cur = nxtCta;
    }
  }

  if (hasDrawtext && wmRaw) {
    const wmPos: WatermarkPosisi = overlayInfo.watermark_posisi || cfg.watermark_posisi || "kanan_atas";
    const wmOp = Math.max(0.15, Math.min(0.9, Number(overlayInfo.watermark_opasitas ?? cfg.watermark_opasitas ?? 0.45)));
    const wmSize = Math.max(12, Math.round(25 * skala));
    const marginX = Math.round(36 * skala);
    const wmX = wmPos === "kiri_atas" ? `${marginX}` : `w-text_w-${marginX}`;
    const wmY =
      wmPos === "bawah_kanan"
        ? `${Math.max(Math.round(120 * skala), Math.round(cfg.tinggi - 320 * skala))}`
        : `${Math.round(92 * skala)}`;
    const nxtWm = "[v_wm]";
    bagian.push(
      `${cur}drawtext=${fontArg}text='${escapeDrawtext(wmRaw)}':` +
        `fontsize=${wmSize}:fontcolor=white@${wmOp.toFixed(2)}:borderw=1:bordercolor=black@${(wmOp * 0.75).toFixed(2)}:` +
        `shadowcolor=black@0.35:shadowx=1:shadowy=1:` +
        `x=${wmX}:y=${wmY}${nxtWm}`
    );
    cur = nxtWm;
  }

  if (overlayInfo.progress_bar_aktif) {
    const durTotNum = Math.max(1, Number(overlayInfo.durasi_video_total || 10));
    const durTot = durTotNum.toFixed(3);
    const durBarSrc = (durTotNum + 0.25).toFixed(3);
    const barH = Math.max(4, Math.round(6 * skala));
    const barCol = overlayInfo.hook_warna_tekanan === "merah" ? "#FF3232@0.95" : "#FFE600@0.95";
    const nxtBar = "[v_prog]";
    bagian.push(
      `color=c=${barCol}:s=${cfg.lebar}x${barH}:r=${cfg.fps}:d=${durBarSrc}[v_pbar_src];` +
        `${cur}[v_pbar_src]overlay=x='-W+W*min(t/${durTot}\\,1)':y=0:shortest=1${nxtBar}`
    );
    cur = nxtBar;
  }

  if (!bagian.length) return { filterChain: "", outputLabel: "" };
  return { filterChain: bagian.join(";"), outputLabel: cur };
}
