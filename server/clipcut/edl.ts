import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  FOLDER_SFX_DEFAULT,
  FOLDER_UTAMA,
  buatKonfigurasiDefault,
  terapkanPresetGayaEdit,
} from "./config.ts";
import {
  cacheFinalDinonaktifkanDariEnv,
  canonicalJsonUntukCache,
  computeFileContentSha256,
  hapusHasilCacheFinal,
  hitungKunciCacheFinal,
  pathFileCacheFinal,
  pruneCacheDirectoryLru,
  simpanHasilCacheFinal,
} from "./utils/content_cache.ts";
import {
  buildEditingTelemetry,
  computeVisualCutBoundaries,
  evaluateDualFootageRequirements,
} from "../../src/utils/clipcutProEditorRules.ts";
import {
  buildFourAnchorsAuditSummary,
  computeSelectiveDiegeticWindows,
  evaluateTrueFootageShortage,
  extractVoSilenceWindowsFromSlots,
  resolveApexOrJCutSfxTiming,
  type SelectiveDiegeticWindow,
} from "../../shared/clipcutEditorialBrain.ts";
import { planShotReframe } from "../../shared/clipcutCaptionReframe.ts";
import {
  auditJendelaFinal,
  hitungFlagPakaiUlang,
} from "../../shared/clipcutAntiUlangAdegan.ts";
import {
  assignCameraMotionToSlots,
  buildFfmpegPiecewiseSpeedRampPtsExpr,
  computeSlotColorContinuityAdjustments,
  getMotionPresetMeta,
  resolveSlotSpeedRampProfile,
  retentionFxDinonaktifkanDariEnv,
  type SlotSpeedRampProfile,
} from "../../shared/clipcutCameraMotion.ts";
import {
  beginRenderActivity,
  buildIntermediateEncoderArgs,
  buildLibx264EncoderConfig,
  buatSfx,
  cariBgm,
  cariSfx,
  deteksiInfoVideo,
  deteksiKapabilitasFfmpeg,
  durasiFile,
  ensureNormalizedSourceForRender,
  hwaccelDinonaktifkanDariEnv,
  jalankanPerintah,
  jalankanPerintahDenganProgress,
  kumpulkanSfxTransisi,
  markHardwareEncoderUnavailable,
  markHwaccelDecodeUnavailable,
  pilihEncoderVideo,
  putuskanDecodeSajaHwaccel,
  putuskanHwaccelPotongan,
  siapkanSfxOverlay,
  siapkanSfxStorytelling,
  ukurLoudnessEbur128,
  ukurLoudnessTwoPass,
  memoriTersediaGb,
} from "./ffmpeg.ts";
import { renderCtaOverlayAssets, type RenderedCtaAssets } from "./cta_renderer.ts";
import {
  bangunFileAss,
  bangunFilterOverlayVideo,
  hitungRencanaOverlay,
} from "./overlay.ts";
import {
  muatRencana,
  pathOutputProyek,
  simpanRencana,
} from "./project.ts";
import {
  inspectRenderedVideoQuality,
} from "./post_render_qc.ts";
import type {
  CameraMotionType,
  ColorLookPreset,
  CtaAnimasi,
  CtaGayaVisual,
  CtaIkon,
  CtaJenis,
  CtaPosisi,
  CtaSfxPreset,
  CtaWarnaTema,
  EditStylePreset,
  EfekLayoutBukti,
  FasePacing,
  HookPosisi,
  InfoProyek,
  InfoVideo,
  KandidatAlternatif,
  KonfigurasiData,
  LoudnessInfo,
  MotionPresetId,
  OverlayInfo,
  NarrativeGenre,
  PlatformTarget,
  Rencana,
  SlotRencana,
  StrategiCta,
  StrategiHook,
  SubjectBox,
  TransisiGaya,
  ValidasiResult,
} from "./types.ts";

function normalizeTransisiGaya(raw?: string | null): TransisiGaya {
  const tv = String(raw || "none").trim().toLowerCase();
  if (tv === "quick_fade" || tv === "soft_dissolve") return "quick_fade";
  if (tv === "whip_slide") return "whip_slide";
  if (tv === "micro_flash" || tv === "key_flash") return "micro_flash";
  return "none";
}

function normalizeMotionPreset(raw?: string | null): MotionPresetId {
  const mv = String(raw || "dynamic").trim().toLowerCase();
  if (
    mv === "none" ||
    mv === "dynamic" ||
    mv === "smooth" ||
    mv === "cinematic" ||
    mv === "energetic" ||
    mv === "minimal"
  ) {
    return mv;
  }
  return "dynamic";
}

export function cfgDariRencana(
  rencana: Rencana,
  override?: KonfigurasiData | null
): KonfigurasiData {
  if (override) return { ...override };
  return buatKonfigurasiDefault(rencana.pengaturan || {});
}

function infoProyekDariRencana(rencana: Rencana): InfoProyek {
  const prod = rencana.produk || ({} as any);
  return {
    folder: path.dirname(path.resolve(rencana.audio || ".")),
    nama: String(rencana.proyek || "proyek"),
    nama_produk: prod.nama_produk || null,
    kategori_produk: prod.kategori_produk || null,
    daftar_bukti: Array.isArray(prod.daftar_bukti) ? [...prod.daftar_bukti] : [],
    hook_text: prod.hook_text || null,
    cta_text: prod.cta_text || null,
    cta_alasan: prod.cta_alasan || null,
    bahasa: null,
    pengaturan: { ...(rencana.pengaturan || {}) },
    sumber_config: null,
    preset: prod.preset || null,
    hook_varian: Array.isArray(prod.hook_varian) ? [...prod.hook_varian] : [],
    strategi_hook: prod.strategi_hook || null,
    strategi_cta: prod.strategi_cta || null,
  };
}

export function rehitungTimelineSlot(rencana: Rencana, cfg: KonfigurasiData): void {
  const slots = rencana.slot;
  if (!slots.length) {
    throw new Error("rencana.json harus memiliki minimal 1 slot.");
  }

  const durAudio = Number(rencana.durasi_audio);
  let t = 0;
  slots.forEach((s, i) => {
    s.indeks = i;
    let mulaiBaru: number;
    let akhirBaru: number;
    if (i === slots.length - 1) {
      mulaiBaru = Number(t.toFixed(6));
      akhirBaru = Number(durAudio.toFixed(6));
    } else {
      const dur = Math.max(0.25, Number(s.durasi));
      mulaiBaru = Number(t.toFixed(6));
      akhirBaru = Number((t + dur).toFixed(6));
    }

    const mulaiLama = Number(s.mulai ?? mulaiBaru);
    const geser = mulaiBaru - mulaiLama;
    if (Math.abs(geser) > 1e-4 && Array.isArray(s.kata)) {
      for (const kw of s.kata) {
        if (kw && typeof kw.mulai === "number" && typeof kw.akhir === "number") {
          kw.mulai = Number(Math.max(0, kw.mulai + geser).toFixed(4));
          kw.akhir = Number(Math.max(kw.mulai + 0.04, kw.akhir + geser).toFixed(4));
        }
      }
    }

    s.mulai = mulaiBaru;
    s.akhir = akhirBaru;
    s.durasi = Number((akhirBaru - mulaiBaru).toFixed(6));

    const srcDur = Math.max(0.1, Number(s.sumber_durasi || s.durasi));
    const slowmoCap = Math.min(1.35, Math.max(1.0, Number(cfg.slowmo_maks || 1.35)));
    s.faktor_slowmo = Number(
      Math.min(slowmoCap, Math.max(1.0, s.durasi / srcDur)).toFixed(6)
    );
    t = akhirBaru;
  });

  const continuityAdj = computeSlotColorContinuityAdjustments(slots);
  slots.forEach((s, idx) => {
    const cAdj = continuityAdj[idx];
    if (!cAdj) return;
    s.color_continuity_luma_delta = cAdj.lumaDelta;
    s.color_continuity_warmth_delta = cAdj.warmthDelta;
  });

  rencana.ringkasan = rencana.ringkasan || {};
  rencana.ringkasan.jumlah_slot = slots.length;
  rencana.ringkasan.durasi_total = Number(
    slots.reduce((acc, x) => acc + Number(x.durasi), 0).toFixed(6)
  );

  const info = infoProyekDariRencana(rencana);
  const ovLama: Record<string, any> = { ...(rencana.overlay || {}) };
  const cfgLokal = { ...cfg };
  if ("hook_aktif" in ovLama) cfgLokal.hook_text_aktif = Boolean(ovLama.hook_aktif);
  if ("cta_aktif" in ovLama) cfgLokal.cta_aktif = Boolean(ovLama.cta_aktif);
  if ("subtitle_aktif" in ovLama) cfgLokal.subtitle_aktif = Boolean(ovLama.subtitle_aktif);
  if ("progress_bar_aktif" in ovLama) cfgLokal.retention_progress_bar = Boolean(ovLama.progress_bar_aktif);
  if ("proof_callout_aktif" in ovLama) cfgLokal.retention_proof_callout = Boolean(ovLama.proof_callout_aktif);
  if ("cta_alasan_aktif" in ovLama) cfgLokal.cta_alasan_aktif = Boolean(ovLama.cta_alasan_aktif);
  if (ovLama.cta_gaya_visual) cfgLokal.cta_gaya_visual = ovLama.cta_gaya_visual;
  if (ovLama.cta_posisi) cfgLokal.cta_posisi = ovLama.cta_posisi;
  if (ovLama.cta_warna_tema) cfgLokal.cta_warna_tema = ovLama.cta_warna_tema;
  if (ovLama.cta_ikon) cfgLokal.cta_ikon = ovLama.cta_ikon;
  if (ovLama.cta_animasi) cfgLokal.cta_animasi = ovLama.cta_animasi;
  if (ovLama.cta_sfx_preset) cfgLokal.cta_sfx_preset = ovLama.cta_sfx_preset;
  if (
    ovLama.cta_sumber === "manual" &&
    (ovLama.cta_jenis === "produk" ||
      ovLama.cta_jenis === "promo" ||
      ovLama.cta_jenis === "follow" ||
      ovLama.cta_jenis === "komentar" ||
      ovLama.cta_jenis === "keranjang")
  ) {
    cfgLokal.cta_jenis = ovLama.cta_jenis;
  }
  if (ovLama.hook_warna_tekanan) cfgLokal.hook_warna_tekanan = ovLama.hook_warna_tekanan;
  if (ovLama.hook_animasi_mode) cfgLokal.hook_animasi_mode = ovLama.hook_animasi_mode;
  if (ovLama.hook_gaya_teks) cfgLokal.hook_gaya_teks = ovLama.hook_gaya_teks;
  if (ovLama.hook_posisi) cfgLokal.hook_posisi = ovLama.hook_posisi;
  if (ovLama.strategi_hook) {
    cfgLokal.strategi_hook = ovLama.strategi_hook;
    info.strategi_hook = ovLama.strategi_hook;
  }
  if (ovLama.strategi_cta) {
    cfgLokal.strategi_cta = ovLama.strategi_cta;
    info.strategi_cta = ovLama.strategi_cta;
  }
  if (typeof ovLama.subtitle_ukuran_font === "number") {
    cfgLokal.subtitle_ukuran_font = ovLama.subtitle_ukuran_font;
  }
  if (ovLama.subtitle_posisi) cfgLokal.subtitle_posisi = ovLama.subtitle_posisi;
  if (ovLama.font_gaya) cfgLokal.font_gaya = ovLama.font_gaya;
  if (typeof ovLama.watermark_text === "string") cfgLokal.watermark_text = ovLama.watermark_text;
  if (ovLama.watermark_posisi) cfgLokal.watermark_posisi = ovLama.watermark_posisi;
  if (typeof ovLama.watermark_opasitas === "number") cfgLokal.watermark_opasitas = ovLama.watermark_opasitas;
  if (ovLama.gaya_edit) cfgLokal.gaya_edit = ovLama.gaya_edit;
  if (ovLama.profil_warna) cfgLokal.profil_warna = ovLama.profil_warna;
  if (ovLama.transisi_gaya) cfgLokal.transisi_gaya = normalizeTransisiGaya(ovLama.transisi_gaya);
  if (ovLama.motion_preset) cfgLokal.motion_preset = normalizeMotionPreset(ovLama.motion_preset);
  cfgLokal.retention_micro_cuts = false;
  if (typeof ovLama.efek_vignette === "boolean") cfgLokal.efek_vignette = ovLama.efek_vignette;
  if (typeof ovLama.vo_mastering === "boolean") cfgLokal.vo_mastering = ovLama.vo_mastering;
  if (typeof ovLama.promo_badge_text === "string") cfgLokal.promo_badge_text = ovLama.promo_badge_text;
  if (typeof ovLama.variasi_anti_duplikat === "boolean") {
    cfgLokal.variasi_anti_duplikat = ovLama.variasi_anti_duplikat;
  }
  if (typeof ovLama.seamless_loop === "boolean") {
    cfgLokal.seamless_loop = ovLama.seamless_loop;
  }
  if (typeof ovLama.subtitle_highlight_bukti === "boolean") {
    cfgLokal.subtitle_highlight_bukti = ovLama.subtitle_highlight_bukti;
  }
  if (
    ovLama.efek_layout_bukti === "normal" ||
    ovLama.efek_layout_bukti === "pip_bukti" ||
    ovLama.efek_layout_bukti === "split_before_after"
  ) {
    cfgLokal.efek_layout_bukti = ovLama.efek_layout_bukti;
  }
  if (typeof ovLama.efek_spotlight_bukti === "boolean") {
    cfgLokal.efek_spotlight_bukti = ovLama.efek_spotlight_bukti;
  }

  const ovBaru = hitungRencanaOverlay(info, slots, durAudio, cfgLokal, {
    ctaManual: ovLama.cta_sumber === "manual",
  });
  if (ovLama.bgm_file) ovBaru.bgm_file = ovLama.bgm_file;
  if (typeof ovLama.bgm_start_offset === "number") ovBaru.bgm_start_offset = ovLama.bgm_start_offset;
  if (
    ovLama.cta_sumber === "manual" &&
    (ovLama.cta_jenis === "produk" ||
      ovLama.cta_jenis === "promo" ||
      ovLama.cta_jenis === "follow" ||
      ovLama.cta_jenis === "komentar" ||
      ovLama.cta_jenis === "keranjang")
  ) {
    ovBaru.cta_jenis = ovLama.cta_jenis;
    ovBaru.cta_sumber = "manual";
  }
  rencana.overlay = ovBaru;

  slots.forEach((s, i) => {
    s.overlay = s.overlay || { hook_text: null, cta_text: null, subtitle: null };
    s.overlay.hook_text =
      ovBaru.hook_aktif && s.mulai < ovBaru.hook_akhir ? ovBaru.hook_text : null;
    s.overlay.cta_text =
      ovBaru.cta_aktif && (i === slots.length - 1 || s.fase_pacing === "closing" || s.peran_alur === "CTA")
        ? ovBaru.cta_text
        : null;
    s.overlay.subtitle = ovBaru.subtitle_aktif ? s.teks_asli : null;
  });
}

function hitungOverlapInterval(a1: number, d1: number, a2: number, d2: number): number {
  return Math.max(0, Math.min(a1 + d1, a2 + d2) - Math.max(a1, a2));
}

/**
 * Audit QC pra-simpan: flag pakai-ulang/kekurangan adegan unik tanpa
 * mengganti atau menggeser pilihan perencana (Gelombang 16).
 */
export function perbaikiRencanaOtomatisQC(
  rencana: Rencana,
  cfgOverride?: KonfigurasiData | null
): string[] {
  const slots = rencana.slot || [];
  if (!slots.length) return [];
  // Gelombang 16: rencana hanya diaudit, tidak dimutasi. Keputusan
  // perencana adalah satu-satunya keputusan; bentrok anti-ulang
  // menjadi flag jujur, bukan penggantian/geser diam-diam.
  void cfgOverride;
    const jendela = slots.map((sl, idx) => ({
      videoId: sl.video_id,
      kunciSumber: (sl as any)?.source_sha256 || null,
      mulai: Number(sl.sumber_mulai || 0),
      durasi: Math.max(0.3, Number(sl.sumber_durasi || sl.durasi || 0.8)),
      unitId: sl.unit ?? null,
      sceneKey: (sl as any)?.sceneKey || null,
      slotIndeks: idx,
      terkunci: Boolean(sl.terkunci),
      holdGroupId: sl.visual_hold_group_id || null,
    }));
    const logAudit: string[] = [];
    for (const flag of hitungFlagPakaiUlang(jendela)) {
      const sl = slots[flag.slotIndeks];
      if (!sl) continue;
      sl.pakai_ulang_slot = flag.pakaiUlang;
      if (flag.berulangDengan.length) {
        sl.adegan_berulang_dengan = flag.berulangDengan;
      }
      if (flag.pakaiUlang) {
        sl.footage_kurang = true;
        sl.missing_reason =
          sl.missing_reason ||
          "Adegan yang sama masih dipakai di bagian lain (audit, tidak diganti otomatis).";
        logAudit.push(
          `Audit perencana: adegan #${flag.slotIndeks + 1} berulang dengan slot ${flag.berulangDengan.map((x) => x + 1).join(", ")}; tidak diganti otomatis.`
        );
      }
    }
    const pasangan = auditJendelaFinal(jendela);
    rencana.ringkasan = rencana.ringkasan || {};
    (rencana.ringkasan as any).kekurangan_adegan_unik = {
      ada: pasangan.length > 0,
      pasangan: pasangan.map((x) => ({
        slotA: x.slotA,
        slotB: x.slotB,
        overlapDetik: x.overlapDetik,
        sebab: x.terkunciA || x.terkunciB ? "terkunci" : "stok_habis",
        pesan: x.pesan,
      })),
      saran:
        pasangan.length > 0
          ? "Tambahkan footage adegan lain atau longgarkan kunci slot yang berulang."
          : null,
    };
    return logAudit;
  }

export function validasiSinkronDanAlur(rencana: Rencana): ValidasiResult {
  const slots = rencana.slot || [];
  const durAudio = Number(rencana.durasi_audio || 0);
  const totalSlot = slots.reduce((acc, s) => acc + Number(s.durasi || 0), 0);
  const selisih = Math.abs(totalSlot - durAudio);

  let kontinu = true;
  let tEks = 0;
  for (const s of slots) {
    if (Math.abs(Number(s.mulai || 0) - tEks) > 0.02) {
      kontinu = false;
      break;
    }
    tEks = Number(s.akhir || 0);
  }

  const ov = rencana.overlay;
  const outro = Number(ov?.outro_detik || 0);
  const fps = Math.max(1, Number(rencana.pengaturan?.fps || 30));
  const frameTol = 1 / fps + 0.03;
  const durTotalOv = Number(ov?.durasi_video_total || durAudio + outro);
  const sinkronOutro =
    durTotalOv + 0.005 >= durAudio + outro &&
    Math.abs(durTotalOv - (durAudio + outro)) <= frameTol;
  const sinkron = Boolean(slots.length) && selisih <= frameTol && kontinu && sinkronOutro;

  const peringatan: string[] = [];
  if (!sinkron) {
    peringatan.push(
      `Durasi slot (${totalSlot.toFixed(2)}s) belum sinkron dengan audio (${durAudio.toFixed(2)}s).`
    );
  }

  const ringkasan = (rencana.ringkasan || {}) as Record<string, any>;
  if (typeof ringkasan.transkrip_peringatan === "string" && ringkasan.transkrip_peringatan.trim()) {
    peringatan.push(ringkasan.transkrip_peringatan.trim());
  }
  const totalSumberDurasi = (rencana.video_sumber || []).reduce(
    (acc, v) => acc + Number(v.durasi || 0),
    0
  );
  const videoDurationsById = new Map<number, number>(
    (rencana.video_sumber || []).map((v) => [Number(v.id), Math.max(0, Number(v.durasi || 0))])
  );
  const footagePendekDariVo = evaluateTrueFootageShortage({
    totalUniqueSourceDuration: totalSumberDurasi,
    durAudio,
    hasExplicitShortageFlag: Boolean(ringkasan.footage_lebih_pendek_dari_vo),
    slots,
    videoDurationsById,
  });
  if (footagePendekDariVo) {
    peringatan.push("Stok footage lebih pendek dari durasi VO");
  }

  const openingTagged = slots.filter((s) => s.fase_pacing === "opening" || s.peran_alur === "Hook");
  const hookSlots = openingTagged.length ? openingTagged : slots.length ? [slots[0]] : [];
  const hookDur = hookSlots.reduce((acc, s) => acc + Number(s.durasi || 0), 0);
  const strategiHook: StrategiHook =
    (ov?.strategi_hook as StrategiHook) ||
    ((rencana.produk as any)?.strategi_hook as StrategiHook) ||
    (rencana.pengaturan?.strategi_hook as StrategiHook) ||
    "auto";
  let hookSkor = 0;
  const hookCatatan: string[] = [];

  if (hookSlots.length >= 2) {
    hookSkor += 25;
  } else if (hookSlots.length === 1 && hookDur <= 1.8) {
    hookSkor += 18;
  } else {
    hookCatatan.push("Pembuka terlalu panjang tanpa pergantian klip (disarankan <= 1.5d atau >= 2 klip pembuka).");
  }

  if (hookSlots.length >= 2) {
    const sameVid = hookSlots[0].video_id === hookSlots[1].video_id;
    const sameShot =
      hookSlots[0].jenis_bidikan && hookSlots[0].jenis_bidikan === hookSlots[1].jenis_bidikan;
    if (!sameVid && !sameShot) {
      hookSkor += 25;
    } else if (!sameVid || !sameShot) {
      hookSkor += 16;
      hookCatatan.push("Kontras pembuka bisa ditingkatkan dengan beda sumber klip dan tipe bidikan.");
    } else {
      hookSkor += 6;
      hookCatatan.push("Dua adegan pembuka memakai sumber video & tipe bidikan yang sama.");
    }
  } else if (hookSlots.length === 1) {
    hookSkor += 12;
  }

  const gerakAwal = Number(hookSlots[0]?.skor?.gerakan ?? 0.5);
  if (gerakAwal >= 0.45) {
    hookSkor += 25;
  } else if (gerakAwal >= 0.3) {
    hookSkor += 15;
    hookCatatan.push("Gerakan klip pertama agak tenang; pertimbangkan klip aksi/pemakaian.");
  } else {
    hookSkor += 5;
    hookCatatan.push("Klip pembuka terlalu statis.");
  }

  const hookText = String(ov?.hook_text || "").trim();
  const hookKata = hookText ? hookText.split(/\s+/).filter(Boolean).length : 0;
  if (ov?.hook_aktif && hookKata >= 2 && hookKata <= 8) {
    hookSkor += 25;
  } else if (ov?.hook_aktif && hookKata > 0) {
    hookSkor += 14;
    hookCatatan.push("Judul pembuka idealnya 2-8 kata singkat agar terbaca dalam sekejap.");
  } else {
    hookCatatan.push("Judul pembuka nonaktif atau belum terisi.");
  }

  const hookStatus: "kuat" | "cukup" | "lemah" =
    hookSkor >= 80 ? "kuat" : hookSkor >= 55 ? "cukup" : "lemah";

  const durs = slots.map((s) => Math.max(0.1, Number(s.durasi || 0)));
  const avgCut = durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : 0;
  const maxCut = durs.length ? Math.max(...durs) : 0;
  let retSkor = 0;
  const retCatatan: string[] = [];

  if (avgCut <= 2.4) {
    retSkor += 30;
  } else if (avgCut <= 3.2) {
    retSkor += 26;
  } else if (avgCut <= 4.2) {
    retSkor += 20;
  } else {
    retSkor += 12;
    retCatatan.push(`Rata-rata durasi adegan (${avgCut.toFixed(1)}d/klip) cukup panjang; pastikan gerak klip tetap terasa dinamis.`);
  }

  if (maxCut <= 2.6) {
    retSkor += 20;
  } else if (maxCut <= 3.3) {
    retSkor += 14;
  } else {
    retSkor += 6;
    retCatatan.push(`Ada klip statis terlalu lama (${maxCut.toFixed(1)}d).`);
  }

  let samePairs = 0;
  for (let i = 1; i < slots.length; i++) {
    if (slots[i].hold_with_prev) continue;
    if (
      slots[i].video_id === slots[i - 1].video_id &&
      slots[i].jenis_bidikan === slots[i - 1].jenis_bidikan
    ) {
      samePairs++;
    }
  }
  if (samePairs === 0) {
    retSkor += 20;
  } else if (samePairs === 1) {
    retSkor += 14;
  } else {
    retSkor += 6;
    retCatatan.push(`${samePairs} transisi memakai video & tipe bidikan yang sama berturut-turut.`);
  }

  if (ov?.subtitle_aktif) {
    retSkor += 7;
  } else {
    retCatatan.push("Subtitle karaoke nonaktif; penonton tanpa suara bisa kehilangan konteks.");
  }
  if (ov?.progress_bar_aktif) retSkor += 4;
  if (ov?.proof_callout_aktif) retSkor += 4;

  if (outro <= 0.1) {
    retSkor += 15;
  } else if (outro <= 0.6) {
    retSkor += 10;
  } else {
    retSkor += 4;
    retCatatan.push(`Frame beku di akhir ${outro.toFixed(1)}d rawan drop-off sebelum CTA.`);
  }

  const retStatus: "sangat_tinggi" | "tinggi" | "cukup" | "rendah" =
    retSkor >= 85 ? "sangat_tinggi" : retSkor >= 70 ? "tinggi" : retSkor >= 50 ? "cukup" : "rendah";

  // CTA Quality & Relevance Audit (0-100)
  let ctaSkor = 0;
  const ctaCatatan: string[] = [];
  const closingTagged = slots.filter((s) => s.fase_pacing === "closing" || s.peran_alur === "CTA");
  const ctaSlots = closingTagged.length ? closingTagged : slots.length ? [slots[slots.length - 1]] : [];
  const lastSlot = ctaSlots[ctaSlots.length - 1] || slots[slots.length - 1];
  const ctaGabung = [
    String(ov?.cta_text || ""),
    String(ov?.cta_instruksi_text || ""),
    ...ctaSlots.map((s) => String(s.teks_asli || "")),
  ]
    .join(" ")
    .toLowerCase();
  const instruksiJelas =
    Boolean(ov?.cta_aktif) &&
    /\b(cek|klik|tap|pencet|pilih|checkout|follow|ikuti|simpan|keranjang|kiri|bawah|tautan|link|produk|komen|komentar|promo|ambil|lihat)\b/i.test(
      ctaGabung
    );
  const alasanTerdeteksi = Boolean(
    ov?.cta_aktif &&
      ov?.cta_alasan_aktif !== false &&
      String(ov?.cta_alasan_text || "").trim().length >= 6
  );
  const plat = String(rencana.pengaturan?.platform_target || "universal");
  const jenisCta = String(ov?.cta_jenis || "produk");
  const selarasPlatform =
    !ov?.cta_aktif ||
    plat === "universal" ||
    plat === "tiktok" ||
    plat === "shopee" ||
    ((plat === "reels" || plat === "shorts") && jenisCta !== "keranjang");

  if (!ov?.cta_aktif) {
    ctaCatatan.push("Ajakan akhir (CTA) sedang nonaktif.");
  } else {
    ctaSkor += instruksiJelas ? 25 : 10;
    if (!instruksiJelas) ctaCatatan.push("Instruksi aksi CTA kurang spesifik (cantumkan cek/tap tautan, promo, komen, atau follow).");

    ctaSkor += alasanTerdeteksi ? 25 : 8;
    if (!alasanTerdeteksi) ctaCatatan.push("Tambahkan alasan/manfaat agar penonton merasa ajakan relevan bagi mereka.");

    const durCta = Math.max(0, Number(ov.cta_akhir || 0) - Number(ov.cta_mulai || 0));
    if (durCta >= 1.6 && durCta <= 4.2 && outro <= 0.6) {
      ctaSkor += 20;
    } else if (durCta >= 1.1) {
      ctaSkor += 12;
      ctaCatatan.push(`Durasi CTA ${durCta.toFixed(1)}d kurang ideal; targetkan 1.8d-3.5d tanpa frame beku.`);
    } else {
      ctaSkor += 5;
      ctaCatatan.push("Durasi CTA terlalu singkat untuk terbaca nyaman.");
    }

    const focusY = lastSlot?.focus_y;
    const kejelasanCta = Number(lastSlot?.skor?.kejelasan ?? 0.6);
    const posCta = String(ov.cta_posisi || "auto");
    const posAman =
      posCta === "atas" || posCta === "tengah" || focusY == null || focusY <= 0.66;
    if (posAman && kejelasanCta >= 0.45) {
      ctaSkor += 15;
    } else {
      ctaSkor += 6;
      ctaCatatan.push("Fokus visual slot CTA kurang ideal; pertimbangkan pindah posisi CTA ke Atas/Tengah.");
    }

    const firstCtaIdx = ctaSlots.length ? slots.indexOf(ctaSlots[0]) : slots.length - 1;
    const prevSlot = firstCtaIdx > 0 ? slots[firstCtaIdx - 1] : null;
    const freshCtaCut = !prevSlot || !lastSlot || prevSlot.video_id !== lastSlot.video_id;
    if (selarasPlatform && freshCtaCut) {
      ctaSkor += 15;
    } else {
      ctaSkor += selarasPlatform ? 9 : 6;
      if (!selarasPlatform) ctaCatatan.push(`Jenis CTA '${ov.cta_jenis}' kurang cocok untuk mirroring ke '${plat}' (gunakan Produk/Promo/Follow).`);
    }
  }
  const ctaStatus: "kuat" | "cukup" | "lemah" =
    ctaSkor >= 80 ? "kuat" : ctaSkor >= 55 ? "cukup" : "lemah";

  // Claim-to-Proof Visual Relevance Audit (0-100) with backwards-compatible fallback
  const hasClaimScores = slots.some((s) => typeof s.skor_bukti_klaim === "number");
  let buktiSkorRaw = 0;
  let jumlahKlaimKuat = 0;
  let jumlahPerluCek = 0;
  const buktiCatatan: string[] = [];

  if (hasClaimScores) {
    const slotScores = slots.map((s) => {
      const val =
        typeof s.skor_bukti_klaim === "number"
          ? s.skor_bukti_klaim
          : Math.round(((s.skor?.bukti ?? 0.62) * 0.6 + (s.skor?.total ?? 0.65) * 0.4) * 100);
      const clamped = Math.max(0, Math.min(100, Math.round(val)));
      if (s.status_bukti === "kuat" || clamped >= 74) jumlahKlaimKuat++;
      if (s.status_bukti === "perlu_cek" || clamped < 54) {
        jumlahPerluCek++;
        const reason = s.catatan_bukti
          ? s.catatan_bukti
          : `Adegan ${Number(s.indeks ?? 0) + 1} perlu pengecekan kesesuaian visual.`;
        if (buktiCatatan.length < 4) buktiCatatan.push(reason);
      }
      return clamped;
    });
    buktiSkorRaw = Math.round(
      slotScores.reduce((a, b) => a + b, 0) / Math.max(1, slotScores.length)
    );
  } else {
    const avgFallback =
      slots.length > 0
        ? slots.reduce(
            (acc, s) =>
              acc + Math.round(((s.skor?.bukti ?? 0.62) * 0.6 + (s.skor?.total ?? 0.65) * 0.4) * 100),
            0
          ) / slots.length
        : 60;
    buktiSkorRaw = Math.max(0, Math.min(100, Math.round(avgFallback)));
    jumlahKlaimKuat = slots.filter(
      (s) => (s.skor?.bukti ?? 0.62) * 0.6 + (s.skor?.total ?? 0.65) * 0.4 >= 0.72
    ).length;
    jumlahPerluCek = slots.filter(
      (s) => (s.skor?.bukti ?? 0.62) * 0.6 + (s.skor?.total ?? 0.65) * 0.4 < 0.52
    ).length;
  }
  const buktiStatus: "kuat" | "cukup" | "lemah" =
    buktiSkorRaw >= 74 ? "kuat" : buktiSkorRaw >= 55 ? "cukup" : "lemah";
  if (buktiCatatan.length === 0 && jumlahPerluCek > 0) {
    buktiCatatan.push(`${jumlahPerluCek} adegan disarankan diperiksa kesesuaian visualnya.`);
  }

  // Automated Quality Control (Auto-QC) holistic scoring
  const videoMap = new Map<number, { durasi: number }>();
  for (const v of rencana.video_sumber || []) {
    videoMap.set(Number(v.id), { durasi: Number(v.durasi || 0) });
  }
  const singleShortClip =
    (rencana.video_sumber || []).length === 1 &&
    Number(rencana.video_sumber?.[0]?.durasi || 99) < 2.6;

  let overlapCount = 0;
  let oobCount = 0;
  let shortSlotCount = 0;
  const isuTerdeteksi: Array<{
    kode: string;
    tingkat: "info" | "peringatan" | "kritis";
    slot_idx?: number;
    pesan: string;
  }> = [];

  if (!sinkron || !kontinu) {
    isuTerdeteksi.push({
      kode: "SYNC_MISMATCH",
      tingkat: "kritis",
      pesan: `Timeline slot (${totalSlot.toFixed(2)}s) tidak sinkron dengan durasi audio (${durAudio.toFixed(2)}s).`,
    });
  }

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (Number(s.durasi || 0) < 0.55) shortSlotCount++;
    const vid = videoMap.get(Number(s.video_id));
    if (vid && vid.durasi > 0) {
      const sStart = Number(s.sumber_mulai || 0);
      const sDur = Number(s.sumber_durasi || s.durasi || 0);
      if (sStart < -0.02 || sStart + sDur > vid.durasi + 0.12) {
        oobCount++;
        if (isuTerdeteksi.length < 6) {
          isuTerdeteksi.push({
            kode: "SOURCE_OOB",
            tingkat: "kritis",
            slot_idx: i,
            pesan: `Adegan #${i + 1} (${s.video_file || "klip"}) melampaui durasi video sumber.`,
          });
        }
      }
    }
    for (let j = i + 1; j < slots.length; j++) {
      if (Number(s.video_id) !== Number(slots[j].video_id) || singleShortClip) continue;
      const ovLen = hitungOverlapInterval(
        Number(s.sumber_mulai || 0),
        Math.max(0.3, Number(s.sumber_durasi || s.durasi || 0.8)),
        Number(slots[j].sumber_mulai || 0),
        Math.max(0.3, Number(slots[j].sumber_durasi || slots[j].durasi || 0.8))
      );
      if (ovLen > 0.12) {
        overlapCount++;
        if (isuTerdeteksi.length < 6) {
          const sebab =
            s.terkunci || slots[j].terkunci
              ? "karena slot terkunci"
              : "karena stok adegan berbeda habis";
          isuTerdeteksi.push({
            kode: "OVERLAP_KLIP",
            tingkat: "peringatan",
            slot_idx: j,
            pesan: `Bagian ${i + 1} dan ${j + 1} masih memakai adegan yang sama (${ovLen.toFixed(2)} detik tumpang tindih) ${sebab} — tambah footage adegan lain agar tiap bagian berbeda.`,
          });
        }
      }
    }
  }

  if (samePairs >= 2 && isuTerdeteksi.length < 6) {
    isuTerdeteksi.push({
      kode: "TRANSISI_IDENTIK",
      tingkat: "info",
      pesan: `${samePairs} perpindahan adegan beruntun memakai sumber video dan tipe bidikan yang sama.`,
    });
  }
  if (jumlahPerluCek > 0 && isuTerdeteksi.length < 6) {
    const firstWeak = slots.findIndex(
      (s) => s.status_bukti === "perlu_cek" || (typeof s.skor_bukti_klaim === "number" && s.skor_bukti_klaim < 54)
    );
    isuTerdeteksi.push({
      kode: "BUKTI_LEMAH",
      tingkat: "peringatan",
      ...(firstWeak >= 0 ? { slot_idx: firstWeak } : {}),
      pesan: `${jumlahPerluCek} adegan memiliki kesesuaian visual rendah; gunakan Ganti Klip untuk memilih alternatif relevan.`,
    });
  }
  if (hookSkor < 55 && isuTerdeteksi.length < 6) {
    isuTerdeteksi.push({
      kode: "HOOK_LEMAH",
      tingkat: "peringatan",
      slot_idx: 0,
      pesan: "Hook 3 detik awal masih kurang kontras atau judul pembuka belum aktif.",
    });
  }

  const videoSrcList = rencana.video_sumber || [];
  const hasHybridSrc = videoSrcList.some((v) => v.role === "hybrid");
  const demoSrcList = videoSrcList.filter((v) => v.role === "demo");
  const detailSrcList = videoSrcList.filter((v) => v.role === "detail");
  const dualRequired = Boolean(
    ringkasan.wajib_dua_kategori ||
      (demoSrcList.length > 0 && detailSrcList.length > 0) ||
      (rencana.pengaturan?.footage_mode === "multi_demo_detail" && !hasHybridSrc)
  );
  const demoLayakSummary =
    typeof ringkasan.demo_layak === "number" ? Number(ringkasan.demo_layak) : demoSrcList.length;
  const detailLayakSummary =
    typeof ringkasan.detail_layak === "number" ? Number(ringkasan.detail_layak) : detailSrcList.length;
  const evalSources = videoSrcList.map((v) => {
    const isDemo = v.role === "demo";
    const isDetail = v.role === "detail";
    const usable = isDemo ? demoLayakSummary > 0 : isDetail ? detailLayakSummary > 0 : true;
    return {
      id: v.id,
      nama: v.file,
      role: v.role || null,
      usable,
    };
  });
  const dualReport = evaluateDualFootageRequirements({
    dualFootageRequired: dualRequired,
    sources: evalSources,
    slots: slots.map((s) => ({
      indeks: s.indeks,
      video_id: s.video_id,
      kategori_media: s.kategori_media || videoSrcList.find((v) => v.id === s.video_id)?.role || null,
      variasi_ulang: s.variasi_ulang || null,
      durasi: s.durasi,
    })),
  });
  if (!dualReport.valid) {
    for (const msg of dualReport.warnings) {
      if (!peringatan.includes(msg)) peringatan.push(msg);
      if (isuTerdeteksi.length < 8) {
        const isCritical =
          dualRequired &&
          (dualReport.status === "missing_category" ||
            dualReport.status === "unusable_category" ||
            dualReport.status === "unbalanced_timeline");
        isuTerdeteksi.push({
          kode:
            dualReport.status === "missing_category"
              ? "DUAL_FOOTAGE_MISSING"
              : dualReport.status === "unusable_category"
                ? "DUAL_FOOTAGE_UNUSABLE"
                : "DUAL_FOOTAGE_IMBALANCED",
          tingkat: isCritical ? "kritis" : "peringatan",
          pesan: msg,
        });
      }
    }
  }

  const fourAnchorsAudit = buildFourAnchorsAuditSummary(slots);
  const perencanaBaruSummary =
    ringkasan.perencana_baru && typeof ringkasan.perencana_baru === "object"
      ? (ringkasan.perencana_baru as Record<string, any>)
      : null;
  const hardTerbuktiPb =
    typeof perencanaBaruSummary?.kata_kunci_keras_terbukti === "number"
      ? Number(perencanaBaruSummary.kata_kunci_keras_terbukti)
      : null;
  const hardBelumPb =
    typeof perencanaBaruSummary?.kata_kunci_keras_belum_ada === "number"
      ? Number(perencanaBaruSummary.kata_kunci_keras_belum_ada)
      : null;
  const adaCelahKerasTotal =
    hardTerbuktiPb === 0 && hardBelumPb !== null && hardBelumPb > 0;
  let roleMismatchCount = 0;
  if (dualRequired && demoLayakSummary > 0 && detailLayakSummary > 0) {
    slots.forEach((s, idx) => {
      const kat = s.kategori_media || videoSrcList.find((v) => v.id === s.video_id)?.role || null;
      const pbPeran = s.perencana_baru?.peran;
      const adalahHookSlot = pbPeran === "hook" || (idx === 0 && s.affiliate_pillar === "hook");
      const adalahRevealSlot =
        pbPeran === "reveal_merek" || s.pengenalan_peran === "pengenalan_utama";
      if (adalahHookSlot && kat === "detail") {
        roleMismatchCount++;
        if (isuTerdeteksi.length < 10) {
          isuTerdeteksi.push({
            kode: "DUAL_FOOTAGE_ROLE_MISMATCH",
            tingkat: "peringatan",
            slot_idx: idx,
            pesan: `Hook #${idx + 1} memakai footage detail padahal demo tersedia.`,
          });
        }
      } else if (adalahRevealSlot && kat === "demo") {
        roleMismatchCount++;
        if (isuTerdeteksi.length < 10) {
          isuTerdeteksi.push({
            kode: "DUAL_FOOTAGE_ROLE_MISMATCH",
            tingkat: "peringatan",
            slot_idx: idx,
            pesan: `Reveal produk #${idx + 1} memakai footage demo padahal detail/unboxing tersedia.`,
          });
        }
      }
    });
  }
  if (adaCelahKerasTotal && isuTerdeteksi.length < 10) {
    isuTerdeteksi.push({
      kode: "KATA_KUNCI_BELUM_TERBUKTI",
      tingkat: "kritis",
      pesan: `0 dari ${hardBelumPb} kata kunci keras terbukti secara visual (kemungkinan analisis vision tidak aktif atau footage pembukti belum tersedia).`,
    });
  }

  const completeSentenceCount = slots.filter((s) => s.sentence_complete !== false).length;
  const qcKeutuhanKalimat = slots.length
    ? Math.max(40, Math.min(100, Math.round((completeSentenceCount / slots.length) * 100)))
    : 100;
  const uniquePillars = new Set(slots.map((s) => s.affiliate_pillar).filter(Boolean));
  const qc4Pilar =
    slots.length >= 4
      ? Math.min(100, 56 + uniquePillars.size * 11)
      : slots.length > 0
        ? Math.min(100, 65 + uniquePillars.size * 12)
        : 70;
  const qcDemoDetail = dualRequired
    ? dualReport.valid
      ? Math.max(45, 96 - roleMismatchCount * 18)
      : dualReport.status === "warning"
        ? Math.max(40, 72 - roleMismatchCount * 12)
        : 42
    : Math.max(75, buktiSkorRaw);
  const qcBlurHitam =
    typeof ringkasan.bebas_blur_hitam === "number"
      ? Math.max(0, Math.min(100, Math.round(ringkasan.bebas_blur_hitam)))
      : dualReport.status === "unusable_category"
        ? 55
        : 95;

  const qcVisual = adaCelahKerasTotal
    ? Math.min(Math.max(0, buktiSkorRaw), 48)
    : Math.max(0, Math.min(100, buktiSkorRaw));
  const qcRitme = Math.max(
    0,
    Math.min(
      100,
      Math.round(hookSkor * 0.3 + retSkor * 0.45 + (ov?.cta_aktif ? ctaSkor : retSkor) * 0.25)
    )
  );
  const qcAntiUlang = Math.max(0, Math.min(100, 100 - overlapCount * 22 - samePairs * 10));
  const qcAudioSync = Math.max(
    0,
    Math.min(
      100,
      (sinkron ? 100 : Math.max(20, Math.round(90 - selisih * 40))) -
        (kontinu ? 0 : 15) -
        oobCount * 15 -
        shortSlotCount * 8
    )
  );
  const penaltiKalimat = qcKeutuhanKalimat < 65 ? 8 : 0;
  const qcSkor = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        qcVisual * 0.24 +
          qcRitme * 0.2 +
          qcAntiUlang * 0.2 +
          qcAudioSync * 0.2 +
          qcDemoDetail * 0.16
      ) - penaltiKalimat
    )
  );
  const lulusOtomasi = Boolean(
    sinkron &&
      overlapCount === 0 &&
      oobCount === 0 &&
      qcSkor >= 72 &&
      !adaCelahKerasTotal &&
      roleMismatchCount === 0 &&
      (!dualRequired || dualReport.valid)
  );
  const qcStatus: "siap_tayang" | "layak_dengan_catatan" | "perlu_perbaikan" =
    lulusOtomasi && qcSkor >= 80
      ? "siap_tayang"
      : qcSkor >= 62 && oobCount === 0 && !adaCelahKerasTotal
        ? "layak_dengan_catatan"
        : "perlu_perbaikan";
  const perbaikanOtomatis: string[] = Array.isArray(ringkasan.qc_perbaikan_otomatis)
    ? ringkasan.qc_perbaikan_otomatis.map((x: unknown) => String(x))
    : [];

  // Storytelling & Audio-Visual Choreography Audit (0-100)
  const genre: NarrativeGenre =
    (ringkasan.narrative_genre as NarrativeGenre) ||
    (ov?.narrative_genre as NarrativeGenre) ||
    slots[0]?.narrative_genre ||
    "affiliate_persuasion";
  const emotionScores = slots.map((s) => {
    const sm = String(s.emotion_tone || "");
    const um = String((s as any).emotion_mood || "");
    if (!sm) return 68;
    if (sm && um && sm === um) return 94;
    if (s.visual_metaphor || (typeof s.skor_bukti_klaim === "number" && s.skor_bukti_klaim >= 72)) {
      return 84;
    }
    return 74;
  });
  const koherensiEmosi = emotionScores.length
    ? Math.round(emotionScores.reduce((a, b) => a + b, 0) / emotionScores.length)
    : 70;
  const syncOffsets = slots
    .map((s) => s.apex_sync_offset_ms)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const sinkronStresVokal = syncOffsets.length
    ? Math.max(
        52,
        Math.min(
          98,
          Math.round(
            100 -
              syncOffsets.reduce((a, b) => a + Math.abs(b), 0) / syncOffsets.length / 7
          )
        )
      )
    : slots.some((s) => s.vocal_stress_time != null)
      ? 84
      : Math.min(88, Math.round(hookSkor * 0.4 + retSkor * 0.6));
  const durMin = durs.length ? Math.min(...durs) : 0;
  const durDiffRange = maxCut - durMin;
  let lumaJumps = 0;
  for (let i = 1; i < slots.length; i++) {
    const la = slots[i - 1].luma_avg;
    const lb = slots[i].luma_avg;
    if (typeof la === "number" && typeof lb === "number" && Math.abs(la - lb) > 0.3) {
      lumaJumps++;
    }
  }
  const hasVariedTransitions =
    new Set(slots.slice(1).map((s) => s.transition_in || "hard_cut")).size >= 2;
  const ritmeDramatis = Math.max(
    45,
    Math.min(
      98,
      Math.round(
        72 +
          (durDiffRange >= 0.45 ? 12 : 4) +
          (hasVariedTransitions ? 8 : 0) -
          lumaJumps * 9
      )
    )
  );
  const storytellingSkor = Math.max(
    0,
    Math.min(100, Math.round(koherensiEmosi * 0.35 + sinkronStresVokal * 0.3 + ritmeDramatis * 0.35))
  );
  const storytellingCatatan: string[] = [];
  if (lumaJumps > 0) {
    storytellingCatatan.push(
      `${lumaJumps} transisi antar klip memiliki selisih pencahayaan cukup tajam (otomatis dinormalisasi saat render).`
    );
  }
  if (syncOffsets.length > 0 && sinkronStresVokal >= 82) {
    storytellingCatatan.push("Momen puncak visual selaras dengan aksen penekanan suara narator.");
  }

  return {
    sinkron,
    selisih_detik: Number(selisih.toFixed(4)),
    durasi_slot_total: Number(totalSlot.toFixed(4)),
    durasi_audio: Number(durAudio.toFixed(4)),
    outro_detik: Number(outro.toFixed(4)),
    durasi_video_total: Number(durTotalOv.toFixed(4)),
    peringatan_alur: peringatan,
    hook_audit: {
      skor: hookSkor,
      status: hookStatus,
      catatan: hookCatatan,
      strategi: strategiHook,
    },
    retensi_audit: {
      skor: retSkor,
      status: retStatus,
      rata_durasi_cut: Number(avgCut.toFixed(2)),
      maks_durasi_cut: Number(maxCut.toFixed(2)),
      catatan: retCatatan,
    },
    cta_audit: {
      skor: ctaSkor,
      status: ctaStatus,
      alasan_terdeteksi: alasanTerdeteksi,
      instruksi_jelas: instruksiJelas,
      selaras_platform: selarasPlatform,
      catatan: ctaCatatan,
    },
    bukti_audit: {
      skor: buktiSkorRaw,
      status: buktiStatus,
      jumlah_klaim_kuat: jumlahKlaimKuat,
      jumlah_perlu_cek: jumlahPerluCek,
      catatan: buktiCatatan,
    },
    qc_audit: {
      skor: qcSkor,
      status: qcStatus,
      lulus_otomasi: lulusOtomasi,
      dimensi: {
        kesesuaian_visual: qcVisual,
        alur_ritme: qcRitme,
        anti_pengulangan: qcAntiUlang,
        sinkron_audio: qcAudioSync,
        bebas_blur_hitam: qcBlurHitam,
        kecocokan_demo_detail: qcDemoDetail,
        keutuhan_kalimat: qcKeutuhanKalimat,
        kejelasan_4_pilar: qc4Pilar,
      },
      isu_terdeteksi: isuTerdeteksi,
      perbaikan_otomatis: perbaikanOtomatis,
    },
    dual_footage_validation: {
      wajib_dua_kategori: dualReport.required,
      demo_tersedia: demoSrcList.length,
      detail_tersedia: detailSrcList.length,
      demo_terpakai: dualReport.used_demo_slots,
      detail_terpakai: dualReport.used_detail_slots,
      demo_layak: dualReport.usable_demo_count,
      detail_layak: dualReport.usable_detail_count,
      status: dualReport.valid
        ? "valid"
        : dualReport.status === "warning"
          ? "peringatan"
          : "butuh_penyesuaian",
      pesan: dualReport.warnings,
    },
    ...(ringkasan.post_render_qc ? { post_render_qc: ringkasan.post_render_qc } : {}),
    four_anchors_audit: fourAnchorsAudit,
    storytelling_audit: {
      skor: storytellingSkor,
      genre,
      koherensi_emosi: koherensiEmosi,
      sinkron_stres_vokal: sinkronStresVokal,
      ritme_dramatis: ritmeDramatis,
      catatan: storytellingCatatan,
    },
    transkrip_status: ringkasan.transkrip_status || undefined,
    transkrip_sumber: ringkasan.transkrip_sumber || undefined,
    transkrip_peringatan: ringkasan.transkrip_peringatan ?? null,
    transkrip_kemiripan_skrip:
      typeof ringkasan.transkrip_kemiripan_skrip === "number"
        ? ringkasan.transkrip_kemiripan_skrip
        : null,
  };
}


/** Gerbang anti-ulang mutasi manual server: pilihan pengguna dikunci
 * sementara, slot lain diganti kandidat bebas/terflag, lalu kunci asli
 * dipulihkan. Dipakai ganti/ubah/pisah/hapus/pindah/restore. */
function tegakkanAntiUlangManualServer(rencana: Rencana, indeksManual: number[] = []): void {
  const kunciAsli = rencana.slot.map((sl) => Boolean(sl.terkunci));
  for (const idx of indeksManual) {
    if (rencana.slot[idx]) rencana.slot[idx].terkunci = true;
  }
  try {
    perbaikiRencanaOtomatisQC(rencana);
  } finally {
    rencana.slot.forEach((sl, i) => {
      sl.terkunci = kunciAsli[i] ?? Boolean(sl.terkunci);
    });
  }
}

export function gantiKlipSlot(
  rencana: Rencana,
  params: {
    slotIdx: number;
    videoId: number;
    sumberMulai: number;
    sumberDurasi?: number | null;
    arahZoom?: "in" | "out" | null;
    kekuatanZoom?: number | null;
    alasan?: string | null;
  }
): Rencana {
  const { slotIdx, videoId, sumberMulai, sumberDurasi, arahZoom, kekuatanZoom, alasan } = params;
  const slots = rencana.slot;
  if (slotIdx < 0 || slotIdx >= slots.length) {
    throw new Error(`Indeks slot tidak valid: ${slotIdx}`);
  }
  const cfgAktif = cfgDariRencana(rencana);
  const sumber = (rencana.video_sumber || []).find((v) => Number(v.id) === Number(videoId));
  if (!sumber) {
    throw new Error(`video_id tidak ditemukan di rencana.json: ${videoId}`);
  }

  const s = slots[slotIdx];
  const durSlot = Number(s.durasi);
  const durVid = Number(sumber.durasi || durSlot);
  const slowmoMaks = Math.min(1.35, Math.max(1.0, Number(cfgAktif.slowmo_maks || 1.35)));
  const minNeededSrc = durSlot / slowmoMaks;
  let mulaiBersih = Math.max(0, Math.min(Number(sumberMulai), Math.max(0, durVid - 0.35)));
  // G19: jendela kandidat adalah batas bersih; jangan diperpanjang
  // mengejar durasi slot dan jangan digeser masuk ekor footage.
  // Bila jendela bersih lebih pendek dari slot, durasi slot
  // dipersingkat ke jendela x slow-mo tak-terlihat dan sisanya
  // diberikan ke slot berikutnya (visual lanjut lebih cepat),
  // bukan putar-mundur di dalam jendela.
  void minNeededSrc;
  const sumberDur =
    sumberDurasi == null
      ? Math.min(durSlot, Math.max(0.35, durVid - mulaiBersih))
      : Math.max(
          0.35,
          Math.min(Number(sumberDurasi), Math.max(0.35, durVid - mulaiBersih))
        );

  s.video_id = Number(sumber.id);
  s.video_file = sumber.file;
  s.video_path = sumber.path;
  if (sumber.role) s.kategori_media = sumber.role;
  s.sumber_mulai = Number(mulaiBersih.toFixed(6));
  s.sumber_durasi = Number(sumberDur.toFixed(6));
  s.faktor_slowmo = Number(
    Math.min(slowmoMaks, Math.max(1.0, durSlot / Math.max(0.1, sumberDur))).toFixed(6)
  );
  delete (s as unknown as Record<string, unknown>).boomerang;
  if (sumberDur * slowmoMaks < durSlot - 0.04) {
    const maksDur = Math.max(0.6, sumberDur * slowmoMaks);
    const sisa = durSlot - maksDur;
    s.durasi = Number(maksDur.toFixed(6));
    const tetangga = slots[slotIdx + 1] || slots[slotIdx - 1];
    if (tetangga) {
      tetangga.durasi = Number((Number(tetangga.durasi) + sisa).toFixed(6));
    }
  }
  s.hold_with_prev = false;
  s.visual_hold_group_id = null;
  delete s.manual_zoom;
  delete s.manual_pan_x;
  delete s.manual_pan_y;
  const nextSlot = slots[slotIdx + 1];
  if (nextSlot && nextSlot.hold_with_prev) {
    nextSlot.hold_with_prev = false;
    nextSlot.visual_hold_group_id = null;
  }
  if (arahZoom === "in" || arahZoom === "out") s.arah_zoom = arahZoom;
  if (kekuatanZoom != null) {
    s.kekuatan_zoom = Number(Math.max(0, Math.min(0.4, Number(kekuatanZoom))).toFixed(4));
  }
  s.frame_tengah = Math.round((mulaiBersih + sumberDur * 0.5) / Math.max(0.1, cfgAktif.step_sampel));
  s.alasan = alasan || `Dipilih manual (${s.video_file} [${mulaiBersih.toFixed(1)}s])`;
  Object.assign(s, { unit: null, sceneKey: null, rangkaian_lengkap: false, pengenalan_lolos: null, event_mulai: null, event_akhir: null });

  rehitungTimelineSlot(rencana, cfgAktif);
  tegakkanAntiUlangManualServer(rencana, [slotIdx]);
  rehitungTimelineSlot(rencana, cfgAktif);
  return rencana;
}

export function ubahMulaiDanDurasiSlot(
  rencana: Rencana,
  params: {
    slotIdx: number;
    sumberMulai?: number | null;
    durasiSlot?: number | null;
    peranAlur?: string | null;
  }
): Rencana {
  const { slotIdx, sumberMulai, durasiSlot, peranAlur } = params;
  const slots = rencana.slot;
  if (slotIdx < 0 || slotIdx >= slots.length) {
    throw new Error(`Indeks slot tidak valid: ${slotIdx}`);
  }
  const cfgAktif = cfgDariRencana(rencana);
  const slowmoMaks = Math.min(1.35, Math.max(1, Number(cfgAktif.slowmo_maks || 1.35)));
  const s = slots[slotIdx];
  const sumber = (rencana.video_sumber || []).find((v) => Number(v.id) === Number(s.video_id));
  const durVid = sumber ? Number(sumber.durasi) : 999.0;

  delete (s as unknown as Record<string, unknown>).boomerang;
  if (sumberMulai != null && Number.isFinite(sumberMulai)) {
    const m = Math.max(0, Math.min(Number(sumberMulai), Math.max(0, durVid - 0.3)));
    s.sumber_mulai = Number(m.toFixed(6));
    s.frame_tengah = Math.round((m + Number(s.durasi) * 0.5) / Math.max(0.1, cfgAktif.step_sampel));
  }
  if (durasiSlot != null && Number.isFinite(durasiSlot)) {
    if (slots.length > 1) {
      const tetanggaIdx = slotIdx + 1 < slots.length ? slotIdx + 1 : slotIdx - 1;
      const tetangga = slots[tetanggaIdx];
      const gabung = Number(s.durasi) + Number(tetangga.durasi);
      const durMin = 0.6;
      // G19: durasi slot tidak melebihi jendela bersih x slow-mo
      // tak-terlihat; kelebihan durasi tetap di slot tetangga.
      const maksJendela =
        Number(s.sumber_durasi || 0) > 0
          ? Number(s.sumber_durasi) * slowmoMaks
          : gabung - durMin;
      const durBaru = Math.max(
        durMin,
        Math.min(Number(durasiSlot), gabung - durMin, Math.max(durMin, maksJendela))
      );
      s.durasi = Number(durBaru.toFixed(6));
      tetangga.durasi = Number((gabung - durBaru).toFixed(6));
    } else {
      const maksJendela =
        Number(s.sumber_durasi || 0) > 0
          ? Number(s.sumber_durasi) * slowmoMaks
          : durVid < 990
            ? durVid * slowmoMaks
            : 999;
      const durBaru = Math.max(
        0.6,
        Math.min(Number(durasiSlot), Math.max(0.6, maksJendela))
      );
      s.durasi = Number(durBaru.toFixed(6));
    }
  }
  if (typeof peranAlur === "string" && peranAlur.trim()) {
    const bersihPeran = peranAlur.trim().slice(0, 120);
    s.peran_alur = bersihPeran;
    s.segmen_nama = bersihPeran;
    s.metode_peran = "manual";
  }

  rehitungTimelineSlot(rencana, cfgAktif);
  tegakkanAntiUlangManualServer(rencana, [slotIdx]);
  rehitungTimelineSlot(rencana, cfgAktif);
  return rencana;
}

export function hapusSlot(rencana: Rencana, slotIdx: number): Rencana {
  const slots = rencana.slot;
  if (slots.length <= 1) {
    throw new Error("Tidak dapat menghapus slot terakhir.");
  }
  if (slotIdx < 0 || slotIdx >= slots.length) {
    throw new Error(`Indeks slot tidak valid: ${slotIdx}`);
  }
  const cfgAktif = cfgDariRencana(rencana);
  const [dibuang] = slots.splice(slotIdx, 1);
  const targetIdx = slotIdx > 0 ? slotIdx - 1 : 0;
  const tujuan = slots[targetIdx];

  tujuan.durasi = Number((Number(tujuan.durasi) + Number(dibuang.durasi)).toFixed(6));
  const teksA = String(tujuan.teks_asli || "").trim();
  const teksB = String(dibuang.teks_asli || "").trim();
  if (slotIdx > 0) {
    tujuan.teks_asli = `${teksA} ${teksB}`.trim();
    tujuan.kata = [...(tujuan.kata || []), ...(dibuang.kata || [])];
  } else {
    tujuan.teks_asli = `${teksB} ${teksA}`.trim();
    tujuan.kata = [...(dibuang.kata || []), ...(tujuan.kata || [])];
  }
  const buktiGabung = [...(tujuan.label_bukti || [])];
  for (const b of dibuang.label_bukti || []) {
    if (!buktiGabung.includes(b)) buktiGabung.push(b);
  }
  tujuan.label_bukti = buktiGabung;

  rehitungTimelineSlot(rencana, cfgAktif);
  tegakkanAntiUlangManualServer(rencana, [targetIdx]);
  rehitungTimelineSlot(rencana, cfgAktif);
  return rencana;
}

export function pindahSlot(rencana: Rencana, dariIdx: number, keIdx: number): Rencana {
  const slots = rencana.slot;
  const n = slots.length;
  if (dariIdx < 0 || dariIdx >= n || keIdx < 0 || keIdx >= n) {
    throw new Error(`Indeks pindah tidak valid: ${dariIdx} -> ${keIdx}`);
  }
  if (dariIdx === keIdx) return rencana;
  const cfgAktif = cfgDariRencana(rencana);
  const [item] = slots.splice(dariIdx, 1);
  slots.splice(keIdx, 0, item);
  rehitungTimelineSlot(rencana, cfgAktif);
  tegakkanAntiUlangManualServer(rencana, [keIdx]);
  rehitungTimelineSlot(rencana, cfgAktif);
  return rencana;
}

export function kunciSlot(rencana: Rencana, slotIdx: number, terkunci: boolean): Rencana {
  const slots = rencana.slot;
  if (slotIdx < 0 || slotIdx >= slots.length) {
    throw new Error(`Indeks slot tidak valid: ${slotIdx}`);
  }
  slots[slotIdx].terkunci = Boolean(terkunci);
  return rencana;
}

export function ubahFramingSlot(
  rencana: Rencana,
  params: {
    slotIdx: number;
    manualZoom: number;
    manualPanX: number;
    manualPanY: number;
  }
): Rencana {
  const slots = rencana.slot;
  if (params.slotIdx < 0 || params.slotIdx >= slots.length) {
    throw new Error(`Indeks slot tidak valid: ${params.slotIdx}`);
  }
  const s = slots[params.slotIdx];
  const rawZoom = Number(params.manualZoom);
  const safeZoom = Number.isFinite(rawZoom)
    ? Math.max(0.4, Math.min(2.5, Number(rawZoom.toFixed(3))))
    : 1.0;
  const rawPanX = Number(params.manualPanX);
  const rawPanY = Number(params.manualPanY);
  const safePanX = Number.isFinite(rawPanX)
    ? Math.max(-0.4, Math.min(1.4, Number(rawPanX.toFixed(4))))
    : 0.5;
  const safePanY = Number.isFinite(rawPanY)
    ? Math.max(-0.4, Math.min(1.4, Number(rawPanY.toFixed(4))))
    : 0.5;
  const isNeutral =
    Math.abs(safeZoom - 1.0) <= 0.015 &&
    Math.abs(safePanX - 0.5) <= 0.01 &&
    Math.abs(safePanY - 0.5) <= 0.01;
  if (isNeutral) {
    delete s.manual_zoom;
    delete s.manual_pan_x;
    delete s.manual_pan_y;
  } else {
    s.manual_zoom = Number(safeZoom.toFixed(3));
    s.manual_pan_x = safePanX;
    s.manual_pan_y = safePanY;
  }
  return rencana;
}

export function pisahSlot(
  rencana: Rencana,
  slotIdx: number,
  splitAtLocalSec?: number | null
): Rencana {
  const slots = rencana.slot;
  if (slotIdx < 0 || slotIdx >= slots.length) {
    throw new Error(`Indeks slot tidak valid: ${slotIdx}`);
  }
  const cfgAktif = cfgDariRencana(rencana);
  const s = slots[slotIdx];
  const dur = Number(s.durasi || 0);
  if (dur < 0.8) {
    throw new Error("Adegan terlalu pendek untuk dipisah (minimal 0.8 detik).");
  }

  const rawLocal =
    typeof splitAtLocalSec === "number" && Number.isFinite(splitAtLocalSec)
      ? splitAtLocalSec
      : dur * 0.5;
  const splitLocal = Math.max(0.4, Math.min(dur - 0.4, rawLocal));
  const durA = Number(splitLocal.toFixed(6));
  const durB = Number((dur - durA).toFixed(6));

  const ratio = durA / dur;
  const globalSplit = Number(s.mulai || 0) + durA;

  let kataA = Array.isArray(s.kata) ? [...s.kata] : [];
  let kataB: typeof kataA = [];
  let teksA = String(s.teks_asli || "").trim();
  let teksB = "";

  if (kataA.length >= 2) {
    const splitWordIdx = kataA.findIndex(
      (kw) => (Number(kw.mulai) + Number(kw.akhir)) * 0.5 >= globalSplit
    );
    const cutIdx =
      splitWordIdx <= 0 ? Math.max(1, Math.round(kataA.length * ratio)) : splitWordIdx;
    const clampedCut = Math.max(1, Math.min(kataA.length - 1, cutIdx));
    kataB = kataA.slice(clampedCut).map((k) => ({ ...k }));
    kataA = kataA.slice(0, clampedCut).map((k) => ({ ...k }));
    teksA = kataA.map((k) => k.kata).join(" ").trim();
    teksB = kataB.map((k) => k.kata).join(" ").trim();
  } else if (teksA) {
    const words = teksA.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      const cutIdx = Math.max(1, Math.min(words.length - 1, Math.round(words.length * ratio)));
      teksA = words.slice(0, cutIdx).join(" ");
      teksB = words.slice(cutIdx).join(" ");
    } else {
      teksB = teksA;
    }
    kataA = [];
    kataB = [];
  }

  const sumber = (rencana.video_sumber || []).find((v) => Number(v.id) === Number(s.video_id));
  const durVid = sumber ? Number(sumber.durasi) : 999.0;
  const slowmo = Math.max(1.0, Number(s.faktor_slowmo) || 1.0);
  const srcMulaiA = Number(s.sumber_mulai || 0);
  const srcDurA = Number(Math.min(durA / slowmo, Math.max(0.3, durVid - srcMulaiA)).toFixed(6));
  const rawSrcMulaiB = srcMulaiA + durA / slowmo;
  const srcMulaiB = Number(
    Math.max(0, Math.min(rawSrcMulaiB, Math.max(0, durVid - 0.35))).toFixed(6)
  );
  const srcDurB = Number(Math.min(durB / slowmo, Math.max(0.3, durVid - srcMulaiB)).toFixed(6));

  const slotA: SlotRencana = {
    ...s,
    durasi: durA,
    akhir: Number((Number(s.mulai || 0) + durA).toFixed(6)),
    teks_asli: teksA || null,
    kata: kataA,
    sumber_durasi: Math.max(0.3, srcDurA),
    frame_tengah: Math.round((srcMulaiA + Math.max(0.3, srcDurA) * 0.5) / Math.max(0.1, cfgAktif.step_sampel)),
  };

  const slotB: SlotRencana = {
    ...s,
    indeks: slotIdx + 1,
    mulai: Number((Number(s.mulai || 0) + durA).toFixed(6)),
    akhir: Number((Number(s.mulai || 0) + dur).toFixed(6)),
    durasi: durB,
    teks_asli: teksB || teksA || null,
    kata: kataB,
    sumber_mulai: srcMulaiB,
    sumber_durasi: Math.max(0.3, srcDurB),
    frame_tengah: Math.round((srcMulaiB + Math.max(0.3, srcDurB) * 0.5) / Math.max(0.1, cfgAktif.step_sampel)),
    terkunci: false,
    alasan: `Hasil pisah adegan #${slotIdx + 1}`,
    kandidat_alternatif: Array.isArray(s.kandidat_alternatif) ? [...s.kandidat_alternatif] : [],
    label_bukti: Array.isArray(s.label_bukti) ? [...s.label_bukti] : [],
  };

  const holdGroupId = (s as any).visual_hold_group_id || `hold_pisah_${slotIdx}_${Date.now()}`;
  Object.assign(slotA, { visual_hold_group_id: holdGroupId });
  Object.assign(slotB, { visual_hold_group_id: holdGroupId, hold_with_prev: true });
  slots.splice(slotIdx, 1, slotA, slotB);
  rehitungTimelineSlot(rencana, cfgAktif);
  tegakkanAntiUlangManualServer(rencana, [slotIdx, slotIdx + 1]);
  rehitungTimelineSlot(rencana, cfgAktif);
  return rencana;
}

export function pulihkanSnapshotRencana(
  rencana: Rencana,
  snapshot: {
    slot: SlotRencana[];
    produk?: Partial<Rencana["produk"]>;
    pengaturan?: Record<string, any>;
    overlay?: Record<string, any>;
  }
): Rencana {
  if (!Array.isArray(snapshot.slot) || snapshot.slot.length === 0) {
    throw new Error("Snapshot timeline tidak boleh kosong.");
  }
  rencana.slot = snapshot.slot.map((s) => ({ ...s }));
  if (snapshot.produk) {
    rencana.produk = {
      ...(rencana.produk || ({} as any)),
      ...snapshot.produk,
    };
  }
  if (snapshot.pengaturan) {
    rencana.pengaturan = {
      ...(rencana.pengaturan || {}),
      ...snapshot.pengaturan,
    };
  }
  if (snapshot.overlay) {
    rencana.overlay = {
      ...(rencana.overlay || ({} as any)),
      ...snapshot.overlay,
    };
  }
  const cfgAktif = cfgDariRencana(rencana);
  rehitungTimelineSlot(rencana, cfgAktif);
  tegakkanAntiUlangManualServer(rencana, []);
  rehitungTimelineSlot(rencana, cfgAktif);
  return rencana;
}

export function perbaruiOverlayRencana(
  rencana: Rencana,
  params: {
    hookText?: string | null;
    ctaText?: string | null;
    ctaAlasan?: string | null;
    ctaAlasanAktif?: boolean | null;
    strategiCta?: string | null;
    ctaGayaVisual?: string | null;
    ctaJenis?: string | null;
    ctaPosisi?: string | null;
    ctaWarnaTema?: string | null;
    ctaIkon?: string | null;
    ctaAnimasi?: string | null;
    ctaSfxPreset?: string | null;
    platformTarget?: string | null;
    hookAktif?: boolean | null;
    ctaAktif?: boolean | null;
    subtitleAktif?: boolean | null;
    subtitleUkuranFont?: number | null;
    subtitlePosisi?: string | null;
    fontGaya?: string | null;
    watermarkText?: string | null;
    watermarkPosisi?: string | null;
    bgmAktif?: boolean | null;
    bgmVolume?: number | null;
    bgmFile?: string | null;
    sfxAktif?: boolean | null;
    progressBarAktif?: boolean | null;
    proofCalloutAktif?: boolean | null;
    hookWarnaTekanan?: string | null;
    hookAnimasiMode?: string | null;
    hookGayaTeks?: string | null;
    hookPosisi?: string | null;
    hookPosX?: number | null;
    hookPosY?: number | null;
    hookScale?: number | null;
    ctaPosX?: number | null;
    ctaPosY?: number | null;
    ctaScale?: number | null;
    subtitlePosX?: number | null;
    subtitlePosY?: number | null;
    strategiHook?: string | null;
    modeBingkai?: string | null;
    gayaEdit?: string | null;
    profilWarna?: string | null;
    transisiGaya?: string | null;
    motionPreset?: string | null;
    efekVignette?: boolean | null;
    voMastering?: boolean | null;
    promoBadgeText?: string | null;
    variasiAntiDuplikat?: boolean | null;
    seamlessLoop?: boolean | null;
    subtitleHighlightBukti?: boolean | null;
    efekLayoutBukti?: string | null;
    efekSpotlightBukti?: boolean | null;
    autoTrimEdgeBlur?: boolean | null;
  }
): Rencana {
  const cfgAktif = cfgDariRencana(rencana);
  rencana.produk = rencana.produk || ({} as any);
  rencana.overlay = rencana.overlay || ({} as any);
  rencana.pengaturan = rencana.pengaturan || {};

  if (
    params.gayaEdit === "custom" ||
    params.gayaEdit === "flash_promo" ||
    params.gayaEdit === "review_jujur" ||
    params.gayaEdit === "problem_solusi" ||
    params.gayaEdit === "ugc_natural" ||
    params.gayaEdit === "estetik_premium"
  ) {
    const presetVal = params.gayaEdit as EditStylePreset;
    if (presetVal !== "custom") {
      terapkanPresetGayaEdit(cfgAktif, presetVal);
      rencana.pengaturan.ritme_editing = cfgAktif.ritme_editing;
      rencana.pengaturan.pacing_speed_lift = cfgAktif.pacing_speed_lift;
      rencana.pengaturan.zoom_halus = cfgAktif.zoom_halus;
      rencana.pengaturan.zoom_hook = cfgAktif.zoom_hook;
      rencana.pengaturan.hook_gaya_teks = cfgAktif.hook_gaya_teks;
      rencana.pengaturan.hook_animasi_mode = cfgAktif.hook_animasi_mode;
      rencana.pengaturan.hook_warna_tekanan = cfgAktif.hook_warna_tekanan;
      rencana.pengaturan.subtitle_ukuran_font = cfgAktif.subtitle_ukuran_font;
      rencana.pengaturan.font_gaya = cfgAktif.font_gaya;
      rencana.pengaturan.cta_gaya_visual = cfgAktif.cta_gaya_visual;
      rencana.pengaturan.cta_warna_tema = cfgAktif.cta_warna_tema;
      rencana.pengaturan.cta_animasi = cfgAktif.cta_animasi;
      rencana.pengaturan.cta_sfx_preset = cfgAktif.cta_sfx_preset;
      rencana.pengaturan.profil_warna = cfgAktif.profil_warna;
      rencana.pengaturan.transisi_gaya = cfgAktif.transisi_gaya;
      rencana.pengaturan.efek_vignette = cfgAktif.efek_vignette;
      rencana.pengaturan.bgm_aktif = cfgAktif.bgm_aktif;
      rencana.pengaturan.bgm_volume = cfgAktif.bgm_volume;
      rencana.pengaturan.vo_mastering = cfgAktif.vo_mastering;
      rencana.overlay!.hook_gaya_teks = cfgAktif.hook_gaya_teks;
      rencana.overlay!.hook_animasi_mode = cfgAktif.hook_animasi_mode;
      rencana.overlay!.hook_warna_tekanan = cfgAktif.hook_warna_tekanan;
      rencana.overlay!.subtitle_ukuran_font = cfgAktif.subtitle_ukuran_font;
      rencana.overlay!.font_gaya = cfgAktif.font_gaya;
      rencana.overlay!.cta_gaya_visual = cfgAktif.cta_gaya_visual;
      rencana.overlay!.cta_warna_tema = cfgAktif.cta_warna_tema;
      rencana.overlay!.cta_animasi = cfgAktif.cta_animasi;
      rencana.overlay!.cta_sfx_preset = cfgAktif.cta_sfx_preset;
      rencana.overlay!.profil_warna = cfgAktif.profil_warna;
      rencana.overlay!.transisi_gaya = cfgAktif.transisi_gaya;
      rencana.overlay!.efek_vignette = cfgAktif.efek_vignette;
      rencana.overlay!.vo_mastering = cfgAktif.vo_mastering;
    } else {
      cfgAktif.gaya_edit = "custom";
    }
    rencana.pengaturan.gaya_edit = presetVal;
    rencana.overlay!.gaya_edit = presetVal;
  }

  if (params.hookText !== undefined && params.hookText !== null) {
    const bersihH = params.hookText.trim();
    rencana.produk.hook_text = bersihH || null;
  }
  if (params.ctaText !== undefined && params.ctaText !== null) {
    const bersihC = params.ctaText.trim();
    rencana.produk.cta_text = bersihC || null;
  }
  if (params.ctaAlasan !== undefined && params.ctaAlasan !== null) {
    const bersihA = params.ctaAlasan.trim();
    rencana.produk.cta_alasan = bersihA || null;
    rencana.pengaturan.cta_alasan_default = bersihA;
    cfgAktif.cta_alasan_default = bersihA;
  }
  if (params.ctaAlasanAktif !== undefined && params.ctaAlasanAktif !== null) {
    rencana.overlay!.cta_alasan_aktif = Boolean(params.ctaAlasanAktif);
    rencana.pengaturan.cta_alasan_aktif = Boolean(params.ctaAlasanAktif);
    cfgAktif.cta_alasan_aktif = Boolean(params.ctaAlasanAktif);
  }
  if (
    params.platformTarget === "universal" ||
    params.platformTarget === "tiktok" ||
    params.platformTarget === "shopee" ||
    params.platformTarget === "reels" ||
    params.platformTarget === "shorts"
  ) {
    rencana.pengaturan.platform_target = params.platformTarget as PlatformTarget;
    cfgAktif.platform_target = params.platformTarget as PlatformTarget;
  }
  if (
    params.strategiCta === "auto" ||
    params.strategiCta === "urgensi_promo" ||
    params.strategiCta === "manfaat_langsung" ||
    params.strategiCta === "jaminan_kualitas" ||
    params.strategiCta === "sosial_follow"
  ) {
    rencana.overlay!.strategi_cta = params.strategiCta as StrategiCta;
    rencana.pengaturan.strategi_cta = params.strategiCta;
    (rencana.produk as any).strategi_cta = params.strategiCta;
    cfgAktif.strategi_cta = params.strategiCta as StrategiCta;
  }
  if (
    params.ctaGayaVisual === "floating_pill" ||
    params.ctaGayaVisual === "dual_card" ||
    params.ctaGayaVisual === "center_spotlight" ||
    params.ctaGayaVisual === "glass_banner" ||
    params.ctaGayaVisual === "promo_ribbon" ||
    params.ctaGayaVisual === "cursor_tap" ||
    params.ctaGayaVisual === "pill_minimal"
  ) {
    rencana.overlay!.cta_gaya_visual = params.ctaGayaVisual as CtaGayaVisual;
    rencana.pengaturan.cta_gaya_visual = params.ctaGayaVisual;
    cfgAktif.cta_gaya_visual = params.ctaGayaVisual as CtaGayaVisual;
  }
  if (
    params.ctaPosisi === "auto" ||
    params.ctaPosisi === "atas" ||
    params.ctaPosisi === "tengah" ||
    params.ctaPosisi === "bawah"
  ) {
    rencana.overlay!.cta_posisi = params.ctaPosisi as CtaPosisi;
    rencana.pengaturan.cta_posisi = params.ctaPosisi;
    cfgAktif.cta_posisi = params.ctaPosisi as CtaPosisi;
  }
  if (
    params.ctaWarnaTema === "neutral_contrast" ||
    params.ctaWarnaTema === "dark_glass" ||
    params.ctaWarnaTema === "emerald_trust" ||
    params.ctaWarnaTema === "coral_amber" ||
    params.ctaWarnaTema === "gold_accent"
  ) {
    rencana.overlay!.cta_warna_tema = params.ctaWarnaTema as CtaWarnaTema;
    rencana.pengaturan.cta_warna_tema = params.ctaWarnaTema;
    cfgAktif.cta_warna_tema = params.ctaWarnaTema as CtaWarnaTema;
  }
  if (
    params.ctaIkon === "auto" ||
    params.ctaIkon === "bag" ||
    params.ctaIkon === "link" ||
    params.ctaIkon === "tag" ||
    params.ctaIkon === "tap" ||
    params.ctaIkon === "follow" ||
    params.ctaIkon === "comment" ||
    params.ctaIkon === "cart" ||
    params.ctaIkon === "none"
  ) {
    rencana.overlay!.cta_ikon = params.ctaIkon as CtaIkon;
    rencana.pengaturan.cta_ikon = params.ctaIkon;
    cfgAktif.cta_ikon = params.ctaIkon as CtaIkon;
  }
  if (
    params.ctaAnimasi === "shimmer_pop" ||
    params.ctaAnimasi === "tap_pulse" ||
    params.ctaAnimasi === "slide_arrow" ||
    params.ctaAnimasi === "halo_pulse" ||
    params.ctaAnimasi === "statis"
  ) {
    rencana.overlay!.cta_animasi = params.ctaAnimasi as CtaAnimasi;
    rencana.pengaturan.cta_animasi = params.ctaAnimasi;
    cfgAktif.cta_animasi = params.ctaAnimasi as CtaAnimasi;
  }
  if (
    params.ctaSfxPreset === "whoosh_click" ||
    params.ctaSfxPreset === "ting_pop" ||
    params.ctaSfxPreset === "promo_sparkle" ||
    params.ctaSfxPreset === "silent"
  ) {
    rencana.overlay!.cta_sfx_preset = params.ctaSfxPreset as CtaSfxPreset;
    rencana.pengaturan.cta_sfx_preset = params.ctaSfxPreset;
    cfgAktif.cta_sfx_preset = params.ctaSfxPreset as CtaSfxPreset;
  }
  if (params.hookAktif !== undefined && params.hookAktif !== null) {
    rencana.overlay!.hook_aktif = Boolean(params.hookAktif);
    rencana.pengaturan.hook_text_aktif = Boolean(params.hookAktif);
  }
  if (params.ctaAktif !== undefined && params.ctaAktif !== null) {
    rencana.overlay!.cta_aktif = Boolean(params.ctaAktif);
    rencana.pengaturan.cta_aktif = Boolean(params.ctaAktif);
  }
  if (params.subtitleAktif !== undefined && params.subtitleAktif !== null) {
    rencana.overlay!.subtitle_aktif = Boolean(params.subtitleAktif);
    rencana.pengaturan.subtitle_aktif = Boolean(params.subtitleAktif);
  }
  if (params.subtitleUkuranFont !== undefined && params.subtitleUkuranFont !== null) {
    const sz = Math.max(36, Math.min(80, Math.round(Number(params.subtitleUkuranFont))));
    if (Number.isFinite(sz)) {
      rencana.overlay!.subtitle_ukuran_font = sz;
      rencana.pengaturan.subtitle_ukuran_font = sz;
      cfgAktif.subtitle_ukuran_font = sz;
    }
  }
  if (
    params.subtitlePosisi === "bawah" ||
    params.subtitlePosisi === "standar" ||
    params.subtitlePosisi === "agak_atas" ||
    params.subtitlePosisi === "tengah" ||
    params.subtitlePosisi === "atas"
  ) {
    rencana.overlay!.subtitle_posisi = params.subtitlePosisi;
    rencana.pengaturan.subtitle_posisi = params.subtitlePosisi;
    cfgAktif.subtitle_posisi = params.subtitlePosisi;
  }
  if (
    params.fontGaya === "tebal_modern" ||
    params.fontGaya === "rounded" ||
    params.fontGaya === "minimalis"
  ) {
    rencana.overlay!.font_gaya = params.fontGaya;
    rencana.pengaturan.font_gaya = params.fontGaya;
    cfgAktif.font_gaya = params.fontGaya;
  }
  if (params.watermarkText !== undefined && params.watermarkText !== null) {
    const cleanWm = String(params.watermarkText)
      .replace(/[\r\n\t\0<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 32);
    rencana.overlay!.watermark_text = cleanWm;
    rencana.pengaturan.watermark_text = cleanWm;
    cfgAktif.watermark_text = cleanWm;
  }
  if (
    params.watermarkPosisi === "kiri_atas" ||
    params.watermarkPosisi === "kanan_atas" ||
    params.watermarkPosisi === "bawah_kanan"
  ) {
    rencana.overlay!.watermark_posisi = params.watermarkPosisi;
    rencana.pengaturan.watermark_posisi = params.watermarkPosisi;
    cfgAktif.watermark_posisi = params.watermarkPosisi;
  }
  if (params.bgmAktif !== undefined && params.bgmAktif !== null) {
    rencana.pengaturan.bgm_aktif = Boolean(params.bgmAktif);
    cfgAktif.bgm_aktif = Boolean(params.bgmAktif);
  }
  if (params.bgmVolume !== undefined && params.bgmVolume !== null) {
    const bv = Number(params.bgmVolume);
    if (Number.isFinite(bv)) {
      const clamped = Math.max(0.05, Math.min(0.6, bv));
      rencana.pengaturan.bgm_volume = clamped;
      cfgAktif.bgm_volume = clamped;
    }
  }
  if (params.bgmFile !== undefined) {
    const cleaned = params.bgmFile ? path.basename(String(params.bgmFile).trim()) : "";
    rencana.overlay!.bgm_file = cleaned || null;
  }
  if (params.sfxAktif !== undefined && params.sfxAktif !== null) {
    rencana.pengaturan.sfx_aktif = Boolean(params.sfxAktif);
    cfgAktif.sfx_aktif = Boolean(params.sfxAktif);
  }
  if (params.progressBarAktif !== undefined && params.progressBarAktif !== null) {
    rencana.overlay!.progress_bar_aktif = Boolean(params.progressBarAktif);
    rencana.pengaturan.retention_progress_bar = Boolean(params.progressBarAktif);
    cfgAktif.retention_progress_bar = Boolean(params.progressBarAktif);
  }
  if (params.proofCalloutAktif !== undefined && params.proofCalloutAktif !== null) {
    rencana.overlay!.proof_callout_aktif = Boolean(params.proofCalloutAktif);
    rencana.pengaturan.retention_proof_callout = Boolean(params.proofCalloutAktif);
    cfgAktif.retention_proof_callout = Boolean(params.proofCalloutAktif);
  }
  if (params.hookWarnaTekanan === "kuning" || params.hookWarnaTekanan === "merah") {
    rencana.overlay!.hook_warna_tekanan = params.hookWarnaTekanan;
    rencana.pengaturan.hook_warna_tekanan = params.hookWarnaTekanan;
  }
  if (
    params.hookAnimasiMode === "instant_pop" ||
    params.hookAnimasiMode === "ketik_cepat" ||
    params.hookAnimasiMode === "statis"
  ) {
    rencana.overlay!.hook_animasi_mode = params.hookAnimasiMode;
    rencana.pengaturan.hook_animasi_mode = params.hookAnimasiMode;
    cfgAktif.hook_animasi_mode = params.hookAnimasiMode;
  }
  if (params.hookGayaTeks === "box_kontras" || params.hookGayaTeks === "outline") {
    rencana.overlay!.hook_gaya_teks = params.hookGayaTeks;
    rencana.pengaturan.hook_gaya_teks = params.hookGayaTeks;
    cfgAktif.hook_gaya_teks = params.hookGayaTeks;
  }
  if (
    params.hookPosisi === "atas" ||
    params.hookPosisi === "tengah" ||
    params.hookPosisi === "bawah"
  ) {
    rencana.overlay!.hook_posisi = params.hookPosisi as HookPosisi;
    rencana.pengaturan.hook_posisi = params.hookPosisi;
    cfgAktif.hook_posisi = params.hookPosisi as HookPosisi;
  }
  if (params.hookPosX !== undefined) {
    if (params.hookPosX === null || !Number.isFinite(Number(params.hookPosX))) {
      delete rencana.overlay!.hook_pos_x;
      delete rencana.pengaturan.hook_pos_x;
    } else {
      const val = Math.max(0.12, Math.min(0.88, Number(Number(params.hookPosX).toFixed(4))));
      rencana.overlay!.hook_pos_x = val;
      rencana.pengaturan.hook_pos_x = val;
    }
  }
  if (params.hookPosY !== undefined) {
    if (params.hookPosY === null || !Number.isFinite(Number(params.hookPosY))) {
      delete rencana.overlay!.hook_pos_y;
      delete rencana.pengaturan.hook_pos_y;
    } else {
      const val = Math.max(0.08, Math.min(0.88, Number(Number(params.hookPosY).toFixed(4))));
      rencana.overlay!.hook_pos_y = val;
      rencana.pengaturan.hook_pos_y = val;
    }
  }
  if (params.hookScale !== undefined) {
    if (params.hookScale === null || !Number.isFinite(Number(params.hookScale))) {
      delete rencana.overlay!.hook_scale;
      delete rencana.pengaturan.hook_scale;
    } else {
      const val = Math.max(0.55, Math.min(2.0, Number(Number(params.hookScale).toFixed(3))));
      rencana.overlay!.hook_scale = val;
      rencana.pengaturan.hook_scale = val;
    }
  }
  if (params.ctaPosX !== undefined) {
    if (params.ctaPosX === null || !Number.isFinite(Number(params.ctaPosX))) {
      delete rencana.overlay!.cta_pos_x;
      delete rencana.pengaturan.cta_pos_x;
    } else {
      const val = Math.max(0.12, Math.min(0.88, Number(Number(params.ctaPosX).toFixed(4))));
      rencana.overlay!.cta_pos_x = val;
      rencana.pengaturan.cta_pos_x = val;
    }
  }
  if (params.ctaPosY !== undefined) {
    if (params.ctaPosY === null || !Number.isFinite(Number(params.ctaPosY))) {
      delete rencana.overlay!.cta_pos_y;
      delete rencana.pengaturan.cta_pos_y;
    } else {
      const val = Math.max(0.1, Math.min(0.88, Number(Number(params.ctaPosY).toFixed(4))));
      rencana.overlay!.cta_pos_y = val;
      rencana.pengaturan.cta_pos_y = val;
    }
  }
  if (params.ctaScale !== undefined) {
    if (params.ctaScale === null || !Number.isFinite(Number(params.ctaScale))) {
      delete rencana.overlay!.cta_scale;
      delete rencana.pengaturan.cta_scale;
    } else {
      const val = Math.max(0.55, Math.min(1.9, Number(Number(params.ctaScale).toFixed(3))));
      rencana.overlay!.cta_scale = val;
      rencana.pengaturan.cta_scale = val;
    }
  }
  if (params.subtitlePosX !== undefined) {
    if (params.subtitlePosX === null || !Number.isFinite(Number(params.subtitlePosX))) {
      delete rencana.overlay!.subtitle_pos_x;
      delete rencana.pengaturan.subtitle_pos_x;
    } else {
      const val = Math.max(0.12, Math.min(0.88, Number(Number(params.subtitlePosX).toFixed(4))));
      rencana.overlay!.subtitle_pos_x = val;
      rencana.pengaturan.subtitle_pos_x = val;
    }
  }
  if (params.subtitlePosY !== undefined) {
    if (params.subtitlePosY === null || !Number.isFinite(Number(params.subtitlePosY))) {
      delete rencana.overlay!.subtitle_pos_y;
      delete rencana.pengaturan.subtitle_pos_y;
    } else {
      const val = Math.max(0.1, Math.min(0.9, Number(Number(params.subtitlePosY).toFixed(4))));
      rencana.overlay!.subtitle_pos_y = val;
      rencana.pengaturan.subtitle_pos_y = val;
    }
  }
  if (
    params.strategiHook === "auto" ||
    params.strategiHook === "pain_callout" ||
    params.strategiHook === "larangan" ||
    params.strategiHook === "bukti_ekstrem" ||
    params.strategiHook === "curiosity_gap" ||
    params.strategiHook === "before_after" ||
    params.strategiHook === "value_anchor"
  ) {
    rencana.overlay!.strategi_hook = params.strategiHook;
    rencana.pengaturan.strategi_hook = params.strategiHook;
    (rencana.produk as any).strategi_hook = params.strategiHook;
    cfgAktif.strategi_hook = params.strategiHook;
  }
  if (
    params.ctaJenis === "produk" ||
    params.ctaJenis === "promo" ||
    params.ctaJenis === "follow" ||
    params.ctaJenis === "komentar" ||
    params.ctaJenis === "keranjang"
  ) {
    rencana.overlay!.cta_jenis = params.ctaJenis as CtaJenis;
    rencana.pengaturan.cta_jenis = params.ctaJenis;
    cfgAktif.cta_jenis = params.ctaJenis as CtaJenis;
    rencana.overlay!.cta_sumber = "manual";
    rencana.overlay!.cta_posisi_kiri = params.ctaJenis === "keranjang";
  }
  if (params.modeBingkai === "crop" || params.modeBingkai === "blur") {
    rencana.pengaturan.mode_bingkai = params.modeBingkai;
    cfgAktif.mode_bingkai = params.modeBingkai;
  }
  if (
    params.profilWarna === "natural_crisp" ||
    params.profilWarna === "clean_bright" ||
    params.profilWarna === "warm_cozy" ||
    params.profilWarna === "vivid_promo"
  ) {
    rencana.pengaturan.profil_warna = params.profilWarna;
    rencana.overlay!.profil_warna = params.profilWarna as ColorLookPreset;
    cfgAktif.profil_warna = params.profilWarna as ColorLookPreset;
  }
  if (params.transisiGaya !== undefined && params.transisiGaya !== null) {
    const cleanTrans = normalizeTransisiGaya(params.transisiGaya);
    rencana.pengaturan.transisi_gaya = cleanTrans;
    rencana.overlay!.transisi_gaya = cleanTrans;
    cfgAktif.transisi_gaya = cleanTrans;
  }
  if (params.motionPreset !== undefined && params.motionPreset !== null) {
    const cleanMotion = normalizeMotionPreset(params.motionPreset);
    rencana.pengaturan.motion_preset = cleanMotion;
    rencana.overlay!.motion_preset = cleanMotion;
    cfgAktif.motion_preset = cleanMotion;
    if (Array.isArray(rencana.slot) && rencana.slot.length > 0) {
      const updatedMotion = assignCameraMotionToSlots(
        rencana.slot,
        cleanMotion,
        String(cfgAktif.anti_duplikat_seed || rencana.proyek || "kataklip")
      );
      rencana.slot = rencana.slot.map((sl, idx) =>
        sl.terkunci ? sl : updatedMotion[idx] || sl
      );
    }
  }
  if (params.efekVignette !== undefined && params.efekVignette !== null) {
    rencana.pengaturan.efek_vignette = Boolean(params.efekVignette);
    rencana.overlay!.efek_vignette = Boolean(params.efekVignette);
    cfgAktif.efek_vignette = Boolean(params.efekVignette);
  }
  if (params.voMastering !== undefined && params.voMastering !== null) {
    rencana.pengaturan.vo_mastering = Boolean(params.voMastering);
    rencana.overlay!.vo_mastering = Boolean(params.voMastering);
    cfgAktif.vo_mastering = Boolean(params.voMastering);
  }
  if (params.promoBadgeText !== undefined && params.promoBadgeText !== null) {
    const cleanBadge = String(params.promoBadgeText)
      .replace(/[\r\n\t\0<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 28);
    rencana.pengaturan.promo_badge_text = cleanBadge;
    rencana.overlay!.promo_badge_text = cleanBadge;
    cfgAktif.promo_badge_text = cleanBadge;
  }
  if (params.variasiAntiDuplikat !== undefined && params.variasiAntiDuplikat !== null) {
    rencana.pengaturan.variasi_anti_duplikat = Boolean(params.variasiAntiDuplikat);
    rencana.overlay!.variasi_anti_duplikat = Boolean(params.variasiAntiDuplikat);
    cfgAktif.variasi_anti_duplikat = Boolean(params.variasiAntiDuplikat);
  }
  if (params.seamlessLoop !== undefined && params.seamlessLoop !== null) {
    rencana.pengaturan.seamless_loop = Boolean(params.seamlessLoop);
    rencana.overlay!.seamless_loop = Boolean(params.seamlessLoop);
    cfgAktif.seamless_loop = Boolean(params.seamlessLoop);
  }
  if (params.subtitleHighlightBukti !== undefined && params.subtitleHighlightBukti !== null) {
    rencana.pengaturan.subtitle_highlight_bukti = Boolean(params.subtitleHighlightBukti);
    rencana.overlay!.subtitle_highlight_bukti = Boolean(params.subtitleHighlightBukti);
    cfgAktif.subtitle_highlight_bukti = Boolean(params.subtitleHighlightBukti);
  }
  if (
    params.efekLayoutBukti === "normal" ||
    params.efekLayoutBukti === "pip_bukti" ||
    params.efekLayoutBukti === "split_before_after"
  ) {
    rencana.pengaturan.efek_layout_bukti = params.efekLayoutBukti;
    rencana.overlay!.efek_layout_bukti = params.efekLayoutBukti as EfekLayoutBukti;
    cfgAktif.efek_layout_bukti = params.efekLayoutBukti as EfekLayoutBukti;
  }
  if (params.efekSpotlightBukti !== undefined && params.efekSpotlightBukti !== null) {
    rencana.pengaturan.efek_spotlight_bukti = Boolean(params.efekSpotlightBukti);
    rencana.overlay!.efek_spotlight_bukti = Boolean(params.efekSpotlightBukti);
    cfgAktif.efek_spotlight_bukti = Boolean(params.efekSpotlightBukti);
  }
  if (params.autoTrimEdgeBlur !== undefined && params.autoTrimEdgeBlur !== null) {
    rencana.pengaturan.auto_trim_edge_blur = Boolean(params.autoTrimEdgeBlur);
    cfgAktif.auto_trim_edge_blur = Boolean(params.autoTrimEdgeBlur);
  }

  rehitungTimelineSlot(rencana, cfgAktif);
  return rencana;
}

export function daftarKandidatSlot(
  rencana: Rencana,
  slotIdx: number
): {
  slot_indeks: number;
  alternatif: KandidatAlternatif[];
  semua_kandidat: KandidatAlternatif[];
  peta_video: any[];
} {
  const slots = rencana.slot;
  if (slotIdx < 0 || slotIdx >= slots.length) {
    throw new Error(`Indeks slot tidak valid: ${slotIdx}`);
  }
  const s = slots[slotIdx];
  const durSlot = Math.max(0.5, Number(s.durasi || 1.5));
  const aktifVid = Number(s.video_id);
  const aktifMulai = Number(s.sumber_mulai || 0);
  const isCurrentActive = (vid: number, mulai: number) =>
    vid === aktifVid && Math.abs(mulai - aktifMulai) < 0.45;

  const prevSlot = slotIdx > 0 ? slots[slotIdx - 1] : null;
  const nextSlot = slotIdx + 1 < slots.length ? slots[slotIdx + 1] : null;
  const isNeighborOverlap = (vid: number, mulai: number) => {
    const check = (nbr: typeof prevSlot) =>
      nbr &&
      Number(nbr.video_id) === vid &&
      Math.max(0, Math.min(mulai + durSlot, Number(nbr.sumber_mulai || 0) + Number(nbr.sumber_durasi || 1.5)) - Math.max(mulai, Number(nbr.sumber_mulai || 0))) > 0.4;
    return Boolean(check(prevSlot) || check(nextSlot));
  };

  const alternatifRaw = (s.kandidat_alternatif || []).filter(
    (alt) => !isCurrentActive(Number(alt.video_id), Number(alt.sumber_mulai))
  );

  const semua: KandidatAlternatif[] = [];
  const terlihat = new Set<string>();
  const tambahKandidat = (item: KandidatAlternatif, asal: string) => {
    const vid = Number(item.video_id);
    const mulai = Number(item.sumber_mulai);
    if (isCurrentActive(vid, mulai)) return;
    const bucket = `${vid}:${Math.round(mulai / 0.8)}`;
    if (terlihat.has(bucket)) return;
    terlihat.add(bucket);
    semua.push({ ...item, asal });
  };

  for (const alt of alternatifRaw) {
    tambahKandidat(alt, "alternatif_slot");
  }

  const slotRoleLower = String(s.segmen_nama || s.peran_alur || "").toLowerCase();
  const preferDetailRole = /\b(hook|bukti|detail|cta|kemasan|bahan)\b/.test(slotRoleLower) || s.fase_pacing === "closing";

  const sumberList = rencana.video_sumber || [];
  for (const vInfo of sumberList) {
    const durV = Number(vInfo.durasi || 0);
    if (durV <= 0.3) continue;
    const langkah = Math.max(1.4, Math.min(2.6, durSlot));
    let tCur = 0;
    while (tCur < Math.max(0.5, durV - 0.5)) {
      const roleLabel = vInfo.role === "detail" ? "close-up detail" : vInfo.role === "demo" ? "demo pemakaian" : "umum";
      tambahKandidat(
        {
          video_id: Number(vInfo.id),
          video_file: vInfo.file,
          video_path: vInfo.path,
          sumber_mulai: Number(tCur.toFixed(4)),
          sumber_durasi: Number(Math.min(durSlot, Math.max(0.5, durV - tCur)).toFixed(4)),
          jenis_bidikan: vInfo.role === "detail" ? "close-up" : "medium",
          isi_utama: vInfo.role === "demo" ? "produk_demonstrasi" : "detail_produk",
          ...(vInfo.role ? { kategori_media: vInfo.role } : {}),
          kategori_bukti: [],
          alasan: `Potongan ${roleLabel} · ${vInfo.file} (dtk ${tCur.toFixed(1)})`,
        },
        "garis_waktu"
      );
      tCur += langkah;
    }
  }

  // Curate Top 5 contextual & non-overlapping alternatives
  const curated: KandidatAlternatif[] = [];
  const usedKeys = new Set<string>();
  const addCurated = (item: KandidatAlternatif) => {
    const key = `${item.video_id}:${Math.round(Number(item.sumber_mulai) / 0.8)}`;
    if (usedKeys.has(key)) return;
    usedKeys.add(key);
    curated.push(item);
  };

  for (const alt of alternatifRaw) {
    if (curated.length >= 5) break;
    if (!isNeighborOverlap(Number(alt.video_id), Number(alt.sumber_mulai))) {
      addCurated({ ...alt, asal: "alternatif_slot" });
    }
  }
  if (curated.length < 5) {
    for (const alt of alternatifRaw) {
      if (curated.length >= 5) break;
      addCurated({ ...alt, asal: "alternatif_slot" });
    }
  }
  if (curated.length < 5) {
    const fallbackPool = semua
      .filter((item) => !usedKeys.has(`${item.video_id}:${Math.round(Number(item.sumber_mulai) / 0.8)}`))
      .sort((a, b) => {
        const scoreItem = (x: KandidatAlternatif) => {
          let sc = 0;
          if (!isNeighborOverlap(Number(x.video_id), Number(x.sumber_mulai))) sc += 30;
          if (Number(x.video_id) !== aktifVid) sc += 15;
          if (preferDetailRole && x.kategori_media === "detail") sc += 20;
          if (!preferDetailRole && (x.kategori_media === "demo" || x.kategori_media === "hybrid")) sc += 20;
          return sc;
        };
        return scoreItem(b) - scoreItem(a);
      });
    const seenFallbackVids = new Set(curated.map((c) => Number(c.video_id)));
    for (const fb of fallbackPool) {
      if (curated.length >= 5) break;
      if (!seenFallbackVids.has(Number(fb.video_id))) {
        seenFallbackVids.add(Number(fb.video_id));
        addCurated(fb);
      }
    }
    for (const fb of fallbackPool) {
      if (curated.length >= 5) break;
      addCurated(fb);
    }
  }

  return {
    slot_indeks: slotIdx,
    alternatif: curated,
    semua_kandidat: semua,
    peta_video: sumberList,
  };
}

function seedByte(seed: string, slotIdx: number, byteIdx = 0): number {
  const h = crypto.createHash("sha256").update(`${seed}:${slotIdx}`).digest();
  return h[byteIdx % h.length];
}

// ---------------------------------------------------------------------------
// Render satu kali encode (Gelombang 2):
// Overlay (hook/CTA/subtitle ASS/progress bar/watermark) dibakar saat render
// potongan dengan pengaturan encoder final, lalu rakitan akhir hanya concat
// stream-copy + audio. Jalur lama (potongan intermediate + encode ulang
// seluruh durasi untuk overlay) tetap tersedia sebagai fallback otomatis.
// ---------------------------------------------------------------------------

export type JalurRender =
  | "satu_encode"
  | "lama_overlay_final"
  | "lama_cta_ekor"
  | "copy_tanpa_overlay"
  | "cache_final";

export function pilihJalurRender(params: {
  adaOverlayFinal: boolean;
  jumlahSlot: number;
  paksaLama?: boolean;
  /** Kill-switch eksplisit (env/config); true = jangan pakai jalur baru. */
  nonaktifkanSatuEncode?: boolean;
}): { jalur: JalurRender; alasan: string } {
  if (!params.adaOverlayFinal) {
    return { jalur: "copy_tanpa_overlay", alasan: "tidak ada overlay final" };
  }
  if (params.paksaLama) {
    return { jalur: "lama_overlay_final", alasan: "dipaksa jalur lama (fallback)" };
  }
  if (params.nonaktifkanSatuEncode) {
    return { jalur: "lama_overlay_final", alasan: "satu-encode dinonaktifkan via env/config" };
  }
  if (!Number.isFinite(params.jumlahSlot) || params.jumlahSlot < 1) {
    return { jalur: "lama_overlay_final", alasan: "tidak ada slot" };
  }
  return { jalur: "satu_encode", alasan: "overlay dibakar per potongan, rakit concat copy" };
}

function parseWaktuAss(waktu: string): number | null {
  const m = String(waktu || "").trim().match(/^(\d+):(\d{2}):(\d{2})\.(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
}

function formatWaktuAssPotongan(detik: number): string {
  const d = Math.max(0, detik);
  let cs = Math.round(d * 100);
  const jam = Math.floor(cs / 360000);
  cs %= 360000;
  const menit = Math.floor(cs / 6000);
  cs %= 6000;
  const dtk = Math.floor(cs / 100);
  cs %= 100;
  return `${jam}:${String(menit).padStart(2, "0")}:${String(dtk).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

/**
 * Sesuaikan tag animasi \t(a,b,...) pada teks ASS bila event terpotong di
 * awal potongan: animasi yang sudah selesai diganti keadaan akhirnya,
 * animasi yang sedang berjalan digeser waktunya (dan skala awal
 * diinterpolasi) agar tidak mengulang dari awal di potongan berikutnya.
 */
function sesuaikanAnimasiAssTerpotong(teks: string, elapsedMs: number): string {
  if (!(elapsedMs > 0)) return teks;
  const hapusTagSejenis = (isi: string, tagAkhir: string): string => {
    let out = isi;
    for (const nama of [...tagAkhir.matchAll(/\\([a-zA-Z]+)/g)].map((x) => x[1])) {
      out = out.replace(
        new RegExp(`\\\\${nama}(?:&H[0-9A-Fa-f]+&|[-0-9.]+)?(?=\\\\|$)`, "g"),
        ""
      );
    }
    return out;
  };
  return teks.replace(/\{([^}]*)\}/g, (_blokUtuh, isi: string) => {
    const transformRe = /\\t\((\d+),(\d+),([^)]*)\)/g;
    let hasil = "";
    let cursor = 0;
    let m: RegExpExecArray | null;
    let adaTransform = false;
    while ((m = transformRe.exec(isi)) !== null) {
      adaTransform = true;
      hasil += isi.slice(cursor, m.index);
      cursor = m.index + m[0].length;
      const a = Number(m[1]);
      const b = Number(m[2]);
      const tagAkhir = m[3];
      if (elapsedMs >= b) {
        // Animasi selesai sebelum potongan mulai: pakai keadaan akhir,
        // buang tag awal sejenis agar tidak membeku di nilai awal.
        hasil = hapusTagSejenis(hasil, tagAkhir) + tagAkhir;
      } else if (elapsedMs > a) {
        // Sedang berjalan: geser jendela, interpolasi skala awal.
        const progres = (elapsedMs - a) / Math.max(1, b - a);
        for (const nama of ["fscx", "fscy"]) {
          const akhirMatch = tagAkhir.match(new RegExp(`\\\\${nama}([-0-9.]+)`));
          if (!akhirMatch) continue;
          const nilaiAkhir = Number(akhirMatch[1]);
          hasil = hasil.replace(
            new RegExp(`\\\\${nama}([-0-9.]+)(?=\\\\|$)`),
            (_cocok: string, nilaiAwal: string) =>
              `\\${nama}${Math.round(Number(nilaiAwal) + (nilaiAkhir - Number(nilaiAwal)) * progres)}`
          );
        }
        hasil += `\\t(0,${Math.max(1, Math.round(b - elapsedMs))},${tagAkhir})`;
      } else {
        hasil +=
          `\\t(${Math.max(0, Math.round(a - elapsedMs))},` +
          `${Math.max(1, Math.round(b - elapsedMs))},${tagAkhir})`;
      }
    }
    if (!adaTransform) return `{${isi}}`;
    hasil += isi.slice(cursor);
    return `{${hasil}}`;
  });
}

/**
 * Pecah file ASS global menjadi ASS satu potongan: hanya event yang
 * tumpang tindih jendela [mulai, akhir), waktunya digeser relatif ke awal
 * potongan dan dipotong (clip) di batas potongan. Mengembalikan null bila
 * tidak ada event pada potongan ini.
 */
export function pecahAssUntukPotongan(
  assText: string,
  mulai: number,
  akhir: number
): string | null {
  if (!assText || !(akhir > mulai)) return null;
  const baris = assText.split(/\r?\n/);
  const header: string[] = [];
  const events: string[] = [];
  let diEvents = false;
  for (const line of baris) {
    if (/^\[Events\]/i.test(line.trim())) {
      diEvents = true;
      header.push(line);
      continue;
    }
    if (!diEvents) {
      header.push(line);
      continue;
    }
    if (/^Format:/i.test(line.trim())) {
      header.push(line);
      continue;
    }
    const dialogue = line.match(/^Dialogue:\s?(.*)$/);
    if (!dialogue) continue;
    // 10 field; field Text boleh mengandung koma.
    const fields: string[] = [];
    let sisa = dialogue[1];
    for (let i = 0; i < 9; i++) {
      const koma = sisa.indexOf(",");
      if (koma < 0) break;
      fields.push(sisa.slice(0, koma));
      sisa = sisa.slice(koma + 1);
    }
    if (fields.length < 9) continue;
    fields.push(sisa);
    const evMulai = parseWaktuAss(fields[1]);
    const evAkhir = parseWaktuAss(fields[2]);
    if (evMulai == null || evAkhir == null) continue;
    if (evAkhir <= mulai || evMulai >= akhir) continue;
    const clipMulai = Math.max(evMulai, mulai);
    const clipAkhir = Math.min(evAkhir, akhir);
    if (clipAkhir - clipMulai < 0.01) continue;
    fields[1] = formatWaktuAssPotongan(clipMulai - mulai);
    fields[2] = formatWaktuAssPotongan(clipAkhir - mulai);
    fields[9] = sesuaikanAnimasiAssTerpotong(fields[9], (clipMulai - evMulai) * 1000);
    events.push(`Dialogue: ${fields.join(",")}`);
  }
  if (!events.length) return null;
  return header.join("\n") + "\n" + events.join("\n") + "\n";
}

function jendelaTumpangTindih(
  mulai: number,
  akhir: number,
  winMulai: number,
  winAkhir: number
): boolean {
  return akhir > winMulai && mulai < winAkhir;
}

/**
 * Geser OverlayInfo global menjadi relatif terhadap satu potongan.
 * Hook/CTA yang tidak tampil pada potongan dimatikan; yang tampil digeser
 * (boleh negatif bila sudah mulai sebelum potongan, agar fase animasi
 * drawtext/overlay tetap kontinu). Progress bar dimatikan di sini karena
 * ditangani terpisah dengan posisi absolut.
 */
export function geserOverlayUntukPotongan(
  overlayInfo: OverlayInfo,
  mulaiPotongan: number,
  durasiPotongan: number
): { overlay: OverlayInfo; hookTampil: boolean; ctaTampil: boolean } {
  const akhirPotongan = mulaiPotongan + Math.max(0, durasiPotongan);
  const hookMulai = Number(overlayInfo.hook_mulai || 0);
  const hookAkhir = Math.max(hookMulai, Number(overlayInfo.hook_akhir || 0));
  const hookTampil = Boolean(
    overlayInfo.hook_aktif &&
      overlayInfo.hook_text &&
      jendelaTumpangTindih(hookMulai, hookAkhir, mulaiPotongan, akhirPotongan)
  );
  const ctaMulai = Number(overlayInfo.cta_mulai || 0);
  const ctaAkhir = Math.max(ctaMulai, Number(overlayInfo.cta_akhir || 0));
  const ctaTampil = Boolean(
    overlayInfo.cta_aktif &&
      jendelaTumpangTindih(ctaMulai, ctaAkhir, mulaiPotongan, akhirPotongan)
  );
  const overlay: OverlayInfo = {
    ...overlayInfo,
    hook_aktif: hookTampil,
    hook_mulai: hookMulai - mulaiPotongan,
    hook_akhir: hookAkhir - mulaiPotongan,
    cta_aktif: ctaTampil,
    cta_mulai: ctaMulai - mulaiPotongan,
    cta_akhir: ctaAkhir - mulaiPotongan,
    progress_bar_aktif: false,
    proof_callouts: (overlayInfo.proof_callouts || [])
      .filter((pc) =>
        jendelaTumpangTindih(Number(pc.mulai), Number(pc.akhir), mulaiPotongan, akhirPotongan)
      )
      .map((pc) => ({
        ...pc,
        mulai: Number(pc.mulai) - mulaiPotongan,
        akhir: Number(pc.akhir) - mulaiPotongan,
      })),
  };
  return { overlay, hookTampil, ctaTampil };
}

/** Filter progress bar satu potongan dengan posisi absolut pada timeline. */
export function bangunFilterProgressBarPotongan(params: {
  mulaiAbs: number;
  durTotal: number;
  lebar: number;
  fps: number;
  durasiPotongan: number;
  warnaMerah?: boolean;
}): string {
  const skala = params.lebar / 1080;
  const barH = Math.max(4, Math.round(6 * skala));
  const barCol = params.warnaMerah ? "#FF3232@0.95" : "#FFE600@0.95";
  const durTotal = Math.max(0.1, params.durTotal);
  const durSrc = (Math.max(0.1, params.durasiPotongan) + 0.25).toFixed(3);
  return (
    `color=c=${barCol}:s=${params.lebar}x${barH}:r=${params.fps}:d=${durSrc}[v_pbar_src];` +
    `[__CUR__][v_pbar_src]overlay=x='-W+W*min((t+${params.mulaiAbs.toFixed(3)})/${durTotal.toFixed(3)}\\,1)':y=0:shortest=1[v_prog]`
  );
}

export interface OverlayPotonganSpec {
  /** OverlayInfo yang sudah digeser relatif ke potongan. */
  overlayInfo: OverlayInfo;
  hookTampil: boolean;
  ctaTampil: boolean;
  /** Path absolut ASS khusus potongan ini, atau null. */
  assPath: string | null;
  ctaAssets: RenderedCtaAssets | null;
  /** Jendela input PNG CTA relatif potongan. */
  ctaWinStartLocal: number;
  ctaWinDur: number;
  progress: { mulaiAbs: number; durTotal: number } | null;
  durasiPotongan: number;
  /** Hash semua hal overlay yang relevan; masuk kunci cache potongan. */
  kunci: string;
}

/**
 * Hash overlay per potongan untuk kunci cache: perubahan subtitle/hook/CTA/
 * watermark/progress/font harus membatalkan cache potongan lama.
 */
export function hitungKunciOverlayPotongan(params: {
  overlayGeser: OverlayInfo;
  assPotonganText: string | null;
  ctaHash: string;
  progress: { mulaiAbs: number; durTotal: number } | null;
  cfg: KonfigurasiData;
}): string {
  const o = params.overlayGeser;
  const relevan = {
    v: 1,
    hook: [o.hook_aktif, o.hook_text, o.hook_mulai, o.hook_akhir, o.hook_warna_tekanan,
      o.hook_animasi_mode || "", o.hook_gaya_teks || "", o.hook_pos_x ?? null,
      o.hook_pos_y ?? null, o.hook_scale ?? null, o.hook_kata_penekanan || []],
    cta: [o.cta_aktif, o.cta_mulai, o.cta_akhir, o.cta_instruksi_text || "",
      o.cta_alasan_text || "", o.cta_alasan_aktif !== false, o.cta_gaya_visual || "",
      o.cta_warna_tema || "", o.cta_animasi || "", o.cta_posisi || "",
      o.cta_pos_x ?? null, o.cta_pos_y ?? null, o.cta_scale ?? null,
      o.cta_posisi_kiri, o.cta_jenis],
    sub: [o.subtitle_aktif, o.subtitle_ukuran_font ?? null, o.subtitle_pos_x ?? null,
      o.subtitle_pos_y ?? null],
    proof: o.proof_callouts || [],
    wm: [o.watermark_text || "", o.watermark_posisi || "", o.watermark_opasitas ?? null],
    font: o.font_gaya || "",
    ass: params.assPotonganText
      ? crypto.createHash("sha256").update(params.assPotonganText).digest("hex")
      : "",
    ctaAset: params.ctaHash,
    progress: params.progress
      ? [Number(params.progress.mulaiAbs.toFixed(3)), Number(params.progress.durTotal.toFixed(3))]
      : null,
    cfg: [
      params.cfg.platform_target || "",
      params.cfg.subtitle_posisi || "",
      params.cfg.subtitle_margin_bawah || 0,
      params.cfg.hook_posisi || "",
      params.cfg.font_overlay || "",
      params.cfg.font_gaya || "",
      Boolean(params.cfg.hook_animasi_ketik),
      params.cfg.hook_text_durasi_maks || 0,
      params.cfg.cta_animasi || "",
      params.cfg.watermark_text || "",
      params.cfg.watermark_posisi || "",
      params.cfg.watermark_opasitas ?? null,
    ],
  };
  return crypto.createHash("sha256").update(JSON.stringify(relevan)).digest("hex").slice(0, 24);
}

function kunciCachePotongan(params: {
  videoPath: string;
  sumberMulai: number;
  butuhDetik: number;
  faktorSlowmo: number;
  focusX: number;
  focusY: number;
  kecemerlangan: number;
  variasiUlang: string;
  slotIdx: number;
  peranAlur: string | null;
  fasePacing?: FasePacing | null;
  arahZoom: "in" | "out";
  kekuatanZoom: number;
  cfg: KonfigurasiData;
  useVideoToolbox: boolean;
  jumlahFrame?: number;
  transIn?: TransisiGaya;
  efekLayoutAktif?: EfekLayoutBukti;
  pipVideoPath?: string | null;
  pipStart?: number;
  /** G18: panjang jendela bersih klip sekunder PiP/split. */
  pipDurasi?: number | null;
  /** G18: panjang jendela bersih potongan utama. */
  sumberDurasi?: number | null;
  roiBox?: SubjectBox;
  lumaAvg?: number | null;
  colorContLuma?: number | null;
  colorContWarmth?: number | null;
  isIntermediate?: boolean;
  manualZoom?: number;
  manualPanX?: number;
  manualPanY?: number;
  cameraMotion?: CameraMotionType | string | null;
  motionSpeed?: number | null;
  speedRampKey?: string | null;
  requiresRoiPunchIn?: boolean;
  /** Pita skala planner Gelombang 5 (lebar/ketat/netral/statis). */
  pitaSkala?: string | null;
  skalaTarget?: number | null;
  /** Hash overlay yang dibakar ke potongan (jalur satu-encode). */
  overlayKey?: string | null;
  /** Identitas encoder final (tanpa threads) untuk jalur satu-encode. */
  encoderKey?: string | null;
  /** Mode decode/scale GPU (codec + kill-switch) untuk jalur non-satu-encode. */
  hwaccelKey?: string | null;
}): string {
  const st = fs.existsSync(params.videoPath) ? fs.statSync(params.videoPath) : null;
  const isHook =
    params.slotIdx === 0 ||
    params.fasePacing === "opening" ||
    params.peranAlur === "Hook";
  const mzRaw = Number(params.manualZoom ?? 1);
  const mpxRaw = Number(params.manualPanX ?? 0.5);
  const mpyRaw = Number(params.manualPanY ?? 0.5);
  const hasMan =
    Math.abs(mzRaw - 1) > 0.015 ||
    Math.abs(mpxRaw - 0.5) > 0.01 ||
    Math.abs(mpyRaw - 0.5) > 0.01;
  const mz = hasMan ? Number(Math.max(0.4, Math.min(2.5, mzRaw)).toFixed(3)) : 1;
  const payload = JSON.stringify({
    vp: path.resolve(params.videoPath),
    size: st?.size || 0,
    mtime: st?.mtimeMs || 0,
    m: Number(params.sumberMulai.toFixed(3)),
    b: Number(params.butuhDetik.toFixed(3)),
    jf: params.jumlahFrame ?? Math.max(1, Math.round(params.butuhDetik * params.cfg.fps)),
    f: Number(params.faktorSlowmo.toFixed(4)),
    fx: Number(params.focusX.toFixed(2)),
    fy: Number(params.focusY.toFixed(2)),
    mz,
    mpx: hasMan ? Number(Math.max(-0.4, Math.min(1.4, mpxRaw)).toFixed(4)) : 0.5,
    mpy: hasMan ? Number(Math.max(-0.4, Math.min(1.4, mpyRaw)).toFixed(4)) : 0.5,
    // G19: cache potongan lama (termasuk yang berputar mundur)
    // tidak boleh tersaji lagi.
    g19: 1,
    rb: params.roiBox
      ? `${params.roiBox.x.toFixed(2)},${params.roiBox.y.toFixed(2)},${params.roiBox.w.toFixed(2)},${params.roiBox.h.toFixed(2)}`
      : "",
    rri: params.requiresRoiPunchIn ? 1 : 0,
    br: Number(params.kecemerlangan.toFixed(2)),
    la: params.lumaAvg != null ? Number(params.lumaAvg.toFixed(2)) : null,
    cl: params.colorContLuma ? Number(params.colorContLuma.toFixed(3)) : 0,
    cw: params.colorContWarmth ? Number(params.colorContWarmth.toFixed(3)) : 0,
    vu: params.variasiUlang,
    pa: params.peranAlur || "",
    fp: params.fasePacing || "",
    s0: isHook && params.slotIdx === 0 ? 1 : 0,
    az: params.arahZoom,
    // Amplitudo (termasuk pita skala lebar/ketat) selalu masuk kunci:
    // cache lama tidak boleh menyajikan variasi skala lama. mv membedakan
    // interpretasi amplitudo Gelombang 5 dari render sebelumnya.
    kz: Number((params.kekuatanZoom || 0).toFixed(3)),
    mv: 2,
    ps: params.pitaSkala || "",
    st: params.skalaTarget != null ? Number(params.skalaTarget.toFixed(3)) : null,
    zh: Boolean(params.cfg.zoom_halus),
    psl: Number((params.cfg.pacing_speed_lift || 1).toFixed(2)),
    hsb: isHook && params.slotIdx === 0 ? Number(params.cfg.hook_speed_boost.toFixed(2)) : 1,
    hvp: isHook ? Boolean(params.cfg.hook_visual_pop) : false,
    w: params.cfg.lebar,
    h: params.cfg.tinggi,
    fps: params.cfg.fps,
    rq: params.cfg.render_quality_preset || "standar_1080p",
    mb: params.cfg.mode_bingkai,
    hdr: params.cfg.hdr_ke_sdr,
    wc: params.cfg.warna_konsisten,
    pw: params.cfg.profil_warna || "natural_crisp",
    ti: params.transIn || "none",
    cm: params.cameraMotion || "",
    ms: Number((params.motionSpeed || 1).toFixed(2)),
    sr: params.speedRampKey || "",
    mp: params.cfg.motion_preset || "dynamic",
    vg: Boolean(params.cfg.efek_vignette),
    elb: params.efekLayoutAktif || "normal",
    esb: Boolean(params.cfg.efek_spotlight_bukti),
    pvp: params.pipVideoPath ? path.resolve(params.pipVideoPath) : "",
    pm: Number((params.pipStart || 0).toFixed(2)),
    // G18: batas jendela bersih mengubah isi potongan; cache lama
    // yang menerus masuk segmen kosong tidak boleh tersaji lagi.
    g19b: 1,
    sd: params.sumberDurasi != null ? Number(params.sumberDurasi.toFixed(3)) : null,
    pd: params.pipDurasi != null ? Number(params.pipDurasi.toFixed(3)) : null,
    vad: Boolean(params.cfg.variasi_anti_duplikat),
    ads: params.cfg.variasi_anti_duplikat ? String(params.cfg.anti_duplikat_seed || "") : "",
    si: params.cfg.variasi_anti_duplikat ? params.slotIdx : -1,
    asm: params.butuhDetik >= 2.2 ? 1 : 0,
    vt: params.useVideoToolbox,
    im: params.isIntermediate ? 1 : 0,
    // Hanya diisi jalur satu-encode agar kunci cache jalur lama tidak berubah.
    ...(params.overlayKey ? { ov: params.overlayKey } : {}),
    ...(params.encoderKey ? { enc: params.encoderKey } : {}),
    ...(params.hwaccelKey ? { hw: params.hwaccelKey } : {}),
  });
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 24);
}

function rantaiSlowmo(
  faktor: number,
  variasiUlang: string,
  slotIdx: number,
  peranAlur: string | null,
  fasePacing: FasePacing | null | undefined,
  cfg: KonfigurasiData,
  speedRampProfile?: SlotSpeedRampProfile | null,
  larangPercepat = false
): string {
  if (speedRampProfile?.enabled) {
    const expr = buildFfmpegPiecewiseSpeedRampPtsExpr(speedRampProfile);
    if (expr) return `${expr},`;
  }
  if (!larangPercepat && variasiUlang === "speed_115" && faktor <= 1.05) {
    return "setpts=PTS/1.15,";
  }
  const isOpening = slotIdx === 0 || fasePacing === "opening" || peranAlur === "Hook";
  if (!larangPercepat && isOpening && slotIdx === 0 && faktor <= 1.05 && cfg.hook_speed_boost > 1.01) {
    return `setpts=PTS/${cfg.hook_speed_boost.toFixed(2)},`;
  }
  const isBodyPacing =
    fasePacing === "body" || peranAlur === "Masalah" || peranAlur === "Solusi";
  if (!larangPercepat && isBodyPacing && faktor <= 1.01 && (cfg.pacing_speed_lift || 1) > 1.01) {
    return `setpts=PTS/${cfg.pacing_speed_lift.toFixed(2)},`;
  }
  if (faktor <= 1.001) {
    if (!larangPercepat && cfg.variasi_anti_duplikat) {
      const seed = String(cfg.anti_duplikat_seed || "default");
      const micro = 1.02 + (seedByte(seed, slotIdx, 0) % 4) * 0.01;
      return `setpts=PTS/${micro.toFixed(2)},`;
    }
    return "";
  }
  if (cfg.mode_slowmo === "interpolasi" && (cfg.render_quality_preset || "standar_1080p") === "tinggi_1080p") {
    return `setpts=PTS*${faktor.toFixed(4)},minterpolate=fps=${cfg.fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,`;
  }
  if (cfg.mode_slowmo === "hold") return "";
  return `setpts=PTS*${faktor.toFixed(4)},`;
}

async function jalankanParalelTerbatas<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  const limit = Math.max(1, concurrency);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

const staticVignetteMaskCache = new Map<string, Promise<string | null>>();

function escapeMovieFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/,/g, "\\,");
}

function buildBt709LutyuvFilter(rs: number, gs: number, bs: number): string {
  const k = 128;
  const dR = rs * k;
  const dG = gs * k;
  const dB = bs * k;
  const dY = Math.round(0.2126 * dR + 0.7152 * dG + 0.0722 * dB);
  const dU = Math.round(-0.1146 * dR - 0.3854 * dG + 0.5 * dB);
  const dV = Math.round(0.5 * dR - 0.4542 * dG - 0.0458 * dB);
  if (dY === 0 && dU === 0 && dV === 0) return "";
  const clampExpr = (d: number, lo: number, hi: number) =>
    d === 0
      ? "val"
      : d > 0
        ? `'clip(val+${d},${lo},${hi})'`
        : `'clip(val${d},${lo},${hi})'`;
  return `,lutyuv=y=${clampExpr(dY, 16, 235)}:u=${clampExpr(dU, 16, 240)}:v=${clampExpr(dV, 16, 240)}`;
}

async function ensureStaticVignetteMask(
  width: number,
  height: number,
  angleExpr: "PI/5" | "PI/5.2"
): Promise<string | null> {
  const w = Math.max(64, Math.round(width));
  const h = Math.max(64, Math.round(height));
  const angleKey = angleExpr === "PI/5.2" ? "pi52" : "pi5";
  const cacheKey = `${w}x${h}_${angleKey}_v1`;
  const cached = staticVignetteMaskCache.get(cacheKey);
  if (cached) return cached;

  const job = (async () => {
    try {
      const dir = path.join(os.tmpdir(), "kataklip-vignette-masks");
      fs.mkdirSync(dir, { recursive: true });
      const outPng = path.join(dir, `vig_${cacheKey}.png`);
      if (fs.existsSync(outPng) && fs.statSync(outPng).size > 2048) {
        return outPng;
      }
      const tmpPng = path.join(dir, `.tmp_vig_${cacheKey}_${process.pid}_${Date.now()}.png`);
      const sw = Math.max(96, Math.round(w / 8));
      const sh = Math.max(96, Math.round(h / 8));
      await jalankanPerintah(
        "ffmpeg",
        [
          "-y",
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          `color=c=white:s=${sw}x${sh}:d=0.1,format=rgb24,vignette=angle=${angleExpr},scale=${w}:${h}:flags=bilinear,format=rgba,geq=r=0:g=0:b=0:a='255-r(X,Y)'`,
          "-frames:v",
          "1",
          tmpPng,
        ],
        undefined,
        { timeoutMs: 20_000 }
      );
      if (fs.existsSync(tmpPng) && fs.statSync(tmpPng).size > 2048) {
        try {
          fs.renameSync(tmpPng, outPng);
        } catch {
          fs.copyFileSync(tmpPng, outPng);
          try {
            fs.unlinkSync(tmpPng);
          } catch {
            // ignore
          }
        }
        return outPng;
      }
      try {
        if (fs.existsSync(tmpPng)) fs.unlinkSync(tmpPng);
      } catch {
        // ignore
      }
    } catch {
      // Fallback safely to FFmpeg native vignette filter if mask creation fails.
    }
    staticVignetteMaskCache.delete(cacheKey);
    return null;
  })();

  staticVignetteMaskCache.set(cacheKey, job);
  return job;
}

function bangunColorFilter(params: {
  kecemerlangan: number;
  peranAlur: string | null;
  fasePacing?: FasePacing | null;
  slotIdx: number;
  cfg: KonfigurasiData;
  lumaAvg?: number | null;
  colorContLuma?: number | null;
  colorContWarmth?: number | null;
  deferVignette?: boolean;
}): { filter: string; vignetteAngle: "PI/5" | "PI/5.2" | null } {
  const {
    kecemerlangan,
    peranAlur,
    fasePacing,
    slotIdx,
    cfg,
    lumaAvg,
    colorContLuma = 0,
    colorContWarmth = 0,
    deferVignette = false,
  } = params;
  const isHook = slotIdx === 0 || fasePacing === "opening" || peranAlur === "Hook";
  const isClosing = fasePacing === "closing" || peranAlur === "CTA";
  const isSpotlightBukti = Boolean(
    cfg.efek_spotlight_bukti &&
      (peranAlur === "Bukti" ||
        (fasePacing === "body" &&
          /bukti|proof|detail|hasil|before|after|transform/i.test(String(peranAlur || ""))))
  );
  const look: ColorLookPreset = cfg.profil_warna || "natural_crisp";
  const baseBright = kecemerlangan < 0.44 ? 0.04 : kecemerlangan > 0.82 ? -0.02 : 0.01;
  const lumaNudge =
    cfg.warna_konsisten && typeof lumaAvg === "number" && Number.isFinite(lumaAvg)
      ? Math.max(-0.045, Math.min(0.045, (0.54 - lumaAvg) * 0.14))
      : 0;
  const contLumaNudge =
    typeof colorContLuma === "number" && Number.isFinite(colorContLuma)
      ? Math.max(-0.075, Math.min(0.075, colorContLuma))
      : 0;

  let contrast = 1.04;
  let sat = 1.06;
  let bright = baseBright + lumaNudge + contLumaNudge;
  let cbR = 0;
  let cbG = 0;
  let cbB = 0;
  let sharpAmt = "";

  const isFast720 = (cfg.render_quality_preset || "standar_1080p") === "cepat_720p";

  if (look === "clean_bright") {
    contrast = 1.03;
    sat = 1.04;
    bright = Math.min(0.09, baseBright + 0.035 + contLumaNudge);
    if (!isFast720) {
      cbR -= 0.02;
      cbG += 0.01;
      cbB += 0.03;
    }
  } else if (look === "warm_cozy") {
    contrast = 1.05;
    sat = 1.08;
    bright = baseBright + 0.01 + contLumaNudge;
    if (!isFast720) {
      cbR += 0.04;
      cbG += 0.01;
      cbB -= 0.04;
    }
  } else if (look === "vivid_promo") {
    contrast = 1.1;
    sat = 1.15;
    bright = baseBright + 0.01 + contLumaNudge;
    if (!isFast720) sharpAmt = "0.65";
  }

  const contWarmth =
    typeof colorContWarmth === "number" && Number.isFinite(colorContWarmth)
      ? Math.max(-0.06, Math.min(0.06, colorContWarmth))
      : 0;
  if (!isFast720 && Math.abs(contWarmth) >= 0.012) {
    cbR += contWarmth;
    cbB -= contWarmth;
  }

  if (isHook && cfg.hook_visual_pop) {
    contrast = Math.max(contrast, 1.08);
    sat = Math.max(sat, 1.1);
    bright += 0.01;
    if (!isFast720 && !sharpAmt) sharpAmt = "0.75";
  } else if (isClosing && cfg.warna_konsisten) {
    contrast = Math.max(contrast, 1.05);
    sat = Math.max(sat, 1.07);
    if (!isFast720 && !sharpAmt) sharpAmt = "0.45";
  } else if (isSpotlightBukti) {
    if (!isFast720 && !sharpAmt) sharpAmt = "0.70";
  } else if (
    !cfg.warna_konsisten &&
    look === "natural_crisp" &&
    Math.abs(contLumaNudge) < 0.012 &&
    Math.abs(contWarmth) < 0.012
  ) {
    if (cfg.efek_vignette && (isHook || isClosing)) {
      return {
        filter: deferVignette ? "" : ",vignette=angle=PI/5",
        vignetteAngle: "PI/5",
      };
    }
    return { filter: "", vignetteAngle: null };
  }

  if (cfg.variasi_anti_duplikat) {
    const seed = String(cfg.anti_duplikat_seed || "default");
    const bJit = ((seedByte(seed, slotIdx, 1) % 3) - 1) * 0.012;
    const cJit = ((seedByte(seed, slotIdx, 2) % 3) - 1) * 0.018;
    bright = Math.max(-0.085, Math.min(0.11, bright + bJit));
    contrast = Math.max(0.95, Math.min(1.22, contrast + cJit));
  }

  // Combine look + continuity warmth into one YUV-domain lookup pass
  // (avoids two full-frame 1080p yuv420p <-> RGB conversions; ~3x faster).
  let extra = "";
  if (cbR !== 0 || cbG !== 0 || cbB !== 0) {
    extra += buildBt709LutyuvFilter(cbR, cbG, cbB);
  }
  // unsharp=3:3 matches unsharp=5:5 at ~46 dB PSNR with lower CPU convolution cost.
  if (sharpAmt) {
    extra += `,unsharp=3:3:${sharpAmt}:3:3:0.0`;
  }

  bright = Math.max(-0.09, Math.min(0.11, bright));
  let out = `,eq=contrast=${contrast.toFixed(3)}:saturation=${sat.toFixed(3)}:brightness=${bright.toFixed(3)}${extra}`;
  const vignetteAngle: "PI/5" | "PI/5.2" | null = isSpotlightBukti
    ? "PI/5.2"
    : cfg.efek_vignette && (isHook || isClosing)
      ? "PI/5"
      : null;
  if (vignetteAngle && !deferVignette) {
    out += `,vignette=angle=${vignetteAngle}`;
  }
  return { filter: out, vignetteAngle };
}

/**
 * Gelombang 19: batas keras jendela bersih saat render, TANPA
 * putar-mundur.
 *
 * Riwayat: render lama membaca footage terus melewati jendela
 * bersih masuk meja kosong (G18 memperbaikinya dengan batas `-t`
 * tetapi mengisi kekurangan durasi dengan putar maju-mundur di
 * dalam jendela — uji nyata arufi: terlihat mainan, lebih buruk).
 * Sekarang kekurangan durasi dicegah di perencana (adegan bersih
 * cukup panjang dipilih, slot dipecah ke cutaway berbeda). Di
 * render, sumberDurasi tetap batas mutlak baca footage, awal
 * tidak digeser masuk ekor, dan faktor slow-mo dinaikkan sangat
 * terbatas (normal <=1,12 dari perencana; darurat kekurangan
 * footage terflag sampai 1,35) agar frame slot terpenuhi dengan
 * gerakan MAJU saja. Loop maju hanya darurat terakhir bila
 * slow-mo darurat pun tidak cukup (kekurangan footage nyata yang
 * sudah diflag perencana), tidak pernah mundur/beku/kosong.
 */
export function hitungBatasRenderPotongan(params: {
  mulaiSumber: number;
  butuhDetik: number;
  faktor: number;
  durasiVideoSumber?: number | null;
  sumberDurasi?: number | null;
}): {
  effMulaiSumber: number;
  effFaktor: number;
  availSrcDur: number;
  batasInputDetik: number | null;
  /** Kekurangan footage nyata: loop maju darurat (terflag). */
  perluLoopMajuDarurat: boolean;
  /** Slow-mo di atas batas tak-terlihat 1,12 (terflag). */
  slowmoDarurat: boolean;
} {
  const durVideoNum = Number(params.durasiVideoSumber || 0);
  const butuhDetik = Math.max(0.1, Number(params.butuhDetik || 0));
  let effMulaiSumber = Math.max(
    0,
    Number.isFinite(params.mulaiSumber) ? params.mulaiSumber : 0
  );
  let effFaktor = Math.min(1.35, Math.max(1.0, Number(params.faktor || 1)));
  const sumberDurasi = Number(params.sumberDurasi || 0);
  if (sumberDurasi > 0.1) {
    const sisaFootage =
      durVideoNum > 0.2
        ? Math.max(0.25, durVideoNum - effMulaiSumber)
        : sumberDurasi;
    const batas = Math.max(0.25, Math.min(sumberDurasi, sisaFootage));
    // Faktor yang membuat jendela bersih menutup slot dengan
    // gerakan maju; margin 0,98 menutup pembulatan frame.
    const faktorPerlu = butuhDetik / (batas * 0.98);
    effFaktor = Math.min(
      1.35,
      Math.max(1.0, faktorPerlu, Math.min(effFaktor, 1.12))
    );
    return {
      effMulaiSumber,
      effFaktor,
      availSrcDur: batas,
      batasInputDetik: batas,
      perluLoopMajuDarurat: batas * 1.35 < butuhDetik * 0.98,
      slowmoDarurat: effFaktor > 1.12 + 0.001,
    };
  }
  // Jalur tanpa jendela bersih (rencana manual lama): awal digeser
  // mundur di dalam footage yang sama agar slot terisi maju, atau
  // slow-mo terbatas bila footage memang lebih pendek dari slot.
  if (durVideoNum > 0.2) {
    const reqSrc = butuhDetik / effFaktor;
    const availFromStart = Math.max(0, durVideoNum - effMulaiSumber);
    if (availFromStart < reqSrc - 0.04) {
      if (durVideoNum >= reqSrc + 0.04) {
        effMulaiSumber = Math.max(
          0,
          Number((durVideoNum - reqSrc - 0.02).toFixed(3))
        );
      } else {
        effMulaiSumber = Math.max(
          0,
          Math.min(effMulaiSumber, Math.max(0, durVideoNum - 0.35))
        );
        const maxAvail = Math.max(0.25, durVideoNum - effMulaiSumber);
        effFaktor = Math.min(
          1.35,
          Math.max(effFaktor, butuhDetik / (maxAvail * 0.98))
        );
      }
    }
  }
  const availSrcDur = Math.max(
    0.25,
    durVideoNum > 0.2
      ? durVideoNum - effMulaiSumber
      : Math.max(butuhDetik, Number(params.durasiVideoSumber || butuhDetik))
  );
  return {
    effMulaiSumber,
    effFaktor,
    availSrcDur,
    batasInputDetik: null,
    perluLoopMajuDarurat:
      durVideoNum > 0.2 && availSrcDur * 1.35 < butuhDetik * 0.98,
    slowmoDarurat: effFaktor > 1.12 + 0.001,
  };
}

async function renderPotongan(params: {
  fileVideo: string;
  mulaiSumber: number;
  /** G18: panjang jendela bersih; render tidak membaca melewatinya. */
  sumberDurasi?: number | null;
  butuhDetik: number;
  faktor: number;
  focusX: number;
  focusY: number;
  kecemerlangan: number;
  variasiUlang: string;
  slotIdx: number;
  peranAlur: string | null;
  fasePacing?: FasePacing | null;
  arahZoom: "in" | "out";
  kekuatanZoom: number;
  outPath: string;
  cfg: KonfigurasiData;
  infoVideo: InfoVideo;
  jumlahFrameOverride?: number;
  transIn?: TransisiGaya;
  efekLayoutAktif?: EfekLayoutBukti;
  pipVideoPath?: string | null;
  pipStart?: number;
  pipDurasi?: number | null;
  roiBox?: SubjectBox;
  brandFocusBox?: SubjectBox | null;
  lumaAvg?: number | null;
  colorContLuma?: number | null;
  colorContWarmth?: number | null;
  isIntermediate?: boolean;
  manualZoom?: number;
  manualPanX?: number;
  manualPanY?: number;
  durasiVideoSumber?: number;
  cameraMotion?: CameraMotionType | string | null;
  motionSpeed?: number | null;
  apexTerdeteksi?: boolean;
  apexStart?: number | null;
  apexEnd?: number | null;
  apexPeakT?: number | null;
  speedRampAktif?: boolean | null;
  jenisBidikan?: string | null;
  requiresRoiPunchIn?: boolean;
  /** Jumlah render potongan yang berjalan paralel; membagi thread encoder. */
  activeWorkers?: number;
  /** Overlay yang dibakar pada encode potongan ini (jalur satu-encode). */
  overlaySeg?: OverlayPotonganSpec | null;
  /** Callback progres pecahan 0..1 dari proses FFmpeg potongan ini. */
  onProgress?: (fraction01: number) => void;
}): Promise<void> {
  const {
    fileVideo,
    mulaiSumber,
    butuhDetik,
    faktor,
    focusX,
    focusY,
    kecemerlangan,
    variasiUlang,
    slotIdx,
    peranAlur,
    fasePacing = null,
    arahZoom,
    kekuatanZoom,
    outPath,
    cfg,
    infoVideo,
    jumlahFrameOverride,
    transIn = "none",
    efekLayoutAktif = "normal",
    pipVideoPath = null,
    pipStart = 0,
    roiBox,
    brandFocusBox = null,
    lumaAvg = null,
    colorContLuma = 0,
    colorContWarmth = 0,
    isIntermediate = false,
    manualZoom = 1,
    manualPanX = 0.5,
    manualPanY = 0.5,
    cameraMotion = null,
    motionSpeed = null,
    apexTerdeteksi = false,
    apexStart = null,
    apexEnd = null,
    apexPeakT = null,
    speedRampAktif = null,
    jenisBidikan = null,
    requiresRoiPunchIn = false,
    activeWorkers = 1,
    overlaySeg = null,
    onProgress,
  } = params;

  const rawMz = Number(manualZoom);
  const safeManualZoom = Number.isFinite(rawMz)
    ? Math.max(0.4, Math.min(2.5, rawMz))
    : 1.0;
  const safeManualPanX = Math.max(-0.4, Math.min(1.4, Number(manualPanX ?? 0.5)));
  const safeManualPanY = Math.max(-0.4, Math.min(1.4, Number(manualPanY ?? 0.5)));
  const hasManualFraming =
    Math.abs(safeManualZoom - 1.0) > 0.015 ||
    Math.abs(safeManualPanX - 0.5) > 0.01 ||
    Math.abs(safeManualPanY - 0.5) > 0.01;

  const isPunchInVar = variasiUlang === "punch_in_detail";
  const activeRoi = brandFocusBox || roiBox;
  const roiCenterX = activeRoi
    ? Math.max(0.12, Math.min(0.88, activeRoi.x + activeRoi.w * 0.5))
    : focusX;
  const roiCenterY = activeRoi
    ? Math.max(0.12, Math.min(0.88, activeRoi.y + activeRoi.h * 0.5))
    : focusY;
  const effFocusX = hasManualFraming
    ? safeManualPanX
    : brandFocusBox
      ? focusX * 0.2 + roiCenterX * 0.8
      : isPunchInVar && roiBox
        ? roiCenterX
        : roiBox
          ? focusX * 0.55 + roiCenterX * 0.45
          : focusX;
  const effFocusY = hasManualFraming
    ? safeManualPanY
    : brandFocusBox
      ? focusY * 0.2 + roiCenterY * 0.8
      : isPunchInVar && roiBox
        ? roiCenterY
        : roiBox
          ? focusY * 0.55 + roiCenterY * 0.45
          : focusY;

  const caps = await deteksiKapabilitasFfmpeg();
  const baseEnc = await pilihEncoderVideo(cfg, activeWorkers);
  const enc = isIntermediate
    ? {
        ...baseEnc,
        videoCodecArgs: buildIntermediateEncoderArgs(baseEnc, cfg, activeWorkers),
      }
    : baseEnc;
  // Gelombang 17: decode hardware saja untuk graf kompleks/overlay
  // (filter CPU + encoder final tidak berubah). Graf sederhana tetap
  // memakai decode+scale GPU dari putuskanHwaccelPotongan di bawah.
  const keputusanDecodeSaja = putuskanDecodeSajaHwaccel({
    hwCodec: enc.hwCodec ?? null,
    isHardware: Boolean(enc.isHardware),
    hdr: Boolean(infoVideo.is_hdr),
    codecSumber: String(
      (infoVideo as unknown as Record<string, unknown>).codec_name || ""
    ),
    bitDepth: Number(infoVideo.bit_depth || 8),
    pixFmt: String(infoVideo.pix_fmt || ""),
    lebarSumber: Number(infoVideo.lebar || 0),
    tinggiSumber: Number(infoVideo.tinggi || 0),
  });
  const codecDecodeSaja = keputusanDecodeSaja.pakai ? enc.hwCodec ?? null : null;
  const jumlahFrame = Math.max(1, jumlahFrameOverride ?? Math.round(butuhDetik * cfg.fps));
  const durVideoNum = Number(params.durasiVideoSumber || 0);
  // G19: jendela bersih adalah batas mutlak baca footage dan
  // gerakan selalu maju (lihat hitungBatasRenderPotongan).
  const batasRender = hitungBatasRenderPotongan({
    mulaiSumber,
    butuhDetik,
    faktor,
    durasiVideoSumber: durVideoNum,
    sumberDurasi: params.sumberDurasi ?? null,
  });
  const effMulaiSumber = batasRender.effMulaiSumber;
  const effFaktor = batasRender.effFaktor;
  const availSrcDur = batasRender.availSrcDur;
  const effSlowFactor = Math.max(1.0, Number(effFaktor || 1));
  if (batasRender.slowmoDarurat || batasRender.perluLoopMajuDarurat) {
    console.warn(
      `[G19] slot ${slotIdx}: jendela bersih ${availSrcDur.toFixed(2)} dtk untuk slot ${butuhDetik.toFixed(2)} dtk; ` +
        (batasRender.perluLoopMajuDarurat
          ? "loop maju darurat (kekurangan footage terflag perencana)"
          : `slow-mo darurat ${effFaktor.toFixed(2)}x`)
    );
  }
  const batasInputArgs: string[] =
    batasRender.batasInputDetik != null
      ? ["-t", batasRender.batasInputDetik.toFixed(3)]
      : [];
  const pipBatas = Number(params.pipDurasi || 0);
  const pipBatasInputArgs: string[] =
    pipBatas > 0.1 ? ["-t", pipBatas.toFixed(3)] : [];
  const reqSrcDur = Math.max(0.25, Math.min(availSrcDur, butuhDetik / effSlowFactor));
  const speedRampProfile = resolveSlotSpeedRampProfile({
    slotDur: butuhDetik,
    srcDur: reqSrcDur,
    sumberMulai: effMulaiSumber,
    faktorSlowmo: effFaktor,
    speedRampAktif,
    variasiUlang,
    peranAlur,
    jenisBidikan,
    apexTerdeteksi,
    apexStart,
    apexEnd,
    apexPeakT,
  });
  const slowmo = rantaiSlowmo(
    effFaktor,
    variasiUlang,
    slotIdx,
    peranAlur,
    fasePacing,
    cfg,
    speedRampProfile,
    // Percepatan hook/pacing hanya bila jendela bersih cukup
    // panjang menutup slot sesudah dipercepat; selain itu rantai
    // tidak boleh mengonsumsi sumber lebih cepat dari slot.
    batasRender.batasInputDetik != null && availSrcDur < butuhDetik * 1.18
  );
  // Gelombang 6: reframing per shot hanya bila sumber bukan 9:16.
  // Crop path dihitung per potongan editorial (tidak pernah interpolasi
  // melewati cut); subjek menyebar -> blur-fill. Vertikal: nol biaya.
  const reframePlan =
    process.env.KATAKLIP_REFRAME === "0" || hasManualFraming
      ? null
      : planShotReframe({
          sourceWidth: infoVideo.lebar,
          sourceHeight: infoVideo.tinggi,
          startSec: effMulaiSumber,
          endSec: effMulaiSumber + Math.max(0.3, butuhDetik),
          subjectSamples: activeRoi
            ? [{ t: effMulaiSumber, box: activeRoi }]
            : [],
        });
  const modeBingkai =
    reframePlan?.needed && reframePlan.mode === "blur_fill"
      ? "blur"
      : String(cfg.mode_bingkai || "crop").toLowerCase();
  const isHook = slotIdx === 0 || fasePacing === "opening" || peranAlur === "Hook";
  const isBuktiSlot =
    peranAlur === "Bukti" ||
    (fasePacing === "body" &&
      /bukti|proof|detail|hasil|before|after|transform/i.test(String(peranAlur || "")));

  const effArahZoom: "in" | "out" =
    cfg.variasi_anti_duplikat &&
    seedByte(String(cfg.anti_duplikat_seed || "default"), slotIdx, 3) % 2 === 1
      ? arahZoom === "in"
        ? "out"
        : "in"
      : arahZoom;

  // Real HDR-to-SDR tone mapping when iPhone/HDR footage is detected (with macOS Homebrew colorspace fallback)
  const hdrPrefix =
    infoVideo.is_hdr && cfg.hdr_ke_sdr
      ? caps.hasZscale && caps.hasTonemap
        ? "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,"
        : caps.hasColorspace
          ? "colorspace=all=bt709:iall=bt2020:fast=1,format=yuv420p,"
          : ""
      : "";

  const adaptFilterForEncoder = (
    flt: string,
    encoder: Awaited<ReturnType<typeof pilihEncoderVideo>>
  ) =>
    encoder.needsVaapiUpload
      ? flt.replace(/format=yuv420p(\[vout\])?$/i, "format=nv12,hwupload$1")
      : flt;

  // buildArgs(encoder, pakaiHwaccel): pakaiHwaccel hanya true pada percobaan
  // pertama graf sederhana. Urutan fallback per potongan:
  //   GPU decode/scale -> CPU decode/filter (encoder hardware sama,
  //   bitrate/preset sama) -> libx264 CPU (bila encoder hardware gagal).
  const segTimeoutMs = Math.max(90_000, Math.round(butuhDetik * 18_000));
  const segStallMs = 60_000;
  const runSegFfmpeg = (args: string[]) =>
    jalankanPerintahDenganProgress("ffmpeg", args, {
      expectedDurationSec: butuhDetik,
      stallTimeoutMs: segStallMs,
      timeoutMs: segTimeoutMs,
      onProgress: onProgress
        ? (frac) => {
            onProgress(frac);
          }
        : undefined,
    });

  const runEncodeWithFallback = async (
    buildArgs: (
      encoder: Awaited<ReturnType<typeof pilihEncoderVideo>>,
      pakaiHwaccel: boolean
    ) => string[],
    hwaccelCodec?: "videotoolbox" | "nvenc" | "vaapi" | null
  ) => {
    try {
      await runSegFfmpeg(buildArgs(enc, Boolean(hwaccelCodec)));
      return;
    } catch (err) {
      if (hwaccelCodec) {
        // Decode/scale GPU gagal: jangan tandai encoder tidak tersedia,
        // cukup matikan hwaccel untuk sisa proses dan ulang potongan ini CPU.
        markHwaccelDecodeUnavailable(hwaccelCodec);
        console.warn(
          `[edl] Hwaccel ${hwaccelCodec} gagal pada potongan ${slotIdx}, fallback CPU per potongan:`,
          (err as Error)?.message || err
        );
        try {
          await runSegFfmpeg(buildArgs(enc, false));
          return;
        } catch (cpuErr) {
          if (!enc.useVideoToolbox && !enc.isHardware) throw cpuErr;
          markHardwareEncoderUnavailable(enc.hwCodec || "videotoolbox");
          const swBase = buildLibx264EncoderConfig(cfg, activeWorkers);
          const swEnc = isIntermediate
            ? { ...swBase, videoCodecArgs: buildIntermediateEncoderArgs(swBase, cfg, activeWorkers) }
            : swBase;
          await runSegFfmpeg(buildArgs(swEnc, false));
          return;
        }
      }
      if (!enc.useVideoToolbox && !enc.isHardware) throw err;
      markHardwareEncoderUnavailable(enc.hwCodec || "videotoolbox");
      const swBase = buildLibx264EncoderConfig(cfg, activeWorkers);
      const swEnc = isIntermediate
        ? { ...swBase, videoCodecArgs: buildIntermediateEncoderArgs(swBase, cfg, activeWorkers) }
        : swBase;
      await runSegFfmpeg(buildArgs(swEnc, false));
    }
  };

  const colorPlan = bangunColorFilter({
    kecemerlangan,
    peranAlur,
    fasePacing,
    slotIdx,
    cfg,
    lumaAvg,
    colorContLuma,
    colorContWarmth,
    deferVignette: true,
  });
  const vigMaskPath = colorPlan.vignetteAngle
    ? await ensureStaticVignetteMask(cfg.lebar, cfg.tinggi, colorPlan.vignetteAngle)
    : null;
  // When static PNG mask is unavailable, fall back seamlessly to native vignette filter.
  const colorFilter =
    colorPlan.vignetteAngle && !vigMaskPath
      ? `${colorPlan.filter},vignette=angle=${colorPlan.vignetteAngle}`
      : colorPlan.filter;
  const applyVignetteToGraph = (baseGraph: string): string => {
    if (!vigMaskPath) return baseGraph;
    const escVig = escapeMovieFilterPath(vigMaskPath);
    return (
      `${baseGraph.replace(/\[vout\]$/, "[__v_previg]")};` +
      `movie='${escVig}',format=rgba[__v_vigmask];` +
      `[__v_previg][__v_vigmask]overlay=0:0:eof_action=repeat,setsar=1,format=yuv420p[vout]`
    );
  };
  const normTrans = normalizeTransisiGaya(transIn);
  const transFilter: string =
    normTrans === "quick_fade"
      ? ",fade=t=in:st=0:d=0.16"
      : normTrans === "micro_flash"
        ? ",eq=brightness='if(lt(t\\,0.11)\\,0.26*(1-t/0.11)\\,0)'"
        : "";

  const runSafeSegmentFallback = async () => {
    const swEnc = buildLibx264EncoderConfig(cfg, activeWorkers);
    // G18: fallback aman pun tidak membaca melewati jendela bersih;
    // kekurangan durasi diisi loop di dalam jendela itu.
    const safeLoop =
      batasRender.batasInputDetik != null
        ? [
            `trim=duration=${batasRender.batasInputDetik.toFixed(3)}`,
            "setpts=PTS-STARTPTS",
            "loop=loop=-1:size=32767:start=0",
            `trim=duration=${(butuhDetik + 0.35).toFixed(3)}`,
            "setpts=PTS-STARTPTS",
          ]
        : [];
    const safeVf = [
      `fps=${cfg.fps}`,
      ...safeLoop,
      `scale=${cfg.lebar}:${cfg.tinggi}:force_original_aspect_ratio=increase`,
      `crop=${cfg.lebar}:${cfg.tinggi}`,
      "setsar=1",
      "format=yuv420p",
    ].join(",");
    const safeStart = Math.max(0, Number.isFinite(effMulaiSumber) ? effMulaiSumber : 0);
    await runSegFfmpeg([
      "-y",
      "-ss",
      safeStart.toFixed(3),
      ...batasInputArgs,
      "-i",
      fileVideo,
      "-an",
      "-vf",
      safeVf,
      "-frames:v",
      String(jumlahFrame),
      ...swEnc.videoCodecArgs,
      outPath,
    ]);
  };

  const hasSecondaryClip = Boolean(
    (efekLayoutAktif === "pip_bukti" || efekLayoutAktif === "split_before_after") &&
      pipVideoPath &&
      fs.existsSync(pipVideoPath)
  );

  // Jalur satu-encode: overlay potongan ditempel di ujung graf dasar
  // (yang berakhir [vout]) dalam proses ffmpeg yang sama, sehingga encode
  // potongan ini adalah encode final. Input PNG CTA menyusul input dasar.
  const overlayInputArgs = (): string[] => {
    if (!overlaySeg?.ctaTampil || !overlaySeg.ctaAssets) return [];
    const args: string[] = [];
    const pushPng = (pngPath: string) => {
      args.push(
        "-loop", "1",
        "-framerate", String(cfg.fps),
        "-itsoffset", overlaySeg.ctaWinStartLocal.toFixed(3),
        "-t", overlaySeg.ctaWinDur.toFixed(3),
        "-i", pngPath
      );
    };
    pushPng(overlaySeg.ctaAssets.cardPngPath);
    if (overlaySeg.ctaAssets.shimmerPngPath) pushPng(overlaySeg.ctaAssets.shimmerPngPath);
    if (overlaySeg.ctaAssets.cursorPngPath) pushPng(overlaySeg.ctaAssets.cursorPngPath);
    return args;
  };

  const grafDenganOverlay = (
    baseGraph: string,
    encoder: Awaited<ReturnType<typeof pilihEncoderVideo>>
  ): string => {
    if (!overlaySeg) return adaptFilterForEncoder(applyVignetteToGraph(baseGraph), encoder);
    const baseInputCount = hasSecondaryClip ? 2 : 1;
    const assets = overlaySeg.ctaTampil ? overlaySeg.ctaAssets : null;
    const { filterChain, outputLabel } = bangunFilterOverlayVideo({
      overlayInfo: overlaySeg.overlayInfo,
      assFilename: overlaySeg.assPath,
      cfg,
      ctaAssets: assets,
      ctaCardInpIdx: assets ? baseInputCount : null,
      ctaShimmerInpIdx: assets?.shimmerPngPath ? baseInputCount + 1 : null,
      ctaCursorInpIdx: assets?.cursorPngPath
        ? baseInputCount + (assets.shimmerPngPath ? 2 : 1)
        : null,
    });
    let cur = "[v_seg_ov]";
    const parts: string[] = [applyVignetteToGraph(baseGraph).replace(/\[vout\]$/, "[v_seg_ov]")];
    if (filterChain && outputLabel) {
      parts.push(filterChain.replace("[0:v]", cur));
      cur = outputLabel;
    }
    if (overlaySeg.progress) {
      parts.push(
        bangunFilterProgressBarPotongan({
          mulaiAbs: overlaySeg.progress.mulaiAbs,
          durTotal: overlaySeg.progress.durTotal,
          lebar: cfg.lebar,
          fps: cfg.fps,
          durasiPotongan: overlaySeg.durasiPotongan,
          warnaMerah: overlaySeg.overlayInfo.hook_warna_tekanan === "merah",
        }).replace("[__CUR__]", cur)
      );
      cur = "[v_prog]";
    }
    parts.push(
      `${cur}setsar=1,${encoder.needsVaapiUpload ? "format=nv12,hwupload" : "format=yuv420p"}[vout]`
    );
    return parts.join(";");
  };

  const buildPrimaryInputGraph = (outLabel: string): string => {
    // G19: graf utama selalu maju. Loop maju hanya darurat
    // kekurangan footage nyata (terflag), di dalam jendela bersih.
    if (!batasRender.perluLoopMajuDarurat) {
      return `[0:v]${hdrPrefix}${slowmo}fps=${cfg.fps}[${outLabel}]`;
    }
    const trimSrcSec = Math.max(0.22, availSrcDur * effSlowFactor - 0.06).toFixed(3);
    const loopCap = (butuhDetik + 0.35).toFixed(3);
    return (
      `[0:v]${hdrPrefix}${slowmo}fps=${cfg.fps},trim=duration=${trimSrcSec},setpts=PTS-STARTPTS,` +
      `loop=loop=-1:size=32767:start=0,trim=duration=${loopCap},setpts=PTS-STARTPTS[${outLabel}]`
    );
  };

  // G19: klip sekunder PiP/split tetap di dalam jendela bersihnya
  // sendiri; kekurangan durasi diisi slow-mo terbatas, loop maju
  // hanya darurat. Tidak menerus masuk segmen kosong.
  const pipFaktor =
    pipBatas > 0.1 ? Math.min(1.35, Math.max(1.0, butuhDetik / pipBatas)) : 1.0;
  const pipLoopChain =
    pipBatas > 0.1
      ? `trim=duration=${pipBatas.toFixed(3)},setpts=PTS-STARTPTS` +
        (pipFaktor > 1.001 ? `,setpts=PTS*${pipFaktor.toFixed(4)}` : "") +
        (pipBatas * 1.35 < butuhDetik * 0.98
          ? `,loop=loop=-1:size=32767:start=0,trim=duration=${(butuhDetik + 0.35).toFixed(3)},setpts=PTS-STARTPTS`
          : "") +
        ","
      : "";

  try {
  if (hasSecondaryClip && pipVideoPath) {
    if (efekLayoutAktif === "split_before_after") {
      const halfH = Math.round(cfg.tinggi / 2 / 2) * 2;
      const botH = cfg.tinggi - halfH;
      const filterSplit =
        `${buildPrimaryInputGraph("v_main_src")};` +
        `[v_main_src]scale=${cfg.lebar}:${halfH}:force_original_aspect_ratio=increase,crop=${cfg.lebar}:${halfH}${colorFilter}[top_v];` +
        `[1:v]fps=${cfg.fps},${pipLoopChain}` +
        `scale=${cfg.lebar}:${botH}:force_original_aspect_ratio=increase,crop=${cfg.lebar}:${botH}${colorFilter}[bot_v];` +
        `[top_v][bot_v]vstack=inputs=2,` +
        `drawbox=x=0:y=${halfH - 2}:w=${cfg.lebar}:h=4:color=white@0.92:t=fill${transFilter},` +
        `setsar=1,format=yuv420p[vout]`;

      await runEncodeWithFallback((e, pakaiHwaccel) => [
        "-y",
        ...(pakaiHwaccel ? keputusanDecodeSaja.inputArgs : e.hwaccelInputArgs),
        "-ss",
        effMulaiSumber.toFixed(3),
        ...batasInputArgs,
        "-i",
        fileVideo,
        "-ss",
        Math.max(0, pipStart).toFixed(3),
        ...pipBatasInputArgs,
        "-i",
        pipVideoPath,
        ...overlayInputArgs(),
        "-an",
        "-filter_complex",
        grafDenganOverlay(filterSplit, e),
        "-map",
        "[vout]",
        "-frames:v",
        String(jumlahFrame),
        ...e.videoCodecArgs,
        outPath,
      ], codecDecodeSaja);
      return;
    }

    // Picture-in-Picture Proof Inset ("pip_bukti")
    const pipW = Math.max(120, Math.round((cfg.lebar * 0.34) / 2) * 2);
    const pipH = Math.max(160, Math.round((pipW * 1.42) / 2) * 2);
    const padPx = Math.max(2, Math.round(4 * (cfg.lebar / 1080)));
    const marginR = Math.round(cfg.lebar * 0.05);
    const topY = Math.round(cfg.tinggi * 0.24);
    const filterPip =
      `${buildPrimaryInputGraph("v_main_src")};` +
      `[v_main_src]scale=${cfg.lebar}:${cfg.tinggi}:force_original_aspect_ratio=increase,crop=${cfg.lebar}:${cfg.tinggi}${colorFilter}[main_v];` +
      `[1:v]fps=${cfg.fps},${pipLoopChain}` +
      `scale=${pipW}:${pipH}:force_original_aspect_ratio=increase,crop=${pipW}:${pipH},` +
      `pad=iw+${padPx * 2}:ih+${padPx * 2}:${padPx}:${padPx}:color=white@0.95[pip_v];` +
      `[main_v][pip_v]overlay=x=W-w-${marginR}:y=${topY}:shortest=1${transFilter},` +
      `setsar=1,format=yuv420p[vout]`;

      await runEncodeWithFallback((e, pakaiHwaccel) => [
      "-y",
      ...(pakaiHwaccel ? keputusanDecodeSaja.inputArgs : e.hwaccelInputArgs),
      "-ss",
      effMulaiSumber.toFixed(3),
      ...batasInputArgs,
      "-i",
      fileVideo,
      "-ss",
      Math.max(0, pipStart).toFixed(3),
      ...pipBatasInputArgs,
      "-i",
      pipVideoPath,
      ...overlayInputArgs(),
      "-an",
      "-filter_complex",
      grafDenganOverlay(filterPip, e),
      "-map",
      "[vout]",
      "-frames:v",
      String(jumlahFrame),
      ...e.videoCodecArgs,
      outPath,
    ], codecDecodeSaja);
    return;
  }

  // Kill-switch: motion_preset=none mengalahkan ROI punch-in, punch detail,
  // dan whip-zoom di semua jalur render potongan.
  const motionNone = String(cfg.motion_preset || "dynamic").toLowerCase() === "none";
  const isPunchIn = !motionNone && variasiUlang === "punch_in_detail";
  const wantDynamicRoiPush =
    !motionNone &&
    !hasManualFraming &&
    (isPunchIn ||
      (requiresRoiPunchIn && Boolean(activeRoi) && cameraMotion !== "static"));
  const pitaAmp = amplitudoPitaSkalaEfektif(kekuatanZoom);
  const presetMeta = getMotionPresetMeta(cfg.motion_preset || "dynamic");
  const effMotion: CameraMotionType = hasManualFraming || motionNone
    ? "static"
    : (cameraMotion as CameraMotionType) ||
      (isPunchIn ? "punch_in" : effArahZoom === "out" ? "zoom_out" : "zoom_in");
  const effMotionSpeed = Math.max(
    0.5,
    Math.min(1.5, Number(motionSpeed || presetMeta.speedScale || 1))
  );
  const isPanMotion =
    effMotion === "pan_left" ||
    effMotion === "pan_right" ||
    effMotion === "pan_up" ||
    effMotion === "pan_down";
  const isWhipSlide = !motionNone && normTrans === "whip_slide" && !hasManualFraming;
  const whipDir = slotIdx % 2 === 0 ? 1 : -1;

  if (modeBingkai === "blur") {
    const skala = Math.min(cfg.lebar / Math.max(1, infoVideo.lebar), cfg.tinggi / Math.max(1, infoVideo.tinggi));
    const fgW = Math.min(cfg.lebar, Math.max(2, Math.round((infoVideo.lebar * skala) / 2) * 2));
    const fgH = Math.min(cfg.tinggi, Math.max(2, Math.round((infoVideo.tinggi * skala) / 2) * 2));
    const blurZoomFrac =
      effMotion === "static" || hasManualFraming
        ? 0
        : pitaAmp != null
          ? pitaAmp
          : isPanMotion
            ? 0.08
            : Math.max(0.04, Math.min(0.14, kekuatanZoom || presetMeta.zoomRange[1] || 0.06));
    let fgChain: string;
    let manualBlurPos: string | null = null;
    if (hasManualFraming) {
      const fgZoomW = Math.max(2, Math.round((fgW * safeManualZoom) / 2) * 2);
      const fgZoomH = Math.max(2, Math.round((fgH * safeManualZoom) / 2) * 2);
      const panRoomX = Math.max(cfg.lebar * 0.45, Math.abs(fgZoomW - cfg.lebar));
      const panRoomY = Math.max(cfg.tinggi * 0.45, Math.abs(fgZoomH - cfg.tinggi));
      const blurDx = Math.round((cfg.lebar - fgZoomW) / 2 - (safeManualPanX - 0.5) * panRoomX);
      const blurDy = Math.round((cfg.tinggi - fgZoomH) / 2 - (safeManualPanY - 0.5) * panRoomY);
      manualBlurPos = `x=${blurDx}:y=${blurDy}`;
      fgChain = `[vfg]scale=${fgZoomW}:${fgZoomH}:flags=bilinear${colorFilter}[fg];`;
    } else if (wantDynamicRoiPush) {
      const roiMax = isPunchIn ? 0.22 : 0.16;
      const fgWZoom = Math.round((fgW * (1 + roiMax)) / 2) * 2;
      const fgHZoom = Math.round((fgH * (1 + roiMax)) / 2) * 2;
      const fgWStart = Math.round((fgWZoom / 1.04) / 2) * 2;
      const fgHStart = Math.round((fgHZoom / 1.04) / 2) * 2;
      const pushDur = Math.max(0.45, butuhDetik * 0.68).toFixed(2);
      const invEase = `pow(1-min(t/${pushDur}\\,1)\\,3)`;
      const punchCx = `max(0,min(iw-ow,iw*${effFocusX.toFixed(3)}-ow/2))`;
      const punchCy = `max(0,min(ih-oh,ih*${effFocusY.toFixed(3)}-oh/2))`;
      fgChain =
        `[vfg]scale=${fgWZoom}:${fgHZoom}:flags=bilinear,` +
        `crop='w=${fgW}+(${fgWStart}-${fgW})*${invEase}:h=${fgH}+(${fgHStart}-${fgH})*${invEase}:x=${punchCx}:y=${punchCy}',` +
        `scale=${fgW}:${fgH}:flags=bilinear${colorFilter}[fg];`;
    } else if (blurZoomFrac > 0) {
      const fgWZoom = Math.round((fgW * (1 + blurZoomFrac)) / 2) * 2;
      const fgHZoom = Math.round((fgH * (1 + blurZoomFrac)) / 2) * 2;
      const durSeg = Math.max(0.45, butuhDetik / effMotionSpeed).toFixed(2);
      const linT = `min(t/${durSeg}\\,1)`;
      if (isPanMotion) {
        const panXExpr =
          effMotion === "pan_left"
            ? `(iw-ow)*(0.85-0.70*${linT})`
            : effMotion === "pan_right"
              ? `(iw-ow)*(0.15+0.70*${linT})`
              : `(iw-ow)/2`;
        const panYExpr =
          effMotion === "pan_up"
            ? `(ih-oh)*(0.85-0.70*${linT})`
            : effMotion === "pan_down"
              ? `(ih-oh)*(0.15+0.70*${linT})`
              : `(ih-oh)/2`;
        fgChain =
          `[vfg]scale=${fgWZoom}:${fgHZoom}:flags=bilinear,` +
          `crop=${fgW}:${fgH}:'max(0,min(iw-ow,${panXExpr}))':'max(0,min(ih-oh,${panYExpr}))'${colorFilter}[fg];`;
      } else {
        const fExpr =
          effMotion === "zoom_out" || effMotion === "punch_out" ? `(${linT})` : `(1-(${linT}))`;
        fgChain =
          `[vfg]scale=${fgWZoom}:${fgHZoom}:flags=bilinear,` +
          `crop='w=${fgW}+(${fgWZoom}-${fgW})*${fExpr}:h=${fgH}+(${fgHZoom}-${fgH})*${fExpr}:x=(iw-ow)/2:y=(ih-oh)/2',` +
          `scale=${fgW}:${fgH}:flags=bilinear${colorFilter}[fg];`;
      }
    } else {
      fgChain = `[vfg]scale=${fgW}:${fgH}:flags=bilinear${colorFilter}[fg];`;
    }
    const overlayPos = manualBlurPos
      ? manualBlurPos
      : isWhipSlide
        ? `x='(W-w)/2+if(lt(t\\,0.14)\\,${whipDir}*(1-t/0.14)*${Math.round(cfg.lebar * 0.18)}\\,0)':y=(H-h)/2`
        : `x=(W-w)/2:y=(H-h)/2`;
    const blurProxyW = Math.max(120, Math.round(cfg.lebar / 4 / 2) * 2);
    const blurProxyH = Math.max(214, Math.round(cfg.tinggi / 4 / 2) * 2);
    const filterCmp =
      `${buildPrimaryInputGraph("v_base")};` +
      `[v_base]split=2[vbg][vfg];` +
      `[vbg]scale=${blurProxyW}:${blurProxyH}:force_original_aspect_ratio=increase:flags=fast_bilinear,crop=${blurProxyW}:${blurProxyH},boxblur=6:1,scale=${cfg.lebar}:${cfg.tinggi}:flags=fast_bilinear,eq=brightness=-0.06[bg];` +
      fgChain +
      `[bg][fg]overlay=${overlayPos}:shortest=1${transFilter},setsar=1,format=yuv420p[vout]`;

    await runEncodeWithFallback((e, pakaiHwaccel) => [
      "-y",
      ...(pakaiHwaccel ? keputusanDecodeSaja.inputArgs : e.hwaccelInputArgs),
      "-ss",
      effMulaiSumber.toFixed(3),
      ...batasInputArgs,
      "-i",
      fileVideo,
      ...overlayInputArgs(),
      "-an",
      "-filter_complex",
      grafDenganOverlay(filterCmp, e),
      "-map",
      "[vout]",
      "-frames:v",
      String(jumlahFrame),
      ...e.videoCodecArgs,
      outPath,
    ], codecDecodeSaja);
    return;
  }

  if (hasManualFraming) {
    const coverScale =
      Math.max(
        cfg.lebar / Math.max(1, infoVideo.lebar),
        cfg.tinggi / Math.max(1, infoVideo.tinggi)
      ) * safeManualZoom;
    const dw = Math.max(2, Math.round((infoVideo.lebar * coverScale) / 2) * 2);
    const dh = Math.max(2, Math.round((infoVideo.tinggi * coverScale) / 2) * 2);
    const maxShiftX = Math.max(0, dw - cfg.lebar);
    const maxShiftY = Math.max(0, dh - cfg.tinggi);
    const freeShiftX = Math.max(maxShiftX, dw < cfg.lebar ? cfg.lebar - dw : cfg.lebar * 0.35);
    const freeShiftY = Math.max(maxShiftY, dh < cfg.tinggi ? cfg.tinggi - dh : cfg.tinggi * 0.35);
    const dx = Math.round((cfg.lebar - dw) / 2 - (safeManualPanX - 0.5) * freeShiftX);
    const dy = Math.round((cfg.tinggi - dh) / 2 - (safeManualPanY - 0.5) * freeShiftY);
    const exposesEdges = dx > 0 || dy > 0 || dx + dw < cfg.lebar || dy + dh < cfg.tinggi;

    if (exposesEdges) {
      const blurProxyW = Math.max(120, Math.round(cfg.lebar / 4 / 2) * 2);
      const blurProxyH = Math.max(214, Math.round(cfg.tinggi / 4 / 2) * 2);
      const filterManualBlur =
        `${buildPrimaryInputGraph("v_base")};` +
        `[v_base]split=2[vbg][vfg];` +
        `[vbg]scale=${blurProxyW}:${blurProxyH}:force_original_aspect_ratio=increase:flags=fast_bilinear,crop=${blurProxyW}:${blurProxyH},boxblur=6:1,scale=${cfg.lebar}:${cfg.tinggi}:flags=fast_bilinear,eq=brightness=-0.06[bg];` +
        `[vfg]scale=${dw}:${dh}:flags=bilinear${colorFilter}[fg];` +
        `[bg][fg]overlay=x=${dx}:y=${dy}:shortest=1${transFilter},setsar=1,format=yuv420p[vout]`;
      await runEncodeWithFallback((e, pakaiHwaccel) => [
        "-y",
        ...(pakaiHwaccel ? keputusanDecodeSaja.inputArgs : e.hwaccelInputArgs),
        "-ss",
        effMulaiSumber.toFixed(3),
        ...batasInputArgs,
        "-i",
        fileVideo,
        ...overlayInputArgs(),
        "-an",
        "-filter_complex",
        overlaySeg
          ? grafDenganOverlay(filterManualBlur, e)
          : adaptFilterForEncoder(applyVignetteToGraph(filterManualBlur), e),
        "-map",
        "[vout]",
        "-frames:v",
        String(jumlahFrame),
        ...e.videoCodecArgs,
        outPath,
      ], codecDecodeSaja);
      return;
    }
  }

  const presetZoomMax = presetMeta.zoomRange[1] || 0.08;
  const hookZoom = isHook
    ? Math.max(0.06, Math.min(0.22, kekuatanZoom || cfg.zoom_hook || presetZoomMax || 0.14))
    : 0;
  const motionZoom =
    effMotion === "static"
      ? 0
      : isPanMotion
        ? Math.max(0.09, Math.min(0.16, kekuatanZoom || 0.11))
        : effMotion === "punch_in" || effMotion === "punch_out"
          ? Math.max(0.08, Math.min(0.22, presetMeta.punchAmp || 0.13))
          : !isHook && cfg.zoom_halus
            ? Math.max(0.03, Math.min(0.16, kekuatanZoom || presetZoomMax || cfg.zoom_maks || 0.08))
            : !isHook && butuhDetik >= 1.5
              ? Math.max(0.03, Math.min(0.12, presetZoomMax || 0.05))
              : hookZoom;
  const effZoom = hasManualFraming
    ? 0
    : isPunchIn
      ? 0.22
      : wantDynamicRoiPush
        ? Math.max(0.16, Math.min(0.22, kekuatanZoom || 0.16))
        : effMotion === "static"
          ? isWhipSlide
            ? 0.1
            : 0
          : pitaAmp != null
            ? pitaAmp
            : hookZoom > 0 && (effMotion === "zoom_in" || effMotion === "zoom_out" || effMotion === "punch_in" || effMotion === "punch_out")
            ? Math.max(hookZoom, motionZoom)
            : motionZoom > 0
              ? motionZoom
              : variasiUlang === "zoom_ketat"
                ? 0.14
                : isWhipSlide
                  ? 0.1
                  : 0;
  const w0 = effZoom > 0 ? Math.round((cfg.lebar * (1 + effZoom)) / 2) * 2 : cfg.lebar;
  const h0 = effZoom > 0 ? Math.round((cfg.tinggi * (1 + effZoom)) / 2) * 2 : cfg.tinggi;
  const scaleW = hasManualFraming ? Math.round((cfg.lebar * safeManualZoom) / 2) * 2 : w0;
  const scaleH = hasManualFraming ? Math.round((cfg.tinggi * safeManualZoom) / 2) * 2 : h0;
  const clampedCropPanX = Math.max(0, Math.min(1, safeManualPanX));
  const clampedCropPanY = Math.max(0, Math.min(1, safeManualPanY));

  const useSmartFocal = hasManualFraming || Boolean(brandFocusBox)
    ? true
    : isPunchIn || wantDynamicRoiPush
      ? Math.abs(effFocusX - 0.5) > 0.02 || Math.abs(effFocusY - 0.5) > 0.02
      : Math.abs(effFocusX - 0.5) > 0.05 || (Boolean(roiBox) && Math.abs(effFocusY - 0.5) > 0.08);
  const cropX = hasManualFraming
    ? `max(0,min(iw-ow,iw*${clampedCropPanX.toFixed(4)}-ow/2))`
    : useSmartFocal
      ? `max(0,min(iw-ow,iw*${effFocusX.toFixed(4)}-ow/2))`
      : `(iw-ow)/2`;
  const cropY = hasManualFraming
    ? `max(0,min(ih-oh,ih*${clampedCropPanY.toFixed(4)}-oh/2))`
    : useSmartFocal
      ? `max(0,min(ih-oh,ih*${effFocusY.toFixed(4)}-oh/2))`
      : `(ih-oh)/2`;

  const isFast720 = cfg.render_quality_preset === "cepat_720p" || cfg.lebar < 720;
  const scaleFlag = isFast720 ? "fast_bilinear" : "bilinear";
  const cropChainParts = [
    `scale=${scaleW}:${scaleH}:force_original_aspect_ratio=increase:flags=${scaleFlag}`,
    `crop=${w0}:${h0}:'${cropX}':'${cropY}'`,
    "setsar=1",
  ];
  const whipShiftExpr = isWhipSlide
    ? `+if(lt(t\\,0.14)\\,${whipDir}*(1-t/0.14)*(iw-ow)*0.45\\,0)`
    : "";
  if (!hasManualFraming) {
    if (wantDynamicRoiPush && effZoom > 0) {
      const wStart = Math.max(cfg.lebar, Math.round((w0 / 1.04) / 2) * 2);
      const hStart = Math.max(cfg.tinggi, Math.round((h0 / 1.04) / 2) * 2);
      const pushDur = Math.max(0.45, butuhDetik * 0.68).toFixed(2);
      const invEase = `pow(1-min(t/${pushDur}\\,1)\\,3)`;
      const roiFocusXExpr = `max(0,min(iw-ow,iw*${effFocusX.toFixed(4)}-ow/2${whipShiftExpr}))`;
      const roiFocusYExpr = `max(0,min(ih-oh,ih*${effFocusY.toFixed(4)}-oh/2))`;
      cropChainParts.push(
        `crop='w=${cfg.lebar}+(${wStart}-${cfg.lebar})*${invEase}:h=${cfg.tinggi}+(${hStart}-${cfg.tinggi})*${invEase}:x=${roiFocusXExpr}:y=${roiFocusYExpr}'`,
        `scale=${cfg.lebar}:${cfg.tinggi}:flags=${scaleFlag}`
      );
    } else if (isPanMotion && effZoom > 0) {
      const durPan = Math.max(0.45, butuhDetik / effMotionSpeed).toFixed(2);
      const linT = `min(t/${durPan}\\,1)`;
      const panXBase =
        effMotion === "pan_left"
          ? `(iw-ow)*(0.86-0.72*${linT})`
          : effMotion === "pan_right"
            ? `(iw-ow)*(0.14+0.72*${linT})`
            : `(iw-ow)/2`;
      const panYBase =
        effMotion === "pan_up"
          ? `(ih-oh)*(0.84-0.68*${linT})`
          : effMotion === "pan_down"
            ? `(ih-oh)*(0.16+0.68*${linT})`
            : `(ih-oh)/2`;
      cropChainParts.push(
        `crop=${cfg.lebar}:${cfg.tinggi}:'max(0,min(iw-ow,${panXBase}${whipShiftExpr}))':'max(0,min(ih-oh,${panYBase}))'`
      );
    } else if ((isHook || effMotion === "punch_in" || effMotion === "punch_out") && effZoom > 0) {
      const durSnap = Math.min(0.42, Math.max(0.18, butuhDetik * 0.35 / effMotionSpeed));
      const easeOut = `1-pow(1-min(t/${durSnap.toFixed(2)}\\,1)\\,3)`;
      const isOut = effMotion === "punch_out" || effMotion === "zoom_out" || (effMotion !== "punch_in" && effArahZoom === "out");
      const factorExpr = isOut ? `(${easeOut})` : `(1-(${easeOut}))`;
      cropChainParts.push(
        `crop='w=${cfg.lebar}+(${w0}-${cfg.lebar})*${factorExpr}:h=${cfg.tinggi}+(${h0}-${cfg.tinggi})*${factorExpr}:x=max(0,min(iw-ow,(iw-ow)/2${whipShiftExpr})):y=(ih-oh)/2'`,
        `scale=${cfg.lebar}:${cfg.tinggi}:flags=${scaleFlag}`
      );
    } else if (effZoom > 0 && effMotion !== "static" && (!isFast720 || isBuktiSlot || cfg.motion_preset !== "minimal")) {
      const durSeg = Math.max(0.45, butuhDetik / effMotionSpeed).toFixed(2);
      const linT = `min(t/${durSeg}\\,1)`;
      const factorExpr = effMotion === "zoom_out" || effArahZoom === "out" ? `(${linT})` : `(1-(${linT}))`;
      cropChainParts.push(
        `crop='w=${cfg.lebar}+(${w0}-${cfg.lebar})*${factorExpr}:h=${cfg.tinggi}+(${h0}-${cfg.tinggi})*${factorExpr}:x=max(0,min(iw-ow,(iw-ow)/2${whipShiftExpr})):y=(ih-oh)/2'`,
        `scale=${cfg.lebar}:${cfg.tinggi}:flags=${scaleFlag}`
      );
    } else if (effZoom > 0) {
      cropChainParts.push(
        `crop=${cfg.lebar}:${cfg.tinggi}:'max(0,min(iw-ow,(iw-ow)/2${whipShiftExpr}))':'(ih-oh)/2'`
      );
    }
  }
  if (colorFilter) cropChainParts.push(colorFilter.replace(/^,/, ""));
  if (transFilter) cropChainParts.push(transFilter.replace(/^,/, ""));
  cropChainParts.push("setsar=1", "format=yuv420p");
  // Crop animasi (zoom/pan/punch/whip) memakai ekspresi waktu: graf kompleks,
  // tidak eligible decode/scale GPU.
  const grafCropAnimasi =
    isWhipSlide || cropChainParts.some((p) => p.includes("min(t/") || p.includes("lt(t"));

  if (batasRender.perluLoopMajuDarurat) {
    const filterLoopCrop =
      `${buildPrimaryInputGraph("v_base")};` +
      `[v_base]${cropChainParts.join(",")}[vout]`;
    await runEncodeWithFallback((e, pakaiHwaccel) => [
      "-y",
      ...(pakaiHwaccel ? keputusanDecodeSaja.inputArgs : e.hwaccelInputArgs),
      "-ss",
      effMulaiSumber.toFixed(3),
      ...batasInputArgs,
      "-i",
      fileVideo,
      ...overlayInputArgs(),
      "-an",
      "-filter_complex",
      overlaySeg
        ? grafDenganOverlay(filterLoopCrop, e)
        : adaptFilterForEncoder(applyVignetteToGraph(filterLoopCrop), e),
      "-map",
      "[vout]",
      "-frames:v",
      String(jumlahFrame),
      ...e.videoCodecArgs,
      outPath,
    ], codecDecodeSaja);
    return;
  }

  const vfParts = [
    `${hdrPrefix}${slowmo}fps=${cfg.fps}`,
    ...cropChainParts,
  ];
  const vf = vfParts.join(",");

  // Decode + scale GPU hanya untuk graf sederhana tanpa overlay di potongan
  // ini (jalur lama intermediate / copy tanpa overlay). Satu-encode dengan
  // overlay, HDR, warna, transisi, crop animasi, dan slowmo interpolasi
  // tetap CPU. Kegagalan proses GPU jatuh ke CPU per potongan di
  // runEncodeWithFallback dengan encoder/bitrate yang sama.
  const slowmoSederhana = slowmo === "" || /^setpts=PTS[/\*][\d.]+,$/.test(slowmo);
  const keputusanHw = putuskanHwaccelPotongan({
    hwCodec: enc.hwCodec ?? null,
    isHardware: Boolean(enc.isHardware),
    adaOverlay: Boolean(overlaySeg),
    hdr: Boolean(hdrPrefix) || Boolean(infoVideo.is_hdr),
    blur: false,
    pipAtauSplit: false,
    grafKompleks:
      grafCropAnimasi || Boolean(colorFilter) || Boolean(transFilter) || !slowmoSederhana,
    codecSumber: String(
      (infoVideo as unknown as Record<string, unknown>).codec_name || ""
    ),
    bitDepth: Number(infoVideo.bit_depth || 8),
    pixFmt: String(infoVideo.pix_fmt || ""),
    filterScaleTersedia:
      enc.hwCodec === "videotoolbox"
        ? caps.hasScaleVt
        : enc.hwCodec === "nvenc"
          ? caps.hasScaleCuda
          : enc.hwCodec === "vaapi"
            ? caps.hasScaleVaapi
            : undefined,
  });
  const bangunVfGpu = (): string => {
    // Dimensi "cover" yang sama seperti scale force_original_aspect_ratio=
    // increase pada jalur CPU, dihitung dari dimensi sumber yang terdeteksi.
    const iw = Math.max(2, Number(infoVideo.lebar || scaleW));
    const ih = Math.max(2, Number(infoVideo.tinggi || scaleH));
    const faktorCover = Math.max(scaleW / iw, scaleH / ih);
    const coverW = Math.max(scaleW, Math.ceil((iw * faktorCover) / 2) * 2);
    const coverH = Math.max(scaleH, Math.ceil((ih * faktorCover) / 2) * 2);
    return [
      `${slowmo}fps=${cfg.fps}`,
      `${keputusanHw.filterScale}=${coverW}:${coverH}`,
      "hwdownload",
      "format=nv12",
      // Sisa rantai CPU yang sama (crop statis, setsar, format akhir).
      ...cropChainParts.slice(1),
    ].join(",");
  };

  await runEncodeWithFallback(
    (e, pakaiHwaccel) =>
      overlaySeg
        ? [
            "-y",
            ...(pakaiHwaccel ? keputusanDecodeSaja.inputArgs : e.hwaccelInputArgs),
            "-ss",
            effMulaiSumber.toFixed(3),
            ...batasInputArgs,
            "-i",
            fileVideo,
            ...overlayInputArgs(),
            "-an",
            "-filter_complex",
            grafDenganOverlay(`[0:v]${vf}[vout]`, e),
            "-map",
            "[vout]",
            "-frames:v",
            String(jumlahFrame),
            ...e.videoCodecArgs,
            outPath,
          ]
        : vigMaskPath
          ? [
              "-y",
              ...(pakaiHwaccel ? keputusanDecodeSaja.inputArgs : e.hwaccelInputArgs),
              "-ss",
              effMulaiSumber.toFixed(3),
              ...batasInputArgs,
              "-i",
              fileVideo,
              "-an",
              "-filter_complex",
              adaptFilterForEncoder(applyVignetteToGraph(`[0:v]${vf}[vout]`), e),
              "-map",
              "[vout]",
              "-frames:v",
              String(jumlahFrame),
              ...e.videoCodecArgs,
              outPath,
            ]
          : [
              "-y",
              ...(pakaiHwaccel
                ? keputusanHw.pakai
                  ? keputusanHw.inputArgs
                  : keputusanDecodeSaja.inputArgs
                : e.hwaccelInputArgs),
              "-ss",
              effMulaiSumber.toFixed(3),
              ...batasInputArgs,
              "-i",
              fileVideo,
              "-an",
              "-vf",
              adaptFilterForEncoder(
                pakaiHwaccel && keputusanHw.pakai ? bangunVfGpu() : vf,
                e
              ),
              "-frames:v",
              String(jumlahFrame),
              ...e.videoCodecArgs,
              outPath,
            ],
    !vigMaskPath && (keputusanHw.pakai || keputusanDecodeSaja.pakai)
      ? enc.hwCodec ?? null
      : vigMaskPath && keputusanDecodeSaja.pakai
        ? enc.hwCodec ?? null
        : null
  );
  } catch (segErr: any) {
    // Pada jalur satu-encode, kegagalan tidak boleh ditelan filter aman
    // tanpa overlay; lempar agar rakitan jatuh ke jalur lama secara utuh.
    if (overlaySeg) throw segErr;
    console.warn(`[edl] Segmen ${slotIdx} memakai filter aman cadangan:`, segErr?.message || segErr);
    await runSafeSegmentFallback();
  }

  if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 512) {
    if (overlaySeg) {
      throw new Error(`Potongan ${slotIdx} jalur satu-encode kosong/gagal ditulis.`);
    }
    await runSafeSegmentFallback();
  }
}

function pilihTitikSfxTransisi(
  slots: Rencana["slot"],
  jumlahVariasi: number,
  cfg: KonfigurasiData
): Array<{ waktu: number; sfxIdx: number; volume: number; timingMode: "apex_locked" | "j_cut_anticipation" }> {
  const titik: Array<{
    waktu: number;
    sfxIdx: number;
    volume: number;
    timingMode: "apex_locked" | "j_cut_anticipation";
  }> = [];
  let hitungPadat = 0;
  for (let i = 1; i < slots.length; i++) {
    const sCur = slots[i];
    const sPrev = slots[i - 1];
    // Continuous multi-sentence visual hold: no SFX whoosh cut inside the same EditorialShot
    if (sCur.hold_with_prev) continue;
    const roleShift = Boolean(
      (sCur.segmen_indeks != null &&
        sPrev.segmen_indeks != null &&
        sCur.segmen_indeks !== sPrev.segmen_indeks) ||
        (sCur.peran_alur && sPrev.peran_alur && sCur.peran_alur !== sPrev.peran_alur)
    );
    const isApexMoment = Boolean(sCur.apex_terdeteksi) && (roleShift || sCur.status_bukti === "kuat");
    const isPadat = Boolean(sCur.padat || sPrev.padat || Number(sCur.durasi) < 1.8);
    const isOpeningCut =
      i === 1 &&
      (sPrev.fase_pacing === "opening" ||
        sCur.fase_pacing === "opening" ||
        sCur.peran_alur === "Hook");

    // Semantic SFX: highlight key shifts, opening impact, or apex proofs; skip repetitive rapid filler cuts
    if (isPadat && !roleShift && !isOpeningCut && !isApexMoment) {
      hitungPadat++;
      if (cfg.sfx_padat_interval > 1 && hitungPadat % cfg.sfx_padat_interval !== 0) {
        continue;
      }
      if (hitungPadat % 2 === 1) continue;
    } else {
      hitungPadat = 0;
    }

    let vol: number;
    if (roleShift || isApexMoment) {
      vol = Math.min(0.65, cfg.volume_sfx_transisi * (isApexMoment ? 1.12 : 1.05));
    } else if (isPadat) {
      vol = cfg.volume_sfx_transisi * cfg.sfx_padat_skala_volume;
    } else {
      vol = cfg.volume_sfx_transisi;
    }
    if (isOpeningCut) {
      vol = Math.min(0.65, vol * 1.22);
    }

    const sfxTiming = resolveApexOrJCutSfxTiming({
      cutTime: Number(sCur.mulai || 0),
      slotDur: Number(sCur.durasi || 1.5),
      sumberMulai: Number(sCur.sumber_mulai || 0),
      sumberDurasi: Number(sCur.sumber_durasi || sCur.durasi || 1.5),
      faktorSlowmo: Number(sCur.faktor_slowmo || 1),
      apexPeakT: sCur.apex_peak_t ?? null,
      apexStart: sCur.apex_start ?? null,
      transitionIn: sCur.transition_in ?? null,
      contrastRole: sCur.contrast_role ?? null,
      isOpeningCut,
      sfxAdvanceSec: Number(cfg.sfx_maju ?? 0.08),
    });

    titik.push({
      waktu: sfxTiming.timeSec,
      sfxIdx: titik.length % Math.max(1, jumlahVariasi),
      volume: Number(vol.toFixed(4)),
      timingMode: sfxTiming.mode,
    });
  }
  return titik;
}

export interface TitikSfxKataKunci {
  waktu: number;
  volume: number;
  sumber: "proof_callout" | "kata_bukti";
}

/**
 * SFX kata kunci Gelombang 5: pop/ting pelan (0.18–0.25) pada awal
 * proof_callouts dan/atau kata bukti pertama per slot. Deterministik,
 * maks 6 titik, jeda minimum 1.2 dtk antar titik, hormati sfx_aktif dan
 * kill-switch KATAKLIP_RETENTION_FX=0 (retentionFx=false).
 */
export function pilihTitikSfxKataKunci(params: {
  proofCallouts?: Array<{ mulai: number; akhir?: number; teks?: string; peran?: string }> | null;
  slots?: Rencana["slot"];
  durTotalVideo: number;
  sfxAktif?: boolean;
  retentionFx?: boolean;
  maksTitik?: number;
  jedaMinDetik?: number;
}): TitikSfxKataKunci[] {
  if (params.sfxAktif === false || params.retentionFx === false) return [];
  const durTotal = Number(params.durTotalVideo || 0);
  if (!(durTotal > 1)) return [];
  const maks = Math.max(0, Math.min(12, params.maksTitik ?? 6));
  const jedaMin = Math.max(0, params.jedaMinDetik ?? 1.2);
  const kandidat: TitikSfxKataKunci[] = [];

  for (const pc of params.proofCallouts || []) {
    const waktu = Number(pc?.mulai);
    if (Number.isFinite(waktu)) {
      kandidat.push({ waktu, volume: 0.22, sumber: "proof_callout" });
    }
  }

  const normalKata = (teks: string): string =>
    teks.toLowerCase().replace(/[^a-z0-9]+/g, "");
  for (const slot of params.slots || []) {
    const label = (slot.label_bukti || []).filter(Boolean);
    const peranBukti = /bukti|proof|detail|hasil/i.test(String(slot.peran_alur || ""));
    if (label.length === 0 && !peranBukti) continue;
    const kata = Array.isArray(slot.kata) ? slot.kata : [];
    const tokenLabel = new Set(
      label.flatMap((lb) => String(lb).split(/[_\s-]+/)).map(normalKata).filter(Boolean)
    );
    const kataBukti =
      kata.find((k) => tokenLabel.has(normalKata(String(k.kata || "")))) || kata[0];
    const waktu = kataBukti
      ? Number(kataBukti.mulai)
      : Number(slot.mulai || 0) + 0.05;
    if (Number.isFinite(waktu)) {
      kandidat.push({ waktu, volume: 0.19, sumber: "kata_bukti" });
    }
  }

  // Urut waktu; proof_callout menang pada waktu yang sama. Greedy jeda
  // minimum + cap agar SFX tidak menumpuk/masking VO.
  kandidat.sort(
    (a, b) =>
      a.waktu - b.waktu ||
      (a.sumber === b.sumber ? 0 : a.sumber === "proof_callout" ? -1 : 1)
  );
  const hasil: TitikSfxKataKunci[] = [];
  for (const k of kandidat) {
    if (hasil.length >= maks) break;
    if (k.waktu < 0.4 || k.waktu > durTotal - 0.25) continue;
    const terakhir = hasil[hasil.length - 1];
    if (terakhir && k.waktu - terakhir.waktu < jedaMin) continue;
    hasil.push({
      waktu: Number(k.waktu.toFixed(3)),
      volume: Math.max(0.18, Math.min(0.25, k.volume)),
      sumber: k.sumber,
    });
  }
  return hasil;
}

/**
 * Ducking BGM deterministik di bawah jendela SFX kata kunci: rantai
 * `volume=0.6:enable='between(...)'` yang ditempel ke rantai volume BGM
 * yang sudah ada (graf audio yang sama, tanpa pass tambahan).
 */
export function bangunDuckBgmSfxKataKunci(titik: TitikSfxKataKunci[]): string {
  return (titik || [])
    .map((t) => {
      const a = Math.max(0, t.waktu - 0.02);
      const b = t.waktu + 0.3;
      return `,volume=0.600:enable='between(t,${a.toFixed(3)},${b.toFixed(3)})'`;
    })
    .join("");
}

/**
 * Jadwal riser: berakhir tepat di climax (mulai = climax - durasi file),
 * bukan mulai terlalu awal lalu hening. File lebih panjang dari sisa
 * waktu di-trim dari depan agar tetap berakhir di climax.
 */
export function hitungJadwalRiser(
  waktuClimax: number,
  durasiFileRiser: number
): { mulai: number; trimMulai: number } {
  const climax = Math.max(0, Number(waktuClimax || 0));
  const dur = Math.max(0.1, Math.min(4, Number(durasiFileRiser) || 0.65));
  const lead = Math.min(dur, climax);
  return {
    mulai: Number(Math.max(0, climax - lead).toFixed(3)),
    trimMulai: Number(Math.max(0, dur - lead).toFixed(3)),
  };
}

/** Volume sfx_awal efektif: default lama 0.9 rawan masking VO, cap 0.3. */
export function volumeSfxAwalEfektif(volumeCfg?: number | null): number {
  const v = Number(volumeCfg);
  if (!Number.isFinite(v) || v <= 0) return 0.3;
  return Number(Math.min(v, 0.3).toFixed(3));
}

/**
 * Amplitudo pita skala planner yang harus dihormati persis render
 * (lebar <=0.045, ketat >=0.115); amplitudo netral lama -> null (rumus
 * lama pan/punch/hook tetap berlaku).
 */
export function amplitudoPitaSkalaEfektif(kekuatanZoom?: number | null): number | null {
  const k = Number(kekuatanZoom);
  if (!Number.isFinite(k) || k <= 0) return null;
  if (k <= 0.045 || k >= 0.115) return Math.max(0.01, Math.min(0.2, k));
  return null;
}

export function bangunKurvaEnvelopeBgm(
  slots: Rencana["slot"],
  durTotalVideo: number,
  baseVol: number,
  ctaMulai?: number | null,
  ctaAktif?: boolean
): string {
  const parts: string[] = [`volume=${baseVol.toFixed(4)}`];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const st = Math.max(0, Number(s.mulai || 0));
    const en = Math.min(durTotalVideo, Number(s.akhir || 0));
    if (en - st < 0.25) continue;
    const energy = typeof s.energy_score === "number" ? s.energy_score : 6;
    const isCalm =
      energy <= 4 || s.emotion_tone === "intim" || s.emotion_tone === "reflektif";
    const isClimax =
      s.contrast_role === "climax_payoff" ||
      (energy >= 8 && s.contrast_role !== "setup");
    const mult = isCalm ? 0.76 : isClimax ? 1.14 : 1.0;
    if (Math.abs(mult - 1.0) >= 0.05) {
      parts.push(`volume=${mult.toFixed(3)}:enable='between(t,${st.toFixed(3)},${en.toFixed(3)})'`);
    }
    if (
      i > 0 &&
      (s.contrast_role === "climax_payoff" || s.contrast_role === "reversal") &&
      slots[i - 1].contrast_role !== s.contrast_role &&
      st > 0.35
    ) {
      const dA = Math.max(0, st - 0.22);
      const dB = Math.min(durTotalVideo, st + 0.04);
      if (dB > dA + 0.04) {
        parts.push(`volume=0.45:enable='between(t,${dA.toFixed(3)},${dB.toFixed(3)})'`);
      }
    }
  }
  if (ctaAktif && ctaMulai != null) {
    const dipStart = Math.max(0, Number(ctaMulai) - 0.18);
    const dipEnd = Math.min(durTotalVideo, Number(ctaMulai) + 0.08);
    if (dipEnd > dipStart + 0.05 && dipStart > 0.2) {
      parts.push(`volume=0.55:enable='between(t,${dipStart.toFixed(3)},${dipEnd.toFixed(3)})'`);
    }
  }
  return parts.join(",");
}

export interface ScheduledDiegeticClip {
  slotIdx: number;
  videoPath: string;
  srcStart: number;
  srcDur: number;
  outStart: number;
  outDur: number;
  fadeIn: number;
  fadeOut: number;
  gain: number;
  asmrWindows?: SelectiveDiegeticWindow[];
}

export function bangunJadwalAudioJL(
  slots: Rencana["slot"],
  cfg: KonfigurasiData,
  durTotalVideo: number
): ScheduledDiegeticClip[] {
  if (cfg.diegetic_audio_aktif === false || cfg.bisukan_audio_footage) return [];
  const voSilences = extractVoSilenceWindowsFromSlots(slots, durTotalVideo, 0.11);
  const items: ScheduledDiegeticClip[] = [];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s.diegetic_audio_aktif || !s.video_path) continue;
    const rawLead =
      i > 0 && cfg.j_l_cut_aktif !== false && s.transition_in === "j_cut"
        ? Math.min(0.32, Math.max(0, Number(s.j_cut_lead_sec ?? 0.25)))
        : 0;
    const rawTail =
      i + 1 < slots.length && cfg.j_l_cut_aktif !== false && s.transition_in === "l_cut"
        ? Math.min(0.35, Math.max(0, Number(s.l_cut_tail_sec ?? 0.3)))
        : 0;
    const availLead = Math.min(rawLead, Math.max(0, Number(s.sumber_mulai || 0)), Math.max(0, Number(s.mulai || 0)));
    const srcStart = Number(Math.max(0, Number(s.sumber_mulai || 0) - availLead).toFixed(3));
    const outStart = Number(Math.max(0, Number(s.mulai || 0) - availLead).toFixed(3));
    const baseDur = Math.max(0.25, Number(s.durasi || 0));
    const outDur = Number(
      Math.min(Math.max(0.2, durTotalVideo - outStart), baseDur + availLead + rawTail).toFixed(3)
    );
    const srcDur = Number(Math.max(0.25, outDur / Math.max(1, Number(s.faktor_slowmo || 1))).toFixed(3));
    if (outDur < 0.25) continue;

    const baseGain = Number(
      Math.max(0.05, Math.min(0.28, Number(s.diegetic_gain ?? cfg.diegetic_audio_volume ?? 0.2))).toFixed(3)
    );
    const asmrWindows = computeSelectiveDiegeticWindows({
      slotOutStart: Number(s.mulai || 0),
      slotOutEnd: Number(s.mulai || 0) + baseDur,
      sumberMulai: Number(s.sumber_mulai || 0),
      sumberDurasi: Number(s.sumber_durasi || baseDur),
      faktorSlowmo: Number(s.faktor_slowmo || 1),
      apexStart: s.apex_start ?? null,
      apexEnd: s.apex_end ?? null,
      apexPeakT: s.apex_peak_t ?? null,
      apexTerdeteksi: Boolean(s.apex_terdeteksi),
      baseDiegeticGain: baseGain,
      voSilences,
      hasVo: true,
    });

    items.push({
      slotIdx: i,
      videoPath: s.video_path,
      srcStart,
      srcDur,
      outStart,
      outDur,
      fadeIn: Number(Math.min(0.22, outDur * 0.24).toFixed(3)),
      fadeOut: Number(Math.min(0.26, outDur * 0.26).toFixed(3)),
      gain: baseGain,
      asmrWindows,
    });
    if (items.length >= 6) break;
  }
  return items;
}

export function buildFastBatchAudioFilter(opts?: {
  isSeamlessLoop?: boolean;
  durTotalVideo?: number;
}): string {
  const loopFade =
    opts?.isSeamlessLoop && opts?.durTotalVideo
      ? `,afade=t=in:st=0:d=0.06,afade=t=out:st=${Math.max(0.2, opts.durTotalVideo - 0.12).toFixed(3)}:d=0.12`
      : "";
  return `dynaudnorm=f=150:g=15${loopFade},alimiter=limit=0.95`;
}

function resolveSegmentCacheDir(folderProyek: string): string {
  const folderAbs = path.resolve(folderProyek);
  const parent = path.dirname(folderAbs);
  if (path.basename(parent) === "videos") {
    return path.join(path.dirname(parent), "_shared_cache", "potongan");
  }
  return path.join(folderAbs, "_cache", "potongan");
}

function computeSafeSubConcurrency(requestedWorkers: number): number {
  const freeMemGb = memoriTersediaGb();
  const req = Math.max(1, Math.min(4, Math.round(requestedWorkers || 2)));
  if (freeMemGb < 1.8) return 1;
  if (freeMemGb < 3.5) return Math.min(2, req);
  return Math.max(2, req);
}

function resolveFinalCacheDir(folderProyek: string): string {
  const folderAbs = path.resolve(folderProyek);
  const parent = path.dirname(folderAbs);
  if (path.basename(parent) === "videos") {
    return path.join(path.dirname(parent), "_shared_cache", "final");
  }
  return path.join(folderAbs, "_cache", "final");
}

/** Naikkan bila graf filter/assembly berubah agar cache final lama tidak basi. */
export const VERSI_RENDER_CACHE_FINAL = "g21-rombak-pakem-2";

/**
 * Kunci cache render final dari semua input berpengaruh. Mengembalikan null
 * bila cache dimatikan (cfg/env) atau aset wajib hilang — render biasa tetap
 * berjalan dan akan melaporkan error asetnya sendiri.
 */
async function hitungKunciCacheFinalRender(params: {
  rencana: Rencana;
  folderProyek: string;
  cfg: KonfigurasiData;
  overlayInfo: OverlayInfo;
  namaProyek: string;
  bgmOverride?: string | null;
  paksaLama?: boolean;
  skipTwoPassLoudnorm?: boolean;
}): Promise<{ kunci: string; cacheDir: string; encoderLabel: string } | null> {
  const { rencana, folderProyek, cfg, overlayInfo, namaProyek } = params;
  if (!cfg.gunakan_cache || cacheFinalDinonaktifkanDariEnv()) return null;
  const cacheDir = resolveFinalCacheDir(folderProyek);
  const enc = await pilihEncoderVideo(cfg, 1);

  const gantiPathAset = new Map<string, string>();
  const hashPerPath = new Map<string, string>();
  const hashAsetFile = (rawPath: string): string => {
    const abs = path.resolve(rawPath);
    let h = hashPerPath.get(abs);
    if (!h) {
      h = computeFileContentSha256(abs, cacheDir);
      hashPerPath.set(abs, h);
    }
    gantiPathAset.set(rawPath, `sha256:${h}`);
    gantiPathAset.set(abs, `sha256:${h}`);
    return h;
  };

  // Footage slot wajib ada; kandidat PiP/video sumber boleh hilang (render
  // melewatinya), jadi ketiadaannya dicatat sebagai penanda eksplisit.
  const hashFootage = new Set<string>();
  for (const s of rencana.slot) {
    if (!fs.existsSync(path.resolve(s.video_path))) return null;
    hashFootage.add(hashAsetFile(s.video_path));
    for (const alt of s.kandidat_alternatif || []) {
      if (alt.video_path && fs.existsSync(path.resolve(alt.video_path))) {
        hashFootage.add(hashAsetFile(alt.video_path));
      } else if (alt.video_path) {
        gantiPathAset.set(alt.video_path, `missing:${path.basename(alt.video_path)}`);
        gantiPathAset.set(
          path.resolve(alt.video_path),
          `missing:${path.basename(alt.video_path)}`
        );
      }
    }
  }
  for (const v of rencana.video_sumber || []) {
    if (v.path && fs.existsSync(path.resolve(v.path))) {
      hashFootage.add(hashAsetFile(v.path));
    } else if (v.path) {
      gantiPathAset.set(v.path, `missing:${path.basename(v.path)}`);
      gantiPathAset.set(path.resolve(v.path), `missing:${path.basename(v.path)}`);
    }
  }

  if (!fs.existsSync(path.resolve(rencana.audio))) return null;
  const hashAudio = hashAsetFile(rencana.audio);

  // BGM ter-resolve persis seperti jalur render di bawah.
  let bgmPath =
    cfg.bgm_aktif === false
      ? null
      : params.bgmOverride ||
        overlayInfo.bgm_file ||
        cariBgm(folderProyek, cfg, null, {
          seed: cfg.anti_duplikat_seed || namaProyek,
        });
  if (bgmPath && !fs.existsSync(bgmPath)) bgmPath = null;
  const hashBgm = bgmPath ? hashAsetFile(bgmPath) : null;
  if (overlayInfo.bgm_file && !bgmPath) {
    gantiPathAset.set(overlayInfo.bgm_file, "missing:bgm");
  }

  // SFX yang benar-benar dipakai mix audio (hanya bila aktif). File yang
  // belum ada akan dibuat deterministik saat render; run berikutnya hash-nya
  // ikut dan kunci stabil sesudah itu.
  const hashSfx: Record<string, string | null> = {};
  const hashSfxTransisi: string[] = [];
  if (cfg.sfx_aktif !== false) {
    for (const nama of [
      "sfx_awal",
      "sfx_ketik",
      "sfx_ting",
      "sfx_hook_pop",
      "sfx_cta_whoosh",
      "sfx_cta_click",
      "sfx_cta_sparkle",
      "sfx_riser",
      "sfx_sub_drop",
    ]) {
      const p = cariSfx(nama, folderProyek, FOLDER_UTAMA);
      hashSfx[nama] = p ? hashAsetFile(p) : null;
    }
    const terlihat = new Set<string>();
    for (const dir of [folderProyek, FOLDER_SFX_DEFAULT, FOLDER_UTAMA]) {
      if (!dir || !fs.existsSync(dir)) continue;
      for (const nama of fs.readdirSync(dir).sort()) {
        const low = nama.toLowerCase();
        if (!low.startsWith("sfx_transisi")) continue;
        if (![".wav", ".mp3", ".m4a"].includes(path.extname(low))) continue;
        if (terlihat.has(low)) continue;
        terlihat.add(low);
        hashSfxTransisi.push(hashAsetFile(path.join(dir, nama)));
      }
    }
  }

  const envSatuEncode = String(process.env.KATAKLIP_RENDER_SATU_ENCODE || "")
    .trim()
    .toLowerCase();
  // Jumlah worker adaptif (RAM/CPU) hanya membagi thread encoder; tidak
  // mengubah kualitas/tampilan, jadi tidak boleh membatalkan cache final.
  const rencanaUntukKunci = {
    ...rencana,
    pengaturan: { ...(rencana.pengaturan || {}) },
  };
  delete rencanaUntukKunci.pengaturan.jumlah_worker_render;
  const cfgUntukKunci = { ...cfg } as Record<string, unknown>;
  delete cfgUntukKunci.jumlah_worker_render;

  const kunci = hitungKunciCacheFinal({
    versiRender: VERSI_RENDER_CACHE_FINAL,
    rencana: rencanaUntukKunci,
    cfg: cfgUntukKunci,
    hashAset: {
      audio_vo: hashAudio,
      bgm: hashBgm,
      footage: [...hashFootage].sort(),
      sfx: Object.entries(hashSfx).map(([k, v]) => `${k}=${v || "missing"}`),
      sfx_transisi: hashSfxTransisi,
    },
    gantiPathAset,
    encoderArgs: enc.videoCodecArgs,
    hwCodec: enc.hwCodec ?? null,
    opsiRender: {
      lebar: cfg.lebar,
      tinggi: cfg.tinggi,
      fps: cfg.fps,
      preset_kualitas: cfg.render_quality_preset || "",
      paksa_lama: Boolean(params.paksaLama),
      skip_two_pass_loudnorm: Boolean(params.skipTwoPassLoudnorm),
      env_satu_encode: envSatuEncode,
      env_retention_fx: retentionFxDinonaktifkanDariEnv() ? "off" : "on",
      hwaccel_env: hwaccelDinonaktifkanDariEnv() ? "cpu" : "auto",
    },
  });
  return { kunci, cacheDir, encoderLabel: enc.label };
}

/** Validasi file cache final utuh sebelum dipakai; gagal = render biasa. */
async function validasiFileCacheFinal(
  fileCache: string,
  cfg: KonfigurasiData,
  durTotalVideo: number,
  targetTotalFrames: number
): Promise<boolean> {
  try {
    if (!fs.existsSync(fileCache) || fs.statSync(fileCache).size < 1024) return false;
    const [info, dur] = await Promise.all([
      deteksiInfoVideo(fileCache),
      durasiFile(fileCache).catch(() => 0),
    ]);
    if (!info || info.lebar !== cfg.lebar || info.tinggi !== cfg.tinggi) return false;
    if (!(dur >= 0.1) || Math.abs(dur - durTotalVideo) > 0.4) return false;
    const { stdout } = await jalankanPerintah("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=nb_frames",
      "-of",
      "json",
      fileCache,
    ]);
    const nbFrames = Number(JSON.parse(stdout || "{}")?.streams?.[0]?.nb_frames || 0);
    const toleransiFrame = Math.max(2, Math.round(cfg.fps * 0.1));
    if (nbFrames > 0 && Math.abs(nbFrames - targetTotalFrames) > toleransiFrame) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function rakitDariRencana(
  params: Parameters<typeof rakitDariRencanaInternal>[0]
): ReturnType<typeof rakitDariRencanaInternal> {
  const endRenderActivity = beginRenderActivity();
  try {
    return await rakitDariRencanaInternal(params);
  } finally {
    endRenderActivity();
  }
}

async function rakitDariRencanaInternal(params: {
  rencana: Rencana;
  folderProyek: string;
  cfg: KonfigurasiData;
  output?: string | null;
  bgmOverride?: string | null;
  skipTwoPassLoudnorm?: boolean;
  onProgress?: (subPct: number, stepLabel: string) => void;
  /** Internal: paksa jalur lama (fallback dari jalur satu-encode). */
  paksaLama?: boolean;
}): Promise<{
  outputPath: string;
  cacheHit: number;
  totalPotongan: number;
  encodePasses: number;
  fastCopyAssembly: boolean;
  phaseTimingsMs: Record<string, number>;
  jalurRender: JalurRender;
  fallbackAlasan: string | null;
  cacheFinalHit: boolean;
  cacheFinalKey: string | null;
}> {
  const { rencana, folderProyek, cfg, output, bgmOverride, onProgress } = params;
  const phaseTimingsMs: Record<string, number> = {};
  let phaseMarkMs = Date.now();
  const markPhase = (stage: string) => {
    const now = Date.now();
    phaseTimingsMs[stage] = Math.max(0, now - phaseMarkMs);
    phaseMarkMs = now;
  };
  const namaProyek = rencana.proyek || path.basename(path.resolve(folderProyek));
  const outputAbs = pathOutputProyek(namaProyek, folderProyek, cfg.folder_output, output);
  const outputDir = path.dirname(outputAbs);
  fs.mkdirSync(outputDir, { recursive: true });
  const tmpOutputAbs = path.join(
    outputDir,
    `.tmp_${path.basename(outputAbs, ".mp4")}_${process.pid}_${Date.now()}.mp4`
  );
  const emitProg = (frac01: number, stepLabel: string) => {
    if (!onProgress) return;
    onProgress(Math.max(0, Math.min(100, Math.round(frac01 * 100))), stepLabel);
  };

  const folderTemp = path.join(folderProyek, "_temp");
  fs.rmSync(folderTemp, { recursive: true, force: true });
  fs.mkdirSync(folderTemp, { recursive: true });

  const slots = rencana.slot;
  const durAudio = Number(rencana.durasi_audio);
  const fileAudio = path.resolve(rencana.audio);
  const overlayInfo = rencana.overlay || hitungRencanaOverlay(null, slots, durAudio, cfg);
  const outroDetik = Number(overlayInfo.outro_detik || 0);
  const durTotalTarget = Math.max(
    durAudio + outroDetik,
    Number(overlayInfo.durasi_video_total || durAudio + outroDetik)
  );
  const targetTotalFrames = Math.max(
    slots.length,
    Math.ceil((durTotalTarget - 1e-6) * cfg.fps)
  );
  const durTotalVideo = Number((targetTotalFrames / cfg.fps).toFixed(6));

  // Cache render final: rencana+aset+preset+overlay+encoder identik ->
  // salin hasil akhir, lewati seluruh encode. Kegagalan apa pun di sini
  // (kunci, validasi, salin) jatuh ke render biasa.
  let cacheFinal: { kunci: string; cacheDir: string; encoderLabel: string } | null =
    null;
  const tCacheFinal0 = Date.now();
  try {
    cacheFinal = await hitungKunciCacheFinalRender({
      rencana,
      folderProyek,
      cfg,
      overlayInfo,
      namaProyek,
      bgmOverride,
      paksaLama: params.paksaLama,
      skipTwoPassLoudnorm: params.skipTwoPassLoudnorm,
    });
  } catch (cacheErr) {
    console.warn(
      "[edl] Kunci cache final gagal dihitung, render biasa:",
      (cacheErr as Error)?.message || cacheErr
    );
    cacheFinal = null;
  }
  if (cacheFinal) {
    const fileCache = pathFileCacheFinal(cacheFinal.cacheDir, cacheFinal.kunci);
    if (fs.existsSync(fileCache)) {
      const valid = await validasiFileCacheFinal(
        fileCache,
        cfg,
        durTotalVideo,
        targetTotalFrames
      );
      if (valid) {
        try {
          emitProg(0.5, "Hasil render identik ditemukan di cache final...");
          fs.copyFileSync(fileCache, tmpOutputAbs);
          try {
            fs.renameSync(tmpOutputAbs, outputAbs);
          } catch {
            fs.copyFileSync(tmpOutputAbs, outputAbs);
            try {
              fs.unlinkSync(tmpOutputAbs);
            } catch {
              // ignore temp cleanup error
            }
          }
          phaseTimingsMs.cache_final = Math.max(0, Date.now() - tCacheFinal0);
          emitProg(1, "Video akhir selesai (cache final)");
          return {
            outputPath: outputAbs,
            cacheHit: slots.length,
            totalPotongan: slots.length,
            encodePasses: 0,
            fastCopyAssembly: true,
            phaseTimingsMs,
            jalurRender: "cache_final",
            fallbackAlasan: null,
            cacheFinalHit: true,
            cacheFinalKey: cacheFinal.kunci,
          };
        } catch (copyErr) {
          console.warn(
            "[edl] Salin cache final gagal, render biasa:",
            (copyErr as Error)?.message || copyErr
          );
          try {
            if (fs.existsSync(tmpOutputAbs)) fs.unlinkSync(tmpOutputAbs);
          } catch {
            // ignore
          }
        }
      } else {
        console.warn("[edl] File cache final tidak valid, dibuang dan render biasa.");
        hapusHasilCacheFinal(cacheFinal.cacheDir, cacheFinal.kunci);
      }
    }
    phaseTimingsMs.cache_final = Math.max(0, Date.now() - tCacheFinal0);
    phaseMarkMs = Date.now();
  }

  const allowJlCut = slots.every((s) => s.stt_confidence_high !== false);
  const visualBounds = computeVisualCutBoundaries(slots, durTotalVideo, { allowJlCut });
  const slotFrameTargets: number[] = [];
  let prevCumFrames = 0;
  for (let i = 0; i < slots.length; i++) {
    const vbEnd = visualBounds[i]?.visualEnd ?? Number(slots[i].akhir);
    const cumFrames =
      i === slots.length - 1
        ? targetTotalFrames
        : Math.max(
            prevCumFrames + 1,
            Math.min(
              targetTotalFrames - (slots.length - 1 - i),
              Math.round(vbEnd * cfg.fps)
            )
          );
    slotFrameTargets.push(cumFrames - prevCumFrames);
    prevCumFrames = cumFrames;
  }

  // Untuk fallback otomatis: jalur yang terpilih & file cache potongan
  // satu-encode yang mungkin perlu dibuang bila jalur baru gagal.
  let jalurTerpilih: JalurRender | null = null;
  const daftarCacheSatuEncode: string[] = [];

  try {
    emitProg(0.02, "Memeriksa & menormalkan resolusi footage...");
    const uniqueSrcPaths = [...new Set(slots.map((s) => path.resolve(s.video_path)))];
    // Pemakaian per sumber: normalisasi penuh hanya bila menguntungkan
    // (banyak slot dari sumber sama), selain itu filter potongan menangani
    // sumber besar/fps tinggi langsung.
    const pemakaianSumber = new Map<
      string,
      { jumlahSlot: number; totalDurasiSlotDetik: number; durasiSumberDetik: number }
    >();
    slots.forEach((s, idx) => {
      const key = path.resolve(s.video_path);
      const cur = pemakaianSumber.get(key) || {
        jumlahSlot: 0,
        totalDurasiSlotDetik: 0,
        durasiSumberDetik: Number(
          (rencana.video_sumber || []).find(
            (v) => Number(v.id) === Number(s.video_id) || path.resolve(v.path) === key
          )?.durasi || 0
        ),
      };
      cur.jumlahSlot++;
      cur.totalDurasiSlotDetik += (slotFrameTargets[idx] || 0) / cfg.fps;
      pemakaianSumber.set(key, cur);
    });
    const sourceResolvedMap = new Map<string, { path: string; info: InfoVideo }>();
    let inspectedCount = 0;
    const inspectConcurrency = computeSafeSubConcurrency(Number(cfg.jumlah_worker_render || 2));
    // Gelombang 17: aset CTA (SVG->PNG) bebas dari inspeksi sumber;
    // mulai sekarang, hasilnya ditunggu sesudah inspeksi selesai.
    const janjiCtaAssets = overlayInfo.cta_aktif
      ? renderCtaOverlayAssets({ overlayInfo, cfg, folderTemp })
      : Promise.resolve(null);
    janjiCtaAssets.catch(() => {});
    const inspectFracs = new Map<string, number>();
    let lastNormProgAt = 0;
    const emitNormProg = (force = false) => {
      const now = Date.now();
      if (!force && now - lastNormProgAt < 350) return;
      lastNormProgAt = now;
      let sum = 0;
      for (const v of inspectFracs.values()) sum += v;
      const avg = sum / Math.max(1, uniqueSrcPaths.length);
      emitProg(
        0.02 + 0.08 * avg,
        `Menyiapkan sumber footage (${inspectedCount}/${uniqueSrcPaths.length})...`
      );
    };
    try {
      await jalankanParalelTerbatas(uniqueSrcPaths, inspectConcurrency, async (vp) => {
      const rawInfo = await deteksiInfoVideo(vp);
      const norm = await ensureNormalizedSourceForRender(
        vp,
        rawInfo,
        folderProyek,
        cfg,
        pemakaianSumber.get(vp),
        (frac) => {
          inspectFracs.set(vp, Math.max(inspectFracs.get(vp) || 0, Math.min(0.99, frac)));
          emitNormProg(false);
        }
      );
      sourceResolvedMap.set(vp, { path: norm.path, info: norm.info });
      inspectFracs.set(vp, 1);
      inspectedCount++;
      emitNormProg(true);
    });

    } catch (inspErr) {
      await janjiCtaAssets.catch(() => {});
      throw inspErr;
    }

    markPhase("normalisasi_sumber");
    const ctaAssets = await janjiCtaAssets;

    let assFilename: string | null = null;
    const hasProofAss = Boolean(
      overlayInfo.proof_callout_aktif && (overlayInfo.proof_callouts || []).length > 0
    );
    const hasCtaReasonAss = Boolean(
      !ctaAssets &&
        overlayInfo.cta_aktif &&
        overlayInfo.cta_alasan_aktif !== false &&
        overlayInfo.cta_alasan_text &&
        (overlayInfo.cta_gaya_visual || cfg.cta_gaya_visual) !== "pill_minimal"
    );
    if (
      overlayInfo.subtitle_aktif ||
      hasProofAss ||
      hasCtaReasonAss ||
      (overlayInfo.hook_aktif && overlayInfo.hook_text && cfg.hook_animasi_ketik)
    ) {
      const assPath = path.join(folderTemp, "subtitles.ass");
      const extraKeywords = [
        String(rencana.produk?.nama_produk || ""),
        ...(Array.isArray(rencana.produk?.daftar_bukti) ? rencana.produk.daftar_bukti : []),
        String(overlayInfo.promo_badge_text || ""),
      ].filter(Boolean);
      if (bangunFileAss(slots, cfg, assPath, overlayInfo, Boolean(ctaAssets), extraKeywords)) {
        assFilename = "subtitles.ass";
      }
    }

    const ctaCardInpIdxPre: number | null = ctaAssets ? 2 : null;
    const ctaShimmerInpIdxPre: number | null = ctaAssets?.shimmerPngPath ? 3 : null;
    const ctaCursorInpIdxPre: number | null = ctaAssets?.cursorPngPath
      ? ctaShimmerInpIdxPre != null
        ? 4
        : 3
      : null;

    const isSeamlessLoop = Boolean(cfg.seamless_loop || overlayInfo.seamless_loop);
    const { filterChain: overlayVf, outputLabel: vOutLbl } = bangunFilterOverlayVideo({
      overlayInfo,
      assFilename,
      cfg,
      ctaAssets,
      ctaCardInpIdx: ctaCardInpIdxPre,
      ctaShimmerInpIdx: ctaShimmerInpIdxPre,
      ctaCursorInpIdx: ctaCursorInpIdxPre,
    });
    // Pure hard cut policy: never insert fade=t=in/out black/alpha dips even when seamless_loop is active.
    const finalOverlayVf = overlayVf;
    const finalVOutLbl = vOutLbl;
    const willReencodeFinalVideo = Boolean(finalOverlayVf && finalVOutLbl);

    const folderCachePotongan = resolveSegmentCacheDir(folderProyek);
    if (cfg.gunakan_cache && cfg.cache_potongan) {
      fs.mkdirSync(folderCachePotongan, { recursive: true });
    }

    const caps = await deteksiKapabilitasFfmpeg();
    // Encode final adalah satu proses: activeWorkers=1 agar memakai semua core.
    const enc = await pilihEncoderVideo(cfg, 1);

    // Group consecutive held sentences (`hold_with_prev`) into single continuous EditorialShots
    // so FFmpeg decodes one uninterrupted source take with zero frame jump/splice across sentence boundaries.
    const editorialShots: Array<{
      firstIdx: number;
      slotIndices: number[];
      frames: number;
    }> = [];
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const prevShot = editorialShots[editorialShots.length - 1];
      const prevSlot = i > 0 ? slots[i - 1] : null;
      const canJoinPrev =
        Boolean(s.hold_with_prev) &&
        Boolean(prevShot) &&
        Boolean(prevSlot) &&
        path.resolve(prevSlot!.video_path) === path.resolve(s.video_path) &&
        (!s.visual_hold_group_id ||
          !prevSlot!.visual_hold_group_id ||
          s.visual_hold_group_id === prevSlot!.visual_hold_group_id);
      if (canJoinPrev && prevShot) {
        prevShot.slotIndices.push(i);
        prevShot.frames += slotFrameTargets[i];
      } else {
        editorialShots.push({
          firstIdx: i,
          slotIndices: [i],
          frames: slotFrameTargets[i],
        });
      }
    }

    const envSatuEncode = String(process.env.KATAKLIP_RENDER_SATU_ENCODE || "").trim().toLowerCase();
    const keputusanJalur = pilihJalurRender({
      adaOverlayFinal: willReencodeFinalVideo,
      jumlahSlot: slots.length,
      paksaLama: Boolean(params.paksaLama),
      nonaktifkanSatuEncode:
        envSatuEncode === "0" ||
        envSatuEncode === "false" ||
        (cfg as unknown as Record<string, unknown>).render_satu_encode === false,
    });
    let jalurRender: JalurRender = keputusanJalur.jalur;
    jalurTerpilih = jalurRender;
    const satuEncode = jalurRender === "satu_encode";
    // Identitas encoder final tanpa threads (threads dibagi antar-worker).
    const encoderKeySatuEncode = enc.videoCodecArgs
      .filter((arg, idx, arr) => arg !== "-threads" && arr[idx - 1] !== "-threads")
      .join(" ");

    // Spec overlay per editorial shot untuk jalur satu-encode.
    const overlaySpecs: Array<OverlayPotonganSpec | null> = editorialShots.map(() => null);
    if (satuEncode) {
      const assGlobalText = assFilename
        ? fs.readFileSync(path.join(folderTemp, assFilename), "utf8")
        : null;
      let ctaHash = "drawtext";
      if (ctaAssets) {
        const h = crypto.createHash("sha256");
        for (const png of [ctaAssets.cardPngPath, ctaAssets.shimmerPngPath, ctaAssets.cursorPngPath]) {
          if (png && fs.existsSync(png)) h.update(fs.readFileSync(png));
        }
        h.update(
          JSON.stringify([ctaAssets.x, ctaAssets.y, ctaAssets.width, ctaAssets.height, ctaAssets.dimBackdrop])
        );
        ctaHash = h.digest("hex");
      }
      let accFramesSpec = 0;
      editorialShots.forEach((shot, shotPos) => {
        const mulaiAbs = accFramesSpec / cfg.fps;
        const durasiPotongan = shot.frames / cfg.fps;
        accFramesSpec += shot.frames;
        const { overlay: overlayGeser, hookTampil, ctaTampil } = geserOverlayUntukPotongan(
          overlayInfo,
          mulaiAbs,
          durasiPotongan
        );
        const assPotonganText = assGlobalText
          ? pecahAssUntukPotongan(assGlobalText, mulaiAbs, mulaiAbs + durasiPotongan)
          : null;
        // ASS adalah sumber kebenaran hook animasi; tanpa event ASS pada
        // potongan ini jangan munculkan hook drawtext cadangan.
        if (assGlobalText && cfg.hook_animasi_ketik && !assPotonganText) {
          overlayGeser.hook_aktif = false;
        }
        let assPath: string | null = null;
        if (assPotonganText) {
          assPath = path.join(folderTemp, `ass_seg_${String(shotPos).padStart(3, "0")}.ass`);
          fs.writeFileSync(assPath, assPotonganText, "utf8");
        }
        const progress = overlayInfo.progress_bar_aktif
          ? { mulaiAbs, durTotal: durTotalVideo }
          : null;
        const ctaWinStartLocal = ctaTampil
          ? Math.max(0, Math.min(durasiPotongan, overlayGeser.cta_mulai - 0.15))
          : 0;
        const ctaWinDur = ctaTampil
          ? Math.max(
              0.5,
              Math.min(
                durasiPotongan - ctaWinStartLocal + 0.25,
                overlayGeser.cta_akhir + 0.35 - ctaWinStartLocal
              )
            )
          : 0.5;
        overlaySpecs[shotPos] = {
          overlayInfo: overlayGeser,
          hookTampil,
          ctaTampil,
          assPath,
          ctaAssets: ctaTampil ? ctaAssets : null,
          ctaWinStartLocal,
          ctaWinDur,
          progress,
          durasiPotongan,
          kunci: hitungKunciOverlayPotongan({
            overlayGeser,
            assPotonganText,
            ctaHash: ctaTampil ? ctaHash : "",
            progress,
            cfg,
          }),
        };
      });
    }

    const hasGlobalWm = Boolean(String(overlayInfo.watermark_text ?? cfg.watermark_text ?? "").trim());
    const hasGlobalHook = Boolean(overlayInfo.hook_aktif && overlayInfo.hook_text);
    const hasGlobalProgBar = Boolean(overlayInfo.progress_bar_aktif);
    const isCtaOnlyTailOverlay = Boolean(
      !satuEncode &&
        willReencodeFinalVideo &&
        ctaAssets &&
        !assFilename &&
        !hasGlobalHook &&
        !hasGlobalWm &&
        !hasGlobalProgBar
    );
    let ctaTailSplitShotIdx = -1;
    let ctaTailOffsetSec = 0;
    if (isCtaOnlyTailOverlay) {
      const cMulaiPre = Math.max(0, Number(overlayInfo.cta_mulai || 0));
      const ctaWinStartPre = cMulaiPre > 0.5 ? Math.max(0, cMulaiPre - 0.15) : 0;
      let accFrames = 0;
      for (let sIdx = 0; sIdx < editorialShots.length; sIdx++) {
        const shotStartSec = accFrames / cfg.fps;
        const shotEndSec = (accFrames + editorialShots[sIdx].frames) / cfg.fps;
        if (shotEndSec > ctaWinStartPre) {
          if (sIdx >= 1) {
            ctaTailSplitShotIdx = sIdx;
            ctaTailOffsetSec = shotStartSec;
          }
          break;
        }
        accFrames += editorialShots[sIdx].frames;
      }
    }
    const useWindowedCtaComposite = ctaTailSplitShotIdx >= 1;
    if (useWindowedCtaComposite) jalurRender = "lama_cta_ekor";
    let fastCopyAssembly = satuEncode || !willReencodeFinalVideo;
    let encodePasses = satuEncode || !willReencodeFinalVideo ? 1 : 2;

    const daftar: string[] = new Array(editorialShots.length).fill("");
    let cacheHit = 0;
    let completedSegs = 0;

    // Gelombang 17: mix audio (VO+BGM+SFX -> audio_final.m4a) tidak
    // bergantung pada hasil potongan video, jadi dimulai sekarang dan
    // berjalan tumpang tindih dengan render potongan di bawah, bukan
    // serial sesudahnya. Graf, filter, dan bitrate audio persis sama;
    // semaphore FFmpeg tetap membatasi total proses yang berjalan.
    // phaseTimingsMs.audio_mix mencatat durasi kerja mix itu sendiri,
    // audio_mix_tunggu mencatat sisa tunggu sesudah potongan selesai.
    let durasiAudioMixMs = 0;
    const janjiAudioMix = (async () => {
      const tAudio0 = Date.now();
      try {
        const sfxAktif = cfg.sfx_aktif !== false;
        // Kill-switch sfx_aktif=false melewati semua persiapan SFX (tidak ada
        // file SFX yang dibuat/dikumpulkan). Saat aktif, persiapan independen
        // berjalan paralel, bukan empat await berurutan.
        const sfxOverlayKosong = {
          sfxKetik: "",
          sfxTing: "",
          sfxHookPop: "",
          sfxCtaWhoosh: "",
          sfxCtaClick: "",
          sfxCtaSparkle: "",
        };
        const [{ sfxAwal }, sfxTransAll, sfxOverlay, sfxStory] = sfxAktif
          ? await Promise.all([
              buatSfx(folderProyek, FOLDER_UTAMA),
              kumpulkanSfxTransisi(folderProyek, FOLDER_UTAMA),
              siapkanSfxOverlay(folderProyek, FOLDER_UTAMA),
              siapkanSfxStorytelling(folderProyek, FOLDER_UTAMA),
            ])
          : [
              { sfxAwal: "" },
              [] as string[],
              sfxOverlayKosong,
              { sfxRiser: "", sfxSubDrop: "" },
            ];
        const { sfxKetik, sfxTing, sfxHookPop, sfxCtaWhoosh, sfxCtaClick, sfxCtaSparkle } = sfxOverlay;
        const { sfxRiser, sfxSubDrop } = sfxStory;

        let bgmPath =
          cfg.bgm_aktif === false
            ? null
            : bgmOverride ||
              overlayInfo.bgm_file ||
              cariBgm(folderProyek, cfg, null, {
                seed: cfg.anti_duplikat_seed || namaProyek,
              });
        if (bgmPath && !fs.existsSync(bgmPath)) bgmPath = null;

        const titik = sfxAktif ? pilihTitikSfxTransisi(slots, sfxTransAll.length, cfg) : [];
        const titikKataKunci = pilihTitikSfxKataKunci({
          proofCallouts:
            overlayInfo.proof_callout_aktif === false ? [] : overlayInfo.proof_callouts || [],
          slots,
          durTotalVideo,
          sfxAktif,
          retentionFx: !retentionFxDinonaktifkanDariEnv(),
        });
        const ketikTimings =
          sfxAktif && overlayInfo.hook_aktif && (overlayInfo.hook_ketik_timings || []).length
            ? overlayInfo.hook_ketik_timings.slice(0, 12)
            : [];
        const ctaSfxPreset = overlayInfo.cta_sfx_preset || cfg.cta_sfx_preset || "whoosh_click";
        const ctaTingWaktu =
          sfxAktif && overlayInfo.cta_aktif && ctaSfxPreset !== "silent"
            ? Number(overlayInfo.cta_mulai || 0)
            : null;
        const ctaTapWaktu =
          sfxAktif && overlayInfo.cta_aktif && ctaSfxPreset !== "silent"
            ? Number(overlayInfo.cta_tap_timing ?? Number(overlayInfo.cta_mulai || 0) + 0.38)
            : null;

        // Audio-only mix graph (zero video inputs for maximum speed & zero loudnorm re-demuxing overhead)
        const audioCmd: string[] = ["-y", "-i", fileAudio];
        if (sfxAktif) {
          audioCmd.push("-i", path.resolve(sfxAwal));
        }

        const audioParts: string[] = [];
        const tailPadSec = Math.max(0.2, durTotalVideo - durAudio + outroDetik + 0.15);
        const apad = `,apad=pad_dur=${tailPadSec.toFixed(3)}`;
        const voMasterChain = cfg.vo_mastering
          ? `,highpass=f=85${caps.hasAfftdn ? ",afftdn=nf=-25" : ""},acompressor=threshold=-18dB:ratio=3:attack=15:release=180:makeup=2,equalizer=f=3000:width_type=h:width=1200:g=2.0`
          : "";

        audioParts.push(
          `[0:a]aformat=sample_rates=44100:channel_layouts=stereo${voMasterChain}${apad},atrim=0:${durTotalVideo.toFixed(3)},asetpts=PTS-STARTPTS[voice_base]`
        );
        if (bgmPath) {
          audioParts.push("[voice_base]asplit=2[voice][voice_sc]");
        } else {
          audioParts.push("[voice_base]anull[voice]");
        }
        const labelMix = ["[voice]"];
        let nextAudioInp = 1;

        if (sfxAktif) {
          nextAudioInp = 2;
          audioParts.push(
            `[1:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${volumeSfxAwalEfektif(cfg.volume_sfx_awal)}[sa]`
          );
          labelMix.push("[sa]");

          const perSfxIdx = new Map<number, Array<{ ti: number; waktu: number; volume: number }>>();
          titik.forEach((item, ti) => {
            const list = perSfxIdx.get(item.sfxIdx) || [];
            list.push({ ti, waktu: item.waktu, volume: item.volume });
            perSfxIdx.set(item.sfxIdx, list);
          });
          for (const [sfxI, list] of perSfxIdx.entries()) {
            const inpIdx = nextAudioInp++;
            audioCmd.push("-i", path.resolve(sfxTransAll[sfxI]));
            if (list.length > 1) {
              const splitLbls = list.map((_, k) => `[ts_${sfxI}_${k}]`).join("");
              audioParts.push(
                `[${inpIdx}:a]aformat=sample_rates=44100:channel_layouts=stereo,asplit=${list.length}${splitLbls}`
              );
              list.forEach((it, k) => {
                const ms = Math.max(0, Math.round(it.waktu * 1000));
                audioParts.push(`[ts_${sfxI}_${k}]volume=${it.volume},adelay=${ms}|${ms}[dt_${it.ti}]`);
                labelMix.push(`[dt_${it.ti}]`);
              });
            } else {
              const it = list[0];
              const ms = Math.max(0, Math.round(it.waktu * 1000));
              audioParts.push(
                `[${inpIdx}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${it.volume},adelay=${ms}|${ms}[dt_${it.ti}]`
              );
              labelMix.push(`[dt_${it.ti}]`);
            }
          }

          const hookAnimMode = overlayInfo.hook_animasi_mode || cfg.hook_animasi_mode || "instant_pop";
          if (hookAnimMode === "instant_pop" && ketikTimings.length && fs.existsSync(sfxHookPop)) {
            const popInp = nextAudioInp++;
            audioCmd.push("-i", path.resolve(sfxHookPop));
            const msPop = Math.max(0, Math.round(ketikTimings[0] * 1000));
            const volPop = Math.max(cfg.volume_sfx_ketik, 0.42);
            audioParts.push(
              `[${popInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${volPop},adelay=${msPop}|${msPop}[d_hpop]`
            );
            labelMix.push("[d_hpop]");
          } else if (ketikTimings.length && fs.existsSync(sfxKetik)) {
            const ketikInp = nextAudioInp++;
            audioCmd.push("-i", path.resolve(sfxKetik));
            if (ketikTimings.length > 1) {
              const splitK = ketikTimings.map((_, i) => `[sk_${i}]`).join("");
              audioParts.push(
                `[${ketikInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${cfg.volume_sfx_ketik},asplit=${ketikTimings.length}${splitK}`
              );
              ketikTimings.forEach((tk, i) => {
                const ms = Math.max(0, Math.round(tk * 1000));
                audioParts.push(`[sk_${i}]adelay=${ms}|${ms}[dk_${i}]`);
                labelMix.push(`[dk_${i}]`);
              });
            } else {
              const ms = Math.max(0, Math.round(ketikTimings[0] * 1000));
              audioParts.push(
                `[${ketikInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${cfg.volume_sfx_ketik},adelay=${ms}|${ms}[dk_0]`
              );
              labelMix.push("[dk_0]");
            }
          }

          if (ctaTingWaktu !== null) {
            const entrySfx =
              ctaSfxPreset === "promo_sparkle"
                ? { file: sfxCtaSparkle, vol: Math.min(0.45, cfg.volume_sfx_ting * 1.05), lead: 0.05 }
                : ctaSfxPreset === "ting_pop"
                  ? { file: sfxTing, vol: cfg.volume_sfx_ting, lead: 0.04 }
                  : { file: sfxCtaWhoosh, vol: Math.min(0.48, cfg.volume_sfx_ting * 1.12), lead: 0.08 };
            if (fs.existsSync(entrySfx.file)) {
              const ctaEntryInp = nextAudioInp++;
              audioCmd.push("-i", path.resolve(entrySfx.file));
              const msEntry = Math.max(0, Math.round((ctaTingWaktu - entrySfx.lead) * 1000));
              audioParts.push(
                `[${ctaEntryInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${entrySfx.vol.toFixed(3)},adelay=${msEntry}|${msEntry}[d_cta_in]`
              );
              labelMix.push("[d_cta_in]");
            }
            if (ctaTapWaktu !== null && fs.existsSync(sfxCtaClick)) {
              const ctaTapInp = nextAudioInp++;
              audioCmd.push("-i", path.resolve(sfxCtaClick));
              const msTap = Math.max(0, Math.round(ctaTapWaktu * 1000));
              const volTap =
                ctaSfxPreset === "whoosh_click"
                  ? Math.min(0.42, cfg.volume_sfx_ting * 0.96)
                  : Math.min(0.35, cfg.volume_sfx_ting * 0.78);
              audioParts.push(
                `[${ctaTapInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${volTap.toFixed(3)},adelay=${msTap}|${msTap}[d_cta_tap]`
              );
              labelMix.push("[d_cta_tap]");
            }
          }

          if (titikKataKunci.length > 0 && sfxTing && fs.existsSync(sfxTing)) {
            const kataInp = nextAudioInp++;
            audioCmd.push("-i", path.resolve(sfxTing));
            if (titikKataKunci.length > 1) {
              const splitKata = titikKataKunci.map((_, i) => `[skk_${i}]`).join("");
              audioParts.push(
                `[${kataInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,asplit=${titikKataKunci.length}${splitKata}`
              );
              titikKataKunci.forEach((tk, i) => {
                const ms = Math.max(0, Math.round(tk.waktu * 1000));
                audioParts.push(
                  `[skk_${i}]volume=${tk.volume.toFixed(3)},adelay=${ms}|${ms}[d_kata_${i}]`
                );
                labelMix.push(`[d_kata_${i}]`);
              });
            } else {
              const tk = titikKataKunci[0];
              const ms = Math.max(0, Math.round(tk.waktu * 1000));
              audioParts.push(
                `[${kataInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${tk.volume.toFixed(3)},adelay=${ms}|${ms}[d_kata_0]`
              );
              labelMix.push("[d_kata_0]");
            }
          }

          const storyRisers = Array.isArray(overlayInfo.story_risers) ? overlayInfo.story_risers : [];
          if (storyRisers.length > 0 && sfxRiser && fs.existsSync(sfxRiser)) {
            const riserTime = storyRisers[0];
            if (riserTime >= 0.35 && riserTime < durTotalVideo) {
              const durRiser = await durasiFile(sfxRiser).catch(() => 0.65);
              const jadwalRiser = hitungJadwalRiser(riserTime, durRiser);
              const riserInp = nextAudioInp++;
              if (jadwalRiser.trimMulai > 0.01) {
                audioCmd.push("-ss", jadwalRiser.trimMulai.toFixed(3));
              }
              audioCmd.push("-i", path.resolve(sfxRiser));
              const msRiser = Math.max(0, Math.round(jadwalRiser.mulai * 1000));
              audioParts.push(
                `[${riserInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.22,adelay=${msRiser}|${msRiser}[d_riser]`
              );
              labelMix.push("[d_riser]");
              if (sfxSubDrop && fs.existsSync(sfxSubDrop)) {
                const dropInp = nextAudioInp++;
                audioCmd.push("-i", path.resolve(sfxSubDrop));
                const msDrop = Math.max(0, Math.round(riserTime * 1000));
                audioParts.push(
                  `[${dropInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.26,adelay=${msDrop}|${msDrop}[d_drop]`
                );
                labelMix.push("[d_drop]");
              }
            }
          }
        }

        // Selective Diegetic Ambient Audio (ASMR swells inside apex windows during VO silence valleys)
        const diegeticSchedule = bangunJadwalAudioJL(slots, cfg, durTotalVideo);
        diegeticSchedule.forEach((dj, dIdx) => {
          const rawVp = path.resolve(dj.videoPath);
          if (!fs.existsSync(rawVp)) return;
          const dInp = nextAudioInp++;
          audioCmd.push("-ss", dj.srcStart.toFixed(3), "-t", dj.srcDur.toFixed(3), "-i", rawVp);
          const msDelay = Math.max(0, Math.round(dj.outStart * 1000));
          const fadeOutSt = Math.max(0.05, dj.srcDur - dj.fadeOut).toFixed(3);
          const asmrWins = (dj.asmrWindows || []).filter((w) => w.kind === "asmr_apex");
          let volFilter = `volume=${dj.gain}`;
          if (asmrWins.length > 0) {
            const duckVols = [
              `volume=0.032`,
              ...asmrWins.map((w) => {
                const relA = Math.max(0, w.start - dj.outStart);
                const relB = Math.min(dj.srcDur, w.end - dj.outStart);
                if (relB <= relA + 0.05) return "";
                const boostMult = Math.max(1.5, w.gain / 0.032);
                return `volume=${boostMult.toFixed(2)}:enable='between(t,${relA.toFixed(3)},${relB.toFixed(3)})'`;
              }).filter(Boolean),
            ];
            volFilter = duckVols.join(",");
          }
          audioParts.push(
            `[${dInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:${dj.srcDur.toFixed(3)},asetpts=PTS-STARTPTS,${volFilter},afade=t=in:st=0:d=${dj.fadeIn.toFixed(3)},afade=t=out:st=${fadeOutSt}:d=${dj.fadeOut.toFixed(3)},adelay=${msDelay}|${msDelay}[d_amb_${dIdx}]`
          );
          labelMix.push(`[d_amb_${dIdx}]`);
        });

        if (bgmPath) {
          const bgmInp = nextAudioInp++;
          const bgmOffset = Math.max(0, Number(overlayInfo.bgm_start_offset || 0));
          if (cfg.bgm_auto_energy_start && bgmOffset > 0.2) {
            audioCmd.push("-ss", bgmOffset.toFixed(2), "-stream_loop", "-1", "-i", path.resolve(bgmPath));
          } else {
            audioCmd.push("-stream_loop", "-1", "-i", path.resolve(bgmPath));
          }
          const fadeIn = Math.min(cfg.bgm_fade_in, durTotalVideo * 0.25);
          const fadeOutCap = overlayInfo.cta_aktif ? 0.45 : cfg.bgm_fade_out;
          const fadeOut = Math.min(fadeOutCap, cfg.bgm_fade_out, durTotalVideo * 0.35);
          const stOut = Math.max(0, durTotalVideo - fadeOut);
          let bgmVolChain = `volume=${cfg.bgm_volume}`;
          if (cfg.bgm_dynamic_envelope !== false) {
            bgmVolChain = bangunKurvaEnvelopeBgm(
              slots,
              durTotalVideo,
              cfg.bgm_volume,
              overlayInfo.cta_mulai,
              overlayInfo.cta_aktif
            );
          } else if (overlayInfo.cta_aktif) {
            const dipStart = Math.max(0, Number(overlayInfo.cta_mulai || 0) - 0.18);
            const dipEnd = Math.min(durTotalVideo, Number(overlayInfo.cta_mulai || 0) + 0.08);
            if (dipEnd > dipStart + 0.05 && dipStart > 0.2) {
              bgmVolChain += `,volume=0.55:enable='between(t,${dipStart.toFixed(3)},${dipEnd.toFixed(3)})'`;
            }
          }
          bgmVolChain += bangunDuckBgmSfxKataKunci(titikKataKunci);
          audioParts.push(
            `[${bgmInp}:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:${durTotalVideo.toFixed(3)},asetpts=PTS-STARTPTS,${bgmVolChain},afade=t=in:st=0:d=${fadeIn.toFixed(3)},afade=t=out:st=${stOut.toFixed(3)}:d=${fadeOut.toFixed(3)}[bgm_prep]`
          );
          audioParts.push(
            "[bgm_prep][voice_sc]sidechaincompress=threshold=0.015:ratio=6.5:attack=20:release=320:makeup=1[bgm_duck]"
          );
          labelMix.push("[bgm_duck]");
        }

        const mixPrefix = `${audioParts.join(";")};${labelMix.join("")}amix=inputs=${labelMix.length}:duration=first:dropout_transition=0:normalize=0`;
        const audioLoopFade = isSeamlessLoop
          ? `,afade=t=in:st=0:d=0.06,afade=t=out:st=${Math.max(0.2, durTotalVideo - 0.12).toFixed(3)}:d=0.12`
          : "";
        const audioFinalPath = path.join(folderTemp, "audio_final.m4a");

        try {
          let loudnormStage = `loudnorm=I=${cfg.target_lufs.toFixed(1)}:TP=-1.5:LRA=11`;
          const useTwoPassLoudnorm =
            Boolean(cfg.loudnorm_two_pass) &&
            cfg.lebar >= 720 &&
            cfg.render_quality_preset !== "cepat_720p" &&
            !params.skipTwoPassLoudnorm;
          if (useTwoPassLoudnorm) {
            const audioMixWav = path.join(folderTemp, "audio_mix.wav");
            await jalankanPerintah(
              "ffmpeg",
              [
                ...audioCmd,
                "-vn",
                "-filter_complex",
                `${mixPrefix}[amix_raw]`,
                "-map",
                "[amix_raw]",
                "-c:a",
                "pcm_s16le",
                "-ar",
                "44100",
                "-ac",
                "2",
                "-t",
                durTotalVideo.toFixed(3),
                audioMixWav,
              ],
              folderTemp,
              { timeoutMs: 120_000 }
            );
            const measured = await ukurLoudnessTwoPass(
              ["-i", "audio_mix.wav"],
              "[0:a]anull",
              cfg.target_lufs,
              folderTemp
            );
            if (measured) {
              loudnormStage =
                `loudnorm=I=${cfg.target_lufs.toFixed(1)}:TP=-1.5:LRA=11:` +
                `measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:` +
                `measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:` +
                `offset=${measured.offset}:linear=true`;
            }
            await jalankanPerintah(
              "ffmpeg",
              [
                "-y",
                "-i",
                "audio_mix.wav",
                "-af",
                `${loudnormStage}${audioLoopFade},alimiter=limit=0.95`,
                "-c:a",
                "aac",
                "-ar",
                "44100",
                "-ac",
                "2",
                "-b:a",
                "192k",
                "-t",
                durTotalVideo.toFixed(3),
                audioFinalPath,
              ],
              folderTemp,
              { timeoutMs: 120_000 }
            );
          } else {
            const fastAudioFilter = buildFastBatchAudioFilter({
              isSeamlessLoop,
              durTotalVideo,
            });
            await jalankanPerintah(
              "ffmpeg",
              [
                ...audioCmd,
                "-vn",
                "-filter_complex",
                `${mixPrefix},${fastAudioFilter}[aout]`,
                "-map",
                "[aout]",
                "-c:a",
                "aac",
                "-ar",
                "44100",
                "-ac",
                "2",
                "-b:a",
                "192k",
                "-t",
                durTotalVideo.toFixed(3),
                audioFinalPath,
              ],
              folderTemp,
              { timeoutMs: 120_000 }
            );
          }
        } catch (audioErr: any) {
          console.warn(
            `[edl] Mix audio kompleks gagal (${audioErr?.message || audioErr}), memakai VO bersih...`
          );
          const fallbackNorm =
            cfg.render_quality_preset === "cepat_720p" || params.skipTwoPassLoudnorm || !cfg.loudnorm_two_pass
              ? buildFastBatchAudioFilter({ isSeamlessLoop, durTotalVideo })
              : `loudnorm=I=${cfg.target_lufs.toFixed(1)}:TP=-1.5:LRA=11,alimiter=limit=0.95`;
          await jalankanPerintah(
            "ffmpeg",
            [
              "-y",
              "-i",
              fileAudio,
              "-af",
              `aformat=sample_rates=44100:channel_layouts=stereo${apad},atrim=0:${durTotalVideo.toFixed(3)},asetpts=PTS-STARTPTS,${fallbackNorm}`,
              "-c:a",
              "aac",
              "-ar",
              "44100",
              "-ac",
              "2",
              "-b:a",
              "192k",
              "-t",
              durTotalVideo.toFixed(3),
              audioFinalPath,
            ],
            folderTemp,
            { timeoutMs: 120_000 }
          );
        }

      } finally {
        durasiAudioMixMs = Math.max(0, Date.now() - tAudio0);
      }
    })();
    // Cegah unhandled rejection bila render potongan gagal lebih dulu;
    // await janjiAudioMix sesudah potongan tetap melempar error aslinya.
    janjiAudioMix.catch(() => {});

    const segmentConcurrency = computeSafeSubConcurrency(Number(cfg.jumlah_worker_render || 2));
    const shotFracs = new Float64Array(editorialShots.length);
    let maxSegFracOverall = 0.1;
    let lastSegProgAt = 0;
    const emitSegProg = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSegProgAt < 350) return;
      lastSegProgAt = now;
      let doneSlotsFloat = 0;
      for (let k = 0; k < editorialShots.length; k++) {
        doneSlotsFloat += shotFracs[k] * editorialShots[k].slotIndices.length;
      }
      const nextFrac = Math.min(
        0.48,
        0.1 + 0.38 * (doneSlotsFloat / Math.max(1, slots.length))
      );
      if (nextFrac > maxSegFracOverall || force) {
        maxSegFracOverall = Math.max(maxSegFracOverall, nextFrac);
        const activeShown = Math.min(
          slots.length,
          Math.max(completedSegs, Math.floor(doneSlotsFloat))
        );
        emitProg(
          maxSegFracOverall,
          `Menyiapkan adegan ${activeShown}/${slots.length}...`
        );
      }
    };
    try {
      await jalankanParalelTerbatas(
      editorialShots,
      segmentConcurrency,
      async (shot, shotPos) => {
        const i = shot.firstIdx;
        const s = slots[i];
        const slotFrames = shot.frames;
        const butuh = Number((slotFrames / cfg.fps).toFixed(6));
        const rawVp = path.resolve(s.video_path);
        const srcNorm = sourceResolvedMap.get(rawVp) || {
          path: rawVp,
          info: await deteksiInfoVideo(rawVp),
        };
        const vp = srcNorm.path;
        const iv = srcNorm.info;
        const focusX = Number(s.focus_x ?? 0.5);
        const focusY = Number(s.focus_y ?? 0.5);
        const kecemerlangan = Number(s.kecemerlangan ?? 0.65);
        const variasiUlang = String(s.variasi_ulang || "normal");

        const curRole = s.peran_alur ?? null;
        const curFase = s.fase_pacing ?? null;
        const transIn: TransisiGaya =
          i === 0 || s.hold_with_prev
            ? "none"
            : normalizeTransisiGaya(overlayInfo.transisi_gaya || cfg.transisi_gaya || "none");

        const layoutCfg: EfekLayoutBukti =
          overlayInfo.efek_layout_bukti || cfg.efek_layout_bukti || "normal";
        const isLayoutSlot =
          layoutCfg !== "normal" &&
          (curRole === "Bukti" ||
            (layoutCfg === "pip_bukti" &&
              (curFase === "body" || curRole === "Solusi" || curRole === "Keinginan")) ||
            (layoutCfg === "split_before_after" &&
              curFase === "body" &&
              /before|after|bukti|hasil|perbandingan|detail/i.test(String(curRole || ""))));
        let pipVideoPath: string | null = null;
        let pipStart = 0;
        let pipDurasi: number | null = null;
        let efekLayoutAktif: EfekLayoutBukti = "normal";
        if (isLayoutSlot) {
          const altDiff = (s.kandidat_alternatif || []).find(
            (a) => Number(a.video_id) !== Number(s.video_id) && fs.existsSync(path.resolve(a.video_path))
          );
          if (altDiff) {
            pipVideoPath = path.resolve(altDiff.video_path);
            pipStart = Number(altDiff.sumber_mulai || 0);
            pipDurasi = Number(altDiff.sumber_durasi || 0) || null;
            efekLayoutAktif = layoutCfg;
          }
          // G19: tanpa kandidat alternatif bersih, layout tetap
          // normal; inset dari detik 0 footage lain bisa meja kosong.
        }

        const activeRoiFlag = Boolean(s.brand_focus_box || s.roi_box);
        const requiresRoiPunchIn = Boolean(
          String(cfg.motion_preset || "dynamic").toLowerCase() !== "none" &&
            activeRoiFlag &&
            (s.is_packaging_hero ||
              variasiUlang === "punch_in_detail" ||
              /bukti|solusi|detail/i.test(String(s.peran_alur || "")))
        );
        const slotSrcDur = shot.slotIndices.reduce(
          (acc, idx) => acc + Number(slots[idx]?.sumber_durasi || slots[idx]?.durasi || 0),
          0
        );
        const srCheck = resolveSlotSpeedRampProfile({
          slotDur: butuh,
          srcDur: Math.max(0.25, Math.min(slotSrcDur || butuh, butuh / Math.max(1, Number(s.faktor_slowmo || 1)))),
          sumberMulai: Number(s.sumber_mulai),
          faktorSlowmo: Number(s.faktor_slowmo),
          speedRampAktif: s.speed_ramp_aktif ?? null,
          variasiUlang,
          peranAlur: s.peran_alur ?? null,
          jenisBidikan: s.jenis_bidikan ?? null,
          apexTerdeteksi: Boolean(s.apex_terdeteksi),
          apexStart: s.apex_start ?? null,
          apexEnd: s.apex_end ?? null,
          apexPeakT: s.apex_peak_t ?? null,
        });
        const srKey = srCheck.enabled ? `${srCheck.b1}_${srCheck.b2}` : "";

        const key = kunciCachePotongan({
          videoPath: vp,
          sumberMulai: Number(s.sumber_mulai),
          butuhDetik: butuh,
          jumlahFrame: slotFrames,
          faktorSlowmo: Number(s.faktor_slowmo),
          focusX,
          focusY,
          kecemerlangan,
          variasiUlang,
          slotIdx: i,
          peranAlur: s.peran_alur ?? null,
          fasePacing: s.fase_pacing ?? null,
          arahZoom: s.arah_zoom || (i % 2 === 0 ? "out" : "in"),
          kekuatanZoom: Number(s.kekuatan_zoom || 0),
          cfg,
          useVideoToolbox: enc.useVideoToolbox,
          transIn,
          efekLayoutAktif,
          pipVideoPath,
          pipStart,
          pipDurasi,
          sumberDurasi: slotSrcDur,
          roiBox: s.brand_focus_box || s.roi_box,
          lumaAvg: s.luma_avg ?? null,
          colorContLuma: s.color_continuity_luma_delta ?? 0,
          colorContWarmth: s.color_continuity_warmth_delta ?? 0,
          // Satu-encode: potongan adalah encode final (bukan intermediate),
          // kunci cache memasukkan overlay + identitas encoder final.
          isIntermediate:
            !satuEncode &&
            willReencodeFinalVideo &&
            (!useWindowedCtaComposite || shotPos >= ctaTailSplitShotIdx),
          overlayKey: satuEncode ? overlaySpecs[shotPos]?.kunci || "" : null,
          encoderKey: satuEncode ? encoderKeySatuEncode : null,
          // Hasil scale GPU/CPU bisa beda tipis: bedakan kunci cache-nya.
          hwaccelKey:
            !satuEncode && enc.isHardware && enc.hwCodec
              ? `${enc.hwCodec}:${hwaccelDinonaktifkanDariEnv() ? "cpu" : "gpu"}`
              : null,
          manualZoom: s.manual_zoom ?? 1,
          manualPanX: s.manual_pan_x ?? 0.5,
          manualPanY: s.manual_pan_y ?? 0.5,
          cameraMotion: s.camera_motion ?? null,
          motionSpeed: s.motion_speed ?? null,
          speedRampKey: srKey,
          requiresRoiPunchIn,
          pitaSkala:
            (s as unknown as { pita_skala?: string | null }).pita_skala ?? null,
          skalaTarget:
            (s as unknown as { skala_target?: number | null }).skala_target ?? null,
        });
        const cachedPath = path.join(folderCachePotongan, `${key}.mp4`);
        if (satuEncode && cfg.gunakan_cache && cfg.cache_potongan) {
          daftarCacheSatuEncode.push(cachedPath);
        }
        if (
          cfg.gunakan_cache &&
          cfg.cache_potongan &&
          fs.existsSync(cachedPath) &&
          fs.statSync(cachedPath).size > 1000
        ) {
          daftar[shotPos] = path.resolve(cachedPath);
          cacheHit++;
        } else {
          const useSegCache = Boolean(cfg.gunakan_cache && cfg.cache_potongan);
          const outP = useSegCache
            ? path.join(
                folderCachePotongan,
                `.tmp_${key}_${process.pid}_${Date.now()}_${shotPos}.mp4`
              )
            : path.join(folderTemp, `p${String(shotPos).padStart(3, "0")}.mp4`);
          const shotSrcSum = shot.slotIndices.reduce(
            (acc, idx) => acc + Number(slots[idx]?.sumber_durasi || slots[idx]?.durasi || 0),
            0
          );
          try {
            await renderPotongan({
              fileVideo: vp,
              mulaiSumber: Number(s.sumber_mulai),
              sumberDurasi: shotSrcSum,
              butuhDetik: butuh,
              jumlahFrameOverride: slotFrames,
              faktor: Number(s.faktor_slowmo),
              focusX,
              focusY,
              kecemerlangan,
              variasiUlang,
              slotIdx: i,
              peranAlur: s.peran_alur ?? null,
              fasePacing: s.fase_pacing ?? null,
              arahZoom: s.arah_zoom || (i % 2 === 0 ? "out" : "in"),
              kekuatanZoom: Number(s.kekuatan_zoom || 0),
              outPath: outP,
              cfg,
              activeWorkers: segmentConcurrency,
              infoVideo: iv,
              transIn,
              efekLayoutAktif,
              pipVideoPath,
              pipStart,
              pipDurasi,
              roiBox: s.roi_box,
              brandFocusBox: s.brand_focus_box,
              lumaAvg: s.luma_avg ?? null,
              colorContLuma: s.color_continuity_luma_delta ?? 0,
              colorContWarmth: s.color_continuity_warmth_delta ?? 0,
              isIntermediate:
                !satuEncode &&
                willReencodeFinalVideo &&
                (!useWindowedCtaComposite || shotPos >= ctaTailSplitShotIdx),
              overlaySeg: satuEncode ? overlaySpecs[shotPos] : null,
              manualZoom: s.manual_zoom ?? 1,
              manualPanX: s.manual_pan_x ?? 0.5,
              manualPanY: s.manual_pan_y ?? 0.5,
                  durasiVideoSumber: Number(
                (rencana.video_sumber || []).find((v) => Number(v.id) === Number(s.video_id))?.durasi ||
                  (Number(s.sumber_mulai) + Math.max(butuh, shotSrcSum))
              ),
              cameraMotion: s.camera_motion ?? null,
              motionSpeed: s.motion_speed ?? null,
              apexTerdeteksi: Boolean(s.apex_terdeteksi),
              apexStart: s.apex_start ?? null,
              apexEnd: s.apex_end ?? null,
              apexPeakT: s.apex_peak_t ?? null,
              speedRampAktif: s.speed_ramp_aktif ?? null,
              jenisBidikan: s.jenis_bidikan ?? null,
              requiresRoiPunchIn,
              onProgress: (frac) => {
                if (frac > shotFracs[shotPos]) {
                  shotFracs[shotPos] = Math.min(0.99, frac);
                  emitSegProg(false);
                }
              },
            });
            if (useSegCache) {
              try {
                fs.renameSync(outP, cachedPath);
              } catch {
                fs.copyFileSync(outP, cachedPath);
                try {
                  fs.unlinkSync(outP);
                } catch {
                  // ignore cleanup error
                }
              }
              daftar[shotPos] = path.resolve(cachedPath);
            } else {
              daftar[shotPos] = path.resolve(outP);
            }
          } catch (segErr) {
            if (useSegCache) {
              try {
                if (fs.existsSync(outP)) fs.unlinkSync(outP);
              } catch {
                // ignore cleanup error
              }
            }
            throw segErr;
          }
        }
        shotFracs[shotPos] = 1;
        completedSegs += shot.slotIndices.length;
        emitSegProg(true);
      }
    );

    } catch (segErr) {
      // Tunggu mix audio selesai agar tidak ada proses yatim yang
      // menulis folderTemp saat fallback membersihkannya.
      await janjiAudioMix.catch(() => {});
      throw segErr;
    }

    markPhase("render_potongan");
    const fileDaftar = path.join(folderTemp, "daftar.txt");
    fs.writeFileSync(
      fileDaftar,
      daftar.map((d) => `file '${d.replace(/'/g, "'\\''")}'`).join("\n") + "\n",
      "utf8"
    );

    // Audio mix berjalan tumpang tindih dengan render potongan di
    // atas; di sini tinggal menunggu sisanya (biasanya nol).
    const tTungguAudio0 = Date.now();
    await janjiAudioMix;
    phaseTimingsMs.audio_mix = durasiAudioMixMs;
    phaseTimingsMs.audio_mix_tunggu = Math.max(0, Date.now() - tTungguAudio0);
    phaseMarkMs = Date.now();
    emitProg(0.56, "Merender video akhir...");
    const cmd: string[] = [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      "daftar.txt",
      "-i",
      "audio_final.m4a",
    ];
    if (ctaAssets && !satuEncode) {
      const cMulaiNum = Math.max(0, Number(overlayInfo.cta_mulai || 0));
      const cAkhirNum = Math.max(cMulaiNum + 0.5, Number(overlayInfo.cta_akhir || durTotalVideo));
      const ctaWinStart = cMulaiNum > 0.5 ? Math.max(0, cMulaiNum - 0.15) : 0;
      const ctaWinDur = Math.max(
        0.5,
        Math.min(durTotalVideo - ctaWinStart + 0.25, cAkhirNum - ctaWinStart + 0.35)
      );
      const pushWindowedPng = (pngPath: string) => {
        cmd.push(
          "-loop",
          "1",
          "-framerate",
          String(cfg.fps),
          "-itsoffset",
          ctaWinStart.toFixed(3),
          "-t",
          ctaWinDur.toFixed(3),
          "-i",
          pngPath
        );
      };
      pushWindowedPng(ctaAssets.cardPngPath);
      if (ctaAssets.shimmerPngPath) {
        pushWindowedPng(ctaAssets.shimmerPngPath);
      }
      if (ctaAssets.cursorPngPath) {
        pushWindowedPng(ctaAssets.cursorPngPath);
      }
    }

    const tailArgs = [
      "-c:a",
      "copy",
      "-t",
      durTotalVideo.toFixed(3),
      "-movflags",
      "+faststart",
      tmpOutputAbs,
    ];

    const runFinalProgressCmd = (args: string[]) =>
      jalankanPerintahDenganProgress("ffmpeg", args, {
        cwd: folderTemp,
        expectedDurationSec: durTotalVideo,
        stallTimeoutMs: 120_000,
        onProgress: (frac) => {
          emitProg(0.56 + 0.43 * frac, "Merender video akhir...");
        },
      });

    try {
      if (satuEncode) {
        // Overlay sudah dibakar per potongan: rakit concat stream-copy + audio.
        await runFinalProgressCmd([
          ...cmd,
          "-map",
          "0:v",
          "-map",
          "1:a",
          "-c:v",
          "copy",
          ...tailArgs,
        ]);
        fastCopyAssembly = true;
        encodePasses = 1;
      } else if (useWindowedCtaComposite && ctaAssets && finalOverlayVf && finalVOutLbl) {
        // Smart Windowed Tail Composite:
        // Copy untouched head segments (zero second encode!), composite CTA ONLY on the tail window,
        // then stream-copy join head + tail with audio_final.m4a.
        const headDaftarPath = path.join(folderTemp, "daftar_head.txt");
        const tailDaftarPath = path.join(folderTemp, "daftar_tail.txt");
        const tailRawPath = path.join(folderTemp, "tail_cta.mp4");
        const fullFastDaftarPath = path.join(folderTemp, "daftar_fast.txt");
        const escLine = (p: string) => `file '${p.replace(/'/g, "'\\''")}'`;
        fs.writeFileSync(
          headDaftarPath,
          daftar.slice(0, ctaTailSplitShotIdx).map(escLine).join("\n"),
          "utf8"
        );
        fs.writeFileSync(
          tailDaftarPath,
          daftar.slice(ctaTailSplitShotIdx).map(escLine).join("\n"),
          "utf8"
        );
        const tailDurSec = Math.max(0.5, durTotalVideo - ctaTailOffsetSec);
        const cMulaiNum = Math.max(0, Number(overlayInfo.cta_mulai || 0) - ctaTailOffsetSec);
        const cAkhirNum = Math.max(
          cMulaiNum + 0.5,
          Number(overlayInfo.cta_akhir || durTotalVideo) - ctaTailOffsetSec
        );
        const tailWinStart = cMulaiNum > 0.5 ? Math.max(0, cMulaiNum - 0.15) : 0;
        const tailWinDur = Math.max(
          0.5,
          Math.min(tailDurSec - tailWinStart + 0.25, cAkhirNum - tailWinStart + 0.35)
        );
        const shiftedOverlayInfo: OverlayInfo = {
          ...overlayInfo,
          cta_mulai: Math.max(0, Number(overlayInfo.cta_mulai || 0) - ctaTailOffsetSec),
          cta_akhir: Math.max(0.5, Number(overlayInfo.cta_akhir || durTotalVideo) - ctaTailOffsetSec),
        };
        const { filterChain: tailOverlayVf, outputLabel: tailVOutLbl } = bangunFilterOverlayVideo({
          overlayInfo: shiftedOverlayInfo,
          assFilename: null,
          cfg,
          ctaAssets,
          ctaCardInpIdx: 1,
          ctaShimmerInpIdx: ctaAssets.shimmerPngPath ? 2 : null,
          ctaCursorInpIdx: ctaAssets.cursorPngPath
            ? ctaAssets.shimmerPngPath
              ? 3
              : 2
            : null,
        });
        const tailCmd: string[] = [
          "-y",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          tailDaftarPath,
        ];
        const pushTailPng = (pngPath: string) => {
          tailCmd.push(
            "-loop",
            "1",
            "-framerate",
            String(cfg.fps),
            "-itsoffset",
            tailWinStart.toFixed(3),
            "-t",
            tailWinDur.toFixed(3),
            "-i",
            pngPath
          );
        };
        pushTailPng(ctaAssets.cardPngPath);
        if (ctaAssets.shimmerPngPath) pushTailPng(ctaAssets.shimmerPngPath);
        if (ctaAssets.cursorPngPath) pushTailPng(ctaAssets.cursorPngPath);
        const tailOutTag = "[v_hwout]";
        const tailFilter =
          enc.needsVaapiUpload && tailVOutLbl
            ? `${tailOverlayVf};${tailVOutLbl}format=nv12,hwupload${tailOutTag}`
            : tailOverlayVf;
        const tailOutLbl = enc.needsVaapiUpload ? tailOutTag : tailVOutLbl;
        await runFinalProgressCmd([
          ...(enc.hwaccelInputArgs.length
            ? ["-y", ...enc.hwaccelInputArgs, ...tailCmd.slice(1)]
            : tailCmd),
          "-filter_complex",
          tailFilter,
          "-map",
          tailOutLbl,
          "-an",
          ...enc.videoCodecArgs,
          "-t",
          tailDurSec.toFixed(3),
          tailRawPath,
        ]);
        const headConcatLines = daftar.slice(0, ctaTailSplitShotIdx).map(escLine);
        headConcatLines.push(escLine(tailRawPath));
        fs.writeFileSync(fullFastDaftarPath, headConcatLines.join("\n"), "utf8");
        await runFinalProgressCmd([
          "-y",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          fullFastDaftarPath,
          "-i",
          "audio_final.m4a",
          "-map",
          "0:v",
          "-map",
          "1:a",
          "-c:v",
          "copy",
          ...tailArgs,
        ]);
        fastCopyAssembly = true;
        encodePasses = 1;
      } else if (finalOverlayVf && finalVOutLbl) {
        const finalOutTag = "[v_hwout]";
        const hwFilter =
          enc.needsVaapiUpload && finalVOutLbl
            ? `${finalOverlayVf};${finalVOutLbl}format=nv12,hwupload${finalOutTag}`
            : finalOverlayVf;
        const hwOutLbl = enc.needsVaapiUpload ? finalOutTag : finalVOutLbl;
        const hwCmdPrefix = enc.hwaccelInputArgs.length
          ? ["-y", ...enc.hwaccelInputArgs, ...cmd.slice(1)]
          : cmd;
        const hwBaseCmd = [
          ...hwCmdPrefix,
          "-filter_complex",
          hwFilter,
          "-map",
          hwOutLbl,
          "-map",
          "1:a",
        ];
        try {
          await runFinalProgressCmd([...hwBaseCmd, ...enc.videoCodecArgs, ...tailArgs]);
        } catch (err) {
          if (!enc.useVideoToolbox && !enc.isHardware) throw err;
          markHardwareEncoderUnavailable(enc.hwCodec || "videotoolbox");
          const swEnc = buildLibx264EncoderConfig(cfg);
          const swBaseCmd = [
            ...cmd,
            "-filter_complex",
            finalOverlayVf,
            "-map",
            finalVOutLbl,
            "-map",
            "1:a",
          ];
          await runFinalProgressCmd([...swBaseCmd, ...swEnc.videoCodecArgs, ...tailArgs]);
        }
      } else {
        await runFinalProgressCmd([
          ...cmd,
          "-map",
          "0:v",
          "-map",
          "1:a",
          "-c:v",
          "copy",
          ...tailArgs,
        ]);
        fastCopyAssembly = true;
        encodePasses = 1;
      }
    } catch (assembleErr: any) {
      if (satuEncode) throw assembleErr;
      console.warn(
        `[edl] Assembly kompleks gagal (${assembleErr?.message || assembleErr}), menjalankan assembly cadangan aman...`
      );
      const swEnc = buildLibx264EncoderConfig(cfg);
      await runFinalProgressCmd([
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        "daftar.txt",
        "-i",
        "audio_final.m4a",
        "-map",
        "0:v",
        "-map",
        "1:a",
        ...swEnc.videoCodecArgs,
        ...tailArgs,
      ]);
    }

    let tmpSize = 0;
    try {
      tmpSize = fs.statSync(tmpOutputAbs).size;
    } catch {
      tmpSize = 0;
    }
    if (tmpSize < 1024) {
      throw new Error("File video MP4 hasil render kosong atau gagal ditulis ke disk.");
    }

    // Verify container integrity before atomically publishing over outputAbs
    const [probed, probedDur] = await Promise.all([
      deteksiInfoVideo(tmpOutputAbs),
      durasiFile(tmpOutputAbs).catch(() => 0),
    ]);
    if (!probed || !(probed.lebar > 0 && probed.tinggi > 0) || !(probedDur >= 0.1)) {
      throw new Error("File video MP4 hasil render tidak valid atau durasi terpotong.");
    }
    // Durasi kontainer bisa ditopang audio walau frame video hilang
    // (mis. cache potongan korup pada concat stream-copy). Periksa stream
    // video itu sendiri; kegagalan di jalur satu-encode memicu fallback lama.
    try {
      const { stdout } = await jalankanPerintah("ffprobe", [
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=duration,nb_frames",
        "-of", "json",
        tmpOutputAbs,
      ]);
      const streamVideo = JSON.parse(stdout || "{}")?.streams?.[0] || {};
      const nbFrames = Number(streamVideo.nb_frames || 0);
      const durStreamVideo = Number(streamVideo.duration || 0);
      const toleransiFrame = Math.max(2, Math.round(cfg.fps * 0.1));
      if (nbFrames > 0 && Math.abs(nbFrames - targetTotalFrames) > toleransiFrame) {
        throw new Error(
          `Jumlah frame video hasil render tidak sesuai (${nbFrames}/${targetTotalFrames}).`
        );
      }
      if (!(nbFrames > 0) && durStreamVideo > 0 && Math.abs(durStreamVideo - durTotalVideo) > 0.25) {
        throw new Error(
          `Durasi stream video hasil render tidak sesuai (${durStreamVideo.toFixed(2)}/${durTotalVideo.toFixed(2)}s).`
        );
      }
    } catch (probeErr: any) {
      if (/tidak sesuai/.test(String(probeErr?.message || ""))) throw probeErr;
      // Probe tambahan gagal: jangan gagalkan render yang lolos cek dasar.
    }

    try {
      fs.renameSync(tmpOutputAbs, outputAbs);
    } catch {
      fs.copyFileSync(tmpOutputAbs, outputAbs);
      try {
        fs.unlinkSync(tmpOutputAbs);
      } catch {
        // ignore temp cleanup error
      }
    }

    if (cfg.gunakan_cache && cfg.cache_potongan) {
      pruneCacheDirectoryLru(folderCachePotongan, {
        maxBytes: 1024 * 1024 * 1024,
        extensions: [".mp4"],
      });
    }

    // Simpan salinan ke cache final untuk render identik berikutnya.
    if (cacheFinal) {
      const tersimpan = simpanHasilCacheFinal(
        cacheFinal.cacheDir,
        cacheFinal.kunci,
        outputAbs,
        {
          lebar: cfg.lebar,
          tinggi: cfg.tinggi,
          fps: cfg.fps,
          durasi_detik: durTotalVideo,
          preset: cfg.render_quality_preset || "",
          encoder: cacheFinal.encoderLabel,
        }
      );
      if (tersimpan) {
        pruneCacheDirectoryLru(cacheFinal.cacheDir, {
          maxBytes: 2 * 1024 * 1024 * 1024,
          extensions: [".mp4"],
        });
      }
    }

    markPhase("rakit_final_qc");
    emitProg(1, "Video akhir selesai disatukan");
    return {
      outputPath: outputAbs,
      cacheHit,
      totalPotongan: slots.length,
      encodePasses,
      fastCopyAssembly,
      phaseTimingsMs,
      jalurRender,
      fallbackAlasan: null,
      cacheFinalHit: false,
      cacheFinalKey: cacheFinal?.kunci ?? null,
    };
  } catch (rakitErr: any) {
    // Fallback otomatis: jalur satu-encode gagal di titik mana pun ->
    // ulangi utuh dengan jalur lama (potongan intermediate + overlay final).
    if (jalurTerpilih === "satu_encode" && !params.paksaLama) {
      console.warn(
        `[edl] Jalur satu-encode gagal (${rakitErr?.message || rakitErr}), fallback ke jalur lama...`
      );
      // Buang cache potongan ber-overlay agar tidak meracuni percobaan berikut.
      for (const f of daftarCacheSatuEncode) {
        try {
          if (fs.existsSync(f)) fs.unlinkSync(f);
        } catch {
          // ignore cleanup error
        }
      }
      const hasilLama = await rakitDariRencanaInternal({ ...params, paksaLama: true });
      return { ...hasilLama, fallbackAlasan: String(rakitErr?.message || rakitErr) };
    }
    throw rakitErr;
  } finally {
    try {
      if (fs.existsSync(tmpOutputAbs)) fs.unlinkSync(tmpOutputAbs);
    } catch {
      // ignore temp cleanup error
    }
    fs.rmSync(folderTemp, { recursive: true, force: true });
  }
}

export async function eksporPreviewCepat(
  rencana: Rencana,
  folderProyek: string
): Promise<{
  output_path: string;
  waktu_detik: number;
  cache_hit: number;
  total_potongan: number;
  resolusi: string;
  log_kualitas: string;
}> {
  const t0 = Date.now();
  const cfgPrev = cfgDariRencana(rencana);
  cfgPrev.lebar = 360;
  cfgPrev.tinggi = 640;
  cfgPrev.fps = 24;
  cfgPrev.zoom_halus = false;
  cfgPrev.cache_potongan = true;
  cfgPrev.gunakan_cache = true;

  const folderLap = path.join(folderProyek, "_laporan");
  fs.mkdirSync(folderLap, { recursive: true });
  const outPrev = path.join(folderLap, "preview_cepat.mp4");

  const rencanaPrev: Rencana = JSON.parse(JSON.stringify(rencana));
  rehitungTimelineSlot(rencanaPrev, cfgPrev);
  cfgPrev.cta_ikon_y_bawah = Math.round(640 * 0.77);

  const res = await rakitDariRencana({
    rencana: rencanaPrev,
    folderProyek,
    cfg: cfgPrev,
    output: outPrev,
  });

  return {
    output_path: res.outputPath,
    waktu_detik: Number(((Date.now() - t0) / 1000).toFixed(2)),
    cache_hit: res.cacheHit,
    total_potongan: res.totalPotongan,
    resolusi: "360x640",
    log_kualitas: `cache_potongan=${res.cacheHit}/${res.totalPotongan} encode=${res.encodePasses}x jalur=${res.jalurRender} cache_final=${res.cacheFinalHit ? "hit" : "miss"}`,
  };
}

/**
 * Gelombang 23: cache laporan QC + loudness per isi output.
 * Render identik (termasuk cache final hit) sebelumnya tetap membayar
 * scan QC decode penuh + audit loudness sesudah render. Laporan QC
 * deterministik dari isi file output + slot rencana + opsi scan, jadi
 * kunci cache adalah hash isi output dan kanonik semua masukan laporan.
 * Hanya hasil scan yang benar-benar berjalan dan loudness yang terbaca
 * yang disimpan; kegagalan sesaat tidak terkunci. Naikkan
 * VERSI_CACHE_QC_FINAL bila logika QC berubah. Kill-switch:
 * KATAKLIP_QC_CACHE=0.
 */
export const VERSI_CACHE_QC_FINAL = "g23-qc-1";

export function qcCacheDinonaktifkanDariEnv(
  env: Record<string, string | undefined> = process.env
): boolean {
  const v = String(env.KATAKLIP_QC_CACHE || "").trim().toLowerCase();
  return v === "0" || v === "false" || v === "off" || v === "no";
}

interface CacheQcFinal {
  report: ValidasiResult["post_render_qc"];
  criticalSlotIndices: number[];
  loudness: LoudnessInfo | null;
}

function pathCacheQcFinal(params: {
  outputPath: string;
  folderProyek: string;
  rencana: Rencana;
  dualFootageValidation: unknown;
  attempt: number;
  repairedSlots?: number[];
  skipFullFrameScan: boolean;
  shouldAuditLoudness: boolean;
}): string | null {
  if (qcCacheDinonaktifkanDariEnv()) return null;
  try {
    const folderCache = path.join(path.resolve(params.folderProyek), "_cache");
    const hashOutput = computeFileContentSha256(params.outputPath, folderCache);
    const payload = [
      `versi=${VERSI_CACHE_QC_FINAL}`,
      `output=${hashOutput}`,
      `durasi_audio=${Number(params.rencana.durasi_audio || 0)}`,
      `slot=${canonicalJsonUntukCache(params.rencana.slot)}`,
      `video_sumber=${canonicalJsonUntukCache(
        (params.rencana.video_sumber || []).map((v) => ({
          id: v.id,
          role: (v as unknown as Record<string, unknown>).role ?? null,
        }))
      )}`,
      `fps=${Number(
        (params.rencana.pengaturan as Record<string, unknown> | undefined)?.fps || 30
      )}`,
      `dual=${canonicalJsonUntukCache(params.dualFootageValidation ?? null)}`,
      `attempt=${params.attempt}`,
      `repaired=${canonicalJsonUntukCache(params.repairedSlots ?? null)}`,
      `skip_scan=${params.skipFullFrameScan ? 1 : 0}`,
      `audit_loudness=${params.shouldAuditLoudness ? 1 : 0}`,
    ].join("\n");
    const kunci = crypto.createHash("sha256").update(payload).digest("hex").slice(0, 32);
    const dir = path.join(folderCache, "qc_final");
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, `qc_${kunci}.json`);
  } catch {
    return null;
  }
}

function bacaCacheQcFinal(cacheFile: string | null): CacheQcFinal | null {
  if (!cacheFile) return null;
  try {
    if (!fs.existsSync(cacheFile)) return null;
    const parsed = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    if (
      parsed &&
      parsed.report &&
      typeof parsed.report.skor === "number" &&
      Array.isArray(parsed.criticalSlotIndices)
    ) {
      return parsed as CacheQcFinal;
    }
  } catch {
    // cache rusak: QC ulang
  }
  return null;
}

export async function eksporFinal(
  rencana: Rencana,
  folderProyek: string,
  rencanaPath?: string | null,
  output?: string | null,
  onProgress?: (subPct: number, stepLabel: string) => void,
  options?: {
    skipLoudnessAudit?: boolean;
    skipTwoPassLoudnorm?: boolean;
    skipAutoQcRepair?: boolean;
    skipFullFrameScan?: boolean;
    _postQcAttempt?: number;
    _repairedSlots?: number[];
  }
): Promise<{
  output_path: string;
  waktu_detik: number;
  cache_hit: number;
  total_potongan: number;
  loudness: LoudnessInfo | null;
  resolusi: string;
  log_kualitas: string;
  post_render_qc?: ValidasiResult["post_render_qc"];
  encode_passes?: number;
  fast_copy_assembly?: boolean;
  phase_timings_ms?: Record<string, number>;
  render_path?: JalurRender;
  render_fallback_reason?: string | null;
  cache_final_hit?: boolean;
  cache_final_key?: string | null;
}> {
  const t0 = Date.now();
  const cfgFinal = cfgDariRencana(rencana);
  // Gerbang final anti-ulang sebelum render (idempoten), termasuk
  // sesudah repair post-QC pada percobaan render ulang.
  perbaikiRencanaOtomatisQC(rencana, cfgFinal);
  rehitungTimelineSlot(rencana, cfgFinal);
  if (rencanaPath) {
    simpanRencana(rencana, rencanaPath);
  }

  const res = await rakitDariRencana({
    rencana,
    folderProyek,
    cfg: cfgFinal,
    output,
    skipTwoPassLoudnorm: options?.skipTwoPassLoudnorm,
    onProgress: onProgress
      ? (subPct, stepLabel) => {
          onProgress(Math.min(94, Math.round(subPct * 0.94)), stepLabel);
        }
      : undefined,
  });

  const attempt = Number(options?._postQcAttempt || 0);
  const tQc0 = Date.now();
  const preRenderVal = validasiSinkronDanAlur(rencana);
  const isFast720p = cfgFinal.render_quality_preset === "cepat_720p";
  // Gelombang 17: audit loudness (decode audio) bebas dari Auto-QC
  // (decode video); jalankan sejajar, bukan serial sesudah QC.
  const shouldAuditLoudness =
    rencana.algoritma !== "lama" &&
    !options?.skipLoudnessAudit &&
    cfgFinal.render_quality_preset !== "cepat_720p";
  const skipFullFrameScanEfektif = Boolean(isFast720p || options?.skipFullFrameScan);
  const cacheQcFile = cfgFinal.gunakan_cache
    ? pathCacheQcFinal({
        outputPath: res.outputPath,
        folderProyek,
        rencana,
        dualFootageValidation: preRenderVal?.dual_footage_validation ?? null,
        attempt,
        repairedSlots: options?._repairedSlots,
        skipFullFrameScan: skipFullFrameScanEfektif,
        shouldAuditLoudness,
      })
    : null;
  const qcDariCache = bacaCacheQcFinal(cacheQcFile);
  const janjiLoudness = qcDariCache
    ? Promise.resolve(qcDariCache.loudness)
    : shouldAuditLoudness
      ? ukurLoudnessEbur128(res.outputPath)
      : Promise.resolve(null);
  janjiLoudness.catch(() => {});
  onProgress?.(96, "Memeriksa kualitas video hasil render (Auto-QC)...");
  const postQc = qcDariCache
    ? {
        report: qcDariCache.report,
        criticalSlotIndices: qcDariCache.criticalSlotIndices,
        scan_ok: true,
      }
    : await inspectRenderedVideoQuality({
        outputPath: res.outputPath,
        rencana,
        validasiPraRender: preRenderVal,
        repairedSlots: options?._repairedSlots,
        repairAttempts: attempt,
        skipFullFrameScan: skipFullFrameScanEfektif,
      });

  // Gelombang 16: post-render repair tidak memutasi rencana;
  // kekurangan diflag untuk keputusan pengguna/replanning.

  rencana.ringkasan = rencana.ringkasan || {};
  (rencana.ringkasan as Record<string, unknown>).render_jalur = res.jalurRender;
  (rencana.ringkasan as Record<string, unknown>).encode_passes = res.encodePasses;
  (rencana.ringkasan as Record<string, unknown>).render_fallback_alasan = res.fallbackAlasan;
  (rencana.ringkasan as Record<string, unknown>).render_cache_final_hit = res.cacheFinalHit;
  (rencana.ringkasan as Record<string, unknown>).render_cache_final_key = res.cacheFinalKey;
  rencana.ringkasan.post_render_qc = postQc.report;
  rencana.ringkasan.editing_telemetry = buildEditingTelemetry(
    rencana.slot,
    rencana.video_sumber
  );
  if (rencanaPath) {
    simpanRencana(rencana, rencanaPath);
    try {
      const valLatest = validasiSinkronDanAlur(rencana);
      fs.writeFileSync(
        path.join(path.dirname(rencanaPath), "validasi.json"),
        JSON.stringify(valLatest, null, 2),
        "utf8"
      );
    } catch {
      // ignore validasi.json write issue
    }
  }

  if (shouldAuditLoudness) {
    onProgress?.(98, "Memeriksa kualitas audio akhir...");
  }
  const loudness = await janjiLoudness;
  if (
    !qcDariCache &&
    cacheQcFile &&
    postQc.scan_ok &&
    (!shouldAuditLoudness || loudness?.integrated_lufs != null)
  ) {
    try {
      const tmpQc = `${cacheQcFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(
        tmpQc,
        JSON.stringify({
          report: postQc.report,
          criticalSlotIndices: postQc.criticalSlotIndices,
          loudness,
        } satisfies CacheQcFinal),
        "utf8"
      );
      fs.renameSync(tmpQc, cacheQcFile);
      pruneCacheDirectoryLru(path.dirname(cacheQcFile), {
        maxBytes: 16 * 1024 * 1024,
        extensions: [".json"],
      });
    } catch {
      // ignore QC cache write failure
    }
  }
  onProgress?.(100, "Selesai");

  return {
    output_path: res.outputPath,
    waktu_detik: Number(((Date.now() - t0) / 1000).toFixed(2)),
    cache_hit: res.cacheHit,
    total_potongan: res.totalPotongan,
    loudness,
    resolusi: `${cfgFinal.lebar}x${cfgFinal.tinggi}`,
    log_kualitas: `cache_potongan=${res.cacheHit}/${res.totalPotongan} encode=${res.encodePasses}x copy=${res.fastCopyAssembly ? 1 : 0} jalur=${res.jalurRender} cache_final=${res.cacheFinalHit ? "hit" : "miss"}${res.fallbackAlasan ? " fallback=1" : ""}`,
    post_render_qc: postQc.report,
    encode_passes: res.encodePasses,
    fast_copy_assembly: res.fastCopyAssembly,
    render_path: res.jalurRender,
    render_fallback_reason: res.fallbackAlasan,
    cache_final_hit: res.cacheFinalHit,
    cache_final_key: res.cacheFinalKey,
    phase_timings_ms: {
      ...res.phaseTimingsMs,
      qc_loudness: Math.max(0, Date.now() - tQc0),
    },
  };
}

export { muatRencana, simpanRencana };
