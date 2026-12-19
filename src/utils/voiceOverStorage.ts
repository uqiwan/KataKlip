/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PersonalVoiceProfile, VoiceOverSettings } from '../types/voiceOver';
import { DEFAULT_VOICE_OVER_SETTINGS } from './voiceOverConfig';
import { normalizeVoiceOverPronunciationRules } from './voiceOverPrompts';

const VOICE_PROFILES_STORAGE_KEY = 'gagaswara_personal_voice_profiles_v1';
const VOICE_SETTINGS_STORAGE_KEY = 'gagaswara_voice_over_settings_v1';

export function loadLocalVoiceProfiles(): PersonalVoiceProfile[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(VOICE_PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalVoiceProfiles(profiles: PersonalVoiceProfile[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(VOICE_PROFILES_STORAGE_KEY, JSON.stringify(profiles.slice(0, 10)));
  } catch {
    // Jika kuota localStorage penuh karena sampleAudioDataUrl, simpan tanpa sampleAudioDataUrl pada profil lama
    try {
      const stripped = profiles.slice(0, 10).map((p, idx) =>
        idx === 0 ? p : { ...p, sampleAudioDataUrl: undefined }
      );
      localStorage.setItem(VOICE_PROFILES_STORAGE_KEY, JSON.stringify(stripped));
    } catch {
      try {
        const metadataOnly = profiles.slice(0, 10).map((p) => ({
          ...p,
          sampleAudioDataUrl: undefined,
        }));
        localStorage.setItem(VOICE_PROFILES_STORAGE_KEY, JSON.stringify(metadataOnly));
      } catch {}
    }
  }
}

export function normalizeVoiceOverSettings(raw?: Partial<VoiceOverSettings> | null): VoiceOverSettings {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_VOICE_OVER_SETTINGS;
  }
  const shouldMigrateLegacyDefault =
    raw.selectedPresetVoice === 'Kore' && raw.hasExplicitPresetSelection !== true;
  return {
    ...DEFAULT_VOICE_OVER_SETTINGS,
    ...raw,
    ...(shouldMigrateLegacyDefault ? { selectedPresetVoice: 'Puck' } : {}),
    pronunciationRules: normalizeVoiceOverPronunciationRules(raw.pronunciationRules),
  };
}

export function loadLocalVoiceSettings(): VoiceOverSettings {
  if (typeof window === 'undefined') return DEFAULT_VOICE_OVER_SETTINGS;
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_VOICE_OVER_SETTINGS;
    return normalizeVoiceOverSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_VOICE_OVER_SETTINGS;
  }
}

export function saveLocalVoiceSettings(settings: VoiceOverSettings): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized: VoiceOverSettings = {
      ...settings,
      pronunciationRules: normalizeVoiceOverPronunciationRules(settings.pronunciationRules),
    };
    localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {}
}

/**
 * Menghapus audio blob base64 sebelum menyinkronkan profil ke Firestore agar tetap ringan (< 1MB).
 */
export function stripAudioForCloudSync(profiles: PersonalVoiceProfile[]): PersonalVoiceProfile[] {
  return profiles.slice(0, 10).map((p) => {
    const { sampleAudioDataUrl: _omit, ...rest } = p;
    return rest;
  });
}

/**
 * Menggabungkan profil suara dari cloud dengan rekaman audio lokal yang tersimpan di perangkat.
 */
export function mergeCloudAndLocalProfiles(
  cloudProfiles: PersonalVoiceProfile[],
  localProfiles: PersonalVoiceProfile[]
): PersonalVoiceProfile[] {
  const localMap = new Map<string, PersonalVoiceProfile>();
  for (const lp of localProfiles) {
    localMap.set(lp.id, lp);
  }

  const merged: PersonalVoiceProfile[] = [];
  const seen = new Set<string>();

  for (const cp of cloudProfiles) {
    seen.add(cp.id);
    const localMatch = localMap.get(cp.id);
    merged.push({
      ...cp,
      sampleAudioDataUrl: localMatch?.sampleAudioDataUrl,
    });
  }

  for (const lp of localProfiles) {
    if (!seen.has(lp.id)) {
      merged.push(lp);
    }
  }

  return merged.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)).slice(0, 10);
}
