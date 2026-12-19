import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STEP_NAV_ITEMS,
  STEP_BUTTON_FILL_OPACITY,
  WORKFLOW_NAV_CONTAINER_OPACITY,
  getStepVisualState,
  isStepAnimated,
  resolveWorkflowStepClick,
  isWorkflowStepClickable,
  normalizeClipCutSubStage,
  resolveClipCutSmartLandingStage,
  resolveClipCutStageAvailability,
  type StepNavNumber,
} from './stepNavState';

test('step navigation defines 5 steps ending with Edit Video for step 5', () => {
  assert.deepEqual(
    STEP_NAV_ITEMS.map((item) => [item.step, item.label]),
    [
      [1, 'Scan Input'],
      [2, 'Racik Brief'],
      [3, 'Atur Skrip'],
      [4, 'Hasil Skrip'],
      [5, 'Edit Video'],
    ]
  );
  assert.equal(STEP_BUTTON_FILL_OPACITY, 0.2);
  assert.equal(WORKFLOW_NAV_CONTAINER_OPACITY, 0.2);
});

test('left-to-right progression marks steps to the right as inactive gray', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((s) => getStepVisualState(s as StepNavNumber, 1)),
    ['active', 'inactive', 'inactive', 'inactive', 'inactive']
  );
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((s) => getStepVisualState(s as StepNavNumber, 2)),
    ['completed', 'active', 'inactive', 'inactive', 'inactive']
  );
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((s) => getStepVisualState(s as StepNavNumber, 3)),
    ['completed', 'completed', 'active', 'inactive', 'inactive']
  );
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((s) => getStepVisualState(s as StepNavNumber, 4)),
    ['completed', 'completed', 'completed', 'active', 'inactive']
  );
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((s) => getStepVisualState(s as StepNavNumber, 5)),
    ['completed', 'completed', 'completed', 'completed', 'active']
  );
});

test('only the currently active step has animation enabled while previous steps stay static', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((s) => isStepAnimated(s as StepNavNumber, 3)),
    [false, false, true, false, false]
  );
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((s) => isStepAnimated(s as StepNavNumber, 5)),
    [false, false, false, false, true]
  );
});

test('resolveWorkflowStepClick handles back, validation advance, unlocked jump, and locked stage blocking', () => {
  // User on Step 1: can click Step 1 (current) or Step 2 (advance_from_current), Step 3/4/5 locked
  assert.equal(resolveWorkflowStepClick({ clickedStep: 1, currentStep: 1, maxUnlockedStep: 1 }), 'run_current_step_action');
  assert.equal(resolveWorkflowStepClick({ clickedStep: 2, currentStep: 1, maxUnlockedStep: 1 }), 'advance_from_current');
  assert.equal(resolveWorkflowStepClick({ clickedStep: 3, currentStep: 1, maxUnlockedStep: 1 }), 'blocked_locked');
  assert.equal(resolveWorkflowStepClick({ clickedStep: 4, currentStep: 1, maxUnlockedStep: 1 }), 'blocked_locked');
  assert.equal(resolveWorkflowStepClick({ clickedStep: 5, currentStep: 1, maxUnlockedStep: 1 }), 'blocked_locked');
  assert.equal(isWorkflowStepClickable(2, 1, 1), true);
  assert.equal(isWorkflowStepClickable(3, 1, 1), false);

  // User on Step 4 with scripts unlocked -> clicking Step 5 advances directly to Edit Video
  assert.equal(resolveWorkflowStepClick({ clickedStep: 5, currentStep: 4, maxUnlockedStep: 5 }), 'advance_from_current');
  assert.equal(resolveWorkflowStepClick({ clickedStep: 4, currentStep: 4, maxUnlockedStep: 5 }), 'run_current_step_action');

  // User returned to Step 1 after unlocking Step 5 -> can jump directly to Step 4/5
  assert.equal(resolveWorkflowStepClick({ clickedStep: 5, currentStep: 1, maxUnlockedStep: 5 }), 'navigate_forward_unlocked');
  assert.equal(isWorkflowStepClickable(5, 1, 5), true);
});

test('normalizeClipCutSubStage maps legacy 4-tab steps cleanly into 3 unified sub-stages', () => {
  assert.equal(normalizeClipCutSubStage('express'), 'setup');
  assert.equal(normalizeClipCutSubStage('bank'), 'setup');
  assert.equal(normalizeClipCutSubStage('setup'), 'setup');
  assert.equal(normalizeClipCutSubStage('videos'), 'results');
  assert.equal(normalizeClipCutSubStage('results'), 'results');
  assert.equal(normalizeClipCutSubStage('editor'), 'editor');
  assert.equal(normalizeClipCutSubStage(null, true), 'editor');
  assert.equal(normalizeClipCutSubStage(null, false), 'setup');
});

test('resolveClipCutSmartLandingStage honors explicit setup/express to Footage upload and smart-lands when omitted', () => {
  assert.equal(
    resolveClipCutSmartLandingStage({
      explicitStep: 'express',
      videoId: 'vid-1',
      hasActiveQueueJobs: false,
      videosCount: 3,
      availableVoCount: 2,
    }),
    'editor'
  );
  // Explicit 'setup' or 'express' without videoId MUST always land in 'setup' (1. Masukkan Footage)
  assert.equal(
    resolveClipCutSmartLandingStage({
      explicitStep: 'setup',
      videoId: null,
      hasActiveQueueJobs: true,
      videosCount: 3,
      availableVoCount: 0,
    }),
    'setup'
  );
  assert.equal(
    resolveClipCutSmartLandingStage({
      explicitStep: 'express',
      videoId: null,
      hasActiveQueueJobs: true,
      videosCount: 3,
      availableVoCount: 2,
    }),
    'setup'
  );
  assert.equal(
    resolveClipCutSmartLandingStage({
      explicitStep: 'bank',
      videoId: null,
      hasActiveQueueJobs: true,
      videosCount: 5,
      availableVoCount: 0,
    }),
    'setup'
  );
  // Omitted explicitStep smart-lands on 'results' when jobs active or all VOs processed, else 'setup'
  assert.equal(
    resolveClipCutSmartLandingStage({
      explicitStep: null,
      videoId: null,
      hasActiveQueueJobs: true,
      videosCount: 3,
      availableVoCount: 2,
    }),
    'results'
  );
  assert.equal(
    resolveClipCutSmartLandingStage({
      explicitStep: null,
      videoId: null,
      hasActiveQueueJobs: false,
      videosCount: 5,
      availableVoCount: 0,
    }),
    'results'
  );
  assert.equal(
    resolveClipCutSmartLandingStage({
      explicitStep: null,
      videoId: null,
      hasActiveQueueJobs: false,
      videosCount: 2,
      availableVoCount: 3,
    }),
    'setup'
  );
});

test('resolveClipCutStageAvailability locks Stage 2 & 3 until Stage 1 produces videos', () => {
  const initial = resolveClipCutStageAvailability({
    requestedStage: 'results',
    videosCount: 0,
    hasActiveQueueJobs: false,
    hasActiveVideo: false,
  });
  assert.equal(initial.setup, true);
  assert.equal(initial.results, false);
  assert.equal(initial.editor, false);
  assert.equal(initial.effectiveStage, 'setup');

  const afterBatchWithoutSelection = resolveClipCutStageAvailability({
    requestedStage: 'editor',
    videosCount: 3,
    hasActiveQueueJobs: false,
    hasActiveVideo: false,
  });
  assert.equal(afterBatchWithoutSelection.results, true);
  assert.equal(afterBatchWithoutSelection.editor, false);
  assert.equal(afterBatchWithoutSelection.effectiveStage, 'results');

  const editingSelected = resolveClipCutStageAvailability({
    requestedStage: 'editor',
    videosCount: 3,
    hasActiveQueueJobs: false,
    hasActiveVideo: true,
  });
  assert.equal(editingSelected.results, true);
  assert.equal(editingSelected.editor, true);
  assert.equal(editingSelected.effectiveStage, 'editor');

  // Waiting VO units (menunggu_bahan) without paired footage MUST keep Stage 2 locked
  const waitingWithoutFootage = resolveClipCutStageAvailability({
    requestedStage: 'results',
    videosCount: 2,
    renderableVideosCount: 0,
    hasActiveQueueJobs: false,
    hasActiveVideo: false,
  });
  assert.equal(waitingWithoutFootage.results, false);
  assert.equal(waitingWithoutFootage.editor, false);
  assert.equal(waitingWithoutFootage.effectiveStage, 'setup');

  // Smart landing also stays on 'setup' when all videos are waiting for footage
  assert.equal(
    resolveClipCutSmartLandingStage({
      explicitStep: null,
      videoId: null,
      hasActiveQueueJobs: false,
      videosCount: 2,
      renderableVideosCount: 0,
      availableVoCount: 0,
    }),
    'setup'
  );

  // When finished outputs exist and explicitStep is omitted, smart-land straight on 'results'
  assert.equal(
    resolveClipCutSmartLandingStage({
      explicitStep: null,
      videoId: null,
      hasActiveQueueJobs: false,
      hasCompletedOutputs: true,
      videosCount: 2,
      availableVoCount: 3,
    }),
    'results'
  );
});





