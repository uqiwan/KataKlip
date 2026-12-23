/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ScriptStructureId } from '../types/index.ts';

export interface ScriptStructureSegmentSpec {
  segmentName: string;
  ratio: number; // proportion of total duration (sum across segments = 1)
  purpose: string;
  visualCue: string;
  overlayHint: string;
}

export interface ScriptStructureDefinition {
  id: ScriptStructureId;
  name: string;
  badge: string;
  shortFlowSummary: string;
  styleSummary: string;
  segments: ScriptStructureSegmentSpec[];
  promptRules: string;
}

export const DEFAULT_SCRIPT_STRUCTURE_ID: ScriptStructureId = 'fashion_transformation_demo';

export const SCRIPT_STRUCTURES: ScriptStructureDefinition[] = [
  {
    id: 'fashion_transformation_demo',
    name: 'Fashion Transformation + Product Demo',
    badge: 'Rekomendasi',
    shortFlowSummary: 'Hook identitas → reveal produk → demo 2–3 fitur → payoff gaya → CTA',
    styleSummary: 'Menjual penampilan dan gaya melalui demonstrasi produk secara langsung.',
    segments: [
      {
        segmentName: 'HOOK + IDENTITY',
        ratio: 0.14,
        purpose:
          'Menarik perhatian dengan kalimat yang menyentuh karakter, kebutuhan, atau keinginan tampil lebih rapi/percaya diri milik target pembeli.',
        visualCue: 'Pembukaan ekspresif memperlihatkan gaya/kebutuhan target audiens di 3 detik pertama',
        overlayHint: 'Hook identitas singkat',
      },
      {
        segmentName: 'PRODUCT REVEAL + CURIOSITY',
        ratio: 0.18,
        purpose:
          'Memperkenalkan produk sekaligus membangun rasa penasaran terhadap detail, potongan, bahan, atau tampilannya.',
        visualCue: 'Mulai dari kemasan utuh masih terbungkus, unboxing di depan kamera sampai teks merek pada bungkus terbaca, lalu lanjut ke detail tampilan utama',
        overlayHint: 'Detail bikin penasaran',
      },
      {
        segmentName: 'FEATURE DEMONSTRATION',
        ratio: 0.34,
        purpose:
          'Memperlihatkan 2–3 karakteristik atau keunggulan produk secara langsung melalui demonstrasi visual yang jelas.',
        visualCue: 'Close-up 2–3 detail fitur/tekstur/fit saat dipakai atau diuji langsung',
        overlayHint: '2–3 keunggulan utama',
      },
      {
        segmentName: 'BENEFIT + STYLE PAYOFF',
        ratio: 0.2,
        purpose:
          'Menghubungkan karakteristik produk dengan manfaat nyata serta hasil penampilan/gaya yang diinginkan pembeli.',
        visualCue: 'Full look / hasil akhir penampilan yang rapi, nyaman, dan percaya diri',
        overlayHint: 'Hasil gaya & manfaat',
      },
      {
        segmentName: 'CTA',
        ratio: 0.14,
        purpose: 'Mengarahkan penonton untuk mengecek detail variasi dan membeli produk.',
        visualCue: 'Arahkan gestur ke ikon keranjang di kiri bawah layar',
        overlayHint: 'Cek Keranjang Kiri Bawah ⬇️',
      },
    ],
    promptRules:
      'Tonjolkan daya tarik visual, rasa percaya diri, dan hasil penampilan/gaya lewat demo 2–3 karakteristik produk secara berurutan sebelum masuk ke payoff gaya dan CTA netral.',
  },
  {
    id: 'pas_aida_compact',
    name: 'PAS-AIDA Compact',
    badge: 'Problem & Solusi',
    shortFlowSummary: 'Hook masalah & dampak → solusi & demo → manfaat & desire → CTA',
    styleSummary: 'Persuasif dan emosional, menjual produk melalui masalah yang dialami calon pembeli.',
    segments: [
      {
        segmentName: 'HOOK + PROBLEM + AGITATE',
        ratio: 0.24,
        purpose:
          'Menarik perhatian dengan mengangkat masalah, kebutuhan, atau kesalahan umum pembeli, lalu memperkuat dampak atau konsekuensinya.',
        visualCue: 'Ekspresi atau situasi nyata yang menggambarkan keresahan/kesalahan umum pembeli',
        overlayHint: 'Masalah & dampaknya',
      },
      {
        segmentName: 'PRODUCT SOLUTION + DEMONSTRATION',
        ratio: 0.36,
        purpose:
          'Memperkenalkan produk sebagai solusi tepat sekaligus memperlihatkan karakteristik dan keunggulannya secara visual.',
        visualCue: 'Perkenalkan produk dan demonstrasikan fitur/keunggulan pemecah masalah dari dekat',
        overlayHint: 'Solusi & demo fitur',
      },
      {
        segmentName: 'BENEFIT + DESIRE',
        ratio: 0.26,
        purpose:
          'Menjelaskan manfaat nyata produk dan membangun keinginan kuat penonton untuk memilikinya.',
        visualCue: 'Perlihatkan kenyamanan, hasil optimal, dan nilai lebih saat produk digunakan',
        overlayHint: 'Manfaat & nilai utama',
      },
      {
        segmentName: 'CTA',
        ratio: 0.14,
        purpose: 'Mengarahkan penonton untuk mengecek detail produk atau langsung membeli.',
        visualCue: 'Arahkan tangan ke keranjang kiri bawah sambil menampilkan produk',
        overlayHint: 'Cek Keranjang Kiri Bawah ⬇️',
      },
    ],
    promptRules:
      'Gunakan alur 4 segmen padat yang emosional dan persuasif: mulai dari masalah + penguatan dampak (agitate), lanjut solusi + demo, bangun desire lewat manfaat, tutup dengan CTA netral.',
  },
  {
    id: 'curiosity_product_reveal',
    name: 'Curiosity-Driven Product Reveal',
    badge: 'Pemicu Penasaran',
    shortFlowSummary: 'Hook teaser → reveal bertahap & demo → payoff & manfaat → CTA',
    styleSummary: 'Membangun rasa penasaran melalui informasi yang diungkap secara bertahap.',
    segments: [
      {
        segmentName: 'HOOK + TEASER',
        ratio: 0.2,
        purpose:
          'Membuka video dengan pernyataan, pertanyaan, atau informasi menarik yang langsung memancing rasa penasaran.',
        visualCue: 'Angle teaser atau detail sebagian produk yang bikin penonton ingin tahu kelanjutannya',
        overlayHint: 'Teaser bikin penasaran',
      },
      {
        segmentName: 'PRODUCT REVEAL + DEMONSTRATION',
        ratio: 0.38,
        purpose:
          'Memperlihatkan produk secara utuh dan mengungkap detail atau karakteristiknya secara bertahap lewat demo visual.',
        visualCue: 'Reveal bertahap dari detail unik hingga keseluruhan produk saat didemokan',
        overlayHint: 'Ungkap detail produk',
      },
      {
        segmentName: 'PAYOFF + BENEFIT',
        ratio: 0.28,
        purpose:
          'Memberikan jawaban tuntas atas rasa penasaran di awal sekaligus menjelaskan manfaat dan nilai produk bagi pembeli.',
        visualCue: 'Tunjukkan bukti nyata jawaban teaser dan hasil pemakaian yang memuaskan',
        overlayHint: 'Jawaban & manfaatnya',
      },
      {
        segmentName: 'CTA',
        ratio: 0.14,
        purpose: 'Mengajak penonton mengecek detail variasi dan membeli produk.',
        visualCue: 'Gestur mengarahkan ke keranjang kiri bawah dengan ekspresi meyakinkan',
        overlayHint: 'Cek Keranjang Kiri Bawah ⬇️',
      },
    ],
    promptRules:
      'Jaga retention penonton dengan menahan jawaban inti di detik awal (teaser), ungkap detail secara bertahap saat demo, lalu berikan payoff yang memuaskan sebelum CTA.',
  },
  {
    id: 'three_reasons_proof',
    name: 'Three Reasons + Product Proof',
    badge: '3 Alasan Kuat',
    shortFlowSummary: 'Hook janji 3 alasan → demo 3 fitur & bukti → ringkasan manfaat → CTA',
    styleSummary: 'Informatif dan persuasif, menjelaskan tiga alasan utama mengapa produk layak dipertimbangkan.',
    segments: [
      {
        segmentName: 'HOOK + PROMISE',
        ratio: 0.18,
        purpose:
          'Menarik perhatian dengan menjanjikan tiga alasan, keunggulan, atau detail menarik mengapa produk ini layak dipilih.',
        visualCue: 'Gestur jari angka 3 atau tampilkan produk dengan headline 3 alasan utama',
        overlayHint: '3 Alasan Wajib Tahu',
      },
      {
        segmentName: 'THREE FEATURES + DEMONSTRATION',
        ratio: 0.44,
        purpose:
          'Memperlihatkan dan menjelaskan tiga karakteristik atau keunggulan produk secara berurutan (1, 2, 3) disertai bukti visual.',
        visualCue: 'Tiga klip berurutan yang membuktikan poin 1, poin 2, dan poin 3 secara jelas',
        overlayHint: 'Poin 1 • Poin 2 • Poin 3',
      },
      {
        segmentName: 'BENEFIT + SUMMARY',
        ratio: 0.24,
        purpose:
          'Menghubungkan ketiga karakteristik tadi dengan manfaat nyata dan merangkum alasan produk layak dipertimbangkan.',
        visualCue: 'Tampilkan produk utuh bersama ringkasan nilai guna bagi pembeli',
        overlayHint: 'Ringkasan nilai produk',
      },
      {
        segmentName: 'CTA',
        ratio: 0.14,
        purpose: 'Mengarahkan penonton untuk mengecek detail dan varian produk.',
        visualCue: 'Arahkan pandangan dan jari ke keranjang di kiri bawah layar',
        overlayHint: 'Cek Keranjang Kiri Bawah ⬇️',
      },
    ],
    promptRules:
      'Pastikan segmen kedua benar-benar memaparkan 3 poin alasan/karakteristik berurutan secara eksplisit (misal: pertama..., kedua..., ketiga...) dengan bukti visual yang logis dan faktual.',
  },
  {
    id: 'before_after_bridge_demo',
    name: 'Before-After-Bridge + Demo',
    badge: 'Sebelum & Sesudah',
    shortFlowSummary: 'Hook before → after & reveal → bridge & demo cara kerja → desire & CTA',
    styleSummary: 'Menonjolkan perubahan penampilan atau hasil yang bisa diperoleh melalui penggunaan produk.',
    segments: [
      {
        segmentName: 'HOOK + BEFORE',
        ratio: 0.2,
        purpose:
          'Menarik perhatian dengan memperlihatkan kondisi awal, masalah, atau penampilan sebelum menggunakan produk.',
        visualCue: 'Shot kondisi awal (Before) yang jelas dan relatable sebelum produk dipakai',
        overlayHint: 'Kondisi Awal (Before)',
      },
      {
        segmentName: 'AFTER + PRODUCT REVEAL',
        ratio: 0.24,
        purpose:
          'Memperlihatkan perubahan penampilan atau hasil nyata setelah produk digunakan sekaligus memperkenalkan produknya.',
        visualCue: 'Transisi ke kondisi hasil akhir (After) sambil memperlihatkan produk',
        overlayHint: 'Hasil Nyata (After)',
      },
      {
        segmentName: 'BRIDGE + DEMONSTRATION',
        ratio: 0.36,
        purpose:
          'Menjelaskan bagaimana produk menjadi jembatan yang menghasilkan perubahan tersebut, disertai demonstrasi fitur, detail, atau cara penggunaan.',
        visualCue: 'Demo detail fitur dan cara penggunaan produk yang membuat hasil Before→After terjadi',
        overlayHint: 'Cara Kerja & Demo',
      },
      {
        segmentName: 'DESIRE + CTA',
        ratio: 0.2,
        purpose:
          'Memperkuat keinginan mendapatkan hasil/penampilan tersebut secara realistis dan mengarahkan penonton untuk membeli produk.',
        visualCue: 'Tampilkan hasil akhir terbaik + arahkan gestur ke keranjang kiri bawah',
        overlayHint: 'Cek Keranjang Kiri Bawah ⬇️',
      },
    ],
    promptRules:
      'Pastikan kontras Before dan After terasa nyata namun tetap jujur tanpa overclaim, lalu jelaskan jembatan mekanisme/fitur produk di segmen Bridge + Demonstration sebelum menutup dengan Desire + CTA.',
  },
];

export function resolveScriptStructureId(id?: string | null): ScriptStructureId {
  if (id && SCRIPT_STRUCTURES.some((s) => s.id === id)) {
    return id as ScriptStructureId;
  }
  return DEFAULT_SCRIPT_STRUCTURE_ID;
}

export function getScriptStructureMeta(id?: string | null): ScriptStructureDefinition {
  const resolved = resolveScriptStructureId(id);
  return SCRIPT_STRUCTURES.find((s) => s.id === resolved) || SCRIPT_STRUCTURES[0];
}

export function getStructureSegmentTimeRanges(
  structureId: ScriptStructureId | string | undefined,
  durationSeconds: number
): Array<{ segmentName: string; timeRange: string; spec: ScriptStructureSegmentSpec }> {
  const meta = getScriptStructureMeta(structureId);
  const totalDur = Math.max(10, Math.round(durationSeconds || 30));
  const segs = meta.segments;

  let currentStart = 0;
  return segs.map((spec, idx) => {
    const isLast = idx === segs.length - 1;
    const segDuration = isLast
      ? Math.max(2, totalDur - currentStart)
      : Math.max(2, Math.round(totalDur * spec.ratio));
    const end = isLast ? totalDur : Math.min(totalDur - (segs.length - 1 - idx) * 2, currentStart + segDuration);
    const timeRange = `${currentStart}-${end} detik`;
    currentStart = end;
    return {
      segmentName: spec.segmentName,
      timeRange,
      spec,
    };
  });
}

export function buildStructurePromptInstructions(
  structureId: ScriptStructureId | string | undefined,
  durationSeconds: number
): {
  meta: ScriptStructureDefinition;
  timedSegments: Array<{ segmentName: string; timeRange: string; spec: ScriptStructureSegmentSpec }>;
  structureBlockText: string;
  exampleSegmentsJson: Array<{
    timeRange: string;
    segmentName: string;
    visualDirection: string;
    spokenDialogue: string;
    overlayText: string;
  }>;
} {
  const meta = getScriptStructureMeta(structureId);
  const timedSegments = getStructureSegmentTimeRanges(meta.id, durationSeconds);

  const flowLines = timedSegments
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.segmentName} (${item.timeRange}): ${item.spec.purpose}`
    )
    .join('\n');

  const structureBlockText = `STRUKTUR SKRIP WAJIB (${meta.name} — SERAGAM UNTUK SELURUH VARIAN):
Gaya: ${meta.styleSummary} ${meta.promptRules}
Alur ${timedSegments.length} Segmen Berurutan:
${flowLines}
Aturan Ketat: SELURUH konsep wajib memakai tepat ${timedSegments.length} segmen bernama dan berurutan sama seperti di atas, namun wajib berbeda hook pembuka, skenario dialog, dan B-roll antar-konsep.`;

  const exampleSegmentsJson = timedSegments.map((item) => ({
    timeRange: item.timeRange,
    segmentName: item.segmentName,
    visualDirection: item.spec.visualCue,
    spokenDialogue: `Dialog natural segmen ${item.segmentName}`,
    overlayText: item.spec.overlayHint,
  }));

  return {
    meta,
    timedSegments,
    structureBlockText,
    exampleSegmentsJson,
  };
}
