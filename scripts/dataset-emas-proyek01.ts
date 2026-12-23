/**
 * Harness perbandingan dataset emas proyek 01 Riliza:
 * jalankan perencana baru pada inventaris manusia yang sama dengan
 * garis dasar mesin lama, mode pasangan demo+detail dan satu footage
 * detail, lalu cetak storyboard + skornya sebagai Markdown.
 *
 * Pakai: npx tsx scripts/dataset-emas-proyek01.ts
 */
import { rencanakanBaru, type HasilPerencanaBaru } from '../shared/clipcutPerencanaBaru';
import {
  INVENTARIS_DEMO,
  INVENTARIS_DETAIL,
  KLAUSA_PROYEK01,
} from '../shared/clipcutPerencanaBaru.dataset01';

function cetak(judul: string, hasil: HasilPerencanaBaru): void {
  console.log(`\n## ${judul}\n`);
  console.log('| Slot VO | Durasi | Peran | Adegan pilihan | Jendela footage | Kata kunci: status | Flag |');
  console.log('|---|---|---|---|---|---|---|');
  for (const s of hasil.slot) {
    const kk = s.kataKunci
      .map((k) => `${k.id} (${k.kekuatan}): ${k.status}`)
      .join('; ');
    console.log(
      `| ${s.mulai.toFixed(2)}–${s.selesai.toFixed(2)} ${s.klausaId} | ${(s.selesai - s.mulai).toFixed(2)} dtk | ${s.peran} | ${s.adeganId ?? '—'} (${s.sumber ?? '—'}) | ${s.jendelaMulai?.toFixed(2) ?? '—'}–${s.jendelaSelesai?.toFixed(2) ?? '—'} | ${kk || '—'} | ${s.flag.join(' ') || '—'} |`
    );
  }
  console.log(
    `\nRingkasan: slot ${hasil.ringkasan.slotTotal}, keras terbukti ${hasil.ringkasan.kerasTerbukti}, pendukung ${hasil.ringkasan.kerasPendukung}, belum ada ${hasil.ringkasan.kerasBelumAda}, flag ${hasil.ringkasan.flagTotal}, pelanggaran ${hasil.pelanggaran.length}${hasil.pelanggaran.length ? ': ' + hasil.pelanggaran.join('; ') : ''}`
  );
}

const pasangan = rencanakanBaru({
  klausa: KLAUSA_PROYEK01,
  inventaris: [...INVENTARIS_DEMO, ...INVENTARIS_DETAIL],
  kategori: 'celana',
  merek: 'Riliza',
});
cetak('Prototipe — pasangan demo+detail', pasangan);

const satu = rencanakanBaru({
  klausa: KLAUSA_PROYEK01,
  inventaris: INVENTARIS_DETAIL,
  kategori: 'celana',
  merek: 'Riliza',
});
cetak('Prototipe — satu footage detail', satu);

import {
  INVENTARIS_DEMO_BARU,
  INVENTARIS_DETAIL_BARU,
} from '../shared/clipcutPerencanaBaru.dataset01';

const pasanganBaru = rencanakanBaru({
  klausa: KLAUSA_PROYEK01,
  inventaris: [...INVENTARIS_DEMO_BARU, ...INVENTARIS_DETAIL_BARU],
  kategori: 'celana',
  merek: 'Riliza',
});
cetak('Prototipe — footage BARU pasangan demo+detail', pasanganBaru);
