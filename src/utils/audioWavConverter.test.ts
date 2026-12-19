import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeFloat32Acoustics,
  buildFallbackPersonalVoiceProfile,
  downsampleFloat32,
  encodePcm16MonoWav,
} from './audioWavConverter';

test('downsampleFloat32 reduces 48kHz buffer down to 16kHz preserving approximate duration', () => {
  const input = new Float32Array(48000);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin((2 * Math.PI * 180 * i) / 48000) * 0.25;
  }
  const output = downsampleFloat32(input, 48000, 16000);
  assert.equal(output.length, 16000);
});

test('encodePcm16MonoWav produces valid RIFF/WAVE PCM16 header and expected byte length', () => {
  const samples = new Float32Array(1600);
  const wav = encodePcm16MonoWav(samples, 16000);
  assert.equal(wav.byteLength, 44 + 1600 * 2);
  const header = String.fromCharCode(wav[0], wav[1], wav[2], wav[3]);
  const waveTag = String.fromCharCode(wav[8], wav[9], wav[10], wav[11]);
  assert.equal(header, 'RIFF');
  assert.equal(waveTag, 'WAVE');
});

test('analyzeFloat32Acoustics detects low baritone pitch vs high soprano pitch accurately', () => {
  const sampleRate = 16000;
  const len = sampleRate * 2;

  const lowSamples = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    lowSamples[i] = Math.sin((2 * Math.PI * 110 * i) / sampleRate) * 0.14;
  }
  const lowMetrics = analyzeFloat32Acoustics(lowSamples, sampleRate);
  assert.ok(lowMetrics.estimatedPitchHz >= 95 && lowMetrics.estimatedPitchHz <= 125);
  assert.equal(lowMetrics.recommendedBaseVoice, 'Fenrir');

  const highSamples = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    highSamples[i] = Math.sin((2 * Math.PI * 240 * i) / sampleRate) * 0.09;
  }
  const highMetrics = analyzeFloat32Acoustics(highSamples, sampleRate);
  assert.ok(highMetrics.estimatedPitchHz >= 220 && highMetrics.estimatedPitchHz <= 260);
  assert.equal(highMetrics.recommendedBaseVoice, 'Leda');
});

test('buildFallbackPersonalVoiceProfile returns complete selectable PersonalVoiceProfile', () => {
  const profile = buildFallbackPersonalVoiceProfile({
    profileName: 'Suara Host Utama',
    durationSeconds: 6,
    acoustics: null,
  });
  assert.equal(profile.name, 'Suara Host Utama');
  assert.equal(profile.durationSeconds, 6);
  assert.ok(profile.recommendedBaseVoice.length > 0);
  assert.ok(profile.analysis.speechStylePrompt.length > 10);
});
