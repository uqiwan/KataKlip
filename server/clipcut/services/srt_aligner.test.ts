import test from "node:test";
import assert from "node:assert/strict";
import { parseSrtBlocks } from "../narration.ts";
import {
  alignPhrasesToSilencesDeterministic,
  buildSrtFromCues,
  formatSrtTimestamp,
  splitScriptIntoSubtitlePhrases,
  splitScriptIntoSubtitlePhrasesWithMeta,
} from "./srt_aligner.ts";

test("formatSrtTimestamp formats seconds to HH:MM:SS,mmm", () => {
  assert.equal(formatSrtTimestamp(0), "00:00:00,000");
  assert.equal(formatSrtTimestamp(2.5), "00:00:02,500");
  assert.equal(formatSrtTimestamp(65.432), "00:01:05,432");
  assert.equal(formatSrtTimestamp(-3), "00:00:00,000");
});

test("splitScriptIntoSubtitlePhrases strips stage cues and splits long clauses cleanly", () => {
  const phrases = splitScriptIntoSubtitlePhrases(
    "[Hook] Sering kesal kabel charger gampang putus saat dibawa ke mana-mana? Sekarang cobain kabel braided ini, tahan tarik dan fast charging!",
    undefined,
    6
  );

  assert.ok(phrases.length >= 3);
  for (const p of phrases) {
    assert.ok(!p.includes("[Hook]"));
    assert.ok(p.split(/\s+/).length <= 6);
  }
});

test("alignPhrasesToSilencesDeterministic + buildSrtFromCues round-trips through parseSrtBlocks monotonically", () => {
  const phrases = [
    "Sering kesal kabel cepat putus?",
    "Cobain kabel braided kuat ini.",
    "Cek keranjang kuning sekarang!",
  ];
  const silences = [
    { start: 0, end: 0.2 },
    { start: 2.35, end: 2.65 },
    { start: 5.05, end: 5.3 },
    { start: 7.45, end: 7.8 },
  ];
  const cues = alignPhrasesToSilencesDeterministic(phrases, 7.8, silences);
  assert.equal(cues.length, 3);

  const srt = buildSrtFromCues(cues);
  const parsed = parseSrtBlocks(srt);
  assert.equal(parsed.length, 3);

  let prevEnd = 0;
  for (let i = 0; i < parsed.length; i++) {
    assert.ok(parsed[i].start >= prevEnd - 0.002);
    assert.ok(parsed[i].end > parsed[i].start);
    assert.equal(parsed[i].text, phrases[i]);
    prevEnd = parsed[i].end;
  }
  assert.ok(parsed[parsed.length - 1].end <= 7.81);
});

test("splitScriptIntoSubtitlePhrasesWithMeta and alignPhrasesToSilencesDeterministic propagate Gagaswara segment metadata", () => {
  const segments = [
    {
      roleLabel: "Before (Kondisi Awal)",
      spokenDialogue: "Baju gampang kusut saat dipakai seharian di kantor dan bikin kurang percaya diri?",
    },
    {
      roleLabel: "Bridge (Produk Muncul)",
      spokenDialogue: "Coba kemeja bahan anti kusut ini yang adem di kulit.",
    },
    {
      roleLabel: "After & CTA",
      spokenDialogue: "Klik keranjang kiri sekarang mumpung diskon.",
    },
  ];

  const phrasesWithMeta = splitScriptIntoSubtitlePhrasesWithMeta("", segments, 6);
  assert.ok(phrasesWithMeta.length >= 4);
  assert.equal(phrasesWithMeta[0].segment_index, 0);
  assert.equal(phrasesWithMeta[0].segment_name, "Before (Kondisi Awal)");

  const cues = alignPhrasesToSilencesDeterministic(phrasesWithMeta, 9.6, []);
  assert.equal(cues.length, phrasesWithMeta.length);
  assert.equal(cues[0].segment_index, 0);
  assert.equal(cues[0].segment_name, "Before (Kondisi Awal)");
  assert.equal(cues[cues.length - 1].segment_index, 2);
  assert.equal(cues[cues.length - 1].segment_name, "After & CTA");
});
