import fs from "node:fs";
import path from "node:path";
import { deteksiKapabilitasFfmpeg, jalankanPerintah } from "./ffmpeg.ts";
import type {
  CtaAnimasi,
  CtaGayaVisual,
  CtaIkon,
  CtaJenis,
  CtaPosisi,
  CtaWarnaTema,
  KonfigurasiData,
  OverlayInfo,
  PlatformTarget,
  SubtitlePosisi,
} from "./types.ts";

export interface CtaThemePalette {
  bgStart: string;
  bgEnd: string;
  bgOpacity: number;
  border: string;
  borderOpacity: number;
  text: string;
  subText: string;
  badgeBg: string;
  badgeText: string;
  reasonBg: string;
  reasonText: string;
  iconBg: string;
  iconStroke: string;
}

export const CTA_THEME_PALETTES: Record<CtaWarnaTema, CtaThemePalette> = {
  neutral_contrast: {
    bgStart: "#FFFFFF",
    bgEnd: "#F1F5F9",
    bgOpacity: 0.97,
    border: "#CBD5E1",
    borderOpacity: 0.9,
    text: "#0F172A",
    subText: "#475569",
    badgeBg: "#10B981",
    badgeText: "#FFFFFF",
    reasonBg: "#0F172A",
    reasonText: "#F8FAFC",
    iconBg: "#10B981",
    iconStroke: "#FFFFFF",
  },
  dark_glass: {
    bgStart: "#0F172A",
    bgEnd: "#1E293B",
    bgOpacity: 0.9,
    border: "#94A3B8",
    borderOpacity: 0.55,
    text: "#FFFFFF",
    subText: "#CBD5E1",
    badgeBg: "#6366F1",
    badgeText: "#FFFFFF",
    reasonBg: "#1E293B",
    reasonText: "#E2E8F0",
    iconBg: "#6366F1",
    iconStroke: "#FFFFFF",
  },
  emerald_trust: {
    bgStart: "#10B981",
    bgEnd: "#059669",
    bgOpacity: 0.96,
    border: "#A7F3D0",
    borderOpacity: 0.85,
    text: "#FFFFFF",
    subText: "#ECFDF5",
    badgeBg: "#064E3B",
    badgeText: "#ECFDF5",
    reasonBg: "#0F172A",
    reasonText: "#ECFDF5",
    iconBg: "#064E3B",
    iconStroke: "#FFFFFF",
  },
  coral_amber: {
    bgStart: "#F97316",
    bgEnd: "#E11D48",
    bgOpacity: 0.96,
    border: "#FED7AA",
    borderOpacity: 0.9,
    text: "#FFFFFF",
    subText: "#FFF7ED",
    badgeBg: "#1E1B4B",
    badgeText: "#FEF3C7",
    reasonBg: "#18181B",
    reasonText: "#FEF3C7",
    iconBg: "#1E1B4B",
    iconStroke: "#FFFFFF",
  },
  gold_accent: {
    bgStart: "#FACC15",
    bgEnd: "#F59E0B",
    bgOpacity: 0.97,
    border: "#FFFFFF",
    borderOpacity: 0.95,
    text: "#0F172A",
    subText: "#1E293B",
    badgeBg: "#111827",
    badgeText: "#FDE047",
    reasonBg: "#111827",
    reasonText: "#FFFFFF",
    iconBg: "#111827",
    iconStroke: "#FDE047",
  },
};

function xmlEscape(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function truncateLabel(text: string, maxChars: number): string {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(4, maxChars - 1)).trim()}…`;
}

export function resolveCtaIconKind(
  ikon: CtaIkon | undefined,
  jenis: CtaJenis
): Exclude<CtaIkon, "auto"> {
  if (ikon && ikon !== "auto") return ikon;
  if (jenis === "promo") return "tag";
  if (jenis === "follow") return "follow";
  if (jenis === "komentar") return "comment";
  if (jenis === "keranjang") return "cart";
  return "bag";
}

function renderIconSvgPaths(kind: Exclude<CtaIkon, "auto">, stroke: string): string {
  switch (kind) {
    case "bag":
      return `
        <path d="M6 8h12l-1 12H7L6 8z" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M9 8V6a3 3 0 0 1 6 0v2" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round"/>
      `;
    case "cart":
      return `
        <path d="M3 4h2l2.2 10.5h10.5l2-7.5H6.2" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="9" cy="18.5" r="1.6" fill="${stroke}"/>
        <circle cx="16.5" cy="18.5" r="1.6" fill="${stroke}"/>
      `;
    case "link":
      return `
        <path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L10.8 5.1" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M14 11a5 5 0 0 0-7.07 0L4.8 13.12a5 5 0 0 0 7.07 7.07l1.3-1.3" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round"/>
      `;
    case "tag":
      return `
        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>
        <circle cx="7.5" cy="7.5" r="1.6" fill="${stroke}"/>
      `;
    case "tap":
      return `
        <path d="M9 11V5a2 2 0 0 1 4 0v6" fill="none" stroke="${stroke}" stroke-width="2.1" stroke-linecap="round"/>
        <path d="M13 10.5a2 2 0 0 1 4 0v3.5l-1 6H9.5l-3.2-4.6a1.8 1.8 0 0 1 2.7-2.3L9 13" fill="none" stroke="${stroke}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    case "follow":
      return `
        <circle cx="9.5" cy="7.5" r="3.5" fill="none" stroke="${stroke}" stroke-width="2.2"/>
        <path d="M3 19.5c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M19 8v6M16 11h6" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round"/>
      `;
    case "comment":
      return `
        <path d="M21 11.5a8.4 8.4 0 0 1-9 8.5 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-4.7A8.3 8.3 0 0 1 3.5 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round"/>
      `;
    default:
      return "";
  }
}

export function resolveCtaPositionCoords(params: {
  posisi: CtaPosisi;
  gaya: CtaGayaVisual;
  platform: PlatformTarget;
  subAktif: boolean;
  subPosisi: SubtitlePosisi;
  frameW: number;
  frameH: number;
  cardW: number;
  cardH: number;
  ctaPosX?: number | null;
  ctaPosY?: number | null;
}): { resolvedPos: "atas" | "tengah" | "bawah"; x: number; y: number } {
  const {
    posisi,
    gaya,
    platform,
    subAktif,
    subPosisi,
    frameW,
    frameH,
    cardW,
    cardH,
    ctaPosX,
    ctaPosY,
  } = params;
  const sy = frameH / 1920;

  let resolvedPos: "atas" | "tengah" | "bawah";
  if (posisi === "atas" || posisi === "tengah" || posisi === "bawah") {
    resolvedPos = posisi;
  } else if (gaya === "center_spotlight") {
    resolvedPos = "tengah";
  } else if (platform === "universal" || platform === "reels" || platform === "shorts") {
    // Universal / Reels / Shorts: stay safely inside intersection safe zone, never colliding with subtitle
    if (subAktif && (subPosisi === "agak_atas" || subPosisi === "tengah")) {
      resolvedPos = "atas";
    } else if (subAktif && subPosisi === "atas") {
      resolvedPos = "tengah";
    } else if (subAktif && subPosisi === "bawah") {
      resolvedPos = "atas";
    } else {
      resolvedPos = "atas";
    }
  } else {
    // Single-platform TikTok / Shopee: if subtitle is low, move to atas/tengah; otherwise bottom safe zone
    resolvedPos = subAktif && subPosisi === "bawah" ? "tengah" : "bawah";
  }

  let y: number;
  if (ctaPosY != null && Number.isFinite(Number(ctaPosY))) {
    const normY = Math.max(0.08, Math.min(0.92, Number(ctaPosY)));
    y = Math.round(normY * frameH - cardH * 0.5);
  } else if (resolvedPos === "atas") {
    // Safely below top status bar (14%) — hook headline has ended before CTA starts
    y = Math.round(255 * sy);
  } else if (resolvedPos === "tengah") {
    y = Math.round((frameH - cardH) * 0.47);
  } else {
    // Bottom safe zone: clear of bottom 15-20% platform captions/UI
    y = Math.round(frameH * 0.74 - cardH * 0.5);
  }

  const minY = ctaPosY != null ? Math.round(70 * sy) : Math.round(170 * sy);
  const maxY = Math.max(
    minY,
    frameH - cardH - (ctaPosY != null ? Math.round(70 * sy) : Math.round(175 * sy))
  );
  y = Math.max(minY, Math.min(maxY, y));

  const x =
    ctaPosX != null && Number.isFinite(Number(ctaPosX))
      ? Math.max(
          0,
          Math.min(Math.max(0, frameW - cardW), Math.round(Math.max(0.08, Math.min(0.92, Number(ctaPosX))) * frameW - cardW * 0.5))
        )
      : Math.max(0, Math.round((frameW - cardW) / 2));

  return { resolvedPos, x, y };
}

export interface RenderedCtaAssets {
  cardPngPath: string;
  shimmerPngPath: string | null;
  cursorPngPath: string | null;
  width: number;
  height: number;
  x: number;
  y: number;
  resolvedPos: "atas" | "tengah" | "bawah";
  dimBackdrop: boolean;
}

function buildCtaSvg(params: {
  gaya: CtaGayaVisual;
  palette: CtaThemePalette;
  iconKind: Exclude<CtaIkon, "auto">;
  instruksi: string;
  alasan: string;
  includeAlasan: boolean;
  scale: number;
  fontFamily: string;
}): { svg: string; width: number; height: number } {
  const { gaya, palette, iconKind, instruksi, alasan, includeAlasan, scale, fontFamily } = params;
  const s = (n: number) => Math.max(1, Math.round(n * scale));

  const mainText = xmlEscape(truncateLabel(instruksi.toUpperCase(), 30));
  const reasonText = xmlEscape(truncateLabel(alasan.toUpperCase(), 38));
  const showReason = Boolean(includeAlasan && reasonText && gaya !== "pill_minimal");
  const hasIcon = iconKind !== "none";

  const iconSvg = (cx: number, cy: number, boxSize: number, r: number) => {
    if (!hasIcon) return "";
    const iconScale = (boxSize * 0.56) / 24;
    const ix = cx - 12 * iconScale;
    const iy = cy - 12 * iconScale;
    return `
      <rect x="${cx - boxSize / 2}" y="${cy - boxSize / 2}" width="${boxSize}" height="${boxSize}" rx="${r}" fill="${palette.iconBg}"/>
      <g transform="translate(${ix.toFixed(2)},${iy.toFixed(2)}) scale(${iconScale.toFixed(3)})">
        ${renderIconSvgPaths(iconKind, palette.iconStroke)}
      </g>
    `;
  };

  const arrowSvg = (cx: number, cy: number, color: string, size: number) => {
    const sc = size / 24;
    return `
      <g transform="translate(${(cx - 12 * sc).toFixed(2)},${(cy - 12 * sc).toFixed(2)}) scale(${sc.toFixed(3)})">
        <path d="M9 6l6 6-6 6" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      </g>
    `;
  };

  if (gaya === "center_spotlight") {
    const w = s(860);
    const h = s(showReason ? 310 : 250);
    const cardY = s(showReason ? 42 : 12);
    const cardH = h - cardY - s(14);
    const btnW = s(700);
    const btnH = s(98);
    const btnX = Math.round((w - btnW) / 2);
    const btnY = cardY + cardH - btnH - s(28);
    return {
      width: w,
      height: h,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${palette.bgStart}" stop-opacity="${palette.bgOpacity}"/>
            <stop offset="100%" stop-color="${palette.bgEnd}" stop-opacity="${palette.bgOpacity}"/>
          </linearGradient>
        </defs>
        <rect x="${s(10)}" y="${cardY + s(8)}" width="${w - s(20)}" height="${cardH}" rx="${s(36)}" fill="#000000" fill-opacity="0.35"/>
        <rect x="${s(10)}" y="${cardY}" width="${w - s(20)}" height="${cardH}" rx="${s(36)}" fill="url(#bg)" stroke="${palette.border}" stroke-opacity="${palette.borderOpacity}" stroke-width="${s(3)}"/>
        ${
          showReason
            ? `<rect x="${Math.round((w - s(560)) / 2)}" y="${s(12)}" width="${s(560)}" height="${s(54)}" rx="${s(27)}" fill="${palette.badgeBg}" stroke="#ffffff" stroke-opacity="0.7" stroke-width="${s(2)}"/>
               <text x="${Math.round(w / 2)}" y="${s(47)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(24)}" fill="${palette.badgeText}">${reasonText}</text>`
            : ""
        }
        <text x="${Math.round(w / 2)}" y="${cardY + s(showReason ? 76 : 62)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(32)}" fill="${palette.text}">${mainText}</text>
        <rect x="${btnX}" y="${btnY}" width="${btnW}" height="${btnH}" rx="${Math.round(btnH / 2)}" fill="${palette.badgeBg}"/>
        ${iconSvg(btnX + s(56), btnY + Math.round(btnH / 2), s(62), Math.round(s(62) / 2))}
        <text x="${Math.round(w / 2 + (hasIcon ? s(14) : 0))}" y="${btnY + Math.round(btnH * 0.62)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(30)}" fill="${palette.badgeText}">TAP UNTUK DETAIL</text>
        ${arrowSvg(btnX + btnW - s(46), btnY + Math.round(btnH / 2), palette.badgeText, s(32))}
      </svg>`,
    };
  }

  if (gaya === "glass_banner") {
    const w = s(900);
    const h = s(showReason ? 168 : 132);
    const cy = Math.round(h / 2);
    const textX = hasIcon ? s(144) : s(48);
    return {
      width: w,
      height: h,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="${palette.bgStart}" stop-opacity="${Math.min(0.95, palette.bgOpacity)}"/>
            <stop offset="100%" stop-color="${palette.bgEnd}" stop-opacity="${Math.min(0.92, palette.bgOpacity)}"/>
          </linearGradient>
        </defs>
        <rect x="${s(6)}" y="${s(10)}" width="${w - s(12)}" height="${h - s(16)}" rx="${s(28)}" fill="#000000" fill-opacity="0.32"/>
        <rect x="${s(6)}" y="${s(4)}" width="${w - s(12)}" height="${h - s(16)}" rx="${s(28)}" fill="url(#bg)" stroke="${palette.border}" stroke-opacity="${palette.borderOpacity}" stroke-width="${s(2.5)}"/>
        ${iconSvg(s(76), cy - s(2), s(80), s(20))}
        <text x="${textX}" y="${showReason ? cy - s(10) : cy + s(11)}" text-anchor="start" font-family="${fontFamily}" font-weight="bold" font-size="${s(33)}" fill="${palette.text}">${mainText}</text>
        ${
          showReason
            ? `<text x="${textX}" y="${cy + s(32)}" text-anchor="start" font-family="${fontFamily}" font-weight="bold" font-size="${s(23)}" fill="${palette.subText}">${reasonText}</text>`
            : ""
        }
        ${arrowSvg(w - s(48), cy - s(2), palette.text, s(36))}
      </svg>`,
    };
  }

  if (gaya === "promo_ribbon") {
    const w = s(860);
    const h = s(showReason ? 196 : 158);
    const pillY = s(36);
    const pillH = h - pillY - s(10);
    const pillCy = pillY + Math.round(pillH / 2);
    const badgeLabel = reasonText || "PENAWARAN TERBATAS";
    const badgeW = Math.min(s(620), Math.max(s(320), s(badgeLabel.length * 16 + 68)));
    const badgeX = Math.round((w - badgeW) / 2);
    return {
      width: w,
      height: h,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${palette.bgStart}" stop-opacity="${palette.bgOpacity}"/>
            <stop offset="100%" stop-color="${palette.bgEnd}" stop-opacity="${palette.bgOpacity}"/>
          </linearGradient>
        </defs>
        <rect x="${s(8)}" y="${pillY + s(7)}" width="${w - s(16)}" height="${pillH}" rx="${s(30)}" fill="#000000" fill-opacity="0.32"/>
        <rect x="${s(8)}" y="${pillY}" width="${w - s(16)}" height="${pillH}" rx="${s(30)}" fill="url(#bg)" stroke="${palette.border}" stroke-opacity="${palette.borderOpacity}" stroke-width="${s(3)}"/>
        <rect x="${badgeX}" y="${s(6)}" width="${badgeW}" height="${s(46)}" rx="${s(23)}" fill="${palette.badgeBg}" stroke="#ffffff" stroke-opacity="0.85" stroke-width="${s(2)}"/>
        <text x="${Math.round(w / 2)}" y="${s(37)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(22)}" fill="${palette.badgeText}">${badgeLabel}</text>
        ${iconSvg(s(82), pillCy + s(4), s(68), s(18))}
        <text x="${Math.round(w / 2 + (hasIcon ? s(14) : 0))}" y="${pillCy + s(15)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(34)}" fill="${palette.text}">${mainText}</text>
        ${arrowSvg(w - s(54), pillCy + s(4), palette.text, s(34))}
      </svg>`,
    };
  }

  if (gaya === "dual_card") {
    const w = s(860);
    const h = s(showReason ? 186 : 114);
    const btnY = showReason ? s(68) : s(6);
    const btnH = s(104);
    const btnCy = btnY + Math.round(btnH / 2);
    const reasonW = Math.min(s(760), Math.max(s(380), s(reasonText.length * 16 + 74)));
    const reasonX = Math.round((w - reasonW) / 2);
    return {
      width: w,
      height: h,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${palette.bgStart}" stop-opacity="${palette.bgOpacity}"/>
            <stop offset="100%" stop-color="${palette.bgEnd}" stop-opacity="${palette.bgOpacity}"/>
          </linearGradient>
        </defs>
        ${
          showReason
            ? `<rect x="${reasonX}" y="${s(4)}" width="${reasonW}" height="${s(50)}" rx="${s(25)}" fill="${palette.reasonBg}" fill-opacity="0.93" stroke="${palette.border}" stroke-opacity="0.45" stroke-width="${s(2)}"/>
               <text x="${Math.round(w / 2)}" y="${s(37)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(23)}" fill="${palette.reasonText}">${reasonText}</text>`
            : ""
        }
        <rect x="${s(8)}" y="${btnY + s(7)}" width="${w - s(16)}" height="${btnH}" rx="${Math.round(btnH / 2)}" fill="#000000" fill-opacity="0.32"/>
        <rect x="${s(8)}" y="${btnY}" width="${w - s(16)}" height="${btnH}" rx="${Math.round(btnH / 2)}" fill="url(#bg)" stroke="${palette.border}" stroke-opacity="${palette.borderOpacity}" stroke-width="${s(3)}"/>
        ${iconSvg(s(74), btnCy, s(66), Math.round(s(66) / 2))}
        <text x="${Math.round(w / 2 + (hasIcon ? s(12) : 0))}" y="${btnCy + s(12)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(33)}" fill="${palette.text}">${mainText}</text>
        ${arrowSvg(w - s(54), btnCy, palette.text, s(34))}
      </svg>`,
    };
  }

  if (gaya === "pill_minimal") {
    const w = s(Math.min(820, Math.max(460, mainText.length * 22 + (hasIcon ? 180 : 110))));
    const h = s(98);
    const cy = Math.round(h / 2) - s(2);
    return {
      width: w,
      height: h,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${palette.bgStart}" stop-opacity="${palette.bgOpacity}"/>
            <stop offset="100%" stop-color="${palette.bgEnd}" stop-opacity="${palette.bgOpacity}"/>
          </linearGradient>
        </defs>
        <rect x="${s(6)}" y="${s(8)}" width="${w - s(12)}" height="${h - s(14)}" rx="${Math.round((h - s(14)) / 2)}" fill="#000000" fill-opacity="0.28"/>
        <rect x="${s(6)}" y="${s(3)}" width="${w - s(12)}" height="${h - s(14)}" rx="${Math.round((h - s(14)) / 2)}" fill="url(#bg)" stroke="${palette.border}" stroke-opacity="${palette.borderOpacity}" stroke-width="${s(2.5)}"/>
        ${iconSvg(s(56), cy, s(56), Math.round(s(56) / 2))}
        <text x="${Math.round(w / 2 + (hasIcon ? s(18) : 0))}" y="${cy + s(10)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(29)}" fill="${palette.text}">${mainText}</text>
      </svg>`,
    };
  }

  // floating_pill & cursor_tap
  const w = s(840);
  const h = s(showReason ? 164 : 118);
  const pillY = showReason ? s(44) : s(6);
  const pillH = s(104);
  const pillCy = pillY + Math.round(pillH / 2);
  const reasonW = Math.min(s(660), Math.max(s(320), s(reasonText.length * 15 + 64)));
  const reasonX = Math.round((w - reasonW) / 2);
  return {
    width: w,
    height: h,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${palette.bgStart}" stop-opacity="${palette.bgOpacity}"/>
          <stop offset="100%" stop-color="${palette.bgEnd}" stop-opacity="${palette.bgOpacity}"/>
        </linearGradient>
      </defs>
      <rect x="${s(8)}" y="${pillY + s(7)}" width="${w - s(16)}" height="${pillH}" rx="${Math.round(pillH / 2)}" fill="#000000" fill-opacity="0.3"/>
      <rect x="${s(8)}" y="${pillY}" width="${w - s(16)}" height="${pillH}" rx="${Math.round(pillH / 2)}" fill="url(#bg)" stroke="${palette.border}" stroke-opacity="${palette.borderOpacity}" stroke-width="${s(3)}"/>
      ${
        showReason
          ? `<rect x="${reasonX}" y="${s(6)}" width="${reasonW}" height="${s(46)}" rx="${s(23)}" fill="${palette.badgeBg}" stroke="#ffffff" stroke-opacity="0.8" stroke-width="${s(2)}"/>
             <text x="${Math.round(w / 2)}" y="${s(37)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(22)}" fill="${palette.badgeText}">${reasonText}</text>`
          : ""
      }
      ${iconSvg(s(74), pillCy, s(66), Math.round(s(66) / 2))}
      <text x="${Math.round(w / 2 + (hasIcon ? s(10) : 0))}" y="${pillCy + s(11)}" text-anchor="middle" font-family="${fontFamily}" font-weight="bold" font-size="${s(32)}" fill="${palette.text}">${mainText}</text>
      ${arrowSvg(w - s(54), pillCy, palette.text, s(34))}
    </svg>`,
  };
}

function buildShimmerSvg(width: number, height: number, scale: number): { svg: string; shimmerW: number } {
  const shimmerW = Math.max(48, Math.round(220 * scale));
  const skew = Math.round(52 * scale);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${shimmerW}" height="${height}" viewBox="0 0 ${shimmerW} ${height}">
    <defs>
      <linearGradient id="sg" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
        <stop offset="50%" stop-color="#ffffff" stop-opacity="0.42"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <polygon points="${skew},0 ${shimmerW},0 ${shimmerW - skew},${height} 0,${height}" fill="url(#sg)"/>
  </svg>`;
  return { svg, shimmerW };
}

function buildCursorSvg(scale: number): { svg: string; size: number } {
  const size = Math.max(36, Math.round(92 * scale));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
    <circle cx="24" cy="20" r="14" fill="#ffffff" fill-opacity="0.28" stroke="#ffffff" stroke-opacity="0.8" stroke-width="2"/>
    <path d="M22 30V17a3.2 3.2 0 0 1 6.4 0v10.5a3 3 0 0 1 5.6 1.2v1.2a3 3 0 0 1 5.4 1.5v1.6a3 3 0 0 1 5.1 2.1v6.2c0 6.8-4.8 11.7-11.5 11.7H27c-4.4 0-7.7-2.4-10.2-6.1l-4.9-7.2a2.9 2.9 0 0 1 4.6-3.5L22 39V30z" fill="#ffffff" stroke="#0f172a" stroke-width="2.6" stroke-linejoin="round"/>
  </svg>`;
  return { svg, size };
}

export async function renderCtaOverlayAssets(params: {
  overlayInfo: OverlayInfo;
  cfg: KonfigurasiData;
  folderTemp: string;
}): Promise<RenderedCtaAssets | null> {
  const { overlayInfo, cfg, folderTemp } = params;
  if (!overlayInfo.cta_aktif) return null;

  const caps = await deteksiKapabilitasFfmpeg();
  if (!caps.hasLibrsvg) return null;

  const gaya: CtaGayaVisual = overlayInfo.cta_gaya_visual || cfg.cta_gaya_visual || "floating_pill";
  const tema: CtaWarnaTema = overlayInfo.cta_warna_tema || cfg.cta_warna_tema || "neutral_contrast";
  const palette = CTA_THEME_PALETTES[tema] || CTA_THEME_PALETTES.neutral_contrast;
  const jenis: CtaJenis = overlayInfo.cta_jenis || cfg.cta_jenis || "produk";
  const iconKind = resolveCtaIconKind(overlayInfo.cta_ikon || cfg.cta_ikon, jenis);
  const animasi: CtaAnimasi = overlayInfo.cta_animasi || cfg.cta_animasi || "shimmer_pop";
  const posisi: CtaPosisi = overlayInfo.cta_posisi || cfg.cta_posisi || "auto";
  const safeCtaScale =
    overlayInfo.cta_scale != null && Number.isFinite(Number(overlayInfo.cta_scale))
      ? Math.max(0.55, Math.min(1.9, Number(overlayInfo.cta_scale)))
      : 1;
  const scale = (cfg.lebar / 1080) * safeCtaScale;

  const instruksi =
    overlayInfo.cta_instruksi_text ||
    (jenis === "follow"
      ? "FOLLOW UNTUK REKOMENDASI"
      : jenis === "komentar"
        ? "KOMEN DI BAWAH SEKARANG"
        : "CEK PRODUKNYA SEKARANG!");
  const alasan = String(overlayInfo.cta_alasan_text || "").trim();
  const includeAlasan = overlayInfo.cta_alasan_aktif !== false && Boolean(alasan);

  const fontFamily =
    cfg.font_gaya === "rounded"
      ? "Arial Rounded MT Bold, Helvetica Neue, DejaVu Sans, Arial, sans-serif"
      : cfg.font_gaya === "minimalis"
        ? "Helvetica Neue, Arial, DejaVu Sans, sans-serif"
        : "Arial, Helvetica Neue, DejaVu Sans, sans-serif";

  const { svg, width, height } = buildCtaSvg({
    gaya,
    palette,
    iconKind,
    instruksi,
    alasan,
    includeAlasan,
    scale,
    fontFamily,
  });

  const cardSvgPath = path.join(folderTemp, "cta_card.svg");
  const cardPngPath = path.join(folderTemp, "cta_card.png");
  fs.writeFileSync(cardSvgPath, svg, "utf8");

  // Gelombang 17: kartu, shimmer, dan kursor adalah konversi SVG->PNG
  // yang saling bebas; jalankan paralel, bukan tiga await berurutan.
  // Semantik kegagalan sama: kartu gagal = null, shimmer/kursor gagal
  // = aset itu saja yang hilang.
  const konversiSvgPng = async (
    svgPath: string,
    pngPath: string,
    ukuranMin: number
  ): Promise<string | null> => {
    try {
      await jalankanPerintah("ffmpeg", [
        "-y",
        "-i",
        svgPath,
        "-frames:v",
        "1",
        "-pix_fmt",
        "rgba",
        pngPath,
      ]);
      if (fs.existsSync(pngPath) && fs.statSync(pngPath).size > ukuranMin) {
        return pngPath;
      }
    } catch {
      // aset opsional/kartu ditangani pemanggil dari nilai null
    }
    return null;
  };

  let shimSvgPath: string | null = null;
  let shimOut: string | null = null;
  if (animasi === "shimmer_pop") {
    const shim = buildShimmerSvg(width, height, scale);
    shimSvgPath = path.join(folderTemp, "cta_shimmer.svg");
    shimOut = path.join(folderTemp, "cta_shimmer.png");
    fs.writeFileSync(shimSvgPath, shim.svg, "utf8");
  }
  let curSvgPath: string | null = null;
  let curOut: string | null = null;
  if (gaya === "cursor_tap" || animasi === "tap_pulse") {
    const cur = buildCursorSvg(scale);
    curSvgPath = path.join(folderTemp, "cta_cursor.svg");
    curOut = path.join(folderTemp, "cta_cursor.png");
    fs.writeFileSync(curSvgPath, cur.svg, "utf8");
  }

  const [cardHasil, shimmerPngPath, cursorPngPath] = await Promise.all([
    konversiSvgPng(cardSvgPath, cardPngPath, 99),
    shimSvgPath && shimOut
      ? konversiSvgPng(shimSvgPath, shimOut, 50)
      : Promise.resolve(null),
    curSvgPath && curOut
      ? konversiSvgPng(curSvgPath, curOut, 50)
      : Promise.resolve(null),
  ]);
  if (!cardHasil) return null;

  const pos = resolveCtaPositionCoords({
    posisi,
    gaya,
    platform: cfg.platform_target || "universal",
    subAktif: overlayInfo.subtitle_aktif,
    subPosisi: overlayInfo.subtitle_posisi || cfg.subtitle_posisi || "standar",
    frameW: cfg.lebar,
    frameH: cfg.tinggi,
    cardW: width,
    cardH: height,
    ctaPosX: overlayInfo.cta_pos_x ?? null,
    ctaPosY: overlayInfo.cta_pos_y ?? null,
  });

  return {
    cardPngPath,
    shimmerPngPath,
    cursorPngPath,
    width,
    height,
    x: pos.x,
    y: pos.y,
    resolvedPos: pos.resolvedPos,
    dimBackdrop: gaya === "center_spotlight",
  };
}
