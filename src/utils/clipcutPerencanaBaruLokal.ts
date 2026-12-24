/**
 * Adapter lokal perencana generasi baru (Gelombang 14).
 *
 * Satu otak yang sama dengan server: unit visual lokal
 * (visual_events per entry, atau entry utuh bila belum ada event)
 * diterjemahkan ke inventaris prototipe bersama, klausa dari slot
 * templat segmentasi lokal, keputusan sekali oleh rencanakanBaru,
 * lalu slot rencana lokal dibangun dari keluarannya. Tidak ada
 * mutasi pasca-pemilihan: flag/status bukti diteruskan apa adanya.
 */

import {
  hitungJendelaBersih,
  rencanakanBaru,
  type AdeganInventaris,
  type HasilPerencanaBaru,
  type OpsiVariasiPerencana,
  type PenandaTerlarang,
  type SumberFootageBaru,
} from '../../shared/clipcutPerencanaBaru';
import {
  bangunInventarisBaru,
  inferSumberDariNama,
  bangunKlausaBaru,
  pilihFallbackInventaris,
  normalisasiSkorKualitas,
  normalisasiSkorMenarik,
  type UnitMentahInventaris,
} from '../../shared/clipcutPerencanaBaruAdapter';
import {
  deteksiMerekTerpusat,
  type LabelBuktiAdegan,
} from '../../shared/clipcutKataKunci';
import type {
  LocalLedgerRecord,
  LocalVisualEvent,
} from '../services/clipcutLocalDb';
import type { SlotRencana } from '../types/clipcut';

export interface VideoSumberLokalBaru {
  id: number;
  file: string;
  path: string;
  durasi: number;
  role: string;
}

export interface HasilAdapterPerencanaBaruLokal {
  slots: SlotRencana[];
  hasil: HasilPerencanaBaru;
  inventaris: AdeganInventaris[];
  ringkasanMesinBaru: Record<string, any>;
}

type LabelBuktiUnitLokalFn = (params: {
  entry?: LocalLedgerRecord | null;
  ev?: LocalVisualEvent | null;
  merek?: string | null;
  kategori?: string | null;
}) => LabelBuktiAdegan[];

type MetaKeadaanLokalFn = (
  entry: LocalLedgerRecord | undefined | null,
  ev: LocalVisualEvent | undefined | null
) => Record<string, any>;

export function penandaTerlarangLokal(
  entry: LocalLedgerRecord,
  ev: LocalVisualEvent | null
): PenandaTerlarang[] {
  const terlarang = new Set<PenandaTerlarang>();
  const alasan = [
    ev?.unusable_reason || '',
    entry.unusable_reason || '',
    ev?.empty_moment_type || entry.empty_moment_type || '',
    ev?.activity_phase || '',
  ]
    .join(' ')
    .toLowerCase();
  if (entry.usable === false || ev?.usable === false) {
    terlarang.add(/blur|buram|black|hitam/.test(alasan) ? 'buram' : 'kosong');
  }
  if (ev?.is_blurry || ev?.is_black) terlarang.add('buram');
  const kosongTipe = ev?.empty_moment_type || entry.empty_moment_type;
  if (kosongTipe && kosongTipe !== 'none') {
    terlarang.add(kosongTipe === 'blur_black_blocked' ? 'buram' : 'kosong');
  }
  if ((ev?.has_product_visible ?? entry.has_product_visible) === false) {
    terlarang.add('kosong');
  }
  if ((ev?.has_meaningful_activity ?? entry.has_meaningful_activity) === false) {
    terlarang.add('kosong');
  }
  if (ev?.activity_phase === 'exit_winddown' && ev?.has_meaningful_activity === false) {
    terlarang.add('ekor');
  }
  // G19 penanda piksel jalur lokal (audit frame-g19): event
  // plastik/meja kosong terang dengan fraksi gelap produk nyaris
  // nol dan tengah datar adalah kosong terlarang walau label
  // vision menyebut produk/RILIZA. Berlaku juga untuk event
  // cache lama yang hanya punya avg_luma + histogram.
  const luma = ev?.avg_luma;
  const hist = ev?.luma_histogram;
  if (typeof luma === 'number' && Array.isArray(hist) && hist.length >= 16) {
    const fraksiGelap = hist.slice(0, 5).reduce((a, b) => a + b, 0);
    const fraksiTerang = hist.slice(13).reduce((a, b) => a + b, 0);
    const tengahDatar =
      ev?.center_sharpness == null || ev.center_sharpness <= 0.12;
    const tepiRendah = ev?.edge_density == null || ev.edge_density <= 0.16;
    if (
      luma >= 0.72 &&
      fraksiGelap <= 0.08 &&
      fraksiTerang >= 0.55 &&
      tengahDatar &&
      tepiRendah
    ) {
      terlarang.add('kosong');
    }
  }
  return [...terlarang];
}

export function bangunSlotMesinBaruLokal(params: {
  slotTemplat: SlotRencana[];
  sourceEntries: LocalLedgerRecord[];
  videoSumber: VideoSumberLokalBaru[];
  durAudio: number;
  merek?: string | null;
  kategori?: string | null;
  /** G22: mode pasangan pilihan pengguna (footage_mode/peran). */
  modePasangan?: boolean | null;
  labelBuktiUnit: LabelBuktiUnitLokalFn;
  metaKeadaan: MetaKeadaanLokalFn;
  /** Variasi berbenih G17 dari antrean reroll (benih+indeks+tanda). */
  variasi?: OpsiVariasiPerencana | null;
}): HasilAdapterPerencanaBaruLokal {
  const { slotTemplat, sourceEntries, videoSumber, kategori } = params;
  // G22 R3 paritas server/lokal: merek terpusat dari seluruh
  // naskah + merek terbaca event kemasan.
  const merek = deteksiMerekTerpusat({
    teksList: slotTemplat.map((s) => String(s.teks_asli || '')),
    merekBrief: params.merek ?? null,
    merekTerbacaList: sourceEntries.flatMap((e) =>
      (e.visual_events || []).map((ev) => ev.merek_terbaca)
    ),
  });
  const entryByVideoId = new Map<number, LocalLedgerRecord>();
  videoSumber.forEach((v, idx) => {
    if (sourceEntries[idx]) entryByVideoId.set(v.id, sourceEntries[idx]);
  });

  // Inventaris: satu unit per visual_event; entry tanpa event jadi
  // satu unit utuh dari metadata klipnya.
  const unitMentah: UnitMentahInventaris[] = [];
  const asalUnit = new Map<
    string,
    { entry: LocalLedgerRecord; ev: LocalVisualEvent | null; videoId: number }
  >();
  videoSumber.forEach((src, idx) => {
    const entry = sourceEntries[idx];
    if (!entry) return;
    const dur = Math.max(0.5, Number(src.durasi || entry.durasi || 6));
    const sumber: SumberFootageBaru =
      videoSumber.length <= 1
        ? 'tunggal'
        : src.role === 'demo' || src.role === 'detail'
          ? src.role
          : // G21: peran hilang -> penamaan file demo/detail arufi.
            (inferSumberDariNama(src.file || src.path) ?? 'tunggal');
    const events =
      Array.isArray(entry.visual_events) && entry.visual_events.length
        ? entry.visual_events
        : [null];
    events.forEach((ev, evIdx) => {
      const mulai = ev ? Math.max(0, Number(ev.start_frac || 0) * dur) : 0;
      const selesai = ev
        ? Math.min(dur, Math.max(mulai + 0.3, Number(ev.end_frac || 1) * dur))
        : dur;
      const meta = params.metaKeadaan(entry, ev);
      const id = `v${src.id}e${evIdx}`;
      asalUnit.set(id, { entry, ev, videoId: src.id });
      unitMentah.push({
        id,
        footageId: `v${src.id}`,
        sumber,
        mulai,
        selesai,
        puncak:
          ev?.apex_start_frac != null && ev?.apex_end_frac != null
            ? ((Number(ev.apex_start_frac) + Number(ev.apex_end_frac)) / 2) * dur
            : null,
        labelBukti: params.labelBuktiUnit({ entry, ev, merek, kategori }),
        keadaanProduk: meta.keadaan_produk || null,
        // G19: merek terbaca hanya dari event ini sendiri; OCR
        // warisan entry utuh membuat plastik kosong di ekor
        // footage tampak kemasan utuh bermerek.
        merekTerbaca: ev ? ev.merek_terbaca || null : entry.merek_terbaca || null,
        unboxingStage: meta.unboxing_stage || null,
        isProductInUse: meta.is_product_in_use ?? null,
        isPackagingHero: meta.is_packaging_hero ?? null,
        hasProductVisible: (ev?.has_product_visible ?? entry.has_product_visible) ?? null,
        hasMeaningfulActivity: (ev?.has_meaningful_activity ?? entry.has_meaningful_activity) ?? null,
        hasColorVariants: meta.has_color_variants ?? null,
        humanPresence: meta.human_presence || ev?.human_presence || null,
        terlarang: penandaTerlarangLokal(entry, ev),
        skorMenarik: normalisasiSkorMenarik(
          ev?.scroll_stop_score ?? entry.scroll_stop_score ?? null,
          ev?.is_scroll_stopper ?? entry.is_scroll_stopper ?? null
        ),
        skorKualitas: normalisasiSkorKualitas(
          ev?.quality_score != null
            ? Number(ev.quality_score) <= 1
              ? Number(ev.quality_score) * 100
              : Number(ev.quality_score)
            : entry.quality_score != null
              ? Number(entry.quality_score) <= 1
                ? Number(entry.quality_score) * 100
                : Number(entry.quality_score)
              : ev?.sharpness_score != null
                ? Number(ev.sharpness_score) * 100
                : null
        ),
        deskripsi: ev?.event_label || entry.visual_summary || undefined,
        teksBukti: [
          ev?.event_label || '',
          ev ? '' : entry.visual_summary || '',
          ev?.content_category || entry.content_category || '',
          ...(ev?.visible_actions || entry.visible_actions || []),
          ...(ev?.visible_objects || entry.visible_objects || []),
          ...(ev?.visible_parts || entry.visible_parts || []),
          ...(ev?.visual_tags || entry.visual_tags || []),
        ].join(' '),
      });
    });
  });

  const inventaris = bangunInventarisBaru(unitMentah);
  const klausaTerpetakan = bangunKlausaBaru(
    slotTemplat.map((s) => ({
      teks: String(s.teks_asli || ''),
      mulai: Number(s.mulai || 0),
      akhir: Number(s.akhir || 0),
      kata: Array.isArray(s.kata) ? s.kata : null,
      segmen: s.segmen_nama || s.struktur_asli?.nama_segmen || null,
      peran: s.peran_alur || null,
      panduanVisual: s.arahan_visual || null,
    })),
    params.durAudio
  );
  const hasil = rencanakanBaru({
    klausa: klausaTerpetakan.map((k) => k.klausa),
    inventaris,
    kategori,
    merek,
    modePasangan:
      params.modePasangan ??
      (videoSumber.some((v) => v.role === 'demo') &&
      videoSumber.some((v) => v.role === 'detail')
        ? true
        : null),
    variasi: params.variasi ?? null,
  });

  const adeganById = new Map(inventaris.map((a) => [a.id, a]));
  const klausaById = new Map(klausaTerpetakan.map((k) => [k.klausa.id, k]));
  const slowmoCap = 1.12;

  const slots: SlotRencana[] = hasil.slot.map((slot, i) => {
    const terpetakan = klausaById.get(slot.klausaId);
    const induk = slotTemplat[terpetakan?.indeksSlotInduk[0] ?? i] || slotTemplat[0];
    // G20: kata dari semua slot templat, disaring rentang slot
    // hasil — slot reveal panjang mencakup kata kalimat merek,
    // size, dan curiosity sekaligus untuk caption/overlay.
    const kataInduk = slotTemplat.flatMap((s) =>
      (s?.kata || []).filter(
        (k) =>
          Number(k.mulai || 0) >= Number(s.mulai || 0) - 0.01 &&
          Number(k.mulai || 0) < Number(s.akhir || 0)
      )
    );
    const kataTeriris = kataInduk.filter((k) => {
      const tengah = (Number(k.mulai || 0) + Number(k.akhir || 0)) / 2;
      // Kata yang mulai tepat di akhir klausa adalah kalimat
      // berikutnya, bukan bagian slot ini.
      const batasKlausa = terpetakan?.klausa.selesai ?? slot.selesai;
      return (
        tengah >= slot.mulai - 0.01 &&
        tengah < slot.selesai + 0.01 &&
        Number(k.mulai || 0) < batasKlausa - 0.01
      );
    });
    const adegan = slot.adeganId ? adeganById.get(slot.adeganId) : null;
    // Gelombang 16A: fallback tidak pernah gambar kosong/ekor/buram
    // (dan tidak lagi mulai dari detik 0 footage yang bisa kosong).
    // Pendukung sah terdekat = adegan inventaris layak berkualitas
    // tertinggi, boleh pakai ulang dan terflag, jendela bersih.
    const adeganFallback =
      !adegan || !asalUnit.get(adegan.id)
        ? pilihFallbackInventaris(inventaris, {
            peran: slot.peran,
            labelDicari: slot.kataKunci.map((k) => k.id),
            bolehDipakai: (a) => asalUnit.has(a.id),
          })
        : null;
    const asal = adegan
      ? asalUnit.get(adegan.id)
      : adeganFallback
        ? asalUnit.get(adeganFallback.id)
        : undefined;
    const fallbackEksplisit = !adegan || !asalUnit.get(adegan.id);
    const srcFallback = videoSumber[0];
    const src = asal
      ? videoSumber.find((v) => v.id === asal.videoId) || srcFallback
      : srcFallback;
    const entry = asal?.entry || entryByVideoId.get(src?.id) || sourceEntries[0];
    const ev = asal?.ev || null;
    const durasiSlot = Math.max(0.25, slot.selesai - slot.mulai);
    const jendelaFallback = adeganFallback
      ? hitungJendelaBersih({
          adegan: adeganFallback,
          inventaris,
          panjang: Math.min(
            durasiSlot,
            adeganFallback.selesai - adeganFallback.mulai
          ),
          mulaiDiinginkan: adeganFallback.mulai,
        })
      : null;
    const sumberMulai = fallbackEksplisit
      ? Number((jendelaFallback?.mulai ?? 0).toFixed(6))
      : Number((slot.jendelaMulai ?? adegan!.mulai).toFixed(6));
    const sumberDurasi = fallbackEksplisit
      ? jendelaFallback
        ? Math.max(
            0.25,
            Number((jendelaFallback.selesai - jendelaFallback.mulai).toFixed(6))
          )
        : Math.min(durasiSlot, Math.max(0.25, Number(src?.durasi || durasiSlot)))
      : Math.max(
          0.25,
          Number(((slot.jendelaSelesai ?? sumberMulai + durasiSlot) - sumberMulai).toFixed(6))
        );
    const faktor = Number(
      Math.min(slowmoCap, Math.max(1.0, durasiSlot / sumberDurasi)).toFixed(6)
    );
    const keras = slot.kataKunci.filter((k) => k.kekuatan === 'keras');
    const utama = keras[0] || slot.kataKunci[0] || null;
    const gapKeras =
      slot.peran !== 'hook' && keras.some((k) => k.status !== 'terbukti');
    const teks = kataTeriris.length
      ? kataTeriris.map((k) => k.kata).join(' ')
      : // G20: slot tempo kalimat yang menelan beberapa kalimat
        // induk (reveal+curiosity) teksnya gabungan kalimat yang
        // tercakup rentangnya.
        slotTemplat
          .filter((s) => {
            const mulai = Number(s.mulai || 0);
            const akhir = Number(s.akhir || mulai);
            return akhir > slot.mulai + 0.01 && mulai < slot.selesai - 0.01;
          })
          .map((s) => String(s.teks_asli || '').trim())
          .filter(Boolean)
          .join(' ') ||
        induk?.teks_asli ||
        '';

    return {
      ...induk,
      indeks: i,
      mulai: Number(slot.mulai.toFixed(6)),
      akhir: Number(slot.selesai.toFixed(6)),
      durasi: Number(durasiSlot.toFixed(6)),
      teks_asli: teks,
      kata: kataTeriris,
      video_id: src?.id ?? induk?.video_id ?? 1,
      video_file: src?.file || induk?.video_file || '',
      video_path: src?.path || induk?.video_path || '',
      sumber_mulai: sumberMulai,
      sumber_durasi: sumberDurasi,
      faktor_slowmo: faktor,
      ...(sumberDurasi * faktor < durasiSlot - 0.05 ? { footage_kurang: true } : {}),
      kategori_media: src?.role || induk?.kategori_media,
      jenis_bidikan: ev?.shot_type || entry?.shot_type || induk?.jenis_bidikan || null,
      event_label: ev?.event_label || entry?.visual_summary || undefined,
      unit: (adegan || adeganFallback)?.id ?? null,
      event_mulai: (adegan || adeganFallback)?.mulai ?? null,
      event_akhir: (adegan || adeganFallback)?.selesai ?? null,
      visual_hold_group_id: null,
      hold_with_prev: false,
      alasan: `Mesin baru (${slot.peran}): ${(adegan || adeganFallback)?.deskripsi || ev?.event_label || entry?.filename || 'klip cadangan terflag'}`,
      label_bukti_visual: adegan
        ? [...adegan.labelBukti]
        : adeganFallback
          ? [...adeganFallback.labelBukti]
          : [],
      // Metadata adegan terpilih (bukan warisan slot templat) agar
      // QC/banner membaca keadaan yang benar-benar tampil.
      keadaan_produk:
        (adegan || adeganFallback)?.keadaanProduk ||
        ev?.keadaan_produk ||
        entry?.keadaan_produk ||
        undefined,
      merek_terbaca:
        (adegan || adeganFallback)?.merekTerbaca ||
        ev?.merek_terbaca ||
        entry?.merek_terbaca ||
        undefined,
      kata_kunci: slot.kataKunci.map((k) => ({
        id: k.id,
        label: k.label,
        teks: k.label,
        kekuatan: k.kekuatan,
        detik_jangkar: k.detikJangkar,
        sumber: 'vo' as const,
        visual_wajib: '',
        saran_shot: k.saranShot,
        status: k.status,
      })),
      kata_kunci_utama: utama
        ? {
            id: utama.id,
            label: utama.label,
            teks: utama.label,
            kekuatan: utama.kekuatan,
            detik_jangkar: utama.detikJangkar,
            sumber: 'vo' as const,
            visual_wajib: '',
            saran_shot: utama.saranShot,
            status: utama.status,
          }
        : null,
      kata_kunci_jangkar_detik: utama?.detikJangkar ?? null,
      // Timing kata lokal adalah estimasi akustik/proporsional.
      kata_kunci_jangkar_estimasi: utama?.detikJangkar != null,
      kata_kunci_status: utama?.status ?? null,
      kata_kunci_flag: gapKeras
        ? keras
            .filter((k) => k.status !== 'terbukti')
            .map((k) =>
              k.status === 'pendukung'
                ? `kata_kunci_baru_pendukung:${k.id}`
                : `kata_kunci_belum_ada_visual:${k.id}`
            )
            .join(',')
        : null,
      kata_kunci_saran_shot:
        utama && utama.status !== 'terbukti' ? utama.saranShot : null,
      pengenalan_peran:
        slot.peran === 'reveal_merek'
          ? 'pengenalan_utama'
          : slot.peran === 'reveal_lanjutan'
            ? 'pengenalan_lanjutan'
            : 'bukan_pengenalan',
      // Metadata pengenalan reveal (selaras adapter server) agar QC
      // dan ranking kandidat swap membaca status yang sama.
      ...(slot.peran === 'reveal_merek'
        ? {
            slot_pengenalan_produk: true,
            merek_disebut: merek || undefined,
            merek_status: utama?.status === 'terbukti' ? 'cocok' : 'tidak_terbaca',
            pengenalan_lolos: utama?.status === 'terbukti',
          }
        : { slot_pengenalan_produk: false }),
      jendela_terkunci: true,
      mesin_perencana: 'baru',
      perencana_baru: {
        peran: slot.peran,
        adegan_id: slot.adeganId,
        footage_id: slot.footageId,
        sumber: slot.sumber,
        puncak_di_timeline: slot.puncakDiTimeline,
        kata_kunci: slot.kataKunci,
        alasan_batas_mulai: slot.alasanBatasMulai,
        flag: slot.flag,
        variasi: slot.variasi,
      },
      ...(slot.flag.length
        ? {
            catatan_bukti: slot.flag.join(' '),
            status_bukti: (gapKeras || fallbackEksplisit
              ? 'perlu_cek'
              : 'cukup') as SlotRencana['status_bukti'],
            missing_reason: slot.flag[0],
            suggested_shot_to_record: utama?.saranShot || slot.flag[0],
            unmatched_visual_gap: gapKeras || fallbackEksplisit,
            gap_hint: slot.flag[0],
            ...(gapKeras || fallbackEksplisit ? { footage_kurang: true } : {}),
          }
        : {}),
      ...(fallbackEksplisit
        ? {
            footage_kurang: true,
            availability_status: 'footage_kurang' as const,
            missing_reason:
              'Mesin baru: tidak ada adegan layak tersisa untuk slot ini; klip cadangan terflag dipakai.',
          }
        : { availability_status: 'tersedia' as const }),
    } as SlotRencana;
  });

  return {
    slots,
    hasil,
    inventaris,
    ringkasanMesinBaru: {
      mesin_perencana: 'baru',
      slot_total: hasil.ringkasan.slotTotal,
      kata_kunci_keras_terbukti: hasil.ringkasan.kerasTerbukti,
      kata_kunci_keras_pendukung: hasil.ringkasan.kerasPendukung,
      kata_kunci_keras_belum_ada: hasil.ringkasan.kerasBelumAda,
      flag_total: hasil.ringkasan.flagTotal,
      pelanggaran: hasil.pelanggaran,
      merek_terdeteksi: hasil.merekTerdeteksi,
      ringkasan_sumber: hasil.ringkasanSumber,
      variasi: hasil.variasi,
      flag_per_slot: hasil.slot.map((s, i) => ({
        slot: i,
        peran: s.peran,
        adegan_id: s.adeganId,
        flag: s.flag,
      })),
    },
  };
}
