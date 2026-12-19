import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_20_ANGLES,
  buildFallbackScript,
  buildScriptExtrasPrompt,
  formatProductNameIdentityFirst,
  postProcessScriptExtra,
  postProcessScriptOverlayResult,
  sanitizeCrossPlatformText,
} from './scriptHelpers';
import { CONTENT_ANGLES } from './constants';
import { countWords } from './wordCount';
import type { GenerationConfig, ProductBrief, ScriptItem } from '../types';

const JUMBO_PANTS_BRIEF: ProductBrief = {
  name: 'Celana Formal Pria Jumbo Slimfit',
  category: 'Fashion Pria',
  description: 'Celana kerja pria ukuran besar 38–50 potongan rapi anti kusut.',
  features: [
    'Ukuran lengkap sampai size 50',
    'Bahan semi-wool anti kusut',
    'Potongan slimfit tetap rapi',
  ],
  benefits: ['Tampil rapi ke kantor tanpa kucel', 'Nyaman duduk seharian tanpa sesak'],
  audience: 'Pria berbadan besar / pekerja kantor',
  painPoints: [
    'Susah cari celana formal ukuran besar yang pas',
    'Celana jumbo sering gampang kusut dan kucel',
    'Ukuran besar biasanya modelnya gombrong dan terbatas',
  ],
  restrictions: ['Jangan klaim tahan api'],
  sources: [{ field: 'name', source: 'user', confidence: 'high' }],
  conflicts: [],
};

const JUMBO_PANTS_SCRIPT: ScriptItem = {
  id: 'script-jumbo-1',
  title: 'Celana Formal Jumbo Tetap Slimfit',
  angle: 'Problem-Solution',
  persona: 'Pria berbadan besar / pekerja kantor',
  differentiator: 'Ukuran sampai 50 dengan potongan slimfit anti kusut',
  hookType: 'Pain-point callout',
  triggers: ['Relatable', 'Solusi Praktis'],
  estimatedDurationSeconds: 30,
  spokenWordCount: 60,
  durationStatus: 'ok',
  qualityChecklist: ['Hook kuat'],
  warnings: [],
  voiceoverOnly:
    'Sering kesel nggak sih cari celana formal ukuran besar tapi modelnya selalu gombrong dan gampang kusut? Cobain celana formal jumbo potongan slimfit ini, tersedia sampai ukuran 50. Cek keranjang kiri bawah sekarang.',
  segments: [
    {
      timeRange: '0-6 detik',
      segmentName: 'HOOK + PROBLEM',
      visualDirection: 'Close-up pria mencoba mengancingkan celana kerja sambil menunjukkan ukuran pinggang besar',
      spokenDialogue:
        'Sering kesel nggak sih cari celana formal ukuran besar tapi modelnya selalu gombrong dan gampang kusut?',
      overlayText: 'Susah cari celana jumbo?',
      strategyNote: 'Sentuh keresahan ukuran besar',
    },
    {
      timeRange: '6-22 detik',
      segmentName: 'DEMO',
      visualDirection: 'Pamerkan bahan diremas lalu tetap licin dan potongan slimfit',
      spokenDialogue: 'Cobain celana formal jumbo potongan slimfit ini, tersedia sampai ukuran 50.',
      overlayText: 'Jumbo tetap slimfit',
      strategyNote: 'Demo bahan dan fit',
    },
    {
      timeRange: '22-30 detik',
      segmentName: 'CTA',
      visualDirection: 'Tunjuk keranjang kiri bawah',
      spokenDialogue: 'Langsung cek keranjang kiri bawah sekarang.',
      overlayText: 'Cek Keranjang',
      strategyNote: 'CTA netral',
    },
  ],
};

test('buildScriptExtrasPrompt for overlay focuses on audience pain points, opening visual, 2-5 words (max 6), and 5 diverse hook approaches', () => {
  const prompt = buildScriptExtrasPrompt({
    script: JUMBO_PANTS_SCRIPT,
    productBrief: JUMBO_PANTS_BRIEF,
    extraType: 'overlay',
  });

  assert.match(prompt, /2–5 KATA, MAKSIMAL 6 KATA/i);
  assert.match(prompt, /5 ALTERNATIF TEKS OVERLAY HOOK/i);
  assert.match(prompt, /HOOK TERBAIK DI URUTAN PERTAMA/i);
  assert.match(prompt, /Visual Pembuka Video/i);
  assert.match(prompt, /mengancingkan celana kerja/i);
  assert.match(prompt, /Celana jumbo sering gampang kusut/i);
  assert.match(prompt, /Susah cari celana jumbo\?/);
  assert.match(prompt, /"audienceAnalysis"/);
  assert.match(prompt, /"hooks"/);
});

test('buildScriptExtrasPrompt for caption remains untouched and multi-platform neutral', () => {
  const prompt = buildScriptExtrasPrompt({
    script: JUMBO_PANTS_SCRIPT,
    productBrief: JUMBO_PANTS_BRIEF,
    extraType: 'caption',
  });

  assert.match(prompt, /CAPTION LENGKAP \+ TAGAR/i);
  assert.match(prompt, /6–8 tagar/i);
  assert.doesNotMatch(prompt, /5 ALTERNATIF TEKS OVERLAY HOOK/i);
});

test('postProcessScriptOverlayResult keeps 5 diverse 2-5 word hooks with best hook first', () => {
  const rawJson = JSON.stringify({
    audienceAnalysis: {
      corePainPoint: 'Pria bertubuh besar kesulitan menemukan celana kerja yang rapi dan tidak kusut',
      coreDesire: 'Ingin tampil slimfit, rapi, dan nyaman saat bekerja',
      openingVisualMatch: 'Sesuai dengan visual mencoba celana formal ukuran besar',
    },
    hooks: [
      { approach: 'Masalah / Keresahan', text: 'Susah cari celana jumbo?' },
      { approach: 'Rasa Kesal / Pengalaman Nyata', text: 'Jumbo gampang kusut?' },
      { approach: 'Identitas / Kebutuhan Spesifik', text: 'Ukuran besar, model terbatas?' },
      { approach: 'Penasaran / Berlawanan', text: 'Jumbo tetap slimfit?' },
      { approach: 'Keinginan / Hasil', text: 'Cari celana ukuran 50?' },
    ],
  });

  const result = postProcessScriptOverlayResult(rawJson);
  assert.equal(result.alternatives.length, 5);
  assert.equal(result.text, 'Susah cari celana jumbo?');
  assert.equal(result.alternatives[0], result.text);
  for (const hook of result.alternatives) {
    const wc = countWords(hook);
    assert.ok(wc >= 2 && wc <= 6, `Expected 2-6 words, got ${wc} in "${hook}"`);
  }
});

test('postProcessScriptOverlayResult demotes promotional/descriptive sentences in favor of sharp pain-point hooks', () => {
  const rawJson = JSON.stringify({
    hooks: [
      { approach: 'Deskripsi', text: 'Celana formal jumbo dengan bahan berkualitas.' },
      { approach: 'Promosi', text: 'Pilihan celana formal untuk pria berbadan besar.' },
      { approach: 'Masalah', text: 'Susah cari celana jumbo?' },
      { approach: 'Kesal', text: 'Jumbo gampang kusut?' },
      { approach: 'Kontras', text: 'Jumbo tetap slimfit?' },
      { approach: 'Identitas', text: 'Cari celana ukuran 50?' },
      { approach: 'Keresahan', text: 'Ukuran besar, model terbatas?' },
    ],
  });

  const result = postProcessScriptOverlayResult(rawJson);
  assert.equal(result.alternatives.length, 5);
  assert.ok(
    !result.alternatives[0].toLowerCase().includes('berkualitas'),
    `Expected non-promo #1 hook, got "${result.alternatives[0]}"`
  );
  assert.ok(
    ['Susah cari celana jumbo?', 'Jumbo gampang kusut?', 'Ukuran besar, model terbatas?'].includes(
      result.alternatives[0]
    ),
    `Expected sharp pain-point hook first, got "${result.alternatives[0]}"`
  );
  for (const hook of result.alternatives) {
    assert.ok(countWords(hook) <= 6, `Expected max 6 words, got "${hook}"`);
  }
});

test('postProcessScriptOverlayResult strips filler openers, quotes, emojis, and deduplicates', () => {
  const rawJson = JSON.stringify({
    hooks: [
      '"Apakah kamu susah cari celana jumbo?" 😩',
      'Susah cari celana jumbo?',
      'Ini dia jumbo tetap slimfit? 🔥',
      '1. Ukuran besar, model terbatas?',
      '2. Cari celana ukuran 50?',
      '- Jumbo gampang kusut?',
    ],
  });

  const result = postProcessScriptOverlayResult(rawJson);
  assert.equal(result.alternatives.length, 5);
  assert.equal(
    new Set(result.alternatives.map((h) => h.toLowerCase().replace(/[?!.,]/g, ''))).size,
    5
  );
  for (const hook of result.alternatives) {
    assert.ok(countWords(hook) >= 2 && countWords(hook) <= 6, `Invalid length: "${hook}"`);
    assert.doesNotMatch(hook, /[😩🔥"]/);
  }
});

test('postProcessScriptExtra remains string-compatible for both overlay and caption', () => {
  const overlayText = postProcessScriptExtra(
    JSON.stringify({ hooks: [{ text: 'Lampu kost terlalu redup?' }, { text: 'Mata cepat lelah belajar?' }] }),
    'overlay'
  );
  assert.equal(overlayText, 'Lampu kost terlalu redup?');

  const captionText = postProcessScriptExtra(
    JSON.stringify({ text: 'Siapa yang masih belajar di kamar gelap?\n\nCek di keranjang kiri bawah.\n\n#lampubelajar #anakkost' }),
    'caption'
  );
  assert.match(captionText, /#lampubelajar/);
});

test('DEFAULT_20_ANGLES matches CONTENT_ANGLES strictly and contains no fake scarcity angle', () => {
  assert.equal(DEFAULT_20_ANGLES.length, CONTENT_ANGLES.length);
  assert.deepEqual(
    DEFAULT_20_ANGLES,
    CONTENT_ANGLES.map((a) => a.name)
  );
  assert.ok(!DEFAULT_20_ANGLES.some((a) => a.toLowerCase().includes('scarcity')));
});

test('sanitizeCrossPlatformText neutralizes Lazada and Blibli alongside Shopee/TikTok/Tokopedia', () => {
  const input = 'Buruan beli di Lazada atau ke Blibli dan klik keranjang kuning di Shopee!';
  const clean = sanitizeCrossPlatformText(input);
  assert.doesNotMatch(clean, /\b(?:lazada|blibli|shopee|keranjang kuning)\b/i);
  assert.match(clean, /keranjang bawah/i);
});

test('buildFallbackScript generates distinct copy for Testing Viral, Stress Test, Head-to-Head, Social Proof, and Emergency Fix', () => {
  const config: GenerationConfig = {
    scriptCount: 5,
    durationSeconds: 30,
    style: 'Natural conversational',
    hookType: 'Auto',
    audiencePersona: 'Pekerja kantor/Gen-Z',
    demoMethod: 'Real-time / side-by-side',
    ctaType: 'Direct instruction (keranjang kiri bawah)',
    sellingIntensity: 'Balanced',
    pronouns: 'aku/saya',
    angleMode: 'auto',
    selectedAngles: [],
    priceAnchoringEnabled: false,
    urgencyEnabled: false,
    scriptStructure: 'pas_aida_compact',
  };

  const testing = buildFallbackScript(JUMBO_PANTS_BRIEF, config, 'Testing Viral (Uji Tren Viral)', 1, { min: 60, max: 75 });
  const stress = buildFallbackScript(JUMBO_PANTS_BRIEF, config, 'Stress Test (Uji Ketahanan)', 2, { min: 60, max: 75 });
  const h2h = buildFallbackScript(JUMBO_PANTS_BRIEF, config, 'Head-to-Head (Adu Keunggulan)', 3, { min: 60, max: 75 });
  const social = buildFallbackScript(JUMBO_PANTS_BRIEF, config, 'Social Proof (Ulasan Netizen)', 4, { min: 60, max: 75 });
  const emergency = buildFallbackScript(JUMBO_PANTS_BRIEF, config, 'Emergency Fix (Solusi Mendesak)', 5, { min: 60, max: 75 });

  assert.match(testing.segments[0].spokenDialogue, /tes langsung/i);
  assert.match(stress.segments[0].spokenDialogue, /tes ketahanannya/i);
  assert.match(h2h.segments[0].spokenDialogue, /bandingin bedanya/i);
  assert.match(social.segments[0].spokenDialogue, /banyak yang bahas/i);
  assert.match(emergency.segments[0].spokenDialogue, /penyelamat ini/i);
});

test('formatProductNameIdentityFirst formats [Identitas] dari [Brand] and omits "dari" when brand is missing', () => {
  assert.equal(
    formatProductNameIdentityFirst('Riliza Celana Panjang Jumbo untuk Pria', 'Riliza'),
    'Celana Panjang Jumbo untuk Pria dari Riliza'
  );
  assert.equal(
    formatProductNameIdentityFirst('Serum Pencerah Wajah Vitamin C Skintific', 'Skintific'),
    'Serum Pencerah Wajah Vitamin C dari Skintific'
  );
  assert.equal(
    formatProductNameIdentityFirst('Serum Pencerah Wajah Vitamin C dari Skintific', 'Skintific'),
    'Serum Pencerah Wajah Vitamin C dari Skintific'
  );
  assert.equal(
    formatProductNameIdentityFirst('Celana Panjang Jumbo untuk Pria dari', ''),
    'Celana Panjang Jumbo untuk Pria'
  );
  assert.equal(
    formatProductNameIdentityFirst('Celana Panjang Jumbo untuk Pria', 'Tanpa Merek'),
    'Celana Panjang Jumbo untuk Pria'
  );
});
