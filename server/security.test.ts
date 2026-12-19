import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import {
  extractEcommerceFromUrl,
  isPrivateOrRestrictedIp,
  validateSafeUrl,
} from './ssrf.ts';
import {
  clearCreatorUrlCacheForTesting,
  extractCreatorUrlSource,
  isSocialOrVideoPlatform,
} from './creatorExtractor.ts';
import {
  clearInboundWebhookEventsForTesting,
  getInboundWebhookEvents,
  normalizeWebhookChannelToken,
  recordInboundWebhookEvent,
} from './focusFlow.ts';
import {
  evaluateCorsRequest,
  hasDomainSuffix,
  isAllowedCorsOrigin,
  readBoundedResponseText,
  sanitizeServerErrorText,
} from './securityUtils.ts';
import JSZip from 'jszip';
import { extractCreatorFileSource } from './creatorExtractor.ts';
import {
  getGeminiClient,
  resolveEffectiveClipcutApiKeys,
  runWithClipcutGeminiKey,
} from './clipcut/services/gemini_client.ts';

test('isPrivateOrRestrictedIp blocks loopback, CGNAT, benchmarking, 0/8, and NAT64 while allowing public IPs', () => {
  assert.equal(isPrivateOrRestrictedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrRestrictedIp('0.1.2.3'), true);
  assert.equal(isPrivateOrRestrictedIp('100.64.0.1'), true);
  assert.equal(isPrivateOrRestrictedIp('100.127.255.254'), true);
  assert.equal(isPrivateOrRestrictedIp('192.0.0.1'), true);
  assert.equal(isPrivateOrRestrictedIp('198.18.0.1'), true);
  assert.equal(isPrivateOrRestrictedIp('198.19.255.1'), true);
  assert.equal(isPrivateOrRestrictedIp('64:ff9b::192.0.2.1'), true);
  assert.equal(isPrivateOrRestrictedIp('::ffff:100.64.1.1'), true);

  assert.equal(isPrivateOrRestrictedIp('93.184.216.34'), false);
  assert.equal(isPrivateOrRestrictedIp('100.63.255.254'), false);
  assert.equal(isPrivateOrRestrictedIp('100.128.0.1'), false);
  assert.equal(isPrivateOrRestrictedIp('198.20.0.1'), false);
});

test('strict domain matching blocks hostname spoofing on social and ecommerce extractors', async () => {
  assert.equal(hasDomainSuffix('www.youtube.com', 'youtube.com'), true);
  assert.equal(hasDomainSuffix('youtube.com.attacker.test', 'youtube.com'), false);

  const legitYt = isSocialOrVideoPlatform('m.youtube.com');
  assert.equal(legitYt.isYouTube, true);

  const spoofYt = isSocialOrVideoPlatform('youtube.com.attacker.test');
  assert.equal(spoofYt.isYouTube, false);
  assert.equal(spoofYt.platform, 'Web');

  const spoofShopee = extractEcommerceFromUrl(
    new URL('https://s.shopee.co.id.attacker.test/produk-keren-i.123.456')
  );
  assert.equal(spoofShopee.platform, 'Umum');

  const legitShopee = extractEcommerceFromUrl(
    new URL('https://shopee.co.id/Lampu-LED-i.12345.67890')
  );
  assert.equal(legitShopee.platform, 'Shopee');
  assert.equal(legitShopee.productTitle, 'Lampu LED');

  await assert.rejects(() => validateSafeUrl('https://service.local/secret'));
});

test('sanitizeServerErrorText redacts query tokens, Bearer headers, and Google keys', () => {
  const raw =
    'Request failed at https://graph.facebook.com/v20.0/123?access_token=secret_ig_tok_999&key=AIzaSyDummyKey1234567890 Header Bearer superSecretBearerToken123 and ya29.oauthTokenSample123';
  const sanitized = sanitizeServerErrorText(raw);

  assert.equal(sanitized.includes('secret_ig_tok_999'), false);
  assert.equal(sanitized.includes('AIzaSyDummyKey1234567890'), false);
  assert.equal(sanitized.includes('superSecretBearerToken123'), false);
  assert.equal(sanitized.includes('ya29.oauthTokenSample123'), false);
  assert.ok(sanitized.includes('[REDACTED]'));
  assert.ok(sanitized.includes('Bearer [REDACTED_TOKEN]'));
});

test('readBoundedResponseText caps oversized streamed bodies without reading unbounded data', async () => {
  const bigChunk = new Uint8Array(6000).fill(65); // 'A'
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bigChunk);
      controller.enqueue(bigChunk);
      controller.close();
    },
  });
  const res = new Response(stream);
  const text = await readBoundedResponseText(res, 4096);
  assert.equal(text.length, 4096);
});

test('extractCreatorUrlSource uses manual redirects on YouTube fetch and blocks redirect to internal IP', async (t) => {
  clearCreatorUrlCacheForTesting();
  const originalFetch = globalThis.fetch;
  let requestedUrls: string[] = [];

  t.mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = String(input);
    requestedUrls.push(urlStr);
    assert.equal(init?.redirect, 'manual');
    if (urlStr.includes('/oembed')) {
      return new Response('not found', { status: 404 });
    }
    return new Response(null, {
      status: 302,
      headers: { location: 'http://127.0.0.1/internal-metadata' },
    });
  }) as typeof fetch;

  try {
    const result = await extractCreatorUrlSource({
      rawUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
    assert.equal(result.status, 'error');
    assert.equal(
      requestedUrls.some((u) => u.includes('127.0.0.1')),
      false
    );
  } finally {
    globalThis.fetch = originalFetch;
    clearCreatorUrlCacheForTesting();
  }
});

test('FocusFlow webhook channels isolate events strictly per valid channel token', () => {
  clearInboundWebhookEventsForTesting();
  try {
    assert.equal(normalizeWebhookChannelToken('short'), '');
    assert.equal(normalizeWebhookChannelToken('channel_alpha_12345678'), 'channel_alpha_12345678');

    recordInboundWebhookEvent(
      {
        schedule_id: 'sch_1',
        content_id: 'cnt_1',
        product_title: 'Produk Alpha',
        analytics_integration: { platform: 'tiktok', metrics: { views: 1200, engagement_rate: 5.5 } },
      },
      'channel_alpha_12345678'
    );

    recordInboundWebhookEvent(
      {
        schedule_id: 'sch_2',
        content_id: 'cnt_2',
        product_title: 'Produk Beta',
        analytics_integration: { platform: 'youtube', metrics: { views: 9800, engagement_rate: 7.2 } },
      },
      'channel_beta_987654321'
    );

    const alphaEvents = getInboundWebhookEvents('channel_alpha_12345678');
    const betaEvents = getInboundWebhookEvents('channel_beta_987654321');

    assert.equal(alphaEvents.length, 1);
    assert.equal(alphaEvents[0].product_title, 'Produk Alpha');
    assert.equal(betaEvents.length, 1);
    assert.equal(betaEvents[0].product_title, 'Produk Beta');
    assert.deepEqual(getInboundWebhookEvents(''), []);
    assert.deepEqual(getInboundWebhookEvents('invalid_short'), []);
  } finally {
    clearInboundWebhookEventsForTesting();
  }
});

test('CORS policy rejects untrusted origins without wildcard fallback while allowing Capacitor and local hosts', () => {
  assert.equal(isAllowedCorsOrigin('capacitor://localhost'), true);
  assert.equal(isAllowedCorsOrigin('http://localhost:3000'), true);
  assert.equal(isAllowedCorsOrigin('https://192.168.1.24:3000'), true);
  assert.equal(isAllowedCorsOrigin('https://app.example.com', 'https://app.example.com'), true);

  assert.equal(isAllowedCorsOrigin('https://evil.attacker.example'), false);

  const rejected = evaluateCorsRequest('https://evil.attacker.example');
  assert.equal(rejected.hasOrigin, true);
  assert.equal(rejected.allowedOrigin, null);
  assert.equal(rejected.rejectedOrigin, true);

  const noOrigin = evaluateCorsRequest(undefined);
  assert.equal(noOrigin.hasOrigin, false);
  assert.equal(noOrigin.allowedOrigin, null);
  assert.equal(noOrigin.rejectedOrigin, false);
});

test('extractCreatorFileSource parses CSV and XLSX safely without xlsx SheetJS dependency', async () => {
  const csvRes = await extractCreatorFileSource({
    fileName: 'produk.csv',
    base64Data: Buffer.from('Produk,Harga\n"Serum, Gold",99000\n', 'utf8').toString('base64'),
  });
  assert.equal(csvRes.status, 'success');
  assert.ok(csvRes.extractedContent.includes('Produk: Serum, Gold'));
  assert.ok(csvRes.extractedContent.includes('Harga: 99000'));

  const zip = new JSZip();
  zip.file(
    'xl/sharedStrings.xml',
    '<?xml version="1.0" encoding="UTF-8"?><sst><si><t>Judul</t></si><si><t>Hook</t></si><si><t>Serum Glow</t></si><si><t>Auto glow!</t></si></sst>'
  );
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8"?><workbook><sheets><sheet name="Konten" sheetId="1" r:id="rId1"/></sheets></workbook>'
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
  );
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row></sheetData></worksheet>'
  );
  const xlsxBuf = await zip.generateAsync({ type: 'nodebuffer' });
  const xlsxRes = await extractCreatorFileSource({
    fileName: 'plan.xlsx',
    base64Data: xlsxBuf.toString('base64'),
  });
  assert.equal(xlsxRes.status, 'success');
  assert.ok(xlsxRes.extractedContent.includes('Judul: Serum Glow'));
  assert.ok(xlsxRes.extractedContent.includes('Hook: Auto glow!'));

  const xlsRes = await extractCreatorFileSource({
    fileName: 'legacy.xls',
    base64Data: Buffer.from('binary-xls').toString('base64'),
  });
  assert.equal(xlsRes.status, 'error');
  assert.ok((xlsRes.errorMessage || '').includes('.xlsx'));
});

test('runWithClipcutGeminiKey isolates API keys and cached clients across concurrent requests', async () => {
  const [resA, resB] = await Promise.all([
    runWithClipcutGeminiKey('AIzaSyTestKeyAlpha111,AIzaSyTestKeyAlpha222', async () => {
      await new Promise((r) => setTimeout(r, 15));
      const keys = resolveEffectiveClipcutApiKeys();
      const client = getGeminiClient();
      return { keys, sameInstance: client === getGeminiClient() };
    }),
    runWithClipcutGeminiKey('AIzaSyTestKeyBeta999', async () => {
      await new Promise((r) => setTimeout(r, 5));
      const keys = resolveEffectiveClipcutApiKeys();
      const client = getGeminiClient();
      return { keys, sameInstance: client === getGeminiClient() };
    }),
  ]);

  assert.equal(resA.keys[0], 'AIzaSyTestKeyAlpha111');
  assert.equal(resA.keys[1], 'AIzaSyTestKeyAlpha222');
  assert.equal(resA.sameInstance, true);
  assert.equal(resB.keys[0], 'AIzaSyTestKeyBeta999');
  assert.equal(resB.sameInstance, true);
});

