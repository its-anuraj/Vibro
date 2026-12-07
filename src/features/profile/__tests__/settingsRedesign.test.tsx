import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SettingsView } from '@/features/profile/SettingsView';
import { useNotificationStore } from '@/store/notificationStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useSpeechStore } from '@/store/speechStore';

const mockPush = jest.fn();
const mockPlayStandardSignal = jest.fn(async (_signalId?: unknown, _options?: unknown) => true);
const mockSpeakAccessible = jest.fn(async (_text?: unknown, _options?: unknown) => true);
const mockReplayLastSpeech = jest.fn(async (_options?: unknown) => true);
const mockStopSpeech = jest.fn(async (_options?: unknown) => undefined);
const mockRequestMicPermission = jest.fn(async () => ({
  granted: true,
  canAskAgain: true,
  status: 'granted' as const,
}));
const mockSyncNativeListener = jest.fn(async () => undefined);
const mockClearAllLocalUserData = jest.fn(async () => undefined);
const mockSynchronizeLocalWithCloud = jest.fn(async (_options?: unknown) => ({
  status: 'synced' as const,
  message: 'Synced',
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.0.0' } },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  }),
}));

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

jest.mock('@/features/haptics/playback/coordinator', () => ({
  playStandardSignal: (signalId?: unknown, options?: unknown) =>
    mockPlayStandardSignal(signalId, options),
}));

jest.mock('@/services/voice/speechService', () => ({
  speakAccessible: (text?: unknown, options?: unknown) => mockSpeakAccessible(text, options),
  replayLastSpeech: (options?: unknown) => mockReplayLastSpeech(options),
  stopSpeech: (options?: unknown) => mockStopSpeech(options),
  requestVoiceCommandPermission: () => mockRequestMicPermission(),
}));

jest.mock('@/features/notifications/processor', () => ({
  syncPreferencesToNativeListener: () => mockSyncNativeListener(),
}));

jest.mock('@/database/repositories', () => ({
  clearAllLocalUserData: () => mockClearAllLocalUserData(),
}));

jest.mock('@/services/sync/syncService', () => ({
  synchronizeLocalWithCloud: (options?: unknown) => mockSynchronizeLocalWithCloud(options),
}));

jest.mock('@/features/accessibility/accessibilityService', () => ({
  announceAccessibilityMessage: jest.fn(),
  openSystemAccessibilityOrAppSettings: jest.fn(async () => true),
}));

describe('SettingsView Simplified UX & Functionality Preservation', () => {
  const storageMap = new Map<string, string>();

  beforeEach(async () => {
    jest.clearAllMocks();
    storageMap.clear();

    (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) =>
      storageMap.has(key) ? storageMap.get(key)! : null
    );
    (AsyncStorage.setItem as jest.Mock).mockImplementation(async (key: string, val: string) => {
      storageMap.set(key, val);
    });
    (AsyncStorage.removeItem as jest.Mock).mockImplementation(async (key: string) => {
      storageMap.delete(key);
    });

    await usePreferencesStore.getState().updatePreferences({
      vibrationEnabled: true,
      vibrationStrength: 0.75,
      patternSpeed: 'normal',
      defaultRepetition: 1,
      quietHoursEnabled: false,
      quietHoursStartHour: 22,
      quietHoursEndHour: 7,
      emergencyOverrideQuietHours: true,
      soundFeedbackEnabled: false,
      speechFeedbackEnabled: true,
      autoSpeakImportant: true,
      voiceInputEnabled: true,
      speechRate: 1.0,
      speechLanguage: 'auto',
      reducedMotion: false,
      hapticPreviewEnabled: true,
      accessibilityProfile: 'standard',
      textScale: 1.0,
      highContrastMode: false,
    });

    useSpeechStore.setState({
      speechStatus: 'idle',
      lastSpokenText: null,
      speechError: null,
    });

    useNotificationStore.setState((state) => ({
      ...state,
      refreshStatus: jest.fn(async () => state.status),
      loadInstalledApps: jest.fn(async () => []),
      setMonitoringEnabled: jest.fn(async () => undefined),
      setBackgroundHapticsEnabled: jest.fn(async () => undefined),
      setEmergencyPassThrough: jest.fn(async () => undefined),
    }));
  });

  it('renders plain beginner-friendly sections without developer jargon or duplicate guide links', async () => {
    const { getByText, getAllByText, queryByText } = await render(<SettingsView showBack={false} />);

    expect(getByText('Account & Backup')).toBeTruthy();
    expect(getByText('Appearance & Accessibility')).toBeTruthy();
    expect(getByText('Vibration Experience')).toBeTruthy();
    expect(getByText('Voice & Audio')).toBeTruthy();
    expect(getByText('Notification Alerts')).toBeTruthy();
    expect(getByText('Storage & Data')).toBeTruthy();
    expect(getByText('Help & About Vibro')).toBeTruthy();
    expect(getByText('Version 1.0.0')).toBeTruthy();

    expect(getAllByText('Touch & Screen Reader Guide')).toHaveLength(1);

    expect(queryByText(/expo-speech/i)).toBeNull();
    expect(queryByText(/\bTTS\b/i)).toBeNull();
    expect(queryByText(/1\.15x/i)).toBeNull();
    expect(queryByText(/Device TTS languages/i)).toBeNull();
    expect(queryByText(/Honest Device Capability/i)).toBeNull();
    expect(queryByText(/NotificationListenerService/i)).toBeNull();
    expect(queryByText(/HapticLang/i)).toBeNull();
  });

  it('updates and persists preferences across AsyncStorage re-hydration', async () => {
    const view = await render(<SettingsView showBack={false} />);

    await fireEvent.press(view.getByLabelText('Vibration strength Strong'));
    await fireEvent.press(view.getByLabelText('Vibration speed Fast'));
    await fireEvent.press(view.getByLabelText('Repeat signal 3x'));
    await fireEvent.press(view.getByLabelText('Text size Extra Large'));
    await fireEvent(view.getByLabelText('High Contrast'), 'valueChange', true);
    await fireEvent(view.getByLabelText('Enable Quiet Hours'), 'valueChange', true);

    await waitFor(() => {
      const state = usePreferencesStore.getState();
      expect(state.vibrationStrength).toBe(1.0);
      expect(state.patternSpeed).toBe('fast');
      expect(state.defaultRepetition).toBe(3);
      expect(state.textScale).toBe(1.3);
      expect(state.highContrastMode).toBe(true);
      expect(state.quietHoursEnabled).toBe(true);
    });

    await act(async () => {
      usePreferencesStore.setState({
        hydrated: false,
        vibrationStrength: 0.5,
        patternSpeed: 'slow',
        defaultRepetition: 1,
        textScale: 1.0,
        highContrastMode: false,
        quietHoursEnabled: false,
      });
      await usePreferencesStore.getState().hydrate();
    });

    const rehydrated = usePreferencesStore.getState();
    expect(rehydrated.vibrationStrength).toBe(1.0);
    expect(rehydrated.patternSpeed).toBe('fast');
    expect(rehydrated.defaultRepetition).toBe(3);
    expect(rehydrated.textScale).toBe(1.3);
    expect(rehydrated.highContrastMode).toBe(true);
    expect(rehydrated.quietHoursEnabled).toBe(true);
    view.unmount();
  });

  it('triggers real haptic test and spoken voice sample actions', async () => {
    const view = await render(<SettingsView showBack={false} />);

    await fireEvent.press(view.getByText('Test Vibration'));
    expect(mockPlayStandardSignal).toHaveBeenCalledWith(
      'CONFIRMATION',
      expect.objectContaining({ source: 'user', ownerId: 'settings-haptic-test' })
    );
    await waitFor(() => expect(view.getByText('Played a short test vibration.')).toBeTruthy());

    await fireEvent.press(view.getByLabelText('Repeat Last'));
    expect(mockSpeakAccessible).toHaveBeenCalledWith(
      expect.stringContaining('Voice feedback is working'),
      expect.objectContaining({ force: true })
    );
    view.unmount();
  });

  it('requires confirmation before resetting preferences or clearing device data', async () => {
    const view = await render(<SettingsView showBack={false} />);

    await fireEvent.press(view.getByLabelText('Vibration strength Gentle'));
    await fireEvent.press(view.getByText('Reset Preferences'));
    expect(view.getByText('Reset preferences?')).toBeTruthy();

    await fireEvent.press(view.getByText('Cancel'));
    expect(usePreferencesStore.getState().vibrationStrength).toBe(0.5);

    await fireEvent.press(view.getByText('Reset Preferences'));
    await fireEvent.press(view.getByText('Reset Settings'));
    await waitFor(() => {
      expect(usePreferencesStore.getState().vibrationStrength).toBe(1.0);
      expect(view.getByText('Settings restored to defaults.')).toBeTruthy();
    });

    await fireEvent.press(view.getByText('Clear Device Data'));
    expect(view.getByText('Clear device data?')).toBeTruthy();

    await fireEvent.press(view.getByText('Keep Data'));
    expect(mockClearAllLocalUserData).not.toHaveBeenCalled();

    await fireEvent.press(view.getByText('Clear Device Data'));
    await fireEvent.press(view.getByText('Clear Data'));
    await waitFor(() => {
      expect(mockClearAllLocalUserData).toHaveBeenCalledTimes(1);
      expect(view.getByText('Saved device history and patterns cleared.')).toBeTruthy();
    });
    view.unmount();
  });

  it('applies Sensory Mode presets and navigates shortcuts cleanly', async () => {
    const view = await render(<SettingsView showBack={false} />);

    await act(async () => {
      await fireEvent.press(view.getByLabelText('Sensory mode Deaf / HoH'));
    });

    await waitFor(() => {
      const state = usePreferencesStore.getState();
      expect(state.accessibilityProfile).toBe('deaf_hoh');
      expect(state.speechFeedbackEnabled).toBe(false);
      expect(state.defaultRepetition).toBe(2);
    });

    await fireEvent.press(view.getByLabelText('Saved History'));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/history');

    await fireEvent.press(view.getByLabelText('Pattern Library'));
    expect(mockPush).toHaveBeenCalledWith('/patterns');

    await fireEvent.press(view.getByLabelText('Custom Patterns'));
    expect(mockPush).toHaveBeenCalledWith('/patterns/custom');
    view.unmount();
  });
});
