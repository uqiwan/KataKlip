/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ProductBrief,
  SavedProductDefaultSettings,
  SavedProductPhoto,
  SavedProductProfile,
} from '../types';

const PRODUCT_LIBRARY_DB_NAME = 'kataklip_product_library_v1';
const PRODUCT_LIBRARY_DB_VERSION = 1;
const STORE_PRODUCTS = 'products';
const FALLBACK_LS_KEY = 'kataklip_product_library_fallback_v1';
const MAX_STORED_PHOTOS = 6;

export function createProductId(): string {
  return `prod_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeProductLookupKey(name?: string | null): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeSavedPhotos(photos: SavedProductPhoto[] | undefined): SavedProductPhoto[] {
  if (!Array.isArray(photos)) return [];
  const seen = new Set<string>();
  const out: SavedProductPhoto[] = [];
  for (const p of photos) {
    if (!p || !p.base64Data) continue;
    const sig = `${p.name}:${p.base64Data.slice(0, 64)}:${p.base64Data.length}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({
      id: p.id || `pimg_${Date.now().toString(36)}_${out.length}`,
      name: String(p.name || `foto_${out.length + 1}.webp`).slice(0, 128),
      mimeType: p.mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/webp',
      base64Data: p.base64Data,
      size: Number(p.size) || Math.ceil((p.base64Data.length * 3) / 4),
      width: Number(p.width) || 0,
      height: Number(p.height) || 0,
    });
    if (out.length >= MAX_STORED_PHOTOS) break;
  }
  return out;
}

function openProductLibraryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(PRODUCT_LIBRARY_DB_NAME, PRODUCT_LIBRARY_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
          db.createObjectStore(STORE_PRODUCTS, { keyPath: 'productId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function loadFallbackProducts(): SavedProductProfile[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(FALLBACK_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFallbackProducts(items: SavedProductProfile[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    // Try metadata-only fallback without photos if localStorage quota is tight
    try {
      const slim = items.slice(0, 30).map((item) => ({
        ...item,
        photos: item.photos.slice(0, 1),
      }));
      localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(slim));
    } catch {
      // ignore
    }
  }
}

export async function listSavedProducts(): Promise<SavedProductProfile[]> {
  const db = await openProductLibraryDb();
  if (!db) {
    return loadFallbackProducts().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PRODUCTS, 'readonly');
      const store = tx.objectStore(STORE_PRODUCTS);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as SavedProductProfile[]) : [];
        rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        db.close();
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve(loadFallbackProducts().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
      };
    } catch {
      db.close();
      resolve(loadFallbackProducts().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
    }
  });
}

export async function getSavedProduct(productId: string): Promise<SavedProductProfile | null> {
  if (!productId) return null;
  const all = await listSavedProducts();
  return all.find((p) => p.productId === productId) || null;
}

export async function upsertSavedProduct(input: {
  productId?: string | null;
  projectId?: string | null;
  productTag?: string;
  nextWaveNumber?: number;
  name: string;
  category?: string;
  productBrief: ProductBrief;
  sourceUrl?: string;
  photos?: SavedProductPhoto[];
  defaultSettings?: SavedProductDefaultSettings;
}): Promise<SavedProductProfile> {
  const cleanName = String(input.name || input.productBrief?.name || '').trim() || 'Produk Tanpa Nama';
  const cleanCategory = String(input.category || input.productBrief?.category || 'Umum').trim() || 'Umum';
  const normKey = normalizeProductLookupKey(cleanName);
  const all = await listSavedProducts();

  const existing =
    (input.productId ? all.find((p) => p.productId === input.productId) : undefined) ||
    (normKey ? all.find((p) => normalizeProductLookupKey(p.name) === normKey) : undefined);

  const now = Date.now();
  const nextPhotos =
    input.photos && input.photos.length > 0
      ? sanitizeSavedPhotos(input.photos)
      : sanitizeSavedPhotos(existing?.photos);

  const resolvedProjectId = input.projectId ?? existing?.projectId;
  const resolvedProductTag = input.productTag ?? existing?.productTag;
  const resolvedNextWaveNumber = input.nextWaveNumber ?? existing?.nextWaveNumber;

  const record: SavedProductProfile = {
    productId: existing?.productId || input.productId || createProductId(),
    ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
    ...(resolvedProductTag ? { productTag: resolvedProductTag } : {}),
    ...(typeof resolvedNextWaveNumber === 'number' && resolvedNextWaveNumber > 0
      ? { nextWaveNumber: resolvedNextWaveNumber }
      : {}),
    name: cleanName,
    category: cleanCategory,
    productBrief: {
      ...input.productBrief,
      name: cleanName,
      category: cleanCategory,
    },
    ...(input.sourceUrl || existing?.sourceUrl
      ? { sourceUrl: (input.sourceUrl ?? existing?.sourceUrl ?? '').trim() || undefined }
      : {}),
    photos: nextPhotos,
    defaultSettings: {
      ...(existing?.defaultSettings || {}),
      ...(input.defaultSettings || {}),
    },
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  const db = await openProductLibraryDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
        tx.objectStore(STORE_PRODUCTS).put(record);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  } else {
    const merged = [record, ...all.filter((p) => p.productId !== record.productId)];
    saveFallbackProducts(merged);
  }

  return record;
}

export async function deleteSavedProduct(productId: string): Promise<void> {
  if (!productId) return;
  const db = await openProductLibraryDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
        tx.objectStore(STORE_PRODUCTS).delete(productId);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  } else {
    const remaining = loadFallbackProducts().filter((p) => p.productId !== productId);
    saveFallbackProducts(remaining);
  }
}

export async function clearAllSavedProducts(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(FALLBACK_LS_KEY);
    }
  } catch {
    // ignore
  }
  const db = await openProductLibraryDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
      tx.objectStore(STORE_PRODUCTS).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function mergeProductLibraries(
  localProducts: SavedProductProfile[],
  cloudProducts: SavedProductProfile[]
): SavedProductProfile[] {
  const byId = new Map<string, SavedProductProfile>();
  for (const item of [...localProducts, ...cloudProducts]) {
    if (!item?.productId) continue;
    const prev = byId.get(item.productId);
    if (!prev) {
      byId.set(item.productId, item);
      continue;
    }
    const newer = (item.updatedAt || 0) >= (prev.updatedAt || 0) ? item : prev;
    const older = newer === item ? prev : item;
    byId.set(item.productId, {
      ...newer,
      photos: newer.photos?.length ? newer.photos : older.photos || [],
    });
  }
  return Array.from(byId.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
