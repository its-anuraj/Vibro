import { AccessibilityInfo } from 'react-native';
import { encodeStandardSignal } from '@/features/haptics/engine/hapticEngine';
import {
  playPatternSequence,
  playStandardSignal,
  stopPlayback,
} from '@/features/haptics/playback/coordinator';
import { classifyIncomingNotification } from '@/features/notifications/classifier';
import { NotificationCategory, NotificationEventRecord } from '@/schemas/notification';
import { speakAccessible } from '@/services/voice/speechService';
import { usePreferencesStore } from '@/store/preferencesStore';
import {
  HapticEnginePattern,
  PLAYBACK_PRIORITY,
  PlaybackRequestOptions,
  StandardSignalId,
} from '@/types/haptics';

export type NotificationVoiceCommandIntent =
  | 'play_latest'
  | 'repeat_last'
  | 'play_recent'
  | 'play_category'
  | 'read_latest'
  | 'stop'
  | 'unrecognized';

export interface NotificationVoiceCommandResult {
  intent: NotificationVoiceCommandIntent;
  status: 'played' | 'empty' | 'stopped' | 'muted' | 'unrecognized';
  playedCount: number;
  matchedEvents: NotificationEventRecord[];
  message: string;
}

export interface NotificationVoiceCommandDeps {
  playSignal?: (signalId: StandardSignalId, options?: PlaybackRequestOptions) => Promise<boolean>;
  playSequence?: (
    items: { pattern: HapticEnginePattern; options?: PlaybackRequestOptions }[]
  ) => Promise<number>;
  stopHaptics?: (reason?: 'stopped' | 'idle') => void;
  speak?: (text: string) => Promise<boolean> | void;
  announce?: (text: string) => void;
}

function defaultAnnounce(message: string): void {
  try {
    AccessibilityInfo.announceForAccessibility?.(message);
  } catch {
    // Safe fallback
  }
}

function resolveSignalForRecord(event: NotificationEventRecord): StandardSignalId | null {
  if (event.signalId) return event.signalId;
  const reclassified = classifyIncomingNotification({
    notificationKey: event.notificationKey,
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
  if (reclassified.isNoise || reclassified.requiresFallback) {
    return null;
  }
  return reclassified.signalId;
}

function extractRequestedCategoryFilter(lower: string): {
  label: string;
  categories: NotificationCategory[];
} | null {
  if (/\b(missed\s*calls?|voicemails?)\b/.test(lower)) {
    return { label: 'missed call', categories: ['missed_call'] };
  }
  if (/\b(calls?|calling|phone)\b/.test(lower)) {
    return { label: 'call', categories: ['incoming_call', 'missed_call'] };
  }
  if (/\b(messages?|texts?|chats?|sms|whatsapp|dm)\b/.test(lower)) {
    return { label: 'message', categories: ['message', 'important_message'] };
  }
  if (/\b(payments?|bank|transactions?|transfers?|upi)\b/.test(lower)) {
    return { label: 'payment', categories: ['payment'] };
  }
  if (/\b(otps?|verification\s*codes?|passcodes?|codes?|2fa)\b/.test(lower)) {
    return { label: 'verification code', categories: ['otp'] };
  }
  if (/\b(deliver(?:y|ies)|orders?|packages?|shipments?)\b/.test(lower)) {
    return { label: 'delivery', categories: ['delivery'] };
  }
  if (/\b(reminders?|calendar|events?|meetings?|appointments?)\b/.test(lower)) {
    return { label: 'reminder', categories: ['reminder'] };
  }
  if (/\b(emergenc(?:y|ies)|security|alerts?)\b/.test(lower)) {
    return { label: 'alert', categories: ['emergency', 'app_alert'] };
  }
  if (/\b(social|likes?|comments?)\b/.test(lower)) {
    return { label: 'social', categories: ['social'] };
  }
  if (/\b(updates?)\b/.test(lower)) {
    return { label: 'app update', categories: ['app_update'] };
  }
  return null;
}

export function parseNotificationVoiceIntent(transcript: string): {
  intent: NotificationVoiceCommandIntent;
  categoryFilter: { label: string; categories: NotificationCategory[] } | null;
} {
  const lower = transcript.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!lower) {
    return { intent: 'unrecognized', categoryFilter: null };
  }

  if (/\b(stop|cancel|quiet|silence|mute|halt)\b/.test(lower)) {
    return { intent: 'stop', categoryFilter: null };
  }

  if (/\b(read|speak|what\s+(?:was|is)|tell\s+me)\b.*\b(notification|last|latest|message)\b/.test(lower)) {
    return { intent: 'read_latest', categoryFilter: null };
  }

  const categoryFilter = extractRequestedCategoryFilter(lower);

  if (
    /\b(recent\s+notifications?|recent\s+alerts?|all\s+recent|last\s+(?:few|\d+)\s+notifications?|my\s+notifications?)\b/.test(
      lower
    ) &&
    /\b(play|vibrate|feel|replay|run)\b/.test(lower)
  ) {
    return { intent: 'play_recent', categoryFilter: null };
  }

  if (
    categoryFilter &&
    /\b(play|vibrate|feel|repeat|replay|latest|last|newest|recent)\b/.test(lower)
  ) {
    return { intent: 'play_category', categoryFilter };
  }

  if (/\b(repeat|replay|again|one\s+more\s+time)\b/.test(lower)) {
    return { intent: 'repeat_last', categoryFilter: null };
  }

  if (
    /\b(latest|last|newest|current|vibrate|play|feel)\b.*\b(notification|notifications|alert|alerts)\b/.test(
      lower
    ) ||
    /^(vibrate|play|feel)\s+(it|that|this|latest|last)$/.test(lower)
  ) {
    return { intent: 'play_latest', categoryFilter: null };
  }

  return { intent: 'unrecognized', categoryFilter: null };
}

/**
 * Executes voice commands on the chronological notification history using Vibro's
 * centralized haptic playback coordinator with minimal spoken feedback only when helpful.
 */
export async function executeNotificationVoiceCommand(
  transcript: string,
  events: NotificationEventRecord[],
  deps: NotificationVoiceCommandDeps = {}
): Promise<NotificationVoiceCommandResult> {
  const playSignalFn = deps.playSignal ?? playStandardSignal;
  const playSequenceFn = deps.playSequence ?? playPatternSequence;
  const stopFn = deps.stopHaptics ?? stopPlayback;
  const speakFn = deps.speak ?? ((text: string) => speakAccessible(text, { force: true }));
  const announceFn = deps.announce ?? defaultAnnounce;

  const { intent, categoryFilter } = parseNotificationVoiceIntent(transcript);

  if (intent === 'stop') {
    stopFn('stopped');
    const message = 'Stopped vibration.';
    announceFn(message);
    return {
      intent,
      status: 'stopped',
      playedCount: 0,
      matchedEvents: [],
      message,
    };
  }

  if (intent === 'unrecognized') {
    const message =
      'Say vibrate my latest notification, repeat the last notification, or play my recent notifications.';
    announceFn(message);
    await speakFn(message);
    return {
      intent,
      status: 'unrecognized',
      playedCount: 0,
      matchedEvents: [],
      message,
    };
  }

  const orderedEvents = [...events].sort(
    (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
  );

  if (orderedEvents.length === 0) {
    const message = 'No notifications yet.';
    announceFn(message);
    await speakFn(message);
    return {
      intent,
      status: 'empty',
      playedCount: 0,
      matchedEvents: [],
      message,
    };
  }

  const { vibrationEnabled } = usePreferencesStore.getState();
  if (!vibrationEnabled && intent !== 'read_latest') {
    const message = 'Vibration playback is turned off in Settings.';
    announceFn(message);
    await speakFn(message);
    return {
      intent,
      status: 'muted',
      playedCount: 0,
      matchedEvents: [],
      message,
    };
  }

  if (intent === 'read_latest') {
    const latest = orderedEvents[0];
    const sig = resolveSignalForRecord(latest);
    if (sig && vibrationEnabled) {
      await playSignalFn(sig, {
        source: 'user',
        ownerId: 'screen_notifications',
        isEmergency: latest.category === 'emergency',
      });
    }
    const summary = `${latest.appName}: ${latest.title}. ${latest.bodyPreview}`.trim();
    announceFn(summary);
    await speakFn(summary);
    return {
      intent,
      status: 'played',
      playedCount: sig ? 1 : 0,
      matchedEvents: [latest],
      message: summary,
    };
  }

  if (intent === 'play_recent') {
    const recentPlayable: { event: NotificationEventRecord; signalId: StandardSignalId }[] = [];
    for (const ev of orderedEvents) {
      const sig = resolveSignalForRecord(ev);
      if (sig) {
        recentPlayable.push({ event: ev, signalId: sig });
      }
      if (recentPlayable.length >= 4) break;
    }

    if (recentPlayable.length === 0) {
      const message = 'No recent notifications have a tactile pattern.';
      announceFn(message);
      await speakFn(message);
      return {
        intent,
        status: 'empty',
        playedCount: 0,
        matchedEvents: [],
        message,
      };
    }

    const sequenceItems = recentPlayable.map((item) => ({
      pattern: encodeStandardSignal(item.signalId),
      options: {
        source: 'user' as const,
        ownerId: 'screen_notifications',
        priority: PLAYBACK_PRIORITY.MESSAGE_REMINDER,
        isEmergency: item.event.category === 'emergency',
      },
    }));

    const accepted = await playSequenceFn(sequenceItems);
    if (accepted === 0) {
      const message = 'Unable to play tactile sequence on this device.';
      announceFn(message);
      await speakFn(message);
      return {
        intent,
        status: 'muted',
        playedCount: 0,
        matchedEvents: [],
        message,
      };
    }

    const matchedEvents = recentPlayable.slice(0, accepted).map((x) => x.event);
    const message = `Playing ${accepted} recent ${accepted === 1 ? 'notification' : 'notifications'}.`;
    announceFn(message);
    return {
      intent,
      status: 'played',
      playedCount: accepted,
      matchedEvents,
      message,
    };
  }

  const candidatePool =
    intent === 'play_category' && categoryFilter
      ? orderedEvents.filter((ev) => categoryFilter.categories.includes(ev.category))
      : orderedEvents;

  if (candidatePool.length === 0) {
    const label = categoryFilter?.label ?? 'matching';
    const message = `No recent ${label} notifications found.`;
    announceFn(message);
    await speakFn(message);
    return {
      intent,
      status: 'empty',
      playedCount: 0,
      matchedEvents: [],
      message,
    };
  }

  const target = candidatePool.find((ev) => resolveSignalForRecord(ev) !== null) ?? candidatePool[0];
  const targetSignal = resolveSignalForRecord(target);

  if (!targetSignal) {
    const message = `Latest ${categoryFilter?.label ?? ''} notification had no tactile pattern.`;
    announceFn(message);
    await speakFn(message);
    return {
      intent,
      status: 'empty',
      playedCount: 0,
      matchedEvents: [],
      message,
    };
  }

  const started = await playSignalFn(targetSignal, {
    source: 'user',
    ownerId: 'screen_notifications',
    isEmergency: target.category === 'emergency',
  });

  if (!started) {
    const message = 'Unable to trigger vibration on this device.';
    announceFn(message);
    await speakFn(message);
    return {
      intent,
      status: 'muted',
      playedCount: 0,
      matchedEvents: [target],
      message,
    };
  }

  const message = `Playing ${target.appName}: ${target.title}.`;
  announceFn(message);
  return {
    intent,
    status: 'played',
    playedCount: 1,
    matchedEvents: [target],
    message,
  };
}
