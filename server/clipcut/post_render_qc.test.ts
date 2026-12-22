import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  resolveMediaBinary,
  verifikasiTigaTitikBatch,
  verifikasiTigaTitikKlip,
} from "./ffmpeg.ts";
import {
  findImpactedSlotIndices,
  parseFfmpegFreezeBlackOutput,
} from "./post_render_qc.ts";
import type { Rencana } from "./types.ts";

test("parseFfmpegFreezeBlackOutput parses freeze_start/end/duration and blackdetect windows", () => {
  const sampleStderr = [
    "[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 1.25",
    "[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 2.45",
    "[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 1.2",
    "[blackdetect @ 0x2] black_start:4.1 black_end:4.65 black_duration:0.55",
    "[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 8.5",
  ].join("\n");

  const parsed = parseFfmpegFreezeBlackOutput(sampleStderr, 9.6);
  assert.equal(parsed.freezeSegments.length, 2);
  assert.equal(parsed.freezeSegments[0].start, 1.25);
  assert.equal(parsed.freezeSegments[0].end, 2.45);
  assert.equal(parsed.freezeSegments[0].duration, 1.2);
  // Unclosed trailing freeze closes at fallbackDurationSec
  assert.equal(parsed.freezeSegments[1].start, 8.5);
  assert.equal(parsed.freezeSegments[1].end, 9.6);

  assert.equal(parsed.blackSegments.length, 1);
  assert.equal(parsed.blackSegments[0].start, 4.1);
  assert.equal(parsed.blackSegments[0].duration, 0.55);
});

test("findImpactedSlotIndices identifies non-locked slots overlapped by severe freeze/black defects", () => {
  const slots: any[] = [
    { indeks: 0, mulai: 0, akhir: 1.5, durasi: 1.5, terkunci: false },
    { indeks: 1, mulai: 1.5, akhir: 3.5, durasi: 2.0, terkunci: false },
    { indeks: 2, mulai: 3.5, akhir: 5.5, durasi: 2.0, terkunci: true }, // locked -> must skip
  ];

  const impacted = findImpactedSlotIndices(
    slots,
    [{ start: 1.7, end: 2.9, duration: 1.2 }],
    [{ start: 4.0, end: 4.6, duration: 0.6 }]
  );

  assert.deepEqual(impacted, [1]);
});


test("Gelombang 17 batch tiga titik satu pass sama hasilnya dengan per slot", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kataklip-qc-batch-"));
  const file = path.join(dir, "uji.mp4");
  try {
    // 2 dtk testsrc2 (bagus), 2 dtk hitam (buruk), 2 dtk testsrc2.
    execFileSync(resolveMediaBinary("ffmpeg"), [
      "-y", "-v", "error",
      "-f", "lavfi", "-i", "testsrc2=size=320x568:rate=30:duration=2",
      "-f", "lavfi", "-i", "color=c=black:size=320x568:rate=30:duration=2",
      "-f", "lavfi", "-i", "testsrc2=size=320x568:rate=30:duration=2",
      "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]",
      "-map", "[v]", "-c:v", "libx264", "-preset", "ultrafast",
      "-pix_fmt", "yuv420p", file,
    ]);
    const windows = [
      { startSec: 0, endSec: 2 },
      { startSec: 2, endSec: 4 },
      { startSec: 4, endSec: 6 },
    ];
    const batch = await verifikasiTigaTitikBatch(file, windows, 30);
    const tunggal = [];
    for (const w of windows) {
      tunggal.push(await verifikasiTigaTitikKlip(file, w.startSec, w.endSec));
    }
    assert.deepEqual(
      batch.map((b) => [b.startBad, b.midBad, b.endBad, b.passed]),
      tunggal.map((b) => [b.startBad, b.midBad, b.endBad, b.passed])
    );
    // Jendela hitam terdeteksi buruk di ketiga titiknya.
    assert.deepEqual(
      [batch[1].startBad, batch[1].midBad, batch[1].endBad],
      [true, true, true]
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
