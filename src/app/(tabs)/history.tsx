import React, { useMemo, useState } from 'react';
import { Pressable, SectionList, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { EmptyState, LoadingState } from '@/components/feedback/FeedbackStates';
import { AppHeader } from '@/components/ui/AppHeader';
import { IconButton, SecondaryButton } from '@/components/ui/Buttons';
import { ConfirmationModal, Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { announceAccessibilityMessage } from '@/features/accessibility/accessibilityService';
import {
  ListeningIndicator,
  MicrophoneButton,
  SpeakerButton,
} from '@/features/accessibility/components/AudioAccessibilityControls';
import { EVENT_METADATA } from '@/features/haptics/codebook/v1';
import { encodeSemanticMeaning } from '@/features/haptics/engine/encoder';
import { playHapticPattern, stopPlayback } from '@/features/haptics/playback/coordinator';
import { parseHistoryVoiceCommand } from '@/features/voice/voiceCommands';
import {
  useClearHistoryMutation,
  useDeleteHistoryItemMutation,
  useTranslationHistory,
} from '@/hooks/useDataQueries';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { speakAccessible } from '@/services/voice/speechService';
import { usePlaybackStore } from '@/store/playbackStore';
import { useTranslatorStore } from '@/store/translatorStore';
import { Colors } from '@/theme/tokens';
import { formatRelativeTimestamp, getDateGroupLabel } from '@/utils/date';

export default function HistoryScreen() {
  const playbackOwnerId = usePlaybackLifecycle('screen_history');
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const debounced = useDebouncedValue(search, 160);

  const { data: history = [], isLoading } = useTranslationHistory();
  const deleteItem = useDeleteHistoryItemMutation();
  const clearAll = useClearHistoryMutation();
  const setGeneratedPattern = useTranslatorStore((s) => s.setGeneratedPattern);

  const playbackStatus = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);

  const sections = useMemo(() => {
    const q = debounced.trim().toLowerCase();
    const filtered = q
      ? history.filter(
          (h) =>
            h.originalMessage.toLowerCase().includes(q) ||
            h.eventType.toLowerCase().includes(q) ||
            EVENT_METADATA[h.eventType].label.toLowerCase().includes(q)
        )
      : history;

    const groups: Record<'Today' | 'Yesterday' | 'Earlier', typeof history> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const item of filtered) {
      groups[getDateGroupLabel(item.createdAt)].push(item);
    }

    return (['Today', 'Yesterday', 'Earlier'] as const)
      .filter((title) => groups[title].length > 0)
      .map((title) => ({ title, data: groups[title] }));
  }, [history, debounced]);

  const handlePlay = async (item: (typeof history)[number]) => {
    if (playbackStatus === 'playing' && activePatternId === item.id) {
      stopPlayback('stopped', { ownerId: playbackOwnerId });
      return;
    }
    const encoded = encodeSemanticMeaning({
      eventType: item.eventType,
      direction: item.direction,
      urgency: item.urgency,
      distance: item.distance,
    });
    if (!encoded.playable) return;
    await playHapticPattern(
      { ...encoded, patternId: item.id },
      { ownerId: playbackOwnerId, source: 'user' }
    );
  };

  const handleOpenResult = (item: (typeof history)[number]) => {
    const encoded = encodeSemanticMeaning({
      eventType: item.eventType,
      direction: item.direction,
      urgency: item.urgency,
      distance: item.distance,
    });
    setGeneratedPattern(encoded, item.originalMessage);
    router.push('/translator/result');
  };

  const handleHistoryVoiceCommand = (transcript: string) => {
    const cmd = parseHistoryVoiceCommand(transcript);
    setVoiceNotice(null);
    const firstVisible = sections[0]?.data[0] ?? history[0] ?? null;

    switch (cmd.type) {
      case 'search':
        setSearch(cmd.query);
        announceAccessibilityMessage(cmd.label);
        break;
      case 'clear_search':
        setSearch('');
        announceAccessibilityMessage(cmd.label);
        break;
      case 'play_first':
        if (firstVisible) {
          void handlePlay(firstVisible);
          announceAccessibilityMessage(`Playing newest entry: ${firstVisible.originalMessage}`);
        } else {
          setVoiceNotice('No saved history entries available to play.');
        }
        break;
      case 'read_first':
        if (firstVisible) {
          void speakAccessible(
            `Saved message: ${firstVisible.originalMessage}. Event: ${EVENT_METADATA[firstVisible.eventType].label}. ${formatRelativeTimestamp(firstVisible.createdAt)}.`,
            { id: `history_${firstVisible.id}`, ownerId: playbackOwnerId, force: true }
          );
        } else {
          setVoiceNotice('No saved history entries available to read aloud.');
        }
        break;
      case 'go_back':
        router.back();
        break;
      case 'unsupported':
        setVoiceNotice(cmd.reason);
        announceAccessibilityMessage(cmd.reason);
        break;
    }
  };

  return (
    <ScreenContainer scroll={false}>
      <AppHeader
        title="Translation History"
        subtitle="Replay or inspect past tactile translations."
        rightSlot={
          history.length > 0 ? (
            <SecondaryButton
              label="Clear"
              icon="delete-sweep"
              compact
              onPress={() => setClearModalOpen(true)}
            />
          ) : null
        }
      />

      <View className="px-section flex-1 gap-compact">
        <View className="flex-row items-center gap-minimal">
          <View className="relative flex-1 justify-center">
            <View className="absolute left-3 z-10" pointerEvents="none">
              <MaterialIcons name="search" size={20} color={Colors.onSurfaceVariant} />
            </View>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search messages or event types..."
              placeholderTextColor={Colors.mutedText}
              accessibilityLabel="Search history"
              textAlignVertical="center"
              className="w-full min-h-11 pl-10 pr-12 py-sm rounded-input bg-pure-white border border-border font-body text-body-md text-on-surface"
            />
            {search.length > 0 ? (
              <View className="absolute right-1">
                <IconButton
                  icon="close"
                  size={16}
                  accessibilityLabel="Clear search"
                  onPress={() => setSearch('')}
                />
              </View>
            ) : null}
          </View>
          <MicrophoneButton
            ownerId="screen_history_voice"
            compact
            accessibilityLabel="Voice search or command in history"
            onFinalTranscript={handleHistoryVoiceCommand}
          />
        </View>

        <ListeningIndicator ownerId="screen_history_voice" />
        {voiceNotice ? <Toast message={voiceNotice} tone="info" /> : null}

        {isLoading ? (
          <LoadingState message="Loading saved history..." />
        ) : (
          <SectionList
            sections={sections}
            keyExtractor={(item) => item.id}
            stickySectionHeadersEnabled={false}
            contentContainerStyle={{ gap: 8, paddingBottom: 96, flexGrow: 1 }}
            showsVerticalScrollIndicator={false}
            renderSectionHeader={({ section: { title } }) => (
              <Text className="font-label-bold text-label-md text-on-surface-variant pt-sm pb-minimal">
                {title}
              </Text>
            )}
            renderItem={({ item }) => {
              const playing = playbackStatus === 'playing' && activePatternId === item.id;
              return (
                <Pressable
                  onPress={() => handleOpenResult(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`History entry: ${item.originalMessage}`}
                  className="bg-pure-white border border-border rounded-md px-standard py-compact flex-row items-center justify-between gap-sm active:bg-pale-mint"
                >
                  <View className="flex-1 gap-minimal">
                    <Text
                      className="font-label-bold text-label-lg text-on-surface"
                      numberOfLines={2}
                    >
                      {item.originalMessage}
                    </Text>
                    <Text className="font-body text-body-sm text-on-surface-variant">
                      {EVENT_METADATA[item.eventType].label} ·{' '}
                      {formatRelativeTimestamp(item.createdAt)}
                    </Text>
                  </View>

                  <View className="flex-row items-center gap-minimal">
                    <SpeakerButton
                      speechId={`history_${item.id}`}
                      ownerId={playbackOwnerId}
                      text={`Saved message: ${item.originalMessage}. Event: ${EVENT_METADATA[item.eventType].label}. ${formatRelativeTimestamp(item.createdAt)}.`}
                      iconOnly
                      compact
                      accessibilityLabel={`Speak history item: ${item.originalMessage}`}
                    />
                    <IconButton
                      icon="delete-outline"
                      size={18}
                      disabled={deleteItem.isPending && deleteItem.variables === item.id}
                      accessibilityLabel="Delete history item"
                      onPress={() => deleteItem.mutate(item.id)}
                    />
                    <IconButton
                      icon={playing ? 'stop' : 'play-arrow'}
                      active={playing}
                      accessibilityLabel={playing ? 'Stop pattern' : 'Play pattern'}
                      onPress={() => handlePlay(item)}
                    />
                  </View>
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <EmptyState
                icon="history"
                title="No translation history yet"
                description="Save any translated message from the result screen to access and replay it offline."
                actionLabel="Translate a Message"
                onAction={() => router.push('/(tabs)/create')}
              />
            }
          />
        )}
      </View>

      <ConfirmationModal
        visible={clearModalOpen}
        title="Clear All History?"
        message="All saved translation history on this device will be removed."
        confirmLabel="Clear All"
        destructive
        onConfirm={async () => {
          setClearModalOpen(false);
          await clearAll.mutateAsync();
        }}
        onCancel={() => setClearModalOpen(false)}
      />
    </ScreenContainer>
  );
}
