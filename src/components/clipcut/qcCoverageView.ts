/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Helper tampilan murni untuk QC coverage pra-render
 * (`ringkasan.qc_coverage_pra_render`) dan skor keselarasan per slot
 * (`slot.skor_keselarasan` / kandidat `skor_keselarasan_total`).
 *
 * Data berasal dari server maupun planner lokal dan proyek lama bisa saja
 * belum memilikinya, jadi semua fungsi defensif terhadap bentuk data yang
 * tidak lengkap. QC ini hanya informasi: tidak pernah memblokir render.
 */

import type {
  CoverageQcReport,
  CoverageQcSegment,
  CoverageQcStatus,
} from '../../../shared/clipcutEditorialBrain';
import {
  bangunStoryboard,
  LABEL_KEADAAN_PRODUK,
  LABEL_STATUS_MEREK,
  type KlausaQcStoryboardInput,
  type StatusMerekStoryboard,
  type Storyboard,
} from '../../../shared/clipcutStoryboard';
import type { KandidatItem, SlotRencana } from '../../types/clipcut';

export type QcCoverageTone = 'ok' | 'warn' | 'swap' | 'footage';

export interface QcStatusMeta {
  status: CoverageQcStatus;
  /** Label singkat yang terlihat pengguna. */
  label: string;
  tone: QcCoverageTone;
}

const QC_STATUS_META: Record<CoverageQcStatus, QcStatusMeta> = {
  lolos: { status: 'lolos', label: 'Lolos', tone: 'ok' },
  peringatan: { status: 'peringatan', label: 'Peringatan', tone: 'warn' },
  perlu_swap: { status: 'perlu_swap', label: 'Perlu tukar klip', tone: 'swap' },
  perlu_footage: { status: 'perlu_footage', label: 'Perlu footage', tone: 'footage' },
};

const QC_STATUS_RANK: Record<CoverageQcStatus, number> = {
  lolos: 0,
  peringatan: 1,
  perlu_swap: 2,
  perlu_footage: 3,
};

export function isCoverageQcStatus(value: unknown): value is CoverageQcStatus {
  return (
    value === 'lolos' ||
    value === 'peringatan' ||
    value === 'perlu_swap' ||
    value === 'perlu_footage'
  );
}

export function qcStatusMeta(status: unknown): QcStatusMeta {
  return isCoverageQcStatus(status) ? QC_STATUS_META[status] : QC_STATUS_META.peringatan;
}

/**
 * Normalisasi skor keselarasan menjadi persen tampilan 0..100.
 *
 * Skor audit total berskala 0..1, tetapi kandidat yang gagal syarat keras
 * bisa membawa nilai negatif dari tahap penilaian sebelumnya. Nilai negatif
 * TIDAK boleh tampil sebagai persen negatif: ditampilkan 0 dan ditandai
 * gagal syarat. Nilai > 1 dianggap sudah persen (data lama/campuran).
 */
export interface AlignmentScoreView {
  /** Persen 0..100, atau null bila skor tidak tersedia. */
  percent: number | null;
  /** True bila kandidat/slot gagal syarat keras (termasuk skor negatif). */
  gagalSyarat: boolean;
  /** Label siap tampil, mis. "82%", "0% · gagal syarat", atau "—". */
  label: string;
}

export function normalizeAlignmentScore(
  raw: number | null | undefined,
  syaratLolos?: boolean | null
): AlignmentScoreView {
  const gagalSyarat = syaratLolos === false;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return {
      percent: null,
      gagalSyarat,
      label: gagalSyarat ? 'Gagal syarat' : '—',
    };
  }
  if (raw < 0) {
    return { percent: 0, gagalSyarat: true, label: '0% · gagal syarat' };
  }
  const percent = Math.round(Math.max(0, Math.min(100, raw <= 1 ? raw * 100 : raw)));
  return {
    percent,
    gagalSyarat,
    label: gagalSyarat ? `${percent}% · gagal syarat` : `${percent}%`,
  };
}

/** Label skor kandidat alternatif (swap), menghormati gate syarat keras. */
export function candidateAlignmentLabel(
  kandidat: Pick<KandidatItem, 'skor_keselarasan_total' | 'syarat_keras_lolos'> | null | undefined
): AlignmentScoreView {
  if (!kandidat) return normalizeAlignmentScore(null);
  return normalizeAlignmentScore(
    kandidat.skor_keselarasan_total,
    kandidat.syarat_keras_lolos
  );
}

export interface QcSegmentView {
  key: string;
  label: string;
  status: CoverageQcStatus;
  statusLabel: string;
  tone: QcCoverageTone;
  slotIndices: number[];
  /** "Slot 2, 3" siap tampil (1-based). */
  slotLabel: string;
  pesan: string;
  shotDisarankan: string | null;
  kandidatLayak: number | null;
  durasiLayakDetik: number | null;
  kebutuhanDetik: number | null;
  /** Slot tak yakin di segmen ini (alignment rendah / verifier ragu). */
  slotTakYakin: number[];
  /** Label siap tampil, mis. "Tak yakin: Slot 3". */
  takYakinLabel: string | null;
  /** Judge per klausa (Gelombang 6): label siap tampil per slot. */
  judgeLabel: string | null;
}

export interface QcCoverageSummaryView {
  status: CoverageQcStatus;
  statusLabel: string;
  tone: QcCoverageTone;
  /** Skor QC 0..100 (sudah di-clamp), null bila tidak ada. */
  skor: number | null;
  ringkasan: string;
  /** Jumlah segmen per status. */
  counts: Record<CoverageQcStatus, number>;
  totalSegmen: number;
  segmen: QcSegmentView[];
  /** Segmen bermasalah saja (bukan lolos), terburuk dulu. */
  segmenBermasalah: QcSegmentView[];
  slotBermasalah: number[];
  pesan: string[];
  /** QC tidak pernah memblokir render. */
  memblokirRender: false;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    : [];
}

function asIndexArray(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter(
        (v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
      )
    : [];
}

function segmentView(raw: Partial<CoverageQcSegment>, idx: number): QcSegmentView {
  const meta = qcStatusMeta(raw.status);
  const slotIndices = asIndexArray(raw.slot_indices);
  const slotTakYakin = Array.from(
    new Set([
      ...asIndexArray(raw.slot_alignment_rendah),
      ...asIndexArray(raw.slot_verifier_ragu),
    ])
  ).sort((a, b) => a - b);
  return {
    key: typeof raw.segment_key === 'string' && raw.segment_key ? raw.segment_key : `segmen-${idx}`,
    label:
      typeof raw.label === 'string' && raw.label.trim()
        ? raw.label.trim()
        : slotIndices.length > 0
          ? `Slot ${slotIndices[0] + 1}`
          : `Segmen ${idx + 1}`,
    status: meta.status,
    statusLabel: meta.label,
    tone: meta.tone,
    slotIndices,
    slotLabel:
      slotIndices.length > 0
        ? `Slot ${slotIndices.map((i) => i + 1).join(', ')}`
        : '',
    pesan: typeof raw.pesan === 'string' ? raw.pesan.trim() : '',
    shotDisarankan:
      typeof raw.shot_disarankan === 'string' && raw.shot_disarankan.trim()
        ? raw.shot_disarankan.trim()
        : null,
    kandidatLayak: asFiniteNumber(raw.kandidat_layak_berbeda),
    durasiLayakDetik: asFiniteNumber(raw.durasi_layak_detik),
    kebutuhanDetik: asFiniteNumber(raw.kebutuhan_durasi_detik),
    slotTakYakin,
    takYakinLabel:
      slotTakYakin.length > 0
        ? `Tak yakin: Slot ${slotTakYakin.map((i) => i + 1).join(', ')}`
        : null,
    judgeLabel: (() => {
      const klausa = Array.isArray((raw as any).klausa) ? (raw as any).klausa : [];
      const parts = klausa
        .filter((k: any) => typeof k?.judge_skor === 'number')
        .map((k: any) => {
          const pct = Math.round(Math.max(0, Math.min(100, k.judge_skor * 100)));
          const gagal = k.judge_gate_pass === false;
          const alasan = Array.isArray(k.judge_failures) && k.judge_failures.length
            ? `: ${k.judge_failures.join('; ')}` : '';
          return `Judge Slot ${Number(k.slot_index) + 1}: ${pct}%${gagal ? ' · gagal gerbang keras' : ''}${alasan}`;
        });
      return parts.length ? parts.join(' · ') : null;
    })(),
  };
}

/**
 * Ringkasan QC coverage pra-render siap tampil, atau null bila rencana
 * (mis. proyek lama) belum membawa metadata ini.
 */
export function summarizeQcCoverage(
  report: CoverageQcReport | null | undefined | unknown
): QcCoverageSummaryView | null {
  if (!report || typeof report !== 'object') return null;
  const raw = report as Partial<CoverageQcReport>;
  const rawSegmen = Array.isArray(raw.segmen) ? raw.segmen : [];
  if (rawSegmen.length === 0 && !isCoverageQcStatus(raw.status)) return null;

  const segmen = rawSegmen.map((s, i) =>
    segmentView((s || {}) as Partial<CoverageQcSegment>, i)
  );
  const counts: Record<CoverageQcStatus, number> = {
    lolos: 0,
    peringatan: 0,
    perlu_swap: 0,
    perlu_footage: 0,
  };
  for (const s of segmen) counts[s.status] += 1;

  const worstFromSegmen = segmen.reduce<CoverageQcStatus>(
    (acc, s) => (QC_STATUS_RANK[s.status] > QC_STATUS_RANK[acc] ? s.status : acc),
    'lolos'
  );
  const status = isCoverageQcStatus(raw.status) ? raw.status : worstFromSegmen;
  const meta = qcStatusMeta(status);
  const rawSkor = asFiniteNumber(raw.skor);
  const segmenBermasalah = segmen
    .filter((s) => s.status !== 'lolos')
    .sort((a, b) => QC_STATUS_RANK[b.status] - QC_STATUS_RANK[a.status]);

  return {
    status,
    statusLabel: meta.label,
    tone: meta.tone,
    skor: rawSkor == null ? null : Math.round(Math.max(0, Math.min(100, rawSkor))),
    ringkasan:
      typeof raw.ringkasan === 'string' && raw.ringkasan.trim()
        ? raw.ringkasan.trim()
        : status === 'lolos'
          ? 'QC coverage lolos: semua segmen punya kandidat layak dengan durasi cukup.'
          : `QC coverage: ${meta.label.toLowerCase()} pada ${segmenBermasalah.length} segmen. Render tidak diblokir.`,
    counts,
    totalSegmen: segmen.length,
    segmen,
    segmenBermasalah,
    slotBermasalah: asIndexArray(raw.slot_bermasalah),
    pesan: asStringArray(raw.pesan),
    memblokirRender: false,
  };
}

const PILAR_LABEL: Record<string, string> = {
  hook: 'Hook',
  solusi_produk: 'Produk sebagai solusi',
  penjelasan_produk: 'Detail produk',
  penutup: 'CTA / penutup',
  HOOK: 'Hook',
  SOLUSI_PRODUK: 'Produk sebagai solusi',
  DETAIL_PRODUK: 'Detail produk',
  CTA: 'CTA / penutup',
  PENDUKUNG: 'Pendukung',
};

export interface SlotAlignmentRowView {
  index: number;
  /** "Slot 1" siap tampil. */
  slotLabel: string;
  /** Struktur asli tahap 4 / pilar kanonis. */
  struktur: string;
  score: AlignmentScoreView;
  /** Alasan singkat pilihan klip (atau kegagalan syarat keras). */
  alasan: string;
  /** Rincian komponen yang punya bukti, untuk lipatan detail. */
  komponen: Array<{ label: string; percent: number }>;
  /** Status verifier vision slot ini, bila ada. */
  verifierStatus: QcVerifierStatus | null;
  /** Label siap tampil, mis. "Verifier: Ragu · 60". */
  verifierLabel: string | null;
  /** True bila verifier ragu/tidak cocok/tidak dinilai atau alignment < 62%. */
  takYakin: boolean;
  /** QC per klausa (Gelombang 5). */
  teksKlausa: string | null;
  briefRingkasan: string | null;
  verifierAlasan: string | null;
  repickHasil: string | null;
  alasanPotong: string | null;
  /** "Pengenalan: Terbungkus · Merek cocok" untuk slot pengenalan. */
  pengenalanLabel: string | null;
  /** "Kata kunci “jahitannya” → terbukti" bila slot punya kata kunci. */
  kataKunciLabel: string | null;
}

const KOMPONEN_LABEL: Record<string, string> = {
  panduan_visual: 'Panduan visual',
  narasi: 'Narasi',
  struktur: 'Struktur',
  coverage_bagian_aksi: 'Bagian & aksi',
  kontrak_khusus: 'Kontrak khusus',
  timing: 'Timing',
  kualitas: 'Kualitas',
  kontinuitas: 'Kontinuitas',
};

function truncate(text: string, max = 140): string {
  const clean = text.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Baris skor keselarasan per slot. Slot tanpa audit (proyek lama) tetap
 * tampil dengan skor "—" agar urutan slot tidak membingungkan; kembalikan
 * array kosong bila tidak ada satu pun slot yang punya audit.
 */
export function buildSlotAlignmentRows(
  slots: SlotRencana[] | null | undefined
): SlotAlignmentRowView[] {
  if (!Array.isArray(slots) || slots.length === 0) return [];
  if (
    !slots.some(
      (s) =>
        s?.skor_keselarasan ||
        s?.syarat_keras ||
        s?.qc_verifier_status ||
        (s as unknown as Record<string, unknown>)?.pengenalan_produk ||
        (s as unknown as Record<string, unknown>)?.status_merek ||
        (s as unknown as Record<string, unknown>)?.kata_kunci_utama ||
        (s as unknown as Record<string, unknown>)?.kata_kunci
    )
  ) {
    return [];
  }

  const diagnostikReveal = revealDiagnostikSatuBaris(slots);
  return slots.map((slot, index) => {
    const audit = slot?.skor_keselarasan;
    const syarat = slot?.syarat_keras || audit?.syarat_keras;
    const strukturAsli = slot?.struktur_asli || audit?.struktur_asli;
    const struktur =
      strukturAsli?.nama_segmen ||
      slot?.segmen_nama ||
      strukturAsli?.nama_struktur ||
      strukturAsli?.subtype ||
      slot?.segmen_subtype ||
      (audit?.pilar_kanonis ? PILAR_LABEL[audit.pilar_kanonis] || audit.pilar_kanonis : null) ||
      (slot?.anchor_type ? PILAR_LABEL[slot.anchor_type] || slot.anchor_type : null) ||
      (slot?.affiliate_pillar
        ? PILAR_LABEL[slot.affiliate_pillar] || slot.affiliate_pillar
        : null) ||
      slot?.peran_alur ||
      'Pendukung';

    const alasanList = asStringArray(audit?.alasan_pilihan);
    const alasanGagal = alasanList.find((a) => /gagal/i.test(a));
    const alasan =
      (syarat && syarat.lolos === false && alasanGagal) ||
      alasanList.find((a) => !/^syarat keras terpenuhi/i.test(a)) ||
      alasanList[0] ||
      (slot?.suggested_shot_to_record
        ? `Saran rekaman: ${slot.suggested_shot_to_record}`
        : slot?.missing_reason || slot?.gap_hint || '');

    const komponen = audit?.komponen
      ? Object.entries(audit.komponen)
          .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
          .map(([key, v]) => ({
            label: KOMPONEN_LABEL[key] || key,
            percent: Math.round(Math.max(0, Math.min(100, (v as number) * 100))),
          }))
      : [];

    const score = normalizeAlignmentScore(audit?.total, syarat?.lolos);
    const verifierStatus = isQcVerifierStatus(slot?.qc_verifier_status)
      ? slot.qc_verifier_status
      : null;
    const verifierMeta = verifierStatus
      ? QC_VERIFIER_META[verifierStatus]
      : null;
    return {
      index,
      slotLabel: `Slot ${index + 1}`,
      struktur: String(struktur),
      score,
      alasan: truncate(alasan || ''),
      komponen,
      verifierStatus,
      verifierLabel: verifierMeta
        ? `Verifier: ${verifierMeta.label}${typeof slot?.qc_verifier_skor === 'number' ? ` · ${Math.round(slot.qc_verifier_skor)}` : ''}`
        : null,
      takYakin:
        Boolean(verifierMeta?.takYakin) ||
        (score.percent != null && score.percent < 62 && !score.gagalSyarat),
      teksKlausa: slot?.teks_asli ? truncate(String(slot.teks_asli), 120) : null,
      briefRingkasan: slot?.brief_klausa?.ringkasan || null,
      verifierAlasan: slot?.qc_verifier_alasan
        ? truncate(String(slot.qc_verifier_alasan), 160)
        : null,
      repickHasil: slot?.repick_hasil || null,
      alasanPotong: slot?.alasan_potong || null,
      pengenalanLabel: (() => {
        if (diagnostikReveal && diagnostikReveal.slotIndeks === index) {
          return diagnostikReveal.teks;
        }
        const peng = pengenalanFieldsDari(
          slot as unknown as Record<string, unknown>
        );
        const status = peng.belum_ada_shot_pengenalan
          ? 'belum_ada_shot'
          : peng.status_merek;
        if (!peng.keadaan_produk && !status && !peng.pengenalan_produk) {
          return null;
        }
        if (status === 'belum_ada_shot') {
          return `Pengenalan: ${LABEL_STATUS_MEREK.belum_ada_shot}`;
        }
        const keadaanLabel = peng.keadaan_produk
          ? LABEL_KEADAAN_PRODUK[peng.keadaan_produk] ||
            peng.keadaan_produk.replace(/_/g, ' ')
          : null;
        const statusLabel =
          status && status in LABEL_STATUS_MEREK
            ? LABEL_STATUS_MEREK[status as StatusMerekStoryboard]
            : LABEL_STATUS_MEREK.tidak_terbaca;
        return `Pengenalan: ${keadaanLabel ? `${keadaanLabel} · ` : ''}${statusLabel}`;
      })(),
      kataKunciLabel: labelKataKunciSlot(slot),
    };
  });
}

/**
 * ─── Verifier vision per slot (`ringkasan.qc_verifier_slot`) ───
 * Status tak yakin (ragu/tidak_cocok/tidak_dinilai) ditampilkan eksplisit;
 * slot yakin yang dilewati verifier selektif tidak ditandai bermasalah.
 */

export type QcVerifierStatus =
  | 'cocok'
  | 'ragu'
  | 'tidak_cocok'
  | 'tidak_dinilai'
  | 'dilewati';

const QC_VERIFIER_META: Record<
  QcVerifierStatus,
  { label: string; tone: QcCoverageTone; takYakin: boolean }
> = {
  cocok: { label: 'Cocok', tone: 'ok', takYakin: false },
  ragu: { label: 'Ragu', tone: 'warn', takYakin: true },
  tidak_cocok: { label: 'Tidak cocok', tone: 'swap', takYakin: true },
  tidak_dinilai: { label: 'Tidak dinilai', tone: 'warn', takYakin: true },
  dilewati: { label: 'Dilewati', tone: 'ok', takYakin: false },
};

export function isQcVerifierStatus(value: unknown): value is QcVerifierStatus {
  return (
    value === 'cocok' ||
    value === 'ragu' ||
    value === 'tidak_cocok' ||
    value === 'tidak_dinilai' ||
    value === 'dilewati'
  );
}

export interface QcVerifierSlotView {
  slotIndex: number;
  slotLabel: string;
  status: QcVerifierStatus;
  statusLabel: string;
  tone: QcCoverageTone;
  /** ragu / tidak_cocok / tidak_dinilai: pilihan belum meyakinkan. */
  takYakin: boolean;
  skor: number | null;
  alasan: string;
  masalah: string | null;
  sumber: string | null;
}

export interface QcVerifierSummaryView {
  status: QcVerifierStatus;
  statusLabel: string;
  tone: QcCoverageTone;
  aktif: boolean;
  mode: string | null;
  ringkasan: string;
  slot: QcVerifierSlotView[];
  /** Slot tak yakin saja (ragu/tidak cocok/tidak dinilai). */
  slotTakYakin: QcVerifierSlotView[];
  slotBermasalah: number[];
  panggilanVision: number | null;
  dariCache: number | null;
  /** QC verifier tidak pernah memblokir render. */
  memblokirRender: false;
}

function verifierSlotView(raw: Record<string, unknown>, idx: number): QcVerifierSlotView {
  const slotIndex =
    typeof raw.slot_index === 'number' && Number.isFinite(raw.slot_index)
      ? raw.slot_index
      : idx;
  const status = isQcVerifierStatus(raw.status) ? raw.status : 'tidak_dinilai';
  const meta = QC_VERIFIER_META[status];
  return {
    slotIndex,
    slotLabel: `Slot ${slotIndex + 1}`,
    status,
    statusLabel: meta.label,
    tone: meta.tone,
    takYakin: meta.takYakin,
    skor: asFiniteNumber(raw.skor),
    alasan: typeof raw.alasan === 'string' ? raw.alasan.trim() : '',
    masalah:
      typeof raw.masalah === 'string' && raw.masalah.trim()
        ? raw.masalah.trim()
        : null,
    sumber: typeof raw.sumber === 'string' ? raw.sumber : null,
  };
}

/**
 * Ringkasan verifier per slot siap tampil, atau null bila rencana belum
 * membawa `qc_verifier_slot` (proyek lama).
 */
export function summarizeQcVerifier(
  report: unknown
): QcVerifierSummaryView | null {
  if (!report || typeof report !== 'object') return null;
  const raw = report as Record<string, unknown>;
  const rawSlot = Array.isArray(raw.slot) ? raw.slot : [];
  if (rawSlot.length === 0 && !isQcVerifierStatus(raw.status)) return null;
  const slot = rawSlot.map((s, i) =>
    verifierSlotView((s || {}) as Record<string, unknown>, i)
  );
  const status = isQcVerifierStatus(raw.status)
    ? raw.status
    : slot.some((s) => s.status === 'tidak_cocok')
      ? 'tidak_cocok'
      : slot.some((s) => s.status === 'ragu')
        ? 'ragu'
        : slot.some((s) => s.status === 'tidak_dinilai')
          ? 'tidak_dinilai'
          : slot.some((s) => s.status === 'cocok')
            ? 'cocok'
            : 'dilewati';
  const meta = QC_VERIFIER_META[status];
  const statistik =
    raw.statistik && typeof raw.statistik === 'object'
      ? (raw.statistik as Record<string, unknown>)
      : {};
  return {
    status,
    statusLabel: meta.label,
    tone: meta.tone,
    aktif: raw.aktif === true,
    mode: typeof raw.mode === 'string' ? raw.mode : null,
    ringkasan:
      typeof raw.ringkasan === 'string' && raw.ringkasan.trim()
        ? raw.ringkasan.trim()
        : 'Verifier vision per slot tersedia.',
    slot,
    slotTakYakin: slot.filter((s) => s.takYakin),
    slotBermasalah: asIndexArray(raw.slot_bermasalah),
    panggilanVision: asFiniteNumber(statistik.panggilan_vision),
    dariCache: asFiniteNumber(statistik.dari_cache),
    memblokirRender: false,
  };
}

/**
 * ─── Storyboard per klausa (Gelombang 7) ───
 * Menggabungkan QC per klausa (`qc_coverage_pra_render.klausa`) dengan data
 * slot yang sudah ada (teks asli, saran rekaman, status bukti, maksud
 * opsional) lalu menyerahkannya ke modul murni `bangunStoryboard`.
 * Rencana lama tanpa data QC klausa/slot menghasilkan storyboard kosong
 * agar panel lama tidak berubah.
 */

/**
 * Metadata pengenalan produk (Gelombang 8) dari slot/klausa mentah:
 * nested pengenalan_produk maupun field datar keadaan/status merek,
 * plus konteks pillar/anchor/panduan untuk deteksi slot pengenalan.
 */
function pengenalanFieldsDari(
  raw: Record<string, unknown> | null | undefined
): Partial<KlausaQcStoryboardInput> {
  if (!raw) return {};
  const str = (v: unknown) =>
    typeof v === 'string' && v.trim() ? v.trim() : null;
  const nested =
    raw.pengenalan_produk && typeof raw.pengenalan_produk === 'object'
      ? (raw.pengenalan_produk as Record<string, unknown>)
      : raw.pengenalanProduk && typeof raw.pengenalanProduk === 'object'
        ? (raw.pengenalanProduk as Record<string, unknown>)
        : null;
  return {
    pillar: str(raw.affiliate_pillar) || str(raw.pillar),
    anchor_type: str(raw.anchor_type) || str(raw.anchorType),
    arahan_visual:
      str(raw.arahan_visual) || str(raw.visual_direction) ||
      str(raw.visualDirection) || str(raw.panduanVisual),
    slot_pengenalan:
      typeof raw.slot_pengenalan === 'boolean'
        ? raw.slot_pengenalan
        : typeof raw.slot_pengenalan_produk === 'boolean'
          ? raw.slot_pengenalan_produk
        : typeof nested?.slot_pengenalan === 'boolean'
          ? (nested.slot_pengenalan as boolean)
          : null,
    keadaan_produk:
      str(raw.keadaan_produk) || str(raw.keadaanProduk) ||
      str(nested?.keadaan) || str(nested?.keadaan_produk),
    status_merek:
      str(raw.status_merek) || str(raw.statusMerek) || str(raw.merek_status) ||
      str(nested?.status_merek) || str(nested?.statusMerek),
    merek_disebut:
      str(raw.merek_disebut) || str(raw.merekDisebut) ||
      str(nested?.merek_disebut) || str(nested?.merekDisebut),
    belum_ada_shot_pengenalan:
      raw.belum_ada_shot_pengenalan === true ||
      raw.belumAdaShotPengenalan === true ||
      nested?.belum_ada_shot === true,
    pengenalan_produk: nested as KlausaQcStoryboardInput['pengenalan_produk'],
  };
}

function maksudOpsionalDari(raw: Record<string, unknown> | null | undefined): string | null {
  if (!raw) return null;
  for (const key of [
    'maksud',
    'maksud_klausa',
    'maksudKlausa',
    'clause_intent',
    'clauseIntent',
    'intent_klausa',
    'intent',
  ]) {
    const v = raw[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

/** Field kata kunci (Gelombang 13) dari slot/klausa mentah, toleran
 * bentuk lokal/server/QC bersama. */
function kataKunciFieldsDari(
  raw: Record<string, unknown> | null | undefined
): Partial<KlausaQcStoryboardInput> {
  if (!raw) return {};
  const str = (v: unknown) =>
    typeof v === 'string' && v.trim() ? v.trim() : null;
  return {
    kata_kunci: raw.kata_kunci ?? raw.kataKunci,
    kata_kunci_utama: raw.kata_kunci_utama ?? raw.kataKunciUtama,
    kata_kunci_status:
      str(raw.kata_kunci_status) ||
      str(raw.kataKunciStatus) ||
      str(raw.status_bukti_kata_kunci),
    kata_kunci_flag: str(raw.kata_kunci_flag) || str(raw.kataKunciFlag),
    kata_kunci_saran_shot:
      str(raw.kata_kunci_saran_shot) || str(raw.kataKunciSaranShot),
    kata_kunci_jangkar_detik:
      typeof raw.kata_kunci_jangkar_detik === 'number'
        ? raw.kata_kunci_jangkar_detik
        : typeof raw.kataKunciJangkarDetik === 'number'
          ? raw.kataKunciJangkarDetik
          : null,
  };
}

const LABEL_STATUS_KK_VIEW: Record<string, string> = {
  terbukti: 'terbukti',
  pendukung: 'baru pendukung',
  belum_ada: 'belum ada visualnya',
};

/** Label kata kunci siap tampil dari slot, atau null. */
export function labelKataKunciSlot(
  slot: SlotRencana | null | undefined
): string | null {
  const s = (slot || {}) as unknown as Record<string, any>;
  const utama =
    s.kata_kunci_utama && typeof s.kata_kunci_utama === 'object'
      ? s.kata_kunci_utama
      : Array.isArray(s.kata_kunci) && s.kata_kunci.length > 0
        ? s.kata_kunci[0]
        : null;
  if (!utama) return null;
  const teks = String(utama.teks || utama.teksCocok || utama.label || '').trim();
  if (!teks) return null;
  const status = String(
    utama.status || s.kata_kunci_status || 'belum_ada'
  );
  const label = LABEL_STATUS_KK_VIEW[status] || 'belum ada visualnya';
  return `Kata kunci “${teks}” → ${label}`;
}

export function buildStoryboardView(
  report: CoverageQcReport | null | undefined | unknown,
  slots: SlotRencana[] | null | undefined
): Storyboard {
  const raw =
    report && typeof report === 'object'
      ? (report as Record<string, unknown>)
      : null;
  const klausa = Array.isArray(raw?.klausa)
    ? (raw.klausa as Array<Record<string, unknown>>)
    : [];
  const daftarSlot = Array.isArray(slots) ? slots : [];

  // Saran shot per slot dari segmen QC (shot_disarankan) sebagai cadangan.
  const shotPerSlot = new Map<number, string>();
  const statusSegmenPerSlot = new Map<number, string>();
  const segmen = Array.isArray(raw?.segmen)
    ? (raw.segmen as Array<Record<string, unknown>>)
    : [];
  for (const seg of segmen) {
    const indices = asIndexArray(seg?.slot_indices);
    const shot =
      typeof seg?.shot_disarankan === 'string' && seg.shot_disarankan.trim()
        ? seg.shot_disarankan.trim()
        : null;
    const status = typeof seg?.status === 'string' ? seg.status : null;
    for (const idx of indices) {
      if (shot && !shotPerSlot.has(idx)) shotPerSlot.set(idx, shot);
      if (status && !statusSegmenPerSlot.has(idx)) {
        statusSegmenPerSlot.set(idx, status);
      }
    }
  }

  const dariSlot = (slot: SlotRencana | undefined, idx: number) => {
    const s = (slot || {}) as SlotRencana & Record<string, unknown>;
    return {
      teks: typeof s.teks_asli === 'string' ? s.teks_asli : null,
      maksud: maksudOpsionalDari(s),
      buktiAda:
        s.footage_kurang === true ||
        s.unmatched_visual_gap === true ||
        (typeof s.missing_reason === 'string' && s.missing_reason.trim())
          ? false
          : s.status_bukti === 'kuat' || s.status_bukti === 'cukup'
            ? true
            : null,
      saranShot:
        (typeof s.suggested_shot_to_record === 'string' &&
          s.suggested_shot_to_record.trim()) ||
        shotPerSlot.get(idx) ||
        null,
      adeganLabel:
        (typeof s.scene_id === 'string' && s.scene_id.trim()) ||
        (typeof s.video_file === 'string' && s.video_file.trim()) ||
        null,
      alasan:
        typeof s.missing_reason === 'string' && s.missing_reason.trim()
          ? s.missing_reason.trim()
          : typeof s.gap_hint === 'string' && s.gap_hint.trim()
            ? s.gap_hint.trim()
            : null,
      pengenalan: pengenalanFieldsDari(s),
      kataKunci: kataKunciFieldsDari(s),
    };
  };

  if (klausa.length > 0) {
    const input: KlausaQcStoryboardInput[] = klausa.map((k, posisi) => {
      const idx =
        typeof k?.slot_index === 'number' && Number.isFinite(k.slot_index)
          ? k.slot_index
          : posisi;
      const slot = dariSlot(daftarSlot[idx], idx);
      const pengK = pengenalanFieldsDari(k);
      const punyaJudgeAtauVerifier =
        typeof k?.judge_skor === 'number' ||
        typeof k?.judge_gate_pass === 'boolean' ||
        (typeof k?.verifier_status === 'string' && k.verifier_status.trim());
      return {
        ...slot.pengenalan,
        ...(k as KlausaQcStoryboardInput),
        ...pengK,
        // Field pengenalan klausa yang kosong tidak menimpa metadata slot.
        keadaan_produk:
          pengK.keadaan_produk || slot.pengenalan.keadaan_produk,
        status_merek:
          pengK.status_merek || slot.pengenalan.status_merek,
        merek_disebut:
          pengK.merek_disebut || slot.pengenalan.merek_disebut,
        pengenalan_produk:
          pengK.pengenalan_produk ||
          slot.pengenalan.pengenalan_produk,
        slot_pengenalan:
          pengK.slot_pengenalan ?? slot.pengenalan.slot_pengenalan,
        belum_ada_shot_pengenalan:
          pengK.belum_ada_shot_pengenalan ||
          slot.pengenalan.belum_ada_shot_pengenalan,
        // Kata kunci: field QC klausa yang terisi menang, slot cadangan.
        ...(() => {
          const kkK = kataKunciFieldsDari(k);
          const kkS = slot.kataKunci;
          return {
            kata_kunci:
              (Array.isArray(kkK.kata_kunci) && kkK.kata_kunci.length > 0
                ? kkK.kata_kunci
                : kkS.kata_kunci) as KlausaQcStoryboardInput['kata_kunci'],
            kata_kunci_utama: (kkK.kata_kunci_utama ||
              kkS.kata_kunci_utama) as KlausaQcStoryboardInput['kata_kunci_utama'],
            kata_kunci_status: kkK.kata_kunci_status || kkS.kata_kunci_status,
            kata_kunci_flag: kkK.kata_kunci_flag || kkS.kata_kunci_flag,
            kata_kunci_saran_shot:
              kkK.kata_kunci_saran_shot || kkS.kata_kunci_saran_shot,
            kata_kunci_jangkar_detik:
              kkK.kata_kunci_jangkar_detik ?? kkS.kata_kunci_jangkar_detik,
          };
        })(),
        pillar: pengK.pillar || slot.pengenalan.pillar,
        anchor_type:
          pengK.anchor_type || slot.pengenalan.anchor_type,
        arahan_visual:
          pengK.arahan_visual || slot.pengenalan.arahan_visual,
        slot_index: idx,
        teks_klausa:
          (typeof k?.teks_klausa === 'string' && k.teks_klausa.trim()) ||
          slot.teks,
        maksud: maksudOpsionalDari(k) || slot.maksud,
        buktiAda: slot.buktiAda,
        saranShot: slot.saranShot,
        adeganLabel:
          (typeof k?.klip_terpilih === 'string' && k.klip_terpilih.trim()) ||
          slot.adeganLabel,
        // Status segmen hanya cadangan bila klausa belum dinilai judge/
        // verifier, agar segmen perlu_footage (mis. durasi) tidak menimpa
        // penilaian klausa yang sebenarnya lolos.
        status: punyaJudgeAtauVerifier
          ? null
          : statusSegmenPerSlot.get(idx) || null,
        alasan: [
          ...(Array.isArray(k?.judge_failures) ? k.judge_failures : []),
          ...(typeof k?.verifier_alasan === 'string' && k.verifier_alasan.trim()
            ? [k.verifier_alasan]
            : []),
          ...(slot.alasan ? [slot.alasan] : []),
        ],
      };
    });
    return bangunStoryboard(input);
  }

  // Tanpa QC per klausa: storyboard hanya bila slot membawa data QC,
  // supaya rencana lama tanpa QC tidak tiba-tiba menampilkan panel baru.
  const adaDataQcSlot = daftarSlot.some(
    (s) =>
      s?.skor_keselarasan ||
      s?.syarat_keras ||
      s?.qc_verifier_status ||
      s?.brief_klausa ||
      s?.status_bukti ||
      s?.footage_kurang ||
      s?.suggested_shot_to_record ||
      (s as unknown as Record<string, unknown>)?.pengenalan_produk ||
      (s as unknown as Record<string, unknown>)?.keadaan_produk ||
      (s as unknown as Record<string, unknown>)?.status_merek ||
      (s as unknown as Record<string, unknown>)?.kata_kunci_utama ||
      (s as unknown as Record<string, unknown>)?.kata_kunci
  );
  if (!adaDataQcSlot) return bangunStoryboard([]);

  const input: KlausaQcStoryboardInput[] = daftarSlot.map((s, idx) => {
    const slot = dariSlot(s, idx);
    return {
      ...slot.pengenalan,
      ...slot.kataKunci,
      slot_index: idx,
      teks: slot.teks,
      maksud: slot.maksud,
      buktiAda: slot.buktiAda,
      saranShot: slot.saranShot,
      adeganLabel: slot.adeganLabel,
      status: s?.qc_verifier_status || s?.status_bukti || null,
      alignment:
        typeof s?.skor_keselarasan?.total === 'number'
          ? s.skor_keselarasan.total
          : null,
      judgeGatePass:
        typeof s?.syarat_keras?.lolos === 'boolean'
          ? s.syarat_keras.lolos
          : null,
      alasan: [
        ...(slot.alasan ? [slot.alasan] : []),
        ...(typeof s?.qc_verifier_alasan === 'string' && s.qc_verifier_alasan.trim()
          ? [s.qc_verifier_alasan]
          : []),
      ],
      brief: s?.brief_klausa?.ringkasan || null,
    };
  });
  return bangunStoryboard(input);
}

/**
 * ─── Diagnostik reveal satu baris (Gelombang 11) ───
 * Bahasa manusia untuk slot utama reveal: keadaan terpilih, sumber
 * footage demo/detail, status merek, dan alasan fallback bila belum
 * unboxing kemasan utuh. Ditampilkan selalu (bukan terkubur lipatan
 * QC) dan tidak pernah memblokir render.
 */
export interface RevealDiagnostikView {
  slotIndeks: number;
  teks: string;
  /** True bila reveal belum unboxing kemasan utuh bermerek. */
  peringatan: boolean;
  keadaan: string | null;
  sumberRole: string | null;
  statusMerek: string | null;
  alasanFallback: string | null;
}

const ALASAN_FALLBACK_REVEAL: Record<string, string> = {
  reveal_awal_belum_terpenuhi:
    'belum ada shot kemasan utuh/unboxing untuk awal reveal',
  reveal_awal_tanpa_full_bermerek:
    'shot unboxing lengkap bermerek belum terpakai di awal reveal',
  reveal_awal_tanpa_full_sequence:
    'belum rangkaian unboxing lengkap dari kemasan utuh sampai merek terbaca',
  reveal_awal_merek_belum_terbaca:
    'merek pada bungkus belum terbaca jelas',
  shot_pengenalan_dipakai_slot_lain:
    'shot unboxing terbaik bentrok/dipakai adegan lain',
  jendela_reveal_bentrok_adegan_lain:
    'jendela awal reveal bentrok dengan adegan lain',
};

export function revealDiagnostikSatuBaris(
  slots: SlotRencana[] | null | undefined,
  videoSumber?: Array<{ id: number; role?: string | null }> | null
): RevealDiagnostikView | null {
  if (!Array.isArray(slots) || slots.length === 0) return null;
  const indeks = slots.findIndex((s) => {
    const r = s as unknown as Record<string, unknown>;
    return (
      r?.pengenalan_peran === 'pengenalan_utama' ||
      r?.slot_pengenalan === true ||
      r?.slot_pengenalan_produk === true
    );
  });
  if (indeks < 0) return null;
  const slot = slots[indeks] as unknown as Record<string, any>;
  const peng = pengenalanFieldsDari(slot);
  const keadaan = peng.keadaan_produk || null;
  const statusMerek = peng.belum_ada_shot_pengenalan
    ? 'belum_ada_shot'
    : peng.status_merek || null;
  const rangkaian = Boolean(
    slot.rangkaian_lengkap || slot.pengenalan_produk?.rangkaian_lengkap
  );
  const tingkat =
    typeof slot.pengenalan_tingkat === 'string'
      ? slot.pengenalan_tingkat
      : null;
  const flag =
    typeof slot.reveal_qc_flag === 'string' && slot.reveal_qc_flag
      ? slot.reveal_qc_flag
      : null;
  const penuh =
    tingkat === 'penuh' ||
    (rangkaian &&
      !flag &&
      (statusMerek === 'cocok' || !peng.merek_disebut));
  const peringatan = !penuh;
  const sumberRole =
    (typeof slot.reveal_sumber_role === 'string' && slot.reveal_sumber_role) ||
    (typeof slot.kategori_media === 'string' && slot.kategori_media) ||
    videoSumber?.find((v) => Number(v.id) === Number(slot.video_id))?.role ||
    null;
  const keadaanLabel = keadaan
    ? LABEL_KEADAAN_PRODUK[keadaan] || keadaan.replace(/_/g, ' ')
    : 'keadaan belum dinilai';
  const statusLabel =
    statusMerek && statusMerek in LABEL_STATUS_MEREK
      ? LABEL_STATUS_MEREK[statusMerek as StatusMerekStoryboard]
      : 'merek belum dinilai';
  const alasanFallback = peringatan
    ? (flag && ALASAN_FALLBACK_REVEAL[flag]) ||
      (peng.belum_ada_shot_pengenalan
        ? ALASAN_FALLBACK_REVEAL.reveal_awal_belum_terpenuhi
        : keadaan === 'dipakai_model'
          ? 'yang terpilih produk mau/sudah dipakai, bukan kemasan utuh mau di-unboxing'
          : keadaan === 'detail_bahan'
            ? 'yang terpilih detail jarak dekat, bukan kemasan utuh mau di-unboxing'
            : ALASAN_FALLBACK_REVEAL.reveal_awal_tanpa_full_sequence)
    : null;
  const teks =
    `Reveal: ${keadaanLabel}` +
    (sumberRole ? ` · dari footage ${sumberRole}` : '') +
    ` · ${statusLabel}` +
    (rangkaian ? ' · unboxing kemasan utuh lengkap' : '') +
    (alasanFallback ? ` · belum unboxing kemasan utuh: ${alasanFallback}` : '');
  return {
    slotIndeks: indeks,
    teks,
    peringatan,
    keadaan,
    sumberRole,
    statusMerek,
    alasanFallback,
  };
}

export interface BannerPeringatanView {
  teks: string;
  peringatan: boolean;
  slotIndeks: number | null;
}

/**
 * Banner satu baris gabungan (Gelombang 13): diagnostik reveal +
 * peringatan kata kunci keras yang belum ada visualnya, dalam SATU
 * elemen agar UI tidak ganda. Kata kunci merek pada slot reveal yang
 * sudah diperingatkan reveal tidak diulang. Render tetap bisa lanjut.
 */
export function bannerPeringatanSatuBaris(
  slots: SlotRencana[] | null | undefined,
  videoSumber?: Array<{ id: number; role?: string | null }> | null
): BannerPeringatanView | null {
  if (!Array.isArray(slots) || slots.length === 0) return null;
  const reveal = revealDiagnostikSatuBaris(slots, videoSumber);
  const belum: string[] = [];
  slots.forEach((slot, idx) => {
    const s = slot as unknown as Record<string, any>;
    const utama =
      s.kata_kunci_utama && typeof s.kata_kunci_utama === 'object'
        ? s.kata_kunci_utama
        : null;
    if (!utama || utama.kekuatan !== 'keras') return;
    const status = String(utama.status || s.kata_kunci_status || '');
    if (status !== 'belum_ada') return;
    // Jangan gandakan peringatan merek reveal yang sama.
    if (
      reveal?.peringatan &&
      idx === reveal.slotIndeks &&
      /merek|kemasan|brand/i.test(
        `${utama.id || ''} ${utama.label || ''}`
      )
    ) {
      return;
    }
    const teks = String(utama.teks || utama.teksCocok || utama.label || '').trim();
    if (teks && !belum.includes(teks)) belum.push(teks);
  });
  if (!reveal && belum.length === 0) return null;
  const bagian: string[] = [];
  if (reveal) bagian.push(reveal.teks);
  if (belum.length > 0) {
    bagian.push(
      `Kata kunci belum ada visualnya: ${belum
        .map((t) => `“${t}”`)
        .join(', ')} — tambahkan shot pembuktinya bila bisa, render tetap bisa dilanjutkan`
    );
  }
  return {
    teks: bagian.join(' · '),
    peringatan: Boolean(reveal?.peringatan || belum.length > 0),
    slotIndeks: reveal?.slotIndeks ?? null,
  };
}
