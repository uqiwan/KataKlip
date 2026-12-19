import fs from "node:fs";
import path from "node:path";
import type { LedgerEntry, SmartClassifiedItem } from "../types.ts";

export interface ParsedScriptFile {
  valid: boolean;
  excerpt: string | null;
  cleanText: string;
  tokens: string[];
  reason: string;
}

const PREFIX_STRIP_RE = /^(vo|skrip|script|narasi|naskah|audio|rec|rekaman|voice|video)[_\-\s]+/i;

export function normalizeMatchStem(filename: string): {
  rawStem: string;
  cleanStem: string;
  numbers: string[];
  tokens: string[];
} {
  const base = path.basename(filename, path.extname(filename)).toLowerCase().trim();
  let stripped = base;
  for (let i = 0; i < 2; i++) {
    stripped = stripped.replace(PREFIX_STRIP_RE, "");
  }
  const cleanStem = stripped
    .replace(/\b0+(\d+)\b/g, "$1")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  const numbers = (base.match(/\d+/g) || []).map((n) => String(parseInt(n, 10)));
  const tokens = cleanStem.split("_").filter((t) => t.length >= 2 && !/^\d+$/.test(t));
  return { rawStem: base, cleanStem, numbers, tokens };
}

export function inspectScriptFile(filePath: string, originalName: string): ParsedScriptFile {
  const lower = originalName.toLowerCase();
  if (lower === "readme.md" || lower === "license.md" || lower.endsWith(".log")) {
    return {
      valid: false,
      excerpt: null,
      cleanText: "",
      tokens: [],
      reason: "Berkas dokumentasi/log bukan skrip narasi",
    };
  }
  let raw: string;
  try {
    const fd = fs.openSync(filePath, "r");
    try {
      const buf = Buffer.alloc(64 * 1024);
      const bytes = fs.readSync(fd, buf, 0, buf.length, 0);
      raw = buf.subarray(0, bytes).toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return {
      valid: false,
      excerpt: null,
      cleanText: "",
      tokens: [],
      reason: "Tidak dapat membaca teks skrip",
    };
  }

  // Strip SRT/VTT cue numbers and timecodes (HH:MM:SS,mmm or MM:SS.mmm)
  const lines = raw
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => {
      if (!l) return false;
      if (/^WEBVTT/i.test(l)) return false;
      if (/^\d+$/.test(l)) return false;
      if (/^\d{1,2}:\d{2}(?::\d{2})?[.,]\d{2,3}\s*-->\s*\d{1,2}:\d{2}/.test(l)) return false;
      return true;
    });

  const cleanText = lines.join(" ").replace(/\s+/g, " ").trim();
  if (cleanText.length < 4) {
    return {
      valid: false,
      excerpt: null,
      cleanText: "",
      tokens: [],
      reason: "Isi berkas skrip kosong",
    };
  }

  const excerpt = cleanText.length > 110 ? `${cleanText.slice(0, 107)}...` : cleanText;
  const tokens = cleanText
    .toLowerCase()
    .split(/[^a-z0-9\u00c0-\u024f]+/i)
    .filter((w) => w.length >= 3);

  return {
    valid: true,
    excerpt,
    cleanText,
    tokens,
    reason: path.extname(lower) === ".srt" || path.extname(lower) === ".vtt"
      ? "Skrip subtitle ber-timecode"
      : "Skrip narasi teks",
  };
}

function jaccardOverlap(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const sa = new Set(a);
  const sb = new Set(b);
  let inter = 0;
  for (const x of sa) {
    if (sb.has(x)) inter++;
  }
  const union = new Set([...sa, ...sb]).size;
  return union ? inter / union : 0;
}

export function pairScriptsToVos(params: {
  scriptItems: SmartClassifiedItem[];
  scriptCleanTexts: Map<string, string[]>;
  voItems: SmartClassifiedItem[];
  existingLedgerVos: LedgerEntry[];
  voTranscriptTokens?: Map<string, string[]>;
}): void {
  const { scriptItems, scriptCleanTexts, voItems, existingLedgerVos, voTranscriptTokens } = params;
  if (!scriptItems.length) return;

  const usedBatchVoIds = new Set<string>();
  const usedExistingNames = new Set<string>();

  type VoCandidate =
    | { kind: "batch"; item: SmartClassifiedItem; norm: ReturnType<typeof normalizeMatchStem> }
    | { kind: "existing"; entry: LedgerEntry; norm: ReturnType<typeof normalizeMatchStem> };

  const candidates: VoCandidate[] = [
    ...voItems.map((item) => ({
      kind: "batch" as const,
      item,
      norm: normalizeMatchStem(item.original_name),
    })),
    ...existingLedgerVos
      .filter((e) => e.bucket === "vo" && !e.script_file)
      .map((entry) => ({
        kind: "existing" as const,
        entry,
        norm: normalizeMatchStem(entry.filename),
      })),
  ];

  // Pass 1: exact stem or normalized stem match
  for (const sc of scriptItems) {
    if (sc.detected_bucket !== "script") continue;
    const sn = normalizeMatchStem(sc.original_name);

    let best: { cand: VoCandidate; score: number; reason: string } | null = null;
    for (const c of candidates) {
      if (c.kind === "batch" && usedBatchVoIds.has(c.item.item_id)) continue;
      if (c.kind === "existing" && usedExistingNames.has(c.entry.filename)) continue;

      let score = 0;
      let reason = "";
      if (sn.rawStem === c.norm.rawStem) {
        score = 1.0;
        reason = "Nama skrip identik dengan VO";
      } else if (sn.cleanStem && sn.cleanStem === c.norm.cleanStem) {
        score = 0.94;
        reason = "Nama dasar skrip cocok dengan VO";
      } else if (
        sn.numbers.length > 0 &&
        c.norm.numbers.length > 0 &&
        sn.numbers[sn.numbers.length - 1] === c.norm.numbers[c.norm.numbers.length - 1]
      ) {
        const tokSim = jaccardOverlap(sn.tokens, c.norm.tokens);
        score = 0.72 + tokSim * 0.2;
        reason = `Nomor urut #${sn.numbers[sn.numbers.length - 1]} cocok`;
      } else {
        const tokSim = jaccardOverlap(sn.tokens, c.norm.tokens);
        if (tokSim >= 0.6) {
          score = 0.65 + tokSim * 0.25;
          reason = "Kemiripan kata nama berkas";
        }
      }

      if (c.kind === "batch" && voTranscriptTokens?.has(c.item.item_id)) {
        const sWords = scriptCleanTexts.get(sc.item_id) || [];
        const vWords = voTranscriptTokens.get(c.item.item_id) || [];
        const txSim = jaccardOverlap(sWords, vWords);
        if (txSim >= 0.28) {
          const txScore = Math.min(0.95, 0.68 + txSim * 0.5);
          if (txScore > score) {
            score = txScore;
            reason = "Isi skrip cocok dengan transkrip audio VO";
          }
        }
      }

      if (score >= 0.68 && (!best || score > best.score)) {
        best = { cand: c, score, reason };
      }
    }

    if (best) {
      if (best.cand.kind === "batch") {
        sc.paired_vo_item_id = best.cand.item.item_id;
        usedBatchVoIds.add(best.cand.item.item_id);
      } else {
        sc.paired_vo_existing_filename = best.cand.entry.filename;
        usedExistingNames.add(best.cand.entry.filename);
      }
      sc.confidence = Math.max(sc.confidence, Math.round(best.score * 100));
      sc.needs_review = sc.confidence < 74;
      if (!sc.reasons.includes(best.reason)) {
        sc.reasons = [best.reason, ...sc.reasons].slice(0, 3);
      }
    }
  }

  // Pass 2: 1:1 ordinal pairing when unmatched counts match cleanly within the same batch
  const remainingScripts = scriptItems.filter(
    (s) => s.detected_bucket === "script" && !s.paired_vo_item_id && !s.paired_vo_existing_filename
  );
  const remainingBatchVos = voItems.filter((v) => !usedBatchVoIds.has(v.item_id));
  if (
    remainingScripts.length > 0 &&
    remainingScripts.length === remainingBatchVos.length
  ) {
    const sortedScripts = [...remainingScripts].sort((a, b) =>
      a.original_name.localeCompare(b.original_name, undefined, { numeric: true })
    );
    const sortedVos = [...remainingBatchVos].sort((a, b) =>
      a.original_name.localeCompare(b.original_name, undefined, { numeric: true })
    );
    for (let i = 0; i < sortedScripts.length; i++) {
      sortedScripts[i].paired_vo_item_id = sortedVos[i].item_id;
      sortedScripts[i].confidence = Math.min(sortedScripts[i].confidence, 76);
      sortedScripts[i].reasons = [
        `Dipasangkan 1:1 urutan ke-${i + 1} dengan ${sortedVos[i].original_name}`,
        ...sortedScripts[i].reasons,
      ].slice(0, 3);
    }
  }
}
