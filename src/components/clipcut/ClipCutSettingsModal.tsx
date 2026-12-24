/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  HardDriveDownload,
  Loader2,
  Palette,
  RotateCcw,
  Save,
  Server,
  Settings2,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import {
  isLocalClipcutForced,
  isLocalClipcutMode,
  setForceLocalClipcutMode,
  setRuntimeLocalFallback,
} from '../../services/clipcutLocalMode';
import type {
  BrandKitSettings,
  ColorLookPreset,
  CtaAnimasi,
  CtaGaya,
  CtaWarnaTema,
  EditStylePreset,
  FontGaya,
  HookAnimasi,
  HookGaya,
  HookWarna,
  ModeBingkai,
  MotionPresetId,
  OutputNamingFormat,
  PlatformTarget,
  RenderQualityPreset,
  StudioSettingsInfo,
  SubtitleUkuranPreset,
  TransisiGaya,
  WatermarkPosisi,
} from '../../types/clipcut';
import {
  COLOR_LOOK_OPTIONS,
  EDIT_STYLE_PRESETS,
  MOTION_PRESET_OPTIONS,
  TRANSISI_GAYA_OPTIONS,
} from '../../utils/clipcutPresets';
import {
  DEFAULT_CLOUD_BACKEND,
  getCustomBackendUrl,
  isMobileApp,
  setCustomBackendUrl,
  testBackendConnection,
} from '../../utils/api';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import {
  getAlwaysFreshPreference,
  OPEN_FRESH_RESET_MODAL_EVENT,
  setAlwaysFreshPreference,
} from '../../utils/workspaceReset';
import { DirBrowserModal, SwitchField } from './ClipCutUiPrimitives';

const DEFAULT_BRAND_KIT: BrandKitSettings = {
  enabled: false,
  auto_apply_new_campaign: true,
  platform_target: 'universal',
  mode_bingkai: 'crop',
  gaya_edit: 'review_jujur',
  profil_warna: 'natural_crisp',
  transisi_gaya: 'none',
  motion_preset: 'dynamic',
  efek_vignette: false,
  hook_gaya_teks: 'box_kontras',
  hook_warna_tekanan: 'kuning',
  hook_animasi_mode: 'instant_pop',
  cta_text_default: 'Cek keranjang sekarang sebelum kehabisan!',
  cta_gaya_visual: 'floating_pill',
  cta_warna_tema: 'coral_amber',
  cta_animasi: 'shimmer_pop',
  subtitle_ukuran: 'sedang',
  subtitle_posisi: 'standar',
  font_gaya: 'tebal_modern',
  watermark_text: '',
  watermark_posisi: 'kanan_atas',
  bgm_aktif: true,
  bgm_volume: 0.22,
  sfx_aktif: true,
  vo_mastering: true,
};

interface ClipCutSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onOpenFreshReset?: () => void;
}

export const ClipCutSettingsModal: React.FC<ClipCutSettingsModalProps> = ({
  open,
  onClose,
  onSaved,
  notify,
  onOpenFreshReset,
}) => {
  const [activeTab, setActiveTab] = useState<'render' | 'brand_kit'>('render');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [info, setInfo] = useState<StudioSettingsInfo | null>(null);
  const [outputDir, setOutputDir] = useState('');
  const [naming, setNaming] = useState<OutputNamingFormat>('product_title');
  const [quality, setQuality] = useState<RenderQualityPreset>('standar_1080p');
  const [workers, setWorkers] = useState(1);
  const [brandKit, setBrandKit] = useState<BrandKitSettings>(DEFAULT_BRAND_KIT);
  const [dirBrowserOpen, setDirBrowserOpen] = useState(false);
  const [showAdvancedServer, setShowAdvancedServer] = useState(false);
  const [alwaysFreshOnNewSession, setAlwaysFreshOnNewSession] = useState(() =>
    getAlwaysFreshPreference()
  );

  const [backendUrlInput, setBackendUrlInput] = useState('');
  const [forceLocalMode, setForceLocalMode] = useState(false);
  const [testingBackend, setTestingBackend] = useState(false);
  const [backendPingResult, setBackendPingResult] = useState<{
    ok: boolean;
    latencyMs?: number;
    supportsClipcut?: boolean;
    error?: string;
  } | null>(null);

  const mobile = isMobileApp();
  const localActive =
    forceLocalMode || (mobile && !backendUrlInput.trim()) || isLocalClipcutMode();
  const hideLocalFs = mobile || localActive || info?.capabilities?.local_fs_picker === false;

  const patchBrandKit = (partial: Partial<BrandKitSettings>) => {
    setBrandKit((prev) => ({ ...prev, ...partial }));
  };

  const load = async () => {
    setLoading(true);
    setBackendUrlInput(getCustomBackendUrl());
    setForceLocalMode(isLocalClipcutForced());
    setBackendPingResult(null);
    try {
      const res = await clipcutApi.getStudioSettings();
      setInfo(res);
      setOutputDir(res.output_dir);
      setNaming(res.studio_settings.output_naming_format);
      setQuality(res.studio_settings.render_quality_preset);
      setWorkers(res.studio_settings.jumlah_worker_render || 1);
      setBrandKit({
        ...DEFAULT_BRAND_KIT,
        ...(res.studio_settings.brand_kit || {}),
      });
    } catch (err: any) {
      notify(err.message || 'Gagal memuat pengaturan studio', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setActiveTab('render');
      void load();
    }
  }, [open]);

  if (!open) return null;

  const handleTestBackend = async () => {
    setTestingBackend(true);
    setBackendPingResult(null);
    try {
      const target = backendUrlInput.trim() || DEFAULT_CLOUD_BACKEND;
      const res = await testBackendConnection(target);
      setBackendPingResult(res);
    } finally {
      setTestingBackend(false);
    }
  };

  const handleSave = async (resetDir = false) => {
    setSaving(true);
    try {
      const normalizedBackend = setCustomBackendUrl(backendUrlInput);
      setBackendUrlInput(normalizedBackend);
      if (!forceLocalMode) {
        setRuntimeLocalFallback(null);
      }
      setForceLocalClipcutMode(forceLocalMode);

      await clipcutApi.saveStudioSettings({
        ...(resetDir ? { reset_dir: true } : { output_dir: outputDir.trim() || undefined }),
        output_naming_format: naming,
        render_quality_preset: quality,
        jumlah_worker_render: workers,
        brand_kit: brandKit,
      });
      notify('Pengaturan studio & Brand Kit disimpan.', 'success');
      onSaved();
      onClose();
    } catch (err: any) {
      notify(err.message || 'Gagal menyimpan pengaturan studio', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between bg-slate-50 dark:bg-[#0F1524]">
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-blue-600 dark:text-sky-400" />
            <h3 className="text-sm font-extrabold text-[#0F1E45] dark:text-white">
              Setelan Studio &amp; Brand Kit Global
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="px-5 pt-2.5 border-b border-slate-200 dark:border-zinc-800 flex items-center gap-2 bg-white dark:bg-[#141A29]">
          <button
            type="button"
            data-testid="clipcut-settings-tab-render"
            onClick={() => setActiveTab('render')}
            className={`h-9 px-3 border-b-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              activeTab === 'render'
                ? 'border-blue-600 text-blue-600 dark:text-sky-400 dark:border-sky-400'
                : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span>Mesin Render &amp; Storage</span>
          </button>
          <button
            type="button"
            data-testid="clipcut-settings-tab-brand-kit"
            onClick={() => setActiveTab('brand_kit')}
            className={`h-9 px-3 border-b-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              activeTab === 'brand_kit'
                ? 'border-blue-600 text-blue-600 dark:text-sky-400 dark:border-sky-400'
                : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Brand Kit Global{brandKit.enabled ? ' · Aktif' : ''}</span>
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {loading ? (
            <div className="py-10 flex items-center justify-center text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin mr-2" />
              <span className="text-xs">Memuat pengaturan...</span>
            </div>
          ) : activeTab === 'render' ? (
            <>
              <div>
                <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-2">
                  Kualitas Render Output
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'cepat_720p',
                      label: '720p Cepat',
                      hint: 'Ringan & cepat untuk batch besar',
                    },
                    {
                      id: 'standar_1080p',
                      label: '1080p Standar',
                      hint: 'Rekomendasi TikTok & Reels',
                    },
                    {
                      id: 'tinggi_1080p',
                      label: '1080p Tajam',
                      hint: 'Bitrate & ketajaman tertinggi',
                    },
                  ].map((opt) => {
                    const selected = quality === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setQuality(opt.id as RenderQualityPreset)}
                        className={`min-h-[60px] px-3 py-2.5 rounded-xl border text-left cursor-pointer transition-colors flex flex-col justify-center gap-0.5 ${
                          selected
                            ? 'border-[#1677FF] bg-blue-50/85 dark:border-sky-400 dark:bg-sky-950/40 ring-1 ring-blue-500/15'
                            : 'border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 hover:border-slate-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        <span className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-extrabold text-[#0F1E45] dark:text-white">
                            {opt.label}
                          </span>
                          {selected && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#1677FF] dark:text-sky-400 shrink-0" />
                          )}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
                          {opt.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1.5">
                    Format Penamaan Output
                  </label>
                  <select
                    value={naming}
                    onChange={(e) => setNaming(e.target.value as OutputNamingFormat)}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="hierarchy">Hierarki Lengkap (CelanaFormal_JumboPria_G02_S03_Problem.mp4)</option>
                    <option value="product_title">Tag Proyek + Kode + Konsep (SerumVitC_S01_Judul.mp4)</option>
                    <option value="order_title">Kode Skrip + Konsep (S01_Judul.mp4)</option>
                    <option value="date_product">Tanggal + Tag Proyek + Kode</option>
                    <option value="id">ID Video Internal</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1.5">
                    Worker Render Paralel
                  </label>
                  <select
                    value={workers}
                    onChange={(e) => setWorkers(Number(e.target.value))}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value={1}>1 Worker (Stabil & Hemat CPU)</option>
                    <option value={2}>2 Worker (Seimbang)</option>
                    <option value={3}>3 Worker (Server Tinggi)</option>
                  </select>
                </div>
              </div>

              {hideLocalFs ? (
                <div className="py-2 flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300">
                  <Smartphone className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
                  <span>
                    {mobile
                      ? 'Video tersimpan ke Galeri (Movies/KataKlip) & ZIP ke Download/KataKlip.'
                      : 'Unduh video atau paket ZIP langsung ke perangkat melalui browser.'}
                  </span>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                      Folder Simpan Output
                    </label>
                    <button
                      type="button"
                      disabled={saving || loading}
                      onClick={() => void handleSave(true)}
                      className="text-[11px] font-bold text-slate-500 hover:text-blue-600 dark:hover:text-sky-400 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset Default</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      title={outputDir || info?.default_output_dir || ''}
                      className="flex-1 min-w-0 min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/70 text-xs font-medium text-slate-700 dark:text-zinc-200 flex items-center gap-2"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                      <span className="truncate">
                        {outputDir || info?.default_output_dir || 'Folder output bawaan'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDirBrowserOpen(true)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#1677FF] hover:bg-[#1262D6] text-xs font-bold text-white cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Pilih Folder</span>
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                    Klik Pilih Folder untuk langsung memilih lokasi hasil render tanpa mengetik kode path.
                  </p>
                </div>
              )}

              <div className="text-[11px] text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                <HardDriveDownload className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>Gunakan tombol Unduh MP4 atau Backup ZIP untuk menyimpan cadangan permanen ke perangkat.</span>
              </div>

              {/* Koneksi Server Lanjutan (tertutup bawaan agar ringkas) */}
              <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-3">
                <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={showAdvancedServer}
                    onClick={() => setShowAdvancedServer((v) => !v)}
                    className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left bg-slate-50/70 dark:bg-zinc-900/40 hover:bg-slate-100/70 dark:hover:bg-zinc-900/70 cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Server className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                      <span className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200 truncate">
                        Koneksi Server Lanjutan
                      </span>
                    </span>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1 shrink-0">
                      <span>{showAdvancedServer ? 'Tutup' : 'Atur'}</span>
                      {showAdvancedServer ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {showAdvancedServer && (
                    <div className="p-3 border-t border-slate-200/80 dark:border-zinc-800 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0F1E45] dark:text-white flex items-center gap-1.5">
                            <Smartphone className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
                            <span>Mode Lokal Perangkat (Tanpa Server)</span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            Edit &amp; render langsung di perangkat via IndexedDB + WebCodecs.
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          aria-label="Aktifkan Mode Lokal Perangkat"
                          checked={forceLocalMode || (mobile && !backendUrlInput.trim())}
                          disabled={mobile && !backendUrlInput.trim()}
                          onChange={(e) => setForceLocalMode(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer disabled:opacity-60 shrink-0"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200 inline-flex items-center gap-1.5">
                            <Server className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                            <span>Server Backend Opsional (FFmpeg)</span>
                          </label>
                          {backendUrlInput && (
                            <button
                              type="button"
                              onClick={() => {
                                setBackendUrlInput('');
                                setCustomBackendUrl('');
                                setBackendPingResult(null);
                              }}
                              className="text-[11px] font-bold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
                            >
                              {mobile ? 'Pakai Mode Lokal' : 'Reset'}
                            </button>
                          )}
                        </div>

                        <div className="flex gap-2">
                          <input
                            type="url"
                            value={backendUrlInput}
                            onChange={(e) => {
                              setBackendUrlInput(e.target.value);
                              setBackendPingResult(null);
                            }}
                            placeholder={mobile ? 'Kosongkan untuk Mode Lokal HP' : DEFAULT_CLOUD_BACKEND}
                            className={`flex-1 h-9 px-3 rounded-xl text-xs font-mono ${GLOBAL_THEME_SURFACES.neutralInput}`}
                          />
                          <button
                            type="button"
                            disabled={testingBackend}
                            onClick={() => void handleTestBackend()}
                            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                          >
                            {testingBackend ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Wifi className="w-3.5 h-3.5" />
                            )}
                            <span>Tes</span>
                          </button>
                        </div>
                      </div>

                      {backendPingResult && (
                        <div
                          className={`px-3 py-2 rounded-xl text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2 ${
                            backendPingResult.ok && backendPingResult.supportsClipcut !== false
                              ? 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              : backendPingResult.ok
                                ? 'bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                : 'bg-rose-50 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            {backendPingResult.ok && backendPingResult.supportsClipcut !== false ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Server terhubung ({backendPingResult.latencyMs} ms) · FFmpeg siap</span>
                              </>
                            ) : backendPingResult.ok ? (
                              <span>
                                Server terhubung ({backendPingResult.latencyMs} ms), FFmpeg tidak tersedia.
                              </span>
                            ) : (
                              <span>Gagal terhubung: {backendPingResult.error || 'Timeout'}</span>
                            )}
                          </div>
                          {(!backendPingResult.ok || backendPingResult.supportsClipcut === false) && (
                            <button
                              type="button"
                              onClick={() => {
                                setForceLocalMode(true);
                                setForceLocalClipcutMode(true);
                                if (mobile) {
                                  setBackendUrlInput('');
                                  setCustomBackendUrl('');
                                }
                                notify('Mode Lokal Perangkat diaktifkan. Klik Simpan.', 'info');
                              }}
                              className="px-2 py-1 rounded-lg bg-white/80 dark:bg-zinc-900 border border-current text-[10px] font-extrabold cursor-pointer shrink-0"
                            >
                              Pakai Mode Lokal
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Preferensi Fresh Start & Reset Total */}
                <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-2.5">
                  <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 px-3">
                    <SwitchField
                      flat
                      label="Selalu Fresh saat Buka Baru"
                      hint="Awali sesi tab baru dengan form kosong tanpa menghapus proyek tersimpan"
                      checked={alwaysFreshOnNewSession}
                      onChange={(v) => {
                        setAlwaysFreshOnNewSession(v);
                        setAlwaysFreshPreference(v);
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="clipcut-settings-fresh-reset-btn"
                    onClick={() => {
                      onClose();
                      if (onOpenFreshReset) {
                        onOpenFreshReset();
                      } else if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent(OPEN_FRESH_RESET_MODAL_EVENT));
                      }
                    }}
                    className="w-full h-9 px-3 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/75 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>Mulai Fresh / Reset Total Ruang Kerja</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div data-testid="clipcut-brand-kit-panel" className="space-y-4">
              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-800 px-3">
                <SwitchField
                  flat
                  label="Aktifkan Brand Kit Global"
                  hint="Simpan standar warna, watermark, font, dan audio brand Anda"
                  checked={brandKit.enabled}
                  onChange={(v) => patchBrandKit({ enabled: v })}
                />
                <SwitchField
                  flat
                  label="Otomatis Terapkan ke Proyek Baru"
                  hint="Proyek baru langsung mewarisi gaya Brand Kit ini"
                  checked={brandKit.auto_apply_new_campaign}
                  onChange={(v) => patchBrandKit({ auto_apply_new_campaign: v })}
                  disabled={!brandKit.enabled}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-bold mb-1">Platform Utama</label>
                  <select
                    value={brandKit.platform_target}
                    onChange={(e) => patchBrandKit({ platform_target: e.target.value as PlatformTarget })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="universal">Universal 9:16</option>
                    <option value="tiktok">TikTok Affiliate</option>
                    <option value="shopee">Shopee Video</option>
                    <option value="reels">Instagram Reels</option>
                    <option value="shorts">YouTube Shorts</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Mode Bingkai 9:16</label>
                  <select
                    value={brandKit.mode_bingkai}
                    onChange={(e) => patchBrandKit({ mode_bingkai: e.target.value as ModeBingkai })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="crop">Auto Crop Penuh 9:16</option>
                    <option value="blur">Fit + Background Blur</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Preset Gaya Editing</label>
                  <select
                    value={brandKit.gaya_edit}
                    onChange={(e) => patchBrandKit({ gaya_edit: e.target.value as EditStylePreset })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    {EDIT_STYLE_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nama}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-xs font-bold mb-1">Profil Warna</label>
                  <select
                    value={brandKit.profil_warna}
                    onChange={(e) => patchBrandKit({ profil_warna: e.target.value as ColorLookPreset })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    {COLOR_LOOK_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Gerak Kamera Default</label>
                  <select
                    value={brandKit.motion_preset || 'dynamic'}
                    onChange={(e) => patchBrandKit({ motion_preset: e.target.value as MotionPresetId })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    {MOTION_PRESET_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label} ({o.badge})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Gaya Transisi</label>
                  <select
                    value={brandKit.transisi_gaya}
                    onChange={(e) => patchBrandKit({ transisi_gaya: e.target.value as TransisiGaya })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    {TRANSISI_GAYA_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Gaya Font</label>
                  <select
                    value={brandKit.font_gaya}
                    onChange={(e) => patchBrandKit({ font_gaya: e.target.value as FontGaya })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="tebal_modern">Tebal Modern</option>
                    <option value="rounded">Rounded</option>
                    <option value="minimalis">Minimalis</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
                <div>
                  <label className="block text-xs font-bold mb-1">Watermark Akun Brand</label>
                  <input
                    type="text"
                    value={brandKit.watermark_text}
                    onChange={(e) => patchBrandKit({ watermark_text: e.target.value })}
                    placeholder="Contoh: @brandkamu"
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Posisi Watermark</label>
                  <select
                    value={brandKit.watermark_posisi}
                    onChange={(e) => patchBrandKit({ watermark_posisi: e.target.value as WatermarkPosisi })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="kanan_atas">Kanan Atas</option>
                    <option value="kiri_atas">Kiri Atas</option>
                    <option value="bawah_kanan">Bawah Kanan</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-bold mb-1">Warna Hook</label>
                  <select
                    value={brandKit.hook_warna_tekanan}
                    onChange={(e) => patchBrandKit({ hook_warna_tekanan: e.target.value as HookWarna })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="kuning">Kuning Kontras</option>
                    <option value="merah">Merah Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Gaya Kotak Hook</label>
                  <select
                    value={brandKit.hook_gaya_teks}
                    onChange={(e) => patchBrandKit({ hook_gaya_teks: e.target.value as HookGaya })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="box_kontras">Box Kontras</option>
                    <option value="outline">Teks Outline</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Animasi Hook</label>
                  <select
                    value={brandKit.hook_animasi_mode}
                    onChange={(e) => patchBrandKit({ hook_animasi_mode: e.target.value as HookAnimasi })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="instant_pop">Instant Pop</option>
                    <option value="ketik_cepat">Ketik Cepat</option>
                    <option value="statis">Statis</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
                <div>
                  <label className="block text-xs font-bold mb-1">Teks CTA Standar</label>
                  <input
                    type="text"
                    value={brandKit.cta_text_default}
                    onChange={(e) => patchBrandKit({ cta_text_default: e.target.value })}
                    placeholder="Cek keranjang sekarang!"
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold mb-1">Gaya CTA</label>
                    <select
                      value={brandKit.cta_gaya_visual}
                      onChange={(e) => patchBrandKit({ cta_gaya_visual: e.target.value as CtaGaya })}
                      className={`w-full h-9 px-2 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                    >
                      <option value="floating_pill">Floating Pill</option>
                      <option value="dual_card">Dual Card</option>
                      <option value="center_spotlight">Center Spotlight</option>
                      <option value="glass_banner">Glass Banner</option>
                      <option value="promo_ribbon">Promo Ribbon</option>
                      <option value="cursor_tap">Cursor Tap</option>
                      <option value="pill_minimal">Pill Minimal</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">Warna CTA</label>
                    <select
                      value={brandKit.cta_warna_tema}
                      onChange={(e) => patchBrandKit({ cta_warna_tema: e.target.value as CtaWarnaTema })}
                      className={`w-full h-9 px-2 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                    >
                      <option value="coral_amber">Coral Amber</option>
                      <option value="neutral_contrast">Neutral</option>
                      <option value="emerald_trust">Emerald</option>
                      <option value="dark_glass">Dark Glass</option>
                      <option value="gold_accent">Gold</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold mb-1">Ukuran Subtitle</label>
                  <select
                    value={brandKit.subtitle_ukuran}
                    onChange={(e) => patchBrandKit({ subtitle_ukuran: e.target.value as SubtitleUkuranPreset })}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="kecil">Kecil</option>
                    <option value="sedang">Sedang</option>
                    <option value="besar">Besar</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Volume BGM ({Math.round(brandKit.bgm_volume * 100)}%)
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="0.6"
                    step="0.02"
                    value={brandKit.bgm_volume}
                    onChange={(e) => patchBrandKit({ bgm_volume: Number(e.target.value) })}
                    className="w-full mt-2 cursor-pointer"
                  />
                </div>
              </div>

              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-800 px-3">
                <SwitchField
                  flat
                  label="Efek Vignette"
                  checked={brandKit.efek_vignette}
                  onChange={(v) => patchBrandKit({ efek_vignette: v })}
                />
                <SwitchField
                  flat
                  label="Musik Latar (BGM)"
                  checked={brandKit.bgm_aktif}
                  onChange={(v) => patchBrandKit({ bgm_aktif: v })}
                />
                <SwitchField
                  flat
                  label="Efek Suara (SFX)"
                  checked={brandKit.sfx_aktif}
                  onChange={(v) => patchBrandKit({ sfx_aktif: v })}
                />
                <SwitchField
                  flat
                  label="VO Mastering"
                  checked={brandKit.vo_mastering}
                  onChange={(v) => patchBrandKit({ vo_mastering: v })}
                />
              </div>

              <input
                type="hidden"
                value={brandKit.cta_animasi}
                readOnly
              />
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-end gap-2 bg-slate-50 dark:bg-[#0F1524]">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void handleSave(false)}
            className="h-9 px-4 rounded-xl bg-[#1677FF] hover:bg-[#1262D6] text-xs font-bold text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-xs"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Simpan Pengaturan
          </button>
        </div>
      </div>

      {!hideLocalFs && (
        <DirBrowserModal
          open={dirBrowserOpen}
          title="Pilih Folder Output"
          initialPath={outputDir}
          onSelect={(p) => setOutputDir(p)}
          onClose={() => setDirBrowserOpen(false)}
        />
      )}
    </div>
  );
};
