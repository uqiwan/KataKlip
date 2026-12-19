import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForEncoderDrain, withRenderTimeout } from './clipcutLocalRenderer.ts';

test('waitForEncoderDrain resolves when queue drains and throws on stalled encoder queue', async () => {
  const prevWindow = (globalThis as any).window;
  (globalThis as any).window = { setTimeout, clearTimeout };
  try {
    const drainingEncoder = { encodeQueueSize: 9 };
    const timer = setTimeout(() => {
      drainingEncoder.encodeQueueSize = 2;
    }, 35);
    await waitForEncoderDrain(drainingEncoder, 6, 400, () => null, 'Video Test');
    clearTimeout(timer);

    const stalledEncoder = { encodeQueueSize: 10 };
    await assert.rejects(
      () => waitForEncoderDrain(stalledEncoder, 6, 60, () => null, 'Video Macet'),
      /macet/i
    );

    const erroredEncoder = { encodeQueueSize: 8 };
    await assert.rejects(
      () =>
        waitForEncoderDrain(
          erroredEncoder,
          6,
          500,
          () => new Error('MediaCodec hardware fault'),
          'Video Fault'
        ),
      /MediaCodec hardware fault/i
    );
  } finally {
    (globalThis as any).window = prevWindow;
  }
});

test('withRenderTimeout rejects hung encoder flush promises after deadline', async () => {
  const prevWindow = (globalThis as any).window;
  (globalThis as any).window = { setTimeout, clearTimeout };
  try {
    const ok = await withRenderTimeout(Promise.resolve('done'), 200, 'flush cepat');
    assert.equal(ok, 'done');

    const neverSettles = new Promise<void>(() => {});
    await assert.rejects(
      () => withRenderTimeout(neverSettles, 45, 'finalisasi encoder video'),
      /Timeout/i
    );
  } finally {
    (globalThis as any).window = prevWindow;
  }
});
