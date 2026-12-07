import {
  classifyIncomingNotification,
  normalizeNotificationText,
} from '@/features/notifications/classifier';
import {
  drainAndImportPendingNotifications,
  handleNotificationRemoved,
  processIncomingNotification,
  resetNotificationProcessorState,
} from '@/features/notifications/processor';
import {
  executeNotificationVoiceCommand,
  parseNotificationVoiceIntent,
} from '@/features/notifications/voiceCommands';
import { NotificationEventRecord, RawNotificationPayloadSchema } from '@/schemas/notification';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { PLAYBACK_PRIORITY } from '@/types/haptics';
import * as nativeBridge from '../../../../modules/haptic-notifications/src';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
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
    notificationKey: '0|com.example|1|null|1000',
    packageName: 'com.example.app',
    appName: 'Example App',
    title: 'Sample',
    text: 'Hello',
    postTime: 1_700_000_000_000,
    receivedAtMs: 1_700_000_000_500,
    ...overrides,
  });
}

describe('Phase 2 Notification Classifier', () => {
  it('normalizes extra whitespace and newlines safely', () => {
    expect(normalizeNotificationText('  Turn   left\n  in 200 m  ')).toBe('Turn left in 200 m');
  });

  it('classifies emergency broadcasts with highest priority and emergency flag', () => {
    const res = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.android.cellbroadcastreceiver',
        appName: 'Wireless Emergency Alerts',
        title: 'Severe Weather Warning',
        text: 'Shelter in place immediately.',
      })
    );
    expect(res.category).toBe('emergency');
    expect(res.signalId).toBe('EMERGENCY');
    expect(res.priority).toBe(PLAYBACK_PRIORITY.EMERGENCY);
    expect(res.isEmergency).toBe(true);
    expect(res.requiresFallback).toBe(false);
  });

  it('distinguishes active incoming calls from missed calls', () => {
    const incoming = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'call',
        title: 'Mom',
        text: 'Incoming call',
      })
    );
    expect(incoming.category).toBe('incoming_call');
    expect(incoming.signalId).toBe('CALL');
    expect(incoming.priority).toBe(PLAYBACK_PRIORITY.NAVIGATION_CALL);

    const missed = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'call',
        title: 'Mom',
        text: 'Missed call',
      })
    );
    expect(missed.category).toBe('missed_call');
    expect(missed.signalId).toBe('MISSED_CALL');
    expect(missed.signalId).not.toBe('CALL');
  });

  it('routes navigation cues through the strict deterministic Phase 3 direction, distance, and negation parser', () => {
    const turnHint = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.apps.maps',
        appName: 'Maps',
        category: 'navigation',
        title: 'Turn left on Market St',
        text: 'In 200 m',
      })
    );
    expect(turnHint.category).toBe('navigation');
    expect(turnHint.signalId).toBe('LEFT');
    expect(turnHint.navigation?.timingBand).toBe('upcoming');
    expect(turnHint.navigation?.distanceMeters).toBe(200);
    expect(turnHint.requiresFallback).toBe(false);

    const negated = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.apps.maps',
        appName: 'Maps',
        category: 'navigation',
        title: 'Do not turn right',
        text: 'Continue ahead',
      })
    );
    expect(negated.category).toBe('navigation');
    expect(negated.signalId).toBeNull();
    expect(negated.requiresFallback).toBe(true);

    const arrived = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.apps.maps',
        appName: 'Maps',
        category: 'navigation',
        title: 'You have arrived',
        text: 'Central Station',
      })
    );
    expect(arrived.signalId).toBe('ARRIVAL');

    const rerouting = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.waze',
        appName: 'Waze',
        title: 'Rerouting...',
        text: 'Finding faster route',
      })
    );
    expect(rerouting.signalId).toBe('REROUTING');
  });

  it('classifies calendar reminders, urgent messages, chats, app alerts, and general notifications', () => {
    expect(
      classifyIncomingNotification(
        buildRaw({
          packageName: 'com.google.android.calendar',
          appName: 'Calendar',
          category: 'event',
          title: 'Doctor Appointment',
          text: 'Starts in 15 min',
        })
      ).signalId
    ).toBe('REMINDER');

    expect(
      classifyIncomingNotification(
        buildRaw({
          packageName: 'com.google.android.apps.messaging',
          appName: 'Messages',
          title: 'Bank OTP',
          text: 'Your verification code is 491202',
        })
      ).signalId
    ).toBe('OTP_CODE');

    expect(
      classifyIncomingNotification(
        buildRaw({
          packageName: 'com.whatsapp',
          appName: 'WhatsApp',
          category: 'msg',
          title: 'Sam',
          text: 'Running five minutes late',
        })
      ).signalId
    ).toBe('MESSAGE');

    expect(
      classifyIncomingNotification(
        buildRaw({
          packageName: 'com.android.systemui',
          appName: 'System',
          category: 'err',
          title: 'Low battery',
          text: '10% remaining',
        })
      ).signalId
    ).toBe('DANGER');

    expect(
      classifyIncomingNotification(
        buildRaw({
          packageName: 'com.spotify.music',
          appName: 'Spotify',
          title: 'New Release',
          text: 'Weekly mix ready',
        })
      ).signalId
    ).toBe('GENERAL_NOTIFICATION');
  });

  it('classifies Devanagari Hindi delivery, OTP, and payment alerts without ASCII word boundary traps and strips bidi marks', () => {
    const hindiDelivery = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.apps.messaging',
        appName: 'Messages',
        category: 'msg',
        title: '+91 98111 22334',
        text: 'आपका ऑर्डर सफलतापूर्वक डिलीवर हो गया है।',
      })
    );
    expect(hindiDelivery.category).toBe('delivery');
    expect(hindiDelivery.signalId).toBe('DELIVERY_UPDATE');

    const hindiDebit = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.apps.messaging',
        appName: 'Messages',
        category: 'msg',
        title: 'SBI-UPI',
        text: 'आपके खाते से ₹500 डेबिट किए गए हैं',
      })
    );
    expect(hindiDebit.category).toBe('payment');
    expect(hindiDebit.signalId).toBe('PAYMENT_ALERT');

    const hindiOtp = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.apps.messaging',
        appName: 'Messages',
        category: 'msg',
        title: 'Bank Alert',
        text: 'आपका ओटीपी 482910 है',
      })
    );
    expect(hindiOtp.category).toBe('otp');
    expect(hindiOtp.signalId).toBe('OTP_CODE');

    const bidiCaller = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'call',
        callDirection: 'incoming',
        title: '\u202a555-0199\u202c',
        text: 'Incoming call',
      })
    );
    expect(bidiCaller.normalizedTitle).toBe('555-0199');
    expect(bidiCaller.accessibleSummary).toBe('Incoming call from 555-0199');
  });
});

describe('Phase 2 Notification Processor & Safety Workflow', () => {
  let savedRecords: NotificationEventRecord[] = [];
  let dismissedKeys: string[] = [];

  beforeEach(() => {
    resetNotificationProcessorState();
    savedRecords = [];
    dismissedKeys = [];
    usePlaybackStore.getState().resetPlayback();
    usePreferencesStore.setState({
      vibrationEnabled: true,
      quietHoursEnabled: false,
    });
    jest.clearAllMocks();
  });

  const makeDeps = (
    overrides: Partial<Parameters<typeof processIncomingNotification>[1]> = {}
  ) => ({
    saveEvent: async (
      entry: Omit<NotificationEventRecord, 'id' | 'receivedAt'> & { receivedAt?: string }
    ): Promise<NotificationEventRecord> => {
      const rec: NotificationEventRecord = {
        ...entry,
        id: `rec-${savedRecords.length + 1}`,
        receivedAt: entry.receivedAt ?? new Date().toISOString(),
      };
      savedRecords.push(rec);
      return rec;
    },
    markDismissed: async (key: string) => {
      dismissedKeys.push(key);
    },
    ...overrides,
  });

  it('rejects invalid payloads and empty group summaries safely', async () => {
    const playSpy = jest.fn(async () => true);
    const invalid = await processIncomingNotification({ title: 'Missing key' }, makeDeps({ playSignal: playSpy }));
    expect(invalid.outcome).toBe('invalid_payload');
    expect(playSpy).not.toHaveBeenCalled();

    const emptySummary = await processIncomingNotification(
      {
        notificationKey: '0|com.whatsapp|0|summary|1000',
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        title: '',
        text: '',
        isGroupSummary: true,
      },
      makeDeps({ playSignal: playSpy })
    );
    expect(emptySummary.outcome).toBe('ignored_summary');
    expect(playSpy).not.toHaveBeenCalled();
  });

  it('deduplicates repeated notifications within the 15s cooldown window', async () => {
    let clock = 100_000;
    const playSpy = jest.fn(async () => true);
    const announceSpy = jest.fn();

    const payload = {
      notificationKey: '0|com.whatsapp|10|null|1000',
      packageName: 'com.whatsapp',
      appName: 'WhatsApp',
      title: 'Alex',
      text: 'Meet outside',
      postTime: clock,
      receivedAtMs: clock,
    };

    const first = await processIncomingNotification(
      payload,
      makeDeps({ nowMs: () => clock, playSignal: playSpy, announce: announceSpy })
    );
    expect(first.outcome).toBe('processed');
    expect(first.deliveryStatus).toBe('played');
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(savedRecords).toHaveLength(1);

    // 4 seconds later -> identical notification should be deduplicated
    clock += 4_000;
    const dup = await processIncomingNotification(
      payload,
      makeDeps({ nowMs: () => clock, playSignal: playSpy, announce: announceSpy })
    );
    expect(dup.outcome).toBe('deduplicated');
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(savedRecords).toHaveLength(1);

    // 16 seconds after first -> cooldown expired, processed again
    clock += 12_500;
    const afterCooldown = await processIncomingNotification(
      payload,
      makeDeps({ nowMs: () => clock, playSignal: playSpy, announce: announceSpy })
    );
    expect(afterCooldown.outcome).toBe('processed');
    expect(playSpy).toHaveBeenCalledTimes(2);
    expect(savedRecords).toHaveLength(2);
  });

  it('withholds vibration and announces safely when requiresFallback is true', async () => {
    const playSpy = jest.fn(async () => true);
    const announceSpy = jest.fn();

    const res = await processIncomingNotification(
      {
        notificationKey: '0|com.google.android.apps.maps|22|null|1000',
        packageName: 'com.google.android.apps.maps',
        appName: 'Maps',
        category: 'navigation',
        title: 'Do not take exit 4',
        text: 'Stay on current highway',
        postTime: 10_000,
        receivedAtMs: 10_000,
      },
      makeDeps({ nowMs: () => 10_500, playSignal: playSpy, announce: announceSpy })
    );

    expect(res.outcome).toBe('processed');
    expect(res.deliveryStatus).toBe('fallback_uncertain');
    expect(playSpy).not.toHaveBeenCalled();
    expect(announceSpy).toHaveBeenCalledTimes(1);
    expect(savedRecords[0].signalId).toBeNull();
  });

  it('accurately records muted_settings and muted_quiet_hours outcomes', async () => {
    usePreferencesStore.setState({ vibrationEnabled: false });
    const resMuted = await processIncomingNotification(
      {
        notificationKey: '0|com.whatsapp|30|null|1000',
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        title: 'Alex',
        text: 'Hello',
        postTime: 10_000,
        receivedAtMs: 10_000,
      },
      makeDeps({
        playSignal: async () => false,
        announce: () => undefined,
      })
    );
    expect(resMuted.deliveryStatus).toBe('muted_settings');

    usePreferencesStore.setState({ vibrationEnabled: true, quietHoursEnabled: true });
    usePlaybackStore.getState().setPlaybackState({
      statusMessage: 'Quiet Hours active — non-emergency haptic muted.',
    });
    const resQuiet = await processIncomingNotification(
      {
        notificationKey: '0|com.whatsapp|31|null|1000',
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        title: 'Sam',
        text: 'Evening update',
        postTime: 20_000,
        receivedAtMs: 20_000,
      },
      makeDeps({
        playSignal: async () => false,
        announce: () => undefined,
      })
    );
    expect(resQuiet.deliveryStatus).toBe('muted_quiet_hours');
  });

  it('stops playback on active incoming call removal and ignores non-call stops', async () => {
    const playSpy = jest.fn(async () => true);
    const stopSpy = jest.fn();

    await processIncomingNotification(
      {
        notificationKey: '0|com.google.android.dialer|99|null|1000',
        packageName: 'com.google.android.dialer',
        appName: 'Phone',
        category: 'call',
        title: 'Emergency Contact',
        text: 'Incoming call',
        postTime: 50_000,
        receivedAtMs: 50_000,
      },
      makeDeps({ playSignal: playSpy, announce: () => undefined })
    );

    await handleNotificationRemoved(
      {
        notificationKey: '0|com.google.android.dialer|99|null|1000',
        packageName: 'com.google.android.dialer',
        category: 'call',
        reason: 1,
        removedAtMs: 52_000,
      },
      makeDeps({ stopHaptics: stopSpy })
    );

    expect(stopSpy).toHaveBeenCalledWith('stopped');
    expect(dismissedKeys).toEqual(['0|com.google.android.dialer|99|null|1000']);

    stopSpy.mockClear();
    await handleNotificationRemoved(
      {
        notificationKey: '0|com.spotify.music|50|null|1000',
        packageName: 'com.spotify.music',
        category: 'recommendation',
        reason: 1,
        removedAtMs: 53_000,
      },
      makeDeps({ stopHaptics: stopSpy })
    );
    expect(stopSpy).not.toHaveBeenCalled();
  });

  it('imports drained background notifications into SQLite without re-vibrating', async () => {
    const playSpy = jest.fn(async () => true);
    (nativeBridge.drainPendingNativeNotifications as jest.Mock).mockResolvedValueOnce([
      {
        notificationKey: '0|com.whatsapp|400|null|1000',
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        category: 'msg',
        title: 'Mom',
        text: 'Arrived safely',
        postTime: 70_000,
        receivedAtMs: 70_100,
        handledInBackground: true,
        backgroundDeliveryStatus: 'handled_in_background',
      },
    ]);

    const imported = await drainAndImportPendingNotifications(
      makeDeps({ playSignal: playSpy, announce: () => undefined })
    );
    expect(imported).toBe(1);
    expect(playSpy).not.toHaveBeenCalled();
    expect(savedRecords).toHaveLength(1);
    expect(savedRecords[0].deliveryStatus).toBe('handled_in_background');
    expect(savedRecords[0].category).toBe('message');
  });
});

describe('Vibro Intelligent Intent Classification, Noise Suppression & Voice Commands', () => {
  beforeEach(() => {
    resetNotificationProcessorState();
    usePlaybackStore.getState().resetPlayback();
    usePreferencesStore.setState({
      vibrationEnabled: true,
      quietHoursEnabled: false,
    });
    jest.clearAllMocks();
  });

  it('distinguishes payments, delivery updates, social alerts, app updates, fraud alerts, and multilingual phrasing', () => {
    const payment = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.google.android.apps.nbu.paisa.user',
        appName: 'Google Pay',
        title: 'Payment Successful',
        text: 'Your payment of ₹2,500 was successful.',
      })
    );
    expect(payment.category).toBe('payment');
    expect(payment.signalId).toBe('PAYMENT_ALERT');

    const fraud = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.hdfc.bank',
        appName: 'HDFC Bank',
        title: 'Security Alert',
        text: 'Unauthorized transaction of ₹18,000 detected on your card.',
      })
    );
    expect(fraud.category).toBe('emergency');
    expect(fraud.signalId).toBe('DANGER');
    expect(fraud.isEmergency).toBe(true);

    const delivery = classifyIncomingNotification(
      buildRaw({
        packageName: 'in.amazon.mshop.android.shopping',
        appName: 'Amazon',
        title: 'Order Update',
        text: 'Your order has been shipped.',
      })
    );
    expect(delivery.category).toBe('delivery');
    expect(delivery.signalId).toBe('DELIVERY_UPDATE');

    const social = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.instagram.android',
        appName: 'Instagram',
        title: 'alex',
        text: 'liked your photo',
      })
    );
    expect(social.category).toBe('social');
    expect(social.signalId).toBe('SOCIAL_INTERACTION');

    const appUpdate = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.android.vending',
        appName: 'Google Play Store',
        title: 'Vibro',
        text: 'Update available — version 2.1 ready to install',
      })
    );
    expect(appUpdate.category).toBe('app_update');
    expect(appUpdate.signalId).toBe('APP_UPDATE');

    const multilingualDelivery = classifyIncomingNotification(
      buildRaw({
        packageName: 'com.dhl.exp.dhlmobile',
        appName: 'DHL',
        title: 'Envío',
        text: 'Tu paquete está en camino',
      })
    );
    expect(multilingualDelivery.category).toBe('delivery');
    expect(multilingualDelivery.signalId).toBe('DELIVERY_UPDATE');
  });

  it('suppresses meaningless symbols, ongoing system bars, and aggressive promo noise without fake vibrations', async () => {
    const playSpy = jest.fn(async () => true);
    const saved: NotificationEventRecord[] = [];
    const saveEvent = async (
      entry: Omit<NotificationEventRecord, 'id' | 'receivedAt'> & { receivedAt?: string }
    ) => {
      const rec = { ...entry, id: `n-${saved.length + 1}`, receivedAt: new Date().toISOString() };
      saved.push(rec);
      return rec;
    };

    const promo = await processIncomingNotification(
      {
        notificationKey: '0|com.shop|1|promo|1000',
        packageName: 'com.shop.app',
        appName: 'Shop',
        title: 'Mega Sale!',
        text: 'FLAT 70% OFF!! Use coupon code WIN500 to claim your free prize!',
        postTime: 1_000,
        receivedAtMs: 1_000,
      },
      { playSignal: playSpy, saveEvent, announce: jest.fn(), speak: jest.fn() }
    );
    expect(promo.outcome).toBe('suppressed_noise');

    const ongoing = await processIncomingNotification(
      {
        notificationKey: '0|android|2|usb|1000',
        packageName: 'android',
        appName: 'Android System',
        title: 'Charging via USB',
        text: 'Tap for more options',
        isOngoing: true,
        postTime: 2_000,
        receivedAtMs: 2_000,
      },
      { playSignal: playSpy, saveEvent, announce: jest.fn(), speak: jest.fn() }
    );
    expect(ongoing.outcome).toBe('suppressed_noise');

    const symbolsOnly = await processIncomingNotification(
      {
        notificationKey: '0|com.other|3|dot|1000',
        packageName: 'com.other',
        appName: 'Other',
        title: '...',
        text: '---',
        postTime: 3_000,
        receivedAtMs: 3_000,
      },
      { playSignal: playSpy, saveEvent, announce: jest.fn(), speak: jest.fn() }
    );
    expect(symbolsOnly.outcome).toBe('suppressed_noise');
    expect(playSpy).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
  });

  it('parses and executes notification voice commands (latest, repeat, recent sequence, category filter, stop)', async () => {
    const sampleEvents: NotificationEventRecord[] = [
      {
        id: 'ev-3',
        notificationKey: 'k3',
        packageName: 'com.google.android.apps.nbu.paisa.user',
        appName: 'Google Pay',
        title: 'Payment of ₹2,500 successful',
        bodyPreview: 'Paid to Metro Transit',
        category: 'payment',
        signalId: 'PAYMENT_ALERT',
        confidence: 0.93,
        deliveryStatus: 'played',
        accessibleSummary: 'Payment alert from Google Pay',
        receivedAt: '2026-12-07T10:30:00.000Z',
      },
      {
        id: 'ev-2',
        notificationKey: 'k2',
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        title: 'Sam',
        bodyPreview: 'Are you free at 5pm?',
        category: 'message',
        signalId: 'MESSAGE',
        confidence: 0.9,
        deliveryStatus: 'played',
        accessibleSummary: 'Message from WhatsApp',
        receivedAt: '2026-12-07T10:15:00.000Z',
      },
      {
        id: 'ev-1',
        notificationKey: 'k1',
        packageName: 'in.amazon.mshop.android.shopping',
        appName: 'Amazon',
        title: 'Order shipped',
        bodyPreview: 'Arriving tomorrow',
        category: 'delivery',
        signalId: 'DELIVERY_UPDATE',
        confidence: 0.9,
        deliveryStatus: 'played',
        accessibleSummary: 'Delivery update from Amazon',
        receivedAt: '2026-12-07T09:50:00.000Z',
      },
    ];

    expect(parseNotificationVoiceIntent('Vibrate my latest notification').intent).toBe('play_latest');
    expect(parseNotificationVoiceIntent('Repeat the last notification').intent).toBe('repeat_last');
    expect(parseNotificationVoiceIntent('Play my recent notifications').intent).toBe('play_recent');
    expect(parseNotificationVoiceIntent('Vibrate my latest message').intent).toBe('play_category');
    expect(parseNotificationVoiceIntent('Stop vibration').intent).toBe('stop');

    const playSignal = jest.fn(async () => true);
    const playSequence = jest.fn(async (items) => items.length);
    const stopHaptics = jest.fn();
    const speak = jest.fn(async () => true);

    const latestRes = await executeNotificationVoiceCommand(
      'Vibrate my latest notification',
      sampleEvents,
      { playSignal, playSequence, stopHaptics, speak, announce: jest.fn() }
    );
    expect(latestRes.status).toBe('played');
    expect(playSignal).toHaveBeenCalledWith('PAYMENT_ALERT', expect.any(Object));

    playSignal.mockClear();
    const messageRes = await executeNotificationVoiceCommand(
      'Vibrate my latest message',
      sampleEvents,
      { playSignal, playSequence, stopHaptics, speak, announce: jest.fn() }
    );
    expect(messageRes.status).toBe('played');
    expect(playSignal).toHaveBeenCalledWith('MESSAGE', expect.any(Object));

    const recentRes = await executeNotificationVoiceCommand(
      'Play my recent notifications',
      sampleEvents,
      { playSignal, playSequence, stopHaptics, speak, announce: jest.fn() }
    );
    expect(recentRes.status).toBe('played');
    expect(recentRes.playedCount).toBe(3);
    expect(playSequence).toHaveBeenCalledTimes(1);

    const stopRes = await executeNotificationVoiceCommand(
      'Stop',
      sampleEvents,
      { playSignal, playSequence, stopHaptics, speak, announce: jest.fn() }
    );
    expect(stopRes.status).toBe('stopped');
    expect(stopHaptics).toHaveBeenCalledWith('stopped');

    const emptyRes = await executeNotificationVoiceCommand(
      'Vibrate my latest notification',
      [],
      { playSignal, playSequence, stopHaptics, speak, announce: jest.fn() }
    );
    expect(emptyRes.status).toBe('empty');
    expect(speak).toHaveBeenCalledWith('No notifications yet.');
  });
});
