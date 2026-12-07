import React from 'react';
import { AccessibilityInfo, Linking, Platform } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import HistoryScreen from '@/app/(tabs)/history';
import HomeScreen from '@/app/(tabs)/index';
import LearnScreen from '@/app/(tabs)/learn';
import LessonDetailScreen from '@/app/learn/[levelId]';
import QuizSessionScreen from '@/app/quiz/session';
import HapticResultScreen from '@/app/translator/result';
import {
  buildInclusiveCapabilityReport,
  openSystemAccessibilityOrAppSettings,
} from '@/features/accessibility/accessibilityService';
import {
  ListeningIndicator,
  MicrophoneButton,
  SpeakerButton,
  SpeechPlaybackControls,
} from '@/features/accessibility/components/AudioAccessibilityControls';
import { SettingsView } from '@/features/profile/SettingsView';
import { TranslatorView } from '@/features/translator/TranslatorView';
import {
  parseGlobalVoiceCommand,
  parseHistoryVoiceCommand,
  parseLearnVoiceCommand,
  parseSessionVoiceCommand,
} from '@/features/voice/voiceCommands';
import {
  cancelManagedVoiceRecognition,
  getSupportedSpeechLanguages,
  isLikelyAnnouncementEcho,
  mergeVoiceTranscriptSegment,
  pauseSpeechPlayback,
  replayLastSpeech,
  resumeSpeechPlayback,
  speakAccessible,
  speakPromptAndWait,
  startManagedVoiceRecognition,
  stopAllVoiceAndAudio,
  stopManagedVoiceRecognition,
  stopSpeech,
} from '@/services/voice/speechService';
import { useLearningStore } from '@/store/learningStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useSpeechStore } from '@/store/speechStore';
import { useTranslatorStore } from '@/store/translatorStore';

type SpeechListener = (payload: unknown) => void;

const mockState = {
  recognitionAvailable: true,
  onDeviceAvailable: true,
  permGranted: true,
  permCanAskAgain: true,
  throwOnStart: false,
  listeners: new Map<string, Set<SpeechListener>>(),
  nativeCalls: {
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
  },
  speechCalls: {
    speak: jest.fn(),
    stop: jest.fn(),
    pause: jest.fn(),
    resume: jest.fn(),
    voices: ['en-US', 'en-GB'],
    throwVoices: false,
    throwSpeak: false,
    lastOptions: null as Record<string, unknown> | null,
  },
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  },
  historyItems: [
    {
      id: 'hist-1',
      originalMessage: 'Your cab is waiting on your left.',
      eventType: 'cab_arrival' as const,
      direction: 'left' as const,
      urgency: 'normal' as const,
      distance: 'near' as const,
      confidence: 0.94,
      patternId: 'cab_left',
      codebookVersion: 'v1',
      createdAt: Date.now() - 60_000,
    },
  ],
  deleteHistoryMock: jest.fn(),
  clearHistoryMock: jest.fn(),
  recordLessonAttemptMock: jest.fn(async () => undefined),
  saveQuizSessionMock: jest.fn(async () => undefined),
  understandMock: jest.fn((..._args: unknown[]) => Promise.resolve(undefined as unknown)),
  playHapticsMock: jest.fn((..._args: unknown[]) => Promise.resolve(true)),
  stopPlaybackMock: jest.fn((..._args: unknown[]) => undefined),
};

function emitSpeechEvent(event: 'result' | 'error' | 'end' | 'start', payload: unknown) {
  const set = mockState.listeners.get(event);
  if (!set) return;
  for (const fn of Array.from(set)) {
    fn(payload);
  }
}

jest.mock('expo-crypto', () => ({
  randomUUID: () => 'test-uuid-1234',
}));

jest.mock('expo-modules-core', () => {
  const actual = jest.requireActual<typeof import('expo-modules-core')>('expo-modules-core');
  return {
    ...actual,
    requireOptionalNativeModule: (name: string) => {
      if (name !== 'ExpoSpeechRecognition') {
        return actual.requireOptionalNativeModule(name);
      }
      return {
        isRecognitionAvailable: () => mockState.recognitionAvailable,
        supportsOnDeviceRecognition: () => mockState.onDeviceAvailable,
        requestPermissionsAsync: async () => ({
          granted: mockState.permGranted,
          canAskAgain: mockState.permCanAskAgain,
        }),
        getPermissionsAsync: async () => ({
          granted: mockState.permGranted,
          canAskAgain: mockState.permCanAskAgain,
        }),
        start: (opts: unknown) => {
          mockState.nativeCalls.start(opts);
          if (mockState.throwOnStart) {
            throw new Error('Recognizer failed to start');
          }
        },
        stop: () => mockState.nativeCalls.stop(),
        abort: () => mockState.nativeCalls.abort(),
        addListener: (event: string, listener: SpeechListener) => {
          if (!mockState.listeners.has(event)) {
            mockState.listeners.set(event, new Set());
          }
          mockState.listeners.get(event)!.add(listener);
          return {
            remove: () => {
              mockState.listeners.get(event)?.delete(listener);
            },
          };
        },
      };
    },
  };
});

jest.mock('expo-speech', () => ({
  speak: (text: string, opts: Record<string, unknown>) => {
    if (mockState.speechCalls.throwSpeak) {
      throw new Error('TTS engine crashed');
    }
    mockState.speechCalls.lastOptions = opts;
    mockState.speechCalls.speak(text, opts);
    if (typeof opts?.onStart === 'function') {
      (opts.onStart as () => void)();
    }
  },
  stop: async () => {
    mockState.speechCalls.stop();
  },
  pause: async () => {
    mockState.speechCalls.pause();
  },
  resume: async () => {
    mockState.speechCalls.resume();
  },
  getAvailableVoicesAsync: async () => {
    if (mockState.speechCalls.throwVoices) {
      throw new Error('Voices query unsupported');
    }
    return mockState.speechCalls.voices.map((language) => ({
      identifier: language,
      name: language,
      quality: 'Default',
      language,
    }));
  },
}));

jest.mock('expo-router', () => ({
  useRouter: () => mockState.router,
  useFocusEffect: () => undefined,
  useLocalSearchParams: () => ({ levelId: 'level-1', lessonId: 'l1-1' }),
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

jest.mock('@/features/auth/AuthContext', () => ({
  useAppAuth: () => ({ isSignedIn: false, getToken: jest.fn(async () => null) }),
}));

jest.mock('@/features/translator/engine/messageUnderstanding', () => {
  const actual = jest.requireActual<
    typeof import('@/features/translator/engine/messageUnderstanding')
  >('@/features/translator/engine/messageUnderstanding');
  return {
    ...actual,
    understandUserMessage: (...args: unknown[]) => mockState.understandMock(...args),
  };
});

jest.mock('@/features/haptics/playback/coordinator', () => ({
  refreshHardwareCapabilities: jest.fn(),
  playHapticPattern: (...args: unknown[]) => mockState.playHapticsMock(...args),
  playEnginePattern: (...args: unknown[]) => mockState.playHapticsMock(...args),
  playHapticSegments: (...args: unknown[]) => mockState.playHapticsMock(...args),
  stopPlayback: (...args: unknown[]) => mockState.stopPlaybackMock(...args),
}));

jest.mock('@/hooks/useDataQueries', () => ({
  useLessonProgress: () => ({ data: [] }),
  useRecordLessonProgressMutation: () => ({
    mutateAsync: mockState.recordLessonAttemptMock,
    isPending: false,
  }),
  useNotificationEvents: () => ({ data: [] }),
  useTranslationHistory: () => ({ data: mockState.historyItems, isLoading: false }),
  useDeleteHistoryItemMutation: () => ({
    mutate: mockState.deleteHistoryMock,
    isPending: false,
    variables: undefined,
  }),
  useClearHistoryMutation: () => ({
    mutateAsync: mockState.clearHistoryMock,
    isPending: false,
  }),
  useCustomPatterns: () => ({ data: [] }),
  useFavoritePatternIds: () => ({ data: [] }),
  useToggleFavoriteMutation: () => ({
    mutateAsync: jest.fn(),
    isPending: false,
  }),
  useAddHistoryMutation: () => ({
    mutateAsync: jest.fn(),
    isPending: false,
  }),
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
  useSaveLearningSessionMutation: () => ({
    mutateAsync: mockState.saveQuizSessionMock,
    isPending: false,
  }),
}));

describe('Voice, Audio & Accessibility System (E2E & Unit)', () => {
  const originalPlatformOs = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    mockState.recognitionAvailable = true;
    mockState.onDeviceAvailable = true;
    mockState.permGranted = true;
    mockState.permCanAskAgain = true;
    mockState.throwOnStart = false;
    mockState.listeners.clear();
    mockState.speechCalls.throwSpeak = false;
    mockState.speechCalls.throwVoices = false;
    mockState.speechCalls.voices = ['en-US', 'en-GB'];
    mockState.speechCalls.lastOptions = null;
    mockState.speechCalls.speak.mockImplementation(() => undefined);
    mockState.nativeCalls.start.mockImplementation(() => undefined);
    mockState.understandMock.mockReset();

    useSpeechStore.getState().resetSpeechState();
    useSpeechStore.getState().resetMicState();
    useSpeechStore.setState({ lastSpokenText: null });
    useTranslatorStore.getState().resetTranslator();
    usePlaybackStore.setState({
      status: 'idle',
      activePatternId: null,
      capabilities: {
        platform: 'android',
        hasVibrator: true,
        hasAmplitudeControl: true,
        supportsWaveform: true,
        sdkInt: 34,
        nativeModuleAvailable: true,
      },
    });
    usePreferencesStore.setState({
      speechFeedbackEnabled: true,
      autoSpeakImportant: false,
      voiceInputEnabled: true,
      speechRate: 1.0,
      speechLanguage: 'en-US',
      accessibilityProfile: 'standard',
      highContrastMode: false,
      textScale: 1.0,
      talkBackHintsEnabled: true,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: originalPlatformOs, configurable: true });
  });

  describe('1. Allowlisted Voice Command Parsers & Safety Boundaries', () => {
    it('parses Home shortcuts cleanly and rejects negated or unknown shortcuts', () => {
      expect(parseGlobalVoiceCommand('Open Create').type).toBe('open_create');
      expect(parseGlobalVoiceCommand('Start learning please').type).toBe('open_learn');
      expect(parseGlobalVoiceCommand('Show translation history').type).toBe('open_history');
      expect(parseGlobalVoiceCommand('Explore patterns').type).toBe('open_patterns');
      expect(parseGlobalVoiceCommand('Open settings').type).toBe('open_settings');
      expect(parseGlobalVoiceCommand('Read summary').type).toBe('read_summary');

      expect(parseGlobalVoiceCommand("Don't open create").type).toBe('unsupported');
      expect(parseGlobalVoiceCommand('Delete everything right now').type).toBe('unsupported');
    });

    it('parses Learn Hub commands accurately', () => {
      expect(parseLearnVoiceCommand('Start lesson').type).toBe('start_lesson');
      expect(parseLearnVoiceCommand('Take quiz').type).toBe('start_quiz');
      expect(parseLearnVoiceCommand('Intermediate')).toEqual({
        type: 'select_difficulty',
        difficulty: 'intermediate',
        label: 'Selected Intermediate mode',
      });
      expect(parseLearnVoiceCommand('Go back').type).toBe('go_back');
      expect(parseLearnVoiceCommand('Do not start quiz').type).toBe('unsupported');
    });

    it('parses Lesson & Quiz commands including option numbers 1-4 and word forms', () => {
      expect(parseSessionVoiceCommand('Play pattern').type).toBe('play_pattern');
      expect(parseSessionVoiceCommand('Repeat slower').type).toBe('repeat_slower');
      expect(parseSessionVoiceCommand('Read question').type).toBe('repeat_question');
      expect(parseSessionVoiceCommand('Next question').type).toBe('next');
      expect(parseSessionVoiceCommand('Previous lesson').type).toBe('previous');
      expect(parseSessionVoiceCommand('Select option two')).toEqual({
        type: 'select_option',
        index: 1,
        label: 'Selecting option 2',
      });
      expect(parseSessionVoiceCommand('Choose answer 4')).toEqual({
        type: 'select_option',
        index: 3,
        label: 'Selecting option 4',
      });
      expect(parseSessionVoiceCommand('Option 9').type).toBe('unsupported');
    });

    it('parses History search/play commands and strictly blocks destructive voice commands', () => {
      expect(parseHistoryVoiceCommand('Search for cab arrival')).toEqual({
        type: 'search',
        query: 'cab arrival',
        label: 'Searching history for "cab arrival"',
      });
      expect(parseHistoryVoiceCommand('Clear search').type).toBe('clear_search');
      expect(parseHistoryVoiceCommand('Play first').type).toBe('play_first');
      expect(parseHistoryVoiceCommand('Read latest').type).toBe('read_first');

      const blocked = parseHistoryVoiceCommand('Delete all history items');
      expect(blocked.type).toBe('unsupported');
      if (blocked.type === 'unsupported') {
        expect(blocked.reason).toContain('blocked for safety');
      }
    });
  });

  describe('2. Text-to-Speech Service Lifecycle & Cross-Platform Behavior', () => {
    it('respects speechFeedbackEnabled=false unless force=true and applies rate and language', async () => {
      usePreferencesStore.setState({
        speechFeedbackEnabled: false,
        speechRate: 0.75,
        speechLanguage: 'en-IN',
      });

      expect(await speakAccessible('Hello silent')).toBe(false);
      expect(mockState.speechCalls.speak).not.toHaveBeenCalled();

      expect(await speakAccessible('Forced accessibility guide', { force: true, ownerId: 'test_owner' })).toBe(true);
      expect(mockState.speechCalls.speak).toHaveBeenCalledTimes(1);
      expect(mockState.speechCalls.lastOptions?.rate).toBe(0.75);
      expect(mockState.speechCalls.lastOptions?.language).toBe('en-IN');
      expect(useSpeechStore.getState().speechStatus).toBe('playing');
      expect(useSpeechStore.getState().lastSpokenText).toBe('Forced accessibility guide');
    });

    it('handles Android honest pause fallback vs iOS native pause/resume and replayLastSpeech', async () => {
      await speakAccessible('Lesson walkthrough sentence.', {
        id: 'guide_1',
        ownerId: 'lesson_screen',
        force: true,
      });
      expect(useSpeechStore.getState().speechStatus).toBe('playing');

      // Android pauses via stop + preserved paused state
      expect(await pauseSpeechPlayback()).toBe(true);
      expect(mockState.speechCalls.stop).toHaveBeenCalled();
      expect(useSpeechStore.getState().speechStatus).toBe('paused');
      expect(useSpeechStore.getState().activeSpeechText).toBe('Lesson walkthrough sentence.');

      // Resume on Android replays cleanly via Speech.speak
      mockState.speechCalls.speak.mockClear();
      expect(await resumeSpeechPlayback()).toBe(true);
      expect(mockState.speechCalls.speak).toHaveBeenCalledWith(
        'Lesson walkthrough sentence.',
        expect.any(Object)
      );

      // iOS calls native pause & resume
      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      await pauseSpeechPlayback();
      expect(mockState.speechCalls.pause).toHaveBeenCalledTimes(1);
      await resumeSpeechPlayback();
      expect(mockState.speechCalls.resume).toHaveBeenCalledTimes(1);

      // Stop with mismatched owner does not kill active speech, matching owner does
      await stopSpeech({ ownerId: 'other_screen' });
      expect(useSpeechStore.getState().speechStatus).toBe('playing');
      await stopSpeech({ ownerId: 'lesson_screen' });
      expect(useSpeechStore.getState().speechStatus).toBe('stopped');

      // Replay works after stopped
      mockState.speechCalls.speak.mockClear();
      expect(await replayLastSpeech()).toBe(true);
      expect(mockState.speechCalls.speak).toHaveBeenCalledTimes(1);
    });

    it('recovers gracefully when Speech.speak throws or voices query fails', async () => {
      mockState.speechCalls.throwSpeak = true;
      const ok = await speakAccessible('Testing error recovery', { force: true });
      expect(ok).toBe(false);
      expect(useSpeechStore.getState().speechStatus).toBe('error');
      expect(useSpeechStore.getState().speechError).toContain('unexpected error');

      mockState.speechCalls.throwVoices = true;
      const fallbackLangs = await getSupportedSpeechLanguages();
      expect(fallbackLangs).toEqual(['en-US']);
    });
  });

  describe('3. Microphone STT Lifecycle, Permission States & Concurrency Safety', () => {
    it('handles disabled voice preference, missing native service, temporary denial, and permanent denial', async () => {
      usePreferencesStore.setState({ voiceInputEnabled: false });
      await startManagedVoiceRecognition({
        ownerId: 'mic_1',
        onFinalTranscript: jest.fn(),
      });
      expect(useSpeechStore.getState().micStatus).toBe('unavailable');
      expect(useSpeechStore.getState().micError).toContain('Settings');

      usePreferencesStore.setState({ voiceInputEnabled: true });
      mockState.recognitionAvailable = false;
      await startManagedVoiceRecognition({
        ownerId: 'mic_1',
        onFinalTranscript: jest.fn(),
      });
      expect(useSpeechStore.getState().micStatus).toBe('unavailable');

      mockState.recognitionAvailable = true;
      mockState.permGranted = false;
      mockState.permCanAskAgain = true;
      await startManagedVoiceRecognition({
        ownerId: 'mic_1',
        onFinalTranscript: jest.fn(),
      });
      expect(useSpeechStore.getState().micStatus).toBe('permission_denied');

      mockState.permCanAskAgain = false;
      await startManagedVoiceRecognition({
        ownerId: 'mic_1',
        onFinalTranscript: jest.fn(),
      });
      expect(useSpeechStore.getState().micStatus).toBe('permanently_denied');
      expect(useSpeechStore.getState().micError).toContain('Open App Settings');
    });

    it('stops active speech before listening, streams interim text, delivers final transcript, and maps errors', async () => {
      await speakAccessible('Speaking first', { ownerId: 'speaker', force: true });
      const onInterim = jest.fn();
      const onFinal = jest.fn();

      const cleanup = await startManagedVoiceRecognition({
        ownerId: 'create_mic',
        onInterimTranscript: onInterim,
        onFinalTranscript: onFinal,
      });

      // Speech stopped automatically when mic turned on
      expect(mockState.speechCalls.stop).toHaveBeenCalled();
      expect(useSpeechStore.getState().micStatus).toBe('listening');

      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: false,
          results: [{ transcript: 'Your cab is', confidence: 0.7 }],
        });
      });
      expect(onInterim).toHaveBeenCalledWith('Your cab is');

      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: true,
          results: [{ transcript: 'Your cab is arriving left', confidence: 0.92 }],
        });
      });
      expect(onFinal).toHaveBeenCalledWith('Your cab is arriving left', 0.92);
      expect(useSpeechStore.getState().micStatus).toBe('completed');
      cleanup();

      // Test no-speech & audio-capture error mapping
      const cleanup2 = await startManagedVoiceRecognition({
        ownerId: 'create_mic',
        onFinalTranscript: jest.fn(),
      });
      await act(async () => {
        emitSpeechEvent('error', { error: 'no-speech', message: '' });
      });
      expect(useSpeechStore.getState().micStatus).toBe('error');
      expect(useSpeechStore.getState().micError).toContain('No speech was detected');
      cleanup2();

      // Rapid start -> cancel -> unmount never leaks listeners or corrupts newer owner
      const oldCleanup = await startManagedVoiceRecognition({
        ownerId: 'owner_a',
        onFinalTranscript: jest.fn(),
      });
      const newCleanup = await startManagedVoiceRecognition({
        ownerId: 'owner_b',
        onFinalTranscript: jest.fn(),
      });
      mockState.nativeCalls.abort.mockClear();
      oldCleanup();
      expect(mockState.nativeCalls.abort).not.toHaveBeenCalled();
      stopManagedVoiceRecognition('owner_b');
      expect(mockState.nativeCalls.stop).toHaveBeenCalled();
      cancelManagedVoiceRecognition('owner_b');
      expect(useSpeechStore.getState().micStatus).toBe('idle');
      await stopAllVoiceAndAudio('owner_b');
      newCleanup();
    });

    it('merges transcript segments without duplication and filters prompt echo', () => {
      // Segmented Android chunks + repeated chunk deduplication
      let acc = mergeVoiceTranscriptSegment([], 'Your cab', false);
      expect(acc.combined).toBe('Your cab');
      acc = mergeVoiceTranscriptSegment(acc.committedChunks, 'Your cab is waiting', true);
      expect(acc.committedChunks).toEqual(['Your cab is waiting']);
      expect(acc.combined).toBe('Your cab is waiting');
      // Duplicate trailing result does not repeat
      acc = mergeVoiceTranscriptSegment(acc.committedChunks, 'Your cab is waiting', true);
      expect(acc.combined).toBe('Your cab is waiting');
      // Cumulative recognizer replaces cleanly instead of doubling
      acc = mergeVoiceTranscriptSegment(
        acc.committedChunks,
        'Your cab is waiting on your left',
        true
      );
      expect(acc.combined).toBe('Your cab is waiting on your left');

      const startedAt = 10_000;
      expect(isLikelyAnnouncementEcho('Speak now.', 'Speak now.', startedAt, 0, 10_400)).toBe(true);
      expect(isLikelyAnnouncementEcho('Your cab is here', 'Speak now.', startedAt, 0, 10_400)).toBe(
        false
      );
      expect(isLikelyAnnouncementEcho('Speak now', 'Speak now.', startedAt, 0, 12_000)).toBe(false);
    });

    it('plays Speak now. announcement before opening microphone and respects cancellation mid-prompt', async () => {
      const events: string[] = [];
      mockState.speechCalls.speak.mockImplementation((text: string) => {
        events.push(`speak:${text}`);
      });
      mockState.nativeCalls.start.mockImplementation(() => {
        events.push('mic:start');
      });

      const onFinal = jest.fn();
      const startPromise = startManagedVoiceRecognition({
        ownerId: 'home_flow_test',
        preStartAnnouncement: 'Speak now.',
        continuous: true,
        manualFinalizeOnStop: true,
        postSpeechGuardMs: 0,
        onFinalTranscript: onFinal,
      });

      await waitFor(() => expect(mockState.speechCalls.speak).toHaveBeenCalledWith('Speak now.', expect.any(Object)));
      // Microphone MUST NOT start while announcement is still playing
      expect(mockState.nativeCalls.start).not.toHaveBeenCalled();
      expect(useSpeechStore.getState().micStatus).toBe('preparing');

      await act(async () => {
        (mockState.speechCalls.lastOptions?.onDone as (() => void) | undefined)?.();
      });

      const cleanup = await startPromise;
      expect(events).toEqual(['speak:Speak now.', 'mic:start']);
      expect(useSpeechStore.getState().micStatus).toBe('listening');

      // Cancelling mid-prompt prevents mic from ever starting
      mockState.nativeCalls.start.mockClear();
      mockState.speechCalls.speak.mockClear();
      const cancelPromise = startManagedVoiceRecognition({
        ownerId: 'home_cancel_mid_prompt',
        preStartAnnouncement: 'Speak now.',
        postSpeechGuardMs: 0,
        onFinalTranscript: jest.fn(),
      });
      await waitFor(() => expect(useSpeechStore.getState().micStatus).toBe('preparing'));
      cancelManagedVoiceRecognition('home_cancel_mid_prompt');
      const cleanupCancelled = await cancelPromise;
      expect(mockState.nativeCalls.start).not.toHaveBeenCalled();
      expect(useSpeechStore.getState().micStatus).toBe('idle');

      // speakPromptAndWait returns false when aborted pre-finish
      let aborted = false;
      const p = speakPromptAndWait('Speak now.', {
        postSpeechGuardMs: 0,
        isCancelled: () => aborted,
        registerAbort: (fn) => {
          aborted = true;
          fn();
        },
      });
      expect(await p).toBe(false);

      cleanup();
      cleanupCancelled();
    });
  });

  describe('4. Reusable Accessible Audio Components & UI Workflows', () => {
    it('ListeningIndicator shows Open App Settings on permanent denial and invokes Linking.openSettings', async () => {
      const openSettingsSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValueOnce(undefined);
      mockState.permGranted = false;
      mockState.permCanAskAgain = false;

      const onFinal = jest.fn();
      const { getByLabelText, getByText } = await render(
        <>
          <MicrophoneButton ownerId="widget_test" onFinalTranscript={onFinal} />
          <ListeningIndicator ownerId="widget_test" />
        </>
      );

      await fireEvent.press(getByLabelText('Speak'));

      await waitFor(() => expect(getByText('Open App Settings')).toBeTruthy());
      await fireEvent.press(getByText('Open App Settings'));
      expect(openSettingsSpy).toHaveBeenCalledTimes(1);
    });

    it('SpeakerButton and SpeechPlaybackControls support Play, Pause, Resume, Stop & Replay', async () => {
      const { getByLabelText, getByText } = await render(
        <>
          <SpeakerButton
            speechId="btn_sp_1"
            ownerId="comp_test"
            text="Quick announcement"
            label="Listen"
          />
          <SpeechPlaybackControls
            speechId="ctrl_sp_1"
            ownerId="comp_test"
            text="Detailed spoken walkthrough."
            playLabel="Speak Guide"
          />
        </>
      );

      await fireEvent.press(getByLabelText('Listen'));
      expect(useSpeechStore.getState().speechStatus).toBe('playing');

      await fireEvent.press(getByText('Speak Guide'));
      expect(useSpeechStore.getState().activeSpeechId).toBe('ctrl_sp_1');

      await fireEvent.press(getByLabelText('Pause reading'));
      expect(useSpeechStore.getState().speechStatus).toBe('paused');

      await fireEvent.press(getByLabelText('Restart spoken audio'));
      expect(useSpeechStore.getState().speechStatus).toBe('playing');

      await fireEvent.press(getByLabelText('Stop spoken audio'));
      expect(useSpeechStore.getState().speechStatus).toBe('stopped');
    });

    it('Create screen (TranslatorView) populates dictated text for review WITHOUT auto-vibrating, and auto-speaks for blind mode', async () => {
      const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      usePreferencesStore.getState().applyAccessibilityProfile('blind');

      mockState.understandMock.mockResolvedValueOnce({
        originalMessage: 'Your cab is waiting on your left.',
        analysisSource: 'local_context',
        categoryId: 'transport_delivery',
        categoryLabel: 'Transport & Delivery',
        eventId: 'cab_arrived',
        eventLabel: 'Cab Arrived',
        meaningSummary: 'Your cab is waiting on the left side.',
        userIntent: 'alert',
        eventStatus: 'happening_now',
        certainty: 'confirmed',
        confidenceScore: 0.92,
        confidenceTier: 'high',
        statusBadgeText: 'Auto · 92%',
        requiresConfirmation: false,
        clarificationPrompt: null,
        candidateEvents: [],
        configValues: { direction: 'left', urgency: 'normal' },
        detectedFields: ['direction', 'urgency'],
        userEditedFields: [],
        context: {
          negated: false,
          pastCompleted: false,
          futureScheduled: false,
          hypothetical: false,
          timeReference: { raw: null, label: null },
          secondaryEventHint: null,
        },
        mappedCodebookEvent: 'cab_arrival',
      });

      const { getAllByText, getByLabelText, getByDisplayValue, getByText } = await render(
        <TranslatorView showBack={false} />
      );

      await fireEvent.press(getByLabelText('Speak'));

      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: true,
          results: [{ transcript: 'Your cab is waiting on your left.', confidence: 0.95 }],
        });
      });

      // Speech populates text input strictly without auto-triggering vibration or skipping review
      await waitFor(() =>
        expect(getByDisplayValue('Your cab is waiting on your left.')).toBeTruthy()
      );
      expect(mockState.understandMock).not.toHaveBeenCalled();
      expect(mockState.playHapticsMock).not.toHaveBeenCalled();
      expect(announceSpy).toHaveBeenCalled();

      // User now invokes Understand Message -> blind autoSpeakImportant announces result cleanly
      mockState.speechCalls.speak.mockClear();
      await fireEvent.press(getByText('Understand Message'));
      await waitFor(() => expect(getAllByText('Cab Arrived').length).toBeGreaterThan(0));
      expect(mockState.speechCalls.speak).toHaveBeenCalledWith(
        expect.stringContaining('Cab Arrived'),
        expect.any(Object)
      );

      // MessageDetailsCard speaker button works directly too
      mockState.speechCalls.speak.mockClear();
      await fireEvent.press(getByLabelText('Speak detected message details'));
      expect(mockState.speechCalls.speak).toHaveBeenCalledWith(
        expect.stringContaining('Your cab is waiting on the left side'),
        expect.any(Object)
      );
    });

    it('Home voice flow announces Speak now, renders minimal Cancel / Stop & Translate UI, discards on Cancel, and auto-translates once on Stop & Translate', async () => {
      mockState.understandMock.mockResolvedValue({
        originalMessage: 'Your cab is waiting on your left.',
        analysisSource: 'local_context',
        categoryId: 'transport_delivery',
        categoryLabel: 'Transport & Delivery',
        eventId: 'cab_arrived',
        eventLabel: 'Cab Arrived',
        meaningSummary: 'Your cab is waiting on the left side.',
        userIntent: 'alert',
        eventStatus: 'happening_now',
        certainty: 'confirmed',
        confidenceScore: 0.94,
        confidenceTier: 'high',
        statusBadgeText: 'Auto · 94%',
        requiresConfirmation: false,
        clarificationPrompt: null,
        candidateEvents: [],
        configValues: { direction: 'left', urgency: 'normal', distance: 'near' },
        detectedFields: ['direction', 'urgency', 'distance'],
        userEditedFields: [],
        context: {
          negated: false,
          pastCompleted: false,
          futureScheduled: false,
          hypothetical: false,
          timeReference: { raw: null, label: null },
          secondaryEventHint: null,
        },
        mappedCodebookEvent: 'cab_arrival',
      });

      const home = await render(<HomeScreen />);

      // 1. Tap Voice -> plays "Speak now." while mic is not yet started
      await fireEvent.press(home.getByLabelText('Voice dictation or navigation command'));

      await waitFor(() =>
        expect(mockState.speechCalls.speak).toHaveBeenCalledWith('Speak now.', expect.any(Object))
      );
      expect(mockState.nativeCalls.start).not.toHaveBeenCalled();
      expect(home.getByText('Speak naturally now.')).toBeTruthy();
      expect(home.getByText('Cancel')).toBeTruthy();
      expect(home.getByText('Stop & Translate')).toBeTruthy();
      expect(home.queryByText(/Listening \(Microphone Active\)/i)).toBeNull();
      expect(home.queryByText(/Stop & Apply Speech/i)).toBeNull();

      // Announcement completes -> recognizer starts
      await act(async () => {
        (mockState.speechCalls.lastOptions?.onDone as (() => void) | undefined)?.();
      });
      await waitFor(() => expect(mockState.nativeCalls.start).toHaveBeenCalledTimes(1));

      // Announcement echo is ignored cleanly
      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: false,
          results: [{ transcript: 'Speak now', confidence: 0.8 }],
        });
      });
      expect(home.queryByDisplayValue('Speak now')).toBeNull();

      // Captured live text streams into Home message input field
      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: false,
          results: [{ transcript: 'Wrong draft phrase', confidence: 0.9 }],
        });
      });
      expect(home.getByDisplayValue('Wrong draft phrase')).toBeTruthy();

      // Cancel discards captured text without translating
      await fireEvent.press(home.getByLabelText('Cancel voice input'));
      expect(mockState.understandMock).not.toHaveBeenCalled();
      expect(mockState.router.push).not.toHaveBeenCalled();
      expect(home.queryByDisplayValue('Wrong draft phrase')).toBeNull();
      expect(home.queryByText('Speak naturally now.')).toBeNull();

      // 2. Second session: speak -> Stop & Translate -> finalizes and translates once
      mockState.nativeCalls.start.mockClear();
      mockState.speechCalls.speak.mockClear();
      await fireEvent.press(home.getByLabelText('Voice dictation or navigation command'));
      await waitFor(() =>
        expect(mockState.speechCalls.speak).toHaveBeenCalledWith('Speak now.', expect.any(Object))
      );
      await act(async () => {
        (mockState.speechCalls.lastOptions?.onDone as (() => void) | undefined)?.();
      });
      await waitFor(() => expect(mockState.nativeCalls.start).toHaveBeenCalledTimes(1));

      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: false,
          results: [{ transcript: 'Your cab is waiting', confidence: 0.9 }],
        });
      });
      expect(home.getByDisplayValue('Your cab is waiting')).toBeTruthy();
      expect(mockState.understandMock).not.toHaveBeenCalled();

      // Tap Stop & Translate -> stops mic and finalizes trailing text cleanly -> translates once
      await fireEvent.press(home.getByLabelText('Stop & Translate'));
      expect(mockState.nativeCalls.stop).toHaveBeenCalled();

      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: true,
          results: [{ transcript: 'Your cab is waiting on your left.', confidence: 0.94 }],
        });
      });

      await waitFor(() =>
        expect(mockState.understandMock).toHaveBeenCalledWith(
          'Your cab is waiting on your left.',
          expect.any(Object)
        )
      );
      expect(mockState.understandMock).toHaveBeenCalledTimes(1);
      expect(home.getByDisplayValue('Your cab is waiting on your left.')).toBeTruthy();
      expect(useTranslatorStore.getState().messageInput).toBe('Your cab is waiting on your left.');
      expect(useTranslatorStore.getState().generatedPattern?.playable).toBe(true);
      await waitFor(() => expect(mockState.router.push).toHaveBeenCalledWith('/translator/result'));

      // 3. Tapping Stop & Translate mid-announcement (no speech) handles empty speech without translating
      mockState.understandMock.mockClear();
      mockState.router.push.mockClear();
      mockState.nativeCalls.start.mockClear();
      await fireEvent.press(home.getByLabelText('Voice dictation or navigation command'));
      await waitFor(() => expect(useSpeechStore.getState().micStatus).toBe('preparing'));
      await fireEvent.press(home.getByLabelText('Stop & Translate'));
      expect(mockState.understandMock).not.toHaveBeenCalled();
      expect(mockState.router.push).not.toHaveBeenCalled();
      expect(home.getByText(/No speech was detected/i)).toBeTruthy();
      await fireEvent.press(home.getByLabelText('Dismiss microphone notice'));

      // 4. Uncertain spoken message routes to Create review without generating misleading vibration
      mockState.understandMock.mockResolvedValueOnce({
        originalMessage: 'How are you',
        analysisSource: 'local_context',
        categoryId: 'general',
        categoryLabel: 'Needs Context',
        eventId: 'unknown',
        eventLabel: 'Needs Confirmation',
        meaningSummary: 'Clarify what tactile meaning you want.',
        userIntent: 'unknown',
        eventStatus: 'unknown',
        certainty: 'uncertain',
        confidenceScore: 0.3,
        confidenceTier: 'unknown',
        statusBadgeText: 'Needs Confirmation',
        calibratedConfidence: null,
        requiresConfirmation: true,
        clarificationPrompt: 'Select an event type before creating a pattern.',
        candidateEvents: [],
        configValues: { urgency: 'normal' },
        detectedFields: [],
        userEditedFields: [],
        context: {
          negated: false,
          pastCompleted: false,
          futureScheduled: false,
          hypothetical: false,
          timeReference: { raw: null, label: null },
          secondaryEventHint: null,
        },
        mappedCodebookEvent: 'unknown',
      });

      await fireEvent.press(home.getByLabelText('Voice dictation or navigation command'));
      await waitFor(() => expect(useSpeechStore.getState().micStatus).toBe('preparing'));
      await act(async () => {
        (mockState.speechCalls.lastOptions?.onDone as (() => void) | undefined)?.();
      });
      await waitFor(() => expect(useSpeechStore.getState().micStatus).toBe('listening'));
      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: false,
          results: [{ transcript: 'How are you', confidence: 0.9 }],
        });
      });
      await fireEvent.press(home.getByLabelText('Stop & Translate'));
      await waitFor(() =>
        expect(mockState.understandMock).toHaveBeenCalledWith('How are you', expect.any(Object))
      );
      expect(useTranslatorStore.getState().generatedPattern?.playable).toBeFalsy();
      await waitFor(() => expect(mockState.router.push).toHaveBeenCalledWith('/translator'));
    });

    it('Home, Learn, LessonDetail, QuizSession, History, Result & Settings integrate audio & voice safely', async () => {
      // 1. Home screen allows summary speaker without breaking manual Translate Message flow
      const home = await render(<HomeScreen />);
      await fireEvent.press(home.getByLabelText('Listen to Home summary'));
      expect(mockState.speechCalls.speak).toHaveBeenCalledWith(
        expect.stringContaining('Convert Message to Touch'),
        expect.any(Object)
      );

      await fireEvent.changeText(
        home.getByLabelText('Message to translate into a haptic pattern'),
        'Turn left ahead.'
      );
      await fireEvent.press(home.getByLabelText('Translate Message'));
      expect(useTranslatorStore.getState().messageInput).toBe('Turn left ahead.');
      expect(mockState.router.push).toHaveBeenCalledWith('/translator');

      // 2. Learn screen voice command & summary speaker
      const learn = await render(<LearnScreen />);
      await fireEvent.press(learn.getByLabelText('Speak learning progress and recommended next lesson'));
      await fireEvent.press(learn.getByText('Voice Command'));
      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: true,
          results: [{ transcript: 'Advanced', confidence: 0.91 }],
        });
      });
      expect(usePreferencesStore.getState().preferredDifficulty).toBe('advanced');

      // 3. LessonDetail uses SpeechPlaybackControls & option voice selection
      const lesson = await render(<LessonDetailScreen />);
      await fireEvent.press(lesson.getByLabelText('Read practice check question and choices aloud'));
      expect(mockState.speechCalls.speak).toHaveBeenCalledWith(
        expect.stringContaining('Option 1:'),
        expect.any(Object)
      );

      await fireEvent.press(lesson.getByLabelText('Voice command for lesson exercise'));
      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: true,
          results: [{ transcript: 'Play pattern', confidence: 0.9 }],
        });
      });
      expect(mockState.playHapticsMock).toHaveBeenCalled();
      await act(async () => {
        lesson.unmount();
      });

      // 4. QuizSession allows Blind Voice Option Selection & Read Question
      useLearningStore.getState().startNewSession('intermediate', 3);
      const quiz = await render(<QuizSessionScreen />);
      await fireEvent.press(quiz.getByLabelText('Voice command for quiz question'));
      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: true,
          results: [{ transcript: 'Select option 1', confidence: 0.88 }],
        });
      });
      await waitFor(() => expect(quiz.getByText(/Selected Option 1:/)).toBeTruthy());
      await act(async () => {
        quiz.unmount();
      });

      // 5. History reads entry & blocks destructive voice delete
      const hist = await render(<HistoryScreen />);
      await fireEvent.press(
        hist.getByLabelText('Speak history item: Your cab is waiting on your left.')
      );
      expect(mockState.speechCalls.speak).toHaveBeenCalledWith(
        expect.stringContaining('Your cab is waiting on your left'),
        expect.any(Object)
      );

      await fireEvent.press(hist.getByLabelText('Voice search or command in history'));
      await act(async () => {
        emitSpeechEvent('result', {
          isFinal: true,
          results: [{ transcript: 'Delete all history', confidence: 0.9 }],
        });
      });
      expect(mockState.deleteHistoryMock).not.toHaveBeenCalled();
      expect(mockState.clearHistoryMock).not.toHaveBeenCalled();
      await waitFor(() => expect(hist.getByText(/blocked for safety/i)).toBeTruthy());

      // 6. Settings configures Deaf / Blind presets, speech rates, Repeat Last, and Permission Check
      usePreferencesStore.setState({ speechRate: 1.0, speechLanguage: 'en-US' });
      const settings = await render(<SettingsView showBack={false} />);
      await fireEvent.press(settings.getByLabelText('Speech speed Fast'));
      await fireEvent.press(settings.getByLabelText('Language English (UK)'));
      expect(usePreferencesStore.getState().speechRate).toBe(1.25);
      expect(usePreferencesStore.getState().speechLanguage).toBe('en-GB');

      await fireEvent.press(settings.getByLabelText('Repeat Last'));
      expect(mockState.speechCalls.lastOptions?.language).toBe('en-GB');
      expect(mockState.speechCalls.lastOptions?.rate).toBe(1.25);

      await fireEvent.press(settings.getByLabelText('Check Microphone Permission'));
      await waitFor(() =>
        expect(settings.getByText(/Microphone permission granted/i)).toBeTruthy()
      );

      // 7. Result screen speaks pattern identity and pulse sequence aloud
      useTranslatorStore.getState().setGeneratedPattern(
        {
          patternId: 'cab_left',
          name: 'Cab On Left',
          category: 'Navigation',
          description: 'Cab waiting on your left.',
          pulseSequenceText: 'Short · Pause · Long',
          totalDurationMs: 650,
          codebookVersion: 'v1',
          playable: true,
          semantic: {
            eventType: 'cab_arrival',
            direction: 'left',
            urgency: 'normal',
            distance: 'near',
          },
          segments: [{ type: 'pulse', durationMs: 120, amplitude: 180 }],
        },
        'Your cab is on your left.'
      );
      const resultView = await render(<HapticResultScreen />);
      await fireEvent.press(
        resultView.getByLabelText('Speak haptic pattern description and pulse rhythm')
      );
      expect(mockState.speechCalls.speak).toHaveBeenCalledWith(
        expect.stringContaining('Cab On Left'),
        expect.any(Object)
      );
    });

    it('builds honest capability report across blind/deaf/runtime conditions & handles openSettings failure', async () => {
      const report = buildInclusiveCapabilityReport({
        capabilities: {
          platform: 'android',
          hasVibrator: true,
          hasAmplitudeControl: false,
          supportsWaveform: true,
          sdkInt: 34,
          nativeModuleAvailable: true,
        },
        voiceAvailability: {
          supported: false,
          onDeviceSupported: false,
          voiceInputEnabled: true,
          platformLimitationNote: 'note',
        },
        screenReaderActive: true,
      });

      expect(report.tactileReady).toBe(true);
      expect(report.amplitudeReady).toBe(false);
      expect(report.voiceInputReady).toBe(false);
      expect(report.honestHardwareNotes.some((n) => n.includes('rhythm'))).toBe(true);
      expect(report.honestHardwareNotes.some((n) => n.includes('development build or APK'))).toBe(
        true
      );
      expect(report.honestHardwareNotes.some((n) => n.includes('single-motor'))).toBe(true);

      jest.spyOn(Linking, 'openSettings').mockRejectedValueOnce(new Error('No settings app'));
      expect(await openSystemAccessibilityOrAppSettings()).toBe(false);
    });

    it('falls back from en-IN to en-US without forcing offline-only STT when regional pack is unavailable', async () => {
      usePreferencesStore.setState({ speechLanguage: 'auto', speechFeedbackEnabled: true });
      const onFinalTranscript = jest.fn();

      const cleanup = await startManagedVoiceRecognition({
        ownerId: 'stt_fallback_test',
        continuous: true,
        manualFinalizeOnStop: true,
        onFinalTranscript,
      });

      expect(mockState.nativeCalls.start).toHaveBeenCalledWith(
        expect.objectContaining({
          lang: 'en-IN',
          requiresOnDeviceRecognition: false,
        })
      );

      // Simulate missing en-IN pack followed by immediate teardown end event
      await act(async () => {
        emitSpeechEvent('error', {
          error: 'language-not-supported',
          message: 'Language en-IN not installed',
        });
        emitSpeechEvent('end', null);
      });

      expect(mockState.nativeCalls.start).toHaveBeenLastCalledWith(
        expect.objectContaining({
          lang: 'en-US',
          requiresOnDeviceRecognition: false,
        })
      );
      expect(useSpeechStore.getState().micStatus).toBe('listening');

      await act(async () => {
        emitSpeechEvent('start', null);
        emitSpeechEvent('result', {
          isFinal: false,
          results: [{ transcript: 'how are you', confidence: 0.9 }],
        });
      });

      await act(async () => {
        stopManagedVoiceRecognition('stt_fallback_test');
        emitSpeechEvent('result', {
          isFinal: true,
          results: [{ transcript: 'how are you', confidence: 0.95 }],
        });
      });

      expect(onFinalTranscript).toHaveBeenCalledWith('how are you', 0.95);
      cleanup();
    });
  });
});
