import { AccessibilityInfo } from 'react-native';
import { notificationRepository } from '@/database/repositories';
import {
  classifyIncomingNotification,
  isGenericSystemCallLabel,
  NotificationClassification,
} from '@/features/notifications/classifier';
import {
  NavigationSequenceDecision,
  NavigationStateTracker,
  sharedNavigationTracker,
} from '@/features/notifications/parser';
import {
  getQueuedPlaybackCount,
  playEnginePattern,
  playStandardSignal,
  stopPlayback,
} from '@/features/haptics/playback/coordinator';
import {
  NOTIFICATION_DELIVERY_STATUSES,
  NotificationCategory,
  NotificationDeliveryStatus,
  NotificationEventRecord,
  RawNotificationPayloadSchema,
  ValidatedRawNotification,
} from '@/schemas/notification';
import {
  recordNotificationSpeechDedup,
  speakAccessible,
  stopSpeech,
} from '@/services/voice/speechService';
import { useNotificationStore } from '@/store/notificationStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { HapticEnginePattern, PlaybackRequestOptions, StandardSignalId } from '@/types/haptics';
import {
  drainPendingNativeNotifications,
  NativeMonitorConfigUpdate,
  RawAndroidNotification,
  RemovedAndroidNotification,
  setNativeNotificationConfig,
  subscribeToNativeNotifications,
} from '../../../modules/haptic-notifications/src';

const DEDUP_WINDOW_MS = 15_000;
const CONTENT_DEDUP_WINDOW_MS = 35_000;
const MAX_DEDUP_CACHE_SIZE = 120;
const BODY_PREVIEW_MAX_LEN = 160;

const recentNotificationMap = new Map<string, number>();
const recentContentMap = new Map<string, number>();
const activeAlertKeys = new Map<string, { category: NotificationCategory }>();
const activeCallDirections = new Map<string, string>();

export interface NotificationProcessorDeps {
  nowMs?: () => number;
  saveEvent?: typeof notificationRepository.add;
  markDismissed?: typeof notificationRepository.markDismissedByKey;
  updateDeliveryStatus?: typeof notificationRepository.updateDeliveryStatusById;
  pruneExcess?: typeof notificationRepository.pruneExcess;
  playSignal?: (signalId: StandardSignalId, options?: PlaybackRequestOptions) => Promise<boolean>;
  playPattern?: (pattern: HapticEnginePattern, options?: PlaybackRequestOptions) => Promise<boolean>;
  stopHaptics?: (reason?: 'stopped' | 'idle') => void;
  announce?: (message: string) => void;
  speak?: (message: string) => Promise<boolean> | void;
  navTracker?: NavigationStateTracker;
  onInvalidateLog?: () => void;
}

export interface ProcessNotificationResult {
  outcome:
    | 'processed'
    | 'deduplicated'
    | 'suppressed_navigation'
    | 'suppressed_noise'
    | 'invalid_payload'
    | 'ignored_summary'
    | 'background_imported';
  navigationDecision?: NavigationSequenceDecision['decision'];
  classification?: NotificationClassification;
  deliveryStatus?: NotificationDeliveryStatus;
  record?: NotificationEventRecord;
}

export function resetNotificationProcessorState(): void {
  recentNotificationMap.clear();
  recentContentMap.clear();
  activeAlertKeys.clear();
  activeCallDirections.clear();
  sharedNavigationTracker.reset();
}

function buildDedupFingerprint(raw: ValidatedRawNotification, c: NotificationClassification): string {
  return `${raw.notificationKey}|${c.normalizedTitle}|${c.normalizedBody}`;
}

function buildContentFingerprint(raw: ValidatedRawNotification, c: NotificationClassification): string {
  return `${raw.packageName}|${c.normalizedTitle.toLowerCase()}|${c.normalizedBody.toLowerCase()}`;
}

function buildSwappedContentFingerprint(
  raw: ValidatedRawNotification,
  c: NotificationClassification
): string {
  return `${raw.packageName}|${c.normalizedBody.toLowerCase()}|${c.normalizedTitle.toLowerCase()}`;
}

function pruneOldDedupEntries(now: number): void {
  for (const [key, seenAt] of recentNotificationMap.entries()) {
    if (now - seenAt > DEDUP_WINDOW_MS * 2) {
      recentNotificationMap.delete(key);
    }
  }
  for (const [key, seenAt] of recentContentMap.entries()) {
    if (now - seenAt > CONTENT_DEDUP_WINDOW_MS * 2) {
      recentContentMap.delete(key);
    }
  }
  while (recentNotificationMap.size > MAX_DEDUP_CACHE_SIZE) {
    const oldestKey = recentNotificationMap.keys().next().value;
    if (!oldestKey) break;
    recentNotificationMap.delete(oldestKey);
  }
  while (recentContentMap.size > MAX_DEDUP_CACHE_SIZE) {
    const oldestKey = recentContentMap.keys().next().value;
    if (!oldestKey) break;
    recentContentMap.delete(oldestKey);
  }
}

function toBodyPreview(text: string): string {
  if (!text) return '';
  if (text.length <= BODY_PREVIEW_MAX_LEN) return text;
  return `${text.slice(0, BODY_PREVIEW_MAX_LEN - 1).trimEnd()}…`;
}

function parseBackgroundStatus(rawStatus?: string): NotificationDeliveryStatus {
  if (
    rawStatus &&
    (NOTIFICATION_DELIVERY_STATUSES as readonly string[]).includes(rawStatus)
  ) {
    return rawStatus as NotificationDeliveryStatus;
  }
  return 'handled_in_background';
}

function defaultAnnounce(message: string): void {
  try {
    if (typeof AccessibilityInfo?.announceForAccessibility === 'function') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  } catch {
    // Non-fatal on platforms or test environments without AccessibilityInfo bridge
  }
}

function inferNonPlayedDeliveryStatus(): NotificationDeliveryStatus {
  const playback = usePlaybackStore.getState();
  const prefs = usePreferencesStore.getState();

  if (
    playback.statusMessage?.includes('Queued') ||
    getQueuedPlaybackCount() > 0
  ) {
    return 'queued';
  }
  if (!prefs.vibrationEnabled) {
    return 'muted_settings';
  }
  if (playback.statusMessage?.includes('Quiet Hours')) {
    return 'muted_quiet_hours';
  }
  return 'fallback_uncertain';
}

/**
 * Validates, deduplicates, classifies, plays (when foregrounded), and records an incoming Android
 * notification strictly on-device. Notifications already handled in Kotlin background fallback mode
 * are imported into SQLite without re-vibrating.
 */
export async function processIncomingNotification(
  rawInput: RawAndroidNotification | unknown,
  deps: NotificationProcessorDeps = {}
): Promise<ProcessNotificationResult> {
  const parsed = RawNotificationPayloadSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { outcome: 'invalid_payload' };
  }

  const raw = parsed.data;
  const classification = classifyIncomingNotification(raw);
  const stopHapticsEarly = deps.stopHaptics ?? stopPlayback;

  // Handle rapid call-state updates on the same notificationKey (incoming -> ongoing/outgoing/ended, or duplicate ring ticks)
  if (raw.callDirection && raw.callDirection !== 'none') {
    const prevCallDir = activeCallDirections.get(raw.notificationKey);
    activeCallDirections.set(raw.notificationKey, raw.callDirection);
    if (
      prevCallDir === 'incoming' &&
      (raw.callDirection === 'ongoing' || raw.callDirection === 'ended' || raw.callDirection === 'outgoing')
    ) {
      if (deps.stopHaptics) {
        stopHapticsEarly('stopped');
      } else {
        stopPlayback('stopped', { onlyIfSourceIn: ['notification'] });
      }
      void stopSpeech({ ownerId: 'notification_auto' });
      activeAlertKeys.delete(raw.notificationKey);
    }
    if (prevCallDir === raw.callDirection && (raw.callDirection === 'incoming' || raw.callDirection === 'missed')) {
      return {
        outcome: 'deduplicated',
        classification,
        deliveryStatus: 'deduplicated',
      };
    }
  } else if (
    classification.isNoise &&
    raw.category?.toLowerCase() === 'call' &&
    activeCallDirections.get(raw.notificationKey) === 'incoming'
  ) {
    activeCallDirections.set(raw.notificationKey, 'ongoing');
    if (deps.stopHaptics) {
      stopHapticsEarly('stopped');
    } else {
      stopPlayback('stopped', { onlyIfSourceIn: ['notification'] });
    }
    void stopSpeech({ ownerId: 'notification_auto' });
    activeAlertKeys.delete(raw.notificationKey);
  }

  if (
    raw.isGroupSummary &&
    !classification.isEmergency &&
    ((!classification.normalizedTitle && !classification.normalizedBody) ||
      (classification.category === 'missed_call' &&
        isGenericSystemCallLabel(classification.normalizedTitle, raw.appName) &&
        isGenericSystemCallLabel(classification.normalizedBody, raw.appName)))
  ) {
    return { outcome: 'ignored_summary' };
  }

  if (classification.isNoise) {
    return {
      outcome: 'suppressed_noise',
      classification,
      deliveryStatus: 'suppressed_noise',
    };
  }

  const now = deps.nowMs?.() ?? Date.now();
  const isNavCategory = classification.category === 'navigation' && Boolean(classification.navigation);
  const fingerprint = buildDedupFingerprint(raw, classification);
  const contentFingerprint = buildContentFingerprint(raw, classification);
  const swappedContentFingerprint = buildSwappedContentFingerprint(raw, classification);
  const previousSeenAt = recentNotificationMap.get(fingerprint);
  const previousContentSeenAt = recentContentMap.get(contentFingerprint);
  const previousSwappedSeenAt =
    swappedContentFingerprint !== contentFingerprint
      ? recentContentMap.get(swappedContentFingerprint)
      : undefined;

  if (
    !raw.handledInBackground &&
    !isNavCategory &&
    ((previousSeenAt !== undefined && now - previousSeenAt < DEDUP_WINDOW_MS) ||
      (raw.isGroupSummary &&
        previousContentSeenAt !== undefined &&
        now - previousContentSeenAt < CONTENT_DEDUP_WINDOW_MS) ||
      (previousSwappedSeenAt !== undefined &&
        now - previousSwappedSeenAt < CONTENT_DEDUP_WINDOW_MS))
  ) {
    return {
      outcome: 'deduplicated',
      classification,
      deliveryStatus: 'deduplicated',
    };
  }

  recentNotificationMap.set(fingerprint, now);
  if (classification.normalizedTitle || classification.normalizedBody) {
    recentContentMap.set(contentFingerprint, now);
  }
  pruneOldDedupEntries(now);

  const prefs = usePreferencesStore.getState();
  const isImportantCategory =
    classification.isEmergency ||
    classification.category === 'incoming_call' ||
    classification.category === 'missed_call' ||
    classification.category === 'otp' ||
    classification.category === 'payment' ||
    classification.category === 'important_message';

  const saveEvent = deps.saveEvent ?? ((entry) => notificationRepository.add(entry));
  const playSignal = deps.playSignal ?? playStandardSignal;
  const playPatternFn = deps.playPattern ?? playEnginePattern;
  const stopHapticsFn = deps.stopHaptics ?? stopPlayback;
  const announce = deps.announce ?? defaultAnnounce;
  const speak =
    deps.speak ??
    ((text: string) =>
      speakAccessible(text, {
        id: `notif_${raw.notificationKey}`,
        ownerId: 'notification_auto',
        force: Boolean(prefs.autoSpeakImportant && isImportantCategory),
        queue: true,
        interrupt: false,
        priority: classification.isEmergency ? 'emergency' : 'normal',
        dedupKey: contentFingerprint,
      }));
  const navTracker = deps.navTracker ?? sharedNavigationTracker;
  const receivedAt = new Date(
    raw.receivedAtMs > 0 ? raw.receivedAtMs : raw.postTime > 0 ? raw.postTime : now
  ).toISOString();

  if (raw.handledInBackground) {
    recordNotificationSpeechDedup(contentFingerprint, now);
    const deliveryStatus = parseBackgroundStatus(raw.backgroundDeliveryStatus);
    const record = await saveEvent({
      notificationKey: raw.notificationKey,
      packageName: raw.packageName,
      appName: raw.appName,
      title: classification.normalizedTitle || raw.appName,
      bodyPreview: toBodyPreview(classification.normalizedBody),
      category: classification.category,
      signalId: classification.signalId,
      confidence: classification.confidence,
      deliveryStatus,
      accessibleSummary: classification.accessibleSummary,
      receivedAt,
    });
    if (!deps.saveEvent || deps.pruneExcess) {
      const pruneFn = deps.pruneExcess ?? notificationRepository.pruneExcess;
      void pruneFn(250).catch(() => undefined);
    }
    deps.onInvalidateLog?.();
    return {
      outcome: 'background_imported',
      classification,
      deliveryStatus,
      record,
    };
  }

  let deliveryStatus: NotificationDeliveryStatus;
  let navigationDecision: NavigationSequenceDecision['decision'] | undefined;
  let spokenMessage = classification.accessibleSummary;
  let persistedRecordId: string | null = null;
  const updateDeliveryStatusFn =
    deps.updateDeliveryStatus ??
    (!deps.saveEvent ? notificationRepository.updateDeliveryStatusById : undefined);

  if (isNavCategory && classification.navigation) {
    const navTimestampMs =
      raw.receivedAtMs > 0 ? raw.receivedAtMs : raw.postTime > 0 ? raw.postTime : now;
    const seq = navTracker.evaluate(classification.navigation, {
      postTimeMs: navTimestampMs,
      nowMs: now,
    });
    navigationDecision = seq.decision;

    if (seq.decision === 'fallback_abort') {
      if (seq.shouldCancelActivePlayback) {
        stopHapticsFn('stopped');
      }
      deliveryStatus = 'fallback_uncertain';
      announce(classification.accessibleSummary);
      await speak(classification.accessibleSummary);
    } else if (seq.decision === 'emit') {
      if (seq.shouldCancelActivePlayback) {
        stopHapticsFn('stopped');
      }
      activeAlertKeys.set(raw.notificationKey, { category: 'navigation' });
      const played = await playPatternFn(seq.pattern, {
        source: 'notification',
        priority: seq.pattern.priority,
        isEmergency: false,
      });

      if (played) {
        deliveryStatus = 'played';
        spokenMessage = seq.pattern.description;
        announce(spokenMessage);
        await speak(spokenMessage);
      } else {
        deliveryStatus = inferNonPlayedDeliveryStatus();
        if (deliveryStatus === 'fallback_uncertain') {
          announce(classification.accessibleSummary);
          await speak(classification.accessibleSummary);
        }
      }
    } else {
      return {
        outcome: 'suppressed_navigation',
        navigationDecision: seq.decision,
        classification,
        deliveryStatus: 'deduplicated',
      };
    }
  } else if (!classification.signalId || classification.requiresFallback) {
    deliveryStatus = 'fallback_uncertain';
    announce(classification.accessibleSummary);
    await speak(classification.accessibleSummary);
  } else {
    if (classification.category === 'incoming_call' || classification.category === 'emergency') {
      activeAlertKeys.set(raw.notificationKey, { category: classification.category });
    }

    const played = await playSignal(classification.signalId, {
      source: 'notification',
      priority: classification.priority,
      isEmergency: classification.isEmergency,
      onPlaybackOutcome: (outcome) => {
        if (outcome === 'completed' && persistedRecordId && updateDeliveryStatusFn) {
          void updateDeliveryStatusFn(persistedRecordId, 'played').then(() => {
            deps.onInvalidateLog?.();
          });
        }
      },
    });

    if (played) {
      deliveryStatus = 'played';
      announce(classification.accessibleSummary);
      await speak(classification.accessibleSummary);
    } else {
      deliveryStatus = inferNonPlayedDeliveryStatus();
      if (deliveryStatus === 'fallback_uncertain' || deliveryStatus === 'queued') {
        announce(classification.accessibleSummary);
      }
      if (deliveryStatus !== 'muted_quiet_hours' || classification.isEmergency) {
        await speak(classification.accessibleSummary);
      }
    }
  }

  const record = await saveEvent({
    notificationKey: raw.notificationKey,
    packageName: raw.packageName,
    appName: raw.appName,
    title: classification.normalizedTitle || raw.appName,
    bodyPreview: toBodyPreview(classification.normalizedBody),
    category: classification.category,
    signalId: classification.signalId,
    confidence: classification.confidence,
    deliveryStatus,
    accessibleSummary: spokenMessage,
    receivedAt,
  });
  persistedRecordId = record.id;

  if (!deps.saveEvent || deps.pruneExcess) {
    const pruneFn = deps.pruneExcess ?? notificationRepository.pruneExcess;
    void pruneFn(250).catch(() => undefined);
  }

  deps.onInvalidateLog?.();

  return {
    outcome: 'processed',
    navigationDecision,
    classification,
    deliveryStatus,
    record,
  };
}

/**
 * Stops active call/emergency/navigation tactile playback if an ongoing alert is dismissed/ended,
 * and marks any matching stored event rows as dismissed.
 */
export async function handleNotificationRemoved(
  removed: RemovedAndroidNotification,
  deps: NotificationProcessorDeps = {}
): Promise<void> {
  if (!removed?.notificationKey) return;

  const tracked = activeAlertKeys.get(removed.notificationKey);
  const categoryLower = (removed.category ?? '').toLowerCase();

  if (
    tracked?.category === 'incoming_call' ||
    tracked?.category === 'emergency' ||
    tracked?.category === 'navigation' ||
    categoryLower === 'call' ||
    categoryLower === 'alarm' ||
    categoryLower === 'navigation'
  ) {
    if (deps.stopHaptics) {
      deps.stopHaptics('stopped');
    } else {
      stopPlayback('stopped', { onlyIfSourceIn: ['notification', 'navigation'] });
    }
    void stopSpeech({ ownerId: 'notification_auto' });
    if (tracked?.category === 'navigation' || categoryLower === 'navigation') {
      (deps.navTracker ?? sharedNavigationTracker).reset();
    }
  }
  activeAlertKeys.delete(removed.notificationKey);
  activeCallDirections.delete(removed.notificationKey);

  const markDismissed =
    deps.markDismissed ?? ((key) => notificationRepository.markDismissedByKey(key));
  await markDismissed(removed.notificationKey);
  deps.onInvalidateLog?.();
}

/**
 * Pulls notifications buffered in Android SharedPreferences while the JS runtime was closed
 * and saves them into SQLite without re-playing vibrations.
 */
export async function drainAndImportPendingNotifications(
  deps: NotificationProcessorDeps = {}
): Promise<number> {
  const pending = await drainPendingNativeNotifications();
  if (pending.length === 0) return 0;

  let imported = 0;
  for (const item of pending) {
    const res = await processIncomingNotification(
      {
        ...item,
        handledInBackground: true,
      },
      deps
    );
    if (res.outcome === 'background_imported') {
      imported += 1;
    }
  }
  return imported;
}

export async function syncPreferencesToNativeListener(): Promise<void> {
  const prefs = usePreferencesStore.getState();
  if (!prefs.hydrated) return;

  const update: NativeMonitorConfigUpdate = {
    vibrationEnabled: prefs.vibrationEnabled,
    vibrationStrength: prefs.vibrationStrength,
    patternSpeed: prefs.patternSpeed,
    quietHoursEnabled: prefs.quietHoursEnabled,
    quietHoursStartHour: prefs.quietHoursStartHour,
    quietHoursEndHour: prefs.quietHoursEndHour,
    emergencyOverrideQuietHours: prefs.emergencyOverrideQuietHours,
  };

  try {
    const status = await setNativeNotificationConfig(update);
    useNotificationStore.setState({ status });
  } catch {
    // Non-fatal when running outside Android native build
  }
}

export function startNotificationProcessor(options?: {
  onInvalidateLog?: () => void;
}): () => void {
  const deps: NotificationProcessorDeps = {
    onInvalidateLog: options?.onInvalidateLog,
  };

  const unsubscribe = subscribeToNativeNotifications({
    onPosted: (payload) => {
      void processIncomingNotification(payload, deps);
    },
    onRemoved: (payload) => {
      void handleNotificationRemoved(payload, deps);
    },
    onListenerStateChanged: (payload) => {
      useNotificationStore
        .getState()
        .setServiceConnectedFromEvent(Boolean(payload?.serviceConnected));
    },
  });

  void drainAndImportPendingNotifications(deps);
  void syncPreferencesToNativeListener();
  void useNotificationStore.getState().refreshStatus();

  return unsubscribe;
}

/**
 * Replays the deterministic tactile pattern associated with a saved notification record.
 * Never fabricates patterns when no safe signal exists for the notification.
 */
export async function replayNotificationEvent(
  event: {
    packageName: string;
    appName: string;
    title: string;
    bodyPreview: string;
    category: NotificationCategory;
    signalId: StandardSignalId | null;
  },
  options: PlaybackRequestOptions = {}
): Promise<boolean> {
  let signalId = event.signalId;
  let isEmergency = event.category === 'emergency';

  if (!signalId) {
    const reclassified = classifyIncomingNotification({
      notificationKey: `replay|${event.packageName}|${event.title}`,
      packageName: event.packageName,
      appName: event.appName,
      title: event.title,
      text: event.bodyPreview,
      bigText: '',
      subText: '',
      textLines: [],
      category: null,
      isOngoing: false,
      isGroupSummary: false,
      postTime: Date.now(),
      receivedAtMs: Date.now(),
      handledInBackground: false,
    });
    if (reclassified.isNoise || reclassified.requiresFallback || !reclassified.signalId) {
      return false;
    }
    signalId = reclassified.signalId;
    isEmergency = reclassified.isEmergency;
  }

  return playStandardSignal(signalId, {
    source: 'user',
    ownerId: 'screen_notifications',
    isEmergency,
    ...options,
  });
}
