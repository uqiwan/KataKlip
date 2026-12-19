/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import type { CreatorInputSource } from '../types/creator.ts';
import {
  countCreatorSourcesByType,
  detectCreatorUrlInfo,
  getCreatorScanReadiness,
  getCreatorSourceWordStats,
} from './creatorInputHelpers.ts';

function makeSource(partial: Partial<CreatorInputSource>): CreatorInputSource {
  return {
    id: partial.id || 'src-1',
    type: partial.type || 'text',
    sourceName: partial.sourceName || 'Bahan Contoh',
    extractedContent: partial.extractedContent ?? 'Ini isi teks contoh untuk bahan analisis.',
    status: partial.status || 'success',
    createdAt: partial.createdAt || 1000,
  };
}

test('detectCreatorUrlInfo classifies YouTube, social media, and web articles', () => {
  const yt = detectCreatorUrlInfo('https://youtu.be/abc123');
  assert.equal(yt?.platform, 'YouTube');
  assert.equal(yt?.suggestedRefType, 'Video YouTube');
  assert.equal(yt?.isRecognized, true);

  const ig = detectCreatorUrlInfo('https://www.instagram.com/reel/xyz/');
  assert.equal(ig?.platform, 'Instagram');
  assert.equal(ig?.suggestedRefType, 'Posting media sosial');

  const web = detectCreatorUrlInfo('https://example.com/blog/cara-membuat-konten');
  assert.equal(web?.platform, 'Artikel / Web');
  assert.equal(web?.suggestedRefType, 'Artikel atau blog');
  assert.equal(web?.isRecognized, false);

  assert.equal(detectCreatorUrlInfo('   '), null);
});

test('getCreatorSourceWordStats identifies short vs long expandable previews', () => {
  const empty = getCreatorSourceWordStats('   ');
  assert.equal(empty.words, 0);
  assert.equal(empty.isLongPreview, false);

  const short = getCreatorSourceWordStats('Catatan singkat sepuluh kata untuk pembuka video edukasi.');
  assert.ok(short.words >= 7);
  assert.equal(short.isLongPreview, false);

  const multiline = getCreatorSourceWordStats('Baris 1\nBaris 2\nBaris 3\nBaris 4');
  assert.equal(multiline.isLongPreview, true);
});

test('countCreatorSourcesByType tallies each source modality', () => {
  const counts = countCreatorSourcesByType([
    makeSource({ id: '1', type: 'url' }),
    makeSource({ id: '2', type: 'file' }),
    makeSource({ id: '3', type: 'file' }),
    makeSource({ id: '4', type: 'audio' }),
  ]);
  assert.equal(counts.url, 1);
  assert.equal(counts.file, 2);
  assert.equal(counts.audio, 1);
  assert.equal(counts.text, 0);
});

test('getCreatorScanReadiness handles empty, processing, draft, and multi-source states', () => {
  const empty = getCreatorScanReadiness({
    activeTab: 'text',
    sources: [],
    textDraft: '',
    urlDraft: '',
    isUrlDraftValid: false,
    isReadingUrl: false,
  });
  assert.equal(empty.canScan, false);

  const withDraft = getCreatorScanReadiness({
    activeTab: 'text',
    sources: [],
    textDraft: 'Ide video tentang cara mengatur waktu kerja',
    urlDraft: '',
    isUrlDraftValid: false,
    isReadingUrl: false,
  });
  assert.equal(withDraft.canScan, true);
  assert.match(withDraft.message, /draf teks aktif/);

  const multi = getCreatorScanReadiness({
    activeTab: 'url',
    sources: [
      makeSource({ id: '1', type: 'file' }),
      makeSource({ id: '2', type: 'audio' }),
    ],
    textDraft: '',
    urlDraft: 'https://www.youtube.com/watch?v=123',
    isUrlDraftValid: true,
    isReadingUrl: false,
  });
  assert.equal(multi.canScan, true);
  assert.match(multi.message, /2 bahan/);
  assert.match(multi.message, /tautan YouTube/);

  const busy = getCreatorScanReadiness({
    activeTab: 'file',
    sources: [makeSource({ id: '1', type: 'file', status: 'processing', extractedContent: '' })],
    textDraft: 'Masih ada teks',
    urlDraft: '',
    isUrlDraftValid: false,
    isReadingUrl: false,
  });
  assert.equal(busy.canScan, false);
});
