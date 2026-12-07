import { STANDARD_SIGNALS } from '@/features/haptics/codebook/signals';
import { classifyPulseLabel, SLOT_PAUSES } from '@/features/haptics/codebook/v1';
import {
  calculateTotalDurationMs,
  formatPulseSequenceText,
  validatePatternSegments,
} from '@/features/haptics/engine/validator';
import {
  MAX_PATTERN_TOTAL_DURATION_MS,
  MAX_PULSE_MS,
  MIN_PAUSE_MS,
  MIN_PULSE_MS,
  MAX_PAUSE_MS,
} from '@/schemas/pattern';
import {
  DeviceHapticCapabilities,
  HapticEnginePattern,
  HapticPattern,
  HapticSegment,
  PLAYBACK_PRIORITY,
  PatternSpeed,
  PlaybackPriority,
  StandardSignalId,
} from '@/types/haptics';

const SPEED_MULTIPLIERS: Record<PatternSpeed, number> = {
  slow: 1.35,
  normal: 1.0,
  fast: 0.78,
};

export function describeSegmentsForAccessibility(
  segments: HapticSegment[],
  meaning?: string
): string {
  if (segments.length === 0) {
    return 'No vibration pulses configured.';
  }
  const tokens = segments.map((seg) => {
    if (seg.type === 'pause') {
      return seg.durationMs >= 200 ? 'long pause' : 'short pause';
    }
    const label = classifyPulseLabel(seg.durationMs).toLowerCase();
    return `${label} pulse`;
  });

  const base = `Pattern feels like ${tokens.join(', ')}.`;
  return meaning ? `${base} Meaning: ${meaning}` : base;
}

export function buildEnginePatternMetrics(segments: HapticSegment[]) {
  const pulseDurationsMs: number[] = [];
  const pauseDurationsMs: number[] = [];
  let maxAmplitude = 0;

  for (const seg of segments) {
    if (seg.type === 'pulse') {
      pulseDurationsMs.push(seg.durationMs);
      if (seg.amplitude > maxAmplitude) maxAmplitude = seg.amplitude;
    } else {
      pauseDurationsMs.push(seg.durationMs);
    }
  }

  return {
    pulseCount: pulseDurationsMs.length,
    pauseCount: pauseDurationsMs.length,
    pulseDurationsMs,
    pauseDurationsMs,
    totalDurationMs: calculateTotalDurationMs(segments),
    baseIntensity: maxAmplitude,
  };
}

/**
 * Generates an enriched HapticEnginePattern for any standardized signal.
 */
export function encodeStandardSignal(signalId: StandardSignalId): HapticEnginePattern {
  const def = STANDARD_SIGNALS[signalId];
  const segments = validatePatternSegments(def.segments);
  const metrics = buildEnginePatternMetrics(segments);

  return {
    patternId: def.patternId,
    signalId: def.signalId,
    codebookVersion: '1.1',
    name: def.name,
    category: def.category,
    semantic: def.semantic,
    description: def.meaning,
    accessibleDescription: def.accessibleDescription,
    pulseSequenceText: formatPulseSequenceText(segments),
    segments,
    ...metrics,
    urgency: def.urgency,
    priority: def.priority,
    repetition: def.defaultRepetition,
    playable: true,
  };
}

/**
 * Composes a deterministic navigation signal binding direction + timing/distance
 * so "Turn left in 200 meters" never produces an immediate "Turn left now" waveform.
 */
export function composeNavigationSignal(params: {
  action: 'LEFT' | 'RIGHT' | 'STRAIGHT' | 'KEEP_LEFT' | 'KEEP_RIGHT' | 'TURN_AROUND' | 'STOP' | 'ARRIVAL' | 'REROUTING' | 'NAV_CANCELLED';
  timingBand?: 'immediate' | 'upcoming' | 'far' | 'none';
  distanceLabel?: string;
}): HapticEnginePattern {
  const baseDef = STANDARD_SIGNALS[params.action];
  const timingBand = params.timingBand ?? 'none';

  let modifierSignal: StandardSignalId | null = null;
  let priority: PlaybackPriority = baseDef.priority;

  if (timingBand === 'immediate') {
    modifierSignal = 'IMMEDIATE';
    priority = PLAYBACK_PRIORITY.URGENT_NAVIGATION;
  } else if (timingBand === 'upcoming') {
    modifierSignal = 'UPCOMING';
  } else if (timingBand === 'far') {
    modifierSignal = 'DISTANCE_FAR';
  }

  // Dedicated non-directional status or immediate STOP does not append redundant distance
  if (params.action === 'ARRIVAL' || params.action === 'REROUTING' || params.action === 'NAV_CANCELLED') {
    modifierSignal = null;
  }

  const composedSegments: HapticSegment[] = [...baseDef.segments];
  if (modifierSignal) {
    composedSegments.push({
      type: 'pause',
      durationMs: SLOT_PAUSES.afterDirection,
      amplitude: 0,
      label: 'Pause',
    });
    composedSegments.push(...STANDARD_SIGNALS[modifierSignal].segments);
  }

  const segments = validatePatternSegments(composedSegments);
  const metrics = buildEnginePatternMetrics(segments);
  const distanceSuffix = params.distanceLabel ? ` (${params.distanceLabel})` : '';
  const timingSuffix =
    timingBand === 'immediate'
      ? ' — right now'
      : timingBand === 'upcoming'
        ? ' — upcoming'
        : timingBand === 'far'
          ? ' — ahead'
          : '';

  const name = `${baseDef.name}${distanceSuffix}`;
  const description = `${baseDef.name}${timingSuffix}${distanceSuffix}. ${baseDef.meaning}`;

  return {
    patternId: modifierSignal ? `${baseDef.patternId}_${timingBand}` : baseDef.patternId,
    signalId: baseDef.signalId,
    codebookVersion: '1.1',
    name,
    category: baseDef.category,
    semantic: baseDef.semantic,
    description,
    accessibleDescription: describeSegmentsForAccessibility(segments, description),
    pulseSequenceText: formatPulseSequenceText(segments),
    segments,
    ...metrics,
    urgency: timingBand === 'immediate' ? 'high' : baseDef.urgency,
    priority,
    repetition: baseDef.defaultRepetition,
    playable: true,
  };
}

/**
 * Converts a legacy Codebook v1.0 pattern into a full HapticEnginePattern descriptor.
 */
export function toEnginePatternDescriptor(
  pattern: HapticPattern,
  priority: PlaybackPriority = PLAYBACK_PRIORITY.GENERAL
): HapticEnginePattern {
  const metrics = buildEnginePatternMetrics(pattern.segments);
  const resolvedPriority =
    pattern.semantic.urgency === 'critical'
      ? PLAYBACK_PRIORITY.EMERGENCY
      : pattern.semantic.urgency === 'high'
        ? PLAYBACK_PRIORITY.URGENT_NAVIGATION
        : pattern.semantic.eventType === 'navigation'
          ? PLAYBACK_PRIORITY.NAVIGATION_CALL
          : priority;

  return {
    patternId: pattern.patternId,
    codebookVersion: pattern.codebookVersion,
    name: pattern.name,
    category: pattern.category,
    semantic: pattern.semantic,
    description: pattern.description,
    accessibleDescription: describeSegmentsForAccessibility(pattern.segments, pattern.description),
    pulseSequenceText: pattern.pulseSequenceText,
    segments: pattern.segments,
    ...metrics,
    urgency: pattern.semantic.urgency,
    priority: resolvedPriority,
    repetition: 1,
    playable: pattern.playable,
    reason: pattern.reason,
  };
}

/**
 * Adapts segments for user speed, repetition, intensity preferences, and real hardware capability.
 * Intensity scaling occurs strictly once here; timing-only motors retain safe durations without amplitude distortion.
 */
export function adaptSegmentsForDevice(
  segments: HapticSegment[],
  options: {
    strength: number;
    speed: PatternSpeed;
    repeatCount: number;
    capabilities: DeviceHapticCapabilities | null;
  }
): {
  segments: HapticSegment[];
  amplitudeApplied: boolean;
} {
  const clampedStrength = Math.max(0.4, Math.min(1, options.strength));
  const multiplier = SPEED_MULTIPLIERS[options.speed] ?? 1.0;
  const repeat = Math.max(1, Math.min(3, Math.round(options.repeatCount)));
  // Assume amplitude scaling is meaningful unless hardware explicitly probes false
  const supportsAmplitude = options.capabilities ? options.capabilities.hasAmplitudeControl : true;

  const singlePass = segments.map((seg) => {
    const rawDuration = Math.round(seg.durationMs * multiplier);
    const boundedDuration =
      seg.type === 'pulse'
        ? Math.max(MIN_PULSE_MS, Math.min(MAX_PULSE_MS, rawDuration))
        : Math.max(MIN_PAUSE_MS, Math.min(MAX_PAUSE_MS, rawDuration));

    if (seg.type === 'pause') {
      return { ...seg, durationMs: boundedDuration, amplitude: 0 };
    }

    const scaledAmplitude = supportsAmplitude
      ? Math.max(35, Math.min(255, Math.round(seg.amplitude * clampedStrength)))
      : seg.amplitude;

    return {
      ...seg,
      durationMs: boundedDuration,
      amplitude: scaledAmplitude,
    };
  });

  const expanded: HapticSegment[] = [];
  let runningMs = 0;

  for (let r = 0; r < repeat; r += 1) {
    const separator: HapticSegment | null =
      r > 0
        ? {
            type: 'pause',
            durationMs: Math.round(260 * multiplier),
            amplitude: 0,
            label: 'Pause',
          }
        : null;

    const passCost =
      (separator ? separator.durationMs : 0) +
      singlePass.reduce((sum, seg) => sum + seg.durationMs, 0);

    // Keep total repeated sequence safely below MAX_PATTERN_TOTAL_DURATION_MS (10s)
    if (r > 0 && runningMs + passCost > MAX_PATTERN_TOTAL_DURATION_MS) {
      break;
    }

    if (separator) {
      expanded.push(separator);
      runningMs += separator.durationMs;
    }
    for (const seg of singlePass) {
      expanded.push(seg);
      runningMs += seg.durationMs;
    }
  }

  return {
    segments: expanded,
    amplitudeApplied: supportsAmplitude,
  };
}

/**
 * Evaluates whether Quiet Hours should suppress playback for a background notification.
 * Interactive user play actions and emergency alerts (when enabled) bypass Quiet Hours.
 */
export function isQuietHoursBlocked(params: {
  now?: Date;
  quietHoursEnabled: boolean;
  startHour: number;
  endHour: number;
  emergencyOverrideQuietHours: boolean;
  isEmergency?: boolean;
  source?: 'user' | 'notification' | 'navigation' | 'learning';
  bypassQuietHours?: boolean;
}): boolean {
  if (params.bypassQuietHours) return false;
  if (params.source === 'user' || params.source === 'learning') return false;
  if (!params.quietHoursEnabled) return false;
  if (params.isEmergency && params.emergencyOverrideQuietHours) return false;

  const hour = (params.now ?? new Date()).getHours();
  const start = ((params.startHour % 24) + 24) % 24;
  const end = ((params.endHour % 24) + 24) % 24;

  if (start === end) return false;
  if (start < end) {
    return hour >= start && hour < end;
  }
  // Overnight quiet hours (e.g. 22:00 to 07:00)
  return hour >= start || hour < end;
}

export type PriorityDecision = 'play_now' | 'interrupt_and_play' | 'queue';

/**
 * Arbitrates between an active pattern and an incoming pattern priority.
 */
export function resolvePriorityTransition(params: {
  isCurrentlyPlaying: boolean;
  activePriority: PlaybackPriority | null;
  incomingPriority: PlaybackPriority;
  source: 'user' | 'notification' | 'navigation' | 'learning';
  queueIfBusy?: boolean;
}): PriorityDecision {
  if (!params.isCurrentlyPlaying || params.activePriority === null) {
    return 'play_now';
  }
  if (params.queueIfBusy) {
    return 'queue';
  }
  if (params.source === 'user' || params.source === 'learning') {
    return 'interrupt_and_play';
  }
  if (params.incomingPriority >= PLAYBACK_PRIORITY.EMERGENCY) {
    return 'interrupt_and_play';
  }
  if (params.incomingPriority > params.activePriority) {
    return 'interrupt_and_play';
  }
  if (params.activePriority >= PLAYBACK_PRIORITY.NAVIGATION_CALL) {
    return 'queue';
  }
  return 'queue';
}
