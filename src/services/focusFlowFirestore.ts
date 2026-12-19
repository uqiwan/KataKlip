/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  FocusConnectorId,
  FocusHabitSummary,
  FocusPlatformConnector,
  FocusScheduleTask,
} from '../types/focusFlow';
import {
  createDefaultConnectors,
  sanitizeFirestoreDocId,
} from '../utils/focusFlowHelpers';

function sanitizeTaskPayload(
  task: FocusScheduleTask,
  userId: string
): FocusScheduleTask & { userId: string } {
  const scheduleId = sanitizeFirestoreDocId(task.schedule_id, 'sched');
  const contentId = sanitizeFirestoreDocId(task.content_id, 'content');
  return {
    schedule_id: scheduleId,
    userId,
    content_id: contentId,
    content_mode: task.content_mode === 'creator' ? 'creator' : 'affiliate',
    product_title: (task.product_title || 'Produksi Konten').slice(0, 256),
    task_category: task.task_category || 'produksi_batch',
    scheduled_date: task.scheduled_date,
    time_block: task.time_block,
    kanban_status: task.kanban_status,
    focus_session_status: task.focus_session_status,
    habit_streak_count: Math.max(0, Math.floor(Number(task.habit_streak_count) || 0)),
    focus_duration_minutes: Math.max(
      1,
      Math.min(240, Math.round(Number(task.focus_duration_minutes) || 25))
    ),
    analytics_integration: task.analytics_integration
      ? {
          platform: task.analytics_integration.platform,
          last_synced: String(task.analytics_integration.last_synced || new Date().toISOString()).slice(0, 64),
          ...(task.analytics_integration.external_id
            ? { external_id: String(task.analytics_integration.external_id).slice(0, 256) }
            : {}),
          ...(task.analytics_integration.post_url
            ? { post_url: String(task.analytics_integration.post_url).slice(0, 512) }
            : {}),
          metrics: {
            views: Math.max(0, Math.round(Number(task.analytics_integration.metrics?.views) || 0)),
            engagement_rate: Math.max(
              0,
              Math.min(100, Number(task.analytics_integration.metrics?.engagement_rate) || 0)
            ),
            conversion_clicks: Math.max(
              0,
              Math.round(Number(task.analytics_integration.metrics?.conversion_clicks) || 0)
            ),
          },
        }
      : null,
    createdAt: String(task.createdAt || new Date().toISOString()).slice(0, 64),
    updatedAt: String(task.updatedAt || new Date().toISOString()).slice(0, 64),
  };
}

export async function ensureCloudUserProfile(userId: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== userId) return;
  const path = `users/${userId}`;
  try {
    await setDoc(
      doc(db, 'users', userId),
      {
        userId,
        email: (currentUser.email || '').slice(0, 256),
        displayName: (currentUser.displayName || 'Pengguna KataKlip').slice(0, 128),
        photoURL: (currentUser.photoURL || '').slice(0, 512),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchFocusTasksFromCloud(userId: string): Promise<FocusScheduleTask[]> {
  const path = `users/${userId}/focus_tasks`;
  try {
    const q = query(
      collection(db, 'users', userId, 'focus_tasks'),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FocusScheduleTask);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFocusTaskToCloud(
  userId: string,
  task: FocusScheduleTask
): Promise<void> {
  const payload = sanitizeTaskPayload(task, userId);
  const path = `users/${userId}/focus_tasks/${payload.schedule_id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'focus_tasks', payload.schedule_id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFocusTaskFromCloud(
  userId: string,
  scheduleId: string
): Promise<void> {
  const cleanId = sanitizeFirestoreDocId(scheduleId, 'sched');
  const path = `users/${userId}/focus_tasks/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'focus_tasks', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchFocusHabitsFromCloud(userId: string): Promise<FocusHabitSummary[]> {
  const path = `users/${userId}/focus_habits`;
  try {
    const q = query(
      collection(db, 'users', userId, 'focus_habits'),
      orderBy('dateKey', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FocusHabitSummary);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFocusHabitToCloud(
  userId: string,
  habit: FocusHabitSummary
): Promise<void> {
  const path = `users/${userId}/focus_habits/${habit.dateKey}`;
  try {
    await setDoc(doc(db, 'users', userId, 'focus_habits', habit.dateKey), {
      dateKey: habit.dateKey,
      userId,
      completed_blocks: Math.max(0, Math.min(48, Math.round(habit.completed_blocks))),
      completed_focus_minutes: Math.max(
        0,
        Math.min(1440, Math.round(habit.completed_focus_minutes))
      ),
      habit_streak_count: Math.max(0, Math.round(habit.habit_streak_count)),
      updatedAt: String(habit.updatedAt || new Date().toISOString()).slice(0, 64),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchFocusConnectorsFromCloud(
  userId: string
): Promise<FocusPlatformConnector[]> {
  const path = `users/${userId}/focus_connectors`;
  try {
    const q = query(collection(db, 'users', userId, 'focus_connectors'), limit(10));
    const snap = await getDocs(q);
    const remote = snap.docs.map((d) => d.data() as FocusPlatformConnector);
    const defaults = createDefaultConnectors();
    return defaults.map((def) => remote.find((r) => r.platform === def.platform) || def);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFocusConnectorToCloud(
  userId: string,
  connector: FocusPlatformConnector
): Promise<void> {
  const platformId: FocusConnectorId = connector.platform;
  const path = `users/${userId}/focus_connectors/${platformId}`;
  try {
    await setDoc(doc(db, 'users', userId, 'focus_connectors', platformId), {
      platform: platformId,
      userId,
      enabled: Boolean(connector.enabled),
      accountHandle: (connector.accountHandle || '').slice(0, 128),
      targetId: (connector.targetId || '').slice(0, 256),
      webhookUrl: (connector.webhookUrl || '').slice(0, 512),
      hasToken: Boolean(connector.hasToken),
      tokenHint: (connector.tokenHint || '').slice(0, 32),
      autoSyncEnabled: Boolean(connector.autoSyncEnabled),
      syncIntervalMinutes: Math.max(
        5,
        Math.min(1440, Math.round(Number(connector.syncIntervalMinutes) || 60))
      ),
      lastSynced: (connector.lastSynced || '').slice(0, 64),
      lastStatus: (connector.lastStatus || '').slice(0, 128),
      updatedAt: String(connector.updatedAt || new Date().toISOString()).slice(0, 64),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
