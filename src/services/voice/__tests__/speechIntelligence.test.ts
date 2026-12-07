import * as Speech from 'expo-speech';
import { classifyIncomingNotification } from '@/features/notifications/classifier';
import {
  drainAndImportPendingNotifications,
  handleNotificationRemoved,
  processIncomingNotification,
  resetNotificationProcessorState,
} from '@/features/notifications/processor';
import {
  NotificationEventRecord,
  RawNotificationPayloadSchema,
} from '@/schemas/notification';
import {
  detectSpeechLanguage,
  segmentMultilingualSpeech,
} from '@/services/voice/languageDetector';
import {
  chunkSpeechText,
  preprocessTextForSpeech,
} from '@/services/voice/speechPreprocessor';
import {
  getPendingSpeechQueueCount,
  refreshAvailableSpeechVoices,
  replayLastSpeech,
  resetSpeechQueueState,
  speakAccessible,
  stopSpeech,
} from '@/services/voice/speechService';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useSpeechStore } from '@/store/speechStore';
import * as nativeBridge from '../../../../modules/haptic-notifications/src';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

const mockedVoices = [
  { identifier: 'en-us-x-sfg-local', name: 'US Local', quality: 'Default', language: 'en-US' },
  { identifier: 'en-in-x-enc-local', name: 'India English Enhanced', quality: 'Enhanced', language: 'en-IN' },
  { identifier: 'hi-in-x-hie-local', name: 'Hindi India Enhanced', quality: 'Enhanced', language: 'hi-IN' },
];

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(async () => undefined),
  isSpeakingAsync: jest.fn(async () => false),
  getAvailableVoicesAsync: jest.fn(async () => mockedVoices),
}));

jest.mock('../../../../modules/haptic-notifications/src', () => {
  const actual = jest.requireActual('../../../../modules/haptic-notifications/src');
  return {
    ...actual,
    drainPendingNativeNotifications: jest.fn(async () => []),
    setNativeNotificationConfig: jest.fn(async (cfg) => ({
      supported: false,
      permissionGranted: false,
      serviceConnected: false,
      batteryOptimizationIgnored: false,
      monitoringEnabled: cfg.monitoringEnabled ?? true,
      backgroundHapticsEnabled: cfg.backgroundHapticsEnabled ?? true,
      emergencyPassThrough: cfg.emergencyPassThrough ?? true,
      monitoredPackages: cfg.monitoredPackages ?? [],
    })),
  };
});

function buildRaw(overrides: Partial<Record<string, unknown>> = {}) {
  return RawNotificationPayloadSchema.parse({
    notificationKey: '0|com.google.android.dialer|100|null|1000',
    packageName: 'com.google.android.dialer',
    appName: 'Phone',
    title: 'Sam',
    text: 'Incoming call',
    postTime: 1_700_000_000_000,
    receivedAtMs: 1_700_000_000_200,
    ...overrides,
  });
}

describe('Vibro Call Direction & Rapid State Safety', () => {
  beforeEach(() => {
    resetNotificationProcessorState();
    resetSpeechQueueState();
    usePlaybackStore.getState().resetPlayback();
    useSpeechStore.getState().resetSpeechState();
    usePreferencesStore.setState({
      vibrationEnabled: true,
      speechFeedbackEnabled: true,
      autoSpeakImportant: false,
      speechLanguage: 'auto',
      quietHoursEnabled: false,
    });
    jest.clearAllMocks();
  });

  it('distinguishes saved/unknown incoming calls from outgoing, ongoing, missed, and ended calls', () => {
    const incomingSaved = classifyIncomingNotification(
      buildRaw({
        category: 'call',
        callDirection: 'incoming',
        title: 'Priya Sharma',
        text: 'Incoming call',
      })
    );
    expect(incomingSaved.category).toBe('incoming_call');
    expect(incomingSaved.signalId).toBe('CALL');
    expect(incomingSaved.accessibleSummary).toBe('Incoming call from Priya Sharma');

    const incomingUnknown = classifyIncomingNotification(
      buildRaw({
        category: 'call',
        callDirection: 'incoming',
        title: 'Phone',
        text: 'Incoming call',
      })
    );
    expect(incomingUnknown.category).toBe('incoming_call');
    expect(incomingUnknown.accessibleSummary).toBe('Incoming call from unknown caller');

    const outgoingSaved = classifyIncomingNotification(
      buildRaw({
        category: 'call',
        callDirection: 'outgoing',
        title: 'Rahul Verma',
        text: 'Calling...',
        isOngoing: true,
      })
    );
    expect(outgoingSaved.isNoise).toBe(true);
    expect(outgoingSaved.signalId).toBeNull();

    // Even if native callDirection was omitted, bare CATEGORY_CALL with "Calling..." must NEVER be incoming
    const outgoingFallbackText = classifyIncomingNotification(
      buildRaw({
        category: 'call',
        title: 'Rahul Verma',
        text: 'Dialing',
        isOngoing: true,
      })
    );
    expect(outgoingFallbackText.isNoise).toBe(true);
    expect(outgoingFallbackText.signalId).toBeNull();

    const outgoingUnknownNumber = classifyIncomingNotification(
      buildRaw({
        category: 'call',
        callDirection: 'outgoing',
        title: '+91 98765 43210',
        text: 'Calling',
        isOngoing: true,
      })
    );
    expect(outgoingUnknownNumber.isNoise).toBe(true);
    expect(outgoingUnknownNumber.signalId).toBeNull();

    const missed = classifyIncomingNotification(
      buildRaw({
        category: 'call',
        callDirection: 'missed',
        title: 'Mom',
        text: 'Missed call',
      })
    );
    expect(missed.category).toBe('missed_call');
    expect(missed.signalId).toBe('MISSED_CALL');
    expect(missed.accessibleSummary).toBe('Missed call from Mom');

    const missedGroupSummary = classifyIncomingNotification(
      buildRaw({
        notificationKey: '0|com.google.android.dialer|0|GroupSummary_MissedCall|1000',
        category: 'missed_call',
        callDirection: 'missed',
        title: 'Missed call',
        text: '\u202a555-0200\u202c',
        isGroupSummary: true,
      })
    );
    expect(missedGroupSummary.category).toBe('missed_call');
    expect(missedGroupSummary.accessibleSummary).toBe('Missed call from 555-0200');
    expect(missedGroupSummary.accessibleSummary).not.toContain('Missed call from Missed call');

    const ended = classifyIncomingNotification(
      buildRaw({
        category: 'call',
        callDirection: 'ended',
        title: 'Mom',
        text: 'Call ended',
      })
    );
    expect(ended.isNoise).toBe(true);
    expect(ended.signalId).toBeNull();
  });

  it('deduplicates Google Dialer GroupSummary and child missed-call posts that swap title and body', async () => {
    const playSpy = jest.fn(async () => true);
    const speakSpy = jest.fn(async () => true);
    const saveEvent = async (
      e: Omit<NotificationEventRecord, 'id' | 'receivedAt'> & { receivedAt?: string }
    ): Promise<NotificationEventRecord> => ({
      ...e,
      id: '1',
      receivedAt: e.receivedAt ?? new Date().toISOString(),
    });

    const summaryRes = await processIncomingNotification(
      {
        notificationKey: '0|com.google.android.dialer|0|GroupSummary_MissedCall|1000',
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'missed_call',
        callDirection: 'missed',
        title: 'Missed call',
        text: '\u202a555-0200\u202c',
        isGroupSummary: true,
        postTime: 20_000,
        receivedAtMs: 20_000,
      },
      { playSignal: playSpy, speak: speakSpy, saveEvent, announce: jest.fn() }
    );
    expect(summaryRes.outcome).toBe('processed');
    expect(summaryRes.record?.accessibleSummary).toBe('Missed call from 555-0200');

    const childRes = await processIncomingNotification(
      {
        notificationKey: '0|com.google.android.dialer|0|MissedCall_content://call_log/calls/1|1000',
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'missed_call',
        callDirection: 'missed',
        title: '\u202a555-0200\u202c',
        text: 'Missed call',
        postTime: 20_250,
        receivedAtMs: 20_250,
      },
      { playSignal: playSpy, speak: speakSpy, saveEvent, announce: jest.fn() }
    );
    expect(childRes.outcome).toBe('deduplicated');
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).toHaveBeenCalledTimes(1);

    // Multi-missed-call summary ("Missed calls" / "2 missed calls") carries no caller identity -> ignored so child speaks caller
    const multiCountSummary = await processIncomingNotification(
      {
        notificationKey: '0|com.google.android.dialer|1|GroupSummary_MissedCall|10146',
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'missed_call',
        callDirection: 'missed',
        title: 'Missed calls',
        text: '2 missed calls',
        isGroupSummary: true,
        postTime: 25_000,
        receivedAtMs: 25_000,
      },
      { playSignal: playSpy, speak: speakSpy, saveEvent, announce: jest.fn() }
    );
    expect(multiCountSummary.outcome).toBe('ignored_summary');
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it('prevents duplicate call announcements and stops active ringing when transitioning to ongoing or ended', async () => {
    const playSpy = jest.fn(async () => true);
    const stopSpy = jest.fn();
    const speakSpy = jest.fn(async () => true);

    const ring1 = await processIncomingNotification(
      {
        notificationKey: '0|com.google.android.dialer|777|null|1000',
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'call',
        callDirection: 'incoming',
        title: 'Aarav',
        text: 'Incoming call',
        postTime: 10_000,
        receivedAtMs: 10_000,
      },
      { playSignal: playSpy, stopHaptics: stopSpy, speak: speakSpy, saveEvent: async (e) => ({ ...e, id: '1', receivedAt: new Date().toISOString() }), announce: jest.fn() }
    );
    expect(ring1.outcome).toBe('processed');
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).toHaveBeenCalledTimes(1);

    // Rapid second ringing update for same call key -> deduplicated cleanly
    const ringDup = await processIncomingNotification(
      {
        notificationKey: '0|com.google.android.dialer|777|null|1000',
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'call',
        callDirection: 'incoming',
        title: 'Aarav',
        text: 'Ringing',
        postTime: 10_500,
        receivedAtMs: 10_500,
      },
      { playSignal: playSpy, stopHaptics: stopSpy, speak: speakSpy, saveEvent: async (e) => ({ ...e, id: '2', receivedAt: new Date().toISOString() }), announce: jest.fn() }
    );
    expect(ringDup.outcome).toBe('deduplicated');
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).toHaveBeenCalledTimes(1);

    // Call answered -> ongoing timer update stops ringing haptics/speech and never speaks incoming
    const ongoing = await processIncomingNotification(
      {
        notificationKey: '0|com.google.android.dialer|777|null|1000',
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'call',
        callDirection: 'ongoing',
        title: 'Aarav',
        text: '00:01',
        isOngoing: true,
        postTime: 12_000,
        receivedAtMs: 12_000,
      },
      { playSignal: playSpy, stopHaptics: stopSpy, speak: speakSpy, saveEvent: async (e) => ({ ...e, id: '3', receivedAt: new Date().toISOString() }), announce: jest.fn() }
    );
    expect(ongoing.outcome).toBe('suppressed_noise');
    expect(stopSpy).toHaveBeenCalledWith('stopped');
    expect(Speech.stop).toHaveBeenCalled();

    await handleNotificationRemoved(
      {
        notificationKey: '0|com.google.android.dialer|777|null|1000',
        packageName: 'com.google.android.dialer',
        category: 'call',
        reason: 1,
        removedAtMs: 25_000,
      },
      { stopHaptics: stopSpy, markDismissed: async () => undefined }
    );
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).toHaveBeenCalledTimes(1);
  });
});

describe('Vibro Sequential Speech Queue, Deduplication & Recovery', () => {
  beforeEach(async () => {
    resetNotificationProcessorState();
    resetSpeechQueueState();
    usePlaybackStore.getState().resetPlayback();
    useSpeechStore.getState().resetSpeechState();
    usePreferencesStore.setState({
      vibrationEnabled: true,
      speechFeedbackEnabled: true,
      speechLanguage: 'auto',
      speechRate: 1.0,
    });
    jest.clearAllMocks();
    await refreshAvailableSpeechVoices(true);
  });

  it('queues rapid notifications sequentially without dropping or overlapping previous speech', async () => {
    const callbacks: { onDone?: () => void; onError?: () => void }[] = [];
    (Speech.speak as jest.Mock).mockImplementation((_text: string, opts: { onDone?: () => void; onError?: () => void }) => {
      callbacks.push(opts);
    });

    await speakAccessible('Message from WhatsApp. First notification.', {
      queue: true,
      interrupt: false,
      dedupKey: 'k1',
    });
    await speakAccessible('Message from WhatsApp. Second notification.', {
      queue: true,
      interrupt: false,
      dedupKey: 'k2',
    });
    await speakAccessible('Payment alert from Google Pay. 500 rupees paid.', {
      queue: true,
      interrupt: false,
      dedupKey: 'k3',
    });

    // Only message 1 starts immediately; 2 & 3 wait safely in queue without calling Speech.stop mid-utterance
    expect(Speech.speak).toHaveBeenCalledTimes(1);
    expect((Speech.speak as jest.Mock).mock.calls[0][0]).toContain('First notification');
    expect(getPendingSpeechQueueCount()).toBe(2);

    // Finish msg 1 -> msg 2 begins automatically
    callbacks[0].onDone?.();
    expect(Speech.speak).toHaveBeenCalledTimes(2);
    expect((Speech.speak as jest.Mock).mock.calls[1][0]).toContain('Second notification');
    expect(getPendingSpeechQueueCount()).toBe(1);

    // Simulate TTS error on msg 2 -> must recover and play msg 3 rather than deadlocking the queue
    callbacks[1].onError?.();
    expect(Speech.speak).toHaveBeenCalledTimes(3);
    expect((Speech.speak as jest.Mock).mock.calls[2][0]).toContain('500 rupees paid');
    expect(getPendingSpeechQueueCount()).toBe(0);

    // Finish msg 3 -> queue completes cleanly
    callbacks[2].onDone?.();
    expect(useSpeechStore.getState().speechStatus).toBe('completed');
  });

  it('deduplicates repeated speech for identical notification content & group summaries while preserving manual replay', async () => {
    const callbacks: { onDone?: () => void }[] = [];
    (Speech.speak as jest.Mock).mockImplementation((_text: string, opts: { onDone?: () => void }) => {
      callbacks.push(opts);
    });

    const first = await speakAccessible('Message from WhatsApp. Meet at 5.', {
      queue: true,
      interrupt: false,
      dedupKey: 'com.whatsapp|sam|meet at 5',
    });
    expect(first).toBe(true);
    callbacks[0].onDone?.();

    // Exact duplicate notification callback/summary re-post within cooldown is suppressed
    const dup = await speakAccessible('Message from WhatsApp. Meet at 5.', {
      queue: true,
      interrupt: false,
      dedupKey: 'com.whatsapp|sam|meet at 5',
    });
    expect(dup).toBe(false);
    expect(Speech.speak).toHaveBeenCalledTimes(1);

    // Child + Group summary notification arriving across distinct notificationKeys is suppressed by processor
    const savedEvents: NotificationEventRecord[] = [];
    const saveMock = jest.fn(
      async (
        e: Omit<NotificationEventRecord, 'id' | 'receivedAt'> & { receivedAt?: string }
      ): Promise<NotificationEventRecord> => {
        const rec: NotificationEventRecord = {
          ...e,
          id: `id-${savedEvents.length + 1}`,
          receivedAt: new Date().toISOString(),
        };
        savedEvents.push(rec);
        return rec;
      }
    );
    await processIncomingNotification(
      {
        notificationKey: '0|com.whatsapp|10|null|1000',
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        title: 'Mom',
        text: 'Dinner is ready',
        postTime: 20_000,
        receivedAtMs: 20_000,
      },
      { nowMs: () => 20_000, playSignal: async () => true, saveEvent: saveMock, announce: jest.fn() }
    );
    const summaryDup = await processIncomingNotification(
      {
        notificationKey: '0|com.whatsapp|0|summary|1000',
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        title: 'Mom',
        text: 'Dinner is ready',
        isGroupSummary: true,
        postTime: 20_200,
        receivedAtMs: 20_200,
      },
      { nowMs: () => 20_200, playSignal: async () => true, saveEvent: saveMock, announce: jest.fn() }
    );
    expect(summaryDup.outcome).toBe('deduplicated');

    // Manual replay always works immediately even after recent dedup
    expect(await replayLastSpeech()).toBe(true);
    expect(Speech.speak).toHaveBeenCalledTimes(3);
  });

  it('prevents background drained notifications from re-speaking when resuming to foreground', async () => {
    (nativeBridge.drainPendingNativeNotifications as jest.Mock).mockResolvedValueOnce([
      {
        notificationKey: '0|com.whatsapp|88|null|1000',
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        category: 'msg',
        title: 'Neha',
        text: 'Reached home safely',
        postTime: 50_000,
        receivedAtMs: 50_100,
        handledInBackground: true,
        backgroundDeliveryStatus: 'handled_in_background',
      },
    ]);

    const saveMock = jest.fn(async (e) => ({
      ...e,
      id: 'bg-1',
      receivedAt: new Date().toISOString(),
    }));
    const imported = await drainAndImportPendingNotifications({ saveEvent: saveMock, announce: jest.fn() });
    expect(imported).toBe(1);
    expect(Speech.speak).not.toHaveBeenCalled();

    // If OS re-posts exact same notification on wake/unlock within dedup window -> no repeat speech
    const repeatedSpeech = await speakAccessible('Message from WhatsApp. Neha: Reached home safely', {
      queue: true,
      dedupKey: 'com.whatsapp|neha|reached home safely',
    });
    expect(repeatedSpeech).toBe(false);
  });

  it('cancels queued and active speech cleanly on stopSpeech without leaking handles', async () => {
    (Speech.speak as jest.Mock).mockImplementation(() => undefined);

    await speakAccessible('First message', { ownerId: 'notification_auto', queue: true });
    await speakAccessible('Second message', { ownerId: 'notification_auto', queue: true });
    expect(getPendingSpeechQueueCount()).toBe(1);

    await stopSpeech({ ownerId: 'notification_auto' });
    expect(getPendingSpeechQueueCount()).toBe(0);
    expect(useSpeechStore.getState().speechStatus).toBe('stopped');
  });
});

describe('Vibro Multilingual Language Detection, Preprocessing & Indian Pronunciation', () => {
  beforeEach(async () => {
    resetSpeechQueueState();
    usePreferencesStore.setState({
      speechFeedbackEnabled: true,
      speechLanguage: 'auto',
      speechRate: 1.0,
    });
    jest.clearAllMocks();
    await refreshAvailableSpeechVoices(true);
  });

  it('accurately detects English, Devanagari Hindi, Roman Hindi, and mixed Hinglish while guarding ambiguous words', () => {
    expect(detectSpeechLanguage('Your order has been successfully delivered.').language).toBe('en');
    expect(detectSpeechLanguage('Turn left on Main Street. Do not turn right.').language).toBe('en');
    expect(detectSpeechLanguage('आपका ऑर्डर सफलतापूर्वक डिलीवर हो गया है।').language).toBe('hi');
    expect(detectSpeechLanguage('Kal mujhe call karna, main tumhara wait kar raha hoon.').language).toBe(
      'hinglish'
    );
    expect(detectSpeechLanguage('Kal meeting hai at 10 AM, please time pe aa jana.').language).toBe(
      'hinglish'
    );
    expect(detectSpeechLanguage('Payment of ₹2,500 to Rahul Sharma at Bengaluru was successful.').language).toBe(
      'en'
    );
  });

  it('segments Hinglish naturally between Hindi (hi-IN) and Indian English (en-IN) voices and falls back safely without Hindi TTS', () => {
    const hinglishSegs = segmentMultilingualSpeech(
      'Kal meeting hai at 10 AM, please time pe aa jana.',
      { preferredEnglishLocale: 'en-IN', hasHindiVoice: true }
    );
    expect(hinglishSegs.length).toBeGreaterThanOrEqual(2);
    expect(hinglishSegs[0].targetLocale).toBe('hi-IN');
    expect(hinglishSegs[0].speakableText).toContain('कल');
    expect(hinglishSegs.some((s) => s.targetLocale === 'en-IN')).toBe(true);

    // Offline fallback when hi-IN voice is unavailable keeps readable Latin text instead of corrupting
    const fallbackSegs = segmentMultilingualSpeech(
      'Kal mujhe call karna, main tumhara wait kar raha hoon.',
      { preferredEnglishLocale: 'en-IN', hasHindiVoice: false }
    );
    expect(fallbackSegs.every((s) => s.targetLocale === 'en-IN')).toBe(true);
    expect(fallbackSegs[0].speakableText).toContain('Kal mujhe call karna');
  });

  it('normalizes currency, OTP codes, abbreviations, emojis, and long messages without losing names or numbers', () => {
    const paid = preprocessTextForSpeech('🎉 Your payment of ₹2,500 to Rahul Sharma via UPI was successful | 15 mins ago');
    expect(paid).toBe('Your payment of 2,500 rupees to Rahul Sharma via U P I was successful, 15 minutes ago');

    const otp = preprocessTextForSpeech('Your OTP for HDFC Bank is 491202 (valid 10 mins).');
    expect(otp).toContain('O T P');
    expect(otp).toContain('4 9 1 2 0 2');
    expect(otp).toContain('10 minutes');

    const longText =
      'Hello Rahul. Your order #48291 containing two accessories has been packed at the Bengaluru warehouse. Our delivery partner will reach Indiranagar today before 6:00 PM. Please keep verification PIN 9421 ready upon arrival.';
    const chunks = chunkSpeechText(longText, 120);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 120)).toBe(true);
    expect(chunks.join(' ')).toContain('Indiranagar');
  });

  it('passes native Enhanced Indian English (en-IN) and Hindi (hi-IN) voice identifiers cleanly through Speech.speak', async () => {
    const callbacks: { onDone?: () => void }[] = [];
    (Speech.speak as jest.Mock).mockImplementation((_t: string, opts: { onDone?: () => void }) => {
      callbacks.push(opts);
    });

    // Pure English prefers en-IN Enhanced local voice
    await speakAccessible('Your package has arrived at Indiranagar.');
    expect(Speech.speak).toHaveBeenCalledWith(
      'Your package has arrived at Indiranagar.',
      expect.objectContaining({
        language: 'en-IN',
        voice: 'en-in-x-enc-local',
      })
    );
    callbacks[0].onDone?.();

    // Hinglish plays segments sequentially switching between hi-IN Enhanced & en-IN Enhanced
    await speakAccessible('Kal meeting hai at 10 AM, please time pe aa jana.');
    expect((Speech.speak as jest.Mock).mock.calls[1][1]).toEqual(
      expect.objectContaining({
        language: 'hi-IN',
        voice: 'hi-in-x-hie-local',
      })
    );
    callbacks[1].onDone?.();
    expect((Speech.speak as jest.Mock).mock.calls[2][1]).toEqual(
      expect.objectContaining({
        language: 'en-IN',
        voice: 'en-in-x-enc-local',
      })
    );
  });
});
