import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VOICE_OVER_SETTINGS,
  PRESET_VOICES,
  VOICE_ACCENTS,
  VOICE_PACES,
  VOICE_STYLES,
  VOICE_TEST_SAMPLE_TEXT,
  getVoiceStyleById,
  isValidVoiceStyleId,
} from './voiceOverConfig';

test('personal_signature voice style exists and is selectable', () => {
  assert.equal(isValidVoiceStyleId('personal_signature'), true);
  const style = getVoiceStyleById('personal_signature');
  assert.equal(style.id, 'personal_signature');
  assert.equal(style.label, 'Gaya Suara Personal');
  assert.equal(VOICE_STYLES[0].id, 'personal_signature');
});

test('getVoiceStyleById falls back cleanly for unknown style id', () => {
  const fallback = getVoiceStyleById('non_existent_style');
  assert.equal(fallback.id, DEFAULT_VOICE_OVER_SETTINGS.style);
});

test('all 8 preset voices include dynamic melodic prosodyInstruction and sample test text is populated', () => {
  assert.equal(PRESET_VOICES.length, 8);
  assert.ok(VOICE_TEST_SAMPLE_TEXT.trim().length > 40);

  for (const voice of PRESET_VOICES) {
    assert.ok(
      typeof voice.prosodyInstruction === 'string' && voice.prosodyInstruction.trim().length > 20,
      `Preset voice ${voice.id} must define a detailed prosodyInstruction`
    );
    assert.match(voice.prosodyInstruction, /melodic|pitch|intonation|mendayu|cadence/i);
  }

  for (const style of VOICE_STYLES) {
    assert.match(style.directionPrompt, /melodic|pitch|intonation|mendayu/i);
  }
  for (const pace of VOICE_PACES) {
    assert.match(pace.directionPrompt, /melodic|pitch|cadence|mendayu/i);
  }
  for (const accent of VOICE_ACCENTS) {
    assert.match(accent.directionPrompt, /melodic|pitch|cadence|mendayu|intonation/i);
  }
});

test('preset voices place Pria first, Wanita below, and Puck (Pria Energik & Cerah) is default', () => {
  assert.equal(DEFAULT_VOICE_OVER_SETTINGS.selectedPresetVoice, 'Puck');
  assert.equal(PRESET_VOICES[0].id, 'Puck');
  assert.equal(PRESET_VOICES[0].label, 'Pria Energik & Cerah');
  assert.deepEqual(
    PRESET_VOICES.slice(0, 4).map((v) => v.gender),
    ['Pria', 'Pria', 'Pria', 'Pria']
  );
  assert.deepEqual(
    PRESET_VOICES.slice(4, 8).map((v) => v.gender),
    ['Wanita', 'Wanita', 'Wanita', 'Wanita']
  );
});
