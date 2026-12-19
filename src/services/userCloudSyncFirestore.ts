/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { HistorySession, SavedProductProfile } from '../types';
import type { PersonalVoiceProfile, VoiceOverSettings } from '../types/voiceOver';
import { sanitizeFirestoreDocId } from '../utils/focusFlowHelpers';
import { normalizeVoiceOverSettings } from '../utils/voiceOverStorage';

const WORKSPACE_SETTINGS_DOC_ID = 'workspace';
const MAX_CLOUD_HISTORY_SESSIONS = 25;
const MAX_CLOUD_PRODUCTS = 60;
const MAX_CLOUD_PRODUCT_BYTES = 750_000;
const SUPER_ADMIN_EMAIL = 'multigunafurniture@gmail.com';

export interface CloudWorkspaceSettings {
  apiKey?: string;
  preferredModel?: string;
  voiceOverSettings?: VoiceOverSettings;
  profiles?: PersonalVoiceProfile[];
  updatedAt?: string;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function isVerifiedCurrentUser(uid: string): boolean {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) return false;
  if (user.email && user.emailVerified) return true;
  if (user.phoneNumber) return true;
  return user.providerData?.some((p) => p.providerId === 'phone') ?? false;
}

/**
 * Checks Firestore license/admin entitlement before touching `/users/{uid}/settings`
 * or `/users/{uid}/history`, preventing spurious PERMISSION_DENIED errors for
 * accounts still awaiting license activation (they seamlessly keep localStorage).
 */
export async function canUserCloudSync(uid: string): Promise<boolean> {
  if (!uid || !isVerifiedCurrentUser(uid)) return false;

  const email = (auth.currentUser?.email || '').trim().toLowerCase();
  if (email === SUPER_ADMIN_EMAIL) return true;

  try {
    const adminSnap = await getDoc(doc(db, 'admins', uid));
    if (adminSnap.exists()) return true;
  } catch {
    // Ignore and continue checking license doc
  }

  try {
    const licSnap = await getDoc(doc(db, 'licenses', uid));
    if (!licSnap.exists()) return false;
    const lic = licSnap.data() as {
      status?: string;
      plan?: string;
      expiresAt?: number | null;
    };
    if (lic.status !== 'Active') return false;
    if (lic.plan === 'lifetime' || lic.expiresAt == null) return true;
    return Number(lic.expiresAt) > Date.now();
  } catch {
    return false;
  }
}

export async function loadUserWorkspaceSettingsFromCloud(
  uid: string
): Promise<CloudWorkspaceSettings | null> {
  if (!uid) return null;
  const path = `users/${uid}/settings/${WORKSPACE_SETTINGS_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', WORKSPACE_SETTINGS_DOC_ID));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      apiKey?: string;
      settings?: {
        preferredModel?: string;
        voiceOverSettings?: VoiceOverSettings;
      };
      profiles?: PersonalVoiceProfile[];
      updatedAt?: string;
    };
    return {
      ...(typeof data.apiKey === 'string' ? { apiKey: data.apiKey } : {}),
      ...(data.settings?.preferredModel
        ? { preferredModel: String(data.settings.preferredModel) }
        : {}),
      ...(data.settings?.voiceOverSettings
        ? { voiceOverSettings: normalizeVoiceOverSettings(data.settings.voiceOverSettings) }
        : {}),
      ...(Array.isArray(data.profiles) ? { profiles: data.profiles.slice(0, 10) } : {}),
      ...(typeof data.updatedAt === 'string' ? { updatedAt: data.updatedAt } : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserWorkspaceSettingsToCloud(
  uid: string,
  payload: CloudWorkspaceSettings
): Promise<void> {
  if (!uid) return;
  const path = `users/${uid}/settings/${WORKSPACE_SETTINGS_DOC_ID}`;
  const docPayload = stripUndefinedDeep({
    userId: sanitizeFirestoreDocId(uid, 'usr'),
    ...(typeof payload.apiKey === 'string' ? { apiKey: payload.apiKey.slice(0, 512) } : {}),
    settings: {
      ...(payload.preferredModel ? { preferredModel: String(payload.preferredModel).slice(0, 128) } : {}),
      ...(payload.voiceOverSettings ? { voiceOverSettings: payload.voiceOverSettings } : {}),
    },
    ...(Array.isArray(payload.profiles) ? { profiles: payload.profiles.slice(0, 10) } : {}),
    updatedAt: new Date().toISOString().slice(0, 64),
  });

  try {
    await setDoc(doc(db, 'users', uid, 'settings', WORKSPACE_SETTINGS_DOC_ID), docPayload, {
      merge: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserHistoryFromCloud(uid: string): Promise<HistorySession[]> {
  if (!uid) return [];
  const path = `users/${uid}/history`;
  try {
    const q = query(
      collection(db, 'users', uid, 'history'),
      orderBy('timestamp', 'desc'),
      limit(MAX_CLOUD_HISTORY_SESSIONS)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        ...(typeof data.productId === 'string' && data.productId.trim()
          ? { productId: String(data.productId).trim() }
          : {}),
        timestamp: Number(data.timestamp) || Date.now(),
        productName: String(data.productName || 'Produk Tanpa Nama'),
        category: String(data.category || ''),
        scriptCount: Number(data.scriptCount) || 0,
        durationSeconds: Number(data.durationSeconds) || 30,
        productBrief: (data.productBrief || {}) as HistorySession['productBrief'],
        config: (data.config || {}) as HistorySession['config'],
        scripts: Array.isArray(data.scripts) ? (data.scripts as HistorySession['scripts']) : [],
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUserHistorySessionToCloud(
  uid: string,
  session: HistorySession
): Promise<void> {
  if (!uid || !session?.id || session.id === 'sample-session-1') return;
  const cleanUid = sanitizeFirestoreDocId(uid, 'usr');
  const cleanSessionId = sanitizeFirestoreDocId(session.id, 'sess');
  const path = `users/${uid}/history/${cleanSessionId}`;

  const cleanProductId =
    typeof session.productId === 'string' && session.productId.trim()
      ? sanitizeFirestoreDocId(session.productId, 'prod')
      : undefined;

  const docPayload = stripUndefinedDeep({
    id: cleanSessionId,
    userId: cleanUid,
    ...(cleanProductId ? { productId: cleanProductId } : {}),
    timestamp: Number(session.timestamp) || Date.now(),
    productName: String(session.productName || 'Produk Tanpa Nama').slice(0, 256),
    category: String(session.category || '').slice(0, 128),
    scriptCount: Number(session.scriptCount) || (session.scripts?.length ?? 0),
    durationSeconds: Number(session.durationSeconds) || 30,
    config: session.config || {},
    productBrief: session.productBrief || {},
    scripts: Array.isArray(session.scripts) ? session.scripts.slice(0, 35) : [],
    updatedAt: new Date().toISOString().slice(0, 64),
  });

  try {
    await setDoc(doc(db, 'users', uid, 'history', cleanSessionId), docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserHistorySessionFromCloud(
  uid: string,
  sessionId: string
): Promise<void> {
  if (!uid || !sessionId || sessionId === 'sample-session-1') return;
  const cleanSessionId = sanitizeFirestoreDocId(sessionId, 'sess');
  const path = `users/${uid}/history/${cleanSessionId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'history', cleanSessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteUserHistorySessionsFromCloud(
  uid: string,
  sessionIds: string[]
): Promise<void> {
  if (!uid || !sessionIds.length) return;
  const filtered = sessionIds
    .filter((id) => id && id !== 'sample-session-1')
    .map((id) => sanitizeFirestoreDocId(id, 'sess'));
  if (!filtered.length) return;

  const path = `users/${uid}/history`;
  try {
    const batch = writeBatch(db);
    for (const cleanId of filtered.slice(0, 50)) {
      batch.delete(doc(db, 'users', uid, 'history', cleanId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearUserHistoryFromCloud(uid: string): Promise<void> {
  if (!uid) return;
  const path = `users/${uid}/history`;
  try {
    const q = query(collection(db, 'users', uid, 'history'), limit(50));
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadUserProductsFromCloud(uid: string): Promise<SavedProductProfile[]> {
  if (!uid) return [];
  const path = `users/${uid}/products`;
  try {
    const q = query(
      collection(db, 'users', uid, 'products'),
      orderBy('updatedAt', 'desc'),
      limit(MAX_CLOUD_PRODUCTS)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        productId: String(data.productId || d.id),
        name: String(data.name || 'Produk Tanpa Nama'),
        category: String(data.category || ''),
        ...(typeof data.sourceUrl === 'string' && data.sourceUrl.trim()
          ? { sourceUrl: String(data.sourceUrl) }
          : {}),
        productBrief: (data.productBrief || {}) as SavedProductProfile['productBrief'],
        ...(data.defaultSettings && typeof data.defaultSettings === 'object'
          ? { defaultSettings: data.defaultSettings as SavedProductProfile['defaultSettings'] }
          : {}),
        photos: Array.isArray(data.photos) ? (data.photos as SavedProductProfile['photos']) : [],
        createdAt: Number(data.createdAt) || Number(data.updatedAt) || Date.now(),
        updatedAt: Number(data.updatedAt) || Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUserProductToCloud(
  uid: string,
  product: SavedProductProfile
): Promise<void> {
  if (!uid || !product?.productId) return;
  const cleanUid = sanitizeFirestoreDocId(uid, 'usr');
  const cleanProductId = sanitizeFirestoreDocId(product.productId, 'prod');
  const path = `users/${uid}/products/${cleanProductId}`;

  // Cap cloud photo sync to <= 4 photos and keep total document size comfortably below Firestore's 1MB limit
  let photosForCloud = (Array.isArray(product.photos) ? product.photos : [])
    .filter((p) => p && typeof p.base64Data === 'string' && p.base64Data.length > 0)
    .slice(0, 4);

  const buildPayload = (photos: SavedProductProfile['photos']) =>
    stripUndefinedDeep({
      productId: cleanProductId,
      userId: cleanUid,
      name: String(product.name || 'Produk Tanpa Nama').slice(0, 256),
      category: String(product.category || '').slice(0, 128),
      ...(product.sourceUrl ? { sourceUrl: String(product.sourceUrl).slice(0, 1024) } : {}),
      productBrief: product.productBrief || {},
      ...(product.defaultSettings ? { defaultSettings: product.defaultSettings } : {}),
      photos,
      createdAt: Number(product.createdAt) || Date.now(),
      updatedAt: Number(product.updatedAt) || Date.now(),
    });

  let docPayload = buildPayload(photosForCloud);
  while (photosForCloud.length > 1 && JSON.stringify(docPayload).length > MAX_CLOUD_PRODUCT_BYTES) {
    photosForCloud = photosForCloud.slice(0, photosForCloud.length - 1);
    docPayload = buildPayload(photosForCloud);
  }
  if (JSON.stringify(docPayload).length > MAX_CLOUD_PRODUCT_BYTES) {
    docPayload = buildPayload([]);
  }

  try {
    await setDoc(doc(db, 'users', uid, 'products', cleanProductId), docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserProductFromCloud(
  uid: string,
  productId: string
): Promise<void> {
  if (!uid || !productId) return;
  const cleanProductId = sanitizeFirestoreDocId(productId, 'prod');
  const path = `users/${uid}/products/${cleanProductId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'products', cleanProductId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
