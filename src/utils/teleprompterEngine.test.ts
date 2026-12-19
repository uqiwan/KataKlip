/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_TELEPROMPTER_PROFILES,
  buildScriptProgressKey,
  clampScrollDeltaMs,
  computeEffectiveSpeedPxPerSec,
  computePinchFontSize,
  computeRampUpMultiplier,
  computeScrollProgressRatio,
  findActiveFocusKeyByScrollTop,
  getCrispBodyTextShadow,
  getEffectiveSurfaceTheme,
  getReadingWidthMaxStyle,
  interpolateSpeedPxPerSec,
  loadPrompterSessionProgress,
  normalizePrompterReadingWidth,
  normalizePrompterSpeed,
  resolveScrollTopFromRatio,
  savePrompterSessionProgress,
  stepVirtualScroll,
} from './teleprompterEngine';
import { TELEPROMPTER_THEMES } from './teleprompterThemes';

test('speed normalization supports 0.5x fine increments and smooth interpolation', () => {
  assert.equal(normalizePrompterSpeed(0.2), 1);
  assert.equal(normalizePrompterSpeed(12), 10);
  assert.equal(normalizePrompterSpeed(3.49), 3.5);
  assert.equal(normalizePrompterSpeed(3.26), 3.5);
  assert.equal(normalizePrompterSpeed(3.24), 3);

  assert.equal(interpolateSpeedPxPerSec(1), 2.5);
  assert.equal(interpolateSpeedPxPerSec(2), 4.5);
  assert.equal(interpolateSpeedPxPerSec(1.5), 3.5);

  const calibratedSmall = computeEffectiveSpeedPxPerSec(3, 14, true);
  const calibratedLarge = computeEffectiveSpeedPxPerSec(3, 40, true);
  assert.ok(calibratedLarge > calibratedSmall);
  assert.equal(computeEffectiveSpeedPxPerSec(3, 40, false), 7.5);
});

test('deltaTime clamping, ramp-up easing, and sub-pixel virtual scroll prevent jumps and jitter', () => {
  assert.equal(clampScrollDeltaMs(-10), 0);
  assert.equal(clampScrollDeltaMs(16.6), 16.6);
  assert.equal(clampScrollDeltaMs(5000), 50);

  assert.equal(computeRampUpMultiplier(0), 0);
  const midRamp = computeRampUpMultiplier(150);
  assert.ok(midRamp > 0.7 && midRamp < 1);
  assert.equal(computeRampUpMultiplier(300), 1);
  assert.equal(computeRampUpMultiplier(600), 1);

  // Slow speed sub-pixel step accumulates fractional visual offset accurately
  const step1 = stepVirtualScroll(0, 0.04, 1000);
  assert.equal(step1.scrollTopInt, 0);
  assert.ok(Math.abs(step1.subPixelOffset - 0.04) < 1e-6);
  assert.equal(step1.reachedEnd, false);

  const step2 = stepVirtualScroll(999, 2.5, 1000);
  assert.equal(step2.nextVirtualTop, 1000);
  assert.equal(step2.scrollTopInt, 1000);
  assert.equal(step2.reachedEnd, true);
});

test('layout-axis binary-search focus tracking finds correct line cleanly for small and large scripts', () => {
  const largeItems = Array.from({ length: 120 }, (_, i) => ({
    key: `line-${i}`,
    top: i * 100,
    bottom: i * 100 + 80,
  }));

  // container height 400, focus 15% => target offset = scrollTop + 60
  const keyAtTop = findActiveFocusKeyByScrollTop(largeItems, 0, 400, 15);
  assert.equal(keyAtTop, 'line-0');

  const keyAtMid = findActiveFocusKeyByScrollTop(largeItems, 5000, 400, 15);
  // targetY = 5060 -> inside line-50 [5000..5080]
  assert.equal(keyAtMid, 'line-50');
});

test('reading width, crisp text shadow, OLED surface theme, and pinch font size behave as expected', () => {
  assert.equal(normalizePrompterReadingWidth('narrow'), 'narrow');
  assert.equal(normalizePrompterReadingWidth('invalid'), 'medium');
  assert.equal(getReadingWidthMaxStyle('narrow'), '28ch');
  assert.equal(getReadingWidthMaxStyle('medium'), '38ch');
  assert.equal(getReadingWidthMaxStyle('wide'), '52ch');

  assert.equal(getCrispBodyTextShadow(true, true, '0 0 14px rgba(255,255,255,0.45)'), 'none');
  assert.ok(!getCrispBodyTextShadow(false, false, '0 0 14px rgba(255,255,255,0.45)').includes('255,255,255'));
  assert.ok(getCrispBodyTextShadow(false, true, '0 0 14px rgba(255,255,255,0.45)').includes('255,255,255'));

  const oledDark = getEffectiveSurfaceTheme(TELEPROMPTER_THEMES.dark_pro, true);
  assert.equal(oledDark.backgroundColor, '#000000');
  assert.equal(oledDark.bgRgb, '0, 0, 0');

  const oledIgnoredOnLight = getEffectiveSurfaceTheme(TELEPROMPTER_THEMES.light_clean, true);
  assert.equal(oledIgnoredOnLight.backgroundColor, '#FFFFFF');

  assert.equal(computePinchFontSize(20, 100, 150), 30);
  assert.equal(computePinchFontSize(20, 100, 10), 7);
  assert.equal(computePinchFontSize(50, 100, 200), 64);
});

test('progress ratio sync and built-in profiles preserve reading position and sensible presets', () => {
  const ratio = computeScrollProgressRatio(250, 1000);
  assert.equal(ratio, 0.25);
  assert.equal(resolveScrollTopFromRatio(ratio, 2000), 500);

  const key = buildScriptProgressKey([{ id: '1', title: 'Hook Produk' }]);
  savePrompterSessionProgress(key, 0.42, 0);
  const loaded = loadPrompterSessionProgress(key);
  assert.deepEqual(loaded, { ratio: 0.42, conceptIndex: 0 });

  assert.equal(BUILTIN_TELEPROMPTER_PROFILES.length, 3);
  assert.equal(BUILTIN_TELEPROMPTER_PROFILES[2].settings.isMirrored, true);
  assert.equal(BUILTIN_TELEPROMPTER_PROFILES[2].settings.oledBlack, true);
});
