/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ChevronLeft, Loader2, RefreshCw, X } from 'lucide-react';
import { clipcutApi } from '../../services/clipcutApi';
import type {
  CampaignDetailResponse,
  ColorLookPreset,
  CtaAnimasi,
  CtaGaya,
  CtaIkon,
  CtaJenis,
  CtaPosisi,
  CtaSfxPreset,
  CtaWarnaTema,
  EditStylePreset,
  EfekLayoutBukti,
  FontGaya,
  HookAnimasi,
  HookGaya,
  HookPosisi,
  HookWarna,
  KandidatItem,
  ModeBingkai,
  MotionPresetId,
  PlatformTarget,
  Rencana,
  RencanaResponse,
  SlotRencana,
  SubtitlePosisi,
  TransisiGaya,
  VideoUnitSummary,
  WatermarkPosisi,
} from '../../types/clipcut';
import { assignCameraMotionToSlots } from '../../../shared/clipcutCameraMotion';
import {
  applyOptimisticDelete,
  applyOptimisticFraming,
  applyOptimisticLock,
  applyOptimisticReorder,
  applyOptimisticSplit,
  applyOptimisticSwap,
  applyOptimisticTrim,
  isVideoMp4OrMovFile,
  type LiveOverlaySettings,
} from '../../utils/clipcutTimelineHelpers';
import {
  buildDownloadVideoStem,
  extractScriptCodeInfo,
  formatConsistentScriptTitle,
} from '../../../shared/scriptNaming';
import { useRegisterProcessOverlay } from '../../contexts/ProcessOverlayContext';
import { downloadValidatedMedia } from '../../utils/mediaDownload';
import type { ProcessStage } from '../../utils/processProgress';
import { type LivePlayerMode } from './ClipCutLivePreviewPlayer';
import {
  ClipCutVerticalFocusModal,
  type DirectOverlayPatch,
} from './ClipCutVerticalFocusModal';
import { type ClipCutToastItem, ToastStack } from './ClipCutUiPrimitives';
import { candidateAlignmentLabel } from './qcCoverageView';

interface ClipCutDirectManualEditorProps {
  campaignId: string;
  campaignTitle?: string;
  videoId: string;
  projectVideos: VideoUnitSummary[];
  bgmFiles?: string[];
  onSelectVideo: (videoId: string) => void;
  onBackToList: () => void;
  onRenderCompleted?: (videoId: string) => void;
  onCampaignChanged: () => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  modeAccent?: 'affiliate' | 'creator';
}

interface EditorHistorySnapshot {
  rencana: Rencana;
  selectedSlotIdx: number | null;
  skripTeks: string;
  hookAktif: boolean;
  hookText: string;
  hookWarna: HookWarna;
  hookPosisi: HookPosisi;
  hookPosX: number | null;
  hookPosY: number | null;
  hookScale: number | null;
  ctaAktif: boolean;
  ctaText: string;
  ctaWarna: CtaWarnaTema;
  ctaPosisi: CtaPosisi;
  ctaPosX: number | null;
  ctaPosY: number | null;
  ctaScale: number | null;
  subAktif: boolean;
  subPosisi: SubtitlePosisi;
  subPosX: number | null;
  subPosY: number | null;
  subFontSize: number;
}

const MAX_HISTORY_STEPS = 30;
const MAX_CACHED_VIDEO_HISTORIES = 15;
const editorHistoryStore = new Map<
  string,
  { undo: EditorHistorySnapshot[]; redo: EditorHistorySnapshot[] }
>();

function saveCachedHistory(
  key: string,
  undo: EditorHistorySnapshot[],
  redo: EditorHistorySnapshot[]
) {
  if (!key) return;
  if (editorHistoryStore.has(key)) editorHistoryStore.delete(key);
  editorHistoryStore.set(key, { undo, redo });
  if (editorHistoryStore.size > MAX_CACHED_VIDEO_HISTORIES) {
    const oldest = editorHistoryStore.keys().next().value;
    if (oldest) editorHistoryStore.delete(oldest);
  }
}

export const ClipCutDirectManualEditor: React.FC<ClipCutDirectManualEditorProps> = ({
  campaignId,
  campaignTitle,
  videoId,
  projectVideos,
  bgmFiles = [],
  onSelectVideo,
  onBackToList,
  onRenderCompleted,
  onCampaignChanged,
  notify,
  modeAccent = 'affiliate',
}) => {
  const matchedProjectVideo = projectVideos.find((pv) => pv.id === videoId);
  const proyekKey = matchedProjectVideo?.proyek_key || `c:${campaignId}:${videoId}`;
  const isCreator = modeAccent === 'creator';
  const accentTextClass = isCreator
    ? 'text-violet-400'
    : 'text-sky-400';

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<RencanaResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [neighbors, setNeighbors] = useState<{
    current: VideoUnitSummary;
    prev: VideoUnitSummary | null;
    next: VideoUnitSummary | null;
    index: number;
    total: number;
  } | null>(null);

  const [taskLabel, setTaskLabel] = useState<string | null>(null);
  const [taskPct, setTaskPct] = useState<number>(0);
  const [taskStage, setTaskStage] = useState<ProcessStage>('render_final');

  const [playerMode, setPlayerMode] = useState<LivePlayerMode>('live');
  const [hasPreviewReady, setHasPreviewReady] = useState(false);
  const [previewStale, setPreviewStale] = useState(false);
  const [editRevision, setEditRevision] = useState(0);
  const [swapHighlightEvent, setSwapHighlightEvent] = useState<{
    slotIdx: number;
    filename: string;
    nonce: number;
  } | null>(null);
  const [playerBust, setPlayerBust] = useState<number>(Date.now());
  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number | null>(0);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingUndoDelete, setPendingUndoDelete] = useState<{
    slotLabel: string;
  } | null>(null);

  const [downloadingPct, setDownloadingPct] = useState<number | null>(null);
  const [uploadingClip, setUploadingClip] = useState(false);
  const [uploadingBgm, setUploadingBgm] = useState(false);
  const [extraBgmFiles, setExtraBgmFiles] = useState<string[]>([]);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isAuditingQuality, setIsAuditingQuality] = useState(false);
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });

  const undoStackRef = useRef<EditorHistorySnapshot[]>([]);
  const redoStackRef = useRef<EditorHistorySnapshot[]>([]);
  const pendingDeleteRef = useRef<{
    proyekKey: string;
    slotIdx: number;
    snapshotRencana: Rencana;
    timerId: number;
  } | null>(null);
  const overlaySnapshotArmedRef = useRef(false);
  const loadedProyekKeyRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const onCampaignChangedRef = useRef(onCampaignChanged);
  onCampaignChangedRef.current = onCampaignChanged;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Script & Overlay settings hydrated from rencana.json
  const [skripTeks, setSkripTeks] = useState('');
  const [hookAktif, setHookAktif] = useState(true);
  const [hookText, setHookText] = useState('');
  const [hookWarna, setHookWarna] = useState<HookWarna>('kuning');
  const [hookGaya, setHookGaya] = useState<HookGaya>('box_kontras');
  const [hookAnimasi, setHookAnimasi] = useState<HookAnimasi>('instant_pop');
  const [hookPosisi, setHookPosisi] = useState<HookPosisi>('atas');
  const [hookPosX, setHookPosX] = useState<number | null>(null);
  const [hookPosY, setHookPosY] = useState<number | null>(null);
  const [hookScale, setHookScale] = useState<number | null>(null);
  const [promoBadgeText, setPromoBadgeText] = useState('');

  const [ctaAktif, setCtaAktif] = useState(true);
  const [ctaText, setCtaText] = useState('');
  const [ctaAlasan, setCtaAlasan] = useState('');
  const [ctaAlasanAktif, setCtaAlasanAktif] = useState(true);
  const [ctaJenis, setCtaJenis] = useState<CtaJenis>('keranjang');
  const [ctaGaya, setCtaGaya] = useState<CtaGaya>('floating_pill');
  const [ctaPosisi, setCtaPosisi] = useState<CtaPosisi>('auto');
  const [ctaPosX, setCtaPosX] = useState<number | null>(null);
  const [ctaPosY, setCtaPosY] = useState<number | null>(null);
  const [ctaScale, setCtaScale] = useState<number | null>(null);
  const [ctaWarna, setCtaWarna] = useState<CtaWarnaTema>('coral_amber');
  const [ctaIkon, setCtaIkon] = useState<CtaIkon>('auto');
  const [ctaAnimasi, setCtaAnimasi] = useState<CtaAnimasi>('shimmer_pop');
  const [ctaSfxPreset, setCtaSfxPreset] = useState<CtaSfxPreset>('whoosh_click');

  const [platformTarget, setPlatformTarget] = useState<PlatformTarget>('tiktok');
  const [modeBingkai, setModeBingkai] = useState<ModeBingkai>('crop');
  const [gayaEdit, setGayaEdit] = useState<EditStylePreset>('custom');
  const [profilWarna, setProfilWarna] = useState<ColorLookPreset>('natural_crisp');
  const [transisiGaya, setTransisiGaya] = useState<TransisiGaya>('none');
  const [motionPreset, setMotionPreset] = useState<MotionPresetId>('dynamic');
  const [efekVignette, setEfekVignette] = useState(false);
  const [efekLayoutBukti, setEfekLayoutBukti] = useState<EfekLayoutBukti>('normal');
  const [efekSpotlightBukti, setEfekSpotlightBukti] = useState(false);
  const [seamlessLoop, setSeamlessLoop] = useState(false);
  const [autoTrimEdgeBlur, setAutoTrimEdgeBlur] = useState(true);

  const [subAktif, setSubAktif] = useState(false);
  const [subFontSize, setSubFontSize] = useState(54);
  const [subPosisi, setSubPosisi] = useState<SubtitlePosisi>('standar');
  const [subPosX, setSubPosX] = useState<number | null>(null);
  const [subPosY, setSubPosY] = useState<number | null>(null);
  const [fontGaya, setFontGaya] = useState<FontGaya>('tebal_modern');
  const [subHighlightBukti, setSubHighlightBukti] = useState(true);
  const [progressBar, setProgressBar] = useState(true);
  const [proofCallout, setProofCallout] = useState(true);
  const [watermarkText, setWatermarkText] = useState('');
  const [watermarkPosisi, setWatermarkPosisi] = useState<WatermarkPosisi>('kanan_atas');

  const [bgmAktif, setBgmAktif] = useState(true);
  const [bgmVol, setBgmVol] = useState(0.2);
  const [bgmFile, setBgmFile] = useState<string | null>(null);
  const [sfxAktif, setSfxAktif] = useState(true);
  const [voMastering, setVoMastering] = useState(true);
  const [varAntiDup, setVarAntiDup] = useState(true);

  // Swap candidate modal state
  const [swapSlot, setSwapSlot] = useState<SlotRencana | null>(null);
  const [kandidatLoading, setKandidatLoading] = useState(false);
  const [kandidatAlternatif, setKandidatAlternatif] = useState<KandidatItem[]>([]);
  const [kandidatList, setKandidatList] = useState<KandidatItem[]>([]);
  const [showAllKandidat, setShowAllKandidat] = useState(false);

  const currentUnitEarly =
    neighbors?.current || projectVideos.find((pv) => pv.id === videoId) || null;
  const currentUnitDisplayTitle = currentUnitEarly
    ? formatConsistentScriptTitle({
        order: currentUnitEarly.order || extractScriptCodeInfo(currentUnitEarly.title, 1).order,
        rawTitle: currentUnitEarly.title,
      })
    : data?.proyek || 'Video';

  const handleCloseEditor = useCallback(() => {
    if (pendingDeleteRef.current) {
      const pending = pendingDeleteRef.current;
      pendingDeleteRef.current = null;
      window.clearTimeout(pending.timerId);
      setPendingUndoDelete(null);
      void clipcutApi.hapusSlot(pending.proyekKey, pending.slotIdx).catch(() => {});
    }
    onBackToList();
  }, [onBackToList]);

  useRegisterProcessOverlay(
    `clipcut-direct-editor-${campaignId}-${videoId}`,
    Boolean(taskLabel) || downloadingPct !== null || uploadingClip
      ? {
          mode: 'editor',
          stage:
            downloadingPct !== null
              ? 'download_prepare'
              : uploadingClip
                ? 'upload_footage'
                : taskStage,
          contextSummary: currentUnitDisplayTitle,
          durationSeconds: data?.rencana?.durasi_audio,
          externalPercent:
            downloadingPct !== null
              ? downloadingPct
              : uploadingClip
                ? undefined
                : taskPct,
          liveStepText:
            downloadingPct !== null
              ? 'Memverifikasi & mengunduh file MP4 final...'
              : uploadingClip
                ? 'Mengunggah & memvalidasi klip tambahan...'
                : taskLabel || undefined,
          minimizable: downloadingPct === null && !uploadingClip && taskStage === 'render_final',
          secondaryActionLabel:
            downloadingPct === null && !uploadingClip && taskStage === 'render_final'
              ? 'Pantau di Daftar Hasil'
              : undefined,
          onSecondaryAction:
            downloadingPct === null && !uploadingClip && taskStage === 'render_final'
              ? handleCloseEditor
              : undefined,
          priority: downloadingPct !== null ? 56 : 45,
          cancellable: false,
        }
      : null
  );

  const flushPendingDelete = useCallback(async () => {
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    pendingDeleteRef.current = null;
    window.clearTimeout(pending.timerId);
    setPendingUndoDelete(null);
    try {
      await clipcutApi.hapusSlot(pending.proyekKey, pending.slotIdx);
    } catch (err: any) {
      notifyRef.current(err?.message || 'Gagal menghapus adegan', 'error');
    }
  }, []);

  useEffect(() => {
    return () => {
      if (pendingDeleteRef.current) {
        const p = pendingDeleteRef.current;
        pendingDeleteRef.current = null;
        window.clearTimeout(p.timerId);
        void clipcutApi.hapusSlot(p.proyekKey, p.slotIdx).catch(() => {});
      }
    };
  }, []);

  const hydrateFromRencana = useCallback((ren: RencanaResponse, preservePlayerMode = false) => {
    setSkripTeks(ren.media?.skrip?.teks || '');
    const ov = ren.rencana?.overlay;
    const peng = ren.rencana?.pengaturan || {};
    if (ov || Object.keys(peng).length > 0) {
      setHookAktif(ov ? ov.hook_aktif !== false : true);
      setHookText(ov?.hook_text || '');
      setHookWarna((ov?.hook_warna_tekanan || 'kuning') as HookWarna);
      setHookGaya((ov?.hook_gaya_teks || 'box_kontras') as HookGaya);
      setHookAnimasi((ov?.hook_animasi_mode || 'instant_pop') as HookAnimasi);
      setHookPosisi((ov?.hook_posisi || peng.hook_posisi || 'atas') as HookPosisi);
      setHookPosX(ov?.hook_pos_x ?? peng.hook_pos_x ?? null);
      setHookPosY(ov?.hook_pos_y ?? peng.hook_pos_y ?? null);
      setHookScale(ov?.hook_scale ?? peng.hook_scale ?? null);
      setPromoBadgeText(String(ov?.promo_badge_text ?? peng.promo_badge_text ?? ''));

      setCtaAktif(ov ? ov.cta_aktif !== false : true);
      setCtaText(ov?.cta_text || '');
      setCtaAlasan(ov?.cta_alasan_text || '');
      setCtaAlasanAktif(ov ? ov.cta_alasan_aktif !== false : true);
      setCtaJenis((ov?.cta_jenis || peng.cta_jenis || 'keranjang') as CtaJenis);
      setCtaGaya((ov?.cta_gaya_visual || peng.cta_gaya_visual || 'floating_pill') as CtaGaya);
      setCtaPosisi((ov?.cta_posisi || peng.cta_posisi || 'auto') as CtaPosisi);
      setCtaPosX(ov?.cta_pos_x ?? peng.cta_pos_x ?? null);
      setCtaPosY(ov?.cta_pos_y ?? peng.cta_pos_y ?? null);
      setCtaScale(ov?.cta_scale ?? peng.cta_scale ?? null);
      setCtaWarna((ov?.cta_warna_tema || peng.cta_warna_tema || 'coral_amber') as CtaWarnaTema);
      setCtaIkon((ov?.cta_ikon || peng.cta_ikon || 'auto') as CtaIkon);
      setCtaAnimasi((ov?.cta_animasi || peng.cta_animasi || 'shimmer_pop') as CtaAnimasi);
      setCtaSfxPreset((ov?.cta_sfx_preset || peng.cta_sfx_preset || 'whoosh_click') as CtaSfxPreset);

      setPlatformTarget((peng.platform_target || 'tiktok') as PlatformTarget);
      setModeBingkai(peng.mode_bingkai === 'blur' ? 'blur' : 'crop');
      setGayaEdit((ov?.gaya_edit || peng.gaya_edit || 'custom') as EditStylePreset);
      setProfilWarna((ov?.profil_warna || peng.profil_warna || 'natural_crisp') as ColorLookPreset);
      setTransisiGaya((ov?.transisi_gaya || peng.transisi_gaya || 'none') as TransisiGaya);
      setMotionPreset((ov?.motion_preset || peng.motion_preset || 'dynamic') as MotionPresetId);
      setEfekVignette(
        ov?.efek_vignette !== undefined ? Boolean(ov.efek_vignette) : Boolean(peng.efek_vignette)
      );
      setEfekLayoutBukti(
        (ov?.efek_layout_bukti || peng.efek_layout_bukti || 'normal') as EfekLayoutBukti
      );
      setEfekSpotlightBukti(
        ov?.efek_spotlight_bukti !== undefined
          ? Boolean(ov.efek_spotlight_bukti)
          : Boolean(peng.efek_spotlight_bukti)
      );
      setSeamlessLoop(
        ov?.seamless_loop !== undefined ? Boolean(ov.seamless_loop) : Boolean(peng.seamless_loop)
      );
      setAutoTrimEdgeBlur(
        ov?.auto_trim_edge_blur !== undefined
          ? Boolean(ov.auto_trim_edge_blur)
          : peng.auto_trim_edge_blur !== false
      );

      setSubAktif(ov ? Boolean(ov.subtitle_aktif) : Boolean(peng.subtitle_aktif));
      setSubFontSize(Number(ov?.subtitle_ukuran_font ?? peng.subtitle_ukuran_font ?? 54));
      setSubPosisi((ov?.subtitle_posisi || peng.subtitle_posisi || 'standar') as SubtitlePosisi);
      setSubPosX(ov?.subtitle_pos_x ?? peng.subtitle_pos_x ?? null);
      setSubPosY(ov?.subtitle_pos_y ?? peng.subtitle_pos_y ?? null);
      setFontGaya((ov?.font_gaya || peng.font_gaya || 'tebal_modern') as FontGaya);
      setSubHighlightBukti(
        ov?.subtitle_highlight_bukti !== undefined
          ? Boolean(ov.subtitle_highlight_bukti)
          : peng.subtitle_highlight_bukti !== false
      );
      setProgressBar(ov ? ov.progress_bar_aktif !== false : true);
      setProofCallout(ov ? ov.proof_callout_aktif !== false : true);
      setWatermarkText(ov?.watermark_text || peng.watermark_text || '');
      setWatermarkPosisi(
        (ov?.watermark_posisi || peng.watermark_posisi || 'kanan_atas') as WatermarkPosisi
      );

      setBgmAktif(peng.bgm_aktif !== false);
      setBgmVol(Number(peng.bgm_volume ?? 0.2));
      setBgmFile(ov?.bgm_file ?? null);
      setSfxAktif(peng.sfx_aktif !== false);
      setVoMastering(
        ov?.vo_mastering !== undefined ? Boolean(ov.vo_mastering) : peng.vo_mastering !== false
      );
      setVarAntiDup(
        ov?.variasi_anti_duplikat !== undefined
          ? Boolean(ov.variasi_anti_duplikat)
          : Boolean(peng.variasi_anti_duplikat)
      );
    }

    if (!preservePlayerMode) {
      if (ren.has_rencana && (ren.rencana?.slot?.length || 0) > 0) {
        setPlayerMode('live');
      } else if (ren.has_output) {
        setPlayerMode('final');
      } else {
        setPlayerMode('source');
      }
      setPreviewStale(false);
    }
    setHasUnsavedChanges(false);
  }, []);

  const refreshEditor = useCallback(
    async (preservePlayerMode = false) => {
      setLoadError(null);
      try {
        const [ren, nb] = await Promise.all([
          clipcutApi.getRencana(proyekKey),
          clipcutApi.getVideoNeighbors(campaignId, videoId),
        ]);
        setData(ren);
        setNeighbors(nb);
        hydrateFromRencana(ren, preservePlayerMode);
      } catch (err: any) {
        const msg = err?.message || 'Gagal memuat editor manual video';
        setLoadError(msg);
        notifyRef.current(msg, 'error');
      } finally {
        setLoading(false);
      }
    },
    [proyekKey, campaignId, videoId, hydrateFromRencana]
  );

  const syncRencanaSilently = useCallback(async () => {
    try {
      const ren = await clipcutApi.getRencana(proyekKey);
      setData((prev) => (prev ? { ...prev, rencana: ren.rencana, validasi: ren.validasi } : ren));
    } catch {
      // ignore silent sync error; optimistic state remains
    }
  }, [proyekKey]);

  useEffect(() => {
    const prevKey = loadedProyekKeyRef.current;
    if (prevKey && prevKey !== proyekKey) {
      saveCachedHistory(prevKey, undoStackRef.current, redoStackRef.current);
    }
    const isNewProject = prevKey !== proyekKey;
    loadedProyekKeyRef.current = proyekKey;

    if (!isNewProject) {
      return;
    }

    void flushPendingDelete();
    setLoading(true);
    setData(null);
    setLoadError(null);
    setSelectedSlotIdx(0);
    setHasPreviewReady(false);
    setPreviewStale(false);
    const cached = editorHistoryStore.get(proyekKey);
    undoStackRef.current = cached ? [...cached.undo] : [];
    redoStackRef.current = cached ? [...cached.redo] : [];
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    void refreshEditor(false);
  }, [proyekKey, flushPendingDelete, refreshEditor]);

  const buildOverlayPayload = (overrides?: Partial<DirectOverlayPatch>) => ({
    proyek: proyekKey,
    hook_aktif: overrides?.hookAktif ?? hookAktif,
    hook_text: overrides?.hookText ?? hookText,
    hook_warna_tekanan: overrides?.hookWarna ?? hookWarna,
    hook_gaya_teks: hookGaya,
    hook_animasi_mode: hookAnimasi,
    hook_posisi: overrides?.hookPosisi ?? hookPosisi,
    hook_pos_x: overrides?.hookPosX !== undefined ? overrides.hookPosX : hookPosX,
    hook_pos_y: overrides?.hookPosY !== undefined ? overrides.hookPosY : hookPosY,
    hook_scale: overrides?.hookScale !== undefined ? overrides.hookScale : hookScale,
    promo_badge_text: promoBadgeText,
    cta_aktif: overrides?.ctaAktif ?? ctaAktif,
    cta_text: overrides?.ctaText ?? ctaText,
    cta_alasan: ctaAlasan,
    cta_alasan_aktif: ctaAlasanAktif,
    cta_jenis: ctaJenis,
    cta_gaya_visual: ctaGaya,
    cta_posisi: overrides?.ctaPosisi ?? ctaPosisi,
    cta_pos_x: overrides?.ctaPosX !== undefined ? overrides.ctaPosX : ctaPosX,
    cta_pos_y: overrides?.ctaPosY !== undefined ? overrides.ctaPosY : ctaPosY,
    cta_scale: overrides?.ctaScale !== undefined ? overrides.ctaScale : ctaScale,
    cta_warna_tema: overrides?.ctaWarna ?? ctaWarna,
    cta_ikon: ctaIkon,
    cta_animasi: ctaAnimasi,
    cta_sfx_preset: ctaSfxPreset,
    platform_target: platformTarget,
    mode_bingkai: overrides?.modeBingkai ?? modeBingkai,
    gaya_edit: gayaEdit,
    profil_warna: overrides?.profilWarna ?? profilWarna,
    transisi_gaya: overrides?.transisiGaya ?? transisiGaya,
    motion_preset: overrides?.motionPreset ?? motionPreset,
    efek_vignette: overrides?.efekVignette ?? efekVignette,
    efek_layout_bukti: efekLayoutBukti,
    efek_spotlight_bukti: efekSpotlightBukti,
    seamless_loop: seamlessLoop,
    auto_trim_edge_blur: autoTrimEdgeBlur,
    subtitle_aktif: overrides?.subAktif ?? subAktif,
    subtitle_ukuran_font: overrides?.subFontSize ?? subFontSize,
    subtitle_posisi: overrides?.subPosisi ?? subPosisi,
    subtitle_pos_x: overrides?.subPosX !== undefined ? overrides.subPosX : subPosX,
    subtitle_pos_y: overrides?.subPosY !== undefined ? overrides.subPosY : subPosY,
    font_gaya: overrides?.fontGaya ?? fontGaya,
    subtitle_highlight_bukti: subHighlightBukti,
    progress_bar_aktif: progressBar,
    proof_callout_aktif: proofCallout,
    watermark_text: overrides?.watermarkText ?? watermarkText,
    watermark_posisi: overrides?.watermarkPosisi ?? watermarkPosisi,
    bgm_aktif: overrides?.bgmAktif ?? bgmAktif,
    bgm_volume: overrides?.bgmVol ?? bgmVol,
    bgm_file: overrides?.bgmFile !== undefined ? overrides.bgmFile : bgmFile,
    sfx_aktif: overrides?.sfxAktif ?? sfxAktif,
    vo_mastering: overrides?.voMastering ?? voMastering,
    variasi_anti_duplikat: varAntiDup,
  });

  const captureSnapshot = (overrideRencana?: Rencana): EditorHistorySnapshot | null => {
    const targetRencana = overrideRencana || data?.rencana;
    if (!targetRencana) return null;
    const clonedRencana: Rencana = JSON.parse(JSON.stringify(targetRencana));
    return {
      rencana: clonedRencana,
      selectedSlotIdx,
      skripTeks,
      hookAktif,
      hookText,
      hookWarna,
      hookPosisi,
      hookPosX,
      hookPosY,
      hookScale,
      ctaAktif,
      ctaText,
      ctaWarna,
      ctaPosisi,
      ctaPosX,
      ctaPosY,
      ctaScale,
      subAktif,
      subPosisi,
      subPosX,
      subPosY,
      subFontSize,
    };
  };

  const pushUndoSnapshot = (overrideRencana?: Rencana) => {
    const snap = captureSnapshot(overrideRencana);
    if (!snap) return;
    undoStackRef.current = [...undoStackRef.current.slice(-(MAX_HISTORY_STEPS - 1)), snap];
    redoStackRef.current = [];
    saveCachedHistory(proyekKey, undoStackRef.current, redoStackRef.current);
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: 0,
    });
  };

  const applyHistorySnapshot = async (snap: EditorHistorySnapshot) => {
    await flushPendingDelete();
    setData((prev) => (prev ? { ...prev, rencana: snap.rencana } : prev));
    setSelectedSlotIdx(
      snap.selectedSlotIdx !== null
        ? Math.min(snap.selectedSlotIdx, Math.max(0, snap.rencana.slot.length - 1))
        : null
    );
    setSkripTeks(snap.skripTeks);
    setHookAktif(snap.hookAktif);
    setHookText(snap.hookText);
    setHookWarna(snap.hookWarna);
    setHookPosisi(snap.hookPosisi);
    setHookPosX(snap.hookPosX);
    setHookPosY(snap.hookPosY);
    setHookScale(snap.hookScale);
    setCtaAktif(snap.ctaAktif);
    setCtaText(snap.ctaText);
    setCtaWarna(snap.ctaWarna);
    setCtaPosisi(snap.ctaPosisi);
    setCtaPosX(snap.ctaPosX);
    setCtaPosY(snap.ctaPosY);
    setCtaScale(snap.ctaScale);
    setSubAktif(snap.subAktif);
    setSubPosisi(snap.subPosisi);
    setSubPosX(snap.subPosX);
    setSubPosY(snap.subPosY);
    setSubFontSize(snap.subFontSize);
    setHasUnsavedChanges(true);
    setPreviewStale(true);
    setPlayerMode('live');
    setEditRevision((r) => r + 1);

    try {
      await clipcutApi.restoreRencana(proyekKey, {
        slot: snap.rencana.slot,
        produk: snap.rencana.produk,
        pengaturan: snap.rencana.pengaturan,
        overlay: snap.rencana.overlay as Record<string, any> | undefined,
      });
      await clipcutApi
        .simpanOverlay(
          buildOverlayPayload({
            hookAktif: snap.hookAktif,
            hookText: snap.hookText,
            hookWarna: snap.hookWarna,
            hookPosisi: snap.hookPosisi,
            hookPosX: snap.hookPosX,
            hookPosY: snap.hookPosY,
            hookScale: snap.hookScale,
            ctaAktif: snap.ctaAktif,
            ctaText: snap.ctaText,
            ctaWarna: snap.ctaWarna,
            ctaPosisi: snap.ctaPosisi,
            ctaPosX: snap.ctaPosX,
            ctaPosY: snap.ctaPosY,
            ctaScale: snap.ctaScale,
            subAktif: snap.subAktif,
            subPosisi: snap.subPosisi,
            subPosX: snap.subPosX,
            subPosY: snap.subPosY,
            subFontSize: snap.subFontSize,
          })
        )
        .catch(() => {});
      void syncRencanaSilently();
    } catch (err: any) {
      notify(err?.message || 'Gagal memulihkan langkah editor', 'error');
    }
  };

  const handleUndo = async () => {
    if (!undoStackRef.current.length) return;
    const current = captureSnapshot();
    const prev = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    if (current) {
      redoStackRef.current = [...redoStackRef.current.slice(-(MAX_HISTORY_STEPS - 1)), current];
    }
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    saveCachedHistory(proyekKey, undoStackRef.current, redoStackRef.current);
    await applyHistorySnapshot(prev);
  };

  const handleRedo = async () => {
    if (!redoStackRef.current.length) return;
    const current = captureSnapshot();
    const next = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    if (current) {
      undoStackRef.current = [...undoStackRef.current.slice(-(MAX_HISTORY_STEPS - 1)), current];
    }
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    saveCachedHistory(proyekKey, undoStackRef.current, redoStackRef.current);
    await applyHistorySnapshot(next);
  };

  const openSwapModal = async (slot: SlotRencana) => {
    if (swapSlot?.indeks === slot.indeks) return;
    setSwapSlot(slot);
    setShowAllKandidat(false);
    setKandidatLoading(true);
    try {
      const res = await clipcutApi.getKandidat(proyekKey, slot.indeks);
      const altList = Array.isArray(res.alternatif) ? res.alternatif : [];
      const allList = Array.isArray(res.semua_kandidat) ? res.semua_kandidat : [];
      setKandidatAlternatif(altList.length ? altList : allList.slice(0, 5));
      setKandidatList(allList.length ? allList : altList);
    } catch (err: any) {
      notify(err.message || 'Gagal memuat kandidat klip', 'error');
      setSwapSlot(null);
    } finally {
      setKandidatLoading(false);
    }
  };

  const handleApplySwap = async (k: KandidatItem, explicitSlot?: SlotRencana) => {
    const targetSlot = explicitSlot || swapSlot;
    if (!targetSlot) return;
    const slotIdx = targetSlot.indeks;
    await flushPendingDelete();

    const prevSlot = data?.rencana?.slot?.[slotIdx] || targetSlot;
    const clauseText = prevSlot?.teks_asli || null;
    const peranAlur = prevSlot?.peran_alur || null;
    const rejectedVideoId = prevSlot?.video_id ?? null;
    const rejectedVideoFile = prevSlot?.video_file ?? null;
    const rejectedEventLabel = prevSlot?.event_label || prevSlot?.isi_utama || null;

    if (data?.rencana) {
      pushUndoSnapshot();
      const nextRencana = applyOptimisticSwap(data.rencana, slotIdx, k);
      setData((prev) => (prev ? { ...prev, rencana: nextRencana } : prev));
    }
    setSwapSlot(null);
    setSelectedSlotIdx(slotIdx);
    setHasUnsavedChanges(true);
    setPreviewStale(true);
    setPlayerMode('live');
    setEditRevision((r) => r + 1);
    setSwapHighlightEvent({
      slotIdx,
      filename: k.video_file || `Slot #${slotIdx + 1}`,
      nonce: Date.now(),
    });

    try {
      await clipcutApi.gantiKlipSlot({
        proyek: proyekKey,
        slot_indeks: slotIdx,
        video_id: k.video_id,
        sumber_mulai: k.sumber_mulai,
        sumber_durasi: k.sumber_durasi,
        alasan: k.alasan,
        clause_text: clauseText,
        peran_alur: peranAlur,
        rejected_video_id: rejectedVideoId,
        rejected_video_file: rejectedVideoFile,
        rejected_event_label: rejectedEventLabel,
        preferred_video_file: k.video_file || null,
        preferred_shot_type: k.jenis_bidikan || null,
      });
      void syncRencanaSilently();
    } catch (err: any) {
      notify(err.message || 'Gagal mengganti klip', 'error');
      await refreshEditor(true);
    }
  };

  const handleSaveSceneClassOverride = async (
    slot: SlotRencana,
    sceneClass: 'HOOK' | 'PRODUK_SOLUSI' | 'DETAIL' | 'CTA' | 'BUANG'
  ) => {
    try {
      await clipcutApi.saveSceneClassOverride(proyekKey, {
        video_path: slot.video_path,
        source_sha256: slot.source_sha256,
        start_sec: Number(slot.sumber_mulai || 0),
        end_sec: Number(slot.sumber_mulai || 0) + Math.max(0.4, Number(slot.sumber_durasi || slot.durasi || 1.5)),
        scene_class: sceneClass,
        note: slot.event_label || slot.peran_alur || undefined,
      });
      setData((prev) => {
        if (!prev?.rencana?.slot) return prev;
        const nextSlots = prev.rencana.slot.map((s) =>
          s.indeks === slot.indeks
            ? {
                ...s,
                scene_class: sceneClass,
                ...(sceneClass === 'BUANG'
                  ? { verifier_verdict: 'SALAH' as const, footage_kurang: true }
                  : {}),
              }
            : s
        );
        return { ...prev, rencana: { ...prev.rencana, slot: nextSlots } };
      });
      notify(`Label adegan #${slot.indeks + 1} disimpan permanen: ${sceneClass}`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal menyimpan koreksi label adegan', 'error');
    }
  };

  const handleVerticalTrimCommit = async (
    slotIdx: number,
    sumberMulai: number,
    durasi: number,
    opts?: { boomerang?: boolean | null }
  ) => {
    await flushPendingDelete();
    if (data?.rencana) {
      const target = data.rencana.slot[slotIdx];
      if (target) {
        pushUndoSnapshot();
        let nextRencana = data.rencana;
        if (Math.abs(sumberMulai - target.sumber_mulai) > 0.005) {
          nextRencana = applyOptimisticTrim(
            nextRencana,
            slotIdx,
            'left',
            sumberMulai - target.sumber_mulai,
            opts
          ).nextRencana;
        }
        const curDur = nextRencana.slot[slotIdx]?.durasi ?? target.durasi;
        if (
          Math.abs(durasi - curDur) > 0.005 ||
          (Math.abs(sumberMulai - target.sumber_mulai) <= 0.005 && opts?.boomerang !== undefined)
        ) {
          nextRencana = applyOptimisticTrim(
            nextRencana,
            slotIdx,
            'right',
            durasi - curDur,
            opts
          ).nextRencana;
        }
        setData((prev) => (prev ? { ...prev, rencana: nextRencana } : prev));
      }
    }
    setHasUnsavedChanges(true);
    setPreviewStale(true);
    setPlayerMode('live');
    setEditRevision((r) => r + 1);
    try {
      await clipcutApi.ubahWaktuSlot({
        proyek: proyekKey,
        slot_indeks: slotIdx,
        sumber_mulai: sumberMulai,
        durasi,
        ...(opts?.boomerang !== undefined ? { boomerang: opts.boomerang } : {}),
      });
      void syncRencanaSilently();
    } catch (err: any) {
      notify(err.message || 'Gagal memangkas adegan', 'error');
      await refreshEditor(true);
    }
  };

  const handleSplitSlot = async (slotIdx: number, localSplitSec?: number) => {
    await flushPendingDelete();
    if (!data?.rencana) return;
    const { nextRencana, splitOk, reason } = applyOptimisticSplit(
      data.rencana,
      slotIdx,
      localSplitSec
    );
    if (!splitOk) {
      notify(reason || 'Adegan tidak dapat dipisah.', 'info');
      return;
    }
    pushUndoSnapshot();
    setData((prev) => (prev ? { ...prev, rencana: nextRencana } : prev));
    setSelectedSlotIdx(slotIdx + 1);
    setHasUnsavedChanges(true);
    setPreviewStale(true);
    setPlayerMode('live');
    setEditRevision((r) => r + 1);
    notify('Adegan berhasil dipisah menjadi 2 slot.', 'success');

    try {
      const res = await clipcutApi.pisahSlot(proyekKey, slotIdx, localSplitSec);
      const serverRencana = res?.rencana;
      if (serverRencana) {
        setData((prev) =>
          prev ? { ...prev, rencana: serverRencana, validasi: res.validasi || prev.validasi } : prev
        );
      }
    } catch (err: any) {
      notify(err?.message || 'Gagal memisah adegan', 'error');
      await refreshEditor(true);
    }
  };

  const handleReorderSlot = async (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    await flushPendingDelete();
    if (data?.rencana) {
      pushUndoSnapshot();
      const nextRencana = applyOptimisticReorder(data.rencana, fromIdx, toIdx);
      setData((prev) => (prev ? { ...prev, rencana: nextRencana } : prev));
    }
    setSelectedSlotIdx(toIdx);
    setHasUnsavedChanges(true);
    setPreviewStale(true);
    setPlayerMode('live');
    setEditRevision((r) => r + 1);

    try {
      await clipcutApi.pindahSlot(proyekKey, fromIdx, toIdx);
      void syncRencanaSilently();
    } catch (err: any) {
      notify(err.message || 'Gagal memindahkan urutan adegan', 'error');
      await refreshEditor(true);
    }
  };

  const handleToggleLockSlot = async (slotIdx: number, nextLocked: boolean) => {
    await flushPendingDelete();
    if (data?.rencana) {
      pushUndoSnapshot();
      const nextRencana = applyOptimisticLock(data.rencana, slotIdx, nextLocked);
      setData((prev) => (prev ? { ...prev, rencana: nextRencana } : prev));
    }
    try {
      await clipcutApi.kunciSlot(proyekKey, slotIdx, nextLocked);
    } catch (err: any) {
      notify(err.message || 'Gagal mengubah kunci adegan', 'error');
      await refreshEditor(true);
    }
  };

  const handleSlotFramingCommit = async (
    slotIdx: number,
    manualZoom: number,
    manualPanX: number,
    manualPanY: number
  ) => {
    await flushPendingDelete();
    if (data?.rencana) {
      pushUndoSnapshot();
      const nextRencana = applyOptimisticFraming(
        data.rencana,
        slotIdx,
        manualZoom,
        manualPanX,
        manualPanY
      );
      setData((prev) => (prev ? { ...prev, rencana: nextRencana } : prev));
    }
    setHasUnsavedChanges(true);
    setPreviewStale(true);
    setEditRevision((r) => r + 1);
    try {
      await clipcutApi.ubahFramingSlot({
        proyek: proyekKey,
        slot_indeks: slotIdx,
        manual_zoom: manualZoom,
        manual_pan_x: manualPanX,
        manual_pan_y: manualPanY,
      });
      void syncRencanaSilently();
    } catch (err: any) {
      notify(err.message || 'Gagal menyimpan zoom framing adegan', 'error');
      await refreshEditor(true);
    }
  };

  const handleDeleteSlotWithUndo = async (slotIdx: number) => {
    if (!data?.rencana || data.rencana.slot.length <= 1) {
      notify('Minimal 1 adegan harus tersisa di timeline.', 'info');
      return;
    }
    const target = data.rencana.slot[slotIdx];
    if (target?.terkunci) {
      notify('Buka kunci adegan terlebih dahulu untuk menghapus.', 'info');
      return;
    }
    await flushPendingDelete();

    const snapshot = data.rencana;
    pushUndoSnapshot(snapshot);
    const slotLabel = `#${slotIdx + 1} (${target?.segmen_nama || target?.peran_alur || 'Klip'})`;
    const nextRencana = applyOptimisticDelete(snapshot, slotIdx);
    setData((prev) => (prev ? { ...prev, rencana: nextRencana } : prev));
    setSelectedSlotIdx(Math.min(slotIdx, nextRencana.slot.length - 1));
    setHasUnsavedChanges(true);
    setPreviewStale(true);
    setPlayerMode('live');
    setEditRevision((r) => r + 1);
    setPendingUndoDelete({ slotLabel });

    const timerId = window.setTimeout(() => {
      const pending = pendingDeleteRef.current;
      if (!pending) return;
      pendingDeleteRef.current = null;
      setPendingUndoDelete(null);
      void clipcutApi
        .hapusSlot(pending.proyekKey, pending.slotIdx)
        .then(() => syncRencanaSilently())
        .catch(async (err: any) => {
          notify(err?.message || 'Gagal menghapus adegan', 'error');
          await refreshEditor(true);
        });
    }, 4000);

    pendingDeleteRef.current = {
      proyekKey,
      slotIdx,
      snapshotRencana: snapshot,
      timerId,
    };
  };

  const handleUndoDelete = () => {
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    pendingDeleteRef.current = null;
    window.clearTimeout(pending.timerId);
    setPendingUndoDelete(null);
    setData((prev) => (prev ? { ...prev, rencana: pending.snapshotRencana } : prev));
    setSelectedSlotIdx(Math.min(pending.slotIdx, pending.snapshotRencana.slot.length - 1));
    setEditRevision((r) => r + 1);
    notify('Penghapusan adegan dibatalkan.', 'info');
  };

  const handleAddClipFile = (f: File) => {
    if (!isVideoMp4OrMovFile(f)) {
      notify('Hanya file video .mp4 atau .mov yang didukung.', 'error');
      return;
    }
    setUploadingClip(true);
    void clipcutApi
      .uploadEditorMedia(proyekKey, 'video', f, 'umum')
      .then(() => {
        notify(`Klip "${f.name}" berhasil ditambahkan ke ruang edit.`, 'success');
        return refreshEditor(true);
      })
      .catch((err) => notify(err?.message || 'Gagal mengunggah klip', 'error'))
      .finally(() => setUploadingClip(false));
  };

  const handleUploadBgmFiles = async (rawFiles: FileList) => {
    const allowedExt = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac']);
    const files = Array.from(rawFiles).filter((f) => {
      const idx = f.name.lastIndexOf('.');
      const ext = idx >= 0 ? f.name.slice(idx).toLowerCase() : '';
      return allowedExt.has(ext) || (f.type || '').startsWith('audio/');
    });
    if (files.length === 0) {
      notify('Pilih file musik MP3, WAV, M4A, AAC, atau OGG.', 'error');
      return;
    }

    setUploadingBgm(true);
    let lastUploadedName: string | null = null;
    try {
      for (const file of files) {
        const res = await clipcutApi.uploadBankAsset(campaignId, 'bgm', file, false);
        const savedName = res.filename || file.name;
        lastUploadedName = savedName;
        setExtraBgmFiles((prev) => (prev.includes(savedName) ? prev : [...prev, savedName]));
      }
      if (lastUploadedName) {
        handleDirectOverlayPatch({ bgmAktif: true, bgmFile: lastUploadedName }, true);
        notify(`Musik "${lastUploadedName}" diunggah & aktif sebagai BGM.`, 'success');
      }
      onCampaignChanged();
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunggah musik BGM', 'error');
    } finally {
      setUploadingBgm(false);
    }
  };

  const handleDirectOverlayPatch = (
    patch: DirectOverlayPatch,
    commitToServer = false
  ) => {
    if (!overlaySnapshotArmedRef.current && Object.keys(patch).length > 0) {
      pushUndoSnapshot();
      overlaySnapshotArmedRef.current = true;
    }
    if (patch.hookAktif !== undefined) setHookAktif(patch.hookAktif);
    if (patch.hookText !== undefined) setHookText(patch.hookText);
    if (patch.hookWarna !== undefined) setHookWarna(patch.hookWarna);
    if (patch.hookPosisi !== undefined) setHookPosisi(patch.hookPosisi);
    if (patch.hookPosX !== undefined) setHookPosX(patch.hookPosX);
    if (patch.hookPosY !== undefined) setHookPosY(patch.hookPosY);
    if (patch.hookScale !== undefined) setHookScale(patch.hookScale);
    if (patch.ctaAktif !== undefined) setCtaAktif(patch.ctaAktif);
    if (patch.ctaText !== undefined) setCtaText(patch.ctaText);
    if (patch.ctaWarna !== undefined) setCtaWarna(patch.ctaWarna);
    if (patch.ctaPosisi !== undefined) setCtaPosisi(patch.ctaPosisi);
    if (patch.ctaPosX !== undefined) setCtaPosX(patch.ctaPosX);
    if (patch.ctaPosY !== undefined) setCtaPosY(patch.ctaPosY);
    if (patch.ctaScale !== undefined) setCtaScale(patch.ctaScale);
    if (patch.subAktif !== undefined) setSubAktif(patch.subAktif);
    if (patch.subPosisi !== undefined) setSubPosisi(patch.subPosisi);
    if (patch.subPosX !== undefined) setSubPosX(patch.subPosX);
    if (patch.subPosY !== undefined) setSubPosY(patch.subPosY);
    if (patch.subFontSize !== undefined) setSubFontSize(patch.subFontSize);
    if (patch.modeBingkai !== undefined) setModeBingkai(patch.modeBingkai);
    if (patch.profilWarna !== undefined) setProfilWarna(patch.profilWarna);
    if (patch.transisiGaya !== undefined) setTransisiGaya(patch.transisiGaya);
    if (patch.motionPreset !== undefined) {
      const nextPreset = patch.motionPreset;
      setMotionPreset(nextPreset);
      setData((prev) => {
        if (!prev?.rencana?.slot) return prev;
        const reassigned = assignCameraMotionToSlots(
          prev.rencana.slot,
          nextPreset,
          campaignId || proyekKey
        );
        const nextSlots = prev.rencana.slot.map((s, idx) => (s.terkunci ? s : reassigned[idx]));
        return {
          ...prev,
          rencana: {
            ...prev.rencana,
            slot: nextSlots,
            overlay: prev.rencana.overlay
              ? { ...prev.rencana.overlay, motion_preset: nextPreset }
              : prev.rencana.overlay,
            pengaturan: { ...(prev.rencana.pengaturan || {}), motion_preset: nextPreset },
          },
        };
      });
    }
    if (patch.efekVignette !== undefined) setEfekVignette(patch.efekVignette);
    if (patch.fontGaya !== undefined) setFontGaya(patch.fontGaya);
    if (patch.watermarkText !== undefined) setWatermarkText(patch.watermarkText);
    if (patch.watermarkPosisi !== undefined) setWatermarkPosisi(patch.watermarkPosisi);
    if (patch.bgmAktif !== undefined) setBgmAktif(patch.bgmAktif);
    if (patch.bgmVol !== undefined) setBgmVol(patch.bgmVol);
    if (patch.bgmFile !== undefined) setBgmFile(patch.bgmFile);
    if (patch.sfxAktif !== undefined) setSfxAktif(patch.sfxAktif);
    if (patch.voMastering !== undefined) setVoMastering(patch.voMastering);

    if (Object.keys(patch).length > 0) {
      setHasUnsavedChanges(true);
      setPreviewStale(true);
      setEditRevision((r) => r + 1);
    }

    if (commitToServer) {
      overlaySnapshotArmedRef.current = false;
      if (data?.has_rencana) {
        void clipcutApi
          .simpanOverlay(buildOverlayPayload(patch))
          .then(() => {
            notifyRef.current('Pengaturan overlay & gaya tersimpan.', 'success');
            return syncRencanaSilently();
          })
          .catch((err: any) => notifyRef.current(err?.message || 'Gagal menyimpan overlay', 'error'));
      }
    }
  };

  const handleSaveDraft = async () => {
    if (isSavingDraft) return;
    setIsSavingDraft(true);
    try {
      await flushPendingDelete();
      await clipcutApi.saveSkrip(proyekKey, skripTeks).catch(() => {});
      if (data?.has_rencana) {
        await clipcutApi.simpanOverlay(buildOverlayPayload());
      }
      setHasUnsavedChanges(false);
      void syncRencanaSilently();
      notifyRef.current('Draft timeline & pengaturan berhasil disimpan.', 'success');
    } catch (err: any) {
      notifyRef.current(err?.message || 'Gagal menyimpan draft editor', 'error');
    } finally {
      setIsSavingDraft(false);
    }
  };

  const finishAndReturnToResults = async (fallbackVersionHint?: number) => {
    let resolvedVersion =
      fallbackVersionHint ||
      (currentUnitEarly?.active_version || currentUnitEarly?.output_versions?.length || 0) + 1;
    try {
      const nb = await clipcutApi.getVideoNeighbors(campaignId, videoId);
      const activeVer = Number(nb?.current?.active_version || nb?.current?.output_versions?.length || 0);
      if (Number.isFinite(activeVer) && activeVer > 0) {
        resolvedVersion = activeVer;
      }
    } catch {
      // keep fallback computed version
    }
    if (!isMountedRef.current) return;
    setTaskPct(100);
    setPreviewStale(false);
    setHasUnsavedChanges(false);
    onCampaignChangedRef.current();
    notifyRef.current(`Render selesai · Video diperbarui ke V${resolvedVersion}!`, 'success');
    if (onRenderCompleted) {
      onRenderCompleted(videoId);
    } else {
      onBackToList();
    }
  };

  const handleRenderFinal = async () => {
    setTaskStage('render_final');
    setTaskLabel('Menyimpan pengaturan & menyiapkan antrean prioritas...');
    setTaskPct(6);
    const prevKnownVersions = Math.max(
      Number(currentUnitEarly?.active_version || 0),
      Array.isArray(currentUnitEarly?.output_versions) ? currentUnitEarly.output_versions.length : 0
    );
    const expectedNextVersion = prevKnownVersions + 1;
    try {
      await flushPendingDelete();
      await clipcutApi.saveSkrip(proyekKey, skripTeks).catch(() => {});
      if (data?.has_rencana) {
        await clipcutApi.simpanOverlay(buildOverlayPayload()).catch(() => {});
      }

      const mode = data?.has_rencana ? 'render_only' : 'full_auto';
      const enq = await clipcutApi.enqueueSingle(proyekKey, mode, {
        campaign_id: campaignId,
        video_id: videoId,
        video_title: currentUnitEarly?.title || data?.proyek,
        prioritize: true,
      });
      if (!isMountedRef.current) return;
      onCampaignChangedRef.current();

      const candidateJobs = [...(enq?.added || []), ...(enq?.state?.jobs || [])];
      const watchedJob =
        candidateJobs.find(
          (j) =>
            j.proyek_key === proyekKey &&
            (j.status === 'queued' || j.status === 'running')
        ) || enq?.added?.[0];

      if (!watchedJob) {
        const directRes = await clipcutApi.renderFinal(proyekKey);
        if (!isMountedRef.current) return;
        if (directRes?.ok) {
          await finishAndReturnToResults(expectedNextVersion);
        }
        return;
      }

      const watchedJobId = watchedJob.id;
      const startedAt = Date.now();
      const MAX_WAIT_MS = 10 * 60 * 1000;
      let lastSnapshotKey = '';
      let lastSnapshotAt = Date.now();

      while (Date.now() - startedAt < MAX_WAIT_MS) {
        await new Promise((r) => setTimeout(r, 850));
        if (!isMountedRef.current) return;
        const q = await clipcutApi.getQueue();
        if (!isMountedRef.current) return;
        const job =
          q.jobs.find((j) => j.id === watchedJobId) ||
          q.jobs
            .slice()
            .reverse()
            .find((j) => j.campaign_id === campaignId && j.video_id === videoId);

        if (!job) break;
        const snapKey = `${job.status}:${job.progress_pct ?? ''}:${job.step || ''}`;
        if (snapKey !== lastSnapshotKey) {
          lastSnapshotKey = snapKey;
          lastSnapshotAt = Date.now();
        } else if (job.status === 'running' && Date.now() - lastSnapshotAt > 90_000) {
          lastSnapshotAt = Date.now();
          const probe = await clipcutApi.getRencana(proyekKey).catch(() => null);
          if (!isMountedRef.current) return;
          if (probe?.has_output) {
            await finishAndReturnToResults(expectedNextVersion);
            return;
          }
        }

        if (job.status === 'queued') {
          setTaskLabel(job.step || 'Menunggu giliran antrean prioritas...');
          setTaskPct((prev) => Math.max(prev, 10));
        } else if (job.status === 'running') {
          setTaskLabel(job.step || 'Merender video final MP4 9:16...');
          setTaskPct(Math.max(12, Math.min(98, job.progress_pct || 35)));
        } else if (job.status === 'completed') {
          await finishAndReturnToResults(expectedNextVersion);
          return;
        } else if (job.status === 'failed') {
          throw new Error(job.error || 'Render video final gagal di server.');
        } else if (job.status === 'skipped') {
          notifyRef.current('Render video dilewati.', 'info');
          return;
        }
      }
      throw new Error('Waktu tunggu render habis. Pantau kelanjutannya di Hasil & Render.');
    } catch (err: any) {
      if (!isMountedRef.current) return;
      notifyRef.current(err?.message || 'Gagal merender video final', 'error');
    } finally {
      if (isMountedRef.current) {
        setTaskLabel(null);
        setTaskPct(0);
      }
    }
  };

  const handleRunQualityAudit = async () => {
    if (isAuditingQuality || Boolean(taskLabel)) return;
    setIsAuditingQuality(true);
    try {
      await flushPendingDelete();
      if (data?.rencana) {
        await clipcutApi.simpanOverlay(buildOverlayPayload()).catch(() => {});
      }
      const res = await clipcutApi.auditAndAutoFixQuality(proyekKey, true);
      if (res.fixed_count > 0 && data?.rencana) {
        pushUndoSnapshot(data.rencana);
      }
      setData((prev) =>
        prev
          ? {
              ...prev,
              rencana: res.rencana,
              validasi: res.validasi,
            }
          : prev
      );
      if (res.fixed_count > 0) {
        setHasUnsavedChanges(false);
        setPreviewStale(true);
        setPlayerMode('live');
        setEditRevision((r) => r + 1);
      }
      const score = res.validasi?.qc_audit?.skor ?? 0;
      const summary =
        res.fixed_count > 0
          ? `Audit Kualitas: Skor ${score}/100 · ${res.fixed_count} perbaikan diterapkan (${res.fixes_applied[0] || 'timeline disinkronkan'}).`
          : `Audit Kualitas: Skor ${score}/100 · Sinkronisasi VO, frame & alur Demo/Detail siap tayang.`;
      notify(summary, score >= 78 ? 'success' : 'info');
    } catch (err: any) {
      notify(err?.message || 'Gagal menjalankan audit kualitas video', 'error');
    } finally {
      setIsAuditingQuality(false);
    }
  };

  const handleDownloadFinalMp4 = async () => {
    if (!data?.has_output || downloadingPct !== null) return;
    const rawOrder =
      currentUnitEarly?.order || extractScriptCodeInfo(currentUnitEarly?.title || data.proyek, 1).order;
    const baseName = buildDownloadVideoStem({
      projectName:
        data?.rencana?.produk?.nama_produk || campaignTitle || data.proyek || campaignId,
      order: rawOrder,
      rawTitle: currentUnitEarly?.title || data.proyek,
      fallbackId: videoId,
    });
    const url = clipcutApi.videoStreamUrl(proyekKey, 'final', {
      download: true,
      filename: `${baseName}.mp4`,
      bust: playerBust,
    });
    setDownloadingPct(0);
    try {
      const res = await downloadValidatedMedia({
        url,
        filename: `${baseName}.mp4`,
        expectedKind: 'mp4',
        onProgress: (pct) => setDownloadingPct(pct),
      });
      notify(`Video "${res.filename}" berhasil diunduh.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal mengunduh file MP4.', 'error');
    } finally {
      setDownloadingPct(null);
    }
  };

  const handleSelectSlotStable = useCallback((idx: number | null) => {
    setSelectedSlotIdx(idx);
  }, []);

  const handleChangePlayerModeStable = useCallback((m: LivePlayerMode) => {
    setPlayerMode(m);
  }, []);

  if (loading && !data) {
    if (typeof document === 'undefined') return null;
    return createPortal(
      <div
        data-testid="clipcut-direct-editor-loading"
        className="fixed inset-0 z-[120] h-[100dvh] w-full bg-[#F2F5FB] dark:bg-[#090D16] text-[#0F1E45] dark:text-white flex flex-col items-center justify-center gap-3"
      >
        <Loader2 className={`w-7 h-7 animate-spin ${accentTextClass}`} />
        <span className="text-xs font-bold text-slate-600 dark:text-zinc-200">Membuka Edit Manual...</span>
        <button
          type="button"
          onClick={handleCloseEditor}
          className="mt-2 min-h-[40px] px-4 rounded-xl bg-white dark:bg-[#141A29] hover:bg-slate-50 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs font-bold text-[#0F1E45] dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Hasil &amp; Render</span>
        </button>
      </div>,
      document.body
    );
  }

  if (!data) {
    if (typeof document === 'undefined') return null;
    return createPortal(
      <div
        data-testid="clipcut-editor-load-error"
        className="fixed inset-0 z-[120] h-[100dvh] w-full bg-[#F2F5FB] dark:bg-[#090D16] text-[#0F1E45] dark:text-white flex items-center justify-center p-4"
      >
        <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#141A29] border border-slate-200 dark:border-zinc-800 p-6 text-center space-y-3 shadow-xl">
          <div className="w-11 h-11 rounded-2xl mx-auto bg-rose-50 dark:bg-rose-500/20 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-extrabold text-[#0F1E45] dark:text-white">
              Edit Manual Tidak Dapat Dibuka
            </h3>
            <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
              {loadError || 'Data timeline proyek belum ditemukan di penyimpanan lokal perangkat.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void refreshEditor(false);
              }}
              className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Coba Lagi</span>
            </button>
            <button
              type="button"
              onClick={handleCloseEditor}
              className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 border border-slate-200 dark:border-white/15 text-[#0F1E45] dark:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Hasil &amp; Render</span>
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  const liveOverlaySettings: LiveOverlaySettings = {
    hookAktif,
    hookText,
    hookWarna,
    hookGaya,
    hookPosisi,
    hookPosX,
    hookPosY,
    hookScale,
    promoBadgeText,
    ctaAktif,
    ctaText,
    ctaAlasan,
    ctaAlasanAktif,
    ctaWarna,
    ctaPosisi,
    ctaPosX,
    ctaPosY,
    ctaScale,
    subAktif,
    subPosisi,
    subPosX,
    subPosY,
    subFontSize,
    watermarkText,
    watermarkPosisi,
    progressBar,
    motionPreset,
    transisiGaya,
  };

  const hasVoAudio = Boolean(data?.media?.audio?.length);

  return (
    <>
      <ClipCutVerticalFocusModal
        open={true}
        proyekKey={proyekKey}
        title={currentUnitDisplayTitle}
        rencana={data?.rencana || null}
        skripTeks={skripTeks}
        hasOutput={Boolean(data?.has_output)}
        hasPreviewReady={hasPreviewReady}
        hasVoAudio={hasVoAudio}
        playerMode={playerMode}
        onChangePlayerMode={handleChangePlayerModeStable}
        previewStale={previewStale}
        hasUnsavedChanges={hasUnsavedChanges}
        playerBust={playerBust}
        editRevision={editRevision}
        swapEvent={swapHighlightEvent}
        selectedSlotIdx={selectedSlotIdx}
        onSelectSlot={handleSelectSlotStable}
        modeBingkai={modeBingkai}
        efekVignette={efekVignette}
        platformTarget={platformTarget}
        overlaySettings={liveOverlaySettings}
        audioStyleState={{
          bgmAktif,
          bgmVol,
          bgmFile,
          sfxAktif,
          voMastering,
          profilWarna,
          transisiGaya,
          motionPreset,
          fontGaya,
          watermarkText,
          watermarkPosisi,
        }}
        bgmFiles={Array.from(new Set([...bgmFiles, ...extraBgmFiles]))}
        uploadingBgm={uploadingBgm}
        onUploadBgmFiles={(files) => void handleUploadBgmFiles(files)}
        onOpenSwapModal={(slot) => void openSwapModal(slot)}
        onApplyInlineSwap={(slot, kandidat) => void handleApplySwap(kandidat, slot)}
        onSaveSceneClassOverride={(slot, sceneClass) =>
          void handleSaveSceneClassOverride(slot, sceneClass)
        }
        onTrimCommit={(idx, sMulai, dur, opts) => void handleVerticalTrimCommit(idx, sMulai, dur, opts)}
        onSplitCommit={(idx, localSec) => void handleSplitSlot(idx, localSec)}
        onReorderCommit={(fromIdx, toIdx) => void handleReorderSlot(fromIdx, toIdx)}
        onToggleLock={(idx, locked) => void handleToggleLockSlot(idx, locked)}
        onSlotFramingCommit={(idx, z, px, py) => void handleSlotFramingCommit(idx, z, px, py)}
        onSwipeDelete={(idx) => void handleDeleteSlotWithUndo(idx)}
        onAddClipFile={handleAddClipFile}
        uploadingClip={uploadingClip}
        canUndo={historyCounts.undo > 0}
        canRedo={historyCounts.redo > 0}
        onUndo={() => void handleUndo()}
        onRedo={() => void handleRedo()}
        onSaveDraft={() => void handleSaveDraft()}
        isSavingDraft={isSavingDraft}
        validasi={data?.validasi || null}
        isAuditingQuality={isAuditingQuality}
        onRunQualityAudit={() => void handleRunQualityAudit()}
        onRenderFinal={() => void handleRenderFinal()}
        isRendering={Boolean(taskLabel)}
        onDownloadFinal={() => void handleDownloadFinalMp4()}
        downloadingPct={downloadingPct}
        projectVideos={projectVideos}
        selectedVideoId={videoId}
        onSelectVideo={onSelectVideo}
        onDirectOverlayPatch={handleDirectOverlayPatch}
        pendingUndoDelete={pendingUndoDelete}
        onUndoDelete={handleUndoDelete}
        notify={notify}
        onClose={handleCloseEditor}
      />

      {/* Swap Candidate Modal (Portaled to body above Fullscreen Black Editor) */}
      {swapSlot &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 sm:backdrop-blur-xs"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSwapSlot(null);
            }}
          >
            <div className="w-full sm:max-w-2xl bg-[#141A29] border-t sm:border border-white/15 text-white rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[58dvh] sm:max-h-[85dvh] pb-[env(safe-area-inset-bottom)]">
              <div className="sm:hidden flex justify-center pt-2 pb-1 bg-[#0F1524]">
                <span className="w-10 h-1 rounded-full bg-white/20" />
              </div>
              <div className="px-4 py-3 border-b border-white/10 flex items-start justify-between gap-3 bg-[#0F1524]">
                <div className="min-w-0">
                  <h4 className="text-sm font-extrabold text-white">
                    Pilih Klip Pengganti (Slot #{swapSlot.indeks + 1} ·{' '}
                    {swapSlot.segmen_nama || swapSlot.peran_alur || 'Klip'})
                  </h4>
                  {swapSlot.arahan_visual && (
                    <p className="text-[11px] text-emerald-300/90 mt-0.5 line-clamp-2">
                      <span className="font-bold">Arahan Visual:</span> {swapSlot.arahan_visual}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSwapSlot(null)}
                  className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer shrink-0 text-zinc-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {!kandidatLoading && (kandidatAlternatif.length > 0 || kandidatList.length > 0) && (
                <div className="px-4 py-2 border-b border-white/10 bg-[#101626] flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-zinc-300">
                    {showAllKandidat
                      ? `Menampilkan semua ${kandidatList.length} potongan footage`
                      : `Top ${kandidatAlternatif.length} rekomendasi paling cocok untuk narasi ini`}
                  </span>
                  {kandidatList.length > kandidatAlternatif.length && (
                    <button
                      type="button"
                      onClick={() => setShowAllKandidat((prev) => !prev)}
                      className={`font-bold ${accentTextClass} hover:underline cursor-pointer shrink-0`}
                    >
                      {showAllKandidat
                        ? `Tampilkan Top ${kandidatAlternatif.length}`
                        : `Lihat Semua (${kandidatList.length})`}
                    </button>
                  )}
                </div>
              )}
              <div className="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {kandidatLoading ? (
                  <div className="col-span-2 py-10 flex items-center justify-center text-zinc-400">
                    <Loader2 className="w-5 h-5 animate-spin mr-2" />
                    <span className="text-xs">Mencari kandidat adegan terbaik...</span>
                  </div>
                ) : (showAllKandidat ? kandidatList : kandidatAlternatif).length === 0 ? (
                  <div className="col-span-2 py-10 text-center text-xs text-zinc-400">
                    Belum ada kandidat klip lain. Ketuk ikon + di ujung kanan timeline untuk mengunggah footage baru.
                  </div>
                ) : (
                  (showAllKandidat ? kandidatList : kandidatAlternatif).map((k, i) => (
                    <button
                      key={`${k.video_id}-${k.sumber_mulai}-${i}`}
                      type="button"
                      onClick={() => void handleApplySwap(k)}
                      className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 hover:border-sky-400/70 flex items-start gap-2.5 text-left cursor-pointer transition-colors"
                    >
                      <img
                        src={clipcutApi.thumbUrl(proyekKey, k.video_id, k.sumber_mulai)}
                        alt={k.video_file}
                        className="w-12 h-20 object-cover rounded-lg bg-slate-900 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">
                          {k.video_file}
                        </div>
                        <div className={`text-[11px] font-semibold tabular-nums ${accentTextClass}`}>
                          Mulai {k.sumber_mulai.toFixed(1)}s · {k.sumber_durasi.toFixed(1)}s
                          {k.jenis_bidikan && k.jenis_bidikan !== '-' ? ` · ${k.jenis_bidikan}` : ''}
                          {k.skor_bukti_klaim != null ? ` · Cocok ${k.skor_bukti_klaim}%` : ''}
                          {k.apex_terdeteksi ? ' · Momen Puncak' : ''}
                        </div>
                        {(() => {
                          const candScore = candidateAlignmentLabel(k);
                          if (candScore.percent == null && !candScore.gagalSyarat) return null;
                          return (
                            <div
                              className={`text-[11px] font-bold tabular-nums ${
                                candScore.gagalSyarat ? 'text-rose-300' : 'text-emerald-300'
                              }`}
                            >
                              Keselarasan {candScore.label}
                            </div>
                          );
                        })()}
                        <div className="text-[11px] text-zinc-400 line-clamp-2 mt-0.5">
                          {k.alasan}
                        </div>
                        {k.dipakai_skrip_lain && (
                          <div className="text-[10px] font-bold text-amber-400 truncate mt-1">
                            Sudah dipakai di: {k.dipakai_skrip_lain}
                          </div>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

interface ClipCutDirectEditorPortalProps {
  campaignId: string;
  videoId: string;
  modeAccent?: 'affiliate' | 'creator';
  onSelectVideo: (videoId: string) => void;
  onClose: () => void;
}

export const ClipCutDirectEditorPortal: React.FC<ClipCutDirectEditorPortalProps> = ({
  campaignId,
  videoId,
  modeAccent = 'affiliate',
  onSelectVideo,
  onClose,
}) => {
  const [detail, setDetail] = useState<CampaignDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ClipCutToastItem[]>([]);

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(
      () => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      },
      type === 'error' ? 3200 : 1800
    );
  }, []);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await clipcutApi.getCampaignDetail(campaignId);
      setDetail(res);
    } catch (err: any) {
      setError(err?.message || 'Gagal memuat proyek video.');
    } finally {
      setLoading(false);
    }
  }, [campaignId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  if (loading && !detail) {
    if (typeof document === 'undefined') return null;
    return createPortal(
      <div className="fixed inset-0 z-[120] bg-[#090C14] text-white flex flex-col items-center justify-center p-6 gap-3">
        <Loader2
          className={`w-7 h-7 animate-spin ${
            modeAccent === 'creator' ? 'text-violet-400' : 'text-sky-400'
          }`}
        />
        <p className="text-xs font-semibold text-zinc-300">Menyiapkan editor video manual...</p>
        <button
          type="button"
          onClick={onClose}
          className="mt-1 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-zinc-200 cursor-pointer"
        >
          Batal
        </button>
      </div>,
      document.body
    );
  }

  if (error || !detail) {
    if (typeof document === 'undefined') return null;
    return createPortal(
      <div className="fixed inset-0 z-[120] bg-[#090C14]/95 text-white flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl bg-[#141A29] border border-white/15 p-5 space-y-4 text-center shadow-2xl">
          <AlertCircle className="w-7 h-7 text-rose-400 mx-auto" />
          <p className="text-xs font-semibold text-zinc-200">
            {error || 'Video tidak ditemukan atau sudah dihapus.'}
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
            >
              Kembali
            </button>
            <button
              type="button"
              onClick={() => void loadDetail()}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  return (
    <>
      <ClipCutDirectManualEditor
        campaignId={campaignId}
        campaignTitle={detail.campaign.nama_produk || detail.campaign.title}
        videoId={videoId}
        projectVideos={detail.videos}
        bgmFiles={detail.bgm_files || []}
        onSelectVideo={onSelectVideo}
        onBackToList={onClose}
        onRenderCompleted={() => onClose()}
        onCampaignChanged={() => void loadDetail()}
        notify={notify}
        modeAccent={modeAccent}
      />
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
};

