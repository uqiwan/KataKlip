/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Normalized Project -> Product -> Wave (Gelombang/Batch) -> ScriptUnit -> VO + Video
 * hierarchy shared by the browser app, local/Android ClipCut engine, and Node server.
 */

export type HierarchyMode = 'affiliate' | 'creator';
export type ProjectMode = 'affiliate' | 'creator' | 'mixed';

export type WaveParityStatus =
  | 'draft'
  | 'vo_partial'
  | 'vo_ready'
  | 'video_partial'
  | 'rendering'
  | 'complete'
  | 'failed';

export type ScriptUnitVoStatus = 'missing' | 'cached' | 'synced' | 'failed';
export type ScriptUnitVideoStatus =
  | 'none'
  | 'planned'
  | 'queued'
  | 'rendering'
  | 'ready'
  | 'failed';

export interface AngleHistoryEntry {
  waveId: string;
  waveCode: string;
  scriptId: string;
  scriptCode: string;
  angle: string;
  angleTag: string;
  hookType?: string;
  hookOpeningLine: string;
  titleSummary: string;
  createdAt: number;
}

export interface WorkspaceProject {
  id: string;
  name: string;
  tag: string;
  slug: string;
  mode: ProjectMode;
  productCount: number;
  waveCount: number;
  videoReadyCount: number;
  pinned?: boolean;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface WorkspaceProduct {
  id: string;
  projectId: string;
  name: string;
  tag: string;
  category: string;
  sourceUrl?: string;
  briefSummary?: string;
  legacyProductId?: string;
  nextWaveNumber: number;
  mediaCount: number;
  angleHistory: AngleHistoryEntry[];
  pinned?: boolean;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ProductMediaAsset {
  id: string;
  productId: string;
  sha256: string;
  bucket: 'detail' | 'demo' | 'umum' | 'bgm';
  filename: string;
  durasi: number | null;
  sizeBytes: number;
  storageRef: string;
  sourceCampaignId?: string;
  mediaRole?: 'detail' | 'demo' | 'umum' | 'hybrid';
  hasAnalysis: boolean;
  analysisSummary?: string;
  useCount: number;
  lastUsedAt?: number;
  createdAt: number;
}

export interface WaveParityCounts {
  scripts: number;
  voReady: number;
  videoPlanned: number;
  videoRendered: number;
  videoFailed: number;
}

export interface WaveParitySummary extends WaveParityCounts {
  isBalanced: boolean;
  isComplete: boolean;
  status: WaveParityStatus;
}

export interface WaveRecord {
  id: string;
  projectId: string;
  productId: string;
  waveNumber: number;
  waveCode: string;
  title: string;
  mode: HierarchyMode;
  sourceSessionId?: string;
  campaignId?: string;
  targetCount: number;
  durationSeconds: number;
  selectedAngles: string[];
  counts: WaveParityCounts;
  status: WaveParityStatus;
  createdAt: number;
  updatedAt: number;
}

export interface ScriptUnitRecord {
  id: string;
  projectId: string;
  productId: string;
  waveId: string;
  waveCode: string;
  order: number;
  scriptCode: string;
  title: string;
  angle: string;
  angleTag: string;
  hookType?: string;
  hookOpeningLine: string;
  contentHash: string;
  voStatus: ScriptUnitVoStatus;
  voCacheKey?: string;
  videoId?: string;
  videoStatus: ScriptUnitVideoStatus;
  outputFilename?: string;
  similarityWarning?: {
    matchedWaveCode: string;
    matchedScriptCode: string;
    score: number;
  };
  updatedAt: number;
}

export interface ActiveWorkflowContext {
  projectId: string | null;
  productId: string | null;
  waveId: string | null;
  mode: HierarchyMode;
}

export interface PreviousWaveContext {
  waveNumber: number;
  avoidedAngles?: string[];
  prioritizedAngles?: string[];
  avoidedHooks?: string[];
  avoidedTitles?: string[];
}

export interface HierarchySnapshot {
  version: 2;
  projects: WorkspaceProject[];
  products: WorkspaceProduct[];
  waves: WaveRecord[];
  scriptUnits: ScriptUnitRecord[];
  productMedia: ProductMediaAsset[];
  migratedAt: number;
}

const ANGLE_ALIAS_MAP: Array<{ pattern: RegExp; tag: string }> = [
  { pattern: /\b(problem|masalah|solusi|pain|keluhan)\b/i, tag: 'Problem' },
  { pattern: /\bugc\b|user\s*generated|testimoni|jujur/i, tag: 'UGC' },
  { pattern: /\b(pov|sudut\s*pandang)\b/i, tag: 'POV' },
  { pattern: /\b(unbox|buka\s*paket)\b/i, tag: 'Unboxing' },
  { pattern: /\b(komparasi|banding|vs|versus|compare)\b/i, tag: 'Komparasi' },
  { pattern: /\b(edukasi|tips|cara|tutorial|panduan|how\s*to)\b/i, tag: 'Edukasi' },
  { pattern: /\b(story|cerita|pengalaman|curhat|dramatis)\b/i, tag: 'Story' },
  { pattern: /\b(review|ulasan|cek\s*detail|bedah)\b/i, tag: 'Review' },
  { pattern: /\b(promo|diskon|flash|harga|hemat|murah|spesial)\b/i, tag: 'Promo' },
  { pattern: /\b(before|after|sebelum|sesudah|transformasi)\b/i, tag: 'BeforeAfter' },
  { pattern: /\b(mitos|fakta|myth|fact)\b/i, tag: 'MitosFakta' },
  { pattern: /\b(listicle|alasan|rekomendasi|top\s*\d+)\b/i, tag: 'Listicle' },
  { pattern: /\b(soft\s*sell|halus|santai)\b/i, tag: 'SoftSell' },
  { pattern: /\b(hard\s*sell|persuasif|closing|scarcity|fomo)\b/i, tag: 'HardSell' },
  { pattern: /\b(aesthetic|estetik|premium|elegan)\b/i, tag: 'Estetik' },
  { pattern: /\b(demo|pemakaian|tes|bukti|uji)\b/i, tag: 'Demo' },
  { pattern: /\b(qna|tanya|jawab|faq)\b/i, tag: 'QnA' },
];

const STOP_WORDS = new Set([
  'dan', 'yang', 'untuk', 'dengan', 'ini', 'itu', 'dari', 'di', 'ke', 'ada', 'bisa', 'jadi',
  'gak', 'ga', 'tidak', 'yg', 'aja', 'sih', 'nih', 'banget', 'kalau', 'kalo', 'buat', 'kita',
  'kamu', 'aku', 'saya', 'nya', 'lebih', 'udah', 'sudah', 'akan', 'atau', 'juga', 'lagi',
  'the', 'and', 'for', 'with', 'this', 'that', 'you', 'your', 'are', 'but', 'not',
]);

export function normalizeLookupSlug(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function formatWaveCode(waveNumber?: number | null): string {
  const safe = Math.max(1, Math.round(Number(waveNumber) || 1));
  const width = safe >= 100 ? 3 : 2;
  return `G${String(safe).padStart(width, '0')}`;
}

export function formatHierarchyScriptCode(order?: number | null, variantTag?: string | null): string {
  const safeOrder = Math.max(1, Math.round(Number(order) || 1));
  const width = safeOrder >= 100 ? 3 : 2;
  const code = `S${String(safeOrder).padStart(width, '0')}`;
  const cleanVar = String(variantTag || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return cleanVar ? `${code}-${cleanVar}` : code;
}

export function deriveAngleTag(rawAngle?: string | null, fallback = 'General'): string {
  const src = String(rawAngle || '').trim();
  if (!src) return fallback;
  for (const rule of ANGLE_ALIAS_MAP) {
    if (rule.pattern.test(src)) return rule.tag;
  }
  const words = src
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  let out = '';
  for (const w of words.slice(0, 2)) {
    const piece = /^[A-Z0-9]{2,4}$/.test(w)
      ? w
      : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    if (!out) out = piece.slice(0, 12);
    else if (out.length + piece.length <= 12) out += piece;
    else break;
  }
  return out || fallback;
}

export function extractOpeningLine(text?: string | null, maxLen = 140): string {
  const clean = String(text || '')
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/[*_`~#>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const sentenceMatch = clean.match(/^(.{12,140}?[.!?])(?:\s|$)/);
  const candidate = sentenceMatch ? sentenceMatch[1] : clean;
  return candidate.length > maxLen ? candidate.slice(0, maxLen).trim() : candidate;
}

export function computeTextFingerprint(text?: string | null): string {
  const normalized = String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function tokenizeForSimilarity(raw?: string | null): Set<string> {
  const words = String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

/**
 * Token Jaccard similarity in [0, 1] used to flag near-duplicate hooks across waves.
 */
export function computeHookSimilarity(a?: string | null, b?: string | null): number {
  const setA = tokenizeForSimilarity(a);
  const setB = tokenizeForSimilarity(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function findClosestPreviousHookMatch(
  hookText: string,
  history: AngleHistoryEntry[],
  currentWaveId?: string | null,
  threshold = 0.58
): { matchedWaveCode: string; matchedScriptCode: string; score: number } | undefined {
  if (!hookText.trim() || !history.length) return undefined;
  let best: { matchedWaveCode: string; matchedScriptCode: string; score: number } | undefined;
  for (const entry of history) {
    if (currentWaveId && entry.waveId === currentWaveId) continue;
    const score = computeHookSimilarity(hookText, entry.hookOpeningLine);
    if (score >= threshold && (!best || score > best.score)) {
      best = {
        matchedWaveCode: entry.waveCode,
        matchedScriptCode: entry.scriptCode,
        score: Math.round(score * 100) / 100,
      };
    }
  }
  return best;
}

export function computeWaveParity(
  counts: Partial<WaveParityCounts> & { renderingCount?: number }
): WaveParitySummary {
  const scripts = Math.max(0, Math.round(Number(counts.scripts) || 0));
  const voReady = Math.max(0, Math.round(Number(counts.voReady) || 0));
  const videoPlanned = Math.max(0, Math.round(Number(counts.videoPlanned) || 0));
  const videoRendered = Math.max(0, Math.round(Number(counts.videoRendered) || 0));
  const videoFailed = Math.max(0, Math.round(Number(counts.videoFailed) || 0));
  const renderingCount = Math.max(0, Math.round(Number(counts.renderingCount) || 0));

  const isBalanced = scripts > 0 && voReady === scripts && videoRendered === scripts;
  const isComplete = isBalanced && videoFailed === 0;

  let status: WaveParityStatus = 'draft';
  if (renderingCount > 0) {
    status = 'rendering';
  } else if (scripts === 0) {
    status = 'draft';
  } else if (videoFailed > 0 && videoRendered + videoFailed >= scripts) {
    status = 'failed';
  } else if (isComplete) {
    status = 'complete';
  } else if (videoRendered > 0 || videoPlanned > 0) {
    status = 'video_partial';
  } else if (voReady >= scripts) {
    status = 'vo_ready';
  } else if (voReady > 0) {
    status = 'vo_partial';
  }

  return {
    scripts,
    voReady,
    videoPlanned,
    videoRendered,
    videoFailed,
    isBalanced,
    isComplete,
    status,
  };
}

/**
 * Builds compact anti-duplication context for Gemini script generation prompts.
 */
export function buildPreviousWaveContext(params: {
  angleHistory: AngleHistoryEntry[];
  availableAngles?: string[];
  nextWaveNumber: number;
  maxEntries?: number;
}): PreviousWaveContext | undefined {
  const history = Array.isArray(params.angleHistory) ? params.angleHistory : [];
  if (history.length === 0) return undefined;

  const maxEntries = params.maxEntries ?? 30;
  const recent = [...history]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, maxEntries);

  const angleCounts = new Map<string, number>();
  for (const item of history) {
    const key = (item.angle || item.angleTag || '').trim();
    if (!key) continue;
    angleCounts.set(key.toLowerCase(), (angleCounts.get(key.toLowerCase()) || 0) + 1);
  }

  const prioritizedAngles: string[] = [];
  if (Array.isArray(params.availableAngles) && params.availableAngles.length > 0) {
    const sorted = [...params.availableAngles].sort((a, b) => {
      const ca = angleCounts.get(a.trim().toLowerCase()) || 0;
      const cb = angleCounts.get(b.trim().toLowerCase()) || 0;
      return ca - cb;
    });
    prioritizedAngles.push(...sorted.slice(0, 8));
  }

  const avoidedAngles = Array.from(
    new Set(
      recent
        .slice(0, 8)
        .map((r) => (r.angle || r.angleTag || '').trim())
        .filter(Boolean)
    )
  );

  const avoidedHooks = Array.from(
    new Set(
      recent
        .map((r) => extractOpeningLine(r.hookOpeningLine, 90))
        .filter((h) => h.length >= 12)
    )
  ).slice(0, 18);

  const avoidedTitles = Array.from(
    new Set(recent.map((r) => String(r.titleSummary || '').trim().slice(0, 72)).filter(Boolean))
  ).slice(0, 18);

  return {
    waveNumber: Math.max(1, Math.round(params.nextWaveNumber || 1)),
    avoidedAngles,
    prioritizedAngles,
    avoidedHooks,
    avoidedTitles,
  };
}

export function buildAntiDuplicatePromptSummary(ctx?: PreviousWaveContext | null): string {
  if (!ctx) return '';
  const hasAny =
    (ctx.avoidedHooks && ctx.avoidedHooks.length > 0) ||
    (ctx.avoidedTitles && ctx.avoidedTitles.length > 0) ||
    (ctx.prioritizedAngles && ctx.prioritizedAngles.length > 0);
  if (!hasAny) return '';

  const lines: string[] = [
    `KONTROL ANTI-DUPLIKASI GELOMBANG ${formatWaveCode(ctx.waveNumber)}:`,
    `- INI ADALAH GELOMBANG BARU. Semua hook, kalimat pembuka, analogi, dan sudut cerita WAJIB berbeda dari gelombang sebelumnya.`,
  ];
  if (ctx.prioritizedAngles && ctx.prioritizedAngles.length > 0) {
    lines.push(
      `- Prioritaskan variasi angle yang paling jarang dipakai: ${ctx.prioritizedAngles.join(', ')}.`
    );
  }
  if (ctx.avoidedHooks && ctx.avoidedHooks.length > 0) {
    lines.push(
      `- JANGAN ulangi pola/kalimat pembuka hook berikut:\n${ctx.avoidedHooks
        .slice(0, 14)
        .map((h) => `  * "${h}"`)
        .join('\n')}`
    );
  }
  if (ctx.avoidedTitles && ctx.avoidedTitles.length > 0) {
    lines.push(
      `- JANGAN ulangi konsep/judul serupa berikut: ${ctx.avoidedTitles.slice(0, 12).join(' | ')}`
    );
  }
  return lines.join('\n');
}

export function buildHierarchyDisplayPath(params: {
  projectName?: string | null;
  productName?: string | null;
  waveCode?: string | null;
  scriptCount?: number | null;
}): string {
  const parts: string[] = [];
  const proj = String(params.projectName || '').trim();
  const prod = String(params.productName || '').trim();
  const wave = String(params.waveCode || '').trim();
  if (proj) parts.push(proj);
  if (prod && prod.toLowerCase() !== proj.toLowerCase()) parts.push(prod);
  if (wave) {
    parts.push(
      typeof params.scriptCount === 'number' && params.scriptCount > 0
        ? `${wave} · ${params.scriptCount} Skrip`
        : wave
    );
  }
  return parts.join(' / ');
}

function makeStablePascalTag(raw: string, maxLen = 16, fallback = 'Item'): string {
  const words = String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  let out = '';
  for (const w of words) {
    const piece = /^[A-Z0-9]{2,4}$/.test(w)
      ? w
      : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    if (!out) out = piece.slice(0, maxLen);
    else if (out.length + piece.length <= maxLen) out += piece;
    else break;
  }
  return out || fallback;
}

function buildCompactProductTag(productName: string, projectName: string): string {
  const projWords = new Set(
    String(projectName || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
  );
  const prodWords = String(productName || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w && !STOP_WORDS.has(w.toLowerCase()));
  const distinct = prodWords.filter((w) => !projWords.has(w.toLowerCase()));
  const chosen = distinct.length > 0 ? distinct : prodWords;
  return makeStablePascalTag(chosen.slice(0, 3).join(' '), 16, 'Produk');
}

export interface LegacyProductInput {
  productId: string;
  name: string;
  category?: string;
  sourceUrl?: string;
  productBrief?: { name?: string; category?: string; summary?: string };
  projectId?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface LegacyAffiliateSessionInput {
  id: string;
  productId?: string;
  projectId?: string;
  waveId?: string;
  waveNumber?: number;
  timestamp: number;
  productName: string;
  category?: string;
  scriptCount?: number;
  durationSeconds?: number;
  config?: { selectedAngles?: string[]; durationSeconds?: number };
  scripts?: Array<{
    id?: string;
    title?: string;
    angle?: string;
    hookType?: string;
    voiceoverOnly?: string;
    segments?: Array<{ spokenDialogue?: string }>;
  }>;
}

export interface LegacyCreatorSessionInput {
  id: string;
  timestamp: number;
  title: string;
  category?: string;
  scriptCount?: number;
  project?: {
    projectId?: string;
    projectName?: string;
    brief?: { topicAndCore?: { mainTopic?: string; angle?: string } };
    scriptSettings?: { foundation?: { durationPreset?: number | 'custom'; customDurationSeconds?: number } };
    scriptVersions?: Array<{
      id?: string;
      title?: string;
      narration?: string;
      versionNumber?: number;
      estimatedDurationSeconds?: number;
      segments?: Array<{ narration?: string }>;
    }>;
  };
}

export interface LegacyClipcutProjectInput {
  campaign: {
    id: string;
    title: string;
    nama_produk?: string;
    product_id?: string;
    project_id?: string;
    project_name?: string;
    wave_id?: string;
    wave_number?: number;
    wave_code?: string;
    gagaswara_project_id?: string;
    source_origin?: string;
    created_at?: string;
    updated_at?: string;
  };
  videos?: Array<{
    id: string;
    title?: string;
    order?: number;
    status?: string;
    has_output?: boolean;
    output_filename?: string | null;
  }>;
}

export interface LegacyMigrationResult {
  snapshot: HierarchySnapshot;
  stats: {
    projectsCreated: number;
    productsCreated: number;
    wavesCreated: number;
    scriptUnitsCreated: number;
    linkedCampaigns: number;
    orphanCampaigns: number;
  };
  sessionToWaveId: Record<string, string>;
  campaignToWaveId: Record<string, string>;
}

/**
 * Pure, idempotent, non-destructive migrator that converts legacy flat stores
 * (SavedProductProfile, HistorySession, CreatorHistorySession, ClipCut campaigns)
 * into the normalized Project -> Product -> Wave -> ScriptUnit hierarchy.
 */
export function migrateLegacyDataToHierarchy(input: {
  savedProducts?: LegacyProductInput[];
  affiliateHistory?: LegacyAffiliateSessionInput[];
  creatorHistory?: LegacyCreatorSessionInput[];
  clipcutProjects?: LegacyClipcutProjectInput[];
  existing?: Partial<HierarchySnapshot> | null;
  now?: number;
}): LegacyMigrationResult {
  const now = input.now ?? Date.now();
  const projectsMap = new Map<string, WorkspaceProject>();
  const productsMap = new Map<string, WorkspaceProduct>();
  const wavesMap = new Map<string, WaveRecord>();
  const scriptUnitsMap = new Map<string, ScriptUnitRecord>();
  const mediaMap = new Map<string, ProductMediaAsset>();

  for (const p of input.existing?.projects || []) projectsMap.set(p.id, { ...p });
  for (const pr of input.existing?.products || []) productsMap.set(pr.id, { ...pr, angleHistory: [...(pr.angleHistory || [])] });
  for (const w of input.existing?.waves || []) wavesMap.set(w.id, { ...w, counts: { ...w.counts } });
  for (const su of input.existing?.scriptUnits || []) scriptUnitsMap.set(su.id, { ...su });
  for (const m of input.existing?.productMedia || []) mediaMap.set(m.id, { ...m });

  const stats = {
    projectsCreated: 0,
    productsCreated: 0,
    wavesCreated: 0,
    scriptUnitsCreated: 0,
    linkedCampaigns: 0,
    orphanCampaigns: 0,
  };

  const sessionToWaveId: Record<string, string> = {};
  const campaignToWaveId: Record<string, string> = {};

  const projectBySlug = new Map<string, WorkspaceProject>();
  for (const p of projectsMap.values()) projectBySlug.set(p.slug, p);

  const productByLegacyId = new Map<string, WorkspaceProduct>();
  const productByNameSlug = new Map<string, WorkspaceProduct>();
  for (const pr of productsMap.values()) {
    if (pr.legacyProductId) productByLegacyId.set(pr.legacyProductId, pr);
    productByNameSlug.set(normalizeLookupSlug(pr.name), pr);
  }

  const waveBySessionKey = new Map<string, WaveRecord>();
  const waveByCampaignId = new Map<string, WaveRecord>();
  for (const w of wavesMap.values()) {
    if (w.sourceSessionId) waveBySessionKey.set(`${w.mode}:${w.sourceSessionId}`, w);
    if (w.campaignId) waveByCampaignId.set(w.campaignId, w);
  }

  const ensureProject = (name: string, mode: ProjectMode, preferredId?: string, ts = now): WorkspaceProject => {
    const cleanName = String(name || 'Proyek Tanpa Nama').trim() || 'Proyek Tanpa Nama';
    const slug = normalizeLookupSlug(cleanName) || 'proyek';
    if (preferredId && projectsMap.has(preferredId)) {
      const existing = projectsMap.get(preferredId)!;
      if (existing.mode !== 'mixed' && existing.mode !== mode) existing.mode = 'mixed';
      return existing;
    }
    const bySlug = projectBySlug.get(slug);
    if (bySlug) {
      if (bySlug.mode !== 'mixed' && bySlug.mode !== mode) bySlug.mode = 'mixed';
      return bySlug;
    }
    const id = preferredId || `proj_${slug.slice(0, 28)}_${computeTextFingerprint(cleanName).slice(0, 6)}`;
    const created: WorkspaceProject = {
      id,
      name: cleanName,
      tag: makeStablePascalTag(cleanName, 16, 'Proyek'),
      slug,
      mode,
      productCount: 0,
      waveCount: 0,
      videoReadyCount: 0,
      createdAt: ts,
      updatedAt: ts,
    };
    projectsMap.set(id, created);
    projectBySlug.set(slug, created);
    stats.projectsCreated++;
    return created;
  };

  const ensureProduct = (params: {
    name: string;
    category?: string;
    sourceUrl?: string;
    legacyProductId?: string;
    projectId?: string;
    mode: ProjectMode;
    ts?: number;
  }): WorkspaceProduct => {
    const cleanName = String(params.name || 'Produk Tanpa Nama').trim() || 'Produk Tanpa Nama';
    const nameSlug = normalizeLookupSlug(cleanName) || 'produk';
    const ts = params.ts ?? now;

    if (params.legacyProductId && productByLegacyId.has(params.legacyProductId)) {
      return productByLegacyId.get(params.legacyProductId)!;
    }
    if (productByNameSlug.has(nameSlug)) {
      const existing = productByNameSlug.get(nameSlug)!;
      if (params.legacyProductId && !existing.legacyProductId) {
        existing.legacyProductId = params.legacyProductId;
        productByLegacyId.set(params.legacyProductId, existing);
      }
      return existing;
    }

    const project = ensureProject(cleanName, params.mode, params.projectId, ts);
    const id = params.legacyProductId || `prod_${nameSlug.slice(0, 28)}_${computeTextFingerprint(cleanName).slice(0, 6)}`;
    const created: WorkspaceProduct = {
      id,
      projectId: project.id,
      name: cleanName,
      tag: buildCompactProductTag(cleanName, project.name),
      category: String(params.category || '').trim(),
      ...(params.sourceUrl ? { sourceUrl: params.sourceUrl } : {}),
      ...(params.legacyProductId ? { legacyProductId: params.legacyProductId } : {}),
      nextWaveNumber: 1,
      mediaCount: 0,
      angleHistory: [],
      createdAt: ts,
      updatedAt: ts,
    };
    productsMap.set(id, created);
    productByNameSlug.set(nameSlug, created);
    if (params.legacyProductId) productByLegacyId.set(params.legacyProductId, created);
    stats.productsCreated++;
    return created;
  };

  // 1) Seed from SavedProductProfile
  for (const sp of input.savedProducts || []) {
    if (!sp?.productId || !sp?.name) continue;
    ensureProduct({
      name: sp.name,
      category: sp.category || sp.productBrief?.category || '',
      sourceUrl: sp.sourceUrl,
      legacyProductId: sp.productId,
      projectId: sp.projectId,
      mode: 'affiliate',
      ts: sp.createdAt || sp.updatedAt || now,
    });
  }

  // Index clipcut campaigns by gagaswara_project_id for fast linking
  const campByGagaswaraId = new Map<string, LegacyClipcutProjectInput>();
  for (const item of input.clipcutProjects || []) {
    const gid = (item.campaign?.gagaswara_project_id || '').trim();
    if (gid) campByGagaswaraId.set(gid, item);
  }

  const nextWaveNumberFor = (product: WorkspaceProduct, requested?: number): number => {
    const existingWaves = Array.from(wavesMap.values()).filter((w) => w.productId === product.id);
    const maxNum = existingWaves.reduce((m, w) => Math.max(m, w.waveNumber || 0), 0);
    const chosen = requested && requested > 0 ? requested : Math.max(maxNum + 1, product.nextWaveNumber || 1);
    product.nextWaveNumber = Math.max(product.nextWaveNumber || 1, maxNum + 1, chosen + 1);
    return chosen;
  };

  // 2) Affiliate history sessions -> Waves (oldest -> newest so G01 is earliest!)
  const sortedAff = [...(input.affiliateHistory || [])].sort(
    (a, b) => (a.timestamp || 0) - (b.timestamp || 0)
  );
  for (const sess of sortedAff) {
    if (!sess?.id) continue;
    const key = `affiliate:${sess.id}`;
    const linkedCamp =
      campByGagaswaraId.get(`aff:${sess.id}`) ||
      (input.clipcutProjects || []).find((c) => c?.campaign?.id === `aff_${sess.id}`);

    const product = ensureProduct({
      name: sess.productName || 'Produk Affiliate',
      category: sess.category || '',
      legacyProductId: sess.productId,
      projectId: sess.projectId,
      mode: 'affiliate',
      ts: sess.timestamp || now,
    });

    let wave = waveBySessionKey.get(key);
    if (!wave) {
      const waveNumber = nextWaveNumberFor(product, sess.waveNumber);
      const waveCode = formatWaveCode(waveNumber);
      const scripts = Array.isArray(sess.scripts) ? sess.scripts : [];
      const videos = linkedCamp?.videos || [];
      const videoRendered = videos.filter((v) => v.has_output || v.status === 'selesai').length;
      const videoFailed = videos.filter((v) => v.status === 'gagal' || v.status === 'perlu_perhatian').length;
      const parity = computeWaveParity({
        scripts: scripts.length || sess.scriptCount || 0,
        voReady: Math.min(scripts.length || sess.scriptCount || 0, videos.length),
        videoPlanned: videos.length,
        videoRendered,
        videoFailed,
      });
      const waveId = sess.waveId || `wave_${sess.id}`;
      wave = {
        id: waveId,
        projectId: product.projectId,
        productId: product.id,
        waveNumber,
        waveCode,
        title: `${waveCode} · ${product.name}`,
        mode: 'affiliate',
        sourceSessionId: sess.id,
        ...(linkedCamp ? { campaignId: linkedCamp.campaign.id } : {}),
        targetCount: scripts.length || sess.scriptCount || 0,
        durationSeconds: Number(sess.durationSeconds || sess.config?.durationSeconds || 30),
        selectedAngles: Array.isArray(sess.config?.selectedAngles) ? sess.config!.selectedAngles : [],
        counts: {
          scripts: parity.scripts,
          voReady: parity.voReady,
          videoPlanned: parity.videoPlanned,
          videoRendered: parity.videoRendered,
          videoFailed: parity.videoFailed,
        },
        status: parity.status,
        createdAt: sess.timestamp || now,
        updatedAt: sess.timestamp || now,
      };
      wavesMap.set(wave.id, wave);
      waveBySessionKey.set(key, wave);
      if (linkedCamp) {
        waveByCampaignId.set(linkedCamp.campaign.id, wave);
        campaignToWaveId[linkedCamp.campaign.id] = wave.id;
        stats.linkedCampaigns++;
      }
      stats.wavesCreated++;

      // Materialize lightweight ScriptUnit records + angle history
      const existingAngleScriptIds = new Set(product.angleHistory.map((a) => a.scriptId));
      scripts.forEach((sc, idx) => {
        const order = idx + 1;
        const scriptCode = formatHierarchyScriptCode(order);
        const scriptId = sc.id || `${sess.id}_s${order}`;
        const openingSource =
          sc.segments?.[0]?.spokenDialogue || sc.voiceoverOnly || sc.title || '';
        const openingLine = extractOpeningLine(openingSource);
        const angle = String(sc.angle || 'General').trim();
        const angleTag = deriveAngleTag(angle);
        const matchedVideo = videos[idx];
        const unit: ScriptUnitRecord = {
          id: `${wave!.id}::${scriptId}`,
          projectId: product.projectId,
          productId: product.id,
          waveId: wave!.id,
          waveCode: wave!.waveCode,
          order,
          scriptCode,
          title: String(sc.title || `Skrip #${order}`).trim(),
          angle,
          angleTag,
          ...(sc.hookType ? { hookType: sc.hookType } : {}),
          hookOpeningLine: openingLine,
          contentHash: computeTextFingerprint(openingSource || sc.title || scriptId),
          voStatus: matchedVideo ? 'synced' : 'missing',
          ...(matchedVideo ? { videoId: matchedVideo.id } : {}),
          videoStatus: matchedVideo
            ? matchedVideo.has_output || matchedVideo.status === 'selesai'
              ? 'ready'
              : matchedVideo.status === 'gagal'
                ? 'failed'
                : 'planned'
            : 'none',
          ...(matchedVideo?.output_filename ? { outputFilename: matchedVideo.output_filename } : {}),
          updatedAt: sess.timestamp || now,
        };
        if (!scriptUnitsMap.has(unit.id)) {
          scriptUnitsMap.set(unit.id, unit);
          stats.scriptUnitsCreated++;
        }
        if (!existingAngleScriptIds.has(scriptId)) {
          product.angleHistory.push({
            waveId: wave!.id,
            waveCode: wave!.waveCode,
            scriptId,
            scriptCode,
            angle,
            angleTag,
            ...(sc.hookType ? { hookType: sc.hookType } : {}),
            hookOpeningLine: openingLine,
            titleSummary: String(sc.title || '').slice(0, 80),
            createdAt: sess.timestamp || now,
          });
          existingAngleScriptIds.add(scriptId);
        }
      });
    } else if (linkedCamp && !wave.campaignId) {
      wave.campaignId = linkedCamp.campaign.id;
      waveByCampaignId.set(linkedCamp.campaign.id, wave);
      campaignToWaveId[linkedCamp.campaign.id] = wave.id;
      stats.linkedCampaigns++;
    }
    sessionToWaveId[key] = wave.id;
  }

  // 3) Creator history sessions -> Waves (mode: 'creator')
  const sortedCreator = [...(input.creatorHistory || [])].sort(
    (a, b) => (a.timestamp || 0) - (b.timestamp || 0)
  );
  for (const sess of sortedCreator) {
    if (!sess?.id) continue;
    const key = `creator:${sess.id}`;
    const linkedCamp =
      campByGagaswaraId.get(`creator:${sess.id}`) ||
      (sess.project?.projectId ? campByGagaswaraId.get(`creator:${sess.project.projectId}`) : undefined);

    const productName =
      sess.project?.projectName || sess.title || 'Konten Kreator';
    const product = ensureProduct({
      name: productName,
      category: sess.category || 'Konten Kreator',
      mode: 'creator',
      ts: sess.timestamp || now,
    });

    let wave = waveBySessionKey.get(key);
    if (!wave) {
      const waveNumber = nextWaveNumberFor(product);
      const waveCode = formatWaveCode(waveNumber);
      const versions = Array.isArray(sess.project?.scriptVersions)
        ? sess.project!.scriptVersions!
        : [];
      const videos = linkedCamp?.videos || [];
      const videoRendered = videos.filter((v) => v.has_output || v.status === 'selesai').length;
      const videoFailed = videos.filter((v) => v.status === 'gagal').length;
      const parity = computeWaveParity({
        scripts: versions.length || sess.scriptCount || 0,
        voReady: Math.min(versions.length || sess.scriptCount || 0, videos.length),
        videoPlanned: videos.length,
        videoRendered,
        videoFailed,
      });
      const waveId = `wave_cr_${sess.id}`;
      wave = {
        id: waveId,
        projectId: product.projectId,
        productId: product.id,
        waveNumber,
        waveCode,
        title: `${waveCode} · ${sess.title || product.name}`,
        mode: 'creator',
        sourceSessionId: sess.id,
        ...(linkedCamp ? { campaignId: linkedCamp.campaign.id } : {}),
        targetCount: versions.length || sess.scriptCount || 0,
        durationSeconds: Number(
          versions[0]?.estimatedDurationSeconds ||
            (sess.project?.scriptSettings?.foundation?.durationPreset !== 'custom'
              ? sess.project?.scriptSettings?.foundation?.durationPreset
              : sess.project?.scriptSettings?.foundation?.customDurationSeconds) ||
            60
        ),
        selectedAngles: sess.project?.brief?.topicAndCore?.angle
          ? [sess.project.brief.topicAndCore.angle]
          : [],
        counts: {
          scripts: parity.scripts,
          voReady: parity.voReady,
          videoPlanned: parity.videoPlanned,
          videoRendered: parity.videoRendered,
          videoFailed: parity.videoFailed,
        },
        status: parity.status,
        createdAt: sess.timestamp || now,
        updatedAt: sess.timestamp || now,
      };
      wavesMap.set(wave.id, wave);
      waveBySessionKey.set(key, wave);
      if (linkedCamp) {
        waveByCampaignId.set(linkedCamp.campaign.id, wave);
        campaignToWaveId[linkedCamp.campaign.id] = wave.id;
        stats.linkedCampaigns++;
      }
      stats.wavesCreated++;

      versions.forEach((v, idx) => {
        const order = idx + 1;
        const scriptCode = formatHierarchyScriptCode(order);
        const scriptId = v.id || `${sess.id}_v${order}`;
        const opening = extractOpeningLine(v.segments?.[0]?.narration || v.narration || v.title);
        const angle = String(sess.project?.brief?.topicAndCore?.angle || 'Story').trim();
        const angleTag = deriveAngleTag(angle, 'Creator');
        const matchedVideo = videos[idx];
        const unit: ScriptUnitRecord = {
          id: `${wave!.id}::${scriptId}`,
          projectId: product.projectId,
          productId: product.id,
          waveId: wave!.id,
          waveCode: wave!.waveCode,
          order,
          scriptCode,
          title: String(v.title || `Versi #${order}`).trim(),
          angle,
          angleTag,
          hookOpeningLine: opening,
          contentHash: computeTextFingerprint(opening || scriptId),
          voStatus: matchedVideo ? 'synced' : 'missing',
          ...(matchedVideo ? { videoId: matchedVideo.id } : {}),
          videoStatus: matchedVideo
            ? matchedVideo.has_output || matchedVideo.status === 'selesai'
              ? 'ready'
              : matchedVideo.status === 'gagal'
                ? 'failed'
                : 'planned'
            : 'none',
          ...(matchedVideo?.output_filename ? { outputFilename: matchedVideo.output_filename } : {}),
          updatedAt: sess.timestamp || now,
        };
        if (!scriptUnitsMap.has(unit.id)) {
          scriptUnitsMap.set(unit.id, unit);
          stats.scriptUnitsCreated++;
        }
      });
    }
    sessionToWaveId[key] = wave.id;
  }

  // 4) Orphan ClipCut campaigns (manual / unlinked) -> safe Arsip ClipCut bucket
  for (const item of input.clipcutProjects || []) {
    const camp = item.campaign;
    if (!camp?.id || waveByCampaignId.has(camp.id)) continue;
    const ts = Date.parse(camp.created_at || camp.updated_at || '') || now;
    const mode: HierarchyMode =
      camp.source_origin === 'gagaswara_creator' ? 'creator' : 'affiliate';
    const archiveProject = camp.project_name
      ? ensureProject(camp.project_name, mode, camp.project_id, ts)
      : ensureProject('Arsip ClipCut', mode, 'proj_arsip_clipcut', ts);
    const prodName = camp.nama_produk || camp.title || 'Campaign ClipCut';
    const product = ensureProduct({
      name: prodName,
      legacyProductId: camp.product_id,
      projectId: archiveProject.id,
      mode,
      ts,
    });
    const waveNumber = nextWaveNumberFor(product, camp.wave_number);
    const waveCode = camp.wave_code || formatWaveCode(waveNumber);
    const videos = item.videos || [];
    const videoRendered = videos.filter((v) => v.has_output || v.status === 'selesai').length;
    const videoFailed = videos.filter((v) => v.status === 'gagal').length;
    const parity = computeWaveParity({
      scripts: videos.length,
      voReady: videos.length,
      videoPlanned: videos.length,
      videoRendered,
      videoFailed,
    });
    const waveId = camp.wave_id || `wave_cc_${camp.id}`;
    const wave: WaveRecord = {
      id: waveId,
      projectId: product.projectId,
      productId: product.id,
      waveNumber,
      waveCode,
      title: `${waveCode} · ${camp.title || prodName}`,
      mode,
      campaignId: camp.id,
      targetCount: videos.length,
      durationSeconds: 30,
      selectedAngles: [],
      counts: {
        scripts: parity.scripts,
        voReady: parity.voReady,
        videoPlanned: parity.videoPlanned,
        videoRendered: parity.videoRendered,
        videoFailed: parity.videoFailed,
      },
      status: parity.status,
      createdAt: ts,
      updatedAt: Date.parse(camp.updated_at || '') || ts,
    };
    wavesMap.set(wave.id, wave);
    waveByCampaignId.set(camp.id, wave);
    campaignToWaveId[camp.id] = wave.id;
    stats.wavesCreated++;
    stats.orphanCampaigns++;
  }

  // 5) Recompute aggregate rollups cleanly
  const allProducts = Array.from(productsMap.values());
  const allWaves = Array.from(wavesMap.values());
  const allMedia = Array.from(mediaMap.values());

  for (const pr of allProducts) {
    pr.mediaCount = allMedia.filter((m) => m.productId === pr.id).length;
    const prWaves = allWaves.filter((w) => w.productId === pr.id);
    const maxWaveNum = prWaves.reduce((m, w) => Math.max(m, w.waveNumber || 0), 0);
    pr.nextWaveNumber = Math.max(pr.nextWaveNumber || 1, maxWaveNum + 1);
  }

  const allProjects = Array.from(projectsMap.values());
  for (const p of allProjects) {
    const pProducts = allProducts.filter((pr) => pr.projectId === p.id && !pr.archived);
    const pWaves = allWaves.filter((w) => w.projectId === p.id);
    p.productCount = pProducts.length;
    p.waveCount = pWaves.length;
    p.videoReadyCount = pWaves.reduce((sum, w) => sum + (w.counts?.videoRendered || 0), 0);
  }

  return {
    snapshot: {
      version: 2,
      projects: allProjects.sort((a, b) => b.updatedAt - a.updatedAt),
      products: allProducts.sort((a, b) => b.updatedAt - a.updatedAt),
      waves: allWaves.sort((a, b) => b.createdAt - a.createdAt),
      scriptUnits: Array.from(scriptUnitsMap.values()),
      productMedia: allMedia,
      migratedAt: now,
    },
    stats,
    sessionToWaveId,
    campaignToWaveId,
  };
}
