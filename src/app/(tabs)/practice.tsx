import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton, SectionHeader } from '@/components/ui/Buttons';
import { ProgressBar } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { findOfficialPatternById, OFFICIAL_PATTERNS } from '@/constants/patterns';
import { playHapticSegments, stopPlayback } from '@/features/haptics/playback/coordinator';
import { useLearningStats } from '@/hooks/useDataQueries';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { useLearningStore } from '@/store/learningStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { Colors } from '@/theme/tokens';
import { formatRelativeTimestamp } from '@/utils/date';

export default function PracticeTabScreen() {
  const playbackOwnerId = usePlaybackLifecycle('screen_practice');
  const router = useRouter();

  const { sessions, answers, analytics, patternStats, weakPatterns } = useLearningStats();
  const startNewSession = useLearningStore((s) => s.startNewSession);
  const startAdaptiveDrillSession = useLearningStore((s) => s.startAdaptiveDrillSession);
  const startCategoryDrillSession = useLearningStore((s) => s.startCategoryDrillSession);

  const playbackStatus = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);

  const totalOfficial = OFFICIAL_PATTERNS.length;
  const masteredCount = analytics.masteredPatternIds.length;
  const masteryPct = totalOfficial > 0 ? Math.round((masteredCount / totalOfficial) * 100) : 0;

  const handleStartAdaptiveDrill = () => {
    startAdaptiveDrillSession(answers, 6, 'intermediate');
    router.push('/quiz/session');
  };

  const handlePreviewWeakPattern = async (patternId: string) => {
    const previewKey = `practice_preview_${patternId}`;
    if (playbackStatus === 'playing' && activePatternId === previewKey) {
      stopPlayback('stopped', { ownerId: playbackOwnerId });
      return;
    }
    const pattern = findOfficialPatternById(patternId);
    if (!pattern) return;
    await playHapticSegments(previewKey, pattern.segments, {
      source: 'learning',
      speed: 'slow',
      ownerId: playbackOwnerId,
    });
  };

  const handleStartCategoryDrill = (
    categories: ('Navigation' | 'Safety' | 'Alerts' | 'Notifications' | 'Actions')[],
    label: string
  ) => {
    startCategoryDrillSession(categories, label, 6, 'intermediate');
    router.push('/quiz/session');
  };

  return (
    <ScreenContainer bottomInsetPad={96}>
      <AppHeader
        title="Practice"
        subtitle="Train blind recognition & speed"
        badgeText={
          analytics.totalSessions > 0 ? `${analytics.overallAccuracy}% acc` : 'Ready'
        }
        badgeTone="mint"
        rightSlot={
          <SecondaryButton
            label="Lessons"
            icon="school"
            compact
            onPress={() => router.push('/(tabs)/learn')}
          />
        }
      />

      <View className="px-section gap-standard">
        {/* Adaptive Weak-Pattern Drill Card */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-center gap-compact">
            <View className="w-11 h-11 rounded-sm bg-soft-mint items-center justify-center">
              <MaterialIcons name="bolt" size={24} color={Colors.primary} />
            </View>
            <View className="flex-1">
              <Text className="font-headline text-headline-sm text-on-surface">
                {weakPatterns.length > 0
                  ? 'Adaptive Weak-Pattern Drill'
                  : 'Baseline Recognition Drill'}
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                {weakPatterns.length > 0
                  ? `Targets ${weakPatterns.length} patterns with lower accuracy or slower response time.`
                  : 'Feel 6 unknown signals blindly to measure recognition accuracy and response speed.'}
              </Text>
            </View>
          </View>

          {weakPatterns.length > 0 ? (
            <View className="gap-sm">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Needs Extra Focus (tap Feel to preview slowly)
              </Text>
              {weakPatterns.slice(0, 3).map((stat) => {
                const previewKey = `practice_preview_${stat.patternId}`;
                const isPlaying =
                  playbackStatus === 'playing' && activePatternId === previewKey;
                return (
                  <View
                    key={stat.patternId}
                    className="bg-pale-mint border border-border rounded-input px-compact py-sm flex-row items-center justify-between gap-compact"
                  >
                    <View className="flex-1 gap-minimal">
                      <Text className="font-label-bold text-label-md text-on-surface">
                        {stat.patternName}
                      </Text>
                      <Text className="font-body text-body-sm text-on-surface-variant">
                        {stat.accuracyPct}% acc · {stat.missCount} misses ·{' '}
                        {(stat.averageResponseTimeMs / 1000).toFixed(1)}s avg
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => void handlePreviewWeakPattern(stat.patternId)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        isPlaying
                          ? `Stop ${stat.patternName} preview`
                          : `Feel ${stat.patternName} slowly`
                      }
                      className="min-h-10 px-compact py-minimal rounded-full bg-pure-white border border-border flex-row items-center gap-minimal active:bg-soft-mint"
                    >
                      <MaterialIcons
                        name={isPlaying ? 'stop' : 'vibration'}
                        size={16}
                        color={Colors.primary}
                      />
                      <Text className="font-label text-label-sm text-primary">
                        {isPlaying ? 'Stop' : 'Feel'}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ) : null}

          <PrimaryButton
            label={weakPatterns.length > 0 ? 'Start Adaptive Drill (6)' : 'Start Blind Drill (6)'}
            icon="play-arrow"
            onPress={handleStartAdaptiveDrill}
          />
        </View>

        {/* Focused Topic Drills */}
        <View className="gap-compact">
          <SectionHeader title="Focused Tactile Drills" />
          <View className="gap-sm">
            {[
              {
                title: 'Navigation & Directions',
                sub: 'Left, Right, Straight, Lane Keep, U-Turn & Arrival',
                icon: 'explore' as const,
                onPress: () =>
                  handleStartCategoryDrill(['Navigation'], 'Navigation Tactile Drill'),
              },
              {
                title: 'Safety & Hazards',
                sub: 'Stop, Warning, High Priority Alert & SOS',
                icon: 'shield' as const,
                onPress: () =>
                  handleStartCategoryDrill(['Safety', 'Alerts'], 'Safety & Hazard Drill'),
              },
              {
                title: 'Notifications, Calls & Messages',
                sub: 'Incoming Call, Important Msg, Chat & Reminders',
                icon: 'notifications-active' as const,
                onPress: () =>
                  handleStartCategoryDrill(['Notifications'], 'Notifications & Calls Drill'),
              },
            ].map((drill) => (
              <Pressable
                key={drill.title}
                onPress={drill.onPress}
                accessibilityRole="button"
                accessibilityLabel={`Start ${drill.title}`}
                className="bg-pure-white border border-border rounded-md p-standard flex-row items-center justify-between gap-compact active:bg-pale-mint"
              >
                <View className="flex-row items-center gap-compact flex-1">
                  <View className="w-10 h-10 rounded-sm bg-soft-mint items-center justify-center">
                    <MaterialIcons name={drill.icon} size={20} color={Colors.primary} />
                  </View>
                  <View className="flex-1">
                    <Text className="font-label-bold text-label-lg text-on-surface">
                      {drill.title}
                    </Text>
                    <Text className="font-body text-body-sm text-on-surface-variant">
                      {drill.sub}
                    </Text>
                  </View>
                </View>
                <MaterialIcons name="chevron-right" size={22} color={Colors.primary} />
              </Pressable>
            ))}
          </View>
        </View>

        {/* Full Modes Launcher */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <SectionHeader title="Practice Modes" />
          <View className="flex-row gap-sm">
            <View className="flex-1">
              <SecondaryButton
                label="Guided Study"
                compact
                onPress={() => {
                  startNewSession('beginner', 6);
                  router.push('/quiz/session');
                }}
              />
            </View>
            <View className="flex-1">
              <SecondaryButton
                label="Multi-Field"
                tone="mint"
                compact
                onPress={() => {
                  startNewSession('advanced', 5);
                  router.push('/quiz/session');
                }}
              />
            </View>
          </View>
        </View>

        {/* Recognition Analytics & Real Per-Pattern Metrics */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <SectionHeader title="Recognition Analytics" />

          <View className="gap-minimal">
            <View className="flex-row items-center justify-between">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Vocabulary Mastery
              </Text>
              <Text
                className="font-label-bold text-label-sm text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {masteredCount} / {totalOfficial} patterns ({masteryPct}%)
              </Text>
            </View>
            <ProgressBar
              progress={masteryPct}
              accessibilityLabel={`Vocabulary mastery ${masteryPct}%`}
            />
          </View>

          <View className="flex-row gap-sm pt-minimal">
            <View className="flex-1 bg-pale-mint rounded-input p-compact gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Accuracy
              </Text>
              <Text
                className="font-headline text-headline-md text-on-surface"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {analytics.totalSessions > 0 ? `${analytics.overallAccuracy}%` : '—'}
              </Text>
            </View>
            <View className="flex-1 bg-pale-mint rounded-input p-compact gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Avg Speed
              </Text>
              <Text
                className="font-headline text-headline-md text-on-surface"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {answers.length > 0
                  ? `${(analytics.averageResponseTimeMs / 1000).toFixed(1)}s`
                  : '—'}
              </Text>
            </View>
            <View className="flex-1 bg-pale-mint rounded-input p-compact gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Sessions
              </Text>
              <Text
                className="font-headline text-headline-md text-on-surface"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {analytics.totalSessions}
              </Text>
            </View>
          </View>

          {patternStats.length > 0 ? (
            <View className="gap-sm pt-sm border-t border-border">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Pattern Breakdown (lowest accuracy first)
              </Text>
              {patternStats.slice(0, 5).map((item) => (
                <View
                  key={item.patternId}
                  className="flex-row items-center justify-between py-minimal"
                >
                  <Text className="font-body text-body-sm text-on-surface flex-1">
                    {item.patternName} ({item.attempts} tries)
                  </Text>
                  <Text
                    className="font-label-bold text-label-sm text-primary"
                    style={{ fontVariant: ['tabular-nums'] }}
                  >
                    {item.accuracyPct}% · {(item.averageResponseTimeMs / 1000).toFixed(1)}s
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <Text className="font-body text-body-sm text-on-surface-variant pt-minimal">
              No drills recorded yet. Complete your first drill above to populate real per-pattern
              accuracy and response speed metrics.
            </Text>
          )}

          {sessions.length > 0 ? (
            <View className="gap-minimal pt-sm border-t border-border">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Recent Sessions
              </Text>
              {sessions.slice(0, 3).map((s) => (
                <View key={s.id} className="flex-row items-center justify-between">
                  <Text className="font-body text-body-sm text-on-surface">
                    {s.difficulty.charAt(0).toUpperCase() + s.difficulty.slice(1)} ·{' '}
                    {s.correctAnswers}/{s.totalQuestions} · {formatRelativeTimestamp(s.createdAt)}
                  </Text>
                  <Text className="font-label-bold text-label-sm text-primary">
                    {Math.round(s.accuracy)}%
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </ScreenContainer>
  );
}
