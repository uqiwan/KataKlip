import assert from "node:assert/strict";
import test from "node:test";
import { buatKonfigurasiDefault, terapkanOverride } from "./config.ts";
import { perbaikiRencanaOtomatisQC } from "./edl.ts";
import {
  labelBuktiUnitServer,
  skorUnitDasar,
} from "./pipeline.ts";
import { rencanakanBaruServer } from "./perencana_baru_adapter.ts";
import {
  keputusanRenderOnly,
  susunRencana,
  VERSI_LOGIKA_PEMILIHAN,
} from "./project.ts";
import {
  normalisasiSkorMenarik,
  saringLabelBukti,
} from "../../shared/clipcutPerencanaBaruAdapter.ts";
import type { VisualUnitAnalysis } from "./types.ts";

/**
 * Gelombang 14 server: adapter mesin baru dari metadata realistis
 * proyek 01 (demo hitam dipakai/jongkok + detail navy kemasan
 * RILIZA/kucek/jahitan/pengait/warna, meja kosong terlarang).
 * Ini bukti fixture, bukan bukti generate nyata arufi.
 */

function unit(
  partial: Partial<VisualUnitAnalysis> & { unit: number; video: number }
): VisualUnitAnalysis {
  return {
    a: 0,
    b: 4,
    durasi: 4,
    gerak: 0.55,
    gerak_awal: 0.55,
    kontras_ketajaman: 0.85,
    kecemerlangan: 0.65,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "medium",
    has_product_visible: true,
    has_meaningful_activity: true,
    vision_score: 88,
    visual_tags: ["celana"],
    ...partial,
  } as VisualUnitAnalysis;
}

function slot(teks: string, mulai: number, akhir: number, segmen: string) {
  const words = teks.split(/\s+/);
  const d = (akhir - mulai) / words.length;
  return {
    mulai,
    akhir,
    teks_asli: teks,
    segmen_nama: segmen,
    peran_alur: segmen.includes("HOOK") ? "Hook" : segmen.includes("CTA") ? "CTA" : "Isi",
    fase_pacing: segmen.includes("HOOK") ? "opening" : segmen.includes("CTA") ? "closing" : "body",
    label_bukti: [],
    kata: words.map((kata, i) => ({
      kata,
      mulai: mulai + i * d,
      akhir: mulai + (i + 1) * d,
    })),
  } as any;
}

function slotsProyek01() {
  return [
    slot("Sering kesulitan cari celana formal ukuran jumbo", 0, 2.6, "HOOK + PROBLEM"),
    slot("yang nggak bikin gerah atau terasa sesak pas dipakai duduk?", 2.6, 5.18, "HOOK + PROBLEM"),
    slot("Aku baru nemu solusi dari Riliza.", 6.14, 8.3, "PRODUCT REVEAL + CURIOSITY"),
    slot("Ini celana formal khusus ukuran jumbo, mulai dari size 39 sampai 50.", 8.63, 13.51, "PRODUCT REVEAL + CURIOSITY"),
    slot("Penasaran nggak kenapa ini beda?", 14.13, 15.3, "PRODUCT REVEAL + CURIOSITY"),
    slot("Bahannya pakai semi wool yang tebal dan nggak gampang kusut.", 16.03, 18.88, "FEATURE DEMONSTRATION"),
    slot("Pas dipakai jongkok atau aktif bergerak, tetap nyaman dan nggak terasa kaku.", 19.4, 22.75, "FEATURE DEMONSTRATION"),
    slot("Jahitannya juga rapi banget, terutama di bagian pengait pinggangnya.", 23.39, 26.45, "FEATURE DEMONSTRATION"),
    slot("Hasilnya? Tampilan jadi jauh lebih profesional dan rapi seharian.", 27.19, 31.25, "BENEFIT + STYLE PAYOFF"),
    slot("Potongan slimfit-nya beneran bikin kesan kaki lebih jenjang dan proporsional untuk postur tubuh besar.", 31.88, 36.47, "BENEFIT + STYLE PAYOFF"),
    slot("Buat yang mau tampil rapi tanpa drama, langsung cek variasi ukuran dan warna di keranjang kiri bawah sekarang.", 37.12, 42.36, "CTA"),
  ];
}

function unitsDemoDetail(): VisualUnitAnalysis[] {
  return [
    // Demo hitam dipakai model (video 0).
    unit({ unit: 0, video: 0, a: 18, b: 24, durasi: 6, scroll_stop_score: 0.9, is_scroll_stopper: true, vision_score: 90, human_presence: "full_body", event_label: "model memegang celana hitam dibentangkan lebar presentasi", label_bukti_visual: ["ukuran_jumbo", "berdiri_presentasi"] }),
    unit({ unit: 1, video: 0, a: 26, b: 30, durasi: 4, scroll_stop_score: 0.8, vision_score: 85, human_presence: "full_body", event_label: "model memegang celana hitam dibentangkan lagi", label_bukti_visual: ["ukuran_jumbo"] }),
    unit({ unit: 2, video: 0, a: 60, b: 67, durasi: 7, vision_score: 84, human_presence: "full_body", keadaan_produk: "dipakai_model", is_product_in_use: true, event_label: "model memakai celana hitam paha ditarik longgar", label_bukti_visual: ["model_memakai_celana", "gerak_aktif"] }),
    unit({ unit: 3, video: 0, a: 70, b: 74, durasi: 4, scroll_stop_score: 0.9, vision_score: 92, human_presence: "full_body", keadaan_produk: "dipakai_model", is_product_in_use: true, event_label: "model memakai celana hitam kaki penuh terlihat", label_bukti_visual: ["model_memakai_celana", "model_kaki_jenjang", "slim_fit"] }),
    unit({ unit: 4, video: 0, a: 74, b: 78, durasi: 4, scroll_stop_score: 0.9, vision_score: 92, human_presence: "full_body", keadaan_produk: "dipakai_model", is_product_in_use: true, event_label: "model jongkok memakai celana hitam bergerak aktif", label_bukti_visual: ["gerak_aktif", "model_memakai_celana"] }),
    unit({ unit: 5, video: 0, a: 78, b: 83, durasi: 5, vision_score: 90, human_presence: "full_body", keadaan_produk: "dipakai_model", is_product_in_use: true, event_label: "model memakai celana putar samping belakang kaki penuh", label_bukti_visual: ["model_memakai_celana", "model_kaki_jenjang", "slim_fit"] }),
    unit({ unit: 6, video: 0, a: 84, b: 87.73, durasi: 3.73, has_product_visible: false, has_meaningful_activity: false, empty_moment_type: "empty_background", event_label: "model keluar frame ruangan kosong" }),
    // Detail navy (video 1): induk unboxing panjang menimpa anak kemasan.
    unit({ unit: 10, video: 1, a: 0, b: 12, durasi: 12, vision_score: 80, keadaan_produk: "baru_dibuka", unboxing_stage: "opening_process", event_label: "unboxing celana navy kemasan dibuka", label_bukti_visual: ["kemasan_ditunjukkan"] }),
    unit({ unit: 11, video: 1, a: 0, b: 2, durasi: 2, scene_peak_sec: 1.5, scroll_stop_score: 0.9, vision_score: 95, keadaan_produk: "terbungkus", merek_terbaca: "RILIZA", unboxing_stage: "sealed_package", is_packaging_hero: true, event_label: "kemasan plastik RILIZA utuh diletakkan di meja", visible_text_ocr: ["RILIZA"], label_bukti_visual: ["kemasan_utuh_bermerek", "merek_terbaca"] }),
    unit({ unit: 12, video: 1, a: 2, b: 4, durasi: 2, vision_score: 88, keadaan_produk: "baru_dibuka", unboxing_stage: "opening_process", event_label: "kemasan dibuka celana dikeluarkan", label_bukti_visual: ["unboxing_dibuka"] }),
    unit({ unit: 13, video: 1, a: 4, b: 12, durasi: 8, vision_score: 86, keadaan_produk: "baru_dibuka", merek_terbaca: "RILIZA", event_label: "celana terlipat hangtag RILIZA dielus", label_bukti_visual: ["kemasan_ditunjukkan", "merek_terbaca", "detail_tekstur"] }),
    unit({ unit: 14, video: 1, a: 12, b: 22, durasi: 10, vision_score: 84, event_label: "celana dibentang utuh di meja elus kain", label_bukti_visual: ["detail_tekstur", "ukuran_jumbo"] }),
    unit({ unit: 15, video: 1, a: 22, b: 28, durasi: 6, jenis_bidikan: "close-up", vision_score: 90, event_label: "ujung kaki celana jahitan keliman dekat", label_bukti_visual: ["detail_jahitan", "keliman_ujung"] }),
    unit({ unit: 16, video: 1, a: 28, b: 40, durasi: 12, jenis_bidikan: "close-up", vision_score: 94, event_label: "kain dikucek diremas lalu dilepas kembali normal", label_bukti_visual: ["detail_bahan", "detail_tekstur", "anti_kusut", "kain_tebal"] }),
    unit({ unit: 17, video: 1, a: 40, b: 48, durasi: 8, vision_score: 85, event_label: "celana utuh dibentang pinggang diangkat", label_bukti_visual: ["ukuran_jumbo", "slim_fit"] }),
    unit({ unit: 18, video: 1, a: 48, b: 62, durasi: 14, jenis_bidikan: "close-up", vision_score: 88, event_label: "detail pinggang kantong depan jahitan kantong", label_bukti_visual: ["ban_pinggang", "kantong_ditunjukkan", "detail_jahitan"] }),
    unit({ unit: 19, video: 1, a: 98, b: 118, durasi: 20, jenis_bidikan: "close-up", vision_score: 93, event_label: "close-up furing pengait dan resleting pinggang dibuka ditutup", label_bukti_visual: ["resleting_ditunjukkan", "detail_jahitan", "ban_pinggang"] }),
    unit({ unit: 20, video: 1, a: 118, b: 134, durasi: 16, vision_score: 82, event_label: "celana diangkat dikibaskan kain jatuh", label_bukti_visual: ["gerak_aktif"] }),
    unit({ unit: 21, video: 1, a: 134, b: 142, durasi: 8, has_product_visible: false, has_meaningful_activity: false, empty_moment_type: "empty_background", event_label: "meja kosong celana keluar frame" }),
    unit({ unit: 22, video: 1, a: 154, b: 168, durasi: 14, jenis_bidikan: "close-up", vision_score: 93, event_label: "kain dikucek dipelintir besar lalu kembali", label_bukti_visual: ["detail_bahan", "anti_kusut", "kain_tebal", "detail_tekstur"] }),
    unit({ unit: 23, video: 1, a: 190, b: 196, durasi: 6, vision_score: 90, has_color_variants: true, event_label: "warna hitam abu navy dijejerkan pilihan warna", label_bukti_visual: ["pilihan_warna"] }),
    unit({ unit: 24, video: 1, a: 196, b: 199.83, durasi: 3.83, has_product_visible: false, has_meaningful_activity: false, empty_moment_type: "empty_transition", event_label: "meja kosong hanya plastik kemasan" }),
  ];
}

function adaptasiPasangan(variasi?: any) {
  const cfg: any = buatKonfigurasiDefault({ mesin_perencana: "baru" });
  return rencanakanBaruServer({
    variasi: variasi ?? null,
    slots: slotsProyek01(),
    analyzedUnits: unitsDemoDetail(),
    durasiVideo: [87.73, 199.83],
    cfg,
    videoRoles: ["demo", "detail"],
    productName: "Celana Kulot Riliza",
    productCategory: "pakaian celana",
    merek: "Riliza",
    durAudio: 42.36,
    skorUnitDasar,
    labelBuktiUnit: labelBuktiUnitServer,
  });
}

test("G16 tanpa saklar: default baru, permintaan lama/aneh tetap baru", () => {
  assert.equal(buatKonfigurasiDefault().mesin_perencana, "baru");
  assert.equal(buatKonfigurasiDefault({ mesin_perencana: "lama" } as any).mesin_perencana, "baru");
  const cfg: any = buatKonfigurasiDefault();
  terapkanOverride(cfg, { mesin_perencana: "lama" });
  assert.equal(cfg.mesin_perencana, "baru");
  terapkanOverride(cfg, { mesin_perencana: "aneh" });
  assert.equal(cfg.mesin_perencana, "baru");
});

test("G14 label lemah disaring, skor menarik skala 0-1 dinormalisasi", () => {
  assert.deepEqual(
    saringLabelBukti([
      { label: "model_memakai_celana", keyakinan: 0.75, alasan: "lemah" },
      { label: "detail_bahan", keyakinan: 0.85, alasan: "tegas" },
      "detail_jahitan",
    ]),
    ["detail_bahan", "detail_jahitan"]
  );
  assert.equal(normalisasiSkorMenarik(0.9, true), 9);
  assert.equal(normalisasiSkorMenarik(null, true), 8);
  assert.equal(normalisasiSkorMenarik(null, false), 4);
});

test("G14 pasangan demo+detail proyek 01: momen kunci terpilih, kosong terlarang, anti-ulang nyata", () => {
  const hasil = adaptasiPasangan();
  const { slotsBaru, chosenPerSlot } = hasil;

  // Dedup: induk unboxing 0-12 yang menimpa anak kemasan tidak masuk.
  assert.ok(!hasil.inventaris.some((a) => a.id === "u10"));
  assert.ok(hasil.inventaris.some((a) => a.id === "u11"));

  const perPeran = (peran: string) =>
    slotsBaru
      .map((s, i) => ({ s, c: chosenPerSlot[i], i }))
      .filter(({ s }) => s.perencana_baru.peran === peran);

  // Hook digabung jadi klausa lalu dipecah prototipe: dari demo
  // bentang, bukan kemasan reveal.
  const hook = perPeran("hook");
  assert.ok(hook.length >= 1);
  for (const { c } of hook) {
    assert.equal(c.video, 0);
    assert.notEqual(c.unit, 11);
  }

  // Reveal merek: kemasan utuh RILIZA (unit 11), puncak dekat kata Riliza.
  const reveal = perPeran("reveal_merek");
  assert.equal(reveal.length, 1);
  assert.equal(reveal[0].c.unit, 11);
  assert.equal(reveal[0].c.kata_kunci_status, "terbukti");
  // G20: satu unboxing berkesinambungan panjang dari kemasan
  // berisi melewati membuka sampai produk tampak, selama
  // kalimat reveal+curiosity.
  assert.ok(reveal[0].c.mulai >= 0 && reveal[0].c.mulai <= 0.41);
  assert.ok(reveal[0].c.mulai + reveal[0].c.panjang > 9);
  const jangkar = reveal[0].s.kata_kunci_jangkar_detik;
  assert.ok(Math.abs(reveal[0].s.perencana_baru.puncak_di_timeline - jangkar) <= 0.6);

  const cariKataKunci = (id: string) =>
    slotsBaru
      .map((s, i) => ({ s, c: chosenPerSlot[i] }))
      .find(({ s }) => s.perencana_baru.kata_kunci.some((k: any) => k.id === id));

  const bahan = cariKataKunci("detail_bahan");
  assert.ok(bahan && [16, 22].includes(bahan.c.unit), `bahan unit ${bahan?.c.unit}`);
  const jongkok = cariKataKunci("jongkok_dipakai");
  assert.equal(jongkok?.c.unit, 4);
  const jahitan = cariKataKunci("detail_jahitan");
  assert.ok(jahitan && [15, 18, 19].includes(jahitan.c.unit));
  const pengait = cariKataKunci("pengait_pinggang");
  assert.equal(pengait?.c.unit, 19);
  // G20 tempo kalimat: jahitan+pengait satu visual furing/pengait
  // sepanjang kalimatnya, bukan ganti scene di tengah kalimat.
  assert.equal(jahitan?.c.unit, pengait?.c.unit);
  const kaki = cariKataKunci("model_kaki_jenjang");
  assert.ok(kaki && [3, 5].includes(kaki.c.unit), `kaki unit ${kaki?.c.unit}`);
  const warna = cariKataKunci("pilihan_warna");
  assert.equal(warna?.c.unit, 23);

  // Meja kosong/ekor tidak pernah terpilih; jendela tidak tumpang tindih.
  for (const c of chosenPerSlot) {
    assert.ok(![6, 21, 24].includes(c.unit), `unit terlarang ${c.unit}`);
  }
  for (let i = 0; i < chosenPerSlot.length; i++) {
    for (let j = i + 1; j < chosenPerSlot.length; j++) {
      const a = chosenPerSlot[i];
      const b = chosenPerSlot[j];
      if (a.video !== b.video) continue;
      const overlap =
        Math.min(a.mulai + a.panjang, b.mulai + b.panjang) -
        Math.max(a.mulai, b.mulai);
      assert.ok(overlap <= 0.12, `slot ${i}/${j} tumpang tindih ${overlap}`);
    }
  }
  assert.deepEqual(hasil.hasil.pelanggaran, []);
  assert.equal(hasil.ringkasanMesinBaru.mesin_perencana, "baru");
});

test("G14 satu footage detail saja: sumber tunggal, reveal kemasan tetap, tanpa tumpang tindih", () => {
  const cfg: any = buatKonfigurasiDefault({ mesin_perencana: "baru" });
  const unitsDetail = unitsDemoDetail()
    .filter((u) => u.video === 1)
    .map((u) => ({ ...u, video: 0 }));
  const hasil = rencanakanBaruServer({
    slots: slotsProyek01(),
    analyzedUnits: unitsDetail,
    durasiVideo: [199.83],
    cfg,
    videoRoles: ["detail"],
    productName: "Celana Kulot Riliza",
    productCategory: "pakaian celana",
    merek: "Riliza",
    durAudio: 42.36,
    skorUnitDasar,
    labelBuktiUnit: labelBuktiUnitServer,
  });
  assert.ok(hasil.inventaris.every((a) => a.sumber === "tunggal"));
  const revealIdx = hasil.slotsBaru.findIndex(
    (s) => s.perencana_baru.peran === "reveal_merek"
  );
  assert.equal(hasil.chosenPerSlot[revealIdx].unit, 11);
  for (const c of hasil.chosenPerSlot) {
    assert.ok(![21, 24].includes(c.unit));
  }
  assert.deepEqual(hasil.hasil.pelanggaran, []);
});

test("G14 susunRencana: jendela mesin baru tidak diperpanjang", () => {
  const hasil = adaptasiPasangan();
  const cfg: any = buatKonfigurasiDefault({ mesin_perencana: "baru" });
  const rencana = susunRencana({
    infoProyek: {
      folder: "/tmp/proyek01",
      nama: "proyek01",
      nama_produk: "Celana Kulot Riliza",
      kategori_produk: "pakaian celana",
      daftar_bukti: [],
      hook_text: null,
      cta_text: null,
      bahasa: "id",
      pengaturan: {},
      sumber_config: null,
      preset: null,
      hook_varian: [],
      media_roles: { "demo.mp4": "demo", "detail.mp4": "detail" },
    } as any,
    cfg,
    fileAudio: "/tmp/proyek01/vo.mp3",
    durAudio: 42.36,
    videoSah: ["/tmp/proyek01/demo.mp4", "/tmp/proyek01/detail.mp4"],
    durasiVideo: [87.73, 199.83],
    slots: hasil.slotsBaru,
    pilihan: hasil.chosenPerSlot.map((c) => ({
      ...c,
      kandidat_alternatif: [],
    })),
    pakaiUlang: 0,
    catatanTambahan: { mesin_perencana: "baru", perencana_baru: hasil.ringkasanMesinBaru },
  });
  const revealIdx = hasil.slotsBaru.findIndex(
    (s) => s.perencana_baru.peran === "reveal_merek"
  );
  assert.equal(
    rencana.slot[revealIdx].sumber_durasi,
    hasil.chosenPerSlot[revealIdx].panjang
  );
  assert.equal(rencana.slot[revealIdx].jendela_terkunci, true);
  assert.equal(rencana.pengaturan.mesin_perencana, "baru");
  assert.equal(rencana.ringkasan.mesin_perencana, "baru");
  assert.equal(rencana.versi_logika_pemilihan, 20);
});

test("G20 cache/render-only: versi 20, rencana G19 versi 19 wajib replanning", () => {
  assert.equal(VERSI_LOGIKA_PEMILIHAN, 20);
  assert.equal(
    keputusanRenderOnly({ versi_logika_pemilihan: 14, pengaturan: { mesin_perencana: "baru" } }).aksi,
    "replanning"
  );
  assert.equal(
    keputusanRenderOnly({ versi_logika_pemilihan: 20, pengaturan: { mesin_perencana: "baru" } }).aksi,
    "render_only"
  );
  assert.equal(
    keputusanRenderOnly(
      { versi_logika_pemilihan: 16, pengaturan: { mesin_perencana: "lama" } },
      "lama"
    ).aksi,
    "replanning",
    "permintaan lama dari klien lama tidak menghidupkan mesin lama"
  );
  assert.equal(
    keputusanRenderOnly(
      { versi_logika_pemilihan: 20, pengaturan: { mesin_perencana: "baru" } },
      "lama"
    ).aksi,
    "render_only"
  );
  assert.equal(
    keputusanRenderOnly({ versi_logika_pemilihan: 20 }).aksi,
    "replanning"
  );
});

test("G16 QC audit saja: jendela bentrok terflag, tidak diganti", () => {
  const rencana: any = {
    pengaturan: { mesin_perencana: "baru" },
    ringkasan: { mesin_perencana: "baru" },
    video_sumber: [{ id: 0, file: "detail.mp4", path: "/tmp/detail.mp4", durasi: 60 }],
    slot: [
      {
        indeks: 0, mulai: 0, akhir: 2, durasi: 2, video_id: 0,
        video_file: "detail.mp4", video_path: "/tmp/detail.mp4",
        sumber_mulai: 0, sumber_durasi: 2, faktor_slowmo: 1,
        unit: 11, terkunci: false, kandidat_alternatif: [],
      },
      {
        indeks: 1, mulai: 2, akhir: 4, durasi: 2, video_id: 0,
        video_file: "detail.mp4", video_path: "/tmp/detail.mp4",
        sumber_mulai: 1, sumber_durasi: 2, faktor_slowmo: 1,
        unit: 11, terkunci: false, kandidat_alternatif: [],
      },
    ],
  };
  const log = perbaikiRencanaOtomatisQC(rencana, buatKonfigurasiDefault({ mesin_perencana: "baru" } as any));
  assert.equal(rencana.slot[1].sumber_mulai, 1);
  assert.equal(rencana.slot[1].pakai_ulang_slot, true);
  assert.ok(log.some((l) => l.includes("Audit perencana")));
});


test("G17 server: variasi berbenih masuk adapter, reveal tetap kemasan", () => {
  const v1 = adaptasiPasangan();
  const sebelumnya = v1.slotsBaru.map((s: any, i: number) => ({
    peran: s.perencana_baru?.peran,
    mulaiTimeline: s.mulai,
    adeganId: s.perencana_baru?.adegan_id,
    footageId: s.perencana_baru?.footage_id,
    jendelaMulai: v1.chosenPerSlot[i]?.mulai,
    jendelaSelesai:
      Number(v1.chosenPerSlot[i]?.mulai || 0) +
      Number(v1.chosenPerSlot[i]?.panjang || 0),
  }));
  const v2 = adaptasiPasangan({ benih: "server-2", indeks: 2, sebelumnya });
  assert.equal(v2.hasil.variasi.aktif, true);
  assert.ok(
    (v2.hasil.variasi.persenJendelaBerbeda ?? 0) >= 50,
    JSON.stringify(v2.hasil.variasi)
  );
  assert.equal(
    (v2.ringkasanMesinBaru as any).variasi.persenJendelaBerbeda,
    v2.hasil.variasi.persenJendelaBerbeda
  );
  const revealIdx = v2.slotsBaru.findIndex(
    (s: any) => s.perencana_baru?.peran === "reveal_merek"
  );
  assert.equal(v2.chosenPerSlot[revealIdx]?.unit, 11);
  assert.equal(
    v2.slotsBaru[revealIdx]?.perencana_baru?.variasi?.berbedaAdegan,
    false
  );
  assert.deepEqual(v2.hasil.pelanggaran, []);
  assert.equal(
    v2.hasil.ringkasan.kerasTerbukti,
    v1.hasil.ringkasan.kerasTerbukti
  );
});
