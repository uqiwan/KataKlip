/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef } from 'react';
import {
  Check,
  Film,
  Loader2,
  Music,
  Palette,
  Sliders,
  Sparkles,
  Type,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ColorLookPreset,
  FontGaya,
  ModeBingkai,
  MotionPresetId,
  TransisiGaya,
  WatermarkPosisi,
} from '../../types/clipcut';
import { MOTION_PRESET_OPTIONS } from '../../utils/clipcutPresets';
import type { DirectOverlayPatch } from './ClipCutVerticalFocusModal';

export interface AudioStyleEditorState {
  bgmAktif: boolean;
  bgmVol: number;
  bgmFile: string | null;
  sfxAktif: boolean;
  voMastering: boolean;
  profilWarna: ColorLookPreset;
  transisiGaya: TransisiGaya;
  motionPreset?: MotionPresetId;
  fontGaya: FontGaya;
  watermarkText: string;
  watermarkPosisi: WatermarkPosisi;
}

interface ClipCutVerticalAudioStyleDrawerProps {
  open: boolean;
  modeBingkai: ModeBingkai;
  efekVignette: boolean;
  audioStyleState: AudioStyleEditorState;
  bgmFiles: string[];
  uploadingBgm?: boolean;
  onUploadBgmFiles?: (files: FileList) => void;
  onPatch: (patch: DirectOverlayPatch, commitToServer?: boolean) => void;
  onClose: () => void;
}

const COLOR_PRESETS: Array<{ id: ColorLookPreset; label: string; swatch: string }> = [
  { id: 'natural_crisp', label: 'Natural Crisp', swatch: 'bg-sky-400' },
  { id: 'clean_bright', label: 'Clean Bright', swatch: 'bg-cyan-300' },
  { id: 'warm_cozy', label: 'Warm Cozy', swatch: 'bg-amber-400' },
  { id: 'vivid_promo', label: 'Vivid Promo', swatch: 'bg-rose-400' },
];

const TRANSITION_OPTIONS: Array<{ id: TransisiGaya; label: string }> = [
  { id: 'none', label: 'Hard Cut' },
  { id: 'quick_fade', label: 'Quick Fade' },
  { id: 'whip_slide', label: 'Whip Slide' },
  { id: 'micro_flash', label: 'Micro Flash' },
];

const FONT_OPTIONS: Array<{ id: FontGaya; label: string }> = [
  { id: 'tebal_modern', label: 'Tebal Modern' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'minimalis', label: 'Minimalis' },
];

const WATERMARK_POSITIONS: Array<{ id: WatermarkPosisi; label: string }> = [
  { id: 'kiri_atas', label: 'Kiri Atas' },
  { id: 'kanan_atas', label: 'Kanan Atas' },
  { id: 'bawah_kanan', label: 'Bawah Kanan' },
];

export const ClipCutVerticalAudioStyleDrawer: React.FC<ClipCutVerticalAudioStyleDrawerProps> = ({
  open,
  modeBingkai,
  efekVignette,
  audioStyleState,
  bgmFiles,
  uploadingBgm = false,
  onUploadBgmFiles,
  onPatch,
  onClose,
}) => {
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  if (!open) return null;

  const volPct = Math.round((audioStyleState.bgmVol || 0.25) * 100);

  return (
    <div
      data-testid="clipcut-vertical-audio-style-drawer"
      className="fixed inset-x-0 bottom-0 z-[138] bg-[#13192B] border-t border-white/15 rounded-t-3xl shadow-2xl p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] max-w-xl mx-auto max-h-[78dvh] flex flex-col gap-3 animate-page-enter"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex justify-center -mt-1 shrink-0">
        <span className="w-10 h-1 rounded-full bg-white/20" />
      </div>

      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-xl bg-cyan-500/20 border border-cyan-400/35 text-cyan-300 flex items-center justify-center shrink-0">
            <Sliders className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-xs font-extrabold text-white truncate">Audio & Gaya Video</h3>
            <p className="text-[10px] text-zinc-400 truncate">
              Atur musik, mastering suara, warna, transisi, dan watermark
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="clipcut-audio-style-apply-btn"
            onClick={() => {
              onPatch({}, true);
              onClose();
            }}
            className="min-h-[32px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>Simpan & Terapkan</span>
          </button>
          <button
            type="button"
            aria-label="Tutup panel Audio & Gaya"
            onClick={onClose}
            className="h-8 w-8 rounded-xl bg-white/5 hover:bg-white/15 text-zinc-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="overflow-y-auto pr-0.5 space-y-3.5 text-xs">
        {/* AUDIO MIXER */}
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-cyan-300">
            <Music className="w-3.5 h-3.5" />
            <span>Mixer Audio & Musik</span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onPatch({ voMastering: !audioStyleState.voMastering }, false)}
              className={`min-h-[36px] px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                audioStyleState.voMastering
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                  : 'bg-white/5 border-white/10 text-zinc-300'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5 shrink-0" />
              <span>VO Jernih</span>
            </button>

            <button
              type="button"
              onClick={() => onPatch({ bgmAktif: !audioStyleState.bgmAktif }, false)}
              className={`min-h-[36px] px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                audioStyleState.bgmAktif
                  ? 'bg-blue-600/30 border-blue-400 text-white'
                  : 'bg-white/5 border-white/10 text-zinc-300'
              }`}
            >
              <Music className="w-3.5 h-3.5 shrink-0" />
              <span>BGM {audioStyleState.bgmAktif ? 'On' : 'Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => onPatch({ sfxAktif: !audioStyleState.sfxAktif }, false)}
              className={`min-h-[36px] px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                audioStyleState.sfxAktif
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'bg-white/5 border-white/10 text-zinc-300'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>SFX {audioStyleState.sfxAktif ? 'On' : 'Off'}</span>
            </button>
          </div>

          {/* BGM File Picker + Always-Visible Music Uploader */}
          <div className="space-y-2 pt-1">
            <input
              ref={bgmInputRef}
              type="file"
              multiple
              accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0 && onUploadBgmFiles) {
                  onUploadBgmFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <div className="flex items-end gap-2">
              <div className="flex-1 min-w-0">
                <label className="block text-[10.5px] font-bold text-zinc-400 mb-1">
                  Pilihan Musik Latar (BGM)
                </label>
                <select
                  value={audioStyleState.bgmFile || ''}
                  disabled={!audioStyleState.bgmAktif}
                  onChange={(e) =>
                    onPatch({ bgmFile: e.target.value ? e.target.value : null }, false)
                  }
                  className="w-full h-9 px-2.5 rounded-xl bg-[#0D1322] border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-400 disabled:opacity-45"
                >
                  <option value="">
                    {bgmFiles.length > 0
                      ? 'Otomatis Sesuai Mood Proyek'
                      : 'Belum ada musik — unggah di samping'}
                  </option>
                  {bgmFiles.map((file) => (
                    <option key={file} value={file}>
                      {file}
                    </option>
                  ))}
                </select>
              </div>

              {onUploadBgmFiles && (
                <button
                  type="button"
                  data-testid="clipcut-audio-style-upload-bgm-btn"
                  disabled={uploadingBgm}
                  onClick={() => bgmInputRef.current?.click()}
                  className="h-9 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {uploadingBgm ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{uploadingBgm ? 'Mengunggah...' : '+ Unggah Musik'}</span>
                </button>
              )}
            </div>

            {audioStyleState.bgmAktif && bgmFiles.length === 0 && onUploadBgmFiles && (
              <button
                type="button"
                data-testid="clipcut-audio-style-empty-bgm-cta"
                disabled={uploadingBgm}
                onClick={() => bgmInputRef.current?.click()}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-dashed border-cyan-400/60 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 text-[11px] font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
              >
                {uploadingBgm ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>Belum ada musik BGM — ketuk untuk unggah MP3 / WAV</span>
              </button>
            )}

            {audioStyleState.bgmAktif && (
              <div>
                <div className="flex items-center justify-between text-[10.5px] font-bold text-zinc-300 mb-1">
                  <span>Volume BGM</span>
                  <span className="tabular-nums text-cyan-300">{volPct}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={60}
                  step={1}
                  value={Math.max(5, Math.min(60, volPct))}
                  onChange={(e) =>
                    onPatch({ bgmVol: Number(e.target.value) / 100 }, false)
                  }
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>
            )}
          </div>
        </div>

        {/* VISUAL, FRAMING, COLOR & TRANSITION */}
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-amber-300">
            <Palette className="w-3.5 h-3.5" />
            <span>Bingkai, Warna & Transisi</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">Mode Bingkai 9:16</span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: 'crop', label: 'Crop Penuh' },
                    { id: 'blur', label: 'Latar Blur' },
                  ] as Array<{ id: ModeBingkai; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onPatch({ modeBingkai: m.id }, false)}
                    className={`min-h-[34px] px-2 rounded-xl text-[11px] font-bold border cursor-pointer whitespace-nowrap ${
                      modeBingkai === m.id
                        ? 'bg-blue-600 border-blue-400 text-white'
                        : 'bg-white/5 border-white/10 text-zinc-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">Vignette Sinematik</span>
              <button
                type="button"
                onClick={() => onPatch({ efekVignette: !efekVignette }, false)}
                className={`w-full min-h-[34px] px-3 rounded-xl text-[11px] font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  efekVignette
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                    : 'bg-white/5 border-white/10 text-zinc-300'
                }`}
              >
                <Film className="w-3.5 h-3.5 shrink-0" />
                <span>{efekVignette ? 'Vignette Aktif' : 'Nonaktif'}</span>
              </button>
            </div>
          </div>

          <div>
            <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">Profil Warna</span>
            <div className="grid grid-cols-2 gap-1.5">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onPatch({ profilWarna: c.id }, false)}
                  className={`min-h-[34px] px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                    audioStyleState.profilWarna === c.id
                      ? 'bg-blue-600/25 border-cyan-400 text-white'
                      : 'bg-white/5 border-white/10 text-zinc-300'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${c.swatch}`} />
                  <span className="truncate">{c.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">
              Gerak Kamera Digital (Motion Preset)
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {MOTION_PRESET_OPTIONS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  title={m.hint}
                  onClick={() => onPatch({ motionPreset: m.value }, false)}
                  className={`min-h-[38px] px-2 py-1 rounded-xl border text-left cursor-pointer transition-colors ${
                    (audioStyleState.motionPreset || 'dynamic') === m.value
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-white/5 border-white/10 text-zinc-300 hover:border-white/25'
                  }`}
                >
                  <div className="text-[10.5px] font-extrabold truncate">{m.label}</div>
                  <div className="text-[9px] text-zinc-400 truncate">{m.badge}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">Gaya Transisi Klip</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
              {TRANSITION_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onPatch({ transisiGaya: t.id }, false)}
                  className={`min-h-[34px] px-2 rounded-xl border text-[10.5px] font-bold cursor-pointer whitespace-nowrap ${
                    audioStyleState.transisiGaya === t.id
                      ? 'bg-blue-600 border-blue-400 text-white'
                      : 'bg-white/5 border-white/10 text-zinc-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* TYPOGRAPHY & WATERMARK */}
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-300">
            <Type className="w-3.5 h-3.5" />
            <span>Tipografi & Watermark</span>
          </div>

          <div>
            <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">Gaya Huruf Video</span>
            <div className="grid grid-cols-3 gap-1">
              {FONT_OPTIONS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onPatch({ fontGaya: f.id }, false)}
                  className={`min-h-[34px] px-2 rounded-xl border text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                    audioStyleState.fontGaya === f.id
                      ? 'bg-blue-600 border-blue-400 text-white'
                      : 'bg-white/5 border-white/10 text-zinc-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[10.5px] font-bold text-zinc-400 mb-1">
                Teks Watermark (@akun)
              </label>
              <input
                type="text"
                value={audioStyleState.watermarkText}
                onChange={(e) => onPatch({ watermarkText: e.target.value }, false)}
                placeholder="@toko_kamu"
                className="w-full h-9 px-2.5 rounded-xl bg-white/5 border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <span className="block text-[10.5px] font-bold text-zinc-400 mb-1">Posisi Watermark</span>
              <div className="grid grid-cols-3 gap-1">
                {WATERMARK_POSITIONS.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => onPatch({ watermarkPosisi: w.id }, false)}
                    className={`min-h-[36px] px-1 rounded-xl border text-[10px] font-bold cursor-pointer whitespace-nowrap ${
                      audioStyleState.watermarkPosisi === w.id
                        ? 'bg-blue-600 border-blue-400 text-white'
                        : 'bg-white/5 border-white/10 text-zinc-300'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
