export const CODEBOOK_VERSION = '1.0' as const;

export const EVENT_TYPES = [
  'cab_arrival',
  'delivery_arrival',
  'navigation',
  'warning',
  'success',
  'notification',
  'task_complete',
  'unknown',
] as const;

export const DIRECTIONS = [
  'left',
  'right',
  'forward',
  'backward',
  'none',
  'unknown',
] as const;

export const URGENCIES = [
  'low',
  'normal',
  'high',
  'critical',
  'unknown',
] as const;

export const DISTANCES = [
  'near',
  'medium',
  'far',
  'unknown',
] as const;

export const PATTERN_CATEGORIES = [
  'Navigation',
  'Alerts',
  'Notifications',
  'Actions',
  'Safety',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];
export type Direction = (typeof DIRECTIONS)[number];
export type Urgency = (typeof URGENCIES)[number];
export type Distance = (typeof DISTANCES)[number];
export type PatternCategory = (typeof PATTERN_CATEGORIES)[number];

export interface SemanticMeaning {
  eventType: EventType;
  direction: Direction;
  urgency: Urgency;
  distance: Distance;
}

export interface AIInterpretation extends SemanticMeaning {
  confidence: number;
  requiresConfirmation: boolean;
}

export interface HapticSegment {
  type: 'pulse' | 'pause';
  durationMs: number;
  /** 0 for pause, 1..255 for pulse (ignored when hardware lacks amplitude control). */
  amplitude: number;
  label?: string;
}

export interface HapticPattern {
  codebookVersion: string;
  patternId: string;
  name: string;
  category: PatternCategory;
  description: string;
  pulseSequenceText: string;
  semantic: SemanticMeaning;
  segments: HapticSegment[];
  totalDurationMs: number;
  playable: boolean;
  reason?: 'UNSUPPORTED_MEANING';
  isCustom?: boolean;
}

export interface LibraryPattern {
  id: string;
  name: string;
  category: PatternCategory;
  meaning: string;
  description: string;
  accessibleDescription?: string;
  signalId?: StandardSignalId;
  priority?: PlaybackPriority;
  semantic: SemanticMeaning;
  codebookVersion: string;
  segments: HapticSegment[];
  totalDurationMs: number;
  pulseSequenceText: string;
  isCustom: boolean;
  iconName: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DeviceHapticCapabilities {
  platform: 'android' | 'ios' | 'web';
  hasVibrator: boolean;
  hasAmplitudeControl: boolean;
  supportsWaveform: boolean;
  sdkInt: number | null;
  nativeModuleAvailable: boolean;
  reason?: string;
}

export type PlaybackStatus =
  | 'idle'
  | 'validating'
  | 'playing'
  | 'completed'
  | 'stopping'
  | 'stopped'
  | 'unsupported'
  | 'error';

export type HapticErrorCode =
  | 'NATIVE_MODULE_UNAVAILABLE'
  | 'VIBRATOR_UNAVAILABLE'
  | 'INVALID_WAVEFORM'
  | 'PLAYBACK_ALREADY_ACTIVE'
  | 'PLAYBACK_INTERRUPTED'
  | 'NATIVE_PLAYBACK_ERROR'
  | 'PLAYBACK_TIMEOUT';

export type PlaybackSource = 'user' | 'notification' | 'navigation' | 'learning';

export interface PlaybackDiagnosticsEntry {
  requestId: number;
  patternId: string;
  source: PlaybackSource;
  ownerId: string | null;
  timestamp: string;
  validationResult: 'ok' | 'invalid';
  nativeAvailable: boolean;
  amplitudeControl: boolean;
  usedFallback: boolean;
  startResult: 'started' | 'queued' | 'blocked' | 'failed';
  errorCode: HapticErrorCode | null;
  cancellationReason: string | null;
  completionState: PlaybackStatus;
  durationMs: number;
}

export type PatternSpeed = 'slow' | 'normal' | 'fast';

/**
 * Priority tiers prevent low-priority notifications from interrupting
 * active turn-by-turn navigation or emergency alerts.
 */
export type PlaybackPriority = 1 | 2 | 3 | 4 | 5;

export const PLAYBACK_PRIORITY = {
  GENERAL: 1 as PlaybackPriority,
  MESSAGE_REMINDER: 2 as PlaybackPriority,
  NAVIGATION_CALL: 3 as PlaybackPriority,
  URGENT_NAVIGATION: 4 as PlaybackPriority,
  EMERGENCY: 5 as PlaybackPriority,
} as const;

export const STANDARD_SIGNAL_IDS = [
  'LEFT',
  'RIGHT',
  'STRAIGHT',
  'KEEP_LEFT',
  'KEEP_RIGHT',
  'TURN_AROUND',
  'STOP',
  'ARRIVAL',
  'REROUTING',
  'NAV_CANCELLED',
  'IMMEDIATE',
  'UPCOMING',
  'DISTANCE_FAR',
  'CONFIRMATION',
  'CALL',
  'MISSED_CALL',
  'OTP_CODE',
  'PAYMENT_ALERT',
  'DELIVERY_UPDATE',
  'MESSAGE',
  'IMPORTANT_MESSAGE',
  'REMINDER',
  'SOCIAL_INTERACTION',
  'APP_UPDATE',
  'GENERAL_NOTIFICATION',
  'DANGER',
  'EMERGENCY',
] as const;

export type StandardSignalId = (typeof STANDARD_SIGNAL_IDS)[number];

export interface HapticEnginePattern {
  patternId: string;
  signalId?: StandardSignalId;
  codebookVersion: string;
  name: string;
  category: PatternCategory;
  semantic: SemanticMeaning;
  description: string;
  accessibleDescription: string;
  pulseSequenceText: string;
  segments: HapticSegment[];
  pulseCount: number;
  pauseCount: number;
  pulseDurationsMs: number[];
  pauseDurationsMs: number[];
  totalDurationMs: number;
  baseIntensity: number;
  urgency: Urgency;
  priority: PlaybackPriority;
  repetition: number;
  playable: boolean;
  reason?: 'UNSUPPORTED_MEANING';
}

export interface PlaybackRequestOptions {
  soundFeedback?: boolean;
  repeatCount?: number;
  speed?: PatternSpeed;
  priority?: PlaybackPriority;
  source?: PlaybackSource;
  ownerId?: string;
  isEmergency?: boolean;
  bypassQuietHours?: boolean;
  interruptActive?: boolean;
  queueIfBusy?: boolean;
  onPlaybackOutcome?: (outcome: 'completed' | 'stopped' | 'error') => void;
}
