import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptItem } from '../types/index.ts';
import {
  buildScriptReadingBlocks,
  buildUpdatedScriptFromSegmentEdits,
  formatCompactTimeRange,
  getScriptSwitcherSummary,
  getSegmentRoleMeta,
  toPureIndonesianTitle,
} from './affiliateResultHelpers.ts';

function makeSampleScript(overrides?: Partial<ScriptItem>): ScriptItem {
  return {
    id: 'scr-1',
    title: 'Kenapa Serum Ini Viral di Kalangan Pekerja Kantoran',
    angle: 'Problem-Solution',
    persona: 'Pekerja kantoran usia 25-34',
    differentiator: 'Cepat meresap tanpa lengket',
    hookType: 'Pattern Interrupt',
    triggers: ['Relatable Context', 'Direct CTA'],
    estimatedDurationSeconds: 30,
    spokenWordCount: 40,
    durationStatus: 'ok',
    segments: [
      {
        timeRange: '0-4 detik',
        segmentName: 'HOOK + PROBLEM',
        visualDirection: 'Close-up wajah lelah di depan laptop sambil memegang botol serum',
        spokenDialogue: 'Sering ngerasa kulit kusam banget habis lembur di ruang AC?',
        overlayText: 'Kulit Kusam Ruang AC?',
        strategyNote: 'Scroll-stopping opening',
      },
      {
        timeRange: '4-18 detik',
        segmentName: 'FEATURE DEMONSTRATION',
        visualDirection: 'Teteskan 2 tetes di punggung tangan dan ratakan perlahan',
        spokenDialogue: 'Cobain serum ini, teksturnya ringan dan langsung meresap dalam hitungan detik.',
        overlayText: 'Cepat Meresap ⚡',
        strategyNote: 'Visual texture proof',
      },
      {
        timeRange: '18-30 detik',
        segmentName: 'CTA',
        visualDirection: 'Tunjuk lembut ke arah keranjang kiri bawah sambil tersenyum',
        spokenDialogue: 'Mumpung stok promonya masih aman, langsung cek keranjang kiri bawah ya!',
        overlayText: 'Cek Keranjang ⬇️',
        strategyNote: 'Neutral CTA',
      },
    ],
    voiceoverOnly:
      'Sering ngerasa kulit kusam banget habis lembur di ruang AC?\n\nCobain serum ini, teksturnya ringan dan langsung meresap dalam hitungan detik.\n\nMumpung stok promonya masih aman, langsung cek keranjang kiri bawah ya!',
    qualityChecklist: ['Hook 3 detik'],
    warnings: [],
    ...overrides,
  };
}

test('getSegmentRoleMeta translates technical segment names into clean Indonesian flow roles', () => {
  assert.deepEqual(getSegmentRoleMeta('HOOK + TEASER', 0, 4), {
    role: 'hook',
    roleLabel: 'Hook',
  });
  assert.deepEqual(getSegmentRoleMeta('FEATURE DEMONSTRATION', 1, 4), {
    role: 'demo',
    roleLabel: 'Demo & Bukti',
  });
  assert.deepEqual(getSegmentRoleMeta('BENEFIT + STYLE PAYOFF', 2, 4), {
    role: 'solution',
    roleLabel: 'Solusi',
  });
  assert.deepEqual(getSegmentRoleMeta('DESIRE + CTA', 3, 4), {
    role: 'cta',
    roleLabel: 'CTA',
  });
});

test('buildScriptReadingBlocks pairs dialogue, flow roles, timing, and visual cues', () => {
  const blocks = buildScriptReadingBlocks(makeSampleScript());
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].orderLabel, '01');
  assert.equal(blocks[0].role, 'hook');
  assert.equal(blocks[0].roleLabel, 'Hook');
  assert.equal(blocks[1].roleLabel, 'Demo & Bukti');
  assert.equal(blocks[2].roleLabel, 'CTA');
  assert.match(blocks[1].visualDirection, /punggung tangan/);
});

test('buildScriptReadingBlocks falls back cleanly when segments array is empty', () => {
  const blocks = buildScriptReadingBlocks(
    makeSampleScript({
      segments: [],
      voiceoverOnly: 'Kalimat pembuka menarik.\n\nPenjelasan fitur utama.\n\nCek keranjang bawah.',
    })
  );
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].role, 'hook');
  assert.equal(blocks[2].role, 'cta');
  assert.ok(blocks[0].timeRange.includes('dtk'));
});

test('formatCompactTimeRange normalizes seconds label concisely', () => {
  assert.equal(formatCompactTimeRange('0-4 detik'), '0–4 dtk');
  assert.equal(formatCompactTimeRange(''), '');
});

test('getScriptSwitcherSummary builds concise scannable Indonesian switcher info without S01/S02 codes', () => {
  const summary = getScriptSwitcherSummary(makeSampleScript(), 0);
  assert.equal(summary.shortCode, 'Skrip 01');
  assert.equal(summary.angleHint, 'Solusi Masalah');
});

test('toPureIndonesianTitle removes S01/S02 codes and translates mixed English labels into Indonesian', () => {
  assert.equal(toPureIndonesianTitle('S01 · Problem-Solution'), 'Solusi Masalah');
  assert.equal(toPureIndonesianTitle('S02: Personal Story (Kisah Nyata)'), 'Kisah Nyata');
  assert.equal(toPureIndonesianTitle('Testing Viral (Uji Tren Viral)'), 'Uji Tren Viral');
  assert.equal(toPureIndonesianTitle('Skrip 03 - Solusi Kulit Kusam'), 'Solusi Kulit Kusam');
  assert.equal(toPureIndonesianTitle('', 'Konsep Cadangan'), 'Konsep Cadangan');
});

test('buildUpdatedScriptFromSegmentEdits updates segments, neutralizes CTA terms, and clears stale teleprompter cache', () => {
  const original = makeSampleScript({ teleprompterSourceHash: 'old-hash' });
  const updated = buildUpdatedScriptFromSegmentEdits({
    originalScript: original,
    editedTitle: 'Judul Baru Lebih Rapi',
    editedPersona: original.persona || '',
    editedSegmentDialogues: [
      'Hook baru yang lebih tajam!',
      'Demo singkat pemakaian harian.',
      'Klik keranjang kuning sekarang!',
    ],
    existingSegments: original.segments,
  });

  assert.equal(updated.title, 'Judul Baru Lebih Rapi');
  assert.equal(updated.segments.length, 3);
  assert.match(updated.segments[2].spokenDialogue, /keranjang kiri bawah/i);
  assert.equal(updated.teleprompterSourceHash, undefined);
  assert.ok((updated.spokenWordCount || 0) > 5);
});
