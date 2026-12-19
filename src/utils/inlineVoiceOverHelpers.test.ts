/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldShowInlineVoControls,
  computeInlineVoProgressPercent,
  formatVoTimeShort,
  formatVoMmDd,
  formatVoSecondsLabel,
  computeVoDurationDisplay,
  classifyVoiceOverError,
  claimActiveInlineVoPlayer,
  releaseActiveInlineVoPlayer,
  toggleScriptPanel,
  resolveBestOverlayHook,
  shouldRenderScriptPanelAboveNarration,
  resolveHistoryNavigationMode,
  getVoGenerationStageLabel,
  evaluateInlineVoSyncStatus,
} from './inlineVoiceOverHelpers';

test('shouldShowInlineVoControls hides inline VO bar when script has no audio and is not generating', () => {
  assert.equal(shouldShowInlineVoControls({ hasAudio: false, isGenerating: false }), false);
  assert.equal(shouldShowInlineVoControls({ hasAudio: false, isGenerating: true }), true);
  assert.equal(shouldShowInlineVoControls({ hasAudio: true, isGenerating: false }), true);
  assert.equal(shouldShowInlineVoControls({ hasAudio: true, isGenerating: true }), true);
});

test('computeInlineVoProgressPercent switches cleanly between generation progress and audio playback progress', () => {
  assert.equal(
    computeInlineVoProgressPercent({
      isGenerating: true,
      generationProgress: 42.6,
      currentTime: 5,
      duration: 10,
    }),
    43
  );
  assert.equal(
    computeInlineVoProgressPercent({
      isGenerating: true,
      generationProgress: 120,
      currentTime: 0,
      duration: 0,
    }),
    100
  );
  assert.equal(
    computeInlineVoProgressPercent({
      isGenerating: false,
      generationProgress: 80,
      currentTime: 3,
      duration: 12,
    }),
    25
  );
  assert.equal(
    computeInlineVoProgressPercent({
      isGenerating: false,
      generationProgress: 0,
      currentTime: 5,
      duration: 0,
    }),
    0
  );
});

test('formatVoTimeShort formats seconds safely', () => {
  assert.equal(formatVoTimeShort(0), '0:00');
  assert.equal(formatVoTimeShort(9), '0:09');
  assert.equal(formatVoTimeShort(65), '1:05');
  assert.equal(formatVoTimeShort(-3), '0:00');
});

test('formatVoMmDd and computeVoDurationDisplay format video-player MM:DD endpoints safely', () => {
  assert.equal(formatVoMmDd(0), '00:00');
  assert.equal(formatVoMmDd(9), '00:09');
  assert.equal(formatVoMmDd(12.9), '00:12');
  assert.equal(formatVoMmDd(65), '01:05');
  assert.equal(formatVoMmDd(-5), '00:00');
  assert.equal(formatVoMmDd(Number.NaN), '00:00');
  assert.equal(formatVoSecondsLabel(12.9), '00:12');

  const initial = computeVoDurationDisplay(0, 30.2);
  assert.equal(initial.currentLabel, '00:00');
  assert.equal(initial.totalLabel, '00:30');

  const playing = computeVoDurationDisplay(14.7, 30.2);
  assert.equal(playing.currentLabel, '00:14');
  assert.equal(playing.totalLabel, '00:30');

  const clamped = computeVoDurationDisplay(75, 65.4);
  assert.equal(clamped.currentLabel, '01:05');
  assert.equal(clamped.totalLabel, '01:05');
});

test('classifyVoiceOverError detects quota, missing key, and generic errors', () => {
  assert.equal(classifyVoiceOverError({ status: 429 }).kind, 'quota');
  assert.equal(classifyVoiceOverError({ message: 'RESOURCE_EXHAUSTED' }).kind, 'quota');
  assert.equal(classifyVoiceOverError({ status: 401 }).kind, 'missing_key');
  assert.equal(
    classifyVoiceOverError({ message: 'API Key Google AI Studio belum diatur' }).kind,
    'missing_key'
  );
  assert.equal(classifyVoiceOverError(new Error('Network down')).kind, 'generic');
});

test('claimActiveInlineVoPlayer pauses previously active player before switching', () => {
  let pausedA = 0;
  let pausedB = 0;
  const handlerA = () => {
    pausedA += 1;
  };
  const handlerB = () => {
    pausedB += 1;
  };

  claimActiveInlineVoPlayer(handlerA);
  claimActiveInlineVoPlayer(handlerA);
  assert.equal(pausedA, 0);

  claimActiveInlineVoPlayer(handlerB);
  assert.equal(pausedA, 1);
  assert.equal(pausedB, 0);

  releaseActiveInlineVoPlayer(handlerB);
  claimActiveInlineVoPlayer(handlerA);
  assert.equal(pausedB, 0);
  releaseActiveInlineVoPlayer(handlerA);
});

test('toggleScriptPanel ensures only one script header panel can remain open at a time', () => {
  assert.equal(toggleScriptPanel(null, 'overlay'), 'overlay');
  assert.equal(toggleScriptPanel('overlay', 'caption'), 'caption');
  assert.equal(toggleScriptPanel('caption', 'info'), 'info');
  assert.equal(toggleScriptPanel('info', 'refine'), 'refine');
  assert.equal(toggleScriptPanel('refine', 'refine'), null);
});

test('resolveBestOverlayHook returns only the single best overlay string', () => {
  assert.equal(
    resolveBestOverlayHook('Teks utama', ['Hook terbaik #1', 'Alternatif 2', 'Alternatif 3']),
    'Hook terbaik #1'
  );
  assert.equal(resolveBestOverlayHook('  Hook utama  ', []), 'Hook utama');
  assert.equal(resolveBestOverlayHook('', ['  ', 'Pilih kedua']), 'Pilih kedua');
  assert.equal(resolveBestOverlayHook('', []), '');
});

test('shouldRenderScriptPanelAboveNarration places creator overlay & caption above script narration text', () => {
  assert.equal(shouldRenderScriptPanelAboveNarration(null, true), false);
  assert.equal(shouldRenderScriptPanelAboveNarration('overlay', true), true);
  assert.equal(shouldRenderScriptPanelAboveNarration('caption', true), true);
  assert.equal(shouldRenderScriptPanelAboveNarration('info', true), false);
  assert.equal(shouldRenderScriptPanelAboveNarration('refine', true), false);
  assert.equal(shouldRenderScriptPanelAboveNarration('info', false), true);
  assert.equal(shouldRenderScriptPanelAboveNarration('overlay', false), true);
});

test('resolveHistoryNavigationMode picks current active workflow or falls back to workflow with saved history', () => {
  assert.equal(resolveHistoryNavigationMode('creator', 5, 0), 'creator');
  assert.equal(resolveHistoryNavigationMode('affiliate', 0, 4), 'affiliate');
  assert.equal(resolveHistoryNavigationMode(null, 3, 0), 'affiliate');
  assert.equal(resolveHistoryNavigationMode(null, 0, 2), 'creator');
  assert.equal(resolveHistoryNavigationMode(null, 2, 2), 'creator');
  assert.equal(resolveHistoryNavigationMode(null, 0, 0), 'creator');
});

test('getVoGenerationStageLabel returns accurate step messages by progress', () => {
  assert.equal(getVoGenerationStageLabel(5), 'Menyiapkan narasi & intonasi...');
  assert.equal(getVoGenerationStageLabel(50), 'Mensintesis vokal AI...');
  assert.equal(getVoGenerationStageLabel(88), 'Menyempurnakan kualitas audio...');
});

test('evaluateInlineVoSyncStatus detects synced, settings_changed, and text_changed states', () => {
  assert.equal(evaluateInlineVoSyncStatus({ hasAudio: false }).status, 'none');
  const staleCached = evaluateInlineVoSyncStatus({
    hasAudio: false,
    hasDifferentTextCached: true,
  });
  assert.equal(staleCached.status, 'text_changed');
  assert.ok(staleCached.noticeMessage);

  const settingsChanged = evaluateInlineVoSyncStatus({
    hasAudio: true,
    audioSettingsSignature: 'preset|Kore||review|normal|netral',
    currentSettingsSignature: 'preset|Puck||review|normal|netral',
    audioSourceTextHash: 'abc',
    currentSourceTextHash: 'abc',
  });
  assert.equal(settingsChanged.status, 'settings_changed');
  assert.ok(settingsChanged.noticeMessage?.includes('Pengaturan suara berubah'));

  const synced = evaluateInlineVoSyncStatus({
    hasAudio: true,
    audioSettingsSignature: 'preset|Kore||review|normal|netral',
    currentSettingsSignature: 'preset|Kore||review|normal|netral',
    audioSourceTextHash: 'abc',
    currentSourceTextHash: 'abc',
  });
  assert.equal(synced.status, 'synced');
  assert.equal(synced.noticeMessage, null);
});

