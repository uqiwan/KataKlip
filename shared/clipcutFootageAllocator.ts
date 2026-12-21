/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Allocator footage murni dan deterministik.
 *
 * Prinsip kerasnya:
 * - Satu unit footage hanya dipakai satu skrip; tidak ada pemakaian ulang.
 * - Kategori berpasangan hanya mengalokasikan pasangan near + far yang utuh.
 * - Satu video tidak mencampur sourceGroupId yang berbeda.
 * - Surplus dibagikan merata (selisih jumlah unit antarskrip paling banyak 1);
 *   unit yang tidak muat karena batas grup menjadi leftover.
 * - Tanpa Date/random: urutan input yang diacak menghasilkan alokasi yang sama.
 */

export type FootageCategory = 'single_source' | 'paired_near_far';
export type DistanceRole = 'single' | 'near' | 'far';

export interface AllocatorSource {
  id: string;
  filename?: string;
  bucket?: string;
  mediaRole?: string;
  distanceRole?: DistanceRole;
  pairId?: string;
  sourceGroupId?: string;
  durationSec?: number;
  semanticText?: string;
}

export interface AllocatorScript {
  id: string;
  semanticText?: string;
  targetDurationSec?: number;
}

export interface FootageAllocationPlan {
  scriptId: string;
  kind: 'single' | 'pair';
  sourceIds: string[];
  singleIds: string[];
  nearIds: string[];
  farIds: string[];
  sourceGroupIds: string[];
  score: number;
}

export interface FootageAllocationResult {
  plans: FootageAllocationPlan[];
  shortage: {
    scriptIds: string[];
    neededUnits: number;
    availableUnits: number;
    message: string;
  } | null;
  leftoverSourceIds: string[];
  orphanSourceIds: string[];
  warnings: string[];
}

const DEFAULT_GROUP_ID = 'default';

/** Unit alokasi internal: satu sumber single, atau satu pasangan near + far. */
interface AllocationUnit {
  kind: 'single' | 'pair';
  sources: AllocatorSource[];
  singleIds: string[];
  nearIds: string[];
  farIds: string[];
  groupId: string;
  durationSec: number;
  /** Kunci tie-break stabil: nama file (near lebih dulu untuk pasangan). */
  sortName: string;
  /** Kunci tie-break stabil berikutnya: id sumber. */
  sortId: string;
}

function compareText(a: string, b: string): number {
  // Perbandingan code-unit sederhana agar tidak bergantung locale mesin.
  return a < b ? -1 : a > b ? 1 : 0;
}

function groupIdOf(source: AllocatorSource): string {
  const groupId = String(source.sourceGroupId || '').trim();
  return groupId || DEFAULT_GROUP_ID;
}

function durationOf(source: AllocatorSource): number {
  const duration = Number(source.durationSec);
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function sortNameOf(source: AllocatorSource): string {
  return String(source.filename || source.id || '').trim().toLowerCase();
}

function compareSources(a: AllocatorSource, b: AllocatorSource): number {
  return compareText(sortNameOf(a), sortNameOf(b)) || compareText(a.id, b.id);
}

function roleFromLabel(raw: string | undefined): DistanceRole | null {
  const label = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (!label) return null;
  if (label === 'detail' || label === 'near' || label === 'closeup' || label === 'close' || label === 'dekat') {
    return 'near';
  }
  if (label === 'demo' || label === 'far' || label === 'wide' || label === 'jauh') {
    return 'far';
  }
  if (
    label === 'umum' ||
    label === 'hybrid' ||
    label === 'single' ||
    label === 'general' ||
    label === 'utama'
  ) {
    return 'single';
  }
  return null;
}

/**
 * Menentukan peran jarak sumber. distanceRole eksplisit selalu menang;
 * selain itu mediaRole (lebih spesifik) lalu bucket: detail -> near,
 * demo -> far, umum/hybrid -> single. Nilai tak dikenal dianggap single.
 */
export function inferDistanceRole(source: AllocatorSource): DistanceRole {
  if (source.distanceRole === 'single' || source.distanceRole === 'near' || source.distanceRole === 'far') {
    return source.distanceRole;
  }
  return roleFromLabel(source.mediaRole) ?? roleFromLabel(source.bucket) ?? 'single';
}

function tokenize(raw: string | undefined): Set<string> {
  const normalized = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!normalized) return new Set();
  return new Set(normalized.split(/\s+/).filter(Boolean));
}

function filenameTokens(filename: string | undefined): Set<string> {
  // Buang folder dan ekstensi agar token seperti "mp4" tidak ikut dinilai.
  const base = String(filename || '').split(/[\\/]/).pop() || '';
  const stem = base.replace(/\.[a-z0-9]+$/i, '');
  return tokenize(stem);
}

function countOverlap(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const token of a) {
    if (b.has(token)) count += 1;
  }
  return count;
}

function roundScore(score: number): number {
  return Math.round(score * 10000) / 10000;
}

/**
 * Skor kecocokan skrip-sumber yang deterministik: tumpang tindih token
 * semanticText (bobot 10/token) dan nama file (bobot 6/token), ditambah
 * bonus kecukupan durasi maksimal 4 (proporsional terhadap target, sehingga
 * tidak pernah mengalahkan satu token semantik pun).
 */
export function scoreScriptSource(script: AllocatorScript, source: AllocatorSource): number {
  const scriptTokens = tokenize(script.semanticText);
  const semanticOverlap = countOverlap(scriptTokens, tokenize(source.semanticText));
  const filenameOverlap = countOverlap(scriptTokens, filenameTokens(source.filename));

  let durationBonus = 0;
  const target = Number(script.targetDurationSec);
  const duration = durationOf(source);
  if (Number.isFinite(target) && target > 0 && duration > 0) {
    durationBonus = 4 * Math.min(1, duration / target);
  }

  return roundScore(semanticOverlap * 10 + filenameOverlap * 6 + durationBonus);
}

function makeUnit(kind: 'single' | 'pair', sources: AllocatorSource[]): AllocationUnit {
  return {
    kind,
    sources,
    singleIds: kind === 'single' ? sources.map((s) => s.id) : [],
    nearIds: kind === 'pair' ? [sources[0].id] : [],
    farIds: kind === 'pair' ? [sources[1].id] : [],
    groupId: groupIdOf(sources[0]),
    durationSec: sources.reduce((total, s) => total + durationOf(s), 0),
    sortName: sources.map(sortNameOf).join('\u0000'),
    sortId: sources.map((s) => s.id).join('\u0000'),
  };
}

function compareUnits(a: AllocationUnit, b: AllocationUnit): number {
  return compareText(a.sortName, b.sortName) || compareText(a.sortId, b.sortId);
}

/**
 * Membentuk unit pasangan dari daftar near dan far yang sudah sekelompok
 * (pairId sama, atau sama-sama tanpa pairId dalam grup yang sama).
 * Keduanya diurutkan nama file -> id lalu dipasangkan sejajar; sisanya yatim.
 */
function pairUp(
  nearSources: AllocatorSource[],
  farSources: AllocatorSource[],
  units: AllocationUnit[],
  orphans: AllocatorSource[]
): void {
  const near = [...nearSources].sort(compareSources);
  const far = [...farSources].sort(compareSources);
  const pairCount = Math.min(near.length, far.length);
  for (let i = 0; i < pairCount; i += 1) {
    units.push(makeUnit('pair', [near[i], far[i]]));
  }
  orphans.push(...near.slice(pairCount), ...far.slice(pairCount));
}

function buildUnits(
  sources: AllocatorSource[],
  category: FootageCategory
): { units: AllocationUnit[]; orphans: AllocatorSource[] } {
  if (category === 'single_source') {
    // Di kategori ini sumber apa pun diperlakukan sebagai single.
    return { units: sources.map((source) => makeUnit('single', [source])), orphans: [] };
  }

  const units: AllocationUnit[] = [];
  const orphans: AllocatorSource[] = [];

  // Pasangan bernama: hanya near/far dengan pairId sama DAN grup sama.
  // Pasangan tanpa pairId: hanya dipasangkan sesama tanpa pairId se-grup.
  const named = new Map<string, { near: AllocatorSource[]; far: AllocatorSource[] }>();
  const unnamed = new Map<string, { near: AllocatorSource[]; far: AllocatorSource[] }>();

  for (const source of sources) {
    const role = inferDistanceRole(source);
    if (role === 'single') {
      // Sumber single/hybrid tidak bisa membentuk pasangan utuh.
      orphans.push(source);
      continue;
    }
    const pairId = String(source.pairId || '').trim();
    const buckets = pairId ? named : unnamed;
    const key = pairId ? `${groupIdOf(source)}\u0000${pairId}` : groupIdOf(source);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { near: [], far: [] };
      buckets.set(key, bucket);
    }
    bucket[role].push(source);
  }

  for (const bucket of named.values()) pairUp(bucket.near, bucket.far, units, orphans);
  for (const bucket of unnamed.values()) pairUp(bucket.near, bucket.far, units, orphans);

  return { units, orphans };
}

function orphanWarning(source: AllocatorSource): string {
  const role = inferDistanceRole(source);
  const label = source.filename ? `${source.id} (${source.filename})` : source.id;
  if (role === 'single') {
    return `Footage ${label} berperan single sehingga tidak bisa membentuk pasangan near/far dan tidak dialokasikan.`;
  }
  const pasangan = role === 'near' ? 'far' : 'near';
  return `Footage ${role} ${label} tidak memiliki pasangan ${pasangan} yang utuh sehingga tidak dialokasikan.`;
}

export function allocateFootage(input: {
  scripts: AllocatorScript[];
  sources: AllocatorSource[];
  category: FootageCategory;
}): FootageAllocationResult {
  const scripts = input.scripts || [];
  const category = input.category;

  // Duplikat id sumber: kemunculan pertama menang, sisanya diabaikan.
  const seenIds = new Set<string>();
  const duplicateIds: string[] = [];
  const uniqueSources: AllocatorSource[] = [];
  const warnings: string[] = [];
  for (const source of input.sources || []) {
    const id = String(source?.id || '').trim();
    if (!id) {
      warnings.push('Sumber footage tanpa id diabaikan.');
      continue;
    }
    if (seenIds.has(id)) {
      duplicateIds.push(id);
      continue;
    }
    seenIds.add(id);
    uniqueSources.push(source);
  }
  duplicateIds.sort(compareText);
  for (const id of duplicateIds) {
    warnings.push(`Sumber footage duplikat diabaikan: ${id}.`);
  }

  const { units, orphans } = buildUnits(uniqueSources, category);
  const sortedOrphans = [...orphans].sort(compareSources);
  for (const orphan of sortedOrphans) {
    warnings.push(orphanWarning(orphan));
  }
  const orphanSourceIds = sortedOrphans.map((s) => s.id);

  if (scripts.length === 0) {
    const leftover = [...units].sort(compareUnits).flatMap((unit) => unit.sources.map((s) => s.id));
    return { plans: [], shortage: null, leftoverSourceIds: leftover, orphanSourceIds, warnings };
  }

  // Bila unit kurang, skrip awal (urutan input) yang mendapat jatah minimum.
  const eligibleCount = Math.min(scripts.length, units.length);
  const eligibleScripts = scripts.slice(0, eligibleCount);
  const shortageScripts = scripts.slice(eligibleCount);

  const unitScore = (script: AllocatorScript, unit: AllocationUnit): number =>
    unit.sources.reduce((total, source) => total + scoreScriptSource(script, source), 0);

  // Jatah minimum: greedy global atas semua pasangan (skrip, unit),
  // skor tertinggi lebih dulu; tie-break nama file -> id unit -> id skrip.
  interface Candidate {
    scriptIndex: number;
    unit: AllocationUnit;
    score: number;
  }
  const candidates: Candidate[] = [];
  eligibleScripts.forEach((script, scriptIndex) => {
    for (const unit of units) {
      candidates.push({ scriptIndex, unit, score: unitScore(script, unit) });
    }
  });
  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      compareUnits(a.unit, b.unit) ||
      compareText(eligibleScripts[a.scriptIndex].id, eligibleScripts[b.scriptIndex].id) ||
      a.scriptIndex - b.scriptIndex
  );

  const assignedUnits: AllocationUnit[][] = eligibleScripts.map(() => []);
  const assignedScores: number[] = eligibleScripts.map(() => 0);
  const usedUnits = new Set<AllocationUnit>();

  for (const candidate of candidates) {
    if (assignedUnits[candidate.scriptIndex].length > 0) continue;
    if (usedUnits.has(candidate.unit)) continue;
    assignedUnits[candidate.scriptIndex].push(candidate.unit);
    assignedScores[candidate.scriptIndex] += candidate.score;
    usedUnits.add(candidate.unit);
  }

  // Surplus: round-robin ke skrip berunit terkecil lalu berdurasi total
  // terkecil. Batas per skrip ceil(unit/skrip) menjaga selisih <= 1;
  // surplus hanya dari grup yang sama dengan unit pertama skrip itu.
  if (eligibleCount > 0 && units.length > eligibleCount) {
    const capPerScript = Math.ceil(units.length / eligibleCount);
    for (;;) {
      let bestScriptIndex = -1;
      let bestUnit: AllocationUnit | null = null;
      let bestUnitScore = 0;

      const scriptOrder = eligibleScripts
        .map((script, index) => ({
          index,
          id: script.id,
          count: assignedUnits[index].length,
          duration: assignedUnits[index].reduce((total, unit) => total + unit.durationSec, 0),
        }))
        .filter((entry) => entry.count > 0 && entry.count < capPerScript)
        .sort(
          (a, b) =>
            a.count - b.count || a.duration - b.duration || compareText(a.id, b.id) || a.index - b.index
        );

      for (const entry of scriptOrder) {
        const groupId = assignedUnits[entry.index][0].groupId;
        const script = eligibleScripts[entry.index];
        let chosen: AllocationUnit | null = null;
        let chosenScore = 0;
        for (const unit of units) {
          if (usedUnits.has(unit) || unit.groupId !== groupId) continue;
          const score = unitScore(script, unit);
          if (
            !chosen ||
            score > chosenScore ||
            (score === chosenScore && compareUnits(unit, chosen) < 0)
          ) {
            chosen = unit;
            chosenScore = score;
          }
        }
        if (chosen) {
          bestScriptIndex = entry.index;
          bestUnit = chosen;
          bestUnitScore = chosenScore;
          break;
        }
      }

      if (!bestUnit || bestScriptIndex < 0) break;
      assignedUnits[bestScriptIndex].push(bestUnit);
      assignedScores[bestScriptIndex] += bestUnitScore;
      usedUnits.add(bestUnit);
    }
  }

  const plans: FootageAllocationPlan[] = eligibleScripts.map((script, index) => {
    const scriptUnits = assignedUnits[index];
    return {
      scriptId: script.id,
      kind: category === 'paired_near_far' ? 'pair' : 'single',
      sourceIds: scriptUnits.flatMap((unit) => unit.sources.map((s) => s.id)),
      singleIds: scriptUnits.flatMap((unit) => unit.singleIds),
      nearIds: scriptUnits.flatMap((unit) => unit.nearIds),
      farIds: scriptUnits.flatMap((unit) => unit.farIds),
      sourceGroupIds: [...new Set(scriptUnits.map((unit) => unit.groupId))],
      score: roundScore(assignedScores[index]),
    };
  });

  const leftoverSourceIds = units
    .filter((unit) => !usedUnits.has(unit))
    .sort(compareUnits)
    .flatMap((unit) => unit.sources.map((s) => s.id));

  let shortage: FootageAllocationResult['shortage'] = null;
  if (shortageScripts.length > 0) {
    const missing = scripts.length - units.length;
    const unitLabel = category === 'paired_near_far' ? 'pasangan footage' : 'footage';
    shortage = {
      scriptIds: shortageScripts.map((script) => script.id),
      neededUnits: scripts.length,
      availableUnits: units.length,
      message:
        `Kurang ${missing} ${unitLabel} untuk ${scripts.length} skrip ` +
        `(tersedia ${units.length}). Tambah footage atau kurangi skrip; ` +
        `footage tidak dipakai ulang.`,
    };
  }

  return { plans, shortage, leftoverSourceIds, orphanSourceIds, warnings };
}
