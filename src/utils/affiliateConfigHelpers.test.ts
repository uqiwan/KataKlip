import test from 'node:test';
import assert from 'node:assert/strict';
import type { GenerationConfig } from '../types/index.ts';
import {
  SCRIPT_DIRECTIVE_CHIPS,
  appendScriptInstruction,
  buildLiveScriptOutlinePreview,
} from './affiliateConfigHelpers.ts';

function makeConfig(overrides: Partial<GenerationConfig> = {}): GenerationConfig {
  return {
    durationSeconds: 30,
    style: 'UGC review/demo',
    scriptCount: 5,
    audiencePersona: 'Auto',
    angleMode: 'auto',
    selectedAngles: [],
    sellingIntensity: 'Balanced',
    hookType: 'Auto',
    demoMethod: 'Auto',
    ctaType: 'Auto',
    pronouns: 'aku/saya',
    scriptStructure: 'three_reasons_proof',
    priceAnchoringEnabled: false,
    urgencyEnabled: false,
    ...overrides,
  };
}

test('appendScriptInstruction appends uniquely without duplicating existing instructions', () => {
  const first = appendScriptInstruction('', SCRIPT_DIRECTIVE_CHIPS[0].instruction);
  assert.equal(first, SCRIPT_DIRECTIVE_CHIPS[0].instruction);

  const duplicate = appendScriptInstruction(first, SCRIPT_DIRECTIVE_CHIPS[0].instruction);
  assert.equal(duplicate, first);

  const combined = appendScriptInstruction(first, SCRIPT_DIRECTIVE_CHIPS[1].instruction);
  assert.equal(
    combined,
    `${SCRIPT_DIRECTIVE_CHIPS[0].instruction} ${SCRIPT_DIRECTIVE_CHIPS[1].instruction}`
  );
});

test('buildLiveScriptOutlinePreview builds timed segments reflecting hook, demo, and CTA selections', () => {
  const steps = buildLiveScriptOutlinePreview(
    makeConfig({
      durationSeconds: 30,
      hookType: 'Outcome-first',
      demoMethod: 'Close-up / macro',
      ctaType: 'Direct instruction (keranjang kiri bawah)',
    })
  );

  assert.ok(steps.length >= 3);
  assert.equal(steps[0].indexLabel, '01');
  assert.ok(steps[0].timeRange.startsWith('0–'));
  assert.equal(steps[0].detail, 'Hook: Outcome-first');

  const last = steps[steps.length - 1];
  assert.ok(last.timeRange.endsWith('30 dtk'));
  assert.equal(last.detail, 'Direct instruction (keranjang kiri bawah)');
});
