/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CreatorInputSource,
  CreatorInputType,
  CreatorUrlRefType,
} from '../types/creator.ts';
import { isValidAnalyzeableSource } from './creatorHelpers.ts';
import { countWords } from './wordCount.ts';

export const CREATOR_TAB_GUIDANCE: Record<CreatorInputType, string> = {
  text: 'Tulis ide konten, topik bahasan, atau tempel draf naskah Anda.',
  url: 'Tempel tautan artikel, blog, atau video YouTube untuk diambil intisarinya.',
  file: 'Unggah PDF, Word, atau presentasi agar poin pentingnya dirangkum.',
  audio: 'Rekam suara langsung atau unggah rekaman untuk ditranskrip otomatis.',
  video: 'Rekam atau unggah video agar narasi dan adegan pentingnya dibaca.',
  image: 'Ambil foto catatan, poster, atau tangkapan layar untuk dibaca isinya.',
};

export const CREATOR_INPUT_TYPE_LABELS: Record<CreatorInputType, string> = {
  text: 'Teks',
  url: 'Link URL',
  file: 'Dokumen',
  audio: 'Audio',
  video: 'Video',
  image: 'Gambar',
};

export interface CreatorUrlDetectionResult {
  platform: string;
  suggestedRefType: CreatorUrlRefType;
  label: string;
  isRecognized: boolean;
}

export function detectCreatorUrlInfo(rawUrl: string): CreatorUrlDetectionResult | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();

  if (/(^|[./])(youtube\.com|youtu\.be)/i.test(lower)) {
    return {
      platform: 'YouTube',
      suggestedRefType: 'Video YouTube',
      label: 'Terdeteksi: Video YouTube · Siap diambil intisarinya',
      isRecognized: true,
    };
  }
  if (/(^|[./])(tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com)/i.test(lower)) {
    return {
      platform: 'TikTok',
      suggestedRefType: 'Posting media sosial',
      label: 'Terdeteksi: Postingan TikTok · Siap dibaca',
      isRecognized: true,
    };
  }
  if (/(^|[./])(instagram\.com|instagr\.am)/i.test(lower)) {
    return {
      platform: 'Instagram',
      suggestedRefType: 'Posting media sosial',
      label: 'Terdeteksi: Postingan Instagram · Siap dibaca',
      isRecognized: true,
    };
  }
  if (/(^|[./])(facebook\.com|fb\.watch|threads\.net|x\.com|twitter\.com)/i.test(lower)) {
    return {
      platform: 'Media Sosial',
      suggestedRefType: 'Posting media sosial',
      label: 'Terdeteksi: Postingan media sosial · Siap dibaca',
      isRecognized: true,
    };
  }

  const looksLikeUrl =
    /^https?:\/\/[^\s]+/i.test(trimmed) || /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed);

  if (looksLikeUrl) {
    return {
      platform: 'Artikel / Web',
      suggestedRefType: 'Artikel atau blog',
      label: 'Tautan artikel/web siap dibaca',
      isRecognized: false,
    };
  }

  return {
    platform: 'Tautan',
    suggestedRefType: 'Artikel atau blog',
    label: 'Pastikan alamat domain lengkap (contoh: https://contoh.com/artikel)',
    isRecognized: false,
  };
}

export function getCreatorSourceWordStats(text: string): {
  words: number;
  chars: number;
  isLongPreview: boolean;
} {
  const clean = (text || '').trim();
  if (!clean) {
    return { words: 0, chars: 0, isLongPreview: false };
  }
  const words = countWords(clean);
  const chars = clean.length;
  const lineBreaks = (clean.match(/\n/g) || []).length;
  const isLongPreview = chars > 190 || words > 30 || lineBreaks >= 3;
  return { words, chars, isLongPreview };
}

export function countCreatorSourcesByType(
  sources: CreatorInputSource[]
): Record<CreatorInputType, number> {
  const counts: Record<CreatorInputType, number> = {
    text: 0,
    url: 0,
    file: 0,
    audio: 0,
    video: 0,
    image: 0,
  };
  for (const src of sources) {
    if (src && src.type in counts) {
      counts[src.type] += 1;
    }
  }
  return counts;
}

export function getCreatorScanReadiness(params: {
  activeTab: CreatorInputType;
  sources: CreatorInputSource[];
  textDraft: string;
  urlDraft: string;
  isUrlDraftValid: boolean;
  isReadingUrl: boolean;
}): { canScan: boolean; message: string } {
  const { activeTab, sources, textDraft, urlDraft, isUrlDraftValid, isReadingUrl } = params;
  const validSources = sources.filter(isValidAnalyzeableSource);
  const processingCount = sources.filter((s) => s.status === 'processing').length;
  const hasDraftText = textDraft.trim().length > 0;
  const hasDraftUrl = activeTab === 'url' && urlDraft.trim().length > 0 && isUrlDraftValid;

  if (processingCount > 0 || isReadingUrl) {
    const busyCount = Math.max(1, processingCount + (isReadingUrl && processingCount === 0 ? 1 : 0));
    return {
      canScan: false,
      message: `Sedang membaca ${busyCount} bahan... tunggu selesai sebelum memindai Brief.`,
    };
  }

  const parts: string[] = [];
  if (validSources.length > 0) {
    const byType = countCreatorSourcesByType(validSources);
    const typeSummary: string[] = [];
    (Object.keys(byType) as CreatorInputType[]).forEach((t) => {
      if (byType[t] > 0) {
        typeSummary.push(`${byType[t]} ${CREATOR_INPUT_TYPE_LABELS[t]}`);
      }
    });
    parts.push(
      typeSummary.length > 0
        ? `${validSources.length} bahan (${typeSummary.join(' · ')})`
        : `${validSources.length} bahan tersimpan`
    );
  }
  if (hasDraftText) {
    parts.push('draf teks aktif');
  }
  if (hasDraftUrl) {
    const detected = detectCreatorUrlInfo(urlDraft);
    parts.push(detected?.isRecognized ? `tautan ${detected.platform}` : 'tautan URL');
  }

  if (parts.length > 0) {
    return {
      canScan: true,
      message: `Siap memindai ${parts.join(' + ')} menjadi Brief.`,
    };
  }

  if (activeTab === 'url' && urlDraft.trim().length > 0 && !isUrlDraftValid) {
    return {
      canScan: false,
      message: 'Periksa format URL terlebih dahulu (contoh: https://contoh.com/artikel).',
    };
  }

  return {
    canScan: false,
    message: 'Isi ide teks, tempel link, atau unggah dokumen untuk mulai memindai.',
  };
}
