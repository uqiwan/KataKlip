/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  PersonalVoiceAnalysis,
  PersonalVoiceProfile,
  PresetVoiceId,
  PresetVoiceOption,
  VoiceAccentId,
  VoicePaceId,
  VoicePronunciationRule,
  VoiceStyleId,
} from '../types/voiceOver.ts';
import {
  getPresetVoiceById,
  getVoiceAccentById,
  getVoicePaceById,
  getVoiceStyleById,
  isValidPresetVoiceId,
} from './voiceOverConfig.ts';
import { parseJsonObjectSafe } from './scriptHelpers.ts';

export const PERSONAL_VOICE_REPLICATION_NOTE =
  'Profil dianalisis dari karakteristik vokal rekaman Anda (nada, warna suara, ritme, intonasi) dan dipadukan dengan Voice Design pada model vokal terdekat.';

export const VOICE_ANALYSIS_PROMPT = `Analisis rekaman suara pembicara berbahasa Indonesia ini secara mendalam dan objektif untuk kebutuhan Voice Design narasi Voice Over.

Identifikasi aspek vokal berikut berdasarkan audio yang terdengar:
1. pitchRegister: Register & tinggi-rendah nada suara (misal: "Bariton hangat sedang", "Tenor cerah", "Alto tegas", "Sopran ringan").
2. timbre: Warna & tekstur vokal (misal: "Hangat & akrab", "Renyah & jernih", "Berwibawa & dalam", "Lembut & ramah").
3. intonation: Pola naik-turun intonasi serta cara memberi penekanan pada kata penting.
4. accentNuance: Nuansa logat/aksen bahasa Indonesia yang terdengar (misal: "Netral Jakarta kasual", "Sentuhan Jawa halus", "Logat Melayu ringan").
5. rhythm: Ritme & tempo bicara serta jeda napas antarfrasa.
6. energy: Tingkat energi vokal (misal: "Antusias sedang-tinggi", "Tenang stabil", "Ekspresif dinamis").
7. deliveryCharacter: Ringkasan karakter penyampaian keseluruhan dalam 1 frasa singkat.
8. recommendedBaseVoice: Pilih SATU suara bawaan Gemini TTS paling mendekati gender, register, dan warna suara:
   - "Puck" (Pria Energik & Cerah)
   - "Fenrir" (Pria Antusias & Kuat)
   - "Charon" (Pria Dewasa & Berwibawa)
   - "Orus" (Pria Persuasif & Meyakinkan)
   - "Kore" (Wanita Tegas & Jelas)
   - "Aoede" (Wanita Ramah & Hangat)
   - "Zephyr" (Wanita Ceria & Lincah)
   - "Leda" (Wanita Muda & Kekinian)
9. speechStylePrompt: Instruksi Voice Design singkat berbahasa Inggris (2-3 kalimat) yang mendeskripsikan register nada, timbre, tempo, intonasi, dan karakter emosional pembicara.
10. summary: Ringkasan 2 kalimat berbahasa Indonesia tentang karakter suara pengguna yang berhasil dianalisis.

Kembalikan HANYA JSON murni:
{
  "pitchRegister": "...",
  "timbre": "...",
  "intonation": "...",
  "accentNuance": "...",
  "rhythm": "...",
  "energy": "...",
  "deliveryCharacter": "...",
  "recommendedBaseVoice": "Puck",
  "speechStylePrompt": "...",
  "summary": "..."
}`;

export function buildPersonalVoiceProfileFromRaw(params: {
  rawJsonText: string;
  profileName: string;
  durationSeconds: number;
}): PersonalVoiceProfile {
  const safeName = (params.profileName || 'Suara Saya').trim().slice(0, 60) || 'Suara Saya';
  const parsed = parseJsonObjectSafe(params.rawJsonText);

  const recommendedBaseVoice: PresetVoiceId = isValidPresetVoiceId(parsed.recommendedBaseVoice)
    ? parsed.recommendedBaseVoice
    : 'Puck';

  const analysis: PersonalVoiceAnalysis = {
    pitchRegister: parsed.pitchRegister || 'Menengah natural',
    timbre: parsed.timbre || 'Hangat dan komunikatif',
    intonation: parsed.intonation || 'Ekspresif dengan penekanan alami',
    accentNuance: parsed.accentNuance || 'Indonesia kasual',
    rhythm: parsed.rhythm || 'Mengalir dengan jeda alami',
    energy: parsed.energy || 'Seimbang & antusias',
    deliveryCharacter: parsed.deliveryCharacter || 'Komunikatif & dekat dengan audiens',
    recommendedBaseVoice,
    speechStylePrompt:
      parsed.speechStylePrompt ||
      'Warm, natural Indonesian conversational voice with balanced mid-range pitch, expressive phrasing, and friendly relatable cadence.',
    summary:
      parsed.summary ||
      `Karakter suara "${safeName}" teranalisis memiliki warna suara ${parsed.timbre || 'hangat'} dengan intonasi ${parsed.intonation || 'alami'}.`,
  };

  const now = Date.now();
  return {
    id: `voice-${now}-${Math.random().toString(36).slice(2, 7)}`,
    name: safeName,
    createdAt: now,
    updatedAt: now,
    durationSeconds: Math.max(1, Math.round(params.durationSeconds || 5)),
    replicationMode: 'audio_analysis_voice_design',
    replicationNote: PERSONAL_VOICE_REPLICATION_NOTE,
    recommendedBaseVoice,
    analysis,
  };
}

/**
 * Builds a single concise, non-overlapping TTS style instruction for both Preset and Personal Voice Design modes.
 */
export function buildVoiceOverStyleInstruction(params: {
  voiceMode: 'preset' | 'personal';
  presetVoice?: PresetVoiceId;
  personalProfile?: PersonalVoiceProfile | null;
  style?: VoiceStyleId;
  pace?: VoicePaceId;
  accent?: VoiceAccentId;
}): {
  selectedVoice: PresetVoiceId;
  isPersonal: boolean;
  styleInstruction: string;
} {
  const styleOpt = getVoiceStyleById(params.style);
  const paceOpt = getVoicePaceById(params.pace);
  const accentOpt = getVoiceAccentById(params.accent);

  const isPersonal = params.voiceMode === 'personal' && Boolean(params.personalProfile);
  const selectedVoice: PresetVoiceId = isPersonal
    ? isValidPresetVoiceId(params.personalProfile!.recommendedBaseVoice)
      ? params.personalProfile!.recommendedBaseVoice
      : 'Puck'
    : params.presetVoice && isValidPresetVoiceId(params.presetVoice)
    ? params.presetVoice
    : 'Puck';

  const presetVoiceOpt = getPresetVoiceById(selectedVoice);

  const parts: string[] = [
    'Natural human Indonesian voice-over speaker—sound completely indistinguishable from an authentic real person speaking spontaneously, never robotic or monotonous. Speak ONLY the provided script verbatim without adding, omitting, or changing any words.',
  ];

  if (isPersonal && params.personalProfile?.analysis) {
    const a = params.personalProfile.analysis;
    parts.push(
      `Voice Design persona for "${params.personalProfile.name}": Pitch/Register: ${a.pitchRegister}; Timbre: ${a.timbre}; Intonation: ${a.intonation}; Rhythm: ${a.rhythm}; Character: ${a.deliveryCharacter}. ${a.speechStylePrompt}`
    );
    if (params.style && params.style !== 'personal_signature') {
      parts.push(`Delivery mood adaptation: ${styleOpt.directionPrompt}`);
    }
  } else {
    parts.push(
      `Voice character & melodic prosody (${presetVoiceOpt.label}): ${presetVoiceOpt.prosodyInstruction}`,
      `Delivery style: ${styleOpt.directionPrompt}`
    );
  }

  parts.push(
    `Speaking pace & rhythm: ${paceOpt.directionPrompt}`,
    `Accent & pronunciation: ${accentOpt.directionPrompt}`,
    'Expressive human intonation rules: Use highly dynamic pitch contours with natural melodic rise-and-fall (intonasi dinamis, berirama, dan mendayu alami), varied phrase endings, organic vocal warmth, subtle micro-pauses for breathing at punctuation and paragraph breaks, and genuine emotional stress on important words so listeners feel a real human is speaking directly to them.'
  );

  return {
    selectedVoice,
    isPersonal,
    styleInstruction: parts.join(' '),
  };
}

/**
 * Shared dynamic melodic style instruction for preset voice previews (Web & Server parity).
 */
export function buildPresetPreviewStyleInstruction(voiceOpt: PresetVoiceOption): string {
  return `Authentic real human Indonesian voice (${voiceOpt.label}). ${voiceOpt.prosodyInstruction} Use highly dynamic pitch variation, warm melodic rise-and-fall intonation (mendayu alami), expressive stress, and realistic breath cadence so listeners mistake it for a real human creator.`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const MAX_PRONUNCIATION_RULES = 25;

export function normalizeVoiceOverPronunciationRules(rules?: unknown): VoicePronunciationRule[] {
  if (!Array.isArray(rules)) return [];
  const seenTerms = new Set<string>();
  const normalized: VoicePronunciationRule[] = [];

  for (let i = 0; i < rules.length; i++) {
    const item = rules[i] as Partial<VoicePronunciationRule> | null | undefined;
    if (!item || typeof item !== 'object') continue;
    const term = String(item.term || '').replace(/\s+/g, ' ').trim().slice(0, 48);
    const spokenAs = String(item.spokenAs || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!term || !spokenAs) continue;
    const lowerKey = term.toLowerCase();
    if (seenTerms.has(lowerKey)) continue;
    seenTerms.add(lowerKey);
    normalized.push({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 48)
          : `pron-${i + 1}-${lowerKey.replace(/[^a-z0-9]+/g, '') || 'rule'}`,
      term,
      spokenAs,
    });
    if (normalized.length >= MAX_PRONUNCIATION_RULES) break;
  }

  return normalized;
}

/**
 * Menerapkan kamus pelafalan khusus pada teks yang dikirim ke TTS
 * dengan pencocokan batas kata/istilah agar nama brand, singkatan, atau kata asing
 * diucapkan lebih natural tanpa mengubah teks skrip yang tampil ke pengguna.
 */
export function applyVoiceOverPronunciationRules(
  text: string,
  rules?: VoicePronunciationRule[] | null
): { text: string; appliedCount: number } {
  const source = String(text || '');
  const cleanRules = normalizeVoiceOverPronunciationRules(rules);
  if (!source.trim() || cleanRules.length === 0) {
    return { text: source, appliedCount: 0 };
  }

  const sortedByLength = [...cleanRules].sort((a, b) => b.term.length - a.term.length);
  const replacementMap = new Map<string, string>();
  for (const rule of sortedByLength) {
    replacementMap.set(rule.term.toLowerCase(), rule.spokenAs);
  }

  const patternBody = sortedByLength.map((r) => escapeRegExp(r.term)).join('|');
  const matcher = new RegExp(
    `(?<![A-Za-z0-9\\u00C0-\\u024F])(${patternBody})(?![A-Za-z0-9\\u00C0-\\u024F])`,
    'gi'
  );

  let appliedCount = 0;
  const transformed = source.replace(matcher, (match) => {
    const replacement = replacementMap.get(match.toLowerCase());
    if (!replacement) return match;
    appliedCount++;
    return replacement;
  });

  return { text: transformed, appliedCount };
}

export function countMatchedPronunciationTerms(
  text: string,
  rules?: VoicePronunciationRule[] | null
): number {
  const source = String(text || '');
  const cleanRules = normalizeVoiceOverPronunciationRules(rules);
  if (!source.trim() || cleanRules.length === 0) return 0;

  const sortedByLength = [...cleanRules].sort((a, b) => b.term.length - a.term.length);
  const patternBody = sortedByLength.map((r) => escapeRegExp(r.term)).join('|');
  const matcher = new RegExp(
    `(?<![A-Za-z0-9\\u00C0-\\u024F])(${patternBody})(?![A-Za-z0-9\\u00C0-\\u024F])`,
    'gi'
  );

  const matchedKeys = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(source)) !== null) {
    matchedKeys.add(match[1].toLowerCase());
  }
  return matchedKeys.size;
}
