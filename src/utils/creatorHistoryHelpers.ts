/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CreatorHistorySession, CreatorProject } from '../types/creator.ts';
import {
  persistJsonWithQuotaPruning,
  type HistorySortOption,
} from './historyHelpers.ts';
import {
  buildCleanCreatorNarration,
  createCreatorId,
  sanitizeProjectForStorage,
} from './creatorHelpers.ts';

export const CREATOR_HISTORY_STORAGE_KEY = 'gagaswara_creator_history';
export const CREATOR_PINNED_STORAGE_KEY = 'gagaswara_pinned_creator_history';
export const MAX_CREATOR_HISTORY_SESSIONS = 30;

export function resolveCreatorHistoryTitle(project: CreatorProject): string {
  const workingTitle = project.brief?.topicAndCore?.workingTitle?.trim();
  const mainTopic = project.brief?.topicAndCore?.mainTopic?.trim();
  const latestScriptTitle =
    project.scriptVersions?.[project.scriptVersions.length - 1]?.title?.trim();
  const projectName =
    project.projectName && !project.projectName.startsWith('Proyek Konten')
      ? project.projectName.trim()
      : '';

  return (
    workingTitle ||
    latestScriptTitle ||
    mainTopic ||
    projectName ||
    project.projectName?.trim() ||
    'Skrip Konten Kreator'
  );
}

/**
 * Creates a CreatorHistorySession snapshot from a CreatorProject.
 * Only projects with at least 1 generated script version are recorded in script history.
 */
export function createCreatorHistorySessionFromProject(
  project: CreatorProject,
  timestamp = Date.now()
): CreatorHistorySession | null {
  if (!project || project.mode !== 'creator') return null;
  const versions = Array.isArray(project.scriptVersions) ? project.scriptVersions : [];
  if (versions.length === 0) return null;

  const cleanProject = sanitizeProjectForStorage({
    ...project,
    mode: 'creator',
  });

  return {
    id: cleanProject.projectId,
    timestamp,
    title: resolveCreatorHistoryTitle(cleanProject),
    category: cleanProject.brief?.categoryAndNiche?.category?.trim() || 'Konten Kreator',
    scriptCount: versions.length,
    project: cleanProject,
  };
}

export function upsertCreatorHistorySession(
  history: CreatorHistorySession[],
  incoming: CreatorHistorySession,
  maxSessions = MAX_CREATOR_HISTORY_SESSIONS,
  pinnedIds?: Iterable<string>
): CreatorHistorySession[] {
  if (!incoming || !incoming.id || !incoming.project) return history;
  const normalized: CreatorHistorySession = {
    ...incoming,
    scriptCount: incoming.project.scriptVersions?.length ?? incoming.scriptCount ?? 0,
  };
  const rest = history.filter((item) => item.id !== normalized.id);
  const updated = [normalized, ...rest];
  updated.sort((a, b) => b.timestamp - a.timestamp);
  if (updated.length <= maxSessions) {
    return updated;
  }

  const pinnedSet = new Set(pinnedIds || []);
  if (pinnedSet.size === 0) {
    return updated.slice(0, maxSessions);
  }

  const pinnedItems = updated.filter((item) => pinnedSet.has(item.id));
  const unpinnedItems = updated.filter((item) => !pinnedSet.has(item.id));
  const remainingSlots = Math.max(0, maxSessions - pinnedItems.length);
  return [...pinnedItems, ...unpinnedItems.slice(0, remainingSlots)].sort(
    (a, b) => b.timestamp - a.timestamp
  );
}

export function removeCreatorHistorySession(
  history: CreatorHistorySession[],
  sessionId: string
): CreatorHistorySession[] {
  return history.filter((item) => item.id !== sessionId);
}

export function removeCreatorHistorySessions(
  history: CreatorHistorySession[],
  sessionIds: string[]
): CreatorHistorySession[] {
  if (sessionIds.length === 0) return history;
  const toDelete = new Set(sessionIds);
  return history.filter((item) => !toDelete.has(item.id));
}

export function renameCreatorHistorySession(
  history: CreatorHistorySession[],
  sessionId: string,
  newTitle: string
): CreatorHistorySession[] {
  const trimmed = newTitle.trim();
  if (!trimmed) return history;
  return history.map((item) => {
    if (item.id !== sessionId) return item;
    return {
      ...item,
      title: trimmed,
      project: {
        ...item.project,
        projectName: trimmed,
        brief: {
          ...item.project.brief,
          topicAndCore: {
            ...item.project.brief.topicAndCore,
            workingTitle: trimmed,
          },
        },
      },
    };
  });
}

export function filterAndSortCreatorHistory(
  history: CreatorHistorySession[],
  query: string,
  sortBy: HistorySortOption = 'newest'
): CreatorHistorySession[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? history.filter((item) => {
        if (item.title.toLowerCase().includes(q)) return true;
        if (item.category.toLowerCase().includes(q)) return true;
        if (item.project?.scriptSettings?.foundation?.platform?.toLowerCase().includes(q)) return true;
        if (item.project?.brief?.topicAndCore?.mainTopic?.toLowerCase().includes(q)) return true;
        return (item.project?.scriptVersions || []).some(
          (v) =>
            v.title.toLowerCase().includes(q) ||
            v.narration.toLowerCase().includes(q)
        );
      })
    : [...history];

  filtered.sort((a, b) => {
    switch (sortBy) {
      case 'oldest':
        return a.timestamp - b.timestamp;
      case 'name_asc':
        return a.title.localeCompare(b.title, 'id-ID', { sensitivity: 'base' });
      case 'scripts_desc': {
        const diff =
          (b.project?.scriptVersions?.length ?? b.scriptCount ?? 0) -
          (a.project?.scriptVersions?.length ?? a.scriptCount ?? 0);
        return diff !== 0 ? diff : b.timestamp - a.timestamp;
      }
      case 'newest':
      default:
        return b.timestamp - a.timestamp;
    }
  });

  return filtered;
}

/**
 * Prepares a stored CreatorHistorySession to open directly on Step 4 (Prompter / hasil skrip page).
 */
export function prepareCreatorProjectForPrompter(
  session: CreatorHistorySession
): CreatorProject {
  const cloned: CreatorProject = JSON.parse(
    JSON.stringify(sanitizeProjectForStorage(session.project))
  );
  const versions = Array.isArray(cloned.scriptVersions) ? cloned.scriptVersions : [];
  const selectedVersion =
    versions.find((v) => v.id === cloned.selectedScriptVersionId) ||
    versions[versions.length - 1] ||
    null;

  return {
    ...cloned,
    mode: 'creator',
    isBriefApproved: true,
    currentStep: versions.length > 0 ? 4 : cloned.analysisResult ? 3 : 1,
    selectedScriptVersionId: selectedVersion ? selectedVersion.id : null,
    finalNarration:
      cloned.finalNarration?.trim() ||
      (selectedVersion ? buildCleanCreatorNarration(selectedVersion) : ''),
  };
}

/**
 * Clones a stored CreatorHistorySession into a fresh Step-2 draft so the user
 * can edit the brief & generate new versions without overwriting the archived session.
 */
export function prepareCreatorProjectAsNewDraft(
  session: CreatorHistorySession
): CreatorProject {
  const cloned: CreatorProject = JSON.parse(
    JSON.stringify(sanitizeProjectForStorage(session.project))
  );
  const now = Date.now();
  const baseTitle = session.title || cloned.projectName || 'Proyek Konten';

  return {
    ...cloned,
    projectId: createCreatorId('proj'),
    projectName: `${baseTitle} (Salinan)`,
    mode: 'creator',
    createdAt: now,
    updatedAt: now,
    currentStep: 2,
    isBriefApproved: false,
    scriptVersions: [],
    selectedScriptVersionId: null,
    finalNarration: '',
  };
}

export function formatCreatorHistoryAsText(session: CreatorHistorySession): string {
  const versions = session.project?.scriptVersions || [];
  if (versions.length === 0) {
    return `${session.title}\n\n${session.project?.finalNarration || ''}`.trim();
  }
  const blocks = versions.map((v, idx) => {
    const clean = buildCleanCreatorNarration(v) || v.narration || '';
    return `[Versi ${idx + 1}] ${v.title}\n${clean}`.trim();
  });
  return `${session.title}\n${'='.repeat(40)}\n\n${blocks.join('\n\n---\n\n')}`.trim();
}

export function loadCreatorHistory(): CreatorHistorySession[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CREATOR_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is CreatorHistorySession =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          item.project?.mode === 'creator' &&
          Array.isArray(item.project.scriptVersions) &&
          item.project.scriptVersions.length > 0
      )
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
      .slice(0, MAX_CREATOR_HISTORY_SESSIONS);
  } catch {
    return [];
  }
}

export function saveCreatorHistory(history: CreatorHistorySession[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    persistJsonWithQuotaPruning(
      localStorage,
      CREATOR_HISTORY_STORAGE_KEY,
      history.slice(0, MAX_CREATOR_HISTORY_SESSIONS),
      (item) => ({
        ...item,
        project: sanitizeProjectForStorage(item.project),
      })
    );
  } catch {
    // ignore storage errors
  }
}
