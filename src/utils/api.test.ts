import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CLOUD_BACKEND,
  FALLBACK_CLOUD_BACKENDS,
  apiUrl,
  classifyAiActionError,
  fetchApiWithFallback,
  formatAppError,
  getApiBaseUrl,
  isBackendUnavailableError,
  safeParseJsonResponse,
  testBackendConnection,
} from './api';
import {
  getRuntimeLocalFallbackReason,
  isFfmpegMissingError,
  isLocalClipcutMode,
  setForceLocalClipcutMode,
  setRuntimeLocalFallback,
} from '../services/clipcutLocalMode';
import {
  buildSafeApiKeyHeader,
  extractNonThoughtTextFromGeminiParts,
  extractTextFromGeminiParts,
  isGeminiProxyDisabledError,
  isSpeechMetadataUnsupportedError,
  parseApiKeys,
} from './apiKeys';
import {
  callGeminiDirect,
  clearDirectGeminiTrackersForTesting,
} from '../services/directGeminiService';
import { directGenerateCreatorBrief } from '../services/directCreatorService';

function setupMockWindow(opts?: { isNative?: boolean; customUrl?: string }) {
  const storage = new Map<string, string>();
  if (opts?.customUrl) {
    storage.set('affiliate_script_lab_backend_url', opts.customUrl);
  }
  (globalThis as any).localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  };
  (globalThis as any).window = {
    location: { protocol: opts?.isNative ? 'capacitor:' : 'https:' },
    Capacitor: opts?.isNative ? { isNativePlatform: () => true } : undefined,
    AndroidFloatingBridge: opts?.isNative ? {} : undefined,
  };
}

function cleanupMockWindow() {
  delete (globalThis as any).window;
  delete (globalThis as any).localStorage;
}

test('isBackendUnavailableError detects HTML 404 and network errors', () => {
  assert.equal(
    isBackendUnavailableError(
      new Error(
        'Server backend mengembalikan halaman HTML (404) alih-alih data JSON. Pastikan endpoint server backend aktif.'
      )
    ),
    true
  );
  assert.equal(isBackendUnavailableError({ isHtmlOr404: true, message: 'err' }), true);
  assert.equal(isBackendUnavailableError({ isEndpointNotFound: true, message: 'not found' }), true);
  assert.equal(isBackendUnavailableError({ status: 404, message: 'Not found' }), true);
  assert.equal(isBackendUnavailableError({ status: 401, message: 'API Key belum diatur' }), false);
});

test('safeParseJsonResponse throws flagged HTML error when backend returns HTML 404', async () => {
  const htmlRes = new Response('<!doctype html><html><body>404</body></html>', {
    status: 404,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => safeParseJsonResponse(htmlRes, 'membuat Voice Over'),
    (err: any) => err?.isHtmlOr404 === true && err?.status === 404 && /halaman HTML \(404\)/.test(err.message)
  );
});

test('safeParseJsonResponse parses JSON error payloads and preserves auth/quota flags', async () => {
  const authRes = new Response(JSON.stringify({ error: 'Key missing', isMissingKey: true }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
  await assert.rejects(
    () => safeParseJsonResponse(authRes, 'memproses'),
    (err: any) => err?.isMissingKey === true && err?.status === 401
  );

  const okJsonRes = new Response(JSON.stringify({ ok: true, count: 2 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const parsed = await safeParseJsonResponse<{ ok: boolean; count: number }>(okJsonRes);
  assert.deepEqual(parsed, { ok: true, count: 2 });
});

test('apiUrl resolves relative path on web and DEFAULT_CLOUD_BACKEND on Android native', () => {
  try {
    setupMockWindow({ isNative: false });
    assert.equal(getApiBaseUrl(), '');
    assert.equal(apiUrl('/api/voice-over/generate'), '/api/voice-over/generate');

    setupMockWindow({ isNative: true });
    assert.equal(getApiBaseUrl(), DEFAULT_CLOUD_BACKEND.replace(/\/+$/, ''));
    assert.equal(
      apiUrl('/api/voice-over/generate'),
      `${DEFAULT_CLOUD_BACKEND.replace(/\/+$/, '')}/api/voice-over/generate`
    );

    setupMockWindow({ isNative: true, customUrl: 'https://custom.example.com/' });
    assert.equal(getApiBaseUrl(), 'https://custom.example.com');
  } finally {
    cleanupMockWindow();
  }
});

test('fetchApiWithFallback falls back to secondary backend when primary returns HTML 404 on mobile', async () => {
  const originalFetch = globalThis.fetch;
  const calledUrls: string[] = [];

  try {
    setupMockWindow({ isNative: true });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.startsWith(FALLBACK_CLOUD_BACKENDS[0])) {
        return new Response('<!doctype html><html>404</html>', {
          status: 404,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(JSON.stringify({ status: 'ok', supportsVoiceOver: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const res = await fetchApiWithFallback('/api/health', { method: 'GET' });
    assert.equal(res.status, 200);
    assert.equal(calledUrls.length, 2);
    assert.ok(calledUrls[0].startsWith(FALLBACK_CLOUD_BACKENDS[0]));
    assert.ok(calledUrls[1].startsWith(FALLBACK_CLOUD_BACKENDS[1]));
  } finally {
    globalThis.fetch = originalFetch;
    cleanupMockWindow();
  }
});

test('DEFAULT_CLOUD_BACKEND and FALLBACK_CLOUD_BACKENDS use active asia-southeast1 hosts', () => {
  assert.match(DEFAULT_CLOUD_BACKEND, /^https:\/\/ais-(pre|dev)-ncxo4c6ndr37uvqukweylo-192124858952\.asia-southeast1\.run\.app$/);
  assert.ok(FALLBACK_CLOUD_BACKENDS.length >= 2);
  for (const url of FALLBACK_CLOUD_BACKENDS) {
    assert.ok(!url.includes('wfg6dyycs5b3tszs3ycjwf'), `Stale host found in fallback list: ${url}`);
    assert.ok(!url.includes('4gyyx6jmqg3i54i4faqxdk'), `Stale host found in fallback list: ${url}`);
    assert.ok(!url.includes('n4nhykulpqunijej2sdppq'), `Stale host found in fallback list: ${url}`);
    assert.ok(!url.includes('639493826363'), `Stale host found in fallback list: ${url}`);
    assert.ok(!url.includes('xxa4raw42j7inhm32z63cp'), `Stale host found in fallback list: ${url}`);
  }
});

test('classifyAiActionError accurately distinguishes quota, missing_key, and other errors', () => {
  assert.equal(classifyAiActionError({ isQuotaExhausted: true }), 'quota');
  assert.equal(classifyAiActionError({ status: 429 }), 'quota');
  assert.equal(classifyAiActionError(new Error('TOKEN_QUOTA_EXHAUSTED: limit reached')), 'quota');
  assert.equal(classifyAiActionError(new Error('RESOURCE_EXHAUSTED on model')), 'quota');

  assert.equal(classifyAiActionError({ isMissingKey: true }), 'missing_key');
  assert.equal(classifyAiActionError({ status: 401 }), 'missing_key');
  assert.equal(classifyAiActionError(new Error('MISSING_MOBILE_API_KEY: not set')), 'missing_key');
  assert.equal(classifyAiActionError(new Error('API Key Google AI Studio belum diatur.')), 'missing_key');

  assert.equal(classifyAiActionError({ status: 500, message: 'Server error' }), 'other');
  assert.equal(classifyAiActionError(new Error('Failed to fetch')), 'other');
});

test('license and auth-required errors are never misclassified as missing_key or backend unavailable', async () => {
  assert.equal(classifyAiActionError({ status: 401, isAuthRequired: true }), 'other');
  assert.equal(classifyAiActionError({ status: 403, isLicenseError: true }), 'other');
  assert.equal(isBackendUnavailableError({ status: 403, isLicenseError: true }), false);
  assert.equal(isBackendUnavailableError({ status: 401, isAuthRequired: true }), false);

  const blockedRes = new Response(
    JSON.stringify({ error: 'Lisensi diblokir', isLicenseError: true }),
    { status: 403, headers: { 'Content-Type': 'application/json' } }
  );
  await assert.rejects(
    () => safeParseJsonResponse(blockedRes, 'membuat skrip'),
    (err: any) => err?.isLicenseError === true && err?.isMissingKey === false && err?.status === 403
  );
});

test('extractTextFromGeminiParts skips thought parts and preserves real JSON output', () => {
  const parts = [
    { thought: true, text: 'Let me think step by step about the JSON schema...' },
    { text: '{"title": "Konsep #1"}' },
  ];
  assert.equal(extractTextFromGeminiParts(parts), '{"title": "Konsep #1"}');
  assert.equal(extractTextFromGeminiParts([{ thought: true, text: 'Only thought' }]), 'Only thought');
  assert.equal(extractTextFromGeminiParts(undefined), '');
});

test('isGeminiProxyDisabledError accurately detects PROXY_GENERATION_DISABLED transport errors', () => {
  assert.equal(
    isGeminiProxyDisabledError(
      new Error('Failed to call the Gemini API: PROXY_GENERATION_DISABLED: generateContent is not supported')
    ),
    true
  );
  assert.equal(
    isGeminiProxyDisabledError({
      message: 'PROXY_GENERATION_DISABLED: streamGenerateContent is not supported',
    }),
    true
  );
  assert.equal(isGeminiProxyDisabledError(new Error('RESOURCE_EXHAUSTED: 429 quota exceeded')), false);
  assert.equal(isGeminiProxyDisabledError(new Error('Network error')), false);
  assert.equal(isGeminiProxyDisabledError(null), false);
});

test('parseApiKeys and buildSafeApiKeyHeader support AIzaSy, AQ, and ya29 key formats', () => {
  const keys = parseApiKeys('API Key: AIzaSyTestKey1234567890, AQ.Ab8RN6TestToken_99\nya29.a0AfH6SMTestToken');
  assert.deepEqual(keys, [
    'AIzaSyTestKey1234567890',
    'AQ.Ab8RN6TestToken_99',
    'ya29.a0AfH6SMTestToken',
  ]);

  const header = buildSafeApiKeyHeader('AIzaSyTestKey1234567890\nAQ.Ab8RN6TestToken_99');
  assert.deepEqual(header, {
    'x-gemini-api-key': 'AIzaSyTestKey1234567890,AQ.Ab8RN6TestToken_99',
  });
});

test('extractNonThoughtTextFromGeminiParts omits thought-only parts during streaming', () => {
  assert.equal(
    extractNonThoughtTextFromGeminiParts([{ thought: true, text: 'Internal reasoning...' }]),
    ''
  );
  assert.equal(
    extractNonThoughtTextFromGeminiParts([
      { thought: true, text: 'Thinking...' },
      { text: '{"ok":true}' },
    ]),
    '{"ok":true}'
  );
});

function createSseStreamResponse(events: any[]): Response {
  const payload = events.map((ev) => `data: ${JSON.stringify(ev)}\n\n`).join('') + 'data: [DONE]\n\n';
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(payload));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

test('callGeminiDirect falls back to streamGenerateContent when PROXY_GENERATION_DISABLED happens and caches unary-disabled key', async () => {
  const originalFetch = globalThis.fetch;
  const calledEndpoints: string[] = [];
  clearDirectGeminiTrackersForTesting();

  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calledEndpoints.push(url);
      if (url.includes(':generateContent')) {
        return new Response(
          JSON.stringify({
            error: {
              message:
                'Failed to call the Gemini API: PROXY_GENERATION_DISABLED: generateContent is not supported',
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return createSseStreamResponse([
        { candidates: [{ content: { parts: [{ thought: true, text: 'Planning response...' }] } }] },
        { candidates: [{ content: { parts: [{ text: '{"result":"ok"}' }] } }] },
      ]);
    }) as typeof fetch;

    const first = await callGeminiDirect({
      contents: 'Halo',
      apiKey: 'AIzaSyProxyDisabledKey12345',
    });
    assert.equal(first, '{"result":"ok"}');
    assert.equal(calledEndpoints.filter((u) => u.includes(':generateContent')).length, 1);
    assert.equal(calledEndpoints.filter((u) => u.includes(':streamGenerateContent')).length, 1);

    calledEndpoints.length = 0;
    const second = await callGeminiDirect({
      contents: 'Halo kedua',
      apiKey: 'AIzaSyProxyDisabledKey12345',
    });
    assert.equal(second, '{"result":"ok"}');
    assert.equal(calledEndpoints.filter((u) => u.includes(':generateContent')).length, 0);
    assert.equal(calledEndpoints.filter((u) => u.includes(':streamGenerateContent')).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    clearDirectGeminiTrackersForTesting();
  }
});

test('directGenerateCreatorBrief prioritizes streamGenerateContent and succeeds when generateContent is disabled', async () => {
  const originalFetch = globalThis.fetch;
  const calledEndpoints: string[] = [];
  clearDirectGeminiTrackersForTesting();

  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calledEndpoints.push(url);
      if (url.includes(':generateContent')) {
        return new Response(
          JSON.stringify({
            error: {
              message:
                'Failed to call the Gemini API: PROXY_GENERATION_DISABLED: generateContent is not supported',
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return createSseStreamResponse([
        { candidates: [{ content: { parts: [{ thought: true, text: 'Analysing creator brief...' }] } }] },
        {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      topicAndCore: {
                        mainTopic: 'Tips Produktivitas Pagi',
                        workingTitle: 'Cara Fokus Kerja Tanpa Distraksi',
                        coreMessage: 'Mulai hari dengan satu target utama',
                      },
                      keyPoints: {
                        points: ['Tentukan 1 prioritas utama', 'Matikan notifikasi 45 menit'],
                      },
                      targetAudience: {
                        ageRange: '22-35 tahun',
                        audienceSituation: 'Pekerja remote & kreator',
                      },
                      categoryAndNiche: {
                        category: 'Produktivitas',
                        contentType: 'Edukasi',
                      },
                    }),
                  },
                ],
              },
            },
          ],
        },
      ]);
    }) as typeof fetch;

    const { brief } = await directGenerateCreatorBrief({
      sources: [
        {
          id: 'src-1',
          type: 'text',
          sourceName: 'Catatan Ide',
          extractedContent: 'Tips kerja fokus pagi hari tanpa distraksi notifikasi.',
          status: 'success',
          createdAt: Date.now(),
        },
      ],
      combinedContext: 'Tips kerja fokus pagi hari tanpa distraksi notifikasi.',
      apiKey: 'AIzaSyCreatorStreamFirstKey123',
    });

    assert.equal(brief.topicAndCore.mainTopic, 'Tips Produktivitas Pagi');
    assert.equal(calledEndpoints.filter((u) => u.includes(':generateContent')).length, 0);
    assert.equal(calledEndpoints.filter((u) => u.includes(':streamGenerateContent')).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    clearDirectGeminiTrackersForTesting();
  }
});

test('formatAppError formats proxy-disabled, timeout, network, and fallback messages consistently', () => {
  assert.match(
    formatAppError(new Error('PROXY_GENERATION_DISABLED: generateContent is not supported'), 'Fallback'),
    /PROXY_GENERATION_DISABLED/
  );
  const abortErr = new Error('aborted');
  abortErr.name = 'AbortError';
  assert.match(formatAppError(abortErr, 'Fallback'), /melebihi batas waktu/);
  assert.match(formatAppError(new Error('HTTP 504 Gateway timeout'), 'Fallback'), /melebihi batas waktu/);
  assert.match(formatAppError(new Error('Failed to fetch'), 'Fallback'), /Koneksi ke server terputus/);
  assert.equal(formatAppError(new Error('Custom error'), 'Fallback'), 'Custom error');
  assert.equal(formatAppError({}, 'Fallback message'), 'Fallback message');
});

test('isSpeechMetadataUnsupportedError detects all speech metadata rejection phrasings', () => {
  assert.equal(
    isSpeechMetadataUnsupportedError(new Error('Speech metadata is not supported for this model.')),
    true
  );
  assert.equal(
    isSpeechMetadataUnsupportedError(new Error('Unknown field speechMetadata on Part')),
    true
  );
  assert.equal(
    isSpeechMetadataUnsupportedError(new Error('Invalid argument: speech_metadata not allowed')),
    true
  );
  assert.equal(
    isSpeechMetadataUnsupportedError(new Error('RESOURCE_EXHAUSTED: quota exceeded')),
    false
  );
});

test('testBackendConnection respects explicit supportsClipcut=false and hasFfmpeg=false', async () => {
  const originalFetch = globalThis.fetch;
  try {
    setupMockWindow({ isNative: false });
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: 'ok',
          supportsVoiceOver: true,
          hasFfmpeg: false,
          hasFfprobe: false,
          supportsClipcut: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const ping = await testBackendConnection('https://cloud.example.com');
    assert.equal(ping.ok, true);
    assert.equal(ping.hasFfmpeg, false);
    assert.equal(ping.hasFfprobe, false);
    assert.equal(ping.supportsClipcut, false);
  } finally {
    globalThis.fetch = originalFetch;
    cleanupMockWindow();
  }
});

test('clipcutLocalMode runtime fallback activates isLocalClipcutMode and resets cleanly', () => {
  try {
    setupMockWindow({ isNative: false });
    setRuntimeLocalFallback(null);
    assert.equal(isLocalClipcutMode(), false);

    setRuntimeLocalFallback('Server tanpa FFmpeg');
    assert.equal(isLocalClipcutMode(), true);
    assert.equal(getRuntimeLocalFallbackReason(), 'Server tanpa FFmpeg');

    setForceLocalClipcutMode(false);
    assert.equal(isLocalClipcutMode(), false);
    assert.equal(getRuntimeLocalFallbackReason(), null);

    assert.equal(isFfmpegMissingError({ code: 'FFMPEG_NOT_AVAILABLE' }), true);
    assert.equal(isFfmpegMissingError({ status: 503, message: 'Service unavailable' }), true);
    assert.equal(isFfmpegMissingError(new Error('spawn ffmpeg ENOENT')), true);
    assert.equal(isFfmpegMissingError(new Error('Invalid video frame')), false);
  } finally {
    setRuntimeLocalFallback(null);
    cleanupMockWindow();
  }
});
