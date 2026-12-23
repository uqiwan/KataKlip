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

test('COLORFUL_CHOICE_THEMES uses the intentional unified neutral/violet design', () => {
  assert.ok(COLORFUL_CHOICE_THEMES.length >= 6);
  const seenIds = new Set<string>();
  const [first] = COLORFUL_CHOICE_THEMES;
  for (const theme of COLORFUL_CHOICE_THEMES) {
    assert.ok(!seenIds.has(theme.id));
    seenIds.add(theme.id);
    // Desain sekarang sengaja seragam dan tenang: netral saat tidak aktif,
    // aksen violet saat aktif/hover, tanpa border warna-warni per tema.
    assert.equal(theme.border, first.border);
    assert.equal(theme.text, first.text);
    assert.equal(theme.activeText, first.activeText);
    assert.ok(theme.border.includes('border-slate-200'));
    assert.ok(theme.border.includes('hover:border-violet-'));
    assert.ok(theme.activeText.includes('text-violet-'));
    assert.ok(theme.checkBg.includes('bg-violet-'));
  }
  assert.ok(UNIFIED_BLUE_BG_INACTIVE.includes('bg-white'));
  assert.ok(UNIFIED_BLUE_BG_ACTIVE.includes('bg-violet-'));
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
