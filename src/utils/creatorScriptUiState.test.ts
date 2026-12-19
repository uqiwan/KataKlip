/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultCreatorScriptSettings } from './creatorHelpers.ts';
import {
  CREATOR_DIRECTIVE_CHIPS,
  QUICK_SCRIPT_PRESETS,
  SCRIPT_GLOSSARY,
  STRUCTURE_HINTS,
  appendCreatorDirective,
  applyAdaptiveDurationKey,
  applyQuickDurationKey,
  buildConfigSummaryChips,
  buildCreatorScriptOutlinePreview,
  computeModifiedFieldsMap,
  computeSectionProgress,
  evaluateCreatorScriptWarnings,
  formatCompactDuration,
  formatEstimateSummaryBar,
  getAdaptiveDurationChips,
  getOutputFormatPreviewText,
  isOtherPlatform,
  isShortFormPlatform,
  loadSavedScriptUiMode,
  mapSectionToStudioTab,
  resetCreatorScriptSection,
  resolveActiveQuickDurationKey,
  resolveAdaptiveDurationKey,
  saveScriptUiMode,
} from './creatorScriptUiState.ts';

test('quick duration chips map 3m, 5m, 8m, 10m, and other accurately', () => {
  assert.equal(resolveActiveQuickDurationKey(180, 60), '3m');
  assert.equal(resolveActiveQuickDurationKey('custom', 300), '5m');
  assert.equal(resolveActiveQuickDurationKey(480, 60), '8m');
  assert.equal(resolveActiveQuickDurationKey(600, 60), '10m');
  assert.equal(resolveActiveQuickDurationKey(60, 60), 'other');
  assert.equal(resolveActiveQuickDurationKey(900, 60), 'other');

  const d5 = applyQuickDurationKey('5m');
  assert.equal(d5.durationPreset, 'custom');
  assert.equal(d5.customDurationSeconds, 300);

  const d8 = applyQuickDurationKey('8m');
  assert.equal(d8.durationPreset, 480);
});

test('adaptive duration chips tailor presets to short-form vs long-form platforms', () => {
  assert.equal(isShortFormPlatform('TikTok'), true);
  assert.equal(isShortFormPlatform('Instagram Reels'), true);
  assert.equal(isShortFormPlatform('YouTube Shorts'), true);
  assert.equal(isShortFormPlatform('YouTube'), false);

  const tiktokChips = getAdaptiveDurationChips('TikTok');
  assert.deepEqual(
    tiktokChips.map((c) => c.key),
    ['30s', '60s', '90s', '3m', 'other']
  );

  const ytChips = getAdaptiveDurationChips('YouTube');
  assert.deepEqual(
    ytChips.map((c) => c.key),
    ['3m', '5m', '8m', '10m', 'other']
  );

  assert.equal(resolveAdaptiveDurationKey('TikTok', 60, 60), '60s');
  assert.equal(resolveAdaptiveDurationKey('TikTok', 'custom', 90), '90s');
  assert.equal(resolveAdaptiveDurationKey('YouTube', 480, 60), '8m');
  assert.equal(resolveAdaptiveDurationKey('YouTube', 60, 60), 'other');

  const d90 = applyAdaptiveDurationKey('90s');
  assert.equal(d90.durationPreset, 'custom');
  assert.equal(d90.customDurationSeconds, 90);
});

test('isOtherPlatform separates core 3 chips from Lainnya platforms', () => {
  assert.equal(isOtherPlatform('YouTube'), false);
  assert.equal(isOtherPlatform('TikTok'), false);
  assert.equal(isOtherPlatform('Instagram Reels'), false);
  assert.equal(isOtherPlatform('Podcast'), true);
  assert.equal(isOtherPlatform('YouTube Shorts'), true);
  assert.equal(isOtherPlatform('Facebook'), true);
});

test('formatEstimateSummaryBar renders tappable summary line and sticky line accurately', () => {
  const s = createDefaultCreatorScriptSettings();
  s.foundation.durationPreset = 480;
  s.foundation.wpmPreset = 'normal';
  s.foundation.speakingRatio = 1.0;

  const summary = formatEstimateSummaryBar(s);
  assert.equal(summary.shortDuration, '8 mnt');
  assert.equal(summary.estimatedWords, 1040);
  assert.equal(summary.summaryLine, `8 mnt • ~1040 kata • aman ${summary.minWords}–${summary.maxWords}`);
  assert.equal(summary.stickyLine, '8 menit • ~1040 kata');
  assert.equal(formatCompactDuration(45), '45 dtk');
});

test('computeSectionProgress tracks core + optional counts accurately', () => {
  const s = createDefaultCreatorScriptSettings();
  const baseProgress = computeSectionProgress(s);
  assert.equal(baseProgress[1].total, 12);
  assert.ok(baseProgress[1].filled >= 8);
  assert.equal(baseProgress[2].total, 12);
  assert.equal(baseProgress[3].total, 11);
  assert.equal(baseProgress[4].total, 6);

  s.foundation.targetAudience = 'Pekerja muda 22-30 tahun';
  const updated = computeSectionProgress(s);
  assert.equal(updated[1].filled, baseProgress[1].filled + 1);
  assert.equal(updated[1].optionalFilled, baseProgress[1].optionalFilled + 1);
});

test('computeModifiedFieldsMap marks modified fields with indicator flags', () => {
  const s = createDefaultCreatorScriptSettings();
  const initialMap = computeModifiedFieldsMap(s);
  assert.equal(initialMap.foundation.primaryGoal, false);
  assert.equal(initialMap.hookAndRetention.hookDurationSeconds, false);

  s.foundation.primaryGoal = 'Storytelling';
  s.hookAndRetention.hookDurationSeconds = 6;
  s.voiceAndCharacter.tones = ['Hangat'];

  const nextMap = computeModifiedFieldsMap(s);
  assert.equal(nextMap.foundation.primaryGoal, true);
  assert.equal(nextMap.hookAndRetention.hookDurationSeconds, true);
  assert.equal(nextMap.voiceAndCharacter.tones, true);
});

test('resetCreatorScriptSection resets ONLY target section without wiping others', () => {
  const s = createDefaultCreatorScriptSettings();
  s.foundation.primaryGoal = 'Review';
  s.foundation.platform = 'YouTube';
  s.hookAndRetention.hookType = 'Konflik';
  s.hookAndRetention.structure = 'Review';
  s.voiceAndCharacter.formality = 'Formal';

  const afterResetFoundation = resetCreatorScriptSection(s, 'foundation');
  assert.equal(afterResetFoundation.foundation.primaryGoal, 'Edukasi');
  assert.equal(afterResetFoundation.foundation.platform, 'TikTok');
  assert.equal(afterResetFoundation.hookAndRetention.structure, 'Problem–Solution');
  // Other sections remain preserved
  assert.equal(afterResetFoundation.hookAndRetention.hookType, 'Konflik');
  assert.equal(afterResetFoundation.voiceAndCharacter.formality, 'Formal');

  const afterResetHook = resetCreatorScriptSection(s, 'hookAndRetention');
  assert.equal(afterResetHook.hookAndRetention.hookType, 'Masalah yang relatable');
  // Structure stays intact when resetting Hook & Retensi
  assert.equal(afterResetHook.hookAndRetention.structure, 'Review');
  assert.equal(afterResetHook.foundation.primaryGoal, 'Review');
});

test('evaluateCreatorScriptWarnings flags suboptimal combinations without blocking', () => {
  const s = createDefaultCreatorScriptSettings();
  s.foundation.durationPreset = 30;
  s.hookAndRetention.hookDurationSeconds = 12; // 40% of total video!
  s.hookAndRetention.segmentCount = 8; // ~8 words per segment!

  const warnings = evaluateCreatorScriptWarnings(s);
  assert.ok(warnings.some((w) => w.id === 'hook-too-long'));
  assert.ok(warnings.some((w) => w.id === 'too-many-segments'));

  s.foundation.platform = 'TikTok';
  s.foundation.orientation = 'Orientasi horizontal';
  const orientationWarnings = evaluateCreatorScriptWarnings(s);
  assert.ok(orientationWarnings.some((w) => w.id === 'short-vertical-horizontal-mismatch'));
});

test('quick presets apply cleanly and match active state', () => {
  const s = createDefaultCreatorScriptSettings();
  const ytPreset = QUICK_SCRIPT_PRESETS.find((p) => p.id === 'quick-edukasi-yt-8m')!;
  const applied = ytPreset.apply(s);
  assert.equal(applied.foundation.platform, 'YouTube');
  assert.equal(applied.foundation.durationPreset, 480);
  assert.equal(applied.foundation.orientation, 'Orientasi horizontal');
  assert.equal(ytPreset.matches(applied), true);
});

test('buildConfigSummaryChips exposes navigable chips and glossary contains all required terms', () => {
  const s = createDefaultCreatorScriptSettings();
  const chips = buildConfigSummaryChips(s);
  assert.ok(chips.length >= 6);
  assert.ok(chips.every((c) => Boolean(c.label && c.advancedFieldId && c.section)));
  assert.ok(SCRIPT_GLOSSARY.open_loop);
  assert.ok(SCRIPT_GLOSSARY.curiosity_gap);
  assert.ok(SCRIPT_GLOSSARY.payoff);
  assert.ok(SCRIPT_GLOSSARY.retensi);
});

test('buildCreatorScriptOutlinePreview builds 3 navigable timeline steps and respects CTA toggle', () => {
  const s = createDefaultCreatorScriptSettings();
  const steps = buildCreatorScriptOutlinePreview(s);
  assert.equal(steps.length, 3);
  assert.equal(steps[0].indexLabel, '00');
  assert.equal(steps[0].title, 'Hook Pembuka');
  assert.equal(steps[1].title, 'Badan Utama');
  assert.equal(steps[2].title, 'Penutup & CTA');

  s.hookAndRetention.ctaPosition = 'Tanpa CTA';
  const noCtaSteps = buildCreatorScriptOutlinePreview(s);
  assert.equal(noCtaSteps[2].title, 'Penutup Ringkas');

  assert.equal(mapSectionToStudioTab(1), 'foundation');
  assert.equal(mapSectionToStudioTab(1, 'adv-field-structure'), 'content');
  assert.equal(mapSectionToStudioTab(4, 'field-output-mode'), 'foundation');
  assert.equal(mapSectionToStudioTab(3), 'voice');
  assert.ok(STRUCTURE_HINTS['Problem–Solution'].length > 10);
  assert.ok(getOutputFormatPreviewText('narration_only').title.length > 0);
});

test('appendCreatorDirective appends instructions cleanly without duplicating', () => {
  const chip = CREATOR_DIRECTIVE_CHIPS[0];
  const once = appendCreatorDirective('', chip.instruction);
  assert.equal(once, chip.instruction);
  const twice = appendCreatorDirective(once, chip.instruction);
  assert.equal(twice, once);
});

test('loadSavedScriptUiMode defaults safely to simple without localStorage', () => {
  assert.equal(loadSavedScriptUiMode(), 'simple');
  saveScriptUiMode('advanced');
});
