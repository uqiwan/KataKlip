import test from 'node:test';
import assert from 'node:assert/strict';
import {
  segmentShots,
  shapeCandidateWindow,
  judgeClauseVisual,
  type SceneFrameSignal,
} from './clipcutSceneStructure.ts';
import { groupCaptionWords, planShotReframe } from './clipcutCaptionReframe.ts';

const sig = (t: number, motion: number, sharpness = 0.5, extra: Partial<SceneFrameSignal> = {}): SceneFrameSignal => ({
  t,
  motion,
  sharpness,
  centerSharpness: sharpness,
  productVisible: true,
  modelVisible: true,
  meaningfulActivity: motion > 0.1,
  ...extra,
});

test('segmentasi shot: batas bersih pada cut dhash, serpihan pendek digabung', () => {
  const frames = [
    ...Array.from({ length: 12 }, (_, i) => sig(i / 6, 0.5)),
    sig(2, 0.5, 0.5, { dhashDistance: 40 }),
    ...Array.from({ length: 11 }, (_, i) => sig(2 + (i + 1) / 6, 0.4)),
  ];
  const shots = segmentShots(frames);
  assert.equal(shots.length, 2);
  assert.ok(Math.abs(shots[1].startSec - 2) < 0.01);
});

test('ramp-up→puncak→ekor: jendela berakhir di sekitar puncak, ekor tidak masuk', () => {
  // 0-1s ramp, puncak ~1.5s, lalu model keluar frame 2.5-4s (ekor)
  const frames: SceneFrameSignal[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 6;
    const motion = t < 1.5 ? 0.2 + t * 0.45 : t < 2.2 ? 0.85 : 0.05;
    frames.push(
      sig(t, motion, 0.55, t >= 2.5 ? { activityPhase: 'exit_winddown', meaningfulActivity: false } : {})
    );
  }
  const shaped = shapeCandidateWindow(0, 4, frames);
  assert.equal(shaped.hardReject, false);
  assert.equal(shaped.peakInsideWindow, true);
  assert.ok(shaped.endSec <= 2.6, `end=${shaped.endSec} harus sebelum ekor`);
  assert.ok(shaped.trimmedTailSec > 1);
});

test('transisi buram/kosong antar-aksi tidak pernah terpilih', () => {
  const frames: SceneFrameSignal[] = [];
  for (let i = 0; i <= 12; i++) {
    frames.push(
      sig(i / 6, 0.02, 0.05, {
        productVisible: false,
        modelVisible: false,
        meaningfulActivity: false,
        emptyMomentType: 'empty_transition',
      })
    );
  }
  const shaped = shapeCandidateWindow(0, 2, frames);
  assert.equal(shaped.hardReject, true);
});

test('tanpa produk/model/aktivitas gugur keras walau tajam', () => {
  const frames = Array.from({ length: 13 }, (_, i) =>
    sig(i / 6, 0.01, 0.8, { productVisible: false, modelVisible: false, meaningfulActivity: false })
  );
  assert.equal(shapeCandidateWindow(0, 2, frames).hardReject, true);
});

test('shot statis produk jelas tetap boleh untuk klausa detail statis', () => {
  const frames = Array.from({ length: 13 }, (_, i) =>
    sig(i / 6, 0.01, 0.7, { productVisible: true, modelVisible: false, meaningfulActivity: false })
  );
  const shaped = shapeCandidateWindow(0, 2, frames, { allowStaticProduct: true });
  assert.equal(shaped.hardReject, false);
});

test('hook: adegan berpuncak di dalam jendela evidence lebih tinggi dari puncak lewat', () => {
  const peakInside = Array.from({ length: 13 }, (_, i) => sig(i / 6, i === 6 ? 0.95 : 0.45, 0.6));
  const peakPassed = Array.from({ length: 13 }, (_, i) =>
    sig(i / 6, i === 0 ? 0.95 : 0.08, 0.6, i > 3 ? { meaningfulActivity: false } : {})
  );
  const a = shapeCandidateWindow(0, 2, peakInside);
  const b = shapeCandidateWindow(0, 2, peakPassed);
  assert.ok(a.evidenceScore > b.evidenceScore);
});

test('judge klausa: gerbang keras ekor/kosong dan skor offline deterministik', () => {
  const good = judgeClauseVisual({
    productVisible: true,
    actionMatchesClause: true,
    variantCorrect: true,
    isTailOrTransitionOrEmpty: false,
    peakInsideWindow: true,
  });
  assert.equal(good.hardGatePass, true);
  assert.ok(good.score > 0.95);
  const tail = judgeClauseVisual({
    productVisible: true,
    actionMatchesClause: true,
    variantCorrect: true,
    isTailOrTransitionOrEmpty: true,
  });
  assert.equal(tail.hardGatePass, false);
  assert.ok(tail.failures.some((f) => f.includes('ekor')));
  assert.equal(judgeClauseVisual({}).score, judgeClauseVisual({}).score);
});

test('caption grouping: maks 4 kata, putus di gap jeda napas dan akhir kalimat', () => {
  const words = [
    { text: 'celana', startSec: 0, endSec: 0.3 },
    { text: 'ini', startSec: 0.32, endSec: 0.5 },
    { text: 'bahannya', startSec: 0.52, endSec: 0.9 },
    { text: 'adem.', startSec: 0.92, endSec: 1.2 },
    { text: 'jahitannya', startSec: 1.8, endSec: 2.2 },
    { text: 'rapi', startSec: 2.25, endSec: 2.5 },
    { text: 'banget', startSec: 2.55, endSec: 2.9 },
    { text: 'dan', startSec: 2.95, endSec: 3.1 },
    { text: 'kuat', startSec: 3.15, endSec: 3.5 },
  ];
  const groups = groupCaptionWords(words);
  assert.equal(groups[0].text, 'celana ini bahannya adem.');
  assert.ok(groups.every((g) => g.words.length <= 4));
  assert.ok(groups.length >= 3);
});

test('reframing: vertikal dilewati, landscape crop per shot, subjek menyebar blur-fill', () => {
  const vertical = planShotReframe({ startSec: 0, endSec: 2, sourceWidth: 1080, sourceHeight: 1920 });
  assert.equal(vertical.needed, false);
  const land = planShotReframe({
    startSec: 0,
    endSec: 2,
    sourceWidth: 1920,
    sourceHeight: 1080,
    subjectSamples: [
      { t: 0.2, box: { x: 0.7, y: 0.5, w: 0.2, h: 0.6 } },
      { t: 1.2, box: { x: 0.72, y: 0.5, w: 0.2, h: 0.6 } },
      // sampel shot berikutnya tidak boleh memengaruhi crop shot ini
      { t: 5, box: { x: 0.1, y: 0.5, w: 0.2, h: 0.6 } },
    ],
  });
  assert.equal(land.mode, 'crop_track');
  assert.ok(land.focusX > 0.6);
  const spread = planShotReframe({
    startSec: 0,
    endSec: 2,
    sourceWidth: 1920,
    sourceHeight: 1080,
    subjectSamples: [{ t: 0.5, box: { x: 0.5, y: 0.5, w: 0.9, h: 0.7 } }],
  });
  assert.equal(spread.mode, 'blur_fill');
});

test('beam: kandidat terlarang tidak pernah menang walau skor tertinggi', async () => {
  const { runUnifiedEditorialBeamSearch } = await import('./clipcutEditorialBrain.ts');
  const cand = (unitId: number, score: number, sceneForbidden = false) => ({
    unitId, videoId: 1, binKey: `b${unitId}`, startSec: unitId * 3, durationSec: 2,
    score, shotType: 'medium', role: 'demo', isUnusable: false,
    sceneForbidden, evidenceScore: 0.8, peakInsideWindow: true, tailRatio: 0,
  });
  const picked = runUnifiedEditorialBeamSearch({
    slots: [{ isPriorityHeroSlot: true }],
    scoredMatrix: [[cand(1, 10, true), cand(2, 1)]],
    videoCount: 1,
  });
  assert.equal(picked.chosenPerSlot[0].candidate.unitId, 2);
});
