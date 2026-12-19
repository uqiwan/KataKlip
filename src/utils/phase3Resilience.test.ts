import test from 'node:test';
import assert from 'node:assert/strict';
import {
  directRefineScript,
  directGenerateScriptExtras,
  directGenerateTeleprompterFormat,
} from '../services/directGeminiService';
import {
  directAnalyzeRecordedVoice,
  directGenerateVoiceOver,
  directPreviewPresetVoice,
} from '../services/directVoiceOverService';
import type { GenerationConfig, ProductBrief, ScriptItem } from '../types';

const sampleBrief: ProductBrief = {
  name: 'Botol Tumbler Stainless',
  category: 'Home & Living',
  description: 'Botol minum tahan panas dan dingin 12 jam.',
  features: ['Double wall'],
  benefits: ['Minuman tetap segar'],
  audience: 'Pekerja kantoran',
  painPoints: ['Air cepat hangat'],
  restrictions: [],
  sources: [],
  conflicts: [],
};

const sampleConfig: GenerationConfig = {
  scriptCount: 1,
  durationSeconds: 30,
  style: 'Natural conversational',
  audiencePersona: 'Auto',
  angleMode: 'auto',
  selectedAngles: [],
  hookType: 'Auto',
  demoMethod: 'Auto',
  ctaType: 'Auto',
  sellingIntensity: 'Balanced',
  priceAnchoringEnabled: false,
  urgencyEnabled: false,
  pronouns: 'aku/saya',
};

const sampleScript: ScriptItem = {
  id: 'scr-1',
  title: 'Konsep #1: Tes',
  angle: 'Problem-Solution',
  persona: 'Karyawan',
  differentiator: 'Tahan 12 jam',
  hookType: 'Curiosity',
  triggers: [],
  estimatedDurationSeconds: 30,
  spokenWordCount: 15,
  durationStatus: 'ok',
  segments: [
    {
      segmentName: 'HOOK',
      timeRange: '00-03s',
      visualDirection: 'Pegang tumbler di meja kerja',
      spokenDialogue: 'Capek kopi cepat dingin di kantor?',
      overlayText: 'Kopi cepat dingin?',
      strategyNote: 'Relatable hook',
    },
  ],
  voiceoverOnly: 'Capek kopi cepat dingin di kantor?',
  qualityChecklist: [],
  warnings: [],
};

test('Direct Gemini script refinement, extras, and teleprompter reject immediately when AbortSignal is already aborted', async () => {
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () =>
      directRefineScript({
        script: sampleScript,
        productBrief: sampleBrief,
        config: sampleConfig,
        refinementType: 'short',
        apiKey: 'AIzaSyTestFakeKey123456',
        signal: controller.signal,
      }),
    (err: any) => err?.name === 'AbortError'
  );

  await assert.rejects(
    () =>
      directGenerateScriptExtras({
        script: sampleScript,
        productBrief: sampleBrief,
        extraType: 'caption',
        apiKey: 'AIzaSyTestFakeKey123456',
        signal: controller.signal,
      }),
    (err: any) => err?.name === 'AbortError'
  );

  await assert.rejects(
    () =>
      directGenerateTeleprompterFormat({
        script: sampleScript,
        productBrief: sampleBrief,
        apiKey: 'AIzaSyTestFakeKey123456',
        signal: controller.signal,
      }),
    (err: any) => err?.name === 'AbortError'
  );
});

test('Direct Voice Over preview, analysis, and generation reject immediately when AbortSignal is already aborted', async () => {
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () =>
      directPreviewPresetVoice({
        voiceId: 'Kore',
        apiKey: 'AIzaSyTestFakeKey123456',
        signal: controller.signal,
      }),
    (err: any) => err?.name === 'AbortError'
  );

  await assert.rejects(
    () =>
      directAnalyzeRecordedVoice({
        audioBase64: 'UklGRiQAAABXQVZF',
        mimeType: 'audio/wav',
        profileName: 'Tes',
        durationSeconds: 3,
        apiKey: 'AIzaSyTestFakeKey123456',
        signal: controller.signal,
      }),
    (err: any) => err?.name === 'AbortError'
  );

  await assert.rejects(
    () =>
      directGenerateVoiceOver({
        text: 'Halo semuanya ini contoh teks voice over.',
        voiceMode: 'preset',
        presetVoice: 'Kore',
        style: 'review_jujur_ekspresif',
        pace: 'normal_natural',
        accent: 'netral_indonesia',
        apiKey: 'AIzaSyTestFakeKey123456',
        signal: controller.signal,
      }),
    (err: any) => err?.name === 'AbortError'
  );
});
