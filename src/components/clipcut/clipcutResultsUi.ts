/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Gelombang 18 — logika tampilan murni area Hasil tahap 5.
 *
 * 1. Tab versi output: SEMUA versi (V1/V2/V3…) selalu terlihat di daftar
 *    video, di atas tombol Putar/Unduh/Caption/Buat Variasi. Versi adalah
 *    variasi yang sama (hasil Buat Variasi tersimpan sebagai versi baru),
 *    jadi hanya ada satu deret tab ini — tidak ada pemilih versi kedua yang
 *    tersembunyi di menu titik tiga.
 * 2. Menu proyek ringkas di baris breadcrumb explorer: inventaris isi menu
 *    titik tiga lama (kartu konteks yang berdiri sendiri) agar tidak ada
 *    fungsi yang hilang saat baris itu dihilangkan.
 */

export interface OutputVersionTab {
  version: number;
  label: string;
  active: boolean;
}

export function outputVersionTabs(
  versions: Array<{ version: number }> | null | undefined,
  activeVersion: number | null | undefined,
  hasOutput: boolean
): OutputVersionTab[] {
  if (!hasOutput) return [];
  const nums = Array.from(
    new Set(
      (Array.isArray(versions) ? versions : [])
        .map((v) => Math.floor(Number(v?.version)))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  ).sort((a, b) => a - b);
  // Output lama tanpa daftar versi tetap satu versi: V1.
  const list = nums.length > 0 ? nums : [1];
  const activeNum =
    activeVersion != null && list.includes(Math.floor(Number(activeVersion)))
      ? Math.floor(Number(activeVersion))
      : list[list.length - 1];
  return list.map((version) => ({
    version,
    label: `V${version}`,
    active: version === activeNum,
  }));
}

export type ProjectMenuItemId =
  | 'setelan-proyek'
  | 'proyek-baru'
  | 'setelan-mesin-kualitas'
  | 'pusat-proyek'
  | 'pindah-proyek';

export interface ProjectMenuItem {
  id: ProjectMenuItemId;
  label: string;
}

/**
 * Isi menu proyek di baris breadcrumb. Tiga item pertama adalah isi persis
 * menu titik tiga lama; Pusat Proyek dan Pindah Proyek dulu tombol/select
 * terpisah di baris kartu yang sama, kini ikut masuk menu yang sama.
 */
export function projectMenuItems(opts: {
  hasProjectHub: boolean;
  projectCount: number;
}): ProjectMenuItem[] {
  const items: ProjectMenuItem[] = [
    { id: 'setelan-proyek', label: 'Setelan Proyek' },
    { id: 'proyek-baru', label: 'Proyek Baru' },
    { id: 'setelan-mesin-kualitas', label: 'Setelan Mesin & Kualitas' },
  ];
  if (opts.hasProjectHub) items.push({ id: 'pusat-proyek', label: 'Pusat Proyek' });
  if (opts.projectCount > 1) items.push({ id: 'pindah-proyek', label: 'Pindah Proyek' });
  return items;
}
