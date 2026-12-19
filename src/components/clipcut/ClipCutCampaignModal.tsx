/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  MoreHorizontal,
  Palette,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import type {
  CampaignConfig,
  CampaignSummary,
  ClipcutSourceOrigin,
  ColorLookPreset,
  CtaAnimasi,
  CtaGaya,
  CtaIkon,
  CtaJenis,
  CtaPosisi,
  CtaSfxPreset,
  CtaWarnaTema,
  CustomEditPreset,
  EditStylePreset,
  EfekLayoutBukti,
  FontGaya,
  HookAnimasi,
  HookGaya,
  HookWarna,
  ModeBingkai,
  MotionPresetId,
  PlatformTarget,
  ProjectTemplate,
  QueueState,
  RitmeEditing,
  SubtitlePosisi,
  SubtitleUkuranPreset,
  TransisiGaya,
  WatermarkPosisi,
} from '../../types/clipcut';
import {
  COLOR_LOOK_OPTIONS,
  EDIT_STYLE_PRESETS,
  EFEK_LAYOUT_BUKTI_OPTIONS,
  MOTION_PRESET_OPTIONS,
  TRANSISI_GAYA_OPTIONS,
  recommendEditStylePreset,
} from '../../utils/clipcutPresets';
import { getMotionPresetMeta } from '../../../shared/clipcutCameraMotion';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { SwitchField } from './ClipCutUiPrimitives';

interface ClipCutCampaignModalProps {
  open: boolean;
  editing: CampaignSummary | null;
  templates: ProjectTemplate[];
  existingCampaigns?: CampaignSummary[];
  gagaswaraProjectId?: string;
  sourceOrigin?: ClipcutSourceOrigin;
  onClose: () => void;
  onSaved: (saved: CampaignSummary) => void;
  onAppliedAndQueued?: (campaignId: string, queueState?: QueueState | null) => void;
  onTemplatesChanged: () => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const ClipCutCampaignModal: React.FC<ClipCutCampaignModalProps> = ({
  open,
  editing,
  templates,
  existingCampaigns = [],
  gagaswaraProjectId,
  sourceOrigin = 'manual',
  onClose,
  onSaved,
  onAppliedAndQueued,
  onTemplatesChanged,
  notify,
}) => {
  const [section, setSection] = useState<'gaya' | 'hook_cta' | 'audio_sub' | 'autopair'>(
    'gaya'
  );
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reapplyingMode, setReapplyingMode] = useState<'unrendered' | 'rerender_all' | null>(null);
  const [reapplyMenuOpen, setReapplyMenuOpen] = useState(false);
  const [inheritSourceKey, setInheritSourceKey] = useState<string>('');
  const [loadingBrandKit, setLoadingBrandKit] = useState(false);

  const [title, setTitle] = useState('');
  const [namaProduk, setNamaProduk] = useState('');
  const [preset, setPreset] = useState('umum');
  const [platformTarget, setPlatformTarget] = useState<PlatformTarget>('tiktok');
  const [modeBingkai, setModeBingkai] = useState<ModeBingkai>('crop');

  const [gayaEdit, setGayaEdit] = useState<EditStylePreset>('review_jujur');
  const [customPresetId, setCustomPresetId] = useState<string | undefined>(undefined);
  const [customPresets, setCustomPresets] = useState<CustomEditPreset[]>([]);
  const [newPresetName, setNewPresetName] = useState('');
  const [tplName, setTplName] = useState('');

  const [profilWarna, setProfilWarna] = useState<ColorLookPreset>('natural_crisp');
  const [transisiGaya, setTransisiGaya] = useState<TransisiGaya>('none');
  const [motionPreset, setMotionPreset] = useState<MotionPresetId>('dynamic');
  const [efekVignette, setEfekVignette] = useState(false);
  const [efekLayoutBukti, setEfekLayoutBukti] = useState<EfekLayoutBukti>('normal');
  const [efekSpotlightBukti, setEfekSpotlightBukti] = useState(false);
  const [seamlessLoop, setSeamlessLoop] = useState(false);
  const [autoTrimEdgeBlur, setAutoTrimEdgeBlur] = useState(true);
  const [subHighlightBukti, setSubHighlightBukti] = useState(true);
  const [voMastering, setVoMastering] = useState(true);
  const [promoBadgeText, setPromoBadgeText] = useState('');
  const [varAntiDup, setVarAntiDup] = useState(true);

  const [hookText, setHookText] = useState('');
  const [hookWarna, setHookWarna] = useState<HookWarna>('kuning');
  const [hookGaya, setHookGaya] = useState<HookGaya>('box_kontras');
  const [hookAnimasi, setHookAnimasi] = useState<HookAnimasi>('instant_pop');
  const [varHook, setVarHook] = useState(true);

  const [ctaText, setCtaText] = useState('Cek keranjang sekarang sebelum kehabisan!');
  const [ctaJenis, setCtaJenis] = useState<CtaJenis>('keranjang');
  const [ctaGaya, setCtaGaya] = useState<CtaGaya>('floating_pill');
  const [ctaPosisi, setCtaPosisi] = useState<CtaPosisi>('auto');
  const [ctaWarna, setCtaWarna] = useState<CtaWarnaTema>('coral_amber');
  const [ctaIkon, setCtaIkon] = useState<CtaIkon>('auto');
  const [ctaAnimasi, setCtaAnimasi] = useState<CtaAnimasi>('shimmer_pop');
  const [ctaSfxPreset, setCtaSfxPreset] = useState<CtaSfxPreset>('whoosh_click');
  const [ctaAlasan, setCtaAlasan] = useState('');
  const [varCta, setVarCta] = useState(true);

  const [ritme, setRitme] = useState<RitmeEditing>('standar');
  const [speedLift, setSpeedLift] = useState(1.03);
  const [bgmAktif, setBgmAktif] = useState(true);
  const [bgmVolume, setBgmVolume] = useState(0.2);
  const [sfxAktif, setSfxAktif] = useState(true);
  const [bisukanFootage, setBisukanFootage] = useState(true);
  const [subAktif, setSubAktif] = useState(false);
  const [subUkuran, setSubUkuran] = useState<SubtitleUkuranPreset>('sedang');
  const [subPosisi, setSubPosisi] = useState<SubtitlePosisi>('standar');
  const [fontGaya, setFontGaya] = useState<FontGaya>('tebal_modern');
  const [progressBar, setProgressBar] = useState(true);
  const [proofCallout, setProofCallout] = useState(true);
  const [watermarkText, setWatermarkText] = useState('');
  const [watermarkPosisi, setWatermarkPosisi] = useState<WatermarkPosisi>('kanan_atas');

  const [apWajib, setApWajib] = useState(true);
  const [apMinDetail, setApMinDetail] = useState(1);
  const [apMinDemo, setApMinDemo] = useState(1);
  const [apRasio, setApRasio] = useState(1.0);

  const applySettingsObj = (c: Partial<CampaignConfig>) => {
    if (c.preset) setPreset(c.preset);
    if (c.platform_target) setPlatformTarget(c.platform_target);
    if (c.mode_bingkai) setModeBingkai(c.mode_bingkai);
    if (c.gaya_edit) setGayaEdit(c.gaya_edit);
    setCustomPresetId(c.custom_preset_id);
    if (c.profil_warna) setProfilWarna(c.profil_warna);
    if (c.transisi_gaya) setTransisiGaya(c.transisi_gaya);
    if (c.motion_preset) setMotionPreset(c.motion_preset);
    if (c.efek_vignette !== undefined) setEfekVignette(Boolean(c.efek_vignette));
    if (c.efek_layout_bukti) setEfekLayoutBukti(c.efek_layout_bukti);
    if (c.efek_spotlight_bukti !== undefined) setEfekSpotlightBukti(Boolean(c.efek_spotlight_bukti));
    if (c.seamless_loop !== undefined) setSeamlessLoop(Boolean(c.seamless_loop));
    if (c.auto_trim_edge_blur !== undefined) setAutoTrimEdgeBlur(Boolean(c.auto_trim_edge_blur));
    if (c.subtitle_highlight_bukti !== undefined)
      setSubHighlightBukti(Boolean(c.subtitle_highlight_bukti));
    if (c.vo_mastering !== undefined) setVoMastering(Boolean(c.vo_mastering));
    if (c.promo_badge_text !== undefined) setPromoBadgeText(c.promo_badge_text || '');
    if (c.variasi_anti_duplikat !== undefined) setVarAntiDup(Boolean(c.variasi_anti_duplikat));
    if (c.hook_text_default !== undefined) setHookText(c.hook_text_default || '');
    if (c.hook_warna_tekanan) setHookWarna(c.hook_warna_tekanan);
    if (c.hook_gaya_teks) setHookGaya(c.hook_gaya_teks);
    if (c.hook_animasi_mode) setHookAnimasi(c.hook_animasi_mode);
    if (c.variasi_strategi_hook !== undefined) setVarHook(Boolean(c.variasi_strategi_hook));
    if (c.cta_text_default !== undefined) setCtaText(c.cta_text_default || '');
    if (c.cta_jenis) setCtaJenis(c.cta_jenis);
    if (c.cta_gaya_visual) setCtaGaya(c.cta_gaya_visual);
    if (c.cta_posisi) setCtaPosisi(c.cta_posisi);
    if (c.cta_warna_tema) setCtaWarna(c.cta_warna_tema);
    if (c.cta_ikon) setCtaIkon(c.cta_ikon);
    if (c.cta_animasi) setCtaAnimasi(c.cta_animasi);
    if (c.cta_sfx_preset) setCtaSfxPreset(c.cta_sfx_preset);
    if (c.cta_alasan_default !== undefined) setCtaAlasan(c.cta_alasan_default || '');
    if (c.variasi_strategi_cta !== undefined) setVarCta(Boolean(c.variasi_strategi_cta));
    if (c.ritme_editing) setRitme(c.ritme_editing);
    if (typeof c.pacing_speed_lift === 'number') setSpeedLift(c.pacing_speed_lift);
    if (c.bgm_aktif !== undefined) setBgmAktif(Boolean(c.bgm_aktif));
    if (typeof c.bgm_volume === 'number') setBgmVolume(c.bgm_volume);
    if (c.sfx_aktif !== undefined) setSfxAktif(Boolean(c.sfx_aktif));
    if (c.bisukan_audio_footage !== undefined) setBisukanFootage(Boolean(c.bisukan_audio_footage));
    if (c.subtitle_aktif !== undefined) setSubAktif(Boolean(c.subtitle_aktif));
    if (c.subtitle_ukuran) setSubUkuran(c.subtitle_ukuran);
    if (c.subtitle_posisi) setSubPosisi(c.subtitle_posisi);
    if (c.font_gaya) setFontGaya(c.font_gaya);
    if (c.progress_bar_aktif !== undefined) setProgressBar(Boolean(c.progress_bar_aktif));
    if (c.proof_callout_aktif !== undefined) setProofCallout(Boolean(c.proof_callout_aktif));
    if (c.watermark_text !== undefined) setWatermarkText(c.watermark_text || '');
    if (c.watermark_posisi) setWatermarkPosisi(c.watermark_posisi);
    if (c.autopair_wajib_detail_demo !== undefined)
      setApWajib(Boolean(c.autopair_wajib_detail_demo));
    if (typeof c.autopair_min_detail === 'number') setApMinDetail(c.autopair_min_detail);
    if (typeof c.autopair_min_demo === 'number') setApMinDemo(c.autopair_min_demo);
    if (typeof c.autopair_rasio_durasi === 'number') setApRasio(c.autopair_rasio_durasi);
  };

  useEffect(() => {
    if (!open) return;
    setSection('gaya');
    setShowAdvanced(false);
    setReapplyMenuOpen(false);
    setInheritSourceKey('');
    setReapplyingMode(null);
    void clipcutApi
      .listCustomPresets()
      .then((res) => setCustomPresets(res.presets || []))
      .catch(() => {});

    if (editing) {
      setTitle(editing.title || '');
      setNamaProduk(editing.nama_produk || '');
      applySettingsObj(editing);
    } else {
      setTitle('');
      setNamaProduk('');
      applySettingsObj({
        preset: 'umum',
        platform_target: 'tiktok',
        mode_bingkai: 'crop',
        gaya_edit: 'review_jujur',
        profil_warna: 'warm_cozy',
        transisi_gaya: 'none',
        motion_preset: 'dynamic',
        efek_vignette: false,
        efek_layout_bukti: 'normal',
        efek_spotlight_bukti: false,
        seamless_loop: false,
        auto_trim_edge_blur: true,
        subtitle_highlight_bukti: true,
        vo_mastering: true,
        promo_badge_text: '',
        variasi_anti_duplikat: true,
        hook_text_default: '',
        hook_warna_tekanan: 'kuning',
        hook_gaya_teks: 'box_kontras',
        hook_animasi_mode: 'instant_pop',
        variasi_strategi_hook: true,
        cta_text_default: 'Cek keranjang sekarang!',
        cta_jenis: 'keranjang',
        cta_gaya_visual: 'dual_card',
        cta_posisi: 'auto',
        cta_warna_tema: 'neutral_contrast',
        cta_ikon: 'auto',
        cta_animasi: 'tap_pulse',
        cta_sfx_preset: 'whoosh_click',
        cta_alasan_default: '',
        variasi_strategi_cta: true,
        ritme_editing: 'standar',
        pacing_speed_lift: 1.03,
        bgm_aktif: true,
        bgm_volume: 0.2,
        sfx_aktif: true,
        trim_hening_vo: false,
        bisukan_audio_footage: true,
        subtitle_aktif: false,
        subtitle_ukuran: 'sedang',
        subtitle_posisi: 'standar',
        font_gaya: 'rounded',
        progress_bar_aktif: true,
        proof_callout_aktif: true,
        watermark_text: '',
        watermark_posisi: 'kanan_atas',
        autopair_wajib_detail_demo: true,
        autopair_min_detail: 1,
        autopair_min_demo: 1,
        autopair_rasio_durasi: 1.0,
      });
    }
  }, [open, editing?.id]);

  if (!open) return null;

  const applyEditPreset = (presetId: Exclude<EditStylePreset, 'custom'>) => {
    const p = EDIT_STYLE_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    setGayaEdit(p.id);
    setCustomPresetId(undefined);
    setRitme(p.ritme_editing);
    setSpeedLift(p.pacing_speed_lift);
    setProfilWarna(p.profil_warna);
    setTransisiGaya(p.transisi_gaya);
    setEfekVignette(p.efek_vignette);
    setHookGaya(p.hook_gaya_teks);
    setHookAnimasi(p.hook_animasi_mode);
    setHookWarna(p.hook_warna_tekanan);
    setSubUkuran(p.subtitle_ukuran);
    setFontGaya(p.font_gaya);
    setCtaGaya(p.cta_gaya_visual);
    setCtaWarna(p.cta_warna_tema);
    setCtaAnimasi(p.cta_animasi);
    setCtaSfxPreset(p.cta_sfx_preset);
    setProgressBar(p.progress_bar_aktif);
    setProofCallout(p.proof_callout_aktif);
    setBgmAktif(p.bgm_aktif);
    setBgmVolume(p.bgm_volume);
    setSfxAktif(p.sfx_aktif);
    setVoMastering(p.vo_mastering);
  };

  const collectPayload = (): Partial<CampaignConfig> & { title: string } => ({
    title: title.trim(),
    nama_produk: namaProduk.trim() || title.trim(),
    preset,
    platform_target: platformTarget,
    gaya_edit: gayaEdit,
    custom_preset_id: customPresetId,
    profil_warna: profilWarna,
    transisi_gaya: transisiGaya,
    motion_preset: motionPreset,
    efek_vignette: efekVignette,
    efek_layout_bukti: efekLayoutBukti,
    efek_spotlight_bukti: efekSpotlightBukti,
    seamless_loop: seamlessLoop,
    auto_trim_edge_blur: autoTrimEdgeBlur,
    subtitle_highlight_bukti: subHighlightBukti,
    vo_mastering: voMastering,
    promo_badge_text: promoBadgeText.trim(),
    variasi_anti_duplikat: varAntiDup,
    mode_bingkai: modeBingkai,
    hook_text_default: hookText.trim(),
    hook_warna_tekanan: hookWarna,
    hook_gaya_teks: hookGaya,
    hook_animasi_mode: hookAnimasi,
    variasi_strategi_hook: varHook,
    cta_text_default: ctaText.trim() || 'Cek produknya di tautan sekarang!',
    cta_jenis: ctaJenis,
    cta_gaya_visual: ctaGaya,
    cta_posisi: ctaPosisi,
    cta_warna_tema: ctaWarna,
    cta_ikon: ctaIkon,
    cta_animasi: ctaAnimasi,
    cta_sfx_preset: ctaSfxPreset,
    cta_alasan_default: ctaAlasan.trim(),
    variasi_strategi_cta: varCta,
    ritme_editing: ritme,
    pacing_speed_lift: speedLift,
    bgm_aktif: bgmAktif,
    bgm_volume: bgmVolume,
    sfx_aktif: sfxAktif,
    trim_hening_vo: false,
    bisukan_audio_footage: bisukanFootage,
    subtitle_aktif: subAktif,
    subtitle_ukuran: subUkuran,
    subtitle_posisi: subPosisi,
    font_gaya: fontGaya,
    progress_bar_aktif: progressBar,
    proof_callout_aktif: proofCallout,
    watermark_text: watermarkText.trim(),
    watermark_posisi: watermarkPosisi,
    autopair_wajib_detail_demo: apWajib,
    autopair_min_detail: apMinDetail,
    autopair_min_demo: apMinDemo,
    autopair_rasio_durasi: apRasio,
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Nama proyek wajib diisi.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = collectPayload();
      const saved = editing
        ? await clipcutApi.updateCampaign(editing.id, payload)
        : await clipcutApi.createCampaign({
            ...payload,
            gagaswara_project_id: gagaswaraProjectId,
            source_origin: sourceOrigin,
          });
      notify(
        editing ? 'Pengaturan proyek diperbarui.' : `Proyek "${saved.title}" berhasil dibuat.`,
        'success'
      );
      onSaved(saved);
      onClose();
    } catch (err: any) {
      notify(err.message || 'Gagal menyimpan pengaturan proyek', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndReapply = async (mode: 'unrendered' | 'rerender_all') => {
    if (!editing) return;
    if (!title.trim()) {
      notify('Nama proyek wajib diisi.', 'error');
      return;
    }
    setReapplyingMode(mode);
    try {
      const saved = await clipcutApi.updateCampaign(editing.id, collectPayload());
      const res = await clipcutApi.reapplyCampaignSettings(
        editing.id,
        mode,
        mode === 'rerender_all'
      );
      if (mode === 'unrendered') {
        notify(
          res.updated_count > 0
            ? `Setelan disimpan dan diterapkan ke ${res.updated_count} video belum render.`
            : 'Setelan disimpan. Tidak ada video belum render yang perlu diperbarui.',
          'success'
        );
      } else {
        const queuedCount = res.enqueued_count || res.target_video_ids.length;
        notify(
          queuedCount > 0
            ? `Setelan diterapkan & ${queuedCount} video masuk antrean render ulang.`
            : 'Setelan disimpan. Tidak ada video siap render untuk dirender ulang.',
          'success'
        );
        onAppliedAndQueued?.(editing.id, res.queue_state);
      }
      onSaved(saved);
      onClose();
    } catch (err: any) {
      notify(err?.message || 'Gagal menerapkan setelan proyek ke video.', 'error');
    } finally {
      setReapplyingMode(null);
    }
  };

  const handleInheritSettingsChange = (selectedKey: string) => {
    setInheritSourceKey(selectedKey);
    if (!selectedKey) return;
    if (selectedKey.startsWith('camp:')) {
      const cid = selectedKey.slice(5);
      const source = existingCampaigns.find((c) => c.id === cid);
      if (source) {
        applySettingsObj(source);
        notify(`Setelan dari "${source.nama_produk || source.title}" disalin ke formulir.`, 'info');
      }
    } else if (selectedKey.startsWith('tpl:')) {
      const tid = selectedKey.slice(4);
      const tpl = templates.find((t) => t.id === tid);
      if (tpl?.settings) {
        applySettingsObj(tpl.settings);
        notify(`Template "${tpl.name}" diterapkan ke formulir.`, 'info');
      }
    }
  };

  const handleRecommend = () => {
    const rec = recommendEditStylePreset({ preset, namaProduk: namaProduk || title });
    applyEditPreset(rec.preset_id);
    notify(`Rekomendasi: ${rec.nama} — ${rec.alasan}`, 'info');
  };

  const handleSaveCustomPreset = async () => {
    if (!newPresetName.trim()) {
      notify('Masukkan nama preset kustom terlebih dahulu.', 'error');
      return;
    }
    try {
      const saved = await clipcutApi.saveCustomPreset({
        name: newPresetName.trim(),
        settings: collectPayload(),
      });
      setCustomPresets((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
      setCustomPresetId(saved.id);
      setGayaEdit('custom');
      setNewPresetName('');
      notify(`Preset kustom '${saved.name}' disimpan.`, 'success');
    } catch (err: any) {
      notify(err.message || 'Gagal menyimpan preset', 'error');
    }
  };

  const handleSaveTemplate = async () => {
    if (!tplName.trim()) {
      notify('Masukkan nama template proyek.', 'error');
      return;
    }
    try {
      await clipcutApi.saveTemplate(tplName.trim(), { settings: collectPayload() });
      setTplName('');
      onTemplatesChanged();
      notify('Template proyek disimpan.', 'success');
    } catch (err: any) {
      notify(err.message || 'Gagal menyimpan template', 'error');
    }
  };

  const handleApplyBrandKit = async () => {
    setLoadingBrandKit(true);
    try {
      const res = await clipcutApi.getStudioSettings();
      const bk = res.studio_settings.brand_kit;
      if (!bk) {
        notify('Brand Kit Global belum diatur di Setelan Studio.', 'info');
        return;
      }
      applySettingsObj({
        platform_target: bk.platform_target,
        mode_bingkai: bk.mode_bingkai,
        gaya_edit: bk.gaya_edit,
        profil_warna: bk.profil_warna,
        transisi_gaya: bk.transisi_gaya,
        efek_vignette: bk.efek_vignette,
        hook_gaya_teks: bk.hook_gaya_teks,
        hook_warna_tekanan: bk.hook_warna_tekanan,
        hook_animasi_mode: bk.hook_animasi_mode,
        cta_text_default: bk.cta_text_default,
        cta_gaya_visual: bk.cta_gaya_visual,
        cta_warna_tema: bk.cta_warna_tema,
        cta_animasi: bk.cta_animasi,
        subtitle_ukuran: bk.subtitle_ukuran,
        subtitle_posisi: bk.subtitle_posisi,
        font_gaya: bk.font_gaya,
        watermark_text: bk.watermark_text,
        watermark_posisi: bk.watermark_posisi,
        bgm_aktif: bk.bgm_aktif,
        bgm_volume: bk.bgm_volume,
        sfx_aktif: bk.sfx_aktif,
        vo_mastering: bk.vo_mastering,
      });
      notify('Brand Kit Global diterapkan ke formulir proyek. Klik Simpan Perubahan untuk mengunci.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal memuat Brand Kit Global', 'error');
    } finally {
      setLoadingBrandKit(false);
    }
  };

  const platformChoices: Array<{ value: PlatformTarget; label: string }> = [
    { value: 'tiktok', label: 'TikTok' },
    { value: 'shopee', label: 'Shopee' },
    { value: 'reels', label: 'Reels' },
    { value: 'shorts', label: 'Shorts' },
    { value: 'universal', label: 'Universal' },
  ];

  const modalContent = (
    <div
      className="fixed inset-0 z-[1150] flex items-start sm:items-center justify-center overflow-y-auto p-3 sm:p-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-slate-950/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        className="w-full max-w-2xl my-auto bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] sm:max-h-[90dvh]"
      >
        {/* Header bersih */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-[#0F1524] shrink-0">
          <h3 className="text-sm sm:text-base font-extrabold text-[#0F1E45] dark:text-white leading-snug truncate">
            {editing ? `Pengaturan: ${editing.title}` : 'Buat Proyek Baru'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal proyek"
            className="w-8 h-8 rounded-lg hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-500 dark:text-zinc-400 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {/* Quick Setup Row: Subtle link + optional inherit select */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800/80 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                Isi cepat:
              </span>
              <button
                type="button"
                data-testid="clipcut-apply-brand-kit-btn"
                disabled={loadingBrandKit}
                onClick={() => void handleApplyBrandKit()}
                className="font-bold text-[#1677FF] dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {loadingBrandKit ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Palette className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>Terapkan Brand Kit</span>
              </button>
            </div>

            {!editing && (existingCampaigns.length > 0 || templates.length > 0) && (
              <div className="flex items-center gap-1.5 min-w-0 max-w-full sm:max-w-[260px]">
                <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  data-testid="clipcut-inherit-settings-select"
                  value={inheritSourceKey}
                  onChange={(e) => handleInheritSettingsChange(e.target.value)}
                  aria-label="Salin setelan dari proyek lain"
                  className={`w-full h-8 px-2.5 rounded-lg text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                >
                  <option value="">Salin Proyek Lain...</option>
                  {existingCampaigns.length > 0 && (
                    <optgroup label="Proyek Sebelumnya">
                      {existingCampaigns.map((c) => (
                        <option key={c.id} value={`camp:${c.id}`}>
                          {c.nama_produk || c.title} ({c.platform_target})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {templates.length > 0 && (
                    <optgroup label="Template Tersimpan">
                      {templates.map((t) => (
                        <option key={t.id} value={`tpl:${t.id}`}>
                          {t.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            )}
          </div>

          {/* Kebutuhan Inti Proyek */}
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1">
                  Nama Proyek *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Misal: Review Serum Brightening"
                  className={`w-full h-10 px-3 rounded-xl text-xs sm:text-sm ${GLOBAL_THEME_SURFACES.neutralInput}`}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1">
                  Nama Produk (Opsional)
                </label>
                <input
                  type="text"
                  value={namaProduk}
                  onChange={(e) => setNamaProduk(e.target.value)}
                  placeholder="Samakan dengan nama proyek jika kosong"
                  className={`w-full h-10 px-3 rounded-xl text-xs sm:text-sm ${GLOBAL_THEME_SURFACES.neutralInput}`}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1.5">
                Platform
              </label>
              <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800">
                {platformChoices.map((plat) => {
                  const active = platformTarget === plat.value;
                  return (
                    <button
                      key={plat.value}
                      type="button"
                      onClick={() => setPlatformTarget(plat.value)}
                      className={`h-8 px-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer truncate ${
                        active
                          ? 'bg-[#1677FF] text-white shadow-xs'
                          : 'text-slate-600 dark:text-zinc-300 hover:text-[#0F1E45] dark:hover:text-white'
                      }`}
                    >
                      {plat.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1">
                  Kategori Konten
                </label>
                <select
                  value={preset}
                  onChange={(e) => setPreset(e.target.value)}
                  className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                >
                  <option value="umum">Umum / Edukasi</option>
                  <option value="skincare">Skincare / Kecantikan</option>
                  <option value="fashion">Fashion / Pakaian</option>
                  <option value="elektronik">Elektronik / Gadget</option>
                  <option value="rumah_tangga">Rumah Tangga</option>
                  <option value="makanan">Makanan & Minuman</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0F1E45] dark:text-zinc-200 mb-1">
                  Mode Bingkai 9:16
                </label>
                <select
                  value={modeBingkai}
                  onChange={(e) => setModeBingkai(e.target.value as ModeBingkai)}
                  className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                >
                  <option value="crop">Auto Crop Penuh 9:16</option>
                  <option value="blur">Fit + Background Blur</option>
                </select>
              </div>
            </div>
          </div>

          {/* 2. Accordion Pengaturan Lanjutan (Terlipat Secara Default) */}
          <div className="rounded-xl border border-slate-200/90 dark:border-zinc-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="w-full px-3.5 py-2.5 bg-slate-50/80 dark:bg-zinc-900/60 hover:bg-slate-100/80 dark:hover:bg-zinc-900 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
            >
              <span className="text-xs font-bold text-[#0F1E45] dark:text-white">
                Pengaturan Lanjutan (Opsional)
              </span>
              {showAdvanced ? (
                <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
              )}
            </button>

            {showAdvanced && (
              <div className="border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#141A29]">
                <div className="px-3.5 pt-2.5 border-b border-slate-200 dark:border-zinc-800 flex items-center gap-1.5 overflow-x-auto">
                  {[
                    { id: 'gaya', label: 'Gaya & Warna' },
                    { id: 'hook_cta', label: 'Hook & CTA' },
                    { id: 'audio_sub', label: 'Audio & Subtitle' },
                    { id: 'autopair', label: 'Auto-Pair' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSection(tab.id as any)}
                      className={`h-8 px-3 rounded-t-xl text-xs font-bold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                        section === tab.id
                          ? 'border-blue-600 text-blue-600 dark:text-sky-400 dark:border-sky-400'
                          : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-800'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="p-3.5 space-y-4">

          {section === 'gaya' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0F1E45] dark:text-zinc-200">
                  Preset Gaya Editing
                </span>
                <button
                  type="button"
                  onClick={handleRecommend}
                  className="h-8 px-3 rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Rekomendasi Otomatis
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {EDIT_STYLE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyEditPreset(p.id)}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                      gayaEdit === p.id
                        ? 'bg-blue-50/90 dark:bg-blue-950/45 border-blue-500 text-blue-900 dark:text-sky-100'
                        : 'border-slate-200 dark:border-zinc-700 hover:border-blue-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold">{p.nama}</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                        {p.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                      {p.deskripsi}
                    </p>
                  </button>
                ))}
              </div>

              <div className="space-y-1.5 pt-1">
                <span className="text-xs font-bold block">Gerak Kamera Digital</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {MOTION_PRESET_OPTIONS.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      title={m.hint}
                      onClick={() => {
                        setMotionPreset(m.value);
                        const meta = getMotionPresetMeta(m.value);
                        setTransisiGaya(meta.defaultTransisi);
                      }}
                      className={`px-3 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
                        motionPreset === m.value
                          ? 'bg-blue-50/90 dark:bg-blue-950/45 border-blue-500 text-blue-900 dark:text-sky-100'
                          : 'border-slate-200 dark:border-zinc-700 hover:border-blue-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-bold">{m.label}</span>
                        <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400">
                          {m.badge}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Profil Warna</label>
                  <select
                    value={profilWarna}
                    onChange={(e) => setProfilWarna(e.target.value as ColorLookPreset)}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    {COLOR_LOOK_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Gaya Transisi</label>
                  <select
                    value={transisiGaya}
                    onChange={(e) => setTransisiGaya(e.target.value as TransisiGaya)}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    {TRANSISI_GAYA_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Layout Bukti Produk</label>
                  <select
                    value={efekLayoutBukti}
                    onChange={(e) => setEfekLayoutBukti(e.target.value as EfekLayoutBukti)}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    {EFEK_LAYOUT_BUKTI_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-800 px-3">
                <SwitchField
                  flat
                  label="Efek Vignette Halus"
                  checked={efekVignette}
                  onChange={setEfekVignette}
                />
                <SwitchField
                  flat
                  label="Spotlight Klip Bukti"
                  checked={efekSpotlightBukti}
                  onChange={setEfekSpotlightBukti}
                />
                <SwitchField
                  flat
                  label="Seamless Loop Akhir→Awal"
                  checked={seamlessLoop}
                  onChange={setSeamlessLoop}
                />
                <SwitchField
                  flat
                  label="Variasi Anti-Duplikat"
                  hint="Ubah mikro zoom/posisi klip antar video"
                  checked={varAntiDup}
                  onChange={setVarAntiDup}
                />
              </div>

              {/* Custom Presets & Templates */}
              <div className={`${GLOBAL_THEME_SURFACES.neutralSubCard} p-3 space-y-2.5`}>
                <div className="text-xs font-bold text-[#0F1E45] dark:text-white">
                  Simpan Preset Kustom / Template
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder="Nama preset kustom..."
                      className={`flex-1 h-8 px-2.5 rounded-lg text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveCustomPreset()}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 dark:bg-zinc-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      Preset
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder="Nama template proyek..."
                      className={`flex-1 h-8 px-2.5 rounded-lg text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveTemplate()}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 dark:bg-zinc-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Template
                    </button>
                  </div>
                </div>
                {customPresets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {customPresets.map((cp) => (
                      <div
                        key={cp.id}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            applySettingsObj(cp.settings);
                            setCustomPresetId(cp.id);
                            setGayaEdit('custom');
                            notify(`Preset '${cp.name}' diterapkan.`, 'info');
                          }}
                          className="font-semibold hover:text-blue-600 cursor-pointer"
                        >
                          {cp.name}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void clipcutApi
                              .deleteCustomPreset(cp.id)
                              .then(() =>
                                setCustomPresets((prev) => prev.filter((x) => x.id !== cp.id))
                              )
                          }
                          className="text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'hook_cta' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Teks Hook Default</label>
                  <input
                    type="text"
                    value={hookText}
                    onChange={(e) => setHookText(e.target.value)}
                    placeholder="Kosongkan untuk pakai hook otomatis dari skrip"
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Badge Promo Singkat</label>
                  <input
                    type="text"
                    value={promoBadgeText}
                    onChange={(e) => setPromoBadgeText(e.target.value)}
                    placeholder="Mis. DISKON 50% HARI INI"
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-bold mb-1">Warna Hook</label>
                  <select
                    value={hookWarna}
                    onChange={(e) => setHookWarna(e.target.value as HookWarna)}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="kuning">Kuning Kontras</option>
                    <option value="merah">Merah Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Gaya Kotak Hook</label>
                  <select
                    value={hookGaya}
                    onChange={(e) => setHookGaya(e.target.value as HookGaya)}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="box_kontras">Box Kontras</option>
                    <option value="outline">Teks Outline</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Animasi Hook</label>
                  <select
                    value={hookAnimasi}
                    onChange={(e) => setHookAnimasi(e.target.value as HookAnimasi)}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="instant_pop">Instant Pop</option>
                    <option value="ketik_cepat">Ketik Cepat</option>
                    <option value="statis">Statis</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
                <div>
                  <label className="block text-xs font-bold mb-1">Teks CTA Default</label>
                  <input
                    type="text"
                    value={ctaText}
                    onChange={(e) => setCtaText(e.target.value)}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Alasan CTA (Sub-teks)</label>
                  <input
                    type="text"
                    value={ctaAlasan}
                    onChange={(e) => setCtaAlasan(e.target.value)}
                    placeholder="Mis. Stok promo terbatas"
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-bold mb-1">Jenis CTA</label>
                  <select
                    value={ctaJenis}
                    onChange={(e) => setCtaJenis(e.target.value as CtaJenis)}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="keranjang">Keranjang Kuning</option>
                    <option value="produk">Cek Produk</option>
                    <option value="promo">Ambil Promo</option>
                    <option value="follow">Follow Akun</option>
                    <option value="komentar">Komentar</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Gaya Visual CTA</label>
                  <select
                    value={ctaGaya}
                    onChange={(e) => setCtaGaya(e.target.value as CtaGaya)}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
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
                  <label className="block text-xs font-bold mb-1">Tema Warna CTA</label>
                  <select
                    value={ctaWarna}
                    onChange={(e) => setCtaWarna(e.target.value as CtaWarnaTema)}
                    className={`w-full h-9 px-2.5 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="coral_amber">Coral Amber</option>
                    <option value="neutral_contrast">Neutral Contrast</option>
                    <option value="emerald_trust">Emerald Trust</option>
                    <option value="dark_glass">Dark Glass</option>
                    <option value="gold_accent">Gold Accent</option>
                  </select>
                </div>
              </div>

              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-800 px-3">
                <SwitchField
                  flat
                  label="Variasi Strategi Hook Antar Video"
                  checked={varHook}
                  onChange={setVarHook}
                />
                <SwitchField
                  flat
                  label="Variasi Strategi CTA Antar Video"
                  checked={varCta}
                  onChange={setVarCta}
                />
              </div>
            </div>
          )}

          {section === 'audio_sub' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Ritme Editing</label>
                  <select
                    value={ritme}
                    onChange={(e) => setRitme(e.target.value as RitmeEditing)}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="santai">Santai</option>
                    <option value="standar">Standar</option>
                    <option value="cepat">Cepat</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Speed Lift VO ({speedLift.toFixed(2)}x)
                  </label>
                  <input
                    type="range"
                    min="0.95"
                    max="1.2"
                    step="0.01"
                    value={speedLift}
                    onChange={(e) => setSpeedLift(Number(e.target.value))}
                    className="w-full mt-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Volume BGM ({Math.round(bgmVolume * 100)}%)
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="0.6"
                    step="0.02"
                    value={bgmVolume}
                    onChange={(e) => setBgmVolume(Number(e.target.value))}
                    className="w-full mt-2"
                  />
                </div>
              </div>

              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-800 px-3">
                <SwitchField flat label="Aktifkan Musik Latar (BGM)" checked={bgmAktif} onChange={setBgmAktif} />
                <SwitchField flat label="Aktifkan Efek Suara (SFX)" checked={sfxAktif} onChange={setSfxAktif} />
                <SwitchField flat label="VO Audio Mastering" checked={voMastering} onChange={setVoMastering} />
                <SwitchField
                  flat
                  label="Bisukan Audio Asli Klip Video"
                  checked={bisukanFootage}
                  onChange={setBisukanFootage}
                />
                <SwitchField flat label="Aktifkan Subtitle Otomatis" checked={subAktif} onChange={setSubAktif} />
                <SwitchField flat label="Progress Bar Atas" checked={progressBar} onChange={setProgressBar} />
                <SwitchField flat label="Callout Bukti Produk" checked={proofCallout} onChange={setProofCallout} />
                <SwitchField
                  flat
                  label="Highlight Kata Bukti di Subtitle"
                  checked={subHighlightBukti}
                  onChange={setSubHighlightBukti}
                />
                <SwitchField
                  flat
                  label="Auto-Trim Edge Blur"
                  checked={autoTrimEdgeBlur}
                  onChange={setAutoTrimEdgeBlur}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Ukuran Subtitle</label>
                  <select
                    value={subUkuran}
                    onChange={(e) => setSubUkuran(e.target.value as SubtitleUkuranPreset)}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="kecil">Kecil</option>
                    <option value="sedang">Sedang</option>
                    <option value="besar">Besar</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Gaya Font</label>
                  <select
                    value={fontGaya}
                    onChange={(e) => setFontGaya(e.target.value as FontGaya)}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="tebal_modern">Tebal Modern</option>
                    <option value="rounded">Rounded</option>
                    <option value="minimalis">Minimalis</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Watermark Akun (Opsional)</label>
                  <input
                    type="text"
                    value={watermarkText}
                    onChange={(e) => setWatermarkText(e.target.value)}
                    placeholder="Contoh: @namatoko"
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Posisi Watermark</label>
                  <select
                    value={watermarkPosisi}
                    onChange={(e) => setWatermarkPosisi(e.target.value as WatermarkPosisi)}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  >
                    <option value="kanan_atas">Kanan Atas</option>
                    <option value="kiri_atas">Kiri Atas</option>
                    <option value="bawah_kanan">Bawah Kanan</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {section === 'autopair' && (
            <div className="space-y-4">
              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-800 px-3">
                <SwitchField
                  flat
                  label="Wajib Ada Video Detail & Demo di Setiap Pasangan"
                  hint="Memastikan setiap video punya klip detail produk dan demo pemakaian"
                  checked={apWajib}
                  onChange={setApWajib}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Min. Klip Detail</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={apMinDetail}
                    onChange={(e) => setApMinDetail(Number(e.target.value))}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Min. Klip Demo</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={apMinDemo}
                    onChange={(e) => setApMinDemo(Number(e.target.value))}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    Rasio Durasi Footage ({apRasio.toFixed(1)}x VO)
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={3}
                    step={0.1}
                    value={apRasio}
                    onChange={(e) => setApRasio(Number(e.target.value))}
                    className={`w-full h-9 px-3 rounded-xl text-xs ${GLOBAL_THEME_SURFACES.neutralInput}`}
                  />
                </div>
              </div>
            </div>
          )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#0F1524] shrink-0">
          {editing && editing.progres.total_video > 0 ? (
            <div className="relative">
              <button
                type="button"
                aria-label="Opsi penerapan render"
                disabled={saving || reapplyingMode !== null}
                onClick={() => setReapplyMenuOpen((v) => !v)}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
                <span>Terapkan ke Video</span>
              </button>

              {reapplyMenuOpen && (
                <div className="absolute left-0 bottom-full mb-1.5 w-64 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] shadow-xl z-40 py-1.5">
                  <button
                    type="button"
                    data-testid="clipcut-reapply-unrendered-btn"
                    disabled={saving || reapplyingMode !== null}
                    onClick={() => {
                      setReapplyMenuOpen(false);
                      void handleSaveAndReapply('unrendered');
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-semibold text-blue-700 dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                  >
                    {reapplyingMode === 'unrendered' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" />
                    )}
                    <span>Simpan &amp; Terapkan ke Belum Render</span>
                  </button>
                  <button
                    type="button"
                    data-testid="clipcut-reapply-rerender-all-btn"
                    disabled={saving || reapplyingMode !== null}
                    onClick={() => {
                      setReapplyMenuOpen(false);
                      void handleSaveAndReapply('rerender_all');
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-slate-50 dark:hover:bg-zinc-800 flex items-center gap-2 cursor-pointer"
                  >
                    {reapplyingMode === 'rerender_all' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>Simpan &amp; Render Ulang Semua</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={saving || reapplyingMode !== null}
              onClick={onClose}
              className="h-9 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold text-slate-700 dark:text-zinc-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              data-testid="clipcut-campaign-save-btn"
              disabled={saving || reapplyingMode !== null}
              className="h-9 px-5 rounded-xl bg-[#1677FF] hover:bg-[#1262D6] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{editing ? 'Simpan Perubahan' : 'Buat Proyek'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
