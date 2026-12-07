import React from 'react';
import { Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { EmptyState } from '@/components/feedback/FeedbackStates';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton } from '@/components/ui/Buttons';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { useLearningStats } from '@/hooks/useDataQueries';
import { useLearningStore } from '@/store/learningStore';
import { Colors } from '@/theme/tokens';

export default function QuizResultsScreen() {
  const router = useRouter();
  const { answers } = useLearningStats();
  const {
    difficulty,
    sessionLabel,
    lastSessionMetrics,
    startNewSession,
    startAdaptiveDrillSession,
  } = useLearningStore();

  if (!lastSessionMetrics) {
    return (
      <ScreenContainer>
        <AppHeader title="Learning Results" showBack />
        <View className="px-section pt-lg">
          <EmptyState
            icon="analytics"
            title="No completed session yet"
            description="Complete a practice drill or quiz to view your real recorded accuracy and metrics."
            actionLabel="Go to Practice"
            onAction={() => router.replace('/(tabs)/practice')}
          />
        </View>
      </ScreenContainer>
    );
  }

  const m = lastSessionMetrics;

  const handleRetry = () => {
    startNewSession(difficulty, m.totalQuestions);
    router.replace('/quiz/session');
  };

  const handleDrillMissed = () => {
    startAdaptiveDrillSession(answers, Math.min(6, Math.max(4, m.incorrectAnswers + 2)), difficulty === 'advanced' ? 'advanced' : 'intermediate');
    router.replace('/quiz/session');
  };

  return (
    <ScreenContainer bottomInsetPad={40}>
      <AppHeader
        title="Practice Results"
        subtitle={sessionLabel}
        showBack
        onBack={() => router.replace('/(tabs)/practice')}
        badgeText={difficulty.charAt(0).toUpperCase() + difficulty.slice(1)}
        badgeTone="mint"
      />

      <View className="px-section gap-standard">
        <View className="bg-pure-white border border-border rounded-md p-standard items-center gap-sm">
          <View className="w-14 h-14 rounded-full bg-soft-mint items-center justify-center">
            <MaterialIcons name="emoji-events" size={28} color={Colors.primary} />
          </View>
          <Text
            className="font-display text-display-lg text-primary"
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {Math.round(m.accuracy)}%
          </Text>
          <Text className="font-headline text-headline-sm text-on-surface">
            Session Accuracy
          </Text>
          {m.improvementDelta !== null ? (
            <View className="px-compact py-minimal rounded-full bg-pale-mint border border-border">
              <Text className="font-label text-label-sm text-on-surface">
                {m.improvementDelta >= 0
                  ? `+${m.improvementDelta}% vs previous session`
                  : `${m.improvementDelta}% vs previous session`}
              </Text>
            </View>
          ) : (
            <Text className="font-body text-body-sm text-on-surface-variant">
              Baseline session recorded
            </Text>
          )}
        </View>

        {/* Detailed Recorded Metrics Grid */}
        <View className="gap-sm">
          <View className="flex-row gap-sm">
            <View className="flex-1 bg-pure-white border border-border rounded-md px-standard py-compact gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Total Questions
              </Text>
              <Text
                className="font-headline text-headline-md text-on-surface"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {m.totalQuestions}
              </Text>
            </View>
            <View className="flex-1 bg-pure-white border border-border rounded-md px-standard py-compact gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Avg Response Time
              </Text>
              <Text
                className="font-headline text-headline-md text-on-surface"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {(m.averageResponseTimeMs / 1000).toFixed(1)}s
              </Text>
            </View>
          </View>

          <View className="flex-row gap-sm">
            <View className="flex-1 bg-soft-mint border border-border rounded-md px-standard py-compact gap-minimal">
              <Text className="font-label text-label-sm text-on-soft-mint">Correct</Text>
              <Text
                className="font-headline text-headline-md text-on-soft-mint"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {m.correctAnswers}
              </Text>
            </View>
            <View className="flex-1 bg-soft-sky border border-border rounded-md px-standard py-compact gap-minimal">
              <Text className="font-label text-label-sm text-on-soft-sky">Incorrect</Text>
              <Text
                className="font-headline text-headline-md text-on-soft-sky"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {m.incorrectAnswers}
              </Text>
            </View>
          </View>

          <View className="bg-pure-white border border-border rounded-md p-standard gap-sm">
            <View className="flex-row items-center justify-between">
              <Text className="font-label text-label-md text-on-surface-variant">
                Strongest Category
              </Text>
              <Text className="font-label-bold text-label-md text-primary">
                {m.strongestCategory ?? '—'}
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="font-label text-label-md text-on-surface-variant">
                Weakest Category
              </Text>
              <Text className="font-label-bold text-label-md text-on-surface">
                {m.weakestCategory ?? 'None (100%)'}
              </Text>
            </View>
          </View>
        </View>

        <View className="gap-sm">
          {m.incorrectAnswers > 0 ? (
            <PrimaryButton
              label="Drill Weak Patterns Now"
              icon="bolt"
              onPress={handleDrillMissed}
            />
          ) : (
            <PrimaryButton label="Practice Again" icon="replay" onPress={handleRetry} />
          )}
          {m.incorrectAnswers > 0 ? (
            <SecondaryButton label="Retry Standard Session" icon="replay" onPress={handleRetry} />
          ) : null}
          <SecondaryButton
            label="Back to Practice Hub"
            icon="fitness-center"
            tone="mint"
            onPress={() => router.replace('/(tabs)/practice')}
          />
          <SecondaryButton
            label="Open Curriculum Lessons"
            icon="school"
            onPress={() => router.replace('/(tabs)/learn')}
          />
        </View>
      </View>
    </ScreenContainer>
  );
}
