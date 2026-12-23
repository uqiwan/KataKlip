import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buatKonfigurasiDefault } from "./config.ts";
import { validasiSinkronDanAlur } from "./edl.ts";
import { analisisNarasi, ekstrakKataVisualNarasi } from "./narration.ts";
import { hitungRencanaOverlay } from "./overlay.ts";
import { skorUnitDasar } from "./pipeline.ts";
import { bacaSkripNarasi, muatInfoProyek, susunRencana } from "./project.ts";
import type { GagaswaraScriptBlueprint, VisualUnitAnalysis } from "./types.ts";

function writeSilentWav(filePath: string, durationSec: number, sampleRate = 16000): void {
  const numSamples = Math.max(1, Math.round(durationSec * sampleRate));
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  fs.writeFileSync(filePath, buf);
}

test("muatInfoProyek prioritizes Gagaswara blueprint metadata over conflicting ClipCut defaults and prefers skrip.srt", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut_gw_prio_"));
  try {
    fs.writeFileSync(
      path.join(tmpDir, "proyek.json"),
      JSON.stringify({
        nama_produk: "Produk Lama ClipCut",
        kategori_produk: "Kategori Lama",
        daftar_bukti: ["Bukti Lama"],
        hook_text: "Hook Lama ClipCut",
        cta_text: "CTA Lama ClipCut",
      }),
      "utf8"
    );

    const blueprint: GagaswaraScriptBlueprint = {
      version: 1,
      source_origin: "gagaswara_affiliate",
      script_id: "scr_bab",
      script_title: "Demo Kemeja Anti Kusut",
      structure_id: "before_after_bridge_demo",
      structure_name: "Before-After-Bridge Demo",
      product_name: "Kemeja Linen Anti Kusut Gagaswara",
      product_category: "Fashion Pria",
      daftar_bukti: ["Bebas kusut seharian", "Serat linen adem"],
      hook_overlay: "Baju gampang kusut di tas?",
      cta_text: "Cek keranjang kiri sekarang!",
      segments: [
        {
          segment_index: 0,
          segment_name: "Before (Kondisi Awal)",
          spoken_dialogue: "Sering kesel baju lecek pas baru keluar tas?",
          visual_direction: "Baju kusut dikeluarkan dari ransel",
          overlay_text: "MASIH SERING LECEK?",
        },
        {
          segment_index: 1,
          segment_name: "After (Transformasi)",
          spoken_dialogue: "Pakai kemeja linen ini langsung rapi siap meeting.",
          visual_direction: "Model memakai kemeja rapi di kantor",
          overlay_text: "TETAP RAPI SEHARIAN",
        },
        {
          segment_index: 2,
          segment_name: "Bridge + CTA",
          spoken_dialogue: "Langsung pilih warnanya di keranjang kiri.",
          visual_direction: "Close-up varian warna + tunjuk keranjang kiri",
          overlay_text: "Cek keranjang kiri sekarang!",
        },
      ],
    };
    fs.writeFileSync(
      path.join(tmpDir, "gagaswara_blueprint.json"),
      JSON.stringify(blueprint, null, 2),
      "utf8"
    );
    fs.writeFileSync(path.join(tmpDir, "skrip.txt"), "Teks lama txt", "utf8");
    fs.writeFileSync(
      path.join(tmpDir, "skrip.srt"),
      "1\n00:00:00,000 --> 00:00:02,000\nSering kesel baju lecek?\n",
      "utf8"
    );

    const info = muatInfoProyek(tmpDir);
    assert.equal(info.nama_produk, "Kemeja Linen Anti Kusut Gagaswara");
    assert.equal(info.kategori_produk, "Fashion Pria");
    assert.deepEqual(info.daftar_bukti, ["Bebas kusut seharian", "Serat linen adem"]);
    assert.equal(info.hook_text, "Baju gampang kusut di tas?");
    assert.equal(info.cta_text, "Cek keranjang kiri sekarang!");
    assert.equal(info.gagaswara_blueprint?.structure_id, "before_after_bridge_demo");

    const skripRes = bacaSkripNarasi(tmpDir);
    assert.ok(skripRes.path?.endsWith("skrip.srt"));
    assert.ok(skripRes.teks.includes("Sering kesel baju lecek?"));

    // Variant explicit hook_text_override overrides Gagaswara base hook_overlay
    fs.writeFileSync(
      path.join(tmpDir, "proyek.json"),
      JSON.stringify({
        nama_produk: "Produk Lama ClipCut",
        hook_text_override: "Hook Varian Khusus",
      }),
      "utf8"
    );
    const infoVariant = muatInfoProyek(tmpDir);
    assert.equal(infoVariant.hook_text, "Hook Varian Khusus");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Gagaswara dynamic structures pass analisisNarasi, overlay, and validasiSinkronDanAlur with zero Urutan alur warnings", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clipcut_gw_flow_"));
  try {
    const audioPath = path.join(tmpDir, "vo.wav");
    writeSilentWav(audioPath, 7.5);
    const vidA = path.join(tmpDir, "baju_lecek.mp4");
    const vidB = path.join(tmpDir, "kain_katun_closeup.mp4");
    fs.writeFileSync(vidA, "stub-a");
    fs.writeFileSync(vidB, "stub-b");

    const blueprint: GagaswaraScriptBlueprint = {
      version: 1,
      source_origin: "gagaswara_creator",
      script_title: "Eksperimen Bahan Adem",
      structure_id: "fashion_transformation_demo",
      structure_name: "Fashion Transformation Demo",
      product_name: "Tunik Katun Bambu",
      product_category: "Fashion",
      hook_overlay: "Masih gerah pakai tunik tebal?",
      cta_text: "Pilih warna favoritmu sekarang!",
      cue_segment_map: [0, 1, 2],
      segments: [
        {
          segment_index: 0,
          segment_name: "Teaser Outfit",
          spoken_dialogue: "Keluar sebentar tapi rasanya pengap?",
          visual_direction: "Ekspresi gerah memakai baju poliester di luar ruangan",
          overlay_text: "MASIH GERAH?",
        },
        {
          segment_index: 1,
          segment_name: "Transformasi & Uji Bahan",
          spoken_dialogue: "Ganti ke tunik katun bambu yang langsung terasa adem.",
          visual_direction: "Close-up serat kain katun bambu + model tersenyum nyaman",
          overlay_text: "KATUN BAMBU ADEM",
        },
        {
          segment_index: 2,
          segment_name: "Ajakan Simpan",
          spoken_dialogue: "Cek koleksi warnanya sebelum ukuranmu habis.",
          visual_direction: "Showcase 3 warna tunik rapi di gantungan",
          overlay_text: "Pilih warna favoritmu sekarang!",
        },
      ],
    };

    fs.writeFileSync(
      path.join(tmpDir, "gagaswara_blueprint.json"),
      JSON.stringify(blueprint, null, 2),
      "utf8"
    );
    const srtContent = [
      "1",
      "00:00:00,000 --> 00:00:02,200",
      "Keluar sebentar tapi rasanya pengap?",
      "",
      "2",
      "00:00:02,200 --> 00:00:05,200",
      "Ganti ke tunik katun bambu yang langsung terasa adem.",
      "",
      "3",
      "00:00:05,200 --> 00:00:07,500",
      "Cek koleksi warnanya sebelum ukuranmu habis.",
      "",
    ].join("\n");
    const srtPath = path.join(tmpDir, "skrip.srt");
    fs.writeFileSync(srtPath, srtContent, "utf8");

    const infoProyek = muatInfoProyek(tmpDir);
    const cfg = buatKonfigurasiDefault({
      hook_micro_cuts: false,
      retention_micro_cuts: false,
      retention_proof_callout: true,
    });

    const slots = await analisisNarasi({
      fileAudio: audioPath,
      durAudio: 7.5,
      cfg,
      infoProyek,
      skripTeks: srtContent,
      skripPath: srtPath,
      folderCache: path.join(tmpDir, "_cache"),
    });

    // Gelombang 5: klausa multi-informasi/jeda napas menjadi sub-slot,
    // jadi jumlah slot bisa melebihi jumlah segmen blueprint.
    assert.ok(slots.length >= 3, `slots ${slots.length}`);
    assert.equal(slots[0].peran_alur, "Teaser Outfit");
    assert.equal(slots[0].segmen_nama, "Teaser Outfit");
    assert.equal(slots[0].fase_pacing, "opening");
    assert.equal(slots[0].metode_peran, "gagaswara_blueprint");

    assert.equal(slots[1].peran_alur, "Transformasi & Uji Bahan");
    assert.equal(slots[1].fase_pacing, "body");
    assert.equal(slots[1].overlay_segmen, "KATUN BAMBU ADEM");
    assert.ok(slots[1].arahan_visual.includes("serat kain katun bambu"));

    assert.equal(slots[slots.length - 1].peran_alur, "Ajakan Simpan");
    assert.equal(slots[slots.length - 1].fase_pacing, "closing");

    const overlayInfo = hitungRencanaOverlay(infoProyek, slots, 7.5, cfg);
    assert.equal(overlayInfo.hook_text, "MASIH GERAH PAKAI TUNIK TEBAL?");
    assert.equal(overlayInfo.cta_text, "Pilih warna favoritmu sekarang!");
    assert.ok(
      overlayInfo.proof_callouts?.some((c) => c.teks === "KATUN BAMBU ADEM"),
      "Gagaswara body segment overlay_text should become proof callout"
    );

    const pilihan = slots.map((s, idx) => ({
      video: idx % 2,
      mulai: 0,
      panjang: Number((s.akhir - s.mulai).toFixed(4)),
      faktor: 1,
      level: 1,
      unit: idx,
      bin: 0,
      alasan: "test",
      skor_detail: { kejelasan: 0.8, gerakan: 0.7, total: 0.85 },
      kandidat_alternatif: [],
    }));

    const rencana = susunRencana({
      infoProyek,
      cfg,
      fileAudio: audioPath,
      durAudio: 7.5,
      videoSah: [vidA, vidB],
      durasiVideo: [10, 10],
      slots,
      pilihan,
      pakaiUlang: 0,
      overlayInfo,
    });

    assert.equal(rencana.struktur_sumber, "gagaswara");
    assert.equal(rencana.struktur_id, "fashion_transformation_demo");
    assert.equal(rencana.struktur_nama, "Fashion Transformation Demo");

    const validasi = validasiSinkronDanAlur(rencana);
    assert.equal(validasi.sinkron, true);
    const rigidWarnings = validasi.peringatan_alur.filter((w) =>
      w.toLowerCase().includes("urutan alur")
    );
    assert.equal(rigidWarnings.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ekstrakKataVisualNarasi and skorUnitDasar prefer clips matching Gagaswara arahan_visual over abstract VO", () => {
  const visualTokens = ekstrakKataVisualNarasi(
    "Rasanya nyaman banget dipakai seharian.",
    "Close-up serat kain katun bambu saat diregangkan tangan"
  );
  assert.ok(visualTokens.includes("serat"));
  assert.ok(visualTokens.includes("katun"));
  assert.ok(visualTokens.includes("bambu"));

  const cfg = buatKonfigurasiDefault();
  const slotInfo = {
    mulai: 2.0,
    akhir: 4.5,
    teks_asli: "Rasanya nyaman banget dipakai seharian.",
    peran_alur: "Bukti Bahan",
    segmen_nama: "Bukti Bahan",
    fase_pacing: "body",
    arahan_visual: "Close-up serat kain katun bambu dengan jahitan rapi",
    kata_visual: visualTokens,
    label_bukti: ["bahan", "jahitan"],
  };

  const matchingDetailUnit: VisualUnitAnalysis = {
    unit: 0,
    video: 0,
    a: 0,
    b: 4,
    durasi: 4,
    gerak: 0.45,
    kecemerlangan: 0.68,
    kontras_ketajaman: 0.78,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "close-up",
    content_category: "detail_produk",
    visual_tags: ["katun", "bambu", "serat", "jahitan", "close_up"],
    visual_summary: "Close-up serat kain katun bambu dan jahitan rapi",
    fit_roles: ["body", "detail"],
    vision_score: 84,
  };

  const unrelatedWideUnit: VisualUnitAnalysis = {
    unit: 1,
    video: 1,
    a: 0,
    b: 4,
    durasi: 4,
    gerak: 0.45,
    kecemerlangan: 0.68,
    kontras_ketajaman: 0.78,
    focus_x: 0.5,
    focus_y: 0.5,
    jenis_bidikan: "wide",
    content_category: "masalah",
    visual_tags: ["kantor", "meja", "laptop"],
    visual_summary: "Orang duduk di meja kantor bekerja",
    fit_roles: ["opening"],
    vision_score: 84,
  };

  const scoredMatch = skorUnitDasar({
    slotIdx: 1,
    slotInfo,
    unit: matchingDetailUnit,
    durasiVideo: [6, 6],
    cfg,
    videoRole: "detail",
  });
  const scoredMismatch = skorUnitDasar({
    slotIdx: 1,
    slotInfo,
    unit: unrelatedWideUnit,
    durasiVideo: [6, 6],
    cfg,
    videoRole: "demo",
  });

  assert.ok(
    scoredMatch.skor_detail.total > scoredMismatch.skor_detail.total + 0.3,
    `Expected matching visual unit (${scoredMatch.skor_detail.total}) to strongly beat unrelated unit (${scoredMismatch.skor_detail.total})`
  );
});
