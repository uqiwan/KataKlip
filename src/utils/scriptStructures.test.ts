import test from 'node:test';
import assert from 'node:assert/strict';
import type { GenerationConfig, ProductBrief, ScriptStructureId } from '../types';
import {
  DEFAULT_SCRIPT_STRUCTURE_ID,
  SCRIPT_STRUCTURES,
  buildStructurePromptInstructions,
  getScriptStructureMeta,
  getStructureSegmentTimeRanges,
  resolveScriptStructureId,
} from './scriptStructures';
import { buildBatchUserPrompt, createBatchTasks } from './scriptHelpers';

const ALL_STRUCTURE_IDS: ScriptStructureId[] = [
  'fashion_transformation_demo',
  'pas_aida_compact',
  'curiosity_product_reveal',
  'three_reasons_proof',
  'before_after_bridge_demo',
];

const fashionBrief: ProductBrief = {
  name: 'Blazer Linen Oversize Wanita',
  category: 'Fashion Wanita',
  description: 'Blazer linen adem dengan potongan rapi untuk tampilan kasual maupun kerja.',
  features: [
    'Bahan linen blend adem tidak mudah kusut',
    'Cutting relaxed fit dengan jahitan bahu rapi',
    'Kancing matte senada dan saku fungsional kanan kiri',
  ],
  benefits: [
    'Tampilan langsung terlihat rapi dan effortless',
    'Nyaman dipakai seharian di ruangan AC maupun outdoor',
  ],
  audience: 'Pekerja kantor & wanita muda',
  painPoints: ['Outer sering terasa gerah dan bahu terlihat kaku'],
  restrictions: ['Hindari klaim anti kusut 100% tanpa setrika'],
  sources: [{ field: 'name', source: 'user', confidence: 'high' }],
  conflicts: [],
};

test('default script structure is Fashion Transformation + Product Demo', () => {
  assert.equal(DEFAULT_SCRIPT_STRUCTURE_ID, 'fashion_transformation_demo');
  assert.equal(resolveScriptStructureId(undefined), 'fashion_transformation_demo');
  assert.equal(resolveScriptStructureId('unknown_structure'), 'fashion_transformation_demo');
  assert.equal(getScriptStructureMeta().name, 'Fashion Transformation + Product Demo');
});

test('all 5 requested script structures are registered with expected segments and concise flow summaries', () => {
  assert.equal(SCRIPT_STRUCTURES.length, 5);
  assert.deepEqual(
    SCRIPT_STRUCTURES.map((s) => s.id),
    ALL_STRUCTURE_IDS
  );

  const expectedSegments: Record<ScriptStructureId, string[]> = {
    fashion_transformation_demo: [
      'HOOK + IDENTITY',
      'PRODUCT REVEAL + CURIOSITY',
      'FEATURE DEMONSTRATION',
      'BENEFIT + STYLE PAYOFF',
      'CTA',
    ],
    pas_aida_compact: [
      'HOOK + PROBLEM + AGITATE',
      'PRODUCT SOLUTION + DEMONSTRATION',
      'BENEFIT + DESIRE',
      'CTA',
    ],
    curiosity_product_reveal: [
      'HOOK + TEASER',
      'PRODUCT REVEAL + DEMONSTRATION',
      'PAYOFF + BENEFIT',
      'CTA',
    ],
    three_reasons_proof: [
      'HOOK + PROMISE',
      'THREE FEATURES + DEMONSTRATION',
      'BENEFIT + SUMMARY',
      'CTA',
    ],
    before_after_bridge_demo: [
      'HOOK + BEFORE',
      'AFTER + PRODUCT REVEAL',
      'BRIDGE + DEMONSTRATION',
      'DESIRE + CTA',
    ],
  };

  for (const id of ALL_STRUCTURE_IDS) {
    const meta = getScriptStructureMeta(id);
    assert.deepEqual(
      meta.segments.map((seg) => seg.segmentName),
      expectedSegments[id]
    );
    assert.ok(meta.shortFlowSummary.length > 10);
    assert.ok(meta.shortFlowSummary.length < 100);
    const ratioSum = meta.segments.reduce((sum, seg) => sum + seg.ratio, 0);
    assert.ok(Math.abs(ratioSum - 1) < 0.001, `Ratio sum for ${id} should equal 1`);
  }
});

test('getStructureSegmentTimeRanges produces continuous non-overlapping ranges summing to target duration', () => {
  for (const duration of [20, 30, 60, 90, 120]) {
    for (const id of ALL_STRUCTURE_IDS) {
      const timed = getStructureSegmentTimeRanges(id, duration);
      assert.ok(timed.length >= 4);
      let prevEnd = 0;
      timed.forEach((seg, idx) => {
        const match = seg.timeRange.match(/^(\d+)-(\d+)\s+detik$/);
        assert.ok(match, `Invalid timeRange "${seg.timeRange}" for ${id}`);
        const start = Number(match[1]);
        const end = Number(match[2]);
        assert.equal(start, prevEnd);
        assert.ok(end > start);
        prevEnd = end;
        if (idx === timed.length - 1) {
          assert.equal(end, duration);
        }
      });
    }
  }
});

test('buildBatchUserPrompt consistently enforces the chosen structure across all batches in a 20 or 30 script session', () => {
  for (const totalScripts of [20, 30]) {
    for (const structureId of ALL_STRUCTURE_IDS) {
      const config: GenerationConfig = {
        scriptCount: totalScripts,
        durationSeconds: 30,
        style: 'Natural conversational',
        audiencePersona: 'Pekerja kantor/Gen-Z',
        scriptStructure: structureId,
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

      const meta = getScriptStructureMeta(structureId);
      const { timedSegments } = buildStructurePromptInstructions(structureId, config.durationSeconds);
      const tasks = createBatchTasks(totalScripts);
      assert.equal(
        tasks.reduce((sum, t) => sum + t.batchCount, 0),
        totalScripts
      );

      for (const task of tasks) {
        const prompt = buildBatchUserPrompt({
          productBrief: fashionBrief,
          config,
          batchNumber: task.batchNumber,
          startIndex: task.startIndex,
          endIndex: task.startIndex + task.batchCount - 1,
          batchCount: task.batchCount,
          assignedAngles: task.assignedAngles,
          targetWords: { min: 60, max: 75 },
        });

        assert.ok(prompt.includes(`Struktur Skrip Terpilih: ${meta.name}`));
        assert.ok(prompt.includes(`"scriptStructure": "${structureId}"`));
        for (const seg of timedSegments) {
          assert.ok(
            prompt.includes(`"segmentName": "${seg.segmentName}"`),
            `Batch #${task.batchNumber} missing segment ${seg.segmentName} for ${structureId}`
          );
        }
      }
    }
  }
});
