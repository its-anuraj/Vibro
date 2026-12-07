import React, { useMemo, useState } from 'react';
import { FlatList, ScrollView, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { EmptyState } from '@/components/feedback/FeedbackStates';
import { AppHeader } from '@/components/ui/AppHeader';
import { IconButton } from '@/components/ui/Buttons';
import { CategoryChip, Toast } from '@/components/ui/InteractiveControls';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { OFFICIAL_PATTERNS } from '@/constants/patterns';
import { PatternCard } from '@/features/haptics/components/PatternCard';
import { playHapticSegments, stopPlayback } from '@/features/haptics/playback/coordinator';
import {
  useCustomPatterns,
  useFavoritePatternIds,
  useToggleFavoriteMutation,
} from '@/hooks/useDataQueries';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePlaybackLifecycle } from '@/hooks/usePlaybackLifecycle';
import { useEditorStore } from '@/store/editorStore';
import { usePlaybackStore } from '@/store/playbackStore';
import { Colors } from '@/theme/tokens';
import { PATTERN_CATEGORIES } from '@/types/haptics';

type FilterOption = 'All' | 'Favourites' | 'Custom' | (typeof PATTERN_CATEGORIES)[number];

const FILTER_CHIPS: FilterOption[] = [
  'All',
  'Favourites',
  'Custom',
  ...PATTERN_CATEGORIES,
];

export default function PatternLibraryScreen() {
  const playbackOwnerId = usePlaybackLifecycle('screen_pattern_library');
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterOption>('All');
  const debouncedSearch = useDebouncedValue(search, 160);

  const { data: customPatterns = [] } = useCustomPatterns();
  const { data: favoriteIds = [] } = useFavoritePatternIds();
  const toggleFav = useToggleFavoriteMutation();
  const loadPattern = useEditorStore((s) => s.loadPattern);

  const playbackStatus = usePlaybackStore((s) => s.status);
  const activePatternId = usePlaybackStore((s) => s.activePatternId);
  const statusMessage = usePlaybackStore((s) => s.statusMessage);

  const allPatterns = useMemo(
    () => [...OFFICIAL_PATTERNS, ...customPatterns],
    [customPatterns]
  );

  const filteredPatterns = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return allPatterns.filter((p) => {
      if (activeFilter === 'Favourites' && !favoriteIds.includes(p.id)) return false;
      if (activeFilter === 'Custom' && !p.isCustom) return false;
      if (
        activeFilter !== 'All' &&
        activeFilter !== 'Favourites' &&
        activeFilter !== 'Custom' &&
        p.category !== activeFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.meaning.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [allPatterns, activeFilter, debouncedSearch, favoriteIds]);

  const handlePlayToggle = async (pattern: (typeof allPatterns)[number]) => {
    if (playbackStatus === 'playing' && activePatternId === pattern.id) {
      stopPlayback('stopped', { ownerId: playbackOwnerId });
      return;
    }
    await playHapticSegments(pattern.id, pattern.segments, {
      ownerId: playbackOwnerId,
      source: 'user',
    });
  };

  return (
    <ScreenContainer scroll={false}>
      <AppHeader
        title="Pattern Library"
        subtitle="Explore the language of touch."
        showBack
        rightSlot={
          <IconButton
            icon="add"
            accessibilityLabel="Create custom pattern"
            onPress={() => {
              loadPattern(null);
              router.push('/patterns/custom/editor');
            }}
          />
        }
      />

      <View className="px-section gap-compact flex-1">
        {/* Search Input */}
        <View className="relative justify-center">
          <View className="absolute left-3 z-10" pointerEvents="none">
            <MaterialIcons name="search" size={20} color={Colors.onSurfaceVariant} />
          </View>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search navigation, alerts, safety..."
            placeholderTextColor={Colors.mutedText}
            accessibilityLabel="Search patterns"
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

        {/* Category Filter Chips */}
        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
          >
            {FILTER_CHIPS.map((chip) => (
              <CategoryChip
                key={chip}
                label={chip}
                selected={activeFilter === chip}
                onPress={() => setActiveFilter(chip)}
              />
            ))}
          </ScrollView>
        </View>

        {statusMessage &&
        playbackStatus !== 'idle' &&
        playbackStatus !== 'validating' &&
        playbackStatus !== 'stopping' ? (
          <Toast
            message={statusMessage}
            tone={
              playbackStatus === 'unsupported'
                ? 'warning'
                : playbackStatus === 'error'
                  ? 'error'
                  : 'success'
            }
          />
        ) : null}

        <FlatList
          data={filteredPatterns}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ gap: 12, paddingBottom: 32, flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => (
            <PatternCard
              pattern={item}
              isFavorite={favoriteIds.includes(item.id)}
              isPlaying={playbackStatus === 'playing' && activePatternId === item.id}
              onPress={() => router.push(`/patterns/${item.id}`)}
              onPlayToggle={() => handlePlayToggle(item)}
              onToggleFavorite={() => toggleFav.mutate(item.id)}
            />
          )}
          ListEmptyComponent={
            <EmptyState
              icon="search-off"
              title="No matching patterns"
              description="Try another keyword or reset your category filter."
              actionLabel="Reset Filters"
              onAction={() => {
                setSearch('');
                setActiveFilter('All');
              }}
            />
          }
        />
      </View>
    </ScreenContainer>
  );
}
