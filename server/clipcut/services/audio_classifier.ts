import path from "node:path";
import { deteksiJedaAudio, jalankanPerintah, probeAudioChannelCount } from "../ffmpeg.ts";
import type { AssetBucket, SmartClassifierHints } from "../types.ts";

const VO_PATH_KEYWORDS = [
  "vo",
  "voice",
  "voiceover",
  "voice_over",
  "narasi",
  "dubbing",
  "dub",
  "rekam",
  "rekaman",
  "mic",
  "tts",
  "suara",
  "speech",
  "script_audio",
];

const BGM_PATH_KEYWORDS = [
  "bgm",
  "music",
  "musik",
  "backsound",
  "soundtrack",
  "instr",
  "instrumental",
  "beat",
  "lofi",
  "ambient",
  "lagu",
  "audio_bg",
  "nocopyright",
  "no_copyright",
];

export interface AudioClassificationResult {
  bucket: Extract<AssetBucket, "vo" | "bgm">;
  confidence: number;
  needs_review: boolean;
  reasons: string[];
  vo_score: number;
  bgm_score: number;
}

export function tokenizeRelativePath(relativePath: string): {
  folderSlugs: string[];
  folderTokens: string[];
  fileTokens: string[];
  prefixToken: string | null;
} {
  const norm = String(relativePath || "").replace(/\\/g, "/");
  const parts = norm.split("/").filter(Boolean);
  const fileName = parts.pop() || "";
  const stem = path.basename(fileName, path.extname(fileName)).toLowerCase();

  const splitTokens = (s: string): string[] =>
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/g)
      .filter((t) => t.length >= 2);

  const folderSlugs = parts
    .map((p) => p.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""))
    .filter((s) => s.length >= 2);
  const folderTokens = parts.flatMap(splitTokens);
  const fileTokens = splitTokens(stem);
  const prefixToken = fileTokens.length ? fileTokens[0] : null;
  return { folderSlugs, folderTokens, fileTokens, prefixToken };
}

export function scoreAudioFromPathAndDuration(params: {
  relativePath: string;
  durasi: number | null;
  hints?: SmartClassifierHints;
}): { voScore: number; bgmScore: number; reasons: string[] } {
  let voScore = 0;
  let bgmScore = 0;
  const reasons: string[] = [];

  const { folderSlugs, folderTokens, fileTokens, prefixToken } = tokenizeRelativePath(
    params.relativePath
  );
  const stemLower = path
    .basename(params.relativePath, path.extname(params.relativePath))
    .toLowerCase();

  // Phase 3 learned hints per project
  if (params.hints?.folder_tokens) {
    const folderKeys = Array.from(new Set([...folderSlugs, ...folderTokens]));
    for (const ft of folderKeys) {
      const learned = params.hints.folder_tokens[ft];
      if (learned === "vo") {
        voScore += 35;
        reasons.push(`Folder '${ft}' diingat sebagai VO`);
      } else if (learned === "bgm") {
        bgmScore += 35;
        reasons.push(`Folder '${ft}' diingat sebagai BGM`);
      }
    }
  }
  if (prefixToken && params.hints?.prefix_tokens?.[prefixToken]) {
    const learned = params.hints.prefix_tokens[prefixToken];
    if (learned === "vo") {
      voScore += 30;
      reasons.push(`Prefix '${prefixToken}' diingat sebagai VO`);
    } else if (learned === "bgm") {
      bgmScore += 30;
      reasons.push(`Prefix '${prefixToken}' diingat sebagai BGM`);
    }
  }

  const allTokens = new Set([...folderTokens, ...fileTokens]);
  let matchedVoName = false;
  let matchedBgmName = false;

  for (const kw of VO_PATH_KEYWORDS) {
    if (allTokens.has(kw) || stemLower.startsWith(`${kw}_`) || stemLower.startsWith(`${kw}-`)) {
      matchedVoName = true;
      break;
    }
  }
  if (!matchedVoName && /^v0*\d+([_-]|$)/i.test(stemLower)) {
    matchedVoName = true;
  }

  for (const kw of BGM_PATH_KEYWORDS) {
    if (allTokens.has(kw) || stemLower.includes(kw)) {
      matchedBgmName = true;
      break;
    }
  }

  if (matchedVoName && !matchedBgmName) {
    voScore += 34;
    reasons.push("Nama/folder mengarah ke Voice Over");
  } else if (matchedBgmName && !matchedVoName) {
    bgmScore += 34;
    reasons.push("Nama/folder mengarah ke BGM");
  }

  if (params.durasi !== null && Number.isFinite(params.durasi) && params.durasi > 0) {
    if (params.durasi <= 50) {
      voScore += 12;
      reasons.push(`Durasi ringkas (${params.durasi.toFixed(1)}s)`);
    } else if (params.durasi >= 72) {
      bgmScore += 24;
      reasons.push(`Durasi panjang (${params.durasi.toFixed(1)}s)`);
    }
  }

  return { voScore, bgmScore, reasons };
}

async function measureBandMeanDb(filePath: string, filterSpec: string): Promise<number | null> {
  try {
    const res = await jalankanPerintah("ffmpeg", [
      "-hide_banner",
      "-nostats",
      "-i",
      filePath,
      "-t",
      "25",
      "-vn",
      "-af",
      `${filterSpec},volumedetect`,
      "-f",
      "null",
      "-",
    ]);
    const match = res.stderr.match(/mean_volume:\s*(-?[\d.]+)\s*dB/i);
    if (!match) return null;
    const val = Number(match[1]);
    return Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

export async function classifyAudioFile(params: {
  filePath: string;
  relativePath: string;
  sizeBytes: number;
  durasi: number | null;
  hints?: SmartClassifierHints;
}): Promise<AudioClassificationResult> {
  const { voScore: initialVo, bgmScore: initialBgm, reasons } = scoreAudioFromPathAndDuration({
    relativePath: params.relativePath,
    durasi: params.durasi,
    hints: params.hints,
  });
  let voScore = initialVo;
  let bgmScore = initialBgm;

  const channels = await probeAudioChannelCount(params.filePath);
  if (channels === 1) {
    voScore += 20;
    reasons.push("Audio mono (1 channel)");
  } else if (channels !== null && channels >= 2) {
    bgmScore += 10;
    reasons.push(`Audio stereo (${channels} channel)`);
  }

  const dur = params.durasi && params.durasi > 0 ? params.durasi : 0;
  if (dur >= 2 && params.sizeBytes > 1024) {
    const silences = await deteksiJedaAudio(params.filePath, Math.min(dur, 45));
    const silenceDur = silences.reduce((sum, s) => sum + Math.max(0, s.end - s.start), 0);
    const sampleWindow = Math.min(dur, 45);
    const silenceRatio = sampleWindow > 0 ? silenceDur / sampleWindow : 0;

    if (silences.length >= 2 && silenceRatio >= 0.08 && silenceRatio <= 0.72) {
      voScore += 26;
      reasons.push(`Terdeteksi ${silences.length} jeda bicara (${Math.round(silenceRatio * 100)}%)`);
    } else if (sampleWindow >= 18 && silenceRatio < 0.025) {
      bgmScore += 20;
      reasons.push("Energi kontinu tanpa jeda kalimat");
    }

    // Spectral check if still close
    if (Math.abs(voScore - bgmScore) < 28) {
      const [vocalDb, bassDb] = await Promise.all([
        measureBandMeanDb(params.filePath, "highpass=f=300,lowpass=f=3400"),
        measureBandMeanDb(params.filePath, "lowpass=f=150"),
      ]);
      if (vocalDb !== null && bassDb !== null) {
        const diff = vocalDb - bassDb;
        if (diff >= 8) {
          voScore += 14;
          reasons.push("Frekuensi vokal dominan (300Hz–3.4kHz)");
        } else if (diff <= -1) {
          bgmScore += 14;
          reasons.push("Sub-bass musik dominan");
        }
      }
    }
  }

  const bucket: Extract<AssetBucket, "vo" | "bgm"> = voScore >= bgmScore ? "vo" : "bgm";
  const margin = Math.abs(voScore - bgmScore);
  const confidence = Math.max(48, Math.min(97, Math.round(52 + margin * 0.85)));
  const needs_review = confidence < 74;

  if (!reasons.length) {
    reasons.push(bucket === "vo" ? "Karakteristik mendekati rekaman suara" : "Karakteristik mendekati musik");
  }

  return {
    bucket,
    confidence,
    needs_review,
    reasons: reasons.slice(0, 3),
    vo_score: voScore,
    bgm_score: bgmScore,
  };
}
