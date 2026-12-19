import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackKeywordSections,
  buildPrompterConcept,
  computeScriptDialogueHash,
  copyTextSafely,
  extractAllVisualCuesText,
  extractConceptsAllVisualCuesText,
  extractConceptsHookVisualCueText,
  extractHookVisualCueText,
  formatConceptDisplayParts,
  formatConceptDisplayTitle,
  formatKeywordSectionsPlainText,
  formatScriptCodeLabel,
  formatSentenceTokens,
  formatVisualCuesCopyText,
  isHookKeywordSection,
  parseAnnotatedSentenceTokens,
  parseIntonationAnnotatedText,
  parseTeleprompterFormatResponse,
  verifyIntonationWordingPreserved,
} from './prompterFormatter';
import {
  DEFAULT_ANDROID_PROMPTER_CONFIG,
  loadAndroidPrompterConfig,
  normalizePrompterTextFormat,
  saveAndroidPrompterConfig,
} from './androidPrompterSettings';
import {
  DEFAULT_PROMPTER_LINE_HEIGHT,
  getTeleprompterBlockGapPx,
  normalizePrompterLineHeight,
} from './teleprompterPresets';
import type { ScriptItem } from '../types';

const SAMPLE_SCRIPT: ScriptItem = {
  id: 'script-test-1',
  title: 'Review Celana Jumbo Anti Kusut',
  angle: 'Problem Solution',
  persona: 'Pekerja kantor/Gen-Z',
  differentiator: 'Potongan slimfit ukuran besar',
  hookType: 'Pain-point callout',
  triggers: ['Relatable', 'Solusi Praktis'],
  estimatedDurationSeconds: 25,
  spokenWordCount: 38,
  durationStatus: 'ok',
  qualityChecklist: ['Hook relevan'],
  warnings: [],
  voiceoverOnly:
    'Sering sebel nggak sih, punya celana jumbo tapi bahannya gampang banget kusut dan bikin penampilan kelihatan kucel? Nemu produk dari Riliza Fashion yang potongan slimfit dan khusus ukuran besar. Cek keranjang kiri bawah sekarang.',
  segments: [
    {
      timeRange: '00-08s',
      segmentName: 'HOOK + PROBLEM',
      visualDirection: 'Tunjukkan keseluruhan produk lalu perlihatkan tekstur bahan dari dekat.',
      spokenDialogue:
        'Sering sebel nggak sih, punya celana jumbo tapi bahannya gampang banget kusut dan bikin penampilan kelihatan kucel?',
      overlayText: 'Solusi Celana Jumbo',
      strategyNote: 'Sentuh masalah harian audiens.',
    },
    {
      timeRange: '08-18s',
      segmentName: 'SOLUSI + KEUNGGULAN',
      visualDirection: 'Sorot detail jahitan rapi dan potongan celana saat dipakai.',
      spokenDialogue:
        'Nemu produk dari Riliza Fashion yang potongan slimfit dan khusus ukuran besar.',
      overlayText: 'Potongan Slimfit Jumbo',
      strategyNote: 'Fokus solusi dan keunggulan utama.',
    },
    {
      timeRange: '18-25s',
      segmentName: 'CTA',
      visualDirection: 'Tunjuk arah keranjang kiri bawah.',
      spokenDialogue: 'Langsung cek keranjang kiri bawah sekarang.',
      overlayText: 'Cek Keranjang',
      strategyNote: 'Ajakan beli jelas.',
    },
  ],
};

test('normalizePrompterTextFormat supports all three ordered options and defaults safely', () => {
  assert.equal(normalizePrompterTextFormat('original'), 'original');
  assert.equal(normalizePrompterTextFormat('intonation'), 'intonation');
  assert.equal(normalizePrompterTextFormat('keywords'), 'keywords');
  assert.equal(normalizePrompterTextFormat('unknown'), 'intonation');
  assert.equal(normalizePrompterTextFormat(null), 'intonation');
});

test('verifyIntonationWordingPreserved accepts pause markers and phrase brackets without altering words', () => {
  const original =
    'Sering sebel nggak sih, punya celana jumbo tapi bahannya gampang banget kusut dan bikin penampilan kelihatan kucel?';
  const validAnnotated =
    'Sering sebel nggak sih, / punya celana jumbo tapi [[bahannya gampang banget kusut]] / dan bikin [[penampilan kelihatan kucel]]? //';
  assert.equal(verifyIntonationWordingPreserved(validAnnotated, original), true);

  // Rejects paraphrased or summarized output
  const alteredAnnotated =
    'Sering sebel punya celana jumbo tapi [[bahan kusut]] bikin kucel? //';
  assert.equal(verifyIntonationWordingPreserved(alteredAnnotated, original), false);
});

test('parseIntonationAnnotatedText preserves exact wording, semantic multi-word phrases, and pause markers', () => {
  const original =
    'Punya celana jumbo tapi bahan gampang kusut? Pilih ukuran khusus jumbo sekarang!';
  const annotated =
    'Punya celana jumbo / tapi [[bahan gampang kusut]]? // Pilih [[ukuran khusus jumbo]] sekarang! //';

  const lines = parseIntonationAnnotatedText(annotated, original, 'test');
  assert.ok(lines);
  assert.equal(lines.length, 2);

  const phraseTokensLine1 = lines[0].tokens.filter((t) => t.type !== 'normal' && !t.type.startsWith('pause'));
  assert.deepEqual(
    phraseTokensLine1.map((t) => t.text),
    ['bahan gampang kusut?']
  );
  assert.ok(lines[0].tokens.some((t) => t.type === 'pause-short' && t.text === '/'));
  assert.equal(lines[0].tokens[lines[0].tokens.length - 1].type, 'pause-long');

  const phraseTokensLine2 = lines[1].tokens.filter((t) => t.type !== 'normal' && !t.type.startsWith('pause'));
  assert.deepEqual(
    phraseTokensLine2.map((t) => t.text),
    ['ukuran khusus jumbo']
  );
});

test('parseAnnotatedSentenceTokens restores clean rawText without annotation markers', () => {
  const parsed = parseAnnotatedSentenceTokens(
    'Sering sebel nggak sih, / punya [[celana jumbo]] tapi [[bahannya gampang banget kusut]]! //'
  );
  assert.equal(
    parsed.rawText,
    'Sering sebel nggak sih, punya celana jumbo tapi bahannya gampang banget kusut!'
  );
});

test('deterministic formatSentenceTokens emphasizes semantic phrases and never isolated generic nouns', () => {
  const tokens = formatSentenceTokens(
    'Sering sebel nggak sih, punya celana jumbo tapi bahannya gampang banget kusut dan bikin penampilan kelihatan kucel?',
    ['celana', 'bahan']
  );

  const emphasized = tokens
    .filter((t) => t.type === 'emphasis' || t.type === 'promo' || t.type === 'cta')
    .map((t) => t.text.toLowerCase());

  assert.ok(
    emphasized.some((phrase) => phrase.includes('gampang banget kusut')),
    `Expected semantic phrase around "gampang banget kusut", got: ${JSON.stringify(emphasized)}`
  );
  assert.equal(
    emphasized.includes('bahan'),
    false,
    'Should never isolate generic noun "bahan" alone'
  );
  assert.equal(
    emphasized.includes('celana'),
    false,
    'Should never isolate generic noun "celana" alone'
  );
});

test('buildFallbackKeywordSections produces numbered concise memory triggers and separates visual cues', () => {
  const sections = buildFallbackKeywordSections(SAMPLE_SCRIPT);
  assert.equal(sections.length, 3);
  assert.equal(sections[0].sectionNumber, '01');
  assert.equal(sections[0].sectionTitle, 'MASALAH AUDIENS');
  assert.ok(sections[0].spokenTriggers.length >= 1 && sections[0].spokenTriggers.length <= 3);
  for (const trigger of sections[0].spokenTriggers) {
    assert.ok(trigger.split(/\s+/).length <= 7, `Trigger too long (sentence-like): ${trigger}`);
  }
  assert.ok(
    sections[0].visualCues && sections[0].visualCues.length > 0,
    'Expected separated visual demo cues for visualDirection with demo verbs'
  );
  assert.equal(sections[2].sectionNumber, '03');
  assert.equal(sections[2].sectionTitle, 'AJAKAN / CTA');

  const plain = formatKeywordSectionsPlainText(sections);
  assert.match(plain, /01\. MASALAH AUDIENS/);
  assert.match(plain, /Petunjuk Visual:/);

  // Regression check: never end memory triggers on dangling words ("yang.", "nggak.", "lebih.")
  const lampuScript: ScriptItem = {
    ...SAMPLE_SCRIPT,
    segments: [
      {
        timeRange: '0-10s',
        segmentName: 'SOLUSI',
        visualDirection: 'Perlihatkan lampu dilipat rata.',
        spokenDialogue:
          'Ini lampu meja lipat LED yang praktis banget. Ada 3 tingkat kecerahan yang adem di mata. Cahayanya nggak bikin silau dan kerja malam jauh lebih fokus.',
        overlayText: '',
        strategyNote: '',
      },
    ],
  };
  const lampuSections = buildFallbackKeywordSections(lampuScript);
  for (const trig of lampuSections[0].spokenTriggers) {
    assert.equal(
      /\b(?:yang|nggak|lebih|beneran)\.$/i.test(trig),
      false,
      `Trigger should not end with dangling word: ${trig}`
    );
  }

  const hookOpenerScript: ScriptItem = {
    ...SAMPLE_SCRIPT,
    segments: [
      {
        timeRange: '0-8s',
        segmentName: 'HOOK + PROBLEM',
        visualDirection: 'Lampu dinyalakan sentuh satu jari.',
        spokenDialogue:
          'Siapa di sini yang kalau belajar malam di kost sering pusing gara-gara lampu kamar kurang terang?',
        overlayText: '',
        strategyNote: '',
      },
    ],
  };
  const hookSections = buildFallbackKeywordSections(hookOpenerScript);
  assert.equal(hookSections[0].spokenTriggers.some((t) => /^siapa di sini\.?$/i.test(t)), false);
  assert.ok(
    hookSections[0].spokenTriggers.some((t) => /pusing|kurang terang/i.test(t)),
    `Expected actual problem trigger, got: ${JSON.stringify(hookSections[0].spokenTriggers)}`
  );
});

test('parseTeleprompterFormatResponse validates AI JSON and falls back cleanly if intonation drifts', () => {
  const mockAiJson = JSON.stringify({
    intonationText:
      'Sering sebel nggak sih, / punya [[celana jumbo]] tapi [[bahannya gampang banget kusut]] dan bikin [[penampilan kelihatan kucel]]? // Nemu produk dari Riliza Fashion / yang [[potongan slimfit]] dan [[khusus ukuran besar]]. // Langsung [[cek keranjang kiri bawah]] sekarang. //',
    keywordSections: [
      {
        sectionNumber: '01',
        sectionTitle: 'MASALAH AUDIENS',
        spokenTriggers: ['Celana jumbo.', 'Bahan gampang kusut.', 'Penampilan terlihat kucel.'],
        visualCues: ['Tunjukkan keseluruhan produk.', 'Perlihatkan tekstur bahan.'],
      },
      {
        sectionNumber: '02',
        sectionTitle: 'SOLUSI & KEUNGGULAN',
        spokenTriggers: ['Nemu produk.', 'Riliza Fashion.', 'Potongan slimfit.'],
        visualCues: ['Sorot detail jahitan.'],
      },
    ],
  });

  const parsed = parseTeleprompterFormatResponse(mockAiJson, SAMPLE_SCRIPT);
  assert.ok(parsed.intonationText.includes('[[bahannya gampang banget kusut]]'));
  assert.equal(parsed.keywordSections.length, 2);
  assert.equal(parsed.keywordSections[0].sectionNumber, '01');
  assert.deepEqual(parsed.keywordSections[0].visualCues, [
    'Tunjukkan keseluruhan produk.',
    'Perlihatkan tekstur bahan.',
  ]);
  assert.equal(parsed.sourceHash, computeScriptDialogueHash(SAMPLE_SCRIPT));

  // If AI changes words in intonationText, parser rejects intonationText (empty string -> local fallback)
  const driftedAiJson = JSON.stringify({
    intonationText: 'Ringkasan beda jauh dari naskah asli.',
    keywordSections: [
      {
        sectionNumber: '01',
        sectionTitle: 'INTI',
        spokenTriggers: ['Celana jumbo anti kusut.'],
        visualCues: [],
      },
    ],
  });
  const parsedDrifted = parseTeleprompterFormatResponse(driftedAiJson, SAMPLE_SCRIPT);
  assert.equal(parsedDrifted.intonationText, '');
  assert.equal(parsedDrifted.keywordSections.length, 1);
});

test('buildPrompterConcept invalidates stale AI cache when dialogue hash changes', () => {
  const hash = computeScriptDialogueHash(SAMPLE_SCRIPT);
  const editedScript: ScriptItem = {
    ...SAMPLE_SCRIPT,
    teleprompterSourceHash: hash,
    teleprompterIntonation: 'Cached text',
    teleprompterKeywords: [
      {
        sectionNumber: '01',
        sectionTitle: 'CACHED',
        spokenTriggers: ['Old trigger.'],
        visualCues: [],
      },
    ],
    segments: [
      {
        ...SAMPLE_SCRIPT.segments[0],
        spokenDialogue: 'Teks baru setelah diedit manual oleh pengguna agar segar.',
      },
    ],
  };

  const concept = buildPrompterConcept(editedScript, 1);
  assert.notEqual(concept.keywordSections[0].sectionTitle, 'CACHED');
  assert.ok(
    concept.lines.some((l) => l.rawText.includes('Teks baru setelah diedit manual')),
    'Should use updated dialogue lines instead of stale cache'
  );
});

test('formatScriptCodeLabel and teleprompter headers use TitleCase Skrip_01..Skrip_30', () => {
  assert.equal(formatScriptCodeLabel(1), 'Skrip_01');
  assert.equal(formatScriptCodeLabel(9), 'Skrip_09');
  assert.equal(formatScriptCodeLabel(10), 'Skrip_10');
  assert.equal(formatScriptCodeLabel(30), 'Skrip_30');

  const parts1 = formatConceptDisplayParts(1, 'Konsep #1: Review Celana Jumbo', 'Problem Solution');
  assert.equal(parts1.line1, 'Skrip_01');
  assert.equal(parts1.line2, 'Review Celana Jumbo (Problem Solution)');

  const parts30 = formatConceptDisplayParts(30, 'Skrip_30: Penutup');
  assert.equal(parts30.line1, 'Skrip_30');
  assert.equal(parts30.line2, 'Penutup');

  assert.equal(
    formatConceptDisplayTitle(2, 'Konsep #2: Demo Cepat', 'Product Review'),
    'Skrip_02: Demo Cepat (Product Review)'
  );
  assert.equal(
    formatConceptDisplayTitle(2, 'Konsep #2: Demo Cepat', 'Demo'),
    'Skrip_02: Demo Cepat'
  );
});

test('visual cue copy helpers extract hook visual cues cleanly without bullet prefixes', () => {
  const sections = [
    {
      sectionNumber: '01',
      sectionTitle: 'MASALAH AUDIENS',
      spokenTriggers: ['Lampu redup.'],
      visualCues: ['- Lampu dinyalakan sentuh satu jari.', 'Sorot meja belajar remang.'],
    },
    {
      sectionNumber: '02',
      sectionTitle: 'SOLUSI & PRODUK',
      spokenTriggers: ['3 tingkat kecerahan.'],
      visualCues: ['Perlihatkan lampu dilipat rata.'],
    },
    {
      sectionNumber: '03',
      sectionTitle: 'AJAKAN / CTA',
      spokenTriggers: ['Cek keranjang.'],
      visualCues: [],
    },
  ];

  assert.equal(isHookKeywordSection(sections[0], 0), true);
  assert.equal(isHookKeywordSection(sections[1], 1), false);
  assert.equal(
    formatVisualCuesCopyText(sections[0].visualCues),
    'Lampu dinyalakan sentuh satu jari.\nSorot meja belajar remang.'
  );
  assert.equal(
    extractHookVisualCueText(sections),
    'Lampu dinyalakan sentuh satu jari.\nSorot meja belajar remang.'
  );
  assert.equal(
    extractAllVisualCuesText(sections),
    '01. MASALAH AUDIENS\nLampu dinyalakan sentuh satu jari.\nSorot meja belajar remang.\n\n02. SOLUSI & PRODUK\nPerlihatkan lampu dilipat rata.'
  );
});

test('multi-concept visual cue extractors locate hook visual cues and label multiple concepts', () => {
  const concepts = [
    {
      conceptNumber: 1,
      title: 'Konsep 1: Hook Tanpa Visual',
      angle: 'Story',
      keywordSections: [
        {
          sectionNumber: '01',
          sectionTitle: 'HOOK',
          spokenTriggers: ['Buka cerita.'],
          visualCues: [],
        },
        {
          sectionNumber: '02',
          sectionTitle: 'DEMO',
          spokenTriggers: ['Coba produk.'],
          visualCues: ['Zoom bahan kain.'],
        },
      ],
    },
    {
      conceptNumber: 2,
      title: 'Konsep 2: Demo Kuat',
      angle: 'Problem Solution',
      keywordSections: [
        {
          sectionNumber: '01',
          sectionTitle: 'PEMBUKA / HOOK',
          spokenTriggers: ['Cek pencahayaan.'],
          visualCues: ['Nyalakan lampu di meja gelap.'],
        },
      ],
    },
  ];

  assert.equal(extractConceptsHookVisualCueText(concepts), 'Nyalakan lampu di meja gelap.');
  assert.equal(
    extractConceptsAllVisualCuesText(concepts),
    'Skrip_01\n02. DEMO\nZoom bahan kain.\n\n---\n\nSkrip_02\n01. PEMBUKA / HOOK\nNyalakan lampu di meja gelap.'
  );
});

test('copyTextSafely supports 2-arg and 1-arg Android native clipboard bridges', async () => {
  const prevWindow = (globalThis as any).window;
  try {
    let capturedArgs: any[] = [];
    (globalThis as any).window = {
      AndroidPrompterBridge: {
        copyToClipboard: (text: string, toastMsg: string) => {
          capturedArgs = [text, toastMsg];
          return true;
        },
      },
    };

    const ok2 = await copyTextSafely('  Sorot wajah terkejut  ', 'Visual Hook tersalin');
    assert.equal(ok2, true);
    assert.deepEqual(capturedArgs, ['Sorot wajah terkejut', 'Visual Hook tersalin']);

    let legacyArg = '';
    (globalThis as any).window = {
      AndroidFloatingBridge: {
        copyToClipboard: (text: string) => {
          legacyArg = text;
        },
      },
    };
    const ok1 = await copyTextSafely('Close-up produk');
    assert.equal(ok1, true);
    assert.equal(legacyArg, 'Close-up produk');

    const okEmpty = await copyTextSafely('   ');
    assert.equal(okEmpty, false);
  } finally {
    (globalThis as any).window = prevWindow;
  }
});

test('normalizePrompterLineHeight & getTeleprompterBlockGapPx scale spacing tightly and widely', () => {
  assert.equal(normalizePrompterLineHeight(undefined), DEFAULT_PROMPTER_LINE_HEIGHT);
  assert.equal(normalizePrompterLineHeight('invalid'), DEFAULT_PROMPTER_LINE_HEIGHT);
  assert.equal(normalizePrompterLineHeight(0.4), 0.9);
  assert.equal(normalizePrompterLineHeight(1.25), 1.25);
  assert.equal(normalizePrompterLineHeight('3.8'), 2.5);

  const tightGap = getTeleprompterBlockGapPx(0.9, 20, false);
  const midGap = getTeleprompterBlockGapPx(1.55, 20, false);
  const wideGap = getTeleprompterBlockGapPx(2.5, 20, false);
  assert.ok(tightGap < midGap && midGap < wideGap, `Expected monotonic gap: ${tightGap} < ${midGap} < ${wideGap}`);

  const compactTight = getTeleprompterBlockGapPx(0.9, 18, true);
  const compactWide = getTeleprompterBlockGapPx(2.5, 18, true);
  assert.ok(compactTight < compactWide);
});

test('descriptive visualDirection generates visualCues and plainText toggle respects showVisualCues', () => {
  const descriptiveScript: ScriptItem = {
    ...SAMPLE_SCRIPT,
    segments: [
      {
        timeRange: '0-5s',
        segmentName: 'HOOK',
        visualDirection: 'Meja belajar estetik suasana malam',
        spokenDialogue: 'Lampu ini bikin belajar malam jadi fokus banget.',
        overlayText: '',
        strategyNote: '',
      },
    ],
  };

  const sections = buildFallbackKeywordSections(descriptiveScript);
  assert.equal(sections.length, 1);
  assert.ok(sections[0].visualCues && sections[0].visualCues.length > 0);

  const withVisual = formatKeywordSectionsPlainText(sections, true);
  const withoutVisual = formatKeywordSectionsPlainText(sections, false);
  assert.match(withVisual, /Petunjuk Visual:/);
  assert.doesNotMatch(withoutVisual, /Petunjuk Visual:/);
});

test('androidPrompterSettings persists lineHeight and showVisualCues across save/load and native bridge', () => {
  const prevWindow = (globalThis as any).window;
  const prevStorage = (globalThis as any).localStorage;
  const store = new Map<string, string>();
  let syncedJson = '';

  try {
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    };
    (globalThis as any).window = {
      AndroidFloatingBridge: {
        saveFloatingPrompterSettings: (json: string) => {
          syncedJson = json;
        },
      },
    };

    saveAndroidPrompterConfig({
      ...DEFAULT_ANDROID_PROMPTER_CONFIG,
      lineHeight: 1.05,
      showVisualCues: false,
      textFormat: 'keywords',
    });

    const parsedSynced = JSON.parse(syncedJson);
    assert.equal(parsedSynced.lineHeight, 1.05);
    assert.equal(parsedSynced.showVisualCues, false);

    const reloaded = loadAndroidPrompterConfig();
    assert.equal(reloaded.lineHeight, 1.05);
    assert.equal(reloaded.showVisualCues, false);
    assert.equal(reloaded.textFormat, 'keywords');
  } finally {
    (globalThis as any).window = prevWindow;
    (globalThis as any).localStorage = prevStorage;
  }
});
