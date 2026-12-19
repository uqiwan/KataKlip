/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { TELEPROMPTER_THEMES, normalizePrompterThemeId } from './teleprompterThemes';
import {
  SUBTITLE_PRESETS,
  normalizeSubtitlePresetId,
  getScaledPresetFontSize,
  findActiveFocusKey,
  computeFloatingDockMetrics,
} from './teleprompterPresets';

test('teleprompter themes define cohesive Indigo + Neutral tokens for both Dark Mode and Light Mode', () => {
  const dark = TELEPROMPTER_THEMES.dark_pro;
  const light = TELEPROMPTER_THEMES.light_clean;

  assert.equal(normalizePrompterThemeId('dark_pro'), 'dark_pro');
  assert.equal(normalizePrompterThemeId('light_clean'), 'light_clean');
  assert.equal(normalizePrompterThemeId('unknown'), 'dark_pro');

  // Dark Mode tokens: dark surfaces + Indigo accent
  assert.equal(dark.backgroundColor, '#09090B');
  assert.equal(dark.cardBg, '#18181B');
  assert.equal(dark.accentColor, '#6366F1');
  assert.equal(dark.highlightColor, '#818CF8');

  // Light Mode tokens: crisp white + soft gray surfaces + Indigo accent
  assert.equal(light.backgroundColor, '#FFFFFF');
  assert.equal(light.cardBg, '#F4F4F5');
  assert.equal(light.accentColor, '#4F46E5');
  assert.equal(light.highlightColor, '#4F46E5');

  // Semi-transparent borders for sleek finish
  assert.ok(dark.dockBorder.startsWith('rgba('));
  assert.ok(dark.cardBorder.startsWith('rgba('));
  assert.ok(light.dockBorder.startsWith('rgba('));
  assert.ok(light.cardBorder.startsWith('rgba('));
});

test('teleprompter text presets expose exactly 4 distinct bolder glowing styles with legacy migration', () => {
  assert.equal(SUBTITLE_PRESETS.length, 4);
  assert.deepEqual(
    SUBTITLE_PRESETS.map((p) => p.id),
    ['classic_clean', 'studio_bold', 'focus_line', 'card_highlight']
  );

  // Legacy preset IDs upgrade gracefully
  assert.equal(normalizeSubtitlePresetId('editorial_serif'), 'classic_clean');
  assert.equal(normalizeSubtitlePresetId('neon_pop'), 'focus_line');
  assert.equal(normalizeSubtitlePresetId('invalid'), 'classic_clean');
  assert.equal(normalizeSubtitlePresetId('focus_line'), 'focus_line');
  assert.equal(normalizeSubtitlePresetId('card_highlight'), 'card_highlight');

  const classic = SUBTITLE_PRESETS[0];
  const studio = SUBTITLE_PRESETS[1];
  const focus = SUBTITLE_PRESETS[2];
  const cards = SUBTITLE_PRESETS[3];

  assert.equal(classic.name, '1. Klasik Bersih (Clean)');
  assert.equal(studio.name, '2. Studio Profesional (Studio)');
  assert.equal(focus.name, '3. Fokus Baris (Focus Line)');
  assert.equal(cards.name, '4. Kartu Naskah (Script Cards)');

  // Distinct structural properties
  assert.equal(classic.isCardStyle, undefined);
  assert.equal(classic.isFocusMode, undefined);
  assert.ok(studio.fontSizeScale > classic.fontSizeScale);
  assert.ok(Number(studio.fontWeight) > Number(classic.fontWeight));
  assert.equal(focus.isFocusMode, true);
  assert.equal(cards.isCardStyle, true);

  // Studio optical scale increases base font size
  assert.equal(getScaledPresetFontSize(20, classic), 20);
  assert.equal(getScaledPresetFontSize(20, studio), 23);

  // Thicker & luminous text across all presets
  for (const preset of SUBTITLE_PRESETS) {
    assert.ok(preset.highlightColor.startsWith('#'));
    assert.ok(preset.lightHighlightColor.startsWith('#'));
    assert.notEqual(preset.highlightColor, '#FACC15');
    assert.ok(Number(preset.fontWeight) >= 600);
    assert.equal(preset.textColor, '#FFFFFF');
    assert.equal(preset.lightTextColor, '#09090B');
    assert.ok(preset.textShadow.includes('rgba(255,255,255'));
  }
});

test('findActiveFocusKey tracks the active line aligned to targetY during scrolling', () => {
  assert.equal(findActiveFocusKey([], 120), null);

  const items = [
    { key: 'line-1', top: 80, bottom: 130 },
    { key: 'line-2', top: 145, bottom: 205 },
    { key: 'line-3', top: 220, bottom: 280 },
  ];

  // Target inside first line
  assert.equal(findActiveFocusKey(items, 110), 'line-1');
  // Target inside second line
  assert.equal(findActiveFocusKey(items, 170), 'line-2');
  // Target in gap closer to line-2 than line-3
  assert.equal(findActiveFocusKey(items, 210), 'line-2');
  // Target above all lines picks first item
  assert.equal(findActiveFocusKey(items, 20), 'line-1');
  // Target below all lines picks last item
  assert.equal(findActiveFocusKey(items, 400), 'line-3');
});

test('computeFloatingDockMetrics provides spacious 8-button (3+3+2) sizing and wider inter-group gaps without overflowing', () => {
  for (const width of [240, 320, 374, 432, 480]) {
    const m = computeFloatingDockMetrics(width, 0);
    const totalUsed =
      m.paddingLeft +
      m.paddingRight +
      5 * m.innerGap +
      2 * m.groupGap +
      7 * m.btnSize +
      m.heroPlayWidth +
      4;
    assert.ok(totalUsed <= width, `totalUsed ${totalUsed} exceeded width ${width}`);
    assert.ok(m.btnSize >= 20 && m.btnSize <= 40);
    assert.ok(m.innerGap >= 3 && m.innerGap <= 7);
    assert.ok(m.groupGap >= m.innerGap * 4);
    assert.ok(m.borderRadius === 8 || m.borderRadius === 10);
  }

  const desktopMetrics = computeFloatingDockMetrics(432, 0);
  assert.ok(desktopMetrics.btnSize >= 35);
  assert.ok(desktopMetrics.innerGap >= 6);
  assert.ok(desktopMetrics.groupGap >= 34);
  assert.ok(computeFloatingDockMetrics(480, 0).btnSize >= 39);
  assert.ok(computeFloatingDockMetrics(480, 0).groupGap >= 40);
});

