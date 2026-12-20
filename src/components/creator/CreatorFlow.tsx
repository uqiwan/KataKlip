/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import type {
  CreatorBrief,
  CreatorHistorySession,
  CreatorInputSource,
  CreatorProject,
  CreatorScriptSettings,
  CreatorScriptVersion,
  CreatorStep,
} from '../../types/creator';
import type { ProductBrief, ScriptItem } from '../../types';
import type { PersonalVoiceProfile, VoiceOverSettings } from '../../types/voiceOver';
import type { BatchClipCutProgress } from '../../utils/gagaswaraClipCutBatch';
import {
  buildCleanCreatorNarration,
  calculateCreatorWordTargets,
  combineCreatorSourcesContext,
  createEmptyCreatorProject,
  creatorBriefToProductBriefStub,
  creatorScriptVersionToScriptItem,
  deleteCreatorProject,
  formatDurationLabel,
  getIncompleteCreatorProjects,
  isAbortError,
  loadActiveCreatorProject,
  loadCreatorProjects,
  reconcileSavedCreatorProjects,
  saveActiveCreatorProject,
  saveCreatorProjects,
} from '../../utils/creatorHelpers';
import { CREATOR_ENGINE_ID, validateCreatorScriptOutput } from '../../utils/creatorScriptEngine';
import { countWords } from '../../utils/wordCount';
import {
  generateCreatorBriefApi,
  generateCreatorScriptApi,
  refineCreatorScriptApi,
} from '../../services/creatorClientService';
import { executeGenerateScriptExtras } from '../../services/aiClientService';
import { CreatorAnalysisPage } from './CreatorAnalysisPage';
import { CreatorBriefPage } from './CreatorBriefPage';
import { CreatorScriptPage } from './CreatorScriptPage';
import { CreatorPrompterPage } from './CreatorPrompterPage';
import type { BatchVoIssuesState } from '../BatchVoReadinessBanner';
import type { GlobalWorkflowNavProps } from '../GlobalWorkflowNav';
import { useRegisterProcessOverlay } from '../../contexts/ProcessOverlayContext';
import {
  isWorkflowStepClickable,
  resolveWorkflowStepClick,
  type StepNavNumber,
} from '../../utils/stepNavState';

interface CreatorFlowProps {
  apiKey?: string;
  hasApiKey: boolean;
  preferredModel?: string;
  requestedProjectId?: string | null;
  onConsumeRequestedProject?: () => void;
  onExitCreator?: () => void;
  onAiError: (err: any, fallbackMessage: string) => void;
  onRequireApiKey: () => void;
  onShowToast: (text: string, type?: 'success' | 'error' | 'info') => void;
  onCopyText: (text: string, label: string) => void;
  onOpenFullTeleprompter: (items: ScriptItem[], activeIdx: number, briefStub: ProductBrief) => void;
  onOpenFloatingPrompter: (items: ScriptItem[], activeIdx: number, briefStub: ProductBrief) => void;
  onProjectsListChange?: (projects: CreatorProject[]) => void;
  voiceOverSettings?: VoiceOverSettings;
  personalVoiceProfiles?: PersonalVoiceProfile[];
  onQuotaExhausted?: () => void;
  creatorHistory: CreatorHistorySession[];
  onRecordCreatorHistory: (project: CreatorProject) => void;
  onLoadCreatorHistory: (session: CreatorHistorySession) => void;
  onDeleteCreatorHistory: (id: string) => void;
  onDeleteCreatorHistories: (ids: string[]) => void;
  onClearCreatorHistory: () => void;
  pinnedCreatorHistoryIds?: string[];
  onTogglePinCreatorHistory?: (id: string) => void;
  onRenameCreatorHistory?: (id: string, newTitle: string) => void;
  onCopyCreatorHistory?: (session: CreatorHistorySession) => void;
  onDuplicateCreatorHistory?: (session: CreatorHistorySession) => void;
  requestedHistoryProject?: { project: CreatorProject; token: number } | null;
  onConsumeRequestedHistoryProject?: () => void;
  onRegisterAndroidBackHandler?: (handler: (() => boolean) | null) => void;
  onWorkflowNavChange?: (navConfig: GlobalWorkflowNavProps | null) => void;
  isActive?: boolean;
  historyJumpToken?: number;
  onScheduleFocus?: (script: ScriptItem, index: number, productTitle: string) => void;
  scheduledContentIds?: Set<string>;
  onOpenVoiceOverSettings?: () => void;
  onSendToClipCut?: (script: ScriptItem, audioBlob?: Blob | null, project?: CreatorProject) => void;
  isSendingToClipCut?: boolean;
  onBatchSendToClipCut?: (project: CreatorProject) => void;
  batchClipCutProgress?: BatchClipCutProgress | null;
  onCancelBatchClipCut?: () => void;
  onEnterEditVideo?: (project: CreatorProject) => void;
  isEnteringEditVideo?: boolean;
  renderStep5Workspace?: (project: CreatorProject, onBackToScripts: () => void) => React.ReactNode;
  externalStepTarget?: { projectId: string; step: CreatorStep; token: number } | null;
  voCacheRefreshToken?: number;
  batchVoIssues?: BatchVoIssuesState | null;
  onDismissBatchVoIssues?: () => void;
  onOpenProjectHub?: () => void;
}

const CARD_REFINE_INSTRUCTIONS: Record<string, string> = {
  hook_stronger: 'Perkuat hook pembuka agar lebih memikat dan menghentikan scroll.',
  more_natural: 'Buat kalimat narasi lebih lisan, santai, dan natural saat diucapkan.',
  softer_selling: 'Haluskan nada penyampaian dan ajakan agar terasa lebih tulus dan mengalir.',
  more_concise: 'Ringkas kalimat agar lebih padat dan bertenaga tanpa mengurangi inti pesan.',
  clearer_cta: 'Perjelas ajakan penutup (CTA) agar lebih terarah.',
  change_angle: 'Ubah sudut pandang konten dan hook agar terasa segar namun tetap setia pada brief.',
};

export const CreatorFlow: React.FC<CreatorFlowProps> = ({
  apiKey,
  hasApiKey,
  preferredModel,
  requestedProjectId,
  onConsumeRequestedProject,
  onExitCreator,
  onAiError,
  onRequireApiKey,
  onShowToast,
  onCopyText,
  onOpenFullTeleprompter,
  onOpenFloatingPrompter,
  onProjectsListChange,
  voiceOverSettings,
  personalVoiceProfiles,
  onQuotaExhausted,
  creatorHistory,
  onRecordCreatorHistory,
  onLoadCreatorHistory,
  onDeleteCreatorHistory,
  onDeleteCreatorHistories,
  onClearCreatorHistory,
  pinnedCreatorHistoryIds,
  onTogglePinCreatorHistory,
  onRenameCreatorHistory,
  onCopyCreatorHistory,
  onDuplicateCreatorHistory,
  requestedHistoryProject,
  onConsumeRequestedHistoryProject,
  onRegisterAndroidBackHandler,
  onWorkflowNavChange,
  isActive = true,
  historyJumpToken,
  onScheduleFocus,
  scheduledContentIds,
  onOpenVoiceOverSettings,
  onSendToClipCut,
  isSendingToClipCut = false,
  onBatchSendToClipCut,
  batchClipCutProgress = null,
  onCancelBatchClipCut,
  onEnterEditVideo,
  isEnteringEditVideo = false,
  renderStep5Workspace,
  externalStepTarget,
  voCacheRefreshToken = 0,
  batchVoIssues = null,
  onDismissBatchVoIssues,
  onOpenProjectHub,
}) => {
  const [savedProjects, setSavedProjects] = useState<CreatorProject[]>(() =>
    getIncompleteCreatorProjects(loadCreatorProjects())
  );
  const [project, setProject] = useState<CreatorProject>(() => {
    const active = loadActiveCreatorProject();
    if (active) return active;
    const existing = getIncompleteCreatorProjects(loadCreatorProjects());
    return existing[0] || createEmptyCreatorProject();
  });
  const latestProjectRef = useRef<CreatorProject>(project);
  latestProjectRef.current = project;

  const [isAnalyzingBrief, setIsAnalyzingBrief] = useState(false);
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);
  const [isRefiningScript, setIsRefiningScript] = useState(false);
  const [hasValidAnalysisInput, setHasValidAnalysisInput] = useState(false);
  const analysisTriggerRef = useRef<(() => void) | null>(null);
  const analyzeAbortRef = useRef<AbortController | null>(null);
  const generateAbortRef = useRef<AbortController | null>(null);
  const refineAbortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);

  const handleAnalysisReadyChange = useCallback((canAnalyze: boolean, triggerAnalyze: () => void) => {
    setHasValidAnalysisInput(canAnalyze);
    analysisTriggerRef.current = triggerAnalyze;
  }, []);

  // Sync requestedProjectId from ModeSelector resume button
  useEffect(() => {
    if (!requestedProjectId) return;
    const found = savedProjects.find((p) => p.projectId === requestedProjectId);
    if (found) {
      latestProjectRef.current = found;
      setProject(found);
    }
    onConsumeRequestedProject?.();
  }, [requestedProjectId, savedProjects, onConsumeRequestedProject]);

  // Load Konten Kreator history entry directly into Step 4 Prompter (never add completed item back to unfinished savedProjects)
  useEffect(() => {
    if (!requestedHistoryProject) return;
    const targetProject = requestedHistoryProject.project;
    latestProjectRef.current = targetProject;
    setProject(targetProject);
    onConsumeRequestedHistoryProject?.();
  }, [requestedHistoryProject, onConsumeRequestedHistoryProject]);

  // Jump cleanly to Step 5 (Edit Video) when requested externally by batch/single ClipCut export
  useEffect(() => {
    if (!externalStepTarget) return;
    const current = latestProjectRef.current;
    if (externalStepTarget.projectId && current.projectId !== externalStepTarget.projectId) {
      return;
    }
    updateProject((prev) => ({
      ...prev,
      currentStep: externalStepTarget.step,
    }));
  }, [externalStepTarget]);

  // Navigate to Step 1 (Scan Input) whenever user selects "Riwayat" from Account Menu
  useEffect(() => {
    if (!historyJumpToken || historyJumpToken <= 0) return;
    if (latestProjectRef.current.currentStep !== 1) {
      const next: CreatorProject = {
        ...latestProjectRef.current,
        currentStep: 1,
        updatedAt: Date.now(),
      };
      latestProjectRef.current = next;
      setProject(next);
    }
  }, [historyJumpToken]);

  const persistTimerRef = useRef<number | null>(null);
  const latestSavedProjectsRef = useRef<CreatorProject[]>(savedProjects);
  latestSavedProjectsRef.current = savedProjects;

  const haveSameProjectSummaries = (a: CreatorProject[], b: CreatorProject[]): boolean => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (
        a[i].projectId !== b[i].projectId ||
        a[i].updatedAt !== b[i].updatedAt ||
        a[i].currentStep !== b[i].currentStep ||
        a[i].projectName !== b[i].projectName
      ) {
        return false;
      }
    }
    return true;
  };

  const flushProjectPersistence = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const current = latestProjectRef.current;
    saveActiveCreatorProject(current);
    const nextList = reconcileSavedCreatorProjects(latestSavedProjectsRef.current, current);
    if (!haveSameProjectSummaries(latestSavedProjectsRef.current, nextList)) {
      latestSavedProjectsRef.current = nextList;
      setSavedProjects(nextList);
      saveCreatorProjects(nextList);
      onProjectsListChange?.(nextList);
    }
  }, [onProjectsListChange]);

  // Sync unfinished savedProjects -> localStorage & parent App cleanly after explicit list mutations
  useEffect(() => {
    saveCreatorProjects(savedProjects);
    onProjectsListChange?.(savedProjects);
  }, [savedProjects, onProjectsListChange]);

  // Debounce active project persistence & savedProjects reconciliation to avoid synchronous JSON stringify on every keystroke
  useEffect(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = window.setTimeout(() => {
      flushProjectPersistence();
    }, 350);

    return () => {
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
    };
  }, [project, flushProjectPersistence]);

  // Flush pending project state on tab close or component unmount
  useEffect(() => {
    const handleBeforeUnload = () => {
      flushProjectPersistence();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushProjectPersistence();
    };
  }, [flushProjectPersistence]);

  useEffect(() => {
    return () => {
      if (analyzeAbortRef.current) {
        analyzeAbortRef.current.abort();
        analyzeAbortRef.current = null;
      }
      if (generateAbortRef.current) {
        generateAbortRef.current.abort();
        generateAbortRef.current = null;
      }
      if (refineAbortRef.current) {
        refineAbortRef.current.abort();
        refineAbortRef.current = null;
      }
    };
  }, []);

  const updateProject = (
    updater: (prev: CreatorProject) => CreatorProject,
    recordHistory = false
  ) => {
    const next: CreatorProject = {
      ...updater(latestProjectRef.current),
      updatedAt: Date.now(),
    };
    latestProjectRef.current = next;
    setProject(next);
    if (recordHistory && next.scriptVersions.length > 0) {
      onRecordCreatorHistory(next);
    }
  };

  const handleSaveProjectNow = () => {
    const current = latestProjectRef.current;
    flushProjectPersistence();
    if (current.scriptVersions.length > 0) {
      onRecordCreatorHistory(current);
    }
    onShowToast('Tersimpan', 'success');
  };

  const handleNewProject = () => {
    flushProjectPersistence();
    const fresh = createEmptyCreatorProject('Proyek Konten Baru', false);
    latestProjectRef.current = fresh;
    setProject(fresh);
  };

  const handleOpenProject = (projectId: string) => {
    flushProjectPersistence();
    const found = savedProjects.find((p) => p.projectId === projectId);
    if (found) {
      const confirmedFound: CreatorProject = {
        ...found,
        projectConfirmed: true,
      };
      latestProjectRef.current = confirmedFound;
      setProject(confirmedFound);
    }
  };

  const handleDeleteProject = (projectId: string) => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const updatedList = deleteCreatorProject(latestSavedProjectsRef.current, projectId);
    latestSavedProjectsRef.current = updatedList;
    setSavedProjects(updatedList);
    if (latestProjectRef.current.projectId === projectId) {
      const nextProj = updatedList[0] || createEmptyCreatorProject();
      latestProjectRef.current = nextProj;
      setProject(nextProj);
      saveActiveCreatorProject(nextProj);
    }
    onShowToast('Proyek dihapus.', 'info');
  };

  const handleCancelAnalyzeInputs = useCallback(() => {
    if (analyzeAbortRef.current) {
      analyzeAbortRef.current.abort();
      analyzeAbortRef.current = null;
    }
    setIsAnalyzingBrief(false);
    inFlightRef.current = false;
    onShowToast('Penyusunan brief dibatalkan.', 'info');
  }, [onShowToast]);

  // STEP 1 -> STEP 2: Combine sources & generate structured brief
  const handleAnalyzeInputs = async (overrideSources?: CreatorInputSource[]) => {
    if (inFlightRef.current) return;

    const targetProject = latestProjectRef.current;
    const targetProjectId = targetProject.projectId;
    const sourcesToUse = overrideSources || targetProject.inputSources;
    const { validSources, combinedText } = combineCreatorSourcesContext(sourcesToUse);

    if (validSources.length === 0 || !combinedText.trim()) {
      onShowToast('Masukkan teks atau tambahkan minimal 1 bahan terlebih dahulu.', 'error');
      return;
    }

    if (!hasApiKey) {
      onRequireApiKey();
      onShowToast('Harap atur API Key Google AI Studio terlebih dahulu untuk menganalisis bahan.', 'info');
      return;
    }

    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    inFlightRef.current = true;
    setIsAnalyzingBrief(true);
    try {
      const res = await generateCreatorBriefApi({
        sources: sourcesToUse,
        combinedContext: combinedText,
        apiKey,
        preferredModel,
        signal: controller.signal,
      });

      if (controller.signal.aborted || latestProjectRef.current.projectId !== targetProjectId) {
        return;
      }

      const workingTitle = res.brief.topicAndCore.workingTitle || res.brief.topicAndCore.mainTopic;
      updateProject((prev) => {
        if (prev.projectId !== targetProjectId) return prev;
        return {
          ...prev,
          projectName:
            prev.projectName.startsWith('Proyek Konten') && workingTitle
              ? workingTitle.slice(0, 60)
              : prev.projectName,
          inputSources: sourcesToUse,
          extractedContent: combinedText,
          analysisResult: res.brief,
          brief: res.brief,
          isBriefApproved: false,
          scriptVersions: [],
          selectedScriptVersionId: null,
          finalNarration: '',
          references: [],
          currentStep: 2,
        };
      });
    } catch (err: any) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      onAiError(err, 'Gagal menganalisis bahan menjadi brief.');
    } finally {
      if (analyzeAbortRef.current === controller) {
        analyzeAbortRef.current = null;
      }
      setIsAnalyzingBrief(false);
      inFlightRef.current = false;
    }
  };

  const handleCancelGenerateScript = useCallback(() => {
    if (generateAbortRef.current) {
      generateAbortRef.current.abort();
      generateAbortRef.current = null;
    }
    setIsGeneratingScript(false);
    inFlightRef.current = false;
    onShowToast('Pembuatan skrip dibatalkan.', 'info');
  }, [onShowToast]);

  // STEP 3 -> STEP 4: Generate ONE cohesive final script (Mesin B) and open Prompter page
  const handleGenerateScript = async (variationNote?: string) => {
    if (inFlightRef.current) return;
    if (!hasApiKey) {
      onRequireApiKey();
      onShowToast('Harap atur API Key Google AI Studio terlebih dahulu untuk membuat skrip.', 'info');
      return;
    }

    const activeSnapshot = latestProjectRef.current;
    const targetProjectId = activeSnapshot.projectId;
    const wasRegenerate = activeSnapshot.scriptVersions.length > 0;
    const controller = new AbortController();
    generateAbortRef.current = controller;
    inFlightRef.current = true;
    setIsGeneratingScript(true);
    try {
      const contextStr =
        activeSnapshot.extractedContent ||
        combineCreatorSourcesContext(activeSnapshot.inputSources).combinedText;

      const res = await generateCreatorScriptApi({
        brief: activeSnapshot.brief,
        settings: activeSnapshot.scriptSettings,
        combinedContext: contextStr,
        versionNumber: 1,
        variationNote,
        apiKey,
        preferredModel,
        signal: controller.signal,
      });

      if (controller.signal.aborted || latestProjectRef.current.projectId !== targetProjectId) {
        return;
      }

      const created: CreatorScriptVersion = {
        ...res.scriptVersion,
        engineId: res.scriptVersion.engineId || CREATOR_ENGINE_ID,
        versionNumber: 1,
      };
      const cleanNarration = buildCleanCreatorNarration(created);

      const wasRegenerate = activeSnapshot.scriptVersions.length > 0;
      updateProject(
        (prev) => {
          if (prev.projectId !== targetProjectId) return prev;
          return {
            ...prev,
            isBriefApproved: true,
            scriptVersions: [created],
            selectedScriptVersionId: created.id,
            finalNarration: cleanNarration,
            references: created.references || [],
            currentStep: 4,
          };
        },
        true
      );
      if (wasRegenerate) {
        onShowToast('Skrip diperbarui', 'success');
      }
    } catch (err: any) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      onAiError(err, 'Gagal membuat skrip konten kreator.');
    } finally {
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null;
      }
      setIsGeneratingScript(false);
      inFlightRef.current = false;
    }
  };

  const handleRefineScript = async (version: CreatorScriptVersion, instruction: string) => {
    if (inFlightRef.current) return;
    if (!hasApiKey) {
      onRequireApiKey();
      return;
    }
    if (refineAbortRef.current) {
      refineAbortRef.current.abort();
    }
    const activeSnapshot = latestProjectRef.current;
    const targetProjectId = activeSnapshot.projectId;
    const controller = new AbortController();
    refineAbortRef.current = controller;
    inFlightRef.current = true;
    setIsRefiningScript(true);
    try {
      const res = await refineCreatorScriptApi({
        version,
        brief: activeSnapshot.brief,
        settings: activeSnapshot.scriptSettings,
        instruction,
        apiKey,
        preferredModel,
        signal: controller.signal,
      });
      if (controller.signal.aborted || latestProjectRef.current.projectId !== targetProjectId) {
        return;
      }
      const updatedVersion = res.scriptVersion;
      const cleanNarration = buildCleanCreatorNarration(updatedVersion);
      updateProject(
        (prev) => {
          if (prev.projectId !== targetProjectId) return prev;
          return {
            ...prev,
            scriptVersions: prev.scriptVersions.map((v) =>
              v.id === version.id ? updatedVersion : v
            ),
            finalNarration:
              prev.selectedScriptVersionId === version.id ? cleanNarration : prev.finalNarration,
          };
        },
        true
      );
    } catch (err: any) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      onAiError(err, 'Gagal menyempurnakan skrip.');
    } finally {
      if (refineAbortRef.current === controller) {
        refineAbortRef.current = null;
      }
      setIsRefiningScript(false);
      inFlightRef.current = false;
    }
  };

  const handleSelectVersion = (versionId: string) => {
    const found = project.scriptVersions.find((v) => v.id === versionId);
    if (!found) return;
    updateProject((prev) => ({
      ...prev,
      selectedScriptVersionId: versionId,
      finalNarration: buildCleanCreatorNarration(found),
      references: found.references || [],
    }));
  };

  const handleUpdateScriptFromCard = (updatedScript: ScriptItem) => {
    const nextNarration = (updatedScript.voiceoverOnly || '').trim();
    const wc = countWords(nextNarration);
    updateProject(
      (prev) => {
        const wordTargets = calculateCreatorWordTargets(prev.scriptSettings.foundation);
        return {
          ...prev,
          selectedScriptVersionId: updatedScript.id,
          finalNarration: nextNarration,
          scriptVersions: prev.scriptVersions.map((v) => {
            if (v.id !== updatedScript.id) return v;
            const nextSegments =
              updatedScript.segments && updatedScript.segments.length > 0
                ? updatedScript.segments.map((seg, idx) => ({
                    ...(v.segments[idx] || {}),
                    segmentNumber: idx + 1,
                    segmentName: seg.segmentName || v.segments[idx]?.segmentName || `Segmen ${idx + 1}`,
                    timeRange: seg.timeRange || v.segments[idx]?.timeRange,
                    narration: seg.spokenDialogue || '',
                    visualNote: seg.visualDirection || v.segments[idx]?.visualNote || '',
                    overlayText: seg.overlayText || v.segments[idx]?.overlayText,
                    audioNote: v.segments[idx]?.audioNote,
                  }))
                : v.segments;
            const nextTitle = updatedScript.title || v.title;
            const effectiveNarration = nextNarration || v.narration;
            const nextValidation = validateCreatorScriptOutput({
              title: nextTitle,
              narration: effectiveNarration,
              segments: nextSegments,
              outline: v.outline,
              brief: prev.brief,
              wordTargets,
              expandedSegments: v.validation?.expandedSegments,
            });
            return {
              ...v,
              engineId: v.engineId || CREATOR_ENGINE_ID,
              title: nextTitle,
              narration: effectiveNarration,
              wordCount: wc || v.wordCount,
              targetDurationSeconds: wordTargets.targetDurationSeconds,
              targetWpm: wordTargets.wpm,
              targetWords: wordTargets.estimatedWords,
              estimatedDurationSeconds: nextValidation.estimatedDurationSeconds,
              validation: nextValidation,
              hookOverlayText: updatedScript.hookOverlayText ?? v.hookOverlayText,
              hookOverlayAlternatives: updatedScript.hookOverlayAlternatives ?? v.hookOverlayAlternatives,
              socialCaption: updatedScript.socialCaption ?? v.socialCaption,
              segments: nextSegments,
            };
          }),
        };
      },
      true
    );
  };

  const handleRefineFromCard = (
    scriptItem: ScriptItem,
    refinementType: string,
    customInstruction?: string
  ) => {
    const matchingVersion = project.scriptVersions.find((v) => v.id === scriptItem.id);
    if (!matchingVersion) return;
    const baseInstr = CARD_REFINE_INSTRUCTIONS[refinementType] || '';
    const combinedInstr =
      refinementType === 'custom'
        ? customInstruction || 'Sempurnakan skrip agar lebih menarik dan efektif.'
        : [baseInstr, customInstruction].filter(Boolean).join(' ').trim();
    void handleRefineScript(matchingVersion, combinedInstr);
  };

  const handleRegenerateFromCard = () => {
    void handleGenerateScript(
      'Susun ulang 1 skrip final yang utuh dengan sudut pandang dan hook segar sesuai target durasi serta target jumlah kata.'
    );
  };

  const handleGenerateExtraForVersion = async (
    scriptItem: ScriptItem,
    extraType: 'overlay' | 'caption',
    forceRefresh = false
  ): Promise<string | null> => {
    const existing =
      extraType === 'overlay' ? scriptItem.hookOverlayText : scriptItem.socialCaption;
    if (!forceRefresh && existing && existing.trim()) {
      return existing.trim();
    }

    if (!hasApiKey) {
      onRequireApiKey();
      onShowToast('Harap atur API Key Google AI Studio Anda terlebih dahulu.', 'info');
      return null;
    }

    const targetSnapshot = latestProjectRef.current;
    const targetProjectId = targetSnapshot.projectId;

    try {
      const briefStub = creatorBriefToProductBriefStub(targetSnapshot.brief);
      const resData = await executeGenerateScriptExtras({
        script: scriptItem,
        productBrief: briefStub,
        extraType,
        apiKey,
        preferredModel,
      });

      const generatedText = (resData.text || '').trim();
      if (!generatedText) return null;

      const resolvedAlternatives =
        extraType === 'overlay'
          ? Array.isArray(resData.alternatives) && resData.alternatives.length > 0
            ? resData.alternatives
            : [generatedText]
          : undefined;

      if (latestProjectRef.current.projectId !== targetProjectId) {
        return resolvedAlternatives?.[0] || generatedText;
      }

      updateProject(
        (prev) => {
          if (prev.projectId !== targetProjectId) return prev;
          return {
            ...prev,
            scriptVersions: prev.scriptVersions.map((v) =>
              v.id !== scriptItem.id
                ? v
                : extraType === 'overlay'
                ? {
                    ...v,
                    hookOverlayText: resolvedAlternatives?.[0] || generatedText,
                    hookOverlayAlternatives: resolvedAlternatives,
                  }
                : {
                    ...v,
                    socialCaption: generatedText,
                  }
            ),
          };
        },
        true
      );

      return resolvedAlternatives?.[0] || generatedText;
    } catch (err: any) {
      onAiError(
        err,
        extraType === 'overlay'
          ? 'Gagal membuat teks overlay hook.'
          : 'Gagal membuat caption lengkap.'
      );
      return null;
    }
  };

  const isBriefUnlocked = Boolean(
    project.analysisResult ||
      project.brief.topicAndCore.mainTopic ||
      project.brief.topicAndCore.workingTitle
  );
  const isScriptStepUnlocked = isBriefUnlocked;
  const isPrompterUnlocked = project.scriptVersions.length > 0;

  const setStep = (step: CreatorStep) => {
    updateProject((prev) => ({
      ...prev,
      currentStep: step,
      isBriefApproved: step >= 3 ? true : prev.isBriefApproved,
    }));
  };

  // Register Android hardware Back button handler for Konten Kreator workflow
  useEffect(() => {
    if (!onRegisterAndroidBackHandler) return;
    onRegisterAndroidBackHandler(() => {
      if (isAnalyzingBrief) {
        handleCancelAnalyzeInputs();
        return true;
      }
      if (isGeneratingScript) {
        handleCancelGenerateScript();
        return true;
      }
      const step = latestProjectRef.current.currentStep;
      if (step > 1) {
        setStep((step - 1) as CreatorStep);
        return true;
      }
      if (onExitCreator) {
        onExitCreator();
        return true;
      }
      return false;
    });
    return () => {
      onRegisterAndroidBackHandler(null);
    };
  }, [
    onRegisterAndroidBackHandler,
    isAnalyzingBrief,
    isGeneratingScript,
    handleCancelAnalyzeInputs,
    handleCancelGenerateScript,
    onExitCreator,
  ]);

  const hasValidInputsCombined =
    hasValidAnalysisInput ||
    combineCreatorSourcesContext(project.inputSources).validSources.length > 0;

  const maxUnlockedStep: StepNavNumber = isPrompterUnlocked
    ? 5
    : isBriefUnlocked
    ? 3
    : 1;

  const workflowNavCallbacksRef = useRef({
    handleStepClick: (_targetStep: StepNavNumber) => {},
  });

  workflowNavCallbacksRef.current = {
    handleStepClick: (targetStep: StepNavNumber) => {
      const current = latestProjectRef.current.currentStep;
      const outcome = resolveWorkflowStepClick({
        clickedStep: targetStep,
        currentStep: current,
        maxUnlockedStep,
      });

      if (outcome === 'blocked_locked') {
        return;
      }

      if (outcome === 'navigate_back' || outcome === 'navigate_forward_unlocked') {
        if (targetStep === 5) {
          onEnterEditVideo?.(latestProjectRef.current);
        }
        setStep(targetStep);
        return;
      }

      if (outcome === 'advance_from_current') {
        if (current === 1) {
          if (isBriefUnlocked && !hasValidAnalysisInput) {
            setStep(2);
            return;
          }
          if (!isAnalyzingBrief) {
            if (analysisTriggerRef.current) {
              analysisTriggerRef.current();
            } else {
              void handleAnalyzeInputs();
            }
          }
          return;
        }
        if (current === 2) {
          const briefSnap = latestProjectRef.current.brief;
          const hasTopic = Boolean(
            briefSnap.topicAndCore.mainTopic.trim() || briefSnap.topicAndCore.workingTitle.trim()
          );
          if (!hasTopic) {
            onShowToast('Isi topik utama pada brief sebelum lanjut ke Atur Skrip.', 'error');
            return;
          }
          setStep(3);
          return;
        }
        if (current === 3) {
          if (isPrompterUnlocked) {
            setStep(4);
            return;
          }
          if (!hasApiKey) {
            onRequireApiKey();
            onShowToast('Atur API Key terlebih dahulu untuk menyusun skrip.', 'info');
            return;
          }
          if (!isGeneratingScript) {
            void handleGenerateScript();
          }
          return;
        }
        if (current === 4) {
          if (latestProjectRef.current.scriptVersions.length === 0) return;
          onEnterEditVideo?.(latestProjectRef.current);
          setStep(5);
          return;
        }
      }

      if (outcome === 'run_current_step_action') {
        if (current === 1) {
          if (!isAnalyzingBrief) {
            if (analysisTriggerRef.current) {
              analysisTriggerRef.current();
            } else {
              void handleAnalyzeInputs();
            }
          }
          return;
        }
        if (current === 2) {
          setStep(3);
          return;
        }
        if (current === 3) {
          if (!hasApiKey) {
            onRequireApiKey();
            onShowToast('Atur API Key terlebih dahulu untuk menyusun skrip.', 'info');
            return;
          }
          if (!isGeneratingScript) {
            void handleGenerateScript();
          }
          return;
        }
        if (current === 4) {
          if (latestProjectRef.current.scriptVersions.length === 0) return;
          onEnterEditVideo?.(latestProjectRef.current);
          setStep(5);
          return;
        }
        if (current === 5) {
          onEnterEditVideo?.(latestProjectRef.current);
        }
      }
    },
  };

  const creatorWorkflowNavConfig = useMemo<GlobalWorkflowNavProps>(
    () => ({
      ariaLabel: 'Tahapan Alur Konten Kreator',
      mode: 'creator',
      currentStep: project.currentStep,
      steps: [
        {
          step: 1,
          testId: 'creator-nav-step-1',
          onClick: () => workflowNavCallbacksRef.current.handleStepClick(1),
          disabled: !isWorkflowStepClickable(1, project.currentStep, maxUnlockedStep),
          isBusy: isAnalyzingBrief,
          busyLabel: 'Memindai...',
          title:
            project.currentStep === 1
              ? hasValidInputsCombined
                ? 'Scan Input dan racik brief'
                : 'Tambahkan bahan atau tulis ide terlebih dahulu'
              : 'Kembali ke tahap Scan Input',
        },
        {
          step: 2,
          testId: 'creator-nav-step-2',
          onClick: () => workflowNavCallbacksRef.current.handleStepClick(2),
          disabled: !isWorkflowStepClickable(2, project.currentStep, maxUnlockedStep),
          title:
            project.currentStep === 1
              ? isBriefUnlocked && !hasValidAnalysisInput
                ? 'Lanjut ke Racik Brief'
                : 'Validasi bahan dan lanjut ke Racik Brief'
              : 'Lihat / Edit Racik Brief',
        },
        {
          step: 3,
          testId: 'creator-nav-step-3',
          onClick: () => workflowNavCallbacksRef.current.handleStepClick(3),
          disabled: !isWorkflowStepClickable(3, project.currentStep, maxUnlockedStep),
          isBusy: isGeneratingScript,
          busyLabel: 'Membuat...',
          title: !isWorkflowStepClickable(3, project.currentStep, maxUnlockedStep)
            ? 'Selesaikan Racik Brief terlebih dahulu'
            : !hasApiKey && project.currentStep === 3
            ? 'Atur API Key untuk membuat skrip'
            : 'Atur Skrip & Susun Skrip Final',
        },
        {
          step: 4,
          testId: 'creator-nav-step-4',
          onClick: () => workflowNavCallbacksRef.current.handleStepClick(4),
          disabled: !isWorkflowStepClickable(4, project.currentStep, maxUnlockedStep),
          title: !isWorkflowStepClickable(4, project.currentStep, maxUnlockedStep)
            ? 'Susun skrip di Atur Skrip terlebih dahulu'
            : project.currentStep === 3 && !isPrompterUnlocked
            ? 'Validasi pengaturan & buat Hasil Skrip'
            : project.currentStep === 4
            ? 'Lanjut ke Edit Video Otomatis 9:16'
            : 'Lihat Hasil Skrip',
        },
        {
          step: 5,
          testId: 'creator-nav-step-5',
          onClick: () => workflowNavCallbacksRef.current.handleStepClick(5),
          disabled: !isWorkflowStepClickable(5, project.currentStep, maxUnlockedStep),
          isBusy: isEnteringEditVideo,
          busyLabel: 'Menyiapkan...',
          title: !isWorkflowStepClickable(5, project.currentStep, maxUnlockedStep)
            ? 'Hasil Skrip belum tersedia. Selesaikan Atur Skrip terlebih dahulu.'
            : 'Edit Video Otomatis 9:16',
        },
      ],
    }),
    [
      project.currentStep,
      maxUnlockedStep,
      isAnalyzingBrief,
      hasValidInputsCombined,
      hasValidAnalysisInput,
      isBriefUnlocked,
      isGeneratingScript,
      hasApiKey,
      isPrompterUnlocked,
      isEnteringEditVideo,
    ]
  );

  useEffect(() => {
    if (!onWorkflowNavChange) return;
    onWorkflowNavChange(isActive ? creatorWorkflowNavConfig : null);
  }, [isActive, creatorWorkflowNavConfig, onWorkflowNavChange]);

  useRegisterProcessOverlay(
    'creator-main',
    isActive && (isAnalyzingBrief || isGeneratingScript)
      ? {
          mode: 'creator',
          stage: isAnalyzingBrief ? 'brief' : 'script',
          contextSummary: isAnalyzingBrief
            ? `${project.inputSources.filter((s) => s.extractedContent?.trim()).length || 1} sumber bahan konten`
            : `${formatDurationLabel(
                calculateCreatorWordTargets(project.scriptSettings.foundation).targetDurationSeconds
              )} · ${project.scriptSettings.foundation.platform}`,
          sourceCount: project.inputSources.length,
          durationSeconds: calculateCreatorWordTargets(project.scriptSettings.foundation)
            .targetDurationSeconds,
          priority: 25,
          cancellable: true,
          onCancel: isAnalyzingBrief ? handleCancelAnalyzeInputs : handleCancelGenerateScript,
        }
      : null
  );

  useRegisterProcessOverlay(
    'creator-refine',
    isActive && isRefiningScript
      ? {
          mode: 'creator',
          stage: 'script_refine',
          contextSummary: project.projectName || 'Poles Naskah Kreator',
          durationSeconds: calculateCreatorWordTargets(project.scriptSettings.foundation)
            .targetDurationSeconds,
          priority: 32,
          cancellable: true,
          onCancel: () => {
            refineAbortRef.current?.abort();
            setIsRefiningScript(false);
          },
        }
      : null
  );

  useRegisterProcessOverlay(
    'creator-step5-sync',
    isActive && isEnteringEditVideo && !isSendingToClipCut && !batchClipCutProgress
      ? {
          mode: 'creator',
          stage: 'step5_sync',
          contextSummary: project.projectName || 'Edit Video 9:16',
          priority: 28,
          cancellable: false,
        }
      : null
  );

  return (
    <div className="flex-1 flex flex-col space-y-3">
      {/* Top Progress Ambient Bar */}
      {(isAnalyzingBrief || isGeneratingScript || isRefiningScript) && (
        <div className="fixed top-0 left-0 right-0 z-50 h-1 bg-gradient-to-r from-violet-500 via-sky-500 to-emerald-500 animate-pulse shadow-xs" />
      )}

      {/* STEP 1 */}
      {project.currentStep === 1 && (
        <CreatorAnalysisPage
          project={project}
          savedProjects={savedProjects}
          onUpdateProject={updateProject}
          onNewProject={handleNewProject}
          onOpenProject={handleOpenProject}
          onDeleteProject={handleDeleteProject}
          onAnalyzeAll={(sources) => void handleAnalyzeInputs(sources)}
          onAnalysisReadyChange={handleAnalysisReadyChange}
          isAnalyzingBrief={isAnalyzingBrief}
          apiKey={apiKey}
          hasApiKey={hasApiKey}
          preferredModel={preferredModel}
          onAiError={onAiError}
          onRequireApiKey={onRequireApiKey}
          onShowToast={onShowToast}
          creatorHistory={creatorHistory}
          onLoadCreatorHistory={onLoadCreatorHistory}
          onDeleteCreatorHistory={onDeleteCreatorHistory}
          onDeleteCreatorHistories={onDeleteCreatorHistories}
          onClearCreatorHistory={onClearCreatorHistory}
          pinnedCreatorHistoryIds={pinnedCreatorHistoryIds}
          onTogglePinCreatorHistory={onTogglePinCreatorHistory}
          onRenameCreatorHistory={onRenameCreatorHistory}
          onCopyCreatorHistory={onCopyCreatorHistory}
          onDuplicateCreatorHistory={onDuplicateCreatorHistory}
          historyJumpToken={historyJumpToken}
          onOpenProjectHub={onOpenProjectHub}
        />
      )}

      {/* STEP 2 */}
      {project.currentStep === 2 && isBriefUnlocked && (
        <CreatorBriefPage
          brief={project.brief}
          onChangeBrief={(nextBrief: CreatorBrief) =>
            updateProject((prev) => ({
              ...prev,
              brief: nextBrief,
            }))
          }
          onSaveBrief={handleSaveProjectNow}
          onBackToAnalysis={() => setStep(1)}
          onReanalyze={() => void handleAnalyzeInputs()}
          onProceedToScript={() => {
            updateProject((prev) => ({
              ...prev,
              isBriefApproved: true,
              currentStep: 3,
            }));
          }}
          isReanalyzing={isAnalyzingBrief}
        />
      )}

      {/* STEP 3 */}
      {project.currentStep === 3 && isScriptStepUnlocked && (
        <CreatorScriptPage
          settings={project.scriptSettings}
          brief={project.brief}
          onChangeSettings={(nextSettings: CreatorScriptSettings) =>
            updateProject((prev) => ({
              ...prev,
              scriptSettings: nextSettings,
            }))
          }
          hasGeneratedScript={project.scriptVersions.length > 0}
          onGenerateScript={(note) => void handleGenerateScript(note)}
          isGenerating={isGeneratingScript}
          hasApiKey={hasApiKey}
          onRequireApiKey={onRequireApiKey}
          onShowToast={onShowToast}
          onBackToBrief={() => setStep(2)}
          onViewGeneratedScript={
            project.scriptVersions.length > 0 ? () => setStep(4) : undefined
          }
        />
      )}

      {/* STEP 4 */}
      {project.currentStep === 4 && isPrompterUnlocked && (
        <CreatorPrompterPage
          project={project}
          isRefining={isRefiningScript}
          isRegenerating={isGeneratingScript}
          onSelectVersion={handleSelectVersion}
          onUpdateScript={handleUpdateScriptFromCard}
          onRefineScript={handleRefineFromCard}
          onRegenerateScript={handleRegenerateFromCard}
          onGenerateExtra={handleGenerateExtraForVersion}
          onOpenFullTeleprompter={onOpenFullTeleprompter}
          onOpenFloatingPrompter={onOpenFloatingPrompter}
          onCopyNarration={onCopyText}
          onSaveProject={handleSaveProjectNow}
          onBackToScript={() => setStep(3)}
          onShowToast={onShowToast}
          voiceOverSettings={voiceOverSettings}
          personalVoiceProfiles={personalVoiceProfiles}
          onOpenVoiceOverSettings={onOpenVoiceOverSettings}
          apiKey={apiKey}
          hasApiKey={hasApiKey}
          onQuotaExhausted={onQuotaExhausted}
          onRequireApiKey={onRequireApiKey}
          onUpdateProductionNotes={(notes) =>
            updateProject(
              (prev) => ({
                ...prev,
                productionNotes: notes,
              }),
              true
            )
          }
          isActive={isActive}
          onScheduleFocus={onScheduleFocus}
          scheduledContentIds={scheduledContentIds}
          onSendToClipCut={onSendToClipCut}
          isSendingToClipCut={isSendingToClipCut}
          onBatchSendToClipCut={onBatchSendToClipCut}
          batchClipCutProgress={batchClipCutProgress}
          onCancelBatchClipCut={onCancelBatchClipCut}
          voCacheRefreshToken={voCacheRefreshToken}
          batchVoIssues={batchVoIssues}
          onDismissBatchVoIssues={onDismissBatchVoIssues}
        />
      )}

      {/* STEP 5: EDIT VIDEO OTOMATIS (ClipCut 9:16 Embedded) */}
      {project.currentStep === 5 && isPrompterUnlocked && renderStep5Workspace && (
        <React.Fragment key={`creator-step5-${project.projectId}`}>
          {renderStep5Workspace(project, () => setStep(4))}
        </React.Fragment>
      )}
    </div>
  );
};
