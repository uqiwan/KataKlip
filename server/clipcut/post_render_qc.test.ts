import assert from "node:assert/strict";
import test from "node:test";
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

