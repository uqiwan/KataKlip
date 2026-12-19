/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CtaAnimasi,
  CtaGaya,
  CtaIkon,
  CtaJenis,
  CtaPosisi,
  CtaWarnaTema,
  FontGaya,
  PlatformTarget,
  Rencana,
  SubtitlePosisi,
} from '../types/clipcut';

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
    bgStart: '#FFFFFF',
    bgEnd: '#F1F5F9',
    bgOpacity: 0.97,
    border: '#CBD5E1',
    borderOpacity: 0.9,
    text: '#0F172A',
    subText: '#475569',
    badgeBg: '#10B981',
    badgeText: '#FFFFFF',
    reasonBg: '#0F172A',
    reasonText: '#F8FAFC',
    iconBg: '#10B981',
    iconStroke: '#FFFFFF',
  },
  dark_glass: {
    bgStart: '#0F172A',
    bgEnd: '#1E293B',
    bgOpacity: 0.9,
    border: '#94A3B8',
    borderOpacity: 0.55,
    text: '#FFFFFF',
    subText: '#CBD5E1',
    badgeBg: '#6366F1',
    badgeText: '#FFFFFF',
    reasonBg: '#1E293B',
    reasonText: '#E2E8F0',
    iconBg: '#6366F1',
    iconStroke: '#FFFFFF',
  },
  emerald_trust: {
    bgStart: '#10B981',
    bgEnd: '#059669',
    bgOpacity: 0.96,
    border: '#A7F3D0',
    borderOpacity: 0.85,
    text: '#FFFFFF',
    subText: '#ECFDF5',
    badgeBg: '#064E3B',
    badgeText: '#ECFDF5',
    reasonBg: '#0F172A',
    reasonText: '#ECFDF5',
    iconBg: '#064E3B',
    iconStroke: '#FFFFFF',
  },
  coral_amber: {
    bgStart: '#F97316',
    bgEnd: '#E11D48',
    bgOpacity: 0.96,
    border: '#FED7AA',
    borderOpacity: 0.9,
    text: '#FFFFFF',
    subText: '#FFF7ED',
    badgeBg: '#1E1B4B',
    badgeText: '#FEF3C7',
    reasonBg: '#18181B',
    reasonText: '#FEF3C7',
    iconBg: '#1E1B4B',
    iconStroke: '#FFFFFF',
  },
  gold_accent: {
    bgStart: '#FACC15',
    bgEnd: '#F59E0B',
    bgOpacity: 0.97,
    border: '#FFFFFF',
    borderOpacity: 0.95,
    text: '#0F172A',
    subText: '#1E293B',
    badgeBg: '#111827',
    badgeText: '#FDE047',
    reasonBg: '#111827',
    reasonText: '#FFFFFF',
    iconBg: '#111827',
    iconStroke: '#FDE047',
  },
};

export function resolveFontFamily(fontGaya?: FontGaya | string | null): string {
  if (fontGaya === 'rounded') {
    return '"Nunito", "Arial Rounded MT Bold", "Plus Jakarta Sans", system-ui, sans-serif';
  }
  if (fontGaya === 'minimalis') {
    return '"Inter", "Helvetica Neue", Arial, system-ui, sans-serif';
  }
  return '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
}

export function resolveCtaIconKind(
  ikon: CtaIkon | undefined,
  jenis: CtaJenis | string | undefined
): Exclude<CtaIkon, 'auto'> {
  if (ikon && ikon !== 'auto') return ikon;
  if (jenis === 'promo') return 'tag';
  if (jenis === 'follow') return 'follow';
  if (jenis === 'komentar') return 'comment';
  if (jenis === 'keranjang') return 'cart';
  return 'bag';
}

function truncateLabel(text: string, maxChars: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(4, maxChars - 1)).trim()}…`;
}

export function resolveCtaPositionCoords(params: {
  posisi: CtaPosisi;
  gaya: CtaGaya;
  platform: PlatformTarget;
  subAktif: boolean;
  subPosisi: SubtitlePosisi;
  frameW: number;
  frameH: number;
  cardW: number;
  cardH: number;
}): { resolvedPos: 'atas' | 'tengah' | 'bawah'; x: number; y: number } {
  const { posisi, gaya, platform, subAktif, subPosisi, frameW, frameH, cardW, cardH } = params;
  const sy = frameH / 1920;

  let resolvedPos: 'atas' | 'tengah' | 'bawah';
  if (posisi === 'atas' || posisi === 'tengah' || posisi === 'bawah') {
    resolvedPos = posisi;
  } else if (gaya === 'center_spotlight') {
    resolvedPos = 'tengah';
  } else if (platform === 'universal' || platform === 'reels' || platform === 'shorts') {
    if (subAktif && subPosisi === 'atas') {
      resolvedPos = 'tengah';
    } else {
      resolvedPos = 'atas';
    }
  } else {
    resolvedPos = subAktif && subPosisi === 'bawah' ? 'tengah' : 'bawah';
  }

  let y: number;
  if (resolvedPos === 'atas') {
    y = Math.round(255 * sy);
  } else if (resolvedPos === 'tengah') {
    y = Math.round((frameH - cardH) * 0.47);
  } else {
    y = Math.round(frameH * 0.74 - cardH * 0.5);
  }

  const minY = Math.round(170 * sy);
  const maxY = Math.max(minY, frameH - cardH - Math.round(175 * sy));
  y = Math.max(minY, Math.min(maxY, y));
  const x = Math.max(0, Math.round((frameW - cardW) / 2));

  return { resolvedPos, x, y };
}

function drawCtaVectorIcon(
  ctx: CanvasRenderingContext2D,
  kind: Exclude<CtaIkon, 'auto'>,
  cx: number,
  cy: number,
  boxSize: number,
  radius: number,
  bgColor: string,
  strokeColor: string
): void {
  if (kind === 'none') return;
  ctx.save();
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(cx - boxSize / 2, cy - boxSize / 2, boxSize, boxSize, radius);
  ctx.fill();

  const sc = (boxSize * 0.54) / 24;
  ctx.translate(cx - 12 * sc, cy - 12 * sc);
  ctx.scale(sc, sc);
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (kind === 'bag') {
    ctx.beginPath();
    ctx.moveTo(6, 8);
    ctx.lineTo(18, 8);
    ctx.lineTo(17, 20);
    ctx.lineTo(7, 20);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(12, 8, 3, Math.PI, 0, false);
    ctx.stroke();
  } else if (kind === 'cart') {
    ctx.beginPath();
    ctx.moveTo(3, 4);
    ctx.lineTo(5, 4);
    ctx.lineTo(7.2, 14.5);
    ctx.lineTo(17.7, 14.5);
    ctx.lineTo(19.7, 7);
    ctx.lineTo(6.2, 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(9, 18.5, 1.6, 0, Math.PI * 2);
    ctx.arc(16.5, 18.5, 1.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'tag') {
    ctx.beginPath();
    ctx.moveTo(20.5, 13.4);
    ctx.lineTo(13.4, 20.5);
    ctx.lineTo(2, 12);
    ctx.lineTo(2, 2);
    ctx.lineTo(12, 2);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(7.5, 7.5, 1.7, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'follow') {
    ctx.beginPath();
    ctx.arc(9.5, 7.5, 3.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(9.5, 19.5, 6.2, Math.PI, 0, false);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(19, 8);
    ctx.lineTo(19, 14);
    ctx.moveTo(16, 11);
    ctx.lineTo(22, 11);
    ctx.stroke();
  } else if (kind === 'comment') {
    ctx.beginPath();
    ctx.arc(12, 11.5, 8.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(6.5, 17.5);
    ctx.lineTo(3.5, 21);
    ctx.lineTo(9, 19.2);
    ctx.stroke();
  } else if (kind === 'link') {
    ctx.beginPath();
    ctx.arc(15, 9, 4.5, -Math.PI * 0.75, Math.PI * 0.25);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(9, 15, 4.5, Math.PI * 0.25, Math.PI * 1.25);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(9.5, 14.5);
    ctx.lineTo(14.5, 9.5);
    ctx.stroke();
  } else {
    // tap
    ctx.beginPath();
    ctx.moveTo(11, 13);
    ctx.lineTo(11, 5.5);
    ctx.arc(12.5, 5.5, 1.5, Math.PI, 0, false);
    ctx.lineTo(14, 13);
    ctx.lineTo(18, 13);
    ctx.lineTo(17, 20);
    ctx.lineTo(8.5, 20);
    ctx.lineTo(6, 15);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

function drawChevronArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const r = size * 0.28;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.4, cy - r);
  ctx.lineTo(cx + r * 0.6, cy);
  ctx.lineTo(cx - r * 0.4, cy + r);
  ctx.stroke();
  ctx.restore();
}

function drawPointerCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  ctx.save();
  ctx.translate(x, y);
  const sc = size / 64;
  ctx.scale(sc, sc);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(24, 20, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(22, 30);
  ctx.lineTo(22, 16);
  ctx.lineTo(28, 16);
  ctx.lineTo(28, 26);
  ctx.lineTo(42, 29);
  ctx.lineTo(42, 43);
  ctx.lineTo(27, 48);
  ctx.lineTo(14, 38);
  ctx.lineTo(17, 34);
  ctx.lineTo(22, 39);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function drawEnhancedCtaOverlay(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  t: number;
  ctaStart: number;
  rencana: Rencana;
  ctaText: string;
  ctaAlasan: string;
  subAktif: boolean;
  subPosisi: SubtitlePosisi;
  fontFamily: string;
}): void {
  const { ctx, width, height, t, ctaStart, rencana, ctaText, ctaAlasan, subAktif, subPosisi, fontFamily } =
    params;

  const ov = rencana.overlay;
  const pg = rencana.pengaturan;
  const gaya: CtaGaya = (ov?.cta_gaya_visual || pg?.cta_gaya_visual || 'floating_pill') as CtaGaya;
  const tema: CtaWarnaTema = (ov?.cta_warna_tema || pg?.cta_warna_tema || 'coral_amber') as CtaWarnaTema;
  const palette = CTA_THEME_PALETTES[tema] || CTA_THEME_PALETTES.coral_amber;
  const jenis: CtaJenis = (ov?.cta_jenis || pg?.cta_jenis || 'produk') as CtaJenis;
  const iconKind = resolveCtaIconKind(ov?.cta_ikon || pg?.cta_ikon, jenis);
  const animasi: CtaAnimasi = (ov?.cta_animasi || pg?.cta_animasi || 'shimmer_pop') as CtaAnimasi;
  const posisi: CtaPosisi = (ov?.cta_posisi || pg?.cta_posisi || 'auto') as CtaPosisi;
  const platform: PlatformTarget = (pg?.platform_target || 'universal') as PlatformTarget;

  const scale = width / 1080;
  const s = (n: number) => Math.max(1, Math.round(n * scale));

  const mainText = truncateLabel(ctaText.toUpperCase(), 30);
  const reasonText = truncateLabel(ctaAlasan.toUpperCase(), 38);
  const showReason = Boolean(reasonText && gaya !== 'pill_minimal');
  const hasIcon = iconKind !== 'none';

  // Compute card dimensions matching server svg geometries
  let cardW = s(840);
  let cardH = s(showReason ? 164 : 118);
  if (gaya === 'center_spotlight') {
    cardW = s(860);
    cardH = s(showReason ? 310 : 250);
  } else if (gaya === 'glass_banner') {
    cardW = s(900);
    cardH = s(showReason ? 168 : 132);
  } else if (gaya === 'promo_ribbon') {
    cardW = s(860);
    cardH = s(showReason ? 196 : 158);
  } else if (gaya === 'dual_card') {
    cardW = s(860);
    cardH = s(showReason ? 186 : 114);
  } else if (gaya === 'pill_minimal') {
    cardW = s(Math.min(820, Math.max(460, mainText.length * 22 + (hasIcon ? 180 : 110))));
    cardH = s(98);
  }

  const pos = resolveCtaPositionCoords({
    posisi,
    gaya,
    platform,
    subAktif,
    subPosisi,
    frameW: width,
    frameH: height,
    cardW,
    cardH,
  });

  const userCtaScale =
    ov?.cta_scale != null && Number.isFinite(Number(ov.cta_scale))
      ? Math.max(0.55, Math.min(1.9, Number(ov.cta_scale)))
      : 1;
  const hasCustomX = ov?.cta_pos_x != null && Number.isFinite(Number(ov.cta_pos_x));
  const hasCustomY = ov?.cta_pos_y != null && Number.isFinite(Number(ov.cta_pos_y));
  const centerX = hasCustomX
    ? Math.max(cardW * userCtaScale * 0.35, Math.min(width - cardW * userCtaScale * 0.35, Number(ov!.cta_pos_x) * width))
    : pos.x + cardW / 2;
  const centerY = hasCustomY
    ? Math.max(cardH * userCtaScale * 0.5, Math.min(height - cardH * userCtaScale * 0.5, Number(ov!.cta_pos_y) * height))
    : pos.y + cardH / 2;

  // Dim backdrop for center_spotlight
  const elapsed = Math.max(0, t - ctaStart);
  const fadeAlpha = Math.min(1, elapsed / 0.14);
  if (gaya === 'center_spotlight') {
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${(0.38 * fadeAlpha).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Smooth animation transforms (never rapid strobing)
  let animScale = 1;
  if (animasi !== 'statis' && elapsed < 0.18) {
    const p = elapsed / 0.18;
    const ease = 1 - Math.pow(1 - p, 3);
    animScale = 0.9 + 0.1 * ease;
  } else if (animasi === 'tap_pulse') {
    animScale = 1 + 0.022 * Math.sin(elapsed * Math.PI * 2.2);
  }

  const arrowSlideX =
    animasi === 'slide_arrow' ? Math.sin(elapsed * Math.PI * 2.4) * s(6) : 0;

  ctx.save();
  ctx.globalAlpha = fadeAlpha;
  ctx.translate(centerX, centerY);
  ctx.scale(animScale * userCtaScale, animScale * userCtaScale);
  ctx.translate(-cardW / 2, -cardH / 2);

  // Halo pulse ring behind card
  if (animasi === 'halo_pulse') {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * Math.PI * 2.4);
    ctx.save();
    ctx.strokeStyle = palette.border;
    ctx.globalAlpha = fadeAlpha * (0.18 + 0.24 * pulse);
    ctx.lineWidth = s(6 + 4 * pulse);
    ctx.beginPath();
    ctx.roundRect(s(2), s(2), cardW - s(4), cardH - s(4), s(36));
    ctx.stroke();
    ctx.restore();
  }

  const makeCardGradient = (x0: number, y0: number, w0: number, h0: number) => {
    const g = ctx.createLinearGradient(x0, y0, x0 + w0, y0 + h0);
    g.addColorStop(0, palette.bgStart);
    g.addColorStop(1, palette.bgEnd);
    return g;
  };

  let clipRect: { x: number; y: number; w: number; h: number; r: number } = {
    x: s(8),
    y: s(6),
    w: cardW - s(16),
    h: cardH - s(12),
    r: s(30),
  };

  if (gaya === 'center_spotlight') {
    const cardY = s(showReason ? 42 : 12);
    const ch = cardH - cardY - s(14);
    const btnW = s(700);
    const btnH = s(98);
    const btnX = Math.round((cardW - btnW) / 2);
    const btnY = cardY + ch - btnH - s(28);
    clipRect = { x: s(10), y: cardY, w: cardW - s(20), h: ch, r: s(36) };

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.roundRect(s(10), cardY + s(8), cardW - s(20), ch, s(36));
    ctx.fill();

    // Card
    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.bgOpacity;
    ctx.fillStyle = makeCardGradient(s(10), cardY, cardW - s(20), ch);
    ctx.beginPath();
    ctx.roundRect(s(10), cardY, cardW - s(20), ch, s(36));
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.borderOpacity;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = s(3);
    ctx.beginPath();
    ctx.roundRect(s(10), cardY, cardW - s(20), ch, s(36));
    ctx.stroke();
    ctx.restore();

    if (showReason) {
      const rw = s(560);
      const rx = (cardW - rw) / 2;
      ctx.fillStyle = palette.badgeBg;
      ctx.beginPath();
      ctx.roundRect(rx, s(12), rw, s(54), s(27));
      ctx.fill();
      ctx.fillStyle = palette.badgeText;
      ctx.font = `700 ${s(24)}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(reasonText, cardW / 2, s(39));
    }

    ctx.fillStyle = palette.text;
    ctx.font = `800 ${s(32)}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mainText, cardW / 2, cardY + s(showReason ? 68 : 54), cardW - s(70));

    ctx.fillStyle = palette.badgeBg;
    ctx.beginPath();
    ctx.roundRect(btnX, btnY, btnW, btnH, btnH / 2);
    ctx.fill();

    drawCtaVectorIcon(
      ctx,
      iconKind,
      btnX + s(56),
      btnY + btnH / 2,
      s(62),
      s(31),
      palette.iconBg,
      palette.iconStroke
    );
    ctx.fillStyle = palette.badgeText;
    ctx.font = `800 ${s(30)}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAP UNTUK DETAIL', cardW / 2 + (hasIcon ? s(14) : 0), btnY + btnH / 2);
    drawChevronArrow(ctx, btnX + btnW - s(46) + arrowSlideX, btnY + btnH / 2, s(32), palette.badgeText);
  } else if (gaya === 'glass_banner') {
    const bH = cardH - s(16);
    const bCy = cardH / 2 - s(2);
    const textX = hasIcon ? s(144) : s(48);
    clipRect = { x: s(6), y: s(4), w: cardW - s(12), h: bH, r: s(28) };

    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.roundRect(s(6), s(10), cardW - s(12), bH, s(28));
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * Math.min(0.95, palette.bgOpacity);
    ctx.fillStyle = makeCardGradient(s(6), s(4), cardW - s(12), bH);
    ctx.beginPath();
    ctx.roundRect(s(6), s(4), cardW - s(12), bH, s(28));
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.borderOpacity;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = s(2.5);
    ctx.beginPath();
    ctx.roundRect(s(6), s(4), cardW - s(12), bH, s(28));
    ctx.stroke();
    ctx.restore();

    drawCtaVectorIcon(ctx, iconKind, s(76), bCy, s(80), s(20), palette.iconBg, palette.iconStroke);

    ctx.fillStyle = palette.text;
    ctx.font = `800 ${s(33)}px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(mainText, textX, showReason ? bCy - s(18) : bCy, cardW - textX - s(80));

    if (showReason) {
      ctx.fillStyle = palette.subText;
      ctx.font = `700 ${s(23)}px ${fontFamily}`;
      ctx.fillText(reasonText, textX, bCy + s(24), cardW - textX - s(80));
    }

    drawChevronArrow(ctx, cardW - s(48) + arrowSlideX, bCy, s(36), palette.text);
  } else if (gaya === 'promo_ribbon') {
    const pillY = s(36);
    const pillH = cardH - pillY - s(10);
    const pillCy = pillY + pillH / 2;
    const badgeLabel = reasonText || 'PENAWARAN TERBATAS';
    const badgeW = Math.min(s(620), Math.max(s(320), s(badgeLabel.length * 16 + 68)));
    const badgeX = (cardW - badgeW) / 2;
    clipRect = { x: s(8), y: pillY, w: cardW - s(16), h: pillH, r: s(30) };

    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.roundRect(s(8), pillY + s(7), cardW - s(16), pillH, s(30));
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.bgOpacity;
    ctx.fillStyle = makeCardGradient(s(8), pillY, cardW - s(16), pillH);
    ctx.beginPath();
    ctx.roundRect(s(8), pillY, cardW - s(16), pillH, s(30));
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.borderOpacity;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = s(3);
    ctx.beginPath();
    ctx.roundRect(s(8), pillY, cardW - s(16), pillH, s(30));
    ctx.stroke();
    ctx.restore();

    // Ribbon badge on top edge
    ctx.fillStyle = palette.badgeBg;
    ctx.beginPath();
    ctx.roundRect(badgeX, s(6), badgeW, s(46), s(23));
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = s(2);
    ctx.stroke();

    ctx.fillStyle = palette.badgeText;
    ctx.font = `800 ${s(22)}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeLabel, cardW / 2, s(29), badgeW - s(24));

    drawCtaVectorIcon(ctx, iconKind, s(82), pillCy + s(4), s(68), s(18), palette.iconBg, palette.iconStroke);
    ctx.fillStyle = palette.text;
    ctx.font = `800 ${s(34)}px ${fontFamily}`;
    ctx.fillText(mainText, cardW / 2 + (hasIcon ? s(14) : 0), pillCy + s(5), cardW - s(220));
    drawChevronArrow(ctx, cardW - s(54) + arrowSlideX, pillCy + s(4), s(34), palette.text);
  } else if (gaya === 'dual_card') {
    const btnY = showReason ? s(68) : s(6);
    const btnH = s(104);
    const btnCy = btnY + btnH / 2;
    clipRect = { x: s(8), y: btnY, w: cardW - s(16), h: btnH, r: btnH / 2 };

    if (showReason) {
      const reasonW = Math.min(s(760), Math.max(s(380), s(reasonText.length * 16 + 74)));
      const reasonX = (cardW - reasonW) / 2;
      ctx.fillStyle = palette.reasonBg;
      ctx.beginPath();
      ctx.roundRect(reasonX, s(4), reasonW, s(50), s(25));
      ctx.fill();
      ctx.fillStyle = palette.reasonText;
      ctx.font = `700 ${s(23)}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(reasonText, cardW / 2, s(29), reasonW - s(28));
    }

    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.roundRect(s(8), btnY + s(7), cardW - s(16), btnH, btnH / 2);
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.bgOpacity;
    ctx.fillStyle = makeCardGradient(s(8), btnY, cardW - s(16), btnH);
    ctx.beginPath();
    ctx.roundRect(s(8), btnY, cardW - s(16), btnH, btnH / 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.borderOpacity;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = s(3);
    ctx.beginPath();
    ctx.roundRect(s(8), btnY, cardW - s(16), btnH, btnH / 2);
    ctx.stroke();
    ctx.restore();

    drawCtaVectorIcon(ctx, iconKind, s(74), btnCy, s(66), s(33), palette.iconBg, palette.iconStroke);
    ctx.fillStyle = palette.text;
    ctx.font = `800 ${s(33)}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mainText, cardW / 2 + (hasIcon ? s(12) : 0), btnCy + s(1), cardW - s(210));
    drawChevronArrow(ctx, cardW - s(54) + arrowSlideX, btnCy, s(34), palette.text);
  } else if (gaya === 'pill_minimal') {
    const pH = cardH - s(14);
    const pCy = cardH / 2 - s(2);
    clipRect = { x: s(6), y: s(3), w: cardW - s(12), h: pH, r: pH / 2 };

    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.roundRect(s(6), s(8), cardW - s(12), pH, pH / 2);
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.bgOpacity;
    ctx.fillStyle = makeCardGradient(s(6), s(3), cardW - s(12), pH);
    ctx.beginPath();
    ctx.roundRect(s(6), s(3), cardW - s(12), pH, pH / 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.borderOpacity;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = s(2.5);
    ctx.beginPath();
    ctx.roundRect(s(6), s(3), cardW - s(12), pH, pH / 2);
    ctx.stroke();
    ctx.restore();

    drawCtaVectorIcon(ctx, iconKind, s(56), pCy, s(56), s(28), palette.iconBg, palette.iconStroke);
    ctx.fillStyle = palette.text;
    ctx.font = `800 ${s(29)}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mainText, cardW / 2 + (hasIcon ? s(18) : 0), pCy + s(1), cardW - s(130));
  } else {
    // floating_pill & cursor_tap
    const pillY = showReason ? s(44) : s(6);
    const pillH = s(104);
    const pillCy = pillY + pillH / 2;
    clipRect = { x: s(8), y: pillY, w: cardW - s(16), h: pillH, r: pillH / 2 };

    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.roundRect(s(8), pillY + s(7), cardW - s(16), pillH, pillH / 2);
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.bgOpacity;
    ctx.fillStyle = makeCardGradient(s(8), pillY, cardW - s(16), pillH);
    ctx.beginPath();
    ctx.roundRect(s(8), pillY, cardW - s(16), pillH, pillH / 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = fadeAlpha * palette.borderOpacity;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = s(3);
    ctx.beginPath();
    ctx.roundRect(s(8), pillY, cardW - s(16), pillH, pillH / 2);
    ctx.stroke();
    ctx.restore();

    if (showReason) {
      const reasonW = Math.min(s(660), Math.max(s(320), s(reasonText.length * 15 + 64)));
      const reasonX = (cardW - reasonW) / 2;
      ctx.fillStyle = palette.badgeBg;
      ctx.beginPath();
      ctx.roundRect(reasonX, s(6), reasonW, s(46), s(23));
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = s(2);
      ctx.stroke();
      ctx.fillStyle = palette.badgeText;
      ctx.font = `800 ${s(22)}px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(reasonText, cardW / 2, s(29), reasonW - s(24));
    }

    drawCtaVectorIcon(ctx, iconKind, s(74), pillCy, s(66), s(33), palette.iconBg, palette.iconStroke);
    ctx.fillStyle = palette.text;
    ctx.font = `800 ${s(32)}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mainText, cardW / 2 + (hasIcon ? s(10) : 0), pillCy + s(1), cardW - s(210));
    drawChevronArrow(ctx, cardW - s(54) + arrowSlideX, pillCy, s(34), palette.text);
  }

  // Smooth diagonal sheen sweep for shimmer_pop (gentle, zero strobing)
  if (animasi === 'shimmer_pop') {
    const cycle = (elapsed % 1.8) / 1.8;
    if (cycle < 0.45) {
      const p = cycle / 0.45;
      const shimW = s(180);
      const shimX = clipRect.x - shimW + p * (clipRect.w + shimW * 2);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(clipRect.x, clipRect.y, clipRect.w, clipRect.h, clipRect.r);
      ctx.clip();
      const sg = ctx.createLinearGradient(shimX, clipRect.y, shimX + shimW, clipRect.y + clipRect.h);
      sg.addColorStop(0, 'rgba(255,255,255,0)');
      sg.addColorStop(0.5, 'rgba(255,255,255,0.28)');
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(shimX, clipRect.y, shimW, clipRect.h);
      ctx.restore();
    }
  }

  // Pointer cursor overlay for cursor_tap / tap_pulse
  if (gaya === 'cursor_tap' || animasi === 'tap_pulse') {
    const bob = Math.sin(elapsed * Math.PI * 2.6) * s(6);
    drawPointerCursor(ctx, cardW - s(92), cardH - s(46) + bob, s(78));
  }

  ctx.restore();
}

const PROOF_SUB_WORDS = new Set([
  'BAHAN', 'JAHIT', 'JAHITAN', 'ADEM', 'TEBAL', 'AWET', 'KUAT', 'NYAMAN',
  'ORIGINAL', 'GARANSI', 'PROMO', 'DISKON', 'GRATIS', 'HEMAT', 'ANTI',
  'BUKTI', 'TERBUKTI', 'MELAR', 'HALUS', 'PREMIUM', 'SUPER', 'MURAH', 'RAPI',
  'CEK', 'KLIK', 'TAP', 'PENCET', 'PILIH', 'CHECKOUT', 'FOLLOW', 'IKUTI',
  'SIMPAN', 'KERANJANG', 'KRANJANG', 'STOK', 'TERBATAS', 'ONGKIR', 'BURUAN',
  'SEKARANG', 'MUMPUNG', 'SELAGI',
]);

export function buildProofKeywordSet(rencana: Rencana): Set<string> {
  const out = new Set<string>();
  const addTokens = (raw: string | null | undefined) => {
    if (!raw) return;
    for (const part of String(raw).split(/[\s,_/|+.-]+/)) {
      const clean = part.toUpperCase().replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '');
      if (clean.length >= 3) out.add(clean);
    }
  };
  addTokens(rencana.produk?.nama_produk);
  (rencana.produk?.daftar_bukti || []).forEach((b) => addTokens(b));
  addTokens(rencana.overlay?.promo_badge_text);
  (rencana.overlay?.proof_callouts || []).forEach((pc) => addTokens(pc.teks));
  return out;
}

export function drawSubtitleLineWithProofHighlight(params: {
  ctx: CanvasRenderingContext2D;
  line: string;
  centerX: number;
  y: number;
  highlightEnabled: boolean;
  proofKeywords: Set<string>;
}): void {
  const { ctx, line, centerX, y, highlightEnabled, proofKeywords } = params;
  const tokens = line.split(/\s+/).filter(Boolean);
  if (!highlightEnabled || tokens.length === 0) {
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(line, centerX, y);
    return;
  }

  const spaceW = ctx.measureText(' ').width;
  const widths = tokens.map((tok) => ctx.measureText(tok).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, tokens.length - 1);
  let cursorX = centerX - totalW / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  tokens.forEach((tok, idx) => {
    const clean = tok.toUpperCase().replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, '');
    const isHighlight =
      Boolean(clean) &&
      (/\d/.test(clean) || PROOF_SUB_WORDS.has(clean) || proofKeywords.has(clean));
    ctx.fillStyle = isHighlight ? '#FDE047' : '#FFFFFF';
    ctx.fillText(tok, cursorX, y);
    cursorX += widths[idx] + spaceW;
  });
}

export function drawProofCalloutBadge(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  t: number;
  rencana: Rencana;
  fontFamily: string;
}): void {
  const { ctx, width, t, rencana, fontFamily } = params;
  const ov = rencana.overlay;
  const pg = rencana.pengaturan;
  const enabled = Boolean(ov?.proof_callout_aktif || pg?.proof_callout_aktif);
  const list = ov?.proof_callouts || [];
  if (!enabled || !list.length) return;

  const active = list.find((pc) => t >= Number(pc.mulai) && t <= Number(pc.akhir));
  if (!active || !active.teks) return;

  const s = width / 1080;
  const elapsed = Math.max(0, t - Number(active.mulai));
  const fade = Math.min(1, elapsed / 0.1);
  const scalePop = elapsed < 0.1 ? 0.94 + 0.06 * (elapsed / 0.1) : 1;

  const label = active.teks.trim().slice(0, 44);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.font = `800 ${Math.round(25 * s)}px ${fontFamily}`;
  const bw = Math.min(width * 0.78, ctx.measureText(label).width + 64 * s);
  const bh = 50 * s;
  const bx = (width - bw) / 2;
  const by = 152 * s;

  ctx.translate(width / 2, by + bh / 2);
  ctx.scale(scalePop, scalePop);
  ctx.translate(-bw / 2, -bh / 2);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.beginPath();
  ctx.roundRect(0, 0, bw, bh, bh / 2);
  ctx.fill();
  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = Math.max(1.5, 2.5 * s);
  ctx.stroke();

  // Emerald dot indicator
  ctx.fillStyle = '#34D399';
  ctx.beginPath();
  ctx.arc(24 * s, bh / 2, 6 * s, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ECFDF5';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 40 * s, bh / 2 + 1 * s, bw - 56 * s);
  ctx.restore();
}
