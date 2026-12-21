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
