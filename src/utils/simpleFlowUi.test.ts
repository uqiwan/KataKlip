import test from 'node:test';
import assert from 'node:assert/strict';
import { STEP_LABELS,PRIMARY_ACTION_LABEL,qcOneLineSummary,shouldShowBlueprintPanel,breadcrumbTargetStep } from './simpleFlowUi';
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
