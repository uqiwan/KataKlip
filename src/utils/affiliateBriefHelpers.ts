/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ProductBrief } from '../types';

export type BriefEditorTab = 'identity' | 'selling' | 'promo';

export const QUICK_CATEGORY_SUGGESTIONS: readonly string[] = [
  'Skincare & Kecantikan',
  'Fashion',
  'Elektronik & Gadget',
  'Rumah Tangga',
  'Makanan & Minuman',
] as const;

export const QUICK_AUDIENCE_SUGGESTIONS: readonly string[] = [
  'Mahasiswa & Anak Kost',
  'Pekerja Kantoran & WFH',
  'Ibu Rumah Tangga',
  'Pemburu Promo & Diskon',
] as const;

export const QUICK_RESTRICTION_SUGGESTIONS: readonly string[] = [
  'Hindari klaim hasil instan atau permanen',
  'Jangan sebut atau bandingkan merek lain secara langsung',
  'Jangan janjikan garansi atau stok palsu di luar data resmi',
  'Hindari klaim medis menyembuhkan penyakit',
] as const;

export function addUniqueBriefPoint(list: string[], rawValue: string): string[] {
  const cleaned = rawValue.trim();
  if (!cleaned) return list;
  const exists = list.some((item) => item.trim().toLowerCase() === cleaned.toLowerCase());
  if (exists) return list;
  return [...list, cleaned];
}

export function updateBriefPointAt(list: string[], index: number, nextValue: string): string[] {
  if (index < 0 || index >= list.length) return list;
  return list.map((item, idx) => (idx === index ? nextValue : item));
}

export function removeBriefPointAt(list: string[], index: number): string[] {
  if (index < 0 || index >= list.length) return list;
  return list.filter((_, idx) => idx !== index);
}

export function sanitizeBriefPoints(list: string[]): string[] {
  return list.map((item) => item.trim()).filter(Boolean);
}

export interface BriefSummaryMetrics {
  hasName: boolean;
  hasCategory: boolean;
  hasDescription: boolean;
  featureCount: number;
  benefitCount: number;
  painPointCount: number;
  hasAudience: boolean;
  hasPricing: boolean;
  restrictionCount: number;
  readinessText: string;
}

export function getBriefSummaryMetrics(brief: ProductBrief): BriefSummaryMetrics {
  const hasName = Boolean(brief.name?.trim());
  const hasCategory = Boolean(brief.category?.trim());
  const hasDescription = Boolean(brief.description?.trim());
  const featureCount = sanitizeBriefPoints(brief.features || []).length;
  const benefitCount = sanitizeBriefPoints(brief.benefits || []).length;
  const painPointCount = sanitizeBriefPoints(brief.painPoints || []).length;
  const hasAudience = Boolean(brief.audience?.trim());
  const hasPricing = Boolean(
    brief.currentPrice?.trim() ||
      brief.referencePrice?.trim() ||
      brief.promoDetails?.trim() ||
      brief.stockOrDeadline?.trim()
  );
  const restrictionCount = sanitizeBriefPoints(brief.restrictions || []).length;

  if (!hasName) {
    return {
      hasName,
      hasCategory,
      hasDescription,
      featureCount,
      benefitCount,
      painPointCount,
      hasAudience,
      hasPricing,
      restrictionCount,
      readinessText: 'Isi Nama Produk terlebih dahulu untuk melanjutkan.',
    };
  }

  const parts: string[] = [];
  if (featureCount > 0) parts.push(`${featureCount} fitur`);
  if (benefitCount > 0) parts.push(`${benefitCount} manfaat`);
  if (hasPricing) parts.push('promo terisi');
  if (restrictionCount > 0) parts.push(`${restrictionCount} pantangan`);

  const readinessText =
    parts.length > 0
      ? `Brief siap: ${parts.join(' · ')}`
      : 'Brief siap dilanjutkan ke pengaturan skrip.';

  return {
    hasName,
    hasCategory,
    hasDescription,
    featureCount,
    benefitCount,
    painPointCount,
    hasAudience,
    hasPricing,
    restrictionCount,
    readinessText,
  };
}
