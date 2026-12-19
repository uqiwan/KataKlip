/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GLOBAL_LAYOUT_IDS } from './globalDesignTokens';

export interface AccordionScrollCalcParams {
  elementTop: number;
  scrollY: number;
  headerHeight: number;
  gap?: number;
}

/**
 * Computes exact vertical scroll offset so an opened accordion card header
 * lands cleanly right beneath the sticky global header without being covered.
 */
export function calculateAccordionScrollTop({
  elementTop,
  scrollY,
  headerHeight,
  gap = 10,
}: AccordionScrollCalcParams): number {
  const safeHeaderHeight = Math.max(0, headerHeight);
  const safeGap = Math.max(0, gap);
  return Math.max(0, Math.round(elementTop + scrollY - safeHeaderHeight - safeGap));
}

export function getGlobalHeaderHeight(fallbackHeight = 56): number {
  if (typeof document === 'undefined') return fallbackHeight;
  const headerEl = document.getElementById(GLOBAL_LAYOUT_IDS.header);
  const topbarEl = document.getElementById(GLOBAL_LAYOUT_IDS.workflowNavTopbar);
  const headerHeight = headerEl ? headerEl.getBoundingClientRect().height : 0;
  const topbarHeight = topbarEl ? topbarEl.getBoundingClientRect().height : 0;
  const totalHeight = headerHeight + topbarHeight;
  return totalHeight > 0 ? totalHeight : fallbackHeight;
}

export function scrollElementBelowGlobalHeader(
  element: HTMLElement | null,
  gap = 10
): void {
  if (!element || typeof window === 'undefined') return;
  const headerHeight = getGlobalHeaderHeight();
  const rect = element.getBoundingClientRect();
  const targetTop = calculateAccordionScrollTop({
    elementTop: rect.top,
    scrollY: window.scrollY || window.pageYOffset || 0,
    headerHeight,
    gap,
  });
  try {
    window.scrollTo({
      top: targetTop,
      behavior: 'smooth',
    });
  } catch {
    window.scrollTo(0, targetTop);
  }
}
