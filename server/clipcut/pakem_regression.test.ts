import test from "node:test";
import assert from "node:assert/strict";
import {
  rencanakanBaru,
  tandaVariasiDariSlotRencana,
  type AdeganInventaris,
  type KlausaBaru,
} from "../../shared/clipcutPerencanaBaru.ts";
import {
  penandaTerlarangUnitServer,
  unitServerKeMentah,
} from "./perencana_baru_adapter.ts";
import { ffmpegHasFilter, resolveMediaBinary } from "./ffmpeg.ts";
import { bangunFileAss, bangunFilterOverlayVideo } from "./overlay.ts";
import { buatKonfigurasiDefault } from "./config.ts";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { VisualUnitAnalysis } from "./types.ts";

function makeAdegan(
  over: Partial<AdeganInventaris> & Pick<AdeganInventaris, "id" | "footageId" | "sumber" | "mulai" | "selesai">
): AdeganInventaris {
  return {
    puncak: (over.mulai + over.selesai) / 2,
    labelBukti: [],
    skorMenarik: 5,
    skorKualitas: 7,
    ...over,
  };
}

function makeKlausa(
  over: Partial<KlausaBaru> & Pick<KlausaBaru, "id" | "teks" | "mulai" | "selesai">
): KlausaBaru {
  return {
    segmen: "ISI",
    ...over,
  };
}

function makeUnit(over: Partial<VisualUnitAnalysis> = {}): VisualUnitAnalysis {
  return {
    unit: 0,
    video: 0,
    a: 0,
    b: 4,
    vision_score: 80,
    ...over,
  } as VisualUnitAnalysis;
}

function readMediaMajorVersion(binPath: string): number | null {
  try {
    const out = execFileSync(binPath, ["-version"], {
      encoding: "utf8",
      timeout: 5000,
    });
    const m = out.match(/version\s+n?(\d+)\./i);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

test("Pakem 7: resolveMediaBinary selects modern FFmpeg (>= 5) over legacy system 4.x", () => {
  const ffmpegPath = resolveMediaBinary("ffmpeg");
  const ffprobePath = resolveMediaBinary("ffprobe");
  assert.ok(ffmpegPath.length > 0);
  assert.ok(ffprobePath.length > 0);
  const ffmpegMajor = readMediaMajorVersion(ffmpegPath);
  const ffprobeMajor = readMediaMajorVersion(ffprobePath);
  // On Ubuntu 22.04 where /usr/bin/ffmpeg is 4.4.2, bundled ffmpeg-static 7.x must be selected.
  // On Ubuntu 24.04 CI where /usr/bin/ffmpeg is 6.x+, the modern system binary is valid.
  assert.ok(
    ffmpegMajor !== null && ffmpegMajor >= 5,
    `Expected modern FFmpeg (>= 5), got ${ffmpegPath} (major=${ffmpegMajor})`
  );
  assert.ok(
    ffprobeMajor !== null,
    `Expected runnable FFprobe, got ${ffprobePath} (major=${ffprobeMajor})`
  );
});

test("Pakem 5: exit_winddown tail without confirmed meaningful activity is marked ekor", () => {
  const flagsUndefined = penandaTerlarangUnitServer(
    makeUnit({ activity_phase: "exit_winddown" })
  );
  assert.ok(flagsUndefined.includes("ekor"));

  const flagsFalse = penandaTerlarangUnitServer(
    makeUnit({ activity_phase: "exit_winddown", has_meaningful_activity: false })
  );
  assert.ok(flagsFalse.includes("ekor"));

  const flagsTrue = penandaTerlarangUnitServer(
    makeUnit({ activity_phase: "exit_winddown", has_meaningful_activity: true })
  );
  assert.ok(!flagsTrue.includes("ekor"));
});

test("Pakem 5: unit whose clean trim collapsed below 0.3s is marked forbidden instead of reverting to dirty range", () => {
  const mentah = unitServerKeMentah({
    unit: makeUnit({
      unit: 9,
      video: 0,
      a: 0,
      b: 5,
      scene_trimmed_start: 4.8,
      scene_trimmed_end: 5.0,
      activity_phase: "exit_winddown",
    }),
    jumlahVideo: 1,
    labelBuktiUnit: () => [{ label: "detail_bahan", keyakinan: 0.95, alasan: "test" }],
    footageFile: "detail.mp4",
  });
  assert.ok((mentah.terlarang ?? []).length > 0);
  assert.equal(mentah.footageFile, "detail.mp4");
});

test("Pakem 2: reveal_lanjutan allows unboxing_dibuka even when richly tagged with kemasan_utuh_bermerek", () => {
  const klausa: KlausaBaru[] = [
    makeKlausa({ id: "h", segmen: "HOOK", teks: "Cari celana formal yang nyaman?", mulai: 0, selesai: 2.5 }),
    makeKlausa({
      id: "r1",
      segmen: "PRODUCT REVEAL",
      teks: "Untung ketemu koleksi dari Riliza ini.",
      mulai: 2.5,
      selesai: 6.5,
    }),
    makeKlausa({
      id: "r2",
      segmen: "PRODUCT REVEAL",
      teks: "Pas dibuka bahannya kelihatan rapi banget.",
      mulai: 6.5,
      selesai: 10.5,
    }),
    makeKlausa({ id: "cta", segmen: "CTA", teks: "Cek keranjang sekarang.", mulai: 10.5, selesai: 13.5 }),
  ];
  const inventaris: AdeganInventaris[] = [
    makeAdegan({
      id: "u_hook",
      footageId: "v0",
      sumber: "demo",
      mulai: 0,
      selesai: 4,
      puncak: 1.5,
      keadaanProduk: "dipegang_model",
      skorMenarik: 9,
      labelBukti: ["model_memakai_celana"],
    }),
    makeAdegan({
      id: "u_pack",
      footageId: "v1",
      sumber: "detail",
      mulai: 0,
      selesai: 3.0,
      puncak: 1.8,
      keadaanProduk: "terbungkus",
      merekTerbaca: "Riliza",
      labelBukti: ["kemasan_utuh_bermerek", "merek_terbaca"],
    }),
    makeAdegan({
      id: "u_unbox_rich",
      footageId: "v1",
      sumber: "detail",
      mulai: 3.0,
      selesai: 8.5,
      puncak: 6.2,
      keadaanProduk: "sedang_dibuka",
      merekTerbaca: "Riliza",
      labelBukti: ["kemasan_utuh_bermerek", "unboxing_dibuka"],
    }),
    makeAdegan({
      id: "u_cta",
      footageId: "v0",
      sumber: "demo",
      mulai: 5,
      selesai: 9,
      puncak: 7,
      keadaanProduk: "dipakai_model",
      labelBukti: ["model_memakai_celana"],
    }),
  ];
  const hasil = rencanakanBaru({
    klausa,
    inventaris,
    kategori: "celana",
    merek: "Riliza",
    modePasangan: true,
  });
  const revealFirst = hasil.slot.find((s) => s.peran === "reveal_merek");
  assert.ok(revealFirst, "reveal_merek must exist");
  assert.equal(revealFirst.adeganId, "u_pack");
  // Reveal sequence stays on unboxing footage v1
  const lanjutan = hasil.slot.find((s) => s.peran === "reveal_lanjutan");
  if (lanjutan) {
    assert.equal(lanjutan.footageId, "v1");
  }
});

test("Pakem 4: multi-claim hard slot prefers scene proving ALL claims over partial proof", () => {
  const klausa: KlausaBaru[] = [
    makeKlausa({ id: "h", segmen: "HOOK", teks: "Mau celana rapi?", mulai: 0, selesai: 2 }),
    makeKlausa({
      id: "k1",
      segmen: "FEATURE",
      teks: "Bahannya lembut dan jahitannya rapi.",
      mulai: 2,
      selesai: 6,
      tuntutanEksplisit: [
        { id: "detail_bahan", label: "Detail bahan", kekuatan: "keras", labelBukti: ["detail_bahan"] },
        { id: "detail_jahitan", label: "Detail jahitan", kekuatan: "keras", labelBukti: ["detail_jahitan"] },
      ],
    }),
  ];
  const inventaris: AdeganInventaris[] = [
    makeAdegan({
      id: "u_hook",
      footageId: "v0",
      sumber: "demo",
      mulai: 0,
      selesai: 4,
      puncak: 1.5,
      keadaanProduk: "dipegang_model",
      skorMenarik: 9,
      labelBukti: ["model_memakai_celana"],
    }),
    makeAdegan({
      id: "u_partial",
      footageId: "v1",
      sumber: "detail",
      mulai: 0,
      selesai: 6,
      puncak: 3,
      skorKualitas: 10,
      labelBukti: ["detail_bahan"],
    }),
    makeAdegan({
      id: "u_both",
      footageId: "v1",
      sumber: "detail",
      mulai: 7,
      selesai: 13,
      puncak: 10,
      skorKualitas: 7,
      labelBukti: ["detail_bahan", "detail_jahitan"],
    }),
  ];
  const hasil = rencanakanBaru({
    klausa,
    inventaris,
    kategori: "celana",
    modePasangan: true,
  });
  const feat = hasil.slot.find((s) => s.klausaId === "k1");
  assert.ok(feat);
  assert.equal(feat.adeganId, "u_both");
});

test("Pakem 6: cross-video batch anti-reuse matches by footageFile basename across videos", () => {
  const klausa: KlausaBaru[] = [
    makeKlausa({ id: "h", segmen: "HOOK", teks: "Celana nyaman buat kerja!", mulai: 0, selesai: 2.2 }),
    makeKlausa({ id: "b", segmen: "FEATURE", teks: "Enak dipakai seharian.", mulai: 2.2, selesai: 5.5 }),
    makeKlausa({ id: "c", segmen: "CTA", teks: "Cek keranjang sekarang.", mulai: 5.5, selesai: 8.5 }),
  ];
  const inventaris: AdeganInventaris[] = [
    makeAdegan({
      id: "v0_a",
      footageId: "v0",
      footageFile: "demo_master.mp4",
      sumber: "demo",
      mulai: 0,
      selesai: 4,
      puncak: 1.5,
      keadaanProduk: "dipegang_model",
      skorMenarik: 9,
      skorKualitas: 8,
      labelBukti: ["model_memakai_celana"],
    }),
    makeAdegan({
      id: "v0_b",
      footageId: "v0",
      footageFile: "demo_master.mp4",
      sumber: "demo",
      mulai: 5,
      selesai: 9,
      puncak: 7,
      keadaanProduk: "dipegang_model",
      skorMenarik: 8.5,
      skorKualitas: 8,
      labelBukti: ["model_memakai_celana"],
    }),
    makeAdegan({
      id: "v0_c",
      footageId: "v0",
      footageFile: "demo_master.mp4",
      sumber: "demo",
      mulai: 10,
      selesai: 15,
      puncak: 12,
      keadaanProduk: "dipakai_model",
      skorMenarik: 6,
      skorKualitas: 8,
      labelBukti: ["model_memakai_celana", "dipakai_seharian"],
    }),
    makeAdegan({
      id: "v0_d",
      footageId: "v0",
      footageFile: "demo_master.mp4",
      sumber: "demo",
      mulai: 16,
      selesai: 21,
      puncak: 18,
      keadaanProduk: "dipakai_model",
      skorMenarik: 6,
      skorKualitas: 7.5,
      labelBukti: ["model_memakai_celana", "dipakai_seharian"],
    }),
  ];

  const v1 = rencanakanBaru({ klausa, inventaris, kategori: "celana", modePasangan: false });
  const prior = v1.slot.map((s) =>
    tandaVariasiDariSlotRencana({
      video_id: 99, // intentionally different video index
      video_file: "demo_master.mp4",
      mulai: s.mulai,
      sumber_mulai: s.jendelaMulai,
      sumber_durasi: (s.jendelaSelesai ?? 0) - (s.jendelaMulai ?? 0),
      perencana_baru: { peran: s.peran, adegan_id: null, footage_id: "v99" },
    })
  );
  const v2 = rencanakanBaru({
    klausa,
    inventaris,
    kategori: "celana",
    modePasangan: false,
    variasi: { benih: "batch_test_v2", indeks: 2, sebelumnya: prior },
  });
  assert.notEqual(v2.slot[0].adeganId, v1.slot[0].adeganId, "Batch v2 hook must pick different scene by footageFile");
  assert.equal(v2.variasi.aktif, true);
  assert.ok((v2.variasi.persenJendelaBerbeda ?? 0) >= 66);
});

test("Pakem 1: paired mode flags severe dominance when one source takes almost entire video while other has unused viable scenes", () => {
  const klausa: KlausaBaru[] = [
    makeKlausa({ id: "h", segmen: "HOOK", teks: "Cari celana rapi?", mulai: 0, selesai: 1.5 }),
    makeKlausa({ id: "k1", segmen: "FEATURE", teks: "Bahannya adem.", mulai: 1.5, selesai: 5 }),
    makeKlausa({ id: "k2", segmen: "FEATURE", teks: "Jahitannya rapi.", mulai: 5, selesai: 8.5 }),
    makeKlausa({ id: "k3", segmen: "FEATURE", teks: "Pengaitnya kuat.", mulai: 8.5, selesai: 12 }),
    makeKlausa({ id: "k4", segmen: "FEATURE", teks: "Ada pilihan warna.", mulai: 12, selesai: 15.5 }),
    makeKlausa({ id: "k5", segmen: "FEATURE", teks: "Kantongnya dalam.", mulai: 15.5, selesai: 19 }),
  ];
  const inventaris: AdeganInventaris[] = [
    makeAdegan({ id: "d0", footageId: "v0", sumber: "demo", mulai: 0, selesai: 3, puncak: 1.5, keadaanProduk: "dipegang_model", skorMenarik: 9, labelBukti: ["model_memakai_celana"] }),
    makeAdegan({ id: "d1", footageId: "v0", sumber: "demo", mulai: 4, selesai: 9, puncak: 6, keadaanProduk: "dipakai_model", skorMenarik: 6, labelBukti: ["model_memakai_celana"] }),
    makeAdegan({ id: "t1", footageId: "v1", sumber: "detail", mulai: 0, selesai: 4.5, labelBukti: ["detail_bahan"] }),
    makeAdegan({ id: "t2", footageId: "v1", sumber: "detail", mulai: 5, selesai: 9.5, labelBukti: ["detail_jahitan"] }),
    makeAdegan({ id: "t3", footageId: "v1", sumber: "detail", mulai: 10, selesai: 14.5, labelBukti: ["pengait_pinggang"] }),
    makeAdegan({ id: "t4", footageId: "v1", sumber: "detail", mulai: 15, selesai: 19.5, labelBukti: ["pilihan_warna"] }),
    makeAdegan({ id: "t5", footageId: "v1", sumber: "detail", mulai: 20, selesai: 24.5, labelBukti: ["kantong_ditunjukkan"] }),
  ];
  const hasil = rencanakanBaru({
    klausa,
    inventaris,
    kategori: "celana",
    modePasangan: true,
  });
  assert.equal(hasil.ringkasanSumber.demo.slot, 1);
  assert.equal(hasil.ringkasanSumber.seimbang, false);
  assert.ok(hasil.pelanggaran.some((p) => /timpang berat/i.test(p)));
});

test("Pakem 7: overlay builder matches ffmpeg drawtext capability and emits ASS fallbacks when absent", () => {
  const hasDrawtext = ffmpegHasFilter("drawtext");
  const tmpAss = path.join(os.tmpdir(), `kataklip-pakem7-${Date.now()}.ass`);
  try {
    const cfg = buatKonfigurasiDefault({
      subtitle_aktif: false,
      hook_animasi_ketik: false,
      watermark_text: "@kataklip",
    });
    const overlayInfo = {
      subtitle_aktif: false,
      hook_aktif: true,
      hook_text: "CEK CELANA INI",
      hook_mulai: 0,
      hook_akhir: 2.0,
      cta_aktif: true,
      cta_mulai: 5.0,
      cta_akhir: 7.0,
      cta_jenis: "keranjang" as const,
      watermark_text: "@kataklip",
      durasi_video_total: 7.0,
    };
    const built = bangunFileAss([], cfg, tmpAss, overlayInfo as never, false);
    const { filterChain } = bangunFilterOverlayVideo({
      overlayInfo: overlayInfo as never,
      assFilename: built ? "overlay.ass" : null,
      cfg,
    });
    if (!hasDrawtext) {
      assert.ok(built, "ASS file must be created as fallback when drawtext is missing");
      const content = fs.readFileSync(tmpAss, "utf8");
      assert.match(content, /CtaAssPill/);
      assert.match(content, /WmAss/);
      assert.match(content, /CEK CELANA INI/);
      assert.ok(!filterChain.includes("drawtext="), `Expected no drawtext= in: ${filterChain}`);
      assert.match(filterChain, /ass='overlay\.ass'/);
    } else {
      assert.ok(filterChain.includes("drawtext="));
    }
  } finally {
    if (fs.existsSync(tmpAss)) fs.unlinkSync(tmpAss);
  }
});
