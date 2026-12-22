/**
 * Saklar mesin perencana Gelombang 14: pilihan per proyek/campaign,
 * tersimpan di localStorage, default mesin lama. Satu kontrol di
 * tahap 5 (Hasil & Render); jalur generate lain membaca pilihan
 * tersimpan yang sama agar tidak diam-diam kembali ke mesin lama.
 */

export type MesinPerencana = 'lama' | 'baru';

const PREFIX = 'kataklip:mesin-perencana:';

export function bacaMesinPerencana(campaignId?: string | null): MesinPerencana {
  if (!campaignId) return 'lama';
  try {
    return window.localStorage.getItem(PREFIX + campaignId) === 'baru'
      ? 'baru'
      : 'lama';
  } catch {
    return 'lama';
  }
}

export function simpanMesinPerencana(
  campaignId: string,
  mesin: MesinPerencana
): void {
  try {
    window.localStorage.setItem(PREFIX + campaignId, mesin);
  } catch {
    // Penyimpanan tidak tersedia: pilihan berlaku sesi ini saja.
  }
}
