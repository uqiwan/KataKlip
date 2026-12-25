import assert from "node:assert/strict";
import test from "node:test";
import { rencanakanBaru, rentangBerkesinambungan } from "../../shared/clipcutPerencanaBaru.ts";
import {
  INVENTARIS_DEMO_BARU,
  INVENTARIS_DETAIL_BARU,
  KLAUSA_PROYEK01,
} from "../../shared/clipcutPerencanaBaru.dataset01.ts";
import { ekstrakMerekDariNamaProduk } from "./project.ts";
import { validasiSinkronDanAlur } from "./edl.ts";
import { rencanakanBaruServer } from "./perencana_baru_adapter.ts";
import { buatKonfigurasiDefault } from "./config.ts";
import type { VisualUnitAnalysis } from "./types.ts";

test("audit: ekstrakMerekDariNamaProduk mengekstrak merek setelah 'dari' pada judul panjang", () => {
  assert.equal(
    ekstrakMerekDariNamaProduk("Celana Panjang Formal Jumbo untuk Pria dari Riliza"),
    "Riliza"
  );
  assert.equal(
    ekstrakMerekDariNamaProduk("Kemeja Linen Oversize Pria Wanita by Erigo"),
    "Erigo"
  );
  assert.equal(
    ekstrakMerekDariNamaProduk(
      "Celana Kulot Wanita Premium Adem Nyaman Dipakai Seharian Promo Terbaru"
    ),
    null
  );
});

test("audit: hook split mematahkan di batas kata terdekat, bukan tengah kata", () => {
  const hasil = rencanakanBaru({
    klausa: [
      {
        id: "h1",
        teks: "Pernah nggak sih celana malah cepat kusut pas kerja?",
        mulai: 0,
        selesai: 6.0,
        segmen: "HOOK + IDENTITY",
        kataTiming: [
          { kata: "Pernah", mulai: 0.0, selesai: 0.5 },
          { kata: "nggak", mulai: 0.5, selesai: 1.0 },
          { kata: "sih", mulai: 1.0, selesai: 1.5 },
          { kata: "celana", mulai: 1.5, selesai: 2.2 },
          { kata: "malah", mulai: 2.2, selesai: 3.1 },
          { kata: "cepat", mulai: 3.1, selesai: 3.9 },
          { kata: "kusut", mulai: 3.9, selesai: 4.7 },
          { kata: "pas", mulai: 4.7, selesai: 5.2 },
          { kata: "kerja?", mulai: 5.2, selesai: 6.0 },
        ],
      },
      {
        id: "r1",
        teks: "Ini dia solusinya celana Riliza.",
        mulai: 6.0,
        selesai: 10.0,
        segmen: "PRODUCT REVEAL + CURIOSITY",
      },
    ],
    inventaris: [
      {
        id: "d1",
        footageId: "demo",
        sumber: "demo",
        mulai: 0,
        selesai: 4,
        puncak: 2,
        labelBukti: [],
        skorMenarik: 8,
        skorKualitas: 8,
      },
      {
        id: "d2",
        footageId: "demo",
        sumber: "demo",
        mulai: 4,
        selesai: 8,
        puncak: 6,
        labelBukti: [],
        skorMenarik: 7,
        skorKualitas: 8,
      },
      {
        id: "det1",
        footageId: "detail",
        sumber: "detail",
        mulai: 0,
        selesai: 5,
        puncak: 2,
        labelBukti: ["kemasan_utuh_bermerek"],
        merekTerbaca: "RILIZA",
        skorKualitas: 9,
      },
    ],
    kategori: "celana",
    merek: "Riliza",
    modePasangan: true,
  });
  const hook = hasil.slot.filter((s) => s.peran === "hook");
  assert.equal(hook.length, 2);
  // Batas ideal 3.0s jatuh di tengah kata "malah" [2.2..3.1]; wajib snap ke batas kata 3.1 (atau 2.2), bukan 3.0.
  assert.ok(
    Math.abs(hook[0].selesai - 3.1) < 0.01 || Math.abs(hook[0].selesai - 2.2) < 0.01,
    `hook[0].selesai=${hook[0].selesai} harus snap ke batas kata, bukan 3.0`
  );
  assert.ok(hook.every((s) => s.sumber === "demo"));
  const reveal = hasil.slot.find((s) => s.peran === "reveal_merek");
  assert.ok(reveal);
  assert.equal(reveal.sumber, "detail");
  assert.equal(reveal.adeganId, "det1");
});

test("audit: slot celah/pendukung tidak menguras footage demo hingga Hook jatuh ke detail", () => {
  const hasil = rencanakanBaru({
    klausa: [
      { id: "h", teks: "Celana kusut pas kerja?", mulai: 0, selesai: 5.2, segmen: "HOOK + IDENTITY" },
      { id: "r", teks: "Ini solusinya Riliza.", mulai: 5.5, selesai: 9.0, segmen: "PRODUCT REVEAL" },
      { id: "i1", teks: "Nyaman dipakai jongkok.", mulai: 9.2, selesai: 12.0, segmen: "FEATURE" },
      { id: "i2", teks: "Kaki jenjang slimfit.", mulai: 12.2, selesai: 15.0, segmen: "BENEFIT" },
    ],
    inventaris: [
      { id: "demo1", footageId: "d", sumber: "demo", mulai: 0, selesai: 4, puncak: 2, labelBukti: [], skorMenarik: 7, skorKualitas: 7 },
      { id: "demo2", footageId: "d", sumber: "demo", mulai: 4, selesai: 8, puncak: 6, labelBukti: [], skorMenarik: 6, skorKualitas: 7 },
      { id: "det1", footageId: "t", sumber: "detail", mulai: 0, selesai: 5, puncak: 2, labelBukti: ["kemasan_utuh_bermerek"], merekTerbaca: "RILIZA", skorKualitas: 9 },
      { id: "det2", footageId: "t", sumber: "detail", mulai: 5, selesai: 10, puncak: 7, labelBukti: [], skorKualitas: 8 },
      { id: "det3", footageId: "t", sumber: "detail", mulai: 10, selesai: 15, puncak: 12, labelBukti: [], skorKualitas: 8 },
    ],
    kategori: "celana",
    merek: "Riliza",
    modePasangan: true,
  });
  const hook = hasil.slot.filter((s) => s.peran === "hook");
  assert.ok(hook.length >= 1);
  assert.ok(hook.every((s) => s.sumber === "demo"), `Hook harus tetap dari demo, dapat: ${hook.map((s) => s.sumber)}`);
});

test("audit: rencanakanBaruServer menghitung ulang sentence_complete dan menjaga kata tidak kosong", () => {
  const cfg = buatKonfigurasiDefault({ mesin_perencana: "baru" });
  const units: VisualUnitAnalysis[] = [
    { unit: 0, video: 0, a: 0, b: 4, durasi: 4, gerak: 0.5, gerak_awal: 0.5, kontras_ketajaman: 0.7 } as any,
    { unit: 1, video: 1, a: 0, b: 6, durasi: 6, gerak: 0.4, gerak_awal: 0.4, kontras_ketajaman: 0.8, merek_terbaca: "RILIZA", is_packaging_hero: true } as any,
  ];
  const adapt = rencanakanBaruServer({
    slots: [
      {
        mulai: 0,
        akhir: 1.5,
        teks_asli: "Ini dia solusinya,",
        segmen_nama: "PRODUCT REVEAL + CURIOSITY",
        sentence_complete: false,
        kata: [
          { kata: "Ini", mulai: 0, akhir: 0.4 },
          { kata: "dia", mulai: 0.4, akhir: 0.8 },
          { kata: "solusinya,", mulai: 0.8, akhir: 1.5 },
        ],
      },
      {
        mulai: 1.5,
        akhir: 4.0,
        teks_asli: "celana formal Riliza.",
        segmen_nama: "PRODUCT REVEAL + CURIOSITY",
        sentence_complete: true,
        kata: [
          { kata: "celana", mulai: 1.5, akhir: 2.2 },
          { kata: "formal", mulai: 2.2, akhir: 3.0 },
          { kata: "Riliza.", mulai: 3.0, akhir: 4.0 },
        ],
      },
    ],
    analyzedUnits: units,
    durasiVideo: [4, 6],
    cfg,
    videoRoles: ["demo", "detail"],
    videoFiles: ["demo.mp4", "detail.mp4"],
    merek: "Riliza",
    productName: "Celana Panjang Formal Jumbo untuk Pria dari Riliza",
    productCategory: "Fashion Pria / Celana Formal",
    modePasangan: true,
    durAudio: 4.0,
    skorUnitDasar: ({ unit }) => ({
      unit: unit.unit,
      video: unit.video,
      mulai: unit.a,
      panjang: unit.durasi,
      faktor: 1,
      skor_detail: { total: 0.7 },
    }),
    labelBuktiUnit: (unit) =>
      unit.video === 1
        ? [{ label: "kemasan_utuh_bermerek", keyakinan: 0.95, alasan: "test" }]
        : [],
  });
  assert.equal(adapt.slotsBaru.length, 1);
  assert.equal(adapt.slotsBaru[0].sentence_complete, true);
  assert.equal(adapt.slotsBaru[0].kata.length, 6);
  assert.equal(adapt.ringkasanMesinBaru.merek_terdeteksi, "Riliza");
});

test("audit: evaluasiValidasi menolak siap_tayang saat 0 kata kunci keras terbukti dan role demo/detail terbalik", () => {
  const rencana: any = {
    durasi_audio: 10,
    video_sumber: [
      { id: 0, file: "demo.mp4", path: "/demo.mp4", durasi: 10, role: "demo" },
      { id: 1, file: "detail.mp4", path: "/detail.mp4", durasi: 10, role: "detail" },
    ],
    slot: [
      {
        indeks: 0, mulai: 0, akhir: 3, durasi: 3, video_id: 1, video_file: "detail.mp4",
        sumber_mulai: 0, sumber_durasi: 3, kategori_media: "detail", affiliate_pillar: "hook",
        teks_asli: "Celana kusut?", perencana_baru: { peran: "hook" }, sentence_complete: true,
        skor: { total: 0.8, bukti: 0.8 },
      },
      {
        indeks: 1, mulai: 3, akhir: 7, durasi: 4, video_id: 0, video_file: "demo.mp4",
        sumber_mulai: 0, sumber_durasi: 4, kategori_media: "demo", pengenalan_peran: "pengenalan_utama",
        teks_asli: "Ini Riliza.", perencana_baru: { peran: "reveal_merek" }, sentence_complete: true,
        skor: { total: 0.8, bukti: 0.8 },
      },
      {
        indeks: 2, mulai: 7, akhir: 10, durasi: 3, video_id: 0, video_file: "demo.mp4",
        sumber_mulai: 5, sumber_durasi: 3, kategori_media: "demo",
        teks_asli: "Cek keranjang!", perencana_baru: { peran: "isi" }, sentence_complete: true,
        skor: { total: 0.8, bukti: 0.8 },
      },
    ],
    ringkasan: {
      wajib_dua_kategori: true,
      demo_layak: 1,
      detail_layak: 1,
      perencana_baru: {
        kata_kunci_keras_terbukti: 0,
        kata_kunci_keras_belum_ada: 10,
      },
    },
    pengaturan: { footage_mode: "multi_demo_detail" },
    overlay: { hook_aktif: true, hook_text: "Celana kusut?", cta_aktif: true },
  };
  const val = validasiSinkronDanAlur(rencana);
  assert.equal(val.qc_audit?.lulus_otomasi, false);
  assert.equal(val.qc_audit?.status, "perlu_perbaikan");
  assert.ok(val.qc_audit?.isu_terdeteksi.some((i) => i.kode === "KATA_KUNCI_BELUM_TERBUKTI"));
  assert.ok(val.qc_audit?.isu_terdeteksi.some((i) => i.kode === "DUAL_FOOTAGE_ROLE_MISMATCH"));
});

test("audit: rentangBerkesinambungan tidak meluber ke celah tak terindeks (>0.5 dtk)", () => {
  const memakai = INVENTARIS_DEMO_BARU.find((a) => a.id === "demo-baru-memakai")!;
  const dipakaiUtuh = INVENTARIS_DEMO_BARU.find((a) => a.id === "demo-baru-dipakai-utuh")!;
  const bentangElus2 = INVENTARIS_DETAIL_BARU.find((a) => a.id === "detail-baru-bentang-elus-2")!;

  const rMemakai = rentangBerkesinambungan(memakai, INVENTARIS_DEMO_BARU);
  assert.ok(rMemakai.mulai >= 57, `memakai tidak boleh meluber ke celah [50..57], dapat ${rMemakai.mulai}`);

  const rDipakai = rentangBerkesinambungan(dipakaiUtuh, INVENTARIS_DEMO_BARU);
  assert.ok(rDipakai.mulai >= 70, `dipakai-utuh tidak boleh meluber ke celah [67..70], dapat ${rDipakai.mulai}`);
  assert.ok(rDipakai.selesai <= 74, `dipakai-utuh selesai melewati 74, dapat ${rDipakai.selesai}`);

  const rElus = rentangBerkesinambungan(bentangElus2, INVENTARIS_DETAIL_BARU);
  assert.ok(rElus.selesai <= 154, `bentang-elus-2 tidak boleh meluber ke celah [154..156.6], dapat ${rElus.selesai}`);
});

test("audit: lintasVideo menghindari jendela sibling meski waktu skrip bergeser dan metrik akurat", () => {
  const dasar = {
    klausa: KLAUSA_PROYEK01,
    inventaris: [...INVENTARIS_DEMO_BARU, ...INVENTARIS_DETAIL_BARU],
    kategori: "celana",
    merek: "Riliza",
  };
  const vA = rencanakanBaru(dasar);
  const klausaGeser = KLAUSA_PROYEK01.map((k) => ({
    ...k,
    mulai: k.mulai + 1.2,
    selesai: k.selesai + 1.2,
  }));
  const vB = rencanakanBaru({
    ...dasar,
    klausa: klausaGeser,
    variasi: {
      benih: "batch_vid_2",
      indeks: 2,
      lintasVideo: true,
      sebelumnya: vA.slot.map((s) => ({
        peran: s.peran,
        mulaiTimeline: s.mulai,
        adeganId: s.adeganId,
        footageId: s.footageId,
        jendelaMulai: s.jendelaMulai,
        jendelaSelesai: s.jendelaSelesai,
      })),
    },
  });
  assert.equal(vB.variasi.slotDibandingkan, 9);
  assert.equal(vB.variasi.adeganBerbeda, 4);
  assert.equal(vB.variasi.jendelaBerbeda, 7);
  assert.equal(vB.variasi.persenAdeganBerbeda, 44.4);
  assert.equal(vB.variasi.persenJendelaBerbeda, 77.8);
  assert.deepEqual(vB.pelanggaran, []);
  assert.equal(
    vB.slot.find((s) => s.peran === "reveal_merek")?.adeganId,
    "detail-baru-kemasan-utuh"
  );
});

test("audit: rencanakanBaruServer menggabungkan kata_kunci dari semua slot induk tercakup", () => {
  const cfg = buatKonfigurasiDefault({ mesin_perencana: "baru" });
  const units: VisualUnitAnalysis[] = [
    { unit: 0, video: 0, a: 0, b: 4, durasi: 4, gerak: 0.5, gerak_awal: 0.5, kontras_ketajaman: 0.7 } as any,
    { unit: 1, video: 1, a: 0, b: 8, durasi: 8, gerak: 0.4, gerak_awal: 0.4, kontras_ketajaman: 0.8, merek_terbaca: "RILIZA", is_packaging_hero: true } as any,
  ];
  const adapt = rencanakanBaruServer({
    slots: [
      {
        mulai: 0,
        akhir: 2.0,
        teks_asli: "Ini dia solusi dari Riliza,",
        segmen_nama: "PRODUCT REVEAL + CURIOSITY",
        sentence_complete: false,
        kata_kunci: [{ id: "solusi_kemasan_bermerek", label: "Solusi kemasan bermerek" }],
        kata: [
          { kata: "Ini", mulai: 0, akhir: 0.5 },
          { kata: "solusi", mulai: 0.5, akhir: 1.0 },
          { kata: "dari", mulai: 1.0, akhir: 1.2 },
          { kata: "Riliza,", mulai: 1.2, akhir: 2.0 },
        ],
      },
      {
        mulai: 2.0,
        akhir: 5.0,
        teks_asli: "celana jumbo anti kusut.",
        segmen_nama: "PRODUCT REVEAL + CURIOSITY",
        sentence_complete: true,
        kata_kunci: [
          { id: "solusi_kemasan_bermerek", label: "Solusi kemasan bermerek" },
          { id: "ukuran_jumbo", label: "Ukuran jumbo" },
        ],
        kata: [
          { kata: "celana", mulai: 2.0, akhir: 3.0 },
          { kata: "jumbo", mulai: 3.0, akhir: 4.0 },
          { kata: "anti", mulai: 4.0, akhir: 4.5 },
          { kata: "kusut.", mulai: 4.5, akhir: 5.0 },
        ],
      },
    ],
    analyzedUnits: units,
    durasiVideo: [4, 8],
    cfg,
    videoRoles: ["demo", "detail"],
    videoFiles: ["demo.mp4", "detail.mp4"],
    merek: "Riliza",
    productName: "Celana Formal Jumbo Riliza",
    productCategory: "Fashion Pria / Celana Formal",
    modePasangan: true,
    durAudio: 5.0,
    skorUnitDasar: ({ unit }) => ({
      unit: unit.unit,
      video: unit.video,
      mulai: unit.a,
      panjang: unit.durasi,
      faktor: 1,
      skor_detail: { total: 0.7 },
    }),
    labelBuktiUnit: (unit) =>
      unit.video === 1
        ? [{ label: "kemasan_utuh_bermerek", keyakinan: 0.95, alasan: "test" }]
        : [],
  });
  assert.equal(adapt.slotsBaru.length, 1);
  const ids = (adapt.slotsBaru[0].kata_kunci ?? []).map((k: any) => k.id);
  assert.ok(ids.includes("solusi_kemasan_bermerek"), `harus memuat solusi_kemasan_bermerek, dapat: ${ids.join(",")}`);
  assert.ok(ids.includes("ukuran_jumbo"), `harus memuat ukuran_jumbo dari slot ke-2, dapat: ${ids.join(",")}`);
  assert.equal(ids.filter((id: string) => id === "solusi_kemasan_bermerek").length, 1, "tidak boleh duplikat");
});

