/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLORFUL_CHOICE_THEMES,
  ELEGANT_BUTTON_BORDERS,
  UNIFIED_BLUE_BG_ACTIVE,
  UNIFIED_BLUE_BG_INACTIVE,
  getColorfulChoiceTheme,
  getElegantButtonBorder,
  getThemeByKey,
} from '../components/creator/creatorUiTokens.ts';

test('COLORFUL_CHOICE_THEMES pairs distinct colorful borders with matching colored text on unified blue bg', () => {
  assert.ok(COLORFUL_CHOICE_THEMES.length >= 6);
  const seenIds = new Set<string>();
  for (const theme of COLORFUL_CHOICE_THEMES) {
    assert.ok(!seenIds.has(theme.id));
    seenIds.add(theme.id);
    assert.ok(theme.border.includes(`border-${theme.id}-`), `border should use ${theme.id}`);
    assert.ok(theme.text.includes(`text-${theme.id}-`), `text should use ${theme.id}`);
    assert.ok(theme.activeText.includes(`text-${theme.id}-`), `activeText should use ${theme.id}`);
  }
  assert.ok(UNIFIED_BLUE_BG_INACTIVE.includes('bg-blue-500/'));
  assert.ok(UNIFIED_BLUE_BG_ACTIVE.includes('bg-blue-500/'));
});

test('getColorfulChoiceTheme wraps cleanly for negative, zero, and large indices', () => {
  const first = getColorfulChoiceTheme(0);
  const wrapped = getColorfulChoiceTheme(COLORFUL_CHOICE_THEMES.length);
  assert.equal(wrapped.id, first.id);

  const neg = getColorfulChoiceTheme(-1);
  assert.equal(neg.id, COLORFUL_CHOICE_THEMES[1].id);
});

test('getThemeByKey returns exact matching theme', () => {
  assert.equal(getThemeByKey('violet').id, 'violet');
  assert.equal(getThemeByKey('amber').id, 'amber');
  assert.equal(getThemeByKey('emerald').id, 'emerald');
});

test('ELEGANT_BUTTON_BORDERS provides distinct semi-transparent borders and wraps cleanly', () => {
  assert.ok(ELEGANT_BUTTON_BORDERS.length >= 6);
  const ids = new Set(ELEGANT_BUTTON_BORDERS.map((t) => t.id));
  assert.equal(ids.size, ELEGANT_BUTTON_BORDERS.length);
  for (const token of ELEGANT_BUTTON_BORDERS) {
    assert.ok(token.inactiveBorder.includes('/'), `${token.id} inactiveBorder must be semi-transparent`);
    assert.ok(token.activeSurface.includes('/'), `${token.id} activeSurface must be semi-transparent`);
  }
  assert.equal(getElegantButtonBorder(0).id, getElegantButtonBorder(ELEGANT_BUTTON_BORDERS.length).id);
  assert.equal(getElegantButtonBorder(-1).id, ELEGANT_BUTTON_BORDERS[1].id);
});
