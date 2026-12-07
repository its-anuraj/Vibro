import React from 'react';
import { fireEvent, render, within } from '@testing-library/react-native';
import LearnScreen from '@/app/(tabs)/learn';
import { SettingsView } from '@/features/profile/SettingsView';
import { useLearningStore } from '@/store/learningStore';
import { usePreferencesStore } from '@/store/preferencesStore';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useFocusEffect: () => undefined,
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

jest.mock('@/hooks/useDataQueries', () => ({
  useLearningStats: () => ({
    sessions: [],
    answers: [],
    analytics: {
      totalSessions: 0,
      masteredPatternIds: [],
      overallAccuracy: 0,
      averageResponseTimeMs: 0,
      confusedPatterns: [],
    },
  }),
  useLessonProgress: () => ({ data: [] }),
}));

describe('SettingsView Default Learning Difficulty Removal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePreferencesStore.setState({ preferredDifficulty: 'beginner' });
  });

  it('removes Default Learning Difficulty card from SettingsView while keeping other Haptic & Accessibility settings intact', async () => {
    const { queryByText, getByText } = await render(<SettingsView showBack={true} />);

    expect(queryByText('Default Learning Difficulty')).toBeNull();
    expect(queryByText('Beginner')).toBeNull();
    expect(queryByText('Intermediate')).toBeNull();
    expect(queryByText('Advanced')).toBeNull();

    // Unrelated Haptic & Accessibility settings remain present with clean labels
    expect(getByText('Vibration')).toBeTruthy();
    expect(getByText('Vibration Strength')).toBeTruthy();
    expect(getByText('Instant Preview Pulse')).toBeTruthy();
    expect(getByText('Reduced Motion')).toBeTruthy();
    expect(getByText('Voice & Audio')).toBeTruthy();
    expect(getByText('Notification Alerts')).toBeTruthy();
    expect(getByText('Storage & Data')).toBeTruthy();
    expect(getByText('Help & About Vibro')).toBeTruthy();
  });

  it('preserves full level switching and quiz session start functionality on LearnScreen', async () => {
    const { getAllByRole, getByText } = await render(<LearnScreen />);

    const levelRadios = getAllByRole('radio');
    expect(levelRadios).toHaveLength(3);
    expect(within(levelRadios[0]).getByText('Beginner')).toBeTruthy();
    expect(within(levelRadios[1]).getByText('Intermediate')).toBeTruthy();
    expect(within(levelRadios[2]).getByText('Advanced')).toBeTruthy();

    await fireEvent.press(levelRadios[1]);
    expect(usePreferencesStore.getState().preferredDifficulty).toBe('intermediate');

    await fireEvent.press(getByText('Start Quiz'));
    expect(useLearningStore.getState().difficulty).toBe('intermediate');
    expect(mockPush).toHaveBeenCalledWith('/quiz/session');
  });
});
