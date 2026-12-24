/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ScriptItem } from '../types';
import type { VoiceOverSettings } from '../types/voiceOver';
import { saveBlobWithNativeOrBrowser } from '../services/voiceOverService';
import { extractCanonicalNarrationText } from './clipcutAdapter';
import { convertAudioBlobToMp3 } from './voiceOverAudioMp3';
import {
  buildVoiceOverCacheKey,
  buildVoiceOverSettingsSignature,
  loadCachedVoiceOver,
  shouldUseCachedSrt,
  shouldUseCachedVoiceOver,
} from './voiceOverCache';
import {
  buildVoiceOverFileBaseName,
  cleanConceptVideoTitle,
  getShortProductName,
} from './voiceOverVideo';

export interface Stage4ScriptAssetStatus {
  index: number;
  scriptId: string;
  title: string;
  hasVo: boolean;
  hasSrt: boolean;
}

export interface Stage4BatchReadinessSummary {
  total: number;
  voReadyCount: number;
  srtReadyCount: number;
  allVoReady: boolean;
  allSrtReady: boolean;
  items: Stage4ScriptAssetStatus[];
}

export function buildStage4ScriptTxtContent(script: ScriptItem, scriptIndex: number): string {
  const title = (script.title || `Skrip ${scriptIndex + 1}`).trim();
  const narration = extractCanonicalNarrationText(script).trim();
  if (!narration) return title;
  return `${title}\n\n${narration}`;
}

export function buildStage4AssetBaseName(params: {
  script: ScriptItem;
  scriptIndex: number;
  productName?: string;
  isCreatorMode?: boolean;
}): string {
  const conceptTitle = params.isCreatorMode
    ? (params.script.title || '').replace(/\s+/g, ' ').trim() ||
      cleanConceptVideoTitle(params.script.title, params.script.angle) ||
      'Skrip Final'
    : cleanConceptVideoTitle(params.script.title, params.script.angle) ||
      `Konsep ${params.scriptIndex + 1}`;

  return buildVoiceOverFileBaseName({
    scriptNumber: params.scriptIndex + 1,
    conceptTitle,
    productName: params.productName,
    fallbackTitle: params.script.angle,
    isCreatorMode: params.isCreatorMode,
  });
}

export function buildUniqueZipEntryName(
  baseName: string,
  ext: string,
  usedNames: Set<string>,
  folder?: string
): string {
  const safeBase =
    String(baseName || 'Skrip')
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Skrip';
  const cleanExt = ext.replace(/^\.+/, '').toLowerCase() || 'txt';
  const prefix = folder ? `${folder.replace(/\/+$/, '')}/` : '';

  let candidate = `${prefix}${safeBase}.${cleanExt}`;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${prefix}${safeBase} (${counter}).${cleanExt}`;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

export function buildStage4BundleZipFilename(
  productName: string | undefined,
  scriptCount: number,
  isCreatorMode = false
): string {
  const shortName = getShortProductName(
    productName || (isCreatorMode ? 'Konten Kreator' : 'Produk')
  )
    .replace(/\s+/g, '_')
    .trim();
  const suffix = scriptCount > 1 ? `${scriptCount}_Skrip` : 'VO_SRT_TXT';
  return `KataKlip_${shortName || 'Paket'}_${suffix}.zip`;
}

export async function inspectStage4BatchReadiness(params: {
  scripts: ScriptItem[];
  productName: string;
  voiceOverSettings: VoiceOverSettings;
}): Promise<Stage4BatchReadinessSummary> {
  const total = params.scripts.length;
  if (total === 0) {
    return {
      total: 0,
      voReadyCount: 0,
      srtReadyCount: 0,
      allVoReady: false,
      allSrtReady: false,
      items: [],
    };
  }

  const settingsSignature = buildVoiceOverSettingsSignature(params.voiceOverSettings);
  let voReadyCount = 0;
  let srtReadyCount = 0;
  const items: Stage4ScriptAssetStatus[] = [];

  for (let i = 0; i < total; i++) {
    const script = params.scripts[i];
    const spokenText = extractCanonicalNarrationText(script);
    const cacheKey = buildVoiceOverCacheKey({
      scriptId: script.id,
      scriptNumber: i + 1,
      productName: params.productName,
      sourceText: spokenText,
    });

    let hasVo = false;
    let hasSrt = false;
    if (spokenText) {
      try {
        const cached = await loadCachedVoiceOver(cacheKey);
        if (cached && shouldUseCachedVoiceOver(cached, spokenText, settingsSignature)) {
          hasVo = true;
          hasSrt =
            shouldUseCachedSrt(cached, spokenText, settingsSignature, {
              allowClientFallback: true,
            }) && Boolean(cached.srtText?.trim());
        }
      } catch {
        hasVo = false;
        hasSrt = false;
      }
    }

    if (hasVo) voReadyCount++;
    if (hasSrt) srtReadyCount++;
    items.push({
      index: i,
      scriptId: String(script.id || `script-${i + 1}`),
      title: (script.title || `Skrip ${i + 1}`).trim(),
      hasVo,
      hasSrt,
    });
  }

  return {
    total,
    voReadyCount,
    srtReadyCount,
    allVoReady: total > 0 && voReadyCount === total,
    allSrtReady: total > 0 && srtReadyCount === total,
    items,
  };
}

export async function downloadStage4BundleZip(params: {
  scripts: ScriptItem[];
  productName: string;
  isCreatorMode?: boolean;
  voiceOverSettings: VoiceOverSettings;
  onProgress?: (done: number, total: number, label: string) => void;
}): Promise<{
  filename: string;
  audioCount: number;
  srtCount: number;
  txtCount: number;
  saved: boolean;
}> {
  const total = params.scripts.length;
  if (total === 0) {
    throw new Error('Belum ada skrip yang dapat diunduh.');
  }

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const usedNames = new Set<string>();
  const useFolders = total > 1;
  const settingsSignature = buildVoiceOverSettingsSignature(params.voiceOverSettings);

  let audioCount = 0;
  let srtCount = 0;
  let txtCount = 0;

  for (let i = 0; i < total; i++) {
    const script = params.scripts[i];
    const baseName = buildStage4AssetBaseName({
      script,
      scriptIndex: i,
      productName: params.productName,
      isCreatorMode: params.isCreatorMode,
    });

    params.onProgress?.(i, total, `Menyiapkan file Skrip ${i + 1} dari ${total}...`);

    // 1. TXT (always included)
    const txtContent = buildStage4ScriptTxtContent(script, i);
    const txtEntry = buildUniqueZipEntryName(
      baseName,
      'txt',
      usedNames,
      useFolders ? 'txt' : undefined
    );
    zip.file(txtEntry, txtContent);
    txtCount++;

    // 2. Audio (MP3 preferred, WAV fallback) & SRT (if cached and matching)
    const spokenText = extractCanonicalNarrationText(script);
    if (spokenText) {
      const cacheKey = buildVoiceOverCacheKey({
        scriptId: script.id,
        scriptNumber: i + 1,
        productName: params.productName,
        sourceText: spokenText,
      });

      const cached = await loadCachedVoiceOver(cacheKey);
      if (cached && shouldUseCachedVoiceOver(cached, spokenText, settingsSignature)) {
        let audioBlob = cached.audioBlob;
        let audioExt: 'mp3' | 'wav' = (audioBlob.type || '').toLowerCase().includes('mpeg')
          ? 'mp3'
          : 'wav';

        if (audioExt !== 'mp3') {
          try {
            const mp3 = await convertAudioBlobToMp3(audioBlob);
            audioBlob = mp3.blob;
            audioExt = 'mp3';
          } catch {
            audioExt = 'wav';
          }
        }

        const audioEntry = buildUniqueZipEntryName(
          baseName,
          audioExt,
          usedNames,
          useFolders ? 'audio' : undefined
        );
        zip.file(audioEntry, audioBlob);
        audioCount++;

        if (
          shouldUseCachedSrt(cached, spokenText, settingsSignature, {
            allowClientFallback: true,
          }) &&
          cached.srtText?.trim()
        ) {
          const srtEntry = buildUniqueZipEntryName(
            baseName,
            'srt',
            usedNames,
            useFolders ? 'srt' : undefined
          );
          zip.file(srtEntry, cached.srtText);
          srtCount++;
        }
      }
    }
  }

  params.onProgress?.(total, total, 'Mengemas paket ZIP...');
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const filename = buildStage4BundleZipFilename(
    params.productName,
    total,
    params.isCreatorMode
  );
  const saved = await saveBlobWithNativeOrBrowser(zipBlob, filename);

  return {
    filename,
    audioCount,
    srtCount,
    txtCount,
    saved,
  };
}
