/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Rencana } from '../types/clipcut';
import {
  computeSelectiveDiegeticWindows,
  extractVoSilenceWindowsFromSlots,
  resolveApexOrJCutSfxTiming,
  type TimelineInterval,
} from '../../shared/clipcutEditorialBrain';

const sfxArrayBufferCache = new Map<string, ArrayBuffer>();

async function fetchSfxArrayBuffer(filename: string): Promise<ArrayBuffer | null> {
  if (sfxArrayBufferCache.has(filename)) {
    return sfxArrayBufferCache.get(filename)!.slice(0);
  }
  try {
    const resp = await fetch(`/assets/clipcut/sfx/${filename}`);
    if (!resp.ok) return null;
    const arr = await resp.arrayBuffer();
    if (arr.byteLength < 64) return null;
    sfxArrayBufferCache.set(filename, arr);
    return arr.slice(0);
  } catch {
    return null;
  }
}

function extractVoSilenceWindowsFromAudioBuffer(
  voBuf: AudioBuffer,
  durationSec: number,
  minGapSec = 0.12
): TimelineInterval[] {
  const sr = voBuf.sampleRate;
  const ch0 = voBuf.getChannelData(0);
  const windowSec = 0.05;
  const windowSamples = Math.max(1, Math.floor(sr * windowSec));
  const steps = Math.ceil(durationSec / windowSec);
  const silences: TimelineInterval[] = [];
  let silentRunStart: number | null = null;

  for (let s = 0; s < steps; s++) {
    const start = s * windowSamples;
    const end = Math.min(ch0.length, start + windowSamples);
    let rms = 0;
    if (start < ch0.length) {
      let sumSq = 0;
      for (let j = start; j < end; j++) sumSq += ch0[j] * ch0[j];
      rms = Math.sqrt(sumSq / Math.max(1, end - start));
    }
    const t = s * windowSec;
    if (rms < 0.015) {
      if (silentRunStart === null) silentRunStart = t;
    } else if (silentRunStart !== null) {
      if (t - silentRunStart >= minGapSec) {
        silences.push({ start: Number(silentRunStart.toFixed(3)), end: Number(t.toFixed(3)) });
      }
      silentRunStart = null;
    }
  }
  if (silentRunStart !== null && durationSec - silentRunStart >= minGapSec) {
    silences.push({ start: Number(silentRunStart.toFixed(3)), end: Number(durationSec.toFixed(3)) });
  }
  return silences;
}

function computeVoSpeechDuckingCurve(
  voBuf: AudioBuffer,
  durationSec: number,
  baseBgmVol: number
): Array<{ t: number; gain: number }> {
  const sr = voBuf.sampleRate;
  const ch0 = voBuf.getChannelData(0);
  const windowSec = 0.05; // 50ms resolution
  const windowSamples = Math.max(1, Math.floor(sr * windowSec));
  const duckedVol = Math.max(0.018, baseBgmVol * 0.28);

  const steps = Math.ceil(durationSec / windowSec);
  const activeFlags: boolean[] = new Array(steps).fill(false);

  for (let s = 0; s < steps; s++) {
    const start = s * windowSamples;
    if (start >= ch0.length) break;
    const end = Math.min(ch0.length, start + windowSamples);
    let sumSq = 0;
    for (let j = start; j < end; j++) sumSq += ch0[j] * ch0[j];
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    if (rms >= 0.015) activeFlags[s] = true;
  }

  // Hangover smoothing (~250ms) so BGM does not pump during tiny micro-pauses
  const hangoverWindows = 5;
  const smoothed = [...activeFlags];
  let hold = 0;
  for (let s = 0; s < steps; s++) {
    if (activeFlags[s]) {
      smoothed[s] = true;
      hold = hangoverWindows;
    } else if (hold > 0) {
      smoothed[s] = true;
      hold--;
    }
  }

  const points: Array<{ t: number; gain: number }> = [];
  let prevState: boolean | null = null;
  for (let s = 0; s < steps; s++) {
    if (smoothed[s] !== prevState) {
      points.push({ t: s * windowSec, gain: smoothed[s] ? duckedVol : baseBgmVol });
      prevState = smoothed[s];
    }
  }
  return points;
}

export async function mixTimelineAudioWithMastering(params: {
  durationSec: number;
  rencana: Rencana;
  voBlob?: Blob | null;
  bgmBlob?: Blob | null;
  sourceVideoBlobs?: Map<number, Blob>;
  bgmActive: boolean;
  bgmVolume: number;
  sampleRate?: number;
}): Promise<AudioBuffer | null> {
  if (typeof window === 'undefined') return null;
  const OfflineCtx = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!OfflineCtx || !AudioCtx) return null;

  const sampleRate = params.sampleRate || 44100;
  const totalSamples = Math.max(sampleRate, Math.ceil(params.durationSec * sampleRate));
  const ov = params.rencana.overlay;
  const pg = params.rencana.pengaturan;

  const decodeCtx = new AudioCtx();
  let voBuf: AudioBuffer | null = null;
  let bgmBuf: AudioBuffer | null = null;
  const sfxBuffers = new Map<string, AudioBuffer>();
  const sourceAudioBuffers = new Map<number, AudioBuffer>();

  try {
    if (params.voBlob && params.voBlob.size > 32) {
      try {
        const arr = await params.voBlob.arrayBuffer();
        const decoded = await decodeCtx.decodeAudioData(arr);
        // Step 5 tidak memotong hening VO dari Tahap 4; gunakan audio VO utuh apa adanya.
        voBuf = decoded;
      } catch {
        voBuf = null;
      }
    }

    if (params.bgmActive && params.bgmBlob && params.bgmBlob.size > 32) {
      try {
        const arr = await params.bgmBlob.arrayBuffer();
        bgmBuf = await decodeCtx.decodeAudioData(arr);
      } catch {
        bgmBuf = null;
      }
    }

    const sfxEnabled = pg?.sfx_aktif !== false;
    if (sfxEnabled) {
      const sfxFiles = [
        'sfx_awal.wav',
        'sfx_hook_pop.wav',
        'sfx_ketik.wav',
        'sfx_transisi.wav',
        'sfx_transisi_2.wav',
        'sfx_transisi_3.wav',
        'sfx_cta_whoosh.wav',
        'sfx_cta_click.wav',
        'sfx_cta_sparkle.wav',
        'sfx_ting.wav',
      ];
      await Promise.all(
        sfxFiles.map(async (fn) => {
          const arr = await fetchSfxArrayBuffer(fn);
          if (!arr) return;
          try {
            const buf = await decodeCtx.decodeAudioData(arr);
            sfxBuffers.set(fn, buf);
          } catch {}
        })
      );
    }

    const keepFullFootageAudio = pg?.bisukan_audio_footage === false;
    const allowSelectiveDiegetic =
      pg?.diegetic_audio_aktif !== false && !pg?.bisukan_audio_footage;
    if (params.sourceVideoBlobs && params.sourceVideoBlobs.size > 0 && (keepFullFootageAudio || allowSelectiveDiegetic)) {
      const usedIds = Array.from(
        new Set(
          (params.rencana.slot || [])
            .filter((s) => keepFullFootageAudio || Boolean(s.diegetic_audio_aktif))
            .map((s) => Number(s.video_id))
            .filter((id) => Number.isFinite(id))
        )
      );
      for (const vidId of usedIds) {
        const blob = params.sourceVideoBlobs.get(vidId);
        if (!blob || blob.size < 64) continue;
        try {
          const arr = await blob.arrayBuffer();
          const buf = await decodeCtx.decodeAudioData(arr);
          if (buf.duration > 0.1) sourceAudioBuffers.set(vidId, buf);
        } catch {
          // Video may have no audio track or unsupported audio codec — ignore safely
        }
      }
    }
  } finally {
    decodeCtx.close().catch(() => {});
  }

  const offline = new OfflineCtx(2, totalSamples, sampleRate);

  // Master safety limiter prevents clipping across VO + BGM + SFX + footage audio
  const masterLimiter = offline.createDynamicsCompressor();
  masterLimiter.threshold.value = -2.0;
  masterLimiter.knee.value = 3.0;
  masterLimiter.ratio.value = 6.0;
  masterLimiter.attack.value = 0.002;
  masterLimiter.release.value = 0.08;
  masterLimiter.connect(offline.destination);

  // 1. Voice Over + optional mastering chain (highpass + clarity presence + compressor)
  if (voBuf) {
    const voSrc = offline.createBufferSource();
    voSrc.buffer = voBuf;

    const voGain = offline.createGain();
    const useMastering = (ov?.vo_mastering ?? pg?.vo_mastering) !== false;
    voGain.gain.value = useMastering ? 1.08 : 1.0;

    if (useMastering) {
      const hp = offline.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;

      const presence = offline.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 3000;
      presence.Q.value = 1.4;
      presence.gain.value = 2.0;

      const comp = offline.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 6;
      comp.ratio.value = 3.2;
      comp.attack.value = 0.012;
      comp.release.value = 0.16;

      voSrc.connect(hp);
      hp.connect(presence);
      presence.connect(comp);
      comp.connect(voGain);
    } else {
      voSrc.connect(voGain);
    }

    voGain.connect(masterLimiter);
    voSrc.start(0);
  }

  // 2. BGM with RMS speech-envelope auto-ducking & fade in/out
  if (bgmBuf && bgmBuf.duration > 0.2) {
    const bgmSrc = offline.createBufferSource();
    bgmSrc.buffer = bgmBuf;
    bgmSrc.loop = true;

    const baseVol = Math.min(0.35, Math.max(0.03, params.bgmVolume || 0.14));
    const bgmGain = offline.createGain();
    const fadeIn = Math.min(0.45, params.durationSec * 0.2);
    const fadeOut = Math.min(ov?.cta_aktif ? 0.45 : 0.6, params.durationSec * 0.25);

    bgmGain.gain.setValueAtTime(0.001, 0);
    bgmGain.gain.linearRampToValueAtTime(baseVol, fadeIn);

    if (voBuf) {
      const duckPoints = computeVoSpeechDuckingCurve(voBuf, params.durationSec, baseVol);
      for (const pt of duckPoints) {
        const at = Math.max(fadeIn, Math.min(params.durationSec - fadeOut, pt.t));
        bgmGain.gain.linearRampToValueAtTime(pt.gain, at + 0.06);
      }
    }

    const fadeOutStart = Math.max(fadeIn, params.durationSec - fadeOut);
    bgmGain.gain.setValueAtTime(voBuf ? Math.max(0.02, baseVol * 0.35) : baseVol, fadeOutStart);
    bgmGain.gain.linearRampToValueAtTime(0.001, params.durationSec);

    bgmSrc.connect(bgmGain);
    bgmGain.connect(masterLimiter);
    bgmSrc.start(0, 0, params.durationSec);
  }

  // 3. Optional source footage original audio + Selective Diegetic ASMR swells during VO pause valleys
  if (sourceAudioBuffers.size > 0) {
    const slotList = params.rencana.slot || [];
    const voSilences: TimelineInterval[] = voBuf
      ? extractVoSilenceWindowsFromAudioBuffer(voBuf, params.durationSec, 0.11)
      : extractVoSilenceWindowsFromSlots(slotList, params.durationSec, 0.11);

    for (const slot of slotList) {
      const srcBuf = sourceAudioBuffers.get(Number(slot.video_id));
      if (!srcBuf) continue;
      const slotStart = Math.max(0, Number(slot.mulai) || 0);
      const slotDur = Math.max(0.2, Number(slot.durasi) || 0);
      const slotEnd = Math.min(params.durationSec, slotStart + slotDur);
      if (slotStart >= params.durationSec) continue;
      const offset = Math.max(0, Math.min(Math.max(0, srcBuf.duration - 0.15), Number(slot.sumber_mulai) || 0));
      const playDur = Math.min(slotDur, params.durationSec - slotStart, Math.max(0.1, srcBuf.duration - offset));
      if (playDur <= 0.08) continue;

      const keepFullFootageAudio = pg?.bisukan_audio_footage === false;
      const allowDiegetic = pg?.diegetic_audio_aktif !== false && slot.diegetic_audio_aktif !== false && !pg?.bisukan_audio_footage;
      if (!keepFullFootageAudio && !allowDiegetic) continue;

      const sSrc = offline.createBufferSource();
      sSrc.buffer = srcBuf;
      const sGain = offline.createGain();
      const baseAmbientGain = keepFullFootageAudio ? (voBuf ? 0.032 : 0.45) : 0.0001;
      sGain.gain.setValueAtTime(baseAmbientGain, slotStart);

      if (allowDiegetic) {
        const diegeticWindows = computeSelectiveDiegeticWindows({
          slotOutStart: slotStart,
          slotOutEnd: slotEnd,
          sumberMulai: Number(slot.sumber_mulai || 0),
          sumberDurasi: Number(slot.sumber_durasi || slotDur),
          faktorSlowmo: Number(slot.faktor_slowmo || 1),
          apexStart: slot.apex_start ?? null,
          apexEnd: slot.apex_end ?? null,
          apexPeakT: slot.apex_peak_t ?? null,
          apexTerdeteksi: Boolean(slot.apex_terdeteksi),
          baseDiegeticGain: typeof slot.diegetic_gain === 'number' ? slot.diegetic_gain : 0.21,
          voSilences,
          hasVo: Boolean(voBuf),
        });
        for (const win of diegeticWindows) {
          if (win.kind !== 'asmr_apex') continue;
          const rampInEnd = Math.min(win.end, win.start + 0.06);
          const rampOutStart = Math.max(rampInEnd, win.end - 0.07);
          sGain.gain.setValueAtTime(baseAmbientGain, Math.max(slotStart, win.start - 0.015));
          sGain.gain.linearRampToValueAtTime(win.gain, rampInEnd);
          sGain.gain.setValueAtTime(win.gain, rampOutStart);
          sGain.gain.linearRampToValueAtTime(baseAmbientGain, Math.min(slotEnd, win.end + 0.02));
        }
      }

      sSrc.connect(sGain);
      sGain.connect(masterLimiter);
      sSrc.start(slotStart, offset, playDur);
    }
  }

  // 4. Bundled SFX scheduling (Apex-Synced SFX & 80-120ms pre-reveal J-Cut anticipation)
  if (sfxBuffers.size > 0) {
    const scheduleSfx = (fn: string, whenSec: number, vol: number) => {
      const buf = sfxBuffers.get(fn);
      if (!buf || whenSec < 0 || whenSec >= params.durationSec - 0.05) return;
      const src = offline.createBufferSource();
      src.buffer = buf;
      const g = offline.createGain();
      g.gain.value = Math.min(0.65, Math.max(0.05, vol));
      src.connect(g);
      g.connect(masterLimiter);
      src.start(whenSec);
    };

    scheduleSfx('sfx_awal.wav', 0.02, 0.24);

    if (ov?.hook_aktif) {
      const hookStart = Math.max(0, Number(ov.hook_mulai || 0));
      const hookAnim = ov.hook_animasi_mode || pg?.hook_animasi_mode || 'instant_pop';
      if (hookAnim === 'instant_pop') {
        scheduleSfx('sfx_hook_pop.wav', hookStart, 0.4);
      } else if (hookAnim === 'ketik_cepat') {
        scheduleSfx('sfx_ketik.wav', hookStart, 0.22);
        scheduleSfx('sfx_ketik.wav', hookStart + 0.18, 0.2);
        scheduleSfx('sfx_ketik.wav', hookStart + 0.36, 0.18);
      }
    }

    const transPool = ['sfx_transisi.wav', 'sfx_transisi_2.wav', 'sfx_transisi_3.wav'];
    let lastTransAt = -2;
    (params.rencana.slot || []).forEach((s, idx) => {
      if (idx === 0 || s.hold_with_prev) return;
      const tCut = Math.max(0, Number(s.mulai) || 0);
      if (tCut - lastTransAt >= 1.1 && tCut < params.durationSec - 0.35) {
        const timing = resolveApexOrJCutSfxTiming({
          cutTime: tCut,
          slotDur: Math.max(0.25, Number(s.durasi) || 1),
          sumberMulai: Number(s.sumber_mulai || 0),
          sumberDurasi: Number(s.sumber_durasi || s.durasi || 1),
          faktorSlowmo: Number(s.faktor_slowmo || 1),
          apexPeakT: s.apex_peak_t ?? null,
          apexStart: s.apex_start ?? null,
          transitionIn: s.transition_in,
          contrastRole: s.contrast_role,
          isOpeningCut: false,
          sfxAdvanceSec: 0.025,
        });
        scheduleSfx(transPool[idx % transPool.length], timing.timeSec, timing.mode === 'apex_locked' ? 0.31 : 0.26);
        lastTransAt = timing.timeSec;
      }
    });

    if (ov?.cta_aktif) {
      const preset = ov.cta_sfx_preset || pg?.cta_sfx_preset || 'whoosh_click';
      if (preset !== 'silent') {
        const ctaStart = Math.max(0, Number(ov.cta_mulai || Math.max(0, params.durationSec - 3.2)));
        const entryFn =
          preset === 'promo_sparkle'
            ? 'sfx_cta_sparkle.wav'
            : preset === 'ting_pop'
            ? 'sfx_ting.wav'
            : 'sfx_cta_whoosh.wav';
        scheduleSfx(entryFn, Math.max(0, ctaStart - 0.06), 0.36);
        scheduleSfx('sfx_cta_click.wav', ctaStart + 0.35, 0.32);
      }
    }
  }

  try {
    return await offline.startRendering();
  } catch {
    return null;
  }
}
