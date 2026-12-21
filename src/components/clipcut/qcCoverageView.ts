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
      (s) => s?.skor_keselarasan || s?.syarat_keras || s?.qc_verifier_status
    )
  ) {
    return [];
  }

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
