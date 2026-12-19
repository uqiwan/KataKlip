/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type InputTabMode = 'images' | 'url' | 'text' | 'mixed';

export interface DetectedMarketplaceInfo {
  platform: string;
  label: string;
  isRecognized: boolean;
}

export interface AffiliateQuickTemplate {
  id: string;
  label: string;
  content: string;
}

export const AFFILIATE_TEXT_TEMPLATES: readonly AffiliateQuickTemplate[] = [
  {
    id: 'product-promo',
    label: '+ Produk & Promo',
    content: [
      'Nama produk: ',
      'Harga / promo aktif: ',
      'Keunggulan utama: ',
      'Target pembeli: ',
    ].join('\n'),
  },
  {
    id: 'problem-solution',
    label: '+ Masalah & Solusi',
    content: [
      'Masalah yang diselesaikan: ',
      'Manfaat setelah pakai: ',
      'Bahan / spesifikasi unggulan: ',
      'Catatan ulasan pembeli: ',
    ].join('\n'),
  },
] as const;

export function detectMarketplaceFromUrl(rawUrl: string): DetectedMarketplaceInfo | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();

  if (/(^|[./])(shopee|shp\.ee)/i.test(lower)) {
    return {
      platform: 'Shopee',
      label: 'Terdeteksi: Tautan Shopee — siap dipindai',
      isRecognized: true,
    };
  }
  if (/(^|[./])(tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com)/i.test(lower)) {
    return {
      platform: 'TikTok Shop',
      label: 'Terdeteksi: Tautan TikTok Shop — siap dipindai',
      isRecognized: true,
    };
  }
  if (/(^|[./])(tokopedia\.com|tokopedia\.link)/i.test(lower)) {
    return {
      platform: 'Tokopedia',
      label: 'Terdeteksi: Tautan Tokopedia — siap dipindai',
      isRecognized: true,
    };
  }
  if (/(^|[./])(lazada|lzd\.co)/i.test(lower)) {
    return {
      platform: 'Lazada',
      label: 'Terdeteksi: Tautan Lazada — siap dipindai',
      isRecognized: true,
    };
  }
  if (/(^|[./])(blibli\.com|blibli\.app)/i.test(lower)) {
    return {
      platform: 'Blibli',
      label: 'Terdeteksi: Tautan Blibli — siap dipindai',
      isRecognized: true,
    };
  }

  const looksLikeUrl = /^https?:\/\/[^\s]+/i.test(trimmed) || /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed);
  if (looksLikeUrl) {
    return {
      platform: 'Tautan Produk',
      label: 'Tautan produk siap dipindai',
      isRecognized: false,
    };
  }

  return {
    platform: 'Tautan',
    label: 'Pastikan tautan diawali https:// agar pemindaian optimal',
    isRecognized: false,
  };
}

export function appendAffiliateTextTemplate(currentText: string, templateContent: string): string {
  const trimmed = currentText.trim();
  if (!trimmed) {
    return templateContent;
  }
  return `${currentText.replace(/\s+$/, '')}\n\n${templateContent}`;
}

export function getAffiliateScanReadiness(params: {
  activeTab: InputTabMode;
  imageCount: number;
  productUrl: string;
  textDescription: string;
}): { isReady: boolean; message: string } {
  const { activeTab, imageCount, productUrl, textDescription } = params;
  const hasUrl = productUrl.trim().length > 0;
  const textLen = textDescription.trim().length;
  const hasText = textLen > 0;
  const detected = hasUrl ? detectMarketplaceFromUrl(productUrl) : null;

  if (activeTab === 'images') {
    if (imageCount > 0) {
      return {
        isReady: true,
        message: `Siap memindai ${imageCount} foto produk`,
      };
    }
    return {
      isReady: false,
      message: 'Tambahkan minimal 1 foto produk untuk memulai scan.',
    };
  }

  if (activeTab === 'url') {
    if (hasUrl) {
      const targetName =
        detected && detected.isRecognized ? `tautan ${detected.platform}` : 'tautan produk';
      return {
        isReady: true,
        message: `Siap memindai ${targetName}`,
      };
    }
    return {
      isReady: false,
      message: 'Tempel atau ketik tautan produk marketplace untuk memulai scan.',
    };
  }

  if (activeTab === 'text') {
    if (hasText) {
      return {
        isReady: true,
        message: `Siap memindai deskripsi produk (${textLen.toLocaleString('id-ID')} karakter)`,
      };
    }
    return {
      isReady: false,
      message: 'Isi deskripsi produk atau gunakan template cepat untuk memulai.',
    };
  }

  const parts: string[] = [];
  if (imageCount > 0) parts.push(`${imageCount} foto`);
  if (hasUrl) {
    parts.push(
      detected && detected.isRecognized ? `link ${detected.platform}` : 'link produk'
    );
  }
  if (hasText) parts.push('catatan teks');

  if (parts.length > 0) {
    return {
      isReady: true,
      message: `Siap memindai gabungan: ${parts.join(' · ')}`,
    };
  }

  return {
    isReady: false,
    message: 'Lengkapi minimal 1 sumber (foto, link, atau catatan) untuk memulai.',
  };
}
