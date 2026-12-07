import React, { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { AppHeader } from '@/components/ui/AppHeader';
import { PrimaryButton, SecondaryButton, SectionHeader } from '@/components/ui/Buttons';
import { ProgressBar, Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { findOfficialPatternById, OFFICIAL_PATTERNS } from '@/constants/patterns';
import { playHapticSegments, stopPlayback } from '@/features/haptics/playback/coordinator';
import { useLearningStats } from '@/hooks/useDataQueries';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { LearningDifficulty } from '@/schemas/learning';
import { useLearningStore } from '@/store/learningStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { Colors } from '@/theme/tokens';
import { PatternCategory } from '@/types/haptics';
import { formatRelativeTimestamp } from '@/utils/date';

interface FocusedDrillConfig {
  id: string;
  title: string;
  subtitle: string;
  sessionLabel: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
  categories: PatternCategory[];
  priorityPatternIds: string[];
  questionCount: number;
}

const FOCUSED_DRILLS: FocusedDrillConfig[] = [
  {
    id: 'nav',
    title: 'Navigation & Directions',
    subtitle: 'Left, Right, Straight, Lane Keep, U-Turn & Arrival',
    sessionLabel: 'Navigation Tactile Drill',
    icon: 'explore',
    categories: ['Navigation'],
    priorityPatternIds: [
      'official_left_turn',
      'official_right_turn',
      'official_forward_cue',
      'official_keep_left',
      'official_keep_right',
      'official_turn_around',
      'official_destination_arrival',
    ],
    questionCount: 7,
  },
  {
    id: 'safety',
    title: 'Safety & Hazards',
    subtitle: 'Stop, Warning, High Priority Alert & SOS',
    sessionLabel: 'Safety & Hazard Drill',
    icon: 'shield',
    categories: ['Safety', 'Alerts'],
    priorityPatternIds: [
      'official_stop',
      'official_warning',
      'official_high_priority_warning',
      'official_emergency_sos',
      'official_nearby_object',
    ],
    questionCount: 5,
  },
  {
    id: 'notifications',
    title: 'Notifications, Calls & Messages',
    subtitle: 'Incoming Call, Important Msg, Chat & Reminders',
    sessionLabel: 'Notifications & Calls Drill',
    icon: 'notifications-active',
    categories: ['Notifications'],
    priorityPatternIds: [
      'official_incoming_call',
      'official_important_message',
      'official_message_received',
      'official_reminder_alert',
      'official_delivery_arrived',
      'official_cab_left',
    ],
    questionCount: 6,
  },
];

export default function PracticeTabScreen() {
  const playbackOwnerId = usePlaybackLifecycle('screen_practice');
  const router = useRouter();
  const previewInFlightRef = useRef(false);

  const { sessions, answers, analytics, patternStats, weakPatterns } = useLearningStats();
  const startNewSession = useLearningStore((s) => s.startNewSession);
  const startAdaptiveDrillSession = useLearningStore((s) => s.startAdaptiveDrillSession);
  const startCategoryDrillSession = useLearningStore((s) => s.startCategoryDrillSession);

  const playbackStatus = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);
  const lastOutcomeOwnerId = usePlaybackStore((s) => s.lastOutcomeOwnerId);
  const statusMessage = usePlaybackStore((s) => s.statusMessage);

  const totalOfficial = OFFICIAL_PATTERNS.length;
  const masteredCount = analytics.masteredPatternIds.length;
  const masteryPct = totalOfficial > 0 ? Math.round((masteredCount / totalOfficial) * 100) : 0;

  const stopPreviewPlayback = () => {
    stopPlayback('idle', { ownerId: playbackOwnerId });
  };

  const handleStartAdaptiveDrill = () => {
    stopPreviewPlayback();
    startAdaptiveDrillSession(answers, 6, 'intermediate');
    router.push('/quiz/session');
  };

  const handlePreviewWeakPattern = async (patternId: string) => {
    if (previewInFlightRef.current) return;
    const previewKey = `practice_preview_${patternId}`;
    const live = usePlaybackStore.getState();
    if (
      (live.status === 'playing' || live.status === 'validating') &&
      live.activePatternId === previewKey
    ) {
      stopPlayback('stopped', { ownerId: playbackOwnerId });
      return;
    }
    const pattern = findOfficialPatternById(patternId);
    if (!pattern) return;

    previewInFlightRef.current = true;
    try {
      await playHapticSegments(previewKey, pattern.segments, {
        source: 'learning',
        speed: 'slow',
        ownerId: playbackOwnerId,
      });
    } finally {
      previewInFlightRef.current = false;
    }
  };

  const handleStartCategoryDrill = (drill: FocusedDrillConfig) => {
    stopPreviewPlayback();
    startCategoryDrillSession(
      drill.categories,
      drill.sessionLabel,
      drill.questionCount,
      'intermediate',
      drill.priorityPatternIds
    );
    router.push('/quiz/session');
  };

  const handleStartModeSession = (difficulty: LearningDifficulty, count: number) => {
    stopPreviewPlayback();
    startNewSession(difficulty, count);
    router.push('/quiz/session');
  };

  const showPreviewWarning =
    statusMessage &&
    lastOutcomeOwnerId === playbackOwnerId &&
    (playbackStatus === 'unsupported' || playbackStatus === 'error');

  return (
    <ScreenContainer bottomInsetPad={96}>
      <AppHeader
        title="Practice"
        subtitle="Train blind recognition & speed"
      />

      <View className="px-section gap-compact">
        {/* Primary Recognition Drill Card */}
        <View className="bg-pure-white border border-border rounded-md px-standard py-compact gap-compact">
          <View className="flex-row items-center gap-compact">
            <View className="w-10 h-10 rounded-sm bg-soft-mint items-center justify-center shrink-0">
              <MaterialIcons name="bolt" size={22} color={Colors.primary} />
            </View>
            <View className="flex-1 gap-minimal">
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
                      <Text className="font-label-bold text-label-md text-on-surface" numberOfLines={1}>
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

          {showPreviewWarning ? (
            <Toast message={statusMessage} tone="warning" />
          ) : null}

          <PrimaryButton
            label={weakPatterns.length > 0 ? 'Start Adaptive Drill (6)' : 'Start Blind Drill (6)'}
            icon="play-arrow"
            onPress={handleStartAdaptiveDrill}
          />
        </View>

        {/* Focused Topic Drills */}
        <View className="gap-sm">
          <SectionHeader title="Focused Tactile Drills" />
          <View className="gap-sm">
            {FOCUSED_DRILLS.map((drill) => (
              <Pressable
                key={drill.id}
                onPress={() => handleStartCategoryDrill(drill)}
                accessibilityRole="button"
                accessibilityLabel={`Start ${drill.title}`}
                className="bg-pure-white border border-border rounded-md px-standard py-compact flex-row items-center justify-between gap-compact active:bg-pale-mint"
              >
                <View className="flex-row items-center gap-compact flex-1">
                  <View className="w-10 h-10 rounded-sm bg-soft-mint items-center justify-center shrink-0">
                    <MaterialIcons name={drill.icon} size={20} color={Colors.primary} />
                  </View>
                  <View className="flex-1 gap-minimal">
                    <Text className="font-label-bold text-label-lg text-on-surface">
                      {drill.title}
                    </Text>
                    <Text className="font-body text-body-sm text-on-surface-variant">
                      {drill.subtitle}
                    </Text>
                  </View>
                </View>
                <MaterialIcons name="chevron-right" size={20} color={Colors.primary} />
              </Pressable>
            ))}
          </View>
        </View>

        {/* Full Modes Launcher */}
        <View className="bg-pure-white border border-border rounded-md px-standard py-compact gap-sm">
          <SectionHeader title="Practice Modes" />
          <View className="flex-row gap-sm">
            <View className="flex-1">
              <SecondaryButton
                label="Guided Study"
                icon="menu-book"
                compact
                onPress={() => handleStartModeSession('beginner', 6)}
              />
            </View>
            <View className="flex-1">
              <SecondaryButton
                label="Multi-Field"
                icon="tune"
                tone="mint"
                compact
                onPress={() => handleStartModeSession('advanced', 5)}
              />
            </View>
          </View>
        </View>

        {/* Recognition Analytics & Real Per-Pattern Metrics */}
        <View className="bg-pure-white border border-border rounded-md px-standard py-compact gap-compact">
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
            <View className="flex-1 bg-pale-mint rounded-input px-compact py-sm gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Accuracy
              </Text>
              <Text
                className="font-headline text-headline-sm text-on-surface"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {analytics.totalSessions > 0 ? `${analytics.overallAccuracy}%` : '—'}
              </Text>
            </View>
            <View className="flex-1 bg-pale-mint rounded-input px-compact py-sm gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Avg Speed
              </Text>
              <Text
                className="font-headline text-headline-sm text-on-surface"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {answers.length > 0
                  ? `${(analytics.averageResponseTimeMs / 1000).toFixed(1)}s`
                  : '—'}
              </Text>
            </View>
            <View className="flex-1 bg-pale-mint rounded-input px-compact py-sm gap-minimal">
              <Text className="font-label text-label-sm text-on-surface-variant">
                Sessions
              </Text>
              <Text
                className="font-headline text-headline-sm text-on-surface"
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
                  <Text className="font-body text-body-sm text-on-surface flex-1" numberOfLines={1}>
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
              Complete a drill above to record real per-pattern accuracy and response speed.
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
