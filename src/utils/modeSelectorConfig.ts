/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AppMode } from '../types/creator';

export interface CreativeModeCardConfig {
  id: AppMode;
  badgeLabel: string;
  description: string;
  ctaLabel: string;
  testId: string;
  cardTestId: string;
  accent: 'blue' | 'purple';
}

export const CREATIVE_MODE_HEADER = {
  brandName: 'KataKlip',
  titleLine1: 'Hari ini mau',
  titleLine2Words: {
    first: 'bikin',
    second: 'konten',
    third: 'apa?',
  },
  fullTitle: 'Hari ini mau bikin konten apa?',
} as const;

export const CREATIVE_MODE_CARDS: readonly [CreativeModeCardConfig, CreativeModeCardConfig] = [
  {
    id: 'affiliate',
    badgeLabel: 'Mode Affiliator',
    description: 'Skrip jualan dari tautan produk.',
    ctaLabel: 'Masuk Studio Affiliator',
    testId: 'mode-select-affiliate',
    cardTestId: 'mode-card-affiliate',
    accent: 'blue',
  },
  {
    id: 'creator',
    badgeLabel: 'Content Creator',
    description: 'Naskah video dari ide & referensi.',
    ctaLabel: 'Masuk Studio Kreator',
    testId: 'mode-select-creator',
    cardTestId: 'mode-card-creator',
    accent: 'purple',
  },
] as const;
