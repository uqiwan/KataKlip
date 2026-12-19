/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import path from 'node:path';
import * as cheerio from 'cheerio';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { validateSafeUrl } from './ssrf.ts';
import { hasDomainSuffix, readBoundedResponseText } from './securityUtils.ts';
import { callGeminiTextPreferStream } from './gemini.ts';
import { isGeminiProxyDisabledError } from '../src/utils/apiKeys.ts';
import { cleanJsonString } from '../src/utils/scriptHelpers.ts';
import type { CreatorInputStatus, CreatorUrlRefType } from '../src/types/creator.ts';

export interface CreatorUrlExtractionResult {
  status: CreatorInputStatus;
  sourceName: string;
  extractedContent: string;
  platform: string;
  extractionMethod: string;
  limitations?: string;
  errorMessage?: string;
}

export interface CreatorFileExtractionResult {
  status: CreatorInputStatus;
  sourceName: string;
  extractedContent: string;
  fileType: string;
  extractionMethod: string;
  limitations?: string;
  errorMessage?: string;
}

const MAX_EXTRACTED_CHARS = 35000;

function truncateExtractedText(text: string, maxChars = MAX_EXTRACTED_CHARS): { text: string; truncated: boolean } {
  const cleaned = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (cleaned.length <= maxChars) {
    return { text: cleaned, truncated: false };
  }
  return {
    text: `${cleaned.slice(0, maxChars)}\n\n[... sebagian teks dipotong karena melebihi batas panjang analisis ...]`,
    truncated: true,
  };
}

export function isSocialOrVideoPlatform(hostname: string): { isYouTube: boolean; isSocial: boolean; platform: string } {
  const host = hostname.toLowerCase();
  if (
    hasDomainSuffix(host, 'youtube.com') ||
    hasDomainSuffix(host, 'youtu.be') ||
    hasDomainSuffix(host, 'youtube-nocookie.com')
  ) {
    return { isYouTube: true, isSocial: false, platform: 'YouTube' };
  }
  if (hasDomainSuffix(host, 'tiktok.com')) {
    return { isYouTube: false, isSocial: true, platform: 'TikTok' };
  }
  if (hasDomainSuffix(host, 'instagram.com')) {
    return { isYouTube: false, isSocial: true, platform: 'Instagram' };
  }
  if (hasDomainSuffix(host, 'facebook.com') || hasDomainSuffix(host, 'fb.watch')) {
    return { isYouTube: false, isSocial: true, platform: 'Facebook' };
  }
  if (hasDomainSuffix(host, 'twitter.com') || hasDomainSuffix(host, 'x.com')) {
    return { isYouTube: false, isSocial: true, platform: 'X / Twitter' };
  }
  if (hasDomainSuffix(host, 'threads.net')) {
    return { isYouTube: false, isSocial: true, platform: 'Threads' };
  }
  return { isYouTube: false, isSocial: false, platform: 'Web' };
}

function looksLikeLoginOrBotGate(html: string, title: string): boolean {
  const lower = `${title} ${html.slice(0, 4000)}`.toLowerCase();
  return (
    lower.includes('just a moment...') ||
    lower.includes('attention required! | cloudflare') ||
    lower.includes('enable javascript and cookies') ||
    lower.includes('please log in to continue') ||
    lower.includes('sign in to continue') ||
    lower.includes('masuk ke akun') ||
    lower.includes('captcha')
  );
}

const CREATOR_URL_CACHE_TTL_MS = 5 * 60 * 1000;
const CREATOR_URL_CACHE_MAX_ENTRIES = 60;
const creatorUrlCache = new Map<string, { expiresAt: number; result: CreatorUrlExtractionResult }>();

export function clearCreatorUrlCacheForTesting(): void {
  creatorUrlCache.clear();
}

function getCachedCreatorUrl(key: string): CreatorUrlExtractionResult | null {
  const entry = creatorUrlCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    creatorUrlCache.delete(key);
    return null;
  }
  return { ...entry.result };
}

function setCachedCreatorUrl(key: string, result: CreatorUrlExtractionResult): void {
  if (result.status === 'error') return;
  if (creatorUrlCache.size >= CREATOR_URL_CACHE_MAX_ENTRIES) {
    const oldestKey = creatorUrlCache.keys().next().value;
    if (oldestKey) creatorUrlCache.delete(oldestKey);
  }
  creatorUrlCache.set(key, {
    expiresAt: Date.now() + CREATOR_URL_CACHE_TTL_MS,
    result: { ...result },
  });
}

function createCombinedAbortSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    const timeoutErr: any = new Error('Fetch timeout');
    timeoutErr.name = 'TimeoutError';
    controller.abort(timeoutErr);
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

/**
 * Extracts article/webpage or honest metadata from a validated external URL.
 */
export async function extractCreatorUrlSource(params: {
  rawUrl: string;
  urlRefType?: CreatorUrlRefType;
  signal?: AbortSignal;
}): Promise<CreatorUrlExtractionResult> {
  if (params.signal?.aborted) {
    const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const raw = (params.rawUrl || '').trim();
  if (!raw || raw.length > 2048) {
    return {
      status: 'error',
      sourceName: raw.slice(0, 120) || 'URL Tidak Valid',
      extractedContent: '',
      platform: 'Web',
      extractionMethod: 'url_validation',
      errorMessage: 'URL kosong atau melebihi batas panjang maksimum 2.048 karakter.',
    };
  }
  const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;

  let parsedUrl: URL;
  try {
    parsedUrl = await validateSafeUrl(normalized);
  } catch (err: any) {
    return {
      status: 'error',
      sourceName: raw || 'URL Tidak Valid',
      extractedContent: '',
      platform: 'Web',
      extractionMethod: 'url_validation',
      errorMessage: err?.message || 'URL tidak valid atau tidak diizinkan.',
    };
  }

  const cacheKey = `${parsedUrl.toString()}|${params.urlRefType || ''}`;
  const cachedResult = getCachedCreatorUrl(cacheKey);
  if (cachedResult) {
    return cachedResult;
  }

  const platformInfo = isSocialOrVideoPlatform(parsedUrl.hostname);

  // Special honest handling for YouTube URLs: oEmbed + HTML metadata (never claim full transcript)
  if (platformInfo.isYouTube) {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(parsedUrl.toString())}&format=json`;
      const oembedAbort = createCombinedAbortSignal(8000, params.signal);
      let oembedRes: globalThis.Response;
      try {
        oembedRes = await fetch(oembedUrl, {
          redirect: 'manual',
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GagaswaraCreatorBot/1.0)' },
          signal: oembedAbort.signal,
        });
      } finally {
        oembedAbort.cleanup();
      }

      let ytTitle = '';
      let ytAuthor = '';
      if (oembedRes.ok) {
        const oembed = (await oembedRes.json().catch(() => null)) as any;
        ytTitle = oembed?.title || '';
        ytAuthor = oembed?.author_name || '';
      }

      let ytDesc = '';
      const pageAbort = createCombinedAbortSignal(8000, params.signal);
      try {
        let currentYtUrl = parsedUrl.toString();
        let pageRes: globalThis.Response | null = null;
        for (let hop = 0; hop < 3; hop++) {
          pageRes = await fetch(currentYtUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
              'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
            },
            signal: pageAbort.signal,
          });
          if (pageRes.status >= 300 && pageRes.status < 400) {
            const loc = pageRes.headers.get('location');
            if (!loc) break;
            const nextYtUrl = new URL(loc, currentYtUrl).toString();
            await validateSafeUrl(nextYtUrl);
            currentYtUrl = nextYtUrl;
            continue;
          }
          break;
        }
        if (pageRes?.ok) {
          const html = await readBoundedResponseText(pageRes, 1_500_000);
          const $ = cheerio.load(html);
          if (!ytTitle) {
            ytTitle = $('meta[property="og:title"]').attr('content') || $('title').text().trim() || '';
          }
          ytDesc =
            $('meta[property="og:description"]').attr('content') ||
            $('meta[name="description"]').attr('content') ||
            '';
        }
      } catch (pageErr: any) {
        if (params.signal?.aborted) throw pageErr;
        // optional page meta fetch
      } finally {
        pageAbort.cleanup();
      }

      if (ytTitle || ytDesc) {
        const parts = [
          ytTitle ? `Judul Video YouTube: ${ytTitle}` : '',
          ytAuthor ? `Channel / Kreator: ${ytAuthor}` : '',
          ytDesc ? `Deskripsi Singkat / Metadata: ${ytDesc}` : '',
        ].filter(Boolean);

        const ytResult: CreatorUrlExtractionResult = {
          status: 'attention',
          sourceName: ytTitle || parsedUrl.toString(),
          extractedContent: parts.join('\n'),
          platform: 'YouTube',
          extractionMethod: 'youtube_metadata_only',
          limitations:
            'Sistem hanya berhasil mengambil judul dan metadata video YouTube (bukan isi transkrip penuh video). Untuk hasil skrip lebih akurat, tambahkan transkrip atau poin isi video melalui tab Teks.',
        };
        setCachedCreatorUrl(cacheKey, ytResult);
        return ytResult;
      }
    } catch (ytErr: any) {
      if (params.signal?.aborted) {
        const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      // fall through to generic error below
    }

    return {
      status: 'error',
      sourceName: parsedUrl.toString(),
      extractedContent: '',
      platform: 'YouTube',
      extractionMethod: 'youtube_metadata_only',
      errorMessage:
        'Video YouTube tidak dapat dibaca otomatis dari tautan ini. Silakan salin judul, deskripsi, atau transkrip video ke tab Teks.',
    };
  }

  // Generic HTTP fetch with SSRF validation on redirects
  try {
    let currentUrl = parsedUrl.toString();
    let response: globalThis.Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      const fetchAbort = createCombinedAbortSignal(12000, params.signal);
      try {
        response = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
            'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          },
          signal: fetchAbort.signal,
        });
      } finally {
        fetchAbort.cleanup();
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) break;
        const nextUrl = new URL(location, currentUrl).toString();
        await validateSafeUrl(nextUrl);
        currentUrl = nextUrl;
        continue;
      }
      break;
    }

    if (!response) {
      return {
        status: 'error',
        sourceName: parsedUrl.toString(),
        extractedContent: '',
        platform: platformInfo.platform,
        extractionMethod: 'http_fetch',
        errorMessage: 'Tidak menerima respons dari halaman web tersebut.',
      };
    }

    if (response.status === 401 || response.status === 403 || response.status === 429) {
      return {
        status: 'error',
        sourceName: parsedUrl.toString(),
        extractedContent: '',
        platform: platformInfo.platform,
        extractionMethod: 'http_fetch',
        errorMessage: `Halaman web ini memiliki proteksi akses atau membutuhkan login (kode ${response.status}). Salin isi teks atau artikelnya langsung ke tab Teks.`,
      };
    }

    if (!response.ok) {
      return {
        status: 'error',
        sourceName: parsedUrl.toString(),
        extractedContent: '',
        platform: platformInfo.platform,
        extractionMethod: 'http_fetch',
        errorMessage: `Gagal membuka halaman web (kode status ${response.status}). Pastikan tautan publik dan dapat diakses.`,
      };
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const rawBody = await readBoundedResponseText(response, 1_500_000);

    if (contentType.includes('text/plain')) {
      const { text, truncated } = truncateExtractedText(rawBody);
      const plainResult: CreatorUrlExtractionResult = {
        status: 'success',
        sourceName: parsedUrl.hostname + parsedUrl.pathname,
        extractedContent: text,
        platform: platformInfo.platform,
        extractionMethod: 'plain_text_fetch',
        limitations: truncated ? 'Teks sangat panjang dan dipotong ke batas aman analisis.' : undefined,
      };
      setCachedCreatorUrl(cacheKey, plainResult);
      return plainResult;
    }

    const $ = cheerio.load(rawBody);
    const pageTitle =
      $('meta[property="og:title"]').attr('content')?.trim() ||
      $('title').text().trim() ||
      parsedUrl.hostname;
    const metaDesc =
      $('meta[property="og:description"]').attr('content')?.trim() ||
      $('meta[name="description"]').attr('content')?.trim() ||
      '';

    if (looksLikeLoginOrBotGate(rawBody, pageTitle)) {
      return {
        status: 'error',
        sourceName: pageTitle || parsedUrl.toString(),
        extractedContent: '',
        platform: platformInfo.platform,
        extractionMethod: 'html_parse',
        errorMessage:
          'Situs ini memerlukan login atau dilindungi anti-bot sehingga kontennya tidak bisa dibaca otomatis. Salin teksnya langsung ke tab Teks.',
      };
    }

    if (platformInfo.isSocial) {
      const socialContent = [
        pageTitle ? `Judul / Akun (${platformInfo.platform}): ${pageTitle}` : '',
        metaDesc ? `Caption / Metadata: ${metaDesc}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      if (!socialContent.trim()) {
        return {
          status: 'error',
          sourceName: parsedUrl.toString(),
          extractedContent: '',
          platform: platformInfo.platform,
          extractionMethod: 'social_metadata_only',
          errorMessage: `Postingan ${platformInfo.platform} tidak dapat dibaca otomatis karena pembatasan akses platform. Salin caption atau transkripnya ke tab Teks.`,
        };
      }

      const socialResult: CreatorUrlExtractionResult = {
        status: 'attention',
        sourceName: pageTitle || parsedUrl.toString(),
        extractedContent: socialContent,
        platform: platformInfo.platform,
        extractionMethod: 'social_metadata_only',
        limitations: `Hanya metadata dan cuplikan caption ${platformInfo.platform} yang berhasil dibaca, bukan isi video/komentar penuh. Tambahkan catatan/transkrip di tab Teks jika diperlukan.`,
      };
      setCachedCreatorUrl(cacheKey, socialResult);
      return socialResult;
    }

    // Remove noisy layout elements before extracting article content
    $('script, style, noscript, iframe, svg, nav, footer, header, aside, form').remove();

    const container = $('article').first().length
      ? $('article').first()
      : $('main').first().length
      ? $('main').first()
      : $('body');

    const blocks: string[] = [];
    container.find('h1, h2, h3, h4, p, li, blockquote').each((_idx, el) => {
      const txt = $(el).text().replace(/\s+/g, ' ').trim();
      if (txt.length >= 20) {
        blocks.push(txt);
      }
    });

    const uniqueBlocks = Array.from(new Set(blocks));
    const articleBody = uniqueBlocks.join('\n\n');
    const combined = [
      pageTitle ? `Judul Halaman: ${pageTitle}` : '',
      metaDesc && !articleBody.includes(metaDesc) ? `Ringkasan Meta: ${metaDesc}` : '',
      articleBody,
    ]
      .filter(Boolean)
      .join('\n\n');

    if (combined.trim().length < 40) {
      return {
        status: 'error',
        sourceName: pageTitle || parsedUrl.toString(),
        extractedContent: '',
        platform: platformInfo.platform,
        extractionMethod: 'html_parse',
        errorMessage:
          'Halaman berhasil dibuka tetapi tidak ditemukan konten teks artikel yang cukup (kemungkinan berbasis JavaScript penuh atau memerlukan login). Salin teksnya langsung ke tab Teks.',
      };
    }

    const { text, truncated } = truncateExtractedText(combined);
    const articleResult: CreatorUrlExtractionResult = {
      status: 'success',
      sourceName: pageTitle || parsedUrl.toString(),
      extractedContent: text,
      platform: platformInfo.platform,
      extractionMethod: 'article_html_parse',
      limitations: truncated ? 'Artikel sangat panjang dan dipotong ke batas aman analisis.' : undefined,
    };
    setCachedCreatorUrl(cacheKey, articleResult);
    return articleResult;
  } catch (err: any) {
    if (params.signal?.aborted || err?.name === 'AbortError') {
      const abortErr: any = new Error('REQUEST_ABORTED_BY_CLIENT');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    return {
      status: 'error',
      sourceName: parsedUrl.toString(),
      extractedContent: '',
      platform: platformInfo.platform,
      extractionMethod: 'http_fetch',
      errorMessage:
        err?.name === 'TimeoutError'
          ? 'Waktu muat halaman web habis (timeout). Coba lagi atau salin isi teksnya ke tab Teks.'
          : 'Halaman web tidak dapat diakses saat ini. Coba salin teksnya langsung ke tab Teks.',
    };
  }
}

async function extractPdfTextWithPdfJs(buffer: Buffer): Promise<{ text: string; pageCount: number }> {
  const pdfjsLib: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    disableWorker: true,
    useWorkerFetch: false,
    isEvalSupported: false,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const pageCount = doc.numPages || 0;
  const pages: string[] = [];

  for (let p = 1; p <= Math.min(pageCount, 80); p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const strings = (content.items || [])
      .map((item: any) => (typeof item?.str === 'string' ? item.str : ''))
      .filter(Boolean);
    const pageText = strings.join(' ').replace(/\s+/g, ' ').trim();
    if (pageText) {
      pages.push(`[Halaman ${p}]\n${pageText}`);
    }
  }

  return { text: pages.join('\n\n'), pageCount };
}

async function extractScannedPdfWithGeminiOcr(params: {
  base64Data: string;
  fileName: string;
  customApiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const response = await callGeminiTextPreferStream(
    {
      model: params.preferredModel,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'application/pdf',
              data: params.base64Data,
            },
          },
          {
            text: `Ekstrak seluruh teks yang terlihat pada dokumen PDF "${params.fileName}" secara akurat menggunakan OCR. Pertahankan angka, judul, poin, dan tabel penting. Kembalikan JSON {"extractedText": "...", "hasReadableText": true/false}. Jika halaman kosong atau tidak dapat dibaca sama sekali, set hasReadableText=false.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
      },
    },
    params.customApiKey,
    45000,
    undefined,
    undefined,
    params.signal
  );

  const raw = response.text || '';
  const cleaned = cleanJsonString(raw);
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && parsed.hasReadableText === false) {
      return '';
    }
    return String(parsed?.extractedText || '').trim();
  } catch {
    return raw.trim();
  }
}

async function extractPptxText(buffer: Buffer): Promise<{ text: string; slideCount: number }> {
  const zip = await JSZip.loadAsync(buffer);
  const slideEntries = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return na - nb;
    });

  if (slideEntries.length === 0) {
    throw new Error('NO_PPTX_SLIDES');
  }

  const slidesText: string[] = [];
  for (let i = 0; i < slideEntries.length; i++) {
    const entryName = slideEntries[i];
    const xml = await zip.files[entryName].async('text');
    const $ = cheerio.load(xml, { xmlMode: true });
    const texts: string[] = [];
    $('a\\:t, t').each((_idx, el) => {
      const t = $(el).text().trim();
      if (t) texts.push(t);
    });

    // Also inspect slide notes if present
    const slideNum = entryName.match(/slide(\d+)\.xml/i)?.[1];
    const notesKey = slideNum ? `ppt/notesSlides/notesSlide${slideNum}.xml` : '';
    const noteTexts: string[] = [];
    if (notesKey && zip.files[notesKey]) {
      const notesXml = await zip.files[notesKey].async('text');
      const $n = cheerio.load(notesXml, { xmlMode: true });
      $n('a\\:t, t').each((_idx, el) => {
        const t = $n(el).text().trim();
        if (t && !/^\d+$/.test(t)) noteTexts.push(t);
      });
    }

    if (texts.length > 0 || noteTexts.length > 0) {
      const slideLines = [`[Slide ${slideNum || i + 1}]`, texts.join(' ')];
      if (noteTexts.length > 0) {
        slideLines.push(`Catatan Presenter: ${noteTexts.join(' ')}`);
      }
      slidesText.push(slideLines.join('\n'));
    }
  }

  return {
    text: slidesText.join('\n\n'),
    slideCount: slideEntries.length,
  };
}

function parseCsvRows(csvText: string, maxRows = 250): string[][] {
  const normalized = csvText.replace(/^\uFEFF/, '');
  const firstLine = normalized.split(/\r?\n/, 1)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && normalized[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (rows.length >= maxRows) break;
    } else {
      cell += ch;
    }
  }

  if ((cell.length > 0 || row.length > 0) && rows.length < maxRows) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function columnLettersToIndex(colRef: string): number {
  let idx = 0;
  const upper = colRef.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    const code = upper.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
    }
  }
  return Math.max(0, idx - 1);
}

function formatSpreadsheetRows(sheetName: string, ext: string, rawRows: string[][]): string | null {
  const nonEmptyRows = rawRows.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim().length > 0)
  );
  if (nonEmptyRows.length === 0) return null;

  const headerRow = nonEmptyRows[0].map((c) => String(c ?? '').trim());
  const dataRows = nonEmptyRows.slice(1, 201);
  const formattedRows = dataRows.map((row, rIdx) => {
    const pairs = row
      .map((cell, colIdx) => {
        const val = String(cell ?? '').trim();
        if (!val) return null;
        const colName = headerRow[colIdx] || `Kolom ${colIdx + 1}`;
        return `${colName}: ${val}`;
      })
      .filter(Boolean);
    return `Baris ${rIdx + 1}: ${pairs.join(' | ')}`;
  });

  return `[Sheet: ${sheetName} (${ext.toUpperCase()})]\nHeader Kolom: ${headerRow.filter(Boolean).join(' | ') || '(Tanpa header)'}\n${formattedRows.join('\n')}`;
}

async function extractSpreadsheetText(
  buffer: Buffer,
  ext: string
): Promise<{ text: string; sheetCount: number }> {
  if (ext === 'csv') {
    const rows = parseCsvRows(buffer.toString('utf8'), 250);
    const formatted = formatSpreadsheetRows('CSV', 'csv', rows);
    if (!formatted) {
      throw new Error('File CSV tidak memiliki data tabel yang terbaca.');
    }
    return { text: formatted, sheetCount: 1 };
  }

  if (ext === 'xls') {
    throw new Error('LEGACY_XLS_BINARY');
  }

  const zip = await JSZip.loadAsync(buffer);
  const sharedStrings: string[] = [];
  if (zip.files['xl/sharedStrings.xml']) {
    const ssXml = await zip.files['xl/sharedStrings.xml'].async('text');
    const $ss = cheerio.load(ssXml, { xmlMode: true });
    $ss('si').each((_idx, si) => {
      const parts: string[] = [];
      $ss(si)
        .find('t')
        .each((_tIdx, tEl) => {
          parts.push($ss(tEl).text());
        });
      sharedStrings.push(parts.join(''));
    });
  }

  const relTargets = new Map<string, string>();
  if (zip.files['xl/_rels/workbook.xml.rels']) {
    const relXml = await zip.files['xl/_rels/workbook.xml.rels'].async('text');
    const $rel = cheerio.load(relXml, { xmlMode: true });
    $rel('Relationship').each((_idx, el) => {
      const id = ($rel(el).attr('Id') || '').trim();
      const target = ($rel(el).attr('Target') || '').replace(/^\/+/, '');
      if (id && target) {
        relTargets.set(id, target.startsWith('xl/') ? target : `xl/${target}`);
      }
    });
  }

  const sheetsToRead: Array<{ name: string; entry: string }> = [];
  if (zip.files['xl/workbook.xml']) {
    const wbXml = await zip.files['xl/workbook.xml'].async('text');
    const $wb = cheerio.load(wbXml, { xmlMode: true });
    $wb('sheet').each((_idx, el) => {
      const name = ($wb(el).attr('name') || `Sheet ${sheetsToRead.length + 1}`).trim();
      const rId = ($wb(el).attr('r:id') || $wb(el).attr('id') || '').trim();
      const entry = rId ? relTargets.get(rId) : undefined;
      if (entry && zip.files[entry]) {
        sheetsToRead.push({ name, entry });
      }
    });
  }

  if (sheetsToRead.length === 0) {
    const fallbackEntries = Object.keys(zip.files)
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n))
      .sort((a, b) => {
        const na = parseInt(a.match(/sheet(\d+)\.xml/i)?.[1] || '0', 10);
        const nb = parseInt(b.match(/sheet(\d+)\.xml/i)?.[1] || '0', 10);
        return na - nb;
      });
    for (let i = 0; i < fallbackEntries.length; i++) {
      sheetsToRead.push({ name: `Sheet ${i + 1}`, entry: fallbackEntries[i] });
    }
  }

  if (sheetsToRead.length === 0) {
    throw new Error('Spreadsheet tidak memiliki sheet.');
  }

  const sections: string[] = [];
  for (const sheetInfo of sheetsToRead.slice(0, 10)) {
    const xml = await zip.files[sheetInfo.entry].async('text');
    const $ = cheerio.load(xml, { xmlMode: true });
    const rows: string[][] = [];

    $('sheetData > row').each((_rIdx, rowEl) => {
      if (rows.length >= 250) return false;
      const cells: string[] = [];
      let nextSeqIdx = 0;

      $(rowEl)
        .children('c')
        .each((_cIdx, cellEl) => {
          const ref = ($(cellEl).attr('r') || '').trim();
          const colMatch = ref.match(/^([A-Za-z]+)\d+$/);
          const colIdx = colMatch ? columnLettersToIndex(colMatch[1]) : nextSeqIdx;
          const boundedCol = Math.min(80, Math.max(0, colIdx));
          nextSeqIdx = boundedCol + 1;

          const cellType = ($(cellEl).attr('t') || '').trim();
          let val = '';
          if (cellType === 's') {
            const idx = parseInt($(cellEl).children('v').text().trim(), 10);
            val = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
          } else if (cellType === 'inlineStr') {
            const parts: string[] = [];
            $(cellEl)
              .find('is t, t')
              .each((_tIdx, tEl) => {
                parts.push($(tEl).text());
              });
            val = parts.join('');
          } else if (cellType === 'b') {
            val = $(cellEl).children('v').text().trim() === '1' ? 'TRUE' : 'FALSE';
          } else {
            val = $(cellEl).children('v').text().trim();
          }
          cells[boundedCol] = val;
        });

      rows.push(cells);
      return;
    });

    const formatted = formatSpreadsheetRows(sheetInfo.name, ext, rows);
    if (formatted) sections.push(formatted);
  }

  return {
    text: sections.join('\n\n'),
    sheetCount: sheetsToRead.length,
  };
}

/**
 * Extracts readable text from TXT, CSV, XLS/XLSX, DOCX, PPTX/PPT, and PDF documents.
 */
export async function extractCreatorFileSource(params: {
  fileName: string;
  mimeType?: string;
  base64Data: string;
  customApiKey?: string;
  preferredModel?: string;
  signal?: AbortSignal;
}): Promise<CreatorFileExtractionResult> {
  const fileName = (params.fileName || 'dokumen').trim();
  const ext = path.extname(fileName).toLowerCase();
  const buffer = Buffer.from(params.base64Data, 'base64');

  if (!buffer || buffer.length === 0) {
    return {
      status: 'error',
      sourceName: fileName,
      extractedContent: '',
      fileType: ext || 'unknown',
      extractionMethod: 'file_validation',
      errorMessage: 'File kosong atau tidak dapat dibaca.',
    };
  }

  try {
    // 1. TXT
    if (ext === '.txt' || params.mimeType === 'text/plain') {
      const rawText = buffer.toString('utf8');
      if (!rawText.trim()) {
        return {
          status: 'error',
          sourceName: fileName,
          extractedContent: '',
          fileType: 'TXT',
          extractionMethod: 'utf8_text',
          errorMessage: 'File TXT ini kosong.',
        };
      }
      const { text, truncated } = truncateExtractedText(rawText);
      return {
        status: 'success',
        sourceName: fileName,
        extractedContent: text,
        fileType: 'TXT',
        extractionMethod: 'utf8_text',
        limitations: truncated ? 'Sebagian isi file dipotong karena melebihi batas panjang analisis.' : undefined,
      };
    }

    // 2. CSV / XLS / XLSX
    if (ext === '.csv' || ext === '.xlsx' || ext === '.xls') {
      try {
        const { text: sheetText } = await extractSpreadsheetText(buffer, ext.replace('.', ''));
        if (!sheetText.trim()) {
          return {
            status: 'error',
            sourceName: fileName,
            extractedContent: '',
            fileType: ext.replace('.', '').toUpperCase(),
            extractionMethod: 'openxml_spreadsheet_parser',
            errorMessage: 'File spreadsheet ini tidak memiliki data tabel yang terbaca.',
          };
        }
        const { text, truncated } = truncateExtractedText(sheetText);
        return {
          status: 'success',
          sourceName: fileName,
          extractedContent: text,
          fileType: ext.replace('.', '').toUpperCase(),
          extractionMethod: 'openxml_spreadsheet_parser',
          limitations: truncated ? 'Baris spreadsheet sangat banyak sehingga dibatasi 200 baris pertama per sheet.' : undefined,
        };
      } catch (xlsErr: any) {
        return {
          status: 'error',
          sourceName: fileName,
          extractedContent: '',
          fileType: ext.replace('.', '').toUpperCase(),
          extractionMethod: 'openxml_spreadsheet_parser',
          errorMessage:
            xlsErr?.message === 'LEGACY_XLS_BINARY'
              ? 'Format Excel biner lama (.xls) tidak mendukung ekstraksi XML langsung. Simpan ulang file sebagai .xlsx atau .csv lalu unggah kembali.'
              : xlsErr?.message || 'File spreadsheet tidak berhasil dibaca.',
        };
      }
    }

    // 3. DOCX
    if (ext === '.docx') {
      const result = await mammoth.extractRawText({ buffer });
      const rawText = (result?.value || '').trim();
      if (!rawText) {
        return {
          status: 'error',
          sourceName: fileName,
          extractedContent: '',
          fileType: 'DOCX',
          extractionMethod: 'mammoth_docx',
          errorMessage: 'Dokumen DOCX tidak berisi teks yang dapat diekstrak.',
        };
      }
      const { text, truncated } = truncateExtractedText(rawText);
      return {
        status: 'success',
        sourceName: fileName,
        extractedContent: text,
        fileType: 'DOCX',
        extractionMethod: 'mammoth_docx',
        limitations: truncated ? 'Sebagian isi dokumen dipotong karena melebihi batas panjang analisis.' : undefined,
      };
    }

    // 4. PPTX / PPT
    if (ext === '.pptx' || ext === '.ppt') {
      try {
        const { text: pptText } = await extractPptxText(buffer);
        if (!pptText.trim()) {
          return {
            status: 'error',
            sourceName: fileName,
            extractedContent: '',
            fileType: ext.replace('.', '').toUpperCase(),
            extractionMethod: 'pptx_xml_slide_parser',
            errorMessage: 'Slide presentasi tidak berisi teks (kemungkinan slide berupa gambar penuh).',
          };
        }
        const { text, truncated } = truncateExtractedText(pptText);
        return {
          status: 'success',
          sourceName: fileName,
          extractedContent: text,
          fileType: ext.replace('.', '').toUpperCase(),
          extractionMethod: 'pptx_xml_slide_parser',
          limitations: truncated ? 'Sebagian slide dipotong karena melebihi batas panjang analisis.' : undefined,
        };
      } catch (pptErr: any) {
        return {
          status: 'error',
          sourceName: fileName,
          extractedContent: '',
          fileType: ext.replace('.', '').toUpperCase(),
          extractionMethod: 'pptx_xml_slide_parser',
          errorMessage:
            ext === '.ppt'
              ? 'Format presentasi biner lama (.ppt) tidak mendukung ekstraksi XML langsung. Simpan ulang file sebagai .pptx atau .pdf lalu unggah kembali.'
              : 'File presentasi tidak berhasil dibaca. Pastikan file .pptx tidak rusak atau terenkripsi.',
        };
      }
    }

    // 5. PDF (text extraction + Gemini OCR fallback for scanned PDFs)
    if (ext === '.pdf' || params.mimeType === 'application/pdf') {
      let pdfExtracted = '';
      let pageCount = 0;
      try {
        const parsed = await extractPdfTextWithPdfJs(buffer);
        pdfExtracted = parsed.text.trim();
        pageCount = parsed.pageCount;
      } catch {
        pdfExtracted = '';
      }

      if (pdfExtracted.length >= 30) {
        const { text, truncated } = truncateExtractedText(pdfExtracted);
        return {
          status: 'success',
          sourceName: fileName,
          extractedContent: text,
          fileType: 'PDF',
          extractionMethod: 'pdfjs_text_extraction',
          limitations:
            truncated || pageCount > 80
              ? 'Sebagian halaman PDF dipotong agar tetap dalam batas analisis.'
              : undefined,
        };
      }

      // PDF has little/no embedded text (likely scanned image PDF) -> try Gemini Document OCR
      try {
        const ocrText = await extractScannedPdfWithGeminiOcr({
          base64Data: params.base64Data,
          fileName,
          customApiKey: params.customApiKey,
          preferredModel: params.preferredModel,
          signal: params.signal,
        });
        if (ocrText.length >= 15) {
          const { text, truncated } = truncateExtractedText(ocrText);
          return {
            status: 'attention',
            sourceName: fileName,
            extractedContent: text,
            fileType: 'PDF (Scan / OCR)',
            extractionMethod: 'gemini_pdf_ocr',
            limitations: truncated
              ? 'Dokumen PDF berupa hasil scan sehingga dibaca via OCR AI dan dipotong pada batas panjang aman. Harap periksa angka/teks penting.'
              : 'Dokumen PDF berupa hasil scan sehingga dibaca menggunakan OCR AI. Harap periksa kembali jika ada angka atau istilah khusus.',
          };
        }
      } catch (ocrErr: any) {
        if (
          params.signal?.aborted ||
          ocrErr?.name === 'AbortError' ||
          ocrErr?.isMissingKey ||
          ocrErr?.isQuotaExhausted ||
          isGeminiProxyDisabledError(ocrErr)
        ) {
          throw ocrErr;
        }
      }

      return {
        status: 'error',
        sourceName: fileName,
        extractedContent: '',
        fileType: 'PDF',
        extractionMethod: 'pdfjs_text_extraction',
        errorMessage:
          'Teks pada dokumen PDF hasil scan ini tidak dapat dibaca secara otomatis. Coba gunakan PDF berbasis teks, TXT, atau salin teksnya langsung ke kolom input.',
      };
    }

    return {
      status: 'error',
      sourceName: fileName,
      extractedContent: '',
      fileType: ext || 'Unknown',
      extractionMethod: 'unsupported',
      errorMessage: `Format file "${fileName}" belum didukung. Gunakan PDF, DOCX, TXT, PPTX, CSV, atau XLS/XLSX.`,
    };
  } catch (err: any) {
    if (
      params.signal?.aborted ||
      err?.name === 'AbortError' ||
      err?.isMissingKey ||
      err?.isQuotaExhausted ||
      isGeminiProxyDisabledError(err)
    ) {
      throw err;
    }
    return {
      status: 'error',
      sourceName: fileName,
      extractedContent: '',
      fileType: ext.replace('.', '').toUpperCase() || 'File',
      extractionMethod: 'file_parser_error',
      errorMessage:
        'File ini belum berhasil dibaca (kemungkinan rusak atau terproteksi kata sandi). Coba gunakan format TXT atau salin teksnya langsung ke kolom input.',
    };
  }
}
