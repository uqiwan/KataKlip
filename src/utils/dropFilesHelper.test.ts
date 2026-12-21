import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractFilesFromDataTransfer } from './dropFilesHelper';
test('drop file masuk antrean',async()=>{
  const f=new File(['x'],'a.mp4',{type:'video/mp4'});
  const dt={items:[],files:[f]} as unknown as DataTransfer;
  assert.deepEqual(await extractFilesFromDataTransfer(dt),[f]);
});
test('drop folder isinya diproses rekursif',async()=>{
  const f=new File(['x'],'b.mov',{type:'video/quicktime'});
  const fileEntry={isFile:true,isDirectory:false,file:(ok:any)=>ok(f)};
  const dirEntry={isFile:false,isDirectory:true,createReader:()=>({readEntries:(ok:any)=>ok([fileEntry])})};
  // readEntries kedua harus kosong agar loop berhenti: pakai counter
  let calls=0; dirEntry.createReader=()=>({readEntries:(ok:any)=>ok(calls++===0?[fileEntry]:[])});
  const dt={items:[{webkitGetAsEntry:()=>dirEntry}],files:[]} as unknown as DataTransfer;
  assert.deepEqual(await extractFilesFromDataTransfer(dt),[f]);
});
test('konfigurasi Tauri: drop HTML5 aktif, tanpa akses file bebas',()=>{
  const conf=JSON.parse(readFileSync(new URL('../../src-tauri/tauri.conf.json',import.meta.url),'utf8'));
  assert.equal(conf.app.windows[0].dragDropEnabled,false);
});
test('zona demo/detail terbuka tanpa tombol lanjutan',()=>{
  const src=readFileSync(new URL('../components/clipcut/ClipCutExpressWorkspace.tsx',import.meta.url),'utf8');
  assert.match(src,/useState\(true\); \/\/ G9: zona seret demo\/detail terbuka langsung/);
  assert.doesNotMatch(src,/Lanjutan: ember Demo\/Detail/);
});
