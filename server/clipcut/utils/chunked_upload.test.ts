import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  abortChunkUploadSession,
  assembleChunkSessionToFile,
  chunkPartPath,
  getChunkUploadSession,
  initChunkUploadSession,
} from './chunked_upload.ts';

test('chunked upload session initializes, stores out-of-order chunks idempotently, assembles exact file and sha256', async () => {
  const wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gagaklip-chunk-ws-'));
  try {
    const chunkSize = 256 * 1024;
    const part0 = Buffer.alloc(chunkSize, 0x41);
    const part1 = Buffer.alloc(44 * 1024, 0x42);
    const fullBuf = Buffer.concat([part0, part1]);
    const expectedSha = crypto.createHash('sha256').update(fullBuf).digest('hex');

    const meta = initChunkUploadSession({
      wsRoot,
      scopeKey: 'bank:camp_test',
      filename: 'sample.mp4',
      totalSize: fullBuf.length,
      maxTotalBytes: 4 * 1024 * 1024,
      requestedChunkSize: chunkSize,
      extra: { bucket: 'demo' },
    });

    assert.equal(meta.totalChunks, 2);
    assert.equal(meta.chunkSize, chunkSize);

    const { sessionDir } = getChunkUploadSession(wsRoot, meta.uploadId, 'bank:camp_test');
    // Write chunk 1 first, then chunk 0, then overwrite chunk 0 idempotently
    fs.writeFileSync(chunkPartPath(sessionDir, 1), part1);
    fs.writeFileSync(chunkPartPath(sessionDir, 0), part0);
    fs.writeFileSync(chunkPartPath(sessionDir, 0), part0);

    // Scope mismatch must throw
    assert.throws(
      () => getChunkUploadSession(wsRoot, meta.uploadId, 'bank:other'),
      /tidak cocok/i
    );

    const destPath = path.join(wsRoot, 'assembled.bin');
    const assembled = await assembleChunkSessionToFile({
      wsRoot,
      uploadId: meta.uploadId,
      destTempPath: destPath,
      expectedScopeKey: 'bank:camp_test',
    });

    assert.equal(assembled.sizeBytes, fullBuf.length);
    assert.equal(assembled.sha256, expectedSha);
    assert.deepEqual(fs.readFileSync(destPath), fullBuf);
    // Session cleaned up after assembly
    assert.equal(fs.existsSync(sessionDir), false);
  } finally {
    fs.rmSync(wsRoot, { recursive: true, force: true });
  }
});

test('chunked upload rejects incomplete assembly and supports abort cleanup', async () => {
  const wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gagaklip-chunk-abort-'));
  try {
    const chunkSize = 256 * 1024;
    const totalSize = 300 * 1024;
    const meta = initChunkUploadSession({
      wsRoot,
      scopeKey: 'media:proj1',
      filename: 'clip.mp4',
      totalSize,
      maxTotalBytes: 4 * 1024 * 1024,
      requestedChunkSize: chunkSize,
    });
    assert.equal(meta.totalChunks, 2);
    const { sessionDir } = getChunkUploadSession(wsRoot, meta.uploadId, 'media:proj1');
    fs.writeFileSync(chunkPartPath(sessionDir, 0), Buffer.alloc(chunkSize, 1));

    await assert.rejects(
      () =>
        assembleChunkSessionToFile({
          wsRoot,
          uploadId: meta.uploadId,
          destTempPath: path.join(wsRoot, 'out.bin'),
          expectedScopeKey: 'media:proj1',
        }),
      /belum diterima server/i
    );
    // Missing chunk preserves uploaded parts until explicitly aborted
    assert.equal(fs.existsSync(sessionDir), true);
    abortChunkUploadSession(wsRoot, meta.uploadId);
    assert.equal(fs.existsSync(sessionDir), false);
  } finally {
    fs.rmSync(wsRoot, { recursive: true, force: true });
  }
});
