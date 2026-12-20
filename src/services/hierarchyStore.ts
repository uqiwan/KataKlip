/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ActiveWorkflowContext,
  AngleHistoryEntry,
  HierarchySnapshot,
  LegacyAffiliateSessionInput,
  LegacyClipcutProjectInput,
  LegacyCreatorSessionInput,
  LegacyMigrationResult,
  LegacyProductInput,
  ProductMediaAsset,
  ScriptUnitRecord,
  WaveRecord,
  WorkspaceProduct,
  WorkspaceProject,
} from '../../shared/projectHierarchy';
import {
  computeTextFingerprint,
  computeWaveParity,
  deriveAngleTag,
  extractOpeningLine,
  findClosestPreviousHookMatch,
  formatHierarchyScriptCode,
  formatWaveCode,
  migrateLegacyDataToHierarchy,
  normalizeLookupSlug,
} from '../../shared/projectHierarchy';
import type { HistorySession, SavedProductProfile } from '../types';
import type { CreatorHistorySession } from '../types/creator';
import { buildProductTag, buildProjectTag } from '../../shared/scriptNaming';

const DB_NAME = 'kataklip_hierarchy_v1';
const DB_VERSION = 1;

const STORE_META = 'meta';
const STORE_PROJECTS = 'projects';
const STORE_PRODUCTS = 'products';
const STORE_WAVES = 'waves';
const STORE_SCRIPT_UNITS = 'script_units';
const STORE_PRODUCT_MEDIA = 'product_media';
const STORE_WAVE_PAYLOADS = 'wave_payloads';

const LS_FALLBACK_KEY = 'kataklip_hierarchy_fallback_v1';
const LS_ACTIVE_CONTEXT_KEY = 'kataklip_active_workflow_context_v1';
const LS_MIGRATION_BACKUP_KEY = 'kataklip_legacy_backup_before_v2';

export interface WaveScriptPayloadRecord {
  waveId: string;
  mode: 'affiliate' | 'creator';
  affiliateSession?: HistorySession;
  creatorSession?: CreatorHistorySession;
  updatedAt: number;
}

// In-memory fallback when IndexedDB is unavailable (e.g. private contexts or tests)
const memMeta = new Map<string, unknown>();
const memProjects = new Map<string, WorkspaceProject>();
const memProducts = new Map<string, WorkspaceProduct>();
const memWaves = new Map<string, WaveRecord>();
const memScriptUnits = new Map<string, ScriptUnitRecord>();
const memMedia = new Map<string, ProductMediaAsset>();
const memPayloads = new Map<string, WaveScriptPayloadRecord>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
          const s = db.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
          s.createIndex('by_project', 'projectId', { unique: false });
          s.createIndex('by_legacy', 'legacyProductId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_WAVES)) {
          const s = db.createObjectStore(STORE_WAVES, { keyPath: 'id' });
          s.createIndex('by_project', 'projectId', { unique: false });
          s.createIndex('by_product', 'productId', { unique: false });
          s.createIndex('by_campaign', 'campaignId', { unique: false });
          s.createIndex('by_session', 'sourceSessionId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_SCRIPT_UNITS)) {
          const s = db.createObjectStore(STORE_SCRIPT_UNITS, { keyPath: 'id' });
          s.createIndex('by_wave', 'waveId', { unique: false });
          s.createIndex('by_product', 'productId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_PRODUCT_MEDIA)) {
          const s = db.createObjectStore(STORE_PRODUCT_MEDIA, { keyPath: 'id' });
          s.createIndex('by_product', 'productId', { unique: false });
          s.createIndex('by_sha256', 'sha256', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_WAVE_PAYLOADS)) {
          db.createObjectStore(STORE_WAVE_PAYLOADS, { keyPath: 'waveId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function memStoreFor(name: string): Map<string, any> {
  switch (name) {
    case STORE_META: return memMeta;
    case STORE_PROJECTS: return memProjects;
    case STORE_PRODUCTS: return memProducts;
    case STORE_WAVES: return memWaves;
    case STORE_SCRIPT_UNITS: return memScriptUnits;
    case STORE_PRODUCT_MEDIA: return memMedia;
    case STORE_WAVE_PAYLOADS: return memPayloads;
    default: return memMeta;
  }
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  if (!db) return memStoreFor(storeName).get(key) as T | undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  if (!db) return Array.from(memStoreFor(storeName).values()) as T[];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbGetAllByIndex<T>(
  storeName: string,
  indexName: string,
  value: string
): Promise<T[]> {
  const db = await openDb();
  if (!db) {
    const all = Array.from(memStoreFor(storeName).values()) as Array<Record<string, unknown>>;
    const field =
      indexName === 'by_project'
        ? 'projectId'
        : indexName === 'by_product'
          ? 'productId'
          : indexName === 'by_wave'
            ? 'waveId'
            : indexName === 'by_campaign'
              ? 'campaignId'
              : indexName === 'by_session'
                ? 'sourceSessionId'
                : indexName === 'by_legacy'
                  ? 'legacyProductId'
                  : indexName === 'by_sha256'
                    ? 'sha256'
                    : '';
    if (!field) return [];
    return all.filter((item) => item[field] === value) as T[];
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      if (!store.indexNames.contains(indexName)) {
        resolve([]);
        return;
      }
      const req = store.index(indexName).getAll(value);
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbPut<T>(storeName: string, value: T, explicitKey?: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    const map = memStoreFor(storeName);
    const k =
      explicitKey ??
      (value as any)?.id ??
      (value as any)?.waveId;
    if (k !== undefined) map.set(String(k), value);
    persistFallbackSnapshotIfNoIdb();
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      if (explicitKey !== undefined) store.put(value, explicitKey);
      else store.put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbPutMany<T>(storeName: string, values: T[]): Promise<void> {
  if (!values.length) return;
  const db = await openDb();
  if (!db) {
    const map = memStoreFor(storeName);
    for (const v of values) {
      const k = (v as any)?.id ?? (v as any)?.waveId;
      if (k !== undefined) map.set(String(k), v);
    }
    persistFallbackSnapshotIfNoIdb();
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const v of values) store.put(v);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memStoreFor(storeName).delete(key);
    persistFallbackSnapshotIfNoIdb();
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function persistFallbackSnapshotIfNoIdb(): void {
  if (typeof localStorage === 'undefined' || typeof indexedDB !== 'undefined') return;
  try {
    const compact: HierarchySnapshot = {
      version: 2,
      projects: Array.from(memProjects.values()),
      products: Array.from(memProducts.values()),
      waves: Array.from(memWaves.values()),
      scriptUnits: Array.from(memScriptUnits.values()),
      productMedia: Array.from(memMedia.values()),
      migratedAt: Date.now(),
    };
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(compact));
  } catch {
    // ignore quota error on fallback
  }
}

export function getActiveWorkflowContext(): ActiveWorkflowContext {
  if (typeof localStorage === 'undefined') {
    return { projectId: null, productId: null, waveId: null, mode: 'affiliate' };
  }
  try {
    const raw = localStorage.getItem(LS_ACTIVE_CONTEXT_KEY);
    if (!raw) return { projectId: null, productId: null, waveId: null, mode: 'affiliate' };
    const parsed = JSON.parse(raw) as Partial<ActiveWorkflowContext>;
    return {
      projectId: typeof parsed.projectId === 'string' && parsed.projectId ? parsed.projectId : null,
      productId: typeof parsed.productId === 'string' && parsed.productId ? parsed.productId : null,
      waveId: typeof parsed.waveId === 'string' && parsed.waveId ? parsed.waveId : null,
      mode: parsed.mode === 'creator' ? 'creator' : 'affiliate',
    };
  } catch {
    return { projectId: null, productId: null, waveId: null, mode: 'affiliate' };
  }
}

export function setActiveWorkflowContext(ctx: ActiveWorkflowContext): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_ACTIVE_CONTEXT_KEY, JSON.stringify(ctx));
  } catch {
    // ignore
  }
}

export async function loadHierarchySnapshot(): Promise<HierarchySnapshot> {
  const [projects, products, waves, scriptUnits, productMedia] = await Promise.all([
    idbGetAll<WorkspaceProject>(STORE_PROJECTS),
    idbGetAll<WorkspaceProduct>(STORE_PRODUCTS),
    idbGetAll<WaveRecord>(STORE_WAVES),
    idbGetAll<ScriptUnitRecord>(STORE_SCRIPT_UNITS),
    idbGetAll<ProductMediaAsset>(STORE_PRODUCT_MEDIA),
  ]);
  return {
    version: 2,
    projects: projects.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt),
    products: products.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt),
    waves: waves.sort((a, b) => b.createdAt - a.createdAt),
    scriptUnits,
    productMedia,
    migratedAt: Date.now(),
  };
}

export async function listProjects(): Promise<WorkspaceProject[]> {
  const items = await idbGetAll<WorkspaceProject>(STORE_PROJECTS);
  return items.sort(
    (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt
  );
}

export async function getProject(id: string): Promise<WorkspaceProject | undefined> {
  return idbGet<WorkspaceProject>(STORE_PROJECTS, id);
}

export async function saveProject(project: WorkspaceProject): Promise<void> {
  await idbPut(STORE_PROJECTS, project);
}

export async function createOrGetProject(params: {
  name: string;
  mode?: 'affiliate' | 'creator' | 'mixed';
  id?: string;
}): Promise<WorkspaceProject> {
  const cleanName = String(params.name || '').trim() || 'Proyek Tanpa Nama';
  const slug = normalizeLookupSlug(cleanName) || 'proyek';
  const existing = await listProjects();
  const byId = params.id ? existing.find((p) => p.id === params.id) : undefined;
  const bySlug = existing.find((p) => p.slug === slug);
  const found = byId || bySlug;
  if (found) {
    if (params.mode && found.mode !== 'mixed' && found.mode !== params.mode) {
      const updated = { ...found, mode: 'mixed' as const, updatedAt: Date.now() };
      await saveProject(updated);
      return updated;
    }
    return found;
  }
  const now = Date.now();
  const created: WorkspaceProject = {
    id: params.id || `proj_${slug.slice(0, 26)}_${now.toString(36)}`,
    name: cleanName,
    tag: buildProjectTag(cleanName, 'Proyek'),
    slug,
    mode: params.mode || 'affiliate',
    productCount: 0,
    waveCount: 0,
    videoReadyCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await saveProject(created);
  return created;
}

export async function deleteProject(projectId: string): Promise<void> {
  const products = await listProductsByProject(projectId);
  for (const pr of products) {
    await deleteProductCascade(pr.id);
  }
  await idbDelete(STORE_PROJECTS, projectId);
}

export async function listProductsByProject(projectId: string): Promise<WorkspaceProduct[]> {
  const items = await idbGetAllByIndex<WorkspaceProduct>(STORE_PRODUCTS, 'by_project', projectId);
  return items.sort(
    (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt
  );
}

export async function listAllProducts(): Promise<WorkspaceProduct[]> {
  const items = await idbGetAll<WorkspaceProduct>(STORE_PRODUCTS);
  return items.sort(
    (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt
  );
}

export async function getProduct(id: string): Promise<WorkspaceProduct | undefined> {
  return idbGet<WorkspaceProduct>(STORE_PRODUCTS, id);
}

export async function saveProduct(product: WorkspaceProduct): Promise<void> {
  await idbPut(STORE_PRODUCTS, product);
  await recomputeProjectRollup(product.projectId);
}

export async function createOrUpdateHierarchyProduct(params: {
  projectId: string;
  projectName: string;
  name: string;
  category?: string;
  sourceUrl?: string;
  legacyProductId?: string;
  id?: string;
}): Promise<WorkspaceProduct> {
  const cleanName = String(params.name || '').trim() || params.projectName || 'Produk';
  const existingAll = await listAllProducts();
  const byId = params.id ? existingAll.find((p) => p.id === params.id) : undefined;
  const byLegacy = params.legacyProductId
    ? existingAll.find((p) => p.legacyProductId === params.legacyProductId)
    : undefined;
  const bySlug = existingAll.find(
    (p) => p.projectId === params.projectId && normalizeLookupSlug(p.name) === normalizeLookupSlug(cleanName)
  );
  const found = byId || byLegacy || bySlug;
  const now = Date.now();
  if (found) {
    const updated: WorkspaceProduct = {
      ...found,
      projectId: params.projectId || found.projectId,
      name: cleanName,
      tag: buildProductTag(cleanName, params.projectName, 'Produk'),
      category: params.category ?? found.category,
      ...(params.sourceUrl ? { sourceUrl: params.sourceUrl } : {}),
      ...(params.legacyProductId ? { legacyProductId: params.legacyProductId } : {}),
      updatedAt: now,
    };
    await saveProduct(updated);
    return updated;
  }
  const created: WorkspaceProduct = {
    id: params.id || params.legacyProductId || `prod_${normalizeLookupSlug(cleanName).slice(0, 24)}_${now.toString(36)}`,
    projectId: params.projectId,
    name: cleanName,
    tag: buildProductTag(cleanName, params.projectName, 'Produk'),
    category: String(params.category || '').trim(),
    ...(params.sourceUrl ? { sourceUrl: params.sourceUrl } : {}),
    ...(params.legacyProductId ? { legacyProductId: params.legacyProductId } : {}),
    nextWaveNumber: 1,
    mediaCount: 0,
    angleHistory: [],
    createdAt: now,
    updatedAt: now,
  };
  await saveProduct(created);
  return created;
}

export async function moveProductToProject(
  productId: string,
  targetProjectId: string
): Promise<WorkspaceProduct | null> {
  const product = await getProduct(productId);
  const targetProject = await getProject(targetProjectId);
  if (!product || !targetProject) return null;
  const oldProjectId = product.projectId;
  const updatedProduct: WorkspaceProduct = {
    ...product,
    projectId: targetProjectId,
    tag: buildProductTag(product.name, targetProject.name, 'Produk'),
    updatedAt: Date.now(),
  };
  await idbPut(STORE_PRODUCTS, updatedProduct);

  const waves = await listWavesByProduct(productId);
  const updatedWaves = waves.map((w) => ({
    ...w,
    projectId: targetProjectId,
    updatedAt: Date.now(),
  }));
  await idbPutMany(STORE_WAVES, updatedWaves);

  const units = await idbGetAllByIndex<ScriptUnitRecord>(STORE_SCRIPT_UNITS, 'by_product', productId);
  const updatedUnits = units.map((u) => ({ ...u, projectId: targetProjectId }));
  await idbPutMany(STORE_SCRIPT_UNITS, updatedUnits);

  await Promise.all([
    recomputeProjectRollup(oldProjectId),
    recomputeProjectRollup(targetProjectId),
  ]);
  return updatedProduct;
}

async function deleteProductCascade(productId: string): Promise<void> {
  const waves = await listWavesByProduct(productId);
  for (const w of waves) {
    const units = await listScriptUnitsByWave(w.id);
    for (const u of units) await idbDelete(STORE_SCRIPT_UNITS, u.id);
    await idbDelete(STORE_WAVE_PAYLOADS, w.id);
    await idbDelete(STORE_WAVES, w.id);
  }
  const media = await listProductMediaAssets(productId);
  for (const m of media) await idbDelete(STORE_PRODUCT_MEDIA, m.id);
  await idbDelete(STORE_PRODUCTS, productId);
}

export async function listWavesByProduct(productId: string): Promise<WaveRecord[]> {
  const items = await idbGetAllByIndex<WaveRecord>(STORE_WAVES, 'by_product', productId);
  return items.sort((a, b) => b.waveNumber - a.waveNumber || b.createdAt - a.createdAt);
}

export async function listWavesByProject(projectId: string): Promise<WaveRecord[]> {
  const items = await idbGetAllByIndex<WaveRecord>(STORE_WAVES, 'by_project', projectId);
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function listAllWaves(): Promise<WaveRecord[]> {
  const items = await idbGetAll<WaveRecord>(STORE_WAVES);
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getWave(waveId: string): Promise<WaveRecord | undefined> {
  return idbGet<WaveRecord>(STORE_WAVES, waveId);
}

export async function getWaveBySourceSessionId(
  sessionId: string
): Promise<WaveRecord | undefined> {
  const matches = await idbGetAllByIndex<WaveRecord>(STORE_WAVES, 'by_session', sessionId);
  return matches[0];
}

export async function getWaveByCampaignId(
  campaignId: string
): Promise<WaveRecord | undefined> {
  const matches = await idbGetAllByIndex<WaveRecord>(STORE_WAVES, 'by_campaign', campaignId);
  return matches[0];
}

export async function saveWave(wave: WaveRecord): Promise<void> {
  await idbPut(STORE_WAVES, wave);
  await recomputeProjectRollup(wave.projectId);
}

export async function listScriptUnitsByWave(waveId: string): Promise<ScriptUnitRecord[]> {
  const items = await idbGetAllByIndex<ScriptUnitRecord>(STORE_SCRIPT_UNITS, 'by_wave', waveId);
  return items.sort((a, b) => a.order - b.order);
}

export async function saveWaveScriptsPayload(record: WaveScriptPayloadRecord): Promise<void> {
  await idbPut(STORE_WAVE_PAYLOADS, record);
}

export async function loadWaveScriptsPayload(
  waveId: string
): Promise<WaveScriptPayloadRecord | undefined> {
  return idbGet<WaveScriptPayloadRecord>(STORE_WAVE_PAYLOADS, waveId);
}

export async function listAllWavePayloads(): Promise<WaveScriptPayloadRecord[]> {
  return idbGetAll<WaveScriptPayloadRecord>(STORE_WAVE_PAYLOADS);
}

export async function listProductMediaAssets(productId: string): Promise<ProductMediaAsset[]> {
  return idbGetAllByIndex<ProductMediaAsset>(STORE_PRODUCT_MEDIA, 'by_product', productId);
}

export async function saveProductMediaAssets(
  productId: string,
  assets: ProductMediaAsset[]
): Promise<void> {
  if (!assets.length) return;
  await idbPutMany(STORE_PRODUCT_MEDIA, assets);
  const product = await getProduct(productId);
  if (product) {
    const all = await listProductMediaAssets(productId);
    await saveProduct({ ...product, mediaCount: all.length, updatedAt: Date.now() });
  }
}

export async function reserveNextWaveNumber(productId: string): Promise<number> {
  const product = await getProduct(productId);
  const waves = await listWavesByProduct(productId);
  const maxExisting = waves.reduce((m, w) => Math.max(m, w.waveNumber || 0), 0);
  const next = Math.max(maxExisting + 1, product?.nextWaveNumber || 1);
  if (product) {
    await saveProduct({ ...product, nextWaveNumber: next + 1, updatedAt: Date.now() });
  }
  return next;
}

export async function recordAffiliateSessionAsWave(params: {
  session: HistorySession;
  projectId?: string | null;
  projectName?: string | null;
  productId?: string | null;
  waveId?: string | null;
  waveNumber?: number | null;
  campaignId?: string | null;
  voCachedScriptIds?: Set<string>;
  videoCountByOrder?: Map<number, { id: string; status: ScriptUnitRecord['videoStatus']; outputFilename?: string }>;
}): Promise<{ project: WorkspaceProject; product: WorkspaceProduct; wave: WaveRecord; scriptUnits: ScriptUnitRecord[] }> {
  const { session } = params;
  const now = Date.now();
  const project = await createOrGetProject({
    id: params.projectId || session.projectId || undefined,
    name: params.projectName || session.productName || 'Proyek Affiliate',
    mode: 'affiliate',
  });
  const product = await createOrUpdateHierarchyProduct({
    id: params.productId || undefined,
    projectId: project.id,
    projectName: project.name,
    name: session.productName || project.name,
    category: session.category || session.productBrief?.category || '',
    legacyProductId: session.productId || params.productId || undefined,
  });

  const existingWave =
    (params.waveId ? await getWave(params.waveId) : undefined) ||
    (session.waveId ? await getWave(session.waveId) : undefined) ||
    (await getWaveBySourceSessionId(session.id));

  const waveNumber =
    existingWave?.waveNumber ||
    params.waveNumber ||
    session.waveNumber ||
    (await reserveNextWaveNumber(product.id));
  const waveCode = formatWaveCode(waveNumber);
  const waveId = existingWave?.id || params.waveId || session.waveId || `wave_${session.id}`;

  const scripts = Array.isArray(session.scripts) ? session.scripts : [];
  const prevHistory = product.angleHistory || [];
  const newAngleEntries: AngleHistoryEntry[] = [];
  const scriptUnits: ScriptUnitRecord[] = [];
  let voReady = 0;
  let videoPlanned = 0;
  let videoRendered = 0;
  let videoFailed = 0;

  scripts.forEach((sc, idx) => {
    const order = idx + 1;
    const scriptCode = formatHierarchyScriptCode(order);
    const openingSource =
      sc.segments?.[0]?.spokenDialogue || sc.voiceoverOnly || sc.title || '';
    const hookOpeningLine = extractOpeningLine(openingSource);
    const angle = String(sc.angle || 'General').trim();
    const angleTag = deriveAngleTag(angle);
    const hasVo = Boolean(params.voCachedScriptIds?.has(sc.id));
    const matchedVid = params.videoCountByOrder?.get(order);
    if (hasVo || matchedVid) voReady++;
    if (matchedVid) {
      videoPlanned++;
      if (matchedVid.status === 'ready') videoRendered++;
      else if (matchedVid.status === 'failed') videoFailed++;
    }
    const similarityWarning = findClosestPreviousHookMatch(
      hookOpeningLine,
      prevHistory,
      waveId
    );
    scriptUnits.push({
      id: `${waveId}::${sc.id}`,
      projectId: project.id,
      productId: product.id,
      waveId,
      waveCode,
      order,
      scriptCode,
      title: String(sc.title || `Skrip #${order}`).trim(),
      angle,
      angleTag,
      ...(sc.hookType ? { hookType: sc.hookType } : {}),
      hookOpeningLine,
      contentHash: computeTextFingerprint(openingSource || sc.title || sc.id),
      voStatus: matchedVid ? 'synced' : hasVo ? 'cached' : 'missing',
      ...(matchedVid ? { videoId: matchedVid.id } : {}),
      videoStatus: matchedVid?.status || 'none',
      ...(matchedVid?.outputFilename ? { outputFilename: matchedVid.outputFilename } : {}),
      ...(similarityWarning ? { similarityWarning } : {}),
      updatedAt: now,
    });
    newAngleEntries.push({
      waveId,
      waveCode,
      scriptId: sc.id,
      scriptCode,
      angle,
      angleTag,
      ...(sc.hookType ? { hookType: sc.hookType } : {}),
      hookOpeningLine,
      titleSummary: String(sc.title || '').slice(0, 80),
      createdAt: session.timestamp || now,
    });
  });

  const parity = computeWaveParity({
    scripts: scripts.length,
    voReady,
    videoPlanned,
    videoRendered,
    videoFailed,
  });

  const wave: WaveRecord = {
    id: waveId,
    projectId: project.id,
    productId: product.id,
    waveNumber,
    waveCode,
    title: `${waveCode} · ${product.name}`,
    mode: 'affiliate',
    sourceSessionId: session.id,
    ...(params.campaignId || existingWave?.campaignId
      ? { campaignId: params.campaignId || existingWave?.campaignId }
      : {}),
    targetCount: scripts.length,
    durationSeconds: Number(session.durationSeconds || session.config?.durationSeconds || 30),
    selectedAngles: Array.isArray(session.config?.selectedAngles)
      ? session.config.selectedAngles
      : [],
    counts: {
      scripts: parity.scripts,
      voReady: parity.voReady,
      videoPlanned: parity.videoPlanned,
      videoRendered: parity.videoRendered,
      videoFailed: parity.videoFailed,
    },
    status: parity.status,
    createdAt: existingWave?.createdAt || session.timestamp || now,
    updatedAt: now,
  };

  await idbPut(STORE_WAVES, wave);
  await idbPutMany(STORE_SCRIPT_UNITS, scriptUnits);
  await saveWaveScriptsPayload({
    waveId,
    mode: 'affiliate',
    affiliateSession: {
      ...session,
      projectId: project.id,
      productId: product.legacyProductId || product.id,
      waveId,
      waveNumber,
      waveCode,
      updatedAt: now,
    },
    updatedAt: now,
  });

  // Update product angle history (bounded to last 120 entries for prompt & memory speed)
  const keptHistory = prevHistory.filter((e) => e.waveId !== waveId);
  const mergedHistory = [...keptHistory, ...newAngleEntries]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 120);
  const updatedProduct: WorkspaceProduct = {
    ...product,
    nextWaveNumber: Math.max(product.nextWaveNumber || 1, waveNumber + 1),
    angleHistory: mergedHistory,
    updatedAt: now,
  };
  await idbPut(STORE_PRODUCTS, updatedProduct);
  await recomputeProjectRollup(project.id);

  return { project, product: updatedProduct, wave, scriptUnits };
}

export async function recomputeProjectRollup(projectId: string): Promise<void> {
  const project = await getProject(projectId);
  if (!project) return;
  const [products, waves] = await Promise.all([
    listProductsByProject(projectId),
    listWavesByProject(projectId),
  ]);
  const updated: WorkspaceProject = {
    ...project,
    productCount: products.filter((p) => !p.archived).length,
    waveCount: waves.length,
    videoReadyCount: waves.reduce((sum, w) => sum + (w.counts?.videoRendered || 0), 0),
    updatedAt: Date.now(),
  };
  await idbPut(STORE_PROJECTS, updated);
}

export async function linkWaveToCampaign(
  waveId: string,
  campaignId: string,
  videoStats?: {
    voReady?: number;
    videoPlanned?: number;
    videoRendered?: number;
    videoFailed?: number;
    renderingCount?: number;
  }
): Promise<WaveRecord | null> {
  const wave = await getWave(waveId);
  if (!wave) return null;
  const nextCounts = {
    scripts: wave.counts.scripts,
    voReady: videoStats?.voReady ?? wave.counts.voReady,
    videoPlanned: videoStats?.videoPlanned ?? wave.counts.videoPlanned,
    videoRendered: videoStats?.videoRendered ?? wave.counts.videoRendered,
    videoFailed: videoStats?.videoFailed ?? wave.counts.videoFailed,
  };
  const parity = computeWaveParity({
    ...nextCounts,
    renderingCount: videoStats?.renderingCount,
  });
  const updated: WaveRecord = {
    ...wave,
    campaignId,
    counts: nextCounts,
    status: parity.status,
    updatedAt: Date.now(),
  };
  await saveWave(updated);
  return updated;
}

/**
 * Safely backs up legacy localStorage metadata once before migrating and runs the
 * pure idempotent migrator without deleting any legacy keys.
 */
export async function ensureLegacyBackupAndMigrate(input: {
  savedProducts: SavedProductProfile[];
  affiliateHistory: HistorySession[];
  creatorHistory: CreatorHistorySession[];
  clipcutProjects?: LegacyClipcutProjectInput[];
}): Promise<LegacyMigrationResult> {
  const alreadyMigrated = Boolean(await idbGet<boolean>(STORE_META, 'migration_v2_done'));

  if (!alreadyMigrated && typeof localStorage !== 'undefined') {
    try {
      if (!localStorage.getItem(LS_MIGRATION_BACKUP_KEY)) {
        const backupSummary = {
          backedUpAt: Date.now(),
          savedProductCount: input.savedProducts.length,
          affiliateSessionIds: input.affiliateHistory.map((h) => h.id),
          creatorSessionIds: input.creatorHistory.map((h) => h.id),
        };
        localStorage.setItem(LS_MIGRATION_BACKUP_KEY, JSON.stringify(backupSummary));
      }
    } catch {
      // Non-fatal backup write failure
    }
  }

  const existing = await loadHierarchySnapshot();
  const result = migrateLegacyDataToHierarchy({
    savedProducts: input.savedProducts as LegacyProductInput[],
    affiliateHistory: input.affiliateHistory as LegacyAffiliateSessionInput[],
    creatorHistory: input.creatorHistory as LegacyCreatorSessionInput[],
    clipcutProjects: input.clipcutProjects || [],
    existing,
  });

  await Promise.all([
    idbPutMany(STORE_PROJECTS, result.snapshot.projects),
    idbPutMany(STORE_PRODUCTS, result.snapshot.products),
    idbPutMany(STORE_WAVES, result.snapshot.waves),
    idbPutMany(STORE_SCRIPT_UNITS, result.snapshot.scriptUnits),
    idbPutMany(STORE_PRODUCT_MEDIA, result.snapshot.productMedia),
  ]);

  // Also persist full wave script payloads into IndexedDB so older waves survive localStorage's 30-item cap
  const payloadsToSave: WaveScriptPayloadRecord[] = [];
  for (const sess of input.affiliateHistory) {
    const wid = result.sessionToWaveId[`affiliate:${sess.id}`];
    if (wid) {
      payloadsToSave.push({
        waveId: wid,
        mode: 'affiliate',
        affiliateSession: sess,
        updatedAt: sess.updatedAt || sess.timestamp || Date.now(),
      });
    }
  }
  for (const sess of input.creatorHistory) {
    const wid = result.sessionToWaveId[`creator:${sess.id}`];
    if (wid) {
      payloadsToSave.push({
        waveId: wid,
        mode: 'creator',
        creatorSession: sess,
        updatedAt: sess.timestamp || Date.now(),
      });
    }
  }
  if (payloadsToSave.length > 0) {
    await idbPutMany(STORE_WAVE_PAYLOADS, payloadsToSave);
  }

  if (!alreadyMigrated) {
    await idbPut(STORE_META, true, 'migration_v2_done');
  }

  return result;
}
