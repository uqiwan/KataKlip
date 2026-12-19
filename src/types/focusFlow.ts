/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type FocusFlowTabId = 'schedule' | 'vault' | 'analytics';

export type FocusTaskCategory =
  | 'riset'
  | 'produksi_batch'
  | 'rekam_teleprompter'
  | 'edit_publish';

export type FocusKanbanStatus = 'todo' | 'in_progress' | 'done';

export type FocusSessionStatus = 'idle' | 'active' | 'completed' | 'interrupted';

export type FocusPlatformId = 'tiktok' | 'instagram' | 'youtube';

export type FocusConnectorId = FocusPlatformId | 'webhook';

export interface FocusAnalyticsMetrics {
  views: number;
  engagement_rate: number;
  conversion_clicks: number;
}

export interface FocusAnalyticsIntegration {
  platform: FocusPlatformId;
  last_synced: string;
  external_id?: string;
  post_url?: string;
  metrics: FocusAnalyticsMetrics;
}

/**
 * Core PRD Section 6 Schema + Kanban/Time-Blocking Metadata
 */
export interface FocusScheduleTask {
  schedule_id: string;
  userId?: string;
  content_id: string;
  content_mode?: 'affiliate' | 'creator';
  product_title: string;
  task_category: FocusTaskCategory;
  scheduled_date: string; // YYYY-MM-DD
  time_block: string; // "HH:MM - HH:MM" strict 1-hour block
  kanban_status: FocusKanbanStatus;
  focus_session_status: FocusSessionStatus;
  habit_streak_count: number;
  focus_duration_minutes?: number;
  analytics_integration?: FocusAnalyticsIntegration | null;
  createdAt: string;
  updatedAt: string;
}

export interface FocusHabitSummary {
  dateKey: string; // YYYY-MM-DD
  userId?: string;
  completed_blocks: number;
  completed_focus_minutes: number;
  habit_streak_count: number;
  updatedAt: string;
}

export interface FocusPlatformConnector {
  platform: FocusConnectorId;
  userId?: string;
  enabled: boolean;
  accountHandle?: string;
  targetId?: string; // Video ID, Channel ID, Media ID, etc.
  webhookUrl?: string; // Outbound Make.com / Zapier webhook URL
  hasToken: boolean;
  tokenHint?: string;
  autoSyncEnabled?: boolean;
  syncIntervalMinutes?: number;
  lastSynced?: string;
  lastStatus?: string;
  updatedAt: string;
}

export interface LinkableScriptOption {
  content_id: string;
  content_mode: 'affiliate' | 'creator';
  product_title: string;
  script_title: string;
  narration_preview: string;
  duration_seconds: number;
}

export type CampaignRecommendation = 'maintain' | 'monitor' | 'stop';

export interface CampaignEvaluation {
  recommendation: CampaignRecommendation;
  label: string;
  score: number;
  reason: string;
}

export interface FocusAudioPreferences {
  enabled: boolean;
  volume: number; // 0.1 to 1.0
  startToneEnabled: boolean;
  tickEnabled: boolean;
  breakToneEnabled: boolean;
  completionToneEnabled: boolean;
  processCompletionToneEnabled: boolean;
}

export type FocusMorningIntensity = 'ringan' | 'standar' | 'intensif';

export interface FocusDisciplinePreferences {
  autoDndEnabled: boolean;
  autoFloatingWindowEnabled: boolean;
  autoTunnelModeEnabled: boolean;
  defaultMorningStartTime: string; // HH:MM
  defaultMorningIntensity: FocusMorningIntensity;
}

export interface FocusMorningBlueprintBlock {
  task_category: FocusTaskCategory;
  product_title: string;
  time_block: string;
  focus_duration_minutes: number;
  break_after_minutes: number;
  micro_hint: string;
}

