/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAccordionScrollTop } from './accordionScroll.ts';
import {
  getStepPageHeaderCopy,
  shouldShowStepHeaderMeta,
} from './globalDesignTokens.ts';

test('calculateAccordionScrollTop positions accordion header directly beneath sticky global header', () => {
  const top = calculateAccordionScrollTop({
    elementTop: 520,
    scrollY: 140,
    headerHeight: 56,
    gap: 10,
  });
  // 520 + 140 - 56 - 10 = 594
  assert.equal(top, 594);
});

test('calculateAccordionScrollTop clamps negative scroll target to 0', () => {
  const top = calculateAccordionScrollTop({
    elementTop: 30,
    scrollY: 0,
    headerHeight: 60,
    gap: 12,
  });
  assert.equal(top, 0);
});

test('getStepPageHeaderCopy returns standardized headings and shouldShowStepHeaderMeta hides meta for creator and affiliate', () => {
  assert.equal(shouldShowStepHeaderMeta('creator'), false);
  assert.equal(shouldShowStepHeaderMeta('affiliate'), false);

  const creatorScan = getStepPageHeaderCopy('creator', 1);
  assert.equal(creatorScan.title, 'Scan Input');
  assert.equal(creatorScan.compactStepIndicator, '(01/05)');

  const creatorBrief = getStepPageHeaderCopy('creator', 2);
  assert.equal(creatorBrief.title, 'Racik Brief');
  assert.equal(creatorBrief.compactStepIndicator, '(02/05)');

  const creatorScript = getStepPageHeaderCopy('creator', 3);
  assert.equal(creatorScript.title, 'Atur Skrip');
  assert.equal(creatorScript.compactStepIndicator, '(03/05)');

  const creatorResult = getStepPageHeaderCopy('creator', 4);
  assert.equal(creatorResult.title, 'Hasil Skrip');
  assert.equal(creatorResult.compactStepIndicator, '(04/05)');

  const affBrief = getStepPageHeaderCopy('affiliate', 2);
  assert.equal(affBrief.stepIndicator, '02 / 05');
  assert.equal(affBrief.compactStepIndicator, '(02/05)');
  assert.equal(affBrief.title, 'Racik Brief');

  const affEditVideo = getStepPageHeaderCopy('affiliate', 5);
  assert.equal(affEditVideo.stepIndicator, '05 / 05');
  assert.equal(affEditVideo.compactStepIndicator, '(05/05)');
  assert.equal(affEditVideo.title, 'Edit Video');
});
