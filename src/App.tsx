/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Header } from './components/Header';
import { ModeSelector } from './components/ModeSelector';
import { InputPanel, InputMode } from './components/InputPanel';
import {
  formatPlatformLabel,
  PageOneActiveProjectBar,
  PageOneProjectGateCard,
} from './components/PageOneProjectGate';
import { toPureIndonesianTitle } from './utils/affiliateResultHelpers';
import { cleanConceptTitle } from '../shared/scriptNaming';
import { useRegisterProcessOverlay } from './contexts/ProcessOverlayContext';
import { ScriptSkeletonPreview } from './components/StudioSkeletons';
import {
  parseApiKeys,
  cleanSingleKey,
  SUPPORTED_GOOGLE_MODELS,
  GEMINI_MODEL,
  normalizePreferredModel,
} from './utils/apiKeys';
import { GlobalBackground } from './components/GlobalBackground';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlobalWorkflowNav, type GlobalWorkflowNavProps } from './components/GlobalWorkflowNav';
import { GLOBAL_THEME_SURFACES } from './utils/globalDesignTokens';
import {
  isWorkflowStepUnlocked,
  resolveWorkflowStepClick,
  type StepNavNumber,
} from './utils/stepNavState';
import { classifyAiActionError, fetchApiWithFallback, formatAppError, isMobileApp } from './utils/api';
import {
  applyStartupFreshResetIfNeeded,
  BUILD_RELOAD_GUARD_KEY,
  OPEN_FRESH_RESET_MODAL_EVENT,
  purgeBrowserCachesAndServiceWorkers,
} from './utils/workspaceReset';
import { WorkspaceFreshResetModal } from './components/WorkspaceFreshResetModal';
import { lazyWithRetry } from './utils/lazyWithRetry';

const STARTUP_FRESH_RESET_INFO = applyStartupFreshResetIfNeeded();

const ScriptCard = lazyWithRetry(() =>
  import('./components/ScriptCard').then((m) => ({ default: m.ScriptCard }))
);
const CreatorFlow = lazyWithRetry(() =>
  import('./components/creator/CreatorFlow').then((m) => ({ default: m.CreatorFlow }))
);
const FocusFlowSuite = lazyWithRetry(() =>
  import('./components/focusflow/FocusFlowSuite').then((m) => ({ default: m.FocusFlowSuite }))
);
const ClipCutSuite = lazyWithRetry(() =>
  import('./components/clipcut/ClipCutSuite').then((m) => ({ default: m.ClipCutSuite }))
);
const ClipCutDirectEditorPortal = lazyWithRetry(() =>
  import('./components/clipcut/ClipCutDirectManualEditor').then((m) => ({
    default: m.ClipCutDirectEditorPortal,
  }))
);
const VoiceOverModal = lazyWithRetry(() =>
  import('./components/VoiceOverModal').then((m) => ({ default: m.VoiceOverModal }))
);
const TeleprompterModal = lazyWithRetry(() =>
  import('./components/TeleprompterModal').then((m) => ({ default: m.TeleprompterModal }))
);
const FloatingTeleprompter = lazyWithRetry(() =>
  import('./components/FloatingTeleprompter').then((m) => ({ default: m.FloatingTeleprompter }))
);
const AndroidOverlayModal = lazyWithRetry(() =>
  import('./components/AndroidOverlayModal').then((m) => ({ default: m.AndroidOverlayModal }))
);
const OverlayPermissionModal = lazyWithRetry(() =>
  import('./components/OverlayPermissionModal').then((m) => ({ default: m.OverlayPermissionModal }))
);
const QuotaExhaustedModal = lazyWithRetry(() =>
  import('./components/QuotaExhaustedModal').then((m) => ({ default: m.QuotaExhaustedModal }))
);
const ApiKeyModal = lazyWithRetry(() =>
  import('./components/ApiKeyModal').then((m) => ({ default: m.ApiKeyModal }))
);
const ManualCopyModal = lazyWithRetry(() =>
  import('./components/ManualCopyModal').then((m) => ({ default: m.ManualCopyModal }))
);
const ProductBriefEditor = lazyWithRetry(() =>
  import('./components/ProductBriefEditor').then((m) => ({ default: m.ProductBriefEditor }))
);
const GeneratorConfigPanel = lazyWithRetry(() =>
  import('./components/GeneratorConfigPanel').then((m) => ({ default: m.GeneratorConfigPanel }))
);
const GlobalHistoryDrawer = lazyWithRetry(() =>
  import('./components/GlobalHistoryDrawer').then((m) => ({ default: m.GlobalHistoryDrawer }))
);
const ResetConfirmModal = lazyWithRetry(() =>
  import('./components/ResetConfirmModal').then((m) => ({ default: m.ResetConfirmModal }))
);
import {
  loadLocalVoiceProfiles,
  loadLocalVoiceSettings,
  saveLocalVoiceProfiles,
  saveLocalVoiceSettings,
} from './utils/voiceOverStorage';
import type { PersonalVoiceProfile, VoiceOverSettings } from './types/voiceOver';
import {
  executeExtractProduct,
  executeGenerateScriptsStream,
  executeGenerateScriptExtras,
  executeGenerateTeleprompterFormat,
  executeRefineScript,
} from './services/aiClientService';
import {
  launchAndroidFloatingPrompter,
  stopAndroidFloatingPrompter,
  loadAndroidPrompterConfig,
} from './utils/androidPrompterSettings';
import {
  buildPrompterConcept,
  computeScriptDialogueHash,
  copyTextSafely,
  extractProductKeywords,
} from './utils/prompterFormatter';
import {
  getStoredPrompterTheme,
  saveStoredPrompterTheme,
  TeleprompterTheme,
  TeleprompterThemeId,
  TELEPROMPTER_THEMES,
} from './utils/teleprompterThemes';
import {
  ProductBrief,
  GenerationConfig,
  ScriptItem,
  HistorySession,
  SavedProductPhoto,
  SavedProductProfile,
} from './types';
import {
  deleteSavedProduct,
  listSavedProducts,
  mergeProductLibraries,
  normalizeProductLookupKey,
  upsertSavedProduct,
} from './services/productLibraryService';
import { optimizeProductLibraryPhotoWebP } from './utils/imageOptimizer';
import { DEFAULT_SCRIPT_STRUCTURE_ID } from './utils/scriptStructures';
import {
  AFFILIATE_PINNED_STORAGE_KEY,
  createHistorySessionId,
  deduplicateSessionScripts,
  loadPinnedHistoryIds,
  mergeHistorySessions,
  removeHistorySession,
  removeHistorySessions,
  renameHistorySession,
  saveAffiliateHistory,
  savePinnedHistoryIds,
  togglePinnedHistoryId,
  upsertHistorySession,
} from './utils/historyHelpers';
import type { AppMode, CreatorHistorySession, CreatorProject, CreatorScriptVersion, CreatorStep } from './types/creator';
import {
  APP_MODE_STORAGE_KEY,
  creatorScriptVersionToScriptItem,
  getIncompleteCreatorProjects,
  isAbortError,
  loadCreatorProjects,
} from './utils/creatorHelpers';
import {
  CREATOR_HISTORY_STORAGE_KEY,
  CREATOR_PINNED_STORAGE_KEY,
  createCreatorHistorySessionFromProject,
  formatCreatorHistoryAsText,
  loadCreatorHistory,
  prepareCreatorProjectAsNewDraft,
  prepareCreatorProjectForPrompter,
  removeCreatorHistorySession,
  removeCreatorHistorySessions,
  renameCreatorHistorySession,
  saveCreatorHistory,
  upsertCreatorHistorySession,
} from './utils/creatorHistoryHelpers';
import {
  Sparkles,
  AlertCircle,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Film,
  History,
  Loader2,
  X,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { useFocusSessionController } from './hooks/useFocusSessionController';
import { FocusTunnelOverlay } from './components/focusflow/FocusTunnelOverlay';
import type {
  FocusAnalyticsIntegration,
  FocusAudioPreferences,
  FocusFlowTabId,
  FocusHabitSummary,
  FocusKanbanStatus,
  FocusMorningIntensity,
  FocusPlatformConnector,
  FocusScheduleTask,
  FocusSessionStatus,
  FocusTaskCategory,
} from './types/focusFlow';
import {
  collectLinkableScripts,
  computeHabitStreak,
  createFocusScheduleId,
  findNextAvailableTimeBlock,
  generateMorningBlueprintBlocks,
  getLocalDateKey,
  loadLocalAudioPreferences,
  loadLocalConnectorTokens,
  loadLocalFocusConnectors,
  loadLocalFocusHabits,
  loadLocalFocusTasks,
  sanitizeFirestoreDocId,
  saveLocalAudioPreferences,
  saveLocalConnectorTokens,
  saveLocalFocusConnectors,
  saveLocalFocusHabits,
  saveLocalFocusTasks,
} from './utils/focusFlowHelpers';
import type { CampaignSummary, PlatformTarget, QueueJob } from './types/clipcut';
import type { ClipCutLegacyStep } from './utils/stepNavState';
import { clipcutApi, setClipcutAuthTokenProvider, subscribeLocalQueue } from './services/clipcutApi';
import { isLocalClipcutMode } from './services/clipcutLocalMode';
import { playFocusAudioProtocol } from './utils/focusAudioProtocol';
import {
  reportQueueSnapshotForNotifications,
  subscribeActiveProcessStatus,
  subscribeProcessCompletion,
} from './utils/processNotificationBus';
import {
  buildClipCutPayloadFromAffiliateScript,
  buildClipCutPayloadFromCreatorScript,
  buildClipCutPayloadFromRawText,
  mapAffiliateConfigToClipCutSettings,
  mapCreatorSettingsToClipCutSettings,
} from './utils/clipcutAdapter';
import {
  type BatchClipCutProgress,
  type ClipCutSegmentInput,
  BatchVoiceOverPartialError,
  buildGagaswaraSyncFingerprint,
  ensureVoiceOverBlobForScript,
  generateSrtForSingleScript,
  hasFreshCachedVoiceOverForScript,
  runBatchVoiceOverAndSrtForClipCut,
  runBatchVoiceOverAndSrtOnly,
  syncGagaswaraScriptsToClipCut,
} from './utils/gagaswaraClipCutBatch';
import {
  downloadStage4BundleZip,
  inspectStage4BatchReadiness,
} from './utils/stage4BatchAssets';
import {
  BatchVoReadinessBanner,
  type BatchVoIssuesState,
} from './components/BatchVoReadinessBanner';
import { HierarchyBreadcrumb } from './components/HierarchyBreadcrumb';
import {
  buildPreviousWaveContext,
  formatWaveCode,
  type HierarchySnapshot,
  type WorkspaceProject,
} from '../shared/projectHierarchy';
import {
  createOrGetProject,
  createOrUpdateHierarchyProduct,
  ensureLegacyBackupAndMigrate,
  linkWaveToCampaign,
  loadHierarchySnapshot,
  recordAffiliateSessionAsWave,
  reserveNextWaveNumber,
} from './services/hierarchyStore';

const FIREBASE_AUTH_HINT_KEY = 'gagaswara_firebase_auth_hint';

type FirebaseRuntime = {
  authMod: typeof import('firebase/auth');
  firebaseMod: typeof import('./firebase');
  firestoreMod: typeof import('./services/focusFlowFirestore');
  userCloudMod: typeof import('./services/userCloudSyncFirestore');
};

let firebaseRuntimePromise: Promise<FirebaseRuntime> | null = null;

function loadFirebaseRuntime(): Promise<FirebaseRuntime> {
  if (!firebaseRuntimePromise) {
    firebaseRuntimePromise = Promise.all([
      import('firebase/auth'),
      import('./firebase'),
      import('./services/focusFlowFirestore'),
      import('./services/userCloudSyncFirestore'),
    ]).then(([authMod, firebaseMod, firestoreMod, userCloudMod]) => ({
      authMod,
      firebaseMod,
      firestoreMod,
      userCloudMod,
    }));
  }
  return firebaseRuntimePromise;
}

export type StepNumber = 1 | 2 | 3 | 4 | 5;

const INITIAL_BRIEF: ProductBrief = {
  name: '',
  category: '',
  description: '',
  features: [],
  benefits: [],
  audience: 'Umum',
  painPoints: [],
  restrictions: [],
  sources: [],
  conflicts: [],
};

const INITIAL_CONFIG: GenerationConfig = {
  scriptCount: 1,
  durationSeconds: 60,
  style: 'Natural conversational',
  audiencePersona: 'Auto',
  scriptStructure: DEFAULT_SCRIPT_STRUCTURE_ID,
  angleMode: 'auto',
  selectedAngles: [],
  hookType: 'Auto',
  demoMethod: 'Auto',
  ctaType: 'Auto',
  sellingIntensity: 'Balanced',
  priceAnchoringEnabled: false,
  urgencyEnabled: false,
  pronouns: 'aku/saya',
};

const HISTORY_STORAGE_KEY = 'affiliate_script_lab_history';

function getFriendlyErrorMessage(err: any, fallbackMessage: string): string {
  return formatAppError(err, fallbackMessage);
}



export default function App() {
  const [productBrief, setProductBrief] = useState<ProductBrief>(INITIAL_BRIEF);
  const [config, setConfig] = useState<GenerationConfig>(INITIAL_CONFIG);
  const [scripts, setScripts] = useState<ScriptItem[]>([]);
  const [resetKey, setResetKey] = useState<number>(0);

  // Workflow Stage State
  const [currentStep, setCurrentStep] = useState<StepNumber>(1);
  // G18: tombol Menu proyek tahap 5 dirender di baris breadcrumb explorer.
  const [clipcutProjectMenuNode, setClipcutProjectMenuNode] =
    useState<React.ReactNode | null>(null);
  const [isBriefApproved, setIsBriefApproved] = useState<boolean>(false);
  const [activeAffiliateScriptIdx, setActiveAffiliateScriptIdx] = useState<number>(0);

  // Loading & In-flight request deduplication states
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const inFlightRequestRef = React.useRef<boolean>(false);
  const affiliateAnalyzeAbortRef = React.useRef<AbortController | null>(null);
  const affiliateGenerateAbortRef = React.useRef<AbortController | null>(null);
  const affiliateRefineAbortRef = React.useRef<AbortController | null>(null);
  const affiliateExtraAbortRef = React.useRef<AbortController | null>(null);
  const affiliateTeleprompterAbortRef = React.useRef<AbortController | null>(null);
  const currentSessionIdRef = React.useRef<string | null>(null);
  const scriptsRef = React.useRef<ScriptItem[]>(scripts);
  scriptsRef.current = scripts;
  const [isRefining, setIsRefining] = useState<boolean>(false);
  const [activeInputMode, setActiveInputMode] = useState<InputMode>('images');
  const [affiliateProjectConfig, setAffiliateProjectConfig] = useState<{
    name: string;
    productName?: string;
    platform: PlatformTarget;
    preCampaignId: string | null;
    confirmed: boolean;
  }>({
    name: '',
    productName: '',
    platform: 'universal',
    preCampaignId: null,
    confirmed: false,
  });
  const [affiliateSavedCampaigns, setAffiliateSavedCampaigns] = useState<CampaignSummary[]>([]);
  const [savedProducts, setSavedProducts] = useState<SavedProductProfile[]>([]);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const activeProductIdRef = React.useRef<string | null>(null);
  activeProductIdRef.current = activeProductId;
  const [hierarchySnapshot, setHierarchySnapshot] = useState<HierarchySnapshot | null>(null);
  const [activeWaveMeta, setActiveWaveMeta] = useState<{
    projectId?: string | null;
    projectName?: string | null;
    productId?: string | null;
    waveId?: string | null;
    waveNumber?: number | null;
    waveCode?: string | null;
  }>({});
  const activeWaveMetaRef = React.useRef(activeWaveMeta);
  activeWaveMetaRef.current = activeWaveMeta;
  const lastUploadedProductImagesRef = React.useRef<
    Array<{ name: string; mimeType: string; base64Data: string; size?: number }>
  >([]);
  const lastProductSourceUrlRef = React.useRef<string | undefined>(undefined);

  const refreshHierarchySnapshot = React.useCallback(async () => {
    try {
      const snap = await loadHierarchySnapshot();
      setHierarchySnapshot(snap);
    } catch {
      // ignore non-fatal hierarchy load error
    }
  }, []);

  const productStatsById = React.useMemo(() => {
    const stats: Record<string, { waveCount?: number; mediaCount?: number; projectName?: string }> = {};
    if (!hierarchySnapshot) return stats;
    const projectMap = new Map(hierarchySnapshot.projects.map((p) => [p.id, p]));
    const waveCountByProd = new Map<string, number>();
    for (const w of hierarchySnapshot.waves) {
      waveCountByProd.set(w.productId, (waveCountByProd.get(w.productId) || 0) + 1);
    }
    for (const pr of hierarchySnapshot.products) {
      const key = pr.legacyProductId || pr.id;
      const proj = projectMap.get(pr.projectId);
      const entry = {
        waveCount: waveCountByProd.get(pr.id) || 0,
        mediaCount: pr.mediaCount || 0,
        ...(proj ? { projectName: proj.name } : {}),
      };
      stats[pr.id] = entry;
      stats[key] = entry;
    }
    return stats;
  }, [hierarchySnapshot]);

  useEffect(() => {
    let cancelled = false;
    listSavedProducts()
      .then((rows) => {
        if (!cancelled && rows.length > 0) {
          setSavedProducts(rows);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Dual-Mode State ('affiliate' | 'creator' | null for ModeSelector)
  const [appMode, setAppMode] = useState<AppMode | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const qMode = params.get('mode');
      if (qMode === 'affiliate' || qMode === 'creator') {
        localStorage.setItem(APP_MODE_STORAGE_KEY, qMode);
        return qMode;
      }
      if (qMode === 'selector') {
        return null;
      }
      const stored = localStorage.getItem(APP_MODE_STORAGE_KEY);
      if (stored === 'affiliate' || stored === 'creator') {
        return stored;
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [hasActivatedCreator, setHasActivatedCreator] = useState<boolean>(() => appMode === 'creator');
  useEffect(() => {
    if (appMode === 'creator') {
      setHasActivatedCreator(true);
    }
  }, [appMode]);
  const [creatorProjectsList, setCreatorProjectsList] = useState<CreatorProject[]>(() =>
    getIncompleteCreatorProjects(loadCreatorProjects())
  );
  const [requestedCreatorProjectId, setRequestedCreatorProjectId] = useState<string | null>(null);
  const [requestedCreatorHistoryProject, setRequestedCreatorHistoryProject] = useState<{
    project: CreatorProject;
    token: number;
  } | null>(null);
  const [creatorPrompterOverride, setCreatorPrompterOverride] = useState<{
    scripts: ScriptItem[];
    productBrief?: ProductBrief;
  } | null>(null);
  const [creatorWorkflowNavConfig, setCreatorWorkflowNavConfig] =
    useState<GlobalWorkflowNavProps | null>(null);
  const clipCutExitDeepEditorRef = useRef<(() => void) | null>(null);
  const clipCutSelectStage5Ref = useRef<((stage: 'setup' | 'results') => void) | null>(null);
  const [clipCutDeepEditorMeta, setClipCutDeepEditorMeta] = useState<{
    isDeepEditor: boolean;
    title?: string;
    stage5SubStage?: {
      activeStage: 'setup' | 'results';
      resultsUnlocked: boolean;
      resultsCount: number;
      isRendering: boolean;
    };
  }>({ isDeepEditor: false });

  const handleClipCutStepStateChange = useCallback(
    (info: {
      isDeepEditor: boolean;
      title?: string;
      onBackToResults?: () => void;
      stage5SubStage?: {
        activeStage: 'setup' | 'results';
        resultsUnlocked: boolean;
        resultsCount: number;
        isRendering: boolean;
        onSelectStage: (stage: 'setup' | 'results') => void;
      };
    }) => {
      clipCutExitDeepEditorRef.current = info.onBackToResults || null;
      clipCutSelectStage5Ref.current = info.stage5SubStage?.onSelectStage || null;
      const nextSub = info.stage5SubStage
        ? {
            activeStage: info.stage5SubStage.activeStage,
            resultsUnlocked: info.stage5SubStage.resultsUnlocked,
            resultsCount: info.stage5SubStage.resultsCount,
            isRendering: info.stage5SubStage.isRendering,
          }
        : undefined;
      setClipCutDeepEditorMeta((prev) => {
        const sameSub =
          prev.stage5SubStage?.activeStage === nextSub?.activeStage &&
          prev.stage5SubStage?.resultsUnlocked === nextSub?.resultsUnlocked &&
          prev.stage5SubStage?.resultsCount === nextSub?.resultsCount &&
          prev.stage5SubStage?.isRendering === nextSub?.isRendering;
        if (prev.isDeepEditor === info.isDeepEditor && prev.title === info.title && sameSub) {
          return prev;
        }
        return { isDeepEditor: info.isDeepEditor, title: info.title, stage5SubStage: nextSub };
      });
    },
    []
  );

  // Dedicated Konten Kreator History State (completely isolated from Affiliator history)
  const [creatorHistory, setCreatorHistory] = useState<CreatorHistorySession[]>(() => {
    const existing = loadCreatorHistory();
    if (existing.length > 0) return existing;
    try {
      // Only migrate pre-existing Konten Kreator projects with generated scripts if key has never been initialized
      if (localStorage.getItem(CREATOR_HISTORY_STORAGE_KEY) === null) {
        const migrated = loadCreatorProjects()
          .map((proj) => createCreatorHistorySessionFromProject(proj, proj.updatedAt || Date.now()))
          .filter((item): item is CreatorHistorySession => Boolean(item));
        if (migrated.length > 0) {
          saveCreatorHistory(migrated);
          return migrated;
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [pinnedCreatorIds, setPinnedCreatorIds] = useState<string[]>(() =>
    loadPinnedHistoryIds(CREATOR_PINNED_STORAGE_KEY)
  );
  const pinnedCreatorIdsRef = useRef<string[]>(pinnedCreatorIds);
  pinnedCreatorIdsRef.current = pinnedCreatorIds;

  const handleRecordCreatorHistory = React.useCallback((creatorProject: CreatorProject) => {
    const session = createCreatorHistorySessionFromProject(creatorProject, Date.now());
    if (!session) return;
    setCreatorHistory((prev) => {
      const updated = upsertCreatorHistorySession(
        prev,
        session,
        undefined,
        pinnedCreatorIdsRef.current
      );
      saveCreatorHistory(updated);
      return updated;
    });
  }, []);

  const handleLoadCreatorHistorySession = React.useCallback((session: CreatorHistorySession) => {
    const prepared = prepareCreatorProjectForPrompter(session);
    setRequestedCreatorHistoryProject({ project: prepared, token: Date.now() });
    setAppMode('creator');
    try {
      localStorage.setItem(APP_MODE_STORAGE_KEY, 'creator');
    } catch {
      // ignore
    }
  }, []);

  const handleDuplicateCreatorHistorySession = React.useCallback((session: CreatorHistorySession) => {
    const draft = prepareCreatorProjectAsNewDraft(session);
    setRequestedCreatorHistoryProject({ project: draft, token: Date.now() });
    setAppMode('creator');
    try {
      localStorage.setItem(APP_MODE_STORAGE_KEY, 'creator');
    } catch {
      // ignore
    }
  }, []);

  const handleTogglePinCreatorHistory = React.useCallback((id: string) => {
    setPinnedCreatorIds((prev) => {
      const next = togglePinnedHistoryId(prev, id);
      savePinnedHistoryIds(CREATOR_PINNED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const handleRenameCreatorHistorySession = React.useCallback((id: string, newTitle: string) => {
    setCreatorHistory((prev) => {
      const updated = renameCreatorHistorySession(prev, id, newTitle);
      saveCreatorHistory(updated);
      return updated;
    });
  }, []);

  const handleDeleteCreatorHistorySession = React.useCallback((id: string) => {
    setCreatorHistory((prev) => {
      const updated = removeCreatorHistorySession(prev, id);
      saveCreatorHistory(updated);
      return updated;
    });
    setPinnedCreatorIds((prev) => {
      if (!prev.includes(id)) return prev;
      const next = prev.filter((p) => p !== id);
      savePinnedHistoryIds(CREATOR_PINNED_STORAGE_KEY, next);
      return next;
    });
    showToast('Riwayat Konten Kreator berhasil dihapus.', 'info');
  }, []);

  const handleDeleteCreatorHistorySessions = React.useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setCreatorHistory((prev) => {
      const updated = removeCreatorHistorySessions(prev, ids);
      saveCreatorHistory(updated);
      return updated;
    });
    setPinnedCreatorIds((prev) => {
      const del = new Set(ids);
      const next = prev.filter((p) => !del.has(p));
      if (next.length === prev.length) return prev;
      savePinnedHistoryIds(CREATOR_PINNED_STORAGE_KEY, next);
      return next;
    });
    showToast(`${ids.length} riwayat Konten Kreator berhasil dihapus.`, 'info');
  }, []);

  const handleClearAllCreatorHistory = React.useCallback(() => {
    setCreatorHistory([]);
    setPinnedCreatorIds([]);
    savePinnedHistoryIds(CREATOR_PINNED_STORAGE_KEY, []);
    try {
      localStorage.setItem(CREATOR_HISTORY_STORAGE_KEY, '[]');
    } catch {
      // ignore
    }
    showToast('Seluruh riwayat Konten Kreator dikosongkan.', 'info');
  }, []);

  const handleSelectAppMode = (nextMode: AppMode) => {
    setThemedStep5View(null);
    setAppMode(nextMode);
    try {
      localStorage.setItem(APP_MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore
    }
  };

  const handleOpenModeSelector = () => {
    setIsFocusFlowOpen(false);
    setThemedStep5View(null);
    setAppMode(null);
  };

  // ============================================================
  // FOCUSFLOW OS STATE & FIREBASE AUTH / CLOUD SYNC
  // ============================================================
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [isCloudSynced, setIsCloudSynced] = useState<boolean>(false);
  const [isFocusFlowOpen, setIsFocusFlowOpen] = useState<boolean>(false);
  const [focusFlowTab, setFocusFlowTab] = useState<FocusFlowTabId>('schedule');
  const [activeVaultTaskId, setActiveVaultTaskId] = useState<string | null>(null);
  const [focusTasks, setFocusTasks] = useState<FocusScheduleTask[]>(() => loadLocalFocusTasks());
  const [focusHabits, setFocusHabits] = useState<FocusHabitSummary[]>(() => loadLocalFocusHabits());
  const [focusConnectors, setFocusConnectors] = useState<FocusPlatformConnector[]>(() =>
    loadLocalFocusConnectors()
  );
  const [connectorTokens, setConnectorTokens] = useState<Record<string, string>>(() =>
    loadLocalConnectorTokens()
  );
  const [audioPrefs, setAudioPrefs] = useState<FocusAudioPreferences>(() =>
    loadLocalAudioPreferences()
  );
  const [activeProcessLabel, setActiveProcessLabel] = useState<string | null>(null);
  const [activeRenderCount, setActiveRenderCount] = useState<number>(0);
  const audioPrefsMonitorRef = useRef(audioPrefs);
  audioPrefsMonitorRef.current = audioPrefs;
  const hasAutoSyncConnector = React.useMemo(
    () =>
      focusConnectors.some(
        (c) =>
          c.autoSyncEnabled &&
          (c.targetId || c.webhookUrl) &&
          (connectorTokens[c.platform] || c.webhookUrl)
      ),
    [focusConnectors, connectorTokens]
  );
  const [hasActivatedFocusFlow, setHasActivatedFocusFlow] = useState<boolean>(false);
  useEffect(() => {
    if (isFocusFlowOpen || hasAutoSyncConnector) {
      setHasActivatedFocusFlow(true);
    }
  }, [isFocusFlowOpen, hasAutoSyncConnector]);

  // ============================================================
  // CLIPCUT STEP 5 EMBEDDED WORKSPACE, DIRECT EDITOR & THEMED VIEW
  // ============================================================
  const [directEditorTarget, setDirectEditorTarget] = useState<{
    campaignId: string;
    videoId: string;
    modeAccent: 'affiliate' | 'creator';
    returnHubMode?: AppMode;
    sourceOrigin?: string | null;
  } | null>(null);
  const [homeHubRestoreTarget, setHomeHubRestoreTarget] = useState<{
    mode: AppMode;
    tab?: 'videos' | 'history';
    token: number;
  } | null>(null);
  const [themedStep5View, setThemedStep5View] = useState<{
    campaignId: string;
    videoId: string | null;
    step: ClipCutLegacyStep;
    modeAccent: 'affiliate' | 'creator';
    patternPromptToken?: number;
    navToken?: number;
    returnHubMode?: AppMode;
  } | null>(null);
  const [isSendingToClipCut, setIsSendingToClipCut] = useState<boolean>(false);
  const [isGeneratingStage4Vo, setIsGeneratingStage4Vo] = useState<boolean>(false);
  const [isDownloadingStage4Zip, setIsDownloadingStage4Zip] = useState<boolean>(false);
  const [stage4DownloadProgress, setStage4DownloadProgress] = useState<string | null>(null);
  const [affiliateStage4Readiness, setAffiliateStage4Readiness] = useState<{
    voReadyCount: number;
    srtReadyCount: number;
  }>({ voReadyCount: 0, srtReadyCount: 0 });
  const [batchClipCutProgress, setBatchClipCutProgress] = useState<BatchClipCutProgress | null>(null);
  const [batchVoIssues, setBatchVoIssues] = useState<BatchVoIssuesState | null>(null);
  const batchClipCutAbortRef = React.useRef<AbortController | null>(null);
  const [voCacheRefreshToken, setVoCacheRefreshToken] = useState<number>(0);

  const [affiliateStep5State, setAffiliateStep5State] = useState<{
    campaignId: string | null;
    videoId: string | null;
    step: ClipCutLegacyStep;
    isSyncing: boolean;
    syncedFingerprint: string | null;
    cachedVoCount: number;
    patternPromptToken?: number;
    navToken?: number;
  }>({
    campaignId: null,
    videoId: null,
    step: 'setup',
    isSyncing: false,
    syncedFingerprint: null,
    cachedVoCount: 0,
  });

  const [creatorStep5State, setCreatorStep5State] = useState<{
    projectId: string | null;
    campaignId: string | null;
    videoId: string | null;
    step: ClipCutLegacyStep;
    isSyncing: boolean;
    syncedFingerprint: string | null;
    cachedVoCount: number;
    patternPromptToken?: number;
    navToken?: number;
  }>({
    projectId: null,
    campaignId: null,
    videoId: null,
    step: 'setup',
    isSyncing: false,
    syncedFingerprint: null,
    cachedVoCount: 0,
  });

  const [creatorStepJumpTarget, setCreatorStepJumpTarget] = useState<{
    projectId: string;
    step: CreatorStep;
    token: number;
  } | null>(null);

  const [backgroundClipcutJob, setBackgroundClipcutJob] = useState<QueueJob | null>(null);
  const [dismissedBgJobId, setDismissedBgJobId] = useState<string | null>(null);
  const seenActiveBgJobIdRef = React.useRef<string | null>(null);

  const isInSteps1To4 =
    !directEditorTarget &&
    !themedStep5View &&
    ((appMode === 'affiliate' && currentStep < 5) ||
      (appMode === 'creator' && (creatorWorkflowNavConfig?.currentStep ?? 1) < 5));

  useEffect(() => {
    if (!isInSteps1To4) return;
    let cancelled = false;
    let pollTimer: number | null = null;

    const pollQueueStatus = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        pollTimer = window.setTimeout(() => {
          if (!cancelled) void pollQueueStatus();
        }, 12000);
        return;
      }
      try {
        const res = await clipcutApi.getQueue();
        if (cancelled) return;
        const jobs = Array.isArray(res?.jobs) ? res.jobs : [];
        const active = jobs.find((j) => j.status === 'queued' || j.status === 'running') || null;
        if (active) {
          seenActiveBgJobIdRef.current = active.id;
          setBackgroundClipcutJob(active);
          pollTimer = window.setTimeout(() => {
            if (!cancelled) void pollQueueStatus();
          }, 5000);
          return;
        }
        if (seenActiveBgJobIdRef.current) {
          const finished = jobs.find((j) => j.id === seenActiveBgJobIdRef.current);
          if (finished && (finished.status === 'completed' || finished.status === 'failed')) {
            setBackgroundClipcutJob(finished);
            return;
          }
        }
        setBackgroundClipcutJob(null);
      } catch {
        // Ignore background queue poll error silently (avoid storming on 429)
      }
    };

    void pollQueueStatus();
    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
    };
  }, [isInSteps1To4]);

  const resolveAffiliateGagaswaraProjectId = React.useCallback(() => {
    if (currentSessionIdRef.current) {
      return `aff:${currentSessionIdRef.current}`;
    }
    const slug = (productBrief.name || 'affiliate')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
    return `aff:${slug || 'session'}`;
  }, [productBrief.name]);

  useEffect(() => {
    if (appMode !== 'affiliate' || currentStep !== 1 || affiliateProjectConfig.confirmed) {
      return;
    }
    let cancelled = false;
    clipcutApi
      .listCampaigns()
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res?.campaigns) ? res.campaigns : [];
        const affRows = rows
          .filter((c) => !c.archived && (c.source_origin === 'gagaswara_affiliate' || !c.source_origin))
          .slice(0, 6);
        setAffiliateSavedCampaigns(affRows);
      })
      .catch(() => {
        if (!cancelled) setAffiliateSavedCampaigns([]);
      });
    return () => {
      cancelled = true;
    };
  }, [appMode, currentStep, affiliateProjectConfig.confirmed]);

  const handleConfirmAffiliateProject = React.useCallback(
    (name: string, platform: PlatformTarget, productName?: string) => {
      const cleanProjectName = name.trim();
      const explicitProductName = (productName || '').trim();
      if (!cleanProjectName) return;
      if (!currentSessionIdRef.current) {
        currentSessionIdRef.current = createHistorySessionId();
      }
      const gagaswaraProjectId = `aff:${currentSessionIdRef.current}`;
      const platformLabel = formatPlatformLabel(platform);
      setProductBrief((prev) => ({
        ...prev,
        name: explicitProductName,
        platform: platformLabel,
      }));
      setAffiliateProjectConfig({
        name: cleanProjectName,
        productName: explicitProductName,
        platform,
        preCampaignId: null,
        confirmed: true,
      });
      setActiveWaveMeta((prev) => ({
        ...prev,
        projectName: cleanProjectName,
        productId: null,
        waveId: null,
        waveNumber: null,
        waveCode: null,
      }));

      void createOrGetProject({ name: cleanProjectName, mode: 'affiliate' })
        .then((proj) => {
          setActiveWaveMeta((prev) => ({
            ...prev,
            projectId: proj.id,
            projectName: proj.name,
            productId: null,
          }));
          void refreshHierarchySnapshot();
          const campaignInitialTitle = explicitProductName || cleanProjectName;
          return clipcutApi.createCampaign({
            title: campaignInitialTitle,
            nama_produk: campaignInitialTitle,
            platform_target: platform,
            gagaswara_project_id: gagaswaraProjectId,
            project_id: proj.id,
            project_name: proj.name,
            ...(activeProductIdRef.current ? { product_id: activeProductIdRef.current } : {}),
            source_origin: 'gagaswara_affiliate',
            trim_hening_vo: false,
          });
        })
        .then((created) => {
          if (!created?.id) return;
          setAffiliateProjectConfig((prev) =>
            prev.confirmed && prev.name === cleanProjectName
              ? { ...prev, preCampaignId: created.id }
              : prev
          );
          setAffiliateStep5State((prev) =>
            prev.campaignId ? prev : { ...prev, campaignId: created.id }
          );
        })
        .catch(() => {
          // Abaikan diam-diam saat mode offline atau server belum siap
        });
    },
    [refreshHierarchySnapshot]
  );

  const blobToRawBase64 = React.useCallback(async (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const commaIdx = res.indexOf(',');
        resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
      };
      reader.onerror = () => reject(new Error('Gagal membaca file audio Voice Over.'));
      reader.readAsDataURL(blob);
    });
  }, []);

  // Voice Over Generator State & Settings (declared before Step 5 sync callbacks)
  const [voiceOverSettings, setVoiceOverSettings] = useState<VoiceOverSettings>(() =>
    loadLocalVoiceSettings()
  );
  const [personalVoiceProfiles, setPersonalVoiceProfiles] = useState<PersonalVoiceProfile[]>(() =>
    loadLocalVoiceProfiles()
  );
  const voiceOverSettingsRef = React.useRef<VoiceOverSettings>(voiceOverSettings);
  const personalVoiceProfilesRef = React.useRef<PersonalVoiceProfile[]>(personalVoiceProfiles);
  voiceOverSettingsRef.current = voiceOverSettings;
  personalVoiceProfilesRef.current = personalVoiceProfiles;

  const affiliateCurrentFingerprint = React.useMemo(() => {
    if (scripts.length === 0) return null;
    const prodTitle = productBrief.name?.trim() || 'Produk Gagaswara';
    const mappedSettings = mapAffiliateConfigToClipCutSettings(config, productBrief);
    return buildGagaswaraSyncFingerprint({
      gagaswaraProjectId: resolveAffiliateGagaswaraProjectId(),
      campaignTitle: prodTitle,
      scripts,
      voiceOverSettings,
      platformTarget: mappedSettings.platform_target,
      ritmeEditing: mappedSettings.ritme_editing,
      gayaEdit: mappedSettings.gaya_edit,
      ctaJenis: mappedSettings.cta_jenis,
    });
  }, [config, productBrief, resolveAffiliateGagaswaraProjectId, scripts, voiceOverSettings]);

  const syncAffiliateToStep5 = React.useCallback(
    async (forceSync = false) => {
      if (scripts.length === 0) return;
      const gagaswaraProjectId = resolveAffiliateGagaswaraProjectId();
      const prodTitle = productBrief.name?.trim() || 'Produk Gagaswara';
      const mappedSettings = mapAffiliateConfigToClipCutSettings(config, productBrief);
      const fingerprint = buildGagaswaraSyncFingerprint({
        gagaswaraProjectId,
        campaignTitle: prodTitle,
        scripts,
        voiceOverSettings,
        platformTarget: mappedSettings.platform_target,
        ritmeEditing: mappedSettings.ritme_editing,
        gayaEdit: mappedSettings.gaya_edit,
        ctaJenis: mappedSettings.cta_jenis,
      });

      if (
        !forceSync &&
        affiliateStep5State.campaignId &&
        affiliateStep5State.syncedFingerprint === fingerprint
      ) {
        return;
      }

      setAffiliateStep5State((prev) => ({ ...prev, isSyncing: true }));
      try {
        const daftarBukti = [
          ...(productBrief.features || []),
          ...(productBrief.benefits || []),
          ...(productBrief.verifiedFacts || []),
        ]
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .slice(0, 12);

        const wMeta = activeWaveMetaRef.current;
        const res = await syncGagaswaraScriptsToClipCut({
          gagaswaraProjectId,
          ...(activeProductIdRef.current ? { productId: activeProductIdRef.current } : {}),
          ...(wMeta.projectId ? { projectId: wMeta.projectId } : {}),
          ...(wMeta.projectName ? { projectName: wMeta.projectName } : {}),
          ...(wMeta.waveId ? { waveId: wMeta.waveId } : {}),
          ...(wMeta.waveNumber ? { waveNumber: wMeta.waveNumber } : {}),
          ...(wMeta.waveCode ? { waveCode: wMeta.waveCode } : {}),
          sourceOrigin: 'gagaswara_affiliate',
          campaignTitle: prodTitle,
          productName: prodTitle,
          productCategory: productBrief.category?.trim() || undefined,
          daftarBukti,
          platformTarget: mappedSettings.platform_target,
          ritmeEditing: mappedSettings.ritme_editing,
          gayaEdit: mappedSettings.gaya_edit,
          ctaJenis: mappedSettings.cta_jenis,
          preset: mappedSettings.preset,
          scripts,
          voiceOverSettings,
          replaceUnconsumed: true,
        });

        if (wMeta.waveId && res.response.campaign_id) {
          void linkWaveToCampaign(wMeta.waveId, res.response.campaign_id, {
            voReady: res.cachedVoCount,
          }).then(() => refreshHierarchySnapshot());
        }

        setAffiliateStep5State((prev) => ({
          ...prev,
          campaignId: res.response.campaign_id,
          videoId: prev.campaignId === res.response.campaign_id ? prev.videoId : null,
          step: res.recommendedStep,
          isSyncing: false,
          syncedFingerprint: res.fingerprint,
          cachedVoCount: res.cachedVoCount,
        }));
      } catch (err: any) {
        setAffiliateStep5State((prev) => ({ ...prev, isSyncing: false }));
        showToast(err?.message || 'Gagal menyinkronkan skrip ke Edit Video.', 'error');
      }
    },
    [
      affiliateStep5State.campaignId,
      affiliateStep5State.syncedFingerprint,
      config,
      productBrief,
      resolveAffiliateGagaswaraProjectId,
      scripts,
      voiceOverSettings,
    ]
  );

  const handleEnterAffiliateStep5 = React.useCallback(() => {
    if (scripts.length === 0) return;
    setIsFocusFlowOpen(false);
    setCurrentStep(5);
    void syncAffiliateToStep5(false);
  }, [scripts.length, syncAffiliateToStep5]);

  const syncCreatorToStep5 = React.useCallback(
    async (creatorProj: CreatorProject, forceSync = false) => {
      if (!creatorProj.scriptVersions.length) return;
      const items = creatorProj.scriptVersions.map((ver) =>
        creatorScriptVersionToScriptItem(ver, creatorProj)
      );
      const title =
        creatorProj.brief?.topicAndCore?.workingTitle ||
        creatorProj.brief?.topicAndCore?.mainTopic ||
        creatorProj.projectName ||
        'Proyek Kreator';
      const creatorCategory = creatorProj.brief?.categoryAndNiche?.category?.trim() || undefined;
      const gagaswaraProjectId = `creator:${creatorProj.projectId}`;
      const mappedSettings = mapCreatorSettingsToClipCutSettings(
        creatorProj.scriptSettings,
        creatorProj.brief
      );
      const fingerprint = buildGagaswaraSyncFingerprint({
        gagaswaraProjectId,
        campaignTitle: title,
        scripts: items,
        voiceOverSettings,
        platformTarget: mappedSettings.platform_target,
        ritmeEditing: mappedSettings.ritme_editing,
        gayaEdit: mappedSettings.gaya_edit,
        ctaJenis: mappedSettings.cta_jenis,
      });

      if (
        !forceSync &&
        creatorStep5State.projectId === creatorProj.projectId &&
        creatorStep5State.campaignId &&
        creatorStep5State.syncedFingerprint === fingerprint
      ) {
        return;
      }

      setCreatorStep5State((prev) => ({
        ...prev,
        projectId: creatorProj.projectId,
        isSyncing: true,
      }));
      try {
        const creatorPoints = Array.isArray(creatorProj.brief?.keyPoints?.points)
          ? creatorProj.brief.keyPoints.points
              .map((p) => String(p || '').trim())
              .filter(Boolean)
              .slice(0, 12)
          : [];
        const res = await syncGagaswaraScriptsToClipCut({
          gagaswaraProjectId,
          projectId: creatorProj.projectId,
          projectName: creatorProj.projectName || title,
          sourceOrigin: 'gagaswara_creator',
          campaignTitle: title,
          productName: title,
          productCategory: creatorCategory,
          daftarBukti: creatorPoints,
          platformTarget: mappedSettings.platform_target,
          ritmeEditing: mappedSettings.ritme_editing,
          gayaEdit: mappedSettings.gaya_edit,
          ctaJenis: mappedSettings.cta_jenis,
          preset: mappedSettings.preset,
          scripts: items,
          voiceOverSettings,
          replaceUnconsumed: true,
        });

        setCreatorStep5State((prev) => ({
          ...prev,
          projectId: creatorProj.projectId,
          campaignId: res.response.campaign_id,
          videoId: prev.campaignId === res.response.campaign_id ? prev.videoId : null,
          step: res.recommendedStep,
          isSyncing: false,
          syncedFingerprint: res.fingerprint,
          cachedVoCount: res.cachedVoCount,
        }));
      } catch (err: any) {
        setCreatorStep5State((prev) => ({ ...prev, isSyncing: false }));
        showToast(err?.message || 'Gagal menyinkronkan proyek Kreator ke Edit Video.', 'error');
      }
    },
    [
      creatorStep5State.campaignId,
      creatorStep5State.projectId,
      creatorStep5State.syncedFingerprint,
      voiceOverSettings,
    ]
  );

  const handleEnterCreatorStep5 = React.useCallback(
    (creatorProj: CreatorProject) => {
      setIsFocusFlowOpen(false);
      void syncCreatorToStep5(creatorProj, false);
    },
    [syncCreatorToStep5]
  );

  const authUnsubscribeRef = useRef<(() => void) | null>(null);
  const authInitStartedRef = useRef<boolean>(false);
  const authUserRef = useRef<FirebaseUser | null>(null);
  const workspaceCloudEligibleRef = useRef<boolean>(false);
  const clipCutBackHandlerRef = useRef<(() => boolean) | null>(null);
  const apiKeyRef = useRef<string>('');
  const selectedModelRef = useRef<string>(GEMINI_MODEL);

  const syncWorkspaceToCloudIfEligible = React.useCallback(
    (payload: {
      apiKey?: string;
      preferredModel?: string;
      voiceOverSettings?: VoiceOverSettings;
      profiles?: PersonalVoiceProfile[];
    }) => {
      const uid = authUserRef.current?.uid;
      if (!uid || !workspaceCloudEligibleRef.current) return;
      void loadFirebaseRuntime()
        .then(({ userCloudMod }) => userCloudMod.saveUserWorkspaceSettingsToCloud(uid, payload))
        .catch((err) => {
          console.warn('[Workspace Cloud Sync] Gagal menyimpan pengaturan ke cloud:', err);
        });
    },
    []
  );

  const ensureAuthListener = React.useCallback(async () => {
    if (authInitStartedRef.current) return;
    authInitStartedRef.current = true;
    try {
      const { authMod, firebaseMod, firestoreMod, userCloudMod } = await loadFirebaseRuntime();
      setClipcutAuthTokenProvider(() => firebaseMod.auth.currentUser?.getIdToken() ?? null);
      if (authUnsubscribeRef.current) return;
      authUnsubscribeRef.current = authMod.onAuthStateChanged(firebaseMod.auth, (fbUser) => {
        authUserRef.current = fbUser;
        setAuthUser(fbUser);
        if (!fbUser) {
          workspaceCloudEligibleRef.current = false;
          try {
            localStorage.removeItem(FIREBASE_AUTH_HINT_KEY);
          } catch {
            // ignore storage errors
          }
          setIsCloudSynced(false);
          return;
        }
        try {
          localStorage.setItem(FIREBASE_AUTH_HINT_KEY, '1');
        } catch {
          // ignore storage errors
        }

        void (async () => {
          try {
            await firestoreMod.ensureCloudUserProfile(fbUser.uid);
            const [cloudTasks, cloudHabits, cloudConnectors, workspaceEligible] = await Promise.all([
              firestoreMod.fetchFocusTasksFromCloud(fbUser.uid),
              firestoreMod.fetchFocusHabitsFromCloud(fbUser.uid),
              firestoreMod.fetchFocusConnectorsFromCloud(fbUser.uid),
              userCloudMod.canUserCloudSync(fbUser.uid),
            ]);

            setIsCloudSynced(true);
            if (cloudTasks.length > 0) {
              setFocusTasks(cloudTasks);
              saveLocalFocusTasks(cloudTasks);
            }
            if (cloudHabits.length > 0) {
              setFocusHabits(cloudHabits);
              saveLocalFocusHabits(cloudHabits);
            }
            if (cloudConnectors.length > 0) {
              setFocusConnectors(cloudConnectors);
              saveLocalFocusConnectors(cloudConnectors);
            }

            workspaceCloudEligibleRef.current = workspaceEligible;
            if (workspaceEligible) {
              const [cloudWorkspace, cloudHistory, cloudProducts] = await Promise.all([
                userCloudMod.loadUserWorkspaceSettingsFromCloud(fbUser.uid).catch(() => null),
                userCloudMod.loadUserHistoryFromCloud(fbUser.uid).catch(() => []),
                userCloudMod.loadUserProductsFromCloud(fbUser.uid).catch(() => []),
              ]);

              if (cloudWorkspace) {
                if (cloudWorkspace.apiKey && !apiKeyRef.current.trim()) {
                  setApiKey(cloudWorkspace.apiKey);
                  try {
                    localStorage.setItem('affiliate_script_lab_api_key', cloudWorkspace.apiKey);
                  } catch {
                    // ignore
                  }
                }
                if (cloudWorkspace.preferredModel) {
                  const norm = normalizePreferredModel(cloudWorkspace.preferredModel);
                  if (SUPPORTED_GOOGLE_MODELS.some((m) => m.id === norm)) {
                    setSelectedModel(norm);
                    try {
                      localStorage.setItem('affiliate_script_lab_model', norm);
                    } catch {
                      // ignore
                    }
                  }
                }
                if (cloudWorkspace.voiceOverSettings) {
                  voiceOverSettingsRef.current = cloudWorkspace.voiceOverSettings;
                  setVoiceOverSettings(cloudWorkspace.voiceOverSettings);
                  saveLocalVoiceSettings(cloudWorkspace.voiceOverSettings);
                }
                if (cloudWorkspace.profiles && cloudWorkspace.profiles.length > 0) {
                  personalVoiceProfilesRef.current = cloudWorkspace.profiles;
                  setPersonalVoiceProfiles(cloudWorkspace.profiles);
                  saveLocalVoiceProfiles(cloudWorkspace.profiles);
                }
              } else {
                // First login on an account with no cloud workspace yet: seed from local settings
                void userCloudMod
                  .saveUserWorkspaceSettingsToCloud(fbUser.uid, {
                    ...(apiKeyRef.current.trim() ? { apiKey: apiKeyRef.current.trim() } : {}),
                    preferredModel: selectedModelRef.current,
                    voiceOverSettings: voiceOverSettingsRef.current,
                    profiles: personalVoiceProfilesRef.current,
                  })
                  .catch(() => {});
              }

              if (cloudHistory.length > 0) {
                setHistory((prev) => {
                  const localNonSample = prev.filter((s) => s.id !== 'sample-session-1');
                  const merged = mergeHistorySessions(localNonSample, cloudHistory, 30);
                  if (merged.length > 0) {
                    saveAffiliateHistory(merged, HISTORY_STORAGE_KEY, 30);
                    return merged;
                  }
                  return prev;
                });
              }

              if (cloudProducts.length > 0) {
                try {
                  const localProds = await listSavedProducts().catch(() => []);
                  const mergedProds = mergeProductLibraries(localProds, cloudProducts);
                  if (mergedProds.length > 0) {
                    setSavedProducts(mergedProds);
                    for (const prod of mergedProds) {
                      const localMatch = localProds.find((lp) => lp.productId === prod.productId);
                      if (!localMatch || (prod.updatedAt || 0) > (localMatch.updatedAt || 0)) {
                        void upsertSavedProduct(prod).catch(() => {});
                      }
                    }
                  }
                } catch {
                  // ignore product merge error
                }
              }
            }
          } catch (err) {
            console.warn('[FocusFlow Cloud Sync] Fallback ke penyimpanan lokal:', err);
            setIsCloudSynced(false);
          }
        })();
      });
    } catch (err) {
      authInitStartedRef.current = false;
      console.warn('[Firebase Auth] Gagal memuat modul autentikasi:', err);
    }
  }, []);

  useEffect(() => {
    let timerId: number | null = null;
    let idleId: number | null = null;
    let hasHint = false;
    try {
      hasHint = localStorage.getItem(FIREBASE_AUTH_HINT_KEY) === '1';
    } catch {
      hasHint = false;
    }

    if (hasHint) {
      timerId = window.setTimeout(() => {
        void ensureAuthListener();
      }, 0);
    } else if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(
        () => {
          void ensureAuthListener();
        },
        { timeout: 1200 }
      );
    } else {
      timerId = window.setTimeout(() => {
        void ensureAuthListener();
      }, 700);
    }

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (authUnsubscribeRef.current) {
        authUnsubscribeRef.current();
        authUnsubscribeRef.current = null;
      }
      authInitStartedRef.current = false;
    };
  }, [ensureAuthListener]);

  useEffect(() => {
    if (isFocusFlowOpen) {
      void ensureAuthListener();
    }
  }, [isFocusFlowOpen, ensureAuthListener]);

  const currentFocusStreak = React.useMemo(
    () => computeHabitStreak(focusHabits),
    [focusHabits]
  );

  const scheduledContentIds = React.useMemo(
    () => new Set(focusTasks.map((t) => t.content_id)),
    [focusTasks]
  );

  const handleSignInGoogle = async () => {
    try {
      await ensureAuthListener();
      const { authMod, firebaseMod } = await loadFirebaseRuntime();
      await authMod.signInWithPopup(firebaseMod.auth, firebaseMod.googleProvider);
      showToast('Berhasil masuk Google! Cloud Sync FocusFlow aktif.', 'success');
    } catch (err: any) {
      showToast(
        err?.message?.includes('popup-closed')
          ? 'Login Google dibatalkan.'
          : 'Gagal masuk Google. Periksa izin popup atau domain otorisasi.',
        'error'
      );
    }
  };

  const handleLogoutGoogle = async () => {
    if (!authUser) return;
    try {
      const { authMod, firebaseMod } = await loadFirebaseRuntime();
      await authMod.signOut(firebaseMod.auth);
      setIsCloudSynced(false);
      showToast('Keluar dari akun Google. Data tetap tersimpan lokal.', 'info');
    } catch {
      showToast('Gagal keluar dari akun Google.', 'error');
    }
  };

  const showToastRef = useRef<
    ((
      text: string,
      type?: 'success' | 'error' | 'info',
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number }
    ) => void) | null
  >(null);
  const lastCloudSyncWarnAtRef = useRef<number>(0);

  const syncFocusFlowToCloud = React.useCallback(
    (
      uid: string,
      action: (
        firestoreMod: Awaited<ReturnType<typeof loadFirebaseRuntime>>['firestoreMod']
      ) => Promise<void>
    ) => {
      void loadFirebaseRuntime()
        .then(({ firestoreMod }) => action(firestoreMod))
        .catch((err: any) => {
          console.warn('[FocusFlow Cloud Sync] Gagal menyinkronkan ke cloud:', err);
          const code = String(err?.code || err?.message || '').toLowerCase();
          if (code.includes('permission-denied') || code.includes('unauthenticated')) {
            setIsCloudSynced(false);
          }
          const now = Date.now();
          if (now - lastCloudSyncWarnAtRef.current > 20000) {
            lastCloudSyncWarnAtRef.current = now;
            showToastRef.current?.(
              'Sinkronisasi cloud FocusFlow terkendala; perubahan tetap tersimpan lokal.',
              'info'
            );
          }
        });
    },
    []
  );

  const handleAddFocusTask = (input: {
    content_id: string;
    content_mode: 'affiliate' | 'creator';
    product_title: string;
    task_category: FocusTaskCategory;
    scheduled_date: string;
    time_block: string;
    focus_duration_minutes?: number;
  }) => {
    const now = new Date().toISOString();
    const durationMin = Math.max(
      1,
      Math.min(240, Math.round(Number(input.focus_duration_minutes) || 25))
    );
    const nextTask: FocusScheduleTask = {
      schedule_id: createFocusScheduleId(),
      ...(authUser ? { userId: authUser.uid } : {}),
      content_id: sanitizeFirestoreDocId(input.content_id, 'content'),
      content_mode: input.content_mode,
      product_title: input.product_title,
      task_category: input.task_category,
      scheduled_date: input.scheduled_date,
      time_block: input.time_block,
      kanban_status: 'todo',
      focus_session_status: 'idle',
      habit_streak_count: currentFocusStreak,
      focus_duration_minutes: durationMin,
      analytics_integration: null,
      createdAt: now,
      updatedAt: now,
    };

    setFocusTasks((prev) => {
      const updated = [nextTask, ...prev];
      saveLocalFocusTasks(updated);
      return updated;
    });
    if (authUser && isCloudSynced) {
      syncFocusFlowToCloud(authUser.uid, (firestoreMod) =>
        firestoreMod.saveFocusTaskToCloud(authUser.uid, nextTask)
      );
    }
    showToast(`Jadwal "${nextTask.product_title}" (${nextTask.time_block}) disimpan!`, 'success');
    return nextTask;
  };

  const handleApplyMorningBlueprint = (
    dateKey: string,
    startTime: string,
    intensity: FocusMorningIntensity
  ) => {
    const blocks = generateMorningBlueprintBlocks(startTime, intensity);
    const now = new Date().toISOString();
    const createdTasks: FocusScheduleTask[] = blocks.map((block) => ({
      schedule_id: createFocusScheduleId(),
      ...(authUser ? { userId: authUser.uid } : {}),
      content_id: sanitizeFirestoreDocId(`morning_${dateKey}_${block.task_category}`, 'morn'),
      content_mode: 'affiliate',
      product_title: block.product_title,
      task_category: block.task_category,
      scheduled_date: dateKey,
      time_block: block.time_block,
      kanban_status: 'todo',
      focus_session_status: 'idle',
      habit_streak_count: currentFocusStreak,
      focus_duration_minutes: block.focus_duration_minutes,
      analytics_integration: null,
      createdAt: now,
      updatedAt: now,
    }));

    setFocusTasks((prev) => {
      const updated = [...createdTasks, ...prev];
      saveLocalFocusTasks(updated);
      return updated;
    });

    if (authUser && isCloudSynced) {
      createdTasks.forEach((task) => {
        syncFocusFlowToCloud(authUser.uid, (firestoreMod) =>
          firestoreMod.saveFocusTaskToCloud(authUser.uid, task)
        );
      });
    }

    if (createdTasks[0]) {
      setActiveVaultTaskId(createdTasks[0].schedule_id);
    }
    showToast('4 blok jadwal pagi terstruktur berhasil ditambahkan!', 'success');
  };

  const handleMoveKanban = (scheduleId: string, status: FocusKanbanStatus) => {
    const now = new Date().toISOString();
    let updatedItem: FocusScheduleTask | null = null;
    setFocusTasks((prev) => {
      const updated = prev.map((t) => {
        if (t.schedule_id !== scheduleId) return t;
        updatedItem = {
          ...t,
          kanban_status: status,
          focus_session_status: status === 'done' ? 'completed' : t.focus_session_status,
          updatedAt: now,
        };
        return updatedItem;
      });
      saveLocalFocusTasks(updated);
      return updated;
    });
    if (updatedItem && authUser && isCloudSynced) {
      const taskToSave = updatedItem;
      syncFocusFlowToCloud(authUser.uid, (firestoreMod) =>
        firestoreMod.saveFocusTaskToCloud(authUser.uid, taskToSave)
      );
    }
  };

  const handleUpdateFocusTask = (
    scheduleId: string,
    patch: {
      content_id?: string;
      content_mode?: 'affiliate' | 'creator';
      product_title: string;
      task_category: FocusTaskCategory;
      scheduled_date: string;
      time_block: string;
      focus_duration_minutes?: number;
    }
  ) => {
    const now = new Date().toISOString();
    let updatedItem: FocusScheduleTask | null = null;
    setFocusTasks((prev) => {
      const updated = prev.map((t) => {
        if (t.schedule_id !== scheduleId) return t;
        updatedItem = {
          ...t,
          ...(patch.content_id ? { content_id: sanitizeFirestoreDocId(patch.content_id, 'content') } : {}),
          ...(patch.content_mode ? { content_mode: patch.content_mode } : {}),
          product_title: patch.product_title,
          task_category: patch.task_category,
          scheduled_date: patch.scheduled_date,
          time_block: patch.time_block,
          focus_duration_minutes: Math.max(
            1,
            Math.min(
              240,
              Math.round(Number(patch.focus_duration_minutes ?? t.focus_duration_minutes) || 25)
            )
          ),
          updatedAt: now,
        };
        return updatedItem;
      });
      saveLocalFocusTasks(updated);
      return updated;
    });
    if (updatedItem && authUser && isCloudSynced) {
      const taskToSave = updatedItem;
      syncFocusFlowToCloud(authUser.uid, (firestoreMod) =>
        firestoreMod.saveFocusTaskToCloud(authUser.uid, taskToSave)
      );
    }
    showToast(`Jadwal "${patch.product_title}" diperbarui.`, 'success');
  };

  const handleDeleteFocusTask = (scheduleId: string) => {
    setFocusTasks((prev) => {
      const updated = prev.filter((t) => t.schedule_id !== scheduleId);
      saveLocalFocusTasks(updated);
      return updated;
    });
    if (activeVaultTaskId === scheduleId) {
      setActiveVaultTaskId(null);
    }
    if (authUser && isCloudSynced) {
      syncFocusFlowToCloud(authUser.uid, (firestoreMod) =>
        firestoreMod.deleteFocusTaskFromCloud(authUser.uid, scheduleId)
      );
    }
    showToast('Blok jadwal dihapus.', 'info');
  };

  const handleLaunchVaultForTask = (scheduleId: string) => {
    setActiveVaultTaskId(scheduleId);
    handleMoveKanban(scheduleId, 'in_progress');
    setFocusFlowTab('vault');
    setIsFocusFlowOpen(true);
  };

  const handleUpdateAudioPrefs = (prefs: FocusAudioPreferences) => {
    setAudioPrefs(prefs);
    saveLocalAudioPreferences(prefs);
  };

  const handleFocusSessionOutcome = (params: {
    scheduleId: string;
    status: FocusSessionStatus;
    durationMinutes: number;
  }) => {
    const now = new Date().toISOString();
    const todayKey = getLocalDateKey();

    let nextStreak = currentFocusStreak;
    if (params.status === 'completed') {
      const existingToday = focusHabits.find((h) => h.dateKey === todayKey);
      const nextTodayHabit: FocusHabitSummary = {
        dateKey: todayKey,
        ...(authUser ? { userId: authUser.uid } : {}),
        completed_blocks: (existingToday?.completed_blocks || 0) + 1,
        completed_focus_minutes:
          (existingToday?.completed_focus_minutes || 0) + Math.max(1, params.durationMinutes),
        habit_streak_count: Math.max(1, currentFocusStreak),
        updatedAt: now,
      };
      const mergedHabits = [
        nextTodayHabit,
        ...focusHabits.filter((h) => h.dateKey !== todayKey),
      ];
      nextStreak = computeHabitStreak(mergedHabits);
      nextTodayHabit.habit_streak_count = nextStreak;
      const finalHabits = [
        nextTodayHabit,
        ...focusHabits.filter((h) => h.dateKey !== todayKey),
      ];
      setFocusHabits(finalHabits);
      saveLocalFocusHabits(finalHabits);
      if (authUser && isCloudSynced) {
        syncFocusFlowToCloud(authUser.uid, (firestoreMod) =>
          firestoreMod.saveFocusHabitToCloud(authUser.uid, nextTodayHabit)
        );
      }
    }

    let updatedTask: FocusScheduleTask | null = null;
    setFocusTasks((prev) => {
      const updated = prev.map((t) => {
        if (t.schedule_id !== params.scheduleId) return t;
        updatedTask = {
          ...t,
          focus_session_status: params.status,
          kanban_status: params.status === 'completed' ? 'done' : t.kanban_status,
          habit_streak_count: nextStreak,
          focus_duration_minutes: params.durationMinutes,
          updatedAt: now,
        };
        return updatedTask;
      });
      saveLocalFocusTasks(updated);
      return updated;
    });
    if (updatedTask && authUser && isCloudSynced) {
      const taskToSave = updatedTask;
      syncFocusFlowToCloud(authUser.uid, (firestoreMod) =>
        firestoreMod.saveFocusTaskToCloud(authUser.uid, taskToSave)
      );
    }
  };

  const handleSaveConnector = (connector: FocusPlatformConnector, rawToken?: string) => {
    if (rawToken !== undefined) {
      setConnectorTokens((prev) => {
        const next = { ...prev, [connector.platform]: rawToken };
        saveLocalConnectorTokens(next);
        return next;
      });
    }
    setFocusConnectors((prev) => {
      const updated = prev.map((c) => (c.platform === connector.platform ? connector : c));
      saveLocalFocusConnectors(updated);
      return updated;
    });
    if (authUser && isCloudSynced) {
      syncFocusFlowToCloud(authUser.uid, (firestoreMod) =>
        firestoreMod.saveFocusConnectorToCloud(authUser.uid, connector)
      );
    }
  };

  const handleApplySyncedAnalytics = React.useCallback(
    (scheduleId: string, analytics: FocusAnalyticsIntegration) => {
      const now = new Date().toISOString();
      let updatedTask: FocusScheduleTask | null = null;
      setFocusTasks((prev) => {
        const updated = prev.map((t) => {
          if (t.schedule_id !== scheduleId) return t;
          updatedTask = {
            ...t,
            analytics_integration: analytics,
            updatedAt: now,
          };
          return updatedTask;
        });
        saveLocalFocusTasks(updated);
        return updated;
      });
      if (updatedTask && authUser && isCloudSynced) {
        const taskToSave = updatedTask;
        syncFocusFlowToCloud(authUser.uid, (firestoreMod) =>
          firestoreMod.saveFocusTaskToCloud(authUser.uid, taskToSave)
        );
      }
    },
    [authUser, isCloudSynced, syncFocusFlowToCloud]
  );

  const handleScheduleScriptToFocusFlow = (
    script: ScriptItem,
    _idx: number,
    customProductTitle?: string
  ) => {
    const contentId = sanitizeFirestoreDocId(script.id || script.title, 'scr');
    const existing = focusTasks.find((t) => t.content_id === contentId);
    if (existing) {
      setActiveVaultTaskId(existing.schedule_id);
      setFocusFlowTab('schedule');
      setIsFocusFlowOpen(true);
      showToast(`Skrip sudah terjadwal di blok ${existing.time_block}.`, 'info');
      return;
    }

    const todayKey = getLocalDateKey();
    const nextSlot = findNextAvailableTimeBlock(focusTasks, todayKey);
    const created = handleAddFocusTask({
      content_id: contentId,
      content_mode: appMode === 'creator' ? 'creator' : 'affiliate',
      product_title: customProductTitle || productBrief.name || script.title || 'Produksi Skrip',
      task_category: 'rekam_teleprompter',
      scheduled_date: todayKey,
      time_block: nextSlot,
    });
    setActiveVaultTaskId(created.schedule_id);
    setFocusFlowTab('schedule');
    setIsFocusFlowOpen(true);
  };

  const handleScheduleScriptToFocusFlowRef = React.useRef(handleScheduleScriptToFocusFlow);
  handleScheduleScriptToFocusFlowRef.current = handleScheduleScriptToFocusFlow;

  // Dedicated Teleprompter Theme State (Dark Pro, Soft Comfort, Light Clean)
  const [prompterTheme, setPrompterTheme] = useState<TeleprompterTheme>(() => getStoredPrompterTheme());

  const handleSelectPrompterTheme = (themeId: TeleprompterThemeId) => {
    const saved = saveStoredPrompterTheme(themeId);
    setPrompterTheme(saved);
  };

  // API Key & Model State
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState<boolean>(false);
  const [quotaModalOpen, setQuotaModalOpen] = useState<boolean>(false);
  const [isQuotaExhausted, setIsQuotaExhausted] = useState<boolean>(false);
  const [settingsSheetOpen, setSettingsSheetOpen] = useState<boolean>(false);
  const [freshResetModalOpen, setFreshResetModalOpen] = useState<boolean>(false);
  const [serverConnected, setServerConnected] = useState<boolean>(false);
  const [serverHasKey, setServerHasKey] = useState<boolean>(false);
  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem('affiliate_script_lab_api_key') || '';
    } catch {
      return '';
    }
  });

  const [selectedModel, setSelectedModel] = useState<string>(() => {
    try {
      const stored = localStorage.getItem('affiliate_script_lab_model');
      const normalized = normalizePreferredModel(stored);
      if (stored && SUPPORTED_GOOGLE_MODELS.some((m) => m.id === normalized)) {
        if (normalized !== stored) {
          localStorage.setItem('affiliate_script_lab_model', normalized);
        }
        return normalized;
      }
      return GEMINI_MODEL;
    } catch {
      return GEMINI_MODEL;
    }
  });
  apiKeyRef.current = apiKey;
  selectedModelRef.current = selectedModel;

  // Check server API key status, connectivity & build version match on boot
  useEffect(() => {
    fetchApiWithFallback('/api/health', { method: 'GET' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        setServerConnected(true);
        if (data.hasApiKey && (!isMobileApp() || data.supportsVoiceOver)) {
          setServerHasKey(true);
        }
        if (
          import.meta.env.PROD &&
          !isMobileApp() &&
          typeof data.buildTimestamp === 'string' &&
          data.buildTimestamp &&
          data.buildTimestamp !== 'dev' &&
          typeof __APP_BUILD_TIMESTAMP__ === 'string' &&
          data.buildTimestamp !== __APP_BUILD_TIMESTAMP__
        ) {
          try {
            const lastReloadedId = sessionStorage.getItem(BUILD_RELOAD_GUARD_KEY);
            if (lastReloadedId !== data.buildTimestamp) {
              sessionStorage.setItem(BUILD_RELOAD_GUARD_KEY, data.buildTimestamp);
              void purgeBrowserCachesAndServiceWorkers().finally(() => {
                window.location.reload();
              });
            }
          } catch {
            // ignore storage restriction
          }
        }
      })
      .catch(() => {
        setServerConnected(false);
      });
  }, []);

  useEffect(() => {
    const onOpenFresh = () => setFreshResetModalOpen(true);
    window.addEventListener(OPEN_FRESH_RESET_MODAL_EVENT, onOpenFresh);
    return () => window.removeEventListener(OPEN_FRESH_RESET_MODAL_EVENT, onOpenFresh);
  }, []);

  useEffect(() => {
    if (STARTUP_FRESH_RESET_INFO.applied && STARTUP_FRESH_RESET_INFO.reason === 'url') {
      showToastRef.current?.('Aplikasi dibuka dalam mode fresh.', 'info');
    }
  }, []);

  // Voice Over Generator Modal State (voiceOverSettings/personalVoiceProfiles declared above)

  const [voiceOverModalState, setVoiceOverModalState] = useState<{
    isOpen: boolean;
    initialText: string;
    scriptId?: string;
    scriptTitle?: string;
    scriptNumber?: number;
    productName?: string;
    openFromAccountMenu: boolean;
  }>({
    isOpen: false,
    initialText: '',
    scriptId: undefined,
    scriptTitle: undefined,
    scriptNumber: undefined,
    productName: undefined,
    openFromAccountMenu: false,
  });

  const prepareSingleScriptAndDispatchToClipCut = React.useCallback(
    async (params: {
      script: ScriptItem;
      scriptIndex: number;
      productName: string;
      existingAudioBlob?: Blob | null;
      payloadBuilder: (
        audioBase64?: string,
        audioExt?: 'wav' | 'mp3' | 'm4a',
        srtText?: string,
        cueSegmentMap?: number[]
      ) => ReturnType<typeof buildClipCutPayloadFromRawText>;
      srtSegments?: ClipCutSegmentInput[];
      creatorProjectId?: string;
    }) => {
      if (isSendingToClipCut || batchClipCutProgress) return;
      const {
        script,
        scriptIndex,
        productName,
        existingAudioBlob,
        payloadBuilder,
        srtSegments,
        creatorProjectId,
      } = params;
      const hasAnyApiKey = Boolean(apiKey?.trim() || serverHasKey);

      let audioBlobToUse: Blob | null = existingAudioBlob ?? null;
      let usedCacheCount = existingAudioBlob ? 1 : 0;
      let cachePrecheck: Awaited<ReturnType<typeof hasFreshCachedVoiceOverForScript>> | null = null;

      try {
        cachePrecheck = await hasFreshCachedVoiceOverForScript({
          script,
          scriptIndex,
          productName,
          voiceOverSettings,
        });
      } catch {
        cachePrecheck = null;
      }

      if (!audioBlobToUse) {
        if (cachePrecheck?.cachedBlob) {
          audioBlobToUse = cachePrecheck.cachedBlob;
          usedCacheCount = 1;
        } else if ((!cachePrecheck || cachePrecheck.spokenText) && !hasAnyApiKey) {
          setApiKeyModalOpen(true);
          showToast(
            'Masukkan API Key Gemini terlebih dahulu untuk membuat Voice Over otomatis.',
            'info'
          );
          return;
        }
      }

      const controller = new AbortController();
      batchClipCutAbortRef.current = controller;
      setIsSendingToClipCut(true);
      setBatchClipCutProgress({
        phase: 'generating_vo',
        completed: 0,
        total: 1,
        currentTitle: script.title || `Skrip ${scriptIndex + 1}`,
        usedCacheCount,
      });

      try {
        let didWriteNewVoOrSrt = false;
        if (!audioBlobToUse) {
          const ensured = await ensureVoiceOverBlobForScript({
            script,
            scriptIndex,
            productName,
            voiceOverSettings,
            personalVoiceProfiles,
            apiKey,
            hasApiKey: hasAnyApiKey,
            signal: controller.signal,
          });
          audioBlobToUse = ensured.audioBlob;
          usedCacheCount = ensured.usedCache ? 1 : 0;
          if (!ensured.usedCache && ensured.audioBlob) {
            didWriteNewVoOrSrt = true;
          }
        }

        if (controller.signal.aborted) {
          const abortErr = new Error('Proses Edit Video Otomatis dibatalkan.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        let audioBase64: string | undefined;
        let audioExt: 'wav' | 'mp3' | 'm4a' | undefined;
        let srtText: string | undefined;
        let cueSegmentMap: number[] | undefined;

        if (audioBlobToUse) {
          audioBase64 = await blobToRawBase64(audioBlobToUse);
          const mime = (audioBlobToUse.type || '').toLowerCase();
          audioExt = mime.includes('mpeg') || mime.includes('mp3') ? 'mp3' : 'wav';
        }

        const initialPayload = payloadBuilder(audioBase64, audioExt, undefined, undefined);
        const canReuseCachedSrt =
          Boolean(cachePrecheck?.cachedSrtText) &&
          (!existingAudioBlob ||
            (cachePrecheck?.cachedBlob && existingAudioBlob.size === cachePrecheck.cachedBlob.size));
        let srtMethod: 'gemini_audio_align' | 'ffmpeg_silence_align' | 'client_fallback' | undefined;

        if (audioBase64 && initialPayload.script_text) {
          if (canReuseCachedSrt && cachePrecheck?.cachedSrtText) {
            srtText = cachePrecheck.cachedSrtText;
            srtMethod = cachePrecheck.cachedSrtMethod || 'ffmpeg_silence_align';
            cueSegmentMap = cachePrecheck.cachedCueSegmentMap?.length
              ? cachePrecheck.cachedCueSegmentMap
              : undefined;
          } else {
            let singleSrtPct = 56;
            setBatchClipCutProgress({
              phase: 'aligning_srt',
              completed: 0,
              total: 1,
              currentTitle: script.title || `Skrip ${scriptIndex + 1}`,
              usedCacheCount,
              percent: singleSrtPct,
              detailText: `Menyelaraskan subtitle .srt: ${script.title || `Skrip ${scriptIndex + 1}`}`,
            });
            const srtTicker = window.setInterval(() => {
              singleSrtPct = Math.min(86, singleSrtPct + 4);
              setBatchClipCutProgress((prev) =>
                prev && prev.phase === 'aligning_srt'
                  ? { ...prev, percent: singleSrtPct }
                  : prev
              );
            }, 1000);
            try {
              const aligned = await generateSrtForSingleScript({
                audioBlob: audioBlobToUse,
                audioBase64,
                audioExt,
                scriptText: initialPayload.script_text,
                segments: srtSegments,
                cacheKey: cachePrecheck?.cacheKey,
                settingsSignature: cachePrecheck?.settingsSignature,
                cacheSourceText: cachePrecheck?.spokenText || initialPayload.script_text,
                signal: controller.signal,
              });
              srtText = aligned.srtText || undefined;
              srtMethod = aligned.method;
              cueSegmentMap = aligned.cueSegmentMap.length ? aligned.cueSegmentMap : undefined;
              if (!aligned.usedSrtCache && aligned.srtText) {
                didWriteNewVoOrSrt = true;
              }
            } finally {
              window.clearInterval(srtTicker);
            }
          }
        }

        if (didWriteNewVoOrSrt) {
          setVoCacheRefreshToken((t) => t + 1);
        }

        if (controller.signal.aborted) {
          const abortErr = new Error('Proses Edit Video Otomatis dibatalkan.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        setBatchClipCutProgress({
          phase: 'uploading_clipcut',
          completed: 1,
          total: 1,
          currentTitle: script.title || `Skrip ${scriptIndex + 1}`,
          usedCacheCount,
          percent: 92,
          detailText: 'Mengirim paket VO + SRT ke Edit Video 9:16...',
        });

        const rawPayload = payloadBuilder(audioBase64, audioExt, srtText, cueSegmentMap);
        const payload = {
          ...rawPayload,
          ...(srtMethod ? { srt_method: srtMethod } : {}),
          ...(rawPayload.gagaswara_blueprint && srtMethod
            ? {
                gagaswara_blueprint: {
                  ...rawPayload.gagaswara_blueprint,
                  srt_method: srtMethod,
                },
              }
            : {}),
        };
        const res = await clipcutApi.importFromGagaswara(payload);
        setVoiceOverModalState((prev) => ({ ...prev, isOpen: false }));
        setIsFocusFlowOpen(false);

        const patternPromptToken = Date.now();
        if (appMode === 'affiliate') {
          setAffiliateStep5State({
            campaignId: res.campaign_id,
            videoId: null,
            step: 'setup',
            isSyncing: false,
            syncedFingerprint: affiliateCurrentFingerprint,
            cachedVoCount: audioBase64 ? 1 : 0,
            patternPromptToken,
          });
          setCurrentStep(5);
        } else if (appMode === 'creator' || creatorProjectId) {
          const resolvedProjId =
            creatorProjectId ||
            (payload.gagaswara_project_id?.startsWith('creator:')
              ? payload.gagaswara_project_id.slice('creator:'.length)
              : null);
          setCreatorStep5State({
            projectId: resolvedProjId,
            campaignId: res.campaign_id,
            videoId: null,
            step: 'setup',
            isSyncing: false,
            syncedFingerprint: null,
            cachedVoCount: audioBase64 ? 1 : 0,
            patternPromptToken,
          });
          if (resolvedProjId) {
            setCreatorStepJumpTarget({ projectId: resolvedProjId, step: 5, token: Date.now() });
          }
        } else {
          setAppMode(null);
          setThemedStep5View({
            campaignId: res.campaign_id,
            videoId: null,
            step: 'setup',
            modeAccent: 'affiliate',
            patternPromptToken,
          });
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || isAbortError(err)) {
          showToast('Proses Edit Video Otomatis dibatalkan.', 'info');
        } else {
          if (err?.isMissingKey) setApiKeyModalOpen(true);
          showToast(err?.message || 'Gagal menyiapkan Edit Video Otomatis.', 'error');
        }
      } finally {
        batchClipCutAbortRef.current = null;
        setBatchClipCutProgress(null);
        setIsSendingToClipCut(false);
      }
    },
    [
      affiliateCurrentFingerprint,
      apiKey,
      appMode,
      batchClipCutProgress,
      blobToRawBase64,
      isSendingToClipCut,
      personalVoiceProfiles,
      serverHasKey,
      voiceOverSettings,
    ]
  );

  const handleSendAffiliateScriptToClipCut = React.useCallback(
    (script: ScriptItem, audioBlob?: Blob | null, scriptIndex = 0) => {
      const gagaswaraProjectId = resolveAffiliateGagaswaraProjectId();
      const mappedSettings = mapAffiliateConfigToClipCutSettings(config, productBrief);
      void prepareSingleScriptAndDispatchToClipCut({
        script,
        scriptIndex,
        productName: productBrief.name?.trim() || 'Produk KataKlip',
        existingAudioBlob: audioBlob,
        payloadBuilder: (audioBase64, audioExt, srtText, cueSegmentMap) => ({
          ...buildClipCutPayloadFromAffiliateScript({
            script,
            scriptOrder: scriptIndex + 1,
            productBrief,
            config,
            audioBase64,
            audioExt,
            srtText,
            cueSegmentMap,
            gagaswaraProjectId,
            productId: activeProductIdRef.current || undefined,
            createVideoUnit: Boolean(audioBase64),
          }),
          ...mappedSettings,
        }),
        srtSegments: script.segments?.map((s) => ({
          spokenDialogue: s.spokenDialogue,
          roleLabel: s.segmentName,
          visualDirection: s.visualDirection,
          overlayText: s.overlayText,
          timeRange: s.timeRange,
        })),
      });
    },
    [config, prepareSingleScriptAndDispatchToClipCut, productBrief, resolveAffiliateGagaswaraProjectId]
  );

  const handleSendCreatorScriptToClipCut = React.useCallback(
    (script: ScriptItem, audioBlob?: Blob | null, creatorProj?: CreatorProject) => {
      const matchedIdx = creatorProj
        ? Math.max(0, creatorProj.scriptVersions.findIndex((v) => v.id === script.id))
        : 0;
      const matchedVersion = creatorProj?.scriptVersions.find((v) => v.id === script.id);
      const mappedSegments = (script.segments || []).map((seg, idx) => ({
        segmentNumber: idx + 1,
        segmentName: seg.segmentName,
        timeRange: seg.timeRange,
        narration: seg.spokenDialogue,
        visualNote: seg.visualDirection,
        overlayText: seg.overlayText || '',
        audioNote: seg.strategyNote || '',
      }));
      const version: CreatorScriptVersion = matchedVersion
        ? {
            ...matchedVersion,
            title: script.title || matchedVersion.title,
            ...(mappedSegments.length ? { segments: mappedSegments } : {}),
          }
        : {
            id: script.id || `creator_ver_${Date.now()}`,
            versionNumber: 1,
            title: script.title || 'Skrip Kreator',
            narration: script.voiceoverOnly || '',
            segments: mappedSegments,
            cta: script.segments?.[script.segments.length - 1]?.overlayText || '',
            references: [],
            accuracyNotes: {
              sourceFacts: [],
              interpretationsOrOpinions: [],
              unverifiedClaims: [],
              limitations: [],
            },
            hookOverlayText: script.hookOverlayText,
            outputMode: 'with_production_notes',
            wordCount: 0,
            estimatedDurationSeconds: 0,
            createdAt: Date.now(),
          };
      const creatorTitle =
        creatorProj?.brief?.topicAndCore?.workingTitle ||
        creatorProj?.brief?.topicAndCore?.mainTopic ||
        creatorProj?.projectName ||
        script.title ||
        'Proyek Kreator';
      const mappedSettings = creatorProj
        ? mapCreatorSettingsToClipCutSettings(creatorProj.scriptSettings, creatorProj.brief)
        : {};
      void prepareSingleScriptAndDispatchToClipCut({
        script,
        scriptIndex: matchedIdx,
        productName: creatorTitle,
        existingAudioBlob: audioBlob,
        payloadBuilder: (audioBase64, audioExt, srtText, cueSegmentMap) => ({
          ...buildClipCutPayloadFromCreatorScript({
            version,
            scriptOrder: matchedIdx + 1,
            project: creatorProj,
            audioBase64,
            audioExt,
            srtText,
            cueSegmentMap,
            gagaswaraProjectId: creatorProj ? `creator:${creatorProj.projectId}` : undefined,
            createVideoUnit: Boolean(audioBase64),
          }),
          ...mappedSettings,
        }),
        srtSegments: script.segments?.map((s) => ({
          spokenDialogue: s.spokenDialogue,
          roleLabel: s.segmentName,
          visualDirection: s.visualDirection,
          overlayText: s.overlayText,
          timeRange: s.timeRange,
        })),
        creatorProjectId: creatorProj?.projectId,
      });
    },
    [prepareSingleScriptAndDispatchToClipCut]
  );

  const handleCancelBatchClipCut = React.useCallback(() => {
    batchClipCutAbortRef.current?.abort();
  }, []);

  const handleSendVoiceOverModalToClipCut = React.useCallback(
    (voPayload: { text: string; title?: string; productName?: string; audioBlob?: Blob | null }) => {
      const gagaswaraProjectId = resolveAffiliateGagaswaraProjectId();
      const matchedIdx = voiceOverModalState.scriptId
        ? scripts.findIndex((s) => s.id === voiceOverModalState.scriptId)
        : -1;
      const matchedScript = matchedIdx >= 0 ? scripts[matchedIdx] : null;
      if (matchedScript && matchedScript.segments && matchedScript.segments.length > 0 && appMode === 'affiliate') {
        const mappedSettings = mapAffiliateConfigToClipCutSettings(config, productBrief);
        const scriptWithVo: ScriptItem = {
          ...matchedScript,
          voiceoverOnly: voPayload.text || matchedScript.voiceoverOnly,
        };
        void prepareSingleScriptAndDispatchToClipCut({
          script: scriptWithVo,
          scriptIndex: matchedIdx,
          productName: voPayload.productName || productBrief.name || matchedScript.title || 'Produk KataKlip',
          existingAudioBlob: voPayload.audioBlob,
          payloadBuilder: (audioBase64, audioExt, srtText, cueSegmentMap) => ({
            ...buildClipCutPayloadFromAffiliateScript({
              script: scriptWithVo,
              scriptOrder: matchedIdx + 1,
              productBrief,
              config,
              audioBase64,
              audioExt,
              srtText,
              cueSegmentMap,
              gagaswaraProjectId,
              productId: activeProductIdRef.current || undefined,
              createVideoUnit: Boolean(audioBase64),
            }),
            ...mappedSettings,
          }),
          srtSegments: matchedScript.segments.map((s) => ({
            spokenDialogue: s.spokenDialogue,
            roleLabel: s.segmentName,
            visualDirection: s.visualDirection,
            overlayText: s.overlayText,
            timeRange: s.timeRange,
          })),
        });
        return;
      }

      const synthScript: ScriptItem = {
        id: `vo_modal_${Date.now()}`,
        title: voPayload.title || 'Voice Over KataKlip',
        hookType: 'Voice Over',
        angle: 'Voice Over',
        persona: '',
        differentiator: '',
        triggers: [],
        estimatedDurationSeconds: 30,
        spokenWordCount: 0,
        durationStatus: 'ok',
        voiceoverOnly: voPayload.text,
        segments: [],
        qualityChecklist: [],
        warnings: [],
      };
      void prepareSingleScriptAndDispatchToClipCut({
        script: synthScript,
        scriptIndex: 0,
        productName: voPayload.productName || productBrief.name || voPayload.title || 'Produk KataKlip',
        existingAudioBlob: voPayload.audioBlob,
        payloadBuilder: (audioBase64, audioExt, srtText) =>
          buildClipCutPayloadFromRawText({
            title: voPayload.title || 'Voice Over KataKlip',
            text: voPayload.text,
            productName: voPayload.productName || productBrief.name || voPayload.title,
            productCategory: productBrief.category || undefined,
            audioBase64,
            audioExt,
            srtText,
            gagaswaraProjectId,
            sourceOrigin: appMode === 'creator' ? 'gagaswara_creator' : 'gagaswara_affiliate',
            createVideoUnit: Boolean(audioBase64),
          }),
      });
    },
    [
      appMode,
      config,
      prepareSingleScriptAndDispatchToClipCut,
      productBrief,
      resolveAffiliateGagaswaraProjectId,
      scripts,
      voiceOverModalState.scriptId,
    ]
  );

  const handleBatchExportAffiliateToClipCut = React.useCallback(async () => {
    if (isSendingToClipCut || batchClipCutProgress || scripts.length === 0) return;
    const prodTitle = productBrief.name?.trim() || 'Produk KataKlip';
    const hasAnyApiKey = Boolean(apiKey?.trim() || serverHasKey);
    if (!hasAnyApiKey) {
      let needsGeneration = false;
      for (let i = 0; i < scripts.length; i++) {
        try {
          const check = await hasFreshCachedVoiceOverForScript({
            script: scripts[i],
            scriptIndex: i,
            productName: prodTitle,
            voiceOverSettings,
          });
          if (check.spokenText && !check.cachedBlob) {
            needsGeneration = true;
            break;
          }
        } catch {
          needsGeneration = true;
          break;
        }
      }
      if (needsGeneration) {
        setApiKeyModalOpen(true);
        showToast('Masukkan API Key Gemini terlebih dahulu untuk membuat Voice Over massal.', 'info');
        return;
      }
    }

    const controller = new AbortController();
    batchClipCutAbortRef.current = controller;
    setIsSendingToClipCut(true);
    setBatchVoIssues(null);
    setBatchClipCutProgress({
      phase: 'generating_vo',
      completed: 0,
      total: scripts.length,
      currentTitle: scripts[0]?.title || 'Skrip 1',
      usedCacheCount: 0,
      readyCount: 0,
      failedCount: 0,
    });

    try {
      const daftarBukti = [
        ...(productBrief.features || []),
        ...(productBrief.benefits || []),
        ...(productBrief.verifiedFacts || []),
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .slice(0, 12);
      const mappedSettings = mapAffiliateConfigToClipCutSettings(config, productBrief);
      const gagaswaraProjectId = resolveAffiliateGagaswaraProjectId();
      const fingerprint = buildGagaswaraSyncFingerprint({
        gagaswaraProjectId,
        campaignTitle: prodTitle,
        scripts,
        voiceOverSettings,
        platformTarget: mappedSettings.platform_target,
        ritmeEditing: mappedSettings.ritme_editing,
        gayaEdit: mappedSettings.gaya_edit,
        ctaJenis: mappedSettings.cta_jenis,
      });
      const wMetaBatch = activeWaveMetaRef.current;
      const res = await runBatchVoiceOverAndSrtForClipCut({
        gagaswaraProjectId,
        ...(activeProductIdRef.current ? { productId: activeProductIdRef.current } : {}),
        ...(wMetaBatch.projectId ? { projectId: wMetaBatch.projectId } : {}),
        ...(wMetaBatch.projectName ? { projectName: wMetaBatch.projectName } : {}),
        ...(wMetaBatch.waveId ? { waveId: wMetaBatch.waveId } : {}),
        ...(wMetaBatch.waveNumber ? { waveNumber: wMetaBatch.waveNumber } : {}),
        ...(wMetaBatch.waveCode ? { waveCode: wMetaBatch.waveCode } : {}),
        sourceOrigin: 'gagaswara_affiliate',
        campaignTitle: prodTitle,
        productName: prodTitle,
        productCategory: productBrief.category?.trim() || undefined,
        daftarBukti,
        platformTarget: mappedSettings.platform_target,
        ritmeEditing: mappedSettings.ritme_editing,
        gayaEdit: mappedSettings.gaya_edit,
        ctaJenis: mappedSettings.cta_jenis,
        preset: mappedSettings.preset,
        scripts,
        voiceOverSettings,
        personalVoiceProfiles,
        apiKey,
        replaceUnconsumed: true,
        signal: controller.signal,
        onProgress: (p) => setBatchClipCutProgress(p),
      });

      if (wMetaBatch.waveId && res.campaign_id) {
        void linkWaveToCampaign(wMetaBatch.waveId, res.campaign_id, {
          voReady: res.imported_count,
          videoPlanned: res.imported_count,
        }).then(() => refreshHierarchySnapshot());
      }

      setBatchVoIssues(null);
      setVoCacheRefreshToken((t) => t + 1);
      setVoiceOverModalState((prev) => ({ ...prev, isOpen: false }));
      setIsFocusFlowOpen(false);
      setAffiliateStep5State({
        campaignId: res.campaign_id,
        videoId: null,
        step: 'setup',
        isSyncing: false,
        syncedFingerprint: fingerprint,
        cachedVoCount: res.imported_count,
        patternPromptToken: Date.now(),
      });
      setCurrentStep(5);
    } catch (err: any) {
      if (err?.name === 'AbortError' || isAbortError(err)) {
        showToast('Proses pembuatan VO + SRT massal dibatalkan.', 'info');
      } else if (err instanceof BatchVoiceOverPartialError) {
        if (err.isMissingKey) setApiKeyModalOpen(true);
        setVoCacheRefreshToken((t) => t + 1);
        setBatchVoIssues({
          scope: 'affiliate',
          projectKey: resolveAffiliateGagaswaraProjectId(),
          readyCount: err.readyCount,
          total: err.total,
          failedItems: err.failedItems,
          itemsStatus: err.itemsStatus,
        });
        showToast(err.message, 'error');
      } else {
        if (err?.isMissingKey) setApiKeyModalOpen(true);
        showToast(err?.message || 'Gagal membuat paket VO + SRT massal.', 'error');
      }
    } finally {
      batchClipCutAbortRef.current = null;
      setBatchClipCutProgress(null);
      setIsSendingToClipCut(false);
    }
  }, [
    apiKey,
    batchClipCutProgress,
    config,
    isSendingToClipCut,
    personalVoiceProfiles,
    productBrief.benefits,
    productBrief.category,
    productBrief.features,
    productBrief.name,
    productBrief.verifiedFacts,
    resolveAffiliateGagaswaraProjectId,
    scripts,
    serverHasKey,
    voiceOverSettings,
  ]);

  const handleBatchExportCreatorToClipCut = React.useCallback(
    async (creatorProj: CreatorProject) => {
      if (isSendingToClipCut || batchClipCutProgress) return;
      if (!creatorProj.scriptVersions.length) return;

      const items = creatorProj.scriptVersions.map((ver) =>
        creatorScriptVersionToScriptItem(ver, creatorProj)
      );
      const title =
        creatorProj.brief?.topicAndCore?.workingTitle ||
        creatorProj.brief?.topicAndCore?.mainTopic ||
        creatorProj.projectName ||
        'Proyek Kreator';
      const hasAnyApiKey = Boolean(apiKey?.trim() || serverHasKey);
      if (!hasAnyApiKey) {
        let needsGeneration = false;
        for (let i = 0; i < items.length; i++) {
          try {
            const check = await hasFreshCachedVoiceOverForScript({
              script: items[i],
              scriptIndex: i,
              productName: title,
              voiceOverSettings,
            });
            if (check.spokenText && !check.cachedBlob) {
              needsGeneration = true;
              break;
            }
          } catch {
            needsGeneration = true;
            break;
          }
        }
        if (needsGeneration) {
          setApiKeyModalOpen(true);
          showToast('Masukkan API Key Gemini terlebih dahulu untuk membuat Voice Over.', 'info');
          return;
        }
      }

      const controller = new AbortController();
      batchClipCutAbortRef.current = controller;
      setIsSendingToClipCut(true);
      setBatchVoIssues(null);
      setBatchClipCutProgress({
        phase: 'generating_vo',
        completed: 0,
        total: items.length,
        currentTitle: items[0]?.title || 'Skrip Kreator',
        usedCacheCount: 0,
        readyCount: 0,
        failedCount: 0,
      });

      try {
        const creatorCategory = creatorProj.brief?.categoryAndNiche?.category?.trim() || undefined;
        const creatorPoints = Array.isArray(creatorProj.brief?.keyPoints?.points)
          ? creatorProj.brief.keyPoints.points.map((p) => String(p || '').trim()).filter(Boolean).slice(0, 12)
          : [];
        const mappedSettings = mapCreatorSettingsToClipCutSettings(
          creatorProj.scriptSettings,
          creatorProj.brief
        );
        const gagaswaraProjectId = `creator:${creatorProj.projectId}`;
        const fingerprint = buildGagaswaraSyncFingerprint({
          gagaswaraProjectId,
          campaignTitle: title,
          scripts: items,
          voiceOverSettings,
          platformTarget: mappedSettings.platform_target,
          ritmeEditing: mappedSettings.ritme_editing,
          gayaEdit: mappedSettings.gaya_edit,
          ctaJenis: mappedSettings.cta_jenis,
        });
        const res = await runBatchVoiceOverAndSrtForClipCut({
          gagaswaraProjectId,
          projectId: creatorProj.projectId,
          projectName: creatorProj.projectName || title,
          sourceOrigin: 'gagaswara_creator',
          campaignTitle: title,
          productName: title,
          productCategory: creatorCategory,
          daftarBukti: creatorPoints,
          platformTarget: mappedSettings.platform_target,
          ritmeEditing: mappedSettings.ritme_editing,
          gayaEdit: mappedSettings.gaya_edit,
          ctaJenis: mappedSettings.cta_jenis,
          preset: mappedSettings.preset,
          scripts: items,
          voiceOverSettings,
          personalVoiceProfiles,
          apiKey,
          replaceUnconsumed: true,
          signal: controller.signal,
          onProgress: (p) => setBatchClipCutProgress(p),
        });

        setBatchVoIssues(null);
        setVoCacheRefreshToken((t) => t + 1);
        setVoiceOverModalState((prev) => ({ ...prev, isOpen: false }));
        setIsFocusFlowOpen(false);
        const nowToken = Date.now();
        setCreatorStep5State({
          projectId: creatorProj.projectId,
          campaignId: res.campaign_id,
          videoId: null,
          step: 'setup',
          isSyncing: false,
          syncedFingerprint: fingerprint,
          cachedVoCount: res.imported_count,
          patternPromptToken: nowToken,
        });
        setCreatorStepJumpTarget({
          projectId: creatorProj.projectId,
          step: 5,
          token: nowToken,
        });
      } catch (err: any) {
        if (err?.name === 'AbortError' || isAbortError(err)) {
          showToast('Proses pembuatan VO + SRT dibatalkan.', 'info');
        } else if (err instanceof BatchVoiceOverPartialError) {
          if (err.isMissingKey) setApiKeyModalOpen(true);
          setVoCacheRefreshToken((t) => t + 1);
          setBatchVoIssues({
            scope: 'creator',
            projectKey: creatorProj.projectId,
            readyCount: err.readyCount,
            total: err.total,
            failedItems: err.failedItems,
            itemsStatus: err.itemsStatus,
          });
          showToast(err.message, 'error');
        } else {
          if (err?.isMissingKey) setApiKeyModalOpen(true);
          showToast(err?.message || 'Gagal mengirim paket ke Edit Video.', 'error');
        }
      } finally {
        batchClipCutAbortRef.current = null;
        setBatchClipCutProgress(null);
        setIsSendingToClipCut(false);
      }
    },
    [
      apiKey,
      batchClipCutProgress,
      isSendingToClipCut,
      personalVoiceProfiles,
      serverHasKey,
      voiceOverSettings,
    ]
  );

  useEffect(() => {
    let cancelled = false;
    if (scripts.length === 0) {
      setAffiliateStage4Readiness({ voReadyCount: 0, srtReadyCount: 0 });
      return;
    }
    const prodTitle = productBrief.name?.trim() || 'Produk KataKlip';
    void inspectStage4BatchReadiness({
      scripts,
      productName: prodTitle,
      voiceOverSettings,
    })
      .then((res) => {
        if (!cancelled) {
          setAffiliateStage4Readiness({
            voReadyCount: res.voReadyCount,
            srtReadyCount: res.srtReadyCount,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAffiliateStage4Readiness({ voReadyCount: 0, srtReadyCount: 0 });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [scripts, productBrief.name, voiceOverSettings, voCacheRefreshToken]);

  const handleBatchGenerateAffiliateVoStage4 = React.useCallback(
    async (options?: { forceRegenerate?: boolean }) => {
      if (isSendingToClipCut || isGeneratingStage4Vo || batchClipCutProgress || scripts.length === 0) {
        return;
      }
      const forceRegenerate = Boolean(options?.forceRegenerate);
      const prodTitle = productBrief.name?.trim() || 'Produk KataKlip';
      const hasAnyApiKey = Boolean(apiKey?.trim() || serverHasKey);
      if (!hasAnyApiKey) {
        let needsGeneration = forceRegenerate;
        if (!needsGeneration) {
          for (let i = 0; i < scripts.length; i++) {
            try {
              const check = await hasFreshCachedVoiceOverForScript({
                script: scripts[i],
                scriptIndex: i,
                productName: prodTitle,
                voiceOverSettings,
              });
              if (check.spokenText && !check.cachedBlob) {
                needsGeneration = true;
                break;
              }
            } catch {
              needsGeneration = true;
              break;
            }
          }
        }
        if (needsGeneration) {
          setApiKeyModalOpen(true);
          showToast(
            'Masukkan API Key Gemini terlebih dahulu untuk membuat Voice Over & SRT.',
            'info'
          );
          return;
        }
      }

      const controller = new AbortController();
      batchClipCutAbortRef.current = controller;
      setIsGeneratingStage4Vo(true);
      setBatchVoIssues(null);
      setBatchClipCutProgress({
        phase: 'generating_vo',
        completed: 0,
        total: scripts.length,
        currentTitle: scripts[0]?.title || 'Skrip 1',
        usedCacheCount: 0,
        readyCount: 0,
        failedCount: 0,
      });

      try {
        const res = await runBatchVoiceOverAndSrtOnly({
          sourceOrigin: 'gagaswara_affiliate',
          productName: prodTitle,
          ...(activeWaveMetaRef.current.waveId ? { waveId: activeWaveMetaRef.current.waveId } : {}),
          scripts,
          voiceOverSettings,
          personalVoiceProfiles,
          apiKey,
          forceRegenerate,
          signal: controller.signal,
          onProgress: (p) => setBatchClipCutProgress(p),
        });

        setVoCacheRefreshToken((t) => t + 1);
        setBatchVoIssues(null);
        showToast(
          res.total > 1
            ? `${res.total} voice over & SRT siap diunduh di Tahap 4!`
            : 'Voice over & SRT siap diunduh di Tahap 4!',
          'success'
        );
      } catch (err: any) {
        if (err?.name === 'AbortError' || isAbortError(err)) {
          showToast('Pembuatan VO & SRT dibatalkan.', 'info');
        } else if (err instanceof BatchVoiceOverPartialError) {
          if (err.isMissingKey) setApiKeyModalOpen(true);
          setVoCacheRefreshToken((t) => t + 1);
          setBatchVoIssues({
            scope: 'affiliate',
            projectKey: resolveAffiliateGagaswaraProjectId(),
            readyCount: err.readyCount,
            total: err.total,
            failedItems: err.failedItems,
            itemsStatus: err.itemsStatus,
            mode: 'stage4_only',
          });
          showToast(err.message, 'error');
        } else {
          if (err?.isMissingKey) setApiKeyModalOpen(true);
          showToast(err?.message || 'Gagal membuat Voice Over & SRT.', 'error');
        }
      } finally {
        batchClipCutAbortRef.current = null;
        setBatchClipCutProgress(null);
        setIsGeneratingStage4Vo(false);
      }
    },
    [
      apiKey,
      batchClipCutProgress,
      isGeneratingStage4Vo,
      isSendingToClipCut,
      personalVoiceProfiles,
      productBrief.name,
      resolveAffiliateGagaswaraProjectId,
      scripts,
      serverHasKey,
      voiceOverSettings,
    ]
  );

  const handleBatchGenerateCreatorVoStage4 = React.useCallback(
    async (creatorProj: CreatorProject, options?: { forceRegenerate?: boolean }) => {
      if (isSendingToClipCut || isGeneratingStage4Vo || batchClipCutProgress) return;
      if (!creatorProj.scriptVersions.length) return;

      const forceRegenerate = Boolean(options?.forceRegenerate);
      const items = creatorProj.scriptVersions.map((ver) =>
        creatorScriptVersionToScriptItem(ver, creatorProj)
      );
      const title =
        creatorProj.brief?.topicAndCore?.workingTitle ||
        creatorProj.brief?.topicAndCore?.mainTopic ||
        creatorProj.projectName ||
        'Proyek Kreator';
      const hasAnyApiKey = Boolean(apiKey?.trim() || serverHasKey);
      if (!hasAnyApiKey) {
        let needsGeneration = forceRegenerate;
        if (!needsGeneration) {
          for (let i = 0; i < items.length; i++) {
            try {
              const check = await hasFreshCachedVoiceOverForScript({
                script: items[i],
                scriptIndex: i,
                productName: title,
                voiceOverSettings,
              });
              if (check.spokenText && !check.cachedBlob) {
                needsGeneration = true;
                break;
              }
            } catch {
              needsGeneration = true;
              break;
            }
          }
        }
        if (needsGeneration) {
          setApiKeyModalOpen(true);
          showToast(
            'Masukkan API Key Gemini terlebih dahulu untuk membuat Voice Over & SRT.',
            'info'
          );
          return;
        }
      }

      const controller = new AbortController();
      batchClipCutAbortRef.current = controller;
      setIsGeneratingStage4Vo(true);
      setBatchVoIssues(null);
      setBatchClipCutProgress({
        phase: 'generating_vo',
        completed: 0,
        total: items.length,
        currentTitle: items[0]?.title || 'Skrip Kreator',
        usedCacheCount: 0,
        readyCount: 0,
        failedCount: 0,
      });

      try {
        const res = await runBatchVoiceOverAndSrtOnly({
          sourceOrigin: 'gagaswara_creator',
          productName: title,
          scripts: items,
          voiceOverSettings,
          personalVoiceProfiles,
          apiKey,
          forceRegenerate,
          signal: controller.signal,
          onProgress: (p) => setBatchClipCutProgress(p),
        });

        setVoCacheRefreshToken((t) => t + 1);
        setBatchVoIssues(null);
        showToast(
          res.total > 1
            ? `${res.total} voice over & SRT siap diunduh di Tahap 4!`
            : 'Voice over & SRT siap diunduh di Tahap 4!',
          'success'
        );
      } catch (err: any) {
        if (err?.name === 'AbortError' || isAbortError(err)) {
          showToast('Pembuatan VO & SRT dibatalkan.', 'info');
        } else if (err instanceof BatchVoiceOverPartialError) {
          if (err.isMissingKey) setApiKeyModalOpen(true);
          setVoCacheRefreshToken((t) => t + 1);
          setBatchVoIssues({
            scope: 'creator',
            projectKey: creatorProj.projectId,
            readyCount: err.readyCount,
            total: err.total,
            failedItems: err.failedItems,
            itemsStatus: err.itemsStatus,
            mode: 'stage4_only',
          });
          showToast(err.message, 'error');
        } else {
          if (err?.isMissingKey) setApiKeyModalOpen(true);
          showToast(err?.message || 'Gagal membuat Voice Over & SRT.', 'error');
        }
      } finally {
        batchClipCutAbortRef.current = null;
        setBatchClipCutProgress(null);
        setIsGeneratingStage4Vo(false);
      }
    },
    [
      apiKey,
      batchClipCutProgress,
      isGeneratingStage4Vo,
      isSendingToClipCut,
      personalVoiceProfiles,
      serverHasKey,
      voiceOverSettings,
    ]
  );

  const handleDownloadAllAffiliateStage4 = React.useCallback(async () => {
    if (isDownloadingStage4Zip || scripts.length === 0) return;
    setIsDownloadingStage4Zip(true);
    setStage4DownloadProgress('Menyiapkan paket ZIP...');
    try {
      const result = await downloadStage4BundleZip({
        scripts,
        productName: productBrief.name?.trim() || 'Produk KataKlip',
        isCreatorMode: false,
        voiceOverSettings,
        onProgress: (_done, _total, label) => setStage4DownloadProgress(label),
      });
      if (result.saved) {
        showToast(
          `Paket "${result.filename}" diunduh (${result.audioCount} audio, ${result.srtCount} SRT, ${result.txtCount} TXT).`,
          'success'
        );
      } else {
        showToast('Gagal menyimpan file ZIP ke perangkat.', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Gagal membuat file ZIP Tahap 4.', 'error');
    } finally {
      setIsDownloadingStage4Zip(false);
      setStage4DownloadProgress(null);
    }
  }, [isDownloadingStage4Zip, productBrief.name, scripts, voiceOverSettings]);

  const handleDownloadAllCreatorStage4 = React.useCallback(
    async (creatorProj: CreatorProject) => {
      if (isDownloadingStage4Zip || !creatorProj.scriptVersions.length) return;
      const items = creatorProj.scriptVersions.map((ver) =>
        creatorScriptVersionToScriptItem(ver, creatorProj)
      );
      const title =
        creatorProj.brief?.topicAndCore?.workingTitle ||
        creatorProj.brief?.topicAndCore?.mainTopic ||
        creatorProj.projectName ||
        'Proyek Kreator';
      setIsDownloadingStage4Zip(true);
      setStage4DownloadProgress('Menyiapkan paket ZIP...');
      try {
        const result = await downloadStage4BundleZip({
          scripts: items,
          productName: title,
          isCreatorMode: true,
          voiceOverSettings,
          onProgress: (_done, _total, label) => setStage4DownloadProgress(label),
        });
        if (result.saved) {
          showToast(
            `Paket "${result.filename}" diunduh (${result.audioCount} audio, ${result.srtCount} SRT, ${result.txtCount} TXT).`,
            'success'
          );
        } else {
          showToast('Gagal menyimpan file ZIP ke perangkat.', 'error');
        }
      } catch (err: any) {
        showToast(err?.message || 'Gagal membuat file ZIP Tahap 4.', 'error');
      } finally {
        setIsDownloadingStage4Zip(false);
        setStage4DownloadProgress(null);
      }
    },
    [isDownloadingStage4Zip, voiceOverSettings]
  );

  const handleUpdateVoiceOverSettings = (next: VoiceOverSettings) => {
    voiceOverSettingsRef.current = next;
    setVoiceOverSettings(next);
    saveLocalVoiceSettings(next);
    syncWorkspaceToCloudIfEligible({
      voiceOverSettings: next,
      preferredModel: selectedModelRef.current,
    });
  };

  const handleSavePersonalVoiceProfile = (profile: PersonalVoiceProfile) => {
    const filtered = personalVoiceProfilesRef.current.filter((p) => p.id !== profile.id);
    const updated = [profile, ...filtered].slice(0, 10);
    personalVoiceProfilesRef.current = updated;
    setPersonalVoiceProfiles(updated);
    saveLocalVoiceProfiles(updated);
    syncWorkspaceToCloudIfEligible({
      profiles: updated,
      voiceOverSettings: voiceOverSettingsRef.current,
    });
  };

  const handleDeletePersonalVoiceProfile = (profileId: string) => {
    const updated = personalVoiceProfilesRef.current.filter((p) => p.id !== profileId);
    personalVoiceProfilesRef.current = updated;
    setPersonalVoiceProfiles(updated);
    saveLocalVoiceProfiles(updated);

    const prevSettings = voiceOverSettingsRef.current;
    const nextSettings: VoiceOverSettings =
      prevSettings.selectedPersonalProfileId === profileId || updated.length === 0
        ? {
            ...prevSettings,
            selectedPersonalProfileId:
              prevSettings.selectedPersonalProfileId === profileId
                ? updated[0]?.id || null
                : prevSettings.selectedPersonalProfileId,
            voiceMode: updated.length > 0 ? prevSettings.voiceMode : 'preset',
            style:
              updated.length === 0 && prevSettings.style === 'personal_signature'
                ? 'review_jujur_ekspresif'
                : prevSettings.style,
          }
        : prevSettings;

    if (nextSettings !== prevSettings) {
      voiceOverSettingsRef.current = nextSettings;
      setVoiceOverSettings(nextSettings);
      saveLocalVoiceSettings(nextSettings);
    }
    syncWorkspaceToCloudIfEligible({
      profiles: updated,
      voiceOverSettings: nextSettings,
    });
    showToast('Profil suara berhasil dihapus.', 'info');
  };

  const handleSaveApiKey = async (newKey: string, model?: string): Promise<boolean> => {
    const keys = parseApiKeys(newKey);
    const cleaned = keys.map(cleanSingleKey).filter(Boolean).join('\n');
    setApiKey(cleaned);
    setIsQuotaExhausted(false);
    try {
      localStorage.setItem('affiliate_script_lab_api_key', cleaned);
    } catch {
      // ignore storage errors
    }
    if (model) {
      setSelectedModel(model);
      try {
        localStorage.setItem('affiliate_script_lab_model', model);
      } catch {
        // ignore storage errors
      }
    }
    syncWorkspaceToCloudIfEligible({
      apiKey: cleaned,
      preferredModel: model || selectedModelRef.current,
    });
    showToast('API Key & Model Google berhasil disimpan!', 'success');
    return true;
  };

  const handleDeleteApiKey = async (): Promise<void> => {
    setApiKey('');
    try {
      localStorage.removeItem('affiliate_script_lab_api_key');
    } catch {
      // ignore storage errors
    }
    syncWorkspaceToCloudIfEligible({ apiKey: '' });
    showToast('API Key dihapus.', 'info');
  };

  // Modals & Feedback
  const [isHistoryDrawerOpen, setIsHistoryDrawerOpen] = useState<boolean>(false);
  const [hasActivatedHistoryDrawer, setHasActivatedHistoryDrawer] = useState<boolean>(false);
  useEffect(() => {
    if (isHistoryDrawerOpen) {
      setHasActivatedHistoryDrawer(true);
    }
  }, [isHistoryDrawerOpen]);
  const openGlobalProjectHub = React.useCallback(() => {
    setHasActivatedHistoryDrawer(true);
    setIsHistoryDrawerOpen(true);
  }, []);
  const [creatorHistoryJumpToken] = useState<number>(0);
  const [resetConfirmOpen, setResetConfirmOpen] = useState<boolean>(false);
  const [teleprompterState, setTeleprompterState] = useState<{
    isOpen: boolean;
    initialConceptIndex: number;
    openToken: number;
  }>({
    isOpen: false,
    initialConceptIndex: -1,
    openToken: 0,
  });

  const handleOpenSingleTeleprompter = React.useCallback((_script: ScriptItem, index: number) => {
    setCreatorPrompterOverride(null);
    setFloatingPrompterState((prev) => ({ ...prev, isOpen: false, conceptIndex: -1 }));
    stopAndroidFloatingPrompter();
    setTeleprompterState((prev) => ({
      isOpen: true,
      initialConceptIndex: index,
      openToken: prev.openToken + 1,
    }));
  }, []);

  // Listener saat user klik tombol Full di Floating Teleprompter native Android
  useEffect(() => {
    (window as any).__openFullPrompterFromNative = () => {
      setFloatingPrompterState((prev) => ({ ...prev, isOpen: false, conceptIndex: -1 }));
      stopAndroidFloatingPrompter();
      setTeleprompterState((prev) => ({
        isOpen: true,
        initialConceptIndex: -1,
        openToken: prev.openToken + 1,
      }));
    };
    return () => {
      delete (window as any).__openFullPrompterFromNative;
    };
  }, []);

  // State untuk Teleprompter Melayang (Floating Widget) & Dialog Izin/APK Android
  const [floatingPrompterState, setFloatingPrompterState] = useState<{
    isOpen: boolean;
    conceptIndex: number;
    openToken: number;
  }>({
    isOpen: false,
    conceptIndex: -1,
    openToken: 0,
  });

  const [androidOverlayModalOpen, setAndroidOverlayModalOpen] = useState<boolean>(false);
  const [overlayPermissionModalOpen, setOverlayPermissionModalOpen] = useState<boolean>(false);
  const [pendingFloatingData, setPendingFloatingData] = useState<{
    conceptIndex?: number;
    script?: ScriptItem;
  } | null>(null);

  const isAndroidBridge = typeof window !== 'undefined' && Boolean((window as any).AndroidFloatingBridge);

  const checkAndroidOverlayPermission = (): boolean => {
    if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge?.checkOverlayPermission) {
      try {
        return Boolean((window as any).AndroidFloatingBridge.checkOverlayPermission());
      } catch {
        return false;
      }
    }
    return false;
  };

  const [hasAndroidOverlayPerm, setHasAndroidOverlayPerm] = useState<boolean>(() => {
    return checkAndroidOverlayPermission();
  });

  const handleRequestOverlayPermission = () => {
    if (typeof window !== 'undefined' && (window as any).AndroidFloatingBridge?.requestOverlayPermission) {
      try {
        (window as any).AndroidFloatingBridge.requestOverlayPermission();
      } catch (e) {
        console.warn('Failed to call requestOverlayPermission:', e);
      }
    }
  };

  const doLaunchNativeFloatingPrompter = (conceptIndex?: number, scriptItem?: ScriptItem) => {
    const activeScriptsList = creatorPrompterOverride?.scripts || scripts;
    const activeBrief = creatorPrompterOverride?.productBrief || productBrief;
    const productKeywords = extractProductKeywords(activeBrief?.name);
    const savedConfig = loadAndroidPrompterConfig();
    const themeKey = savedConfig.themeId as TeleprompterThemeId | undefined;
    const effectiveTheme = (themeKey && TELEPROMPTER_THEMES[themeKey]) || prompterTheme;

    if (conceptIndex !== undefined && conceptIndex >= 0) {
      const targetScript = activeScriptsList[conceptIndex] || scriptItem;
      if (!targetScript) return;
      const targetConcept = buildPrompterConcept(targetScript, conceptIndex + 1, productKeywords);
      launchAndroidFloatingPrompter(
        `=== ${targetConcept.title} ===\n\n` +
          targetConcept.lines.map((l) => l.tokens.map((t) => t.text).join(' ')).join('\n'),
        {
          ...savedConfig,
          themeId: effectiveTheme.id,
          backgroundColorHex: effectiveTheme.backgroundColor,
          highlightColorHex: effectiveTheme.highlightColor,
        },
        [targetConcept]
      );
    } else {
      const allConcepts = activeScriptsList.map((s, idx) => buildPrompterConcept(s, idx + 1, productKeywords));
      if (allConcepts.length > 0) {
        launchAndroidFloatingPrompter(
          allConcepts
            .map((c) => `=== ${c.title} ===\n\n` + c.lines.map((l) => l.tokens.map((t) => t.text).join(' ')).join('\n'))
            .join('\n\n---\n\n'),
          {
            ...savedConfig,
            themeId: effectiveTheme.id,
            backgroundColorHex: effectiveTheme.backgroundColor,
            highlightColorHex: effectiveTheme.highlightColor,
          },
          allConcepts
        );
      }
    }
  };

  const doLaunchWebFloatingPrompter = (conceptIndex?: number) => {
    setFloatingPrompterState((prev) => ({
      isOpen: true,
      conceptIndex: conceptIndex !== undefined ? conceptIndex : -1,
      openToken: prev.openToken + 1,
    }));
  };

  const handleTriggerFloatingPrompter = (conceptIndex?: number, scriptItem?: ScriptItem) => {
    // Tutup mode teleprompter modal jika sedang terbuka
    setTeleprompterState((prev) => ({ ...prev, isOpen: false, initialConceptIndex: -1 }));

    if (isAndroidBridge) {
      const hasPerm = checkAndroidOverlayPermission();
      setHasAndroidOverlayPerm(hasPerm);
      if (!hasPerm) {
        // Alur otomatisasi: jika izin belum ada, munculkan dialog panduan dan tombol redirect ke pengaturan Android
        setPendingFloatingData({ conceptIndex, script: scriptItem });
        setOverlayPermissionModalOpen(true);
        return;
      }
      // Izin sudah aktif: langsung jalankan floating prompter native
      const savedNativeConfig = loadAndroidPrompterConfig();
      if (savedNativeConfig.textFormat === 'keywords' || savedNativeConfig.textFormat === 'intonation') {
        const activeList = creatorPrompterOverride?.scripts || scripts;
        const target =
          conceptIndex !== undefined && conceptIndex >= 0
            ? [activeList[conceptIndex] || scriptItem].filter((x): x is ScriptItem => Boolean(x))
            : undefined;
        void handleEnsureTeleprompterFormat(target);
      }
      doLaunchNativeFloatingPrompter(conceptIndex, scriptItem);
      return;
    }

    // Alur Web: langsung buka widget FloatingTeleprompter tanpa paksa modal izin Android
    doLaunchWebFloatingPrompter(conceptIndex);
  };

  const handleTriggerFloatingPrompterRef = React.useRef(handleTriggerFloatingPrompter);
  handleTriggerFloatingPrompterRef.current = handleTriggerFloatingPrompter;

  // Deteksi otomatis saat pengguna kembali ke aplikasi setelah mengaktifkan izin di Pengaturan Android
  useEffect(() => {
    const handleCheckPermOnResume = () => {
      if (isAndroidBridge) {
        const perm = checkAndroidOverlayPermission();
        setHasAndroidOverlayPerm(perm);
        if (perm && overlayPermissionModalOpen) {
          setOverlayPermissionModalOpen(false);
          doLaunchNativeFloatingPrompter(pendingFloatingData?.conceptIndex, pendingFloatingData?.script);
          setPendingFloatingData(null);
          showToast('Izin melayang aktif! Teleprompter siap.', 'success');
        }
      }
    };

    window.addEventListener('focus', handleCheckPermOnResume);
    const handleVisChange = () => {
      if (document.visibilityState === 'visible') {
        handleCheckPermOnResume();
      }
    };
    document.addEventListener('visibilitychange', handleVisChange);

    return () => {
      window.removeEventListener('focus', handleCheckPermOnResume);
      document.removeEventListener('visibilitychange', handleVisChange);
    };
  }, [isAndroidBridge, overlayPermissionModalOpen, pendingFloatingData, scripts, creatorPrompterOverride, productBrief, prompterTheme]);

  const [manualCopy, setManualCopy] = useState<{ isOpen: boolean; text: string; title: string }>({
    isOpen: false,
    text: '',
    title: '',
  });
  const [toastMessage, setToastMessage] = useState<{
    text: string;
    type: 'success' | 'error' | 'info';
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [conflictsFound, setConflictsFound] = useState<string[]>([]);
  const [extractWarning, setExtractWarning] = useState<string | undefined>(undefined);

  // Synchronization state for Floating Action Bar (Step 1 Analyze trigger)
  const [, setIsInputValid] = useState<boolean>(false);
  const analyzeTriggerRef = React.useRef<(() => void) | null>(null);

  // History State
  const [pinnedAffiliateIds, setPinnedAffiliateIds] = useState<string[]>(() =>
    loadPinnedHistoryIds(AFFILIATE_PINNED_STORAGE_KEY)
  );
  const pinnedAffiliateIdsRef = useRef<string[]>(pinnedAffiliateIds);
  pinnedAffiliateIdsRef.current = pinnedAffiliateIds;

  const [history, setHistory] = useState<HistorySession[]>(() => {
    try {
      const stored = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return mergeHistorySessions(parsed, [], 30);
        }
      }
    } catch {
      // fallback
    }
    return [];
  });

  // Safely migrate legacy products, history, creator sessions, and orphan ClipCut campaigns into IndexedDB hierarchy
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      const runMigration = async () => {
        try {
          let clipcutInputs: Array<{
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
          }> = [];
          try {
            const pRes = await clipcutApi.listProjectsWithVideos();
            clipcutInputs = (pRes?.projects || []).map((item) => ({
              campaign: {
                id: item.campaign.id,
                title: item.campaign.title,
                nama_produk: item.campaign.nama_produk,
                product_id: item.campaign.product_id,
                project_id: item.campaign.project_id,
                project_name: item.campaign.project_name,
                wave_id: item.campaign.wave_id,
                wave_number: item.campaign.wave_number,
                wave_code: item.campaign.wave_code,
                gagaswara_project_id: item.campaign.gagaswara_project_id,
                source_origin: item.campaign.source_origin,
                created_at: item.campaign.created_at,
                updated_at: item.campaign.updated_at,
              },
              videos: item.videos.map((v) => ({
                id: v.id,
                title: v.title,
                order: v.order,
                status: v.status,
                has_output: v.has_output,
                output_filename: v.output_file ?? null,
              })),
            }));
          } catch {
            clipcutInputs = affiliateSavedCampaigns.map((c) => ({
              campaign: {
                id: c.id,
                title: c.title,
                nama_produk: c.nama_produk,
                product_id: c.product_id,
                project_id: c.project_id,
                project_name: c.project_name,
                wave_id: c.wave_id,
                wave_number: c.wave_number,
                wave_code: c.wave_code,
                gagaswara_project_id: c.gagaswara_project_id,
                source_origin: c.source_origin,
                created_at: c.created_at,
                updated_at: c.updated_at,
              },
              videos: [],
            }));
          }
          const migrated = await ensureLegacyBackupAndMigrate({
            savedProducts,
            affiliateHistory: history,
            creatorHistory,
            clipcutProjects: clipcutInputs,
          });
          if (active) {
            setHierarchySnapshot(migrated.snapshot);
          }
        } catch {
          if (active) void refreshHierarchySnapshot();
        }
      };
      void runMigration();
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [savedProducts, history, creatorHistory, affiliateSavedCampaigns.length, refreshHierarchySnapshot]);

  // Save or update a single session in localStorage (with quota-safe oldest-first pruning)
  const saveSessionToHistory = React.useCallback((newSession: HistorySession) => {
    setHistory((prev) => {
      const updated = upsertHistorySession(prev, newSession, 30, pinnedAffiliateIdsRef.current);
      saveAffiliateHistory(updated, HISTORY_STORAGE_KEY, 30);
      return updated;
    });
    const uid = authUserRef.current?.uid;
    if (uid && workspaceCloudEligibleRef.current && newSession.id !== 'sample-session-1') {
      void loadFirebaseRuntime()
        .then(({ userCloudMod }) => userCloudMod.saveUserHistorySessionToCloud(uid, newSession))
        .catch(() => {});
    }
  }, []);

  const handleTogglePinAffiliateHistory = React.useCallback((id: string) => {
    setPinnedAffiliateIds((prev) => {
      const next = togglePinnedHistoryId(prev, id);
      savePinnedHistoryIds(AFFILIATE_PINNED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const handleRenameAffiliateHistorySession = React.useCallback((id: string, newTitle: string) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    let renamedSession: HistorySession | null = null;
    setHistory((prev) => {
      const updated = renameHistorySession(prev, id, trimmed);
      saveAffiliateHistory(updated, HISTORY_STORAGE_KEY, 30);
      renamedSession = updated.find((item) => item.id === id) || null;
      return updated;
    });
    if (currentSessionIdRef.current === id) {
      setProductBrief((prev) => ({ ...prev, name: trimmed }));
    }
    const uid = authUserRef.current?.uid;
    if (uid && workspaceCloudEligibleRef.current && renamedSession && id !== 'sample-session-1') {
      const sessionToSave = renamedSession;
      void loadFirebaseRuntime()
        .then(({ userCloudMod }) => userCloudMod.saveUserHistorySessionToCloud(uid, sessionToSave))
        .catch(() => {});
    }
  }, []);

  const handleDeleteHistorySession = React.useCallback((id: string) => {
    if (currentSessionIdRef.current === id) {
      currentSessionIdRef.current = null;
    }
    setHistory((prev) => {
      const updated = removeHistorySession(prev, id);
      saveAffiliateHistory(updated, HISTORY_STORAGE_KEY, 30);
      return updated;
    });
    setPinnedAffiliateIds((prev) => {
      if (!prev.includes(id)) return prev;
      const next = prev.filter((p) => p !== id);
      savePinnedHistoryIds(AFFILIATE_PINNED_STORAGE_KEY, next);
      return next;
    });
    const uid = authUserRef.current?.uid;
    if (uid && workspaceCloudEligibleRef.current) {
      void loadFirebaseRuntime()
        .then(({ userCloudMod }) => userCloudMod.deleteUserHistorySessionFromCloud(uid, id))
        .catch(() => {});
    }
    showToast('Sesi riwayat berhasil dihapus.', 'info');
  }, []);

  const handleDeleteHistorySessions = React.useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    if (currentSessionIdRef.current && ids.includes(currentSessionIdRef.current)) {
      currentSessionIdRef.current = null;
    }
    setHistory((prev) => {
      const updated = removeHistorySessions(prev, ids);
      saveAffiliateHistory(updated, HISTORY_STORAGE_KEY, 30);
      return updated;
    });
    setPinnedAffiliateIds((prev) => {
      const del = new Set(ids);
      const next = prev.filter((p) => !del.has(p));
      if (next.length === prev.length) return prev;
      savePinnedHistoryIds(AFFILIATE_PINNED_STORAGE_KEY, next);
      return next;
    });
    const uid = authUserRef.current?.uid;
    if (uid && workspaceCloudEligibleRef.current) {
      void loadFirebaseRuntime()
        .then(({ userCloudMod }) => userCloudMod.deleteUserHistorySessionsFromCloud(uid, ids))
        .catch(() => {});
    }
    showToast(`${ids.length} riwayat skrip berhasil dihapus.`, 'info');
  }, []);

  const handleClearAllHistory = React.useCallback(() => {
    currentSessionIdRef.current = null;
    setHistory([]);
    setPinnedAffiliateIds([]);
    savePinnedHistoryIds(AFFILIATE_PINNED_STORAGE_KEY, []);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // ignore
    }
    const uid = authUserRef.current?.uid;
    if (uid && workspaceCloudEligibleRef.current) {
      void loadFirebaseRuntime()
        .then(({ userCloudMod }) => userCloudMod.clearUserHistoryFromCloud(uid))
        .catch(() => {});
    }
    showToast('Seluruh riwayat berhasil dikosongkan.', 'info');
  }, []);

  const [visualModes, setVisualModes] = useState<Record<number, boolean>>({});

  const linkableScripts = React.useMemo(
    () =>
      collectLinkableScripts({
        activeAffiliateScripts: scripts,
        activeProductName: productBrief.name,
        affiliateHistory: history,
        creatorHistory,
      }),
    [scripts, productBrief.name, history, creatorHistory]
  );

  const handleLoadSession = React.useCallback((session: HistorySession) => {
    currentSessionIdRef.current = session.id;
    const matchedSaved =
      (session.productId
        ? savedProducts.find((p) => p.productId === session.productId)
        : undefined) ||
      savedProducts.find(
        (p) =>
          normalizeProductLookupKey(p.name) ===
          normalizeProductLookupKey(session.productBrief?.name || session.productName)
      );
    setActiveProductId(session.productId || matchedSaved?.productId || null);
    setAffiliateStep5State({
      campaignId: null,
      videoId: null,
      step: 'setup',
      isSyncing: false,
      syncedFingerprint: null,
      cachedVoCount: 0,
    });
    setProductBrief(session.productBrief);
    setConfig(session.config ? { ...INITIAL_CONFIG, ...session.config } : INITIAL_CONFIG);
    setScripts(session.scripts);
    setActiveAffiliateScriptIdx(0);
    setVisualModes({});
    setIsBriefApproved(true);
    const loadedPlatformRaw = String(session.productBrief?.platform || '').toLowerCase();
    const loadedPlatform: PlatformTarget = loadedPlatformRaw.includes('shopee')
      ? 'shopee'
      : loadedPlatformRaw.includes('reel') || loadedPlatformRaw.includes('ig')
        ? 'reels'
        : loadedPlatformRaw.includes('short') || loadedPlatformRaw.includes('yt')
          ? 'shorts'
          : loadedPlatformRaw.includes('tiktok')
            ? 'tiktok'
            : 'universal';
    const matchedHierarchyWave = hierarchySnapshot?.waves.find(
      (w) => w.id === session.waveId || w.sourceSessionId === session.id
    );
    const matchedHierarchyProject = hierarchySnapshot?.projects.find(
      (p) => p.id === (session.projectId || matchedHierarchyWave?.projectId)
    );
    const loadedProductName = session.productBrief?.name || session.productName || 'Proyek Produk';
    const loadedProjectName = matchedHierarchyProject?.name || loadedProductName;
    setAffiliateProjectConfig({
      name: loadedProjectName,
      productName: loadedProductName,
      platform: loadedPlatform,
      preCampaignId: matchedHierarchyWave?.campaignId || null,
      confirmed: true,
    });
    setActiveWaveMeta({
      projectId: session.projectId || matchedHierarchyWave?.projectId || null,
      projectName: loadedProjectName,
      productId: matchedHierarchyWave?.productId || session.productId || matchedSaved?.productId || null,
      waveId: session.waveId || matchedHierarchyWave?.id || null,
      waveNumber: session.waveNumber || matchedHierarchyWave?.waveNumber || null,
      waveCode: session.waveCode || matchedHierarchyWave?.waveCode || null,
    });
    setCurrentStep(4); // Advance directly to Step 4: Skrip
    setAppMode('affiliate');
    try {
      localStorage.setItem(APP_MODE_STORAGE_KEY, 'affiliate');
    } catch {
      // ignore
    }
    setGlobalError(null);
  }, [savedProducts, hierarchySnapshot]);

  const handleDuplicateAffiliateHistorySession = React.useCallback((session: HistorySession) => {
    currentSessionIdRef.current = null;
    const baseName = session.productBrief?.name || session.productName || 'Produk';
    const clonedBrief: ProductBrief = session.productBrief
      ? {
          ...JSON.parse(JSON.stringify(session.productBrief)),
          name: `${baseName} (Salinan)`,
        }
      : {
          ...INITIAL_BRIEF,
          name: `${baseName} (Salinan)`,
          category: session.category || '',
        };
    setProductBrief(clonedBrief);
    setConfig(session.config ? { ...INITIAL_CONFIG, ...session.config } : INITIAL_CONFIG);
    setScripts([]);
    setActiveAffiliateScriptIdx(0);
    setVisualModes({});
    setIsBriefApproved(false);
    const dupPlatformRaw = String(clonedBrief.platform || '').toLowerCase();
    const dupPlatform: PlatformTarget = dupPlatformRaw.includes('shopee')
      ? 'shopee'
      : dupPlatformRaw.includes('reel') || dupPlatformRaw.includes('ig')
        ? 'reels'
        : dupPlatformRaw.includes('short') || dupPlatformRaw.includes('yt')
          ? 'shorts'
          : dupPlatformRaw.includes('tiktok')
            ? 'tiktok'
            : 'universal';
    setAffiliateProjectConfig({
      name: clonedBrief.name,
      platform: dupPlatform,
      preCampaignId: null,
      confirmed: true,
    });
    setGlobalError(null);
    setAppMode('affiliate');
    try {
      localStorage.setItem(APP_MODE_STORAGE_KEY, 'affiliate');
    } catch {
      // ignore
    }
    setCurrentStep(2);
  }, []);

  const handleToggleSingleVisual = React.useCallback((index: number) => {
    setVisualModes((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  }, []);

  // Progressive Unlocking Logic:
  // Step 2 unlocks ONLY after analysis succeeds
  const isBriefUnlocked = Boolean(productBrief.name || productBrief.description);
  // Step 3 unlocks ONLY after user clicks "Setujui Brief"
  const isConfigUnlocked = isBriefApproved;
  // Step 4 unlocks once generated scripts are ready
  const isScriptsUnlocked = scripts.length > 0;

  const toastTimerRef = React.useRef<number | null>(null);
  const androidBackHandlerRef = React.useRef<() => boolean>(() => false);
  const creatorBackHandlerRef = React.useRef<(() => boolean) | null>(null);
  const handleRegisterCreatorBackHandler = React.useCallback(
    (handler: (() => boolean) | null) => {
      creatorBackHandlerRef.current = handler;
    },
    []
  );

  androidBackHandlerRef.current = () => {
    if (manualCopy.isOpen) {
      setManualCopy({ isOpen: false, text: '', title: '' });
      return true;
    }
    if (quotaModalOpen) {
      setQuotaModalOpen(false);
      return true;
    }
    if (overlayPermissionModalOpen) {
      setOverlayPermissionModalOpen(false);
      setPendingFloatingData(null);
      return true;
    }
    if (androidOverlayModalOpen) {
      setAndroidOverlayModalOpen(false);
      return true;
    }
    if (apiKeyModalOpen) {
      setApiKeyModalOpen(false);
      setIsQuotaExhausted(false);
      return true;
    }
    if (resetConfirmOpen) {
      setResetConfirmOpen(false);
      return true;
    }
    if (voiceOverModalState.isOpen) {
      setVoiceOverModalState((prev) => ({ ...prev, isOpen: false }));
      return true;
    }
    if (teleprompterState.isOpen) {
      setTeleprompterState((prev) => ({ ...prev, isOpen: false }));
      return true;
    }
    if (floatingPrompterState.isOpen) {
      setFloatingPrompterState((prev) => ({ ...prev, isOpen: false, conceptIndex: -1 }));
      return true;
    }
    if (isHistoryDrawerOpen) {
      setIsHistoryDrawerOpen(false);
      return true;
    }
    if (settingsSheetOpen) {
      setSettingsSheetOpen(false);
      return true;
    }
    if (isFocusFlowOpen) {
      setIsFocusFlowOpen(false);
      return true;
    }
    if (directEditorTarget) {
      const verticalHandler = (window as any).__clipcutVerticalBackHandler;
      if (typeof verticalHandler === 'function' && verticalHandler()) {
        return true;
      }
      const closedTarget = directEditorTarget;
      setDirectEditorTarget(null);
      if (closedTarget.returnHubMode) {
        openClipcutInGagaswaraTheme({
          campaignId: closedTarget.campaignId,
          videoId: null,
          step: 'results',
          sourceOrigin:
            closedTarget.sourceOrigin ??
            (closedTarget.modeAccent === 'creator' ? 'gagaswara_creator' : 'gagaswara_affiliate'),
          fromHome: true,
        });
      }
      return true;
    }
    if (clipCutBackHandlerRef.current && clipCutBackHandlerRef.current()) {
      return true;
    }
    const globalClipCutBack = (window as any).__clipcutSuiteBackHandler;
    if (typeof globalClipCutBack === 'function' && globalClipCutBack()) {
      return true;
    }
    if (appMode === null && themedStep5View) {
      const restoreMode = themedStep5View.returnHubMode;
      setThemedStep5View(null);
      if (restoreMode) {
        setHomeHubRestoreTarget({ mode: restoreMode, tab: 'videos', token: Date.now() });
      }
      return true;
    }
    if (appMode === 'creator' && creatorBackHandlerRef.current) {
      if (creatorBackHandlerRef.current()) {
        return true;
      }
    }
    if (appMode === 'affiliate' && isAnalyzing) {
      handleCancelAffiliateAnalyze();
      return true;
    }
    if (appMode === 'affiliate' && isGenerating) {
      handleCancelAffiliateGenerate();
      return true;
    }
    if (appMode === 'affiliate' && currentStep > 1) {
      if (currentStep === 4 && !isConfigUnlocked) {
        setCurrentStep(1);
      } else if (currentStep === 3 && !isBriefUnlocked) {
        setCurrentStep(1);
      } else {
        setCurrentStep((prev) => (prev > 1 ? ((prev - 1) as StepNumber) : prev));
      }
      return true;
    }
    return false;
  };

  useEffect(() => {
    (window as any).__handleAndroidBackPress = () => androidBackHandlerRef.current();
    return () => {
      delete (window as any).__handleAndroidBackPress;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (affiliateAnalyzeAbortRef.current) {
        affiliateAnalyzeAbortRef.current.abort();
        affiliateAnalyzeAbortRef.current = null;
      }
      if (affiliateGenerateAbortRef.current) {
        affiliateGenerateAbortRef.current.abort();
        affiliateGenerateAbortRef.current = null;
      }
      if (affiliateRefineAbortRef.current) {
        affiliateRefineAbortRef.current.abort();
        affiliateRefineAbortRef.current = null;
      }
      if (affiliateExtraAbortRef.current) {
        affiliateExtraAbortRef.current.abort();
        affiliateExtraAbortRef.current = null;
      }
      if (affiliateTeleprompterAbortRef.current) {
        affiliateTeleprompterAbortRef.current.abort();
        affiliateTeleprompterAbortRef.current = null;
      }
    };
  }, []);

  const showToast = React.useCallback(
    (
      text: string,
      type: 'success' | 'error' | 'info' = 'success',
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number }
    ) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToastMessage({
        text,
        type,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      });
      const defaultDuration = options?.actionLabel ? 6000 : type === 'error' ? 3200 : 1800;
      toastTimerRef.current = window.setTimeout(
        () => {
          setToastMessage(null);
          toastTimerRef.current = null;
        },
        options?.durationMs ?? defaultDuration
      );
    },
    []
  );
  showToastRef.current = showToast;

  const registerClipCutBackHandler = React.useCallback((fn: (() => boolean) | null) => {
    clipCutBackHandlerRef.current = fn;
  }, []);

  const handleAffiliateBackFromClipCut = React.useCallback(() => {
    setCurrentStep(4);
  }, []);

  const openClipcutInGagaswaraTheme = React.useCallback(
    (params: {
      campaignId: string;
      videoId: string | null;
      step: 'results' | 'editor';
      sourceOrigin?: string | null;
      fromHome?: boolean;
    }) => {
      const resolvedMode: 'affiliate' | 'creator' =
        params.sourceOrigin === 'gagaswara_creator' || params.campaignId.startsWith('creator')
          ? 'creator'
          : 'affiliate';

      if (params.step === 'editor' && params.videoId) {
        setDirectEditorTarget({
          campaignId: params.campaignId,
          videoId: params.videoId,
          modeAccent: resolvedMode,
          returnHubMode: params.fromHome ? resolvedMode : undefined,
          sourceOrigin: params.sourceOrigin ?? null,
        });
        return;
      }

      const resultsNavToken = Date.now();

      if (
        resolvedMode === 'affiliate' &&
        isScriptsUnlocked &&
        affiliateStep5State.campaignId === params.campaignId
      ) {
        setThemedStep5View(null);
        setAffiliateStep5State((prev) => ({
          ...prev,
          videoId: null,
          step: 'results',
          navToken: resultsNavToken,
        }));
        setCurrentStep(5);
        handleSelectAppMode('affiliate');
        return;
      }

      if (resolvedMode === 'creator') {
        const matchedProj = creatorProjectsList.find(
          (p) =>
            p.scriptVersions.length > 0 &&
            (creatorStep5State.projectId === p.projectId &&
            creatorStep5State.campaignId === params.campaignId
              ? true
              : params.campaignId.includes(p.projectId))
        );
        if (matchedProj) {
          setThemedStep5View(null);
          setCreatorStep5State((prev) => ({
            ...prev,
            projectId: matchedProj.projectId,
            campaignId: params.campaignId,
            videoId: null,
            step: 'results',
            isSyncing: false,
            navToken: resultsNavToken,
          }));
          setCreatorStepJumpTarget({
            projectId: matchedProj.projectId,
            step: 5,
            token: resultsNavToken,
          });
          handleSelectAppMode('creator');
          return;
        }
      }

      setAppMode(null);
      setThemedStep5View({
        campaignId: params.campaignId,
        videoId: null,
        step: 'results',
        modeAccent: resolvedMode,
        navToken: resultsNavToken,
        returnHubMode: params.fromHome ? resolvedMode : undefined,
      });
    },
    [
      affiliateStep5State.campaignId,
      creatorProjectsList,
      creatorStep5State.campaignId,
      creatorStep5State.projectId,
      isScriptsUnlocked,
    ]
  );

  const handleClipCutCampaignDeleted = React.useCallback((deletedCampaignId: string) => {
    setAffiliateStep5State((prev) =>
      prev.campaignId === deletedCampaignId
        ? {
            campaignId: null,
            videoId: null,
            step: 'setup',
            isSyncing: false,
            syncedFingerprint: null,
            cachedVoCount: 0,
          }
        : prev
    );
    setCreatorStep5State((prev) =>
      prev.campaignId === deletedCampaignId
        ? {
            ...prev,
            campaignId: null,
            videoId: null,
            step: 'setup',
            isSyncing: false,
            syncedFingerprint: null,
            cachedVoCount: 0,
          }
        : prev
    );
    setThemedStep5View((prev) =>
      prev && prev.campaignId === deletedCampaignId ? null : prev
    );
    setDirectEditorTarget((prev) =>
      prev && prev.campaignId === deletedCampaignId ? null : prev
    );
  }, []);

  const activeClipcutCampaignIds = React.useMemo(() => {
    const ids: string[] = [];
    if (affiliateStep5State.campaignId) ids.push(affiliateStep5State.campaignId);
    if (creatorStep5State.campaignId) ids.push(creatorStep5State.campaignId);
    if (themedStep5View?.campaignId) ids.push(themedStep5View.campaignId);
    if (directEditorTarget?.campaignId) ids.push(directEditorTarget.campaignId);
    return Array.from(new Set(ids));
  }, [
    affiliateStep5State.campaignId,
    creatorStep5State.campaignId,
    themedStep5View?.campaignId,
    directEditorTarget?.campaignId,
  ]);

  const affiliateResumeForHub = React.useMemo(() => {
    const hasActiveAffDraft = Boolean(
      scripts.length > 0 || productBrief.name?.trim() || productBrief.description?.trim()
    );
    if (hasActiveAffDraft) {
      return {
        title: productBrief.name?.trim() || 'Draf Affiliator Aktif',
        subtitle:
          scripts.length > 0
            ? `${scripts.length} variasi skrip siap · Tahap ${currentStep}/5`
            : `Brief produk siap · Tahap ${currentStep}/5`,
      };
    }
    const latestAffSession = history[0];
    if (latestAffSession) {
      return {
        title: latestAffSession.productName,
        subtitle: `${latestAffSession.scripts.length} variasi skrip tersimpan`,
      };
    }
    return null;
  }, [scripts.length, productBrief.name, productBrief.description, currentStep, history]);

  const handleTriggerAffiliateVoSync = React.useCallback(() => {
    void handleBatchExportAffiliateToClipCut();
  }, [handleBatchExportAffiliateToClipCut]);

  const affiliateHasStaleScripts =
    Boolean(affiliateStep5State.syncedFingerprint) &&
    Boolean(affiliateCurrentFingerprint) &&
    affiliateStep5State.syncedFingerprint !== affiliateCurrentFingerprint;

  const affiliateClipCutInitialTarget = React.useMemo(
    () =>
      affiliateStep5State.campaignId
        ? {
            campaignId: affiliateStep5State.campaignId,
            videoId: affiliateStep5State.videoId,
            step: affiliateStep5State.step,
            patternPromptToken: affiliateStep5State.patternPromptToken,
            navToken: affiliateStep5State.navToken,
          }
        : null,
    [
      affiliateStep5State.campaignId,
      affiliateStep5State.videoId,
      affiliateStep5State.step,
      affiliateStep5State.patternPromptToken,
      affiliateStep5State.navToken,
    ]
  );

  const affiliateClipCutExpressSyncInfo = React.useMemo(
    () => ({
      isSyncing: affiliateStep5State.isSyncing,
      syncedScriptsCount: scripts.length,
      cachedVoCount: affiliateStep5State.cachedVoCount,
      hasStaleScripts: affiliateHasStaleScripts,
      onGenerateMissingVo: handleTriggerAffiliateVoSync,
      batchProgress: batchClipCutProgress,
      onCancelBatch: handleCancelBatchClipCut,
    }),
    [
      affiliateStep5State.isSyncing,
      scripts.length,
      affiliateStep5State.cachedVoCount,
      affiliateHasStaleScripts,
      handleTriggerAffiliateVoSync,
      batchClipCutProgress,
      handleCancelBatchClipCut,
    ]
  );

  const focusSession = useFocusSessionController({
    tasks: focusTasks,
    activeTaskId: activeVaultTaskId,
    linkableScripts,
    audioPrefs,
    onSessionOutcome: handleFocusSessionOutcome,
    onShowToast: showToast,
  });

  const openClipcutResultsRef = useRef<(campaignId: string) => void>(() => {});
  openClipcutResultsRef.current = (campaignId: string) => {
    openClipcutInGagaswaraTheme({
      campaignId,
      videoId: null,
      step: 'results',
      fromHome: appMode === null,
    });
  };

  // Global FocusFlow upload & render completion monitor (works across Web, Server, Local & Android APK)
  useEffect(() => {
    const unsubStatus = subscribeActiveProcessStatus((snapshot) => {
      setActiveProcessLabel(snapshot.activeLabel);
      setActiveRenderCount(snapshot.activeRenderCount);
    });
    const unsubEvents = subscribeProcessCompletion((event) => {
      const prefs = audioPrefsMonitorRef.current;
      if (prefs.enabled && prefs.processCompletionToneEnabled !== false) {
        playFocusAudioProtocol(event.kind, prefs.volume);
      }
      if (event.kind === 'render_done') {
        const isAllFailed = event.failedCount > 0 && event.completedCount === 0;
        const targetCampaignId = event.campaignId;
        showToast(
          isAllFailed ? `${event.label}.` : `${event.label} — cek hasil video!`,
          isAllFailed ? 'error' : 'success',
          !isAllFailed && targetCampaignId
            ? {
                actionLabel: 'Lihat Hasil',
                onAction: () => openClipcutResultsRef.current(targetCampaignId),
                durationMs: 6500,
              }
            : undefined
        );
        return;
      }
      showToast(`${event.label}.`, 'success');
    });
    const unsubLocalQueue = subscribeLocalQueue((q) => {
      reportQueueSnapshotForNotifications(q);
    });
    return () => {
      unsubStatus();
      unsubEvents();
      unsubLocalQueue();
    };
  }, [showToast]);

  // Background queue check when a server render job is active outside ClipCutSuite
  useEffect(() => {
    if (activeRenderCount <= 0 || isLocalClipcutMode()) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void clipcutApi
        .getQueue()
        .then((q) => {
          reportQueueSnapshotForNotifications(q);
        })
        .catch(() => {});
    }, 6000);
    return () => window.clearInterval(timer);
  }, [activeRenderCount]);

  const todayFocusDateKey = getLocalDateKey();
  const todayFocusTasks = React.useMemo(
    () => focusTasks.filter((t) => t.scheduled_date === todayFocusDateKey),
    [focusTasks, todayFocusDateKey]
  );
  const todayFocusDoneCount = React.useMemo(
    () => todayFocusTasks.filter((t) => t.kanban_status === 'done').length,
    [todayFocusTasks]
  );

  const handleCopyText = React.useCallback(
    async (text: string, label: string) => {
      const copied = await copyTextSafely(text, '');
      if (copied) {
        showToast('Tersalin', 'success');
        return;
      }
      setManualCopy({
        isOpen: true,
        text,
        title: `Salin ${label}`,
      });
    },
    [showToast]
  );

  const handleCopyAffiliateHistorySession = React.useCallback(
    async (session: HistorySession) => {
      const { generateAllVoiceoversTxt } = await import('./utils/exportTxt');
      const text = generateAllVoiceoversTxt(session.productBrief, session.scripts);
      void handleCopyText(text, `Narasi "${session.productName}"`);
    },
    [handleCopyText]
  );

  const handleCopyCreatorHistorySession = React.useCallback(
    (session: CreatorHistorySession) => {
      const text = formatCreatorHistoryAsText(session);
      void handleCopyText(text, `Narasi "${session.title}"`);
    },
    [handleCopyText]
  );

  const handleAiActionError = (err: any, fallbackMessage: string, showAsGlobalError = false) => {
    const kind = classifyAiActionError(err);
    if (kind === 'quota') {
      setIsQuotaExhausted(true);
      setQuotaModalOpen(true);
      showToast('Token API Key Google habis. Silakan ganti atau masukkan kunci baru.', 'error');
      return;
    }
    if (kind === 'missing_key') {
      setApiKeyModalOpen(true);
      showToast('Harap masukkan API Key Google AI Studio Anda terlebih dahulu.', 'info');
      return;
    }
    const friendly = getFriendlyErrorMessage(err, fallbackMessage);
    if (showAsGlobalError) {
      setGlobalError(friendly);
    } else {
      showToast(friendly, 'error');
    }
  };

  const handleCancelAffiliateAnalyze = () => {
    if (affiliateAnalyzeAbortRef.current) {
      affiliateAnalyzeAbortRef.current.abort();
      affiliateAnalyzeAbortRef.current = null;
    }
    setIsAnalyzing(false);
    inFlightRequestRef.current = false;
    showToast('Analisis produk dibatalkan.', 'info');
  };

  const handleCancelAffiliateGenerate = () => {
    if (affiliateGenerateAbortRef.current) {
      affiliateGenerateAbortRef.current.abort();
      affiliateGenerateAbortRef.current = null;
    }
    setIsGenerating(false);
    setScripts([]);
    inFlightRequestRef.current = false;
    showToast('Pembuatan skrip dibatalkan.', 'info');
  };

  // 1. Analyze product input
  const handleAnalyzeInput = async (data: {
    inputMode: InputMode;
    textDescription?: string;
    productUrl?: string;
    images?: Array<{ name: string; mimeType: string; base64Data: string; size: number }>;
  }) => {
    const canAnalyze = serverHasKey || Boolean(apiKey && apiKey.trim());
    if (!canAnalyze) {
      setApiKeyModalOpen(true);
      showToast(
        'Harap atur API Key Google AI Studio Anda terlebih dahulu untuk menganalisis produk.',
        'info'
      );
      return;
    }

    if (inFlightRequestRef.current) return;
    lastUploadedProductImagesRef.current = Array.isArray(data.images) ? data.images : [];
    lastProductSourceUrlRef.current = data.productUrl?.trim() || undefined;
    const controller = new AbortController();
    affiliateAnalyzeAbortRef.current = controller;
    inFlightRequestRef.current = true;
    setActiveInputMode(data.inputMode);
    setIsAnalyzing(true);
    setGlobalError(null);
    setExtractWarning(undefined);
    setConflictsFound([]);

    try {
      const resData = await executeExtractProduct({
        ...data,
        apiKey,
        preferredModel: selectedModel,
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        return;
      }

      const isSingle = data.inputMode !== 'mixed';
      const rawConflicts = resData.conflictsFound || [];
      const finalConflicts: string[] = isSingle
        ? []
        : rawConflicts.map((c: any) => {
            if (typeof c === 'string') return c;
            if (typeof c === 'object' && c !== null) {
              if (c.field && c.detail) return `${c.field}: ${c.detail}`;
              return c.detail || c.conflict || c.description || c.message || JSON.stringify(c);
            }
            return String(c);
          });

      const fallbackName = affiliateProjectConfig.name.trim();
      const extractedName = String(resData.productBrief?.name || '').trim();
      const resolvedProductName = extractedName || fallbackName;
      const platformFallback = affiliateProjectConfig.confirmed
        ? formatPlatformLabel(affiliateProjectConfig.platform)
        : undefined;

      const cleanBrief: ProductBrief = {
        ...resData.productBrief,
        name: resolvedProductName,
        conflicts: finalConflicts,
        activeSourceMode: data.inputMode,
        platform:
          data.inputMode === 'url' || (data.inputMode === 'mixed' && Boolean(data.productUrl))
            ? resData.platform || platformFallback
            : platformFallback,
      };

      if (!currentSessionIdRef.current) {
        currentSessionIdRef.current = createHistorySessionId();
      }
      setProductBrief(cleanBrief);
      setConflictsFound(finalConflicts);
      setExtractWarning(resData.warning);

      // Automatically sync the scanned Product name directly under the active Project
      if (resolvedProductName) {
        setAffiliateProjectConfig((prev) => ({
          ...prev,
          productName: resolvedProductName,
        }));
        const projectNameForNode =
          activeWaveMetaRef.current.projectName || fallbackName || resolvedProductName;
        const preCampaignId = affiliateProjectConfig.preCampaignId;
        void (async () => {
          try {
            const proj = await createOrGetProject({
              id: activeWaveMetaRef.current.projectId || undefined,
              name: projectNameForNode,
              mode: 'affiliate',
            });
            const prodNode = await createOrUpdateHierarchyProduct({
              projectId: proj.id,
              projectName: proj.name,
              name: resolvedProductName,
              category: cleanBrief.category || '',
              sourceUrl: data.productUrl?.trim() || undefined,
              legacyProductId: activeProductIdRef.current || undefined,
            });
            setActiveWaveMeta((prev) => ({
              ...prev,
              projectId: proj.id,
              projectName: proj.name,
              productId: prodNode.id,
            }));
            void refreshHierarchySnapshot();
            if (preCampaignId) {
              void clipcutApi
                .updateCampaign(preCampaignId, {
                  title: resolvedProductName,
                  nama_produk: resolvedProductName,
                  project_id: proj.id,
                  project_name: proj.name,
                })
                .catch(() => {});
            }
          } catch {
            // Non-fatal hierarchy sync error
          }
        })();
      }

      // Advance directly to Step 2: Product Brief Terverifikasi
      setCurrentStep(2);
      setIsBriefApproved(false); // require user to click 'Setujui Brief'
    } catch (err: any) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      handleAiActionError(err, 'Gagal memproses informasi produk.', true);
    } finally {
      if (affiliateAnalyzeAbortRef.current === controller) {
        affiliateAnalyzeAbortRef.current = null;
      }
      setIsAnalyzing(false);
      inFlightRequestRef.current = false;
    }
  };

  // 2. Approve Brief: Unlocks Step 3 (Pengaturan Generator) & persists Master Product profile
  const handleApproveBrief = () => {
    if (!productBrief.name) {
      setGlobalError('Harap lengkapi Nama Produk sebelum menyetujui brief.');
      return;
    }
    setIsBriefApproved(true);
    setCurrentStep(3); // Advance to Step 3: Pengaturan Generator

    const briefSnapshot: ProductBrief = JSON.parse(JSON.stringify(productBrief));
    const rawImages = [...lastUploadedProductImagesRef.current];
    const sourceUrl = lastProductSourceUrlRef.current;
    const currentPlatform = affiliateProjectConfig.platform;
    const preCampaignId = affiliateProjectConfig.preCampaignId;
    const existingPid = activeProductIdRef.current;
    const configSnapshot = { ...config };

    const trimmedApprovedName = briefSnapshot.name.trim();
    setAffiliateProjectConfig((prev) => ({
      ...prev,
      productName: trimmedApprovedName,
    }));

    void (async () => {
      try {
        const compressedPhotos: SavedProductPhoto[] =
          rawImages.length > 0
            ? await Promise.all(
                rawImages.slice(0, 6).map((img) => optimizeProductLibraryPhotoWebP(img, 1024, 0.78))
              )
            : [];
        const currentMeta = activeWaveMetaRef.current;
        const proj = await createOrGetProject({
          id: currentMeta.projectId || undefined,
          name: currentMeta.projectName || affiliateProjectConfig.name || trimmedApprovedName,
          mode: 'affiliate',
        });
        const savedRecord = await upsertSavedProduct({
          productId: existingPid,
          projectId: proj.id,
          name: trimmedApprovedName,
          category: briefSnapshot.category,
          productBrief: briefSnapshot,
          sourceUrl,
          ...(compressedPhotos.length > 0 ? { photos: compressedPhotos } : {}),
          defaultSettings: {
            platform: currentPlatform,
            durationSeconds: configSnapshot.durationSeconds,
            style: configSnapshot.style,
            audiencePersona: configSnapshot.audiencePersona,
            scriptStructure: configSnapshot.scriptStructure,
          },
        });
        const prodNode = await createOrUpdateHierarchyProduct({
          id: currentMeta.productId || undefined,
          projectId: proj.id,
          projectName: proj.name,
          name: trimmedApprovedName,
          category: briefSnapshot.category || '',
          sourceUrl,
          legacyProductId: savedRecord.productId,
        });
        setActiveWaveMeta((prev) => ({
          ...prev,
          projectId: proj.id,
          projectName: proj.name,
          productId: prodNode.id,
        }));
        void refreshHierarchySnapshot();
        lastUploadedProductImagesRef.current = [];
        setActiveProductId(savedRecord.productId);
        setSavedProducts((prev) => {
          const next = [savedRecord, ...prev.filter((p) => p.productId !== savedRecord.productId)];
          next.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
          return next;
        });
        const uid = authUserRef.current?.uid;
        if (uid && workspaceCloudEligibleRef.current) {
          void loadFirebaseRuntime()
            .then(({ userCloudMod }) => userCloudMod.saveUserProductToCloud(uid, savedRecord))
            .catch(() => {});
        }
        if (preCampaignId) {
          void clipcutApi
            .updateCampaign(preCampaignId, {
              product_id: savedRecord.productId,
              title: trimmedApprovedName,
              nama_produk: trimmedApprovedName,
              project_id: proj.id,
              project_name: proj.name,
            })
            .catch(() => {});
        }
      } catch (err) {
        console.warn('[MasterProduct] Gagal menyimpan profil produk:', err);
      }
    })();
  };

  // 3. Generate scripts: Real-time token streaming with unified progress modal & abort support
  const handleGenerateScripts = async () => {
    if (inFlightRequestRef.current) return;

    // Check if an AI key is available either from server backend or custom API key
    const canGenerate = serverHasKey || Boolean(apiKey && apiKey.trim());
    if (!canGenerate) {
      setApiKeyModalOpen(true);
      showToast(
        'Harap atur API Key Google AI Studio Anda terlebih dahulu untuk membuat skrip.',
        'info'
      );
      return;
    }

    if (!productBrief.name && !productBrief.description) {
      setGlobalError('Harap lengkapi minimal Nama Produk sebelum membuat skrip.');
      return;
    }

    const controller = new AbortController();
    affiliateGenerateAbortRef.current = controller;
    inFlightRequestRef.current = true;
    const activeSessionId = currentSessionIdRef.current || createHistorySessionId();
    currentSessionIdRef.current = activeSessionId;
    setAffiliateStep5State({
      campaignId: null,
      videoId: null,
      step: 'express',
      isSyncing: false,
      syncedFingerprint: null,
      cachedVoCount: 0,
    });
    setIsGenerating(true);
    setGlobalError(null);
    setScripts([]); // Track completed concepts cleanly from 0 -> N
    setActiveAffiliateScriptIdx(0);

    try {
      const currentMeta = activeWaveMetaRef.current;
      const activeHierarchyProduct = hierarchySnapshot?.products.find(
        (p) =>
          p.id === currentMeta.productId ||
          (activeProductIdRef.current &&
            (p.legacyProductId === activeProductIdRef.current || p.id === activeProductIdRef.current))
      );
      const previousWaveContext = activeHierarchyProduct
        ? buildPreviousWaveContext({
            angleHistory: activeHierarchyProduct.angleHistory || [],
            availableAngles: Array.isArray(config.selectedAngles) ? config.selectedAngles : undefined,
            nextWaveNumber: currentMeta.waveNumber || activeHierarchyProduct.nextWaveNumber || 1,
          }) || null
        : null;

      const resData = await executeGenerateScriptsStream({
        productBrief,
        config,
        apiKey,
        preferredModel: selectedModel,
        previousWaveContext,
        signal: controller.signal,
        onChunk: () => {
          // Token chunks stream progressively without causing expensive root-level re-renders
        },
        onScriptReady: (newScript) => {
          if (controller.signal.aborted) return;
          setScripts((prev) => {
            const exists = prev.some((s) => s.id === newScript.id || s.title === newScript.title);
            if (exists) return prev;
            return [...prev, newScript];
          });
        },
      });

      if (controller.signal.aborted) {
        return;
      }

      const rawGenerated =
        resData.scripts && resData.scripts.length > 0 ? resData.scripts : scriptsRef.current;
      const generatedScripts = deduplicateSessionScripts(rawGenerated);

      if (generatedScripts.length === 0) {
        throw new Error(
          'Proses penulisan selesai tetapi tidak ada konsep skrip yang dihasilkan. Silakan periksa API Key atau coba klik Buat Skrip sekali lagi.'
        );
      }

      setScripts(generatedScripts);
      setVisualModes({});
      setCurrentStep(4);

      // Archive this single generation run as ONE session in History + full Hierarchy wave in IndexedDB
      const newSession: HistorySession = {
        id: activeSessionId,
        ...(activeProductIdRef.current ? { productId: activeProductIdRef.current } : {}),
        ...(currentMeta.projectId ? { projectId: currentMeta.projectId } : {}),
        ...(currentMeta.waveId ? { waveId: currentMeta.waveId } : {}),
        ...(currentMeta.waveNumber ? { waveNumber: currentMeta.waveNumber } : {}),
        ...(currentMeta.waveCode ? { waveCode: currentMeta.waveCode } : {}),
        timestamp: Date.now(),
        productName: productBrief.name || 'Produk',
        category: productBrief.category || 'Umum',
        scriptCount: generatedScripts.length,
        durationSeconds: config.durationSeconds,
        productBrief,
        config,
        scripts: generatedScripts,
      };
      saveSessionToHistory(newSession);
      void recordAffiliateSessionAsWave({
        session: newSession,
        projectId: currentMeta.projectId,
        projectName: currentMeta.projectName || affiliateProjectConfig.name || productBrief.name,
        productId: currentMeta.productId || activeProductIdRef.current,
        waveId: currentMeta.waveId,
        waveNumber: currentMeta.waveNumber,
      })
        .then((recorded) => {
          setActiveWaveMeta({
            projectId: recorded.project.id,
            projectName: recorded.project.name,
            productId: recorded.product.id,
            waveId: recorded.wave.id,
            waveNumber: recorded.wave.waveNumber,
            waveCode: recorded.wave.waveCode,
          });
          saveSessionToHistory({
            ...newSession,
            projectId: recorded.project.id,
            waveId: recorded.wave.id,
            waveNumber: recorded.wave.waveNumber,
            waveCode: recorded.wave.waveCode,
          });
          void refreshHierarchySnapshot();
        })
        .catch(() => {});
    } catch (err: any) {
      if (controller.signal.aborted || isAbortError(err)) {
        setScripts([]);
        return;
      }

      // Preserve any scripts already streamed before a later batch failed
      const partialScripts = deduplicateSessionScripts(scriptsRef.current);
      if (partialScripts.length > 0) {
        setScripts(partialScripts);
        setCurrentStep(4);
        const currentMeta = activeWaveMetaRef.current;
        const partialSession: HistorySession = {
          id: activeSessionId,
          ...(activeProductIdRef.current ? { productId: activeProductIdRef.current } : {}),
          ...(currentMeta.projectId ? { projectId: currentMeta.projectId } : {}),
          ...(currentMeta.waveId ? { waveId: currentMeta.waveId } : {}),
          ...(currentMeta.waveNumber ? { waveNumber: currentMeta.waveNumber } : {}),
          ...(currentMeta.waveCode ? { waveCode: currentMeta.waveCode } : {}),
          timestamp: Date.now(),
          productName: productBrief.name || 'Produk',
          category: productBrief.category || 'Umum',
          scriptCount: partialScripts.length,
          durationSeconds: config.durationSeconds,
          productBrief,
          config,
          scripts: partialScripts,
        };
        saveSessionToHistory(partialSession);
        void recordAffiliateSessionAsWave({
          session: partialSession,
          projectId: currentMeta.projectId,
          projectName: currentMeta.projectName || affiliateProjectConfig.name || productBrief.name,
          productId: currentMeta.productId || activeProductIdRef.current,
          waveId: currentMeta.waveId,
          waveNumber: currentMeta.waveNumber,
        })
          .then((recorded) => {
            setActiveWaveMeta({
              projectId: recorded.project.id,
              projectName: recorded.project.name,
              productId: recorded.product.id,
              waveId: recorded.wave.id,
              waveNumber: recorded.wave.waveNumber,
              waveCode: recorded.wave.waveCode,
            });
            void refreshHierarchySnapshot();
          })
          .catch(() => {});
      }

      handleAiActionError(err, 'Terjadi kesalahan saat memproduksi skrip.', true);
    } finally {
      if (affiliateGenerateAbortRef.current === controller) {
        affiliateGenerateAbortRef.current = null;
      }
      setIsGenerating(false);
      inFlightRequestRef.current = false;
    }
  };

  const affiliateCardContextRef = React.useRef({
    serverHasKey,
    apiKey,
    productBrief,
    config,
    selectedModel,
  });
  affiliateCardContextRef.current = {
    serverHasKey,
    apiKey,
    productBrief,
    config,
    selectedModel,
  };

  // 5. Refine single script (with AbortController support)
  const handleRefineScript = React.useCallback(
    async (targetScript: ScriptItem, refinementType: any, customInstruction?: string) => {
      const ctx = affiliateCardContextRef.current;
      const canRefine = ctx.serverHasKey || Boolean(ctx.apiKey && ctx.apiKey.trim());
      if (!canRefine) {
        setApiKeyModalOpen(true);
        showToast(
          'Harap atur API Key Google AI Studio Anda terlebih dahulu untuk menyempurnakan skrip.',
          'info'
        );
        return;
      }
      if (affiliateRefineAbortRef.current) {
        affiliateRefineAbortRef.current.abort();
      }
      const controller = new AbortController();
      affiliateRefineAbortRef.current = controller;
      setIsRefining(true);
      try {
        const resData = await executeRefineScript({
          script: targetScript,
          productBrief: ctx.productBrief,
          config: ctx.config,
          refinementType,
          customInstruction,
          apiKey: ctx.apiKey,
          preferredModel: ctx.selectedModel,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        const updatedList = scriptsRef.current.map((s) =>
          s.id === targetScript.id ? resData.script : s
        );
        setScripts(updatedList);

        // Update the active session in-place instead of creating a duplicate session
        const sessionId = currentSessionIdRef.current || createHistorySessionId();
        currentSessionIdRef.current = sessionId;
        const latestCtx = affiliateCardContextRef.current;
        saveSessionToHistory({
          id: sessionId,
          ...(activeProductIdRef.current ? { productId: activeProductIdRef.current } : {}),
          timestamp: Date.now(),
          productName: latestCtx.productBrief.name || 'Produk',
          category: latestCtx.productBrief.category || 'Umum',
          scriptCount: updatedList.length,
          durationSeconds: latestCtx.config.durationSeconds,
          productBrief: latestCtx.productBrief,
          config: latestCtx.config,
          scripts: updatedList,
        });
      } catch (err: any) {
        if (controller.signal.aborted || isAbortError(err)) return;
        handleAiActionError(err, 'Gagal memproses perbaikan', false);
      } finally {
        if (affiliateRefineAbortRef.current === controller) {
          affiliateRefineAbortRef.current = null;
        }
        setIsRefining(false);
      }
    },
    [saveSessionToHistory, showToast]
  );

  // 4. Regenerate single script
  const handleRegenerateScript = React.useCallback(
    async (targetScript: ScriptItem) => {
      await handleRefineScript(targetScript, 'change_angle');
    },
    [handleRefineScript]
  );

  // 5B. Generate Teks Overlay Hook atau Caption + Tagar untuk skrip tertentu
  const handleGenerateScriptExtra = React.useCallback(
    async (
      targetScript: ScriptItem,
      extraType: 'overlay' | 'caption',
      forceRefresh = false
    ): Promise<string | null> => {
      const existing =
        extraType === 'overlay' ? targetScript.hookOverlayText : targetScript.socialCaption;
      if (!forceRefresh && existing && existing.trim()) {
        return existing.trim();
      }

      const ctx = affiliateCardContextRef.current;
      const canGenerate = ctx.serverHasKey || Boolean(ctx.apiKey && ctx.apiKey.trim());
      if (!canGenerate) {
        setApiKeyModalOpen(true);
        showToast(
          'Harap atur API Key Google AI Studio Anda terlebih dahulu.',
          'info'
        );
        return null;
      }

      if (affiliateExtraAbortRef.current) {
        affiliateExtraAbortRef.current.abort();
      }
      const controller = new AbortController();
      affiliateExtraAbortRef.current = controller;

      try {
        const resData = await executeGenerateScriptExtras({
          script: targetScript,
          productBrief: ctx.productBrief,
          extraType,
          apiKey: ctx.apiKey,
          preferredModel: ctx.selectedModel,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return null;

        const generatedText = (resData.text || '').trim();
        if (!generatedText) return null;

        const resolvedOverlayAlternatives =
          extraType === 'overlay'
            ? (Array.isArray(resData.alternatives) && resData.alternatives.length > 0
                ? resData.alternatives
                : [generatedText])
            : undefined;

        const updatedList = scriptsRef.current.map((s) =>
          s.id === targetScript.id
            ? {
                ...s,
                ...(extraType === 'overlay'
                  ? {
                      hookOverlayText: resolvedOverlayAlternatives?.[0] || generatedText,
                      hookOverlayAlternatives: resolvedOverlayAlternatives,
                    }
                  : { socialCaption: generatedText }),
              }
            : s
        );
        setScripts(updatedList);

        if (currentSessionIdRef.current) {
          const latestCtx = affiliateCardContextRef.current;
          saveSessionToHistory({
            id: currentSessionIdRef.current,
            ...(activeProductIdRef.current ? { productId: activeProductIdRef.current } : {}),
            timestamp: Date.now(),
            productName: latestCtx.productBrief.name || 'Produk',
            category: latestCtx.productBrief.category || 'Umum',
            scriptCount: updatedList.length,
            durationSeconds: latestCtx.config.durationSeconds,
            productBrief: latestCtx.productBrief,
            config: latestCtx.config,
            scripts: updatedList,
          });
        }

        return resolvedOverlayAlternatives?.[0] || generatedText;
      } catch (err: any) {
        if (controller.signal.aborted || isAbortError(err)) return null;
        handleAiActionError(
          err,
          extraType === 'overlay'
            ? 'Gagal membuat teks overlay hook.'
            : 'Gagal membuat caption lengkap.',
          false
        );
        return null;
      } finally {
        if (affiliateExtraAbortRef.current === controller) {
          affiliateExtraAbortRef.current = null;
        }
      }
    },
    [saveSessionToHistory, showToast]
  );

  // 5C. Enrich script(s) with semantic Kode Intonasi + Kata Kunci (cached by content hash)
  const formattingTeleprompterKeysRef = React.useRef<Set<string>>(new Set());
  const [formattingTeleprompterCount, setFormattingTeleprompterCount] = useState<number>(0);

  const handleEnsureTeleprompterFormat = React.useCallback(
    async (targetScripts?: ScriptItem[]) => {
      const ctx = affiliateCardContextRef.current;
      const canUseAi = ctx.serverHasKey || Boolean(ctx.apiKey && ctx.apiKey.trim());
      if (!canUseAi) return;

      const list = (targetScripts && targetScripts.length > 0 ? targetScripts : scriptsRef.current).slice(0, 6);
      const pending = list.filter((s) => {
        const hash = computeScriptDialogueHash(s);
        const alreadyFresh =
          s.teleprompterSourceHash === hash &&
          Array.isArray(s.teleprompterKeywords) &&
          s.teleprompterKeywords.length > 0;
        const inflightKey = `${s.id}:${hash}`;
        return !alreadyFresh && !formattingTeleprompterKeysRef.current.has(inflightKey);
      });

      if (pending.length === 0) return;

      const controller = new AbortController();
      if (affiliateTeleprompterAbortRef.current) {
        affiliateTeleprompterAbortRef.current.abort();
      }
      affiliateTeleprompterAbortRef.current = controller;

      const inflightKeys = pending.map((s) => `${s.id}:${computeScriptDialogueHash(s)}`);
      inflightKeys.forEach((key) => {
        formattingTeleprompterKeysRef.current.add(key);
      });
      setFormattingTeleprompterCount((c) => c + 1);

      try {
        await Promise.all(
          pending.map(async (target) => {
            const hash = computeScriptDialogueHash(target);
            try {
              const latestCtx = affiliateCardContextRef.current;
              const formatted = await executeGenerateTeleprompterFormat({
                script: target,
                productBrief: latestCtx.productBrief,
                apiKey: latestCtx.apiKey,
                preferredModel: latestCtx.selectedModel,
                signal: controller.signal,
              });

              if (controller.signal.aborted) return;

              const updatedList = scriptsRef.current.map((item) => {
                if (item.id !== target.id) return item;
                if (computeScriptDialogueHash(item) !== hash) return item;
                return {
                  ...item,
                  teleprompterIntonation: formatted.intonationText || item.teleprompterIntonation,
                  teleprompterKeywords: formatted.keywordSections,
                  teleprompterSourceHash: formatted.sourceHash || hash,
                };
              });
              setScripts(updatedList);

              if (currentSessionIdRef.current) {
                const saveCtx = affiliateCardContextRef.current;
                saveSessionToHistory({
                  id: currentSessionIdRef.current,
                  ...(activeProductIdRef.current ? { productId: activeProductIdRef.current } : {}),
                  timestamp: Date.now(),
                  productName: saveCtx.productBrief.name || 'Produk',
                  category: saveCtx.productBrief.category || 'Umum',
                  scriptCount: updatedList.length,
                  durationSeconds: saveCtx.config.durationSeconds,
                  productBrief: saveCtx.productBrief,
                  config: saveCtx.config,
                  scripts: updatedList,
                });
              }
            } catch (err: any) {
              if (controller.signal.aborted || isAbortError(err)) return;
              console.warn('[TeleprompterFormat] Fallback to local semantic formatter:', err?.message || err);
            }
          })
        );
      } finally {
        if (affiliateTeleprompterAbortRef.current === controller) {
          affiliateTeleprompterAbortRef.current = null;
        }
        inflightKeys.forEach((key) => {
          formattingTeleprompterKeysRef.current.delete(key);
        });
        setFormattingTeleprompterCount((c) => Math.max(0, c - 1));
      }
    },
    [saveSessionToHistory]
  );

  // 6. Update single script after manual user editing
  const handleUpdateScript = React.useCallback(
    (updatedScript: ScriptItem) => {
      const nextList = scriptsRef.current.map((s) =>
        s.id === updatedScript.id ? updatedScript : s
      );
      setScripts(nextList);

      // Update the active session in-place so manual edits never spawn duplicate sessions
      const sessionId = currentSessionIdRef.current || createHistorySessionId();
      currentSessionIdRef.current = sessionId;
      const latestCtx = affiliateCardContextRef.current;
      saveSessionToHistory({
        id: sessionId,
        ...(activeProductIdRef.current ? { productId: activeProductIdRef.current } : {}),
        timestamp: Date.now(),
        productName: latestCtx.productBrief.name || 'Produk',
        category: latestCtx.productBrief.category || 'Umum',
        scriptCount: nextList.length,
        durationSeconds: latestCtx.config.durationSeconds,
        productBrief: latestCtx.productBrief,
        config: latestCtx.config,
        scripts: nextList,
      });
    },
    [saveSessionToHistory]
  );

  const handleStartNewBatchFromProduct = React.useCallback(
    (product: SavedProductProfile, project?: WorkspaceProject | null) => {
      if (affiliateAnalyzeAbortRef.current) {
        affiliateAnalyzeAbortRef.current.abort();
        affiliateAnalyzeAbortRef.current = null;
      }
      if (affiliateGenerateAbortRef.current) {
        affiliateGenerateAbortRef.current.abort();
        affiliateGenerateAbortRef.current = null;
      }
      currentSessionIdRef.current = createHistorySessionId();
      setActiveProductId(product.productId);
      lastUploadedProductImagesRef.current = [];
      lastProductSourceUrlRef.current = product.sourceUrl;

      const resolvedPlatform: PlatformTarget = product.defaultSettings?.platform || 'tiktok';
      const briefClone: ProductBrief = {
        ...INITIAL_BRIEF,
        ...(product.productBrief ? JSON.parse(JSON.stringify(product.productBrief)) : {}),
        name: product.name || product.productBrief?.name || 'Produk',
        category: product.category || product.productBrief?.category || '',
        platform: product.productBrief?.platform || formatPlatformLabel(resolvedPlatform),
      };
      setProductBrief(briefClone);
      setConfig((prev) => ({
        ...prev,
        ...(product.defaultSettings?.durationSeconds
          ? { durationSeconds: product.defaultSettings.durationSeconds }
          : {}),
        ...(product.defaultSettings?.style ? { style: product.defaultSettings.style } : {}),
        ...(product.defaultSettings?.audiencePersona
          ? { audiencePersona: product.defaultSettings.audiencePersona }
          : {}),
        ...(product.defaultSettings?.scriptStructure
          ? { scriptStructure: product.defaultSettings.scriptStructure }
          : {}),
      }));
      setScripts([]);
      setActiveAffiliateScriptIdx(0);
      setVisualModes({});
      setAffiliateStep5State({
        campaignId: null,
        videoId: null,
        step: 'express',
        isSyncing: false,
        syncedFingerprint: null,
        cachedVoCount: 0,
      });
      setIsBriefApproved(true);

      const matchedHierarchyProduct = hierarchySnapshot?.products.find(
        (p) => p.legacyProductId === product.productId || p.id === product.productId
      );
      const parentProject =
        project ||
        (matchedHierarchyProduct
          ? hierarchySnapshot?.projects.find((pr) => pr.id === matchedHierarchyProduct.projectId)
          : undefined) ||
        null;
      const parentProjectName = parentProject?.name || briefClone.name;

      setAffiliateProjectConfig({
        name: parentProjectName,
        productName: briefClone.name,
        platform: resolvedPlatform,
        preCampaignId: null,
        confirmed: true,
      });
      setActiveWaveMeta({
        projectId: parentProject?.id || matchedHierarchyProduct?.projectId || null,
        projectName: parentProjectName,
        productId: matchedHierarchyProduct?.id || product.productId,
        waveId: null,
        waveNumber: matchedHierarchyProduct?.nextWaveNumber || null,
        waveCode: matchedHierarchyProduct?.nextWaveNumber
          ? formatWaveCode(matchedHierarchyProduct.nextWaveNumber)
          : null,
      });
      if (matchedHierarchyProduct) {
        void reserveNextWaveNumber(matchedHierarchyProduct.id)
          .then((nextNum) => {
            setActiveWaveMeta((prev) => ({
              ...prev,
              waveNumber: nextNum,
              waveCode: formatWaveCode(nextNum),
            }));
            void refreshHierarchySnapshot();
          })
          .catch(() => {});
      }
      setGlobalError(null);
      setConflictsFound([]);
      setExtractWarning(undefined);
      setThemedStep5View(null);
      setIsHistoryDrawerOpen(false);
      setAppMode('affiliate');
      try {
        localStorage.setItem(APP_MODE_STORAGE_KEY, 'affiliate');
      } catch {
        // ignore
      }
      setCurrentStep(3);
      showToast(`Batch baru untuk "${briefClone.name}" siap — langsung atur skrip!`, 'success');
    },
    [hierarchySnapshot, refreshHierarchySnapshot]
  );

  const handleDeleteSavedProduct = React.useCallback((productId: string) => {
    if (!productId) return;
    void deleteSavedProduct(productId).catch(() => {});
    setSavedProducts((prev) => prev.filter((p) => p.productId !== productId));
    if (activeProductIdRef.current === productId) {
      setActiveProductId(null);
    }
    const uid = authUserRef.current?.uid;
    if (uid && workspaceCloudEligibleRef.current) {
      void loadFirebaseRuntime()
        .then(({ userCloudMod }) => userCloudMod.deleteUserProductFromCloud(uid, productId))
        .catch(() => {});
    }
    showToast('Produk dihapus dari Pustaka Produk.', 'info');
  }, []);

  // Execute full reset reliably without window.confirm
  const handleConfirmReset = (silentOrEvent?: boolean | unknown) => {
    const isSilent = silentOrEvent === true;
    if (affiliateAnalyzeAbortRef.current) {
      affiliateAnalyzeAbortRef.current.abort();
      affiliateAnalyzeAbortRef.current = null;
    }
    if (affiliateGenerateAbortRef.current) {
      affiliateGenerateAbortRef.current.abort();
      affiliateGenerateAbortRef.current = null;
    }
    if (affiliateRefineAbortRef.current) {
      affiliateRefineAbortRef.current.abort();
      affiliateRefineAbortRef.current = null;
    }
    if (affiliateExtraAbortRef.current) {
      affiliateExtraAbortRef.current.abort();
      affiliateExtraAbortRef.current = null;
    }
    if (affiliateTeleprompterAbortRef.current) {
      affiliateTeleprompterAbortRef.current.abort();
      affiliateTeleprompterAbortRef.current = null;
    }
    currentSessionIdRef.current = null;
    setActiveProductId(null);
    lastUploadedProductImagesRef.current = [];
    lastProductSourceUrlRef.current = undefined;
    setAffiliateStep5State({
      campaignId: null,
      videoId: null,
      step: 'express',
      isSyncing: false,
      syncedFingerprint: null,
      cachedVoCount: 0,
    });
    setProductBrief(INITIAL_BRIEF);
    setConfig(INITIAL_CONFIG);
    setScripts([]);
    setActiveAffiliateScriptIdx(0);
    setVisualModes({});
    setCurrentStep(1);
    setIsBriefApproved(false);
    setAffiliateProjectConfig({
      name: '',
      platform: 'universal',
      preCampaignId: null,
      confirmed: false,
    });
    setGlobalError(null);
    setConflictsFound([]);
    setExtractWarning(undefined);
    setIsInputValid(false);
    analyzeTriggerRef.current = null;
    setResetKey((prev) => prev + 1); // unmount & re-mount InputPanel to wipe its internal fields
    if (!isSilent) {
      showToast('Aplikasi berhasil di-reset ke awal.', 'info');
    }
  };

  const handleOpenQuotaModal = React.useCallback(() => {
    setIsQuotaExhausted(true);
    setQuotaModalOpen(true);
  }, []);

  const handleOpenApiKeyModal = React.useCallback(() => {
    setApiKeyModalOpen(true);
  }, []);

  const handleInputValidityChange = React.useCallback((valid: boolean, trigger: () => void) => {
    setIsInputValid(valid);
    analyzeTriggerRef.current = trigger;
  }, []);

  const handleToggleActiveVisual = React.useCallback(() => {
    handleToggleSingleVisual(
      Math.min(activeAffiliateScriptIdx, Math.max(0, scriptsRef.current.length - 1))
    );
  }, [activeAffiliateScriptIdx, handleToggleSingleVisual]);

  const handleOpenFloatingFromCard = React.useCallback(
    (targetScript: ScriptItem, index: number) => {
      setCreatorPrompterOverride(null);
      handleTriggerFloatingPrompterRef.current(index, targetScript);
    },
    []
  );

  const handleScheduleAffiliateScriptToFocus = React.useCallback(
    (s: ScriptItem, i: number) => {
      handleScheduleScriptToFocusFlowRef.current(
        s,
        i,
        affiliateCardContextRef.current.productBrief.name || s.title
      );
    },
    []
  );

  const handleScheduleCreatorScriptToFocus = React.useCallback(
    (s: ScriptItem, i: number, title: string) => {
      handleScheduleScriptToFocusFlowRef.current(s, i, title);
    },
    []
  );

  const affiliateMaxUnlockedStep: StepNavNumber = isScriptsUnlocked
    ? 5
    : isConfigUnlocked
    ? 3
    : isBriefUnlocked
    ? 2
    : 1;

  const affiliateNavCallbacksRef = React.useRef({
    handleStepClick: (_targetStep: StepNavNumber) => {},
  });

  affiliateNavCallbacksRef.current = {
    handleStepClick: (targetStep: StepNavNumber) => {
      // Stepper pasif: hanya navigasi ke tahap yang sudah tercapai.
      // Kemajuan tahap hanya lewat CTA primer di dalam layar (Buat Brief,
      // Lanjut ke Skrip, Buat Skrip, Generate Voice Over, render di ClipCut).
      const outcome = resolveWorkflowStepClick({
        clickedStep: targetStep,
        currentStep,
        maxUnlockedStep: affiliateMaxUnlockedStep,
      });

      if (outcome === 'stay') return;

      if (outcome === 'blocked_locked') {
        const lockedHint: Record<StepNavNumber, string> = {
          1: 'Isi ide/produk terlebih dahulu.',
          2: 'Brief belum ada. Isi produk lalu ketuk "Buat Brief" di tahap Ide/Produk.',
          3: 'Skrip terkunci. Selesaikan Brief lalu ketuk "Lanjut ke Skrip".',
          4: 'Suara belum tersedia. Buat skrip dulu lewat "Buat Skrip Sekarang".',
          5: 'Visual & Render belum tersedia. Selesaikan tahap Suara terlebih dahulu.',
        };
        showToast(lockedHint[targetStep], 'info');
        return;
      }

      // outcome === 'navigate'
      if (targetStep === 5) {
        // Masuk layar Visual & Render; sinkronisasi kampanye di dalamnya
        // terproteksi fingerprint (tanpa perubahan = tanpa resync).
        handleEnterAffiliateStep5();
        return;
      }
      setCurrentStep(targetStep);
    },
  };

  const affiliateWorkflowNavConfig = React.useMemo<GlobalWorkflowNavProps>(() => {
    const stepMeta: Array<{
      step: StepNavNumber;
      label: string;
      lockedTitle: string;
      isBusy?: boolean;
      busyLabel?: string;
    }> = [
      { step: 1, label: 'Ide/Produk', lockedTitle: 'Ide/Produk', isBusy: isAnalyzing, busyLabel: 'Membuat brief...' },
      { step: 2, label: 'Brief', lockedTitle: 'Brief terkunci. Buat brief dari tahap Ide/Produk terlebih dahulu.' },
      { step: 3, label: 'Skrip', lockedTitle: 'Skrip terkunci. Selesaikan Brief terlebih dahulu.', isBusy: isGenerating, busyLabel: 'Membuat skrip...' },
      { step: 4, label: 'Suara', lockedTitle: 'Suara belum tersedia. Buat skrip terlebih dahulu.' },
      { step: 5, label: 'Visual & Render', lockedTitle: 'Visual & Render belum tersedia. Selesaikan tahap Suara terlebih dahulu.', isBusy: affiliateStep5State.isSyncing, busyLabel: 'Menyiapkan...' },
    ];
    return {
      ariaLabel: 'Tahapan Alur Affiliator KataKlip',
      mode: 'affiliate',
      currentStep,
      steps: stepMeta.map((meta) => {
        const unlocked = isWorkflowStepUnlocked(meta.step, affiliateMaxUnlockedStep);
        return {
          step: meta.step,
          testId: `affiliate-nav-step-${meta.step}`,
          onClick: () => affiliateNavCallbacksRef.current.handleStepClick(meta.step),
          disabled: false,
          locked: !unlocked,
          isBusy: meta.isBusy,
          busyLabel: meta.busyLabel,
          title: !unlocked
            ? meta.lockedTitle
            : meta.step === currentStep
              ? `Tahap aktif: ${meta.label}`
              : `Ke tahap ${meta.label}`,
        };
      }) as GlobalWorkflowNavProps['steps'],
    };
  }, [currentStep, affiliateMaxUnlockedStep, isAnalyzing, isGenerating, affiliateStep5State.isSyncing]);

  const activeWorkflowNav: GlobalWorkflowNavProps | null =
    appMode === 'creator'
      ? creatorWorkflowNavConfig
      : appMode === 'affiliate'
      ? affiliateWorkflowNavConfig
      : null;

  const enhancedWorkflowNav: GlobalWorkflowNavProps | null = activeWorkflowNav
    ? {
        ...activeWorkflowNav,
        onSwitchModeDirect: handleSelectAppMode,
        onOpenModeSelector: handleOpenModeSelector,
        onOpenHistory: () => {
          setIsFocusFlowOpen(false);
          setIsHistoryDrawerOpen(true);
        },
        historyCount: history.length + creatorHistory.length,
        isDeepEditorFocus:
          activeWorkflowNav.currentStep === 5 && clipCutDeepEditorMeta.isDeepEditor,
        deepEditorTitle: clipCutDeepEditorMeta.title,
        onExitDeepEditor: () => clipCutExitDeepEditorRef.current?.(),
        stage5SubSteps:
          activeWorkflowNav.currentStep === 5 && clipCutDeepEditorMeta.stage5SubStage
            ? [
                {
                  id: 'setup',
                  numberLabel: '1',
                  label: 'Siapkan Footage',
                  active: clipCutDeepEditorMeta.stage5SubStage.activeStage === 'setup',
                  completed:
                    clipCutDeepEditorMeta.stage5SubStage.resultsUnlocked &&
                    clipCutDeepEditorMeta.stage5SubStage.activeStage !== 'setup',
                  unlocked: true,
                  onClick: () => clipCutSelectStage5Ref.current?.('setup'),
                },
                {
                  id: 'results',
                  numberLabel: '2',
                  label:
                    clipCutDeepEditorMeta.stage5SubStage.resultsCount > 0
                      ? `Hasil & Render (${clipCutDeepEditorMeta.stage5SubStage.resultsCount})`
                      : 'Hasil & Render',
                  active: clipCutDeepEditorMeta.stage5SubStage.activeStage === 'results',
                  completed: false,
                  unlocked: clipCutDeepEditorMeta.stage5SubStage.resultsUnlocked,
                  isBusy: clipCutDeepEditorMeta.stage5SubStage.isRendering,
                  onClick: () => clipCutSelectStage5Ref.current?.('results'),
                },
              ]
            : undefined,
      }
    : null;

  useRegisterProcessOverlay(
    'affiliate-main',
    appMode === 'affiliate' && (isAnalyzing || isGenerating)
      ? {
          mode: 'affiliate',
          stage: isAnalyzing ? 'brief' : 'script',
          contextSummary: isAnalyzing
            ? activeInputMode === 'url'
              ? 'Ekstraksi tautan produk'
              : activeInputMode === 'images'
              ? 'Analisis visual foto produk'
              : activeInputMode === 'mixed'
              ? 'Gabungan sumber input produk'
              : 'Analisis deskripsi teks produk'
            : `${productBrief.name ? `${productBrief.name} · ` : ''}${config.scriptCount} skrip · ${config.durationSeconds}s`,
          scriptCount: config.scriptCount,
          durationSeconds: config.durationSeconds,
          completedUnits: isGenerating ? scripts.length : undefined,
          totalUnits: isGenerating ? config.scriptCount : undefined,
          priority: 25,
          cancellable: true,
          onCancel: isAnalyzing ? handleCancelAffiliateAnalyze : handleCancelAffiliateGenerate,
        }
      : null
  );

  useRegisterProcessOverlay(
    'affiliate-refine',
    appMode === 'affiliate' && isRefining
      ? {
          mode: 'affiliate',
          stage: 'script_refine',
          contextSummary: productBrief.name ? `${productBrief.name} · Poles Skrip` : 'Poles Naskah Skrip',
          durationSeconds: config.durationSeconds,
          priority: 32,
          cancellable: true,
          onCancel: () => {
            affiliateRefineAbortRef.current?.abort();
            setIsRefining(false);
          },
        }
      : null
  );

  useRegisterProcessOverlay(
    'affiliate-step5-sync',
    appMode === 'affiliate' &&
      currentStep === 5 &&
      affiliateStep5State.isSyncing &&
      !isSendingToClipCut &&
      !batchClipCutProgress
      ? {
          mode: 'affiliate',
          stage: 'step5_sync',
          contextSummary: productBrief.name || 'Edit Video 9:16',
          priority: 28,
          cancellable: false,
        }
      : null
  );

  useRegisterProcessOverlay(
    'clipcut-dispatch',
    isSendingToClipCut || isGeneratingStage4Vo || Boolean(batchClipCutProgress)
      ? (() => {
          const total = batchClipCutProgress?.total ?? 1;
          const completed = batchClipCutProgress?.completed ?? 0;
          const readyCount = batchClipCutProgress?.readyCount ?? completed;
          const failedCount = batchClipCutProgress?.failedCount ?? 0;
          const phase = batchClipCutProgress?.phase;
          const pct = batchClipCutProgress
            ? typeof batchClipCutProgress.percent === 'number'
              ? batchClipCutProgress.percent
              : phase === 'uploading_clipcut'
              ? 92
              : total > 1
              ? Math.max(8, Math.round((completed / Math.max(1, total)) * 100))
              : phase === 'aligning_srt'
              ? 68
              : 32
            : 25;
          const liveStepText = batchClipCutProgress
            ? batchClipCutProgress.detailText ||
              (phase === 'uploading_clipcut'
                ? `Semua ${total} voice over siap — menyiapkan paket ke Edit Video...`
                : phase === 'aligning_srt'
                ? `Menyelaraskan subtitle .srt: ${batchClipCutProgress.currentTitle}`
                : total > 1
                ? `${readyCount} dari ${total} voice over siap${failedCount > 0 ? ` (${failedCount} gagal)` : ''}`
                : `Membuat Voice Over AI: ${batchClipCutProgress.currentTitle}`)
            : 'Menyiapkan Voice Over & subtitle .srt...';
          return {
            mode: appMode === 'creator' ? 'creator' : 'affiliate',
            stage: total > 1 ? 'vo_batch' : 'vo_single',
            contextSummary: batchClipCutProgress?.currentTitle || productBrief.name || 'Generate Voice Over',
            scriptCount: total,
            completedUnits: total > 1 ? readyCount : undefined,
            totalUnits: total > 1 ? total : undefined,
            unitLabel: 'voice over',
            externalPercent: pct,
            liveStepText,
            priority: 42,
            minimizable: total > 1,
            cancellable: Boolean(batchClipCutProgress),
            onCancel: handleCancelBatchClipCut,
          };
        })()
      : null
  );

  return (
    <div className="relative min-h-dvh flex flex-col font-sans transition-colors overflow-x-clip bg-[#E6ECF5] dark:bg-[#05080F] text-[#0F1E45] dark:text-white">
      {/* Top Processing Ambient Indicator */}
      {(isAnalyzing || isGenerating) && (
        <div className="fixed top-0 left-0 right-0 z-50 h-1 bg-gradient-to-r from-[#007AFF] via-[#5856D6] to-[#34C759] animate-pulse shadow-xs" />
      )}

      {/* Centered Focused Studio Frame — Confines Background & Aligns With Menus on Desktop/MacBook */}
      <div
        className={`relative flex-1 flex flex-col w-full max-w-6xl mx-auto lg:border-x lg:border-slate-200/85 dark:lg:border-zinc-800/85 lg:shadow-[0_0_55px_-18px_rgba(15,30,69,0.14)] overflow-x-clip ${GLOBAL_THEME_SURFACES.canvas}`}
      >
        {/* Unified Reusable Global Background (ModeSelector, Affiliator, Konten Kreator) */}
        <GlobalBackground activeMode={appMode} />

      {/* Unified Sticky Top Stack: App Header + Mobile Slim Stepper (<lg) */}
      <div className={`sticky top-0 ${settingsSheetOpen ? 'z-[60]' : 'z-40'}`}>
        <Header
          isEmbeddedInStickyTop={true}
          user={authUser}
          onSignInGoogle={() => void handleSignInGoogle()}
          onLogout={authUser ? () => void handleLogoutGoogle() : undefined}
          isCloudSynced={isCloudSynced}
          focusSession={focusSession}
          focusTasks={focusTasks}
          onSelectFocusTaskId={setActiveVaultTaskId}
          todayFocusDoneCount={todayFocusDoneCount}
          todayFocusTotalCount={todayFocusTasks.length}
          focusAudioPrefs={audioPrefs}
          onUpdateFocusAudioPrefs={handleUpdateAudioPrefs}
          activeProcessLabel={activeProcessLabel}
          onOpenFocusFlowSettings={(tab = 'vault') => {
            setFocusFlowTab(tab);
            setIsFocusFlowOpen(true);
          }}
          onOpenApiKey={() => setApiKeyModalOpen(true)}
          onOpenHistory={() => {
            setIsFocusFlowOpen(false);
            setIsHistoryDrawerOpen(true);
          }}
          historyCount={history.length + creatorHistory.length}
          affiliateHistoryCount={history.length}
          creatorHistoryCount={creatorHistory.length}
          hasApiKey={Boolean(apiKey || serverHasKey)}
          apiKeyCount={parseApiKeys(apiKey).length}
          settingsSheetOpen={settingsSheetOpen}
          onToggleSettingsSheet={setSettingsSheetOpen}
          activeMode={appMode}
          onOpenModeSelector={handleOpenModeSelector}
          onSwitchModeDirect={(nextMode) => {
            handleSelectAppMode(nextMode);
          }}
          onOpenFreshReset={() => setFreshResetModalOpen(true)}
        />
        {enhancedWorkflowNav && (
          <GlobalWorkflowNav {...enhancedWorkflowNav} variant="topbar" />
        )}
      </div>

      {/* Toast Notification (Compact, supports optional Lihat Hasil CTA & tap-to-dismiss) */}
      {toastMessage && (
        <div
          style={
            appMode === null
              ? { bottom: 'max(1.25rem, env(safe-area-inset-bottom))' }
              : { bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }
          }
          className="fixed inset-x-0 mx-auto max-w-md z-50 flex items-center justify-center pointer-events-none px-4"
        >
          <div className="flex items-center gap-2 pl-3.5 pr-2 py-1.5 rounded-full shadow-lg border border-slate-200 dark:border-zinc-800 text-xs font-semibold bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-sm text-slate-900 dark:text-white pointer-events-auto animate-in fade-in slide-in-from-bottom-2 duration-150 max-w-full">
            <button
              type="button"
              title="Ketuk untuk tutup"
              onClick={() => {
                if (toastTimerRef.current !== null) {
                  window.clearTimeout(toastTimerRef.current);
                  toastTimerRef.current = null;
                }
                setToastMessage(null);
              }}
              className="flex items-center gap-2 min-w-0 text-left cursor-pointer py-0.5 pr-1"
            >
              {toastMessage.type === 'success' && <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />}
              {toastMessage.type === 'error' && <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />}
              {toastMessage.type === 'info' && <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />}
              <span className="truncate">{toastMessage.text}</span>
            </button>
            {toastMessage.actionLabel && toastMessage.onAction && (
              <button
                type="button"
                data-testid="toast-action-cta"
                onClick={() => {
                  const fn = toastMessage.onAction;
                  if (toastTimerRef.current !== null) {
                    window.clearTimeout(toastTimerRef.current);
                    toastTimerRef.current = null;
                  }
                  setToastMessage(null);
                  fn?.();
                }}
                className="h-7 px-2.5 rounded-full bg-[#1677FF] hover:bg-[#1262D6] text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {toastMessage.actionLabel}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Container - Full-Height Desktop Left Sidebar Rail (lg+) & Mobile Canvas */}
      <main
        style={
          appMode === null
            ? { paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }
            : undefined
        }
        className={`relative z-10 flex-1 flex flex-col w-full mx-auto ${
          appMode === null
            ? 'max-w-4xl px-4 pt-3 sm:px-6 sm:pt-6 justify-center'
            : 'px-3.5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-5 sm:pt-5 lg:p-0'
        }`}
      >
        {/* ========================================================= */}
        {/* WORKSPACE UTAMA GAGASWARA                                */}
        {/* ========================================================= */}
        <div
          className={
            appMode !== null
              ? 'flex-1 w-full flex flex-col lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-0 lg:items-stretch'
              : 'flex-1 w-full flex flex-col'
          }
        >
          {enhancedWorkflowNav && (
            <GlobalWorkflowNav {...enhancedWorkflowNav} variant="sidebar" />
          )}
          <div
            className={`min-w-0 w-full flex-1 flex flex-col ${
              appMode !== null ? 'lg:px-7 lg:py-6' : ''
            }`}
          >
            {/* Global Error Banner */}
            {globalError && (
              <div className="mb-3.5 p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start justify-between gap-3 text-rose-900 text-xs">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{globalError}</span>
                </div>
                <button
                  onClick={() => setGlobalError(null)}
                  className="text-xs font-semibold text-rose-700 hover:underline shrink-0 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            )}
            {isInSteps1To4 &&
              backgroundClipcutJob &&
              backgroundClipcutJob.id !== dismissedBgJobId &&
              (() => {
                const isRunning =
                  backgroundClipcutJob.status === 'queued' ||
                  backgroundClipcutJob.status === 'running';
                const isCompleted = backgroundClipcutJob.status === 'completed';
                const isFailed = backgroundClipcutJob.status === 'failed';
                const pct = Math.max(
                  6,
                  Math.min(99, Math.round(backgroundClipcutJob.progress_pct || 10))
                );
                return (
                  <div
                    data-testid="clipcut-background-render-banner"
                    className={`mb-3 rounded-2xl border px-3.5 py-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2.5 text-xs ${
                      isCompleted
                        ? 'bg-emerald-50/95 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-950 dark:text-emerald-100'
                        : isFailed
                          ? 'bg-rose-50/95 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-950 dark:text-rose-100'
                          : 'bg-white/95 dark:bg-[#141A29]/95 border-blue-200 dark:border-sky-800/60 text-slate-900 dark:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          isCompleted
                            ? 'bg-emerald-600 text-white'
                            : isFailed
                              ? 'bg-rose-600 text-white'
                              : 'bg-blue-600 text-white'
                        }`}
                      >
                        {isRunning ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isCompleted ? (
                          <CheckCircle className="w-4 h-4" />
                        ) : (
                          <Film className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-extrabold truncate">
                            {isCompleted
                              ? `Video selesai dirender: ${backgroundClipcutJob.video_title || backgroundClipcutJob.proyek_key}`
                              : isFailed
                                ? `Render gagal: ${backgroundClipcutJob.video_title || backgroundClipcutJob.proyek_key}`
                                : `Merender Video ${pct}% · ${backgroundClipcutJob.video_title || backgroundClipcutJob.proyek_key}`}
                          </span>
                        </div>
                        {isRunning && (
                          <div className="h-1.5 w-full max-w-xs rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full rounded-full bg-blue-600 dark:bg-sky-400 transition-[width] duration-300"
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {backgroundClipcutJob.campaign_id && (
                        <button
                          type="button"
                          onClick={() => {
                            openClipcutInGagaswaraTheme({
                              campaignId: backgroundClipcutJob.campaign_id || '',
                              videoId: backgroundClipcutJob.video_id || null,
                              step: 'results',
                              sourceOrigin:
                                appMode === 'creator' ? 'gagaswara_creator' : undefined,
                            });
                          }}
                          className="min-h-[34px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <span>{isRunning ? 'Pantau Hasil' : 'Lihat Hasil'}</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!isRunning && (
                        <button
                          type="button"
                          aria-label="Tutup banner render"
                          onClick={() => {
                            seenActiveBgJobIdRef.current = null;
                            setDismissedBgJobId(backgroundClipcutJob.id);
                          }}
                          className="w-8 h-8 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}
            {/* ========================================================= */}
            {/* TAMPILAN HASIL VIDEO BERANDA BERTEMA GAGASUARA (TANPA STUDIO TERPISAH) */}
            {/* ========================================================= */}
            {appMode === null && themedStep5View && (
              <div className="animate-page-enter flex-1 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="themed-step5-back-home-btn"
                    onClick={() => {
                      const restoreMode = themedStep5View.returnHubMode;
                      setThemedStep5View(null);
                      if (restoreMode) {
                        setHomeHubRestoreTarget({
                          mode: restoreMode,
                          tab: 'videos',
                          token: Date.now(),
                        });
                      }
                    }}
                    className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${GLOBAL_THEME_SURFACES.secondaryBtn}`}
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Kembali ke Beranda</span>
                  </button>
                  <span
                    className={`text-xs font-extrabold ${
                      themedStep5View.modeAccent === 'creator'
                        ? 'text-violet-700 dark:text-violet-300'
                        : 'text-[#1677FF] dark:text-sky-300'
                    }`}
                  >
                    {themedStep5View.modeAccent === 'creator'
                      ? 'Video Hasil Kreator 9:16'
                      : 'Video Hasil Affiliator 9:16'}
                  </span>
                </div>

                <ErrorBoundary
                  onReset={() => {
                    setThemedStep5View(null);
                  }}
                >
                  <React.Suspense
                    fallback={
                      <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                        <Loader2
                          className={`w-4 h-4 animate-spin ${
                            themedStep5View.modeAccent === 'creator'
                              ? 'text-violet-600'
                              : 'text-blue-600'
                          }`}
                        />
                        <span>Memuat ruang video KataKlip...</span>
                      </div>
                    }
                  >
                    <ClipCutSuite
                      isOpen={true}
                      embedded={true}
                      modeAccent={themedStep5View.modeAccent}
                      initialTarget={{
                        campaignId: themedStep5View.campaignId,
                        videoId: themedStep5View.videoId,
                        step: themedStep5View.step,
                        patternPromptToken: themedStep5View.patternPromptToken,
                        navToken: themedStep5View.navToken,
                      }}
                      onCloseSuite={() => setThemedStep5View(null)}
                      onBackToScripts={() => setThemedStep5View(null)}
                      onOpenProjectHub={() => setIsHistoryDrawerOpen(true)}
                      onSwitchCampaign={(nextCid) =>
                        setThemedStep5View((prev) =>
                          prev
                            ? { ...prev, campaignId: nextCid, videoId: null, navToken: Date.now() }
                            : prev
                        )
                      }
                      onRegisterBackHandler={registerClipCutBackHandler}
                    />
                  </React.Suspense>
                </ErrorBoundary>
              </div>
            )}

            {/* ========================================================= */}
            {/* HALAMAN PEMILIHAN JALUR (Pertama kali / saat Ganti Jalur) */}
            {/* ========================================================= */}
            {appMode === null && !themedStep5View && (() => {
              const latestAffSession = history[0];
              const hasActiveAffDraft = Boolean(
                scripts.length > 0 || productBrief.name?.trim() || productBrief.description?.trim()
              );
              const affiliateResume = hasActiveAffDraft
                ? {
                    title: productBrief.name?.trim() || 'Draf Affiliator Aktif',
                    subtitle:
                      scripts.length > 0
                        ? `${scripts.length} variasi skrip siap · Tahap ${currentStep}/5`
                        : `Brief produk siap · Tahap ${currentStep}/5`,
                  }
                : latestAffSession
                ? {
                    title: latestAffSession.productName,
                    subtitle: `${latestAffSession.scripts.length} variasi skrip tersimpan`,
                  }
                : null;

              return (
                <ModeSelector
                  onSelectMode={handleSelectAppMode}
                  recentCreatorProjects={getIncompleteCreatorProjects(creatorProjectsList)}
                  affiliateResume={affiliateResume}
                  onResumeAffiliate={() => {
                    if (hasActiveAffDraft) {
                      handleSelectAppMode('affiliate');
                      if (scripts.length > 0) setCurrentStep(4);
                      else if (isBriefApproved) setCurrentStep(3);
                      else if (isBriefUnlocked) setCurrentStep(2);
                    } else if (latestAffSession) {
                      handleSelectAppMode('affiliate');
                      handleLoadSession(latestAffSession);
                    }
                  }}
                  affiliateHistory={history}
                  pinnedAffiliateIds={pinnedAffiliateIds}
                  onLoadAffiliateSession={(sess) => {
                    handleSelectAppMode('affiliate');
                    handleLoadSession(sess);
                  }}
                  onDeleteAffiliateSession={handleDeleteHistorySession}
                  onDeleteAffiliateSessions={handleDeleteHistorySessions}
                  onClearAffiliateHistory={handleClearAllHistory}
                  onTogglePinAffiliate={handleTogglePinAffiliateHistory}
                  onRenameAffiliateSession={handleRenameAffiliateHistorySession}
                  onCopyAffiliateSession={handleCopyAffiliateHistorySession}
                  onDuplicateAffiliateSession={(sess) => {
                    handleSelectAppMode('affiliate');
                    handleDuplicateAffiliateHistorySession(sess);
                  }}
                  creatorHistory={creatorHistory}
                  pinnedCreatorIds={pinnedCreatorIds}
                  onLoadCreatorSession={handleLoadCreatorHistorySession}
                  onDeleteCreatorSession={handleDeleteCreatorHistorySession}
                  onDeleteCreatorSessions={handleDeleteCreatorHistorySessions}
                  onClearCreatorHistory={handleClearAllCreatorHistory}
                  onTogglePinCreator={handleTogglePinCreatorHistory}
                  onRenameCreatorSession={handleRenameCreatorHistorySession}
                  onCopyCreatorSession={handleCopyCreatorHistorySession}
                  onDuplicateCreatorSession={handleDuplicateCreatorHistorySession}
                  onResumeCreatorProject={(projectId) => {
                    setRequestedCreatorProjectId(projectId);
                    handleSelectAppMode('creator');
                  }}
                  onOpenRecentClipcutVideo={(campaignId, videoId, step, sourceOrigin) => {
                    openClipcutInGagaswaraTheme({
                      campaignId,
                      videoId,
                      step,
                      sourceOrigin,
                      fromHome: true,
                    });
                  }}
                  onClipcutCampaignDeleted={handleClipCutCampaignDeleted}
                  activeClipcutCampaignIds={activeClipcutCampaignIds}
                  initialHubMode={homeHubRestoreTarget}
                  savedProducts={savedProducts}
                  onStartNewBatchFromProduct={handleStartNewBatchFromProduct}
                  onDeleteSavedProduct={handleDeleteSavedProduct}
                />
              );
            })()}

            {/* ========================================================= */}
            {/* JALUR KONTEN KREATOR (Lazy-loaded & tetap terisolasi)      */}
            {/* ========================================================= */}
            <div className={appMode === 'creator' ? 'flex-1 flex flex-col' : 'hidden'}>
              {hasActivatedCreator && (
                <ErrorBoundary onReset={handleOpenModeSelector}>
                  <React.Suspense
                    fallback={
                      <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                        <Loader2 className="w-4 h-4 animate-spin text-purple-600" />
                        <span>Menyiapkan ruang kerja Konten Kreator...</span>
                      </div>
                    }
                  >
                    <CreatorFlow
                      isActive={appMode === 'creator'}
                      apiKey={apiKey}
                      hasApiKey={Boolean(apiKey?.trim() || serverHasKey)}
                      preferredModel={selectedModel}
                      requestedProjectId={requestedCreatorProjectId}
                      onConsumeRequestedProject={() => setRequestedCreatorProjectId(null)}
                      onExitCreator={handleOpenModeSelector}
                      onAiError={(err, fallbackMsg) => handleAiActionError(err, fallbackMsg, false)}
                      onRequireApiKey={() => setApiKeyModalOpen(true)}
                      onShowToast={showToast}
                      onCopyText={handleCopyText}
                      onProjectsListChange={setCreatorProjectsList}
                      voiceOverSettings={voiceOverSettings}
                      personalVoiceProfiles={personalVoiceProfiles}
                      onOpenVoiceOverSettings={() =>
                        setVoiceOverModalState({
                          isOpen: true,
                          initialText: '',
                          scriptId: undefined,
                          scriptTitle: undefined,
                          scriptNumber: undefined,
                          productName: undefined,
                          openFromAccountMenu: true,
                        })
                      }
                      onQuotaExhausted={() => {
                        setIsQuotaExhausted(true);
                        setQuotaModalOpen(true);
                      }}
                      onOpenFullTeleprompter={(items, activeIdx, briefStub) => {
                        setCreatorPrompterOverride({ scripts: items, productBrief: briefStub });
                        setFloatingPrompterState((prev) => ({ ...prev, isOpen: false, conceptIndex: -1 }));
                        stopAndroidFloatingPrompter();
                        setTeleprompterState((prev) => ({
                          isOpen: true,
                          initialConceptIndex: activeIdx,
                          openToken: prev.openToken + 1,
                        }));
                      }}
                      onOpenFloatingPrompter={(items, activeIdx, briefStub) => {
                        setCreatorPrompterOverride({ scripts: items, productBrief: briefStub });
                        handleTriggerFloatingPrompter(activeIdx, items[activeIdx]);
                      }}
                      creatorHistory={creatorHistory}
                      onRecordCreatorHistory={handleRecordCreatorHistory}
                      onLoadCreatorHistory={handleLoadCreatorHistorySession}
                      onDeleteCreatorHistory={handleDeleteCreatorHistorySession}
                      onDeleteCreatorHistories={handleDeleteCreatorHistorySessions}
                      onClearCreatorHistory={handleClearAllCreatorHistory}
                      pinnedCreatorHistoryIds={pinnedCreatorIds}
                      onTogglePinCreatorHistory={handleTogglePinCreatorHistory}
                      onRenameCreatorHistory={handleRenameCreatorHistorySession}
                      onCopyCreatorHistory={handleCopyCreatorHistorySession}
                      onDuplicateCreatorHistory={handleDuplicateCreatorHistorySession}
                      requestedHistoryProject={requestedCreatorHistoryProject}
                      onConsumeRequestedHistoryProject={() => setRequestedCreatorHistoryProject(null)}
                      onRegisterAndroidBackHandler={handleRegisterCreatorBackHandler}
                      onWorkflowNavChange={setCreatorWorkflowNavConfig}
                      historyJumpToken={creatorHistoryJumpToken}
                      onOpenProjectHub={openGlobalProjectHub}
                      onScheduleFocus={handleScheduleCreatorScriptToFocus}
                      scheduledContentIds={scheduledContentIds}
                      onSendToClipCut={handleSendCreatorScriptToClipCut}
                      isSendingToClipCut={isSendingToClipCut}
                      onBatchSendToClipCut={handleBatchExportCreatorToClipCut}
                      onBatchGenerateVoStage4={handleBatchGenerateCreatorVoStage4}
                      isGeneratingStage4={isGeneratingStage4Vo}
                      onDownloadAllStage4={handleDownloadAllCreatorStage4}
                      isDownloadingStage4={isDownloadingStage4Zip}
                      stage4DownloadProgress={stage4DownloadProgress}
                      batchClipCutProgress={batchClipCutProgress}
                      onCancelBatchClipCut={handleCancelBatchClipCut}
                      voCacheRefreshToken={voCacheRefreshToken}
                      batchVoIssues={batchVoIssues}
                      onDismissBatchVoIssues={() => setBatchVoIssues(null)}
                      onEnterEditVideo={handleEnterCreatorStep5}
                      isEnteringEditVideo={creatorStep5State.isSyncing}
                      externalStepTarget={creatorStepJumpTarget}
                      renderStep5Workspace={(proj, onBackToScripts) => {
                        const isSameProj = creatorStep5State.projectId === proj.projectId;
                        const crTitle =
                          proj.brief?.topicAndCore?.workingTitle ||
                          proj.brief?.topicAndCore?.mainTopic ||
                          proj.projectName ||
                          'Proyek Kreator';
                        const crItems = proj.scriptVersions.map((ver) =>
                          creatorScriptVersionToScriptItem(ver, proj)
                        );
                        const crMapped = mapCreatorSettingsToClipCutSettings(
                          proj.scriptSettings,
                          proj.brief
                        );
                        const crFp = buildGagaswaraSyncFingerprint({
                          gagaswaraProjectId: `creator:${proj.projectId}`,
                          campaignTitle: crTitle,
                          scripts: crItems,
                          voiceOverSettings,
                          platformTarget: crMapped.platform_target,
                          ritmeEditing: crMapped.ritme_editing,
                          gayaEdit: crMapped.gaya_edit,
                          ctaJenis: crMapped.cta_jenis,
                        });
                        return (
                          <ErrorBoundary onReset={onBackToScripts}>
                            <React.Suspense
                              fallback={
                                <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                                  <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
                                  <span>Memuat editor video KataKlip...</span>
                                </div>
                              }
                            >
                              <ClipCutSuite
                                isOpen={true}
                                embedded={true}
                                modeAccent="creator"
                                initialTarget={
                                  isSameProj && creatorStep5State.campaignId
                                    ? {
                                        campaignId: creatorStep5State.campaignId,
                                        videoId: creatorStep5State.videoId,
                                        step: creatorStep5State.step,
                                        patternPromptToken: creatorStep5State.patternPromptToken,
                                        navToken: creatorStep5State.navToken,
                                      }
                                    : null
                                }
                                onBackToScripts={onBackToScripts}
                                onCloseSuite={onBackToScripts}
                                onOpenProjectHub={() => setIsHistoryDrawerOpen(true)}
                                onStepStateChange={
                                  appMode === 'creator' ? handleClipCutStepStateChange : undefined
                                }
                                onRegisterBackHandler={registerClipCutBackHandler}
                                expressSyncInfo={{
                                  isSyncing: isSameProj ? creatorStep5State.isSyncing : true,
                                  syncedScriptsCount: proj.scriptVersions.length,
                                  cachedVoCount: isSameProj ? creatorStep5State.cachedVoCount : 0,
                                  hasStaleScripts:
                                    isSameProj &&
                                    Boolean(creatorStep5State.syncedFingerprint) &&
                                    creatorStep5State.syncedFingerprint !== crFp,
                                  onGenerateMissingVo: () =>
                                    void handleBatchExportCreatorToClipCut(proj),
                                  batchProgress: batchClipCutProgress,
                                  onCancelBatch: handleCancelBatchClipCut,
                                }}
                              />
                            </React.Suspense>
                          </ErrorBoundary>
                        );
                      }}
                    />
                  </React.Suspense>
                </ErrorBoundary>
              )}
            </div>

        {/* ========================================================= */}
        {/* JALUR AFFILIATOR: Tampil Utuh 1 Halaman Sesuai Tahap      */}
        {/* ========================================================= */}
        <div className={appMode === 'affiliate' ? 'flex-1 flex flex-col space-y-4' : 'hidden'}>
          {(affiliateProjectConfig.confirmed || currentStep >= 2) && (
            <HierarchyBreadcrumb
              mode="affiliate"
              projectName={activeWaveMeta.projectName || affiliateProjectConfig.name || productBrief.name}
              productName={
                affiliateProjectConfig.productName || (currentStep >= 2 ? productBrief.name : '')
              }
              waveCode={activeWaveMeta.waveCode}
              waveNumber={activeWaveMeta.waveNumber}
              scriptCount={scripts.length > 0 ? scripts.length : null}
              trailing={currentStep === 5 ? clipcutProjectMenuNode : null}
              onClickProject={openGlobalProjectHub}
              onClickProduct={() => setCurrentStep(1)}
              onClickWave={() => setCurrentStep(scripts.length > 0 ? 4 : 3)}
              onNewWave={() => {
                const matchedProd =
                  (activeProductId
                    ? savedProducts.find((p) => p.productId === activeProductId)
                    : undefined) ||
                  savedProducts.find(
                    (p) =>
                      normalizeProductLookupKey(p.name) ===
                      normalizeProductLookupKey(productBrief.name || affiliateProjectConfig.productName || '')
                  );
                if (matchedProd) {
                  handleStartNewBatchFromProduct(matchedProd);
                } else {
                  setCurrentStep(1);
                  setAffiliateProjectConfig((prev) => ({ ...prev, confirmed: false }));
                }
              }}
            />
          )}
          {/* TAHAP 1 IDE/PRODUK: GERBANG PROYEK TUNGGAL -> SUMBER INFO PRODUK + RIWAYAT SKRIP */}
          {currentStep === 1 && (
            <div className="animate-page-enter flex-1 flex flex-col">
              {!affiliateProjectConfig.confirmed ? (
                <PageOneProjectGateCard
                  mode="affiliate"
                  initialName={affiliateProjectConfig.name}
                  initialProductName={affiliateProjectConfig.productName || ''}
                  initialPlatform={affiliateProjectConfig.platform}
                  onConfirmProject={handleConfirmAffiliateProject}
                  savedProducts={savedProducts}
                  productStatsById={productStatsById}
                  onStartNewBatchFromProduct={handleStartNewBatchFromProduct}
                  onDeleteSavedProduct={handleDeleteSavedProduct}
                  existingProjects={affiliateSavedCampaigns.map((c) => ({
                    id: c.id,
                    title: c.nama_produk || c.title,
                    subtitle: `${formatPlatformLabel(c.platform_target || 'universal')} · ${c.progres?.total_video || 0} video`,
                    onSelect: () => {
                      const nextName = c.nama_produk || c.title;
                      const nextPlatform = c.platform_target || 'universal';
                      if (c.gagaswara_project_id?.startsWith('aff:')) {
                        currentSessionIdRef.current = c.gagaswara_project_id.slice(4);
                      } else if (!currentSessionIdRef.current) {
                        currentSessionIdRef.current = createHistorySessionId();
                      }
                      setProductBrief((prev) => ({
                        ...prev,
                        name: nextName,
                        platform: formatPlatformLabel(nextPlatform),
                      }));
                      setAffiliateProjectConfig({
                        name: nextName,
                        platform: nextPlatform,
                        preCampaignId: c.id,
                        confirmed: true,
                      });
                      setAffiliateStep5State((prev) => ({
                        ...prev,
                        campaignId: c.id,
                      }));
                    },
                  }))}
                  onOpenProjectHub={openGlobalProjectHub}
                  historyCount={history.length}
                />
              ) : (
                <InputPanel
                  key={`input-panel-${resetKey}`}
                  onAnalyze={handleAnalyzeInput}
                  isAnalyzing={isAnalyzing}
                  disabled={isGenerating || isRefining}
                  onValidityChange={handleInputValidityChange}
                  projectHeader={
                    <PageOneActiveProjectBar
                      mode="affiliate"
                      projectName={affiliateProjectConfig.name || productBrief.name}
                      platform={affiliateProjectConfig.platform}
                      onChangeProject={() =>
                        setAffiliateProjectConfig((prev) => ({
                          ...prev,
                          confirmed: false,
                        }))
                      }
                    />
                  }
                  bottomSection={
                    <button
                      type="button"
                      data-testid="affiliate-open-project-hub-btn"
                      onClick={openGlobalProjectHub}
                      className={`${GLOBAL_THEME_SURFACES.accordionCard} w-full min-w-0 max-w-5xl mx-auto px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50/80 dark:hover:bg-zinc-900/60 transition-colors cursor-pointer`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <History className="w-4 h-4 shrink-0 text-blue-600 dark:text-sky-400" />
                        <span className="text-xs font-bold text-[#0F1E45] dark:text-white truncate">
                          Pusat Proyek &amp; Riwayat
                        </span>
                        {history.length > 0 && (
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums shrink-0">
                            ({history.length})
                          </span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-sky-400 whitespace-nowrap shrink-0">
                        <span>Buka Arsip</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  }
                />
              )}
            </div>
          )}

          {/* TAHAP 2 BRIEF: PRODUCT BRIEF TERVERIFIKASI (Muncul setelah analisis) */}
          {currentStep === 2 && isBriefUnlocked && (
            <div className="animate-page-enter flex-1 flex flex-col">
              <ErrorBoundary onReset={() => setCurrentStep(1)}>
                <React.Suspense
                  fallback={
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      <span>Memuat editor brief...</span>
                    </div>
                  }
                >
                  <ProductBriefEditor
                    brief={productBrief}
                    onChange={setProductBrief}
                    conflicts={conflictsFound}
                    onDismissConflict={() => setConflictsFound([])}
                    warning={extractWarning}
                    onApprove={handleApproveBrief}
                  />
                </React.Suspense>
              </ErrorBoundary>
            </div>
          )}

          {/* TAHAP 3 SKRIP: PENGATURAN GENERATOR (setelah 'Lanjut ke Skrip') */}
          {currentStep === 3 && isConfigUnlocked && (
            <div className="animate-page-enter flex-1 flex flex-col gap-3">
              {/* Ringkasan brief lipat: konteks tanpa memenuhi layar Skrip */}
              <details
                data-testid="affiliate-brief-summary"
                className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-[#141A29] px-4 py-3"
              >
                <summary className="text-xs font-bold text-[#0F1E45] dark:text-white cursor-pointer">
                  Ringkasan Brief{productBrief.name ? ` · ${productBrief.name}` : ''}
                </summary>
                <div className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                  {productBrief.description && <p>{productBrief.description}</p>}
                  {productBrief.audience && <p><span className="font-semibold">Audiens:</span> {productBrief.audience}</p>}
                  {(productBrief.features?.length ?? 0) > 0 && (
                    <p><span className="font-semibold">Fitur:</span> {productBrief.features.slice(0, 5).join(' · ')}</p>
                  )}
                  <button
                    type="button"
                    onClick={() => setCurrentStep(2)}
                    className="font-bold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Edit brief
                  </button>
                </div>
              </details>
              <ErrorBoundary onReset={() => setCurrentStep(2)}>
                <React.Suspense
                  fallback={
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      <span>Memuat pengaturan skrip...</span>
                    </div>
                  }
                >
                  <GeneratorConfigPanel
                    config={config}
                    onChange={setConfig}
                    onGenerate={handleGenerateScripts}
                    isGenerating={isGenerating}
                    disabled={isAnalyzing}
                    productBrief={productBrief}
                    hasApiKey={Boolean(apiKey || serverHasKey)}
                    onRequireAuthOrKey={() => setApiKeyModalOpen(true)}
                  />
                </React.Suspense>
              </ErrorBoundary>
            </div>
          )}

          {/* TAHAP 4 SUARA: hasil skrip + panel VO (streaming/siap) */}
          {currentStep === 4 && isScriptsUnlocked && (
            <div className="animate-page-enter flex-1 flex flex-col gap-3.5">

              {/* Satu Bar Progres Streaming Tunggal yang Tenang & Tidak Duplikatif */}
              {isGenerating && (() => {
                const totalTarget = Math.max(1, config.scriptCount);
                const doneCount = Math.min(scripts.length, totalTarget);
                const pct = Math.max(8, Math.min(100, Math.round((doneCount / totalTarget) * 100)));
                return (
                  <div
                    data-testid="affiliate-streaming-progress"
                    className="bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 rounded-2xl px-4 py-3 shadow-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0 font-semibold text-[#0F1E45] dark:text-white">
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-sky-400 shrink-0" />
                        <span className="truncate">
                          {scripts.length === 0
                            ? 'Sedang menulis variasi skrip pertama...'
                            : `Sedang meracik variasi skrip ke-${Math.min(scripts.length + 1, totalTarget)}...`}
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-blue-700 dark:text-sky-300 tabular-nums whitespace-nowrap shrink-0">
                        {doneCount}/{totalTarget} siap
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        style={{ width: `${pct}%` }}
                        className="h-full rounded-full bg-blue-600 dark:bg-sky-400 transition-[width] duration-300"
                      />
                    </div>
                  </div>
                );
              })()}

              {/* Live Card Skeleton Preview saat skrip pertama sedang dirancang */}
              {isGenerating && scripts.length === 0 && (
                <ScriptSkeletonPreview mode="affiliate" scriptCount={config.scriptCount} />
              )}

              {/* Switcher Antar Skrip Informasional + Loncat Cepat + Kartu Studio */}
              {scripts.length > 0 && (() => {
                const safeAffiliateIdx = Math.min(
                  activeAffiliateScriptIdx,
                  Math.max(0, scripts.length - 1)
                );
                const activeScript = scripts[safeAffiliateIdx];
                const currentAffiliateProjectKey = resolveAffiliateGagaswaraProjectId();
                const scopedAffiliateVoIssues =
                  batchVoIssues &&
                  batchVoIssues.scope === 'affiliate' &&
                  batchVoIssues.projectKey === currentAffiliateProjectKey &&
                  batchVoIssues.total === scripts.length
                    ? batchVoIssues
                    : null;

                return (
                  <div className="flex-1 flex flex-col gap-3">
                    {scopedAffiliateVoIssues && (
                      <BatchVoReadinessBanner
                        issues={scopedAffiliateVoIssues}
                        isRetrying={
                          isSendingToClipCut ||
                          isGeneratingStage4Vo ||
                          Boolean(batchClipCutProgress)
                        }
                        onRetryFailed={() => {
                          if (scopedAffiliateVoIssues.mode === 'stage4_only') {
                            void handleBatchGenerateAffiliateVoStage4();
                            return;
                          }
                          void handleBatchExportAffiliateToClipCut();
                        }}
                        onDismiss={() => setBatchVoIssues(null)}
                      />
                    )}
                    {activeScript && (
                      <React.Suspense fallback={<ScriptSkeletonPreview mode="affiliate" compact />}>
                        <ScriptCard
                          key={activeScript.id || safeAffiliateIdx}
                          script={activeScript}
                          index={safeAffiliateIdx}
                          productName={productBrief.name}
                          layoutVariant="split"
                          showVisualDetails={Boolean(visualModes[safeAffiliateIdx])}
                          onToggleVisualDetails={handleToggleActiveVisual}
                          onCopyText={handleCopyText}
                          onRegenerate={handleRegenerateScript}
                          onRefine={handleRefineScript}
                          isRefining={isRefining}
                          onOpenPrompter={handleOpenSingleTeleprompter}
                          onOpenFloatingPrompter={handleOpenFloatingFromCard}
                          voiceOverSettings={voiceOverSettings}
                          personalVoiceProfiles={personalVoiceProfiles}
                          onOpenVoiceOverSettings={() =>
                            setVoiceOverModalState({
                              isOpen: true,
                              initialText: '',
                              scriptId: undefined,
                              scriptTitle: undefined,
                              scriptNumber: undefined,
                              productName: productBrief.name || undefined,
                              openFromAccountMenu: true,
                            })
                          }
                          apiKey={apiKey}
                          hasApiKey={Boolean(apiKey?.trim() || serverHasKey)}
                          onQuotaExhausted={handleOpenQuotaModal}
                          onRequireApiKey={handleOpenApiKeyModal}
                          onShowToast={showToast}
                          onGenerateExtra={handleGenerateScriptExtra}
                          onUpdateScript={handleUpdateScript}
                          onScheduleFocus={handleScheduleAffiliateScriptToFocus}
                          isScheduledForFocus={scheduledContentIds.has(
                            sanitizeFirestoreDocId(activeScript.id || activeScript.title, 'scr')
                          )}
                          totalScriptCount={scripts.length}
                          scriptTitles={scripts.map((s, sIdx) =>
                            toPureIndonesianTitle(
                              cleanConceptTitle(s?.title || '') || s?.angle,
                              `Konsep Skrip ${sIdx + 1}`
                            )
                          )}
                          onSelectScriptIndex={setActiveAffiliateScriptIdx}
                          onSendToClipCut={(s, audioBlob) =>
                            handleSendAffiliateScriptToClipCut(s, audioBlob, safeAffiliateIdx)
                          }
                          onSendAllToClipCut={() => void handleBatchExportAffiliateToClipCut()}
                          isSendingToClipCut={isSendingToClipCut}
                          clipCutProgress={batchClipCutProgress}
                          onCancelClipCut={handleCancelBatchClipCut}
                          voCacheRefreshToken={voCacheRefreshToken}
                          batchVoReadiness={
                            batchVoIssues &&
                            batchVoIssues.scope === 'affiliate' &&
                            batchVoIssues.projectKey === resolveAffiliateGagaswaraProjectId() &&
                            batchVoIssues.total === scripts.length
                              ? {
                                  readyCount: batchVoIssues.readyCount,
                                  total: batchVoIssues.total,
                                  failedCount: batchVoIssues.failedItems.length,
                                }
                              : null
                          }
                          onGenerateAllVoStage4={(opts) =>
                            void handleBatchGenerateAffiliateVoStage4(opts)
                          }
                          isGeneratingAllStage4={isGeneratingStage4Vo}
                          onDownloadAllStage4={() => void handleDownloadAllAffiliateStage4()}
                          isDownloadingAllStage4={isDownloadingStage4Zip}
                          stage4DownloadProgress={stage4DownloadProgress}
                          stage4ReadyCount={affiliateStage4Readiness.voReadyCount}
                          stage4SrtReadyCount={affiliateStage4Readiness.srtReadyCount}
                        />
                      </React.Suspense>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* TAHAP 5 VISUAL & RENDER: ClipCut 9:16 Embedded (ekspor final di hasil) */}
          {currentStep === 5 && isScriptsUnlocked && (
            <ErrorBoundary onReset={() => setCurrentStep(4)}>
              <React.Suspense
                fallback={
                  <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                    <span>Memuat editor video KataKlip...</span>
                  </div>
                }
              >
                <ClipCutSuite
                  isOpen={true}
                  embedded={true}
                  modeAccent="affiliate"
                  initialTarget={affiliateClipCutInitialTarget}
                  hideDuplicateProductTitle={true}
                  onProjectMenuNodeChange={setClipcutProjectMenuNode}
                  onBackToScripts={handleAffiliateBackFromClipCut}
                  onCloseSuite={handleAffiliateBackFromClipCut}
                  onOpenProjectHub={() => setIsHistoryDrawerOpen(true)}
                  onStepStateChange={
                    appMode === 'affiliate' ? handleClipCutStepStateChange : undefined
                  }
                  onRegisterBackHandler={registerClipCutBackHandler}
                  expressSyncInfo={affiliateClipCutExpressSyncInfo}
                />
              </React.Suspense>
            </ErrorBoundary>
          )}
          </div>
          </div>
        </div>
      </main>
      </div>

      {/* Menu Mengambang FocusFlow (Lazy-loaded saat dibuka atau auto-sync aktif) */}
      {hasActivatedFocusFlow && (
        <ErrorBoundary onReset={() => setIsFocusFlowOpen(false)}>
          <React.Suspense fallback={null}>
            <FocusFlowSuite
              isOpen={isFocusFlowOpen}
              activeTab={focusFlowTab}
              onChangeTab={setFocusFlowTab}
              onCloseSuite={() => setIsFocusFlowOpen(false)}
              tasks={focusTasks}
              habits={focusHabits}
              currentStreak={currentFocusStreak}
              connectors={focusConnectors}
              connectorTokens={connectorTokens}
              audioPrefs={audioPrefs}
              activeVaultTaskId={activeVaultTaskId}
              onSelectVaultTaskId={setActiveVaultTaskId}
              session={focusSession}
              linkableScripts={linkableScripts}
              isCloudSynced={isCloudSynced}
              onAddTask={handleAddFocusTask}
              onUpdateTask={handleUpdateFocusTask}
              onMoveKanban={handleMoveKanban}
              onDeleteTask={handleDeleteFocusTask}
              onLaunchVaultForTask={handleLaunchVaultForTask}
              onUpdateAudioPrefs={handleUpdateAudioPrefs}
              onSaveConnector={handleSaveConnector}
              onApplySyncedAnalytics={handleApplySyncedAnalytics}
              onShowToast={showToast}
              onApplyMorningBlueprint={handleApplyMorningBlueprint}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {/* Mode Fokus Satu Tugas & Kartu Kembali Fokus (selalu siap walau panel ditutup) */}
      <FocusTunnelOverlay
        session={focusSession}
        tasks={focusTasks}
        onSelectTaskId={setActiveVaultTaskId}
        onOpenWorkspaceShortcut={(target) => {
          setIsFocusFlowOpen(false);
          if (target === 'teleprompter') {
            setTeleprompterState((prev) => ({
              ...prev,
              isOpen: true,
              openToken: prev.openToken + 1,
            }));
          } else if (target === 'clipcut') {
            const existingCampaignId = activeClipcutCampaignIds[0];
            if (existingCampaignId) {
              openClipcutInGagaswaraTheme({
                campaignId: existingCampaignId,
                videoId: null,
                step: 'editor',
                fromHome: appMode === null,
              });
            } else {
              handleOpenModeSelector();
            }
          } else if (appMode === null) {
            handleSelectAppMode('affiliate');
          }
        }}
        onOpenScheduleTab={() => {
          setFocusFlowTab('schedule');
          setIsFocusFlowOpen(true);
        }}
      />

      {/* Teleprompter Modal (Digunakan bersama oleh Affiliator & Konten Kreator) */}
      {teleprompterState.isOpen && (
        <ErrorBoundary
          onReset={() => {
            setTeleprompterState((prev) => ({ ...prev, isOpen: false }));
            setCreatorPrompterOverride(null);
          }}
        >
          <React.Suspense fallback={null}>
            <TeleprompterModal
              isOpen={teleprompterState.isOpen}
              onClose={() => {
                setTeleprompterState((prev) => ({ ...prev, isOpen: false }));
                setCreatorPrompterOverride(null);
              }}
              scripts={creatorPrompterOverride?.scripts || scripts}
              initialConceptIndex={teleprompterState.initialConceptIndex}
              openToken={teleprompterState.openToken}
              productBrief={creatorPrompterOverride?.productBrief || productBrief}
              theme={prompterTheme}
              onSelectTheme={handleSelectPrompterTheme}
              onEnsureTeleprompterFormat={handleEnsureTeleprompterFormat}
              isFormattingTeleprompter={formattingTeleprompterCount > 0}
              onOpenFloatingPrompter={(idx) => {
                handleTriggerFloatingPrompter(idx);
              }}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {/* Dialog Panduan & Otomatisasi Izin Overlay Melayang (Khusus Android APK) */}
      {isAndroidBridge && overlayPermissionModalOpen && (
        <React.Suspense fallback={null}>
          <OverlayPermissionModal
            isOpen={overlayPermissionModalOpen}
            onClose={() => {
              setOverlayPermissionModalOpen(false);
              setPendingFloatingData(null);
            }}
            isAndroid={isAndroidBridge}
            hasPermission={hasAndroidOverlayPerm}
            onRequestAndroidPermission={handleRequestOverlayPermission}
            onLaunchPrompter={() => {
              setOverlayPermissionModalOpen(false);
              doLaunchNativeFloatingPrompter(pendingFloatingData?.conceptIndex, pendingFloatingData?.script);
              setPendingFloatingData(null);
            }}
          />
        </React.Suspense>
      )}

      {/* Floating Teleprompter (Draggable, Resizable, Always-on-top Widget) */}
      {floatingPrompterState.isOpen && (
        <ErrorBoundary
          onReset={() => {
            setFloatingPrompterState((prev) => ({ ...prev, isOpen: false, conceptIndex: -1 }));
            setCreatorPrompterOverride(null);
          }}
        >
          <React.Suspense fallback={null}>
            <FloatingTeleprompter
              isOpen={floatingPrompterState.isOpen}
              onClose={() => {
                setFloatingPrompterState((prev) => ({ ...prev, isOpen: false, conceptIndex: -1 }));
                setCreatorPrompterOverride(null);
              }}
              onExpandToFull={() => {
                const idx = floatingPrompterState.conceptIndex;
                setFloatingPrompterState((prev) => ({ ...prev, isOpen: false, conceptIndex: -1 }));
                stopAndroidFloatingPrompter();
                setTeleprompterState((prev) => ({
                  isOpen: true,
                  initialConceptIndex: idx,
                  openToken: prev.openToken + 1,
                }));
              }}
              scripts={creatorPrompterOverride?.scripts || scripts}
              conceptIndex={floatingPrompterState.conceptIndex}
              openToken={floatingPrompterState.openToken}
              productBrief={creatorPrompterOverride?.productBrief || productBrief}
              theme={prompterTheme}
              onSelectTheme={handleSelectPrompterTheme}
              onEnsureTeleprompterFormat={handleEnsureTeleprompterFormat}
              isFormattingTeleprompter={formattingTeleprompterCount > 0}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {/* Android Overlay Permission & APK Wrapper Modal (Khusus Android APK) */}
      {isAndroidBridge && androidOverlayModalOpen && (
        <React.Suspense fallback={null}>
          <AndroidOverlayModal
            isOpen={androidOverlayModalOpen}
            onClose={() => setAndroidOverlayModalOpen(false)}
            sampleScriptText={
              (creatorPrompterOverride?.scripts || scripts).length > 0
                ? (creatorPrompterOverride?.scripts || scripts)
                    .map((s) => `=== ${s.title} ===\n\n` + (s.voiceoverOnly || s.segments.map((sg) => sg.spokenDialogue).join(' ')))
                    .join('\n\n---\n\n')
                : undefined
            }
            onStartFloatingWidget={() => {
              setAndroidOverlayModalOpen(false);
              setFloatingPrompterState((prev) => ({
                isOpen: true,
                conceptIndex: teleprompterState.initialConceptIndex ?? -1,
                openToken: prev.openToken + 1,
              }));
            }}
          />
        </React.Suspense>
      )}

      {/* Reset Confirmation Modal */}
      {resetConfirmOpen && (
        <React.Suspense fallback={null}>
          <ResetConfirmModal
            isOpen={resetConfirmOpen}
            onClose={() => setResetConfirmOpen(false)}
            onConfirm={handleConfirmReset}
          />
        </React.Suspense>
      )}

      {/* Manual Clipboard Fallback Modal */}
      {manualCopy.isOpen && (
        <React.Suspense fallback={null}>
          <ManualCopyModal
            isOpen={manualCopy.isOpen}
            onClose={() => setManualCopy({ isOpen: false, text: '', title: '' })}
            text={manualCopy.text}
            title={manualCopy.title}
          />
        </React.Suspense>
      )}

      {/* Quota Exhausted Notification Modal */}
      {quotaModalOpen && (
        <React.Suspense fallback={null}>
          <QuotaExhaustedModal
            isOpen={quotaModalOpen}
            onClose={() => setQuotaModalOpen(false)}
            onOpenApiKeyModal={() => {
              setQuotaModalOpen(false);
              setApiKeyModalOpen(true);
            }}
            keyCount={parseApiKeys(apiKey).length || 1}
          />
        </React.Suspense>
      )}

      {/* API Key Modal */}
      {apiKeyModalOpen && (
        <React.Suspense fallback={null}>
          <ApiKeyModal
            isOpen={apiKeyModalOpen}
            onClose={() => {
              setApiKeyModalOpen(false);
              setIsQuotaExhausted(false);
            }}
            currentApiKey={apiKey}
            onSave={handleSaveApiKey}
            onDelete={handleDeleteApiKey}
            selectedModel={selectedModel}
            onSelectModel={(m) => {
              setSelectedModel(m);
              try {
                localStorage.setItem('affiliate_script_lab_model', m);
              } catch {
                // ignore storage errors
              }
              syncWorkspaceToCloudIfEligible({ preferredModel: m });
            }}
            isQuotaExhaustedAlert={isQuotaExhausted}
          />
        </React.Suspense>
      )}

      {/* Voice Over Generator & Voice Profile Settings Modal */}
      {voiceOverModalState.isOpen && (
        <ErrorBoundary
          onReset={() =>
            setVoiceOverModalState((prev) => ({ ...prev, isOpen: false }))
          }
        >
          <React.Suspense fallback={null}>
            <VoiceOverModal
              isOpen={voiceOverModalState.isOpen}
              onClose={() =>
                setVoiceOverModalState((prev) => ({ ...prev, isOpen: false }))
              }
              initialText={voiceOverModalState.initialText}
              scriptId={voiceOverModalState.scriptId}
              scriptTitle={voiceOverModalState.scriptTitle}
              scriptNumber={voiceOverModalState.scriptNumber}
              productName={voiceOverModalState.productName}
              openFromAccountMenu={voiceOverModalState.openFromAccountMenu}
              settings={voiceOverSettings}
              onUpdateSettings={handleUpdateVoiceOverSettings}
              personalProfiles={personalVoiceProfiles}
              onSavePersonalProfile={handleSavePersonalVoiceProfile}
              onDeletePersonalProfile={handleDeletePersonalVoiceProfile}
              apiKey={apiKey}
              hasApiKey={Boolean(apiKey?.trim() || serverHasKey)}
              onQuotaExhausted={() => {
                setIsQuotaExhausted(true);
                setQuotaModalOpen(true);
              }}
              onRequireApiKey={() => setApiKeyModalOpen(true)}
              onShowToast={showToast}
              onSendToClipCut={handleSendVoiceOverModalToClipCut}
              isSendingToClipCut={isSendingToClipCut}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {/* Direct Manual Video Editor Portal (Kembali langsung ke UI bertema Gagaswara tanpa halaman ClipCut Studio terpisah) */}
      {directEditorTarget && (
        <ErrorBoundary onReset={() => setDirectEditorTarget(null)}>
          <React.Suspense fallback={null}>
            <ClipCutDirectEditorPortal
              campaignId={directEditorTarget.campaignId}
              videoId={directEditorTarget.videoId}
              modeAccent={directEditorTarget.modeAccent}
              onSelectVideo={(vid) =>
                setDirectEditorTarget((prev) => (prev ? { ...prev, videoId: vid } : null))
              }
              onClose={() => {
                const closedTarget = directEditorTarget;
                setDirectEditorTarget(null);
                if (closedTarget.returnHubMode) {
                  openClipcutInGagaswaraTheme({
                    campaignId: closedTarget.campaignId,
                    videoId: null,
                    step: 'results',
                    sourceOrigin:
                      closedTarget.sourceOrigin ??
                      (closedTarget.modeAccent === 'creator'
                        ? 'gagaswara_creator'
                        : 'gagaswara_affiliate'),
                    fromHome: true,
                  });
                }
              }}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {/* Global Daftar Riwayat Drawer / Mobile Sheet (Affiliator & Konten Kreator) */}
      {hasActivatedHistoryDrawer && (
        <ErrorBoundary onReset={() => setIsHistoryDrawerOpen(false)}>
          <React.Suspense fallback={null}>
            <GlobalHistoryDrawer
              isOpen={isHistoryDrawerOpen}
              onClose={() => setIsHistoryDrawerOpen(false)}
              activeMode={appMode}
              isCloudSynced={isCloudSynced}
              affiliateHistory={history}
              creatorHistory={creatorHistory}
              pinnedAffiliateIds={pinnedAffiliateIds}
              pinnedCreatorIds={pinnedCreatorIds}
              affiliateResume={affiliateResumeForHub}
              onResumeAffiliate={() => {
                const hasActiveAffDraft = Boolean(
                  scripts.length > 0 || productBrief.name?.trim() || productBrief.description?.trim()
                );
                if (hasActiveAffDraft) {
                  handleSelectAppMode('affiliate');
                  if (scripts.length > 0) setCurrentStep(4);
                  else if (isBriefApproved) setCurrentStep(3);
                  else if (isBriefUnlocked) setCurrentStep(2);
                } else if (history[0]) {
                  handleSelectAppMode('affiliate');
                  handleLoadSession(history[0]);
                }
              }}
              recentCreatorProjects={getIncompleteCreatorProjects(creatorProjectsList)}
              onResumeCreatorProject={(projectId) => {
                setRequestedCreatorProjectId(projectId);
                handleSelectAppMode('creator');
              }}
              onTogglePinAffiliate={handleTogglePinAffiliateHistory}
              onTogglePinCreator={handleTogglePinCreatorHistory}
              onRenameAffiliate={handleRenameAffiliateHistorySession}
              onRenameCreator={handleRenameCreatorHistorySession}
              onCopyAffiliate={handleCopyAffiliateHistorySession}
              onCopyCreator={handleCopyCreatorHistorySession}
              onDuplicateAffiliate={handleDuplicateAffiliateHistorySession}
              onDuplicateCreator={handleDuplicateCreatorHistorySession}
              onLoadAffiliate={handleLoadSession}
              onLoadCreator={handleLoadCreatorHistorySession}
              onDeleteAffiliate={handleDeleteHistorySession}
              onDeleteAffiliates={handleDeleteHistorySessions}
              onClearAffiliate={handleClearAllHistory}
              onDeleteCreator={handleDeleteCreatorHistorySession}
              onDeleteCreators={handleDeleteCreatorHistorySessions}
              onClearCreator={handleClearAllCreatorHistory}
              onOpenClipcutVideo={(campaignId, videoId, step, sourceOrigin) => {
                openClipcutInGagaswaraTheme({
                  campaignId,
                  videoId,
                  step,
                  sourceOrigin,
                  fromHome: appMode === null,
                });
              }}
              onClipcutCampaignDeleted={handleClipCutCampaignDeleted}
              activeClipcutCampaignIds={activeClipcutCampaignIds}
              hasUnsavedAffiliateDraft={
                appMode === 'affiliate' && isBriefUnlocked && scripts.length === 0
              }
              hasUnsavedCreatorDraft={
                appMode === 'creator' &&
                (creatorWorkflowNavConfig?.currentStep === 2 ||
                  creatorWorkflowNavConfig?.currentStep === 3) &&
                Boolean(creatorWorkflowNavConfig?.steps.find((s) => s.step === 4)?.disabled)
              }
              savedProducts={savedProducts}
              onStartNewBatchFromProduct={handleStartNewBatchFromProduct}
              onDeleteSavedProduct={handleDeleteSavedProduct}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}

      {/* Mulai Fresh / Reset Total Ruang Kerja Modal */}
      {freshResetModalOpen && (
        <ErrorBoundary onReset={() => setFreshResetModalOpen(false)}>
          <React.Suspense fallback={null}>
            <WorkspaceFreshResetModal
              open={freshResetModalOpen}
              onClose={() => setFreshResetModalOpen(false)}
              serverConnected={serverConnected}
              isCloudSignedIn={Boolean(authUser)}
              cloudUid={authUser?.uid}
              onClearCloudHistory={async (uid) => {
                const { userCloudMod } = await loadFirebaseRuntime();
                await userCloudMod.clearUserHistoryFromCloud(uid);
              }}
              onSignOutCloud={async () => {
                const { authMod, firebaseMod } = await loadFirebaseRuntime();
                await authMod.signOut(firebaseMod.auth);
                setIsCloudSynced(false);
              }}
              onCompleted={(result, opts) => {
                setFreshResetModalOpen(false);
                if (opts.clearBrowserTemp) {
                  handleConfirmReset(true);
                  setRequestedCreatorProjectId(null);
                  setRequestedCreatorHistoryProject(null);
                  setCreatorPrompterOverride(null);
                  setCreatorWorkflowNavConfig(null);
                  setThemedStep5View(null);
                  setDirectEditorTarget(null);
                  setAppMode(null);
                }
                if (opts.clearBrowserProjectsAndMedia) {
                  setHistory([]);
                  setPinnedAffiliateIds([]);
                  setCreatorHistory([]);
                  setPinnedCreatorIds([]);
                  setCreatorProjectsList([]);
                  setSavedProducts([]);
                  setAffiliateSavedCampaigns([]);
                  setFocusTasks([]);
                  setFocusHabits([]);
                }
                if (opts.resetServerWorkspace || opts.clearBrowserProjectsAndMedia) {
                  setThemedStep5View(null);
                  setDirectEditorTarget(null);
                  setAffiliateStep5State({
                    campaignId: null,
                    videoId: null,
                    step: 'setup',
                    isSyncing: false,
                    syncedFingerprint: null,
                    cachedVoCount: 0,
                  });
                  setCreatorStep5State((prev) => ({
                    ...prev,
                    campaignId: null,
                    videoId: null,
                    step: 'setup',
                    isSyncing: false,
                    syncedFingerprint: null,
                    cachedVoCount: 0,
                  }));
                  setAffiliateSavedCampaigns([]);
                }
                if (result.errors.length > 0) {
                  showToast(
                    `Reset sebagian selesai: ${result.errors[0]}`,
                    'info'
                  );
                } else {
                  showToast(
                    'Ruang kerja berhasil di-reset fresh dan siap digunakan kembali.',
                    'success'
                  );
                }
              }}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}
