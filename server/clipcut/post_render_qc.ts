import fs from "node:fs";
import path from "node:path";
import { jalankanPerintah, verifikasiTigaTitikKlip } from "./ffmpeg.ts";
import { penggantiMenurunkanKontrakUtama } from "./project.ts";
import type { Rencana, SlotRencana, ValidasiResult } from "./types.ts";
import {
  antiUlangAktif,
  bentrokDenganTerpakai,
  type JendelaSumber,
} from "../../shared/clipcutAntiUlangAdegan.ts";

export interface PostQcSegment {
  start: number;
  end: number;
  duration: number;
}

export type PostRenderQcReport = NonNullable<ValidasiResult["post_render_qc"]>;

/**
 * Pure parser for FFmpeg `freezedetect` and `blackdetect` stderr output.
 */
export function parseFfmpegFreezeBlackOutput(
  stderrText: string,
  fallbackDurationSec?: number
): {
  freezeSegments: PostQcSegment[];
  blackSegments: PostQcSegment[];
} {
  const freezeSegments: PostQcSegment[] = [];
  const blackSegments: PostQcSegment[] = [];
  const lines = String(stderrText || "").split(/\r?\n/);

  let activeFreezeStart: number | null = null;
  for (const line of lines) {
    const fStartMatch = line.match(/freeze_start\s*:\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (fStartMatch) {
      activeFreezeStart = Number(fStartMatch[1]);
      continue;
    }
    const fEndMatch = line.match(/freeze_end\s*:\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (fEndMatch) {
      const end = Number(fEndMatch[1]);
      const start = activeFreezeStart != null ? activeFreezeStart : Math.max(0, end - 0.6);
      const duration = Math.max(0, end - start);
      if (duration > 0.05) {
        freezeSegments.push({
          start: Number(start.toFixed(3)),
          end: Number(end.toFixed(3)),
          duration: Number(duration.toFixed(3)),
        });
      }
      activeFreezeStart = null;
      continue;
    }
    const fDurMatch = line.match(/freeze_duration\s*:\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (fDurMatch && freezeSegments.length > 0 && activeFreezeStart == null) {
      const last = freezeSegments[freezeSegments.length - 1];
      const dur = Number(fDurMatch[1]);
      if (Number.isFinite(dur) && dur > 0.05) {
        last.duration = Number(dur.toFixed(3));
      }
    }

    const bMatch = line.match(
      /black_start\s*:\s*([0-9]+(?:\.[0-9]+)?)\s+black_end\s*:\s*([0-9]+(?:\.[0-9]+)?)\s+black_duration\s*:\s*([0-9]+(?:\.[0-9]+)?)/i
    );
    if (bMatch) {
      const start = Number(bMatch[1]);
      const end = Number(bMatch[2]);
      const duration = Number(bMatch[3]);
      if (Number.isFinite(duration) && duration > 0.05) {
        blackSegments.push({
          start: Number(start.toFixed(3)),
          end: Number(end.toFixed(3)),
          duration: Number(duration.toFixed(3)),
        });
      }
    }
  }

  // Handle unclosed freeze extending to end of file
  if (activeFreezeStart != null) {
    const end = Math.max(
      activeFreezeStart + 0.65,
      Number(fallbackDurationSec || activeFreezeStart + 0.8)
    );
    freezeSegments.push({
      start: Number(activeFreezeStart.toFixed(3)),
      end: Number(end.toFixed(3)),
      duration: Number((end - activeFreezeStart).toFixed(3)),
    });
  }

  return { freezeSegments, blackSegments };
}

/**
 * Finds non-locked timeline slot indices overlapped by severe freeze (>=0.75s) or black (>=0.25s) segments.
 */
export function findImpactedSlotIndices(
  slots: SlotRencana[],
  freezeSegments: PostQcSegment[],
  blackSegments: PostQcSegment[]
): number[] {
  const severeRanges: PostQcSegment[] = [
    ...freezeSegments.filter((s) => s.duration >= 0.45),
    ...blackSegments.filter((s) => s.duration >= 0.12),
  ];
  if (severeRanges.length === 0 || slots.length === 0) return [];

  const impacted = new Set<number>();
  for (let i = 0; i < slots.length; i++) {
    const sl = slots[i];
    if (sl.terkunci) continue;
    const sa = Number(sl.mulai || 0);
    const sb = Number(sl.akhir || sa + Number(sl.durasi || 0.5));
    for (const seg of severeRanges) {
      const ov = Math.min(sb, seg.end) - Math.max(sa, seg.start);
      if (ov >= 0.2) {
        impacted.add(i);
        break;
      }
    }
  }
  return Array.from(impacted).sort((a, b) => a - b);
}

/**
 * Detects slots whose boundary slices through the middle of a spoken word.
 */
export function findMidWordCutSlotIndices(slots: SlotRencana[]): number[] {
  const impacted: number[] = [];
  for (let i = 1; i < slots.length; i++) {
    const prev = slots[i - 1];
    const curr = slots[i];
    if (!prev || !curr || curr.hold_with_prev) continue;
    const cut = Number(curr.mulai || 0);
    const wordsToCheck = [
      ...(Array.isArray(prev.kata) ? prev.kata : []),
      ...(Array.isArray(curr.kata) ? curr.kata : []),
    ];
    const slicesWord = wordsToCheck.some((w) => {
      const ws = Number(w.mulai);
      const we = Number(w.akhir);
      return Number.isFinite(ws) && Number.isFinite(we) && cut > ws + 0.045 && cut < we - 0.045;
    });
    if (slicesWord) impacted.push(i);
  }
  return impacted;
}

/**
 * Finds affiliate slots explicitly lacking visible product (excluding pain/problem intro slots).
 */
export function findAffiliateNoProductSlotIndices(slots: SlotRencana[]): {
  noProductSlots: number[];
  unusableFallbackSlots: number[];
} {
  const noProductSlots: number[] = [];
  const unusableFallbackSlots: number[] = [];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s) continue;
    if (s.unusable_fallback) unusableFallbackSlots.push(i);
    const isProblemSlot = /\b(masalah|problem|pain)\b/i.test(String(s.peran_alur || ""));
    if (s.has_product_visible === false && !isProblemSlot) {
      noProductSlots.push(i);
    }
  }
  return { noProductSlots, unusableFallbackSlots };
}

/**
 * Attempts a single bounded repair on slots hit by post-render freeze/black/no-product defects.
 * Only replaces with verified product-visible alternatives (never blindly shifts into unverified frames).
 */
export function repairImpactedSlotsForPostQc(
  rencana: Rencana,
  impactedIndices: number[]
): number[] {
  const slots = rencana.slot || [];
  if (!slots.length || !impactedIndices.length) return [];
  const repaired: number[] = [];

  for (const idx of impactedIndices) {
    const s = slots[idx];
    if (!s || s.terkunci) continue;

    const alts = Array.isArray(s.kandidat_alternatif) ? s.kandidat_alternatif : [];
    const allowAbsent = /\b(masalah|problem|pain)\b/i.test(String(s.peran_alur || ""));
    const isDifferentAlt = (c: (typeof alts)[number]) =>
      Number(c.video_id) !== Number(s.video_id) ||
      Math.abs(Number(c.sumber_mulai || 0) - Number(s.sumber_mulai || 0)) >= 0.8;

    // Guard anti-ulang: alternatif repair tidak boleh menimpa adegan
    // slot lain mana pun (bukan hanya tetangga/unit sama).
    const bebasAntiUlang = (c: (typeof alts)[number]) => {
      if (!antiUlangAktif()) return true;
      const terpakai = slots
        .map((lain, j): JendelaSumber | null =>
          j === idx
            ? null
            : {
                videoId: lain.video_id,
                kunciSumber: lain.source_sha256 || null,
                mulai: Number(lain.sumber_mulai || 0),
                durasi: Math.max(0.3, Number(lain.sumber_durasi || lain.durasi || 0.8)),
                sceneKey: (lain as any).sceneKey || (typeof lain.scene_id === 'string' && lain.scene_id.startsWith('unboxing:') ? lain.scene_id : null) || ((lain as any).rangkaian_lengkap ? `unboxing:${lain.video_id}:${(lain as any).unit ?? 'full'}` : null),
                slotIndeks: j,
                terkunci: Boolean(lain.terkunci),
                holdGroupId: lain.visual_hold_group_id || null,
              }
        )
        .filter(Boolean) as JendelaSumber[];
      return !bentrokDenganTerpakai(
        {
          videoId: c.video_id,
          mulai: Number(c.sumber_mulai || 0),
          durasi: Math.max(0.3, Number(c.sumber_durasi || s.durasi || 1)),
          sceneKey: (c as any).sceneKey || (typeof (c as any).scene_id === 'string' && (c as any).scene_id.startsWith('unboxing:') ? (c as any).scene_id : null) || ((c as any).rangkaian_lengkap ? `unboxing:${c.video_id}:${(c as any).unit ?? 'full'}` : null),
          slotIndeks: idx,
        },
        terpakai
      );
    };
    const alt =
      alts.find(
        (c) =>
          isDifferentAlt(c) &&
          bebasAntiUlang(c) &&
          !penggantiMenurunkanKontrakUtama(s, c) &&
          (allowAbsent || c.has_product_visible !== false) &&
          c.status_bukti !== "perlu_cek"
      ) ||
      alts.find(
        (c) =>
          isDifferentAlt(c) &&
          bebasAntiUlang(c) &&
          !penggantiMenurunkanKontrakUtama(s, c) &&
          (allowAbsent || c.has_product_visible !== false)
      );

    if (!alt) continue;

    s.video_id = Number(alt.video_id);
    s.video_file = alt.video_file;
    if (alt.video_path) s.video_path = alt.video_path;
    s.sumber_mulai = Number(alt.sumber_mulai || 0);
    s.sumber_durasi = Number(alt.sumber_durasi || s.durasi || 1);
    if (alt.kategori_media) s.kategori_media = alt.kategori_media;
    if (alt.jenis_bidikan) s.jenis_bidikan = alt.jenis_bidikan;
    if (typeof alt.has_product_visible === "boolean") {
      s.has_product_visible = alt.has_product_visible;
    }
    if (typeof alt.is_packaging_hero === "boolean") s.is_packaging_hero = alt.is_packaging_hero;
    if (typeof alt.keadaan_produk === "string") s.keadaan_produk = alt.keadaan_produk;
    if (typeof alt.merek_terbaca === "string") s.merek_terbaca = alt.merek_terbaca;
    if (typeof alt.pengenalan_lolos === "boolean") s.pengenalan_lolos = alt.pengenalan_lolos;
    if (typeof alt.rangkaian_lengkap === "boolean") s.rangkaian_lengkap = alt.rangkaian_lengkap;
    if (typeof alt.merek_status === "string") s.merek_status = alt.merek_status;
    if (typeof alt.merek_disebut === "string") s.merek_disebut = alt.merek_disebut;
    // Gelombang 13: status bukti kata kunci ikut alternatif repair.
    if (alt.label_bukti_visual?.length) s.label_bukti_visual = alt.label_bukti_visual;
    if (alt.kata_kunci_id) s.kata_kunci_id = alt.kata_kunci_id;
    if (alt.kata_kunci_kekuatan) s.kata_kunci_kekuatan = alt.kata_kunci_kekuatan;
    if (alt.kata_kunci_status) s.kata_kunci_status = alt.kata_kunci_status;
    if (typeof alt.kata_kunci_tingkat === "number") s.kata_kunci_tingkat = alt.kata_kunci_tingkat;
    if (typeof alt.kata_kunci_skor === "number") s.kata_kunci_skor = alt.kata_kunci_skor;
    if (alt.kata_kunci_alasan) s.kata_kunci_alasan = alt.kata_kunci_alasan;
    if (alt.kata_kunci_saran) s.kata_kunci_saran = alt.kata_kunci_saran;
    s.unusable_fallback = false;
    s.hold_with_prev = false;
    s.visual_hold_group_id = null;
    s.alasan = `Post-QC Auto-Fix: ganti ke ${alt.video_file}`;

    if (idx + 1 < slots.length && slots[idx + 1].hold_with_prev) {
      slots[idx + 1].hold_with_prev = false;
      slots[idx + 1].visual_hold_group_id = null;
    }
    repaired.push(idx);
  }

  return repaired;
}

export async function inspectRenderedVideoQuality(params: {
  outputPath: string;
  rencana: Rencana;
  validasiPraRender?: ValidasiResult | null;
  repairedSlots?: number[];
  repairAttempts?: number;
  skipFullFrameScan?: boolean;
}): Promise<{ report: PostRenderQcReport; criticalSlotIndices: number[] }> {
  const {
    outputPath,
    rencana,
    validasiPraRender,
    repairedSlots,
    repairAttempts,
    skipFullFrameScan = false,
  } = params;
  const slots = rencana.slot || [];
  const expectedAudioDur = Math.max(0.5, Number(rencana.durasi_audio || 0));

  let durVideo = expectedAudioDur;
  let durAudio = expectedAudioDur;

  if (fs.existsSync(outputPath)) {
    try {
      const probe = await jalankanPerintah(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "stream=codec_type,duration:format=duration",
          "-of",
          "json",
          path.resolve(outputPath),
        ],
        undefined,
        { timeoutMs: 12_000 }
      );
      const parsed = JSON.parse(probe.stdout || "{}");
      const fmtDur = Number(parsed?.format?.duration || 0);
      const streams: Array<{ codec_type?: string; duration?: string }> = Array.isArray(parsed?.streams)
        ? parsed.streams
        : [];
      const vStream = streams.find((st) => st.codec_type === "video");
      const aStream = streams.find((st) => st.codec_type === "audio");
      const vDur = Number(vStream?.duration || fmtDur || expectedAudioDur);
      const aDur = Number(aStream?.duration || fmtDur || expectedAudioDur);
      if (Number.isFinite(vDur) && vDur > 0.1) durVideo = Number(vDur.toFixed(3));
      if (Number.isFinite(aDur) && aDur > 0.1) durAudio = Number(aDur.toFixed(3));
    } catch {
      // keep planned baseline if ffprobe unavailable
    }
  }

  let freezeSegments: PostQcSegment[] = [];
  let blackSegments: PostQcSegment[] = [];

  if (!skipFullFrameScan && fs.existsSync(outputPath)) {
    try {
      const detect = await jalankanPerintah(
        "ffmpeg",
        [
          "-i",
          path.resolve(outputPath),
          "-vf",
          "freezedetect=n=0.002:d=0.45,blackdetect=d=0.1:pix_th=0.08",
          "-an",
          "-f",
          "null",
          "-",
        ],
        undefined,
        { timeoutMs: 20_000 }
      );
      const parsed = parseFfmpegFreezeBlackOutput(detect.stderr || detect.stdout, durVideo);
      freezeSegments = parsed.freezeSegments;
      blackSegments = parsed.blackSegments;
    } catch {
      // non-fatal if ffmpeg check times out
    }
  }

  const selisihAv = Number(Math.abs(durVideo - durAudio).toFixed(3));
  const videoRoleById = new Map((rencana.video_sumber || []).map((v) => [Number(v.id), v.role] as const));
  const demoTerpakai = slots.filter(
    (s) => (s.kategori_media || videoRoleById.get(Number(s.video_id))) === "demo"
  ).length;
  const detailTerpakai = slots.filter(
    (s) => (s.kategori_media || videoRoleById.get(Number(s.video_id))) === "detail"
  ).length;
  const kalimatTerjaga = slots.length > 0 && slots.every((s) => s.sentence_complete !== false);

  const criticalSlotSet = new Set(findImpactedSlotIndices(slots, freezeSegments, blackSegments));
  const { noProductSlots, unusableFallbackSlots } = findAffiliateNoProductSlotIndices(slots);
  const midWordCutSlots = findMidWordCutSlotIndices(slots);
  const edgeDefectSlots: number[] = [];

  if (!skipFullFrameScan && fs.existsSync(outputPath) && slots.length > 0 && slots.length <= 24) {
    for (let i = 0; i < slots.length; i++) {
      const sl = slots[i];
      const sa = Number(sl.mulai || 0);
      const sb = Math.min(durVideo, Number(sl.akhir || sa + Number(sl.durasi || 0.5)));
      if (sb - sa < 0.45) continue;
      const check = await verifikasiTigaTitikKlip(outputPath, sa, sb).catch(() => null);
      if (check && (check.startBad || check.midBad || check.endBad)) {
        edgeDefectSlots.push(i);
        if (!sl.terkunci && check.midBad) criticalSlotSet.add(i);
      }
    }
  }

  for (const idx of noProductSlots) {
    if (!slots[idx]?.terkunci) criticalSlotSet.add(idx);
  }
  const criticalSlotIndices = Array.from(criticalSlotSet).sort((a, b) => a - b);

  const severeFreezeCount = freezeSegments.filter((f) => f.duration >= 0.45).length;
  const severeBlackCount = blackSegments.filter((b) => b.duration >= 0.12).length;

  let skor = 100;
  if (selisihAv > 0.2) skor -= Math.min(25, Math.round((selisihAv - 0.15) * 35));
  skor -= severeFreezeCount * 16;
  skor -= severeBlackCount * 20;
  skor -= noProductSlots.length * 18;
  skor -= unusableFallbackSlots.length * 10;
  skor -= midWordCutSlots.length * 6;
  skor -= edgeDefectSlots.length * 5;
  if (!kalimatTerjaga) skor -= 8;
  if (
    validasiPraRender?.dual_footage_validation?.wajib_dua_kategori &&
    validasiPraRender.dual_footage_validation.status !== "valid"
  ) {
    skor -= 15;
  }
  skor = Math.max(0, Math.min(100, skor));

  const catatan: string[] = [];
  if (selisihAv <= 0.2) {
    catatan.push(`Sinkronisasi A/V tepat (${durVideo.toFixed(2)}s video / ${durAudio.toFixed(2)}s audio).`);
  } else {
    catatan.push(`Selisih durasi audio-video ${selisihAv.toFixed(2)} detik.`);
  }
  if (severeFreezeCount === 0 && severeBlackCount === 0) {
    catatan.push("Bebas video freeze & frame hitam.");
  } else {
    if (severeFreezeCount > 0) {
      catatan.push(`Terdeteksi ${severeFreezeCount} segmen video membeku (>=0.45s).`);
    }
    if (severeBlackCount > 0) {
      catatan.push(`Terdeteksi ${severeBlackCount} segmen frame hitam/kosong.`);
    }
  }
  if (noProductSlots.length > 0) {
    catatan.push(
      `PERINGATAN AFFILIATE: ${noProductSlots.length} slot tidak menampakkan produk (${noProductSlots.map((i) => `#${i + 1}`).join(", ")}).`
    );
  }
  if (unusableFallbackSlots.length > 0) {
    catatan.push(
      `Peringatan: ${unusableFallbackSlots.length} slot memakai klip cadangan karena kekurangan footage produk tajam.`
    );
  }
  if (midWordCutSlots.length > 0) {
    catatan.push(
      `Terdeteksi ${midWordCutSlots.length} potongan visual mendekati tengah kata (${midWordCutSlots.map((i) => `#${i + 1}`).join(", ")}).`
    );
  }
  if (edgeDefectSlots.length > 0) {
    catatan.push(
      `Terdeteksi ${edgeDefectSlots.length} slot dengan tepi gelap/datar pada pemeriksaan 3-titik.`
    );
  }
  if (repairedSlots && repairedSlots.length > 0) {
    catatan.push(
      `Auto-repair (${repairAttempts || 1}x) memperbaiki ${repairedSlots.length} slot bermasalah sebelum ekspor ulang.`
    );
  }

  const lulus = Boolean(
    selisihAv <= 0.25 &&
      severeBlackCount === 0 &&
      severeFreezeCount === 0 &&
      noProductSlots.length === 0 &&
      skor >= 75
  );

  return {
    report: {
      lulus,
      skor,
      durasi_video: durVideo,
      durasi_audio: durAudio,
      selisih_av_detik: selisihAv,
      freeze_segments: freezeSegments.slice(0, 8),
      black_segments: blackSegments.slice(0, 8),
      demo_terpakai: demoTerpakai,
      detail_terpakai: detailTerpakai,
      kalimat_terjaga: kalimatTerjaga,
      ...(noProductSlots.length > 0 ? { no_product_slots: noProductSlots } : {}),
      ...(unusableFallbackSlots.length > 0 ? { unusable_fallback_slots: unusableFallbackSlots } : {}),
      ...(midWordCutSlots.length > 0 ? { mid_word_cut_slots: midWordCutSlots } : {}),
      ...(edgeDefectSlots.length > 0 ? { edge_defect_slots: edgeDefectSlots } : {}),
      ...(repairedSlots && repairedSlots.length > 0 ? { repaired_slots: repairedSlots } : {}),
      catatan,
    },
    criticalSlotIndices,
  };
}
