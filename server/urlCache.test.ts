import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import {
  clearProductPageCacheForTesting,
  safeFetchProductPage,
} from './ssrf.ts';
import {
  clearCreatorUrlCacheForTesting,
  extractCreatorUrlSource,
} from './creatorExtractor.ts';

test('safeFetchProductPage caches successful public scrapes within TTL and rejects SSRF targets', async (t) => {
  clearProductPageCacheForTesting();
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;

  t.mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  globalThis.fetch = (async () => {
    fetchCount++;
    return new Response(
      '<html><head><title>Serum Brightening 30ml | Toko Resmi</title><meta name="description" content="Serum pencerah wajah harian"></head><body><h1>Serum Brightening 30ml</h1></body></html>',
      {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }
    );
  }) as typeof fetch;

  try {
    // SSRF target must always be blocked without fetching
    const blocked = await safeFetchProductPage('http://127.0.0.1/admin');
    assert.equal(blocked.success, false);
    assert.equal(fetchCount, 0);

    // First public fetch invokes upstream fetch (followRedirects + GET = <= 2)
    const first = await safeFetchProductPage('https://shop.example.com/produk/serum-glow');
    assert.equal(first.success, true);
    assert.ok(fetchCount > 0);
    const afterFirstCount = fetchCount;

    // Mutate returned copy to verify cache stores immutable copy
    first.title = 'MUTATED';

    // Second fetch for same URL hits cache (0 extra fetch calls)
    const second = await safeFetchProductPage('https://shop.example.com/produk/serum-glow');
    assert.equal(second.success, true);
    assert.notEqual(second.title, 'MUTATED');
    assert.equal(fetchCount, afterFirstCount);
  } finally {
    globalThis.fetch = originalFetch;
    clearProductPageCacheForTesting();
  }
});

test('extractCreatorUrlSource caches successful extractions and does not cache failed responses', async (t) => {
  clearCreatorUrlCacheForTesting();
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  let returnErrorMode = true;

  t.mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  globalThis.fetch = (async () => {
    fetchCount++;
    if (returnErrorMode) {
      return new Response('Forbidden', { status: 403 });
    }
    return new Response(
      '<html><head><title>Panduan Konten Edukasi</title></head><body><article><p>Artikel panjang tentang cara menyusun hook konten video pendek yang kuat dan relevan untuk audiens pemula.</p></article></body></html>',
      {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }
    );
  }) as typeof fetch;

  try {
    const failed = await extractCreatorUrlSource({
      rawUrl: 'https://blog.example.com/artikel-hook',
      urlRefType: 'Artikel atau blog',
    });
    assert.equal(failed.status, 'error');
    assert.equal(fetchCount, 1);

    // Error response must NOT be cached — retry should re-fetch
    returnErrorMode = false;
    const firstSuccess = await extractCreatorUrlSource({
      rawUrl: 'https://blog.example.com/artikel-hook',
      urlRefType: 'Artikel atau blog',
    });
    assert.equal(firstSuccess.status, 'success');
    assert.equal(fetchCount, 2);

    // Subsequent duplicate request hits TTL cache
    const secondSuccess = await extractCreatorUrlSource({
      rawUrl: 'https://blog.example.com/artikel-hook',
      urlRefType: 'Artikel atau blog',
    });
    assert.equal(secondSuccess.status, 'success');
    assert.equal(fetchCount, 2);
  } finally {
    globalThis.fetch = originalFetch;
    clearCreatorUrlCacheForTesting();
  }
});

test('extractCreatorUrlSource respects pre-aborted AbortSignal', async () => {
  clearCreatorUrlCacheForTesting();
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () =>
      extractCreatorUrlSource({
        rawUrl: 'https://blog.example.com/abort-check',
        signal: controller.signal,
      }),
    (err: any) => err?.name === 'AbortError'
  );
});
