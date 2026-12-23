import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  argumenDecodeAnalisisHwaccel,
  bangunExprSelectTigaTitik,
  hasilTigaTitikDariBuffer,
  jalankanPerintah,
  jalankanPerintahBuffer,
  tandaiDecodeAnalisisHwaccelGagal,
  verifikasiTigaTitikBatch,
  verifikasiTigaTitikKlip,
} from "./ffmpeg.ts";
import type { Rencana, SlotRencana, ValidasiResult } from "./types.ts";
import {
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
 * G18: segmen terang kosong (meja putih tanpa produk/model) dari
 * frame gray kecil output render. freezedetect/blackdetect tidak
 * menangkapnya: meja kosong bernoise kamera dan luma 0,84 bukan
 * hitam dan tidak beku persis, sehingga output nyata lolos QC
 * dengan layar kosong 3,8-6,1 dtk.
 * G19 kalibrasi ulang pada OUTPUT render (audit frame-g19):
 * ambang lama terang>=0,75 dikalibrasi frame sumber (0,86-0,89)
 * tetapi render menggelapkan meja kosong ke terang 0,596-0,742
 * sehingga plastik kosong 5,8 dtk lolos QC di kedua video.
 * Pemisah terukur output: terang>=0,55 + gelap<=0,08 + tepi
 * tengah ~0 (plastik RILIZA kecil di pojok atas, tengah datar).
 * Kemasan berisi terang 0,43-0,52/gelap 0,17 dan produk
 * terlipat terang 0,46-0,61/gelap 0,16-0,23 terpisah oleh
 * fraksi gelap produk di tengah frame.
 */
export function deteksiSegmenKosongTerang(
  buf: Buffer,
  fps: number,
  lebar: number,
  tinggi: number
): PostQcSegment[] {
  const ukuran = lebar * tinggi;
  if (!buf.length || ukuran <= 0 || fps <= 0) return [];
  const jumlahFrame = Math.floor(buf.length / ukuran);
  const kosong: boolean[] = [];
  for (let f = 0; f < jumlahFrame; f++) {
    let terang = 0;
    let gelap = 0;
    const off = f * ukuran;
    for (let i = 0; i < ukuran; i++) {
      const v = buf[off + i];
      if (v > 200) terang++;
      else if (v < 80) gelap++;
    }
    // Tepi tengah: rerata selisih absolut piksel bertetangga di
    // kotak tengah 50%x50%. Plastik kosong bermerek di pojok atas
    // memberi centerEdge ~0; produk berisi/terlipat di tengah
    // memberi tepi jauh lebih tinggi.
    const cx0 = Math.floor(lebar * 0.25);
    const cx1 = Math.ceil(lebar * 0.75);
    const cy0 = Math.floor(tinggi * 0.25);
    const cy1 = Math.ceil(tinggi * 0.75);
    let tepiTengah = 0;
    let hitungTepi = 0;
    for (let y = cy0; y < cy1; y++) {
      for (let x = cx0; x < cx1 - 1; x++) {
        tepiTengah += Math.abs(buf[off + y * lebar + x] - buf[off + y * lebar + x + 1]);
        hitungTepi++;
      }
    }
    const centerEdge = hitungTepi ? tepiTengah / hitungTepi / 255 : 0;
    kosong.push(
      terang / ukuran >= 0.55 && gelap / ukuran <= 0.08 && centerEdge <= 0.02
    );
  }
  const segmen: PostQcSegment[] = [];
  let i = 0;
  while (i < kosong.length) {
    if (!kosong[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < kosong.length && kosong[j]) j++;
    const durasi = (j - i) / fps;
    if (durasi >= 0.6) {
      segmen.push({
        start: Number((i / fps).toFixed(3)),
        end: Number((j / fps).toFixed(3)),
        duration: Number(durasi.toFixed(3)),
      });
    }
    i = j;
  }
  return segmen;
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
 * Gelombang 23: scan QC gabungan satu decode. Sebelumnya output hasil
 * render di-decode penuh tiga kali sesudah render (freeze/black resolusi
 * penuh, kosong-terang 3fps, batch tiga titik). Kini satu proses ffmpeg
 * split menghasilkan ketiganya: filter tiap cabang, ambang, frame titik,
 * dan buffer kosong persis sama dengan pass terpisah (terverifikasi test
 * G23), jadi laporan QC tidak berubah. hasilCek null berarti jumlah
 * frame titik tidak cocok dan pemanggil jatuh ke cek per slot lama;
 * kegagalan proses melempar agar pemanggil menjalankan jalur lama utuh.
 * Kill-switch: KATAKLIP_QC_GABUNGAN=0.
 */
export function qcGabunganDinonaktifkanDariEnv(
  env: Record<string, string | undefined> = process.env
): boolean {
  const v = String(env.KATAKLIP_QC_GABUNGAN || "").trim().toLowerCase();
  return v === "0" || v === "false" || v === "off" || v === "no";
}

export async function scanQcGabungan(params: {
  outputPath: string;
  durVideo: number;
  windows: Array<{ startSec: number; endSec: number }>;
  fpsVideo: number;
}): Promise<{
  freezeSegments: PostQcSegment[];
  blackSegments: PostQcSegment[];
  blankSegments: PostQcSegment[];
  hasilCek: Array<Awaited<ReturnType<typeof verifikasiTigaTitikKlip>>> | null;
}> {
  const { outputPath, durVideo, windows, fpsVideo } = params;
  const { exprSelect, indeksUnik } = bangunExprSelectTigaTitik(windows, fpsVideo);
  const adaTitik = indeksUnik.length > 0;
  const folderTmp = fs.mkdtempSync(path.join(os.tmpdir(), "kataklip-qc-g23-"));
  try {
    const blankPath = path.join(folderTmp, "blank.raw");
    const ptsPath = path.join(folderTmp, "pts.raw");
    const graf = adaTitik
      ? "[0:v]split=3[vf][vb][vp];" +
        "[vf]freezedetect=n=0.002:d=0.45,blackdetect=d=0.1:pix_th=0.08[vfreeze];" +
        "[vb]fps=3,scale=72:128:flags=area,format=gray[vblank];" +
        `[vp]select='${exprSelect}',scale=48:48:flags=area,format=gray[vpts]`
      : "[0:v]split=2[vf][vb];" +
        "[vf]freezedetect=n=0.002:d=0.45,blackdetect=d=0.1:pix_th=0.08[vfreeze];" +
        "[vb]fps=3,scale=72:128:flags=area,format=gray[vblank]";
    const jalankan = (inputArgs: string[]) =>
      jalankanPerintah(
        "ffmpeg",
        [
          "-y",
          ...inputArgs,
          "-i",
          path.resolve(outputPath),
          "-filter_complex",
          graf,
          "-map",
          "[vfreeze]",
          "-an",
          "-f",
          "null",
          "-",
          "-map",
          "[vblank]",
          "-an",
          "-f",
          "rawvideo",
          blankPath,
          ...(adaTitik
            ? ["-map", "[vpts]", "-an", "-fps_mode", "vfr", "-f", "rawvideo", ptsPath]
            : []),
        ],
        undefined,
        { timeoutMs: 60_000 }
      );
    const hwArgs = await argumenDecodeAnalisisHwaccel();
    let detect;
    try {
      detect = await jalankan(hwArgs);
    } catch (hwErr) {
      if (!hwArgs.length) throw hwErr;
      tandaiDecodeAnalisisHwaccelGagal();
      detect = await jalankan([]);
    }
    const parsed = parseFfmpegFreezeBlackOutput(
      detect.stderr || detect.stdout,
      durVideo
    );
    const blankBuf = fs.readFileSync(blankPath);
    const blankSegments = deteksiSegmenKosongTerang(blankBuf, 3, 72, 128);
    let hasilCek: Array<Awaited<ReturnType<typeof verifikasiTigaTitikKlip>>> | null =
      null;
    if (adaTitik) {
      hasilCek = hasilTigaTitikDariBuffer(
        fs.readFileSync(ptsPath),
        windows,
        fpsVideo
      );
    } else if (windows.length) {
      hasilCek = hasilTigaTitikDariBuffer(Buffer.alloc(0), windows, fpsVideo);
    }
    return {
      freezeSegments: parsed.freezeSegments,
      blackSegments: parsed.blackSegments,
      blankSegments,
      hasilCek,
    };
  } finally {
    try {
      fs.rmSync(folderTmp, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup failure
    }
  }
}

/**
 * Attempts a single bounded repair on slots hit by post-render freeze/black/no-product defects.
 * Only replaces with verified product-visible alternatives (never blindly shifts into unverified frames).
 */
export async function inspectRenderedVideoQuality(params: {
  outputPath: string;
  rencana: Rencana;
  validasiPraRender?: ValidasiResult | null;
  repairedSlots?: number[];
  repairAttempts?: number;
  skipFullFrameScan?: boolean;
}): Promise<{
  report: PostRenderQcReport;
  criticalSlotIndices: number[];
  /** Scan frame benar-benar berjalan (atau memang dilewati preset). */
  scan_ok: boolean;
}> {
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
  let fpsVideo = Number(
    (rencana.pengaturan as Record<string, unknown> | undefined)?.fps || 30
  );

  if (fs.existsSync(outputPath)) {
    try {
      const probe = await jalankanPerintah(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "stream=codec_type,duration,r_frame_rate:format=duration",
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
      const fpsProbe = (() => {
        const raw = String(
          (vStream as { r_frame_rate?: string } | undefined)?.r_frame_rate || ""
        );
        const [num, den] = raw.split("/").map(Number);
        return den > 0 && num > 0 ? num / den : 0;
      })();
      if (fpsProbe > 0) fpsVideo = fpsProbe;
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
  let blankSegments: PostQcSegment[] = [];
  // Gelombang 23: hasil cek tiga titik dari scan gabungan satu decode
  // (null + qcGabunganBerhasil = jumlah frame titik tidak cocok, jatuh
  // ke cek per slot; gabungan gagal total = jalur lama utuh di bawah).
  let hasilCekGabungan: Array<
    Awaited<ReturnType<typeof verifikasiTigaTitikKlip>>
  > | null = null;
  let qcGabunganBerhasil = false;
  let scanFrameBerhasil = skipFullFrameScan;

  if (!skipFullFrameScan && fs.existsSync(outputPath)) {
    if (!qcGabunganDinonaktifkanDariEnv()) {
      try {
        const windowsQc =
          slots.length > 0 && slots.length <= 24
            ? slots.map((sl) => {
                const sa = Number(sl.mulai || 0);
                const sb = Math.min(
                  durVideo,
                  Number(sl.akhir || sa + Number(sl.durasi || 0.5))
                );
                return { startSec: sa, endSec: sb };
              })
            : [];
        const gabungan = await scanQcGabungan({
          outputPath,
          durVideo,
          windows: windowsQc,
          fpsVideo,
        });
        freezeSegments = gabungan.freezeSegments;
        blackSegments = gabungan.blackSegments;
        blankSegments = gabungan.blankSegments;
        hasilCekGabungan = gabungan.hasilCek;
        qcGabunganBerhasil = true;
        scanFrameBerhasil = true;
      } catch (gabunganErr) {
        console.warn(
          "[qc] Scan gabungan gagal, fallback jalur terpisah:",
          (gabunganErr as Error)?.message || gabunganErr
        );
      }
    }
  }

  if (!skipFullFrameScan && fs.existsSync(outputPath) && !qcGabunganBerhasil) {
    try {
      // Gelombang 17: decode VideoToolbox di macOS (hasil eksak),
      // retry CPU bila gagal. Resolusi deteksi tidak diturunkan:
      // pengukuran menunjukkan decode mendominasi dan scale tambahan
      // justru memperlambat. Output video tidak disentuh.
      const jalankanScan = (inputArgs: string[]) =>
        jalankanPerintah(
          "ffmpeg",
          [
            ...inputArgs,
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
      const hwArgs = await argumenDecodeAnalisisHwaccel();
      // G18: scan meja/latar terang kosong berjalan sejajar dengan
      // freeze/black (decode kecil 3fps), bukan serial sesudahnya.
      const jalankanScanKosong = async (inputArgs: string[]) => {
        const buf = await jalankanPerintahBuffer(
          "ffmpeg",
          [
            "-v",
            "error",
            ...inputArgs,
            "-i",
            path.resolve(outputPath),
            "-an",
            "-vf",
            "fps=3,scale=72:128:flags=area,format=gray",
            "-f",
            "rawvideo",
            "-",
          ],
          20_000
        );
        return deteksiSegmenKosongTerang(buf, 3, 72, 128);
      };
      const janjiKosong = (async () => {
        try {
          return await jalankanScanKosong(hwArgs);
        } catch {
          if (!hwArgs.length) return [];
          try {
            return await jalankanScanKosong([]);
          } catch {
            return [];
          }
        }
      })();
      let detect;
      try {
        detect = await jalankanScan(hwArgs);
      } catch (hwErr) {
        if (!hwArgs.length) throw hwErr;
        tandaiDecodeAnalisisHwaccelGagal();
        detect = await jalankanScan([]);
      }
      const parsed = parseFfmpegFreezeBlackOutput(detect.stderr || detect.stdout, durVideo);
      scanFrameBerhasil = true;
      freezeSegments = parsed.freezeSegments;
      blackSegments = parsed.blackSegments;
      blankSegments = await janjiKosong;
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
  // G18: slot yang tertimpa segmen terang kosong adalah kritis.
  for (const idx of findImpactedSlotIndices(slots, blankSegments, [])) {
    criticalSlotSet.add(idx);
  }
  const { noProductSlots, unusableFallbackSlots } = findAffiliateNoProductSlotIndices(slots);
  const midWordCutSlots = findMidWordCutSlotIndices(slots);
  const edgeDefectSlots: number[] = [];

  if (!skipFullFrameScan && fs.existsSync(outputPath) && slots.length > 0 && slots.length <= 24) {
    // Gelombang 17: cek tiga titik semua slot dalam satu pass decode
    // (frame dan ambang yang sama persis); dulu 3 spawn ffmpeg per
    // slot. Kegagalan batch jatuh ke cara per slot lama.
    const windows = slots.map((sl) => {
      const sa = Number(sl.mulai || 0);
      const sb = Math.min(durVideo, Number(sl.akhir || sa + Number(sl.durasi || 0.5)));
      return { startSec: sa, endSec: sb };
    });
    let hasilCek: Array<Awaited<ReturnType<typeof verifikasiTigaTitikKlip>> | null> =
      hasilCekGabungan && hasilCekGabungan.length === slots.length
        ? hasilCekGabungan
        : new Array(slots.length).fill(null);
    const cekDariGabungan = Boolean(
      hasilCekGabungan && hasilCekGabungan.length === slots.length
    );
    try {
      if (!cekDariGabungan) {
        // Scan gabungan sudah berjalan tetapi frame titik tidak cocok:
        // langsung per slot, jangan decode batch ulang yang sama.
        if (qcGabunganBerhasil) throw new Error("frame titik gabungan tidak cocok");
        hasilCek = await verifikasiTigaTitikBatch(outputPath, windows, fpsVideo);
      }
    } catch {
      let kursorCek = 0;
      await Promise.all(
        Array.from({ length: Math.min(3, slots.length) }, async () => {
          while (kursorCek < slots.length) {
            const i = kursorCek++;
            const w = windows[i];
            if (w.endSec - w.startSec < 0.45) continue;
            hasilCek[i] = await verifikasiTigaTitikKlip(
              outputPath,
              w.startSec,
              w.endSec
            ).catch(() => null);
          }
        })
      );
    }
    for (let i = 0; i < slots.length; i++) {
      const check = hasilCek[i];
      if (check && (check.startBad || check.midBad || check.endBad)) {
        edgeDefectSlots.push(i);
        if (!slots[i].terkunci && check.midBad) criticalSlotSet.add(i);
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
  skor -= blankSegments.length * 25;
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
  if (blankSegments.length > 0) {
    catatan.push(
      `Terdeteksi ${blankSegments.length} segmen layar kosong terang (${blankSegments
        .map((b) => `${b.start.toFixed(1)}-${b.end.toFixed(1)}s`)
        .join(", ")}).`
    );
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
      blankSegments.length === 0 &&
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
      blank_segments: blankSegments.slice(0, 8),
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
    scan_ok: scanFrameBerhasil,
  };
}
