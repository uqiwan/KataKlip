/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type FocusAudioToneType =
  | 'start'
  | 'tick'
  | 'break'
  | 'completion'
  | 'upload_done'
  | 'render_done';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function unlockFocusAudioContext(): void {
  getAudioContext();
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  volume: number,
  wave: OscillatorType = 'sine',
  endFreq?: number
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const now = ctx.currentTime + startOffsetSec;

  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq && endFreq > 20) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + durationSec);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(
    Math.max(0.005, Math.min(0.6, volume)),
    now + Math.min(0.02, durationSec * 0.25)
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.03);
}

/**
 * Web Audio Notification Protocol:
 * - start: Bright ascending triad chime (C5 -> E5 -> G5).
 * - tick: Subtle crisp mechanical watch pulse every second while focusing.
 * - break: Gentle dual-note interval pulse (A4 -> F4).
 * - completion: Resonant harmonic chord resolution (C5 -> E5 -> G5 -> C6).
 * - upload_done: Clean dual chime (E5 -> A5) when media upload finishes.
 * - render_done: Distinct celebratory triad (G5 -> B5 -> D6) when video render finishes.
 */
export function playFocusAudioProtocol(
  toneType: FocusAudioToneType,
  volume = 0.65
): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;

  const safeVol = Math.max(0.05, Math.min(1, volume)) * 0.32;

  try {
    if (toneType === 'tick') {
      scheduleTone(ctx, 920, 0.0, 0.014, safeVol * 0.25, 'triangle', 480);
      return true;
    }

    if (toneType === 'start') {
      scheduleTone(ctx, 523.25, 0.0, 0.24, safeVol, 'triangle'); // C5
      scheduleTone(ctx, 659.25, 0.12, 0.26, safeVol, 'triangle'); // E5
      scheduleTone(ctx, 783.99, 0.24, 0.42, safeVol * 1.1, 'sine'); // G5
      return true;
    }

    if (toneType === 'break') {
      scheduleTone(ctx, 440.0, 0.0, 0.28, safeVol * 0.9, 'sine'); // A4
      scheduleTone(ctx, 349.23, 0.22, 0.4, safeVol * 0.85, 'sine'); // F4
      return true;
    }

    if (toneType === 'upload_done') {
      scheduleTone(ctx, 659.25, 0.0, 0.18, safeVol * 0.95, 'triangle'); // E5
      scheduleTone(ctx, 880.0, 0.11, 0.32, safeVol * 1.05, 'sine'); // A5
      return true;
    }

    if (toneType === 'render_done') {
      scheduleTone(ctx, 783.99, 0.0, 0.18, safeVol, 'triangle'); // G5
      scheduleTone(ctx, 987.77, 0.1, 0.22, safeVol, 'triangle'); // B5
      scheduleTone(ctx, 1174.66, 0.21, 0.48, safeVol * 1.15, 'sine'); // D6
      return true;
    }

    // completion
    scheduleTone(ctx, 523.25, 0.0, 0.22, safeVol, 'triangle'); // C5
    scheduleTone(ctx, 659.25, 0.11, 0.24, safeVol, 'triangle'); // E5
    scheduleTone(ctx, 783.99, 0.22, 0.28, safeVol, 'sine'); // G5
    scheduleTone(ctx, 1046.5, 0.34, 0.65, safeVol * 1.15, 'sine'); // C6
    return true;
  } catch {
    return false;
  }
}
