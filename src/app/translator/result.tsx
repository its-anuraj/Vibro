import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { EmptyState } from '@/components/feedback/FeedbackStates';
import { AppHeader } from '@/components/ui/AppHeader';
import { SecondaryButton } from '@/components/ui/Buttons';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { Toast } from '@/components/ui/InteractiveControls';
import { SpeakerButton } from '@/features/accessibility/components/AudioAccessibilityControls';
import {
  DIRECTION_LABELS,
  DISTANCE_LABELS,
  URGENCY_LABELS,
} from '@/features/haptics/codebook/v1';
import { PlaybackControls } from '@/features/haptics/components/PlaybackControls';
import { PulseTimeline } from '@/features/haptics/components/PulseTimeline';
import { getNavigationIconName } from '@/features/haptics/engine/encoder';
import { formatDurationCompact } from '@/features/haptics/engine/validator';
import { playHapticPattern, stopPlayback } from '@/features/haptics/playback/coordinator';
import {
  useAddHistoryMutation,
  useFavoritePatternIds,
  useToggleFavoriteMutation,
} from '@/hooks/useDataQueries';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { useEditorStore } from '@/store/editorStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { useTranslatorStore } from '@/store/translatorStore';
import { Colors } from '@/theme/tokens';

export default function HapticResultScreen() {
  const playbackOwnerId = usePlaybackLifecycle('screen_translator_result');
  const router = useRouter();
  const { generatedPattern, messageInput, aiResult, mappedOutcome, understanding } =
    useTranslatorStore();
  const { loadPattern } = useEditorStore();
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedPatternKey, setSavedPatternKey] = useState<string | null>(null);

  const status = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);
  const lastOutcomePatternId = usePlaybackStore((s) => s.lastOutcomePatternId);
  const lastOutcomeOwnerId = usePlaybackStore((s) => s.lastOutcomeOwnerId);
  const activeSegmentIndex = usePlaybackStore((s) => s.activeSegmentIndex);
  const statusMessage = usePlaybackStore((s) => s.statusMessage);
  const capabilities = usePlaybackStore((s) => s.capabilities);

  const { data: favoriteIds = [] } = useFavoritePatternIds();
  const toggleFav = useToggleFavoriteMutation();
  const addHistory = useAddHistoryMutation();

  if (!generatedPattern) {
    return (
      <ScreenContainer>
        <AppHeader title="Your Haptic Pattern" showBack />
        <View className="px-section pt-lg">
          <EmptyState
            icon="vibration"
            title="No pattern created yet"
            description="Enter a message or choose details first to build a vibration pattern."
            actionLabel="Translate a Message"
            onAction={() => router.replace('/(tabs)/create')}
          />
        </View>
      </ScreenContainer>
    );
  }

  const isThisPlaying =
    status === 'playing' && activePatternId === generatedPattern.patternId;
  const isFav = favoriteIds.includes(generatedPattern.patternId);

  const resultSpeechSummary = [
    `${generatedPattern.name}. ${generatedPattern.category}.`,
    generatedPattern.description,
    generatedPattern.pulseSequenceText ? `Pulse sequence: ${generatedPattern.pulseSequenceText}.` : '',
    mappedOutcome?.hardwareLimitationNote ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const handlePlayToggle = async () => {
    if (isThisPlaying) {
      stopPlayback('stopped', { ownerId: playbackOwnerId });
      return;
    }
    await playHapticPattern(generatedPattern, { ownerId: playbackOwnerId, source: 'user' });
  };

  const cleanMsg = messageInput.trim() || generatedPattern.description;
  const currentResultKey = `${generatedPattern.patternId}::${cleanMsg}`;
  const isSavedInHistory = savedPatternKey === currentResultKey;

  const handleSaveHistory = async () => {
    if (addHistory.isPending || toggleFav.isPending) return;
    setSaveError(null);

    try {
      if (!isSavedInHistory) {
        await addHistory.mutateAsync({
          originalMessage: cleanMsg,
          eventType: generatedPattern.semantic.eventType,
          direction: generatedPattern.semantic.direction,
          urgency: generatedPattern.semantic.urgency,
          distance: generatedPattern.semantic.distance,
          confidence: aiResult?.confidence ?? null,
          patternId: generatedPattern.patternId,
          codebookVersion: generatedPattern.codebookVersion,
        });
        setSavedPatternKey(currentResultKey);
      }

      if (generatedPattern.playable && !isFav) {
        await toggleFav.mutateAsync(generatedPattern.patternId);
      }

      setSavedNotice(
        isSavedInHistory
          ? `${generatedPattern.name} is already saved in your history.`
          : `${generatedPattern.name} saved to your history.`
      );
    } catch {
      setSaveError("We couldn't save this pattern right now. Please try again.");
    }
  };

  const handleCustomize = () => {
    loadPattern({
      id: generatedPattern.patternId,
      name: generatedPattern.name,
      category: generatedPattern.category,
      meaning: generatedPattern.description,
      description: generatedPattern.description,
      semantic: generatedPattern.semantic,
      codebookVersion: generatedPattern.codebookVersion,
      segments:
        generatedPattern.segments.length > 0
          ? generatedPattern.segments
          : [{ type: 'pulse', durationMs: 180, amplitude: 200, label: 'Short' }],
      totalDurationMs: generatedPattern.totalDurationMs,
      pulseSequenceText: generatedPattern.pulseSequenceText,
      isCustom: false,
      iconName: 'tune',
    });
    router.push('/patterns/custom/editor');
  };

  return (
    <ScreenContainer bottomInsetPad={40}>
      <AppHeader
        title="Your Haptic Pattern"
        showBack
        backLabel="Back to Create Haptic Message"
        badgeText={generatedPattern.playable ? `v${generatedPattern.codebookVersion}` : 'Needs Detail'}
        badgeTone={generatedPattern.playable ? 'mint' : 'warning'}
      />

      <View className="px-section gap-standard">
        {/* Pattern Identity & Semantic Attributes */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-start justify-between gap-compact">
            <View className="flex-1 gap-minimal">
              <Text className="font-label text-label-sm text-primary">
                {generatedPattern.category}
              </Text>
              <Text className="font-headline text-headline-lg text-on-surface">
                {generatedPattern.name}
              </Text>
              <Text className="font-body text-body-sm text-on-surface-variant">
                {generatedPattern.description}
              </Text>
            </View>
            <View className="w-11 h-11 rounded-md bg-soft-mint items-center justify-center shrink-0">
              <MaterialIcons
                name={getNavigationIconName(generatedPattern.semantic) as never}
                size={24}
                color={Colors.primary}
              />
            </View>
          </View>

          <View className="flex-row justify-start">
            <SpeakerButton
              speechId={`result_${generatedPattern.patternId}`}
              ownerId={playbackOwnerId}
              text={resultSpeechSummary}
              label="Speak Pattern"
              compact
              accessibilityLabel="Speak haptic pattern description and pulse rhythm"
            />
          </View>

          <View className="flex-row flex-wrap gap-sm pt-sm border-t border-border">
            {mappedOutcome && mappedOutcome.semanticSummaryChips.length > 0 ? (
              mappedOutcome.semanticSummaryChips.map((chip) => (
                <View
                  key={chip.label}
                  className="flex-1 min-w-[44%] bg-pale-mint rounded-sm px-compact py-sm gap-minimal"
                >
                  <Text className="font-label text-label-sm text-on-surface-variant">
                    {chip.label}
                  </Text>
                  <Text
                    className="font-label-bold text-label-md text-on-surface"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                  >
                    {chip.value}
                  </Text>
                </View>
              ))
            ) : (
              <>
                <View className="flex-1 bg-pale-mint rounded-sm px-compact py-sm gap-minimal">
                  <Text className="font-label text-label-sm text-on-surface-variant">
                    Direction
                  </Text>
                  <Text className="font-label-bold text-label-md text-on-surface" numberOfLines={1}>
                    {DIRECTION_LABELS[generatedPattern.semantic.direction]}
                  </Text>
                </View>
                <View className="flex-1 bg-pale-mint rounded-sm px-compact py-sm gap-minimal">
                  <Text className="font-label text-label-sm text-on-surface-variant">
                    Distance
                  </Text>
                  <Text className="font-label-bold text-label-md text-on-surface" numberOfLines={1}>
                    {DISTANCE_LABELS[generatedPattern.semantic.distance]}
                  </Text>
                </View>
                <View className="flex-1 bg-pale-mint rounded-sm px-compact py-sm gap-minimal">
                  <Text className="font-label text-label-sm text-on-surface-variant">
                    Urgency
                  </Text>
                  <Text className="font-label-bold text-label-md text-on-surface" numberOfLines={1}>
                    {URGENCY_LABELS[generatedPattern.semantic.urgency]}
                  </Text>
                </View>
              </>
            )}
          </View>

          {understanding?.userIntent ? (
            <View className="flex-row flex-wrap gap-sm">
              <View className="px-sm py-minimal rounded-full bg-soft-sky">
                <Text className="font-label text-label-xs text-on-soft-sky">
                  Intent: {understanding.userIntent}
                </Text>
              </View>
              <View className="px-sm py-minimal rounded-full bg-soft-mint">
                <Text className="font-label text-label-xs text-on-soft-mint">
                  Pattern Validated
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        {mappedOutcome?.hardwareLimitationNote ? (
          <Toast
            tone="info"
            message={`${mappedOutcome.hardwareLimitationNote}${
              mappedOutcome.alternativeSuggestion ? ` ${mappedOutcome.alternativeSuggestion}` : ''
            }`}
          />
        ) : null}

        {/* Pulse Timeline Card */}
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-center justify-between gap-compact">
            <Text className="font-headline text-headline-sm text-on-surface">Pulse Timeline</Text>
            <Text
              className="font-label text-label-sm text-on-surface-variant"
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {formatDurationCompact(generatedPattern.totalDurationMs)} total
            </Text>
          </View>

          <PulseTimeline
            segments={generatedPattern.segments}
            activeSegmentIndex={isThisPlaying ? activeSegmentIndex : null}
          />

          <View className="bg-pale-mint rounded-sm px-compact py-sm">
            <Text className="font-body text-body-md text-on-surface">
              {generatedPattern.pulseSequenceText}
            </Text>
          </View>
        </View>

        {generatedPattern.playable ? (
          <PlaybackControls
            isPlaying={isThisPlaying}
            playable={generatedPattern.playable}
            status={
              activePatternId === generatedPattern.patternId ||
              (lastOutcomeOwnerId === playbackOwnerId &&
                lastOutcomePatternId === generatedPattern.patternId)
                ? status
                : 'idle'
            }
            statusMessage={
              activePatternId === generatedPattern.patternId ||
              (lastOutcomeOwnerId === playbackOwnerId &&
                lastOutcomePatternId === generatedPattern.patternId)
                ? statusMessage
                : null
            }
            capabilities={capabilities}
            isFavorite={isFav}
            onPlayOrStop={() => {
              void handlePlayToggle();
            }}
            onReplay={() => {
              void playHapticPattern(generatedPattern, {
                ownerId: playbackOwnerId,
                source: 'user',
              });
            }}
            onSave={handleSaveHistory}
            onCustomize={handleCustomize}
            saving={addHistory.isPending || toggleFav.isPending}
            saveLabel={isSavedInHistory ? 'Saved' : 'Save'}
          />
        ) : (
          <View className="gap-compact">
            <Toast
              tone="warning"
              message="No vibration was created yet because no specific Event Type was selected. Tap below to pick one."
            />
            <SecondaryButton
              label="Choose Details"
              icon="edit"
              onPress={() => router.back()}
            />
          </View>
        )}

        {saveError ? <Toast message={saveError} tone="error" /> : null}
        {savedNotice ? <Toast message={savedNotice} tone="success" /> : null}
      </View>
    </ScreenContainer>
  );
}
