/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ListTree,
  ShieldCheck,
  Search,
  ChevronDown,
  ChevronUp,
  Layers,
  BarChart3,
  ClipboardList,
} from 'lucide-react';
import type { CreatorProject } from '../../types/creator';
import type { ProductBrief, ScriptItem } from '../../types';
import type { PersonalVoiceProfile, VoiceOverSettings } from '../../types/voiceOver';
import type { BatchClipCutProgress } from '../../utils/gagaswaraClipCutBatch';
import {
  buildCleanCreatorNarration,
  calculateCreatorWordTargets,
  creatorBriefToProductBriefStub,
  creatorScriptVersionToScriptItem,
  formatDurationLabel,
} from '../../utils/creatorHelpers';
import { buildCreatorProductionNotesSummary } from '../../utils/creatorProductionNotes';
import { validateCreatorScriptOutput } from '../../utils/creatorScriptEngine';
import { buildDownloadVideoStem } from '../../../shared/scriptNaming';
import { getConceptDisplayTitle, ScriptCard } from '../ScriptCard';
import { BatchVoReadinessBanner, type BatchVoIssuesState } from '../BatchVoReadinessBanner';
import { GLOBAL_THEME_SURFACES } from '../../utils/globalDesignTokens';
import { inspectStage4BatchReadiness } from '../../utils/stage4BatchAssets';
import { DEFAULT_VOICE_OVER_SETTINGS } from '../../utils/voiceOverConfig';

interface CreatorPrompterPageProps {
  project: CreatorProject;
  isRefining: boolean;
  isRegenerating?: boolean;
  onSelectVersion: (id: string) => void;
  onUpdateScript: (updatedScript: ScriptItem) => void;
  onRefineScript: (script: ScriptItem, refinementType: any, customInstruction?: string) => void;
  onRegenerateScript: (script: ScriptItem) => void;
  onGenerateExtra: (
    script: ScriptItem,
    extraType: 'overlay' | 'caption',
    forceRefresh?: boolean
  ) => Promise<string | null>;
  onOpenFullTeleprompter: (items: ScriptItem[], activeIdx: number, briefStub: ProductBrief) => void;
  onOpenFloatingPrompter: (items: ScriptItem[], activeIdx: number, briefStub: ProductBrief) => void;
  onCopyNarration: (text: string, label: string) => void;
  onSaveProject: () => void;
  onBackToScript: () => void;
  onShowToast: (text: string, type?: 'success' | 'error' | 'info') => void;
  voiceOverSettings?: VoiceOverSettings;
  personalVoiceProfiles?: PersonalVoiceProfile[];
  apiKey?: string;
  hasApiKey: boolean;
  onQuotaExhausted?: () => void;
  onRequireApiKey: () => void;
  onUpdateProductionNotes?: (notes: string) => void;
  isActive?: boolean;
  onScheduleFocus?: (script: ScriptItem, index: number, productTitle: string) => void;
  scheduledContentIds?: Set<string>;
  onOpenVoiceOverSettings?: () => void;
  onSendToClipCut?: (script: ScriptItem, audioBlob?: Blob | null, project?: CreatorProject) => void;
  isSendingToClipCut?: boolean;
  onBatchSendToClipCut?: (project: CreatorProject) => void;
  onBatchGenerateVoStage4?: (project: CreatorProject, options?: { forceRegenerate?: boolean }) => void;
  isGeneratingStage4?: boolean;
  onDownloadAllStage4?: (project: CreatorProject) => void;
  isDownloadingStage4?: boolean;
  stage4DownloadProgress?: string | null;
  batchClipCutProgress?: BatchClipCutProgress | null;
  onCancelBatchClipCut?: () => void;
  voCacheRefreshToken?: number;
  batchVoIssues?: BatchVoIssuesState | null;
  onDismissBatchVoIssues?: () => void;
}

export const CreatorPrompterPage: React.FC<CreatorPrompterPageProps> = ({
  project,
  isRefining,
  isRegenerating = false,
  onSelectVersion,
  onUpdateScript,
  onRefineScript,
  onRegenerateScript,
  onGenerateExtra,
  onOpenFullTeleprompter,
  onOpenFloatingPrompter,
  onCopyNarration,
  onSaveProject: _onSaveProject,
  onBackToScript: _onBackToScript,
  onShowToast,
  voiceOverSettings,
  personalVoiceProfiles,
  apiKey,
  hasApiKey,
  onQuotaExhausted,
  onRequireApiKey,
  onUpdateProductionNotes,
  isActive = true,
  onScheduleFocus,
  scheduledContentIds,
  onOpenVoiceOverSettings,
  onSendToClipCut,
  isSendingToClipCut = false,
  onBatchSendToClipCut,
  onBatchGenerateVoStage4,
  isGeneratingStage4 = false,
  onDownloadAllStage4,
  isDownloadingStage4 = false,
  stage4DownloadProgress = null,
  batchClipCutProgress = null,
  onCancelBatchClipCut,
  voCacheRefreshToken = 0,
  batchVoIssues = null,
  onDismissBatchVoIssues,
}) => {
  // 1 outer grouped dropdown (default closed -> 1 compact line) + 3 closed-by-default sub-dropdowns
  const [isGroupOpen, setIsGroupOpen] = useState(false);
  const [showInfoSkrip, setShowInfoSkrip] = useState(false);
  const [showDetailSkrip, setShowDetailSkrip] = useState(false);
  const [showProductionNotes, setShowProductionNotes] = useState(false);

  const briefStub = useMemo(() => creatorBriefToProductBriefStub(project.brief), [project.brief]);
  const productName = project.brief.topicAndCore.workingTitle || project.projectName || 'Konten Kreator';
  const wordTargets = useMemo(
    () => calculateCreatorWordTargets(project.scriptSettings.foundation),
    [project.scriptSettings.foundation]
  );

  // Konten Kreator strictly presents ONE cohesive final script
  const activeVersion = useMemo(() => {
    if (project.scriptVersions.length === 0) return undefined;
    return (
      project.scriptVersions.find((v) => v.id === project.selectedScriptVersionId) ||
      project.scriptVersions[0]
    );
  }, [project.scriptVersions, project.selectedScriptVersionId]);

  const scriptItems = useMemo(
    () => (activeVersion ? [creatorScriptVersionToScriptItem(activeVersion, project)] : []),
    [activeVersion, project]
  );

  const allCreatorScriptItems = useMemo(
    () => project.scriptVersions.map((ver) => creatorScriptVersionToScriptItem(ver, project)),
    [project]
  );

  const [stage4Readiness, setStage4Readiness] = useState<{
    voReadyCount: number;
    srtReadyCount: number;
  }>({ voReadyCount: 0, srtReadyCount: 0 });

  useEffect(() => {
    let cancelled = false;
    void inspectStage4BatchReadiness({
      scripts: allCreatorScriptItems,
      productName,
      voiceOverSettings: voiceOverSettings || DEFAULT_VOICE_OVER_SETTINGS,
    })
      .then((res) => {
        if (!cancelled) {
          setStage4Readiness({
            voReadyCount: res.voReadyCount,
            srtReadyCount: res.srtReadyCount,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStage4Readiness({ voReadyCount: 0, srtReadyCount: 0 });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [allCreatorScriptItems, productName, voiceOverSettings, voCacheRefreshToken]);

  const validation = useMemo(() => {
    if (!activeVersion) return null;
    if (activeVersion.validation) return activeVersion.validation;
    return validateCreatorScriptOutput({
      title: activeVersion.title,
      narration: buildCleanCreatorNarration(activeVersion),
      segments: activeVersion.segments,
      outline: activeVersion.outline,
      brief: project.brief,
      wordTargets,
    });
  }, [activeVersion, project.brief, wordTargets]);

  const productionSummary = useMemo(
    () => buildCreatorProductionNotesSummary(project, activeVersion),
    [project, activeVersion]
  );

  // Reset all dropdown states to closed when switching projects or script versions
  useEffect(() => {
    setIsGroupOpen(false);
    setShowInfoSkrip(false);
    setShowDetailSkrip(false);
    setShowProductionNotes(false);
  }, [project.projectId, activeVersion?.id]);

  useEffect(() => {
    if (!isActive) return;
    const scrollToTitleTop = () => {
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };
    const rafId = window.requestAnimationFrame(scrollToTitleTop);
    const timerId = window.setTimeout(scrollToTitleTop, 90);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [isActive, activeVersion?.id, project.projectId]);

  const hasMetaDetails = Boolean(
    activeVersion &&
      ((activeVersion.references?.length ?? 0) > 0 ||
        activeVersion.seoMetadata ||
        (activeVersion.outline && activeVersion.outline.length > 0))
  );

  const hasAccuracyNotes =
    productionSummary.accuracyChecklist.sourceFacts.length > 0 ||
    productionSummary.accuracyChecklist.interpretationsOrOpinions.length > 0 ||
    productionSummary.accuracyChecklist.unverifiedClaims.length > 0 ||
    productionSummary.accuracyChecklist.limitations.length > 0;

  const handleDownloadTxt = () => {
    if (!activeVersion) return;
    const textBody = `${activeVersion.title || project.projectName || 'Skrip Final'}\n\n${buildCleanCreatorNarration(
      activeVersion
    )}`;
    const activeIdx = Math.max(
      0,
      project.scriptVersions.findIndex((v) => v.id === activeVersion.id)
    );
    const stem = buildDownloadVideoStem({
      projectName: project.projectName || project.brief?.topicAndCore?.workingTitle || 'Proyek',
      order: activeIdx + 1,
      rawTitle: activeVersion.title || project.projectName || 'Naskah',
      fallbackId: activeVersion.id,
    });
    const blob = new Blob([textBody], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${stem}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onShowToast('File narasi .txt berhasil diunduh!', 'success');
  };

  const activeVersionIndex = Math.max(
    0,
    project.scriptVersions.findIndex((ver) => ver.id === activeVersion?.id)
  );

  const scopedBatchVoIssues =
    batchVoIssues &&
    batchVoIssues.scope === 'creator' &&
    batchVoIssues.projectKey === project.projectId &&
    batchVoIssues.total === project.scriptVersions.length
      ? batchVoIssues
      : null;

  return (
    <div className="animate-in fade-in duration-150 space-y-3 sm:space-y-3.5 pb-4 lg:pb-0">
      {scopedBatchVoIssues && (onBatchSendToClipCut || onBatchGenerateVoStage4) && (
        <BatchVoReadinessBanner
          issues={scopedBatchVoIssues}
          isRetrying={isSendingToClipCut || isGeneratingStage4 || Boolean(batchClipCutProgress)}
          onRetryFailed={() => {
            if (scopedBatchVoIssues.mode === 'stage4_only' && onBatchGenerateVoStage4) {
              onBatchGenerateVoStage4(project);
              return;
            }
            onBatchSendToClipCut?.(project);
          }}
          onDismiss={() => onDismissBatchVoIssues?.()}
        />
      )}

      {/* 2. Kartu Skrip Final — Narasi lisan bersih langsung tampil */}
      <div className="space-y-4">
        {scriptItems.map((script, idx) => (
          <div
            key={script.id || idx}
            onFocus={() => onSelectVersion(script.id)}
          >
            <ScriptCard
              script={script}
              index={activeVersionIndex}
              productName={productName}
              showVisualDetails={false}
              isCreatorMode={true}
              creatorLabel={project.scriptVersions.length > 1 ? undefined : 'Skrip Final'}
              creatorWordTargets={wordTargets}
              onCopyText={onCopyNarration}
              onDownloadScript={() => handleDownloadTxt()}
              onRegenerate={onRegenerateScript}
              onRefine={onRefineScript}
              isRefining={isRefining || isRegenerating}
              onOpenPrompter={(_s) => {
                onSelectVersion(script.id);
                onOpenFullTeleprompter(scriptItems, 0, briefStub);
              }}
              onOpenFloatingPrompter={(_s) => {
                onSelectVersion(script.id);
                onOpenFloatingPrompter(scriptItems, 0, briefStub);
              }}
              voiceOverSettings={voiceOverSettings}
              personalVoiceProfiles={personalVoiceProfiles}
              onOpenVoiceOverSettings={onOpenVoiceOverSettings}
              apiKey={apiKey}
              hasApiKey={hasApiKey}
              onQuotaExhausted={onQuotaExhausted}
              onRequireApiKey={onRequireApiKey}
              onShowToast={onShowToast}
              onGenerateExtra={onGenerateExtra}
              onUpdateScript={onUpdateScript}
              onScheduleFocus={
                onScheduleFocus
                  ? (s, i) => onScheduleFocus(s, i, productName)
                  : undefined
              }
              isScheduledForFocus={Boolean(
                scheduledContentIds &&
                  (scheduledContentIds.has(script.id) ||
                    scheduledContentIds.has(project.projectId))
              )}
              totalScriptCount={project.scriptVersions.length}
              scriptTitles={project.scriptVersions.map((ver, vIdx) =>
                getConceptDisplayTitle(vIdx, {
                  ...script,
                  id: ver.id,
                  title: ver.title,
                  angle: ver.title || script.angle,
                })
              )}
              onSelectScriptIndex={(nextIdx) => {
                const target = project.scriptVersions[nextIdx];
                if (target) onSelectVersion(target.id);
              }}
              onSendToClipCut={
                onSendToClipCut
                  ? (s, audioBlob) => onSendToClipCut(s, audioBlob, project)
                  : undefined
              }
              onSendAllToClipCut={
                onBatchSendToClipCut && project.scriptVersions.length > 0
                  ? () => onBatchSendToClipCut(project)
                  : undefined
              }
              isSendingToClipCut={isSendingToClipCut}
              clipCutProgress={batchClipCutProgress}
              onCancelClipCut={onCancelBatchClipCut}
              voCacheRefreshToken={voCacheRefreshToken}
              batchVoReadiness={
                scopedBatchVoIssues
                  ? {
                      readyCount: scopedBatchVoIssues.readyCount,
                      total: scopedBatchVoIssues.total,
                      failedCount: scopedBatchVoIssues.failedItems.length,
                    }
                  : null
              }
              onGenerateAllVoStage4={
                onBatchGenerateVoStage4 && project.scriptVersions.length > 0
                  ? (opts) => onBatchGenerateVoStage4(project, opts)
                  : undefined
              }
              isGeneratingAllStage4={isGeneratingStage4}
              onDownloadAllStage4={
                onDownloadAllStage4 && project.scriptVersions.length > 0
                  ? () => onDownloadAllStage4(project)
                  : undefined
              }
              isDownloadingAllStage4={isDownloadingStage4}
              stage4DownloadProgress={stage4DownloadProgress}
              stage4ReadyCount={stage4Readiness.voReadyCount}
              stage4SrtReadyCount={stage4Readiness.srtReadyCount}
            />
          </div>
        ))}
      </div>

      {/* 3. Satu Menu Besar Dropdown (Bawaan 1 Garis Tertutup): Info Skrip, Detail Skrip, & Catatan Produksi */}
      <div
        data-testid="creator-prompter-bottom-panel"
        className={`interactive-card ${GLOBAL_THEME_SURFACES.card} overflow-hidden`}
      >
        <button
          type="button"
          data-testid="creator-prompter-group-toggle"
          aria-expanded={isGroupOpen}
          onClick={() => setIsGroupOpen((prev) => !prev)}
          className={`w-full min-h-[44px] h-11 px-3.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
            isGroupOpen
              ? 'bg-violet-50/70 dark:bg-violet-950/35'
              : 'hover:bg-slate-50/80 dark:hover:bg-zinc-900/50'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-lg bg-violet-100/90 dark:bg-violet-950/70 text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0">
              <Layers className="w-3.5 h-3.5" />
            </span>
            <span className="text-xs sm:text-[13px] font-bold text-[#0F1E45] dark:text-white whitespace-nowrap truncate">
              Info, Detail &amp; Catatan Produksi
            </span>
          </span>
          {isGroupOpen ? (
            <ChevronUp className="w-4 h-4 text-violet-600 dark:text-violet-300 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 dark:text-zinc-400 shrink-0" />
          )}
        </button>

        {isGroupOpen && (
          <div
            data-testid="creator-prompter-group-content"
            className="p-2.5 sm:p-3 border-t border-slate-100 dark:border-zinc-800 space-y-2 bg-slate-50/40 dark:bg-[#121826]/70"
          >
            {/* Dropdown 1: Info Skrip (tertutup secara bawaan) */}
            <div className="rounded-xl border border-slate-200/90 dark:border-zinc-800 overflow-hidden bg-white dark:bg-[#141A29]">
              <button
                type="button"
                data-testid="creator-prompter-info-btn"
                aria-expanded={showInfoSkrip}
                onClick={() => setShowInfoSkrip((prev) => !prev)}
                className={`w-full min-h-[40px] px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                  showInfoSkrip
                    ? 'bg-violet-50/70 dark:bg-violet-950/35'
                    : 'hover:bg-slate-50 dark:hover:bg-zinc-900/50'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <BarChart3 className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                  <span className="text-xs font-bold text-[#0F1E45] dark:text-white whitespace-nowrap truncate">
                    Info Skrip
                  </span>
                </span>
                {showInfoSkrip ? (
                  <ChevronUp className="w-4 h-4 text-violet-600 dark:text-violet-300 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                )}
              </button>

              {showInfoSkrip && (
                <div
                  data-testid="creator-prompter-metrics-grid"
                  className="p-2.5 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 text-[11px]"
                >
                  {activeVersion && validation ? (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-zinc-400">
                          Target Durasi
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatDurationLabel(wordTargets.targetDurationSeconds)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-zinc-400">
                          Kecepatan
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {wordTargets.wpm} WPM
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-zinc-400">
                          Target Kata
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          ~{wordTargets.estimatedWords} kata
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-zinc-400">
                          Hasil Kata
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {validation.actualWords} kata
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-zinc-400">
                          Estimasi Durasi
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          ~{formatDurationLabel(validation.estimatedDurationSeconds)}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-500 dark:text-zinc-400">
                      Metrik target skrip akan tampil setelah skrip tersedia.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Dropdown 2: Detail Skrip (tepat di bawah Info Skrip, tertutup secara bawaan) */}
            <div className="rounded-xl border border-slate-200/90 dark:border-zinc-800 overflow-hidden bg-white dark:bg-[#141A29]">
              <button
                type="button"
                data-testid="creator-prompter-detail-btn"
                aria-expanded={showDetailSkrip}
                onClick={() => setShowDetailSkrip((prev) => !prev)}
                className={`w-full min-h-[40px] px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                  showDetailSkrip
                    ? 'bg-violet-50/70 dark:bg-violet-950/35'
                    : 'hover:bg-slate-50 dark:hover:bg-zinc-900/50'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <ListTree className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                  <span className="text-xs font-bold text-[#0F1E45] dark:text-white whitespace-nowrap truncate">
                    Detail Skrip
                  </span>
                </span>
                {showDetailSkrip ? (
                  <ChevronUp className="w-4 h-4 text-violet-600 dark:text-violet-300 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                )}
              </button>

              {showDetailSkrip && (
                <div
                  data-testid="creator-prompter-detail-panel"
                  className="p-2.5 border-t border-slate-100 dark:border-zinc-800 space-y-2 text-xs bg-slate-50/70 dark:bg-zinc-900/60"
                >
                  {hasMetaDetails && activeVersion ? (
                    <>
                      {activeVersion.outline && activeVersion.outline.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 space-y-1">
                          <div className="font-bold text-slate-800 dark:text-zinc-200">
                            Struktur Segmen ({activeVersion.outline.length} segmen)
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-zinc-300">
                            {activeVersion.outline.map((seg) => (
                              <li key={seg.segmentNumber}>
                                <strong>{seg.segmentName}</strong> (~{seg.targetWords} kata) — {seg.objective}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {(activeVersion.references?.length ?? 0) > 0 && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 space-y-1">
                          <div className="font-bold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Referensi Sumber</span>
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-zinc-300">
                            {activeVersion.references.map((r, idx) => (
                              <li key={idx}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {activeVersion.seoMetadata && (
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 space-y-1">
                          <div className="font-bold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                            <Search className="w-3.5 h-3.5 text-violet-600" />
                            <span>SEO ({activeVersion.seoMetadata.primaryKeyword})</span>
                          </div>
                          <p className="text-slate-600 dark:text-zinc-300">
                            {activeVersion.seoMetadata.videoTitle}
                          </p>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      Belum ada rincian struktur segmen, referensi, atau SEO untuk skrip ini.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Dropdown 3: Catatan Produksi (tepat di bawah Detail Skrip, tertutup secara bawaan) */}
            <div className="rounded-xl border border-slate-200/90 dark:border-zinc-800 overflow-hidden bg-white dark:bg-[#141A29]">
              <button
                type="button"
                data-testid="creator-prompter-production-btn"
                aria-expanded={showProductionNotes}
                onClick={() => setShowProductionNotes((prev) => !prev)}
                className={`w-full min-h-[40px] px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                  showProductionNotes
                    ? 'bg-violet-50/70 dark:bg-violet-950/35'
                    : 'hover:bg-slate-50 dark:hover:bg-zinc-900/50'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <ClipboardList className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                  <span className="text-xs font-bold text-[#0F1E45] dark:text-white whitespace-nowrap truncate">
                    Catatan Produksi
                  </span>
                </span>
                {showProductionNotes ? (
                  <ChevronUp className="w-4 h-4 text-violet-600 dark:text-violet-300 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                )}
              </button>

              {showProductionNotes && (
                <div
                  data-testid="creator-prompter-production-panel"
                  className="p-2.5 border-t border-slate-100 dark:border-zinc-800 space-y-2.5 text-xs bg-slate-50/70 dark:bg-zinc-900/60"
                >
                  {/* Ringkasan Pengaturan Produksi */}
                  {productionSummary.technicalSpecs.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-2 rounded-lg bg-white dark:bg-[#141A29] border border-slate-200/80 dark:border-zinc-800 text-[11px]">
                      {productionSummary.technicalSpecs.map((spec) => (
                        <div key={spec.label} className="min-w-0">
                          <div className="text-[10px] font-bold uppercase text-slate-400 dark:text-zinc-500">
                            {spec.label}
                          </div>
                          <div className="font-semibold text-slate-800 dark:text-zinc-200 truncate">
                            {spec.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Arahan Visual, Audio & Overlay per Segmen */}
                  {productionSummary.segmentCues.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-bold text-[11px] text-slate-700 dark:text-zinc-200">
                        Arahan Visual, Kamera &amp; Audio per Segmen
                      </div>
                      <div className="space-y-1.5">
                        {productionSummary.segmentCues.map((cue) => (
                          <div
                            key={cue.segmentNumber}
                            className="p-2 rounded-lg bg-white dark:bg-[#141A29] border border-slate-200/90 dark:border-zinc-800 space-y-1 text-[11px]"
                          >
                            <div className="font-bold text-violet-800 dark:text-violet-300 flex items-center justify-between gap-2">
                              <span>
                                Segmen {cue.segmentNumber}: {cue.segmentName}
                              </span>
                              {cue.timeRange && (
                                <span className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                                  {cue.timeRange}
                                </span>
                              )}
                            </div>
                            {cue.visualNote && (
                              <p className="text-slate-600 dark:text-zinc-300">
                                <strong>Visual / B-Roll:</strong> {cue.visualNote}
                              </p>
                            )}
                            {cue.audioNote && (
                              <p className="text-slate-600 dark:text-zinc-300">
                                <strong>Audio / SFX:</strong> {cue.audioNote}
                              </p>
                            )}
                            {cue.overlayText && (
                              <p className="text-slate-600 dark:text-zinc-300">
                                <strong>Teks Layar:</strong> {cue.overlayText}
                              </p>
                            )}
                            {cue.expressionOrMovement && (
                              <p className="text-slate-600 dark:text-zinc-300">
                                <strong>Ekspresi / Gerak:</strong> {cue.expressionOrMovement}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Catatan Akurasi Fakta */}
                  {hasAccuracyNotes && (
                    <div className="p-2 rounded-lg bg-amber-50/75 dark:bg-amber-950/25 border border-amber-300/60 dark:border-amber-700/40 space-y-1 text-[11px]">
                      <div className="font-bold text-amber-900 dark:text-amber-300">
                        Catatan Akurasi &amp; Referensi Fakta
                      </div>
                      {productionSummary.accuracyChecklist.sourceFacts.length > 0 && (
                        <ul className="list-disc pl-4 space-y-0.5 text-slate-700 dark:text-zinc-300">
                          {productionSummary.accuracyChecklist.sourceFacts.map((fact, idx) => (
                            <li key={`f-${idx}`}>{fact}</li>
                          ))}
                        </ul>
                      )}
                      {productionSummary.accuracyChecklist.unverifiedClaims.length > 0 && (
                        <ul className="list-disc pl-4 space-y-0.5 text-amber-800 dark:text-amber-300">
                          {productionSummary.accuracyChecklist.unverifiedClaims.map((claim, idx) => (
                            <li key={`u-${idx}`}>Perlu verifikasi: {claim}</li>
                          ))}
                        </ul>
                      )}
                      {productionSummary.accuracyChecklist.limitations.length > 0 && (
                        <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-zinc-400">
                          {productionSummary.accuracyChecklist.limitations.map((lim, idx) => (
                            <li key={`l-${idx}`}>{lim}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* Catatan Tambahan Kreator (Editable & Persisted) */}
                  <div className="space-y-1">
                    <label
                      htmlFor="creator-production-notes-input"
                      className="block text-[11px] font-bold text-slate-700 dark:text-zinc-200"
                    >
                      Catatan Produksi Tambahan
                    </label>
                    <textarea
                      id="creator-production-notes-input"
                      data-testid="creator-production-notes-textarea"
                      rows={2}
                      value={project.productionNotes || ''}
                      onChange={(e) => onUpdateProductionNotes?.(e.target.value)}
                      placeholder="Tambahkan catatan lokasi, pencahayaan, properti, atau arahan shooting..."
                      className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141A29] px-2.5 py-2 text-xs text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/35 resize-y"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
