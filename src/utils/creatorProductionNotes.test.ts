import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyCreatorProject } from './creatorHelpers';
import { buildCreatorProductionNotesSummary } from './creatorProductionNotes';
import type { CreatorScriptVersion } from '../types/creator';

test('buildCreatorProductionNotesSummary extracts segment visual/audio/overlay cues, accuracy notes, and custom notes', () => {
  const project = createEmptyCreatorProject('Proj Produksi');
  project.productionNotes = 'Gunakan ring light 4500K dan mic clip-on.';

  const version: CreatorScriptVersion = {
    id: 'v1',
    versionNumber: 1,
    title: 'Judul Tes',
    narration: 'Halo semua ini pembuka.',
    segments: [
      {
        segmentNumber: 1,
        segmentName: 'Hook',
        timeRange: '0-5d',
        narration: 'Halo semua',
        visualNote: 'Close-up ekspresi antusias',
        audioNote: 'SFX whoosh ringan',
        overlayText: 'Fakta Mengejutkan',
        expressionOrMovement: 'Condong ke kamera',
      },
      {
        segmentNumber: 2,
        segmentName: 'Isi Polos',
        timeRange: '5-10d',
        narration: 'Lanjutan',
        visualNote: '',
        overlayText: '',
        audioNote: '',
      },
    ],
    cta: '',
    references: [],
    accuracyNotes: {
      sourceFacts: ['Data resmi 2026'],
      interpretationsOrOpinions: [],
      unverifiedClaims: ['Klaim estimasi awal'],
      limitations: [],
    },
    outputMode: 'with_production_notes',
    wordCount: 5,
    estimatedDurationSeconds: 30,
    createdAt: Date.now(),
  };

  const summary = buildCreatorProductionNotesSummary(project, version);
  assert.equal(summary.segmentCues.length, 1);
  assert.equal(summary.segmentCues[0].segmentName, 'Hook');
  assert.equal(summary.segmentCues[0].visualNote, 'Close-up ekspresi antusias');
  assert.equal(summary.segmentCues[0].audioNote, 'SFX whoosh ringan');
  assert.equal(summary.accuracyChecklist.sourceFacts.length, 1);
  assert.equal(summary.accuracyChecklist.unverifiedClaims.length, 1);
  assert.equal(summary.customNotes, 'Gunakan ring light 4500K dan mic clip-on.');
  assert.equal(summary.hasStructuredNotes, true);
  assert.ok(summary.technicalSpecs.some((s) => s.label === 'Platform'));
});
