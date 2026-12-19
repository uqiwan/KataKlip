import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyVoiceOverPronunciationRules,
  buildPersonalVoiceProfileFromRaw,
  buildVoiceOverStyleInstruction,
  countMatchedPronunciationTerms,
  normalizeVoiceOverPronunciationRules,
} from './voiceOverPrompts';

test('buildPersonalVoiceProfileFromRaw parses recommended voice and applies fallbacks', () => {
  const validProfile = buildPersonalVoiceProfileFromRaw({
    rawJsonText: '```json\n{"pitchRegister":"Bariton hangat","timbre":"Jelas & ramah","recommendedBaseVoice":"Orus","summary":"Suara mantap."}\n```',
    profileName: '  Suara Host Utama  ',
    durationSeconds: 7.4,
  });

  assert.equal(validProfile.name, 'Suara Host Utama');
  assert.equal(validProfile.durationSeconds, 7);
  assert.equal(validProfile.recommendedBaseVoice, 'Orus');
  assert.equal(validProfile.analysis.pitchRegister, 'Bariton hangat');
  assert.equal(validProfile.replicationMode, 'audio_analysis_voice_design');

  const fallbackProfile = buildPersonalVoiceProfileFromRaw({
    rawJsonText: '{"recommendedBaseVoice":"InvalidModelVoice"}',
    profileName: '',
    durationSeconds: 0,
  });

  assert.equal(fallbackProfile.name, 'Suara Saya');
  assert.equal(fallbackProfile.durationSeconds, 5);
  assert.equal(fallbackProfile.recommendedBaseVoice, 'Puck');
});

test('buildVoiceOverStyleInstruction avoids duplicate mood instruction for personal_signature', () => {
  const personalProfile = buildPersonalVoiceProfileFromRaw({
    rawJsonText: JSON.stringify({
      pitchRegister: 'Alto hangat',
      timbre: 'Ramah & jernih',
      intonation: 'Natural ekspresif',
      rhythm: 'Sedang mengalir',
      deliveryCharacter: 'Sahabat terpercaya',
      recommendedBaseVoice: 'Kore',
      speechStylePrompt: 'Warm trustworthy Indonesian narrator.',
    }),
    profileName: 'Nadia Host',
    durationSeconds: 8,
  });

  const sigResult = buildVoiceOverStyleInstruction({
    voiceMode: 'personal',
    personalProfile,
    style: 'personal_signature',
    pace: 'normal_natural',
    accent: 'netral_indonesia',
  });

  assert.equal(sigResult.isPersonal, true);
  assert.equal(sigResult.selectedVoice, 'Kore');
  assert.ok(sigResult.styleInstruction.includes('Voice Design persona for "Nadia Host"'));
  assert.equal(sigResult.styleInstruction.includes('Delivery mood adaptation:'), false);
  assert.equal(sigResult.styleInstruction.includes('Delivery style:'), false);

  const adaptedResult = buildVoiceOverStyleInstruction({
    voiceMode: 'personal',
    personalProfile,
    style: 'review_jujur_ekspresif',
    pace: 'cepat_dinamis',
    accent: 'betawi_jakarta',
  });

  assert.ok(adaptedResult.styleInstruction.includes('Voice Design persona for "Nadia Host"'));
  assert.ok(adaptedResult.styleInstruction.includes('Delivery mood adaptation:'));
});

test('buildVoiceOverStyleInstruction handles preset mode and invalid preset fallback', () => {
  const presetResult = buildVoiceOverStyleInstruction({
    voiceMode: 'preset',
    presetVoice: 'Fenrir',
    style: 'promo_hype',
    pace: 'normal_natural',
    accent: 'netral_indonesia',
  });

  assert.equal(presetResult.isPersonal, false);
  assert.equal(presetResult.selectedVoice, 'Fenrir');
  assert.ok(presetResult.styleInstruction.includes('Voice character & melodic prosody (Pria Antusias & Kuat):'));
  assert.ok(presetResult.styleInstruction.includes('Delivery style:'));
  assert.ok(presetResult.styleInstruction.includes('mendayu alami'));

  const invalidFallback = buildVoiceOverStyleInstruction({
    voiceMode: 'preset',
    presetVoice: 'UnknownVoice' as any,
  });
  assert.equal(invalidFallback.selectedVoice, 'Puck');
  assert.ok(invalidFallback.styleInstruction.includes('Voice character & melodic prosody (Pria Energik & Cerah):'));
});

test('normalizeVoiceOverPronunciationRules sanitizes, deduplicates, and caps rules', () => {
  const cleaned = normalizeVoiceOverPronunciationRules([
    { id: 'r1', term: '  Skincare  ', spokenAs: ' skinker ' },
    { id: 'r2', term: 'skincare', spokenAs: 'duplikat' },
    { id: 'r3', term: '', spokenAs: 'kosong' },
    { term: 'COD', spokenAs: 'si o di' },
  ]);

  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].term, 'Skincare');
  assert.equal(cleaned[0].spokenAs, 'skinker');
  assert.equal(cleaned[1].term, 'COD');
  assert.equal(cleaned[1].spokenAs, 'si o di');
  assert.ok(cleaned[1].id.length > 0);
});

test('applyVoiceOverPronunciationRules substitutes whole words/phrases cleanly without touching partial matches', () => {
  const rules = [
    { id: '1', term: 'CO', spokenAs: 'si o' },
    { id: '2', term: 'Free Ongkir', spokenAs: 'fri ongkir' },
    { id: '3', term: 'Ongkir', spokenAs: 'ongkos kirim' },
    { id: '4', term: 'Skincare', spokenAs: 'skinker' },
  ];

  const input = 'Cocok buat skincare harian, yuk langsung CO sekarang mumpung Free Ongkir ya!';
  const result = applyVoiceOverPronunciationRules(input, rules);

  assert.equal(result.appliedCount, 3);
  assert.equal(
    result.text,
    'Cocok buat skinker harian, yuk langsung si o sekarang mumpung fri ongkir ya!'
  );
  assert.equal(countMatchedPronunciationTerms(input, rules), 3);
});
