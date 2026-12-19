/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PersonalVoiceProfile, PresetVoiceId } from '../types/voiceOver';

export interface AcousticVoiceMetrics {
  durationSeconds: number;
  rmsEnergy: number;
  estimatedPitchHz: number;
  speechActivityRatio: number;
  recommendedBaseVoice: PresetVoiceId;
  pitchRegister: string;
  timbre: string;
  intonation: string;
  rhythm: string;
  energy: string;
  deliveryCharacter: string;
  speechStylePrompt: string;
}

/**
 * Downsamples mono Float32 audio samples to a lower target sample rate using box-averaging.
 */
export function downsampleFloat32(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (!samples.length || fromRate <= 0 || toRate <= 0 || fromRate === toRate) {
    return samples;
  }
  if (toRate > fromRate) {
    return samples;
  }

  const ratio = fromRate / toRate;
  const newLength = Math.max(1, Math.floor(samples.length / ratio));
  const result = new Float32Array(newLength);

  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.min(
      samples.length,
      Math.round((offsetResult + 1) * ratio)
    );
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += samples[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return result;
}

/**
 * Encodes mono Float32 audio samples (-1..1) into a standard 16-bit PCM RIFF/WAVE byte array.
 */
export function encodePcm16MonoWav(
  samples: Float32Array,
  sampleRate = 16000
): Uint8Array {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Computes acoustic voice metrics directly from PCM waveform samples.
 */
export function analyzeFloat32Acoustics(
  samples: Float32Array,
  sampleRate: number
): AcousticVoiceMetrics {
  const safeRate = sampleRate > 0 ? sampleRate : 16000;
  const durationSeconds = Math.max(1, Math.round(samples.length / safeRate));

  let sumSq = 0;
  let activeFrames = 0;
  const frameSize = Math.max(160, Math.floor(safeRate * 0.02)); // 20ms
  const totalFrames = Math.max(1, Math.floor(samples.length / frameSize));
  const frameEnergies: number[] = [];

  for (let f = 0; f < totalFrames; f++) {
    const start = f * frameSize;
    let frameSum = 0;
    for (let i = 0; i < frameSize && start + i < samples.length; i++) {
      const s = samples[start + i];
      frameSum += s * s;
    }
    const rms = Math.sqrt(frameSum / frameSize);
    frameEnergies.push(rms);
    sumSq += frameSum;
    if (rms > 0.015) activeFrames++;
  }

  const rmsEnergy = samples.length > 0 ? Math.sqrt(sumSq / samples.length) : 0.05;
  const speechActivityRatio = totalFrames > 0 ? activeFrames / totalFrames : 0.6;

  // Estimate fundamental pitch via autocorrelation on the loudest voiced window
  let bestFrameIdx = 0;
  let maxFrameEnergy = 0;
  for (let i = 0; i < frameEnergies.length; i++) {
    if (frameEnergies[i] > maxFrameEnergy) {
      maxFrameEnergy = frameEnergies[i];
      bestFrameIdx = i;
    }
  }

  const winStart = Math.max(0, bestFrameIdx * frameSize - frameSize);
  const winLen = Math.min(Math.floor(safeRate * 0.06), samples.length - winStart);
  let estimatedPitchHz = 165;

  if (winLen > 200) {
    const minLag = Math.max(1, Math.floor(safeRate / 320)); // ~320 Hz max
    const maxLag = Math.min(Math.floor(winLen / 2), Math.floor(safeRate / 75)); // ~75 Hz min
    let bestLag = 0;
    let bestCorr = -Infinity;

    for (let lag = minLag; lag <= maxLag; lag++) {
      let corr = 0;
      for (let i = 0; i < winLen - lag; i++) {
        corr += samples[winStart + i] * samples[winStart + i + lag];
      }
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }

    if (bestLag > 0 && bestCorr > 0) {
      estimatedPitchHz = Math.round(safeRate / bestLag);
    }
  }

  const isLowMale = estimatedPitchHz < 135;
  const isMidMale = estimatedPitchHz >= 135 && estimatedPitchHz < 165;
  const isMidFemale = estimatedPitchHz >= 165 && estimatedPitchHz < 215;

  let recommendedBaseVoice: PresetVoiceId = 'Puck';
  let pitchRegister = 'Menengah natural';
  let timbre = 'Hangat & komunikatif';

  if (isLowMale) {
    recommendedBaseVoice = rmsEnergy > 0.09 ? 'Fenrir' : 'Charon';
    pitchRegister = 'Bariton rendah mantap';
    timbre = rmsEnergy > 0.09 ? 'Kuat & berwibawa' : 'Dalam & meyakinkan';
  } else if (isMidMale) {
    recommendedBaseVoice = rmsEnergy > 0.08 ? 'Puck' : 'Orus';
    pitchRegister = 'Tenor natural ekspresif';
    timbre = rmsEnergy > 0.08 ? 'Cerah & energik' : 'Hangat & persuasif';
  } else if (isMidFemale) {
    recommendedBaseVoice = rmsEnergy > 0.08 ? 'Kore' : 'Aoede';
    pitchRegister = 'Alto jernih sedang';
    timbre = rmsEnergy > 0.08 ? 'Tegas & artikulatif' : 'Ramah & hangat';
  } else {
    recommendedBaseVoice = rmsEnergy > 0.08 ? 'Zephyr' : 'Leda';
    pitchRegister = 'Sopran ringan segar';
    timbre = rmsEnergy > 0.08 ? 'Ceria & lincah' : 'Santai & kekinian';
  }

  const energy =
    rmsEnergy > 0.1
      ? 'Antusias tinggi & bertenaga'
      : rmsEnergy > 0.045
      ? 'Seimbang & ekspresif'
      : 'Tenang, lembut & akrab';

  const rhythm =
    speechActivityRatio > 0.72
      ? 'Cepat & padat minim jeda'
      : speechActivityRatio > 0.45
      ? 'Mengalir dengan jeda alami'
      : 'Santai dengan jeda napas jelas';

  const intonation =
    rmsEnergy > 0.085
      ? 'Dinamis dengan penekanan kuat pada kata kunci'
      : 'Halus dengan naik-turun nada natural';

  const deliveryCharacter =
    rmsEnergy > 0.085
      ? 'Energik, lugas & persuasif'
      : 'Akrab, hangat & komunikatif';

  const speechStylePrompt = `Natural Indonesian creator voice with ${pitchRegister.toLowerCase()} (~${estimatedPitchHz}Hz), ${timbre.toLowerCase()} timbre, ${rhythm.toLowerCase()}, and ${energy.toLowerCase()} delivery.`;

  return {
    durationSeconds,
    rmsEnergy,
    estimatedPitchHz,
    speechActivityRatio,
    recommendedBaseVoice,
    pitchRegister,
    timbre,
    intonation,
    rhythm,
    energy,
    deliveryCharacter,
    speechStylePrompt,
  };
}

export function buildFallbackPersonalVoiceProfile(params: {
  profileName: string;
  durationSeconds: number;
  acoustics?: AcousticVoiceMetrics | null;
}): PersonalVoiceProfile {
  const safeName = (params.profileName || 'Suara Saya').trim().slice(0, 60) || 'Suara Saya';
  const a = params.acoustics;
  const recommendedBaseVoice: PresetVoiceId = a?.recommendedBaseVoice || 'Puck';
  const pitchRegister = a?.pitchRegister || 'Menengah natural';
  const timbre = a?.timbre || 'Hangat & komunikatif';
  const intonation = a?.intonation || 'Ekspresif dengan penekanan alami';
  const rhythm = a?.rhythm || 'Mengalir dengan jeda alami';
  const energy = a?.energy || 'Seimbang & antusias';
  const deliveryCharacter = a?.deliveryCharacter || 'Komunikatif & dekat dengan audiens';
  const speechStylePrompt =
    a?.speechStylePrompt ||
    'Warm, natural Indonesian conversational voice with balanced mid-range pitch, expressive phrasing, and friendly relatable cadence.';

  const now = Date.now();
  return {
    id: `voice-${now}-${Math.random().toString(36).slice(2, 7)}`,
    name: safeName,
    createdAt: now,
    updatedAt: now,
    durationSeconds: Math.max(1, Math.round(a?.durationSeconds || params.durationSeconds || 5)),
    replicationMode: 'audio_analysis_voice_design',
    replicationNote:
      'Profil suara personal aktif dengan pencocokan karakter nada, warna vokal, intonasi, dan ritme.',
    recommendedBaseVoice,
    analysis: {
      pitchRegister,
      timbre,
      intonation,
      accentNuance: 'Indonesia natural',
      rhythm,
      energy,
      deliveryCharacter,
      recommendedBaseVoice,
      speechStylePrompt,
      summary: `Karakter suara "${safeName}" berhasil direkam dengan register ${pitchRegister.toLowerCase()}, warna ${timbre.toLowerCase()}, dan gaya ${deliveryCharacter.toLowerCase()}.`,
    },
  };
}

/**
 * Decodes any browser audio recording (WebM/MP4/OGG/WAV) into mono 16kHz PCM WAV
 * plus acoustic metrics so Gemini multimodal analysis never rejects codec containers.
 */
export async function convertAudioBlobToWav(
  blob: Blob,
  targetSampleRate = 16000
): Promise<{
  wavBlob: Blob;
  durationSeconds: number;
  acousticProfile: AcousticVoiceMetrics | null;
}> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as any).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    return { wavBlob: blob, durationSeconds: 5, acousticProfile: null };
  }

  const audioCtx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));

    // Mix down channels to mono Float32Array
    const len = audioBuffer.length;
    const numChannels = Math.max(1, audioBuffer.numberOfChannels);
    const mono = new Float32Array(len);
    for (let ch = 0; ch < numChannels; ch++) {
      const chData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        mono[i] += chData[i] / numChannels;
      }
    }

    const acousticProfile = analyzeFloat32Acoustics(mono, audioBuffer.sampleRate);
    const downsampled = downsampleFloat32(mono, audioBuffer.sampleRate, targetSampleRate);
    const wavBytes = encodePcm16MonoWav(downsampled, targetSampleRate);
    const wavBuffer = new ArrayBuffer(wavBytes.byteLength);
    new Uint8Array(wavBuffer).set(wavBytes);
    const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });

    return {
      wavBlob,
      durationSeconds: acousticProfile.durationSeconds,
      acousticProfile,
    };
  } catch {
    return { wavBlob: blob, durationSeconds: 5, acousticProfile: null };
  } finally {
    audioCtx.close().catch(() => {});
  }
}
