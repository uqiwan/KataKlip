import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateCoverageQc,
  runUnifiedEditorialBeamSearch,
  type UnifiedBeamCandidate,
  type UnifiedBeamSlotMeta,
} from "./clipcutEditorialBrain.ts";
import {
  buildSlotVerifierPrompt,
  buildSlotVerifierCacheKey,
} from "./slotVerifier.ts";

function cand(
  unit: number,
  skor: number,
  extra: Partial<UnifiedBeamCandidate> = {}
): UnifiedBeamCandidate {
  return {
    unitId: unit,
    videoId: 0,
    binKey: `b${unit}`,
    startSec: unit * 5,
    durationSec: 2.4,
    score: skor,
    shotType: "medium",
    ...extra,
  };
}

function slotMeta(
  i: number,
  extra: Partial<UnifiedBeamSlotMeta> = {}
): UnifiedBeamSlotMeta {
  return {
    slotIndex: i,
    segmenNama: "Isi",
    ...extra,
  } as UnifiedBeamSlotMeta;
}

test("G13 beam: slot kata kunci keras hanya adegan pembukti selama tersedia", () => {
  const hasil = runUnifiedEditorialBeamSearch({
    slots: [
      slotMeta(0, {
        kataKunciUtamaId: "detail_jahitan",
        kataKunciLabel: "detail jahitan",
        kataKunciKekuatan: "keras",
        kataKunciSaran: "Rekam close-up jahitan.",
      }),
    ],
    scoredMatrix: [
      [
        cand(0, 0.99, {
          kataKunciStatus: "belum_ada",
          kataKunciTingkat: 0,
          kataKunciSkor: 0,
          labelBuktiVisual: ["detail_bahan"],
        }),
        cand(1, 0.4, {
          kataKunciStatus: "terbukti",
          kataKunciTingkat: 2,
          kataKunciSkor: 0.95,
          labelBuktiVisual: ["detail_jahitan"],
        }),
      ],
    ],
    videoCount: 1,
  });
  assert.equal(hasil.chosenPerSlot[0].candidateIndex, 1, "pembukti jahitan menang atas bahan generik berskor tinggi");
  assert.deepEqual(hasil.kataKunciGapSlots, []);
});

test("G13 beam: bukti keras absen = fallback tetap dipilih + gap terflag", () => {
  const hasil = runUnifiedEditorialBeamSearch({
    slots: [
      slotMeta(0, {
        kataKunciUtamaId: "detail_bahan",
        kataKunciLabel: "detail bahan",
        kataKunciKekuatan: "keras",
        kataKunciSaran: "Rekam close-up bahan diraba.",
      }),
    ],
    scoredMatrix: [
      [
        cand(0, 0.8, { kataKunciStatus: "belum_ada", kataKunciTingkat: 0 }),
        cand(1, 0.6, { kataKunciStatus: "pendukung", kataKunciTingkat: 1 }),
      ],
    ],
    videoCount: 1,
  });
  assert.equal(hasil.chosenPerSlot[0].candidateIndex, 1, "pendukung terdekat jadi fallback");
  assert.deepEqual(hasil.kataKunciGapSlots, [0], "gap kata kunci terflag jujur");
});

test("G13 beam: kata kunci lunak hanya bonus, tidak menggugurkan kandidat terbaik", () => {
  const hasil = runUnifiedEditorialBeamSearch({
    slots: [
      slotMeta(0, {
        kataKunciUtamaId: "warna_navy",
        kataKunciLabel: "warna navy",
        kataKunciKekuatan: "lunak",
      }),
    ],
    scoredMatrix: [
      [
        cand(0, 0.95, { kataKunciStatus: "belum_ada", kataKunciTingkat: 0 }),
        cand(1, 0.3, {
          kataKunciStatus: "terbukti",
          kataKunciTingkat: 2,
          kataKunciSkor: 0.9,
        }),
      ],
    ],
    videoCount: 1,
  });
  assert.equal(hasil.chosenPerSlot[0].candidateIndex, 0, "lunak tidak mengunci pool");
  assert.deepEqual(hasil.kataKunciGapSlots, [], "lunak bukan gap");
});

test("G13 beam: slot biasa tidak menghabiskan satu-satunya pembukti kata kunci keras berikutnya", () => {
  const hasil = runUnifiedEditorialBeamSearch({
    slots: [
      slotMeta(0),
      slotMeta(1, {
        kataKunciUtamaId: "model_kaki_jenjang",
        kataKunciLabel: "kaki jenjang",
        kataKunciKekuatan: "keras",
      }),
    ],
    scoredMatrix: [
      [cand(0, 0.9), cand(1, 0.7)],
      [
        cand(0, 0.85, {
          kataKunciStatus: "terbukti",
          kataKunciTingkat: 2,
          kataKunciSkor: 0.95,
          labelBuktiVisual: ["model_kaki_jenjang"],
        }),
        cand(1, 0.8, { kataKunciStatus: "belum_ada", kataKunciTingkat: 0 }),
      ],
    ],
    videoCount: 1,
  });
  assert.equal(hasil.chosenPerSlot[0].candidateIndex, 1, "slot biasa menyisakan pembukti langka");
  assert.equal(hasil.chosenPerSlot[1].candidateIndex, 0, "slot kaki jenjang mendapat pembuktinya");
  assert.deepEqual(hasil.kataKunciGapSlots, []);
});

test("G13 QC: kata kunci keras belum ada = flag jujur + saran, render tidak diblokir", () => {
  const report = evaluateCoverageQc([
    {
      slotIndex: 0,
      segmentLabel: "DETAIL PRODUK",
      requiredDurationSec: 2.4,
      chosenKey: "0:0",
      chosenGatePass: true,
      chosenAlignment: 0.9,
      candidates: [
        { key: "0:0", durationSec: 4, hardGatePass: true, usable: true },
        { key: "0:5", durationSec: 4, hardGatePass: true, usable: true },
      ],
      kataKunciId: "detail_jahitan",
      kataKunciLabel: "detail jahitan",
      kataKunciKekuatan: "keras",
      kataKunciStatus: "belum_ada",
      kataKunciSaran: "Rekam close-up jahitan rapi dari dekat.",
      adaKandidatKataKunciTerbukti: false,
    },
  ]);
  assert.equal(report.memblokir_render, false);
  assert.equal(report.dapat_dilanjutkan, true);
  const seg = report.segmen[0];
  assert.equal(seg.status, "perlu_footage");
  assert.match(seg.pesan, /detail jahitan/);
  assert.deepEqual(seg.slot_kata_kunci_belum_ada, [0]);
  assert.ok(report.slot_bermasalah.includes(0));
  assert.equal(report.klausa![0].kata_kunci, "detail_jahitan");
  assert.equal(report.klausa![0].kata_kunci_status, "belum_ada");
  assert.match(String(report.klausa![0].kata_kunci_saran), /close-up jahitan/);
});

test("G13 QC: ada kandidat pembukti tetapi terpilih belum terbukti = perlu_swap", () => {
  const report = evaluateCoverageQc([
    {
      slotIndex: 0,
      segmentLabel: "DETAIL PRODUK",
      requiredDurationSec: 2.4,
      chosenKey: "0:0",
      chosenGatePass: true,
      chosenAlignment: 0.9,
      candidates: [
        { key: "0:0", durationSec: 4, hardGatePass: true, usable: true },
        { key: "0:5", durationSec: 4, hardGatePass: true, usable: true },
      ],
      kataKunciId: "detail_bahan",
      kataKunciLabel: "detail bahan",
      kataKunciKekuatan: "keras",
      kataKunciStatus: "pendukung",
      kataKunciSaran: "Rekam close-up bahan.",
      adaKandidatKataKunciTerbukti: true,
    },
  ]);
  assert.equal(report.segmen[0].status, "perlu_swap");
  assert.equal(report.memblokir_render, false);
});

test("G13 verifier: prompt menyebut kata kunci keras + cache key memuatnya", () => {
  const dasar = {
    slotIndex: 0,
    narration: "jahitannya rapi dan kuat",
    visualDirection: "detail produk",
    structure: { segmentName: "DETAIL PRODUK" },
    frames: [{ t: 0, dataUrl: "data:image/jpeg;base64,x" }],
  };
  const prompt = buildSlotVerifierPrompt({
    ...dasar,
    kataKunci: {
      id: "detail_jahitan",
      label: "detail jahitan",
      kekuatan: "keras",
      visualWajib: "close-up jahitan terlihat jelas",
      saranShot: "Rekam close-up jahitan.",
      status: "belum_ada",
    },
  } as never);
  assert.match(prompt, /detail jahitan/);
  assert.match(prompt, /Kata kunci keras/);
  const keyA = buildSlotVerifierCacheKey({ ...dasar, kataKunci: { id: "detail_jahitan", kekuatan: "keras" } } as never);
  const keyB = buildSlotVerifierCacheKey({ ...dasar, kataKunci: { id: "detail_bahan", kekuatan: "keras" } } as never);
  assert.notEqual(keyA, keyB, "cache verifier berbeda per kata kunci");
});
