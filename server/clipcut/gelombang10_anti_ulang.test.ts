import assert from "node:assert/strict";
import test from "node:test";
import {
  kandidatBebasAntiUlangServer,
  tegakkanAntiUlangPilihanServer,
} from "./pipeline.ts";
import { repairImpactedSlotsForPostQc } from "./post_render_qc.ts";
import { perbaikiRencanaOtomatisQC } from "./edl.ts";
import { buatKonfigurasiDefault } from "./config.ts";

test("G10 server guard swap/rescue/re-pick: alternatif menimpa non-tetangga ditolak", () => {
  const pilihan: any[] = [
    { video: 1, mulai: 0, panjang: 2, unit: 1 },
    { video: 2, mulai: 0, panjang: 2, unit: 2 },
    { video: 1, mulai: 5, panjang: 2, unit: 3 },
  ];
  const slots: any[] = [
    { pengenalan_peran: "bukan_pengenalan" },
    { pengenalan_peran: "pengenalan_utama" },
    { pengenalan_peran: "bukan_pengenalan" },
  ];
  assert.equal(
    kandidatBebasAntiUlangServer(
      { video: 1, mulai: 0.5, panjang: 2, unit: 9 },
      2,
      pilihan,
      slots
    ),
    false
  );
  assert.equal(
    kandidatBebasAntiUlangServer(
      { video: 3, mulai: 0, panjang: 2, unit: 10 },
      2,
      pilihan,
      slots
    ),
    true
  );
  // Full sequence untuk bukan-utama ditolak selama utama belum terpenuhi.
  assert.equal(
    kandidatBebasAntiUlangServer(
      { video: 3, mulai: 5, panjang: 2, unit: 11, rangkaian_lengkap: true, sceneKey: "unboxing:3:11" },
      2,
      pilihan,
      slots
    ),
    false
  );
});

test("G10 server gerbang pilihan: bentrok diganti kandidat bebas, tanpa bebas flag stok", () => {
  const pilihan: any[] = [
    { video: 1, mulai: 0, panjang: 2, unit: 1, skor_detail: { total: 90 } },
    { video: 1, mulai: 1, panjang: 2, unit: 2, skor_detail: { total: 80 } },
  ];
  const kekurangan = tegakkanAntiUlangPilihanServer({
    pilihan,
    scoredMatrix: [
      [],
      [
        { video: 1, mulai: 0.5, panjang: 2, unit: 3, skor_detail: { total: 99 } },
        { video: 2, mulai: 0, panjang: 2, unit: 4, skor_detail: { total: 70 } },
      ],
    ],
    slots: [{}, {}],
    analyzedUnits: [],
  });
  assert.equal(kekurangan.ada, false);
  assert.equal(pilihan[1].video, 2);

  const pilihan2: any[] = [
    { video: 1, mulai: 0, panjang: 2, unit: 1 },
    { video: 1, mulai: 1, panjang: 2, unit: 2 },
  ];
  const kekurangan2 = tegakkanAntiUlangPilihanServer({
    pilihan: pilihan2,
    scoredMatrix: [[], []],
    slots: [{}, {}],
    analyzedUnits: [],
  });
  assert.equal(kekurangan2.ada, true);
  assert.equal(kekurangan2.pasangan[0].sebab, "stok_habis");
  assert.equal(pilihan2[1].pakai_ulang_slot, true);
});

test("G10 server post-QC: alternatif menimpa non-tetangga ditolak", () => {
  const rencana: any = {
    produk: { nama_produk: "Riliza" },
    durasi_audio: 6,
    video_sumber: [
      { id: 1, file: "a.mp4", path: "/tmp/a.mp4", durasi: 12, role: "demo" },
      { id: 2, file: "b.mp4", path: "/tmp/b.mp4", durasi: 12, role: "detail" },
      { id: 3, file: "c.mp4", path: "/tmp/c.mp4", durasi: 12, role: "demo" },
    ],
    slot: [
      { indeks: 0, mulai: 0, akhir: 2, durasi: 2, video_id: 1, video_file: "a.mp4", video_path: "/tmp/a.mp4", sumber_mulai: 0, sumber_durasi: 2, terkunci: false, kata: [] },
      { indeks: 1, mulai: 2, akhir: 4, durasi: 2, video_id: 2, video_file: "b.mp4", video_path: "/tmp/b.mp4", sumber_mulai: 0, sumber_durasi: 2, terkunci: false, kata: [] },
      {
        indeks: 2,
        mulai: 4,
        akhir: 6,
        durasi: 2,
        video_id: 2,
        video_file: "b.mp4",
        video_path: "/tmp/b.mp4",
        sumber_mulai: 5,
        sumber_durasi: 2,
        terkunci: false,
        kata: [],
        kandidat_alternatif: [
          { video_id: 1, video_file: "a.mp4", video_path: "/tmp/a.mp4", sumber_mulai: 0.5, sumber_durasi: 2, alasan: "bentrok slot 0", skor: { kecocokan: 0.99 } },
          { video_id: 3, video_file: "c.mp4", video_path: "/tmp/c.mp4", sumber_mulai: 0, sumber_durasi: 2, alasan: "bebas", skor: { kecocokan: 0.7 } },
        ],
      },
    ],
    ringkasan: {},
  };
  const repaired = repairImpactedSlotsForPostQc(rencana, [2]);
  assert.deepEqual(repaired, [2]);
  assert.equal(rencana.slot[2].video_id, 3);
});

test("G10 server repair EDL: overlap 0,2 diperbaiki/terflag, bukan ambang lama 0,38", () => {
  const rencana: any = {
    produk: { nama_produk: "Riliza" },
    durasi_audio: 4,
    video_sumber: [
      { id: 1, file: "a.mp4", path: "/tmp/a.mp4", durasi: 12, role: "demo" },
      { id: 2, file: "b.mp4", path: "/tmp/b.mp4", durasi: 12, role: "detail" },
    ],
    slot: [
      { indeks: 0, mulai: 0, akhir: 2, durasi: 2, teks_asli: "Satu", video_id: 1, video_file: "a.mp4", video_path: "/tmp/a.mp4", sumber_mulai: 0, sumber_durasi: 2, faktor_slowmo: 1, terkunci: false, kategori_media: "demo", kata: [] },
      {
        indeks: 1,
        mulai: 2,
        akhir: 4,
        durasi: 2,
        teks_asli: "Dua",
        video_id: 1,
        video_file: "a.mp4",
        video_path: "/tmp/a.mp4",
        sumber_mulai: 1.8,
        sumber_durasi: 2,
        faktor_slowmo: 1,
        terkunci: false,
        kategori_media: "demo",
        kata: [],
        kandidat_alternatif: [
          { video_id: 2, video_file: "b.mp4", video_path: "/tmp/b.mp4", sumber_mulai: 0, sumber_durasi: 2, alasan: "bebas", kategori_media: "detail", skor: { kecocokan: 0.8 } },
        ],
      },
    ],
    overlay: {},
    ringkasan: {},
  };
  perbaikiRencanaOtomatisQC(rencana, buatKonfigurasiDefault());
  const overlap =
    rencana.slot[0].video_id === rencana.slot[1].video_id
      ? Math.max(
          0,
          Math.min(
            rencana.slot[0].sumber_mulai + rencana.slot[0].sumber_durasi,
            rencana.slot[1].sumber_mulai + rencana.slot[1].sumber_durasi
          ) - Math.max(rencana.slot[0].sumber_mulai, rencana.slot[1].sumber_mulai)
        )
      : 0;
  assert.ok(overlap <= 0.12 || rencana.ringkasan.kekurangan_adegan_unik?.ada);
});
