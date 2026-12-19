import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureFilenameExtension,
  fetchValidatedMediaBlob,
  inspectMediaSignature,
  parseContentDispositionFilename,
} from './mediaDownload';

test('inspectMediaSignature accepts valid MP4 ftyp header and rejects HTML cookie-check pages', () => {
  // Valid MP4 header: [size(4)] [ftyp(4)] [isom(4)] + padding
  const validMp4 = new Uint8Array(512);
  validMp4.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d], 0);
  assert.equal(inspectMediaSignature(validMp4, 'mp4').ok, true);

  // HTML cookie-check intercept disguised as .mp4
  const htmlBytes = new TextEncoder().encode(
    '<!DOCTYPE html><html><head><title>Cookie Check</title></head><body>Please enable cookies</body></html>' +
      ' '.repeat(300)
  );
  const htmlCheck = inspectMediaSignature(htmlBytes, 'mp4');
  assert.equal(htmlCheck.ok, false);
  assert.equal(htmlCheck.reason, 'html_cookie_check');

  // JSON error payload
  const jsonBytes = new TextEncoder().encode(JSON.stringify({ error: 'Video belum dirender' }) + ' '.repeat(260));
  const jsonCheck = inspectMediaSignature(jsonBytes, 'mp4');
  assert.equal(jsonCheck.ok, false);
  assert.equal(jsonCheck.reason, 'json_payload');

  // Random corrupt binary
  const badBytes = new Uint8Array(512).fill(0x2a);
  const badCheck = inspectMediaSignature(badBytes, 'mp4');
  assert.equal(badCheck.ok, false);
  assert.equal(badCheck.reason, 'invalid_mp4_header');
});

test('inspectMediaSignature validates ZIP PK headers and rejects HTML/empty buffers', () => {
  const validZip = new Uint8Array(64);
  validZip.set([0x50, 0x4b, 0x03, 0x04], 0);
  assert.equal(inspectMediaSignature(validZip, 'zip').ok, true);

  const htmlZip = new TextEncoder().encode('<html><body>Checking cookies...</body></html>');
  const htmlCheck = inspectMediaSignature(htmlZip, 'zip');
  assert.equal(htmlCheck.ok, false);
  assert.equal(htmlCheck.reason, 'html_cookie_check');

  const tiny = new Uint8Array(10);
  const emptyCheck = inspectMediaSignature(tiny, 'zip');
  assert.equal(emptyCheck.ok, false);
  assert.equal(emptyCheck.reason, 'empty');
});

test('filename extension and content-disposition helpers preserve safe extensions', () => {
  assert.equal(ensureFilenameExtension('Skrip_01', 'mp4'), 'Skrip_01.mp4');
  assert.equal(ensureFilenameExtension('Skrip_01.mp4', 'mp4'), 'Skrip_01.mp4');
  assert.equal(ensureFilenameExtension('Paket Export: Final', 'zip'), 'Paket Export_ Final.zip');
  assert.equal(
    parseContentDispositionFilename("attachment; filename=\"video.mp4\"; filename*=UTF-8''Skrip%2001.mp4"),
    'Skrip 01.mp4'
  );
});

test('fetchValidatedMediaBlob assembles multi-chunk 206 Partial Content MP4 responses cleanly', async () => {
  const chunkSize = 64 * 1024;
  const totalSize = chunkSize * 2 + 1024;
  const fullPayload = new Uint8Array(totalSize).fill(0x55);
  fullPayload.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d], 0);

  const rangeHeadersSeen: string[] = [];
  const origFetch = globalThis.fetch;

  try {
    globalThis.fetch = (async (_input: any, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      const rangeHeader = headers.Range || headers.range || '';
      rangeHeadersSeen.push(rangeHeader);

      const m = rangeHeader.match(/bytes=(\d+)-(\d+)/);
      assert.ok(m, `Expected Range header, got "${rangeHeader}"`);
      const start = Number(m[1]);
      const end = Math.min(totalSize - 1, Number(m[2]));
      const slice = fullPayload.subarray(start, end + 1);

      return new Response(slice, {
        status: 206,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
          'Content-Length': String(slice.byteLength),
          'Content-Disposition': "attachment; filename=\"S01_Test.mp4\"",
        },
      });
    }) as typeof fetch;

    const pctUpdates: number[] = [];
    const result = await fetchValidatedMediaBlob({
      url: 'https://example.test/api/clipcut/video?jenis=final',
      filename: 'fallback.mp4',
      expectedKind: 'mp4',
      chunkBytes: chunkSize,
      onProgress: (pct) => pctUpdates.push(pct),
    });

    assert.equal(rangeHeadersSeen.length, 3);
    assert.equal(rangeHeadersSeen[0], `bytes=0-${chunkSize - 1}`);
    assert.equal(result.bytes, totalSize);
    assert.equal(result.filename, 'S01_Test.mp4');
    assert.equal(result.blob.size, totalSize);
    assert.equal(pctUpdates[pctUpdates.length - 1], 100);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchValidatedMediaBlob reports clear size-limit message on 413 HTML proxy rejection', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response('<html><body>413 Payload Too Large</body></html>', {
        status: 413,
        headers: { 'Content-Type': 'text/html' },
      })) as typeof fetch;

    await assert.rejects(
      () =>
        fetchValidatedMediaBlob({
          url: 'https://example.test/api/clipcut/campaigns/c1/download-all',
          filename: 'all.zip',
          expectedKind: 'zip',
        }),
      /melebihi batas proxy server \(HTTP 413\)/i
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});
