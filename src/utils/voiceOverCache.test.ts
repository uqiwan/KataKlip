import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVoiceOverCacheKey,
  buildVoiceOverSettingsSignature,
  clearVoiceOverCache,
  hashVoiceOverText,
  loadCachedVoiceOver,
  saveCachedVoiceOver,
  saveCachedVoiceOverSrt,
  shouldUseCachedSrt,
  shouldUseCachedVoiceOver,
} from './voiceOverCache';

test('buildVoiceOverCacheKey prefers scriptId when available and differentiates scripts', () => {
  const keyA = buildVoiceOverCacheKey({
    scriptId: 'script-1',
    scriptNumber: 1,
    productName: 'Serum Wajah',
    sourceText: 'Halo semuanya',
  });
  const keyB = buildVoiceOverCacheKey({
    scriptId: 'script-2',
    scriptNumber: 2,
    productName: 'Serum Wajah',
    sourceText: 'Halo semuanya',
  });
  assert.equal(keyA, 'script:script-1');
  assert.equal(keyB, 'script:script-2');
  assert.notEqual(keyA, keyB);
});

test('shouldUseCachedVoiceOver validates sourceTextHash and non-empty blob', () => {
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/wav' });
  const entry = {
    cacheKey: 'script:s1',
    sourceTextHash: hashVoiceOverText('Halo  semuanya\n'),
    voText: 'Halo semuanya versi edit',
    audioBlob: blob,
    voiceUsed: 'Kore' as const,
    modelUsed: 'gemini-2.5-flash-preview-tts',
    replicationMode: 'preset' as const,
    createdAt: 1000,
    updatedAt: 1000,
  };

  assert.equal(shouldUseCachedVoiceOver(entry, 'Halo semuanya'), true);
  assert.equal(shouldUseCachedVoiceOver(entry, 'Teks baru yang berbeda'), false);
  assert.equal(
    shouldUseCachedVoiceOver({ ...entry, audioBlob: new Blob([]) }, 'Halo semuanya'),
    false
  );
  assert.equal(shouldUseCachedVoiceOver(null, 'Halo semuanya'), false);
});

test('saveCachedVoiceOver and loadCachedVoiceOver persist and overwrite entries cleanly', async () => {
  await clearVoiceOverCache();
  const key = buildVoiceOverCacheKey({
    scriptId: 'script-persist-1',
    sourceText: 'Naskah konsep satu',
  });

  const firstBlob = new Blob([new Uint8Array([10, 20, 30])], { type: 'audio/wav' });
  await saveCachedVoiceOver({
    cacheKey: key,
    sourceTextHash: hashVoiceOverText('Naskah konsep satu'),
    voText: 'Naskah konsep satu',
    audioBlob: firstBlob,
    voiceUsed: 'Kore',
    modelUsed: 'gemini-2.5-flash-preview-tts',
    replicationMode: 'preset',
    createdAt: 100,
    updatedAt: 100,
  });

  const loaded = await loadCachedVoiceOver(key);
  assert.ok(loaded);
  assert.equal(loaded.voiceUsed, 'Kore');
  assert.equal(loaded.audioBlob.size, 3);
  assert.equal(shouldUseCachedVoiceOver(loaded, 'Naskah konsep satu'), true);

  // Manual regenerate ("Buat Ulang") overwrites saved entry
  const regeneratedBlob = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: 'audio/wav' });
  await saveCachedVoiceOver({
    cacheKey: key,
    sourceTextHash: hashVoiceOverText('Naskah konsep satu'),
    voText: 'Naskah konsep satu',
    audioBlob: regeneratedBlob,
    voiceUsed: 'Puck',
    modelUsed: 'gemini-2.5-flash-preview-tts',
    replicationMode: 'preset',
    createdAt: 100,
    updatedAt: 200,
  });

  const reloaded = await loadCachedVoiceOver(key);
  assert.ok(reloaded);
  assert.equal(reloaded.voiceUsed, 'Puck');
  assert.equal(reloaded.audioBlob.size, 6);
  assert.equal(reloaded.updatedAt, 200);
});

test('estimateWavBlobDurationSeconds computes exact WAV duration from RIFF header', async () => {
  const { estimateWavBlobDurationSeconds } = await import('./voiceOverCache');
  const dataSize = 48000; // 1 second at 24kHz mono 16-bit (48000 bytes/sec)
  const wav = new Uint8Array(44 + dataSize);
  const dv = new DataView(wav.buffer);
  const writeStr = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) wav[o + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, 24000, true);
  dv.setUint32(28, 48000, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataSize, true);

  const dur = await estimateWavBlobDurationSeconds(new Blob([wav], { type: 'audio/wav' }));
  assert.equal(dur, 1);
});

test('shouldUseCachedVoiceOver invalidates cached entry when VO settingsSignature changes', () => {
  const sigA = buildVoiceOverSettingsSignature({
    voiceMode: 'preset',
    selectedPresetVoice: 'Kore',
    style: 'review_jujur_ekspresif',
    pace: 'normal_natural',
    accent: 'netral_indonesia',
  });
  const sigB = buildVoiceOverSettingsSignature({
    voiceMode: 'preset',
    selectedPresetVoice: 'Aoede',
    style: 'storytelling_akrab',
    pace: 'normal_natural',
    accent: 'netral_indonesia',
  });
  assert.notEqual(sigA, sigB);

  const entry = {
    cacheKey: 'script:s-sig',
    sourceTextHash: hashVoiceOverText('Teks skrip uji'),
    settingsSignature: sigA,
    voText: 'Teks skrip uji',
    audioBlob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/wav' }),
    voiceUsed: 'Kore' as const,
    modelUsed: 'gemini-2.5-flash-preview-tts',
    replicationMode: 'preset' as const,
    createdAt: 1000,
    updatedAt: 1000,
  };

  assert.equal(shouldUseCachedVoiceOver(entry, 'Teks skrip uji', sigA), true);
  assert.equal(shouldUseCachedVoiceOver(entry, 'Teks skrip uji', sigB), false);
});

test('buildVoiceOverSettingsSignature reflects pronunciationRules changes cleanly', () => {
  const base = buildVoiceOverSettingsSignature({
    voiceMode: 'preset',
    selectedPresetVoice: 'Kore',
    pronunciationRules: [],
  });
  const withRule = buildVoiceOverSettingsSignature({
    voiceMode: 'preset',
    selectedPresetVoice: 'Kore',
    pronunciationRules: [{ id: 'p1', term: 'Skincare', spokenAs: 'skinker' }],
  });
  assert.notEqual(base, withRule);
});

test('saveCachedVoiceOverSrt & shouldUseCachedSrt persist aligned SRT and invalidate on text or settings change', async () => {
  await clearVoiceOverCache();
  const text = 'Serum vitamin C bikin kulit lebih cerah setiap pagi.';
  const sigA = buildVoiceOverSettingsSignature({
    voiceMode: 'preset',
    selectedPresetVoice: 'Kore',
  });
  const sigB = buildVoiceOverSettingsSignature({
    voiceMode: 'preset',
    selectedPresetVoice: 'Aoede',
  });
  const key = buildVoiceOverCacheKey({
    scriptId: 'scr-srt-persist-1',
    sourceText: text,
  });

  await saveCachedVoiceOver({
    cacheKey: key,
    sourceTextHash: hashVoiceOverText(text),
    settingsSignature: sigA,
    voText: text,
    audioBlob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/wav' }),
    voiceUsed: 'Kore',
    modelUsed: 'gemini-2.5-flash-preview-tts',
    replicationMode: 'preset',
    createdAt: 1000,
    updatedAt: 1000,
  });

  const sampleSrt = '1\n00:00:00,000 --> 00:00:02,400\nSerum vitamin C bikin kulit cerah.\n';
  await saveCachedVoiceOverSrt({
    cacheKey: key,
    sourceText: text,
    settingsSignature: sigA,
    srtText: sampleSrt,
    cueSegmentMap: [0, 1],
    srtMethod: 'ffmpeg_silence_align',
  });

  const reloaded = await loadCachedVoiceOver(key);
  assert.ok(reloaded);
  assert.equal(reloaded.srtText, sampleSrt);
  assert.deepEqual(reloaded.cueSegmentMap, [0, 1]);
  assert.equal(shouldUseCachedSrt(reloaded, text, sigA), true);
  assert.equal(shouldUseCachedSrt(reloaded, 'Teks sudah diedit', sigA), false);
  assert.equal(shouldUseCachedSrt(reloaded, text, sigB), false);

  // client_fallback SRT is skipped unless allowClientFallback is explicitly enabled
  await saveCachedVoiceOverSrt({
    cacheKey: key,
    sourceText: text,
    settingsSignature: sigA,
    srtText: sampleSrt,
    cueSegmentMap: [0],
    srtMethod: 'client_fallback',
  });
  const reloadedFallback = await loadCachedVoiceOver(key);
  assert.equal(shouldUseCachedSrt(reloadedFallback, text, sigA), false);
  assert.equal(
    shouldUseCachedSrt(reloadedFallback, text, sigA, { allowClientFallback: true }),
    true
  );
});

test('isManualUnique voice over and aligned SRT are reused even when global settingsSignature changes, unless text changes', async () => {
  await clearVoiceOverCache();
  const text = 'Serum vitamin C bikin kulit lebih cerah setiap pagi.';
  const sigA = buildVoiceOverSettingsSignature({
    voiceMode: 'preset',
    selectedPresetVoice: 'Kore',
  });
  const sigB = buildVoiceOverSettingsSignature({
    voiceMode: 'preset',
    selectedPresetVoice: 'Aoede',
  });
  const key = buildVoiceOverCacheKey({
    scriptId: 'scr-manual-unique-1',
    sourceText: text,
  });

  await saveCachedVoiceOver({
    cacheKey: key,
    sourceTextHash: hashVoiceOverText(text),
    settingsSignature: sigA,
    voText: text,
    audioBlob: new Blob([new Uint8Array([5, 6, 7, 8])], { type: 'audio/wav' }),
    voiceUsed: 'Kore',
    modelUsed: 'gemini-2.5-flash-preview-tts',
    replicationMode: 'preset',
    isManualUnique: true,
    createdAt: 1000,
    updatedAt: 1000,
  });

  const sampleSrt = '1\n00:00:00,000 --> 00:00:02,400\nSerum vitamin C bikin kulit cerah.\n';
  await saveCachedVoiceOverSrt({
    cacheKey: key,
    sourceText: text,
    settingsSignature: sigA,
    srtText: sampleSrt,
    cueSegmentMap: [0],
    srtMethod: 'ffmpeg_silence_align',
  });

  const reloaded = await loadCachedVoiceOver(key);
  assert.ok(reloaded);
  assert.equal(reloaded.isManualUnique, true);
  // Preserved even when global settings changed from sigA to sigB
  assert.equal(shouldUseCachedVoiceOver(reloaded, text, sigB), true);
  assert.equal(shouldUseCachedSrt(reloaded, text, sigB), true);
  // Still invalidated if script narration text was edited
  assert.equal(shouldUseCachedVoiceOver(reloaded, 'Teks sudah berubah', sigB), false);
  assert.equal(shouldUseCachedSrt(reloaded, 'Teks sudah berubah', sigB), false);
});

