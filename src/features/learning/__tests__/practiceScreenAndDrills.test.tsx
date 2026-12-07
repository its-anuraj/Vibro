import React from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import PracticeTabScreen from '@/app/(tabs)/practice';
import LearnScreen from '@/app/(tabs)/learn';
import QuizResultsScreen from '@/app/quiz/results';
import QuizSessionScreen from '@/app/quiz/session';
import { getPatternTimingSignature } from '@/features/haptics/engine/encoder';
import { stopPlayback } from '@/features/haptics/playback/coordinator';
import * as driver from '@/services/haptics/driver';
import { useLearningStore } from '@/store/learningStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockSaveSessionAsync = jest.fn(async (input: unknown) => input);

const mockLearningStats = {
  sessions: [] as {
    id: string;
    difficulty: 'beginner' | 'intermediate' | 'advanced';
    totalQuestions: number;
    correctAnswers: number;
    incorrectAnswers: number;
    accuracy: number;
    durationSeconds: number;
    createdAt: string;
    syncStatus: 'pending' | 'synced';
  }[],
  answers: [] as {
    id: string;
    sessionId: string;
    patternId: string;
    category: 'Navigation' | 'Safety' | 'Alerts' | 'Notifications' | 'Actions';
    selectedAnswer: string;
    correctAnswer: string;
    isCorrect: boolean;
    responseTimeMs: number;
    createdAt: string;
  }[],
  analytics: {
    totalSessions: 0,
    masteredPatternIds: [] as string[],
    overallAccuracy: 0,
    averageResponseTimeMs: 0,
    confusedPatterns: [] as { patternId: string; patternName: string; missCount: number }[],
  },
  patternStats: [] as {
    patternId: string;
    patternName: string;
    category: 'Navigation' | 'Safety' | 'Alerts' | 'Notifications' | 'Actions';
    attempts: number;
    correctCount: number;
    missCount: number;
    accuracyPct: number;
    averageResponseTimeMs: number;
    weaknessScore: number;
  }[],
  weakPatterns: [] as {
    patternId: string;
    patternName: string;
    category: 'Navigation' | 'Safety' | 'Alerts' | 'Notifications' | 'Actions';
    attempts: number;
    correctCount: number;
    missCount: number;
    accuracyPct: number;
    averageResponseTimeMs: number;
    weaknessScore: number;
  }[],
};

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: mockBack,
    canGoBack: () => true,
  }),
  useFocusEffect: (cb: () => (() => void) | void) => {
    const ReactActual = jest.requireActual<typeof import('react')>('react');
    ReactActual.useEffect(() => {
      const cleanup = cb();
      return () => {
        if (typeof cleanup === 'function') cleanup();
      };
    }, [cb]);
  },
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
  useLearningStats: () => mockLearningStats,
  useLessonProgress: () => ({ data: [] }),
  useSaveLearningSessionMutation: () => ({
    mutateAsync: mockSaveSessionAsync,
    isPending: false,
  }),
}));

jest.mock('expo-speech', () => ({
  speak: jest.fn((_t, opts) => opts?.onDone?.()),
  stop: jest.fn(async () => undefined),
  isSpeakingAsync: jest.fn(async () => false),
  getAvailableVoicesAsync: jest.fn(async () => []),
}));

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    requestPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
    getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
    isRecognitionAvailable: jest.fn(() => false),
    supportsOnDeviceRecognition: jest.fn(() => false),
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

describe('Practice Tab Cleanup, Focused Drills & Haptic Reliability', () => {
  let probeSpy: jest.SpyInstance;
  let triggerSpy: jest.SpyInstance;
  let stopHwSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    stopPlayback('idle');
    useLearningStore.getState().resetSession();
    usePreferencesStore.setState({
      hydrated: true,
      vibrationEnabled: true,
      soundFeedbackEnabled: false,
      speechFeedbackEnabled: false,
      autoSpeakImportant: false,
      vibrationStrength: 1.0,
      patternSpeed: 'normal',
      defaultRepetition: 1,
    });
    usePlaybackStore.setState({
      capabilities: {
        platform: 'android',
        hasVibrator: true,
        hasAmplitudeControl: true,
        supportsWaveform: true,
        sdkInt: 34,
        nativeModuleAvailable: true,
        reason: 'Hardware vibrator with amplitude control detected.',
      },
    });
    mockLearningStats.sessions = [];
    mockLearningStats.answers = [];
    mockLearningStats.analytics = {
      totalSessions: 0,
      masteredPatternIds: [],
      overallAccuracy: 0,
      averageResponseTimeMs: 0,
      confusedPatterns: [],
    };
    mockLearningStats.patternStats = [];
    mockLearningStats.weakPatterns = [];

    probeSpy = jest.spyOn(driver, 'probeDeviceHapticCapabilities').mockReturnValue({
      platform: 'android',
      hasVibrator: true,
      hasAmplitudeControl: true,
      supportsWaveform: true,
      sdkInt: 34,
      nativeModuleAvailable: true,
      reason: 'Hardware vibrator with amplitude control detected.',
    });
    triggerSpy = jest.spyOn(driver, 'triggerHardwarePattern').mockResolvedValue({
      started: true,
      usedFallback: false,
      nativeAvailable: true,
    });
    stopHwSpy = jest.spyOn(driver, 'stopHardwarePattern').mockImplementation(() => false);
  });

  afterEach(async () => {
    await cleanup();
    await act(async () => {
      stopPlayback('idle');
    });
    probeSpy.mockRestore();
    triggerSpy.mockRestore();
    stopHwSpy.mockRestore();
  });

  it('removes Ready badge and Lessons button from Practice screen while keeping Learn screen intact', async () => {
    const practice = await render(<PracticeTabScreen />);

    expect(practice.getByText('Practice')).toBeTruthy();
    expect(practice.queryByText('Ready')).toBeNull();
    expect(practice.queryByLabelText('Lessons')).toBeNull();
    expect(practice.queryByText('Lessons')).toBeNull();

    // Essential drill sections remain rendered cleanly
    expect(practice.getByText('Baseline Recognition Drill')).toBeTruthy();
    expect(practice.getByText('Navigation & Directions')).toBeTruthy();
    expect(practice.getByText('Safety & Hazards')).toBeTruthy();
    expect(practice.getByText('Notifications, Calls & Messages')).toBeTruthy();
    expect(practice.getByText('Guided Study')).toBeTruthy();
    expect(practice.getByText('Multi-Field')).toBeTruthy();

    // Learn tab curriculum remains untouched and functional
    const learn = await render(<LearnScreen />);
    expect(learn.getByText('Learn Haptic Language')).toBeTruthy();
    expect(learn.getByText(/guided lessons completed/i)).toBeTruthy();
  });

  it('generates and plays Navigation & Directions drills with Left, Right, Straight, Keep Left/Right, U-Turn, and Arrival', async () => {
    const practice = await render(<PracticeTabScreen />);
    await fireEvent.press(practice.getByLabelText('Start Navigation & Directions'));

    expect(mockPush).toHaveBeenCalledWith('/quiz/session');
    const state = useLearningStore.getState();
    expect(state.sessionLabel).toBe('Navigation Tactile Drill');
    expect(state.questions).toHaveLength(7);
    expect(state.questions.every((q) => q.pattern.category === 'Navigation')).toBe(true);

    const navIds = state.questions.map((q) => q.pattern.id);
    expect(navIds).toEqual(
      expect.arrayContaining([
        'official_left_turn',
        'official_right_turn',
        'official_forward_cue',
        'official_keep_left',
        'official_keep_right',
        'official_turn_around',
        'official_destination_arrival',
      ])
    );

    const session = await render(<QuizSessionScreen />);
    const expectedPattern = useLearningStore.getState().questions[0].pattern;
    await fireEvent.press(session.getByLabelText('Play Unknown Pattern'));

    await waitFor(() => expect(triggerSpy).toHaveBeenCalledTimes(1));
    expect(usePlaybackStore.getState().activePatternId).toBe(expectedPattern.id);
    expect(triggerSpy).toHaveBeenCalledWith(expectedPattern.segments);
  });

  it('generates and plays Safety & Hazards drills strictly without non-safety filler and with distinct signals', async () => {
    const practice = await render(<PracticeTabScreen />);
    await fireEvent.press(practice.getByLabelText('Start Safety & Hazards'));

    expect(mockPush).toHaveBeenCalledWith('/quiz/session');
    const state = useLearningStore.getState();
    expect(state.sessionLabel).toBe('Safety & Hazard Drill');
    expect(state.questions).toHaveLength(5);
    expect(
      state.questions.every((q) => q.pattern.category === 'Safety' || q.pattern.category === 'Alerts')
    ).toBe(true);

    const safetyIds = state.questions.map((q) => q.pattern.id);
    expect(safetyIds).toEqual(
      expect.arrayContaining([
        'official_stop',
        'official_warning',
        'official_high_priority_warning',
        'official_emergency_sos',
        'official_nearby_object',
      ])
    );

    // Every Safety pattern produces a uniquely distinguishable haptic timing signature
    const signatures = new Set(state.questions.map((q) => getPatternTimingSignature(q.pattern)));
    expect(signatures.size).toBe(5);

    const session = await render(<QuizSessionScreen />);
    const firstSafetyPattern = state.questions[0].pattern;
    await fireEvent.press(session.getByLabelText('Play Unknown Pattern'));
    await waitFor(() => expect(triggerSpy).toHaveBeenCalledTimes(1));
    expect(triggerSpy).toHaveBeenCalledWith(firstSafetyPattern.segments);
  });

  it('generates and plays Notifications, Calls & Messages drills without fake vibration success when disabled', async () => {
    const practice = await render(<PracticeTabScreen />);
    await fireEvent.press(practice.getByLabelText('Start Notifications, Calls & Messages'));

    expect(mockPush).toHaveBeenCalledWith('/quiz/session');
    const state = useLearningStore.getState();
    expect(state.sessionLabel).toBe('Notifications & Calls Drill');
    expect(state.questions).toHaveLength(6);
    expect(state.questions.every((q) => q.pattern.category === 'Notifications')).toBe(true);

    const notifIds = state.questions.map((q) => q.pattern.id);
    expect(notifIds).toEqual(
      expect.arrayContaining([
        'official_incoming_call',
        'official_important_message',
        'official_message_received',
        'official_reminder_alert',
      ])
    );

    // Disable device vibration and confirm no fake success occurs and warning message appears
    usePreferencesStore.setState({ vibrationEnabled: false });
    const session = await render(<QuizSessionScreen />);
    await fireEvent.press(session.getByLabelText('Play Unknown Pattern'));

    await waitFor(() =>
      expect(session.getByText('Vibration output is disabled in Settings.')).toBeTruthy()
    );
    expect(triggerSpy).not.toHaveBeenCalled();
  });

  it('runs Baseline Recognition Drill end-to-end, guards rapid double taps, calculates honest metrics, and preserves category on Retry', async () => {
    let nowValue = 10_000;
    const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => nowValue);

    try {
      const practice = await render(<PracticeTabScreen />);
      await fireEvent.press(practice.getByLabelText('Start Blind Drill (6)'));
      expect(mockPush).toHaveBeenCalledWith('/quiz/session');
      expect(useLearningStore.getState().questions).toHaveLength(6);

      // Hold first native call open slightly to verify double-tap suppression
      const hwDeferred: { resolve?: (v: driver.HardwareTriggerResult) => void } = {};
      triggerSpy.mockImplementationOnce(
        () =>
          new Promise<driver.HardwareTriggerResult>((res) => {
            hwDeferred.resolve = res;
          })
      );

      const session = await render(<QuizSessionScreen />);
      const playBtn = session.getByLabelText('Play Unknown Pattern');
      await fireEvent.press(playBtn);
      await waitFor(() => expect(triggerSpy).toHaveBeenCalledTimes(1));

      // Rapid second press while hardware start is still in-flight does not duplicate or cancel prematurely
      await fireEvent.press(playBtn);
      expect(triggerSpy).toHaveBeenCalledTimes(1);

      await act(async () => {
        hwDeferred.resolve?.({ started: true, usedFallback: false, nativeAvailable: true });
      });
      await waitFor(() => expect(usePlaybackStore.getState().status).toBe('playing'));

      // Answer all 6 questions cleanly: 4 right, 2 wrong, with explicit timing progression
      for (let idx = 0; idx < 6; idx += 1) {
        const currentQ = useLearningStore.getState().questions[idx];
        nowValue += 1500;
        const picked =
          idx < 4
            ? currentQ.correctAnswer
            : currentQ.options.find((opt) => opt !== currentQ.correctAnswer)!;

        await fireEvent.press(session.getByLabelText(picked));
        await fireEvent.press(session.getByLabelText('Submit Answer'));
        const actionBtn =
          idx < 5
            ? session.getByLabelText('Next Question')
            : session.getByLabelText('Finish & View Results');
        await fireEvent.press(actionBtn);
      }

      await waitFor(() => expect(mockSaveSessionAsync).toHaveBeenCalledTimes(1));
      expect(mockReplace).toHaveBeenCalledWith('/quiz/results');

      const metrics = useLearningStore.getState().lastSessionMetrics!;
      expect(metrics.totalQuestions).toBe(6);
      expect(metrics.correctAnswers).toBe(4);
      expect(metrics.incorrectAnswers).toBe(2);
      expect(metrics.accuracy).toBe(66.7);
      expect(metrics.averageResponseTimeMs).toBeGreaterThan(0);

      const results = await render(<QuizResultsScreen />);
      expect(results.getByText('67%')).toBeTruthy();
      expect(results.getByText('6')).toBeTruthy();

      // Verify Retry preserves a category drill when retried
      await act(async () => {
        const st = useLearningStore.getState();
        st.startCategoryDrillSession(['Safety', 'Alerts'], 'Safety & Hazard Drill', 5, 'intermediate');
        st.completeSession('safety-session-1', {
          totalQuestions: 5,
          correctAnswers: 4,
          incorrectAnswers: 1,
          accuracy: 80,
          averageResponseTimeMs: 1400,
          strongestCategory: 'Safety',
          weakestCategory: 'Alerts',
          improvementDelta: null,
        });
      });
      await fireEvent.press(results.getByLabelText('Retry Standard Session'));
      const retried = useLearningStore.getState();
      expect(retried.sessionLabel).toBe('Safety & Hazard Drill');
      expect(retried.questions).toHaveLength(5);
      expect(
        retried.questions.every((q) => q.pattern.category === 'Safety' || q.pattern.category === 'Alerts')
      ).toBe(true);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('launches Guided Study and Multi-Field modes cleanly from Practice Modes', async () => {
    const practice = await render(<PracticeTabScreen />);

    await fireEvent.press(practice.getByLabelText('Guided Study'));
    expect(useLearningStore.getState().difficulty).toBe('beginner');
    expect(useLearningStore.getState().sessionLabel).toBe('Guided Study');
    expect(useLearningStore.getState().questions).toHaveLength(6);

    await fireEvent.press(practice.getByLabelText('Multi-Field'));
    expect(useLearningStore.getState().difficulty).toBe('advanced');
    expect(useLearningStore.getState().sessionLabel).toBe('Advanced Decoding');
    expect(useLearningStore.getState().questions).toHaveLength(5);
  });
});
