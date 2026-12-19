import assert from "node:assert/strict";
import test from "node:test";
import {
  findImpactedSlotIndices,
  parseFfmpegFreezeBlackOutput,
  repairImpactedSlotsForPostQc,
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

test("repairImpactedSlotsForPostQc swaps defective slot with candidate alternative and clears visual hold", () => {
  const rencana = {
    produk: { nama_produk: "Serum Glow" },
    durasi_audio: 6,
    durasi_video_total: 6,
    video_sumber: [
      { id: 1, file: "demo.mp4", path: "/tmp/demo.mp4", durasi: 10, role: "demo" },
      { id: 2, file: "detail.mp4", path: "/tmp/detail.mp4", durasi: 8, role: "detail" },
    ],
    slot: [
      {
        indeks: 0,
        mulai: 0,
        akhir: 3,
        durasi: 3,
        teks_asli: "Slot pertama bermasalah",
        video_id: 1,
        video_file: "demo.mp4",
        video_path: "/tmp/demo.mp4",
        sumber_mulai: 0,
        sumber_durasi: 3,
        terkunci: false,
        kata: [],
        kandidat_alternatif: [
          {
            video_id: 2,
            video_file: "detail.mp4",
            video_path: "/tmp/detail.mp4",
            sumber_mulai: 1.2,
            sumber_durasi: 3,
            skor: { kecocokan: 0.9 },
            alasan: "Detail tajam",
            kategori_media: "detail",
          },
        ],
      },
      {
        indeks: 1,
        mulai: 3,
        akhir: 6,
        durasi: 3,
        teks_asli: "Lanjutan visual",
        video_id: 1,
        video_file: "demo.mp4",
        video_path: "/tmp/demo.mp4",
        sumber_mulai: 3,
        sumber_durasi: 3,
        hold_with_prev: true,
        visual_hold_group_id: "hold_0",
        terkunci: false,
        kata: [],
      },
    ],
  } as unknown as Rencana;

  const repaired = repairImpactedSlotsForPostQc(rencana, [0]);
  assert.deepEqual(repaired, [0]);
  assert.equal(rencana.slot[0].video_id, 2);
  assert.equal(rencana.slot[0].video_file, "detail.mp4");
  assert.equal(rencana.slot[0].sumber_mulai, 1.2);
  // Following slot's hold_with_prev must be detached since slot 0 video changed
  assert.equal(rencana.slot[1].hold_with_prev, false);
  assert.equal(rencana.slot[1].visual_hold_group_id, null);
});
