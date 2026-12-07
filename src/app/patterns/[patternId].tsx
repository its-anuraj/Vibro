import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { EmptyState } from '@/components/feedback/FeedbackStates';
import { AppHeader } from '@/components/ui/AppHeader';
import { SecondaryButton } from '@/components/ui/Buttons';
import { ConfirmationModal, Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { findOfficialPatternById } from '@/constants/patterns';
import {
  DIRECTION_LABELS,
  DISTANCE_LABELS,
  EVENT_METADATA,
  URGENCY_LABELS,
} from '@/features/haptics/codebook/v1';
import { PlaybackControls } from '@/features/haptics/components/PlaybackControls';
import { PulseTimeline } from '@/features/haptics/components/PulseTimeline';
import { formatDurationCompact } from '@/features/haptics/engine/validator';
import { playHapticSegments, stopPlayback } from '@/features/haptics/playback/coordinator';
import {
  useCustomPatterns,
  useDeleteCustomPatternMutation,
  useFavoritePatternIds,
  useToggleFavoriteMutation,
} from '@/hooks/useDataQueries';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { useEditorStore } from '@/store/editorStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { Colors } from '@/theme/tokens';

export default function PatternDetailScreen() {
  const playbackOwnerId = usePlaybackLifecycle('screen_pattern_detail');
  const router = useRouter();
  const { patternId } = useLocalSearchParams<{ patternId: string }>();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const { data: customPatterns = [] } = useCustomPatterns();
  const { data: favoriteIds = [] } = useFavoritePatternIds();
  const toggleFav = useToggleFavoriteMutation();
  const deleteCustom = useDeleteCustomPatternMutation();
  const loadPattern = useEditorStore((s) => s.loadPattern);

  const playbackStatus = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);
  const lastOutcomePatternId = usePlaybackStore((s) => s.lastOutcomePatternId);
  const lastOutcomeOwnerId = usePlaybackStore((s) => s.lastOutcomeOwnerId);
  const activeSegmentIndex = usePlaybackStore((s) => s.activeSegmentIndex);
  const statusMessage = usePlaybackStore((s) => s.statusMessage);
  const capabilities = usePlaybackStore((s) => s.capabilities);

  const pattern =
    findOfficialPatternById(patternId ?? '') ??
    customPatterns.find((p) => p.id === patternId);

  if (!pattern) {
    return (
      <ScreenContainer>
        <AppHeader title="Pattern Detail" showBack />
        <View className="px-section pt-lg">
          <EmptyState
            icon="search-off"
            title="Pattern not found"
            description="This pattern may have been removed."
            actionLabel="Back to Library"
            onAction={() => router.replace('/patterns')}
          />
        </View>
      </ScreenContainer>
    );
  }

  const isPlaying = playbackStatus === 'playing' && activePatternId === pattern.id;
  const isFavorite = favoriteIds.includes(pattern.id);

  const handleCustomizeOrEdit = () => {
    loadPattern(pattern);
    router.push('/patterns/custom/editor');
  };

  const handleDeleteConfirm = async () => {
    if (deleteCustom.isPending) return;
    setConfirmDeleteOpen(false);
    setDeleteError(null);
    try {
      await deleteCustom.mutateAsync(pattern.id);
      router.replace('/patterns');
    } catch {
      setDeleteError("We couldn't delete this pattern right now. Please try again.");
    }
  };

  return (
    <ScreenContainer bottomInsetPad={40}>
      <AppHeader
        title={pattern.name}
        showBack
        badgeText={pattern.isCustom ? 'Custom' : `Codebook v${pattern.codebookVersion}`}
        badgeTone={pattern.isCustom ? 'sky' : 'mint'}
      />

      <View className="px-section gap-standard">
        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-start justify-between gap-compact">
            <View className="flex-1 gap-minimal">
              <Text className="font-label text-label-sm text-primary">{pattern.category}</Text>
              <Text className="font-headline text-headline-lg text-on-surface">
                {pattern.name}
              </Text>
              <Text className="font-body text-body-md text-on-surface-variant">
                {pattern.meaning}
              </Text>
            </View>
            <View className="w-11 h-11 rounded-md bg-soft-mint items-center justify-center shrink-0">
              <MaterialIcons
                name={(pattern.isCustom ? 'tune' : 'vibration') as never}
                size={24}
                color={Colors.primary}
              />
            </View>
          </View>

          {!pattern.isCustom ? (
            <View className="gap-sm pt-sm border-t border-border">
              <View className="flex-row gap-sm">
                <View className="flex-1 bg-pale-mint rounded-sm px-compact py-sm gap-minimal">
                  <Text className="font-label text-label-xs text-on-surface-variant">Event</Text>
                  <Text
                    className="font-label-bold text-label-md text-on-surface"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                  >
                    {EVENT_METADATA[pattern.semantic.eventType].label}
                  </Text>
                </View>
                <View className="flex-1 bg-pale-mint rounded-sm px-compact py-sm gap-minimal">
                  <Text className="font-label text-label-xs text-on-surface-variant">Direction</Text>
                  <Text
                    className="font-label-bold text-label-md text-on-surface"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                  >
                    {DIRECTION_LABELS[pattern.semantic.direction]}
                  </Text>
                </View>
              </View>
              <View className="flex-row gap-sm">
                <View className="flex-1 bg-pale-mint rounded-sm px-compact py-sm gap-minimal">
                  <Text className="font-label text-label-xs text-on-surface-variant">Urgency</Text>
                  <Text
                    className="font-label-bold text-label-md text-on-surface"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                  >
                    {URGENCY_LABELS[pattern.semantic.urgency]}
                  </Text>
                </View>
                <View className="flex-1 bg-pale-mint rounded-sm px-compact py-sm gap-minimal">
                  <Text className="font-label text-label-xs text-on-surface-variant">Distance</Text>
                  <Text
                    className="font-label-bold text-label-md text-on-surface"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                  >
                    {DISTANCE_LABELS[pattern.semantic.distance]}
                  </Text>
                </View>
              </View>
            </View>
          ) : null}
        </View>

        <View className="bg-pure-white border border-border rounded-md p-standard gap-compact">
          <View className="flex-row items-center justify-between">
            <Text className="font-headline text-headline-sm text-on-surface">Pulse Timeline</Text>
            <Text
              className="font-label text-label-sm text-on-surface-variant"
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {formatDurationCompact(pattern.totalDurationMs)} total
            </Text>
          </View>

          <PulseTimeline
            segments={pattern.segments}
            activeSegmentIndex={isPlaying ? activeSegmentIndex : null}
          />

          <View className="bg-pale-mint rounded-sm px-compact py-sm">
            <Text className="font-body text-body-md text-on-surface">
              {pattern.pulseSequenceText}
            </Text>
          </View>
        </View>

        <PlaybackControls
          isPlaying={isPlaying}
          playable
          status={
            activePatternId === pattern.id ||
            (lastOutcomeOwnerId === playbackOwnerId && lastOutcomePatternId === pattern.id)
              ? playbackStatus
              : 'idle'
          }
          statusMessage={
            activePatternId === pattern.id ||
            (lastOutcomeOwnerId === playbackOwnerId && lastOutcomePatternId === pattern.id)
              ? statusMessage
              : null
          }
          capabilities={capabilities}
          isFavorite={isFavorite}
          saveLabel={isFavorite ? 'Favourited' : 'Favourite'}
          onPlayOrStop={() => {
            if (isPlaying) {
              stopPlayback('stopped', { ownerId: playbackOwnerId });
            } else {
              void playHapticSegments(pattern.id, pattern.segments, {
                ownerId: playbackOwnerId,
                source: 'user',
              });
            }
          }}
          onReplay={() => {
            void playHapticSegments(pattern.id, pattern.segments, {
              ownerId: playbackOwnerId,
              source: 'user',
            });
          }}
          onSave={() => toggleFav.mutate(pattern.id)}
          onCustomize={handleCustomizeOrEdit}
        />

        {deleteError ? <Toast message={deleteError} tone="error" /> : null}

        {pattern.isCustom ? (
          <SecondaryButton
            label={deleteCustom.isPending ? 'Removing Pattern...' : 'Delete Custom Pattern'}
            icon="delete-outline"
            tone="danger"
            disabled={deleteCustom.isPending}
            onPress={() => setConfirmDeleteOpen(true)}
          />
        ) : null}
      </View>

      <ConfirmationModal
        visible={confirmDeleteOpen}
        title="Delete Custom Pattern?"
        message={`"${pattern.name}" will be removed from this device and queued for cloud removal if signed in.`}
        confirmLabel="Delete Pattern"
        destructive
        onConfirm={handleDeleteConfirm}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </ScreenContainer>
  );
}
