import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton, SectionHeader } from '@/components/ui/Buttons';
import { ProgressBar, Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { OFFICIAL_PATTERNS } from '@/constants/patterns';
import { announceAccessibilityMessage } from '@/features/accessibility/accessibilityService';
import {
  ListeningIndicator,
  MicrophoneButton,
  SpeakerButton,
} from '@/features/accessibility/components/AudioAccessibilityControls';
import {
  computeCurriculumOverview,
  HAPTIC_CURRICULUM_LEVELS,
} from '@/features/learning/curriculum';
import { parseLearnVoiceCommand } from '@/features/voice/voiceCommands';
import { useLearningStats, useLessonProgress } from '@/hooks/useDataQueries';
import { LearningDifficulty } from '@/schemas/learning';
import { stopAllVoiceAndAudio, stopSpeech } from '@/services/voice/speechService';
import { useLearningStore } from '@/store/learningStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { Colors } from '@/theme/tokens';
import { formatRelativeTimestamp } from '@/utils/date';

const DIFFICULTY_META: Record<
  LearningDifficulty,
  { label: string; title: string; summary: string; questionCount: number }
> = {
  beginner: {
    label: 'Beginner',
    title: 'Guided Vocabulary Study',
    summary:
      'See each pattern’s meaning, inspect its pulse timeline, and feel the vibration as many times as you like.',
    questionCount: 6,
  },
  intermediate: {
    label: 'Intermediate',
    title: 'Blind Single-Choice Quiz',
    summary:
      'Feel an unknown tactile pattern with the answer hidden and identify which Vibro signal played.',
    questionCount: 6,
  },
  advanced: {
    label: 'Advanced',
    title: 'Full Pattern Decoding',
    summary:
      'Identify the event, direction, and urgency separately just from how it feels.',
    questionCount: 5,
  },
};

export default function LearnScreen() {
  const router = useRouter();
  const preferredDifficulty = usePreferencesStore((s) => s.preferredDifficulty);
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences);
  const startNewSession = useLearningStore((s) => s.startNewSession);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      void stopAllVoiceAndAudio('screen_learn');
      void stopAllVoiceAndAudio('screen_learn_voice');
    };
  }, []);

  const selectedDiff = preferredDifficulty;
  const { sessions, analytics } = useLearningStats();
  const { data: lessonProgress = [] } = useLessonProgress();
  const curriculumOverview = computeCurriculumOverview(lessonProgress);

  const learnedCount = analytics.masteredPatternIds.length;
  const totalCount = OFFICIAL_PATTERNS.length;
  const progressPct = totalCount > 0 ? Math.round((learnedCount / totalCount) * 100) : 0;
  const meta = DIFFICULTY_META[selectedDiff];

  const handleSelectDifficulty = (diff: LearningDifficulty) => {
    void updatePreferences({ preferredDifficulty: diff });
  };

  const handleStart = () => {
    startNewSession(selectedDiff, meta.questionCount);
    router.push('/quiz/session');
  };

  const handleLearnVoiceCommand = (transcript: string) => {
    const cmd = parseLearnVoiceCommand(transcript);
    setVoiceNotice(null);
    switch (cmd.type) {
      case 'start_lesson':
        announceAccessibilityMessage(cmd.label);
        router.push(
          `/learn/${curriculumOverview.recommendedLevelId}?lessonId=${curriculumOverview.recommendedLessonId}` as never
        );
        break;
      case 'start_quiz':
        announceAccessibilityMessage(cmd.label);
        handleStart();
        break;
      case 'select_difficulty':
        handleSelectDifficulty(cmd.difficulty);
        setVoiceNotice(cmd.label);
        announceAccessibilityMessage(cmd.label);
        break;
      case 'open_library':
        announceAccessibilityMessage(cmd.label);
        router.push('/patterns');
        break;
      case 'go_back':
        router.back();
        break;
      case 'stop':
        void stopSpeech({ ownerId: 'screen_learn' });
        break;
      case 'unsupported':
        setVoiceNotice(cmd.reason);
        announceAccessibilityMessage(cmd.reason);
        break;
    }
  };

  return (
    <ScreenContainer bottomInsetPad={96}>
      <AppHeader
        title="Learn Haptic Language"
        subtitle="Train your sense of touch."
        singleLineTitle
        rightSlot={
          <SecondaryButton
            label="Library"
            icon="grid-view"
            compact
            onPress={() => router.push('/patterns')}
          />
        }
      />

      <View className="px-section gap-standard">
        {/* 5-Level Structured Tactile Curriculum */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-center justify-between gap-compact">
            <View className="flex-1">
              <Text className="font-headline text-headline-sm text-on-surface">
                5-Level Haptic Curriculum
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                {curriculumOverview.completedLessons} of {curriculumOverview.totalLessons} guided
                lessons completed
              </Text>
            </View>
            <View className="px-compact py-minimal rounded-full bg-soft-mint">
              <Text
                className="font-label-bold text-label-sm text-on-soft-mint"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {curriculumOverview.percentComplete}%
              </Text>
            </View>
          </View>

          <View className="flex-row flex-wrap items-center justify-between gap-sm">
            <SpeakerButton
              speechId="learn_overview_speech"
              ownerId="screen_learn"
              text={`Learn Haptic Language. ${curriculumOverview.completedLessons} of ${curriculumOverview.totalLessons} guided lessons completed. ${learnedCount} of ${totalCount} official patterns mastered. Selected practice mode: ${meta.label}, ${meta.title}.`}
              label="Speak Overview"
              compact
              accessibilityLabel="Speak learning progress and recommended next lesson"
            />
            <MicrophoneButton
              ownerId="screen_learn_voice"
              label="Voice Command"
              compact
              onFinalTranscript={handleLearnVoiceCommand}
            />
          </View>

          <ListeningIndicator ownerId="screen_learn_voice" />
          {voiceNotice ? <Toast message={voiceNotice} tone="info" /> : null}

          <ProgressBar
            progress={curriculumOverview.percentComplete}
            accessibilityLabel={`Curriculum progress ${curriculumOverview.percentComplete}%`}
          />

          <PrimaryButton
            label={
              curriculumOverview.completedLessons === curriculumOverview.totalLessons
                ? 'Review Mastery Curriculum'
                : curriculumOverview.completedLessons === 0
                  ? 'Start Level 1 Lesson'
                  : 'Continue Next Lesson'
            }
            icon="menu-book"
            onPress={() =>
              router.push(
                `/learn/${curriculumOverview.recommendedLevelId}?lessonId=${curriculumOverview.recommendedLessonId}` as never
              )
            }
          />
        </View>

        <View className="gap-compact">
          <SectionHeader title="Curriculum Levels 1–5" />
          <View className="gap-compact">
            {HAPTIC_CURRICULUM_LEVELS.map((level) => {
              const summary = curriculumOverview.byLevel[level.id];
              const isRecommended =
                curriculumOverview.recommendedLevelId === level.id &&
                summary.status !== 'completed';
              const badgeText =
                summary.status === 'completed'
                  ? 'Completed'
                  : isRecommended
                    ? 'Next Up'
                    : summary.status === 'in_progress'
                      ? 'In Progress'
                      : 'Open';

              return (
                <Pressable
                  key={level.id}
                  onPress={() => router.push(`/learn/${level.id}` as never)}
                  accessibilityRole="button"
                  accessibilityLabel={`Level ${level.levelNumber}: ${level.title}. ${summary.completedLessons} of ${summary.totalLessons} lessons completed. ${badgeText}.`}
                  className="bg-pure-white border border-border rounded-md p-standard gap-sm active:bg-pale-mint"
                >
                  <View className="flex-row items-center justify-between gap-compact">
                    <View className="flex-row items-center gap-compact flex-1">
                      <View className="w-10 h-10 rounded-sm bg-soft-mint items-center justify-center shrink-0">
                        <MaterialIcons name={level.iconName} size={20} color={Colors.primary} />
                      </View>
                      <View className="flex-1">
                        <Text className="font-label text-label-sm text-primary">
                          Level {level.levelNumber} · {summary.completedLessons}/{summary.totalLessons}{' '}
                          lessons
                        </Text>
                        <Text className="font-headline text-headline-sm text-on-surface">
                          {level.title}
                        </Text>
                      </View>
                    </View>

                    <View
                      className={`px-compact py-minimal rounded-full ${
                        summary.status === 'completed'
                          ? 'bg-soft-mint'
                          : isRecommended
                            ? 'bg-primary'
                            : 'bg-soft-sky'
                      }`}
                    >
                      <Text
                        className={`font-label text-label-sm ${
                          summary.status === 'completed'
                            ? 'text-on-soft-mint'
                            : isRecommended
                              ? 'text-on-primary'
                              : 'text-on-soft-sky'
                        }`}
                      >
                        {badgeText}
                      </Text>
                    </View>
                  </View>

                  <Text className="font-body text-body-sm text-on-surface-variant">
                    {level.skillGoal}
                  </Text>

                  <ProgressBar
                    progress={summary.percentComplete}
                    accessibilityLabel={`Level ${level.levelNumber} completion ${summary.percentComplete}%`}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Progress Summary Card */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-center justify-between gap-compact">
            <View>
              <Text className="font-label text-label-sm text-on-surface-variant">
                Current Level
              </Text>
              <Text className="font-headline text-headline-sm text-on-surface">
                {DIFFICULTY_META[selectedDiff].label}
              </Text>
            </View>
            <View className="items-end">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Patterns Learned
              </Text>
              <Text
                className="font-headline text-headline-sm text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {learnedCount} / {totalCount}
              </Text>
            </View>
          </View>

          <ProgressBar
            progress={progressPct}
            accessibilityLabel={`Learning progress ${progressPct}%`}
          />

          <View className="flex-row justify-between pt-minimal">
            <Text className="font-body text-body-sm text-on-surface-variant">
              Available lessons: {totalCount} official codes
            </Text>
            {analytics.totalSessions > 0 ? (
              <Text
                className="font-label text-label-sm text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {analytics.overallAccuracy}% overall accuracy
              </Text>
            ) : null}
          </View>
        </View>

        {/* Difficulty Selector & Quiz Drills */}
        <SectionHeader title="Practice Quizzes & Drills" />
        <View className="flex-row items-stretch gap-sm" accessibilityRole="radiogroup">
          {(['beginner', 'intermediate', 'advanced'] as LearningDifficulty[]).map((diff) => {
            const active = selectedDiff === diff;
            return (
              <Pressable
                key={diff}
                onPress={() => handleSelectDifficulty(diff)}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                className={`flex-1 min-h-11 px-sm py-sm rounded-input border items-center justify-center ${
                  active
                    ? 'bg-primary border-primary'
                    : 'bg-pure-white border-border active:bg-pale-mint'
                }`}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                  style={{ flexShrink: 0, maxWidth: '100%' }}
                  className={`font-label-bold text-label-sm text-center ${
                    active ? 'text-on-primary' : 'text-on-surface-variant'
                  }`}
                >
                  {DIFFICULTY_META[diff].label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Selected Mode Card */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-center gap-compact">
            <View className="w-10 h-10 rounded-sm bg-soft-mint items-center justify-center shrink-0">
              <MaterialIcons name="school" size={22} color={Colors.primary} />
            </View>
            <View className="flex-1">
              <Text className="font-headline text-headline-sm text-on-surface">
                {meta.title}
              </Text>
              <Text className="font-label text-label-sm text-on-surface-variant">
                {meta.questionCount} tactile exercises
              </Text>
            </View>
            <SpeakerButton
              speechId={`learn_mode_${selectedDiff}`}
              ownerId="screen_learn"
              text={`${meta.label} mode: ${meta.title}. ${meta.summary} ${meta.questionCount} tactile exercises.`}
              iconOnly
              compact
              accessibilityLabel={`Speak ${meta.label} mode details`}
            />
          </View>

          <Text className="font-body text-body-md text-on-surface-variant">{meta.summary}</Text>

          <PrimaryButton
            label={selectedDiff === 'beginner' ? 'Start Learning' : 'Start Quiz'}
            icon="play-arrow"
            onPress={handleStart}
          />
        </View>

        {/* Recent Performance & Analytics (P1.5 — strictly from real sessions) */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <Text className="font-headline text-headline-sm text-on-surface">
            Recent Performance
          </Text>

          {sessions.length === 0 ? (
            <Text className="font-body text-body-sm text-on-surface-variant">
              Complete your first practice or quiz session to view real accuracy and progress
              trends here.
            </Text>
          ) : (
            <View className="gap-sm">
              {sessions.slice(0, 3).map((sess) => (
                <View
                  key={sess.id}
                  className="bg-pale-mint rounded-sm px-compact py-sm flex-row items-center justify-between"
                >
                  <View>
                    <Text className="font-label-bold text-label-md text-on-surface">
                      {DIFFICULTY_META[sess.difficulty].label} · {sess.correctAnswers}/
                      {sess.totalQuestions} correct
                    </Text>
                    <Text className="font-body text-body-sm text-on-surface-variant">
                      {formatRelativeTimestamp(sess.createdAt)}
                    </Text>
                  </View>
                  <View className="px-compact py-minimal rounded-full bg-soft-mint">
                    <Text
                      className="font-label-bold text-label-sm text-on-soft-mint"
                      style={{ fontVariant: ['tabular-nums'] }}
                    >
                      {Math.round(sess.accuracy)}%
                    </Text>
                  </View>
                </View>
              ))}

              {analytics.confusedPatterns.length > 0 ? (
                <View className="pt-sm border-t border-border gap-minimal">
                  <Text className="font-label text-label-sm text-on-surface-variant">
                    Needs Extra Practice
                  </Text>
                  {analytics.confusedPatterns.map((c) => (
                    <Text key={c.patternId} className="font-body text-body-sm text-on-surface">
                      • {c.patternName} ({c.missCount} {c.missCount === 1 ? 'miss' : 'misses'})
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
          )}
        </View>
      </View>
    </ScreenContainer>
  );
}
