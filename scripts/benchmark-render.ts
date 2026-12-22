/**
 * Benchmark render KataKlip yang dapat dijalankan ulang.
 *
 * Membuat fixture sintetis kecil (testsrc2 + sine VO) di folder temporer,
 * menjalankan pipeline penuh beberapa kali, lalu mencetak waktu per fase
 * dari `_laporan/benchmark.json` (median antar-run). Tidak ada fixture
 * video besar yang disimpan di repo.
 *
 * Pakai:
 *   npm run benchmark:render -- --runs 3
 *   npm run benchmark:render -- --runs 3 --keep   (jangan hapus fixture)
 *   npm run benchmark:render -- --dir /path/proyek-nyata --runs 2
 *   npm run benchmark:render -- --runs 1 --preset standar_1080p
 *
 * Catatan: run pertama biasanya lebih lambat (cache dingin); bandingkan
 * median run berikutnya untuk melihat efek perubahan performa. Run identik
 * kedua seharusnya menunjukkan cache_final=hit (encode=0x) selama rencana
 * hasil pipeline tidak berubah antar-run.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { jalankanPerintah } from "../server/clipcut/ffmpeg.ts";
import { jalankanPipeline } from "../server/clipcut/pipeline.ts";

function argValue(name: string): string | null {
  const idx = process.argv.indexOf(name);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : null;
}

const runs = Math.max(1, Math.min(10, Number(argValue("--runs") || 3) || 3));
const keep = process.argv.includes("--keep");
const providedDir = argValue("--dir");
const preset = argValue("--preset");

async function buatFixture(projDir: string): Promise<void> {
  fs.mkdirSync(projDir, { recursive: true });
  const clips: Array<[string, string]> = [
    ["clip_unboxing.mp4", "testsrc2=size=720x1280:rate=30:duration=12"],
    ["clip_detail.mp4", "smptebars=size=720x1280:rate=30:duration=12"],
    ["clip_pakai.mp4", "gradients=size=720x1280:rate=30:duration=12:c0=0x8b5cf6:c1=0x06b6d4"],
  ];
  for (const [name, src] of clips) {
    await jalankanPerintah("ffmpeg", [
      "-y", "-f", "lavfi", "-i", src,
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
      path.join(projDir, name),
    ]);
  }
  await jalankanPerintah("ffmpeg", [
    "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=18",
    "-ar", "16000", "-ac", "1",
    path.join(projDir, "vo_narasi.wav"),
  ]);
  fs.writeFileSync(
    path.join(projDir, "skrip.txt"),
    [
      "Berhenti scroll, produk ini yang kamu cari selama ini.",
      "Baru dibuka dari kotaknya, mereknya jelas terlihat.",
      "Lihat detail bahannya dari dekat, rapi dan kuat.",
      "Dipakai langsung hasilnya beda, buruan checkout sekarang.",
      "",
    ].join("\n"),
    "utf8"
  );
}

interface StageRow {
  stage: string;
  duration_ms: number;
  meta?: Record<string, unknown>;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

async function main(): Promise<void> {
  const root = providedDir ? null : fs.mkdtempSync(path.join(os.tmpdir(), "kataklip-bench-"));
  const projDir = providedDir ? path.resolve(providedDir) : path.join(root as string, "proj");
  try {
    if (!providedDir) {
      console.log(`Membuat fixture sintetis di ${projDir} ...`);
      await buatFixture(projDir);
    }
    const stageRuns = new Map<string, number[]>();
    const totals: number[] = [];
    let lastMeta: Record<string, unknown> | undefined;

    for (let run = 1; run <= runs; run++) {
      // Output di luar folder proyek: file hasil di dalam proyek akan ikut
      // ter-scan sebagai footage pada run berikutnya dan mengubah rencana.
      const outPath = path.join(
        os.tmpdir(),
        `kataklip-benchmark-out-${process.pid}-${run}.mp4`
      );
      const t0 = Date.now();
      const res = await jalankanPipeline({
        folderProyek: projDir,
        output: outPath,
        ...(preset ? { cliOverrides: { render_quality_preset: preset } } : {}),
      });
      const wallMs = Date.now() - t0;
      totals.push(wallMs);
      const benchPath = path.join(projDir, "_laporan", "benchmark.json");
      const report = JSON.parse(fs.readFileSync(benchPath, "utf8")) as {
        stages: StageRow[];
        cache_hits: number;
        cache_misses: number;
        encode_passes: number;
      };
      const ringkasan = (res.rencana?.ringkasan || {}) as Record<string, unknown>;
      console.log(
        `Run ${run}: total ${(wallMs / 1000).toFixed(2)}s, output=${res.output_path ? "ok" : "-"}, ` +
          `cache hit/miss=${report.cache_hits}/${report.cache_misses}, encode=${report.encode_passes}x, ` +
          `cache_final=${ringkasan.render_cache_final_hit ? "hit" : "miss"}, ` +
          `jalur=${String(ringkasan.render_jalur || "-")}` +
          (ringkasan.render_fallback_alasan
            ? ` (fallback: ${String(ringkasan.render_fallback_alasan)})`
            : "")
      );
      // Fase run ini apa adanya: run pertama (cache dingin) adalah
      // angka yang dirasakan pengguna, median saja menyembunyikannya.
      console.log(
        "  fase: " +
          report.stages.map((st) => `${st.stage}=${st.duration_ms}ms`).join(" ")
      );
      const metaRender = report.stages.find((st) => st.stage === "render_export_final")?.meta;
      if (metaRender) console.log("  meta render:", JSON.stringify(metaRender));
      for (const st of report.stages) {
        const arr = stageRuns.get(st.stage) || [];
        arr.push(st.duration_ms);
        stageRuns.set(st.stage, arr);
        if (st.stage === "render_export_final") lastMeta = st.meta;
      }
    }

    console.log(`\nMedian per fase (${runs} run):`);
    for (const [stage, values] of stageRuns) {
      console.log(`  ${stage.padEnd(28)} ${String(median(values)).padStart(7)} ms  [${values.join(", ")}]`);
    }
    console.log(`  ${"TOTAL dinding".padEnd(28)} ${String(median(totals)).padStart(7)} ms  [${totals.join(", ")}]`);
    if (lastMeta) {
      console.log("\nMeta render terakhir:", JSON.stringify(lastMeta));
    }
  } finally {
    if (root && !keep) fs.rmSync(root, { recursive: true, force: true });
    else if (root) console.log(`Fixture dipertahankan di ${root}`);
  }
}

main().catch((err) => {
  console.error("Benchmark gagal:", err);
  process.exitCode = 1;
});
