import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STEP_LABELS,PRIMARY_ACTION_LABEL,qcOneLineSummary,shouldShowBlueprintPanel,breadcrumbTargetStep,variationTabs,uploadBoxesForFootageMode,pairMinimalValidation } from './simpleFlowUi';
test('stepper urutan benar dan satu label utama per tahap',()=>{
  assert.deepEqual([...STEP_LABELS],['Ide/Produk','Brief','Skrip','Suara','Visual & Render']);
  assert.equal(Object.values(PRIMARY_ACTION_LABEL).length,5);
  assert.equal(PRIMARY_ACTION_LABEL[5],'Buat Video');
});
test('teks sinkronisasi tidak tampil default tanpa peringatan',()=>{
  assert.equal(shouldShowBlueprintPanel({warningCount:0,hasCriticalWarning:false}),false);
  assert.equal(shouldShowBlueprintPanel({warningCount:1,hasCriticalWarning:false}),true);
  assert.equal(shouldShowBlueprintPanel({warningCount:0,hasCriticalWarning:false,detailOpen:true}),true);
});
test('ringkasan QC satu baris',()=>{
  assert.deepEqual(qcOneLineSummary({}),{text:'Semua klausa terbukti visualnya',needsAction:false});
  assert.match(qcOneLineSummary({belumAda:2}).text,/2 klausa belum ada buktinya/);
});
test('breadcrumb segmen mengarah benar',()=>{
  assert.equal(breadcrumbTargetStep('project',true),null);
  assert.equal(breadcrumbTargetStep('product',true),1);
  assert.equal(breadcrumbTargetStep('wave',true),4);
  assert.equal(breadcrumbTargetStep('wave',false),3);
});
// Gelombang 17: tab variasi semua terlihat, tahap 5 minimalis.
test('G17 semua variasi jadi tab terlihat: aktif satu, sisanya tidak aktif tapi tampil',()=>{
  const tabs=variationTabs(3,1,['Hook A','Hook B','Hook C']);
  assert.deepEqual(tabs.map(t=>t.label),['Variasi 1','Variasi 2','Variasi 3']);
  assert.deepEqual(tabs.map(t=>t.active),[false,true,false]);
  assert.deepEqual(tabs.map(t=>t.title),['Hook A','Hook B','Hook C']);
  assert.equal(variationTabs(1,0).length,1);
  assert.deepEqual(variationTabs(0,0),[]);
  // Indeks aktif di luar rentang dijepit, tab tidak pernah hilang.
  assert.deepEqual(variationTabs(2,9).map(t=>t.active),[false,true]);
});
test('G17 kotak unggah per mode: pasangan hanya demo+detail, campuran hanya satu sumber',()=>{
  assert.deepEqual(uploadBoxesForFootageMode('multi_demo_detail'),['demo','detail']);
  assert.deepEqual(uploadBoxesForFootageMode('single_per_video'),['umum','campuran']);
});
test('G17 validasi pasangan: minimal 1 demo + 1 detail, surplus 2 demo + 3 detail boleh',()=>{
  assert.equal(pairMinimalValidation(0,0).ready,false);
  assert.match(pairMinimalValidation(0,0).message,/minimal 1 Klip Demo dan 1 Klip Detail/);
  assert.match(pairMinimalValidation(2,0).message,/minimal 1 Klip Detail/);
  assert.match(pairMinimalValidation(0,3).message,/minimal 1 Klip Demo/);
  const surplus=pairMinimalValidation(2,3);
  assert.equal(surplus.ready,true);
  assert.match(surplus.message,/2 Demo \+ 3 Detail/);
});
test('sumber UI tahap 4: pemilih variasi dropdown minimalis dan satu tombol utama',()=>{
  const src=readFileSync(new URL('../components/ScriptCard.tsx',import.meta.url),'utf8');
  assert.match(src,/data-testid="script-variation-tabs"/);
  assert.match(src,/data-testid="script-variation-dropdown-trigger"/);
  assert.match(src,/aria-label="Pilih variasi skrip"/);
  assert.doesNotMatch(src,/data-testid="stage4-assets-panel"/);
});
test('G17 sumber UI tahap 5: campuran di satu sumber, pasangan tanpa toggle, pool info disembunyikan',()=>{
  const src=readFileSync(new URL('../components/clipcut/ClipCutExpressWorkspace.tsx',import.meta.url),'utf8');
  assert.doesNotMatch(src,/clipcut-toggle-mixed-ai-btn/);
  assert.doesNotMatch(src,/clipcut-toggle-buckets-advanced/);
  assert.doesNotMatch(src,/Mode Pool Bersama Aktif/);
  assert.match(src,/clipcut-pair-minimal-validation/);
  // Panel campuran dirender dari cabang satu sumber, sebelum cabang pasangan.
  const singleIdx=src.indexOf("shootingMode === 'single_per_video'");
  const mixedIdx=src.indexOf('clipcut-express-pick-files');
  const pairIdx=src.indexOf("title: 'Klip Demo'");
  assert.ok(singleIdx>=0&&mixedIdx>singleIdx&&pairIdx>mixedIdx,'panel campuran harus di cabang satu sumber');
});
test('G17 sumber UI: judul produk ganda di explorer disembunyikan di kartu bawahnya',()=>{
  const suite=readFileSync(new URL('../components/clipcut/ClipCutSuite.tsx',import.meta.url),'utf8');
  const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
  assert.match(suite,/hideDuplicateProductTitle/);
  assert.match(app,/hideDuplicateProductTitle=\{true\}/);
});
