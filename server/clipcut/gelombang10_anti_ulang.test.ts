import assert from "node:assert/strict";
import test from "node:test";
import {
  kandidatBebasAntiUlangServer,
} from "./pipeline.ts";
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
