/**
 * Adapter server perencana generasi baru (Gelombang 14).
 *
 * Menggantikan pemanggilan pertama pilihKlipGlobalOptimal bila saklar
 * mesin_perencana = 'baru': slot narasi + unit visual server
 * diterjemahkan ke klausa/inventaris prototipe bersama
 * (shared/clipcutPerencanaBaru), keputusan diambil sekali oleh
 * rencanakanBaru, lalu keluarannya diterjemahkan balik ke bentuk
 * slots + chosenPerSlot + scoredMatrix yang dimakan susunRencana dan
 * render FFmpeg apa adanya. Tidak ada mutasi pasca-pemilihan di sini:
 * status bukti kata kunci dan flag jujur prototipe diteruskan apa
 * adanya ke slot/pilihan.
 */

import {
  hitungJendelaBersih,
  panjangBersihTerpanjang,
  rencanakanBaru,
  type AdeganInventaris,
  type HasilPerencanaBaru,
  type OpsiVariasiPerencana,
  type PenandaTerlarang,
  type SlotRencanaBaru,
  type SumberFootageBaru,
} from "../../shared/clipcutPerencanaBaru.ts";
import {
  bangunInventarisBaru,
  bangunKlausaBaru,
  inferSumberDariNama,
  pilihFallbackInventaris,
  normalisasiSkorKualitas,
  normalisasiSkorMenarik,
  type UnitMentahInventaris,
} from "../../shared/clipcutPerencanaBaruAdapter.ts";
import {
  deteksiMerekTerpusat,
  type LabelBuktiAdegan,
} from "../../shared/clipcutKataKunci.ts";
import type {
  KonfigurasiData,
  MediaRole,
  StrategiHook,
  VisualUnitAnalysis,
} from "./types.ts";

export interface HasilAdapterPerencanaBaruServer {
  slotsBaru: Array<Record<string, any>>;
  chosenPerSlot: any[];
  scoredMatrix: any[][];
  footageShortageReuse: boolean;
  unusableFallbackSlots: number[];
  visualEvidenceGapSlots: number[];
  kataKunciGapSlots: number[];
  pengenalanFallbackSlots: number[];
  hasil: HasilPerencanaBaru;
  inventaris: AdeganInventaris[];
  ringkasanMesinBaru: Record<string, any>;
}

type SkorUnitDasarFn = (params: {
  slotIdx: number;
  slotInfo: Record<string, any>;
  unit: VisualUnitAnalysis;
  durasiVideo: number[];
  cfg: KonfigurasiData;
  videoRole?: MediaRole;
  filenameTokens?: string[];
  strategiHook?: StrategiHook;
  sliceIndex?: number;
  sliceTotal?: number;
  productName?: string | null;
  productCategory?: string | null;
  totalSlots?: number;
}) => any;

type LabelBuktiUnitFn = (
  unit: VisualUnitAnalysis,
  merek?: string | null,
  kategori?: string | null
) => LabelBuktiAdegan[];

/** Penanda terlarang satu unit server dari field vision/sinyalnya. */
export function penandaTerlarangUnitServer(
  unit: VisualUnitAnalysis
): PenandaTerlarang[] {
  const alasan = [
    unit.unusable_reason || "",
    unit.discard_reason || "",
    ...(unit.scene_forbidden_reasons || []),
    unit.empty_moment_type || "",
    unit.activity_phase || "",
  ]
    .join(" ")
    .toLowerCase();
  const terlarang = new Set<PenandaTerlarang>();
  const buram =
    /blur|buram|black|hitam|shake|goyang|blocked|tertutup/.test(alasan);
  const ekor =
    /tail|ekor|exit|keluar|winddown|wind_down|meninggalkan/.test(alasan);
  if (unit.is_unusable || unit.scene_forbidden) {
    if (buram) terlarang.add("buram");
    if (ekor) terlarang.add("ekor");
    if (!buram && !ekor) terlarang.add("kosong");
  }
  if (unit.scene_class === "BUANG") terlarang.add("kosong");
  if (unit.empty_moment_type && unit.empty_moment_type !== "none") {
    terlarang.add(unit.empty_moment_type === "blur_black_blocked" ? "buram" : "kosong");
  }
  if (unit.has_product_visible === false) terlarang.add("kosong");
  if (unit.has_meaningful_activity === false) terlarang.add("kosong");
  if (unit.activity_phase === "exit_winddown" && unit.has_meaningful_activity !== true) {
    terlarang.add("ekor");
  }
  return [...terlarang];
}

function sumberUnit(
  unit: VisualUnitAnalysis,
  videoRoles: Array<MediaRole | undefined> | undefined,
  jumlahVideo: number,
  filenameTokens?: string[]
): SumberFootageBaru {
  if (jumlahVideo <= 1) return "tunggal";
  const role = videoRoles?.[unit.video];
  if (role === "demo" || role === "detail") return role;
  // G21: peran terstruktur hilang (media_roles terindeks nama
  // file lama) tidak boleh menjatuhkan pasangan demo+detail jadi
  // 'tunggal' semua — penamaan footage arufi adalah petunjuknya.
  return inferSumberDariNama(filenameTokens) ?? "tunggal";
}

export function unitServerKeMentah(params: {
  unit: VisualUnitAnalysis;
  videoRoles?: Array<MediaRole | undefined>;
  jumlahVideo: number;
  merek?: string | null;
  kategori?: string | null;
  labelBuktiUnit: LabelBuktiUnitFn;
  filenameTokens?: string[];
  footageFile?: string | null;
}): UnitMentahInventaris {
  const { unit } = params;
  const adaTrim = unit.scene_trimmed_start != null || unit.scene_trimmed_end != null;
  const selesaiTrim = Math.min(unit.b, unit.scene_trimmed_end ?? unit.b);
  // G18: awal kosong piksel yang dipotong annotateSceneStructure
  // tidak boleh masuk inventaris sebagai awal adegan layak.
  const mulaiTrim = Math.max(unit.a, unit.scene_trimmed_start ?? unit.a);
  const pakaiTrim = selesaiTrim - mulaiTrim >= 0.3;
  const trimHabis = adaTrim && !pakaiTrim;
  const selesai = pakaiTrim ? selesaiTrim : unit.b;
  const mulai = pakaiTrim ? mulaiTrim : unit.a;
  const terlarang = penandaTerlarangUnitServer(unit);
  if (trimHabis && terlarang.length === 0) {
    terlarang.push(unit.activity_phase === "exit_winddown" ? "ekor" : "kosong");
  }
  return {
    id: `u${unit.unit}`,
    footageId: `v${unit.video}`,
    ...(params.footageFile ? { footageFile: params.footageFile } : {}),
    sumber: sumberUnit(unit, params.videoRoles, params.jumlahVideo, params.filenameTokens),
    mulai,
    selesai,
    puncak: unit.scene_peak_sec ?? unit.apex_peak_t ?? null,
    labelBukti: params.labelBuktiUnit(unit, params.merek, params.kategori),
    keadaanProduk: unit.keadaan_produk || null,
    merekTerbaca: unit.merek_terbaca || null,
    unboxingStage: unit.unboxing_stage || null,
    isProductInUse: unit.is_product_in_use ?? null,
    isPackagingHero: unit.is_packaging_hero ?? null,
    hasProductVisible: unit.has_product_visible ?? null,
    hasMeaningfulActivity: unit.has_meaningful_activity ?? null,
    hasColorVariants: unit.has_color_variants ?? null,
    humanPresence: unit.human_presence || null,
    terlarang,
    skorMenarik: normalisasiSkorMenarik(
      unit.scroll_stop_score ?? null,
      unit.is_scroll_stopper ?? null
    ),
    skorKualitas: normalisasiSkorKualitas(
      unit.vision_score ?? (unit.kontras_ketajaman != null ? unit.kontras_ketajaman * 100 : null)
    ),
    deskripsi: unit.event_label || unit.visual_summary || undefined,
    teksBukti: [
      unit.event_label || "",
      unit.visual_summary || "",
      unit.content_category || "",
      ...(unit.visible_actions || []),
      ...(unit.visible_objects || []),
      ...(unit.visible_parts || []),
      ...(unit.visual_tags || []),
    ].join(" "),
  };
}

function teksSubSlot(
  induk: Record<string, any>,
  slot: SlotRencanaBaru,
  kataTeriris: any[],
  semuaSlotInduk: Array<Record<string, any>> = []
): string {
  if (kataTeriris.length) return kataTeriris.map((k) => k.kata).join(" ");
  // G20: satu slot tempo kalimat bisa menelan beberapa kalimat
  // induk berurutan (rangkaian reveal+curiosity satu unboxing
  // panjang); teksnya gabungan kalimat yang tercakup rentangnya,
  // bukan hanya kalimat induk pertama.
  const tercakup = semuaSlotInduk.filter((s) => {
    const mulai = Number(s.mulai || 0);
    const akhir = Number(s.akhir || mulai);
    return akhir > slot.mulai + 0.01 && mulai < slot.selesai - 0.01;
  });
  if (tercakup.length > 1) {
    return tercakup
      .map((s) => String(s.teks_asli || "").trim())
      .filter(Boolean)
      .join(" ");
  }
  const teksInduk = String(induk.teks_asli || "");
  const mulaiInduk = Number(induk.mulai || 0);
  const akhirInduk = Number(induk.akhir || mulaiInduk);
  if (slot.mulai <= mulaiInduk + 0.01 && slot.selesai >= akhirInduk - 0.01) {
    return teksInduk;
  }
  const kata = teksInduk.split(/\s+/).filter(Boolean);
  if (!kata.length) return teksInduk;
  const dur = Math.max(0.01, akhirInduk - mulaiInduk);
  const awal = Math.max(0, Math.min(kata.length - 1, Math.floor(((slot.mulai - mulaiInduk) / dur) * kata.length)));
  const akhir = Math.max(awal + 1, Math.min(kata.length, Math.ceil(((slot.selesai - mulaiInduk) / dur) * kata.length)));
  return kata.slice(awal, akhir).join(" ");
}

export function rencanakanBaruServer(params: {
  slots: Array<Record<string, any>>;
  analyzedUnits: VisualUnitAnalysis[];
  durasiVideo: number[];
  cfg: KonfigurasiData;
  videoRoles?: Array<MediaRole | undefined>;
  videoFiles?: string[];
  videoFilenameTokens?: string[][];
  strategiHook?: StrategiHook;
  sliceIndex?: number;
  sliceTotal?: number;
  productName?: string | null;
  productCategory?: string | null;
  merek?: string | null;
  /** G22: mode pasangan pilihan pengguna (footage_mode/peran). */
  modePasangan?: boolean | null;
  durAudio?: number;
  skorUnitDasar: SkorUnitDasarFn;
  labelBuktiUnit: LabelBuktiUnitFn;
  /** Variasi berbenih G17 dari antrean reroll (benih+indeks+tanda). */
  variasi?: OpsiVariasiPerencana | null;
}): HasilAdapterPerencanaBaruServer {
  const {
    slots,
    analyzedUnits,
    durasiVideo,
    cfg,
    videoRoles,
    productName = null,
    productCategory = null,
    merek = null,
  } = params;

  const klausaTerpetakan = bangunKlausaBaru(
    slots.map((s) => ({
      teks: String(s.teks_asli || ""),
      mulai: Number(s.mulai || 0),
      akhir: Number(s.akhir || 0),
      kata: Array.isArray(s.kata) ? s.kata : null,
      segmen: s.segmen_nama || s.struktur_asli?.nama_segmen || null,
      peran: s.peran_alur || null,
      panduanVisual: s.arahan_visual || s.visual_cue || null,
    })),
    params.durAudio ?? null
  );
  // G22 R3 paritas server/lokal: merek dari seluruh naskah VO +
  // merek terbaca unit, bukan hanya nama produk.
  const merekEfektif = deteksiMerekTerpusat({
    teksList: slots.map((s) => String(s.teks_asli || "")),
    merekBrief: merek,
    merekTerbacaList: analyzedUnits.map((u) => u.merek_terbaca),
  });
  const inventaris = bangunInventarisBaru(
    analyzedUnits.map((unit) =>
      unitServerKeMentah({
        unit,
        videoRoles,
        jumlahVideo: durasiVideo.length,
        merek: merekEfektif,
        kategori: productCategory,
        labelBuktiUnit: params.labelBuktiUnit,
        filenameTokens: params.videoFilenameTokens?.[unit.video],
        footageFile: params.videoFiles?.[unit.video] ?? null,
      })
    )
  );
  const hasil = rencanakanBaru({
    klausa: klausaTerpetakan.map((k) => k.klausa),
    inventaris,
    kategori: productCategory,
    merek: merekEfektif,
    modePasangan:
      params.modePasangan ??
      (videoRoles?.includes("demo") && videoRoles?.includes("detail")
        ? true
        : null),
    variasi: params.variasi ?? null,
  });

  const unitById = new Map(analyzedUnits.map((u) => [u.unit, u]));
  const adeganById = new Map(inventaris.map((a) => [a.id, a]));
  const klausaById = new Map(klausaTerpetakan.map((k) => [k.klausa.id, k]));
  const slowmoCap = Math.min(1.12, Math.max(1.0, Number(cfg.slowmo_maks || 1.12)));

  const slotsBaru: Array<Record<string, any>> = [];
  const chosenPerSlot: any[] = [];
  const scoredMatrix: any[][] = [];
  const unusableFallbackSlots: number[] = [];
  const visualEvidenceGapSlots: number[] = [];
  const kataKunciGapSlots: number[] = [];
  const pengenalanFallbackSlots: number[] = [];
  let footageShortageReuse = false;

  let kataSudahTerpakai = new Set<string>();
  hasil.slot.forEach((slot, i) => {
    const terpetakan = klausaById.get(slot.klausaId);
    const induk = slots[terpetakan?.indeksSlotInduk[0] ?? i] || {};
    const tercakup = slots.filter((s) => {
      const m = Number(s.mulai || 0);
      const a = Number(s.akhir || m);
      return a > slot.mulai + 0.01 && m < slot.selesai - 0.01;
    });
    const indukTerakhir =
      tercakup.length > 0 ? tercakup[tercakup.length - 1] : induk;
    // G20: kata dari semua slot induk, disaring rentang slot
    // hasil — slot reveal panjang mencakup kata kalimat merek,
    // size, dan curiosity sekaligus untuk caption/overlay.
    const kataInduk = (tercakup.length > 0 ? tercakup : slots).flatMap((s) =>
      (Array.isArray(s?.kata) ? s.kata : []).filter(
        (k: any) =>
          Number(k.mulai || 0) >= Number(s.mulai || 0) - 0.05 &&
          Number(k.mulai || 0) < Number(s.akhir || 0) + 0.05
      )
    );
    const kunciKata = (k: any) =>
      `${Number(k?.mulai || 0).toFixed(3)}|${Number(k?.akhir || 0).toFixed(3)}|${String(k?.kata || "")}`;
    let kataTeriris = kataInduk.filter((k: any) => {
      const key = kunciKata(k);
      if (kataSudahTerpakai.has(key)) return false;
      const tengah = (Number(k.mulai || 0) + Number(k.akhir || 0)) / 2;
      const batasKlausa = terpetakan?.klausa.selesai ?? slot.selesai;
      return (
        tengah >= slot.mulai - 0.02 &&
        tengah < slot.selesai + 0.02 &&
        Number(k.mulai || 0) < batasKlausa - 0.01
      );
    });
    if (kataTeriris.length === 0 && kataInduk.length > 0) {
      kataTeriris = kataInduk.filter((k: any) => !kataSudahTerpakai.has(kunciKata(k)));
    }
    for (const k of kataTeriris) {
      kataSudahTerpakai.add(kunciKata(k));
    }
    const keras = slot.kataKunci.filter((k) => k.kekuatan === "keras");
    const utamaProto = keras[0] || slot.kataKunci[0] || null;
    const kataKunciIndukRaw: any[] = (tercakup.length > 0 ? tercakup : [induk]).flatMap((s) =>
      Array.isArray(s?.kata_kunci) ? s.kata_kunci : []
    );
    const seenKkId = new Set<string>();
    const kataKunciInduk: any[] = [];
    for (const k of kataKunciIndukRaw) {
      const id = String(k?.id || "");
      if (!id || seenKkId.has(id)) continue;
      seenKkId.add(id);
      kataKunciInduk.push(k);
    }
    const kataKunciSlot = kataKunciInduk.filter((k: any) =>
      slot.kataKunci.some((sk) => sk.id === k.id)
    );
    const utamaInduk =
      kataKunciSlot.find((k: any) => k.id === utamaProto?.id) ||
      (induk.kata_kunci_utama?.id === utamaProto?.id
        ? induk.kata_kunci_utama
        : null);
    const gapKeras =
      slot.peran !== "hook" && keras.some((k) => k.status !== "terbukti");
    if (gapKeras) {
      visualEvidenceGapSlots.push(i);
      kataKunciGapSlots.push(i);
    }
    if (slot.peran === "reveal_merek" && utamaProto?.status !== "terbukti") {
      pengenalanFallbackSlots.push(i);
    }

    const teksFinal = teksSubSlot(induk, slot, kataTeriris, slots);
    const selesaiUtuh =
      /[.!?]["']?$/.test(teksFinal.trim()) ||
      Boolean(indukTerakhir?.dramatic_pause_after) ||
      slot.alasanBatasMulai === "awal" && slot.peran === "hook";
    const dramaticPauseFinal = Boolean(
      indukTerakhir?.dramatic_pause_after &&
        Math.abs(Number(indukTerakhir?.akhir ?? slot.selesai) - slot.selesai) <= 0.15
    );
    const slotBaru: Record<string, any> = {
      ...induk,
      mulai: Number(slot.mulai.toFixed(6)),
      akhir: Number(slot.selesai.toFixed(6)),
      teks_asli: teksFinal,
      kata: kataTeriris,
      sentence_complete:
        slot.peran === "hook"
          ? /[.!?]["']?$/.test(teksFinal.trim()) || slot.selesai >= (terpetakan?.klausa.selesai ?? slot.selesai) - 0.05
          : selesaiUtuh,
      dramatic_pause_after: dramaticPauseFinal,
      kata_kunci: kataKunciSlot,
      kata_kunci_utama: utamaInduk,
      kata_kunci_jangkar_detik: utamaProto?.detikJangkar ?? null,
      kata_kunci_flag: gapKeras
        ? keras
            .filter((k) => k.status !== "terbukti")
            .map((k) =>
              k.status === "pendukung"
                ? `kata_kunci_baru_pendukung:${k.id}`
                : `kata_kunci_belum_ada_visual:${k.id}`
            )
            .join(",")
        : null,
      pengenalan_peran:
        slot.peran === "reveal_merek"
          ? "pengenalan_utama"
          : slot.peran === "reveal_lanjutan"
            ? "pengenalan_lanjutan"
            : "bukan_pengenalan",
      // Jendela prototipe terkunci: susunRencana/QC tidak memperpanjang.
      jendela_terkunci: true,
      mesin_perencana: "baru",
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
    };
    slotsBaru.push(slotBaru);

    const adegan = slot.adeganId ? adeganById.get(slot.adeganId) : null;
    let unit = adegan
      ? unitById.get(Number(String(adegan.id).replace(/^u/, "")))
      : undefined;
    const fallbackEksplisit = !adegan || !unit;
    // Gelombang 16A: fallback tidak pernah gambar kosong/ekor/buram.
    // Pendukung sah terdekat = adegan inventaris layak berkualitas
    // tertinggi (boleh pakai ulang, terflag), jendelanya bersih dari
    // segmen terlarang. Hanya bila seluruh footage terlarang barulah
    // unit mentah terbaik dipakai, tetap terflag jujur.
    let adeganFallback: AdeganInventaris | null = null;
    if (fallbackEksplisit) {
      unusableFallbackSlots.push(i);
      footageShortageReuse = true;
      adeganFallback = pilihFallbackInventaris(inventaris, {
        peran: slot.peran,
        labelDicari: slot.kataKunci.map((k) => k.id),
        bolehDipakai: (a) =>
          // G18: fallback wajib punya rentang bersih nyata.
          panjangBersihTerpanjang(a, inventaris) >= 0.35 &&
          unitById.has(Number(String(a.id).replace(/^u/, ""))),
      });
      unit = adeganFallback
        ? unitById.get(Number(String(adeganFallback.id).replace(/^u/, "")))
        : [...analyzedUnits]
            .filter((u) => !u.is_unusable)
            .sort((a, b) => (b.vision_score ?? 0) - (a.vision_score ?? 0))[0] ||
          analyzedUnits[0];
    }
    if (!unit) {
      throw new Error("Mesin baru: tidak ada unit footage untuk dirender.");
    }

    const dasar = params.skorUnitDasar({
      slotIdx: i,
      slotInfo: slotBaru,
      unit,
      durasiVideo,
      cfg,
      videoRole: videoRoles?.[unit.video],
      filenameTokens: params.videoFilenameTokens?.[unit.video] || [],
      strategiHook: params.strategiHook,
      sliceIndex: params.sliceIndex,
      sliceTotal: params.sliceTotal,
      productName,
      productCategory,
      totalSlots: hasil.slot.length,
    });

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
    const mulaiJendela = fallbackEksplisit
      ? jendelaFallback
        ? jendelaFallback.mulai
        : Number(dasar.mulai || unit.a)
      : Number(slot.jendelaMulai ?? adegan!.mulai);
    const panjangJendela = fallbackEksplisit
      ? jendelaFallback
        ? Math.max(0.25, jendelaFallback.selesai - jendelaFallback.mulai)
        : Math.max(0.25, Number(dasar.panjang || durasiSlot))
      : Math.max(0.25, Number((slot.jendelaSelesai ?? mulaiJendela + durasiSlot) - mulaiJendela));
    const faktor = Number(
      Math.min(slowmoCap, Math.max(1.0, durasiSlot / panjangJendela)).toFixed(6)
    );
    const pendek = panjangJendela * faktor < durasiSlot - 0.05;
    if (pendek) footageShortageReuse = true;
    const durV = Math.max(1, durasiVideo[unit.video] || 1);
    const numBin = Math.max(3, Math.round(durV / 6));
    const tengah = mulaiJendela + panjangJendela / 2;

    const pilihan: any = {
      ...dasar,
      unit: unit.unit,
      video: unit.video,
      mulai: Number(mulaiJendela.toFixed(6)),
      panjang: Number(panjangJendela.toFixed(6)),
      faktor,
      bin: Math.min(numBin - 1, Math.floor((tengah / durV) * numBin)),
      frame_tengah: Math.round(tengah / Math.max(0.1, cfg.step_sampel)),
      pakai_ulang_slot: false,
      jendela_terkunci: true,
      mesin_perencana: "baru",
      // G19: slot pendek sudah dipecah perencana; sisa pendek = flag kekurangan.
      ...(pendek ? { footage_kurang: true } : {}),
      alasan: `Mesin baru (${slot.peran}): ${(adegan || adeganFallback)?.deskripsi || unit.event_label || unit.visual_summary || `unit ${unit.unit}`}`,
      label_bukti_visual: adegan
        ? [...adegan.labelBukti]
        : adeganFallback
          ? [...adeganFallback.labelBukti]
          : dasar.label_bukti_visual,
      kata_kunci_id: utamaProto?.id ?? null,
      kata_kunci_kekuatan: utamaProto?.kekuatan ?? null,
      kata_kunci_status: utamaProto?.status ?? null,
      kata_kunci_tingkat:
        utamaProto?.status === "terbukti"
          ? 2
          : utamaProto?.status === "pendukung"
            ? 1
            : 0,
      kata_kunci_jangkar_detik: utamaProto?.detikJangkar ?? null,
      kata_kunci_saran:
        utamaProto && utamaProto.status !== "terbukti"
          ? utamaProto.saranShot
          : null,
      kata_kunci_alasan: slot.flag.length ? slot.flag.join(" ") : null,
      pengenalan_peran: slotBaru.pengenalan_peran,
    };
    if (slot.flag.length) {
      pilihan.catatan_bukti = slot.flag.join(" ");
      pilihan.status_bukti = gapKeras || fallbackEksplisit ? "perlu_cek" : "cukup";
      pilihan.missing_reason = slot.flag[0];
      pilihan.suggested_shot_to_record =
        utamaProto?.saranShot || slot.flag[0];
      if (gapKeras || fallbackEksplisit) pilihan.footage_kurang = true;
      pilihan.unmatched_visual_gap = gapKeras || fallbackEksplisit;
      pilihan.gap_hint = slot.flag[0];
    }
    if (fallbackEksplisit) {
      pilihan.unusable_fallback = true;
      pilihan.footage_kurang = true;
      pilihan.missing_reason =
        "Mesin baru: tidak ada adegan layak tersisa untuk slot ini; klip cadangan terflag dipakai.";
    }
    if (slot.peran === "reveal_merek") {
      pilihan.slot_pengenalan_produk = true;
      pilihan.merek_disebut = merekEfektif;
      pilihan.merek_status =
        utamaProto?.status === "terbukti" ? "cocok" : "tidak_terbaca";
      pilihan.pengenalan_lolos = utamaProto?.status === "terbukti";
      pilihan.pengenalan_fallback = utamaProto?.status !== "terbukti";
      pilihan.jangkar_merek = merekEfektif;
      pilihan.jangkar_tercapai =
        slot.puncakDiTimeline != null && utamaProto?.detikJangkar != null
          ? Math.abs(slot.puncakDiTimeline - utamaProto.detikJangkar) <= 0.6
          : null;
    }
    chosenPerSlot.push(pilihan);

    // Matriks kandidat untuk alternatif manual/QC: pembukti terdekat
    // slot ini dari inventaris layak, dinilai skorUnitDasar apa adanya.
    const labelDicari = new Set(slot.kataKunci.map((k) => k.id));
    const kandidatAdegan = inventaris
      .filter((a) => !(a.terlarang || []).length && a.id !== slot.adeganId)
      .sort((x, y) => {
        const skorLabel = (a: AdeganInventaris) =>
          a.labelBukti.filter((l) => labelDicari.has(l)).length * 10 +
          (a.skorKualitas ?? 5);
        return skorLabel(y) - skorLabel(x);
      })
      .slice(0, 8);
    const alternatif = kandidatAdegan
      .map((a) => unitById.get(Number(String(a.id).replace(/^u/, ""))))
      .filter((u): u is VisualUnitAnalysis => Boolean(u))
      .map((u) =>
        params.skorUnitDasar({
          slotIdx: i,
          slotInfo: slotBaru,
          unit: u,
          durasiVideo,
          cfg,
          videoRole: videoRoles?.[u.video],
          filenameTokens: params.videoFilenameTokens?.[u.video] || [],
          strategiHook: params.strategiHook,
          sliceIndex: params.sliceIndex,
          sliceTotal: params.sliceTotal,
          productName,
          productCategory,
          totalSlots: hasil.slot.length,
        })
      );
    scoredMatrix.push([pilihan, ...alternatif]);
  });

  return {
    slotsBaru,
    chosenPerSlot,
    scoredMatrix,
    footageShortageReuse,
    unusableFallbackSlots,
    visualEvidenceGapSlots,
    kataKunciGapSlots,
    pengenalanFallbackSlots,
    hasil,
    inventaris,
    ringkasanMesinBaru: {
      mesin_perencana: "baru",
      slot_total: hasil.ringkasan.slotTotal,
      kata_kunci_keras_terbukti: hasil.ringkasan.kerasTerbukti,
      kata_kunci_keras_pendukung: hasil.ringkasan.kerasPendukung,
      kata_kunci_keras_belum_ada: hasil.ringkasan.kerasBelumAda,
      flag_total: hasil.ringkasan.flagTotal,
      pelanggaran: hasil.pelanggaran,
      merek_terdeteksi: hasil.merekTerdeteksi,
      // G21 pakem 8: keseimbangan demo+detail terlihat di QC.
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
