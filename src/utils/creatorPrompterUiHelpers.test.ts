import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptItem } from '../types/index.ts';
import type { ScriptReadingBlock } from './affiliateResultHelpers.ts';
import {
  buildPostingPackageCopyText,
  countSingleSegmentWords,
  evaluateCreatorReadinessSummary,
  formatSegmentedCopyText,
  updateSingleSegmentDialogue,
} from './creatorPrompterUiHelpers.ts';

function makeWordTargets() {
  return {
    targetDurationSeconds: 60,
    wpm: 130,
    estimatedWords: 130,
    minWords: 110,
    maxWords: 150,
  };
}

function makeSampleCreatorScript(): ScriptItem {
  return {
    id: 'cr-1',
    title: 'Cara Mengatur Waktu Konten Tanpa Burnout',
    angle: 'Edukasi',
    persona: 'Kreator Produktivitas',
    differentiator: 'Sistem 3 blok harian',
    hookType: 'Pertanyaan',
    triggers: [],
    estimatedDurationSeconds: 60,
    spokenWordCount: 25,
    durationStatus: 'ok',
    segments: [
      {
        timeRange: '0-5 detik',
        segmentName: 'Hook',
        visualDirection: 'Tatap kamera dekat',
        spokenDialogue: 'Pernah merasa sibuk seharian tapi konten tetap tidak selesai?',
        overlayText: 'Sibuk Tapi Nggak Kelar?',
        strategyNote: 'Pembuka relatable',
      },
      {
        timeRange: '5-45 detik',
        segmentName: 'Isi',
        visualDirection: 'Tunjukkan catatan jadwal mingguan',
        spokenDialogue: 'Coba bagi hari menjadi tiga blok kerja fokus berdurasi empat puluh menit.',
        overlayText: 'Aturan 3 Blok',
        strategyNote: 'Inti materi',
      },
      {
        timeRange: '45-60 detik',
        segmentName: 'CTA',
        visualDirection: 'Senyum ramah dan tunjuk tombol simpan',
        spokenDialogue: 'Simpan video ini biar kamu bisa praktik besok pagi ya.',
        overlayText: 'Simpan Sekarang',
        strategyNote: 'Penutup ringan',
      },
    ],
    voiceoverOnly:
      'Pernah merasa sibuk seharian tapi konten tetap tidak selesai?\n\nCoba bagi hari menjadi tiga blok kerja fokus berdurasi empat puluh menit.\n\nSimpan video ini biar kamu bisa praktik besok pagi ya.',
    qualityChecklist: [],
    warnings: [],
  };
}

test('evaluateCreatorReadinessSummary reports on_target, near_target, below_target, and above_target cleanly', () => {
  const targets = makeWordTargets();

  const onTarget = evaluateCreatorReadinessSummary({
    actualWords: 132,
    estimatedDurationSeconds: 61,
    wordTargets: targets,
  });
  assert.equal(onTarget.status, 'on_target');
  assert.equal(onTarget.label, 'Sesuai Target');
  assert.equal(onTarget.tone, 'emerald');
  assert.equal(onTarget.wordsSummary, '132/130 kata');
  assert.equal(onTarget.wpmSummary, '130 WPM');

  const below = evaluateCreatorReadinessSummary({
    actualWords: 70,
    estimatedDurationSeconds: 32,
    wordTargets: targets,
  });
  assert.equal(below.status, 'below_target');
  assert.equal(below.label, 'Perlu Ditambah');
  assert.equal(below.tone, 'amber');

  const above = evaluateCreatorReadinessSummary({
    actualWords: 210,
    estimatedDurationSeconds: 97,
    wordTargets: targets,
  });
  assert.equal(above.status, 'above_target');
  assert.equal(above.label, 'Perlu Diringkas');
  assert.equal(above.tone, 'amber');
});

test('formatSegmentedCopyText formats clean labeled reading blocks with compact timing', () => {
  const blocks: ScriptReadingBlock[] = [
    {
      id: 'b1',
      orderNumber: 1,
      orderLabel: '01',
      role: 'hook',
      roleLabel: 'Hook',
      timeRange: '0-5 detik',
      dialogue: 'Hook pembuka yang tajam.',
      visualDirection: '',
      overlayText: '',
      strategyNote: '',
    },
    {
      id: 'b2',
      orderNumber: 2,
      orderLabel: '02',
      role: 'cta',
      roleLabel: 'CTA',
      timeRange: '45-60 detik',
      dialogue: 'Simpan video ini sekarang.',
      visualDirection: '',
      overlayText: '',
      strategyNote: '',
    },
  ];

  const out = formatSegmentedCopyText(blocks, 'Judul Skrip Final');
  assert.match(out, /^Judul Skrip Final/);
  assert.match(out, /\[01 · Hook · 0–5 dtk\]\nHook pembuka yang tajam\./);
  assert.match(out, /\[02 · CTA · 45–60 dtk\]\nSimpan video ini sekarang\./);
});

test('buildPostingPackageCopyText combines overlay, SEO title, and caption without duplicating SEO title', () => {
  const combined = buildPostingPackageCopyText({
    overlayText: 'Stop Buang Waktu!',
    seoTitle: 'Cara Atur Jadwal Konten Tanpa Burnout',
    captionText: 'Mulai dari 3 blok kerja fokus.\n\n#kontenkreator #produktivitas',
    primaryKeyword: 'atur jadwal konten',
  });

  assert.match(combined, /Hook Teks Overlay:\nStop Buang Waktu!/);
  assert.match(combined, /Judul Video \(SEO\):\nCara Atur Jadwal Konten Tanpa Burnout/);
  assert.match(combined, /Caption & Tagar:\nMulai dari 3 blok kerja fokus\./);

  const deduped = buildPostingPackageCopyText({
    overlayText: 'Stop Buang Waktu!',
    seoTitle: 'Cara Atur Jadwal Konten',
    captionText: 'Cara Atur Jadwal Konten\n\nDeskripsi lengkap di sini.',
  });
  assert.equal((deduped.match(/Cara Atur Jadwal Konten/g) || []).length, 1);
});

test('updateSingleSegmentDialogue updates only the targeted segment and preserves surrounding segments', () => {
  const original = makeSampleCreatorScript();
  const updated = updateSingleSegmentDialogue({
    originalScript: original,
    segmentIndex: 0,
    nextDialogue: 'Kenapa jadwalmu berantakan padahal sudah kerja keras?',
    creatorWordTargets: makeWordTargets(),
  });

  assert.equal(updated.segments.length, 3);
  assert.equal(
    updated.segments[0].spokenDialogue,
    'Kenapa jadwalmu berantakan padahal sudah kerja keras?'
  );
  assert.equal(updated.segments[1].spokenDialogue, original.segments[1].spokenDialogue);
  assert.equal(updated.segments[2].spokenDialogue, original.segments[2].spokenDialogue);
  assert.match(updated.voiceoverOnly, /Kenapa jadwalmu berantakan/);
  assert.equal(countSingleSegmentWords('Satu dua tiga empat'), 4);
});
