import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { snapWaktu } from "./config.ts";
import {
  deteksiJedaAudio,
  deteksiJedaMikroDanEnergi,
  deteksiPuncakEnergiVo,
  ekstrakProfilProsodiVo,
  jalankanPerintah,
  preprosesAudioUntukTranskrip,
  remapTimestampAfterTrim,
} from "./ffmpeg.ts";
import {
  alignScriptWordsToSttTimings,
  buildAcousticWordTimings,
  classifyAffiliateStoryPillar,
  computeDynamicPacingBudget,
  findBestNaturalCutPoint,
  isDanglingTailWord,
  shouldMergeSameVisualIdea,
  splitIntoVisualIdeaSentences,
} from "../../src/utils/clipcutProEditorRules.ts";
import { deriveSegmentSubtype } from "../../shared/clipcutBlueprintSync.ts";
import {
  revealAwalAktif,
  tandaiPeranPengenalanSlot,
} from "../../shared/clipcutProductIntro.ts";
import {
  adaJedaNapasDiBatas,
  pecahSlotPerJedaDanInformasi,
} from "../../shared/clipcutBreathSlots.ts";
import {
  ekstrakKataKunci,
  pecahSubSlotKataKunci,
  pilihKataKunciUtama,
  type KataKunciTerdeteksi,
} from "../../shared/clipcutKataKunci.ts";
import { ekstrakMerekDariNamaProduk } from "./project.ts";
import {
  generateStoryBeatSheetWithGemini,
  isGeminiConfigured,
  transcribeVoSegmentsWithGemini,
} from "./services/gemini_client.ts";
import type {
  BlueprintIntent,
  EmotionMood,
  FasePacing,
  GagaswaraScriptBlueprint,
  InfoProyek,
  KataKunciSlotRingkas,
  KonfigurasiData,
  NarrativeGenre,
  PeranAlur,
  StoryBeatBrief,
  TransitionHint,
  VisualContrastRole,
  WordTiming,
} from "./types.ts";

const execFileAsync = promisify(execFile);

export const PERAN_URUT: PeranAlur[] = [
  "Hook",
  "Masalah",
  "Solusi",
  "Bukti",
  "Keinginan",
  "CTA",
];

const KATA_HUBUNG_PISAH = new Set([
  "tapi",
  "tetapi",
  "namun",
  "sedangkan",
  "padahal",
  "dan",
  "lalu",
  "kemudian",
  "sehingga",
  "karena",
]);

function bersihkanKata(teks: string): string {
  return teks.toLowerCase().replace(/^[^\w]+|[^\w]+$/g, "");
}

export function muatKataKunci(pathKataKunci: string): Record<string, any> {
  if (!fs.existsSync(pathKataKunci)) {
    throw new Error(`File kata_kunci.json tidak ditemukan: ${pathKataKunci}`);
  }
  const data = JSON.parse(fs.readFileSync(pathKataKunci, "utf8"));
  if (!data.peran_alur || !data.label_bukti) {
    throw new Error("Format kata_kunci.json harus memiliki 'peran_alur' dan 'label_bukti'.");
  }
  return data;
}

export function ekstrakLabelBukti(
  teksAsli: string,
  kataKunci: Record<string, any>,
  daftarBuktiProyek?: string[] | null
): string[] {
  const teksRendah = teksAsli.toLowerCase();
  const kataSet = new Set(
    teksRendah
      .split(/\s+/)
      .map(bersihkanKata)
      .filter(Boolean)
  );
  const terdeteksi: string[] = [];

  for (const [label, daftar] of Object.entries<string[]>(kataKunci.label_bukti || {})) {
    let cocok = false;
    for (const pola of daftar) {
      const p = pola.toLowerCase().trim();
      if (p.includes(" ")) {
        if (teksRendah.includes(p)) {
          cocok = true;
          break;
        }
      } else if (kataSet.has(p)) {
        cocok = true;
        break;
      }
    }
    if (cocok && !terdeteksi.includes(label)) {
      terdeteksi.push(label);
    }
  }

  for (const item of daftarBuktiProyek || []) {
    const norm = item.trim().toLowerCase();
    if (!norm) continue;
    const tokenItem = norm
      .split(/\s+/)
      .map(bersihkanKata)
      .filter((t) => t.length >= 4);
    let cocokItem = teksRendah.includes(norm);
    if (!cocokItem && tokenItem.length) {
      const butuh = Math.min(2, tokenItem.length);
      const jml = tokenItem.filter((t) => kataSet.has(t)).length;
      cocokItem = jml >= butuh;
    }
    if (cocokItem && !terdeteksi.includes(item)) {
      terdeteksi.push(item);
    }
  }
  return terdeteksi;
}

const NEGATED_SPAN_RE =
  /\b(?:nggak|ngga|gak|ga|tidak|tak|anti|bebas|tanpa|bukan|hilang(?:kan)?|hindari|atasi|mengatasi|solusi|biar\s+(?:gak|nggak|ga)|udah\s+(?:gak|nggak|ga)|sudah\s+(?:gak|nggak|ga)|(?:gak|nggak)\s+lagi|(?:gak|nggak)\s+bikin|(?:gak|nggak)\s+usah)\s+(?:\w+\s+){0,2}([a-z]+)/gi;

const SOLUSI_PIVOT_RE =
  /\b(makanya|untungnya|tenang|sekarang ada|nah|cukup pakai|tinggal pakai|ganti pakai|ganti ke|cobain|kenalin|kenalkan|pakai aja|solusinya|jawabannya|hadir dengan|dilengkapi)\b/i;

function isPhraseNegated(teksRendah: string, phrase: string): boolean {
  const idx = teksRendah.indexOf(phrase);
  if (idx < 0) return false;
  const before = teksRendah.slice(Math.max(0, idx - 26), idx);
  return /\b(nggak|ngga|gak|ga|tidak|tak|anti|bebas|tanpa|bukan|hilang(?:kan)?|hindari|atasi|mengatasi|biar|udah|sudah)\s*(?:\w+\s*){0,2}$/.test(
    before
  );
}

export function skorPeranAturan(
  teksAsli: string,
  indeks: number,
  totalSlot: number,
  posRel: number,
  labelBukti: string[],
  kataKunci: Record<string, any>,
  namaProduk = ""
): Record<PeranAlur, number> {
  const teksRendah = teksAsli.toLowerCase();
  const hasText = Boolean(teksRendah.trim());
  const kataSet = new Set(
    teksRendah
      .split(/\s+/)
      .map(bersihkanKata)
      .filter(Boolean)
  );

  // Collect negated problem words (e.g. "anti bocor", "nggak bikin sesak", "bebas kusut")
  const negatedWords = new Set<string>();
  let negCount = 0;
  if (hasText) {
    for (const m of teksRendah.matchAll(NEGATED_SPAN_RE)) {
      negCount++;
      const targetW = bersihkanKata(m[1] || "");
      if (targetW) negatedWords.add(targetW);
    }
  }

  const productTokens = String(namaProduk || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map(bersihkanKata)
    .filter((w) => w.length >= 3 && !["produk", "umum", "promo", "original"].includes(w));
  const mentionsProduct =
    hasText && productTokens.some((tok) => teksRendah.includes(tok) || kataSet.has(tok));

  const aturanPeran = kataKunci.peran_alur || {};
  const masalahWordsSet = new Set<string>(
    ((aturanPeran.Masalah?.kata_kunci || []) as string[]).map((k) => String(k).toLowerCase())
  );
  let negatedMasalahHits = 0;
  for (const nw of negatedWords) {
    if (masalahWordsSet.has(nw)) negatedMasalahHits++;
  }

  const skor: Record<string, number> = {};
  let cocokMasalah = 0;

  for (const peran of PERAN_URUT) {
    const konfig = aturanPeran[peran] || {};
    let val = 0;
    let jmlCocok = 0;

    for (const frasa of konfig.frasa_kunci || []) {
      const frLow = String(frasa).toLowerCase();
      if (teksRendah.includes(frLow)) {
        if (peran === "Masalah" && isPhraseNegated(teksRendah, frLow)) {
          negatedMasalahHits++;
          continue;
        }
        val += 2.2;
        jmlCocok++;
      }
    }
    for (const kata of konfig.kata_kunci || []) {
      const kLow = String(kata).toLowerCase();
      if (kataSet.has(kLow)) {
        if (peran === "Masalah" && negatedWords.has(kLow)) {
          continue;
        }
        val += 1.2;
        jmlCocok++;
      }
    }
    if (peran === "Masalah") cocokMasalah = jmlCocok;

    const posRange = konfig.posisi_ideal || [0, 1];
    const pMin = Number(posRange[0]);
    const pMax = Number(posRange[1]);
    if (posRel >= pMin && posRel <= pMax) {
      val += 1.5;
    } else {
      const jarak = posRel < pMin ? pMin - posRel : posRel - pMax;
      val += Math.max(-1.8, 0.35 - jarak * 4.0);
    }

    if (peran === "Hook") {
      if (indeks === 0) {
        val += 2.2;
        if (teksAsli.includes("?") || teksAsli.includes("!")) val += 0.85;
        if (/\d+/.test(teksAsli)) val += 0.55;
        if (/\b(jangan|stop|rugi|nyesel|ternyata|pantesan|rahasia)\b/i.test(teksRendah)) {
          val += 0.75;
        }
      } else {
        val -= 2.5;
      }
    }

    if (peran === "Masalah") {
      if (negatedMasalahHits > 0) {
        val -= Math.min(1.4, 0.7 * negatedMasalahHits);
      }
      if ((!hasText || cocokMasalah === 0) && posRel > 0.28) {
        // Without explicit un-negated problem cues, Masalah should never stretch past ~30%
        val -= (posRel - 0.28) * 3.8;
      }
    }

    if (peran === "Solusi") {
      if (negatedMasalahHits > 0) {
        val += Math.min(2.6, 1.8 + 0.4 * (negatedMasalahHits - 1));
      } else if (negCount > 0 && indeks > 0 && posRel >= 0.16 && posRel <= 0.65) {
        val += 0.85;
      }
      if (indeks > 0 && posRel >= 0.14 && posRel <= 0.65 && SOLUSI_PIVOT_RE.test(teksRendah)) {
        val += 1.4;
      }
      if (mentionsProduct && indeks > 0 && posRel >= 0.15 && posRel <= 0.72) {
        val += 1.55;
      }
      if (!hasText && posRel >= 0.27 && posRel <= 0.54) {
        val += 0.45;
      }
    }

    if (peran === "Bukti" && labelBukti.length && cocokMasalah === 0) {
      const buktiNonCta = labelBukti.filter((lb) => lb !== "ajakan_pembelian");
      if (buktiNonCta.length) {
        val += Math.min(1.5, 0.5 * buktiNonCta.length);
      }
      if (negatedMasalahHits > 0) {
        val += 0.45;
      }
    }

    if (peran === "CTA") {
      if (indeks === totalSlot - 1 && posRel >= 0.7) val += 0.8;
      if (/\b(cek|klik|tap|pencet|checkout|order|beli|follow|ikuti|simpan|keranjang|kranjang)\b/i.test(teksRendah)) {
        val += 0.55;
      }
      if (/\b(mumpung|selagi|promo|diskon|gratis|biar|supaya|stok|terbatas|hemat|garansi)\b/i.test(teksRendah)) {
        val += 0.35;
      }
    }

    skor[peran] = val;
  }

  return skor as Record<PeranAlur, number>;
}

export function klasifikasiPeranAturan(
  slots: Array<{ mulai: number; akhir: number; teks_asli: string; label_bukti: string[] }>,
  durAudio: number,
  kataKunci: Record<string, any>,
  namaProduk = ""
): PeranAlur[] {
  const n = slots.length;
  if (!n) return [];

  const tabelSkor = slots.map((s, i) => {
    const posRel = ((s.mulai + s.akhir) / 2) / Math.max(durAudio, 1e-6);
    return skorPeranAturan(
      s.teks_asli,
      i,
      n,
      posRel,
      s.label_bukti,
      kataKunci,
      namaProduk
    );
  });

  const idxPeran: Record<PeranAlur, number> = {
    Hook: 0,
    Masalah: 1,
    Solusi: 2,
    Bukti: 3,
    Keinginan: 4,
    CTA: 5,
  };

  const dp: Array<Record<PeranAlur, number>> = [{ ...tabelSkor[0] }];
  const back: Array<Record<string, PeranAlur>> = [{}];

  for (let i = 1; i < n; i++) {
    const posRel = ((slots[i].mulai + slots[i].akhir) / 2) / Math.max(durAudio, 1e-6);
    const dpI: Record<string, number> = {};
    const backI: Record<string, PeranAlur> = {};
    for (const pCurr of PERAN_URUT) {
      let bestVal = -1e9;
      let bestPrev: PeranAlur = PERAN_URUT[0];
      for (const pPrev of PERAN_URUT) {
        const step = idxPeran[pCurr] - idxPeran[pPrev];
        let trans: number;
        if (step === 0) {
          trans = pCurr === "Hook" ? -2.0 : pCurr === "Masalah" && posRel >= 0.3 ? 0.05 : 0.25;
        } else if (step === 1) {
          trans = pPrev === "Masalah" && pCurr === "Solusi" && posRel >= 0.24 ? 0.85 : 0.65;
        } else if (step === 2) trans = 0.2;
        else if (step > 2) trans = 0.0;
        else trans = -1.2 * Math.abs(step);

        const kandidat = dp[i - 1][pPrev] + trans + tabelSkor[i][pCurr];
        if (kandidat > bestVal) {
          bestVal = kandidat;
          bestPrev = pPrev;
        }
      }
      dpI[pCurr] = bestVal;
      backI[pCurr] = bestPrev;
    }
    dp.push(dpI as Record<PeranAlur, number>);
    back.push(backI);
  }

  let terakhir: PeranAlur = PERAN_URUT[0];
  let maxEnd = -1e9;
  for (const p of PERAN_URUT) {
    if (dp[n - 1][p] > maxEnd) {
      maxEnd = dp[n - 1][p];
      terakhir = p;
    }
  }
  const urutan: PeranAlur[] = [terakhir];
  for (let i = n - 1; i > 0; i--) {
    urutan.push(back[i][urutan[urutan.length - 1]]);
  }
  urutan.reverse();
  return urutan;
}

export function parseSrtBlocks(rawText: string): Array<{ start: number; end: number; text: string }> {
  const blocks = rawText.trim().split(/\r?\n\s*\r?\n/);
  const out: Array<{ start: number; end: number; text: string }> = [];
  const toSec = (ts: string): number => {
    const m = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return (
      parseInt(m[1], 10) * 3600 +
      parseInt(m[2], 10) * 60 +
      parseInt(m[3], 10) +
      parseInt(m[4], 10) / 1000
    );
  };
  for (const blk of blocks) {
    const lines = blk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const tsLineIdx = lines.findIndex((l) => l.includes("-->"));
    if (tsLineIdx === -1) continue;
    const [aStr, bStr] = lines[tsLineIdx].split("-->");
    const text = lines.slice(tsLineIdx + 1).join(" ").trim();
    if (!text) continue;
    out.push({ start: toSec(aStr), end: toSec(bStr), text });
  }
  return out;
}

function pecahKalimatSkrip(skripTeks: string): string[] {
  return splitIntoVisualIdeaSentences(skripTeks);
}

function cariBinaryWhisper(): { cmd: string; jenis: "whisper-cli" | "mlx" | "python-whisper" } | null {
  const specs: Array<{ name: string; jenis: "whisper-cli" | "mlx" | "python-whisper" }> = [
    { name: "whisper-cli", jenis: "whisper-cli" },
    { name: "whisper-cpp", jenis: "whisper-cli" },
    { name: "mlx_whisper", jenis: "mlx" },
    { name: "whisper", jenis: "python-whisper" },
  ];
  const pathDirs = (process.env.PATH || "")
    .split(path.delimiter)
    .map((d) => d.trim())
    .filter(Boolean);
  const searchDirs = [
    ...new Set([
      ...pathDirs,
      "/opt/homebrew/bin",
      "/usr/local/bin",
      path.join(os.homedir(), ".local", "bin"),
    ]),
  ];
  for (const spec of specs) {
    for (const dir of searchDirs) {
      const candidate = path.join(dir, spec.name);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return { cmd: candidate, jenis: spec.jenis };
        }
      } catch {
        // try next
      }
    }
  }
  return null;
}

interface WhisperResult {
  segments: Array<{ start: number; end: number; text: string; words?: WordTiming[] }>;
}

async function transkripWhisperLokal(
  fileAudio: string,
  cfg: KonfigurasiData,
  folderCache?: string
): Promise<WhisperResult | null> {
  if (!cfg.whisper_lokal) return null;
  const bin = cariBinaryWhisper();
  if (!bin) return null;

  const workDir = folderCache || os.tmpdir();
  fs.mkdirSync(workDir, { recursive: true });
  const baseName = `whisper_${Date.now()}`;
  const wavTmp = path.join(workDir, `${baseName}.wav`);
  const outPrefix = path.join(workDir, `${baseName}_out`);

  try {
    // Convert to 16kHz mono wav for whisper-cli compatibility
    await jalankanPerintah("ffmpeg", [
      "-y",
      "-i",
      fileAudio,
      "-ar",
      "16000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      wavTmp,
    ]);

    if (bin.jenis === "mlx" || bin.jenis === "python-whisper") {
      await execFileAsync(
        bin.cmd,
        [
          wavTmp,
          "--language",
          cfg.bahasa || "id",
          "--word_timestamps",
          "True",
          "--output_format",
          "json",
          "--output_dir",
          workDir,
        ],
        { timeout: 60000, maxBuffer: 16 * 1024 * 1024 }
      );
      const jsonPath = path.join(workDir, `${baseName}.json`);
      if (fs.existsSync(jsonPath)) {
        const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
        fs.rmSync(jsonPath, { force: true });
        if (Array.isArray(parsed?.segments) && parsed.segments.length) {
          return {
            segments: parsed.segments.map((s: any) => ({
              start: Number(s.start || 0),
              end: Number(s.end || 0),
              text: String(s.text || "").trim(),
              words: Array.isArray(s.words)
                ? s.words.map((w: any) => ({
                    kata: String(w.word || w.text || "").trim(),
                    mulai: Number(w.start || 0),
                    akhir: Number(w.end || 0),
                  }))
                : undefined,
            })),
          };
        }
      }
    } else {
      // whisper-cli (whisper.cpp)
      const modelCandidates = [
        cfg.whisper_model,
        path.join(os.homedir(), ".cache", "whisper", `ggml-${cfg.whisper_model || "small"}.bin`),
        `/opt/homebrew/share/whisper-cpp/ggml-${cfg.whisper_model || "small"}.bin`,
        path.join(os.homedir(), "models", `ggml-${cfg.whisper_model || "small"}.bin`),
      ].filter((p) => p && fs.existsSync(p));
      if (!modelCandidates.length) return null;

      await execFileAsync(
        bin.cmd,
        [
          "-m",
          modelCandidates[0],
          "-l",
          cfg.bahasa || "id",
          "-f",
          wavTmp,
          "-ojf",
          "-of",
          outPrefix,
        ],
        { timeout: 60000, maxBuffer: 16 * 1024 * 1024 }
      );
      const jsonPath = `${outPrefix}.json`;
      if (fs.existsSync(jsonPath)) {
        const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
        fs.rmSync(jsonPath, { force: true });
        const segs = parsed?.transcription || [];
        if (Array.isArray(segs) && segs.length) {
          return {
            segments: segs.map((s: any) => ({
              start: Number((s.offsets?.from || 0) / 1000),
              end: Number((s.offsets?.to || 0) / 1000),
              text: String(s.text || "").trim(),
            })),
          };
        }
      }
    }
  } catch {
    return null;
  } finally {
    fs.rmSync(wavTmp, { force: true });
  }
  return null;
}

const STOPWORDS_VISUAL = new Set([
  "yang", "dan", "atau", "tapi", "tetapi", "namun", "karena", "kalau", "kalo",
  "untuk", "buat", "dari", "dengan", "pada", "dalam", "ini", "itu", "nya",
  "kamu", "aku", "kita", "kalian", "mereka", "sudah", "udah", "masih", "belum",
  "bisa", "dapat", "akan", "mau", "harus", "wajib", "banget", "sekali", "sangat",
  "lebih", "paling", "juga", "aja", "saja", "kok", "sih", "nih", "tuh", "deh", "dong",
  "yuk", "jadi", "nah", "oke", "pernah", "sering", "nggak", "ngga", "gak", "tidak",
  "jangan", "stop", "produk", "barang", "satu", "dua", "tiga", "semua", "setiap",
  "sekarang", "langsung", "mumpung", "selagi", "biar", "supaya", "agar", "saat", "pas",
]);

export function inferFasePacing(
  segIdx: number,
  totalSegs: number,
  segName = ""
): FasePacing {
  const lower = String(segName || "").toLowerCase();
  if (totalSegs <= 1) {
    if (/\b(cta|closing|penutup|ajakan)\b/i.test(lower)) return "closing";
    return "opening";
  }
  if (segIdx === 0 || /\b(hook|teaser|pembuka|before)\b/i.test(lower)) {
    return "opening";
  }
  if (
    segIdx >= totalSegs - 1 ||
    /\b(cta|closing|penutup|ajakan|desire\s*\+\s*cta)\b/i.test(lower)
  ) {
    return "closing";
  }
  return "body";
}

export function splitArahanVisualSubItems(arahanVisual: string): string[] {
  const raw = String(arahanVisual || "").trim();
  if (!raw) return [];
  const numbered = raw
    .split(/(?:^|\s+)\d+[.)]\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (numbered.length >= 2) return numbered;
  const lined = raw
    .split(/\r?\n+/)
    .map((s) => s.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
  if (lined.length >= 2) return lined;
  const semi = raw
    .split(/\s*[;|]\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);
  if (semi.length >= 2) return semi;
  return [raw];
}

const AKSI_BUKTI_RE =
  /\b(tarik|stretch|melar|regang|oles|semprot|tuang|tekan|pencet|buka|pakai|kenakan|pasang|putar|kibas|coba|uji|tes|sapu|bersih|usap|lipat|kancing|ritsleting|resleting|cuci|gosok|tunjuk|pegang|bandingkan|dekat|zoom|angkat|goyang|celup|sirami?|tetes)\b/gi;

const OBJEK_FOKUS_RE =
  /\b(bahan|kain|serat|jahitan|kerah|kancing|pinggang|karet|lengan|saku|kantong|label|kemasan|botol|tutup|nozzle|aplikator|krim|cream|serum|tekstur|warna|motif|kulit|wajah|pori|jerawat|rambut|sepatu|sol|tali|tas|kaca|layar|kabel|tombol|lampu|potongan|cutting|model|hijab|celana|baju|dress|kaos|jaket|rok)\b/gi;

export function extractBlueprintIntent(
  spokenDialogue: string,
  visualDirection = "",
  fasePacing: FasePacing = "body",
  labelBukti: string[] = []
): BlueprintIntent {
  const combined = `${visualDirection || ""} ${spokenDialogue || ""}`.toLowerCase();
  const dirLower = String(visualDirection || "").toLowerCase();

  const aksiSet = new Set<string>();
  for (const m of combined.matchAll(AKSI_BUKTI_RE)) {
    const w = bersihkanKata(m[1] || m[0]);
    if (w.length >= 3) aksiSet.add(w);
  }

  const objekSet = new Set<string>();
  for (const m of combined.matchAll(OBJEK_FOKUS_RE)) {
    const w = bersihkanKata(m[1] || m[0]);
    if (w.length >= 3) objekSet.add(w);
  }
  for (const lb of labelBukti || []) {
    for (const part of String(lb).toLowerCase().split(/[_\s]+/)) {
      if (part.length >= 3 && !STOPWORDS_VISUAL.has(part)) objekSet.add(part);
    }
  }
  if (objekSet.size === 0 && visualDirection.trim()) {
    for (const tok of ekstrakKataVisualNarasi("", visualDirection).slice(0, 4)) {
      if (!aksiSet.has(tok)) objekSet.add(tok);
    }
  }

  let shot_grammar: BlueprintIntent["shot_grammar"] = "neutral";
  if (/\b(close.?up|makro|detail|tekstur|serat|jahitan|pori|label|zoom)\b/i.test(dirLower || combined)) {
    shot_grammar = "macro_closeup";
  } else if (/\b(tangan|jari|pegang|tuang|oles|semprot|tekan|tarik|buka|aplikator)\b/i.test(dirLower || combined)) {
    shot_grammar = "hand_interaction";
  } else if (/\b(wide|full.?body|seluruh\s*tubuh|sebadan|berjalan|ruangan|outdoor|latar)\b/i.test(dirLower || combined)) {
    shot_grammar = "wide_context";
  } else if (/\b(model|badan|tubuh|dipakai|kenakan|outfit|ootd|berdiri|duduk|pose|fit|cutting|potongan|pinggang)\b/i.test(dirLower || combined)) {
    shot_grammar = "body_fit";
  } else if (
    /\b(kibas|putar|cepat|lempar|lompat|lari|goyang|geser|swipe|transisi)\b/i.test(dirLower || combined) ||
    fasePacing === "opening"
  ) {
    shot_grammar = "dynamic_action";
  }

  const wajib_visual_jelas =
    labelBukti.length > 0 ||
    aksiSet.size > 0 ||
    objekSet.size > 0 ||
    visualDirection.trim().length >= 8 ||
    /\b(bukti|cek|lihat|nih|tuh|asli|nyata|tebal|halus|melar|anti|tahan|glowing|fit)\b/i.test(combined);

  return {
    aksi_bukti: [...aksiSet].slice(0, 6),
    objek_fokus: [...objekSet].slice(0, 8),
    shot_grammar,
    wajib_visual_jelas,
  };
}

export function ekstrakKataVisualNarasi(teks: string, visualCue = ""): string[] {
  const tokenize = (src: string) =>
    String(src || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 3 && !STOPWORDS_VISUAL.has(w));

  // Prioritize visualCue (arahan visual Gagaswara) before spoken VO words
  const rawTokens = [...tokenize(visualCue), ...tokenize(teks)];
  const out: string[] = [];
  for (const tok of rawTokens) {
    if (!out.includes(tok)) out.push(tok);
    const stripped = tok.replace(/(nya|ku|mu)$/, "");
    if (stripped.length >= 4 && !STOPWORDS_VISUAL.has(stripped) && !out.includes(stripped)) {
      out.push(stripped);
    }
  }
  return out.slice(0, 16);
}

export function selaraskanKlausaKeJeda(params: {
  clauses: string[];
  durAudio: number;
  silences: Array<{ start: number; end: number }>;
  hookMin: number;
  hookMax: number;
}): Array<{ mulai: number; akhir: number; teks_asli: string }> {
  const { clauses, durAudio, silences, hookMin, hookMax } = params;
  const K = clauses.length;
  if (K === 0) return [];
  if (K === 1) return [{ mulai: 0, akhir: durAudio, teks_asli: clauses[0] }];

  const weights = clauses.map((c) => Math.max(3, c.replace(/\s+/g, "").length));
  const totalW = weights.reduce((a, b) => a + b, 0);
  const expDur = weights.map((w, idx) => {
    const raw = (w / totalW) * durAudio;
    return idx === 0 ? Math.max(hookMin, Math.min(hookMax, raw)) : Math.max(0.55, raw);
  });
  const expSum = expDur.reduce((a, b) => a + b, 0);
  const scale = durAudio / Math.max(expSum, 0.1);
  const normExpDur = expDur.map((d, i) => (i === 0 ? Math.max(hookMin, Math.min(hookMax, d * scale)) : Math.max(0.55, d * scale)));

  const expBounds: number[] = [0];
  let acc = 0;
  for (let i = 0; i < K - 1; i++) {
    acc += normExpDur[i];
    const sisaMin = (K - 1 - i) * 0.55;
    expBounds.push(Math.min(durAudio - sisaMin, Math.max(expBounds[expBounds.length - 1] + 0.55, acc)));
  }
  expBounds.push(durAudio);

  // Build candidate boundary timestamps from real speech silence midpoints + expected fallback points
  const silMids = silences
    .map((s) => Number(((s.start + s.end) / 2).toFixed(3)))
    .filter((m) => m >= 0.65 && m <= durAudio - 0.55)
    .sort((a, b) => a - b);

  // For each internal boundary i in [1..K-1], gather nearby candidate points
  const candPerBoundary: Array<Array<{ t: number; isSilence: boolean }>> = [[{ t: 0, isSilence: true }]];
  for (let i = 1; i < K; i++) {
    const target = expBounds[i];
    const cands: Array<{ t: number; isSilence: boolean }> = [{ t: Number(target.toFixed(3)), isSilence: false }];
    for (const mid of silMids) {
      if (Math.abs(mid - target) <= 1.8) {
        cands.push({ t: mid, isSilence: true });
      }
    }
    candPerBoundary.push(cands);
  }
  candPerBoundary.push([{ t: Number(durAudio.toFixed(3)), isSilence: true }]);

  // DP to choose monotonic boundaries b_0=0 < b_1 < ... < b_K=durAudio minimizing duration error & preferring pauses
  const dpCost: number[][] = candPerBoundary.map((c) => c.map(() => Infinity));
  const dpPrev: number[][] = candPerBoundary.map((c) => c.map(() => -1));
  dpCost[0][0] = 0;

  for (let i = 1; i <= K; i++) {
    const prevCands = candPerBoundary[i - 1];
    const curCands = candPerBoundary[i];
    const minSeg = i === 1 ? Math.min(hookMin, durAudio / K) : 0.55;
    const maxSeg = i === 1 ? hookMax : 5.5;
    const targetDur = normExpDur[i - 1];

    for (let ci = 0; ci < curCands.length; ci++) {
      const cur = curCands[ci];
      for (let pi = 0; pi < prevCands.length; pi++) {
        if (!Number.isFinite(dpCost[i - 1][pi])) continue;
        const prev = prevCands[pi];
        const segDur = cur.t - prev.t;
        if (segDur < minSeg || segDur > maxSeg) continue;
        const durErr = Math.pow(segDur - targetDur, 2) * 0.45;
        const shiftErr = i < K ? Math.pow(cur.t - expBounds[i], 2) * 0.2 : 0;
        const pauseBonus = cur.isSilence && i < K ? -1.15 : 0;
        const total = dpCost[i - 1][pi] + durErr + shiftErr + pauseBonus;
        if (total < dpCost[i][ci]) {
          dpCost[i][ci] = total;
          dpPrev[i][ci] = pi;
        }
      }
    }
  }

  // Reconstruct if DP found valid path, else fall back to normalized expBounds
  if (!Number.isFinite(dpCost[K][0])) {
    return clauses.map((teks, i) => ({
      mulai: Number(expBounds[i].toFixed(3)),
      akhir: Number(expBounds[i + 1].toFixed(3)),
      teks_asli: teks,
    }));
  }

  const chosenBounds = new Array<number>(K + 1);
  let curIdx = 0;
  for (let i = K; i >= 0; i--) {
    chosenBounds[i] = candPerBoundary[i][curIdx].t;
    curIdx = dpPrev[i][curIdx];
    if (i > 0 && curIdx < 0) {
      return clauses.map((teks, idx) => ({
        mulai: Number(expBounds[idx].toFixed(3)),
        akhir: Number(expBounds[idx + 1].toFixed(3)),
        teks_asli: teks,
      }));
    }
  }

  return clauses.map((teks, i) => ({
    mulai: chosenBounds[i],
    akhir: chosenBounds[i + 1],
    teks_asli: teks,
  }));
}

function selaraskanBatasKeBeat(
  t: number,
  beats: number[],
  minT: number,
  maxT: number,
  toleransi = 0.14
): number {
  if (!beats.length) return t;
  let best = t;
  let bestDist = toleransi;
  for (const b of beats) {
    if (b <= minT || b >= maxT) continue;
    const d = Math.abs(b - t);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

function bangunWordTimingsSilabel(
  teks: string,
  a: number,
  b: number,
  silences?: Array<{ start: number; end: number }>
): WordTiming[] {
  return buildAcousticWordTimings({
    text: teks,
    start: a,
    end: b,
    silences,
  });
}

export interface TranskripMeta {
  status:
    | "srt_timecode"
    | "srt_estimasi_lokal"
    | "selaras_skrip_dan_vo"
    | "stt_vo_otomatis"
    | "skrip_berbeda_pakai_vo"
    | "skrip_manual_tanpa_stt"
    | "whisper_lokal"
    | "gagal_stt";
  sumber: string;
  peringatan: string | null;
  kemiripan_skrip: number | null;
  teks_transkrip_vo?: string;
}

export function kesamaanTeksNarasi(teksA: string, teksB: string): number {
  const tokenize = (s: string) =>
    new Set(
      String(s || "")
        .toLowerCase()
        .split(/[^a-z0-9\u00c0-\u024f]+/i)
        .filter((w) => w.length >= 2)
    );
  const a = tokenize(teksA);
  const b = tokenize(teksB);
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const tok of a) {
    if (b.has(tok)) inter++;
  }
  const union = a.size + b.size - inter;
  const minSize = Math.min(a.size, b.size);
  const overlap = minSize > 0 ? inter / minSize : 0;
  const jaccard = union > 0 ? inter / union : 0;
  return Number((0.65 * overlap + 0.35 * jaccard).toFixed(3));
}

export function bagiKataBerdasarkanWaktu(
  kataTimings: WordTiming[] | undefined,
  words: string[],
  splitT: number,
  fallbackRatio: number,
  minIdx = 1,
  maxIdx = Math.max(1, words.length - 1)
): number {
  const clamp = (idx: number) => Math.max(minIdx, Math.min(maxIdx, idx));
  if (!kataTimings || kataTimings.length !== words.length || words.length < 2) {
    return clamp(Math.round(words.length * fallbackRatio));
  }
  let bestCut = minIdx;
  let bestDist = Infinity;
  for (let i = minIdx; i <= maxIdx; i++) {
    // Boundary i splits before kataTimings[i] (after kataTimings[i - 1])
    const prevEnd = Number(kataTimings[i - 1]?.akhir ?? 0);
    const nextStart = Number(kataTimings[i]?.mulai ?? prevEnd);
    const boundaryT = (prevEnd + nextStart) / 2;
    const dist = Math.abs(boundaryT - splitT);
    if (dist < bestDist) {
      bestDist = dist;
      bestCut = i;
    }
  }
  return clamp(bestCut);
}

function snapKeJedaKataTerdekat(
  target: number,
  kataTimings: WordTiming[] | undefined,
  minT: number,
  maxT: number,
  maxRadius = 0.14
): number {
  if (!kataTimings || kataTimings.length < 2) return target;
  let best = target;
  let bestScore = Infinity;
  for (let i = 1; i < kataTimings.length; i++) {
    const prevEnd = Number(kataTimings[i - 1]?.akhir ?? 0);
    const nextStart = Number(kataTimings[i]?.mulai ?? prevEnd);
    const mid = (prevEnd + nextStart) / 2;
    if (mid < minT || mid > maxT) continue;
    const dist = Math.abs(mid - target);
    if (dist > maxRadius) continue;
    const gap = Math.max(0, nextStart - prevEnd);
    // Prefer real inter-word breath gaps near target
    const score = dist - Math.min(0.06, gap * 0.4);
    if (score < bestScore) {
      bestScore = score;
      best = mid;
    }
  }
  return best;
}

export function deteksiGenreNarasi(params: {
  teksFull: string;
  blueprint?: GagaswaraScriptBlueprint | null;
  infoProyek?: InfoProyek | null;
}): NarrativeGenre {
  const { teksFull, blueprint, infoProyek } = params;
  const origin = String(blueprint?.source_origin || "").toLowerCase();
  const structureName = String(blueprint?.structure_name || "").toLowerCase();
  const preset = String(infoProyek?.preset || "").toLowerCase();
  const teksLower = String(teksFull || "").toLowerCase();
  const hasCta = Boolean(String(infoProyek?.cta_text || "").trim());
  const hasProduct =
    Boolean(String(infoProyek?.nama_produk || "").trim()) &&
    !/^(proyek|untitled|video|umum)$/i.test(String(infoProyek?.nama_produk || "").trim());

  if (
    origin === "gagaswara_affiliate" ||
    /\b(checkout|keranjang|diskon|promo|beli\s+sekarang|affiliate|order|harga\s+miring|stok\s+terbatas)\b/i.test(
      `${teksLower} ${structureName}`
    ) ||
    preset.includes("affiliate") ||
    preset.includes("skincare") ||
    preset.includes("fashion")
  ) {
    return "affiliate_persuasion";
  }

  if (
    /\b(tutorial|cara\s+mudah|langkah|tips|penjelasan|fakta|ternyata|edukasi|belajar|kenapa\s+bisa|algoritma|rahasia)\b/i.test(
      `${teksLower} ${structureName} ${preset}`
    )
  ) {
    return "education_explainer";
  }

  if (
    /\b(perjalanan|vlog|liburan|alam|pemandangan|pagi\s+ini|hari\s+ini|travel|cinematic|suasana|kopi)\b/i.test(
      `${teksLower} ${structureName} ${preset}`
    ) &&
    !hasCta
  ) {
    return "cinematic_vlog";
  }

  if (
    hasProduct ||
    hasCta ||
    (infoProyek?.daftar_bukti && infoProyek.daftar_bukti.length > 0)
  ) {
    return "affiliate_persuasion";
  }

  return "creator_storytelling";
}

export function inferEmosiDanMetaphoraLokal(
  teks: string,
  peran: string,
  fase: FasePacing,
  prosody?: { energy_score?: number; dramatic_pause_after?: boolean }
): {
  emotion_tone: EmotionMood;
  energy_score: number;
  contrast_role: VisualContrastRole;
  transition_hint: TransitionHint;
  visual_metaphor: string;
} {
  const lower = String(teks || "").toLowerCase();
  const peranLow = String(peran || "").toLowerCase();
  const baseEnergy = prosody?.energy_score ?? (fase === "opening" ? 7 : fase === "closing" ? 7 : 5);

  let emotion_tone: EmotionMood = "netral";
  let energy_score = Math.max(1, Math.min(10, Math.round(baseEnergy)));
  let contrast_role: VisualContrastRole = "escalation";
  let transition_hint: TransitionHint = "hard_cut";
  let visual_metaphor = "";

  if (
    /\b(capek|lelah|nyesel|kesal|bingung|stres|frustrasi|susah|macet|bocor|gagal|masalah|gelap|rusak)\b/.test(
      lower
    ) ||
    /\b(masalah|problem|pemicu|before)\b/.test(peranLow)
  ) {
    emotion_tone = "tegang";
    contrast_role = "setup";
    visual_metaphor = "momen tekanan sebelum solusi muncul, kontras visual agak berat/padat";
  } else if (
    /\b(ingat|dulu|pernah|rasanya|sendiri|pelan|jujur|hati|tenang|sepi|malam|refleksi|nyata)\b/.test(
      lower
    ) ||
    energy_score <= 4
  ) {
    emotion_tone = "intim";
    contrast_role = fase === "opening" ? "setup" : "resolution";
    transition_hint = "l_cut";
    visual_metaphor = "kedekatan personal, framing intim dan napas visual yang tenang";
  } else if (
    /\b(akhirnya|lega|nyaman|adem|tenang|hangat|senyum|percaya\s+diri|puas|bersyukur|berubah)\b/.test(
      lower
    ) ||
    /\b(keinginan|hasil|payoff|after)\b/.test(peranLow)
  ) {
    emotion_tone = "hangat";
    contrast_role = "resolution";
    transition_hint = "l_cut";
    visual_metaphor = "kelapangan visual, ekspresi puas atau hasil rapi bercahaya hangat";
  } else if (
    /\b(parah|gila|langsung|terbukti|asli|auto|luar\s+biasa|keren|cepet|banget|wajib|sekarang)\b/.test(
      lower
    ) ||
    teks.includes("!") ||
    energy_score >= 8
  ) {
    emotion_tone = fase === "opening" ? "penasaran" : "antusias";
    contrast_role = fase === "opening" ? "setup" : "climax_payoff";
    transition_hint = energy_score >= 8 ? "beat_drop" : "j_cut";
    visual_metaphor = "momen aksi klimaks penuh energi dan pembuktian tegas";
  } else if (teks.includes("?") || fase === "opening" || /\b(hook|pembuka|tunggu)\b/.test(peranLow)) {
    emotion_tone = "penasaran";
    contrast_role = "setup";
    transition_hint = "j_cut";
    visual_metaphor = "pembuka memancing rasa ingin tahu dengan gerak visual jelas";
  }

  if (/\b(tapi|ternyata|namun|padahal|sebenarnya|realitanya|kuncinya)\b/.test(lower)) {
    contrast_role = "reversal";
    if (transition_hint === "hard_cut") transition_hint = "j_cut";
  } else if (/\b(bukti|cek|nih|lihat|hasilnya|solusinya)\b/.test(lower) || /\b(bukti|solusi)\b/.test(peranLow)) {
    contrast_role = "climax_payoff";
    if (energy_score >= 6 && transition_hint === "hard_cut") transition_hint = "beat_drop";
  }

  return {
    emotion_tone,
    energy_score,
    contrast_role,
    transition_hint,
    visual_metaphor,
  };
}

type RoleBucket = "hook" | "masalah" | "demo" | "bukti" | "cta";

function getRolePacingSpec(
  slot: Record<string, any>,
  ritme: string
): {
  bucket: RoleBucket;
  minHold: number;
  maxHold: number;
  twoSplitThreshold: number;
  threeSplitThreshold: number;
  minChildDur: number;
} {
  const budget = computeDynamicPacingBudget({
    roleOrSegment: String(slot.peran_alur || slot.segmen_nama || ""),
    fasePacing: slot.fase_pacing || "body",
    shotGrammar: String(slot.intent_visual?.shot_grammar || ""),
    ritme,
    text: String(slot.teks_asli || ""),
    energyScore: typeof slot.energy_score === "number" ? slot.energy_score : 6,
    emotionTone: String(slot.emotion_tone || "netral"),
    dramaticPauseAfter: Boolean(slot.dramatic_pause_after),
    hasOcrOrPackaging: Boolean(slot.is_packaging_hero || (Array.isArray(slot.visible_text_ocr) && slot.visible_text_ocr.length > 0)),
    isDetailTexture: slot.intent_visual?.shot_grammar === "macro_closeup",
  });
  return {
    bucket: budget.bucket,
    minHold: budget.minHold,
    maxHold: budget.maxHold,
    twoSplitThreshold: budget.twoSplitThreshold,
    threeSplitThreshold: budget.threeSplitThreshold,
    minChildDur: budget.minChildDur,
  };
}

function mergeTwoNarrationSlots(
  prev: Record<string, any>,
  curr: Record<string, any>,
  cfg: KonfigurasiData,
  silences?: Array<{ start: number; end: number }>
): Record<string, any> {
  const a = Number(prev.mulai);
  const b = Number(curr.akhir);
  const durSlot = Math.max(b - a, 1e-6);
  const teksAsli = `${String(prev.teks_asli || "").trim()} ${String(curr.teks_asli || "").trim()}`.trim();
  const words = teksAsli.split(/\s+/).filter(Boolean);
  const kepadatan = words.length / durSlot;
  const kataPrev: WordTiming[] = Array.isArray(prev.kata) ? prev.kata : [];
  const kataCurr: WordTiming[] = Array.isArray(curr.kata) ? curr.kata : [];
  const kataGabung =
    kataPrev.length + kataCurr.length === words.length
      ? [...kataPrev, ...kataCurr]
      : bangunWordTimingsSilabel(teksAsli, a, b, silences);

  const labelBukti = Array.from(
    new Set([...(prev.label_bukti || []), ...(curr.label_bukti || [])])
  );
  const kataVisual = Array.from(
    new Set([...(prev.kata_visual || []), ...(curr.kata_visual || [])])
  ).slice(0, 16);
  const visualCue = String(prev.arahan_visual || prev.visual_cue || curr.visual_cue || "").trim();
  const fasePacing: FasePacing = prev.fase_pacing || curr.fase_pacing || "body";
  const avgEnergy =
    typeof prev.energy_score === "number" || typeof curr.energy_score === "number"
      ? Math.round(((prev.energy_score ?? 6) + (curr.energy_score ?? 6)) / 2)
      : undefined;

  return {
    ...prev,
    mulai: a,
    akhir: b,
    teks: teksAsli,
    teks_asli: teksAsli,
    teks_terjemahan: teksAsli,
    padat: kepadatan >= cfg.ambang_padat,
    kepadatan_kata: Number(kepadatan.toFixed(2)),
    kata: kataGabung,
    label_bukti: labelBukti,
    kata_visual: kataVisual,
    visual_cue: visualCue,
    intent_visual: extractBlueprintIntent(teksAsli, visualCue, fasePacing, labelBukti),
    ...(avgEnergy != null ? { energy_score: avgEnergy } : {}),
    emotion_tone: (curr.energy_score ?? 0) > (prev.energy_score ?? 0) ? curr.emotion_tone || prev.emotion_tone : prev.emotion_tone || curr.emotion_tone,
    dramatic_pause_after: Boolean(curr.dramatic_pause_after),
    vocal_stress_time:
      (curr.energy_score ?? 0) > (prev.energy_score ?? 0)
        ? curr.vocal_stress_time ?? prev.vocal_stress_time
        : prev.vocal_stress_time ?? curr.vocal_stress_time,
    vocal_stress_word:
      (curr.energy_score ?? 0) > (prev.energy_score ?? 0)
        ? curr.vocal_stress_word ?? prev.vocal_stress_word
        : prev.vocal_stress_word ?? curr.vocal_stress_word,
    visual_metaphor: prev.visual_metaphor || curr.visual_metaphor,
  };
}

/**
 * Kill-switch pemotongan per jeda napas/informasi (Gelombang 5 irisan B).
 * KATAKLIP_BREATH_CUTS=0 mengembalikan perilaku lama persis: guard merge
 * mati dan splitter tidak diterapkan.
 */
export function breathCutsAktifServer(): boolean {
  return String(process.env.KATAKLIP_BREATH_CUTS ?? "").trim() !== "0";
}

function ambangJedaKlausa(cfg: KonfigurasiData): number {
  const v = Number(cfg.jeda_klausa_min);
  return Number.isFinite(v) && v > 0 ? v : 0.22;
}

/**
 * Guard anti-menyeberang jeda napas untuk merge slot: dua slot yang
 * dipisahkan jeda akustik >= jeda_klausa_min tidak digabung menjadi satu
 * shot, kecuali salah satu sisi < 0.9 dtk (pecahan terlalu pendek untuk
 * berdiri sendiri) atau teks sisi kiri menggantung (jeda ragu di tengah
 * frasa, selaras pengecualian dangling pada splitter shared).
 */
function bolehMergeMelewatiJeda(
  prev: Record<string, any>,
  curr: Record<string, any>,
  cfg: KonfigurasiData,
  silences?: Array<{ start: number; end: number }>
): boolean {
  if (!breathCutsAktifServer() || !silences?.length) return true;
  const ambang = ambangJedaKlausa(cfg);
  const adaJeda =
    adaJedaNapasDiBatas(silences, Number(prev.akhir), ambang) ||
    adaJedaNapasDiBatas(silences, Number(curr.mulai), ambang);
  if (!adaJeda) return true;
  const prevDur = Number(prev.akhir) - Number(prev.mulai);
  const currDur = Number(curr.akhir) - Number(curr.mulai);
  if (Math.min(prevDur, currDur) < 0.9) return true;
  const prevWords = String(prev.teks_asli || "").trim().split(/\s+/).filter(Boolean);
  const prevLastWord = prevWords[prevWords.length - 1] || "";
  if (prevLastWord && !/[.!?]["']?$/.test(prevLastWord) && isDanglingTailWord(prevLastWord)) {
    return true;
  }
  return false;
}


/** Gelombang 13: kill-switch kata kunci visual-audio server. */
export function kataKunciAktifServer(): boolean {
  return String(process.env.KATAKLIP_KATA_KUNCI ?? "").trim() !== "0";
}

export interface OpsiKataKunciSlot {
  kategori?: string | null;
  /** Nama produk brief atau nama merek; merek diekstrak darinya. */
  merek?: string | null;
  indeksSlot?: number;
}

/** Bentuk ringkas kata kunci untuk disimpan di slot/rencana/QC. */
export function ringkasKataKunci(k: KataKunciTerdeteksi): KataKunciSlotRingkas {
  return {
    id: k.id,
    kategori: k.kategori,
    kelompok: k.kelompok,
    label: k.label,
    kekuatan: k.kekuatan,
    prioritas: k.prioritas,
    teks_cocok: k.teksCocok,
    teks: k.teksCocok,
    detik_jangkar:
      k.detikJangkar != null ? Number(k.detikJangkar.toFixed(3)) : null,
    sumber: k.sumber,
    diperkuat_panduan: k.diperkuatPanduan,
    dinamis: k.dinamis,
    merek: k.merek,
    warna: k.warna,
    kunci_segmen: k.kunciSegmen,
    masalah: k.masalah,
    label_bukti: [...k.labelBukti],
    label_pendukung: [...k.labelPendukung],
    visual_wajib: k.visualWajib,
    saran_shot: k.saranShot,
  };
}

/**
 * Gelombang 13: ekstrak kata kunci satu slot dari teks VO + timing
 * kata + panduan visual tahap 4 + kategori/merek brief, lalu simpan
 * kata_kunci[] ringkas, kata_kunci_utama (merek > keras terakhir >
 * keras pertama > lunak) dan detik jangkar kata utamanya di slot.
 * Mengembalikan deteksi mentah untuk pemecahan sub-slot.
 */
export function anotasiKataKunciSlot(
  slot: Record<string, any>,
  opsi: OpsiKataKunciSlot = {}
): KataKunciTerdeteksi[] {
  if (!kataKunciAktifServer()) {
    slot.kata_kunci = [];
    slot.kata_kunci_utama = null;
    slot.kata_kunci_jangkar_detik = null;
    return [];
  }
  const teks = String(slot.teks_asli || slot.teks || "");
  const kataTiming = (Array.isArray(slot.kata) ? slot.kata : [])
    .filter((k: any) => k && Number.isFinite(Number(k.mulai)))
    .map((k: any) => ({
      kata: String(k.kata || ""),
      mulai: Number(k.mulai),
      selesai: Number(k.akhir ?? k.selesai ?? k.mulai),
    }));
  const segmen = String(
    slot.segmen_nama || slot.struktur_asli?.nama_segmen || slot.peran_alur || ""
  );
  const hasil = ekstrakKataKunci({
    teks,
    kataTiming: kataTiming.length ? kataTiming : null,
    rentangSlot: { mulai: Number(slot.mulai || 0), selesai: Number(slot.akhir || 0) },
    kategori: opsi.kategori || slot.kategori_produk || null,
    merek: ekstrakMerekDariNamaProduk(opsi.merek) || null,
    panduanVisual: String(slot.arahan_visual || slot.visual_cue || "") || null,
    segmen: segmen || null,
    sertakanHook:
      opsi.indeksSlot === 0 ||
      slot.fase_pacing === "opening" ||
      /hook/i.test(segmen),
  });
  const utama = pilihKataKunciUtama(hasil);
  slot.kata_kunci = hasil.map(ringkasKataKunci);
  slot.kata_kunci_utama = utama ? ringkasKataKunci(utama) : null;
  slot.kata_kunci_jangkar_detik =
    utama?.detikJangkar != null ? Number(utama.detikJangkar.toFixed(3)) : null;
  return hasil;
}

/**
 * Gelombang 13: anotasi kata kunci semua slot + pecah slot multi
 * kata kunci keras menjadi sub-slot berurutan mengikuti urutan ucapan
 * (minChild 0,9 dtk). Gagal pecah (sub-slot terlalu pendek) -> slot
 * utuh dengan kata kunci utama aturan kekuatan + flag jujur
 * kata_kunci_flag, bukan diam-diam mengabaikan kata kunci kedua.
 * Wajib dipanggil SEBELUM penandaan peran reveal agar sub-slot merek
 * menjadi slot reveal utama yang benar.
 */
export function terapkanKataKunciSlot(
  slots: Array<Record<string, any>>,
  opsi: OpsiKataKunciSlot & {
    cfg?: KonfigurasiData;
    kataKunciJson?: Record<string, any> | null;
    daftarBuktiProyek?: string[] | null;
  } = {}
): Array<Record<string, any>> {
  if (!kataKunciAktifServer() || !slots.length) return slots;
  const hasil: Array<Record<string, any>> = [];
  slots.forEach((slot, idx) => {
    const deteksi = anotasiKataKunciSlot(slot, { ...opsi, indeksSlot: idx });
    const kerasVo = deteksi.filter(
      (k) => k.sumber === "vo" && k.kekuatan === "keras"
    );
    const unikKeras = new Set(kerasVo.map((k) => `${k.id}|${k.warna ?? ""}`));
    if (unikKeras.size < 2) {
      hasil.push(slot);
      return;
    }
    const mulai = Number(slot.mulai || 0);
    const akhir = Number(slot.akhir || 0);
    const subSlots = pecahSubSlotKataKunci({
      kataKunci: deteksi,
      rentangSlot: { mulai, selesai: akhir },
      durasiMinimum: 0.9,
    });
    if (subSlots.length < 2) {
      slot.kata_kunci_flag = `multi_keras_tidak_terpecah:${[...new Set(kerasVo.map((k) => k.id))].join("+")}`;
      hasil.push(slot);
      return;
    }
    // Iris kata menurut batas sub-slot (timing kata bila ada).
    const kataSlot: WordTiming[] = Array.isArray(slot.kata) ? slot.kata : [];
    const kataTeks = String(slot.teks_asli || "").split(/\s+/).filter(Boolean);
    const anak: Array<Record<string, any>> = [];
    let kataMulaiIdx = 0;
    for (let si = 0; si < subSlots.length; si++) {
      const sub = subSlots[si];
      const batasAkhir = si === subSlots.length - 1 ? Infinity : sub.selesai;
      let kataAnak: WordTiming[] = [];
      let teksAnak = "";
      if (kataSlot.length) {
        kataAnak = kataSlot.filter((k) => {
          const tengah = (Number(k.mulai) + Number(k.akhir)) / 2;
          return tengah >= sub.mulai - 1e-6 && tengah < batasAkhir;
        });
        teksAnak = kataAnak.map((k) => k.kata).join(" ");
      } else if (kataTeks.length) {
        const fraksiAkhir =
          si === subSlots.length - 1
            ? 1
            : (sub.selesai - mulai) / Math.max(1e-6, akhir - mulai);
        const kataAkhirIdx =
          si === subSlots.length - 1
            ? kataTeks.length
            : Math.max(
                kataMulaiIdx + 1,
                Math.min(kataTeks.length - (subSlots.length - si - 1), Math.round(fraksiAkhir * kataTeks.length))
              );
        teksAnak = kataTeks.slice(kataMulaiIdx, kataAkhirIdx).join(" ");
        kataMulaiIdx = kataAkhirIdx;
      }
      if (!teksAnak.trim()) {
        anak.length = 0;
        break;
      }
      const durAnak = Math.max(1e-6, sub.selesai - sub.mulai);
      const kataAnakFinal =
        kataAnak.length && kataAnak.length === teksAnak.split(/\s+/).filter(Boolean).length
          ? kataAnak
          : bangunWordTimingsSilabel(teksAnak, sub.mulai, sub.selesai, []);
      const visualCue = String(slot.arahan_visual || slot.visual_cue || "");
      const labelBuktiAnak = opsi.kataKunciJson
        ? ekstrakLabelBukti(teksAnak, opsi.kataKunciJson, opsi.daftarBuktiProyek)
        : [...(slot.label_bukti || [])];
      const child: Record<string, any> = {
        ...slot,
        mulai: Number(sub.mulai.toFixed(4)),
        akhir: Number(sub.selesai.toFixed(4)),
        durasi: Number(durAnak.toFixed(4)),
        teks: teksAnak,
        teks_asli: teksAnak,
        teks_terjemahan: teksAnak,
        kata: kataAnakFinal,
        kepadatan_kata: Number(
          (teksAnak.split(/\s+/).filter(Boolean).length / durAnak).toFixed(2)
        ),
        padat:
          teksAnak.split(/\s+/).filter(Boolean).length / durAnak >=
          (opsi.cfg?.ambang_padat ?? 2.2),
        label_bukti: labelBuktiAnak,
        kata_visual: ekstrakKataVisualNarasi(teksAnak, visualCue),
        intent_visual: extractBlueprintIntent(
          teksAnak,
          visualCue,
          (slot.fase_pacing || "body") as FasePacing,
          labelBuktiAnak
        ),
        kata_kunci_sub_indeks: si,
        ...(typeof slot.sub_indeks === "number"
          ? { sub_indeks: slot.sub_indeks + si }
          : {}),
        ...(si > 0 ? { transition_in: "hard_cut" } : {}),
        sentence_complete:
          si === subSlots.length - 1
            ? Boolean(slot.sentence_complete)
            : /[.!?]["']?$/.test(teksAnak.trim()),
        dramatic_pause_after:
          si === subSlots.length - 1 ? Boolean(slot.dramatic_pause_after) : false,
      };
      if (
        child.vocal_stress_time != null &&
        (Number(child.vocal_stress_time) < sub.mulai ||
          Number(child.vocal_stress_time) > sub.selesai)
      ) {
        delete child.vocal_stress_time;
        delete child.vocal_stress_word;
      }
      // Anotasi ulang dari teks anak; utama dipaksa kata kunci
      // penentu sub-slot ini (urutan ucap), bukan panduan saudara.
      anotasiKataKunciSlot(child, { ...opsi, indeksSlot: idx });
      if (sub.kataKunciUtama) {
        const utamaRingkas = ringkasKataKunci(sub.kataKunciUtama);
        child.kata_kunci_utama = utamaRingkas;
        child.kata_kunci_jangkar_detik = utamaRingkas.detik_jangkar;
        if (!child.kata_kunci.some((k: any) => k.id === utamaRingkas.id)) {
          child.kata_kunci = [utamaRingkas, ...child.kata_kunci];
        }
      }
      delete child.kata_kunci_flag;
      anak.push(child);
    }
    if (anak.length < 2) {
      slot.kata_kunci_flag = `multi_keras_tidak_terpecah:${[...new Set(kerasVo.map((k) => k.id))].join("+")}`;
      hasil.push(slot);
      return;
    }
    hasil.push(...anak);
  });
  return hasil;
}

/**
 * Terapkan splitter jeda napas/informasi pada slot hasil analisisNarasi
 * (pasca-merge, sebelum kontrak/seleksi di pipeline). Pecahan mewarisi
 * segmen_indeks, pilar, dan arahan_visual/visual_direction induk lewat
 * metadata yang diteruskan splitter; intent/label/kata_visual dihitung
 * ulang per sub-klausa agar visual mengikuti informasi yang diucapkan.
 * KATAKLIP_BREATH_CUTS=0 = slot dikembalikan apa adanya.
 */
export function terapkanPecahSlotNapas(
  slots: Array<Record<string, any>>,
  cfg: KonfigurasiData,
  silences: Array<{ start: number; end: number }>,
  kataKunci: Record<string, any>,
  daftarBuktiProyek?: string[] | null
): Array<Record<string, any>> {
  if (!breathCutsAktifServer() || slots.length === 0) return slots;
  const hasil = pecahSlotPerJedaDanInformasi(slots, silences, {
    ambangJeda: ambangJedaKlausa(cfg),
    minChild: 0.9,
    maxHold: 4.0,
  });
  const jumlahPerParent = new Map<number, number>();
  hasil.forEach((h) => {
    jumlahPerParent.set(h.parent_indeks, (jumlahPerParent.get(h.parent_indeks) || 0) + 1);
  });
  const dariSatuSlot = slots.length === 1 && hasil.length > 1;

  hasil.forEach((h, idx) => {
    const teksSub = String(h.teks_asli ?? h.teks ?? "");
    const dur = Math.max(Number(h.akhir) - Number(h.mulai), 1e-6);
    const words = teksSub.split(/\s+/).filter(Boolean);
    h.teks = teksSub;
    h.teks_asli = teksSub;
    h.teks_terjemahan = teksSub;
    h.kepadatan_kata = Number((words.length / dur).toFixed(2));
    h.padat = words.length / dur >= cfg.ambang_padat;
    // Kata teriris splitter bila selaras; selain itu bangun ulang per sub-klausa.
    const kataCocok =
      Array.isArray(h.kata) &&
      h.kata.length === words.length &&
      h.kata.every((k: WordTiming, ki: number) => bersihkanKata(k.kata) === bersihkanKata(words[ki]));
    if (!kataCocok) {
      h.kata = bangunWordTimingsSilabel(teksSub, Number(h.mulai), Number(h.akhir), silences);
    }
    const visualCue = String(h.arahan_visual || h.visual_cue || "").trim();
    h.label_bukti = ekstrakLabelBukti(teksSub, kataKunci, daftarBuktiProyek);
    h.kata_visual = ekstrakKataVisualNarasi(teksSub, visualCue);
    h.intent_visual = extractBlueprintIntent(
      teksSub,
      visualCue,
      (h.fase_pacing || "body") as FasePacing,
      h.label_bukti
    );
    h.sentence_complete =
      /[.!?]["']?$/.test(teksSub.trim()) || Boolean(h.dramatic_pause_after);
    const terakhirDariParent = h.sub_indeks === (jumlahPerParent.get(h.parent_indeks) || 1) - 1;
    if (!terakhirDariParent) {
      // Jeda dramatis & penekanan vokal induk hanya milik pecahan yang memuatnya.
      h.dramatic_pause_after = false;
      h.sentence_complete = /[.!?]["']?$/.test(teksSub.trim());
    }
    if (
      h.vocal_stress_time != null &&
      (Number(h.vocal_stress_time) < Number(h.mulai) || Number(h.vocal_stress_time) > Number(h.akhir))
    ) {
      delete h.vocal_stress_time;
      delete h.vocal_stress_word;
    }
    if (h.sub_indeks > 0) h.transition_in = "hard_cut";
    if (dariSatuSlot) {
      // Blueprint/skrip satu segmen: fase mengikuti posisi pecahan.
      h.fase_pacing = idx === 0 ? "opening" : idx === hasil.length - 1 ? "closing" : "body";
    }
  });
  return hasil;
}

export function gabungkanSlotKontinuitasVisual(
  inputSlots: Array<Record<string, any>>,
  cfg: KonfigurasiData,
  silences?: Array<{ start: number; end: number }>
): Array<Record<string, any>> {
  if (inputSlots.length <= 1) return inputSlots;
  const ritme = String(cfg.ritme_editing || "standar").toLowerCase();

  // Pass 1: Assemble VisualIdeaBlocks from fragmented SRT cues / sub-sentence STT segments.
  // Never leave an incomplete sentence dangling mid-phrase across two visual cuts unless > 7.2s.
  const sentenceBlocks: Array<Record<string, any>> = [{ ...inputSlots[0] }];
  for (let i = 1; i < inputSlots.length; i++) {
    const curr = inputSlots[i];
    const prev = sentenceBlocks[sentenceBlocks.length - 1];
    const prevText = String(prev.teks_asli || "").trim();
    const endsSentence = /[.!?]["']?$/.test(prevText);
    const hasExplicitSeg = prev.segmen_indeks != null || curr.segmen_indeks != null;
    const sameSeg = !hasExplicitSeg || prev.segmen_indeks === curr.segmen_indeks;
    const prevWords = prevText.split(/\s+/).filter(Boolean);
    const prevLastWord = prevWords[prevWords.length - 1] || "";
    const dangling = !endsSentence && isDanglingTailWord(prevLastWord);
    const combinedDur = Number(curr.akhir) - Number(prev.mulai);

    if (
      ((!endsSentence && sameSeg && combinedDur <= 7.2) || (dangling && combinedDur <= 7.8)) &&
      bolehMergeMelewatiJeda(prev, curr, cfg, silences)
    ) {
      sentenceBlocks[sentenceBlocks.length - 1] = mergeTwoNarrationSlots(prev, curr, cfg, silences);
    } else {
      sentenceBlocks.push({ ...curr });
    }
  }

  // Pass 2: Role-aware pacing continuity merge across compatible adjacent blocks
  const merged: Array<Record<string, any>> = [{ ...sentenceBlocks[0] }];

  for (let i = 1; i < sentenceBlocks.length; i++) {
    const curr = sentenceBlocks[i];
    const prev = merged[merged.length - 1];

    const sameFase = (prev.fase_pacing || "body") === (curr.fase_pacing || "body");
    const hasExplicitSeg = prev.segmen_indeks != null || curr.segmen_indeks != null;
    const sameSeg = !hasExplicitSeg || prev.segmen_indeks === curr.segmen_indeks;

    if (!sameFase || !sameSeg) {
      merged.push({ ...curr });
      continue;
    }

    const specPrev = getRolePacingSpec(prev, ritme);
    const specCurr = getRolePacingSpec(curr, ritme);
    const prevDur = Number(prev.akhir) - Number(prev.mulai);
    const currDur = Number(curr.akhir) - Number(curr.mulai);
    const combinedDur = Number(curr.akhir) - Number(prev.mulai);

    if (specPrev.bucket === "hook" || specCurr.bucket === "hook") {
      if (
        (prevDur < 0.85 || currDur < 0.85) &&
        combinedDur <= 2.6 &&
        bolehMergeMelewatiJeda(prev, curr, cfg, silences)
      ) {
        merged[merged.length - 1] = mergeTwoNarrationSlots(prev, curr, cfg, silences);
      } else {
        merged.push({ ...curr });
      }
      continue;
    }

    const compatibleRole =
      specPrev.bucket === specCurr.bucket ||
      ((specPrev.bucket === "demo" || specPrev.bucket === "bukti") &&
        (specCurr.bucket === "demo" || specCurr.bucket === "bukti") &&
        prevDur < specPrev.minHold);

    const prevText = String(prev.teks_asli || "").trim();
    const unfinishedSentence = prevText.length > 0 && !/[.!?]["']?$/.test(prevText);
    const sameVisualIdea = shouldMergeSameVisualIdea(
      {
        teks: prev.teks_asli,
        pillar: prev.affiliate_pillar,
        objek_fokus: prev.intent_visual?.objek_fokus,
        aksi_bukti: prev.intent_visual?.aksi_bukti,
        label_bukti: prev.label_bukti,
        kata_visual: prev.kata_visual,
        shot_grammar: prev.intent_visual?.shot_grammar,
      },
      {
        teks: curr.teks_asli,
        pillar: curr.affiliate_pillar,
        objek_fokus: curr.intent_visual?.objek_fokus,
        aksi_bukti: curr.intent_visual?.aksi_bukti,
        label_bukti: curr.label_bukti,
        kata_visual: curr.kata_visual,
        shot_grammar: curr.intent_visual?.shot_grammar,
      }
    );

    // Allow holding a single cohesive visual idea slightly longer so visuals don't jump mid-message
    const maxAllowed = sameVisualIdea
      ? Math.max(specPrev.maxHold, specCurr.maxHold, 6.2)
      : Math.max(specPrev.maxHold, specCurr.maxHold);

    if (!compatibleRole || combinedDur > maxAllowed) {
      merged.push({ ...curr });
      continue;
    }

    const shouldMerge =
      ((hasExplicitSeg && sameSeg) ||
        prevDur < specPrev.minHold ||
        currDur < 1.15 ||
        unfinishedSentence ||
        sameVisualIdea) &&
      bolehMergeMelewatiJeda(prev, curr, cfg, silences);

    if (shouldMerge) {
      merged[merged.length - 1] = mergeTwoNarrationSlots(prev, curr, cfg, silences);
    } else {
      merged.push({ ...curr });
    }
  }

  // Cleanup any lingering tiny non-opening micro-slots (< 0.95s) into their same-phase/segment neighbor
  for (let idx = merged.length - 1; idx >= 0; idx--) {
    if (merged.length <= 2) break;
    const s = merged[idx];
    const dur = Number(s.akhir) - Number(s.mulai);
    const spec = getRolePacingSpec(s, ritme);
    if (spec.bucket === "hook" || dur >= 0.95) continue;

    const prev = idx > 0 ? merged[idx - 1] : null;
    const next = idx + 1 < merged.length ? merged[idx + 1] : null;
    const canPrev =
      prev &&
      prev.fase_pacing === s.fase_pacing &&
      (prev.segmen_indeks == null || s.segmen_indeks == null || prev.segmen_indeks === s.segmen_indeks) &&
      Number(s.akhir) - Number(prev.mulai) <= Math.max(getRolePacingSpec(prev, ritme).maxHold + 0.9, 5.5) &&
      bolehMergeMelewatiJeda(prev, s, cfg, silences);
    const canNext =
      next &&
      next.fase_pacing === s.fase_pacing &&
      (next.segmen_indeks == null || s.segmen_indeks == null || next.segmen_indeks === s.segmen_indeks) &&
      Number(next.akhir) - Number(s.mulai) <= Math.max(getRolePacingSpec(next, ritme).maxHold + 0.9, 5.5) &&
      bolehMergeMelewatiJeda(s, next, cfg, silences);

    if (canPrev && prev) {
      merged[idx - 1] = mergeTwoNarrationSlots(prev, s, cfg, silences);
      merged.splice(idx, 1);
    } else if (canNext && next) {
      merged[idx] = mergeTwoNarrationSlots(s, next, cfg, silences);
      merged.splice(idx + 1, 1);
    }
  }

  return merged;
}

export async function analisisNarasi(params: {
  fileAudio: string;
  durAudio: number;
  cfg: KonfigurasiData;
  infoProyek?: InfoProyek | null;
  skripTeks?: string;
  skripPath?: string | null;
  beatsBgm?: number[];
  folderCache?: string;
  voKeepSegments?: Array<[number, number]>;
  onTranskripInfo?: (meta: TranskripMeta) => void;
}): Promise<Array<Record<string, any>>> {
  const {
    fileAudio,
    durAudio,
    cfg,
    infoProyek,
    skripTeks = "",
    skripPath,
    beatsBgm = [],
    folderCache,
    voKeepSegments,
    onTranskripInfo,
  } = params;
  const kataKunci = muatKataKunci(cfg.path_kata_kunci);
  const daftarBuktiProyek = infoProyek?.daftar_bukti || [];
  const audioBersih = await preprosesAudioUntukTranskrip(fileAudio, folderCache);

  const [silences, vocalPeaks] = await Promise.all([
    deteksiJedaMikroDanEnergi(audioBersih, durAudio, folderCache),
    deteksiPuncakEnergiVo(audioBersih, folderCache),
  ]);

  let rawSlots: Array<{
    mulai: number;
    akhir: number;
    teks_asli: string;
    words?: WordTiming[];
    peran_preset?: PeranAlur;
    visual_cue?: string;
    segmen_indeks?: number;
    emotion_tone?: EmotionMood;
    energy_score?: number;
    vocal_stress_word?: string;
    dramatic_pause_after?: boolean;
    pace_feel?: "cepat" | "normal" | "lambat_reflektif";
    visual_metaphor?: string;
  }> = [];

  let transkripMeta: TranskripMeta = {
    status: "gagal_stt",
    sumber: "tidak_ada",
    peringatan: null,
    kemiripan_skrip: null,
  };

  const blueprint: GagaswaraScriptBlueprint | null =
    infoProyek?.gagaswara_blueprint &&
    Array.isArray(infoProyek.gagaswara_blueprint.segments) &&
    infoProyek.gagaswara_blueprint.segments.length > 0
      ? infoProyek.gagaswara_blueprint
      : null;

  const srtParsed = skripTeks.trim() ? parseSrtBlocks(skripTeks) : [];
  const hasSrtFormat = Boolean(
    skripTeks.trim() && (skripPath?.toLowerCase().endsWith(".srt") || srtParsed.length > 0)
  );

  if (hasSrtFormat && srtParsed.length) {
    const hasTrimMap = Boolean(voKeepSegments && voKeepSegments.length > 0);
    const remapped = srtParsed.map((b) => ({
      start: hasTrimMap ? remapTimestampAfterTrim(b.start, voKeepSegments!) : b.start,
      end: hasTrimMap ? remapTimestampAfterTrim(b.end, voKeepSegments!) : b.end,
      text: b.text,
    }));
    let prevEnd = 0;
    rawSlots = remapped.map((b, idx) => {
      const s = idx === 0 ? 0 : Math.max(prevEnd, b.start);
      const e =
        idx === remapped.length - 1
          ? durAudio
          : Math.min(durAudio - 0.15, Math.max(s + 0.35, b.end));
      prevEnd = e;
      return {
        mulai: s,
        akhir: e,
        teks_asli: b.text,
      };
    });
    const isFallbackSrt = blueprint?.srt_method === "client_fallback";
    transkripMeta = {
      status: isFallbackSrt ? "srt_estimasi_lokal" : "srt_timecode",
      sumber: isFallbackSrt
        ? hasTrimMap
          ? "file_srt_estimasi_lokal_trim"
          : "file_srt_estimasi_lokal"
        : hasTrimMap
          ? "file_srt_selaras_trim"
          : "file_srt",
      peringatan: isFallbackSrt
        ? "Timing SRT berasal dari estimasi lokal browser (client fallback), bukan alignment akustik penuh. Pemotongan J/L-cut dinonaktifkan agar potongan tetap aman pada jeda suara."
        : null,
      kemiripan_skrip: 1,
      teks_transkrip_vo: remapped.map((b) => b.text).join(" "),
    };
  }

  let usedGeminiVo = false;
  let whisperRes: WhisperResult | null = null;

  if (!rawSlots.length) {
    const hints = [
      infoProyek?.nama_produk || "",
      ...daftarBuktiProyek,
    ]
      .map((s) => String(s || "").trim())
      .filter(Boolean);

    let gemWarning: string | null = null;
    let gemSegments: Array<{
      mulai: number;
      akhir: number;
      teks_asli: string;
      words?: WordTiming[];
      peran_preset?: PeranAlur;
      visual_cue?: string;
      emotion_tone?: EmotionMood;
      energy_score?: number;
      vocal_stress_word?: string;
      dramatic_pause_after?: boolean;
      pace_feel?: "cepat" | "normal" | "lambat_reflektif";
      visual_metaphor?: string;
    }> = [];
    let verbatimText: string | null = null;

    if (isGeminiConfigured()) {
      const gemVo = await transcribeVoSegmentsWithGemini({
        audioPath: audioBersih,
        durAudio,
        existingScriptText: skripTeks,
        productName: infoProyek?.nama_produk,
        hints,
        silences,
        folderCache,
      });
      gemWarning = gemVo.warning;
      verbatimText = gemVo.verbatimTranscript;
      if (gemVo.segments.length >= 2) {
        usedGeminiVo = true;
        gemSegments = gemVo.segments.map((seg) => ({
          mulai: seg.start,
          akhir: seg.end,
          teks_asli: seg.text,
          ...(seg.words?.length
            ? {
                words: seg.words.map((w) => ({
                  kata: w.word,
                  mulai: w.start,
                  akhir: w.end,
                })),
              }
            : {}),
          ...(seg.peran_alur ? { peran_preset: seg.peran_alur } : {}),
          ...(seg.visual_cue ? { visual_cue: seg.visual_cue } : {}),
          ...(seg.emotion_tone ? { emotion_tone: seg.emotion_tone as EmotionMood } : {}),
          ...(seg.energy_score != null ? { energy_score: seg.energy_score } : {}),
          ...(seg.vocal_stress_word ? { vocal_stress_word: seg.vocal_stress_word } : {}),
          ...(seg.dramatic_pause_after != null ? { dramatic_pause_after: seg.dramatic_pause_after } : {}),
          ...(seg.pace_feel ? { pace_feel: seg.pace_feel } : {}),
          ...(seg.visual_metaphor ? { visual_metaphor: seg.visual_metaphor } : {}),
        }));
      }
    }

    if (!gemSegments.length) {
      whisperRes = await transkripWhisperLokal(audioBersih, cfg, folderCache);
    }

    const sttSegments = gemSegments.length
      ? gemSegments
      : whisperRes && whisperRes.segments.length >= 2
        ? whisperRes.segments.map((seg, idx) => ({
            mulai: idx === 0 ? 0 : seg.start,
            akhir: idx === whisperRes!.segments.length - 1 ? durAudio : seg.end,
            teks_asli: seg.text || "",
            words: seg.words,
          }))
        : [];

    // When a Gagaswara blueprint is available without SRT, expand clauses per segment to preserve exact segment indices
    const bpClausePairs: Array<{ text: string; segIdx: number }> = [];
    if (blueprint) {
      blueprint.segments.forEach((seg, sIdx) => {
        const subClauses = pecahKalimatSkrip(seg.spoken_dialogue || "");
        if (subClauses.length) {
          for (const c of subClauses) {
            bpClausePairs.push({ text: c, segIdx: sIdx });
          }
        } else if (seg.spoken_dialogue?.trim()) {
          bpClausePairs.push({ text: seg.spoken_dialogue.trim(), segIdx: sIdx });
        }
      });
    }
    const clauses = bpClausePairs.length ? bpClausePairs.map((p) => p.text) : pecahKalimatSkrip(skripTeks);

    if (sttSegments.length >= 2) {
      const joinedStt = (verbatimText && verbatimText !== "[MUSIK_SAJA]"
        ? verbatimText
        : sttSegments.map((s) => s.teks_asli).join(" ")
      ).trim();

      if (skripTeks.trim() || clauses.length) {
        const refScript = skripTeks.trim() || clauses.join(" ");
        const sim = kesamaanTeksNarasi(joinedStt, refScript);
        if (sim < 0.42) {
          rawSlots = sttSegments;
          transkripMeta = {
            status: "skrip_berbeda_pakai_vo",
            sumber: usedGeminiVo ? "gemini_vo" : "whisper_lokal",
            kemiripan_skrip: sim,
            teks_transkrip_vo: joinedStt,
            peringatan:
              `Teks skrip berbeda jauh (kemiripan ${Math.round(sim * 100)}%) dengan ucapan aktual di Voice Over. ` +
              `Subtitle menggunakan hasil transkrip langsung dari suara VO.`,
          };
        } else {
          if (clauses.length === sttSegments.length) {
            rawSlots = sttSegments.map((seg, i) => ({
              ...seg,
              teks_asli: clauses[i],
              words: alignScriptWordsToSttTimings(
                clauses[i],
                seg.words,
                Number(seg.mulai || 0),
                Number(seg.akhir || durAudio)
              ),
              ...(bpClausePairs[i] ? { segmen_indeks: bpClausePairs[i].segIdx } : {}),
            }));
          } else if (clauses.length >= 2) {
            // Preserve complete script sentences anchored onto all flattened acoustic STT word timestamps
            const flatSttWords: WordTiming[] = [];
            for (const seg of sttSegments) {
              if (Array.isArray(seg.words) && seg.words.length > 0) {
                flatSttWords.push(...seg.words);
              } else {
                flatSttWords.push(
                  ...bangunWordTimingsSilabel(seg.teks_asli, Number(seg.mulai || 0), Number(seg.akhir || durAudio), silences)
                );
              }
            }
            const alignedAll = alignScriptWordsToSttTimings(clauses.join(" "), flatSttWords, 0, durAudio);
            if (alignedAll && alignedAll.length >= clauses.length) {
              let cursorIdx = 0;
              rawSlots = clauses.map((cText, ci) => {
                const wList = cText.split(/\s+/).filter(Boolean);
                const slice = alignedAll.slice(cursorIdx, cursorIdx + wList.length);
                cursorIdx += wList.length;
                const prevEnd = ci === 0 ? 0 : slice[0]?.mulai ?? 0;
                const startT = ci === 0 ? 0 : Math.max(0, Number((prevEnd - 0.03).toFixed(3)));
                const endT =
                  ci === clauses.length - 1
                    ? durAudio
                    : Math.min(durAudio - 0.15, Number(((slice[slice.length - 1]?.akhir ?? startT + 1.5) + 0.03).toFixed(3)));
                return {
                  mulai: startT,
                  akhir: Math.max(startT + 0.35, endT),
                  teks_asli: cText,
                  words: slice.length === wList.length ? slice : undefined,
                  ...(bpClausePairs[ci] ? { segmen_indeks: bpClausePairs[ci].segIdx } : {}),
                };
              });
              // Close gaps monotonically between reconstructed complete sentence slots
              for (let r = 0; r < rawSlots.length - 1; r++) {
                const mid = (rawSlots[r].akhir + rawSlots[r + 1].mulai) * 0.5;
                rawSlots[r].akhir = Number(mid.toFixed(3));
                rawSlots[r + 1].mulai = rawSlots[r].akhir;
              }
            } else {
              rawSlots = sttSegments;
            }
          } else {
            rawSlots = sttSegments;
          }
          transkripMeta = {
            status: "selaras_skrip_dan_vo",
            sumber: usedGeminiVo ? "gemini_vo+skrip" : "whisper+skrip",
            kemiripan_skrip: sim,
            teks_transkrip_vo: joinedStt,
            peringatan: null,
          };
        }
      } else {
        rawSlots = sttSegments;
        transkripMeta = {
          status: usedGeminiVo ? "stt_vo_otomatis" : "whisper_lokal",
          sumber: usedGeminiVo ? "gemini_vo" : "whisper_lokal",
          kemiripan_skrip: null,
          teks_transkrip_vo: joinedStt,
          peringatan: null,
        };
      }
    } else if (clauses.length >= 2) {
      const alignedClauses = selaraskanKlausaKeJeda({
        clauses,
        durAudio,
        silences,
        hookMin: cfg.durasi_hook_min,
        hookMax: cfg.durasi_hook_maks,
      });
      rawSlots = alignedClauses.map((c, idx) => ({
        ...c,
        ...(bpClausePairs[idx] ? { segmen_indeks: bpClausePairs[idx].segIdx } : {}),
      }));
      transkripMeta = {
        status: "skrip_manual_tanpa_stt",
        sumber: blueprint ? "gagaswara_blueprint" : "skrip_txt",
        kemiripan_skrip: null,
        teks_transkrip_vo: clauses.join(" "),
        peringatan: isGeminiConfigured()
          ? gemWarning ||
            "Transkripsi AI VO belum mengembalikan segmen; subtitle diselaraskan dari skrip teks ke jeda audio."
          : "Menggunakan skrip teks manual karena GEMINI_API_KEY / Whisper lokal belum aktif.",
      };
    } else {
      const boundaries: number[] = [0];
      for (const sil of silences) {
        const mid = (sil.start + sil.end) / 2;
        if (mid - boundaries[boundaries.length - 1] >= cfg.rentang_slot_min && durAudio - mid >= 1.0) {
          if (boundaries.length === 1 && mid > cfg.durasi_hook_maks) {
            boundaries.push(Math.min(cfg.durasi_hook_maks, 2.5));
          }
          if (mid - boundaries[boundaries.length - 1] >= cfg.rentang_slot_min) {
            boundaries.push(mid);
          }
        }
      }
      boundaries.push(durAudio);

      const refined: Array<[number, number]> = [];
      for (let i = 0; i < boundaries.length - 1; i++) {
        let a = boundaries[i];
        const b = boundaries[i + 1];
        if (i === 0 && b - a > cfg.durasi_hook_maks) {
          const hookEnd = Math.min(cfg.durasi_hook_maks, 2.4);
          refined.push([a, hookEnd]);
          a = hookEnd;
        }
        const dur = b - a;
        // Avoid blind 2.6s chopping: keep silence-bounded natural speech runs intact up to 5.6s
        const maxNaturalSpan = Math.max(4.8, Math.min(6.4, (cfg.rentang_slot_maks || 4.5) * 1.35));
        if (dur <= maxNaturalSpan) {
          refined.push([a, b]);
        } else {
          const n = Math.max(2, Math.ceil(dur / 4.2));
          for (let k = 0; k < n; k++) {
            refined.push([a + (dur * k) / n, a + (dur * (k + 1)) / n]);
          }
        }
      }

      rawSlots = refined.map(([a, b], idx) => ({
        mulai: a,
        akhir: b,
        teks_asli: clauses.length === 1 && idx === 0 ? clauses[0] : "",
      }));
      transkripMeta = {
        status: "gagal_stt",
        sumber: "deteksi_jeda",
        kemiripan_skrip: null,
        peringatan:
          gemWarning ||
          "Transkrip VO belum tersedia (GEMINI_API_KEY / Whisper lokal belum aktif dan skrip tidak ditemukan). Subtitle dikosongkan agar tidak menampilkan teks palsu.",
      };
    }
  }

  const hasWordConfidence =
    transkripMeta.status === "selaras_skrip_dan_vo" ||
    transkripMeta.status === "stt_vo_otomatis" ||
    transkripMeta.status === "whisper_lokal" ||
    transkripMeta.status === "srt_timecode";

  // Beat-aware snapping on intermediate boundaries ONLY when STT confidence is high AND beat falls inside an acoustic breath pause
  if (cfg.beat_sync_bgm && hasWordConfidence && beatsBgm.length && rawSlots.length > 2) {
    for (let i = 1; i < rawSlots.length - 1; i++) {
      const curEnd = rawSlots[i].akhir;
      const matchingSil = silences.find(
        (sil) => sil.end - sil.start >= 0.09 && curEnd >= sil.start - 0.14 && curEnd <= sil.end + 0.14
      );
      if (!matchingSil) continue;
      const pauseMin = matchingSil.start + 0.015;
      const pauseMax = matchingSil.end - 0.015;
      if (pauseMax <= pauseMin) continue;
      const minA = Math.max(rawSlots[i].mulai + 0.75, pauseMin);
      const maxB = Math.min(rawSlots[i + 1].akhir - 0.75, pauseMax);
      if (maxB > minA) {
        const snapped = selaraskanBatasKeBeat(curEnd, beatsBgm, minA, maxB, 0.1);
        rawSlots[i].akhir = snapped;
        rawSlots[i + 1].mulai = snapped;
      }
    }
  }

  // Map rawSlots monotonically to Gagaswara blueprint segments when present
  const mappedSegIndices: Array<number | null> = rawSlots.map(() => null);
  if (blueprint && blueprint.segments.length > 0 && rawSlots.length > 0) {
    const segs = blueprint.segments;
    const totalSegs = segs.length;
    const hasExactMap =
      Array.isArray(blueprint.cue_segment_map) &&
      blueprint.cue_segment_map.length === rawSlots.length;
    const hasPartialCueMap =
      Array.isArray(blueprint.cue_segment_map) &&
      blueprint.cue_segment_map.length > 0 &&
      blueprint.cue_segment_map.length !== rawSlots.length;
    const hasDirectSegMap = rawSlots.every((r) => typeof r.segmen_indeks === "number");

    if (hasExactMap) {
      for (let i = 0; i < rawSlots.length; i++) {
        const idxVal = Number(blueprint.cue_segment_map![i]);
        mappedSegIndices[i] = Math.max(0, Math.min(totalSegs - 1, Number.isFinite(idxVal) ? idxVal : 0));
      }
    } else if (hasDirectSegMap) {
      for (let i = 0; i < rawSlots.length; i++) {
        mappedSegIndices[i] = Math.max(0, Math.min(totalSegs - 1, Number(rawSlots[i].segmen_indeks)));
      }
    } else if (rawSlots.length === totalSegs) {
      for (let i = 0; i < rawSlots.length; i++) {
        mappedSegIndices[i] = i;
      }
    } else {
      const weights = segs.map((sg) => Math.max(12, String(sg.spoken_dialogue || "").replace(/\s+/g, "").length));
      const totalW = weights.reduce((acc, w) => acc + w, 0);
      const segStartNorm: number[] = [];
      let acc = 0;
      for (const w of weights) {
        segStartNorm.push(acc / Math.max(totalW, 1));
        acc += w;
      }

      let cursor = 0;
      for (let i = 0; i < rawSlots.length; i++) {
        if (i === 0) {
          cursor = 0;
          mappedSegIndices[i] = 0;
          continue;
        }
        const projectedMapIdx = hasPartialCueMap
          ? Math.max(
              0,
              Math.min(
                totalSegs - 1,
                Number(
                  blueprint.cue_segment_map![
                    Math.min(
                      blueprint.cue_segment_map!.length - 1,
                      Math.round(
                        (i * (blueprint.cue_segment_map!.length - 1)) /
                          Math.max(1, rawSlots.length - 1)
                      )
                    )
                  ]
                ) || 0
              )
            )
          : null;
        const midNorm =
          ((Number(rawSlots[i].mulai) + Number(rawSlots[i].akhir)) / 2) /
          Math.max(durAudio, 1e-6);
        while (cursor < totalSegs - 1) {
          const simCur = kesamaanTeksNarasi(rawSlots[i].teks_asli, segs[cursor].spoken_dialogue || "");
          const simNext = kesamaanTeksNarasi(rawSlots[i].teks_asli, segs[cursor + 1].spoken_dialogue || "");
          const passedBoundary = midNorm >= segStartNorm[cursor + 1] - 0.025 && simCur < 0.38;
          const clearlyNext = simNext > simCur + 0.08;
          const mapSuggestsNext =
            projectedMapIdx != null && projectedMapIdx > cursor && simNext >= simCur - 0.05;
          if (clearlyNext || passedBoundary || mapSuggestsNext) {
            cursor++;
          } else {
            break;
          }
        }
        if (i === rawSlots.length - 1 && totalSegs >= 2 && cursor < totalSegs - 1 && midNorm >= 0.72) {
          const simCur = kesamaanTeksNarasi(rawSlots[i].teks_asli, segs[cursor].spoken_dialogue || "");
          const simLast = kesamaanTeksNarasi(rawSlots[i].teks_asli, segs[totalSegs - 1].spoken_dialogue || "");
          if (simLast >= simCur) {
            cursor = totalSegs - 1;
          }
        }
        mappedSegIndices[i] = cursor;
      }
    }
  }

  // Snap internal boundaries to FPS grid, and keep final slot end exact >= durAudio
  const slots: Array<Record<string, any>> = [];
  for (let i = 0; i < rawSlots.length; i++) {
    const a = i === 0 ? 0 : slots[i - 1].akhir;
    let b =
      i === rawSlots.length - 1
        ? Number(Math.max(a + 1 / cfg.fps, durAudio).toFixed(6))
        : snapWaktu(rawSlots[i].akhir, cfg.fps);
    // Do not forcibly truncate an unfinished opening hook sentence mid-speech when STT/script boundary exists
    if (
      i === 0 &&
      rawSlots.length > 1 &&
      !hasWordConfidence &&
      transkripMeta.status !== "srt_timecode" &&
      !/[.!?]["']?$/.test(String(rawSlots[i].teks_asli || "").trim())
    ) {
      b = Math.min(b, snapWaktu(cfg.durasi_hook_maks, cfg.fps));
    }
    if (b <= a) b = snapWaktu(a + 1 / cfg.fps, cfg.fps);

    const teksAsli = rawSlots[i].teks_asli.trim();
    const durSlot = Math.max(b - a, 1e-6);
    const words = teksAsli.split(/\s+/).filter(Boolean);
    const kepadatan = words.length / durSlot;
    const padat = kepadatan >= cfg.ambang_padat;
    const kata =
      rawSlots[i].words && rawSlots[i].words!.length === words.length
        ? rawSlots[i].words!
        : bangunWordTimingsSilabel(teksAsli, a, b, silences);
    const labelBukti = ekstrakLabelBukti(teksAsli, kataKunci, daftarBuktiProyek);

    const segIdx = mappedSegIndices[i];
    const bpSeg =
      blueprint && segIdx != null && blueprint.segments[segIdx]
        ? blueprint.segments[segIdx]
        : null;
    const visualCue = bpSeg
      ? String(bpSeg.visual_direction || rawSlots[i].visual_cue || "").trim()
      : String(rawSlots[i].visual_cue || "").trim();
    const kataVisual = ekstrakKataVisualNarasi(teksAsli, visualCue);
    const fasePacing: FasePacing = bpSeg
      ? inferFasePacing(segIdx!, blueprint!.segments.length, bpSeg.segment_name)
      : i === 0
        ? "opening"
        : i === rawSlots.length - 1
          ? "closing"
          : "body";

    const peranSlot = bpSeg
      ? bpSeg.segment_name
      : rawSlots[i].peran_preset ||
        (fasePacing === "opening" ? "Pembuka" : fasePacing === "closing" ? "Penutup" : "Isi");
    const metodePeran = bpSeg
      ? "gagaswara_blueprint"
      : rawSlots[i].peran_preset
        ? "gemini_vo"
        : usedGeminiVo
          ? "gemini_vo+fase"
          : whisperRes
            ? "whisper+fase"
            : "fase_pacing";

    const intentVisual = extractBlueprintIntent(teksAsli, visualCue, fasePacing, labelBukti);

    slots.push({
      mulai: a,
      akhir: b,
      teks: teksAsli,
      teks_asli: teksAsli,
      teks_terjemahan: teksAsli,
      padat,
      kepadatan_kata: Number(kepadatan.toFixed(2)),
      kata,
      peran_alur: peranSlot,
      metode_peran: metodePeran,
      // Struktur asli tahap 4 dipertahankan di samping pilar kanonis:
      // nama segmen + subtype + nama struktur tidak ditimpa classifier.
      segmen_subtype: bpSeg
        ? bpSeg.segment_subtype ||
          deriveSegmentSubtype({
            segmentName: bpSeg.original_segment_name || bpSeg.segment_name,
            visualDirection: bpSeg.visual_direction,
            spokenDialogue: bpSeg.spoken_dialogue,
          })
        : deriveSegmentSubtype({ segmentName: peranSlot }),
      struktur_asli: {
        nama_segmen: bpSeg
          ? bpSeg.original_segment_name || bpSeg.segment_name
          : null,
        subtype: bpSeg
          ? bpSeg.segment_subtype ||
            deriveSegmentSubtype({
              segmentName: bpSeg.original_segment_name || bpSeg.segment_name,
              visualDirection: bpSeg.visual_direction,
              spokenDialogue: bpSeg.spoken_dialogue,
            })
          : deriveSegmentSubtype({ segmentName: peranSlot }),
        nama_struktur: blueprint?.structure_name || null,
      },
      ...(bpSeg
        ? {
            segmen_nama: bpSeg.segment_name,
            segmen_indeks: segIdx!,
            arahan_visual: bpSeg.visual_direction || "",
            overlay_segmen: bpSeg.overlay_text || null,
            ...(bpSeg.pillar ? { affiliate_pillar: bpSeg.pillar } : {}),
            ...(bpSeg.required_shot_type ? { required_shot_type: bpSeg.required_shot_type } : {}),
            ...(bpSeg.required_unboxing_stage
              ? { required_unboxing_stage: bpSeg.required_unboxing_stage }
              : {}),
            ...(typeof bpSeg.must_show_product === "boolean"
              ? { must_show_product: bpSeg.must_show_product }
              : {}),
            ...(typeof bpSeg.target_duration_sec === "number"
              ? { target_duration_sec: bpSeg.target_duration_sec }
              : {}),
            ...(bpSeg.audio_note ? { audio_note: bpSeg.audio_note } : {}),
          }
        : {}),
      fase_pacing: fasePacing,
      label_bukti: labelBukti,
      kata_visual: kataVisual,
      visual_cue: visualCue,
      intent_visual: extractBlueprintIntent(teksAsli, visualCue, fasePacing, labelBukti),
      stt_confidence_high: hasWordConfidence,
      ...(rawSlots[i].emotion_tone
        ? { emotion_tone: rawSlots[i].emotion_tone }
        : bpSeg?.target_emotion
          ? { emotion_tone: bpSeg.target_emotion }
          : {}),
      ...(rawSlots[i].energy_score != null
        ? { energy_score: rawSlots[i].energy_score }
        : bpSeg?.target_energy
          ? {
              energy_score:
                bpSeg.target_energy === "high" ? 8.5 : bpSeg.target_energy === "low" ? 3.5 : 6,
            }
          : {}),
      ...(rawSlots[i].vocal_stress_word ? { vocal_stress_word: rawSlots[i].vocal_stress_word } : {}),
      ...(rawSlots[i].dramatic_pause_after != null
        ? { dramatic_pause_after: rawSlots[i].dramatic_pause_after }
        : {}),
      ...(rawSlots[i].pace_feel ? { pace_feel: rawSlots[i].pace_feel } : {}),
      ...(rawSlots[i].visual_metaphor ? { visual_metaphor: rawSlots[i].visual_metaphor } : {}),
    });
  }

  // Layer 2 Acoustic Prosody Profiling (RMS energy, pitch brightness, vocal stress timestamps, dramatic pause)
  let narrativeGenre = deteksiGenreNarasi({
    teksFull: slots.map((s) => s.teks_asli).join(" ") || skripTeks,
    blueprint,
    infoProyek,
  });

  if (cfg.prosody_sync !== false && slots.length > 0) {
    try {
      const prosodySummaries = await ekstrakProfilProsodiVo(
        audioBersih,
        slots.map((s) => ({
          mulai: Number(s.mulai),
          akhir: Number(s.akhir),
          wordCount: Array.isArray(s.kata) ? s.kata.length : String(s.teks_asli || "").split(/\s+/).filter(Boolean).length,
        })),
        silences
      );
      slots.forEach((s, idx) => {
        const p = prosodySummaries[idx];
        s.narrative_genre = narrativeGenre;
        if (!p) return;
        s.rms_energy = p.rms_energy;
        s.vocal_stress_time = p.vocal_stress_time;
        if (!s.pace_feel) s.pace_feel = p.pace_feel;
        if (s.dramatic_pause_after == null) s.dramatic_pause_after = p.has_dramatic_pause_after;
        if (s.energy_score != null) {
          s.energy_score = Math.round(0.55 * Number(s.energy_score) + 0.45 * p.energy_score);
        } else {
          s.energy_score = p.energy_score;
        }
      });
    } catch {
      slots.forEach((s) => {
        s.narrative_genre = narrativeGenre;
      });
    }
  } else {
    slots.forEach((s) => {
      s.narrative_genre = narrativeGenre;
    });
  }

  // Classify story roles via Viterbi DP for non-blueprint slots lacking explicit preset roles
  if (slots.length >= 2) {
    const needsRole = slots.some((s) => !s.segmen_nama && s.metode_peran !== "gemini_vo");
    if (needsRole) {
      const peranViterbi = klasifikasiPeranAturan(
        slots.map((s) => ({
          mulai: Number(s.mulai),
          akhir: Number(s.akhir),
          teks_asli: String(s.teks_asli || ""),
          label_bukti: Array.isArray(s.label_bukti) ? s.label_bukti : [],
        })),
        durAudio,
        kataKunci,
        infoProyek?.nama_produk || ""
      );
      slots.forEach((s, idx) => {
        if (s.segmen_nama || s.metode_peran === "gemini_vo") return;
        const p = peranViterbi[idx] || s.peran_alur;
        s.peran_alur = p;
        s.metode_peran = s.metode_peran ? `${s.metode_peran}+viterbi` : "viterbi";
        if (idx === 0 || p === "Hook") {
          s.fase_pacing = "opening";
        } else if (idx === slots.length - 1 || p === "CTA") {
          s.fase_pacing = "closing";
        } else {
          s.fase_pacing = "body";
        }
        s.intent_visual = extractBlueprintIntent(
          String(s.teks_asli || ""),
          String(s.visual_cue || ""),
          s.fase_pacing,
          s.label_bukti || []
        );
      });
    }
  }

  // Assign 4-Pillar Affiliate Story role & sentence completeness metadata.
  // Blueprint pillar (tahap 4) adalah sumber kebenaran: classifier berbasis
  // narasi hanya mengisi slot yang belum punya pilar dari blueprint.
  slots.forEach((s, idx) => {
    if (s.affiliate_pillar) {
      s.affiliate_pillar_source = s.affiliate_pillar_source || "blueprint";
      const trimmedTeks = String(s.teks_asli || "").trim();
      s.sentence_complete = /[.!?]["']?$/.test(trimmedTeks) || Boolean(s.dramatic_pause_after);
      return;
    }
    const pillarRes = classifyAffiliateStoryPillar({
      text: String(s.teks_asli || ""),
      roleOrSegment: String(s.segmen_nama || s.peran_alur || ""),
      fasePacing: String(s.fase_pacing || "body"),
      isFirstSlot: idx === 0,
      isLastSlot: idx === slots.length - 1,
      productName: infoProyek?.nama_produk || "",
      indexRatio: slots.length > 1 ? idx / (slots.length - 1) : 0,
    });
    s.affiliate_pillar = pillarRes.pillar;
    s.affiliate_pillar_source = "classifier";
    const trimmedTeks = String(s.teks_asli || "").trim();
    s.sentence_complete = /[.!?]["']?$/.test(trimmedTeks) || Boolean(s.dramatic_pause_after);
  });

  // Layer 2 Narrative Story Beat Sheet (AI with offline deterministic fallback)
  let storyBeatSheet: StoryBeatBrief[] = [];
  if (cfg.storytelling_mode !== false && isGeminiConfigured() && slots.length >= 2) {
    const beatRes = await generateStoryBeatSheetWithGemini({
      slots: slots.map((s, idx) => ({
        slot_idx: idx,
        mulai: Number(s.mulai || 0),
        akhir: Number(s.akhir || 0),
        teks: String(s.teks_asli || ""),
        peran_alur: String(s.segmen_nama || s.peran_alur || ""),
        arahan_visual: String(s.arahan_visual || s.visual_cue || ""),
        emotion_tone: s.emotion_tone,
        energy_score: s.energy_score,
      })),
      productName: infoProyek?.nama_produk,
      productCategory: infoProyek?.kategori_produk || infoProyek?.preset,
      angle: infoProyek?.angle,
      folderCache,
    });
    storyBeatSheet = beatRes.beats || [];
    if (
      beatRes.genre &&
      narrativeGenre === "affiliate_persuasion" &&
      !infoProyek?.nama_produk &&
      !infoProyek?.cta_text &&
      !infoProyek?.gagaswara_blueprint
    ) {
      narrativeGenre = beatRes.genre;
      slots.forEach((s) => {
        s.narrative_genre = beatRes.genre;
      });
    }
  }

  const beatBySlot = new Map<number, StoryBeatBrief>(
    storyBeatSheet
      .filter((b) => typeof b.slot_idx === "number")
      .map((b) => [Number(b.slot_idx), b])
  );
  slots.forEach((s, idx) => {
    const aiBeat = beatBySlot.get(idx);
    const localBeat = inferEmosiDanMetaphoraLokal(
      String(s.teks_asli || ""),
      String(s.segmen_nama || s.peran_alur || ""),
      s.fase_pacing || "body",
      {
        energy_score: s.energy_score,
        dramatic_pause_after: Boolean(s.dramatic_pause_after),
      }
    );

    if (!s.emotion_tone) s.emotion_tone = aiBeat?.target_mood || localBeat.emotion_tone;
    if (s.energy_score == null) s.energy_score = aiBeat?.target_energy ?? localBeat.energy_score;
    s.visual_metaphor = s.visual_metaphor || aiBeat?.visual_metaphor || localBeat.visual_metaphor;
    s.contrast_role = aiBeat?.contrast_role || localBeat.contrast_role;
    s.transition_in =
      idx === 0 ? "hard_cut" : aiBeat?.transition_hint || localBeat.transition_hint;
    if (aiBeat?.visual_contract) {
      s.visual_contract = aiBeat.visual_contract;
    }
    if ((aiBeat?.hold_bias ?? 0) > 0.25 && s.energy_score > 4) {
      s.dramatic_pause_after = true;
    }
    // Enrich visual keywords with visual metaphor tokens for non-blueprint matching
    if (s.visual_metaphor && !s.segmen_nama) {
      const metaphorTokens = ekstrakKataVisualNarasi("", s.visual_metaphor);
      s.kata_visual = Array.from(new Set([...(s.kata_visual || []), ...metaphorTokens])).slice(0, 18);
    }
  });

  // Visual Continuity Merging: group related sentences/SRT cues into cohesive story-beat visual shots
  // while keeping full word-level timings intact for karaoke subtitles.
  if (slots.length >= 2) {
    const mergedSlots = gabungkanSlotKontinuitasVisual(slots, cfg, silences);
    slots.splice(0, slots.length, ...mergedSlots);
    // Isi pilar yang masih kosong setelah merge; pilar blueprint tetap dipertahankan.
    slots.forEach((s, idx) => {
      if (s.affiliate_pillar) {
        s.affiliate_pillar_source = s.affiliate_pillar_source || "blueprint";
        s.sentence_complete = /[.!?]["']?$/.test(String(s.teks_asli || "").trim()) || Boolean(s.dramatic_pause_after);
        return;
      }
      const pillarRes = classifyAffiliateStoryPillar({
        text: String(s.teks_asli || ""),
        roleOrSegment: String(s.segmen_nama || s.peran_alur || ""),
        fasePacing: String(s.fase_pacing || "body"),
        isFirstSlot: idx === 0,
        isLastSlot: idx === slots.length - 1,
        productName: infoProyek?.nama_produk || "",
        indexRatio: slots.length > 1 ? idx / (slots.length - 1) : 0,
      });
      s.affiliate_pillar = pillarRes.pillar;
      s.affiliate_pillar_source = "classifier";
      s.sentence_complete = /[.!?]["']?$/.test(String(s.teks_asli || "").trim()) || Boolean(s.dramatic_pause_after);
    });
  }

  // Pecah slot per jeda napas & informasi baru (Gelombang 5 irisan B):
  // pasca-merge agar merge kontinuitas tidak menyatukan lagi sub-klausa
  // yang baru dipisah, sebelum kontrak/seleksi visual di pipeline.
  // Guard di gabungkanSlotKontinuitasVisual mencegah merge menyeberangi
  // jeda; splitter menangani jeda interior, klausa multi-informasi, dan
  // shot monoton > 4 dtk di dalam satu slot hasil merge. Slot tunggal
  // (blueprint/skrip 1 segmen) ikut dipecah per kalimat/klausa.
  if (slots.length >= 1) {
    const pecahan = terapkanPecahSlotNapas(slots, cfg, silences, kataKunci, daftarBuktiProyek);
    if (pecahan !== slots) slots.splice(0, slots.length, ...pecahan);
  }

  // Opening Hook Micro-Cuts (Action-First candidate prep):
  // Never force 3x1s repetitive cuts. Prepare at most 2 contrasting cuts ONLY if dur0 >= 2.2s (>= 4 words),
  // leaving final verification / auto-merge to pipeline Action-First Hook Gate once visual variety is inspected.
  if (cfg.hook_micro_cuts && slots.length >= 2) {
    const s0 = slots[0];
    const start0 = Number(s0.mulai);
    const akhir0 = Number(s0.akhir);
    const dur0 = akhir0 - start0;
    const words0 = String(s0.teks_asli || "").split(/\s+/).filter(Boolean);
    const kata0: WordTiming[] | undefined = Array.isArray(s0.kata) ? s0.kata : undefined;
    const isGagaswaraSlot0 = s0.metode_peran === "gagaswara_blueprint";
    const subVisualCues0 = splitArahanVisualSubItems(String(s0.arahan_visual || s0.visual_cue || ""));

    const buatSubSlot = (
      a: number,
      b: number,
      words: string[],
      subIdx: number,
      subKata?: WordTiming[]
    ) => {
      const teksSub = words.join(" ") || String(s0.teks_asli || "");
      const subCue =
        subVisualCues0.length >= 2
          ? subVisualCues0[Math.min(subIdx, subVisualCues0.length - 1)]
          : String(s0.arahan_visual || s0.visual_cue || "");
      const subVis = ekstrakKataVisualNarasi(teksSub, subCue);
      const subBukti = ekstrakLabelBukti(teksSub, kataKunci, daftarBuktiProyek);
      const subFase: FasePacing = s0.fase_pacing || "opening";
      return {
        ...s0,
        mulai: a,
        akhir: b,
        teks: teksSub,
        teks_asli: teksSub,
        teks_terjemahan: teksSub,
        kepadatan_kata: Number((Math.max(1, words.length) / Math.max(0.2, b - a)).toFixed(2)),
        kata:
          subKata && subKata.length === words.length
            ? subKata
            : bangunWordTimingsSilabel(teksSub, a, b, silences),
        peran_alur: isGagaswaraSlot0 ? s0.peran_alur : s0.peran_alur || "Pembuka",
        fase_pacing: subFase,
        visual_cue: subCue,
        label_bukti: subBukti,
        kata_visual: subVis.length ? subVis : s0.kata_visual || [],
        intent_visual: extractBlueprintIntent(teksSub, subCue, subFase, subBukti),
        is_hook_sub_slot: true,
      };
    };

    // Only split Opening Hook into 2 micro-cuts when there are genuinely >=2 visual sub-cues
    // OR the sentence itself has a clear rhetorical/clause pivot & is long enough (>= 3.0s, >= 7 words).
    const hasDistinctHookCues = subVisualCues0.length >= 2;
    const hasHookClausePivot = /[,;:—?!]|\b(tapi|tetapi|padahal|ternyata|karena)\b/i.test(String(s0.teks_asli || ""));
    if ((hasDistinctHookCues && dur0 >= 2.4 && words0.length >= 4) || (hasHookClausePivot && dur0 >= 3.0 && words0.length >= 7)) {
      const minCutDur = 1.05;
      if (dur0 - minCutDur >= minCutDur) {
        const naturalHookCut = findBestNaturalCutPoint({
          words: words0,
          kataTimings: kata0,
          silences,
          segStart: start0,
          segEnd: akhir0,
          targetTime: start0 + dur0 * 0.48,
          minTime: start0 + minCutDur,
          maxTime: akhir0 - minCutDur,
          fps: cfg.fps,
          beatsBgm: cfg.beat_sync_bgm && hasWordConfidence ? beatsBgm : [],
        });
        if (
          naturalHookCut &&
          naturalHookCut.tier <= 3 &&
          naturalHookCut.splitTime - start0 >= minCutDur &&
          akhir0 - naturalHookCut.splitTime >= minCutDur
        ) {
          const splitT = naturalHookCut.splitTime;
          const wCut = naturalHookCut.wordSplitIdx;
          slots.splice(
            0,
            1,
            buatSubSlot(start0, splitT, words0.slice(0, wCut), 0, kata0?.slice(0, wCut)),
            buatSubSlot(splitT, akhir0, words0.slice(wCut), 1, kata0?.slice(wCut))
          );
        }
      }
    }
  }

  // Forced retention_micro_cuts disabled: keep complete sentences intact and hold visual spans cleanly.

  selaraskanBatasVisualAkhir(slots, silences, durAudio, Number(cfg.fps || 30));

  // Refine vocal_stress_time & J/L-cut micro-offsets after final slot splits
  slots.forEach((s, idx) => {
    const a = Number(s.mulai || 0);
    const b = Number(s.akhir || durAudio);
    const durS = Math.max(0.2, b - a);
    s.stt_confidence_high = hasWordConfidence;
    if (s.vocal_stress_word && Array.isArray(s.kata) && s.kata.length > 0) {
      const targetWord = bersihkanKata(String(s.vocal_stress_word));
      const matched = s.kata.find((kw: WordTiming) => bersihkanKata(kw.kata) === targetWord);
      if (matched) {
        s.vocal_stress_time = Number(((matched.mulai + matched.akhir) * 0.5).toFixed(3));
      }
    }
    if (s.vocal_stress_time != null) {
      const st = Number(s.vocal_stress_time);
      if (!Number.isFinite(st) || st < a || st > b) {
        s.vocal_stress_time = Number((a + durS * 0.42).toFixed(3));
      }
    }
    if (idx === 0) {
      s.transition_in = "hard_cut";
      s.j_cut_lead_sec = 0;
      s.visual_lead_sec = 0;
    } else if (!hasWordConfidence) {
      // Disable J/L-cut decoupling when word timings are heuristic so cuts lock cleanly onto pauses
      s.j_cut_lead_sec = 0;
      s.l_cut_tail_sec = 0;
      s.visual_lead_sec = 0;
    } else if (cfg.j_l_cut_aktif !== false) {
      const tHint: TransitionHint = s.transition_in || "hard_cut";
      const prevSlot = slots[idx - 1];
      const shiftsIntent =
        Boolean(s.intent_visual?.aksi_bukti?.length) &&
        prevSlot?.peran_alur !== s.peran_alur;
      if (tHint === "j_cut") {
        s.j_cut_lead_sec = Number(Math.min(0.24, Math.max(0.1, durS * 0.14)).toFixed(3));
        s.visual_lead_sec = Number(Math.min(0.18, Math.max(0.1, durS * 0.1)).toFixed(3));
      } else if (tHint === "l_cut") {
        s.l_cut_tail_sec = Number(Math.min(0.26, Math.max(0.12, durS * 0.15)).toFixed(3));
      } else if (s.contrast_role === "reversal" || s.contrast_role === "climax_payoff" || shiftsIntent) {
        s.visual_lead_sec = 0.12;
      }
    }
  });

  // Gelombang 13: kata kunci per slot + pecah sub-slot multi-keras
  // SEBELUM penandaan peran reveal (sub-slot merek = reveal utama).
  {
    const denganKataKunci = terapkanKataKunciSlot(slots, {
      kategori: infoProyek?.kategori_produk || infoProyek?.preset || null,
      merek: infoProyek?.nama_produk || null,
      cfg,
      kataKunciJson: kataKunci,
      daftarBuktiProyek,
    });
    if (denganKataKunci !== slots) {
      slots.splice(0, slots.length, ...denganKataKunci);
    }
  }

  // Gelombang 10: peran reveal dari segmen_indeks + nama/subtype +
  // sub_indeks per segmen (bukan indeks global; hook boleh multi-slot).
  {
    const hitungSub = new Map<string, number>();
    const subPerSlot = slots.map((s: any, i: number) => {
      if (typeof s.sub_indeks === "number") return s.sub_indeks;
      const kunci = String(s.segmen_indeks ?? s.segmen_nama ?? s.peran_alur ?? i);
      const sub = hitungSub.get(kunci) || 0;
      hitungSub.set(kunci, sub + 1);
      return sub;
    });
    const peran = tandaiPeranPengenalanSlot(
      slots.map((s: any, i: number) => ({
        segmen_indeks: typeof s.segmen_indeks === "number" ? s.segmen_indeks : null,
        segmen_nama: s.segmen_nama || s.struktur_asli?.nama_segmen || s.peran_alur || null,
        segmen_subtype: s.segmen_subtype || s.struktur_asli?.subtype || null,
        pillar: s.affiliate_pillar || null,
        sub_indeks: subPerSlot[i],
        indeks: i,
        teks: String(s.teks_asli || ""),
        visualDirection: String(s.arahan_visual || s.visual_cue || ""),
        // Gelombang 12: paritas dengan pipeline agar peran reveal
        // utama (VO solusi/nama merek) tidak hilang di narration.
        anchorType: s.anchor_type || null,
        maksud: s.maksud_klausa || null,
      })),
      { aktif: revealAwalAktif() }
    );
    slots.forEach((s: any, i: number) => {
      s.pengenalan_peran = peran[i].peran;
      if (typeof s.sub_indeks !== "number") s.sub_indeks = subPerSlot[i];
    });
  }

  try {
    onTranskripInfo?.(transkripMeta);
  } catch {
    // ignore callback errors
  }

  return slots;
}

/**
 * Menyelaraskan batas pergantian visual (cut boundary) ke jeda napas alami / antar-kata
 * agar tidak memotong pengucapan kata di tengah suku kata sekaligus sejajar dengan grid frame.
 */
export function selaraskanBatasVisualAkhir(
  slots: Array<Record<string, any>>,
  silences: Array<{ start: number; end: number }>,
  durAudio: number,
  fps = 30
): Array<Record<string, any>> {
  if (!Array.isArray(slots) || slots.length < 2) return slots;
  const safeFps = Math.max(1, Number(fps || 30));
  const minSlotDur = 0.72;
  const normalMaxShift = 0.58;
  const emergencyPhraseMaxShift = 0.72;

  for (let i = 0; i < slots.length - 1; i++) {
    const sA = slots[i];
    const sB = slots[i + 1];
    if (sA.terkunci || sB.terkunci) continue;

    const aStart = Number(sA.mulai || 0);
    const bEnd = Number(sB.akhir || durAudio);
    const curT = Number(sA.akhir || 0);
    if (curT - aStart < minSlotDur + 0.05 || bEnd - curT < minSlotDur + 0.05) continue;

    const kataA: WordTiming[] = Array.isArray(sA.kata) ? sA.kata : [];
    const kataB: WordTiming[] = Array.isArray(sB.kata) ? sB.kata : [];
    const lastA = kataA.length ? kataA[kataA.length - 1] : null;
    const firstB = kataB.length ? kataB[0] : null;

    // Cek apakah batas curT saat ini membelah di tengah kata atau menggantung di akhir frasa
    const cutsMidWord = Boolean(
      (lastA && curT > lastA.mulai + 0.03 && curT < lastA.akhir - 0.03) ||
        (firstB && curT > firstB.mulai + 0.03 && curT < firstB.akhir - 0.03)
    );
    const danglingEnd = Boolean(lastA && isDanglingTailWord(lastA.kata));
    const maxShift = cutsMidWord || danglingEnd ? emergencyPhraseMaxShift : normalMaxShift;

    const candidates: Array<{ t: number; score: number }> = [];

    // Kandidat 1: titik tengah jeda alami antar kata terakhir slot A dan kata pertama slot B
    if (lastA && firstB) {
      const gap = firstB.mulai - lastA.akhir;
      const mid = gap >= 0.07 ? Math.max(lastA.akhir + 0.02, firstB.mulai - 0.035) : (lastA.akhir + firstB.mulai) * 0.5;
      if (Math.abs(mid - curT) <= maxShift) {
        candidates.push({
          t: mid,
          score: (gap >= 0.06 ? 16 : 8) - Math.abs(mid - curT) * 10,
        });
      }
    }

    // Kandidat 2: jeda hening / micro-breath dari waveform VO di sekitar curT
    for (const sil of silences) {
      const silMid =
        sil.end - sil.start >= 0.12
          ? Math.max(sil.start + 0.03, sil.end - 0.04)
          : (sil.start + sil.end) * 0.5;
      const dist = Math.abs(silMid - curT);
      if (dist <= maxShift) {
        const len = Math.max(0, sil.end - sil.start);
        candidates.push({
          t: silMid,
          score: 18 + Math.min(8, len * 16) - dist * 12,
        });
      }
    }

    if (!candidates.length && !cutsMidWord) continue;

    // Jika memotong tengah kata tanpa jeda eksplisit, geser ke tepi kata terdekat
    if (!candidates.length && cutsMidWord) {
      if (lastA && curT > lastA.mulai + 0.03 && curT < lastA.akhir - 0.03) {
        const edge = lastA.akhir + 0.02;
        if (Math.abs(edge - curT) <= maxShift) {
          candidates.push({ t: edge, score: 9 });
        }
      }
      if (firstB && curT > firstB.mulai + 0.03 && curT < firstB.akhir - 0.03) {
        const edge = firstB.mulai - 0.025;
        if (Math.abs(edge - curT) <= maxShift) {
          candidates.push({ t: edge, score: 9 });
        }
      }
    }

    if (!candidates.length) continue;
    candidates.sort((x, y) => y.score - x.score);
    const chosen = candidates[0].t;
    const snapped = Number((Math.round(chosen * safeFps) / safeFps).toFixed(4));

    if (
      Math.abs(snapped - curT) >= 0.008 &&
      Math.abs(snapped - curT) <= maxShift &&
      snapped - aStart >= minSlotDur &&
      bEnd - snapped >= minSlotDur
    ) {
      sA.akhir = snapped;
      sB.mulai = snapped;
      const durA = Math.max(0.1, snapped - aStart);
      const durB = Math.max(0.1, bEnd - snapped);
      sA.durasi = Number(durA.toFixed(4));
      sB.durasi = Number(durB.toFixed(4));
      if (kataA.length) {
        sA.kepadatan_kata = Number((kataA.length / durA).toFixed(2));
      }
      if (kataB.length) {
        sB.kepadatan_kata = Number((kataB.length / durB).toFixed(2));
      }
    }
  }

  return slots;
}

