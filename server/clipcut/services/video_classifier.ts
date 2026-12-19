import fs from "node:fs";
import path from "node:path";
import { jalankanPerintah, jalankanPerintahBuffer } from "../ffmpeg.ts";
import type { AssetBucket, SmartClassifierHints } from "../types.ts";
import { tokenizeRelativePath } from "./audio_classifier.ts";

const DETAIL_KEYWORDS = [
  "detail",
  "closeup",
  "close_up",
  "cu",
  "macro",
  "tekstur",
  "texture",
  "kemasan",
  "box",
  "packaging",
  "unbox",
  "unboxing",
  "botol",
  "label",
  "bahan",
  "kain",
  "jahitan",
  "stitch",
  "produk",
  "product",
  "pack",
  "kancing",
  "resleting",
  "zipper",
  "saku",
  "pocket",
  "kerah",
  "tag",
  "lipat",
  "serat",
  "tile",
  "keramik",
  "ubin",
  "granit",
  "marmer",
  "lantai",
  "dinding",
  "permukaan",
  "finishing",
  "motif",
  "corak",
  "pola",
  "pattern",
  "kilap",
  "glossy",
  "matte",
  "doff",
  "lapisan",
  "detail_produk",
];

// Note: "tangan" intentionally excluded from DEMO_KEYWORDS because hand close-ups
// holding/showing fabric texture/stitching belong in Detail Produk unless paired
// with explicit usage verbs like "oles", "semprot", "apply", or "pakai".
const DEMO_KEYWORDS = [
  "demo",
  "pakai",
  "pemakaian",
  "dipakai",
  "use",
  "usage",
  "apply",
  "oles",
  "semprot",
  "tryon",
  "try_on",
  "tutorial",
  "cara",
  "before",
  "after",
  "hasil",
  "review",
  "wajah",
  "model",
  "dikenakan",
  "test",
  "uji",
  "action",
  "fullbody",
  "full_body",
  "halfbody",
  "half_body",
  "setengah_badan",
  "peragaan",
  "peragakan",
  "goyang",
  "kibas",
  "fitting",
  "fit",
  "ootd",
  "gerakan",
  "badan",
  "coba",
  "cobain",
  "jalan",
  "jongkok",
  "berdiri",
  "talent",
  "host",
];

const UMUM_KEYWORDS = [
  "umum",
  "broll",
  "b_roll",
  "transisi",
  "aesthetic",
  "latar",
  "background",
  "filler",
];

export interface VideoVisualSignals {
  globalMotion: number;
  edgeMotion: number;
  centerMotion: number;
  upperMotion: number;
  lowerMotion: number;
  activeRowSpan: number;
  upperSkinRatio: number;
  tripodRatio: number;
  framesAnalyzed: number;
}

export interface VideoClassificationResult {
  bucket: Extract<AssetBucket, "detail" | "demo" | "umum">;
  confidence: number;
  needs_review: boolean;
  reasons: string[];
  thumb_ready: boolean;
  motion_score: number | null;
  visual_signals?: VideoVisualSignals | null;
}

function countKeywordHits(
  keywords: string[],
  allTokens: Set<string>,
  stemLower: string
): number {
  let count = 0;
  for (const kw of keywords) {
    if (allTokens.has(kw) || (kw.length >= 4 && stemLower.includes(kw))) {
      count += 1;
    }
  }
  return count;
}

export function scoreVideoFromPath(params: {
  relativePath: string;
  sha256?: string;
  hints?: SmartClassifierHints;
}): {
  detailScore: number;
  demoScore: number;
  umumScore: number;
  reasons: string[];
  hasDecisivePathHint: boolean;
  shaOverrideBucket: Extract<AssetBucket, "detail" | "demo" | "umum"> | null;
} {
  let detailScore = 0;
  let demoScore = 0;
  let umumScore = 0;
  const reasons: string[] = [];

  if (params.sha256 && params.hints?.sha256_overrides?.[params.sha256]) {
    const ov = params.hints.sha256_overrides[params.sha256];
    if (ov === "detail" || ov === "demo" || ov === "umum") {
      if (ov === "detail") detailScore += 80;
      else if (ov === "demo") demoScore += 80;
      else umumScore += 80;
      reasons.push("Mengingat koreksi manual Anda sebelumnya");
      return {
        detailScore,
        demoScore,
        umumScore,
        reasons,
        hasDecisivePathHint: true,
        shaOverrideBucket: ov,
      };
    }
  }

  const { folderSlugs, folderTokens, fileTokens, prefixToken } = tokenizeRelativePath(
    params.relativePath
  );
  const stemLower = path
    .basename(params.relativePath, path.extname(params.relativePath))
    .toLowerCase();

  // Learned folder & prefix hints per project
  if (params.hints?.folder_tokens) {
    const folderKeys = Array.from(new Set([...folderSlugs, ...folderTokens]));
    for (const ft of folderKeys) {
      const learned = params.hints.folder_tokens[ft];
      if (learned === "detail") {
        detailScore += 40;
        reasons.push(`Folder '${ft}' diingat sebagai Detail Produk`);
      } else if (learned === "demo") {
        demoScore += 40;
        reasons.push(`Folder '${ft}' diingat sebagai Demo Pemakaian`);
      } else if (learned === "umum") {
        umumScore += 38;
        reasons.push(`Folder '${ft}' diingat sebagai Klip Umum`);
      }
    }
  }
  if (prefixToken && params.hints?.prefix_tokens?.[prefixToken]) {
    const learned = params.hints.prefix_tokens[prefixToken];
    if (learned === "detail") {
      detailScore += 34;
      reasons.push(`Prefix '${prefixToken}' diingat sebagai Detail`);
    } else if (learned === "demo") {
      demoScore += 34;
      reasons.push(`Prefix '${prefixToken}' diingat sebagai Demo`);
    } else if (learned === "umum") {
      umumScore += 32;
      reasons.push(`Prefix '${prefixToken}' diingat sebagai Umum`);
    }
  }

  const allTokens = new Set([...folderTokens, ...fileTokens]);
  const detailHits = countKeywordHits(DETAIL_KEYWORDS, allTokens, stemLower);
  const demoHits = countKeywordHits(DEMO_KEYWORDS, allTokens, stemLower);
  const umumHits = countKeywordHits(UMUM_KEYWORDS, allTokens, stemLower);

  if (detailHits > demoHits && detailHits > 0) {
    detailScore += 36 + Math.min(12, (detailHits - 1) * 6);
    reasons.push("Nama/folder mengarah ke Detail Produk");
  } else if (demoHits > detailHits && demoHits > 0) {
    demoScore += 36 + Math.min(12, (demoHits - 1) * 6);
    reasons.push("Nama/folder mengarah ke Demo Pemakaian");
  } else if (umumHits > 0 && detailHits === 0 && demoHits === 0) {
    umumScore += 32;
    reasons.push("Nama/folder mengarah ke Klip Umum / B-roll");
  }

  const hasDecisivePathHint = Math.max(detailScore, demoScore, umumScore) >= 30;
  return {
    detailScore,
    demoScore,
    umumScore,
    reasons,
    hasDecisivePathHint,
    shaOverrideBucket: null,
  };
}

export async function generateVideoContactSheet(
  videoPath: string,
  durasi: number | null,
  outThumbPath: string
): Promise<boolean> {
  fs.mkdirSync(path.dirname(outThumbPath), { recursive: true });
  const dur = durasi && durasi > 0 ? durasi : 3;

  // Multi-frame horizontal sequence avoiding raw clip head/tail transition edges
  if (dur >= 1.2) {
    const fracs =
      dur >= 6.0
        ? [0.08, 0.25, 0.42, 0.58, 0.75, 0.92]
        : [0.1, 0.36, 0.64, 0.9];
    const times = fracs.map((f) => Math.max(0, Math.min(dur - 0.05, dur * f)).toFixed(2));
    const args: string[] = ["-y"];
    const filterParts: string[] = [];
    const stackInputs: string[] = [];
    const tileW = fracs.length === 6 ? 240 : 320;
    times.forEach((t, i) => {
      args.push("-ss", t, "-i", videoPath);
      filterParts.push(`[${i}:v]scale=${tileW}:-2[f${i}]`);
      stackInputs.push(`[f${i}]`);
    });
    args.push(
      "-filter_complex",
      `${filterParts.join(";")};${stackInputs.join("")}hstack=inputs=${times.length}[out]`,
      "-map",
      "[out]",
      "-frames:v",
      "1",
      "-q:v",
      "4",
      outThumbPath
    );
    try {
      await jalankanPerintah("ffmpeg", args, undefined, { timeoutMs: 22000 });
      if (fs.existsSync(outThumbPath) && fs.statSync(outThumbPath).size > 500) {
        return true;
      }
    } catch {
      // Fall back to single-frame below
    }
  }

  try {
    await jalankanPerintah(
      "ffmpeg",
      [
        "-y",
        "-ss",
        Math.min(Math.max(0, dur * 0.25), 2.5).toFixed(2),
        "-i",
        videoPath,
        "-frames:v",
        "1",
        "-vf",
        "scale=360:-2",
        "-q:v",
        "4",
        outThumbPath,
      ],
      undefined,
      { timeoutMs: 12000 }
    );
    return fs.existsSync(outThumbPath) && fs.statSync(outThumbPath).size > 300;
  } catch {
    return false;
  }
}

function isHumanSkinRgb(r: number, g: number, b: number): boolean {
  return (
    r > 80 &&
    g > 35 &&
    b > 20 &&
    Math.max(r, g, b) - Math.min(r, g, b) > 12 &&
    Math.abs(r - g) > 10 &&
    r > g &&
    r > b
  );
}

/**
 * Spatial 128x128 grid motion + upper-body silhouette/skin analysis via a single FFmpeg pass.
 * Separates stationary-tripod background edges from centered vertical subject motion
 * (e.g., person holding/shaking pants) and tight macro close-ups.
 */
export async function analyzeVideoVisualSignals(videoPath: string): Promise<VideoVisualSignals | null> {
  try {
    const buf = await jalankanPerintahBuffer(
      "ffmpeg",
      [
        "-v",
        "error",
        "-t",
        "10",
        "-i",
        videoPath,
        "-an",
        "-vf",
        "fps=3,scale=128:128:flags=area,format=rgb24",
        "-f",
        "rawvideo",
        "-",
      ],
      18000
    );
    const W = 128;
    const H = 128;
    const frameSize = W * H * 3;
    const frames = Math.floor(buf.length / frameSize);
    if (frames < 2) {
      return null;
    }

    const uY0 = Math.round(H * 0.0625);
    const uY1 = Math.round(H * 0.422);
    const uX0 = Math.round(W * 0.219);
    const uX1 = Math.round(W * 0.781);
    const eXLeft = Math.round(W * 0.125);
    const eXRight = Math.round(W * 0.875);
    const eYTop = Math.round(H * 0.078);
    const cX0 = Math.round(W * 0.219);
    const cX1 = Math.round(W * 0.781);
    const cY0 = Math.round(H * 0.125);
    const cY1 = Math.round(H * 0.9375);
    const upY0 = Math.round(H * 0.0625);
    const upY1 = Math.round(H * 0.406);
    const upX0 = Math.round(W * 0.1875);
    const upX1 = Math.round(W * 0.8125);
    const lowY0 = Math.round(H * 0.4375);
    const lowY1 = Math.round(H * 0.9688);
    const lowX0 = Math.round(W * 0.156);
    const lowX1 = Math.round(W * 0.844);

    let upperSkinSum = 0;
    let globalDiffSum = 0;
    let edgeDiffSum = 0;
    let centerDiffSum = 0;
    let upperDiffSum = 0;
    let lowerDiffSum = 0;
    const rowDiffs = new Float64Array(H);

    for (let t = 0; t < frames; t++) {
      const base = t * frameSize;
      let uSkin = 0;
      let uCount = 0;
      for (let y = uY0; y < uY1; y++) {
        for (let x = uX0; x < uX1; x++) {
          const i = base + (y * W + x) * 3;
          if (isHumanSkinRgb(buf[i], buf[i + 1], buf[i + 2])) {
            uSkin += 1;
          }
          uCount += 1;
        }
      }
      upperSkinSum += uCount > 0 ? uSkin / uCount : 0;

      if (t === 0) continue;
      const prev = (t - 1) * frameSize;
      let gSum = 0;
      let eSum = 0;
      let eCnt = 0;
      let cSum = 0;
      let cCnt = 0;
      let upSum = 0;
      let upCnt = 0;
      let lowSum = 0;
      let lowCnt = 0;

      for (let y = 0; y < H; y++) {
        let rSum = 0;
        for (let x = 0; x < W; x++) {
          const idx = (y * W + x) * 3;
          const d =
            (Math.abs(buf[base + idx] - buf[prev + idx]) +
              Math.abs(buf[base + idx + 1] - buf[prev + idx + 1]) +
              Math.abs(buf[base + idx + 2] - buf[prev + idx + 2])) /
            (3 * 255);
          gSum += d;
          rSum += d;
          if (x < eXLeft || x >= eXRight || y < eYTop) {
            eSum += d;
            eCnt += 1;
          } else if (x >= cX0 && x < cX1 && y >= cY0 && y < cY1) {
            cSum += d;
            cCnt += 1;
          }
          if (y >= upY0 && y < upY1 && x >= upX0 && x < upX1) {
            upSum += d;
            upCnt += 1;
          }
          if (y >= lowY0 && y < lowY1 && x >= lowX0 && x < lowX1) {
            lowSum += d;
            lowCnt += 1;
          }
        }
        rowDiffs[y] += rSum / W;
      }

      globalDiffSum += gSum / (W * H);
      edgeDiffSum += eCnt > 0 ? eSum / eCnt : 0;
      centerDiffSum += cCnt > 0 ? cSum / cCnt : 0;
      upperDiffSum += upCnt > 0 ? upSum / upCnt : 0;
      lowerDiffSum += lowCnt > 0 ? lowSum / lowCnt : 0;
    }

    const pairs = frames - 1;
    const globalMotion = Number((globalDiffSum / pairs).toFixed(4));
    const edgeMotion = Number((edgeDiffSum / pairs).toFixed(4));
    const centerMotion = Number((centerDiffSum / pairs).toFixed(4));
    const upperMotion = Number((upperDiffSum / pairs).toFixed(4));
    const lowerMotion = Number((lowerDiffSum / pairs).toFixed(4));
    const upperSkinRatio = Number((upperSkinSum / frames).toFixed(4));
    const activeRows = Array.from(rowDiffs).filter((v) => v / pairs > 0.022).length;
    const activeRowSpan = Number((activeRows / H).toFixed(3));
    const tripodRatio = Number((centerMotion / Math.max(0.005, edgeMotion)).toFixed(2));

    return {
      globalMotion,
      edgeMotion,
      centerMotion,
      upperMotion,
      lowerMotion,
      activeRowSpan,
      upperSkinRatio,
      tripodRatio,
      framesAnalyzed: frames,
    };
  } catch {
    return null;
  }
}

export function scoreVisualSignals(sig: VideoVisualSignals): {
  demoBonus: number;
  detailBonus: number;
  reasons: string[];
} {
  let demoBonus = 0;
  let detailBonus = 0;
  const reasons: string[] = [];

  // 1. Tripod stationary background + active vertical subject motion in center column
  if (sig.tripodRatio >= 1.85 && sig.centerMotion >= 0.032 && sig.activeRowSpan >= 0.45) {
    demoBonus += 24;
    reasons.push("Kamera statis (tripod) + gerakan subjek aktif di tengah");
  }

  // 2. Dual-zone upper & lower body/product activity spanning vertical frame height
  if (sig.upperMotion >= 0.032 && sig.lowerMotion >= 0.032 && sig.activeRowSpan >= 0.55) {
    demoBonus += 20;
    reasons.push("Gerakan area badan atas & produk aktif bersamaan");
  }

  // 3. Offline upper-body human skin/torso cue + lower-zone product movement
  if (sig.upperSkinRatio >= 0.045 && sig.activeRowSpan >= 0.55 && sig.lowerMotion >= 0.032) {
    demoBonus += 14;
    if (!reasons.some((r) => r.includes("badan"))) {
      reasons.push("Terdeteksi siluet setengah/full badan + gerak produk");
    }
  }

  // 4. Broad active motion across frame
  if (demoBonus === 0 && sig.centerMotion >= 0.085 && sig.activeRowSpan >= 0.5) {
    demoBonus += 16;
    reasons.push("Aktivitas gerak klip tinggi");
  }

  // 5. Detail signals ONLY when no broad vertical human/body movement is present
  if (demoBonus === 0) {
    if (sig.centerMotion <= 0.024 && sig.edgeMotion <= 0.022 && sig.activeRowSpan < 0.3) {
      detailBonus += 18;
      reasons.push("Shot stabil fokus detail statis produk");
    } else if (
      sig.upperSkinRatio < 0.03 &&
      sig.activeRowSpan < 0.42 &&
      sig.centerMotion < 0.055 &&
      sig.edgeMotion < 0.028
    ) {
      detailBonus += 14;
      reasons.push("Gerakan terbatas di area fokus (ciri close-up detail/tekstur)");
    }
  }

  return { demoBonus, detailBonus, reasons };
}

export async function classifyVideoFile(params: {
  filePath: string;
  relativePath: string;
  durasi: number | null;
  outThumbPath: string;
  sha256?: string;
  hints?: SmartClassifierHints;
}): Promise<VideoClassificationResult> {
  const pathScore = scoreVideoFromPath({
    relativePath: params.relativePath,
    sha256: params.sha256,
    hints: params.hints,
  });

  if (pathScore.shaOverrideBucket) {
    const thumbReady = await generateVideoContactSheet(
      params.filePath,
      params.durasi,
      params.outThumbPath
    );
    return {
      bucket: pathScore.shaOverrideBucket,
      confidence: 96,
      needs_review: false,
      reasons: pathScore.reasons,
      thumb_ready: thumbReady,
      motion_score: null,
      visual_signals: null,
    };
  }

  let detailScore = pathScore.detailScore;
  let demoScore = pathScore.demoScore;
  const umumScore = pathScore.umumScore;
  const reasons = [...pathScore.reasons];

  const [thumbReady, visualSignals] = await Promise.all([
    generateVideoContactSheet(params.filePath, params.durasi, params.outThumbPath),
    analyzeVideoVisualSignals(params.filePath),
  ]);

  if (visualSignals) {
    const vs = scoreVisualSignals(visualSignals);
    demoScore += vs.demoBonus;
    detailScore += vs.detailBonus;
    reasons.push(...vs.reasons);
  }

  let bucket: Extract<AssetBucket, "detail" | "demo" | "umum">;
  if (umumScore > detailScore && umumScore > demoScore) {
    bucket = "umum";
  } else if (demoScore > detailScore) {
    bucket = "demo";
  } else {
    bucket = "detail";
  }

  const maxScore = Math.max(detailScore, demoScore, umumScore);
  const sorted = [detailScore, demoScore, umumScore].sort((a, b) => b - a);
  const margin = sorted[0] - sorted[1];

  const isAmbiguous =
    !pathScore.hasDecisivePathHint &&
    (maxScore === 0 || (margin <= 6 && maxScore < 20));

  let confidence = pathScore.hasDecisivePathHint
    ? Math.max(76, Math.min(95, Math.round(62 + margin * 0.85)))
    : Math.max(48, Math.min(82, Math.round(50 + margin * 0.72)));

  if (!pathScore.hasDecisivePathHint && !visualSignals) {
    confidence = 50;
  }
  if (isAmbiguous) {
    confidence = Math.min(confidence, 58);
    if (!reasons.some((r) => r.toLowerCase().includes("generik") || r.toLowerCase().includes("belum"))) {
      reasons.unshift("Visual belum meyakinkan — butuh cek/AI Vision");
    }
  }

  if (!reasons.length) {
    reasons.push("Nama generik — perlu cek visual");
  }

  return {
    bucket,
    confidence,
    needs_review: confidence < 74 || isAmbiguous,
    reasons: reasons.slice(0, 3),
    thumb_ready: thumbReady,
    motion_score: visualSignals ? visualSignals.centerMotion : null,
    visual_signals: visualSignals,
  };
}
