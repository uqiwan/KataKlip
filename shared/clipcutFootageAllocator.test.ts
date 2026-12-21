/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateFootage,
  inferDistanceRole,
  scoreScriptSource,
  type AllocatorScript,
  type AllocatorSource,
} from './clipcutFootageAllocator.ts';

function makeScripts(count: number): AllocatorScript[] {
  return Array.from({ length: count }, (_, i) => ({ id: `s${i + 1}` }));
}

function makeSingles(count: number): AllocatorSource[] {
  return Array.from({ length: count }, (_, i) => {
    const label = String(i + 1).padStart(2, '0');
    return { id: `f${label}`, filename: `footage-${label}.mp4` };
  });
}

function makePairs(count: number): AllocatorSource[] {
  const sources: AllocatorSource[] = [];
  for (let i = 1; i <= count; i += 1) {
    const label = String(i).padStart(2, '0');
    sources.push({
      id: `near${label}`,
      filename: `detail-${label}.mp4`,
      bucket: 'detail',
      pairId: `p${label}`,
    });
    sources.push({
      id: `far${label}`,
      filename: `demo-${label}.mp4`,
      bucket: 'demo',
      pairId: `p${label}`,
    });
  }
  return sources;
}

function allAllocatedIds(result: ReturnType<typeof allocateFootage>): string[] {
  return result.plans.flatMap((plan) => plan.sourceIds);
}

test('5 skrip 5 footage single: tiap video tepat 1 sumber berbeda, shortage null', () => {
  const result = allocateFootage({
    scripts: makeScripts(5),
    sources: makeSingles(5),
    category: 'single_source',
  });

  assert.equal(result.shortage, null);
  assert.equal(result.plans.length, 5);
  assert.deepEqual(
    result.plans.map((plan) => plan.scriptId),
    ['s1', 's2', 's3', 's4', 's5']
  );
  for (const plan of result.plans) {
    assert.equal(plan.kind, 'single');
    assert.equal(plan.sourceIds.length, 1);
    assert.deepEqual(plan.singleIds, plan.sourceIds);
    assert.deepEqual(plan.nearIds, []);
    assert.deepEqual(plan.farIds, []);
    assert.deepEqual(plan.sourceGroupIds, ['default']);
  }
  assert.equal(new Set(allAllocatedIds(result)).size, 5);
  assert.deepEqual(result.leftoverSourceIds, []);
  assert.deepEqual(result.orphanSourceIds, []);
});

test('pasangan ber-pairId: near/far terpisah benar dan tidak dipakai video lain', () => {
  const sources = makePairs(2);
  const byId = new Map(sources.map((source) => [source.id, source]));
  // Urutan input sengaja diacak agar pasangan tetap utuh berdasarkan pairId.
  const shuffled = [sources[3], sources[0], sources[2], sources[1]];

  const result = allocateFootage({
    scripts: makeScripts(2),
    sources: shuffled,
    category: 'paired_near_far',
  });

  assert.equal(result.shortage, null);
  assert.equal(result.plans.length, 2);
  for (const plan of result.plans) {
    assert.equal(plan.kind, 'pair');
    assert.equal(plan.nearIds.length, 1);
    assert.equal(plan.farIds.length, 1);
    assert.deepEqual(plan.singleIds, []);
    assert.deepEqual([...plan.sourceIds].sort(), [...plan.nearIds, ...plan.farIds].sort());
    assert.equal(byId.get(plan.nearIds[0])?.pairId, byId.get(plan.farIds[0])?.pairId);
  }
  assert.equal(new Set(allAllocatedIds(result)).size, 4);
  assert.deepEqual(result.orphanSourceIds, []);
  assert.deepEqual(result.leftoverSourceIds, []);
});

test('5 VO 20 footage: terbagi 4/4/4/4/4 tanpa overlap dan deterministik saat input diacak', () => {
  const scripts = makeScripts(5);
  const sources = makeSingles(20);

  const result = allocateFootage({ scripts, sources, category: 'single_source' });

  assert.equal(result.shortage, null);
  assert.deepEqual(
    result.plans.map((plan) => plan.sourceIds.length),
    [4, 4, 4, 4, 4]
  );
  assert.equal(new Set(allAllocatedIds(result)).size, 20);
  assert.deepEqual(result.leftoverSourceIds, []);

  // Sumber dan skrip diacak: alokasi per skrip harus sama persis,
  // hanya urutan plans yang mengikuti urutan skrip input.
  const shuffledResult = allocateFootage({
    scripts: [...scripts].reverse(),
    sources: [...sources].reverse(),
    category: 'single_source',
  });
  assert.deepEqual(
    shuffledResult.plans.map((plan) => plan.scriptId),
    ['s5', 's4', 's3', 's2', 's1']
  );
  const allocationByScript = (plans: typeof result.plans) =>
    new Map(plans.map((plan) => [plan.scriptId, [...plan.sourceIds].sort()]));
  assert.deepEqual(allocationByScript(shuffledResult.plans), allocationByScript(result.plans));
});

test('5 skrip 3 sumber: 3 plans, shortage 2 skrip, nol reuse, message menyebut angka persis', () => {
  const result = allocateFootage({
    scripts: makeScripts(5),
    sources: makeSingles(3),
    category: 'single_source',
  });

  assert.equal(result.plans.length, 3);
  assert.deepEqual(
    result.plans.map((plan) => plan.scriptId),
    ['s1', 's2', 's3']
  );
  assert.equal(new Set(allAllocatedIds(result)).size, 3);
  assert.ok(result.shortage);
  assert.deepEqual(result.shortage.scriptIds, ['s4', 's5']);
  assert.equal(result.shortage.neededUnits, 5);
  assert.equal(result.shortage.availableUnits, 3);
  assert.equal(
    result.shortage.message,
    'Kurang 2 footage untuk 5 skrip (tersedia 3). ' +
      'Tambah footage atau kurangi skrip; footage tidak dipakai ulang.'
  );
  assert.deepEqual(result.leftoverSourceIds, []);
});

test('near yatim tanpa far menjadi orphan, tidak dialokasikan, ada warning dan shortage', () => {
  const result = allocateFootage({
    scripts: makeScripts(2),
    sources: [
      { id: 'near1', filename: 'detail-1.mp4', bucket: 'detail', pairId: 'p1' },
      { id: 'far1', filename: 'demo-1.mp4', bucket: 'demo', pairId: 'p1' },
      { id: 'near-yatim', filename: 'detail-2.mp4', bucket: 'detail', pairId: 'p2' },
    ],
    category: 'paired_near_far',
  });

  assert.equal(result.plans.length, 1);
  assert.deepEqual(result.plans[0].nearIds, ['near1']);
  assert.deepEqual(result.plans[0].farIds, ['far1']);
  assert.ok(!allAllocatedIds(result).includes('near-yatim'));
  assert.deepEqual(result.orphanSourceIds, ['near-yatim']);
  assert.ok(result.warnings.some((warning) => warning.includes('near-yatim')));
  assert.ok(result.shortage);
  assert.deepEqual(result.shortage.scriptIds, ['s2']);
  assert.equal(result.shortage.neededUnits, 2);
  assert.equal(result.shortage.availableUnits, 1);
  assert.ok(result.shortage.message.includes('Kurang 1 pasangan footage untuk 2 skrip (tersedia 1)'));
});

test('dua sourceGroupId tidak tercampur dalam 1 video; surplus grup lain jadi leftover', () => {
  const result = allocateFootage({
    scripts: makeScripts(2),
    sources: [
      { id: 'a1', filename: 'a-1.mp4', sourceGroupId: 'grup-a' },
      { id: 'a2', filename: 'a-2.mp4', sourceGroupId: 'grup-a' },
      { id: 'a3', filename: 'a-3.mp4', sourceGroupId: 'grup-a' },
      { id: 'b1', filename: 'b-1.mp4', sourceGroupId: 'grup-b' },
    ],
    category: 'single_source',
  });

  assert.equal(result.shortage, null);
  assert.equal(result.plans.length, 2);
  for (const plan of result.plans) {
    // Satu video hanya boleh memuat satu grup sumber.
    assert.equal(plan.sourceGroupIds.length, 1);
  }
  // Pembagian merata dibatasi ceil(4/2) = 2 unit per video, sehingga
  // sumber grup lain yang tidak muat menjadi leftover, bukan dicampur.
  assert.deepEqual(
    result.plans.map((plan) => plan.sourceIds.length).sort(),
    [1, 2]
  );
  assert.deepEqual(result.leftoverSourceIds, ['b1']);
  assert.equal(new Set(allAllocatedIds(result)).size, 3);
});

test('skor semantik menang: skrip jahitan celana mendapat sumber jahitan walau nama file urut belakang', () => {
  const scriptJahitan: AllocatorScript = {
    id: 's-jahitan',
    semanticText: 'Jahitan celana ini rapi dan kuat',
  };
  const sourceJahitan: AllocatorSource = {
    id: 'zzz',
    filename: 'zzz-terakhir.mp4',
    semanticText: 'detail jahitan celana jarak dekat',
  };
  const sourceLain: AllocatorSource = {
    id: 'aaa',
    filename: 'aaa-pertama.mp4',
    semanticText: 'warna kain cerah di luar ruangan',
  };

  assert.ok(
    scoreScriptSource(scriptJahitan, sourceJahitan) > scoreScriptSource(scriptJahitan, sourceLain)
  );

  const result = allocateFootage({
    scripts: [
      scriptJahitan,
      { id: 's-warna', semanticText: 'Warna kain cerah untuk tampilan segar' },
    ],
    sources: [sourceLain, sourceJahitan],
    category: 'single_source',
  });

  assert.equal(result.shortage, null);
  const planJahitan = result.plans.find((plan) => plan.scriptId === 's-jahitan');
  const planWarna = result.plans.find((plan) => plan.scriptId === 's-warna');
  assert.deepEqual(planJahitan?.sourceIds, ['zzz']);
  assert.deepEqual(planWarna?.sourceIds, ['aaa']);
});

test('surplus pasangan utuh: 2 skrip 4 pasangan menjadi 2 pasang per video, pairId selalu sama', () => {
  const sources = makePairs(4);
  const byId = new Map(sources.map((source) => [source.id, source]));

  const result = allocateFootage({
    scripts: makeScripts(2),
    sources: [...sources].reverse(),
    category: 'paired_near_far',
  });

  assert.equal(result.shortage, null);
  assert.equal(result.plans.length, 2);
  for (const plan of result.plans) {
    assert.equal(plan.kind, 'pair');
    assert.equal(plan.nearIds.length, 2);
    assert.equal(plan.farIds.length, 2);
    assert.equal(plan.sourceIds.length, 4);
    plan.nearIds.forEach((nearId, index) => {
      assert.equal(byId.get(nearId)?.pairId, byId.get(plan.farIds[index])?.pairId);
    });
  }
  assert.equal(new Set(allAllocatedIds(result)).size, 8);
  assert.deepEqual(result.leftoverSourceIds, []);
  assert.deepEqual(result.orphanSourceIds, []);
});

test('inferDistanceRole: distanceRole eksplisit menang, lalu mediaRole/bucket', () => {
  assert.equal(inferDistanceRole({ id: 'x', distanceRole: 'far', bucket: 'detail' }), 'far');
  assert.equal(inferDistanceRole({ id: 'x', bucket: 'detail' }), 'near');
  assert.equal(inferDistanceRole({ id: 'x', mediaRole: 'demo' }), 'far');
  assert.equal(inferDistanceRole({ id: 'x', bucket: 'umum', mediaRole: 'hybrid' }), 'single');
  assert.equal(inferDistanceRole({ id: 'x' }), 'single');
});

test('pasangan tanpa pairId dipasangkan se-grup secara deterministik; duplikat id diabaikan', () => {
  const result = allocateFootage({
    scripts: makeScripts(1),
    sources: [
      { id: 'far-b', filename: 'demo-b.mp4', bucket: 'demo', sourceGroupId: 'grup-a' },
      { id: 'near-a', filename: 'detail-a.mp4', bucket: 'detail', sourceGroupId: 'grup-a' },
      { id: 'near-a', filename: 'detail-a-duplikat.mp4', bucket: 'detail', sourceGroupId: 'grup-a' },
      { id: 'far-a', filename: 'demo-a.mp4', bucket: 'demo', sourceGroupId: 'grup-a' },
      { id: 'near-b', filename: 'detail-b.mp4', bucket: 'detail', sourceGroupId: 'grup-a' },
    ],
    category: 'paired_near_far',
  });

  assert.equal(result.shortage, null);
  assert.equal(result.plans.length, 1);
  // Surplus 2 pasangan untuk 1 skrip, sejajar urut nama file: a dengan a, b dengan b.
  assert.deepEqual(result.plans[0].nearIds, ['near-a', 'near-b']);
  assert.deepEqual(result.plans[0].farIds, ['far-a', 'far-b']);
  assert.ok(result.warnings.some((warning) => warning.includes('duplikat') && warning.includes('near-a')));
});

test('Gelombang 8: unit perkenalan dicadangkan tiap video, tidak habis surplus video lain', () => {
  const intro = (id: string): AllocatorSource => ({
    id,
    filename: `${id}.mp4`,
    keadaan_produk: 'terbungkus',
    is_packaging_hero: true,
    visible_text_ocr: ['GLOWVITA'],
    brand_visibility_score: 0.9,
    semanticText: 'kemasan terbungkus merek glowvita',
  });
  const dipakai = (id: string): AllocatorSource => ({
    id,
    filename: `${id}.mp4`,
    is_product_in_use: true,
    semanticText: 'model memakai serum glowvita wajah cerah glowing',
  });
  const result = allocateFootage({
    scripts: [
      { id: 's1', semanticText: 'model memakai serum glowvita wajah cerah glowing', merekDisebut: 'Glowvita' },
      { id: 's2', semanticText: 'model memakai serum glowvita wajah cerah glowing', merekDisebut: 'Glowvita' },
    ],
    sources: [dipakai('pakai1'), intro('intro1'), dipakai('pakai2'), intro('intro2')],
    category: 'single_source',
  });
  assert.equal(result.plans.length, 2);
  for (const plan of result.plans) {
    assert.equal(plan.productIntroStatus, 'ada');
    assert.equal(plan.hasProductIntroShot, true);
    // Tepat satu shot perkenalan per video: tidak menumpuk di surplus.
    assert.equal(plan.introSourceIds?.length, 1);
    assert.equal(plan.sourceIds.length, 2);
  }
  assert.notEqual(result.plans[0].introSourceIds?.[0], result.plans[1].introSourceIds?.[0]);
  assert.ok(!result.warnings.some((w) => w.includes('belum ada shot unboxing')));
});

test('Gelombang 8: pasangan jauh mengeluarkan + dekat kemasan/merek jadi cadangan; video lain terflag', () => {
  const result = allocateFootage({
    scripts: [
      { id: 's1', merekDisebut: 'Glowvita' },
      { id: 's2', merekDisebut: 'Glowvita' },
    ],
    sources: [
      { id: 'near-intro', filename: 'detail-kemasan.mp4', bucket: 'detail', pairId: 'p1', keadaan_produk: 'merek_ditunjukkan', visible_text_ocr: ['GLOWVITA'], brand_visibility_score: 0.95 },
      { id: 'far-intro', filename: 'demo-unboxing.mp4', bucket: 'demo', pairId: 'p1', unboxing_stage: 'product_reveal', is_unboxing_reveal: true },
      { id: 'near-bahan', filename: 'detail-bahan.mp4', bucket: 'detail', pairId: 'p2', content_category: 'detail_produk' },
      { id: 'far-pakai', filename: 'demo-pakai.mp4', bucket: 'demo', pairId: 'p2', is_product_in_use: true },
    ],
    category: 'paired_near_far',
  });
  const denganIntro = result.plans.find((p) => p.productIntroStatus === 'ada');
  const tanpaIntro = result.plans.find((p) => p.productIntroStatus === 'belum_ada_shot');
  assert.ok(denganIntro && tanpaIntro);
  assert.deepEqual(
    [...(denganIntro.introSourceIds || [])].sort(),
    ['far-intro', 'near-intro']
  );
  assert.equal(tanpaIntro.hasProductIntroShot, false);
  assert.ok(
    result.warnings.some(
      (w) => w.includes(tanpaIntro.scriptId) && w.includes('belum ada shot unboxing/merek')
    )
  );
});

test('Gelombang 8: merek terbaca beda tidak dicadangkan; tanpa metadata status tidak_diketahui', () => {
  const beda = allocateFootage({
    scripts: [{ id: 's1', merekDisebut: 'Glowvita' }],
    sources: [
      {
        id: 'intro-beda',
        filename: 'kemasan-lain.mp4',
        keadaan_produk: 'terbungkus',
        is_packaging_hero: true,
        visible_text_ocr: ['LUMINA'],
        brand_visibility_score: 0.95,
      },
    ],
    category: 'single_source',
  });
  assert.equal(beda.plans[0].productIntroStatus, 'belum_ada_shot');
  assert.deepEqual(beda.plans[0].introSourceIds, []);
  assert.ok(beda.warnings.some((w) => w.includes('belum ada shot unboxing/merek')));

  const lama = allocateFootage({
    scripts: makeScripts(1),
    sources: makeSingles(1),
    category: 'single_source',
  });
  assert.equal(lama.plans[0].productIntroStatus, 'tidak_diketahui');
  assert.ok(!lama.warnings.some((w) => w.includes('unboxing')));
});
