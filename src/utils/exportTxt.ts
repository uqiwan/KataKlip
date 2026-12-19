/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ProductBrief, GenerationConfig, ScriptItem } from '../types';
import { saveBlobWithNativeOrBrowser } from '../services/voiceOverService';
import { getScriptStructureMeta } from './scriptStructures';

export function formatScriptAsText(script: ScriptItem, index?: number): string {
  const numStr = index !== undefined ? `Skrip_${String(index + 1).padStart(2, '0')}: ` : '';
  let txt = `============================================================\n`;
  txt += `${numStr}${script.title.toUpperCase()}\n`;
  txt += `============================================================\n`;
  txt += `• Angle: ${script.angle}\n`;
  if (script.scriptStructure) {
    txt += `• Struktur Skrip: ${getScriptStructureMeta(script.scriptStructure).name}\n`;
  }
  txt += `• Target Persona: ${script.persona}\n`;
  txt += `• Tipe Hook: ${script.hookType}\n`;
  txt += `• Differentiator: ${script.differentiator}\n`;
  txt += `• Estimasi Durasi: ${script.estimatedDurationSeconds} detik\n`;
  txt += `• Jumlah Kata Narasi: ${script.spokenWordCount} kata (${script.durationStatus.toUpperCase()})\n`;
  if (script.triggers && script.triggers.length > 0) {
    txt += `• Pemicu Psikologis: ${script.triggers.join(', ')}\n`;
  }
  txt += `\n--- STRUKTUR DETAIL SEGMEN ---\n\n`;

  script.segments.forEach((seg) => {
    txt += `[${seg.timeRange}] - ${seg.segmentName}\n`;
    txt += `  Aksi Visual & B-roll : ${seg.visualDirection}\n`;
    txt += `  Dialog Narasi        : "${seg.spokenDialogue}"\n`;
    txt += `  Teks Overlay         : ${seg.overlayText || '-'}\n`;
    txt += `  Catatan Strategi     : ${seg.strategyNote || '-'}\n\n`;
  });

  txt += `--- NARASI / VOICEOVER SAJA (SIAP DIBACA) ---\n`;
  const voText =
    script.segments && script.segments.length > 1
      ? script.segments.map((s) => (s.spokenDialogue || '').trim()).filter(Boolean).join('\n\n')
      : (script.voiceoverOnly || '').split(/\n+/).map((l) => l.trim()).filter(Boolean).join('\n\n');
  txt += `${voText}\n\n`;

  return txt;
}

export function generateAllScriptsTxt(
  productBrief: ProductBrief,
  config: GenerationConfig,
  scripts: ScriptItem[]
): string {
  const dateStr = new Date().toISOString().split('T')[0];
  let full = `AFFILIATE SCRIPT LAB - PAKET SKRIP LENGKAP (MULTI-PLATFORM)\n`;
  full += `Produk: ${productBrief.name || 'Produk'}\n`;
  full += `Dibuat pada: ${dateStr}\n`;
  full += `============================================================\n\n`;

  scripts.forEach((script, idx) => {
    full += formatScriptAsText(script, idx);
    full += `\n\n`;
  });

  return full;
}

export function generateAllVoiceoversTxt(
  productBrief: ProductBrief,
  scripts: ScriptItem[]
): string {
  const dateStr = new Date().toISOString().split('T')[0];
  let full = `AFFILIATE SCRIPT LAB - KUMPULAN NARASI SUARA SAJA (VOICEOVER)\n`;
  full += `Produk: ${productBrief.name || 'Produk'}\n`;
  full += `Tanggal: ${dateStr}\n`;
  full += `============================================================\n\n`;

  scripts.forEach((script, idx) => {
    const voText =
      script.segments && script.segments.length > 1
        ? script.segments.map((s) => (s.spokenDialogue || '').trim()).filter(Boolean).join('\n\n')
        : (script.voiceoverOnly || '').split(/\n+/).map((l) => l.trim()).filter(Boolean).join('\n\n');
    full += `[Skrip_${String(idx + 1).padStart(2, '0')}] ${script.title}\n`;
    full += `Angle: ${script.angle} | Durasi: ${script.estimatedDurationSeconds} detik (${script.spokenWordCount} kata)\n`;
    full += `------------------------------------------------------------\n`;
    full += `"${voText}"\n\n\n`;
  });

  return full;
}

export async function downloadScriptsTxtFile(
  productBrief: ProductBrief,
  config: GenerationConfig,
  scripts: ScriptItem[]
): Promise<boolean> {
  const content = generateAllScriptsTxt(productBrief, config, scripts);
  const dateStr = new Date().toISOString().split('T')[0];
  const safeName = (productBrief.name || 'produk')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 30);
  const filename = `skrip-lengkap-${safeName || 'produk'}-${dateStr}.txt`;

  return await downloadBlob(content, filename);
}

export async function downloadVoiceoversTxtFile(
  productBrief: ProductBrief,
  scripts: ScriptItem[]
): Promise<boolean> {
  const content = generateAllVoiceoversTxt(productBrief, scripts);
  const dateStr = new Date().toISOString().split('T')[0];
  const safeName = (productBrief.name || 'produk')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 30);
  const filename = `narasi-saja-${safeName || 'produk'}-${dateStr}.txt`;

  return await downloadBlob(content, filename);
}

async function downloadBlob(content: string, filename: string): Promise<boolean> {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  return await saveBlobWithNativeOrBrowser(blob, filename);
}
