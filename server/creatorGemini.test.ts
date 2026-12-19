import test from 'node:test';
import assert from 'node:assert/strict';
import {
  callGeminiTextPreferStream,
  callGeminiWithRetry,
  clearGeminiRuntimeTrackersForTesting,
  generateScriptExtras,
  generateTeleprompterFormat,
  setAiClientResolverForTesting,
} from './gemini.ts';
import { generateCreatorBrief } from './creatorGemini.ts';

function makeChunkStream(chunks: Array<{ text?: string; candidates?: any[] }>) {
  return (async function* () {
    for (const chunk of chunks) {
      yield chunk;
    }
  })();
}

test('server callGeminiWithRetry immediately stops unary retries on PROXY_GENERATION_DISABLED and caches proxy-disabled key', async () => {
  const unaryCalls: string[] = [];
  const streamCalls: string[] = [];
  clearGeminiRuntimeTrackersForTesting();

  try {
    setAiClientResolverForTesting(() => ({
      models: {
        generateContent: async (payload: any) => {
          unaryCalls.push(payload.model);
          throw new Error(
            'Failed to call the Gemini API: PROXY_GENERATION_DISABLED: generateContent is not supported'
          );
        },
        generateContentStream: async (payload: any) => {
          streamCalls.push(payload.model);
          return makeChunkStream([{ text: '{"status":"streamed"}' }]);
        },
      } as any,
    }));

    const first = await callGeminiWithRetry(
      { model: 'gemini-3.1-flash-lite', contents: 'Halo' },
      'AIzaSyServerUnaryDisabledKey123'
    );
    assert.equal(first.text, '{"status":"streamed"}');
    assert.equal(unaryCalls.length, 1);
    assert.equal(streamCalls.length, 1);

    unaryCalls.length = 0;
    streamCalls.length = 0;
    const second = await callGeminiWithRetry(
      { model: 'gemini-3.1-flash-lite', contents: 'Halo kedua' },
      'AIzaSyServerUnaryDisabledKey123'
    );
    assert.equal(second.text, '{"status":"streamed"}');
    assert.equal(unaryCalls.length, 0);
    assert.equal(streamCalls.length, 1);
  } finally {
    setAiClientResolverForTesting(null);
    clearGeminiRuntimeTrackersForTesting();
  }
});

test('server generateCreatorBrief uses generateContentStream first when generateContent is blocked', async () => {
  let unaryCalled = 0;
  let streamCalled = 0;
  clearGeminiRuntimeTrackersForTesting();

  try {
    setAiClientResolverForTesting(() => ({
      models: {
        generateContent: async () => {
          unaryCalled++;
          throw new Error(
            'Failed to call the Gemini API: PROXY_GENERATION_DISABLED: generateContent is not supported'
          );
        },
        generateContentStream: async () => {
          streamCalled++;
          return makeChunkStream([
            { text: '', candidates: [{ content: { parts: [{ thought: true, text: 'Thinking' }] } }] },
            {
              text: JSON.stringify({
                topicAndCore: {
                  mainTopic: 'Strategi Konten Edukasi',
                  workingTitle: '3 Cara Bikin Hook Menarik',
                  coreMessage: 'Gunakan masalah audiens di 3 detik pertama',
                },
                keyPoints: {
                  points: ['Mulai dengan pertanyaan relevan', 'Tutup dengan satu CTA jelas'],
                },
                targetAudience: {
                  ageRange: '20-35 tahun',
                  audienceSituation: 'Kreator pemula',
                },
                categoryAndNiche: {
                  category: 'Edukasi Kreator',
                  contentType: 'Edukasi',
                },
              }),
            },
          ]);
        },
      } as any,
    }));

    const brief = await generateCreatorBrief({
      sources: [
        {
          id: 'src-creator-1',
          type: 'text',
          sourceName: 'Ide Hook',
          extractedContent: 'Strategi membuat hook edukasi dalam 3 detik pertama video.',
          status: 'success',
          createdAt: Date.now(),
        },
      ],
      combinedContext: 'Strategi membuat hook edukasi dalam 3 detik pertama video.',
      customApiKey: 'AIzaSyCreatorServerKey987654',
    });

    assert.equal(brief.topicAndCore.mainTopic, 'Strategi Konten Edukasi');
    assert.equal(unaryCalled, 0);
    assert.equal(streamCalled, 1);

    const directPref = await callGeminiTextPreferStream(
      { model: 'gemini-4-hydrogen', contents: 'Test' },
      'AIzaSyCreatorServerKey987654'
    );
    assert.ok(directPref.text.includes('Strategi Konten Edukasi'));
    assert.equal(unaryCalled, 0);
  } finally {
    setAiClientResolverForTesting(null);
    clearGeminiRuntimeTrackersForTesting();
  }
});

test('generateScriptExtras and generateTeleprompterFormat propagate AbortSignal without calling AI when aborted', async () => {
  let called = 0;
  const controller = new AbortController();
  controller.abort();

  try {
    setAiClientResolverForTesting(() => ({
      models: {
        generateContent: async () => {
          called++;
          return { text: '{}' };
        },
        generateContentStream: async () => {
          called++;
          return makeChunkStream([{ text: '{}' }]);
        },
      } as any,
    }));

    const dummyScript: any = {
      id: 'scr-1',
      title: 'Konsep #1',
      voiceoverOnly: 'Halo teman-teman, ini skrip uji coba singkat.',
      segments: [{ segmentNumber: 1, segmentName: 'HOOK', spokenDialogue: 'Halo teman-teman.' }],
    };

    await assert.rejects(
      () =>
        generateScriptExtras({
          script: dummyScript,
          extraType: 'overlay',
          customApiKey: 'AIzaSyAbortTestKey123',
          signal: controller.signal,
        }),
      (err: any) => err?.name === 'AbortError'
    );

    await assert.rejects(
      () =>
        generateTeleprompterFormat({
          script: dummyScript,
          customApiKey: 'AIzaSyAbortTestKey123',
          signal: controller.signal,
        }),
      (err: any) => err?.name === 'AbortError'
    );

    assert.equal(called, 0);
  } finally {
    setAiClientResolverForTesting(null);
  }
});
