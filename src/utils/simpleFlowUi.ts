/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Gelombang 9: prinsip tampilan sederhana.
 * Layar hanya menampilkan yang perlu diisi/dipilih/dinilai pengguna
 * + satu tombol utama. Laporan mesin tanpa tindakan pengguna disembunyikan
 * (prosesnya tetap berjalan di belakang layar).
 */
export const STEP_ORDER = [1,2,3,4,5] as const;
export const STEP_LABELS = ['Ide/Produk','Brief','Skrip','Suara','Visual & Render'] as const;
export const PRIMARY_ACTION_LABEL: Record<number,string> = {
  1:'Buat Brief',2:'Lanjut ke Skrip',3:'Buat Skrip',4:'Buat VO & Lanjut ke Visual',5:'Buat Video',
};
export function qcOneLineSummary(input:{belumAda?:number;sebagian?:number;perluSwap?:number;perluFootage?:number;pengenalanBermasalah?:number}):{text:string;needsAction:boolean}{
  const belum=(input.belumAda??0)+(input.perluFootage??0);
  const masalah=belum+(input.perluSwap??0)+(input.pengenalanBermasalah??0);
  if(masalah>0) return {text:`${masalah} klausa belum ada buktinya — Lihat`,needsAction:true};
  if((input.sebagian??0)>0) return {text:`${input.sebagian} klausa buktinya sebagian — Lihat`,needsAction:true};
  return {text:'Semua klausa terbukti visualnya',needsAction:false};
}
/** Panel sinkronisasi panduan hanya tampil bila ada peringatan yang butuh tindakan. */
export function shouldShowBlueprintPanel(input:{warningCount:number;hasCriticalWarning:boolean;detailOpen?:boolean}):boolean{
  return Boolean(input.detailOpen)||input.hasCriticalWarning||input.warningCount>0;
}
export type BreadcrumbTarget='project'|'product'|'wave';
export function breadcrumbTargetStep(target:BreadcrumbTarget,hasScripts:boolean):number|null{
  if(target==='project') return null; // Pusat Proyek
  if(target==='product') return 1;
  return hasScripts?4:3;
}

/**
 * Gelombang 17 — tab variasi skrip: SEMUA variasi selalu terlihat sebagai tab
 * (aktif biru solid, tidak aktif abu-abu) agar pengguna bisa melihat,
 * membandingkan judulnya, dan memilih langsung. Tidak ada variasi yang
 * disembunyikan di dropdown/panah.
 */
export interface VariationTab { index:number; label:string; title:string; active:boolean }
export function variationTabs(total:number,activeIndex:number,titles?:Array<string|null|undefined>):VariationTab[]{
  const count=Math.max(0,Math.floor(total)||0);
  if(count===0) return [];
  const active=Math.min(count-1,Math.max(0,Math.floor(activeIndex)||0));
  return Array.from({length:count},(_,i)=>({
    index:i,
    label:`Variasi ${i+1}`,
    title:String(titles?.[i]||'').trim(),
    active:i===active,
  }));
}

/**
 * Gelombang 17 — kotak unggah tahap 5 per pola footage.
 * Pasangan dekat+jauh: hanya kotak Demo + Detail (masing-masing multi-file).
 * Unggah campuran (pilah otomatis) hanya untuk satu sumber.
 */
export type UploadBoxId='demo'|'detail'|'umum'|'campuran';
export function uploadBoxesForFootageMode(mode:string|null|undefined):UploadBoxId[]{
  return mode==='single_per_video'?['umum','campuran']:['demo','detail'];
}

/**
 * Gelombang 17 — validasi minimal pasangan: wajib minimal 1 Demo + 1 Detail
 * untuk satu output; surplus (mis. 2 Demo + 3 Detail) boleh dan dibagi merata
 * oleh perencana. Ini hanya pesan tampilan; gerbang kuota per skrip yang
 * sudah ada tidak diubah di sini.
 */
export function pairMinimalValidation(demoCount:number,detailCount:number):{ready:boolean;message:string}{
  const demo=Math.max(0,Math.floor(demoCount)||0);
  const detail=Math.max(0,Math.floor(detailCount)||0);
  if(demo>=1&&detail>=1){
    return {ready:true,message:`Minimal pasangan terpenuhi: ${demo} Demo + ${detail} Detail`};
  }
  if(demo===0&&detail===0){
    return {ready:false,message:'Butuh minimal 1 Klip Demo dan 1 Klip Detail'};
  }
  if(detail===0){
    return {ready:false,message:`Butuh minimal 1 Klip Detail lagi (Demo sudah ${demo})`};
  }
  return {ready:false,message:`Butuh minimal 1 Klip Demo lagi (Detail sudah ${detail})`};
}
