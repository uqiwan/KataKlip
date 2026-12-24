import assert from 'node:assert/strict';
import test from 'node:test';
import type { ScriptItem } from '../types';
import { DEFAULT_VOICE_OVER_SETTINGS } from './voiceOverConfig';
import {
  buildStage4AssetBaseName,
  buildStage4BundleZipFilename,
  buildStage4ScriptTxtContent,
  buildUniqueZipEntryName,
  inspectStage4BatchReadiness,
} from './stage4BatchAssets';

function makeScript(partial: Partial<ScriptItem> = {}): ScriptItem {
  return {
    id: 'scr-1',
    title: 'Solusi Kamar Kost Sempit',
    angle: 'Problem-Solution',
    persona: 'Teman Dekat',
    differentiator: 'Fokus kamar kost',
    hookType: 'Pertanyaan',
    triggers: [],
    estimatedDurationSeconds: 30,
    spokenWordCount: 18,
    durationStatus: 'ok',
    segments: [
      {
        timeRange: '0-5 dtk',
        segmentName: 'HOOK',
        visualDirection: 'Tunjukkan kamar berantakan',
        spokenDialogue: 'Kamar kost sempit bikin susah kerja?',
        overlayText: '',
        strategyNote: '',
      },
      {
        timeRange: '5-20 dtk',
        segmentName: 'SOLUSI',
        visualDirection: 'Buka meja lipat',
        spokenDialogue: 'Pakai meja lipat kayu ini, langsung rapi dalam lima detik.',
        overlayText: '',
        strategyNote: '',
      },
    ],
    voiceoverOnly: '',
    qualityChecklist: [],
    warnings: [],
    ...partial,
  };
}

test('buildStage4ScriptTxtContent produces clean title + spoken narration without visual cues', () => {
  const txt = buildStage4ScriptTxtContent(makeScript(), 0);
  assert.match(txt, /^Solusi Kamar Kost Sempit\n\n/);
  assert.match(txt, /Kamar kost sempit bikin susah kerja\?/);
  assert.match(txt, /Pakai meja lipat kayu ini/);
  assert.doesNotMatch(txt, /Tunjukkan kamar berantakan/);
});

test('buildStage4AssetBaseName formats sequential readable filenames', () => {
  const name = buildStage4AssetBaseName({
    script: makeScript({ title: 'Review Meja Lipat Kayu' }),
    scriptIndex: 4,
    productName: 'Meja Lipat Minimalis',
    isCreatorMode: false,
  });
  assert.match(name, /05/);
  assert.doesNotMatch(name, /[\\/:*?"<>|]/);
});

test('buildUniqueZipEntryName deduplicates colliding entry names safely inside folders', () => {
  const used = new Set<string>();
  const first = buildUniqueZipEntryName('Skrip_01 - Promo', 'mp3', used, 'audio');
  const second = buildUniqueZipEntryName('Skrip_01 - Promo', 'mp3', used, 'audio');
  const third = buildUniqueZipEntryName('Skrip_01 - Promo', 'srt', used, 'srt');
  assert.equal(first, 'audio/Skrip_01 - Promo.mp3');
  assert.equal(second, 'audio/Skrip_01 - Promo (2).mp3');
  assert.equal(third, 'srt/Skrip_01 - Promo.srt');
});

test('buildStage4BundleZipFilename reflects batch count for 5 or 10 variants', () => {
  assert.equal(
    buildStage4BundleZipFilename('Meja Lipat Minimalis', 5, false),
    'KataKlip_Meja_Lipat_5_Skrip.zip'
  );
  assert.equal(
    buildStage4BundleZipFilename('Tips Produktif', 10, true),
    'KataKlip_Tips_Produktif_10_Skrip.zip'
  );
  assert.equal(
    buildStage4BundleZipFilename('Tips Produktif', 1, true),
    'KataKlip_Tips_Produktif_VO_SRT_TXT.zip'
  );
});

test('inspectStage4BatchReadiness handles empty script list cleanly', async () => {
  const summary = await inspectStage4BatchReadiness({
    scripts: [],
    productName: 'Meja Lipat',
    voiceOverSettings: DEFAULT_VOICE_OVER_SETTINGS,
  });
  assert.equal(summary.total, 0);
  assert.equal(summary.voReadyCount, 0);
  assert.equal(summary.srtReadyCount, 0);
  assert.equal(summary.allVoReady, false);
  assert.equal(summary.allSrtReady, false);
  assert.deepEqual(summary.items, []);
});
