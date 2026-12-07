import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import {
  adaptSegmentsForDevice,
  encodeStandardSignal,
  isQuietHoursBlocked,
  resolvePriorityTransition,
  toEnginePatternDescriptor,
} from '@/features/haptics/engine/hapticEngine';
import { validatePatternSegments } from '@/features/haptics/engine/validator';
import {
  probeDeviceHapticCapabilities,
  stopHardwarePattern,
  triggerHardwarePattern,
} from '@/services/haptics/driver';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import {
  CODEBOOK_VERSION,
  DeviceHapticCapabilities,
  HapticEnginePattern,
  HapticErrorCode,
  HapticPattern,
  HapticSegment,
  PLAYBACK_PRIORITY,
  PlaybackDiagnosticsEntry,
  PlaybackPriority,
  PlaybackRequestOptions,
  PlaybackSource,
  PlaybackStatus,
  StandardSignalId,
} from '@/types/haptics';

interface QueuedPlaybackRequest {
  pattern: HapticEnginePattern;
  options: PlaybackRequestOptions;
  requestId: number;
  ownerId: string | null;
}

export interface StopPlaybackOptions {
  ownerId?: string;
  onlyIfSourceIn?: PlaybackSource[];
  clearQueue?: boolean;
}

const MAX_QUEUED_REQUESTS = 12;
const COMPLETION_TAIL_BUFFER_MS = 45;
const MAX_PLAYBACK_WATCHDOG_MS = 30_000;

let segmentTimers: ReturnType<typeof setTimeout>[] = [];
let completionTimer: ReturnType<typeof setTimeout> | null = null;
let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
let playbackRunId = 0;
let nextRequestSeq = 0;
let latestInteractiveSeq = 0;
let coordinatorQueue: Promise<unknown> = Promise.resolve();
let pendingQueue: QueuedPlaybackRequest[] = [];
let activeRequestOptions: PlaybackRequestOptions | null = null;

function clearPlaybackTimers(): void {
  for (const t of segmentTimers) {
    clearTimeout(t);
  }
  segmentTimers = [];
  if (completionTimer) {
    clearTimeout(completionTimer);
    completionTimer = null;
  }
  if (watchdogTimer) {
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
}

function enqueueCoordinatorOperation<T>(task: () => Promise<T>): Promise<T> {
  const next = coordinatorQueue.then(task, task);
  coordinatorQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function refreshHardwareCapabilities(): DeviceHapticCapabilities {
  const caps = probeDeviceHapticCapabilities(true);
  usePlaybackStore.getState().setCapabilities(caps);
  return caps;
}

export function getQueuedPlaybackCount(): number {
  return pendingQueue.length;
}

export function getPlaybackDiagnostics(): PlaybackDiagnosticsEntry[] {
  return usePlaybackStore.getState().diagnostics;
}

export function clearPlaybackDiagnostics(): void {
  usePlaybackStore.getState().clearDiagnostics();
}

function recordDiagnostic(params: {
  requestId: number;
  patternId: string;
  source: PlaybackSource;
  ownerId: string | null;
  validationResult: 'ok' | 'invalid';
  capabilities: DeviceHapticCapabilities;
  usedFallback?: boolean;
  startResult: 'started' | 'queued' | 'blocked' | 'failed';
  errorCode?: HapticErrorCode | null;
  cancellationReason?: string | null;
  completionState: PlaybackStatus;
  durationMs: number;
}): void {
  usePlaybackStore.getState().appendDiagnostic({
    requestId: params.requestId,
    patternId: params.patternId,
    source: params.source,
    ownerId: params.ownerId,
    timestamp: new Date().toISOString(),
    validationResult: params.validationResult,
    nativeAvailable: params.capabilities.nativeModuleAvailable,
    amplitudeControl: params.capabilities.hasAmplitudeControl,
    usedFallback: Boolean(params.usedFallback),
    startResult: params.startResult,
    errorCode: params.errorCode ?? null,
    cancellationReason: params.cancellationReason ?? null,
    completionState: params.completionState,
    durationMs: Math.max(0, Math.round(params.durationMs)),
  });
}

function resolveDefaultPriority(
  source: PlaybackSource,
  isEmergency?: boolean
): PlaybackPriority {
  if (isEmergency) return PLAYBACK_PRIORITY.EMERGENCY;
  switch (source) {
    case 'navigation':
      return PLAYBACK_PRIORITY.NAVIGATION_CALL;
    case 'notification':
      return PLAYBACK_PRIORITY.MESSAGE_REMINDER;
    case 'learning':
      return PLAYBACK_PRIORITY.NAVIGATION_CALL;
    default:
      return PLAYBACK_PRIORITY.NAVIGATION_CALL;
  }
}

function isStructurallyPlayableWaveform(segments: HapticSegment[]): boolean {
  if (!Array.isArray(segments) || segments.length === 0 || segments.length > 256) {
    return false;
  }
  let totalDuration = 0;
  let hasPulse = false;

  for (const seg of segments) {
    if (!seg || !Number.isFinite(seg.durationMs) || seg.durationMs <= 0) {
      return false;
    }
    if (!Number.isFinite(seg.amplitude)) {
      return false;
    }
    if (seg.type === 'pulse' && seg.amplitude < 1) {
      return false;
    }
    totalDuration += seg.durationMs;
    if (seg.type === 'pulse') {
      hasPulse = true;
    }
  }

  return hasPulse && totalDuration > 0 && totalDuration <= 35_000;
}

function validateInputWaveform(segments: HapticSegment[]): { valid: boolean; reason?: string } {
  if (!isStructurallyPlayableWaveform(segments)) {
    return { valid: false, reason: 'Waveform contains invalid or empty segment durations.' };
  }
  try {
    validatePatternSegments(segments);
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : 'Pattern waveform failed validation.',
    };
  }
}

/**
 * Stops active haptic playback and clears pending queue when appropriate.
 * Optional scoping (`ownerId`, `onlyIfSourceIn`) prevents screen blur transitions
 * or external notification dismissals from interrupting unrelated playback.
 */
export function stopPlayback(
  reason: 'idle' | 'stopped' = 'idle',
  options?: StopPlaybackOptions
): boolean {
  const store = usePlaybackStore.getState();

  if (options?.onlyIfSourceIn && options.onlyIfSourceIn.length > 0) {
    if (!store.activeSource || !options.onlyIfSourceIn.includes(store.activeSource)) {
      return false;
    }
  }

  if (options?.ownerId) {
    const effectiveOwner = store.activeOwnerId ?? store.lastOutcomeOwnerId;
    if (effectiveOwner && effectiveOwner !== options.ownerId) {
      return false;
    }
    const isActivelyRunning = store.status === 'playing' || store.status === 'validating';
    // Never abort an unowned active playback when a different screen blurs unless that screen owns it
    if (isActivelyRunning && !store.activeOwnerId) {
      return false;
    }
  }

  const prevOwnerId = store.activeOwnerId;
  const prevPatternId = store.activePatternId;
  const stoppedActiveOptions = activeRequestOptions;
  activeRequestOptions = null;
  playbackRunId += 1;
  clearPlaybackTimers();
  let clearedQueued: QueuedPlaybackRequest[] = [];
  if (reason === 'stopped' || reason === 'idle' || options?.clearQueue) {
    clearedQueued = pendingQueue;
    pendingQueue = [];
  }

  const wasActive = store.status === 'playing' || store.status === 'validating';
  if (wasActive) {
    store.setPlaybackState({ status: 'stopping' });
    stoppedActiveOptions?.onPlaybackOutcome?.('stopped');
  }
  for (const item of clearedQueued) {
    item.options.onPlaybackOutcome?.('stopped');
  }

  try {
    stopHardwarePattern();
  } catch {
    // Hardware cancel failures must never leave coordinator state stuck
  }

  store.setPlaybackState({
    status: reason,
    activePatternId: null,
    activeRequestId: null,
    activeOwnerId: null,
    activeSource: null,
    lastOutcomePatternId: reason === 'stopped' ? prevPatternId : null,
    lastOutcomeOwnerId: reason === 'stopped' ? prevOwnerId : null,
    activeSegmentIndex: null,
    activePriority: null,
    queuedCount: pendingQueue.length,
    lastErrorCode: null,
    statusMessage: reason === 'stopped' ? 'Playback stopped.' : null,
  });

  return true;
}

function finalizeCompletedRun(runId: number): void {
  if (runId !== playbackRunId) return;

  clearPlaybackTimers();
  const completedOptions = activeRequestOptions;
  activeRequestOptions = null;
  completedOptions?.onPlaybackOutcome?.('completed');
  const next = pendingQueue.shift();

  if (next) {
    usePlaybackStore.getState().setPlaybackState({
      status: 'idle',
      activePatternId: null,
      activeRequestId: null,
      activeOwnerId: null,
      activeSource: null,
      activeSegmentIndex: null,
      activePriority: null,
      queuedCount: pendingQueue.length,
    });
    void enqueueCoordinatorOperation(() =>
      executePlaybackInternal(
        next.pattern,
        next.options,
        next.requestId,
        next.ownerId,
        false
      )
    );
    return;
  }

  const currentStore = usePlaybackStore.getState();
  currentStore.setPlaybackState({
    status: 'completed',
    activeRequestId: null,
    activeOwnerId: null,
    activeSource: null,
    lastOutcomePatternId: currentStore.activePatternId,
    lastOutcomeOwnerId: currentStore.activeOwnerId,
    activeSegmentIndex: null,
    activePriority: null,
    queuedCount: 0,
    statusMessage: 'Tactile pattern playback finished.',
  });
}

function scheduleSegmentTimeline(
  runId: number,
  segments: HapticSegment[],
  soundFeedback: boolean
): void {
  let elapsed = 0;

  segments.forEach((seg, index) => {
    const startAt = elapsed;
    const stepTimer = setTimeout(() => {
      if (runId !== playbackRunId) return;
      usePlaybackStore.getState().setPlaybackState({ activeSegmentIndex: index });
      if (soundFeedback && seg.type === 'pulse') {
        void Haptics.selectionAsync().catch(() => undefined);
      }
    }, startAt);
    segmentTimers.push(stepTimer);
    elapsed += seg.durationMs;
  });

  const completionDelayMs = Math.max(60, Math.round(elapsed) + COMPLETION_TAIL_BUFFER_MS);
  completionTimer = setTimeout(() => {
    finalizeCompletedRun(runId);
  }, completionDelayMs);

  const watchdogDelayMs = Math.min(
    MAX_PLAYBACK_WATCHDOG_MS,
    Math.max(completionDelayMs + 1500, 12_000)
  );
  watchdogTimer = setTimeout(() => {
    if (runId !== playbackRunId) return;
    finalizeCompletedRun(runId);
  }, watchdogDelayMs);
}

function shouldCancelPreviousHardwareBeforeTrigger(
  wasHardwareRunning: boolean,
  caps: DeviceHapticCapabilities
): boolean {
  if (!wasHardwareRunning) return false;
  if (Platform.OS !== 'android') return true;
  // On Android API 26+ with native HapticWaveformModule, Vibrator.vibrate(effect, attrs)
  // atomically replaces ongoing playback without an extra pre-vibrate cancel() Binder race.
  // Only issue explicit cancel when falling back to React Native's legacy Vibration API or < API 26.
  if (!caps.nativeModuleAvailable) return true;
  return caps.sdkInt !== null && caps.sdkInt < 26;
}

function computeTotalDurationMs(segments: HapticSegment[]): number {
  return segments.reduce((sum, s) => sum + s.durationMs, 0);
}

function buildUserFriendlyErrorMessage(
  errorCode: HapticErrorCode,
  reason?: string
): string {
  switch (errorCode) {
    case 'VIBRATOR_UNAVAILABLE':
      return reason ?? 'Physical vibration hardware is unavailable on this device.';
    case 'NATIVE_MODULE_UNAVAILABLE':
      return reason ?? 'Native vibration engine is unavailable in this environment.';
    case 'INVALID_WAVEFORM':
      return reason ?? 'Unable to play this tactile pattern because its timing data is invalid.';
    case 'PLAYBACK_TIMEOUT':
      return 'Playback timed out and was safely reset.';
    case 'PLAYBACK_INTERRUPTED':
      return 'Playback was replaced by a newer request.';
    default:
      return reason ?? 'Hardware vibration could not be started on this device.';
  }
}

async function executePlaybackInternal(
  pattern: HapticEnginePattern,
  options: PlaybackRequestOptions,
  requestId: number,
  ownerId: string | null,
  checkInteractiveCoalesce: boolean
): Promise<boolean> {
  const source: PlaybackSource = options.source ?? 'user';
  const isInteractive = source === 'user' || source === 'learning';

  if (checkInteractiveCoalesce && isInteractive && requestId < latestInteractiveSeq) {
    return false;
  }

  const prefs = usePreferencesStore.getState();
  const store = usePlaybackStore.getState();
  const caps = store.capabilities ?? probeDeviceHapticCapabilities();
  if (!store.capabilities) {
    store.setCapabilities(caps);
  }

  const rawDuration = computeTotalDurationMs(pattern.segments);

  if (!prefs.vibrationEnabled) {
    recordDiagnostic({
      requestId,
      patternId: pattern.patternId,
      source,
      ownerId,
      validationResult: 'ok',
      capabilities: caps,
      startResult: 'blocked',
      cancellationReason: 'vibration_disabled_in_settings',
      completionState: 'unsupported',
      durationMs: rawDuration,
    });
    store.setPlaybackState({
      status: 'unsupported',
      activePatternId: null,
      activeRequestId: null,
      activeOwnerId: null,
      activeSource: null,
      lastOutcomePatternId: pattern.patternId,
      lastOutcomeOwnerId: ownerId,
      activeSegmentIndex: null,
      activePriority: null,
      lastErrorCode: null,
      statusMessage: 'Vibration output is disabled in Settings.',
    });
    return false;
  }

  if (
    !options.bypassQuietHours &&
    isQuietHoursBlocked({
      now: new Date(),
      quietHoursEnabled: prefs.quietHoursEnabled,
      startHour: prefs.quietHoursStartHour,
      endHour: prefs.quietHoursEndHour,
      emergencyOverrideQuietHours: prefs.emergencyOverrideQuietHours,
      isEmergency: options.isEmergency ?? pattern.urgency === 'critical',
      source,
    })
  ) {
    recordDiagnostic({
      requestId,
      patternId: pattern.patternId,
      source,
      ownerId,
      validationResult: 'ok',
      capabilities: caps,
      startResult: 'blocked',
      cancellationReason: 'quiet_hours',
      completionState: 'idle',
      durationMs: rawDuration,
    });
    return false;
  }

  if (pattern.reason === 'UNSUPPORTED_MEANING') {
    recordDiagnostic({
      requestId,
      patternId: pattern.patternId,
      source,
      ownerId,
      validationResult: 'invalid',
      capabilities: caps,
      startResult: 'blocked',
      errorCode: 'INVALID_WAVEFORM',
      cancellationReason: 'unsupported_meaning',
      completionState: 'unsupported',
      durationMs: 0,
    });
    store.setPlaybackState({
      status: 'unsupported',
      activePatternId: null,
      activeRequestId: null,
      activeOwnerId: null,
      activeSource: null,
      lastOutcomePatternId: pattern.patternId,
      lastOutcomeOwnerId: ownerId,
      activeSegmentIndex: null,
      activePriority: null,
      lastErrorCode: 'INVALID_WAVEFORM',
      statusMessage:
        pattern.accessibleDescription || 'This message has no deterministic vibration pattern.',
    });
    return false;
  }

  if (!caps.hasVibrator) {
    recordDiagnostic({
      requestId,
      patternId: pattern.patternId,
      source,
      ownerId,
      validationResult: 'ok',
      capabilities: caps,
      startResult: 'failed',
      errorCode: 'VIBRATOR_UNAVAILABLE',
      completionState: 'unsupported',
      durationMs: rawDuration,
    });
    store.setPlaybackState({
      status: 'unsupported',
      activePatternId: null,
      activeRequestId: null,
      activeOwnerId: null,
      activeSource: null,
      lastOutcomePatternId: pattern.patternId,
      lastOutcomeOwnerId: ownerId,
      activeSegmentIndex: null,
      activePriority: null,
      lastErrorCode: 'VIBRATOR_UNAVAILABLE',
      statusMessage: caps.reason ?? 'Physical vibration hardware is unavailable on this device.',
    });
    return false;
  }

  const incomingPriority =
    options.priority ?? pattern.priority ?? resolveDefaultPriority(source, options.isEmergency);
  const currentState = usePlaybackStore.getState();

  const transition = resolvePriorityTransition({
    isCurrentlyPlaying: currentState.status === 'playing' || currentState.status === 'validating',
    activePriority: currentState.activePriority,
    incomingPriority,
    source,
    queueIfBusy: options.queueIfBusy,
  });

  if (transition === 'queue') {
    if (pendingQueue.length >= MAX_QUEUED_REQUESTS) {
      const dropped = pendingQueue.shift();
      dropped?.options.onPlaybackOutcome?.('stopped');
    }
    pendingQueue.push({
      pattern,
      options,
      requestId,
      ownerId,
    });
    pendingQueue.sort(
      (a, b) =>
        (b.options.priority ?? b.pattern.priority) - (a.options.priority ?? a.pattern.priority)
    );
    store.setPlaybackState({ queuedCount: pendingQueue.length });
    recordDiagnostic({
      requestId,
      patternId: pattern.patternId,
      source,
      ownerId,
      validationResult: 'ok',
      capabilities: caps,
      startResult: 'queued',
      completionState: currentState.status,
      durationMs: rawDuration,
    });
    return false;
  }

  const baseValidation = validateInputWaveform(pattern.segments);
  if (!baseValidation.valid) {
    recordDiagnostic({
      requestId,
      patternId: pattern.patternId,
      source,
      ownerId,
      validationResult: 'invalid',
      capabilities: caps,
      startResult: 'failed',
      errorCode: 'INVALID_WAVEFORM',
      completionState: 'error',
      durationMs: 0,
    });
    store.setPlaybackState({
      status: 'error',
      activePatternId: null,
      activeRequestId: null,
      activeOwnerId: null,
      activeSource: null,
      lastOutcomePatternId: pattern.patternId,
      lastOutcomeOwnerId: ownerId,
      activeSegmentIndex: null,
      activePriority: null,
      lastErrorCode: 'INVALID_WAVEFORM',
      statusMessage: buildUserFriendlyErrorMessage('INVALID_WAVEFORM', baseValidation.reason),
    });
    return false;
  }

  const adapted = adaptSegmentsForDevice(pattern.segments, {
    strength: prefs.vibrationStrength,
    speed: options.speed ?? prefs.patternSpeed,
    repeatCount: options.repeatCount ?? prefs.defaultRepetition,
    capabilities: caps,
  });

  if (!isStructurallyPlayableWaveform(adapted.segments)) {
    recordDiagnostic({
      requestId,
      patternId: pattern.patternId,
      source,
      ownerId,
      validationResult: 'invalid',
      capabilities: caps,
      startResult: 'failed',
      errorCode: 'INVALID_WAVEFORM',
      completionState: 'error',
      durationMs: 0,
    });
    store.setPlaybackState({
      status: 'error',
      activePatternId: null,
      activeRequestId: null,
      activeOwnerId: null,
      activeSource: null,
      lastOutcomePatternId: pattern.patternId,
      lastOutcomeOwnerId: ownerId,
      activeSegmentIndex: null,
      activePriority: null,
      lastErrorCode: 'INVALID_WAVEFORM',
      statusMessage: buildUserFriendlyErrorMessage('INVALID_WAVEFORM'),
    });
    return false;
  }

  const adaptedDurationMs = computeTotalDurationMs(adapted.segments);
  const adaptationNote = adapted.amplitudeApplied
    ? null
    : 'Timing-only vibration mode active on this device.';
  const wasHardwareRunning =
    currentState.status === 'playing' || currentState.status === 'validating';

  playbackRunId += 1;
  const runId = playbackRunId;
  clearPlaybackTimers();
  activeRequestOptions = options;

  store.setPlaybackState({
    status: 'validating',
    activePatternId: pattern.patternId,
    activeRequestId: requestId,
    activeOwnerId: ownerId,
    activeSource: source,
    lastOutcomePatternId: pattern.patternId,
    lastOutcomeOwnerId: ownerId,
    activePriority: incomingPriority,
    activeSegmentIndex: null,
    lastErrorCode: null,
    statusMessage: null,
    lastAdaptationNote: adaptationNote,
  });

  try {
    if (shouldCancelPreviousHardwareBeforeTrigger(wasHardwareRunning, caps)) {
      stopHardwarePattern();
    }

    const hwResult = await triggerHardwarePattern(adapted.segments);

    // If stopped or superseded by a newer request while awaiting hardware call
    if (runId !== playbackRunId) {
      if (hwResult.started && usePlaybackStore.getState().status !== 'playing') {
        stopHardwarePattern();
      }
      recordDiagnostic({
        requestId,
        patternId: pattern.patternId,
        source,
        ownerId,
        validationResult: 'ok',
        capabilities: caps,
        usedFallback: hwResult.usedFallback,
        startResult: 'blocked',
        errorCode: 'PLAYBACK_INTERRUPTED',
        cancellationReason: 'superseded_during_start',
        completionState: usePlaybackStore.getState().status,
        durationMs: adaptedDurationMs,
      });
      return false;
    }

    if (!hwResult.started) {
      const errorCode: HapticErrorCode = hwResult.errorCode ?? 'NATIVE_PLAYBACK_ERROR';
      const failedStatus: PlaybackStatus =
        errorCode === 'VIBRATOR_UNAVAILABLE' || errorCode === 'NATIVE_MODULE_UNAVAILABLE'
          ? 'unsupported'
          : 'error';

      recordDiagnostic({
        requestId,
        patternId: pattern.patternId,
        source,
        ownerId,
        validationResult: 'ok',
        capabilities: caps,
        usedFallback: hwResult.usedFallback,
        startResult: 'failed',
        errorCode,
        completionState: failedStatus,
        durationMs: adaptedDurationMs,
      });

      usePlaybackStore.getState().setPlaybackState({
        status: failedStatus,
        activePatternId: null,
        activeRequestId: null,
        activeOwnerId: null,
        activeSource: null,
        lastOutcomePatternId: pattern.patternId,
        lastOutcomeOwnerId: ownerId,
        activeSegmentIndex: null,
        activePriority: null,
        queuedCount: pendingQueue.length,
        lastErrorCode: errorCode,
        statusMessage: buildUserFriendlyErrorMessage(errorCode, hwResult.reason),
      });
      activeRequestOptions = null;
      options.onPlaybackOutcome?.('error');
      return false;
    }

    usePlaybackStore.getState().setPlaybackState({
      status: 'playing',
      activePatternId: pattern.patternId,
      activeRequestId: requestId,
      activeOwnerId: ownerId,
      activeSource: source,
      activePriority: incomingPriority,
      activeSegmentIndex: adapted.segments.length > 0 ? 0 : null,
      queuedCount: pendingQueue.length,
      lastErrorCode: null,
      lastAdaptationNote: adaptationNote,
      statusMessage: caps.reason ?? 'Hardware vibration active.',
    });

    recordDiagnostic({
      requestId,
      patternId: pattern.patternId,
      source,
      ownerId,
      validationResult: 'ok',
      capabilities: caps,
      usedFallback: hwResult.usedFallback,
      startResult: 'started',
      completionState: 'playing',
      durationMs: adaptedDurationMs,
    });

    const soundFeedback = options.soundFeedback ?? prefs.soundFeedbackEnabled;
    scheduleSegmentTimeline(runId, adapted.segments, soundFeedback);
    return true;
  } catch (error) {
    if (runId === playbackRunId) {
      clearPlaybackTimers();
      try {
        stopHardwarePattern();
      } catch {
        // Already inside catch recovery
      }
      const message =
        error instanceof Error ? error.message : 'Unexpected playback engine error.';
      recordDiagnostic({
        requestId,
        patternId: pattern.patternId,
        source,
        ownerId,
        validationResult: 'ok',
        capabilities: caps,
        startResult: 'failed',
        errorCode: 'NATIVE_PLAYBACK_ERROR',
        completionState: 'error',
        durationMs: adaptedDurationMs,
      });
      usePlaybackStore.getState().setPlaybackState({
        status: 'error',
        activePatternId: null,
        activeRequestId: null,
        activeOwnerId: null,
        activeSource: null,
        lastOutcomePatternId: pattern.patternId,
        lastOutcomeOwnerId: ownerId,
        activeSegmentIndex: null,
        activePriority: null,
        queuedCount: pendingQueue.length,
        lastErrorCode: 'NATIVE_PLAYBACK_ERROR',
        statusMessage: buildUserFriendlyErrorMessage('NATIVE_PLAYBACK_ERROR', message),
      });
      activeRequestOptions = null;
      options.onPlaybackOutcome?.('error');
    }
    return false;
  }
}

export async function playHapticSegments(
  patternId: string,
  segments: HapticSegment[],
  options: PlaybackRequestOptions = {}
): Promise<boolean> {
  const source: PlaybackSource = options.source ?? 'user';
  const requestId = ++nextRequestSeq;
  if (source === 'user' || source === 'learning') {
    latestInteractiveSeq = requestId;
  }
  const ownerId = options.ownerId ?? null;

  const priority =
    options.priority ?? resolveDefaultPriority(source, options.isEmergency);
  const hapticPattern: HapticPattern = {
    codebookVersion: CODEBOOK_VERSION,
    patternId,
    name: patternId,
    category: 'Actions',
    description: patternId,
    pulseSequenceText: '',
    semantic: {
      eventType: 'notification',
      direction: 'none',
      urgency: options.isEmergency ? 'critical' : 'normal',
      distance: 'unknown',
    },
    segments,
    totalDurationMs: computeTotalDurationMs(segments),
    playable: true,
  };
  const descriptor: HapticEnginePattern = toEnginePatternDescriptor(hapticPattern, priority);

  return enqueueCoordinatorOperation(() =>
    executePlaybackInternal(descriptor, options, requestId, ownerId, true)
  );
}

export async function playHapticPattern(
  pattern: HapticPattern,
  options: PlaybackRequestOptions = {}
): Promise<boolean> {
  const source: PlaybackSource = options.source ?? 'user';
  const requestId = ++nextRequestSeq;
  if (source === 'user' || source === 'learning') {
    latestInteractiveSeq = requestId;
  }
  const ownerId = options.ownerId ?? null;

  const priority =
    options.priority ?? resolveDefaultPriority(source, options.isEmergency);
  const descriptor: HapticEnginePattern = toEnginePatternDescriptor(pattern, priority);

  return enqueueCoordinatorOperation(() =>
    executePlaybackInternal(descriptor, options, requestId, ownerId, true)
  );
}

export async function playEnginePattern(
  pattern: HapticEnginePattern,
  options: PlaybackRequestOptions = {}
): Promise<boolean> {
  const source: PlaybackSource = options.source ?? 'user';
  const requestId = ++nextRequestSeq;
  if (source === 'user' || source === 'learning') {
    latestInteractiveSeq = requestId;
  }
  const ownerId = options.ownerId ?? null;

  return enqueueCoordinatorOperation(() =>
    executePlaybackInternal(pattern, options, requestId, ownerId, true)
  );
}

export async function playStandardSignal(
  signalId: StandardSignalId,
  options: PlaybackRequestOptions = {}
): Promise<boolean> {
  const pattern = encodeStandardSignal(signalId);
  return playEnginePattern(pattern, options);
}

/**
 * Plays multiple notification patterns strictly in sequential FIFO order without overlap.
 */
export async function playPatternSequence(
  items: { pattern: HapticEnginePattern; options?: PlaybackRequestOptions }[]
): Promise<number> {
  if (items.length === 0) return 0;

  const first = items[0];
  const sequencePriority = first.options?.priority ?? PLAYBACK_PRIORITY.MESSAGE_REMINDER;
  const startedFirst = await playEnginePattern(first.pattern, {
    ...first.options,
    priority: sequencePriority,
    queueIfBusy: false,
  });

  if (!startedFirst) {
    return 0;
  }

  let acceptedCount = 1;
  for (let i = 1; i < items.length && i < MAX_QUEUED_REQUESTS; i += 1) {
    const item = items[i];
    await playEnginePattern(item.pattern, {
      ...item.options,
      priority: sequencePriority,
      queueIfBusy: true,
    });
    acceptedCount += 1;
  }

  return acceptedCount;
}
