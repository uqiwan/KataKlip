/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type VoiceMode = 'preset' | 'personal';

export type PresetVoiceId =
  | 'Puck'
  | 'Kore'
  | 'Fenrir'
  | 'Aoede'
  | 'Charon'
  | 'Zephyr'
  | 'Leda'
  | 'Orus';

export type VoiceStyleId =
  | 'personal_signature'
  | 'promo_hype'
  | 'urgensi_fomo'
  | 'storytelling_akrab'
  | 'soft_selling_empatik'
  | 'review_jujur_ekspresif';

export type VoicePaceId =
  | 'rapid_fire'
  | 'cepat_dinamis'
  | 'normal_natural'
  | 'santai_mengalir';

export type VoiceAccentId =
  | 'netral_indonesia'
  | 'jawa_tegal_ngapak'
  | 'jawa_medok_halus'
  | 'betawi_jakarta'
  | 'sunda'
  | 'melayu_sumatera'
  | 'indonesia_timur';

export interface PresetVoiceOption {
  id: PresetVoiceId;
  label: string;
  gender: 'Pria' | 'Wanita';
  characterTag: string;
  description: string;
  prosodyInstruction: string;
  previewText: string;
}

export interface VoiceStyleOption {
  id: VoiceStyleId;
  label: string;
  description: string;
  directionPrompt: string;
}

export interface VoicePaceOption {
  id: VoicePaceId;
  label: string;
  shortDesc: string;
  directionPrompt: string;
}

export interface VoiceAccentOption {
  id: VoiceAccentId;
  label: string;
  shortDesc: string;
  directionPrompt: string;
}

export interface PersonalVoiceAnalysis {
  pitchRegister: string;
  timbre: string;
  intonation: string;
  accentNuance: string;
  rhythm: string;
  energy: string;
  deliveryCharacter: string;
  recommendedBaseVoice: PresetVoiceId;
  speechStylePrompt: string;
  summary: string;
}

export interface PersonalVoiceProfile {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  durationSeconds: number;
  replicationMode: 'audio_analysis_voice_design';
  replicationNote: string;
  recommendedBaseVoice: PresetVoiceId;
  analysis: PersonalVoiceAnalysis;
  /** Disimpan hanya di penyimpanan lokal browser untuk Putar Ulang; tidak dikirim ke Firestore. */
  sampleAudioDataUrl?: string;
}

export interface VoicePronunciationRule {
  id: string;
  term: string;
  spokenAs: string;
}

export interface VoiceOverSettings {
  voiceMode: VoiceMode;
  selectedPresetVoice: PresetVoiceId;
  hasExplicitPresetSelection?: boolean;
  selectedPersonalProfileId: string | null;
  style: VoiceStyleId;
  pace: VoicePaceId;
  accent: VoiceAccentId;
  pronunciationRules?: VoicePronunciationRule[];
}

export interface AnalyzeVoiceRequest {
  audioBase64: string;
  mimeType: string;
  profileName: string;
  durationSeconds: number;
}

export interface AnalyzeVoiceResponse {
  profile: PersonalVoiceProfile;
}

export interface PreviewVoiceRequest {
  voiceId: PresetVoiceId;
}

export interface PreviewVoiceResponse {
  voiceId: PresetVoiceId;
  audioBase64: string;
  mimeType: string;
  cached?: boolean;
}

export interface GenerateVoiceOverRequest {
  text: string;
  voiceMode: VoiceMode;
  presetVoice: PresetVoiceId;
  personalProfile?: PersonalVoiceProfile | null;
  style: VoiceStyleId;
  pace: VoicePaceId;
  accent: VoiceAccentId;
  pronunciationRules?: VoicePronunciationRule[];
}

export interface GenerateVoiceOverResponse {
  audioBase64: string;
  mimeType: string;
  voiceUsed: PresetVoiceId;
  modelUsed: string;
  replicationMode: 'preset' | 'audio_analysis_voice_design';
}
