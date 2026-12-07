import React from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import HistoryScreen from '@/app/(tabs)/history';
import HomeScreen from '@/app/(tabs)/index';
import LearnTabScreen from '@/app/(tabs)/learn';

const mockPush = jest.fn();
let appStateListener: ((state: AppStateStatus) => void) | null = null;
let focusEffectCallback: (() => void) | null = null;

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  }),
  useFocusEffect: (cb: () => void) => {
    focusEffectCallback = cb;
  },
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

jest.mock('@/hooks/usePlaybackLifecycle', () => ({
  usePlaybackLifecycle: jest.fn(),
}));

jest.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({ isConnected: true, isOffline: false }),
}));

const mockSampleHistory = [
  {
    id: 'hist-1',
    originalMessage: 'Your cab is waiting on your left.',
    eventType: 'cab_arrival',
    direction: 'left',
    urgency: 'normal',
    distance: 'near',
    confidence: 0.94,
    patternId: 'hl_v1_cab_arrival_left_normal_near',
    codebookVersion: '1.0',
    createdAt: new Date(2026, 11, 5, 22, 0, 0).toISOString(),
    syncStatus: 'pending',
  },
];

jest.mock('@/hooks/useDataQueries', () => ({
  useTranslationHistory: () => ({ data: mockSampleHistory, isLoading: false }),
  useCustomPatterns: () => ({ data: [] }),
  useFavoritePatternIds: () => ({ data: ['official_left_turn'] }),
  useNotificationEvents: () => ({ data: [] }),
  useLessonProgress: () => ({ data: [] }),
  useDeleteHistoryItemMutation: () => ({ mutate: jest.fn(), isPending: false, variables: null }),
  useClearHistoryMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useLearningStats: () => ({
    sessions: [],
    answers: [],
    analytics: {
      totalSessions: 0,
      masteredPatternIds: ['official_left_turn'],
      overallAccuracy: 0,
      averageResponseTimeMs: 0,
      confusedPatterns: [],
    },
  }),
}));

describe('HomeScreen Header & Dynamic Local Greeting', () => {
  let addEventSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    appStateListener = null;
    focusEffectCallback = null;

    addEventSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, handler) => {
        appStateListener = handler as (state: AppStateStatus) => void;
        return { remove: jest.fn() };
      });
  });

  afterEach(() => {
    addEventSpy.mockRestore();
    jest.useRealTimers();
  });

  it('removes the Ready badge while keeping brand header and Profile button aligned', async () => {
    jest.setSystemTime(new Date(2026, 11, 5, 22, 15, 0));

    const { queryByText, getByText, getByLabelText } = await render(<HomeScreen />);

    expect(queryByText('Ready')).toBeNull();
    expect(queryByText('Offline')).toBeNull();
    expect(queryByText('HapticLang')).toBeNull();
    expect(getByText('Vibro')).toBeTruthy();
    expect(getByText('Good evening')).toBeTruthy();

    await fireEvent.press(getByLabelText('Profile and Settings'));
    expect(mockPush).toHaveBeenCalledWith('/profile');
  });

  it('refreshes greeting automatically at local time boundaries, date rollover, and AppState foreground', async () => {
    jest.setSystemTime(new Date(2026, 11, 5, 23, 59, 30));

    const { getByText, queryByText } = await render(<HomeScreen />);
    expect(getByText('Good evening')).toBeTruthy();

    // Cross midnight boundary automatically while open on Home -> Welcome back
    await act(async () => {
      jest.advanceTimersByTime(35_000);
    });
    expect(getByText('Welcome back')).toBeTruthy();
    expect(queryByText('Good night')).toBeNull();

    // Background overnight, return to foreground next morning at 7:00 AM -> Good morning
    await act(async () => {
      jest.setSystemTime(new Date(2026, 11, 6, 7, 0, 0));
      appStateListener?.('active');
    });
    expect(getByText('Good morning')).toBeTruthy();

    // Refocus later at 1:00 PM -> Good afternoon
    await act(async () => {
      jest.setSystemTime(new Date(2026, 11, 6, 13, 0, 0));
      focusEffectCallback?.();
    });
    expect(getByText('Good afternoon')).toBeTruthy();

    // Advance to 6:00 PM on same day -> Good evening
    await act(async () => {
      jest.setSystemTime(new Date(2026, 11, 6, 18, 0, 0));
      appStateListener?.('active');
    });
    expect(getByText('Good evening')).toBeTruthy();
  });

  it('removes Recent Activity from HomeScreen while keeping Favourites, Explore Patterns, and HistoryScreen intact', async () => {
    jest.setSystemTime(new Date(2026, 11, 5, 22, 15, 0));

    const home = await render(<HomeScreen />);

    expect(home.queryByText('Recent Activity')).toBeNull();
    expect(home.queryByText('View all')).toBeNull();
    expect(home.queryByText('No recent translations yet')).toBeNull();
    expect(
      home.queryByText('Translate a message or explore a pattern from the library to feel it here.')
    ).toBeNull();
    expect(home.queryByText('Explore Pattern Library')).toBeNull();

    // Preserved Home sections
    expect(home.getByText('Favourites')).toBeTruthy();
    expect(home.getByText('Left Turn')).toBeTruthy();
    await fireEvent.press(home.getByText('Explore Patterns'));
    expect(mockPush).toHaveBeenCalledWith('/patterns');

    // History tab preserves and renders saved translations independently
    const historyView = await render(<HistoryScreen />);
    expect(historyView.getByText('Translation History')).toBeTruthy();
    expect(historyView.getByText('Your cab is waiting on your left.')).toBeTruthy();
  });

  it('removes Tactile Vocabulary Progress card from HomeScreen while keeping LearnScreen progress intact', async () => {
    jest.setSystemTime(new Date(2026, 11, 5, 22, 15, 0));

    const home = await render(<HomeScreen />);

    expect(home.queryByText('Tactile Vocabulary Progress')).toBeNull();
    expect(home.queryByText(/patterns practiced/i)).toBeNull();
    expect(home.queryByText('Start')).toBeNull();
    expect(home.queryByLabelText('View learning progress')).toBeNull();
    expect(home.queryByLabelText(/Tactile vocabulary progress/i)).toBeNull();

    // Quick Actions and Favourites remain rendered and interactive
    expect(home.getByText('Quick Actions')).toBeTruthy();
    expect(home.getByText('Favourites')).toBeTruthy();
    expect(home.getByText('Left Turn')).toBeTruthy();
    await fireEvent.press(home.getByText('Start Learning'));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/learn');

    // Learning Center continues to track and display mastered pattern progress
    const learnView = await render(<LearnTabScreen />);
    expect(learnView.getByText('Patterns Learned')).toBeTruthy();
    expect(learnView.getByLabelText('Curriculum progress 0%')).toBeTruthy();
    expect(learnView.getByLabelText('Learning progress 4%')).toBeTruthy();
  });

  it('removes Notification Alerts card from HomeScreen while keeping Quick Actions and Favourites aligned', async () => {
    jest.setSystemTime(new Date(2026, 11, 5, 22, 15, 0));

    const home = await render(<HomeScreen />);

    expect(home.queryByText('Notification Alerts')).toBeNull();
    expect(home.queryByText('Setup Info')).toBeNull();
    expect(home.queryByText('Needs Access')).toBeNull();
    expect(
      home.queryByText('Configure on-device alert rules and view notification history.')
    ).toBeNull();
    expect(
      home.queryByText('Grant Android Notification Access to feel allowed alerts privately.')
    ).toBeNull();
    expect(
      home.queryByLabelText('Open Android notification tactile alerts and monitored apps')
    ).toBeNull();

    // Quick Actions and Favourites remain rendered cleanly
    expect(home.getByText('Quick Actions')).toBeTruthy();
    expect(home.getByText('Explore Patterns')).toBeTruthy();
    expect(home.getByText('Favourites')).toBeTruthy();
    expect(home.getByText('Left Turn')).toBeTruthy();
  });
});
