import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { EmptyState } from '@/components/feedback/FeedbackStates';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { ProgressBar, QuizOption, Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { announceAccessibilityMessage } from '@/features/accessibility/accessibilityService';
import {
  ListeningIndicator,
  MicrophoneButton,
  SpeechPlaybackControls,
} from '@/features/accessibility/components/AudioAccessibilityControls';
import {
  DIRECTION_LABELS,
  EVENT_METADATA,
  URGENCY_LABELS,
} from '@/features/haptics/codebook/v1';
import { PulseTimeline } from '@/features/haptics/components/PulseTimeline';
import {
  playHapticSegments,
  stopPlayback,
} from '@/features/haptics/playback/coordinator';
import {
  computeSessionMetrics,
  evaluateAdvancedAnswer,
  evaluateIntermediateAnswer,
} from '@/features/learning/engine';
import { parseSessionVoiceCommand } from '@/features/voice/voiceCommands';
import { useLearningStats, useSaveLearningSessionMutation } from '@/hooks/useDataQueries';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { ValidatedLearningAnswer } from '@/schemas/learning';
import { speakAccessible, stopAllVoiceAndAudio, stopSpeech } from '@/services/voice/speechService';
import { useLearningStore } from '@/store/learningStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { Colors } from '@/theme/tokens';
import { Direction, EventType, Urgency } from '@/types/haptics';
import { generateUuid } from '@/utils/uuid';

const ADVANCED_EVENTS: EventType[] = [
  'navigation',
  'warning',
  'cab_arrival',
  'delivery_arrival',
  'notification',
  'success',
  'task_complete',
];
const ADVANCED_DIRECTIONS: Direction[] = ['left', 'right', 'forward', 'backward', 'none'];
const ADVANCED_URGENCIES: Urgency[] = ['low', 'normal', 'high', 'critical'];

export default function QuizSessionScreen() {
  const playbackOwnerId = usePlaybackLifecycle('screen_quiz_session');
  const router = useRouter();

  const {
    difficulty,
    sessionLabel,
    questions,
    currentIndex,
    questionStartTimeMs,
    questionPlayStartedAtMs,
    sessionStartTimeMs,
    answers,
    currentFeedback,
    markQuestionPlayed,
    submitAnswer,
    advanceQuestion,
    completeSession,
  } = useLearningStore();

  const { sessions: previousSessions } = useLearningStats();
  const saveSessionMutation = useSaveLearningSessionMutation();

  const playbackStatus = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);
  const lastOutcomePatternId = usePlaybackStore((s) => s.lastOutcomePatternId);
  const activeSegmentIndex = usePlaybackStore((s) => s.activeSegmentIndex);
  const statusMessage = usePlaybackStore((s) => s.statusMessage);
  const autoSpeakImportant = usePreferencesStore((s) => s.autoSpeakImportant);
  const speechFeedbackEnabled = usePreferencesStore((s) => s.speechFeedbackEnabled);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const playInFlightRef = useRef(false);

  useEffect(() => {
    return () => {
      void stopAllVoiceAndAudio(playbackOwnerId);
      void stopAllVoiceAndAudio('screen_quiz_session_voice');
    };
  }, [playbackOwnerId]);

  const [formState, setFormState] = useState<{
    qId: string | null;
    selectedOption: string | null;
    hasPlayedCurrent: boolean;
    advEvent: EventType;
    advDir: Direction;
    advUrgency: Urgency;
  }>({
    qId: null,
    selectedOption: null,
    hasPlayedCurrent: false,
    advEvent: 'navigation',
    advDir: 'none',
    advUrgency: 'normal',
  });
  const [saveError, setSaveError] = useState<string | null>(null);

  const question = questions[currentIndex];
  const currentQId = question?.questionId ?? null;
  const isCurrentState = currentQId !== null && formState.qId === currentQId;
  const selectedOption = isCurrentState ? formState.selectedOption : null;
  const hasPlayedCurrent = isCurrentState ? formState.hasPlayedCurrent : false;
  const advEvent = isCurrentState ? formState.advEvent : 'navigation';
  const advDir = isCurrentState ? formState.advDir : 'none';
  const advUrgency = isCurrentState ? formState.advUrgency : 'normal';

  const patchQuestionForm = (
    patch: Partial<{
      selectedOption: string | null;
      hasPlayedCurrent: boolean;
      advEvent: EventType;
      advDir: Direction;
      advUrgency: Urgency;
    }>
  ) => {
    if (!currentQId) return;
    setFormState((prev) => ({
      qId: currentQId,
      selectedOption: prev.qId === currentQId ? prev.selectedOption : null,
      hasPlayedCurrent: prev.qId === currentQId ? prev.hasPlayedCurrent : false,
      advEvent: prev.qId === currentQId ? prev.advEvent : 'navigation',
      advDir: prev.qId === currentQId ? prev.advDir : 'none',
      advUrgency: prev.qId === currentQId ? prev.advUrgency : 'normal',
      ...patch,
    }));
  };

  if (!question) {
    return (
      <ScreenContainer>
        <AppHeader title="Learning Session" showBack />
        <View className="px-section pt-lg">
          <EmptyState
            icon="school"
            title="No active lesson or quiz"
            description="Choose a practice quiz or adaptive drill on the Practice tab to begin."
            actionLabel="Go to Practice"
            onAction={() => router.replace('/(tabs)/practice')}
          />
        </View>
      </ScreenContainer>
    );
  }

  const isThisPlaying =
    playbackStatus === 'playing' && activePatternId === question.pattern.id;
  const isAnswered = currentFeedback !== null;
  const scoreCount = answers.filter((a) => a.isCorrect).length;
  const progressPct = Math.round(((currentIndex + (isAnswered ? 1 : 0)) / questions.length) * 100);

  const handlePlayPattern = async (slow = false) => {
    if (playInFlightRef.current) return;
    const livePlayback = usePlaybackStore.getState();
    const currentlyPlayingThis =
      (livePlayback.status === 'playing' || livePlayback.status === 'validating') &&
      livePlayback.activePatternId === question.pattern.id;
    if (currentlyPlayingThis && !slow) {
      stopPlayback('stopped', { ownerId: playbackOwnerId });
      return;
    }
    playInFlightRef.current = true;
    try {
      patchQuestionForm({ hasPlayedCurrent: true });
      markQuestionPlayed();
      await playHapticSegments(question.pattern.id, question.pattern.segments, {
        source: 'learning',
        speed: slow ? 'slow' : 'normal',
        ownerId: playbackOwnerId,
      });
    } finally {
      playInFlightRef.current = false;
    }
  };

  const handleSubmitBeginnerPracticed = () => {
    if (isAnswered) return;
    const baselineMs = questionPlayStartedAtMs ?? questionStartTimeMs;
    const responseTimeMs = Math.max(0, Date.now() - baselineMs);
    const answerRecord: ValidatedLearningAnswer = {
      questionId: question.questionId,
      patternId: question.pattern.id,
      category: question.pattern.category,
      selectedAnswer: question.pattern.name,
      correctAnswer: question.pattern.name,
      isCorrect: true,
      responseTimeMs,
    };
    submitAnswer(answerRecord, {
      isCorrect: true,
      selectedLabel: question.pattern.name,
      correctLabel: question.pattern.name,
      explanation: `${question.pattern.meaning} (${question.pattern.pulseSequenceText})`,
    });
  };

  const handleSubmitIntermediate = () => {
    if (!selectedOption || isAnswered) return;
    const evalRes = evaluateIntermediateAnswer(question, selectedOption);
    const baselineMs = questionPlayStartedAtMs ?? questionStartTimeMs;
    const responseTimeMs = Math.max(0, Date.now() - baselineMs);

    submitAnswer(
      {
        questionId: question.questionId,
        patternId: question.pattern.id,
        category: question.pattern.category,
        selectedAnswer: evalRes.selectedLabel,
        correctAnswer: evalRes.correctLabel,
        isCorrect: evalRes.isCorrect,
        responseTimeMs,
      },
      evalRes
    );
    const spoken = evalRes.isCorrect
      ? `Correct: ${evalRes.correctLabel}. ${evalRes.explanation}`
      : `Incorrect: that was ${evalRes.correctLabel}. ${evalRes.explanation}`;
    AccessibilityInfo.announceForAccessibility?.(spoken);
    if (speechFeedbackEnabled || autoSpeakImportant) {
      void speakAccessible(spoken, {
        id: `quiz_feedback_${question.questionId}`,
        ownerId: playbackOwnerId,
        force: autoSpeakImportant,
      });
    }
  };

  const handleSubmitAdvanced = () => {
    if (isAnswered) return;
    const evalRes = evaluateAdvancedAnswer(question, {
      eventType: advEvent,
      direction: advDir,
      urgency: advUrgency,
    });
    const baselineMs = questionPlayStartedAtMs ?? questionStartTimeMs;
    const responseTimeMs = Math.max(0, Date.now() - baselineMs);

    submitAnswer(
      {
        questionId: question.questionId,
        patternId: question.pattern.id,
        category: question.pattern.category,
        selectedAnswer: evalRes.selectedLabel,
        correctAnswer: evalRes.correctLabel,
        isCorrect: evalRes.isCorrect,
        responseTimeMs,
      },
      evalRes
    );
    const spoken = evalRes.isCorrect
      ? `Correct: ${evalRes.correctLabel}. ${evalRes.explanation}`
      : `Incorrect: that was ${evalRes.correctLabel}. ${evalRes.explanation}`;
    AccessibilityInfo.announceForAccessibility?.(spoken);
    if (speechFeedbackEnabled || autoSpeakImportant) {
      void speakAccessible(spoken, {
        id: `quiz_feedback_${question.questionId}`,
        ownerId: playbackOwnerId,
        force: autoSpeakImportant,
      });
    }
  };

  const handleNextOrFinish = async () => {
    if (saveSessionMutation.isPending) return;
    setSaveError(null);
    setVoiceNotice(null);
    stopPlayback('idle', { ownerId: playbackOwnerId });
    void stopAllVoiceAndAudio(playbackOwnerId);
    void stopAllVoiceAndAudio('screen_quiz_session_voice');
    const advanced = advanceQuestion();
    if (advanced) return;

    const sessionId = generateUuid();
    const durationSeconds = Math.max(1, Math.round((Date.now() - sessionStartTimeMs) / 1000));
    const metrics = computeSessionMetrics(answers, previousSessions);

    try {
      await saveSessionMutation.mutateAsync({
        id: sessionId,
        difficulty,
        totalQuestions: metrics.totalQuestions,
        correctAnswers: metrics.correctAnswers,
        incorrectAnswers: metrics.incorrectAnswers,
        accuracy: metrics.accuracy,
        durationSeconds,
        answers,
      });

      completeSession(sessionId, metrics);
      router.replace('/quiz/results');
    } catch {
      setSaveError("We couldn't save your quiz results right now. Please tap below to try again.");
    }
  };

  const quizSpeechScript =
    difficulty === 'beginner'
      ? `${question.pattern.name}. ${question.pattern.category}. ${question.pattern.meaning}. Pulse sequence: ${question.pattern.pulseSequenceText}.`
      : difficulty === 'intermediate'
        ? `Question ${currentIndex + 1} of ${questions.length}. Feel the unknown tactile pattern and identify its meaning. ${question.options
            .map((opt, idx) => `Option ${idx + 1}: ${opt}`)
            .join('. ')}`
        : `Decoding Question ${currentIndex + 1} of ${questions.length}. Feel the unknown tactile pattern, then select the event type, direction, and urgency.`;

  const handleQuizVoiceCommand = (transcript: string) => {
    const cmd = parseSessionVoiceCommand(transcript);
    setVoiceNotice(null);
    switch (cmd.type) {
      case 'play_pattern':
        void handlePlayPattern(false);
        break;
      case 'repeat_slower':
        void handlePlayPattern(true);
        break;
      case 'repeat_question':
        void speakAccessible(quizSpeechScript, {
          id: `quiz_q_${question.questionId}`,
          ownerId: playbackOwnerId,
          force: true,
        });
        break;
      case 'select_option':
        if (difficulty === 'intermediate' && !isAnswered) {
          const picked = question.options[cmd.index];
          if (picked) {
            patchQuestionForm({ selectedOption: picked });
            const msg = `Selected Option ${cmd.index + 1}: ${picked}. Review or tap Submit Answer.`;
            setVoiceNotice(msg);
            announceAccessibilityMessage(msg);
          } else {
            setVoiceNotice(`Option ${cmd.index + 1} is not available here.`);
          }
        } else {
          setVoiceNotice('Voice option numbers work for unanswered multiple-choice quiz questions.');
        }
        break;
      case 'next':
        if (isAnswered) {
          void handleNextOrFinish();
        } else if (difficulty === 'beginner') {
          handleSubmitBeginnerPracticed();
        } else {
          setVoiceNotice('Submit an answer before moving to the next question.');
        }
        break;
      case 'previous':
        setVoiceNotice('Quizzes advance step by step. Use Back to return to Learn.');
        break;
      case 'go_back':
        stopPlayback('idle', { ownerId: playbackOwnerId });
        void stopAllVoiceAndAudio(playbackOwnerId);
        void stopAllVoiceAndAudio('screen_quiz_session_voice');
        router.back();
        break;
      case 'stop':
        stopPlayback('stopped', { ownerId: playbackOwnerId });
        void stopSpeech({ ownerId: playbackOwnerId });
        break;
      case 'unsupported':
        setVoiceNotice(cmd.reason);
        announceAccessibilityMessage(cmd.reason);
        break;
    }
  };

  return (
    <ScreenContainer bottomInsetPad={40}>
      <AppHeader
        title={sessionLabel}
        showBack
        onBack={() => {
          stopPlayback('idle', { ownerId: playbackOwnerId });
          void stopAllVoiceAndAudio(playbackOwnerId);
          void stopAllVoiceAndAudio('screen_quiz_session_voice');
          router.back();
        }}
        badgeText={`${currentIndex + 1} / ${questions.length}`}
        badgeTone="mint"
      />

      <View className="px-section gap-standard">
        <ProgressBar
          progress={progressPct}
          accessibilityLabel={`Session progress ${progressPct}%`}
        />

        <View className="bg-pure-white border border-border rounded-md p-section gap-standard">
          <View className="flex-row items-center justify-between gap-sm">
            <Text
              className="font-label-bold text-label-md text-primary"
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {difficulty === 'beginner' ? 'Lesson' : 'Question'} {currentIndex + 1} of{' '}
              {questions.length}
            </Text>
            <View className="flex-row items-center gap-minimal">
              <MicrophoneButton
                ownerId="screen_quiz_session_voice"
                label="Voice"
                compact
                accessibilityLabel="Voice command for quiz question"
                onFinalTranscript={handleQuizVoiceCommand}
              />
              <View className="px-compact py-minimal rounded-full bg-pale-mint">
                <Text
                  className="font-label text-label-sm text-on-surface"
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  Score: {scoreCount} / {answers.length}
                </Text>
              </View>
            </View>
          </View>

          <ListeningIndicator ownerId="screen_quiz_session_voice" />
          {voiceNotice ? <Toast message={voiceNotice} tone="info" /> : null}

          <SpeechPlaybackControls
            speechId={`quiz_q_${question.questionId}`}
            ownerId={playbackOwnerId}
            text={quizSpeechScript}
            playLabel={difficulty === 'beginner' ? 'Speak Pattern' : 'Read Question'}
          />

          {difficulty === 'beginner' ? (
            <>
              <View className="gap-minimal">
                <Text className="font-label text-label-sm text-primary">
                  {question.pattern.category}
                </Text>
                <Text className="font-headline text-headline-lg text-on-surface">
                  {question.pattern.name}
                </Text>
                <Text className="font-body text-body-md text-on-surface-variant">
                  {question.pattern.meaning}
                </Text>
              </View>

              <PulseTimeline
                segments={question.pattern.segments}
                activeSegmentIndex={isThisPlaying ? activeSegmentIndex : null}
              />

              <View className="bg-pale-mint rounded-sm px-standard py-compact">
                <Text className="font-body text-body-sm text-on-surface">
                  Sequence: {question.pattern.pulseSequenceText}
                </Text>
              </View>

              <SecondaryButton
                label={isThisPlaying ? 'Stop Pattern' : hasPlayedCurrent ? 'Replay Pattern' : 'Play Pattern'}
                icon={isThisPlaying ? 'stop' : 'vibration'}
                tone="mint"
                onPress={() => void handlePlayPattern(false)}
              />

              <SecondaryButton
                label="Repeat Slower"
                icon="slow-motion-video"
                compact
                onPress={() => void handlePlayPattern(true)}
              />

              {!isAnswered ? (
                <PrimaryButton
                  label="Mark Practiced"
                  icon="check"
                  onPress={handleSubmitBeginnerPracticed}
                />
              ) : null}
            </>
          ) : (
            <>
              {/* Blind Pattern Playback Box — Meaning strictly hidden before submit */}
              <View className="bg-pale-mint border border-border rounded-input p-section items-center gap-compact">
                <PrimaryButton
                  label={
                    isThisPlaying
                      ? 'Stop Pattern'
                      : hasPlayedCurrent
                        ? 'Replay Unknown Pattern'
                        : 'Play Unknown Pattern'
                  }
                  icon={isThisPlaying ? 'stop' : 'vibration'}
                  onPress={() => void handlePlayPattern(false)}
                />
                <SecondaryButton
                  label="Feel Slower (0.75x)"
                  icon="slow-motion-video"
                  tone="mint"
                  compact
                  onPress={() => void handlePlayPattern(true)}
                />
                <Text className="font-body text-body-sm text-on-surface-variant text-center">
                  {hasPlayedCurrent
                    ? 'Pattern played! Choose the matching meaning below before submitting.'
                    : 'Tap to feel the tactile sequence, then select its meaning below.'}
                </Text>
              </View>

              {statusMessage &&
              (activePatternId === question.pattern.id ||
                lastOutcomePatternId === question.pattern.id) ? (
                <Toast
                  message={statusMessage}
                  tone={playbackStatus === 'unsupported' || playbackStatus === 'error' ? 'warning' : 'info'}
                />
              ) : null}

              <Text className="font-headline text-headline-sm text-on-surface">
                {difficulty === 'intermediate'
                  ? 'What did you just feel?'
                  : 'Pick what kind of signal this was:'}
              </Text>

              {difficulty === 'intermediate' ? (
                <View className="gap-sm">
                  {question.options.map((option) => {
                    let optState: 'idle' | 'selected' | 'correct' | 'incorrect' = 'idle';
                    if (isAnswered) {
                      if (option === question.correctAnswer) optState = 'correct';
                      else if (option === selectedOption) optState = 'incorrect';
                    } else if (option === selectedOption) {
                      optState = 'selected';
                    }
                    return (
                      <QuizOption
                        key={option}
                        label={option}
                        state={optState}
                        disabled={isAnswered}
                        onPress={() => patchQuestionForm({ selectedOption: option })}
                      />
                    );
                  })}

                  {!isAnswered ? (
                    <View className="pt-sm">
                      <PrimaryButton
                        label="Submit Answer"
                        icon="check"
                        disabled={!selectedOption}
                        onPress={handleSubmitIntermediate}
                      />
                    </View>
                  ) : null}
                </View>
              ) : (
                <View className="gap-compact">
                  <View className="gap-minimal">
                    <Text className="font-label text-label-sm text-on-surface-variant">
                      Event Type
                    </Text>
                    <View className="flex-row flex-wrap gap-sm">
                      {ADVANCED_EVENTS.map((ev) => {
                        const active = advEvent === ev;
                        return (
                          <Pressable
                            key={ev}
                            disabled={isAnswered}
                            onPress={() => patchQuestionForm({ advEvent: ev })}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active, disabled: isAnswered }}
                            className={`min-h-11 px-compact py-sm rounded-full border justify-center ${
                              active
                                ? 'bg-primary border-primary'
                                : 'bg-pure-white border-border'
                            }`}
                          >
                            <Text
                              className={`font-label text-label-sm ${
                                active ? 'text-on-primary' : 'text-on-surface-variant'
                              }`}
                            >
                              {EVENT_METADATA[ev].label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View className="gap-minimal">
                    <Text className="font-label text-label-sm text-on-surface-variant">
                      Direction
                    </Text>
                    <View className="flex-row flex-wrap gap-sm">
                      {ADVANCED_DIRECTIONS.map((d) => {
                        const active = advDir === d;
                        return (
                          <Pressable
                            key={d}
                            disabled={isAnswered}
                            onPress={() => patchQuestionForm({ advDir: d })}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active, disabled: isAnswered }}
                            className={`min-h-11 px-compact py-sm rounded-full border justify-center ${
                              active
                                ? 'bg-primary border-primary'
                                : 'bg-pure-white border-border'
                            }`}
                          >
                            <Text
                              className={`font-label text-label-sm ${
                                active ? 'text-on-primary' : 'text-on-surface-variant'
                              }`}
                            >
                              {DIRECTION_LABELS[d]}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View className="gap-minimal">
                    <Text className="font-label text-label-sm text-on-surface-variant">
                      Urgency
                    </Text>
                    <View className="flex-row flex-wrap gap-sm">
                      {ADVANCED_URGENCIES.map((u) => {
                        const active = advUrgency === u;
                        return (
                          <Pressable
                            key={u}
                            disabled={isAnswered}
                            onPress={() => patchQuestionForm({ advUrgency: u })}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active, disabled: isAnswered }}
                            className={`min-h-11 px-compact py-sm rounded-full border justify-center ${
                              active
                                ? 'bg-primary border-primary'
                                : 'bg-pure-white border-border'
                            }`}
                          >
                            <Text
                              className={`font-label text-label-sm ${
                                active ? 'text-on-primary' : 'text-on-surface-variant'
                              }`}
                            >
                              {URGENCY_LABELS[u]}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {!isAnswered ? (
                    <View className="pt-sm">
                      <PrimaryButton
                        label="Submit Answer"
                        icon="check"
                        onPress={handleSubmitAdvanced}
                      />
                    </View>
                  ) : null}
                </View>
              )}
            </>
          )}

          {/* Immediate Feedback Panel (only after submission) */}
          {currentFeedback ? (
            <View
              className={`rounded-input p-standard border gap-sm ${
                currentFeedback.isCorrect
                  ? 'bg-soft-mint border-primary'
                  : 'bg-soft-sky border-error'
              }`}
              accessibilityLiveRegion="polite"
            >
              <View className="flex-row items-center gap-sm">
                <MaterialIcons
                  name={currentFeedback.isCorrect ? 'check-circle' : 'info-outline'}
                  size={20}
                  color={currentFeedback.isCorrect ? Colors.primary : Colors.error}
                />
                <Text className="font-label-bold text-label-lg text-on-surface flex-1">
                  {currentFeedback.isCorrect
                    ? `Correct — ${currentFeedback.correctLabel}`
                    : `Not quite — That was ${currentFeedback.correctLabel}`}
                </Text>
              </View>
              <Text className="font-body text-body-sm text-on-surface-variant">
                {currentFeedback.explanation}
              </Text>
              {saveError ? <Toast message={saveError} tone="error" /> : null}
              <PrimaryButton
                label={
                  currentIndex + 1 >= questions.length ? 'Finish & View Results' : 'Next Question'
                }
                icon="arrow-forward"
                loading={saveSessionMutation.isPending}
                onPress={handleNextOrFinish}
              />
            </View>
          ) : null}
        </View>
      </View>
    </ScreenContainer>
  );
}
