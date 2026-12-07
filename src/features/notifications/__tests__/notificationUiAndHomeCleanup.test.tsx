import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import TabsLayout from '@/app/(tabs)/_layout';
import HomeScreen from '@/app/(tabs)/index';
import OnboardingPermissionsScreen from '@/app/(onboarding)/permissions';
import { encodeStandardSignal } from '@/features/haptics/engine/hapticEngine';
import {
  getQueuedPlaybackCount,
  playPatternSequence,
  stopPlayback,
} from '@/features/haptics/playback/coordinator';
import { NotificationsView } from '@/features/notifications/NotificationsView';
import { SettingsView } from '@/features/profile/SettingsView';
import { NotificationEventRecord } from '@/schemas/notification';
import * as driver from '@/services/haptics/driver';
import { useNotificationStore } from '@/store/notificationStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { PLAYBACK_PRIORITY } from '@/types/haptics';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let capturedTabsScreenOptions: Record<string, unknown> | null = null;
let mockedEvents: NotificationEventRecord[] = [];

jest.mock('expo-router', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  function MockTabs({
    children,
    screenOptions,
  }: {
    children?: React.ReactNode;
    screenOptions?: Record<string, unknown>;
  }) {
    capturedTabsScreenOptions = screenOptions ?? null;
    return ReactActual.createElement(ReactActual.Fragment, null, children);
  }
  MockTabs.Screen = function MockTabScreen() {
    return null;
  };
  return {
    Tabs: MockTabs,
    useRouter: () => ({
      push: mockPush,
      replace: mockReplace,
      back: jest.fn(),
      canGoBack: () => false,
    }),
    useFocusEffect: () => undefined,
  };
});

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

jest.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({ isConnected: true, isOffline: false }),
}));

jest.mock('@/features/auth/AuthContext', () => ({
  useAppAuth: () => ({
    isConfigured: false,
    isSignedIn: false,
    displayName: null,
    email: null,
    getToken: jest.fn(async () => null),
    signOut: jest.fn(async () => undefined),
  }),
}));

jest.mock('@/hooks/useDataQueries', () => ({
  useCustomPatterns: () => ({ data: [] }),
  useFavoritePatternIds: () => ({ data: [] }),
  useNotificationEvents: () => ({ data: mockedEvents, refetch: jest.fn() }),
  useClearNotificationEventsMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
}));

jest.mock('expo-speech', () => ({
  speak: jest.fn((_t, opts) => opts?.onDone?.()),
  stop: jest.fn(async () => undefined),
  isSpeakingAsync: jest.fn(async () => false),
}));

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    requestPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
    getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
    isRecognitionAvailable: jest.fn(() => true),
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

describe('Minimal Notifications UI, Consolidated Settings, Onboarding Skip & Home Cleanup', () => {
  const origRefreshStatus = useNotificationStore.getState().refreshStatus;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedEvents = [];
    capturedTabsScreenOptions = null;
    stopPlayback('idle');
    usePlaybackStore.getState().setCapabilities({
      platform: 'android',
      hasVibrator: true,
      hasAmplitudeControl: true,
      supportsWaveform: true,
      sdkInt: 34,
      nativeModuleAvailable: true,
    });
    usePreferencesStore.setState({
      hydrated: true,
      vibrationEnabled: true,
      quietHoursEnabled: false,
      highContrastMode: false,
    });
    const mockedStatus = {
      ...useNotificationStore.getState().status,
      supported: true,
      permissionGranted: false,
      serviceConnected: false,
      monitoringEnabled: true,
      backgroundHapticsEnabled: true,
      monitoredPackages: [],
      batteryOptimizationIgnored: false,
    };
    useNotificationStore.setState({
      refreshStatus: jest.fn(async () => mockedStatus),
      status: mockedStatus,
    });
  });

  afterAll(() => {
    useNotificationStore.setState({ refreshStatus: origRefreshStatus });
  });

  it('keeps HomeScreen free of captured-draft banners while preserving voice/draft flow', async () => {
    const home = await render(<HomeScreen />);
    const draftInput = home.getByLabelText('Message to translate into a haptic pattern');
    await fireEvent.changeText(draftInput, 'how are you');
    expect(home.queryByText(/Captured/i)).toBeNull();
    expect(home.queryByText(/into draft/i)).toBeNull();
    expect(home.getByLabelText('Translate Message')).toBeTruthy();
    expect(home.getByLabelText('Voice dictation or navigation command')).toBeTruthy();
  });

  it('removes Notification Alerts card from HomeScreen while NotificationsView preserves alert history and controls', async () => {
    const home = await render(<HomeScreen />);
    expect(home.queryByText('Notification Alerts')).toBeNull();
    expect(home.queryByText('Setup Info')).toBeNull();
    expect(
      home.queryByLabelText('Open Android notification tactile alerts and monitored apps')
    ).toBeNull();

    const notifications = await render(<NotificationsView showBack={false} />);
    expect(notifications.getByText('Notifications')).toBeTruthy();
    expect(notifications.getByText('Recent tactile alerts')).toBeTruthy();

    const settings = await render(<SettingsView showBack={false} />);
    expect(settings.getByText('Notification Alerts')).toBeTruthy();
  });

  it('removes bottom tab bar top border and elevation shadow in standard and high-contrast modes', async () => {
    await render(<TabsLayout />);
    const normalTabStyle = (capturedTabsScreenOptions?.tabBarStyle ?? {}) as Record<string, unknown>;
    expect(normalTabStyle.borderTopWidth).toBe(0);
    expect(normalTabStyle.borderTopColor).toBe('transparent');
    expect(normalTabStyle.elevation).toBe(0);
    expect(normalTabStyle.shadowOpacity).toBe(0);
  });

  it('removes bottom tab bar top border in high-contrast mode as well', async () => {
    usePreferencesStore.setState({ highContrastMode: true });
    await render(<TabsLayout />);
    const hcTabStyle = (capturedTabsScreenOptions?.tabBarStyle ?? {}) as Record<string, unknown>;
    expect(hcTabStyle.borderTopWidth).toBe(0);
    expect(hcTabStyle.borderTopColor).toBe('transparent');
    expect(hcTabStyle.elevation).toBe(0);
  });

  it('renders minimal NotificationsView empty state without permission banners or filter bloat', async () => {
    const empty = await render(<NotificationsView showBack={false} />);
    expect(empty.getByText('Notifications')).toBeTruthy();
    expect(empty.getByText('Voice')).toBeTruthy();
    expect(empty.getByText('No notifications yet')).toBeTruthy();
    expect(empty.queryByText(/Notification Access/i)).toBeNull();
    expect(empty.queryByText(/Battery/i)).toBeNull();
    expect(empty.queryByText(/Filter/i)).toBeNull();
    expect(empty.queryByText(/Test Spoken/i)).toBeNull();
  });

  it('renders NotificationsView chronological feed with app, title, message, conversion status, and tap-to-replay', async () => {
    mockedEvents = [
      {
        id: 'old-1',
        notificationKey: 'k-old',
        packageName: 'com.whatsapp',
        appName: 'WhatsApp',
        title: 'Mom',
        bodyPreview: 'Call when free',
        category: 'message',
        signalId: 'MESSAGE',
        confidence: 0.9,
        deliveryStatus: 'played',
        accessibleSummary: 'Message from WhatsApp',
        receivedAt: '2026-12-07T08:00:00.000Z',
      },
      {
        id: 'new-2',
        notificationKey: 'k-new',
        packageName: 'com.google.android.apps.nbu.paisa.user',
        appName: 'Google Pay',
        title: 'Paid ₹2,500',
        bodyPreview: 'Payment successful',
        category: 'payment',
        signalId: 'PAYMENT_ALERT',
        confidence: 0.94,
        deliveryStatus: 'handled_in_background',
        accessibleSummary: 'Payment alert from Google Pay',
        receivedAt: '2026-12-07T10:30:00.000Z',
      },
    ];

    const triggerSpy = jest
      .spyOn(driver, 'triggerHardwarePattern')
      .mockResolvedValue({ started: true });

    const populated = await render(<NotificationsView showBack={false} />);
    expect(populated.getByText('Google Pay')).toBeTruthy();
    expect(populated.getByText('Paid ₹2,500')).toBeTruthy();
    expect(populated.getByText(/Payment alert · Haptic felt/)).toBeTruthy();
    expect(populated.getByText('WhatsApp')).toBeTruthy();

    await fireEvent.press(populated.getByLabelText(/Google Pay, Paid ₹2,500/));
    await waitFor(() => expect(triggerSpy).toHaveBeenCalledTimes(1));
    await act(async () => {
      stopPlayback('idle');
    });
    triggerSpy.mockRestore();
  });

  it('keeps Skip optional on OnboardingPermissionsScreen without blocking onboarding', async () => {
    const onboarding = await render(<OnboardingPermissionsScreen />);
    expect(onboarding.getByText('Start Using Vibro')).toBeTruthy();
    expect(onboarding.getByText('Skip for Now')).toBeTruthy();
    await fireEvent.press(onboarding.getByText('Skip for Now'));
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });

  it('consolidates notification access, automatic notifications, intensity, quiet hours, and app selection in SettingsView', async () => {
    const settings = await render(<SettingsView showBack={false} />);
    expect(settings.getByText('Notification Alerts')).toBeTruthy();
    expect(settings.getByLabelText('Automatic Haptic Notifications')).toBeTruthy();
    expect(settings.getByLabelText('Emergency Alert Pass-Through')).toBeTruthy();
    expect(settings.getByLabelText('Choose monitored notification apps')).toBeTruthy();
    expect(settings.getByText('Vibration Strength')).toBeTruthy();
    expect(settings.getByLabelText('Enable Quiet Hours')).toBeTruthy();
  });

  it('queues and plays multi-notification sequences sequentially without overlap', async () => {
    jest.useFakeTimers();
    const triggerSpy = jest
      .spyOn(driver, 'triggerHardwarePattern')
      .mockResolvedValue({ started: true });

    const accepted = await playPatternSequence([
      {
        pattern: encodeStandardSignal('PAYMENT_ALERT'),
        options: { source: 'user', priority: PLAYBACK_PRIORITY.MESSAGE_REMINDER },
      },
      {
        pattern: encodeStandardSignal('DELIVERY_UPDATE'),
        options: { source: 'user', priority: PLAYBACK_PRIORITY.MESSAGE_REMINDER },
      },
      {
        pattern: encodeStandardSignal('MESSAGE'),
        options: { source: 'user', priority: PLAYBACK_PRIORITY.MESSAGE_REMINDER },
      },
    ]);

    expect(accepted).toBe(3);
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    expect(getQueuedPlaybackCount()).toBe(2);

    await jest.advanceTimersByTimeAsync(1500);
    expect(triggerSpy).toHaveBeenCalledTimes(2);
    expect(getQueuedPlaybackCount()).toBe(1);

    await jest.advanceTimersByTimeAsync(1500);
    expect(triggerSpy).toHaveBeenCalledTimes(3);
    expect(getQueuedPlaybackCount()).toBe(0);

    await jest.advanceTimersByTimeAsync(2000);
    expect(usePlaybackStore.getState().status).toBe('completed');

    triggerSpy.mockRestore();
    jest.useRealTimers();
  });
});
