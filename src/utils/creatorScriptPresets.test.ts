/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScriptConfigurationSummary,
  deleteCreatorScriptPreset,
  loadCreatorScriptPresets,
  recommendCreatorScriptSettings,
  recommendOutputModeForContext,
  saveCreatorScriptPreset,
} from './creatorScriptPresets.ts';
import { createDefaultCreatorBrief, createDefaultCreatorScriptSettings } from './creatorHelpers.ts';

function createMemoryLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

test('recommendOutputModeForContext adapts output format to platform and goal', () => {
  assert.equal(recommendOutputModeForContext('Podcast', 'Edukasi').outputMode, 'narration_only');
  assert.equal(recommendOutputModeForContext('YouTube', 'Storytelling').outputMode, 'full_storyboard');
  assert.equal(recommendOutputModeForContext('TikTok', 'Edukasi').outputMode, 'with_production_notes');
});

test('recommendCreatorScriptSettings tailors duration, structure, hook, and audience from brief', () => {
  const current = createDefaultCreatorScriptSettings();
  const brief = createDefaultCreatorBrief();
  brief.topicAndCore.contentGoal = 'Klik simpan video dan praktikkan 3 langkah budgeting';
  brief.targetAudience.ageRange = '20-30 tahun';
  brief.targetAudience.location = 'Kota besar';
  brief.targetAudience.audienceSituation = 'Baru mulai kerja dan gaji sering habis';

  const res = recommendCreatorScriptSettings({
    primaryGoal: 'Storytelling',
    platform: 'YouTube',
    currentSettings: current,
    brief,
  });

  assert.equal(res.recommendedSettings.foundation.platform, 'YouTube');
  assert.equal(res.recommendedSettings.foundation.orientation, 'Orientasi horizontal');
  assert.equal(res.recommendedSettings.foundation.durationPreset, 480);
  assert.equal(res.recommendedSettings.hookAndRetention.structure, 'Storytelling');
  assert.equal(res.recommendedSettings.hookAndRetention.hookType, 'Cerita singkat');
  assert.equal(res.recommendedSettings.productionSupport.outputMode, 'full_storyboard');
  assert.equal(
    res.recommendedSettings.foundation.expectedViewerAction,
    'Klik simpan video dan praktikkan 3 langkah budgeting'
  );
  assert.ok(res.recommendedSettings.foundation.targetAudience?.includes('20-30 tahun'));
  assert.ok(res.recommendedSettings.foundation.audienceCharacteristics?.includes('Baru mulai kerja'));
  assert.ok(res.highlights.length >= 5);
});

test('buildScriptConfigurationSummary generates all 4 grouped summary sections', () => {
  const settings = createDefaultCreatorScriptSettings();
  settings.foundation.targetAudience = 'Mahasiswa rantau';
  const groups = buildScriptConfigurationSummary(settings);
  assert.deepEqual(
    groups.map((g) => g.title),
    ['Fondasi', 'Hook & Retensi', 'Gaya Bahasa', 'Produksi']
  );
  const fondasiAudience = groups[0].items.find((i) => i.label === 'Target Audiens');
  assert.equal(fondasiAudience?.value, 'Mahasiswa rantau');
});

test('preset storage helpers save, load, migrate, and delete presets cleanly', () => {
  const origStorage = (globalThis as any).localStorage;
  (globalThis as any).localStorage = createMemoryLocalStorage();
  try {
    const base = createDefaultCreatorScriptSettings();
    base.foundation.platform = 'YouTube';
    base.foundation.durationPreset = 480;
    base.voiceAndCharacter.tones = ['Profesional', 'Natural'];

    const afterSave = saveCreatorScriptPreset('YouTube Edukasi Panjang', base);
    assert.equal(afterSave.length, 1);
    assert.equal(afterSave[0].name, 'YouTube Edukasi Panjang');

    const loaded = loadCreatorScriptPresets();
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].settings.foundation.platform, 'YouTube');
    assert.equal(loaded[0].settings.foundation.durationPreset, 480);

    const afterDelete = deleteCreatorScriptPreset(loaded[0].id);
    assert.equal(afterDelete.length, 0);
    assert.equal(loadCreatorScriptPresets().length, 0);
  } finally {
    (globalThis as any).localStorage = origStorage;
  }
});
