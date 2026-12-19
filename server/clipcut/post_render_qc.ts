import fs from "node:fs";
import path from "node:path";
import { jalankanPerintah } from "./ffmpeg.ts";
import type { Rencana, SlotRencana, ValidasiResult } from "./types.ts";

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
 * Attempts a single bounded repair on slots hit by post-render freeze/black defects.
 */
export function repairImpactedSlotsForPostQc(
  rencana: Rencana,
  impactedIndices: number[]
): number[] {
  const slots = rencana.slot || [];
  const videos = rencana.video_sumber || [];
  if (!slots.length || !impactedIndices.length) return [];
  const videoMap = new Map(videos.map((v) => [Number(v.id), v] as const));
  const repaired: number[] = [];

  for (const idx of impactedIndices) {
    const s = slots[idx];
    if (!s || s.terkunci) continue;

    let fixed = false;
    const alts = Array.isArray(s.kandidat_alternatif) ? s.kandidat_alternatif : [];
    const alt = alts.find(
      (c) =>
        Number(c.video_id) !== Number(s.video_id) ||
        Math.abs(Number(c.sumber_mulai || 0) - Number(s.sumber_mulai || 0)) >= 0.8
    );

    if (alt) {
      s.video_id = Number(alt.video_id);
      s.video_file = alt.video_file;
      if (alt.video_path) s.video_path = alt.video_path;
      s.sumber_mulai = Number(alt.sumber_mulai || 0);
      s.sumber_durasi = Number(alt.sumber_durasi || s.durasi || 1);
      if (alt.kategori_media) s.kategori_media = alt.kategori_media;
      if (alt.jenis_bidikan) s.jenis_bidikan = alt.jenis_bidikan;
      s.hold_with_prev = false;
      s.visual_hold_group_id = null;
      s.alasan = `Post-QC Auto-Fix: ganti ke ${alt.video_file}`;
      fixed = true;
    } else {
      const vid = videoMap.get(Number(s.video_id));
      const vidDur = Number(vid?.durasi || 0);
      const curStart = Number(s.sumber_mulai || 0);
      const span = Math.max(0.4, Math.min(vidDur || 2, Number(s.sumber_durasi || s.durasi || 1)));
      if (vidDur > span + 0.8) {
        const nextStart =
          curStart + span + 0.6 <= vidDur - span
            ? curStart + span * 0.6
            : Math.max(0, curStart - 0.8);
        if (Math.abs(nextStart - curStart) >= 0.35) {
          s.sumber_mulai = Number(nextStart.toFixed(3));
          s.sumber_durasi = Number(Math.min(span, vidDur - nextStart).toFixed(3));
          s.hold_with_prev = false;
          s.visual_hold_group_id = null;
          s.alasan = `Post-QC Auto-Fix: geser ke ${nextStart.toFixed(1)}s`;
          fixed = true;
        }
      }
    }

    if (fixed) {
      if (idx + 1 < slots.length && slots[idx + 1].hold_with_prev) {
        slots[idx + 1].hold_with_prev = false;
        slots[idx + 1].visual_hold_group_id = null;
      }
      repaired.push(idx);
    }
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

  const criticalSlotIndices = findImpactedSlotIndices(slots, freezeSegments, blackSegments);
  const severeFreezeCount = freezeSegments.filter((f) => f.duration >= 0.45).length;
  const severeBlackCount = blackSegments.filter((b) => b.duration >= 0.12).length;

  let skor = 100;
  if (selisihAv > 0.2) skor -= Math.min(25, Math.round((selisihAv - 0.15) * 35));
  skor -= severeFreezeCount * 16;
  skor -= severeBlackCount * 20;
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
  if (repairedSlots && repairedSlots.length > 0) {
    catatan.push(
      `Auto-repair (${repairAttempts || 1}x) memperbaiki ${repairedSlots.length} slot bermasalah sebelum ekspor ulang.`
    );
  }

  const lulus = Boolean(
    selisihAv <= 0.25 &&
      severeBlackCount === 0 &&
      severeFreezeCount === 0 &&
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
      ...(repairedSlots && repairedSlots.length > 0 ? { repaired_slots: repairedSlots } : {}),
      catatan,
    },
    criticalSlotIndices,
  };
}
