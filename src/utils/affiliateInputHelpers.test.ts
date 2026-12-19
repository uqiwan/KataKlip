import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AFFILIATE_TEXT_TEMPLATES,
  appendAffiliateTextTemplate,
  detectMarketplaceFromUrl,
  getAffiliateScanReadiness,
} from './affiliateInputHelpers.ts';

test('detectMarketplaceFromUrl identifies Indonesian e-commerce platforms accurately', () => {
  const shopee = detectMarketplaceFromUrl('https://id.shp.ee/abc123');
  assert.equal(shopee?.platform, 'Shopee');
  assert.equal(shopee?.isRecognized, true);

  const tiktok = detectMarketplaceFromUrl('https://vt.tiktok.com/ZS12345/');
  assert.equal(tiktok?.platform, 'TikTok Shop');
  assert.equal(tiktok?.isRecognized, true);

  const tokped = detectMarketplaceFromUrl('https://www.tokopedia.com/tokoku/serum-wajah');
  assert.equal(tokped?.platform, 'Tokopedia');
  assert.equal(tokped?.isRecognized, true);

  const lazada = detectMarketplaceFromUrl('https://s.lazada.co.id/s.xyz');
  assert.equal(lazada?.platform, 'Lazada');
  assert.equal(lazada?.isRecognized, true);

  assert.equal(detectMarketplaceFromUrl('   '), null);
});

test('appendAffiliateTextTemplate fills empty text and appends cleanly to existing text', () => {
  const tpl = AFFILIATE_TEXT_TEMPLATES[0].content;
  assert.equal(appendAffiliateTextTemplate('', tpl), tpl);
  assert.equal(appendAffiliateTextTemplate('Serum Vitamin C 20ml', tpl), `Serum Vitamin C 20ml\n\n${tpl}`);
});

test('getAffiliateScanReadiness summarizes empty and ready states per tab', () => {
  assert.deepEqual(
    getAffiliateScanReadiness({
      activeTab: 'images',
      imageCount: 0,
      productUrl: '',
      textDescription: '',
    }),
    {
      isReady: false,
      message: 'Tambahkan minimal 1 foto produk untuk memulai scan.',
    }
  );

  assert.deepEqual(
    getAffiliateScanReadiness({
      activeTab: 'url',
      imageCount: 0,
      productUrl: 'https://id.shp.ee/promo',
      textDescription: '',
    }),
    {
      isReady: true,
      message: 'Siap memindai tautan Shopee',
    }
  );

  assert.deepEqual(
    getAffiliateScanReadiness({
      activeTab: 'mixed',
      imageCount: 2,
      productUrl: 'https://tokopedia.link/xyz',
      textDescription: 'Diskon 50%',
    }),
    {
      isReady: true,
      message: 'Siap memindai gabungan: 2 foto · link Tokopedia · catatan teks',
    }
  );
});
