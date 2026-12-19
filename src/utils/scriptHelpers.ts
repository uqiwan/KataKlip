/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  GenerationConfig,
  InputMode,
  ProductBrief,
  ScriptExtraType,
  ScriptItem,
  SourceProvenance,
} from '../types/index.ts';
import { countWords, evaluateDurationStatus } from './wordCount.ts';
import { CONTENT_ANGLES } from './constants.ts';
import {
  buildStructurePromptInstructions,
  getScriptStructureMeta,
  getStructureSegmentTimeRanges,
  resolveScriptStructureId,
} from './scriptStructures.ts';

export const DEFAULT_20_ANGLES = CONTENT_ANGLES.map((angle) => angle.name);

const HOOK_VARIATIONS = [
  'Pertanyaan Relatable Masalah Harian',
  'Pengakuan POV Kisah Nyata Orang Pertama',
  'Peringatan Kontrarian / Pola Interupsi',
  'Demonstrasi Hasil Cepat di Detik Awal',
  'Bongkar Mitos vs Fakta Sebenarnya',
  'Spill Trik Rahasia / Shortcut Praktis',
  'Adu Kualitas vs Cara Lama',
  'Unboxing Taktil Estetik & Tekstur',
];

export const TARGET_WORDS_BY_DURATION: Record<number, { min: number; max: number }> = {
  15: { min: 30, max: 40 },
  20: { min: 45, max: 55 },
  30: { min: 60, max: 75 },
  60: { min: 125, max: 150 },
  90: { min: 200, max: 225 },
  120: { min: 275, max: 320 },
};

export function getTargetWordsForDuration(durationSeconds: number): { min: number; max: number } {
  return TARGET_WORDS_BY_DURATION[durationSeconds] || TARGET_WORDS_BY_DURATION[30];
}

/**
 * Strips markdown code fences (```json ... ```) from model responses.
 */
export function cleanJsonString(raw: string): string {
  let cleaned = (raw || '').trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.endsWith('```')) {
    cleaned = cleaned.slice(0, -3);
  }
  return cleaned.trim();
}

/**
 * Sanitizes platform-specific terms and replaces exclusive basket terms with neutral multi-platform CTA phrases.
 */
export function sanitizeCrossPlatformText(text: string): string {
  if (!text) return '';
  return text
    .replace(/klik\s+keranjang\s+kuning/gi, 'klik keranjang kiri bawah')
    .replace(/cek\s+keranjang\s+kuning/gi, 'cek keranjang bawah video ini')
    .replace(/checkout\s+di\s+keranjang\s+kuning/gi, 'checkout di keranjang bawah')
    .replace(/keranjang\s+kuning/gi, 'keranjang kiri bawah')
    .replace(/keranjang\s+orang?e/gi, 'keranjang kiri bawah')
    .replace(/keranjang\s+oranye/gi, 'keranjang kiri bawah')
    .replace(/\bdi\s+tiktok\s+shop\b/gi, 'di keranjang bawah')
    .replace(/\bdi\s+shopee\s+video\b/gi, 'di keranjang bawah')
    .replace(/\bdi\s+shopee\b/gi, 'di keranjang bawah')
    .replace(/\bke\s+shopee\b/gi, 'ke keranjang bawah')
    .replace(/\bdi\s+tiktok\b/gi, 'di keranjang bawah')
    .replace(/\bke\s+tiktok\b/gi, 'ke keranjang bawah')
    .replace(/\bdi\s+tokopedia\b/gi, 'di keranjang bawah')
    .replace(/\bke\s+tokopedia\b/gi, 'ke keranjang bawah')
    .replace(/\bdi\s+(?:lazada|blibli)\b/gi, 'di keranjang bawah')
    .replace(/\bke\s+(?:lazada|blibli)\b/gi, 'ke keranjang bawah')
    .replace(/[^\S\r\n]+/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function toStringArray(arr: any): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item: any) => {
      if (typeof item === 'string') return item.trim();
      if (typeof item === 'object' && item !== null) {
        if (item.field && item.detail) return `${item.field}: ${item.detail}`;
        return (
          item.detail ||
          item.conflict ||
          item.description ||
          item.message ||
          item.name ||
          item.title ||
          JSON.stringify(item)
        );
      }
      return String(item).trim();
    })
    .filter((t: string) => Boolean(t && t.length > 0));
}

export function parseJsonObjectSafe(rawText: string): Record<string, any> {
  try {
    const parsed = JSON.parse(cleanJsonString(rawText));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {}
  const match = (rawText || '').match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
  }
  return {};
}

export function getAssignedAngles(
  startIndex: number,
  count: number,
  selectedAngles?: string[]
): string[] {
  const angles: string[] = [];
  const sourceAngles =
    selectedAngles && selectedAngles.length > 0 ? selectedAngles : DEFAULT_20_ANGLES;

  for (let i = 0; i < count; i++) {
    const angleIndex = (startIndex - 1 + i) % sourceAngles.length;
    angles.push(sourceAngles[angleIndex]);
  }
  return angles;
}

export function createBatchTasks(totalCount: number, selectedAngles?: string[]) {
  const safeTotal = Math.max(1, Math.min(30, Math.floor(totalCount)));
  const batchCounts: number[] = [];
  let remaining = safeTotal;

  while (remaining > 0) {
    if (remaining === 4) {
      batchCounts.push(2, 2);
      break;
    }
    const size = Math.min(remaining, 3);
    batchCounts.push(size);
    remaining -= size;
  }

  let currentStart = 1;
  return batchCounts.map((bCount, idx) => {
    const assignedAngles = getAssignedAngles(currentStart, bCount, selectedAngles);
    const task = {
      batchNumber: idx + 1,
      startIndex: currentStart,
      batchCount: bCount,
      assignedAngles,
    };
    currentStart += bCount;
    return task;
  });
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let currentIndex = 0;

  async function worker() {
    while (currentIndex < items.length) {
      const idx = currentIndex++;
      results[idx] = await fn(items[idx], idx);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}

export function extractCompletedJsonObjects(text: string): any[] {
  if (!text) return [];
  let scanText = text;

  // Unwrap {"scripts": [...]} / {"data": [...]} / {"items": [...]} containers (even when truncated)
  const wrapperMatch = scanText.match(/\{\s*"(?:scripts|data|items|results)"\s*:\s*\[/);
  if (wrapperMatch && wrapperMatch.index !== undefined) {
    const firstBracket = scanText.indexOf('[');
    if (firstBracket === -1 || wrapperMatch.index <= firstBracket) {
      scanText = scanText.slice(wrapperMatch.index + wrapperMatch[0].length);
    }
  }

  const objects: any[] = [];
  let depth = 0;
  let inString = false;
  let escapeNext = false;
  let startIndex = -1;

  for (let i = 0; i < scanText.length; i++) {
    const char = scanText[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (char === '\\' && inString) {
      escapeNext = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (char === '{') {
        if (depth === 0) startIndex = i;
        depth++;
      } else if (char === '}') {
        depth--;
        if (depth === 0 && startIndex !== -1) {
          try {
            const parsed = JSON.parse(scanText.slice(startIndex, i + 1));
            if (parsed && typeof parsed === 'object') {
              objects.push(parsed);
            }
          } catch {}
          startIndex = -1;
        }
      }
    }
  }
  return objects;
}

export function normalizeRawScripts(
  rawScripts: any[],
  _productBrief: ProductBrief,
  config: GenerationConfig,
  assignedAngles: string[],
  startIndex: number,
  targetWords: { min: number; max: number }
): ScriptItem[] {
  if (!Array.isArray(rawScripts) || rawScripts.length === 0) {
    return [];
  }

  const structureId = resolveScriptStructureId(config.scriptStructure);
  const timedStructureSegments = getStructureSegmentTimeRanges(structureId, config.durationSeconds);

  return rawScripts.map((s, index) => {
    const itemIndex = startIndex + index;
    const assignedAngle = assignedAngles[index] || s.angle || 'Problem-Solution';
    const id = s.id || `script-${Date.now()}-${itemIndex}`;
    const rawSegments = Array.isArray(s.segments) ? s.segments : [];

    const segments = rawSegments.map((seg: any, sIdx: number) => ({
      timeRange:
        seg.timeRange ||
        timedStructureSegments[sIdx]?.timeRange ||
        `${sIdx * 5}-${(sIdx + 1) * 5} detik`,
      segmentName:
        seg.segmentName ||
        timedStructureSegments[sIdx]?.segmentName ||
        (sIdx === 0 ? 'HOOK' : sIdx === rawSegments.length - 1 ? 'CTA' : 'BODY'),
      visualDirection:
        sanitizeCrossPlatformText(seg.visualDirection || '') || 'Tampilkan produk ke kamera',
      spokenDialogue: sanitizeCrossPlatformText(seg.spokenDialogue || ''),
      overlayText: sanitizeCrossPlatformText(seg.overlayText || ''),
      strategyNote: seg.strategyNote || timedStructureSegments[sIdx]?.spec.purpose || '',
    }));

    let rawVoiceover = '';
    if (segments.length > 0) {
      rawVoiceover = segments
        .map((seg: any) => (seg.spokenDialogue || '').trim())
        .filter(Boolean)
        .join('\n\n');
    } else if (s.voiceoverOnly && typeof s.voiceoverOnly === 'string') {
      rawVoiceover = s.voiceoverOnly
        .split(/\n\s*\n+/)
        .map((p: string) => p.trim())
        .filter(Boolean)
        .join('\n\n');
    }

    const compiledVoiceover = sanitizeCrossPlatformText(rawVoiceover);
    const actualWordCount = countWords(compiledVoiceover);
    const evalStatus = evaluateDurationStatus(actualWordCount, config.durationSeconds);

    const warnings: string[] = Array.isArray(s.warnings) ? [...s.warnings] : [];
    if (evalStatus.status !== 'ok') {
      warnings.push(evalStatus.message);
    }

    const cleanTitle = sanitizeCrossPlatformText(
      s.title || `Konsep #${itemIndex}: ${assignedAngle}`
    );

    return {
      id,
      title: cleanTitle,
      angle: assignedAngle,
      scriptStructure: resolveScriptStructureId(s.scriptStructure || structureId),
      persona: s.persona || config.audiencePersona,
      differentiator: s.differentiator || `Pendekatan unik berbasis angle ${assignedAngle}`,
      hookType: s.hookType || config.hookType,
      triggers:
        Array.isArray(s.triggers) && s.triggers.length > 0
          ? s.triggers
          : ['Pattern Interrupt', 'Relatable Context', 'Direct CTA'],
      estimatedDurationSeconds: config.durationSeconds,
      spokenWordCount: actualWordCount,
      durationStatus: evalStatus.status,
      segments,
      voiceoverOnly: compiledVoiceover,
      qualityChecklist:
        Array.isArray(s.qualityChecklist) && s.qualityChecklist.length > 0
          ? s.qualityChecklist.map((q: string) => sanitizeCrossPlatformText(q))
          : [
              'Hook 3 detik pertama',
              'Fakta produk akurat',
              'Safe zone overlay',
              `Target kata ${targetWords.min}-${targetWords.max} kata`,
            ],
      warnings,
    };
  });
}

export function extractScriptsFromRawText(
  rawText: string,
  productBrief: ProductBrief,
  config: GenerationConfig,
  assignedAngles: string[],
  startIndex: number,
  targetWords: { min: number; max: number }
): ScriptItem[] {
  let parsed: any = null;
  try {
    parsed = JSON.parse(cleanJsonString(rawText));
  } catch {
    try {
      const match = rawText.match(/\[\s*\{[\s\S]*\}\s*\]/);
      if (match) parsed = JSON.parse(match[0]);
    } catch {
      parsed = null;
    }
  }

  // Unwrap wrapper objects like {"scripts": [...]} before falling back to incremental scan
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const wrapped =
      (Array.isArray(parsed.scripts) && parsed.scripts) ||
      (Array.isArray(parsed.data) && parsed.data) ||
      (Array.isArray(parsed.items) && parsed.items) ||
      (Array.isArray(parsed.results) && parsed.results);
    if (wrapped) {
      parsed = wrapped;
    } else if (Array.isArray(parsed.segments) || typeof parsed.spokenDialogue === 'string' || typeof parsed.voiceoverOnly === 'string') {
      parsed = [parsed];
    } else {
      parsed = [];
    }
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    parsed = extractCompletedJsonObjects(rawText);
  }

  if (!Array.isArray(parsed)) {
    parsed = [];
  }

  return normalizeRawScripts(parsed, productBrief, config, assignedAngles, startIndex, targetWords);
}

/**
 * Builds a structured fallback script supporting all 20 distinct angles.
 */
export function buildFallbackScript(
  productBrief: ProductBrief,
  config: GenerationConfig,
  angle: string,
  index: number,
  targetWords: { min: number; max: number }
): ScriptItem {
  const pName = productBrief.name || 'Produk Ini';
  const features =
    productBrief.features?.length > 0
      ? productBrief.features
      : ['kualitas bahan premium & presisi', 'desain ergonomis siap pakai', 'awet tahan lama'];
  const benefits =
    productBrief.benefits?.length > 0
      ? productBrief.benefits
      : ['mempermudah aktivitas sehari-hari', 'menghemat tenaga dan waktu kerja'];
  const painPoints =
    productBrief.painPoints?.length > 0
      ? productBrief.painPoints
      : ['sering repot dengan produk konvensional yang kaku'];

  const feature = features[(index - 1) % features.length];
  const feature2 = features[index % features.length];
  const feature3 = features[(index + 1) % features.length];
  const benefit = benefits[(index - 1) % benefits.length];
  const pain = painPoints[(index - 1) % painPoints.length];
  const persona =
    config.audiencePersona && config.audiencePersona !== 'Auto'
      ? config.audiencePersona
      : productBrief.audience || 'Sahabat Kreator';

  const structureId = resolveScriptStructureId(config.scriptStructure);
  const timedSegments = getStructureSegmentTimeRanges(structureId, config.durationSeconds);
  const lowerAngle = angle.toLowerCase();

  let hookDialogue = '';
  let hookVisual = '';
  let hookOverlay = '';
  let hookStrategy = '';
  let problemDialogue = '';
  let problemVisual = '';
  let problemOverlay = '';
  let demoDialogue = '';
  let demoVisual = '';
  let demoOverlay = '';
  let valueDialogue = '';
  let valueVisual = '';
  let valueOverlay = '';
  let ctaDialogue = '';
  let ctaVisual = '';
  let ctaOverlay = '';

  if (lowerAngle.includes('story') || lowerAngle.includes('kisah')) {
    hookDialogue = `Jujur ya, awalnya aku skeptis banget sama ${pName} ini, sampai akhirnya cobain sendiri!`;
    hookVisual = `Tatap kamera santai dengan gestur memegang ${pName} di tangan`;
    hookOverlay = `Pengalaman Jujur Aku 💬`;
    hookStrategy = 'First-person authentic storytelling hook';
    problemDialogue = `Dulu tiap kali ${pain}, rasanya capek dan makan banyak waktu. Beli macam-macam alat tetap gak puas.`;
    problemVisual = `Ekspresi lelah menatap situasi kerepotan harian`;
    problemOverlay = `Sebelum Tahu Ini... 🤦‍♂️`;
    demoDialogue = `Pas ${pName} ini datang, langsung aku uji. Fitur ${feature} ternyata ngebuktiin klaimnya, ${benefit} jadi kerasa instan!`;
    demoVisual = `Close up demonstrasi pemakaian langsung dengan pencahayaan jelas`;
    demoOverlay = `Uji Pakai Langsung ⚡`;
    valueDialogue = `Sekarang udah jadi barang andalan yang aku pakai tiap hari. Beneran bantu banget buat rutinitasku.`;
    valueVisual = `Perlihatkan ${pName} tertata rapi di tempat pemakaian`;
    valueOverlay = `Andalan Harian ✨`;
    ctaDialogue = `Biar kamu gak penasaran kayak aku dulu, langsung cek variasi di keranjang kiri bawah ya!`;
    ctaVisual = `Tersenyum ramah dan mengarahkan pandangan ke sudut kiri bawah layar`;
    ctaOverlay = `Cek Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('bold claim') || lowerAngle.includes('menghentak')) {
    hookDialogue = `Jangan buru-buru beli ${pName} kalau kalian belum siap aktivitas harian jadi secepat ini!`;
    hookVisual = `Tangan menahan layar kamera sesaat, lalu geser memperlihatkan ${pName}`;
    hookOverlay = `Jangan Beli Dulu! ⚠️`;
    hookStrategy = 'Contrarian bold claim hook';
    problemDialogue = `Banyak yang masih pakai cara lama padahal udah ketinggalan zaman dan bikin ${pain}.`;
    problemVisual = `Perlihatkan gestur menggelengkan kepala terhadap metode konvensional`;
    problemOverlay = `Stop Cara Lama ❌`;
    demoDialogue = `Lihat sendiri performa ${pName}. Didukung ${feature}, bikin ${benefit} selesai lebih cepat.`;
    demoVisual = `Aksi cepat mendemonstrasikan keunggulan fisik produk`;
    demoOverlay = `Bukti Nyata Langsung 🔥`;
    valueDialogue = `Kualitas material dan fungsinya rapi banget dengan nilai guna tinggi.`;
    valueVisual = `Sorot finishing halus dan material produk secara detail`;
    valueOverlay = `Worth It Parah! 💯`;
    ctaDialogue = `Buktikan sendiri sekarang, langsung cek detailnya di keranjang kiri bawah!`;
    ctaVisual = `Tunjuk mantap ke arah keranjang kiri bawah smartphone`;
    ctaOverlay = `Amankan Sekarang ⬇️`;
  } else if (lowerAngle.includes('myth') || lowerAngle.includes('mitos')) {
    hookDialogue = `Masih banyak yang percaya kalau mau ${benefit} itu harus keluar biaya mahal? Salah besar!`;
    hookVisual = `Gelengkan kepala dengan ekspresi heran, angkat ${pName} ke depan lensa`;
    hookOverlay = `Mitos vs Fakta 🔍`;
    hookStrategy = 'Myth-busting counter-intuitive hook';
    problemDialogue = `Faktanya kita sering kemakan gimmick mahal, padahal yang kita butuhin cuma solusi praktis buat ngatasin ${pain}.`;
    problemVisual = `Gestur heran membandingkan barang ribet konvensional`;
    problemOverlay = `Jangan Tertipu Gimmick 🙅‍♂️`;
    demoDialogue = `Coba cek ${pName}. Rahasianya ada di ${feature}, fokus bikin ${benefit} tanpa ribet.`;
    demoVisual = `Fokus ke fungsi utama dan kemudahan penggunaannya`;
    demoOverlay = `Fakta Fungsional 💡`;
    valueDialogue = `Gak perlu buang uang buat fitur yang gak kepakai. Pilih yang fungsional dan solutif.`;
    valueVisual = `Perlihatkan bodi produk yang kokoh dan ringkas`;
    valueOverlay = `Pilihan Cerdas! ✅`;
    ctaDialogue = `Yuk jadi pembeli cerdas, klik keranjang di kiri bawah sekarang juga!`;
    ctaVisual = `Tunjuk santai ke arah keranjang bawah video`;
    ctaOverlay = `Klik Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('outcome-first') || lowerAngle.includes('hasil di awal')) {
    hookDialogue = `Lihat hasil pemakaian ${pName} ini langsung di depan mata kalian—praktis dan rapi banget!`;
    hookVisual = `Tampilkan detik pertama hasil rapi pemakaian ${pName} secara jelas`;
    hookOverlay = `Hasil Nyata Langsung ⏱️`;
    hookStrategy = 'Outcome-first visual gratification hook';
    problemDialogue = `Bandingkan sama cara biasa yang sering bikin ${pain} dan makan banyak tenaga.`;
    problemVisual = `Potongan kilat kondisi repot sebelum memakai ${pName}`;
    problemOverlay = `Beda Jauh Banget! ⚡`;
    demoDialogue = `Ini alasan kenapa ${pName} jadi andalan: punya ${feature} yang bikin ${benefit} terasa ringan.`;
    demoVisual = `Demonstrasikan mekanisme kerja produk dari dekat`;
    demoOverlay = `Cara Kerja Praktis ✨`;
    valueDialogue = `Bikin produktivitas dan kenyamanan naik setiap hari.`;
    valueVisual = `Tersenyum puas dengan hasil pemakaian`;
    valueOverlay = `Puas Maksimal 👍`;
    ctaDialogue = `Mau hasil serapi ini juga? Langsung tap keranjang di kiri bawah ya!`;
    ctaVisual = `Gestur mengetuk ke arah keranjang bawah video ini`;
    ctaOverlay = `Tap Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('mistake') || lowerAngle.includes('salah')) {
    hookDialogue = `Stop lakukan kesalahan ini pas kalian lagi ${pain}! Sini aku kasih tahu solusinya.`;
    hookVisual = `Gestur tangan tanda silang (stop), lalu tunjukkan ${pName}`;
    hookOverlay = `Hindari Salah Ini! 🛑`;
    hookStrategy = 'Mistake agitation authority hook';
    problemDialogue = `Kesalahan nomor satu adalah maksain alat seadanya yang bikin hasil gak maksimal dan gampang rusak.`;
    problemVisual = `Tunjukkan situasi keliru yang sering dilakukan orang awam`;
    problemOverlay = `Penyebab Masalah 🤦‍♀️`;
    demoDialogue = `Mulai sekarang ganti ke ${pName}. Berkat ${feature}, kalian bisa ${benefit} dengan aman.`;
    demoVisual = `Peragakan langkah yang benar menggunakan ${pName}`;
    demoOverlay = `Solusi Tepat & Aman 🛡️`;
    valueDialogue = `Sekali pakai langsung kerasa bedanya. Jangan tunggu makin repot baru ganti.`;
    valueVisual = `Tunjukkan kondisi rapi dan stabil setelah memakai produk`;
    valueOverlay = `Ganti Sekarang 👍`;
    ctaDialogue = `Jangan sampai salah pilih lagi, langsung cek variasi di keranjang kiri bawah!`;
    ctaVisual = `Mengarahkan jari telunjuk ke sudut kiri bawah layar`;
    ctaOverlay = `Cek Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('price') || lowerAngle.includes('value') || lowerAngle.includes('bandingkan')) {
    hookDialogue = `Daripada keluar uang berkali-kali buat barang gampang rusak, mending lirik ${pName} ini!`;
    hookVisual = `Tangan kanan dan kiri menimbang, lalu memperlihatkan ${pName}`;
    hookOverlay = `Cerdas Pilih Barang 💡`;
    hookStrategy = 'Value vs price anchoring hook';
    problemDialogue = `Seringkali kita tergiur barang asal murah tapi cepat rusak dan tetap ngalamin ${pain}.`;
    problemVisual = `Ekspresi kecewa pada barang berkualitas rendah konvensional`;
    problemOverlay = `Murah Tapi Rugi? 💸`;
    demoDialogue = `Nah, ${pName} ini sepadan banget nilainya. Fitur ${feature}-nya kokoh untuk bantu ${benefit}.`;
    demoVisual = `Sorot ketahanan material dan kelengkapan produk`;
    demoOverlay = `Material Kokoh 🛡️`;
    valueDialogue = `Lebih hemat jangka panjang karena awet dipakai rutin.`;
    valueVisual = `Tunjukkan produk utuh dan siap digunakan kapan saja`;
    valueOverlay = `Pilihan Hemat 💯`;
    ctaDialogue = `Cek detail variannya sekarang di keranjang bawah video ini ya!`;
    ctaVisual = `Tunjuk ke keranjang bawah video dengan senyum meyakinkan`;
    ctaOverlay = `Cek Keranjang Bawah ⬇️`;
  } else if (lowerAngle.includes('unboxing') || lowerAngle.includes('asmr') || lowerAngle.includes('buka kemasan')) {
    hookDialogue = `Yuk unboxing ${pName} yang lagi banyak dicari ini—first impression-nya solid banget!`;
    hookVisual = `Close-up tangan membuka kemasan produk secara perlahan dan estetik`;
    hookOverlay = `Unboxing Time 📦`;
    hookStrategy = 'Sensory tactile unboxing hook';
    problemDialogue = `Biasanya barang sejenis suka terasa ringkih pas dipegang dan bikin ragu pas ${pain}.`;
    problemVisual = `Tunjukkan detail kemasan dalam dan kelengkapan unit`;
    problemOverlay = `Kemasan Rapi Banget 🛡️`;
    demoDialogue = `Pas pegang ${pName}, feel-nya mantap! Ada ${feature} yang presisi buat bantu ${benefit}.`;
    demoVisual = `Kamera menyorot tekstur bodi dan pengujian pertama`;
    demoOverlay = `Detail Presisi ✨`;
    valueDialogue = `Dari kemasan sampai fungsinya beneran niat. Nyaman dipakai sejak hari pertama.`;
    valueVisual = `Tunjukkan produk berdiri kokoh dan siap digunakan`;
    valueOverlay = `Puas Sejak Unboxing ⭐`;
    ctaDialogue = `Langsung cek kelengkapan variannya di keranjang kiri bawah ya!`;
    ctaVisual = `Arahkan jempol ke sudut kiri bawah layar`;
    ctaOverlay = `Cek di Keranjang Bawah ⬇️`;
  } else if (lowerAngle.includes('educational') || lowerAngle.includes('tutorial') || lowerAngle.includes('how-to')) {
    hookDialogue = `Trik simpel biar ${benefit} jadi lebih cepat tanpa repot—save dulu videonya!`;
    hookVisual = `Jari menunjukkan angka 1, 2, 3 di samping ${pName}`;
    hookOverlay = `Tutorial Kilat ⏱️`;
    hookStrategy = 'Action-oriented educational hook';
    problemDialogue = `Gak perlu lagi bingung sendiri pas berhadapan sama ${pain}.`;
    problemVisual = `Geleng kepala singkat lalu tersenyum siap memberi tips`;
    problemOverlay = `Bebas Ribet 💆`;
    demoDialogue = `Cukup pakai ${pName}. Karena ada ${feature}, tinggal pakai dan langsung ${benefit}.`;
    demoVisual = `Peragakan langkah pemakaian secara cepat dan lugas`;
    demoOverlay = `Langkah Praktis 👌`;
    valueDialogue = `Bahkan pemula sekalipun langsung bisa pakai tanpa perlu adaptasi lama.`;
    valueVisual = `Hasil akhir demonstrasi yang rapi`;
    valueOverlay = `Super Praktis! ⭐`;
    ctaDialogue = `Langsung praktikkan trik ini, cek detail produk di keranjang kiri bawah!`;
    ctaVisual = `Tunjuk mantap ke keranjang bawah video ini`;
    ctaOverlay = `Cek Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('skeptic') || lowerAngle.includes('ragu') || lowerAngle.includes('regret')) {
    hookDialogue = `Awalnya aku kira ${pName} ini biasa aja, tapi setelah dipakai rutin... ternyata kepakai banget!`;
    hookVisual = `Ekspresi mengangguk kagum sambil memegang ${pName}`;
    hookOverlay = `Awalnya Ragu 😅`;
    hookStrategy = 'Skepticism reversal trust-building hook';
    problemDialogue = `Dulu aku ragu apa beneran bisa ngatasin masalah ${pain} tanpa kendala.`;
    problemVisual = `Tatap kamera berbicara dengan nada jujur dan natural`;
    problemOverlay = `Ekspektasi vs Realita 💭`;
    demoDialogue = `Ternyata performa ${feature}-nya beneran ngebantu buat ${benefit} tiap hari.`;
    demoVisual = `Tunjukkan bukti pemakaian langsung di depan kamera`;
    demoOverlay = `Performa Memuaskan ⚡`;
    valueDialogue = `Kualitasnya sendiri yang bikin aku betah pakai terus setiap hari.`;
    valueVisual = `Pose tersenyum puas menunjukkan produk`;
    valueOverlay = `Terbukti Nyaman! 💯`;
    ctaDialogue = `Biar kamu gak penasaran lagi, langsung cek detailnya di keranjang kiri bawah!`;
    ctaVisual = `Arahkan gestur tangan ke sudut kiri bawah layar`;
    ctaOverlay = `Cek Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('routine') || lowerAngle.includes('pov') || lowerAngle.includes('day in')) {
    hookDialogue = `POV: Satu barang ringkas yang sukses bikin rutinitas ${persona} jadi jauh lebih lancar!`;
    hookVisual = `Angle POV memperlihatkan suasana meja/aktivitas harian bersama ${pName}`;
    hookOverlay = `POV Rutinitas Lancar ☀️`;
    hookStrategy = 'Day-in-the-life POV immersion hook';
    problemDialogue = `Sebelum ada ini, aktivitas sering terhambat gara-gara ${pain}.`;
    problemVisual = `Perlihatkan momen sebelum menggunakan produk saat rutinitas`;
    problemOverlay = `Dulu Sering Terhambat ☕`;
    demoDialogue = `Sekarang tinggal andalkan ${pName}. Fitur ${feature}-nya bantu bikin ${benefit} mengalir mulus.`;
    demoVisual = `Gerakan tangan lincah mengoperasikan produk saat beraktivitas`;
    demoOverlay = `Aktivitas Mengalir ✨`;
    valueDialogue = `Teman harian yang bikin urusan beres dengan lebih tenang dan rapi.`;
    valueVisual = `Suasana rapi dan nyaman bersama produk`;
    valueOverlay = `Lebih Fokus 🎯`;
    ctaDialogue = `Upgrade rutinitasmu sekarang, klik keranjang di kiri bawah ya!`;
    ctaVisual = `Tunjuk santai ke arah keranjang kiri bawah`;
    ctaOverlay = `Cek Keranjang Bawah ⬇️`;
  } else if (lowerAngle.includes('secret') || lowerAngle.includes('hack') || lowerAngle.includes('behind')) {
    hookDialogue = `Spill trik praktis yang sering diremehkan buat ngatasin masalah ${pain}!`;
    hookVisual = `Kamera zoom perlahan ke detail unggulan ${pName}`;
    hookOverlay = `Trik Praktis 🤫`;
    hookStrategy = 'Curiosity loop life-hack hook';
    problemDialogue = `Banyak orang belum ngeh trik simpel ini sehingga masih capek sendiri.`;
    problemVisual = `Tatap kamera seolah membagikan tips penting`;
    problemOverlay = `Tips Jarang Disadari ⚡`;
    demoDialogue = `Kuncinya ada di ${pName}. Fitur ${feature}-nya bikin ${benefit} jauh lebih santai.`;
    demoVisual = `Sorot bagian fungsional dan cara pakai efektif produk`;
    demoOverlay = `Shortcut Harian 🚀`;
    valueDialogue = `Solusi cerdas buat kamu yang ingin serba cepat dan efisien.`;
    valueVisual = `Ekspresi puas memperlihatkan keutuhan produk`;
    valueOverlay = `Hack Terbaik 💡`;
    ctaDialogue = `Cobain trik ini sekarang juga, cek detailnya di keranjang kiri bawah ya!`;
    ctaVisual = `Arahkan tangan ke keranjang bawah video ini`;
    ctaOverlay = `Klik Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('gift') || lowerAngle.includes('kado') || lowerAngle.includes('hadiah')) {
    hookDialogue = `Lagi cari kado berguna yang pasti kepakai harian dan bikin penerimanya senang? Ini opsinya!`;
    hookVisual = `Tunjukkan ${pName} dalam pose presentasi rapi di depan kamera`;
    hookOverlay = `Ide Kado Berguna 🎁`;
    hookStrategy = 'Thoughtful gift utility hook';
    problemDialogue = `Sering bingung mau kasih hadiah apa yang beneran kepakai buat atasi ${pain}.`;
    problemVisual = `Ekspresi memikirkan pilihan kado yang tepat`;
    problemOverlay = `Biar Gak Mubazir ✨`;
    demoDialogue = `${pName} ini pas banget. Ada ${feature} yang langsung bantu ${benefit} setiap hari.`;
    demoVisual = `Perlihatkan kemasan rapi dan tampilan fisik produk`;
    demoOverlay = `Kepakai Harian 👍`;
    valueDialogue = `Hadiah fungsional yang berkesan dan benar-benar bermanfaat.`;
    valueVisual = `Pose tersenyum ramah memegang produk`;
    valueOverlay = `Kado Berkesan ❤️`;
    ctaDialogue = `Pilih variannya sekarang lewat keranjang kiri bawah video ini ya!`;
    ctaVisual = `Tunjuk ramah ke keranjang kiri bawah`;
    ctaOverlay = `Cek Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('testing') || lowerAngle.includes('uji tren') || lowerAngle.includes('viral')) {
    hookDialogue = `Lagi ramai banget dibahas, emang bener ${pName} se-oke itu? Yuk kita tes langsung!`;
    hookVisual = `Pegang ${pName} di depan kamera dengan ekspresi penasaran dan siap menguji`;
    hookOverlay = `Tes Produk Viral 🔍`;
    hookStrategy = 'Trend verification curiosity hook';
    problemDialogue = `Banyak barang viral yang kelihatan bagus di foto doang, tapi pas dipakai untuk ${pain} ternyata biasa aja.`;
    problemVisual = `Tunjukkan kondisi sebelum pengujian secara jujur`;
    problemOverlay = `Buktikan Sendiri! 🧪`;
    demoDialogue = `Saat diuji langsung, ${feature}-nya beneran kerja dan langsung bantu ${benefit}.`;
    demoVisual = `Demonstrasi pengujian fungsi utama secara real-time di kamera`;
    demoOverlay = `Hasil Uji Nyata ⚡`;
    valueDialogue = `Kesimpulannya bukan cuma ikut-ikutan tren, memang fungsional dan kepakai tiap hari.`;
    valueVisual = `Anggukkan kepala puas sambil menunjukkan detail hasil pemakaian`;
    valueOverlay = `Lulus Uji! ✅`;
    ctaDialogue = `Kalau penasaran mau cek variannya, langsung tap keranjang kiri bawah video ini ya!`;
    ctaVisual = `Arahkan jari ke ikon keranjang di sudut kiri bawah`;
    ctaOverlay = `Cek Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('stress') || lowerAngle.includes('ketahanan')) {
    hookDialogue = `Seberapa kuat sih ${pName} ini kalau dipakai harian? Kita tes ketahanannya sekarang!`;
    hookVisual = `Close-up menguji kekuatan fisik/material ${pName} secara aman di depan kamera`;
    hookOverlay = `Uji Ketahanan 🛡️`;
    hookStrategy = 'Durability stress-test proof hook';
    problemDialogue = `Barang biasa sering cepat kendur, aus, atau rusak saat sering dipakai buat ${pain}.`;
    problemVisual = `Perbandingan cepat dengan kondisi pemakaian intens sehari-hari`;
    problemOverlay = `Anti Ringkih! 💪`;
    demoDialogue = `Lihat bagian ${feature} pada ${pName} ini—tetap stabil saat dites dan konsisten bantu ${benefit}.`;
    demoVisual = `Shot dekat memperlihatkan material kokoh dan stabil saat bekerja`;
    demoOverlay = `Material Kokoh ✨`;
    valueDialogue = `Nyaman dipakai rutin tanpa khawatir gampang rusak di tengah aktivitas.`;
    valueVisual = `Tampilkan produk utuh setelah dites tanpa kendala`;
    valueOverlay = `Tahan Lama! 👍`;
    ctaDialogue = `Cek detail spesifikasi dan variannya langsung di keranjang kiri bawah ya!`;
    ctaVisual = `Tunjuk ke sudut kiri bawah layar dengan mantap`;
    ctaOverlay = `Cek Keranjang Bawah ⬇️`;
  } else if (lowerAngle.includes('head-to-head') || lowerAngle.includes('adu keunggulan') || lowerAngle.includes('comparison')) {
    hookDialogue = `Masih pakai cara konvensional pas ${pain}? Coba bandingin bedanya sama ${pName} ini!`;
    hookVisual = `Split frame atau pegang opsi lama vs ${pName} secara berdampingan`;
    hookOverlay = `Adu Keunggulan ⚖️`;
    hookStrategy = 'Side-by-side objective comparison hook';
    problemDialogue = `Kalau masih mengandalkan cara biasa, hasilnya sering kurang rapi dan bikin ${pain} berulang.`;
    problemVisual = `Tunjukkan keterbatasan metode konvensional secara singkat`;
    problemOverlay = `Beda Efisiensi ⚡`;
    demoDialogue = `Sedangkan ${pName} dibekali ${feature}, jadi proses ${benefit} terasa jauh lebih praktis.`;
    demoVisual = `Demonstrasikan penggunaan ${pName} secara langsung dan ringkas`;
    demoOverlay = `Lebih Praktis ✅`;
    valueDialogue = `Buat pemakaian rutin, selisih kenyamanannya beneran kerasa setiap hari.`;
    valueVisual = `Perlihatkan hasil akhir yang lebih rapi di depan kamera`;
    valueOverlay = `Upgrade Pilihan! 💯`;
    ctaDialogue = `Kalau mau beralih ke opsi yang lebih rapi, cek variannya di keranjang kiri bawah!`;
    ctaVisual = `Mengarahkan tangan ke keranjang kiri bawah video`;
    ctaOverlay = `Cek Keranjang Kiri Bawah ⬇️`;
  } else if (lowerAngle.includes('social proof') || lowerAngle.includes('ulasan')) {
    hookDialogue = `Penasaran kenapa banyak yang bahas ${pName} ini? Ternyata detail ini yang bikin puas!`;
    hookVisual = `Tunjukkan ${pName} di tangan dengan pencahayaan terang dan fokus ke detail fisik`;
    hookOverlay = `Kenapa Banyak Dicari? 💬`;
    hookStrategy = 'Social-curiosity objective validation hook';
    problemDialogue = `Banyak orang cari barang yang beneran solutif buat ${pain}, bukan sekadar tampilan luar.`;
    problemVisual = `Ekspresi relatable saat memeriksa kelengkapan barang`;
    problemOverlay = `Fokus Kualitas 🔍`;
    demoDialogue = `Pas dicek langsung, bagian ${feature}-nya rapi dan fungsional banget untuk bantu ${benefit}.`;
    demoVisual = `Close-up fitur utama saat digunakan dengan jelas`;
    demoOverlay = `Detail Fungsional ✨`;
    valueDialogue = `Wajar sih kalau cocok buat dipakai harian karena memang praktis dari awal pemakaian.`;
    valueVisual = `Pose ramah menunjukkan produk siap pakai`;
    valueOverlay = `Layak Dicoba! 👍`;
    ctaDialogue = `Cek info lengkap dan pilihan variannya lewat keranjang kiri bawah ya!`;
    ctaVisual = `Tunjuk santai ke arah keranjang bawah video`;
    ctaOverlay = `Cek Keranjang Bawah ⬇️`;
  } else if (lowerAngle.includes('emergency') || lowerAngle.includes('mendesak') || lowerAngle.includes('darurat')) {
    hookDialogue = `Lagi buru-buru tapi malah kena masalah ${pain}? Untung ada ${pName} penyelamat ini!`;
    hookVisual = `Gestur cepat mengambil ${pName} di situasi mendadak`;
    hookOverlay = `Penyelamat Saat Genting ⚡`;
    hookStrategy = 'Urgent situation quick-fix hook';
    problemDialogue = `Pas lagi mepet waktu, masalah kecil kayak ${pain} bisa bikin rencana berantakan.`;
    problemVisual = `Ekspresi panik ringan melihat situasi sebelum ditangani`;
    problemOverlay = `Situasi Mepet! ⏱️`;
    demoDialogue = `Tinggal keluarkan ${pName}. Berkat ${feature}, urusan ${benefit} langsung beres dalam hitungan momen.`;
    demoVisual = `Demonstrasi cepat cara pakai produk sampai beres`;
    demoOverlay = `Beres Seketika! ✅`;
    valueDialogue = `Ringkas dibawa ke mana-mana, wajib siap sedia buat kondisi tak terduga.`;
    valueVisual = `Masukkan atau letakkan ${pName} di tas/meja kerja`;
    valueOverlay = `Wajib Sedia! 🛡️`;
    ctaDialogue = `Sedia sebelum butuh! Langsung cek variannya di keranjang kiri bawah sekarang ya.`;
    ctaVisual = `Arahkan telunjuk ke keranjang kiri bawah`;
    ctaOverlay = `Cek Keranjang Kiri Bawah ⬇️`;
  } else {
    hookDialogue = `Sering kesel tiap kali ${pain}? Tonton video ini sebentar biar ketemu jalan keluarnya!`;
    hookVisual = `Tunjukkan ${pName} langsung di depan kamera dengan pencahayaan terang`;
    hookOverlay = `Solusi Praktis 🛑`;
    hookStrategy = 'Pattern interrupt problem-agitation hook';
    problemDialogue = `Banyak dari kita yang ngalamin hal ini setiap hari, padahal solusinya gak perlu ribet.`;
    problemVisual = `Perlihatkan ekspresi relate terhadap masalah sehari-hari`;
    problemOverlay = `Pernah Ngalamin? 😩`;
    demoDialogue = `Kenalin ${pName}! Keunggulannya punya ${feature}, bikin ${benefit} jauh lebih mudah.`;
    demoVisual = `Close-up detail ${pName}, demokan fitur ${feature}`;
    demoOverlay = `${feature} ✨`;
    valueDialogue = `Desainnya ringkas, nyaman dipakai rutin, dan bantu hemat waktu kerja.`;
    valueVisual = `Perlihatkan keutuhan produk dan hasil pemakaian praktis`;
    valueOverlay = `Rekomendasi Tepat! 👍`;
    ctaDialogue = `Langsung cek detail variasi dan amankan di keranjang kiri bawah sekarang ya!`;
    ctaVisual = `Tunjuk gestur jari ke arah keranjang di sudut kiri bawah layar`;
    ctaOverlay = `Cek Keranjang Kiri Bawah ⬇️`;
  }

  const buildSegmentsForStructure = () => {
    const segs = timedSegments;

    if (structureId === 'fashion_transformation_demo') {
      return [
        {
          timeRange: segs[0]?.timeRange || '0-4 detik',
          segmentName: segs[0]?.segmentName || 'HOOK + IDENTITY',
          visualDirection: hookVisual,
          spokenDialogue: `${hookDialogue} Buat ${persona} yang pengin tampil makin rapi dan percaya diri.`,
          overlayText: hookOverlay,
          strategyNote: hookStrategy,
        },
        {
          timeRange: segs[1]?.timeRange || '4-9 detik',
          segmentName: segs[1]?.segmentName || 'PRODUCT REVEAL + CURIOSITY',
          visualDirection: `Reveal ${pName} secara natural dan sorot detail tampilannya dari dekat`,
          spokenDialogue: `Kenalin ${pName}, detail potongan dan tampilannya ini yang sering bikin orang langsung notice.`,
          overlayText: `Detail ${pName}`,
          strategyNote: segs[1]?.spec.purpose || 'Product reveal & curiosity',
        },
        {
          timeRange: segs[2]?.timeRange || '9-19 detik',
          segmentName: segs[2]?.segmentName || 'FEATURE DEMONSTRATION',
          visualDirection: demoVisual,
          spokenDialogue: `Lihat langsung keunggulannya: pertama ada ${feature}, lanjut ${feature2}, dan detail ${feature3} yang rapi banget pas dipakai.`,
          overlayText: demoOverlay,
          strategyNote: segs[2]?.spec.purpose || 'Visual demo of 2–3 features',
        },
        {
          timeRange: segs[3]?.timeRange || '19-25 detik',
          segmentName: segs[3]?.segmentName || 'BENEFIT + STYLE PAYOFF',
          visualDirection: valueVisual,
          spokenDialogue: `Hasilnya gak cuma ${benefit}, tapi bikin look kamu langsung naik level dan tetap nyaman dipakai harian.`,
          overlayText: valueOverlay,
          strategyNote: segs[3]?.spec.purpose || 'Style payoff & benefit',
        },
        {
          timeRange: segs[4]?.timeRange || '25-30 detik',
          segmentName: segs[4]?.segmentName || 'CTA',
          visualDirection: ctaVisual,
          spokenDialogue: ctaDialogue,
          overlayText: ctaOverlay,
          strategyNote: 'Neutral multi-platform CTA',
        },
      ];
    }

    if (structureId === 'pas_aida_compact') {
      return [
        {
          timeRange: segs[0]?.timeRange || '0-7 detik',
          segmentName: segs[0]?.segmentName || 'HOOK + PROBLEM + AGITATE',
          visualDirection: `${hookVisual}; lanjut tunjukkan situasi masalah`,
          spokenDialogue: `${hookDialogue} ${problemDialogue}`,
          overlayText: problemOverlay,
          strategyNote: hookStrategy,
        },
        {
          timeRange: segs[1]?.timeRange || '7-18 detik',
          segmentName: segs[1]?.segmentName || 'PRODUCT SOLUTION + DEMONSTRATION',
          visualDirection: demoVisual,
          spokenDialogue: `Solusinya pakai ${pName}. ${demoDialogue}`,
          overlayText: demoOverlay,
          strategyNote: segs[1]?.spec.purpose || 'Product solution & demonstration',
        },
        {
          timeRange: segs[2]?.timeRange || '18-26 detik',
          segmentName: segs[2]?.segmentName || 'BENEFIT + DESIRE',
          visualDirection: valueVisual,
          spokenDialogue: `${valueDialogue} Beneran ngebantu buat ${benefit} tanpa ribet.`,
          overlayText: valueOverlay,
          strategyNote: segs[2]?.spec.purpose || 'Benefit & desire',
        },
        {
          timeRange: segs[3]?.timeRange || '26-30 detik',
          segmentName: segs[3]?.segmentName || 'CTA',
          visualDirection: ctaVisual,
          spokenDialogue: ctaDialogue,
          overlayText: ctaOverlay,
          strategyNote: 'Neutral multi-platform CTA',
        },
      ];
    }

    if (structureId === 'curiosity_product_reveal') {
      return [
        {
          timeRange: segs[0]?.timeRange || '0-6 detik',
          segmentName: segs[0]?.segmentName || 'HOOK + TEASER',
          visualDirection: `Shot teaser sebagian detail ${pName} yang bikin penasaran`,
          spokenDialogue: `${hookDialogue} Banyak yang belum ngeh detail kecil di ${pName} ini, padahal ini kuncinya.`,
          overlayText: 'Rahasia Detail Produk 👀',
          strategyNote: hookStrategy,
        },
        {
          timeRange: segs[1]?.timeRange || '6-17 detik',
          segmentName: segs[1]?.segmentName || 'PRODUCT REVEAL + DEMONSTRATION',
          visualDirection: demoVisual,
          spokenDialogue: `Ini dia ${pName}. Begitu dilihat lebih dekat, ada ${feature} plus ${feature2} yang kerjaannya rapi banget.`,
          overlayText: demoOverlay,
          strategyNote: segs[1]?.spec.purpose || 'Gradual product reveal & demo',
        },
        {
          timeRange: segs[2]?.timeRange || '17-26 detik',
          segmentName: segs[2]?.segmentName || 'PAYOFF + BENEFIT',
          visualDirection: valueVisual,
          spokenDialogue: `Nah, itulah kenapa hasilnya langsung kerasa: bisa ${benefit} dan ${valueDialogue}`,
          overlayText: valueOverlay,
          strategyNote: segs[2]?.spec.purpose || 'Curiosity payoff & benefit',
        },
        {
          timeRange: segs[3]?.timeRange || '26-30 detik',
          segmentName: segs[3]?.segmentName || 'CTA',
          visualDirection: ctaVisual,
          spokenDialogue: ctaDialogue,
          overlayText: ctaOverlay,
          strategyNote: 'Neutral multi-platform CTA',
        },
      ];
    }

    if (structureId === 'three_reasons_proof') {
      return [
        {
          timeRange: segs[0]?.timeRange || '0-5 detik',
          segmentName: segs[0]?.segmentName || 'HOOK + PROMISE',
          visualDirection: `Tunjukkan gestur 3 jari sambil memegang ${pName}`,
          spokenDialogue: `Ini 3 alasan kenapa ${pName} layak kamu pertimbangkan sebelum check out produk lain!`,
          overlayText: '3 Alasan Wajib Tahu ☝️',
          strategyNote: hookStrategy,
        },
        {
          timeRange: segs[1]?.timeRange || '5-19 detik',
          segmentName: segs[1]?.segmentName || 'THREE FEATURES + DEMONSTRATION',
          visualDirection: `Tiga klip berurutan membuktikan 3 detail keunggulan ${pName}`,
          spokenDialogue: `Pertama, ada ${feature}. Kedua, dilengkapi ${feature2}. Ketiga, ${feature3} yang langsung kelihatan buktinya pas dipakai.`,
          overlayText: 'Alasan 1 • 2 • 3 ✅',
          strategyNote: segs[1]?.spec.purpose || 'Three sequential features with visual proof',
        },
        {
          timeRange: segs[2]?.timeRange || '19-26 detik',
          segmentName: segs[2]?.segmentName || 'BENEFIT + SUMMARY',
          visualDirection: valueVisual,
          spokenDialogue: `Kombinasi ketiganya bikin kamu bisa ${benefit} lebih praktis setiap hari.`,
          overlayText: valueOverlay,
          strategyNote: segs[2]?.spec.purpose || 'Benefit summary',
        },
        {
          timeRange: segs[3]?.timeRange || '26-30 detik',
          segmentName: segs[3]?.segmentName || 'CTA',
          visualDirection: ctaVisual,
          spokenDialogue: ctaDialogue,
          overlayText: ctaOverlay,
          strategyNote: 'Neutral multi-platform CTA',
        },
      ];
    }

    // before_after_bridge_demo
    return [
      {
        timeRange: segs[0]?.timeRange || '0-6 detik',
        segmentName: segs[0]?.segmentName || 'HOOK + BEFORE',
        visualDirection: problemVisual,
        spokenDialogue: `${hookDialogue} Sebelumnya sering banget terganggu gara-gara ${pain}.`,
        overlayText: 'Kondisi Awal (Before)',
        strategyNote: hookStrategy,
      },
      {
        timeRange: segs[1]?.timeRange || '6-13 detik',
        segmentName: segs[1]?.segmentName || 'AFTER + PRODUCT REVEAL',
        visualDirection: `Transisi rapi memperlihatkan hasil sesudah memakai ${pName}`,
        spokenDialogue: `Setelah ganti ke ${pName}, bedanya langsung kelihatan lebih rapi dan nyaman buat ${benefit}.`,
        overlayText: 'Hasil Nyata (After) ✨',
        strategyNote: segs[1]?.spec.purpose || 'After transformation & product reveal',
      },
      {
        timeRange: segs[2]?.timeRange || '13-24 detik',
        segmentName: segs[2]?.segmentName || 'BRIDGE + DEMONSTRATION',
        visualDirection: demoVisual,
        spokenDialogue: `Rahasianya ada di ${feature} yang jadi jembatan perubahan tadi—tinggal pakai seperti ini dan hasilnya langsung konsisten.`,
        overlayText: demoOverlay,
        strategyNote: segs[2]?.spec.purpose || 'Bridge explanation & feature demo',
      },
      {
        timeRange: segs[3]?.timeRange || '24-30 detik',
        segmentName: segs[3]?.segmentName || 'DESIRE + CTA',
        visualDirection: ctaVisual,
        spokenDialogue: `Biar kamu juga ngerasain hasil yang sama setiap hari, ${ctaDialogue}`,
        overlayText: ctaOverlay,
        strategyNote: 'Desire reinforcement & neutral CTA',
      },
    ];
  };

  const segments = buildSegmentsForStructure();

  const voiceoverOnly = segments
    .map((s) => (s.spokenDialogue || '').trim())
    .filter(Boolean)
    .join('\n\n');
  const words = countWords(voiceoverOnly);

  return {
    id: `script-${Date.now()}-${index}`,
    title: `Konsep #${index}: ${angle}`,
    angle,
    scriptStructure: structureId,
    persona,
    differentiator: `Pendekatan unik berbasis angle ${angle}`,
    hookType: config.hookType || 'Auto',
    triggers: ['Pattern Interrupt', 'Relatable Context', 'Direct Solution', 'Neutral CTA'],
    estimatedDurationSeconds: config.durationSeconds,
    spokenWordCount: words,
    durationStatus: evaluateDurationStatus(words, config.durationSeconds).status,
    segments,
    voiceoverOnly,
    qualityChecklist: [
      'Hook 3 detik pertama',
      'Fakta produk akurat',
      'Safe zone overlay',
      `Target kata ${targetWords.min}-${targetWords.max} kata`,
    ],
    warnings: [],
  };
}

/**
 * Concise, zero-redundancy batch user prompt (pairs with STATIC_AFFILIATE_SYSTEM_PROMPT).
 */
export function buildBatchUserPrompt(params: {
  productBrief: ProductBrief;
  config: GenerationConfig;
  batchNumber: number;
  startIndex: number;
  endIndex: number;
  batchCount: number;
  assignedAngles: string[];
  targetWords: { min: number; max: number };
}): string {
  const {
    productBrief,
    config,
    batchNumber,
    startIndex,
    endIndex,
    batchCount,
    assignedAngles,
    targetWords,
  } = params;

  const safeFeatures =
    productBrief.features?.length > 0
      ? productBrief.features.join(', ')
      : ((productBrief as any).keyFeatures?.join?.(', ') || 'Sesuai deskripsi');

  const safeBenefits =
    productBrief.benefits?.length > 0 ? productBrief.benefits.join(', ') : 'Sesuai deskripsi';

  const safePainPoints =
    productBrief.painPoints?.length > 0
      ? productBrief.painPoints.join(', ')
      : ((productBrief as any).targetAudiencePainPoints?.join?.(', ') ||
          'Kebutuhan fungsional sehari-hari');

  const safeRestrictions =
    productBrief.restrictions?.length > 0
      ? productBrief.restrictions.join(', ')
      : 'Hindari overclaim medis tanpa izin';

  const {
    meta: structureMeta,
    structureBlockText,
    exampleSegmentsJson,
  } = buildStructurePromptInstructions(config.scriptStructure, config.durationSeconds);

  const formattedSegmentsBlock = exampleSegmentsJson
    .map(
      (seg) =>
        `      { "timeRange": ${JSON.stringify(seg.timeRange)}, "segmentName": ${JSON.stringify(seg.segmentName)}, "visualDirection": ${JSON.stringify(seg.visualDirection)}, "spokenDialogue": ${JSON.stringify(seg.spokenDialogue)}, "overlayText": ${JSON.stringify(seg.overlayText)} }`
    )
    .join(',\n');

  const optionalProductFacts = [
    productBrief.currentPrice || (productBrief as any).priceRange
      ? `Harga: ${productBrief.currentPrice || (productBrief as any).priceRange}`
      : 'Harga: Tidak ada (jangan mengarang harga)',
    productBrief.referencePrice ? `Pembanding: ${productBrief.referencePrice}` : '',
    productBrief.promoDetails ? `Promo: ${productBrief.promoDetails}` : '',
    productBrief.stockOrDeadline ? `Stok/Deadline: ${productBrief.stockOrDeadline}` : '',
    productBrief.socialProof ? `Social Proof: ${productBrief.socialProof}` : '',
    productBrief.creatorExperience ? `Pengalaman Kreator: ${productBrief.creatorExperience}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  return `TUGAS BATCH #${batchNumber}: Buat TEPAT ${batchCount} KONSEP SKRIP AFFILIATE SIAP REKAM (Konsep #${startIndex}–#${endIndex}).

DATA PRODUK:
- Nama: ${productBrief.name} (${productBrief.category})
- Ringkasan: ${productBrief.description}
- Fitur: ${safeFeatures}
- Manfaat: ${safeBenefits}
- Target: ${productBrief.audience || (productBrief as any).targetAudience || 'Pengguna umum'} | Pain Points: ${safePainPoints}
- Fakta Tambahan: ${optionalProductFacts}
- Batasan: ${safeRestrictions}

KONFIGURASI:
- Struktur Skrip Terpilih: ${structureMeta.name} (${structureMeta.segments.length} segmen wajib)
- Durasi: ${config.durationSeconds} detik (${targetWords.min}–${targetWords.max} kata total dialog) | Gaya: ${config.style} | Persona: ${config.audiencePersona}
- Demo: ${config.demoMethod} | CTA: ${config.ctaType} | Intensitas: ${config.sellingIntensity} | Pronoun: ${config.pronouns}
- Price Anchoring: ${config.priceAnchoringEnabled && productBrief.currentPrice ? 'Aktif' : 'Nonaktif'} | Tambahan: ${config.extraInstructions || '-'}

${structureBlockText}

PENUGASAN KONSEP BATCH INI (Wajib beda hook pembuka, skenario dialog, & B-roll, NAMUN WAJIB seragam memakai struktur "${structureMeta.name}"):
${assignedAngles
  .map((ang, i) => {
    const idx = startIndex + i;
    const hookStyle = HOOK_VARIATIONS[i % HOOK_VARIATIONS.length];
    return `* Konsep #${idx} (id: "skrip-${idx}"): Angle "${ang}" | Gaya Hook: "${hookStyle}"`;
  })
  .join('\n')}

OUTPUT JSON ARRAY MURNI (${batchCount} objek, tiap objek wajib "scriptStructure": "${structureMeta.id}" dan ${structureMeta.segments.length} segmen sesuai urutan di atas):
[
  {
    "id": "skrip-${startIndex}",
    "title": "Konsep #${startIndex}: Judul Singkat",
    "angle": "${assignedAngles[0] || 'Problem-Solution'}",
    "scriptStructure": "${structureMeta.id}",
    "persona": "${config.audiencePersona}",
    "differentiator": "Pembeda spesifik konsep ini",
    "hookType": "${config.hookType}",
    "segments": [
${formattedSegmentsBlock}
    ]
  }
]`;
}

export function buildRefineScriptPrompt(params: {
  script: ScriptItem;
  productBrief: ProductBrief;
  config: GenerationConfig;
  refinementType: string;
  customInstruction?: string;
}): string {
  const { script, productBrief, config, refinementType, customInstruction } = params;
  const targetWords = getTargetWordsForDuration(config.durationSeconds);

  let refinementPrompt = '';
  switch (refinementType) {
    case 'hook_stronger':
      refinementPrompt =
        'Buat Hook 3 detik pertama jauh lebih menghentak, scroll-stopping, dan memicu rasa penasaran tanpa overclaim.';
      break;
    case 'more_natural':
      refinementPrompt =
        'Ubah gaya bahasa dialog agar lebih santai, mengalir seperti obrolan teman akrab, hapus kesan kaku atau bahasa brosur.';
      break;
    case 'softer_selling':
      refinementPrompt =
        'Ubah pendekatan menjadi soft-selling, tonjolkan cerita dan nilai kegunaan sehari-hari, kurangi desakan jualan langsung.';
      break;
    case 'more_concise':
      refinementPrompt = `Persingkat dialog agar lebih padat, hapus kata mubazir, pastikan tepat di batas ${targetWords.min}–${targetWords.max} kata.`;
      break;
    case 'clearer_cta':
      refinementPrompt =
        'Buat Call to Action (CTA) lebih jelas dan netral ("keranjang kiri bawah" / "keranjang bawah video ini"), tanpa urgensi palsu.';
      break;
    case 'change_angle':
      refinementPrompt =
        'Ganti angle dan konsep penyampaian menjadi sudut pandang baru yang segar.';
      break;
    case 'custom':
    default:
      refinementPrompt = customInstruction || 'Sempurnakan skrip ini agar lebih engaging dan siap rekam.';
      break;
  }

  const activeStructureId = resolveScriptStructureId(
    script.scriptStructure || config.scriptStructure
  );
  const structureMeta = getScriptStructureMeta(activeStructureId);

  return `Perbaiki skrip affiliate multi-platform berikut sesuai instruksi tanpa mengubah fakta produk, melanggar netralitas CTA, maupun mengubah struktur skrip yang dipilih.

INSTRUKSI PERBAIKAN: ${refinementPrompt}
STRUKTUR SKRIP WAJIB DIPERTAHANKAN: ${structureMeta.name} (${structureMeta.segments.map((s) => s.segmentName).join(' -> ')})
TARGET KATA: ${targetWords.min}–${targetWords.max} kata (${config.durationSeconds} detik).

DATA PRODUK YANG SAH:
- Nama: ${productBrief.name}
- Fitur: ${productBrief.features.join(', ')}
- Manfaat: ${productBrief.benefits.join(', ')}
- Harga: ${productBrief.currentPrice || 'Tidak ada'}
- Stok/Promo: ${productBrief.stockOrDeadline || 'Tidak ada'}

SKRIP SAAT INI:
${JSON.stringify(script)}

KEMBALIKAN HANYA OBJEK JSON TUNGGAL SCRIPTITEM DENGAN id "${script.id}" dan "scriptStructure": "${structureMeta.id}".`;
}

export function buildRefinedScriptFromRaw(
  rawText: string,
  script: ScriptItem,
  config: GenerationConfig
): ScriptItem {
  const parsed = parseJsonObjectSafe(rawText);
  const rawSegments = Array.isArray(parsed.segments) ? parsed.segments : script.segments;

  const segments = rawSegments.map((seg: any, sIdx: number) => ({
    timeRange: seg.timeRange || script.segments[sIdx]?.timeRange || `${sIdx * 5}-${(sIdx + 1) * 5}s`,
    segmentName: seg.segmentName || script.segments[sIdx]?.segmentName || 'SEGMENT',
    visualDirection: sanitizeCrossPlatformText(seg.visualDirection || ''),
    spokenDialogue: sanitizeCrossPlatformText(seg.spokenDialogue || ''),
    overlayText: sanitizeCrossPlatformText(seg.overlayText || ''),
    strategyNote: seg.strategyNote || '',
  }));

  let rawVoiceover = '';
  if (segments.length > 0) {
    rawVoiceover = segments
      .map((seg: any) => (seg.spokenDialogue || '').trim())
      .filter(Boolean)
      .join('\n\n');
  } else if (parsed.voiceoverOnly && typeof parsed.voiceoverOnly === 'string') {
    rawVoiceover = parsed.voiceoverOnly
      .split(/\n\s*\n+/)
      .map((p: string) => p.trim())
      .filter(Boolean)
      .join('\n\n');
  }

  const compiledVoiceover = sanitizeCrossPlatformText(rawVoiceover);
  const actualWordCount = countWords(compiledVoiceover);
  const evalStatus = evaluateDurationStatus(actualWordCount, config.durationSeconds);

  return {
    id: script.id,
    title: sanitizeCrossPlatformText(parsed.title || script.title),
    angle: parsed.angle || script.angle,
    scriptStructure: resolveScriptStructureId(
      parsed.scriptStructure || script.scriptStructure || config.scriptStructure
    ),
    persona: parsed.persona || script.persona,
    differentiator: parsed.differentiator || script.differentiator,
    hookType: parsed.hookType || script.hookType,
    triggers: Array.isArray(parsed.triggers) ? parsed.triggers : script.triggers,
    estimatedDurationSeconds: config.durationSeconds,
    spokenWordCount: actualWordCount,
    durationStatus: evalStatus.status,
    segments,
    voiceoverOnly: compiledVoiceover,
    qualityChecklist: Array.isArray(parsed.qualityChecklist)
      ? parsed.qualityChecklist.map((q: string) => sanitizeCrossPlatformText(q))
      : script.qualityChecklist,
    warnings: evalStatus.status !== 'ok' ? [evalStatus.message] : [],
  };
}

const OVERLAY_FILLER_OPENERS: RegExp[] = [
  /^(?:apakah\s+(?:kamu|kalian|lo|lu|anda)\s+)/i,
  /^(?:pernah\s+(?:nggak|gak|ga)\s+sih\s+)/i,
  /^(?:buat\s+(?:kamu|kalian|anda)\s+yang\s+)/i,
  /^(?:untuk\s+(?:kamu|kalian|anda)\s+yang\s+)/i,
  /^(?:ini\s+dia\s+)/i,
  /^(?:berikut\s+(?:ini\s+)?)/i,
  /^(?:solusi\s+(?:terbaik\s+)?(?:untuk|buat)\s+)/i,
  /^(?:pilihan\s+(?:terbaik|tepat)\s+(?:untuk|buat)\s+)/i,
  /^(?:rekomendasi\s+(?:untuk|buat)\s+)/i,
  /^(?:ternyata\s+)/i,
];

const OVERLAY_PROMO_PATTERNS: RegExp[] = [
  /\bdengan\s+bahan\s+berkualitas\b/i,
  /\bbahan\s+berkualitas\b/i,
  /\bberkualitas(\s+tinggi)?\b/i,
  /\byang\s+nyaman\s+dan\s+modis\b/i,
  /\bpilihan\s+(?:tepat|terbaik|favorit)\b/i,
  /\bsolusi\s+(?:terbaik|ampuh|mujarab)\b/i,
  /\bproduk\s+(?:terbaik|unggulan|viral)\b/i,
  /\b(?:check\s*out|checkout|keranjang\s+kiri\s+bawah|beli\s+sekarang|wajib\s+punya|miliki\s+sekarang|harga\s+promo|diskon\s+spesial)\b/i,
  /\b100%\s*(?:ampuh|dijamin|asli|terbukti)\b/i,
];

const OVERLAY_PAIN_OR_TRIGGER_WORDS =
  /\b(susah|sulit|ribet|kusut|kucel|sempit|gelap|remang|redup|buram|silau|pusing|lelah|capek|pegal|mahal|boros|sering|masih|terbatas|gampang|cepet|cepat|antri|antre|mager|bocor|gerah|panas|sesak|kebesaran|kekecilan|longgar|kaku|tipis|kasar|melar|luntur|pudar|berat|berantakan|lemot|macet|tumpul|kecil|jumbo|besar|tetap|padahal|kok|kenapa|masalah|kesel|sebel|takut|khawatir|butuh|cari)\b/i;

function stripDecorativeEmojis(text: string): string {
  return text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanOverlayHookCandidate(raw: string): string {
  let text = sanitizeCrossPlatformText(String(raw || ''))
    .replace(/^\s*(?:\d+[.)]|[-•*])\s*/, '')
    .replace(/^["“'‘`]+|["”'’`]+$/g, '')
    .trim();

  text = stripDecorativeEmojis(text);
  // Collapse repeated punctuation like ??? or !!
  text = text.replace(/([?!])\1+/g, '$1').replace(/\s+([?!.,])/g, '$1').trim();

  if (countWords(text) > 6) {
    for (const opener of OVERLAY_FILLER_OPENERS) {
      const stripped = text.replace(opener, '').trim();
      if (countWords(stripped) >= 2 && countWords(stripped) < countWords(text)) {
        text = stripped;
        if (countWords(text) <= 6) break;
      }
    }
  }

  // Capitalize first character cleanly if lowercase after filler removal
  if (text && /^[a-z]/.test(text)) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }

  return text;
}

function enforceMaxOverlayWords(text: string, maxWords = 6): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text;

  // Prefer keeping a complete short clause before comma/dash if it's 2..6 words
  const firstClause = text.split(/[,—–-]|\s+(?:yang|dengan|untuk|karena|supaya|agar)\s+/i)[0]?.trim();
  if (firstClause && countWords(firstClause) >= 2 && countWords(firstClause) <= maxWords) {
    return firstClause.replace(/[.,;:]+$/, '').trim();
  }

  return words.slice(0, maxWords).join(' ').replace(/[.,;:]+$/, '').trim();
}

function scoreOverlayHookCandidate(text: string, originalIndex: number): number {
  const wc = countWords(text);
  if (wc < 2) return -100;

  let score = 0;

  // Word count sweet spot: 2-5 words ideal, 6 acceptable
  if (wc >= 2 && wc <= 5) {
    score += 40;
  } else if (wc === 6) {
    score += 18;
  } else {
    score -= 60;
  }

  // Question / conversational tension hooks
  if (text.endsWith('?')) score += 16;
  if (OVERLAY_PAIN_OR_TRIGGER_WORDS.test(text)) score += 18;
  if (/\d/.test(text)) score += 6; // e.g., "ukuran 50", "3 detik"
  if (/,/.test(text) && wc <= 5) score += 6; // crisp contrast e.g. "Ukuran besar, model terbatas?"

  // Penalize descriptive/promotional copy heavily
  for (const promoPattern of OVERLAY_PROMO_PATTERNS) {
    if (promoPattern.test(text)) {
      score -= 45;
    }
  }
  if (/^(?:produk|pilihan|celana|baju|lampu|tas|sepatu)\s+ini\b/i.test(text)) {
    score -= 25;
  }
  // Penalize neutral period-ending descriptions that lack punch
  if (text.endsWith('.') && !OVERLAY_PAIN_OR_TRIGGER_WORDS.test(text)) {
    score -= 15;
  }

  // Respect AI's ranked order when the candidate is genuinely short & non-promotional
  score += Math.max(0, 5 - originalIndex) * 7;

  return score;
}

export function buildScriptExtrasPrompt(params: {
  script: ScriptItem;
  productBrief?: ProductBrief;
  extraType: ScriptExtraType;
}): string {
  const { script, productBrief, extraType } = params;
  const narrationSummary =
    script.voiceoverOnly?.trim() ||
    (script.segments || []).map((s) => s.spokenDialogue).filter(Boolean).join(' ') ||
    script.title;
  const openingSegment = script.segments?.[0];
  const hookLine = openingSegment?.spokenDialogue || narrationSummary.slice(0, 160);
  const openingVisual = openingSegment?.visualDirection || 'Menampilkan produk secara langsung di awal video';
  const productContext = productBrief?.name
    ? `Produk: ${productBrief.name} (${productBrief.category || 'Umum'}). ${productBrief.description || ''}`
    : '';

  if (extraType === 'overlay') {
    const targetAudience = script.persona || productBrief?.audience || 'Pembeli target';
    const featuresContext = productBrief?.features?.length
      ? productBrief.features.slice(0, 5).join(', ')
      : '-';
    const benefitsContext = productBrief?.benefits?.length
      ? productBrief.benefits.slice(0, 4).join(', ')
      : '-';
    const painPointsContext = productBrief?.painPoints?.length
      ? productBrief.painPoints.slice(0, 5).join('; ')
      : '-';

    return `Kamu adalah ahli retention hook video pendek & psikologi pembeli di Indonesia.
Tugasmu KHUSUS membuat TEKS OVERLAY HOOK (teks layar di 2–3 detik pertama) yang langsung bikin target audiens merasa "Ini gue banget!" atau "Wah, gue butuh ini." dan berhenti scroll.

KONTEKS VIDEO & PRODUK:
- ${productContext || `Judul Skrip: ${script.title}`}
- Karakteristik/Fitur Utama: ${featuresContext}
- Manfaat Utama: ${benefitsContext}
- Target Audiens: ${targetAudience}
- Pain Points / Keresahan Audiens: ${painPointsContext}
- Angle Video: ${script.angle}
- Visual Pembuka Video (3 detik pertama): ${openingVisual}
- Dialog Hook Pembuka: ${hookLine}
- Ringkasan Isi Video: ${narrationSummary}

PROSES WAJIB (JANGAN MEMOTONG KALIMAT PANJANG MENJADI PENDEK!):
1. Pahami dulu akar masalah, rasa kesal, pengalaman nyata, keinginan tersembunyi audiens, serta apa yang terlihat di visual pembuka video.
2. Dari pemahaman itu, ciptakan 5 ALTERNATIF TEKS OVERLAY HOOK dengan 5 PENDEKATAN BERBEDA:
   - Pendekatan 1: Masalah / Keresahan nyata audiens
   - Pendekatan 2: Rasa Kesal / Pengalaman harian yang sering dialami
   - Pendekatan 3: Identitas / Kebutuhan spesifik audiens (ukuran, kondisi, profesi, situasi)
   - Pendekatan 4: Rasa Penasaran / Pernyataan yang berlawanan
   - Pendekatan 5: Keinginan nyata / Ekspektasi hasil yang dicari audiens
3. Pilih dan tempatkan HOOK TERBAIK DI URUTAN PERTAMA (index 0 pada array "hooks").

ATURAN KETAT SETIAP HOOK:
- Panjang IDEAL 2–5 KATA, MAKSIMAL 6 KATA. (Lebih dari 6 kata DILARANG).
- Gunakan bahasa Indonesia sehari-hari yang natural, lugas, tajam, dan mudah dibaca sekilas.
- HINDARI kalimat promosi, deskripsi produk, kata pembuka basa-basi ("Ini dia", "Apakah kamu", "Pilihan tepat"), clickbait, atau klaim berlebihan.
- Wajib relevan dengan karakteristik produk, target audiens, visual pembuka, dan isi video.
- Tanpa tanda kutip pembungkus dan tanpa emoji.

CONTOH KALIBRASI (Produk: Celana formal pria jumbo):
- SALAH (terlalu panjang, deskriptif, promosi — DILARANG):
  * "Celana formal jumbo dengan bahan berkualitas."
  * "Celana pria jumbo yang nyaman dan modis."
  * "Pilihan celana formal untuk pria berbadan besar."
- BENAR (2–5 kata, tajam, menyentuh masalah/kebutuhan — IKUTI GAYA INI):
  * "Susah cari celana jumbo?"
  * "Jumbo gampang kusut?"
  * "Ukuran besar, model terbatas?"
  * "Jumbo tetap slimfit?"
  * "Cari celana ukuran 50?"

Kembalikan JSON valid dengan format PERSIS seperti ini:
{
  "audienceAnalysis": {
    "corePainPoint": "akar masalah/keresahan utama audiens",
    "coreDesire": "keinginan nyata audiens",
    "openingVisualMatch": "keselarasan dengan visual pembuka"
  },
  "hooks": [
    { "approach": "Masalah / Keresahan", "text": "hook terbaik 2-5 kata" },
    { "approach": "Rasa Kesal / Pengalaman Nyata", "text": "hook 2-5 kata" },
    { "approach": "Identitas / Kebutuhan Spesifik", "text": "hook 2-5 kata" },
    { "approach": "Penasaran / Berlawanan", "text": "hook 2-5 kata" },
    { "approach": "Keinginan / Hasil", "text": "hook 2-5 kata" }
  ]
}`;
  }

  return `Kamu adalah social media copywriter untuk TikTok, Instagram Reels, Facebook Reels, dan YouTube Shorts di Indonesia.
Buatkan CAPTION LENGKAP + TAGAR siap posting berdasarkan skrip berikut:
Judul: ${script.title} | Angle: ${script.angle}
Target Audiens: ${script.persona || productBrief?.audience || 'Umum'}
${productContext}
Isi Skrip: ${narrationSummary}

ATURAN:
1. Netral multi-platform (jangan sebut nama 1 platform spesifik; gunakan "keranjang kiri bawah", "kolom komentar", atau "link di bio").
2. Format rapi siap tempel:
   - Baris 1: Hook pembuka singkat yang memicu klik/komentar.
   - Baris 2: 1–2 kalimat singkat manfaat & CTA natural.
   - Baris 3 (dipisah baris kosong): 6–8 tagar (#hashtag) relevan niche + broad discovery.
3. Tanpa kata pengantar atau markdown.

Kembalikan JSON: { "text": "isi caption lengkap beserta tagar" }`;
}

export function postProcessScriptOverlayResult(rawResponseText: string): {
  text: string;
  alternatives: string[];
} {
  const parsed = parseJsonObjectSafe(rawResponseText);
  const rawCandidates: string[] = [];

  if (Array.isArray(parsed?.hooks)) {
    for (const item of parsed.hooks) {
      if (typeof item === 'string') {
        rawCandidates.push(item);
      } else if (item && typeof item === 'object' && typeof item.text === 'string') {
        rawCandidates.push(item.text);
      }
    }
  }

  if (typeof parsed?.text === 'string' && parsed.text.trim()) {
    rawCandidates.push(parsed.text);
  }

  if (rawCandidates.length === 0 && rawResponseText.trim() && !rawResponseText.trim().startsWith('{')) {
    const lines = rawResponseText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    rawCandidates.push(...lines);
  }

  const seenNormalized = new Set<string>();
  const scored: Array<{ text: string; score: number; originalIndex: number }> = [];

  rawCandidates.forEach((raw, idx) => {
    const cleaned = cleanOverlayHookCandidate(raw);
    if (!cleaned) return;
    const bounded = countWords(cleaned) > 6 ? enforceMaxOverlayWords(cleaned, 6) : cleaned;
    const wc = countWords(bounded);
    if (wc < 2 || wc > 6) return;

    const dedupeKey = bounded.toLowerCase().replace(/[?!.,'"]/g, '').replace(/\s+/g, ' ').trim();
    if (!dedupeKey || seenNormalized.has(dedupeKey)) return;
    seenNormalized.add(dedupeKey);

    scored.push({
      text: bounded,
      score: scoreOverlayHookCandidate(bounded, idx),
      originalIndex: idx,
    });
  });

  if (scored.length === 0) {
    throw new Error('Gagal membuat teks overlay hook. Silakan coba kembali.');
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.originalIndex - b.originalIndex;
  });

  const alternatives = scored.slice(0, 5).map((item) => item.text);
  return {
    text: alternatives[0],
    alternatives,
  };
}

export function postProcessScriptExtra(rawResponseText: string, extraType: ScriptExtraType): string {
  if (extraType === 'overlay') {
    return postProcessScriptOverlayResult(rawResponseText).text;
  }

  const parsed = parseJsonObjectSafe(rawResponseText);
  let resultText = typeof parsed?.text === 'string' ? parsed.text.trim() : '';
  if (!resultText && !rawResponseText.trim().startsWith('{')) {
    resultText = rawResponseText.trim();
  }
  if (!resultText) {
    throw new Error('Gagal membuat caption lengkap. Silakan coba kembali.');
  }
  resultText = sanitizeCrossPlatformText(resultText.replace(/^["“]|["”]$/g, '').trim());
  return resultText;
}

export interface ProductExtractionUrlContext {
  platform?: string;
  resolvedUrl?: string;
  extractedProductTitle?: string;
  title?: string;
  author?: string;
  identifiers?: Record<string, string>;
  description?: string;
  jsonLdData?: any;
  textSnippet?: string;
}

export function buildProductExtractionPrompt(params: {
  mode: InputMode;
  textDescription?: string;
  productUrl?: string;
  urlData?: ProductExtractionUrlContext;
  imageCount: number;
}): string {
  const { mode, textDescription, productUrl, urlData, imageCount } = params;
  const sourceTag =
    mode === 'images' ? 'image' : mode === 'url' ? 'url' : mode === 'text' ? 'user' : 'user';

  let modeNote = '';
  if (mode === 'images') {
    modeNote = `Fokus HANYA pada ${imageCount} foto produk terlampir (nama, kemasan, label, material, fitur tampak). Field 'conflicts' WAJIB [].`;
  } else if (mode === 'url') {
    const pName = urlData?.platform || 'E-Commerce';
    modeNote = `Fokus HANYA pada data tautan ${pName} ("${urlData?.extractedProductTitle || urlData?.title || productUrl || 'Produk'}"). Field 'conflicts' WAJIB [].`;
  } else if (mode === 'text') {
    modeNote = `Fokus HANYA pada deskripsi teks pengguna. Field 'conflicts' WAJIB [].`;
  } else {
    modeNote = `Gabungkan informasi foto, tautan, dan teks. Catat perbedaan data antar-sumber yang nyata di 'conflicts'.`;
  }

  let prompt = `Ekstrak fakta produk untuk kreator affiliate menjadi JSON ProductBrief terstruktur.
MODE: ${mode.toUpperCase()} — ${modeNote}

KETENTUAN BRIEF:
- "name": Wajib tempatkan IDENTITAS / JENIS PRODUK & SPESIFIKASI UTAMA DI DEPAN dan NAMA BRAND DI BELAKANG memakai kata hubung "dari" (contoh: "Celana Panjang Jumbo untuk Pria dari Riliza", bukan "Riliza Celana Panjang..."). Jika merek tidak terdeteksi, tulis identitas produknya saja.
- "brand": Nama brand/merek saja (kosongkan "" jika tidak ada).
- "features": min 4–5 butir fitur/spesifikasi fisik/material/keunggulan nyata.
- "benefits": min 4–5 butir manfaat langsung bagi pembeli.
- "painPoints": min 4–5 keluhan nyata yang dituntaskan produk.
- "description": ringkasan informatif 3–5 kalimat.
- "audience": persona pembeli spesifik (bukan sekadar "Umum").
- Kosongkan ("") harga/promo/stok jika tidak eksplisit tertulis; hindari klaim medis tanpa bukti kemasan.

DATA SUMBER:`;

  if ((mode === 'text' || mode === 'mixed') && textDescription) {
    prompt += `\n[Deskripsi Pengguna]:\n${textDescription}\n`;
  }
  if ((mode === 'url' || mode === 'mixed') && (urlData || productUrl)) {
    const pName = urlData?.platform || 'E-Commerce';
    prompt += `\n[Data Tautan ${pName}]:\n`;
    if (urlData?.resolvedUrl || productUrl) prompt += `URL: ${urlData?.resolvedUrl || productUrl}\n`;
    if (urlData?.extractedProductTitle) prompt += `Nama Produk: "${urlData.extractedProductTitle}"\n`;
    if (urlData?.title) prompt += `Judul Halaman: "${urlData.title}"\n`;
    if (urlData?.author) prompt += `Seller/Kreator: "${urlData.author}"\n`;
    if (urlData?.identifiers && Object.keys(urlData.identifiers).length > 0) {
      prompt += `ID: ${JSON.stringify(urlData.identifiers)}\n`;
    }
    if (urlData?.description) prompt += `Deskripsi: "${urlData.description}"\n`;
    if (urlData?.jsonLdData) prompt += `JSON-LD: ${JSON.stringify(urlData.jsonLdData).slice(0, 2000)}\n`;
    if (urlData?.textSnippet) prompt += `Cuplikan: "${urlData.textSnippet.slice(0, 2000)}"\n`;
  }
  if ((mode === 'images' || mode === 'mixed') && imageCount > 0) {
    prompt += `\n[Gambar Terlampir]: ${imageCount} foto produk. Baca seluruh teks kemasan, label, dan detail fisik.\n`;
  }

  prompt += `
OUTPUT JSON MURNI:
{
  "name": "Identitas/jenis produk utama di depan + dari [Nama Brand] di belakang (misal: Celana Panjang Jumbo untuk Pria dari Riliza)",
  "brand": "Nama merek saja atau string kosong",
  "category": "Kategori produk spesifik",
  "description": "Ringkasan mendalam 3-5 kalimat",
  "features": ["Fitur 1", "Fitur 2", "Fitur 3", "Fitur 4", "Fitur 5"],
  "benefits": ["Manfaat 1", "Manfaat 2", "Manfaat 3", "Manfaat 4"],
  "audience": "Persona pembeli spesifik",
  "painPoints": ["Masalah 1", "Masalah 2", "Masalah 3", "Masalah 4"],
  "currentPrice": "",
  "referencePrice": "",
  "promoDetails": "",
  "stockOrDeadline": "",
  "socialProof": "",
  "creatorExperience": "",
  "restrictions": ["Hindari overclaim atau klaim medis tanpa izin"],
  "sources": [{ "field": "name", "source": "${sourceTag}", "confidence": "high" }],
  "conflicts": [],
  "notes": "catatan singkat ekstraksi"
}`;

  return prompt;
}

function escapeRegExpForBrand(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function formatProductNameIdentityFirst(rawName: string, rawBrand?: string): string {
  const cleanedName = String(rawName || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+(?:dari|oleh|by)\s*$/i, '')
    .trim();
  const brand = String(rawBrand || '').replace(/\s+/g, ' ').trim();
  if (!cleanedName) return cleanedName;

  const lowerBrand = brand.toLowerCase();
  if (
    !brand ||
    ['umum', 'none', 'tidak ada', 'tanpa merek', 'no brand', '-', 'n/a'].includes(lowerBrand)
  ) {
    return cleanedName;
  }

  const brandEscaped = escapeRegExpForBrand(brand);
  const trailingWithConnectorRe = new RegExp(`(?:\\bdari\\b|\\boleh\\b|\\bby\\b|[-–—|•])\\s*${brandEscaped}$`, 'i');
  if (trailingWithConnectorRe.test(cleanedName)) {
    return cleanedName.replace(trailingWithConnectorRe, `dari ${brand}`).replace(/\s+/g, ' ').trim();
  }

  const leadingBrandRe = new RegExp(`^(?:\\[?${brandEscaped}\\]?\\s*[-–—:|]?\\s+)(.+)$`, 'i');
  const leadMatch = cleanedName.match(leadingBrandRe);
  if (leadMatch && leadMatch[1] && leadMatch[1].trim().length >= 3) {
    const rest = leadMatch[1].trim().replace(/\s+(?:dari|oleh|by)\s*$/i, '').trim();
    return `${rest} dari ${brand}`;
  }

  const trailingBareBrandRe = new RegExp(`^(.+?)\\s+${brandEscaped}$`, 'i');
  const trailingBareMatch = cleanedName.match(trailingBareBrandRe);
  if (trailingBareMatch && trailingBareMatch[1] && trailingBareMatch[1].trim().length >= 3) {
    const identity = trailingBareMatch[1].trim().replace(/[-–—:|•]+$/g, '').trim();
    if (identity) {
      return `${identity} dari ${brand}`;
    }
  }

  const containsBrandRe = new RegExp(`\\b${brandEscaped}\\b`, 'i');
  if (!containsBrandRe.test(cleanedName)) {
    return `${cleanedName} dari ${brand}`;
  }

  return cleanedName;
}

export function finalizeProductBrief(params: {
  rawText: string;
  mode: InputMode;
  textDescription?: string;
  urlData?: ProductExtractionUrlContext;
  imageCount: number;
}): { brief: ProductBrief; notes: string; conflicts: string[] } {
  const { rawText, mode, textDescription, urlData, imageCount } = params;
  const parsed = parseJsonObjectSafe(rawText);

  const conflicts: string[] = mode === 'mixed' ? toStringArray(parsed.conflicts) : [];

  let finalName = parsed.name && parsed.name !== 'Produk Tanpa Nama' ? String(parsed.name).trim() : '';
  if (!finalName) {
    if (mode === 'url' && (urlData?.extractedProductTitle || urlData?.title)) {
      finalName = urlData.extractedProductTitle || urlData.title || 'Produk';
    } else if (mode === 'text' && textDescription) {
      finalName = textDescription.split('\n')[0]?.slice(0, 80).trim() || 'Produk';
    } else {
      finalName = 'Produk Pilihan Affiliate';
    }
  }
  finalName = formatProductNameIdentityFirst(finalName, parsed.brand);

  let sources: SourceProvenance[] = Array.isArray(parsed.sources) ? parsed.sources : [];
  if (mode === 'images') {
    sources = [
      { field: 'name', source: 'image', confidence: 'high' },
      { field: 'category', source: 'image', confidence: 'high' },
      { field: 'features', source: 'image', confidence: 'high' },
      { field: 'description', source: 'image', confidence: 'high' },
    ];
  } else if (mode === 'url') {
    sources = [
      { field: 'name', source: 'url', confidence: 'high' },
      { field: 'category', source: 'url', confidence: 'high' },
      { field: 'features', source: 'url', confidence: 'high' },
      { field: 'description', source: 'url', confidence: 'high' },
    ];
  } else if (mode === 'text') {
    sources = [
      { field: 'name', source: 'user', confidence: 'high' },
      { field: 'description', source: 'user', confidence: 'high' },
    ];
  }

  const rawFeatures = toStringArray(parsed.features);
  const rawBenefits = toStringArray(parsed.benefits);
  const rawPainPoints = toStringArray(parsed.painPoints);
  const rawRestrictions = toStringArray(parsed.restrictions);

  const cleanCategory =
    parsed.category ||
    (mode === 'url' && urlData?.platform ? `${urlData.platform} Best Seller` : 'Produk Affiliate');
  const cleanDescription =
    parsed.description ||
    (mode === 'url' ? urlData?.description : '') ||
    `${finalName} merupakan produk ${cleanCategory} dengan desain fungsional dan material berkualitas untuk menunjang aktivitas pengguna secara praktis.`;

  const finalFeatures =
    rawFeatures.length >= 3
      ? rawFeatures
      : [
          `Desain ergonomis & material awet untuk pemakaian harian ${finalName}`,
          `Spesifikasi fungsional presisi yang langsung siap digunakan`,
          `Bentuk ringkas & portabel, hemat ruang penyimpanan`,
          `Fitur unggulan teruji untuk efisiensi aktivitas harian`,
          ...rawFeatures,
        ].slice(0, 5);

  const finalBenefits =
    rawBenefits.length >= 3
      ? rawBenefits
      : [
          `Mempermudah aktivitas harian tanpa membuang waktu dan tenaga`,
          `Memberikan solusi praktis dengan hasil pemakaian maksimal`,
          `Nyaman dan aman digunakan secara berulang untuk jangka panjang`,
          `Meningkatkan efisiensi kerja atau rutinitas pengguna`,
          ...rawBenefits,
        ].slice(0, 5);

  const finalPainPoints =
    rawPainPoints.length >= 3
      ? rawPainPoints
      : [
          `Sering repot atau lelah dengan peralatan lama yang kurang efisien`,
          `Kehabisan waktu karena cara konvensional yang memakan banyak tenaga`,
          `Khawatir barang cepat rusak atau tidak awet dipakai`,
          `Mencari produk berkualitas yang solutif dengan harga terjangkau`,
          ...rawPainPoints,
        ].slice(0, 5);

  const finalAudience =
    parsed.audience && parsed.audience !== 'Umum'
      ? parsed.audience
      : `Konsumen dan kreator cerdas yang membutuhkan solusi praktis dari ${finalName}`;

  const brief: ProductBrief = {
    name: finalName,
    category: cleanCategory,
    description: cleanDescription,
    features: finalFeatures,
    benefits: finalBenefits,
    audience: finalAudience,
    painPoints: finalPainPoints,
    currentPrice: parsed.currentPrice || undefined,
    referencePrice: parsed.referencePrice || undefined,
    promoDetails: parsed.promoDetails || undefined,
    stockOrDeadline: parsed.stockOrDeadline || undefined,
    socialProof: parsed.socialProof || undefined,
    creatorExperience: parsed.creatorExperience || undefined,
    platform:
      mode === 'url' || (mode === 'mixed' && urlData)
        ? (urlData?.platform as ProductBrief['platform'])
        : undefined,
    activeSourceMode: mode,
    restrictions:
      rawRestrictions.length > 0
        ? rawRestrictions
        : ['Hindari klaim medis tanpa izin', 'Hindari menjanjikan hasil instan tanpa bukti'],
    sources,
    conflicts,
  };

  const notes =
    mode === 'url' && urlData?.platform
      ? `Berhasil mengekstrak informasi presisi dari tautan ${urlData.platform}: "${finalName}".`
      : mode === 'images'
      ? `Berhasil mengekstrak ${imageCount} foto produk secara mendalam: "${finalName}".`
      : mode === 'text'
      ? `Berhasil menyusun Product Brief terverifikasi dari teks: "${finalName}".`
      : parsed.notes || 'Ekstraksi Product Brief selesai.';

  return { brief, notes, conflicts };
}
