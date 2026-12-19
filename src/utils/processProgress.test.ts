import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMonotonicProcessProgress,
  estimateProcessDurationMs,
  getProcessCopy,
} from './processProgress';

test('computeMonotonicProcessProgress starts at 0%, increases smoothly, never decreases, and hits 100% on finish', () => {
  const est = estimateProcessDurationMs({ mode: 'affiliate', stage: 'brief', sourceCount: 1 });
  const p0 = computeMonotonicProcessProgress({
    elapsedMs: 0,
    estimatedTotalMs: est,
    prevPercent: 0,
    isFinishing: false,
  });
  assert.equal(p0.percent, 0);
  assert.equal(p0.stageIndex, 0);

  const pMid = computeMonotonicProcessProgress({
    elapsedMs: est * 0.5,
    estimatedTotalMs: est,
    prevPercent: p0.percent,
    isFinishing: false,
  });
  assert.ok(pMid.percent > 30 && pMid.percent <= 75);
  assert.ok(pMid.stageIndex >= 1);

  // Even if elapsed dips or streaming count lags, monotonic prevPercent is preserved
  const pMonotonic = computeMonotonicProcessProgress({
    elapsedMs: 100,
    estimatedTotalMs: est,
    prevPercent: pMid.percent,
    isFinishing: false,
  });
  assert.equal(pMonotonic.percent, pMid.percent);

  const pCap = computeMonotonicProcessProgress({
    elapsedMs: est * 5,
    estimatedTotalMs: est,
    prevPercent: pMonotonic.percent,
    isFinishing: false,
  });
  assert.ok(pCap.percent <= 98 && pCap.percent >= 95);

  const pDone = computeMonotonicProcessProgress({
    elapsedMs: est * 0.7,
    estimatedTotalMs: est,
    prevPercent: pCap.percent,
    isFinishing: true,
  });
  assert.equal(pDone.percent, 100);
  assert.equal(pDone.stageIndex, 3);
  assert.equal(pDone.remainingSeconds, 0);
});

test('computeMonotonicProcessProgress incorporates completedUnits during streaming script generation', () => {
  const pStream = computeMonotonicProcessProgress({
    elapsedMs: 500,
    estimatedTotalMs: 25000,
    prevPercent: 0,
    isFinishing: false,
    completedUnits: 3,
    totalUnits: 5,
  });
  assert.ok(pStream.percent >= 50);
});

test('getProcessCopy provides distinct 4-step labels, pipeline, and tips for all mode+stage combinations', () => {
  const combos = [
    ['affiliate', 'brief'],
    ['affiliate', 'script'],
    ['creator', 'brief'],
    ['creator', 'script'],
    ['editor', 'vo_batch'],
    ['editor', 'smart_import'],
    ['editor', 'auto_pair'],
    ['editor', 'timeline_ai'],
    ['editor', 'render_preview'],
    ['editor', 'render_final'],
    ['editor', 'export_package'],
  ] as const;

  for (const [mode, stage] of combos) {
    const copy = getProcessCopy(mode, stage);
    assert.ok(copy.title.length > 5);
    assert.ok(copy.stageBadge.length > 2);
    assert.equal(copy.steps.length, 4);
    assert.equal(copy.pipeline.length, 3);
    assert.equal(copy.microCaptions.length, 4);
    assert.ok(copy.tips.length >= 3);
  }
});

test('computeMonotonicProcessProgress respects externalPercent without decreasing and caps at 99% until finishing', () => {
  const est = estimateProcessDurationMs({ mode: 'editor', stage: 'render_final', durationSeconds: 30 });
  const p1 = computeMonotonicProcessProgress({
    elapsedMs: 4000,
    estimatedTotalMs: est,
    prevPercent: 10,
    isFinishing: false,
    externalPercent: 64,
  });
  assert.equal(p1.percent, 64);
  assert.equal(p1.stageIndex, 2);

  // Even if backend reports a lower value temporarily, monotonic prevPercent wins
  const p2 = computeMonotonicProcessProgress({
    elapsedMs: 5000,
    estimatedTotalMs: est,
    prevPercent: p1.percent,
    isFinishing: false,
    externalPercent: 40,
  });
  assert.equal(p2.percent, 64);

  // Capped at 99 while not finishing
  const p3 = computeMonotonicProcessProgress({
    elapsedMs: 12000,
    estimatedTotalMs: est,
    prevPercent: 64,
    isFinishing: false,
    externalPercent: 100,
  });
  assert.equal(p3.percent, 99);
});
